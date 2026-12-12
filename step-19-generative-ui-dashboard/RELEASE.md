# Release & Rollback Runbook (`learn-mcp-step-18`)

## 1. Environments
- **Staging:** `learn-mcp-step-18-staging` (`https://learn-mcp-step-18-staging.shayan-mcp.workers.dev/mcp`)
- **Production:** `learn-mcp-step-18` (`https://learn-mcp-step-18.shayan-mcp.workers.dev/mcp`)

## 2. Pre-Release Checklist
- [ ] `npm run build:widgets` succeeds
- [ ] `npm run typecheck` passes
- [ ] `npx vitest run` (smoke + isolation tests) passes
- [ ] `bash scripts/check-architecture.sh` passes
- [ ] `npm run evals` passes
- [ ] `BETTER_AUTH_SECRET` set per environment (`wrangler secret put BETTER_AUTH_SECRET --env staging` / production)

## 3. Gradual Rollout & Rollback
- **Upload a new version without 100% traffic:**
  ```powershell
  npx wrangler versions upload
  npx wrangler versions deploy
  ```
- **Instant rollback to previous version:**
  ```powershell
  npx wrangler versions list
  npx wrangler rollback --message "Rollback due to elevated error rate"
  ```

## 4. Post-Release Monitoring
- Watch live logs & telemetry for 15–60 minutes after deploy:
  ```powershell
  npx cf observability tail --worker learn-mcp-step-18
  npx cf o11y telemetry query --worker learn-mcp-step-18
  ```
- If error rate spikes or `durationMs` exceeds SLO, run `npx wrangler rollback` immediately before investigating.
