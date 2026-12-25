#!/bin/bash
# Adds the newest guns work (robot night, explosions, reload) on top of the joined copy with #564: bash add-guns.sh <this folder>
set -e
git apply --index "$(cd "$1" && pwd)/guns.patch"
git commit -qm "copy with the newest guns"; git log -1 --format='%h %T'
