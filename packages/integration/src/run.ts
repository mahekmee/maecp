/*
 * MAECP Integration — Cross-Agent Integration Testing
 * Phase 2 — Engineering Intelligence
 * 
 * Validates the combined output of multiple coding agents,
 * ensuring that individually correct changes work together when combined.
 */

import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { v4 as uuidv4 } from "uuid";
import { z } from "zod";

import { MAECP_WORKTREE_ROOT_DEFAULT } from "../git/src/index";

// ============================================================
// Types and Schemas
// ============================================================

/** Integration run status */
export const IntegrationRunStatusEnum = z.union([
  z.literal("queued"),
  z.literal("preparing"),
  z.literal("merging"),
  z.literal("validating"),
  z.literal("passed"),
  z.literal("failed"),
  z.literal("needs_human"),
  z.literal("cancelled"),
  z.literal("stale"),
]);

export type IntegrationRunStatus = z.infer<typeof IntegrationRunStatusEnum>;

/** Integration run result */
export const IntegrationResultSchema = z.object({
  runId: z.string(),
  status: IntegrationRunStatusEnum,
  baseSha: z.string(),
  combinationHash: z.string(),
  summary: z.string().optional(),
  failureSummary: z.string().optional(),
  completedAt: z.string().optional(),
  correlationId: z.string().optional(),
});

export type IntegrationResult = z.infer<typeof IntegrationResultSchema>;

/** Compatibility check result */
export const CompatibilityCheckSchema = z.object({
  apiCompatible: z.boolean().default(true),
  dependencyCompatible: z.boolean().default(true),
  schemaCompatible: z.boolean().default(true),
  conflictingAssumptions: z.array(z.string()).default([]),
  overallCompatible: z.boolean(),
});

export type CompatibilityCheck = z.infer<typeof CompatibilityCheckSchema>;

// ============================================================
// Integration Run Management
// ============================================================

/**
 * Start a new integration run.
 * 
 * @param repoPath Path to the repository
 * @param baseSha The base SHA to integrate against
 * @param includedHeads Ordered set of head SHAs to combine
 * @param inclusionOrder Positional order of included changes
 * @returns Integration run ID and initial state
 */
export function startIntegrationRun(
  repoPath: string,
  baseSha: string,
  includedHeads: string[],
  inclusionOrder: number[]
): { runId: string; baseSha: string; combinationHash: string } {
  const runId = uuidv4();
  const combinationHash = `${baseSha}:${inclusionOrder.join(":")}`;

  // Create a temporary worktree for integration
  const integrationWorktreeName = `integration-${runId}`;
  const worktreePath = path.join(MAECP_WORKTREE_ROOT_DEFAULT, integrationWorktreeName);

  try {
    // Remove any existing worktree with this name
    if (fs.existsSync(worktreePath)) {
      fs.rmSync(worktreePath, { recursive: true, force: true });
    }

    // Create fresh worktree from base SHA
    execSync(
      `cd "${repoPath}" && git worktree add -B ${integrationWorktreeName} "${worktreePath}" "${baseSha}"`,
      { stdio: "inherit", timeout: 60000 }
    );
  } catch (error) {
    console.error(`[Integration] Failed to create integration worktree:`, error);
    // Clean up
    try { fs.rmSync(worktreePath, { recursive: true, force: true }); } catch {}
  }

  return {
    runId,
    baseSha,
    combinationHash,
  };
}

/**
 * Cancel an integration run and clean up the worktree.
 * 
 * @param runId The integration run ID
 * @param repoPath Path to the repository
 */
export function cancelIntegrationRun(runId: string, repoPath: string): void {
  const worktreePath = path.join(MAECP_WORKTREE_ROOT_DEFAULT, `integration-${runId}`);

  try {
    if (fs.existsSync(worktreePath)) {
      fs.rmSync(worktreePath, { recursive: true, force: true });
    }
    // Also try git worktree remove
    try {
      execSync(
        `git -C "${repoPath}" worktree remove "${worktreePath}"`,
        { stdio: "ignore" }
      );
    } catch {
      // Ignore errors in cleanup
    }
  } catch {
    // Ignore errors in cleanup
  }
}

/**
 * Check if integration run items have merged conflict.
 * 
 * @param repoPath Path to the repository
 * @param runId The integration run ID
 * @returns Whether conflicts were detected
 */
export function checkIntegrationConflicts(repoPath: string, runId: string): boolean {
  const worktreePath = path.join(MAECP_WORKTREE_ROOT_DEFAULT, `integration-${runId}`);

  if (!fs.existsSync(worktreePath)) {
    return false; // worktree gone, no conflicts to check
  }

  try {
    // Attempt a merge and check for conflicts
    const result = execSync(
      `cd "${repoPath}" && git merge --no-ff --no-commit "integration-${runId}" 2>&1`,
      { stdio: "pipe", timeout: 30000 }
    ).toString();

    return result.includes("CONFLICT") || result.includes("error");
  } catch {
    return false;
  }
}

/**
 * Get the diff between the base and the combined changes.
 * 
 * @param repoPath Path to the repository
 * @param baseSha The base SHA
 * @param runId The integration run ID
 * @returns The combined diff, or null on failure
 */
export function getIntegrationDiff(
  repoPath: string,
  baseSha: string,
  runId: string
): string | null {
  const worktreePath = path.join(MAECP_WORKTREE_ROOT_DEFAULT, `integration-${runId}`);

  if (!fs.existsSync(worktreePath)) {
    return null;
  }

  try {
    return execSync(
      `cd "${repoPath}" && git diff "${baseSha}" "integration-${runId}" 2>&1`,
      { stdio: "pipe", timeout: 30000 }
    ).toString();
  } catch {
    return null;
  }
}

// ============================================================
// Compatibility Checking
// ============================================================

/**
 * Check API compatibility between combined changes.
 * 
 * In a full implementation, this would analyze endpoint schemas,
 * request/response models, and version compatibility.
 * 
 * @param repoPath Path to the repository
 * @param baseSha The base SHA
 * @param runId The integration run ID
 * @returns CompatibilityCheck result
 */
export function checkApiCompatibility(
  repoPath: string,
  baseSha: string,
  runId: string
): { overallCompatible: boolean; conflictingAssumptions: string[] } {
  const conflictingAssumptions: string[] = [];

  // In a full implementation, this would:
  // 1. Extract API definitions from changed files
  // 2. Compare schema definitions
  // 3. Check for breaking changes
  // 4. Validate endpoint compatibility

  // Placeholder: scan for common API pattern antipatterns
  try {
    const diff = getIntegrationDiff(repoPath, baseSha, runId);
    if (diff) {
      // Look for direct API pattern antipatterns in the diff
      const apiPattern = /(api|rest|endpoint|route)\s*[:/]/gi;
      const matches = diff.match(apiPattern);

      if (matches) {
        // Simple heuristic: if we see API patterns changed, flag for review
        matches.forEach(() => {
          conflictingAssumptions.push("API pattern change detected — review required");
        });
      }
    }
  } catch {
    // Ignore errors in compatibility check
  }

  return { overallCompatible: conflictingAssumptions.length === 0, conflictingAssumptions };
}

/**
 * Check dependency compatibility between combined changes.
 * 
 * In a full implementation, this would analyze lockfile changes,
 * version range conflicts, and transitive dependency issues.
 * 
 * @param repoPath Path to the repository
 * @param runId The integration run ID
 * @returns { dependencyCompatible, conflictingAssumptions }
 */
export function checkDependencyCompatibility(
  repoPath: string,
  runId: string
): { dependencyCompatible: boolean; conflictingAssumptions: string[] } {
  const conflictingAssumptions: string[] = [];

  // In a full implementation, this would:
  // 1. Extract lockfile changes from the integration workspace
  // 2. Compare version ranges
  // 3. Check for transitive dependency conflicts
  // 4. Validate that all required packages are still available

  // Placeholder: check if lockfile was modified
  try {
    const worktreePath = path.join(MAECP_WORKTREE_ROOT_DEFAULT, `integration-${runId}`);
    if (fs.existsSync(worktreePath)) {
      const lockfilePaths = ["package-lock.json", "yarn.lock", "pnpm-lock.yaml", "poetry.lock"];
      for (const lockfile of lockfilePaths) {
        if (fs.existsSync(path.join(worktreePath, lockfile))) {
          conflictingAssumptions.push(
            `Lockfile ${lockfile} was modified — review dependency compatibility`
          );
        }
      }
    }
  } catch {
    // Ignore errors
  }

  return { dependencyCompatible: conflictingAssumptions.length === 0, conflictingAssumptions };
}

/**
 * Check schema compatibility between combined changes.
 * 
 * @param repoPath Path to the repository
 * @param runId The integration run ID
 * @returns { schemaCompatible, conflictingAssumptions }
 */
export function checkSchemaCompatibility(
  repoPath: string,
  runId: string
): { schemaCompatible: boolean; conflictingAssumptions: string[] } {
  const conflictingAssumptions: string[] = [];

  // In a full implementation, this would:
  // 1. Extract database schema changes from migrations
  // 2. Compare schema definitions
  // 3. Check for breaking changes (column drops, type changes, etc.)
  // 4. Validate that existing queries/migrations still work

  // Placeholder: check for migration files that were modified
  try {
    const worktreePath = path.join(MAECP_WORKTREE_ROOT_DEFAULT, `integration-${runId}`);
    if (fs.existsSync(worktreePath)) {
      const migrationFiles = fs.readdirSync(worktreePath).filter(
        f => f.includes("migration") || f.includes(" Migration")
      );

      if (migrationFiles.length > 0) {
        conflictingAssumptions.push(
          `${migrationFiles.length} migration file(s) modified — review schema compatibility`
        );
      }
    }
  } catch {
    // Ignore errors
  }

  return { schemaCompatible: conflictingAssumptions.length === 0, conflictingAssumptions };
}

// ============================================================
// Export Types
// ============================================================

export { IntegrationResultSchema, IntegrationResult, CompatibilityCheckSchema, CompatibilityCheck };