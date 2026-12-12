import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { useApp } from "@modelcontextprotocol/ext-apps/react";

interface PlanData {
  planId?: string;
  status?: string;
  used?: number;
  limit?: number;
  month?: string;
  upgradeUrl?: string | null;
}

function parsePlan(result: unknown): PlanData | null {
  try {
    const r = result as { content?: Array<{ type: string; text?: string }> };
    const text = r?.content?.find((c) => c.type === "text")?.text;
    if (!text) return null;
    return JSON.parse(text) as PlanData;
  } catch {
    return null;
  }
}

function PlanStatusApp() {
  const [data, setData] = useState<PlanData | null>(null);
  const { error } = useApp({
    appInfo: { name: "PlanStatus", version: "1.0.0" },
    capabilities: {},
    onAppCreated: (createdApp) => {
      createdApp.ontoolresult = (result) => {
        const parsed = parsePlan(result);
        if (parsed) setData(parsed);
      };
    },
  });

  if (error) {
    return <div style={{ padding: 16, color: "#ef4444" }}>Error: {error.message}</div>;
  }

  const used = data?.used ?? 0;
  const limit = data?.limit ?? 50;
  const pct = Math.min(100, Math.round((used / Math.max(1, limit)) * 100));

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: 16, maxWidth: 460, background: "#ffffff", color: "#111827", borderRadius: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <strong style={{ fontSize: 15 }}>Company Plan: {(data?.planId ?? "free").toUpperCase()}</strong>
        <span style={{ fontSize: 12, padding: "2px 8px", borderRadius: 999, background: "#dcfce7", color: "#166534" }}>
          {data?.status ?? "active"}
        </span>
      </div>
      <div style={{ fontSize: 13, color: "#4b5563", marginBottom: 6 }}>
        Monthly Usage ({data?.month ?? "current"}): <strong>{used}</strong> / {limit} calls
      </div>
      <div style={{ background: "#e5e7eb", height: 10, borderRadius: 999, overflow: "hidden", marginBottom: 12 }}>
        <div style={{ width: `${pct}%`, background: pct >= 90 ? "#dc2626" : "#2563eb", height: "100%" }} />
      </div>
      {data?.upgradeUrl && (
        <a
          href={data.upgradeUrl}
          target="_blank"
          rel="noopener noreferrer"
          style={{ display: "inline-block", padding: "8px 14px", background: "#2563eb", color: "#ffffff", borderRadius: 8, textDecoration: "none", fontSize: 13, fontWeight: 600 }}
        >
          Upgrade Plan (Stripe Checkout)
        </a>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<PlanStatusApp />);
