# Cost Package

**Status:** Phase 2 — Engineering Intelligence

## Purpose

Implements the Agent Cost and Performance Intelligence system — tracks and compares agent usage, tokens, costs, and performance metrics to help developers understand whether using multiple agents actually improves productivity.

## Core Capabilities

### Usage and Cost Tracking

- **Model/provider** — recorded per usage record
- **Task type** — what kind of work was done
- **Duration** — time from start to completion
- **Outcome** — success, failure, retry count, failures, human interventions
- **Usage/cost** — only where provider exposes it, never fabricated
- **Explicit source labels** — `provider_reported`, `configured_rate` (estimate), or `unknown`

### Agent Comparisons

- **Success rate** — tasks completed vs. failed/aborted
- **Cost per completed task** — only where cost data is available
- **PR acceptance rate** — once PR flow exists
- **CI repair success rate** — once CI repair flow exists
- **Time comparisons** — before/after or agent-vs-agent
- **Reliability scoring** — based on real historical outcomes

### Budget Management

- **Spending limits** — per organization, repository, agent, or task
- **Alerts** — when limits approach or exceed
- **Agent recommendations** — by task type, performance, and configured budgets
- **Estimated time saved** — clearly labeled, documented estimate with method

### Data Integrity Rules

- **Never invent provider pricing, usage, or savings** — Unknown stays Unknown
- **State sample size and period** — do not rank agents on too little data without noting it
- **Separate platform operating cost** from external provider cost
- **Cost source transparency** — every cost record labeled with its source

## Interface

### Key Types (Zod schemas, `packages/contracts`)

- `UsageRecord` — provider, model, task/attempt ref, tokens (input/output/cached nullable), cost_amount nullable, cost_source, evidence ref, recorded at
- `CostSummary` — per-agent, per-task, per-repository aggregates
- `AgentComparison` — side-by-side performance and cost metrics

### Key Endpoints (under `/api/v1`)

- `GET /api/v1/usage/summary` — usage/cost summary with explicit unknown reporting
- `GET /api/v1/usage/agent/:id` — per-agent breakdown
- `GET /api/v1/usage/task/:id` — per-task breakdown
- `GET /api/v1/usage/repository/:id` — per-repository breakdown
- `POST /api/v1/budgets` — create a spending limit/policy
- `GET /api/v1/budgets` — list budgets
- `POST /api/v1/budgets/:id/alert` — trigger an alert

## Phase 2 Deliverables

- [ ] Usage and cost recording with explicit source labels
- [ ] Per-agent, per-task, per-repository views
- [ ] PR acceptance and CI repair outcome linking
- [ ] Agent comparisons based on real historical outcomes
- [ ] Budget limits and alerts (configurable per org/repo/agent/task)
- [ ] Agent selection recommendations by task type with explanation
- [ ] Reliability scoring based on real outcomes
- [ ] Cost/performance dashboards
- [ ] Budget violation and alert notifications
- [ ] Security tests for data privacy (no secret leakage in cost data)
- [ ] Prompt injection tests via cost-related content

## Configuration

No environment variables are required for cost core functionality, but the following may be configured:

- `COST_SAMPLE_PERIOD_DAYS` — window for historical analysis (default: 30)
- `COST_BUDGET_ENABLED` — whether budget limits are active (default: true)
- `COST_ALERT_THRESHOLD_PERCENT` — warning threshold % of budget (default: 80)
- `COST_UNKNOWN_STAYS_UNKNOWN` — whether to never fabricate cost data (default: true, hard constraint)
