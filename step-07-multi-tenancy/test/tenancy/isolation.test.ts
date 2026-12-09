/// <reference types="vite/client" />
import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import migrationSql from "../../migrations/0001_better_auth.sql?raw";
import indexSource from "../../src/index.ts?raw";
import { mcpHandler } from "../../src/index";
import {
  createTenantEnvelope,
  resolveTenantContext,
  routeTenantDb,
  tenantKey,
  tenantObjectName,
  type TenantContext,
} from "../../src/tenant";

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

describe("step-07-multi-tenancy isolation", () => {
  beforeAll(async () => {
    const statements = migrationSql
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const stmt of statements) {
      await env.DB.prepare(stmt).run();
    }
  });

  it("builds tenant-scoped keys, DO names, and TenantEnvelope", () => {
    const ctx: TenantContext = {
      orgId: "org-123",
      userId: "user-456",
      role: "owner",
      tier: "shared",
      dbBindingName: "HYPERDRIVE_SHARED",
    };
    expect(tenantKey(ctx, "settings")).toBe("org:org-123:settings");
    expect(tenantObjectName(ctx, "sync")).toBe("org:org-123:sync");
    const envelope = createTenantEnvelope(ctx, { action: "export" });
    expect(envelope.orgId).toBe("org-123");
    expect(envelope.userId).toBe("user-456");
    expect(envelope.requestId).toBeTruthy();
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

  it("enforces live D1 membership, role demotion, and member removal on next call", async () => {
    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO organization (id, name, slug, createdAt) VALUES (?, ?, ?, ?)",
    )
      .bind("org-live", "Live Org", "live-org", now)
      .run();
    await env.DB.prepare(
      "INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 1, ?, ?)",
    )
      .bind("u-demoted", "Demoted User", "demoted@test.pk", now, now)
      .run();
    await env.DB.prepare(
      "INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)",
    )
      .bind("m-demoted", "org-live", "u-demoted", "member", now)
      .run();

    // Cannot switch to an org user doesn't belong to (returns null)
    const wrongOrg = await resolveTenantContext(
      env.DB,
      "",
      "u-demoted",
      "org-other",
    );
    expect(wrongOrg).toBeNull();

    const liveCtx = await resolveTenantContext(
      env.DB,
      "",
      "u-demoted",
      "org-live",
    );
    expect(liveCtx?.orgId).toBe("org-live");
    expect(liveCtx?.role).toBe("member");

    // Demoted/member user is denied admin-only update_company_settings
    const denied = await callMcpTool(liveCtx!, "update_company_settings", {
      currency: "PKR",
    });
    expect(denied.isError).toBe(true);
    expect(denied.content[0].text).toContain("403 Forbidden");

    // Removed member loses access on the very next call
    await env.DB.prepare("DELETE FROM member WHERE id = ?")
      .bind("m-demoted")
      .run();
    const afterRemoval = await resolveTenantContext(
      env.DB,
      "",
      "u-demoted",
      "org-live",
    );
    expect(afterRemoval).toBeNull();
  });

  it("isolates shared-tier Company A from dedicated-tier Company B across DB, RLS, and KV", async () => {
    const orgA = `org-shared-${crypto.randomUUID().slice(0, 6)}`;
    const orgB = `org-ent-${crypto.randomUUID().slice(0, 6)}`;

    const tenantA: TenantContext = {
      orgId: orgA,
      userId: "user-a",
      role: "owner",
      tier: "shared",
      dbBindingName: "HYPERDRIVE_SHARED",
    };
    const tenantB: TenantContext = {
      orgId: orgB,
      userId: "user-b",
      role: "owner",
      tier: "enterprise",
      dbBindingName: "HYPERDRIVE_ENTERPRISE",
    };

    // Company A creates an order on shared DB
    const createdA = await callMcpTool(tenantA, "create_order", {
      customerId: "cust-kf",
      orderDate: "2026-12-09",
      items: [{ productId: "prod-rice", quantity: 2 }],
    });
    expect(createdA.isError).toBeUndefined();
    const orderA = JSON.parse(createdA.content[0].text) as { orderId: string };

    // Company B (enterprise DB) cannot see Company A's order even without a WHERE clause (RLS + separate DB)
    const bRows = await routeTenantDb(tenantB, env, async (client) => {
      const res = await client.query(
        "SELECT order_id FROM orders WHERE order_id = $1",
        [orderA.orderId],
      );
      return res.rows;
    });
    expect(bRows).toHaveLength(0);

    // Company A updates its KV-cached settings; Company B still has default USD
    const updA = await callMcpTool(tenantA, "update_company_settings", {
      currency: "PKR",
      salesThreshold: 5000,
    });
    expect(updA.isError).toBeUndefined();

    const getB = await callMcpTool(tenantB, "get_company_settings");
    expect(getB.isError).toBeUndefined();
    expect(getB.content[0].text).toContain("USD");
  });

  it("ensures no tool accepts org_id or user_id as input", () => {
    expect(indexSource).not.toMatch(/org_id\s*:\s*z\./);
    expect(indexSource).not.toMatch(/user_id\s*:\s*z\./);
  });
});
