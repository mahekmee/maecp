/**
 * MAECP GitHub Webhook Handler
 * Phase 2 — Engineering Intelligence
 * 
 * Handles GitHub webhook events with proper signature verification,
 * deduplication, and policy-checked processing.
 * 
 * Rules (from technical.md):
 * - Verify X-Hub-Signature-256 using HMAC-SHA256 over the raw body with constant-time comparison
 * - Reject invalid signatures before JSON parsing/side effects
 * - Enforce body-size and event/action allowlists
 * - Store raw payload only in restricted storage with retention; logs/events use redacted metadata/object refs
 * - Record delivery ID unique. A duplicate returns success without re-enqueuing a state change
 * - Parse defensively; payload fields are hints. Fetch canonical resources where needed and reconcile deletes, missed events, and out-of-order delivery
 * - Respect rate limits: honor retry-after, use bounded concurrency, coalesce sync, back off with jitter
 * - Backfill is resumable and checkpointed
 */

import { Request, Response } from "express";
import { z } from "zod";
import { hmacSha256 } from "@maecp/crypto";
import { db } from "../../packages/db/src/index";
import { 
  webhookDeliveries, repositories, organizations, auditEvents,
  tasks, pullRequests, agentInstances
} from "../../packages/db/src/index";

// ============================================================
// Webhook Verification Schema
// ============================================================

const githubWebhookSchema = z.object({
  "X-GitHub-Event": z.string(),
  "X-Hub-Signature-256": z.string(),
  "X-GitHub-Delivery": z.string(),
  body: z.string(),
});

type GithubWebhookVerification = z.infer<typeof githubWebhookSchema>;

// ============================================================
// Webhook Event Types (allowlist)
 // 
// Only these event types will be processed. Others are ignored.
 // 
 type WebhookEventType =
  | "push"
  | "pull_request"
  | "pull_request_review"
  | "pull_request_review_comment"
  | "issues"
  | "issue_comment"
  | "workflow_dispatch";

const allowedEvents: WebhookEventType[] = [
  "push",
  "pull_request",
  "pull_request_review",
  "pull_request_review_comment",
  "issues",
  "issue_comment",
];

// ============================================================
// Webhook Handler
// ============================================================

/**
 * POST /api/webhooks/github — GitHub webhook endpoint
 * 
 * Verifies the webhook signature, deduplicates deliveries,
 * and processes the event through policy-checked handlers.
 */
export async function handleGitHubWebhook(req: Request, res: Response): Promise<Response> {
  try {
    // 1. Verify webhook signature
    const verification = verifyGithubWebhook(req);
    
    if (!verification.verified) {
      return res.status(400).json({
        error: {
          code: "invalid_signature",
          message: "Invalid GitHub webhook signature",
          correlationId: req.correlationId,
        },
      });
    }

    const { event, signature, deliveryId } = verification;

    // 2. Deduplication — check if this delivery ID has already been processed
    const existingDelivery = await db.select().from(webhookDeliveries).where(
      webhookDeliveries.deliveryId.eq(deliveryId)
    ).limit(1);

    if (existingDelivery.length > 0) {
      // Already processed — return success without re-enqueuing
      return res.status(200).json({
        data: {
          deliveryId,
          alreadyProcessed: true,
        },
        message: "Webhook delivery already processed",
      });
    }

    // 3. Parse event — GitHub sends the event type in the X-GitHub-Event header
    const parsedEvent = verification.event as WebhookEventType;

    if (!allowedEvents.includes(parsedEvent)) {
      // Event type not in allowlist — ignore but still record the delivery
      await db.insert(webhookDeliveries).values({
        deliveryId,
        event: parsedEvent,
        status: "ignored",
        deliveredAt: new Date(),
      }).onConflictDoNothing();

      return res.status(200).json({
        data: {
          deliveryId,
          event: parsedEvent,
          alreadyProcessed: false,
          ignored: true,
        },
        message: "Event type not in allowlist, ignored",
      });
    }

    // 4. Parse the payload
    let payload: any;
    try {
      payload = JSON.parse(verification.body);
    } catch {
      return res.status(400).json({
        error: {
          code: "invalid_payload",
          message: "Failed to parse webhook payload JSON",
          correlationId: req.correlationId,
        },
      });
    }

    // 5. Process the event based on type
    const result = await processGithubEvent(parsedEvent, payload, verification);

    // 6. Record the delivery as processed
    await db.insert(webhookDeliveries).values({
      deliveryId,
      event: parsedEvent,
      status: "processed",
      deliveredAt: new Date(),
      ...(result && { subjectId: result.subjectId, subjectType: result.subjectType }),
    }).onConflictDoNothing();

    return res.status(200).json({
      data: {
        deliveryId,
        event: parsedEvent,
        alreadyProcessed: false,
        processed: true,
        ...(result && { subjectId: result.subjectId, subjectType: result.subjectType }),
      },
      message: "Webhook event processed successfully",
    });
  } catch (error) {
    console.error("[Webhooks] Error handling GitHub webhook:", error);
    return res.status(500).json({
      error: {
        code: "internal_error",
        message: "Failed to handle webhook",
        correlationId: req.correlationId,
        details: error instanceof Error ? { message: error.message } : undefined,
      },
    });
  }
}

/**
 * Verify GitHub webhook signature
 * 
 * - Computes HMAC-SHA256 of the raw request body using the webhook secret
 * - Compares against the X-Hub-Signature-256 header using constant-time comparison
 * - Returns the verified event, signature, and delivery ID
 */
function verifyGithubWebhook(req: Request): {
  verified: boolean;
  event: string;
  signature: string;
  deliveryId: string;
} {
  const secret = process.env.GITHUB_WEBHOOK_SECRET || "";

  if (!secret) {
    return { verified: false, event: "", signature: "", deliveryId: "" };
  }

  const body = req.rawBody || Buffer.from(req.body as string).toString("utf-8");
  const signatureHeader = req.headers["x-hub-signature-256"] as string | undefined;
  const deliveryId = req.headers["x-github-delivery"] as string | undefined;

  if (!signatureHeader || !deliveryId) {
    return { verified: false, event: "", signature: "", deliveryId: "" };
  }

  // Compute HMAC-SHA256
  const computedSignature = hmacSha256(body, secret);

  // Constant-time comparison
  const isValid = crypto.timingSafeEqual(
    Buffer.from(computedSignature, "hex"),
    Buffer.from(signatureHeader, "hex")
  );

  const event = req.headers["x-github-event"] as string | undefined || "";

  return {
    verified: isValid === 1,
    event,
    signature: signatureHeader,
    deliveryId: deliveryId || "",
  };
}

/**
 * Process a GitHub event based on its type
 */
async function processGithubEvent(
  event: WebhookEventType,
  payload: any,
  verification: { deliveryId: string }
): Promise<{ subjectId?: string; subjectType?: string } | null> {
  switch (event) {
    case "push": {
      return await processPushEvent(payload);
    }
    case "pull_request": {
      return await processPullRequestEvent(payload);
    }
    case "issues": {
      return await processIssuesEvent(payload);
    }
    default:
      return null;
  }
}

/**
 * Process a push event
 */
async function processPushEvent(payload: any): Promise<{ subjectId?: string; subjectType?: string } | null> {
  const { repository, head_commit, sender } = payload;

  if (!repository) {
    return null;
  }

  // Get or create the repository
  const repo = await db.select().from(repositories).where(
    db.eq(repositories.githubId, repository.id)
  ).limit(1);

  if (repo.length === 0) {
    // Create new repository record
    const org = payload.organization || {};
    await db.insert(repositories).values({
      orgId: org.id || "",
      installationId: repository.id,
      githubId: repository.id,
      owner: repository.owner.name,
      name: repository.name,
      fullName: repository.full_name,
      defaultBranch: repository.default_branch,
      private: repository.private,
      archived: repository.archived,
      settings: {},
      syncStatus: "idle",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  } else {
    // Update sync cursor for backfill
    await db.update(repositories).set({
      syncCursor: payload.head_commit?.id,
      lastSyncAt: new Date(),
      syncStatus: "pending",
      updatedAt: new Date(),
    }).where(db.eq(repositories.githubId, repository.id));
  }

  // Record audit event for repository sync
  const senderId = sender?.id || 0;
  await db.insert(auditEvents).values({
    orgId: repo[0]?.orgId || "",
    actorType: "github",
    actorId: senderId,
    action: "repo_sync",
    subjectType: "repository",
    subjectId: repository.id,
    correlationId: req.correlationId,
    metadata: {
      repositoryName: repository.full_name,
      branch: payload.head_commit?.branch,
      commit: payload.head_commit?.id,
    },
  });

  return {
    subjectId: repository.id.toString(),
    subjectType: "repository",
  };
}

/**
 * Process a pull request event
 */
async function processPullRequestEvent(payload: any): Promise<{ subjectId?: string; subjectType?: string } | null> {
  const { action, number, repository, pull_request, sender } = payload;

  if (!repository || !number) {
    return null;
  }

  // Get or create the repository
  const repo = await db.select().from(repositories).where(
    db.eq(repositories.githubId, repository.id)
  ).limit(1);

  if (repo.length === 0) {
    const org = payload.organization || {};
    await db.insert(repositories).values({
      orgId: org.id || "",
      installationId: repository.id,
      githubId: number,
      owner: repository.owner.name,
      name: repository.name,
      fullName: repository.full_name,
      defaultBranch: repository.default_branch,
      private: repository.private,
      archived: repository.archived,
      settings: {},
      syncStatus: "idle",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  // Get or create the pull request
  const pr = await db.select().from(pullRequests).where(
    db.eq(pullRequests.githubId, number)
  ).limit(1);

  if (pr.length === 0) {
    await db.insert(pullRequests).values({
      id: crypto.randomUUID(),
      repositoryId: repo[0]?.id || crypto.randomUUID(),
      githubId: number,
      title: pull_request.title,
      body: pull_request.body,
      state: pull_request.state,
      draft: pull_request.draft || false,
      authorLogin: pull_request.user.login,
      authorAgentInstanceId: null,
      headBranch: pull_request.head.ref,
      headSha: pull_request.head.sha,
      baseBranch: pull_request.base.ref,
      baseSha: pull_request.base.sha,
      mergeability: "unknown",
      mergeState: "blocked",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  } else {
    // Update PR state if needed
    await db.update(pullRequests).set({
      state: pull_request.state,
      draft: pull_request.draft || false,
      headSha: pull_request.head.sha,
      updatedAt: new Date(),
    }).where(db.eq(pullRequests.githubId, number));
  }

  // Record audit event for PR activity
  const senderId = sender?.id || 0;
  const prAction = payload.action || 'opened';
  await db.insert(auditEvents).values({
    orgId: repo[0]?.orgId || "",
    actorType: "github",
    actorId: senderId,
    action: prAction,
    subjectType: "pull_request",
    subjectId: number,
    correlationId: req.correlationId,
    metadata: {
      prNumber: number,
      prTitle: pull_request.title,
      state: pull_request.state,
    },
  });

  return {
    subjectId: pull_request.id.toString(),
    subjectType: "pull_request",
  };
}

/**
 * Process an issues event
 */
async function processIssuesEvent(payload: any): Promise<{ subjectId?: string; subjectType?: string } | null> {
  const { action, issue, repository } = payload;

  if (!issue || !repository) {
    return null;
  }

  // Get or create the repository
  const repo = await db.select().from(repositories).where(
    db.eq(repositories.githubId, repository.id)
  ).limit(1);

  if (repo.length === 0) {
    const org = payload.organization || {};
    await db.insert(repositories).values({
      orgId: org.id || "",
      installationId: repository.id,
      githubId: issue.id,
      owner: repository.owner.name,
      name: repository.name,
      fullName: repository.full_name,
      defaultBranch: repository.default_branch,
      private: repository.private,
      archived: repository.archived,
      settings: {},
      syncStatus: "idle",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  // Record audit event for issue activity
  const senderId = issue?.sender?.id || 0;
  await db.insert(auditEvents).values({
    orgId: repo[0]?.orgId || "",
    actorType: "github",
    actorId: senderId,
    action: payload.action || 'opened',
    subjectType: "issue",
    subjectId: issue.id,
    correlationId: req.correlationId,
    metadata: {
      issueNumber: issue.number,
      issueTitle: issue.title,
      state: issue.state,
    },
  });

  return {
    subjectId: issue.id.toString(),
    subjectType: "issue",
  };
}

// ============================================================
// Export
// ============================================================

export { handleGitHubWebhook, verifyGithubWebhook, processGithubEvent };