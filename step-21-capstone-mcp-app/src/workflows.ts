import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import { ensureOrgSeeded } from "./db";
import {
  resolveTenantContext,
  routeTenantDb,
  type TenantContext,
  type TenantEnvelope,
} from "./tenant";

export interface SalesReportParams {
  runId: string;
  year: number;
  months?: number;
}

export interface ConfirmScopePayload {
  confirmed: boolean;
  responderUserId: string;
}

export interface ApprovalEventPayload {
  approverUserId: string;
}

interface OrderLineRow {
  order_id: string;
  order_date: string;
  customer_id: string;
  customer_name: string;
  product_id: string;
  product_name: string;
  quantity: number;
  line_total: number;
}

export interface SalesReportSummary {
  year: number;
  totalOrders: number;
  totalRevenue: number;
  byMonth: Array<{ month: string; revenue: number; orders: number }>;
  byProduct: Array<{ productId: string; name: string; revenue: number; units: number }>;
  byCustomer: Array<{ customerId: string; name: string; revenue: number; orders: number }>;
}

/**
 * Re-checks live D1 membership for both the run starter and the approver,
 * then either publishes the report or marks it refused.
 */
export async function publishReportWithAuthorityCheck(
  tenant: TenantContext,
  runId: string,
  approverUserId: string,
  env: Env,
): Promise<{ published: boolean; reason?: string }> {
  const starterMember = await env.DB.prepare(
    "SELECT role FROM member WHERE organizationId = ? AND userId = ?",
  )
    .bind(tenant.orgId, tenant.userId)
    .first<{ role: string }>();

  if (!starterMember) {
    const reason = "Run starter is no longer a member of this organization.";
    await routeTenantDb(tenant, env, async (client) => {
      await client.query(
        `UPDATE reports
         SET status = 'refused', current_step = 'refused', error_message = $2, updated_at = NOW()
         WHERE run_id = $1`,
        [runId, reason],
      );
    });
    return { published: false, reason };
  }

  const approverMember = await env.DB.prepare(
    "SELECT role FROM member WHERE organizationId = ? AND userId = ?",
  )
    .bind(tenant.orgId, approverUserId)
    .first<{ role: string }>();

  if (!approverMember || (approverMember.role !== "admin" && approverMember.role !== "owner")) {
    const reason =
      "Approver is no longer an admin or owner of this organization at publish time.";
    await routeTenantDb(tenant, env, async (client) => {
      await client.query(
        `UPDATE reports
         SET status = 'refused', current_step = 'refused', error_message = $2, updated_at = NOW()
         WHERE run_id = $1`,
        [runId, reason],
      );
    });
    return { published: false, reason };
  }

  await routeTenantDb(tenant, env, async (client) => {
    await client.query(
      `UPDATE reports
       SET status = 'published',
           current_step = 'published',
           approved_by_user_id = $2,
           error_message = NULL,
           updated_at = NOW()
       WHERE run_id = $1`,
      [runId, approverUserId],
    );
  });

  return { published: true };
}

/**
 * Re-checks live D1 membership for the task starter when a large-report
 * confirmation arrives, and either marks it cancelled or resumes.
 */
export async function confirmLargeReportScope(
  tenant: TenantContext,
  runId: string,
  confirmed: boolean,
  env: Env,
): Promise<{ ok: boolean; status: string; reason?: string }> {
  const starterMember = await env.DB.prepare(
    "SELECT role FROM member WHERE organizationId = ? AND userId = ?",
  )
    .bind(tenant.orgId, tenant.userId)
    .first<{ role: string }>();

  if (!starterMember) {
    const reason = "Task starter is no longer a member of this organization; task cancelled.";
    await routeTenantDb(tenant, env, async (client) => {
      await client.query(
        `UPDATE reports
         SET status = 'cancelled', current_step = 'cancelled', progress_message = $2, error_message = $2, updated_at = NOW()
         WHERE run_id = $1`,
        [runId, reason],
      );
    });
    return { ok: false, status: "cancelled", reason };
  }

  if (!confirmed) {
    const reason = "Multi-year report cancelled by user.";
    await routeTenantDb(tenant, env, async (client) => {
      await client.query(
        `UPDATE reports
         SET status = 'cancelled', current_step = 'cancelled', progress_message = $2, error_message = $2, updated_at = NOW()
         WHERE run_id = $1`,
        [runId, reason],
      );
    });
    return { ok: false, status: "cancelled", reason };
  }

  await routeTenantDb(tenant, env, async (client) => {
    await client.query(
      `UPDATE reports
       SET status = 'running', current_step = 'confirmed', progress = 20, progress_message = 'Scope confirmed; fetching orders', updated_at = NOW()
       WHERE run_id = $1`,
      [runId],
    );
  });
  return { ok: true, status: "running" };
}

export class GenerateSalesReportWorkflow extends WorkflowEntrypoint<
  Env,
  TenantEnvelope<SalesReportParams>
> {
  async run(
    event: WorkflowEvent<TenantEnvelope<SalesReportParams>>,
    step: WorkflowStep,
  ): Promise<{ runId: string; status: string }> {
    const envelope = event.payload;
    const { runId, year, months = 12 } = envelope.payload;

    const tenant = await resolveTenantContext(
      this.env.DB,
      envelope.orgId,
      envelope.userId,
    );
    if (!tenant) {
      throw new Error(
        `User ${envelope.userId} is not a member of organization ${envelope.orgId}.`,
      );
    }

    if (months > 12) {
      await step.do("request-scope-confirmation", async () => {
        await routeTenantDb(tenant, this.env, async (client) => {
          await client.query(
            `UPDATE reports
             SET status = 'input_required',
                 current_step = 'awaiting-confirmation',
                 progress = 10,
                 progress_message = $2,
                 updated_at = NOW()
             WHERE run_id = $1`,
            [
              runId,
              `Report covers ${months} months (>12). Confirm to continue.`,
            ],
          );
        });
      });

      const confirmEvent = await step.waitForEvent<ConfirmScopePayload>(
        "wait-for-scope-confirm",
        { type: "large-report-confirm", timeout: "24 hours" },
      );

      const confirmResult = await step.do("verify-scope-confirm", async () => {
        if (confirmEvent.payload.responderUserId !== tenant.userId) {
          const reason = "Only the user who started this task can confirm it.";
          await routeTenantDb(tenant, this.env, async (client) => {
            await client.query(
              `UPDATE reports
               SET status = 'cancelled', current_step = 'cancelled', error_message = $2, updated_at = NOW()
               WHERE run_id = $1`,
              [runId, reason],
            );
          });
          return { ok: false, status: "cancelled", reason };
        }
        return confirmLargeReportScope(
          tenant,
          runId,
          confirmEvent.payload.confirmed,
          this.env,
        );
      });

      if (!confirmResult.ok) {
        return { runId, status: "cancelled" };
      }
    }

    const rows = await step.do("fetch-orders-paged", async () => {
      const allRows: OrderLineRow[] = [];
      const PAGE_SIZE = 100;
      let offset = 0;

      while (true) {
        const page = await routeTenantDb<OrderLineRow[]>(tenant, this.env, async (client) => {
          if (offset === 0) {
            await ensureOrgSeeded(client, tenant.orgId);
          }
          await client.query(
            `UPDATE reports
             SET status = 'running', current_step = 'fetch-orders-paged', progress = 35, progress_message = 'Fetching orders from Neon', updated_at = NOW()
             WHERE run_id = $1`,
            [runId],
          );
          const { rows: pageRows } = await client.query<OrderLineRow>(
            `SELECT o.order_id,
                    o.order_date::text AS order_date,
                    o.customer_id,
                    c.name AS customer_name,
                    oi.product_id,
                    p.name AS product_name,
                    oi.quantity::int AS quantity,
                    (oi.quantity * oi.unit_price)::float8 AS line_total
             FROM orders o
             JOIN customers c ON c.org_id = o.org_id AND c.customer_id = o.customer_id
             JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
             JOIN products p ON p.org_id = o.org_id AND p.product_id = oi.product_id
             WHERE EXTRACT(YEAR FROM o.order_date) = $1
             ORDER BY o.order_date ASC, o.order_id ASC, oi.line_number ASC
             LIMIT $2 OFFSET $3`,
            [year, PAGE_SIZE, offset],
          );
          return pageRows;
        });

        allRows.push(...page);
        if (page.length < PAGE_SIZE) {
          break;
        }
        offset += PAGE_SIZE;
      }

      return allRows;
    });

    const summary = await step.do("compute-summaries", async () => {
      const orderIds = new Set<string>();
      let totalRevenue = 0;
      const monthMap = new Map<string, { revenue: number; orders: Set<string> }>();
      const productMap = new Map<string, { name: string; revenue: number; units: number }>();
      const customerMap = new Map<string, { name: string; revenue: number; orders: Set<string> }>();

      for (const r of rows) {
        orderIds.add(r.order_id);
        totalRevenue += Number(r.line_total);

        const month = r.order_date.slice(0, 7);
        const m = monthMap.get(month) ?? { revenue: 0, orders: new Set<string>() };
        m.revenue += Number(r.line_total);
        m.orders.add(r.order_id);
        monthMap.set(month, m);

        const p = productMap.get(r.product_id) ?? {
          name: r.product_name,
          revenue: 0,
          units: 0,
        };
        p.revenue += Number(r.line_total);
        p.units += Number(r.quantity);
        productMap.set(r.product_id, p);

        const c = customerMap.get(r.customer_id) ?? {
          name: r.customer_name,
          revenue: 0,
          orders: new Set<string>(),
        };
        c.revenue += Number(r.line_total);
        c.orders.add(r.order_id);
        customerMap.set(r.customer_id, c);
      }

      const result: SalesReportSummary = {
        year,
        totalOrders: orderIds.size,
        totalRevenue: Math.round(totalRevenue * 100) / 100,
        byMonth: Array.from(monthMap.entries())
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([month, v]) => ({
            month,
            revenue: Math.round(v.revenue * 100) / 100,
            orders: v.orders.size,
          })),
        byProduct: Array.from(productMap.entries())
          .sort(([, a], [, b]) => b.revenue - a.revenue)
          .map(([productId, v]) => ({
            productId,
            name: v.name,
            revenue: Math.round(v.revenue * 100) / 100,
            units: v.units,
          })),
        byCustomer: Array.from(customerMap.entries())
          .sort(([, a], [, b]) => b.revenue - a.revenue)
          .map(([customerId, v]) => ({
            customerId,
            name: v.name,
            revenue: Math.round(v.revenue * 100) / 100,
            orders: v.orders.size,
          })),
      };

      return result;
    });

    await step.do("save-draft-report", async () => {
      await routeTenantDb(tenant, this.env, async (client) => {
        await client.query(
          `INSERT INTO reports (org_id, run_id, user_id, year, months, status, current_step, progress, progress_message, summary_json)
           VALUES ($1, $2, $3, $4, $5, 'waiting_approval', 'waiting-approval', 90, 'Waiting for manager approval', $6::jsonb)
           ON CONFLICT (org_id, run_id) DO UPDATE SET
             status = 'waiting_approval',
             current_step = 'waiting-approval',
             progress = 90,
             progress_message = 'Waiting for manager approval',
             summary_json = EXCLUDED.summary_json,
             updated_at = NOW()`,
          [tenant.orgId, runId, tenant.userId, year, months, JSON.stringify(summary)],
        );
      });
    });

    const approvalEvent = await step.waitForEvent<ApprovalEventPayload>(
      "wait-for-manager-approval",
      {
        type: "manager-approval",
        timeout: "7 days",
      },
    );

    const publishResult = await step.do("publish-report", async () => {
      return publishReportWithAuthorityCheck(
        tenant,
        runId,
        approvalEvent.payload.approverUserId,
        this.env,
      );
    });

    return {
      runId,
      status: publishResult.published ? "published" : "refused",
    };
  }
}
