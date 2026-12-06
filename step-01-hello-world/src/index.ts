import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

/**
 * Build a fresh McpServer instance for each incoming request so no protocol or
 * request state is ever shared across concurrent callers.
 */
function createServer(): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-01",
    version: "0.1.0",
  });

  server.registerTool(
    "greet",
    {
      title: "Greet User",
      description:
        "Return a friendly greeting for the given name. Use when the user asks to greet someone or test the MCP connection.",
      inputSchema: z.object({
        name: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .describe("Name of the person to greet."),
      }),
      outputSchema: z.object({
        greeting: z.string(),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ name }) => {
      const greeting = `Hello, ${name}! Welcome to learn-mcp Step 01.`;
      return {
        content: [{ type: "text", text: greeting }],
        structuredContent: { greeting },
      };
    },
  );

  server.registerTool(
    "get_time",
    {
      title: "Get Current Time",
      description:
        "Return the current date and time, optionally formatted for a specific IANA timezone such as 'UTC', 'America/New_York', or 'Asia/Karachi'.",
      inputSchema: z.object({
        timezone: z
          .string()
          .trim()
          .min(1)
          .max(64)
          .optional()
          .describe(
            "Optional IANA timezone identifier (for example 'UTC' or 'Asia/Karachi'). Defaults to 'UTC'.",
          ),
      }),
      outputSchema: z.object({
        timezone: z.string(),
        iso: z.string(),
        formatted: z.string(),
      }),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async ({ timezone }) => {
      const resolvedTimezone = timezone ?? "UTC";
      const now = new Date();

      try {
        const formatted = new Intl.DateTimeFormat("en-US", {
          timeZone: resolvedTimezone,
          dateStyle: "full",
          timeStyle: "long",
        }).format(now);

        const result = {
          timezone: resolvedTimezone,
          iso: now.toISOString(),
          formatted,
        };

        return {
          content: [
            {
              type: "text",
              text: `Current time in ${resolvedTimezone}: ${formatted}`,
            },
          ],
          structuredContent: result,
        };
      } catch (error) {
        if (error instanceof RangeError) {
          return {
            isError: true,
            content: [
              {
                type: "text",
                text: `Invalid IANA timezone '${resolvedTimezone}'. Pass a valid identifier such as 'UTC', 'America/New_York', or 'Asia/Karachi'.`,
              },
            ],
          };
        }
        throw error;
      }
    },
  );

  return server;
}

// Create the stateless handler once at module scope; createServer runs per request.
const mcpHandler = createMcpHandler(createServer);

export default {
  fetch(
    request: Request,
    env: Env,
    ctx: ExecutionContext,
  ): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/") {
      return Promise.resolve(
        Response.json({
          name: "learn-mcp-step-01",
          status: "ok",
          mcpEndpoint: "/mcp",
        }),
      );
    }

    return mcpHandler(request, env, ctx);
  },
};
