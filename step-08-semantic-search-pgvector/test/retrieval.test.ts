/// <reference types="vite/client" />
import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import migrationSql from "../migrations/0001_better_auth.sql?raw";
import { EMBEDDING_DIMS, embedTexts } from "../src/embed";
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

describe("step-08-semantic-search-pgvector", () => {
  beforeAll(async () => {
    const statements = migrationSql
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      await env.DB.prepare(stmt).run();
    }
  });

  it("produces 1024-dimensional embeddings", async () => {
    const [vec] = await embedTexts(["New customer discount rule"], {
      USE_TEST_EMBEDDER: "1",
    });
    expect(vec).toHaveLength(EMBEDDING_DIMS);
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

  it("cites matching policy passages, abstains off-topic, and isolates tenants", async () => {
    const orgA: TenantContext = {
      orgId: "demo-org",
      userId: "user-a",
      role: "owner",
      tier: "shared",
      dbBindingName: "HYPERDRIVE_SHARED",
    };
    const orgB: TenantContext = {
      orgId: `isolated-${crypto.randomUUID().slice(0, 6)}`,
      userId: "user-b",
      role: "member",
      tier: "shared",
      dbBindingName: "HYPERDRIVE_SHARED",
    };

    // Company A gets cited answer
    const hit = await callMcpTool(orgA, "search_sales_policy", {
      question: "What discount can a new customer get?",
    });
    expect(hit.isError).toBeUndefined();
    const hitData = JSON.parse(hit.content[0].text) as {
      abstained: boolean;
      passages: Array<{ documentId: string; lineNumber: number }>;
    };
    expect(hitData.abstained).toBe(false);
    expect(hitData.passages[0].documentId).toBe("sales-policy-2026");
    expect(hitData.passages[0].lineNumber).toBe(1);

    // Off-topic question abstains
    const miss = await callMcpTool(orgA, "search_sales_policy", {
      question: "Where is the nearest lunar launchpad?",
    });
    const missData = JSON.parse(miss.content[0].text) as {
      abstained: boolean;
      passages: unknown[];
    };
    expect(missData.abstained).toBe(true);
    expect(missData.passages).toHaveLength(0);

    // Company B (no policies) never sees Company A's passages
    const isolated = await callMcpTool(orgB, "search_sales_policy", {
      question: "What discount can a new customer get?",
    });
    const isoData = JSON.parse(isolated.content[0].text) as {
      abstained: boolean;
      passages: unknown[];
    };
    expect(isoData.abstained).toBe(true);
    expect(isoData.passages).toHaveLength(0);

    // Member cannot call add_policy_document
    const denied = await callMcpTool(orgB, "add_policy_document", {
      documentId: "test-doc",
      title: "Test",
      content: "1. Rule one",
    });
    expect(denied.isError).toBe(true);
    expect(denied.content[0].text).toContain("403 Forbidden");
  });

  it("finds products by meaning", async () => {
    const orgA: TenantContext = {
      orgId: "demo-org",
      userId: "user-a",
      role: "owner",
      tier: "shared",
      dbBindingName: "HYPERDRIVE_SHARED",
    };
    const res = await callMcpTool(orgA, "find_products", {
      query: "cooking oil for commercial kitchens",
    });
    expect(res.isError).toBeUndefined();
    expect(res.content[0].text).toContain("Cooking Oil 5L");
  });
});
