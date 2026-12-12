import type { TenantContext } from "./tenant";

export interface SpanRecord {
  ts: string;
  traceId: string;
  span: string;
  orgId: string;
  userId: string;
  durationMs: number;
  status: "ok" | "error";
  errorType?: string;
}

/**
 * Wraps a tool, DB, queue, or workflow operation in a structured JSON span.
 * Never logs secrets, tokens, or personal data.
 */
export async function withSpan<T>(
  span: string,
  tenant: Pick<TenantContext, "orgId" | "userId">,
  fn: (traceId: string) => Promise<T>,
): Promise<T> {
  const traceId = crypto.randomUUID().slice(0, 12);
  const start = Date.now();
  try {
    const result = await fn(traceId);
    const record: SpanRecord = {
      ts: new Date().toISOString(),
      traceId,
      span,
      orgId: tenant.orgId,
      userId: tenant.userId,
      durationMs: Date.now() - start,
      status: "ok",
    };
    console.log(JSON.stringify(record));
    return result;
  } catch (err) {
    const record: SpanRecord = {
      ts: new Date().toISOString(),
      traceId,
      span,
      orgId: tenant.orgId,
      userId: tenant.userId,
      durationMs: Date.now() - start,
      status: "error",
      errorType: err instanceof Error ? err.name : "UnknownError",
    };
    console.error(JSON.stringify(record));
    throw err;
  }
}
