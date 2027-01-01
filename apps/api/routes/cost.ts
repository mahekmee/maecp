/**
 * MAECP Cost routes — unimplemented baseline stubs.
 *
 * Preserves exported handler names for API composition. Real cost/usage
 * endpoints must use tenant-scoped DB queries and verified provider metering.
 */
import type { Request, Response } from "express";

function notImplemented(res: Response, route: string): Response {
  return res.status(501).json({
    error: {
      code: "not_implemented",
      message: `${route} is not implemented. This route is a typecheck baseline stub; no live cost integration is wired.`,
    },
  });
}

export async function handleGetUsageSummary(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/usage/summary"); }
export async function handleGetAgentUsage(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/usage/agent/:id"); }
export async function handleGetTaskUsage(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/usage/task/:id"); }
export async function handleCreateUsageRecord(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "POST /api/v1/usage/records"); }
export async function handleGenerateAgentComparison(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/usage/compare"); }
export async function handleCheckBudget(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/budgets/check"); }
export async function handleCreateBudget(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "POST /api/v1/budgets"); }
export async function handleCheckBudgetAlert(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/budgets/alerts"); }
