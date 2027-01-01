declare module "helmet" {
  import type { RequestHandler } from "express";
  const helmet: () => RequestHandler;
  export default helmet;
}

declare module "cors" {
  import type { RequestHandler } from "express";
  interface CorsOptions {
    origin?: string | string[];
    methods?: string[];
    allowedHeaders?: string[];
  }
  const cors: (options?: CorsOptions) => RequestHandler;
  export default cors;
}

declare module "express-rate-limit" {
  import type { Request, RequestHandler } from "express";
  interface RateLimitOptions {
    windowMs?: number;
    max?: number;
    standardHeaders?: boolean;
    legacyHeaders?: boolean;
    skip?: (req: Request) => boolean;
  }
  function rateLimit(options?: RateLimitOptions): RequestHandler;
  export = rateLimit;
  export as namespace rateLimit;
}

/**
 * Unowned pre-existing tasks route (apps/api/routes/tasks.ts) has type errors
 * and active local changes; it is intentionally excluded from the API baseline
 * typecheck. This declaration lets the composition root typecheck without
 * modifying tasks.ts.
 */
declare module "*/routes/tasks" {
  import type { Request, Response } from "express";
  export function handleListTasks(req: Request, res: Response): Promise<Response> | Response;
  export function handleCreateTask(req: Request, res: Response): Promise<Response> | Response;
  export function handleGetTask(req: Request, res: Response): Promise<Response> | Response;
  export function handleUpdateTask(req: Request, res: Response): Promise<Response> | Response;
  export function handleAssignTask(req: Request, res: Response): Promise<Response> | Response;
  export function handleRunAttempt(req: Request, res: Response): Promise<Response> | Response;
  export function handleCancelAttempt(req: Request, res: Response): Promise<Response> | Response;
}
