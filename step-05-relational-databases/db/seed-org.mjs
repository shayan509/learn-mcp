import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const devVarsPath = path.resolve(__dirname, "..", ".dev.vars");
  if (fs.existsSync(devVarsPath)) {
    for (const line of fs.readFileSync(devVarsPath, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq !== -1 && trimmed.slice(0, eq).trim() === "DATABASE_URL") {
        return trimmed.slice(eq + 1).trim();
      }
    }
  }
  throw new Error("DATABASE_URL not found in env or .dev.vars");
}

export async function seedOrgData(client, targetOrgId) {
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
      [targetOrgId],
    );

    await client.query(
      `INSERT INTO categories (org_id, category_id, name)
       SELECT $1, category_id, name FROM categories WHERE org_id = 'demo-org'
       ON CONFLICT DO NOTHING`,
      [targetOrgId],
    );

    await client.query(
      `INSERT INTO customers (org_id, customer_id, name, email, city)
       SELECT $1, customer_id, name, email, city FROM customers WHERE org_id = 'demo-org'
       ON CONFLICT DO NOTHING`,
      [targetOrgId],
    );

    await client.query(
      `INSERT INTO products (org_id, product_id, category_id, name, catalog_price)
       SELECT $1, product_id, category_id, name, catalog_price FROM products WHERE org_id = 'demo-org'
       ON CONFLICT DO NOTHING`,
      [targetOrgId],
    );

    await client.query(
      `INSERT INTO orders (org_id, order_id, customer_id, order_date)
       SELECT $1, order_id, customer_id, order_date FROM orders WHERE org_id = 'demo-org'
       ON CONFLICT DO NOTHING`,
      [targetOrgId],
    );

    await client.query(
      `INSERT INTO order_items (org_id, order_id, line_number, product_id, quantity, unit_price)
       SELECT $1, order_id, line_number, product_id, quantity, unit_price FROM order_items WHERE org_id = 'demo-org'
       ON CONFLICT DO NOTHING`,
      [targetOrgId],
    );

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const targetOrgId = process.argv[2];
  if (!targetOrgId) {
    console.error("Usage: node db/seed-org.mjs <org_id>");
    process.exit(1);
  }
  const client = new pg.Client({ connectionString: loadDatabaseUrl() });
  client.on("error", (err) => console.error("Postgres client error:", err.message));
  client.connect()
    .then(() => seedOrgData(client, targetOrgId))
    .then(() => console.log(`Seeded demo sales data for org_id=${targetOrgId}`))
    .finally(() => client.end());
}
