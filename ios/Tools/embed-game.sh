#!/bin/sh
# Build phase of the FogCityGame target (ios/project.yml).
# With FOG_CITY_SITE_DIR set to a built static game, the app carries the game and makes no network
# connection. Without it the app opens fogcity.fun.
set -eu
game="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/Game"
if [ -z "${FOG_CITY_SITE_DIR:-}" ]; then
  rm -rf "$game"
  exit 0
fi
for required in index.html release.json city-assets/tiles/sf/roads.json; do
  if [ ! -s "$FOG_CITY_SITE_DIR/$required" ]; then
    echo "error: Incomplete static game in FOG_CITY_SITE_DIR: missing $required" >&2
    exit 1
  fi
done
if [ -n "$(find -H "$FOG_CITY_SITE_DIR" -type l -print -quit)" ]; then
  echo "error: The embedded game must contain no symlinks." >&2
  exit 1
fi
mkdir -p "$game"
rsync -a --delete "$FOG_CITY_SITE_DIR/" "$game/"
