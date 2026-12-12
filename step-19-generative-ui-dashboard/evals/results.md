# Eval Results (`step-17-testing-and-observability`)

- **Dataset:** 30 realistic Stockroom prompts (`evals/prompts.json`) covering orders, summaries, widgets, settings, notes, policies, drafts, bulk imports, workflows, tasks, events, and destructive confirmations.
- **Mode:** Zero-cost manual pass in Claude & ChatGPT (no `ANTHROPIC_API_KEY` credits required per `docs/quratulain-zero-cost-ai-workflow.md`), plus `npm run evals` offline schema validation.

| Client | Pass | Notes |
|---|---|---|
| `npm run evals` (offline) | 30/30 | All 30 prompts validated |
| Claude | Pending manual pass | |
| ChatGPT | Pending manual pass | |
