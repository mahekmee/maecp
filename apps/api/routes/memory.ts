/**
 * MAECP API — Memory and Repository Context endpoints
 * Developer Memory and Repository Context Engine.
 * Data persisted to PostgreSQL via Drizzle ORM.
 */

import { Request, Response } from "express";
import { z } from "zod";
import { db } from "../../packages/db/src/index";
import { 
  organizations, repositories, tasks, agentInstances,
  memoryEntries, repositoryContexts, taskContexts
} from "../../packages/db/src/index";
import { 
  ensureMemoryDir, saveMemoryEntry, loadMemoryEntry, searchMemoryEntries,
  buildRepositoryContext, createTaskContext, updateTaskContext
 } from "../../packages/memory/src/index";

// ============================================================
// Schemas
// ============================================================

const createMemoryEntrySchema = z.object({
  orgId: z.string(),
  repositoryId: z.string().optional(),
  scope: z.enum(["global", "repository", "task", "attempt"]),
  key: z.string().min(1),
  title: z.string().min(1),
  content: z.string(),
  sourceType: z.enum(["human", "agent", "system", "import"]).optional(),
  sourceRef: z.string().optional(),
});

const updateMemoryEntrySchema = z.object({
  content: z.string().optional(),
  status: z.enum(["active", "archived", "superseded"]).optional(),
  approvedBy: z.string().optional(),
});

/**
 * GET /api/v1/memory/repository — get repository context
 */
export async function handleGetRepositoryContext(req: Request, res: Response): Promise<Response> {
  try {
    const { repositoryId } = req.query;

    if (!repositoryId) {
      return res.status(400).json({
        error: {
          code: "validation_failed",
          message: "repositoryId is required",
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    // Check repository exists
    const repo = await db.select().from(repositories).where(repositories.id.eq(repositoryId)).limit(1);
    if (repo.length === 0) {
      return res.status(404).json({
        error: {
          code: "not_found",
          message: "Repository not found",
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    // Build repository context from actual repository
    // In production, we'd have a proper repo path
    const repoPath = process.env.MAECP_GIT_REPO_MIRROR || "/tmp/maecp-mirror";
    const orgId = req.orgId;

    let context: any;
    try {
      context = buildRepositoryContext(repoPath, orgId, repositoryId);
    } catch (e) {
      console.error("[Memory] Failed to build repository context:", e);
      // Return minimal context
      context = {
        id: `${orgId}-${repositoryId}`,
        orgId,
        repositoryId,
        language: undefined,
        framework: undefined,
        defaultBranch: undefined,
        keyFiles: [],
        conventions: {},
        dependencies: {},
        apiContracts: [],
        testingStrategy: undefined,
        knownTechnicalDebt: [],
        priorDecisions: [],
        activeTasks: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }

    return res.status(200).json({
      data: context,
      message: "Repository context retrieved",
    });
  } catch (error) {
    console.error("[API] Error getting repository context:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to get repository context",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * GET /api/v1/memory/task — get task context
 */
export async function handleGetTaskContext(req: Request, res: Response): Promise<Response> {
  try {
    const { taskId } = req.query;

    if (!taskId) {
      return res.status(400).json({
        error: {
          code: "validation_failed",
          message: "taskId is required",
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    // Check task exists
    const task = await db.select().from(tasks).where(tasks.id.eq(taskId)).limit(1);
    if (task.length === 0) {
      return res.status(404).json({
        error: {
          code: "not_found",
          message: "Task not found",
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    // Look up task context
    const context = await db.select().from(taskContexts).where(taskContexts.taskId.eq(taskId)).limit(1);

    let result;
    if (context.length > 0) {
      result = {
        id: context[0].id,
        taskId: context[0].taskId,
        notes: context[0].notes,
        observations: context[0].observations,
        temporaryFacts: context[0].temporaryFacts,
        agentContext: context[0].agentContext,
        createdAt: new Date(context[0].createdAt).toISOString(),
        updatedAt: new Date(context[0].updatedAt).toISOString(),
      };
    } else {
      // Create new task context
      const newContext = createTaskContext(taskId, task[0].repositoryId || "");
      result = {
        id: newContext,
        taskId,
        notes: [],
        observations: [],
        temporaryFacts: {},
        agentContext: {},
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }

    return res.status(200).json({
      data: result,
      message: "Task context retrieved",
    });
  } catch (error) {
    console.error("[API] Error getting task context:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to get task context",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * POST /api/v1/memory/entries — create a memory entry
 */
export async function handleCreateMemoryEntry(req: Request, res: Response): Promise<Response> {
  try {
    const result = createMemoryEntrySchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        error: {
          code: "validation_failed",
          message: "Invalid memory entry data",
          details: result.error.errors,
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    const entryData = result.data;
    const orgId = req.orgId;

    // Check repository exists if provided
    if (entryData.repositoryId) {
      const repo = await db.select().from(repositories).where(repositories.id.eq(entryData.repositoryId)).limit(1);
      if (repo.length === 0) {
        return res.status(404).json({
          error: {
            code: "not_found",
            message: "Repository not found",
            correlationId: req.headers["correlation-id"] as string,
          },
        });
      }
    }

    // Check task exists if sourceRef refers to a task
    let task = null;
    if (entryData.sourceRef) {
      task = await db.select().from(tasks).where(tasks.id.eq(entryData.sourceRef)).limit(1);
    }

    const [memoryEntry] = await db.insert(memoryEntries).values({
      id: `${entryData.key}-${Date.now()}`,
      orgId,
      repositoryId: entryData.repositoryId,
      scope: entryData.scope,
      key: entryData.key,
      title: entryData.title,
      content: entryData.content,
      sourceType: entryData.sourceType || "system",
      sourceRef: entryData.sourceRef,
      createdBy: req.userId,
      status: "active",
      ...(task && { sourceRef: task[0].id }),
    }).returning();

    return res.status(201).json({
      data: {
        id: memoryEntry[0].id,
        orgId: memoryEntry[0].orgId,
        repositoryId: memoryEntry[0].repositoryId,
        scope: memoryEntry[0].scope,
        key: memoryEntry[0].key,
        title: memoryEntry[0].title,
        status: memoryEntry[0].status,
        createdAt: new Date(memoryEntry[0].createdAt).toISOString(),
      },
      message: "Memory entry created successfully",
    });
  } catch (error) {
    console.error("[API] Error creating memory entry:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to create memory entry",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * GET /api/v1/memory/search — search memory entries
 */
export async function handleSearchMemoryEntries(req: Request, res: Response): Promise<Response> {
  try {
    const { repositoryId, scope, keyPrefix } = req.query;

    let results = searchMemoryEntries(
      repositoryId as string | undefined,
      scope as any,
      keyPrefix as string | undefined
    );

    return res.status(200).json({
      data: results,
    });
  } catch (error) {
    console.error("[API] Error searching memory entries:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to search memory entries",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}