# MAECP Architecture

**Status:** Draft architecture baseline for Phase 0. Decisions marked **Accepted** guide implementation; decisions marked **Provisional** or **Open** require an ADR before the dependent code is built.  
**Companion documents:** `plan.md` defines the product; `technical.md` defines concrete contracts and data structures.

## 1. Architectural goals

MAECP must:

- Coordinate multiple provider-specific coding agents without coupling the core to any provider.
- Run concurrent work in isolation while preserving one coherent task, ownership, and audit model.
- Survive webhook duplication, agent crashes, worker restarts, API failures, and rate limits without losing committed state or duplicating dangerous actions.
- Keep credentials, policy enforcement, and untrusted content separated from probabilistic model output.
- Reflect real system state in the dashboard and remain self-hostable with minimal infrastructure.
- Let the community add agents, Git providers, CI providers, reviewers, scanners, and notifications without modifying the core.

Primary architectural drivers are **correctness under concurrency, verifiability, security, and operability**, not maximum throughput or premature service separation.

## 2. System context

```text
                         ┌──────────────────────────────┐
                         │ Developers / administrators  │
                         └──────────────┬───────────────┘
                                        │ browser / CLI / API clients
                                        ▼
┌──────────────────────────────────────────────────────────────────────┐
│                              MAECP                                   │
│  Dashboard · REST API · SSE · CLI · Policies · Approvals · Audit     │
│  Orchestration · Tasks · GitHub · PRs · Conflicts · CI · Review      │
│  Security · Integration · Memory · Cost · Docs/Release               │
└───────┬────────────────────┬───────────────────┬─────────────────────┘
        │                    │                   │
        ▼                    ▼                   ▼
  GitHub App/API      Coding-agent CLIs/SDKs   CI providers (GitHub
  Git + PRs + CI      in isolated worktrees    Actions first)
        │                    │                   │
        └────────────────────┴─────────┬─────────┘
                                       ▼
                         Model providers (optional, through
                         a platform model gateway)
```

GitHub is the source of truth for repositories, branches, commits, PRs, reviews, checks, and workflow runs. MAECP is the source of truth for tasks, ownership, attempts, policy decisions, assessments, findings, approvals, and orchestration history. When the two disagree, MAECP reconciles and surfaces the discrepancy; it does not assume its cached copy wins.

## 3. Container view

MVP is a **modular monolith with separate runtime processes**:

```text
┌──────────────┐      REST / SSE      ┌─────────────────────────┐
│  Web app     │ ───────────────────► │  API process            │
│  Next.js     │ ◄─────────────────── │  auth · REST · webhooks │
└──────────────┘                      │  SSE · command intake   │
                                      └───────┬─────────┬───────┘
                                              │         │
                                       SQL    │         │ enqueue jobs
                                              ▼         ▼
┌──────────────────────────────────────┐  ┌──────────────────────┐
│ PostgreSQL                           │◄─│  Worker process(es)  │
│ system of record · queue · outbox    │  │  scheduler · handlers│
└──────────────────────────────────────┘  │  GitHub sync · PR/CI │
                                              │  review · runner port│
                                              └──────┬───────────────┘
                                                     │
                                              ┌──────▼───────────────┐
                                              │ Runner boundary      │
                                              │ local trusted OR     │
                                              │ container isolation  │
                                              └──────┬───────────────┘
                                                     │ subprocess / exec
                                              ┌──────▼───────────────┐
                                              │ Coding-agent adapter │
                                              │ + agent process      │
                                              └──────────────────────┘

Object storage (local filesystem adapter for dev; S3-compatible for production):
redacted logs, patches, diffs, larger artifacts.
```

### Runtime processes

- **Web app:** renders the dashboard and talks only to the API. It holds no business rules, database credentials, GitHub credentials, or policy decisions. It subscribes to API streams and reconnects safely.
- **API:** authenticates users and API clients, authorizes every organization/repository request, serves REST endpoints and SSE, verifies and deduplicates webhooks, and accepts commands. It must not run long agent tasks, CI analysis, or bulk sync work inside a request. Commands change state and enqueue jobs atomically where required.
- **Worker:** claims durable jobs, runs scheduler ticks, processes GitHub sync and webhooks, analyzes PRs, runs review/CI/conflict/integration jobs, manages attempts, and calls the runner boundary. Scheduling can run in the worker under a leader lease; it is not a separate service in MVP.
- **Runner:** an isolation boundary used by workers to start coding-agent processes in a prepared worktree. It is a module/port at MVP, with a local-process implementation for trusted development and a container implementation for production guidance. It is not a separate network service until scale or isolation requirements justify it.
- **PostgreSQL:** the transactional system of record, durable job queue, and transactional outbox in the baseline. Redis is not required for the MVP and is introduced only after a measured need.
- **Object storage:** stores large or binary artifacts such as redacted raw logs, diffs/patches beyond inline limits, and test artifacts. Metadata and object references stay in PostgreSQL. A filesystem adapter supports local self-hosting; an S3-compatible adapter supports production.

### Why not microservices now

The modules share one domain, one transaction boundary, and one audit model. Splitting them early would add network failures, distributed transactions, deployment overhead, and cross-service security tokens without evidence that independent scaling is needed. Module boundaries are enforced in code and by data ownership. A component can become a separate service later only when measured load, isolation, or reliability requires it and an ADR records the change.

## 4. Two kinds of agents

| | Coding worker agent | Platform agent |
|---|---|---|
| Examples | Claude Code, Codex, OpenCode | GitHub Intelligence, PR Manager, Conflict Manager, CI Intelligence, Reviewers, Security, Integration, Memory, Cost |
| Runs | As an external process in an isolated worktree through an adapter | Inside MAECP worker/API modules as jobs and deterministic services |
| Produces | Code changes, commits, logs, usage where exposed | Assessments, findings, ownership decisions, proposals, plans, reports |
| Trust | Untrusted workload; no ambient credentials; scope checked afterward | Trusted platform code, but any model output it uses is untrusted until validated |
| Authority | Never approves, merges, deploys, or widens its own scope | Enforces policy deterministically; proposes or performs only authorized actions |

Platform agents may call a **model gateway** for language reasoning (for example, summarizing a diff). The gateway is independent of the coding-agent adapter that authored the change, so review does not depend on the author's own agent. A model response is an input to a typed validator and policy check, never a direct command.

## 5. Component responsibilities

| Component | Owns | Does not own |
|---|---|---|
| Identity and access | Organizations, users, roles, sessions, API tokens, org scoping | Repository permissions, agent credentials |
| Policy and approval | Autonomy rules, forbidden actions, approval requests/decisions, revision binding, pre-action recheck | Model prompts, GitHub protection settings |
| Orchestration | Agent providers/instances, capabilities, health, attempts, leases, retries, timeouts, usage capture | Task product semantics, provider internals outside adapters |
| Task manager | Tasks, dependencies, scope, ownership records, planning context, overlap/duplicate flags, assignment history | Executing agents, merging code |
| GitHub intelligence | Installation, tokens, sync/reconciliation, webhook inbox, repository/branch/commit/PR/issue/CI mirrors, traceability links | Being the source of truth for Git state |
| PR manager | PR assessments, health breakdown, evidence, findings aggregation, authorized metadata actions | Auto-approval, auto-merge, overriding protections |
| Conflict manager | Conflict/overlap detection, classification, candidate resolutions in isolated workspaces, integration queue/runs (V2) | Semantic product decisions, direct protected-branch writes |
| CI intelligence | Workflow/run/job/step mirror, failure evidence, classification, flaky history, optimization baselines/measurements, repair proposals | CI provider itself, retrying deterministic failures |
| Review and quality | Scoped independent review, finding schema, dedupe, publication policy | Being the final approval, suppressing required human checks |
| Security | Platform credential isolation and scans; V2 repository findings and dependency/security review | Guaranteeing a repository is secure |
| Integration | V2 integration runs, combined validation, failure routing, integration evidence | Promoting directly to protected branches |
| Memory/context | Versioned repository/task/execution context and provenance | Treating agent-written text as trusted authority |
| Cost/performance | Usage and cost records with source labels, outcome metrics, budgets, comparisons | Fabricating missing data |
| Docs/release | V2 documentation drift proposals, changelog/release-readiness drafts | Unauthorized production releases |
| Observability | Structured logs, correlation IDs, metrics, audit trail, health | Storing secrets or raw unredacted payloads |

Each component owns its tables/records. Cross-component changes go through application services or versioned events, not direct writes into another component's data.

## 6. Dependency rules and module boundaries

The implementation is a TypeScript workspace with layered dependencies:

```text
Apps and adapters (web, api, worker, CLI, provider adapters, infrastructure adapters)
        │ depend on
Application services and use cases (orchestration, scheduling, review, policy, ...)
        │ depend on
Domain model (entities, value objects, state machines, pure policy rules, contracts)
        │ depends on nothing infrastructure-specific
```

Rules:

1. Domain code does not import database, HTTP, GitHub, queue, storage, or provider SDKs.
2. Application services define **ports** for GitHub, Git, queue, object storage, clock, runner, model gateway, scanners, and notification. Infrastructure adapters implement them.
3. GitHub, coding-agent, CI, storage, and model SDK usage stays in adapters. Core modules never branch on a provider name except through declared capabilities.
4. Web imports API client/contract schemas, not server modules or the database.
5. Only the composition root selects concrete adapters and injects them.
6. Background handlers call the same application services as API commands; they do not duplicate business rules.
7. Events crossing a module boundary are versioned, typed, redacted where needed, and idempotent to consume.

`technical.md` fixes the workspace layout and package edges.

## 7. Core flows

### 7.1 Webhook ingestion and reconciliation

1. GitHub sends a signed webhook to the API.
2. API verifies the signature against the raw body, enforces size limits, records a delivery record keyed by provider delivery ID, and responds quickly.
3. Signature failures are rejected and audited. Duplicate delivery IDs do not enqueue a second state change.
4. In one transaction, the inbox record and an outbox event/job are persisted. The worker processes the event asynchronously.
5. Handler validates schema/version, applies idempotent changes, enqueues follow-up analysis when relevant, and records the result.
6. Failed handlers retry with bounded exponential backoff and jitter, then move to a dead-letter state with an operator-visible error.
7. Deletes, missed webhooks, and ambiguous ordering reconcile through periodic or targeted GitHub sync using ETags/conditional requests and authoritative fetches. Webhook payloads are hints; canonical resource fetches fill gaps.
8. State changes append audit/activity records. SSE clients receive a redacted event or a refresh hint.

A webhook is never trusted to authorize an action or to prove an actor's identity beyond what the verified provider event supports.

### 7.2 Task to agent attempt to PR

```text
Create/import task
  → confirm repository, acceptance criteria, declared scope
  → analyze dependencies and active ownership
  → scheduler selects eligible agent/instance (capability, availability, health, limits)
  → transaction: create attempt + exclusive ownership grant + enqueue execution job
  → worker acquires job lease, prepares isolated worktree at recorded base SHA
  → runner starts adapter + agent with task-scoped environment, no GitHub push credential
  → adapter streams/polls status and records execution events, heartbeats, usage where exposed
  → agent exits, is cancelled, times out, or becomes stale
  → worker captures worktree state, changed files, commits, outputs, and error
  → platform verifies scope and allowed changes; flags deviations
  → platform creates commits if needed and pushes a platform-owned branch via a short-lived,
    repository-scoped GitHub token; opens/updates the PR with traceability
  → PR analysis, independent review, conflict checks, and CI monitoring enqueue
  → attempt ends with an explicit outcome and the attempt/branch/PR links remain
```

Details:

- **The platform owns final Git writes.** Coding agents receive no GitHub write credentials by default. They may make local commits and run local Git commands in their worktree; the platform records and preserves those commits, then handles push and PR operations. Provider credentials needed to call the model are task-scoped and never reused across agents.
- **Commit attribution is stored as data.** MAECP records the task, attempt, agent instance, provider, branch, base SHA, head SHA, and PR. Commit trailers may aid humans but are not the sole source of traceability.
- **Success is verified, not inferred.** A zero exit code does not mean a PR is valid. Scope, tests where configured, and policy checks happen before push or shortly after as explicit states.
- **Interruption is explicit.** If a worker dies, its job lease expires. Recovery inspects persisted attempt state, the worktree, and any branch/PR before deciding whether to mark interrupted, reconcile, or safely re-queue. An attempt that may have caused external side effects is never blindly launched twice.
- **Cancellation is best effort with truthful state.** Where the provider supports cancellation, the adapter requests it and confirms termination. If it cannot be confirmed, the attempt becomes "cancellation requested" or "interrupted/unknown", not "cancelled". Late output cannot overwrite a terminal outcome; it is retained as evidence.

### 7.3 PR intelligence and independent review

PR sync/upsert triggers an assessment tied to the current head/base SHAs and a version of the analysis logic/context. Results are cached for those inputs and recomputed when they change or a relevant event arrives. Health/risk is an explainable set of component scores, not one opaque number.

Independent review runs after PR creation. It uses its own adapter/model configuration, receives the diff plus scoped repository context, and returns structured candidate findings. The platform validates schema, checks file/line existence against the recorded revision, deduplicates, filters by policy/confidence, and stores/publicizes only evidence-bearing findings. If the head SHA changes during review, findings are stale and must not be shown as current.

Findings never approve a PR. Required human and GitHub checks remain authoritative.

### 7.4 Conflict detection and resolution

- **Detection facts:** GitHub mergeability when available, plus a local isolated merge check against the recorded base SHA using the repository mirror. Direct conflicts are facts and reference exact SHAs/files.
- **Overlap signals:** PR file sets, task declared scope, ownership records, and (V2) dependency/API/config/schema analysis. These are coordination signals, not proof of semantic conflict.
- **Classification:** direct/modify-delete/add-add vs dependency/migration/API/architecture risk. Classification includes evidence and confidence; unknown is allowed.
- **Prevention:** scheduler checks claims before an attempt starts. Claims are time-bounded leases tied to tasks, not filesystem locks. The agent's actual diff is checked afterward.
- **Resolution (V2):** each candidate resolution runs in a disposable workspace. The resolver identifies both sides' intent, relevant tests, and docs, then proposes a patch. Validation includes targeted tests, broader regression tests, and checks that both sides' required tests/behaviors remain. The resolution record includes candidate patches, rationale, validation evidence, and original SHAs. Ambiguity or conflicting requirements stop as `needs_human`.
- **Push authority:** a validated resolution may be pushed only to an authorized task/PR branch under policy. It is never pushed directly to a protected branch.

The platform cannot prove semantic correctness. It can require evidence and stop when evidence is missing.

### 7.5 Integration queue (V2)

Selected PRs/tasks are combined in a disposable integration workspace at a recorded base SHA. Results are keyed by base SHA plus the set/order/head SHAs of included changes, so moving any input invalidates the run. A failure identifies the combination and, when possible, the responsible change by comparing incremental runs. Integration never promotes directly to a protected branch; a human/policy decision is still required for merge.

### 7.6 CI failure intelligence

CI run completion webhooks/sync upsert run/job/step records and test results where available. On failure, a job collects bounded, redacted log excerpts and metadata, classifies the failure, links evidence, and records a diagnosis with confidence. Deterministic categories are marked non-retryable by policy. Retry decisions are explicit and bounded. A repair (V2) is a normal task/attempt that produces a proposed PR, not a direct edit.

Optimization uses a separate workflow: record baseline for a defined workflow/commit range, identify bottleneck, propose a diff, validate without weakening required checks, run a comparable measurement, store before/after and variance, and label the result. No recommendation is displayed as an achieved improvement before measurement.

## 8. Scheduling, scope, and ownership

Ownership is a coordination mechanism, not a security boundary.

1. A task records a **declared scope** (paths/globs/components) and optional constraints. Predictions may be auto-suggested but become active only when accepted by the task owner or policy.
2. An **ownership claim** covers a path pattern/component, task, attempt/agent, mode (`exclusive` or `shared_read`), acquisition time, expiry, and release reason.
3. Before an attempt starts, the scheduler checks dependencies, agent capability/health, concurrency limits, and overlapping active claims in the same repository. Overlap results in wait, partition, or an explicit coordination decision. No hidden override.
4. Claims are leased and renewed by the owning worker. Expired claims are released after reconciliation; an orphaned agent process cannot be assumed stopped just because its claim expired.
5. After execution, actual changed files are compared with declared/approved scope. Out-of-scope changes block or flag platform push according to policy; they are not silently accepted.
6. Prediction quality is measured. False confidence is worse than admitting the scope is unknown.

The system cannot prevent an untrusted process from touching shared paths if isolation is broken. Isolation (separate worktree/container) and minimal mounts are what make ownership meaningful; checks after execution catch deviations.

## 9. Data and consistency architecture

### System of record

- **PostgreSQL:** organizations, users, policies, approvals, audit, repositories, installations, agent registry, tasks, dependencies, claims, attempts, events, PR assessments, findings, CI records, integration/conflict records, usage/cost records, context versions.
- **GitHub:** source repositories, refs, commits, PRs/reviews, checks, Actions workflow state. MAECP stores mirror rows for querying and correlation but reconciles them. It does not treat GitHub as storage for tasks or policy.
- **Object storage:** byte content too large or unsuitable for Postgres (redacted logs, patches, artifacts), addressed by immutable-ish keys with checksums and metadata in Postgres.
- **Coding agent and provider systems:** actual execution, model usage, provider-side sessions. MAECP stores what adapters can reliably observe and labels unknown data.

### Consistency model

- State transitions for an aggregate happen in a database transaction with explicit constraints (for example, at most one active primary attempt for a task; one active claim for an exclusive path/task combination).
- Domain change + outbox event/command are committed atomically. Delivery to jobs or SSE is at least once; consumers are idempotent.
- External calls (GitHub, provider, runner) are not held inside long database transactions. Record intent, perform the call with an idempotency key or guarded state, then record the confirmed outcome. On uncertain outcome, reconcile the external system before retrying.
- Jobs use leases/heartbeats, bounded attempts, exponential backoff with jitter, and dead-letter states. A dead letter is visible and recoverable, never a silent drop.
- Optimistic concurrency (version/updated_at checks) prevents lost updates on user-edited records. Revision-specific analysis is keyed by SHA and analysis version.
- Audit records are append-only. Corrections add new records; they do not rewrite history.

Database details, constraints, tables, and state machines are in `technical.md`.

## 10. Security architecture

### Trust zones and boundaries

```text
Trusted control plane: API, worker code, PostgreSQL, policy engine, credential store
        │
        ├── Less-trusted execution: runner + external coding agent, minimal mounts/tokens
        │
        ├── External data: GitHub payloads, repo files, issues, PR comments, logs, web pages
        │
        └── Probabilistic output: model completions from review/reasoning gateway
```

- **Browser/API clients** are untrusted input sources. Authenticate sessions/API tokens; authorize every object by organization and repository; validate schemas; apply rate limits and CSRF protections.
- **Coding agents** are untrusted workloads. Run with a task-scoped worktree, scrubbed environment, resource/time limits, no host secrets, no container socket, no ambient network credentials, and default no GitHub write access. Production guidance requires container isolation. Local subprocess mode is explicitly a trusted development mode.
- **GitHub/web/CI content** is untrusted data. It may contain prompt injection. Agents and model calls receive it inside explicit data boundaries and with no extra tool authority. It never changes platform instructions, target repository, policy, or credentials.
- **Model output** is untrusted proposal. Validate structure, ground file/line evidence against the recorded revision, enforce policy, and require approvals outside the model.
- **Credentials** live encrypted in the control plane with versioned keys. Access is just-in-time, least-privilege, short-lived, repository/task-scoped where possible, and never logged. A GitHub token for the platform is never placed in the agent process environment.
- **Approvals** bind actor, action, subject, SHA/revision, policy version, and expiry. Immediately before a sensitive write, the executor rechecks policy, current revision, and approval. Changed code invalidates prior approval.
- **Platform protections** are never bypassed: branch protection, required reviews/checks, CODEOWNERS, and rulesets are inputs to policy, not obstacles.

### Security enforcement points

- API authn/authz middleware and per-handler object authorization.
- Organization scoping on every query/mutation and isolation tests.
- Webhook signature verification and payload validation.
- Policy engine before any action; a central action executor for sensitive GitHub/Git writes where approvals, idempotency, auditing, and rechecks cannot be skipped.
- Runner isolation and secret injection only for the provider call.
- Redaction before persistence/display of logs/events/findings.
- Audit event for every write action and policy decision.

A detailed threat model and security test matrix are Phase 0 outputs and are summarized in `technical.md`.

## 11. Reliability, failure, and recovery model

| Failure | Required behavior |
|---|---|
| Duplicate/misordered webhook | Dedupe by delivery ID; fetch canonical state; converging sync; no duplicate side effects |
| GitHub rate limit/secondary limit | Respect headers, back off, coalesce requests, queue sync, surface degraded freshness; never spin |
| Agent crash/timeout/hang | Heartbeats and deadline detect; adapter cancels if possible; preserve partial logs/worktree; explicit failed/timed-out/interrupted outcome; bounded retry only if safe |
| Worker crash/restart | Job lease expires; another worker recovers; attempt state reconciled from DB/worktree/external before any retry; already-committed state survives |
| Database interruption | Process fails health/readiness, stops claiming new work, retries/backs off; no in-memory-only task state |
| Object storage failure | Metadata stays consistent; log/artifact capture marked degraded or fails explicitly; never silently drop required evidence |
| GitHub API partial failure | Idempotent retries/reconciliation; guarded branch/PR operations; never assume a failed request did nothing |
| Ambiguous external write outcome | Record unknown/pending, reconcile before retry; do not duplicate PRs, comments, pushes, or approvals |
| Poison job/bad payload | Bounded attempts then dead letter with reason; operator visibility; no infinite loop |
| Model/provider outage | Deterministic features continue where possible; AI-dependent analysis becomes queued/degraded/skipped honestly; no faked results |

Operational requirements: readiness/liveness checks, graceful shutdown that stops claiming jobs and finishes or releases leases safely, correlation IDs propagated across API/job/agent events, structured logs with redaction, and documented backup/restore with a tested restore procedure.

## 12. Deployment and scaling

### MVP self-host reference

- Docker Compose: web, API, worker, PostgreSQL, optional object-store container or local volume. A reverse proxy/TLS termination is documented; not required for localhost.
- Single-node deployment is the supported reference. Data durability relies on Postgres backups and object-store backups/volume snapshots. This is not an HA claim.
- Production guidance: container runner isolation; Postgres with backups/PITR; S3-compatible object storage; worker replicas; a reverse proxy with HTTPS; secrets supplied from environment/secret manager and encrypted at rest.

### Scaling path

- Scale API replicas behind a load balancer (stateless except signed sessions/cookies and SSE connections).
- Scale workers by queue/role with DB leases. Scheduler runs under leader election/lease to avoid duplicate ticks; idempotent work remains safe if duplicated.
- Runner can move to dedicated hosts/services for stronger isolation and capacity without changing core contracts.
- PostgreSQL read replicas/partitioning/retention are introduced only with measured need. Redis may be introduced for ephemeral caching or coordination when justified, never as the only record of required state.
- SSE scaling can use Postgres notifications or polling of an event cursor; add a broker only if needed.

## 13. Extensibility

Required extension surfaces: coding agents, Git providers, CI providers, review agents, security scanners, notification providers, and automation triggers.

- **Ports and registries:** each surface has a versioned contract, capability metadata, and a conformance suite. Adapters self-register through a manifest/composition root without editing the orchestrator.
- **Trusted in-process adapters first:** built-in adapters and approved plugins may run in-process at MVP/V2. Third-party arbitrary code is not loaded in-process without a capability/permission model.
- **Marketplace (V3):** packages declare identity, version, compatible core version, capabilities, required permissions, and entry points. Installation is explicit; permission grants are reviewed; secrets are scoped; supply-chain provenance/signature and isolation requirements are defined before any third-party execution. A marketplace listing is not a trust endorsement.
- **No provider leakage:** constants, status names, and quirks of a provider stay inside its adapter and mapping layer.

## 14. Architecture decisions

The ADR log lives in `docs/adr/` once Phase 0 creates it. This table is the current index; details and alternatives are recorded in the ADR and in `technical.md` where applicable.

| ID | Decision | Status |
|---|---|---|
| ADR-001 | Modular monolith with separate web, API, and worker processes; no microservices at MVP | Accepted |
| ADR-002 | Coding agents integrate through capability-aware adapters; core never depends on a provider | Accepted |
| ADR-003 | One isolated worktree per attempt; platform performs authorized GitHub writes; agents get no default push credentials | Accepted |
| ADR-004 | PostgreSQL is system of record and baseline durable queue/outbox; Redis optional, not required at MVP | Accepted; queue library ADR pending |
| ADR-005 | GitHub owns Git/PR/CI truth; MAECP owns tasks, ownership, policy, assessments, and audit; reconcile discrepancies | Accepted |
| ADR-006 | Deterministic policy engine outside models enforces permissions, scope, approvals, and forbidden actions | Accepted |
| ADR-007 | Repository/agent/model content is untrusted data; model output is untrusted proposal | Accepted |
| ADR-008 | REST for commands/queries and SSE for server-to-client dashboard updates; no WebSocket at MVP unless a verified need appears | Provisional |
| ADR-009 | Toolchain baseline: TypeScript, Next.js web, Node worker/API, PostgreSQL, object-storage port with local/S3 adapters | Provisional; Phase 0 ADRs required |
| ADR-010 | Local subprocess runner is trusted dev mode only; container isolation required for production guidance | Accepted direction; runtime ADR open |
| ADR-011 | Platform reasoning uses a separate model gateway/adapter, never the authoring agent as sole reviewer | Accepted direction; providers/defaults open |
| ADR-012 | Third-party plugins execute only under an explicit capability/permission and isolation model | Deferred to V3 design; open |

## 15. Explicit architecture non-goals for MVP

- No event-sourcing rewrite of all state; selective append-only history plus current-state tables.
- No distributed transaction across GitHub and Postgres; use intent, idempotency, and reconciliation.
- No microservice split, Kubernetes requirement, Kafka/RabbitMQ, or Redis dependency for basic self-hosting.
- No in-process execution of untrusted community plugins.
- No autonomous merge, deployment, or protected-branch modification.
- No multi-repository scheduling or cross-repo dependency resolution until V3.
- No claim of sandbox security for the local runner mode.
