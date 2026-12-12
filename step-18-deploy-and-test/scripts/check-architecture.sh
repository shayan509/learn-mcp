#!/usr/bin/env bash
# Architecture boundary check for step-17-testing-and-observability.
# Note: Static regex checks cannot catch dynamic import() or runtime aliasing of modules.
set -euo pipefail

if [ ! -d "src" ] || [ ! -d "widgets" ]; then
  echo "FAIL: Missing required directory (src/ or widgets/)"
  exit 1
fi

FAILED=0

# Rule 1: Only src/tenant.ts and src/db.ts may import "pg"
while IFS= read -r match; do
  file="${match%%:*}"
  if [ "$file" != "src/tenant.ts" ] && [ "$file" != "src/db.ts" ]; then
    echo "FAIL [Rule 1 - Direct pg import]: $match"
    FAILED=1
  fi
done < <(grep -rnE 'from ["'\'']pg["'\'']|require\(["'\'']pg["'\'']\)' src/ || true)

# Rule 2: No orgId or userId in tool inputSchema
if grep -rnE '^\s*(orgId|userId)\s*:\s*z\.' src/index.ts; then
  echo "FAIL [Rule 3 - orgId/userId in tool inputSchema]: found in src/index.ts"
  FAILED=1
fi

# Rule 4: widgets/ must never import pg, src/tenant, or src/db
if grep -rnE 'from ["'\''](\.\./src/(tenant|db)|pg)["'\'']' widgets/; then
  echo "FAIL [Rule 4 - Widget importing server/DB module]: found in widgets/"
  FAILED=1
fi

if [ "$FAILED" -ne 0 ]; then
  exit 1
fi

echo "PASS: All architecture boundary checks passed."
