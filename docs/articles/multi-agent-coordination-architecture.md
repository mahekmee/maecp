# Multi-Agent Coordination Architecture

**Status of this article:** Draft explaining the intended architecture
(`architecture.md`, `technical.md`, ADRs) alongside what the repository
actually contains as inspected on 2026-12-28. Statements are labeled
intended vs. present. No live GitHub/provider integration is verified in
this environment; the article does not claim otherwise.

## Modular monolith, separate processes

MVP is a **modular monolith with separate runtime processes**, not
microservices (`architecture.md:48-92`, ADR-001 in `docs/adr/index.md:5`):

```text
Web (Next.js) ──REST/SSE──► API ──SQL──► PostgreSQL (system of record, queue, outbox)
                             │  enqueue        ▲
                             └────────► Worker ┘──► Runner boundary ──► agent process
Object storage: redacted logs/patches/artifacts; metadata stays in PostgreSQL
```

Why: modules share one domain, one transaction boundary, one audit model.
Splitting early adds network failures and distributed transactions without
evidence of independent scaling need (`architecture.md:90-92`). A component
becomes a service only with measured need and an ADR.

Two kinds of "agents" (`architecture.md:94-104`, `plan.md:85-90`): **coding
worker agents** are external tools (Claude Code, Codex, OpenCode…) running as
untrusted processes in isolated worktrees; **platform agents** are MAECP
modules (GitHub Intelligence, PR Manager, CI Intelligence, reviewers…) run
as worker jobs. Platform reasoning uses a separate model gateway — never the
authoring agent as sole reviewer of its own change.

### API / worker / runner boundaries (intended vs. present)

| Boundary | Intended contract | Present in repo |
|---|---|---|
| **Web** | Dashboard only; talks to API; holds no DB/GitHub credentials or policy (`architecture.md:83`) | `apps/web/` is empty — no web app exists yet |
| **API** | Authn/z per request, REST + SSE, webhook verify/dedupe, command intake; never runs long agent work in-request (`architecture.md:84`) | `apps/api/index.ts` + route files exist but are partially stubs (multiple "coming soon" 200s), import a `db` client that `packages/db/src/index.ts` does not export, use wrong relative paths (`../../packages/...` from `apps/api/routes/`), and reference an unimported `handleSyncRepo`. No SSE stream route is registered |
| **Worker** | Claims durable jobs, scheduler ticks, GitHub sync, PR/CI/review jobs, attempt lifecycle (`architecture.md:85`) | `apps/worker/src/index.ts` exists but imports `@maecp/queue`, `@maecp/runner`, `@maecp/github`, `@maecp/orchestration`, `@maecp/observability` — the queue/runner/github packages do not exist and orchestration/observability have no `src/`. The worker cannot start as written |
| **Runner** | Isolation boundary/port, not a network service at MVP: local trusted subprocess **or** container per attempt (`architecture.md:86`, `technical.md:513-518`) | No runner package. Local mode must be labeled trusted-dev-only with no isolation claim; container mode (read-only rootfs, worktree-only mounts, no host env/creds/socket, non-root, CPU/mem/PID/time limits) is production guidance — unimplemented and untested here |

Dependency rules (`architecture.md:128-151`, `technical.md:106-115`): domain
code imports no infrastructure; application services define ports (queue,
GitHub, runner, storage, model gateway…); adapters implement ports; only
composition roots (`apps/*`) wire concretes; core never branches on provider
names, only on declared capabilities. The present tree violates its own
rules in places (routes importing DB tables directly), which is debt to fix,
not architecture to describe as done.

## PostgreSQL, queue, and outbox direction

Intended (`architecture.md:87,240-254`; `technical.md:476-493`): PostgreSQL
is the system of record **and** the durable job queue **and** the
transactional outbox — Redis is not required at MVP. Domain change + outbox
event commit in one transaction; delivery is at-least-once; consumers are
idempotent. Jobs carry unique idempotency keys, leases with fencing tokens
(`FOR UPDATE SKIP LOCKED` claiming), bounded exponential backoff with jitter
for transient failures only, and visible dead letters. External calls are
never held inside DB transactions; uncertain outcomes reconcile before
retry. Audit records are append-only.

Present: schema drafts define `outbox_events`, `webhook_deliveries`, and
`idempotency_keys` tables (`packages/db/src/index.ts:900-944`) and the SQL
migration mirrors parts of this, but there is no queue/outbox implementation
package, and the TS schema and SQL migration have drifted. Direction =
design + schema draft, not a running dispatcher.

## Capability honesty

Adapters implement a capability-aware contract (`technical.md:397-472`):
support is `native | partial | unsupported | unknown`; `unknown` ≠
`unsupported`; pause/resume methods exist only when support is
native/partial; calling an unsupported operation fails with
`unsupported_capability`; usage/cost are nullable with explicit source
labels. A conformance kit must pass per adapter, and live verification is a
separate, opt-in, recorded step (`technical.md:470`, `instructions.md:108-109`).

Present state, stated plainly:

- Claude Code and Codex adapters are self-described skeletons
  (`packages/adapters/claude-code/src/index.ts:78-81`,
  `packages/adapters/codex/src/index.ts:78-81`): `executeTask` launches
  nothing, `getStatus` returns `completed` with `headSha: "placeholder-sha"`,
  health returns healthy unconditionally, and `getUsage` returns a
  placeholder cost of `0.01` labeled `provider_reported` — invented cost data
  that violates the project's own honesty rules. These must be fixed (return
  `unknown`/unsupported or real data) before any capability claim.
- The OpenCode adapter shells out via `execSync` with invented CLI flags,
  spreads the full host `process.env` into the child (contradicting its own
  allowlist comment), and reports capabilities inconsistently between
  `connect()` and `getCapabilities()` (e.g. usage `exact` vs `none`;
  `streamingEvents: "none"` is not a valid support value).
- A conformance kit function and a mock-adapter test exist under
  `packages/agents-core/` (working-tree changes were in flight during
  inspection), but the kit calls async adapter methods without `await` in
  places and the test imports a wrong relative contracts path — and in any
  case a mock-based conformance pass proves contract shape only, never a
  live provider. No live verification records were found.

## Ownership and leases

Intended (`architecture.md:225-236`; `technical.md:217,486-493`): a task
declares scope (paths/globs/components); before an attempt starts, the
scheduler — under a per-repository scheduling lock — checks dependencies,
capability/health, concurrency limits, and active **ownership claims**
(time-bounded leases: pattern, task/attempt, `exclusive` | `shared_read`,
expiry, release reason). Overlap means wait, partition, or an explicit
coordination decision — never a silent override. After execution, the actual
diff is compared to declared scope; out-of-scope changes block/flag publish
under policy. Claims are coordination, **not** a security boundary; isolation
is what makes them meaningful, and claim expiry alone does not prove an
orphan process stopped.

Present: claim/scope/overlap tables exist in schema drafts, but no scheduler
or claim logic was found (the orchestration package is README-only), and the
task-run route creates attempts without ownership checks. Concurrency
prevention is `[unimplemented]`, not a current property.

## Platform-owned Git writes — and why agents get no push credentials

Intended flow (`architecture.md:168-194`; `technical.md:503-526`): one
worktree/branch per attempt from a recorded base SHA; agents may commit
locally inside the worktree; the **platform** verifies state/scope/policy,
then pushes **non-force** to a platform-owned branch with a short-lived,
repository-scoped GitHub App installation token, and creates/updates the PR
idempotently. Attribution (task → attempt → agent → branch → base/head SHA →
PR) is stored as platform data (`commit_attributions`), not inferred from
commit trailers. A zero agent exit code is not task success.

Why no default agent GitHub credentials (`AGENTS.md:44`,
`architecture.md:272-278`, `technical.md:520-526,532-535`):

- Coding agents are untrusted workloads executing untrusted repository
  content; prompt injection via READMEs/issues/logs must not be able to
  reach a write token, host secrets, or the container socket.
- Blast radius: a leaked org-wide or long-lived token compromises every repo;
  a short-lived, repo-scoped, just-in-time platform token — never injected
  into the agent environment — confines it to one authorized operation.
- Accountability: platform pushes are policy-checked, approval-bound,
  revision-bound, idempotent, and audited before they happen; agent pushes
  would bypass scope verification and duplicate-PR guards.
- Revocability: the platform can refuse, re-verify, or stop publishing when
  scope/base movement/policy changed — impossibilities once an agent holds
  standing write access.

Present: the git package has worktree/diff helpers written with shell-string
commands (needs hardening), and `fetchRepoMirror` is an explicit placeholder
returning `null` (`packages/git/src/index.ts:456-471`). No GitHub write
client, push, or PR-creation code was found. Platform-owned writes are the
design, not a shipped capability.

## Approvals and audit

Intended (`technical.md:562-571`; `architecture.md:277-288`): a deterministic
policy engine outside any model evaluates actor/org/repo/agent/operation/
revision and returns allow / deny / require_approval. Hard prohibitions
(autonomous merge, production deploy, destructive Git, bypassing protections)
cannot be enabled by policy. Approvals bind actor, action, subject, SHA,
policy version, and expiry, and are rechecked immediately before execution —
changed code invalidates them. Every write emits an append-only audit event
(actor, action, subject, revision, correlation ID).

Present: `packages/policy/` is a README only (no engine), approvals/audit
tables exist in schema drafts, and the webhook handler attempts audit
inserts but references an undefined `req` inside helper functions and a
non-existent DB client. The guarded action executor described in
`technical.md:548-550` does not exist yet.

## Webhook reconciliation

Intended (`architecture.md:155-166`; `technical.md:537-544`): verify
`X-Hub-Signature-256` HMAC over the **raw body** with constant-time compare
before parsing; dedupe by delivery ID; persist inbox record + outbox
event/job in one transaction; worker processes asynchronously and
idempotently; payloads are hints — fetch canonical GitHub state, reconcile
misses/deletes/out-of-order delivery via checkpointed backfill; bounded
backoff, then visible dead letter. GitHub owns Git/PR/CI truth; MAECP owns
tasks/ownership/policy/audit; disagreement is surfaced, not overwritten
(`architecture.md:44`).

Present: blocked before semantics — see the setup article's troubleshooting
table (always-false signature check, missing raw body, missing
`@maecp/crypto`, missing DB client). Reconciliation/backfill is not
implemented; the sync endpoint is a stub.

## Failure behavior (intended)

Duplicate/misordered webhooks dedupe and converge; rate limits back off and
surface staleness; agent/worker crashes expire leases and reconcile to
explicit states (never blind duplicate execution); ambiguous external writes
reconcile before retry; poison jobs dead-letter visibly; model/provider
outages degrade AI features honestly (`architecture.md:292-307`). These are
requirements to build and test — chaos/recovery tests under `tests/` are
empty directories today.
