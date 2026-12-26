# Conflicts Package

**Status:** Phase 2 — Engineering Intelligence

## Purpose

Implements the Intelligent Merge Conflict Management Agent — responsible for detecting, analyzing, preventing, and resolving merge conflicts with a safety-first process.

## Core Capabilities

### Conflict Detection

- **Direct merge conflicts** from Git mergeability checks
- **Same-file modifications** — two agents editing the same file
- **Same-function modifications** — concurrent changes to the same function
- **Modify/delete conflicts** — one agent modifies, another deletes
- **Add/add conflicts** — both agents add content to the same location
- **Conflicting dependency updates** — different dependency version bumps
- **Incompatible API changes** — breaking changes from different assumptions
- **Database schema conflicts** — incompatible migration changes
- **Configuration conflicts** — divergent config changes
- **Test conflicts** — mutually exclusive test setups
- **Architectural incompatibilities** — Git cannot detect high-level mismatches

### Conflict Prevention (Phase 2)

- **Analyze planned tasks** before agents begin work
- **Identify overlapping files and components** via declared scope
- **Establish temporary file/component ownership** via ownership claims
- **Detect conflicting changes** before they reach the PR stage
- **Coordinate integration order** for safe merge sequencing
- **Notify affected agents** about incompatible changes

### Conflict Resolution (Phase 2)

- **Fetch the latest base branch**
- **Create an isolated integration workspace**
- **Analyze conflicting changes** and identify intent behind both implementations
- **Read relevant tests and architectural documentation**
- **Generate possible resolutions** (patches, strategies)
- **Apply the safest compatible resolution** — never blindly select one side
- **Run targeted tests** to validate the resolution
- **Run broader regression tests** to ensure no behavior is lost
- **Verify that neither implementation's required functionality was accidentally removed**
- **Generate an explanation of the resolution**
- **Push the resolution to the appropriate branch only when authorized**

### Critical Safety Requirements

- **Never blindly select one side** of a conflict
- **Never automatically overwrite code** simply to make Git report a clean merge
- **If changes represent incompatible business logic or unclear requirements**, stop and request human intervention
- **Maintain original commits and a complete audit trail**

## Interface

### Key Types (Zod schemas, `packages/contracts`)

- `ConflictDetection` — result of conflict analysis, including type, severity, affected files, base/ours/theirs SHAs
- `ResolutionCandidate` — a proposed patch strategy with explanation and rationale
- `ResolutionValidation` — test results from targeted and regression validation

### Key Endpoints (under `/api/v1`)

- `POST /api/v1/conflicts/detect` — detect conflicts for a PR or branch
- `GET /api/v1/conflicts/:id` — get conflict details and resolution candidates
- `POST /api/v1/conflicts/:id/resolve` — propose and validate a resolution
- `GET /api/v1/conflicts` — list active conflicts across repositories

## Phase 2 Deliverables

- [ ] Conflict detection engine (Git mergeability + local isolated merge check)
- [ ] Conflict classification and severity scoring
- [ ] Ownership-based prevention (scheduler checks before agent start)
- [ ] Integration workspace creation for resolution candidates
- [ ] Resolution candidate generation (strategy selection)
- [ ] Targeted test execution for validation
- [ ] Regression test suite execution
- [ ] Human-in-the-loop stop for ambiguous/incompatible cases
- [ ] Audit trail maintenance (original commits preserved)
- [ ] Conflict UI dashboard rendering
- [ ] Conflict resolution test fixtures and benchmarks
- [ ] Security tests for prompt injection via conflict content

## Configuration

No new environment variables are required for conflicts core functionality, but the following may be configured:

- `CONFLICT_ANALYSIS_TIMEOUT_MS` — timeout for conflict analysis (default: 30000)
- `CONFLICT_RESOLUTION_MAX_CANDIDATES` — max resolution candidates to generate (default: 3)
- `CONFLICT_AUTO_RESOLVE_ENABLED` — whether auto-resolution is enabled (default: false, requires human approval)
- `CONFLICT_REQUIRE_HEALTH_CHECK` — whether resolutions require health check pass (default: true)
