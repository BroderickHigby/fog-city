#!/bin/bash
# App Store screenshots of the full game in a simulator: the five scenes of macos/Sources/StoreShots.swift,
# in landscape, at the simulator's own resolution. Run it once for each display size that App Store
# Connect asks for, for example:
#   FOG_CITY_SITE_DIR=dist/waterfront ios/store-shots.sh shots/iphone-large "iPhone 17 Pro Max"
#   FOG_CITY_SITE_DIR=dist/waterfront ios/store-shots.sh shots/iphone-medium "iPhone 17 Pro"
#   FOG_CITY_SITE_DIR=dist/waterfront ios/store-shots.sh shots/ipad "iPad Pro 13-inch (M5)"
# The app carries the game built from this checkout (FOG_CITY_SITE_DIR): the screenshots draw at the
# screen's own resolution (?pixelRatio=device), which the public site may not have yet.
# A fourth argument takes only the scenes whose name holds it (for example "race").
set -euo pipefail
if [[ $# -lt 2 || $# -gt 3 ]]; then
  echo "Usage: FOG_CITY_SITE_DIR=BUILT_GAME ios/store-shots.sh EMPTY_OUTPUT_DIRECTORY SIMULATOR_NAME [SCENE]" >&2
  exit 2
fi
: "${FOG_CITY_SITE_DIR:?Set FOG_CITY_SITE_DIR to the game built from this checkout (see ios/README.md)}"
root=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "$1"
out=$(cd "$1" && pwd)
if [[ -n "$(ls -A "$out")" ]]; then echo "Output directory must be empty." >&2; exit 2; fi
bundle=fun.fogcity.player

read -r udid state name < <(xcrun simctl list devices available -j | /usr/bin/python3 -I -c '
import json, re, sys
want = sys.argv[1]
found, names = [], set()
for runtime, devices in json.load(sys.stdin)["devices"].items():
    version = re.search(r"iOS-(\d+)-(\d+)", runtime)
    if not version: continue
    for device in devices:
        names.add(device["name"])
        if device["name"] == want:
            found.append((int(version[1]), int(version[2]), device))
if not found:
    sys.exit("No simulator named %r. Available: %s. Or make one: xcrun simctl create %r %r"
             % (want, ", ".join(sorted(names)), want, want))
device = max(found, key=lambda entry: entry[:2])[2]
print(device["udid"], device["state"].replace(" ", "-"), device["name"])
' "$2")
echo "Simulator: $name ($udid)"

if ! xcodebuild -project "$root/ios/FogCity.xcodeproj" -scheme FogCityGame -configuration Debug \
    -destination "platform=iOS Simulator,id=$udid" -derivedDataPath "$out/build" \
    "FOG_CITY_SITE_DIR=$(cd "$FOG_CITY_SITE_DIR" && pwd)" build > "$out/build.log" 2>&1; then
  tail -40 "$out/build.log" >&2
  echo "The build failed; see $out/build.log" >&2
  exit 1
fi
app="$out/build/Build/Products/Debug-iphonesimulator/FogCityGame.app"
[[ -f "$app/Game/index.html" ]] || { echo "The app does not carry the game: $app" >&2; exit 1; }

if ! xcrun simctl bootstatus "$udid" -b > "$out/boot.log" 2>&1; then
  echo "The simulator did not boot; see $out/boot.log" >&2
  exit 1
fi
stop_simulator() { if [[ "$state" != Booted ]]; then xcrun simctl shutdown "$udid" > /dev/null 2>&1 || true; fi; }
trap stop_simulator EXIT
xcrun simctl terminate "$udid" "$bundle" > /dev/null 2>&1 || true
xcrun simctl uninstall "$udid" "$bundle" > /dev/null 2>&1 || true
xcrun simctl install "$udid" "$app"

/usr/bin/python3 -I - "$udid" "$bundle" "$out" ${3:+"--store-shot=$3"} <<'PY'
import json, re, shutil, subprocess, sys, time
from pathlib import Path
udid, bundle, out, extra = sys.argv[1], sys.argv[2], Path(sys.argv[3]), sys.argv[4:]
(out/"simulator").mkdir()
deadline = time.time() + 3600
with (out/"store-shots.log").open("w") as log:
    # --console-pty: the app's lines arrive as it prints them.
    run = subprocess.Popen(["xcrun", "simctl", "launch", "--console-pty", udid, bundle, "--store-shots", *extra],
                           stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
    for line in run.stdout:
        log.write(line)
        log.flush()
        saved = re.search(r"FogCityShots: saved (\S+\.png)", line)
        if saved:
            # The app holds the game still for 4 s after this line. The simulator's own screenshot is a
            # second copy, in the display's portrait orientation, in case WebKit's picture lacks the 3D view.
            subprocess.run(["xcrun", "simctl", "io", udid, "screenshot", str(out/"simulator"/saved[1])],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            print("Saved", saved[1])
        elif "FogCityShots:" in line and "failed" in line:
            print(line.strip())
        if time.time() > deadline:
            subprocess.run(["xcrun", "simctl", "terminate", udid, bundle])
            raise SystemExit("The screenshots did not finish in an hour; see "+str(out/"store-shots.log"))
    run.wait()
data = Path(subprocess.run(["xcrun", "simctl", "get_app_container", udid, bundle, "data"],
                           capture_output=True, text=True, check=True).stdout.strip())
folder = data/"Documents"/"store-shots"
receipt = folder/"store-shots.json"
if not receipt.is_file():
    raise SystemExit("The app wrote no screenshot receipt; see "+str(out/"store-shots.log"))
for item in folder.iterdir():
    shutil.copy(item, out/item.name)
result = json.loads(receipt.read_text())

# The sizes App Store Connect accepts (App Store Connect Help, screenshot specifications).
accepted = {
    (2868, 1320): "iPhone, Dynamic Island, large display", (2796, 1290): "iPhone, Dynamic Island, large display",
    (2736, 1260): "iPhone, Dynamic Island, large display",
    (2778, 1284): "iPhone, Face ID, large display", (2688, 1242): "iPhone, Face ID, large display",
    (2622, 1206): "iPhone, Dynamic Island, medium display", (2556, 1179): "iPhone, Dynamic Island, medium display",
    (2752, 2064): "iPad 13-inch display", (2732, 2048): "iPad 13-inch display",
    # iPad in portrait: iPadOS refuses the app's turn to landscape in its windowed mode.
    (2064, 2752): "iPad 13-inch display, portrait", (2048, 2732): "iPad 13-inch display, portrait",
}
def facts(path):
    report = subprocess.run(["sips", "-g", "pixelWidth", "-g", "pixelHeight", "-g", "hasAlpha", str(path)],
                            capture_output=True, text=True, check=True).stdout
    width = int(re.search(r"pixelWidth: (\d+)", report)[1])
    height = int(re.search(r"pixelHeight: (\d+)", report)[1])
    return width, height, "hasAlpha: yes" in report
problems = []
for shot in result.get("shots", []):
    if not shot.get("pass"):
        problems.append("%s: %s" % (shot.get("name"), shot.get("error")))
        continue
    width, height, alpha = facts(out/shot["file"])
    kind = accepted.get((width, height))
    if not kind: problems.append("%s is %dx%d, not a size App Store Connect accepts" % (shot["file"], width, height))
    if alpha: problems.append("%s has an alpha channel" % shot["file"])
    print("%s: %dx%d%s" % (shot["file"], width, height, ", " + kind if kind else ""))
if problems:
    raise SystemExit("\n".join(problems))
print("All %d screenshots are ready for App Store Connect in %s" % (len(result.get("shots", [])), out))
PY
