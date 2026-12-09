# Tenancy Decision Record (`step-07-multi-tenancy`)

## 1. Isolation Model Comparison

| Dimension | Shared Schema + RLS (Pool) | Schema per Tenant (Bridge) | Dedicated Database / Neon Branch (Silo) |
|---|---|---|---|
| **Isolation** | Logical (`org_id` + `FORCE ROW LEVEL SECURITY`) | Namespace (`SET search_path`) | Physical (separate Postgres database / compute) |
| **Cost** | Lowest (one DB & Hyperdrive pool) | Low-medium | Higher (dedicated Hyperdrive + DB/compute) |
| **Migrations** | Run once | Must loop over every tenant schema | Must loop over every tenant database (`db:migrate:all`) |
| **Noisy Neighbours** | Shared CPU/IOPS | Shared CPU/IOPS | Isolated compute/IOPS |
| **Backups & Compliance** | Shared backups | Shared backups | Per-tenant PITR & residency |

## 2. Decision
- **Default (`shared` tier):** Small/medium distributors use **Shared Schema + Forced RLS** (`HYPERDRIVE_SHARED`). Every table includes `org_id` in its primary/foreign keys and enforces `USING` / `WITH CHECK` via `set_config('app.tenant_id', $1, true)`.
- **Enterprise (`enterprise` tier):** Large retailers requiring physical isolation use a **Dedicated Neon Database** (`HYPERDRIVE_ENTERPRISE`), routed transparently by `routeTenantDb()` in `src/tenant.ts`.

## 3. Tenant Touchpoints & Limitations
- **Tools:** Every tool resolves `{ orgId, userId, role, tier }` from the verified OAuth token + live D1 `member` table. No tool accepts `org_id` or `user_id` as input.
- **KV (`SETTINGS`):** Company settings are cached under `tenantKey(ctx, "settings")` (`org:<orgId>:settings`) and invalidated on `update_company_settings`.
- **Invitations:** Because this Worker sends no outbound email, `invite_member` creates a Better Auth `invitation` row in D1 and returns an `/accept-invite?id=...` link; the invitee must sign in with the matching email to accept.

## 4. Cross-Tenant Test Results
- `npm.cmd test` (`test/tenancy/isolation.test.ts`): **5/5 passed** — verified `tenantKey`/`tenantObjectName`/`TenantEnvelope`, unauthenticated `401`, live D1 membership + role demotion + immediate access loss on `remove_member`, shared-tier Company A vs dedicated-tier Company B isolation across DB/RLS/KV, and zero `org_id`/`user_id` tool inputs.
