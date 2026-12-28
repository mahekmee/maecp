/**
 * Approval records and lifecycle validation.
 *
 * Approvals are bound to the organization, exact action, subject, revision
 * (for example a head SHA), and policy version. Execution must re-validate the
 * approval against current state and consume it immediately before acting.
 *
 * Separation of duties is enforced in code: only a human user can decide an
 * approval, and the requester cannot decide their own request.
 */

import { z } from "zod";
import { ActorKindEnum } from "./catalog";

export const ApprovalStatusEnum = z.enum([
  "pending",
  "approved",
  "denied",
  "expired",
  "revoked",
  "consumed",
]);
export type ApprovalStatus = z.infer<typeof ApprovalStatusEnum>;

export const ApprovalSchema = z.object({
  id: z.string().min(1).max(128),
  orgId: z.string().min(1).max(128),
  action: z.string().min(1).max(128),
  subjectId: z.string().min(1).max(256),
  revision: z.string().min(1).max(256),
  policyVersion: z.string().min(1).max(64),
  status: ApprovalStatusEnum,
  requestedById: z.string().min(1).max(128),
  requestedByKind: ActorKindEnum,
  decidedById: z.string().min(1).max(128).nullable(),
  decidedByKind: ActorKindEnum.nullable(),
  expiresAt: z.string().datetime(),
  consumedAt: z.string().datetime().nullable().optional(),
  reason: z.string().max(2000).optional(),
});
export type Approval = z.infer<typeof ApprovalSchema>;

export type ApprovalIssue =
  | "missing"
  | "invalid"
  | "tenant_mismatch"
  | "action_mismatch"
  | "subject_mismatch"
  | "revision_mismatch"
  | "policy_version_mismatch"
  | "consumed"
  | "not_approved"
  | "expired"
  | "decider_not_human"
  | "self_approved";

export interface ApprovalBinding {
  orgId: string;
  action: string;
  subjectId: string | null | undefined;
  revision: string | null | undefined;
  policyVersion: string;
  now: Date;
}

export type ApprovalValidation = { ok: true } | { ok: false; issue: ApprovalIssue };

/**
 * Validate that an approval is currently usable for the supplied binding.
 * Does not mutate the approval; use `consumeApproval` immediately before the
 * guarded action executes.
 */
export function validateApproval(approval: unknown, binding: ApprovalBinding): ApprovalValidation {
  const parsed = ApprovalSchema.safeParse(approval);
  if (!parsed.success) {
    return { ok: false, issue: "invalid" };
  }
  const record = parsed.data;

  if (record.orgId !== binding.orgId) {
    return { ok: false, issue: "tenant_mismatch" };
  }
  if (record.action !== binding.action) {
    return { ok: false, issue: "action_mismatch" };
  }
  if (!binding.subjectId || record.subjectId !== binding.subjectId) {
    return { ok: false, issue: "subject_mismatch" };
  }
  if (!binding.revision || record.revision !== binding.revision) {
    return { ok: false, issue: "revision_mismatch" };
  }
  if (record.policyVersion !== binding.policyVersion) {
    return { ok: false, issue: "policy_version_mismatch" };
  }
  if (record.status === "consumed" || record.consumedAt) {
    return { ok: false, issue: "consumed" };
  }
  if (record.status !== "approved") {
    return { ok: false, issue: "not_approved" };
  }

  const expiresAtMs = Date.parse(record.expiresAt);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= binding.now.getTime()) {
    return { ok: false, issue: "expired" };
  }

  if (record.decidedById === null || record.decidedByKind !== "user") {
    return { ok: false, issue: "decider_not_human" };
  }
  if (record.decidedById === record.requestedById) {
    return { ok: false, issue: "self_approved" };
  }

  return { ok: true };
}

export type ConsumeApprovalResult =
  | { ok: true; approval: Approval }
  | { ok: false; issue: ApprovalIssue };

/**
 * Validate and consume an approval in one step. Callers must persist the
 * returned `consumed` status atomically before performing the guarded action
 * (for example with a conditional UPDATE on status = 'approved').
 */
export function consumeApproval(approval: unknown, binding: ApprovalBinding): ConsumeApprovalResult {
  const validation = validateApproval(approval, binding);
  if (!validation.ok) {
    return validation;
  }
  const parsed = ApprovalSchema.parse(approval);
  return {
    ok: true,
    approval: {
      ...parsed,
      status: "consumed",
      consumedAt: binding.now.toISOString(),
    },
  };
}

export interface CreateApprovalRequestInput {
  id: string;
  orgId: string;
  action: string;
  subjectId: string;
  revision: string;
  policyVersion: string;
  requestedById: string;
  requestedByKind: z.infer<typeof ActorKindEnum>;
  ttlMs: number;
  now?: Date;
  reason?: string;
}

const MAX_APPROVAL_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Build a pending approval request with a bounded expiry. The record is pure
 * data; callers persist it through their approval store.
 */
export function createApprovalRequest(input: CreateApprovalRequestInput): Approval {
  if (!Number.isFinite(input.ttlMs) || input.ttlMs <= 0 || input.ttlMs > MAX_APPROVAL_TTL_MS) {
    throw new Error(`Approval ttlMs must be between 1 and ${MAX_APPROVAL_TTL_MS}`);
  }
  const now = input.now ?? new Date();

  return ApprovalSchema.parse({
    id: input.id,
    orgId: input.orgId,
    action: input.action,
    subjectId: input.subjectId,
    revision: input.revision,
    policyVersion: input.policyVersion,
    status: "pending",
    requestedById: input.requestedById,
    requestedByKind: input.requestedByKind,
    decidedById: null,
    decidedByKind: null,
    expiresAt: new Date(now.getTime() + input.ttlMs).toISOString(),
    consumedAt: null,
    ...(input.reason ? { reason: input.reason } : {}),
  });
}
