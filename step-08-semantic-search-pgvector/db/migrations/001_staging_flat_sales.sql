-- Migration 001: Messy flat sales spreadsheet in staging schema
-- Deliberately exhibits 1NF, 2NF, and 3NF violations + update/insert/delete anomalies.

CREATE SCHEMA IF NOT EXISTS staging;

CREATE TABLE IF NOT EXISTS staging.flat_sales (
  row_id SERIAL PRIMARY KEY,
  org_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  line_number INT NOT NULL,
  order_date DATE NOT NULL,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_city TEXT NOT NULL,
  product_name TEXT NOT NULL,
  category_name TEXT NOT NULL,
  unit_price NUMERIC(10, 2) NOT NULL,
  quantity INT NOT NULL,
  products_list TEXT NOT NULL
);

INSERT INTO staging.flat_sales (
  org_id, order_id, line_number, order_date,
  customer_name, customer_email, customer_city,
  product_name, category_name, unit_price, quantity, products_list
) VALUES
  ('demo-org', 'ORD-1001', 1, '2026-01-12', 'Karachi Foods', 'ali@karachifoods.pk', 'Karachi', 'Basmati Rice 25kg', 'Grains', 42.00, 10, 'Basmati Rice 25kg, Cooking Oil 5L'),
  ('demo-org', 'ORD-1001', 2, '2026-01-12', 'Karachi Foods', 'ali@karachifoods.pk', 'Karachi', 'Cooking Oil 5L', 'Oils', 14.50, 20, 'Basmati Rice 25kg, Cooking Oil 5L'),
  ('demo-org', 'ORD-1002', 1, '2026-02-04', 'Lahore Mart', 'sara@lahoremart.pk', 'Lahore', 'White Sugar 50kg', 'Pantry', 38.00, 15, 'White Sugar 50kg'),
  ('demo-org', 'ORD-1003', 1, '2026-02-19', 'Karachi Foods', 'ali@karachifoods.pk', 'Lahore', 'Basmati Rice 25kg', 'Grains', 42.00, 12, 'Basmati Rice 25kg'),
  ('demo-org', 'ORD-1004', 1, '2026-03-08', 'Islamabad Grocers', 'zain@isbgrocers.pk', 'Islamabad', 'Green Tea 1kg', 'Beverages', 18.00, 25, 'Green Tea 1kg, Black Pepper 500g'),
  ('demo-org', 'ORD-1004', 2, '2026-03-08', 'Islamabad Grocers', 'zain@isbgrocers.pk', 'Islamabad', 'Black Pepper 500g', 'Spices', 11.00, 30, 'Green Tea 1kg, Black Pepper 500g'),
  ('demo-org', 'ORD-1005', 1, '2026-04-15', 'Karachi Foods', 'ali@karachifoods.pk', 'Karachi', 'Cooking Oil 5L', 'Oils', 15.00, 18, 'Cooking Oil 5L'),
  ('demo-org', 'ORD-1006', 1, '2026-05-21', 'Multan Traders', 'bilal@multantraders.pk', 'Multan', 'Wheat Flour 20kg', 'Grains', 19.50, 40, 'Wheat Flour 20kg'),
  ('demo-org', 'ORD-1007', 1, '2026-06-11', 'Lahore Mart', 'sara@lahoremart.pk', 'Lahore', 'Basmati Rice 25kg', 'Grains', 44.00, 14, 'Basmati Rice 25kg'),
  ('demo-org', 'ORD-1008', 1, '2026-07-03', 'Peshawar Cash & Carry', 'omar@peshawarcc.pk', 'Peshawar', 'Green Tea 1kg', 'Beverages', 18.50, 30, 'Green Tea 1kg'),
  ('demo-org', 'ORD-1009', 1, '2026-08-19', 'Islamabad Grocers', 'zain@isbgrocers.pk', 'Islamabad', 'White Sugar 50kg', 'Pantry', 39.00, 20, 'White Sugar 50kg'),
  ('demo-org', 'ORD-1010', 1, '2026-09-25', 'Karachi Foods', 'ali@karachifoods.pk', 'Karachi', 'Basmati Rice 25kg', 'Grains', 44.00, 16, 'Basmati Rice 25kg'),
  ('demo-org', 'ORD-1011', 1, '2026-10-14', 'Multan Traders', 'bilal@multantraders.pk', 'Multan', 'Cooking Oil 5L', 'Oils', 15.50, 25, 'Cooking Oil 5L'),
  ('demo-org', 'ORD-1012', 1, '2026-11-09', 'Lahore Mart', 'sara@lahoremart.pk', 'Lahore', 'Black Pepper 500g', 'Spices', 11.50, 35, 'Black Pepper 500g');
