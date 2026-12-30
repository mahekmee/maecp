/**
 * MAECP Memory routes — unimplemented baseline stubs.
 *
 * Preserves exported handler names for API composition. Real memory endpoints
 * must enforce tenant isolation and redact sensitive content before storage.
 */
import type { Request, Response } from "express";

function notImplemented(res: Response, route: string): Response {
  return res.status(501).json({
    error: {
      code: "not_implemented",
      message: `${route} is not implemented. This route is a typecheck baseline stub; no live memory integration is wired.`,
    },
  });
}

export async function handleGetRepositoryContext(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/memory/repository"); }
export async function handleGetTaskContext(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/memory/task"); }
export async function handleCreateMemoryEntry(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "POST /api/v1/memory/entries"); }
export async function handleSearchMemoryEntries(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/memory/search"); }
