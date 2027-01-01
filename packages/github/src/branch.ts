/**
 * Platform branch naming and validation.
 */

import { isValidBranchName, normalizeRepoPath } from "@maecp/policy";

export { isValidBranchName };

export interface PlatformBranchInput {
  prefix?: string;
  taskId: string;
  attemptId?: string;
  maxLength?: number;
}

const SAFE_SEGMENT = /[^a-zA-Z0-9._-]+/g;

function sanitizeSegment(value: string, fallback: string): string {
  const cleaned = value.trim().replace(SAFE_SEGMENT, "-").replace(/^-+|-+$/g, "").slice(0, 64);
  return cleaned.length > 0 ? cleaned : fallback;
}

/**
 * Build a deterministic platform-owned branch name.
 * Output is validated by the same branch-name rules used by the policy engine.
 */
export function platformBranchName(input: PlatformBranchInput): string {
  const prefix = sanitizeSegment(input.prefix ?? "maecp", "maecp");
  const task = sanitizeSegment(input.taskId, "task");
  const maxLength = input.maxLength ?? 120;
  const parts = [prefix, task];
  if (input.attemptId) {
    parts.push(sanitizeSegment(input.attemptId, "attempt"));
  }
  let name = parts.join("/").slice(0, maxLength).replace(/\/+$/g, "");
  if (!isValidBranchName(name)) {
    // Fall back to a conservative ASCII-only form.
    name = `${prefix}/task-${Buffer.from(input.taskId).toString("hex").slice(0, 12)}`;
  }
  if (!isValidBranchName(name)) {
    throw new Error("Could not construct a valid platform branch name");
  }
  return name;
}

/** Re-exported path normalizer for consumers that need to validate repo paths before Git operations. */
export { normalizeRepoPath };
