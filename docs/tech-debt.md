# Technical debt — MAECP

**Last updated:** 2026-12-28  
**Rule:** record impact, trigger for paying down, and linked task. Do not hide debt in code comments.

| ID | Area | Debt / shortcut | Impact | Pay down when / trigger | Linked task |
|---|---|---|---|---|---|
| TD-001 | `packages/db/src/index.ts` | Invalid Drizzle schema code (missing `numeric` import, `UNIQUE(...)` SQL syntax in object literal, `$defaultEnum`, `pgSchema().hasIndex`, forward references) and no exported `db` client | Every DB import fails at runtime/typecheck; blocks API route wiring and migrations | Immediately; prerequisite for any API work | `docs/TODO.md` P0 |
| TD-002 | `apps/api` | Routes use nonexistent Drizzle API (`tasks.id.eq`, `db.and`, `req.orgId`), no raw-body parser before `express.json()`, broken `isValid === 1` HMAC check | API cannot typecheck or verify webhooks | Immediately after TD-001 | `docs/TODO.md` P0 |
| TD-003 | `apps/api/routes/tasks.ts` | Pre-existing uncommitted rewrite of task CRUD (697 insertions, 71 deletions) that does not typecheck against current DB layer | Unknown intent; risk of losing user work or shipping broken endpoints | Owner must review and either complete or split into reviewable commits | Preserved untouched on `feat/security-governance-kernel` |
| TD-004 | `packages/*/package.json` | Legacy `build` scripts use invalid `tsc build ...` invocation; `apps/web` absent | `pnpm build` does not exist/work; Compose cannot build | Before Compose or release work | `docs/TODO.md` P2 |
| TD-005 | `deploy/compose/docker-compose.yml` | Build contexts relative to `deploy/compose/` do not match `deploy/api|worker|web`; worker waits on `api` health with no healthcheck defined; readiness endpoint is a stub | Self-hosting path cannot start | Before any self-hosting claim | `docs/TODO.md` P2 |
| TD-006 | `packages/config` & `apps/api`, `apps/worker` | `loadEnv()` validation exists but is not called at startup | Missing or invalid secrets surface late rather than failing fast | Before exposing any HTTP route publicly | `docs/TODO.md` P0 |
| TD-007 | `docs/AGENTS.md`, `instructions.md` | Phase 0 language and Commands section lagged behind actual workspace state | Agents may rely on stale commands/status | Updated for canonical scripts on this branch; full phase gate remains explicit | `docs/roadmap.md` |
| TD-008 | New `@maecp/*` packages | Pure-domain boundaries only: no PostgreSQL adapters, no process/container execution, no live GitHub client | Not a runtime integration yet; cannot claim live behavior | As sequenced in `docs/roadmap.md` | `docs/TODO.md` P1 |
| TD-009 | Git history | Commit `91219b2` added `.env` to history; `2fff3cf` only stopped future tracking | Any real secret that ever lived there must be rotated; history purge requires explicit owner approval | Owner reviews whether real credentials were present | Out of scope for automated change |
