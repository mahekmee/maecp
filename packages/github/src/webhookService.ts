/**
 * GitHub webhook ingestion service (pure orchestration with injected ports).
 *
 * The service does not parse JSON, touch a DB, or enqueue work until the
 * signature and delivery metadata are verified. Duplicate deliveries return a
 * success-shaped result without re-processing.
 */

import { isAllowlistedEventAction, verifyGitHubWebhook } from "./webhooks";
import type { HeaderMap } from "./headers";
import { parseGitHubWebhookPayload, type NormalizedGitHubEvent } from "./events";

export type WebhookDeliveryStatus = "accepted" | "processing" | "processed" | "ignored" | "failed";

export interface WebhookDeliveryRecord {
  deliveryId: string;
  event: string;
  action: string | null;
  payloadHash: string;
  status: WebhookDeliveryStatus;
}

export interface WebhookDeliveryStore {
  /**
   * Atomically claim a delivery for processing.
   * - "claimed": new row inserted as processing.
   * - "duplicate": delivery already exists; `record` is the existing row.
   */
  claim(input: {
    deliveryId: string;
    event: string;
    action: string | null;
    payloadHash: string;
  }): Promise<{ state: "claimed" } | { state: "duplicate"; record: WebhookDeliveryRecord }>;

  markProcessed(deliveryId: string): Promise<void>;
  markIgnored(deliveryId: string, reason: string): Promise<void>;
  markFailed(deliveryId: string, error: { code: string; message: string }): Promise<void>;
}

export interface WebhookProcessingResult {
  accepted: boolean;
  duplicate: boolean;
  normalizedEvent: NormalizedGitHubEvent | null;
}

export interface WebhookProcessor {
  process(event: NormalizedGitHubEvent): Promise<void>;
}

export interface WebhookServiceResponse {
  status: number;
  body: Record<string, unknown>;
  normalizedEvent: NormalizedGitHubEvent | null;
}

export interface HandleGitHubWebhookInput {
  headers: HeaderMap | undefined;
  rawBody: Uint8Array | undefined;
  secret: string | undefined;
  maxBodyBytes?: number;
  store: WebhookDeliveryStore;
  processor?: WebhookProcessor;
}

function ok(body: Record<string, unknown>, normalizedEvent: NormalizedGitHubEvent | null = null): WebhookServiceResponse {
  return { status: 200, body, normalizedEvent };
}

function err(status: number, code: string, message: string): WebhookServiceResponse {
  return { status, body: { error: { code, message } }, normalizedEvent: null };
}

export async function handleGitHubWebhookRequest(
  input: HandleGitHubWebhookInput,
): Promise<WebhookServiceResponse> {
  const verification = verifyGitHubWebhook({
    headers: input.headers,
    rawBody: input.rawBody,
    secret: input.secret,
    ...(input.maxBodyBytes !== undefined ? { maxBodyBytes: input.maxBodyBytes } : {}),
  });

  if (!verification.ok) {
    return err(verification.status, verification.code, verification.message);
  }

  if (!verification.allowlistedEvent) {
    const claim = await input.store.claim({
      deliveryId: verification.deliveryId,
      event: verification.event,
      action: null,
      payloadHash: verification.payloadHash,
    });
    if (claim.state === "claimed") {
      await input.store.markIgnored(verification.deliveryId, "event_not_allowlisted");
    }
    return ok({ status: "ignored", reason: "event_not_allowlisted", deliveryId: verification.deliveryId });
  }

  const parsed = parseGitHubWebhookPayload(verification.event, verification.deliveryId, verification.rawBody);
  if (!parsed.ok) {
    return err(400, parsed.code, parsed.message);
  }

  const allow = isAllowlistedEventAction(parsed.value.event, parsed.value.action);
  if (!allow.allowed) {
    const claim = await input.store.claim({
      deliveryId: verification.deliveryId,
      event: parsed.value.event,
      action: parsed.value.action,
      payloadHash: verification.payloadHash,
    });
    if (claim.state === "claimed") {
      await input.store.markIgnored(verification.deliveryId, allow.reason ?? "action_not_allowlisted");
    }
    return ok({
      status: "ignored",
      reason: allow.reason,
      deliveryId: verification.deliveryId,
      event: parsed.value.event,
      action: parsed.value.action,
    });
  }

  const claim = await input.store.claim({
    deliveryId: verification.deliveryId,
    event: parsed.value.event,
    action: parsed.value.action,
    payloadHash: verification.payloadHash,
  });

  if (claim.state === "duplicate") {
    return ok({
      status: "duplicate",
      deliveryId: verification.deliveryId,
      event: parsed.value.event,
      action: parsed.value.action,
      existingStatus: claim.record.status,
    });
  }

  try {
    if (input.processor) {
      await input.processor.process(parsed.value);
    }
    await input.store.markProcessed(verification.deliveryId);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Webhook processing failed";
    await input.store.markFailed(verification.deliveryId, { code: "processing_failed", message });
    return err(500, "processing_failed", "Webhook processing failed.");
  }

  return ok(
    {
      status: "accepted",
      deliveryId: verification.deliveryId,
      event: parsed.value.event,
      action: parsed.value.action,
    },
    parsed.value,
  );
}
