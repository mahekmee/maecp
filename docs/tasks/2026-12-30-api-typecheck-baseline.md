# Task brief — API typecheck baseline repair (excluding unowned tasks route)

**Date:** 2026-12-30  
**Branch:** `feat/security-governance-kernel` (continues from `b5c6c1c`)  
**Status:** Partially implemented/verified; runtime behavior and live integrations remain unverified

## Task

Repair the `apps/api` typecheck baseline without touching `apps/api/routes/tasks.ts`.

## Why

`apps/api/index.ts` had syntax/type errors and most legacy routes imported nonexistent modules/paths, preventing an API baseline check. The repo needed an honest, compile-time boundary for the API surface while preserving the unowned dirty `tasks.ts` work.

## In scope

- Fixed `apps/api/index.ts`: missing meta-route closure, correlation-id typing, 404/error-handler typing, removed unused Apollo import, kept raw webhook body registration before JSON parsing and rate-limit skip for `/api/webhooks/github`.
- Replaced broken legacy route handlers (`routes/auth.ts`, `conflicts.ts`, `cost.ts`, `integration.ts`, `memory.ts`, `security.ts`) with explicit 501 `not_implemented` stubs that preserve exported handler names used by `index.ts`. These stubs do **not** perform auth, DB, GitHub, conflict, cost, memory, or security work.
- Fixed `routes/health.ts` duplicate export / type issue.
- Added `tsconfig.api.json` (typechecks all API routes except `tasks.ts`, plus `apps/api/tests` and local shims) and added it to canonical `pnpm typecheck`.
- Added minimal local type shims for `helmet`/`cors`/`express-rate-limit` used by `index.ts` (`apps/api/types/external.d.ts`).

## Out of scope

- Any change to `apps/api/routes/tasks.ts` (unowned, pre-existing dirty work).
- Implementing real auth/conflict/cost/integration/memory/security behavior.
- Wiring governance store into API routes.
- Live PostgreSQL/GitHub/Docker verification, migrations, or Compose/self-hosting.

## Acceptance criteria

- [x] `pnpm typecheck` passes (canonical `tsconfig.tests.json` + `tsconfig.api.json`).
- [x] `pnpm test` passes (existing deterministic suites).
- [x] No changes to `apps/api/routes/tasks.ts`.
- [x] Legacy broken routes no longer pretend to have live DB/integration behavior.

## Security and data

- No secrets added. No real credentials used.
- Stubs return 501 with no sensitive data. Error handler no longer includes arbitrary error details.
- Webhook HMAC/raw-body path in `index.ts` remains intact.

## Verification performed

Commands run from `D:\maecp` (pnpm 10.0.0 via cached npx binary):

```text
pnpm typecheck -> tsc -p tsconfig.tests.json --noEmit && tsc -p tsconfig.api.json --noEmit, exit 0
pnpm test      -> 10 test files, 241 tests passed, exit 0
```

## Blocked / incomplete

- `apps/api/index.ts` is not included in `tsconfig.api.json` because it imports unowned broken `apps/api/routes/tasks.ts`; index.ts itself was fixed but cannot be baseline-typechecked until `tasks.ts` is repaired by its owner.
- Stubbed routes are intentionally unimplemented (501); they require real tenant-scoped/authenticated implementations.
- No live PostgreSQL migrations/constraints/concurrency verification for governance/webhook stores.
- `apps/web`, Compose, and live GitHub/provider verification remain blocked/absent.

## Recommended next task

Owner reviews/repairs `apps/api/routes/tasks.ts` (or replaces it with a reviewable implementation), then include `apps/api/index.ts` in `tsconfig.api.json`. After that, apply PostgreSQL migrations and verify webhook/governance store constraints and conditional updates against a real database.