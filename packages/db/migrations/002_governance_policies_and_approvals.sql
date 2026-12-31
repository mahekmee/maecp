-- MAECP — Governance persistence migration
-- Adds versioned organization policies and atomic human-approval requests.
-- Expand-only. No destructive changes.
--
-- NOTE: Not applied/verified in this environment (no live PostgreSQL).
--       Validate with a real database before claiming runtime support.

DO $$ BEGIN
  CREATE TYPE approval_status AS ENUM ('pending', 'approved', 'denied', 'expired', 'revoked', 'consumed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS organization_policies (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  version TEXT NOT NULL,
  config JSONB NOT NULL,
  active_slot INTEGER,
  activated_by UUID REFERENCES users(id),
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  activated_at TIMESTAMP
);

-- One immutable version record per (org, version).
CREATE UNIQUE INDEX IF NOT EXISTS organization_policies_org_id_version_idx
  ON organization_policies (org_id, version);

-- At most one active policy per org (active_slot = 1). Superseded rows use NULL.
CREATE UNIQUE INDEX IF NOT EXISTS organization_policies_active_idx
  ON organization_policies (org_id, active_slot);

CREATE TABLE IF NOT EXISTS approval_requests (
  id TEXT PRIMARY KEY,
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  revision TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  status approval_status NOT NULL DEFAULT 'pending',
  requested_by_id TEXT NOT NULL,
  requested_by_kind TEXT NOT NULL,
  decided_by_id TEXT,
  decided_by_kind TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  reason TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS approval_requests_status_idx
  ON approval_requests (org_id, status);
