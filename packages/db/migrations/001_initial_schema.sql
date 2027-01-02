-- MAECP Phase 1 — Initial Database Schema Migration
-- This migration creates all core tables for the MAECP control plane.
-- Run: pnpm db:migrate (once Drizzle CLI is configured)
-- 
-- Philosophy: expand/contract pattern.
-- Never destructive. Add columns/tables, backfill, switch reads/writes, remove later.

-- ============================================================
-- Enable UUID extension
-- ============================================================
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================
-- Organizations & Users
-- ============================================================

CREATE TABLE organizations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email TEXT UNIQUE NOT NULL,
  display_name TEXT,
  avatar TEXT,
  role TEXT NOT NULL DEFAULT 'member',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE organization_members (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member', -- owner, admin, member, viewer
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (org_id, user_id)
);

CREATE TABLE api_tokens (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  token_prefix TEXT NOT NULL,
  token_hash TEXT NOT NULL, -- never returned in plain text
  scopes JSONB NOT NULL DEFAULT '[]'::jsonb,
  expires_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX api_tokens_orgId_tokenPrefix_idx ON api_tokens (org_id, token_prefix);

-- ============================================================
-- GitHub Integration
-- ============================================================

CREATE TABLE github_installations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
  installation_id INTEGER NOT NULL UNIQUE,
  account_login TEXT NOT NULL,
  account_type TEXT NOT NULL, -- user or organization
  granted_permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
  granted_events JSONB NOT NULL DEFAULT '[]'::jsonb,
  suspended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE repositories (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  installation_id INTEGER NOT NULL UNIQUE,
  github_id INTEGER NOT NULL UNIQUE, -- GitHub raw repo ID
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  full_name TEXT NOT NULL, -- owner/repo
  default_branch TEXT NOT NULL,
  private BOOLEAN NOT NULL DEFAULT TRUE,
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  sync_cursor TEXT, -- for webhook backfill pagination
  sync_status TEXT NOT NULL DEFAULT 'idle', -- idle, syncing, error
  last_sync_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- Agent and Execution
-- ============================================================

CREATE TABLE agent_providers (
  provider_key TEXT PRIMARY KEY, -- claude-code, codex, opencode
  display_name TEXT NOT NULL,
  adapter_version TEXT NOT NULL,
  config_schema_version TEXT NOT NULL,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE agent_provider_capabilities (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  provider_key TEXT NOT NULL REFERENCES agent_providers(provider_key) ON DELETE CASCADE,
  capability_key TEXT NOT NULL, -- executeTask, cancelTask, etc.
  support TEXT NOT NULL, -- native, partial, unsupported, unknown
  constraints JSONB, -- JSON with constraints
  verified_at TIMESTAMPTZ,
  UNIQUE (provider_key, capability_key)
);

CREATE TABLE agent_instances (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  provider_key TEXT NOT NULL REFERENCES agent_providers(provider_key),
  name TEXT NOT NULL,
  model TEXT NOT NULL,
  config JSONB NOT NULL DEFAULT '{}'::jsonb, -- non-secret configuration
  status TEXT NOT NULL DEFAULT 'configured', -- configured, healthy, degraded, disabled
  max_concurrency INTEGER NOT NULL DEFAULT 1,
  last_health_result TEXT,
  last_health_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE agent_credentials (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  agent_instance_id UUID NOT NULL REFERENCES agent_instances(id) ON DELETE CASCADE,
  key_id TEXT NOT NULL, -- for key rotation
  encrypted_payload TEXT NOT NULL, -- never return in plaintext
  nonce TEXT NOT NULL, -- for AES-GCM
  auth_tag TEXT NOT NULL, -- for AES-GCM
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE agent_sessions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  agent_instance_id UUID NOT NULL REFERENCES agent_instances(id) ON DELETE CASCADE,
  task_attempt_id UUID UNIQUE, -- one session per attempt
  provider_external_session_ref TEXT, -- opaque to core
  status TEXT NOT NULL DEFAULT 'active', -- active, expired, terminated
  worktree_ref TEXT, -- path relative to MAECP_WORKTREE_ROOT
  environment_summary TEXT,
  last_heartbeat_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  error_code TEXT,
  error_message TEXT, -- redacted
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE execution_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  session_id UUID NOT NULL REFERENCES agent_sessions(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL, -- monotonic per session
  type TEXT NOT NULL, -- e.g., task.attempt.completed
  payload JSONB NOT NULL DEFAULT '{}'::jsonb, -- redacted, schema-validated
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Unique constraint on (session_id, seq) enforced via partial unique index
CREATE UNIQUE INDEX idx_execution_events_session_seq ON execution_events (session_id, seq);

-- ============================================================
-- Tasks and Ownership
-- ============================================================

CREATE TABLE tasks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  repository_id UUID REFERENCES repositories(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  acceptance_criteria JSONB NOT NULL DEFAULT '[]'::jsonb, -- array of strings
  source_type TEXT, -- github_issue, manual, import
  source_ref TEXT, -- GitHub issue number or other source
  status TEXT NOT NULL DEFAULT 'draft', -- draft, ready, in_progress, in_review, done, blocked, cancelled, failed
  priority INTEGER NOT NULL DEFAULT 0,
  risk TEXT NOT NULL DEFAULT 'low', -- low, medium, high
  declared_scope JSONB NOT NULL DEFAULT '[]'::jsonb, -- array of path patterns/components
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  version INTEGER NOT NULL DEFAULT 1 -- optimistic concurrency
);

CREATE TABLE task_scope_entries (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  path_pattern TEXT, -- glob pattern or file path
  component TEXT, -- named component
  source TEXT NOT NULL DEFAULT 'declared', -- declared, predicted, approved
  mode TEXT NOT NULL DEFAULT 'shared_read', -- exclusive, shared_read
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE task_dependencies (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  depends_on_task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'logical', -- logical, technical, semantic
  UNIQUE (task_id, depends_on_task_id)
);

-- Self-dependency check: DO NOT allow a task to depend on itself.
-- Enforced in application logic.

CREATE TABLE task_assignments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  agent_instance_id UUID REFERENCES agent_instances(id) ON DELETE SET NULL,
  role TEXT NOT NULL DEFAULT 'primary', -- primary, reviewer, integrator
  status TEXT NOT NULL DEFAULT 'assigned', -- assigned, in_progress, completed, cancelled
  assigned_by UUID REFERENCES users(id),
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  UNIQUE (task_id, role) -- one active primary per task by default
);

CREATE TABLE agent_attempts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  agent_instance_id UUID NOT NULL REFERENCES agent_instances(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued', -- queued, preparing, running, validating, publishing, completed, failed, cancelled, timed_out, interrupted
  base_sha TEXT NOT NULL, -- recorded SHA when attempt started
  branch_name TEXT NOT NULL, -- platform-owned branch
  head_sha TEXT, -- final head SHA after agent exited
  worktree_ref TEXT, -- path relative to MAECP_WORKTREE_ROOT
  error_code TEXT,
  error_message TEXT, -- redacted
  retry_of UUID REFERENCES agent_attempts(id),
  timestamps JSONB NOT NULL DEFAULT '{"created_at": "", "started_at": "", "ended_at": ""}'::jsonb,
  UNIQUE (task_id, attempt_number) -- at most one non-terminal attempt per task by default
);

CREATE UNIQUE INDEX idx_agent_attempts_task_attempt ON agent_attempts (task_id, attempt_number);

CREATE TABLE usage_records (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
  attempt_id UUID REFERENCES agent_attempts(id) ON DELETE SET NULL,
  session_id UUID REFERENCES agent_sessions(id) ON DELETE SET NULL,
  provider TEXT NOT NULL, -- claude-code, codex, opencode
  model TEXT NOT NULL,
  input_tokens INTEGER, -- nullable
  output_tokens INTEGER, -- nullable
  cached_tokens INTEGER, -- nullable
  cost_amount NUMERIC, -- nullable; null means unknown
  cost_source TEXT NOT NULL DEFAULT 'unknown', -- provider_reported, configured_rate, unknown
  evidence_ref TEXT, -- reference to stored evidence
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- File Ownership Claims
-- ============================================================

CREATE TABLE file_ownership_claims (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID NOT NULL,
  repository_id UUID REFERENCES repositories(id) ON DELETE CASCADE,
  path_pattern TEXT NOT NULL, -- glob pattern and/or component
  task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
  attempt_id UUID REFERENCES agent_attempts(id) ON DELETE SET NULL,
  mode TEXT NOT NULL DEFAULT 'exclusive', -- exclusive, shared_read
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  released_at TIMESTAMPTZ,
  release_reason TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

-- ============================================================
-- Task Overlaps
-- ============================================================

CREATE TABLE task_overlaps (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  task_a_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  task_b_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'scope', -- scope, resource, temporal
  severity TEXT NOT NULL DEFAULT 'medium', -- low, medium, high
  evidence JSONB, -- JSON with conflict details
  status TEXT NOT NULL DEFAULT 'detected', -- detected, resolved, dismissed
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  -- Canonical ordering to prevent duplicate rows
  CONSTRAINT chk_overlap_order CHECK (task_a_id <= task_b_id)
);

-- ============================================================
-- GitHub and PR
-- ============================================================

CREATE TABLE issues (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  github_id INTEGER NOT NULL UNIQUE, -- GitHub issue number
  title TEXT NOT NULL,
  body TEXT,
  state TEXT NOT NULL DEFAULT 'open', -- open, closed, merged
  author_login TEXT,
  labels JSONB NOT NULL DEFAULT '[]'::jsonb, -- array of strings
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE branches (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  head_sha TEXT NOT NULL,
  base_branch TEXT,
  protected BOOLEAN NOT NULL DEFAULT FALSE,
  owner_task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
  owner_attempt_id UUID REFERENCES agent_attempts(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active', -- active, stale, closed
  last_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE commits (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  sha TEXT NOT NULL UNIQUE,
  author_name TEXT,
  author_email TEXT,
  commit_message TEXT,
  committed_at TIMESTAMPTZ NOT NULL,
  authored_at TIMESTAMPTZ,
  task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
  attempt_id UUID REFERENCES agent_attempts(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'platform_record', -- platform_record, trailer_signal
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE commit_files (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  commit_id UUID NOT NULL REFERENCES commits(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  status TEXT, -- added, modified, deleted, renamed
  additions INTEGER NOT NULL DEFAULT 0,
  deletions INTEGER NOT NULL DEFAULT 0,
  patch_key TEXT, -- reference to stored patch/artifact in object storage
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- Pull Requests
-- ============================================================

CREATE TABLE pull_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  github_id INTEGER NOT NULL UNIQUE, -- GitHub PR number
  title TEXT NOT NULL,
  body TEXT,
  state TEXT NOT NULL DEFAULT 'open', -- open, closed, merged, draft
  draft BOOLEAN NOT NULL DEFAULT FALSE,
  author_login TEXT,
  author_agent_instance_id UUID REFERENCES agent_instances(id) ON DELETE SET NULL,
  head_branch TEXT NOT NULL,
  head_sha TEXT NOT NULL,
  base_branch TEXT NOT NULL,
  base_sha TEXT NOT NULL,
  mergeability TEXT NOT NULL DEFAULT 'unknown', -- clean, conflict, unknown
  merge_state TEXT NOT NULL DEFAULT 'checked', -- clean, checked, blocked, ready, locked
  mergeability_checked_at TIMESTAMPTZ,
  reviews_required INTEGER NOT NULL DEFAULT 1,
  reviews_requested JSONB NOT NULL DEFAULT '[]'::jsonb, -- array of logins
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  merged_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ
);

CREATE TABLE commit_attributions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  commit_id UUID NOT NULL REFERENCES commits(id) ON DELETE CASCADE,
  task_id UUID REFERENCES tasks(id) ON DELETE SET NULL,
  attempt_id UUID REFERENCES agent_attempts(id) ON DELETE SET NULL,
  pr_id UUID REFERENCES pull_requests(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'platform_record' -- platform_record, trailer_signal
);

CREATE TABLE pull_request_commits (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  pr_id UUID NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
  commit_sha TEXT NOT NULL,
  UNIQUE (pr_id, commit_sha)
);

CREATE TABLE pull_request_files (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  pr_id UUID NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  status TEXT, -- added, modified, deleted, renamed
  additions INTEGER NOT NULL DEFAULT 0,
  deletions INTEGER NOT NULL DEFAULT 0,
  previous_path TEXT, -- for renames
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE pull_request_tasks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  pr_id UUID NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
  task_id UUID NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  attempt_id UUID REFERENCES agent_attempts(id) ON DELETE SET NULL,
  link_source TEXT NOT NULL DEFAULT 'pr_creation', -- pr_creation, reanalyze
  UNIQUE (pr_id, task_id)
);

-- ============================================================
-- Reviews
-- ============================================================

CREATE TABLE pr_assessments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  pr_id UUID NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
  head_sha TEXT NOT NULL,
  analyzer_version TEXT NOT NULL,
  health_score NUMERIC, -- 0-100, nullable
  breakdown JSON,
  risk_level TEXT DEFAULT 'low',
  summary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX pr_assessments_prId_headSha_analyzerVersion_idx
  ON pr_assessments (pr_id, head_sha, analyzer_version);

CREATE TABLE reviews (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  pr_id UUID NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'github', -- github, internal, model
  github_id INTEGER, -- GitHub review ID
  author_login TEXT,
  state TEXT NOT NULL DEFAULT 'pending', -- pending, approved, changes_requested, comment
  body TEXT,
  submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE review_runs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  pr_id UUID NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
  head_sha TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'full', -- full, focused, minimal
  model_config_id TEXT, -- identifier for model configuration used
  status TEXT NOT NULL DEFAULT 'pending', -- pending, running, completed, failed
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  error TEXT,
  UNIQUE (pr_id, head_sha, scope)
);

CREATE TABLE review_findings (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  review_run_id UUID NOT NULL REFERENCES review_runs(id) ON DELETE CASCADE,
  pr_id UUID NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
  head_sha TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'full',
  severity TEXT NOT NULL, -- critical, high, medium, low, informational
  file_path TEXT, -- may be null for architecture-level findings
  line_start INTEGER, -- may be null
  line_end INTEGER, -- may be null
  explanation TEXT NOT NULL,
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb, -- code excerpt + line numbers, redacted
  recommendation TEXT,
  confidence NUMERIC, -- 0-1, nullable
  fingerprint TEXT NOT NULL, -- for dedupe
  status TEXT NOT NULL DEFAULT 'pending', -- pending, published, suppressed, resolved
  published_comment_id INTEGER, -- GitHub comment ID if published
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (pr_id, head_sha, scope, fingerprint) -- dedupe
);

-- ============================================================
-- CI/CD
-- ============================================================

CREATE TABLE ci_workflows (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  provider TEXT NOT NULL, -- github-actions, gitlab-ci, circleci, etc.
  external_id TEXT NOT NULL, -- provider's workflow ID
  path TEXT NOT NULL, -- path in repo
  name TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'active', -- active, archived
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ci_runs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  workflow_id UUID NOT NULL REFERENCES ci_workflows(id) ON DELETE CASCADE,
  provider_run_id TEXT NOT NULL UNIQUE, -- GitHub run ID, etc.
  event TEXT NOT NULL DEFAULT 'push', -- push, pull_request, workflow_dispatch, etc.
  status TEXT NOT NULL DEFAULT 'queued', -- queued, running, success, failure, cancelled
  conclusion TEXT, -- success, failure, cancelled, nullable
  head_sha TEXT NOT NULL,
  branch TEXT NOT NULL,
  pull_request_id UUID REFERENCES pull_requests(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  duration_ms INTEGER,
  queue_ms INTEGER,
  url TEXT, -- provider's URL to the run
  raw_metadata JSONB, -- provider-specific metadata
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ci_jobs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  run_id UUID NOT NULL REFERENCES ci_runs(id) ON DELETE CASCADE,
  provider_job_id TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued', -- queued, running, success, failure, cancelled
  conclusion TEXT, -- success, failure, cancelled, nullable
  timings JSONB, -- JSON with start/end durations
  runner_name TEXT,
  runner_labels JSONB, -- JSON array
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ci_steps (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  job_id UUID NOT NULL REFERENCES ci_jobs(id) ON DELETE CASCADE,
  step_number INTEGER NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued', -- queued, running, success, failure, cancelled
  conclusion TEXT, -- success, failure, nullable
  timings JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ci_log_artifacts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  run_id UUID REFERENCES ci_runs(id) ON DELETE CASCADE,
  job_id UUID REFERENCES ci_jobs(id) ON DELETE CASCADE,
  step_id UUID REFERENCES ci_steps(id) ON DELETE CASCADE,
  object_key TEXT NOT NULL, -- reference in object storage
  size INTEGER, -- bytes
  sha256 TEXT, -- checksum
  redacted BOOLEAN NOT NULL DEFAULT FALSE,
  truncated BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ci_failures (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  run_id UUID REFERENCES ci_runs(id) ON DELETE CASCADE,
  job_id UUID REFERENCES ci_jobs(id) ON DELETE CASCADE,
  step_id UUID REFERENCES ci_steps(id) ON DELETE CASCADE,
  category TEXT NOT NULL, -- code, dependency, configuration, infrastructure, flaky_test, external_service, unknown
  confidence NUMERIC, -- 0-1
  summary TEXT NOT NULL,
  root_cause TEXT, -- nullable
  recommended_action TEXT NOT NULL,
  evidence_sha256 TEXT, -- checksum of stored evidence
  signature_hash TEXT, -- for dedupe
  status TEXT NOT NULL DEFAULT 'open', -- open, triaged, repair_proposed, repair_validated, repair_rejected, resolved, dismissed
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ci_retry_decisions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  failure_id UUID NOT NULL REFERENCES ci_failures(id) ON DELETE CASCADE,
  decision TEXT NOT NULL, -- approve, reject, defer
  reason TEXT NOT NULL,
  actor TEXT NOT NULL, -- user or system
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE test_results (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  run_id UUID REFERENCES ci_runs(id) ON DELETE CASCADE,
  job_id UUID REFERENCES ci_jobs(id) ON DELETE CASCADE,
  suite TEXT, -- nullable
  test_name TEXT NOT NULL,
  status TEXT NOT NULL, -- success, failure, skipped
  duration_ms INTEGER,
  failure_message TEXT, -- redacted
  failure_fingerprint TEXT, -- for flaky detection
  environment_fingerprint TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ci_optimization_recommendations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  workflow_id UUID REFERENCES ci_workflows(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, -- parallelism, caching, trigger, matrix, etc.
  target TEXT NOT NULL, -- what is being optimized
  bottleneck TEXT NOT NULL, -- identified bottleneck
  proposal TEXT NOT NULL, -- proposed change
  status TEXT NOT NULL DEFAULT 'proposed', -- proposed, validated, rejected
  baseline_evidence JSONB, -- JSON with before metrics
  measured_before JSONB, -- JSON with baseline metrics
  measured_after JSONB, -- JSON with after metrics; nullable until validated
  validated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- Conflicts and Integration
-- ============================================================

CREATE TABLE integration_runs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  base_sha TEXT NOT NULL,
  combination_hash TEXT NOT NULL, -- base SHA + ordered set of head SHAs + algorithm version
  status TEXT NOT NULL DEFAULT 'queued', -- queued, preparing, merging, validating, passed, failed, needs_human, cancelled, stale
  workspace_ref TEXT, -- path to isolated integration workspace
  summary TEXT,
  requested_by UUID REFERENCES users(id),
  start_at TIMESTAMPTZ,
  completion_at TIMESTAMPTZ,
  correlation_id TEXT,
  UNIQUE (repository_id, combination_hash) -- moving any input invalidates the run
);

CREATE TABLE merge_conflicts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  pr_id UUID REFERENCES pull_requests(id) ON DELETE SET NULL,
  integration_run_id UUID REFERENCES integration_runs(id) ON DELETE SET NULL,
  type TEXT NOT NULL, -- modify/delete, add/add, same_file, same_function, dependency, migration, api, architecture
  severity TEXT NOT NULL DEFAULT 'medium', -- low, medium, high, critical
  files JSONB NOT NULL DEFAULT '[]'::jsonb, -- JSON array of affected file paths
  base_sha TEXT NOT NULL,
  ours_sha TEXT NOT NULL,
  their_sha TEXT NOT NULL,
  evidence JSONB, -- git output excerpts, redacted
  status TEXT NOT NULL DEFAULT 'detected', -- detected, analyzing, resolution_proposed, validated, resolved
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  resolution_explanation TEXT
);

CREATE TABLE conflict_resolutions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  conflict_id UUID NOT NULL REFERENCES merge_conflicts(id) ON DELETE CASCADE,
  candidate_number INTEGER NOT NULL, -- 1, 2, 3...
  strategy TEXT NOT NULL, -- ours, theirs, hybrid, manual
  explanation TEXT NOT NULL,
  patch_object_key TEXT, -- reference to stored patch in object storage
  validation_status TEXT NOT NULL DEFAULT 'pending', -- pending, targeted_tests, regression_tests, approved
  validation_evidence JSONB, -- JSON with test results
  selection TEXT, -- which candidate was selected
  selected_at TIMESTAMPTZ,
  pushed_at TIMESTAMPTZ,
  model_metadata JSONB -- non-secret model info used to generate
);

CREATE TABLE integration_run_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  run_id UUID NOT NULL REFERENCES integration_runs(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, -- order in combination
  pr_task_id UUID REFERENCES pull_request_tasks(id) ON DELETE SET NULL, -- or task/attempt
  head_sha TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending, merged, failed
  merge_sha TEXT, -- SHA after merge, nullable
  failure_summary TEXT,
  UNIQUE (run_id, position)
);

CREATE TABLE integration_checks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  run_id UUID NOT NULL REFERENCES integration_runs(id) ON DELETE CASCADE,
  name TEXT NOT NULL, -- test suite name, command, etc.
  command TEXT, -- shell command if applicable
  status TEXT NOT NULL DEFAULT 'pending', -- pending, running, passed, failed, timed_out
  exit_code INTEGER,
  evidence_object_key TEXT, -- reference to stored log/artifact
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- Security
-- ============================================================

CREATE TABLE security_findings (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  repository_id UUID REFERENCES repositories(id) ON DELETE SET NULL,
  pr_id UUID REFERENCES pull_requests(id) ON DELETE SET NULL,
  source TEXT NOT NULL, -- rule_id, scan, model, etc.
  rule_id TEXT NOT NULL, -- identifier of the security rule/scanner
  severity TEXT NOT NULL, -- critical, high, medium, low
  title TEXT NOT NULL,
  description TEXT,
  file_path TEXT,
  line_start INTEGER,
  line_end INTEGER,
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb, -- redacted
  fingerprint TEXT NOT NULL, -- for dedupe
  status TEXT NOT NULL DEFAULT 'open', -- open, investigated, resolved, false_positive
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  UNIQUE (rule_id, fingerprint) -- dedupe across runs
);

-- ============================================================
-- Audit
-- ============================================================

CREATE TABLE audit_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID NOT NULL,
  actor_type TEXT NOT NULL, -- user, agent, system, github
  actor_id TEXT NOT NULL, -- user ID, agent instance ID, GitHub ID
  action TEXT NOT NULL, -- The action performed
  subject_type TEXT NOT NULL, -- task, attempt, pr, commit, policy, approval
  subject_id TEXT NOT NULL, -- identifier of the subject
  correlation_id TEXT, -- link to originating request/job
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb, -- redacted JSON with safe keys
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- Webhook and Infrastructure
-- ============================================================

CREATE TABLE webhook_deliveries (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  repository_id UUID REFERENCES repositories(id) ON DELETE SET NULL,
  delivery_id TEXT NOT NULL UNIQUE, -- GitHub X-GitHub-Delivery; uniqueness enforces dedupe
  event TEXT NOT NULL,
  action TEXT,
  payload_hash TEXT NOT NULL, -- SHA-256 of exact raw body
  status TEXT NOT NULL DEFAULT 'processing', -- processing, processed, ignored, failed
  ignore_reason TEXT,
  error JSONB, -- { code, message } when failed
  attempts INTEGER NOT NULL DEFAULT 1,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

CREATE TABLE outbox_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  aggregate_ref TEXT NOT NULL, -- e.g., "tasks/1", "pull_requests/1"
  event_type TEXT NOT NULL, -- e.g., "task.attempt.completed.v1"
  payload JSONB NOT NULL DEFAULT '{}'::jsonb, -- validated, redacted
  available_at TIMESTAMPTZ, -- when this event becomes available
  attempts INTEGER NOT NULL DEFAULT 0,
  dispatched_at TIMESTAMPTZ,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE idempotency_keys (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  scope TEXT NOT NULL, -- e.g., "github_pr_create", "task_run"
  key TEXT NOT NULL, -- client-provided idempotency key
  request_hash TEXT NOT NULL, -- hash of the request body
  response_ref TEXT, -- reference to original response
  response_status INTEGER,
  expiry TIMESTAMPTZ,
  consumed_at TIMESTAMPTZ,
  UNIQUE (scope, key)
);

-- ============================================================
-- Plugin System (Phase 3+)
-- ============================================================

CREATE TABLE plugin_registrations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
  plugin_key TEXT NOT NULL, -- unique key identifying the plugin
  version TEXT NOT NULL,
  manifest JSONB NOT NULL, -- plugin declaration
  granted_capabilities JSONB NOT NULL DEFAULT '[]'::jsonb, -- JSON array
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  installer UUID REFERENCES users(id),
  installed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ
);

-- ============================================================
-- Indexes for Performance
-- ============================================================

-- Tenant isolation indexes (critical for multi-org safety)
CREATE INDEX idx_tasks_org_id ON tasks (org_id);
CREATE INDEX idx_repositories_org_id ON repositories (org_id);
CREATE INDEX idx_agent_instances_org_id ON agent_instances (org_id);
CREATE INDEX idx_usage_records_org_id ON usage_records (org_id);
CREATE INDEX idx_tasks_repository_id ON tasks (repository_id);
CREATE INDEX idx_commits_task_id ON commits (task_id);
CREATE INDEX idx_commits_attempt_id ON commits (attempt_id);
CREATE INDEX idx_pull_requests_repo_id ON pull_requests (repository_id);
CREATE INDEX idx_pull_requests_github_id ON pull_requests (github_id);
CREATE INDEX idx_review_findings_pr_id ON review_findings (pr_id);
CREATE INDEX idx_security_findings_repo_id ON security_findings (repository_id);
CREATE INDEX idx_audit_events_org_id ON audit_events (org_id);
CREATE INDEX idx_audit_events_actor_id ON audit_events (actor_id);
CREATE INDEX idx_audit_events_occurred_at ON audit_events (occurred_at);

-- Frequently queried indexes
CREATE INDEX idx_ci_runs_repo_id ON ci_runs (repository_id);
CREATE INDEX idx_ci_runs_head_sha ON ci_runs (head_sha);
CREATE INDEX idx_ci_failures_run_id ON ci_failures (run_id);
CREATE INDEX idx_ci_failures_category ON ci_failures (category);
CREATE INDEX idx_merge_conflicts_repo_id ON merge_conflicts (repository_id);
CREATE INDEX idx_merge_conflicts_status ON merge_conflicts (status);
CREATE INDEX idx_integration_runs_repo_id ON integration_runs (repository_id);
CREATE INDEX idx_integration_runs_status ON integration_runs (status);

-- Full-text / search support (optional)
CREATE INDEX idx_tasks_title ON tasks USING gin (to_tsvector('english', title));
CREATE INDEX idx_commits_message ON commits USING gin (to_tsvector('english', commit_message));

-- JSONB containment for scope lookups
CREATE INDEX idx_task_scope_entries_task_id ON task_scope_entries (task_id);
CREATE INDEX idx_task_dependencies_task_id ON task_dependencies (task_id);
CREATE INDEX idx_task_dependencies_dep_id ON task_dependencies (depends_on_task_id);
CREATE INDEX idx_file_ownership_claims_active ON file_ownership_claims (active) WHERE active = TRUE;

-- ============================================================
-- View: Repository Health Summary
-- ============================================================

-- (Created as needed; not a permanent view in base schema to avoid bloat)

-- ============================================================
-- Phase 1 Deliverables Note
-- ============================================================
-- This migration creates the foundational schema for Phase 1.
-- Subsequent migrations add tables/columns via expand/contract pattern.
-- Never run destructive migrations in production without a rollback plan.
-- Always test on a copy of the production database first.
