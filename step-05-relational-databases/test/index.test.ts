/// <reference types="vite/client" />
import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import migrationSql from "../migrations/0001_better_auth.sql?raw";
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

describe("step-05-relational-databases", () => {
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

  it("enforces admin-only list_company_members", async () => {
    await env.DB.prepare(
      "INSERT INTO organization (id, name, slug, createdAt) VALUES (?, ?, ?, ?)",
    )
      .bind("org-1", "Acme Corp", "acme-corp", new Date().toISOString())
      .run();

    await env.DB.prepare(
      "INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)",
    )
      .bind(
        "user-owner",
        "Owner User",
        "owner@acme.test",
        new Date().toISOString(),
        new Date().toISOString(),
      )
      .run();

    await env.DB.prepare(
      "INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)",
    )
      .bind(
        "user-member",
        "Member User",
        "member@acme.test",
        new Date().toISOString(),
        new Date().toISOString(),
      )
      .run();

    await env.DB.prepare(
      "INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)",
    )
      .bind("mem-1", "org-1", "user-owner", "owner", new Date().toISOString())
      .run();

    await env.DB.prepare(
      "INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)",
    )
      .bind("mem-2", "org-1", "user-member", "member", new Date().toISOString())
      .run();

    const denied = await callMcpTool(
      { userId: "user-member", orgId: "org-1", role: "member" },
      "list_company_members",
    );
    expect(denied.isError).toBe(true);
    expect(denied.content[0].text).toContain("Permission denied");

    const allowed = await callMcpTool(
      { userId: "user-owner", orgId: "org-1", role: "owner" },
      "list_company_members",
    );
    expect(allowed.isError).toBeUndefined();
    expect(allowed.content[0].text).toContain("owner@acme.test");
  });

  it("answers business questions and compares flat vs 3NF designs against Neon", async () => {
    if (!env.DATABASE_URL) {
      throw new Error(
        "DATABASE_URL is not set in .dev.vars — add your Neon step-05 connection string before running tests.",
      );
    }

    const owner = { userId: "user-owner", orgId: "demo-org", role: "owner" };

    const schemaRes = await callMcpTool(owner, "describe_schema");
    expect(schemaRes.isError).toBeUndefined();
    expect(schemaRes.content[0].text).toContain("order_items");
    expect(schemaRes.content[0].text).toContain("customers");

    const revenueRes = await callMcpTool(owner, "answer_business_question", {
      question: "monthly_revenue",
    });
    expect(revenueRes.isError).toBeUndefined();
    expect(revenueRes.content[0].text).toContain("2026-01");

    const compareRes = await callMcpTool(owner, "compare_designs", {
      topic: "customer_cities",
    });
    expect(compareRes.isError).toBeUndefined();
    expect(compareRes.content[0].text).toContain("Karachi Foods");
    expect(compareRes.content[0].text).toContain("Lahore");
  });
});
