// Documentation content — Integrations, API Reference, SDKs & Examples,
// Advanced Guides, Troubleshooting, FAQ, and Changelog.
(function () {
  const H = window.MAECP_HELPERS;
  const D = window.MAECP_DOCS;
  const c = H.code;
  const co = H.callout;
  const s = H.sec;
  const t = H.table;
  const p = H.inline;

  D.github = {
    id: "github", group: "integrations", title: "GitHub App integration",
    summary: "Least-privilege permissions, allowlisted webhook events, and the configuration mismatches that currently block a live GitHub round-trip.",
    status: "partial", read: "5 min",
    body: [
      co("blocked", "No live GitHub verification", p("GitHub App JWTs, installation tokens, and a recorded webhook delivery round-trip are **not** verified in this environment. This page describes the implemented boundary and the exact gaps.")),
      s("permissions", "Intended least-privilege permissions", t(["Permission", "Access", "Note"], [
        ["Metadata", "Read", "Required for repository identification"],
        ["Contents", "Read / write", "Intended for platform-owned branches only; agents receive no ambient write credentials"],
        ["Pull requests", "Read / write", "Controlled PR create/update after human approval"],
        ["Issues", "Read", "Task context; untrusted input"],
        ["Checks", "Read", "ADR-016 lists `checks:write`; see reconciliation note below"]
      ])),
      s("events", "Allowlisted webhook events", p("`@maecp/github` accepts only `push`, `pull_request`, `pull_request_review`, `pull_request_review_comment`, `issues`, and `issue_comment`, with action allowlists in `ALLOWED_EVENT_ACTIONS`. Other events are recorded as ignored. Verification checks SHA-256 HMAC over exact raw bytes using `x-hub-signature-256`, validates `x-github-delivery` and `x-github-event`, then claims a delivery ID before processing. See [[webhook-api|Webhook API]].")),
      s("tenant", "Repository-to-tenant mapping", p("Tenant identity is resolved from `repositories.org_id` in the delivery store, never from webhook payload fields. An unregistered repository causes the audit processor to fail closed with HTTP 500 and marks the delivery `failed`, which is tracked as TD-010. See [[tenancy|Tenancy & isolation]].")),
      s("mismatches", "Open configuration mismatches", p("Auth code reads `PUBLIC_BASE_URL` and redirects to `/auth/callback`, while the registered route is `/api/v1/auth/callback` and `packages/config` uses `MAECP_BASE_URL`. Sign-in also conflates GitHub App credentials with a separate GitHub OAuth App. `technical.md:533` and `docs/adr/adr-016-github-app-permissions.md` disagree on `checks:write`. See [[blockers|Known blockers]]."))
    ]
  };

  D.providers = {
    id: "providers", group: "integrations", title: "Provider-agnostic agents",
    summary: "The adapter contract, capability model, and why passing a mock conformance suite is not live provider verification.",
    status: "partial", read: "5 min",
    body: [
      s("contract", "The adapter contract", p("`@maecp/agents-core` defines `AgentAdapter`, normalized adapter events, capability declarations, and a conformance kit. Concrete adapters live at the edge under `packages/adapters/*` and depend only on `@maecp/agents-core` plus their provider SDK. ADR-002 states that the core never depends on one provider.")),
      s("capabilities", "Capability honesty", p("Capabilities are explicit: `supported`, `unsupported`, or `unknown`. `unknown` is distinct from `unsupported`. Calling an unsupported operation is rejected with `unsupported_capability`, never inferred from marketing claims or mock behavior. Adapters never write to the platform database, push to GitHub, or set policy.")),
      s("conformance", "What conformance tests actually prove", p("`packages/agents-core/tests/conformance.test.ts` passes 12 deterministic tests over an in-memory mock: lifecycle, serializable handles, unsupported capability behavior, cancellation races, duplicate/late events, usage nullability, error mapping, and secret-free output."),
        co("warning", "Not provider verification", p("Mock conformance does **not** certify any live coding-agent provider. Live adapter verification records must be produced per provider before claiming capabilities, pause/resume, streaming, cancellation, usage, or cost reporting. See [[verification|Verification & evidence]]."))),
      s("trust", "Untrusted workers", p("Every agent and model is an untrusted worker behind explicit contracts. Repository content, issue text, PR comments, and tool output are untrusted data. Agents propose changes; the deterministic policy kernel and human approvals decide authorization. See [[trust-boundaries|Trust boundaries]]."))
    ]
  };

  D["webhook-api"] = {
    id: "webhook-api", group: "api-reference", title: "Webhook API",
    summary: "Request contract, verification sequence, and response shapes of the GitHub webhook ingestion boundary.",
    status: "partial", read: "5 min",
    body: [
      co("partial", "Boundary status", p("`apps/api/routes/webhooks.ts` and `@maecp/github` are implemented and deterministically tested with injected doubles (8 route tests passing). The mount point exists in `apps/api/index.ts`, but `index.ts` is excluded from the API typecheck baseline pending review of the unowned `tasks.ts` route. **No live GitHub delivery round-trip has been recorded.**")),
      s("request", "Request contract", p("Capture the exact raw request bytes before `express.json()` via `captureRawWebhookBody`. Verification requires the following headers and bytes:"),
        t(["Header", "Purpose"], [
          ["`x-hub-signature-256`", "SHA-256 HMAC over exact raw bytes, prefixed `sha256=`; constant-time comparison"],
          ["`x-github-delivery`", "Unique delivery identifier (`^[A-Za-z0-9][A-Za-z0-9-]{0,127}$`)"],
          ["`x-github-event`", "Event name (`^[a-z][a-z0-9_]{0,63}$`)"],
          ["`correlation-id` (optional)", "Correlation identifier included in redacted rejection logs"]
        ])),
      s("pipeline", "Processing sequence", p("1. Verify secret configured, body present and under `DEFAULT_MAX_WEBHOOK_BODY_BYTES` (1 MiB), HMAC signature, delivery ID, and event header. 2. Ignore non-allowlisted events/actions with recorded reason. 3. Defensively parse and normalize payload. 4. Claim the delivery using unique `webhook_deliveries.delivery_id`; duplicates return a success-shaped `status: \"duplicate\"` without reprocessing. 5. Process (resolve `repositories.org_id`, emit redacted audit event) and mark `processed` or `failed`.")),
      s("responses", "Response shapes", c("json", "{\n  \"status\": \"accepted\",\n  \"deliveryId\": \"...\",\n  \"event\": \"pull_request\",\n  \"action\": \"opened\"\n}\n\n// Duplicate or ignored deliveries are also success-shaped:\n{ \"status\": \"duplicate\", \"deliveryId\": \"...\", \"existingStatus\": \"processed\" }\n{ \"status\": \"ignored\", \"reason\": \"event_not_allowlisted\", \"deliveryId\": \"...\" }", "200 responses"),
        p("Rejections return `{ \"error\": { \"code\": \"...\", \"message\": \"...\", \"correlationId\": \"...\" } }`. See [[status-codes|Status codes & error codes]].")),
      s("audit", "Audit emission", p("`createAuditWebhookProcessor` writes a redacted audit row with `orgId` resolved from `repositories.org_id`, `actorType: \"github\"`, action `github.webhook.<event>[.<action>]`, subject type/id, `correlationId: deliveryId`, and redacted metadata. Secrets and token-shaped strings are stripped via `redactValue`. See [[audit|Audit & redaction]]."))
    ]
  };

  D["governance-api"] = {
    id: "governance-api", group: "api-reference", title: "Governance API boundary",
    summary: "Auth-injected policy activation and approval handlers implemented as a deterministic route module, not yet mounted on the live server.",
    status: "partial", read: "6 min",
    body: [
      co("blocked", "Not mounted", p("`apps/api/routes/governance.ts` is a deterministic, Zod-validated composition layer around `@maecp/db/governanceStore`. It is **not mounted** in `apps/api/index.ts` because the API composition root is blocked by the unowned `tasks.ts` route (TD-003) and authenticated request wiring is not ready. Do not treat these handlers as live endpoints.")),
      s("principal", "Trusted principal injection", p("The module never authenticates by itself. `createGovernanceRoutes(deps)` requires `getPrincipal(req)` returning `{ ok: true, actor }` or `{ ok: false, status: 401 | 403, code }`. Actor identity for policy activation and decisions comes from this trusted auth context, **never** from request body fields."),
        c("typescript", "export interface GovernanceRouteDeps {\n  store: GovernanceRouteStore;\n  getPrincipal: (req: Request) => Promise<PrincipalResult> | PrincipalResult;\n  now?: () => Date;\n}", "governance.ts (excerpt)")),
      s("operations", "Handlers and payloads", t(["Handler", "Input validation", "Rule"], [
        ["`getActivePolicy`", "`orgId` UUID query param", "Reads active policy for org; 400 on invalid UUID"],
        ["`activatePolicy`", "`orgId` UUID, `config: unknown`", "Human admin/owner only; version bound server-side from validated `config.version`"],
        ["`requestApproval`", "`orgId`, `id`, `action`, `subjectId`, `revision`, `requestedById`, `requestedByKind`, `ttlMs` (<= 24h), optional `reason`", "Requires authenticated principal; user requests must match principal.id; returns 201"],
        ["`decideApproval`", "`:id` param, `orgId`, `decision: approved | denied`", "Human admin/owner only; requester cannot self-decide"],
        ["`consumeApproval`", "`:id` param, `orgId`, `action`, `subjectId`, `revision`, `policyVersion`", "Exact-binding single-use consume; conflict on replay/mismatch"]
      ])),
      s("example", "Illustrative request", c("json", "// POST approval decision (shape only; route not mounted)\n{\n  \"orgId\": \"11111111-1111-4111-8111-111111111111\",\n  \"decision\": \"approved\"\n}", "decision payload"),
        p("Success responses are wrapped as `{ \"data\": <value> }`; failures as `{ \"error\": { \"code\": \"...\", \"issue\": ... } }`. See [[status-codes|Status codes & error codes]] and [[approvals|Human approvals]]."))
    ]
  };

  D["status-codes"] = {
    id: "status-codes", group: "api-reference", title: "Status codes & error codes",
    summary: "Structured HTTP statuses and failure codes defined by the webhook and governance kernels.",
    status: "verified", read: "4 min",
    body: [
      s("webhook", "Webhook kernel errors", t(["HTTP", "Code", "Condition"], [
        ["503", "`webhook_not_configured`", "`GITHUB_WEBHOOK_SECRET` missing or empty (fail closed)"],
        ["400", "`invalid_payload`", "Missing, empty, or non-buffer raw body"],
        ["413", "`payload_too_large`", "Body exceeds 1 MiB default limit"],
        ["401", "`invalid_signature`", "Missing, malformed, or mismatched `x-hub-signature-256`"],
        ["400", "`invalid_delivery_id`", "Missing or malformed `x-github-delivery`"],
        ["400", "`invalid_event`", "Missing or malformed `x-github-event`"],
        ["400", "`invalid_json` / `invalid_payload` / `unsupported_event`", "Allowlisted event payload failed defensive normalization"],
        ["500", "`processing_failed`", "Processor/audit failed (e.g. unregistered repository, TD-010); delivery marked `failed`"]
      ])),
      s("governance", "Governance route errors", t(["HTTP", "Code", "Condition"], [
        ["401", "`unauthenticated`", "Injected principal resolution failed"],
        ["403", "`forbidden` / `invalid_actor`", "Non-admin/owner decision, self-approval, or invalid actor kind"],
        ["400", "`invalid_request`", "Zod validation failure"],
        ["400", "`invalid_policy_config`", "Policy config failed schema validation"],
        ["400", "`invalid_approval`", "Approval failed exact-binding validation"],
        ["400", "`version_already_exists`", "Policy version collision"],
        ["400", "`duplicate_approval`", "Approval ID collision"],
        ["404", "`approval_not_found`", "Unknown approval ID for org"],
        ["409", "`approval_unusable`", "Approval not in approved state or expired"],
        ["409", "`consume_conflict`", "Replay or concurrent consume"],
        ["409", "`policy_version_mismatch`", "Approval policy version does not match active policy"]
      ])),
      co("verified", "Deterministic mapping", p("These mappings are verified in pure-kernel and route tests with injected doubles. Mounted HTTP behavior with real auth and PostgreSQL remains unverified."))
    ]
  };

  D.kernels = {
    id: "kernels", group: "sdks-examples", title: "Packages & kernel examples",
    summary: "The verified TypeScript package boundaries you can import today, with examples that stay inside their tested contracts.",
    status: "verified", read: "5 min",
    body: [
      co("verified", "No published SDK", p("There is no published client SDK or CLI. These are in-workspace TypeScript packages verified locally via `pnpm typecheck` and `pnpm test`. Examples below are illustrative of the exported pure-kernel APIs.")),
      s("packages", "Verified package surface", t(["Package", "Exports", "Status"], [
        ["`@maecp/policy`", "`evaluatePolicy`, `PolicyConfigSchema`, `ACTION_CATALOG`, `FORBIDDEN_ACTIONS`, `createApprovalRequest`, `validateApproval`, `consumeApproval`, path helpers", "Verified deterministic"],
        ["`@maecp/crypto`", "`verifyGitHubSignature`, `computeGitHubSignature`, `encryptSecret`, `decryptSecret`, `generateApiToken`, `redactSecrets`, `redactValue`", "Verified deterministic"],
        ["`@maecp/github`", "`verifyGitHubWebhook`, `handleGitHubWebhookRequest`, `parseGitHubWebhookPayload`, `redactWebhookPayloadForStorage`, rate-limit helpers", "Verified deterministic"],
        ["`@maecp/queue`", "Job schemas, `createQueuedJob`, `claimJob`, `startJob`, `renewLease`, `completeJob`, `failJob`, `cancelJob`, `reclaimExpiredLease`, `computeBackoffMs`", "Verified spec; no durable runtime"],
        ["`@maecp/runner`", "`buildScrubbedEnvironment`, `buildContainerRunSpec`, `ENV_POLICY_NOTE`", "Verified spec; no real execution"],
        ["`@maecp/db`", "Lazy `db` proxy, `getPool`, `createDb`, 55-table schema, webhook/governance store kernels", "Kernels verified; Drizzle live DB unverified"]
      ])),
      s("policy-example", "Evaluate a policy decision", c("typescript", "import { evaluatePolicy, PolicyConfigSchema } from \"@maecp/policy\";\n\nconst policy = PolicyConfigSchema.parse({\n  version: \"2026-12-01\",\n  autonomyLevel: 2,\n  // ...validated config bound server-side\n});\n\nconst decision = evaluatePolicy({ /* principal, action, resource, policy */ });\n// effect: \"allow\" | \"deny\" | \"require_approval\"", "evaluate.ts (illustrative)")),
      s("webhook-example", "Verify a raw webhook signature", c("typescript", "import { verifyGitHubWebhook } from \"@maecp/github\";\n\nconst result = verifyGitHubWebhook({\n  rawBody, // exact bytes received, before JSON parsing\n  headers: req.headers,\n  secret: process.env.GITHUB_WEBHOOK_SECRET,\n});\n\nif (!result.ok) {\n  res.status(result.status).json({ error: { code: result.code } });\n  return;\n}", "verify-webhook.ts (illustrative)")),
      s("next", "Next steps", p("Read [[quickstart|Quickstart]] to run the real test suite, [[database|Database & migrations]] for persistence status, or [[verification|Verification & evidence]] for exact commands and results."))
    ]
  };

  D.database = {
    id: "database", group: "advanced", title: "Database & migrations",
    summary: "Drizzle schema, lazy connection semantics, drafted governance migration, and what remains unproven against real PostgreSQL.",
    status: "partial", read: "5 min",
    body: [
      s("schema", "Schema and lazy client", p("`packages/db/src/index.ts` defines 55 tables and 20 unique indexes and exports a lazy `db` Proxy. Importing `@maecp/db` does **not** require `DATABASE_URL`; the first query calls `getPool()` and fails fast if the variable is missing. This fixed the earlier schema compilation defects tracked in TD-001.")),
      s("migrations", "Migration status", p("`packages/db/migrations/001_initial_schema.sql` exists in the repository. `002_governance_policies_and_approvals.sql` is drafted as an expand-only migration adding versioned org policies, approvals, indexes, and constraints. It has **not been applied** to a real PostgreSQL instance, and no Drizzle config or working `pnpm db:migrate` command has been verified."),
        co("blocked", "Unverified migration path", p("Do not assume the migration applies cleanly. Live PostgreSQL schema/constraint verification and a recorded delivery + approval round-trip are required before calling persistence operational. See [[blockers|Known blockers]]."))),
      s("stores", "Store kernels", p("Two pure store kernels with injected repository interfaces are tested deterministically: `WebhookDeliveryStore` (atomic delivery-ID claim, processed/ignored/failed states) and `GovernanceStore` (versioned policy activation, exact approval binding, human admin/owner decisions, separation of duties, atomic single-use consume, redacted audit events). Drizzle backends are typechecked but not live-verified.")),
      s("constraints", "Constraint and concurrency gaps", p("The following require live PostgreSQL integration tests: unique `webhook_deliveries.delivery_id` under concurrent retries (TD-008), unique `(org_id, version)` and single active policy slot, and conditional UPDATE `status = 'approved'` with exact binding under concurrent consume (TD-011)."))
    ]
  };

  D.verification = {
    id: "verification", group: "advanced", title: "Verification & evidence",
    summary: "Exact commands, results, and the line between deterministic kernel proof and unverified live integrations.",
    status: "verified", read: "5 min",
    body: [
      co("verified", "Local evidence snapshot (2026-12-31)", p("`pnpm typecheck` exit 0; `pnpm test` exit 0 (**12 files, 246 tests passed**). Equivalent direct Node checks also passed with a 4096 MB heap on constrained Windows shells.")),
      s("commands", "Canonical commands", c("powershell", "pnpm install --ignore-scripts\npnpm typecheck\npnpm test", "canonical.ps1"),
        p("Direct-equivalent commands on constrained Windows shells:"),
        c("powershell", "node --max-old-space-size=4096 .\\packages\\db\\node_modules\\typescript\\bin\\tsc -p tsconfig.tests.json --noEmit\nnode --max-old-space-size=4096 .\\packages\\db\\node_modules\\typescript\\bin\\tsc -p tsconfig.api.json --noEmit\nnode --max-old-space-size=4096 .\\node_modules\\vitest\\vitest.mjs run --config ./vitest.config.ts `\n  packages/agents-core/tests/conformance.test.ts packages/crypto/tests `\n  packages/policy/tests packages/github/tests packages/queue/tests `\n  packages/runner/tests packages/db/tests apps/api/tests", "verify-direct.ps1")),
      s("verified", "What is actually verified", t(["Area", "Evidence"], [
        ["Agent contract conformance", "12 deterministic mock-conformance tests; no live provider claims"],
        ["Crypto, policy, GitHub kernel, queue, runner specs", "Deterministic unit tests with injected doubles"],
        ["Webhook route", "8 deterministic tests; raw-body capture, HMAC, dedupe, redacted audit"],
        ["Governance kernel + store + HTTP boundary", "Deterministic tests; auth-injected route module, not mounted"],
        ["DB schema + store kernels", "Strict typecheck; webhook/governance kernel tests; Drizzle adapters typechecked only"]
      ])),
      s("unverified", "What is explicitly unverified", t(["Area", "Reason"], [
        ["Live PostgreSQL", "No DB instance, applied migrations, or concurrency/constraint proof"],
        ["Live GitHub App", "No real credentials or recorded webhook/PR round-trip"],
        ["Real Docker/Podman runner", "No runtime isolation proof or hostile-fixture execution"],
        ["Docker Compose self-host", "Build contexts, root scripts, healthcheck, and readiness gaps"],
        ["Provider adapters", "No live capability verification records"],
        ["Dashboard / CLI", "Not built"]
      ])),
      co("warning", "Rule of evidence", p("Mock/conformance tests are not live verification, and code existence is not completeness. Every release claim requires recorded commands, redacted results, and security checks. Sources: `README.md`, `docs/roadmap.md`, `docs/TODO.md`, `docs/tech-debt.md`."))
    ]
  };

  D.blockers = {
    id: "blockers", group: "troubleshooting", title: "Known blockers",
    summary: "The ordered P0–P2 gaps and tracked technical debt that prevent live integration and end-to-end self-hosting.",
    status: "blocked", read: "6 min",
    body: [
      co("blocked", "End-to-end self-host path does not work", p("Local deterministic verification works. Live integration and Compose startup are blocked on the items below. Do not follow an install recipe that implies otherwise.")),
      s("p0", "P0 — before any live integration", p("- [~] Make all of `apps/api` typecheck while preserving the pre-existing uncommitted `apps/api/routes/tasks.ts` changes (TD-002, TD-003). Non-`tasks` routes and API tests typecheck via `tsconfig.api.json`; `apps/api/index.ts` is excluded because it imports `tasks.ts`.\n- [ ] Align GitHub OAuth variables and callback path: `PUBLIC_BASE_URL` vs `MAECP_BASE_URL`, `/auth/callback` vs `/api/v1/auth/callback`; stop conflating App keys with OAuth credentials.\n- [ ] Wire `loadEnv()` / fail-fast config validation into API and worker entry points (TD-006).")),
      s("p1", "P1 — durability and isolation", p("- [~] `WebhookDeliveryStore` + processor against PostgreSQL: unique delivery-ID claim needs live integration test and applied migration (TD-008).\n- [ ] Implement `@maecp/queue` transitions over PostgreSQL with conditional updates on status + lease token; add concurrency/expiry tests.\n- [ ] Implement a real runner executing `@maecp/runner` specs with `shell: false`; verify hostile README/issue/test fixtures.\n- [~] Governance persistence: kernel + Drizzle backend + unmounted route + drafted expand-only SQL migration exist; live constraint/concurrency verification and mounted authenticated API wiring remain blocked (TD-011).\n- [ ] Implement GitHub App JWT + short-lived installation tokens downscoped per repository/task.")),
      s("p2", "P2 — self-hosting and product surfaces", p("- [ ] Fix Compose build contexts, add root `build`/`start` scripts, add API healthcheck and real DB readiness (TD-004, TD-005).\n- [ ] Establish `apps/web` dashboard with empty/stale states and no seeded data.\n- [ ] Reconcile `technical.md:533` with `docs/adr/adr-016-github-app-permissions.md` on `checks:write`.\n- [ ] Produce live provider capability verification records.")),
      s("operational", "Operational notes", p("**Unregistered repository (TD-010):** webhook audit processing fails closed with HTTP 500 and marks the delivery `failed`; GitHub retries until onboarding is resolved.\n**Secret in git history (TD-009):** commit `91219b2` added `.env` to history. Rotate any real secret that may have been present; history purge requires explicit owner approval. Never print or commit local `.env` values."))
    ]
  };

  D.faq = {
    id: "faq", group: "faq", title: "Frequently asked questions",
    summary: "Direct answers on what MAECP is, what works locally, and what is not yet safe to claim.",
    status: "verified", read: "4 min",
    body: [
      s("q1", "Is MAECP a coding agent?", p("No. MAECP is a self-hosted control plane around coding agents. It coordinates multiple agents across GitHub repositories without depending on a single model provider. Agents are untrusted workers behind explicit contracts; MAECP enforces policy, approvals, audit, and controlled execution boundaries. See [[providers|Provider-agnostic agents]].")),
      s("q2", "Can I self-host it end-to-end today?", p("Not yet. You can install the workspace and verify deterministic kernels locally (`pnpm install --ignore-scripts`, `pnpm typecheck`, `pnpm test`). Compose startup, applied migrations, GitHub App sign-in, and Docker runtime verification are blocked. See [[self-hosting|Self-hosting overview]] and [[blockers|Known blockers]].")),
      s("q3", "Does MAECP auto-merge or deploy?", p("No. There is no auto-merge or deploy path in the verified kernels, and GitHub branch protections and rulesets are not bypassed by design. Human approval binds the exact action, subject, revision, and policy version, and is consumed atomically once. See [[approvals|Human approvals]].")),
      s("q4", "Do passing tests mean live PostgreSQL, GitHub, or Docker works?", p("No. 246 passing tests verify deterministic kernels and specs with injected doubles. Live integrations remain unverified until recorded with real infrastructure and redacted evidence. See [[verification|Verification & evidence]].")),
      s("q5", "How is tenant isolation enforced?", p("Store operations are org-scoped. Webhook tenant identity is derived from `repositories.org_id`, never from payload fields; unregistered repositories fail closed. The governance HTTP boundary requires an injected trusted principal and never accepts actor identity from request bodies for activation or decisions. See [[tenancy|Tenancy & isolation]].")),
      s("q6", "Where do I find the source-of-truth docs?", p("This site is a styled presentation of the repository's evidence-based documentation. Source files: `README.md`, `docs/README.md`, `docs/roadmap.md`, `docs/TODO.md`, `docs/tech-debt.md`, `docs/adr/`, and `docs/articles/self-hosting-github-app-setup.md`."))
    ]
  };

  D.changelog = {
    id: "changelog", group: "changelog", title: "Changelog",
    summary: "Evidence-based history of local kernel work on branch feat/security-governance-kernel (pre-release).",
    status: "verified", read: "4 min",
    body: [
      co("neutral", "Pre-release snapshot", p("MAECP is in Phase 0 research and planning. Entries describe committed work on `feat/security-governance-kernel`, not a released version.")),
      s("2026-12-31", "2026-12-31 — Documentation & website", p("Product-facing `README.md` and `docs/README.md` added with verified-vs-unverified status labels. Dependency-free static website and styled hash-routed documentation built under `site/`, replacing raw markdown links with a designed knowledge base. Verification snapshot: typecheck exit 0; 246 tests across 12 files.")),
      s("2026-12-30", "2026-12-30 — Deterministic kernels & API boundary", p("`@maecp/crypto`, `@maecp/policy`, `@maecp/github`, `@maecp/queue`, and `@maecp/runner` implemented with deterministic tests. Webhook route rewired to raw-body HMAC + delivery dedupe + redacted audit. API baseline repaired for non-`tasks` routes via `tsconfig.api.json`; legacy broken routes replaced with explicit 501 stubs; governance HTTP boundary added (auth-injected, not mounted).")),
      s("2026-12-29", "2026-12-29 — Database schema & governance persistence", p("`@maecp/db` schema repaired (55 tables, 20 unique indexes) with lazy `db` proxy; `WebhookDeliveryStore` and `GovernanceStore` kernels + Drizzle backends typechecked; expand-only governance migration drafted (not applied).")),
      s("next", "Next milestone", p("See [[verification|Verification & evidence]] and [[blockers|Known blockers]] for the ordered work required before any live integration claim."))
    ]
  };
})();
