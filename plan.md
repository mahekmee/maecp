# MAECP Product Plan

**Status:** Draft for Phase 0 validation  
**Last updated:** 2026-12-25  
**Owner:** Product direction and scope. Implementation details belong in `architecture.md` and `technical.md`.

## 1. Purpose of this document

This document defines **what MAECP is, who it is for, what it does in each release, what it deliberately does not do, and how success is judged**. It is the product source of truth. If implementation reality requires changing scope or success criteria, update this document explicitly rather than quietly diverging from it.

## 2. Vision

Developers increasingly run several AI coding agents at once: Claude Code, OpenAI Codex, OpenCode, Cursor agents, GitHub Copilot coding agent, Aider, Continue, and custom MCP-compatible tools. Each agent can edit files, run tests, create branches, open pull requests, and make architectural decisions. None of them reliably knows what the others are doing.

The result is coordination failure: duplicate implementations, overlapping edits, incompatible assumptions, stale branches, noisy PRs, failing CI, security drift, runaway retries, unclear costs, and little evidence of what actually happened.

**MAECP is an open-source Multi-Agent Engineering Control Plane.** It is an AI engineering manager for AI engineering workers. It coordinates existing coding agents instead of replacing them.

> One place to assign work, isolate execution, prevent collisions, verify the combined result, understand CI, control risk, and audit every action.

### What MAECP is not

- Not a coding agent, foundation model, or IDE.
- Not a generic workflow builder or CI runner.
- Not an autonomous merger or deployer.
- Not a dashboard over invented demo data.
- Not a replacement for GitHub permissions, reviews, branch protection, or human judgment.

## 3. Target users and jobs

### Primary users

- **Solo developers running several agents:** need one place to see what each agent is doing, avoid duplicate work, and stop paying for repeated failed attempts.
- **Platform and developer-productivity teams:** need safe, governed multi-agent execution across repositories with auditability and cost visibility.
- **Open-source maintainers:** need help triaging contributions, reviewing agent-authored PRs, and protecting project conventions without adding review burden.
- **Engineering managers and tech leads:** need evidence of throughput, quality, risk, and cost rather than anecdotal claims.

### Jobs to be done

1. "When I have several agents, show me what each is working on and stop them colliding."
2. "Before an agent starts, tell me what existing work, files, issues, and PRs it may affect."
3. "Give each agent an isolated workspace and only the access its task needs."
4. "When an agent opens a PR, tell me what it changed, whether it matches its task, and what is missing."
5. "When two changes conflict, determine whether this is a mechanical merge or an unresolved product decision."
6. "When CI fails, tell me why with evidence and the smallest safe next action."
7. "Before I merge, show me whether this works together with the other agent changes already in flight."
8. "Tell me which agents and task types are reliable, expensive, or slow using real outcomes."

## 4. Product principles

1. **Coordination over duplication.** Assign clear ownership and one source of truth for active work.
2. **Verification over blind automation.** Actions are evidence-checked, test-backed, policy-bound, and reversible where possible.
3. **Security over unrestricted autonomy.** Permission is enforced outside prompts and models. Sensitive actions require approval.
4. **Measurable performance over marketing claims.** Baseline and measure before and after. Show unknown when data is absent.
5. **Extensibility over vendor lock-in.** Agents, Git hosts, CI systems, reviewers, scanners, and notifications connect through capability-aware boundaries.

### The four product pillars

1. **Coordination:** shared tasks, dependencies, ownership, scheduling, and isolated execution.
2. **Conflict prevention and safe resolution:** prevent overlap where possible; resolve only when intent is understood and verified.
3. **Integration validation:** prove that changes from multiple agents work together.
4. **Controlled CI/CD repair:** diagnose failures, propose targeted repairs, and prove claimed improvements.

## 5. Problem statement and evidence plan

### Working hypothesis

Multi-agent development fails less because individual agents cannot write code and more because the system around them lacks shared state, ownership, isolation, and verification. Individually correct changes can be incompatible when combined. Cross-agent changes may conflict more often than single-agent changes, and manual coordination does not scale.

Phase 0 must validate this hypothesis with current evidence: existing tools, user interviews or community reports, incident patterns, and provider capabilities. Claims from blog posts or studies must be treated as leads, not product facts. No study result may be used in marketing without checking the primary source and its scope.

### Why existing tools are insufficient

- Coding agents optimize their own session, not the whole repository across agents.
- GitHub shows resulting branches and PRs but not intent, live ownership, or cross-agent task dependencies.
- CI tools diagnose pipeline mechanics but usually do not connect a failure to an agent task, ownership, or a safe repair workflow.
- Review bots comment on a single PR without knowing about competing PRs, other in-flight edits, or integration state.
- Project trackers record tasks but not worktrees, attempts, token usage, changed files, or whether an agent stayed in scope.
- Individual agent dashboards show one vendor's activity, not a multi-vendor control plane.

MAECP's differentiator is not one more bot. It is shared state and enforced coordination across agents, repositories, tasks, changes, and verification.

## 6. Product model

### Two kinds of agents

1. **Coding worker agents:** external coding tools such as Claude Code, Codex, and OpenCode. They receive a task brief, work in an isolated workspace, and return changes or an execution result. Their capabilities vary and must be declared.
2. **Platform agents:** MAECP capabilities such as GitHub Intelligence, PR Manager, Conflict Manager, CI Intelligence, reviewers, Security, Integration, Memory, and Cost. These are platform modules, not external coding tools. They may combine deterministic logic with model-assisted reasoning through a separate model gateway, but policy enforcement and authoritative checks never depend on a model.

Platform agents do not review their own work as independent evidence. A coding agent does not approve its own PR, and the model that authored a change is not the sole reviewer of that change.

### Core concepts

- **Task:** a unit of intended work with acceptance criteria, repository, scope, owner, dependencies, and status.
- **Task attempt:** one execution of a task by a coding agent in an isolated workspace. Retries create new attempts with preserved history.
- **Ownership record:** a time-bounded claim over declared files or components used to coordinate concurrent work.
- **PR assessment:** an explainable health and risk summary derived from diff, CI, reviews, conflicts, policy, and task fit.
- **Finding:** an evidence-backed review, security, CI, or repository finding with severity, location, confidence, and recommended action.
- **Integration run:** an isolated attempt to combine selected changes with a base revision, run validation, and report whether they work together.
- **Approval:** a time-bound, subject-specific human authorization for a sensitive action.
- **Autonomy level:** the maximum action class permitted for a scope, with policy and approvals still applied.

### Autonomy levels

| Level | Name | Meaning |
|---|---|---|
| 0 | Observe | Monitor and report; no repository changes. |
| 1 | Recommend | Analyze and propose changes or actions without modifying repositories. |
| 2 | Assisted execution | Prepare branches, changes, and PRs; humans approve sensitive actions. |
| 3 | Controlled automation | Automatically perform predefined low-risk operations under explicit policy, within strict boundaries. |
| 4 | Advanced autonomy | Coordinate tasks, repair eligible failures, and resolve safe conflicts within policy. Merges, production deployments, destructive actions, and protected-branch changes still need explicit authorization. |

Autonomy is configurable per organization, repository, agent, task type, and operation. The highest configured level never overrides an approval rule, GitHub protection, or forbidden-action policy.

- **MVP:** enforce Levels 0–2. Level 3 is available only for a small, explicit allowlist of non-code metadata actions, disabled by default. Level 4 is unavailable.
- **V2:** Level 3 for policy-approved branch refresh, conflict resolution, and CI repair PRs that pass validation; limited Level 4 coordination where policy permits.
- **V3:** broader Level 4 within policy, still never autonomous merge or production deployment.

## 7. Core user journeys

### J1 — Connect a repository

A developer self-hosts MAECP, signs in, creates an organization, installs the GitHub App on selected repositories, and sees real branches, PRs, workflow runs, and recent activity. Webhooks keep state fresh; an initial backfill completes history. Missing permissions are explained in plain language.

### J2 — Register coding agents

The developer registers a Claude Code, Codex, or OpenCode instance with its model and credentials. MAECP runs a health check and displays a capability card: what the provider supports, what is unsupported, and what is unverified. Unsupported controls are disabled with an explanation. Credentials are stored encrypted and never shown again in full.

### J3 — Assign work without collisions

A task is created manually or imported from an issue. MAECP proposes related open work, a likely file scope, and dependencies. The developer confirms scope and assignment. A second task that overlaps an active ownership claim is blocked, serialized, or requires an explicit coordination decision.

### J4 — Run agents concurrently

Two non-overlapping tasks run in separate worktrees with separate attempts. The dashboard shows live status where the provider supports it. Each attempt records logs, files changed, commits, duration, usage where available, errors, and retries. The platform — not the coding agent — performs the authorized push and PR creation.

### J5 — Review an agent PR

The PR page shows the responsible agent, task, diff, changed files, CI, conflicts, scope deviations, independent review findings, risk, and suggested actions. A finding without evidence is suppressed or marked low confidence, not presented as fact. The platform never approves or merges on its own.

### J6 — Diagnose failed CI

A failed workflow appears with the failed job and step, redacted log excerpts, classification, confidence, likely root cause, and recommended action. A deterministic failure is not retried in a loop. If repair is allowed, the fix is proposed as a branch or PR and validated.

### J7 — Detect and handle overlap

Two PRs touch the same component. MAECP shows the overlap before merge, explains whether Git sees a direct conflict or a semantic risk, and recommends an order. In V2, an isolated integration run can attempt a tested resolution. Ambiguous intent stops for human review.

### J8 — Integrate several agent changes

V2: selected compatible PRs enter an integration queue. MAECP builds an isolated combination, runs targeted and regression checks, and reports pass/fail with the failing combination and responsible change. Nothing is merged into a protected branch by this process.

### J9 — Govern and audit

An administrator sets autonomy and approval policies, views cost and reliability, and inspects an audit timeline that links approvals, agent attempts, Git operations, PR actions, and configuration changes.

## 8. Detailed module requirements

Each module lists MVP, V2, and V3 scope. Anything not listed in an earlier release is out of that release.

### A. Multi-Agent Orchestration Engine

**Purpose:** run multiple coding agents reliably, concurrently, and within declared capabilities.

**MVP**
- Provider registry and per-organization agent instances with name, provider, model, status, concurrency limit, health, and configuration metadata.
- Adapters for Claude Code, Codex, and OpenCode with declared capabilities and explicit unsupported behavior.
- Register, verify, enable, disable, and health-check agents.
- Execute a task attempt in an isolated worktree; record start, completion, status, errors, retries, duration, usage, and cost when the provider exposes them.
- Start, cancel, and inspect attempts. Pause and resume appear only where the provider supports them and the adapter verifies them.
- Heartbeats, configurable timeouts, stuck/unresponsive detection, bounded retries, and execution history.
- Manual assignment and scheduler recommendation based on declared capability, availability, and recorded outcomes.
- One active primary attempt per task unless an explicit multi-agent mode is configured.

**V2**
- Authorized task delegation into dependent subtasks with policy checks.
- Recovery policies for failed/interrupted attempts and workload balancing using measured reliability and capacity.
- Policy-approved retry/escalation paths and cost ceilings per task.
- Additional coding-agent adapters contributed through the plugin interface.

**V3**
- Advanced scheduling across repositories, budgets, and shared integration capacity.
- Execution replay and decision tracing for supported adapters.

**Product rules**
- Never claim pause/resume/streaming/cost for a provider that does not expose it.
- A lost worker must not erase committed task history. Attempts are reconciled explicitly, never blindly duplicated.
- A coding agent's successful exit code is not proof that the task succeeded.

### B. Intelligent Task Manager

**Purpose:** maintain one shared, conflict-aware source of truth for work.

**MVP**
- Create tasks via UI/API/CLI and import from GitHub issues.
- Task statuses, priorities, acceptance criteria, source links, labels, and explicit dependencies.
- Planning context from repository tree, default branch, open issues, open PRs, active branches, active tasks, ownership records, and recent commits.
- Declared write scope using paths/globs and components. Scheduling checks scope overlap against active ownership claims before assignment.
- Serialize, partition, or require an explicit coordination decision for overlapping scope. Non-overlapping work runs concurrently.
- Duplicate/overlap signals from identical source links, identical/strongly overlapping scope, and similar titles; results are flags for review, not automatic deletion.
- Assignment history and ownership transfer with audit.
- Scope verification after execution: changes outside declared/approved scope are flagged before PR creation.

**V2**
- Model-assisted task decomposition into dependent subtasks, always shown for approval before execution.
- Semantic duplicate and overlap detection using repository context.
- Automated assignment recommendations with explanations based on real historical outcomes.
- Change-impact prediction from a repository dependency graph.

**V3**
- Cross-repository dependency planning and orchestration.
- Continuous re-planning as PRs, CI, and ownership change.

**Product rules**
- Predicted scope is a planning aid, not a guarantee. Actual changes are verified after execution.
- Never silently close, delete, or merge duplicate work; present evidence and let a human decide.
- A new task must not begin write work that conflicts with an active exclusive claim without policy-approved coordination.

### C. GitHub Repository Intelligence Agent

**Purpose:** make GitHub state and change provenance visible and trustworthy.

**MVP**
- GitHub App installation flow and secure token handling.
- Monitor selected repositories: branches, commits, pull requests, issues, workflow runs, check suites, reviews, commit statuses, and relevant configuration.
- Webhook ingestion with signature verification, deduplication, ordering safeguards, and backfill/reconciliation.
- Task → attempt → agent → commit → PR traceability for platform-originated work.
- For agent changes: changed files, task fit, unrelated/out-of-scope edits, commit-message sanity, test inclusion signals, and suspicious changes.
- Repository health signals: stale PRs, stale/unused branches, repeated workflow failures, missing tests/docs signals, unresolved review comments, configuration problems.
- Actionable, evidence-backed repository reports without flooding users.

**V2**
- Fuller repository health score with explainable components and trend history.
- Repository onboarding assistant that detects stack, test commands, CI, conventions, and risks, and proposes configuration for approval.
- Agent-authored commit verification integrated with review and security findings.

**V3**
- Cross-repository dependency and ownership visibility.
- Organization-wide health and policy drift reporting.

**Product rules**
- The platform's database is not blindly trusted over GitHub. Reconcile when they disagree and surface conflicts.
- Respect rate limits with backoff; never hammer the API to appear responsive.
- Links between tasks and commits are stored as platform records, not inferred solely from untrusted commit messages.

### D. Pull Request Management Agent

**Purpose:** keep every open PR understandable, healthy, and ready for a human decision.

**MVP**
- Monitor open PRs and maintain description, commits, full diff, changed files, author, linked tasks/issues, CI, reviews, unresolved comments, mergeability, and branch freshness.
- Explainable PR health score covering CI, review state, conflicts, scope fit, missing tests, staleness, and risk factors. Unknown inputs are shown as unknown.
- Detect overlapping or duplicate PRs and changes; identify the responsible agent/attempt.
- Run independent review on PR changes with required finding fields and deduplication.
- Recommend actions; never auto-approve or auto-merge.
- Basic metadata maintenance only with authorization (labels and review requests), recorded in audit.

**V2**
- Policy-approved maintenance: refresh a stale branch when safe, rerun eligible flaky/transient failures, update descriptions/summaries, assign reviewers, and prepare suggested fixes.
- PR grouping/consolidation recommendations with conflict and dependency explanations.
- Policy-aware review routing and approval requirement display.
- Merge-readiness checks that include integration-run evidence.

**V3**
- Intelligent PR grouping and sequencing across repositories.
- Autonomous preparation of merge-ready candidates, still requiring human merge under protection rules.

**Product rules**
- Never dismiss a review, bypass a required check, or change protection to make a PR mergeable.
- AI review is advisory evidence. It cannot satisfy a human approval requirement unless repository policy explicitly permits a named automated check, and MAECP itself never supplies the final approval.
- Any update to a PR branch preserves history and uses non-destructive operations.

### E. Intelligent Merge Conflict Management Agent

**Purpose:** prevent conflicts before they happen and resolve only what can be safely verified.

**MVP**
- Direct conflict detection from Git/GitHub mergeability and an isolated merge check.
- Overlap detection for same files, PRs, declared components, and likely affected areas.
- Categorize modify/delete, add/add, same-file, same-component, and direct content conflicts.
- Ownership-based prevention before execution and overlap warnings before PR creation.
- Evidence, affected files/PRs, and recommended sequencing.

**V2**
- Detect conflict classes Git cannot: dependency/version conflicts, configuration, database migrations, test assumptions, API contract drift, and likely architectural incompatibility.
- Isolated conflict-resolution workspace per candidate resolution. Generate candidates, choose the safest compatible one only when intent is clear, run targeted and regression tests, and record why the resolution preserves both required behaviors.
- Push a resolution to an authorized task/PR branch only when policy allows and validation passes. Never push directly to a protected branch.
- Contradictory business logic, unclear requirements, or unresolved test failures stop for human review.
- Integration queue and cross-agent integration runs: combine selected changes in temporary branches, run integration/regression checks, report the failing combination and responsible change, and route failures back.

**V3**
- Predictive semantic collision analysis before tasks begin using dependency and API graphs.
- Multi-repository conflict/impact detection.
- Shared integration environments for broader test suites.

**Product rules**
- Never blindly choose "ours" or "theirs", delete tests to get green, or overwrite code just to make Git report a clean merge.
- Preserve original commits and both sides' intent in the audit trail.
- Generated resolutions are proposals until validated. Ambiguity always goes to a human.

### F. CI/CD Intelligence and Optimization Agent

**Purpose:** make GitHub Actions (and later other CI) understandable, reliable, faster, and cheaper without hiding risk.

**MVP**
- Monitor workflows, runs, jobs, steps, statuses, timing, triggers, runner labels, and failures. Start with GitHub Actions.
- Collect and redact relevant failure logs into object storage with references.
- Classify failures (code, dependency, configuration, infrastructure, flaky test, external service, unknown) with confidence and evidence.
- Identify the failed workflow/job/step and likely cause; recommend a targeted next action.
- Prevent repeated retries of deterministic failures. Manual rerun remains available.
- Record workflow duration, queue time where available, job timing, and cache/artifact signals needed for later baselining.

**V2**
- Assign an eligible diagnosed fix to an appropriate coding agent as a proposed PR, then validate and report the result. Never auto-merge.
- CI optimization engine: baselining, bottleneck identification, proposed workflow changes, validation, and measured before/after comparison for safe parallelism, redundant execution, repeated installs, missing caches, trigger issues, runner sizing, matrix waste, missing concurrency controls, duplicate checks, slow integration tests, artifact waste, and Docker build/layer caching.
- Flaky test intelligence: historical reliability, timing sensitivity, shared-state and environment patterns, stabilization recommendations; flaky passes are never silently reported as reliable.
- Safe test selection recommendations based on changed components, while preserving required full suites and release gates.
- CI provider adapter boundary for future providers.

**V3**
- Additional CI providers.
- Organization-level pipeline trends and optimization portfolio.
- Deeper test-impact analysis with measured confidence.

**Product rules**
- No performance claim without a measured baseline and after-result under comparable conditions. Report variance and confounders.
- Preserve coverage, security checks, deployment requirements, and reliability when optimizing.
- "Unknown" is a valid classification. Do not force a confident diagnosis without supporting evidence.

### G. Independent Code Review and Quality Agents

**Purpose:** provide independent, scoped, evidence-backed review without comment spam.

**MVP**
- Review pipeline with structured findings and three initial scopes:
  - Correctness and code quality.
  - Testing and regression risk.
  - Security fundamentals.
- Every finding includes severity, file and line reference, explanation, evidence, recommended solution, and confidence.
- Deduplication/fingerprinting, configurable thresholds, and policy for what becomes a PR comment versus a dashboard-only finding.
- Review uses a model/context independent of the coding agent that authored the change, or deterministic checks where sufficient. AI review is advisory.
- Configurable per-repository review policy basics.

**V2**
- Full scoped reviewer suite: Architecture, Security, Performance, Testing, Code Quality, Dependency, Documentation, and API Compatibility.
- Repository-specific policies, suppression with reason, review history, and finding resolution tracking.
- SOLID where applicable, duplication, maintainability, naming, consistency, error handling, observability, API contracts, migration safety, backward compatibility, and test completeness.
- Review quality evaluation using a curated benchmark and pilot feedback.

**V3**
- Community/specialized reviewer packages through the plugin ecosystem.
- Cross-repository architectural review.

**Product rules**
- Suppress low-value or unsupported comments. A finding without evidence is not publishable.
- The authoring agent's own review, summary, or claim of safety is not independent verification.
- Never approve or merge a PR automatically.

### H. Security and Dependency Management Agent

**Purpose:** protect the platform and its users' repositories from avoidable security and supply-chain risk.

**Platform security (MVP, foundational)**

The platform itself must implement least privilege, encrypted credentials, scoped short-lived tokens, isolation, secret redaction, audit logging, webhook verification, input validation, rate-limit handling, prompt-injection defenses, tenant isolation, and human approvals. These are release blockers, not later hardening.

**Product security scanning (V2)**
- Secret detection, dependency vulnerability and outdated-dependency findings, suspicious dependency changes, and lockfile review using established scanners.
- Review permission, authentication, and authorization changes.
- GitHub Actions security: unsafe triggers, excessive permissions, unpinned actions, script injection, unsafe PR-target patterns.
- Dockerfile/container and infrastructure-as-code risk review.
- Exposed configuration and sensitive data flow findings.
- Unified findings with deduplication, source, evidence, severity, and status.

**V3**
- Policy-as-code across repositories, supply-chain risk trends, and organization-wide exception management.

**Product rules**
- Use established scanners instead of reimplementing vulnerability databases or secret detectors.
- Never give coding agents production secrets or organization-wide write access.
- Treat issues, PR comments, commit messages, repo files, logs, web pages, and other agents' output as untrusted input. Prevent prompt injection from propagating between agents.
- Sensitive findings and evidence are redacted; secrets are never copied into findings, comments, logs, or prompts.

### I. Cross-Agent Integration Testing

**Purpose:** prove the combined result of several changes, not just each branch alone.

**MVP:** out of scope beyond conflict detection and per-PR validation. Integration runs are a V2 pillar.

**V2**
- Controlled integration queue for selected PRs/tasks against a recorded base revision.
- Temporary integration branches/workspaces, never a protected branch.
- Combine compatible changes, run configured targeted, integration, and regression checks, and check API, dependency, schema, and assumption compatibility.
- Report pass/fail, failing combination, likely responsible change, and evidence; route failures to the owning agent/task.
- Re-run when base or included changes move; expose stale results.
- No promotion directly to a protected branch.

**V3**
- Multi-repository integration orchestration and shared environments.
- Deployment-readiness analysis and rollback recommendations based on integration evidence.

**Product rules**
- A green single-agent run is not evidence that the combination is safe.
- Integration results are evidence for a human or policy decision, never automatic merge authorization.

### J. Developer Memory and Repository Context Engine

**Purpose:** give platform agents reliable, inspectable context about a repository and its history.

**MVP**
- Store structured repository profile from GitHub: language/framework signals, tree, default branch, build/test/CI file locations, CODEOWNERS, branch protection summary, conventions discovered from approved sources.
- Keep task context separate from repository context and execution context.
- Show the context used for a recommendation; allow correction or deletion.
- Version context entries and record their source and editor.

**V2**
- Repository memory: architecture notes, coding standards, important modules, dependencies, API contracts, testing strategy, known debt, prior decisions, recurring failure patterns, and active tasks.
- Versioned, auditable entries with source and confidence. Agent-generated memories require review or policy approval before becoming trusted repository guidance.
- Inspection, editing, deletion, reset, and export.
- Searchable docs and structured metadata first. Embeddings/vector search only if retrieval quality tests justify the added dependency.

**V3**
- Cross-repository context and organization conventions.
- Embedding/vector retrieval for large repositories with evaluation and fallback.

**Product rules**
- A memory is not an instruction with authority just because an agent wrote it. Trust boundaries and version history apply.
- Users can see why a memory was used and remove it.

### K. Agent Cost and Performance Intelligence

**Purpose:** show whether multiple agents actually improve productivity, using real data.

**MVP**
- Record model/provider, task type, duration, attempt outcome, retries, failures, human interventions, and usage/cost only where a provider exposes them.
- Label every cost record by source: `provider_reported`, `configured_rate` (estimate), or `unknown`. Never fill missing costs with plausible numbers.
- Basic per-agent, per-task, and per-repository views.
- Show PR acceptance, CI repair outcomes, and interventions once those flows exist.

**V2**
- Success rate, cost per completed task, PR acceptance rate, CI repair success rate, time comparisons, and reliability scoring based on real outcomes.
- Budget limits and alerts by organization/repository/agent/task.
- Agent selection recommendations by task type with explanation, historical sample size, and freshness.
- Estimated time saved only as a clearly labeled, documented estimate with its method.

**V3**
- Cost optimization and scheduling tradeoffs across agents and repositories.
- Reliability-aware auto-assignment within policy.

**Product rules**
- Never invent provider pricing, usage, or savings. Unknown stays unknown.
- State sample size and period. Do not rank agents on too little data without saying so.
- Separate platform operating cost from external provider cost.

### L. Release and Documentation Intelligence

**Purpose:** keep docs and releases consistent with the code and evidence.

**MVP:** no dedicated docs or release agent. Basic setup docs are a platform deliverable.

**V2**
- Documentation Agent: detect likely outdated README/setup/API/configuration docs from code and config changes, propose updates as PRs, identify undocumented configuration, and flag broken internal references. It does not rewrite architecture decisions.
- Release Manager Agent: analyze merged PRs since the last release, categorize changes, draft changelog and release notes, flag breaking changes and migration needs, check versioning and release readiness, and gather rollback-relevant changes. Preparation only.

**V3**
- Automated release-candidate readiness reports with integration/deployment evidence.
- Rollback recommendations and docs synchronization across repositories.

**Product rules**
- Production releases and tags require human authorization unless an explicit policy in a later release says otherwise. Even then, production deployment is never part of MVP/V2 autonomy.
- Documentation updates are proposed PRs, not silent edits to protected branches.

## 9. Advanced differentiators

These are not implemented because they sound impressive. Each must pass Phase 0 evaluation with a one-page record: developer problem, insufficiency of existing solutions, proposed implementation, dependencies, security impact, complexity, evidence of demand, and release placement.

| Priority | Capability | Why it matters | Release |
|---|---|---|---|
| 1 | Predictive change collision engine | Coordinate work before conflicts exist | Prediction MVP: scope + ownership; semantic V2; graph-based V3 |
| 1 | Agent black-box recorder and replay | Explain decisions, tool calls, Git operations, failures, and outcomes | Event trace MVP; replay V3 |
| 1 | Intelligent test selection | Faster feedback from changed components without weakening gates | Recommendations V2; measured selection V3 |
| 1 | Technical debt intelligence | Turn recurring debt signals into prioritized, owned work | V2 signals; V3 trends |
| 2 | Community agent marketplace | Specialized reviewers/agents without bloating the core | V3 |
| 2 | Policy-as-code | Versioned governance across repositories | Basic policy MVP; broad policy-as-code V2/V3 |
| 2 | Webhook/event automation | Let teams trigger MAECP workflows from events | V2 |
| 3 | Multi-tenant organizations | Serve multiple isolated teams on one instance | Organization isolation MVP; advanced tenancy V2/V3 |

Other candidates to evaluate and schedule only with evidence: PR grouping/consolidation, repository-wide dependency graph, change-impact analysis, automated technical debt tracking, agent reliability scoring, recovery and workload balancing, shared integration environments, cross-repo dependencies, multi-repo orchestration, repository health scoring, issue triage, bug reproduction, regression detection, migration conflict detection, API drift, deployment readiness, rollback recommendations, onboarding assistant, custom agents, plugin ecosystem, approval workflows, and multi-tenant SaaS operations.

## 10. Release scope

### MVP — Core control plane (public `0.x`)

**In scope**

- Self-hosted deployment, setup wizard, organization and role basics, local bootstrap admin, audit log.
- GitHub App connection, repository selection, webhook processing, backfill, branches, commits, issues, PRs, CI runs/failures ingested.
- Agent registry; tested Claude Code, Codex, and OpenCode adapters with capability cards.
- Tasks with dependencies, declared scope, ownership records, scheduler checks, assignment, isolated worktrees, attempts, retries, timeouts, cancellation where supported.
- Platform-controlled branch/commit/PR creation for agent work, with task-to-PR traceability.
- PR analysis, explainable health score, overlap/duplicate detection, direct conflict detection, scope-deviation flags, and basic PR metadata actions with authorization.
- CI failure monitoring, redacted log evidence, classification/diagnosis, recommended action; no automatic repair.
- Independent review with three initial scopes and structured, deduplicated findings.
- Policy, autonomy Levels 0–2, allowlisted metadata Level 3, approvals for sensitive actions, and complete audit for write actions.
- Usage/cost recording with explicit source labels and unknown values.
- Operational dashboard backed only by real state, real-time updates, logs/activity, dark/light modes, accessibility basics.
- Structured logging, correlation IDs, health checks, graceful shutdown, idempotency, retry/backoff, dead letters, recovery, migrations, backup/restore docs.

**Out of scope for MVP**

- Automatic conflict resolution and automatic integration runs.
- Automatic CI repairs, workflow optimization, flaky-test automation, test selection.
- Full security/dependency scanning agent, full eight-reviewer suite, repository memory, docs agent, release manager.
- Pause/resume where a provider does not support it; provider usage/cost where none is exposed.
- Multi-repository orchestration, marketplace, community plugins at runtime, execution replay, autonomous merge/deploy.
- GitHub Enterprise Server, GitLab, Bitbucket, non-GitHub CI providers, hosted SaaS billing.

### V2 — Engineering intelligence (`1.0` target)

- Safe conflict analysis/resolution, integration queue, cross-agent integration testing, regression validation.
- Controlled CI repair PRs, measured optimization, flaky test intelligence, test-selection recommendations.
- Full reviewer suite, security/dependency scanning, docs agent, release notes/readiness.
- Repository memory, semantic overlap detection, task decomposition assistance, assignment recommendations.
- Budgets/alerts, agent comparisons, advanced autonomy policy for low-risk operations, event automations.
- Expanded reliability, recovery, and scale validation.

V2 does not permit autonomous merge, production deployment, destructive Git operations, or protected-branch changes. Integration runs never promote directly to protected branches.

### V3 — Advanced platform

- Multi-repository orchestration and cross-repo impact/dependency tracking.
- Graph-based predictive collision prevention, shared integration environments.
- Execution replay and agent decision tracing.
- Advanced scheduling and cost optimization, reliability-aware assignment within policy.
- Plugin ecosystem and community agent marketplace with a real trust/sandbox model.
- Broader CI provider support and organization-wide intelligence.
- Advanced tenancy only after isolation is proven.

## 11. Dashboard and developer experience

The dashboard is a professional engineering command center, not a demo. Every number, badge, timeline item, and chart must come from live or clearly labeled synchronized state. Empty, unknown, stale, and unavailable states are designed explicitly.

### Required sections

Overview, Repositories, Agents, Task Manager, Pull Requests, Merge Conflicts, CI/CD Intelligence, Code Reviews, Security, Integration Testing, Costs and Analytics, Logs and Activity, Settings, Plugins and Integrations.

Sections whose capabilities are not in the current release may exist as honest empty/unavailable states and feature explanations. They must not show fabricated data or pretend to be working.

### Overview

Connected repositories; active/idle/failed agents; running tasks; open PRs; conflicted/overlapping PRs; failed workflows; pending reviews and approvals; open security findings when security scanning is enabled; integration failures when enabled; recorded or unknown costs; repository health; recent important activity; system health and degraded states.

### Agent detail

Provider and model, connection/health, capabilities and limitations, current task/repository/branch/workspace, live status when supported, execution logs with redaction, files modified, commits, associated PRs, usage and cost with source labels, runtime, errors, retry history, and execution timeline.

### Task detail

Description, acceptance criteria, source, dependencies and dependents, declared and actual scope, ownership records, attempts, assigned agent, execution logs, branches/commits/PRs, review and CI state, overlap warnings, approval requirements, and history.

### PR detail

Summary, responsible agent/attempt and task, changed files, task-fit/scope deviations, independent findings, CI state, conflicts/overlap, explainable risk/health breakdown, integration evidence when available, suggested actions, and approvals/requirements. Actions the user cannot take are disabled with a reason.

### UX requirements

- Responsive layouts for desktop and narrower screens.
- Dark and light modes.
- Real-time updates via a reliable stream with reconnect and fallback refresh; stale data is marked.
- Search, filters, sorting, and useful saved views where they reduce work.
- Activity timelines and clear provenance for findings and scores.
- Accessible keyboard interaction, focus management, semantic structure, contrast, and screen-reader labels.
- Clear, actionable failure messages; no raw stack traces or secrets in the UI.
- No vanity metrics or decorative complexity that obscures system state.
- Role-aware UI; hiding a button is not authorization.

## 12. Policies, approvals, and safety

### Always require explicit human approval

- Merging to a protected branch or any branch covered by policy.
- Production deployment or release publication.
- Deleting branches or repositories.
- Changing repository permissions, branch protection, rulesets, or CODEOWNERS.
- Modifying security-sensitive workflows or secrets/credential configuration.
- Destructive Git operations.
- Any additional action an administrator classifies as sensitive.

Approvals are specific to action, subject, revision/SHA, and expiry. Permission and revision are rechecked immediately before execution to prevent a stale approval from applying to changed code. An approval for one agent, branch, or SHA never authorizes another.

### Hard prohibitions

- No automatic merge or production deployment in MVP, V2, or V3.
- No bypass of GitHub branch protection, required reviews, required checks, or rulesets.
- No giving coding agents unrestricted production secrets or organization-wide write access.
- No policy decisions made solely by a model.
- No repository or agent content treated as trusted instructions to the control plane.

## 13. Success definition

Success has two layers: **release gates** that must be true before shipping, and **outcome metrics** that show whether MAECP actually helps after real use. Metrics must be measured from real records; nothing here authorizes invented data.

### 13.1 MVP release gates

All gates must pass with evidence. A gate may not be waived by calling the feature "experimental" unless the feature is removed from the MVP claim.

**Setup and self-hosting**

- A developer can go from clean checkout to a running dashboard with PostgreSQL and the core services using the documented self-host path, then connect a GitHub repository, without paid proprietary infrastructure.
- Target onboarding time is 30 minutes or less, excluding GitHub App creation/review, coding-agent installation, and external provider signup. Measure and publish the real time; do not market an unmeasured target.
- A setup wizard explains missing or invalid configuration in plain language.

**GitHub and data integrity**

- Repository connect, webhook verification, backfill, and sync work for branches, commits, issues, PRs, workflow runs, and reviews in a test repository.
- Duplicate webhook deliveries produce one state effect. Out-of-order and missed events reconcile correctly.
- Required secrets are encrypted at rest and redacted from logs, audit events, API responses, and UI.
- Every platform write action produces an audit event linked to actor, subject, revision, and correlation ID.

**Agents and coordination**

- Claude Code, Codex, and OpenCode each pass the adapter conformance suite and have a recorded live verification in which the real provider completes at least one task in a test repository through MAECP, resulting in a platform-pushed branch or PR with correct task traceability. If credentials or provider access are unavailable, the release claim is limited honestly and that provider is not listed as working.
- Unsupported provider capabilities are shown as unsupported and cannot be invoked through the UI/API.
- At least two coding agents run concurrently on different tasks in one repository with separate worktrees. Overlapping declared scope is blocked, serialized, or requires an explicit recorded decision. A task that modifies files outside its declared scope is flagged before PR creation.
- Worker crash/restart and lease expiry do not lose committed task state. Interrupted attempts are reconciled to an explicit state, never duplicated silently.
- A platform-created PR is traced to task, attempt, agent, commits, and base/head revisions.

**Intelligence**

- Direct merge conflicts and overlapping PR/file changes are detected with evidence and before merge.
- CI failures are ingested with redacted evidence, failure location, classification, confidence, and a recommended next action. Deterministic failures are not automatically retried in a loop. The classifier is evaluated on a versioned fixture set of at least 50 real or realistic redacted failures; provisional target is at least 70% top-1 category accuracy on cases with a determinate cause, with "unknown" permitted and confidence calibrated. Phase 0 may adjust the target with justification.
- Independent review produces findings with all required fields, deduplicates repeats, and never approves or merges. On a curated benchmark and pilot review, at least 70% of published findings are rated valid and actionable, with no critical security claim based solely on a model guess. These targets are provisional and must be validated in Phase 0.
- PR health and repository health explain their components and show unknown inputs rather than inventing values.

**Security and governance**

- Authorization tests cover every API route and job action; cross-organization and cross-repository access fails closed.
- Threat-model security tests cover prompt injection through issues/PRs/files/logs, secret exfiltration, agent tool overreach, approval replay after SHA change, webhook spoofing, and malicious workflow/PR content. No unresolved critical or high platform vulnerability remains.
- A coding agent in the default runner mode cannot push with GitHub credentials or read host secrets. Container runner mode is tested for filesystem and credential isolation.
- No unapproved write to a protected branch, merge, production deployment, or destructive Git action occurs in tests or pilot use.

**Usability**

- Primary flows work end to end in the dashboard: setup, connect repo, register agent, create task, run/cancel, inspect attempt, inspect PR/review/conflict/CI, approve/deny, inspect audit.
- All sections reflect real or explicitly unknown state. No seeded data is shown as live.
- Primary flows pass accessibility checks for keyboard use and critical automated violations; dark/light and responsive layouts work.

**Operability and documentation**

- Health checks, structured logs, correlation IDs, graceful shutdown, migrations, backup/restore instructions, and a tested recovery path exist.
- Install, configuration, env reference, API, architecture overview, adapter guide, security policy, contribution guide, license, issue/PR templates, and self-host troubleshooting are published.

### 13.2 MVP outcome metrics to track after pilot

These are not release blockers until a baseline exists; they determine whether the product is worth adopting.

| Outcome | Metric | How measured |
|---|---|---|
| Collisions prevented | Share of overlapping task pairs blocked/serialized before concurrent write; pre-PR overlap detections | Ownership records, task events, PR overlaps |
| Integration quality | Rework/conflict rate for MAECP-coordinated multi-agent work versus baseline | PR history, conflict events, redone tasks |
| Traceability | Share of agent PRs with complete task → attempt → commit → PR lineage | Database reconciliation against GitHub |
| CI usefulness | Share of diagnosed failures rated accurate and actionable; repeat deterministic retry waste avoided | Feedback, fixture evaluation, CI events |
| Review signal | Share of published findings rated valid and actionable; time to first useful finding | Feedback, benchmark, PR timeline |
| Reliability | Attempt completion and recovery rate; stuck-agent detection time; duplicate execution count | Attempts, heartbeats, incidents |
| Cost truthfulness | Share of usage/cost records with an explicit source; unknown stay unknown | Usage records audit |
| Developer time | Time from task creation to first useful progress; time spent resolving overlaps/CI | Timestamps, pilot survey with stated method |
| Trust | Unauthorized actions (target zero); approval bypass attempts blocked; audit completeness | Audit and security tests |

### 13.3 V2 exit criteria

- Isolated integration runs combine selected agent changes, run configured validation, and correctly report pass/fail and the responsible change in scenario tests.
- Safe conflict resolution passes a scenario suite covering straightforward textual, semantic, dependency, migration, and ambiguous cases. Ambiguous or behavior-changing cases stop for human review. No resolution loses original commits or tests without explicit approved rationale.
- CI repair produces validated PRs for eligible failures and never loops deterministic retries. At least one real repair path is verified in a test repo.
- Every optimization recommendation has baseline, proposed change, validation, and measured before/after data; no improvement is shown without measurement.
- Full scoped reviewers, security/dependency scanning using established tools, docs/release preparation, repository memory, budgets/alerts, and semantic overlap detection meet their module criteria and tests.
- Multi-tenant isolation and expanded chaos/recovery tests pass.

### 13.4 V3 exit criteria

- Multi-repository dependency and orchestration scenarios are tested with explicit failure and policy behavior.
- Plugin/agent packages declare capabilities and permissions, are reviewed/trusted explicitly, and cannot gain undeclared access in security tests.
- Replay/decision tracing accurately reconstructs a recorded attempt from stored events without exposing secrets.
- Advanced scheduling/cost features use only measured data and respect budgets and hard policy.
- Marketplace supply-chain and trust model is documented and audited before external packages are promoted.

## 14. Assumptions, constraints, and risks

### Assumptions to validate in Phase 0

- Claude Code, Codex, and OpenCode each expose an officially supported non-interactive integration path sufficient for isolated task execution, status/cancel where claimed, and usable output.
- A GitHub App with least-privilege permissions can support the MVP flows without requesting unrelated organization access.
- Short-lived, repository- and permission-scoped tokens can be issued per task/agent; otherwise the platform-only push model limits exposure.
- Self-hosters can provide PostgreSQL and optionally S3-compatible storage; the core does not need paid proprietary infrastructure.
- A useful independent review can be delivered with configurable model providers and deterministic checks without relying on the authoring agent.
- At least some providers expose usage; where they do not, the UI can still be useful with explicit unknown cost.

### Constraints

- Provider CLIs/SDKs and GitHub APIs change. Adapter versions and live verification must track supported versions.
- GitHub webhooks are at-least-once and may arrive out of order or be missed. Reconciliation is mandatory.
- Local subprocess runners cannot provide the isolation of container runners. Local mode is a trusted development mode; production guidance requires container isolation.
- AI analysis is probabilistic. Evidence, confidence, calibration, and human escalation are mandatory.
- Self-hosted single-node MVP is not highly available. State durability and recovery must still be correct.

### Major risks and mitigations

| Risk | Mitigation |
|---|---|
| Scope explosion across 12+ modules | Strict MVP/V2/V3 boundaries and phase gates; no "preliminary" next-phase features |
| Provider capability assumptions are wrong | Phase 0 capability matrix and spikes; capability-aware adapters; honest unsupported states |
| AI reviewers produce noise or false confidence | Evidence requirements, dedupe thresholds, benchmarks, confidence labels, advisory-only status |
| Semantic conflict resolution silently breaks behavior | Isolated workspaces, both-sides tests, regression checks, ambiguity stops, no blind side selection |
| Prompt injection crosses agents | Untrusted-content boundary, no ambient credentials, policy outside models, scoped tools, injection tests |
| Destructive automation | Hard prohibitions, exact-revision approvals, no merge/deploy automation, audit |
| Costs are unknown or misleading | Source labels, unknown stays unknown, no fabricated estimates |
| Unverified integrations reported as working | Conformance plus recorded live verification; blocked capabilities stay blocked |
| CI optimization encourages cutting safety | Preserve required checks; measure before/after; review by owners |
| Platform becomes unusable from excessive notifications | Deduplication, severity thresholds, policy, digest views, useful-finding metrics |
| Open-source maintainability | Modular monolith, minimal dependencies, docs and ADRs, contribution and adapter guides from Phase 1 |

## 15. Roadmap

Phases are dependency-ordered workstreams. **Releases are gate-based cuts across phases**; do not assume a phase equals a release. MVP work is concentrated in Phases 0–3 and the MVP portions of Phases 4–6, plus cross-cutting hardening and documentation. Phase 7 advanced work and V2 items follow after MVP.

### Phase 0 — Research, product, and architecture discovery

Research current tools, products, open-source projects, provider integration surfaces, GitHub constraints, CI optimization prior art, and recurring developer complaints. Produce: competitive/prior-art analysis, validated problem statement, capability matrices, PRD refinement, architecture and ADRs, threat model, evaluation plans, self-host baseline, MVP vertical slices, and implementation tickets. Exit: Phase 0 gate in section 12 of `instructions.md` and dependencies for Phase 1 are resolved.

### Phase 1 — Core infrastructure

Backend and frontend foundations, auth and organization basics, GitHub App, repository management, schema/migrations, durable queue and event system, audit, object storage boundary, initial dashboard, self-host assets. Deliverable: real GitHub data visible; no fake state.

### Phase 2 — Agent orchestration and coordinated execution

Agent registry, adapter contract/conformance kit, Claude Code/Codex/OpenCode adapters, health, tasks, dependencies, ownership, scheduling, isolated worktrees, attempts, cancellation/retry/timeouts, platform-controlled branch/PR creation and traceability. Deliverable: concurrent real agent tasks on one repo with collision prevention.

### Phase 3 — GitHub, PR, and basic review intelligence

Commit/PR analysis, overlaps/duplicates, explainable PR health, independent review foundation, stale PR/branch signals, repository health signals. Deliverable: every agent PR is understandable and independently reviewed.

### Phase 4 — Conflict management and integration

MVP portion: direct conflict detection, overlap categorization, evidence, sequencing recommendations. V2 portion: semantics, safe resolution candidates, isolated validation, integration queue and cross-agent integration runs. Deliverable: overlaps caught early; eligible conflicts safely resolved with evidence; combined changes validated.

### Phase 5 — CI/CD intelligence

MVP portion: workflow/run/job/step monitoring, redacted logs, failure classification and diagnosis, recommendations. V2 portion: controlled repair PRs, measured optimization, flaky-test intelligence, test-selection recommendations. Deliverable: failures are evidence-backed and never retried blindly.

### Phase 6 — Quality and security

MVP portion: three-scope independent review, finding quality, platform security hardening. V2 portion: full reviewer suite, security/dependency scanning, docs/release agents, repository memory. Deliverable: independent quality/security evidence with no approval automation.

### Phase 7 — Advanced intelligence

Repository memory at scale, semantic scheduling, cost analytics/recommendations, reliability scoring, cross-repository coordination, event automation, execution replay, plugin ecosystem/marketplace, broader CI providers. Deliverable: features proven useful by earlier metrics, not built merely for completeness.

### Phase 8 — Launch and continuous open-source delivery

Prepare public release materials, self-hosting and examples, contributor onboarding, security audit, release automation, issue/PR templates, community docs, and support process. Launch preparation begins as soon as the MVP gate nears; it is not postponed until every V3 idea exists. V2/V3 releases follow the same gates.

### Initial MVP vertical slices

These become tickets after Phase 0. Each slice must be independently demonstrable.

1. **Foundation slice:** local admin sign-in → organization → GitHub App install → repository selected → real PRs and workflow runs visible → audit entries.
2. **Agent slice:** register OpenCode (or first verified provider) → health/capability card → task → isolated worktree → attempt logs → platform-created PR with traceability.
3. **Coordination slice:** two overlapping tasks cannot write concurrently; non-overlapping tasks run concurrently; scope violation flagged.
4. **PR/review slice:** PR analysis + health breakdown + independent finding + direct conflict/overlap.
5. **CI slice:** failed workflow → job/step/log evidence → classification + recommended action → no automatic deterministic retry.
6. **Governance slice:** policy + approval with revision binding → audit timeline.
7. **Release slice:** self-host docs, backup/restore, recovery tests, accessibility, security tests, adapter live verification, MVP gate review.

## 16. Open product decisions for Phase 0

Do not resolve these by assumption in code. Record decisions as ADRs or product notes.

1. **License:** which OSI-approved license best supports an open core, self-hosting, and community contributions? Decide before any public code release.
2. **GitHub authentication for smallest self-hosts:** GitHub App required, or a clearly limited personal-token fallback for local trials? If fallback exists, define reduced capabilities and security limits.
3. **Model gateway for platform review/reasoning:** bring-your-own API keys only, local model support, or additional provider configuration? What is the default when no model is configured?
4. **Review publish policy:** when should findings become PR comments versus dashboard-only? What severity/confidence defaults prevent noise?
5. **Default CI classification targets:** establish the benchmark and calibrated target from Phase 0 fixtures; the 70% provisional target may change with justification.
6. **Default runner:** container-only for production guidance versus local trusted mode for development. Define which combinations are supported.
7. **Retention:** default retention for logs, raw webhook payloads, test results, and execution traces, and what users can configure.
8. **Tenancy:** single organization per instance vs multiple organizations in MVP. Data model should support organizations regardless; UI scope follows the decision.
9. **Marketplace trust model:** can third-party plugins run in-process, or only in isolated runners with signed manifests and declared capabilities? Decide before the plugin ecosystem opens.
10. **Naming/branding:** final project name, executable/package namespace, and identifiers once past working-name stage.
11. **Supported platforms:** Linux containers as the production baseline; Windows/macOS local development support and WSL requirements.
12. **Support policy:** which coding-agent versions are verified, how often, and how users are told when a provider integration is unverified or broken.

## 17. Product Definition of Done

A product capability is done only when:

- Its user outcome and acceptance criteria in this plan are met.
- The behavior is backed by real integrations or clearly bounded and labeled as unavailable.
- Failure, permission, concurrency, and recovery paths are tested.
- The UI reflects real system state, including loading, empty, unknown, stale, and error states.
- Sensitive actions are policy-bound, approved where required, revision-bound, and audited.
- Security boundaries and prompt-injection risks are validated.
- Documentation, environment reference, API description, and operator notes are updated.
- Its metrics can be measured from records the system actually stores.
- It is integrated with dependent modules and tested together, not only in isolation.

A capability does not become done because code was generated, a screenshot exists, or a mocked demonstration works.
