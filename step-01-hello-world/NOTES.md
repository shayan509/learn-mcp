# Step 01: Hello World Notes

**Live MCP URL:** `https://learn-mcp-step-01.shayan-mcp.workers.dev/mcp`

## Step 01 plan

### What I'm building
A minimal stateless remote MCP server on Cloudflare Workers (`learn-mcp-step-01`) serving `/mcp` over Streamable HTTP with `greet` and `get_time` tools so Stockroom can verify that Claude and ChatGPT can reach and call tools on a deployed server.

### How I'll know it's done
- `npm.cmd run typecheck` (`wrangler types && tsc`) passes with zero errors
- `npm.cmd test` passes all 3 Vitest tests in the Workers runtime (including 20 concurrent `greet` calls)
- Local `wrangler dev` + MCP Inspector lists and calls `greet` and `get_time`
- Deployed to Cloudflare Workers (`*.workers.dev/mcp`) and verified in Claude (`claude.png`) and ChatGPT (`chatgpt.png`)
- Grade target: 9.5 out of 10, with zero failed checks

### What the AI may do
- Without asking: read files, edit files in `step-01-hello-world/`, run `typecheck` and `test`
- Ask me first: install packages, deploy (`wrangler deploy`), change config outside `step-01-hello-world/`
- Never: commit or push, touch `README.md`, touch another step's folder, or store secrets in git
- Stop and tell me if: a check fails twice in a row

### The plan
1. Scaffold `package.json`, `tsconfig.json`, `wrangler.jsonc`, `vitest.config.ts`, and `.dev.vars.example` using `createMcpHandler` (`agents/mcp/server`), `@modelcontextprotocol/server`, Zod 4, `wrangler types`, and `@cloudflare/vitest-plugin`.
2. Implement `src/index.ts` with a module-level `createMcpHandler(createServer)` and a per-request `createServer()` factory registering `greet` and `get_time` (read-only annotations, structured content, recoverable `isError` on invalid timezones).
3. Prove stateless isolation in `test/index.test.ts` with 20 concurrent `greet` calls.
4. Inspect locally, deploy with `wrangler deploy`, connect in Claude and ChatGPT, and capture `claude.png` and `chatgpt.png`.

### How to run, test, and deploy
*(Use `npm.cmd` in PowerShell if execution policy blocks `npm.ps1`.)*
- Install dependencies: `npm.cmd install`
- Type-check: `npm.cmd run typecheck`
- Run Workers tests: `npm.cmd test`
- Run locally: `npm.cmd run dev` (MCP endpoint at `http://localhost:8787/mcp`)
- Deploy: `npx.cmd wrangler login` then `npm.cmd run deploy`

### Problems and fixes
- PowerShell blocked `npm.ps1` due to execution policy → ran `npm.cmd` directly.
- Migrating to `@cloudflare/vitest-plugin` + `wrangler types`: replaced deprecated `SELF` from `cloudflare:test` with `exports.default.fetch` from `cloudflare:workers` so `tsc` resolved cleanly without extra type packages.
- First cold-start test in `workerd` exceeded Vitest's default 5s timeout → increased `testTimeout` to `15000` in `vitest.config.ts` (without changing any test assertions).
- `wrangler@4.168.0` local `workerd` supported up to `"2026-11-30"` and rejected `"2026-12-06"` → set `compatibility_date` to `"2026-11-30"` in `wrangler.jsonc` (still >= `2026-08-04`, so Node.js compatibility remains enabled by default).

### Done by hand or skipped
- Built using Antigravity under the Zero-Cost AI Workflow instead of Claude Code; human-in-the-loop rule kept (no AI commits or pushes).
- Manual MCP Inspector check, Cloudflare deploy, and live client verification (`claude.png`, `chatgpt.png`) done by hand.

## Practice questions
Practice: 1 B, 2 D, 3 A, 4 C, 5 A, 6 C, 7 B, 8 D, 9 B, 10 C

## Reflection
- **Learned:** A stateless worker needs a fresh McpServer inside createServer() on every request instead of one at the top of the file, otherwise concurrent requests can share state.
- **Hard:** Local wrangler dev failed at first because compatibility_date 2026-12-06 was too new for the local binary, and the new shayan-mcp.workers.dev subdomain gave an SSL error for a couple minutes. Setting the date to 2026-11-30 and waiting a bit for DNS/SSL fixed both.
- **Next on my own:** Read the Step 02 links on tool descriptions and Cloudflare KV before starting Step 02.
