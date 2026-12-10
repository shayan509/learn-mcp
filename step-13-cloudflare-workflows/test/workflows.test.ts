// @ts-expect-error cloudflare:test is provided by @cloudflare/vitest-pool-workers at runtime
import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { mcpHandler } from "../src/index";
import type { TenantContext } from "../src/tenant";
import { publishReportWithAuthorityCheck } from "../src/workflows";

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

describe("step-13-cloudflare-workflows", () => {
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

  it("enforces tenant isolation, admin approval, and runtime authority re-check", async () => {
    const orgA = `org-wf-a-${crypto.randomUUID().slice(0, 6)}`;
    const orgB = `org-wf-b-${crypto.randomUUID().slice(0, 6)}`;
    const adminA = `u-admin-${crypto.randomUUID().slice(0, 6)}`;
    const memberA = `u-mem-${crypto.randomUUID().slice(0, 6)}`;
    const adminB = `u-b-${crypto.randomUUID().slice(0, 6)}`;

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

    const started = await callMcpTool(tenantAdminA, "start_sales_report", { year: 2026 });
    expect(started.isError, started.content[0]?.text).toBeUndefined();
    const { runId } = JSON.parse(started.content[0].text) as { runId: string };

    // Cross-tenant isolation: orgB cannot see or approve orgA's run
    const otherOrgStatus = await callMcpTool(tenantAdminB, "get_report_status", { runId });
    expect(otherOrgStatus.isError).toBe(true);
    const otherOrgApprove = await callMcpTool(tenantAdminB, "approve_report", { runId });
    expect(otherOrgApprove.isError).toBe(true);

    // Non-admin member cannot approve
    const memberApprove = await callMcpTool(tenantMemberA, "approve_report", { runId });
    expect(memberApprove.isError).toBe(true);

    // Wait for background Workflow to reach waiting_approval
    for (let i = 0; i < 20; i++) {
      const st = await callMcpTool(tenantAdminA, "get_report_status", { runId });
      if (st.content[0].text.includes("waiting_approval")) break;
      await new Promise((r) => setTimeout(r, 250));
    }

    // Runtime authority check: demote adminA to member before publish -> refused
    await env.DB.prepare("UPDATE member SET role = 'member' WHERE organizationId = ? AND userId = ?")
      .bind(orgA, adminA)
      .run();
    const refused = await publishReportWithAuthorityCheck(tenantAdminA, runId, adminA, env);
    expect(refused.published).toBe(false);

    const refusedStatus = await callMcpTool(tenantAdminA, "get_report_status", { runId });
    expect(refusedStatus.content[0].text).toContain("refused");

    // Re-promote adminA -> publish succeeds
    await env.DB.prepare("UPDATE member SET role = 'admin' WHERE organizationId = ? AND userId = ?")
      .bind(orgA, adminA)
      .run();
    const published = await publishReportWithAuthorityCheck(tenantAdminA, runId, adminA, env);
    expect(published.published).toBe(true);

    const publishedStatus = await callMcpTool(tenantAdminA, "get_report_status", { runId });
    expect(publishedStatus.content[0].text).toContain("published");
  }, 30000);
});
