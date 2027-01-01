/**
 * Governance HTTP boundary (policy activation + human approvals).
 *
 * This module is a deterministic composition layer around `@maecp/db/governanceStore`.
 * It does NOT authenticate requests by itself. Callers must inject `getPrincipal`
 * that returns an already-authenticated human admin/owner identity from a trusted
 * auth/session layer. Never trust actor identity from request body fields.
 *
 * Not mounted in apps/api/index.ts yet because the API composition root is
 * blocked by the unowned tasks route (TD-003).
 */

import type { Request, Response } from "express";
import { z } from "zod";
import type { GovernanceActor, GovernanceResult } from "@maecp/db/governanceStore";
import type { Approval, PolicyConfig } from "@maecp/policy";

export interface GovernanceRouteStore {
  getActivePolicy(orgId: string): Promise<PolicyConfig | null>;
  activatePolicy(input: {
    orgId: string;
    version: string;
    config: unknown;
    actor: unknown;
    now?: Date;
  }): Promise<GovernanceResult<{ version: string }>>;
  requestApproval(input: {
    orgId: string;
    id: string;
    action: string;
    subjectId: string;
    revision: string;
    requestedById: string;
    requestedByKind: "user" | "agent" | "service";
    ttlMs: number;
    reason?: string;
    now?: Date;
  }): Promise<GovernanceResult<Approval>>;
  decideApproval(input: {
    orgId: string;
    approvalId: string;
    decision: "approved" | "denied";
    actor: unknown;
    now?: Date;
  }): Promise<GovernanceResult<Approval>>;
  consumeApproval(input: {
    orgId: string;
    approvalId: string;
    binding: {
      action: string;
      subjectId: string | null | undefined;
      revision: string | null | undefined;
      policyVersion: string;
    };
    now?: Date;
  }): Promise<GovernanceResult<Approval>>;
}

export type PrincipalResult =
  | { ok: true; actor: GovernanceActor }
  | { ok: false; status: 401 | 403; code: "unauthenticated" | "forbidden" };

export interface GovernanceRouteDeps {
  store: GovernanceRouteStore;
  /** Must resolve identity from trusted auth context, not request body. */
  getPrincipal: (req: Request) => Promise<PrincipalResult> | PrincipalResult;
  now?: () => Date;
}

const activateSchema = z.object({
  orgId: z.string().uuid(),
  config: z.unknown(),
});

const requestApprovalSchema = z.object({
  orgId: z.string().uuid(),
  id: z.string().min(1).max(128),
  action: z.string().min(1).max(128),
  subjectId: z.string().min(1).max(256),
  revision: z.string().min(1).max(256),
  requestedById: z.string().min(1).max(128),
  requestedByKind: z.enum(["user", "agent", "service"]),
  ttlMs: z.number().int().positive().max(24 * 60 * 60 * 1000),
  reason: z.string().max(2000).optional(),
});

const decisionSchema = z.object({
  orgId: z.string().uuid(),
  decision: z.enum(["approved", "denied"]),
});

const consumeSchema = z.object({
  orgId: z.string().uuid(),
  action: z.string().min(1).max(128),
  subjectId: z.string().min(1).max(256),
  revision: z.string().min(1).max(256),
  policyVersion: z.string().min(1).max(64),
});

function errorStatus(code: GovernanceResult<never> extends infer R ? R extends { ok: false; code: infer C } ? C : never : never): number {
  switch (code) {
    case "invalid_actor":
      return 403;
    case "invalid_policy_config":
    case "invalid_approval":
    case "version_already_exists":
    case "duplicate_approval":
      return 400;
    case "approval_not_found":
      return 404;
    case "approval_unusable":
    case "consume_conflict":
    case "policy_version_mismatch":
      return 409;
    default:
      return 400;
  }
}

function sendResult(res: Response, result: GovernanceResult<unknown>, successStatus = 200): Response {
  if (result.ok) return res.status(successStatus).json({ data: result.value });
  return res.status(errorStatus(result.code)).json({
    error: {
      code: result.code,
      ...(result.issue ? { issue: result.issue } : {}),
    },
  });
}

export function createGovernanceRoutes(deps: GovernanceRouteDeps) {
  const now = deps.now ?? (() => new Date());

  return {
    async getActivePolicy(req: Request, res: Response): Promise<Response> {
      const orgId = typeof req.query.orgId === "string" ? req.query.orgId : "";
      if (!z.string().uuid().safeParse(orgId).success) {
        return res.status(400).json({ error: { code: "invalid_request", message: "orgId query parameter must be a UUID" } });
      }
      const policy = await deps.store.getActivePolicy(orgId);
      return res.status(200).json({ data: policy });
    },

    async activatePolicy(req: Request, res: Response): Promise<Response> {
      const principal = await deps.getPrincipal(req);
      if (!principal.ok) {
        return res.status(principal.status).json({ error: { code: principal.code } });
      }
      const parsed = activateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: { code: "invalid_request", message: "Invalid policy activation payload" } });
      }
      const result = await deps.store.activatePolicy({
        orgId: parsed.data.orgId,
        version: "", // server binds from validated config.version
        config: parsed.data.config,
        actor: principal.actor,
        now: now(),
      });
      return sendResult(res, result);
    },

    async requestApproval(req: Request, res: Response): Promise<Response> {
      const principal = await deps.getPrincipal(req);
      if (!principal.ok) {
        return res.status(principal.status).json({ error: { code: principal.code } });
      }
      const parsed = requestApprovalSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: { code: "invalid_request", message: "Invalid approval request payload" } });
      }
      // Requester identity is supplied by caller payload but the route requires an
      // authenticated principal; this prevents anonymous creation. A production
      // auth layer should also enforce requester ownership/tenant membership.
      if (parsed.data.requestedByKind === "user" && parsed.data.requestedById !== principal.actor.id) {
        return res.status(403).json({ error: { code: "forbidden", message: "User approval requests must be created by the authenticated principal" } });
      }
      const result = await deps.store.requestApproval({ ...parsed.data, now: now() });
      return sendResult(res, result, 201);
    },

    async decideApproval(req: Request, res: Response): Promise<Response> {
      const principal = await deps.getPrincipal(req);
      if (!principal.ok) {
        return res.status(principal.status).json({ error: { code: principal.code } });
      }
      const body = decisionSchema.safeParse(req.body);
      if (!body.success || typeof req.params?.id !== "string" || req.params.id.length === 0) {
        return res.status(400).json({ error: { code: "invalid_request", message: "Invalid approval decision payload" } });
      }
      const result = await deps.store.decideApproval({
        orgId: body.data.orgId,
        approvalId: req.params.id,
        decision: body.data.decision,
        actor: principal.actor,
        now: now(),
      });
      return sendResult(res, result);
    },

    async consumeApproval(req: Request, res: Response): Promise<Response> {
      const principal = await deps.getPrincipal(req);
      if (!principal.ok) {
        return res.status(principal.status).json({ error: { code: principal.code } });
      }
      const body = consumeSchema.safeParse(req.body);
      if (!body.success || typeof req.params?.id !== "string" || req.params.id.length === 0) {
        return res.status(400).json({ error: { code: "invalid_request", message: "Invalid approval consume payload" } });
      }
      const result = await deps.store.consumeApproval({
        orgId: body.data.orgId,
        approvalId: req.params.id,
        binding: {
          action: body.data.action,
          subjectId: body.data.subjectId,
          revision: body.data.revision,
          policyVersion: body.data.policyVersion,
        },
        now: now(),
      });
      return sendResult(res, result);
    },
  };
}
