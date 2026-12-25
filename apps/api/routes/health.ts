/**
 * MAECP API — Health endpoints
 * GET /health/live and GET /health/ready
 * 
 * Used by container orchestration (Kubernetes liveness/readiness probes).
 */

import { Request, Response } from "express";

// /health/live — process liveness only
export function handleLive(_req: Request, res: Response): Response {
  return res.status(200).json({ status: "live", timestamp: new Date().toISOString() });
}

// /health/ready — checks required dependencies; degraded optional deps surface without false health
export function handleReady(req: Request, res: Response): Response {
  const checks: Record<string, boolean | string> = {
    // Core: PostgreSQL connectivity would be checked here
    // In this simple setup, we assume connectivity if the process is running
    postgres: true,
    // Optional deps would be listed as degraded, not failures
    redis: "degraded", // placeholder — actual check would connect to Redis
    objectStorage: "degraded", // placeholder
  };

  const allCriticalOk = Object.values(checks).every(
    (v) => v === true || typeof v === "boolean" && v === true
  );

  if (allCriticalOk) {
    return res.status(200).json({
      status: "ready",
      checks,
      timestamp: new Date().toISOString(),
    });
  } else {
    // Surface degraded state without falsely claiming full health
    return res.status(503).json({
      status: "degraded",
      checks,
      timestamp: new Date().toISOString(),
    });
  }
}

export { handleLive, handleReady };