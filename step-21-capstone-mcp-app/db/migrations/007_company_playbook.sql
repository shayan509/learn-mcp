-- Migration 007: Per-company playbook settings for Skills over MCP (with Forced RLS)

CREATE TABLE IF NOT EXISTS company_playbook (
  org_id TEXT PRIMARY KEY,
  sales_target TEXT NOT NULL DEFAULT '10,000/month',
  product_terms TEXT NOT NULL DEFAULT 'Standard Net-30',
  signoff_steps TEXT NOT NULL DEFAULT 'Manager approval for >15% discount',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON company_playbook TO mcp_connector;
REVOKE TRUNCATE ON company_playbook FROM PUBLIC, mcp_connector;

ALTER TABLE company_playbook ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_playbook FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON company_playbook;
CREATE POLICY tenant_isolation ON company_playbook
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
