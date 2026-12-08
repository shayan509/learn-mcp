# Step 02: Designing Good Tools Notes

**Live MCP URL:** `https://learn-mcp-step-02.shayan-mcp.workers.dev/mcp`

## Step 02 plan

### What I'm building
A Stockroom customer account notes MCP server (`learn-mcp-step-02`) backed by Cloudflare Workers KV (`NOTES`) with four well-designed tools (`list_notes`, `get_note`, `create_note`, `delete_note`), plus a separate bad-vs-good tool comparison (`src/bad-tool-example.ts` and `TOOL_DESIGN_COMPARISON.md`).

### How I'll know it's done
- `npm.cmd run typecheck` (`wrangler types && tsc`) passes with zero errors
- `npm.cmd test` passes all Workers KV tests (`create_note`, `list_notes` pagination, `get_note` found/missing + untrusted-data framing, `delete_note`, concurrent calls)
- Local `wrangler dev` + MCP Inspector confirms all 4 tools work with structured output, annotations, and recoverable errors
- Deployed to Cloudflare Workers (`learn-mcp-step-02.shayan-mcp.workers.dev/mcp`) and verified in Claude (`claude.png`) and ChatGPT (`chatgpt.png`) using 5 realistic user prompts without naming tools
- Grade target: 9.5 out of 10, with zero failed checks

### What the AI may do
- Without asking: read files, edit files in `step-02-tool-design/`, run `typecheck` and `test`
- Ask me first: install packages, create cloud resources (`wrangler kv namespace create`), deploy (`wrangler deploy`)
- Never: commit or push, touch `README.md`, touch `step-01-hello-world/` or other step folders, or store secrets in git
- Stop and tell me if: a check fails twice in a row

### The plan
1. Copy Step 01 project files into `step-02-tool-design/` and rename Worker/package/server to `learn-mcp-step-02`.
2. Add a `NOTES` Workers KV binding in `wrangler.jsonc` (and create the remote KV namespace with Wrangler).
3. Implement `list_notes`, `get_note`, `create_note`, and `delete_note` in `src/index.ts` with tight Zod 4 schemas, annotations, `structuredContent`, pagination, and recoverable `isError` responses.
4. Add `src/bad-tool-example.ts` + `TOOL_DESIGN_COMPARISON.md` and full Vitest tests in `test/index.test.ts`.
5. Test locally, deploy, verify tool selection in Claude and ChatGPT (`claude.png`, `chatgpt.png`), and finish reflection.

### How to run, test, and deploy
- Install dependencies: `npm.cmd install`
- Create KV namespace (once): `npx.cmd wrangler kv namespace create NOTES` (put the returned `id` in `wrangler.jsonc`)
- Type-check: `npm.cmd run typecheck`
- Run tests: `npm.cmd test`
- Run locally: `npm.cmd run dev`
- Deploy: `npm.cmd run deploy`

### Problems and fixes
- When `wrangler kv namespace create NOTES` asked for a binding name, `y` was entered, adding a duplicate `y` binding alongside the placeholder `NOTES` binding in `wrangler.jsonc`. Removed the extra `y` binding and assigned namespace ID `71901441850243a3b16f7d36c66e3e21` directly to `NOTES`.
- `npm install` missed a file inside `node_modules/cloudflare`; deleting `node_modules/cloudflare` and re-running `npm.cmd install` fixed `wrangler types` and `vitest run`.

### Done by hand or skipped
- Built using Antigravity under the Zero-Cost AI Workflow instead of Claude Code; human-in-the-loop rule kept (no AI commits or pushes).
- Created the Cloudflare KV namespace (`NOTES`), deployed with `wrangler deploy`, and tested all 5 natural-language prompts live in `claude.ai` (`claude.png`) and ChatGPT (`chatgpt.png`).

## Practice questions
Practice: 1 B, 2 C, 3 C, 4 A, 5 A, 6 B, 7 B, 8 A, 9 C, 10 D

## Reflection
- **Learned:** Splitting operations into dedicated tools with clear descriptions, readOnlyHint and destructiveHint annotations, structured outputs, and Workers KV makes tool selection reliable and stateless across Worker copies.
- **Hard:** When creating the KV namespace I typed y at the binding name prompt, which added an extra y binding in wrangler.jsonc next to the placeholder NOTES binding, and npm install missed a file under node_modules/cloudflare. Cleaning up wrangler.jsonc and reinstalling cloudflare fixed both.
- **Next on my own:** Read the Step 03 links on MCP resources and prompts in step-03-resources-and-prompts/README.md before starting Step 03.
