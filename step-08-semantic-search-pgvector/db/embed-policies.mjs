import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { deterministicEmbed, toPgVector } from "../src/embed.ts";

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

export const SAMPLE_POLICIES = [
  {
    orgId: "demo-org",
    documentId: "sales-policy-2026",
    title: "Stockroom Sales & Returns Policy (Demo Org)",
    rules: [
      "1. New customers may receive up to a 15% introductory discount on their first order.",
      "2. Bulk orders exceeding 50 units qualify for free regional freight delivery.",
      "3. Opened food or perishable items cannot be returned unless damaged in transit.",
      "4. Unopened dry goods may be returned within 14 days with original invoice.",
      "5. Net-30 credit terms require two prior completed orders and manager approval.",
    ],
  },
  {
    orgId: "company-b",
    documentId: "sales-policy-2026",
    title: "Company B Strict Sales Policy",
    rules: [
      "1. New customers are capped at a maximum 5% introductory discount.",
      "2. Free delivery applies only to orders above 100 units.",
      "3. All returns require an RMA number issued within 7 days of delivery.",
      "4. Perishable goods are final sale with zero exceptions.",
      "5. Credit terms are strictly Net-15 for verified corporate accounts.",
    ],
  },
];

export const PRODUCT_DESCRIPTIONS = [
  {
    productId: "prod-rice",
    description:
      "Long-grain aged Basmati rice in 25kg woven sacks for restaurants and retail.",
  },
  {
    productId: "prod-oil",
    description:
      "Refined vegetable cooking oil in 5L food-grade jerrycans for commercial kitchens.",
  },
  {
    productId: "prod-sugar",
    description:
      "Fine white granulated cane sugar in 50kg bulk bags for bakeries and grocers.",
  },
  {
    productId: "prod-tea",
    description:
      "Loose-leaf green tea in 1kg foil-lined pouches for cafes and hospitality.",
  },
  {
    productId: "prod-pepper",
    description:
      "Whole dried black peppercorns in 500g sealed packs for spice wholesalers.",
  },
  {
    productId: "prod-flour",
    description:
      "Stone-milled whole wheat flour in 20kg bags for bakeries and flatbreads.",
  },
];

async function embedWithWorkersAiOrFallback(texts, vars) {
  const token = vars.WORKERS_AI_API_TOKEN;
  const accountId = vars.CLOUDFLARE_ACCOUNT_ID;
  if (token && accountId && vars.USE_TEST_EMBEDDER !== "1") {
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/baai/bge-m3`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text: texts }),
      },
    );
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json?.result?.data)) {
        return json.result.data;
      }
    }
  }
  return deterministicEmbed(texts);
}

export async function seedPoliciesAndProducts(client, vars = {}) {
  for (const doc of SAMPLE_POLICIES) {
    const vectors = await embedWithWorkersAiOrFallback(doc.rules, vars);
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [
      doc.orgId,
    ]);
    await client.query(
      `INSERT INTO policy_documents (org_id, document_id, title, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (org_id, document_id)
       DO UPDATE SET title = EXCLUDED.title, updated_at = NOW()`,
      [doc.orgId, doc.documentId, doc.title],
    );
    await client.query(
      `DELETE FROM policy_passages WHERE org_id = $1 AND document_id = $2`,
      [doc.orgId, doc.documentId],
    );
    for (let i = 0; i < doc.rules.length; i++) {
      await client.query(
        `INSERT INTO policy_passages (org_id, document_id, line_number, content, embedding)
         VALUES ($1, $2, $3, $4, $5::vector)`,
        [doc.orgId, doc.documentId, i + 1, doc.rules[i], toPgVector(vectors[i])],
      );
    }
    await client.query("COMMIT");
  }

  const descVectors = await embedWithWorkersAiOrFallback(
    PRODUCT_DESCRIPTIONS.map((p) => p.description),
    vars,
  );
  await client.query("BEGIN");
  await client.query("SELECT set_config('app.tenant_id', $1, true)", [
    "demo-org",
  ]);
  for (let i = 0; i < PRODUCT_DESCRIPTIONS.length; i++) {
    const p = PRODUCT_DESCRIPTIONS[i];
    await client.query(
      `UPDATE products
       SET description = $3, description_embedding = $4::vector
       WHERE org_id = $1 AND product_id = $2`,
      ["demo-org", p.productId, p.description, toPgVector(descVectors[i])],
    );
  }
  await client.query("COMMIT");
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const vars = loadVars();
  const client = new pg.Client({ connectionString: vars.DATABASE_URL });
  client.on("error", (err) => console.error("Postgres error:", err.message));
  client
    .connect()
    .then(() => seedPoliciesAndProducts(client, vars))
    .then(() => console.log("Embedded policies and product descriptions."))
    .finally(() => client.end());
}
