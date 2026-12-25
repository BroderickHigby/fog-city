#!/bin/bash
# Adds #564 (the controller's right stick, Safari's menu keys) on top of the joined copy: bash add-564.sh <this folder>
set -e
kit=$(cd "$1" && pwd)
git merge -q -X ours --no-edit -m "join 564" 09e722399959ce3550d59989f444894ae35cc263 || { git diff --name-only --diff-filter=U; exit 1; }
git apply --index "$kit/fix-564.patch"
git commit -qm "copy joined by hand with 564"; git log -1 --format='%h %T'
