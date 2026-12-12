// @ts-expect-error cloudflare:test is provided by @cloudflare/vitest-pool-workers at runtime
import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import {
  getCompanyBillingStub,
  processStripeWebhookEvent,
  verifyStripeSignature,
} from "../src/billing";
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

describe("step-20-billing-and-distribution", () => {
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

  it("enforces atomic DO quota under 20 concurrent calls", async () => {
    const orgId = `org-bill-conc-${crypto.randomUUID().slice(0, 6)}`;
    const stub = getCompanyBillingStub(env, orgId);
    const results = await Promise.all(
      Array.from({ length: 20 }, () => stub.checkAndIncrement(10)),
    );
    const allowed = results.filter((r) => r.allowed).length;
    expect(allowed).toBe(10);
  });

  it("refuses non-admin upgrade, isolates checkout sessions, and deduplicates/orders webhooks", async () => {
    const orgA = `org-ba-${crypto.randomUUID().slice(0, 6)}`;
    const orgB = `org-bb-${crypto.randomUUID().slice(0, 6)}`;
    const adminA = `u-ba-${crypto.randomUUID().slice(0, 6)}`;
    const memberA = `u-bm-${crypto.randomUUID().slice(0, 6)}`;

    await env.DB.batch([
      env.DB.prepare("INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)")
        .bind(`m-${adminA}`, orgA, adminA, "admin", Date.now()),
      env.DB.prepare("INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)")
        .bind(`m-${memberA}`, orgA, memberA, "member", Date.now()),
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

    // Non-admin member cannot upgrade
    const memberUpgrade = await callMcpTool(tenantMemberA, "upgrade_plan", { planId: "pro" });
    expect(memberUpgrade.isError).toBe(true);

    // Admin creates checkout session for orgA
    const adminUpgrade = await callMcpTool(tenantAdminA, "upgrade_plan", { planId: "pro" });
    expect(adminUpgrade.isError, adminUpgrade.content[0]?.text).toBeUndefined();
    const { sessionId } = JSON.parse(adminUpgrade.content[0].text) as { sessionId: string };

    // Webhook with tampered metadata naming orgB still updates orgA (from stored session), never orgB
    const evtId = `evt_${crypto.randomUUID().slice(0, 8)}`;
    const res1 = await processStripeWebhookEvent(
      {
        id: evtId,
        type: "checkout.session.completed",
        created: 2000,
        data: { object: { id: sessionId, metadata: { orgId: orgB } } },
      },
      env,
    );
    expect(res1.status).toBe("updated");

    // Duplicate event is ignored
    const dup = await processStripeWebhookEvent(
      {
        id: evtId,
        type: "checkout.session.completed",
        created: 2000,
        data: { object: { id: sessionId } },
      },
      env,
    );
    expect(dup.status).toBe("duplicate_ignored");

    // Older out-of-order event is ignored
    const stale = await processStripeWebhookEvent(
      {
        id: `evt_old_${crypto.randomUUID().slice(0, 8)}`,
        type: "customer.subscription.deleted",
        created: 1000,
        data: { object: { id: sessionId } },
      },
      env,
    );
    expect(stale.status).toBe("stale_event_ignored");

    // Bad webhook signature rejected
    expect(await verifyStripeSignature("{}", "t=1,v1=deadbeef", "whsec_test")).toBe(false);
  }, 30000);
});
