# MAECP Roadmap

**Last updated:** 2026-12-29  
**Status:** working registry, not a phase-gate decision. Product scope remains defined in `plan.md`; phase closure requires the gates in `instructions.md` §12.

## Current state (evidence-based)

| Area | State | Evidence |
|---|---|---|
| Workspace install | **Works** (lockfile committed) | `pnpm install --ignore-scripts` succeeded; `pnpm-lock.yaml` generated with pnpm 10.0.0, updated with `@types/express` and `@maecp/db` workspace links |
| Agent contract conformance | **Deterministic boundary works** | `packages/agents-core/tests/conformance.test.ts`: 12 passed (in-memory mock only) |
| Crypto / policy / GitHub webhook boundary / queue / runner spec | **Deterministic boundary works** | `pnpm typecheck` exit 0; `pnpm test` 241 passed across 10 files |
| Database layer (`packages/db`) | **Schema and store kernels verified; PostgreSQL integration pending** | 55 tables and 20 unique indexes compile under strict TypeScript; lazy `db` client; 20 schema/store-kernel tests pass (webhook delivery + governance); no live PostgreSQL instance or migration applied |
| Governance persistence (`packages/db/src/governanceStore.ts`) | **Deterministic boundary works** | Versioned org policies, server-bound approval requests, human admin/owner decisions, separation of duties, atomic consume contract, and redacted audit events; 13 deterministic tests pass; Drizzle backend typechecked but not live-verified; not wired to API routes yet |
| Webhook route (`apps/api/routes/webhooks.ts`) | **Deterministic boundary works** | Rewired to `@maecp/github`, raw-body capture registered before `express.json()`, Drizzle delivery store/tenant resolver, redacted audit sink; 8 route tests pass with injected doubles |
| Other API routes (`apps/api`) | **Partially repaired / blocked** | `index.ts` syntax/type issues fixed and legacy broken routes replaced with explicit 501 stubs; `tsconfig.api.json` typechecks all non-`tasks` API routes/tests. `apps/api/routes/tasks.ts` remains unowned/dirty and blocks `index.ts` from the baseline; no live API/DB behavior verified. |
| Dashboard (`apps/web`) | **Absent** | Directory empty; Compose `web` service cannot build |
| Docker Compose / self-hosting | **Blocked** | Build contexts, missing `build`/`start` scripts, no healthcheck, stub readiness |
| Provider adapters / live GitHub / PostgreSQL / Docker | **Unverified** | No live credentials, database instance, or container runtime verification |

## Next milestones (ordered by dependency)

1. **Finish API baseline** — **partially done**: non-`tasks` routes + API tests typecheck via `tsconfig.api.json`; `index.ts` fixed but excluded until unowned `tasks.ts` is repaired; stubbed routes still need real tenant-scoped implementations.
2. **PostgreSQL integration for webhook ingestion** — apply migrations, verify `webhook_deliveries.delivery_id` uniqueness under concurrency, and record a real delivery round-trip including audit event persistence.
3. **Policy persistence and approvals** — deterministic kernel and Drizzle backend implemented (versioned org policy storage, server-bound approval store with conditional UPDATE consume, redacted audit events for every transition/denial); remaining work is live PostgreSQL constraint/concurrency verification and API route wiring.
4. **Durable queue and runner ports** — implement the `@maecp/queue` state machine over PostgreSQL with transactional leases/fencing and a real runner that executes the `@maecp/runner` specs.
5. **GitHub App auth and sync** — App JWT / installation tokens downscoped per repository, canonical reconciliation, rate-limit handling.
6. **Self-hosting verification** — clean-checkout Compose run, real DB migration path, real readiness/healthcheck, and a recorded webhook delivery round-trip.
7. **Provider capability verification** — live adapter verification recorded per provider; never infer capabilities from mock conformance.

## Exit-criteria reminders

- No milestone is complete on code existence alone; each requires recorded commands, results, and security checks.
- Live integrations stay `[blocked]` / `[unverified]` until verified with real credentials and recorded redacted evidence.
- Phase 0 → Phase 1 transition requires explicit review of `plan.md` and the provisional ADRs.
