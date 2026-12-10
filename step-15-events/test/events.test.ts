// @ts-expect-error cloudflare:test is provided by @cloudflare/vitest-pool-workers at runtime
import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { processEventBatch, validateWebhookUrl, type DomainEventPayload } from "../src/events";
import { mcpHandler } from "../src/index";
import { createTenantEnvelope, type TenantContext } from "../src/tenant";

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

describe("step-15-events", () => {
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

  it("validates webhook URLs against SSRF", () => {
    expect(validateWebhookUrl("http://example.com/hook").ok).toBe(false);
    expect(validateWebhookUrl("https://localhost/hook").ok).toBe(false);
    expect(validateWebhookUrl("https://127.0.0.1/hook").ok).toBe(false);
    expect(validateWebhookUrl("https://10.0.0.5/hook").ok).toBe(false);
    expect(validateWebhookUrl("https://192.168.1.1/hook").ok).toBe(false);
    expect(validateWebhookUrl("https://example.com/hook").ok).toBe(true);
  });

  it("emits order.created, isolates events per tenant, and deduplicates queue delivery", async () => {
    const orgA = `org-ev-a-${crypto.randomUUID().slice(0, 6)}`;
    const orgB = `org-ev-b-${crypto.randomUUID().slice(0, 6)}`;
    const userA = `u-ea-${crypto.randomUUID().slice(0, 6)}`;
    const userB = `u-eb-${crypto.randomUUID().slice(0, 6)}`;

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

    const created = await callMcpTool(tenantA, "create_order", {
      customerId: "cust-kf",
      items: [{ productId: "prod-rice", quantity: 2 }],
      orderDate: "2026-12-10",
    });
    expect(created.isError, created.content[0]?.text).toBeUndefined();
    const { events } = JSON.parse(created.content[0].text) as {
      events: DomainEventPayload[];
    };
    expect(events.length).toBeGreaterThanOrEqual(1);
    expect(events[0].eventType).toBe("order.created");

    // Org A sees its event via list_recent_events; Org B sees 0 events
    const listA = await callMcpTool(tenantA, "list_recent_events", {});
    expect(listA.content[0].text).toContain(events[0].eventId);

    const listB = await callMcpTool(tenantB, "list_recent_events", {});
    expect(listB.content[0].text).not.toContain(events[0].eventId);

    // Idempotent queue delivery: local queue consumer or first call claims it; second call skips duplicate
    const envelope = createTenantEnvelope(tenantA, events[0]);
    await processEventBatch(envelope, env);
    const second = await processEventBatch(envelope, env);
    expect(second.skippedDuplicate).toBe(true);
  }, 60000);
});
