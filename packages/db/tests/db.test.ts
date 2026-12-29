import { describe, expect, it } from "vitest";
import { getTableConfig } from "drizzle-orm/pg-core";
import {
  auditEvents,
  schema,
  tasks,
  webhookDeliveries,
  type Database,
} from "../src/index";
import {
  createWebhookDeliveryStore,
  type WebhookDeliveryBackend,
} from "../src/webhookStore";

describe("database schema", () => {
  it("exports all tables in the schema map with unique names", () => {
    const entries = Object.entries(schema);
    expect(entries.length).toBeGreaterThan(40);
    const names = Object.values(schema).map((table) => getTableConfig(table).name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain("tasks");
    expect(names).toContain("webhook_deliveries");
    expect(names).toContain("audit_events");
  });

  it("keeps the webhook delivery ID unique for deduplication", () => {
    const config = getTableConfig(webhookDeliveries);
    expect(config.columns.find((c) => c.name === "delivery_id")?.isUnique).toBe(true);
    expect(config.columns.find((c) => c.name === "payload_hash")?.notNull).toBe(true);
  });

  it("keeps audit actor/subject identifiers as text for GitHub numeric IDs", () => {
    const config = getTableConfig(auditEvents);
    expect(config.columns.find((c) => c.name === "actor_id")?.dataType).toBe("string");
    expect(config.columns.find((c) => c.name === "subject_id")?.dataType).toBe("string");
  });

  it("declares task tenant isolation and optimistic version", () => {
    const config = getTableConfig(tasks);
    expect(config.columns.find((c) => c.name === "org_id")?.notNull).toBe(true);
    expect(config.columns.find((c) => c.name === "version")?.dataType).toBe("number");
  });
});

function createMemoryBackend(): WebhookDeliveryBackend & {
  rows: Map<string, { event: string; action: string | null; status: string }>;
} {
  const rows = new Map<string, { event: string; action: string | null; status: string }>();
  return {
    rows,
    async insertIfAbsent(input) {
      if (rows.has(input.deliveryId)) return false;
      rows.set(input.deliveryId, { event: input.event, action: input.action, status: "processing" });
      return true;
    },
    async findByDeliveryId(deliveryId) {
      const row = rows.get(deliveryId);
      return row
        ? { deliveryId, event: row.event, action: row.action, status: row.status as never }
        : null;
    },
    async updateState(deliveryId, update) {
      const row = rows.get(deliveryId);
      if (row) row.status = update.status;
    },
  };
}

describe("webhook delivery store kernel", () => {
  const claim = {
    deliveryId: "delivery-1",
    event: "pull_request",
    action: "opened",
    payloadHash: "a".repeat(64),
  };

  it("claims a new delivery once and reports subsequent attempts as duplicates", async () => {
    const backend = createMemoryBackend();
    const store = createWebhookDeliveryStore(backend);

    const first = await store.claim(claim);
    expect(first).toEqual({ state: "claimed" });
    const second = await store.claim(claim);
    expect(second.state).toBe("duplicate");
    if (second.state === "duplicate") {
      expect(second.record).toMatchObject({
        deliveryId: "delivery-1",
        event: "pull_request",
        action: "opened",
        status: "processing",
        payloadHash: claim.payloadHash,
      });
    }
  });

  it("records processed, ignored, and failed terminal states", async () => {
    const backend = createMemoryBackend();
    const store = createWebhookDeliveryStore(backend);
    await store.claim(claim);
    await store.markProcessed(claim.deliveryId);
    expect(backend.rows.get(claim.deliveryId)?.status).toBe("processed");

    await store.claim({ ...claim, deliveryId: "delivery-2" });
    await store.markIgnored("delivery-2", "action_not_allowlisted");
    expect(backend.rows.get("delivery-2")?.status).toBe("ignored");

    await store.claim({ ...claim, deliveryId: "delivery-3" });
    await store.markFailed("delivery-3", {
      code: "processing_failed",
      message: "token ghp_abcdefghijklmnopqrstuvwxyz0123456789 leaked",
    });
    expect(backend.rows.get("delivery-3")?.status).toBe("failed");
  });

  it("throws if a failed insert is not backed by an existing delivery row", async () => {
    const store = createWebhookDeliveryStore({
      ...createMemoryBackend(),
      insertIfAbsent: async () => false,
    });
    await expect(store.claim(claim)).rejects.toThrow("Delivery claim conflict");
  });
});

// Typecheck-only reference: verifies the exported Database type is usable.
export type _DbTypeCheck = Database;
