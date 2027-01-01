# MAECP Overview

**Status of this article:** Draft, written from the governing documents and a
repository inspection on 2026-12-28. MAECP is a working name
(`AGENTS.md:7`). Where this article describes intended behavior, it cites the
document that owns the claim. Where it describes the current code, it says so
explicitly. Nothing here should be read as a live-verification result.

## What MAECP is

MAECP (Multi-Agent Engineering Control Plane) is a planned open-source control
plane that coordinates multiple existing AI coding agents across GitHub
repositories. It is "an AI engineering manager for AI engineering workers"
(`plan.md:17`): one place to assign work, isolate execution, prevent
collisions, verify the combined result, understand CI, control risk, and audit
every action (`plan.md:19`).

The intended flow is: create a task with acceptance criteria and a declared
scope → check dependencies and active ownership claims → run one coding agent
per task attempt in an isolated worktree → the **platform** (not the agent)
verifies the diff, pushes a platform-owned branch, and opens a PR → independent
review, CI diagnosis, and conflict/overlap checks produce evidence → a human
decides under policy and approvals, with an audit trail
(`architecture.md:168-194`).

### What MAECP is not

- Not a coding agent, foundation model, or IDE.
- Not a generic workflow builder or CI runner.
- Not an autonomous merger or deployer.
- Not a dashboard over invented demo data.
- Not a replacement for GitHub permissions, reviews, branch protection, or
  human judgment.

(`plan.md:21-27`. Never autonomous merge/deployment in MVP, V2, or V3:
`plan.md:591-597`.)

## Target users and jobs

Primary users (`plan.md:31-36`):

- Solo developers running several agents at once.
- Platform / developer-productivity teams needing governed multi-agent
  execution with auditability and cost visibility.
- Open-source maintainers triaging contributions and agent-authored PRs.
- Engineering managers / tech leads needing evidence, not anecdotes.

Core jobs (`plan.md:38-48`, condensed): see what each agent is doing; know
what existing work an agent may affect before it starts; give each agent an
isolated workspace with only task-scoped access; assess an agent PR against
its task; distinguish mechanical conflicts from product decisions; diagnose CI
failures with evidence; prove combined changes work together before merge;
and tell which agents/task types are reliable, expensive, or slow from real
outcomes.

## Principles

(`plan.md:49-55`)

1. **Coordination over duplication** — clear ownership, one source of truth
   for active work.
2. **Verification over blind automation** — evidence-checked, test-backed,
   policy-bound, reversible where possible.
3. **Security over unrestricted autonomy** — permissions enforced outside
   prompts and models; sensitive actions require approval.
4. **Measurable performance over marketing claims** — baseline and measure
   before/after; show `unknown` when data is absent.
5. **Extensibility over vendor lock-in** — capability-aware boundaries for
   agents, Git hosts, CI, reviewers, scanners, notifications.

The four product pillars are coordination; conflict prevention and safe
resolution; integration validation; and controlled CI/CD repair
(`plan.md:57-62`). Of these, integration validation and CI repair are
explicitly V2 work, not MVP (`plan.md:388,490-537`).

## MVP / V2 / V3 boundaries

Autonomy levels 0 (Observe) to 4 (Advanced autonomy) are defined at
`plan.md:103-117`. MVP enforces levels 0–2, with level 3 only for a small,
allowlisted set of non-code metadata actions (disabled by default); level 4
is unavailable in MVP. Higher autonomy never overrides approvals or GitHub
protections.

| Release | In scope (intended) | Deliberately out |
|---|---|---|
| **MVP** (`plan.md:492-516`) | Self-hosted deployment, org/role basics, local bootstrap admin, audit log; GitHub App connection, webhook processing, backfill (branches, commits, issues, PRs, CI runs); agent registry with Claude Code / Codex / OpenCode adapters **and capability cards**; tasks with declared scope, ownership records, isolated worktrees, attempts; platform-controlled branch/PR creation with traceability; PR health/overlap/conflict *detection*; CI failure classification; three-scope independent review; policy + approvals; usage/cost with source labels (`provider_reported` / `configured_rate` / `unknown`); real-state-only dashboard | Automatic conflict resolution and integration runs; automatic CI repair/optimization; full security scanning; full reviewer suite; pause/resume or provider usage/cost where unsupported; multi-repo orchestration; marketplace; execution replay; autonomous merge/deploy; GitHub Enterprise, GitLab/Bitbucket, non-GitHub CI, hosted billing |
| **V2** (`plan.md:518-527`) | Safe conflict resolution in isolated workspaces; integration queue and cross-agent integration runs; controlled CI repair PRs; measured CI optimization; full reviewer suite; security/dependency scanning; docs/release agents; repository memory; budgets/alerts; semantic overlap detection | Still no autonomous merge, production deployment, destructive Git, or protected-branch writes |
| **V3** (`plan.md:529-537`) | Multi-repo orchestration; graph-based collision prediction; execution replay/decision tracing; advanced scheduling/cost optimization; plugin ecosystem/marketplace with a trust model; broader CI providers | Same hard prohibitions as V2 |

Anything not listed for a release is out of that release (`plan.md:159`).
Early code under `packages/conflicts/` or `packages/integration/` does not
move those capabilities into MVP.

## Current implementation honesty

The governing documents are internally stale about the code, and the code is
partial. Both facts matter:

- `AGENTS.md:9`, `AGENTS.md:99`, and `instructions.md:7` still say "Phase 0 …
  No application scaffold exists yet." The tree contradicts that: there are
  `apps/api/` route files, `apps/worker/src/index.ts`, package sources under
  `packages/`, a Drizzle-style schema (`packages/db/src/index.ts`), one SQL
  migration (`packages/db/migrations/001_initial_schema.sql`), Dockerfiles,
  and a Compose file. Treat the Phase 0 statements as outdated, not as
  evidence about what exists.
- Conversely, large intended pieces are **absent**, not merely unfinished:
  `apps/web/` and `apps/cli/` contain no files; `packages/domain/` is empty;
  `packages/policy/`, `packages/auth/`, `packages/orchestration/`, and
  `packages/observability/` have a README (and mostly a manifest) but no
  `src/`; the `queue`, `runner`, and `github` packages the worker imports do
  not exist as directories. There is no lockfile, and the root
  `package.json` defines no `build`/`start` scripts (it gained
  agents-core-only `test`/`typecheck` scripts from a concurrent task during
  inspection, plus an untracked `pnpm-workspace.yaml`), so the commands the
  Dockerfiles invoke (`pnpm build`, `pnpm start`,
  `pnpm install --frozen-lockfile`) cannot run as written.
- Several API endpoints are explicit stubs returning "coming soon" with
  HTTP 200 (`apps/api/index.ts:135-179`), e.g. conflict detail/list,
  integration-run detail/list, Actions/Dockerfile security review, task
  memory, per-agent usage, budget creation.
- The Claude Code and Codex adapters describe themselves as skeletons with
  placeholder behavior (`packages/adapters/claude-code/src/index.ts:78-81`,
  `packages/adapters/codex/src/index.ts:78-81`), return a placeholder head
  SHA, and return a placeholder cost sample labeled `provider_reported`.
  That is a defect against the project's own rules, not evidence of a
  working integration. See
  [Multi-agent coordination architecture](multi-agent-coordination-architecture.md).
- No live GitHub or provider verification records were found in the
  repository (no recorded test-repo run, provider version, permissions, or
  redacted evidence, as required by `plan.md:622` and `instructions.md:109`).
- The checkout inspected had uncommitted changes and an untracked
  `node_modules/` in five-plus modified files, including
  `packages/contracts/` and `packages/agents-core/`. Line references to
  those files may drift; the articles flag them as working-tree state.

**Verification actually run for this article set:** a read-only Python check
that all 17 `package.json` files parse as JSON, plus `git status`/`git log`
inspection. No test suite, build, typecheck, Compose run, or live integration
was run, because the workspace tooling needed to run them is not present
(see the technical-writing notes). Do not cite this article as "tests pass."

### Who this is for today

Contributors and evaluators who want to work on the control plane itself —
not operators looking for a production multi-agent runner. The honest
self-hosting status is in
[Self-hosting and GitHub App setup](self-hosting-github-app-setup.md).
