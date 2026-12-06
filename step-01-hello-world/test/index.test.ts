import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: number | string;
  result?: {
    tools?: Array<{ name: string }>;
    content?: Array<{ type: string; text?: string }>;
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  };
  error?: {
    code: number;
    message: string;
  };
}

async function callMcp(
  body: Record<string, unknown>,
): Promise<{ status: number; payload: JsonRpcResponse }> {
  const response = await exports.default.fetch("https://example.com/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify(body),
  });

  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("text/event-stream")) {
    const raw = await response.text();
    const dataLine = raw
      .split("\n")
      .find((line) => line.startsWith("data: "));
    if (!dataLine) {
      throw new Error(`Unexpected SSE response: ${raw}`);
    }
    return {
      status: response.status,
      payload: JSON.parse(dataLine.slice("data: ".length)) as JsonRpcResponse,
    };
  }

  return {
    status: response.status,
    payload: (await response.json()) as JsonRpcResponse,
  };
}

describe("learn-mcp-step-01", () => {
  it("lists greet and get_time tools", async () => {
    const { status, payload } = await callMcp({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: {},
    });

    expect(status).toBe(200);
    expect(payload.error).toBeUndefined();
    const toolNames = payload.result?.tools?.map((t) => t.name) ?? [];
    expect(toolNames).toContain("greet");
    expect(toolNames).toContain("get_time");
  });

  it("handles 20 concurrent greet calls without leaking state between requests", async () => {
    const names = Array.from({ length: 20 }, (_, i) => `Learner-${i + 1}`);

    const responses = await Promise.all(
      names.map((name, index) =>
        callMcp({
          jsonrpc: "2.0",
          id: index + 100,
          method: "tools/call",
          params: {
            name: "greet",
            arguments: { name },
          },
        }),
      ),
    );

    responses.forEach(({ status, payload }, index) => {
      const expectedName = names[index];
      expect(status).toBe(200);
      expect(payload.id).toBe(index + 100);
      expect(payload.error).toBeUndefined();
      expect(payload.result?.isError).not.toBe(true);
      expect(payload.result?.content?.[0]?.text).toContain(expectedName);
      expect(payload.result?.structuredContent).toEqual({
        greeting: `Hello, ${expectedName}! Welcome to learn-mcp Step 01.`,
      });
    });
  });

  it("returns current time and reports a recoverable error for invalid timezones", async () => {
    const ok = await callMcp({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "get_time",
        arguments: { timezone: "Asia/Karachi" },
      },
    });

    expect(ok.status).toBe(200);
    expect(ok.payload.result?.isError).not.toBe(true);
    expect(ok.payload.result?.structuredContent?.timezone).toBe("Asia/Karachi");

    const invalid = await callMcp({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "get_time",
        arguments: { timezone: "Invalid/Zone" },
      },
    });

    expect(invalid.status).toBe(200);
    expect(invalid.payload.result?.isError).toBe(true);
    expect(invalid.payload.result?.content?.[0]?.text).toContain(
      "Invalid IANA timezone",
    );
  });
});
