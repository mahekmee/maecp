# Policy Package

**Status:** Phase 1 — Core Infrastructure (deterministic pure-domain kernel implemented 2026-12-28; API endpoints and persistence still planned/not implemented)

## Implemented kernel (2026-12-28)

`src/` implements a pure, deterministic policy engine with no DB, network, or model calls:

- `catalog.ts` — default-deny action catalog, autonomy levels 0–3 (level 4 is rejected by config), roles, and hard prohibitions that cannot be overridden by policy, role, autonomy, or approval.
- `engine.ts` — `evaluatePolicy` and `isValidBranchName`: tenant isolation, actor/role/autonomy checks, separation of duties, protected-branch protection, scope and sensitive-path enforcement, and revision-bound approval gates.
- `paths.ts` — repository-relative path normalization, safe glob matching, out-of-scope detection, sensitive-path classification, and `.git/**` protection.
- `approvals.ts` — `ApprovalSchema`, `validateApproval`, `consumeApproval`, `createApprovalRequest`; approvals are bound to org, action, subject, revision, and policy version, and only human users can decide them.
- `tests/paths.test.ts`, `tests/policy.test.ts` — 141 deterministic tests.

Verification and limitations: `docs/tasks/2026-12-28-security-governance-kernel.md`. API endpoints and DB persistence listed below are **not** implemented; the action names in `catalog.ts` are the source of truth for the implemented kernel.

## Purpose

Implements the deterministic policy engine that enforces permissions, scope, approvals, and forbidden actions. All policy decisions are made outside model prompts; model output is untrusted until validated.

## Core Concepts

### Autonomy Levels (configurable per organization/repository/agent/task)

| Level | Name | Meaning |
|---|---|---|
| 0 | Observe | Monitor and report; no repository changes attempted. |
| 1 | Recommend | Analyze and propose changes without modifying repositories. |
| 2 | Assisted execution | Prepare branches, changes, and PRs; humans approve sensitive actions. |
| 3 | Controlled automation | Automatically perform predefined low-risk operations under explicit policy. |
| 4 | Advanced autonomy | Coordinate tasks, repair eligible failures, resolve safe conflicts within policy. Production deployments, destructive actions, and protected-branch changes still need explicit authorization. |

- **MVP:** enforce Levels 0–2. Level 3 is available only for a small, explicit allowlist of non-code metadata actions, disabled by default. Level 4 is unavailable.
- **V2:** Level 3 for policy-approved branch refresh, conflict resolution, and CI repair PRs that pass validation; limited Level 4 coordination where policy permits.
- **V3:** broader Level 4 within policy, still never autonomous merge or production deployment.

### Operation Catalog

Each action the platform can take is registered in the operation catalog with a risk class and approval rule. Examples:

| Operation | Risk Class | Approval Rule |
|---|---|---|
| `agent.task.execute` | low | Level 2 (assisted) |
| `github.pr.create` | medium | Level 2 (assisted) |
| `github.branch.push` | medium | Level 2 (assisted), revision-bound approval |
| `github.pr.label` | low | Level 1 (recommend) |
| `github.pr.update_branch` | medium | Level 2 (assisted) |
| `github.workflow.rerun` | low | Level 1 (recommend) |
| `github.merge` | critical | **Prohibited** — never autonomous |
| `repo.config.change` | medium | Level 2 (assisted) |
| `policy.change` | high | admin-only, always audited |

### Approval Workflow

1. **Request:** Actor attempts a sensitive action → policy engine evaluates
2. **Evaluate:** Checks actor, organization, repository, agent instance, task type, operation, autonomy level, resource state/revision, configured policy, and approvals
3. **Output:** `allow`, `deny`, or `require_approval`, with reasons and policy version
4. **Recheck:** Guarded executor re-reads state and re-evaluates immediately before executing
5. **Execute:** If approved, action proceeds; revision is rechecked to ensure it hasn't changed
6. **Audit:** Audit event recorded for decision and execution

- **Hard prohibitions** are built into code and cannot be enabled by policy: no autonomous merge, no production deployment, no destructive Git, no bypassing protections.
- **Defaults:** deny/ask for unknown/high-risk operations. Autonomy levels can only narrow or allow operations already classified as eligible; they cannot override a required approval or prohibition.
- **Self-approval** is governed by explicit policy and always audited. An agent or model can request but never approve.

### Policy Versioning

- Policy changes are versioned, admin-only, audited, and validated before activation.
- Each operation catalog entry includes a policy version.
- An approval is bound to the policy version in effect at the time of granting.
- If policy changes, existing approvals may become invalid and require re-grant.

## Interface

### Endpoints (under `/api/v1`)

- `GET /api/v1/policies` — list policies for an organization or repository
- `GET /api/v1/policies/:id` — get a specific policy
- `POST /api/v1/policies` — create a new policy (admin only)
- `PATCH /api/v1/policies/:id` — update a policy (admin only)
- `POST /api/v1/approvals` — request approval for an action
- `POST /api/v1/approvals/:id/decide` — approve or deny a request (actor with `approvals:decide` permission)
- `GET /api/v1/approvals` — list pending approvals

### Types (Zod schemas, `packages/contracts`)

- `Policy` — `id`, `orgId`/`.repositoryId`, `name`, `scope`, `priority`, `version`, `rules`, `enabled`, `createdBy`, `updatedBy`, timestamps
- `ApprovalRequest` — `actor`, `action`, `subject`, `revision`, `policyVersion`, `expiresAt`, `status`
- `ApprovalDecision` — `approved` (true/false), `reason`, `decidedBy`, `decidedAt`

## Phase 1 Deliverables

- [x] Deterministic policy engine implementation (pure kernel; no DB/API wiring)
- [ ] Autonomy level configuration persistence per org/repo/agent/task
- [x] Operation catalog with risk classes and approval rules (`src/catalog.ts`)
- [x] Approval request/decision flow with revision binding (pure data/validation; no persistence)
- [ ] Policy versioning and change management persistence
- [x] Hard prohibitions enforced in code (no autonomous merge, no production deploy, no destructive Git, no bypassing protections)
- [x] Policy and approval unit tests
- [ ] Policy and approval integration tests with scenario suites
- [x] Security tests for approval replay after SHA change, privilege escalation, etc.

## Configuration

Policy configuration is stored in the database and loaded at startup. No environment variables are required for policy core functionality, but the following may be configured:

- Default autonomy level per organization
- Allowed operations per autonomy level
- Approval requirements per operation
- Policy override permissions
