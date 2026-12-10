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

describe("step-10-skills-over-mcp", () => {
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

  it("serves shared monthly-sales-review and private per-company company-playbook", async () => {
    const orgA: TenantContext = {
      orgId: `org-a-${crypto.randomUUID().slice(0, 6)}`,
      userId: "user-a",
      role: "owner",
      tier: "shared",
      dbBindingName: "HYPERDRIVE_SHARED",
    };
    const orgB: TenantContext = {
      orgId: `org-b-${crypto.randomUUID().slice(0, 6)}`,
      userId: "user-b",
      role: "member",
      tier: "shared",
      dbBindingName: "HYPERDRIVE_SHARED",
    };

    // Company A updates its playbook
    const updA = await callMcp(orgA, "tools/call", {
      name: "update_company_playbook",
      arguments: {
        salesTarget: "50,000 PKR/month",
        productTerms: "Net-15 only",
        signoffSteps: "VP Sales approval",
      },
    });
    expect((updA.result as { isError?: boolean }).isError).toBeUndefined();

    // Company A sees its own playbook in skills/get with cacheScope: private
    const getA = await callMcp(orgA, "skills/get", {
      name: "company-playbook",
    });
    const skillA = getA.result as {
      cacheScope: string;
      files: Array<{ digest: string; content: string }>;
    };
    expect(skillA.cacheScope).toBe("private");
    expect(skillA.files[0].content).toContain("50,000 PKR/month");

    // Company B never sees Company A's playbook via skills/get or resources/read
    const getB = await callMcp(orgB, "skills/get", {
      name: "company-playbook",
    });
    const skillB = getB.result as {
      cacheScope: string;
      files: Array<{ digest: string; content: string }>;
    };
    expect(skillB.cacheScope).toBe("private");
    expect(skillB.files[0].content).not.toContain("50,000 PKR/month");
    expect(skillB.files[0].digest).not.toBe(skillA.files[0].digest);

    // Member cannot call update_company_playbook
    const denied = await callMcp(orgB, "tools/call", {
      name: "update_company_playbook",
      arguments: { salesTarget: "100,000" },
    });
    expect((denied.result as { isError?: boolean }).isError).toBe(true);
  });
});
