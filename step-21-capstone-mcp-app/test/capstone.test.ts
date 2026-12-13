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

describe("step-21-capstone-mcp-app (Stockroom Inventory)", () => {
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

  it("isolates inventory, purchase orders, and PO drafts across two companies", async () => {
    const orgA = `org-cap-a-${crypto.randomUUID().slice(0, 6)}`;
    const orgB = `org-cap-b-${crypto.randomUUID().slice(0, 6)}`;
    const adminA = `u-ca-${crypto.randomUUID().slice(0, 6)}`;
    const memberA = `u-cm-${crypto.randomUUID().slice(0, 6)}`;
    const adminB = `u-cb-${crypto.randomUUID().slice(0, 6)}`;

    await env.DB.batch([
      env.DB.prepare("INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)")
        .bind(`m-${adminA}`, orgA, adminA, "admin", Date.now()),
      env.DB.prepare("INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)")
        .bind(`m-${memberA}`, orgA, memberA, "member", Date.now()),
      env.DB.prepare("INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)")
        .bind(`m-${adminB}`, orgB, adminB, "admin", Date.now()),
    ]);

    const tenantAdminA: TenantContext = {
      orgId: orgA,
      userId: adminA,
      role: "admin",
      tier: "shared",
      dbBindingName: "HYPERDRIVE_SHARED",
    };
    const tenantMemberA: TenantContext = {
      ...tenantAdminA,
      userId: memberA,
      role: "member",
    };
    const tenantAdminB: TenantContext = {
      orgId: orgB,
      userId: adminB,
      role: "admin",
      tier: "shared",
      dbBindingName: "HYPERDRIVE_SHARED",
    };

    // 1. list_stock seeds and returns orgA inventory
    const stockA = await callMcpTool(tenantAdminA, "list_stock", {});
    expect(stockA.isError, stockA.content[0]?.text).toBeUndefined();
    expect(stockA.content[0].text).toContain("SKU-RICE-25");

    // 2. create_purchase_order in orgA
    const poRes = await callMcpTool(tenantAdminA, "create_purchase_order", {
      supplierId: "sup-karachi",
      sku: "SKU-RICE-25",
      quantity: 20,
    });
    expect(poRes.isError, poRes.content[0]?.text).toBeUndefined();
    const { poId } = JSON.parse(poRes.content[0].text) as { poId: string };

    // 3. Non-admin member cannot approve PO; orgB admin cannot approve orgA's PO
    const memberApprove = await callMcpTool(tenantMemberA, "approve_purchase_order", { poId });
    expect(memberApprove.isError).toBe(true);
    const crossOrgApprove = await callMcpTool(tenantAdminB, "approve_purchase_order", { poId });
    expect(crossOrgApprove.isError).toBe(true);

    // 4. AdminA approves PO
    const adminApprove = await callMcpTool(tenantAdminA, "approve_purchase_order", { poId });
    expect(adminApprove.isError).toBeUndefined();
    expect(adminApprove.content[0].text).toContain("approved");

    // 5. PoDraftDO isolates drafts between orgA and orgB
    await callMcpTool(tenantAdminA, "add_to_po_draft", {
      supplierId: "sup-karachi",
      sku: "SKU-RICE-25",
      quantity: 5,
    });
    const draftB = await callMcpTool(tenantAdminB, "view_po_draft", {});
    expect(draftB.content[0].text).not.toContain("SKU-RICE-25");
  }, 60000);
});
