/**
 * Deterministic policy engine.
 *
 * Evaluates an already-authenticated action request against a versioned
 * organization policy and returns `allow`, `deny`, or `require_approval` with
 * machine-readable reasons. This module never calls a model, database, or
 * network. Authorization decisions are code, not prompt text.
 *
 * Security invariants (always enforced, regardless of policy or approval):
 * - Hard-prohibited actions are denied (see catalog `FORBIDDEN_ACTIONS`).
 * - Unknown actions are denied by default.
 * - Cross-tenant requests are denied.
 * - Agents never write to GitHub, never decide approvals, and never receive
 *   platform secrets.
 * - Default/protected branches are never written directly.
 * - Changed paths must be safe repository-relative paths, and `.git/**` is
 *   never writable.
 * - Out-of-scope or security-sensitive changes need a valid approval bound to
 *   the exact action, subject, revision, and policy version.
 */

import { z } from "zod";
import {
  ACTION_CATALOG,
  ActorKindEnum,
  AutonomyLevelEnum,
  FORBIDDEN_ACTIONS,
  ROLE_RANK,
  RoleEnum,
  type ActionId,
  type ApprovalRule,
  type Role,
} from "./catalog";
import { validateApproval, type Approval } from "./approvals";
import {
  compileGlob,
  findOutOfScopeFiles,
  isGitInternalPath,
  isSensitivePath,
  PathValidationError,
  type ScopeEvaluation,
} from "./paths";

// ============================================================
// Configuration and request types
// ============================================================

export const PolicyConfigSchema = z.object({
  /** Version identifier recorded on decisions and bound into approvals. */
  version: z.string().min(1).max(64),
  /** 0 observe, 1 recommend, 2 assisted execution, 3 controlled automation (allowlisted maintenance only). */
  autonomyLevel: AutonomyLevelEnum,
  outOfScopeChangeHandling: z.enum(["require_approval", "deny"]).default("require_approval"),
  sensitivePathsRequireApproval: z.boolean().default(true),
  extraSensitivePatterns: z.array(z.string().min(1).max(1024)).max(100).default([]),
});
export type PolicyConfigInput = z.input<typeof PolicyConfigSchema>;
export type PolicyConfig = z.output<typeof PolicyConfigSchema>;

export interface UserPrincipal {
  kind: "user";
  id: string;
  orgId: string;
  role: Role;
}

export interface AgentPrincipal {
  kind: "agent";
  id: string;
  orgId: string;
}

export interface ServicePrincipal {
  kind: "service";
  id: string;
  orgId: string;
}

export type PolicyPrincipal = UserPrincipal | AgentPrincipal | ServicePrincipal;

export interface PolicyResource {
  /** Tenant that owns the target resource. Must be derived server-side. */
  orgId: string;
  /** Stable identifier of the approval subject, e.g. the attempt or pull request ID. */
  subjectId?: string;
  repositoryId?: string;
  /** Target/head branch for repository-mutating actions. */
  branchName?: string;
  defaultBranch?: string;
  protectedBranches?: readonly string[];
  /** Exact revision the action would publish or act on (head SHA or version). */
  headSha?: string;
  /** Files changed by the proposed publication. Required for scope-checked actions. */
  changedFiles?: readonly string[];
  /** Glob patterns declared and approved for the task. Empty means no declared scope. */
  declaredScope?: readonly string[];
  /** For `approval.decide`: the user who created the request, when known. */
  approvalRequestedById?: string;
}

export interface PolicyRequest {
  action: string;
  principal: PolicyPrincipal;
  resource: PolicyResource;
  approval?: Approval | null;
}

// ============================================================
// Decision types
// ============================================================

export type PolicyEffect = "allow" | "deny" | "require_approval";

export type PolicyCode =
  | "allowed"
  | "invalid_policy_config"
  | "forbidden_action"
  | "unknown_action"
  | "tenant_mismatch"
  | "actor_not_allowed"
  | "role_insufficient"
  | "autonomy_insufficient"
  | "self_approval_forbidden"
  | "branch_required"
  | "invalid_branch"
  | "protected_branch_write"
  | "changed_files_required"
  | "invalid_path"
  | "git_internal_path"
  | "invalid_scope"
  | "out_of_scope_changes"
  | "approval_required";

export interface ApprovalRequestDetails {
  orgId: string;
  action: string;
  subjectId: string | null;
  revision: string | null;
  policyVersion: string;
  requiredFor: string[];
}

export interface PolicyDecision {
  effect: PolicyEffect;
  code: PolicyCode;
  action: string;
  policyVersion: string;
  explanation: string;
  /** Machine-readable reason tags; always non-empty. */
  reasons: string[];
  evaluatedAt: string;
  approvalRequest?: ApprovalRequestDetails;
  approvalId?: string;
  outOfScopeFiles?: string[];
  sensitiveFiles?: string[];
}

// ============================================================
// Branch validation (Git ref-name safety subset)
// ============================================================

const BRANCH_FORBIDDEN_CHARS = /[\u0000-\u0020\u007f~^:?*[\\]/;
const SHA_LIKE = /^[0-9a-f]{40}$/i;

/**
 * Validate a Git branch name without invoking Git. Enforces the ref-format
 * rules that matter for safe platform branch writes.
 */
export function isValidBranchName(branchName: string): boolean {
  if (typeof branchName !== "string" || branchName.length === 0 || branchName.length > 255) {
    return false;
  }
  if (BRANCH_FORBIDDEN_CHARS.test(branchName)) {
    return false;
  }
  if (
    branchName === "@" ||
    branchName === "HEAD" ||
    SHA_LIKE.test(branchName) ||
    branchName.startsWith("-") ||
    branchName.startsWith("/") ||
    branchName.endsWith("/") ||
    branchName.endsWith(".") ||
    branchName.endsWith(".lock") ||
    branchName.includes("..") ||
    branchName.includes("//") ||
    branchName.includes("@{")
  ) {
    return false;
  }
  for (const segment of branchName.split("/")) {
    if (segment.length === 0 || segment.startsWith(".") || segment.endsWith(".lock")) {
      return false;
    }
  }
  return true;
}

// ============================================================
// Engine
// ============================================================

type DecisionBody = Omit<PolicyDecision, "action" | "policyVersion" | "evaluatedAt">;

export function evaluatePolicy(
  request: PolicyRequest,
  configInput: PolicyConfigInput,
  options: { now?: Date } = {},
): PolicyDecision {
  const now = options.now ?? new Date();
  const evaluatedAt = now.toISOString();
  const action = typeof request?.action === "string" ? request.action : "";
  const rawVersion =
    configInput && typeof (configInput as { version?: unknown }).version === "string"
      ? ((configInput as { version: string }).version)
      : "invalid";

  const finish = (body: DecisionBody): PolicyDecision => ({
    ...body,
    action,
    policyVersion: body.code === "invalid_policy_config" ? rawVersion : config.version,
    evaluatedAt,
  });

  const configResult = PolicyConfigSchema.safeParse(configInput);
  if (!configResult.success) {
    return finish({
      effect: "deny",
      code: "invalid_policy_config",
      explanation: "Policy configuration failed validation; failing closed.",
      reasons: ["invalid_policy_config"],
    });
  }
  const config = configResult.data;

  const deny = (code: PolicyCode, explanation: string, reasons: string[], extra: Partial<DecisionBody> = {}) =>
    finish({
      effect: "deny",
      code,
      explanation,
      reasons,
      ...extra,
    });

  // 1. Tenant boundary: the principal and the resource must belong to the same org.
  const principal = request?.principal;
  const resource = request?.resource;
  if (
    !principal ||
    !resource ||
    typeof principal.orgId !== "string" ||
    typeof resource.orgId !== "string" ||
    principal.orgId.length === 0 ||
    principal.orgId !== resource.orgId
  ) {
    return deny(
      "tenant_mismatch",
      "Principal and resource must belong to the same organization.",
      ["tenant_mismatch"],
    );
  }

  // 2. Hard prohibitions cannot be overridden by policy, role, autonomy, or approval.
  if (Object.prototype.hasOwnProperty.call(FORBIDDEN_ACTIONS, action)) {
    const reason = FORBIDDEN_ACTIONS[action as keyof typeof FORBIDDEN_ACTIONS];
    return deny("forbidden_action", reason, ["hard_prohibition", "forbidden_action"]);
  }

  // 3. Default deny for unknown operations.
  const definition = Object.prototype.hasOwnProperty.call(ACTION_CATALOG, action)
    ? ACTION_CATALOG[action as ActionId]
    : undefined;
  if (!definition) {
    return deny(
      "unknown_action",
      "Operation is not in the action catalog; denied by default.",
      ["unknown_action"],
    );
  }

  // 4. Actor-kind allowlist (agents never perform GitHub writes or approvals).
  const actorKindResult = ActorKindEnum.safeParse(principal.kind);
  if (!actorKindResult.success || !definition.allowedActorKinds.includes(actorKindResult.data)) {
    return deny(
      "actor_not_allowed",
      `Actor kind '${String(principal.kind)}' is not allowed to perform '${action}'.`,
      ["actor_not_allowed", `actor:${String(principal.kind)}`],
    );
  }

  // 5. Human role check.
  if (principal.kind === "user") {
    const roleResult = RoleEnum.safeParse(principal.role);
    if (!roleResult.success || ROLE_RANK[roleResult.data] < ROLE_RANK[definition.minRole]) {
      return deny(
        "role_insufficient",
        `Role '${String(principal.role)}' is insufficient for '${action}' (minimum '${definition.minRole}').`,
        ["role_insufficient", `required_role:${definition.minRole}`],
      );
    }
  }

  // 6. Separation of duties: a requester cannot decide their own approval.
  if (
    action === "approval.decide" &&
    principal.kind === "user" &&
    typeof resource.approvalRequestedById === "string" &&
    resource.approvalRequestedById.length > 0 &&
    resource.approvalRequestedById === principal.id
  ) {
    return deny(
      "self_approval_forbidden",
      "A requester cannot decide their own approval request.",
      ["self_approval_forbidden"],
    );
  }

  // 7. Autonomy level can only narrow eligibility.
  if (config.autonomyLevel < definition.minAutonomy) {
    return deny(
      "autonomy_insufficient",
      `Autonomy level ${config.autonomyLevel} is below the minimum (${definition.minAutonomy}) for '${action}'.`,
      ["autonomy_insufficient", `required_autonomy:${definition.minAutonomy}`],
    );
  }

  // 8. Repository-mutating actions must target a valid, non-protected platform branch.
  if (definition.requiresBranch) {
    const branchName = resource.branchName;
    if (typeof branchName !== "string" || branchName.length === 0) {
      return deny(
        "branch_required",
        `Action '${action}' requires an explicit target branch.`,
        ["branch_required"],
      );
    }
    if (!isValidBranchName(branchName)) {
      return deny("invalid_branch", "Target branch name is not a valid Git branch name.", [
        "invalid_branch",
      ]);
    }

    const protectedPatterns = [resource.defaultBranch, ...(resource.protectedBranches ?? [])].filter(
      (pattern): pattern is string => typeof pattern === "string" && pattern.length > 0,
    );
    for (const pattern of protectedPatterns) {
      let matches = pattern === branchName;
      if (!matches) {
        try {
          matches = compileGlob(pattern).test(branchName);
        } catch {
          matches = false;
        }
      }
      if (matches) {
        return deny(
          "protected_branch_write",
          `Refusing to write directly to protected branch '${branchName}' (matched '${pattern}').`,
          ["protected_branch_write", `protected_pattern:${pattern}`],
        );
      }
    }
  }

  // 9. Scope and sensitive-path evaluation for repository publication actions.
  const approvalReasons: string[] = [];
  let outOfScopeFiles: string[] = [];
  let sensitiveFiles: string[] = [];
  const scopeEvaluation: Partial<DecisionBody> = {};

  const approvalRule: ApprovalRule = definition.requiresApproval;

  if (approvalRule === "scope_or_sensitive") {
    if (!Array.isArray(resource.changedFiles)) {
      return deny(
        "changed_files_required",
        `Action '${action}' requires the changed file list before policy can evaluate scope.`,
        ["changed_files_required"],
      );
    }

    let evaluation: ScopeEvaluation;
    try {
      evaluation = findOutOfScopeFiles(resource.changedFiles, resource.declaredScope ?? []);
    } catch (error) {
      if (error instanceof PathValidationError) {
        return deny(
          "invalid_scope",
          "Declared scope contains an invalid glob pattern; denying publication.",
          ["invalid_scope", `scope_error:${error.code}`],
        );
      }
      throw error;
    }

    if (evaluation.invalidPaths.length > 0) {
      return deny(
        "invalid_path",
        "Changed files contain invalid or unsafe repository paths.",
        ["invalid_path", `invalid_count:${evaluation.invalidPaths.length}`],
      );
    }

    const allFiles = [...evaluation.inScope, ...evaluation.outOfScope];

    for (const file of allFiles) {
      if (isGitInternalPath(file)) {
        return deny(
          "git_internal_path",
          "Changes inside the Git internal directory are never allowed.",
          ["git_internal_path", `file:${file}`],
        );
      }
    }

    try {
      sensitiveFiles = allFiles.filter((file) => isSensitivePath(file, config.extraSensitivePatterns));
    } catch (error) {
      if (error instanceof PathValidationError) {
        return deny(
          "invalid_scope",
          "Organization policy contains an invalid sensitive-path pattern; denying publication.",
          ["invalid_scope", `sensitive_pattern_error:${error.code}`],
        );
      }
      throw error;
    }

    outOfScopeFiles = evaluation.outOfScope;
    scopeEvaluation.outOfScopeFiles = outOfScopeFiles;
    scopeEvaluation.sensitiveFiles = sensitiveFiles;

    if (outOfScopeFiles.length > 0) {
      if (config.outOfScopeChangeHandling === "deny") {
        return deny(
          "out_of_scope_changes",
          "Changed files are outside the declared task scope and policy denies out-of-scope publication.",
          ["out_of_scope_changes"],
          scopeEvaluation,
        );
      }
      approvalReasons.push("out_of_scope_changes");
    }

    if (sensitiveFiles.length > 0 && config.sensitivePathsRequireApproval) {
      approvalReasons.push("sensitive_paths");
    }
  }

  if (approvalRule === "always") {
    approvalReasons.push("action_requires_approval");
  }

  // 10. Approval gate.
  if (approvalReasons.length > 0) {
    const requiredFor = [...new Set(approvalReasons)];
    const approvalRequest: ApprovalRequestDetails = {
      orgId: resource.orgId,
      action,
      subjectId:
        typeof resource.subjectId === "string" && resource.subjectId.length > 0
          ? resource.subjectId
          : null,
      revision:
        typeof resource.headSha === "string" && resource.headSha.length > 0 ? resource.headSha : null,
      policyVersion: config.version,
      requiredFor,
    };
    const baseExtra: Partial<DecisionBody> = {
      ...scopeEvaluation,
      approvalRequest,
    };

    if (!request.approval) {
      return finish({
        effect: "require_approval",
        code: "approval_required",
        explanation:
          "Human approval is required before this action can execute. Request an approval bound to the exact action, subject, revision, and policy version.",
        reasons: [...requiredFor, "approval_missing"],
        ...baseExtra,
      });
    }

    const validation = validateApproval(request.approval, {
      orgId: resource.orgId,
      action,
      subjectId: resource.subjectId,
      revision: resource.headSha,
      policyVersion: config.version,
      now,
    });

    if (!validation.ok) {
      return finish({
        effect: "require_approval",
        code: "approval_required",
        explanation: `The supplied approval is not usable (${validation.issue}); a new or corrected approval is required.`,
        reasons: [...requiredFor, `approval_${validation.issue}`],
        ...baseExtra,
      });
    }

    return finish({
      effect: "allow",
      code: "allowed",
      explanation:
        "Action allowed with a valid, revision-bound approval. Consume the approval atomically immediately before execution.",
      reasons: [...requiredFor, "approval_valid"],
      ...baseExtra,
      approvalId: request.approval.id,
    });
  }

  // 11. No approval required and every hard constraint passed.
  return finish({
    effect: "allow",
    code: "allowed",
    explanation: "Action allowed by policy.",
    reasons: ["within_policy"],
    ...scopeEvaluation,
  });
}
