-- Migration 010: Fix reports RLS policy to use app.tenant_id

DROP POLICY IF EXISTS org_isolation ON reports;
CREATE POLICY org_isolation ON reports
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
