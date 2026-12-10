# Step 15: Events

- **Live URL:** `https://learn-mcp-step-15.shayan-mcp.workers.dev/mcp` (Version ID: `b90c9a30-f6e5-47d6-a8f7-a74f3bc29c6f`)
- **What changed from Step 14:**
  - Added `012_events_outbox.sql` (`event_outbox` + `event_subscriptions` with Forced RLS on `org_id`).
  - Added `src/events.ts`: `order.created` and `sales.threshold_reached` events written via the **transactional outbox pattern** inside `create_order`, published asynchronously via `EVENTS_QUEUE` (`learn-mcp-step-15-events`), with idempotent deduplication and SSRF-guarded `https://` webhook delivery (`validateWebhookUrl`).
  - Added `subscribe_events` and `list_recent_events` (fallback tool for clients without MCP Events support).
  - **Subscription storage trade-off:** Subscriptions are stored in Postgres (`event_subscriptions` with Forced RLS on `org_id`) rather than per-user `UserState` DOs so company-wide events (`sales.threshold_reached`) can fan out to all company subscribers in one query without enumerating every user DO.
- **Verification:**
  - `npm.cmd run build:widgets`: passed (4 widgets).
  - `npm.cmd run typecheck`: passed (`wrangler types && tsc`).
  - `vitest.cmd run test/events.test.ts`: 2/2 passed (SSRF webhook validation, `order.created` outbox emission, cross-tenant isolation, and idempotent queue deduplication).
- **Client screenshots:**
  - `claude.png`: Claude created an order (`create_order`) and listed recent events (`list_recent_events` showing `order.created`).
  - `chatgpt.png`: ChatGPT created an order and listed recent events (`order.created`).
