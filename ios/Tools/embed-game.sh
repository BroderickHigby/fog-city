#!/bin/sh
# Build phase of the FogCityGame and FogCityMac targets (ios/project.yml).
# With FOG_CITY_SITE_DIR set to a built static game, the app carries the game, sends no analytics and
# reaches only the two Fog City game servers (multiplayer and the shared leaderboard; the content rules
# in macos/Sources/GameSite.swift). Without it the app opens the fogcity.fun website.
# An archive (Product > Archive, ACTION=install) is what goes to the App Store, whose privacy answers
# describe the bundled game: it must carry the game. FOG_CITY_ALLOW_ONLINE_ARCHIVE=1 lets a test
# archive of the website edition through.
set -eu
game="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/Game"
if [ -z "${FOG_CITY_SITE_DIR:-}" ]; then
  if [ "${ACTION:-build}" = "install" ] && [ "${FOG_CITY_ALLOW_ONLINE_ARCHIVE:-}" != "1" ]; then
    echo "error: An archive must carry the game: set FOG_CITY_SITE_DIR to a built game (see ios/README.md)." >&2
    exit 1
  fi
  rm -rf "$game"
  exit 0
fi
# The full game has the city's roads; the small phone game (waterfront/phone-race/build.mjs) has one street.
part=city-assets/tiles/sf/roads.json
[ -s "$FOG_CITY_SITE_DIR/street/street-list.json" ] && part=street/street-shapes.bin
for required in index.html release.json "$part"; do
  if [ ! -s "$FOG_CITY_SITE_DIR/$required" ]; then
    echo "error: Incomplete static game in FOG_CITY_SITE_DIR: missing $required" >&2
    exit 1
  fi
done
if [ -n "$(find -H "$FOG_CITY_SITE_DIR" -type l -print -quit)" ]; then
  echo "error: The embedded game must contain no symlinks." >&2
  exit 1
fi
if [ ! -d "$game" ]; then
  # On APFS the first copy is a clone: the app's 700 MB game shares the built game's disk blocks.
  # (rsync below then finds every file current and copies nothing.)
  mkdir -p "$(dirname "$game")"
  cp -cRp "$FOG_CITY_SITE_DIR/" "$game/" 2>/dev/null || rm -rf "$game"
fi
mkdir -p "$game"
rsync -a --delete "$FOG_CITY_SITE_DIR/" "$game/"
