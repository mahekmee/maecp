import { describe, expect, it, vi } from "vitest";
import { computeGitHubSignature } from "@maecp/crypto";
import {
  computeRetryDelayMs,
  handleGitHubWebhookRequest,
  isAllowlistedEventAction,
  parseGitHubWebhookPayload,
  parseRateLimitHeaders,
  platformBranchName,
  shouldRetryStatus,
  verifyGitHubWebhook,
  type WebhookDeliveryRecord,
  type WebhookDeliveryStore,
} from "../src/index";

const SECRET = "test-webhook-secret";

function body(obj: unknown): Buffer {
  return Buffer.from(JSON.stringify(obj), "utf8");
}

function signedHeaders(raw: Buffer, event: string, delivery = "delivery-1") {
  return {
    "x-hub-signature-256": computeGitHubSignature(raw, SECRET),
    "x-github-event": event,
    "x-github-delivery": delivery,
  };
}

function pushPayload() {
  return {
    ref: "refs/heads/main",
    before: "0000000000000000000000000000000000000000",
    after: "1111111111111111111111111111111111111111",
    repository: {
      id: 10,
      name: "repo",
      full_name: "acme/repo",
      private: true,
      default_branch: "main",
      owner: { id: 1, login: "acme", type: "Organization" },
    },
    sender: { id: 2, login: "alice", type: "User" },
  };
}

function prPayload(action = "opened") {
  return {
    action,
    number: 42,
    pull_request: {
      id: 99,
      number: 42,
      title: "Add thing",
      state: "open",
      draft: false,
      merged: false,
      html_url: "https://github.com/acme/repo/pull/42",
      user: { id: 2, login: "alice", type: "User" },
      head: { ref: "feat/x", sha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", repo: { id: 10, full_name: "acme/repo" } },
      base: { ref: "main", sha: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", repo: { id: 10, full_name: "acme/repo" } },
    },
    repository: {
      id: 10,
      name: "repo",
      full_name: "acme/repo",
      private: true,
      default_branch: "main",
      owner: { id: 1, login: "acme", type: "Organization" },
    },
    sender: { id: 2, login: "alice", type: "User" },
  };
}

describe("webhook verification", () => {
  it("accepts a valid signed request", () => {
    const raw = body(pushPayload());
    const result = verifyGitHubWebhook({ headers: signedHeaders(raw, "push"), rawBody: raw, secret: SECRET });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.deliveryId).toBe("delivery-1");
      expect(result.event).toBe("push");
      expect(result.allowlistedEvent).toBe(true);
      expect(result.payloadHash).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it("rejects missing config, bad signature, bad event, bad delivery, oversize", () => {
    const raw = body(pushPayload());
    expect(verifyGitHubWebhook({ headers: signedHeaders(raw, "push"), rawBody: raw, secret: undefined })).toMatchObject({ ok: false, code: "webhook_not_configured", status: 503 });
    expect(verifyGitHubWebhook({ headers: { ...signedHeaders(raw, "push"), "x-hub-signature-256": "sha256=" + "0".repeat(64) }, rawBody: raw, secret: SECRET })).toMatchObject({ ok: false, code: "invalid_signature", status: 401 });
    expect(verifyGitHubWebhook({ headers: signedHeaders(raw, "push"), rawBody: raw, secret: SECRET, maxBodyBytes: 10 })).toMatchObject({ ok: false, code: "payload_too_large", status: 413 });
    expect(verifyGitHubWebhook({ headers: { ...signedHeaders(raw, "push"), "x-github-delivery": "" }, rawBody: raw, secret: SECRET })).toMatchObject({ ok: false, code: "invalid_delivery_id" });
    expect(verifyGitHubWebhook({ headers: { ...signedHeaders(raw, "push"), "x-github-event": "bad event" }, rawBody: raw, secret: SECRET })).toMatchObject({ ok: false, code: "invalid_event" });
    expect(verifyGitHubWebhook({ headers: signedHeaders(raw, "push"), rawBody: undefined, secret: SECRET })).toMatchObject({ ok: false, code: "invalid_payload" });
  });
});

describe("event allowlist and parsing", () => {
  it("allowlists known events/actions and rejects unknown", () => {
    expect(isAllowlistedEventAction("push", null)).toEqual({ allowed: true, reason: null });
    expect(isAllowlistedEventAction("pull_request", "opened")).toEqual({ allowed: true, reason: null });
    expect(isAllowlistedEventAction("pull_request", "locked")).toEqual({ allowed: false, reason: "action_not_allowlisted" });
    expect(isAllowlistedEventAction("repository", "created")).toEqual({ allowed: false, reason: "event_not_allowlisted" });
  });

  it("parses push and pull_request payloads defensively", () => {
    const push = parseGitHubWebhookPayload("push", "d1", body(pushPayload()));
    expect(push.ok).toBe(true);
    if (push.ok && push.value.event === "push") {
      expect(push.value.event).toBe("push");
      expect(push.value.repositoryFullName).toBe("acme/repo");
      expect(push.value.ref).toBe("refs/heads/main");
    }

    const pr = parseGitHubWebhookPayload("pull_request", "d2", body(prPayload("opened")));
    expect(pr.ok).toBe(true);
    if (pr.ok && pr.value.event === "pull_request") {
      expect(pr.value.action).toBe("opened");
      expect(pr.value.pullRequestNumber).toBe(42);
      expect(pr.value.headSha).toBe("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
    }
  });

  it("rejects malformed JSON and malformed payload shape", () => {
    expect(parseGitHubWebhookPayload("push", "d1", Buffer.from("{nope", "utf8"))).toMatchObject({ ok: false, code: "invalid_json" });
    expect(parseGitHubWebhookPayload("push", "d1", body({}))).toMatchObject({ ok: false, code: "invalid_payload" });
    expect(parseGitHubWebhookPayload("unknown_event", "d1", body(pushPayload()))).toMatchObject({ ok: false, code: "unsupported_event" });
  });
});

describe("webhook service dedupe and processing", () => {
  function makeStore(existing?: WebhookDeliveryRecord): WebhookDeliveryStore & { marks: string[] } {
    const marks: string[] = [];
    let stored = existing;
    return {
      marks,
      async claim(input) {
        if (stored) return { state: "duplicate", record: stored };
        stored = { ...input, status: "processing" };
        return { state: "claimed" };
      },
      async markProcessed(id) { marks.push(`processed:${id}`); if (stored) stored.status = "processed"; },
      async markIgnored(id, reason) { marks.push(`ignored:${id}:${reason}`); if (stored) stored.status = "ignored"; },
      async markFailed(id, error) { marks.push(`failed:${id}:${error.code}`); if (stored) stored.status = "failed"; },
    };
  }

  it("processes a new allowlisted delivery once", async () => {
    const raw = body(prPayload("opened"));
    const store = makeStore();
    const processor = { process: vi.fn(async () => {}) };
    const result = await handleGitHubWebhookRequest({ headers: signedHeaders(raw, "pull_request", "d-1"), rawBody: raw, secret: SECRET, store, processor });
    expect(result.status).toBe(200);
    expect(result.body.status).toBe("accepted");
    expect(processor.process).toHaveBeenCalledTimes(1);
    expect(store.marks).toEqual(["processed:d-1"]);
    expect(result.normalizedEvent?.event).toBe("pull_request");
  });

  it("returns duplicate without reprocessing", async () => {
    const raw = body(prPayload("opened"));
    const store = makeStore({ deliveryId: "d-1", event: "pull_request", action: "opened", payloadHash: "x", status: "processed" });
    const processor = { process: vi.fn(async () => {}) };
    const result = await handleGitHubWebhookRequest({ headers: signedHeaders(raw, "pull_request", "d-1"), rawBody: raw, secret: SECRET, store, processor });
    expect(result.body.status).toBe("duplicate");
    expect(processor.process).not.toHaveBeenCalled();
    expect(store.marks).toEqual([]);
  });

  it("ignores allowlisted event with disallowed action", async () => {
    const raw = body(prPayload("locked"));
    const store = makeStore();
    const processor = { process: vi.fn(async () => {}) };
    const result = await handleGitHubWebhookRequest({ headers: signedHeaders(raw, "pull_request", "d-2"), rawBody: raw, secret: SECRET, store, processor });
    expect(result.body).toMatchObject({ status: "ignored", reason: "action_not_allowlisted" });
    expect(processor.process).not.toHaveBeenCalled();
    expect(store.marks).toEqual(["ignored:d-2:action_not_allowlisted"]);
  });

  it("marks failed when processor throws and returns safe error", async () => {
    const raw = body(prPayload("opened"));
    const store = makeStore();
    const processor = { process: vi.fn(async () => { throw new Error("boom secret=ghp_abc"); }) };
    const result = await handleGitHubWebhookRequest({ headers: signedHeaders(raw, "pull_request", "d-3"), rawBody: raw, secret: SECRET, store, processor });
    expect(result.status).toBe(500);
    expect(result.body).toEqual({ error: { code: "processing_failed", message: "Webhook processing failed." } });
    expect(store.marks).toEqual(["failed:d-3:processing_failed"]);
  });
});

describe("rate limit helpers", () => {
  it("parses rate limit headers", () => {
    const snapshot = parseRateLimitHeaders({
      "x-ratelimit-limit": "5000",
      "x-ratelimit-remaining": "0",
      "x-ratelimit-reset": "1735689600",
      "retry-after": "30",
      "x-ratelimit-resource": "core",
    });
    expect(snapshot.limit).toBe(5000);
    expect(snapshot.remaining).toBe(0);
    expect(snapshot.retryAfterMs).toBe(30000);
    expect(snapshot.resetAt?.toISOString()).toBe("2025-01-01T00:00:00.000Z");
    expect(snapshot.resource).toBe("core");
  });

  it("computes retry delay with retry-after precedence and bounded backoff", () => {
    expect(computeRetryDelayMs({ attempt: 3, rateLimit: { limit: 5000, remaining: 0, resetAt: null, retryAfterMs: 5000, resource: "core" } })).toMatchObject({ reason: "retry_after", delayMs: 5000 });
    const backoff = computeRetryDelayMs({ attempt: 2, baseDelayMs: 1000, maxDelayMs: 10000, random: () => 0, rateLimit: null });
    expect(backoff.reason).toBe("backoff");
    expect(backoff.delayMs).toBe(4000);
    expect(shouldRetryStatus(429)).toBe(true);
    expect(shouldRetryStatus(503)).toBe(true);
    expect(shouldRetryStatus(400)).toBe(false);
  });
});

describe("branch naming", () => {
  it("builds a safe platform branch name", () => {
    expect(platformBranchName({ taskId: "task 123", attemptId: "attempt/1" })).toBe("maecp/task-123/attempt-1");
    expect(() => platformBranchName({ taskId: "..." })).not.toThrow();
  });
});
