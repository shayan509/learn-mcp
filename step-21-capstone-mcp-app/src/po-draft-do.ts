import { DurableObject } from "cloudflare:workers";

export interface PoDraftItem {
  sku: string;
  quantity: number;
}

export interface PoDraftState {
  supplierId: string | null;
  items: PoDraftItem[];
  updatedAt: string;
}

/**
 * Per-user Durable Object (`org:<orgId>:user:<userId>`) for strong-consistency
 * multi-message purchase order drafting.
 */
export class PoDraftDO extends DurableObject<Env> {
  async addItem(supplierId: string, sku: string, quantity: number): Promise<PoDraftState> {
    const current = (await this.ctx.storage.get<PoDraftState>("po_draft")) ?? {
      supplierId,
      items: [],
      updatedAt: new Date().toISOString(),
    };
    const existing = current.items.find((i) => i.sku === sku);
    if (existing) {
      existing.quantity += quantity;
    } else {
      current.items.push({ sku, quantity });
    }
    current.supplierId = supplierId;
    current.updatedAt = new Date().toISOString();
    await this.ctx.storage.put("po_draft", current);
    return current;
  }

  async getDraft(): Promise<PoDraftState | null> {
    return (await this.ctx.storage.get<PoDraftState>("po_draft")) ?? null;
  }

  async clearDraft(): Promise<void> {
    await this.ctx.storage.delete("po_draft");
  }
}
