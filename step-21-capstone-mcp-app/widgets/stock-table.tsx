import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { useApp } from "@modelcontextprotocol/ext-apps/react";

interface StockItem {
  sku: string;
  name: string;
  supplier_id: string;
  stock_qty: number;
  reorder_level: number;
  unit_cost: number;
}

function parseStock(result: unknown): StockItem[] {
  try {
    const r = result as { content?: Array<{ type: string; text?: string }> };
    const text = r?.content?.find((c) => c.type === "text")?.text;
    if (!text) return [];
    const parsed = JSON.parse(text) as { items?: StockItem[] };
    return parsed.items ?? [];
  } catch {
    return [];
  }
}

function StockTableApp() {
  const [items, setItems] = useState<StockItem[]>([]);
  const { error } = useApp({
    appInfo: { name: "StockTable", version: "1.0.0" },
    capabilities: {},
    onAppCreated: (createdApp) => {
      createdApp.ontoolresult = (result) => {
        setItems(parseStock(result));
      };
    },
  });

  if (error) return <div style={{ padding: 16, color: "#ef4444" }}>Error: {error.message}</div>;

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: 16, maxWidth: 640, background: "#ffffff", color: "#111827", borderRadius: 12 }}>
      <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 10 }}>Stockroom Inventory ({items.length} SKUs)</div>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
        <thead>
          <tr>
            <th style={{ textAlign: "left", padding: "6px 8px", borderBottom: "1px solid #d1d5db" }}>SKU</th>
            <th style={{ textAlign: "left", padding: "6px 8px", borderBottom: "1px solid #d1d5db" }}>Product</th>
            <th style={{ textAlign: "right", padding: "6px 8px", borderBottom: "1px solid #d1d5db" }}>Stock</th>
            <th style={{ textAlign: "right", padding: "6px 8px", borderBottom: "1px solid #d1d5db" }}>Reorder</th>
            <th style={{ textAlign: "right", padding: "6px 8px", borderBottom: "1px solid #d1d5db" }}>Unit Cost</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const low = item.stock_qty <= item.reorder_level;
            return (
              <tr key={item.sku}>
                <td style={{ padding: "6px 8px", borderBottom: "1px solid #f3f4f6" }}>{item.sku}</td>
                <td style={{ padding: "6px 8px", borderBottom: "1px solid #f3f4f6" }}>{item.name}</td>
                <td style={{ padding: "6px 8px", borderBottom: "1px solid #f3f4f6", textAlign: "right", color: low ? "#dc2626" : "#111827", fontWeight: low ? 700 : 400 }}>
                  {item.stock_qty} {low ? "(LOW)" : ""}
                </td>
                <td style={{ padding: "6px 8px", borderBottom: "1px solid #f3f4f6", textAlign: "right" }}>{item.reorder_level}</td>
                <td style={{ padding: "6px 8px", borderBottom: "1px solid #f3f4f6", textAlign: "right" }}>${Number(item.unit_cost).toFixed(2)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<StockTableApp />);
