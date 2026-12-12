import { DurableObject } from "cloudflare:workers";
import { tenantObjectName, type TenantContext } from "./tenant";

export interface DraftItem {
  productId: string;
  quantity: number;
}

export interface DraftOrder {
  customerId?: string;
  items: DraftItem[];
  updatedAt: string;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

const MAX_WRITES_PER_MINUTE = 20;
const WINDOW_MS = 60_000;
const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

export class UserState extends DurableObject<Env> {
  async checkWriteRateLimit(): Promise<RateLimitResult> {
    const now = Date.now();
    const cutoff = now - WINDOW_MS;
    const stored =
      (await this.ctx.storage.get<number[]>("rate_timestamps")) ?? [];
    const recent = stored.filter((ts) => ts > cutoff);

    if (recent.length >= MAX_WRITES_PER_MINUTE) {
      const oldest = recent[0];
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + WINDOW_MS - now) / 1000),
      );
      await this.ctx.storage.put("rate_timestamps", recent);
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }

    recent.push(now);
    await this.ctx.storage.put("rate_timestamps", recent);
    return {
      allowed: true,
      remaining: MAX_WRITES_PER_MINUTE - recent.length,
      retryAfterSeconds: 0,
    };
  }

  async getDraft(): Promise<DraftOrder | null> {
    return (await this.ctx.storage.get<DraftOrder>("draft")) ?? null;
  }

  async addToDraft(input: {
    customerId?: string;
    productId: string;
    quantity: number;
  }): Promise<DraftOrder> {
    const existing = (await this.ctx.storage.get<DraftOrder>("draft")) ?? {
      items: [],
      updatedAt: new Date().toISOString(),
    };

    const customerId = input.customerId ?? existing.customerId;
    const items = [...existing.items];
    const idx = items.findIndex((i) => i.productId === input.productId);
    if (idx >= 0) {
      items[idx] = {
        productId: input.productId,
        quantity: items[idx].quantity + input.quantity,
      };
    } else {
      items.push({ productId: input.productId, quantity: input.quantity });
    }

    const updated: DraftOrder = {
      customerId,
      items,
      updatedAt: new Date().toISOString(),
    };
    await this.ctx.storage.put("draft", updated);
    await this.ctx.storage.setAlarm(Date.now() + DRAFT_TTL_MS);
    return updated;
  }

  async clearDraft(): Promise<void> {
    await this.ctx.storage.delete("draft");
    await this.ctx.storage.deleteAlarm();
  }

  override async alarm(): Promise<void> {
    await this.ctx.storage.delete("draft");
  }
}

export function getUserStateStub(env: Env, tenant: TenantContext) {
  const name = tenantObjectName(tenant, `user:${tenant.userId}`);
  const id = env.USER_STATE.idFromName(name);
  return env.USER_STATE.get(id);
}
