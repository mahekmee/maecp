# ADR-017: Runner Isolation — Local Trusted Mode vs Container Production Mode

**Status:** Accepted direction; open runtime ADR to follow Phase 0 spike  
**Context:** MVP must support a trusted local subprocess runner for developer ergonomics, with explicit production guidance requiring container isolation. The system must never claim host-level isolation for local mode; production guidance requires container mode.  
**Decision:**
- **Local mode (MVP):** separate Node.js subprocess with scrubbed environment, worktree cwd, resource/time limits where the runtime provides them. The platform explicitly labels this as "trusted development mode only" in UI and docs. It cannot claim host credential isolation, filesystem isolation beyond OS permissions, or process isolation beyond the OS. Secret values are masked in logs. All production guidance requires container mode.
- **Container mode (production guidance):** one task container per attempt (Docker or Podman as configured), read-only rootfs where feasible, only worktree and temp paths mounted, no host environment variables, no host credential files, no container runtime socket exposed, non-root user with dropped caps, CPU/memory/PID/time limits, bounded logs, and network egress restricted to the model provider's endpoint when technically feasible. The runner image and limits are configurable via `MAECP_RUNNER_CONTAINER_IMAGE`, `MAECP_RUNNER_CPU_LIMITS`, `MAECP_RUNNER_MEMORY_LIMIT`, and `MAECP_RUNNER_TIME_LIMIT`.
- **Transition:** User explicitly selects runner mode per-agent-attempt or via org-/repo-level policy. UI shows a mode label and a warning when local mode is selected for production-like work.
- **Security boundary testing:** Container mode must be tested with a malicious README/issue/test to verify that host secrets, host environment, host credential files, and the container runtime socket are never accessible from an agent process.
**Evidence required before Phase 1:**
1. Local runner works end-to-end: task → isolated worktree → agent subprocess → platform captures commits → platform pushes PR via short-lived token.
2. Container runner works end-to-end with a test image; host isolation boundary verified via test artifacts.
3. UI labels local mode as trusted dev only and container mode as production guidance.
4. Resource limits are enforced; agent process cannot exceed configured CPU/memory/time.
**Consequences:** No developer needs Docker for MVP local use; production deployments require container runner and corresponding env/configuration. The core code path is shared; only the runner module implementation changes.
**Open questions:** Default runner mode selection; exact Docker/Podman runtime and image requirements; Windows/macOS local dev experience beyond subprocess; WSL requirements for macOS local mode.
