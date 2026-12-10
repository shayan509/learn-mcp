-- Migration 009: Durable year-end sales reports (with Forced RLS)

CREATE TABLE IF NOT EXISTS reports (
  org_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  year INT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'waiting_approval', 'published', 'refused', 'failed')),
  current_step TEXT NOT NULL DEFAULT 'queued',
  summary_json JSONB,
  approved_by_user_id TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (org_id, run_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON reports TO mcp_connector;
REVOKE TRUNCATE ON reports FROM PUBLIC, mcp_connector;

ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS org_isolation ON reports;
CREATE POLICY org_isolation ON reports
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
