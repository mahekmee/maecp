# Task brief — Versioned policy persistence and atomic human approvals

**Date:** 2026-12-29  
**Branch:** `feat/security-governance-kernel` (base `626f2d8`; 3 new commits, 15 total from `2fff3cf`)  
**Status:** Implemented and verified for deterministic boundaries; PostgreSQL integration blocked (see below)

## Task

Implement milestone 3 of `docs/roadmap.md`: versioned organization policy storage, a durable approval store with atomic single-use consume, and redacted audit events for governance transitions and denials.

## Why

`@maecp/policy` defined default-deny policy evaluation and approval binding contracts, but nothing persisted the active policy version or enforced single-use approval consumption in a durable store. Without server-bound policy versions and conditional state transitions, an approval could be replayed, decided by a non-admin or requester, or reused after a policy change.

## In scope

- Add `organization_policies` (unique `(org_id, version)`, single active version via partial-style unique `(org_id, active_slot)` where superseded rows hold `NULL`) and `approval_requests` (bound action, subject, revision, policy version, status, expiry, requester/decider identity) to `packages/db/src/index.ts` and the exported `schema` map.
- Add `createGovernanceStore` (pure state-machine kernel) and `createDrizzleGovernanceBackend` (Drizzle/PostgreSQL adapter) in `packages/db/src/governanceStore.ts`.
- Enforce in code: human admin/owner-only policy activation and approval decisions; `PolicyConfigSchema` validation; server-side policy-version binding on approval requests; separation of duties (requester cannot decide); bounded TTL; active-policy and exact-binding re-validation before consumption; conditional UPDATEs for decisions and consumption so concurrent writes cannot reuse an approval; fail-closed audit append on every success and denial.
- Redact audit actor/subject/metadata via `@maecp/crypto` and scrub secret shapes from approval reasons before persistence.
- Wire `@maecp/policy` into `packages/db`, `@maecp/db/governanceStore` alias into canonical typecheck/test config, and add 13 deterministic schema and state-machine tests.

## Out of scope

- Live PostgreSQL migrations, constraint/concurrency verification, or audit persistence (no database instance available).
- Wiring governance into `apps/api` routes (the API baseline does not typecheck; recorded in TD-002).
- Editing `apps/api/routes/tasks.ts` (preserved untouched; TD-003).
- Changing `@maecp/policy`, `@maecp/crypto`, `@maecp/github`, or product phase/release scope.

## Acceptance criteria

- [x] Schema declares unique `(org_id, version)` and `(org_id, active_slot)` plus non-null tenant, binding, and expiry columns.
- [x] Approval requests bind the active policy version server-side; unknown/forbidden actions, invalid TTLs, and duplicate IDs are rejected.
- [x] Only human admins/owners activate policies or decide approvals; self-approval, expiry, replay, and cross-tenant access are blocked.
- [x] Consumption validates exact action/subject/revision/policy version/expiry, fails when the active policy version changes, and consumes once atomically.
- [x] Every governance transition and denial emits a redacted audit event; audit failures propagate so guarded actions fail closed.
- [x] `pnpm typecheck` and `pnpm test` pass; pre-existing uncommitted `apps/api/routes/tasks.ts` work remains untouched.

## Contracts and modules

- Changed: `packages/db/src/index.ts`, `packages/db/src/governanceStore.ts`, `packages/db/tests/governance.test.ts`, `packages/db/package.json`, `pnpm-lock.yaml`, `tsconfig.tests.json`, `vitest.config.ts`, tracking docs.
- New exports: `OrganizationPolicy`, `ApprovalRequest`, `organizationPolicies`, `approvalRequests`; `createGovernanceStore`, `createDrizzleGovernanceBackend`, `GovernanceBackend`, `GovernanceAuditSink`, `GovernanceAuditEvent`, `GovernanceActor`, `GovernanceResult`, `PolicyVersionRecord`, `RequestApprovalInput`.
- No changes to `@maecp/policy` public contracts; the kernel consumes `PolicyConfigSchema`, `createApprovalRequest`, `consumeApproval`, and `isKnownAction`.

## Security and data

- All authorization rules live in code; `PolicyConfigSchema` and `@maecp/policy` invariants (default-deny, forbidden actions, human-only decision, separation of duties) are enforced before any write.
- Audit events include `orgId`, actor type/ID, action, subject, correlation ID, metadata, and timestamp; all strings and metadata pass through `redactValue`. Approval `reason` passes through `redactSecrets` before persistence.
- The Drizzle adapter's `activatedBy` and `orgId` reference `users.id` and `organizations.id` UUIDs; foreign-key failures and audit append failures fail closed.
- Conditional UPDATEs (`status = 'pending' | 'approved'`, `expires_at > now`, `decided_by_id <> requested_by_id` in decisions; full binding match plus human decider in consumption) are the concurrency boundary; in-memory tests exercise the state machine, not PostgreSQL isolation.

## Verification performed

Commands run from `D:\maecp` (pnpm 10.0.0 via cached npx binary; no machine-wide installs):

```text
pnpm install --ignore-scripts -> Already up to date; pnpm-lock.yaml updated for @maecp/policy link, exit 0
pnpm typecheck                -> tsc -p tsconfig.tests.json --noEmit, exit 0
pnpm test                     -> 10 test files, 241 tests passed, exit 0
```

Test breakdown: `agents-core/conformance` 12, `crypto` 35, `policy/paths` 65, `policy/policy` 76, `github` 12, `queue` 8, `runner` 5, `db` 20 (`db.test.ts` 7 + `governance.test.ts` 13), `apps/api/webhooks` 8.

These are deterministic unit/contract tests with in-memory test doubles. **They are not live PostgreSQL, GitHub, or container-runtime verification.**

## Commit trail (on `feat/security-governance-kernel`)

```text
b29c3c6 feat(db): add versioned policy and approval tables
eda5859 feat(db): add governance kernel and Drizzle backend
15b2069 test(db): cover policy activation and approval lifecycle
```

## Blocked / incomplete

- No live PostgreSQL instance or migrations: the Drizzle adapter, unique indexes, conditional UPDATEs, and audit event persistence are typechecked but unverified at runtime.
- No API route consumes `createGovernanceStore` yet; `apps/api` as a whole still fails typecheck (TD-002) and `apps/api/routes/tasks.ts` remains dirty and untouched (TD-003).
- No real GitHub App credentials, Docker runtime, or `apps/web` dashboard; live integration remains unverified.

## Recommended next task

Repair the `apps/api` typecheck baseline without touching `apps/api/routes/tasks.ts`, then apply PostgreSQL migrations and verify the governance unique indexes, conditional UPDATEs, and audit persistence against a real database.
