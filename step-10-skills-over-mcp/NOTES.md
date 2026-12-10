# Step 10: Skills over MCP

- **Live URL:** `https://learn-mcp-step-10.shayan-mcp.workers.dev/mcp` (Version ID: `6922ea84-1f82-4ae3-a2cd-9baba5e11fa8`)
- **Milestone 3 Project Defence Video:** (pending recording)
- **What changed from Step 09:**
  - Added `007_company_playbook.sql` (`company_playbook` table with forced RLS).
  - Added Skills over MCP (`src/skills.ts`): shared `monthly-sales-review` skill and per-company `company-playbook` skill (`cacheScope: "private"`, SHA-256 digest, quoted data rendering).
  - Added admin-only `update_company_playbook` tool (`max(300)` per field, `403 Forbidden` for `"member"`).
- **Verification:**
  - `npm.cmd run typecheck`: passed (`wrangler types && tsc`).
  - `npm.cmd test`: 2/2 passed (`test/skills.test.ts` — shared + private skills, `cacheScope: "private"`, cross-tenant isolation, `403` for member).
- **Client screenshots:**
  - `claude.png`: Claude updated `company_playbook` via `update_company_playbook` (`75,000 PKR/month`, `Net-15`, `Director sign-off above 10%`).
  - `chatgpt.png`: ChatGPT ran the monthly sales review, rendering `OrdersTable` and `SalesChart`.
