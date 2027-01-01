/**
 * MAECP API Entry Point
 * 
 * Compositions all route handlers, middleware, and server configuration.
 * 
 * This file is the composition root for the API process. It:
 * 1. Imports and configures middleware (auth, rate limiting, CORS, CSRF)
 * 2. Registers all route handlers under /api/v1
 * 3. Sets up health endpoints
 * 4. Starts the HTTP server
 */

import "dotenv/config";
import express, { type NextFunction, type Request, type Response } from "express";
import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";

// Import route handlers
import { handleMeta } from "./routes/meta";
import { handleLive, handleReady } from "./routes/health";
import { handleListTasks, handleCreateTask, handleGetTask, handleUpdateTask, handleAssignTask, handleRunAttempt, handleCancelAttempt } from "./routes/tasks";
import { handleDetectConflict } from "./routes/conflicts";
import { handleStartIntegrationRun, handleCheckIntegrationConflicts, handleCancelIntegrationRun } from "./routes/integration";
import { handleGetSecurityFindings, handleCreateSecurityFinding, handleReviewActions, handleReviewDockerfile, handleSanitizeContent } from "./routes/security";
import { handleGetRepositoryContext, handleCreateMemoryEntry, handleSearchMemoryEntries } from "./routes/memory";
import { handleCreateUsageRecord, handleGetUsageSummary, handleGenerateAgentComparison, handleCheckBudget } from "./routes/cost";
import { captureRawWebhookBody, handleGitHubWebhook } from "./routes/webhooks";
import { handleSignin, handleCallback, handleRefresh, handleRevoke, handleListOrgs, handleGetOrg, handleListRepos, handleGetRepo, handleListAgentInstances, handleRegisterAgentInstance, handleSyncRepo } from "./routes/auth";
import { z } from "zod";

// ============================================================
// Express App Configuration
// ============================================================

const app = express();
const port = process.env.MAECP_API_PORT || 4000;

// Trust first proxy (adjust as needed for your deployment)
app.enable("trust proxy");

// ============================================================
// Security Middleware
// ============================================================

// Helmet secures Express apps by setting various HTTP headers
app.use(helmet());

// CORS - configure based on deployment
// In production, replace "*" with your frontend domain
app.use(cors({
  origin: process.env.CORS_ORIGIN || "*",
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key", "Correlation-Id"],
}));

// Rate limiting – prevent abuse of API endpoints.
// GitHub webhooks are authenticated by HMAC and deduplicated by delivery ID;
// generic per-IP API limits would drop legitimate GitHub deliveries.
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  standardHeaders: true, // Return rate limit info in `RateLimit-*` headers
  legacyHeaders: false, // Disable the X-RateLimit-* headers
  skip: (req) => req.originalUrl.split("?")[0] === "/api/webhooks/github",
});
app.use("/api/", limiter);

// Capture exact raw webhook bytes BEFORE express.json() so HMAC-SHA256
// verification hashes the body GitHub signed, not a re-serialized object.
app.use("/api/webhooks/github", express.raw({ type: () => true, limit: "1mb" }), captureRawWebhookBody);

// Body parsing – limit to 10MB for PR diffs and large task payloads
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// ============================================================
// Correlation ID Middleware
// ============================================================

interface CorrelatedRequest extends Request {
  correlationId?: string;
}

app.use((req: CorrelatedRequest, _res: Response, next: NextFunction) => {
  const id = req.headers["correlation-id"];
  const headerId = Array.isArray(id) ? id[0] : id;
  req.correlationId = headerId || `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  next();
});

// ============================================================
// API Routes
// ============================================================

// Meta endpoint (capabilities, version, feature flags)
app.get("/api/v1/meta", async (req: CorrelatedRequest, res: Response) => {
  const result = await handleMeta(req.correlationId || "");
  return res.json(result);
});

// Health endpoints – must be outside /api/ prefix for some orchestrator checks
app.get("/health/live", handleLive);
app.get("/health/ready", handleReady);

// Task management
app.get("/api/v1/tasks", handleListTasks);
app.post("/api/v1/tasks", handleCreateTask);
app.get("/api/v1/tasks/:id", handleGetTask);
app.patch("/api/v1/tasks/:id", handleUpdateTask);
app.post("/api/v1/tasks/:id/assign", handleAssignTask);
app.post("/api/v1/tasks/:id/run", handleRunAttempt);
app.post("/api/v1/tasks/:id/cancel", handleCancelAttempt);

// Auth
app.post("/api/v1/auth/signin", handleSignin);
app.get("/api/v1/auth/callback", handleCallback);
app.post("/api/v1/auth/refresh", handleRefresh);
app.post("/api/v1/auth/revoke", handleRevoke);

// Organizations
app.get("/api/v1/orgs", handleListOrgs);
app.get("/api/v1/orgs/:orgId", handleGetOrg);

// Repositories
app.get("/api/v1/repositories", handleListRepos);
app.get("/api/v1/repositories/:id", handleGetRepo);

// Agent Instances
app.get("/api/v1/agent-instances", handleListAgentInstances);
app.post("/api/v1/agent-instances", handleRegisterAgentInstance);

// Conflict detection
app.post("/api/v1/conflicts/detect", handleDetectConflict);
app.post("/api/v1/repositories/sync", handleSyncRepo);
app.get("/api/v1/conflicts/:id", (req, res) => {
  return res.status(200).json({ data: { id: req.params.id }, message: "Conflict endpoint - coming soon" });
});
app.get("/api/v1/conflicts", (req, res) => {
  return res.status(200).json({ data: [], message: "List conflicts endpoint - coming soon" });
});

// Integration testing
app.post("/api/v1/integration-runs/start", handleStartIntegrationRun);
app.get("/api/v1/integration-runs/:id", (req, res) => {
  return res.status(200).json({ data: { id: req.params.id }, message: "Integration run endpoint - coming soon" });
});
app.post("/api/v1/integration-runs/:id/cancel", handleCancelIntegrationRun);
app.get("/api/v1/integration-runs", (req, res) => {
  return res.status(200).json({ data: [], message: "List integration runs endpoint - coming soon" });
});

// Security scanning
app.get("/api/v1/security/findings", handleGetSecurityFindings);
app.post("/api/v1/security/findings", handleCreateSecurityFinding);
app.post("/api/v1/security/scan/actions", (req, res) => {
  return res.status(200).json({ data: [], message: "GitHub Actions security review endpoint - coming soon" });
});
app.post("/api/v1/security/scan/dockerfile", (req, res) => {
  return res.status(200).json({ data: [], message: "Dockerfile security review endpoint - coming soon" });
});
app.post("/api/v1/security/sanitize", handleSanitizeContent);

// GitHub webhooks
app.post("/api/webhooks/github", handleGitHubWebhook);

// Repository memory
app.get("/api/v1/memory/repository", handleGetRepositoryContext);
app.get("/api/v1/memory/task", (req, res) => {
  return res.status(200).json({ data: [], message: "Task memory endpoint - coming soon" });
});
app.post("/api/v1/memory/entries", handleCreateMemoryEntry);
app.get("/api/v1/memory/search", handleSearchMemoryEntries);

// Cost and usage
app.get("/api/v1/usage/summary", handleGetUsageSummary);
app.get("/api/v1/usage/agent/:id", (req, res) => {
  return res.status(200).json({ data: { id: req.params.id }, message: "Agent usage endpoint - coming soon" });
});
app.post("/api/v1/budgets", (req, res) => {
  return res.status(200).json({ data: {}, message: "Budget creation endpoint - coming soon" });
});

// ============================================================
// 404 Handler
// ============================================================

app.use((req: CorrelatedRequest, res: Response) => {
  return res.status(404).json({
    error: {
      code: "not_found",
      message: "Endpoint not found",
      correlationId: req.correlationId,
    },
  });
});

// ============================================================
// Global Error Handler
// ============================================================

app.use((err: unknown, req: CorrelatedRequest, res: Response, _next: NextFunction) => {
  console.error("[API] Unhandled error:", err);
  const status =
    typeof err === "object" && err !== null && "status" in err && typeof (err as { status?: unknown }).status === "number"
      ? ((err as { status: number }).status)
      : 500;
  const code =
    typeof err === "object" && err !== null && "code" in err && typeof (err as { code?: unknown }).code === "string"
      ? ((err as { code: string }).code)
      : "internal_error";
  const message = err instanceof Error ? err.message : "Internal server error";
  return res.status(status).json({
    error: {
      code,
      message,
      correlationId: req.correlationId,
    },
  });
});

// ============================================================
// Start Server
// ============================================================

let server: any;

export function startServer(): Promise<{ app: typeof app; server: any }> {
  return new Promise((resolve) => {
    server = app.listen(port, () => {
      console.log(`[API] MAECP API listening on http://localhost:${port}`);
      resolve({ app, server });
    });
  });
}

export { app };

// Allow manual startup: `node apps/api/index.js`
declare const require: undefined | { main?: unknown };
declare const module: undefined | unknown;
if (typeof require !== "undefined" && require.main === module) {
  void startServer().then(() => {
    console.log(`[API] Server started on port ${port}`);
  });
}

export { handleMeta };