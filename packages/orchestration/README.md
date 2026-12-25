# Orchestration Package

**Status:** Phase 1 — Core Infrastructure

## Purpose

Manages the execution lifecycle of coding-agent tasks: task creation, agent assignment, attempt execution, health monitoring, cancellation, and recovery. The orchestration system is the "traffic controller" that ensures multiple agents can work concurrently without collisions.

## Core Responsibilities

### 1. Agent Registry

- Maintain a registry of connected coding-agent providers (Claude Code, Codex, OpenCode initially).
- Per-organization agent instances with: name, provider, model, status, concurrency limit, health, and configuration metadata.
- Capability cards declaring what each provider supports and explicitly does not support.
- `unknown` capabilities cannot be called as if supported; `unsupported` capabilities are not faked.

### 2. Task Management

- Create tasks via UI/API/CLI and import from GitHub issues.
- Task statuses, priorities, acceptance criteria, source links, labels, and explicit dependencies.
- Planning context from repository tree, default branch, open issues, open PRs, active branches, active tasks, ownership records, and recent commits.
- Declared write scope using paths/globs and components.
- Scheduler checks scope overlap against active ownership claims before assignment.
- Serialize, partition, or require explicit coordination decision for overlapping scope.
- Duplicate/overlap signals from identical source links, identical/strongly overlapping scope, and similar titles; results are flags for review, not automatic deletion.
- Assignment history and ownership transfer with audit.

### 3. Agent Execution

- Execute a task attempt in an isolated worktree; record start, completion, status, errors, retries, duration, usage, and cost when the provider exposes them.
- Start, cancel, and inspect attempts. Pause and resume appear only where the provider supports them and the adapter verifies them.
- Heartbeats, configurable timeouts, stuck/unresponsive detection, bounded retries, and execution history.
- Manual assignment and scheduler recommendation based on declared capability, availability, and recorded outcomes.
- One active primary attempt per task unless an explicit multi-agent mode is configured.

### 4. Health Monitoring

- Observe agent instance health and timestamp; report `healthy`, `degraded`, or `unavailable`.
- Configured timeout and retry policies.
- Detect inactive, stuck, unresponsive, and repeatedly failing agents.
- Workload balancing using measured reliability and capacity.

### 5. Cancellation and Recovery

- Cancel requests are best-effort with truthful state. Where the provider supports cancellation, the adapter requests it and confirms termination. If it cannot be confirmed, the attempt becomes `cancel_requested` or `interrupted/unknown`, not `cancelled`.
- Late output cannot overwrite a terminal outcome; it is retained as evidence.
- Graceful shutdown: marks readiness false, stops claiming new jobs, lets in-flight work finish within a grace period or safely releases leases, records interrupted child processes explicitly.
- Recovery scans expired leases and stale heartbeats; inspects runner/worktree state, branch, recorded events, and external provider status where supported.
- If no side effect or worktree change occurred and policy allows, the job may be re-queued. If partial work exists, mark the attempt `interrupted` and preserve logs/worktree for diagnosis.
- Never silently create a second concurrent writer.

### 6. Scheduling

- Scheduler runs in the worker under a leader lease or advisory lock. A missed/duplicated tick must be harmless because planning and creation are idempotent.
- Candidate tasks are `ready` with satisfied dependencies, no active attempt, and an eligible agent. Check capability, instance health, concurrency limits, budgets/policy, repository locks, and ownership.
- For start, open a transaction, take the per-repository scheduling lock, re-read active claims, evaluate scope overlap, and either choose non-overlap, wait, or require explicit coordination.
- Insert attempt/assignment/claims and enqueue the execution job atomically. A partial unique index prevents two active primary attempts for one task; unique attempt numbers prevent duplicates.
- Worker acquisition checks lease and policy again immediately before starting the agent. Ownership is re-evaluated if the claim expired or changed.

## Interface

### Key Types (Zod schemas, `packages/contracts`)

- `AgentInstance` — `id`, `orgId`, `providerKey`, `name`, `model`, `config`, `status`, `maxConcurrency`, `lastHealthResult/Time`, timestamps
- `Task` — `id`, `orgId`, `repositoryId`, `title`, `description`, `acceptanceCriteria`, `sourceType`/`sourceRef`, `status`, `priority`, `risk`, `createdBy`, timestamps, `version` for optimistic concurrency
- `TaskAttempt` — `id`, `taskId`, `agentInstanceId`, `attemptNumber`, `status`, `baseSha`, `branchName`, `headSha`, `worktreeRef`, `errorCode/Message` (redacted), `retryOf`, timestamps
- `OwnershipClaim` — `id`, org/repo refs, `pathPattern` and/or component, task/attempt refs, mode (`exclusive`/`shared_read`), acquired/expires/released timestamps, release reason
- `SchedulerDecision` — `taskId`, `agentInstanceId`, `decision` (`assign`/`wait`/`coordinateRequired`), `rationale`, `timestamp`

### Key Endpoints (under `/api/v1`)

- `GET /api/v1/agent-providers` — list registered provider adapters
- `GET /api/v1/agent-instances` — list agent instances in organization
- `GET /api/v1/agent-instances/:id` — get specific agent instance
- `POST /api/v1/agent-instances/:id/verify` — health check and capability report
- `GET /api/v1/tasks` — list tasks with filters
- `POST /api/v1/tasks` — create a new task
- `GET /api/v1/tasks/:id` — get specific task
- `POST /api/v1/tasks/:id/assign` — assign task to an agent instance
- `POST /api/v1/tasks/:id/run` — start an agent attempt
- `POST /api/v1/tasks/:id/cancel` — cancel an agent attempt
- `GET /api/v1/task-attempts/:id` — get attempt status and logs

## Phase 1 Deliverables

- [ ] Agent registry with capability cards
- [ ] Task creation and import (from GitHub issues)
- [ ] Scheduler with scope overlap checking and ownership claims
- [ ] Attempt execution in isolated worktrees
- [ ] Health monitoring and heartbeat handling
- [ ] Cancel and retry policies
- [ ] Workload balancing using measured reliability and capacity
- [ ] Agent conformity kit tests (conformance suite for all adapters)
- [ ] Live verification: at least one full end-to-end run per provider in test repository
- [ ] Agent unit and integration tests

## Assumptions and Constraints

- Provider CLIs/SDKs and GitHub APIs change. Adapter versions and live verification must track supported versions.
- Local subprocess runners cannot provide the isolation of container runners. Local mode is a trusted development mode; production guidance requires container isolation.
- AI analysis is probabilistic. Evidence, confidence, calibration, and human escalation are mandatory.
- Self-hosted single-node MVP is not highly available. State durability and recovery must still be correct.
- A coding agent's successful exit code is not proof that the task succeeded.
