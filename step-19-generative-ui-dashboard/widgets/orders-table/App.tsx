import { useApp } from "@modelcontextprotocol/ext-apps/react";
import React, { useState } from "react";
import { createRoot } from "react-dom/client";

interface OrderRow {
  order_id: string;
  order_date: string;
  customer_id: string;
  customer_name: string;
  item_count: number;
  order_total: string;
}

interface OrdersPage {
  orders: OrderRow[];
  nextCursor: string | null;
}

function parseResult(result: unknown): OrdersPage | null {
  try {
    const r = result as { content?: Array<{ type: string; text?: string }> };
    const text = r?.content?.find((c) => c.type === "text")?.text;
    if (!text) return null;
    return JSON.parse(text) as OrdersPage;
  } catch {
    return null;
  }
}

function OrdersTableApp() {
  const [page, setPage] = useState<OrdersPage | null>(null);
  const [loading, setLoading] = useState(false);

  const { app, error } = useApp({
    appInfo: { name: "OrdersTable", version: "1.0.0" },
    capabilities: {},
    onAppCreated: (createdApp) => {
      createdApp.ontoolresult = (result) => {
        const parsed = parseResult(result);
        if (parsed) setPage(parsed);
      };
    },
  });

  async function loadNextPage() {
    if (!app || !page?.nextCursor || loading) return;
    setLoading(true);
    try {
      const res = await app.callServerTool({
        name: "list_orders",
        arguments: { cursor: page.nextCursor, limit: 10 },
      });
      const next = parseResult(res);
      if (next) setPage(next);
    } finally {
      setLoading(false);
    }
  }

  if (error) {
    return <div style={{ padding: 16, color: "#ef4444" }}>Error: {error.message}</div>;
  }

  if (!page) {
    return <div style={{ padding: 16, fontFamily: "system-ui, sans-serif", color: "#64748b" }}>Loading orders...</div>;
  }

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: 16, color: "#0f172a", background: "#ffffff", borderRadius: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>Customer Orders</h2>
        <span style={{ fontSize: 12, color: "#64748b" }}>{page.orders.length} shown</span>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ borderBottom: "2px solid #e2e8f0", textAlign: "left", color: "#475569" }}>
              <th style={{ padding: "8px 10px" }}>Order ID</th>
              <th style={{ padding: "8px 10px" }}>Date</th>
              <th style={{ padding: "8px 10px" }}>Customer</th>
              <th style={{ padding: "8px 10px", textAlign: "right" }}>Items</th>
              <th style={{ padding: "8px 10px", textAlign: "right" }}>Total</th>
            </tr>
          </thead>
          <tbody>
            {page.orders.map((o) => (
              <tr key={o.order_id} style={{ borderBottom: "1px solid #f1f5f9" }}>
                <td style={{ padding: "8px 10px", fontWeight: 600 }}>{o.order_id}</td>
                <td style={{ padding: "8px 10px", color: "#475569" }}>{o.order_date}</td>
                <td style={{ padding: "8px 10px" }}>{o.customer_name}</td>
                <td style={{ padding: "8px 10px", textAlign: "right" }}>{o.item_count}</td>
                <td style={{ padding: "8px 10px", textAlign: "right", fontWeight: 600 }}>{o.order_total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {page.nextCursor && (
        <div style={{ marginTop: 12, display: "flex", justifyContent: "flex-end" }}>
          <button
            type="button"
            onClick={loadNextPage}
            disabled={loading}
            style={{
              padding: "8px 14px",
              borderRadius: 8,
              border: 0,
              background: "#2563eb",
              color: "#fff",
              fontWeight: 600,
              cursor: loading ? "wait" : "pointer",
            }}
          >
            {loading ? "Loading..." : "Next Page"}
          </button>
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<OrdersTableApp />);
