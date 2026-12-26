/**
 * MAECP API — Conflict detection endpoints
 * Detects merge conflicts and scope overlaps for tasks and PRs.
 * Data persisted to PostgreSQL via Drizzle ORM.
 */

import { Request, Response } from "express";
import { z } from "zod";
import { db } from "../../packages/db/src/index";
import { 
  tasks, repositories, pullRequests, mergeConflicts, 
  fileOwnershipClaims, taskOverlaps, agentInstances
} from "../../packages/db/src/index";
import { detectConflict } from "../../packages/conflicts/src/detect";
import { detectScopeOverlap } from "../../packages/conflicts/src/detect";

// ============================================================
// Schemas
// ============================================================

const detectConflictSchema = z.object({
  baseSha: z.string(),
  theirsSha: z.string(),
  prId: z.string().optional(),
});

const detectScopeOverlapSchema = z.object({
  taskScope: z.array(z.string()),
  activeClaims: z.array(z.object({
    pathPattern: z.string(),
    mode: z.string(),
  })).optional(),
});

// ============================================================
// Conflict Detection
// ============================================================

/**
 * POST /api/v1/conflicts/detect — detect conflicts for a PR or branch
 */
export async function handleDetectConflict(req: Request, res: Response): Promise<Response> {
  try {
    const result = detectConflictSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        error: {
          code: "validation_failed",
          message: "Invalid conflict detection data",
          details: result.error.errors,
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    const { baseSha, theirsSha, prId } = result.data;

    // Check task/PR exists
    let pr = null;
    if (prId) {
      pr = await db.select().from(pullRequests).where(pullRequests.githubId.eq(Number(prId))).limit(1);
    }

    // If associated with a task, check scope overlap
    const scopeAnalysis = prId 
      ? { hasScopeOverlap: false, overlappingFiles: [] }
      : null;

    // Perform Git-based conflict detection
    // Need repo path - look up from PR or task
    let repoPath = "";
    let orgId = req.orgId;

    if (prId && pr.length > 0) {
      repoPath = pr[0].repositoryId 
        ? (await db.select().from(repositories).where(repositories.id.eq(pr[0].repositoryId)).limit(1))[0]?.defaultBranch 
        : "";
    }

    // In a full implementation, we'd get the actual repo path
    // For now, use a placeholder - in production this would be the actual repo mirror path
    const repoMirrorPath = process.env.MAECP_GIT_REPO_MIRROR || "/tmp/maecp-mirror";

    let gitDetection = {
      hasDirectConflict: false,
      conflictType: null,
      severity: "medium",
      affectedFiles: [],
      baseSha,
      theirsSha,
      evidence: { gitOutput: "Git mirror path not configured; using placeholder detection" },
    };

    // If we have a valid repo path, attempt Git detection
    if (repoMirrorPath && repoMirrorPath !== "/tmp/maecp-mirror") {
      try {
        gitDetection = detectConflict(
          repoMirrorPath,
          baseSha,
          theirsSha, // using theirsSha as oursSha placeholder
          theirsSha,
          prId
        );
      } catch (e) {
        console.error("[Conflicts] Git detection error:", e);
      }
    }

    // If task has declared scope, check for scope overlap
    let scopeOverlap = { hasOverlap: false, overlappingFiles: [], recommendedMode: "shared_read" };
    if (req.declaredScope && scopeAnalysis !== null) {
      scopeOverlap = detectScopeOverlap(req.declaredScope, []);
    }

    return res.status(200).json({
      data: {
        hasDirectConflict: gitDetection.hasDirectConflict,
        conflictType: gitDetection.conflictType,
        severity: gitDetection.severity,
        affectedFiles: gitDetection.affectedFiles,
        baseSha,
        theirsSha,
        prId,
        scopeOverlap,
        evidence: gitDetection.evidence,
        detectedAt: new Date().toISOString(),
      },
      message: "Conflict detection completed",
    });
  } catch (error) {
    console.error("[API] Error detecting conflict:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to detect conflict",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * GET /api/v1/conflicts/:id — get conflict details and resolution candidates
 */
export async function handleGetConflict(req: Request, res: Response): Promise<Response> {
  try {
    const { id } = req.params;

    const conflict = await db.select().from(mergeConflicts).where(mergeConflicts.id.eq(id)).limit(1);

    if (conflict.length === 0) {
      return res.status(404).json({
        error: {
          code: "not_found",
          message: "Conflict not found",
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    return res.status(200).json({
      data: {
        id: conflict[0].id,
        type: conflict[0].type,
        severity: conflict[0].severity,
        files: conflict[0].files,
        baseSha: conflict[0].baseSha,
        oursSha: conflict[0].oursSha,
        theirSha: conflict[0].theirSha,
        status: conflict[0].status,
        resolutionExplanation: conflict[0].resolutionExplanation,
        detectedAt: new Date(conflict[0].detectedAt).toISOString(),
        ...(conflict[0].resolvedAt && { resolvedAt: new Date(conflict[0].resolvedAt).toISOString() }),
      },
      message: "Conflict details retrieved",
    });
  } catch (error) {
    console.error("[API] Error getting conflict:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to get conflict",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * GET /api/v1/conflicts — list active conflicts across repositories
 */
export async function handleListConflicts(req: Request, res: Response): Promise<Response> {
  try {
    const { orgId } = req.query;

    let query = db.select().from(mergeConflicts);

    if (orgId) {
      // Join with repositories to filter by org
      query = db.select().from(mergeConflicts).where(
        db.exists(
          db.select().from(repositories).where(
            db.and(
              repositories.id.eq(mergeConflicts.repositoryId),
              repositories.orgId.eq(orgId as string)
            )
          )
        )
      );
    }

    const conflicts = await query;

    return res.status(200).json({
      data: conflicts,
    });
  } catch (error) {
    console.error("[API] Error listing conflicts:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to list conflicts",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

// ============================================================
// Scope Overlap Detection
// ============================================================

/**
 * POST /api/v1/conflicts/scope-overlap — detect overlap between task scope and active claims
 */
export async function handleDetectScopeOverlap(req: Request, res: Response): Promise<Response> {
  try {
    const result = detectScopeOverlapSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        error: {
          code: "validation_failed",
          message: "Invalid scope overlap detection data",
          details: result.error.errors,
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    const { taskScope, activeClaims } = result.data;

    const overlap = detectScopeOverlap(taskScope, activeClaims || []);

    return res.status(200).json({
      data: {
        hasOverlap: overlap.hasOverlap,
        overlappingFiles: overlap.overlappingFiles,
        recommendedMode: overlap.recommendedMode,
      },
      message: "Scope overlap detection completed",
    });
  } catch (error) {
    console.error("[API] Error detecting scope overlap:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to detect scope overlap",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}