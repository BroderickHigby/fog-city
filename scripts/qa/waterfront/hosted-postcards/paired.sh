#!/usr/bin/env bash
set -euo pipefail
# This script is deliberately limited to an ephemeral hosted Linux runner.
[[ ${GITHUB_ACTIONS:-} = true && ${RUNNER_OS:-} = Linux && -d "${RUNNER_TEMP:?}" ]]
control=$(pwd -P)
parent=1f2836f3879cdfb8ed0dfdf9e21f6d826eaf57ab
guarded=1585c2864617e930cd66657e6b7ee01c92db4b70
out="${RUNNER_TEMP}/postcards"; mkdir -p "$out"
ids=$(node scripts/qa/waterfront/hosted-postcards/evidence.mjs select . "${ONLY:-}" "${SHARD:?}" 4)
printf '%s\n' "$ids" > "$out/ids.txt"
if [[ -z $ids ]]; then echo "No requested cameras in shard $SHARD." | tee "$out/summary.md" >> "$GITHUB_STEP_SUMMARY"; exit 0; fi
printf 'parent=%s\nguarded=%s\nworkflow=%s\n' "$parent" "$guarded" "$(git rev-parse HEAD)" > "$out/revisions.txt"
export FOG_CITY_POSTCARD_BACKEND=swiftshader
printf 'Renderer requested: ANGLE SwiftShader, software. No physical GPU or Safari comparison.\n' > "$out/rendering.txt"
google-chrome --version > "$out/browser.txt"; uname -a >> "$out/browser.txt"
# Verify that the exact existing recorder, thresholds and camera definitions are identical in both trees.
git diff --exit-code "$parent" "$guarded" -- scripts/qa/waterfront/postcards.mjs scripts/qa/waterfront/postcards.json scripts/qa/waterfront/postcards
for name in parent guarded; do
 sha=${!name}
 (
   set -euo pipefail
   tree="$RUNNER_TEMP/tree-$name"; site="$RUNNER_TEMP/site-$name"
   git worktree add --detach "$tree" "$sha"
   cd "$tree"; [[ "$(git rev-parse HEAD)" = "$sha" ]]
   pnpm install --frozen-lockfile
   pnpm build:waterfront "$site"
   node scripts/qa/waterfront/stamp-pages.mjs "$site" "$sha"
   python3 -m http.server 4871 --bind 127.0.0.1 --directory "$site" >"$out/server-$name.log" 2>&1 &
   server=$!; trap 'kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true' EXIT
   curl -fsS --retry 8 --retry-connrefused http://127.0.0.1:4871/release.json | jq -e --arg sha "$sha" '.revision==$sha'
   timeout --kill-after=15s 32m node "$control/scripts/qa/waterfront/postcards.mjs" capture --url http://127.0.0.1:4871/ --out "$out/$name" --only "$ids" --jobs 1
 ) >"$out/$name.log" 2>&1 & worker=$!
 # Try the second arm even if the baseline cannot be captured; preserve every partial result.
 if wait "$worker"; then rc=0; else rc=$?; fi
 tail -12 "$out/$name.log"; printf -v "${name}_rc" '%d' "$rc"
 # Clean only this workflow's temporary game copies; keep the evidence directory.
 if [[ -d "$RUNNER_TEMP/tree-$name" ]]; then git worktree remove --force "$RUNNER_TEMP/tree-$name"; fi
 rm -rf -- "$RUNNER_TEMP/site-$name"
done
cd "$control"
if node scripts/qa/waterfront/postcards.mjs compare --baseline "$out/parent" --candidate "$out/guarded" --out "$out/compare" >"$out/compare.log" 2>&1; then compare_rc=0; else compare_rc=$?; fi
cat "$out/compare.log"
printf '{"parent":%d,"guarded":%d,"compare":%d}\n' "$parent_rc" "$guarded_rc" "$compare_rc" > "$out/exit-codes.json"
node scripts/qa/waterfront/hosted-postcards/evidence.mjs result "$out" || status=$?
cat "$out/summary.md" >> "$GITHUB_STEP_SUMMARY"; exit "${status:-0}"
