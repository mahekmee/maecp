/*
 * MAECP Database Package
 * Phase 1 — Core Infrastructure
 * 
 * PostgreSQL schema definitions using Drizzle ORM style.
 * This is the system of record for all MAECP state.
 */

import { pgTable, uuid, text, timestamp, json, jsonb, boolean, integer, numeric, pgEnum, uniqueIndex, index, type AnyPgColumn } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

// ============================================================
// Enums
// ============================================================

// Autonomy levels
export const autonomyLevelEnum = pgEnum("autonomy_level", [
  "0",
  "1",
  "2",
  "3",
  "4",
]);

// Task statuses
export const taskStatusEnum = pgEnum("task_status", [
  "draft",
  "ready",
  "in_progress",
  "in_review",
  "done",
  "blocked",
  "cancelled",
  "failed",
]);

// Attempt statuses
export const attemptStatusEnum = pgEnum("attempt_status", [
  "queued",
  "preparing",
  "running",
  "validating",
  "publishing",
  "completed",
  "failed",
  "cancelled",
  "timed_out",
  "interrupted",
]);

// CI run statuses
export const ciRunStatusEnum = pgEnum("ci_run_status", [
  "queued",
  "running",
  "success",
  "failure",
  "cancelled",
]);

// CI job statuses
export const ciJobStatusEnum = pgEnum("ci_job_status", [
  "queued",
  "running",
  "success",
  "failure",
  "cancelled",
]);

// CI step statuses
export const ciStepStatusEnum = pgEnum("ci_step_status", [
  "queued",
  "running",
  "success",
  "failure",
  "cancelled",
]);

// Failure categories
export const failureCategoryEnum = pgEnum("failure_category", [
  "code",
  "dependency",
  "configuration",
  "infrastructure",
  "flaky_test",
  "external_service",
  "unknown",
]);

// Finding severity
export const findingSeverityEnum = pgEnum("finding_severity", [
  "critical",
  "high",
  "medium",
  "low",
  "informational",
]);

// Finding status
export const findingStatusEnum = pgEnum("finding_status", [
  "published",
  "suppressed",
  "resolved",
  "false_positive",
]);

// Approval status
export const approvalStatusEnum = pgEnum("approval_status", [
  "pending",
  "approved",
  "denied",
  "expired",
  "revoked",
  "consumed",
]);

// Event types
export const eventTypeEnum = pgEnum("event_type", [
  "task.attempt.completed",
  "task.attempt.failed",
  "attempt.cancelled",
  "pull_request.created",
  "pull_request.reanalyzed",
  "ci.failure",
  "conflict.detected",
  "conflict.resolved",
  "integration.run.started",
  "integration.run.completed",
  "security.finding",
  "approval.requested",
  "approval.decided",
  "policy.changed",
  "webhook.delivered",
  "webhook.processed",
]);

// ============================================================
// Core Tables
// ============================================================

// Organizations
export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  settings: jsonb("settings").$type<Record<string, unknown>>().default({}),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
});

// Users
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  displayName: text("display_name"),
  avatar: text("avatar"),
  role: text("role").default("member"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
});

// Organization members
export const organizationMembers = pgTable("organization_members", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role").default("member"), // owner, admin, member, viewer
  joinedAt: timestamp("joined_at").notNull().defaultNow(),
  },
  (table) => ({ organization_members_orgId_userId_idx: uniqueIndex("organization_members_orgId_userId_idx").on(table.orgId, table.userId) }),
  );

// API tokens
export const apiTokens = pgTable("api_tokens", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  tokenPrefix: text("token_prefix").notNull(),
  tokenHash: text("token_hash").notNull(), // Never return this in plain text
  scopes: jsonb("scopes").$type<string[]>().default([]), // JSON array of strings
  expiresAt: timestamp("expires_at"),
  revokedAt: timestamp("revoked_at"),
  lastUsedAt: timestamp("last_used_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({ api_tokens_orgId_tokenPrefix_idx: uniqueIndex("api_tokens_orgId_tokenPrefix_idx").on(table.orgId, table.tokenPrefix) }),
  );

// GitHub installations
export const githubInstallations = pgTable("github_installations", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").references(() => organizations.id, { onDelete: "cascade" }),
  installationId: integer("installation_id").notNull().unique(),
  accountLogin: text("account_login").notNull(),
  accountType: text("account_type").notNull(), // user, organization
  grantedPermissions: jsonb("granted_permissions").$type<string[]>().default([]), // JSON array
  grantedEvents: jsonb("granted_events").$type<string[]>().default([]), // JSON array
  suspendedAt: timestamp("suspended_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
});

// Repositories
export const repositories = pgTable("repositories", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  installationId: integer("installation_id").notNull().unique(),
  githubId: integer("github_id").notNull().unique(), // GitHub repo ID
  owner: text("owner").notNull(), // GitHub username or org
  name: text("name").notNull(), // repo name
  fullName: text("full_name").notNull(), // owner/repo
  defaultBranch: text("default_branch").notNull(),
  private: boolean("private").default(true),
  archived: boolean("archived").default(false),
  settings: jsonb("settings").$type<Record<string, unknown>>().default({}),
  syncCursor: text("sync_cursor"), // for webhook backfill pagination
  syncStatus: text("sync_status").default("idle"), // idle, syncing, error
  lastSyncAt: timestamp("last_sync_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
});

// ============================================================
// Agent and Execution Tables
// ============================================================

// Agent providers (registered adapters)
export const agentProviders = pgTable("agent_providers", {
  providerKey: text("provider_key").primaryKey(), // claude-code, codex, opencode
  displayName: text("display_name").notNull(),
  adapterVersion: text("adapter_version").notNull(),
  configSchemaVersion: text("config_schema_version").notNull(),
  verified: boolean("verified").default(false),
  verifiedAt: timestamp("verified_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Agent provider capabilities
export const agentProviderCapabilities = pgTable("agent_provider_capabilities", {
  id: uuid("id").primaryKey().defaultRandom(),
  providerKey: text("provider_key").notNull().references(() => agentProviders.providerKey, { onDelete: "cascade" }),
  capabilityKey: text("capability_key").notNull(), // executeTask, cancelTask, etc.
  support: text("support").notNull(), // native, partial, unsupported, unknown
  constraints: json("constraints"), // JSON with constraints
  verifiedAt: timestamp("verified_at"),
  },
  (table) => ({ agent_provider_capabilities_providerKey_capabilityKey_idx: uniqueIndex("agent_provider_capabilities_providerKey_capabilityKey_idx").on(table.providerKey, table.capabilityKey) }),
  );

// Agent instances
export const agentInstances = pgTable("agent_instances", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  providerKey: text("provider_key").notNull().references(() => agentProviders.providerKey, { onDelete: "cascade" }),
  name: text("name").notNull(),
  model: text("model").notNull(),
  config: jsonb("config").$type<Record<string, unknown>>().default({}), // non-secret configuration
  status: text("status").default("configured"), // configured, healthy, degraded, disabled
  maxConcurrency: integer("max_concurrency").default(1),
  lastHealthResult: text("last_health_result"),
  lastHealthAt: timestamp("last_health_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
});

// Agent credentials (encrypted)
export const agentCredentials = pgTable("agent_credentials", {
  id: uuid("id").primaryKey().defaultRandom(),
  agentInstanceId: uuid("agent_instance_id").notNull().references(() => agentInstances.id, { onDelete: "cascade" }),
  keyId: text("key_id").notNull(), // for key rotation
  encryptedPayload: text("encrypted_payload").notNull(), // never return in plain text
  nonce: text("nonce").notNull(), // for AES-GCM
  authTag: text("auth_tag").notNull(), // for AES-GCM
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  // Never select this column in queries; always exclude from schema
});

// Agent sessions
export const agentSessions = pgTable("agent_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  agentInstanceId: uuid("agent_instance_id").notNull().references(() => agentInstances.id, { onDelete: "cascade" }),
  taskAttemptId: uuid("task_attempt_id").unique(), // one session per attempt
  providerExternalSessionRef: text("provider_external_session_ref"), // opaque to core
  status: text("status").default("active"), // active, expired, terminated
  worktreeRef: text("worktree_ref"), // path relative to MAECP_WORKTREE_ROOT
  environmentSummary: text("environment_summary"),
  lastHeartbeatAt: timestamp("last_heartbeat_at"),
  startedAt: timestamp("started_at").defaultNow(),
  endedAt: timestamp("ended_at"),
  errorCode: text("error_code"),
  errorMessage: text("error_message"), // redacted
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Execution events (append-only)
export const executionEvents = pgTable("execution_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  sessionId: uuid("session_id").notNull().references(() => agentSessions.id, { onDelete: "cascade" }),
  seq: integer("seq").notNull(), // monotonic per session
  type: text("type").notNull(), // from eventTypeEnum
  payload: jsonb("payload").$type<Record<string, unknown>>().default({}), // redacted, schema-validated
  createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({ execution_events_sessionId_seq_idx: uniqueIndex("execution_events_sessionId_seq_idx").on(table.sessionId, table.seq) }),
  );

// Usage records (cost tracking)

// ============================================================
// Task and Ownership Tables
// ============================================================

// Tasks
export const tasks = pgTable("tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  repositoryId: uuid("repository_id").references(() => repositories.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  description: text("description"),
  acceptanceCriteria: jsonb("acceptance_criteria").$type<string[]>().default([]), // JSON array
  sourceType: text("source_type"), // github_issue, manual, import
  sourceRef: text("source_ref"), // GitHub issue number or other source
  status: text("status").default("draft"), // from taskStatusEnum
  priority: integer("priority").default(0),
  risk: text("risk").default("low"), // low, medium, high
  declaredScope: jsonb("declared_scope").$type<string[]>().default([]), // JSON array of path patterns/components
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
  version: integer("version").default(1), // optimistic concurrency
});

// Task scope entries
export const taskScopeEntries = pgTable("task_scope_entries", {
  id: uuid("id").primaryKey().defaultRandom(),
  taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  pathPattern: text("path_pattern"), // glob pattern or file path
  component: text("component"), // named component
  source: text("source").default("declared"), // declared, predicted, approved
  mode: text("mode").default("shared_read"), // exclusive, shared_read
  approvedBy: uuid("approved_by").references(() => users.id),
  approvedAt: timestamp("approved_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Task dependencies
export const taskDependencies = pgTable("task_dependencies", {
  id: uuid("id").primaryKey().defaultRandom(),
  taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  dependsOnTaskId: uuid("depends_on_task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  kind: text("kind").default("logical"), // logical, technical, semantic
  },
  (table) => ({ task_dependencies_taskId_dependsOnTaskId_idx: uniqueIndex("task_dependencies_taskId_dependsOnTaskId_idx").on(table.taskId, table.dependsOnTaskId) }),
  // Self-dependency forbidden — checked in application logic
  );

// Task assignments
export const taskAssignments = pgTable("task_assignments", {
  id: uuid("id").primaryKey().defaultRandom(),
  taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  agentInstanceId: uuid("agent_instance_id").references(() => agentInstances.id, { onDelete: "set null" }),
  role: text("role").default("primary"), // primary, reviewer, integrator
  status: text("status").default("assigned"), // assigned, in_progress, completed, cancelled
  assignedBy: uuid("assigned_by").references(() => users.id),
  startedAt: timestamp("started_at"),
  endedAt: timestamp("ended_at"),
  },
  (table) => ({ task_assignments_taskId_role_idx: uniqueIndex("task_assignments_taskId_role_idx").on(table.taskId, table.role) }),
  );

// Task attempts
export const agentAttempts = pgTable("agent_attempts", {
  id: uuid("id").primaryKey().defaultRandom(),
  taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  agentInstanceId: uuid("agent_instance_id").notNull().references(() => agentInstances.id, { onDelete: "cascade" }),
  attemptNumber: integer("attempt_number").notNull(),
  status: text("status").default("queued"), // from attemptStatusEnum
  baseSha: text("base_sha").notNull(), // recorded SHA when attempt started
  branchName: text("branch_name").notNull(), // platform-owned branch
  headSha: text("head_sha"), // final head SHA after agent exited
  worktreeRef: text("worktree_ref"), // path relative to MAECP_WORKTREE_ROOT
  errorCode: text("error_code"),
  errorMessage: text("error_message"), // redacted
  retryOf: uuid("retry_of").references((): AnyPgColumn => agentAttempts.id, { onDelete: "set null" }),
  timestamps: json("timestamps"), // created_at, started_at, ended_at, etc.
  },
  (table) => ({ agent_attempts_taskId_attemptNumber_idx: uniqueIndex("agent_attempts_taskId_attemptNumber_idx").on(table.taskId, table.attemptNumber) }),
  );

export const usageRecords = pgTable("usage_records", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
  attemptId: uuid("attempt_id").references(() => agentAttempts.id, { onDelete: "set null" }),
  sessionId: uuid("session_id").references(() => agentSessions.id, { onDelete: "set null" }),
  provider: text("provider").notNull(), // claude-code, codex, opencode
  model: text("model").notNull(),
  inputTokens: integer("input_tokens"), // nullable
  outputTokens: integer("output_tokens"), // nullable
  cachedTokens: integer("cached_tokens"), // nullable
  costAmount: numeric("cost_amount"), // nullable; null means unknown
  costSource: text("cost_source").default("provider_reported"),
  evidenceRef: text("evidence_ref"), // reference to stored evidence
  recordedAt: timestamp("recorded_at").notNull().defaultNow(),
});

// File ownership claims
export const fileOwnershipClaims = pgTable("file_ownership_claims", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  repositoryId: uuid("repository_id").references(() => repositories.id, { onDelete: "cascade" }),
  pathPattern: text("path_pattern").notNull(), // glob pattern and/or component
  taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
  attemptId: uuid("attempt_id").references(() => agentAttempts.id, { onDelete: "set null" }),
  mode: text("mode").default("exclusive"), // exclusive, shared_read
  acquiredAt: timestamp("acquired_at").defaultNow(),
  expiresAt: timestamp("expires_at"),
  releasedAt: timestamp("released_at"),
  releaseReason: text("release_reason"),
  active: boolean("active").default(true),
});

// Task overlaps
export const taskOverlaps = pgTable("task_overlaps", {
  // Simplified; full implementation uses proper indexing
  id: uuid("id").primaryKey().defaultRandom(),
  repositoryId: uuid("repository_id").references(() => repositories.id, { onDelete: "cascade" }),
  taskAId: uuid("task_a_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  taskBId: uuid("task_b_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  kind: text("kind").default("scope"), // scope, resource, temporal
  severity: text("severity").default("medium"), // low, medium, high
  evidence: json("evidence"), // JSON with conflict details
  status: text("status").default("detected"), // detected, resolved, dismissed
  detectedAt: timestamp("detected_at").defaultNow(),
  resolvedAt: timestamp("resolved_at"),
  },
  (table) => ({ task_overlaps_task_pair_idx: uniqueIndex("task_overlaps_task_pair_idx").on(table.taskAId, table.taskBId) }) // canonical pair ordering enforced in application logic,
  );

// ============================================================
// GitHub and PR Tables
// ============================================================

// Issues
export const issues = pgTable("issues", {
  id: uuid("id").primaryKey().defaultRandom(),
  repositoryId: uuid("repository_id").notNull().references(() => repositories.id, { onDelete: "cascade" }),
  githubId: integer("github_id").notNull().unique(), // GitHub issue number
  title: text("title").notNull(),
  body: text("body"),
  state: text("state").default("open"), // open, closed, merged
  authorLogin: text("author_login"),
  labels: jsonb("labels").$type<string[]>().default([]), // JSON array
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
});

// Branches
export const branches = pgTable("branches", {
  id: uuid("id").primaryKey().defaultRandom(),
  repositoryId: uuid("repository_id").notNull().references(() => repositories.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  headSha: text("head_sha").notNull(),
  baseBranch: text("base_branch"),
  protected: boolean("protected").default(false),
  ownerTaskId: uuid("owner_task_id").references(() => tasks.id, { onDelete: "set null" }),
  ownerAttemptId: uuid("owner_attempt_id").references(() => agentAttempts.id, { onDelete: "set null" }),
  status: text("status").default("active"), // active, stale, closed
  lastSyncedAt: timestamp("last_synced_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
});

// Commits
export const commits = pgTable("commits", {
  id: uuid("id").primaryKey().defaultRandom(),
  repositoryId: uuid("repository_id").notNull().references(() => repositories.id, { onDelete: "cascade" }),
  sha: text("sha").notNull().unique(),
  authorName: text("author_name"),
  authorEmail: text("author_email"),
  commitMessage: text("commit_message"),
  committedAt: timestamp("committed_at").notNull(),
  authoredAt: timestamp("authored_at"),
  taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
  attemptId: uuid("attempt_id").references(() => agentAttempts.id, { onDelete: "set null" }),
  source: text("source").default("platform_record"), // platform_record, trailer_signal
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Commit files
export const commitFiles = pgTable("commit_files", {
  id: uuid("id").primaryKey().defaultRandom(),
  commitId: uuid("commit_id").notNull().references(() => commits.id, { onDelete: "cascade" }),
  path: text("path").notNull(),
  status: text("status"), // added, modified, deleted, renamed
  additions: integer("additions").default(0),
  deletions: integer("deletions").default(0),
  patchKey: text("patch_key"), // reference to stored patch/artifact
});

// Commit attributions

// ============================================================
// Pull Request Tables
// ============================================================

// Pull requests
export const pullRequests = pgTable("pull_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  repositoryId: uuid("repository_id").notNull().references(() => repositories.id, { onDelete: "cascade" }),
  githubId: integer("github_id").notNull().unique(), // GitHub PR number
  title: text("title").notNull(),
  body: text("body"),
  state: text("state").default("open"), // open, closed, merged, draft
  draft: boolean("draft").default(false),
  authorLogin: text("author_login"),
  authorAgentInstanceId: uuid("author_agent_instance_id").references(() => agentInstances.id, { onDelete: "set null" }),
  headBranch: text("head_branch").notNull(),
  headSha: text("head_sha").notNull(),
  baseBranch: text("base_branch").notNull(),
  baseSha: text("base_sha").notNull(),
  mergeability: text("mergeability").default("unknown"), // clean, conflict, unknown
  mergeState: text("merge_state"), // clean, checked, blocked, ready, locked
  mergeabilityCheckedAt: timestamp("mergeability_checked_at"),
  reviewsRequired: integer("reviews_required").default(1),
  reviewsRequested: jsonb("reviews_requested").$type<string[]>().default([]), // JSON array of logins
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
  mergedAt: timestamp("merged_at"),
  closedAt: timestamp("closed_at"),
});

export const commitAttributions = pgTable("commit_attributions", {
  id: uuid("id").primaryKey().defaultRandom(),
  commitId: uuid("commit_id").notNull().references(() => commits.id, { onDelete: "cascade" }),
  taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
  attemptId: uuid("attempt_id").references(() => agentAttempts.id, { onDelete: "set null" }),
  prId: uuid("pr_id").references(() => pullRequests.id, { onDelete: "set null" }),
  source: text("source").default("platform_record"), // platform_record, trailer_signal
});

// PR commits
export const pullRequestCommits = pgTable("pull_request_commits", {
  id: uuid("id").primaryKey().defaultRandom(),
  prId: uuid("pr_id").notNull().references(() => pullRequests.id, { onDelete: "cascade" }),
  commitSha: text("commit_sha").notNull(),
  },
  (table) => ({ pull_request_commits_prId_commitSha_idx: uniqueIndex("pull_request_commits_prId_commitSha_idx").on(table.prId, table.commitSha) }),
  );

// PR files
export const pullRequestFiles = pgTable("pull_request_files", {
  id: uuid("id").primaryKey().defaultRandom(),
  prId: uuid("pr_id").notNull().references(() => pullRequests.id, { onDelete: "cascade" }),
  path: text("path").notNull(),
  status: text("status"), // added, modified, deleted, renamed
  additions: integer("additions").default(0),
  deletions: integer("deletions").default(0),
  previousPath: text("previous_path"), // for renames
});

// PR tasks
export const pullRequestTasks = pgTable("pull_request_tasks", {
  id: uuid("id").primaryKey().defaultRandom(),
  prId: uuid("pr_id").notNull().references(() => pullRequests.id, { onDelete: "cascade" }),
  taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  attemptId: uuid("attempt_id").references(() => agentAttempts.id, { onDelete: "set null" }),
  linkSource: text("link_source").default("pr_creation"), // pr_creation, reanalyze
  },
  (table) => ({ pull_request_tasks_prId_taskId_idx: uniqueIndex("pull_request_tasks_prId_taskId_idx").on(table.prId, table.taskId) }),
  );

// PR assessments
export const prAssessments = pgTable("pr_assessments", {
  id: uuid("id").primaryKey().defaultRandom(),
  prId: uuid("pr_id").notNull().references(() => pullRequests.id, { onDelete: "cascade" }),
  headSha: text("head_sha").notNull(),
  analyzerVersion: text("analyzer_version").notNull(),
  healthScore: numeric("health_score"), // 0-100, nullable
  breakdown: json("breakdown"), // JSON with component scores
  riskLevel: text("risk_level").default("low"), // low, medium, high, critical
  summary: text("summary"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({ pr_assessments_prId_headSha_analyzerVersion_idx: uniqueIndex("pr_assessments_prId_headSha_analyzerVersion_idx").on(table.prId, table.headSha, table.analyzerVersion) }),
  );

// ============================================================
// Review Tables
// ============================================================

// Reviews
export const reviews = pgTable("reviews", {
  id: uuid("id").primaryKey().defaultRandom(),
  prId: uuid("pr_id").notNull().references(() => pullRequests.id, { onDelete: "cascade" }),
  source: text("source").default("github"), // github, internal, model
  githubId: integer("github_id"), // GitHub review ID
  authorLogin: text("author_login"),
  state: text("state").default("pending"), // pending, approved, changes_requested, comment
  body: text("body"),
  submittedAt: timestamp("submitted_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
});

// Review runs
export const reviewRuns = pgTable("review_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  prId: uuid("pr_id").notNull().references(() => pullRequests.id, { onDelete: "cascade" }),
  headSha: text("head_sha").notNull(),
  scope: text("scope").default("full"), // full, focused, minimal
  modelConfigId: text("model_config_id"),
  status: text("status").default("pending"), // pending, running, completed, failed
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
  error: text("error"),
  },
  (table) => ({ review_runs_prId_headSha_scope_idx: uniqueIndex("review_runs_prId_headSha_scope_idx").on(table.prId, table.headSha, table.scope) }),
  );

// Review findings
export const reviewFindings = pgTable("review_findings", {
  id: uuid("id").primaryKey().defaultRandom(),
  reviewRunId: uuid("review_run_id").notNull().references(() => reviewRuns.id, { onDelete: "cascade" }),
  prId: uuid("pr_id").notNull().references(() => pullRequests.id, { onDelete: "cascade" }),
  headSha: text("head_sha").notNull(),
  scope: text("scope").default("full"),
  severity: text("severity").notNull(), // from findingSeverityEnum
  filePath: text("file_path"), // may be null for architecture-level findings
  lineStart: integer("line_start"), // may be null
  lineEnd: integer("line_end"), // may be null
  explanation: text("explanation").notNull(),
  evidence: jsonb("evidence").$type<Record<string, unknown>>().default({}), // code excerpt + line numbers, redacted
  recommendation: text("recommendation"),
  confidence: numeric("confidence"), // 0-1, nullable
  fingerprint: text("fingerprint").notNull(), // for dedupe
  status: text("status").default("pending"), // pending, published, suppressed, resolved
  publishedCommentId: integer("published_comment_id"), // GitHub comment ID if published
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
  },
  (table) => ({ review_findings_prId_headSha_scope_fingerprint_idx: uniqueIndex("review_findings_prId_headSha_scope_fingerprint_idx").on(table.prId, table.headSha, table.scope, table.fingerprint) }),
  );

// ============================================================
// CI/CD Tables
// ============================================================

// CI workflows
export const ciWorkflows = pgTable("ci_workflows", {
  id: uuid("id").primaryKey().defaultRandom(),
  repositoryId: uuid("repository_id").notNull().references(() => repositories.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(), // github-actions, gitlab-ci, circleci, etc.
  externalId: text("external_id").notNull(), // provider's workflow ID
  path: text("path").notNull(), // path in repo
  name: text("name").notNull(),
  state: text("state").default("active"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
});

// CI runs
export const ciRuns = pgTable("ci_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  repositoryId: uuid("repository_id").notNull().references(() => repositories.id, { onDelete: "cascade" }),
  workflowId: uuid("workflow_id").notNull().references(() => ciWorkflows.id, { onDelete: "cascade" }),
  providerRunId: text("provider_run_id").notNull().unique(), // GitHub run ID, etc.
  event: text("event").default("push"), // push, pull_request, workflow_dispatch, etc.
  status: text("status").default("queued"), // from ciRunStatusEnum
  conclusion: text("conclusion"), // from ciRunStatusEnum, nullable
  headSha: text("head_sha").notNull(),
  branch: text("branch").notNull(),
  pullRequestId: uuid("pull_request_id").references(() => pullRequests.id, { onDelete: "set null" }),
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
  durationMs: integer("duration_ms"),
  queueMs: integer("queue_ms"),
  url: text("url"), // provider's URL to the run
  rawMetadata: json("raw_metadata"), // provider-specific metadata
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// CI jobs
export const ciJobs = pgTable("ci_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => ciRuns.id, { onDelete: "cascade" }),
  providerJobId: text("provider_job_id").notNull(),
  name: text("name").notNull(),
  status: text("status").default("queued"), // from ciJobStatusEnum
  conclusion: text("conclusion"), // from ciJobStatusEnum, nullable
  timings: json("timings"), // JSON with start/end durations
  runnerName: text("runner_name"),
  runnerLabels: text("runner_labels"), // JSON array
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// CI steps
export const ciSteps = pgTable("ci_steps", {
  id: uuid("id").primaryKey().defaultRandom(),
  jobId: uuid("job_id").notNull().references(() => ciJobs.id, { onDelete: "cascade" }),
  stepNumber: integer("step_number").notNull(),
  name: text("name").notNull(),
  status: text("status").default("queued"), // from ciStepStatusEnum
  conclusion: text("conclusion"), // from ciStepStatusEnum, nullable
  timings: json("timings"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// CI log artifacts
export const ciLogArtifacts = pgTable("ci_log_artifacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").references(() => ciRuns.id, { onDelete: "cascade" }),
  jobId: uuid("job_id").references(() => ciJobs.id, { onDelete: "cascade" }),
  stepId: uuid("step_id").references(() => ciSteps.id, { onDelete: "cascade" }),
  objectKey: text("object_key").notNull(), // reference in object storage
  size: integer("size"), // bytes
  sha256: text("sha256"), // checksum
  redacted: boolean("redacted").default(false),
  truncated: boolean("truncated").default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// CI failures
export const ciFailures = pgTable("ci_failures", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").references(() => ciRuns.id, { onDelete: "cascade" }),
  jobId: uuid("job_id").references(() => ciJobs.id, { onDelete: "cascade" }),
  stepId: uuid("step_id").references(() => ciSteps.id, { onDelete: "cascade" }),
  category: text("category").notNull(), // from failureCategoryEnum
  confidence: numeric("confidence"), // 0-1
  summary: text("summary").notNull(),
  rootCause: text("root_cause"), // nullable
  recommendedAction: text("recommended_action").notNull(),
  evidenceSha256: text("evidence_sha256"), // checksum of stored evidence
  signatureHash: text("signature_hash"), // for dedupe
  status: text("status").default("open"), // open, triaged, repair_proposed, repair_validated, repair_rejected, resolved, dismissed
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
});

// CI retry decisions
export const ciRetryDecisions = pgTable("ci_retry_decisions", {
  id: uuid("id").primaryKey().defaultRandom(),
  failureId: uuid("failure_id").notNull().references(() => ciFailures.id, { onDelete: "cascade" }),
  decision: text("decision").notNull(), // approve, reject, defer
  reason: text("reason").notNull(),
  actor: text("actor").notNull(), // user or system
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Test results
export const testResults = pgTable("test_results", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").references(() => ciRuns.id, { onDelete: "cascade" }),
  jobId: uuid("job_id").references(() => ciJobs.id, { onDelete: "cascade" }),
  suite: text("suite"), // nullable
  testName: text("test_name").notNull(),
  status: text("status").notNull(), // success, failure, skipped
  durationMs: integer("duration_ms"),
  failureMessage: text("failure_message"), // redacted
  failureFingerprint: text("failure_fingerprint"), // for flaky detection
  environmentFingerprint: text("environment_fingerprint"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// CI optimization recommendations
export const ciOptimizationRecommendations = pgTable("ci_optimization_recommendations", {
  id: uuid("id").primaryKey().defaultRandom(),
  repositoryId: uuid("repository_id").notNull().references(() => repositories.id, { onDelete: "cascade" }),
  workflowId: uuid("workflow_id").references(() => ciWorkflows.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // parallelism, caching, trigger, matrix, etc.
  target: text("target").notNull(), // what is being optimized
  bottleneck: text("bottleneck").notNull(), // identified bottleneck
  proposal: text("proposal").notNull(), // proposed change
  status: text("status").default("proposed"), // proposed, validated, rejected
  baselineEvidence: json("baseline_evidence"), // JSON with before metrics
  measuredBefore: json("measured_before"), // JSON with baseline metrics
  measuredAfter: json("measured_after"), // JSON with after metrics; nullable until validated
  validatedAt: timestamp("validated_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// ============================================================
// Conflict and Integration Tables
// ============================================================

// Merge conflicts

// Conflict resolutions
export const conflictResolutions = pgTable("conflict_resolutions", {
  id: uuid("id").primaryKey().defaultRandom(),
  conflictId: uuid("conflict_id").notNull().references(() => mergeConflicts.id, { onDelete: "cascade" }),
  candidateNumber: integer("candidate_number").notNull(), // 1, 2, 3...
  strategy: text("strategy").notNull(), // ours, theirs, hybrid, manual
  explanation: text("explanation").notNull(),
  patchObjectKey: text("patch_object_key"), // reference to stored patch in object storage
  validationStatus: text("validation_status").default("pending"), // pending, targeted_tests, regression_tests, approved
  validationEvidence: json("validation_evidence"), // JSON with test results
  selection: text("selection"), // which candidate was selected
  selectedAt: timestamp("selected_at"),
  pushedAt: timestamp("pushed_at"),
  modelMetadata: json("model_metadata"), // non-secret model info used to generate
});

// Integration runs
export const integrationRuns = pgTable("integration_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  repositoryId: uuid("repository_id").notNull().references(() => repositories.id, { onDelete: "cascade" }),
  baseSha: text("base_sha").notNull(),
  combinationHash: text("combination_hash").notNull(), // base SHA + ordered set of head SHAs + algorithm version
  status: text("status").default("queued"), // queued, preparing, merging, validating, passed, failed, needs_human, cancelled, stale
  workspaceRef: text("workspace_ref"), // path to isolated integration workspace
  summary: text("summary"),
  requestedBy: uuid("requested_by").references(() => users.id),
  startAt: timestamp("start_at"),
  completionAt: timestamp("completion_at"),
  correlationId: text("correlation_id"),
  },
  (table) => ({ integration_runs_repositoryId_combinationHash_idx: uniqueIndex("integration_runs_repositoryId_combinationHash_idx").on(table.repositoryId, table.combinationHash) }),
  );

// Integration run items
export const integrationRunItems = pgTable("integration_run_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => integrationRuns.id, { onDelete: "cascade" }),
  position: integer("position").notNull(), // order in combination
  prTaskId: uuid("pr_task_id").references(() => pullRequestTasks.id, { onDelete: "set null" }), // or task/attempt
  headSha: text("head_sha").notNull(),
  status: text("status").default("pending"), // pending, merged, failed
  mergeSha: text("merge_sha"), // SHA after merge, nullable
  failureSummary: text("failure_summary"),
  },
  (table) => ({ integration_run_items_runId_position_idx: uniqueIndex("integration_run_items_runId_position_idx").on(table.runId, table.position) }),
  );

// Integration checks
export const integrationChecks = pgTable("integration_checks", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id").notNull().references(() => integrationRuns.id, { onDelete: "cascade" }),
  name: text("name").notNull(), // test suite name, command, etc.
  command: text("command"), // shell command if applicable
  status: text("status").default("pending"), // pending, running, passed, failed, timed_out
  exitCode: integer("exit_code"),
  durationMs: integer("duration_ms"),
  evidenceObjectKey: text("evidence_object_key"), // reference to stored log/artifact
  createdAt: timestamp("created_at").defaultNow(),
});

export const mergeConflicts = pgTable("merge_conflicts", {
  id: uuid("id").primaryKey().defaultRandom(),
  repositoryId: uuid("repository_id").notNull().references(() => repositories.id, { onDelete: "cascade" }),
  prId: uuid("pr_id").references(() => pullRequests.id, { onDelete: "cascade" }),
  integrationRunId: uuid("integration_run_id").references(() => integrationRuns.id, { onDelete: "set null" }),
  type: text("type").notNull(), // modify/delete, add/add, same_file, same_function, dependency, migration, api, architecture
  severity: text("severity").default("medium"), // low, medium, high, critical
  files: jsonb("files").$type<string[]>().default([]), // JSON array of affected file paths
  baseSha: text("base_sha").notNull(),
  oursSha: text("ours_sha").notNull(),
  theirSha: text("their_sha").notNull(),
  evidence: json("evidence"), // git output excerpts, redacted
  status: text("status").default("detected"), // detected, analyzing, resolution_proposed, validated, resolved
  detectedAt: timestamp("detected_at").defaultNow(),
  resolvedAt: timestamp("resolved_at"),
  resolutionExplanation: text("resolution_explanation"),
});

// ============================================================
// Security Tables
// ============================================================

// Security findings
export const securityFindings = pgTable("security_findings", {
  id: uuid("id").primaryKey().defaultRandom(),
  repositoryId: uuid("repository_id").references(() => repositories.id, { onDelete: "cascade" }),
  prId: uuid("pr_id").references(() => pullRequests.id, { onDelete: "set null" }),
  source: text("source").notNull(), // rule_id, scan, model, etc.
  ruleId: text("rule_id").notNull(), // identifier of the security rule/ scanner
  severity: text("severity").notNull(), // critical, high, medium, low
  title: text("title").notNull(),
  description: text("description"),
  filePath: text("file_path"),
  lineStart: integer("line_start"),
  lineEnd: integer("line_end"),
  evidence: jsonb("evidence").$type<Record<string, unknown>>().default({}), // redacted
  fingerprint: text("fingerprint").notNull(), // for dedupe
  status: text("status").default("open"), // open, investigated, resolved, false_positive
  firstSeenAt: timestamp("first_seen_at").defaultNow(),
  lastSeenAt: timestamp("last_seen_at").defaultNow(),
  resolvedAt: timestamp("resolved_at"),
  },
  (table) => ({ security_findings_ruleId_fingerprint_idx: uniqueIndex("security_findings_ruleId_fingerprint_idx").on(table.ruleId, table.fingerprint) }),
  );

// ============================================================
// Audit Tables
// ============================================================

// Audit events
export const auditEvents = pgTable("audit_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull(),
  actorType: text("actor_type").notNull(), // user, agent, system, github
  actorId: text("actor_id").notNull(), // user ID, agent instance ID, GitHub ID
  action: text("action").notNull(), // The action performed
  subjectType: text("subject_type").notNull(), // task, attempt, pr, commit, policy, approval
  subjectId: text("subject_id").notNull(), // identifier of the subject
  correlationId: text("correlation_id"), // link to originating request/job
  metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}), // redacted JSON with safe keys
  occurredAt: timestamp("occurred_at").notNull().defaultNow(),
});

// Indexes for audit queries
// (created via migrations, not inline here)

// ============================================================
// Webhook Deliveries
// ============================================================

export const webhookDeliveries = pgTable("webhook_deliveries", {
  id: uuid("id").primaryKey().defaultRandom(),
  repositoryId: uuid("repository_id").references(() => repositories.id, { onDelete: "set null" }),
  deliveryId: text("delivery_id").notNull().unique(), // GitHub X-GitHub-Delivery; uniqueness enforces dedupe
  event: text("event").notNull(),
  action: text("action"),
  payloadHash: text("payload_hash").notNull(), // SHA-256 of exact raw body
  status: text("status").notNull().default("processing"), // processing, processed, ignored, failed
  ignoreReason: text("ignore_reason"),
  error: jsonb("error").$type<{ code: string; message: string } | null>(),
  attempts: integer("attempts").notNull().default(1),
  receivedAt: timestamp("received_at").notNull().defaultNow(),
  processedAt: timestamp("processed_at"),
});

// ============================================================
// Outbox Events
// ============================================================

export const outboxEvents = pgTable("outbox_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  aggregateRef: text("aggregate_ref").notNull(), // e.g., "tasks/1", "pull_requests/1"
  eventType: text("event_type").notNull(), // e.g., "task.attempt.completed.v1"
  payload: jsonb("payload").$type<Record<string, unknown>>().default({}), // validated, redacted
  availableAt: timestamp("available_at"), // when this event becomes available
  attempts: integer("attempts").default(0),
  dispatchedAt: timestamp("dispatched_at"),
  error: text("error"),
  createdAt: timestamp("created_at").defaultNow(),
});

// ============================================================
// Idempotency Keys
// ============================================================

export const idempotencyKeys = pgTable("idempotency_keys", {
  id: uuid("id").primaryKey().defaultRandom(),
  scope: text("scope").notNull(), // e.g., "github_pr_create", "task_run"
  key: text("key").notNull(), // client-provided idempotency key
  requestHash: text("request_hash").notNull(), // hash of the request body
  responseRef: text("response_ref"), // reference to original response
  responseStatus: integer("response_status"),
  expiry: timestamp("expiry"),
  consumedAt: timestamp("consumed_at"),
  },
  (table) => ({ idempotency_keys_scope_key_idx: uniqueIndex("idempotency_keys_scope_key_idx").on(table.scope, table.key) }),
  );

// ============================================================
// Plugin Registrations (Phase 3+)
// ============================================================

export const pluginRegistrations = pgTable("plugin_registrations", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").references(() => organizations.id, { onDelete: "cascade" }),
  pluginKey: text("plugin_key").notNull(), // unique key identifying the plugin
  version: text("version").notNull(),
  manifest: json("manifest").notNull(), // plugin declaration
  grantedCapabilities: jsonb("granted_capabilities").$type<string[]>().default([]), // JSON array
  enabled: boolean("enabled").default(true),
  installer: uuid("installer").references(() => users.id),
  installedAt: timestamp("installed_at").defaultNow(),
  lastUsedAt: timestamp("last_used_at"),
  },
  (table) => ({ plugin_registrations_orgId_pluginKey_idx: uniqueIndex("plugin_registrations_orgId_pluginKey_idx").on(table.orgId, table.pluginKey) }),
  );

// ============================================================
// Policy and Approvals (governance; enforced outside model prompts)
// ============================================================

/**
 * Versioned organization policy. Only one version per org may have
 * `active_slot = 1`; PostgreSQL treats NULL values as distinct, so superseded
 * versions all hold NULL and remain immutable audit history.
 */
export const organizationPolicies = pgTable("organization_policies", {
  id: uuid("id").primaryKey().defaultRandom(),
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  version: text("version").notNull(),
  config: jsonb("config").$type<Record<string, unknown>>().notNull(), // validated with PolicyConfigSchema
  activeSlot: integer("active_slot"), // 1 = active, NULL = superseded
  activatedBy: uuid("activated_by").references(() => users.id),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  activatedAt: timestamp("activated_at"),
  },
  (table) => ({
    organization_policies_orgId_version_idx: uniqueIndex("organization_policies_orgId_version_idx").on(table.orgId, table.version),
    organization_policies_active_idx: uniqueIndex("organization_policies_active_idx").on(table.orgId, table.activeSlot),
  }),
);

/**
 * Human approval request bound to the exact action, subject, revision, and
 * policy version. Status transitions are conditional updates so approvals
 * cannot be replayed or decided concurrently.
 */
export const approvalRequests = pgTable("approval_requests", {
  id: text("id").primaryKey(), // caller-generated stable approval ID (<= 128 chars)
  orgId: uuid("org_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  action: text("action").notNull(),
  subjectId: text("subject_id").notNull(),
  revision: text("revision").notNull(),
  policyVersion: text("policy_version").notNull(),
  status: approvalStatusEnum("status").notNull().default("pending"),
  requestedById: text("requested_by_id").notNull(),
  requestedByKind: text("requested_by_kind").notNull(),
  decidedById: text("decided_by_id"),
  decidedByKind: text("decided_by_kind"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  consumedAt: timestamp("consumed_at"),
  reason: text("reason"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => ({
    approval_requests_status_idx: index("approval_requests_status_idx").on(table.orgId, table.status),
  }),
);

// ============================================================
// End of Schema
// ============================================================

// Export all tables for use in Drizzle queries
export const schema = {
  organizations,
  users,
  organizationMembers,
  apiTokens,
  githubInstallations,
  repositories,
  // Agent and execution
  agentProviders,
  agentProviderCapabilities,
  agentInstances,
  agentCredentials,
  agentSessions,
  executionEvents,
  usageRecords,
  // Task and ownership
  tasks,
  taskScopeEntries,
  taskDependencies,
  taskAssignments,
  agentAttempts,
  fileOwnershipClaims,
  taskOverlaps,
  // GitHub and PR
  issues,
  branches,
  commits,
  commitFiles,
  commitAttributions,
  pullRequests,
  pullRequestCommits,
  pullRequestFiles,
  pullRequestTasks,
  prAssessments,
  // Review
  reviews,
  reviewRuns,
  reviewFindings,
  // CI/CD
  ciWorkflows,
  ciRuns,
  ciJobs,
  ciSteps,
  ciLogArtifacts,
  ciFailures,
  ciRetryDecisions,
  testResults,
  ciOptimizationRecommendations,
  // Conflict and integration
  mergeConflicts,
  conflictResolutions,
  integrationRuns,
  integrationRunItems,
  integrationChecks,
  // Security
  securityFindings,
  // Governance
  organizationPolicies,
  approvalRequests,
  // Audit
  auditEvents,
  // Infrastructure
  webhookDeliveries,
  outboxEvents,
  // Plugin (Phase 3+)
  pluginRegistrations,
};

// Export types for inference
export type Organization = typeof organizations.$inferSelect;
export type User = typeof users.$inferSelect;
export type ApiToken = typeof apiTokens.$inferSelect;
export type GitHubInstallation = typeof githubInstallations.$inferSelect;
export type Repository = typeof repositories.$inferSelect;
export type AgentProvider = typeof agentProviders.$inferSelect;
export type AgentProviderCapability = typeof agentProviderCapabilities.$inferSelect;
export type AgentInstance = typeof agentInstances.$inferSelect;
export type AgentCredentials = typeof agentCredentials.$inferSelect;
export type AgentSession = typeof agentSessions.$inferSelect;
export type ExecutionEvent = typeof executionEvents.$inferSelect;
export type UsageRecord = typeof usageRecords.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type TaskScopeEntry = typeof taskScopeEntries.$inferSelect;
export type TaskDependency = typeof taskDependencies.$inferSelect;
export type TaskAssignment = typeof taskAssignments.$inferSelect;
export type AgentAttempt = typeof agentAttempts.$inferSelect;
export type FileOwnershipClaim = typeof fileOwnershipClaims.$inferSelect;
export type TaskOverlap = typeof taskOverlaps.$inferSelect;
export type Issue = typeof issues.$inferSelect;
export type Branch = typeof branches.$inferSelect;
export type Commit = typeof commits.$inferSelect;
export type CommitFile = typeof commitFiles.$inferSelect;
export type CommitAttribution = typeof commitAttributions.$inferSelect;
export type PullRequest = typeof pullRequests.$inferSelect;
export type PullRequestCommit = typeof pullRequestCommits.$inferSelect;
export type PullRequestFile = typeof pullRequestFiles.$inferSelect;
export type PullRequestTask = typeof pullRequestTasks.$inferSelect;
export type PRAssessment = typeof prAssessments.$inferSelect;
export type Review = typeof reviews.$inferSelect;
export type ReviewRun = typeof reviewRuns.$inferSelect;
export type ReviewFinding = typeof reviewFindings.$inferSelect;
export type CiWorkflow = typeof ciWorkflows.$inferSelect;
export type CiRun = typeof ciRuns.$inferSelect;
export type CiJob = typeof ciJobs.$inferSelect;
export type CiStep = typeof ciSteps.$inferSelect;
export type CiLogArtifact = typeof ciLogArtifacts.$inferSelect;
export type CiFailure = typeof ciFailures.$inferSelect;
export type CiRetryDecision = typeof ciRetryDecisions.$inferSelect;
export type TestResult = typeof testResults.$inferSelect;
export type CiOptimizationRecommendation = typeof ciOptimizationRecommendations.$inferSelect;
export type MergeConflict = typeof mergeConflicts.$inferSelect;
export type ConflictResolution = typeof conflictResolutions.$inferSelect;
export type IntegrationRun = typeof integrationRuns.$inferSelect;
export type IntegrationRunItem = typeof integrationRunItems.$inferSelect;
export type IntegrationCheck = typeof integrationChecks.$inferSelect;
export type SecurityFinding = typeof securityFindings.$inferSelect;
export type OrganizationPolicy = typeof organizationPolicies.$inferSelect;
export type ApprovalRequest = typeof approvalRequests.$inferSelect;
export type AuditEvent = typeof auditEvents.$inferSelect;
export type WebhookDelivery = typeof webhookDeliveries.$inferSelect;
export type OutboxEvent = typeof outboxEvents.$inferSelect;
export type PluginRegistration = typeof pluginRegistrations.$inferSelect;

// Export enums for inference
export type AutonomyLevel = (typeof autonomyLevelEnum.enumValues)[number];
export type TaskStatus = (typeof taskStatusEnum.enumValues)[number];
export type AttemptStatus = (typeof attemptStatusEnum.enumValues)[number];
export type CiRunStatus = (typeof ciRunStatusEnum.enumValues)[number];
export type CiJobStatus = (typeof ciJobStatusEnum.enumValues)[number];
export type CiStepStatus = (typeof ciStepStatusEnum.enumValues)[number];
export type FailureCategory = (typeof failureCategoryEnum.enumValues)[number];
export type FindingSeverity = (typeof findingSeverityEnum.enumValues)[number];
export type FindingStatus = (typeof findingStatusEnum.enumValues)[number];
export type ApprovalStatus = (typeof approvalStatusEnum.enumValues)[number];
export type EventType = (typeof eventTypeEnum.enumValues)[number];

// ============================================================
// Database client (lazy; importing the schema has no side effects)
// ============================================================

export type Database = NodePgDatabase<typeof schema>;

let sharedPool: Pool | undefined;
let sharedDb: Database | undefined;

export function getPool(): Pool {
  if (!sharedPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is required to connect to PostgreSQL");
    }
    sharedPool = new Pool({ connectionString, max: 10 });
  }
  return sharedPool;
}

export function createDb(pool: Pool): Database {
  return drizzle(pool, { schema });
}

/**
 * Lazy DB client for application code. The first query fails fast if
 * DATABASE_URL is missing; importing this module alone does not require it.
 */
export const db: Database = new Proxy({} as Database, {
  get(_target, prop, receiver) {
    if (!sharedDb) sharedDb = createDb(getPool());
    return Reflect.get(sharedDb as object, prop, receiver);
  },
});
