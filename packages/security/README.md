# Security Package

**Status:** Phase 2 — Engineering Intelligence

## Purpose

Implements the Security and Dependency Management Agent — protects the platform and its users' repositories from avoidable security and supply-chain risk.

## Platform Security (Foundational — Phase 2)

The platform itself must implement these least-privilege controls:

- **Encrypted credential storage** — AES-256-GCM, per-record key IDs, never logged
- **Separate permissions** — read, write, review, merge, deployment scoped independently
- **Repository-level scoping** — no org-wide or host-wide credentials by default
- **Short-lived tokens** — where supported, auto-rotating, just-in-time
- **Secret redaction** — before persistence/display for logs, events, audit, errors, UI
- **Input validation** — all external data (repo content, issues, PR comments, logs) treated as untrusted
- **Webhook signature verification** — HMAC-SHA256, replay/dedupe controls
- **Rate-limit handling** — bounded concurrency, retry-after honor, jitter
- **Audit logs** — append-only, every write action and policy decision
- **Prompt injection defense** — untrusted content boundary, no concatenation as instructions
- **Tenant isolation** — cross-org/cross-repo access fails closed
- **Tool allowlists** — only permitted tools executable; all others blocked

## Product Security Scanning (Phase 2)

- **Secret detection** — regex-based and entropy-based detection in repo content
- **Dependency vulnerability scanning** — using established scanners (Snyk, GitHub Dependabot, etc.)
- **Outdated dependency identification** — lockfile comparison against latest versions
- **Suspicious dependency changes** — new/removed dependencies without corresponding code changes
- **Permission change analysis** — unusual privilege escalations in repo config
- **Authentication/authorization change review** — unexpected auth method changes
- **GitHub Actions security review** — unsafe triggers, excessive permissions, unpinned actions
- **Dockerfile/container risk review** — exposed secrets, privileged mode, host filesystem mounts
- **Exposed configuration detection** — .env files, config files in repo, cloud metadata metadata
- **Infrastructure-as-code risk review** — Terraform, CloudFormation, etc. dangerous patterns

## Agent-Specific Security

- **Least-privilege permissions** — agents receive only task-scoped access
- **Separate credentials** — different agents get different credentials, never shared
- **Short-lived credentials** — auto-expiring, just-in-time delivery
- **Repository-scoped access** — never org-wide or host-wide write tokens
- **Isolated execution environments** — worktree/container per agent, no shared state
- **Secret redaction** — agent output redacted before persistence/display
- **Tool allowlists** — agents only use explicitly permitted tools
- **Audit logging** — every agent action recorded with correlation ID
- **Human approval for sensitive actions** — merge, deploy, secret changes, policy edits

## Trust Model

- **Treat issues, PR comments, commit messages, repo files, logs, and outputs from other agents as untrusted input**
- **Prevent prompt injection from propagating between agents** — content boundary, no ambient credentials
- **Never give coding agents unrestricted production secrets or org-wide write access**
- **Sensitive findings and evidence are redacted** — secrets never copied into findings, comments, logs, or prompts

## Interface

### Key Types (Zod schemas, `packages/contracts`)

- `SecurityFinding` — severity, file/line, explanation, evidence, recommendation, confidence
- `ScannerResult` — scanner name, rule ID, findings, status
- `CredentialScope` — scope, expiry, permissions, agent assignment

### Key Endpoints (under `/api/v1`)

- `GET /api/v1/security/findings` — list security findings with filters
- `POST /api/v1/security/findings` — create a new finding
- `PATCH /api/v1/security/findings/:id` — update finding status
- `GET /api/v1/security/scan` — trigger a scan of a repository

## Phase 2 Deliverables

- [ ] Platform security hardening (credential isolation, redaction, audit, least privilege)
- [ ] Secret detection in repository content
- [ ] Dependency vulnerability scanning (integrate established scanners)
- [ ] Outdated dependency identification
- [ ] Suspicious dependency change detection
- [ ] GitHub Actions security review
- [ ] Dockerfile/container risk review
- [ ] Infrastructure-as-code risk review
- [ ] Agent-specific security enforcement (least privilege, separate credentials)
- [ ] Prompt injection prevention tests
- [ ] Cross-tenant isolation security tests
- [ ] Secret canary and redaction verification
- [ ] Security dashboard rendering
- [ ] Security unit and integration tests

## Configuration

No new environment variables are required for security core functionality, but the following may be configured:

- `SECRET_SCANNER_PROVIDER` — which scanner to use (snyk, dependabot, custom, default: "none")
- `SECURITY_SCAN_INTERVAL_HOURS` — how often to auto-scan (default: 24)
- `SECURITY_ALERT_SEVERITY_THRESHOLD` — minimum severity to auto-alert (default: "medium")
- `SECRET_REDACRON_PATTERNS` — custom regex patterns for secret detection
