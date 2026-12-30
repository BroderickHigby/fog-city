#!/usr/bin/env bash
set -euo pipefail
name=fog-city-preview-test; w="$RUNNER_TEMP/w"; mkdir -p "$w"
account=$(curl -fsS -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/workers/subdomain" | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).result.subdomain')
url="https://$name.$account.workers.dev/"
make() { # build n holds the files of all builds before it, as a release does
  mkdir -p "$w/s$1/assets"; for i in $(seq 1 "$1"); do echo "export default $i; // $GITHUB_RUN_ID" > "$w/s$1/assets/game-$i-$GITHUB_RUN_ID.js"; done
  echo "<!doctype html><script src=\"assets/game-$1-$GITHUB_RUN_ID.js\"></script>" > "$w/s$1/index.html"; echo "{\"revision\":\"$1\"}" > "$w/s$1/release.json"; cp deploy/cloudflare/_headers "$w/s$1/_headers"; }
for n in $(seq 1 9); do
  make $n
  how=two; [[ $n = 1 || $((n % 2)) = 0 ]] && how=one
  node scripts/tmp-cf/visitors.mjs "$url" $n $how & v=$!
  if [[ $how = two ]]; then bash deploy/cloudflare/release.sh "$w/s$n" "$name" | grep -E "First step|old answers|All answers|Deployed|Uploaded" || true
  else pnpm dlx wrangler@4.165.0 deploy --config deploy/cloudflare/wrangler.jsonc --name "$name" --assets "$w/s$n" | grep -E "Deployed|Uploaded" || true; sleep 150; fi
  kill -TERM $v; wait $v || true
done
