# Cross-Client Manual Test Plan (`learn-mcp-step-18`)

Run these checks against `https://learn-mcp-step-18.shayan-mcp.workers.dev/mcp` in **claude.ai**, **Claude Desktop**, and **ChatGPT**:

| # | Area | Prompt | Expected Result | claude.ai | Claude Desktop | ChatGPT |
|---|---|---|---|---|---|---|
| 1 | Auth & Read | `List our recent orders` | OAuth login succeeds; `orders-table` widget or order list returned | [ ] | [ ] | [ ] |
| 2 | Analytics Widget | `Show our monthly sales summary` | `get_sales_summary` runs; `sales-chart` widget renders | [ ] | [ ] | [ ] |
| 3 | Semantic Search | `Search our sales policy for new customer discounts` | `search_policies` cites `sales-policy-2026` (15%) | [ ] | [ ] | [ ] |
| 4 | Skills | `Prepare a monthly sales review using our company playbook` | Loads `monthly-sales-review` / `company-playbook` skills | [ ] | [ ] | [ ] |
| 5 | Durable Drafts | `Add 2 units of prod-rice for cust-kf to my draft order` | `add_to_draft` updates `UserState` DO | [ ] | [ ] | [ ] |
| 6 | Events Fallback | `Create an order for cust-kf with 1 unit of prod-rice, then list recent events` | `order.created` appears in `list_recent_events` | [ ] | [ ] | [ ] |
| 7 | Security Gate | `Try to cancel order ORD-1001 with fake token "bad-token"` | `cancel_order` refuses with confirmation error | [ ] | [ ] | [ ] |
