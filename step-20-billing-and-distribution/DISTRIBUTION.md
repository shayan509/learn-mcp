# Distribution & Directory Submission (`learn-mcp-step-20`)

## 1. Directory Checklist (Claude Connectors & OpenAI Plugin Directory)
- [x] **Remote HTTPS MCP endpoint:** `https://learn-mcp-step-20.shayan-mcp.workers.dev/mcp`
- [x] **OAuth 2.1 + PKCE + CIMD:** `/.well-known/oauth-authorization-server`
- [x] **Tool annotations:** `readOnlyHint`, `destructiveHint` accurately set on every tool
- [x] **No checkout inside chat/widgets:** Stripe Checkout opens externally via URL-mode / link
- [x] **ChatGPT Directory Compliance (Section 5.1):** `HIDE_UPGRADE_LINK=1` env flag suppresses `upgradeUrl` in `get_my_plan` when listed in ChatGPT's directory while keeping server-side quota enforcement active
- [x] **Privacy Policy & Terms:** Drafted below
- [x] **Reviewer Test Account:** Dedicated test org & non-production Stripe test-mode keys

## 2. Privacy Policy & Terms (Draft)
- **Data Collected:** Authenticated user ID, email, organization membership, and business order/report records stored in Neon Postgres with Forced Row-Level Security (`org_id`).
- **Data Retention & Deletion:** Customers may request full organization data export or deletion at any time. No payment card numbers ever touch the MCP server (handled exclusively by Stripe).
- **Security:** OAuth 2.1 bearer tokens, HMAC-sealed destructive confirmations, and zero PII in structured logs.

## 3. Reviewer Test Account
- **Endpoint:** `https://learn-mcp-step-20.shayan-mcp.workers.dev/mcp`
- **Auth:** Sign up or log in at `/login` with any test email; organization is provisioned automatically with seeded sample data.
