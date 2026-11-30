#!/usr/bin/env python3
"""Deterministic master orchestrator and supermarket stocking planner for the
AAA UV0-textured modular Bay Market supermarket (182 2nd Street, SF building ID 79377222).

Orchestrates headless Blender & texture generators across:
  1. `build_market_shell.py`              -> `bay-market-shell.glb` (+ 5 UV0 PBR texture sets)
  2. `build_market_signage_doors.py`      -> `door-left.glb`, `door-right.glb`,
                                             `parts/storefront-sign.glb`,
                                             `parts/ceiling-troffer.glb`,
                                             `parts/department-sign.glb`
  3. `build_market_fixtures.py`           -> `parts/produce-island.glb`,
                                             `parts/cooler-bay.glb`,
                                             `parts/deli-counter.glb`,
                                             `parts/gondola-aisle.glb`,
                                             `parts/gondola-endcap.glb`,
                                             `parts/checkout-lane.glb`,
                                             `parts/cart-corral.glb`,
                                             `parts/shopping-cart.glb`
  4. `assets/drinks/`                     -> 10 standalone beverage & dairy hero GLBs + PBR PNGs
  5. `assets/pantry/`                     -> 16 standalone dry-goods & pantry hero GLBs + PBR PNGs
  6. `assets/fresh/`                      -> 8 standalone fresh produce, bakery & deli hero GLBs + PBR PNGs

Then validates EVERY exported GLB and EVERY 512x512 RGBA8 PBR PNG (glTF 2.0 header,
zero embedded images, `TEXCOORD_0` on every primitive of every textured GLB, exact
material-name match for every `textures[]` entry, exact PNG dimensions/format/SHA-256,
zero forbidden interior material names, exact bounds containment inside Bay Market's
25 collision boxes, and >= 0.35 m XZ clearance against all 42 Smart-Object interaction
anchors), generates realistic lived-in shelf stocking placements across the entire store,
and writes `public/assets/buildings/supermarket/bay-market.provenance.json`.

Usage:
  python3 scripts/blender-buildings/supermarket/build_all.py
  python3 scripts/blender-buildings/supermarket/build_all.py --only validate
  python3 scripts/blender-buildings/supermarket/build_all.py --blender "$BLENDER"
  python3 scripts/blender-buildings/supermarket/build_all.py --validate-only
  python3 scripts/blender-buildings/supermarket/build_all.py --only shell,signage,fixtures,validate
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random
import shutil
import subprocess
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any, Sequence

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import market_common as mc  # noqa: E402
import market_fonts as mf  # noqa: E402


SHELL_PARTS = ("storefront-sign", "ceiling-troffer", "department-sign")
FIXTURE_PARTS = (
    "produce-island",
    "cooler-bay",
    "deli-counter",
    "gondola-aisle",
    "gondola-endcap",
    "checkout-lane",
    "cart-corral",
    "shopping-cart",
)
ALL_FIXTURE_PARTS = SHELL_PARTS + FIXTURE_PARTS

GOODS_CATEGORIES = ("drinks", "pantry", "fresh")

# Expected 34 standalone AAA hero grocery SKUs (10 drinks + 16 pantry + 8 fresh)
EXPECTED_GOODS_SKUS: dict[str, tuple[str, ...]] = {
    "drinks": (
        "water-bottle-500ml",
        "sparkling-glass-750ml",
        "soda-can-citrus",
        "soda-can-cola",
        "soda-can-berry",
        "milk-jug-halfgal",
        "oat-carton-original",
        "oj-carton-fresh",
        "kombucha-480ml",
        "yogurt-cup",
    ),
    "pantry": (
        "cereal-granola",
        "cereal-oat-loops",
        "cereal-crunch-flakes",
        "cereal-berry-clusters",
        "pasta-rigatoni",
        "pasta-spaghetti",
        "sauce-marinara",
        "sauce-pesto",
        "olive-oil-bottle",
        "coffee-mission",
        "coffee-fog-city",
        "coffee-pacific",
        "soup-tomato",
        "soup-chowder",
        "chips-sea-salt",
        "chips-tortilla",
    ),
    "fresh": (
        "crate-apples",
        "crate-citrus",
        "crate-avocados-peppers",
        "crate-bananas-greens",
        "bakery-sourdough-display",
        "bakery-croissant-tray",
        "deli-cheese-platter",
        "deli-charcuterie-pan",
    ),
}

# Collision boxes allowed for stocked goods (fixture zones 12..24)
STOCKING_COLLISION_BOXES: list[int] = [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24]

MIN_SMART_OBJECT_CLEARANCE_M = 0.35
BOX_CONTAINMENT_TOLERANCE_M = 0.035

# Canonical fallback placement surfaces matching `market-arch` (#18)
DEFAULT_PLACEMENT_SURFACES: dict[str, dict[str, Any]] = {
    "cooler-bay": {
        "door_glass_z": 0.548,
        "left_bay_x": [-0.75, -0.06],
        "right_bay_x": [0.06, 0.75],
        "shelves": [
            {"tier": 0, "y_top": 0.24, "z_range": [-0.46, 0.43], "headroom_m": 0.362},
            {"tier": 1, "y_top": 0.62, "z_range": [-0.46, 0.43], "headroom_m": 0.362},
            {"tier": 2, "y_top": 1.00, "z_range": [-0.46, 0.43], "headroom_m": 0.362},
            {"tier": 3, "y_top": 1.38, "z_range": [-0.46, 0.43], "headroom_m": 0.362},
            {"tier": 4, "y_top": 1.76, "z_range": [-0.46, 0.43], "headroom_m": 0.375},
        ],
    },
    "gondola-aisle": {
        "shelves": [
            {"tier": 0, "y_top": 0.14, "x_abs_range": [0.045, 0.445], "z_range": [-1.17, 1.17], "headroom_m": 0.358},
            {"tier": 1, "y_top": 0.52, "x_abs_range": [0.045, 0.435], "z_range": [-1.17, 1.17], "headroom_m": 0.358},
            {"tier": 2, "y_top": 0.90, "x_abs_range": [0.045, 0.415], "z_range": [-1.17, 1.17], "headroom_m": 0.348},
            {"tier": 3, "y_top": 1.27, "x_abs_range": [0.045, 0.395], "z_range": [-1.17, 1.17], "headroom_m": 0.318},
            {"tier": 4, "y_top": 1.61, "x_abs_range": [0.045, 0.375], "z_range": [-1.17, 1.17], "headroom_m": 0.340},
        ],
    },
    "gondola-endcap": {
        "shelves": [
            {"tier": 0, "y_top": 0.15, "x_range": [-0.42, 0.42], "z_range": [-0.19, 0.21], "headroom_m": 0.378},
            {"tier": 1, "y_top": 0.55, "x_range": [-0.42, 0.42], "z_range": [-0.19, 0.20], "headroom_m": 0.378},
            {"tier": 2, "y_top": 0.95, "x_range": [-0.42, 0.42], "z_range": [-0.19, 0.18], "headroom_m": 0.378},
            {"tier": 3, "y_top": 1.35, "x_range": [-0.42, 0.42], "z_range": [-0.19, 0.16], "headroom_m": 0.380},
        ],
    },
    "produce-island": {
        "decks": [
            {"name": "outer_neg_z", "y_top": 0.78, "x_range": [-1.20, 1.20], "z_range": [-0.62, -0.17], "z_center": -0.395},
            {"name": "outer_pos_z", "y_top": 0.78, "x_range": [-1.20, 1.20], "z_range": [0.17, 0.62], "z_center": 0.395},
            {"name": "center_tier", "y_top": 0.92, "x_range": [-1.14, 1.14], "z_range": [-0.14, 0.14], "z_center": 0.0},
        ],
    },
    "deli-counter": {
        "decks": [
            {"name": "chilled_stainless_deck", "y_top": 0.94, "x_range": [-1.42, -0.62], "z_range": [-3.46, 3.46]},
            {"name": "floating_glass_shelf", "y_top": 1.18, "x_range": [-1.26, -0.68], "z_range": [-3.42, 3.42]},
            {"name": "rear_butcher_block", "y_top": 0.955, "x_range": [0.74, 1.46], "z_range": [-3.48, -0.45]},
            {"name": "rear_bread_shelf_lo", "y_top": 1.42, "x_range": [1.10, 1.47], "z_range": [-3.42, -1.38]},
            {"name": "rear_bread_shelf_hi", "y_top": 1.76, "x_range": [1.10, 1.47], "z_range": [-3.42, -1.38]},
        ],
    },
    "checkout-lane": {
        "conveyor_top_y": 0.952,
        "conveyor_xz": {"x_range": [-0.38, 0.22], "z_range": [0.02, 1.38]},
        "impulse_rack_shelves": [
            {"tier": 0, "y_top": 0.28, "x_range": [0.415, 0.56], "z_range": [0.20, 1.32], "headroom_m": 0.26},
            {"tier": 1, "y_top": 0.56, "x_range": [0.415, 0.56], "z_range": [0.20, 1.32], "headroom_m": 0.26},
            {"tier": 2, "y_top": 0.84, "x_range": [0.415, 0.56], "z_range": [0.20, 1.32], "headroom_m": 0.24},
            {"tier": 3, "y_top": 1.10, "x_range": [0.415, 0.56], "z_range": [0.20, 1.32], "headroom_m": 0.30},
        ],
    },
}


# ==============================================================================
# Subprocess Runners (Blender + Python Texture Generators)
# ==============================================================================

def find_blender(explicit: str | None = None) -> Path:
    """Resolve the Blender binary via --blender, $BLENDER or `blender` on PATH (no fixed install path)."""
    candidates: list[Path] = []
    if explicit:
        candidates.append(Path(explicit))
    env_val = os.environ.get("BLENDER")
    if env_val:
        candidates.append(Path(env_val))
    which_val = shutil.which("blender")
    if which_val:
        candidates.append(Path(which_val))

    for cand in candidates:
        if cand.is_file() and os.access(cand, os.X_OK):
            return cand
    searched = ", ".join(str(c) for c in candidates)
    raise FileNotFoundError(
        f"Blender executable not found (checked: {searched}). "
        "Pass --blender /path/to/blender or set BLENDER env var."
    )


def run_python_script(script: Path, extra_args: list[str] | None = None) -> None:
    """Execute a standard Python 3 generator script deterministically."""
    if not script.is_file():
        raise FileNotFoundError(f"Missing Python generator script: {script}")
    cmd = [sys.executable, str(script), *(extra_args or [])]
    print(f"[build_all] Running: {' '.join(cmd)}")
    proc = subprocess.run(cmd, cwd=str(mc.REPO_ROOT), check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"Python script {script.name} failed with exit code {proc.returncode}")


def run_blender_script(blender: Path, script: Path, extra_args: list[str] | None = None) -> None:
    """Execute one headless Blender Python build script deterministically."""
    if not script.is_file():
        raise FileNotFoundError(f"Missing Blender builder script: {script}")
    cmd = [
        str(blender),
        "--background",
        "--factory-startup",
        "--python-exit-code",
        "1",
        "--python",
        str(script),
    ]
    if extra_args:
        cmd.extend(["--", *extra_args])
    print(f"[build_all] Running: {' '.join(cmd)}")
    proc = subprocess.run(cmd, cwd=str(mc.REPO_ROOT), check=False)
    if proc.returncode != 0:
        raise RuntimeError(f"Blender script {script.name} failed with exit code {proc.returncode}")


# ==============================================================================
# Fixture Placement Loading & Validation Helpers
# ==============================================================================

def load_fixture_placements() -> dict[str, list[dict[str, Any]]]:
    """Load canonical fixture placements from `market_common` (merging any override
    from `build_market_fixtures.FIXTURE_PLACEMENTS` when cleanly importable).
    """
    placements: dict[str, list[dict[str, Any]]] = {
        k: list(v) for k, v in mc.ALL_PART_PLACEMENTS.items()
    }
    fixtures_script = SCRIPT_DIR / "build_market_fixtures.py"
    if fixtures_script.is_file():
        try:
            import importlib.util

            spec = importlib.util.spec_from_file_location("_bf_placements", fixtures_script)
            if spec and spec.loader:
                mod = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(mod)
                custom = getattr(mod, "FIXTURE_PLACEMENTS", None)
                if isinstance(custom, dict):
                    for name, plist in custom.items():
                        placements[name] = plist
        except Exception as exc:
            print(f"[build_all] Note: using canonical market_common placements ({exc})")
    return placements


def load_placement_surfaces(parts_dir: Path) -> dict[str, dict[str, Any]]:
    """Read `placement_surfaces` from each fixture's `<part>.provenance.json`,
    falling back to `DEFAULT_PLACEMENT_SURFACES` when absent.
    """
    surfaces: dict[str, dict[str, Any]] = {
        k: json.loads(json.dumps(v)) for k, v in DEFAULT_PLACEMENT_SURFACES.items()
    }
    for pname in DEFAULT_PLACEMENT_SURFACES:
        prov_p = parts_dir / f"{pname}.provenance.json"
        if prov_p.is_file():
            try:
                data = json.loads(prov_p.read_text(encoding="utf-8"))
                ps = data.get("placement_surfaces")
                if isinstance(ps, dict):
                    surfaces[pname] = ps
            except Exception as exc:
                print(f"[build_all] Warning: could not read placement_surfaces from {prov_p.name}: {exc}")
    return surfaces


ALLOWED_EMISSIVE_SUBSTRINGS = (
    "led",
    "sign-letters",
    "pos-screen",
    "scanner",
    "sensor",
    "nfc-glow",
    "emissive",
    "lamp",
    "light",
    "bulb",
)


def validate_materials(
    label: str,
    mat_names: list[str],
    allow_exterior_kit: bool = False,
    mat_details: dict[str, dict[str, Any]] | None = None,
) -> list[str]:
    """Ensure zero forbidden interior material names and zero fake constant self-emissive
    bounce on non-emitter architectural/fixture surfaces.
    """
    errors: list[str] = []
    for m in mat_names:
        low = m.lower()
        for bad in mc.FORBIDDEN_INTERIOR_MATERIAL_PREFIXES:
            if low.startswith(bad):
                errors.append(f"{label}: forbidden material '{m}' (prefix '{bad}')")
        if not allow_exterior_kit:
            base = low.split("@", 1)[0]
            if base in ("brick-running-bond", "cast-stone", "membrane-roof"):
                errors.append(f"{label}: unexpected exterior kit material '{m}' on interior part")
        if mat_details and m in mat_details:
            md = mat_details[m]
            em = md.get("emissive", [0.0, 0.0, 0.0])
            em_str = float(md.get("emissive_strength", 1.0))
            peak_em = max(em) * em_str if em else 0.0
            if peak_em > 0.005 and not any(tok in low for tok in ALLOWED_EMISSIVE_SUBSTRINGS):
                errors.append(
                    f"{label}: non-emitter material '{m}' has fake self-emissive radiance "
                    f"{[round(c * em_str, 4) for c in em]} (strip fake bounce!)"
                )
    return errors


def _path_from_asset_url(url: str) -> Path:
    return (mc.REPO_ROOT / "public" / url.lstrip("/")).resolve()


def validate_and_normalize_textures(
    label: str,
    glb_info: dict[str, Any],
    raw_textures: list[dict[str, Any]] | None,
) -> tuple[list[dict[str, Any]], list[str]]:
    """Verify every `PartTextureSpec` in `raw_textures` against the GLB's materials,
    `TEXCOORD_0` requirement (`eo_assets::glb::cook_glb_with_uv0`), and 512x512 RGBA8 PNG
    files on disk, returning normalized `textures[]` entries and any validation errors.
    """
    errors: list[str] = []
    normalized: list[dict[str, Any]] = []
    if not raw_textures:
        return normalized, errors

    if not glb_info.get("all_primitives_have_uv0", False):
        missing = glb_info.get("missing_uv0_materials", [])
        errors.append(
            f"{label}: has {len(raw_textures)} texture spec(s) but missing TEXCOORD_0 on "
            f"primitives with materials {missing} (required by cook_glb_with_uv0)"
        )

    glb_mats = set(glb_info.get("materials", []))
    mat_details = glb_info.get("material_details", {})
    seen_mats: set[str] = set()

    for idx, spec in enumerate(raw_textures):
        mat_name = spec.get("material", "")
        if not mat_name:
            errors.append(f"{label}: textures[{idx}] missing 'material'")
            continue
        if mat_name not in glb_mats:
            errors.append(f"{label}: textures[{idx}] material '{mat_name}' not found in GLB {sorted(glb_mats)}")
            continue
        if mat_name in seen_mats:
            errors.append(f"{label}: duplicate texture binding for material '{mat_name}'")
            continue
        seen_mats.add(mat_name)

        # Verify opaque UV-mapped material baseColorFactor is not accidentally black
        md = mat_details.get(mat_name, {})
        bc = md.get("base_color", [1.0, 1.0, 1.0, 1.0])
        if md.get("alpha_mode", "OPAQUE") == "OPAQUE" and max(bc[:3]) < 0.25:
            errors.append(
                f"{label}: opaque UV material '{mat_name}' has dark baseColorFactor {bc} "
                "(should be [1, 1, 1, 1] so alb.rgb * m.base.rgb renders true colors)"
            )

        out_spec: dict[str, Any] = {"material": mat_name}
        spec_ok = True
        for ch in ("albedo", "normal", "orm"):
            ref = spec.get(ch)
            if not isinstance(ref, dict) or not ref.get("url"):
                errors.append(f"{label}: textures[{idx}] ('{mat_name}') missing '{ch}.url'")
                spec_ok = False
                continue
            png_path = _path_from_asset_url(ref["url"])
            if not png_path.is_file():
                errors.append(f"{label}: missing texture PNG {ref['url']} ({png_path})")
                spec_ok = False
                continue
            try:
                verified = mc.verify_png_rgba8_512(png_path)
            except ValueError as exc:
                errors.append(f"{label}: {exc}")
                spec_ok = False
                continue
            if ref.get("sha256") and ref["sha256"].lower() != verified["sha256"].lower():
                errors.append(
                    f"{label}: stale SHA-256 for {ref['url']} "
                    f"(provenance={ref['sha256'][:12]}.., disk={verified['sha256'][:12]}..)"
                )
                spec_ok = False
            if ref.get("bytes") and int(ref["bytes"]) != verified["bytes"]:
                errors.append(
                    f"{label}: stale byte length for {ref['url']} "
                    f"(provenance={ref['bytes']}, disk={verified['bytes']})"
                )
                spec_ok = False
            out_spec[ch] = {
                "url": verified["url"],
                "sha256": verified["sha256"],
                "bytes": verified["bytes"],
            }

        ns = float(spec.get("normal_strength", 1.0))
        if not math.isfinite(ns) or ns < 0.0:
            errors.append(f"{label}: invalid normal_strength={ns} for '{mat_name}'")
            spec_ok = False
        out_spec["normal_strength"] = round(ns, 4)

        if spec_ok:
            normalized.append(out_spec)

    return normalized, errors


def discover_goods_assets(goods_dir: Path) -> tuple[dict[str, dict[str, Any]], list[str]]:
    """Discover, inspect, and verify every standalone hero grocery GLB + provenance JSON
    under `goods/{drinks,pantry,fresh}/`.
    """
    catalog: dict[str, dict[str, Any]] = {}
    errors: list[str] = []

    for cat in GOODS_CATEGORIES:
        cat_dir = goods_dir / cat
        if not cat_dir.is_dir():
            errors.append(f"Missing goods category directory: {cat_dir}")
            continue
        found_in_cat: set[str] = set()
        for glb_p in sorted(cat_dir.glob("*.glb")):
            sku = glb_p.stem
            found_in_cat.add(sku)
            prov_p = glb_p.with_suffix(".provenance.json")
            if not prov_p.is_file():
                errors.append(f"Missing provenance JSON for goods/{cat}/{glb_p.name}")
                continue
            info = mc.inspect_glb(glb_p)
            if info["triangles"] <= 0:
                errors.append(f"goods/{cat}/{glb_p.name}: 0 triangles")
            if info["images"] != 0:
                errors.append(f"goods/{cat}/{glb_p.name}: has {info['images']} embedded images (expected 0)")
            errors.extend(
                validate_materials(
                    f"goods/{cat}/{glb_p.name}",
                    info["materials"],
                    allow_exterior_kit=False,
                    mat_details=info["material_details"],
                )
            )

            prov = json.loads(prov_p.read_text(encoding="utf-8"))
            if prov.get("sha256") and prov["sha256"].lower() != info["sha256"].lower():
                errors.append(
                    f"goods/{cat}/{glb_p.name}: provenance SHA-256 mismatch "
                    f"(prov={prov['sha256'][:12]}.., disk={info['sha256'][:12]}..)"
                )
            if prov.get("bytes") and int(prov["bytes"]) != info["bytes"]:
                errors.append(
                    f"goods/{cat}/{glb_p.name}: provenance byte length mismatch "
                    f"(prov={prov['bytes']}, disk={info['bytes']})"
                )

            textures, tex_errs = validate_and_normalize_textures(
                f"goods/{cat}/{glb_p.name}", info, prov.get("textures", [])
            )
            errors.extend(tex_errs)

            b_lo, b_hi = info["bounds"]
            size_m = [
                round(b_hi[0] - b_lo[0], 4),
                round(b_hi[1] - b_lo[1], 4),
                round(b_hi[2] - b_lo[2], 4),
            ]
            catalog[sku] = {
                "name": sku,
                "category": cat,
                "glb_path": glb_p,
                "url": mc.url_for_asset(glb_p),
                "sha256": info["sha256"],
                "bytes": info["bytes"],
                "triangles": info["triangles"],
                "bounds": info["bounds"],
                "size_m": size_m,
                "materials": info["materials"],
                "textures": textures,
                "components": prov.get("components", []),
            }

        for expected_sku in EXPECTED_GOODS_SKUS[cat]:
            if expected_sku not in found_in_cat:
                errors.append(f"Missing expected hero grocery asset: goods/{cat}/{expected_sku}.glb")

    return catalog, errors


# ==============================================================================
# Realistic SF Supermarket Stocking Planner (`stock_bay_market_placements`)
# ==============================================================================

def _make_pl(pos: Sequence[float], yaw_deg: float = 0.0, scale: Sequence[float] = (1.0, 1.0, 1.0)) -> dict[str, Any]:
    return {
        "pos": [round(float(pos[0]), 4), round(float(pos[1]), 4), round(float(pos[2]), 4)],
        "yaw_deg": round(float(yaw_deg) % 360.0, 2),
        "scale": [round(float(scale[0]), 4), round(float(scale[1]), 4), round(float(scale[2]), 4)],
    }


def _to_world_placement(
    fixture_pl: dict[str, Any],
    local_pos: Sequence[float],
    local_yaw_deg: float,
    item_scale: Sequence[float] = (1.0, 1.0, 1.0),
) -> dict[str, Any]:
    """Map an item's `(local_pos, local_yaw_deg)` inside a fixture's local frame into
    Bay Market world `[0..24, 0..4.5, 0..24]` coordinates.
    """
    fpos = fixture_pl["pos"]
    fyaw = float(fixture_pl.get("yaw_deg", 0.0))
    fscale = fixture_pl.get("scale", [1.0, 1.0, 1.0])
    wpos = mc.transform_game_point(local_pos, fpos, fyaw, fscale)
    return _make_pl(wpos, fyaw + local_yaw_deg, item_scale)


def _sku_dims(catalog: dict[str, dict[str, Any]], sku: str, scale: float = 1.0) -> tuple[float, float, float]:
    """Return `(width_x, height_y, depth_z)` of `sku` at uniform `scale`."""
    sx, sy, sz = catalog[sku]["size_m"]
    return (sx * scale, sy * scale, sz * scale)


# Axisymmetric cylindrical bottles/jars/cans whose yaw rotation does not widen their XZ footprint.
ROUND_CYLINDER_SKUS: set[str] = {
    "water-bottle-500ml",
    "sparkling-glass-750ml",
    "soda-can-citrus",
    "soda-can-cola",
    "soda-can-berry",
    "kombucha-480ml",
    "olive-oil-bottle",
    "sauce-marinara",
    "sauce-pesto",
    "soup-tomato",
    "soup-chowder",
}


def _place_faced_line(
    rng: random.Random,
    catalog: dict[str, dict[str, Any]],
    out: dict[str, list[dict[str, Any]]],
    zone_counts: dict[str, int],
    zone_name: str,
    fixture_pl: dict[str, Any],
    span_start: float,
    span_end: float,
    y_top: float,
    headroom_m: float,
    front_coord: float,
    back_limit: float,
    axis: str,
    face_sign: float,
    local_yaw_deg: float,
    sku_blocks: Sequence[tuple[str, float]],
    gap_m: float = 0.008,
    max_yaw_jitter: float = 1.6,
    max_pushback_m: float = 0.005,
    missing_prob: float = 0.03,
    second_row: bool = False,
    front_lip_margin: float = 0.018,
    protect_center_gaps: bool = False,
    sku_divider_m: float = 0.016,
) -> None:
    """Stock one horizontal shelf run with snug shoulder-to-shoulder color-coordinated SKU
    blocks, subtle deterministic hand-stocked micro-variation (+/- 1.6 deg yaw, +/- 2.5 mm
    depth jitter), and optional subtle gaps — guaranteed zero clipping into neighbors or
    upper shelves.

    Parameters:
      - `axis`: `"X"` if the row runs along fixture X (depth along Z: coolers, endcaps),
                `"Z"` if the row runs along fixture Z (depth along X: gondola aisles, checkout rack).
      - `face_sign`: `+1.0` if front faces toward +depth (`front_coord > back_limit`),
                     `-1.0` if front faces toward -depth (`front_coord < back_limit`).
      - `sku_blocks`: sequence of `(sku, relative_weight)` packed continuously across
                      `[span_start, span_end]` with crisp `sku_divider_m` brand spacing.
    """
    valid_blocks = [(sku, w) for sku, w in sku_blocks if sku in catalog and w > 0.0]
    total_w = sum(w for _, w in valid_blocks)
    if total_w <= 0.0 or span_end <= span_start:
        return

    usable_len = span_end - span_start
    avail_depth = abs(front_coord - back_limit)
    along_jitter_m = 0.0012  # +/- 1.2 mm natural lateral hand-stocking micro-jitter

    # 1. Compute exact anti-clipping pitch and slot counts across all SKU blocks on this shelf
    block_infos: list[dict[str, Any]] = []
    for sku, weight in valid_blocks:
        item_w, item_h, item_d = _sku_dims(catalog, sku)
        if item_h > headroom_m - 0.010:
            raise ValueError(
                f"Stocking headroom violation in {zone_name}: '{sku}' height {item_h:.3f} m "
                f"> shelf headroom {headroom_m:.3f} m"
            )
        if item_d > avail_depth - front_lip_margin:
            continue

        yaw_lim = min(max_yaw_jitter, 1.6)
        is_round = sku in ROUND_CYLINDER_SKUS
        rot_pad = 0.0 if is_round else (0.5 * item_d * math.sin(math.radians(yaw_lim)))
        # Strict non-clipping minimum air gap between adjacent footprints under worst-case jitter
        min_safe_gap = 2.0 * rot_pad + 2.0 * along_jitter_m + 0.0022
        eff_gap = max(gap_m, min_safe_gap)
        pitch = item_w + eff_gap
        block_infos.append(
            {
                "sku": sku,
                "weight": weight,
                "item_w": item_w,
                "item_h": item_h,
                "item_d": item_d,
                "yaw_lim": yaw_lim,
                "eff_gap": eff_gap,
                "pitch": pitch,
                "n_slots": 0,
            }
        )

    if not block_infos:
        return

    n_blocks = len(block_infos)
    total_dividers = sku_divider_m * max(0, n_blocks - 1)
    net_avail = usable_len - total_dividers
    if net_avail <= 0.0:
        return

    norm_w = sum(b["weight"] for b in block_infos)
    for b in block_infos:
        target_len = net_avail * (b["weight"] / norm_w)
        b["target_len"] = target_len
        b["n_slots"] = max(1, int((target_len + b["eff_gap"]) // b["pitch"]))

    def _block_width(b: dict[str, Any]) -> float:
        n = b["n_slots"]
        return 0.0 if n <= 0 else (n * b["item_w"] + (n - 1) * b["eff_gap"])

    def _total_width() -> float:
        active = [b for b in block_infos if b["n_slots"] > 0]
        if not active:
            return 0.0
        return sum(_block_width(b) for b in active) + sku_divider_m * max(0, len(active) - 1)

    # Trim excess slots if rounding exceeded usable shelf length
    while _total_width() > usable_len + 1e-6:
        candidates = [b for b in block_infos if b["n_slots"] > 1]
        if not candidates:
            candidates = [b for b in block_infos if b["n_slots"] > 0]
            if not candidates:
                return
        # Trim the block most over its proportional target length
        pick = max(candidates, key=lambda b: (_block_width(b) - b["target_len"], b["n_slots"]))
        pick["n_slots"] -= 1

    # Fill any remaining shelf slack with extra facings so rows sit snugly wall-to-wall
    while True:
        rem = usable_len - _total_width()
        growable = [
            b for b in block_infos
            if (b["pitch"] if b["n_slots"] > 0 else b["item_w"] + sku_divider_m) <= rem + 1e-6
        ]
        if not growable:
            break
        pick = min(growable, key=lambda b: _block_width(b) / max(b["target_len"], 1e-4))
        pick["n_slots"] += 1

    active_blocks = [b for b in block_infos if b["n_slots"] > 0]
    if not active_blocks:
        return

    used_total = _total_width()
    cursor = span_start + 0.5 * max(0.0, usable_len - used_total)

    # 2. Emit snugly packed shoulder-to-shoulder placements with micro-jitter
    for b_idx, b in enumerate(active_blocks):
        sku = b["sku"]
        item_w = b["item_w"]
        item_d = b["item_d"]
        yaw_lim = b["yaw_lim"]
        pitch = b["pitch"]
        n_slots = b["n_slots"]

        # Depth center for front row (just behind price-rail lip; +/- 2.5 mm centered micro-jitter)
        max_pb = min(max_pushback_m, max(0.0, avail_depth - front_lip_margin - item_d - 0.008))
        front_depth_base = front_coord - face_sign * (front_lip_margin + 0.5 * item_d)

        # Check if a 2nd row behind the front row fits cleanly inside `back_limit`
        row2_step = item_d + max(0.012, max_pb + 0.008)
        can_row2 = second_row and (front_lip_margin + item_d + row2_step + 0.008 <= avail_depth)

        block_x0 = cursor + 0.5 * item_w
        last_was_gap = False
        for si in range(n_slots):
            along = block_x0 + si * pitch + rng.uniform(-along_jitter_m, along_jitter_m)
            # Keep strictly inside `[span_start + 0.5*item_w, span_end - 0.5*item_w]`
            along = max(span_start + 0.5 * item_w + 0.002, min(span_end - 0.5 * item_w - 0.002, along))

            # Optional subtle "1 item bought" gap (zero on hero showcase rows where missing_prob==0)
            is_center_slot = protect_center_gaps and (abs(si - (n_slots - 1) * 0.5) <= 1.5)
            skip_front = (
                missing_prob > 0.0
                and n_slots >= 4
                and not last_was_gap
                and not is_center_slot
                and rng.random() < missing_prob
            )
            last_was_gap = skip_front

            if not skip_front:
                pb = rng.uniform(0.0, max_pb)
                depth_c = front_depth_base - face_sign * pb
                yaw = local_yaw_deg + rng.uniform(-yaw_lim, yaw_lim)
                lpos = (along, y_top, depth_c) if axis == "X" else (depth_c, y_top, along)
                out[sku].append(_to_world_placement(fixture_pl, lpos, yaw))
                zone_counts[zone_name] += 1

            # Second row behind front row for authentic multi-deep glass/bottle/dry-goods depth!
            if can_row2 and (skip_front or rng.random() < 0.92):
                pb2 = rng.uniform(0.0, min(0.006, max_pb))
                depth_c2 = front_depth_base - face_sign * (row2_step + pb2)
                yaw2 = local_yaw_deg + rng.uniform(-yaw_lim, yaw_lim)
                along2 = along + rng.uniform(-0.002, 0.002)
                along2 = max(span_start + 0.5 * item_w + 0.002, min(span_end - 0.5 * item_w - 0.002, along2))
                lpos2 = (along2, y_top, depth_c2) if axis == "X" else (depth_c2, y_top, along2)
                out[sku].append(_to_world_placement(fixture_pl, lpos2, yaw2))
                zone_counts[zone_name] += 1

        cursor += _block_width(b) + (sku_divider_m if b_idx < len(active_blocks) - 1 else 0.0)


def stock_bay_market_placements(
    catalog: dict[str, dict[str, Any]],
    fixture_placements: dict[str, list[dict[str, Any]]],
    surfaces: dict[str, dict[str, Any]],
    seed: int = 79377222,
) -> tuple[dict[str, list[dict[str, Any]]], dict[str, int]]:
    """Generate deterministic, realistic, lived-in merchandising placements for ALL 34
    standalone AAA hero grocery assets across all 5 Bay Market zones:
      1. Rear Refrigerated Cooler Bay (12 bays / 24 glass doors / 5 shelves)
      2. Gondola Aisles 1-4 (12 double-sided bays / 5 shelves) & 8 Promotional Endcaps
      3. Produce Islands 0-3 (4 two-tier oak produce tables)
      4. Bakery & Deli Counter (curved glass chilled case + rear butcher block & bread shelves)
      5. Checkout Lanes 0-2 (shopper impulse racks + live conveyor belt groceries)
    """
    rng = random.Random(seed)
    out: dict[str, list[dict[str, Any]]] = {sku: [] for sku in sorted(catalog)}
    zone_counts: dict[str, int] = defaultdict(int)

    # --------------------------------------------------------------------------
    # ZONE 1: Rear Refrigerated Cooler Bay (12 bays x 2 doors x 5 shelves)
    # Doors at local +Z (placed yaw=180 along rear wall -> faces -Z into store).
    # Item local_yaw=180 maps item front (-Z) -> fixture (+Z) -> world (-Z)!
    # --------------------------------------------------------------------------
    cooler_surf = surfaces["cooler-bay"]
    left_x0, left_x1 = cooler_surf["left_bay_x"]
    right_x0, right_x1 = cooler_surf["right_bay_x"]
    cooler_shelves = cooler_surf["shelves"]

    # Bay plan across bays 0..11 (West x=2.55 -> East x=21.25):
    # Each entry: (left_door_skus_by_tier[0..4], right_door_skus_by_tier[0..4], is_hero_double_row)
    # Bays 5, 6, 7 (`x = 11.05, 12.75, 14.45`) align dead-center down the main entrance sightline!
    cooler_plan: list[tuple[list[list[tuple[str, float]]], list[list[tuple[str, float]]], bool]] = [
        # Bay 0 (x=2.55): Dairy Milk & Oat
        (
            [[("milk-jug-halfgal", 1)], [("milk-jug-halfgal", 1)], [("oat-carton-original", 1)], [("oat-carton-original", 1)], [("yogurt-cup", 1)]],
            [[("milk-jug-halfgal", 1)], [("milk-jug-halfgal", 1)], [("oat-carton-original", 1)], [("yogurt-cup", 1)], [("yogurt-cup", 1)]],
            False,
        ),
        # Bay 1 (x=4.25, cooler_0 dairy): Milk, Oat & Yogurt
        (
            [[("milk-jug-halfgal", 1)], [("milk-jug-halfgal", 1)], [("oat-carton-original", 1)], [("yogurt-cup", 1)], [("yogurt-cup", 1)]],
            [[("milk-jug-halfgal", 1)], [("oat-carton-original", 1)], [("oat-carton-original", 1)], [("yogurt-cup", 1)], [("yogurt-cup", 1)]],
            False,
        ),
        # Bay 2 (x=5.95): Dairy & Fresh OJ
        (
            [[("milk-jug-halfgal", 1)], [("oj-carton-fresh", 1)], [("oj-carton-fresh", 1)], [("oat-carton-original", 1)], [("yogurt-cup", 1)]],
            [[("milk-jug-halfgal", 1)], [("oj-carton-fresh", 1)], [("oat-carton-original", 1)], [("yogurt-cup", 1)], [("yogurt-cup", 1)]],
            False,
        ),
        # Bay 3 (x=7.65): Fresh OJ, Oat & Kombucha
        (
            [[("milk-jug-halfgal", 1)], [("oj-carton-fresh", 1)], [("oj-carton-fresh", 1)], [("kombucha-480ml", 1)], [("yogurt-cup", 1)]],
            [[("milk-jug-halfgal", 1)], [("oj-carton-fresh", 1)], [("oat-carton-original", 1)], [("kombucha-480ml", 1)], [("yogurt-cup", 1)]],
            False,
        ),
        # Bay 4 (x=9.35, cooler_1): Dairy-to-Beverage Bridge
        (
            [[("milk-jug-halfgal", 1)], [("oj-carton-fresh", 1)], [("kombucha-480ml", 1)], [("water-bottle-500ml", 1)], [("yogurt-cup", 1)]],
            [[("milk-jug-halfgal", 1)], [("oat-carton-original", 1)], [("kombucha-480ml", 1)], [("water-bottle-500ml", 1)], [("soda-can-citrus", 1)]],
            False,
        ),
        # Bay 5 (x=11.05 — HERO WEST EDGE OF CENTER SIGHTLINE): Milk, Water, Sparkling, Kombucha
        (
            [[("milk-jug-halfgal", 1)], [("oj-carton-fresh", 1)], [("water-bottle-500ml", 1)], [("kombucha-480ml", 1)], [("soda-can-citrus", 0.5), ("soda-can-berry", 0.5)]],
            [[("sparkling-glass-750ml", 1)], [("water-bottle-500ml", 1)], [("water-bottle-500ml", 1)], [("sparkling-glass-750ml", 1)], [("soda-can-cola", 0.5), ("soda-can-citrus", 0.5)]],
            False,
        ),
        # Bay 6 (x=12.75 — HERO CENTER-AISLE WATER & SPARKLING MACRO BAY!): 2-row depth!
        # Left door: Ostrel Spring 500ml PET across Tiers 1-3; Right door: Verell Fizz emerald glass across Tiers 1-3!
        (
            [
                [("sparkling-glass-750ml", 1)],
                [("water-bottle-500ml", 1)],
                [("water-bottle-500ml", 1)],
                [("water-bottle-500ml", 1)],
                [("soda-can-citrus", 0.5), ("soda-can-cola", 0.5)],
            ],
            [
                [("milk-jug-halfgal", 1)],
                [("sparkling-glass-750ml", 1)],
                [("sparkling-glass-750ml", 1)],
                [("sparkling-glass-750ml", 1)],
                [("soda-can-berry", 0.5), ("kombucha-480ml", 0.5)],
            ],
            True,
        ),
        # Bay 7 (x=14.45 — HERO `cooler_2` BEVERAGE MACRO BAY!): 2-row depth!
        (
            [
                [("milk-jug-halfgal", 1)],
                [("water-bottle-500ml", 1)],
                [("water-bottle-500ml", 1)],
                [("sparkling-glass-750ml", 1)],
                [("oj-carton-fresh", 0.5), ("oat-carton-original", 0.5)],
            ],
            [
                [("sparkling-glass-750ml", 1)],
                [("kombucha-480ml", 1)],
                [("soda-can-citrus", 0.5), ("soda-can-cola", 0.5)],
                [("soda-can-berry", 0.5), ("soda-can-citrus", 0.5)],
                [("yogurt-cup", 1)],
            ],
            True,
        ),
        # Bay 8 (x=16.15): Craft Sodas & Oat/OJ
        (
            [[("milk-jug-halfgal", 1)], [("oj-carton-fresh", 1)], [("kombucha-480ml", 1)], [("soda-can-cola", 1)], [("soda-can-citrus", 1)]],
            [[("sparkling-glass-750ml", 1)], [("oat-carton-original", 1)], [("kombucha-480ml", 1)], [("soda-can-berry", 1)], [("yogurt-cup", 1)]],
            False,
        ),
        # Bay 9 (x=17.85, cooler_3): Craft Sodas, Water & Sparkling
        (
            [[("oj-carton-fresh", 1)], [("water-bottle-500ml", 1)], [("soda-can-citrus", 1)], [("soda-can-cola", 1)], [("yogurt-cup", 1)]],
            [[("oat-carton-original", 1)], [("sparkling-glass-750ml", 1)], [("soda-can-berry", 1)], [("kombucha-480ml", 1)], [("oj-carton-fresh", 1)]],
            False,
        ),
        # Bay 10 (x=19.55): Grab-and-Go Cold Beverages & Yogurt
        (
            [[("oj-carton-fresh", 1)], [("oat-carton-original", 1)], [("water-bottle-500ml", 1)], [("soda-can-citrus", 1)], [("yogurt-cup", 1)]],
            [[("oat-carton-original", 1)], [("oj-carton-fresh", 1)], [("sparkling-glass-750ml", 1)], [("soda-can-berry", 1)], [("yogurt-cup", 1)]],
            False,
        ),
        # Bay 11 (x=21.25, near Deli): Grab-and-Go Deli Drinks
        (
            [[("oj-carton-fresh", 1)], [("kombucha-480ml", 1)], [("oat-carton-original", 1)], [("soda-can-cola", 1)], [("yogurt-cup", 1)]],
            [[("oat-carton-original", 1)], [("oj-carton-fresh", 1)], [("water-bottle-500ml", 1)], [("soda-can-citrus", 1)], [("yogurt-cup", 1)]],
            False,
        ),
    ]

    for bay_i, fpl in enumerate(fixture_placements["cooler-bay"]):
        left_plan, right_plan, hero_bay = cooler_plan[bay_i % len(cooler_plan)]
        is_center_sightline = bay_i == 5
        for door_idx, ((dx0, dx1), door_tiers) in enumerate(
            [((left_x0, left_x1), left_plan), ((right_x0, right_x1), right_plan)]
        ):
            for shelf in cooler_shelves:
                ti = int(shelf["tier"])
                z_lo, z_hi = shelf["z_range"]
                sku_blocks = door_tiers[ti]
                # Double-row depth across eye-level tiers (1, 2, 3) of hero bays 6 & 7 (center-aisle water macro!)
                # plus Bay 5 eye-level & lightweight oat/oj cartons so clear PET/glass bottles show deep stocked shelves!
                lead_sku = sku_blocks[0][0]
                want_2nd = (
                    (hero_bay and ti in (1, 2, 3))
                    or (is_center_sightline and ti == 2)
                    or (lead_sku in ("oat-carton-original", "oj-carton-fresh") and ti == 2)
                )
                # Snug shoulder-to-shoulder facing in hero bays (8 mm -> 8-9 water / 7 Verell Fizz per door!)
                if hero_bay:
                    gap = 0.008
                    miss = 0.0
                elif is_center_sightline:
                    gap = 0.010
                    miss = 0.02
                else:
                    gap = 0.016 if catalog[lead_sku]["triangles"] >= 900 else 0.011
                    miss = 0.04
                _place_faced_line(
                    rng=rng,
                    catalog=catalog,
                    out=out,
                    zone_counts=zone_counts,
                    zone_name="cooler_bay",
                    fixture_pl=fpl,
                    span_start=dx0 + 0.014,
                    span_end=dx1 - 0.014,
                    y_top=float(shelf["y_top"]),
                    headroom_m=float(shelf["headroom_m"]),
                    front_coord=float(z_hi),
                    back_limit=float(z_lo),
                    axis="X",
                    face_sign=1.0,
                    local_yaw_deg=180.0,
                    sku_blocks=sku_blocks,
                    gap_m=gap,
                    max_yaw_jitter=1.6,
                    max_pushback_m=0.005,
                    missing_prob=miss,
                    second_row=want_2nd,
                    front_lip_margin=0.018,
                    protect_center_gaps=hero_bay or is_center_sightline,
                    sku_divider_m=0.012,
                )

    # --------------------------------------------------------------------------
    # ZONE 2A: Gondola Aisles 1-4 (12 double-sided bays x 5 tiers)
    # Local gondola has shelves facing -X (local_yaw=90) and +X (local_yaw=-90).
    # Note: Tier 3 has headroom 0.318 m, so tall cereals (0.3055 m) live on Tiers 0,1,2,4
    # while coffee/pasta/chips/sauces/olive-oil/soups shine on Tier 3 with >=4 cm headroom!
    # --------------------------------------------------------------------------
    gondola_surf = surfaces["gondola-aisle"]
    gondola_shelves = gondola_surf["shelves"]

    # Map `(aisle_idx 0..3, side_world_sign -1/+1, bay_idx 0..2)` -> 5 tier plans
    # Aisle 0 (x=2.9): 1 CEREAL & BREAKFAST
    # Aisle 1 (x=6.5): 2 PASTA & SAUCES (curated Italian pantry + soups + breakfast crossover)
    # Aisle 2 (x=10.1): 3 COFFEE & SNACKS (curated specialty coffee + chips + pantry)
    # Aisle 3 (x=13.7): 4 BEVERAGES & ARTISAN PANTRY (+X faces produce/deli concourse!)
    def _gondola_plan(aisle_i: int, world_side: int, bay_i: int) -> list[list[tuple[str, float]]]:
        if aisle_i == 0:
            # Aisle 1: Cereal & Breakfast (color-coordinated blocks!)
            if bay_i == 0:
                return [
                    [("cereal-granola", 0.5), ("cereal-oat-loops", 0.5)],
                    [("cereal-granola", 0.5), ("cereal-berry-clusters", 0.5)],
                    [("cereal-oat-loops", 0.5), ("cereal-crunch-flakes", 0.5)],
                    [("coffee-mission", 0.35), ("coffee-fog-city", 0.35), ("oat-carton-original", 0.30)],
                    [("cereal-berry-clusters", 0.5), ("cereal-crunch-flakes", 0.5)],
                ]
            if bay_i == 1:
                return [
                    [("cereal-crunch-flakes", 0.5), ("cereal-berry-clusters", 0.5)],
                    [("cereal-oat-loops", 0.5), ("cereal-granola", 0.5)],
                    [("cereal-berry-clusters", 0.5), ("cereal-granola", 0.5)],
                    [("coffee-pacific", 0.5), ("oat-carton-original", 0.5)],
                    [("cereal-oat-loops", 0.5), ("cereal-granola", 0.5)],
                ]
            return [
                [("cereal-granola", 0.5), ("cereal-crunch-flakes", 0.5)],
                [("cereal-berry-clusters", 0.5), ("cereal-oat-loops", 0.5)],
                [("cereal-crunch-flakes", 0.5), ("cereal-oat-loops", 0.5)],
                [("coffee-mission", 0.5), ("coffee-pacific", 0.5)],
                [("cereal-granola", 0.5), ("cereal-berry-clusters", 0.5)],
            ]

        if aisle_i == 1:
            # Aisle 2: Pasta, Sauces, Olive Oil & Soups (prime dry-goods Shot B aisle!)
            if world_side < 0:
                if bay_i == 0:
                    return [
                        [("soup-tomato", 0.5), ("soup-chowder", 0.5)],
                        [("sauce-marinara", 0.5), ("sauce-pesto", 0.5)],
                        [("pasta-rigatoni", 0.5), ("pasta-spaghetti", 0.5)],
                        [("olive-oil-bottle", 0.45), ("sauce-marinara", 0.55)],
                        [("pasta-spaghetti", 0.5), ("pasta-rigatoni", 0.5)],
                    ]
                if bay_i == 1:
                    return [
                        [("cereal-granola", 0.5), ("cereal-oat-loops", 0.5)],
                        [("pasta-rigatoni", 0.5), ("pasta-spaghetti", 0.5)],
                        [("sauce-marinara", 0.5), ("sauce-pesto", 0.5)],
                        [("olive-oil-bottle", 0.4), ("soup-tomato", 0.3), ("soup-chowder", 0.3)],
                        [("cereal-berry-clusters", 0.5), ("cereal-crunch-flakes", 0.5)],
                    ]
                return [
                    [("soup-chowder", 0.5), ("soup-tomato", 0.5)],
                    [("pasta-spaghetti", 0.5), ("pasta-rigatoni", 0.5)],
                    [("olive-oil-bottle", 0.4), ("sauce-pesto", 0.6)],
                    [("sauce-marinara", 0.5), ("soup-tomato", 0.5)],
                    [("pasta-rigatoni", 0.5), ("pasta-spaghetti", 0.5)],
                ]
            else:
                # +X side of Gondola 2 (faces aisle2_c/d x=7.7): Showcase Dry Goods Wall (`target-04`)!
                if bay_i == 0:
                    return [
                        [("cereal-granola", 0.5), ("cereal-crunch-flakes", 0.5)],
                        [("pasta-rigatoni", 0.50), ("pasta-spaghetti", 0.50)],
                        [("sauce-marinara", 0.45), ("sauce-pesto", 0.33), ("olive-oil-bottle", 0.22)],
                        [("coffee-mission", 0.42), ("coffee-fog-city", 0.42), ("coffee-pacific", 0.16)],
                        [("chips-sea-salt", 0.5), ("chips-tortilla", 0.5)],
                    ]
                if bay_i == 1:
                    return [
                        [("soup-tomato", 0.5), ("soup-chowder", 0.5)],
                        [("sauce-pesto", 0.4), ("sauce-marinara", 0.6)],
                        [("pasta-spaghetti", 0.5), ("pasta-rigatoni", 0.5)],
                        [("olive-oil-bottle", 0.5), ("soup-chowder", 0.5)],
                        [("cereal-oat-loops", 0.5), ("cereal-berry-clusters", 0.5)],
                    ]
                return [
                    [("cereal-berry-clusters", 0.5), ("cereal-oat-loops", 0.5)],
                    [("pasta-rigatoni", 0.5), ("pasta-spaghetti", 0.5)],
                    [("soup-tomato", 0.5), ("soup-chowder", 0.5)],
                    [("sauce-marinara", 0.5), ("olive-oil-bottle", 0.5)],
                    [("chips-tortilla", 0.5), ("chips-sea-salt", 0.5)],
                ]

        if aisle_i == 2:
            # Aisle 3: Coffee, Kettle-Cooked Chips & Artisan Dry Goods
            if world_side < 0:
                if bay_i == 0:
                    return [
                        [("chips-tortilla", 0.5), ("chips-sea-salt", 0.5)],
                        [("chips-sea-salt", 0.5), ("chips-tortilla", 0.5)],
                        [("coffee-mission", 0.35), ("coffee-fog-city", 0.35), ("coffee-pacific", 0.30)],
                        [("coffee-fog-city", 0.5), ("coffee-pacific", 0.5)],
                        [("cereal-granola", 0.5), ("cereal-berry-clusters", 0.5)],
                    ]
                if bay_i == 1:
                    return [
                        [("cereal-oat-loops", 0.5), ("cereal-crunch-flakes", 0.5)],
                        [("coffee-mission", 0.35), ("coffee-fog-city", 0.35), ("coffee-pacific", 0.30)],
                        [("chips-sea-salt", 0.5), ("chips-tortilla", 0.5)],
                        [("pasta-rigatoni", 0.5), ("pasta-spaghetti", 0.5)],
                        [("chips-tortilla", 0.5), ("chips-sea-salt", 0.5)],
                    ]
                return [
                    [("soup-tomato", 0.5), ("soup-chowder", 0.5)],
                    [("sauce-marinara", 0.5), ("sauce-pesto", 0.5)],
                    [("coffee-pacific", 0.5), ("coffee-mission", 0.5)],
                    [("olive-oil-bottle", 0.5), ("sauce-pesto", 0.5)],
                    [("chips-sea-salt", 0.5), ("chips-tortilla", 0.5)],
                ]
            else:
                if bay_i == 0:
                    return [
                        [("cereal-granola", 0.5), ("cereal-berry-clusters", 0.5)],
                        [("coffee-mission", 0.35), ("coffee-fog-city", 0.35), ("coffee-pacific", 0.30)],
                        [("chips-sea-salt", 0.5), ("chips-tortilla", 0.5)],
                        [("olive-oil-bottle", 0.4), ("sauce-marinara", 0.6)],
                        [("cereal-crunch-flakes", 0.5), ("cereal-oat-loops", 0.5)],
                    ]
                if bay_i == 1:
                    return [
                        [("chips-sea-salt", 0.5), ("chips-tortilla", 0.5)],
                        [("cereal-crunch-flakes", 0.5), ("cereal-berry-clusters", 0.5)],
                        [("pasta-rigatoni", 0.5), ("pasta-spaghetti", 0.5)],
                        [("coffee-mission", 0.5), ("coffee-fog-city", 0.5)],
                        [("chips-tortilla", 0.5), ("chips-sea-salt", 0.5)],
                    ]
                return [
                    [("pasta-spaghetti", 0.5), ("pasta-rigatoni", 0.5)],
                    [("soup-chowder", 0.5), ("soup-tomato", 0.5)],
                    [("sauce-marinara", 0.5), ("sauce-pesto", 0.5)],
                    [("coffee-pacific", 0.5), ("olive-oil-bottle", 0.5)],
                    [("cereal-granola", 0.5), ("cereal-oat-loops", 0.5)],
                ]

        # Aisle 4 (x=13.7): Coffee, Beverages & Main Concourse Showcase Wall!
        if world_side < 0:
            if bay_i == 0:
                return [
                    [("coffee-mission", 0.35), ("coffee-fog-city", 0.35), ("coffee-pacific", 0.30)],
                    [("coffee-pacific", 0.5), ("coffee-mission", 0.5)],
                    [("coffee-fog-city", 0.5), ("coffee-mission", 0.5)],
                    [("oat-carton-original", 0.5), ("coffee-pacific", 0.5)],
                    [("cereal-granola", 0.5), ("cereal-oat-loops", 0.5)],
                ]
            if bay_i == 2:
                return [
                    [("cereal-granola", 0.5), ("cereal-oat-loops", 0.5)],
                    [("water-bottle-500ml", 0.5), ("sparkling-glass-750ml", 0.5)],
                    [("soda-can-citrus", 0.34), ("soda-can-cola", 0.33), ("soda-can-berry", 0.33)],
                    [("oat-carton-original", 0.5), ("oj-carton-fresh", 0.5)],
                    [("chips-sea-salt", 0.5), ("chips-tortilla", 0.5)],
                ]
            return [
                [("chips-sea-salt", 0.5), ("chips-tortilla", 0.5)],
                [("cereal-oat-loops", 0.5), ("cereal-berry-clusters", 0.5)],
                [("coffee-mission", 0.5), ("coffee-fog-city", 0.5)],
                [("pasta-rigatoni", 0.5), ("pasta-spaghetti", 0.5)],
                [("cereal-granola", 0.5), ("cereal-crunch-flakes", 0.5)],
            ]
        else:
            # +X side of Gondola 4 (wide concourse facing produce & `supermarket-interior`!)
            if bay_i == 0:
                return [
                    [("cereal-granola", 0.5), ("cereal-berry-clusters", 0.5)],
                    [("coffee-mission", 0.35), ("coffee-fog-city", 0.35), ("coffee-pacific", 0.30)],
                    [("chips-sea-salt", 0.5), ("chips-tortilla", 0.5)],
                    [("olive-oil-bottle", 0.4), ("sauce-marinara", 0.3), ("sauce-pesto", 0.3)],
                    [("cereal-crunch-flakes", 0.5), ("cereal-oat-loops", 0.5)],
                ]
            if bay_i == 1:
                return [
                    [("pasta-rigatoni", 0.5), ("pasta-spaghetti", 0.5)],
                    [("soup-tomato", 0.5), ("soup-chowder", 0.5)],
                    [("pasta-spaghetti", 0.5), ("pasta-rigatoni", 0.5)],
                    [("sauce-marinara", 0.5), ("sauce-pesto", 0.5)],
                    [("cereal-granola", 0.5), ("cereal-berry-clusters", 0.5)],
                ]
            return [
                [("cereal-oat-loops", 0.5), ("cereal-crunch-flakes", 0.5)],
                [("sparkling-glass-750ml", 0.5), ("water-bottle-500ml", 0.5)],
                [("soda-can-citrus", 0.34), ("soda-can-cola", 0.33), ("soda-can-berry", 0.33)],
                [("oat-carton-original", 0.5), ("olive-oil-bottle", 0.5)],
                [("chips-tortilla", 0.5), ("chips-sea-salt", 0.5)],
            ]

    aisle_xs = [2.9, 6.5, 10.1, 13.7]
    bay_zs = [12.76, 15.20, 17.64]

    for fpl in fixture_placements["gondola-aisle"]:
        gx, _, gz = fpl["pos"]
        fyaw = float(fpl.get("yaw_deg", 0.0))
        aisle_i = min(range(len(aisle_xs)), key=lambda i: abs(aisle_xs[i] - gx))
        bay_i = min(range(len(bay_zs)), key=lambda i: abs(bay_zs[i] - gz))
        # Determine which local X side maps to world -X vs +X
        cos_y = math.cos(math.radians(fyaw))
        for local_side in (-1, 1):
            world_side = local_side if cos_y >= 0.0 else -local_side
            tier_plans = _gondola_plan(aisle_i, world_side, bay_i)
            # Item front (-Z) needs to face local_side * X:
            # local_yaw = +90 -> -Z maps to -X; local_yaw = -90 -> -Z maps to +X
            lyaw = 90.0 if local_side < 0 else -90.0
            for shelf in gondola_shelves:
                ti = int(shelf["tier"])
                x_in, x_out = shelf["x_abs_range"]
                z_lo, z_hi = shelf["z_range"]
                sku_blocks = tier_plans[ti]
                # Snug shoulder-to-shoulder retail stocking across all dry-goods aisles, with
                # zero gaps and 2-deep shelf depth on the Shot B (`target-04`) hero showcase bay!
                lead_sku = sku_blocks[0][0]
                lead_tris = catalog[lead_sku]["triangles"]
                is_shot_b_hero = aisle_i == 1 and world_side > 0 and bay_i == 0
                is_showcase = (
                    (aisle_i == 1 and world_side > 0)
                    or (aisle_i == 3 and world_side > 0)
                    or (aisle_i == 0 and world_side > 0)
                    or (aisle_i == 2 and world_side < 0)
                )
                if is_shot_b_hero:
                    gap = 0.007 if lead_sku.startswith("pasta-") else 0.008
                    miss = 0.0
                elif is_showcase:
                    gap = 0.009 if lead_tris >= 900 else 0.008
                    miss = 0.02
                elif lead_tris >= 900:
                    gap = 0.015
                    miss = 0.03
                elif lead_tris >= 700:
                    gap = 0.012
                    miss = 0.03
                else:
                    gap = 0.010
                    miss = 0.03
                want_2nd = is_shot_b_hero and ti in (1, 2, 3)
                _place_faced_line(
                    rng=rng,
                    catalog=catalog,
                    out=out,
                    zone_counts=zone_counts,
                    zone_name="gondola_aisle",
                    fixture_pl=fpl,
                    span_start=float(z_lo) + 0.025,
                    span_end=float(z_hi) - 0.025,
                    y_top=float(shelf["y_top"]),
                    headroom_m=float(shelf["headroom_m"]),
                    front_coord=float(local_side * x_out),
                    back_limit=float(local_side * x_in),
                    axis="Z",
                    face_sign=float(local_side),
                    local_yaw_deg=lyaw,
                    sku_blocks=sku_blocks,
                    gap_m=gap,
                    max_yaw_jitter=1.6,
                    max_pushback_m=0.005,
                    missing_prob=miss,
                    second_row=want_2nd,
                    front_lip_margin=0.022,
                    protect_center_gaps=is_showcase,
                    sku_divider_m=0.016,
                )

    # --------------------------------------------------------------------------
    # ZONE 2B: 8 Promotional Gondola Endcaps (4 front facing -Z, 4 rear facing +Z)
    # Local endcap shelves face +Z -> item local_yaw = 180.0!
    # --------------------------------------------------------------------------
    endcap_surf = surfaces["gondola-endcap"]
    endcap_shelves = endcap_surf["shelves"]

    # Front endcaps (indices 0..3 at z=11.29, yaw=180, facing entrance!)
    # Rear endcaps  (indices 4..7 at z=19.11, yaw=0,   facing rear cooler walkway!)
    endcap_plans: list[list[list[tuple[str, float]]]] = [
        # Front 0 (x=2.9): Breakfast Showcase
        [
            [("cereal-granola", 0.5), ("cereal-oat-loops", 0.5)],
            [("cereal-berry-clusters", 0.5), ("cereal-crunch-flakes", 0.5)],
            [("cereal-granola", 0.5), ("cereal-berry-clusters", 0.5)],
            [("coffee-mission", 0.5), ("coffee-fog-city", 0.5)],
        ],
        # Front 1 (x=6.5): Artisan Italian Pasta & Sauce Feature
        [
            [("pasta-rigatoni", 0.5), ("pasta-spaghetti", 0.5)],
            [("sauce-marinara", 0.5), ("sauce-pesto", 0.5)],
            [("olive-oil-bottle", 0.5), ("pasta-rigatoni", 0.5)],
            [("olive-oil-bottle", 0.5), ("sauce-marinara", 0.5)],
        ],
        # Front 2 (x=10.1): SF Specialty Coffee & Olive Oil Feature
        [
            [("coffee-mission", 0.5), ("coffee-fog-city", 0.5)],
            [("coffee-pacific", 0.5), ("coffee-mission", 0.5)],
            [("olive-oil-bottle", 0.5), ("coffee-fog-city", 0.5)],
            [("coffee-pacific", 0.5), ("olive-oil-bottle", 0.5)],
        ],
        # Front 3 (x=13.7, right on main entrance concourse!): Sparkling Water & Kettle-Cooked Chips Feature!
        [
            [("sparkling-glass-750ml", 0.5), ("water-bottle-500ml", 0.5)],
            [("chips-sea-salt", 0.5), ("chips-tortilla", 0.5)],
            [("chips-tortilla", 0.5), ("chips-sea-salt", 0.5)],
            [("sparkling-glass-750ml", 0.5), ("water-bottle-500ml", 0.5)],
        ],
        # Rear 4 (x=2.9): Soups & Pasta
        [
            [("soup-tomato", 0.5), ("soup-chowder", 0.5)],
            [("pasta-spaghetti", 0.5), ("pasta-rigatoni", 0.5)],
            [("sauce-marinara", 0.5), ("sauce-pesto", 0.5)],
            [("soup-chowder", 0.5), ("pasta-rigatoni", 0.5)],
        ],
        # Rear 5 (x=6.5): Chips & Craft Soda
        [
            [("chips-sea-salt", 0.5), ("chips-tortilla", 0.5)],
            [("soda-can-citrus", 0.5), ("soda-can-cola", 0.5)],
            [("chips-tortilla", 0.5), ("chips-sea-salt", 0.5)],
            [("soda-can-berry", 0.5), ("soda-can-citrus", 0.5)],
        ],
        # Rear 6 (x=10.1, facing Water Coolers!): Water, Sparkling & Kombucha Promo
        [
            [("water-bottle-500ml", 0.5), ("sparkling-glass-750ml", 0.5)],
            [("kombucha-480ml", 0.5), ("water-bottle-500ml", 0.5)],
            [("sparkling-glass-750ml", 0.5), ("kombucha-480ml", 0.5)],
            [("soda-can-citrus", 0.5), ("soda-can-berry", 0.5)],
        ],
        # Rear 7 (x=13.7): Coffee, Granola & Tortilla Chips
        [
            [("cereal-granola", 0.5), ("cereal-berry-clusters", 0.5)],
            [("coffee-mission", 0.5), ("coffee-pacific", 0.5)],
            [("chips-tortilla", 0.5), ("chips-sea-salt", 0.5)],
            [("coffee-fog-city", 0.5), ("cereal-oat-loops", 0.5)],
        ],
    ]

    for ei, fpl in enumerate(fixture_placements["gondola-endcap"]):
        plan = endcap_plans[ei % len(endcap_plans)]
        is_front = ei < 4
        for shelf in endcap_shelves:
            ti = int(shelf["tier"])
            x_lo, x_hi = shelf["x_range"]
            z_lo, z_hi = shelf["z_range"]
            sku_blocks = plan[ti]
            lead_tris = catalog[sku_blocks[0][0]]["triangles"]
            gap = 0.009 if is_front else (0.015 if lead_tris >= 900 else 0.011)
            _place_faced_line(
                rng=rng,
                catalog=catalog,
                out=out,
                zone_counts=zone_counts,
                zone_name="gondola_endcap",
                fixture_pl=fpl,
                span_start=float(x_lo) + 0.018,
                span_end=float(x_hi) - 0.018,
                y_top=float(shelf["y_top"]),
                headroom_m=float(shelf["headroom_m"]),
                front_coord=float(z_hi),
                back_limit=float(z_lo),
                axis="X",
                face_sign=1.0,
                local_yaw_deg=180.0,
                sku_blocks=sku_blocks,
                gap_m=gap,
                max_yaw_jitter=1.6,
                max_pushback_m=0.005,
                missing_prob=0.0 if is_front else 0.03,
                second_row=False,
                front_lip_margin=0.018,
                protect_center_gaps=True,
                sku_divider_m=0.014,
            )

    # --------------------------------------------------------------------------
    # ZONE 3: Produce Islands 0-3 (`produce-island` x 4)
    # 100% flat outer oak decks (y=0.780) + raised center spine (y=0.920).
    # Note: islands carry XZ scale [1.05, 1.0, 1.09] etc.; place crates unscaled [1,1,1]
    # at world positions computed from scaled island deck centers so fruit stays true 1:1!
    # --------------------------------------------------------------------------
    prod_decks = {d["name"]: d for d in surfaces["produce-island"]["decks"]}
    deck_neg_z = prod_decks["outer_neg_z"]
    deck_pos_z = prod_decks["outer_pos_z"]
    deck_mid = prod_decks["center_tier"]

    island_crate_layouts: list[tuple[list[str], list[str], list[str], list[str]]] = [
        # (neg_z_4_crates, pos_z_4_crates, center_flank_items, center_mid_items)
        (
            ["crate-apples", "crate-citrus", "crate-avocados-peppers", "crate-bananas-greens"],
            ["crate-bananas-greens", "crate-apples", "crate-citrus", "crate-avocados-peppers"],
            ["olive-oil-bottle", "sparkling-glass-750ml"],
            ["sauce-pesto", "sauce-marinara"],
        ),
        (
            ["crate-citrus", "crate-bananas-greens", "crate-apples", "crate-avocados-peppers"],
            ["crate-avocados-peppers", "crate-citrus", "crate-apples", "crate-bananas-greens"],
            ["sparkling-glass-750ml", "oj-carton-fresh"],
            ["kombucha-480ml", "sauce-marinara"],
        ),
        (
            ["crate-avocados-peppers", "crate-apples", "crate-bananas-greens", "crate-citrus"],
            ["crate-citrus", "crate-avocados-peppers", "crate-bananas-greens", "crate-apples"],
            ["olive-oil-bottle", "oj-carton-fresh"],
            ["sauce-pesto", "kombucha-480ml"],
        ),
        (
            ["crate-bananas-greens", "crate-citrus", "crate-avocados-peppers", "crate-apples"],
            ["crate-apples", "crate-bananas-greens", "crate-citrus", "crate-avocados-peppers"],
            ["sparkling-glass-750ml", "olive-oil-bottle"],
            ["sauce-marinara", "sauce-pesto"],
        ),
    ]

    for ii, fpl in enumerate(fixture_placements["produce-island"]):
        neg_crates, pos_crates, flank_items, mid_items = island_crate_layouts[ii % len(island_crate_layouts)]
        fpos = fpl["pos"]
        fyaw = float(fpl.get("yaw_deg", 0.0))
        fsx, _, fsz = fpl.get("scale", [1.0, 1.0, 1.0])

        # Compute actual world-aligned island center and scaled deck half-spans
        # (Produce islands are placed at yaw 0 or 180 -> strictly axis-aligned with world X/Z!)
        deck_y = float(deck_neg_z["y_top"])
        z_off = abs(float(deck_neg_z["z_center"])) * float(fsz)
        # Phase 3 crates have symmetric Z bounds [-0.1925..+0.1925] -> seat centered on cedar deck.
        z_crate_neg = fpos[2] - z_off
        z_crate_pos = fpos[2] + z_off

        # 4 full-scale brimming cedar crates side-by-side along the 2.40..2.52 m deck (zero corner clip!)
        x_span = 1.195 * float(fsx)
        xs = [-0.756 * x_span, -0.252 * x_span, 0.252 * x_span, 0.756 * x_span]
        for ci, sku in enumerate(neg_crates):
            if sku in catalog:
                wx = fpos[0] + xs[ci] + rng.uniform(-0.0025, 0.0025)
                wz = z_crate_neg + rng.uniform(-0.005, 0.005)
                out[sku].append(_make_pl([wx, deck_y, wz], rng.uniform(-1.4, 1.4)))
                zone_counts["produce_island"] += 1
        for ci, sku in enumerate(pos_crates):
            if sku in catalog:
                wx = fpos[0] + xs[ci] + rng.uniform(-0.0025, 0.0025)
                wz = z_crate_pos + rng.uniform(-0.005, 0.005)
                out[sku].append(_make_pl([wx, deck_y, wz], 180.0 + rng.uniform(-1.4, 1.4)))
                zone_counts["produce_island"] += 1

        # Raised center spine (`y = 0.920`): gourmet cross-merchandising companion bottles/jars
        # Flanks (|x| in [0.58..1.00]): tall olive oil / sparkling / OJ (clear of center chalkboard!)
        # Center (|x| in [0.12..0.34]): low marinara / pesto / kombucha (well below y=1.209 plaque!)
        # Face all spine hero labels cleanly toward -Z (entrance & produce_0..3 shopper side!)
        mid_y = float(deck_mid["y_top"])
        for fx_off, f_sku in [(-0.88, flank_items[0]), (-0.72, flank_items[0]), (0.72, flank_items[1]), (0.88, flank_items[1])]:
            if f_sku in catalog:
                wx = fpos[0] + fx_off * float(fsx)
                wz = fpos[2] + rng.uniform(-0.025, 0.025)
                out[f_sku].append(_make_pl([wx, mid_y, wz], rng.uniform(-8.0, 8.0)))
                zone_counts["produce_island"] += 1
        for mx_off, m_sku in [(-0.26, mid_items[0]), (-0.11, mid_items[0]), (0.11, mid_items[1]), (0.26, mid_items[1])]:
            if m_sku in catalog:
                wx = fpos[0] + mx_off * float(fsx)
                wz = fpos[2] + rng.uniform(-0.022, 0.022)
                out[m_sku].append(_make_pl([wx, mid_y, wz], rng.uniform(-6.0, 6.0)))
                zone_counts["produce_island"] += 1

    # --------------------------------------------------------------------------
    # ZONE 4: Bakery & Deli Counter (`deli-counter` at [22.165, 0.0, 15.20], yaw=0)
    # Showcase faces -X -> item local_yaw = +90.0 (item -Z faces -X into store!).
    # Low-profile croissants (0.103 m) & charcuterie pans (0.059 m) sit on the lower
    # chilled stainless deck (`y=0.940`) cleanly below the under-shelf LED bar, while
    # tall flagged marble cheese platters (0.175 m) sit unobstructed on the upper
    # floating glass shelf (`y=1.180`)!
    # --------------------------------------------------------------------------
    deli_decks = {d["name"]: d for d in surfaces["deli-counter"]["decks"]}
    for fpl in fixture_placements["deli-counter"]:
        # A. Chilled stainless deck (`y = 0.940`, x in [-1.42, -0.62], z in [-3.46, +3.46])
        chilled_y = float(deli_decks["chilled_stainless_deck"]["y_top"])
        chilled_items = [
            ("bakery-croissant-tray", -2.92),
            ("bakery-croissant-tray", -2.30),
            ("bakery-croissant-tray", -1.68),
            ("deli-charcuterie-pan", -0.95),
            ("deli-charcuterie-pan", -0.30),
            ("deli-charcuterie-pan", 0.35),
            ("deli-charcuterie-pan", 1.00),
            ("deli-charcuterie-pan", 1.65),
            ("deli-charcuterie-pan", 2.30),
            ("deli-charcuterie-pan", 2.95),
        ]
        for sku, lz in chilled_items:
            if sku in catalog:
                lx = -1.03 + rng.uniform(-0.02, 0.02)
                out[sku].append(_to_world_placement(fpl, (lx, chilled_y, lz), 90.0 + rng.uniform(-2.5, 2.5)))
                zone_counts["deli_bakery"] += 1

        # B. Floating clear glass mid-shelf (`y = 1.180`, x in [-1.26, -0.68], z in [-3.42, +3.42])
        glass_y = float(deli_decks["floating_glass_shelf"]["y_top"])
        glass_items = [
            ("bakery-croissant-tray", -2.85),
            ("bakery-croissant-tray", -2.10),
            ("bakery-croissant-tray", -1.35),
            ("deli-cheese-platter", -0.55),
            ("deli-cheese-platter", 0.20),
            ("deli-cheese-platter", 0.95),
            ("deli-cheese-platter", 1.70),
        ]
        for sku, lz in glass_items:
            if sku in catalog:
                lx = -0.95 + rng.uniform(-0.012, 0.012)
                out[sku].append(_to_world_placement(fpl, (lx, glass_y, lz), 90.0 + rng.uniform(-2.2, 2.2)))
                zone_counts["deli_bakery"] += 1
        # Chilled Greek yogurt parfait cups at the far end of the floating glass shelf
        if "yogurt-cup" in catalog:
            for uz in (2.48, 2.68, 2.88, 3.08):
                for ux in (-1.04, -0.88):
                    out["yogurt-cup"].append(
                        _to_world_placement(fpl, (ux, glass_y, uz), 90.0 + rng.uniform(-6.0, 6.0))
                    )
                    zone_counts["deli_bakery"] += 1

        # C. Rear oak butcher-block counter (`y = 0.955`, x in [+0.74, +1.46], z in [-3.48, -0.45])
        butcher_y = float(deli_decks["rear_butcher_block"]["y_top"])
        for sku, lz, lx in [
            ("bakery-sourdough-display", -3.02, 1.08),
            ("bakery-sourdough-display", -2.28, 1.10),
            ("bakery-sourdough-display", -1.54, 1.08),
            ("deli-cheese-platter", -0.82, 1.05),
        ]:
            if sku in catalog:
                out[sku].append(_to_world_placement(fpl, (lx, butcher_y, lz), 90.0 + rng.uniform(-4.0, 4.0)))
                zone_counts["deli_bakery"] += 1

        # D. Rear artisan oak bread shelves (`y = 1.420` and `y = 1.760`, x in [+1.10, +1.47], z in [-3.42, -1.38])
        # Uniform scale 0.68 keeps updated sourdough+baguette depth 0.354 m strictly inside [1.10, 1.47] (zero wall clip!)
        for shelf_key in ("rear_bread_shelf_lo", "rear_bread_shelf_hi"):
            sy = float(deli_decks[shelf_key]["y_top"])
            for lz in (-3.16, -2.66, -2.16):
                if "bakery-sourdough-display" in catalog:
                    out["bakery-sourdough-display"].append(
                        _to_world_placement(
                            fpl,
                            (1.250, sy, lz),
                            90.0 + rng.uniform(-1.6, 1.6),
                            item_scale=(0.68, 0.68, 0.68),
                        )
                    )
                    zone_counts["deli_bakery"] += 1
            if "bakery-croissant-tray" in catalog:
                out["bakery-croissant-tray"].append(
                    _to_world_placement(fpl, (1.280, sy, -1.64), 90.0 + rng.uniform(-1.6, 1.6))
                )
                zone_counts["deli_bakery"] += 1

    # --------------------------------------------------------------------------
    # ZONE 5: Checkout Lanes 0-2 (`checkout-lane` x 3)
    # A. Shopper impulse racks (`x in [0.415, 0.560]`, facing +X -> local_yaw = -90.0)
    # B. Live "currently being checked out" groceries on the conveyor belt (`y = 0.952`)!
    # --------------------------------------------------------------------------
    co_surf = surfaces["checkout-lane"]
    impulse_shelves = co_surf["impulse_rack_shelves"]
    conv_y = float(co_surf["conveyor_top_y"])

    impulse_plans: list[list[tuple[str, float]]] = [
        [("water-bottle-500ml", 1.0)],                                          # Tier 0 (y=0.28, h<=0.26)
        [("soda-can-citrus", 0.34), ("soda-can-cola", 0.33), ("soda-can-berry", 0.33)],  # Tier 1 (y=0.56)
        [("water-bottle-500ml", 0.55), ("kombucha-480ml", 0.45)],               # Tier 2 (y=0.84, h<=0.24)
        [("chips-sea-salt", 0.5), ("chips-tortilla", 0.5)],                     # Tier 3 (y=1.10, h<=0.30)
    ]

    # Angle conveyor groceries diagonally toward front-right (-Z/+X, yaw -28..-58 deg)
    # so crisp hero front labels face the checkout shopper & POS register sightline!
    conveyor_baskets: list[list[tuple[str, float, float, float]]] = [
        # Lane 0
        [
            ("cereal-granola", -0.14, 0.32, -32.0),
            ("milk-jug-halfgal", 0.06, 0.58, -48.0),
            ("pasta-rigatoni", -0.16, 0.86, -26.0),
            ("sauce-marinara", 0.04, 1.08, -42.0),
        ],
        # Lane 1
        [
            ("chips-sea-salt", -0.12, 0.36, -30.0),
            ("water-bottle-500ml", 0.07, 0.56, -45.0),
            ("coffee-mission", -0.10, 0.84, -36.0),
            ("oj-carton-fresh", 0.05, 1.12, -52.0),
        ],
        # Lane 2
        [
            ("oat-carton-original", -0.12, 0.38, -38.0),
            ("sparkling-glass-750ml", 0.06, 0.62, -46.0),
            ("soup-chowder", -0.14, 0.90, -28.0),
            ("yogurt-cup", 0.05, 1.14, -40.0),
        ],
    ]

    for li, fpl in enumerate(fixture_placements["checkout-lane"]):
        for shelf in impulse_shelves:
            ti = int(shelf["tier"])
            x_lo, x_hi = shelf["x_range"]
            z_lo, z_hi = shelf["z_range"]
            sku_blocks = impulse_plans[ti]
            _place_faced_line(
                rng=rng,
                catalog=catalog,
                out=out,
                zone_counts=zone_counts,
                zone_name="checkout_impulse",
                fixture_pl=fpl,
                span_start=float(z_lo) + 0.02,
                span_end=float(z_hi) - 0.02,
                y_top=float(shelf["y_top"]),
                headroom_m=float(shelf["headroom_m"]),
                front_coord=float(x_hi),
                back_limit=float(x_lo),
                axis="Z",
                face_sign=1.0,
                local_yaw_deg=-90.0,
                sku_blocks=sku_blocks,
                gap_m=0.014,
                max_yaw_jitter=1.6,
                max_pushback_m=0.005,
                missing_prob=0.04,
                second_row=False,
                front_lip_margin=0.016,
                sku_divider_m=0.012,
            )

        for sku, lx, lz, lyaw in conveyor_baskets[li % len(conveyor_baskets)]:
            if sku in catalog:
                out[sku].append(_to_world_placement(fpl, (lx, conv_y, lz), lyaw))
                zone_counts["checkout_conveyor"] += 1

    return out, dict(zone_counts)


# ==============================================================================
# Full Layout & Clearance Verification (Fixtures + Stocked Hero Goods!)
# ==============================================================================

def validate_layout_math(
    bounds_by_part: dict[str, tuple[list[float], list[float]]],
    placements: dict[str, list[dict[str, Any]]],
    parts_to_check: Sequence[str],
    goods_names: set[str] | None = None,
) -> tuple[list[str], dict[str, Any]]:
    """Validate EVERY fixture and EVERY stocked hero grocery placement against
    Bay Market's 25 collision boxes and all 42 Smart-Object interaction slots
    (`>= 0.35 m` XZ clearance).
    """
    errors: list[str] = []
    goods_set = goods_names or set()
    smart_pts = mc.iter_all_smart_object_points(mc.SMART_OBJECTS)
    min_clearance = float("inf")
    min_clearance_detail = ""
    checked_instances = 0

    for part_name in parts_to_check:
        if part_name not in bounds_by_part:
            errors.append(f"Missing bounds for part '{part_name}'")
            continue
        local_bounds = bounds_by_part[part_name]
        part_placements = placements.get(part_name, [])
        if not part_placements:
            errors.append(f"Part '{part_name}' has zero placements")
            continue

        is_good = part_name in goods_set
        allowed_box_ids = STOCKING_COLLISION_BOXES if is_good else mc.FIXTURE_CONTAINMENT_BOXES.get(part_name)

        for pi, pl in enumerate(part_placements):
            pos = pl["pos"]
            yaw = pl.get("yaw_deg", 0.0)
            scale = pl.get("scale", [1.0, 1.0, 1.0])
            w_lo, w_hi = mc.transform_aabb(local_bounds, pos, yaw, scale)
            checked_instances += 1

            # 1. Suspended parts must keep >= 2.70 m walking headroom
            if part_name in ("ceiling-troffer", "ceiling-troffer-warm", "department-sign"):
                if w_lo[1] < 2.70:
                    errors.append(
                        f"{part_name}[{pi}] headroom violation: min_y={w_lo[1]:.3f} < 2.70 m"
                    )
                continue

            if part_name == "storefront-sign":
                if w_lo[1] < 3.05:
                    errors.append(
                        f"storefront-sign[{pi}] canopy clearance violation: min_y={w_lo[1]:.3f} < 3.05 m"
                    )
                continue

            # Goods vertical sanity inside retail storey
            if is_good and (w_lo[1] < -0.005 or w_hi[1] > mc.CEILING_DROP_Y):
                errors.append(
                    f"{part_name}[{pi}] vertical bounds [{w_lo[1]:.3f}..{w_hi[1]:.3f}] outside retail [0..{mc.CEILING_DROP_Y}]"
                )

            # 2. Floor-standing fixture & stocked goods XZ containment inside designated collision box(es)
            if allowed_box_ids:
                contained = False
                for bid in allowed_box_ids:
                    blo, bhi = mc.COLLISION_BOXES[bid]
                    if (
                        w_lo[0] >= blo[0] - BOX_CONTAINMENT_TOLERANCE_M
                        and w_hi[0] <= bhi[0] + BOX_CONTAINMENT_TOLERANCE_M
                        and w_lo[2] >= blo[2] - BOX_CONTAINMENT_TOLERANCE_M
                        and w_hi[2] <= bhi[2] + BOX_CONTAINMENT_TOLERANCE_M
                    ):
                        contained = True
                        break
                if not contained:
                    errors.append(
                        f"{part_name}[{pi}] XZ [{w_lo[0]:.3f}..{w_hi[0]:.3f}, {w_lo[2]:.3f}..{w_hi[2]:.3f}] "
                        f"protrudes outside collision boxes {allowed_box_ids}"
                    )

            # 3. Minimum >= 0.35 m XZ clearance from ALL 42 Smart-Object interaction slots
            for slot_id, spt in smart_pts:
                dist = mc.point_to_aabb_xz_dist(spt[0], spt[2], w_lo, w_hi)
                if dist < min_clearance:
                    min_clearance = dist
                    min_clearance_detail = f"{part_name}[{pi}] <-> {slot_id} ({dist:.3f} m)"
                if dist < MIN_SMART_OBJECT_CLEARANCE_M - 1e-4:
                    errors.append(
                        f"{part_name}[{pi}] violates Smart-Object clearance against {slot_id} "
                        f"at ({spt[0]:.2f}, {spt[2]:.2f}): dist={dist:.3f} m < {MIN_SMART_OBJECT_CLEARANCE_M:.2f} m "
                        f"(part XZ=[{w_lo[0]:.3f}..{w_hi[0]:.3f}, {w_lo[2]:.3f}..{w_hi[2]:.3f}])"
                    )

    stats = {
        "checked_instances": checked_instances,
        "smart_object_count": len(smart_pts),
        "collision_box_count": len(mc.COLLISION_BOXES),
        "min_smart_object_clearance_m": round(min_clearance, 4) if min_clearance < 1e9 else None,
        "closest_pair": min_clearance_detail,
    }
    return errors, stats


# ==============================================================================
# Master Manifest Assembler & Verifier
# ==============================================================================

def assemble_and_validate(
    out_dir: Path,
    write_manifest: bool = True,
    parts_required: tuple[str, ...] = ALL_FIXTURE_PARTS,
    include_goods: bool = True,
) -> dict[str, Any]:
    """Inspect every exported GLB & 512x512 RGBA8 PNG, generate realistic stocked
    grocery placements across Bay Market, validate every placement against the 25
    collision boxes and 42 Smart-Object slots, and write `bay-market.provenance.json`.
    """
    out_dir = Path(out_dir).resolve()
    parts_dir = out_dir / "parts"
    goods_dir = out_dir / "goods"
    fixture_placements = load_fixture_placements()
    surfaces = load_placement_surfaces(parts_dir)
    errors: list[str] = []
    unique_tex_layers: set[tuple[str, str, str]] = set()

    # If `market-arch` also built a dedicated 3100K `ceiling-troffer-warm.glb`, split
    # the 18 ceiling troffer slots automatically across neutral (`troffer_z`) and warm (`gallery_warm`).
    effective_parts: list[str] = list(parts_required)
    warm_troffer_glb = parts_dir / "ceiling-troffer-warm.glb"
    if "ceiling-troffer" in effective_parts and warm_troffer_glb.is_file():
        warm_pls: list[dict[str, Any]] = []
        neutral_pls: list[dict[str, Any]] = []
        for pl in fixture_placements["ceiling-troffer"]:
            slot = (round(float(pl["pos"][0]), 2), round(float(pl["pos"][2]), 2))
            if slot in mc.CEILING_LED_WARM_SLOTS:
                warm_pls.append(pl)
            else:
                neutral_pls.append(pl)
        if warm_pls and neutral_pls:
            fixture_placements["ceiling-troffer"] = neutral_pls
            fixture_placements["ceiling-troffer-warm"] = warm_pls
            insert_at = effective_parts.index("ceiling-troffer") + 1
            effective_parts.insert(insert_at, "ceiling-troffer-warm")

    font_weights: set[str] = set()

    def _record_font_weights(components: list[dict[str, Any]]) -> None:
        for comp in components:
            if comp.get("kind") == "font":
                for f in comp.get("files", []):
                    stem = Path(f.get("file", "")).stem
                    if stem.startswith("overpass-"):
                        font_weights.add(stem[len("overpass-"):])

    def _record_tex_layers(tex_list: list[dict[str, Any]]) -> None:
        for spec in tex_list:
            unique_tex_layers.add((spec["albedo"]["sha256"], spec["normal"]["sha256"], spec["orm"]["sha256"]))

    # 1. Inspect shell & sliding doors (preserving shell's UV0 `textures[]`!)
    shell_glb = out_dir / "bay-market-shell.glb"
    shell_prov_p = out_dir / "bay-market-shell.provenance.json"
    door_l_glb = out_dir / "door-left.glb"
    door_r_glb = out_dir / "door-right.glb"

    for p in (shell_glb, door_l_glb, door_r_glb):
        if not p.is_file():
            raise FileNotFoundError(f"Missing expected GLB: {p}")

    shell_info = mc.inspect_glb(shell_glb)
    door_l_info = mc.inspect_glb(door_l_glb)
    door_r_info = mc.inspect_glb(door_r_glb)

    errors.extend(
        validate_materials(
            "bay-market-shell.glb",
            shell_info["materials"],
            allow_exterior_kit=True,
            mat_details=shell_info["material_details"],
        )
    )
    errors.extend(
        validate_materials(
            "door-left.glb",
            door_l_info["materials"],
            allow_exterior_kit=False,
            mat_details=door_l_info["material_details"],
        )
    )
    errors.extend(
        validate_materials(
            "door-right.glb",
            door_r_info["materials"],
            allow_exterior_kit=False,
            mat_details=door_r_info["material_details"],
        )
    )

    if shell_info["images"] != 0:
        errors.append(f"bay-market-shell.glb has {shell_info['images']} embedded images (expected 0)")
    if door_l_info["images"] != 0 or door_r_info["images"] != 0:
        errors.append("Sliding door GLBs must have 0 embedded images")

    shell_raw_tex: list[dict[str, Any]] = []
    if shell_prov_p.is_file():
        shell_prov_existing = json.loads(shell_prov_p.read_text(encoding="utf-8"))
        shell_raw_tex = shell_prov_existing.get("textures", [])
    shell_textures, shell_tex_errs = validate_and_normalize_textures("bay-market-shell.glb", shell_info, shell_raw_tex)
    errors.extend(shell_tex_errs)
    _record_tex_layers(shell_textures)

    # Verify door bounds stay strictly inside opening & track and don't overlap each other
    dl_lo, dl_hi = door_l_info["bounds"]
    dr_lo, dr_hi = door_r_info["bounds"]
    if dl_lo[0] < 10.40 or dl_hi[0] > 12.01:
        errors.append(f"door-left.glb X bounds [{dl_lo[0]:.4f}..{dl_hi[0]:.4f}] outside [10.40..12.01]")
    if dr_lo[0] < 11.99 or dr_hi[0] > 13.60:
        errors.append(f"door-right.glb X bounds [{dr_lo[0]:.4f}..{dr_hi[0]:.4f}] outside [11.99..13.60]")
    if dl_lo[2] < 0.12 or dl_hi[2] > 0.24 or dr_lo[2] < 0.12 or dr_hi[2] > 0.24:
        errors.append(
            f"Sliding door Z bounds out of track [0.12..0.24]: L={dl_lo[2]:.3f}..{dl_hi[2]:.3f}, "
            f"R={dr_lo[2]:.3f}..{dr_hi[2]:.3f}"
        )
    if dl_hi[0] > dr_lo[0] + 0.01:
        errors.append(f"door-left max_x ({dl_hi[0]:.4f}) overlaps door-right min_x ({dr_lo[0]:.4f})")

    # Verify shell spans 24x24 footprint and 23 m building height
    sh_lo, sh_hi = shell_info["bounds"]
    if sh_lo[0] < -0.50 or sh_hi[0] > 24.50 or sh_lo[2] < -0.50 or sh_hi[2] > 24.50:
        errors.append(f"bay-market-shell.glb XZ bounds {sh_lo}..{sh_hi} outside expected envelope")
    if sh_hi[1] < 22.5 or sh_hi[1] > 23.2:
        errors.append(f"bay-market-shell.glb top Y={sh_hi[1]:.3f} outside expected [22.5..23.2]")

    # 2. Inspect all modular architectural & fixture parts (preserving `textures[]` and `placement_surfaces`!)
    part_entries: list[dict[str, Any]] = []
    bounds_by_part: dict[str, tuple[list[float], list[float]]] = {}
    all_placements: dict[str, list[dict[str, Any]]] = {}
    total_assembled_tris = shell_info["triangles"] + door_l_info["triangles"] + door_r_info["triangles"]
    total_fixture_tris = total_assembled_tris
    total_unique_fixture_tris = 0
    total_fixture_instances = 0

    for pname in effective_parts:
        glb_p = parts_dir / f"{pname}.glb"
        if not glb_p.is_file():
            raise FileNotFoundError(f"Missing expected modular part GLB: {glb_p}")
        info = mc.inspect_glb(glb_p)
        if info["triangles"] <= 0:
            errors.append(f"parts/{pname}.glb has 0 triangles")
        if info["images"] != 0:
            errors.append(f"parts/{pname}.glb has {info['images']} embedded images (expected 0)")
        errors.extend(
            validate_materials(
                f"parts/{pname}.glb",
                info["materials"],
                allow_exterior_kit=False,
                mat_details=info["material_details"],
            )
        )

        prov_p = glb_p.with_suffix(".provenance.json")
        existing_prov: dict[str, Any] = {}
        if prov_p.is_file():
            existing_prov = json.loads(prov_p.read_text(encoding="utf-8"))
            src_text = existing_prov.get("source", f"Original Blender modular GLB for Bay Market ({pname})")
        else:
            src_text = f"Original Blender modular GLB for Bay Market ({pname})"

        part_textures, part_tex_errs = validate_and_normalize_textures(
            f"parts/{pname}.glb", info, existing_prov.get("textures", [])
        )
        errors.extend(part_tex_errs)
        _record_tex_layers(part_textures)

        bounds_by_part[pname] = (info["bounds"][0], info["bounds"][1])
        plist = fixture_placements[pname]
        all_placements[pname] = plist
        total_unique_fixture_tris += info["triangles"]
        total_fixture_instances += len(plist)
        inst_tris = info["triangles"] * len(plist)
        total_fixture_tris += inst_tris
        total_assembled_tris += inst_tris

        # Refresh sibling provenance while PRESERVING `textures` & `placement_surfaces`!
        extra_keep: dict[str, Any] = {}
        if part_textures:
            extra_keep["textures"] = part_textures
        if "placement_surfaces" in existing_prov:
            extra_keep["placement_surfaces"] = existing_prov["placement_surfaces"]
        if "components" in existing_prov:
            extra_keep["components"] = existing_prov["components"]
            _record_font_weights(existing_prov["components"])
        mc.write_part_provenance(
            glb_p,
            source=src_text,
            attribution=mc.ASSET_ATTRIBUTION_PART,
            extra=extra_keep if extra_keep else None,
        )

        entry: dict[str, Any] = {
            "name": pname,
            "url": mc.url_for_asset(glb_p),
            "sha256": info["sha256"],
            "bytes": info["bytes"],
            "triangles": info["triangles"],
            "placements": plist,
        }
        if part_textures:
            entry["textures"] = part_textures
        part_entries.append(entry)

    # 3. Discover, validate, and stock all 34 standalone AAA hero grocery assets!
    goods_catalog: dict[str, dict[str, Any]] = {}
    goods_names: set[str] = set()
    zone_counts: dict[str, int] = {}
    total_unique_goods_tris = 0
    total_goods_instances = 0
    total_goods_tris = 0

    if include_goods:
        goods_catalog, goods_errs = discover_goods_assets(goods_dir)
        errors.extend(goods_errs)
        goods_placements, zone_counts = stock_bay_market_placements(
            goods_catalog, fixture_placements, surfaces
        )
        for sku in sorted(goods_catalog):
            g = goods_catalog[sku]
            g_pls = goods_placements.get(sku, [])
            if not g_pls:
                errors.append(f"Hero grocery asset '{sku}' was not placed anywhere in Bay Market!")
                continue
            goods_names.add(sku)
            bounds_by_part[sku] = (g["bounds"][0], g["bounds"][1])
            all_placements[sku] = g_pls
            _record_tex_layers(g["textures"])
            _record_font_weights(g.get("components", []))
            total_unique_goods_tris += g["triangles"]
            total_goods_instances += len(g_pls)
            inst_tris = g["triangles"] * len(g_pls)
            total_goods_tris += inst_tris
            total_assembled_tris += inst_tris

            g_entry: dict[str, Any] = {
                "name": sku,
                "url": g["url"],
                "sha256": g["sha256"],
                "bytes": g["bytes"],
                "triangles": g["triangles"],
                "placements": g_pls,
            }
            if g["textures"]:
                g_entry["textures"] = g["textures"]
            part_entries.append(g_entry)

    # 4. Validate ALL fixture & hero grocery placements against 25 collision boxes & 42 Smart-Object slots
    all_checked_names = list(effective_parts) + sorted(goods_names)
    layout_errors, layout_stats = validate_layout_math(
        bounds_by_part, all_placements, all_checked_names, goods_names=goods_names
    )
    errors.extend(layout_errors)

    # Print full diagnostic summary table
    print("\n=== Bay Market AAA UV0 PBR Modular Assembly Summary ===")
    print(
        f"  Shell:       bay-market-shell.glb ({shell_info['bytes']:,} B, "
        f"{shell_info['triangles']:,} tris, {len(shell_textures)} UV0 tex sets)"
    )
    print(f"  Door Left:   door-left.glb ({door_l_info['bytes']:,} B, {door_l_info['triangles']:,} tris)")
    print(f"  Door Right:  door-right.glb ({door_r_info['bytes']:,} B, {door_r_info['triangles']:,} tris)")
    print("\n  --- Architecture & Fixtures ---")
    for entry in part_entries:
        if entry["name"] in goods_names:
            continue
        n_inst = len(entry["placements"])
        inst_tris = entry["triangles"] * n_inst
        ntex = len(entry.get("textures", []))
        print(
            f"  Part {entry['name']:<24} {entry['bytes']:>9,} B | "
            f"{entry['triangles']:>6,} tris x {n_inst:>3} = {inst_tris:>8,} tris | tex={ntex}"
        )
    if goods_names:
        print("\n  --- Standalone AAA Hero Grocery Assets ---")
        for entry in part_entries:
            if entry["name"] not in goods_names:
                continue
            n_inst = len(entry["placements"])
            inst_tris = entry["triangles"] * n_inst
            ntex = len(entry.get("textures", []))
            cat = goods_catalog[entry["name"]]["category"]
            print(
                f"  [{cat:<6}] {entry['name']:<25} {entry['bytes']:>8,} B | "
                f"{entry['triangles']:>5,} tris x {n_inst:>3} = {inst_tris:>8,} tris | tex={ntex}"
            )
    print("\n  --- Totals & Budgets ---")
    print(f"  Unique arch/fixture parts:  {len(effective_parts)} ({total_fixture_instances} instances, {total_fixture_tris:,} tris)")
    print(f"  Unique hero grocery SKUs:   {len(goods_names)} ({total_goods_instances} instances, {total_goods_tris:,} tris)")
    if zone_counts:
        z_str = ", ".join(f"{k}={v}" for k, v in sorted(zone_counts.items()))
        print(f"  Stocking by zone:           {z_str}")
    print(f"  Total placed instances:     {total_fixture_instances + total_goods_instances:,}")
    print(f"  Total assembled triangles:  {total_assembled_tris:,}")
    print(f"  Deduplicated GPU 512px tex: {len(unique_tex_layers)} layers (RGBA8 albedo+normal+orm)")
    print(
        f"  Layout verification:        {layout_stats['checked_instances']} instances, "
        f"{layout_stats['collision_box_count']} collision boxes, "
        f"{layout_stats['smart_object_count']} Smart-Object slots, "
        f"min clearance = {layout_stats['min_smart_object_clearance_m']} m ({layout_stats['closest_pair']})"
    )

    if errors:
        print("\n[build_all] VALIDATION FAILED:")
        for err in errors[:60]:
            print(f"  ERROR: {err}")
        if len(errors) > 60:
            print(f"  ... and {len(errors) - 60} more error(s)")
        raise RuntimeError(f"Bay Market validation failed with {len(errors)} error(s)")

    # Refresh door provenance manifests with exact Blender-exported metrics
    door_l_prov = mc.write_part_provenance(
        door_l_glb,
        source="Original Blender modular glTF 2.0 model generated by scripts/blender-buildings/supermarket/build_market_signage_doors.py",
        attribution=mc.ASSET_ATTRIBUTION_PART,
    )
    door_r_prov = mc.write_part_provenance(
        door_r_glb,
        source="Original Blender modular glTF 2.0 model generated by scripts/blender-buildings/supermarket/build_market_signage_doors.py",
        attribution=mc.ASSET_ATTRIBUTION_PART,
    )

    manifest: dict[str, Any] = {
        "source": "Original Blender modular glTF 2.0 assembly generated by scripts/blender-buildings/supermarket/build_all.py",
        "license": mc.ASSET_LICENSE,
        "attribution": mc.ASSET_ATTRIBUTION_BUILDING,
        "building_id": mc.BUILDING_ID,
        "name": mc.BUILDING_NAME,
        "address": mc.BUILDING_ADDRESS,
        "url": mc.url_for_asset(shell_glb),
        "sha256": shell_info["sha256"],
        "bytes": shell_info["bytes"],
        "triangles": shell_info["triangles"],
        "assembled_triangles": total_assembled_tris,
        "footprint_m": [mc.WIDTH_M, mc.DEPTH_M],
        "ceiling_height_m": mc.CEILING_H,
        "building_height_m": mc.BUILDING_H,
        "doors": {
            "left": door_l_prov,
            "right": door_r_prov,
            "slide_distance_m": mc.DOOR_SLIDE_DISTANCE_M,
            "trigger_center_local": mc.DOOR_TRIGGER_CENTER_LOCAL,
            "trigger_radius_m": mc.DOOR_TRIGGER_RADIUS_M,
        },
        "boxes": mc.COLLISION_BOXES,
        "practical_lights": mc.PRACTICAL_LIGHTS,
        "smart_objects": mc.SMART_OBJECTS,
        "parts": part_entries,
    }
    if shell_textures:
        manifest["textures"] = shell_textures
    if font_weights:
        manifest["components"] = [mf.provenance_component(
            font_weights,
            used=(
                "lettering of the labels, price tags, signs and menus in the parts' and goods' "
                "texture maps and the storefront sign's letters (each asset's provenance lists its own)"
            ),
        )]

    if write_manifest:
        if font_weights:
            mf.write_licence_file()
        prov_path = out_dir / "bay-market.provenance.json"
        prov_path.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        print(f"\n[build_all] Updated {prov_path} (ALL checks PASSED!)")
    else:
        print("\n[build_all] Validation PASSED (--no-manifest: bay-market.provenance.json not modified)")

    return manifest


# ==============================================================================
# Blender Cycles Assembly Preview Renderer (binds external UV0 PBR PNGs!)
# ==============================================================================

def render_assembly_previews(blender: Path, out_dir: Path, preview_dir: Path) -> None:
    """Import every exported Bay Market GLB (shell + doors + fixtures + stocked hero
    goods) at its exact manifest `(pos, yaw_deg, scale)`, bind its external 512x512
    albedo/normal/ORM PNGs, and render diagnostic Cycles previews OUTSIDE the repo.
    """
    preview_dir = Path(preview_dir).resolve()
    if preview_dir.is_relative_to(mc.REPO_ROOT.resolve()):
        raise ValueError("Keep Blender preview renders outside the git repository checkout (e.g. scratch dir).")
    preview_dir.mkdir(parents=True, exist_ok=True)

    helper_py = preview_dir / "_render_bay_market_preview.py"
    helper_py.write_text(
        '''
import json, math, sys
from pathlib import Path
import bpy
from mathutils import Euler, Vector

out_dir = Path(sys.argv[sys.argv.index("--") + 1])
preview_dir = Path(sys.argv[sys.argv.index("--") + 2])
repo_root = Path(sys.argv[sys.argv.index("--") + 3])

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
img_cache = {}

def load_img(rel_url: str, colorspace: str = "sRGB"):
    key = (rel_url, colorspace)
    if key in img_cache:
        return img_cache[key]
    p = repo_root / "public" / rel_url.lstrip("/")
    img = bpy.data.images.load(str(p), check_existing=True)
    try:
        img.colorspace_settings.name = colorspace
    except Exception:
        pass
    img_cache[key] = img
    return img

def _mat_base_name(name: str) -> str:
    if len(name) > 4 and name[-4] == "." and name[-3:].isdigit():
        return name[:-4]
    return name

def bind_textures(objs, tex_specs):
    if not tex_specs:
        return
    by_mat = {t["material"]: t for t in tex_specs}
    bound = set()
    for o in objs:
        if o.type != "MESH":
            continue
        for mat in o.data.materials:
            if mat is None or id(mat) in bound:
                continue
            spec = by_mat.get(mat.name) or by_mat.get(_mat_base_name(mat.name))
            if spec is None or not getattr(mat, "node_tree", None):
                continue
            bound.add(id(mat))
            tree = mat.node_tree
            bsdf = tree.nodes.get("Principled BSDF")
            if bsdf is None:
                continue
            alb_node = tree.nodes.new("ShaderNodeTexImage")
            alb_node.image = load_img(spec["albedo"]["url"], "sRGB")
            bc_sock = bsdf.inputs.get("Base Color")
            if bc_sock is not None:
                base_val = tuple(bc_sock.default_value)
                if max(base_val[:3]) < 0.99:
                    mix = tree.nodes.new("ShaderNodeMix")
                    mix.data_type = "RGBA"
                    mix.blend_type = "MULTIPLY"
                    mix.inputs["Factor"].default_value = 1.0
                    mix.inputs["B"].default_value = base_val
                    tree.links.new(alb_node.outputs["Color"], mix.inputs["A"])
                    tree.links.new(mix.outputs["Result"], bc_sock)
                else:
                    tree.links.new(alb_node.outputs["Color"], bc_sock)
            orm_node = tree.nodes.new("ShaderNodeTexImage")
            orm_node.image = load_img(spec["orm"]["url"], "Non-Color")
            sep = tree.nodes.new("ShaderNodeSeparateColor")
            tree.links.new(orm_node.outputs["Color"], sep.inputs["Color"])
            if bsdf.inputs.get("Roughness") is not None:
                tree.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
            if bsdf.inputs.get("Metallic") is not None:
                tree.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
            nrm_node = tree.nodes.new("ShaderNodeTexImage")
            nrm_node.image = load_img(spec["normal"]["url"], "Non-Color")
            nmap = tree.nodes.new("ShaderNodeNormalMap")
            nmap.inputs["Strength"].default_value = float(spec.get("normal_strength", 1.0))
            tree.links.new(nrm_node.outputs["Color"], nmap.inputs["Color"])
            if bsdf.inputs.get("Normal") is not None:
                tree.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

def import_template(path: Path, tex_specs):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(path))
    added = [o for o in bpy.data.objects if o not in before]
    bind_textures(added, tex_specs)
    meshes = [o for o in added if o.type == "MESH"]
    # Keep mesh datablocks + local world matrices, remove raw imported wrappers
    template = [(o.data, o.matrix_world.copy()) for o in meshes]
    for o in added:
        bpy.data.objects.remove(o, do_unlink=True)
    return template

def place_template(name, template, loc=(0,0,0), yaw_deg=0.0, scale=(1,1,1)):
    bx, by, bz = loc[0], -loc[2], loc[1]
    sx, sy, sz = scale[0], scale[2], scale[1]
    rot = Euler((0.0, 0.0, math.radians(yaw_deg)), "XYZ").to_matrix().to_4x4()
    from mathutils import Matrix
    smat = Matrix.Diagonal((sx, sy, sz, 1.0))
    tmat = Matrix.Translation((bx, by, bz))
    xf = tmat @ rot @ smat
    for i, (me, local_m) in enumerate(template):
        obj = bpy.data.objects.new(f"{name}_{i}", me)
        scene.collection.objects.link(obj)
        obj.matrix_world = xf @ local_m

manifest = json.loads((out_dir / "bay-market.provenance.json").read_text())

shell_tpl = import_template(out_dir / "bay-market-shell.glb", manifest.get("textures", []))
place_template("shell", shell_tpl)
for dname in ("door-left.glb", "door-right.glb"):
    dp = out_dir / dname
    if dp.is_file():
        place_template(dp.stem, import_template(dp, []))

for entry in manifest.get("parts", []):
    pp = repo_root / "public" / entry["url"].lstrip("/")
    if not pp.is_file():
        continue
    tpl = import_template(pp, entry.get("textures", []))
    for pi, pl in enumerate(entry.get("placements", [])):
        place_template(f"{entry['name']}_{pi}", tpl, pl["pos"], pl.get("yaw_deg", 0.0), pl.get("scale", [1,1,1]))

sun_data = bpy.data.lights.new("Sun", type="SUN")
sun_data.energy = 3.0
sun_obj = bpy.data.objects.new("Sun", sun_data)
scene.collection.objects.link(sun_obj)
sun_obj.rotation_euler = (math.radians(52), math.radians(-18), math.radians(38))

for lx, lz in [(6.5, 5.0), (17.5, 6.5), (8.0, 15.0), (14.5, 15.0), (12.8, 21.2), (20.0, 15.0)]:
    ld = bpy.data.lights.new(f"Fill_{lx}_{lz}", type="POINT")
    ld.energy = 850.0
    ld.shadow_soft_size = 0.55
    lo = bpy.data.objects.new(f"Fill_{lx}_{lz}", ld)
    scene.collection.objects.link(lo)
    lo.location = (lx, -lz, 3.80)

world = bpy.data.worlds.new("PreviewWorld")
scene.world = world
if hasattr(world, "use_nodes") and world.node_tree is None:
    world.use_nodes = True
bg = world.node_tree.nodes.get("Background") if world.node_tree else None
if bg:
    bg.inputs[0].default_value = (0.45, 0.58, 0.75, 1.0)
    bg.inputs[1].default_value = 0.75

cam_data = bpy.data.cameras.new("Cam")
cam_obj = bpy.data.objects.new("Cam", cam_data)
scene.collection.objects.link(cam_obj)
scene.camera = cam_obj

scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 16
scene.cycles.use_adaptive_sampling = True
scene.cycles.use_denoising = False
scene.cycles.max_bounces = 4
scene.cycles.diffuse_bounces = 2
scene.cycles.glossy_bounces = 2
scene.cycles.transparent_max_bounces = 6

scene.render.resolution_x = 960
scene.render.resolution_y = 540
scene.render.image_settings.file_format = "PNG"

def shoot(filename, eye_g, target_g, lens=28.0):
    cam_data.lens = lens
    e = Vector((eye_g[0], -eye_g[2], eye_g[1]))
    t = Vector((target_g[0], -target_g[2], target_g[1]))
    cam_obj.location = e
    direction = (t - e).normalized()
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.render.filepath = str(preview_dir / filename)
    bpy.ops.render.render(write_still=True)

shoot("01-interior-overview.png", (14.8, 1.85, 2.2), (7.8, 1.25, 13.8), lens=24.0)
shoot("02-cooler-water-closeup.png", (12.75, 1.28, 21.35), (12.75, 1.18, 22.95), lens=35.0)
shoot("03-dry-goods-aisle.png", (7.85, 1.22, 13.0), (6.95, 1.10, 12.85), lens=32.0)
shoot("04-produce-deli-overview.png", (17.2, 1.65, 4.4), (20.4, 1.05, 12.5), lens=26.0)
print(f"[preview] Rendered 4 diagnostic PNGs to {preview_dir}")
''',
        encoding="utf-8",
    )
    run_blender_script(blender, helper_py, [str(out_dir.resolve()), str(preview_dir), str(mc.REPO_ROOT)])


# ==============================================================================
# CLI Entrypoint
# ==============================================================================

def _expand_stages(raw: str | None) -> set[str]:
    if not raw:
        return {"shell", "signage", "fixtures", "goods-drinks", "goods-pantry", "goods-fresh", "validate"}
    stages: set[str] = set()
    for tok in raw.split(","):
        s = tok.strip().lower()
        if not s:
            continue
        if s == "goods":
            stages.update({"goods-drinks", "goods-pantry", "goods-fresh"})
        else:
            stages.add(s)
    return stages


def main() -> None:
    ap = argparse.ArgumentParser(description="Build, stock, and validate modular AAA Bay Market Blender GLBs")
    ap.add_argument("--blender", default=None, help="Path to Blender executable")
    ap.add_argument("--out", type=Path, default=mc.SUPERMARKET_OUT_DIR, help="Output directory")
    ap.add_argument(
        "--only",
        default=None,
        help=(
            "Comma-separated stages: shell,signage,fixtures,goods,goods-drinks,"
            "goods-pantry,goods-fresh,validate (default: all)"
        ),
    )
    ap.add_argument(
        "--validate-only",
        action="store_true",
        help="Validate layout math & Smart-Object clearances without running Blender or writing manifest",
    )
    ap.add_argument(
        "--no-manifest",
        action="store_true",
        help="Do not overwrite bay-market.provenance.json",
    )
    ap.add_argument(
        "--render-preview",
        type=Path,
        default=None,
        help="Optional output directory OUTSIDE repo for Blender Cycles assembly preview PNGs",
    )
    args = ap.parse_args()

    out_dir = args.out.resolve()
    parts_dir = out_dir / "parts"
    goods_dir = out_dir / "goods"

    if args.validate_only:
        fixture_placements = load_fixture_placements()
        surfaces = load_placement_surfaces(parts_dir)
        bounds_by_part: dict[str, tuple[list[float], list[float]]] = dict(mc.PART_EXPECTED_BOUNDS)
        all_placements: dict[str, list[dict[str, Any]]] = dict(fixture_placements)
        goods_names: set[str] = set()
        if goods_dir.is_dir():
            catalog, g_errs = discover_goods_assets(goods_dir)
            if g_errs:
                for e in g_errs:
                    print(f"  ERROR: {e}")
                sys.exit(1)
            g_pls, zone_counts = stock_bay_market_placements(catalog, fixture_placements, surfaces)
            for sku, g in catalog.items():
                bounds_by_part[sku] = (g["bounds"][0], g["bounds"][1])
                all_placements[sku] = g_pls[sku]
                goods_names.add(sku)
            print("Zone stocking counts:", json.dumps(zone_counts, indent=2, sort_keys=True))
        errors, stats = validate_layout_math(
            bounds_by_part,
            all_placements,
            list(ALL_FIXTURE_PARTS) + sorted(goods_names),
            goods_names=goods_names,
        )
        print("=== Bay Market Pure-Python Dry-Run Layout Validation ===")
        print(json.dumps(stats, indent=2))
        if errors:
            for e in errors[:50]:
                print(f"  ERROR: {e}")
            sys.exit(1)
        print("DRY-RUN VALIDATION PASSED (all fixtures & stocked goods inside collision boxes & >= 0.35 m from all 42 Smart-Object slots!)")
        return

    stages = _expand_stages(args.only)
    parts_dir.mkdir(parents=True, exist_ok=True)
    goods_dir.mkdir(parents=True, exist_ok=True)

    blender_stages = {"shell", "signage", "fixtures", "goods-drinks", "goods-pantry", "goods-fresh"}
    need_blender = bool(stages & blender_stages) or args.render_preview is not None
    blender = find_blender(args.blender) if need_blender else None

    if "shell" in stages:
        assert blender is not None
        run_blender_script(blender, SCRIPT_DIR / "build_market_shell.py", ["--out", str(out_dir)])

    if "signage" in stages:
        assert blender is not None
        run_blender_script(blender, SCRIPT_DIR / "build_market_signage_doors.py", ["--out", str(out_dir)])

    if "fixtures" in stages:
        assert blender is not None
        run_blender_script(blender, SCRIPT_DIR / "build_market_fixtures.py", ["--out", str(parts_dir)])

    if "goods-drinks" in stages:
        assert blender is not None
        run_python_script(SCRIPT_DIR / "assets" / "drinks" / "generate_textures.py")
        run_blender_script(blender, SCRIPT_DIR / "assets" / "drinks" / "build_drinks.py")

    if "goods-pantry" in stages:
        assert blender is not None
        run_python_script(SCRIPT_DIR / "assets" / "pantry" / "generate_textures.py")
        run_blender_script(blender, SCRIPT_DIR / "assets" / "pantry" / "build_pantry_goods.py")

    if "goods-fresh" in stages:
        assert blender is not None
        run_blender_script(blender, SCRIPT_DIR / "assets" / "fresh" / "build_all_fresh.py", ["--out", str(goods_dir / "fresh")])

    if "validate" in stages:
        if args.only and "fixtures" not in stages and not (parts_dir / "produce-island.glb").is_file():
            assemble_and_validate(out_dir, write_manifest=False, parts_required=SHELL_PARTS, include_goods=False)
        else:
            assemble_and_validate(
                out_dir,
                write_manifest=not args.no_manifest,
                parts_required=ALL_FIXTURE_PARTS,
                include_goods=True,
            )

    if args.render_preview is not None:
        assert blender is not None
        render_assembly_previews(blender, out_dir, args.render_preview)


if __name__ == "__main__":
    main()
