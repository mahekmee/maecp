/**
 * MAECP API — Meta endpoint
 * GET /api/v1/meta
 * 
 * Returns product name, version, capabilities, and configuration state.
 * Used by the dashboard for initialization and feature detection.
 */

import { z } from "zod";

// Response schema
const metaSchema = z.object({
  name: z.string().default("maecp"),
  version: z.string().default("0.1.0"),
  capabilities: z.array(z.string()).default([
    "tasks",
    "agents",
    "pull_requests",
    "ci",
    "conflicts",
    "reviews",
    "security",
    "cost",
  ]),
  // Feature flags — false by default; turned on via env or admin UI
  features: z
    .object({
      agentOrchestration: z.boolean().default(false),
      conflictResolution: z.boolean().default(false),
      integrationTesting: z.boolean().default(false),
      ciOptimization: z.boolean().default(false),
      fullReviewSuite: z.boolean().default(false),
      securityScanning: z.boolean().default(false),
      repositoryMemory: z.boolean().default(false),
      agentMarketplace: z.boolean().default(false),
    })
    .optional(),
  // Version-controlled ADR references (for auditability)
  adrVersion: z.string().default("2026-12-25"),
  // Build metadata
  build: z
    .object({
      commit: z.string().optional(),
      builtAt: z.string().datetime().optional(),
    })
    .optional(),
});

type MetaResponse = z.infer<typeof metaSchema>;

/**
 * Handler for GET /api/v1/meta
 * 
 * Reads configuration from env and returns static/dynamic metadata.
 * Never returns secrets or internal implementation details.
 */
export async function handleMeta(correlationId: string): Promise<MetaResponse> {
  // In production, some of these would come from a config table in the DB
  // For now, return the schema defaults with runtime environment info
  return {
    name: "maecp",
    version: "0.1.0",
    capabilities: ["tasks", "agents", "pull_requests", "ci", "conflicts", "reviews", "security", "cost"],
    features: {
      agentOrchestration: false,
      conflictResolution: false,
      integrationTesting: false,
      ciOptimization: false,
      fullReviewSuite: false,
      securityScanning: false,
      repositoryMemory: false,
      agentMarketplace: false,
    },
    adrVersion: "2026-12-25",
    build: {
      commit: process.env.GITHUB_SHA,
      builtAt: new Date().toISOString(),
    },
  };
}

export { metaSchema };