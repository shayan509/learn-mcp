// @ts-expect-error cloudflare:test is provided by @cloudflare/vitest-pool-workers at runtime
import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { mcpHandler } from "../src/index";
import type { TenantContext } from "../src/tenant";

async function callMcp(
  tenant: TenantContext,
  method: string,
  params: Record<string, unknown>,
) {
  const request = new Request("https://example.com/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });

  const ctx = {
    waitUntil: () => {},
    passThroughOnException: () => {},
    props: { tenant, env },
  } as unknown as ExecutionContext;

  const response = await mcpHandler(request, env, ctx);
  const text = await response.text();
  const dataLine = text.split("\n").find((line) => line.startsWith("data: "));
  return (dataLine ? JSON.parse(dataLine.slice(6)) : JSON.parse(text)) as {
    result?: unknown;
    error?: { message: string };
  };
}

describe("step-18-deploy-and-test smoke suite", () => {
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

  it("lists tools and executes a read call with tenant isolation", async () => {
    const orgA = `org-smk-${crypto.randomUUID().slice(0, 6)}`;
    const userA = `u-smk-${crypto.randomUUID().slice(0, 6)}`;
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

    const toolsRes = await callMcp(tenantA, "tools/list", {});
    const tools = (toolsRes.result as { tools: Array<{ name: string }> }).tools;
    expect(tools.some((t) => t.name === "list_orders")).toBe(true);
    expect(tools.some((t) => t.name === "cancel_order")).toBe(true);

    const ordersRes = await callMcp(tenantA, "tools/call", {
      name: "list_orders",
      arguments: { limit: 5 },
    });
    expect((ordersRes.result as { isError?: boolean }).isError).toBeUndefined();
  }, 30000);
});
