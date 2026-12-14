#!/bin/bash
# App Store screenshots of the Mac app: the five scenes of macos/Sources/StoreShots.swift, each 2880 x 1800
# pixels (a 1440 x 900 point window on a Retina display). The window opens in front of the other windows
# for a few minutes; the keyboard stays with the app in use.
# The app carries the game built from this checkout (FOG_CITY_SITE_DIR): the screenshots draw at the
# screen's own resolution (?pixelRatio=device), which the public site may not have yet. On APFS the copy
# of the game inside the app is a clone, so it takes no extra disk space.
# A second argument takes only the scenes whose name holds it (for example "race").
set -euo pipefail
if [[ $# -lt 1 || $# -gt 2 ]]; then
  echo "Usage: FOG_CITY_SITE_DIR=BUILT_GAME macos/store-shots.sh EMPTY_OUTPUT_DIRECTORY [SCENE]" >&2
  exit 2
fi
: "${FOG_CITY_SITE_DIR:?Set FOG_CITY_SITE_DIR to the game built from this checkout (see macos/README.md)}"
root=$(cd "$(dirname "$0")/.." && pwd)
site=$(cd "$FOG_CITY_SITE_DIR" && pwd)
for required in index.html release.json city-assets/tiles/sf/roads.json; do
  [[ -s "$site/$required" ]] || { echo "Incomplete static game: missing $required" >&2; exit 1; }
done
mkdir -p "$1"
out=$(cd "$1" && pwd)
if [[ -n "$(ls -A "$out")" ]]; then echo "Output directory must be empty." >&2; exit 2; fi

# The app for this Mac only (one architecture, signed to run here), as macos/package.sh builds it.
app="$out/app/Fog City.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
xcrun swiftc -swift-version 5 -O -sdk "$(xcrun --sdk macosx --show-sdk-path)" -target "$(uname -m)-apple-macosx15.0" \
  "$root"/macos/Sources/*.swift -o "$app/Contents/MacOS/FogCity"
cp "$root/macos/Info.plist" "$app/Contents/Info.plist"
cp -cRp "$site/" "$app/Contents/Resources/Game/" 2>/dev/null || ditto "$site" "$app/Contents/Resources/Game"
codesign --force --options runtime --entitlements "$root/macos/FogCity.entitlements" --sign - "$app"

/usr/bin/python3 -I - "$app/Contents/MacOS/FogCity" "$out" ${2:+"--store-shot=$2"} <<'PY'
import json, re, shutil, subprocess, sys
from pathlib import Path
exe, out, extra = sys.argv[1], Path(sys.argv[2]), sys.argv[3:]
with (out/"store-shots.log").open("w") as log:
    try:
        subprocess.run([exe, "--store-shots", *extra], stdout=log, stderr=subprocess.STDOUT, timeout=3600)
    except subprocess.TimeoutExpired:
        raise SystemExit("The screenshots did not finish in an hour; see "+str(out/"store-shots.log"))
text = (out/"store-shots.log").read_text(errors="replace")
finished = re.findall(r"FogCityShots: finished (.+)", text)
if not finished:
    raise SystemExit("The app did not finish the screenshots; see "+str(out/"store-shots.log"))
folder = Path(finished[-1].strip())
for item in folder.iterdir():
    shutil.copy(item, out/item.name)
result = json.loads((out/"store-shots.json").read_text())

# The sizes App Store Connect accepts for a Mac app (16:10).
accepted = {(2880, 1800), (2560, 1600), (1440, 900), (1280, 800)}
problems = []
for shot in result.get("shots", []):
    if not shot.get("pass"):
        problems.append("%s: %s" % (shot.get("name"), shot.get("error")))
        continue
    report = subprocess.run(["sips", "-g", "pixelWidth", "-g", "pixelHeight", "-g", "hasAlpha", str(out/shot["file"])],
                            capture_output=True, text=True, check=True).stdout
    width = int(re.search(r"pixelWidth: (\d+)", report)[1])
    height = int(re.search(r"pixelHeight: (\d+)", report)[1])
    if (width, height) not in accepted:
        problems.append("%s is %dx%d, not a Mac size App Store Connect accepts (the window may not fit the screen)" % (shot["file"], width, height))
    if "hasAlpha: yes" in report:
        problems.append("%s has an alpha channel" % shot["file"])
    print("%s: %dx%d" % (shot["file"], width, height))
if problems:
    raise SystemExit("\n".join(problems))
print("All %d screenshots are ready for App Store Connect in %s" % (len(result.get("shots", [])), out))
PY
