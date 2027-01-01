/**
 * MAECP Conflict routes — unimplemented baseline stubs.
 *
 * Preserves exported handler names for API composition. Real conflict detection
 * must use verified git/DB inputs and tenant-scoped authorization before use.
 */
import type { Request, Response } from "express";

function notImplemented(res: Response, route: string): Response {
  return res.status(501).json({
    error: {
      code: "not_implemented",
      message: `${route} is not implemented. This route is a typecheck baseline stub; no live conflict integration is wired.`,
    },
  });
}

export async function handleDetectConflict(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "POST /api/v1/conflicts/detect"); }
export async function handleGetConflict(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/conflicts/:id"); }
export async function handleListConflicts(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/conflicts"); }
export async function handleDetectScopeOverlap(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "POST /api/v1/conflicts/scope-overlap"); }
