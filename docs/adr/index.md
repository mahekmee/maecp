# ADR Index — MAECP

| ID | Title | Status |
|---|---|---|
| ADR-001 | Modular monolith with separate web, API, and worker processes | Accepted |
| ADR-002 | Coding agents integrate through capability-aware adapters; core never depends on a provider | Accepted |
| ADR-003 | One isolated worktree per attempt; platform performs authorized GitHub writes | Accepted |
| ADR-004 | PostgreSQL is system of record and durable queue/outbox; Redis optional not required at MVP | Accepted |
| ADR-005 | GitHub owns Git/PR/CI truth; MAECP owns tasks, ownership, policy, assessments, and audit | Accepted |
| ADR-006 | Deterministic policy engine outside models enforces permissions, scope, approvals, forbidden actions | Accepted |
| ADR-007 | Repository/agent/model content is untrusted data; model output is untrusted proposal | Accepted |
| ADR-008 | REST for commands/queries and SSE for dashboard updates; no WebSocket at MVP | Accepted |
| ADR-009 | Toolchain baseline: TypeScript, Next.js web, Node worker/API, PostgreSQL, object-storage port | Provisional |
| ADR-010 | Local subprocess runner is trusted dev mode only; container isolation required for production | Accepted direction; runtime ADR open |
| ADR-011 | Platform reasoning uses a separate model gateway; never the authoring agent as sole reviewer | Accepted direction; providers/defaults open |
| ADR-012 | Third-party plugins execute only under explicit capability/permission and isolation model | Deferred to V3; open |
