-- Migration 003: Second & Third Normal Form (2NF -> 3NF)
-- 2NF: Every non-key column depends on the WHOLE primary key (splits orders, products, order_items).
-- 3NF: No non-key column depends on another non-key column (splits customers and categories).
-- Copy on purpose: order_items.unit_price is preserved per sale so catalog price changes never alter past invoices.
-- Multi-tenancy: org_id is part of every primary key and every foreign key.

CREATE TABLE IF NOT EXISTS categories (
  org_id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (org_id, category_id),
  UNIQUE (org_id, name)
);

CREATE TABLE IF NOT EXISTS customers (
  org_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  city TEXT NOT NULL,
  PRIMARY KEY (org_id, customer_id),
  UNIQUE (org_id, email)
);

CREATE TABLE IF NOT EXISTS products (
  org_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  category_id TEXT NOT NULL,
  name TEXT NOT NULL,
  catalog_price NUMERIC(10, 2) NOT NULL CHECK (catalog_price > 0),
  PRIMARY KEY (org_id, product_id),
  UNIQUE (org_id, name),
  FOREIGN KEY (org_id, category_id) REFERENCES categories (org_id, category_id)
);

CREATE TABLE IF NOT EXISTS orders (
  org_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  customer_id TEXT NOT NULL,
  order_date DATE NOT NULL,
  PRIMARY KEY (org_id, order_id),
  FOREIGN KEY (org_id, customer_id) REFERENCES customers (org_id, customer_id)
);

CREATE TABLE IF NOT EXISTS order_items (
  org_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  line_number INT NOT NULL CHECK (line_number > 0),
  product_id TEXT NOT NULL,
  quantity INT NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
  PRIMARY KEY (org_id, order_id, line_number),
  FOREIGN KEY (org_id, order_id) REFERENCES orders (org_id, order_id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, product_id) REFERENCES products (org_id, product_id)
);

-- Seed normalized demo-org data (resolving Karachi Foods' inconsistent city anomaly to 'Karachi')
INSERT INTO categories (org_id, category_id, name) VALUES
  ('demo-org', 'cat-grains', 'Grains'),
  ('demo-org', 'cat-oils', 'Oils'),
  ('demo-org', 'cat-pantry', 'Pantry'),
  ('demo-org', 'cat-beverages', 'Beverages'),
  ('demo-org', 'cat-spices', 'Spices')
ON CONFLICT DO NOTHING;

INSERT INTO customers (org_id, customer_id, name, email, city) VALUES
  ('demo-org', 'cust-kf', 'Karachi Foods', 'ali@karachifoods.pk', 'Karachi'),
  ('demo-org', 'cust-lm', 'Lahore Mart', 'sara@lahoremart.pk', 'Lahore'),
  ('demo-org', 'cust-ig', 'Islamabad Grocers', 'zain@isbgrocers.pk', 'Islamabad'),
  ('demo-org', 'cust-mt', 'Multan Traders', 'bilal@multantraders.pk', 'Multan'),
  ('demo-org', 'cust-pc', 'Peshawar Cash & Carry', 'omar@peshawarcc.pk', 'Peshawar')
ON CONFLICT DO NOTHING;

INSERT INTO products (org_id, product_id, category_id, name, catalog_price) VALUES
  ('demo-org', 'prod-rice', 'cat-grains', 'Basmati Rice 25kg', 44.00),
  ('demo-org', 'prod-oil', 'cat-oils', 'Cooking Oil 5L', 15.50),
  ('demo-org', 'prod-sugar', 'cat-pantry', 'White Sugar 50kg', 39.00),
  ('demo-org', 'prod-tea', 'cat-beverages', 'Green Tea 1kg', 18.50),
  ('demo-org', 'prod-pepper', 'cat-spices', 'Black Pepper 500g', 11.50),
  ('demo-org', 'prod-flour', 'cat-grains', 'Wheat Flour 20kg', 19.50)
ON CONFLICT DO NOTHING;

INSERT INTO orders (org_id, order_id, customer_id, order_date) VALUES
  ('demo-org', 'ORD-1001', 'cust-kf', '2026-01-12'),
  ('demo-org', 'ORD-1002', 'cust-lm', '2026-02-04'),
  ('demo-org', 'ORD-1003', 'cust-kf', '2026-02-19'),
  ('demo-org', 'ORD-1004', 'cust-ig', '2026-03-08'),
  ('demo-org', 'ORD-1005', 'cust-kf', '2026-04-15'),
  ('demo-org', 'ORD-1006', 'cust-mt', '2026-05-21'),
  ('demo-org', 'ORD-1007', 'cust-lm', '2026-06-11'),
  ('demo-org', 'ORD-1008', 'cust-pc', '2026-07-03'),
  ('demo-org', 'ORD-1009', 'cust-ig', '2026-08-19'),
  ('demo-org', 'ORD-1010', 'cust-kf', '2026-09-25'),
  ('demo-org', 'ORD-1011', 'cust-mt', '2026-10-14'),
  ('demo-org', 'ORD-1012', 'cust-lm', '2026-11-09')
ON CONFLICT DO NOTHING;

INSERT INTO order_items (org_id, order_id, line_number, product_id, quantity, unit_price) VALUES
  ('demo-org', 'ORD-1001', 1, 'prod-rice', 10, 42.00),
  ('demo-org', 'ORD-1001', 2, 'prod-oil', 20, 14.50),
  ('demo-org', 'ORD-1002', 1, 'prod-sugar', 15, 38.00),
  ('demo-org', 'ORD-1003', 1, 'prod-rice', 12, 42.00),
  ('demo-org', 'ORD-1004', 1, 'prod-tea', 25, 18.00),
  ('demo-org', 'ORD-1004', 2, 'prod-pepper', 30, 11.00),
  ('demo-org', 'ORD-1005', 1, 'prod-oil', 18, 15.00),
  ('demo-org', 'ORD-1006', 1, 'prod-flour', 40, 19.50),
  ('demo-org', 'ORD-1007', 1, 'prod-rice', 14, 44.00),
  ('demo-org', 'ORD-1008', 1, 'prod-tea', 30, 18.50),
  ('demo-org', 'ORD-1009', 1, 'prod-sugar', 20, 39.00),
  ('demo-org', 'ORD-1010', 1, 'prod-rice', 16, 44.00),
  ('demo-org', 'ORD-1011', 1, 'prod-oil', 25, 15.50),
  ('demo-org', 'ORD-1012', 1, 'prod-pepper', 35, 11.50)
ON CONFLICT DO NOTHING;
