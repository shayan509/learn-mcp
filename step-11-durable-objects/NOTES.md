# Step 11: Per-User State with Durable Objects

- **Live URL:** `https://learn-mcp-step-11.shayan-mcp.workers.dev/mcp` (Version ID: `4e135a6a-3b7c-4189-b67e-5d7349b55736`)
- **What changed from Step 10:**
  - Added `UserState` Durable Object (`src/user-state.ts`), named strictly from verified `org:<orgId>:user:<userId>` (`tenantObjectName`).
  - Added multi-call draft order tools (`add_to_draft`, `view_draft`, `clear_draft`, `submit_draft`).
  - Enforced exact 20/min per-user write rate limit inside `UserState`, plus a 24-hour cleanup `alarm()`.
- **Verification:**
  - `npm.cmd run typecheck`: passed (`wrangler types && tsc`).
  - `npm.cmd test`: 4/4 passed (`test/durable-object.test.ts` — org/user DO isolation, multi-call draft → Neon submit, and 21 simultaneous calls triggering the 20/min rate limit).
- **Client screenshots:**
  - `claude.png`: Claude built a draft order across messages (`add_to_draft` → `view_draft` → `submit_draft`), created `ORD-914B338E`, and cleared the draft.
  - `chatgpt.png`: ChatGPT executed 21 sequential `add_to_draft` calls (taking `1m 8s`, so the 60s window refilled; simultaneous 21-call rate limit is proven in `test/durable-object.test.ts`).
