# Observability Package

**Status:** Phase 1 — Core Infrastructure

## Purpose

Provides structured logging, correlation IDs, metrics, health checks, and audit trail for the MAECP platform. Ensures observability is baked in from the start, not added as an afterthought.

## Structured Logging

### Log Format

All services must emit structured JSON logs with the following fields:

| Field | Description |
|---|---|
| `time` | ISO-8601 UTC timestamp |
| `level` | `debug`, `info`, `warn`, `error` |
| `service` | Service name (`api`, `worker`, `web`, `scheduler`) |
| `version` | Package version (from `package.json` or `meta`) |
| `correlationId` | Generated at ingress; propagated across all internal calls |
| `requestId` | HTTP request ID or job ID, as applicable |
| `actor` | `{ type: "user" | "agent" | "system" | "github"; id?: string }` |
| `event` | Description of the event/state change |
| `duration` | Operation duration in ms (where applicable) |
| `outcome` | `success`, `failure`, `partial`, `skipped`, `unknown` |
| `metadata` | Optional redacted JSON with safe keys |

### Redaction Requirements

Before any log entry is persisted or displayed:

- Never include secrets: API keys, auth headers, cookies, tokens, private keys
- Mask/omit provider-specific patterns that may leak credentials
- Secret canaries in tests must never appear in logs, events, audit, errors, UI, or artifacts
- Use centralized redaction function; do not inline regex patterns

### Log Channels

- **Application logs:** diagnostic detail; written to local file or stdout in development
- **Execution events:** agent/attempt history; persisted to database for replay and audit
- **Audit events:** who did what to which subject; append-only; never silently dropped
- **Activity feed:** user-facing summary; filtered and digested version of audit events

## Correlation IDs

### Propagation Rules

- Correlation ID is generated at ingress (HTTP request entry, job start, SSE connect)
- Propagated through: HTTP calls, job outbox, runner execution, agent execution events
- Each new outbound call must include the correlation ID in headers; the receiver must forward it
- If a new correlation ID is generated for a sub-task, the original must be preserved as `causationId`
- Correlate across: API → job → runner → agent → execution events → audit events

### ID Formats

- Correlation ID: UUID v4, generated at ingress
- Request ID: UUID v4 or monotonic counter per connection
- Job ID: UUID v4
- Attempt ID: UUID v4
- Audit event ID: UUID v4
- SSE event ID: monotonic per stream connection

## Metrics

### Export Format

Metrics should be exportable in a standard format. Prometheus is optional but not required for self-hosting.

### Key Metrics

| Metric | Type | Description |
|---|---|---|
| `http_requests_total` | counter | total HTTP requests, labeled by endpoint, method, status code |
| `http_request_duration_seconds` | histogram | request latency in seconds |
| `http_requests_in_progress` | gauge | number of concurrent requests |
| `queue_jobs_total` | gauge | total jobs in queue, labeled by status (pending, running, completed, failed, dead_letter) |
| `queue_job_age_seconds` | histogram | how long jobs have been in current state |
| `queue_job_retries_total` | counter | total retry attempts across all jobs |
| `queue_job_dead_letters_total` | counter | total jobs moved to dead letter |
| `attempts_active` | gauge | number of currently running agent attempts |
| `attempts_completed_total` | counter | total completed attempts (success + failure) |
| `attempts_failed_total` | counter | total failed attempts, labeled by error type |
| `webhook_deliveries_total` | counter | total webhook deliveries, labeled by status (processed, ignored, failed) |
| `webhook_lag_seconds` | gauge | age of last webhook delivery |
| `sse_connections_active` | gauge | number of active SSE connections |
| `sse_reconnects_total` | counter | total SSE client reconnects |
| `auth_login_total` | counter | total logins, labeled by method (oauth, password, token) |
| `auth_failure_total` | counter | total auth failures, labeled by reason |
| `policy_decisions_total` | counter | total policy decisions, labeled by outcome (allow, deny, require_approval) and operation |
| `api_errors_total` | counter | total API errors, labeled by error code |

### Export Methods

- HTTP endpoint `/metrics` (Prometheus format, optional)
- JSON lines file for Prometheus scraping
- Built-in export via `pnpm db:export` for custom analysis

## Health Checks

### `/health/live`

- Checks: process liveness only
- Returns `200 OK` if the process is running
- Used by container orchestration (Kubernetes liveness probe)

### `/health/ready`

- Checks: PostgreSQL connectivity, required dependencies
- Returns `200 OK` if healthy, or `503 Service Unavailable` if degraded
- Surfaces degraded optional dependencies without falsely claiming full health
- Returns details of which checks passed/failed

### Optional Dependency Checks

- Redis (if used for queue coordination)
- Object storage connectivity
- Model gateway connectivity
- External CI provider connectivity

These should be surfaced as degraded, not failures, in `/health/ready`.

## Audit Trail

### Audit Event Schema

Every write action and policy decision must produce an audit event with:

| Field | Description |
|---|---|
| `id` | UUID v4 |
| `occurredAt` | ISO-8601 UTC timestamp |
| `orgId` | Organization identifier |
| `actorType` | `"user"` | `"agent"` | `"system"` | `"github"` |
| `actorId` | Identifier of the actor (user ID, agent instance ID, GitHub ID) |
| `action` | The action that was performed |
| `subjectType` | `"task"` | `"attempt"` | `"pr"` | `"commit"` | `"policy"` | `"approval"` |
| `subjectId` | Identifier of the subject |
| `correlationId` | Link to the originating request/job |
| `metadata` | Redacted JSON with safe keys (evidence, revision, etc.) |
| `status` | `success`, `failure`, `partial`, `skipped` |

### Append-Only Storage

- Audit events are append-only; never deleted or rewritten
- Retention policy configurable per data class
- Audit retention must not silently drop write history
- Events are indexed by `orgId`, `occurredAt`, `action`, `subjectType` for querying

### Queryable Fields

- By `orgId` and date range
- By `action` and `subjectType`
- By `correlationId` to trace a complete user journey
- By `actorType` and `actorId` for tenant isolation reports

## Phase 1 Deliverables

- [ ] Structured JSON logging implementation with redaction
- [ ] Correlation ID middleware for all HTTP calls and job processing
- [ ] `/health/live` and `/health/ready` endpoints
- [ ] Key metrics collection and export
- [ ] Audit event append-only storage and querying
- [ ] Log retention policy and implementation
- [ ] Log redaction tests (secret canary)
- [ ] Metrics unit and integration tests
- [ ] Health endpoint tests
- [ ] Audit event persistence and replay tests

## Configuration

No environment variables are required for observability core functionality, but the following may be configured:

- Log level (`debug`, `info`, `warn`, `error`) — default: `info`
- Log retention period per data class
- Metrics export interval and format
- Health check interval and dependencies
