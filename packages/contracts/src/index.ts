/**
 * MAECP Contracts — Shared Zod schemas and types for adapter communication
 * Phase 2 — Engineering Intelligence
 * 
 * These schemas are the single source of truth for adapter <-> API communication.
 * No provider-specific code lives here. Import only from `packages/contracts`
 * and `packages/agents-core`.
 */

import { z } from "zod";

// ============================================================
// Provider Capability Schema
// ============================================================

/** Support levels for provider capabilities */
export const SupportEnum = z.enum(["native", "partial", "unsupported", "unknown"]);
export type Support = z.infer<typeof SupportEnum>;

/** Agent capabilities contract */
export const AgentCapabilitiesSchema = z.object({
  providerKey: z.string(),
  adapterVersion: z.string(),
  executeTask: Support,
  cancelTask: Support,
  pauseTask: Support.optional(),
  resumeTask: Support.optional(),
  streamingEvents: Support,
  usageReporting: z.enum(["exact", "estimated", "none", "unknown"]),
  costReporting: z.enum(["provider_reported", "configured_rate", "none", "unknown"]),
  models: z.array(z.string()).optional(),
  constraints: z.record(z.unknown()).optional(),
});

export type AgentCapabilities = z.infer<typeof AgentCapabilitiesSchema>;

// ============================================================
// Task Execution Input Schema
// ============================================================

/** Environment policy — allowlisted variables only */
export const EnvironmentPolicySchema = z.object({
  allowed: z.array(z.string()).default([]),
  denied: z.array(z.string()).default([]),
});

export type EnvironmentPolicy = z.infer<typeof EnvironmentPolicySchema>;

/** Task execution input — rendered by platform, untrusted context clearly separated */
export const TaskExecutionInputSchema = z.object({
  attemptId: z.string(),
  taskBrief: z.string(), // platform-rendered; untrusted context clearly separated
  acceptanceCriteria: z.array(z.string()),
  worktreePath: z.string(), // the only writable project directory
  baseSha: z.string(),
  branchName: z.string(),
  deadlineAt: z.string(),
  maxTurns: z.number().int().optional(),
  model: z.string().optional(),
  environment: EnvironmentPolicySchema,
  eventSink: z.function().args(z.any()).returns(z.promise()), // (event: AdapterEvent) => Promise<void>
});

export type TaskExecutionInput = z.infer<typeof TaskExecutionInputSchema>;

// ============================================================
// Task Execution Handle Schema
// ============================================================

export const TaskExecutionHandleSchema = z.object({
  providerKey: z.string(),
  externalSessionRef: z.string(), // serializable/recoverable; opaque to core
  adapterVersion: z.string(),
});

export type TaskExecutionHandle = z.infer<typeof TaskExecutionHandleSchema>;

// ============================================================
// Execution Status Schema
// ============================================================

export const ExecutionStatusSchema = z.object({
  status: z.enum(["queued", "preparing", "running", "validating", "publishing", "completed", "failed", "cancelled", "timed_out", "interrupted"]),
  headSha: z.string().optional(),
  errorCode: z.string().optional(),
  errorMessage: z.string().optional(),
  durationMs: z.number().optional(),
});

export type ExecutionStatus = z.infer<typeof ExecutionStatusSchema>;

// ============================================================
// Cancel Result Schema
// ============================================================

export const CancelResultSchema = z.object({
  success: z.boolean(),
  reason: z.string().optional(),
  capability: z.enum(["native", "partial", "unsupported", "unknown"]).optional(),
});

export type CancelResult = z.infer<typeof CancelResultSchema>;

// ============================================================
// Usage Sample Schema
// ============================================================

export const UsageSampleSchema = z.object({
  inputTokens: z.number().optional(),
  outputTokens: z.number().optional(),
  cachedTokens: z.number().optional(),
  costAmount: z.number().optional(), // null means unknown
  costSource: z.enum(["provider_reported", "configured_rate", "unknown"]).default("unknown"),
});

export type UsageSample = z.infer<typeof UsageSampleSchema>;

// ============================================================
// Adapter Event Schema (normalized)
// ============================================================

export const AdapterEventSchema = z.object({
  type: z.enum(["status_change", "log_chunk", "usage_sample", "progress", "artifact_ref", "error"]),
  sessionId: z.string(),
  seq: z.number(), // monotonic per session
  timestamp: z.string().datetime(),
  data: z.any(), // schema-validated, redacted
});

export type AdapterEvent = z.infer<typeof AdapterEventSchema>;

// ============================================================
// Connection Info Schema
// ============================================================

export const ConnectionInfoSchema = z.object({
  connected: z.boolean(),
  sessionId: z.string(),
  capabilities: AgentCapabilitiesSchema,
  warnedAbout: z.array(z.string()).default([]),
});

export type ConnectionInfo = z.infer<typeof ConnectionInfoSchema>;

// ============================================================
// Health Check Result Schema
// ============================================================

export const HealthCheckResultSchema = z.object({
  healthy: z.boolean(),
  details: z.string().optional(),
});

export type HealthCheckResult = z.infer<typeof HealthCheckResultSchema>;

// ============================================================
// Export All Types
// ============================================================

export { 
  SupportEnum,
  AgentCapabilitiesSchema,
  AgentCapabilities,
  EnvironmentPolicySchema,
  EnvironmentPolicy,
  TaskExecutionInputSchema,
  TaskExecutionInput,
  TaskExecutionHandleSchema,
  TaskExecutionHandle,
  ExecutionStatusSchema,
  ExecutionStatus,
  CancelResultSchema,
  CancelResult,
  UsageSampleSchema,
  UsageSample,
  AdapterEventSchema,
  AdapterEvent,
  ConnectionInfoSchema,
  ConnectionInfo,
  HealthCheckResultSchema,
  HealthCheckResult,
};