# Step 09: Generative UI with MCP Apps

- **Live URL:** `https://learn-mcp-step-09.shayan-mcp.workers.dev/mcp` (Version ID: `0c962a91-7146-4f27-bf3b-3470e79960a5`)
- **What changed from Step 08:**
  - Added React + Vite `vite-plugin-singlefile` widget build pipeline (`scripts/build-widgets.mjs` -> `src/widgets.generated.ts`) outputting self-contained `ui://` HTML bundles.
  - Built three portable MCP Apps widgets using `@modelcontextprotocol/ext-apps/react` (`useApp`): `OrdersTable` (`ui://orders-table/index.html`), `SalesChart` (`ui://sales-chart/index.html`), and `OrderForm` (`ui://order-form/index.html`).
  - Linked `list_orders`, `get_sales_summary`, and `open_order_form` to their `ui://` resources via `registerAppTool` and `registerAppResource`.
- **Verification:**
  - `npm.cmd run build:widgets`: passed (`orders-table`, `sales-chart`, `order-form`).
  - `npm.cmd run typecheck`: passed (`wrangler types && tsc`).
  - `npm.cmd test`: 4/4 passed (`test/widgets.test.ts`).
- **Client screenshots:**
  - `claude.png`: Claude rendered the `OrderForm` React widget and created `ORD-0AE0D4EB` via `app.callServerTool("create_order")`.
  - `chatgpt.png`: ChatGPT rendered the `OrdersTable` React widget (`Customer Orders`, 6 shown).
