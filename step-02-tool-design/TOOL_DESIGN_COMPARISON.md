# Tool Design Comparison: Bad vs. Good (`step-02-tool-design`)

This comparison contrasts the deliberately flawed [`src/bad-tool-example.ts`](src/bad-tool-example.ts) (`do_note_stuff`) with the four focused tools in [`src/index.ts`](src/index.ts) (`list_notes`, `get_note`, `create_note`, `delete_note`).

| Dimension | Bad (`do_note_stuff`) | Good (`list_notes`, `get_note`, `create_note`, `delete_note`) | Why it matters for the model & host |
| --- | --- | --- | --- |
| **Tool granularity** | One overloaded tool with `action: z.string()` | Four dedicated tools (read, list, create, delete) | Hosts cannot show a confirmation dialog only for deletes if list and delete share one tool. |
| **Names & descriptions** | `"do_note_stuff"` / `"Handles notes."` | User-language names + specific descriptions stating when to use each and what it does *not* do | Clients like `claude.ai` search tool names/descriptions to load tools on demand; vague names get missed or miscalled. |
| **Input schemas** | Loose optional `z.string()` fields | Required fields, `z.enum(...)` categories, regex/min/max bounds, `.describe()` on every field | Tight JSON Schemas prevent bad arguments before the handler even runs. |
| **Pagination & context** | No pagination or size control | `list_notes` returns compact summaries (`metadata`) with `limit` + `cursor` | Prevents dumping huge bodies into the model's context window. |
| **Annotations** | None (host assumes worst case on every call) | `readOnlyHint: true` on `list_notes`/`get_note`; `destructiveHint: true` on `delete_note` | Lets clients auto-approve safe reads while prompting before permanent deletes. |
| **Return shape** | Bare `"ok"` text | Human-readable text summary + typed `outputSchema` / `structuredContent` (with untrusted-data framing in `get_note`) | Both the model/user and downstream UI/tests get reliable structured fields plus readable summaries. |
| **Error handling** | Throws `Error("bad input")` | Returns `{ isError: true, content: [...] }` telling the model to call `list_notes` | Models can recover on the next turn instead of treating a missing ID as a broken server. |
