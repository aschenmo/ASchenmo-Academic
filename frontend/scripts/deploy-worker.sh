#!/usr/bin/env bash
# Headless deploy — secrets MUST come from environment variables, never hardcoded.
set -euo pipefail

: "${CLOUDFLARE_API_TOKEN:?need CLOUDFLARE_API_TOKEN}"
: "${CLOUDFLARE_ACCOUNT_ID:?need CLOUDFLARE_ACCOUNT_ID}"

export CLOUDFLARE_API_TOKEN
export CLOUDFLARE_ACCOUNT_ID

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ ! -d node_modules ]]; then
  npm ci
fi

echo "==> Applying D1 migrations (production)"
npx wrangler d1 migrations apply DB --env production --remote

echo "==> Deploying Worker (production)"
npx wrangler deploy --env production

echo "==> Done. Probe: curl -sS https://aschenmo.dpdns.org/health"
