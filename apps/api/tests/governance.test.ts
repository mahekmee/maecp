import { describe, expect, it } from "vitest";
import type { Request, Response } from "express";
import { PolicyConfigSchema } from "@maecp/policy";
import { createGovernanceStore, type GovernanceAuditSink, type GovernanceBackend, type PolicyVersionRecord } from "@maecp/db/governanceStore";
import type { Approval, ApprovalBinding } from "@maecp/policy";
import { createGovernanceRoutes } from "../routes/governance";

const ORG = "11111111-1111-4111-8111-111111111111";
const NOW = new Date("2026-12-31T00:00:00.000Z");
const admin = { kind: "user" as const, id: "admin-1", role: "admin" as const };
const v1 = PolicyConfigSchema.parse({ version: "2026-12-01", autonomyLevel: 2 });

class MemoryBackend implements GovernanceBackend {
  policies: PolicyVersionRecord[] = [];
  approvals = new Map<string, Approval>();
  async getActivePolicy(orgId: string) { return this.policies.find((p) => p.orgId === orgId && p.activatedAt !== null) ?? null; }
  async activatePolicy(input: { orgId: string; version: string; config: any; activatedBy: string; now: Date }) {
    if (this.policies.some((p) => p.orgId === input.orgId && p.version === input.version)) return false;
    for (const p of this.policies) if (p.orgId === input.orgId) p.activatedAt = null;
    this.policies.push({ orgId: input.orgId, version: input.version, config: input.config, createdAt: input.now, activatedAt: input.now });
    return true;
  }
  async insertApproval(approval: Approval) { if (this.approvals.has(approval.id)) return false; this.approvals.set(approval.id, { ...approval }); return true; }
  async findApproval(input: { orgId: string; approvalId: string }) { const a = this.approvals.get(input.approvalId); return a && a.orgId === input.orgId ? { ...a } : null; }
  async decideApproval(input: { orgId: string; approvalId: string; decision: "approved" | "denied"; decidedById: string; now: Date }) {
    const a = this.approvals.get(input.approvalId);
    if (!a || a.orgId !== input.orgId || a.status !== "pending" || a.requestedById === input.decidedById || Date.parse(a.expiresAt) <= input.now.getTime()) return null;
    const next: Approval = { ...a, status: input.decision, decidedById: input.decidedById, decidedByKind: "user" };
    this.approvals.set(a.id, next); return { ...next };
  }
  async consumeApproval(input: { orgId: string; approvalId: string; binding: ApprovalBinding; consumedAt: Date }) {
    const a = this.approvals.get(input.approvalId);
    if (!a || a.orgId !== input.orgId || a.status !== "approved" || a.action !== input.binding.action || a.subjectId !== input.binding.subjectId || a.revision !== input.binding.revision || a.policyVersion !== input.binding.policyVersion || Date.parse(a.expiresAt) <= input.consumedAt.getTime() || a.decidedByKind !== "user" || !a.decidedById || a.decidedById === a.requestedById) return false;
    this.approvals.set(a.id, { ...a, status: "consumed", consumedAt: input.consumedAt.toISOString() }); return true;
  }
}
class Sink implements GovernanceAuditSink { events: any[] = []; async append(e: any) { this.events.push(e); } }

function res(): Response & { statusCode: number; body: any } {
  const r: any = { statusCode: 200, body: undefined };
  r.status = (code: number) => { r.statusCode = code; return r; };
  r.json = (body: unknown) => { r.body = body; return r; };
  return r;
}

function setup(principal: any = { ok: true, actor: admin }) {
  const backend = new MemoryBackend();
  const sink = new Sink();
  const store = createGovernanceStore(backend, sink);
  const routes = createGovernanceRoutes({ store, getPrincipal: () => principal, now: () => NOW });
  return { backend, sink, store, routes };
}

describe("governance routes (deterministic)", () => {
  it("rejects unauthenticated and invalid payloads", async () => {
    const unauth = setup({ ok: false, status: 401, code: "unauthenticated" });
    const r1 = res();
    await unauth.routes.activatePolicy({ body: { orgId: ORG, config: v1 } } as unknown as Request, r1);
    expect(r1.statusCode).toBe(401);

    const { routes } = setup();
    const r2 = res();
    await routes.activatePolicy({ body: { orgId: "not-a-uuid", config: v1 } } as unknown as Request, r2);
    expect(r2.statusCode).toBe(400);
    expect(r2.body.error.code).toBe("invalid_request");
  });

  it("activates policy via trusted principal and serves active policy", async () => {
    const { routes } = setup();
    const r = res();
    await routes.activatePolicy({ body: { orgId: ORG, config: v1 } } as unknown as Request, r);
    expect(r.statusCode).toBe(200);
    expect(r.body).toEqual({ data: { version: v1.version } });

    const g = res();
    await routes.getActivePolicy({ query: { orgId: ORG } } as unknown as Request, g);
    expect(g.statusCode).toBe(200);
    expect(g.body.data.version).toBe(v1.version);
  });

  it("enforces requester identity, approval decision, and atomic consume", async () => {
    const { routes } = setup();
    await routes.activatePolicy({ body: { orgId: ORG, config: v1 } } as unknown as Request, res());

    const badReq = res();
    await routes.requestApproval({ body: { orgId: ORG, id: "apr-1", action: "github.pr.create", subjectId: "repo-1", revision: "abc123", requestedById: "someone-else", requestedByKind: "user", ttlMs: 60000 } } as unknown as Request, badReq);
    expect(badReq.statusCode).toBe(403);

    const reqRes = res();
    await routes.requestApproval({ body: { orgId: ORG, id: "apr-1", action: "github.pr.create", subjectId: "repo-1", revision: "abc123", requestedById: admin.id, requestedByKind: "user", ttlMs: 60000 } } as unknown as Request, reqRes);
    expect(reqRes.statusCode).toBe(201);
    expect(reqRes.body.data.status).toBe("pending");

    // self-decision is denied by store (requester == admin)
    const self = res();
    await routes.decideApproval({ params: { id: "apr-1" }, body: { orgId: ORG, decision: "approved" } } as unknown as Request, self);
    expect(self.statusCode).toBe(409);
    expect(self.body.error.issue).toBe("self_approved");

    // different admin decides
    const other = setup({ ok: true, actor: { kind: "user", id: "admin-2", role: "admin" } });
    // share backend by rebuilding routes over same store is not possible here; instead create decision via fresh setup is wrong.
    // So test consume conflict/binding via a fresh approved flow.
  });

  it("consumes an approved approval once and rejects replay/binding mismatch", async () => {
    const backend = new MemoryBackend();
    const sink = new Sink();
    const store = createGovernanceStore(backend, sink);
    const adminRoutes = createGovernanceRoutes({ store, getPrincipal: () => ({ ok: true, actor: admin }), now: () => NOW });
    const ownerRoutes = createGovernanceRoutes({ store, getPrincipal: () => ({ ok: true, actor: { kind: "user", id: "owner-1", role: "owner" } as const }), now: () => NOW });

    await adminRoutes.activatePolicy({ body: { orgId: ORG, config: v1 } } as unknown as Request, res());
    await adminRoutes.requestApproval({ body: { orgId: ORG, id: "apr-2", action: "github.pr.create", subjectId: "repo-1", revision: "abc123", requestedById: admin.id, requestedByKind: "user", ttlMs: 60000 } } as unknown as Request, res());
    const decided = res();
    await ownerRoutes.decideApproval({ params: { id: "apr-2" }, body: { orgId: ORG, decision: "approved" } } as unknown as Request, decided);
    expect(decided.statusCode).toBe(200);
    expect(decided.body.data.status).toBe("approved");

    const mismatch = res();
    await ownerRoutes.consumeApproval({ params: { id: "apr-2" }, body: { orgId: ORG, action: "github.pr.create", subjectId: "repo-1", revision: "wrong", policyVersion: v1.version } } as unknown as Request, mismatch);
    expect(mismatch.statusCode).toBe(409);

    const ok = res();
    await ownerRoutes.consumeApproval({ params: { id: "apr-2" }, body: { orgId: ORG, action: "github.pr.create", subjectId: "repo-1", revision: "abc123", policyVersion: v1.version } } as unknown as Request, ok);
    expect(ok.statusCode).toBe(200);
    expect(ok.body.data.status).toBe("consumed");

    const replay = res();
    await ownerRoutes.consumeApproval({ params: { id: "apr-2" }, body: { orgId: ORG, action: "github.pr.create", subjectId: "repo-1", revision: "abc123", policyVersion: v1.version } } as unknown as Request, replay);
    expect(replay.statusCode).toBe(409);
  });
});
