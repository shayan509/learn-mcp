import { requireMcpAuth } from "@better-auth/mcp";
import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler, getMcpAuthContext } from "agents/mcp/server";
import { z } from "zod";
import { createAuth, createKysely } from "./auth";
import { ensureOrgSeeded, withPgClient } from "./db";
import {
  renderConsentPage,
  renderDashboardPage,
  renderLoginPage,
} from "./ui";

const BUSINESS_QUESTIONS = [
  "monthly_revenue",
  "top_products",
  "best_customers",
  "revenue_by_category",
  "revenue_by_city",
  "average_order_value",
  "recent_orders",
  "product_price_history",
  "repeat_customers",
  "top_order_lines",
] as const;

type BusinessQuestion = (typeof BUSINESS_QUESTIONS)[number];

const QUESTION_SQL: Record<BusinessQuestion, string> = {
  monthly_revenue: `
    SELECT TO_CHAR(o.order_date, 'YYYY-MM') AS month,
           COUNT(DISTINCT o.order_id)::int AS orders_count,
           ROUND(SUM(oi.quantity * oi.unit_price), 2) AS revenue
    FROM orders o
    JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
    WHERE o.org_id = $1
    GROUP BY 1
    ORDER BY 1
  `,
  top_products: `
    SELECT p.name AS product_name,
           c.name AS category_name,
           SUM(oi.quantity)::int AS units_sold,
           ROUND(SUM(oi.quantity * oi.unit_price), 2) AS revenue
    FROM order_items oi
    JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
    JOIN categories c ON c.org_id = p.org_id AND c.category_id = p.category_id
    WHERE oi.org_id = $1
    GROUP BY p.product_id, p.name, c.name
    ORDER BY revenue DESC
  `,
  best_customers: `
    SELECT cu.name AS customer_name,
           cu.city,
           COUNT(DISTINCT o.order_id)::int AS orders_count,
           ROUND(SUM(oi.quantity * oi.unit_price), 2) AS total_spend
    FROM customers cu
    JOIN orders o ON o.org_id = cu.org_id AND o.customer_id = cu.customer_id
    JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
    WHERE cu.org_id = $1
    GROUP BY cu.customer_id, cu.name, cu.city
    ORDER BY total_spend DESC
  `,
  revenue_by_category: `
    SELECT c.name AS category_name,
           SUM(oi.quantity)::int AS units_sold,
           ROUND(SUM(oi.quantity * oi.unit_price), 2) AS revenue
    FROM order_items oi
    JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
    JOIN categories c ON c.org_id = p.org_id AND c.category_id = p.category_id
    WHERE oi.org_id = $1
    GROUP BY c.category_id, c.name
    ORDER BY revenue DESC
  `,
  revenue_by_city: `
    SELECT cu.city,
           COUNT(DISTINCT o.order_id)::int AS orders_count,
           ROUND(SUM(oi.quantity * oi.unit_price), 2) AS revenue
    FROM customers cu
    JOIN orders o ON o.org_id = cu.org_id AND o.customer_id = cu.customer_id
    JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
    WHERE cu.org_id = $1
    GROUP BY cu.city
    ORDER BY revenue DESC
  `,
  average_order_value: `
    WITH order_totals AS (
      SELECT o.order_id, SUM(oi.quantity * oi.unit_price) AS order_total
      FROM orders o
      JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
      WHERE o.org_id = $1
      GROUP BY o.order_id
    )
    SELECT COUNT(*)::int AS total_orders,
           ROUND(AVG(order_total), 2) AS average_order_value,
           ROUND(SUM(order_total), 2) AS total_revenue
    FROM order_totals
  `,
  recent_orders: `
    SELECT o.order_id,
           TO_CHAR(o.order_date, 'YYYY-MM-DD') AS order_date,
           cu.name AS customer_name,
           ROUND(SUM(oi.quantity * oi.unit_price), 2) AS order_total
    FROM orders o
    JOIN customers cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
    JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
    WHERE o.org_id = $1
    GROUP BY o.order_id, o.order_date, cu.name
    ORDER BY o.order_date DESC
    LIMIT 10
  `,
  product_price_history: `
    SELECT o.order_id,
           TO_CHAR(o.order_date, 'YYYY-MM-DD') AS order_date,
           p.name AS product_name,
           oi.unit_price AS sale_unit_price,
           p.catalog_price AS current_catalog_price
    FROM order_items oi
    JOIN orders o ON o.org_id = oi.org_id AND o.order_id = oi.order_id
    JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
    WHERE oi.org_id = $1 AND oi.unit_price <> p.catalog_price
    ORDER BY o.order_date
  `,
  repeat_customers: `
    SELECT cu.name AS customer_name,
           cu.city,
           COUNT(DISTINCT o.order_id)::int AS orders_count
    FROM customers cu
    JOIN orders o ON o.org_id = cu.org_id AND o.customer_id = cu.customer_id
    WHERE cu.org_id = $1
    GROUP BY cu.customer_id, cu.name, cu.city
    HAVING COUNT(DISTINCT o.order_id) > 1
    ORDER BY orders_count DESC
  `,
  top_order_lines: `
    SELECT o.order_id,
           cu.name AS customer_name,
           p.name AS product_name,
           oi.quantity,
           oi.unit_price,
           ROUND(oi.quantity * oi.unit_price, 2) AS line_total
    FROM order_items oi
    JOIN orders o ON o.org_id = oi.org_id AND o.order_id = oi.order_id
    JOIN customers cu ON cu.org_id = o.org_id AND cu.customer_id = o.customer_id
    JOIN products p ON p.org_id = oi.org_id AND p.product_id = oi.product_id
    WHERE oi.org_id = $1
    ORDER BY line_total DESC
    LIMIT 10
  `,
};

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

export function createServer(): McpServer {
  const tenant = getTenant();
  const { DB, DATABASE_URL } = tenant.env;

  const server = new McpServer({
    name: "learn-mcp-step-05",
    version: "1.0.0",
  });

  server.registerTool(
    "describe_schema",
    {
      title: "Describe Sales Schema",
      description:
        "Return the normalized 3NF sales tables, columns, primary/foreign keys, and staging tables so you can explain the database design.",
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const schemaInfo = await withPgClient(DATABASE_URL, async (client) => {
        const columnsRes = await client.query<{
          table_schema: string;
          table_name: string;
          column_name: string;
          data_type: string;
          is_nullable: string;
        }>(
          `SELECT table_schema, table_name, column_name, data_type, is_nullable
           FROM information_schema.columns
           WHERE table_schema IN ('public', 'staging')
             AND table_name IN (
               'categories', 'customers', 'products', 'orders', 'order_items',
               'flat_sales', 'sales_1nf'
             )
           ORDER BY table_schema, table_name, ordinal_position`,
        );

        const constraintsRes = await client.query<{
          table_schema: string;
          table_name: string;
          constraint_type: string;
          constraint_name: string;
          column_name: string;
        }>(
          `SELECT tc.table_schema, tc.table_name, tc.constraint_type,
                  tc.constraint_name, kcu.column_name
           FROM information_schema.table_constraints tc
           JOIN information_schema.key_column_usage kcu
             ON tc.constraint_name = kcu.constraint_name
            AND tc.table_schema = kcu.table_schema
           WHERE tc.table_schema IN ('public', 'staging')
             AND tc.constraint_type IN ('PRIMARY KEY', 'FOREIGN KEY', 'UNIQUE')
           ORDER BY tc.table_schema, tc.table_name, tc.constraint_type, kcu.ordinal_position`,
        );

        return {
          columns: columnsRes.rows,
          constraints: constraintsRes.rows,
        };
      });

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(schemaInfo, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    "answer_business_question",
    {
      title: "Answer Business Question",
      description:
        "Answer one of ten fixed, parameterized sales questions scoped to the signed-in user's company.",
      inputSchema: {
        question: z
          .enum(BUSINESS_QUESTIONS)
          .describe("The business question to answer."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ question }) => {
      const rows = await withPgClient(DATABASE_URL, async (client) => {
        await ensureOrgSeeded(client, tenant.orgId);
        const res = await client.query(QUESTION_SQL[question], [tenant.orgId]);
        return res.rows;
      });

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({ question, orgId: tenant.orgId, rows }, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    "compare_designs",
    {
      title: "Compare Flat vs 3NF Designs",
      description:
        "Run a comparison between staging.flat_sales and the normalized 3NF tables to expose update, price, and 1NF anomalies.",
      inputSchema: {
        topic: z
          .enum(["customer_cities", "product_prices", "multi_value_cells"])
          .describe("Which normalization anomaly to compare."),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ topic }) => {
      const comparison = await withPgClient(DATABASE_URL, async (client) => {
        await ensureOrgSeeded(client, tenant.orgId);

        if (topic === "customer_cities") {
          const flat = await client.query(
            `SELECT customer_name, ARRAY_AGG(DISTINCT customer_city) AS cities_in_flat_table
             FROM staging.flat_sales
             WHERE org_id = $1
             GROUP BY customer_name
             HAVING COUNT(DISTINCT customer_city) > 1`,
            [tenant.orgId],
          );
          const normalized = await client.query(
            `SELECT name AS customer_name, city AS single_authoritative_city
             FROM customers
             WHERE org_id = $1
             ORDER BY name`,
            [tenant.orgId],
          );
          return {
            topic,
            anomaly:
              "Update anomaly in staging.flat_sales: updating a customer's city on one row leaves conflicting cities on older rows.",
            flatAnomalies: flat.rows,
            normalized3nf: normalized.rows,
          };
        }

        if (topic === "product_prices") {
          const flat = await client.query(
            `SELECT product_name, ARRAY_AGG(DISTINCT unit_price ORDER BY unit_price) AS prices_in_flat_table
             FROM staging.flat_sales
             WHERE org_id = $1
             GROUP BY product_name
             HAVING COUNT(DISTINCT unit_price) > 1`,
            [tenant.orgId],
          );
          const normalized = await client.query(
            `SELECT p.name AS product_name,
                    p.catalog_price AS current_catalog_price,
                    ARRAY_AGG(DISTINCT oi.unit_price ORDER BY oi.unit_price) AS historical_sale_prices
             FROM products p
             JOIN order_items oi ON oi.org_id = p.org_id AND oi.product_id = p.product_id
             WHERE p.org_id = $1
             GROUP BY p.product_id, p.name, p.catalog_price`,
            [tenant.orgId],
          );
          return {
            topic,
            anomaly:
              "Copy on purpose: catalog_price lives once on products, while unit_price is deliberately kept on order_items so historical invoices stay accurate.",
            flatMixedPrices: flat.rows,
            normalized3nf: normalized.rows,
          };
        }

        const multiValue = await client.query(
          `SELECT order_id, line_number, product_name, products_list
           FROM staging.flat_sales
           WHERE org_id = $1 AND products_list LIKE '%,%'`,
          [tenant.orgId],
        );
        const atomic1nf = await client.query(
          `SELECT order_id, COUNT(*)::int AS line_items
           FROM order_items
           WHERE org_id = $1
           GROUP BY order_id
           HAVING COUNT(*) > 1`,
          [tenant.orgId],
        );
        return {
          topic,
          anomaly:
            "1NF violation in staging.flat_sales: products_list packs multiple comma-separated products into one cell.",
          flatMultiValueCells: multiValue.rows,
          normalizedOrderLines: atomic1nf.rows,
        };
      });

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(comparison, null, 2),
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
