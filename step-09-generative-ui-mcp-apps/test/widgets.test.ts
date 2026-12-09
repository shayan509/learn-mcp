/// <reference types="vite/client" />
import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import migrationSql from "../migrations/0001_better_auth.sql?raw";
import { mcpHandler } from "../src/index";
import type { TenantContext } from "../src/tenant";

function parseSseOrJson(text: string): Record<string, unknown> {
  const dataLine = text
    .split("\n")
    .find((line) => line.startsWith("data: "));
  if (dataLine) {
    return JSON.parse(dataLine.slice(6)) as Record<string, unknown>;
  }
  return JSON.parse(text) as Record<string, unknown>;
}

async function callMcp(
  tenant: TenantContext,
  method: string,
  params: Record<string, unknown> = {},
) {
  const req = new Request("https://example.com/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });

  const res = await mcpHandler(req, env, {
    waitUntil: () => {},
    passThroughOnException: () => {},
    props: { tenant, env },
  } as unknown as ExecutionContext);

  expect(res.status).toBe(200);
  return parseSseOrJson(await res.text());
}

describe("step-09-generative-ui-mcp-apps", () => {
  const tenant: TenantContext = {
    orgId: "demo-org",
    userId: "user-a",
    role: "owner",
    tier: "shared",
    dbBindingName: "HYPERDRIVE_SHARED",
  };

  beforeAll(async () => {
    const statements = migrationSql
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      await env.DB.prepare(stmt).run();
    }
  });

  it("rejects unauthenticated /mcp requests with 401", async () => {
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
    await res.arrayBuffer();
  });

  it("links tools to ui:// resources in tools/list", async () => {
    const body = await callMcp(tenant, "tools/list");
    const tools = (body.result as { tools: Array<{ name: string; _meta?: { ui?: { resourceUri?: string } } }> }).tools;

    const listOrders = tools.find((t) => t.name === "list_orders");
    const salesSummary = tools.find((t) => t.name === "get_sales_summary");
    const orderForm = tools.find((t) => t.name === "open_order_form");

    expect(listOrders?._meta?.ui?.resourceUri).toBe("ui://orders-table/index.html");
    expect(salesSummary?._meta?.ui?.resourceUri).toBe("ui://sales-chart/index.html");
    expect(orderForm?._meta?.ui?.resourceUri).toBe("ui://order-form/index.html");
  });

  it("serves self-contained HTML bundles for each ui:// resource", async () => {
    for (const uri of [
      "ui://orders-table/index.html",
      "ui://sales-chart/index.html",
      "ui://order-form/index.html",
    ]) {
      const body = await callMcp(tenant, "resources/read", { uri });
      const contents = (body.result as { contents: Array<{ mimeType: string; text: string }> }).contents;
      expect(contents[0].mimeType).toBe("text/html;profile=mcp-app");
      expect(contents[0].text).toContain("<div id=\"root\"></div>");
      expect(contents[0].text).not.toMatch(/<script[^>]+src=/i);
    }
  });

  it("returns tenant-scoped customers and products from open_order_form", async () => {
    const body = await callMcp(tenant, "tools/call", {
      name: "open_order_form",
      arguments: {},
    });
    const result = body.result as { content: Array<{ text: string }> };
    const seed = JSON.parse(result.content[0].text) as {
      customers: Array<{ customer_id: string }>;
      products: Array<{ product_id: string }>;
    };
    expect(seed.customers.length).toBeGreaterThan(0);
    expect(seed.products.length).toBeGreaterThan(0);
  });
});
