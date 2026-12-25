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
import express from "express";
import helmet from "helmet";
import cors from "cors";
import rateLimit from "express-rate-limit";
import { ApolloServer } from "apollo-server-express";

// Import route handlers
import { handleMeta } from "./routes/meta";
import { handleLive, handleReady } from "./routes/health";
import { handleListTasks, handleCreateTask, handleGetTask, handleUpdateTask } from "./routes/tasks";
import { handleAssignTask, handleRunAttempt, handleCancelAttempt } from "./routes/tasks";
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

// Rate limiting – prevent abuse of API endpoints
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // limit each IP to 100 requests per windowMs
  standardHeaders: true, // Return rate limit info in `RateLimit-*` headers
  legacyHeaders: false, // Disable the X-RateLimit-* headers
});
app.use("/api/", limiter);

// Body parsing – limit to 10MB for PR diffs and large task payloads
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// ============================================================
// Correlation ID Middleware
// ============================================================

interface CorrelateRequest extends Request {
  correlationId?: string;
}

app.use((req: CorrelateRequest, _res, next) => {
  const id = req.headers["correlation-id"] as string | undefined;
  req.correlationId = id;
  // Generate one if missing (for internal requests)
  if (!id) {
    // Simple UUID-like generation; in production use a proper UUID v4
    req.correlationId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }
  next();
});

// ============================================================
// API Routes
// ============================================================

// Meta endpoint (capabilities, version, feature flags)
app.get("/api/v1/meta", async (req, res) => {
  const result = await handleMeta(req.correlationId || "");
  return res.json(result);
}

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

// ============================================================
// 404 Handler
// ============================================================

app.use(_req => res.status(404).json({
  error: {
    code: "not_found",
    message: "Endpoint not found",
    correlationId: _req.correlationId,
  },
}));

// ============================================================
// Global Error Handler
// ============================================================

app.use((err: any, _req: Request, res: Response, _next: any) => {
  console.error("[API] Unhandled error:", err);
  const status = err.status || 500;
  return res.status(status).json({
    error: {
      code: err.code || "internal_error",
      message: err.message || "Internal server error",
      details: err.details || {},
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
if (require.main === module) {
  startServer().then(({ server }) => {
    console.log(`[API] Server started on port ${port}`);
  });
}

export { handleMeta };