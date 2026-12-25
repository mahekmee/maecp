# Phase 0 MVP Vertical Slices (Implementation Tickets)

Each slice must be independently demonstrable. These become implementation tickets after Phase 0 review. A vertical slice end-to-end means: setup → configure → run → observe → audit, with real (not mocked) state where possible.

## Slice 1: Foundation — Self-Host Bootstrap and GitHub Connect

**Goal:** A fresh checkout runs the dashboard; an admin can create an organization, install the GitHub App on selected repositories, and see real branches, commits, issues, PRs, and CI runs. Audit entries are created for write actions.

**Acceptance criteria:**
1. `pnpm compose:up` starts web, API, worker, PostgreSQL in Docker Compose; no errors.
2. First-run sign-in via GitHub OAuth (or local bootstrap admin) lands on a dashboard with no seeded data — only empty/stale states are shown.
3. Admin creates an organization; the GitHub App OAuth flow completes; the installation is recorded in the DB.
4. Admin selects one or more repositories for sync; a manual sync triggers and real GitHub data (branches, PRs, CI runs, reviews) appears in the dashboard.
5. A platform-created write action (e.g., opening a test PR, creating a task) produces an audit event with actor, action, subject, revision, and correlation ID.
6. Duplicate webhook delivery is idempotent — a second delivery of the same event does not create a duplicate state change.

**Evidence to collect:**
- `compose up` logs showing all services healthy.
- Dashboard screenshots (redacted) showing empty states and then real GitHub data after sync.
- Audit event record (DB row) for the test write action, with all required fields.
- Webhook delivery record showing dedup.

**Dependencies:** ADR-001, ADR-009, ADR-016, `packages/config`, `packages/auth`, PostgreSQL, GitHub App basic flow.

---

## Slice 2: Agent — Register Claude Code / Codex / OpenCode and Run a Task

**Goal:** An admin can register one coding-agent instance (Claude Code, Codex, or OpenCode) with its model and capability card; the platform health-checks the instance; a task is created and assigned; the agent runs in an isolated worktree; the platform creates a branch/PR with correct task-to-agent traceability.

**Acceptance criteria:**
1. Admin registers an agent instance via API or UI; the capability card displays supported/unsupported capabilities with explicit labels (no hidden assumptions).
2. Health check runs and reports `healthy`, `degraded`, or `unavailable` with a timestamp.
3. A task is created with acceptance criteria, declared scope (paths/globs), and source link.
4. Scheduler selects the registered agent; execution job is enqueued.
5. Worker acquires lease, prepares isolated worktree at recorded base SHA, starts agent subprocess in runner mode (local or container per policy).
6. Agent completes (or is cancelled/times out); platform captures worktree state, commits, and head SHA.
7. Platform creates a branch and opens a PR via short-lived repository-scoped token; the PR has traceability labels (task ID, attempt ID, agent instance) in the description and a trailer if the provider supports it.
8. PR analysis runs; independent review with structured findings appears; direct conflict/overlap detection flags any scope deviation.

**Evidence to collect:**
- Agent instance record in DB with provider_key, model, capability card snapshot.
- Health check result timestamp and status.
- Execution job lease and heartbeat events.
- Worktree path and branch name.
- PR number, description with traceability labels, and head/base SHAs.
- Audit event for PR creation.
- Review findings (even if some are suppressed/low confidence).

**Dependencies:** ADR-002, ADR-003, ADR-015 (capability matrix), `packages/agents-core`, adapter package (claude-code/codex/opencode), `packages/runner`, `packages/git`, `packages/db`.

---

## Slice 3: Coordination — Overlapping Task Detection and Ownership

**Goal:** Two tasks with overlapping declared scope cannot write concurrently; non-overlapping tasks run concurrently with separate worktrees; scope violations are flagged before PR creation.

**Acceptance criteria:**
1. Task A is created with scope `src/components/**` and an exclusive ownership claim.
2. Task B is created with overlapping scope `src/components/Header.tsx` and the same or different agent; the scheduler blocks/schedules with an explicit coordination decision.
3. If Task B's scope does NOT overlap Task A's, both tasks run concurrently in separate worktrees; both platform-created PRs exist simultaneously.
4. If an agent attempts to push changes outside its declared/approved scope, the platform flags the deviation and blocks automatic publishing unless a policy explicitly requires approval (which is recorded and revision-bound).
5. Ownership claims are released after reconciliation; an orphaned agent process cannot be assumed stopped just because its claim expired.

**Evidence to collect:**
- Two task records with scope entries in `task_scope_entries`.
- Scheduler decision: blocked, wait, or coordination-required (with recorded rationale).
- Two active worktrees if concurrent; or one worktree and a blocking UI message if overlapping.
- PR descriptions showing scope adherence or deviation flags.
- Audit events for claim acquisition, release, and any scope-violation flags.

**Dependencies:** ADR-003, `packages/tasks`, `packages/ownership`, `packages/scheduler`.

---

## Slice 4: Conflict — Direct Merge Conflict Detection

**Goal:** Direct Git conflicts (modify/delete, add/add, same-file) are detected from both GitHub mergeability and an isolated merge check; evidence and affected files are surfaced; conflict categorization includes severity and recommended sequencing.

**Acceptance criteria:**
1. Two PRs exist that touch overlapping files in the same repository.
2. The platform detects a direct merge conflict using Git mergeability against the recorded base SHA.
3. The conflict page shows: type (modify/delete / add-add / same-file), affected files, base SHA, our SHA, their SHA, severity, and evidence (git output excerpt).
4. Conflict categorization includes: `direct`, `same-file`, `same-function`, `modify-delete`, `add-add`, with recommended sequencing.
5. Preventive check before PR creation: scheduler checks active ownership claims and warns if overlap is detected; the agent is informed of the potential conflict.

**Evidence to collect:**
- Git mergeability check result (clean vs conflict).
- Conflict record in DB with type, files, SHAs, severity.
- Dashboard conflict page rendering (conflict type, affected files, recommended sequencing).
- Scheduler overlap warning when a new task's scope overlaps an active claim.

**Dependencies:** ADR-003, `packages/conflicts`, `packages/git`, `packages/db`.

---

## Slice 5: CI — Failure Ingestion and Diagnosis

**Goal:** A failed GitHub Actions workflow appears in the dashboard with the failed job and step; redacted log evidence is collected; failure is classified with category, confidence, summary, and recommended next action; deterministic failures are not automatically retried in a loop.

**Acceptance criteria:**
1. A GitHub Actions workflow run is ingested via webhook or manual sync; the dashboard shows the workflow, jobs, and steps.
2. A job step fails; the platform collects bounded, redacted log excerpts and metadata.
3. Failure classification runs and returns a category (code / dependency / configuration / infrastructure / flaky_test / external_service / unknown) with confidence and a summary.
4. The recommended next action is displayed (e.g., "Review TypeScript errors", "Re-run after dependency install", "Investigate test timing", "Check external service availability").
5. A deterministic failure (e.g., compile error, missing module) is marked non-retryable by policy; the UI shows the diagnosis once and does not loop a retry.
6. A flaky test failure is classified as `flaky_test` with appropriate confidence; the platform does not silently treat it as reliable.

**Evidence to collect:**
- CI run record in DB with workflow, job, step, status, conclusion, duration.
- Redacted log artifact (object storage key, SHA-256, truncated flag).
- Failure diagnosis record: category, confidence, summary, recommended action, evidence reference.
- Dashboard rendering of the failure with category and action.
- No automatic deterministic retry loop in UI or API after the initial diagnosis.

**Dependencies:** ADR-005, ADR-007, `packages/ci`, `packages/github`, `packages/db`, evaluation fixtures from `docs/phase0/evaluation-datasets.md`.

---

## Slice 6: Review — Independent Code Review with Structured Findings

**Goal:** An open PR triggers an independent review (model-assisted or deterministic) producing structured findings with severity, file/line refs, explanation, evidence, recommended solution, and confidence; findings are deduplicated; low-confidence or invalid findings are suppressed; the platform never approves or merges a PR solely on review output.

**Acceptance criteria:**
1. An open PR is selected; an independent review run is enqueued with the PR's head SHA, base SHA, and a scoped repository context.
2. The review produces candidate findings, each with: severity, file/line reference, explanation, evidence (code excerpt + line numbers), recommended solution, confidence (0–1), and fingerprint.
3. Findings are validated against the recorded revision; nonexistent file/line references are rejected or downgraded.
4. Duplicate findings (same file/line/issue) are deduplicated; only one instance is published.
5. Low-confidence findings (confidence < 0.6) or those with insufficient evidence are suppressed; not shown as published.
6. The platform never approves or merges the PR solely because the review says it is safe; required GitHub checks and human approvals remain authoritative.

**Evidence to collect:**
- Review run record in DB with head SHA, base SHA, model config ID, status.
- Published findings with all required fields.
- Deduplication count (how many were suppressed as repeats).
- Suppressed/low-confidence findings count.
- Dashboard rendering showing findings with severity tags and file/line references.
- Explicit statement in PR page that review is advisory; merge requires human approval and GitHub checks.

**Dependencies:** ADR-006, ADR-007, `packages/review`, `packages/findings`, `packages/db`, benchmark from `docs/phase0/review-findings-dataset.md`.

---

## Slice 7: Policy — Autonomy Levels and Approvals

**Goal:** Autonomy levels (0–2 for MVP) are configurable per organization/repository/agent/task; sensitive actions require explicit human approval bound to actor, action, revision/SHA, and expiry; the guarded executor rechecks approval and revision immediately before execution.

**Acceptance criteria:**
1. An administrator configures autonomy levels: org-level default, repository override, agent-level setting, task-level override.
2. Level 0 (Observe): agent monitors and reports; no repository changes attempted.
3. Level 1 (Recommend): agent analyzes and proposes changes without modifying repositories; proposals appear as dashboard findings/PR assessments.
4. Level 2 (Assisted execution): agent prepares branches, changes, and PRs; humans approve sensitive actions before execution.
5. A sensitive action (e.g., platform push, PR creation) is requested; the guarded executor checks policy, approvals, and revision immediately before executing; if revision changed or approval expired, the request is blocked with a clear message.
6. An approval for one revision is not valid for a different revision; re-evaluation is enforced.

**Evidence to collect:**
- Org/repo/task autonomy level configuration in UI and DB.
- Approval request and grant flow (actor, action, subject, revision, policy version, expiry).
- Guarded executor recheck: attempt a sensitive action after revision change or expiry; verify blocked and audit event recorded.
- Dashboard showing autonomy level and approval requirements for each action.

**Dependencies:** ADR-006, `packages/policy`, `packages/approvals`, `packages/db`.

---

## Slice 8: Governance — Audit Timeline

**Goal:** Every platform write action produces an audit event; the audit timeline shows actor, action, subject, revision, correlation ID, and timestamp; filters by org, repository, agent, task, or action type are available; export is available.

**Acceptance criteria:**
1. A platform write action (task creation, agent attempt start, PR creation, approval grant, policy change) is performed.
2. An audit event record is created with: actor type/id, action, subject type/id, repository/task/attempt/PR refs, correlation ID, metadata (redacted), and timestamp.
3. The audit timeline page lists events with filters by org, repository, agent, task, action type.
4. Correlation IDs are propagated across API calls, jobs, outbox, runner, and agent execution events; a single user journey traces through all related events.
5. Export functionality produces a machine-readable audit log (JSON lines) for the selected date range or event types.

**Evidence to collect:**
- Audit event DB record for a sample write action with all required fields.
- Audit timeline page rendering with filters.
- Correlation ID trace across a multi-step journey (e.g., task creation → agent attempt → PR creation).
- Export output as JSON lines.

**Dependencies:** ADR-005, `packages/audit`, `packages/db`, SSE stream for activity feed.

---

## Slice 9: Cost — Usage and Cost Recording

**Goal:** Model/provider, task type, duration, outcome, retries, failures, human interventions, and usage/cost are recorded only where the provider exposes them; every cost record has an explicit source label (`provider_reported`, `configured_rate`, or `unknown`); unknown values are shown as unknown, never fabricated.

**Acceptance criteria:**
1. A task attempt completes (or fails/cancels); the adapter reports usage/cost data where the provider exposes it.
2. A usage/cost record is created with: provider/model, task/attempt ref, input/output/cached token counts (nullable), `cost_amount` numeric (nullable), `cost_source` (`provider_reported`, `configured_rate`, `unknown`), evidence reference, and recorded-at timestamp.
3. If the provider does not expose token counts or cost, `cost_source = unknown` and `cost_amount = null`; the UI shows "unknown" and does not fabricate a number.
4. If the provider exposes cost via a configured rate (estimate), `cost_source = configured_rate` and the record is clearly labeled as an estimate.
5. Basic per-agent, per-task, and per-repository cost summaries are available in the dashboard.
6. PR acceptance and CI repair outcomes are linked to cost records once those flows exist.

**Evidence to collect:**
- Usage/cost record DB rows with explicit source labels.
- Dashboard cost summary rendering (per-agent, per-task, per-repo).
- Edge case: provider with no cost data → `cost_source = unknown` → UI shows "unknown" without a fabricated number.
- Audit event for cost record creation.

**Dependencies:** ADR-005, `packages/cost`, `packages/usage-records`, `packages/db`, adapter capability: `usageReporting` and `costReporting`.

---

## Slice 10: Observability — Structured Logs and Correlation IDs

**Goal:** Every service writes structured JSON logs with correlation IDs propagated across API, job, runner, and agent execution events; separate channels for application logs, execution events, audit events, and activity feed; `/health/live` and `/health/ready` endpoints.

**Acceptance criteria:**
1. The API, worker, and web app each emit structured JSON logs with: timestamp, level, service, version, correlation ID, request/job/attempt IDs where safe, actor, event, duration, outcome.
2. No secrets or raw payload dumps appear in logs; secret canaries pass.
3. Correlation ID is generated at ingress and propagated through HTTP calls, jobs, outbox, runner, and agent execution events; a single journey traces across all.
4. `/health/live` checks process liveness only; `/health/ready` checks PostgreSQL and required optional dependencies, surfacing degraded state without falsely claiming full health.
5. Log retention is configured per data class; audit retention must not silently drop write history.

**Evidence to collect:**
- Sample structured log entries from API, worker, and web app.
- Correlation ID trace across a multi-step journey.
- Health endpoint responses.
- Secret canary test result (no secrets in logs).

**Dependencies:** `packages/observability`, structured logging library, correlation ID middleware, health endpoints.

---

## Phase 0 Exit Criteria Summary

A vertical slice is "done" when:
- All acceptance criteria are met with evidence (DB records, UI snapshots, audit events, test results).
- No secrets appear in logs, events, audit, errors, UI, or artifacts (secret canary passed).
- Correlation IDs are traceable across the journey.
- Dashboard reflects real system state including empty, unknown, and error states.
- Security checks (redaction, approval recheck, tenant isolation) pass for the slice.
- Tests pass for the slice's success, failure, permission, and concurrency behaviors where relevant.

No feature is complete because code exists; a slice is complete when the acceptance criteria are met and evidence is recorded.
