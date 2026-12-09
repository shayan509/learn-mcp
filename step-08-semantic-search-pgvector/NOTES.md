# Step 08: Search by Meaning with pgvector (Answers That Cite or Abstain)

- **Live URL:** `https://learn-mcp-step-08.shayan-mcp.workers.dev/mcp` (Version ID: `fd7099bb-6eff-4939-b7d5-8f6ec28926ec`)
- **Milestone 2 Project Defence Video:** (pending recording)
- **What changed from Step 07:**
  - Enabled `pgvector` (`006_pgvector_policies.sql`) and added `policy_documents`, `policy_passages` (`vector(1024)`), and `products.description` / `description_embedding` with forced RLS.
  - Added Workers AI `AI` binding (`@cf/baai/bge-m3`, 1,024 dims) + deterministic test embedder (`src/embed.ts`, `SIMILARITY_THRESHOLD = 0.2`).
  - Added `search_sales_policy` (cites document & line, or abstains below threshold), `find_products`, and admin-only `add_policy_document`.
  - Added `evals/retrieval.json` + `evals/run-eval.mjs` (`npm run eval:retrieval`) and `test/retrieval.test.ts`.
- **Verification:**
  - `npm.cmd run eval:retrieval`: `foundInTop3=10/10`, `correctAbstentions=2/2` (`threshold=0.2`).
  - `npm.cmd run typecheck`: passed (`wrangler types && tsc`).
  - `npm.cmd test`: 4/4 passed (`test/retrieval.test.ts`).
- **Client screenshots:**
  - `claude.png`: Claude indexed `sales-policy-2026` via `add_policy_document`.
  - `chatgpt.png`: ChatGPT cited `sales-policy-2026, Line 1` for the 15% discount and abstained on the off-topic cricket question.
