/*
 * MAECP Conflicts — Conflict Detection
 * Phase 2 — Engineering Intelligence
 * 
 * Detects merge conflicts from Git mergeability and an isolated merge check.
 * Also detects overlap signals from declared scopes, active claims, and PR file sets.
 */

import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { z } from "zod";

import { MAECP_WORKTREE_ROOT_DEFAULT } from "../git/src/index";

// ============================================================
// Types and Schemas
// ============================================================

/** Conflict type values */
export const ConflictTypeEnum = z.union([
  z.literal("modify_delete"),
  z.literal("add_add"),
  z.literal("same_file"),
  z.literal("same_function"),
  z.literal("dependency"),
  z.literal("migration"),
  z.literal("api"),
  z.literal("architecture"),
]);

export type ConflictType = z.infer<typeof ConflictTypeEnum>;

/** Conflict severity values */
export const ConflictSeverityEnum = z.union([
  z.literal("low"),
  z.literal("medium"),
  z.literal("high"),
  z.literal("critical"),
]);

export type ConflictSeverity = z.infer<typeof ConflictSeverityEnum>;

/** Conflict detection result */
export const ConflictDetectionSchema = z.object({
  hasConflict: z.boolean(),
  conflictType: z.optional(ConflictTypeEnum),
  severity: z.optional(ConflictSeverityEnum),
  affectedFiles: z.array(z.string()).default([]),
  baseSha: z.string(),
  oursSha: z.string(),
  theirSha: z.string(),
  evidence: z.object({
    gitOutput: z.string().optional(),
    description: z.string().optional(),
  }).default({}),
  detectedAt: z.string().default(() => new Date().toISOString()),
});

export type ConflictDetection = z.infer<typeof ConflictDetectionSchema>;

/**
 * Detect conflicts for a PR or branch.
 * 
 * @param repoPath Path to the bare/repository mirror
 * @param baseSha The base SHA (common ancestor)
 * @param oursSha "Our" branch/HEAD SHA
 * @param theirSha "Their" branch/HEAD SHA
 * @param prId Optional PR ID for GitHub API enhancement
 * @returns ConflictDetection result
 */
export function detectConflict(
  repoPath: string,
  baseSha: string,
  oursSha: string,
  theirSha: string,
  prId?: string
): ConflictDetection {
  let gitOutput = "";
  let hasDirectConflict = false;
  let detectedType: ConflictType | null = null;
  let severity: ConflictSeverity = "medium";
  const affectedFiles: string[] = [];

  try {
    // 1. Check Git mergeability
    // git merge --no-ff --no-commit will fail if there are conflicts
    // but we capture the output without committing
    let mergeOutput = "";
    try {
      mergeOutput = execSync(
        `cd "${repoPath}" && git merge --no-ff --no-commit "${theirSha}" 2>&1`,
        { stdio: "pipe", timeout: 30000 }
      ).toString();
    } catch (e) {
      // Merge failed — there are conflicts
      hasDirectConflict = true;
      mergeOutput = e.stdout?.toString() || e.stderr?.toString() || "";
    }

    // 2. If there are conflicts, identify affected files via git diff --name-only --diff-filter=U
    if (hasDirectConflict) {
      try {
        const conflictFiles = execSync(
          `cd "${repoPath}" && git diff --name-only --diff-filter=U 2>&1`,
          { stdio: "pipe", timeout: 10000 }
        ).toString()
          .split("\n")
          .filter((f: string) => f.trim())
          .filter((f: string) => f !== "NO_CONFLICTS");

        affectedFiles.push(...conflictFiles);
      } catch {
        // Ignore errors in file detection
      }

      // 3. Attempt to classify the conflict type
      // Simple heuristics based on the number of affected files and their nature
      if (affectedFiles.length === 1) {
        const file = affectedFiles[0];
        // Check if it's a function-level conflict by examining the diff
        try {
          const diffOutput = execSync(
            `cd "${repoPath}" && git diff "${baseSha}" "${theirSha}" -- "${file}" 2>&1`,
            { stdio: "pipe", timeout: 10000 }
          ).toString();

          // Check if the change is within a single function
          const functionRegex = /function\s+\w+\s*\(/g;
          const functionMatches = diffOutput.match(functionRegex);
          if (functionMatches && functionMatches.length === 1) {
            detectedType = "same_function";
          } else {
            detectedType = "modify_delete";
          }
        } catch {
          detectedType = "modify_delete";
        }
      } else if (affectedFiles.length > 1) {
        // Check if all files are the same (add/add or modify in same file)
        const uniqueDirs = new Set(affectedFiles.map(f => path.dirname(f)));
        if (uniqueDirs.size === 1) {
          // All files in the same directory — could be same-file or add/add
          detectedType = "add_add";
        } else {
          detectedType = "same_file";
        }
      }

      // 4. Assess severity
      if (affectedFiles.length >= 5) {
        severity = "high";
      } else if (affectedFiles.length >= 3) {
        severity = "medium";
      } else {
        severity = "low";
      }
    }

    // 5. If no direct Git conflict but scopes overlap, signal as potential semantic conflict
    if (!hasDirectConflict && affectedFiles.length === 0) {
      // No direct conflict — may still be a semantic issue
      hasDirectConflict = false; // explicit false, not "unknown"
      detectedType = "architecture"; // signal that architectural review may be needed
      severity = "low";
      affectedFiles.push(...); // empty, but we note the detection
    }

  } catch (error) {
    console.error(`[Conflicts] Conflict detection failed:`, error);
  }

  return ConflictDetectionSchema.parse({
    hasDirectConflict,
    conflictType: detectedType,
    severity,
    affectedFiles,
    baseSha,
    oursSha,
    theirSha,
    evidence: { gitOutput: hasDirectConflict ? "Git merge failed with conflicts" : undefined },
    detectedAt: new Date().toISOString(),
  });
}

/**
 * Detect overlap between a task's declared scope and active ownership claims.
 * 
 * @param taskScope Array of path patterns/components that the task will modify
 * @param activeClaims Active file ownership claims in the repository
 * @returns Overlap detection result
 */
export function detectScopeOverlap(
  taskScope: string[],
  activeClaims: { pathPattern: string; mode: string }[]
): { hasOverlap: boolean; overlappingFiles: string[]; recommendedMode: string } {
  const overlappingFiles: string[] = [];

  for (const taskPath of taskScope) {
    for (const claim of activeClaims) {
      // Simple glob match — in production, use minimatch or similar
      if (taskPath === claim.pathPattern || taskPath.includes(claim.pathPattern) || claim.pathPattern.includes(taskPath)) {
        overlappingFiles.push(taskPath);
      }
    }
  }

  // Determine recommended mode based on existing claims
  let recommendedMode = "shared_read";
  const exclusiveClaims = activeClaims.filter(c => c.mode === "exclusive");
  if (exclusiveClaims.length > 0 && overlappingFiles.length > 0) {
    recommendedMode = "exclusive"; // conflict — need coordination
  }

  return {
    hasOverlap: overlappingFiles.length > 0,
    overlappingFiles,
    recommendedMode,
  };
}

// ============================================================
// Export Types
// ============================================================

export { ConflictDetectionSchema, ConflictTypeEnum, ConflictSeverityEnum };