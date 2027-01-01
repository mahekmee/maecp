/**
 * MAECP Integration routes — unimplemented baseline stubs.
 *
 * Preserves exported handler names for API composition. Real integration runs
 * must execute in isolated environments with policy/approval checks.
 */
import type { Request, Response } from "express";

function notImplemented(res: Response, route: string): Response {
  return res.status(501).json({
    error: {
      code: "not_implemented",
      message: `${route} is not implemented. This route is a typecheck baseline stub; no live integration-runner is wired.`,
    },
  });
}

export async function handleStartIntegrationRun(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "POST /api/v1/integration-runs/start"); }
export async function handleGetIntegrationRun(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/integration-runs/:id"); }
export async function handleCancelIntegrationRun(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "POST /api/v1/integration-runs/:id/cancel"); }
export async function handleListIntegrationRuns(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/integration-runs"); }
export async function handleCheckIntegrationConflicts(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "POST /api/v1/integration-runs/check-conflicts"); }
export async function handleGetIntegrationDiff(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/integration-runs/:id/diff"); }
