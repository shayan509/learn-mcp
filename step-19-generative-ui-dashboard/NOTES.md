# Step 19: Generative UI: An Intent-Driven Sales Dashboard

- **Live URL:** `https://learn-mcp-step-19.shayan-mcp.workers.dev/mcp` (Version ID: `d7da467a-3182-428b-9896-61f85516fe7a`)
- **What changed from Step 18:**
  - Added composable approved-parts `SalesDashboard` widget (`widgets/sales-dashboard.tsx`, `ui://stockroom/sales-dashboard.html`) supporting `kpi`, `chart`, and `table` blocks with React XSS-safe text rendering.
  - Added `get_sales_dashboard` (`intent`: `overview | revenue_trend | orders_and_drafts | imports_and_reports`) combining live Neon data, `UserState` DO drafts, bulk imports, and Workflow reports.
  - Added `evals/dashboard-prompts.json` (20 intent-to-widget prompts) and `test/dashboard.test.ts`.
  - **Generative UI vs. Fixed UI:** Generative UI excels for varied manager questions (*"how did we do last quarter?"*, *"show pending imports and my draft"*), whereas fixed screens (`order-form`) remain faster and more predictable for repetitive high-frequency data entry.
- **Verification:**
  - `npm.cmd run build:widgets`: passed (5 widgets including `sales-dashboard`).
  - `npm.cmd run typecheck`: passed (`wrangler types && tsc`).
  - `vitest.cmd run test/dashboard.test.ts`: 1/1 passed.
- **Client screenshots:**
  - `claude.png`: Claude rendered the `SalesDashboard` widget for two different intents (`overview` and `orders_and_drafts`).
  - `chatgpt.png`: ChatGPT rendered the `SalesDashboard` widget for two different intents against `learn-mcp-step-19`.
