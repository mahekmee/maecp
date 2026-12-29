/**
 * MAECP GitHub Webhook Route
 *
 * Thin Express adapter over the `@maecp/github` ingestion kernel. All security
 * decisions (secret presence, body size, HMAC-SHA256 over exact raw bytes,
 * delivery ID/event validation, event/action allowlists, defensive payload
 * normalization, and deduplication) live in the pure kernel.
 *
 * This module supplies:
 * - `captureRawWebhookBody`: middleware registered before `express.json()`.
 * - `createWebhookDeliveryStore` + `createDrizzleWebhookDeliveryBackend`:
 *   PostgreSQL-backed `WebhookDeliveryStore` with a unique delivery-ID claim.
 * - An audit processor that resolves the tenant from the registered repository
 *   and writes redacted metadata to `audit_events`. Unregistered repositories
 *   fail closed rather than fabricating a tenant ID.
 *
 * Dependencies are injectable so the route can be tested deterministically
 * without PostgreSQL, Express, or a live GitHub delivery.
 */

import type { NextFunction, Request, Response } from "express";
import { redactValue } from "@maecp/crypto";
import {
  handleGitHubWebhookRequest,
  readSingleHeader,
  type HeaderMap,
  type NormalizedGitHubEvent,
  type WebhookDeliveryStore,
  type WebhookProcessor,
} from "@maecp/github";
import { auditEvents, db } from "@maecp/db";
import {
  createDrizzleWebhookDeliveryBackend,
  createRepositoryOrgResolver,
  createWebhookDeliveryStore,
} from "@maecp/db/webhookStore";

export interface RawBodyRequest extends Request {
  rawBody?: Uint8Array;
}

/**
 * Capture the exact bytes produced by `express.raw` before JSON parsing.
 * A non-buffer body means raw capture was misconfigured; the kernel fails
 * closed with `invalid_payload` rather than hashing a parsed JSON object.
 */
export function captureRawWebhookBody(
  req: RawBodyRequest,
  _res: Response,
  next: NextFunction,
): void {
  req.rawBody = Buffer.isBuffer(req.body) ? req.body : undefined;
  next();
}

export interface AuditEventInsert {
  orgId: string;
  actorType: string;
  actorId: string;
  action: string;
  subjectType: string;
  subjectId: string;
  correlationId: string | null;
  metadata: Record<string, unknown>;
}

export interface AuditEventSink {
  insert(event: AuditEventInsert): Promise<void>;
}

export type OrgResolver = (repositoryId: number) => Promise<string | null>;

export interface WebhookRouteDependencies {
  secret?: string;
  maxBodyBytes?: number;
  store?: WebhookDeliveryStore;
  processor?: WebhookProcessor;
  resolveOrgId?: OrgResolver;
  audit?: AuditEventSink;
}

const REDACT_OPTIONS = { maxDepth: 3, maxStringLength: 256 } as const;

const drizzleAuditSink: AuditEventSink = {
  async insert(event) {
    await db.insert(auditEvents).values({
      orgId: event.orgId,
      actorType: event.actorType,
      actorId: event.actorId,
      action: event.action,
      subjectType: event.subjectType,
      subjectId: event.subjectId,
      correlationId: event.correlationId,
      metadata: event.metadata,
      occurredAt: new Date(),
    });
  },
};

const drizzleResolveOrgId: OrgResolver = createRepositoryOrgResolver(db);

function auditSubject(event: NormalizedGitHubEvent): { subjectType: string; subjectId: string } {
  switch (event.event) {
    case "push":
      return { subjectType: "repository", subjectId: String(event.repositoryId) };
    case "pull_request":
      return { subjectType: "pull_request", subjectId: String(event.pullRequestId) };
    case "pull_request_review":
      return { subjectType: "review", subjectId: String(event.reviewId) };
    case "pull_request_review_comment":
      return { subjectType: "review_comment", subjectId: String(event.commentId) };
    case "issues":
      return { subjectType: "issue", subjectId: String(event.issueId) };
    case "issue_comment":
      return { subjectType: "issue_comment", subjectId: String(event.commentId) };
  }
}

/**
 * Emits a redacted, tenant-scoped audit event for each accepted delivery.
 * Tenant identity comes from the registered repository, never from the
 * untrusted webhook payload.
 */
export function createAuditWebhookProcessor(deps: {
  resolveOrgId: OrgResolver;
  audit: AuditEventSink;
}): WebhookProcessor {
  return {
    async process(event) {
      const orgId = await deps.resolveOrgId(event.repositoryId);
      if (!orgId) {
        // Fail closed: unknown repository means no verified tenant for audit.
        throw new Error("repository_not_registered");
      }
      const { subjectType, subjectId } = auditSubject(event);
      const { event: eventName, action, ...rest } = event;
      await deps.audit.insert({
        orgId,
        actorType: "github",
        actorId: String(redactValue(event.senderLogin, REDACT_OPTIONS)),
        action: `github.webhook.${eventName}${action ? `.${action}` : ""}`,
        subjectType,
        subjectId,
        correlationId: event.deliveryId,
        metadata: redactValue({ event: eventName, action, ...rest }, REDACT_OPTIONS) as Record<string, unknown>,
      });
    },
  };
}

function logRejection(details: Record<string, unknown>): void {
  console.warn("[Webhooks] rejected", JSON.stringify(redactValue(details, REDACT_OPTIONS)));
}

export function createGitHubWebhookHandler(
  deps: WebhookRouteDependencies = {},
): (req: RawBodyRequest, res: Response) => Promise<Response> {
  const store = deps.store ?? createWebhookDeliveryStore(createDrizzleWebhookDeliveryBackend(db));
  const resolveOrgId = deps.resolveOrgId ?? drizzleResolveOrgId;
  const audit = deps.audit ?? drizzleAuditSink;
  const processor = deps.processor ?? createAuditWebhookProcessor({ resolveOrgId, audit });

  return async (req, res) => {
    const headers = req.headers as HeaderMap;
    const correlationId = readSingleHeader(headers, "correlation-id");
    const response = await handleGitHubWebhookRequest({
      headers,
      rawBody: req.rawBody,
      secret: deps.secret ?? process.env.GITHUB_WEBHOOK_SECRET,
      ...(deps.maxBodyBytes !== undefined ? { maxBodyBytes: deps.maxBodyBytes } : {}),
      store,
      processor,
    });

    if (response.status >= 400) {
      const code =
        response.body.error && typeof response.body.error === "object" && "code" in response.body.error
          ? String((response.body.error as { code?: unknown }).code ?? "unknown")
          : "unknown";
      logRejection({ status: response.status, code, correlationId });
      const error = response.body.error;
      return res.status(response.status).json(
        error && typeof error === "object"
          ? { ...response.body, error: { ...error, correlationId } }
          : response.body,
      );
    }

    return res.status(response.status).json(response.body);
  };
}

export const handleGitHubWebhook = createGitHubWebhookHandler();
