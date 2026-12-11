# Step 17: Testing, Evals and Observability

- **Live URL:** `https://learn-mcp-step-17.shayan-mcp.workers.dev/mcp` (Version ID: `47a37eab-d311-49c6-bb28-738c89b0b60a`)
- **What changed from Step 16:**
  - Added `src/observability.ts` (`withSpan` structured JSON logging without secrets/PII) and enabled Workers Logs & Traces in `wrangler.jsonc`.
  - Added `OBSERVABILITY.md` documenting `npx cf observability tail --worker learn-mcp-step-17` and `npx cf o11y telemetry query`.
  - Added `ARCHITECTURE.md` and `scripts/check-architecture.sh` enforcing module, tenant, schema, and widget boundaries.
  - Added `evals/prompts.json` (30 prompts), `scripts/run-evals.mjs` (`npm run evals`), `evals/results.md`, `test/integration.test.ts`, and `.github/workflows/step-17-ci.yml`.
- **Verification:**
  - `npm.cmd run build:widgets`: passed (4 widgets).
  - `npm.cmd run typecheck`: passed (`wrangler types && tsc`).
  - `vitest.cmd run test/integration.test.ts`: 1/1 passed (cross-tenant MCP isolation + structured span emission).
  - `npm.cmd run evals`: 30/30 prompts validated offline (zero-cost mode; no `ANTHROPIC_API_KEY`).
- **Client screenshots:**
  - `claude.png`: Claude ran `list_orders` and `get_sales_summary` (rendering the widgets) against `learn-mcp-step-17`.
  - `chatgpt.png`: ChatGPT ran `list_orders` and `get_sales_summary` against `learn-mcp-step-17`.
