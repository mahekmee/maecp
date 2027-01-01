/**
 * PostgreSQL-backed WebhookDeliveryStore for @maecp/github.
 *
 * Split into a pure state-machine kernel (`createWebhookDeliveryStore`) and a
 * Drizzle adapter (`createDrizzleWebhookDeliveryBackend`). The kernel is tested
 * deterministically; the Drizzle adapter is typechecked but requires a live
 * PostgreSQL instance for integration verification.
 */

import { eq } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type {
  WebhookDeliveryRecord,
  WebhookDeliveryStatus,
  WebhookDeliveryStore,
} from "@maecp/github";
import { redactSecrets } from "@maecp/crypto";
import { repositories, webhookDeliveries, type Database } from "./index";

export type ClaimInput = {
  deliveryId: string;
  event: string;
  action: string | null;
  payloadHash: string;
};

export interface WebhookDeliveryBackend {
  insertIfAbsent(input: ClaimInput): Promise<boolean>;
  findByDeliveryId(deliveryId: string): Promise<Omit<WebhookDeliveryRecord, "payloadHash"> | null>;
  updateState(
    deliveryId: string,
    update:
      | { status: "processed"; processedAt: Date }
      | { status: "ignored"; reason: string; processedAt: Date }
      | { status: "failed"; error: { code: string; message: string }; processedAt: Date },
  ): Promise<void>;
}

function sanitizeErrorMessage(message: string): string {
  return redactSecrets(message).slice(0, 500);
}

/**
 * Pure delivery-store orchestration. Uniqueness enforcement belongs to the
 * backend (`insertIfAbsent` must be atomic) so concurrent duplicate deliveries
 * cannot both claim the same delivery ID.
 */
export function createWebhookDeliveryStore(backend: WebhookDeliveryBackend): WebhookDeliveryStore {
  return {
    async claim(input) {
      const inserted = await backend.insertIfAbsent(input);
      if (inserted) return { state: "claimed" };
      const existing = await backend.findByDeliveryId(input.deliveryId);
      if (!existing) {
        throw new Error("Delivery claim conflict: delivery absent after failed insert");
      }
      return { state: "duplicate", record: { ...existing, payloadHash: input.payloadHash } };
    },
    async markProcessed(deliveryId) {
      await backend.updateState(deliveryId, { status: "processed", processedAt: new Date() });
    },
    async markIgnored(deliveryId, reason) {
      await backend.updateState(deliveryId, {
        status: "ignored",
        reason: sanitizeErrorMessage(reason),
        processedAt: new Date(),
      });
    },
    async markFailed(deliveryId, error) {
      await backend.updateState(deliveryId, {
        status: "failed",
        error: { code: error.code, message: sanitizeErrorMessage(error.message) },
        processedAt: new Date(),
      });
    },
  };
}

/**
 * Resolve the owning tenant from a registered GitHub repository ID.
 * Returns null when the repository is unknown; callers must fail closed rather
 * than deriving tenant identity from an untrusted webhook payload.
 */
export function createRepositoryOrgResolver(
  db: NodePgDatabase<Record<string, never>> | Database,
): (repositoryId: number) => Promise<string | null> {
  return async (repositoryId) => {
    const rows = await db
      .select({ orgId: repositories.orgId })
      .from(repositories)
      .where(eq(repositories.githubId, repositoryId))
      .limit(1);
    return rows[0]?.orgId ?? null;
  };
}

const STATUS_VALUES: ReadonlySet<string> = new Set<WebhookDeliveryStatus>([
  "accepted", "processing", "processed", "ignored", "failed",
]);

function toRecord(row: {
  deliveryId: string;
  event: string;
  action: string | null;
  status: string;
}): Omit<WebhookDeliveryRecord, "payloadHash"> {
  return {
    deliveryId: row.deliveryId,
    event: row.event,
    action: row.action,
    status: STATUS_VALUES.has(row.status) ? (row.status as WebhookDeliveryStatus) : "failed",
  };
}

/**
 * Drizzle/PostgreSQL adapter. Requires the unique constraint on
 * `webhook_deliveries.delivery_id` for atomic duplicate detection.
 */
export function createDrizzleWebhookDeliveryBackend(
  db: NodePgDatabase<Record<string, never>> | Database,
): WebhookDeliveryBackend {
  return {
    async insertIfAbsent(input) {
      const inserted = await db
        .insert(webhookDeliveries)
        .values({
          deliveryId: input.deliveryId,
          event: input.event,
          action: input.action,
          payloadHash: input.payloadHash,
          status: "processing",
        })
        .onConflictDoNothing({ target: webhookDeliveries.deliveryId })
        .returning({ deliveryId: webhookDeliveries.deliveryId });
      return inserted.length === 1;
    },
    async findByDeliveryId(deliveryId) {
      const rows = await db
        .select({
          deliveryId: webhookDeliveries.deliveryId,
          event: webhookDeliveries.event,
          action: webhookDeliveries.action,
          status: webhookDeliveries.status,
        })
        .from(webhookDeliveries)
        .where(eq(webhookDeliveries.deliveryId, deliveryId))
        .limit(1);
      return rows[0] ? toRecord(rows[0]) : null;
    },
    async updateState(deliveryId, update) {
      if (update.status === "processed") {
        await db
          .update(webhookDeliveries)
          .set({ status: "processed", processedAt: update.processedAt })
          .where(eq(webhookDeliveries.deliveryId, deliveryId));
      } else if (update.status === "ignored") {
        await db
          .update(webhookDeliveries)
          .set({ status: "ignored", ignoreReason: update.reason, processedAt: update.processedAt })
          .where(eq(webhookDeliveries.deliveryId, deliveryId));
      } else {
        await db
          .update(webhookDeliveries)
          .set({ status: "failed", error: update.error, processedAt: update.processedAt })
          .where(eq(webhookDeliveries.deliveryId, deliveryId));
      }
    },
  };
}
