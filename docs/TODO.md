# TODO — MAECP

**Last updated:** 2026-12-31

Items below are concrete, verifiable follow-ups discovered during inspection and the security-governance-kernel task. Ordering follows `docs/roadmap.md`.

## P0 — required before any live integration

- [x] Repair `packages/db/src/index.ts` (missing `numeric` import, invalid `UNIQUE(...)`, `$defaultEnum`, forward references, and no exported `db` client). See `docs/tech-debt.md` TD-001.
- [~] Make all of `apps/api` typecheck and preserve the pre-existing uncommitted `apps/api/routes/tasks.ts` changes. Fixed `apps/api/index.ts` syntax/type issues and replaced broken legacy route handlers (auth/conflicts/cost/integration/memory/security) with explicit 501 stubs so they compile honestly; added `tsconfig.api.json` and folded it into `pnpm typecheck`. `apps/api/routes/tasks.ts` remains unowned/dirty and is excluded from the baseline; `apps/api/index.ts` is also excluded from the baseline because it imports `tasks.ts`.
- [x] Rewire `apps/api/routes/webhooks.ts` to `@maecp/github`: register raw-body capture before JSON parsing, verify HMAC over exact raw bytes, use `WebhookDeliveryStore`, redact errors, emit audit events. Deterministic route tests pass; live PostgreSQL/GitHub round-trip remains blocked.
- [ ] Align GitHub OAuth variables and callback path (`PUBLIC_BASE_URL` vs `MAECP_BASE_URL`, `/auth/callback` vs `/api/v1/auth/callback`) and stop conflating GitHub App keys with OAuth App credentials. See `docs/articles/self-hosting-github-app-setup.md`.
- [ ] Wire `loadEnv()` / fail-fast config validation into the API and worker entry points.

## P1 — durability and isolation

- [~] `WebhookDeliveryStore` and `WebhookProcessor` against PostgreSQL: pure store kernel + Drizzle backend + audit processor implemented and typechecked. Real disposable PostgreSQL 18.1 proof (local temp cluster, direct `pg` SQL, 2026-12-31): `001_initial_schema.sql`/`002_governance_policies_and_approvals.sql` applied (002 idempotent) after aligning 001 with Drizzle/store-used fields; `webhook_deliveries.delivery_id` uniqueness verified (23505) and webhook/audit columns verified. Env-gated Drizzle runtime smoke (`packages/db/tests/realPostgres.integration.test.ts`, skipped by default) passed on disposable real PG for claim/dedupe/mark-processed. Still unverified: full API route runtime on real PostgreSQL and a real end-to-end webhook delivery round-trip.
- [ ] Implement `@maecp/queue` transitions over PostgreSQL with conditional updates on status and lease token; add concurrency/expiry integration tests.
- [ ] Implement a runner port that executes `@maecp/runner` container specs with `shell: false`; verify isolation with hostile README/issue/test fixtures and a real Docker/Podman runtime.
- [~] Versioned org policy storage and approval store with conditional-UPDATE consume (`status = 'approved'`), bound to action, subject, revision, and policy version: pure kernel + Drizzle backend + deterministic tests pass; governance HTTP route module (`apps/api/routes/governance.ts`, auth-injected, not mounted) typechecked/tested; expand-only SQL migration `002_governance_policies_and_approvals.sql` applied on disposable local PostgreSQL 18.1 (idempotent re-apply verified). Direct SQL proof (8/8 total checks) confirmed policy/approval constraints and atomic single-use consume shape. Env-gated Drizzle runtime smoke (`packages/db/tests/realPostgres.integration.test.ts`, skipped by default) passed on disposable real PG for activate/approve/atomic-consume (requires real UUID user FK for `activated_by`). Still unverified: full API runtime on real PostgreSQL, multi-process concurrency/race, and mounted/authenticated API wiring.
- [ ] Implement GitHub App JWT + short-lived installation tokens downscoped per repository/task.

## P2 — self-hosting and product surfaces

- [ ] Fix Compose build contexts, add root `build`/`start` scripts, add an API healthcheck and real DB readiness check.
- [ ] Fix legacy package build scripts (`tsc build ...` is invalid) or remove them in favor of canonical root scripts.
- [ ] Establish a working `apps/web` dashboard with empty/stale states and no seeded data.
- [ ] Reconcile `technical.md:533` with `docs/adr/adr-016-github-app-permissions.md` (`checks:write` difference).
- [ ] Produce live provider capability verification records; do not promote mock conformance results.

## Ownership note

Shared contracts, schema migrations, root config, and `pnpm-lock.yaml` must have one named owner per change (`instructions.md` §4). This branch owns the lockfile and root test/typecheck wiring only for this task.
