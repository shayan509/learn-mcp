import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

/**
 * Deliberately poorly designed tool example for Step 02 comparison only.
 * Not registered on the live server in src/index.ts.
 *
 * Problems demonstrated here:
 * 1. Vague name ("do_note_stuff") with no search keywords users actually say.
 * 2. Minimal description that does not explain inputs, return shape, or limits.
 * 3. Overloaded "action" parameter mixing read-only and destructive operations.
 * 4. Loose optional strings with no enums, regexes, or length bounds.
 * 5. Missing annotations and outputSchema, plus throwing instead of returning isError.
 */
export function registerBadNoteTool(server: McpServer): void {
  server.registerTool(
    "do_note_stuff",
    {
      description: "Handles notes.",
      inputSchema: z.object({
        action: z.string().optional(),
        id: z.string().optional(),
        data: z.string().optional(),
      }),
    },
    async ({ action, id }) => {
      if (action === "delete" && !id) {
        throw new Error("bad input");
      }
      return {
        content: [{ type: "text", text: "ok" }],
      };
    },
  );
}
