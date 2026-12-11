# Step 16: Security Hardening for MCP Servers

- **Live URL:** `https://learn-mcp-step-16.shayan-mcp.workers.dev/mcp` (Version ID: `c4af5811-f6dd-40eb-9d5b-dc84bc67df61`)
- **What changed from Step 15:**
  - Added `SECURITY.md` with the ranked threat model, controls, secret rotation, and test proof.
  - Added `src/security.ts` (`validateTokenClaims` for `iss`/`aud`/`exp`, HMAC-SHA256 `sealConfirmationToken` / `verifyConfirmationToken` bound to `{ orgId, userId, tool, argsDigest, exp }`, `wrapUntrustedData`, and secret-free `auditLog`).
  - Added `cancel_order` with two-step sealed confirmation and structured `auditLog` output.
  - Created Step 16 KV (`learn-mcp-step-16-settings`) and Queues using Cloudflare CLI (`cf`).
- **Verification:**
  - `npm.cmd run build:widgets`: passed (4 widgets).
  - `npm.cmd run typecheck`: passed (`wrangler types && tsc`).
  - `vitest.cmd run test/security.test.ts`: 3/3 passed (wrong-audience/expired token rejection, tampered/expired/cross-company confirmation refusal, and two-step `cancel_order` + prompt-injection framing + secret-free audit log).
- **Client screenshots:**
  - `claude.png`: Claude tested `cancel_order` with a fake confirmation token (refused) and listed orders (`list_orders`).
  - `chatgpt.png`: ChatGPT tested `cancel_order` with a fake confirmation token (refused) and listed orders.
