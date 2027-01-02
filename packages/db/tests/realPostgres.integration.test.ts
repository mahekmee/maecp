import { beforeAll, afterAll, describe, expect, it } from "vitest";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { PolicyConfigSchema } from "@maecp/policy";
import { createDrizzleWebhookDeliveryBackend, createWebhookDeliveryStore } from "@maecp/db/webhookStore";
import { createDrizzleGovernanceBackend, createGovernanceStore } from "@maecp/db/governanceStore";

// Real PostgreSQL integration proof for Drizzle backends.
// Skipped unless MAECP_TEST_DATABASE_URL is set to a migrated MAECP database.
// Example (disposable local PG): apply 001 + 002 migrations, then run with
// MAECP_TEST_DATABASE_URL=postgres://postgres@127.0.0.1:55432/maecp_verify

const url = process.env.MAECP_TEST_DATABASE_URL;
const run = !!url;

describe.runIf(run)("real PostgreSQL (Drizzle runtime)", () => {
  let pool: pg.Pool;
  let db: ReturnType<typeof drizzle>;

  beforeAll(async () => {
    pool = new pg.Pool({ connectionString: url });
    db = drizzle(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("webhook store: claim once, dedupe duplicate delivery_id, mark processed", async () => {
    const backend = createDrizzleWebhookDeliveryBackend(db as any);
    const store = createWebhookDeliveryStore(backend);
    const deliveryId = `del-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const claim = { deliveryId, event: "pull_request", action: "opened", payloadHash: "d".repeat(64) };

    const first = await store.claim(claim);
    const second = await store.claim(claim);

    expect(first).toEqual({ state: "claimed" });
    expect(second.state).toBe("duplicate");
    if (second.state === "duplicate") {
      expect(second.record.deliveryId).toBe(deliveryId);
      expect(second.record.status).toBe("processing");
    }

    await store.markProcessed(deliveryId);
    const row = await backend.findByDeliveryId(deliveryId);
    expect(row?.status).toBe("processed");
  });

  it("governance store: activate policy, approve, atomic consume (Drizzle backend)", async () => {
    const backend = createDrizzleGovernanceBackend(db as any);
    const auditEvents: unknown[] = [];
    const store = createGovernanceStore(backend, { append: async (e) => { auditEvents.push(e); } });

    const org = (await pool.query(
      "insert into organizations(name,slug) values($1,$2) returning id",
      ["Runtime", `runtime-${Date.now()}-${Math.random().toString(16).slice(2)}`],
    )).rows[0].id as string;
    const user = (await pool.query(
      "insert into users(email,display_name,role) values($1,$2,$3) returning id",
      [`admin-${Date.now()}@example.test`, "Admin", "admin"],
    )).rows[0].id as string;

    const now = new Date("2026-12-31T12:00:00.000Z");
    const actor = { kind: "user" as const, id: user, role: "admin" as const }; // activated_by is UUID FK in real PG
    const config = PolicyConfigSchema.parse({ version: "2026-12-31", autonomyLevel: 2 });

    const activated = await store.activatePolicy({ orgId: org, version: "2026-12-31", config, actor, now });
    expect(activated.ok).toBe(true);

    const requested = await store.requestApproval({
      orgId: org,
      id: `apr-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      action: "github.pr.create",
      subjectId: "acme/web",
      revision: "abc123",
      requestedById: "agent-1",
      requestedByKind: "agent",
      ttlMs: 3_600_000,
      now,
    });
    expect(requested.ok).toBe(true);
    if (!requested.ok) throw new Error(`request failed: ${requested.code}`);

    const decided = await store.decideApproval({
      orgId: org,
      approvalId: requested.value.id,
      decision: "approved",
      actor,
      now: new Date(now.getTime() + 1_000),
    });
    expect(decided.ok).toBe(true);

    const binding = {
      action: "github.pr.create" as const,
      subjectId: "acme/web",
      revision: "abc123",
      policyVersion: "2026-12-31",
    };

    const first = await store.consumeApproval({ orgId: org, approvalId: requested.value.id, binding, now: new Date(now.getTime() + 2_000) });
    const second = await store.consumeApproval({ orgId: org, approvalId: requested.value.id, binding, now: new Date(now.getTime() + 3_000) });

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(["consume_conflict", "approval_unusable"]).toContain(second.code);
    expect(auditEvents.length).toBeGreaterThan(0);
  });
});
