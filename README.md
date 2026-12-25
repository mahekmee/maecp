# MAECP — Multi-Agent Engineering Control Plane

> Working name. The product name must remain configurable.

MAECP is an open-source control plane for coordinating multiple independent AI coding agents working across GitHub repositories. It does not replace Claude Code, Codex, OpenCode, or other coding agents. It gives them shared tasks, isolated workspaces, ownership rules, verification, CI intelligence, and an auditable record of what happened.

**Current stage:** Phase 0 — research and product/architecture definition.  
**Implementation status:** No application code has been scaffolded yet. These documents define what to build and how to build it.

## Start here

Read the documents in this order:

| Order | Document | What it is for |
|---|---|---|
| 1 | [`AGENTS.md`](AGENTS.md) | Binding operating rules for every coding agent. Auto-loaded by OpenCode. |
| 2 | [`instructions.md`](instructions.md) | The development workflow: task intake, ownership, branches, testing, review, reporting. |
| 3 | [`plan.md`](plan.md) | The product: vision, users, detailed scope, release boundaries, success measures, and roadmap. |
| 4 | [`architecture.md`](architecture.md) | System boundaries, components, data flows, trust model, deployment shape, and architecture decisions. |
| 5 | [`technical.md`](technical.md) | Concrete engineering baseline: stack, repository layout, schema, API, adapter contract, security, testing, and delivery. |

## What each document owns

Each document is the source of truth for its concern. Do not duplicate or silently redefine decisions from another document.

- **`plan.md` owns the product truth.** Why MAECP exists, who it is for, what is in MVP/V2/V3, what is explicitly out, how success is judged, and the phase roadmap.
- **`architecture.md` owns system shape.** Component responsibilities, boundaries, dependency direction, important flows, consistency and failure model, and architecture decisions.
- **`technical.md` owns engineering contracts.** Stack baseline, repository structure, data model, APIs, events, adapter interface, queue and Git semantics, security implementation, and test requirements.
- **`instructions.md` owns how work is done.** Task briefs, ownership, branches, quality gates, review and integration, documentation duties, and milestone reports.
- **`AGENTS.md` owns non-negotiable rules.** Short, binding constraints that apply even when another document is silent.

When documents conflict, follow [`AGENTS.md`](AGENTS.md). If the conflict affects scope, security, public contracts, or data ownership and the answer is not obvious, stop and resolve it through an ADR or an explicit product decision before implementing.

## The product in one view

MAECP is an **AI engineering manager for AI engineering workers**.

A developer or team can:

1. Connect GitHub repositories through a GitHub App.
2. Register coding agents through provider adapters.
3. Create, import, and coordinate tasks with dependencies and file ownership.
4. Run agents concurrently in isolated Git worktrees without sharing credentials or a working directory.
5. Trace every change from task to agent attempt to commit to pull request.
6. Detect overlapping work, stale branches, failing CI, risk, and unresolved review comments.
7. Run independent reviews and integration checks instead of trusting a coding agent's own assessment.
8. Control what agents may do through autonomy levels, policies, and human approvals.
9. Inspect all activity and decisions through a dashboard, API, CLI, and audit log.

### The four product pillars

1. **Coordination** — tasks, dependencies, ownership, scheduling, and isolated execution.
2. **Conflict prevention and safe resolution** — catch overlap before it becomes a broken PR; resolve only when intent and verification are clear.
3. **Integration validation** — prove that agent changes work together, not only alone.
4. **Controlled CI/CD repair** — diagnose failures, propose targeted fixes, and measure any claimed improvement.

The MVP completes the coordination foundation and conflict detection. Safe resolution, integration validation, and controlled CI repair complete in V2; each pillar has explicit release scope in `plan.md`.

### Non-negotiable product constraints

- Never another coding agent. Integrate existing agents through adapters.
- Never auto-approve or auto-merge a PR solely because an AI reviewer says it is safe.
- Never bypass branch protection, CODEOWNERS, required reviews, or repository rulesets.
- Never present a mock or unverified adapter as a working integration.
- Never invent token counts, costs, or performance improvements.
- Never let repository content, issues, PR comments, logs, or agent output act as trusted instructions.
- Production deployments, destructive Git operations, protected-branch changes, and secret or permission changes require explicit authorization.

## Release shape

- **MVP — Core control plane:** GitHub integration; tested adapters for Claude Code, Codex, and OpenCode; repository and PR tracking; tasks, dependencies, ownership, and isolated execution; overlap and conflict detection; CI failure intake and diagnosis; basic independent review; audit, policies, approvals, and dashboard.

- **V2 — Engineering intelligence:** safe conflict resolution; integration queue and cross-agent testing; controlled CI repair; measured CI optimization; full reviewer suite; security and dependency scanning; repository memory; stronger autonomy policies.

- **V3 — Advanced platform:** multi-repository orchestration; predictive conflict prevention across larger dependency graphs; execution replay and tracing; advanced scheduling and cost optimization; plugin ecosystem and agent marketplace.

See [`plan.md`](plan.md) for exact boundaries and exit criteria.

## Immediate next step

Begin **Phase 0** in [`plan.md`](plan.md) and [`technical.md`](technical.md). Do not scaffold production applications yet.

Phase 0 must produce:

1. Capability matrices for Claude Code, Codex, and OpenCode based on current official documentation and, where credentials and licenses permit, verified probes.
2. GitHub App permission, webhook, branch protection, and token-scoping requirements.
3. A competitive and prior-art review with integrate-versus-build decisions.
4. Architecture Decision Records for every provisional choice listed in [`architecture.md`](architecture.md) and [`technical.md`](technical.md).
5. A threat model and an initial set of security test cases.
6. MVP vertical slices and implementation tickets sized for independent agents.
7. The evaluation datasets and baseline method used to judge CI diagnosis, review quality, and conflict handling.

## Contributing

Contribution, security, and community documents will be added during implementation. Until then, every contributor and coding agent follows [`AGENTS.md`](AGENTS.md) and [`instructions.md`](instructions.md).
