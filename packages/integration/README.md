# Integration Package

**Status:** Phase 2 — Engineering Intelligence

## Purpose

Implements the Cross-Agent Integration Testing system — validates the combined output of multiple coding agents, ensuring that individually correct changes work together when combined.

## Core Capabilities

### Controlled Integration Queue

- **Select PRs/tasks** for integration against a recorded base revision
- **Temporary integration branches** — never a protected branch
- **Combine compatible changes** from selected PRs/tasks
- **Run configured checks** — targeted, integration, and regression tests
- **Check API, dependency, and schema compatibility**
- **Report pass/fail** with failing combination and responsible change
- **Re-run when base or included changes move** — expose stale results
- **No promotion** directly to a protected branch

### Integration Validation

- **Track changes** from every agent
- **Create temporary integration branches**/workspaces
- **Combine compatible changes** and run validation
- **Check API compatibility** — endpoint compatibility, request/response schema
- **Check dependency compatibility** — version ranges, breaking changes
- **Check schema compatibility** — database, API, configuration schemas
- **Identify conflicting assumptions** between agent implementations
- **Route failures** back to responsible agents/tasks
- **Never merge unvalidated combinations** into protected branches

## Interface

### Key Types (Zod schemas, `packages/contracts`)

- `IntegrationRun` — run configuration, base SHA, included PR/tasks, status
- `IntegrationResult` — pass/fail, failing combination, responsible change evidence
- `CompatibilityCheck` — API, dependency, schema check results

### Key Endpoints (under `/api/v1`)

- `POST /api/v1/integration-runs/start` — start a new integration run
- `GET /api/v1/integration-runs/:id` — get integration run status
- `POST /api/v1/integration-runs/:id/cancel` — cancel an integration run
- `GET /api/v1/integration-runs` — list integration runs

## Phase 2 Deliverables

- [ ] Controlled integration queue implementation
- [ ] Temporary integration workspace management
- [ ] Change combination logic (merge PR changes into isolation base)
- [ ] Targeted test execution for integration validation
- [ ] Regression test suite execution
- [ ] API compatibility checking
- [ ] Dependency compatibility checking
- [ ] Schema compatibility checking
- [ ] Conflicting assumptions detection
- [ ] Failure routing to responsible agents/tasks
- [ ] Integration run status tracking and reporting
- [ ] Dashboard integration run rendering
- [ ] Integration test fixtures and benchmarks
- [ ] Security tests for prompt injection via combined agent content

## Configuration

No new environment variables are required for integration core functionality, but the following may be configured:

- `INTEGRATION_MAX_COMBINATION_SIZE` — max PRs/tasks in one integration run (default: 5)
- `INTEGRATION_TIMEOUT_MINUTES` — max time for an integration run (default: 60)
- `INTEGRATION_REQUIRE_HEALTH_CHECK` — whether integrations require prior health checks (default: true)
- `INTEGRATION_PROTECT_BRANCHES` — whether integrations never promote to protected branches (default: true, hard constraint)
