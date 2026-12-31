#!/bin/bash
# safari-waits.sh <folder>: on a hosted Mac, unpacks (or builds) each site of safari-waits.json into <folder> and starts the visits of real Safari.
set -u
T=$1; H=$(cd "$(dirname "$0")" && pwd); cd "$H/../../.." || exit 1
sw_vers; sysctl hw.memsize hw.ncpu machdep.cpu.brand_string; df -h / | tail -1; git log -1 --format='the study is %h'
system_profiler SPDisplaysDataType 2>/dev/null | head -24
MINUTES=$(node -p "require('$H/safari-waits.json').minutes"); [ "$(uname -m)" = x86_64 ] && MINUTES=7 && export TRY=1 HANDS=1
ARGS=()
while read -r NAME COMMIT PART BROWSER QUERY; do
  [ "$COMMIT" = live ] && { ARGS+=("$NAME=live#whole@$BROWSER"); echo "site $NAME is the real one"; continue; }
  D="$T/s-$COMMIT"; mkdir -p "$D"; TAR="$T/sites/site-$COMMIT.tar"
  if [ -f "$D/site/index.html" ]; then : # (the same game with another part of the change)
  elif [ -f "$TAR" ]; then tar -C "$D" -xf "$TAR" && rm "$TAR"
  else # (named after the builds had begun: this Mac builds it)
    echo "building $NAME ($COMMIT) here"; W="$T/w-$NAME"
    { git fetch -q --depth 1 origin "$COMMIT" && git worktree add -q --detach "$W" FETCH_HEAD && (cd "$W" && pnpm install --frozen-lockfile --prefer-offline > "$T/$NAME.log" 2>&1 && node waterfront/build.mjs --public-release "$D/site" >> "$T/$NAME.log" 2>&1 && node scripts/qa/waterfront/stamp-pages.mjs "$D/site" "$COMMIT") || tail -n 30 "$T/$NAME.log"; } < /dev/null
    git worktree remove --force "$W"
  fi
  if [ -f "$D/site/index.html" ]; then ARGS+=("$NAME=$D/site#$PART@$BROWSER${QUERY:-}"); echo "site $NAME is there ($COMMIT, $PART, $BROWSER)"; else echo "NO SITE $NAME ($COMMIT)"; fi
done < <(node -e "for (const { name, commit, part = 'whole', browser = 'safari', query = '' } of require('$H/safari-waits.json').sites) console.log(name, commit, part, browser, query)")
df -h / | tail -1; [ "${#ARGS[@]}" -gt 0 ] || exit 1
sudo safaridriver --enable
MINUTES=$MINUTES node "$H/safari-waits.mjs" "${ARGS[@]}"
