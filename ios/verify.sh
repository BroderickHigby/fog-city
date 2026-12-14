#!/bin/bash
# Build the full-game app for a simulator, run its built-in check there and keep the evidence.
# The check opens the real game, takes the wheel and drives. No Simulator window is needed.
set -euo pipefail
if [[ $# -lt 1 || $# -gt 2 ]]; then
  echo "Usage: [FOG_CITY_SITE_DIR=BUILT_GAME] ios/verify.sh EMPTY_EVIDENCE_DIRECTORY [SIMULATOR_NAME]" >&2
  exit 2
fi
root=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$1"
out=$(cd "$1" && pwd)
if [[ -n "$(ls -A "$out")" ]]; then echo "Evidence directory must be empty." >&2; exit 2; fi
bundle=fun.fogcity.player

# The named simulator, or the first iPhone of the newest installed iOS.
read -r udid state name < <(xcrun simctl list devices available -j | /usr/bin/python3 -I -c '
import json, re, sys
want = sys.argv[1]
found = []
for runtime, devices in json.load(sys.stdin)["devices"].items():
    version = re.search(r"iOS-(\d+)-(\d+)", runtime)
    if not version: continue
    for device in devices:
        if want and device["name"] != want: continue
        if not want and not device["name"].startswith("iPhone"): continue
        found.append((int(version[1]), int(version[2]), device))
if not found: sys.exit("No such simulator: " + (want or "any iPhone"))
device = max(found, key=lambda entry: entry[:2])[2]
print(device["udid"], device["state"].replace(" ", "-"), device["name"])
' "${2:-}")
echo "Simulator: $name ($udid)"

if ! grep -q 'FogCityGame' "$root/ios/FogCity.xcodeproj/project.pbxproj"; then
  echo "ios/FogCity.xcodeproj has no FogCityGame target yet. Run: xcodegen generate --spec ios/project.yml" >&2
  exit 1
fi
settings=()
if [[ -n "${FOG_CITY_SITE_DIR:-}" ]]; then
  settings+=("FOG_CITY_SITE_DIR=$(cd "$FOG_CITY_SITE_DIR" && pwd)")
fi
if ! xcodebuild -project "$root/ios/FogCity.xcodeproj" -scheme FogCityGame -configuration Debug \
    -destination "platform=iOS Simulator,id=$udid" -derivedDataPath "$out/build" \
    ${settings[@]+"${settings[@]}"} build > "$out/build.log" 2>&1; then
  tail -40 "$out/build.log" >&2
  echo "The build failed; see $out/build.log" >&2
  exit 1
fi
app="$out/build/Build/Products/Debug-iphonesimulator/FogCityGame.app"
[[ -d "$app" ]] || { echo "No app at $app" >&2; exit 1; }
plutil -convert json -o "$out/info.json" "$app/Info.plist"

if ! xcrun simctl bootstatus "$udid" -b > "$out/boot.log" 2>&1; then
  echo "The simulator did not boot; see $out/boot.log" >&2
  exit 1
fi
stop_simulator() { if [[ "$state" != Booted ]]; then xcrun simctl shutdown "$udid" > /dev/null 2>&1 || true; fi; }
trap stop_simulator EXIT
xcrun simctl terminate "$udid" "$bundle" > /dev/null 2>&1 || true
xcrun simctl uninstall "$udid" "$bundle" > /dev/null 2>&1 || true
xcrun simctl install "$udid" "$app"

/usr/bin/python3 -I - "$udid" "$bundle" "$out" "$app" <<'PY'
import json, shutil, subprocess, sys
from pathlib import Path
udid, bundle, out, app = sys.argv[1], sys.argv[2], Path(sys.argv[3]), Path(sys.argv[4])
info = json.loads((out/"info.json").read_text())
version = "%s (%s)" % (info["CFBundleShortVersionString"], info["CFBundleVersion"])
assert info["CFBundleIdentifier"] == bundle, info["CFBundleIdentifier"]
assert info["CFBundleDisplayName"] == "Fog City", info["CFBundleDisplayName"]
key = "UISupportedInterfaceOrientations"
landscape = {"UIInterfaceOrientationLandscapeLeft", "UIInterfaceOrientationLandscapeRight"}
phone = info.get(key+"~iphone", info.get(key, []))
pad = info.get(key+"~ipad", info.get(key, []))
assert set(phone) == landscape, ("iPhone must allow both landscape directions only", phone)
assert set(pad) == landscape | {"UIInterfaceOrientationPortrait", "UIInterfaceOrientationPortraitUpsideDown"}, ("iPad must allow all orientations", pad)
bundled = (app/"Game"/"index.html").is_file()
with (out/"smoke.log").open("w") as log:
    try:
        # The check ends the app itself; the time limit covers a run that hangs.
        subprocess.run(["xcrun", "simctl", "launch", "--console-pty", udid, bundle, "--smoke-test"],
                       stdout=log, stderr=subprocess.STDOUT, timeout=400)
    except subprocess.TimeoutExpired:
        subprocess.run(["xcrun", "simctl", "terminate", udid, bundle])
        raise SystemExit("The check did not finish in 400 s; see "+str(out/"smoke.log"))
data = Path(subprocess.run(["xcrun", "simctl", "get_app_container", udid, bundle, "data"],
                           capture_output=True, text=True, check=True).stdout.strip())
receipt = data/"Documents"/"smoke.json"
if not receipt.is_file():
    raise SystemExit("The app wrote no receipt; see "+str(out/"smoke.log"))
shutil.copy(receipt, out/"smoke.json")
for picture in ("driving.jpg", "failure.jpg"):
    if (data/"Documents"/picture).is_file():
        shutil.copy(data/"Documents"/picture, out/picture)
result = json.loads(receipt.read_text())
if not result.get("pass"):
    raise SystemExit("Game verification failed at stage %s: %s; see %s" % (result.get("stage"), result.get("error"), out/"smoke.json"))
drive = result["driving"]
if result["device"].startswith("iPhone"):
    menu = result["menu"]
    if menu["canvasWidth"] <= menu["canvasHeight"] or drive["viewport"][0] <= drive["viewport"][1]:
        raise SystemExit("Expected landscape at the iPhone menu and while driving. See "+str(out/"smoke.json"))
if not (drive["soundOff"] and drive["metres"] >= 1 and drive["grounded"]):
    raise SystemExit("Game verification failed; see "+str(out/"smoke.json"))
if result.get("appVersion") != version:
    raise SystemExit("The app reports version %s; its Info.plist says %s" % (result.get("appVersion"), version))
if drive.get("shell") != "ios" or drive.get("macLink") not in ("none", "absent") or "user-scalable=no" not in drive.get("scalable", ""):
    raise SystemExit("The game page did not get the app's additions; see "+str(out/"smoke.json"))
address = result["menu"]["url"]
if not all(switch in address for switch in ("mp=0", "board=0", "analytics=off")):
    raise SystemExit("Expected the check to start with the online services off: "+address)
if bundled:
    if result["source"] != "bundled" or drive["httpResources"] != 0:
        raise SystemExit("Expected the embedded city with no HTTP resources")
elif result["source"] != "online":
    raise SystemExit("Expected the online game")
for line in result.get("pageErrors", []):
    print("Warning, the game page reported: "+line)
print("Fog City %s for iPhone and iPad (%s game): the menu was ready in %.1f s, then the game drove %.2f m on the ground, muted." % (
    version, result["source"], result["menuSeconds"], drive["metres"]))
PY
