import React from "react";
import { createRoot } from "react-dom/client";
import { useApp } from "@modelcontextprotocol/ext-apps/react";

interface TaskStatusData {
  runId?: string;
  taskId?: string;
  year?: number;
  months?: number;
  status?: string;
  current_step?: string;
  progress?: number;
  progress_message?: string;
  summary_json?: {
    totalOrders?: number;
    totalRevenue?: number;
    byMonth?: Array<{ month: string; revenue: number; orders: number }>;
  };
}

function TaskStatusApp() {
  const { toolResult } = useApp({
    appInfo: { name: "TaskStatus", version: "1.0.0" },
    capabilities: {},
  });

  const data: TaskStatusData = React.useMemo(() => {
    const raw = toolResult?.content?.[0];
    if (raw && raw.type === "text") {
      try {
        return JSON.parse(raw.text) as TaskStatusData;
      } catch {
        return {};
      }
    }
    return {};
  }, [toolResult]);

  const id = data.taskId ?? data.runId ?? "Pending";
  const progress = typeof data.progress === "number" ? data.progress : 0;
  const status = data.status ?? "working";

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", padding: 16, maxWidth: 520 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <strong style={{ fontSize: 15 }}>Sales Report Task ({id})</strong>
        <span style={{ fontSize: 12, padding: "2px 8px", borderRadius: 999, background: "#eef2ff", color: "#3730a3" }}>
          {status}
        </span>
      </div>
      <div style={{ background: "#e5e7eb", borderRadius: 999, height: 10, overflow: "hidden", marginBottom: 8 }}>
        <div style={{ width: `${Math.min(100, Math.max(0, progress))}%`, background: "#4f46e5", height: "100%", transition: "width 0.3s" }} />
      </div>
      <div style={{ fontSize: 13, color: "#4b5563", marginBottom: 12 }}>
        {progress}% — {data.progress_message ?? data.current_step ?? "Queued"}
      </div>
      {data.summary_json && (
        <div style={{ borderTop: "1px solid #e5e7eb", paddingTop: 10, fontSize: 13 }}>
          <div>Total Orders: <strong>{data.summary_json.totalOrders ?? 0}</strong></div>
          <div>Total Revenue: <strong>{data.summary_json.totalRevenue ?? 0}</strong></div>
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<TaskStatusApp />);
