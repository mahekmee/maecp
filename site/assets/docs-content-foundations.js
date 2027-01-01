// Documentation content — foundations (Introduction, Getting Started, Installation & Setup).
(function () {
  const H = window.MAECP_HELPERS;
  const { code: c, callout: co, sec: s, table: t, inline: p } = H;
  const BT = String.fromCharCode(96);
  const b = function (x) { return BT + x + BT; };

  window.MAECP_GROUPS = [
    { id: "introduction", label: "Introduction", articles: ["welcome"] },
    { id: "getting-started", label: "Getting Started", articles: ["quickstart", "how-it-works"] },
    { id: "installation", label: "Installation & Setup", articles: ["self-hosting", "configuration"] },
    { id: "core-concepts", label: "Core Concepts", articles: ["tenancy", "policy", "approvals", "trust-boundaries"] },
    { id: "features", label: "Features", articles: ["webhooks", "queue", "runner", "audit"] },
    { id: "integrations", label: "Integrations", articles: ["github", "providers"] },
    { id: "api-reference", label: "API Reference", articles: ["webhook-api", "governance-api", "status-codes"] },
    { id: "sdks-examples", label: "SDKs & Examples", articles: ["kernels"] },
    { id: "advanced", label: "Advanced Guides", articles: ["database", "verification"] },
    { id: "troubleshooting", label: "Troubleshooting", articles: ["blockers"] },
    { id: "faq", label: "FAQ", articles: ["faq"] },
    { id: "changelog", label: "Changelog", articles: ["changelog"] }
  ];

  window.MAECP_DOCS = {
    welcome: {
      id: "welcome", group: "introduction", title: "Introduction to MAECP",
      summary: "MAECP is a self-hosted control plane that puts code-enforced policy, human approvals, and auditability in front of AI coding agents.",
      status: "verified", read: "3 min",
      body: [
        s("what-is-maecp", "What MAECP is",
          p("MAECP (Multi-Agent Engineering Control Plane) coordinates multiple AI coding agents across GitHub repositories. It is not a coding agent and is not tied to one model provider. Agents are treated as untrusted workers; permissions live in code, not in prompts."),
          p("The control plane owns tasks, ownership, policy, approvals, assessments, and audit. GitHub remains the source of truth for Git, pull requests, and CI (ADR-005)."),
          co("verified", "Current verification boundary", p("Deterministic kernels and specs are implemented and locally tested (typecheck exit 0; 246 tests across 12 files). Live PostgreSQL, GitHub App, Docker/Podman, Compose, dashboard, and CLI are **not** runtime-verified. See [[verification|Verification & evidence]]."))),
        s("why-it-exists", "Why it exists",
          p("Giving an agent repository write access without a governable boundary turns prompt instructions into a security control. MAECP separates proposal from authorization: an agent may propose an action, but policy decides whether it is allowed or requires approval, and a human decides the exact revision."),
          p("This design enforces four properties: default-deny policy, exact approval binding (action + subject + revision + policy version), separation of duties, and atomic single-use approval consumption.")),
        s("where-to-start", "Where to start",
          t(["Your goal", "Start here"], [
            [p("Evaluate the local kernel"), p("[[quickstart|Quickstart]] — verified local install and test commands")],
            [p("Understand the model"), p("[[how-it-works|How it works]] and [[policy|Policy engine]]")],
            [p("Run it yourself"), p("[[self-hosting|Self-hosting overview]] — read the blockers first")],
            [p("Audit the evidence"), p("[[verification|Verification & evidence]] and [[blockers|Known blockers]]")]
          ]))
      ]
    },

    quickstart: {
      id: "quickstart", group: "getting-started", title: "Quickstart: local verification",
      summary: "Install the workspace and verify the deterministic governance kernels on your machine — no credentials or external services required.",
      status: "verified", read: "4 min",
      body: [
        s("prerequisites", "Prerequisites", p("Use pnpm 10.0.0 (the lockfile is committed). Node.js LTS is required; Dockerfiles pin node:20-alpine. No database, GitHub credentials, or container runtime is needed for this path.")),
        s("install", "Install and verify",
          c("powershell", "git clone <your-maecp-repo> maecp\ncd maecp\npnpm install --ignore-scripts\npnpm typecheck\npnpm test", "local-dev.ps1"),
          co("verified", "What passed", p("Canonical commands pass locally: " + b("pnpm typecheck") + " exit 0 (" + b("tsconfig.tests.json") + " + " + b("tsconfig.api.json") + "), " + b("pnpm test") + " exit 0 (12 files, 246 tests). These verify deterministic kernels with injected doubles — not live integrations."))),
        s("oom-fallback", "If pnpm or tsc runs out of memory",
          p("On constrained Windows shells, invoke the workspace tools directly with a larger Node heap. This runs the same checks:"),
          c("powershell", "node --max-old-space-size=4096 .\\packages\\db\\node_modules\\typescript\\bin\\tsc -p tsconfig.tests.json --noEmit\nnode --max-old-space-size=4096 .\\packages\\db\\node_modules\\typescript\\bin\\tsc -p tsconfig.api.json --noEmit\nnode --max-old-space-size=4096 .\\node_modules\\vitest\\vitest.mjs run --config ./vitest.config.ts `\n  packages/agents-core/tests/conformance.test.ts packages/crypto/tests `\n  packages/policy/tests packages/github/tests packages/queue/tests `\n  packages/runner/tests packages/db/tests apps/api/tests", "verify-direct.ps1")),
        s("next", "Next steps", p("Read [[how-it-works|How it works]] for the operating model, [[policy|Policy engine]] for default-deny evaluation, or [[self-hosting|Self-hosting overview]] to see what blocks a real deployment."))
      ]
    },

    "how-it-works": {
      id: "how-it-works", group: "getting-started", title: "How it works",
      summary: "Three stages — assign, run isolated, review & approve — with the trust boundary drawn where agents become untrusted workers.",
      status: "partial", read: "5 min",
      body: [
        s("model", "The operating model",
          p("MAECP is the control plane around coding agents. Agents propose changes; MAECP evaluates policy, gates risky actions behind human approval, and records a redacted audit trail."),
          c("text", "GitHub webhooks / API\n        |\n        v\nAPI / Control Plane  -- policy, approvals, audit, dedupe\n        |                         |\n        v                         v\nPostgreSQL store kernels    Queue / lease state machine\n        \\                         /\n         \\                       v\n          \\--------> Runner / isolated workspace\n                          |\n                    untrusted coding agents\n                          |\n                          v\n                 GitHub PR / checks (target)", "control-plane topology")),
        s("assign", "01 / Assign",
          p("Work is intended to be bound to a tenant, repository, revision, and scope before any agent runs. Policy evaluation fails closed on unknown actions or out-of-scope paths."),
          co("partial", "Status", p("Policy schemas and governance store kernels are verified. Full authenticated task intake is not mounted; several legacy API routes are explicit 501 stubs. See [[governance-api|Governance API]]."))),
        s("run", "02 / Run in an isolated workspace",
          p("Agents run as untrusted workers against leased workspaces. The " + b("@maecp/queue") + " state machine defines claim/start/renew/complete/fail/cancel transitions with lease fencing; " + b("@maecp/runner") + " builds scrubbed environments and container specs with " + b("shell: false") + "."),
          co("blocked", "Status", p("Specs and state transitions are deterministically verified. Durable PostgreSQL leases, real Docker/Podman execution, and hostile-fixture isolation proof are not built or verified. See [[queue|Queue & leases]] and [[runner|Runner isolation]]."))),
        s("review", "03 / Review and approve",
          p("A human reviews the diff, checks, and redacted audit events. Approval is bound to exact " + b("action") + ", " + b("subjectId") + ", " + b("revision") + ", and " + b("policyVersion") + ". The requester cannot decide their own approval, and approval consume is atomic and single-use."),
          co("partial", "Status", p("The governance kernel and an auth-injected HTTP route module are verified locally. Mounted authenticated API wiring, applied DB constraints, live GitHub PR round-trips, and the approval UI are blocked or not built. See [[approvals|Human approvals]].")))
      ]
    },

    "self-hosting": {
      id: "self-hosting", group: "installation", title: "Self-hosting overview",
      summary: "What a real MAECP deployment requires, which files exist today, and which blockers must be resolved before calling it installed.",
      status: "blocked", read: "6 min",
      body: [
        co("blocked", "Read before deploying", p("**The end-to-end self-host path does not currently work.** Local kernel verification works; Compose startup, applied migrations, real health checks, and GitHub sign-in do not. This page documents the intended topology and exact blockers so operators do not follow a false install recipe.")),
        s("intended-topology", "Intended topology",
          p("The repository includes " + b("deploy/compose/docker-compose.yml") + " with " + b("db") + " (PostgreSQL 15), " + b("api") + ", " + b("worker") + ", and " + b("web") + " services, plus Dockerfiles under " + b("deploy/api") + ", " + b("deploy/worker") + ", and " + b("deploy/web") + "."),
          t(["Component", "Current state"], [
            ["PostgreSQL 15 + migrations", p(b("001_initial_schema.sql") + " exists; " + b("002_governance_policies_and_approvals.sql") + " is drafted, **not applied**. No Drizzle config file found; " + b("pnpm db:migrate") + " is unverified.")],
            ["API", p("Non-tasks routes typecheck; " + b("apps/api/index.ts") + " is excluded from baseline because it imports unowned broken " + b("apps/api/routes/tasks.ts") + ".")],
            ["Worker", p("No durable PostgreSQL queue/lease implementation or real runner execution.")],
            ["Web dashboard", p(b("apps/web/") + " is absent; the Compose " + b("web") + " service cannot build.")]
          ])),
        s("github-app", "GitHub App and OAuth configuration",
          p("Create a GitHub App with least-privilege repository permissions (Metadata: Read; Contents: Read/write on platform-owned branches; Pull requests: Read/write; Issues: Read; Checks: Read — note ADR-016 lists " + b("checks:write") + ", an unresolved discrepancy). Subscribe only to the allowlisted webhook events: " + b("push") + ", " + b("pull_request") + ", " + b("pull_request_review") + ", " + b("pull_request_review_comment") + ", " + b("issues") + ", " + b("issue_comment") + "."),
          co("warning", "Known configuration mismatches", p("Auth code reads " + b("PUBLIC_BASE_URL") + " and redirects to " + b("/auth/callback") + ", while the registered route is " + b("/api/v1/auth/callback") + " and the schema uses " + b("MAECP_BASE_URL") + ". Sign-in also conflates GitHub App credentials with a separate OAuth App. See [[blockers|Known blockers]]."))),
        s("secrets", "Secrets and credentials",
          p("Never commit real credentials or print local " + b(".env") + ". Generate your own " + b("MAECP_ENCRYPTION_KEY") + " (base64 32-byte) and " + b("MAECP_SESSION_SECRET") + " locally. A .env file exists in git history (" + b("91219b2") + "); treat any secret that ever lived there as compromised and rotate it."),
          co("warning", "Fail-fast is not wired", p(b("loadEnv()") + " validation exists in " + b("packages/config") + " but neither API nor worker entry points call it. Missing-config behavior is unverified. See [[configuration|Configuration]]."))),
        s("blockers-list", "Blockers to resolve first", p("See the complete list in [[blockers|Known blockers]]. In order: repair " + b("tasks.ts") + " and mount authenticated governance routes, wire fail-fast config, fix Compose build contexts and root build/start scripts, add API healthcheck + DB readiness, apply and verify migrations on real PostgreSQL, then verify a recorded webhook round-trip."))
      ]
    },

    configuration: {
      id: "configuration", group: "installation", title: "Configuration",
      summary: "Environment variables declared in .env.example and packages/config, their purpose, and where validation is or is not enforced.",
      status: "blocked", read: "5 min",
      body: [
        s("source-of-truth", "Source of truth",
          p("Variable names follow " + b(".env.example") + " and the Zod schema in " + b("packages/config/src/index.ts") + ". Values below are names and purposes only — generate your own locally; never commit real values."),
          t(["Variable", "Purpose", "Status"], [
            [b("NODE_ENV"), "Runtime mode: development | test | production.", "Required in schema"],
            [b("DATABASE_URL"), "PostgreSQL connection string.", "Required; lazy db proxy fails fast on first use"],
            [b("MAECP_ENCRYPTION_KEY"), "Base64 32-byte master key for stored credentials.", "Required, min 44 chars"],
            [b("MAECP_SESSION_SECRET"), "Signs session material; distinct from encryption key.", "Required, min 32 chars"],
            [b("MAECP_BASE_URL"), "Public base origin.", "Mismatch with auth code reading PUBLIC_BASE_URL [blocked]"],
            [b("GITHUB_APP_ID") + " / " + b("GITHUB_APP_PRIVATE_KEY"), "App JWT and installation tokens.", "Required for GitHub features; not in base schema"],
            [b("GITHUB_WEBHOOK_SECRET"), "HMAC secret for webhook signature verification.", "Required for webhooks; fail-closed 503 if unset"],
            [b("GITHUB_CLIENT_ID") + " / " + b("GITHUB_CLIENT_SECRET"), "Separate OAuth App for dashboard sign-in.", "[blocked] auth code uses App credentials instead"],
            [b("MAECP_RUNNER_MODE"), "local (trusted dev only) or container (production guidance).", "Local mode provides no host isolation"],
            [b("MAECP_TELEMETRY"), "Telemetry toggle.", "Off by default"]
          ])),
        s("validation", "Validation is not wired",
          co("blocked", "Fail-fast gap", p("The Zod config schema exists but API and worker entry points currently load dotenv without calling " + b("loadEnv()") + " / " + b("validateEnv()") + ". Wire fail-fast validation before exposing any HTTP route publicly.")),
          c("typescript", "// Intended startup boundary (not yet wired in apps/api or apps/worker)\nimport { loadEnv } from \"@maecp/config\";\n\nconst env = loadEnv(process.env); // fails fast on missing/invalid secrets", "config-boundary.ts (intended)")),
        s("rotation", "Secret rotation note", p("Commit " + b("91219b2") + " added .env to git history. Rotate any real values that may have been committed. History purge requires explicit owner approval."))
      ]
    }
  };
})();
