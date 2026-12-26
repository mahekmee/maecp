/**
 * MAECP API — Cost and Usage Intelligence endpoints
 * Agent Cost and Performance Intelligence system.
 * Data persisted to PostgreSQL via Drizzle ORM.
 */

import { Request, Response } from "express";
import { z } from "zod";
import { db } from "../../packages/db/src/index";
import { 
  usageRecords, agentInstances, organizations,
  budgets, budgetViolations
} from "../../packages/db/src/index";
import { 
  CostSourceEnum, UsageRecordSchema,
  AgentCostSummarySchema, TaskCostSummarySchema,
  AgentComparisonSchema, BudgetLimitSchema, BudgetViolationSchema,
  createUsageRecord, calculateAverageCostPerTask, calculateSuccessRate,
  generateAgentComparison, calculateAverageDuration,
  checkBudgetExpenditure, getBudgetWarningThreshold
 } from "../../packages/cost/src/index";

// ============================================================
// Schemas
// ============================================================

const createUsageRecordSchema = z.object({
  orgId: z.string(),
  provider: z.string(),
  model: z.string(),
  taskId: z.string().optional(),
  attemptId: z.string().optional(),
  taskType: z.string().optional(),
  durationMs: z.number().optional(),
  inputTokens: z.number().optional(),
  outputTokens: z.number().optional(),
  cachedTokens: z.number().optional(),
  costAmount: z.number().optional(),
  costSource: z.enum(["provider_reported", "configured_rate", "unknown"]).optional(),
  evidenceRef: z.string().optional(),
});

const generateComparisonSchema = z.object({
  agentId: z.string(),
  records: z.array(z.any()).optional(),
});

const checkBudgetSchema = z.object({
  budgetId: z.string(),
  costAmount: z.number(),
});

/**
 * GET /api/v1/usage/summary — usage/cost summary with explicit unknown reporting
 */
export async function handleGetUsageSummary(req: Request, res: Response): Promise<Response> {
  try {
    const { orgId, provider, model, taskType } = req.query;

    let query = db.select().from(usageRecords);

    if (orgId) {
      query = whereEq(query, usageRecords.orgId, orgId as string);
    }
    if (provider) {
      query = whereEq(query, usageRecords.provider, provider as string);
    }
    if (model) {
      query = whereEq(query, usageRecords.model, model as string);
    }
    if (taskType) {
      query = whereEq(query, usageRecords.taskType, taskType as string);
    }

    const records = await query.orderBy(usageRecords.recordedAt.desc);

    // Calculate summaries
    const totalRecords = records.length;
    const costRecords = records.filter(r => r.costAmount !== null);
    const totalCost = costRecords.reduce((sum, r) => sum + (r.costAmount ?? 0), 0);
    const avgCost = costRecords.length > 0 ? totalCost / costRecords.length : 0;
    const successRate = calculateSuccessRate(records);
    const avgDuration = calculateAverageDuration(records);

    return res.status(200).json({
      data: {
        totalRecords,
        totalCost: totalCost || null,
        averageCostPerTask: typeof avgCost === "number" ? Number(avgCost.toFixed(6)) : null,
        successRate: successRate,
        averageDurationMs: avgDuration,
        costSourceBreakdown: {
          provider_reported: records.filter(r => r.costSource === "provider_reported").length,
          configured_rate: records.filter(r => r.costSource === "configured_rate").length,
          unknown: records.filter(r => r.costSource === "unknown").length,
        },
      },
      message: "Usage summary retrieved",
    });
  } catch (error) {
    console.error("[API] Error getting usage summary:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to get usage summary",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * GET /api/v1/usage/agent/:id — per-agent breakdown
 */
export async function handleGetAgentUsage(req: Request, res: Response): Promise<Response> {
  try {
    const { id: agentInstanceId } = req.params;

    // Check agent instance exists
    const agent = await db.select().from(agentInstances).where(agentInstances.id.eq(agentInstanceId)).limit(1);
    if (agent.length === 0) {
      return res.status(404).json({
        error: {
          code: "not_found",
          message: "Agent instance not found",
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    // Get usage records for this agent
    const records = await db.select().from(usageRecords).where(
      db.and(
        usageRecords.orgId.eq(req.orgId),
        usageRecords.taskId !== null
      )
    ).orderBy(usageRecords.recordedAt.desc);

    // Filter to records associated with this agent's tasks
    // In a full implementation, we'd track which agent ran which task
    // For now, return all records for the org with this agent's model info

    const summary = calculateAverageCostPerTask(records);
    const successRate = calculateSuccessRate(records);
    const avgDuration = calculateAverageDuration(records);

    return res.status(200).json({
      data: {
        agentInstanceId,
        provider: agent[0]?.provider,
        model: agent[0]?.model,
        totalTasks: records.length,
        completedTasks: records.filter(r => r.costAmount !== null).length,
        failedTasks: records.filter(r => r.costAmount === null && r.status !== "completed").length,
        totalDurationMs: records.reduce((sum, r) => sum + (r.durationMs ?? 0), 0),
        averageCostPerTask: summary,
        successRate,
        averageDurationMs: avgDuration,
        costSourceBreakdown: {
          provider_reported: records.filter(r => r.costSource === "provider_reported").length,
          configured_rate: records.filter(r => r.costSource === "configured_rate").length,
          unknown: records.filter(r => r.costSource === "unknown").length,
        },
      },
      message: "Agent usage breakdown retrieved",
    });
  } catch (error) {
    console.error("[API] Error getting agent usage:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to get agent usage",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * GET /api/v1/usage/task/:id — per-task breakdown
 */
export async function handleGetTaskUsage(req: Request, res: Response): Promise<Response> {
  try {
    const { id: taskId } = req.params;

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

    // Get usage records for this task
    const records = await db.select().from(usageRecords).where(
      db.and(
        usageRecords.taskId.eq(taskId),
        usageRecords.orgId.eq(req.orgId)
      )
    ).orderBy(usageRecords.recordedAt.desc);

    const summary = calculateAverageCostPerTask(records);
    const successRate = calculateSuccessRate(records);
    const avgDuration = calculateAverageDuration(records);

    return res.status(200).json({
      data: {
        taskId,
        taskTitle: task[0]?.title,
        totalRecords: records.length,
        totalCost: records.reduce((sum, r) => sum + (r.costAmount ?? 0), 0) || null,
        averageCostPerTask: summary,
        successRate,
        averageDurationMs: avgDuration,
        records: records.map(r => ({
          id: r.id,
          provider: r.provider,
          model: r.model,
          durationMs: r.durationMs,
          inputTokens: r.inputTokens,
          outputTokens: r.outputTokens,
          costAmount: r.costAmount,
          costSource: r.costSource,
          recordedAt: new Date(r.recordedAt).toISOString(),
        })),
      },
      message: "Task usage breakdown retrieved",
    });
  } catch (error) {
    console.error("[API] Error getting task usage:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to get task usage",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * POST /api/v1/budgets — create a spending limit/policy
 */
export async function handleCreateBudget(req: Request, res: Response): Promise<Response> {
  try {
    const result = createBudgetSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        error: {
          code: "validation_failed",
          message: "Invalid budget data",
          details: result.error.errors,
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    const budgetData = result.data;
    const orgId = req.orgId;

    // Check organization exists if provided
    if (budgetData.orgId) {
      const org = await db.select().from(organizations).where(organizations.id.eq(budgetData.orgId)).limit(1);
      if (org.length === 0) {
        return res.status(404).json({
          error: {
            code: "not_found",
            message: "Organization not found",
            correlationId: req.headers["correlation-id"] as string,
          },
        });
      }
    }

    const [budget] = await db.insert(budgets).values({
      id: `${budgetData.id}-${Date.now()}`,
      orgId: budgetData.orgId,
      repositoryId: budgetData.repositoryId,
      agentInstanceId: budgetData.agentInstanceId,
      taskType: budgetData.taskType,
      maximumCost: budgetData.maximumCost,
      currency: budgetData.currency || "USD",
      warningThresholdPercent: budgetData.warningThresholdPercent ?? 80,
      alertEnabled: budgetData.alertEnabled !== undefined ? budgetData.alertEnabled : true,
      createdBy: req.userId,
    }).returning();

    return res.status(201).json({
      data: {
        id: budget[0].id,
        orgId: budget[0].orgId,
        repositoryId: budget[0].repositoryId,
        agentInstanceId: budget[0].agentInstanceId,
        taskType: budget[0].taskType,
        maximumCost: budget[0].maximumCost,
        currency: budget[0].currency,
        warningThresholdPercent: budget[0].warningThresholdPercent,
        alertEnabled: budget[0].alertEnabled,
      },
      message: "Budget created successfully",
    });
  } catch (error) {
    console.error("[API] Error creating budget:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to create budget",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * POST /api/v1/budgets/:id/alert — trigger a budget alert check
 */
export async function handleCheckBudgetAlert(req: Request, res: Response): Promise<Response> {
  try {
    const { id: budgetId } = req.params;
    const result = checkBudgetSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        error: {
          code: "validation_failed",
          message: "Invalid budget check data",
          details: result.error.errors,
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    const { costAmount } = result.data;

    // Get existing records for this budget scope
    const existingRecords = await db.select().from(usageRecords).where(
      db.and(
        usageRecords.orgId.eq(req.orgId),
        usageRecords.costAmount !== null
      )
    );

    const budgetCheck = checkBudgetExpenditure(budgetId, costAmount, existingRecords);

    if (budgetCheck.violation) {
      // Create a violation record
      await db.insert(budgetViolations).values({
        id: `${budgetId}-violation-${Date.now()}`,
        budgetId,
        orgId: req.orgId,
        exceededAmount: budgetCheck.violation.exceededAmount,
        exceededPercentage: budgetCheck.violation.exceededPercentage,
        triggeredAt: new Date(),
        status: "active",
      });

      return res.status(200).json({
        data: {
          exceeded: true,
          currentTotal: budgetCheck.currentTotal,
          percentageOfMax: budgetCheck.percentageOfMax,
          violation: budgetCheck.violation,
        },
        message: "Budget alert triggered - limit exceeded",
      });
    }

    return res.status(200).json({
      data: {
        exceeded: false,
        currentTotal: budgetCheck.currentTotal,
        percentageOfMax: budgetCheck.percentageOfMax,
      },
      message: "Budget within limits",
    });
  } catch (error) {
    console.error("[API] Error checking budget alert:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to check budget alert",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

// Helper: whereEq for drizzle-like queries
function whereEq<T>(query: any, column: any, value: any) {
  // Simple equality wrapper - in production use drizzle's where
  return query.where(column.eq(value));
}

// Export types for use by the API handler composition
export type {
  createUsageRecordSchema,
  generateComparisonSchema,
  checkBudgetSchema,
};