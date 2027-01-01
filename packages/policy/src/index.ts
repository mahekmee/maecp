/**
 * @maecp/policy — deterministic policy, scope, approval, and authorization kernel.
 *
 * Public surface. Keep imports from this package only; submodules are
 * implementation detail.
 */

export {
  ACTION_CATALOG,
  ActorKindEnum,
  ActionIdEnum,
  AutonomyLevelEnum,
  FORBIDDEN_ACTIONS,
  ForbiddenActionIdEnum,
  ROLE_RANK,
  RiskLevelEnum,
  RoleEnum,
  getActionDefinition,
  isForbiddenAction,
  isKnownAction,
  type ActionDefinition,
  type ActionId,
  type ActorKind,
  type ApprovalRule,
  type AutonomyLevel,
  type ForbiddenActionId,
  type RiskLevel,
  type Role,
} from "./catalog";

export {
  ApprovalSchema,
  ApprovalStatusEnum,
  consumeApproval,
  createApprovalRequest,
  validateApproval,
  type Approval,
  type ApprovalBinding,
  type ApprovalIssue,
  type ApprovalStatus,
  type ApprovalValidation,
  type ConsumeApprovalResult,
  type CreateApprovalRequestInput,
} from "./approvals";

export {
  DEFAULT_SENSITIVE_PATTERNS,
  PathValidationError,
  SENSITIVE_PATH_EXCEPTIONS,
  compileGlob,
  findOutOfScopeFiles,
  isGitInternalPath,
  isSensitivePath,
  matchesPathPattern,
  normalizeRepoPath,
  type PathValidationErrorCode,
  type ScopeEvaluation,
} from "./paths";

export {
  PolicyConfigSchema,
  evaluatePolicy,
  isValidBranchName,
  type AgentPrincipal,
  type ApprovalRequestDetails,
  type PolicyCode,
  type PolicyConfig,
  type PolicyConfigInput,
  type PolicyDecision,
  type PolicyEffect,
  type PolicyPrincipal,
  type PolicyRequest,
  type PolicyResource,
  type ServicePrincipal,
  type UserPrincipal,
} from "./engine";
