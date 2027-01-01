import { describe, expect, it } from "vitest";
import {
  cancelJob,
  claimJob,
  completeJob,
  computeBackoffMs,
  createQueuedJob,
  failJob,
  reclaimExpiredLease,
  renewLease,
  startJob,
} from "../src/index";

const NOW = new Date("2026-12-28T12:00:00.000Z");

describe("queue job state machine", () => {
  it("creates a queued job with defaults", () => {
    const job = createQueuedJob({ id: "j1", type: "sync_repo", now: NOW });
    expect(job.status).toBe("queued");
    expect(job.attemptCount).toBe(0);
    expect(job.maxAttempts).toBe(5);
    expect(job.availableAt).toBe(NOW.toISOString());
  });

  it("claims, starts, renews, and completes with fencing token", () => {
    const queued = createQueuedJob({ id: "j1", type: "sync", now: NOW });
    const claimed = claimJob(queued, { owner: "worker-1", leaseMs: 30_000, now: NOW, leaseToken: "lease-1" });
    expect(claimed.ok).toBe(true);
    if (!claimed.ok) return;
    expect(claimed.job.status).toBe("leased");
    expect(claimed.job.attemptCount).toBe(1);
    expect(claimed.job.leaseToken).toBe("lease-1");

    const started = startJob(claimed.job, { leaseToken: "lease-1", now: new Date(NOW.getTime() + 1000) });
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const renewed = renewLease(started.job, { leaseToken: "lease-1", leaseMs: 30_000, now: new Date(NOW.getTime() + 10_000) });
    expect(renewed.ok).toBe(true);
    if (!renewed.ok) return;
    expect(renewed.job.leaseExpiresAt).toBe(new Date(NOW.getTime() + 40_000).toISOString());

    const done = completeJob(renewed.job, { leaseToken: "lease-1", now: new Date(NOW.getTime() + 11_000) });
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    expect(done.job.status).toBe("completed");
    expect(done.job.leaseToken).toBeNull();
  });

  it("rejects stale lease token (fencing)", () => {
    const queued = createQueuedJob({ id: "j1", type: "sync", now: NOW });
    const claimed = claimJob(queued, { owner: "worker-1", leaseMs: 30_000, now: NOW, leaseToken: "lease-1" });
    if (!claimed.ok) throw new Error("expected claim");
    const stale = completeJob(claimed.job, { leaseToken: "lease-old", now: NOW });
    expect(stale).toMatchObject({ ok: false, code: "lease_mismatch" });
  });

  it("rejects expired lease operations", () => {
    const queued = createQueuedJob({ id: "j1", type: "sync", now: NOW });
    const claimed = claimJob(queued, { owner: "worker-1", leaseMs: 1000, now: NOW, leaseToken: "lease-1" });
    if (!claimed.ok) throw new Error("expected claim");
    const expired = startJob(claimed.job, { leaseToken: "lease-1", now: new Date(NOW.getTime() + 2000) });
    expect(expired).toMatchObject({ ok: false, code: "lease_expired" });
  });

  it("retries retryable failures with backoff then dead-letters at max attempts", () => {
    const queued = createQueuedJob({ id: "j1", type: "sync", now: NOW, maxAttempts: 2 });
    const c1 = claimJob(queued, { owner: "w", leaseMs: 1000, now: NOW, leaseToken: "l1" });
    if (!c1.ok) throw new Error("claim");
    const f1 = failJob(c1.job, { leaseToken: "l1", error: { code: "boom", message: "temporary" }, now: new Date(NOW.getTime() + 10), baseBackoffMs: 1000 });
    expect(f1.ok).toBe(true);
    if (!f1.ok) return;
    expect(f1.job.status).toBe("failed");
    expect(f1.job.availableAt).toBe(new Date(NOW.getTime() + 10 + 1000).toISOString());
    expect(f1.job.lastErrorCode).toBe("boom");

    const c2 = claimJob(f1.job, { owner: "w", leaseMs: 1000, now: new Date(NOW.getTime() + 2000), leaseToken: "l2" });
    if (!c2.ok) throw new Error("claim2");
    const f2 = failJob(c2.job, { leaseToken: "l2", error: { code: "boom", message: "again" }, now: new Date(NOW.getTime() + 2010), baseBackoffMs: 1000 });
    expect(f2.ok).toBe(true);
    if (!f2.ok) return;
    expect(f2.job.status).toBe("dead_letter");
  });

  it("dead-letters non-retryable failures immediately", () => {
    const queued = createQueuedJob({ id: "j1", type: "sync", now: NOW, maxAttempts: 5 });
    const c1 = claimJob(queued, { owner: "w", leaseMs: 1000, now: NOW, leaseToken: "l1" });
    if (!c1.ok) throw new Error("claim");
    const f1 = failJob(c1.job, { leaseToken: "l1", error: { code: "bad_input", message: "nope", retryable: false }, now: NOW });
    expect(f1.ok).toBe(true);
    if (!f1.ok) return;
    expect(f1.job.status).toBe("dead_letter");
  });

  it("reclaims expired leases back to queued or dead-letters when attempts exhausted", () => {
    const queued = createQueuedJob({ id: "j1", type: "sync", now: NOW, maxAttempts: 1 });
    const c1 = claimJob(queued, { owner: "w", leaseMs: 1000, now: NOW, leaseToken: "l1" });
    if (!c1.ok) throw new Error("claim");
    const reclaimed = reclaimExpiredLease(c1.job, { now: new Date(NOW.getTime() + 5000) });
    expect(reclaimed.ok).toBe(true);
    if (!reclaimed.ok) return;
    expect(reclaimed.job.status).toBe("dead_letter");

    const queued2 = createQueuedJob({ id: "j2", type: "sync", now: NOW, maxAttempts: 2 });
    const c2 = claimJob(queued2, { owner: "w", leaseMs: 1000, now: NOW, leaseToken: "l2" });
    if (!c2.ok) throw new Error("claim");
    const reclaimed2 = reclaimExpiredLease(c2.job, { now: new Date(NOW.getTime() + 5000) });
    expect(reclaimed2.ok).toBe(true);
    if (!reclaimed2.ok) return;
    expect(reclaimed2.job.status).toBe("queued");
    expect(reclaimed2.job.leaseToken).toBeNull();
  });

  it("computes bounded backoff", () => {
    expect(computeBackoffMs(1, 1000, 60000)).toBe(1000);
    expect(computeBackoffMs(2, 1000, 60000)).toBe(2000);
    expect(computeBackoffMs(10, 1000, 60000)).toBe(60000);
  });
});
