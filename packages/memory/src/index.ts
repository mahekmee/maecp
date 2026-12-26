/*
 * MAECP Memory — Developer Repository Context Engine
 * Phase 2 — Engineering Intelligence
 * 
 * Persistent, versioned, auditable repository intelligence layer.
 * Gives platform agents reliable context about a repository and its history.
 */

import { z } from "zod";
import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

import { MAECP_WORKTREE_ROOT_DEFAULT } from "../git/src/index";

// ============================================================
// Memory Entry Schema
// ============================================================

export const MemoryEntrySchema = z.object({
  id: z.string(),
  orgId: z.string(),
  repositoryId: z.string().optional(),
  scope: z.enum(["global", "repository", "task", "attempt"]),
  key: z.string(),
  title: z.string(),
  content: z.string(),
  version: z.string().default("1.0.0"),
  status: z.enum(["active", "archived", "superseded"]),
  sourceType: z.enum(["human", "agent", "system", "import"]),
  sourceRef: z.string().optional(), // commit SHA, PR number, task ID, etc.
  createdBy: z.string().optional(),
  createdAt: z.string().default(() => new Date().toISOString()),
  supersedesId: z.string().optional(),
  approvedBy: z.string().optional(),
  approvedAt: z.string().optional(),
});

export type MemoryEntry = z.infer<typeof MemoryEntrySchema>;

/** Repository context profile */
export const RepositoryContextSchema = z.object({
  id: z.string(),
  orgId: z.string(),
  repositoryId: z.string(),
  language: z.string().optional(),
  framework: z.string().optional(),
  defaultBranch: z.string(),
  keyFiles: z.array(z.string()).default([]),
  conventions: z.record(z.string()).default({}),
  dependencies: z.record(z.string()).default({}),
  apiContracts: z.array(z.string()).default([]),
  testingStrategy: z.string().optional(),
  knownTechnicalDebt: z.array(z.string()).default([]),
  priorDecisions: z.array(z.object({
    id: z.string(),
    description: z.string(),
    decisionAt: z.string(),
    decidedBy: z.string(),
  })).default([]),
  activeTasks: z.array(z.string()).default([]),
  createdAt: z.string().default(() => new Date().toISOString()),
  updatedAt: z.string().default(() => new Date().toISOString()),
});

export type RepositoryContext = z.infer<typeof RepositoryContextSchema>;

/** Task context */
export const TaskContextSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  repositoryId: z.string(),
  notes: z.array(z.string()).default([]),
  observations: z.array(z.string()).default([]),
  temporaryFacts: z.record(z.string()).default({}),
  agentContext: z.record(z.string()).default({}),
  createdAt: z.string().default(() => new Date().toISOString()),
  updatedAt: z.string().default(() => new Date().toISOString()),
});

export type TaskContext = z.infer<typeof TaskContextSchema>;

// ============================================================
// Memory Storage (File-Based with JSON)
 * In production, this would be backed by PostgreSQL with full versioning.
// ============================================================

const MEMORY_ROOT = path.join(process.cwd(), ".maecp-memory");

/**
 * Ensure the memory storage directory exists.
 */
function ensureMemoryDir(repoId?: string): string {
  const dir = repoId
    ? path.join(MEMORY_ROOT, repoId)
    : MEMORY_ROOT;
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

/**
 * Save a memory entry to disk.
 * 
 * @param entry The memory entry to save
 * @param repoId Optional repository ID for scoped storage
 */
function saveMemoryEntry(entry: MemoryEntry, repoId?: string): string {
  const dir = ensureMemoryDir(repoId);
  const filePath = path.join(dir, `${entry.id}.json`);
  fs.writeFileSync(filePath, JSON.stringify(entry, null, 2));
  return filePath;
}

/**
 * Load a memory entry from disk.
 * 
 * @param entryId The memory entry ID
 * @param repoId Optional repository ID for scoped storage
 * @returns The memory entry, or null if not found
 */
function loadMemoryEntry(entryId: string, repoId?: string): MemoryEntry | null {
  const dir = ensureMemoryDir(repoId);
  const filePath = path.join(dir, `${entryId}.json`);

  try {
    const data = fs.readFileSync(filePath, "utf-8");
    const entry = JSON.parse(data) as MemoryEntry;
    // Validate with schema (will throw if invalid)
    MemoryEntrySchema.parse(entry);
    return entry;
  } catch {
    return null;
  }
}

/**
 * Search memory entries by criteria.
 * 
 * @param repoId Optional repository ID
 * @param scope Optional scope filter
 * @param keyPrefix Optional key prefix filter
 * @returns Array of matching memory entries
 */
function searchMemoryEntries(
  repoId?: string,
  scope?: MemoryEntry["scope"],
  keyPrefix?: string
): MemoryEntry[] {
  const dir = ensureMemoryDir(repoId);
  const entries: MemoryEntry[] = [];

  const files = fs.readdirSync(dir).filter(f => f.endsWith(".json"));

  for (const file of files) {
    const entry = loadMemoryEntry(file.replace(".json", ""), repoId);
    if (entry) {
      // Apply filters
      if (scope && entry.scope !== scope) continue;
      if (keyPrefix && !entry.key.startsWith(keyPrefix)) continue;
      entries.push(entry);
    }
  }

  return entries;
}

// ============================================================
// Repository Context Management
// ============================================================

/**
 * Build a repository context profile from the actual repository.
 * 
 * @param repoPath Path to the bare/repository mirror
 * @param orgId Organization ID
 * @param repositoryId MAECP repository ID
 * @returns RepositoryContext profile
 */
function buildRepositoryContext(
  repoPath: string,
  orgId: string,
  repositoryId: string
): RepositoryContext {
  const conventions: Record<string, string> = {};
  const dependencies: Record<string, string> = {};
  const keyFiles: string[] = [];

  try {
    // Read top-level files and directories
    const entries = execSync(
      `ls -la "${repoPath}" 2>/dev/null | grep -v '^total' | awk '{print $NF}'`,
      { stdio: "pipe" }
    ).toString();

    const topLevel = entries.split("\n").filter((f: string) => f.trim());

    for (const item of topLevel) {
      const trimmed = item.trim();
      if (trimmed && trimmed !== "." && trimmed !== "..") {
        keyFiles.push(trimmed);
      }
    }

    // Read package.json for language/framework info
    const pkgPath = path.join(repoPath, "package.json");
    if (fs.existsSync(pkgPath)) {
      try {
        const pkgContent = fs.readFileSync(pkgPath, "utf-8");
        const pkg = JSON.parse(pkgContent);
        if (pkg.dependencies) {
          for (const [dep, version] of Object.entries(pkg.dependencies)) {
            dependencies[dep] = version;
          }
        }
        if (pkg.devDependencies) {
          for (const [dep, version] of Object.entries(pkg.devDependencies)) {
            dependencies[dep] = version;
          }
        }
        if (pkg.scripts) {
          conventions.scripts = JSON.stringify(pkg.scripts);
        }
        if (pkg.name) {
          conventions.name = pkg.name;
        }
        if (pkg.description) {
          conventions.description = pkg.description;
        }
      } catch {
        // Ignore errors reading package.json
      }

      // Read .github/CODEOWNERS if it exists
      const codownersPath = path.join(repoPath, ".github", "CODEOWNERS");
      if (fs.existsSync(codownersPath)) {
        try {
          const codownersContent = fs.readFileSync(codownersPath, "utf-8");
          conventions.codeowners = codownersContent;
        } catch {
          // Ignore errors
      }

      // Read CI config for testing strategy
      const ciPath = path.join(repoPath, ".github", "workflows");
      if (fs.existsSync(ciPath)) {
        conventions.testingStrategy = "github-actions";
      }
    }
  } catch {
    // Ignore errors building context
  }

  return {
    id: `${orgId}-${repositoryId}`,
    orgId,
    repositoryId,
    language: undefined,
    framework: undefined,
    defaultBranch: undefined,
    keyFiles,
    conventions,
    dependencies,
    apiContracts: [],
    testingStrategy: undefined,
    knownTechnicalDebt: [],
    priorDecisions: [],
    activeTasks: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

// ============================================================
// Task Context Management
// ============================================================

/**
 * Create a task context for tracking observations during agent execution.
 * 
 * @param taskId The task ID
 * @param repositoryId The repository ID
 * @returns Task context ID
 */
function createTaskContext(taskId: string, repositoryId: string): string {
  const contextId = `${taskId}-context`;
  const context: TaskContext = {
    id: contextId,
    taskId,
    repositoryId,
    notes: [],
    observations: [],
    temporaryFacts: {},
    agentContext: {},
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  saveMemoryEntry({
    id: contextId,
    orgId: "",
    repositoryId,
    scope: "task",
    key: contextId,
    title: `Task context for ${taskId}`,
    content: JSON.stringify(context),
    status: "active",
    sourceType: "system",
  });

  return contextId;
}

/**
 * Update task context with a new observation.
 * 
 * @param contextId The task context ID
 * @param observation The observation to add
 * @param repoId Repository ID
 */
function updateTaskContext(contextId: string, observation: string, repoId: string): void {
  const entry = loadMemoryEntry(contextId, repoId);
  if (!entry) return;

  const context = JSON.parse(entry.content) as TaskContext;
  context.observations.push(observation);
  context.updatedAt = new Date().toISOString();

  saveMemoryEntry({
    ...entry,
    content: JSON.stringify(context),
    updatedAt: new Date().toISOString(),
  });
}

// ============================================================
// Export Types and Functions
// ============================================================

export { 
  MemoryEntrySchema, 
  RepositoryContextSchema, 
  TaskContextSchema,
  ensureMemoryDir,
  saveMemoryEntry,
  loadMemoryEntry,
  searchMemoryEntries,
  buildRepositoryContext,
  createTaskContext,
  updateTaskContext
};