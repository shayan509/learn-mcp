import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import {
  deterministicEmbed,
  SIMILARITY_THRESHOLD,
  toPgVector,
} from "../src/embed.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const devVarsPath = path.resolve(__dirname, "..", ".dev.vars");
  if (fs.existsSync(devVarsPath)) {
    for (const line of fs.readFileSync(devVarsPath, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq !== -1 && trimmed.slice(0, eq).trim() === "DATABASE_URL") {
        return trimmed.slice(eq + 1).trim();
      }
    }
  }
  throw new Error("DATABASE_URL not found.");
}

const questions = JSON.parse(
  fs.readFileSync(path.join(__dirname, "retrieval.json"), "utf8"),
);

const client = new pg.Client({ connectionString: loadDatabaseUrl() });
client.on("error", (err) => console.error("Postgres error:", err.message));
await client.connect();

let answerableTotal = 0;
let foundInTop3 = 0;
let abstainTotal = 0;
let correctAbstentions = 0;

try {
  for (const q of questions) {
    const [vec] = deterministicEmbed([q.question]);
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [
      q.orgId,
    ]);
    const res = await client.query(
      `SELECT document_id, line_number,
              (1 - (embedding <=> $1::vector)) AS similarity
       FROM policy_passages
       WHERE org_id = $2
       ORDER BY embedding <=> $1::vector
       LIMIT 3`,
      [toPgVector(vec), q.orgId],
    );
    await client.query("COMMIT");

    const top = res.rows[0];
    const abstained = !top || Number(top.similarity) < SIMILARITY_THRESHOLD;

    if (q.expected === "abstain") {
      abstainTotal++;
      if (abstained) correctAbstentions++;
    } else {
      answerableTotal++;
      if (
        !abstained &&
        res.rows.some(
          (r) =>
            r.document_id === q.expected.documentId &&
            r.line_number === q.expected.lineNumber,
        )
      ) {
        foundInTop3++;
      }
    }
  }
} finally {
  await client.end();
}

console.log(
  `Retrieval eval: foundInTop3=${foundInTop3}/${answerableTotal}, correctAbstentions=${correctAbstentions}/${abstainTotal}, threshold=${SIMILARITY_THRESHOLD}`,
);

if (foundInTop3 < answerableTotal || correctAbstentions < abstainTotal) {
  process.exit(1);
}
