import { requireMcpAuth } from "@better-auth/mcp";
import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import {
  completable,
  McpServer,
  ResourceTemplate,
} from "@modelcontextprotocol/server";
import { createMcpHandler, getMcpAuthContext } from "agents/mcp/server";
import { z } from "zod";
import { createAuth, createKysely } from "./auth";
import {
  renderConsentPage,
  renderDashboardPage,
  renderLoginPage,
} from "./ui";

const NOTE_CATEGORIES = ["follow_up", "pricing", "support", "general"] as const;
type NoteCategory = (typeof NOTE_CATEGORIES)[number];

interface StoredNote {
  id: string;
  account: string;
  title: string;
  body: string;
  category: NoteCategory;
  updatedAt: string;
}

interface TenantContext {
  userId: string;
  orgId: string;
  role: string;
  env: Env;
}

function getTenant(): TenantContext {
  const props = getMcpAuthContext()?.props as TenantContext | undefined;
  if (!props?.userId || !props?.orgId || !props?.env) {
    throw new Error("Missing authenticated tenant context");
  }
  return props;
}

function notePrefix(orgId: string, userId: string): string {
  return `org:${orgId}:user:${userId}:note:`;
}

function noteKey(orgId: string, userId: string, noteId: string): string {
  return `${notePrefix(orgId, userId)}${noteId}`;
}

export function createServer(): McpServer {
  const tenant = getTenant();
  const { NOTES, DB } = tenant.env;
  const prefix = notePrefix(tenant.orgId, tenant.userId);

  const server = new McpServer({
    name: "learn-mcp-step-04",
    version: "1.0.0",
  });

  server.registerTool(
    "list_notes",
    {
      title: "List Customer Notes",
      description:
        "List saved customer account notes for your authenticated workspace.",
      inputSchema: {
        category: z
          .enum(NOTE_CATEGORIES)
          .optional()
          .describe("Optional category filter."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(20)
          .describe("Maximum number of notes to return (1-50)."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ category, limit }) => {
      const listed = await NOTES.list({ prefix });
      const notes: StoredNote[] = [];

      for (const key of listed.keys) {
        const raw = await NOTES.get<StoredNote>(key.name, "json");
        if (!raw) continue;
        if (category && raw.category !== category) continue;
        notes.push({
          id: raw.id,
          account: raw.account,
          title: raw.title,
          body: raw.body,
          category: raw.category,
          updatedAt: raw.updatedAt,
        });
      }

      notes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      const sliced = notes.slice(0, limit).map((n) => ({
        id: n.id,
        account: n.account,
        title: n.title,
        category: n.category,
        updatedAt: n.updatedAt,
      }));

      return {
        content: [
          {
            type: "text",
            text:
              sliced.length === 0
                ? "No customer account notes found."
                : JSON.stringify(sliced, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    "get_note",
    {
      title: "Get Customer Note",
      description: "Retrieve a single customer account note by ID.",
      inputSchema: {
        id: z.string().min(1).describe("The note ID to retrieve."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      const note = await NOTES.get<StoredNote>(
        noteKey(tenant.orgId, tenant.userId, id),
        "json",
      );
      if (!note) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Note '${id}' not found. Call list_notes to see available IDs.`,
            },
          ],
        };
      }
      return {
        content: [{ type: "text", text: JSON.stringify(note, null, 2) }],
      };
    },
  );

  server.registerTool(
    "create_note",
    {
      title: "Create Customer Note",
      description: "Create and save a new customer account note.",
      inputSchema: {
        account: z.string().min(1).max(120).describe("Customer account name."),
        title: z.string().min(1).max(200).describe("Short note title."),
        body: z.string().min(1).max(4000).describe("Full note details."),
        category: z
          .enum(NOTE_CATEGORIES)
          .default("general")
          .describe("Note category."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ account, title, body, category }) => {
      const id = crypto.randomUUID().slice(0, 8);
      const note: StoredNote = {
        id,
        account,
        title,
        body,
        category,
        updatedAt: new Date().toISOString(),
      };
      await NOTES.put(
        noteKey(tenant.orgId, tenant.userId, id),
        JSON.stringify(note),
      );
      void mcpHandler.notify.resourcesChanged();
      return {
        content: [
          {
            type: "text",
            text: `Saved note ${id} for ${account}: ${title}`,
          },
        ],
      };
    },
  );

  server.registerTool(
    "delete_note",
    {
      title: "Delete Customer Note",
      description: "Permanently delete a customer account note by ID.",
      inputSchema: {
        id: z.string().min(1).describe("The note ID to delete."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ id }) => {
      const key = noteKey(tenant.orgId, tenant.userId, id);
      const existing = await NOTES.get(key);
      if (!existing) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text: `Note '${id}' not found. Call list_notes to see available IDs.`,
            },
          ],
        };
      }
      await NOTES.delete(key);
      void mcpHandler.notify.resourcesChanged();
      return {
        content: [{ type: "text", text: `Deleted note ${id}.` }],
      };
    },
  );

  server.registerTool(
    "list_company_members",
    {
      title: "List Company Members",
      description:
        "List all members and roles in your company organization (admin or owner only).",
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      if (tenant.role !== "admin" && tenant.role !== "owner") {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: "Permission denied: only organization admins or owners can list company members.",
            },
          ],
        };
      }

      const kysely = createKysely(DB);
      const rows = await kysely
        .selectFrom("member")
        .innerJoin("user", "user.id", "member.userId")
        .select([
          "user.id as userId",
          "user.name as name",
          "user.email as email",
          "member.role as role",
          "member.createdAt as joinedAt",
        ])
        .where("member.organizationId", "=", tenant.orgId)
        .execute();

      return {
        content: [
          { type: "text" as const, text: JSON.stringify(rows, null, 2) },
        ],
      };
    },
  );

  server.registerResource(
    "account-note",
    new ResourceTemplate("note://{id}", {
      list: async () => {
        const listed = await NOTES.list({ prefix });
        const resources = [];
        for (const key of listed.keys) {
          const note = await NOTES.get<StoredNote>(key.name, "json");
          if (!note) continue;
          resources.push({
            uri: `note://${note.id}`,
            name: `${note.account}: ${note.title}`,
            description: `${note.category} note updated ${note.updatedAt}`,
            mimeType: "application/json",
          });
        }
        return { resources };
      },
    }),
    {
      title: "Customer Account Note",
      description: "Full JSON record of a customer account note.",
      mimeType: "application/json",
    },
    async (uri, { id }) => {
      const noteId = Array.isArray(id) ? id[0] : id;
      const note = await NOTES.get<StoredNote>(
        noteKey(tenant.orgId, tenant.userId, noteId),
        "json",
      );
      if (!note) {
        return { contents: [] };
      }
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify(note, null, 2),
          },
        ],
      };
    },
  );

  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize Customer Notes",
      description:
        "Generate a structured summary of saved customer account notes.",
      argsSchema: {
        category: completable(
          z
            .enum(NOTE_CATEGORIES)
            .optional()
            .describe("Optional category to focus the summary on."),
          (value) =>
            NOTE_CATEGORIES.filter((c) =>
              c.startsWith((value ?? "").toLowerCase()),
            ),
        ),
      },
    },
    ({ category }) => {
      const filterText = category
        ? `filtered to category "${category}"`
        : "across all categories";
      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Call list_notes (${filterText}), fetch key details with get_note, and summarize action items by customer account.`,
            },
          },
        ],
      };
    },
  );

  return server;
}

export const mcpHandler = createMcpHandler(createServer);

async function resolveMembership(
  db: D1Database,
  userId: string,
  preferredOrgId?: string,
): Promise<{ orgId: string; role: string } | null> {
  const kysely = createKysely(db);
  if (preferredOrgId) {
    const exact = await kysely
      .selectFrom("member")
      .select(["organizationId", "role"])
      .where("userId", "=", userId)
      .where("organizationId", "=", preferredOrgId)
      .executeTakeFirst();
    if (exact) {
      return { orgId: exact.organizationId, role: exact.role };
    }
  }

  const first = await kysely
    .selectFrom("member")
    .select(["organizationId", "role"])
    .where("userId", "=", userId)
    .limit(1)
    .executeTakeFirst();

  return first ? { orgId: first.organizationId, role: first.role } : null;
}

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    const origin = url.origin;

    if (url.pathname === "/") {
      return new Response(null, {
        status: 302,
        headers: { Location: `${origin}/dashboard` },
      });
    }

    if (url.pathname === "/login") {
      return renderLoginPage();
    }

    if (url.pathname === "/consent") {
      return renderConsentPage(url.searchParams);
    }

    const auth = createAuth(env.DB, env.BETTER_AUTH_SECRET, origin);

    if (url.pathname === "/dashboard") {
      const session = await auth.api.getSession({ headers: request.headers });
      if (!session?.user) {
        return new Response(null, {
          status: 302,
          headers: { Location: `${origin}/login` },
        });
      }

      const kysely = createKysely(env.DB);
      const membership = await kysely
        .selectFrom("member")
        .innerJoin("organization", "organization.id", "member.organizationId")
        .select([
          "organization.name as orgName",
          "member.role as role",
        ])
        .where("member.userId", "=", session.user.id)
        .limit(1)
        .executeTakeFirst();

      return renderDashboardPage({
        name: session.user.name || session.user.email,
        email: session.user.email,
        orgName: membership?.orgName ?? "Personal Workspace",
        role: membership?.role ?? "member",
        mcpUrl: `${origin}/mcp`,
      });
    }

    if (
      url.pathname === "/.well-known/oauth-authorization-server" ||
      url.pathname === "/.well-known/oauth-authorization-server/api/auth"
    ) {
      return oauthProviderAuthServerMetadata(auth)(request);
    }

    if (url.pathname === "/.well-known/openid-configuration") {
      return oauthProviderOpenIdConfigMetadata(auth)(request);
    }

    if (
      url.pathname.startsWith("/.well-known/oauth-protected-resource") ||
      url.pathname.startsWith("/api/auth")
    ) {
      return auth.handler(request);
    }

    if (url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) {
      const protectedHandler = requireMcpAuth(
        auth,
        async (req, claims) => {
          const userId = typeof claims.sub === "string" ? claims.sub : "";
          if (!userId) {
            return new Response(
              JSON.stringify({
                jsonrpc: "2.0",
                error: { code: -32000, message: "Invalid token subject" },
                id: null,
              }),
              { status: 401, headers: { "Content-Type": "application/json" } },
            );
          }

          const preferredOrgId =
            typeof claims.org_id === "string" ? claims.org_id : undefined;
          const membership = await resolveMembership(
            env.DB,
            userId,
            preferredOrgId,
          );
          if (!membership) {
            return new Response(
              JSON.stringify({
                jsonrpc: "2.0",
                error: {
                  code: -32000,
                  message: "User is not a member of any organization",
                },
                id: null,
              }),
              { status: 403, headers: { "Content-Type": "application/json" } },
            );
          }

          return mcpHandler(req, env, {
            waitUntil: ctx.waitUntil.bind(ctx),
            passThroughOnException: ctx.passThroughOnException.bind(ctx),
            props: {
              userId,
              orgId: membership.orgId,
              role: membership.role,
              env,
            } satisfies TenantContext,
          } as unknown as ExecutionContext);
        },
        { resource: `${origin}/mcp` },
      );

      return protectedHandler(request);
    }

    return new Response("Not Found", { status: 404 });
  },
};
