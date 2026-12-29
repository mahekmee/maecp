import { describe, expect, it, vi } from "vitest";
import type { NextFunction, Response } from "express";
import { computeGitHubSignature } from "@maecp/crypto";
import type { WebhookDeliveryStore } from "@maecp/github";
import { createWebhookDeliveryStore, type WebhookDeliveryBackend } from "@maecp/db/webhookStore";
import {
  captureRawWebhookBody,
  createGitHubWebhookHandler,
  type AuditEventInsert,
  type AuditEventSink,
  type RawBodyRequest,
} from "../routes/webhooks";

const SECRET = "synthetic-test-webhook-secret";
const ORG_ID = "11111111-1111-4111-8111-111111111111";

function createMemoryBackend(): WebhookDeliveryBackend & {
  rows: Map<string, { event: string; action: string | null; status: string; ignoreReason?: string }>;
} {
  const rows = new Map<string, { event: string; action: string | null; status: string; ignoreReason?: string }>();
  return {
    rows,
    async insertIfAbsent(input) {
      if (rows.has(input.deliveryId)) return false;
      rows.set(input.deliveryId, { event: input.event, action: input.action, status: "processing" });
      return true;
    },
    async findByDeliveryId(deliveryId) {
      const row = rows.get(deliveryId);
      return row
        ? {
            deliveryId,
            event: row.event,
            action: row.action,
            status: row.status as "processing",
          }
        : null;
    },
    async updateState(deliveryId, update) {
      const row = rows.get(deliveryId);
      if (!row) return;
      row.status = update.status;
      if (update.status === "ignored") row.ignoreReason = update.reason;
    },
  };
}

function createAuditSink(): AuditEventSink & { events: AuditEventInsert[] } {
  const events: AuditEventInsert[] = [];
  return {
    events,
    async insert(event) {
      events.push(event);
    },
  };
}

function signedRequest(options: {
  deliveryId: string;
  event: string;
  body: unknown;
  secret?: string;
  signature?: string;
  correlationId?: string;
}): RawBodyRequest {
  const rawBody = Buffer.from(JSON.stringify(options.body), "utf8");
  const signature = options.signature ?? computeGitHubSignature(rawBody, options.secret ?? SECRET);
  return {
    headers: {
      "x-github-event": options.event,
      "x-github-delivery": options.deliveryId,
      "x-hub-signature-256": signature,
      ...(options.correlationId ? { "correlation-id": options.correlationId } : {}),
    },
    rawBody,
  } as unknown as RawBodyRequest;
}

function createResponse(): Response & {
  statusCode: number;
  payload: unknown;
  status(code: number): Response;
  json(body: unknown): Response;
} {
  const res = {
    statusCode: 200,
    payload: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.payload = body;
      return this;
    },
  };
  return res as Response & typeof res;
}

function pullRequestPayload(title: string, action = "opened"): Record<string, unknown> {
  return {
    action,
    number: 42,
    pull_request: {
      id: 9001,
      number: 42,
      title,
      state: "open",
      draft: false,
      user: { id: 7, login: "octocat" },
      head: { ref: "feat/demo", sha: "a".repeat(40), repo: { id: 123, full_name: "acme/demo" } },
      base: { ref: "main", sha: "b".repeat(40), repo: { id: 123, full_name: "acme/demo" } },
    },
    repository: {
      id: 123,
      name: "demo",
      full_name: "acme/demo",
      private: true,
      default_branch: "main",
      owner: { id: 5, login: "acme" },
    },
    installation: { id: 77 },
    sender: { id: 7, login: "octocat" },
  };
}

function setup(deps: {
  orgId?: string | null;
  secret?: string;
  store?: WebhookDeliveryStore;
} = {}) {
  const backend = createMemoryBackend();
  const store = deps.store ?? createWebhookDeliveryStore(backend);
  const audit = createAuditSink();
  const resolveOrgId = vi.fn(async () => deps.orgId === undefined ? ORG_ID : deps.orgId);
  const handler = createGitHubWebhookHandler({
    secret: deps.secret ?? SECRET,
    store,
    audit,
    resolveOrgId,
  });
  return { backend, audit, resolveOrgId, handler };
}

describe("captureRawWebhookBody middleware", () => {
  it("copies the exact raw buffer and calls next", () => {
    const raw = Buffer.from('{"hello":"world"}', "utf8");
    const req = { body: raw } as RawBodyRequest;
    const next = vi.fn() as unknown as NextFunction;
    captureRawWebhookBody(req, {} as Response, next);
    expect(req.rawBody).toBe(raw);
    expect(next).toHaveBeenCalledOnce();
  });

  it("clears rawBody when raw parsing was not applied", () => {
    const req = { body: { hello: "world" }, rawBody: Buffer.from("stale") } as unknown as RawBodyRequest;
    const next = vi.fn() as unknown as NextFunction;
    captureRawWebhookBody(req, {} as Response, next);
    expect(req.rawBody).toBeUndefined();
    expect(next).toHaveBeenCalledOnce();
  });
});

describe("GitHub webhook route", () => {
  it("accepts one signed delivery, claims it once, and writes a redacted audit event", async () => {
    const { backend, audit, handler } = setup();
    const title = "Fix token ghp_abcdefghijklmnopqrstuvwxyz0123456789 in docs";
    const req = signedRequest({
      deliveryId: "delivery-1",
      event: "pull_request",
      body: pullRequestPayload(title),
      correlationId: "corr-1",
    });
    const res = createResponse();

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.payload).toMatchObject({ status: "accepted", deliveryId: "delivery-1", event: "pull_request", action: "opened" });
    expect(backend.rows.get("delivery-1")?.status).toBe("processed");
    expect(audit.events).toHaveLength(1);
    expect(audit.events[0]).toMatchObject({
      orgId: ORG_ID,
      actorType: "github",
      actorId: "octocat",
      action: "github.webhook.pull_request.opened",
      subjectType: "pull_request",
      subjectId: "9001",
      correlationId: "delivery-1",
    });
    expect(JSON.stringify(audit.events[0].metadata)).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz0123456789");
    expect(audit.events[0].metadata).toMatchObject({ repositoryId: 123, pullRequestNumber: 42 });

    const duplicateRes = createResponse();
    await handler(req, duplicateRes);
    expect(duplicateRes.statusCode).toBe(200);
    expect(duplicateRes.payload).toMatchObject({ status: "duplicate", deliveryId: "delivery-1" });
    expect(audit.events).toHaveLength(1);
  });

  it("rejects an invalid signature before claiming a delivery or writing audit", async () => {
    const { backend, audit, handler } = setup();
    const req = signedRequest({
      deliveryId: "delivery-2",
      event: "pull_request",
      body: pullRequestPayload("hello"),
      signature: "sha256=" + "0".repeat(64),
      correlationId: "corr-2",
    });
    const res = createResponse();

    await handler(req, res);
    expect(res.statusCode).toBe(401);
    expect(res.payload).toMatchObject({
      error: { code: "invalid_signature", correlationId: "corr-2" },
    });
    expect(backend.rows.size).toBe(0);
    expect(audit.events).toHaveLength(0);
  });

  it("fails closed when no webhook secret is configured", async () => {
    const { backend, audit, handler } = setup({ secret: "" });
    const req = signedRequest({
      deliveryId: "delivery-3",
      event: "pull_request",
      body: pullRequestPayload("hello"),
      secret: SECRET,
    });
    const res = createResponse();

    await handler(req, res);
    expect(res.statusCode).toBe(503);
    expect(res.payload).toMatchObject({ error: { code: "webhook_not_configured" } });
    expect(backend.rows.size).toBe(0);
    expect(audit.events).toHaveLength(0);
  });

  it("rejects raw bodies over the configured limit", async () => {
    const { backend, audit, handler } = setup();
    const req = signedRequest({
      deliveryId: "delivery-4",
      event: "pull_request",
      body: pullRequestPayload("x".repeat(200)),
    });
    const res = createResponse();

    const smallLimitHandler = createGitHubWebhookHandler({
      secret: SECRET,
      store: createWebhookDeliveryStore(createMemoryBackend()),
      audit,
      resolveOrgId: async () => ORG_ID,
      maxBodyBytes: 64,
    });
    await smallLimitHandler(req, res);
    expect(res.statusCode).toBe(413);
    expect(res.payload).toMatchObject({ error: { code: "payload_too_large" } });
    expect(backend.rows.size).toBe(0);
    expect(audit.events).toHaveLength(0);
  });

  it("ignores non-allowlisted actions without emitting an audit event", async () => {
    const { backend, audit, handler } = setup();
    const req = signedRequest({
      deliveryId: "delivery-5",
      event: "pull_request",
      body: pullRequestPayload("hello", "assigned"),
    });
    const res = createResponse();

    await handler(req, res);
    expect(res.statusCode).toBe(200);
    expect(res.payload).toMatchObject({ status: "ignored", reason: "action_not_allowlisted" });
    expect(backend.rows.get("delivery-5")?.status).toBe("ignored");
    expect(backend.rows.get("delivery-5")?.ignoreReason).toBe("action_not_allowlisted");
    expect(audit.events).toHaveLength(0);
  });

  it("fails closed for an unregistered repository without fabricating a tenant", async () => {
    const { backend, audit, handler } = setup({ orgId: null });
    const req = signedRequest({
      deliveryId: "delivery-6",
      event: "pull_request",
      body: pullRequestPayload("hello"),
    });
    const res = createResponse();

    await handler(req, res);
    expect(res.statusCode).toBe(500);
    expect(res.payload).toMatchObject({ error: { code: "processing_failed" } });
    expect(backend.rows.get("delivery-6")?.status).toBe("failed");
    expect(audit.events).toHaveLength(0);
  });
});
