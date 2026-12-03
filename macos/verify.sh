#!/bin/bash
# Inspect the ZIP and exercise its actual executable, in an empty evidence directory.
set -euo pipefail
if [[ $# != 3 || ("$1" != local && "$1" != release) ]]; then
  echo "Usage: macos/verify.sh local|release ARCHIVE.zip EMPTY_EVIDENCE_DIRECTORY" >&2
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
/usr/bin/python3 - "$out/entitlements.plist" <<'PY'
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
/usr/bin/python3 - "$exe" "$out" <<'PY'
import base64, json, os, subprocess, sys
from pathlib import Path
exe, out = sys.argv[1], Path(sys.argv[2])
with (out/"smoke.stdout").open("w") as stdout, (out/"smoke.stderr").open("w") as stderr:
    flags = ["--system-frames"] if os.environ.get("FOG_CITY_COMPOSITOR_PROBE") == "1" else []
    subprocess.run([exe, "--smoke-test", "--capture-drive", *flags], stdout=stdout, stderr=stderr, timeout=340, check=True)
lines=(out/"smoke.stdout").read_text().splitlines()
if not lines:
    raise SystemExit("The app did not produce a smoke receipt")
result=json.loads(lines[-1])
image = result.pop("screenshotJPEG", None)
if image:
    (out/"driving.jpg").write_bytes(base64.b64decode(image, validate=True))
(out/"smoke.json").write_text(json.dumps(result, indent=2)+"\n")
if not (result.get("pass") and result["driving"]["soundOff"] and result["driving"]["metres"] >= 1 and result["driving"]["grounded"]):
    raise SystemExit("Game verification failed; see "+str(out/"smoke.json"))
if (Path(exe).parents[1]/"Resources"/"Game"/"release.json").is_file():
    assert result["source"] == "bundled" and result["driving"]["httpResources"] == 0
if flags:
    assert result["driving"]["presentation"]["nativeCount"] > 0 and result["driving"]["presentation"]["backgroundCount"] == 0
assert any(key.lower() == "w" and trusted for key, trusted in result["driving"]["keys"])
print("Full game started, drove %.2f m on the ground, and closed muted." % result["driving"]["metres"])
PY
shasum -a 256 "$archive"
