import { useApp } from "@modelcontextprotocol/ext-apps/react";
import React, { useState } from "react";
import { createRoot } from "react-dom/client";

interface FormSeed {
  customers: Array<{ customer_id: string; name: string }>;
  products: Array<{ product_id: string; name: string; catalog_price: string }>;
}

function parseSeed(result: unknown): FormSeed | null {
  try {
    const r = result as { content?: Array<{ type: string; text?: string }> };
    const text = r?.content?.find((c) => c.type === "text")?.text;
    if (!text) return null;
    return JSON.parse(text) as FormSeed;
  } catch {
    return null;
  }
}

function OrderFormApp() {
  const [seed, setSeed] = useState<FormSeed | null>(null);
  const [customerId, setCustomerId] = useState("");
  const [productId, setProductId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const { app, error } = useApp({
    appInfo: { name: "OrderForm", version: "1.0.0" },
    capabilities: {},
    onAppCreated: (createdApp) => {
      createdApp.ontoolresult = (result) => {
        const parsed = parseSeed(result);
        if (parsed) {
          setSeed(parsed);
          if (parsed.customers[0]) setCustomerId(parsed.customers[0].customer_id);
          if (parsed.products[0]) setProductId(parsed.products[0].product_id);
        }
      };
    },
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!app || !customerId || !productId || submitting) return;
    setSubmitting(true);
    setStatus(null);
    try {
      const res = (await app.callServerTool({
        name: "create_order",
        arguments: {
          customerId,
          items: [{ productId, quantity }],
        },
      })) as { isError?: boolean; content?: Array<{ type: string; text?: string }> };
      const msg = res?.content?.find((c) => c.type === "text")?.text ?? "Done";
      setStatus({ ok: !res?.isError, text: msg });
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : "Failed" });
    } finally {
      setSubmitting(false);
    }
  }

  if (error) {
    return <div style={{ padding: 16, color: "#ef4444" }}>Error: {error.message}</div>;
  }

  if (!seed) {
    return <div style={{ padding: 16, fontFamily: "system-ui, sans-serif", color: "#64748b" }}>Loading order form...</div>;
  }

  const selectedProd = seed.products.find((p) => p.product_id === productId);
  const estTotal = selectedProd ? (Number(selectedProd.catalog_price) * quantity).toFixed(2) : "0.00";

  return (
    <form onSubmit={handleSubmit} style={{ fontFamily: "system-ui, sans-serif", padding: 16, color: "#0f172a", background: "#ffffff", borderRadius: 12, display: "grid", gap: 12 }}>
      <h2 style={{ margin: 0, fontSize: 18 }}>Create New Order</h2>
      <label style={{ display: "grid", gap: 4, fontSize: 13, fontWeight: 600 }}>
        Customer
        <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }}>
          {seed.customers.map((c) => (
            <option key={c.customer_id} value={c.customer_id}>{c.name}</option>
          ))}
        </select>
      </label>
      <label style={{ display: "grid", gap: 4, fontSize: 13, fontWeight: 600 }}>
        Product
        <select value={productId} onChange={(e) => setProductId(e.target.value)} style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }}>
          {seed.products.map((p) => (
            <option key={p.product_id} value={p.product_id}>{p.name} ({p.catalog_price})</option>
          ))}
        </select>
      </label>
      <label style={{ display: "grid", gap: 4, fontSize: 13, fontWeight: 600 }}>
        Quantity
        <input type="number" min={1} max={10000} value={quantity} onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))} style={{ padding: 8, borderRadius: 8, border: "1px solid #cbd5e1" }} />
      </label>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontSize: 14, fontWeight: 600 }}>Estimated Total: {estTotal}</span>
        <button type="submit" disabled={submitting} style={{ padding: "9px 16px", borderRadius: 8, border: 0, background: "#2563eb", color: "#fff", fontWeight: 600, cursor: submitting ? "wait" : "pointer" }}>
          {submitting ? "Creating..." : "Create Order"}
        </button>
      </div>
      {status && (
        <div style={{ padding: 10, borderRadius: 8, fontSize: 13, background: status.ok ? "#ecfdf5" : "#fef2f2", color: status.ok ? "#065f46" : "#991b1b" }}>
          {status.text}
        </div>
      )}
    </form>
  );
}

createRoot(document.getElementById("root")!).render(<OrderFormApp />);
