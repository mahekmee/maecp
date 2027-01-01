# MAECP

**Self-hosted control plane for AI coding agents across GitHub repositories.**

Agents propose. Policy decides. Humans approve. MAECP executes.

MAECP coordinates multiple AI coding agents through policy, approvals, audit, and isolated execution boundaries. It is **not** a coding agent and is **not** tied to a single model/provider.

> **Status notice (evidence-based):** MAECP has deterministic local kernels and tests. Live PostgreSQL, GitHub App, Docker/runner, and end-to-end self-hosted flows are **not verified** in this environment. See [Status](#status).

## How it works

Target operating model (Outrunner-inspired clarity, MAECP governance model):

1. **Assign** — A task is created from GitHub/CLI/API context for a specific tenant/repo/scope.
   - *Verified (deterministic):* policy/input schemas and route/store kernels exist in parts.
   - *Unverified / not built:* full authenticated task API wiring and end-to-end task intake.
2. **Run in an isolated workspace** — An untrusted agent runs against a leased workspace with explicit limits; GitHub write credentials are not meant to be ambient.
   - *Verified (deterministic):* queue/lease state-machine spec (`packages/queue`) and hardened runner container specs (`packages/runner`).
   - *Unverified / not built:* durable PostgreSQL queue/lease runtime, real runner execution on Docker/Podman, hostile-fixture isolation proof.
3. **Review & approve** — Humans review diffs/checks/audit evidence. Approval is bound to the exact action, subject, revision, and policy version before MAECP performs a controlled GitHub action (e.g. PR create/update).
   - *Verified (deterministic):* policy engine, governance store/kernel, auth-injected governance route module, redacted audit events.
   - *Unverified / not built:* mounted authenticated API wiring, live DB persistence, real GitHub PR/checks round-trip, approval UI.

```text
[Deterministic kernels verified locally; live integrations unverified]

GitHub webhooks / API
        |
        v
API / Control Plane
  - HMAC + raw-body webhook verification + dedupe
  - default-deny policy
  - human approval (exact action + subject + revision + policy version)
  - separation of duties + atomic single-use consume
  - redacted audit events
        |                         |
        v                         v
PostgreSQL (schema/store kernels) Queue / leases (state-machine spec)
        \                         /
         \                       v
          \--------> Runner / isolated workspace (specs)
                          |
                    untrusted AI coding agents
                          |
                          v
                 GitHub PR / checks (target; not live-verified)
```

## Safety

MAECP's design goal is to make agent actions governable by code, not by prompt:

- **Default deny.** Policy evaluation fails closed; risky actions require explicit allow/approval.
- **Human approval gates.** Approvals are bound to exact action + subject + revision + policy version.
- **Separation of duties.** Requesters cannot decide their own approvals; approval consume is atomic/single-use.
- **Tenant isolation.** Store operations are org-scoped; webhook tenant identity is resolved from trusted repository mapping, not payload fields.
- **Untrusted agents.** Agents/providers are treated as untrusted workers behind explicit contracts and isolation boundaries.
- **Auditable.** Security-relevant decisions emit redacted audit events (no secret/token leakage).
- **No autonomous merge/deploy.** No auto-merge/deploy path in verified kernels; GitHub protection rules are not bypassed by design.
- **No fake capability claims.** Mock/conformance tests are not live provider verification.

## Status

Evidence snapshot (local, 2026-12-31): `pnpm typecheck` exit 0; `pnpm test` exit 0 (**12 files, 246 tests passed**). No live PostgreSQL/GitHub/Docker verification.

| Area | Status | Notes |
|---|---|---|
| Agent contract conformance (`packages/agents-core`) | Verified (deterministic) | Mock conformance tests only; no live provider claims. |
| Crypto (`packages/crypto`) | Verified (deterministic) | HMAC/timing-safe/redaction primitives tested. |
| Policy engine (`packages/policy`) | Verified (deterministic) | Default-deny/path/approval evaluation tested. |
| GitHub webhook boundary (`packages/github`, `apps/api/routes/webhooks.ts`) | Verified (deterministic) | Raw-body HMAC, dedupe kernel, tenant resolution, redacted audit; tested with injected doubles. |
| Queue/lease spec (`packages/queue`) | Verified (deterministic) | State-machine/spec tests; no durable runtime. |
| Runner isolation specs (`packages/runner`) | Verified (deterministic) | Container spec helpers; no real Docker/Podman execution. |
| DB schema/store kernels (`packages/db`) | Verified (deterministic) | Webhook + governance kernels tested; lazy DB export. Drizzle adapters typechecked, not live-verified. |
| Governance HTTP boundary (`apps/api/routes/governance.ts`) | Verified (deterministic) | Auth-injected, Zod-validated, not mounted. |
| SQL migration (`packages/db/migrations/002_governance_policies_and_approvals.sql`) | Unverified / blocked | Drafted expand-only migration; not applied. |
| API baseline (`apps/api`) | Partially verified / blocked | Non-`tasks` routes/tests typecheck; legacy routes are explicit 501 stubs. `apps/api/routes/tasks.ts` is pre-existing unowned/dirty and blocks mounting/composition-root baseline. |
| Live PostgreSQL integration | Unverified / blocked | No DB instance/migration/concurrency proof. |
| Live GitHub App integration | Unverified / blocked | No real credentials/webhook delivery round-trip. |
| Real runner / Docker / Compose self-host | Unverified / blocked | No runtime verification; compose/readiness gaps remain. |
| Dashboard (`apps/web`) | Not built | Directory absent/empty. |
| CLI | Not built | No CLI implementation. |

## Quick start (self-host)

Self-hosting is **not verified end-to-end** yet. For setup guidance (with known gaps), see:

- [Self-hosting: GitHub App setup](./docs/articles/self-hosting-github-app-setup.md)

Do not use real credentials in commits. Use local `.env` files only as local operator config and never print or commit them.

## Docs

- [Static site / docs UI](./site/README.md) (`site/index.html`, `site/docs.html` - static, no live backend)
- [Docs landing (source)](./docs/README.md)
- [Roadmap](./docs/roadmap.md)
- [TODO](./docs/TODO.md)
- [Tech debt](./docs/tech-debt.md)
- [ADRs](./docs/adr/index.md)

## Development

Package manager: pnpm 10.0.0.

```powershell
pnpm install --ignore-scripts
pnpm typecheck
pnpm test
```

In constrained environments, the repo has also been verified with direct Node invocation (equivalent checks):

```powershell
node --max-old-space-size=4096 .\packages\db\node_modules\typescript\bin\tsc -p tsconfig.tests.json --noEmit
node --max-old-space-size=4096 .\packages\db\node_modules\typescript\bin\tsc -p tsconfig.api.json --noEmit
node --max-old-space-size=4096 .\node_modules\vitest\vitest.mjs run --config ./vitest.config.ts packages/agents-core/tests/conformance.test.ts packages/crypto/tests packages/policy/tests packages/github/tests packages/queue/tests packages/runner/tests packages/db/tests apps/api/tests
```

## Contributing

Keep changes small, reviewable, and evidence-based. Do not claim live integrations without recorded verification. Preserve tenant isolation, least privilege, human approval, auditability, and the rule that agents do not merge/deploy or bypass GitHub protections.
