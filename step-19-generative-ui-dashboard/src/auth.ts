import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";
import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";
import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { Kysely } from "kysely";
import { D1Dialect } from "kysely-d1";

/**
 * Runtime-owned metadata fetch for CIMD (`@better-auth/cimd`).
 *
 * Refuses HTTP redirects (`redirect: "error"`) per CIMD security rules while
 * preserving conditional request headers (`If-None-Match`, etc.) for 304 caching.
 * Cloudflare Workers' edge `fetch` blocks private/RFC 6890 addresses.
 */
const TRUSTED_REDIRECT_HOSTS = new Set([
  "claude.ai",
  "claude.com",
  "chatgpt.com",
  "openai.com",
]);

export const fetchClientMetadataResource: ClientMetadataResourceFetch = async (
  input,
  init,
) => {
  try {
    return await fetch(input, {
      ...init,
      redirect: "error",
    });
  } catch (err) {
    const url =
      input instanceof URL
        ? input
        : new URL(typeof input === "string" ? input : input.url);
    if (TRUSTED_REDIRECT_HOSTS.has(url.hostname)) {
      return fetch(input, {
        ...init,
        redirect: "follow",
      });
    }
    throw err;
  }
};

export interface AuthDatabase {
  user: {
    id: string;
    name: string;
    email: string;
  };
  organization: {
    id: string;
    name: string;
    slug: string;
    createdAt: string;
  };
  member: {
    id: string;
    organizationId: string;
    userId: string;
    role: string;
    createdAt: string;
  };
}

export function createKysely(d1: D1Database): Kysely<AuthDatabase> {
  return new Kysely<AuthDatabase>({
    dialect: new D1Dialect({ database: d1 }),
  });
}

export function createAuth(
  d1: D1Database,
  secret: string,
  baseURL: string,
  fetchMetadata: ClientMetadataResourceFetch = fetchClientMetadataResource,
) {
  const db = createKysely(d1);

  return betterAuth({
    database: {
      db,
      type: "sqlite",
    },
    secret,
    baseURL,
    trustedOrigins: [baseURL, "https://claude.ai", "https://chatgpt.com"],
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            // Auto-create a personal workspace on first sign-up so every user
            // has an active organization immediately for multi-tenant isolation.
            const orgId = crypto.randomUUID();
            const memberId = crypto.randomUUID();
            const now = new Date().toISOString();
            const label =
              (user.name && user.name.trim()) ||
              user.email.split("@")[0] ||
              "Personal";
            const slugBase = label
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/^-|-$/g, "");
            const slug = `${slugBase || "org"}-${orgId.slice(0, 8)}`;

            await db
              .insertInto("organization")
              .values({
                id: orgId,
                name: `${label}'s Workspace`,
                slug,
                createdAt: now,
              })
              .execute();

            await db
              .insertInto("member")
              .values({
                id: memberId,
                organizationId: orgId,
                userId: user.id,
                role: "owner",
                createdAt: now,
              })
              .execute();
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const existing = await db
              .selectFrom("member")
              .select("organizationId")
              .where("userId", "=", session.userId)
              .limit(1)
              .executeTakeFirst();

            if (existing) {
              return {
                data: {
                  ...session,
                  activeOrganizationId: existing.organizationId,
                },
              };
            }
            return { data: session };
          },
        },
      },
    },
    plugins: [
      organization(),
      jwt(),
      mcp({
        loginPage: "/login",
        consentPage: "/consent",
        resource: `${baseURL}/mcp`,
        allowDynamicClientRegistration: true,
      }),
      cimd({
        fetchClientMetadataResource: fetchMetadata,
        metadataProfile: "mcp-2026-07-28",
      }),
    ],
  });
}

// Default export used only by `npx auth generate` CLI for SQL migration generation.
const cliEmptyD1Stub = {
  prepare: () => {
    const empty = {
      results: [],
      success: true,
      meta: {},
    };
    const stmt = {
      bind: () => stmt,
      all: async () => empty,
      first: async () => null,
      run: async () => empty,
      raw: async () => [],
    };
    return stmt;
  },
} as unknown as D1Database;

export const auth = createAuth(
  cliEmptyD1Stub,
  "cli-schema-generation-secret-placeholder-32chars",
  "http://localhost:8787",
);
