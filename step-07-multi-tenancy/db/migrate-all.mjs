import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runMigrations } from "./migrate.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadVars() {
  const vars = { ...process.env };
  const devVarsPath = path.resolve(__dirname, "..", ".dev.vars");
  if (fs.existsSync(devVarsPath)) {
    for (const line of fs.readFileSync(devVarsPath, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq !== -1) {
        const key = trimmed.slice(0, eq).trim();
        const val = trimmed.slice(eq + 1).trim();
        if (key && !(key in vars)) vars[key] = val;
      }
    }
  }
  return vars;
}

const vars = loadVars();
const targets = [
  { name: "shared", url: vars.DATABASE_URL },
  { name: "enterprise", url: vars.ENTERPRISE_DATABASE_URL },
].filter((t) => Boolean(t.url));

if (targets.length === 0) {
  console.error("No DATABASE_URL or ENTERPRISE_DATABASE_URL found.");
  process.exit(1);
}

for (const target of targets) {
  console.log(`\n=== Migrating ${target.name} tenant database ===`);
  await runMigrations(target.url);
}
