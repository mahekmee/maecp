/**
 * MAECP API — Security and Security Finding endpoints
 * Platform security hardening and product security scanning.
 * Data persisted to PostgreSQL via Drizzle ORM.
 */

import { Request, Response } from "express";
import { z } from "zod";
import { db } from "../../packages/db/src/index";
import { 
  securityFindings, repositories, pullRequests, organizations
} from "../../packages/db/src/index";
import { 
  redactSecret, detectSecretsInContent, sanitizeRepositoryContent,
  reviewActionsSecurity, reviewDockerfileSecurity, checkDependencyVulnerabilities
 } from "../../packages/security/src/index";

// ============================================================
// Schemas
// ============================================================

const createSecurityFindingSchema = z.object({
  repositoryId: z.string(),
  prId: z.string().optional(),
  ruleId: z.string(),
  severity: z.enum(["critical", "high", "medium", "low"]),
  title: z.string().min(1),
  description: z.string().optional(),
  filePath: z.string().optional(),
  lineStart: z.number().optional(),
  lineEnd: z.number().optional(),
});

const sanitizeContentSchema = z.object({
  content: z.string(),
});

const scanActionsSchema = z.object({
  workflowContent: z.string(),
});

const scanDockerfileSchema = z.object({
  dockerfileContent: z.string(),
});

/**
 * GET /api/v1/security/findings — list security findings with filters
 */
export async function handleGetSecurityFindings(req: Request, res: Response): Promise<Response> {
  try {
    const { severity, status, ruleId, repositoryId, prId } = req.query;

    let query = db.select().from(securityFindings);

    if (severity) {
      query = query.where(securityFindings.severity.eq(severity as string));
    }
    if (status) {
      query = query.where(securityFindings.status.eq(status as string));
    }
    if (ruleId) {
      query = query.where(securityFindings.ruleId.eq(ruleId as string));
    }
    if (repositoryId) {
      query = query.where(securityFindings.repositoryId.eq(repositoryId as string));
    }
    if (prId) {
      query = query.where(securityFindings.prId.eq(prId as string));
    }

    const findings = await query.orderBy(securityFindings.firstSeenAt.desc);

    return res.status(200).json({
      data: findings,
    });
  } catch (error) {
    console.error("[API] Error getting security findings:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to get security findings",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * POST /api/v1/security/findings — create a new security finding
 */
export async function handleCreateSecurityFinding(req: Request, res: Response): Promise<Response> {
  try {
    const result = createSecurityFindingSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        error: {
          code: "validation_failed",
          message: "Invalid security finding data",
          details: result.error.errors,
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    const findingData = result.data;
    const orgId = req.orgId;

    // Check repository exists
    const repo = await db.select().from(repositories).where(repositories.id.eq(findingData.repositoryId)).limit(1);
    if (repo.length === 0) {
      return res.status(404).json({
        error: {
          code: "not_found",
          message: "Repository not found",
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    // Check if PR exists (optional)
    let pr = null;
    if (findingData.prId) {
      pr = await db.select().from(pullRequests).where(pullRequests.githubId.eq(Number(findingData.prId))).limit(1);
    }

    const [finding] = await db.insert(securityFindings).values({
      repositoryId: findingData.repositoryId,
      prId: findingData.prId || null,
      source: "manual", // or "scan", "model", etc.
      ruleId: findingData.ruleId,
      severity: findingData.severity,
      title: findingData.title,
      description: findingData.description,
      filePath: findingData.filePath,
      lineStart: findingData.lineStart,
      lineEnd: findingData.lineEnd,
      fingerprint: "", // will be computed or set later
      status: "open",
      firstSeenAt: new Date(),
      lastSeenAt: new Date(),
    }).returning();

    return res.status(201).json({
      data: {
        id: finding[0].id,
        repositoryId: finding[0].repositoryId,
        prId: finding[0].prId,
        ruleId: finding[0].ruleId,
        severity: finding[0].severity,
        title: finding[0].title,
        status: finding[0].status,
        firstSeenAt: new Date(finding[0].firstSeenAt).toISOString(),
      },
      message: "Security finding created successfully",
    });
  } catch (error) {
    console.error("[API] Error creating security finding:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to create security finding",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * POST /api/v1/security/scan/actions — review GitHub Actions workflow security
 */
export async function handleReviewActions(req: Request, res: Response): Promise<Response> {
  try {
    const result = scanActionsSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        error: {
          code: "validation_failed",
          message: "Invalid workflow content",
          details: result.error.errors,
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    const findings = reviewActionsSecurity(result.data.workflowContent);

    return res.status(200).json({
      data: {
        findings,
        total: findings.length,
      },
      message: "GitHub Actions security review completed",
    });
  } catch (error) {
    console.error("[API] Error reviewing Actions security:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to review Actions security",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * POST /api/v1/security/scan/dockerfile — review Dockerfile security
 */
export async function handleReviewDockerfile(req: Request, res: Response): Promise<Response> {
  try {
    const result = scanDockerfileSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        error: {
          code: "validation_failed",
          message: "Invalid Dockerfile content",
          details: result.error.errors,
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    const findings = reviewDockerfileSecurity(result.data.dockerfileContent);

    return res.status(200).json({
      data: {
        findings,
        total: findings.length,
      },
      message: "Dockerfile security review completed",
    });
  } catch (error) {
    console.error("[API] Error reviewing Dockerfile security:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to review Dockerfile security",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}

/**
 * POST /api/v1/security/sanitize — sanitize repository content
 */
export async function handleSanitizeContent(req: Request, res: Response): Promise<Response> {
  try {
    const result = sanitizeContentSchema.safeParse(req.body);

    if (!result.success) {
      return res.status(400).json({
        error: {
          code: "validation_failed",
          message: "Invalid content to sanitize",
          details: result.error.errors,
          correlationId: req.headers["correlation-id"] as string,
        },
      });
    }

    const { sanitized, detectedSecrets } = sanitizeRepositoryContent(result.data.content);

    return res.status(200).json({
      data: {
        sanitized,
        detectedSecrets,
        secretCount: detectedSecrets.length,
      },
      message: "Repository content sanitized successfully",
    });
  } catch (error) {
    console.error("[API] Error sanitizing content:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to sanitize content",
        details: {},
        correlationId: req.headers["correlation-id"] as string,
      },
    });
  }
}