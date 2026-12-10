# Step 13: Durable Jobs with Cloudflare Workflows

- **Live URL:** `https://learn-mcp-step-13.shayan-mcp.workers.dev/mcp` (Version ID: `fd15df31-7bd4-4f20-820e-54bdb515a38a`)
- **What changed from Step 12:**
  - Added `GenerateSalesReportWorkflow` (`src/workflows.ts`) bound as `SALES_REPORT_WORKFLOW` (`learn-mcp-step-13-sales-report`).
  - Added `009_sales_reports.sql` + `010_fix_reports_rls.sql` (`reports` table with Forced RLS on `org_id`).
  - Added `start_sales_report`, `get_report_status`, and `approve_report` tools with `step.waitForEvent("manager-approval")` and live D1 authority re-check before publishing.
- **Verification:**
  - `npm.cmd run typecheck`: passed (`wrangler types && tsc`).
  - `vitest.cmd run test/workflows.test.ts`: 1/1 passed (tenant isolation, non-admin refusal, runtime approver demotion refusal, and valid admin publish).
- **Client screenshots:**
  - `claude.png`: Claude started a 2026 sales report (`start_sales_report`), checked status (`get_report_status` → `waiting_approval`), and approved it (`approve_report` → `published`).
  - `chatgpt.png`: ChatGPT started a 2026 sales report, checked status, and approved it to `published`.
