import type { Client } from "pg";
import { createKysely } from "./auth";
import { forTenant } from "./db";

export type TenantTier = "shared" | "enterprise";

export interface TenantContext {
  orgId: string;
  userId: string;
  role: string;
  tier: TenantTier;
  dbBindingName: "HYPERDRIVE_SHARED" | "HYPERDRIVE_ENTERPRISE";
}

export interface TenantEnvelope<T> {
  orgId: string;
  userId: string;
  requestId: string;
  payload: T;
}

/** Builds a tenant-scoped KV key: `org:<orgId>:<parts...>` */
export function tenantKey(
  ctx: Pick<TenantContext, "orgId">,
  ...parts: string[]
): string {
  return `org:${ctx.orgId}:${parts.join(":")}`;
}

/** Builds a tenant-scoped Durable Object name: `org:<orgId>:<name>` */
export function tenantObjectName(
  ctx: Pick<TenantContext, "orgId">,
  name: string,
): string {
  return `org:${ctx.orgId}:${name}`;
}

export function createTenantEnvelope<T>(
  ctx: Pick<TenantContext, "orgId" | "userId">,
  payload: T,
): TenantEnvelope<T> {
  return {
    orgId: ctx.orgId,
    userId: ctx.userId,
    requestId: crypto.randomUUID(),
    payload,
  };
}

/**
 * Resolves `{ orgId, userId, role, tier, dbBindingName }` once per request
 * from the verified token + live D1 `member` table (never from tool input).
 */
export async function resolveTenantContext(
  db: D1Database,
  sharedPgConnStr: string,
  userId: string,
  preferredOrgId?: string,
): Promise<TenantContext | null> {
  const kysely = createKysely(db);

  const membership = preferredOrgId
    ? await kysely
        .selectFrom("member")
        .select(["organizationId", "role"])
        .where("userId", "=", userId)
        .where("organizationId", "=", preferredOrgId)
        .executeTakeFirst()
    : await kysely
        .selectFrom("member")
        .select(["organizationId", "role"])
        .where("userId", "=", userId)
        .limit(1)
        .executeTakeFirst();

  if (!membership) {
    return null;
  }

  let tier: TenantTier = "shared";
  let dbBindingName: "HYPERDRIVE_SHARED" | "HYPERDRIVE_ENTERPRISE" =
    "HYPERDRIVE_SHARED";

  if (sharedPgConnStr) {
    const row = await forTenant(
      sharedPgConnStr,
      membership.organizationId,
      async (client) => {
        const res = await client.query<{
          tier: TenantTier;
          db_binding_name: "HYPERDRIVE_SHARED" | "HYPERDRIVE_ENTERPRISE";
        }>(
          "SELECT tier, db_binding_name FROM tenants WHERE org_id = $1",
          [membership.organizationId],
        );
        return res.rows[0];
      },
    ).catch(() => undefined);

    if (row) {
      tier = row.tier;
      dbBindingName = row.db_binding_name;
    }
  }

  return {
    orgId: membership.organizationId,
    userId,
    role: membership.role,
    tier,
    dbBindingName,
  };
}

export function getHyperdriveUrl(
  env: Env,
  bindingName: "HYPERDRIVE_SHARED" | "HYPERDRIVE_ENTERPRISE",
): string {
  const record = env as unknown as Record<
    string,
    { connectionString?: string } | string | undefined
  >;
  const hd = record[bindingName];
  if (hd && typeof hd === "object" && hd.connectionString) {
    return hd.connectionString;
  }
  if (
    bindingName === "HYPERDRIVE_ENTERPRISE" &&
    typeof record.ENTERPRISE_DATABASE_URL === "string" &&
    record.ENTERPRISE_DATABASE_URL
  ) {
    return record.ENTERPRISE_DATABASE_URL;
  }
  if (typeof record.DATABASE_URL === "string" && record.DATABASE_URL) {
    return record.DATABASE_URL;
  }
  throw new Error(`Database binding '${bindingName}' is not configured.`);
}

/**
 * Routes a tenant's database work to either the shared or dedicated enterprise
 * Hyperdrive pool, wrapped in `forTenant()` with `set_config('app.tenant_id', $1, true)`.
 */
export async function routeTenantDb<T>(
  ctx: TenantContext,
  env: Env,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  const connStr = getHyperdriveUrl(env, ctx.dbBindingName);
  return forTenant(connStr, ctx.orgId, fn);
}
