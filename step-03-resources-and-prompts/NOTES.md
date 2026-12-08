# Step 03: Resources and Prompts Notes

**Live MCP URL:** `https://learn-mcp-step-03.shayan-mcp.workers.dev/mcp`

## Step 03 plan

### What I'm building
The Step 02 Stockroom account-notes server (`learn-mcp-step-03`) extended with MCP **resources** (`note://{id}` template, `resources/list`, `resources/read`, and `notifications/resources/list_changed` via `mcpHandler.notify.resourcesChanged()`) and one **prompt** (`summarize_notes` with an optional `category` argument).

### How I'll know it's done
- `npm.cmd run typecheck` (`wrangler types && tsc`) passes with zero errors
- `npm.cmd test` passes all tests (`tools/list`, `resources/list`, `resources/templates/list`, `resources/read` found & missing, `prompts/list`, `prompts/get`, and `notifications/resources/list_changed`)
- Deployed to Cloudflare Workers (`learn-mcp-step-03.shayan-mcp.workers.dev/mcp`) with its own `NOTES` KV namespace
- Tested in Claude, ChatGPT, and MCP Inspector (`claude.png` and `chatgpt.png` committed, recording any client limits for resources/prompts)
- Grade target: 9.5 out of 10, with zero failed checks

### What the AI may do
- Without asking: read files, edit files in `step-03-resources-and-prompts/`, run `typecheck` and `test`
- Ask me first: install packages, create cloud resources (`wrangler kv namespace create`), deploy (`wrangler deploy`)
- Never: commit or push, touch `README.md`, touch earlier step folders, or store secrets in git
- Stop and tell me if: a check fails twice in a row

### The plan
1. Copy Step 02 source/config into `step-03-resources-and-prompts/` and rename Worker/package/server to `learn-mcp-step-03` with its own `NOTES` KV binding.
2. Add `ResourceTemplate("note://{id}", { list })` + `resources/read` handler (returning `ResourceNotFoundError` when missing and framing note bodies as untrusted data) + `mcpHandler.notify.resourcesChanged()` on `create_note` and `delete_note`.
3. Add `summarize_notes` prompt with an optional `category` argument.
4. Add Vitest tests covering tools, resources, prompts, and list-changed notifications.

## Tool, Resource, or Prompt? (Server Review)

| Feature | Primitive | Who controls it | Why this primitive |
| --- | --- | --- | --- |
| `list_notes`, `get_note`, `create_note`, `delete_note` | **Tools** | Model | Reads/mutations driven by model decisions during chat; `create_note`/`delete_note` have side effects, and keeping `list_notes`/`get_note` ensures every client works even if a host hides resources. |
| `note://{id}` (`notes` resource template) | **Resource** | Host app / User | Read-only data at a stable URI so a rep can deliberately attach an account's note into conversation context. |
| `summarize_notes` | **Prompt** | User | Canned message template picked by a manager to start a weekly summary across categories. |

### Why MCP prompts are rarely used today vs. Skills over MCP (Step 10)
- **Prompts** are user-picked slash/menu templates: the user must know the prompt exists, pick it manually, and pass string arguments, and client UI support varies.
- **Skills over MCP (Step 10)** are packaged procedural playbooks exposed as `skill://` resources that the **model** discovers and loads automatically when a task matches (progressive disclosure), making workflows work consistently across clients without requiring the user to remember slash commands.

### Why `notifications/resources/list_changed` only reaches one Worker handler
- `mcpHandler.notify.resourcesChanged()` publishes to the default `InMemoryServerEventBus` inside that single `createMcpHandler` instance. Furthermore, Cloudflare Workers (`workerd`) isolates `ReadableStream` I/O per HTTP request (`Cannot perform I/O on behalf of a different request`), so pushing from a second HTTP request into an earlier request's SSE stream is blocked by the Workers runtime unless routed through a Durable Object/Queue hub (covered in Steps 11–15). In this step, the server declares `resources.listChanged: true`, honors `subscriptions/listen`, and triggers `mcpHandler.notify.resourcesChanged()`, while clients can always re-list `note://{id}` resources on demand.

### How to run, test, and deploy
- Install dependencies: `npm.cmd install`
- Create KV namespace (once): `npx.cmd wrangler kv namespace create NOTES` (put the returned `id` in `wrangler.jsonc`)
- Type-check: `npm.cmd run typecheck`
- Run tests: `npm.cmd test`
- Run locally: `npm.cmd run dev`
- Deploy: `npm.cmd run deploy`

### Watch `notifications/resources/list_changed` locally with two terminals
Terminal 1 (open `subscriptions/listen` stream while `npm.cmd run dev` is running):
```powershell
curl.exe -N -X POST http://127.0.0.1:8787/mcp -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" -H "MCP-Protocol-Version: 2026-07-28" -H "Mcp-Method: subscriptions/listen" -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"subscriptions/listen\",\"params\":{\"notifications\":{\"resourcesListChanged\":true},\"_meta\":{\"io.modelcontextprotocol/protocolVersion\":\"2026-07-28\",\"io.modelcontextprotocol/clientCapabilities\":{}}}}"
```
Terminal 2 (create a note while Terminal 1 stays open):
```powershell
Invoke-RestMethod -Uri "http://127.0.0.1:8787/mcp" -Method Post -Headers @{ "Content-Type"="application/json"; "Accept"="application/json, text/event-stream" } -Body '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"create_note","arguments":{"accountName":"Karachi Foods","title":"Weekly price list","category":"pricing","body":"Send updated price list on Friday."}}}'
```

### Problems and fixes
- Creating the KV namespace with title `NOTES` failed because Step 02 already used that title; created `learn-mcp-step-03-notes` (`1ad897eedf384678b12a7ec9a8e8c633`) instead.
- `subscriptions/listen` initially returned `-32601`/`400` in tests until the exact 2026-07-28 `_meta` keys (`io.modelcontextprotocol/protocolVersion`, `io.modelcontextprotocol/clientCapabilities`), `notifications: { resourcesListChanged: true }`, and `MCP-Protocol-Version` / `Mcp-Method` headers were sent.
- In ChatGPT, asking for "saved notes" without `@learn-mcp-step-03` caused ChatGPT to check its own built-in memory; mentioning `@learn-mcp-step-03` routed to the Worker.

### Done by hand or skipped
- Built using Antigravity under the Zero-Cost AI Workflow instead of Claude Code; human-in-the-loop rule kept (no AI commits or pushes).
- Created `learn-mcp-step-03-notes`, deployed with `wrangler deploy`, and tested in `claude.ai` (`claude.png`, showing the `summarize_notes` prompt input dialog) and ChatGPT (`chatgpt.png`, which exposes tools via `@learn-mcp-step-03` rather than a separate resources/prompts menu).

## Practice questions
Practice: 1 D, 2 A, 3 D, 4 A, 5 D, 6 C, 7 B, 8 B, 9 D, 10 B

## Reflection
- **Learned:** Tools are chosen by the model, resources (`note://{id}`) are read-only data attached by the app or user, and prompts (`summarize_notes`) are user-picked templates, so keeping tools alongside resources/prompts ensures every client works.
- **Hard:** In ChatGPT, asking for "saved notes" hit ChatGPT's built-in memory until I tagged `@learn-mcp-step-03`, and `subscriptions/listen` needed exact 2026-07-28 headers and `_meta` keys.
- **Next on my own:** Read the Step 04 links on Better Auth, D1, and OAuth 2.1 for MCP in `step-04-auth/README.md` before starting Milestone 1's auth step.
