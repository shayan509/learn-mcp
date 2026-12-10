// @ts-expect-error cloudflare:test is provided by @cloudflare/vitest-pool-workers at runtime
import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { mcpHandler } from "../src/index";
import type { TenantContext } from "../src/tenant";

async function callMcpJsonRpc(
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
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method,
      params,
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
  return (dataLine ? JSON.parse(dataLine.slice(6)) : JSON.parse(text)) as {
    result?: unknown;
    error?: { code: number; message: string };
  };
}

describe("step-14-tasks", () => {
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

  it("enforces task ownership, cancellation, and input_required D1 membership re-check", async () => {
    const orgA = `org-t-a-${crypto.randomUUID().slice(0, 6)}`;
    const orgB = `org-t-b-${crypto.randomUUID().slice(0, 6)}`;
    const userA = `u-ta-${crypto.randomUUID().slice(0, 6)}`;
    const userB = `u-tb-${crypto.randomUUID().slice(0, 6)}`;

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

    // 1. Start a 18-month report -> enters input_required
    const started = await callMcpJsonRpc(tenantA, "tools/call", {
      name: "generate_sales_report",
      arguments: { year: 2026, months: 18 },
    });
    const toolRes = started.result as { content: Array<{ text: string }>; isError?: boolean };
    expect(toolRes.isError).toBeUndefined();
    const { taskId } = JSON.parse(toolRes.content[0].text) as { taskId: string };

    // 2. Cross-tenant isolation: orgB tasks/get and tasks/cancel refuse with "not found"
    const foreignGet = await callMcpJsonRpc(tenantB, "tasks/get", { taskId });
    expect(foreignGet.error?.message).toContain("not found");
    const foreignCancel = await callMcpJsonRpc(tenantB, "tasks/cancel", { taskId });
    expect(foreignCancel.error?.message).toContain("not found");

    // 3. Owner tasks/get shows input_required
    const ownGet = await callMcpJsonRpc(tenantA, "tasks/get", { taskId });
    expect((ownGet.result as { status: string }).status).toBe("input_required");

    // 4. Remove userA from D1 while waiting -> tasks/update cancels the task
    await env.DB.prepare("DELETE FROM member WHERE organizationId = ? AND userId = ?")
      .bind(orgA, userA)
      .run();
    const afterRemoval = await callMcpJsonRpc(tenantA, "tasks/update", {
      taskId,
      confirmed: true,
    });
    expect((afterRemoval.result as { status: string }).status).toBe("cancelled");

    // 5. Start a 12-month report and cancel it via tasks/cancel
    await env.DB.prepare("INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)")
      .bind(`m2-${userA}`, orgA, userA, "admin", Date.now())
      .run();
    const started2 = await callMcpJsonRpc(tenantA, "tools/call", {
      name: "generate_sales_report",
      arguments: { year: 2026, months: 12 },
    });
    const { taskId: taskId2 } = JSON.parse(
      (started2.result as { content: Array<{ text: string }> }).content[0].text,
    ) as { taskId: string };

    const cancelled = await callMcpJsonRpc(tenantA, "tasks/cancel", { taskId: taskId2 });
    expect((cancelled.result as { status: string }).status).toBe("cancelled");
  }, 60000);
});
