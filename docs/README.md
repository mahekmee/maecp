# MAECP Docs

MAECP (Multi-Agent Engineering Control Plane) is a **self-hosted control plane** for coordinating multiple AI coding agents across GitHub repositories. MAECP is not a coding agent and is not tied to one provider.

> **Positioning:** Agents propose. Policy decides. Humans approve. MAECP executes.

## Status legend

Use these labels when reading MAECP docs and code:

- **Verified (deterministic):** implemented and covered by local typecheck/tests with injected doubles or pure kernels. No live external system required.
- **Unverified / blocked:** code or docs exist, but real PostgreSQL / GitHub App / Docker / network verification has not been recorded in this environment.
- **Not built:** no working implementation yet.

Current evidence snapshot (2026-12-31, local): `pnpm typecheck` exit 0; `pnpm test` exit 0 (12 files, 246 tests). No live PostgreSQL/GitHub/Docker end-to-end verification.

## Start here

- [Product README](../README.md) — what MAECP is, how it works, safety model, and verified status.
- [Architecture overview](./articles/maecp-overview.md) — product/control-plane overview.
- [Multi-agent coordination architecture](./articles/multi-agent-coordination-architecture.md) — coordination model and boundaries.
- [Roadmap](./roadmap.md) — evidence-based milestone status.
- [TODO](./TODO.md) — concrete follow-ups.
- [Tech debt](./tech-debt.md) — known debt/risk items.

## Self-host / Quickstart

- [Self-hosting: GitHub App setup](./articles/self-hosting-github-app-setup.md) — **Unverified / blocked** end-to-end. Use as setup guidance; do not treat as proof of a working clean-checkout deployment. Real credentials, PostgreSQL, Docker/Compose, and a recorded webhook round-trip are still required.

## Architecture

- [MAECP overview](./articles/maecp-overview.md)
- [Multi-agent coordination architecture](./articles/multi-agent-coordination-architecture.md)
- ADRs:
  - [ADR index](./adr/index.md)
  - [ADR-001 Modular monolith](./adr/adr-001-modular-monolith.md)
  - [ADR-015 Provider capabilities](./adr/adr-015-provider-capabilities.md)
  - [ADR-016 GitHub App permissions](./adr/adr-016-github-app-permissions.md)
  - [ADR-017 Runner isolation](./adr/adr-017-runner-isolation.md)

## Policy & approvals

**Verified (deterministic):**
- Policy engine and path/approval primitives in `packages/policy` (tests passing).
- Governance persistence kernel in `packages/db/src/governanceStore.ts` (versioned org policy activation, server-bound approval requests, separation of duties, atomic single-use consume, redacted audit events).
- Auth-injected governance HTTP route module in `apps/api/routes/governance.ts` (not mounted).

**Unverified / blocked:**
- Live PostgreSQL constraints/concurrency/audit persistence.
- Mounted authenticated API wiring (blocked by unowned `apps/api/routes/tasks.ts` / composition-root baseline).

**Not built:**
- End-user approval UI/dashboard.

## Webhooks

**Verified (deterministic):**
- GitHub webhook HMAC/raw-body verification and dedupe kernel in `packages/github`.
- Webhook delivery store kernel in `packages/db/src/webhookStore.ts`.
- Webhook route with raw-body capture, signature verification, dedupe, tenant resolution, redacted audit events in `apps/api/routes/webhooks.ts` (tests with injected doubles).

**Unverified / blocked:**
- Real GitHub App delivery round-trip.
- Live PostgreSQL delivery uniqueness under concurrency and persisted audit rows.

## Queue / runner

**Verified (deterministic):**
- Queue/lease state-machine spec in `packages/queue`.
- Hardened runner container spec helpers in `packages/runner`.

**Unverified / blocked / not built:**
- Durable PostgreSQL queue/lease implementation with transactional fencing.
- Real runner executing specs on Docker/Podman.
- Hostile-fixture isolation verification.

## Security model

**Verified (deterministic):**
- Default-deny policy evaluation.
- Human approval bound to exact action + subject + revision + policy version.
- Separation of duties (requester cannot decide own approval; atomic consume guards).
- Tenant-scoped store operations and tenant identity from trusted repository mapping (not webhook payload fields).
- Redacted audit events.
- No auto-merge/deploy path in verified kernels.

**Unverified / blocked:**
- Real auth/session integration for mounted routes.
- Real GitHub App installation-token downscoping in runtime.
- Production secret management, Compose hardening, and live runtime isolation evidence.

## API / CLI

- **API:** partial. `apps/api` has deterministic route modules/tests for webhooks and governance boundaries; several legacy routes are explicit 501 stubs; `apps/api/routes/tasks.ts` is pre-existing unowned/dirty and blocks composition-root baseline. No live API behavior claimed.
- **CLI:** **Not built**.

## Contributing / ADRs

- [ADR index](./adr/index.md)
- [Technical writing notes](./articles/technical-writing-notes.md)
- [Roadmap](./roadmap.md) / [TODO](./TODO.md) / [Tech debt](./tech-debt.md)

When contributing, follow the repo constraints: no real secrets/credentials, no fake live-verification claims, preserve tenant isolation and human-approval boundaries, and keep changes small and reviewable.
