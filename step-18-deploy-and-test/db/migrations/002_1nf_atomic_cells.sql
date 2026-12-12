-- Migration 002: First Normal Form (1NF)
-- Rule: One atomic value per cell, no repeating groups (removes products_list).
-- Still violates 2NF (product_name, category_name depend only on product, not the full key)
-- and 3NF (customer_email, customer_city depend on customer_name).

CREATE TABLE IF NOT EXISTS staging.sales_1nf (
  org_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  line_number INT NOT NULL CHECK (line_number > 0),
  order_date DATE NOT NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_city TEXT NOT NULL,
  product_name TEXT NOT NULL,
  category_name TEXT NOT NULL,
  unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
  quantity INT NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (org_id, order_id, line_number)
);

INSERT INTO staging.sales_1nf (
  org_id, order_id, line_number, order_date,
  customer_name, customer_email, customer_city,
  product_name, category_name, unit_price, quantity
)
SELECT
  org_id, order_id, line_number, order_date,
  customer_name, customer_email, customer_city,
  product_name, category_name, unit_price, quantity
FROM staging.flat_sales
ON CONFLICT DO NOTHING;
