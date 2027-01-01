# Task brief — Agents-core conformance baseline

## Task

Make the contracts schemas and agents-core conformance kit compile and run against an in-test mock adapter.

## Why

The adapter contract is a Phase 1/MVP boundary. Before adding or verifying provider adapters, the shared schemas and conformance runner must be executable without relying on incorrect cross-package paths or unawaited promises.

## In scope

- Fix runtime Zod references in `packages/contracts`.
- Fix agents-core/contracts imports and TypeScript/Vitest resolution for this slice.
- Make the conformance runner await adapter lifecycle, capability, execution, status, cancellation, and usage calls.
- Define the `AgentAdapter` type used by the registry.
- Fix the mock adapter in the existing conformance test.
- Add scoped root/package test and typecheck entry points needed to verify this slice.

## Out of scope

- Live Claude Code, Codex, or OpenCode verification.
- API routes, database schema, GitHub integration, runner isolation, and web dashboard work.
- Repairing unrelated broken packages or package build scripts.
- Claiming any provider capability is verified.

## Acceptance criteria

- [x] `AgentCapabilitiesSchema` validates a valid capability object and rejects an invalid support value.
- [x] The conformance test imports resolve through the configured workspace aliases/relative package paths.
- [x] `runConformanceKit` awaits async adapter methods and returns a structured result for the mock adapter.
- [x] Unsupported and unknown cancellation remain distinct and truthful in the mock.
- [x] TypeScript checks the contracts, agents-core source, and conformance test without errors.
- [x] No live-provider or production-readiness claim is made from mock-adapter tests.

## Contracts and modules

- Owned modules: `packages/contracts`, `packages/agents-core`, root Vitest/TypeScript resolution for this slice.
- Public interfaces changed: runtime schema construction only; exported type names remain aligned with the existing adapter contract.
- Dependencies: Vitest and TypeScript from the workspace manifests.

## Security and data

- Trust boundaries: adapter output remains untrusted; this task only exercises an in-memory mock.
- Permissions required: none.
- Sensitive actions: none.
- Data handled: synthetic test data only; no credentials or repository content.

## Verification plan

- Unit/contract: run the agents-core conformance Vitest suite.
- Typecheck: run TypeScript against the contracts/agents-core slice.
- Negative check: validate that the capability schema rejects an invalid support enum value in the test suite or a focused node assertion.
- Manual evidence: retain command output in the handoff; do not infer live provider support.

## Verification performed

- TypeScript: `tsc -p packages/agents-core/tsconfig.test.json` passed.
- Builds: `tsc -p packages/contracts/tsconfig.json` and `tsc -p packages/agents-core/tsconfig.json` passed.
- Unit/contract: Vitest ran `packages/agents-core/tests/conformance.test.ts` — 12 passed.
- Workspace install blocker: pnpm 10.0.0 filtered install for `@maecp/agents-core...` stopped before completion because the unrelated `packages/orchestration` manifest depends on missing workspace packages (`@maecp/queue`, and likewise `@maecp/runner` in that manifest). External test dependencies were installed only in a temporary verification directory; this does not prove a clean pnpm workspace install.

## Assumptions and open questions

- Existing uncommitted changes in this slice are adopted as the starting point and completed rather than overwritten.
- The correct long-term workspace installer remains pnpm per the provisional technical baseline; verification must not silently switch the project to another package manager.
- Create the missing queue/runner workspace packages (or correct the orchestration manifest through its owning task) before claiming a clean full-workspace install.
