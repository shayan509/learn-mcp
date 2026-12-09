# Step 07: Multi-Tenant MCP Servers and Databases

- **Live URL:** `https://learn-mcp-step-07.shayan-mcp.workers.dev/mcp` (Version ID: `12571363-bbc4-4118-96c7-af100cd424b2`)
- **What changed from Step 06:**
  - Added `TENANCY.md` comparing shared schema + RLS, schema-per-tenant, and dedicated database per tenant.
  - Added `src/tenant.ts` (`resolveTenantContext`, `tenantKey`, `tenantObjectName`, `TenantEnvelope`, and `routeTenantDb` routing `shared` vs `enterprise` Hyperdrive bindings).
  - Added `005_tenants_and_settings.sql` (`tenants` + RLS-protected `company_settings`) and `db/migrate-all.mjs`.
  - Added `list_my_companies`, `get_company_settings`, `update_company_settings` (admin-only, KV-cached), `invite_member`, `remove_member`, and `/accept-invite`.
  - Added `test/tenancy/isolation.test.ts` cross-tenant suite.
- **Verification:**
  - `npm.cmd run db:migrate:all`: applied `005_tenants_and_settings.sql` to both `step-07` (shared) and `step-07-enterprise` (dedicated) Neon branches.
  - `npm.cmd run typecheck`: passed (`wrangler types && tsc`).
  - `npm.cmd test`: 5/5 passed (`test/tenancy/isolation.test.ts`).
- **Client screenshots:**
  - `claude.png`: Claude updated company currency to `PKR` and created `ORD-5CC80BC7`.
  - `chatgpt.png`: ChatGPT retrieved company settings, listed company orders, and verified cross-company access isolation.
