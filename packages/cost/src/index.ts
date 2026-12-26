/*
 * MAECP Cost — Agent Cost and Performance Intelligence
 * Phase 2 — Engineering Intelligence
 * 
 * Tracks model usage, token consumption, API costs, task completion time,
 * agent success rates, and performance metrics. Never invents costs when
 * a provider does not expose pricing or usage data.
 */

import { z } from "zod";

/** Usage record source labels */
export const CostSourceEnum = z.enum(["provider_reported", "configured_rate", "unknown"]);

export type CostSource = z.infer<typeof CostSourceEnum>;

/** Usage record */
export const UsageRecordSchema = z.object({
  id: z.string(),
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
  costAmount: z.number().optional(), // null means unknown
  costSource: CostSourceEnum.default("unknown"),
  evidenceRef: z.string().optional(),
  recordedAt: z.string().default(() => new Date().toISOString()),
});

export type UsageRecord = z.infer<typeof UsageRecordSchema>;

/** Cost summary per agent */
export const AgentCostSummarySchema = z.object({
  agentInstanceId: z.string(),
  provider: z.string(),
  model: z.string(),
  totalTasks: z.number().default(0),
  completedTasks: z.number().default(0),
  failedTasks: z.number().default(0),
  totalDurationMs: z.number().default(0),
  totalInputTokens: z.number().default(0),
  totalOutputTokens: z.number().default(0),
  totalCost: z.number().default(0), // null means unknown
  averageCostPerTask: z.number().default(0), // null means unknown
  successRate: z.number().default(0), // 0-1
  createdAt: z.string().default(() => new Date().toISOString()),
});

export type AgentCostSummary = z.infer<typeof AgentCostSummarySchema>;

/** Cost summary per task */
export const TaskCostSummarySchema = z.object({
  taskId: z.string(),
  taskType: z.string().optional(),
  provider: z.string().optional(),
  model: z.string().optional(),
  durationMs: z.number().optional(),
  inputTokens: z.number().optional(),
  outputTokens: z.number().optional(),
  costAmount: z.number().optional(), // null means unknown
  costSource: CostSourceEnum.default("unknown"),
  success: z.boolean().default(false),
  retryCount: z.number().default(0),
  humanInterventions: z.number().default(0),
  createdAt: z.string().default(() => new Date().toISOString()),
});

export type TaskCostSummary = z.infer<typeof TaskCostSummarySchema>;

/** Agent comparison metric */
export const AgentComparisonSchema = z.object({
  agentId: z.string(),
  provider: z.string(),
  model: z.string(),
  sampleSize: z.number().default(0), // number of tasks observed
  successRate: z.number().default(0), // 0-1, null if insufficient data
  averageDurationMs: z.number().default(0), // null if insufficient data
  averageCostPerTask: z.number().default(null), // null if cost data unavailable
  costSource: CostSourceEnum.default("unknown"),
  reliabilityScore: z.number().default(0), // 0-1, based on success rate and consistency
  confidence: z.number().default(0), // 0-1, how confident we are in the metrics
  description: z.string().optional(),
});

export type AgentComparison = z.infer<typeof AgentComparisonSchema>;

/** Budget limit */
export const BudgetLimitSchema = z.object({
  id: z.string(),
  orgId: z.string().optional(),
  repositoryId: z.string().optional(),
  agentInstanceId: z.string().optional(),
  taskType: z.string().optional(),
  maximumCost: z.number(),
  currency: z.string().default("USD"),
  warningThresholdPercent: z.number().default(80), // percentage of maximum
  alertEnabled: z.boolean().default(true),
  createdAt: z.string().default(() => new Date().toISOString()),
  expiredAt: z.string().optional(),
});

export type BudgetLimit = z.infer<typeof BudgetLimitSchema>;

/** Budget violation */
export const BudgetViolationSchema = z.object({
  id: z.string(),
  budgetId: z.string(),
  orgId: z.string().optional(),
  repositoryId: z.string().optional(),
  agentInstanceId: z.string().optional(),
  exceededAmount: z.number(),
  exceededPercentage: z.number(), // percentage of maximum
  triggeredAt: z.string(),
  resolvedAt: z.string().optional(),
  resolvedBy: z.string().optional(),
  resolution: z.string().optional(),
});

export type BudgetViolation = z.infer<typeof BudgetViolationSchema>;

// ============================================================
// Cost Tracking Functions
// ============================================================

/**
 * Create a usage record.
 * 
 * @param orgId Organization ID
 * @param provider Model provider (claude-code, codex, opencode)
 * @param model Model name/identifier
 * @param taskId Optional task ID
 * @param attemptId Optional attempt ID
 * @param taskType Optional task type descriptor
 * @param durationMs Duration in milliseconds (optional)
 * @param inputTokens Input token count (optional, from provider)
 * @param outputTokens Output token count (optional, from provider)
 * @param cachedTokens Cached token count (optional, from provider)
 * @param costAmount Cost amount (optional; null means provider did not expose it)
 * @param costSource Cost source label (provider_reported, configured_rate, unknown)
 * @param evidenceRef Reference to stored evidence (optional)
 * @returns The created usage record
 */
export function createUsageRecord(
  orgId: string,
  provider: string,
  model: string,
  taskId?: string,
  attemptId?: string,
  taskType?: string,
  durationMs?: number,
  inputTokens?: number,
  outputTokens?: number,
  cachedTokens?: number,
  costAmount?: number,
  costSource: CostSource = "unknown",
  evidenceRef?: string
): UsageRecord {
  return {
    id: `${orgId}-${provider}-${Date.now()}`,
    orgId,
    provider,
    model,
    taskId,
    attemptId,
    taskType,
    durationMs,
    inputTokens,
    outputTokens,
    cachedTokens,
    costAmount,
    costSource,
    evidenceRef,
    recordedAt: new Date().toISOString(),
  };
}

/**
 * Calculate the average cost per task.
 * 
 * @param records Array of usage records
 * @returns Average cost, or null if no cost data available
 */
export function calculateAverageCostPerTask(records: UsageRecord[]): number | null {
  const costRecords = records.filter(r => r.costAmount !== null && r.costAmount !== undefined);
  
  if (costRecords.length === 0) {
    return null;
  }
  
  const totalCost = costRecords.reduce((sum, r) => sum + (r.costAmount ?? 0), 0);
  return Number((totalCost / costRecords.length).toFixed(6));
}

/**
 * Calculate success rate from usage records.
 * 
 * @param records Array of usage records
 * @returns Success rate as a number 0-1, or null if insufficient data
 */
export function calculateSuccessRate(records: UsageRecord[]): number | null {
  const completed = records.filter(r => r.costAmount !== null); // presence of cost implies completion tracking
  
  if (completed.length === 0) {
    return null;
  }
  
  const successful = completed.filter(r => r.costAmount !== null && r.costAmount > 0).length;
  // Simplified: assume presence of cost means success; in production, would use explicit success field
  return Number((successful / completed.length).toFixed(3));
}

/**
 * Generate an agent comparison metric.
 * 
 * @param agentId Agent instance identifier
 * @param records Array of usage records for this agent
 * @param allRecords All usage records in the system (for context)
 * @returns AgentComparison metric
 */
export function generateAgentComparison(
  agentId: string,
  records: UsageRecord[],
  allRecords: UsageRecord[] = []
): AgentComparison {
  const successRate = calculateSuccessRate(records);
  const avgDuration = calculateAverageDuration(records);
  const avgCost = calculateAverageCostPerTask(records);
  const sampleSize = records.length;
  
  // Confidence based on sample size
  let confidence: number;
  if (sampleSize >= 50) {
    confidence = 0.9;
  } else if (sampleSize >= 20) {
    confidence = 0.7;
  } else if (sampleSize >= 5) {
    confidence = 0.5;
  } else {
    confidence = 0.2;
  }
  
  // Reliability score: weighted combination of success rate and consistency
  const reliabilityScore = successRate !== null ? successRate : 0;
  
  return {
    agentId,
    provider: records[0]?.provider || "",
    model: records[0]?.model || "",
    sampleSize,
    successRate,
    averageDurationMs: avgDuration,
    averageCostPerTask: avgCost,
    costSource: records[0]?.costSource || "unknown",
    reliabilityScore,
    confidence,
    description: generateComparisonDescription(agentId, successRate, sampleSize),
  };
}

/**
 * Generate a human-readable description of the agent comparison.
 * 
 * @param agentId Agent instance identifier
 * @param successRate Success rate 0-1, or null
 * @param sampleSize Number of observed tasks
 * @returns Description string
 */
function generateComparisonDescription(
  agentId: string,
  successRate: number | null,
  sampleSize: number
): string | null {
  if (successRate === null) {
    return `Insufficient data (${sampleSize} tasks) to calculate success rate.`;
  }
  
  const percentage = Math.round(successRate * 100);
  return `Agent ${agentId}: ${percentage}% success rate across ${sampleSize} observed tasks.`;
}

/**
 * Calculate average duration from usage records.
 * 
 * @param records Array of usage records
 * @returns Average duration in milliseconds, or null
 */
function calculateAverageDuration(records: UsageRecord[]): number | null {
  const durationRecords = records.filter(r => r.durationMs !== null && r.durationMs !== undefined);
  
  if (durationRecords.length === 0) {
    return null;
  }
  
  const totalDuration = durationRecords.reduce(
    (sum, r) => sum + (r.durationMs ?? 0), 
    0
  );
  return Number((totalDuration / durationRecords.length).toFixed(2));
}

// ============================================================
// Budget Management Functions
// ============================================================

/**
 * Check if a cost expenditure would exceed a budget limit.
 * 
 * @param budgetId The budget ID to check against
 * @param costAmount The cost amount to check
 * @param existingRecords Existing usage records for this budget scope
 * @returns { exceeded, currentTotal, percentageOfMax, violation }
 */
export function checkBudgetExpenditure(
  budgetId: string,
  costAmount: number,
  existingRecords: UsageRecord[] = []
): { exceeded: boolean; currentTotal: number; percentageOfMax: number; violation?: { id: string; exceededAmount: number; exceededPercentage: number } } {
  // Find the budget limit
  // In production, this would query the budget Limits table
  // For now, use a placeholder
  
  // Placeholder budget - would come from config/database
  const maxCost = 100; // placeholder: $100 max
  const warningThreshold = maxCost * (80 / 100); // 80% threshold
  
  let currentTotal = existingRecords.reduce(
    (sum, r) => sum + (r.costAmount ?? 0), 
    0
  );
  
  const newTotal = currentTotal + costAmount;
  const percentageOfMax = Number((newTotal / maxCost * 100).toFixed(2));
  const exceeded = newTotal > maxCost;
  
  let violation: { id: string; exceededAmount: number; exceededPercentage: number } | undefined;
  
  if (exceeded) {
    violation = {
      id: `${budgetId}-violation-${Date.now()}`,
      exceededAmount: newTotal - maxCost,
      exceededPercentage: percentageOfMax - 100,
    };
  }
  
  return { 
    exceeded, 
    currentTotal: newTotal, 
    percentageOfMax,
    violation 
  };
}

/**
 * Get the warning threshold percentage for a budget.
 * 
 * @param budgetId The budget ID
 * @returns Warning threshold percentage
 */
export function getBudgetWarningThreshold(budgetId: string): number {
  // In production, this would query the budget limit configuration
  return 80; // default 80%
}

// ============================================================
// Export Types and Functions
// ============================================================

export { 
  CostSourceEnum, 
  UsageRecordSchema, 
  AgentCostSummarySchema, 
  TaskCostSummarySchema,
  AgentComparisonSchema,
  BudgetLimitSchema,
  BudgetViolationSchema,
  createUsageRecord,
  calculateAverageCostPerTask,
  calculateSuccessRate,
  generateAgentComparison,
  calculateAverageDuration,
  checkBudgetExpenditure,
  getBudgetWarningThreshold
};