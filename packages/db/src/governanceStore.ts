/**
 * Durable policy and approval governance for MAECP.
 *
 * Split into a pure state-machine kernel (`createGovernanceStore`) and a
 * Drizzle/PostgreSQL backend (`createDrizzleGovernanceBackend`). All security
 * invariants — tenant isolation, versioned default-deny policy, human-only
 * decisions, separation of duties, revision/policy-version binding, atomic
 * approval consume, and redacted audit events — are enforced in code outside
 * model prompts.
 *
 * The Drizzle backend uses conditional UPDATEs so concurrent decisions or
 * replays cannot reuse an approval. Only the pure kernel is deterministically
 * tested here; the SQL adapter requires live PostgreSQL verification.
 */

import { and, eq, gt, ne } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { redactSecrets, redactValue } from "@maecp/crypto";
import {
  ApprovalSchema,
  PolicyConfigSchema,
  consumeApproval,
  createApprovalRequest,
  isKnownAction,
  type ActorKind,
  type Approval,
  type ApprovalBinding,
  type ApprovalIssue,
  type CreateApprovalRequestInput,
  type PolicyConfig,
} from "@maecp/policy";
import {
  approvalRequests,
  organizationPolicies,
  type Database,
} from "./index";

export interface PolicyVersionRecord {
  orgId: string;
  version: string;
  config: PolicyConfig;
  createdAt: Date;
  activatedAt: Date | null;
}

export interface GovernanceAuditEvent {
  orgId: string;
  actorType: string;
  actorId: string;
  action: string;
  subjectType: string;
  subjectId: string;
  correlationId: string | null;
  metadata: Record<string, unknown>;
  occurredAt: Date;
}

export interface GovernanceAuditSink {
  append(event: GovernanceAuditEvent): Promise<void>;
}

/** Only authenticated human admins/owners may change policy or decide approvals. */
export interface GovernanceActor {
  kind: "user";
  id: string;
  role: "admin" | "owner";
}

export interface GovernanceBackend {
  getActivePolicy(orgId: string): Promise<PolicyVersionRecord | null>;
  /** Returns false if the version already exists for the org. */
  activatePolicy(input: {
    orgId: string;
    version: string;
    config: PolicyConfig;
    activatedBy: string;
    now: Date;
  }): Promise<boolean>;
  /** Returns false on a duplicate approval ID. */
  insertApproval(approval: Approval): Promise<boolean>;
  findApproval(input: { orgId: string; approvalId: string }): Promise<Approval | null>;
  /** Atomic conditional decision; returns null if the approval is no longer decidable. */
  decideApproval(input: {
    orgId: string;
    approvalId: string;
    decision: "approved" | "denied";
    decidedById: string;
    now: Date;
  }): Promise<Approval | null>;
  /** Atomic conditional consume; false if the approval was already consumed or invalid. */
  consumeApproval(input: {
    orgId: string;
    approvalId: string;
    binding: ApprovalBinding;
    consumedAt: Date;
  }): Promise<boolean>;
}

export type GovernanceErrorCode =
  | "invalid_actor"
  | "invalid_policy_config"
  | "version_already_exists"
  | "policy_version_mismatch"
  | "duplicate_approval"
  | "invalid_approval"
  | "approval_not_found"
  | "approval_unusable"
  | "consume_conflict";

export type GovernanceResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: GovernanceErrorCode; issue?: ApprovalIssue };

export interface RequestApprovalInput {
  orgId: string;
  id: string;
  action: string;
  subjectId: string;
  revision: string;
  requestedById: string;
  requestedByKind: ActorKind;
  ttlMs: number;
  reason?: string;
  now?: Date;
}

const REDACT_OPTIONS = { maxDepth: 3, maxStringLength: 256 } as const;

function isGovernanceActor(actor: unknown): actor is GovernanceActor {
  return (
    !!actor &&
    typeof actor === "object" &&
    (actor as { kind?: unknown }).kind === "user" &&
    ((actor as { role?: unknown }).role === "admin" || (actor as { role?: unknown }).role === "owner") &&
    typeof (actor as { id?: unknown }).id === "string" &&
    (actor as { id: string }).id.length > 0
  );
}

function makeAuditEvent(input: {
  orgId: string;
  actorType: string;
  actorId: string;
  action: string;
  subjectType: string;
  subjectId: string;
  correlationId?: string | null;
  metadata: Record<string, unknown>;
  occurredAt: Date;
}): GovernanceAuditEvent {
  return {
    orgId: input.orgId,
    actorType: input.actorType,
    actorId: String(redactValue(input.actorId, REDACT_OPTIONS)),
    action: input.action,
    subjectType: input.subjectType,
    subjectId: String(redactValue(input.subjectId, REDACT_OPTIONS)),
    correlationId: input.correlationId ?? null,
    metadata: redactValue(input.metadata, REDACT_OPTIONS) as Record<string, unknown>,
    occurredAt: input.occurredAt,
  };
}

/**
 * Pure governance orchestration. `audit.append` failures propagate so a
 * caller cannot execute a guarded action after an audit write fails.
 */
export function createGovernanceStore(
  backend: GovernanceBackend,
  audit: GovernanceAuditSink,
): {
  getActivePolicy(orgId: string): Promise<PolicyConfig | null>;
  activatePolicy(input: {
    orgId: string;
    version: string;
    config: unknown;
    actor: unknown;
    now?: Date;
  }): Promise<GovernanceResult<{ version: string }>>;
  requestApproval(input: RequestApprovalInput): Promise<GovernanceResult<Approval>>;
  decideApproval(input: {
    orgId: string;
    approvalId: string;
    decision: "approved" | "denied";
    actor: unknown;
    now?: Date;
  }): Promise<GovernanceResult<Approval>>;
  consumeApproval(input: {
    orgId: string;
    approvalId: string;
    binding: Omit<ApprovalBinding, "orgId" | "now">;
    now?: Date;
  }): Promise<GovernanceResult<Approval>>;
} {
  async function activePolicy(orgId: string): Promise<PolicyVersionRecord | null> {
    const record = await backend.getActivePolicy(orgId);
    if (!record || record.orgId !== orgId) return null;
    const parsed = PolicyConfigSchema.safeParse(record.config);
    return parsed.success && parsed.data.version === record.version ? { ...record, config: parsed.data } : null;
  }

  async function emit(input: Parameters<typeof makeAuditEvent>[0]): Promise<void> {
    await audit.append(makeAuditEvent(input));
  }

  return {
    async getActivePolicy(orgId) {
      return (await activePolicy(orgId))?.config ?? null;
    },

    async activatePolicy(input) {
      const now = input.now ?? new Date();
      if (!isGovernanceActor(input.actor)) {
        await emit({
          orgId: input.orgId,
          actorType: "unknown",
          actorId: "unauthenticated",
          action: "policy.activation_denied",
          subjectType: "policy",
          subjectId: input.version ?? "unknown",
          metadata: { reason: "invalid_actor" },
          occurredAt: now,
        });
        return { ok: false, code: "invalid_actor" };
      }
      const parsed = PolicyConfigSchema.safeParse(input.config);
      if (!parsed.success) {
        await emit({
          orgId: input.orgId,
          actorType: "user",
          actorId: input.actor.id,
          action: "policy.activation_denied",
          subjectType: "policy",
          subjectId: input.version ?? "unknown",
          metadata: { reason: "invalid_policy_config" },
          occurredAt: now,
        });
        return { ok: false, code: "invalid_policy_config" };
      }
      const activated = await backend.activatePolicy({
        orgId: input.orgId,
        version: parsed.data.version,
        config: parsed.data,
        activatedBy: input.actor.id,
        now,
      });
      if (!activated) {
        await emit({
          orgId: input.orgId,
          actorType: "user",
          actorId: input.actor.id,
          action: "policy.activation_denied",
          subjectType: "policy",
          subjectId: parsed.data.version,
          metadata: { reason: "version_already_exists" },
          occurredAt: now,
        });
        return { ok: false, code: "version_already_exists" };
      }
      await emit({
        orgId: input.orgId,
        actorType: "user",
        actorId: input.actor.id,
        action: "policy.activated",
        subjectType: "policy",
        subjectId: parsed.data.version,
        metadata: { version: parsed.data.version, autonomyLevel: parsed.data.autonomyLevel },
        occurredAt: now,
      });
      return { ok: true, value: { version: parsed.data.version } };
    },

    async requestApproval(input) {
      const now = input.now ?? new Date();
      const deny = async (code: GovernanceErrorCode, issue?: ApprovalIssue) => {
        await emit({
          orgId: input.orgId,
          actorType: input.requestedByKind,
          actorId: input.requestedById,
          action: "approval.request_denied",
          subjectType: "approval",
          subjectId: input.id || "unknown",
          correlationId: input.id || null,
          metadata: { reason: code, ...(issue ? { issue } : {}) },
          occurredAt: now,
        });
        return { ok: false as const, code, ...(issue ? { issue } : {}) };
      };
      const policy = await activePolicy(input.orgId);
      if (!policy) {
        return deny("invalid_policy_config");
      }
      if (!isKnownAction(input.action)) {
        return deny("invalid_approval", "action_mismatch");
      }
      // Policy version is bound server-side from the currently active policy;
      // clients cannot pin an approval to an older or weaker policy version.
      const requestInput: CreateApprovalRequestInput = {
        id: input.id,
        orgId: input.orgId,
        action: input.action,
        subjectId: input.subjectId,
        revision: input.revision,
        policyVersion: policy.version,
        requestedById: input.requestedById,
        requestedByKind: input.requestedByKind,
        ttlMs: input.ttlMs,
        now,
        ...(input.reason ? { reason: redactSecrets(input.reason).slice(0, 2000) } : {}),
      };
      let approval: Approval;
      try {
        approval = createApprovalRequest(requestInput);
      } catch {
        return deny("invalid_approval");
      }
      const inserted = await backend.insertApproval(approval);
      if (!inserted) {
        return deny("duplicate_approval");
      }
      await emit({
        orgId: input.orgId,
        actorType: requestInput.requestedByKind,
        actorId: requestInput.requestedById,
        action: "approval.requested",
        subjectType: "approval",
        subjectId: approval.id,
        correlationId: approval.id,
        metadata: {
          action: approval.action,
          subjectId: approval.subjectId,
          revision: approval.revision,
          policyVersion: approval.policyVersion,
          expiresAt: approval.expiresAt,
        },
        occurredAt: now,
      });
      return { ok: true, value: approval };
    },

    async decideApproval(input) {
      const now = input.now ?? new Date();
      const deny = async (
        actorType: string,
        actorId: string,
        code: GovernanceErrorCode,
        issue?: ApprovalIssue,
      ) => {
        await emit({
          orgId: input.orgId,
          actorType,
          actorId,
          action: "approval.decision_denied",
          subjectType: "approval",
          subjectId: input.approvalId || "unknown",
          correlationId: input.approvalId || null,
          metadata: { reason: code, ...(issue ? { issue } : {}) },
          occurredAt: now,
        });
        return { ok: false as const, code, ...(issue ? { issue } : {}) };
      };
      if (!isGovernanceActor(input.actor)) {
        return deny("unknown", "unauthenticated", "invalid_actor");
      }
      const existing = await backend.findApproval({ orgId: input.orgId, approvalId: input.approvalId });
      if (!existing || existing.orgId !== input.orgId || existing.id !== input.approvalId) {
        return deny("user", input.actor.id, "approval_not_found");
      }
      if (existing.status !== "pending" || existing.requestedById === input.actor.id) {
        return deny(
          "user",
          input.actor.id,
          "approval_unusable",
          existing.status !== "pending" ? "not_approved" : "self_approved",
        );
      }
      if (Date.parse(existing.expiresAt) <= now.getTime()) {
        return deny("user", input.actor.id, "approval_unusable", "expired");
      }
      const decided = await backend.decideApproval({
        orgId: input.orgId,
        approvalId: input.approvalId,
        decision: input.decision,
        decidedById: input.actor.id,
        now,
      });
      if (!decided) {
        return deny("user", input.actor.id, "approval_unusable", "consumed");
      }
      await emit({
        orgId: input.orgId,
        actorType: "user",
        actorId: input.actor.id,
        action: `approval.${input.decision}`,
        subjectType: "approval",
        subjectId: decided.id,
        correlationId: decided.id,
        metadata: {
          action: decided.action,
          subjectId: decided.subjectId,
          revision: decided.revision,
          policyVersion: decided.policyVersion,
        },
        occurredAt: now,
      });
      return { ok: true, value: decided };
    },

    async consumeApproval(input) {
      const now = input.now ?? new Date();
      const deny = async (code: GovernanceErrorCode, issue?: ApprovalIssue) => {
        await emit({
          orgId: input.orgId,
          actorType: "service",
          actorId: "governance-store",
          action: "approval.consume_denied",
          subjectType: "approval",
          subjectId: input.approvalId || "unknown",
          correlationId: input.approvalId || null,
          metadata: { reason: code, ...(issue ? { issue } : {}) },
          occurredAt: now,
        });
        return { ok: false as const, code, ...(issue ? { issue } : {}) };
      };
      const policy = await activePolicy(input.orgId);
      if (!policy || policy.version !== input.binding.policyVersion) {
        return deny("policy_version_mismatch");
      }
      const existing = await backend.findApproval({ orgId: input.orgId, approvalId: input.approvalId });
      if (!existing || existing.orgId !== input.orgId || existing.id !== input.approvalId) {
        return deny("approval_not_found");
      }
      const binding: ApprovalBinding = { orgId: input.orgId, ...input.binding, now };
      const validated = consumeApproval(existing, binding);
      if (!validated.ok) {
        await emit({
          orgId: input.orgId,
          actorType: "service",
          actorId: "governance-store",
          action: "approval.consume_denied",
          subjectType: "approval",
          subjectId: input.approvalId,
          correlationId: input.approvalId,
          metadata: { issue: validated.issue },
          occurredAt: now,
        });
        return { ok: false, code: "approval_unusable", issue: validated.issue };
      }
      const consumed = await backend.consumeApproval({
        orgId: input.orgId,
        approvalId: input.approvalId,
        binding,
        consumedAt: now,
      });
      if (!consumed) {
        await emit({
          orgId: input.orgId,
          actorType: "service",
          actorId: "governance-store",
          action: "approval.consume_conflict",
          subjectType: "approval",
          subjectId: input.approvalId,
          correlationId: input.approvalId,
          metadata: { reason: "conditional_update_failed" },
          occurredAt: now,
        });
        return { ok: false, code: "consume_conflict", issue: "consumed" };
      }
      await emit({
        orgId: input.orgId,
        actorType: "service",
        actorId: "governance-store",
        action: "approval.consumed",
        subjectType: "approval",
        subjectId: input.approvalId,
        correlationId: input.approvalId,
        metadata: {
          action: validated.approval.action,
          subjectId: validated.approval.subjectId,
          revision: validated.approval.revision,
          policyVersion: validated.approval.policyVersion,
          decidedById: validated.approval.decidedById,
        },
        occurredAt: now,
      });
      return { ok: true, value: validated.approval };
    },
  };
}

function toApproval(row: typeof approvalRequests.$inferSelect): Approval | null {
  const parsed = ApprovalSchema.safeParse({
    id: row.id,
    orgId: row.orgId,
    action: row.action,
    subjectId: row.subjectId,
    revision: row.revision,
    policyVersion: row.policyVersion,
    status: row.status,
    requestedById: row.requestedById,
    requestedByKind: row.requestedByKind,
    decidedById: row.decidedById,
    decidedByKind: row.decidedByKind,
    expiresAt: row.expiresAt.toISOString(),
    consumedAt: row.consumedAt ? row.consumedAt.toISOString() : null,
    ...(row.reason ? { reason: row.reason } : {}),
  });
  return parsed.success ? parsed.data : null;
}

function toPolicyVersion(row: typeof organizationPolicies.$inferSelect): PolicyVersionRecord | null {
  const parsed = PolicyConfigSchema.safeParse(row.config);
  if (!parsed.success || parsed.data.version !== row.version) return null;
  return {
    orgId: row.orgId,
    version: row.version,
    config: parsed.data,
    createdAt: row.createdAt,
    activatedAt: row.activatedAt,
  };
}

/**
 * Drizzle/PostgreSQL adapter. Requires the unique indexes on
 * `organization_policies(org_id, version)` and
 * `organization_policies(org_id, active_slot)`, plus conditional UPDATEs to
 * prevent concurrent approval reuse. `orgId` and the policy `activatedBy`
 * actor ID must be existing `organizations.id` / `users.id` UUIDs; the foreign
 * keys and a failed audit append fail closed.
 */
export function createDrizzleGovernanceBackend(
  db: NodePgDatabase<Record<string, never>> | Database,
): GovernanceBackend {
  return {
    async getActivePolicy(orgId) {
      const rows = await db
        .select()
        .from(organizationPolicies)
        .where(and(eq(organizationPolicies.orgId, orgId), eq(organizationPolicies.activeSlot, 1)))
        .limit(1);
      return rows[0] ? toPolicyVersion(rows[0]) : null;
    },

    async activatePolicy(input) {
      return db.transaction(async (tx) => {
        const existing = await tx
          .select({ id: organizationPolicies.id })
          .from(organizationPolicies)
          .where(and(
            eq(organizationPolicies.orgId, input.orgId),
            eq(organizationPolicies.version, input.version),
          ))
          .limit(1);
        if (existing.length > 0) return false;
        await tx
          .update(organizationPolicies)
          .set({ activeSlot: null })
          .where(and(eq(organizationPolicies.orgId, input.orgId), eq(organizationPolicies.activeSlot, 1)));
        await tx.insert(organizationPolicies).values({
          orgId: input.orgId,
          version: input.version,
          config: input.config as unknown as Record<string, unknown>,
          activeSlot: 1,
          activatedBy: input.activatedBy,
          activatedAt: input.now,
        });
        return true;
      });
    },

    async insertApproval(approval) {
      const inserted = await db
        .insert(approvalRequests)
        .values({
          id: approval.id,
          orgId: approval.orgId,
          action: approval.action,
          subjectId: approval.subjectId,
          revision: approval.revision,
          policyVersion: approval.policyVersion,
          status: approval.status,
          requestedById: approval.requestedById,
          requestedByKind: approval.requestedByKind,
          decidedById: approval.decidedById,
          decidedByKind: approval.decidedByKind,
          expiresAt: new Date(approval.expiresAt),
          consumedAt: approval.consumedAt ? new Date(approval.consumedAt) : null,
          reason: approval.reason ?? null,
        })
        .onConflictDoNothing({ target: approvalRequests.id })
        .returning({ id: approvalRequests.id });
      return inserted.length === 1;
    },

    async findApproval(input) {
      const rows = await db
        .select()
        .from(approvalRequests)
        .where(and(
          eq(approvalRequests.id, input.approvalId),
          eq(approvalRequests.orgId, input.orgId),
        ))
        .limit(1);
      return rows[0] ? toApproval(rows[0]) : null;
    },

    async decideApproval(input) {
      const rows = await db
        .update(approvalRequests)
        .set({
          status: input.decision,
          decidedById: input.decidedById,
          decidedByKind: "user",
        })
        .where(and(
          eq(approvalRequests.id, input.approvalId),
          eq(approvalRequests.orgId, input.orgId),
          eq(approvalRequests.status, "pending"),
          gt(approvalRequests.expiresAt, input.now),
          ne(approvalRequests.requestedById, input.decidedById),
        ))
        .returning();
      return rows[0] ? toApproval(rows[0]) : null;
    },

    async consumeApproval(input) {
      const rows = await db
        .update(approvalRequests)
        .set({ status: "consumed", consumedAt: input.consumedAt })
        .where(and(
          eq(approvalRequests.id, input.approvalId),
          eq(approvalRequests.orgId, input.orgId),
          eq(approvalRequests.action, input.binding.action),
          eq(approvalRequests.subjectId, input.binding.subjectId ?? ""),
          eq(approvalRequests.revision, input.binding.revision ?? ""),
          eq(approvalRequests.policyVersion, input.binding.policyVersion),
          eq(approvalRequests.status, "approved"),
          gt(approvalRequests.expiresAt, input.consumedAt),
          eq(approvalRequests.decidedByKind, "user"),
          ne(approvalRequests.decidedById, approvalRequests.requestedById),
        ))
        .returning({ id: approvalRequests.id });
      return rows.length === 1;
    },
  };
}
