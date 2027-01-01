# Development Instructions

This document defines how humans and AI coding agents work in the MAECP repository. `AGENTS.md` is the binding rule set; this file explains the workflow that satisfies it.

## 1. Current phase

The project's product phase remains **Phase 0: research and product/architecture definition** pending formal review and explicit plan/ADR updates. A partial workspace scaffold and deterministic security/governance domain packages now exist; `pnpm install --ignore-scripts`, `pnpm typecheck`, and `pnpm test` are canonical and verified (see `AGENTS.md` Commands). There is still no working application `build`, `start`, or Compose path (`apps/web` is empty and `apps/api`/`packages/db` do not typecheck).

Phase 0 work produces documents, decision records, capability matrices, threat models, evaluation plans, and implementation tickets. Do not start Phase 1 application code until:

- The Phase 0 outputs listed in `plan.md` exist and are reviewed.
- The provisional decisions in `architecture.md` and `technical.md` have ADRs or explicit deferrals.
- MVP tickets have acceptance criteria and named owners.

## 2. Start-of-task checklist

Before changing anything:

1. Read `AGENTS.md`, `README.md`, this file, and the parts of `plan.md`, `architecture.md`, and `technical.md` relevant to the task.
2. Check the current phase and roadmap. Confirm the task belongs to the active phase or has explicit approval.
3. Inspect the repository state: branch, uncommitted changes, open PRs, related ADRs, and relevant code and tests.
4. Find the task record or create one using the brief below. Do not start from a vague instruction.
5. Identify the owning module, public contracts touched, security impact, and files you expect to change.
6. Check for active work on the same files or contracts. If there is overlap, coordinate ownership before editing.
7. Create an isolated branch or worktree. Never work directly on the default branch.

## 3. Task brief

Every non-trivial task must have a brief. Keep it with the task record or in the PR description. Do not invent product scope to fill gaps; list open questions instead.

```markdown
## Task
<one outcome-oriented sentence>

## Why
<user or engineering problem; link to plan/module/issue>

## In scope
- ...

## Out of scope
- ...

## Acceptance criteria
- [ ] <observable, testable outcome>
- [ ] <failure behavior and security boundary>
- [ ] <docs and operational requirement>

## Contracts and modules
- Owned module(s):
- Public interfaces/schema/API changed:
- Dependencies on other tasks:

## Security and data
- Trust boundaries:
- Permissions required:
- Sensitive actions/approvals:
- Data handled or stored:

## Verification plan
- Unit:
- Integration/contract:
- End-to-end/security/chaos:
- Manual evidence:

## Assumptions and open questions
- ...
```

A task is too large if it cannot be reviewed as one coherent PR or if it requires multiple agents to edit the same shared files concurrently. Split it.

## 4. Module ownership

- Phase 0 and Phase 1 must establish a module ownership map before parallel implementation begins.
- An owner is responsible for a module's interfaces, tests, docs, and migrations. Other agents may propose changes through issues or PRs but do not edit the owned files concurrently.
- Shared surfaces — root workspace config, lockfile, `technical.md`, event schemas, database migrations, API contracts, authentication, policy engine, and runner configuration — have one named owner for the duration of a change.
- Provider adapter packages own provider-specific behavior. Core packages must never import them.
- If a task needs a change in another owner's module, request it or agree on a short-lived ownership transfer and record it in the task. Do not make a drive-by edit.
- Database migrations are serialized. Only one migration-producing task is integrated at a time unless migrations are proven independent and reviewed together.

## 5. Branches, worktrees, and commits

- Use one branch per task: `feat/<task-id>-<slug>`, `fix/<task-id>-<slug>`, `docs/<task-id>-<slug>`, `chore/<task-id>-<slug>`, or `spike/<task-id>-<slug>`.
- Use a separate Git worktree per concurrently active agent: `.worktrees/<task-id>`. Worktrees must be gitignored. Never let two agents share a working directory.
- Branch from the recorded base commit. Record the base SHA in the task or PR when the change is long-lived.
- Never force-push, rewrite shared history, or commit directly to `main` or another protected branch.
- Use Conventional Commit-style subjects: `feat(scope): ...`, `fix(scope): ...`, `docs(scope): ...`, `test(scope): ...`, `refactor(scope): ...`, `chore(scope): ...`. The body explains why and notes limitations or migration impact.
- Keep commits reviewable. Do not mix refactoring, dependency upgrades, and behavior changes without a clear reason.
- Reference the task or issue in commit and PR text when a tracker exists.

## 6. Implementation flow

1. **Understand:** trace the relevant code path and data flow. Read tests before changing behavior.
2. **Design:** for a contract, schema, security, or boundary change, write a short design note or ADR first. Prefer the smallest design that satisfies the acceptance criteria.
3. **Test first where practical:** add a failing test for the behavior or defect, or define the contract test for an adapter/API before implementing.
4. **Implement narrowly:** keep provider details at edges, keep domain logic independent of infrastructure, validate at boundaries, and handle failure explicitly.
5. **Migrate safely:** use expand/contract migrations; never destroy data in the same change that stops reading it. Document backfill and rollback behavior.
6. **Observe:** add structured logs, correlation IDs, audit events for meaningful actions, and metrics where operationally useful. Never log secrets or raw untrusted payloads.
7. **Verify:** run the full relevant test set plus lint, typecheck, and build. Exercise failure paths, not only success.
8. **Review your diff:** remove debug code, scope creep, and unrelated formatting. Check security and ownership boundaries.
9. **Document:** update the owning doc, examples, and env/config references. Record follow-up work.

## 7. Testing and evidence

No feature is complete because code exists. It is complete when the required behavior and failure paths are demonstrated.

- Add tests alongside the behavior they protect. A bug fix needs a regression test.
- Adapter contract tests are mandatory for provider adapters. A test double proves the adapter obeys the contract; it does not prove a live provider works.
- Record live integration verification separately: provider, version, date, permissions used, commands/scenario, outcome, and redacted evidence. Never commit credentials or captured secrets.
- Use deterministic fixtures and controlled clocks for time, retries, and expiry behavior.
- Test authorization and tenant isolation for every new endpoint or job, not just the happy path.
- For concurrency, test duplicate delivery, duplicate scheduling, lease expiry, and crash recovery.
- For AI-assisted analysis, use a versioned evaluation set. Report accuracy, false positives, and "unknown" behavior separately. Do not present one successful example as general accuracy.
- Report exactly what ran. If a check could not run, say so and why. Never write "all tests pass" when tests were skipped or unavailable.

Test categories and minimum expectations are defined in `technical.md`.

## 8. Security and trust review

Before opening a PR, answer these questions in the PR description:

- What new input crosses a trust boundary, and how is it validated or treated as untrusted data?
- What can the new code read, write, execute, or send? What is the least privilege needed?
- Could untrusted repository or agent content change a tool call, policy decision, or target repository/branch? How is that prevented outside the model?
- Are new credentials short-lived and repository/task scoped? Are they redacted from logs and events?
- Does any action require approval? Is approval bound to the exact subject, revision, action, and expiry, and rechecked immediately before execution?
- What happens on timeout, duplicate event, retry, partial failure, and restart?
- Does the change bypass or weaken GitHub protections, policy, ownership, or isolation? It must not.

Security-sensitive changes require review by someone other than the author and dedicated tests. If you discover a vulnerability or leaked secret, do not copy it into an issue or PR. Follow the security policy once it exists; until then, report privately to the maintainers.

## 9. Documentation and tracking

Update the document that owns the changed concern:

| Change | Update |
|---|---|
| Product scope, user-visible behavior, success criteria | `plan.md` |
| Component boundary, data ownership, important flow | `architecture.md` and an ADR |
| Stack, schema, API, event, adapter contract, security implementation | `technical.md` |
| Development process | `instructions.md` |
| Binding agent rule | `AGENTS.md` |
| Post-release or deferred work | `docs/TODO.md` (created in Phase 0) |
| Known shortcuts and debt | `docs/tech-debt.md` (created in Phase 0) |
| Milestone status and dates | `docs/roadmap.md` (created in Phase 0) |
| Hard-to-reverse decision | `docs/adr/NNNN-title.md` |

Rules:

- ADRs record context, decision, alternatives, consequences, status, and date. Accepted decisions are not edited into a different decision; supersede them.
- Record debt with impact, owner if known, trigger for paying it down, and linked task. Do not hide debt in code comments.
- Keep the roadmap current at milestone boundaries. A checked box requires evidence, not optimism.
- User-facing docs and examples must match the actual interfaces. Untested snippets are not acceptable examples.

## 10. Review and integration

- Open a focused PR with the task brief, what changed, verification evidence, security notes, and known gaps.
- A PR that changes product behavior updates tests, docs, and the dashboard/API surfaces that reflect it.
- An independent reviewer — not the authoring agent or an agent sharing the same uncritical assumption — checks correctness, scope, security, and tests. AI review assists; it does not replace required human approval.
- Resolve every blocking comment or record why it is dismissed. Do not mark your own unresolved concerns as resolved without explanation.
- Keep branches fresh according to repository policy. Do not force-push over others' work.
- Merging follows branch protection, CODEOWNERS, review requirements, and phase gates. The MAECP platform must never merge its own work, and agents working on MAECP must not bypass protections either.
- Prefer merging one task at a time when contracts, schema, or shared config are involved. Run integration tests after integration.

## 11. Milestone reporting

At each milestone, provide the handoff required by `AGENTS.md`. Use concrete nouns and evidence:

- **Implemented:** outcomes, not a file list alone.
- **Changed:** modules, contracts, migrations, docs.
- **Integrations:** real and verified versus boundary-only and blocked.
- **Verification:** commands/scenarios, pass/fail counts, failures, skipped checks and why.
- **Security:** checks and tests performed, residual risks.
- **Incomplete:** blocked items, deferred work, debt added.
- **Next:** the next smallest valuable task with dependencies.

## 12. Phase gates

A phase may close only when:

- Every phase deliverable in `plan.md` exists and is linked from the roadmap.
- The phase exit criteria and the relevant Definition of Done items are met with evidence.
- Security and reliability requirements introduced in the phase have tests.
- Documentation, TODO, technical-debt registry, and roadmap are current.
- Known blockers are explicit and accepted. No unresolved critical security issue is waived silently.
- The next phase's tickets have acceptance criteria and ownership.

If a phase gate fails, do not start the next phase by calling the work "preliminary." Fix the gap or record an explicit, approved exception.

## 13. Blockers and scope changes

**Technical blocker:** follow the blocked protocol in `AGENTS.md`. Build the safe boundary and record what cannot be verified.

**Ambiguous requirement:** restate the ambiguity and options in the task or PR. If a reasonable reversible assumption is safe, document it; otherwise stop and ask.

**Scope change:** do not absorb it into the current task. Create a follow-up task and explain why it is not part of this change. Product scope changes require an update to `plan.md`.

**Failed approach:** record what was tried, why it failed, and what evidence changed the plan. Do not leave dead code behind; revert it.

## 14. Pre-handoff checklist

- [ ] Task acceptance criteria are met or explicitly accounted for.
- [ ] Diff contains only scoped changes; no unrelated files or user work were altered.
- [ ] Tests cover success, failure, permissions, and concurrency where relevant.
- [ ] Lint, typecheck, build, and required checks pass; results are recorded.
- [ ] Security questions in section 8 are answered.
- [ ] Logs and audit events are useful and redact secrets and personal data.
- [ ] Docs, ADRs, roadmap, TODO, and debt registry are updated.
- [ ] Integrations are labeled real, tested, boundary-only, or blocked accurately.
- [ ] Handoff report is complete and recommends the next task.

## 15. Prohibited shortcuts

- Seeding realistic-looking fake data into a production-facing view and calling it live.
- Marking an adapter "connected" after only a unit test with a stub.
- Checking for secrets only in prompts while giving an agent broad credentials.
- Trusting model output as an authorization decision.
- Auto-merging, auto-approving, auto-deploying, or force-pushing to "unblock" work.
- Retrying a deterministic CI failure until it passes.
- Reporting estimated cost as provider-reported cost.
- Resolving a semantic conflict by choosing one side and deleting the other side's tests.
- Starting a new phase while the previous phase's critical gaps are undocumented.
