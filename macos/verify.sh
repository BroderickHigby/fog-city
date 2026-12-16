#!/bin/bash
# Inspect the ZIP and exercise its actual executable, in an empty evidence directory.
set -euo pipefail
if [[ $# != 3 || ("$1" != local && "$1" != demo && "$1" != release) ]]; then
  echo "Usage: macos/verify.sh local|demo|release ARCHIVE.zip EMPTY_EVIDENCE_DIRECTORY" >&2
  exit 2
fi
mode=$1
archive=$2
mkdir -p "$3"
out=$(cd "$3" && pwd)
if [[ -n "$(ls -A "$out")" ]]; then echo "Evidence directory must be empty." >&2; exit 2; fi
ditto -x -k "$archive" "$out"
app="$out/Fog City.app"
exe="$app/Contents/MacOS/FogCity"
info="$app/Contents/Info.plist"
site="$app/Contents/Resources/Game"
revision=
if [[ "$mode" != local || -e "$site" ]]; then
  for required in index.html release.json city-assets/tiles/sf/roads.json; do
    [[ -f "$site/$required" && -s "$site/$required" ]] || { echo "Incomplete static game: missing $required" >&2; exit 1; }
  done
  revision=$(plutil -extract revision raw "$site/release.json")
  [[ "$revision" =~ ^[a-f0-9]{40}$ ]] || { echo "Invalid bundled game revision." >&2; exit 1; }
fi
plutil -lint "$info"
[[ "$(plutil -extract CFBundleIdentifier raw "$info")" == fun.fogcity.player ]]
[[ "$(plutil -extract LSMinimumSystemVersion raw "$info")" == 15.0 ]]
[[ -s "$app/Contents/Resources/FogCity.icns" ]]
for arch in arm64 x86_64; do xcrun lipo "$exe" -verify_arch "$arch"; done
for arch in arm64 x86_64; do
  xcrun vtool -arch "$arch" -show-build "$exe" > "$out/build-$arch.txt"
  grep -Eq 'minos 15\.0(\.0)?$' "$out/build-$arch.txt"
done
codesign --verify --strict --verbose=2 "$app"
codesign --display --verbose=4 "$app" 2> "$out/signature.txt"
codesign --display --entitlements - --xml "$app" > "$out/entitlements.plist" 2>/dev/null
/usr/bin/python3 -I - "$out/entitlements.plist" <<'PY'
import plistlib, sys
with open(sys.argv[1], "rb") as f: grants = plistlib.load(f)
assert grants.get("com.apple.security.app-sandbox") is True
assert grants.get("com.apple.security.network.client") is True
assert not grants.get("com.apple.security.network.server")
assert not grants.get("com.apple.security.get-task-allow")
PY
if [[ "$mode" == release ]]; then
  grep -q '^Authority=Developer ID Application:' "$out/signature.txt"
  xcrun stapler validate "$app" > "$out/stapler.txt"
  spctl --assess --type execute --verbose=4 "$app" 2> "$out/gatekeeper.txt"
fi
/usr/bin/python3 -I "$(dirname "$0")/verify_drive.py" "$exe" "$out" "$mode" "$revision"
shasum -a 256 "$archive"
