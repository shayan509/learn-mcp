-- Migration 014: Stockroom Inventory Capstone (3NF + Forced RLS)

CREATE TABLE IF NOT EXISTS suppliers (
  org_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  name TEXT NOT NULL,
  lead_time_days INT NOT NULL DEFAULT 3,
  terms_text TEXT NOT NULL DEFAULT 'Net 30',
  PRIMARY KEY (org_id, supplier_id)
);

CREATE TABLE IF NOT EXISTS inv_products (
  org_id TEXT NOT NULL,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  stock_qty INT NOT NULL DEFAULT 0,
  reorder_level INT NOT NULL DEFAULT 10,
  unit_cost NUMERIC(10, 2) NOT NULL DEFAULT 0,
  PRIMARY KEY (org_id, sku),
  FOREIGN KEY (org_id, supplier_id) REFERENCES suppliers (org_id, supplier_id)
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  org_id TEXT NOT NULL,
  po_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_approval' CHECK (status IN ('draft', 'pending_approval', 'approved', 'received', 'cancelled')),
  total_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
  created_by_user_id TEXT NOT NULL,
  approved_by_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (org_id, po_id),
  FOREIGN KEY (org_id, supplier_id) REFERENCES suppliers (org_id, supplier_id)
);

CREATE TABLE IF NOT EXISTS po_items (
  org_id TEXT NOT NULL,
  po_id TEXT NOT NULL,
  line_number INT NOT NULL,
  sku TEXT NOT NULL,
  quantity INT NOT NULL,
  unit_cost NUMERIC(10, 2) NOT NULL,
  PRIMARY KEY (org_id, po_id, line_number),
  FOREIGN KEY (org_id, po_id) REFERENCES purchase_orders (org_id, po_id) ON DELETE CASCADE
);

GRANT SELECT, INSERT, UPDATE, DELETE ON suppliers, inv_products, purchase_orders, po_items TO mcp_connector;
REVOKE TRUNCATE ON suppliers, inv_products, purchase_orders, po_items FROM PUBLIC, mcp_connector;

ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE suppliers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS org_isolation ON suppliers;
CREATE POLICY org_isolation ON suppliers
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE inv_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE inv_products FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS org_isolation ON inv_products;
CREATE POLICY org_isolation ON inv_products
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_orders FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS org_isolation ON purchase_orders;
CREATE POLICY org_isolation ON purchase_orders
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE po_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE po_items FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS org_isolation ON po_items;
CREATE POLICY org_isolation ON po_items
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
