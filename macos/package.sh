#!/bin/bash
# Build a universal app from one checkout. The release filename is reserved for trusted archives.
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
if [[ "$mode" == release ]]; then
  : "${DEVELOPER_ID_APPLICATION:?Set the Developer ID Application identity}"
  : "${NOTARY_KEYCHAIN_PROFILE:?Set the configured notarytool keychain profile name}"
  if [[ "$DEVELOPER_ID_APPLICATION" != "Developer ID Application: "* ]] ||
     ! /usr/bin/security find-identity -v -p codesigning | /usr/bin/grep -Fq -- "\"$DEVELOPER_ID_APPLICATION\""; then
    echo "A valid Developer ID Application identity and its private key are required." >&2; exit 1
  fi
  : "${FOG_CITY_SITE_DIR:?Set the built full city directory for a public release}"
  identity=$DEVELOPER_ID_APPLICATION
fi
scratch=$(mktemp -d "$dest/.build.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
app="$scratch/Fog City.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
sdk=$(xcrun --sdk macosx --show-sdk-path)
for arch in arm64 x86_64; do
  xcrun swiftc -swift-version 5 -O -sdk "$sdk" -target "${arch}-apple-macosx15.0" \
    "$root"/macos/Sources/*.swift -o "$scratch/player-$arch"
done
xcrun lipo -create "$scratch/player-arm64" "$scratch/player-x86_64" -output "$app/Contents/MacOS/FogCity"
if [[ -n "${FOG_CITY_SITE_DIR:-}" ]]; then
  site=$(cd "$FOG_CITY_SITE_DIR" && pwd)
  for required in index.html release.json city-assets/tiles/sf/roads.json; do
    [[ -f "$site/$required" && -s "$site/$required" ]] || { echo "Incomplete static game: missing $required" >&2; exit 1; }
  done
  if [[ -n "$(find -H "$site" -type l -print -quit)" ]]; then echo "The embedded game must contain no symlinks." >&2; exit 1; fi
  ditto "$site" "$app/Contents/Resources/Game"
fi
cp "$root/macos/Info.plist" "$app/Contents/Info.plist"
cp "$root/macos/PrivacyInfo.xcprivacy" "$app/Contents/Resources/PrivacyInfo.xcprivacy"
# Each package gets its own build number (UTC date and time), so a diagnostic names the exact package.
build=${FOG_CITY_BUILD:-}
if [[ -z "$build" ]]; then
  stamp=$(date -u +%y%m%d%H%M)
  build="${stamp:0:6}.$((10#${stamp:6:4}))"
fi
[[ "$build" =~ ^[0-9]+(\.[0-9]+){0,2}$ ]] || { echo "FOG_CITY_BUILD must be one to three whole numbers joined by periods." >&2; exit 2; }
plutil -replace CFBundleVersion -string "$build" "$app/Contents/Info.plist"
xcrun swift "$root/macos/make-icon.swift" "$root/src/ui/loading/logo.svg" "$scratch/FogCity.iconset"
iconutil -c icns "$scratch/FogCity.iconset" -o "$app/Contents/Resources/FogCity.icns"
plutil -lint "$app/Contents/Info.plist"
for arch in arm64 x86_64; do xcrun lipo "$app/Contents/MacOS/FogCity" -verify_arch "$arch"; done
sign_args=(--force --options runtime --entitlements "$root/macos/FogCity.entitlements" --sign "$identity")
if [[ "$mode" == release ]]; then sign_args+=(--timestamp); fi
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
