#!/bin/bash
# Build the direct download of the Mac app (universal) from one checkout. The release filename is reserved for trusted archives.
# This edition gets each newer game from fogcity.fun by itself (macos/Update). The App Store edition is ios/project.yml, FogCityMac.
set -euo pipefail
mode=${1:-}
dest=${2:-}
if [[ "$mode" != local && "$mode" != release ]] || [[ -z "$dest" ]]; then
  echo "Usage: macos/package.sh local|release EMPTY_OUTPUT_DIRECTORY" >&2; exit 2
fi
root=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$dest"
dest=$(cd "$dest" && pwd)
if [[ -n "$(ls -A "$dest")" ]]; then echo "Output directory must be empty: $dest" >&2; exit 2; fi
identity=-
# For one's own Mac: a local app with a lasting signature. macOS ties the player's saved game to it; from an app with no name in
# its signature (-) it asks at each new build whether that one may have the data.
if [[ "$mode" == local && -n "${DEVELOPER_ID_APPLICATION:-}" ]]; then identity=$DEVELOPER_ID_APPLICATION; fi
if [[ "$mode" == release ]]; then
  : "${DEVELOPER_ID_APPLICATION:?Set the Developer ID Application identity}"
  : "${NOTARY_KEYCHAIN_PROFILE:?Set the configured notarytool keychain profile name}"
  if [[ "$DEVELOPER_ID_APPLICATION" != "Developer ID Application: "* ]] ||
     ! /usr/bin/security find-identity -v -p codesigning | /usr/bin/grep -Fq -- "\"$DEVELOPER_ID_APPLICATION\""; then
    echo "A valid Developer ID Application identity and its private key are required." >&2; exit 1
  fi
  : "${FOG_CITY_SITE_DIR:?Set the built full city directory for a public release}"
  if [[ -n "${FOG_CITY_UPDATE_KEY:-}${FOG_CITY_UPDATES:-}" ]]; then
    echo "FOG_CITY_UPDATE_KEY and FOG_CITY_UPDATES are for the check of the updates. A release takes both from macos/Info.plist." >&2; exit 2
  fi
  if ! /usr/libexec/PlistBuddy -c 'Print :FogCityUpdateKeys:0' "$root/macos/Info.plist" > /dev/null; then
    echo "macos/Info.plist has no FogCityUpdateKeys: this app would never get a newer game (macos/README.md, Newest game)." >&2; exit 1
  fi
  identity=$DEVELOPER_ID_APPLICATION
fi
scratch=$(mktemp -d "$dest/.build.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
app="$scratch/Fog City.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
sdk=$(xcrun --sdk macosx --show-sdk-path)
for arch in arm64 x86_64; do
  xcrun swiftc -swift-version 5 -O -D DIRECT_DOWNLOAD -sdk "$sdk" -target "${arch}-apple-macosx15.0" \
    "$root"/macos/Sources/*.swift "$root"/macos/Update/*.swift -o "$scratch/player-$arch"
done
xcrun lipo -create "$scratch/player-arm64" "$scratch/player-x86_64" -output "$app/Contents/MacOS/FogCity"
if [[ -n "${FOG_CITY_SITE_DIR:-}" ]]; then
  site=$(cd "$FOG_CITY_SITE_DIR" && pwd)
  for required in index.html release.json city-assets/tiles/sf/roads.json; do
    [[ -f "$site/$required" && -s "$site/$required" ]] || { echo "Incomplete static game: missing $required" >&2; exit 1; }
  done
  if [[ -n "$(find -H "$site" -type l -print -quit)" ]]; then echo "The embedded game must contain no symlinks." >&2; exit 1; fi
  ditto "$site" "$app/Contents/Resources/Game"
  # The names, sizes and hashes of these files: from a newer game the app fetches only what it does not have.
  node "$root/scripts/mac-app/game-list.mjs" "$site" --inside "$app/Contents/Resources/game-files.json"
fi
cp "$root/macos/Info.plist" "$app/Contents/Info.plist"
# The check of the updates (macos/Tests/update-flow.mjs) has a key and a website of its own.
if [[ -n "${FOG_CITY_UPDATE_KEY:-}" ]]; then
  plutil -replace FogCityUpdateKeys -json "[\"$FOG_CITY_UPDATE_KEY\"]" "$app/Contents/Info.plist"
fi
if [[ -n "${FOG_CITY_UPDATES:-}" ]]; then
  plutil -replace FogCityUpdates -string "$FOG_CITY_UPDATES" "$app/Contents/Info.plist"
  plutil -replace NSAppTransportSecurity -json '{"NSAllowsLocalNetworking":true}' "$app/Contents/Info.plist"
fi
cp "$root/macos/PrivacyInfo.xcprivacy" "$app/Contents/Resources/PrivacyInfo.xcprivacy"
# Each package gets its own build number (UTC date and time), so a diagnostic names the exact package.
build=${FOG_CITY_BUILD:-}
if [[ -z "$build" ]]; then
  stamp=$(date -u +%y%m%d%H%M)
  build="${stamp:0:6}.$((10#${stamp:6:4}))"
fi
[[ "$build" =~ ^[0-9]+(\.[0-9]+){0,2}$ ]] || { echo "FOG_CITY_BUILD must be one to three whole numbers joined by periods." >&2; exit 2; }
plutil -replace CFBundleVersion -string "$build" "$app/Contents/Info.plist"
# Use the exact same reviewed icon set as the macOS App Store target.
mkdir -p "$scratch/FogCity.iconset"
cp "$root/macos/Assets.xcassets/AppIcon.appiconset/"icon_*.png "$scratch/FogCity.iconset/"
iconutil -c icns "$scratch/FogCity.iconset" -o "$app/Contents/Resources/FogCity.icns"
plutil -lint "$app/Contents/Info.plist"
for arch in arm64 x86_64; do xcrun lipo "$app/Contents/MacOS/FogCity" -verify_arch "$arch"; done
sign_args=(--force --options runtime --entitlements "$root/macos/FogCity.entitlements" --sign "$identity")
if [[ "$mode" == release ]]; then sign_args+=(--timestamp); else sign_args+=(--timestamp=none); fi
codesign "${sign_args[@]}" "$app"
codesign --verify --strict --verbose=2 "$app"
if [[ "$mode" == release ]]; then
  candidate="$scratch/notarize.zip"
  ditto -c -k --keepParent "$app" "$candidate"
  xcrun notarytool submit "$candidate" --keychain-profile "$NOTARY_KEYCHAIN_PROFILE" --wait --output-format json > "$dest/notarization.json"
  [[ "$(plutil -extract status raw "$dest/notarization.json")" = Accepted ]]
  xcrun stapler staple "$app"
  xcrun stapler validate "$app"
  name="Fog-City-macOS.zip"
else
  name="Fog-City-macOS-QA.zip"
fi
ditto -c -k --keepParent "$app" "$scratch/$name"
mkdir "$scratch/unpacked"
ditto -x -k "$scratch/$name" "$scratch/unpacked"
unpacked="$scratch/unpacked/Fog City.app"
codesign --verify --strict --verbose=2 "$unpacked"
for arch in arm64 x86_64; do xcrun lipo "$unpacked/Contents/MacOS/FogCity" -verify_arch "$arch"; done
if [[ "$mode" == release ]]; then
  xcrun stapler validate "$unpacked"
  spctl --assess --type execute --verbose=4 "$unpacked"
fi
mv "$scratch/$name" "$dest/$name"
(cd "$dest" && shasum -a 256 "$name" > "$name.sha256")
printf 'Created %s\n' "$dest/$name"
