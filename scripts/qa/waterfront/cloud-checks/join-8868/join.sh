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
[ "$(git rev-parse 'HEAD^{tree}')" = cff057f41e3627dc2c57a8c987dbec5ed2990be3 ] || { echo "the plain join differs: $(git rev-parse 'HEAD^{tree}')"; exit 1; }
git apply --index "$kit/fix.patch"
# (made files: the far cars from the joined fleet, the lawn mask from both branches that changed it)
node waterfront/assets/fleet/distance-bodies.mjs >/dev/null
t=$(mktemp -d); m=waterfront/ggp-ground/mask.png
git show 895b7c274:$m > "$t/base.png"; git show 50216b331:$m > "$t/a.png"; git show cfa7bf110c9beda1119fd2a6c19a21ac990061c4:$m > "$t/b.png"
python3 -I "$kit/mask.py" "$t/base.png" "$t/a.png" "$t/b.png" $m
git add -A; git commit -qm "copy joined by hand"; git log -1 --format='%h %T'
