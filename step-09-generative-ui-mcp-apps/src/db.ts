import { Client } from "pg";

/**
 * Runs `fn` inside a Postgres transaction scoped to `orgId` via
 * `set_config('app.tenant_id', $1, true)` (transaction-local) so pooled
 * Hyperdrive connections never leak tenant state across requests.
 */
export async function forTenant<T>(
  connectionString: string,
  orgId: string,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  if (!connectionString) {
    throw new Error("Postgres connection string is not configured.");
  }
  if (!orgId) {
    throw new Error("Tenant orgId is required.");
  }

  const client = new Client({ connectionString });
  client.on("error", (err) => {
    console.error("Postgres client error:", err.message);
  });

  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [orgId]);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    await client.end().catch((err: unknown) => {
      console.error(
        "Error closing Postgres client:",
        err instanceof Error ? err.message : String(err),
      );
    });
  }
}

/**
 * Seeds sample sales data for a new organization if it has no customers yet.
 * Must be called inside `forTenant()` (or with `app.tenant_id` set).
 */
export async function ensureOrgSeeded(
  client: Client,
  orgId: string,
): Promise<void> {
  const existing = await client.query<{ exists: number }>(
    "SELECT 1 AS exists FROM customers WHERE org_id = $1 LIMIT 1",
    [orgId],
  );
  if (existing.rows.length > 0) {
    return;
  }

  await client.query(
    `INSERT INTO categories (org_id, category_id, name) VALUES
      ($1, 'cat-grains', 'Grains'),
      ($1, 'cat-oils', 'Oils'),
      ($1, 'cat-pantry', 'Pantry'),
      ($1, 'cat-beverages', 'Beverages'),
      ($1, 'cat-spices', 'Spices')
     ON CONFLICT DO NOTHING`,
    [orgId],
  );

  await client.query(
    `INSERT INTO customers (org_id, customer_id, name, email, city) VALUES
      ($1, 'cust-kf', 'Karachi Foods', 'ali@karachifoods.pk', 'Karachi'),
      ($1, 'cust-lm', 'Lahore Mart', 'sara@lahoremart.pk', 'Lahore'),
      ($1, 'cust-ig', 'Islamabad Grocers', 'zain@isbgrocers.pk', 'Islamabad'),
      ($1, 'cust-mt', 'Multan Traders', 'bilal@multantraders.pk', 'Multan'),
      ($1, 'cust-pc', 'Peshawar Cash & Carry', 'omar@peshawarcc.pk', 'Peshawar')
     ON CONFLICT DO NOTHING`,
    [orgId],
  );

  await client.query(
    `INSERT INTO products (org_id, product_id, category_id, name, catalog_price) VALUES
      ($1, 'prod-rice', 'cat-grains', 'Basmati Rice 25kg', 44.00),
      ($1, 'prod-oil', 'cat-oils', 'Cooking Oil 5L', 15.50),
      ($1, 'prod-sugar', 'cat-pantry', 'White Sugar 50kg', 39.00),
      ($1, 'prod-tea', 'cat-beverages', 'Green Tea 1kg', 18.50),
      ($1, 'prod-pepper', 'cat-spices', 'Black Pepper 500g', 11.50),
      ($1, 'prod-flour', 'cat-grains', 'Wheat Flour 20kg', 19.50)
     ON CONFLICT DO NOTHING`,
    [orgId],
  );

  await client.query(
    `INSERT INTO orders (org_id, order_id, customer_id, order_date) VALUES
      ($1, 'ORD-1001', 'cust-kf', '2026-01-12'),
      ($1, 'ORD-1002', 'cust-lm', '2026-02-04'),
      ($1, 'ORD-1003', 'cust-kf', '2026-02-19'),
      ($1, 'ORD-1004', 'cust-ig', '2026-03-08'),
      ($1, 'ORD-1005', 'cust-kf', '2026-04-15'),
      ($1, 'ORD-1006', 'cust-mt', '2026-05-21')
     ON CONFLICT DO NOTHING`,
    [orgId],
  );

  await client.query(
    `INSERT INTO order_items (org_id, order_id, line_number, product_id, quantity, unit_price) VALUES
      ($1, 'ORD-1001', 1, 'prod-rice', 10, 42.00),
      ($1, 'ORD-1001', 2, 'prod-oil', 20, 14.50),
      ($1, 'ORD-1002', 1, 'prod-sugar', 15, 38.00),
      ($1, 'ORD-1003', 1, 'prod-rice', 12, 42.00),
      ($1, 'ORD-1004', 1, 'prod-tea', 25, 18.00),
      ($1, 'ORD-1004', 2, 'prod-pepper', 30, 11.00),
      ($1, 'ORD-1005', 1, 'prod-oil', 18, 15.00),
      ($1, 'ORD-1006', 1, 'prod-flour', 40, 19.50)
     ON CONFLICT DO NOTHING`,
    [orgId],
  );
}
