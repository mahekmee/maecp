# ADR-016: GitHub App Permission and Webhook Baseline

**Status:** Phase 0 Spike (Required before Phase 1)  
**Context:** MAECP's GitHub integration must begin with a documented permission set, installation-token scoping, webhook event allowlist, and rate-limit handling. Personal token fallbacks, if any, must have reduced capabilities and explicit security limits.  
**Decision:** Primary authentication is GitHub App with short-lived installation tokens scoped to the minimum required permissions. MVP permissions (written as `GITHUB_APP_` env vars) include:
- Metadata: `repositories:read`, `members:read`
- Contents: `contents:read`, `contents:write` (for platform branches/PRs)
- Checks: `checks:read`, `checks:write` (for workflow run/job reporting)
- Actions: `actions:read` (for CI run/job metadata ingestion)
- Pull requests: `pull_requests:write` (platform-owned PR creation); `pull_requests:read` (PR analysis)
- Issues: `issues:read` (and write only if comment/label actions are needed)
- Webhooks: configured on the App; `X-Hub-Signature-256` verification mandatory
If a personal-token fallback is needed for local developer trials, it must be scoped to a single repository, must not request org-wide access, and every reduced-capability UI surface must be documented and labeled accordingly.  
**Evidence required before Phase 1:**
1. Working GitHub App OAuth flow against a test organization; verified that installation tokens can be minted and short-lived.
2. Test repository: branches, commits, PRs, issues, CI runs, and webhooks ingested with valid signatures and deduped delivery IDs.
3. Revocation and renewal process tested; tokens are never logged or persisted in plaintext.
4. Rate-limit handling documented and exercised: retry-after respected, concurrency bounded, stale sync state surfaced.
**Consequences:** All GitHub API calls go through a single guarded API client with policy checks. App permissions are explicitly listed in UI and env config. Personal tokens are never preferred and any fallback is transparently reduced.
**Open questions:** Secondary rate-limit behavior beyond documented GitHub headers; whether workflow_dispatch or repository_dispatch webhook events are needed and how they're scoped; GitHub Enterprise Server requirements later.
