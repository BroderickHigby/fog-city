#!/usr/bin/env python3
"""Build fleet-v4: ten fleet-v3 car bodies with photoreal detail, beside fleet-v3.

fleet-v4 replaces a fleet-v3 body key by key, and only under eo-app's
`--fleet-v4` switch (off by default): the catalogue overlay this script writes,
native/eo-agents/data/fleet-v4.json, swaps a body's three LOD files for its
fleet-v4 ones. fleet-v3 itself and native/eo-agents/data/agents-js.json are
never touched.

Every body here was made by its `enhance_<body>.py` (on the body's fleet-v3
LOD0, in Blender, headless) and `build_lods.py` (LOD1 and LOD2 from that LOD0).
The authoring run of 2026-11-29/30 kept editing `common_parts.py` and
`build_lods.py` after it exported some bodies, so a body is one of two kinds:

  rebuilt  Built again here, headless, with the pinned Blender 4.5.3 LTS from the
           scripts in this folder; the digests recorded are the scripts that
           ran. The authoring run's own GLBs for these bodies are matched by the
           rebuild (see EQUIVALENCE).
  carried  The authoring run's GLBs, byte for byte, read from the commit that
           holds them (AUTHORING_COMMIT) and checked against the digests that
           run recorded. The scripts here no longer reproduce them (see
           EQUIVALENCE), and the script versions that did are not recoverable:
           the provenance records the digests the run recorded and says so.

Writes (from the repository root):
  public/assets/vehicles/fleet-v4/<body>-lod{0,1,2}.glb
  public/assets/vehicles/fleet-v4/fleet-v4.provenance.json
  native/eo-agents/data/fleet-v4.json

Usage:
  python3 scripts/assets/enhance-vehicles/build_fleet_v4.py --blender <Blender 4.5.3> [--staging DIR]
  python3 scripts/assets/enhance-vehicles/build_fleet_v4.py --check

`--check` builds nothing: it verifies the GLBs, the provenance and the overlay
against each other and against fleet-v3's source LOD0s, and exits 1 on drift.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
V3 = ROOT / "public" / "assets" / "vehicles" / "fleet-v3"
V4 = ROOT / "public" / "assets" / "vehicles" / "fleet-v4"
PROVENANCE = V4 / "fleet-v4.provenance.json"
OVERLAY = ROOT / "native" / "eo-agents" / "data" / "fleet-v4.json"

PINNED_BLENDER = "Blender 4.5.3"
# The commit holding the authoring run's GLBs and its fleet-v3 build report
# (branch backup/live-checkout-2026-11-30): the carried bodies' bytes and the
# digests that run recorded come from it.
AUTHORING_COMMIT = "606b0899"
AUTHORING_REPORT = "public/assets/vehicles/fleet-v3/build-report.json"

REBUILT = {
    # body: the scripts it runs, in order (enhance first; build_lods is shared)
    "coupe": ["enhance_coupe.py"],
    "compactSuv": ["enhance_compact_suv.py"],
    "patrolSuv": ["enhance_patrol_suv.py", "enhance_compact_suv.py"],
    "deliveryVan": ["enhance_delivery_van.py"],
}
CARRIED = {
    "sedan": ["enhance_sedan.py"],
    "sedanSport": ["enhance_sedan_sport.py"],
    "sedanLuxe": ["enhance_sedan_luxe.py"],
    "compactHatch": ["enhance_compact_hatch.py"],
    "compactHatchCross": ["enhance_compact_hatch_cross.py"],
    "compactHatchSport": ["enhance_compact_hatch_sport.py"],
}
SHARED = ["common_parts.py", "build_lods.py"]
# Read by build_lods.py, from main's scripts/assets.
UPSTREAM = ["scripts/assets/vehicle_mid_lod.py", "scripts/assets/export-skill-vehicle-lods.py"]

# Measured 2026-11-30 by comparing each LOD part by part (node names, materials,
# per-part triangle counts, and the largest distance from either part's
# vertices to the other's surface) between the authoring run's GLB and a
# rebuild from the scripts in this folder, with Blender 4.5.3 LTS and 5.3.0.
EQUIVALENCE = {
    "coupe": "rebuild matches the authoring run's: the same parts, materials and per-part triangle counts at LOD0, every LOD0 part within 2 mm (the wheel lips); LOD1 and LOD2 differ only in decimation (largest 6.3 cm on a brake disc at LOD1). With Blender 5.3.0 LOD2 is byte-identical and LOD0/LOD1 are within 2 mm",
    "compactSuv": "rebuild matches the authoring run's at LOD0 (the same parts, materials and per-part triangle counts, every part within 2 mm); LOD1 differs in decimation (6.3 cm on a brake disc); LOD2 is decimated by the newer build_lods.py, which keeps the B-pillar gloss and the rear valence (body within 14.6 cm)",
    "patrolSuv": "rebuild matches the authoring run's: LOD0 the same parts, materials and per-part triangle counts, every part within 1.8 mm; LOD1 and LOD2 differ only in decimation (largest 7.5 cm, the grille bars at LOD1). With Blender 5.3.0 all three LODs are byte-identical to the authoring run's",
    "deliveryVan": "rebuild matches the authoring run's: LOD0 geometry identical part for part (with Blender 5.3.0 byte-identical); LOD1 and LOD2 differ only in decimation (largest 5.9 cm, the rear bumper at LOD1)",
    "sedan": "not reproduced: rebuilt from the scripts here, the door handles lose their chrome inlays (4 parts) and are reshaped (344 to 216 triangles each), and the mirrors are rebuilt (housing 576 to 880 triangles); parts move up to 1.4 cm, +184 triangles at LOD0",
    "sedanSport": "not reproduced: rebuilt from the scripts here, the door handles and their chrome inlays are reshaped (344 to 216 and 84 to 68 triangles each) and the mirrors are rebuilt (housing 576 to 880 triangles); parts move up to 0.9 cm, +456 triangles at LOD0",
    "sedanLuxe": "not reproduced: rebuilt from the scripts here, the door handles and their chrome inlays are reshaped (344 to 216 and 84 to 68 triangles each) and the mirrors are rebuilt (housing 576 to 880 triangles); parts move up to 0.9 cm, +456 triangles at LOD0",
    "compactHatch": "not reproduced: rebuilt from the scripts here, the mirrors are rebuilt (housing 576 to 880 triangles) and the four wheel-arch liners move by up to 6.2 cm; +1,032 triangles at LOD0",
    "compactHatchCross": "not reproduced: rebuilt from the scripts here, the mirrors are rebuilt (housing 576 to 880 triangles) and the four wheel-arch liners move by up to 6.4 cm; +1,032 triangles at LOD0",
    "compactHatchSport": "not reproduced: rebuilt from the scripts here, the mirrors are rebuilt (housing 576 to 880 triangles) and the four wheel-arch liners move by up to 6.4 cm; +1,032 triangles at LOD0",
}

LICENCE = "Original work of this repository (Earth Online contributors): the fleet-v3 hand-built bodies, detailed by the scripts named here; no third-party geometry or pixels"
REFERENCES = ("Look-only concept images (front three-quarter, rear three-quarter and side views per body) made with an "
              "image generator in the authoring agent's workspace; not in the repository, and no pixel, trace or "
              "geometry from them is in the asset. No text- or image-to-3D generator was used: every part is built "
              "by Blender Python in the scripts named here")


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def file_sha(path: Path) -> str:
    return sha256(path.read_bytes())


def rel(path: Path) -> str:
    return path.resolve().relative_to(ROOT).as_posix()


def glb_facts(data: bytes) -> dict:
    """Triangles (per drawn node), node and material counts and the exporter of a GLB."""
    magic, version, total = struct.unpack_from("<4sII", data, 0)
    if magic != b"glTF" or version != 2 or total != len(data):
        raise ValueError("not a glTF 2.0 binary")
    jlen, jtype = struct.unpack_from("<II", data, 12)
    if jtype != 0x4E4F534A:
        raise ValueError("first chunk is not JSON")
    doc = json.loads(data[20:20 + jlen])
    acc = doc["accessors"]

    def tris(mesh: int) -> int:
        n = 0
        for p in doc["meshes"][mesh]["primitives"]:
            if p.get("mode", 4) != 4:
                continue
            n += (acc[p["indices"]]["count"] if "indices" in p else acc[p["attributes"]["POSITION"]]["count"]) // 3
        return n

    total_tris = 0
    stack = list(doc["scenes"][doc.get("scene", 0)]["nodes"])
    while stack:
        node = doc["nodes"][stack.pop()]
        if "mesh" in node:
            total_tris += tris(node["mesh"])
        stack.extend(node.get("children", []))
    return dict(triangles=total_tris, nodes=len(doc.get("nodes", [])), materials=len(doc.get("materials", [])),
                exporter=doc.get("asset", {}).get("generator", ""))


def git_show(rev: str, path: str) -> bytes | None:
    r = subprocess.run(["git", "-C", str(ROOT), "show", f"{rev}:{path}"], capture_output=True)
    return r.stdout if r.returncode == 0 else None


def authoring_report(previous: dict | None) -> dict:
    """The authoring run's per-body record (LOD digests and recorded recipe), from
    its commit, else from the provenance written before (the commit may be gone)."""
    raw = git_show(AUTHORING_COMMIT, AUTHORING_REPORT)
    if raw is not None:
        bodies = json.loads(raw)["bodies"]
        return {
            key: dict(
                lods=[dict(file=l["file"], sha256=l["sha256"], bytes=l["bytes"], triangles=l["triangles"]) for l in bodies[key]["lods"]],
                recordedRecipeSha256={k: v for k, v in bodies[key]["recipeSha256"].items() if "enhance-vehicles/" in k},
            )
            for key in list(REBUILT) + list(CARRIED)
        }
    if previous is None:
        raise SystemExit(f"commit {AUTHORING_COMMIT} is not in this clone and no earlier {rel(PROVENANCE)} records it")
    return {key: {k: v for k, v in b["authoringRun"].items() if k != "commit"} for key, b in previous["bodies"].items()}


def blender_version(blender: str) -> str:
    out = subprocess.run([blender, "--version"], capture_output=True, text=True, check=True).stdout
    first = out.strip().splitlines()[0].strip()
    if not first.startswith(PINNED_BLENDER):
        raise SystemExit(f"{blender} is {first!r}; the rebuilt bodies are built with {PINNED_BLENDER}")
    return first


def run_blender(blender: str, script: Path, args: list[str], log: Path, cwd: Path) -> None:
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1")
    with log.open("w") as f:
        r = subprocess.run([blender, "--background", "--factory-startup", "--python-exit-code", "1",
                            "--python", str(script), "--", *args], stdout=f, stderr=subprocess.STDOUT, cwd=cwd, env=env)
    if r.returncode != 0:
        raise SystemExit(f"{script.name} failed ({r.returncode}); see {log}")


def v3_record(key: str) -> dict:
    return json.loads((V3 / "build-report.json").read_text())["bodies"][key]


def recipe(key: str) -> dict:
    files = [HERE / s for s in REBUILT.get(key, CARRIED.get(key, []))] + [HERE / s for s in SHARED] + [ROOT / u for u in UPSTREAM]
    return {rel(p): file_sha(p) for p in files}


def build(blender: str, staging: Path) -> str:
    version = blender_version(blender)
    for key, scripts in REBUILT.items():
        src = V3 / f"{key}-lod0.glb"
        out = staging / key
        out.mkdir(parents=True, exist_ok=True)
        print(f"{key}: {scripts[0]} on {rel(src)}", flush=True)
        run_blender(blender, HERE / scripts[0], ["--src", str(src), "--out-dir", str(out)], out / "enhance.log", staging)
        run_blender(blender, HERE / "build_lods.py", ["--body", key, "--lod0", str(out / f"{key}-lod0.glb"), "--out-dir", str(out)],
                    out / "build_lods.log", staging)
        for k in range(3):
            shutil.copyfile(out / f"{key}-lod{k}.glb", V4 / f"{key}-lod{k}.glb")
    return version


def carry(authoring: dict) -> None:
    for key in CARRIED:
        for lod in authoring[key]["lods"]:
            dst = V4 / lod["file"]
            data = git_show(AUTHORING_COMMIT, f"public/assets/vehicles/fleet-v3/{lod['file']}")
            if data is None:
                if not dst.is_file():
                    raise SystemExit(f"{lod['file']}: commit {AUTHORING_COMMIT} is not in this clone and {rel(dst)} is missing")
                data = dst.read_bytes()
            if sha256(data) != lod["sha256"] or len(data) != lod["bytes"]:
                raise SystemExit(f"{lod['file']}: does not match the digest the authoring run recorded")
            dst.write_bytes(data)


def lod_record(path: Path) -> tuple[dict, dict]:
    data = path.read_bytes()
    facts = glb_facts(data)
    return dict(file=path.name, sha256=sha256(data), bytes=len(data), triangles=facts["triangles"]), facts


def manifests(blender: str | None, authoring: dict, previous: dict | None) -> tuple[dict, dict]:
    bodies, outputs, overlay = {}, {}, {}
    for key in list(REBUILT) + list(CARRIED):
        v3 = v3_record(key)
        src = V3 / f"{key}-lod0.glb"
        src_sha = file_sha(src)
        if src_sha != v3["lods"][0]["sha256"]:
            raise SystemExit(f"{rel(src)} does not match fleet-v3's build report")
        lods, facts = [], []
        for k in range(3):
            r, f = lod_record(V4 / f"{key}-lod{k}.glb")
            lods.append(r)
            facts.append(f)
        rebuilt = key in REBUILT
        exporters = sorted({f["exporter"] for f in facts})
        rec = dict(
            vehicleId=v3["vehicleId"], body=key, label=v3["label"], lengthM=v3["lengthM"], wheelRadiusM=v3["wheelRadiusM"],
            typeIds=v3["typeIds"], lods=lods,
            replaces=[dict(file=f"fleet-v3/{l['file']}", sha256=l["sha256"], bytes=l["bytes"], triangles=l["triangles"]) for l in v3["lods"]],
            build="rebuilt" if rebuilt else "carried",
            source=dict(file=rel(src), sha256=src_sha, bytes=src.stat().st_size,
                        method="fleet-v3's hand-built body (scripts/assets/export-skill-vehicle-lods.py), detailed by the enhance script below"),
            gltfExporter=exporters[0] if len(exporters) == 1 else exporters,
        )
        if rebuilt:
            if blender is None:
                blender = previous["bodies"][key]["blender"] if previous else None
            rec.update(
                blender=blender,
                recipeSha256=recipe(key),
                reproducible=True,
            )
        else:
            rec.update(
                blender="not recorded by the authoring run; its exporter string names Blender's glTF I/O " + rec["gltfExporter"].split()[-1],
                recordedRecipeSha256=authoring[key]["recordedRecipeSha256"],
                committedScriptSha256=recipe(key),
                reproducible=False,
                note=("The authoring run's GLBs, carried byte for byte from commit " + AUTHORING_COMMIT + ". Its recorded "
                      "common_parts.py and build_lods.py digests match no version that survives: both scripts were edited "
                      "after this body was exported, and the exact versions are not recoverable. Its enhance script is the "
                      "committed one (same digest)."),
            )
        rec.update(
            equivalence=EQUIVALENCE[key],
            authoringRun=dict(commit=AUTHORING_COMMIT, **authoring[key]),
            status="candidate; interaction and blind visual review required",
        )
        bodies[key] = rec
        overlay[key] = dict(lods=[dict(url=f"/assets/vehicles/fleet-v4/{l['file']}", sha256=l["sha256"], bytes=l["bytes"]) for l in lods])
        for k, l in enumerate(lods):
            outputs[f"assets/vehicles/fleet-v4/{l['file']}"] = dict(path=f"public/assets/vehicles/fleet-v4/{l['file']}", sha256=l["sha256"],
                                                                     bytes=l["bytes"], triangles=l["triangles"], body=key, lod=k, build=rec["build"])
    provenance = dict(
        schemaVersion=1,
        asset="fleet-v4",
        name="Fleet v4: ten fleet-v3 car bodies with photoreal detail",
        replaces="public/assets/vehicles/fleet-v3, body by body, only under eo-app --fleet-v4 (off by default)",
        licence=LICENCE,
        thirdPartyContent=False,
        sourcePixels="none",
        copyrightOwner="Earth Online contributors",
        references=REFERENCES,
        generator=rel(Path(__file__)),
        generatorSha256=file_sha(Path(__file__)),
        consumer="native/eo-agents/data/fleet-v4.json (eo-agents catalog `AgentsJs::apply_fleet_v4`); every GLB is SHA-256 checked at load",
        frame="lhd-v1, as fleet-v3: glTF +Y up, +X left, +Z toward the nose, metres, the ground at y = 0",
        bodies=bodies,
        outputs=dict(sorted(outputs.items())),
    )
    ov = dict(generated_by=rel(Path(__file__)), replaces="fleet-v3", vehicles=overlay)
    return provenance, ov


def write_json(path: Path, value: dict, indent: int) -> None:
    path.write_text(json.dumps(value, indent=indent) + "\n")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--blender", help=f"path to {PINNED_BLENDER} (rebuilds the rebuilt bodies)")
    ap.add_argument("--staging", type=Path, help="scratch folder for the Blender runs (default: a new temporary folder)")
    ap.add_argument("--check", action="store_true", help="verify only; build and write nothing")
    a = ap.parse_args()
    previous = json.loads(PROVENANCE.read_text()) if PROVENANCE.is_file() else None
    if a.check:
        if previous is None:
            print(f"{rel(PROVENANCE)} is missing")
            return 1
        authoring = {key: {k: v for k, v in b["authoringRun"].items() if k != "commit"} for key, b in previous["bodies"].items()}
        prov, ov = manifests(None, authoring, previous)
        prov["generatorSha256"] = previous["generatorSha256"]
        ok = prov == previous and ov == json.loads(OVERLAY.read_text())
        print("fleet-v4: " + ("in step" if ok else "DRIFT between the GLBs, the provenance and the overlay"))
        return 0 if ok else 1
    if not a.blender:
        ap.error("--blender is required to build (or pass --check)")
    authoring = authoring_report(previous)
    V4.mkdir(parents=True, exist_ok=True)
    staging = a.staging or Path(tempfile.mkdtemp(prefix="fleet-v4-"))
    staging.mkdir(parents=True, exist_ok=True)
    version = build(a.blender, staging)
    carry(authoring)
    prov, ov = manifests(version, authoring, previous)
    write_json(PROVENANCE, prov, 2)
    write_json(OVERLAY, ov, 1)
    print(f"wrote {rel(PROVENANCE)} and {rel(OVERLAY)}; Blender logs in {staging}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
