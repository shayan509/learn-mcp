# Observability Guide (`learn-mcp-step-17`)

## 1. Structured Logs & Custom Spans
- Every instrumented tool call and background job emits a structured JSON log line via `withSpan` (`src/observability.ts`) containing:
  - `ts`, `traceId`, `span`, `orgId`, `userId`, `durationMs`, `status`, `errorType`
  - **Never** logs OAuth tokens, `BETTER_AUTH_SECRET`, `DATABASE_URL`, or customer PII.
- Workers Logs & Traces are enabled in `wrangler.jsonc` (`"observability": { "enabled": true, "head_sampling_rate": 1 }`).

## 2. Where to Look When Something Breaks
- **Live logs:**
  ```powershell
  npx cf observability tail --worker learn-mcp-step-17
  ```
- **Query telemetry / traces:**
  ```powershell
  npx cf o11y telemetry query --worker learn-mcp-step-17
  ```
- **Queue backlog / DLQ:**
  ```powershell
  npx cf queues metrics get <queue-id>
  ```
- **Workflow runs:**
  ```powershell
  npx cf workflows instances list --workflow-name learn-mcp-step-17-sales-report
  ```
- **Slow Neon queries:** Check `durationMs` on `db.*` spans; if >1s, verify Hyperdrive (`HYPERDRIVE_SHARED`) pooling or Neon branch wake-up.
