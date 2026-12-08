# Step 04: Auth and Multi-Tenant Isolation

- **Live URL:** `https://learn-mcp-step-04.shayan-mcp.workers.dev/mcp` (Version ID: `c9d36757-d196-4203-ab48-e5a97d7224e9`)
- **Milestone 1 Project Defence Video:** (pending recording)
- **What changed from Step 03:**
  - Added Better Auth (`better-auth`, `@better-auth/mcp`, `@better-auth/cimd`, `jwt()`, `organization()`) backed by Cloudflare D1 (`learn-mcp-step-04-auth`).
  - Added OAuth 2.1 discovery endpoints and responsive `/login`, `/consent`, and `/dashboard` UI with security headers and double-submit protection.
  - Protected `/mcp` with Bearer token verification (`requireMcpAuth`) and live D1 membership/role resolution.
  - Scoped all KV notes to `org:<orgId>:user:<userId>:note:<noteId>` and added admin-only `list_company_members`.
- **Verification:**
  - `npm.cmd run typecheck`: passed (`wrangler types && tsc`)
  - `npm.cmd test`: 8/8 passed (`test/index.test.ts`)
  - Live smoke check: `/.well-known/oauth-authorization-server` returned `200`; unauthenticated `POST /mcp` returned `401`.
- **Client screenshots:**
  - `claude.png`: Account A created note `bf1c8134` for Karachi Foods and ran `list_company_members` (`owner`).
  - `chatgpt.png`: Account B ran `list_notes` and saw 0 notes (isolated from Account A).
