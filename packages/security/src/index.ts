/*
 * MAECP Security — Security and Dependency Management
 * Phase 2 — Engineering Intelligence
 * 
 * Platform security hardening and product security scanning.
 * Protects the platform and its users from avoidable security and supply-chain risk.
 */

import { z } from "zod";
import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";

import { MAECP_WORKTREE_ROOT_DEFAULT } from "../git/src/index";

// ============================================================
// Security Configuration Schema
// ============================================================

export const securityConfigSchema = z.object({
  // Platform credential isolation
  encryptionKeyId: z.string().default("v1"),
  secretRedactionPatterns: z.array(z.string()).default([
    /[a-zA-Z0-9]{32,}/, // generic high-entropy strings
    /(?:api|private|secret)_key\s*[:=]\s*['"][^'"]+['"]/i,
    /(?:auth|token)\s*[:=]\s*['"][^'"]+['"]/i,
  ]),
  // Agent credential scopes
  agentCredentialTtlMs: z.number().default(3600000), // 1 hour default
  agentSeparateCredentials: z.boolean().default(true),
  // Tenant isolation
  crossOrgAccessEnabled: z.boolean().default(false),
  crossRepoAccessEnabled: z.boolean().default(true),
  // Tool allowlists
  toolAllowlist: z.array(z.string()).default([
    "git",
    "npm",
    "pip",
    "docker",
    "curl",
  ]),
  // Prompt injection defense
  untrustedContentProvenance: z.boolean().default(true),
  preventPromptInjection: z.boolean().default(true),
});

// ============================================================
// Types
// ============================================================

export type SecurityConfig = z.infer<typeof securityConfigSchema>;

/** Security finding severity */
export const FindingSeverityEnum = z.enum(["critical", "high", "medium", "low"]);

export type FindingSeverity = z.infer<typeof FindingSeverityEnum>;

/** Security finding result */
export const SecurityFindingSchema = z.object({
  id: z.string(),
  ruleId: z.string(),
  severity: FindingSeverityEnum,
  title: z.string(),
  description: z.string(),
  filePath: z.string().optional(),
  lineStart: z.number().optional(),
  lineEnd: z.number().optional(),
  evidence: z.object({
    snippet: z.string().optional(),
    fileKey: z.string().optional(),
    checksum: z.string().optional(),
  }).default({}),
  fingerprint: z.string(),
  status: z.enum(["open", "investigated", "resolved", "false_positive"]),
  firstSeenAt: z.string(),
  lastSeenAt: z.string(),
  resolvedAt: z.string().optional(),
});

export type SecurityFinding = z.infer<typeof SecurityFindingSchema>;

/** Scanner result */
export const ScannerResultSchema = z.object({
  scanner: z.string(),
  ruleId: z.string(),
  findings: z.array(SecurityFindingSchema),
  status: z.enum(["running", "completed", "failed"]),
  executedAt: z.string(),
  durationMs: z.number(),
});

export type ScannerResult = z.infer<typeof ScannerResultSchema>;

// ============================================================
// Platform Security Hardening
// ============================================================

/**
 * Redact secrets from a string value.
 * 
 * @param value The value to redact
 * @param patterns Regex patterns to match against (defaults to config patterns)
 * @returns The redacted value with secrets replaced by <REDACTED>
 */
export function redactSecret(value: string, patterns?: ReadonlyArray<RegExp>): string {
  const patternsToUse = patterns || [
    /[a-zA-Z0-9]{32,}/,
    /(?:api|private|secret)_key\s*[:=]\s*['"][^'"]+['"]/i,
    /(?:auth|token)\s*[:=]\s*['"][^'"]+['"]/i,
  ];

  let result = value;
  for (const pattern of patternsToUse) {
    result = result.replace(pattern, "<REDACTED>");
  }
  return result;
}

/**
 * Check if a GitHub repository content contains potential secrets.
 * 
 * @param content The repository file/content text
 * @returns Array of detected secret patterns
 */
export function detectSecretsInContent(content: string): Array<{ pattern: RegExp; match: string }> {
  const detected: Array<{ pattern: RegExp; match: string }> = [];

  const patterns = [
    /[a-zA-Z0-9]{32,}/, // high-entropy strings (potential API keys/tokens)
    /(?:api|private|secret)_key\s*[:=]\s*['"][^'"]+['"]/i,
    /(?:auth|token)\s*[:=]\s*['"][^'"]+['"]/i,
    /(?:A3T|AKIA|IAAM|ASIA)[A-Z0-9]{16}/, // AWS-style access keys
    /ghp_[A-Za-z0-9]{36}/, // GitHub personal access token pattern
  ];

  for (const pattern of patterns) {
    const matches = content.matchAll(pattern);
    for (const match of matches) {
      detected.push({ pattern, match: match[0] });
    }
  }

  return detected;
}

/**
 * Sanitize repository content before it becomes platform input.
 * 
 * @param content The raw repository content
 * @returns Sanitized content with secrets redacted and dangerous patterns removed
 */
export function sanitizeRepositoryContent(content: string): {
  sanitized: string;
  detectedSecrets: Array<{ pattern: RegExp; match: string }>;
} {
  const detectedSecrets = detectSecretsInContent(content);
  const sanitized = redactSecret(content, detectedSecrets.map(d => d.pattern));
  return { sanitized, detectedSecrets };
}

// ============================================================
// GitHub Actions Security Review
// ============================================================

/**
 * Review a GitHub Actions workflow file for security issues.
 * 
 * @param workflowContent The workflow YAML content
 * @returns Array of security findings
 */
export function reviewActionsSecurity(workflowContent: string): Array<{
  severity: "critical" | "high" | "medium" | "low";
  title: string;
  description: string;
  filePath: string;
}> {
  const findings: Array<{
    severity: "critical" | "high" | "medium" | "low";
    title: string;
    description: string;
    filePath: string;
  }> = [];

  // Check for unsafe action usage (unpinned to commit SHA)
  const unsafeActionPattern = /uses:\s*.+@[^/"]+/gi;
  const unsafeActions = workflowContent.match(unsafeActionPattern);

  if (unsafeActions) {
    findings.push({
      severity: "high",
      title: "Unpinned GitHub Action",
      description: "GitHub Actions unpinned to a specific commit SHA may break or change behavior",
      filePath: "workflow",
    });
  }

  // Check for excessive permissions
  const excessivePermissionPattern = /permissions:\s*\{[^}]*workflow\}/gi;
  if (excessivePermissionPattern.test(workflowContent)) {
    findings.push({
      severity: "medium",
      title: "Excessive Workflow Permissions",
      description: "Workflow has permissions that may be broader than necessary",
      filePath: "workflow",
    });
  }

  // Check for secrets in workflow file
  const secretInWorkflow = /(?:api|private|secret|password)\s*[=:]\s*['"][^'"]+['"]/gi;
  const secretMatches = workflowContent.match(secretInWorkflow);

  if (secretMatches) {
    findings.push({
      severity: "critical",
      title: "Secret in Workflow File",
      description: "Sensitive configuration found directly in GitHub Actions workflow",
      filePath: "workflow",
    });
  }

  // Check for docker with privileged mode
  if (/docker:\s*.*privileged/gi.test(workflowContent)) {
    findings.push({
      severity: "critical",
      title: "Docker Privileged Mode",
      description: "Docker container running in privileged mode — potential host escape",
      filePath: "workflow",
    });
  }

  return findings;
}

/**
 * Check a Dockerfile for security issues.
 * 
 * @param dockerfileContent The Dockerfile content
 * @returns Array of security findings
 */
export function reviewDockerfileSecurity(dockerfileContent: string): Array<{
  severity: "critical" | "high" | "medium" | "low";
  title: string;
  description: string;
  filePath: string;
}> {
  const findings: Array<{
    severity: "critical" | "high" | "medium" | "low";
    title: string;
    description: string;
    filePath: string;
  }> = [];

  // Check for root user
  if (/^FROM\s+.*/mi.test(dockerfileContent) && /root/mi.test(dockerfileContent)) {
    findings.push({
      severity: "medium",
      title: "Container Runs as Root",
      description: "Docker container runs as root user — potential host escape risk",
      filePath: "Dockerfile",
    });
  }

  // Check for EXPOSED sensitive paths
  if (/ADD\s+[\.\/].*env/gi.test(dockerfileContent)) {
    findings.push({
      severity: "medium",
      title: "Sensitive Data in Docker Context",
      description: "Environment variables or secrets may be baked into Docker image",
      filePath: "Dockerfile",
    });
  }

  // Check for privileged mode
  if (/privileged/gi.test(dockerfileContent)) {
    findings.push({
      severity: "high",
      title: "Privileged Docker Mode",
      description: "Container runtime in privileged mode — host device access",
      filePath: "Dockerfile",
    });
  }

  // Check for latest tag
  if (/FROM\s+[a-zA-Z0-9-]+\s*:\s*latest/gi.test(dockerfileContent)) {
    findings.push({
      severity: "medium",
      title: "Latest Docker Image Tag",
      description: "Using 'latest' tag may pull unpredictable updates",
      filePath: "Dockerfile",
    });
  }

  return findings;
}

// ============================================================
// Dependency Vulnerability Check (simplified)
// ============================================================

/**
 * Check a package-lock.yaml or similar for known vulnerable dependencies.
 * In production, this would integrate with Snyk, GitHub Dependabot, etc.
 * 
 * @param lockfileContent The lockfile content
 * @returns Array of potential vulnerability findings
 */
export function checkDependencyVulnerabilities(lockfileContent: string): Array<{
  severity: "critical" | "high" | "medium" | "low";
  title: string;
  description: string;
  packageName: string;
}> {
  const findings: Array<{
    severity: "critical" | "high" | "medium" | "low";
    title: string;
    description: string;
    packageName: string;
  }> = [];

  // Placeholder: in production, integrate with vulnerability databases
  // For now, check for overly broad version ranges that may include vulnerable versions

  const broadVersionPattern = /"name"\s*:\s*"[^"]+"\s*,\s*"version"\s*:\s*"~[0-9]+\.[0-9]+\.[0-9]+"/g;
  const matches = lockfileContent.match(broadVersionPattern);

  if (matches) {
    // Flag that version ranges may need review
    findings.push({
      severity: "low",
      title: "Broad Version Ranges Detected",
      description: "Some dependencies use broad version ranges (~ ) that may include vulnerable versions",
      packageName: "multiple",
    });
  }

  return findings;
}

// ============================================================
// Export Types and Functions
// ============================================================

export { 
  securityConfigSchema, 
  FindingSeverityEnum, 
  SecurityFindingSchema, 
  ScannerResultSchema,
  redactSecret,
  detectSecretsInContent,
  sanitizeRepositoryContent,
  reviewActionsSecurity,
  reviewDockerfileSecurity,
  checkDependencyVulnerabilities
};