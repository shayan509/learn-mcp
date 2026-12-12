# Server Architecture & Boundaries (`step-17-testing-and-observability`)

These boundaries are enforced by `scripts/check-architecture.sh` in CI on every push. Never change a rule and the code it governs in the same commit.

## Rules
1. **Database Driver & Tenant Isolation (`src/tenant.ts`, `src/db.ts` only):**
   - Only `src/tenant.ts` and `src/db.ts` may import `"pg"` or call `set_config('app.tenant_id', ...)`.
   - Tools, resources, prompts, queues, workflows, and widgets must go through `routeTenantDb(tenant, env, fn)`.
2. **KV Keys & Durable Object Names (`src/tenant.ts` only):**
   - Only `src/tenant.ts` may construct tenant-scoped KV keys (`tenantKey`) or Durable Object names (`tenantObjectName`).
3. **No Caller-Supplied Tenant IDs in Tool Schemas:**
   - No tool `inputSchema` may declare `orgId` or `userId`. Tenant identity always comes from the verified OAuth token (`getProps().tenant`).
4. **Widget Isolation (`widgets/`):**
   - Files in `widgets/` run in the browser sandbox and must never import `"pg"`, `src/tenant`, or `src/db`.
