"""Run the Mac drive probe after verify.sh checks the archive and signature."""
import base64
import json
import math
import os
from pathlib import Path
import subprocess
import sys
from urllib.parse import parse_qs, urlsplit


def validate(result, mode, revision, native, front, version):
    if result.get("pass") is not True:
        raise ValueError(result.get("error") or "The game reported a failed drive")
    drive = result["driving"]
    if result.get("appVersion") != version:
        raise ValueError("The app reports version %s, expected %s" % (result.get("appVersion"), version))
    query = parse_qs(urlsplit(result["menu"]["url"]).query, keep_blank_values=True)
    if any(query.get(name) != [value] for name, value in (("mp", "0"), ("board", "0"), ("analytics", "off"))):
        raise ValueError("The check must start with online services off")
    if drive.get("shell") != "mac" or drive.get("macLink") not in ("none", "absent"):
        raise ValueError("The game page did not get the Mac app's additions")
    if front and result.get("unusedKeys", 0) < 1:
        raise ValueError("The unused Q key did not come back to the game window")
    gun = result.get("gun", {})
    if gun.get("id") != "arc" or gun.get("shots", 0) < 1:
        raise ValueError("The ray gun did not come out and fire")
    if not (drive["soundOff"] and drive["grounded"] and math.isfinite(drive["metres"]) and drive["metres"] >= 1):
        raise ValueError("Expected a muted, grounded drive")
    if not any(key.lower() == "w" and trusted for key, trusted in drive["keys"]):
        raise ValueError("Missing trusted W input")
    if native:
        frames = drive["presentation"]
        if not (frames["nativeCount"] > 0 and frames["backgroundCount"] == 0 and frames["visibility"] == "visible"):
            raise ValueError("Expected a visible WebKit presentation with no QA ticks")
    if mode == "local" and not revision:
        return  # The optional website wrapper has no bundled city.
    if not revision or result["source"] != "bundled" or drive["httpResources"] != 0:
        raise ValueError("Expected the embedded city with no HTTP resources")
    street = result["street"]
    if not (street["vehicle"] == "taxi" and street["tiles"] > 0
            and street["ferry"] in ("preview", "detail") and street["missing"] == []
            and street["pedestrians"] > 0 and street["vehicles"] > 0
            and street["nearbyPedestrians"] > 0 and street["nearbyVehicles"] > 0
            and street["httpResources"] == 0):
        raise ValueError("Expected a populated offline waterfront with nearby pedestrians and cars")
    if mode == "demo":
        if street["revision"] != revision:
            raise ValueError("The rendered revision differs from the verified bundle")
        if street["quality"] != "cinema" or street["cinematic"] is not True:
            raise ValueError("The Cinematic renderer did not activate")
        if not all(math.isfinite(s["metres"]) and s["metres"] >= 100 for s in (drive, street)):
            raise ValueError("Expected at least 100 m at both drive and street capture")


def verify(exe, out, mode, revision, version):
    native = mode != "local" or os.environ.get("FOG_CITY_COMPOSITOR_PROBE") == "1"
    # The local front window receives an unclaimed Q key. Native presentation uses a non-key window.
    front = not native and os.environ.get("FOG_CITY_FRONT") == "1"
    flags = ["--system-frames"] if native else ["--front"] if front else []
    if os.environ.get("FOG_CITY_LOOK") == "1":
        flags.append("--look")
    if mode == "demo":
        flags.append("--cinematic")
    result = {}
    passed = False
    try:
        with (out/"smoke.stdout").open("w") as stdout, (out/"smoke.stderr").open("w") as stderr:
            subprocess.run([exe, "--smoke-test", "--capture-drive", *flags], stdout=stdout, stderr=stderr,
                           timeout=340, check=True)
        lines = (out/"smoke.stdout").read_text().splitlines()
        if not lines:
            raise ValueError("The app did not produce a smoke receipt")
        raw = json.loads(lines[-1])
        if not isinstance(raw, dict):
            raise ValueError("Expected a JSON object from the app")
        result = raw
        image = result.pop("screenshotJPEG", None)
        if image:
            (out/"driving.jpg").write_bytes(base64.b64decode(image, validate=True))
        for shot in result.get("look", {}).get("pictures", []):
            (out/("look-%02d.jpg" % shot["second"])).write_bytes(base64.b64decode(shot.pop("jpeg"), validate=True))
        for line in result.get("pageErrors", []):
            print("Warning, the game page reported: " + line)
        validate(result, mode, revision, native, front, version)
        if revision:
            if not image:
                raise ValueError("Missing driving image")
            subprocess.run(["/usr/bin/sips", "-s", "format", "png", str(out/"driving.jpg"),
                            "--out", str(out/"driving.png")], check=True)
    except Exception as error:
        result["verificationError"] = str(error)
        raise
    else:
        passed = True
    finally:
        # Keep the app's unmodified report in smoke.stdout. Only the verifier owns the final verdict.
        result.update({"pass": passed, "mode": mode, "revision": revision or None})
        (out/"smoke.json").write_text(json.dumps(result, indent=2)+"\n")
    if result.get("look"):
        print("One minute of play: " + json.dumps(result["look"]["frames"]))
    print("Fog City %s: %s drove %.2f m on the ground and closed muted." %
          (version, "Bundled waterfront" if revision else "Online wrapper", result["driving"]["metres"]))


if __name__ == "__main__":
    try:
        verify(sys.argv[1], Path(sys.argv[2]), sys.argv[3], sys.argv[4], sys.argv[5])
    except Exception as error:
        sys.exit(f"Drive verification failed ({error}). See {sys.argv[2]}/smoke.json")
