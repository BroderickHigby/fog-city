#!/bin/bash
# Joins the open branches of order.txt on one main version, for a test copy. Run it in a clean checkout of this
# repository that has all branches fetched: bash join.sh <this folder> [branch name]
# A conflict takes the side that is already there; fix.patch then puts in the hand-made joins.
set -e
kit=$(cd "$1" && pwd); name=${2:-copy-8868}
git checkout -q -B "$name" 895b7c274
while read -r n c; do
  git merge -q --no-edit -m "join $n" "$c" >/dev/null 2>&1 && continue
  git merge --abort
  git merge -q -X ours --no-edit -m "join $n" "$c" >/dev/null 2>&1 && continue
  git diff --name-only --diff-filter=U | while read -r f; do git checkout -q --ours -- "$f" 2>/dev/null || git rm -q --cached "$f"; done
  git add -A; git commit -qm "join $n"
done < "$kit/order.txt"
[ "$(git rev-parse 'HEAD^{tree}')" = 5b43e8a412fea60a6019b711c1183fdb27bacbc0 ] || { echo "the plain join differs: $(git rev-parse 'HEAD^{tree}')"; exit 1; }
git apply --index "$kit/fix.patch"
# (made files: the far cars from the joined fleet, the phone race's street, the lawn mask from both branches that changed it)
node waterfront/assets/fleet/distance-bodies.mjs >/dev/null; node scripts/assets/phone-route.mjs >/dev/null
t=$(mktemp -d); m=waterfront/ggp-ground/mask.png
git show 895b7c274:$m > "$t/base.png"; git show 50216b331d7196c24cd857210b680a87741fecb2:$m > "$t/a.png"; git show bf967657b334516a8383ebab5c536fef0b00f064:$m > "$t/b.png"
python3 -I "$kit/mask.py" "$t/base.png" "$t/a.png" "$t/b.png" $m
git add -A; git commit -qm "copy joined by hand"; git log -1 --format='%h %T'
