/// <reference types="vite/client" />
import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import migrationSql from "../migrations/0001_better_auth.sql?raw";
import { mcpHandler } from "../src/index";
import type { TenantContext } from "../src/tenant";
import { getUserStateStub } from "../src/user-state";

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

describe("step-11-durable-objects", () => {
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

  it("isolates UserState Durable Objects by orgId even for the same userId", async () => {
    const t1: TenantContext = {
      orgId: `org-1-${crypto.randomUUID().slice(0, 6)}`,
      userId: "shared-user-id",
      role: "owner",
      tier: "shared",
      dbBindingName: "HYPERDRIVE_SHARED",
    };
    const t2: TenantContext = {
      orgId: `org-2-${crypto.randomUUID().slice(0, 6)}`,
      userId: "shared-user-id",
      role: "owner",
      tier: "shared",
      dbBindingName: "HYPERDRIVE_SHARED",
    };

    const stub1 = getUserStateStub(env, t1);
    const stub2 = getUserStateStub(env, t2);

    await stub1.addToDraft({
      customerId: "cust-kf",
      productId: "prod-rice",
      quantity: 5,
    });

    const draft1 = await stub1.getDraft();
    const draft2 = await stub2.getDraft();
    expect(draft1?.items).toHaveLength(1);
    expect(draft2).toBeNull();
  });

  it("builds a draft order over multiple calls, submits to Neon, and clears draft", async () => {
    const tenant: TenantContext = {
      orgId: "demo-org",
      userId: `u-draft-${crypto.randomUUID().slice(0, 6)}`,
      role: "owner",
      tier: "shared",
      dbBindingName: "HYPERDRIVE_SHARED",
    };

    const add1 = await callMcpTool(tenant, "add_to_draft", {
      customerId: "cust-kf",
      productId: "prod-rice",
      quantity: 2,
    });
    expect(add1.isError).toBeUndefined();

    const view = await callMcpTool(tenant, "view_draft");
    expect(view.content[0].text).toContain("prod-rice");

    const submitted = await callMcpTool(tenant, "submit_draft");
    expect(submitted.isError).toBeUndefined();
    expect(submitted.content[0].text).toContain("ORD-");

    const viewAfter = await callMcpTool(tenant, "view_draft");
    expect(viewAfter.content[0].text).toContain("No active draft");
  });

  it("enforces exact 20/min per-user write rate limit on simultaneous calls", async () => {
    const tenant: TenantContext = {
      orgId: "demo-org",
      userId: `u-rate-${crypto.randomUUID().slice(0, 6)}`,
      role: "owner",
      tier: "shared",
      dbBindingName: "HYPERDRIVE_SHARED",
    };

    const results = await Promise.all(
      Array.from({ length: 21 }, () =>
        callMcpTool(tenant, "add_to_draft", {
          customerId: "cust-kf",
          productId: "prod-rice",
          quantity: 1,
        }),
      ),
    );

    const rejected = results.filter((r) => r.isError === true);
    expect(rejected.length).toBe(1);
    expect(rejected[0].content[0].text).toContain("Rate limit exceeded");
  });
});
