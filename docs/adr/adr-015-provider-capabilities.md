# ADR-015: Provider Capability Matrices and Adapter Contracts

**Status:** Phase 0 Spike (Required before Phase 1)  
**Context:** Phase 0 must produce capability matrices for Claude Code, Codex, and OpenCode documenting official non-interactive integration surfaces, cancellation/pause/resume truth, event/stream support, usage/cost availability, and sandbox assumptions. No mock integrations may be presented as real; unsupported capabilities must be explicitly labeled `unknown` or `unsupported`.  
**Decision:** Three separate conformance test suites (`packages/adapters/claude-code`, `packages/adapters/codex`, `packages/adapters/opencode`) each implement the `AgentAdapter` contract from `packages/agents-core` and pass a conformance kit. Where a provider lacks a capability, the adapter reports `unsupported` or `unknown`; those capabilities are not called through the platform.  
**Evidence required before Phase 1:**
1. Documented capability matrix per provider with source references (official docs, verified probe, or confirmed limitation).
2. All conformance kit tests pass (in-package test doubles only, no external network).
3. At least one full end-to-end run in a test repository where the real provider completes a task in isolation, resulting in a platform-pushed branch/PR with correct task-to-agent traceability.
4. Provider versions, environment restrictions, sandbox assumptions, and any unimplemented features are recorded.
**Consequences:** The core orchestrator never switches on provider names; it only asks declared capabilities. No provider is ever marked "connected" or "working" without a live verification run. Unsupported capabilities remain unavailable in UI/API with a human-readable explanation.
**Open questions:** Default runner mode (`local` vs `container`) for each provider; whether cost/model usage data can be reliably captured per provider.
