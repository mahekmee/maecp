/**
 * Deterministic policy catalog.
 *
 * Every operation that the platform can perform must be listed here. Unknown
 * operations are denied by default. Hard prohibitions cannot be enabled by
 * policy or overridden by autonomy level, role, or approval.
 */

import { z } from "zod";

export const RoleEnum = z.enum(["viewer", "member", "admin", "owner"]);
export type Role = z.infer<typeof RoleEnum>;

export const ROLE_RANK: Readonly<Record<Role, number>> = {
  viewer: 0,
  member: 1,
  admin: 2,
  owner: 3,
};

export const ActorKindEnum = z.enum(["user", "agent", "service"]);
export type ActorKind = z.infer<typeof ActorKindEnum>;

export const AutonomyLevelEnum = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
]);
export type AutonomyLevel = z.infer<typeof AutonomyLevelEnum>;

export const RiskLevelEnum = z.enum(["low", "medium", "high", "critical"]);
export type RiskLevel = z.infer<typeof RiskLevelEnum>;

export const ActionIdEnum = z.enum([
  "task.create",
  "task.assign",
  "attempt.run",
  "attempt.cancel",
  "github.branch.create",
  "github.branch.push",
  "github.pr.create",
  "github.pr.comment",
  "github.pr.update_branch",
  "github.workflow.rerun",
  "repo.config.change",
  "policy.change",
  "agent.register",
  "approval.request",
  "approval.decide",
]);
export type ActionId = z.infer<typeof ActionIdEnum>;

export const ForbiddenActionIdEnum = z.enum([
  "github.merge",
  "deploy.production",
  "git.force_push",
  "branch_protection.disable",
  "repo.delete",
  "agent.grant_platform_secret",
  "policy.bypass",
  "audit.delete",
]);
export type ForbiddenActionId = z.infer<typeof ForbiddenActionIdEnum>;

export type ApprovalRule = "never" | "always" | "scope_or_sensitive";

export interface ActionDefinition {
  action: ActionId;
  risk: RiskLevel;
  /** Actor kinds permitted to request this action. Agents are never allowed to write to GitHub. */
  allowedActorKinds: readonly ActorKind[];
  /** Minimum role for human (`user`) principals. Service principals are authorized by allowlist only. */
  minRole: Role;
  /** Minimum configured autonomy level. Autonomy can only narrow eligibility. */
  minAutonomy: AutonomyLevel;
  requiresApproval: ApprovalRule;
  /** True when the action changes repository state and therefore must target a platform branch. */
  mutatesRepository: boolean;
  /** True when the request must name a non-protected target branch. */
  requiresBranch: boolean;
  description: string;
}

/**
 * Operation catalog. Aligned with technical.md §12 ("Policy and approvals").
 *
 * Notes:
 * - `github.merge`, production deploy, force push, protection bypass, and
 *   similar operations intentionally have no catalog entry; they live in the
 *   separate forbidden list and are always denied.
 * - Autonomy level bounds are strict: the MVP supports levels 0-2, and level 3
 *   exposes only the explicitly listed higher-risk maintenance actions.
 * - No agent actor may request any GitHub write. The platform executes
 *   authorized writes itself as a service actor after verifying scope.
 */
export const ACTION_CATALOG: Readonly<Record<ActionId, ActionDefinition>> = Object.freeze({
  "task.create": {
    action: "task.create",
    risk: "low",
    allowedActorKinds: ["user"],
    minRole: "member",
    minAutonomy: 1,
    requiresApproval: "never",
    mutatesRepository: false,
    requiresBranch: false,
    description: "Create a task proposal. Does not modify any repository.",
  },
  "task.assign": {
    action: "task.assign",
    risk: "low",
    allowedActorKinds: ["user", "service"],
    minRole: "member",
    minAutonomy: 2,
    requiresApproval: "never",
    mutatesRepository: false,
    requiresBranch: false,
    description: "Assign a task to a registered agent instance.",
  },
  "attempt.run": {
    action: "attempt.run",
    risk: "medium",
    allowedActorKinds: ["user", "service"],
    minRole: "member",
    minAutonomy: 2,
    requiresApproval: "never",
    mutatesRepository: false,
    requiresBranch: false,
    description: "Queue an agent attempt in an isolated worktree. The agent receives no GitHub credentials.",
  },
  "attempt.cancel": {
    action: "attempt.cancel",
    risk: "low",
    allowedActorKinds: ["user", "service"],
    minRole: "member",
    minAutonomy: 2,
    requiresApproval: "never",
    mutatesRepository: false,
    requiresBranch: false,
    description: "Request cancellation of an active attempt.",
  },
  "github.branch.create": {
    action: "github.branch.create",
    risk: "medium",
    allowedActorKinds: ["user", "service"],
    minRole: "member",
    minAutonomy: 2,
    requiresApproval: "scope_or_sensitive",
    mutatesRepository: true,
    requiresBranch: true,
    description: "Create a platform-owned task branch. Must not target the default or a protected branch.",
  },
  "github.branch.push": {
    action: "github.branch.push",
    risk: "medium",
    allowedActorKinds: ["user", "service"],
    minRole: "member",
    minAutonomy: 2,
    requiresApproval: "scope_or_sensitive",
    mutatesRepository: true,
    requiresBranch: true,
    description: "Push verified changes to a platform-owned task branch. Non-force only.",
  },
  "github.pr.create": {
    action: "github.pr.create",
    risk: "medium",
    allowedActorKinds: ["user", "service"],
    minRole: "member",
    minAutonomy: 2,
    requiresApproval: "scope_or_sensitive",
    mutatesRepository: true,
    requiresBranch: true,
    description: "Open a pull request from a platform branch into the repository base branch.",
  },
  "github.pr.comment": {
    action: "github.pr.comment",
    risk: "low",
    allowedActorKinds: ["user", "service"],
    minRole: "member",
    minAutonomy: 2,
    requiresApproval: "never",
    mutatesRepository: false,
    requiresBranch: false,
    description: "Post a comment on a pull request.",
  },
  "github.pr.update_branch": {
    action: "github.pr.update_branch",
    risk: "high",
    allowedActorKinds: ["service", "user"],
    minRole: "member",
    minAutonomy: 3,
    requiresApproval: "always",
    mutatesRepository: true,
    requiresBranch: true,
    description: "V2: refresh a platform branch from its base. Requires approval bound to the exact head revision.",
  },
  "github.workflow.rerun": {
    action: "github.workflow.rerun",
    risk: "high",
    allowedActorKinds: ["service", "user"],
    minRole: "admin",
    minAutonomy: 3,
    requiresApproval: "always",
    mutatesRepository: false,
    requiresBranch: false,
    description: "V2: rerun a failed workflow run. Requires approval and is never used to mask a deterministic failure.",
  },
  "repo.config.change": {
    action: "repo.config.change",
    risk: "medium",
    allowedActorKinds: ["user"],
    minRole: "admin",
    minAutonomy: 2,
    requiresApproval: "always",
    mutatesRepository: false,
    requiresBranch: false,
    description: "Change repository-level MAECP configuration.",
  },
  "policy.change": {
    action: "policy.change",
    risk: "high",
    allowedActorKinds: ["user"],
    minRole: "admin",
    minAutonomy: 2,
    requiresApproval: "never",
    mutatesRepository: false,
    requiresBranch: false,
    description: "Change organization policy. Admin-only, versioned, and audited; agents can never perform this action.",
  },
  "agent.register": {
    action: "agent.register",
    risk: "medium",
    allowedActorKinds: ["user"],
    minRole: "admin",
    minAutonomy: 2,
    requiresApproval: "never",
    mutatesRepository: false,
    requiresBranch: false,
    description: "Register or update a coding agent instance configuration.",
  },
  "approval.request": {
    action: "approval.request",
    risk: "low",
    allowedActorKinds: ["user", "service"],
    minRole: "member",
    minAutonomy: 1,
    requiresApproval: "never",
    mutatesRepository: false,
    requiresBranch: false,
    description: "Create a pending approval request bound to an action, subject, revision, and policy version.",
  },
  "approval.decide": {
    action: "approval.decide",
    risk: "high",
    allowedActorKinds: ["user"],
    minRole: "admin",
    minAutonomy: 0,
    requiresApproval: "never",
    mutatesRepository: false,
    requiresBranch: false,
    description: "Approve or deny a pending request. Only humans can decide, and a requester cannot decide their own request.",
  },
});

export const FORBIDDEN_ACTIONS: Readonly<Record<ForbiddenActionId, string>> = Object.freeze({
  "github.merge": "MAECP never merges pull requests autonomously; merging is reserved for authorized humans in GitHub.",
  "deploy.production": "MAECP does not deploy to production.",
  "git.force_push": "Force-pushing can destroy history and is never allowed.",
  "branch_protection.disable": "Bypassing GitHub branch protection or rulesets is prohibited.",
  "repo.delete": "Repository deletion is never allowed through MAECP.",
  "agent.grant_platform_secret": "Coding agents never receive platform secrets or credentials.",
  "policy.bypass": "Policy, approval, and audit controls cannot be bypassed.",
  "audit.delete": "Audit history cannot be deleted through MAECP.",
});

export function isForbiddenAction(action: string): action is ForbiddenActionId {
  return Object.prototype.hasOwnProperty.call(FORBIDDEN_ACTIONS, action);
}

export function isKnownAction(action: string): action is ActionId {
  return Object.prototype.hasOwnProperty.call(ACTION_CATALOG, action);
}

export function getActionDefinition(action: string): ActionDefinition | undefined {
  return isKnownAction(action) ? ACTION_CATALOG[action] : undefined;
}
