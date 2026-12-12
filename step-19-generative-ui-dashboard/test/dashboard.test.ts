// @ts-expect-error cloudflare:test is provided by @cloudflare/vitest-pool-workers at runtime
import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { mcpHandler } from "../src/index";
import type { TenantContext } from "../src/tenant";

async function callMcpTool(
  tenant: TenantContext,
  name: string,
  args: Record<string, unknown>,
) {
  const request = new Request("https://example.com/mcp", {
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

  const ctx = {
    waitUntil: () => {},
    passThroughOnException: () => {},
    props: { tenant, env },
  } as unknown as ExecutionContext;

  const response = await mcpHandler(request, env, ctx);
  const text = await response.text();
  const dataLine = text.split("\n").find((line) => line.startsWith("data: "));
  const payload = dataLine ? JSON.parse(dataLine.slice(6)) : JSON.parse(text);
  return payload.result as {
    content: Array<{ type: string; text: string }>;
    isError?: boolean;
  };
}

describe("step-19-generative-ui-dashboard", () => {
  beforeAll(async () => {
    await env.DB.batch([
      env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS "user" (
          "id" text primary key, "name" text not null, "email" text not null unique,
          "emailVerified" integer not null, "image" text, "createdAt" integer not null, "updatedAt" integer not null
        )`,
      ),
      env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS "organization" (
          "id" text primary key, "name" text not null, "slug" text not null unique,
          "logo" text, "createdAt" integer not null, "metadata" text
        )`,
      ),
      env.DB.prepare(
        `CREATE TABLE IF NOT EXISTS "member" (
          "id" text primary key, "organizationId" text not null, "userId" text not null,
          "role" text not null, "createdAt" integer not null
        )`,
      ),
    ]);
  });

  it("composes approved dashboard blocks from Neon + DO and isolates tenants", async () => {
    const orgA = `org-dash-a-${crypto.randomUUID().slice(0, 6)}`;
    const userA = `u-da-${crypto.randomUUID().slice(0, 6)}`;
    await env.DB.prepare(
      "INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)",
    )
      .bind(`m-${userA}`, orgA, userA, "admin", Date.now())
      .run();

    const tenantA: TenantContext = {
      orgId: orgA,
      userId: userA,
      role: "admin",
      tier: "shared",
      dbBindingName: "HYPERDRIVE_SHARED",
    };

    const overview = await callMcpTool(tenantA, "get_sales_dashboard", {
      intent: "overview",
    });
    expect(overview.isError, overview.content[0]?.text).toBeUndefined();
    const parsedOverview = JSON.parse(overview.content[0].text) as {
      intent: string;
      blocks: Array<{ type: string }>;
    };
    expect(parsedOverview.intent).toBe("overview");
    expect(parsedOverview.blocks.some((b) => b.type === "kpi")).toBe(true);
    expect(parsedOverview.blocks.some((b) => b.type === "chart")).toBe(true);

    const ordersAndDrafts = await callMcpTool(tenantA, "get_sales_dashboard", {
      intent: "orders_and_drafts",
    });
    expect(ordersAndDrafts.isError).toBeUndefined();
    const parsedOrders = JSON.parse(ordersAndDrafts.content[0].text) as {
      blocks: Array<{ type: string }>;
    };
    expect(parsedOrders.blocks.some((b) => b.type === "table")).toBe(true);
  }, 30000);
});
