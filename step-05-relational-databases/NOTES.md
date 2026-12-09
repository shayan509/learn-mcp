# Step 05: Relational Databases and Normal Forms with Neon

- **Live URL:** `https://learn-mcp-step-05.shayan-mcp.workers.dev/mcp` (Version ID: `ac569d7f-637d-4570-97b2-3d40977d0653`)
- **What changed from Step 04:**
  - Kept Cloudflare D1 (`learn-mcp-step-05-auth`) strictly for Better Auth & tenant membership.
  - Replaced Cloudflare KV (`NOTES`) and KV notes tools with **Neon Postgres** (`pg` driver) for business sales data.
  - Added numbered SQL migrations (`db/migrations/`) taking `staging.flat_sales` through **1NF → 2NF → 3NF** with `org_id` in every primary and foreign key.
  - Added three read-only, tenant-scoped tools: `describe_schema`, `answer_business_question` (10 fixed parameterized queries), and `compare_designs`.
- **Verification:**
  - `npm.cmd run db:migrate`: applied `001_staging_flat_sales.sql`, `002_1nf_atomic_cells.sql`, `003_2nf_and_3nf_schema.sql` cleanly to Neon `step-05` branch.
  - `npm.cmd run typecheck`: passed (`wrangler types && tsc`).
  - `npm.cmd test`: 3/3 passed (`test/index.test.ts` running against live Neon Postgres).
- **Client screenshots:**
  - `claude.png`: Claude ran `answer_business_question` (monthly revenue, best customers, top products) returning `7,059.00` across 12 orders.
  - `chatgpt.png`: ChatGPT ran the sales insights tools returning `7,059.00` total revenue across 12 orders.

---

## Normal Forms Walkthrough

1. **Staging (`001_staging_flat_sales.sql`):**
   - `staging.flat_sales` holds a messy spreadsheet with repeating customer details (`Karachi Foods` appears with both `Karachi` and `Lahore` — an **update anomaly**) and comma-separated `products_list` cells.
2. **First Normal Form — 1NF (`002_1nf_atomic_cells.sql`):**
   - **Rule:** One atomic value per cell, no repeating groups.
   - **Fix:** Removed `products_list` in `staging.sales_1nf` with composite key `(org_id, order_id, line_number)`.
3. **Second Normal Form — 2NF (`003_2nf_and_3nf_schema.sql`):**
   - **Rule:** Every non-key column must depend on the **whole** primary key.
   - **Fix:** Split `orders`, `products`, and `order_items` so order-level facts (`order_date`) and product-level facts (`name`, `catalog_price`) are stored once.
   - **Copy on purpose:** `order_items.unit_price` is deliberately preserved per order line so historical invoices never change when `products.catalog_price` changes.
4. **Third Normal Form — 3NF (`003_2nf_and_3nf_schema.sql`):**
   - **Rule:** No non-key column may depend on another non-key column (no transitive dependencies).
   - **Fix:** Extracted `customers` (`customer_id` → `name`, `email`, `city`) and `categories` (`category_id` → `name`). Every primary and foreign key includes `org_id` for strict multi-tenant isolation.

---

## Entity-Relationship Diagram (3NF)

```mermaid
erDiagram
  categories ||--o{ products : categorizes
  customers ||--o{ orders : places
  orders ||--|{ order_items : contains
  products ||--o{ order_items : "sold as"

  categories {
    text org_id PK
    text category_id PK
    text name
  }
  customers {
    text org_id PK
    text customer_id PK
    text name
    text email
    text city
  }
  products {
    text org_id PK
    text product_id PK
    text category_id FK
    text name
    numeric catalog_price
  }
  orders {
    text org_id PK
    text order_id PK
    text customer_id FK
    date order_date
  }
  order_items {
    text org_id PK
    text order_id PK,FK
    int line_number PK
    text product_id FK
    int quantity
    numeric unit_price
  }
```
