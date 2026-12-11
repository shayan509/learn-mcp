import { ensureOrgSeeded } from "./db";
import {
  resolveTenantContext,
  routeTenantDb,
  type TenantEnvelope,
} from "./tenant";

export interface ImportRow {
  rowNumber: number;
  customerId: string;
  productId: string;
  quantity: number;
  orderDate: string;
}

export interface ImportBatchPayload {
  importId: string;
  rows: ImportRow[];
}

export function parseCsvRows(csvText: string): {
  ok: true;
  rows: ImportRow[];
} | {
  ok: false;
  error: string;
} {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length < 2) {
    return {
      ok: false,
      error:
        "CSV must include a header row (customer_id,product_id,quantity,order_date) and at least one data row.",
    };
  }

  const header = lines[0].toLowerCase().replace(/\s+/g, "");
  if (header !== "customer_id,product_id,quantity,order_date") {
    return {
      ok: false,
      error:
        "Invalid CSV header. Expected: customer_id,product_id,quantity,order_date",
    };
  }

  if (lines.length - 1 > 500) {
    return {
      ok: false,
      error: "CSV exceeds maximum of 500 rows per import.",
    };
  }

  const rows: ImportRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim());
    rows.push({
      rowNumber: i,
      customerId: cols[0] ?? "",
      productId: cols[1] ?? "",
      quantity: Number(cols[2] ?? "0"),
      orderDate: cols[3] ?? new Date().toISOString().slice(0, 10),
    });
  }

  return { ok: true, rows };
}

export async function processImportBatch(
  envelope: TenantEnvelope<ImportBatchPayload>,
  env: Env,
): Promise<void> {
  const { orgId, userId, payload } = envelope;
  const { importId, rows } = payload;

  // Re-check live D1 membership & role before writing any rows.
  const tenant = await resolveTenantContext(env.DB, "", userId, orgId);
  if (!tenant) {
    const fallbackTenant = {
      orgId,
      userId,
      role: "member",
      tier: "shared" as const,
      dbBindingName: "HYPERDRIVE_SHARED" as const,
    };
    await routeTenantDb(fallbackTenant, env, async (client) => {
      await client.query(
        `UPDATE imports
         SET status = 'refused',
             error_summary = 'User is no longer a member of this organization.',
             updated_at = NOW()
         WHERE org_id = $1 AND import_id = $2`,
        [orgId, importId],
      );
    });
    return;
  }

  await routeTenantDb(tenant, env, async (client) => {
    await ensureOrgSeeded(client, orgId);

    const impRes = await client.query<{ status: string }>(
      "SELECT status FROM imports WHERE org_id = $1 AND import_id = $2",
      [orgId, importId],
    );
    if (impRes.rows.length === 0 || impRes.rows[0].status === "refused") {
      return;
    }

    await client.query(
      "UPDATE imports SET status = 'processing', updated_at = NOW() WHERE org_id = $1 AND import_id = $2",
      [orgId, importId],
    );

    let doneDelta = 0;
    let failedDelta = 0;

    for (const row of rows) {
      if (
        !row.customerId ||
        !row.productId ||
        !Number.isInteger(row.quantity) ||
        row.quantity <= 0 ||
        !/^\d{4}-\d{2}-\d{2}$/.test(row.orderDate)
      ) {
        const insErr = await client.query(
          `INSERT INTO import_errors (org_id, import_id, row_number, reason)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT DO NOTHING`,
          [orgId, importId, row.rowNumber, "Invalid row format or quantity"],
        );
        if ((insErr.rowCount ?? 0) > 0) failedDelta++;
        continue;
      }

      const custRes = await client.query<{ customer_id: string }>(
        "SELECT customer_id FROM customers WHERE org_id = $1 AND customer_id = $2",
        [orgId, row.customerId],
      );
      if (custRes.rows.length === 0) {
        const insErr = await client.query(
          `INSERT INTO import_errors (org_id, import_id, row_number, reason)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT DO NOTHING`,
          [orgId, importId, row.rowNumber, `Customer '${row.customerId}' not found`],
        );
        if ((insErr.rowCount ?? 0) > 0) failedDelta++;
        continue;
      }

      const prodRes = await client.query<{ catalog_price: string }>(
        "SELECT catalog_price::text FROM products WHERE org_id = $1 AND product_id = $2",
        [orgId, row.productId],
      );
      if (prodRes.rows.length === 0) {
        const insErr = await client.query(
          `INSERT INTO import_errors (org_id, import_id, row_number, reason)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT DO NOTHING`,
          [orgId, importId, row.rowNumber, `Product '${row.productId}' not found`],
        );
        if ((insErr.rowCount ?? 0) > 0) failedDelta++;
        continue;
      }

      const orderId = `IMP-${importId.slice(0, 6).toUpperCase()}-${row.rowNumber}`;
      const insOrder = await client.query(
        `INSERT INTO orders (org_id, order_id, customer_id, order_date)
         VALUES ($1, $2, $3, $4::date)
         ON CONFLICT DO NOTHING`,
        [orgId, orderId, row.customerId, row.orderDate],
      );

      if ((insOrder.rowCount ?? 0) > 0) {
        await client.query(
          `INSERT INTO order_items (org_id, order_id, line_number, product_id, quantity, unit_price)
           VALUES ($1, $2, 1, $3, $4, $5)
           ON CONFLICT DO NOTHING`,
          [
            orgId,
            orderId,
            row.productId,
            row.quantity,
            Number(prodRes.rows[0].catalog_price),
          ],
        );
        doneDelta++;
      }
    }

    await client.query(
      `UPDATE imports
       SET done_rows = done_rows + $3,
           failed_rows = failed_rows + $4,
           status = CASE
             WHEN done_rows + failed_rows + $3 + $4 >= total_rows THEN 'completed'
             ELSE status
           END,
           updated_at = NOW()
       WHERE org_id = $1 AND import_id = $2`,
      [orgId, importId, doneDelta, failedDelta],
    );
  });
}

export async function processDlqBatch(
  envelope: TenantEnvelope<ImportBatchPayload>,
  env: Env,
): Promise<void> {
  const { orgId, userId, payload } = envelope;
  const { importId, rows } = payload;

  const tenant = {
    orgId,
    userId,
    role: "member",
    tier: "shared" as const,
    dbBindingName: "HYPERDRIVE_SHARED" as const,
  };

  await routeTenantDb(tenant, env, async (client) => {
    let failedDelta = 0;
    for (const row of rows) {
      const ins = await client.query(
        `INSERT INTO import_errors (org_id, import_id, row_number, reason)
         VALUES ($1, $2, $3, 'Exceeded max queue retries (DLQ)')
         ON CONFLICT DO NOTHING`,
        [orgId, importId, row.rowNumber],
      );
      if ((ins.rowCount ?? 0) > 0) failedDelta++;
    }

    await client.query(
      `UPDATE imports
       SET failed_rows = failed_rows + $3,
           status = CASE
             WHEN done_rows + failed_rows + $3 >= total_rows THEN 'completed'
             ELSE status
           END,
           updated_at = NOW()
       WHERE org_id = $1 AND import_id = $2`,
      [orgId, importId, failedDelta],
    );
  });
}
