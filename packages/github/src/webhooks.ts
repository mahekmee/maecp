/**
 * GitHub webhook signature verification and event/action allowlist.
 *
 * Order of checks is intentional (technical.md §10.2):
 * 1. Fail closed if no webhook secret is configured.
 * 2. Bound the raw body size.
 * 3. Verify `X-Hub-Signature-256` over the exact raw bytes before any JSON
 *    parsing or side effects.
 * 4. Validate delivery ID and event header shape.
 *
 * This module never logs, stores, or returns the secret or signature.
 */

import { verifyGitHubSignature, sha256Hex } from "@maecp/crypto";
import { readSingleHeader, type HeaderMap } from "./headers";

export const GITHUB_WEBHOOK_EVENTS = [
  "push",
  "pull_request",
  "pull_request_review",
  "pull_request_review_comment",
  "issues",
  "issue_comment",
] as const;

export type GitHubWebhookEvent = (typeof GITHUB_WEBHOOK_EVENTS)[number];

/**
 * Allowed `action` values per webhook event. `push` has no action field.
 * Events or actions outside these lists are acknowledged and ignored, never
 * processed.
 */
export const ALLOWED_EVENT_ACTIONS: Readonly<
  Record<GitHubWebhookEvent, readonly string[] | "*">
> = Object.freeze({
  push: "*",
  pull_request: [
    "opened",
    "reopened",
    "synchronize",
    "closed",
    "edited",
    "ready_for_review",
    "converted_to_draft",
    "labeled",
    "unlabeled",
    "review_requested",
    "review_request_removed",
  ],
  pull_request_review: ["submitted", "edited", "dismissed"],
  pull_request_review_comment: ["created", "edited", "deleted"],
  issues: [
    "opened",
    "edited",
    "closed",
    "reopened",
    "labeled",
    "unlabeled",
    "assigned",
    "unassigned",
    "transferred",
  ],
  issue_comment: ["created", "edited", "deleted"],
});

export function isGitHubWebhookEvent(event: string): event is GitHubWebhookEvent {
  return (GITHUB_WEBHOOK_EVENTS as readonly string[]).includes(event);
}

export type WebhookIgnoreReason = "event_not_allowlisted" | "action_not_allowlisted";

export function isAllowlistedEventAction(
  event: string,
  action: string | null,
): { allowed: boolean; reason: WebhookIgnoreReason | null } {
  if (!isGitHubWebhookEvent(event)) {
    return { allowed: false, reason: "event_not_allowlisted" };
  }
  const allowed = ALLOWED_EVENT_ACTIONS[event];
  if (allowed === "*") {
    return { allowed: true, reason: null };
  }
  if (action === null || !allowed.includes(action)) {
    return { allowed: false, reason: "action_not_allowlisted" };
  }
  return { allowed: true, reason: null };
}

/** Default maximum raw webhook body: 1 MiB (well below GitHub's own 25 MiB limit). */
export const DEFAULT_MAX_WEBHOOK_BODY_BYTES = 1024 * 1024;

export type WebhookVerificationFailureCode =
  | "webhook_not_configured"
  | "payload_too_large"
  | "invalid_payload"
  | "invalid_signature"
  | "invalid_delivery_id"
  | "invalid_event";

export interface WebhookVerificationFailure {
  ok: false;
  status: 400 | 401 | 413 | 503;
  code: WebhookVerificationFailureCode;
  message: string;
}

export interface WebhookVerificationSuccess {
  ok: true;
  deliveryId: string;
  event: string;
  payloadHash: string;
  rawBody: Buffer;
  allowlistedEvent: boolean;
}

export type WebhookVerificationResult =
  | WebhookVerificationSuccess
  | WebhookVerificationFailure;

export interface VerifyGitHubWebhookInput {
  headers: HeaderMap | undefined;
  rawBody: Uint8Array | undefined;
  secret: string | undefined;
  maxBodyBytes?: number;
}

const DELIVERY_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]{0,127}$/;
const EVENT_NAME_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

function fail(
  status: WebhookVerificationFailure["status"],
  code: WebhookVerificationFailureCode,
  message: string,
): WebhookVerificationFailure {
  return { ok: false, status, code, message };
}

/**
 * Verify an inbound GitHub webhook request. The caller must pass the exact
 * raw request bytes captured before JSON middleware parses the body.
 */
export function verifyGitHubWebhook(input: VerifyGitHubWebhookInput): WebhookVerificationResult {
  const maxBodyBytes = input.maxBodyBytes ?? DEFAULT_MAX_WEBHOOK_BODY_BYTES;

  if (typeof input.secret !== "string" || input.secret.length === 0) {
    return fail(503, "webhook_not_configured", "Webhook verification is not configured on this server.");
  }

  if (!(input.rawBody instanceof Uint8Array) || input.rawBody.byteLength === 0) {
    return fail(400, "invalid_payload", "Webhook request body is missing or empty.");
  }
  if (input.rawBody.byteLength > maxBodyBytes) {
    return fail(413, "payload_too_large", "Webhook request body exceeds the configured size limit.");
  }

  const signature = readSingleHeader(input.headers, "x-hub-signature-256");
  const rawBody = Buffer.from(input.rawBody);

  if (!verifyGitHubSignature(rawBody, signature, input.secret)) {
    return fail(401, "invalid_signature", "Webhook signature is missing or invalid.");
  }

  const deliveryId = readSingleHeader(input.headers, "x-github-delivery");
  if (!deliveryId || !DELIVERY_ID_PATTERN.test(deliveryId)) {
    return fail(400, "invalid_delivery_id", "Webhook delivery identifier is missing or malformed.");
  }

  const event = readSingleHeader(input.headers, "x-github-event");
  if (!event || !EVENT_NAME_PATTERN.test(event)) {
    return fail(400, "invalid_event", "Webhook event header is missing or malformed.");
  }

  return {
    ok: true,
    deliveryId,
    event,
    payloadHash: sha256Hex(rawBody),
    rawBody,
    allowlistedEvent: isGitHubWebhookEvent(event),
  };
}
