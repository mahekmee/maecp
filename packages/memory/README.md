# Memory Package

**Status:** Phase 2 — Engineering Intelligence

## Purpose

Implements the Developer Memory and Repository Context Engine — a persistent, versioned, auditable repository intelligence layer that gives platform agents reliable context about a repository and its history.

## Core Concepts

### Structured Repository Profile

- **Language/framework signals** — detected from file extensions, package configs
- **Tree structure** — top-level files and directories
- **Default branch** — recorded at sync time
- **CODEOWNERS** — recorded and enforced
- **Branch protection summary** — what protections are active
- **Conventions discovered** — from approved sources (CODEOWNERS, docs, CI configs)

### Separate Context Scopes

- **Global platform instructions** — MAECP-wide guidance, policies
- **Repository-specific instructions** — per-repo conventions, shortcuts
- **Individual task context** — task-scoped notes, temporary observations
- **Individual agent execution context** — per-attempt notes, observations

### Versioned and Auditable Entries

- Each memory entry has: version, status, source type/ref, created by, supersedes_id
- Agent-generated memories require review or policy approval before becoming trusted
- Users can inspect, edit, delete, and reset stored context
- Source and confidence are recorded for every entry

### Searchable Documentation First

- Structured metadata and docs before embeddings/vector search
- Embeddings/vector search only if retrieval quality tests justify the added dependency
- Fallback path always available when embeddings are unavailable or low confidence

## Interface

### Key Types (Zod schemas, `packages/contracts`)

- `MemoryEntry` — id, org, repository, scope, key/title/content, version, status, source, supersedes_id
- `RepositoryContext` — profile, conventions, important modules, dependencies, API contracts
- `TaskContext` — task-specific notes, observations, temporary facts

### Key Endpoints (under `/api/v1`)

- `GET /api/v1/memory/repository` — get repository context
- `GET /api/v1/memory/task` — get task context
- `GET /api/v1/memory/agent` — get agent execution context
- `POST /api/v1/memory/entries` — create a memory entry
- `PATCH /api/v1/memory/entries/:id` — update a memory entry
- `DELETE /api/v1/memory/entries/:id` — delete a memory entry
- `GET /api/v1/memory/search` — search memory entries

## Phase 2 Deliverables

- [ ] Structured repository profile storage and querying
- [ ] Separate context scopes (global, repository, task, attempt)
- [ ] Versioned, auditable memory entries with source tracking
- [ ] Inspect/edit/delete/reset user controls
- [ ] Searchable structured metadata (embeddings optional, justified)
- [ ] Agent-generated memory review/policy approval flow
- [ ] Dashboard memory context rendering
- [ ] Memory cleanup and retention policy
- [ ] Memory import/export for migration
- [ ] Security tests for cross-tenant memory isolation
- [ ] Prompt injection tests via memory content

## Configuration

No environment variables are required for memory core functionality, but the following may be configured:

- `MEMORY_RETENTION_DAYS` — how long to keep memory entries (default: 90)
- `MEMORY_AGENT_REVIEW_REQUIRED` — whether agent-generated memories need approval (default: true)
- `MEMORY_SEARCH_ENABLED` — whether vector search is enabled (default: false, MVP)
- `MEMORY_MAX_ENTRIES` — max entries per repository (default: 1000)
