# Step 18: Deploying and Testing on claude.ai, Claude Desktop and ChatGPT

- **Live Production URL:** `https://learn-mcp-step-18.shayan-mcp.workers.dev/mcp` (Version ID: `26a3c4ae-8ce3-4d03-9f5d-faa979a4febc`)
- **Live Staging URL:** `https://learn-mcp-step-18-staging.shayan-mcp.workers.dev/mcp` (Version ID: `3b37e307-6d04-48f5-9870-c5a4b7a8e6a3`)
- **What changed from Step 17:**
  - Configured isolated `staging` and `production` environments in `wrangler.jsonc` (`deploy:staging` and `deploy:production` in `package.json`).
  - Added `.github/workflows/step-18-cd.yml` (test gate → staging deploy → manual-approval production deploy).
  - Added `RELEASE.md` (gradual rollout, `wrangler rollback`, post-release monitoring) and `CROSS_CLIENT_TEST_PLAN.md`.
  - Added `test/smoke.test.ts` (`tools/list` + `list_orders` + tenant isolation).
- **Verification:**
  - `npm.cmd run build:widgets`: passed (4 widgets).
  - `npm.cmd run typecheck`: passed (`wrangler types && tsc`).
  - `vitest.cmd run test/smoke.test.ts`: 1/1 passed.
  - `npm.cmd run evals`: 30/30 validated.
  - `wrangler.cmd versions list`: verified version history for rollback readiness.
- **Client screenshots:**
  - `claude.png`: Claude ran `list_orders` and `get_sales_summary` against production `learn-mcp-step-18`.
  - `chatgpt.png`: ChatGPT ran `list_orders` and `get_sales_summary` against production `learn-mcp-step-18`.
