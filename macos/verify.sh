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
info="$app/Contents/Info.plist"
exe="$app/Contents/MacOS/$(plutil -extract CFBundleExecutable raw "$info")"
site="$app/Contents/Resources/Game"
if [[ "$mode" == release || -e "$site" ]]; then
  for required in index.html release.json city-assets/tiles/sf/roads.json; do
    [[ -f "$site/$required" && -s "$site/$required" ]] || { echo "Incomplete static game: missing $required" >&2; exit 1; }
  done
  revision=$(plutil -extract revision raw "$site/release.json")
  [[ "$revision" =~ ^[a-f0-9]{40}$ ]] || { echo "Invalid bundled game revision." >&2; exit 1; }
  # (the list that newer games are compared with, macos/Update)
  [[ "$(plutil -extract revision raw "$app/Contents/Resources/game-files.json")" == "$revision" ]] || { echo "The list of the game's files is of another game." >&2; exit 1; }
fi
plutil -lint "$info"
if [[ "$mode" == release ]]; then
  [[ "$(plutil -extract FogCityUpdates raw "$info")" == https://fogcity.fun/ && "$(plutil -extract FogCityUpdateKeys raw "$info")" -ge 1 ]] ||
    { echo "This app would not get a newer game: see FogCityUpdates and FogCityUpdateKeys in its Info.plist." >&2; exit 1; }
fi
[[ "$(plutil -extract CFBundleIdentifier raw "$info")" == fun.fogcity.player ]]
[[ "$(plutil -extract LSMinimumSystemVersion raw "$info")" == 15.0 ]]
version=$(plutil -extract CFBundleShortVersionString raw "$info")
build=$(plutil -extract CFBundleVersion raw "$info")
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$build" =~ ^[0-9]+(\.[0-9]+){0,2}$ ]] || { echo "Invalid app version: $version ($build)" >&2; exit 1; }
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
# The sandbox grants nothing else: the two device grants let WebKit read a USB or wireless game controller.
allowed = {"com.apple.security.app-sandbox", "com.apple.security.network.client",
           "com.apple.security.device.usb", "com.apple.security.device.bluetooth"}
assert set(grants) <= allowed, sorted(set(grants) - allowed)
PY
if [[ "$mode" == release ]]; then
  grep -q '^Authority=Developer ID Application:' "$out/signature.txt"
  xcrun stapler validate "$app" > "$out/stapler.txt"
  spctl --assess --type execute --verbose=4 "$app" 2> "$out/gatekeeper.txt"
fi
/usr/bin/python3 -I - "$exe" "$out" "$mode" "$version ($build)" <<'PY'
import base64, json, os, subprocess, sys
from pathlib import Path
exe, out, mode, version = sys.argv[1], Path(sys.argv[2]), sys.argv[3], sys.argv[4]
native = mode == "release" or os.environ.get("FOG_CITY_COMPOSITOR_PROBE") == "1"
# FOG_CITY_FRONT=1: the QA window takes the keyboard for the run (about one minute), as a player's
# window does. Only then can the check prove that a key the game does not use plays no alert sound.
front = not native and os.environ.get("FOG_CITY_FRONT") == "1"
with (out/"smoke.stdout").open("w") as stdout, (out/"smoke.stderr").open("w") as stderr:
    flags = ["--system-frames"] if native else ["--front"] if front else []
    # FOG_CITY_LOOK=1: one minute more, in a window in front (it does not take the keyboard): four pictures and the time of each frame.
    # With it: FOG_CITY_NEW_SHADERS=1 (as on a player's first visit: macOS has none of the finished shaders), FOG_CITY_MENU_WAIT=10
    # (seconds in the menu before the drive), FOG_CITY_OPTIONS="a=1&b=2" (test options of the game's page).
    if os.environ.get("FOG_CITY_LOOK") == "1": flags.append("--look")
    if os.environ.get("FOG_CITY_NEW_SHADERS") == "1": flags.append("--new-shaders")
    if os.environ.get("FOG_CITY_MENU_WAIT"): flags.append("--menu-wait="+os.environ["FOG_CITY_MENU_WAIT"])
    if os.environ.get("FOG_CITY_OPTIONS"): flags.append("--page-options="+os.environ["FOG_CITY_OPTIONS"])
    # FOG_CITY_RACE=1: that minute is a race with all its cars. FOG_CITY_FILM=1: small pictures of the page from the launch on (film-*.jpg).
    if os.environ.get("FOG_CITY_RACE") == "1": flags.append("--race")
    if os.environ.get("FOG_CITY_FILM") == "1": flags.append("--film")
    subprocess.run([exe, "--smoke-test", "--capture-drive", *flags], stdout=stdout, stderr=stderr, timeout=340, check=True)
lines=(out/"smoke.stdout").read_text().splitlines()
if not lines:
    raise SystemExit("The app did not produce a smoke receipt")
result=json.loads(lines[-1])
image = result.pop("screenshotJPEG", None)
if image:
    (out/"driving.jpg").write_bytes(base64.b64decode(image, validate=True))
for shot in result.get("look", {}).get("pictures", []):
    (out/("look-%02d.jpg" % shot["second"])).write_bytes(base64.b64decode(shot.pop("jpeg"), validate=True))
opening = result.get("look", {}).get("opening", {})
if opening.get("first"): (out/"first.jpg").write_bytes(base64.b64decode(opening.pop("first"), validate=True))
for shot in opening.pop("film", None) or []:
    (out/("film-%05.1f.jpg" % shot["second"])).write_bytes(base64.b64decode(shot["jpeg"], validate=True))
(out/"smoke.json").write_text(json.dumps(result, indent=2)+"\n")
if not (result.get("pass") and result["driving"]["soundOff"] and result["driving"]["metres"] >= 1 and result["driving"]["grounded"]):
    raise SystemExit("Game verification failed; see "+str(out/"smoke.json"))
address = result["menu"]["url"]
if not all(switch in address for switch in ("mp=0", "board=0", "analytics=off")):
    raise SystemExit("Expected the check to start with the online services off: "+address)
if mode == "release" or (Path(exe).parents[1]/"Resources"/"Game").is_dir():
    if result["source"] != "bundled" or result["driving"]["httpResources"] != 0:
        raise SystemExit("Expected the embedded city with no HTTP resources")
if result.get("appVersion") != version:
    raise SystemExit("The app reports version %s; its Info.plist says %s" % (result.get("appVersion"), version))
if result["driving"].get("shell") != "mac" or result["driving"].get("macLink") not in ("none", "absent"):
    raise SystemExit("The game page did not get the app's additions; see "+str(out/"smoke.json"))
if front and result.get("unusedKeys", 0) < 1:
    raise SystemExit("The unused Q key did not come back to the game window, so the alert sound check proved nothing")
for line in result.get("pageErrors", []):
    print("Warning, the game page reported: "+line)
if native:
    frames = result["driving"]["presentation"]
    if frames["nativeCount"] < 1 or frames["backgroundCount"] != 0 or frames["visibility"] != "visible":
        raise SystemExit("Expected an actual visible WebKit presentation with no QA ticks")
assert any(key.lower() == "w" and trusted for key, trusted in result["driving"]["keys"])
if os.environ.get("FOG_CITY_RACE") != "1":  # (a race has no guns)
    assert result["gun"].get("id") in ("arc", "ray") and result["gun"]["shots"] >= 1, "The ray gun of the website did not come out and fire: %s" % result["gun"]
if result.get("look"):
    print("The opening: "+json.dumps(result["look"]["opening"]))
    print("The steps of the start: "+json.dumps(result.get("start", [])))
    print("One minute of play: "+json.dumps(result["look"]["frames"]))
print("Fog City %s: the full game started, drove %.2f m on the ground, and closed muted." % (version, result["driving"]["metres"]))
PY
shasum -a 256 "$archive"
