import { DurableObject } from "cloudflare:workers";

/**
 * Company-scoped Durable Object (named `org:<orgId>`) for atomic monthly usage metering.
 * Single-writer execution guarantees concurrent tool calls cannot exceed `monthlyLimit`.
 */
export class CompanyBilling extends DurableObject<Env> {
  private monthKey(): string {
    return `usage:${new Date().toISOString().slice(0, 7)}`;
  }

  async checkAndIncrement(
    monthlyLimit: number,
  ): Promise<{ allowed: boolean; used: number; limit: number }> {
    const key = this.monthKey();
    const current = (await this.ctx.storage.get<number>(key)) ?? 0;
    if (current >= monthlyLimit) {
      return { allowed: false, used: current, limit: monthlyLimit };
    }
    const next = current + 1;
    await this.ctx.storage.put(key, next);
    return { allowed: true, used: next, limit: monthlyLimit };
  }

  async getUsage(): Promise<{ month: string; used: number }> {
    const key = this.monthKey();
    const used = (await this.ctx.storage.get<number>(key)) ?? 0;
    return { month: key.replace("usage:", ""), used };
  }
}
