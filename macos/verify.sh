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
/usr/bin/python3 -I - "$exe" "$out" "$mode" <<'PY'
import base64, json, os, subprocess, sys
from pathlib import Path
exe, out, mode = sys.argv[1], Path(sys.argv[2]), sys.argv[3]
native = mode != "local" or os.environ.get("FOG_CITY_COMPOSITOR_PROBE") == "1"
with (out/"smoke.stdout").open("w") as stdout, (out/"smoke.stderr").open("w") as stderr:
    flags = ["--system-frames"] if native else []
    if mode == "demo": flags.append("--cinematic")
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
bundled = mode != "local" or (Path(exe).parents[1]/"Resources"/"Game").is_dir()
if bundled:
    if result["source"] != "bundled" or result["driving"]["httpResources"] != 0:
        raise SystemExit("Expected the embedded city with no HTTP resources")
    street = result.get("street", {})
    if not (street.get("vehicle") == "taxi" and street.get("tiles", 0) > 0
            and street.get("ferry") in ("preview", "detail") and street.get("missing") == []
            and street.get("pedestrians", 0) > 0 and street.get("vehicles", 0) > 0
            and street.get("httpResources") == 0):
        raise SystemExit("Expected a populated offline waterfront. See "+str(out/"smoke.json"))
    if mode == "demo":
        if street.get("quality") != "cinema" or not street.get("cinematic"):
            raise SystemExit("The Cinematic renderer did not activate")
        if result["driving"]["metres"] < 100:
            raise SystemExit("The demo did not reach the 100 m street check")
    if not image:
        raise SystemExit("Missing driving image")
    subprocess.run(["/usr/bin/sips", "-s", "format", "png", str(out/"driving.jpg"),
                    "--out", str(out/"driving.png")], check=True)
if native:
    frames = result["driving"]["presentation"]
    if frames["nativeCount"] < 1 or frames["backgroundCount"] != 0 or frames["visibility"] != "visible":
        raise SystemExit("Expected an actual visible WebKit presentation with no QA ticks")
assert any(key.lower() == "w" and trusted for key, trusted in result["driving"]["keys"])
print("%s drove %.2f m on the ground and closed muted." %
      ("Bundled waterfront" if bundled else "Online wrapper", result["driving"]["metres"]))
PY
shasum -a 256 "$archive"
