/**
 * MAECP Security routes — unimplemented baseline stubs.
 *
 * Preserves exported handler names for API composition. Real security scanning
 * must use verified tool outputs, tenant isolation, and redacted evidence.
 */
import type { Request, Response } from "express";

function notImplemented(res: Response, route: string): Response {
  return res.status(501).json({
    error: {
      code: "not_implemented",
      message: `${route} is not implemented. This route is a typecheck baseline stub; no live security integration is wired.`,
    },
  });
}

export async function handleGetSecurityFindings(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "GET /api/v1/security/findings"); }
export async function handleCreateSecurityFinding(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "POST /api/v1/security/findings"); }
export async function handleReviewActions(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "POST /api/v1/security/scan/actions"); }
export async function handleReviewDockerfile(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "POST /api/v1/security/scan/dockerfile"); }
export async function handleSanitizeContent(_req: Request, res: Response): Promise<Response> { return notImplemented(res, "POST /api/v1/security/sanitize"); }
