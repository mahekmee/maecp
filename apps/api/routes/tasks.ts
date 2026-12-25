/**
 * MAECP API — Task management endpoints
 * CRUD for tasks, scope, dependencies, assignments, and attempts.
 * 
 * All endpoints require authentication and authorization middleware.
 */

import { Request, Response } from "express";
import { z } from "zod";

// ============================================================
// Schemas
// ============================================================

const createTaskSchema = z.object({
  title: z.string().min(1),
  description: z.string().optional(),
  acceptance_criteria: z.array(z.string()).optional().default([]),
  source_type: z.enum(["github_issue", "manual", "import"]).optional(),
  source_ref: z.string().optional(),
  priority: z.number().int().optional(),
  risk: z.enum(["low", "medium", "high"]).optional(),
  declared_scope: z.array(z.string()).optional(),
});

const updateTaskSchema = z.object({
  title: z.string().min(1).optional(),
  description: z.string().optional(),
  acceptance_criteria: z.array(z.string()).optional(),
  priority: z.number().int().optional(),
  risk: z.enum(["low", "medium", "high"]).optional(),
  declared_scope: z.array(z.string()).optional(),
  status: z.enum(["draft", "ready", "in_progress", "in_review", "done", "blocked", "cancelled", "failed"]).optional(),
});

const assignTaskSchema = z.object({
  agent_instance_id: z.string().uuid(),
});

const createAttemptSchema = z.object({
  agent_instance_id: z.string().uuid(),
  base_sha: z.string().uuid(),
  branch_name: z.string().min(1),
  max_turns: z.number().int().optional(),
  model: z.string().optional(),
});

const updateAttemptSchema = z.object({
  status: z.enum([
    "queued",
    "preparing",
    "running",
    "validating",
    "publishing",
    "completed",
    "failed",
    "cancelled",
    "timed_out",
    "interrupted",
  ]).optional(),
});

// ============================================================
// Task CRUD
// ============================================================

/**
 * GET /api/v1/tasks — list tasks with filters
 * Query params: status, priority, risk, orgId, repositoryId
 */
export async function handleListTasks(_req: Request, res: Response): Promise<Response> {
  // TODO: Implement with proper DB query and org scoping
  // For now, return empty structured response
  return res.status(200).json({
    data: [],
    page: { nextCursor: null },
  });
}

/**
 * POST /api/v1/tasks — create a new task
 */
export async function handleCreateTask(req: Request, res: Response): Promise<Response> {
  try {
    const result = createTaskSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        error: {
          code: "validation_failed",
          message: "Invalid task data",
          details: result.error.errors,
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    const taskData = result.data;

    // TODO: Persist to database with org scoping
    // TODO: Return created task with ID and status

    return res.status(201).json({
      data: {
        id: `task-${Date.now()}`,
        ...taskData,
        status: "draft",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        version: 1,
      },
      message: "Task created successfully",
    });
  } catch (error) {
    console.error("[API] Error creating task:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to create task",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * GET /api/v1/tasks/:id — get a specific task
 */
export async function handleGetTask(_req: Request, res: Response): Promise<Response> {
  // TODO: Implement with DB lookup and org scoping
  return res.status(200).json({
    data: {
      id: "task-sample",
      title: "Sample task",
      status: "draft",
    },
  });
}

/**
 * PATCH /api/v1/tasks/:id — update a task
 */
export async function handleUpdateTask(_req: Request, res: Response): Promise<Response> {
  // TODO: Implement with DB update and version check (optimistic concurrency)
  return res.status(200).json({
    data: {
      id: "task-sample",
      title: "Sample task",
      status: "draft",
      version: 1,
    },
  });
}

// ============================================================
// Task Assignment
// ============================================================

/**
 * POST /api/v1/tasks/:id/assign — assign task to an agent instance
 */
export async function handleAssignTask(_req: Request, res: Response): Promise<Response> {
  // TODO: Implement with policy check, autonomy level evaluation, and approval if needed
  return res.status(202).json({
    data: {
      task_id: "task-sample",
      agent_instance_id: "agent-sample",
      status: "assigned",
      message: "Task assignment pending policy evaluation",
    },
  });
}

// ============================================================
// Attempt Management
// ============================================================

/**
 * POST /api/v1/tasks/:id/run — start an agent attempt
 */
export async function handleRunAttempt(_req: Request, res: Response): Promise<Response> {
  // TODO: Implement with:
  // - Policy check (autonomy level, approval requirements)
  // - Lease check in job queue
  // - Worktree creation via Git package
  // - Agent subprocess start via runner
  // - Heartbeat/observability setup
  return res.status(202).json({
    data: {
      task_id: "task-sample",
      attempt_id: `attempt-${Date.now()}`,
      status: "queued",
      message: "Attempt queued; waiting for worker to acquire lease",
    },
  });
}

/**
 * POST /api/v1/tasks/:id/cancel — cancel an agent attempt
 */
export async function handleCancelAttempt(_req: Request, res: Response): Promise<Response> {
  // TODO: Implement with:
  - Policy check
  - Adapter cancellation request (if supported)
  - Truthful state reporting (cancel_requested vs cancelled)
  - Audit event recording
  return res.status(202).json({
    data: {
      task_id: "task-sample",
      attempt_id: "attempt-sample",
      status: "cancel_requested",
      message: "Cancellation requested; agent will be notified if supported",
    },
  });
}

// Export types for use by the API handler composition
export type {
  createTaskSchema,
  updateTaskSchema,
  assignTaskSchema,
  createAttemptSchema,
  updateAttemptSchema,
};