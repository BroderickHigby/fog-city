"""Run the Mac drive probe after verify.sh checks the archive and signature."""
import base64
import json
import math
import os
from pathlib import Path
import subprocess
import sys


def validate(result, mode, revision, native):
    if result.get("pass") is not True:
        raise ValueError(result.get("error") or "The game reported a failed drive")
    drive = result["driving"]
    if not (drive["soundOff"] and drive["grounded"] and drive["metres"] >= 1):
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


def verify(exe, out, mode, revision):
    native = mode != "local" or os.environ.get("FOG_CITY_COMPOSITOR_PROBE") == "1"
    flags = ["--system-frames"] if native else []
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
        validate(result, mode, revision, native)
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
    print("%s drove %.2f m on the ground and closed muted." %
          ("Bundled waterfront" if revision else "Online wrapper", result["driving"]["metres"]))


if __name__ == "__main__":
    try:
        verify(sys.argv[1], Path(sys.argv[2]), sys.argv[3], sys.argv[4])
    except Exception as error:
        sys.exit(f"Drive verification failed ({error}). See {sys.argv[2]}/smoke.json")
