import { requireMcpAuth } from "@better-auth/mcp";
import {
  oauthProviderAuthServerMetadata,
  oauthProviderOpenIdConfigMetadata,
} from "@better-auth/oauth-provider";
import {
  registerAppResource,
  registerAppTool,
  RESOURCE_MIME_TYPE,
} from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/server";
import {
  orderFormHtml,
  ordersTableHtml,
  planStatusHtml,
  salesChartHtml,
  salesDashboardHtml,
  stockTableHtml,
  taskStatusHtml,
} from "./widgets.generated";
import { createMcpHandler, getMcpAuthContext } from "agents/mcp/server";
import { z } from "zod";
import { createAuth, createKysely } from "./auth";
import { ensureOrgSeeded } from "./db";
import { embedTexts, SIMILARITY_THRESHOLD, toPgVector } from "./embed";
import {
  buildCompanyPlaybookMarkdown,
  MONTHLY_SALES_REVIEW_MD,
  PLAYBOOK_SKILL_URI,
  sha256Hex,
  SHARED_SKILL_URI,
  type CompanyPlaybook,
} from "./skills";
import {
  parseCsvRows,
  processDlqBatch,
  processImportBatch,
  type ImportBatchPayload,
} from "./queues";
import {
  createTenantEnvelope,
  getHyperdriveUrl,
  resolveTenantContext,
  routeTenantDb,
  tenantKey,
  type TenantContext,
  type TenantEnvelope,
} from "./tenant";
import {
  renderConsentPage,
  renderDashboardPage,
  renderLoginPage,
} from "./ui";
import { getUserStateStub, UserState } from "./user-state";
import { CompanyBilling } from "./billing-do";
import { PoDraftDO } from "./po-draft-do";
import {
  getCompanyBillingStub,
  PLAN_LIMITS,
  processStripeWebhookEvent,
  verifyStripeSignature,
  type PlanId,
  type StripeWebhookEvent,
} from "./billing";
import {
  GenerateSalesReportWorkflow,
  type SalesReportParams,
} from "./workflows";
import { registerTaskHandlers } from "./tasks";
import {
  emitOrderEventsInTx,
  processEventBatch,
  validateWebhookUrl,
  type DomainEventPayload,
} from "./events";
import {
  auditLog,
  digestArgs,
  sealConfirmationToken,
  verifyConfirmationToken,
  wrapUntrustedData,
} from "./security";

export { CompanyBilling, GenerateSalesReportWorkflow, PoDraftDO, UserState };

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

interface McpProps {
  tenant: TenantContext;
  env: Env;
}

function getProps(): McpProps {
  const props = getMcpAuthContext()?.props as McpProps | undefined;
  if (!props?.tenant?.orgId || !props?.tenant?.userId || !props?.env) {
    throw new Error("Missing authenticated tenant context");
  }
  return props;
}

export function createServer(): McpServer {
  const { tenant, env } = getProps();

  const server = new McpServer({
    name: "learn-mcp-step-14",
    version: "1.0.0",
  });

  registerTaskHandlers(server, getProps);

  async function enforceWriteRateLimit(): Promise<{
    isError: true;
    content: Array<{ type: "text"; text: string }>;
  } | null> {
    const stub = getUserStateStub(env, tenant);
    const rate = await stub.checkWriteRateLimit();
    if (!rate.allowed) {
      return {
        isError: true,
        content: [
          {
            type: "text" as const,
            text: `Rate limit exceeded (max 20 write calls per minute). Please try again in ${rate.retryAfterSeconds} seconds.`,
          },
        ],
      };
    }
    return null;
  }

  server.registerTool(
    "add_to_draft",
    {
      title: "Add Item to Draft Order",
      description:
        "Add a product and quantity to your persistent draft order (saved in your UserState Durable Object across messages).",
      inputSchema: {
        customerId: z.string().min(1).optional(),
        productId: z.string().min(1),
        quantity: z.number().int().min(1).max(10000),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ customerId, productId, quantity }) => {
      const blocked = await enforceWriteRateLimit();
      if (blocked) return blocked;

      const stub = getUserStateStub(env, tenant);
      const draft = await stub.addToDraft({ customerId, productId, quantity });
      return {
        content: [{ type: "text" as const, text: JSON.stringify(draft, null, 2) }],
      };
    },
  );

  server.registerTool(
    "view_draft",
    {
      title: "View Draft Order",
      description: "View your current draft order.",
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const stub = getUserStateStub(env, tenant);
      const draft = await stub.getDraft();
      return {
        content: [
          {
            type: "text" as const,
            text: draft ? JSON.stringify(draft, null, 2) : "No active draft order.",
          },
        ],
      };
    },
  );

  server.registerTool(
    "clear_draft",
    {
      title: "Clear Draft Order",
      description: "Discard your current draft order.",
      inputSchema: {},
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const blocked = await enforceWriteRateLimit();
      if (blocked) return blocked;

      const stub = getUserStateStub(env, tenant);
      await stub.clearDraft();
      return {
        content: [{ type: "text" as const, text: "Draft order cleared." }],
      };
    },
  );

  server.registerTool(
    "submit_draft",
    {
      title: "Submit Draft Order",
      description:
        "Validate your current draft order, save it to Neon Postgres in a transaction, and clear the draft only after it succeeds.",
      inputSchema: {
        customerId: z.string().min(1).optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ customerId }) => {
      const blocked = await enforceWriteRateLimit();
      if (blocked) return blocked;

      const stub = getUserStateStub(env, tenant);
      const draft = await stub.getDraft();
      if (!draft || draft.items.length === 0) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: "No draft items to submit. Call add_to_draft first.",
            },
          ],
        };
      }

      const targetCustomer = customerId ?? draft.customerId;
      if (!targetCustomer) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: "Draft has no customerId. Pass customerId to submit_draft or add_to_draft.",
            },
          ],
        };
      }

      const effectiveDate = new Date().toISOString().slice(0, 10);
      const outcome = await routeTenantDb(tenant, env, async (client) => {
        await ensureOrgSeeded(client, tenant.orgId);

        const custRes = await client.query<{ customer_id: string }>(
          "SELECT customer_id FROM customers WHERE org_id = $1 AND customer_id = $2",
          [tenant.orgId, targetCustomer],
        );
        if (custRes.rows.length === 0) {
          return {
            ok: false as const,
            message: `Customer '${targetCustomer}' not found.`,
          };
        }

        const productIds = [...new Set(draft.items.map((i) => i.productId))];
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

        for (const item of draft.items) {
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
          [tenant.orgId, orderId, targetCustomer, effectiveDate],
        );

        let total = 0;
        for (let idx = 0; idx < draft.items.length; idx++) {
          const item = draft.items[idx];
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
          itemCount: draft.items.length,
          total: Number(total.toFixed(2)),
        };
      });

      if (!outcome.ok) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: outcome.message }],
        };
      }

      await stub.clearDraft();
      return {
        content: [{ type: "text" as const, text: JSON.stringify(outcome, null, 2) }],
      };
    },
  );

  async function loadCompanyPlaybook(): Promise<CompanyPlaybook> {
    return routeTenantDb(tenant, env, async (client) => {
      await client.query(
        `INSERT INTO company_playbook (org_id) VALUES ($1) ON CONFLICT DO NOTHING`,
        [tenant.orgId],
      );
      const res = await client.query<CompanyPlaybook>(
        `SELECT sales_target, product_terms, signoff_steps
         FROM company_playbook
         WHERE org_id = $1`,
        [tenant.orgId],
      );
      return res.rows[0];
    });
  }

  server.registerResource(
    "Shared Monthly Sales Review Skill",
    SHARED_SKILL_URI,
    { description: "Shared monthly-sales-review skill", mimeType: "text/markdown" },
    async () => ({
      contents: [
        {
          uri: SHARED_SKILL_URI,
          mimeType: "text/markdown",
          text: MONTHLY_SALES_REVIEW_MD,
        },
      ],
    }),
  );

  server.registerResource(
    "Company Playbook Skill",
    PLAYBOOK_SKILL_URI,
    {
      description: "Private per-company sales playbook skill",
      mimeType: "text/markdown",
    },
    async () => {
      const playbook = await loadCompanyPlaybook();
      return {
        contents: [
          {
            uri: PLAYBOOK_SKILL_URI,
            mimeType: "text/markdown",
            text: buildCompanyPlaybookMarkdown(playbook),
          },
        ],
      };
    },
  );

  server.server.fallbackRequestHandler = async (rawReq: unknown) => {
    const req = rawReq as { method?: string; params?: { name?: string } };
    if (req.method === "skills/list") {
      const playbook = await loadCompanyPlaybook();
      const playbookMd = buildCompanyPlaybookMarkdown(playbook);
      return {
        cacheScope: "private",
        skills: [
          {
            name: "monthly-sales-review",
            description:
              "Prepare a structured monthly sales review using Stockroom's sales tools and widgets.",
            uri: SHARED_SKILL_URI,
            digest: await sha256Hex(MONTHLY_SALES_REVIEW_MD),
          },
          {
            name: "company-playbook",
            description:
              "Company-specific sales targets, product terms, and sign-off rules.",
            uri: PLAYBOOK_SKILL_URI,
            digest: await sha256Hex(playbookMd),
            cacheScope: "private",
          },
        ],
      };
    }

    if (req.method === "skills/get") {
      const skillName = req?.params?.name ?? "";
      if (skillName === "monthly-sales-review") {
        return {
          name: "monthly-sales-review",
          cacheScope: "public",
          files: [
            {
              uri: SHARED_SKILL_URI,
              path: "SKILL.md",
              digest: await sha256Hex(MONTHLY_SALES_REVIEW_MD),
              content: MONTHLY_SALES_REVIEW_MD,
            },
          ],
        };
      }
      if (skillName === "company-playbook") {
        const playbook = await loadCompanyPlaybook();
        const md = buildCompanyPlaybookMarkdown(playbook);
        return {
          name: "company-playbook",
          cacheScope: "private",
          files: [
            {
              uri: PLAYBOOK_SKILL_URI,
              path: "SKILL.md",
              digest: await sha256Hex(md),
              content: md,
            },
          ],
        };
      }
      throw new Error(`Skill '${skillName}' not found`);
    }

    throw new Error(`Method not found: ${req.method ?? "unknown"}`);
  };

  server.registerTool(
    "update_company_playbook",
    {
      title: "Update Company Playbook",
      description:
        "Update your company's sales targets, product terms, and sign-off steps (admin/owner only).",
      inputSchema: {
        salesTarget: z.string().min(1).max(300).optional(),
        productTerms: z.string().min(1).max(300).optional(),
        signoffSteps: z.string().min(1).max(300).optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ salesTarget, productTerms, signoffSteps }) => {
      if (tenant.role !== "admin" && tenant.role !== "owner") {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: "403 Forbidden: only organization admins or owners can update the company playbook.",
            },
          ],
        };
      }

      const updated = await routeTenantDb(tenant, env, async (client) => {
        await client.query(
          `INSERT INTO company_playbook (org_id) VALUES ($1) ON CONFLICT DO NOTHING`,
          [tenant.orgId],
        );
        const res = await client.query<CompanyPlaybook>(
          `UPDATE company_playbook
           SET sales_target = COALESCE($2, sales_target),
               product_terms = COALESCE($3, product_terms),
               signoff_steps = COALESCE($4, signoff_steps),
               updated_at = NOW()
           WHERE org_id = $1
           RETURNING sales_target, product_terms, signoff_steps`,
          [
            tenant.orgId,
            salesTarget ?? null,
            productTerms ?? null,
            signoffSteps ?? null,
          ],
        );
        return res.rows[0];
      });

      return {
        content: [
          { type: "text" as const, text: JSON.stringify(updated, null, 2) },
        ],
      };
    },
  );

  registerAppResource(
    server,
    "Orders Table UI",
    "ui://orders-table/index.html",
    {
      description: "Interactive paginated orders table widget.",
      mimeType: RESOURCE_MIME_TYPE,
    },
    async () => ({
      contents: [
        {
          uri: "ui://orders-table/index.html",
          mimeType: RESOURCE_MIME_TYPE,
          text: ordersTableHtml,
        },
      ],
    }),
  );

  registerAppResource(
    server,
    "Sales Chart UI",
    "ui://sales-chart/index.html",
    {
      description: "Interactive sales summary bar chart widget.",
      mimeType: RESOURCE_MIME_TYPE,
    },
    async () => ({
      contents: [
        {
          uri: "ui://sales-chart/index.html",
          mimeType: RESOURCE_MIME_TYPE,
          text: salesChartHtml,
        },
      ],
    }),
  );

  registerAppResource(
    server,
    "Order Form UI",
    "ui://order-form/index.html",
    {
      description: "Interactive order creation form widget.",
      mimeType: RESOURCE_MIME_TYPE,
    },
    async () => ({
      contents: [
        {
          uri: "ui://order-form/index.html",
          mimeType: RESOURCE_MIME_TYPE,
          text: orderFormHtml,
        },
      ],
    }),
  );

  registerAppTool(
    server,
    "open_order_form",
    {
      title: "Open Order Form",
      description:
        "Show an interactive order-entry form widget when the user wants to create or place a new order.",
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      _meta: {
        ui: { resourceUri: "ui://order-form/index.html" },
      },
    },
    async () => {
      const seed = await routeTenantDb(tenant, env, async (client) => {
        await ensureOrgSeeded(client, tenant.orgId);
        const custRes = await client.query<{ customer_id: string; name: string }>(
          "SELECT customer_id, name FROM customers WHERE org_id = $1 ORDER BY name",
          [tenant.orgId],
        );
        const prodRes = await client.query<{
          product_id: string;
          name: string;
          catalog_price: string;
        }>(
          "SELECT product_id, name, catalog_price::text FROM products WHERE org_id = $1 ORDER BY name",
          [tenant.orgId],
        );
        return { customers: custRes.rows, products: prodRes.rows };
      });

      return {
        content: [
          { type: "text" as const, text: JSON.stringify(seed, null, 2) },
        ],
      };
    },
  );

  server.registerTool(
    "search_sales_policy",
    {
      title: "Search Sales Policy",
      description:
        "Search your company's sales policies by meaning. Always cite documentId and lineNumber from returned passages, or tell the user the policies do not cover it when abstained is true.",
      inputSchema: {
        question: z.string().min(3).max(500),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ question }) => {
      const envObj = env as unknown as { AI?: Ai; USE_TEST_EMBEDDER?: string };
      const [qVec] = await embedTexts([question], envObj);

      const passages = await routeTenantDb(tenant, env, async (client) => {
        const res = await client.query<{
          document_id: string;
          line_number: number;
          content: string;
          similarity: number;
        }>(
          `SELECT document_id, line_number, content,
                  (1 - (embedding <=> $1::vector))::float8 AS similarity
           FROM policy_passages
           WHERE org_id = $2
           ORDER BY embedding <=> $1::vector
           LIMIT 3`,
          [toPgVector(qVec), tenant.orgId],
        );
        return res.rows;
      });

      const top = passages[0];
      if (!top || top.similarity < SIMILARITY_THRESHOLD) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  abstained: true,
                  passages: [],
                  message:
                    "The company's sales policies do not cover this question. Tell the user it is not covered.",
                },
                null,
                2,
              ),
            },
          ],
        };
      }

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                abstained: false,
                passages: passages.map((p) => ({
                  documentId: p.document_id,
                  lineNumber: p.line_number,
                  content: p.content,
                  similarity: Number(p.similarity.toFixed(3)),
                })),
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.registerTool(
    "find_products",
    {
      title: "Find Products by Meaning",
      description:
        "Search your company's product catalog by meaning (e.g., use case or packaging).",
      inputSchema: {
        query: z.string().min(2).max(300),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ query }) => {
      const envObj = env as unknown as { AI?: Ai; USE_TEST_EMBEDDER?: string };
      const [qVec] = await embedTexts([query], envObj);

      const products = await routeTenantDb(tenant, env, async (client) => {
        const res = await client.query<{
          product_id: string;
          name: string;
          description: string;
          catalog_price: string;
          similarity: number;
        }>(
          `SELECT product_id, name, description, catalog_price::text,
                  (1 - (description_embedding <=> $1::vector))::float8 AS similarity
           FROM products
           WHERE org_id = $2 AND description_embedding IS NOT NULL
           ORDER BY description_embedding <=> $1::vector
           LIMIT 5`,
          [toPgVector(qVec), tenant.orgId],
        );
        return res.rows;
      });

      return {
        content: [
          { type: "text" as const, text: JSON.stringify({ products }, null, 2) },
        ],
      };
    },
  );

  server.registerTool(
    "add_policy_document",
    {
      title: "Add Policy Document",
      description:
        "Add or replace a company policy document, splitting it into one passage per line and embedding it (admin/owner only).",
      inputSchema: {
        documentId: z.string().min(2).max(80),
        title: z.string().min(2).max(150),
        content: z.string().min(5).max(20000),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ documentId, title, content }) => {
      if (tenant.role !== "admin" && tenant.role !== "owner") {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: "403 Forbidden: only organization admins or owners can add policy documents.",
            },
          ],
        };
      }

      const rules = content
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (rules.length === 0 || rules.length > 200) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: "Policy document must have between 1 and 200 non-empty lines.",
            },
          ],
        };
      }

      const envObj = env as unknown as { AI?: Ai; USE_TEST_EMBEDDER?: string };
      const vectors = await embedTexts(rules, envObj);

      await routeTenantDb(tenant, env, async (client) => {
        await client.query(
          `INSERT INTO policy_documents (org_id, document_id, title, updated_at)
           VALUES ($1, $2, $3, NOW())
           ON CONFLICT (org_id, document_id)
           DO UPDATE SET title = EXCLUDED.title, updated_at = NOW()`,
          [tenant.orgId, documentId, title],
        );
        await client.query(
          `DELETE FROM policy_passages WHERE org_id = $1 AND document_id = $2`,
          [tenant.orgId, documentId],
        );
        for (let i = 0; i < rules.length; i++) {
          await client.query(
            `INSERT INTO policy_passages (org_id, document_id, line_number, content, embedding)
             VALUES ($1, $2, $3, $4, $5::vector)`,
            [tenant.orgId, documentId, i + 1, rules[i], toPgVector(vectors[i])],
          );
        }
      });

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              { documentId, title, passagesIndexed: rules.length },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  registerAppTool(
    server,
    "list_orders",
    {
      title: "List Orders (Paginated)",
      description:
        "Show an interactive orders table widget with filters and cursor pagination when the user asks to view, list, or browse orders.",
      inputSchema: {
        customerId: z.string().min(1).optional(),
        fromDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        toDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        limit: z.number().int().min(1).max(50).default(10),
        cursor: z.string().optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      _meta: {
        ui: { resourceUri: "ui://orders-table/index.html" },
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
              { type: "text" as const, text: "Invalid pagination cursor." },
            ],
          };
        }
        cursorDate = parts[0];
        cursorOrderId = parts[1];
      }

      const page = await routeTenantDb(tenant, env, async (client) => {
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
        content: [{ type: "text" as const, text: JSON.stringify(page, null, 2) }],
      };
    },
  );

  registerAppTool(
    server,
    "get_sales_summary",
    {
      title: "Get Sales Summary",
      description:
        "Show an interactive sales bar chart widget summarizing orders, units sold, and revenue grouped by month, product, or customer.",
      inputSchema: {
        groupBy: z.enum(["month", "product", "customer"]),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      _meta: {
        ui: { resourceUri: "ui://sales-chart/index.html" },
      },
    },
    async ({ groupBy }) => {
      const rows = await routeTenantDb(tenant, env, async (client) => {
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
        "Create a new customer order and its line items in a single atomic transaction.",
      inputSchema: {
        customerId: z.string().min(1),
        orderDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
        items: z
          .array(
            z.object({
              productId: z.string().min(1),
              quantity: z.number().int().min(1).max(10000),
            }),
          )
          .min(1)
          .max(25),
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

      const outcome = await routeTenantDb(tenant, env, async (client) => {
        await ensureOrgSeeded(client, tenant.orgId);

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

        const events = await emitOrderEventsInTx(client, tenant, {
          orderId,
          total: Number(total.toFixed(2)),
          customerName: customerId,
          orderDate: effectiveDate,
        });

        return {
          ok: true as const,
          orderId,
          orderDate: effectiveDate,
          itemCount: items.length,
          total: Number(total.toFixed(2)),
          events,
        };
      });

      if (!outcome.ok) {
        return {
          isError: true,
          content: [{ type: "text" as const, text: outcome.message }],
        };
      }

      for (const ev of outcome.events) {
        await env.EVENTS_QUEUE.send(createTenantEnvelope(tenant, ev));
      }

      return {
        content: [
          { type: "text" as const, text: JSON.stringify(outcome, null, 2) },
        ],
      };
    },
  );

  server.registerTool(
    "list_my_companies",
    {
      title: "List My Companies",
      description:
        "List all companies you belong to. To work in a different company, disconnect and reconnect your MCP client.",
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const kysely = createKysely(env.DB);
      const rows = await kysely
        .selectFrom("member")
        .innerJoin("organization", "organization.id", "member.organizationId")
        .select([
          "organization.name as name",
          "organization.slug as slug",
          "member.role as role",
          "member.organizationId as orgId",
        ])
        .where("member.userId", "=", tenant.userId)
        .execute();

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                activeOrgId: tenant.orgId,
                tier: tenant.tier,
                note: "To switch companies, reconnect your MCP client and select the target workspace.",
                companies: rows,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.registerTool(
    "get_company_settings",
    {
      title: "Get Company Settings",
      description:
        "Read your company's currency, fiscal year start month, and sales threshold (cached in KV).",
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => {
      const cacheKey = tenantKey(tenant, "settings");
      const cached = await env.SETTINGS.get(cacheKey, "json");
      if (cached) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({ source: "kv-cache", ...cached }, null, 2),
            },
          ],
        };
      }

      const settings = await routeTenantDb(tenant, env, async (client) => {
        await client.query(
          `INSERT INTO company_settings (org_id) VALUES ($1) ON CONFLICT DO NOTHING`,
          [tenant.orgId],
        );
        const res = await client.query<{
          currency: string;
          fiscal_year_start: number;
          sales_threshold: string;
        }>(
          `SELECT currency, fiscal_year_start, sales_threshold::text
           FROM company_settings
           WHERE org_id = $1`,
          [tenant.orgId],
        );
        return res.rows[0];
      });

      await env.SETTINGS.put(cacheKey, JSON.stringify(settings), {
        expirationTtl: 300,
      });

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({ source: "postgres", ...settings }, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    "update_company_settings",
    {
      title: "Update Company Settings",
      description:
        "Update your company's currency, fiscal year start month, or sales threshold (admin/owner only).",
      inputSchema: {
        currency: z.string().min(3).max(3).optional(),
        fiscalYearStart: z.number().int().min(1).max(12).optional(),
        salesThreshold: z.number().min(0).optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ currency, fiscalYearStart, salesThreshold }) => {
      if (tenant.role !== "admin" && tenant.role !== "owner") {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: "403 Forbidden: only organization admins or owners can update company settings.",
            },
          ],
        };
      }

      const updated = await routeTenantDb(tenant, env, async (client) => {
        await client.query(
          `INSERT INTO company_settings (org_id) VALUES ($1) ON CONFLICT DO NOTHING`,
          [tenant.orgId],
        );
        const res = await client.query<{
          currency: string;
          fiscal_year_start: number;
          sales_threshold: string;
        }>(
          `UPDATE company_settings
           SET currency = COALESCE($2, currency),
               fiscal_year_start = COALESCE($3, fiscal_year_start),
               sales_threshold = COALESCE($4, sales_threshold),
               updated_at = NOW()
           WHERE org_id = $1
           RETURNING currency, fiscal_year_start, sales_threshold::text`,
          [
            tenant.orgId,
            currency?.toUpperCase() ?? null,
            fiscalYearStart ?? null,
            salesThreshold ?? null,
          ],
        );
        return res.rows[0];
      });

      await env.SETTINGS.delete(tenantKey(tenant, "settings"));

      return {
        content: [
          { type: "text" as const, text: JSON.stringify(updated, null, 2) },
        ],
      };
    },
  );

  server.registerTool(
    "invite_member",
    {
      title: "Invite Member",
      description:
        "Create an organization invitation for a colleague by email (admin/owner only).",
      inputSchema: {
        email: z.string().email(),
        role: z.enum(["member", "admin"]).default("member"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ email, role }) => {
      if (tenant.role !== "admin" && tenant.role !== "owner") {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: "403 Forbidden: only organization admins or owners can invite members.",
            },
          ],
        };
      }

      const inviteId = crypto.randomUUID();
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

      await env.DB.prepare(
        `INSERT INTO invitation (id, organizationId, email, role, status, expiresAt, createdAt, inviterId)
         VALUES (?, ?, ?, ?, 'pending', ?, ?, ?)`,
      )
        .bind(
          inviteId,
          tenant.orgId,
          email.toLowerCase(),
          role,
          expiresAt.toISOString(),
          now.toISOString(),
          tenant.userId,
        )
        .run();

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                inviteId,
                email: email.toLowerCase(),
                role,
                acceptPath: `/accept-invite?id=${inviteId}`,
                note: "No email is sent; share this path with the invitee while they are signed in with the matching email.",
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.registerTool(
    "remove_member",
    {
      title: "Remove Member",
      description:
        "Remove a member from your organization by email so they lose access on their next request (admin/owner only).",
      inputSchema: {
        email: z.string().email(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ email }) => {
      if (tenant.role !== "admin" && tenant.role !== "owner") {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: "403 Forbidden: only organization admins or owners can remove members.",
            },
          ],
        };
      }

      const target = await env.DB.prepare(
        `SELECT m.id AS memberId
         FROM member m
         JOIN user u ON u.id = m.userId
         WHERE m.organizationId = ? AND LOWER(u.email) = ?`,
      )
        .bind(tenant.orgId, email.toLowerCase())
        .first<{ memberId: string }>();

      if (!target) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `Member '${email}' not found in your organization.`,
            },
          ],
        };
      }

      await env.DB.prepare("DELETE FROM member WHERE id = ?")
        .bind(target.memberId)
        .run();

      return {
        content: [
          {
            type: "text" as const,
            text: `Removed ${email} from the organization.`,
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
              text: "403 Forbidden: only organization admins or owners can list company members.",
            },
          ],
        };
      }

      const kysely = createKysely(env.DB);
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

  server.registerTool(
    "bulk_import_orders",
    {
      title: "Bulk Import Orders",
      description:
        "Queue a CSV bulk order import (columns: customer_id,product_id,quantity,order_date) for asynchronous background processing. Returns an importId immediately.",
      inputSchema: {
        csvText: z.string().min(1).describe("CSV text with header row: customer_id,product_id,quantity,order_date"),
      },
    },
    async ({ csvText }) => {
      const { tenant, env } = getProps();
      const parsed = parseCsvRows(csvText);
      if (!parsed.ok) {
        return {
          content: [{ type: "text" as const, text: `CSV validation error: ${parsed.error}` }],
          isError: true,
        };
      }

      const importId = `IMP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const totalRows = parsed.rows.length;

      await routeTenantDb(tenant, env, async (client) => {
        await client.query(
          `INSERT INTO imports (import_id, org_id, user_id, status, total_rows)
           VALUES ($1, $2, $3, 'queued', $4)`,
          [importId, tenant.orgId, tenant.userId, totalRows],
        );
      });

      const BATCH_SIZE = 50;
      for (let i = 0; i < totalRows; i += BATCH_SIZE) {
        const chunk = parsed.rows.slice(i, i + BATCH_SIZE);
        const envelope = createTenantEnvelope<ImportBatchPayload>(tenant, {
          importId,
          rows: chunk,
        });
        await env.ORDER_IMPORTS_QUEUE.send(envelope);
      }

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                importId,
                totalRows,
                status: "queued",
                message: `Queued ${totalRows} rows in ${Math.ceil(totalRows / BATCH_SIZE)} batch(es). Use get_import_status with importId "${importId}" to check progress.`,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.registerTool(
    "get_import_status",
    {
      title: "Get Import Status",
      description: "Check the status, row counts, and any row errors for a bulk order import.",
      inputSchema: {
        importId: z.string().min(1).describe("The importId returned by bulk_import_orders"),
      },
    },
    async ({ importId }) => {
      const { tenant, env } = getProps();
      const result = await routeTenantDb(tenant, env, async (client) => {
        const { rows: importRows } = await client.query<{
          import_id: string;
          status: string;
          total_rows: number;
          done_rows: number;
          failed_rows: number;
          error_summary: string | null;
          created_at: string;
          updated_at: string;
        }>(
          `SELECT import_id, status, total_rows, done_rows, failed_rows, error_summary, created_at, updated_at
           FROM imports
           WHERE import_id = $1`,
          [importId],
        );
        if (importRows.length === 0) {
          return null;
        }
        const { rows: errors } = await client.query<{
          row_number: number;
          reason: string;
        }>(
          `SELECT row_number, reason
           FROM import_errors
           WHERE import_id = $1
           ORDER BY row_number ASC
           LIMIT 20`,
          [importId],
        );
        return { ...importRows[0], errors };
      });

      if (!result) {
        return {
          content: [{ type: "text" as const, text: `Import "${importId}" not found.` }],
          isError: true,
        };
      }

      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
      };
    },
  );

  server.registerTool(
    "start_sales_report",
    {
      title: "Start Sales Report",
      description:
        "Start a durable year-end sales report Workflow for the signed-in company. Returns a runId immediately.",
      inputSchema: {
        year: z
          .number()
          .int()
          .min(2000)
          .max(2100)
          .optional()
          .describe("Calendar year to summarize (defaults to current year)"),
      },
    },
    async ({ year }) => {
      const { tenant, env } = getProps();
      const targetYear = year ?? new Date().getUTCFullYear();
      const runId = `RPT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

      await routeTenantDb(tenant, env, async (client) => {
        await client.query(
          `INSERT INTO reports (org_id, run_id, user_id, year, status, current_step)
           VALUES ($1, $2, $3, $4, 'running', 'queued')`,
          [tenant.orgId, runId, tenant.userId, targetYear],
        );
      });

      const envelope = createTenantEnvelope<SalesReportParams>(tenant, {
        runId,
        year: targetYear,
      });

      await env.SALES_REPORT_WORKFLOW.create({
        id: runId,
        params: envelope,
      });

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                runId,
                year: targetYear,
                status: "running",
                message: `Started sales report Workflow "${runId}" for ${targetYear}. Use get_report_status to check progress.`,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.registerTool(
    "get_report_status",
    {
      title: "Get Report Status",
      description:
        "Check the current step, status, any error, and summary of a sales report Workflow run.",
      annotations: { readOnlyHint: true },
      inputSchema: {
        runId: z.string().min(1).describe("The runId returned by start_sales_report"),
      },
    },
    async ({ runId }) => {
      const { tenant, env } = getProps();
      const report = await routeTenantDb(tenant, env, async (client) => {
        const { rows } = await client.query<{
          run_id: string;
          year: number;
          status: string;
          current_step: string;
          summary_json: unknown;
          approved_by_user_id: string | null;
          error_message: string | null;
          created_at: string;
          updated_at: string;
        }>(
          `SELECT run_id, year, status, current_step, summary_json, approved_by_user_id, error_message, created_at, updated_at
           FROM reports
           WHERE run_id = $1`,
          [runId],
        );
        return rows[0] ?? null;
      });

      if (!report) {
        return {
          content: [{ type: "text" as const, text: `Report run "${runId}" not found for your company.` }],
          isError: true,
        };
      }

      let workflowState: string | null = null;
      try {
        const instance = await env.SALES_REPORT_WORKFLOW.get(runId);
        const st = await instance.status();
        workflowState = st.status;
      } catch {
        // Instance may not exist in unit tests or may have been evicted
      }

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({ ...report, workflowState }, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    "approve_report",
    {
      title: "Approve Sales Report",
      description:
        "Approve a waiting sales report so the Workflow can publish it. Requires admin or owner role.",
      inputSchema: {
        runId: z.string().min(1).describe("The runId of the report waiting for approval"),
      },
    },
    async ({ runId }) => {
      const { tenant, env } = getProps();
      if (tenant.role !== "admin" && tenant.role !== "owner") {
        return {
          content: [
            {
              type: "text" as const,
              text: "Permission denied: only an admin or owner can approve a sales report.",
            },
          ],
          isError: true,
        };
      }

      const report = await routeTenantDb(tenant, env, async (client) => {
        const { rows } = await client.query<{ status: string }>(
          `SELECT status FROM reports WHERE run_id = $1`,
          [runId],
        );
        return rows[0] ?? null;
      });

      if (!report) {
        return {
          content: [{ type: "text" as const, text: `Report run "${runId}" not found for your company.` }],
          isError: true,
        };
      }

      const instance = await env.SALES_REPORT_WORKFLOW.get(runId);
      await instance.sendEvent({
        type: "manager-approval",
        payload: { approverUserId: tenant.userId },
      });

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                runId,
                approvedBy: tenant.userId,
                message: `Approval event sent for "${runId}". Use get_report_status to confirm publication.`,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  registerAppResource(
    server,
    "TaskStatus Widget",
    "ui://stockroom/task-status.html",
    {
      description: "Live progress and finished summary for sales report tasks",
      mimeType: RESOURCE_MIME_TYPE,
    },
    async () => ({
      contents: [
        {
          uri: "ui://stockroom/task-status.html",
          mimeType: RESOURCE_MIME_TYPE,
          text: taskStatusHtml,
        },
      ],
    }),
  );

  registerAppTool(
    server,
    "generate_sales_report",
    {
      title: "Generate Sales Report (Task)",
      description:
        "Start a durable year-end (or multi-year) sales report as an MCP Task backed by a Cloudflare Workflow. Reports >12 months pause in input_required for confirmation.",
      inputSchema: {
        year: z
          .number()
          .int()
          .min(2000)
          .max(2100)
          .optional()
          .describe("Calendar year to summarize (defaults to current year)"),
        months: z
          .number()
          .int()
          .min(1)
          .max(60)
          .optional()
          .describe("Number of months to cover (default 12; >12 requires confirmation)"),
      },
      _meta: { ui: { resourceUri: "ui://stockroom/task-status.html" } },
    },
    async ({ year, months }) => {
      const { tenant, env } = getProps();
      const targetYear = year ?? new Date().getUTCFullYear();
      const targetMonths = months ?? 12;
      const runId = `RPT-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

      await routeTenantDb(tenant, env, async (client) => {
        await client.query(
          `INSERT INTO reports (org_id, run_id, user_id, year, months, status, current_step, progress, progress_message)
           VALUES ($1, $2, $3, $4, $5, $6, 'queued', 0, 'Queued')`,
          [
            tenant.orgId,
            runId,
            tenant.userId,
            targetYear,
            targetMonths,
            targetMonths > 12 ? "input_required" : "running",
          ],
        );
      });

      const envelope = createTenantEnvelope<SalesReportParams>(tenant, {
        runId,
        year: targetMonths > 12 ? targetYear : targetYear,
        months: targetMonths,
      });

      await env.SALES_REPORT_WORKFLOW.create({
        id: runId,
        params: envelope,
      });

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                taskId: runId,
                runId,
                year: targetYear,
                months: targetMonths,
                status: targetMonths > 12 ? "input_required" : "working",
                progress: 0,
                progress_message:
                  targetMonths > 12
                    ? `Report covers ${targetMonths} months (>12). Confirm with tasks/update.`
                    : "Sales report Workflow started.",
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.registerTool(
    "subscribe_events",
    {
      title: "Subscribe to Events",
      description:
        "Subscribe the signed-in company to domain events (order.created, sales.threshold_reached) via poll or validated https:// webhook.",
      inputSchema: {
        eventTypes: z
          .array(z.enum(["order.created", "sales.threshold_reached"]))
          .min(1),
        deliveryMode: z.enum(["poll", "webhook"]).default("poll"),
        webhookUrl: z.string().optional(),
      },
    },
    async ({ eventTypes, deliveryMode, webhookUrl }) => {
      const { tenant, env } = getProps();
      if (deliveryMode === "webhook") {
        if (!webhookUrl) {
          return {
            content: [{ type: "text" as const, text: "webhookUrl is required when deliveryMode is 'webhook'." }],
            isError: true,
          };
        }
        const check = validateWebhookUrl(webhookUrl);
        if (!check.ok) {
          return {
            content: [{ type: "text" as const, text: check.error }],
            isError: true,
          };
        }
      }

      const subscriptionId = `SUB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      await routeTenantDb(tenant, env, async (client) => {
        await client.query(
          `INSERT INTO event_subscriptions (org_id, subscription_id, user_id, event_types, delivery_mode, webhook_url)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            tenant.orgId,
            subscriptionId,
            tenant.userId,
            eventTypes,
            deliveryMode,
            webhookUrl ?? null,
          ],
        );
      });

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              { subscriptionId, eventTypes, deliveryMode, status: "active" },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.registerTool(
    "list_recent_events",
    {
      title: "List Recent Events",
      description:
        "Fallback tool for clients without MCP Events support: lists recent domain events (order.created, sales.threshold_reached) for the signed-in company.",
      annotations: { readOnlyHint: true },
      inputSchema: {
        limit: z.number().int().min(1).max(50).optional(),
      },
    },
    async ({ limit }) => {
      const { tenant, env } = getProps();
      const maxRows = limit ?? 20;
      const events = await routeTenantDb(tenant, env, async (client) => {
        const { rows } = await client.query<{
          event_id: string;
          event_type: string;
          payload_json: unknown;
          status: string;
          created_at: string;
          published_at: string | null;
        }>(
          `SELECT event_id, event_type, payload_json, status, created_at, published_at
           FROM event_outbox
           ORDER BY created_at DESC
           LIMIT $1`,
          [maxRows],
        );
        return rows;
      });

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({ count: events.length, events }, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    "cancel_order",
    {
      title: "Cancel Order (Confirmed)",
      description:
        "Delete/cancel an order for the signed-in company. Requires two-step sealed confirmation: first call without confirmationToken to get a sealed token, then call again with confirmationToken.",
      annotations: { destructiveHint: true },
      inputSchema: {
        orderId: z.string().min(1).max(64),
        confirmationToken: z.string().optional(),
      },
    },
    async ({ orderId, confirmationToken }) => {
      const { tenant, env } = getProps();
      const argsDigest = await digestArgs({ orderId });

      if (!confirmationToken) {
        const token = await sealConfirmationToken(env.BETTER_AUTH_SECRET, {
          orgId: tenant.orgId,
          userId: tenant.userId,
          tool: "cancel_order",
          argsDigest,
        });
        auditLog({
          orgId: tenant.orgId,
          userId: tenant.userId,
          tool: "cancel_order",
          status: "ok",
          detail: "issued_confirmation_token",
        });
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  status: "confirmation_required",
                  message: `Confirm cancelling order ${orderId} by calling cancel_order again with confirmationToken.`,
                  orderId,
                  confirmationToken: token,
                },
                null,
                2,
              ),
            },
          ],
        };
      }

      const verified = await verifyConfirmationToken(
        env.BETTER_AUTH_SECRET,
        confirmationToken,
        {
          orgId: tenant.orgId,
          userId: tenant.userId,
          tool: "cancel_order",
          argsDigest,
        },
      );
      if (!verified.ok) {
        auditLog({
          orgId: tenant.orgId,
          userId: tenant.userId,
          tool: "cancel_order",
          status: "denied",
          detail: verified.error,
        });
        return {
          content: [{ type: "text" as const, text: `Confirmation refused: ${verified.error}` }],
          isError: true,
        };
      }

      const deleted = await routeTenantDb(tenant, env, async (client) => {
        const { rowCount } = await client.query(
          `DELETE FROM orders WHERE order_id = $1`,
          [orderId],
        );
        return (rowCount ?? 0) > 0;
      });

      if (!deleted) {
        auditLog({
          orgId: tenant.orgId,
          userId: tenant.userId,
          tool: "cancel_order",
          status: "error",
          detail: "order_not_found",
        });
        return {
          content: [{ type: "text" as const, text: `Order "${orderId}" not found.` }],
          isError: true,
        };
      }

      auditLog({
        orgId: tenant.orgId,
        userId: tenant.userId,
        tool: "cancel_order",
        status: "ok",
        detail: `cancelled_${orderId}`,
      });
      return {
        content: [
          {
            type: "text" as const,
            text: wrapUntrustedData(
              "order_cancellation",
              JSON.stringify({ orderId, status: "cancelled" }),
            ),
          },
        ],
      };
    },
  );

  registerAppResource(
    server,
    "SalesDashboard Widget",
    "ui://stockroom/sales-dashboard.html",
    {
      description: "Intent-driven composable sales dashboard (KPI, chart, table)",
      mimeType: RESOURCE_MIME_TYPE,
    },
    async () => ({
      contents: [
        {
          uri: "ui://stockroom/sales-dashboard.html",
          mimeType: RESOURCE_MIME_TYPE,
          text: salesDashboardHtml,
        },
      ],
    }),
  );

  registerAppTool(
    server,
    "get_sales_dashboard",
    {
      title: "Get Sales Dashboard",
      description:
        "Compose an intent-driven sales dashboard (KPI cards, charts, tables) from live Neon business data, user draft state, bulk imports, and report workflows.",
      annotations: { readOnlyHint: true },
      inputSchema: {
        intent: z
          .enum(["overview", "revenue_trend", "orders_and_drafts", "imports_and_reports"])
          .default("overview")
          .describe("Dashboard view matching the user's question"),
      },
      _meta: { ui: { resourceUri: "ui://stockroom/sales-dashboard.html" } },
    },
    async ({ intent }) => {
      const { tenant, env } = getProps();
      const blocks: Array<Record<string, unknown>> = [];

      if (intent === "overview" || intent === "revenue_trend") {
        const data = await routeTenantDb(tenant, env, async (client) => {
          const { rows: totals } = await client.query<{
            orders_count: number;
            revenue: number;
          }>(
            `SELECT COUNT(DISTINCT o.order_id)::int AS orders_count,
                    COALESCE(ROUND(SUM(oi.quantity * oi.unit_price), 2), 0)::float8 AS revenue
             FROM orders o
             LEFT JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id`,
          );
          const { rows: months } = await client.query<{
            month: string;
            revenue: number;
          }>(
            `SELECT TO_CHAR(o.order_date, 'YYYY-MM') AS month,
                    COALESCE(ROUND(SUM(oi.quantity * oi.unit_price), 2), 0)::float8 AS revenue
             FROM orders o
             JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
             GROUP BY 1
             ORDER BY 1 ASC
             LIMIT 12`,
          );
          return { totals: totals[0], months };
        });

        blocks.push({
          type: "kpi",
          items: [
            { label: "Total Orders", value: String(data.totals?.orders_count ?? 0) },
            { label: "Total Revenue", value: String(data.totals?.revenue ?? 0) },
          ],
        });
        blocks.push({
          type: "chart",
          title: "Monthly Revenue",
          bars: data.months.map((m) => ({ label: m.month, value: m.revenue })),
        });
      } else if (intent === "orders_and_drafts") {
        const orders = await routeTenantDb(tenant, env, async (client) => {
          const { rows } = await client.query<{
            order_id: string;
            order_date: string;
            customer_id: string;
          }>(
            `SELECT order_id, order_date::text AS order_date, customer_id
             FROM orders
             ORDER BY order_date DESC, order_id DESC
             LIMIT 10`,
          );
          return rows;
        });
        const stub = getUserStateStub(env, tenant);
        const draft = await stub.getDraft();

        blocks.push({
          type: "kpi",
          items: [
            { label: "Recent Orders", value: String(orders.length) },
            { label: "Draft Items", value: String(draft?.items.length ?? 0) },
          ],
        });
        blocks.push({
          type: "table",
          title: "Recent Orders",
          columns: ["Order ID", "Date", "Customer"],
          rows: orders.map((o) => [o.order_id, o.order_date, o.customer_id]),
        });
      } else {
        const { imports, reports } = await routeTenantDb(tenant, env, async (client) => {
          const { rows: imps } = await client.query<{
            import_id: string;
            status: string;
            total_rows: number;
          }>(
            `SELECT import_id, status, total_rows FROM imports ORDER BY created_at DESC LIMIT 5`,
          );
          const { rows: rpts } = await client.query<{
            run_id: string;
            year: number;
            status: string;
          }>(
            `SELECT run_id, year, status FROM reports ORDER BY created_at DESC LIMIT 5`,
          );
          return { imports: imps, reports: rpts };
        });

        blocks.push({
          type: "table",
          title: "Recent Imports & Reports",
          columns: ["Type", "ID", "Status"],
          rows: [
            ...imports.map((i) => ["Import", i.import_id, `${i.status} (${i.total_rows} rows)`]),
            ...reports.map((r) => ["Report", r.run_id, `${r.status} (${r.year})`]),
          ],
        });
      }

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({ intent, blocks }, null, 2),
          },
        ],
      };
    },
  );

  registerAppResource(
    server,
    "PlanStatus Widget",
    "ui://stockroom/plan-status.html",
    {
      description: "Shows company billing plan, monthly usage, and external upgrade link",
      mimeType: RESOURCE_MIME_TYPE,
    },
    async () => ({
      contents: [
        {
          uri: "ui://stockroom/plan-status.html",
          mimeType: RESOURCE_MIME_TYPE,
          text: planStatusHtml,
        },
      ],
    }),
  );

  registerAppTool(
    server,
    "get_my_plan",
    {
      title: "Get My Plan & Usage",
      description:
        "Show the signed-in company's current billing plan, monthly usage vs. limit, and upgrade link.",
      annotations: { readOnlyHint: true },
      inputSchema: {},
      _meta: { ui: { resourceUri: "ui://stockroom/plan-status.html" } },
    },
    async () => {
      const { tenant, env } = getProps();
      const planRow = await routeTenantDb(tenant, env, async (client) => {
        const { rows } = await client.query<{
          plan_id: PlanId;
          monthly_limit: number;
          status: string;
        }>(
          `SELECT plan_id, monthly_limit, status FROM billing_plans WHERE org_id = $1`,
          [tenant.orgId],
        );
        return rows[0] ?? { plan_id: "free" as PlanId, monthly_limit: 50, status: "active" };
      });

      const billingStub = getCompanyBillingStub(env, tenant.orgId);
      const usage = await billingStub.getUsage();
      const hideUpgrade = (env as unknown as Record<string, string | undefined>).HIDE_UPGRADE_LINK === "1";

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                planId: planRow.plan_id,
                status: planRow.status,
                used: usage.used,
                limit: planRow.monthly_limit,
                month: usage.month,
                upgradeUrl: hideUpgrade ? null : "https://checkout.stripe.com/test/stockroom-pro",
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.registerTool(
    "upgrade_plan",
    {
      title: "Upgrade Company Plan",
      description:
        "Create a Stripe test-mode Checkout session for the signed-in company (owner or admin only) and return the external checkout URL.",
      inputSchema: {
        planId: z.enum(["pro", "team"]),
      },
    },
    async ({ planId }) => {
      const { tenant, env } = getProps();
      if (tenant.role !== "owner" && tenant.role !== "admin") {
        return {
          content: [
            {
              type: "text" as const,
              text: "Permission denied: only an organization owner or admin can upgrade the company plan.",
            },
          ],
          isError: true,
        };
      }

      const stripeKey = (env as unknown as Record<string, string | undefined>).STRIPE_SECRET_KEY;
      let sessionId = `cs_test_${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
      let checkoutUrl = `https://checkout.stripe.com/c/pay/${sessionId}`;

      if (stripeKey) {
        const body = new URLSearchParams({
          mode: "payment",
          success_url: "https://learn-mcp-step-20.shayan-mcp.workers.dev/dashboard?upgraded=1",
          cancel_url: "https://learn-mcp-step-20.shayan-mcp.workers.dev/dashboard?cancelled=1",
          "line_items[0][price_data][currency]": "usd",
          "line_items[0][price_data][product_data][name]": `Stockroom ${planId.toUpperCase()} Plan`,
          "line_items[0][price_data][unit_amount]": String(PLAN_LIMITS[planId].priceUsd * 100),
          "line_items[0][quantity]": "1",
        });
        const resp = await fetch("https://api.stripe.com/v1/checkout/sessions", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${stripeKey}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: body.toString(),
        });
        if (!resp.ok) {
          const errText = await resp.text();
          return {
            content: [{ type: "text" as const, text: `Stripe Checkout error: ${errText}` }],
            isError: true,
          };
        }
        const session = (await resp.json()) as { id: string; url: string };
        sessionId = session.id;
        checkoutUrl = session.url;
      }

      const { Pool } = await import("pg");
      const pool = new Pool({ connectionString: env.DATABASE_URL });
      pool.on("error", () => {});
      try {
        await pool.query(
          `INSERT INTO stripe_checkout_sessions (session_id, org_id, plan_id, created_by_user_id)
           VALUES ($1, $2, $3, $4)`,
          [sessionId, tenant.orgId, planId, tenant.userId],
        );
      } finally {
        await pool.end();
      }

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                sessionId,
                planId,
                priceUsd: PLAN_LIMITS[planId].priceUsd,
                monthlyLimit: PLAN_LIMITS[planId].limit,
                checkoutUrl,
                message: "Open checkoutUrl in your browser to complete payment on Stripe.",
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  registerAppResource(
    server,
    "StockTable Widget",
    "ui://stockroom/stock-table.html",
    {
      description: "Live inventory stock levels and reorder alerts",
      mimeType: RESOURCE_MIME_TYPE,
    },
    async () => ({
      contents: [
        {
          uri: "ui://stockroom/stock-table.html",
          mimeType: RESOURCE_MIME_TYPE,
          text: stockTableHtml,
        },
      ],
    }),
  );

  registerAppTool(
    server,
    "list_stock",
    {
      title: "List Inventory Stock",
      description:
        "List current inventory SKUs, stock quantities, reorder levels, and unit costs for the signed-in company.",
      annotations: { readOnlyHint: true },
      inputSchema: {
        lowStockOnly: z.boolean().optional(),
      },
      _meta: { ui: { resourceUri: "ui://stockroom/stock-table.html" } },
    },
    async ({ lowStockOnly }) => {
      const { tenant, env } = getProps();
      const items = await routeTenantDb(tenant, env, async (client) => {
        // Seed default suppliers & inventory for new orgs on first access
        await client.query(
          `INSERT INTO suppliers (org_id, supplier_id, name, lead_time_days, terms_text)
           VALUES ($1, 'sup-karachi', 'Karachi Grain Mills', 3, 'Net 30, 2% discount on orders over $1000')
           ON CONFLICT (org_id, supplier_id) DO NOTHING`,
          [tenant.orgId],
        );
        await client.query(
          `INSERT INTO inv_products (org_id, sku, name, supplier_id, stock_qty, reorder_level, unit_cost)
           VALUES
             ($1, 'SKU-RICE-25', 'Basmati Rice 25kg', 'sup-karachi', 8, 15, 34.50),
             ($1, 'SKU-FLOUR-20', 'Wheat Flour 20kg', 'sup-karachi', 45, 20, 16.00),
             ($1, 'SKU-OIL-5L', 'Cooking Oil 5L', 'sup-karachi', 5, 12, 12.25)
           ON CONFLICT (org_id, sku) DO NOTHING`,
          [tenant.orgId],
        );
        const sql = lowStockOnly
          ? `SELECT sku, name, supplier_id, stock_qty, reorder_level, unit_cost::float8 AS unit_cost
             FROM inv_products WHERE stock_qty <= reorder_level ORDER BY sku ASC`
          : `SELECT sku, name, supplier_id, stock_qty, reorder_level, unit_cost::float8 AS unit_cost
             FROM inv_products ORDER BY sku ASC`;
        const { rows } = await client.query(sql);
        return rows;
      });

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({ items }, null, 2),
          },
        ],
      };
    },
  );

  server.registerTool(
    "create_purchase_order",
    {
      title: "Create Purchase Order",
      description: "Create a purchase order for a SKU from a supplier.",
      inputSchema: {
        supplierId: z.string().min(1),
        sku: z.string().min(1),
        quantity: z.number().int().min(1).max(10000),
      },
    },
    async ({ supplierId, sku, quantity }) => {
      const { tenant, env } = getProps();
      const poId = `PO-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const outcome = await routeTenantDb(tenant, env, async (client) => {
        const { rows: prod } = await client.query<{ unit_cost: number }>(
          `SELECT unit_cost::float8 AS unit_cost FROM inv_products WHERE sku = $1 AND supplier_id = $2`,
          [sku, supplierId],
        );
        if (prod.length === 0) {
          return { ok: false as const, error: `SKU "${sku}" from supplier "${supplierId}" not found.` };
        }
        const unitCost = prod[0].unit_cost;
        const totalCost = Math.round(unitCost * quantity * 100) / 100;
        await client.query(
          `INSERT INTO purchase_orders (org_id, po_id, supplier_id, status, total_cost, created_by_user_id)
           VALUES ($1, $2, $3, 'pending_approval', $4, $5)`,
          [tenant.orgId, poId, supplierId, totalCost, tenant.userId],
        );
        await client.query(
          `INSERT INTO po_items (org_id, po_id, line_number, sku, quantity, unit_cost)
           VALUES ($1, $2, 1, $3, $4, $5)`,
          [tenant.orgId, poId, sku, quantity, unitCost],
        );
        return { ok: true as const, poId, status: "pending_approval", totalCost };
      });

      if (!outcome.ok) {
        return { content: [{ type: "text" as const, text: outcome.error }], isError: true };
      }
      return { content: [{ type: "text" as const, text: JSON.stringify(outcome, null, 2) }] };
    },
  );

  server.registerTool(
    "approve_purchase_order",
    {
      title: "Approve Purchase Order",
      description: "Approve a pending purchase order (admin or owner only).",
      inputSchema: {
        poId: z.string().min(1),
      },
    },
    async ({ poId }) => {
      const { tenant, env } = getProps();
      if (tenant.role !== "admin" && tenant.role !== "owner") {
        return {
          content: [{ type: "text" as const, text: "Permission denied: only admin or owner can approve purchase orders." }],
          isError: true,
        };
      }
      const updated = await routeTenantDb(tenant, env, async (client) => {
        const { rows } = await client.query<{ po_id: string; status: string }>(
          `UPDATE purchase_orders
           SET status = 'approved', approved_by_user_id = $2
           WHERE po_id = $1
           RETURNING po_id, status`,
          [poId, tenant.userId],
        );
        return rows[0] ?? null;
      });
      if (!updated) {
        return { content: [{ type: "text" as const, text: `Purchase order "${poId}" not found.` }], isError: true };
      }
      return { content: [{ type: "text" as const, text: JSON.stringify(updated, null, 2) }] };
    },
  );

  server.registerTool(
    "add_to_po_draft",
    {
      title: "Add to PO Draft",
      description: "Add a SKU and quantity to the user's purchase-order draft in their Durable Object.",
      inputSchema: {
        supplierId: z.string().min(1),
        sku: z.string().min(1),
        quantity: z.number().int().min(1).max(10000),
      },
    },
    async ({ supplierId, sku, quantity }) => {
      const { tenant, env } = getProps();
      const id = env.PO_DRAFT.idFromName(`org:${tenant.orgId}:user:${tenant.userId}`);
      const stub = env.PO_DRAFT.get(id);
      const draft = await stub.addItem(supplierId, sku, quantity);
      return { content: [{ type: "text" as const, text: JSON.stringify(draft, null, 2) }] };
    },
  );

  server.registerTool(
    "view_po_draft",
    {
      title: "View PO Draft",
      description: "View the signed-in user's current purchase-order draft.",
      annotations: { readOnlyHint: true },
      inputSchema: {},
    },
    async () => {
      const { tenant, env } = getProps();
      const id = env.PO_DRAFT.idFromName(`org:${tenant.orgId}:user:${tenant.userId}`);
      const stub = env.PO_DRAFT.get(id);
      const draft = await stub.getDraft();
      return { content: [{ type: "text" as const, text: JSON.stringify(draft ?? { items: [] }, null, 2) }] };
    },
  );

  return server;
}

export const mcpHandler = createMcpHandler(createServer);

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

    if (url.pathname === "/webhooks/stripe" && request.method === "POST") {
      const rawBody = await request.text();
      const sig = request.headers.get("stripe-signature");
      const webhookSecret =
        (env as unknown as Record<string, string | undefined>).STRIPE_WEBHOOK_SECRET ??
        env.BETTER_AUTH_SECRET;
      const valid = await verifyStripeSignature(rawBody, sig, webhookSecret);
      if (!valid) {
        return new Response("Invalid Stripe signature", { status: 400 });
      }
      const event = JSON.parse(rawBody) as StripeWebhookEvent;
      const result = await processStripeWebhookEvent(event, env);
      return Response.json(result);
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
        .select(["organization.name as orgName", "member.role as role"])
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

    if (url.pathname === "/accept-invite" && request.method === "GET") {
      const inviteId = url.searchParams.get("id") ?? "";
      const session = await auth.api.getSession({ headers: request.headers });
      if (!session?.user) {
        return new Response(null, {
          status: 302,
          headers: { Location: `${origin}/login` },
        });
      }

      const invite = await env.DB.prepare(
        "SELECT id, organizationId, email, role, status FROM invitation WHERE id = ?",
      )
        .bind(inviteId)
        .first<{
          id: string;
          organizationId: string;
          email: string;
          role: string;
          status: string;
        }>();

      if (
        !invite ||
        invite.status !== "pending" ||
        invite.email.toLowerCase() !== session.user.email.toLowerCase()
      ) {
        return new Response("Invitation not found or email mismatch.", {
          status: 403,
        });
      }

      await env.DB.prepare(
        `INSERT INTO member (id, organizationId, userId, role, createdAt)
         VALUES (?, ?, ?, ?, ?)`,
      )
        .bind(
          crypto.randomUUID(),
          invite.organizationId,
          session.user.id,
          invite.role || "member",
          new Date().toISOString(),
        )
        .run();

      await env.DB.prepare(
        "UPDATE invitation SET status = 'accepted' WHERE id = ?",
      )
        .bind(invite.id)
        .run();

      return new Response(null, {
        status: 302,
        headers: { Location: `${origin}/dashboard` },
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
          const sharedPg = getHyperdriveUrl(env, "HYPERDRIVE_SHARED");
          const tenant = await resolveTenantContext(
            env.DB,
            sharedPg,
            userId,
            preferredOrgId,
          );
          if (!tenant) {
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
            props: { tenant, env } satisfies McpProps,
          } as unknown as ExecutionContext);
        },
        { resource: `${origin}/mcp` },
      );

      return protectedHandler(request);
    }

    return new Response("Not Found", { status: 404 });
  },

  async queue(
    batch: MessageBatch<TenantEnvelope<ImportBatchPayload | DomainEventPayload>>,
    env: Env,
  ): Promise<void> {
    const isDlq = batch.queue.endsWith("-dlq");
    const isEvents = batch.queue.includes("-events");
    for (const msg of batch.messages) {
      try {
        if (isEvents) {
          if (!isDlq) {
            await processEventBatch(
              msg.body as TenantEnvelope<DomainEventPayload>,
              env,
            );
          }
        } else if (isDlq) {
          await processDlqBatch(
            msg.body as TenantEnvelope<ImportBatchPayload>,
            env,
          );
        } else {
          await processImportBatch(
            msg.body as TenantEnvelope<ImportBatchPayload>,
            env,
          );
        }
        msg.ack();
      } catch (err) {
        console.error(`Queue message ${msg.id} failed (${batch.queue}):`, err);
        msg.retry();
      }
    }
  },
};
