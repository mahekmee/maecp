# Task brief — Database schema repair and webhook boundary rewiring

**Date:** 2026-12-29  
**Branch:** `feat/security-governance-kernel` (base `2fff3cf`, continued from 7 kernel commits)  
**Status:** Implemented and verified for deterministic boundaries; live integrations blocked (see below)

## Task

Repair the PostgreSQL schema package, add a PostgreSQL-backed `WebhookDeliveryStore`, and rewire the GitHub webhook route to the verified `@maecp/github` kernel without touching pre-existing uncommitted work in `apps/api/routes/tasks.ts`.

## Why

`packages/db/src/index.ts` contained invalid Drizzle code and exported no database client, blocking API wiring and migrations. `apps/api/routes/webhooks.ts` used a broken `isValid === 1` HMAC check, non-atomic deduplication, and invalid Drizzle calls. MAECP's non-negotiable rules require signature verification over exact raw bytes, tenant isolation, redaction, and auditability enforced in code.

## In scope

- Repair all 53 Drizzle tables, 18 unique indexes, enum type exports, forward/self references, and export a lazy `db` client (`getPool`, `createDb`, `db`) that fails fast on first use when `DATABASE_URL` is absent.
- Add `createWebhookDeliveryStore` (pure state-machine kernel) and `createDrizzleWebhookDeliveryBackend` (Drizzle/PostgreSQL adapter), plus `createRepositoryOrgResolver` for tenant lookup.
- Rewire `apps/api/routes/webhooks.ts` to `handleGitHubWebhookRequest`, raw-body capture, delivery store, redacted audit sink, and redacted rejection logging; register `express.raw` + `captureRawWebhookBody` before `express.json()` and exclude verified webhooks from the generic IP rate limiter in `apps/api/index.ts`.
- Add deterministic tests for the schema, store kernel, middleware, and route with injected store/audit/org doubles.
- Wire `@maecp/db`, `@maecp/db/webhookStore`, `@types/express`, and `apps/api/tests` into canonical typecheck/test scripts; update tracking docs.

## Out of scope

- Fixing other `apps/api` routes or the remaining structural problems in `apps/api/index.ts` (recorded in TD-002).
- Editing `apps/api/routes/tasks.ts` (preserved untouched; recorded in TD-003).
- Live GitHub webhook deliveries, live PostgreSQL migrations/queries, Docker runtime execution, Compose build, and `apps/web`.
- Changing product phase, release scope, or `plan.md`.

## Acceptance criteria

- [x] `packages/db` compiles under strict TypeScript with all 53 tables and a lazy client.
- [x] Webhook delivery store kernel claims a delivery once, reports duplicates, and redacts error messages; backend uses the unique `delivery_id` constraint.
- [x] Webhook route verifies HMAC over exact raw bytes before JSON parsing or side effects, audits accepted events with resolved tenant and redacted metadata, and fails closed for unknown repositories.
- [x] `pnpm typecheck` and `pnpm test` succeed against the canonical workspace install.
- [x] Pre-existing uncommitted work in `apps/api/routes/tasks.ts` is preserved untouched.
- [x] Docs reflect only verified behavior and explicitly list blocked integrations.

## Contracts and modules

- Changed: `packages/db/src/index.ts`, `packages/db/src/webhookStore.ts`, `packages/db/tests/db.test.ts`, `packages/db/package.json`, `apps/api/routes/webhooks.ts`, `apps/api/index.ts`, `apps/api/tests/webhooks.test.ts`, root `package.json`, `tsconfig.tests.json`, `vitest.config.ts`, `pnpm-lock.yaml`, `AGENTS.md`, tracking docs.
- Public route exports: `captureRawWebhookBody`, `createAuditWebhookProcessor`, `createGitHubWebhookHandler`, `handleGitHubWebhook`, plus dependency types.
- No changes to `@maecp/crypto`, `@maecp/policy`, `@maecp/github`, `@maecp/queue`, `@maecp/runner`, `packages/contracts`, or `packages/agents-core` public contracts.

## Security and data

- Webhook bytes and headers are untrusted; the kernel fails closed on missing secret, oversized raw body, bad signature, malformed delivery ID/event, and non-allowlisted events/actions.
- `webhook_deliveries.delivery_id` uniqueness is the atomic dedupe boundary; the pure kernel never assumes a non-atomic check-then-insert is safe.
- Tenant identity for audit events comes from `repositories.org_id` resolved by `repositories.github_id`, never from webhook payload fields. Unknown repositories fail closed without fabricating a tenant (TD-010).
- Error logs and audit metadata pass through `redactValue`; no raw bodies, signatures, webhook secrets, or credentials are logged or stored in test fixtures (synthetic canaries only).
- Generic per-IP API rate limiting is skipped for `/api/webhooks/github` because HMAC verification, size limits, and deduplication bound that endpoint; no other API route is exempted.

## Verification performed

Commands run from `D:\maecp` (pnpm 10.0.0 via cached npx binary; no machine-wide installs):

```text
pnpm add -D -w @types/express --ignore-scripts -> Done in 14.2s, PNPM_EXIT=0
pnpm typecheck                                 -> tsc -p tsconfig.tests.json --noEmit, exit 0
pnpm test                                      -> 9 test files, 228 tests passed, exit 0
```

Test breakdown: `agents-core/conformance` 12, `crypto` 35, `policy/paths` 65, `policy/policy` 76, `github` 12, `queue` 8, `runner` 5, `db` 7, `apps/api/webhooks` 8.

These are deterministic unit/contract tests with in-memory test doubles. **They are not live GitHub, PostgreSQL, or Docker verification.**

## Commit trail (on `feat/security-governance-kernel`)

```text
75ddc90 fix(db): repair Drizzle schema and add lazy client
1ce47ca feat(db): add webhook delivery store and wire db into canonical checks
3942672 feat(db): resolve webhook tenant from registered repository
43042c9 feat(api): rewire GitHub webhook route to verification kernel
```

## Blocked / incomplete

- No live PostgreSQL instance or migrations: the Drizzle backend, unique constraint behavior under concurrency, and audit persistence are typechecked but unverified at runtime.
- No real GitHub App credentials: no live webhook delivery, signature, OAuth, installation token, or repository sync round-trip was performed.
- `apps/api` as a whole still fails typecheck (`handleSyncRepo`, `req.correlationId`, legacy route Drizzle usage); `apps/api/routes/tasks.ts` remains dirty and untouched.
- Docker/Compose and `apps/web` remain blocked/absent.

## Recommended next task

Complete the `apps/api` typecheck baseline without touching `apps/api/routes/tasks.ts`, then run PostgreSQL migrations and a live verified webhook delivery round-trip to validate the Drizzle delivery store and audit sink.
