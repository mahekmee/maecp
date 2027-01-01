import { describe, expect, it } from "vitest";
import { getTableConfig } from "drizzle-orm/pg-core";
import { PolicyConfigSchema, type Approval, type ApprovalBinding, type PolicyConfig } from "@maecp/policy";
import {
  approvalRequests,
  organizationPolicies,
  schema,
  type Database,
} from "../src/index";
import {
  createDrizzleGovernanceBackend,
  createGovernanceStore,
  type GovernanceAuditEvent,
  type GovernanceAuditSink,
  type GovernanceBackend,
  type PolicyVersionRecord,
} from "../src/governanceStore";

const ORG = "11111111-1111-4111-8111-111111111111";
const OTHER_ORG = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-12-29T12:00:00.000Z");
const TOKEN = "ghp_" + "a".repeat(36);

const admin = { kind: "user" as const, id: "admin-1", role: "admin" as const };
const owner = { kind: "user" as const, id: "owner-1", role: "owner" as const };
const member = { kind: "user" as const, id: "member-1", role: "member" as const };
const agent = { kind: "agent" as const, id: "agent-1" };

const v1 = PolicyConfigSchema.parse({ version: "2026-12-01", autonomyLevel: 2 });
const v2 = PolicyConfigSchema.parse({ version: "2026-12-29", autonomyLevel: 3 });

class MemoryGovernanceBackend implements GovernanceBackend {
  readonly policies: PolicyVersionRecord[] = [];
  readonly approvals = new Map<string, Approval>();
  failConsume = false;

  async getActivePolicy(orgId: string): Promise<PolicyVersionRecord | null> {
    return this.policies.find((p) => p.orgId === orgId && p.activatedAt !== null) ?? null;
  }

  async activatePolicy(input: {
    orgId: string;
    version: string;
    config: PolicyConfig;
    activatedBy: string;
    now: Date;
  }): Promise<boolean> {
    if (this.policies.some((p) => p.orgId === input.orgId && p.version === input.version)) {
      return false;
    }
    for (const policy of this.policies) {
      if (policy.orgId === input.orgId) policy.activatedAt = null;
    }
    this.policies.push({
      orgId: input.orgId,
      version: input.version,
      config: input.config,
      createdAt: input.now,
      activatedAt: input.now,
    });
    return true;
  }

  async insertApproval(approval: Approval): Promise<boolean> {
    if (this.approvals.has(approval.id)) return false;
    this.approvals.set(approval.id, { ...approval });
    return true;
  }

  async findApproval(input: { orgId: string; approvalId: string }): Promise<Approval | null> {
    const approval = this.approvals.get(input.approvalId);
    return approval && approval.orgId === input.orgId ? { ...approval } : null;
  }

  async decideApproval(input: {
    orgId: string;
    approvalId: string;
    decision: "approved" | "denied";
    decidedById: string;
    now: Date;
  }): Promise<Approval | null> {
    const approval = this.approvals.get(input.approvalId);
    if (
      !approval ||
      approval.orgId !== input.orgId ||
      approval.status !== "pending" ||
      approval.requestedById === input.decidedById ||
      Date.parse(approval.expiresAt) <= input.now.getTime()
    ) {
      return null;
    }
    const next: Approval = {
      ...approval,
      status: input.decision,
      decidedById: input.decidedById,
      decidedByKind: "user",
    };
    this.approvals.set(approval.id, next);
    return { ...next };
  }

  async consumeApproval(input: {
    orgId: string;
    approvalId: string;
    binding: ApprovalBinding;
    consumedAt: Date;
  }): Promise<boolean> {
    const approval = this.approvals.get(input.approvalId);
    if (this.failConsume) return false;
    if (
      !approval ||
      approval.orgId !== input.orgId ||
      approval.status !== "approved" ||
      approval.action !== input.binding.action ||
      approval.subjectId !== input.binding.subjectId ||
      approval.revision !== input.binding.revision ||
      approval.policyVersion !== input.binding.policyVersion ||
      Date.parse(approval.expiresAt) <= input.consumedAt.getTime() ||
      approval.decidedByKind !== "user" ||
      approval.decidedById === null ||
      approval.decidedById === approval.requestedById
    ) {
      return false;
    }
    this.approvals.set(approval.id, {
      ...approval,
      status: "consumed",
      consumedAt: input.consumedAt.toISOString(),
    });
    return true;
  }
}

class MemoryAuditSink implements GovernanceAuditSink {
  readonly events: GovernanceAuditEvent[] = [];
  fail = false;

  async append(event: GovernanceAuditEvent): Promise<void> {
    if (this.fail) throw new Error("audit_unavailable");
    this.events.push(event);
  }

  actions(): string[] {
    return this.events.map((e) => e.action);
  }
}

function setup() {
  const backend = new MemoryGovernanceBackend();
  const audit = new MemoryAuditSink();
  const store = createGovernanceStore(backend, audit);
  return { backend, audit, store };
}

async function activateV1(store: ReturnType<typeof createGovernanceStore>) {
  const result = await store.activatePolicy({
    orgId: ORG,
    version: "ignored-client-version",
    config: v1,
    actor: owner,
    now: NOW,
  });
  expect(result).toEqual({ ok: true, value: { version: v1.version } });
}

async function createPendingApproval(
  store: ReturnType<typeof createGovernanceStore>,
  overrides: Partial<Parameters<typeof store.requestApproval>[0]> = {},
) {
  const result = await store.requestApproval({
    orgId: ORG,
    id: "approval-1",
    action: "github.pr.create",
    subjectId: "repo-1",
    revision: "abc123",
    requestedById: "user-requester",
    requestedByKind: "user",
    ttlMs: 60 * 60 * 1000,
    now: NOW,
    ...overrides,
  });
  if (!result.ok) throw new Error(`expected approval request to succeed: ${JSON.stringify(result)}`);
  return result.value;
}

function binding(overrides: Partial<Omit<ApprovalBinding, "orgId" | "now">> = {}) {
  return {
    action: "github.pr.create",
    subjectId: "repo-1",
    revision: "abc123",
    policyVersion: v1.version,
    ...overrides,
  };
}

describe("governance schema", () => {
  it("declares versioned policies with unique org version and single active slot", () => {
    const config = getTableConfig(organizationPolicies);
    expect(config.name).toBe("organization_policies");
    expect(config.columns.find((c) => c.name === "org_id")?.notNull).toBe(true);
    expect(config.columns.find((c) => c.name === "version")?.notNull).toBe(true);
    expect(config.columns.find((c) => c.name === "config")?.notNull).toBe(true);
    expect(config.indexes.filter((i) => i.config.unique).map((i) => i.config.columns.map((c) => c.name)))
      .toEqual(expect.arrayContaining([
        ["org_id", "version"],
        ["org_id", "active_slot"],
      ]));
  });

  it("binds approval requests to tenant, action, revision, policy version, and expiry", () => {
    const config = getTableConfig(approvalRequests);
    expect(config.name).toBe("approval_requests");
    expect(config.columns.find((c) => c.name === "id")?.primary).toBe(true);
    for (const name of [
      "org_id",
      "action",
      "subject_id",
      "revision",
      "policy_version",
      "requested_by_id",
      "expires_at",
    ]) {
      expect(config.columns.find((c) => c.name === name)?.notNull).toBe(true);
    }
    expect(schema.organizationPolicies).toBe(organizationPolicies);
    expect(schema.approvalRequests).toBe(approvalRequests);
  });
});

describe("versioned policy activation", () => {
  it("rejects non-admin actors and invalid config, and audits each denial", async () => {
    const { audit, store } = setup();

    expect(await store.activatePolicy({ orgId: ORG, version: "v1", config: v1, actor: agent, now: NOW }))
      .toEqual({ ok: false, code: "invalid_actor" });
    expect(await store.activatePolicy({ orgId: ORG, version: "v1", config: v1, actor: member, now: NOW }))
      .toEqual({ ok: false, code: "invalid_actor" });
    expect(await store.activatePolicy({
      orgId: ORG,
      version: "bad",
      config: { version: "2026-12-01", autonomyLevel: 4 },
      actor: admin,
      now: NOW,
    })).toEqual({ ok: false, code: "invalid_policy_config" });

    expect(audit.actions()).toEqual([
      "policy.activation_denied",
      "policy.activation_denied",
      "policy.activation_denied",
    ]);
    expect(audit.events[0].actorType).toBe("unknown");
    expect(audit.events[0].actorId).toBe("unauthenticated");
    expect(audit.events[2].metadata).toEqual({ reason: "invalid_policy_config" });
    expect(await store.getActivePolicy(ORG)).toBeNull();
  });

  it("activates server-bound version, supersedes prior active version, and blocks replay", async () => {
    const { audit, store } = setup();
    await activateV1(store);
    expect(await store.getActivePolicy(ORG)).toEqual(v1);
    expect(audit.events.at(-1)?.action).toBe("policy.activated");

    expect(await store.activatePolicy({
      orgId: ORG,
      version: v1.version,
      config: v1,
      actor: admin,
      now: NOW,
    })).toEqual({ ok: false, code: "version_already_exists" });
    expect(audit.events.at(-1)?.action).toBe("policy.activation_denied");

    expect(await store.activatePolicy({
      orgId: ORG,
      version: "v2",
      config: v2,
      actor: admin,
      now: NOW,
    })).toEqual({ ok: true, value: { version: v2.version } });
    expect(await store.getActivePolicy(ORG)).toEqual(v2);
    expect(await store.getActivePolicy(OTHER_ORG)).toBeNull();
  });

  it("propagates audit failures so activation cannot silently succeed", async () => {
    const { audit, store } = setup();
    audit.fail = true;
    await expect(store.activatePolicy({ orgId: ORG, version: "v1", config: v1, actor: admin, now: NOW }))
      .rejects.toThrow("audit_unavailable");
  });
});

describe("approval requests", () => {
  it("binds the active policy version server-side and redacts secrets in audit metadata", async () => {
    const { audit, store } = setup();
    await activateV1(store);
    const approval = await createPendingApproval(store, {
      reason: `needs review with token ${TOKEN}`,
    });

    expect(approval).toMatchObject({
      orgId: ORG,
      action: "github.pr.create",
      subjectId: "repo-1",
      revision: "abc123",
      policyVersion: v1.version,
      status: "pending",
      requestedById: "user-requester",
      decidedById: null,
      decidedByKind: null,
    });
    expect(approval.reason).not.toContain(TOKEN);
    expect(audit.actions()).toContain("approval.requested");
    const requestEvent = audit.events.find((e) => e.action === "approval.requested");
    expect(JSON.stringify(requestEvent)).not.toContain(TOKEN);
    expect(requestEvent?.metadata).toMatchObject({ policyVersion: v1.version });
  });

  it("rejects unknown/forbidden actions, invalid TTLs, duplicate IDs, and missing active policy", async () => {
    const { audit, store } = setup();

    expect(await store.requestApproval({
      orgId: ORG,
      id: "approval-0",
      action: "github.pr.create",
      subjectId: "repo-1",
      revision: "abc123",
      requestedById: "user-requester",
      requestedByKind: "user",
      ttlMs: 1000,
      now: NOW,
    })).toEqual({ ok: false, code: "invalid_policy_config" });

    await activateV1(store);
    const base = {
      orgId: ORG,
      subjectId: "repo-1",
      revision: "abc123",
      requestedById: "user-requester",
      requestedByKind: "user" as const,
      ttlMs: 1000,
      now: NOW,
    };
    expect(await store.requestApproval({ ...base, id: "a-fob", action: "github.merge" }))
      .toEqual({ ok: false, code: "invalid_approval", issue: "action_mismatch" });
    expect(await store.requestApproval({ ...base, id: "a-ttl", action: "github.pr.create", ttlMs: 0 }))
      .toEqual({ ok: false, code: "invalid_approval" });
    expect(await store.requestApproval({
      ...base,
      id: "a-ttl-long",
      action: "github.pr.create",
      ttlMs: 25 * 60 * 60 * 1000,
    })).toEqual({ ok: false, code: "invalid_approval" });

    await createPendingApproval(store);
    expect(await store.requestApproval({
      ...base,
      id: "approval-1",
      action: "github.pr.create",
      ttlMs: 60 * 60 * 1000,
    })).toEqual({ ok: false, code: "duplicate_approval" });
    expect(audit.actions().filter((a) => a === "approval.request_denied").length).toBe(5);
  });
});

describe("human approval decisions", () => {
  it("requires a human admin/owner and enforces separation of duties", async () => {
    const { audit, store } = setup();
    await activateV1(store);
    await createPendingApproval(store);

    expect(await store.decideApproval({
      orgId: ORG,
      approvalId: "approval-1",
      decision: "approved",
      actor: agent,
      now: NOW,
    })).toEqual({ ok: false, code: "invalid_actor" });
    expect(await store.decideApproval({
      orgId: ORG,
      approvalId: "approval-1",
      decision: "approved",
      actor: member,
      now: NOW,
    })).toEqual({ ok: false, code: "invalid_actor" });
    expect(await store.decideApproval({
      orgId: ORG,
      approvalId: "approval-1",
      decision: "approved",
      actor: { kind: "user", id: "user-requester", role: "admin" },
      now: NOW,
    })).toEqual({ ok: false, code: "approval_unusable", issue: "self_approved" });

    expect(await store.decideApproval({
      orgId: ORG,
      approvalId: "approval-1",
      decision: "approved",
      actor: admin,
      now: NOW,
    })).toMatchObject({
      ok: true,
      value: { status: "approved", decidedById: admin.id, decidedByKind: "user" },
    });
    expect(audit.actions()).toContain("approval.approved");
    expect(audit.actions()).toContain("approval.decision_denied");
  });

  it("blocks decisions on expired or already-decided approvals", async () => {
    const { store } = setup();
    await activateV1(store);
    await createPendingApproval(store, { id: "approval-expired", ttlMs: 1000 });
    const expires = new Date(NOW.getTime() + 1001);

    expect(await store.decideApproval({
      orgId: ORG,
      approvalId: "approval-expired",
      decision: "approved",
      actor: admin,
      now: expires,
    })).toEqual({ ok: false, code: "approval_unusable", issue: "expired" });

    await createPendingApproval(store, { id: "approval-2", ttlMs: 60 * 60 * 1000 });
    expect(await store.decideApproval({
      orgId: ORG,
      approvalId: "approval-2",
      decision: "denied",
      actor: owner,
      now: NOW,
    })).toMatchObject({ ok: true, value: { status: "denied" } });
    expect(await store.decideApproval({
      orgId: ORG,
      approvalId: "approval-2",
      decision: "approved",
      actor: admin,
      now: NOW,
    })).toEqual({ ok: false, code: "approval_unusable", issue: "not_approved" });
    expect(await store.consumeApproval({
      orgId: ORG,
      approvalId: "approval-2",
      binding: binding(),
      now: NOW,
    })).toEqual({ ok: false, code: "approval_unusable", issue: "not_approved" });
  });

  it("isolates approvals by organization", async () => {
    const { store } = setup();
    await activateV1(store);
    await createPendingApproval(store);

    expect(await store.decideApproval({
      orgId: OTHER_ORG,
      approvalId: "approval-1",
      decision: "approved",
      actor: admin,
      now: NOW,
    })).toEqual({ ok: false, code: "approval_not_found" });
  });
});

describe("atomic approval consumption", () => {
  async function approvedSetup() {
    const ctx = setup();
    await activateV1(ctx.store);
    await createPendingApproval(ctx.store);
    const decided = await ctx.store.decideApproval({
      orgId: ORG,
      approvalId: "approval-1",
      decision: "approved",
      actor: admin,
      now: NOW,
    });
    expect(decided.ok).toBe(true);
    return ctx;
  }

  it("consumes once only for the exact bound action, subject, revision, and expiry", async () => {
    const { backend, audit, store } = await approvedSetup();
    const consume = (overrides: Partial<Omit<ApprovalBinding, "orgId" | "now">> = {}, now = NOW) =>
      store.consumeApproval({ orgId: ORG, approvalId: "approval-1", binding: binding(overrides), now });

    expect(await consume({ action: "github.branch.push" }))
      .toEqual({ ok: false, code: "approval_unusable", issue: "action_mismatch" });
    expect(await consume({ subjectId: "repo-2" }))
      .toEqual({ ok: false, code: "approval_unusable", issue: "subject_mismatch" });
    expect(await consume({ revision: "def456" }))
      .toEqual({ ok: false, code: "approval_unusable", issue: "revision_mismatch" });
    expect(await consume({}, new Date(NOW.getTime() + 60 * 60 * 1000 + 1)))
      .toEqual({ ok: false, code: "approval_unusable", issue: "expired" });

    expect(await consume()).toMatchObject({
      ok: true,
      value: { status: "consumed", consumedAt: NOW.toISOString() },
    });
    expect(backend.approvals.get("approval-1")?.status).toBe("consumed");
    expect(audit.actions()).toContain("approval.consumed");
    expect(await consume()).toEqual({ ok: false, code: "approval_unusable", issue: "consumed" });
  });

  it("invalidates consumption when the active policy version changes", async () => {
    const { store } = await approvedSetup();
    await store.activatePolicy({ orgId: ORG, version: "v2", config: v2, actor: owner, now: NOW });
    expect(await store.consumeApproval({
      orgId: ORG,
      approvalId: "approval-1",
      binding: binding(),
      now: NOW,
    })).toEqual({ ok: false, code: "policy_version_mismatch" });
  });

  it("reports a conditional-update conflict and audits it", async () => {
    const { backend, audit, store } = await approvedSetup();
    backend.failConsume = true;
    expect(await store.consumeApproval({
      orgId: ORG,
      approvalId: "approval-1",
      binding: binding(),
      now: NOW,
    })).toEqual({ ok: false, code: "consume_conflict", issue: "consumed" });
    expect(audit.actions()).toContain("approval.consume_conflict");
  });
});

// Typecheck-only reference: verifies the Drizzle adapter signature without a live database.
export type _GovernanceBackendTypeCheck = (db: Database) => GovernanceBackend;
export const _drizzleGovernanceBackend = createDrizzleGovernanceBackend;
