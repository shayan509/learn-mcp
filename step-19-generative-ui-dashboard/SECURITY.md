# Security Threat Model & Verification (`step-16-security-hardening`)

## 1. Assets, Attackers & Entry Points
- **Assets:** Neon Postgres tenant data (`orders`, `customers`, `products`, `policies`, `imports`, `reports`, `event_outbox`, `event_subscriptions`), D1 Better Auth tables (`user`, `session`, `organization`, `member`), `UserState` Durable Object drafts, `BETTER_AUTH_SECRET`, `DATABASE_URL`.
- **Attackers:** Unauthenticated callers, authenticated users from another organization (cross-tenant), demoted/removed members, and untrusted text in DB records / CSV imports / events (prompt injection).
- **Entry Points:** `/mcp` JSON-RPC endpoint, OAuth `/login` & `/consent`, Cloudflare Queue consumers, `GenerateSalesReportWorkflow`.

## 2. Ranked Risks, Controls & Proof
| # | Risk | Control | Test Proof |
|---|---|---|---|
| 1 | **Cross-tenant data / task / event access** | OAuth-derived `TenantContext` (`resolveTenantContext`), Forced RLS (`app.tenant_id`), `org:<orgId>:user:<userId>` DO naming, ownership checks | `test/security.test.ts` (cross-company confirmation & data refusal) |
| 2 | **Wrong-audience or expired token replay** | `requireMcpAuth` (`resource: ${origin}/mcp`) + `validateTokenClaims` (`iss`, `aud`, `exp`) + zero token passthrough | `test/security.test.ts` (`validateTokenClaims` rejects wrong `aud` & expired `exp`) |
| 3 | **Unconfirmed destructive actions / replay** | Two-step confirmation (`cancel_order`, `delete_note`) using HMAC-SHA256 sealed `confirmationToken` bound to `{ orgId, userId, tool, argsDigest, exp }` | `test/security.test.ts` (rejects tampered, expired, or cross-company token) |
| 4 | **Prompt injection via DB / CSV / events** | `wrapUntrustedData` framing + server-side confirmation gates + widget HTML escaping | `test/security.test.ts` (injected instruction in customer/note text causes 0 unapproved writes) |
| 5 | **Stale authority in background work** | Live D1 `member` + `role` re-check in `processImportBatch`, `publishReportWithAuthorityCheck`, `confirmLargeReportScope` | `test/queues.test.ts`, `test/workflows.test.ts`, `test/tasks.test.ts` |
| 6 | **Oversized input & Webhook SSRF** | Strict Zod bounds (`limit <= 100`, `quantity <= 10000`) + `validateWebhookUrl` (`https:` only, no private/local IPs, `redirect: "manual"`) | `test/security.test.ts`, `test/events.test.ts` |
| 7 | **Secret leakage & rotation** | Structured `auditLog` omits tokens/secrets/PII; secrets stored in `.dev.vars` / `cf workers secrets` | `test/security.test.ts` (audit log contains no secret/token) |

## 3. Secret Rotation
- `BETTER_AUTH_SECRET`: Rotate via `npx cf workers secrets update BETTER_AUTH_SECRET` (invalidates existing sessions/sealed confirmation tokens).
- `DATABASE_URL`: Rotate Neon `mcp_connector` password in Neon Console, then update Hyperdrive (`HYPERDRIVE_SHARED`) and `.dev.vars`.
