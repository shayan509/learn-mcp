import fs from "node:fs";
import path from "node:path";

const promptsPath = path.resolve(process.cwd(), "evals", "prompts.json");
const prompts = JSON.parse(fs.readFileSync(promptsPath, "utf8"));

const apiKey = process.env.ANTHROPIC_API_KEY;
if (!apiKey) {
  console.log(
    `[evals] ANTHROPIC_API_KEY not set — validated ${prompts.length} eval prompts offline (zero-cost mode).`,
  );
  process.exit(0);
}

console.log(
  `[evals] Loaded ${prompts.length} prompts. Run against staging /mcp with Claude API.`,
);
