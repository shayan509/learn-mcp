/// <reference types="vite/client" />
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import migrationSql from "../migrations/0001_better_auth.sql?raw";
import { mcpHandler } from "../src/index";
import {
  processImportBatch,
  type ImportBatchPayload,
} from "../src/queues";
import {
  createTenantEnvelope,
  type TenantContext,
} from "../src/tenant";

function parseSseOrJson(text: string): Record<string, unknown> {
  const dataLine = text
    .split("\n")
    .find((line) => line.startsWith("data: "));
  if (dataLine) {
    return JSON.parse(dataLine.slice(6)) as Record<string, unknown>;
  }
  return JSON.parse(text) as Record<string, unknown>;
}

async function callMcpTool(
  tenant: TenantContext,
  name: string,
  args: Record<string, unknown> = {},
) {
  const req = new Request("https://example.com/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });

  const res = await mcpHandler(req, env, {
    waitUntil: () => {},
    passThroughOnException: () => {},
    props: { tenant, env },
  } as unknown as ExecutionContext);

  expect(res.status).toBe(200);
  const body = parseSseOrJson(await res.text());
  return body.result as {
    isError?: boolean;
    content: Array<{ type: string; text: string }>;
  };
}

describe("step-12-queues", () => {
  beforeAll(async () => {
    const statements = migrationSql
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      await env.DB.prepare(stmt).run();
    }
  });

  it("processes valid and invalid CSV rows idempotently and refuses removed users", async () => {
    const orgId = `org-q-${crypto.randomUUID().slice(0, 6)}`;
    const userId = `u-q-${crypto.randomUUID().slice(0, 6)}`;
    const now = new Date().toISOString();

    await env.DB.prepare(
      "INSERT INTO organization (id, name, slug, createdAt) VALUES (?, ?, ?, ?)",
    )
      .bind(orgId, "Queue Org", orgId, now)
      .run();
    await env.DB.prepare(
      "INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)",
    )
      .bind(userId, "Queue User", `${userId}@test.pk`, now, now)
      .run();
    await env.DB.prepare(
      "INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, 'owner', ?)",
    )
      .bind(`m-${userId}`, orgId, userId, now)
      .run();

    const tenant: TenantContext = {
      orgId,
      userId,
      role: "owner",
      tier: "shared",
      dbBindingName: "HYPERDRIVE_SHARED",
    };

    const csv = [
      "customer_id,product_id,quantity,order_date",
      "cust-kf,prod-rice,2,2026-12-10",
      "bad-cust,prod-rice,1,2026-12-10",
    ].join("\n");

    const started = await callMcpTool(tenant, "bulk_import_orders", {
      csvText: csv,
    });
    expect(started.isError, started.content[0]?.text).toBeUndefined();
    const { importId } = JSON.parse(started.content[0].text) as {
      importId: string;
    };

    const envelope = createTenantEnvelope<ImportBatchPayload>(tenant, {
      importId,
      rows: [
        {
          rowNumber: 1,
          customerId: "cust-kf",
          productId: "prod-rice",
          quantity: 2,
          orderDate: "2026-12-10",
        },
        {
          rowNumber: 2,
          customerId: "bad-cust",
          productId: "prod-rice",
          quantity: 1,
          orderDate: "2026-12-10",
        },
      ],
    });

    // Process twice (at-least-once delivery) — doneRows must remain 1, failedRows 1
    await processImportBatch(envelope, env);
    await processImportBatch(envelope, env);

    const statusRes = await callMcpTool(tenant, "get_import_status", {
      importId,
    });
    const status = JSON.parse(statusRes.content[0].text) as {
      done_rows: number;
      failed_rows: number;
      status: string;
      errors: Array<{ row_number: number; reason: string }>;
    };
    expect(status.done_rows).toBe(1);
    expect(status.failed_rows).toBe(1);
    expect(status.status).toBe("completed");
    expect(status.errors[0].reason).toContain("bad-cust");

    // Remove user mid-import -> next batch is refused
    await env.DB.prepare("DELETE FROM member WHERE userId = ?")
      .bind(userId)
      .run();
    await processImportBatch(envelope, env);

    const afterRemoval = await callMcpTool(tenant, "get_import_status", {
      importId,
    });
    expect(afterRemoval.content[0].text).toContain("refused");
  }, 30000);
});
