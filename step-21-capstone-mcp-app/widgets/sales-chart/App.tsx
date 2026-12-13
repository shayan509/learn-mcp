import { useApp } from "@modelcontextprotocol/ext-apps/react";
import React, { useState } from "react";
import { createRoot } from "react-dom/client";

interface SummaryRow {
  key: string;
  orders_count: number;
  units_sold: number;
  revenue: string | number;
}

interface SummaryData {
  groupBy: "month" | "product" | "customer";
  rows: SummaryRow[];
}

function parseResult(result: unknown): SummaryData | null {
  try {
    const r = result as { content?: Array<{ type: string; text?: string }> };
    const text = r?.content?.find((c) => c.type === "text")?.text;
    if (!text) return null;
    return JSON.parse(text) as SummaryData;
  } catch {
    return null;
  }
}

function SalesChartApp() {
  const [data, setData] = useState<SummaryData | null>(null);
  const [loading, setLoading] = useState(false);

  const { app, error } = useApp({
    appInfo: { name: "SalesChart", version: "1.0.0" },
    capabilities: {},
    onAppCreated: (createdApp) => {
      createdApp.ontoolresult = (result) => {
        const parsed = parseResult(result);
        if (parsed) setData(parsed);
      };
    },
  });

  async function switchGroup(groupBy: "month" | "product" | "customer") {
    if (!app || loading) return;
    setLoading(true);
    try {
      const res = await app.callServerTool({
        name: "get_sales_summary",
        arguments: { groupBy },
      });
      const next = parseResult(res);
      if (next) setData(next);
    } finally {
      setLoading(false);
    }
  }

  if (error) {
    return <div style={{ padding: 16, color: "#ef4444" }}>Error: {error.message}</div>;
  }

  if (!data) {
    return <div style={{ padding: 16, fontFamily: "system-ui, sans-serif", color: "#64748b" }}>Loading sales chart...</div>;
  }

  const maxRev = Math.max(
    1,
    ...data.rows.map((r) => Number(r.revenue) || 0),
  );

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: 16, color: "#0f172a", background: "#ffffff", borderRadius: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, flexWrap: "wrap", gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 18 }}>Sales Summary ({data.groupBy})</h2>
        <div style={{ display: "flex", gap: 6 }}>
          {(["month", "product", "customer"] as const).map((dim) => (
            <button
              key={dim}
              type="button"
              disabled={loading}
              onClick={() => switchGroup(dim)}
              style={{
                padding: "5px 10px",
                borderRadius: 6,
                border: "1px solid #cbd5e1",
                background: data.groupBy === dim ? "#2563eb" : "#f8fafc",
                color: data.groupBy === dim ? "#fff" : "#334155",
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
                textTransform: "capitalize",
              }}
            >
              {dim}
            </button>
          ))}
        </div>
      </div>
      <div style={{ display: "grid", gap: 10 }}>
        {data.rows.map((r) => {
          const rev = Number(r.revenue) || 0;
          const pct = Math.max(4, Math.round((rev / maxRev) * 100));
          return (
            <div key={r.key}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 4 }}>
                <span style={{ fontWeight: 600 }}>{r.key}</span>
                <span style={{ color: "#475569" }}>
                  {rev.toLocaleString()} ({r.orders_count} orders)
                </span>
              </div>
              <div style={{ background: "#f1f5f9", borderRadius: 6, height: 10, overflow: "hidden" }}>
                <div style={{ width: `${pct}%`, height: "100%", background: "#2563eb", borderRadius: 6 }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<SalesChartApp />);
