/// <reference types="vite/client" />
import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it, vi } from "vitest";
import migrationSql from "../migrations/0001_better_auth.sql?raw";
import { fetchClientMetadataResource } from "../src/auth";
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

describe("step-04-auth", () => {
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

  it("serves OAuth protected resource and authorization server metadata with CIMD", async () => {
    const prRes = await exports.default.fetch(
      "https://example.com/.well-known/oauth-protected-resource",
    );
    expect(prRes.status).toBe(200);
    const prJson = (await prRes.json()) as Record<string, unknown>;
    expect(prJson.resource).toBe("https://example.com/mcp");

    const asRes = await exports.default.fetch(
      "https://example.com/.well-known/oauth-authorization-server",
    );
    expect(asRes.status).toBe(200);
    const asJson = (await asRes.json()) as Record<string, unknown>;
    expect(asJson.client_id_metadata_document_supported).toBe(true);
    expect(asJson.registration_endpoint).toBeDefined();
  });

  it("auto-creates a personal organization on sign-up", async () => {
    const signUpRes = await exports.default.fetch(
      "https://example.com/api/auth/sign-up/email",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Ali Raza",
          email: "ali@stockroom.test",
          password: "Password123!",
        }),
      },
    );
    expect(signUpRes.status).toBe(200);
    const data = (await signUpRes.json()) as { user: { id: string } };
    expect(data.user.id).toBeTruthy();

    const memberRow = await env.DB.prepare(
      "SELECT organizationId, role FROM member WHERE userId = ?",
    )
      .bind(data.user.id)
      .first<{ organizationId: string; role: string }>();

    expect(memberRow).toBeTruthy();
    expect(memberRow?.role).toBe("owner");
  });

  it("isolates notes per user and enforces admin-only list_company_members", async () => {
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

    const ownerCtx = { userId: "user-owner", orgId: "org-1", role: "owner" };
    const memberCtx = { userId: "user-member", orgId: "org-1", role: "member" };

    // Owner creates a note; member must not see it.
    const created = await callMcpTool(ownerCtx, "create_note", {
      account: "Karachi Foods",
      title: "Private Owner Note",
      body: "Confidential pricing",
      category: "pricing",
    });
    expect(created.isError).toBeUndefined();

    const ownerList = await callMcpTool(ownerCtx, "list_notes", {});
    expect(ownerList.content[0].text).toContain("Private Owner Note");

    const memberList = await callMcpTool(memberCtx, "list_notes", {});
    expect(memberList.content[0].text).toBe("No customer account notes found.");

    // Member is denied list_company_members; owner succeeds.
    const deniedMembers = await callMcpTool(
      memberCtx,
      "list_company_members",
      {},
    );
    expect(deniedMembers.isError).toBe(true);
    expect(deniedMembers.content[0].text).toContain("Permission denied");

    const allowedMembers = await callMcpTool(
      ownerCtx,
      "list_company_members",
      {},
    );
    expect(allowedMembers.isError).toBeUndefined();
    expect(allowedMembers.content[0].text).toContain("owner@acme.test");
    expect(allowedMembers.content[0].text).toContain("member@acme.test");
  });

  it("serves hardened /login UI with Log In and Sign Up navigation", async () => {
    const res = await exports.default.fetch("https://example.com/login");
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Content-Security-Policy")).toContain(
      "frame-ancestors 'none'",
    );

    const html = await res.text();
    expect(html).toContain("Log In");
    expect(html).toContain("Sign Up");
    expect(html).toContain("Create new account");
    expect(html).toContain("Already have an account?");
    expect(html).toContain("MCP HUB");
  });

  it("redirects unauthenticated /dashboard to /login and renders workspace when signed in", async () => {
    const unauthRes = await exports.default.fetch(
      "https://example.com/dashboard",
      { redirect: "manual" },
    );
    expect(unauthRes.status).toBe(302);
    expect(unauthRes.headers.get("Location")).toBe("https://example.com/login");
    await unauthRes.arrayBuffer();

    const signUpRes = await exports.default.fetch(
      "https://example.com/api/auth/sign-up/email",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Sara Khan",
          email: "sara@stockroom.test",
          password: "Password123!",
        }),
      },
    );
    expect(signUpRes.status).toBe(200);
    const setCookie = signUpRes.headers.get("set-cookie") ?? "";
    await signUpRes.arrayBuffer();
    const cookieHeader = setCookie.split(";")[0];
    expect(cookieHeader).toBeTruthy();

    const dashRes = await exports.default.fetch(
      "https://example.com/dashboard",
      {
        headers: { Cookie: cookieHeader },
      },
    );
    expect(dashRes.status).toBe(200);
    const dashHtml = await dashRes.text();
    expect(dashHtml).toContain("sara@stockroom.test");
    expect(dashHtml).toContain("Sara Khan&#39;s Workspace");
    expect(dashHtml).toContain("Log Out");
  });

  it("rejects short passwords on sign-up server-side", async () => {
    const res = await exports.default.fetch(
      "https://example.com/api/auth/sign-up/email",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Short Pass",
          email: "short@stockroom.test",
          password: "123",
        }),
      },
    );
    expect(res.status).toBe(400);
    await res.arrayBuffer();
  });

  it("refuses redirects and forwards conditional headers on CIMD metadata fetches", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(null, { status: 304 }));

    const res = await fetchClientMetadataResource(
      "https://chatgpt.com/oauth/client.json",
      { headers: { "If-None-Match": '"abc"' } },
    );

    expect(res.status).toBe(304);
    expect(fetchSpy).toHaveBeenCalledWith(
      "https://chatgpt.com/oauth/client.json",
      expect.objectContaining({
        redirect: "error",
        headers: { "If-None-Match": '"abc"' },
      }),
    );

    fetchSpy.mockRestore();
  });
});
