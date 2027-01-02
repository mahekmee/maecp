# MAECP Roadmap

**Last updated:** 2026-12-31  
**Status:** working registry, not a phase-gate decision. Product scope remains defined in `plan.md`; phase closure requires the gates in `instructions.md` §12.

## Current state (evidence-based)

| Area | State | Evidence |
|---|---|---|
| Workspace install | **Works** (lockfile committed) | `pnpm install --ignore-scripts` succeeded; `pnpm-lock.yaml` generated with pnpm 10.0.0, updated with `@types/express` and `@maecp/db` workspace links |
| Agent contract conformance | **Deterministic boundary works** | `packages/agents-core/tests/conformance.test.ts`: 12 passed (in-memory mock only) |
| Crypto / policy / GitHub webhook boundary / queue / runner spec | **Deterministic boundary works** | `pnpm typecheck` exit 0; `pnpm test` exit 0 (12 files, 246 tests passed, local) |
| Database layer (`packages/db`) | **Schema/store kernels verified; real-PG migration/constraint + Drizzle-runtime smoke recorded (limited)** | 55 tables/20 unique indexes compile under strict TypeScript; lazy `db` client; deterministic store-kernel tests pass. `001_initial_schema.sql` was aligned to apply on fresh PostgreSQL and to match Drizzle/store-used fields (forward-ref ordering; added missing `api_tokens`/`pr_assessments`; `webhook_deliveries` now includes `action`/`ignore_reason` + JSONB `error` + default `processing`; `audit_events.actor_id`/`subject_id` changed to TEXT). On a disposable local PostgreSQL 18.1 cluster (temp data dir, trust auth), `001` applied (exit 0), `002` applied (exit 0) and re-applied idempotently (exit 0). Direct `pg` SQL checks passed 8/8: webhook `delivery_id` unique dedupe (23505), policy `(org_id,version)` unique, single active policy slot unique, approval atomic single-use consume (first=1 second=0), wrong-revision consume blocked (0), cross-org consume blocked (0), `audit_events` accepts text actor/subject IDs. Drizzle runtime smoke (env-gated `packages/db/tests/realPostgres.integration.test.ts`, skipped by default) passed on disposable real PG: webhook store claim/dedupe/mark-processed and governance store activate/approve/atomic-consume (with real UUID user FK for `activated_by`). **Not proven:** mounted API/runtime wiring, app migration/runbook path, multi-process concurrency, or full actor-ID/contract parity under real FK constraints. |
| Governance persistence (`packages/db/src/governanceStore.ts`) | **Deterministic boundary works; real-PG constraints + Drizzle-runtime smoke proven (limited)** | Versioned org policies, server-bound approval requests, human admin/owner decisions, separation of duties, atomic consume contract, and redacted audit events; deterministic tests pass. Drizzle backend typechecked. Real-PG direct SQL proved key constraints/atomic update shape; env-gated Drizzle-runtime smoke (`packages/db/tests/realPostgres.integration.test.ts`) passed on disposable real PG for activate/approve/atomic-consume (requires real UUID user FK for `activated_by`). Not wired to API routes yet; no multi-process race proof. |
| Webhook route (`apps/api/routes/webhooks.ts`) | **Deterministic boundary works; real-PG dedupe/columns + Drizzle-runtime smoke proven (limited)** | Rewired to `@maecp/github`, raw-body capture registered before `express.json()`, Drizzle delivery store/tenant resolver, redacted audit sink; 8 route tests pass with injected doubles. Real PostgreSQL proved `webhook_deliveries.delivery_id` uniqueness and aligned columns via direct SQL; env-gated Drizzle-runtime smoke (`packages/db/tests/realPostgres.integration.test.ts`) passed for claim/dedupe/mark-processed. Full app/route runtime on real PostgreSQL and real GitHub delivery round-trip remain unverified. |
| Other API routes (`apps/api`) | **Partially repaired / blocked** | `index.ts` syntax/type issues fixed and legacy broken routes replaced with explicit 501 stubs; `tsconfig.api.json` typechecks all non-`tasks` API routes/tests. `apps/api/routes/tasks.ts` remains unowned/dirty and blocks `index.ts` from the baseline; no live API/DB behavior verified. |
| Dashboard (`apps/web`) | **Absent** | Directory empty; Compose `web` service cannot build |
| Docker Compose / self-hosting | **Blocked** | Build contexts, missing `build`/`start` scripts, no healthcheck, stub readiness |
| Provider adapters / live GitHub / PostgreSQL / Docker | **Unverified** | No live credentials, database instance, or container runtime verification |

## Next milestones (ordered by dependency)

1. **Finish API baseline** — **partially done**: non-`tasks` routes + API tests typecheck via `tsconfig.api.json`; `index.ts` fixed but excluded until unowned `tasks.ts` is repaired; stubbed routes still need real tenant-scoped implementations.
2. **PostgreSQL integration for webhook ingestion** — **partially done (real-PG SQL proof):** `001`/`002` migrations applied on disposable local PostgreSQL 18.1 and `webhook_deliveries.delivery_id` uniqueness (23505) plus aligned webhook/audit columns were verified by direct SQL. Remaining: prove Drizzle webhook store / API runtime against real PostgreSQL and record a real end-to-end delivery round-trip (including audit event persistence through the app path).
3. **Policy persistence and approvals** — **partially done (real-PG SQL proof):** deterministic kernel, Drizzle backend, and unmounted auth-injected governance HTTP route module implemented/tested. Real PostgreSQL 18.1 direct-SQL proof confirmed policy/approval constraints and atomic single-use consume shape (8/8 checks total, including governance). Remaining: live Drizzle-store/app runtime verification against real PostgreSQL (including multi-process concurrency), then mounted authenticated API wiring.
4. **Durable queue and runner ports** — implement the `@maecp/queue` state machine over PostgreSQL with transactional leases/fencing and a real runner that executes the `@maecp/runner` specs.
5. **GitHub App auth and sync** — App JWT / installation tokens downscoped per repository, canonical reconciliation, rate-limit handling.
6. **Self-hosting verification** — clean-checkout Compose run, real DB migration path, real readiness/healthcheck, and a recorded webhook delivery round-trip.
7. **Provider capability verification** — live adapter verification recorded per provider; never infer capabilities from mock conformance.

## Exit-criteria reminders

- No milestone is complete on code existence alone; each requires recorded commands, results, and security checks.
- Live integrations stay `[blocked]` / `[unverified]` until verified with real credentials and recorded redacted evidence.
- Phase 0 → Phase 1 transition requires explicit review of `plan.md` and the provisional ADRs.
