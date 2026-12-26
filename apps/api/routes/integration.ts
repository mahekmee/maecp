/**
 * MAECP API — Cross-Agent Integration Testing endpoints
 * Validates combined output of multiple coding agents.
 * Data persisted to PostgreSQL via Drizzle ORM.
 */

import { Request, Response } from "express";
import { z } from "zod";
import { db } from "../../packages/db/src/index";
import { 
  integrationRuns, integrationRunItems, integrationChecks,
  pullRequests, tasks, agentAttempts, repositories
} from "../../packages/db/src/index";
import { startIntegrationRun, cancelIntegrationRun, checkIntegrationConflicts, getIntegrationDiff } from "../../packages/integration/src/run";
import { checkApiCompatibility, checkDependencyCompatibility, checkSchemaCompatibility } from "../../packages/integration/src/run";

// ============================================================
// Schemas
// ============================================================

const startIntegrationRunSchema = z.object({
  baseSha: z.string(),
  includedHeads: z.array(z.string()),
  inclusionOrder: z.array(z.number()).optional(),
});

const cancelIntegrationRunSchema = z.object({
  runId: z.string(),
});

const checkIntegrationConflictsSchema = z.object({
  runId: z.string(),
});

/**
 * POST /api/v1/integration-runs/start — start a new integration run
 */
export async function handleStartIntegrationRun(req: Request, res: Response): Promise<Response> {
  try {
    const result = startIntegrationRunSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        error: {
          code: "validation_failed",
          message: "Invalid integration run data",
          details: result.error.errors,
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    const { baseSha, includedHeads, inclusionOrder } = result.data;
    const orgId = req.orgId;

    // Check base SHA has a repository
    const repo = await db.select().from(repositories).where(repositories.orgId.eq(orgId)).limit(1);

    // Create integration run in database
    const [run] = await db.insert(integrationRuns).values({
      repositoryId: repo?.[0]?.id,
      baseSha,
      combinationHash: `${baseSha}:${inclusionOrder?.join(":") || "0"}`,
      status: "queued",
      requestedBy: req.userId,
      correlationId: req.correlationId,
    }).returning();

    // Create integration run items for each included head
    for (let i = 0; i < includedHeads.length; i++) {
      const position = inclusionOrder?.[i] || i;
      await db.insert(integrationRunItems).values({
        runId: run.id,
        position,
        headSha: includedHeads[i],
        status: "pending",
      });
    }

    // Try to create integration worktree
    try {
      const worktreeResult = startIntegrationRun(
        repo?.[0]?.defaultBranch || "",
        baseSha,
        includedHeads
      );
      // Note: This uses the package function which creates a worktree
      // In production, we'd coordinate the path properly
    } catch (e) {
      console.error("[Integration] Failed to create worktree:", e);
      // Don't fail the API call - the worktree can be created later
    }

    return res.status(201).json({
      data: {
        id: run.id,
        baseSha: run.baseSha,
        combinationHash: run.combinationHash,
        status: run.status,
      },
      message: "Integration run started successfully",
    });
  } catch (error) {
    console.error("[API] Error starting integration run:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to start integration run",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * GET /api/v1/integration-runs/:id — get integration run status
 */
export async function handleGetIntegrationRun(req: Request, res: Response): Promise<Response> {
  try {
    const { id } = req.params;

    const run = await db.select().from(integrationRuns).where(integrationRuns.id.eq(id)).limit(1);

    if (run.length === 0) {
      return res.status(404).json({
        error: {
          code: "not_found",
          message: "Integration run not found",
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    // Also get the items for this run
    const items = await db.select().from(integrationRunItems).where(integrationRunItems.runId.eq(id));

    const checkStatus = async (sha: string): Promise<boolean> => {
      try {
        return checkIntegrationConflicts(repo?.[0]?.defaultBranch || "", id);
      } catch {
        return false;
      }
    };

    return res.status(200).json({
      data: {
        id: run[0].id,
        baseSha: run[0].baseSha,
        combinationHash: run[0].combinationHash,
        status: run[0].status,
        workspaceRef: run[0].workspaceRef,
        summary: run[0].summary,
        correlationId: run[0].correlationId,
        startAt: run[0].startAt ? new Date(run[0].startAt).toISOString() : null,
        completionAt: run[0].completionAt ? new Date(run[0].completionAt).toISOString() : null,
        items: items.map(item => ({
          position: item.position,
          headSha: item.headSha,
          status: item.status,
          ...(item.mergeSha && { mergeSha: item.mergeSha }),
          ...(item.failureSummary && { failureSummary: item.failureSummary }),
        })),
      },
      message: "Integration run status retrieved",
    });
  } catch (error) {
    console.error("[API] Error getting integration run:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to get integration run",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * POST /api/v1/integration-runs/:id/cancel — cancel an integration run
 */
export async function handleCancelIntegrationRun(req: Request, res: Response): Promise<Response> {
  try {
    const result = cancelIntegrationRunSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        error: {
          code: "validation_failed",
          message: "Invalid cancellation data",
          details: result.error.errors,
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    const { runId } = result.data;

    // Update status in database
    await db.update(integrationRuns)
      .set({ status: "cancelled", completionAt: new Date() })
      .where(integrationRuns.id.eq(runId));

    // Clean up worktree
    try {
      cancelIntegrationRun(runId, "");
    } catch (e) {
      console.error("[Integration] Failed to clean up worktree:", e);
    }

    return res.status(202).json({
      data: {
        id: runId,
        status: "cancelled",
      },
      message: "Integration run cancelled successfully",
    });
  } catch (error) {
    console.error("[API] Error cancelling integration run:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to cancel integration run",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * GET /api/v1/integration-runs — list integration runs
 */
export async function handleListIntegrationRuns(req: Request, res: Response): Promise<Response> {
  try {
    const { orgId } = req.query;

    let query = db.select().from(integrationRuns);

    if (orgId) {
      query = db.select().from(integrationRuns).where(
        db.exists(
          db.select().from(repositories).where(
            db.and(
              repositories.id.eq(integrationRuns.repositoryId),
              repositories.orgId.eq(orgId as string)
            )
          )
        )
      );
    }

    const runs = await query.orderBy(integrationRuns.startAt.desc);

    return res.status(200).json({
      data: runs,
    });
  } catch (error) {
    console.error("[API] Error listing integration runs:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to list integration runs",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * POST /api/v1/integration-runs/:id/check-conflicts — check for conflicts in integration run
 */
export async function handleCheckIntegrationConflicts(req: Request, res: Response): Promise<Response> {
  try {
    const { id } = req.params;
    const result = checkIntegrationConflictsSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        error: {
          code: "validation_failed",
          message: "Invalid conflict check data",
          details: result.error.errors,
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    // Get the run first
    const run = await db.select().from(integrationRuns).where(integrationRuns.id.eq(id)).limit(1);
    if (run.length === 0) {
      return res.status(404).json({
        error: {
          code: "not_found",
          message: "Integration run not found",
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    // Check for conflicts
    const hasConflicts = checkIntegrationConflicts("", id); // repo path placeholder

    // Get items status
    const items = await db.select().from(integrationRunItems).where(integrationRunItems.runId.eq(id));

    // Check compatibility
    const apiCompat = checkApiCompatibility("", id);
    const depCompat = checkDependencyCompatibility("", id);
    const schemaCompat = checkSchemaCompatibility("", id);

    return res.status(200).json({
      data: {
        runId: id,
        hasConflicts,
        apiCompatible: apiCompat.overallCompatible,
        conflictingAssumptions: apiCompat.conflictingAssumptions,
        dependencyCompatible: depCompat.dependencyCompatible,
        conflictingAssumptions: depCompat.conflictingAssumptions,
        schemaCompatible: schemaCompat.schemaCompatible,
        conflictingAssumptions: schemaCompat.conflictingAssumptions,
        items: items.map(item => ({
          position: item.position,
          headSha: item.headSha,
          status: item.status,
        })),
      },
      message: "Integration conflict check completed",
    });
  } catch (error) {
    console.error("[API] Error checking integration conflicts:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to check integration conflicts",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * GET /api/v1/integration-runs/:id/diff — get integration diff
 */
export async function handleGetIntegrationDiff(req: Request, res: Response): Promise<Response> {
  try {
    const { id } = req.params;

    // Get the run first
    const run = await db.select().from(integrationRuns).where(integrationRuns.id.eq(id)).limit(1);
    if (run.length === 0) {
      return res.status(404).json({
        error: {
          code: "not_found",
          message: "Integration run not found",
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    const diff = getIntegrationDiff("", id); // repo path placeholder

    return res.status(200).json({
      data: {
        runId: id,
        baseSha: run[0].baseSha,
        diff: diff || "",
      },
      message: "Integration diff retrieved",
    });
  } catch (error) {
    console.error("[API] Error getting integration diff:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to get integration diff",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}