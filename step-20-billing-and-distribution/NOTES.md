# Step 20: Billing and Distribution

- **Live URL:** `https://learn-mcp-step-20.shayan-mcp.workers.dev/mcp` (Version ID: `a7f3641b-a786-4134-89db-24876fc340b3`)
- **What changed from Step 19:**
  - Added `013_billing_plans.sql` (`billing_plans` with Forced RLS on `org_id`, `stripe_checkout_sessions`, `stripe_events`).
  - Added `CompanyBilling` Durable Object (`src/billing-do.ts`, named `org:<orgId>`) for atomic monthly usage metering.
  - Added `src/billing.ts` (`verifyStripeSignature` on raw bytes, `processStripeWebhookEvent` with session-based org lookup, event deduplication, and out-of-order protection) + `/webhooks/stripe` route.
  - Added `get_my_plan` + `PlanStatus` widget (`widgets/plan-status.tsx`, `ui://stockroom/plan-status.html`), `upgrade_plan` (owner/admin only), and `DISTRIBUTION.md`.
- **Verification:**
  - `npm.cmd run build:widgets`: passed (6 widgets including `plan-status`).
  - `npm.cmd run typecheck`: passed (`wrangler types && tsc`).
  - `vitest.cmd run test/billing.test.ts`: 2/2 passed (20 concurrent calls capped at 10, non-admin upgrade refused, session org isolation, duplicate & stale webhook ignored, bad signature rejected).
- **Client screenshots:**
  - `claude.png`: Claude ran `get_my_plan` (`PlanStatus` widget showing `FREE` plan, `0 / 50` monthly usage, and Stripe test-mode upgrade link).
  - `chatgpt.png`: ChatGPT ran `get_my_plan` and `upgrade_plan` against `learn-mcp-step-20`.
