# Self-Hosting and GitHub App Setup

**Status of this article:** Draft setup guide, based on files actually
present in the repository as inspected on 2026-12-28. **The end-to-end
self-host path does not currently work.** Steps below are marked
`[intended]`, `[blocked]`, or `[unverified]` wherever the repo state forces
that label. Do not follow this as a guaranteed install recipe; use it to
understand what a correct setup requires and what must be fixed first.
No real credentials appear here — placeholders only.

> **Update (2026-12-28, branch `feat/security-governance-kernel`):**
> `pnpm-lock.yaml` now exists and canonical `pnpm install --ignore-scripts`,
> `pnpm typecheck`, and `pnpm test` succeed (213 deterministic tests across
> 7 files). New pure-domain packages `@maecp/crypto`, `@maecp/policy`,
> `@maecp/github`, `@maecp/queue`, and `@maecp/runner` provide tested
> HMAC verification, policy/approval evaluation, webhook normalization and
> dedupe ports, leased job transitions, and container spec builders.
> **This does NOT unblock the setup path below:** `apps/api/routes/webhooks.ts`
> is still not wired to `@maecp/github`, `packages/db` and `apps/api` do not
> typecheck, there are still no root `build`/`start` scripts, and no live
> GitHub/Docker verification has been performed. See
> `docs/tasks/2026-12-28-security-governance-kernel.md`.

## Prerequisites `[intended]`

- Node.js LTS and pnpm (Corepack). The Dockerfiles pin `node:20-alpine`
  (`deploy/api/Dockerfile:1`); `technical.md:12-13` leaves the exact Node/pnpm
  versions Provisional pending an ADR. Note: `pnpm` was not on PATH in the
  inspection environment; `pnpm-lock.yaml` now exists, but there are still no
  root `build`/`start` scripts — install works, application build/start commands
  are blocked today (see Blockers).
- PostgreSQL 15 for the Compose database (`deploy/compose/docker-compose.yml:6`).
- Docker + Docker Compose, if using containers.
- A public HTTPS-reachable API origin for GitHub webhooks (local `http://`
  origins need a tunnel; GitHub will not deliver to `localhost`). Webhook
  endpoint intended: `POST /api/webhooks/github` (`technical.md:302`,
  registered at `apps/api/index.ts:163`).
- A GitHub account/org where you may create a GitHub App and install it on
  selected repositories. A dedicated throwaway test repository is the
  intended first target (`plan.md:615`).

## What is actually present

- `.env.example` — placeholder configuration (see table below).
- `deploy/compose/docker-compose.yml` — services `db`, `api`, `worker`, `web`.
- `deploy/api/Dockerfile`, `deploy/web/Dockerfile`, `deploy/worker/Dockerfile`.
- `packages/db/migrations/001_initial_schema.sql` — one hand-written SQL
  migration; no Drizzle config file was found, so `pnpm db:migrate` in
  `packages/db/package.json` is `[unverified]`.
- `apps/web/` — **empty** (no dashboard code). The `web` Compose service has
  nothing to build today `[blocked]`.

## Environment variables

Names/purpose follow `.env.example` and the Zod schema in
`packages/config/src/index.ts:16-66`; "how to obtain" is operator guidance.
Values below are placeholders — generate your own, never commit them.

| Variable | Required in schema? | Purpose | How to obtain / notes |
|---|---|---|---|
| `NODE_ENV` | yes (`development`\|`test`\|`production`) | Runtime mode | Set explicitly; `packages/config/src/index.ts:18` |
| `DATABASE_URL` | yes (URL) | PostgreSQL connection string | Your Postgres instance. Compose builds `postgres://maecp:<password>@db:5432/maecp` internally (`deploy/compose/docker-compose.yml:34`) |
| `MAECP_ENCRYPTION_KEY` | yes, min 44 chars | Base64-encoded 32-byte master key encrypting stored credentials; startup-fail-fast intended | Generate: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` → placeholder `<base64-32-byte-key>`. Never log/commit (`technical.md:141`) |
| `MAECP_ENCRYPTION_KEY_ID` | no, default `v1` | Key identifier stored with ciphertext | Bump on rotation |
| `MAECP_SESSION_SECRET` | yes, min 32 chars | Signs session material; distinct from encryption key | Generate: `node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"` → `<high-entropy-secret>` |
| `MAECP_BASE_URL` | no (required-intended in production, `technical.md:138`) | Public base URL for links/callbacks | Your public origin, e.g. `https://maecp.example.invalid`. **Caveat:** auth code reads a different name, `PUBLIC_BASE_URL` (`apps/api/routes/auth.ts:40`) — `[blocked]` mismatch |
| `MAECP_API_PORT` / `MAECP_WEB_PORT` | no, defaults 4000/3000 | Listen ports | — |
| `GITHUB_APP_ID` | no in schema; required for GitHub features | GitHub App numeric ID | From the App settings page after creation (below) → `<github-app-id>` |
| `GITHUB_APP_PRIVATE_KEY` | no in schema; required for GitHub API calls | PEM private key for App JWT → installation tokens | Generate a private key on the App settings page and download the `.pem` once. Keep out of git; multiline PEM in `.env` is fragile — prefer a secret-file/secret-manager reference (`technical.md:145`), but note the current schema only accepts a plain string `[unverified]` |
| `GITHUB_WEBHOOK_SECRET` | no in schema; required for webhook verification | HMAC secret shared with GitHub | Invent a long random value: `openssl rand -hex 32` → `<webhook-hmac-secret>`; paste the same value into the App's Webhook secret field |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | no | **Separate** GitHub OAuth App credentials for dashboard sign-in | Create a separate OAuth App (see below). `[blocked]`: current auth code uses `GITHUB_APP_ID` as the OAuth `client_id` and `GITHUB_APP_PRIVATE_KEY` as the `client_secret` (`apps/api/routes/auth.ts:54,117`) — GitHub App ≠ OAuth App, so sign-in cannot complete as coded |
| `MAECP_WORKTREE_ROOT` | no, default `./worktrees` | Root for per-attempt worktrees | Must be outside DB/object store (`technical.md:148`) |
| `MAECP_OBJECT_STORAGE_DRIVER` | no, default `filesystem` | `filesystem` (local) or `s3` | S3 vars (`MAECP_S3_*`) exist only as comments in schema/example |
| `MAECP_RUNNER_MODE` | no, default `local` | `local` = trusted dev mode only; `container` = production guidance | Local mode claims **no** host isolation (`technical.md:515`) |
| `MAECP_RUNNER_CONTAINER_IMAGE`, `MAECP_RUNNER_CPU_LIMITS`, `MAECP_RUNNER_MEMORY_LIMIT`, `MAECP_RUNNER_TIME_LIMIT` | no / container only | Container runner image + limits | Declared in `.env.example:46-49` and worker env reads; commented out in the config schema |
| `MAECP_LOG_LEVEL`, `MAECP_TELEMETRY` | no | Log verbosity; telemetry off by default | `MAECP_TELEMETRY=false` |
| `MAECP_POSTGRES_PASSWORD`, `CORS_ORIGIN` | not in schema | Compose DB password; API CORS origin | Read by Compose / `apps/api/index.ts:53` but absent from `.env.example` and the schema — configuration drift `[unverified]` |

Important honesty note: the schema promises fail-fast validation
(`packages/config/src/index.ts:88-106`), but as inspected neither the API
entry point nor the worker calls `loadEnv()`/`validateEnv()` — the API loads
dotenv only (`apps/api/index.ts:13`). Missing-config behavior is therefore
`[unverified]`, not the documented fail-fast.

Also: a `.env` file exists in this checkout and the HEAD commit subject says
one was added to the repo (`git log`: "Add .env file with environment
configuration"). This article did not read it. Treat any value that ever
lived there as compromised: rotate it, and never commit `.env`.

## Creating the GitHub App `[intended fields; flow blocked]`

Create at `https://github.com/settings/apps/new` (as referenced in
`.env.example:20`), owned by your account/org:

| Field | Value to enter |
|---|---|
| App name | e.g. `maecp-<your-instance>` (unique on GitHub) |
| Homepage URL | `<MAECP_BASE_URL>` placeholder, e.g. `https://maecp.example.invalid` |
| User authorization callback URL(s) | Intended handler is `GET /api/v1/auth/callback` (`apps/api/index.ts:115`), i.e. `<API-origin>/api/v1/auth/callback`. **Mismatch:** sign-in code builds redirect_uri as `<PUBLIC_BASE_URL>/auth/callback` (`apps/api/routes/auth.ts:40,119`) — no such route is registered, so GitHub will redirect to a 404. `[blocked]` until code/config agree; align before creating the OAuth side |
| Webhook URL | `<public-api-origin>/api/webhooks/github` |
| Webhook secret | Same random value as `GITHUB_WEBHOOK_SECRET` |
| Setup URL | Optional — leave blank `[unverified]` (no setup-URL handler found) |
| Expire user authorization tokens | Optional; GitHub default is fine for a trial |

### Permissions to request (least privilege)

Candidate MVP set from `technical.md:533` and `docs/adr/adr-016-github-app-permissions.md:5-12`
(they differ slightly — flagged, not resolved here):

- Repository permissions: **Metadata: Read**; **Contents: Read and write**
  (platform-owned branches/PRs only); **Pull requests: Read and write**;
  **Issues: Read** (write only if commenting/labeling is enabled);
  **Checks: Read** (`technical.md:533`) — ADR-016 also lists `checks:write`;
  **Actions: Read** (workflow run/job ingestion).
- Organization permission per ADR-016: **Members: Read**.
- Do **not** request by default: Administration, Workflows write,
  organization-wide access, or any permission for repositories you did not
  select. Workflow-file changes and Actions reruns are gated extras
  (`technical.md:533`).

### Webhook events to subscribe

The handler's allowlist is: `push`, `pull_request`, `pull_request_review`,
`pull_request_review_comment`, `issues`, `issue_comment`
(`apps/api/routes/webhooks.ts:55-62`). Subscribe to those. Gaps to know
about: `workflow_run`, `check_suite`, and `check_run` are **not** handled,
so CI state will not arrive via webhook today; `workflow_dispatch` appears
in a type union but not in the allowlist. Subscribe-only-what-the-code-
handles, and expect CI mirroring to be `[blocked]` until extended.

### Installing

Install the App on **selected repositories only** (start with one test repo).
After install, record the installation ID from the URL/settings — the
current auth callback instead hardcodes `installationId: 123456` and a fixed
permission list (`apps/api/routes/auth.ts:204-208`), another `[blocked]`
gap: real installs will be recorded incorrectly until fixed.

For dashboard sign-in, a **separate OAuth App** is the documented design
(`technical.md:147,535`): create one at Settings → Developer settings →
OAuth Apps with authorization callback URL `<API-origin>/api/v1/auth/callback`,
and put its credentials in `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET` — once
the auth code is fixed to use them.

## Compose / run steps `[intended; currently blocked]`

Based only on files present:

1. Copy the example and fill placeholders locally (PowerShell):
   `Copy-Item .env.example .env`, then edit `.env` — never commit it.
2. Intended: `docker compose -f deploy/compose/docker-compose.yml up --build`
   `[blocked]` — three reasons as inspected: (a) build contexts are `./api`,
   `./worker`, `./web` relative to `deploy/compose/`, but the Dockerfiles
   live in sibling `deploy/api|worker|web/` directories; (b) Dockerfiles run
   `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm start`, but there
   are still no such root `build`/`start` scripts (a lockfile now exists);
   (c) `apps/web/` is empty.
   Also note `worker` depends on `api` with `condition: service_healthy`
   (`deploy/compose/docker-compose.yml:58-59`) yet neither the api service
   nor its Dockerfile defines a healthcheck — Compose will wait forever or
   error. The readiness endpoint itself is a stub that always reports
   `postgres: true` (`apps/api/routes/health.ts:16-24`).
3. Database/migrations `[unverified]`: `packages/db/package.json` declares
   `db:migrate` via drizzle-kit, but no drizzle config was found and the SQL
   migration and the TypeScript schema have already drifted (e.g. JSONB vs
   text columns). Treat schema setup as an open task, not a step.
4. When the above is fixed, expected ports: web 3000, api 4000
   (`MAECP_API_PORT`), worker has no HTTP surface despite `EXPOSE 5000` in
   its Dockerfile. Health: `GET /health/live`, `GET /health/ready`.

Do not report "Compose is up" or "self-host works" until someone has run it
from a clean checkout and recorded the result. That has not happened in the
evidence available here.

## Troubleshooting

Redacted log shapes only — replace values with placeholders, never paste
real secrets/tokens:

```text
level=warn service=api event=webhook_rejected reason=invalid_signature delivery_id=<redacted> correlation_id=<redacted>
level=error service=api event=config_validation_failed variable=MAECP_ENCRYPTION_KEY reason="<reason, no value>"
```

| Symptom | Likely cause in this codebase | Check |
|---|---|---|
| Every webhook rejected (`invalid_signature`, HTTP 400) | Known code defects: signature comparison is `isValid === 1` where `crypto.timingSafeEqual` returns a boolean, so verification always fails (`apps/api/routes/webhooks.ts:210-218`); header value includes the `sha256=` prefix which the hex comparison does not strip; HMAC is computed over `req.rawBody || Buffer.from(req.body)` but no raw-body parser is registered before `express.json()` (`apps/api/index.ts:68`), so the bytes differ from what GitHub signed; `@maecp/crypto` package does not exist; if `GITHUB_WEBHOOK_SECRET` is unset, verification returns false immediately (`webhooks.ts:192-196`) | Set the secret; after code fixes, verify raw-body HMAC-SHA256 with constant-time compare and prefix handling; check delivery in App → Advanced → Recent deliveries |
| OAuth redirect mismatch / 404 after GitHub login | Code redirects to `<PUBLIC_BASE_URL>/auth/callback` but the handler is `/api/v1/auth/callback`; `PUBLIC_BASE_URL` is not in `.env.example` (which defines `MAECP_BASE_URL`); App credentials are used where OAuth App credentials belong | Align one variable name and one callback path in code + App settings before testing |
| API/worker starts but config errors are cryptic or absent | `validateEnv` is not wired into either entry point; missing `DATABASE_URL`/`MAECP_ENCRYPTION_KEY` (min 44) / `MAECP_SESSION_SECRET` (min 32) surfaces later as DB/crypto failures | Wire `loadEnv()` at startup; error messages must name variables, never values (`technical.md:161`) |
| Compose hangs on `api` health | `depends_on: condition: service_healthy` with no healthcheck defined for `api`; `/health/ready` is stubbed to always say ready | Add a real readiness check (DB ping) + Compose healthcheck, or drop the condition |
| DB connection refused / schema errors | `DATABASE_URL` host differs local vs Compose (`localhost` vs `db`); migrations not applied (no verified migrate path) | Confirm DB is healthy (`pg_isready` healthcheck exists for `db`), DATABASE_URL matches the network, migration state recorded |
| Duplicate webhook deliveries re-processed | Dedupe by delivery ID is intended (`webhooks.ts:92-105`) but the handler also writes columns/values that do not match the current schema (e.g. `deliveredAt`) and imports a non-existent `db` client from `packages/db/src/index.ts` (that module exports tables, no client) — so this path is `[blocked]` pre-runtime | Fix imports/client first; then expect `alreadyProcessed: true` on redelivery |
| Rate-limited by GitHub | No backoff/ETag sync implementation exists yet (`handleSyncRepo` only flips DB status and invents a random cursor, `apps/api/routes/auth.ts:403-407`) | Intended behavior is retry-after + backoff + stale-state surfacing (`technical.md:543`); not implemented |

## Blocked / unverified summary

GitHub App creation fields above are the documented intended setup. Blocked
today: OAuth sign-in (credential conflation + redirect mismatch + hardcoded
installation), webhook verification/processing (signature bug + raw-body +
missing packages/client), repository sync (stub), Compose build (contexts,
lockfile, scripts, empty web), migrations (no verified path), and readiness
(stub). Each blocker needs a code fix plus a recorded clean-environment run
before this guide can drop its warnings.
