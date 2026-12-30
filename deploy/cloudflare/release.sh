#!/usr/bin/env bash
# Puts a built site on a Worker in two steps (scripts/qa/waterfront/two-step-release.mjs says why).
#   deploy/cloudflare/release.sh <site> <worker name>     needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID
# Writes url=<address> to $GITHUB_OUTPUT.
set -euo pipefail
site=$1 name=$2
here=$(cd "$(dirname "$0")" && pwd)
steps="$here/../../scripts/qa/waterfront/two-step-release.mjs"
work=$(mktemp -d "$(dirname "$site")/release.XXXX")

# (the account's part of the address comes from Cloudflare, so it stands nowhere in this repository)
account=$(curl -fsS --retry 3 -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
  "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/subdomain" | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).result.subdomain')
url="https://$name.$account.workers.dev/"

deploy() { pnpm dlx wrangler@4.165.0 deploy --config "$here/wrangler.jsonc" --name "$name" --assets "$1"; }

node "$steps" first "$site" "$url" "$work/first"
deploy "$work/first"
node "$steps" wait "$work/first" "$url"
deploy "$site"
node "$steps" wait "$site" "$url"
echo "url=$url" >> "${GITHUB_OUTPUT:-/dev/stdout}"
