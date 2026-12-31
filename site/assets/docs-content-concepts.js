// Documentation content — Core Concepts and Features.
(function () {
  const H = window.MAECP_HELPERS;
  const { code: c, callout: co, sec: s, table: t, inline: p } = H;
  const D = window.MAECP_DOCS;
  const BT = String.fromCharCode(96);
  const b = function (x) { return BT + x + BT; };

  D.tenancy = {
    id: "tenancy", group: "core-concepts", title: "Tenancy & isolation",
    summary: "Every governance and webhook operation is organization-scoped; tenant identity is derived from trusted repository mapping, never from payload fields.",
    status: "verified", read: "4 min",
    body: [
            s("org-boundary", "Organization as the trust boundary",
        p("All persistent records in " + b("packages/db") + " carry " + b("org_id") + " with foreign keys to " + b("organizations(id)") + ". Policy versions and approval requests are looked up with explicit org scope; cross-tenant reads and decisions are rejected by both the pure store kernel and the Drizzle backend queries.")),
      s("webhook-tenancy", "Webhook tenant resolution",
        p("Webhook audit events require " + b("audit_events.org_id") + ". The webhook route resolves tenant identity via " + b("repositories.org_id") + " from the delivery store - not from any field in the GitHub payload. This prevents a crafted payload from attributing events to another organization."),
        co("warning", "Unregistered repositories", p("An unregistered repository causes the audit processor to fail closed (HTTP 500, delivery marked " + b("failed") + ") because " + b("audit_events.org_id") + " is required. GitHub retries until the repository is onboarded. Tracked as TD-010; see [[blockers|Known blockers]]."))),
s("route-auth", "Authenticated principal boundary",
        p("The governance HTTP boundary in " + b("apps/api/routes/governance.ts") + " never authenticates by itself. It requires an injected " + b("getPrincipal(req)") + " from a trusted auth/session layer and never accepts actor identity from the request body for policy activation or decisions."),
        c("typescript", "export interface GovernanceRouteDeps {\n  store: GovernanceRouteStore;\n  /** Must resolve identity from trusted auth context, not request body. */\n  getPrincipal: (req: Request) => Promise<PrincipalResult> | PrincipalResult;\n  now?: () => Date;\n}", "apps/api/routes/governance.ts (excerpt)"),
        co("partial", "Not yet mounted", p("The route module is deterministic and tested with injected principals, but it is **not mounted** in " + b("apps/api/index.ts") + " until the unowned " + b("tasks.ts") + " is repaired and real authenticated authz is wired.")))
    ]
  };

  D.policy = {
    id: "policy", group: "core-concepts", title: "Policy engine",
    summary: "A deterministic, default-deny policy engine evaluates actions against role, risk, autonomy level, and path scope outside any model.",
    status: "verified", read: "5 min",
    body: [
      s("why-deterministic", "Deterministic, outside the model",
        p("ADR-006 places the policy engine outside models so permissions, scope, approvals, and forbidden actions are enforced by code rather than language-model judgment. " + b("@maecp/policy") + " exposes " + b("evaluatePolicy") + ", " + b("PolicyConfigSchema") + ", and the " + b("ACTION_CATALOG") + " / " + b("FORBIDDEN_ACTIONS") + " catalogs.")),
      s("evaluation", "Evaluation outcomes",
        p("An evaluation returns one of three effects: " + b("allow") + ", " + b("deny") + ", or " + b("require_approval") + ", with a structured " + b("PolicyCode") + " explaining the decision. The engine checks action catalog membership, forbidden actions, role rank (" + b("viewer < member < admin < owner") + "), autonomy level, sensitive paths, and out-of-scope files."),
        t(["Input", "Examples / role"], [
          [b("principal"), "User, agent, or service principal with role, orgId, and actor identity"],
          [b("action"), "Catalog action such as github.pr.create, github.pr.merge, repo.file.write (forbidden/denied by policy)"],
          [b("resource"), "Tenant, repository, branch, paths, revision, and sensitivity flags"],
          [b("policy"), "Validated PolicyConfig with version and autonomyLevel bound by the server"]
        ])),
      s("paths", "Path scope and sensitive files",
        p("Path helpers in " + b("packages/policy/src/paths.ts") + " normalize repository paths, reject traversal/absolute paths, compile glob patterns, detect Git internal paths, and evaluate " + b("DEFAULT_SENSITIVE_PATTERNS") + " plus " + b("SENSITIVE_PATH_EXCEPTIONS") + ". " + b("findOutOfScopeFiles") + " lets callers reject attempts that touch paths outside the granted scope."),
        c("typescript", "import { evaluatePolicy, PolicyConfigSchema } from \"@maecp/policy\";\n\n// Version is bound server-side from the active organization policy.\nconst config = PolicyConfigSchema.parse({ version: \"2026-12-01\", autonomyLevel: 2 });\nconst decision = evaluatePolicy({ /* principal, action, resource, policy: config */ });\n\n// decision.effect: \"allow\" | \"deny\" | \"require_approval\"", "policy-evaluation.ts (illustrative)")),
      s("versions", "Versioned activation", p(b("organization_policies") + " stores immutable versioned configurations per org with a unique " + b("(org_id, version)") + " index and a single active slot. Only human admins/owners may activate a policy; " + b("activatePolicy") + " validates config and binds the version from the server. See [[approvals|Human approvals]] and [[database|Database & migrations]]."))
    ]
  };

  D.approvals = {
    id: "approvals", group: "core-concepts", title: "Human approvals",
    summary: "Approvals bind the exact action, subject, revision, and policy version, enforce separation of duties, and are consumed atomically once.",
    status: "verified", read: "6 min",
    body: [
      s("binding", "Exact binding",
        p("An approval is not a general permission grant. " + b("createApprovalRequest") + " and " + b("validateApproval") + " bind it to " + b("action") + ", " + b("subjectId") + ", " + b("revision") + ", and " + b("policyVersion") + ", plus an expiry and the requester identity. Any mismatch at consumption fails closed."),
        c("typescript", "import { createApprovalRequest, consumeApproval } from \"@maecp/policy\";\n\n// Approval is bound to exact action, subject, revision, and policy version.\nconst approval = createApprovalRequest({\n  id: \"apr-2\",\n  orgId: \"11111111-1111-4111-8111-111111111111\",\n  action: \"github.pr.create\",\n  subjectId: \"repo-1\",\n  revision: \"abc123\",\n  policyVersion: \"2026-12-01\",\n  requestedById: \"admin-1\",\n  requestedByKind: \"user\",\n  ttlMs: 60000,\n  now: new Date(\"2026-12-31T00:00:00.000Z\"),\n});", "approval-request.ts (illustrative)")),
      s("separation", "Separation of duties", p("Only human " + b("admin") + " or " + b("owner") + " actors may activate policy or decide approvals. The requester cannot decide their own approval (" + b("self_approved") + " denial), and the decision actor must be a human user. Agents and service actors cannot approve.")),
      s("consume", "Atomic single-use consume", p("The Drizzle backend performs a conditional update guarded by " + b("status = 'approved'") + " and the exact binding fields, changing status to " + b("consumed") + ". A replay or concurrent second consume cannot succeed. The store kernel tests this deterministically; **live PostgreSQL concurrency is not yet verified** (TD-011)."),
        co("verified", "Verified vs unverified", p("Pure kernel, governance store kernel, and auth-injected HTTP boundary are locally verified. Applied SQL migration, real conditional-UPDATE concurrency, audit persistence, and mounted authenticated routes remain blocked. See [[governance-api|Governance API]] and [[database|Database & migrations]].")))
    ]
  };

  D["trust-boundaries"] = {
    id: "trust-boundaries", group: "core-concepts", title: "Trust boundaries",
    summary: "What MAECP trusts, what it treats as untrusted data, and why prompts are never a security boundary.",
    status: "verified", read: "4 min",
    body: [
      s("untrusted", "Untrusted inputs", p("ADR-007 establishes that repository content, agent/model output, and issue/PR text are untrusted data. Agent output is an untrusted proposal, not an authorization. Webhook payloads are untrusted until raw-body HMAC verification succeeds.")),
      s("trusted", "Trusted inputs",
        p("The trusted side consists of: verified raw webhook bytes with a valid signature and unique delivery ID, repository-to-org mapping in PostgreSQL, authenticated human session principals (once wired), and server-bound active policy versions."),
        t(["Boundary", "Trusted", "Untrusted"], [
          ["Webhook ingestion", "HMAC + raw body + dedupe + repositories.org_id", "Payload fields, claimed tenant IDs, headers other than signature"],
          ["Agent execution", "Policy engine, lease token, scrubbed environment", "README/issue/test content, model proposals, tool output"],
          ["Approval", "Authenticated human admin/owner principal", "Body-supplied actor IDs, requester self-decision"]
        ])),
      s("no-bypass", "No bypass paths", p("Verified kernels contain no auto-merge/deploy path and no GitHub protection bypass. GitHub remains authoritative for branch protection and PR checks. " + b("FORBIDDEN_ACTIONS") + " denies operations that would escalate privileges or alter protection rules."))
    ]
  };

  D.webhooks = {
    id: "webhooks", group: "features", title: "Webhooks",
    summary: "Raw-body HMAC verification, event allowlisting, delivery deduplication, and redacted audit events at the API boundary.",
    status: "partial", read: "5 min",
    body: [
      s("verification", "Verify exact raw bytes",
        p(b("apps/api/routes/webhooks.ts") + " registers raw-body capture before " + b("express.json()") + " and calls " + b("verifyGitHubWebhook") + " from " + b("@maecp/github") + ". Signatures are checked with " + b("verifyGitHubSignature") + " (SHA-256 HMAC, timing-safe comparison) over the exact bytes received. Missing secret fails closed with HTTP 503; invalid signature returns 401; oversized bodies return 413."),
        c("typescript", "import { verifyGitHubWebhook, DEFAULT_MAX_WEBHOOK_BODY_BYTES } from \"@maecp/github\";\n\n// Exact raw bytes + secret; never re-serialize JSON before verifying.\nconst result = verifyGitHubWebhook({\n  rawBody,\n  headers: req.headers,\n  secret: process.env.GITHUB_WEBHOOK_SECRET,\n  maxBodyBytes: DEFAULT_MAX_WEBHOOK_BODY_BYTES,\n});", "webhook-verification.ts (illustrative)")),
      s("allowlist", "Event allowlist", p(b("GITHUB_WEBHOOK_EVENTS") + " and " + b("ALLOWED_EVENT_ACTIONS") + " define the accepted set: " + b("push") + ", " + b("pull_request") + ", " + b("pull_request_review") + ", " + b("pull_request_review_comment") + ", " + b("issues") + ", " + b("issue_comment") + ". Other events are ignored with a recorded reason.")),
      s("dedupe", "Delivery deduplication", p(b("WebhookDeliveryStore") + " (" + b("packages/db/src/webhookStore.ts") + ") claims a delivery using unique " + b("webhook_deliveries.delivery_id") + " before processing, then records processed/ignored/failed state. The unique constraint is essential under concurrent GitHub retries — **live uniqueness/concurrency is not verified yet** (TD-008).")),
      s("audit", "Redacted audit", p(b("redactSecrets") + " / " + b("redactWebhookPayloadForStorage") + " strip sensitive values before audit writes. Errors are redacted before logging. See [[audit|Audit & redaction]]."),
        co("partial", "Deterministic only", p("Route tests use injected doubles (8 tests pass). No live GitHub delivery round-trip or PostgreSQL persistence proof has been recorded.")))
    ]
  };

  D.queue = {
    id: "queue", group: "features", title: "Queue & leases",
    summary: "A durable queue state machine with lease fencing, backoff, and expired-lease reclaim — currently verified as a deterministic spec.",
    status: "partial", read: "4 min",
    body: [
      s("state-machine", "State transitions",
        p(b("@maecp/queue") + " defines " + b("JobStatus") + " and pure transitions: " + b("createQueuedJob") + ", " + b("claimJob") + ", " + b("startJob") + ", " + b("renewLease") + ", " + b("completeJob") + ", " + b("failJob") + ", " + b("cancelJob") + ", and " + b("reclaimExpiredLease") + ". Failures are typed (" + b("invalid_state") + ", " + b("lease_mismatch") + ", " + b("lease_expired") + ", etc.) so callers cannot advance a job without owning its lease.")),
      s("backoff", "Backoff", p(b("computeBackoffMs(attemptCount, baseMs, maxMs)") + " provides deterministic retry delays for transient failures."),
        co("blocked", "Durable runtime not built", p("PostgreSQL-backed conditional updates on status + lease token (transactional fencing) and concurrency/expiry integration tests are still open in [[blockers|Known blockers]] and the roadmap.")))
    ]
  };

  D.runner = {
    id: "runner", group: "features", title: "Runner isolation",
    summary: "Scrubbed environments and hardened container specs for untrusted agent execution — specified and tested, not yet executed on a real runtime.",
    status: "partial", read: "4 min",
    body: [
      s("spec", "Container spec builders",
        p(b("@maecp/runner") + " provides " + b("buildScrubbedEnvironment") + " (removes unapproved secrets/env vars) and " + b("buildContainerRunSpec") + " (container options, limits, " + b("shell: false") + "). ADR-010 states that local subprocess runner mode is **trusted development only** and container isolation is required for production."),
        c("typescript", "import { buildContainerRunSpec, ENV_POLICY_NOTE } from \"@maecp/runner\";\n\n// ENV_POLICY_NOTE: \"local mode is trusted development only and is not a security boundary\"\nconst spec = buildContainerRunSpec({ /* image, limits, scrubbed env, shell: false */ });", "runner-spec.ts (illustrative)")),
      s("verification-gap", "What remains", co("blocked", "Not runtime-verified", p("No real Docker/Podman execution, no hostile README/issue/test fixture verification, and no Compose runner startup. See [[verification|Verification & evidence]].")))
    ]
  };

  D.audit = {
    id: "audit", group: "features", title: "Audit & redaction",
    summary: "Security-relevant transitions are emitted as redacted audit events; webhook and governance kernels both fail closed without an audit sink.",
    status: "partial", read: "4 min",
    body: [
      s("events", "What is recorded", p("Governance kernel (" + b("GovernanceAuditSink") + ") emits events for policy activation, approval request/decision/consume, and denials. Webhook route emits redacted verification/processing outcomes with correlation IDs.")),
      s("redaction", "Redaction",
        p(b("redactSecrets") + " and " + b("redactValue") + " in " + b("@maecp/crypto") + " mask token-shaped and key-shaped values before storage or logging. Route errors are logged as compact redacted codes, not raw payloads."),
        c("typescript", "import { redactSecrets, redactValue } from \"@maecp/crypto\";\n\nconst safeMessage = redactSecrets(rawErrorText);\nconst safeRecord = redactValue(eventPayload);", "redaction.ts (illustrative)"),
        co("partial", "Persistence unverified", p("Redaction is deterministically tested; persisting audit rows in a real PostgreSQL instance alongside migrations and webhook/governance flows is not yet verified.")))
      ]
    };
})();
