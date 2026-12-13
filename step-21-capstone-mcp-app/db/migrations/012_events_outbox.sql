-- Migration 012: Transactional event outbox and per-company event subscriptions (Forced RLS)

CREATE TABLE IF NOT EXISTS event_outbox (
  org_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload_json JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at TIMESTAMPTZ,
  PRIMARY KEY (org_id, event_id)
);

CREATE TABLE IF NOT EXISTS event_subscriptions (
  org_id TEXT NOT NULL,
  subscription_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  event_types TEXT[] NOT NULL,
  delivery_mode TEXT NOT NULL CHECK (delivery_mode IN ('poll', 'webhook')),
  webhook_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (org_id, subscription_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON event_outbox, event_subscriptions TO mcp_connector;
REVOKE TRUNCATE ON event_outbox, event_subscriptions FROM PUBLIC, mcp_connector;

ALTER TABLE event_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_outbox FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS org_isolation ON event_outbox;
CREATE POLICY org_isolation ON event_outbox
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE event_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE event_subscriptions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS org_isolation ON event_subscriptions;
CREATE POLICY org_isolation ON event_subscriptions
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
