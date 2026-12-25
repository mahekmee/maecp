/*
 * MAECP Config Package
 * Phase 1 — Core Infrastructure
 * 
 * Environment configuration validation using Zod.
 * The process MUST fail fast with a clear, secret-free error if required
 * configuration is missing or invalid.
 */

import { z } from "zod";

// ============================================================
// Environment Schema
// ============================================================

export const envSchema = z.object({
  // Core
  NODE_ENV: z.enum(["development", "test", "production"]),

  // Service ports (optional, defaults shown in .env.example)
  MAECP_BASE_URL: z.string().url().optional(),
  MAECP_API_PORT: z.coerce.number().default(4000),
  MAECP_WEB_PORT: z.coerce.number().default(3000),

  // Database
  DATABASE_URL: z.string().url(),

  // Security - never commit actual values
  MAECP_ENCRYPTION_KEY: z.string().min(44), // base64-encoded 32-byte key
  MAECP_ENCRYPTION_KEY_ID: z.string().default("v1"),
  MAECP_SESSION_SECRET: z.string().min(32), // high-entropy secret

  // GitHub App (required for GitHub integration)
  GITHUB_APP_ID: z.string().optional(),
  GITHUB_APP_PRIVATE_KEY: z.string().optional(),
  GITHUB_WEBHOOK_SECRET: z.string().optional(),

  // Optional: GitHub user OAuth for dashboard sign-in
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),

  // Worktree isolation
  MAECP_WORKTREE_ROOT: z.string().default("./worktrees"),

  // Object storage
  MAECP_OBJECT_STORAGE_DRIVER: z.enum(["filesystem", "s3"]).default("filesystem"),
  // MAECP_OBJECT_STORAGE_LOCAL_PATH: z.string().optional(),
  // MAECP_S3_ENDPOINT: z.string().optional(),
  // MAECP_S3_REGION: z.string().optional(),
  // MAECP_S3_BUCKET: z.string().optional(),
  // MAECP_S3_ACCESS_KEY_ID: z.string().optional(),
  // MAECP_S3_SECRET_ACCESS_KEY: z.string().optional(),

  // Runner isolation
  MAECP_RUNNER_MODE: z.enum(["local", "container"]).default("local"),
  // MAECP_RUNNER_CONTAINER_IMAGE: z.string().optional(),
  // MAECP_RUNNER_CPU_LIMITS: z.coerce.number().optional(),
  // MAECP_RUNNER_MEMORY_LIMIT: z.coerce.number().optional(),
  // MAECP_RUNNER_TIME_LIMIT: z.coerce.number().optional(),

  // Feature flags
  MAECP_TELEMETRY: z.boolean().default(false),

  // Logging
  MAECP_LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

// ============================================================
// Type
// ============================================================

export type Env = z.infer<typeof envSchema>;

// ============================================================
// Validation Function
// ============================================================

/**
 * Validate and return environment configuration.
 * 
 * Throws a clear, secret-free error if required configuration is missing
 * or invalid. Never exposes secret values in error messages.
 * 
 * @param partialEnv Partial environment object (usually `process.env`)
 * @returns Validated environment configuration
 * @throws Error if validation fails
 */
export function validateEnv(partialEnv: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(partialEnv);

  if (!result.success) {
    const errors = result.error.errors.map(err => {
      const path = err.path.join(".");
      // Mask any potential secret values in error messages
      const maybeSecret = err.source?.includes("KEY") || err.source?.includes("SECRET");
      const message = maybeSecret
        ? `Configuration error at '${path}': value present but secret pattern detected. Check .env.example for required format.`
        : `Configuration error at '${path}': ${err.message}`;
      return message;
    });

    throw new Error(`Configuration validation failed:\n  ${errors.join("\n  ")}`);
  }

  return result.data;
}

// ============================================================
// Helper: Load from Process Environment
// ============================================================

/**
 * Convenience function: validates `process.env` and returns the config.
 * 
 * @returns Validated environment configuration
 * @throws Error if validation fails
 */
export function loadEnv(): Env {
  return validateEnv(process.env);
}

// ============================================================
// Phase 1 Deliverables
// ============================================================

// - Environment schema with Zod, validating all required and optional vars
// - Fast-fail on missing/invalid configuration at startup
// - Never expose secret values in error messages or logs
// - .env.example with placeholders and comments only
// - Config validation used in API entry point, worker startup, and all services
// - Testing: unit tests for validation logic with valid and invalid inputs
