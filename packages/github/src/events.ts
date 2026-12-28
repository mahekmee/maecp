/**
 * Defensive GitHub webhook payload normalization.
 *
 * Webhook payloads are untrusted hints (technical.md §10.2). We parse only the
 * small, stable subset MAECP needs to route and audit events, and we reject
 * malformed payloads before any side effect. Canonical state must be fetched
 * from the GitHub API when a decision depends on it.
 */

import { z } from "zod";
import type { GitHubWebhookEvent } from "./webhooks";

const NonEmptyString = z.string().min(1).max(512);
const SafeString = z.string().max(4096);
const IsoDateString = z.string().datetime({ offset: true }).or(z.string().datetime());

const ActorSchema = z
  .object({
    id: z.number().int().positive(),
    login: z.string().min(1).max(256),
    type: z.string().min(1).max(64).optional(),
  })
  .passthrough();

const RepositorySchema = z
  .object({
    id: z.number().int().positive(),
    name: NonEmptyString,
    full_name: NonEmptyString,
    private: z.boolean(),
    default_branch: z.string().min(1).max(256).optional(),
    html_url: z.string().url().optional(),
    owner: z
      .object({
        id: z.number().int().positive().optional(),
        login: NonEmptyString,
        type: z.string().min(1).max(64).optional(),
      })
      .passthrough(),
  })
  .passthrough();

const InstallationSchema = z
  .object({
    id: z.number().int().positive(),
  })
  .passthrough()
  .optional();

const RefSchema = z
  .object({
    ref: NonEmptyString,
    sha: z.string().min(1).max(128),
    repo: z
      .object({
        id: z.number().int().positive(),
        full_name: NonEmptyString,
      })
      .passthrough(),
  })
  .passthrough();

const PullRequestSchema = z
  .object({
    id: z.number().int().positive(),
    number: z.number().int().positive(),
    title: SafeString,
    state: z.enum(["open", "closed"]),
    draft: z.boolean().optional(),
    merged: z.boolean().optional(),
    merged_at: IsoDateString.nullable().optional(),
    html_url: z.string().url().optional(),
    user: ActorSchema.optional(),
    head: RefSchema,
    base: RefSchema,
    updated_at: IsoDateString.optional(),
  })
  .passthrough();

const IssueSchema = z
  .object({
    id: z.number().int().positive(),
    number: z.number().int().positive(),
    title: SafeString,
    state: z.enum(["open", "closed"]),
    html_url: z.string().url().optional(),
    pull_request: z.unknown().optional(),
    user: ActorSchema.optional(),
    updated_at: IsoDateString.optional(),
  })
  .passthrough();

const CommentSchema = z
  .object({
    id: z.number().int().positive(),
    body: SafeString.optional(),
    user: ActorSchema.optional(),
    updated_at: IsoDateString.optional(),
  })
  .passthrough();

const ReviewSchema = z
  .object({
    id: z.number().int().positive(),
    state: z.string().min(1).max(64),
    body: SafeString.nullable().optional(),
    user: ActorSchema.optional(),
    submitted_at: IsoDateString.nullable().optional(),
  })
  .passthrough();

const PushSchema = z.object({
  ref: NonEmptyString,
  before: z.string().min(1).max(128),
  after: z.string().min(1).max(128),
  created: z.boolean().optional(),
  deleted: z.boolean().optional(),
  forced: z.boolean().optional(),
  compare: z.string().url().optional(),
  repository: RepositorySchema,
  installation: InstallationSchema,
  sender: ActorSchema,
});

const PullRequestEventSchema = z.object({
  action: z.string().min(1).max(64),
  number: z.number().int().positive(),
  pull_request: PullRequestSchema,
  repository: RepositorySchema,
  installation: InstallationSchema,
  sender: ActorSchema,
});

const PullRequestReviewEventSchema = z.object({
  action: z.string().min(1).max(64),
  review: ReviewSchema,
  pull_request: PullRequestSchema.pick({ id: true, number: true, title: true, state: true, html_url: true, user: true, updated_at: true, head: true, base: true }).passthrough(),
  repository: RepositorySchema,
  installation: InstallationSchema,
  sender: ActorSchema,
});

const PullRequestReviewCommentEventSchema = z.object({
  action: z.string().min(1).max(64),
  comment: CommentSchema,
  pull_request: PullRequestSchema.pick({ id: true, number: true, title: true, state: true, html_url: true, user: true, updated_at: true, head: true, base: true }).passthrough(),
  repository: RepositorySchema,
  installation: InstallationSchema,
  sender: ActorSchema,
});

const IssuesEventSchema = z.object({
  action: z.string().min(1).max(64),
  issue: IssueSchema,
  repository: RepositorySchema,
  installation: InstallationSchema,
  sender: ActorSchema,
});

const IssueCommentEventSchema = z.object({
  action: z.string().min(1).max(64),
  issue: IssueSchema,
  comment: CommentSchema,
  repository: RepositorySchema,
  installation: InstallationSchema,
  sender: ActorSchema,
});

export type NormalizedGitHubEvent =
  | {
      event: "push";
      action: null;
      deliveryId: string;
      installationId: number | null;
      repositoryId: number;
      repositoryFullName: string;
      repositoryPrivate: boolean;
      defaultBranch: string | null;
      senderLogin: string;
      ref: string;
      before: string;
      after: string;
      deleted: boolean;
      forced: boolean;
    }
  | {
      event: "pull_request";
      action: string;
      deliveryId: string;
      installationId: number | null;
      repositoryId: number;
      repositoryFullName: string;
      repositoryPrivate: boolean;
      defaultBranch: string | null;
      senderLogin: string;
      pullRequestId: number;
      pullRequestNumber: number;
      pullRequestTitle: string;
      pullRequestState: "open" | "closed";
      draft: boolean;
      merged: boolean;
      baseRef: string;
      headRef: string;
      headSha: string;
      headRepositoryId: number;
      baseRepositoryId: number;
    }
  | {
      event: "pull_request_review";
      action: string;
      deliveryId: string;
      installationId: number | null;
      repositoryId: number;
      repositoryFullName: string;
      repositoryPrivate: boolean;
      defaultBranch: string | null;
      senderLogin: string;
      pullRequestId: number;
      pullRequestNumber: number;
      reviewId: number;
      reviewState: string;
      headSha: string;
    }
  | {
      event: "pull_request_review_comment";
      action: string;
      deliveryId: string;
      installationId: number | null;
      repositoryId: number;
      repositoryFullName: string;
      repositoryPrivate: boolean;
      defaultBranch: string | null;
      senderLogin: string;
      pullRequestId: number;
      pullRequestNumber: number;
      commentId: number;
      headSha: string;
    }
  | {
      event: "issues";
      action: string;
      deliveryId: string;
      installationId: number | null;
      repositoryId: number;
      repositoryFullName: string;
      repositoryPrivate: boolean;
      defaultBranch: string | null;
      senderLogin: string;
      issueId: number;
      issueNumber: number;
      issueTitle: string;
      issueState: "open" | "closed";
      isPullRequest: boolean;
    }
  | {
      event: "issue_comment";
      action: string;
      deliveryId: string;
      installationId: number | null;
      repositoryId: number;
      repositoryFullName: string;
      repositoryPrivate: boolean;
      defaultBranch: string | null;
      senderLogin: string;
      issueId: number;
      issueNumber: number;
      commentId: number;
      isPullRequest: boolean;
    };

export type ParseWebhookPayloadResult =
  | { ok: true; value: NormalizedGitHubEvent }
  | { ok: false; code: "invalid_json" | "invalid_payload" | "unsupported_event"; message: string };

function parseJson(rawBody: Uint8Array): unknown | null {
  try {
    const text = Buffer.from(rawBody).toString("utf8");
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function base<T extends GitHubWebhookEvent>(event: T, deliveryId: string, repo: z.infer<typeof RepositorySchema>, installation: z.infer<typeof InstallationSchema>, sender: z.infer<typeof ActorSchema>) {
  return {
    event,
    deliveryId,
    installationId: installation?.id ?? null,
    repositoryId: repo.id,
    repositoryFullName: repo.full_name,
    repositoryPrivate: repo.private,
    defaultBranch: repo.default_branch ?? null,
    senderLogin: sender.login,
  };
}

export function parseGitHubWebhookPayload(
  event: string,
  deliveryId: string,
  rawBody: Uint8Array,
): ParseWebhookPayloadResult {
  const json = parseJson(rawBody);
  if (json === null) {
    return { ok: false, code: "invalid_json", message: "Webhook payload is not valid JSON." };
  }

  switch (event) {
    case "push": {
      const parsed = PushSchema.safeParse(json);
      if (!parsed.success) {
        return { ok: false, code: "invalid_payload", message: "Push webhook payload is malformed." };
      }
      return {
        ok: true,
        value: {
          ...base("push", deliveryId, parsed.data.repository, parsed.data.installation, parsed.data.sender),
          action: null,
          ref: parsed.data.ref,
          before: parsed.data.before,
          after: parsed.data.after,
          deleted: parsed.data.deleted ?? false,
          forced: parsed.data.forced ?? false,
        },
      };
    }
    case "pull_request": {
      const parsed = PullRequestEventSchema.safeParse(json);
      if (!parsed.success) {
        return { ok: false, code: "invalid_payload", message: "Pull request webhook payload is malformed." };
      }
      // Fork PRs are allowed as events; both base and head repository IDs are preserved explicitly.
      return {
        ok: true,
        value: {
          ...base("pull_request", deliveryId, parsed.data.repository, parsed.data.installation, parsed.data.sender),
          action: parsed.data.action,
          pullRequestId: parsed.data.pull_request.id,
          pullRequestNumber: parsed.data.pull_request.number,
          pullRequestTitle: parsed.data.pull_request.title,
          pullRequestState: parsed.data.pull_request.state,
          draft: parsed.data.pull_request.draft ?? false,
          merged: parsed.data.pull_request.merged ?? false,
          baseRef: parsed.data.pull_request.base.ref,
          headRef: parsed.data.pull_request.head.ref,
          headSha: parsed.data.pull_request.head.sha,
          headRepositoryId: parsed.data.pull_request.head.repo.id,
          baseRepositoryId: parsed.data.pull_request.base.repo.id,
        },
      };
    }
    case "pull_request_review": {
      const parsed = PullRequestReviewEventSchema.safeParse(json);
      if (!parsed.success) {
        return { ok: false, code: "invalid_payload", message: "Pull request review webhook payload is malformed." };
      }
      return {
        ok: true,
        value: {
          ...base("pull_request_review", deliveryId, parsed.data.repository, parsed.data.installation, parsed.data.sender),
          action: parsed.data.action,
          pullRequestId: parsed.data.pull_request.id,
          pullRequestNumber: parsed.data.pull_request.number,
          reviewId: parsed.data.review.id,
          reviewState: parsed.data.review.state,
          headSha: parsed.data.pull_request.head.sha,
        },
      };
    }
    case "pull_request_review_comment": {
      const parsed = PullRequestReviewCommentEventSchema.safeParse(json);
      if (!parsed.success) {
        return { ok: false, code: "invalid_payload", message: "Pull request review comment webhook payload is malformed." };
      }
      return {
        ok: true,
        value: {
          ...base("pull_request_review_comment", deliveryId, parsed.data.repository, parsed.data.installation, parsed.data.sender),
          action: parsed.data.action,
          pullRequestId: parsed.data.pull_request.id,
          pullRequestNumber: parsed.data.pull_request.number,
          commentId: parsed.data.comment.id,
          headSha: parsed.data.pull_request.head.sha,
        },
      };
    }
    case "issues": {
      const parsed = IssuesEventSchema.safeParse(json);
      if (!parsed.success) {
        return { ok: false, code: "invalid_payload", message: "Issues webhook payload is malformed." };
      }
      return {
        ok: true,
        value: {
          ...base("issues", deliveryId, parsed.data.repository, parsed.data.installation, parsed.data.sender),
          action: parsed.data.action,
          issueId: parsed.data.issue.id,
          issueNumber: parsed.data.issue.number,
          issueTitle: parsed.data.issue.title,
          issueState: parsed.data.issue.state,
          isPullRequest: parsed.data.issue.pull_request !== undefined,
        },
      };
    }
    case "issue_comment": {
      const parsed = IssueCommentEventSchema.safeParse(json);
      if (!parsed.success) {
        return { ok: false, code: "invalid_payload", message: "Issue comment webhook payload is malformed." };
      }
      return {
        ok: true,
        value: {
          ...base("issue_comment", deliveryId, parsed.data.repository, parsed.data.installation, parsed.data.sender),
          action: parsed.data.action,
          issueId: parsed.data.issue.id,
          issueNumber: parsed.data.issue.number,
          commentId: parsed.data.comment.id,
          isPullRequest: parsed.data.issue.pull_request !== undefined,
        },
      };
    }
    default:
      return { ok: false, code: "unsupported_event", message: "Webhook event is not supported." };
  }
}

export function redactWebhookPayloadForStorage(payload: NormalizedGitHubEvent): Record<string, unknown> {
  // Normalized payload already contains only stable metadata fields (no bodies/tokens).
  return { ...payload };
}
