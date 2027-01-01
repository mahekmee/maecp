import { describe, expect, it } from "vitest";
import {
  consumeApproval,
  createApprovalRequest,
  evaluatePolicy,
  FORBIDDEN_ACTIONS,
  isValidBranchName,
  PolicyConfigSchema,
  validateApproval,
  type Approval,
  type PolicyConfigInput,
  type PolicyRequest,
  type PolicyResource,
  type UserPrincipal,
} from "../src/index";

const NOW = new Date("2026-12-28T12:00:00.000Z");

const orgAdmin: UserPrincipal = { kind: "user", id: "user-admin", orgId: "org-1", role: "admin" };
const orgMember: UserPrincipal = { kind: "user", id: "user-member", orgId: "org-1", role: "member" };
const orgViewer: UserPrincipal = { kind: "user", id: "user-viewer", orgId: "org-1", role: "viewer" };
const otherAdmin: UserPrincipal = { kind: "user", id: "user-other-admin", orgId: "org-2", role: "admin" };
const agentPrincipal = { kind: "agent" as const, id: "agent-1", orgId: "org-1" };
const servicePrincipal = { kind: "service" as const, id: "worker-1", orgId: "org-1" };

function config(overrides: Partial<PolicyConfigInput> = {}): PolicyConfigInput {
  return {
    version: "v1",
    autonomyLevel: 2,
    outOfScopeChangeHandling: "require_approval",
    sensitivePathsRequireApproval: true,
    extraSensitivePatterns: [],
    ...overrides,
  };
}

function pushResource(overrides: Partial<PolicyResource> = {}): PolicyResource {
  return {
    orgId: "org-1",
    subjectId: "attempt-1",
    repositoryId: "repo-1",
    branchName: "maecp/attempt-1",
    defaultBranch: "main",
    protectedBranches: ["release/*"],
    headSha: "sha-current",
    changedFiles: ["src/components/Header.tsx"],
    declaredScope: ["src/**"],
    ...overrides,
  };
}

function approval(overrides: Partial<Approval> = {}): Approval {
  return {
    id: "apr-1",
    orgId: "org-1",
    action: "github.branch.push",
    subjectId: "attempt-1",
    revision: "sha-current",
    policyVersion: "v1",
    status: "approved",
    requestedById: "agent-1",
    requestedByKind: "agent",
    decidedById: "user-admin",
    decidedByKind: "user",
    expiresAt: new Date(NOW.getTime() + 60 * 60 * 1000).toISOString(),
    consumedAt: null,
    ...overrides,
  };
}

function req(overrides: Partial<PolicyRequest> = {}): PolicyRequest {
  return {
    action: "github.branch.push",
    principal: orgMember,
    resource: pushResource(),
    ...overrides,
  };
}

describe("hard prohibitions and defaults", () => {
  it.each(Object.keys(FORBIDDEN_ACTIONS))("always denies forbidden action %s", (action) => {
    const decision = evaluatePolicy(
      {
        action,
        principal: orgAdmin,
        resource: pushResource(),
        approval: approval({ action }),
      },
      config({ autonomyLevel: 3 }),
      { now: NOW },
    );

    expect(decision.effect).toBe("deny");
    expect(decision.code).toBe("forbidden_action");
    expect(decision.reasons).toContain("hard_prohibition");
  });

  it("denies unknown actions by default", () => {
    const decision = evaluatePolicy(req({ action: "github.force_merge_now" }), config(), { now: NOW });
    expect(decision.effect).toBe("deny");
    expect(decision.code).toBe("unknown_action");
  });

  it("fails closed on invalid policy configuration", () => {
    const decision = evaluatePolicy(req(), config({ autonomyLevel: 4 as never, version: "bad-v" }), {
      now: NOW,
    });
    expect(decision.effect).toBe("deny");
    expect(decision.code).toBe("invalid_policy_config");
    expect(decision.policyVersion).toBe("bad-v");
  });

  it("rejects autonomy level 4 in policy configuration", () => {
    expect(PolicyConfigSchema.safeParse({ ...config(), autonomyLevel: 4 }).success).toBe(false);
  });

  it("denies cross-tenant requests even with a valid approval", () => {
    const decision = evaluatePolicy(
      req({
        principal: otherAdmin,
        resource: pushResource({ orgId: "org-1" }),
        approval: approval({ orgId: "org-2", decidedById: "user-admin-2" }),
      }),
      config(),
      { now: NOW },
    );
    expect(decision.effect).toBe("deny");
    expect(decision.code).toBe("tenant_mismatch");
  });
});

describe("actors, roles, and autonomy", () => {
  it("blocks agents from all GitHub writes", () => {
    const decision = evaluatePolicy(
      req({ principal: agentPrincipal, approval: approval() }),
      config(),
      { now: NOW },
    );
    expect(decision.effect).toBe("deny");
    expect(decision.code).toBe("actor_not_allowed");
  });

  it("blocks agents from deciding approvals even at level 3", () => {
    const decision = evaluatePolicy(
      req({ action: "approval.decide", principal: agentPrincipal }),
      config({ autonomyLevel: 3 }),
      { now: NOW },
    );
    expect(decision.effect).toBe("deny");
    expect(decision.code).toBe("actor_not_allowed");
  });

  it("blocks services from human-only actions", () => {
    const decision = evaluatePolicy(
      req({ action: "task.create", principal: servicePrincipal }),
      config(),
      { now: NOW },
    );
    expect(decision.effect).toBe("deny");
    expect(decision.code).toBe("actor_not_allowed");
  });

  it("allows services to request allowed actions such as attempt.run", () => {
    const decision = evaluatePolicy(
      req({ action: "attempt.run", principal: servicePrincipal }),
      config(),
      { now: NOW },
    );
    expect(decision.effect).toBe("allow");
  });

  it("enforces role minimums", () => {
    const viewerCreate = evaluatePolicy(
      req({ action: "task.create", principal: orgViewer }),
      config(),
      { now: NOW },
    );
    expect(viewerCreate.effect).toBe("deny");
    expect(viewerCreate.code).toBe("role_insufficient");

    const memberDecide = evaluatePolicy(
      req({ action: "approval.decide", principal: orgMember }),
      config(),
      { now: NOW },
    );
    expect(memberDecide.effect).toBe("deny");
    expect(memberDecide.code).toBe("role_insufficient");

    const adminDecide = evaluatePolicy(
      req({ action: "approval.decide", principal: orgAdmin }),
      config(),
      { now: NOW },
    );
    expect(adminDecide.effect).toBe("allow");

    const memberPolicy = evaluatePolicy(
      req({ action: "policy.change", principal: orgMember }),
      config(),
      { now: NOW },
    );
    expect(memberPolicy.code).toBe("role_insufficient");

    const adminPolicy = evaluatePolicy(
      req({ action: "policy.change", principal: orgAdmin }),
      config(),
      { now: NOW },
    );
    expect(adminPolicy.effect).toBe("allow");
  });

  it("enforces autonomy levels", () => {
    expect(
      evaluatePolicy(req({ action: "task.create" }), config({ autonomyLevel: 0 }), { now: NOW }).code,
    ).toContain("autonomy");

    expect(
      evaluatePolicy(req({ action: "task.create" }), config({ autonomyLevel: 1 }), { now: NOW }).effect,
    ).toBe("allow");

    expect(
      evaluatePolicy(req({ action: "attempt.run" }), config({ autonomyLevel: 1 }), { now: NOW }).code,
    ).toBe("autonomy_insufficient");

    const updateAtL2 = evaluatePolicy(
      req({
        action: "github.pr.update_branch",
        resource: pushResource({ subjectId: "pr-1" }),
        approval: approval({ action: "github.pr.update_branch", subjectId: "pr-1" }),
      }),
      config({ autonomyLevel: 2 }),
      { now: NOW },
    );
    expect(updateAtL2.code).toBe("autonomy_insufficient");

    const updateAtL3 = evaluatePolicy(
      req({
        action: "github.pr.update_branch",
        resource: pushResource({ subjectId: "pr-1" }),
        approval: approval({ action: "github.pr.update_branch", subjectId: "pr-1" }),
      }),
      config({ autonomyLevel: 3 }),
      { now: NOW },
    );
    expect(updateAtL3.effect).toBe("allow");
  });

  it("prevents a requester from deciding their own approval request", () => {
    const decision = evaluatePolicy(
      req({
        action: "approval.decide",
        principal: orgAdmin,
        resource: pushResource({ approvalRequestedById: orgAdmin.id }),
      }),
      config(),
      { now: NOW },
    );
    expect(decision.effect).toBe("deny");
    expect(decision.code).toBe("self_approval_forbidden");
  });
});

describe("branch safety", () => {
  it("allows a platform branch that is not protected", () => {
    const decision = evaluatePolicy(req(), config(), { now: NOW });
    expect(decision.effect).toBe("allow");
  });

  it.each([
    ["main", "maecp/attempt-1", ["maecp/attempt-1"]],
    ["main", "main", ["release/*"]],
    ["main", "release/1.0", ["release/*"]],
    ["main", "release/2026/q1", ["release/**"]],
    ["main", "feature/foo", ["feature/**"]],
    ["main", "release-1.0", ["release-*"]],
  ])(
    "denies writes to default/protected branch %s -> %s (patterns %s)",
    (defaultBranch, branchName, protectedBranches) => {
      const decision = evaluatePolicy(
        req({
          resource: pushResource({ defaultBranch, branchName, protectedBranches }),
        }),
        config(),
        { now: NOW },
      );
      expect(decision.effect).toBe("deny");
      expect(decision.code).toBe("protected_branch_write");
    },
  );

  it("matches protected globs strictly by segment depth (* does not cross '/')", () => {
    const decision = evaluatePolicy(
      req({
        resource: pushResource({
          defaultBranch: "trunk",
          branchName: "release/2026/q1",
          protectedBranches: ["release/*"],
        }),
      }),
      config(),
      { now: NOW },
    );
    expect(decision.effect).toBe("allow");
  });

  it("requires an explicit branch for repository-mutating actions", () => {
    const decision = evaluatePolicy(
      req({ resource: pushResource({ branchName: undefined }) }),
      config(),
      { now: NOW },
    );
    expect(decision.effect).toBe("deny");
    expect(decision.code).toBe("branch_required");
  });

  it.each(["../main", "/main", "main/", "feat//x", "feat/x.lock", "feat/@{1}", "feat/x y", "-main", "HEAD", "a".repeat(40)])(
    "rejects invalid branch name %s",
    (branchName) => {
      const decision = evaluatePolicy(
        req({ resource: pushResource({ branchName, defaultBranch: "trunk" }) }),
        config(),
        { now: NOW },
      );
      expect(decision.effect).toBe("deny");
      expect(decision.code).toBe("invalid_branch");
    },
  );

  it.each(["main", "feat/x", "maecp/attempt-123", "release-1.0"])("accepts valid branch %s", (branch) => {
    expect(isValidBranchName(branch)).toBe(true);
  });
});

describe("scope and sensitive-path enforcement", () => {
  it("requires changed files for publication actions", () => {
    const decision = evaluatePolicy(
      req({ resource: pushResource({ changedFiles: undefined }) }),
      config(),
      { now: NOW },
    );
    expect(decision.effect).toBe("deny");
    expect(decision.code).toBe("changed_files_required");
  });

  it("requires approval when files are outside declared scope", () => {
    const decision = evaluatePolicy(
      req({ resource: pushResource({ changedFiles: ["src/Header.tsx", "README.md"] }) }),
      config(),
      { now: NOW },
    );
    expect(decision.effect).toBe("require_approval");
    expect(decision.code).toBe("approval_required");
    expect(decision.reasons).toContain("out_of_scope_changes");
    expect(decision.reasons).toContain("approval_missing");
    expect(decision.outOfScopeFiles).toEqual(["README.md"]);
    expect(decision.approvalRequest).toMatchObject({
      orgId: "org-1",
      action: "github.branch.push",
      subjectId: "attempt-1",
      revision: "sha-current",
      policyVersion: "v1",
      requiredFor: ["out_of_scope_changes"],
    });
  });

  it("treats an empty declared scope as out of scope for all files", () => {
    const decision = evaluatePolicy(
      req({ resource: pushResource({ declaredScope: [], changedFiles: ["src/index.ts"] }) }),
      config(),
      { now: NOW },
    );
    expect(decision.effect).toBe("require_approval");
    expect(decision.outOfScopeFiles).toEqual(["src/index.ts"]);
  });

  it("denies out-of-scope changes when policy is configured to deny", () => {
    const decision = evaluatePolicy(
      req({ resource: pushResource({ changedFiles: ["README.md"] }) }),
      config({ outOfScopeChangeHandling: "deny" }),
      { now: NOW },
    );
    expect(decision.effect).toBe("deny");
    expect(decision.code).toBe("out_of_scope_changes");
    expect(decision.outOfScopeFiles).toEqual(["README.md"]);
  });

  it.each([
    ".github/workflows/deploy.yml",
    "deploy/compose/docker-compose.yml",
    "packages/db/migrations/002_evil.sql",
    "pnpm-lock.yaml",
    ".env",
    "CODEOWNERS",
  ])("requires approval for sensitive path %s even when in scope", (file) => {
    const decision = evaluatePolicy(
      req({
        resource: pushResource({
          changedFiles: [file],
          declaredScope: ["**"],
        }),
      }),
      config(),
      { now: NOW },
    );
    expect(decision.effect).toBe("require_approval");
    expect(decision.reasons).toContain("sensitive_paths");
    expect(decision.sensitiveFiles).toEqual([file]);
  });

  it("does not treat .env.example as sensitive", () => {
    const decision = evaluatePolicy(
      req({
        resource: pushResource({ changedFiles: [".env.example"], declaredScope: ["**"] }),
      }),
      config(),
      { now: NOW },
    );
    expect(decision.effect).toBe("allow");
    expect(decision.sensitiveFiles).toEqual([]);
  });

  it("supports extra sensitive patterns from policy", () => {
    const decision = evaluatePolicy(
      req({
        resource: pushResource({ changedFiles: ["billing/rates.ts"], declaredScope: ["**"] }),
      }),
      config({ extraSensitivePatterns: ["billing/**"] }),
      { now: NOW },
    );
    expect(decision.effect).toBe("require_approval");
    expect(decision.sensitiveFiles).toEqual(["billing/rates.ts"]);
  });

  it("denies invalid changed paths and .git internals", () => {
    const traversal = evaluatePolicy(
      req({ resource: pushResource({ changedFiles: ["../outside.txt"], declaredScope: ["**"] }) }),
      config(),
      { now: NOW },
    );
    expect(traversal.effect).toBe("deny");
    expect(traversal.code).toBe("invalid_path");

    const gitInternal = evaluatePolicy(
      req({ resource: pushResource({ changedFiles: [".git/config"], declaredScope: ["**"] }) }),
      config(),
      { now: NOW },
    );
    expect(gitInternal.effect).toBe("deny");
    expect(gitInternal.code).toBe("git_internal_path");
  });

  it("denies invalid declared scope patterns", () => {
    const decision = evaluatePolicy(
      req({ resource: pushResource({ declaredScope: ["../everything/**"] }) }),
      config(),
      { now: NOW },
    );
    expect(decision.effect).toBe("deny");
    expect(decision.code).toBe("invalid_scope");
  });

  it("allows publication with a valid, fully bound approval", () => {
    const decision = evaluatePolicy(
      req({
        resource: pushResource({
          changedFiles: ["src/Header.tsx", "README.md", ".github/workflows/ci.yml"],
        }),
        approval: approval(),
      }),
      config(),
      { now: NOW },
    );
    expect(decision.effect).toBe("allow");
    expect(decision.approvalId).toBe("apr-1");
    expect(decision.reasons).toEqual(
      expect.arrayContaining(["out_of_scope_changes", "sensitive_paths", "approval_valid"]),
    );
  });

  it.each([
    ["wrong action", { action: "github.pr.create" }, "approval_action_mismatch"],
    ["wrong subject", { subjectId: "attempt-other" }, "approval_subject_mismatch"],
    ["wrong revision", { revision: "sha-old" }, "approval_revision_mismatch"],
    ["wrong policy version", { policyVersion: "v0" }, "approval_policy_version_mismatch"],
    ["pending", { status: "pending" as const }, "approval_not_approved"],
    ["denied", { status: "denied" as const }, "approval_not_approved"],
    ["revoked", { status: "revoked" as const }, "approval_not_approved"],
    ["consumed", { status: "consumed" as const }, "approval_consumed"],
    ["expired", { expiresAt: new Date(NOW.getTime() - 1).toISOString() }, "approval_expired"],
    ["agent decider", { decidedByKind: "agent" as const }, "approval_decider_not_human"],
    ["missing decider", { decidedById: null, decidedByKind: null }, "approval_decider_not_human"],
    ["self approved", { requestedById: "user-admin", requestedByKind: "user" as const }, "approval_self_approved"],
  ])("rejects approval with %s", (_label, overrides, expectedReason) => {
    const decision = evaluatePolicy(
      req({
        resource: pushResource({ changedFiles: ["README.md"], declaredScope: ["src/**"] }),
        approval: approval(overrides as Partial<Approval>),
      }),
      config(),
      { now: NOW },
    );
    expect(decision.effect).toBe("require_approval");
    expect(decision.code).toBe("approval_required");
    expect(decision.reasons).toContain(expectedReason);
    expect(decision.approvalId).toBeUndefined();
  });

  it("rejects an approval whose org differs from the resource", () => {
    const decision = evaluatePolicy(
      req({
        resource: pushResource({ changedFiles: ["README.md"] }),
        approval: approval({ orgId: "org-2" }),
      }),
      config(),
      { now: NOW },
    );
    expect(decision.effect).toBe("require_approval");
    expect(decision.reasons).toContain("approval_tenant_mismatch");
  });

  it("cannot satisfy an approval requirement when subject or revision binding is missing", () => {
    const decision = evaluatePolicy(
      req({
        resource: pushResource({
          changedFiles: ["README.md"],
          subjectId: undefined,
          headSha: undefined,
        }),
        approval: approval(),
      }),
      config(),
      { now: NOW },
    );
    expect(decision.effect).toBe("require_approval");
    expect(decision.approvalRequest?.subjectId).toBeNull();
    expect(decision.approvalRequest?.revision).toBeNull();
    expect(decision.reasons).toContain("approval_subject_mismatch");
  });

  it("always requires approval for actions marked always-approval", () => {
    const decision = evaluatePolicy(
      req({
        action: "github.workflow.rerun",
        principal: orgAdmin,
        resource: pushResource({ changedFiles: ["src/Header.tsx"] }),
      }),
      config({ autonomyLevel: 3 }),
      { now: NOW },
    );
    expect(decision.effect).toBe("require_approval");
    expect(decision.reasons).toContain("action_requires_approval");
  });
});

describe("approval lifecycle helpers", () => {
  const binding = {
    orgId: "org-1",
    action: "github.branch.push",
    subjectId: "attempt-1",
    revision: "sha-current",
    policyVersion: "v1",
    now: NOW,
  };

  it("validates a pending approval as not approved", () => {
    const validation = validateApproval(approval({ status: "pending" }), binding);
    expect(validation).toEqual({ ok: false, issue: "not_approved" });
  });

  it("consumes a valid approval once and rejects replay", () => {
    const result = consumeApproval(approval(), binding);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.approval.status).toBe("consumed");
    expect(result.approval.consumedAt).toBe(NOW.toISOString());

    const replay = consumeApproval(result.approval, binding);
    expect(replay).toEqual({ ok: false, issue: "consumed" });
  });

  it("does not consume an approval after the revision changes", () => {
    const result = consumeApproval(approval(), { ...binding, revision: "sha-new" });
    expect(result).toEqual({ ok: false, issue: "revision_mismatch" });
  });

  it("creates pending approval requests with bounded expiry", () => {
    const request = createApprovalRequest({
      id: "apr-2",
      orgId: "org-1",
      action: "github.branch.push",
      subjectId: "attempt-2",
      revision: "sha-2",
      policyVersion: "v1",
      requestedById: "agent-1",
      requestedByKind: "agent",
      ttlMs: 15 * 60 * 1000,
      now: NOW,
    });

    expect(request.status).toBe("pending");
    expect(request.decidedById).toBeNull();
    expect(request.expiresAt).toBe(new Date(NOW.getTime() + 15 * 60 * 1000).toISOString());
    expect(() =>
      createApprovalRequest({ ...request, id: "apr-3", ttlMs: 0 }),
    ).toThrow(/ttlMs/);
    expect(() =>
      createApprovalRequest({ ...request, id: "apr-4", ttlMs: 48 * 60 * 60 * 1000 }),
    ).toThrow(/ttlMs/);
  });
});
