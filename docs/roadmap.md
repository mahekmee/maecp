# MAECP Roadmap

**Last updated:** 2026-12-28  
**Status:** working registry, not a phase-gate decision. Product scope remains defined in `plan.md`; phase closure requires the gates in `instructions.md` §12.

## Current state (evidence-based)

| Area | State | Evidence |
|---|---|---|
| Workspace install | **Works** (lockfile committed) | `pnpm install --ignore-scripts` succeeded; `pnpm-lock.yaml` generated with pnpm 10.0.0 |
| Agent contract conformance | **Deterministic boundary works** | `packages/agents-core/tests/conformance.test.ts`: 12 passed (in-memory mock only) |
| Crypto / policy / GitHub webhook boundary / queue / runner spec | **Deterministic boundary works** | `pnpm typecheck` exit 0; `pnpm test` 213 passed across 7 files |
| Database layer (`packages/db`) | **Blocked** | `packages/db/src/index.ts` contains invalid Drizzle code and exports no `db` client |
| API routes (`apps/api`) | **Blocked** | Invalid Drizzle usage, missing raw-body parser, broken webhook verification; does not typecheck |
| Dashboard (`apps/web`) | **Absent** | Directory empty; Compose `web` service cannot build |
| Docker Compose / self-hosting | **Blocked** | Build contexts, missing `build`/`start` scripts, no healthcheck, stub readiness, no lockfile at earlier inspection (lockfile now exists) |
| Provider adapters / live GitHub | **Unverified** | No live credentials, no container runtime verification |

## Next milestones (ordered by dependency)

1. **DB and API baseline** — repair `packages/db` schema/client and make `apps/api` typecheck; preserve the uncommitted `apps/api/routes/tasks.ts` work.
2. **Webhook route rewiring** — connect `apps/api/routes/webhooks.ts` to `@maecp/github` with a real raw-body parser, `WebhookDeliveryStore`, audit events, and redacted logs.
3. **Policy persistence and approvals** — versioned org policy storage, approval store with atomic consume, and audit events for every decision.
4. **Durable queue and runner ports** — implement the `@maecp/queue` state machine over PostgreSQL with transactional leases/fencing and a real runner that executes the `@maecp/runner` specs.
5. **GitHub App auth and sync** — App JWT / installation tokens downscoped per repository, canonical reconciliation, rate-limit handling.
6. **Self-hosting verification** — clean-checkout Compose run, real DB migration path, real readiness/healthcheck, and a recorded webhook delivery round-trip.
7. **Provider capability verification** — live adapter verification recorded per provider; never infer capabilities from mock conformance.

## Exit-criteria reminders

- No milestone is complete on code existence alone; each requires recorded commands, results, and security checks.
- Live integrations stay `[blocked]` / `[unverified]` until verified with real credentials and recorded redacted evidence.
- Phase 0 → Phase 1 transition requires explicit review of `plan.md` and the provisional ADRs.
