/// <reference types="vite/client" />
import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import migrationSql from "../migrations/0001_better_auth.sql?raw";
import indexSource from "../src/index.ts?raw";
import { forTenant } from "../src/db";
import { mcpHandler } from "../src/index";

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
  tenant: { userId: string; orgId: string; role: string },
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
    props: { ...tenant, env },
  } as unknown as ExecutionContext);

  expect(res.status).toBe(200);
  const body = parseSseOrJson(await res.text());
  return body.result as {
    isError?: boolean;
    content: Array<{ type: string; text: string }>;
  };
}

function getTestPgUrl(): string {
  const hd = (env as unknown as { HYPERDRIVE?: { connectionString: string } })
    .HYPERDRIVE;
  return hd?.connectionString || env.DATABASE_URL;
}

describe("step-06-neon-production", () => {
  beforeAll(async () => {
    const statements = migrationSql
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      await env.DB.prepare(stmt).run();
    }
  });

  it("rejects unauthenticated /mcp requests with 401 and WWW-Authenticate", async () => {
    const res = await exports.default.fetch("https://example.com/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "test", version: "1.0.0" },
        },
      }),
    });

    expect(res.status).toBe(401);
    const wwwAuth = res.headers.get("WWW-Authenticate") ?? "";
    expect(wwwAuth).toContain("Bearer");
    expect(wwwAuth).toContain("resource_metadata=");
    await res.arrayBuffer();
  });

  it("verifies mcp_connector role has rolbypassrls = false", async () => {
    const connStr = getTestPgUrl();
    const roleRow = await forTenant(connStr, "demo-org", async (client) => {
      const res = await client.query<{
        rolname: string;
        rolbypassrls: boolean;
      }>("SELECT rolname, rolbypassrls FROM pg_roles WHERE rolname = 'mcp_connector'");
      return res.rows[0];
    });

    expect(roleRow).toBeDefined();
    expect(roleRow.rolbypassrls).toBe(false);
  });

  it("enforces data matrix isolation across tables and tools", async () => {
    const connStr = getTestPgUrl();
    const orgA = `org-a-${crypto.randomUUID().slice(0, 6)}`;
    const orgB = `org-b-${crypto.randomUUID().slice(0, 6)}`;

    const tenantA = { userId: "user-a", orgId: orgA, role: "owner" };
    const tenantB = { userId: "user-b", orgId: orgB, role: "owner" };

    // Company A creates an order
    const created = await callMcpTool(tenantA, "create_order", {
      customerId: "cust-kf",
      orderDate: "2026-12-01",
      items: [{ productId: "prod-rice", quantity: 3 }],
    });
    expect(created.isError).toBeUndefined();
    const createdData = JSON.parse(created.content[0].text) as {
      orderId: string;
      total: number;
    };
    expect(createdData.total).toBe(132);

    // Company B cannot see Company A's newly created order via RLS
    const bOrders = await forTenant(connStr, orgB, async (client) => {
      const res = await client.query(
        "SELECT order_id FROM orders WHERE order_id = $1",
        [createdData.orderId],
      );
      return res.rows;
    });
    expect(bOrders).toHaveLength(0);

    // Company B gets identical "not found" error for nonexistent or cross-tenant customer
    const missingCust = await callMcpTool(tenantB, "create_order", {
      customerId: "nonexistent-cust",
      items: [{ productId: "prod-rice", quantity: 1 }],
    });
    expect(missingCust.isError).toBe(true);
    expect(missingCust.content[0].text).toContain("not found");
  });

  it("paginates list_orders and summarizes sales", async () => {
    const tenant = { userId: "user-a", orgId: "demo-org", role: "owner" };

    const page1 = await callMcpTool(tenant, "list_orders", { limit: 2 });
    expect(page1.isError).toBeUndefined();
    const p1 = JSON.parse(page1.content[0].text) as {
      orders: Array<{ order_id: string }>;
      nextCursor: string | null;
    };
    expect(p1.orders).toHaveLength(2);
    expect(p1.nextCursor).toBeTruthy();

    const page2 = await callMcpTool(tenant, "list_orders", {
      limit: 2,
      cursor: p1.nextCursor!,
    });
    const p2 = JSON.parse(page2.content[0].text) as {
      orders: Array<{ order_id: string }>;
    };
    expect(p2.orders).toHaveLength(2);
    expect(p2.orders[0].order_id).not.toBe(p1.orders[0].order_id);

    const summary = await callMcpTool(tenant, "get_sales_summary", {
      groupBy: "month",
    });
    expect(summary.isError).toBeUndefined();
    expect(summary.content[0].text).toContain("2026-01");
  });

  it("ensures all business SQL queries in src/index.ts include org_id filtering", () => {
    expect(indexSource).toContain("WHERE o.org_id = $1");
    expect(indexSource).toContain("WHERE cu.org_id = $1");
    expect(indexSource).toContain("WHERE oi.org_id = $1");
  });
});
