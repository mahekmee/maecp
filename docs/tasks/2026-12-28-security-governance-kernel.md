# Task brief — Security governance kernel

**Date:** 2026-12-28  
**Branch:** `feat/security-governance-kernel` (base `2fff3cf` on `chore/stop-tracking-env`)  
**Status:** Implemented and verified for deterministic boundaries; live integrations blocked (see below)

## Task

Make the core security, policy, webhook-ingestion, leasing, and runner-spec boundaries real, explicit, and testable in pure TypeScript, and unblock canonical pnpm workspace installation.

## Why

The prior conformance baseline (`docs/tasks/2026-12-28-agents-core-conformance-baseline.md`) proved that `pnpm` workspace installation was blocked by missing `@maecp/queue` and `@maecp/runner` packages, and `apps/api/routes/webhooks.ts` depended on a non-existent `@maecp/crypto` package with a broken `isValid === 1` HMAC check. MAECP's non-negotiable rules require permissions, scope, approvals, redaction, and least privilege enforced in code outside model prompts.

## In scope

- `@maecp/crypto`: GitHub HMAC-SHA256 raw-body verification, API token hashing/generation, AES-256-GCM keyed encryption with AAD and key rotation, secret redaction.
- `@maecp/policy`: default-deny action catalog, hard prohibitions, tenant isolation, actor/role/autonomy checks, separation of duties, branch-name and protected-branch validation, path normalization/glob scope, sensitive paths, revision-bound approvals.
- `@maecp/github`: webhook header/signature/size verification, event/action allowlist, defensive payload normalization, delivery dedupe port and ingestion orchestration, rate-limit/backoff helpers, platform branch names.
- `@maecp/queue`: leased job state machine with fencing tokens, retries, backoff, and dead-lettering.
- `@maecp/runner`: scrubbed environment builder and hardened container run-spec builders (`local` explicitly labeled `trusted_dev_only`).
- Root test/typecheck wiring, workspace aliases, `@types/node`, and committed `pnpm-lock.yaml`.

## Out of scope

- Rewiring `apps/api/routes/webhooks.ts` or other Express routes. `packages/db/src/index.ts` and `apps/api` do not currently typecheck; shipping unverified route changes is explicitly deferred.
- Repairing legacy packages (`db`, `auth`, `git`, `conflicts`, `cost`, `integration`, `memory`, `observability`, `security`, adapters) or their invalid `tsc build ...` scripts.
- Live GitHub App OAuth/webhook/repository sync verification (no real credentials).
- Spawning containers or subprocesses (no Docker runtime verification).
- Changing product phase, release scope, or `plan.md`.

## Acceptance criteria

- [x] Pure packages compile under `strict` TypeScript with no cross-package build artifacts.
- [x] Every security invariant has deterministic tests, including failure paths, tenant mismatch, role/autonomy denial, approval rebinding/replay, invalid paths, protected branches, bad signatures, duplicate deliveries, lease fencing, and environment/container hardening.
- [x] `pnpm install --ignore-scripts` succeeds from the workspace root and produces `pnpm-lock.yaml`.
- [x] `pnpm typecheck` and `pnpm test` succeed against the canonical workspace install.
- [x] Pre-existing uncommitted work in `apps/api/routes/tasks.ts` is preserved untouched.
- [x] Docs reflect only verified behavior and explicitly list blocked integrations.

## Contracts and modules

- Owned modules: `packages/crypto`, `packages/policy`, `packages/github`, `packages/queue`, `packages/runner`, root `package.json`, `vitest.config.ts`, `tsconfig.tests.json`, `pnpm-lock.yaml`, tracking docs.
- Ports (injected by infrastructure owners, not implemented here): `WebhookDeliveryStore`, `WebhookProcessor`.
- No changes to `packages/contracts` or `packages/agents-core` public schemas.

## Security and data

- Trust boundaries: webhook bytes, headers, payload fields, repository paths, branch names, approval records, and environment variables are untrusted and validated at each boundary.
- Hard prohibitions (merge, deploy, force-push, protection disable, repo delete, secret grants, policy bypass, audit delete) are always denied regardless of role, autonomy, or approval.
- Agents never perform GitHub writes or approvals. Users alone decide approvals, and a requester cannot decide their own approval.
- Sensitive values in errors are redacted; test fixtures use synthetic canaries, never real credentials.

## Verification performed

Commands run from `D:\maecp` (pnpm 10.0.0 via cached npx binary; no machine-wide installs):

```text
pnpm install --ignore-scripts   -> Done in 1m 11.7s, PNPM_EXIT=0, 202 packages added, pnpm-lock.yaml created
pnpm typecheck                  -> tsc -p tsconfig.tests.json --noEmit, exit 0
pnpm test                       -> 7 test files, 213 tests passed, exit 0
```

Test breakdown: `agents-core/conformance` 12, `crypto` 35, `policy/paths` 65, `policy/policy` 76, `github` 12, `queue` 8, `runner` 5.

These are deterministic unit/contract tests with in-memory test doubles. **They are not live GitHub, database, or Docker verification.**

## Blocked / incomplete

- `apps/api/routes/webhooks.ts` still has the broken `isValid === 1` signature check and is not wired to `@maecp/github`; live webhook ingestion remains blocked on repairing `packages/db` and `apps/api`.
- No real GitHub App credentials exist here; OAuth, installation tokens, and repository sync are unverified.
- `@maecp/runner` produces argv/env specs only; no container runtime execution or isolation boundary test was performed.
- Legacy packages' build scripts (`tsc build ...`) and `apps/web` remain broken/absent.

## Recommended next task

Repair `packages/db/src/index.ts` (Drizzle imports, schema definitions, exported DB client) and `apps/api` typecheck baseline, then rewire `apps/api/routes/webhooks.ts` to `@maecp/github` with a real `WebhookDeliveryStore` adapter and an audit event sink.
