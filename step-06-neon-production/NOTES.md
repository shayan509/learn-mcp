# Step 06: Production Data Tools on Neon (Hyperdrive, Writes & Row-Level Security)

- **Live URL:** `https://learn-mcp-step-06.shayan-mcp.workers.dev/mcp` (Version ID: `0ff3293d-9d10-48ce-8327-b90bce1a9eb3`)
- **What changed from Step 05:**
  - Connected Neon Postgres (`step-06` branch) through **Cloudflare Hyperdrive** (`9a612db98b1b4d96abbf4a3ca19de8c0`) with query caching **disabled** (`--caching-disabled=true`).
  - Added least-privilege `mcp_connector` role (`NOBYPASSRLS`, no DDL/TRUNCATE) and **forced row-level security** (`ENABLE` + `FORCE ROW LEVEL SECURITY`) on every business and staging table.
  - Added `forTenant()` transaction wrapper (`set_config('app.tenant_id', $1, true)`).
  - Added `list_orders` (filters + cursor pagination), `get_sales_summary` (month/product/customer), and transactional `create_order`.
- **Verification:**
  - `npm.cmd run db:migrate`: applied `001`–`004` to both `step-06` and `dev` Neon branches.
  - `npm.cmd run typecheck`: passed (`wrangler types && tsc`).
  - `npm.cmd test`: 5/5 passed (`test/index.test.ts` — `rolbypassrls = false`, data matrix isolation, `list_orders` pagination, `get_sales_summary`, and static `org_id` query check).
- **Client screenshots:**
  - `claude.png`: Claude paged `list_orders` (page size 2 + `nextCursor`) and created `ORD-367BA42A` via `create_order`.
  - `chatgpt.png`: ChatGPT paged `list_orders` (page size 2 + `nextCursor`) and created `ORD-1CCDB8AA` via `create_order`.
