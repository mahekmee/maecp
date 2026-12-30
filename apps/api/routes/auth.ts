/**
 * MAECP Auth routes — unimplemented baseline stubs.
 *
 * These handlers preserve the route surface expected by apps/api/index.ts but
 * do not implement GitHub OAuth, session storage, or repository sync. Real
 * auth must use configured GitHub App/OAuth credentials, tenant-scoped DB
 * queries, and audited token handling before being enabled.
 */
import type { Request, Response } from "express";

function notImplemented(res: Response, route: string): Response {
  return res.status(501).json({
    error: {
      code: "not_implemented",
      message: `${route} is not implemented. This route is a typecheck baseline stub; no live auth integration is wired.`,
    },
  });
}

export async function handleSignin(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "POST /api/v1/auth/signin"); }
export async function handleCallback(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/auth/callback"); }
export async function handleRefresh(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "POST /api/v1/auth/refresh"); }
export async function handleRevoke(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "POST /api/v1/auth/revoke"); }
export async function handleListOrgs(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/orgs"); }
export async function handleGetOrg(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/orgs/:orgId"); }
export async function handleListRepos(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/repositories"); }
export async function handleSyncRepo(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "POST /api/v1/repositories/sync"); }
export async function handleGetRepo(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/repositories/:id"); }
export async function handleListAgentInstances(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/agent-instances"); }
export async function handleRegisterAgentInstance(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "POST /api/v1/agent-instances"); }
