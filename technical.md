# MAECP Technical Specification

**Status:** Engineering baseline for Phase 0. This document owns concrete implementation contracts.  
**Normative language:** **MUST**, **MUST NOT**, **SHOULD**, and **MAY** are requirements for implementation unless an accepted ADR changes them.

## 1. Baseline and decision status

Phase 0 validates the provisional choices below with ADRs and small spikes before Phase 1 scaffolds applications. Accepted architectural decisions in `architecture.md` are not optional.

| Area | Baseline | Status |
|---|---|---|
| Language/runtime | TypeScript strict, ESM, current Node.js LTS pinned at scaffold time | Provisional until ADR-009 |
| Package manager | pnpm workspace, Corepack, one lockfile | Provisional |
| Web | Next.js App Router, React, Tailwind CSS, accessible component primitives | Provisional |
| API | Fastify (or equivalent typed HTTP framework), Zod schemas, REST, SSE | Provisional; framework ADR |
| Worker | Separate Node process, same application packages, PostgreSQL-backed durable jobs | Accepted architecture; library ADR |
| Database | PostgreSQL, Drizzle ORM and committed SQL migrations | Provisional; ORM ADR |
| Queue/outbox | PostgreSQL tables, leases, transactional outbox; Redis not required at MVP | Accepted direction; library ADR |
| Object storage | Port with filesystem adapter (local/self-host) and S3-compatible adapter (production) | Accepted direction; SDK ADR |
| Git isolation | One worktree per attempt; platform-owned push via GitHub App token | Accepted |
| Dashboard updates | Server-Sent Events (SSE) with cursor/reconnect; REST for commands/queries | Provisional |
| Testing | Vitest unit/integration, Playwright E2E, real PostgreSQL and Git in tests | Provisional; tooling ADR |
| Logging | Structured JSON logs with correlation IDs and redaction | Accepted |
| Packaging/self-host | Docker Compose reference deployment; Linux containers for production guidance | Accepted |

Exact library versions MUST be pinned at scaffold time and updated deliberately through dependency automation and review. Do not copy version numbers from examples or blog posts.

### Decision rules

- An **Accepted** decision needs a new ADR to change.
- A **Provisional** decision is the default an implementer uses; changing it requires an ADR before dependent code is merged.
- An **Open** decision blocks only the dependent feature. Record the open question and build independent, testable boundaries in the meantime.
- If an ADR changes a contract in this document, update this document in the same change.

## 2. Workspace layout

Target layout once Phase 1 starts (directories are created only when their phase begins):

```text
maecp/
├── AGENTS.md
├── README.md
├── instructions.md
├── plan.md
├── architecture.md
├── technical.md
├── package.json                 # workspace scripts, packageManager
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── .env.example
├── .gitignore
├── docs/
│   ├── adr/
│   ├── roadmap.md
│   ├── TODO.md
│   ├── tech-debt.md
│   └── runbooks/
├── apps/
│   ├── web/                     # Next.js dashboard
│   ├── api/                     # HTTP API, webhooks, SSE
│   ├── worker/                  # scheduler, jobs, runner orchestration
│   └── cli/                     # thin API client
├── packages/
│   ├── domain/                  # entities, state machines, pure policy/domain rules
│   ├── contracts/               # Zod schemas, API/event/adapter types, OpenAPI source
│   ├── config/                  # validated env/config loading
│   ├── db/                      # schema, migrations, repositories
│   ├── queue/                   # durable jobs, outbox, leases, idempotency
│   ├── observability/           # logging, redaction, correlation, metrics
│   ├── auth/                    # sessions, API tokens, authorization helpers
│   ├── policy/                  # deterministic policy engine, approvals
│   ├── agents-core/             # adapter contract, registry, capability model, conformance kit
│   ├── adapters/                # provider adapters; one package per provider
│   │   ├── claude-code/
│   │   ├── codex/
│   │   └── opencode/
│   ├── github/                  # GitHub App auth, API client, sync, webhook handling
│   ├── git/                     # mirror cache, worktrees, safe Git operations
│   ├── runner/                  # local/container execution boundary
│   ├── model-gateway/           # structured reasoning port and provider clients
│   ├── orchestration/           # attempts, agent health, execution lifecycle
│   ├── tasks/                   # task manager, ownership, scheduling
│   ├── pr/                      # PR assessment and maintenance
│   ├── review/                  # review orchestration, findings, dedupe
│   ├── ci/                      # Actions mirror, failure diagnosis, flaky/optimization
│   ├── conflicts/               # conflict detection, resolution (V2)
│   ├── integration/             # integration queue/runs (V2)
│   ├── security/                # scanner adapters, findings (V2)
│   ├── memory/                  # versioned context (MVP structured, V2 memory)
│   ├── cost/                    # usage/cost and outcomes
│   ├── docs-release/            # documentation and release agents (V2)
│   └── plugin-sdk/              # manifests/contracts; runtime loading later
├── tests/
│   ├── integration/
│   ├── e2e/
│   ├── security/
│   ├── chaos/
│   ├── live/                    # opt-in real provider tests, never default CI
│   └── fixtures/
├── deploy/
│   ├── compose/
│   └── examples/
└── examples/
```

### Package rules

1. `domain` imports no infrastructure SDKs. `contracts` may import Zod but no server/database/provider code.
2. Application packages (`tasks`, `orchestration`, `pr`, `ci`, etc.) depend on `domain`, `contracts`, and port interfaces they own. They do not import concrete GitHub, database, queue, or provider adapters.
3. `db` implements persistence ports. `github`, `git`, `runner`, `model-gateway`, and `adapters/*` implement external ports.
4. `apps/*` are composition roots. Only they wire concrete adapters to services.
5. Circular package dependencies are forbidden. Enforce with workspace lint rules and dependency-cruiser or equivalent.
6. `apps/web` may import `contracts` for schemas/types but no server, DB, queue, or secret-bearing module.
7. Provider adapters cannot import each other. Core code never switches on provider keys for behavior; it asks capabilities.
8. A new migration is owned by `packages/db`; feature packages do not issue ad hoc DDL.

### Target workspace scripts

The scaffold MUST define these scripts (exact names may be recorded in an ADR, but must be documented in `AGENTS.md` once they exist):

- `pnpm dev` — start local dependencies and development processes.
- `pnpm build`, `pnpm lint`, `pnpm typecheck`.
- `pnpm test` — fast unit/conformance tests with no external network.
- `pnpm test:integration` — PostgreSQL/Git-backed integration tests.
- `pnpm test:e2e` — browser end-to-end tests against the composed stack.
- `pnpm test:live` — opt-in real-provider/GitHub checks; skipped without explicit credentials.
- `pnpm db:generate`, `pnpm db:migrate`, `pnpm db:check`.
- `pnpm compose:up`, `pnpm compose:down`.

## 3. Configuration and secrets

Configuration is parsed and validated at startup by `packages/config`. The process MUST fail fast with a clear, secret-free error if required configuration is missing or invalid. `.env.example` contains placeholders and comments only.

| Variable | Required | Purpose |
|---|---|---|
| `NODE_ENV` | yes | `development`, `test`, or `production` |
| `MAECP_PRODUCT_NAME` | no | Display/brand name; defaults to a configurable name, never hardcoded across UI/code |
| `MAECP_BASE_URL` | production | Public base URL used in links and callbacks |
| `MAECP_API_PORT` / `MAECP_WEB_PORT` | no | Service listen ports |
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `MAECP_ENCRYPTION_KEY` | yes | Base64-encoded 32-byte master key for encrypting stored credentials; never logged; startup fails without it |
| `MAECP_ENCRYPTION_KEY_ID` | no | Key identifier stored with ciphertext; default `v1` |
| `MAECP_SESSION_SECRET` | yes | High-entropy secret for signing/deriving session material; distinct from the encryption key |
| `GITHUB_APP_ID` | for GitHub | GitHub App identifier |
| `GITHUB_APP_PRIVATE_KEY` | for GitHub | PEM content or secret-file reference; never commit |
| `GITHUB_WEBHOOK_SECRET` | for GitHub | HMAC secret configured on the GitHub App |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | if GitHub user OAuth is used | Dashboard sign-in via GitHub |
| `MAECP_WORKTREE_ROOT` | yes | Root for per-attempt worktrees, outside the database and object store |
| `MAECP_OBJECT_STORAGE_DRIVER` | no | `filesystem` (default local) or `s3` |
| `MAECP_OBJECT_STORAGE_LOCAL_PATH` | for filesystem | Local artifact directory |
| `MAECP_S3_ENDPOINT`, `MAECP_S3_REGION`, `MAECP_S3_BUCKET`, `MAECP_S3_ACCESS_KEY_ID`, `MAECP_S3_SECRET_ACCESS_KEY` | for s3 | S3-compatible storage configuration; force-path-style only if required by provider |
| `MAECP_RUNNER_MODE` | no | `local` (trusted development) or `container` (production guidance); default `local` for developer ergonomics with explicit warning, production docs require `container` |
| `MAECP_RUNNER_CONTAINER_IMAGE` / limits | for container | Pinned runner image, CPU/memory/PID/time limits |
| `MAECP_LOG_LEVEL` | no | `debug`, `info`, `warn`, `error` |
| `MAECP_TELEMETRY` | no | Disabled by default; no telemetry shipped in MVP |

Rules:

- Provider and model credentials are stored per agent instance or model configuration, encrypted in PostgreSQL, and MUST NOT be required in environment variables for normal operation beyond the master key.
- Secrets never appear in logs, errors, URLs, frontend bundles, source maps, fixture files, screenshots, or events.
- Config validation errors list variable names and reasons, never values.
- The encryption key is independent from session secrets. Ciphertexts store key ID, nonce, authentication tag, and purpose/record identity as authenticated data (AAD). Rotation is documented and tested before production use.
- No default admin password. First-run setup uses a one-time bootstrap mechanism that is single-use, expires, rate-limited, and unavailable after setup.

## 4. Data model

PostgreSQL is the system of record for MAECP state. Use UUID primary keys, `timestamptz` in UTC, `text` with `CHECK` constraints for state values so migrations can extend them safely, and JSONB only for semi-structured evidence/config that is not a primary relational query key. Every tenant-owned row carries `org_id`; application queries MUST scope by it, and composite constraints/FKs SHOULD prevent cross-tenant references.

### 4.1 Identity, tenancy, and governance

| Table | Key fields / constraints |
|---|---|
| `organizations` | `id`, `name`, `slug` unique, `settings`, timestamps |
| `users` | `id`, unique normalized email, display name, avatar, timestamps |
| `organization_members` | `org_id`, `user_id`, role (`owner`, `admin`, `member`, `viewer`), unique pair |
| `api_tokens` | `id`, `org_id`, `user_id`, name, token prefix, hashed token unique, scopes, `last_used_at`, `expires_at`, `revoked_at` |
| `github_installations` | `id`, `org_id`, unique GitHub installation ID, account login/type, granted permissions/events, `suspended_at`, timestamps |
| `repositories` | `id`, `org_id`, `installation_id`, unique GitHub repo ID, owner/name, default branch, private/archived flags, settings JSONB, sync cursor/status, timestamps |
| `policies` | `id`, `org_id`, `repository_id` nullable, name, scope, priority, version, `rules` JSONB, enabled, created/updated by, timestamps |
| `approvals` | `id`, `org_id`, `repository_id`, action, subject type/id, revision/SHA, policy version, status, requested by, decided by, reason, `expires_at`, `decided_at`, `consumed_at` |
| `audit_events` | append-only: `id`, `org_id`, actor type/id, action, subject type/id, repository/task/attempt/PR refs, `correlation_id`, `metadata` redacted JSONB, `occurred_at` |

Roles: `owner` and `admin` manage organization/repository/agent/policy configuration; `member` creates and runs tasks and performs allowed actions; `viewer` is read-only. Sensitive decisions require `approvals:decide` permission (owner/admin by default, delegable by policy). Every handler enforces permissions; UI visibility is not authorization.

### 4.2 Agents and execution

| Table | Key fields / constraints |
|---|---|
| `agent_providers` | `provider_key` PK, display name, adapter version, config schema version; code-defined registration materialized in DB |
| `agent_provider_capabilities` | `provider_key`, `capability_key`, support (`native`, `partial`, `unsupported`, `unknown`), constraints JSONB, adapter version, `verified_at`, evidence ref; unique pair/version |
| `agent_instances` | `id`, `org_id`, `provider_key`, name, model, config JSONB (non-secret), status, max concurrency, last health result/time, created by, timestamps |
| `agent_credentials` | `id`, `agent_instance_id`, encrypted payload, key ID, nonce/tag, `expires_at`, timestamps; never returned by any read API |
| `agent_sessions` | `id`, `org_id`, `agent_instance_id`, `task_attempt_id` unique, provider external session ref, status, worktree ref, environment summary, `last_heartbeat_at`, started/ended, error code/message redacted |
| `execution_events` | append-only: `session_id`, `seq` bigint, type, `payload` redacted JSONB, `created_at`; unique `(session_id, seq)`; retention-managed |
| `usage_records` | `id`, `org_id`, task/attempt/session refs, provider/model, input/output/cached token counts nullable, `cost_amount` numeric nullable, currency, `cost_source` (`provider_reported`, `configured_rate`, `unknown`), evidence ref, recorded at |

Constraints and rules:

- An instance belongs to one organization. An attempt references an instance in the same organization and a task in the same repository/org.
- Provider capabilities are explicit. An `unknown` capability cannot be called as if supported. A provider may support `executeTask` but not `cancelTask`, `pauseTask`, or usage reporting.
- Token counts and cost are nullable. `cost_source = unknown` requires null cost; `provider_reported` requires an evidence reference; `configured_rate` is an estimate and MUST be labeled as such.
- The final output and changed files are derived from the Git worktree/diff, not from trusting an agent's prose or tool output.

### 4.3 Tasks, scope, and ownership

| Table | Key fields / constraints |
|---|---|
| `tasks` | `id`, `org_id`, `repository_id`, title, description, acceptance criteria, `source_type`/`source_ref`, status, priority, risk, created by, timestamps, `version` for optimistic concurrency |
| `task_scope_entries` | `task_id`, path pattern or component, `source` (`declared`, `predicted`, `approved`), mode, approved by, timestamps; patterns normalized to prevent accidental broad matches such as empty or `/` |
| `task_dependencies` | `task_id`, `depends_on_task_id`, kind; unique pair; self-dependency forbidden; cycles rejected transactionally |
| `task_assignments` | `id`, `task_id`, `agent_instance_id`, role (`primary`, `reviewer`, `integrator`), status, assigned by, started/ended; partial unique index for one active primary per task |
| `task_attempts` | `id`, `task_id`, `agent_instance_id`, attempt number, status, base SHA, branch name, head SHA, worktree ref, error code/message redacted, retry-of attempt, timestamps; unique `(task_id, attempt_no)`; at most one non-terminal attempt per task by default |
| `file_ownership_claims` | `id`, org/repo refs, `path_pattern` and/or component, task/attempt refs, mode (`exclusive`, `shared_read`), acquired/expires/released timestamps, release reason; active claim index |
| `task_overlaps` | `id`, repo, task A/B, kind, severity, evidence JSONB, status, detected/resolved timestamps; canonical ordering of A/B; unique pair/kind |
| `memory_entries` | `id`, org, repository nullable, scope (`global`, `repository`, `task`, `attempt`), key/title/content, structured JSONB, version, status, source type/ref, created by, `supersedes_id`, approved by, timestamps |

Ownership checking is done inside a transaction that takes a per-repository scheduling lock (for example, a PostgreSQL advisory lock keyed by repository ID). Path/glob overlap is evaluated in application code over active claims; do not pretend a plain SQL unique constraint checks arbitrary glob intersection. Claim acquisition for a new attempt, claim renewal, and release are audited.

### 4.4 GitHub, commits, pull requests, and reviews

| Table | Key fields / constraints |
|---|---|
| `issues` | repo, GitHub issue ID/number, title/body, state, author, labels, timestamps; unique repo/number |
| `branches` | repo, name, head SHA, base branch nullable, protected flag, owner task/attempt, status, last synced; unique repo/name |
| `commits` | repo, SHA, author/committer metadata, message, committed at; unique repo/SHA |
| `commit_files` | commit, path, status, additions/deletions, patch object key |
| `commit_attributions` | commit, task, attempt nullable, agent instance nullable, PR nullable, source (`platform_record`, `trailer_signal`); attribution for work is a platform record |
| `pull_requests` | repo, GitHub PR ID/number unique, title/body, state, draft flag, author login, author agent instance nullable, head/base branch, head/base SHA, mergeability/state, opened/updated/merged/closed/synced timestamps |
| `pull_request_commits` | PR, commit; unique pair |
| `pull_request_files` | PR, path, status, additions/deletions, patch object key, previous path |
| `pull_request_tasks` | PR, task, attempt nullable, link source; unique combination |
| `pr_assessments` | PR, head SHA, base SHA, analyzer version, health score nullable, breakdown JSONB, risk level, summary, created at; unique inputs; current = latest matching head/base/analyzer |
| `pr_overlaps` | repo, PR A/B canonical, kind, severity, evidence, status, timestamps; unique pair/kind |
| `reviews` | PR, source, GitHub review ID nullable, author, state, body, submitted at |
| `review_runs` | PR, head SHA, scope, model config ID, status, started/completed, error; unique active run per PR/head/scope |
| `review_findings` | review run, PR, head SHA, scope, severity, file/line refs, title, explanation, evidence JSONB, recommendation, confidence, fingerprint, status, published comment ID; unique `(pr_id, head_sha, scope, fingerprint)` |

Rules:

- PR assessments and findings are tied to a revision. If head/base SHA changes, stale results are not shown as current; reanalysis creates new rows.
- File paths and line ranges from model findings are validated against the recorded diff. A nonexistent location is rejected or downgraded, never published as fact.
- Deleting/rewriting a finding keeps audit history; users may mark false positive/resolved with actor and reason.
- `commit_attributions` is the authoritative task/agent link. Commit trailers are supplementary and untrusted.

### 4.5 CI/CD

| Table | Key fields / constraints |
|---|---|
| `ci_workflows` | repo, provider, external ID, path, name, state metadata; unique repo/provider/external ID |
| `ci_runs` | repo, workflow, provider run ID unique, event, status, conclusion, head SHA, branch, PR nullable, start/completion, duration/queue ms nullable, URL, raw metadata ref |
| `ci_jobs` | run, provider job ID, name, status, conclusion, timings, runner name/labels; unique run/provider job ID |
| `ci_steps` | job, step number, name, status, conclusion, timings; unique job/number |
| `ci_log_artifacts` | run/job/step nullable, object key, size, SHA-256, redacted flag, truncated flag, created at |
| `ci_failures` | run/job/step, category, confidence, summary, root cause, recommended action, evidence JSONB, signature hash, status, timestamps |
| `ci_retry_decisions` | failure, decision, reason, actor/system, created at; makes retry loops auditable |
| `test_results` | CI run/job, suite, test name, status, duration, redacted failure message, failure fingerprint, environment fingerprint, created at; retention/partition managed |
| `ci_optimization_recommendations` | repo/workflow, kind, target, bottleneck, proposal, status, baseline evidence, estimate, measured before/after JSONB, validated at, timestamps |

No estimated improvement is stored in the "measured" fields. A recommendation's estimated potential and measured result are separate columns/states.

### 4.6 Conflicts, integration, and security

| Table | Key fields / constraints |
|---|---|
| `merge_conflicts` | repo, PR nullable, integration run nullable, type, severity, files, base/ours/theirs SHAs, evidence, status, timestamps |
| `conflict_resolutions` | conflict, candidate number, strategy, explanation, patch object key, validation status/evidence, selection/push timestamps/ref, model metadata (non-secret); unique conflict/candidate |
| `integration_runs` | repo, base branch/SHA, combination hash, status, workspace ref, summary, requested by, start/completion, correlation ID |
| `integration_run_items` | run, position, PR/task nullable, head SHA, status, merge SHA nullable, failure summary; unique run/position |
| `integration_checks` | run, name, command, status, exit code, duration, evidence object key |
| `security_findings` | repo/PR, source, rule ID, severity, title/description, file/line, evidence, fingerprint, status, first/last seen, resolved at; dedupe by scope + source + fingerprint |

`integration_runs.combination_hash` is computed from base SHA and the ordered set of included head SHAs (and algorithm version). Any input change requires a new run. Old runs become stale, not "passing" for the new inputs.

### 4.7 Reliability and platform tables

- `webhook_deliveries`: provider, delivery ID unique, event, payload hash, object/ref, status, attempts, received/processed, error. Duplicate delivery IDs are idempotent.
- `outbox_events`: aggregate refs, event type/version, payload, available at, attempts, dispatched at/error.
- `idempotency_keys`: scope, key, request hash, response ref/status, expiry; unique `(scope, key)`.
- `jobs` / `job_attempts` / `dead_letters` (or the equivalent queue library schema): type, payload, idempotency key unique, status, priority, run-at, attempts/max, lease owner/until, fencing token, last error redacted, correlation ID.
- `notifications`: org/user, type, subject, read state, timestamps.
- `plugin_registrations` (V3): org, plugin key/version, manifest, granted capabilities, enabled, installer, timestamps. Do not create runtime plugin loading earlier.

### 4.8 State machines

Only listed transitions are valid. Terminal states are not reopened; retries create new attempts/runs.

- **Task:** `draft → ready → in_progress → in_review → done`; `blocked` may be entered from `ready`/`in_progress`/`in_review` and returns to the prior supported state; `cancelled` from non-terminal; `failed` from `in_progress` when terminal. A task moves to `done` only after its accepted outcome (for coding work, a validated PR or explicit manual completion), not merely after an agent exits.
- **Task attempt:** `queued → preparing → running → validating → publishing → completed`; terminals: `failed`, `cancelled`, `timed_out`, `interrupted`, `rejected`. `cancel_requested` is a non-terminal marker from `queued`/`preparing`/`running` and resolves to `cancelled`, `completed` (if already past cancellation point; recorded truthfully), or `interrupted`. Late events cannot move a terminal attempt.
- **Agent instance:** `configured → healthy → degraded/unavailable → disabled`; health is observed and timestamped, not assumed.
- **Approval:** `pending → approved | denied | expired | revoked`; `approved → consumed | expired | revoked`. Execution rechecks approval and current revision immediately before use.
- **CI failure:** `open → triaged → repair_proposed → repair_validated | repair_rejected → resolved`; `dismissed` from open/triaged; reopening creates a new triage event/status history.
- **Conflict:** `detected → analyzing → resolution_proposed → validated → resolved`; `needs_human` from analyzing/resolution_proposed/validated failure; `dismissed` with reason. "Resolved" requires recorded push or merge evidence.
- **Integration run:** `queued → preparing → merging → validating → passed | failed | needs_human`; `cancelled` before merge completion; `stale` when inputs change.
- **Webhook delivery:** `received → processing → processed | ignored | failed → dead_letter`; retries do not create duplicate deliveries.

A central transition function/MUST validate transitions against current DB state with optimistic locking/version checks; do not scatter ad hoc status updates.

## 5. API contract

### 5.1 Conventions

- Base path `/api/v1` for application resources. Webhooks use a stable unversioned provider path `/api/webhooks/github`. Health endpoints are `/health/live` and `/health/ready`.
- JSON request/response bodies, camelCase fields in API JSON (snake_case DB mapping inside persistence), UUID IDs, UTC ISO-8601 timestamps.
- All inputs validated with shared Zod schemas from `packages/contracts`. Never trust TypeScript types at runtime boundaries.
- List endpoints use cursor pagination (`limit`, `cursor`) and return `{ data, page: { nextCursor } }`. Do not expose offset pagination for high-volume audit/event data.
- Errors use:

```json
{
  "error": {
    "code": "conflict",
    "message": "Human-readable, safe message",
    "details": {},
    "correlationId": "..."
  }
}
```

Codes include `unauthenticated`, `forbidden`, `not_found`, `validation_failed`, `conflict`, `rate_limited`, `unsupported_capability`, `approval_required`, `policy_denied`, `provider_error`, and `internal_error`. Never return stack traces, SQL, tokens, or raw provider payloads.

- Asynchronous commands return `202` with the created job/resource reference and current status. Do not hold HTTP requests open for agent execution, sync, or review.
- Non-idempotent POST actions accept `Idempotency-Key`; same key + same body returns the original result; same key + different body returns `409`/validation error. Server-side external actions also enforce their own idempotency.
- Mutable resources expose `version` (or ETag) for optimistic concurrency; stale updates return `409`.
- Every request accepts/propagates a correlation ID; the API returns it in error and response headers. Logs and audit events reference it.
- Tenant scoping is applied from the authenticated principal, not from a client-supplied `orgId` alone. Missing/inaccessible objects return `404` where revealing existence would leak cross-tenant data, otherwise `403`.
- CSRF protection is required for cookie-authenticated state-changing requests. CORS is same-origin by default.

### 5.2 Authentication

- Browser sessions: secure, HTTP-only, same-site cookies issued after local account or configured GitHub OAuth login; session rotation and revocation supported.
- API/CLI: high-entropy bearer tokens shown once, stored as hashes, with prefix, scopes, expiry, and revocation. API tokens are not GitHub tokens.
- GitHub App installation tokens are minted server-side only for platform actions, scoped to the repository and permissions needed, short-lived, cached only where safe, and never returned to clients or coding agents.
- Webhooks: raw-body HMAC verification, replay/dedupe controls, event allowlist; no user session.

### 5.3 Representative endpoints

This is the contract surface, not an exhaustive route list. Every resource has list/detail/create/update where meaningful, with authorization, validation, pagination, and audit.

| Area | Representative endpoints |
|---|---|
| Meta | `GET /api/v1/meta` (product name, version, capabilities/configuration state) |
| Organizations | `GET/POST /api/v1/orgs`, `GET/PATCH /api/v1/orgs/:orgId`, member management |
| GitHub | `GET /api/v1/github/installations`, `POST /api/v1/github/installations/:id/sync`, `GET /api/v1/repositories`, `GET/PATCH /api/v1/repositories/:id`, `POST /api/v1/repositories/:id/sync` |
| Agents | `GET /api/v1/agent-providers`, `GET/POST /api/v1/agent-instances`, `PATCH/DELETE /api/v1/agent-instances/:id`, `POST /api/v1/agent-instances/:id/verify` |
| Tasks | `GET/POST /api/v1/tasks`, `GET/PATCH /api/v1/tasks/:id`, scope and dependency subresources, `POST /api/v1/tasks/:id/assign`, `POST /api/v1/tasks/:id/run`, `POST /api/v1/tasks/:id/cancel` |
| Attempts | `GET /api/v1/task-attempts/:id`, `/events`, `/logs`, cancel endpoint; list by task |
| Pull requests | `GET /api/v1/pull-requests`, `GET /api/v1/pull-requests/:id`, `POST /api/v1/pull-requests/:id/reanalyze`, `GET /api/v1/pull-requests/:id/findings`, `POST /api/v1/pull-requests/:id/actions` (allowlisted maintenance only) |
| Conflicts | `GET /api/v1/conflicts`, `GET /api/v1/conflicts/:id`, `POST .../reanalyze`; V2 resolution/integration endpoints |
| CI | `GET /api/v1/ci/runs`, `GET /api/v1/ci/runs/:id`, `GET /api/v1/ci/failures`, `GET /api/v1/ci/failures/:id`, `POST /api/v1/ci/failures/:id/diagnose`; V2 retry/repair/optimization endpoints |
| Review/findings | `GET /api/v1/review-findings`, `PATCH /api/v1/review-findings/:id` (status with reason), `POST /api/v1/review-runs` where policy permits |
| Integration (V2) | `GET/POST /api/v1/integration-runs`, `GET /api/v1/integration-runs/:id`, `POST .../cancel` |
| Security (V2) | `GET /api/v1/security/findings`, `PATCH /api/v1/security/findings/:id` |
| Usage/cost | `GET /api/v1/usage/summary` with explicit coverage/unknown reporting |
| Approvals | `GET /api/v1/approvals`, `POST /api/v1/approvals/:id/decide` (approve/deny with reason); approval requests are created by guarded actions |
| Audit/activity | `GET /api/v1/audit-events`, `GET /api/v1/activity` with filters and cursor |
| Live updates | `GET /api/v1/events/stream` (SSE; org scoped; `Last-Event-ID`; heartbeat) |
| Webhooks | `POST /api/webhooks/github` |

`POST /api/v1/pull-requests/:id/actions` is not a generic "do anything" endpoint. Each action is an enumerated, policy-checked operation with an action catalog entry, audit event, and (where required) approval. No merge or production-deploy action exists in MVP. V2 branch-refresh/rerun actions are added only with policy and revision binding.

## 6. Event taxonomy and real-time updates

### 6.1 Internal events

```ts
interface DomainEvent<T> {
  id: string;
  type: string;                 // e.g. "task.attempt.completed.v1"
  occurredAt: string;            // ISO-8601 UTC
  orgId: string;
  repositoryId?: string;
  aggregateType: string;
  aggregateId: string;
  aggregateVersion: number;
  correlationId: string;
  causationId?: string;
  actor: { type: "user" | "agent" | "system" | "github"; id?: string };
  data: T;                       // schema-validated, redacted
}
```

- Names are `domain.aggregate.action.vN`, using past tense for facts (`attempt.completed`, `finding.created`, `approval.decided`).
- Initial event families: `github.sync.*`, `webhook.*`, `task.*`, `ownership.*`, `attempt.*`, `pull_request.*`, `review.*`, `ci.failure.*`, `conflict.*`, `integration.*`, `security.*`, `approval.*`, `policy.*`, `usage.*`.
- Payload schemas live in `packages/contracts` with explicit versions. Additive fields are allowed within a version; removing/renaming/retyping requires a new version. Consumers reject unknown major versions rather than guessing.
- Events are facts about committed state, not commands. Commands are explicit application service calls/jobs.
- State change + outbox record commit in one transaction. A dispatcher delivers/enqueues at least once. Consumers are idempotent by event ID and by the state guard they apply. Ordering is not assumed across aggregates; per-aggregate version checks and canonical re-fetch handle races.
- Events never contain secrets or large artifacts. Use object references and redacted summaries.

### 6.2 SSE stream

- SSE is a redacted, ephemeral UI notification stream, not the durable event log.
- The client supplies `Last-Event-ID`; the server replays recent missed notifications if retained, otherwise emits a `resync_required` event and the client refetches current resources. Do not promise infinite replay over SSE.
- SSE sends event ID, type, and a compact typed payload (or resource invalidation) scoped to organizations the user may access. Authorization is checked on connect and on token/session expiry; close the stream when access is revoked.
- Heartbeats prevent idle proxy timeouts. Reconnect uses backoff and jitter. Slow clients are disconnected rather than buffering without bound.
- WebSocket is not used at MVP. A future bidirectional requirement needs an ADR.

## 7. Agent adapter contract

Provider adapters implement a capability-aware lifecycle. Actual method availability follows what the provider officially supports.

```ts
type Support = "native" | "partial" | "unsupported" | "unknown";

interface AgentCapabilities {
  providerKey: string;
  adapterVersion: string;
  executeTask: Support;
  cancelTask: Support;
  pauseTask: Support;
  resumeTask: Support;
  streamingEvents: Support;
  usageReporting: "exact" | "estimated" | "none" | "unknown";
  costReporting: "provider_reported" | "configured_rate" | "none" | "unknown";
  models?: string[];
  constraints?: Record<string, unknown>;
}

interface TaskExecutionInput {
  attemptId: string;
  taskBrief: string;             // platform-rendered; untrusted context clearly separated
  acceptanceCriteria: string[];
  worktreePath: string;          // the only writable project directory
  baseSha: string;
  branchName: string;
  deadlineAt: string;
  maxTurns?: number;
  model?: string;
  environment: EnvironmentPolicy; // allowlisted variables; never host env
  eventSink: (event: AdapterEvent) => Promise<void>;
}

interface TaskExecutionHandle {
  providerKey: string;
  externalSessionRef: string;    // serializable/recoverable; opaque to core
  adapterVersion: string;
}

interface AgentAdapter {
  readonly providerKey: string;
  readonly adapterVersion: string;

  connect(config: AgentConnectionConfig): Promise<ConnectionInfo>;
  disconnect(): Promise<void>;
  healthCheck(): Promise<HealthCheckResult>;
  getCapabilities(): Promise<AgentCapabilities>;

  executeTask(input: TaskExecutionInput): Promise<TaskExecutionHandle>;
  getStatus(handle: TaskExecutionHandle): Promise<ExecutionStatus>;
  cancelTask(handle: TaskExecutionHandle): Promise<CancelResult>;
  getUsage(handle: TaskExecutionHandle): Promise<UsageSample[]>;

  // Present only when the corresponding capability is native/partial.
  pauseTask?(handle: TaskExecutionHandle): Promise<ControlResult>;
  resumeTask?(handle: TaskExecutionHandle): Promise<ControlResult>;
}
```

Requirements:

- `connect`/`healthCheck` verify credentials and provider availability without mutating a repository. They return sanitized errors.
- `getCapabilities` reflects verified provider/adapter behavior, not marketing claims. Capability evidence and verification date are stored. `unknown` is distinct from `unsupported`.
- `executeTask` starts or attaches to a non-interactive run. It MUST NOT require interactive prompts. If the provider has no official non-interactive mode, it is not an executable MVP adapter; document the limitation.
- `getStatus`, `cancelTask`, and `getUsage` MUST work from a persisted handle in a new process where the provider allows; adapters keep no essential state only in memory. If cancellation is not supported/confirmed, return the truthful result (`unsupported` or `unknown`), not success.
- A provider may execute but not cancel/pause/resume. Calling an unsupported operation is rejected by the application service with `unsupported_capability`; optional methods are never faked.
- Adapter events are normalized: status changes, log chunks (pre-redacted at sink), usage samples, progress, artifact refs, errors. Events carry a monotonic per-session sequence; duplicates/out-of-order events are handled.
- Adapters never write to the platform database directly, push to GitHub, or set policy. The application service records events and outcomes.
- Errors are typed: `unsupported_capability`, `auth_failed`, `unhealthy`, `invalid_request`, `rate_limited`, `timeout`, `cancelled`, `provider_error`, `protocol_error`, `interrupted`, each with `retryable` and `safeToRetry` guidance. Platform policy decides retry.
- Logs and error messages from providers are untrusted and redacted before persistence/display.

**Conformance kit:** `packages/agents-core` exports contract tests covering lifecycle, serializable handles, unsupported capability behavior, cancellation races, duplicate/late events, usage nullability, error mapping, and secret-free output. Every adapter package MUST pass it. A live verification is separate and opt-in.

**Adding a provider:** create `packages/adapters/<provider>`, depend only on `agents-core` and provider SDK/CLI as needed, declare config schema/capabilities, implement the contract, register it in the worker composition root, add conformance tests and a live verification runbook. No orchestrator switch statement or core edit is required.

## 8. Queue, jobs, scheduling, and recovery

### 8.1 Job semantics

- Durable queue in PostgreSQL. Enqueue happens in the same transaction as the business state/outbox where correctness requires it.
- A job has type, validated payload, unique idempotency key, priority, `run_at`, attempt count/max, status, lease owner, lease expiry, fencing token, last error, and correlation ID.
- Claiming uses row locking with `FOR UPDATE SKIP LOCKED` or equivalent safe semantics. Leases are extended by heartbeat while working. Completion/failure updates are fenced by the current lease token so a stale worker cannot overwrite a recovered job.
- Retries apply only to classified transient failures (network, rate limit with retry-after, deadlock/serialization, temporary provider outage). Exponential backoff with jitter and a maximum. Deterministic validation/policy errors go straight to failed/dead letter.
- Dead letters are visible with reason and payload reference, and can be replayed explicitly after a fix. Replay is audited and idempotent.
- Handlers MUST be idempotent: check current state, unique constraints, external resource lookups, and idempotency keys. At-least-once delivery is assumed.
- A handler must not hold a database transaction open across network/Git/agent calls.

### 8.2 Scheduling and attempt creation

1. Scheduler runs in the worker under a leader lease or advisory lock. A missed/duplicated tick must be harmless because planning and creation are idempotent.
2. Candidate tasks are `ready` with satisfied dependencies, no active attempt, and an eligible agent. Check capability, instance health, concurrency limits, budgets/policy, repository locks, and ownership.
3. For start, open a transaction, take the per-repository scheduling lock, re-read active claims, evaluate scope overlap, and either choose non-overlap, wait, or require explicit coordination.
4. Insert attempt/assignment/claims and enqueue the execution job atomically. A partial unique index prevents two active primary attempts for one task; unique attempt numbers prevent duplicates.
5. Worker acquisition checks lease and policy again immediately before starting the agent. Ownership is re-evaluated if the claim expired or changed.
6. A claim expiry alone does not prove the agent stopped. Recovery must reconcile the actual process/worktree before releasing ownership or starting another write attempt.

### 8.3 Crash recovery

- Persist attempt/session state before launching an agent. A job killed mid-run leaves a non-terminal attempt and an expired lease.
- Recovery scans expired leases and stale heartbeats. It inspects the runner/worktree state, branch, recorded events, and external provider status where supported.
- If no side effect or worktree change occurred and policy allows, the job may be re-queued. If partial work exists, mark the attempt `interrupted` (or resume only where the provider supports a verified resume) and preserve logs/worktree for diagnosis. Never silently create a second concurrent writer.
- If an external write outcome is unknown (for example, a push response was lost), reconcile by fetching the branch/PR from GitHub before retrying. Never blindly re-issue the write.
- Graceful shutdown marks readiness false, stops claiming new jobs, lets in-flight work finish within a grace period or safely releases leases, and records interrupted child processes explicitly.

## 9. Git, worktrees, runner isolation, and publishing

### 9.1 Repository cache and worktrees

- Maintain a bare mirror/cache per repository. Fetch with GitHub App credentials through a helper that never writes tokens into remote URLs, config files, or logs.
- For each attempt create a fresh worktree/branch from the recorded base SHA under `$MAECP_WORKTREE_ROOT/<repositoryId>/<attemptId>`. Never share a working directory between attempts.
- Suggested branch name: `maecp/task-<shortTaskId>-attempt-<n>`; validate it against Git ref rules and collision; the platform owns it. Do not reuse a branch with a different base/history silently.
- Record base SHA, branch, final head SHA, and diff. Preserve agent-created local commits. If the agent leaves changes uncommitted, the platform MAY commit them on the platform branch with accurate platform/agent attribution; trailers (`MAECP-Task`, `MAECP-Attempt`) are supplementary to DB attribution.
- Cleanup is explicit and retention-aware. Remove worktrees only after artifacts/evidence needed for audit/replay are captured. Never use cleanup to delete remote branches.

### 9.2 Runner

- **Local mode:** separate subprocess in a scrubbed environment, worktree as cwd, resource/time limits where possible. It is a trusted development mode, cannot claim host isolation, and MUST be labeled as such in UI/docs.
- **Container mode (production guidance):** one task container per attempt, read-only root filesystem where feasible, only the worktree and required temp paths mounted, no host environment, no host credential files, no container runtime socket, non-root user, CPU/memory/PID/time limits, bounded logs, and network egress restricted to what the provider needs when technically feasible. The runtime choice (Docker/Podman/other) is an ADR and must be tested on supported platforms.
- Provider API secrets may be injected only into the agent process that needs them, scoped to that agent instance/attempt, never the GitHub token or host secrets. Secret values are masked in logs.
- Repository content is untrusted. A malicious README/issue/test cannot cause the platform to expose host secrets, change policy, or widen the task scope. Container tests must exercise this boundary.

### 9.3 Platform-controlled Git writes

- Agents receive no GitHub push credentials by default. After execution, the platform verifies state and scope.
- Before push: validate attempt state, allowed paths/scope, policy/approvals, base/head relationship, no unresolved conflict from concurrent base movement, and no unexpected deletion of protected/sensitive files without approval. Out-of-scope changes block automatic publishing unless a policy explicitly requires approval and that approval is recorded, bound to the exact revision.
- Push is non-force to the platform-owned branch. If remote branch state doesn't match expectation, stop and reconcile; never force.
- Create/update PR idempotently. Check for an existing PR for the branch; do not create duplicates after retries.
- A validated conflict resolution may be pushed to an authorized task/PR branch only under V2 policy. The platform never pushes directly to a protected/default branch or merges.

## 10. GitHub integration

### 10.1 Authentication and permissions

- Primary: GitHub App. App JWT → short-lived installation access token. Downscope tokens per repository and to the minimum permissions the operation requires where GitHub supports it (verify exact API behavior in Phase 0).
- Candidate MVP permissions must be documented and minimized: repository metadata read; contents write for platform branches; pull requests write; issues read (and write only if commenting/labeling needs it); checks read; Actions read for run/job ingestion. Workflow-file changes and Actions reruns need additional permissions and are gated/not requested by default. Branch protection/ruleset reads are obtained with the least permission GitHub requires. Do not request organization administration or unrelated repositories.
- Installation tokens are never logged, stored in plaintext, sent to the browser, or injected into coding agents.
- GitHub App private key lives only in server secret configuration. User sign-in OAuth credentials are separate from the App's installation auth.

### 10.2 Webhooks and sync

- Verify `X-Hub-Signature-256` using HMAC-SHA256 over the raw body with constant-time comparison. Reject invalid signatures before JSON parsing/side effects.
- Enforce body-size and event/action allowlists. Store raw payload only in restricted storage with retention; logs/events use redacted metadata/object refs.
- Record delivery ID unique. A duplicate returns success without re-enqueuing a state change. Processing updates try status and emits follow-ups once.
- Parse defensively; payload fields are hints. Fetch canonical resources where needed and reconcile deletes, missed events, and out-of-order delivery. Use conditional requests/ETags where supported.
- Respect primary and secondary rate limits: honor retry-after, use bounded concurrency, coalesce sync, back off with jitter, and surface stale/degraded sync state. Never busy-loop.
- Backfill is resumable and checkpointed. Failed pages retry; partial backfill doesn't mark the repository fully synced.

### 10.3 Actions and protections

- All mutating GitHub calls go through a single guarded action executor that checks policy, approvals, revision, idempotency, and audit. No module calls a mutating GitHub endpoint ad hoc.
- Never call endpoints that dismiss reviews, bypass required checks, disable protection, delete a repository/branch, force-update a ref, or merge on behalf of an agent without explicit supported workflow and approval. MVP and V2 have no autonomous merge or production deployment.
- Read branch protection, rulesets, CODEOWNERS, and required reviews for assessments and policy, not to work around them.

## 11. Platform reasoning and independent review

- Platform agents use a `ModelGateway` port for structured generation: request includes task type, versioned prompt/template, untrusted content with provenance, input hash, response schema, timeout, and budget metadata. Providers implement it through official APIs/SDKs.
- Model output is parsed and schema-validated. For review findings, validate files/lines against the recorded revision, attach evidence, and filter/dedupe. Invalid output is a failed analysis, not a finding.
- The gateway has no shell, browser, or repository write tools. It cannot call GitHub. Only validated application code acts.
- Review/reasoning must be independent of the authoring coding agent. It may use a different model/provider or deterministic checks; the authoring agent's own summary is never the sole review.
- Record model/provider, prompt/template version, input hash, validation result, and usage/cost with source label. Do not store secrets or full sensitive prompts in audit logs.
- If no model is configured, AI-dependent features show "not configured" and are disabled; deterministic features continue. Never silently substitute fake analysis.
- AI evaluations are versioned datasets with labels, precision/recall/calibration, and human review. Prompt changes that affect findings require re-evaluation before release.

## 12. Policy and approvals

A deterministic policy engine evaluates an action request after authentication and before execution. The minimum input is actor, organization, repository, agent instance, task type, operation, autonomy level, resource state/revision, configured policy, and approvals. Output: `allow`, `deny`, or `require_approval`, with reasons and policy version.

- Hard prohibitions are built into code and cannot be enabled by policy: autonomous merge, production deployment, destructive Git without explicit human action, bypassing GitHub protections, giving agents platform secrets.
- Defaults are deny/ask for unknown/high-risk operations. Autonomy levels can only narrow or allow operations already classified as eligible; they cannot override a required approval or prohibition.
- Operation catalog entries (examples): `agent.task.execute`, `github.pr.create`, `github.branch.push`, `github.pr.comment`, `github.pr.label`, `github.pr.update_branch`, `github.workflow.rerun`, `github.merge` (not exposed for autonomous execution), `repo.config.change`, `policy.change`. Each has a risk class and approval rule.
- Approvals are bound to actor request, exact action, subject, revision/SHA, policy version, and expiry. The guarded executor re-reads state and re-evaluates immediately before acting. If revision changed, the approval is invalid and a new request is needed.
- Requesting vs deciding approval follows permissions; self-approval is governed by explicit policy and always audited. An agent or model can request but never approve.
- Policy changes are versioned, admin-only, audited, and validated before activation. Agents cannot edit policy or grant themselves scopes.

## 13. Security implementation requirements

- **Authorization:** every API handler and job action checks authenticated principal, permission, organization, and repository/resource scope. Tests enumerate every route and job; default deny.
- **Password/session security:** if local passwords exist, use a modern memory-hard hash (Argon2id or equivalent); no reversible storage. Session cookies are HTTP-only, secure in production, same-site, rotated on login/privilege change, revocable. Login and sensitive endpoints are rate-limited.
- **API tokens:** random ≥256-bit, displayed once, stored hashed, prefix-indexed, scoped, expiring, revocable, last-used tracked. Never put tokens in URLs or logs.
- **Encryption:** AES-256-GCM or equivalent AEAD for stored credentials with per-record random nonce, key ID in ciphertext, and AAD binding record/purpose/org. Master key from environment/secret manager, never DB. Rotation documented/tested.
- **Redaction:** structured redaction before persistence/display for known secret keys, auth headers, cookies, tokens, private keys, and provider-specific patterns; secret canaries in tests must never appear in logs, events, audit, errors, UI, or artifacts. Redaction is best-effort defense; don't collect secrets in the first place.
- **Webhook and SSRF safety:** verify signatures; never fetch arbitrary URLs from webhook bodies, PR text, or model output. GitHub base URL is fixed/configured and validated; external CI logs are fetched only from the configured provider API.
- **Prompt injection:** mark untrusted content with provenance, do not concatenate it as platform instructions, never expose credentials/tools to the model gateway, keep authorization/policy outside the model, isolate agents, restrict tool/network authority, and test malicious issues/PRs/comments/files/logs.
- **XSS/output safety:** repository, PR, log, and model text is untrusted. Render as text/escaped Markdown with sanitization; never inject raw HTML; no `dangerouslySetInnerHTML` for untrusted content. Content Security Policy in production.
- **File and archive safety:** validate paths (no traversal, no symlink escape) when reading worktree artifacts; bound log/artifact sizes; never extract untrusted archives into host paths.
- **Supply chain:** lockfile committed; CI actions pinned to full commit SHAs; minimal CI `GITHUB_TOKEN` permissions; no repository secrets exposed to fork PRs; dependency review/scanning enabled; release artifacts built from reviewed commits.
- **Rate/abuse limits:** per-user/IP and per-token limits on auth, commands, webhooks, SSE connections, and expensive operations; bounded queues and payload sizes.

## 14. Observability

- Structured JSON logs with timestamp, level, service, version, correlation ID, request/job ID, org/repository/task/attempt IDs where safe, actor, event, duration, outcome. No secrets or raw payload dumps.
- Correlation ID is generated at ingress and propagated through HTTP calls, jobs, outbox, runner, and agent execution events. Causation links jobs to events.
- Separate: application logs (diagnostic), execution events (agent/attempt history), audit events (who did what to which subject), and activity feed (user-facing summary). Do not use logs as audit.
- Metrics: HTTP latency/error rate, queue depth/age/retries/dead letters, job durations, attempt states, webhook lag/failures, GitHub rate-limit remaining, integration/review durations, SSE connections. Export in a standard format if a metrics endpoint is added; Prometheus is optional, not required for self-hosting.
- `/health/live` checks process liveness only. `/health/ready` checks DB and required dependencies; degraded optional dependencies are surfaced without falsely claiming full health.
- Retention is configurable per data class. Execution events, raw payloads, logs, and test results are cleaned by policy; audit retention must not silently drop write history.

## 15. Testing requirements

| Layer | Requirements |
|---|---|
| Unit | Domain state transitions, policy rules, scope/overlap logic, redaction, schema validation, cost source rules, pure analyzers. Deterministic clock/IDs where time/ordering matters. |
| Adapter conformance | Contract suite for lifecycle, serializable handles, capability honesty, cancellation races, late events, errors, null usage. Test doubles okay here only. |
| Integration | Real PostgreSQL and real local Git repositories in isolated workspaces. GitHub HTTP boundary may be a deterministic provider fake for routine tests; verify auth/signature/pagination/rate-limit handling. Queue/outbox lease and crash recovery use the real DB implementation. |
| End-to-end | Playwright against composed services: setup, repo sync, register agent, task run with a test agent fixture, overlap detection, PR assessment, conflict, CI failure, approval, audit. Test-only fixture provider must be clearly labeled and never shipped as a real integration. |
| Live verification | Opt-in `pnpm test:live` against a dedicated GitHub test repo and real provider accounts. Records provider/version, permissions, scenario, and redacted result. Required as release evidence but not default CI. |
| Chaos/recovery | Kill worker during job/agent run; expire lease; duplicate webhook; out-of-order/missed webhook; GitHub 429/5xx/timeouts; DB restart/failure; object storage outage; malformed provider output; cancellation vs completion race; stale worker completion fencing; interrupted Git operation; concurrent scheduling. Assert explicit states and no lost committed data. |
| Security | Route/job authorization matrix, cross-org/cross-repo IDOR, webhook spoofing, approval replay after SHA change, secret canary leakage, prompt injection through repo/issue/PR/log/comment, agent tool/credential overreach, XSS from PR/repo content, CSRF, SSRF, path traversal, tenant isolation. Container tests for isolation. |
| AI evaluation | Versioned labeled fixtures for CI failure classification and review findings; report top-1/accuracy, false positives, calibration, and "unknown". Keep separate from deterministic unit tests; prompt/model changes require evaluation. |

Rules:

- No feature is complete without tests for its success, failure, permission, and concurrent/retry behavior where relevant.
- Tests must not depend on the public internet or real credentials unless they are explicitly live tests. CI must stay deterministic.
- Flaky tests are defects. Track, quarantine with a linked issue, and never silently retry to green without recording it.
- A numeric coverage threshold may be added after baseline, but it never replaces required scenario tests.
- Every bug fix includes a regression test.

## 16. Delivery, migrations, and operations

- CI (GitHub Actions for this repository) runs install with frozen lockfile, lint, typecheck, unit, build, integration with PostgreSQL service, E2E, and security/dependency checks. Actions are pinned and permissions minimal.
- Migrations are committed SQL generated/reviewed through `packages/db`, tested from an empty database and from the previous release schema. Use expand/contract: add compatible columns/tables, backfill, switch reads/writes, remove later. Destructive migration requires explicit review and a rollback/restore plan.
- Backup: PostgreSQL base backup/dumps plus object storage backup; document retention and a tested restore. Compose self-host docs provide a simple pg_dump/restore path. Do not claim HA for single-node MVP.
- Container images are versioned and immutable by digest/tag release; app version is exposed in `/api/v1/meta` and logs.
- `docs/TODO.md`, `docs/tech-debt.md`, and `docs/roadmap.md` are created in Phase 0 and updated at each milestone.
- No outbound telemetry by default. Any future telemetry is opt-in and documented.

## 17. Phase 0 technical spikes and ADRs

Phase 0 MUST produce ADRs or explicit deferrals for:

1. **Provider integrations:** Claude Code, Codex, OpenCode official non-interactive interfaces; authentication; cancellation/pause/resume truth; event/stream support; usage/cost availability; worktree behavior; no-push execution; supported versions and sandbox assumptions. A capability matrix backed by documentation and, where possible, a safe verified probe.
2. **GitHub App:** minimum permissions, installation token downscoping to repo + permissions, webhook events/signature, branch protection/ruleset access, rate-limit behavior, test repo setup.
3. **Workspace/tooling:** Node LTS pin, pnpm, Next.js/React, API framework, Drizzle/migrations, auth library, queue library vs PostgreSQL semantics, SSE implementation.
4. **Runner isolation:** container runtime, filesystem mounts, network policy, non-root operation, log capture, secret injection, resource limits, Windows/macOS dev experience.
5. **Object storage:** filesystem adapter behavior and S3-compatible provider; encryption-at-rest expectations for self-host.
6. **Model gateway:** supported API providers, structured output approach, credential storage, prompt/version tracking, evaluation harness, default behavior when unconfigured.
7. **Plugin/marketplace trust model:** deferred design prerequisite for V3; document minimum capability manifest and isolation needs before accepting third-party code.
8. **Threat model:** assets, actors, trust boundaries, abuse cases, mitigations, and test mapping for MVP flows.
9. **MVP tickets and evaluation datasets:** vertical slices with acceptance criteria; versioned CI/review fixtures and baseline metrics.

Open technical decisions block only their dependent feature. Build the port/contract and deterministic core behind it when safe, but never fake the integration or mark it verified.

## 18. Out of scope for MVP implementation

- Microservices, message broker/Kafka, mandatory Redis, Kubernetes deployment, or HA guarantees.
- In-process untrusted plugin loading.
- Automatic merge, production deployment, destructive Git automation, or bypass of GitHub protections.
- Automatic conflict resolution, integration queue, CI repair/optimization, full security scanning, repository memory, docs/release agents.
- Multi-repository scheduling, marketplace, execution replay.
- GitHub Enterprise Server, non-GitHub Git providers, non-Actions CI providers.
- Synthesized cost/pricing/usage when a provider does not expose it.
