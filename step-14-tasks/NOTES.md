# Step 14: Long-Running Work with Tasks

- **Live URL:** `https://learn-mcp-step-14.shayan-mcp.workers.dev/mcp` (Version ID: `7e14d17a-1d32-4948-938b-3b9b6d62c9f5`)
- **What changed from Step 13:**
  - Added MCP Tasks protocol handlers (`src/tasks.ts`): `tasks/get`, `tasks/result`, `tasks/cancel`, `tasks/list`, and `tasks/update` backed by `GenerateSalesReportWorkflow` and `reports` (Forced RLS on `org_id`).
  - Added `011_task_reports.sql` (`months`, `progress`, `progress_message`, `input_required`, `cancelled`).
  - Added `generate_sales_report` (`TaskStatus` widget `ui://stockroom/task-status.html` in `widgets/task-status.tsx`) while keeping `start_sales_report`, `get_report_status`, and `approve_report` as fallback tools.
  - Added `input_required` pause for >12-month reports with live D1 membership re-check on `tasks/update`.
- **Verification:**
  - `npm.cmd run build:widgets`: passed (4 widgets including `task-status`).
  - `npm.cmd run typecheck`: passed (`wrangler types && tsc`).
  - `vitest.cmd run test/tasks.test.ts`: 1/1 passed (cross-tenant `tasks/get` & `tasks/cancel` refusal, `input_required` D1 removal cancellation, and `tasks/cancel` Workflow termination).
- **Client screenshots:**
  - `claude.png`: Claude ran `generate_sales_report` (showing the `TaskStatus` widget), checked status, and approved the report.
  - `chatgpt.png`: ChatGPT ran `generate_sales_report` / fallback status tools and completed the 2026 sales report.
