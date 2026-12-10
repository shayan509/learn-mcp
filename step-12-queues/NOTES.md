# Step 12: Background Work with Queues

- **Live URL:** `https://learn-mcp-step-12.shayan-mcp.workers.dev/mcp` (Version ID: `4b4fba41-eac2-4480-86ec-84bf352ddf28`)
- **What changed from Step 11:**
  - Added Cloudflare Queues (`learn-mcp-step-12-order-imports` + DLQ `learn-mcp-step-12-order-imports-dlq`).
  - Added `008_bulk_imports.sql` (`imports` + `import_errors` with forced RLS).
  - Added `bulk_import_orders`, `get_import_status`, and idempotent `queue()` + DLQ consumers with live D1 membership re-check.
  - **File Uploads note:** In this step CSV travels in tool arguments (capped at 50,000 chars / 500 rows); once MCP File Uploads (`experimental-ext-file-uploads`) is supported, `bulk_import_orders` can issue a pre-signed R2 upload URL under `org:<orgId>:` so bytes bypass the model's context.
- **Verification:**
  - `npm.cmd run typecheck`: passed (`wrangler types && tsc`).
  - `npm.cmd test`: 1/1 passed (`test/queues.test.ts` — valid/invalid CSV row processing, at-least-once idempotency, and mid-import user removal).
- **Client screenshots:**
  - `claude.png`: Claude ran `bulk_import_orders` and `get_import_status` (`done_rows: 1` for `cust-kf,prod-rice`, `failed_rows: 2` for `prod-wheat` and `bad-cust`).
  - `chatgpt.png`: ChatGPT ran `bulk_import_orders` and `get_import_status` showing async queue import status and row-level results.
