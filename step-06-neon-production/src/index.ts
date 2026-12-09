import { requireMcpAuth } from "@better-auth/mcp";
import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler, getMcpAuthContext } from "agents/mcp/server";
import { z } from "zod";
import { createAuth, createKysely } from "./auth";
import { ensureOrgSeeded, forTenant } from "./db";
import {
  renderConsentPage,
  renderDashboardPage,
  renderLoginPage,
} from "./ui";

const SUMMARY_SQL = {
  month: `
    SELECT TO_CHAR(o.order_date, 'YYYY-MM') AS key,
           COUNT(DISTINCT o.order_id)::int AS orders_count,
           SUM(oi.quantity)::int AS units_sold,
           ROUND(SUM(oi.quantity * oi.unit_price), 2) AS revenue
    FROM orders o
    JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
    WHERE o.org_id = $1
    GROUP BY 1
    ORDER BY 1
  `,
  product: `
    SELECT p.name AS key,
           COUNT(DISTINCT o.order_id)::int AS orders_count,
           SUM(oi.quantity)::int AS units_sold,
           ROUND(SUM(oi.quantity * oi.unit_price), 2) AS revenue
    FROM order_items oi
    JOIN orders o ON o.org_id = oi.org_id AND o.order_id = oi.order_id
    JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
    WHERE oi.org_id = $1
    GROUP BY p.product_id, p.name
    ORDER BY revenue DESC
  `,
  customer: `
    SELECT cu.name AS key,
           COUNT(DISTINCT o.order_id)::int AS orders_count,
           SUM(oi.quantity)::int AS units_sold,
           ROUND(SUM(oi.quantity * oi.unit_price), 2) AS revenue
    FROM customers cu
    JOIN orders o ON o.org_id = cu.org_id AND o.customer_id = cu.customer_id
    JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
    WHERE cu.org_id = $1
    GROUP BY cu.customer_id, cu.name
    ORDER BY revenue DESC
  `,
} as const;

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

function getPgConnectionString(env: Env): string {
  const hd = (env as unknown as { HYPERDRIVE?: { connectionString: string } })
    .HYPERDRIVE;
  if (hd?.connectionString) {
    return hd.connectionString;
  }
  const dbUrl = (env as unknown as { DATABASE_URL?: string }).DATABASE_URL;
  if (dbUrl) {
    return dbUrl;
  }
  throw new Error("HYPERDRIVE binding or DATABASE_URL is not configured.");
}

export function createServer(): McpServer {
  const tenant = getTenant();
  const connStr = getPgConnectionString(tenant.env);

  const server = new McpServer({
    name: "learn-mcp-step-06",
    version: "1.0.0",
  });

  server.registerTool(
    "list_orders",
    {
      title: "List Orders (Paginated)",
      description:
        "List orders for your company with optional filters (customerId, fromDate, toDate) and cursor pagination.",
      inputSchema: {
        customerId: z
          .string()
          .min(1)
          .optional()
          .describe("Optional customer_id filter."),
        fromDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("Optional start date (YYYY-MM-DD)."),
        toDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("Optional end date (YYYY-MM-DD)."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(10)
          .describe("Page size (1-50)."),
        cursor: z
          .string()
          .optional()
          .describe("Opaque pagination cursor from previous response."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ customerId, fromDate, toDate, limit, cursor }) => {
      let cursorDate: string | null = null;
      let cursorOrderId: string | null = null;
      if (cursor) {
        const parts = cursor.split("|");
        if (parts.length !== 2 || !/^\d{4}-\d{2}-\d{2}$/.test(parts[0])) {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: "Invalid pagination cursor. Omit cursor to start from the first page.",
              },
            ],
          };
        }
        cursorDate = parts[0];
        cursorOrderId = parts[1];
      }

      const page = await forTenant(connStr, tenant.orgId, async (client) => {
        await ensureOrgSeeded(client, tenant.orgId);

        const res = await client.query<{
          order_id: string;
          order_date: string;
          customer_id: string;
          customer_name: string;
          item_count: number;
          order_total: string;
        }>(
          `SELECT o.order_id,
                  TO_CHAR(o.order_date, 'YYYY-MM-DD') AS order_date,
                  cu.customer_id,
                  cu.name AS customer_name,
                  COUNT(oi.line_number)::int AS item_count,
                  ROUND(COALESCE(SUM(oi.quantity * oi.unit_price), 0), 2)::text AS order_total
           FROM orders o
           JOIN customers cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
           LEFT JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
           WHERE o.org_id = $1
             AND ($2::text IS NULL OR o.customer_id = $2)
             AND ($3::date IS NULL OR o.order_date >= $3::date)
             AND ($4::date IS NULL OR o.order_date <= $4::date)
             AND ($5::date IS NULL OR (o.order_date, o.order_id) < ($5::date, $6::text))
           GROUP BY o.order_id, o.order_date, cu.customer_id, cu.name
           ORDER BY o.order_date DESC, o.order_id DESC
           LIMIT $7`,
          [
            tenant.orgId,
            customerId ?? null,
            fromDate ?? null,
            toDate ?? null,
            cursorDate,
            cursorOrderId,
            limit + 1,
          ],
        );

        const hasMore = res.rows.length > limit;
        const orders = hasMore ? res.rows.slice(0, limit) : res.rows;
        const last = orders[orders.length - 1];
        const nextCursor =
          hasMore && last ? `${last.order_date}|${last.order_id}` : null;

        return { orders, nextCursor };
      });

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(page, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    "get_sales_summary",
    {
      title: "Get Sales Summary",
      description:
        "Summarize total orders, units sold, and revenue grouped by month, product, or customer.",
      inputSchema: {
        groupBy: z
          .enum(["month", "product", "customer"])
          .describe("Dimension to group sales totals by."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ groupBy }) => {
      const rows = await forTenant(connStr, tenant.orgId, async (client) => {
        await ensureOrgSeeded(client, tenant.orgId);
        const res = await client.query(SUMMARY_SQL[groupBy], [tenant.orgId]);
        return res.rows;
      });

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({ groupBy, rows }, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    "create_order",
    {
      title: "Create Order",
      description:
        "Create a new customer order and its line items in a single atomic transaction, copying current catalog prices into order_items.unit_price.",
      inputSchema: {
        customerId: z.string().min(1).describe("Existing customer_id."),
        orderDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("Optional order date (YYYY-MM-DD); defaults to today."),
        items: z
          .array(
            z.object({
              productId: z.string().min(1).describe("Existing product_id."),
              quantity: z
                .number()
                .int()
                .min(1)
                .max(10000)
                .describe("Quantity ordered."),
            }),
          )
          .min(1)
          .max(25)
          .describe("Line items to include in the order."),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ customerId, orderDate, items }) => {
      const effectiveDate =
        orderDate ?? new Date().toISOString().slice(0, 10);

      const outcome = await forTenant(
        connStr,
        tenant.orgId,
        async (client) => {
          await ensureOrgSeeded(client, tenant.orgId);

          // Verify customer belongs to this org (identical error if missing or other org)
          const custRes = await client.query<{ customer_id: string }>(
            "SELECT customer_id FROM customers WHERE org_id = $1 AND customer_id = $2",
            [tenant.orgId, customerId],
          );
          if (custRes.rows.length === 0) {
            return {
              ok: false as const,
              message: `Customer '${customerId}' not found.`,
            };
          }

          // Resolve all product prices in this org
          const productIds = [...new Set(items.map((i) => i.productId))];
          const prodRes = await client.query<{
            product_id: string;
            catalog_price: string;
          }>(
            `SELECT product_id, catalog_price::text
             FROM products
             WHERE org_id = $1 AND product_id = ANY($2::text[])`,
            [tenant.orgId, productIds],
          );
          const priceMap = new Map(
            prodRes.rows.map((r) => [r.product_id, Number(r.catalog_price)]),
          );

          for (const item of items) {
            if (!priceMap.has(item.productId)) {
              return {
                ok: false as const,
                message: `Product '${item.productId}' not found.`,
              };
            }
          }

          const orderId = `ORD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
          await client.query(
            `INSERT INTO orders (org_id, order_id, customer_id, order_date)
             VALUES ($1, $2, $3, $4::date)`,
            [tenant.orgId, orderId, customerId, effectiveDate],
          );

          let total = 0;
          for (let idx = 0; idx < items.length; idx++) {
            const item = items[idx];
            const unitPrice = priceMap.get(item.productId)!;
            total += unitPrice * item.quantity;
            await client.query(
              `INSERT INTO order_items (org_id, order_id, line_number, product_id, quantity, unit_price)
               VALUES ($1, $2, $3, $4, $5, $6)`,
              [
                tenant.orgId,
                orderId,
                idx + 1,
                item.productId,
                item.quantity,
                unitPrice,
              ],
            );
          }

          return {
            ok: true as const,
            orderId,
            orderDate: effectiveDate,
            itemCount: items.length,
            total: Number(total.toFixed(2)),
          };
        },
      );

      if (!outcome.ok) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: outcome.message }],
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(outcome, null, 2),
          },
        ],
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

      const kysely = createKysely(tenant.env.DB);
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
