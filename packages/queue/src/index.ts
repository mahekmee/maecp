/**
 * @maecp/queue — durable job state machine (pure domain).
 *
 * No DB/network. Callers persist transitions atomically (e.g. conditional
 * UPDATE ... WHERE status = ... AND lease_token = ...). This module computes
 * the next legal state and guards against stale workers via fencing tokens.
 */

import { z } from "zod";
import { randomUUID } from "node:crypto";

export const JobStatusEnum = z.enum([
  "queued",
  "leased",
  "running",
  "completed",
  "failed",
  "dead_letter",
  "cancelled",
]);
export type JobStatus = z.infer<typeof JobStatusEnum>;

export const JobRecordSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  status: JobStatusEnum,
  attemptCount: z.number().int().min(0),
  maxAttempts: z.number().int().min(1),
  leaseToken: z.string().nullable(),
  leaseOwner: z.string().nullable(),
  leaseExpiresAt: z.string().datetime().nullable(),
  availableAt: z.string().datetime(),
  lastErrorCode: z.string().max(128).nullable().optional(),
  lastErrorMessage: z.string().max(500).nullable().optional(),
});
export type JobRecord = z.infer<typeof JobRecordSchema>;

export interface JobError {
  code: string;
  message: string;
  retryable?: boolean;
}

export function computeBackoffMs(attemptCount: number, baseMs = 1000, maxMs = 60_000): number {
  const attempt = Math.max(0, attemptCount);
  return Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, attempt - 1)));
}

export function createQueuedJob(input: {
  id?: string;
  type: string;
  maxAttempts?: number;
  availableAt?: Date;
  now?: Date;
}): JobRecord {
  const now = input.now ?? new Date();
  return JobRecordSchema.parse({
    id: input.id ?? randomUUID(),
    type: input.type,
    status: "queued",
    attemptCount: 0,
    maxAttempts: input.maxAttempts ?? 5,
    leaseToken: null,
    leaseOwner: null,
    leaseExpiresAt: null,
    availableAt: (input.availableAt ?? now).toISOString(),
    lastErrorCode: null,
    lastErrorMessage: null,
  });
}

export type TransitionFailureCode = "invalid_state" | "lease_mismatch" | "lease_expired" | "not_due";

export type TransitionResult =
  | { ok: true; job: JobRecord }
  | { ok: false; code: TransitionFailureCode; message: string };

function fail(code: TransitionFailureCode, message: string): TransitionResult {
  return { ok: false, code, message };
}

function hasLiveLease(job: JobRecord, leaseToken: string, now: Date): TransitionResult | null {
  if (job.leaseToken !== leaseToken) {
    return fail("lease_mismatch", "Lease token does not match the current lease");
  }
  if (!job.leaseExpiresAt || Date.parse(job.leaseExpiresAt) <= now.getTime()) {
    return fail("lease_expired", "Job lease has expired");
  }
  return null;
}

export function claimJob(
  job: JobRecord,
  input: { owner: string; leaseMs: number; now?: Date; leaseToken?: string },
): TransitionResult {
  const now = input.now ?? new Date();
  if (job.status !== "queued" && job.status !== "failed") {
    return fail("invalid_state", `Cannot claim job from status ${job.status}`);
  }
  if (Date.parse(job.availableAt) > now.getTime()) {
    return fail("not_due", "Job is not available yet");
  }
  if (job.attemptCount >= job.maxAttempts) {
    return fail("invalid_state", "Job has exhausted max attempts");
  }
  if (input.leaseMs <= 0 || input.leaseMs > 60 * 60 * 1000) {
    return fail("invalid_state", "Lease duration must be between 1ms and 1 hour");
  }
  const leaseToken = input.leaseToken ?? randomUUID();
  return {
    ok: true,
    job: {
      ...job,
      status: "leased",
      attemptCount: job.attemptCount + 1,
      leaseToken,
      leaseOwner: input.owner,
      leaseExpiresAt: new Date(now.getTime() + input.leaseMs).toISOString(),
    },
  };
}

export function startJob(
  job: JobRecord,
  input: { leaseToken: string; now?: Date },
): TransitionResult {
  const now = input.now ?? new Date();
  if (job.status !== "leased") {
    return fail("invalid_state", `Cannot start job from status ${job.status}`);
  }
  const leaseError = hasLiveLease(job, input.leaseToken, now);
  if (leaseError) return leaseError;
  return { ok: true, job: { ...job, status: "running" } };
}

export function renewLease(
  job: JobRecord,
  input: { leaseToken: string; leaseMs: number; now?: Date },
): TransitionResult {
  const now = input.now ?? new Date();
  if (job.status !== "leased" && job.status !== "running") {
    return fail("invalid_state", `Cannot renew lease from status ${job.status}`);
  }
  const leaseError = hasLiveLease(job, input.leaseToken, now);
  if (leaseError) return leaseError;
  if (input.leaseMs <= 0 || input.leaseMs > 60 * 60 * 1000) {
    return fail("invalid_state", "Lease duration must be between 1ms and 1 hour");
  }
  return {
    ok: true,
    job: { ...job, leaseExpiresAt: new Date(now.getTime() + input.leaseMs).toISOString() },
  };
}

export function completeJob(
  job: JobRecord,
  input: { leaseToken: string; now?: Date },
): TransitionResult {
  const now = input.now ?? new Date();
  if (job.status !== "running" && job.status !== "leased") {
    return fail("invalid_state", `Cannot complete job from status ${job.status}`);
  }
  const leaseError = hasLiveLease(job, input.leaseToken, now);
  if (leaseError) return leaseError;
  return {
    ok: true,
    job: {
      ...job,
      status: "completed",
      leaseToken: null,
      leaseOwner: null,
      leaseExpiresAt: null,
      lastErrorCode: null,
      lastErrorMessage: null,
    },
  };
}

export function failJob(
  job: JobRecord,
  input: {
    leaseToken: string;
    error: JobError;
    now?: Date;
    baseBackoffMs?: number;
    maxBackoffMs?: number;
  },
): TransitionResult {
  const now = input.now ?? new Date();
  if (job.status !== "running" && job.status !== "leased") {
    return fail("invalid_state", `Cannot fail job from status ${job.status}`);
  }
  const leaseError = hasLiveLease(job, input.leaseToken, now);
  if (leaseError) return leaseError;

  const retryable = input.error.retryable !== false;
  const canRetry = retryable && job.attemptCount < job.maxAttempts;
  if (canRetry) {
    const backoffMs = computeBackoffMs(job.attemptCount, input.baseBackoffMs, input.maxBackoffMs);
    return {
      ok: true,
      job: {
        ...job,
        status: "failed",
        leaseToken: null,
        leaseOwner: null,
        leaseExpiresAt: null,
        availableAt: new Date(now.getTime() + backoffMs).toISOString(),
        lastErrorCode: input.error.code.slice(0, 128),
        lastErrorMessage: input.error.message.slice(0, 500),
      },
    };
  }
  return {
    ok: true,
    job: {
      ...job,
      status: "dead_letter",
      leaseToken: null,
      leaseOwner: null,
      leaseExpiresAt: null,
      lastErrorCode: input.error.code.slice(0, 128),
      lastErrorMessage: input.error.message.slice(0, 500),
    },
  };
}

export function cancelJob(job: JobRecord): TransitionResult {
  if (job.status === "completed" || job.status === "dead_letter" || job.status === "cancelled") {
    return fail("invalid_state", `Cannot cancel job from status ${job.status}`);
  }
  return {
    ok: true,
    job: {
      ...job,
      status: "cancelled",
      leaseToken: null,
      leaseOwner: null,
      leaseExpiresAt: null,
    },
  };
}

export function reclaimExpiredLease(
  job: JobRecord,
  input: { now?: Date } = {},
): TransitionResult {
  const now = input.now ?? new Date();
  if (job.status !== "leased" && job.status !== "running") {
    return fail("invalid_state", `Cannot reclaim job from status ${job.status}`);
  }
  if (!job.leaseExpiresAt || Date.parse(job.leaseExpiresAt) > now.getTime()) {
    return fail("invalid_state", "Lease is not expired");
  }
  if (job.attemptCount >= job.maxAttempts) {
    return {
      ok: true,
      job: {
        ...job,
        status: "dead_letter",
        leaseToken: null,
        leaseOwner: null,
        leaseExpiresAt: null,
        lastErrorCode: job.lastErrorCode ?? "lease_expired",
        lastErrorMessage: job.lastErrorMessage ?? "Worker lease expired with no attempts remaining",
      },
    };
  }
  return {
    ok: true,
    job: {
      ...job,
      status: "queued",
      leaseToken: null,
      leaseOwner: null,
      leaseExpiresAt: null,
      availableAt: now.toISOString(),
      lastErrorCode: "lease_expired",
      lastErrorMessage: "Worker lease expired before completion",
    },
  };
}
