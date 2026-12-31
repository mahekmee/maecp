import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("governance migration (SQL artifact, not applied)", () => {
  it("contains the governance tables and required uniqueness/lookup constraints", () => {
    const migrationPath = path.resolve(__dirname, "../migrations/002_governance_policies_and_approvals.sql");
    const sql = fs.readFileSync(migrationPath, "utf8");

    expect(sql).toContain("CREATE TABLE IF NOT EXISTS organization_policies");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS approval_requests");
    expect(sql).toContain("CREATE UNIQUE INDEX IF NOT EXISTS organization_policies_org_id_version_idx");
    expect(sql).toContain("CREATE UNIQUE INDEX IF NOT EXISTS organization_policies_active_idx");
    expect(sql).toContain("CREATE INDEX IF NOT EXISTS approval_requests_status_idx");
    expect(sql).toContain("REFERENCES organizations(id) ON DELETE CASCADE");
    expect(sql).toContain("status approval_status NOT NULL DEFAULT 'pending'");
    expect(sql).toContain("expires_at TIMESTAMPTZ NOT NULL");
    // Single-active design: superseded rows hold NULL active_slot.
    expect(sql).toContain("active_slot INTEGER");
  });
});
