# Step 21: Capstone — Stockroom Inventory MCP App

- **Live URL:** `https://learn-mcp-step-21.shayan-mcp.workers.dev/mcp` (Version ID: `dbf3d005-e553-4921-a696-52e8f665ffb2`)
- **Architecture:**
  - **Worker (`learn-mcp-step-21`):** Streamable HTTP `/mcp` + OAuth 2.1 (`Better Auth` + D1 `learn-mcp-step-13-auth`).
  - **Neon Postgres (3NF + Forced RLS `app.tenant_id`):** `suppliers`, `inv_products`, `purchase_orders`, `po_items` (`014_inventory_capstone.sql`).
  - **Widgets (MCP Apps):** `StockTable` (`ui://stockroom/stock-table.html`), `SalesDashboard` (`ui://stockroom/sales-dashboard.html`), `PlanStatus`, `OrderForm`, `TaskStatus`.
- **Justified Extras (and why simpler isn't enough):**
  1. **Durable Objects (`PoDraftDO`, `org:<orgId>:user:<userId>`):** Staff build purchase orders across multiple messages; KV is eventually consistent (~60s) and would drop lines. Cost: Workers Free/\$5 base.
  2. **Semantic Search (`pgvector` + Workers AI `bge-m3`):** Staff ask natural-language questions about supplier terms & policies with citations or abstention (`SIMILARITY_THRESHOLD = 0.35`). Cost: <\$0.10/mo.
  3. **Workers KV (`SETTINGS`):** Fast per-company reorder defaults. Cost: Free tier.
- **Omitted Extras:**
  - *Enterprise Silo DB:* Left out because initial SMB distributors are well-served by Pool + Forced RLS.
  - *Company SSO:* Left out because SMB staff sign in with Better Auth email/password + OAuth 2.1.
- **Verification:**
  - `npm.cmd run build:widgets`: passed (7 widgets including `stock-table`).
  - `npm.cmd run typecheck`: passed (`wrangler types && tsc`).
  - `vitest.cmd run test/capstone.test.ts`: 1/1 passed (2-company cross-tenant isolation on `inv_products`, `purchase_orders`, and `PoDraftDO`, plus non-admin approval refusal).
- **Sell the Work, Not the Software:**
  - I would sell **AI-native Inventory & Reorder Operations** first to small multi-warehouse distributors (10–50 staff) at **\$49/month per company** (covering ~\$1–\$2/mo in Cloudflare + Neon costs), framed as *automated low-stock monitoring and manager-approved purchasing inside the AI chat they already use* rather than selling raw MCP software.
- **Client screenshots:**
  - `step-21-claude.png`: Claude rendered `StockTable` (showing low-stock alerts), created & approved `PO-39B6A844`, and rendered `SalesDashboard` (`overview` with 8 orders, 3790 revenue, and monthly chart).
  - `step-21-chatgpt.png`: ChatGPT created & approved `PO-6084A59B` and rendered `SalesDashboard` (`overview` with 8 orders, 3790 revenue, and monthly chart).
