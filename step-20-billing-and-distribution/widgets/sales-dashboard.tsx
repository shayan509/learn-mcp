import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { useApp } from "@modelcontextprotocol/ext-apps/react";

type DashboardBlock =
  | { type: "kpi"; items: Array<{ label: string; value: string }> }
  | { type: "chart"; title: string; bars: Array<{ label: string; value: number }> }
  | { type: "table"; title: string; columns: string[]; rows: string[][] };

interface DashboardPayload {
  intent?: string;
  blocks?: DashboardBlock[];
}

function parseDashboard(result: unknown): DashboardPayload | null {
  try {
    const r = result as { content?: Array<{ type: string; text?: string }> };
    const text = r?.content?.find((c) => c.type === "text")?.text;
    if (!text) return null;
    return JSON.parse(text) as DashboardPayload;
  } catch {
    return null;
  }
}

function SalesDashboardApp() {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const { error } = useApp({
    appInfo: { name: "SalesDashboard", version: "1.0.0" },
    capabilities: {},
    onAppCreated: (createdApp) => {
      createdApp.ontoolresult = (result) => {
        const parsed = parseDashboard(result);
        if (parsed) setData(parsed);
      };
    },
  });

  if (error) {
    return <div style={{ padding: 16, color: "#ef4444" }}>Error: {error.message}</div>;
  }

  const blocks = data?.blocks ?? [];

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: 16, maxWidth: 680, background: "#ffffff", color: "#111827", borderRadius: 12 }}>
      <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>
        Stockroom Sales Dashboard ({data?.intent ?? "loading..."})
      </div>
      {blocks.length === 0 && (
        <div style={{ fontSize: 13, color: "#6b7280" }}>Waiting for dashboard data...</div>
      )}
      {blocks.map((block, idx) => {
        if (block.type === "kpi") {
          return (
            <div key={idx} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10, marginBottom: 14 }}>
              {block.items.map((item, i) => (
                <div key={i} style={{ padding: 10, border: "1px solid #e5e7eb", borderRadius: 8, background: "#f9fafb" }}>
                  <div style={{ fontSize: 12, color: "#6b7280" }}>{item.label}</div>
                  <div style={{ fontSize: 18, fontWeight: 700 }}>{item.value}</div>
                </div>
              ))}
            </div>
          );
        }
        if (block.type === "chart") {
          const max = Math.max(1, ...block.bars.map((b) => b.value));
          return (
            <div key={idx} style={{ marginBottom: 14, padding: 12, border: "1px solid #e5e7eb", borderRadius: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>{block.title}</div>
              {block.bars.map((b, i) => (
                <div key={i} style={{ marginBottom: 6 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}>
                    <span>{b.label}</span>
                    <span>{b.value}</span>
                  </div>
                  <div style={{ background: "#e5e7eb", height: 8, borderRadius: 999 }}>
                    <div style={{ width: `${Math.round((b.value / max) * 100)}%`, background: "#2563eb", height: "100%", borderRadius: 999 }} />
                  </div>
                </div>
              ))}
            </div>
          );
        }
        return (
          <div key={idx} style={{ marginBottom: 14, overflowX: "auto" }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>{block.title}</div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr>
                  {block.columns.map((c, i) => (
                    <th key={i} style={{ textAlign: "left", padding: "6px 8px", borderBottom: "1px solid #d1d5db" }}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((r, ri) => (
                  <tr key={ri}>
                    {r.map((cell, ci) => (
                      <td key={ci} style={{ padding: "6px 8px", borderBottom: "1px solid #f3f4f6" }}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<SalesDashboardApp />);
