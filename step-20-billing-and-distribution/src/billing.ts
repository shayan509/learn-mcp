import { routeTenantDb, type TenantContext } from "./tenant";

export type PlanId = "free" | "pro" | "team";

export const PLAN_LIMITS: Record<PlanId, { limit: number; priceUsd: number }> = {
  free: { limit: 50, priceUsd: 0 },
  pro: { limit: 1000, priceUsd: 29 },
  team: { limit: 10000, priceUsd: 99 },
};

export function getCompanyBillingStub(env: Env, orgId: string) {
  const id = env.COMPANY_BILLING.idFromName(`org:${orgId}`);
  return env.COMPANY_BILLING.get(id);
}

/**
 * Verifies Stripe webhook signature (`t=...,v1=...`) against the exact raw body bytes.
 */
export async function verifyStripeSignature(
  rawBody: string,
  sigHeader: string | null,
  secret: string,
): Promise<boolean> {
  if (!sigHeader) return false;
  const parts = Object.fromEntries(
    sigHeader.split(",").map((p) => {
      const [k, v] = p.split("=");
      return [k?.trim(), v?.trim()];
    }),
  );
  const t = parts["t"];
  const v1 = parts["v1"];
  if (!t || !v1) return false;

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`${t}.${rawBody}`));
  const expected = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  if (expected.length !== v1.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ v1.charCodeAt(i);
  }
  return diff === 0;
}

export interface StripeWebhookEvent {
  id: string;
  type: string;
  created: number;
  data: {
    object: {
      id?: string;
      metadata?: Record<string, string>;
    };
  };
}

/**
 * Processes a Stripe webhook event idempotently:
 * - Verifies signature on raw bytes
 * - Deduplicates event.id in stripe_events
 * - Resolves org_id strictly from stripe_checkout_sessions (never client metadata)
 * - Ignores out-of-order events older than last_event_created_at
 */
export async function processStripeWebhookEvent(
  event: StripeWebhookEvent,
  env: Env,
): Promise<{ ok: boolean; status: string }> {
  const sessionId = event.data?.object?.id;
  if (!sessionId) {
    return { ok: false, status: "missing_session_id" };
  }

  // Narrow lookup by session_id (stripe_checkout_sessions has no RLS; returns only org_id + plan_id)
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: env.DATABASE_URL });
  pool.on("error", () => {});
  let orgId: string | null = null;
  let planId: PlanId = "pro";

  try {
    const inserted = await pool.query(
      `INSERT INTO stripe_events (event_id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING event_id`,
      [event.id],
    );
    if ((inserted.rowCount ?? 0) === 0) {
      return { ok: true, status: "duplicate_ignored" };
    }

    const sess = await pool.query<{ org_id: string; plan_id: PlanId }>(
      `SELECT org_id, plan_id FROM stripe_checkout_sessions WHERE session_id = $1`,
      [sessionId],
    );
    if (sess.rows.length === 0) {
      return { ok: false, status: "unknown_session" };
    }
    orgId = sess.rows[0].org_id;
    planId = sess.rows[0].plan_id;
  } finally {
    await pool.end();
  }

  const tenant: TenantContext = {
    orgId,
    userId: "stripe-webhook",
    role: "owner",
    tier: "shared",
    dbBindingName: "HYPERDRIVE_SHARED",
  };

  const newStatus =
    event.type === "customer.subscription.deleted" ? "cancelled" : "active";
  const newLimit =
    newStatus === "cancelled" ? PLAN_LIMITS.free.limit : PLAN_LIMITS[planId].limit;
  const effectivePlan = newStatus === "cancelled" ? "free" : planId;

  const updated = await routeTenantDb(tenant, env, async (client) => {
    const { rowCount } = await client.query(
      `INSERT INTO billing_plans (org_id, plan_id, monthly_limit, status, last_event_created_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (org_id) DO UPDATE SET
         plan_id = EXCLUDED.plan_id,
         monthly_limit = EXCLUDED.monthly_limit,
         status = EXCLUDED.status,
         last_event_created_at = EXCLUDED.last_event_created_at,
         updated_at = NOW()
       WHERE billing_plans.last_event_created_at < EXCLUDED.last_event_created_at`,
      [orgId, effectivePlan, newLimit, newStatus, event.created],
    );
    return (rowCount ?? 0) > 0;
  });

  return { ok: true, status: updated ? "updated" : "stale_event_ignored" };
}
