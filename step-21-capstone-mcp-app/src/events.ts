import type { Client } from "pg";
import {
  resolveTenantContext,
  routeTenantDb,
  type TenantContext,
  type TenantEnvelope,
} from "./tenant";

export type DomainEventType = "order.created" | "sales.threshold_reached";

export interface DomainEventPayload {
  eventId: string;
  eventType: DomainEventType;
  orgId: string;
  createdAt: string;
  data: Record<string, unknown>;
}

/**
 * Validates a webhook URL against SSRF:
 * - HTTPS only
 * - No localhost, .local, or private/link-local IP literals
 */
export function validateWebhookUrl(rawUrl: string): {
  ok: true;
  url: URL;
} | {
  ok: false;
  error: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: "Invalid webhook URL." };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, error: "Webhook URL must use https://." };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host === "::1" ||
    host === "[::1]"
  ) {
    return { ok: false, error: "Webhook host cannot be localhost or .local." };
  }

  // Block private / link-local IPv4 literals
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return { ok: false, error: "Webhook host cannot be a private or link-local IP." };
    }
  }

  return { ok: true, url: parsed };
}

/**
 * Transactional outbox writer: inserts order.created (and sales.threshold_reached
 * if monthly sales cross the company's threshold for the first time that month)
 * inside the same Postgres transaction as create_order.
 */
export async function emitOrderEventsInTx(
  client: Client,
  tenant: TenantContext,
  order: {
    orderId: string;
    total: number;
    customerName: string;
    orderDate: string;
  },
): Promise<DomainEventPayload[]> {
  const events: DomainEventPayload[] = [];
  const nowIso = new Date().toISOString();

  const orderEvent: DomainEventPayload = {
    eventId: `EVT-${crypto.randomUUID().slice(0, 12).toUpperCase()}`,
    eventType: "order.created",
    orgId: tenant.orgId,
    createdAt: nowIso,
    data: {
      orderId: order.orderId,
      total: order.total,
      customerName: order.customerName,
    },
  };

  await client.query(
    `INSERT INTO event_outbox (org_id, event_id, event_type, payload_json, status)
     VALUES ($1, $2, $3, $4::jsonb, 'pending')
     ON CONFLICT (org_id, event_id) DO NOTHING`,
    [tenant.orgId, orderEvent.eventId, orderEvent.eventType, JSON.stringify(orderEvent)],
  );
  events.push(orderEvent);

  // Check if monthly sales crossed sales_threshold and haven't been emitted for this month
  const month = order.orderDate.slice(0, 7);
  const threshold = 1000;

  const { rows: monthRows } = await client.query<{ month_total: number }>(
    `SELECT COALESCE(SUM(oi.quantity * oi.unit_price), 0)::float8 AS month_total
     FROM orders o
     JOIN order_items oi ON oi.org_id = o.org_id AND oi.order_id = o.order_id
     WHERE TO_CHAR(o.order_date, 'YYYY-MM') = $1`,
    [month],
  );
  const monthTotal = monthRows[0]?.month_total ?? 0;

  if (monthTotal >= threshold) {
    const thresholdEventId = `EVT-THR-${month}`;
    const thresholdEvent: DomainEventPayload = {
      eventId: thresholdEventId,
      eventType: "sales.threshold_reached",
      orgId: tenant.orgId,
      createdAt: nowIso,
      data: {
        month,
        total: Math.round(monthTotal * 100) / 100,
        threshold,
      },
    };
    const { rowCount } = await client.query(
      `INSERT INTO event_outbox (org_id, event_id, event_type, payload_json, status)
       VALUES ($1, $2, $3, $4::jsonb, 'pending')
       ON CONFLICT (org_id, event_id) DO NOTHING`,
      [
        tenant.orgId,
        thresholdEvent.eventId,
        thresholdEvent.eventType,
        JSON.stringify(thresholdEvent),
      ],
    );
    if ((rowCount ?? 0) > 0) {
      events.push(thresholdEvent);
    }
  }

  return events;
}

/**
 * Idempotent Queue consumer for domain events:
 * Marks outbox row published (skipping if already published) and delivers
 * to webhook subscribers belonging strictly to the same orgId.
 */
export async function processEventBatch(
  envelope: TenantEnvelope<DomainEventPayload>,
  env: Env,
): Promise<{ delivered: number; skippedDuplicate: boolean }> {
  const tenant = await resolveTenantContext(
    env.DB,
    envelope.orgId,
    envelope.userId,
  );
  if (!tenant) {
    return { delivered: 0, skippedDuplicate: false };
  }

  const event = envelope.payload;

  const claimed = await routeTenantDb(tenant, env, async (client) => {
    const { rowCount } = await client.query(
      `UPDATE event_outbox
       SET status = 'published', published_at = NOW()
       WHERE event_id = $1 AND status = 'pending'`,
      [event.eventId],
    );
    return (rowCount ?? 0) > 0;
  });

  if (!claimed) {
    return { delivered: 0, skippedDuplicate: true };
  }

  const subs = await routeTenantDb(tenant, env, async (client) => {
    const { rows } = await client.query<{
      subscription_id: string;
      delivery_mode: string;
      webhook_url: string | null;
      event_types: string[];
    }>(
      `SELECT subscription_id, delivery_mode, webhook_url, event_types
       FROM event_subscriptions
       WHERE delivery_mode = 'webhook' AND webhook_url IS NOT NULL`,
    );
    return rows;
  });

  let delivered = 0;
  for (const sub of subs) {
    if (!sub.event_types.includes(event.eventType) || !sub.webhook_url) {
      continue;
    }
    const check = validateWebhookUrl(sub.webhook_url);
    if (!check.ok) {
      continue;
    }
    try {
      await fetch(check.url.toString(), {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-MCP-Event-Id": event.eventId,
          "X-MCP-Event-Type": event.eventType,
        },
        body: JSON.stringify(event),
        redirect: "manual",
      });
      delivered++;
    } catch {
      // Best-effort webhook delivery; outbox already recorded event
    }
  }

  return { delivered, skippedDuplicate: false };
}
