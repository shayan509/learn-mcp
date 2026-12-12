import {
  type McpServer,
  type Task,
  type TaskStatus,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import { routeTenantDb, type TenantContext } from "./tenant";
import { confirmLargeReportScope } from "./workflows";

export interface ReportTaskRow {
  run_id: string;
  user_id: string;
  year: number;
  months: number;
  status: string;
  current_step: string;
  progress: number;
  progress_message: string | null;
  summary_json: unknown;
  approved_by_user_id: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export function mapReportStatusToTaskStatus(status: string): TaskStatus {
  switch (status) {
    case "input_required":
      return "input_required";
    case "published":
      return "completed";
    case "refused":
    case "failed":
      return "failed";
    case "cancelled":
      return "cancelled";
    default:
      return "working";
  }
}

export function toMcpTask(row: ReportTaskRow): Task {
  return {
    taskId: row.run_id,
    status: mapReportStatusToTaskStatus(row.status),
    statusMessage:
      row.error_message ??
      row.progress_message ??
      `${row.progress}% (${row.current_step})`,
    createdAt: new Date(row.created_at).toISOString(),
    lastUpdatedAt: new Date(row.updated_at).toISOString(),
    ttl: 7 * 24 * 60 * 60 * 1000,
  };
}

async function getOwnedReport(
  tenant: TenantContext,
  env: Env,
  taskId: string,
): Promise<ReportTaskRow | null> {
  return routeTenantDb(tenant, env, async (client) => {
    const { rows } = await client.query<ReportTaskRow>(
      `SELECT run_id, user_id, year, months, status, current_step, progress, progress_message,
              summary_json, approved_by_user_id, error_message, created_at, updated_at
       FROM reports
       WHERE run_id = $1`,
      [taskId],
    );
    return rows[0] ?? null;
  });
}

const EmptyParamsSchema = z.object({}).optional();
const TaskIdParamsSchema = z.object({ taskId: z.string().min(1) });
const TaskUpdateParamsSchema = z.object({
  taskId: z.string().min(1),
  confirmed: z.boolean(),
});

export function registerTaskHandlers(
  server: McpServer,
  getProps: () => { tenant: TenantContext; env: Env },
): void {
  server.server.setRequestHandler(
    "tasks/get",
    { params: TaskIdParamsSchema },
    async (params) => {
      const { tenant, env } = getProps();
      const { taskId } = params;
      const row = await getOwnedReport(tenant, env, taskId);
      if (!row) {
        throw new Error(`Task "${taskId}" not found`);
      }
      return toMcpTask(row);
    },
  );

  server.server.setRequestHandler(
    "tasks/result",
    { params: TaskIdParamsSchema },
    async (params) => {
      const { tenant, env } = getProps();
      const { taskId } = params;
      const row = await getOwnedReport(tenant, env, taskId);
      if (!row) {
        throw new Error(`Task "${taskId}" not found`);
      }
      if (row.status === "failed" || row.status === "refused" || row.status === "cancelled") {
        return {
          content: [
            {
              type: "text" as const,
              text: row.error_message ?? `Task ${taskId} ended with status ${row.status}.`,
            },
          ],
          isError: true,
        };
      }
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                taskId: row.run_id,
                status: row.status,
                progress: row.progress,
                summary: row.summary_json,
              },
              null,
              2,
            ),
          },
        ],
      };
    },
  );

  server.server.setRequestHandler(
    "tasks/cancel",
    { params: TaskIdParamsSchema },
    async (params) => {
      const { tenant, env } = getProps();
      const { taskId } = params;
      const row = await getOwnedReport(tenant, env, taskId);
      if (!row) {
        throw new Error(`Task "${taskId}" not found`);
      }

      try {
        const instance = await env.SALES_REPORT_WORKFLOW.get(taskId);
        await instance.terminate();
      } catch {
        // Instance may already be terminated or absent in unit tests
      }

      const updated = await routeTenantDb(tenant, env, async (client) => {
        const { rows } = await client.query<ReportTaskRow>(
          `UPDATE reports
           SET status = 'cancelled',
               current_step = 'cancelled',
               progress_message = 'Cancelled by user',
               error_message = 'Cancelled by user',
               updated_at = NOW()
           WHERE run_id = $1
           RETURNING run_id, user_id, year, months, status, current_step, progress, progress_message,
                     summary_json, approved_by_user_id, error_message, created_at, updated_at`,
          [taskId],
        );
        return rows[0];
      });

      return toMcpTask(updated);
    },
  );

  server.server.setRequestHandler(
    "tasks/list",
    { params: EmptyParamsSchema },
    async () => {
      const { tenant, env } = getProps();
      const rows = await routeTenantDb(tenant, env, async (client) => {
        const { rows: list } = await client.query<ReportTaskRow>(
          `SELECT run_id, user_id, year, months, status, current_step, progress, progress_message,
                  summary_json, approved_by_user_id, error_message, created_at, updated_at
           FROM reports
           ORDER BY created_at DESC
           LIMIT 25`,
        );
        return list;
      });
      return { tasks: rows.map(toMcpTask) };
    },
  );

  server.server.setRequestHandler(
    "tasks/update",
    { params: TaskUpdateParamsSchema },
    async (params) => {
      const { tenant, env } = getProps();
      const { taskId, confirmed } = params;
      const row = await getOwnedReport(tenant, env, taskId);
      if (!row || row.user_id !== tenant.userId) {
        throw new Error(`Task "${taskId}" not found`);
      }

      const result = await confirmLargeReportScope(tenant, taskId, confirmed, env);
      try {
        const instance = await env.SALES_REPORT_WORKFLOW.get(taskId);
        if (result.ok) {
          await instance.sendEvent({
            type: "large-report-confirm",
            payload: { confirmed: true, responderUserId: tenant.userId },
          });
        } else {
          await instance.terminate();
        }
      } catch {
        // Ignore if Workflow instance is not running in unit tests
      }

      const refreshed = await getOwnedReport(tenant, env, taskId);
      return toMcpTask(refreshed ?? row);
    },
  );
}
