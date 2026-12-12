-- Migration 004: Least-privilege connector role & Forced Row-Level Security (RLS)
-- 1. Create mcp_connector role with NOBYPASSRLS (never created in Neon console, which adds neon_superuser/BYPASSRLS).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mcp_connector') THEN
    CREATE ROLE mcp_connector LOGIN PASSWORD 'mcp_connector_step06_pass'
      NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  ELSE
    ALTER ROLE mcp_connector WITH LOGIN NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END
$$;

-- 2. Grant least-privilege permissions (no DDL, no TRUNCATE, no SECURITY DEFINER functions)
GRANT USAGE ON SCHEMA public TO mcp_connector;
GRANT USAGE ON SCHEMA staging TO mcp_connector;

GRANT SELECT, INSERT, UPDATE, DELETE ON categories, customers, products, orders, order_items TO mcp_connector;
GRANT SELECT, INSERT ON staging.flat_sales, staging.sales_1nf TO mcp_connector;
GRANT USAGE, SELECT ON SEQUENCE staging.flat_sales_row_id_seq TO mcp_connector;

REVOKE TRUNCATE ON categories, customers, products, orders, order_items, staging.flat_sales, staging.sales_1nf FROM PUBLIC, mcp_connector;

-- 3. Enable & FORCE Row-Level Security on every business and staging table
-- Policy applies to ALL roles (including table owner) and fails closed when app.tenant_id is unset.
ALTER TABLE categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE categories FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON categories;
CREATE POLICY tenant_isolation ON categories
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON customers;
CREATE POLICY tenant_isolation ON customers
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE products FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON products;
CREATE POLICY tenant_isolation ON products
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON orders;
CREATE POLICY tenant_isolation ON orders
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE order_items FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON order_items;
CREATE POLICY tenant_isolation ON order_items
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE staging.flat_sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE staging.flat_sales FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON staging.flat_sales;
CREATE POLICY tenant_isolation ON staging.flat_sales
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));

ALTER TABLE staging.sales_1nf ENABLE ROW LEVEL SECURITY;
ALTER TABLE staging.sales_1nf FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON staging.sales_1nf;
CREATE POLICY tenant_isolation ON staging.sales_1nf
  USING (org_id = current_setting('app.tenant_id', true))
  WITH CHECK (org_id = current_setting('app.tenant_id', true));
