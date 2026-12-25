# Auth Package

**Status:** Phase 1 — Core Infrastructure

## Purpose

Handles authentication and authorization for the MAECP platform. Responsible for:

- User session management (browser cookies, API tokens)
- GitHub App installation and token management
- Organization and repository permission scoping
- API token generation, validation, and revocation
- Tenant isolation across organizations and repositories

## Key Responsibilities

1. **Authentication flow:**
   - Browser: secure, HTTP-only, same-site cookies after GitHub OAuth login
   - API: high-entropy bearer tokens with prefix, scopes, expiry, and revocation
   - GitHub App: short-lived installation tokens, downscoped to minimum required permissions

2. **Authorization:**
   - Enforce `org_id` and `repository_id` scoping on every query/mutation
   - Return `403` / `404` on missing/inaccessible objects (never leak cross-tenant data)
   - Policy engine evaluation before any sensitive action

3. **Credential handling:**
   - `MAECP_ENCRYPTION_KEY` for encrypting stored credentials; never logged; startup fails without it
   - `MAECP_SESSION_SECRET` for signing session material; distinct from encryption key
   - Provider and model credentials stored encrypted in PostgreSQL; never in environment variables beyond master key
   - GitHub App private key lives only in server secret configuration

4. **Webhook security:**
   - Raw-body HMAC-SHA256 signature verification using `GITHUB_WEBHOOK_SECRET`
   - Reject invalid signatures before JSON parsing/side effects
   - Enforce body-size and event/action allowlists

## Interface

### Endpoints (under `/api/v1`)

- `POST /api/v1/auth/signin` — initiate GitHub OAuth or session login
- `GET /api/v1/auth/callback` — OAuth callback handler
- `POST /api/v1/auth/refresh` — refresh session/token
- `POST /api/v1/auth/revoke` — revoke token/session
- `GET /api/v1/orgs` — list organizations user belongs to
- `GET /api/v1/orgs/:orgId` — get organization details
- `GET /api/v1/repositories` — list repositories user has access to
- `GET /api/v1/repositories/:id` — get repository details
- `GET /api/v1/agent-instances` — list agent instances in organization
- `POST /api/v1/agent-instances` — register new agent instance

### Types (Zod schemas, `packages/contracts`)

- `AuthSession` — session data with actor, org, repo scopes, expiry
- `GitHubAppConfig` — `appId`, `privateKey`, `webhookSecret`, `grantedPermissions`
- `ApiToken` — `token`, `prefix`, `scopes`, `expiresAt`, `revokedAt`
- `PermissionCheck` — `action`, `subject`, `revision`, `policyVersion`, `granted`

## Phase 1 Deliverables

- [ ] Authentication middleware for all HTTP routes
- [ ] GitHub App OAuth flow (initiate, callback, token minting)
- [ ] Installation token generation and refresh (short-lived, downscoped)
- [ ] Organization and repository permission scoping
- [ ] API token management with scopes and expiry
- [ ] Webhook signature verification and deduplication
- [ ] Tenant isolation tests (cross-org, cross-repo)
- [ ] Secret canary and redaction tests
- [ ] Authentication unit and integration tests

## Configuration

Required environment variables (`.env.example`):

- `MAECP_ENCRYPTION_KEY` — base64-encoded 32-byte master key
- `MAECP_ENCRYPTION_KEY_ID` — key identifier (default: `v1`)
- `MAECP_SESSION_SECRET` — high-entropy session secret
- `GITHUB_APP_ID` — GitHub App identifier
- `GITHUB_APP_PRIVATE_KEY` — PEM content or secret-file reference
- `GITHUB_WEBHOOK_SECRET` — HMAC secret for webhook verification
- `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` — optional, for user OAuth
