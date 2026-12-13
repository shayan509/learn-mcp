# Client Handover: Stockroom Inventory (`learn-mcp-step-21`)

## 1. Discovery Notes
- **Client:** Stockroom Distribution (multi-tenant SMB distributors & retailers).
- **Problem:** Staff manage inventory, low-stock alerts, and supplier purchase orders in spreadsheets and email; they want to ask Claude or ChatGPT in plain language and get live inventory tables, KPI dashboards, and approved purchase orders.

## 2. Proposal & Architecture
- **Core:** Remote Streamable HTTP MCP server on Cloudflare Workers, OAuth 2.1 + Better Auth + D1 (`member` roles), 3NF Neon Postgres schema (`suppliers`, `inv_products`, `purchase_orders`, `po_items`) with Forced RLS (`app.tenant_id`), intent-driven widgets (`StockTable`, `SalesDashboard`), HMAC-sealed confirmations (`cancel_purchase_order`, `approve_purchase_order`), structured spans, and staging/production CI/CD.
- **Justified Extras:**
  1. **Durable Objects (`PoDraftDO`):** Staff build purchase orders across multiple messages; strong single-writer consistency prevents lost lines.
  2. **Semantic Search (`pgvector`):** Staff ask natural-language questions about supplier terms & lead times with verifiable citations or abstention.
  3. **Workers KV (`SETTINGS`):** Fast per-company reorder threshold defaults.

## 3. Pricing & Unit Economics
- **Price:** **\$49 / month per company** (includes up to 2,000 MCP tool calls/month).
- **Estimated Cost per Company:** ~\$0.50–\$2.00/mo (Cloudflare Workers Free/\$5 base + Neon Launch \$19/mo shared across tenants + Workers AI embeddings). Healthy >90% gross margin.

## 4. Acceptance Tests
- [x] Two-company cross-tenant isolation (`inv_products`, `purchase_orders`, `PoDraftDO`) verified in `test/capstone.test.ts`.
- [x] Non-admin PO approval refused; sealed confirmation required for `cancel_purchase_order`.
- [x] Works in **Claude** and **ChatGPT** over `/mcp`.
