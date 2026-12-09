import { Client } from "pg";

export async function withPgClient<T>(
  connectionString: string,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  if (!connectionString) {
    throw new Error("DATABASE_URL secret is not configured.");
  }

  const client = new Client({ connectionString });
  // Attach an error listener to every Client so dropped connections are logged
  // rather than crashing the Worker isolate as an unhandled error.
  client.on("error", (err) => {
    console.error("Postgres client error:", err.message);
  });

  await client.connect();
  try {
    return await fn(client);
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
 * Ensures the signed-in organization has sample sales and staging data
 * copied from `demo-org` so new sign-ups can immediately query their tenant.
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

  await client.query("BEGIN");
  try {
    await client.query(
      `INSERT INTO staging.flat_sales (
         org_id, order_id, line_number, order_date,
         customer_name, customer_email, customer_city,
         product_name, category_name, unit_price, quantity, products_list
       )
       SELECT $1, order_id, line_number, order_date,
              customer_name, customer_email, customer_city,
              product_name, category_name, unit_price, quantity, products_list
       FROM staging.flat_sales
       WHERE org_id = 'demo-org'
         AND NOT EXISTS (SELECT 1 FROM staging.flat_sales s WHERE s.org_id = $1)`,
      [orgId],
    );

    await client.query(
      `INSERT INTO categories (org_id, category_id, name)
       SELECT $1, category_id, name FROM categories WHERE org_id = 'demo-org'
       ON CONFLICT DO NOTHING`,
      [orgId],
    );

    await client.query(
      `INSERT INTO customers (org_id, customer_id, name, email, city)
       SELECT $1, customer_id, name, email, city FROM customers WHERE org_id = 'demo-org'
       ON CONFLICT DO NOTHING`,
      [orgId],
    );

    await client.query(
      `INSERT INTO products (org_id, product_id, category_id, name, catalog_price)
       SELECT $1, product_id, category_id, name, catalog_price FROM products WHERE org_id = 'demo-org'
       ON CONFLICT DO NOTHING`,
      [orgId],
    );

    await client.query(
      `INSERT INTO orders (org_id, order_id, customer_id, order_date)
       SELECT $1, order_id, customer_id, order_date FROM orders WHERE org_id = 'demo-org'
       ON CONFLICT DO NOTHING`,
      [orgId],
    );

    await client.query(
      `INSERT INTO order_items (org_id, order_id, line_number, product_id, quantity, unit_price)
       SELECT $1, order_id, line_number, product_id, quantity, unit_price FROM order_items WHERE org_id = 'demo-org'
       ON CONFLICT DO NOTHING`,
      [orgId],
    );

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  }
}
