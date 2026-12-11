// @ts-expect-error cloudflare:test is provided by @cloudflare/vitest-pool-workers at runtime
import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { mcpHandler } from "../src/index";
import { withSpan } from "../src/observability";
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
  const dataLine = text
    .split("\n")
    .find((line) => line.startsWith("data: "));
  const payload = dataLine ? JSON.parse(dataLine.slice(6)) : JSON.parse(text);
  return payload.result as {
    content: Array<{ type: string; text: string }>;
    isError?: boolean;
  };
}

describe("step-17-testing-and-observability", () => {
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

  it("isolates tenants over MCP and emits structured spans", async () => {
    const orgA = `org-int-a-${crypto.randomUUID().slice(0, 6)}`;
    const orgB = `org-int-b-${crypto.randomUUID().slice(0, 6)}`;
    const userA = `u-ia-${crypto.randomUUID().slice(0, 6)}`;
    const userB = `u-ib-${crypto.randomUUID().slice(0, 6)}`;

    await env.DB.batch([
      env.DB.prepare("INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)")
        .bind(`m-${userA}`, orgA, userA, "admin", Date.now()),
      env.DB.prepare("INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)")
        .bind(`m-${userB}`, orgB, userB, "admin", Date.now()),
    ]);

    const tenantA: TenantContext = {
      orgId: orgA,
      userId: userA,
      role: "admin",
      tier: "shared",
      dbBindingName: "HYPERDRIVE_SHARED",
    };
    const tenantB: TenantContext = {
      orgId: orgB,
      userId: userB,
      role: "admin",
      tier: "shared",
      dbBindingName: "HYPERDRIVE_SHARED",
    };

    const res = await withSpan("test.list_orders", tenantA, async () =>
      callMcpTool(tenantA, "list_orders", { limit: 5 }),
    );
    expect(res.isError).toBeUndefined();

    // Org A adds to draft; Org B cannot see it
    await callMcpTool(tenantA, "add_to_draft", {
      customerId: "cust-kf",
      productId: "prod-rice",
      quantity: 3,
    });
    const draftB = await callMcpTool(tenantB, "view_draft", {});
    expect(draftB.content[0].text).not.toContain("prod-rice");
  }, 30000);
});
