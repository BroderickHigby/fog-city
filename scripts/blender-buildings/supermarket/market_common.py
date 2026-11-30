#!/usr/bin/env python3
"""Shared Blender 4.2+/4.5+/5.1 utilities, material palette, coordinate math,
Bay Market layout constants, and glTF 2.0 (.glb) export/inspection helpers.

This module can be imported BOTH inside headless Blender (with `bpy`/`bmesh`)
AND in standard Python 3 (for `build_all.py` orchestration, GLB binary
verification, provenance generation, and collision/Smart-Object clearance tests).

Coordinate Convention (matches `scripts/blender-buildings/README.md`,
`export_beaver_furniture_parts.py`, and `native/eo-app/src/supermarket.rs`):
  - Game / glTF local frame (right-handed, +Y up):
      +X in [0, 24.0]  = along Howard Street frontage (ring[1] -> ring[2])
      +Y in [0, 23.0]  = height above ground floor (0..4.5 m retail; 4.5..23 m upper)
      +Z in [0, 24.0]  = into store along 2nd Street frontage (ring[1] -> ring[0])
  - Blender authoring frame (right-handed, +Z up):
      game_to_blender(gx, gy, gz) = (gx, -gz, gy)
      blender_to_game(bx, by, bz) = (bx, bz, -by)
    When exported with `bpy.ops.export_scene.gltf(export_yup=True)`, Blender's
    exporter maps `(bx, by, bz) -> (bx, bz, -by) = (gx, gy, gz)` with det = +1
    (orientation-preserving pure rotation; face winding and normals stay exact).
  - Placement yaw (`yaw_deg` in `bay-market.provenance.json`):
      Right-handed rotation around +Y (`Mat3::from_rotation_y(rad)`):
        rx = sx * cos(rad) + sz * sin(rad)
        rz = -sx * sin(rad) + sz * cos(rad)
      Transform order in `supermarket.rs`: local scale -> yaw_deg -> + pos -> world.

Material Contract (verified in `native/eo-assets/src/glb.rs`, `authored.rs`,
`draw.wgsl`, and `native/eo-app/src/supermarket.rs`):
  - Two supported material paths in Bay Market GLBs:
    1. **UV0 512x512 RGBA8 PBR materials (`F_UV0_MAPS`)**: declared in the
       manifest's `textures` array (`material`, `albedo`, `normal`, `orm`,
       `normal_strength`). `supermarket.rs` cooks any GLB with non-empty
       `textures` via `eo_assets::glb::cook_glb_with_uv0` (requiring `TEXCOORD_0`
       on EVERY primitive in that GLB!) and shades `s.albedo = alb.rgb * m.base.rgb`
       with `rough_flatten = 0.0` (`orm.r = AO`, `orm.g = Roughness`, `orm.b = Metallic`,
       OpenGL +Y tangent-space normal). Set `baseColorFactor = [1, 1, 1, 1]` on
       opaque UV-mapped materials so authored textures render true colors, and
       low-diffuse crystal tint + `alphaMode: BLEND` on clear PET/glass materials.
       Texture PNGs stay external 512x512 RGBA8 files (hash-verified at load;
       GLBs stay lean with `images == 0`).
    2. **Scalar PBR & exterior kit materials**: `bay-*` interior trims/metals/wood
       with zero fake self-emissive lift (true physical emissive ONLY on actual
       light emitters: ceiling LED troffers, cooler LED strips, deli accent strips,
       checkout POS screens, illuminated signage), `AlphaMode::Blend` translucent
       glass (`F_BLEND | F_GLASS` Fresnel), and exterior shell kit materials
       (`brick-running-bond@8d5342`, `cast-stone@cfc7b8`, `membrane-roof@5a5d62`,
       `glass-low-iron@e8f5fa`, `glass-clear@bcd0dc`).
  - NEVER use `glazed-tile`, `painted-steel`, `signage@`, `anodized-aluminium`,
    or `int-plaster` on interior surfaces (which double-darken or remap to `glass-shell`).
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import struct
import sys
from pathlib import Path
from typing import Any, Iterable, Sequence

try:
    import bpy  # type: ignore
    import bmesh  # type: ignore
    from mathutils import Euler, Matrix, Vector  # type: ignore

    HAS_BPY = True
except ImportError:
    bpy = None  # type: ignore
    bmesh = None  # type: ignore
    Euler = None  # type: ignore
    Matrix = None  # type: ignore
    Vector = None  # type: ignore
    HAS_BPY = False


# ==============================================================================
# Repository paths & Bay Market canonical constants
# ==============================================================================

REPO_ROOT = Path(__file__).resolve().parents[3]


def pillow_python() -> str:
    """The Python 3 with Pillow the texture generators run under (Blender's own may lack it):
    `EO_PILLOW_PYTHON`, else the first `python3` on PATH (no fixed system path)."""
    import os
    import shutil

    return os.environ.get("EO_PILLOW_PYTHON") or shutil.which("python3") or "python3"
SUPERMARKET_OUT_DIR = REPO_ROOT / "public" / "assets" / "buildings" / "supermarket"
SUPERMARKET_PARTS_DIR = SUPERMARKET_OUT_DIR / "parts"
SUPERMARKET_GOODS_DIR = SUPERMARKET_OUT_DIR / "goods"
SUPERMARKET_TEXTURES_DIR = SUPERMARKET_OUT_DIR / "textures"
SUPERMARKET_URL_PREFIX = "/assets/buildings/supermarket"

BUILDING_ID = "79377222"
BUILDING_NAME = "Bay Market"
BUILDING_ADDRESS = "182 2nd Street, San Francisco, CA"
ASSET_LICENSE = "MIT"
ASSET_ATTRIBUTION_BUILDING = (
    "Earth Online contributors. Siting from the recorded OpenStreetMap footprint "
    "79377222 (182 2nd Street) in sf-city.json.gz."
)
ASSET_ATTRIBUTION_PART = "Earth Online contributors."

WIDTH_M = 24.0
DEPTH_M = 24.0
CEILING_H = 4.5
CEILING_DROP_Y = 4.30  # Underside of T-bar acoustic drop ceiling
BUILDING_H = 23.0
WALL_T = 0.26

# Automatic sliding glass door geometry & trigger constants
DOOR_SLIDE_DISTANCE_M = 1.45
DOOR_TRIGGER_CENTER_LOCAL = [12.0, 0.0, 0.0]
DOOR_TRIGGER_RADIUS_M = 3.6
DOOR_LEFT_X0 = 10.44
DOOR_LEFT_X1 = 11.995
DOOR_RIGHT_X0 = 12.005
DOOR_RIGHT_X1 = 13.56
DOOR_Y0 = 0.015
DOOR_Y1 = 2.43
DOOR_Z0 = 0.14
DOOR_Z1 = 0.22

# Forbidden kit / remapped material prefixes for interior & fixture assets
FORBIDDEN_INTERIOR_MATERIAL_PREFIXES = (
    "glazed-tile",
    "painted-steel",
    "signage",
    "anodized-aluminium",
    "int-plaster",
)

# Exact 25 collision boxes preserved from `bay-market.provenance.json`
# Index 0 = ground floor slab (excluded from navmesh local_obstacles by supermarket.rs)
# Indices 1..10 = perimeter walls, piers, storefronts
# Indices 11..24 = interior fixture zones
COLLISION_BOXES: list[list[list[float]]] = [
    [[0.0, -0.4, 0.0], [24.0, 0.0, 24.0]],        # 0: floor slab
    [[0.0, 0.0, 23.74], [24.0, 4.5, 24.0]],       # 1: rear wall (+Z)
    [[23.74, 0.0, 0.0], [24.0, 4.5, 24.0]],       # 2: East party wall (+X)
    [[0.0, 0.0, 0.0], [0.65, 4.5, 0.65]],         # 3: NW corner pier
    [[23.35, 0.0, 0.0], [24.0, 4.5, 0.65]],       # 4: NE corner pier
    [[0.0, 0.0, 23.35], [0.65, 4.5, 24.0]],       # 5: SW corner pier
    [[9.95, 0.0, 0.0], [10.4, 4.5, 0.4]],         # 6: entrance left jamb pier
    [[13.6, 0.0, 0.0], [14.05, 4.5, 0.4]],        # 7: entrance right jamb pier
    [[0.65, 0.0, 0.0], [9.95, 4.5, 0.26]],        # 8: Howard St left storefront
    [[14.05, 0.0, 0.0], [23.35, 4.5, 0.26]],      # 9: Howard St right storefront
    [[0.0, 0.0, 0.65], [0.26, 4.5, 23.35]],       # 10: 2nd St corner storefront
    [[14.8, 0.0, 0.6], [17.85, 1.05, 2.55]],      # 11: cart corral & basket stand
    [[1.96, 0.0, 2.76], [3.2, 1.55, 5.84]],       # 12: checkout lane 0
    [[4.76, 0.0, 2.76], [6.0, 1.55, 5.84]],       # 13: checkout lane 1
    [[7.56, 0.0, 2.76], [8.8, 1.55, 5.84]],       # 14: checkout lane 2
    [[15.4, 0.0, 5.6], [18.2, 1.05, 7.2]],        # 15: produce island 0
    [[19.4, 0.0, 5.6], [22.0, 1.05, 7.2]],        # 16: produce island 1
    [[15.4, 0.0, 8.2], [18.2, 1.05, 9.6]],        # 17: produce island 2
    [[19.4, 0.0, 8.2], [22.0, 1.05, 9.6]],        # 18: produce island 3
    [[2.4, 0.0, 11.0], [3.4, 1.98, 19.4]],        # 19: gondola aisle 1
    [[6.0, 0.0, 11.0], [7.0, 1.98, 19.4]],        # 20: gondola aisle 2
    [[9.6, 0.0, 11.0], [10.6, 1.98, 19.4]],       # 21: gondola aisle 3
    [[13.2, 0.0, 11.0], [14.2, 1.98, 19.4]],      # 22: gondola aisle 4
    [[20.61, 0.0, 11.56], [23.72, 1.55, 18.84]],  # 23: deli & bakery counter
    [[1.68, 0.0, 22.41], [22.12, 2.7, 23.7]],     # 24: rear refrigerated coolers
]

# Ceiling linear LED grid positions (6 runs x 3 rows = 18 ceiling troffers, all 2.4 m along local Z)
CEILING_LED_XS = [3.0, 6.6, 10.2, 13.8, 17.5, 21.0]
CEILING_LED_ZS = [4.7, 12.6, 19.4]

# 3-Temperature California Specialty-Grocer Lighting Zones + Phase 3 Accents:
#   - Warm 3050K gallery (`[1.0, 0.80, 0.54]`, kind="gallery_warm"):
#       Produce islands, bakery sourdough wall, deli showcase, and oak checkout lanes
#   - Warm 2900K spun-copper pendant (`[1.0, 0.74, 0.44]`, kind="pendant_warm"):
#       6 hanging copper dome pendants over produce islands (4) & oak checkout lanes (2)
#   - Clean 3500K warm-neutral LED (`[1.0, 0.90, 0.76]`, kind="troffer_z"):
#       Center dry-goods aisles 1-4 and main concourse runs
#   - Warm 3300K under-shelf wash (`[1.0, 0.85, 0.64]`, kind="undershelf_led"):
#       Mid-aisle dry-goods under-shelf LED wash along Gondola Aisles 1-4
#   - Crisp 5800K ice-cool vertical LED (`[0.72, 0.91, 1.0]`, kind="cooler_cool"):
#       Rear refrigerated beverage & dairy cooler wall
LIGHT_COLOR_GALLERY_WARM = [1.0, 0.80, 0.54]
LIGHT_COLOR_PENDANT_WARM = [1.0, 0.74, 0.44]
LIGHT_COLOR_AISLE_NEUTRAL = [1.0, 0.90, 0.76]
LIGHT_COLOR_UNDERSHELF_WARM = [1.0, 0.85, 0.64]
LIGHT_COLOR_COOLER_ICE = [0.72, 0.91, 1.0]

# Exact XZ centers of the 6 hanging spun-copper dome pendants (`bay-market-shell.glb`:
# bottom rim y=2.66, bulb y=2.75; practical light placed cleanly below rim at y=2.58).
COPPER_PENDANT_XZS: list[tuple[float, float]] = [
    (16.80, 6.40),  # Produce island 0
    (20.70, 6.40),  # Produce island 1
    (16.80, 8.90),  # Produce island 2
    (20.70, 8.90),  # Produce island 3
    (5.38, 4.30),   # Oak checkout lane 1
    (8.18, 4.30),   # Oak checkout lane 2
]

# Mid-aisle under-shelf dry-goods wash stations `(x, z, intensity)` along Gondola Aisles 1-4
# (y=1.92 sits cleanly at top-cap height so downward-angled wash illuminates Tiers 0-4 evenly).
UNDERSHELF_WASH_SLOTS: list[tuple[float, float, float]] = [
    (4.70, 13.40, 5.2),   # Aisle 1-2 corridor (north bays)
    (4.70, 17.00, 5.2),   # Aisle 1-2 corridor (south bays)
    (8.30, 13.40, 5.8),   # Aisle 2-3 corridor (Shot B dry-goods hero wall!)
    (8.30, 17.00, 5.4),   # Aisle 2-3 corridor (south bays)
    (11.90, 13.40, 5.2),  # Aisle 3-4 corridor (north bays)
    (11.90, 17.00, 5.2),  # Aisle 3-4 corridor (south bays)
    (14.95, 13.40, 4.6),  # Gondola 4 +X main concourse (north bays)
    (14.95, 17.00, 4.6),  # Gondola 4 +X main concourse (south bays)
]

CEILING_LED_WARM_SLOTS: set[tuple[float, float]] = {
    (3.0, 4.7),   # Checkout lane 0
    (6.6, 4.7),   # Checkout lanes 1-2
    (10.2, 4.7),  # Front oak checkout / entrance concourse
    (17.5, 4.7),  # Produce island 0
    (21.0, 4.7),  # Produce island 1
    (17.5, 12.6), # Produce islands 2-3 / deli approach
    (21.0, 12.6), # Bakery sourdough wall & deli front
    (21.0, 19.4), # Rear deli & charcuterie
}


def build_practical_lights() -> list[dict[str, Any]]:
    """Return the 37 calibrated practical interior lights for Bay Market (< MAX_INTERIOR_LIGHTS=64).

    Light `kind` tags drive area-light orientation & shape in `eo-app`/`sky_light.wgsl`:
      - `"troffer_z"`:      2.4 m horizontal ceiling LED troffer along local Z (3500K warm-neutral)
      - `"gallery_warm"`:   2.4 m horizontal gallery/deli warm LED along local Z (3050K warm)
      - `"pendant_warm"`:   Compact downward spun-copper dome pendant pool (2900K warm, 6 fixtures)
      - `"undershelf_led"`: 2.4 m horizontal dry-goods under-shelf wash along local Z (3300K warm, 8 runs)
      - `"cooler_cool"`:    1.6 m vertical cooler mullion LED strip along world +Y (5800K ice-cool)
    """
    lights: list[dict[str, Any]] = []
    for lx in CEILING_LED_XS:
        for lz in CEILING_LED_ZS:
            slot = (round(lx, 2), round(lz, 2))
            is_warm = slot in CEILING_LED_WARM_SLOTS
            lights.append(
                {
                    "pos": [slot[0], 4.02, slot[1]],
                    "color": list(LIGHT_COLOR_GALLERY_WARM if is_warm else LIGHT_COLOR_AISLE_NEUTRAL),
                    "intensity": 18.5 if is_warm else 17.5,
                    "radius_m": 9.0,
                    "kind": "gallery_warm" if is_warm else "troffer_z",
                }
            )
    # Warm 3050K showcase accent over the curved glass deli & bakery display (runs along local Z)
    lights.append(
        {
            "pos": [21.2, 2.2, 15.2],
            "color": list(LIGHT_COLOR_GALLERY_WARM),
            "intensity": 15.0,
            "radius_m": 7.5,
            "kind": "gallery_warm",
        }
    )
    # 4 evenly-spaced 5800K ice-cool cooler lights pulled back from the glass (z=21.35)
    # so all 12 cooler doors glow crisply with zero inverse-square label hotspots.
    for lx in (3.6, 8.8, 14.0, 19.2):
        lights.append(
            {
                "pos": [lx, 1.85, 21.35],
                "color": list(LIGHT_COLOR_COOLER_ICE),
                "intensity": 7.2,
                "radius_m": 7.0,
                "kind": "cooler_cool",
            }
        )
    # 6 warm 2900K spun-copper hanging dome pendants over produce islands (4) & oak checkouts (2)
    for px, pz in COPPER_PENDANT_XZS:
        lights.append(
            {
                "pos": [px, 2.58, pz],
                "color": list(LIGHT_COLOR_PENDANT_WARM),
                "intensity": 9.0,
                "radius_m": 5.0,
                "kind": "pendant_warm",
            }
        )
    # 8 subtle warm 3300K dry-goods under-shelf LED wash runs along Gondola Aisles 1-4
    for ux, uz, uint in UNDERSHELF_WASH_SLOTS:
        lights.append(
            {
                "pos": [ux, 1.92, uz],
                "color": list(LIGHT_COLOR_UNDERSHELF_WARM),
                "intensity": uint,
                "radius_m": 4.5,
                "kind": "undershelf_led",
            }
        )
    return lights


PRACTICAL_LIGHTS: list[dict[str, Any]] = build_practical_lights()

# Canonical 42 Smart-Object interaction slots (2 cart + 22 shelf + 18 checkout = 42, plus entrance)
SMART_OBJECTS: dict[str, Any] = {
    "entrance": {
        "local": [12.0, 0.0, 0.0],
        "approach_outside_local": [12.0, 0.0, -1.5],
        "vestibule_inside_local": [12.0, 0.0, 1.5],
        "opening_width_m": 3.2,
        "trigger_radius_m": 3.6,
    },
    "cart_dispensers": [
        {"id": "cart_corral_0", "local": [15.5, 0.0, 2.9], "facing": [0.0, -1.0]},
        {"id": "basket_stand_1", "local": [17.2, 0.0, 2.9], "facing": [0.0, -1.0]},
    ],
    "shelf_browse_slots": [
        {"id": "produce_0", "zone": "produce", "local": [16.8, 0.0, 5.0], "facing": [0.0, 1.0]},
        {"id": "produce_1", "zone": "produce", "local": [20.7, 0.0, 5.0], "facing": [0.0, 1.0]},
        {"id": "produce_2", "zone": "produce", "local": [16.8, 0.0, 7.7], "facing": [0.0, 1.0]},
        {"id": "produce_3", "zone": "produce", "local": [20.7, 0.0, 7.7], "facing": [0.0, 1.0]},
        {"id": "aisle1_a", "zone": "cereal", "local": [4.1, 0.0, 13.0], "facing": [-1.0, 0.0]},
        {"id": "aisle1_b", "zone": "cereal", "local": [4.1, 0.0, 17.0], "facing": [-1.0, 0.0]},
        {"id": "aisle2_a", "zone": "pasta", "local": [5.3, 0.0, 13.5], "facing": [1.0, 0.0]},
        {"id": "aisle2_b", "zone": "pasta", "local": [5.3, 0.0, 17.5], "facing": [1.0, 0.0]},
        {"id": "aisle2_c", "zone": "pasta", "local": [7.7, 0.0, 13.0], "facing": [-1.0, 0.0]},
        {"id": "aisle2_d", "zone": "pasta", "local": [7.7, 0.0, 17.0], "facing": [-1.0, 0.0]},
        {"id": "aisle3_a", "zone": "snacks", "local": [8.9, 0.0, 13.5], "facing": [1.0, 0.0]},
        {"id": "aisle3_b", "zone": "snacks", "local": [8.9, 0.0, 17.5], "facing": [1.0, 0.0]},
        {"id": "aisle3_c", "zone": "snacks", "local": [11.3, 0.0, 13.0], "facing": [-1.0, 0.0]},
        {"id": "aisle3_d", "zone": "snacks", "local": [11.3, 0.0, 17.0], "facing": [-1.0, 0.0]},
        {"id": "aisle4_a", "zone": "coffee", "local": [12.5, 0.0, 13.5], "facing": [1.0, 0.0]},
        {"id": "aisle4_b", "zone": "coffee", "local": [12.5, 0.0, 17.5], "facing": [1.0, 0.0]},
        {"id": "deli_0", "zone": "deli", "local": [19.7, 0.0, 13.5], "facing": [1.0, 0.0]},
        {"id": "deli_1", "zone": "deli", "local": [19.7, 0.0, 16.8], "facing": [1.0, 0.0]},
        {"id": "cooler_0", "zone": "dairy", "local": [4.5, 0.0, 21.5], "facing": [0.0, 1.0]},
        {"id": "cooler_1", "zone": "dairy", "local": [9.0, 0.0, 21.5], "facing": [0.0, 1.0]},
        {"id": "cooler_2", "zone": "beverages", "local": [14.0, 0.0, 21.5], "facing": [0.0, 1.0]},
        {"id": "cooler_3", "zone": "beverages", "local": [18.5, 0.0, 21.5], "facing": [0.0, 1.0]},
    ],
    "checkout_lanes": [
        {
            "lane": 0,
            "cashier_local": [1.6, 0.0, 4.1],
            "shopper_local": [3.55, 0.0, 4.1],
            "queue_locals": [[3.55, 0.0, 5.2], [3.55, 0.0, 6.3], [3.55, 0.0, 7.4], [3.55, 0.0, 8.5]],
        },
        {
            "lane": 1,
            "cashier_local": [4.4, 0.0, 4.1],
            "shopper_local": [6.35, 0.0, 4.1],
            "queue_locals": [[6.35, 0.0, 5.2], [6.35, 0.0, 6.3], [6.35, 0.0, 7.4], [6.35, 0.0, 8.5]],
        },
        {
            "lane": 2,
            "cashier_local": [7.2, 0.0, 4.1],
            "shopper_local": [9.15, 0.0, 4.1],
            "queue_locals": [[9.15, 0.0, 5.2], [9.15, 0.0, 6.3], [9.15, 0.0, 7.4], [9.15, 0.0, 8.5]],
        },
    ],
}


# ==============================================================================
# Canonical Modular Part Placements (Single Source of Truth)
# ==============================================================================

def _placement(pos: Sequence[float], yaw_deg: float = 0.0, scale: Sequence[float] = (1.0, 1.0, 1.0)) -> dict[str, Any]:
    return {
        "pos": [round(float(pos[0]), 4), round(float(pos[1]), 4), round(float(pos[2]), 4)],
        "yaw_deg": round(float(yaw_deg), 4),
        "scale": [round(float(scale[0]), 4), round(float(scale[1]), 4), round(float(scale[2]), 4)],
    }


# Shell / signage / ceiling parts authored by `build_market_signage_doors.py`
SHELL_PART_PLACEMENTS: dict[str, list[dict[str, Any]]] = {
    "storefront-sign": [
        _placement([0.0, 0.0, 0.0], 0.0),
    ],
    "ceiling-troffer": [
        _placement([lx, CEILING_DROP_Y, lz], 0.0)
        for lx in CEILING_LED_XS
        for lz in CEILING_LED_ZS
    ],
    "department-sign": [
        _placement([0.0, 0.0, 0.0], 0.0),
    ],
}

# Fixture & stocked-goods parts authored by `build_market_fixtures.py` (synced with #125)
FIXTURE_PART_PLACEMENTS: dict[str, list[dict[str, Any]]] = {
    "produce-island": [
        _placement([16.80, 0.0, 6.40], 0.0, [1.05, 1.0, 1.09]),
        _placement([20.70, 0.0, 6.40], 180.0, [1.0, 1.0, 1.09]),
        _placement([16.80, 0.0, 8.90], 180.0, [1.05, 1.0, 1.0]),
        _placement([20.70, 0.0, 8.90], 0.0, [1.0, 1.0, 1.0]),
    ],
    "cooler-bay": [
        _placement([2.55 + i * 1.70, 0.0, 23.055], 180.0)
        for i in range(12)
    ],
    "deli-counter": [
        _placement([22.165, 0.0, 15.20], 0.0),
    ],
    "gondola-aisle": [
        _placement([gx, 0.0, gz], 0.0 if (ai + bi) % 2 == 0 else 180.0)
        for ai, gx in enumerate([2.9, 6.5, 10.1, 13.7])
        for bi, gz in enumerate([12.76, 15.20, 17.64])
    ],
    "gondola-endcap": [
        *[
            _placement([gx, 0.0, 11.29], 180.0)
            for gx in [2.9, 6.5, 10.1, 13.7]
        ],
        *[
            _placement([gx, 0.0, 19.11], 0.0)
            for gx in [2.9, 6.5, 10.1, 13.7]
        ],
    ],
    "checkout-lane": [
        _placement([cx, 0.0, 4.30], 0.0)
        for cx in [2.58, 5.38, 8.18]
    ],
    "cart-corral": [
        _placement([16.32, 0.0, 1.57], 0.0),
    ],
    "shopping-cart": [
        _placement([cx, 0.0, cz], 0.0)
        for cx in [15.30, 16.16]
        for cz in [1.14, 1.52, 1.90]
    ],
}

# Expected max local AABB envelopes `[lo, hi]` for every modular part (for clearance validation)
PART_EXPECTED_BOUNDS: dict[str, tuple[list[float], list[float]]] = {
    "storefront-sign": ([-0.35, 3.10, -1.55], [24.20, 4.48, 24.20]),
    "ceiling-troffer": ([-0.22, -0.34, -1.25], [0.22, 0.02, 1.25]),
    "ceiling-troffer-warm": ([-0.22, -0.34, -1.25], [0.22, 0.02, 1.25]),
    "department-sign": ([2.0, 2.75, 2.5], [21.0, 4.35, 22.5]),
    "produce-island": ([-1.28, 0.0, -0.68], [1.28, 1.52, 0.68]),
    "cooler-bay": ([-0.85, 0.0, -0.625], [0.85, 2.42, 0.625]),
    "deli-counter": ([-1.52, 0.0, -3.60], [1.52, 2.90, 3.60]),
    "gondola-aisle": ([-0.48, 0.0, -1.22], [0.48, 1.98, 1.22]),
    "gondola-endcap": ([-0.49, 0.0, -0.25], [0.49, 1.98, 0.25]),
    "checkout-lane": ([-0.60, 0.0, -1.52], [0.60, 2.50, 1.52]),
    "cart-corral": ([-1.50, 0.0, -0.95], [1.50, 1.05, 0.95]),
    "shopping-cart": ([-0.27, 0.0, -0.42], [0.27, 1.02, 0.42]),
}

# Which collision box indices each floor-standing fixture part belongs to
FIXTURE_CONTAINMENT_BOXES: dict[str, list[int]] = {
    "produce-island": [15, 16, 17, 18],
    "cooler-bay": [24],
    "deli-counter": [23],
    "gondola-aisle": [19, 20, 21, 22],
    "gondola-endcap": [19, 20, 21, 22],
    "checkout-lane": [12, 13, 14],
    "cart-corral": [11],
    "shopping-cart": [11],
}

ALL_PART_PLACEMENTS: dict[str, list[dict[str, Any]]] = {
    **SHELL_PART_PLACEMENTS,
    **FIXTURE_PART_PLACEMENTS,
}


# ==============================================================================
# Pure-Python Color, Coordinate, and Placement Transform Helpers
# ==============================================================================

def srgb_to_linear(c: float) -> float:
    c = max(0.0, min(1.0, float(c)))
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_to_linear(h: str) -> tuple[float, float, float]:
    h = h.strip().lstrip("#")
    r = srgb_to_linear(int(h[0:2], 16) / 255.0)
    g = srgb_to_linear(int(h[2:4], 16) / 255.0)
    b = srgb_to_linear(int(h[4:6], 16) / 255.0)
    return (round(r, 5), round(g, 5), round(b, 5))


def game_to_blender(x: float, y: float, z: float) -> tuple[float, float, float]:
    """Map game/glTF Y-up `(gx, gy, gz)` to Blender Z-up `(bx, by, bz) = (gx, -gz, gy)`."""
    return (float(x), -float(z), float(y))


def blender_to_game(bx: float, by: float, bz: float) -> tuple[float, float, float]:
    """Map Blender Z-up `(bx, by, bz)` to game/glTF Y-up `(gx, gy, gz) = (bx, bz, -by)`."""
    return (float(bx), float(bz), -float(by))


# Convenient short aliases
g2b = game_to_blender
b2g = blender_to_game


def transform_game_point(
    pt: Sequence[float],
    pos: Sequence[float],
    yaw_deg: float = 0.0,
    scale: Sequence[float] = (1.0, 1.0, 1.0),
) -> tuple[float, float, float]:
    """Apply exact `supermarket.rs` placement transform: scale -> +Y yaw -> +pos."""
    sx = float(pt[0]) * float(scale[0])
    sy = float(pt[1]) * float(scale[1])
    sz = float(pt[2]) * float(scale[2])
    rad = math.radians(float(yaw_deg))
    c, s = math.cos(rad), math.sin(rad)
    rx = sx * c + sz * s
    rz = -sx * s + sz * c
    return (rx + float(pos[0]), sy + float(pos[1]), rz + float(pos[2]))


def transform_aabb(
    bounds: Sequence[Sequence[float]],
    pos: Sequence[float],
    yaw_deg: float = 0.0,
    scale: Sequence[float] = (1.0, 1.0, 1.0),
) -> tuple[list[float], list[float]]:
    """Transform an 8-corner local AABB by placement `(pos, yaw_deg, scale)` in game frame."""
    lo_in, hi_in = bounds[0], bounds[1]
    mn = [math.inf, math.inf, math.inf]
    mx = [-math.inf, -math.inf, -math.inf]
    for xi in (lo_in[0], hi_in[0]):
        for yi in (lo_in[1], hi_in[1]):
            for zi in (lo_in[2], hi_in[2]):
                tx, ty, tz = transform_game_point((xi, yi, zi), pos, yaw_deg, scale)
                mn[0] = min(mn[0], tx)
                mn[1] = min(mn[1], ty)
                mn[2] = min(mn[2], tz)
                mx[0] = max(mx[0], tx)
                mx[1] = max(mx[1], ty)
                mx[2] = max(mx[2], tz)
    return (mn, mx)


def point_to_aabb_xz_dist(px: float, pz: float, box_lo: Sequence[float], box_hi: Sequence[float]) -> float:
    """Euclidean XZ distance from point `(px, pz)` to axis-aligned box (0 if inside)."""
    dx = max(box_lo[0] - px, 0.0, px - box_hi[0])
    dz = max(box_lo[2] - pz, 0.0, pz - box_hi[2])
    return math.hypot(dx, dz)


def iter_all_smart_object_points(smart_objects: dict[str, Any] = SMART_OBJECTS) -> list[tuple[str, list[float]]]:
    """Return all 42 interior Smart-Object anchor points `(label, [x, y, z])`."""
    pts: list[tuple[str, list[float]]] = []
    for slot in smart_objects.get("cart_dispensers", []):
        pts.append((slot["id"], slot["local"]))
    for slot in smart_objects.get("shelf_browse_slots", []):
        pts.append((slot["id"], slot["local"]))
    for cl in smart_objects.get("checkout_lanes", []):
        lane = cl["lane"]
        pts.append((f"checkout_{lane}_cashier", cl["cashier_local"]))
        pts.append((f"checkout_{lane}_shopper", cl["shopper_local"]))
        for qi, qp in enumerate(cl.get("queue_locals", [])):
            pts.append((f"checkout_{lane}_queue_{qi}", qp))
    return pts


def parse_blender_script_args(default_out: Path = SUPERMARKET_OUT_DIR) -> Any:
    """Parse CLI args after Blender's `--` separator (or standard `sys.argv`)."""
    import argparse

    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=default_out, help="Output directory for exported GLBs")
    ap.add_argument("--blend", type=Path, default=None, help="Optional .blend path to save for inspection")
    return ap.parse_args(argv)


# ==============================================================================
# Pure-Python glTF 2.0 (.glb) Inspector & Provenance Helpers
# ==============================================================================

def inspect_glb(glb_path: Path | str) -> dict[str, Any]:
    """Parse a binary glTF 2.0 (.glb) file without `bpy` and return ground-truth metadata.

    Verifies GLB magic/version, counts exact triangles & vertices, computes exact
    global AABB across all scene nodes (respecting node transforms), lists material
    names & alpha modes, and computes SHA-256 + byte length.
    """
    path = Path(glb_path)
    raw = path.read_bytes()
    if len(raw) < 20 or raw[0:4] != b"glTF":
        raise ValueError(f"{path}: invalid glTF magic header")
    version, total_len = struct.unpack_from("<II", raw, 4)
    if version != 2 or total_len != len(raw):
        raise ValueError(f"{path}: unexpected GLB version {version} or length {total_len} != {len(raw)}")
    json_len, json_type = struct.unpack_from("<I4s", raw, 12)
    if json_type != b"JSON":
        raise ValueError(f"{path}: first chunk is not JSON")
    doc = json.loads(raw[20 : 20 + json_len].decode("utf-8"))

    bin_offset = 20 + json_len
    bin_blob = b""
    if bin_offset + 8 <= len(raw):
        bin_len, bin_type = struct.unpack_from("<I4s", raw, bin_offset)
        if bin_type == b"BIN\x00":
            bin_blob = raw[bin_offset + 8 : bin_offset + 8 + bin_len]

    accessors = doc.get("accessors", [])
    buffer_views = doc.get("bufferViews", [])
    meshes = doc.get("meshes", [])
    nodes = doc.get("nodes", [])
    scenes = doc.get("scenes", [])
    materials = doc.get("materials", [])

    def _mat4_mul(a: list[float], b: list[float]) -> list[float]:
        # Column-major 4x4 (glTF convention)
        out = [0.0] * 16
        for c in range(4):
            for r in range(4):
                out[c * 4 + r] = sum(a[k * 4 + r] * b[c * 4 + k] for k in range(4))
        return out

    def _node_matrix(node: dict[str, Any]) -> list[float]:
        if "matrix" in node:
            return [float(v) for v in node["matrix"]]
        t = node.get("translation", [0.0, 0.0, 0.0])
        q = node.get("rotation", [0.0, 0.0, 0.0, 1.0])
        s = node.get("scale", [1.0, 1.0, 1.0])
        qx, qy, qz, qw = [float(v) for v in q]
        xx, yy, zz = qx * qx, qy * qy, qz * qz
        xy, xz, yz = qx * qy, qx * qz, qy * qz
        wx, wy, wz = qw * qx, qw * qy, qw * qz
        sx, sy, sz = [float(v) for v in s]
        return [
            (1.0 - 2.0 * (yy + zz)) * sx, (2.0 * (xy + wz)) * sx, (2.0 * (xz - wy)) * sx, 0.0,
            (2.0 * (xy - wz)) * sy, (1.0 - 2.0 * (xx + zz)) * sy, (2.0 * (yz + wx)) * sy, 0.0,
            (2.0 * (xz + wy)) * sz, (2.0 * (yz - wx)) * sz, (1.0 - 2.0 * (xx + yy)) * sz, 0.0,
            float(t[0]), float(t[1]), float(t[2]), 1.0,
        ]

    def _xform_pt(m: list[float], x: float, y: float, z: float) -> tuple[float, float, float]:
        return (
            m[0] * x + m[4] * y + m[8] * z + m[12],
            m[1] * x + m[5] * y + m[9] * z + m[13],
            m[2] * x + m[6] * y + m[10] * z + m[14],
        )

    def _read_positions(acc_idx: int) -> list[tuple[float, float, float]]:
        acc = accessors[acc_idx]
        bv = buffer_views[acc["bufferView"]]
        stride = bv.get("byteStride", 12)
        base = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
        count = acc["count"]
        pts = []
        for i in range(count):
            off = base + i * stride
            pts.append(struct.unpack_from("<fff", bin_blob, off))
        return pts

    ident = [
        1.0, 0.0, 0.0, 0.0,
        0.0, 1.0, 0.0, 0.0,
        0.0, 0.0, 1.0, 0.0,
        0.0, 0.0, 0.0, 1.0,
    ]
    scene_idx = doc.get("scene", 0)
    root_nodes = scenes[scene_idx].get("nodes", []) if scenes else []
    stack: list[tuple[int, list[float]]] = [(ni, ident) for ni in root_nodes]

    total_tris = 0
    total_verts = 0
    primitives = 0
    all_primitives_have_uv0 = True
    missing_uv0_materials: set[str] = set()
    mn = [math.inf, math.inf, math.inf]
    mx = [-math.inf, -math.inf, -math.inf]

    while stack:
        ni, parent_m = stack.pop()
        node = nodes[ni]
        world_m = _mat4_mul(parent_m, _node_matrix(node))
        for ch in node.get("children", []):
            stack.append((ch, world_m))
        if "mesh" not in node:
            continue
        if node.get("name", "").startswith("shadow-proxy"):
            continue
        mesh = meshes[node["mesh"]]
        for prim in mesh.get("primitives", []):
            mode = prim.get("mode", 4)
            if mode != 4:
                raise ValueError(f"{path}: non-triangle primitive mode {mode}")
            attrs = prim["attributes"]
            if "TEXCOORD_0" not in attrs:
                all_primitives_have_uv0 = False
                mi = prim.get("material")
                mname = materials[mi].get("name", f"mat_{mi}") if (mi is not None and 0 <= mi < len(materials)) else "<default>"
                missing_uv0_materials.add(mname)
            pos_acc_idx = attrs["POSITION"]
            pos_acc = accessors[pos_acc_idx]
            nv = int(pos_acc["count"])
            total_verts += nv
            if "indices" in prim:
                ni_cnt = int(accessors[prim["indices"]]["count"])
            else:
                ni_cnt = nv
            total_tris += ni_cnt // 3
            primitives += 1
            if bin_blob:
                for px, py, pz in _read_positions(pos_acc_idx):
                    wx, wy, wz = _xform_pt(world_m, px, py, pz)
                    mn[0] = min(mn[0], wx)
                    mn[1] = min(mn[1], wy)
                    mn[2] = min(mn[2], wz)
                    mx[0] = max(mx[0], wx)
                    mx[1] = max(mx[1], wy)
                    mx[2] = max(mx[2], wz)
            elif "min" in pos_acc and "max" in pos_acc:
                lo_a, hi_a = pos_acc["min"], pos_acc["max"]
                for xi in (lo_a[0], hi_a[0]):
                    for yi in (lo_a[1], hi_a[1]):
                        for zi in (lo_a[2], hi_a[2]):
                            wx, wy, wz = _xform_pt(world_m, xi, yi, zi)
                            mn[0] = min(mn[0], wx)
                            mn[1] = min(mn[1], wy)
                            mn[2] = min(mn[2], wz)
                            mx[0] = max(mx[0], wx)
                            mx[1] = max(mx[1], wy)
                            mx[2] = max(mx[2], wz)

    if not math.isfinite(mn[0]):
        mn = [0.0, 0.0, 0.0]
        mx = [0.0, 0.0, 0.0]

    mat_names = [m.get("name", "") for m in materials]
    mat_details: dict[str, dict[str, Any]] = {}
    for m in materials:
        pbr = m.get("pbrMetallicRoughness", {})
        mname = m.get("name", "")
        em = [round(float(v), 5) for v in m.get("emissiveFactor", [0.0, 0.0, 0.0])]
        em_str = float(
            m.get("extensions", {})
            .get("KHR_materials_emissive_strength", {})
            .get("emissiveStrength", 1.0)
        )
        mat_details[mname] = {
            "base_color": [round(float(v), 5) for v in pbr.get("baseColorFactor", [1.0, 1.0, 1.0, 1.0])],
            "roughness": round(float(pbr.get("roughnessFactor", 1.0)), 5),
            "metallic": round(float(pbr.get("metallicFactor", 1.0)), 5),
            "emissive": em,
            "emissive_strength": round(em_str, 5),
            "alpha_mode": m.get("alphaMode", "OPAQUE"),
            "double_sided": bool(m.get("doubleSided", False)),
        }
    return {
        "bytes": len(raw),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "triangles": total_tris,
        "vertices": total_verts,
        "primitives": primitives,
        "materials": mat_names,
        "material_details": mat_details,
        "all_primitives_have_uv0": all_primitives_have_uv0 and primitives > 0,
        "missing_uv0_materials": sorted(missing_uv0_materials),
        "bounds": [[round(v, 4) for v in mn], [round(v, 4) for v in mx]],
        "images": len(doc.get("images", [])),
    }


def url_for_asset(asset_path: Path | str) -> str:
    """Compute the game's `/assets/...` URL for any file under `public/` (GLB or PNG)."""
    resolved = Path(asset_path).resolve()
    pub = (REPO_ROOT / "public").resolve()
    try:
        rel = resolved.relative_to(pub)
        return "/" + rel.as_posix()
    except ValueError:
        if resolved.parent.name in ("parts", "textures"):
            return f"{SUPERMARKET_URL_PREFIX}/{resolved.parent.name}/{resolved.name}"
        if resolved.parent.parent.name == "goods":
            return f"{SUPERMARKET_URL_PREFIX}/goods/{resolved.parent.name}/{resolved.name}"
        return f"{SUPERMARKET_URL_PREFIX}/{resolved.name}"


url_for_glb = url_for_asset


def asset_ref_for_file(path: Path | str) -> dict[str, Any]:
    """Build a hash-verified `{url, sha256, bytes}` AssetRef dict for any file on disk."""
    p = Path(path).resolve()
    raw = p.read_bytes()
    return {
        "url": url_for_asset(p),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "bytes": len(raw),
    }


def verify_png_rgba8_512(png_path: Path | str) -> dict[str, Any]:
    """Validate that `png_path` is a genuine 512x512 8-bit RGBA PNG (`RGBA8`), returning
    its `{url, sha256, bytes, width, height, bit_depth, color_type}` metadata.
    """
    p = Path(png_path).resolve()
    raw = p.read_bytes()
    if len(raw) < 33 or raw[:8] != b"\x89PNG\r\n\x1a\n" or raw[12:16] != b"IHDR":
        raise ValueError(f"{p}: not a valid PNG file")
    width, height, bit_depth, color_type = struct.unpack_from(">IIBB", raw, 16)
    if width != 512 or height != 512:
        raise ValueError(f"{p}: PNG dimensions {width}x{height} != 512x512")
    if bit_depth != 8 or color_type != 6:
        raise ValueError(
            f"{p}: PNG format bit_depth={bit_depth}, color_type={color_type} "
            "(expected 8-bit RGBA8: bit_depth=8, color_type=6)"
        )
    return {
        "url": url_for_asset(p),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "bytes": len(raw),
        "width": width,
        "height": height,
        "bit_depth": bit_depth,
        "color_type": color_type,
    }


def make_texture_spec(
    material: str,
    albedo_path: Path | str,
    normal_path: Path | str,
    orm_path: Path | str,
    normal_strength: float = 1.0,
) -> dict[str, Any]:
    """Verify three 512x512 RGBA8 PNG maps and emit a `PartTextureSpec` dict matching `supermarket.rs`."""
    alb = verify_png_rgba8_512(albedo_path)
    nrm = verify_png_rgba8_512(normal_path)
    orm = verify_png_rgba8_512(orm_path)
    return {
        "material": str(material),
        "albedo": {"url": alb["url"], "sha256": alb["sha256"], "bytes": alb["bytes"]},
        "normal": {"url": nrm["url"], "sha256": nrm["sha256"], "bytes": nrm["bytes"]},
        "orm": {"url": orm["url"], "sha256": orm["sha256"], "bytes": orm["bytes"]},
        "normal_strength": round(float(normal_strength), 4),
    }


def write_part_provenance(
    glb_path: Path | str,
    source: str,
    attribution: str = ASSET_ATTRIBUTION_PART,
    extra: dict[str, Any] | None = None,
    preserve_existing_keys: Sequence[str] = ("textures", "placement_surfaces"),
) -> dict[str, Any]:
    """Inspect a GLB and write its sibling `<stem>.provenance.json` deterministically.

    Preserves existing `textures` and `placement_surfaces` entries unless explicitly
    supplied in `extra`, so re-hashing a GLB never drops UV0 PBR bindings.
    """
    glb_p = Path(glb_path).resolve()
    prov_path = glb_p.with_suffix(".provenance.json")
    existing: dict[str, Any] = {}
    if prov_path.is_file():
        try:
            existing = json.loads(prov_path.read_text(encoding="utf-8"))
        except Exception:
            existing = {}

    info = inspect_glb(glb_p)
    prov: dict[str, Any] = {
        "source": source,
        "license": ASSET_LICENSE,
        "attribution": attribution,
        "url": url_for_asset(glb_p),
        "sha256": info["sha256"],
        "bytes": info["bytes"],
        "triangles": info["triangles"],
        "bounds": info["bounds"],
    }
    for key in preserve_existing_keys:
        if key in existing and (extra is None or key not in extra):
            prov[key] = existing[key]
    if extra:
        prov.update(extra)
    prov_path.write_text(json.dumps(prov, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return prov


# ==============================================================================
# Blender-Only Scene, Material, Geometry & Export Utilities
# ==============================================================================

def _require_bpy() -> None:
    if not HAS_BPY:
        raise RuntimeError(
            "This helper requires running inside headless Blender "
            "(blender --background --factory-startup --python-exit-code 1 --python ...)."
        )


def reset_scene() -> None:
    """Clear all objects, meshes, curves, materials, and collections for a clean deterministic build."""
    _require_bpy()
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # Ensure scene has a clean default world and unit metric scale
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


clear_scene = reset_scene


def ensure_collection(name: str):
    """Get or create a top-level collection linked to the active scene."""
    _require_bpy()
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


def _set_input(bsdf, names: Sequence[str], value: Any) -> bool:
    for n in names:
        sock = bsdf.inputs.get(n)
        if sock is not None:
            sock.default_value = value
            return True
    return False


def make_material(
    name: str,
    base_color: Sequence[float] = (0.8, 0.8, 0.8),
    roughness: float = 0.55,
    metallic: float = 0.0,
    alpha: float = 1.0,
    emissive: Sequence[float] | None = None,
    emissive_strength: float = 1.0,
    double_sided: bool = False,
):
    """Create or fetch a Blender 4.2+/4.5+/5.1-safe Principled BSDF material.

    `base_color` and `emissive` are linear RGB (3 floats) or RGBA (4 floats).
    Writes exact scalar glTF PBR factors (`baseColorFactor`, `roughnessFactor`,
    `metallicFactor`, `alphaMode`); for UV0-mapped materials bound to external
    512x512 RGBA8 PNGs (`F_UV0_MAPS`), use `make_uv_material(...)` so opaque
    materials default to `baseColorFactor = [1, 1, 1, 1]` and translucent PET/glass
    keeps exact tint/alpha.
    """
    _require_bpy()
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    mat = bpy.data.materials.new(name=name)
    if hasattr(mat, "use_nodes") and not mat.use_nodes:
        mat.use_nodes = True

    tree = mat.node_tree
    bsdf = None
    if tree is not None:
        bsdf = tree.nodes.get("Principled BSDF")
        if bsdf is None:
            tree.nodes.clear()
            bsdf = tree.nodes.new("ShaderNodeBsdfPrincipled")
            out = tree.nodes.new("ShaderNodeOutputMaterial")
            tree.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    r, g, b = float(base_color[0]), float(base_color[1]), float(base_color[2])
    a = float(base_color[3]) if len(base_color) >= 4 else float(alpha)

    mat.diffuse_color = (r, g, b, a)
    mat.use_backface_culling = not bool(double_sided)

    if bsdf is not None:
        _set_input(bsdf, ("Base Color",), (r, g, b, 1.0))
        _set_input(bsdf, ("Roughness",), max(0.0, min(1.0, float(roughness))))
        _set_input(bsdf, ("Metallic",), max(0.0, min(1.0, float(metallic))))
        _set_input(bsdf, ("Alpha",), max(0.0, min(1.0, a)))
        # Keep specular clean for non-metallic interior retail finishes
        if metallic < 0.05 and roughness >= 0.45:
            _set_input(bsdf, ("Specular IOR Level", "Specular"), 0.35)
        if emissive is not None and float(emissive_strength) > 0.0:
            er, eg, eb = float(emissive[0]), float(emissive[1]), float(emissive[2])
            _set_input(bsdf, ("Emission Color", "Emission"), (er, eg, eb, 1.0))
            _set_input(bsdf, ("Emission Strength",), float(emissive_strength))
        else:
            _set_input(bsdf, ("Emission Strength",), 0.0)

    if a < 0.999 or name.startswith("glass"):
        # Blender 4.2+/5.x EEVEE Next transparent mode + 3.x/4.1 fallback
        try:
            mat.surface_render_method = "BLENDED"
        except (AttributeError, TypeError):
            pass
        try:
            mat.blend_method = "BLEND"
        except (AttributeError, TypeError):
            pass

    return mat


def make_uv_material(
    name: str,
    base_color: Sequence[float] = (1.0, 1.0, 1.0),
    roughness: float = 0.50,
    metallic: float = 0.0,
    alpha: float = 1.0,
    emissive: Sequence[float] | None = None,
    emissive_strength: float = 0.0,
    double_sided: bool = False,
    preview_albedo_path: Path | str | None = None,
):
    """Create a UV0-mapped PBR material for Bay Market's `F_UV0_MAPS` shader path.

    Defaults `baseColorFactor = [1, 1, 1, 1]` so `s.albedo = alb.rgb * m.base.rgb`
    in `draw.wgsl` renders authored sRGB albedo PNGs at true color, while preserving
    exact translucent tint/alpha (`AlphaMode::Blend`) on clear PET/glass materials.
    Optionally links `preview_albedo_path` for Blender viewport/EEVEE inspection
    (automatically stashed & restored by `export_glb` so exported GLBs stay clean).
    """
    low = name.lower()
    for bad in FORBIDDEN_INTERIOR_MATERIAL_PREFIXES:
        if low.startswith(bad):
            raise ValueError(f"Forbidden interior material name '{name}' (matches '{bad}')")
    mat = make_material(
        name=name,
        base_color=base_color,
        roughness=roughness,
        metallic=metallic,
        alpha=alpha,
        emissive=emissive,
        emissive_strength=emissive_strength,
        double_sided=double_sided,
    )
    if preview_albedo_path is not None and getattr(mat, "node_tree", None):
        p = Path(preview_albedo_path).resolve()
        if p.is_file():
            tree = mat.node_tree
            bsdf = tree.nodes.get("Principled BSDF")
            if bsdf is not None:
                tex_node = tree.nodes.new("ShaderNodeTexImage")
                tex_node.image = bpy.data.images.load(str(p), check_existing=True)
                tree.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def make_bay_material(
    name: str,
    base_lin: Sequence[float],
    roughness: float = 0.58,
    metallic: float = 0.0,
    bounce: float = 0.0,
    double_sided: bool = False,
):
    """Create a physically based custom `bay-*` interior material with ZERO fake self-emissive lift.

    Enforces custom non-kit naming so `MaterialTable::resolve` never applies dark
    exterior kit textures inside the store. The `bounce` parameter is retained as a
    no-op for caller compatibility — real interior illumination and bounce come from
    Bay Market's 3-temperature practical lights, contact AO, and Metal RTGI/reflections.
    Use `make_emissive_material(...)` strictly on genuine light emitters.
    """
    _ = bounce
    low = name.lower()
    for bad in FORBIDDEN_INTERIOR_MATERIAL_PREFIXES:
        if low.startswith(bad):
            raise ValueError(f"Forbidden interior material name '{name}' (matches '{bad}')")
    return make_material(
        name=name,
        base_color=base_lin,
        roughness=roughness,
        metallic=metallic,
        alpha=1.0,
        emissive=None,
        emissive_strength=0.0,
        double_sided=double_sided,
    )


def make_emissive_material(
    name: str,
    base_lin: Sequence[float],
    emissive_lin: Sequence[float],
    strength: float = 2.0,
    roughness: float = 0.32,
):
    """Create a self-illuminated material (LED diffusers, channel letters, POS screens, beacons)."""
    return make_material(
        name=name,
        base_color=base_lin,
        roughness=roughness,
        metallic=0.0,
        alpha=1.0,
        emissive=emissive_lin,
        emissive_strength=strength,
    )


def make_glass_material(
    name: str = "glass-low-iron@e8f5fa",
    tint_hex: str = "e8f5fa",
    alpha: float = 0.22,
    roughness: float = 0.05,
    double_sided: bool = False,
):
    """Create a transparent glass material exported with glTF `alphaMode: BLEND`."""
    rgb = hex_to_linear(tint_hex)
    return make_material(
        name=name,
        base_color=rgb,
        roughness=roughness,
        metallic=0.0,
        alpha=alpha,
        double_sided=double_sided,
    )


def get_palette() -> dict[str, Any]:
    """Build and return the complete calibrated Bay Market Blender material library.

    Calling this multiple times inside the same scene reuses existing `bpy.data.materials`
    entries deterministically by name.
    """
    _require_bpy()
    p: dict[str, Any] = {}

    # --- Exterior architectural kit materials (resolved by MaterialTable to 512px kit maps) ---
    p["glass_low_iron"] = make_glass_material("glass-low-iron@e8f5fa", "e8f5fa", alpha=0.22, roughness=0.05)
    p["glass_upper"] = make_glass_material("glass-clear@bcd0dc", "bcd0dc", alpha=0.32, roughness=0.07)
    p["brick"] = make_material("brick-running-bond@8d5342", hex_to_linear("8d5342"), roughness=0.82)
    p["cast_stone"] = make_material("cast-stone@cfc7b8", hex_to_linear("cfc7b8"), roughness=0.75)
    p["cast_stone_trim"] = make_material("cast-stone@ddd6c8", hex_to_linear("ddd6c8"), roughness=0.72)
    p["roof_membrane"] = make_material("membrane-roof@5a5d62", hex_to_linear("5a5d62"), roughness=0.86)

    # --- Exterior custom Bay Market architectural metals & signage (no kit double-darkening) ---
    p["bronze_mullion"] = make_material("bay-storefront-bronze", (0.14, 0.13, 0.12), roughness=0.38, metallic=0.62)
    p["bronze_dark"] = make_material("bay-storefront-bronze-dark", (0.09, 0.085, 0.08), roughness=0.42, metallic=0.58)
    p["window_backing"] = make_material("bay-upper-window-backing", (0.06, 0.075, 0.09), roughness=0.65, metallic=0.0)
    p["fascia_green"] = make_material("bay-exterior-fascia-green", hex_to_linear("1b523b"), roughness=0.48, metallic=0.05)
    p["canopy_glass"] = make_glass_material("bay-canopy-glass", "d6ece8", alpha=0.28, roughness=0.06)
    p["door_frame"] = make_material("bay-door-frame-alum", (0.17, 0.18, 0.20), roughness=0.36, metallic=0.66)
    p["door_gasket"] = make_material("bay-door-rubber-gasket", (0.05, 0.055, 0.06), roughness=0.88, metallic=0.0)
    p["door_stripe"] = make_material("bay-door-stripe-sage", (0.16, 0.39, 0.28), roughness=0.46, metallic=0.0)

    # --- Interior floor terrazzo, grout, brass expansion strips, entry mat (zero fake emissive) ---
    p["terrazzo_cream"] = make_bay_material("bay-terrazzo-cream", (0.58, 0.54, 0.47), roughness=0.18)
    p["terrazzo_stone"] = make_bay_material("bay-terrazzo-stone", (0.50, 0.47, 0.41), roughness=0.20)
    p["terrazzo_deli"] = make_bay_material("bay-terrazzo-deli", (0.56, 0.50, 0.41), roughness=0.19)
    p["terrazzo_grout"] = make_bay_material("bay-terrazzo-grout", (0.28, 0.26, 0.23), roughness=0.76)
    p["entry_mat"] = make_bay_material("bay-entry-mat", (0.12, 0.13, 0.15), roughness=0.92)
    p["entry_mat_rib"] = make_bay_material("bay-entry-mat-rib", (0.18, 0.19, 0.21), roughness=0.88)

    # --- Interior walls, moldings, acoustic ceiling, structural finishes ---
    p["wall_white"] = make_bay_material("bay-wall-warm-white", (0.76, 0.72, 0.65), roughness=0.82)
    p["wall_sage"] = make_bay_material("bay-wall-sage-green", (0.12, 0.32, 0.22), roughness=0.62)
    p["wall_sage_dark"] = make_bay_material("bay-wall-sage-deep", (0.04, 0.14, 0.09), roughness=0.56)
    p["wall_tile_deli"] = make_bay_material("bay-deli-subway-cream", (0.74, 0.71, 0.64), roughness=0.28)
    p["base_molding"] = make_bay_material("bay-base-molding-slate", (0.16, 0.17, 0.18), roughness=0.52)
    p["ceiling_tile"] = make_bay_material("bay-ceiling-acoustic", (0.78, 0.75, 0.70), roughness=0.92)
    p["ceiling_coffer"] = make_bay_material("bay-ceiling-coffer", (0.70, 0.68, 0.63), roughness=0.90)
    p["ceiling_grid"] = make_bay_material("bay-ceiling-grid", (0.44, 0.45, 0.46), roughness=0.54, metallic=0.22)
    p["hvac_vent"] = make_bay_material("bay-hvac-diffuser", (0.34, 0.35, 0.37), roughness=0.60, metallic=0.24)

    # --- Metals, woods, retail fixtures ---
    p["steel_satin"] = make_bay_material("bay-steel-satin", (0.54, 0.56, 0.59), roughness=0.34, metallic=0.52)
    p["chrome"] = make_bay_material("bay-chrome", (0.72, 0.75, 0.79), roughness=0.18, metallic=0.88)
    p["brass"] = make_bay_material("bay-brass-trim", (0.68, 0.49, 0.19), roughness=0.26, metallic=0.78)
    p["oak_warm"] = make_bay_material("bay-oak-warm", (0.44, 0.27, 0.13), roughness=0.50)
    p["oak_dark"] = make_bay_material("bay-oak-trim", (0.24, 0.15, 0.08), roughness=0.56)
    p["gondola_ivory"] = make_bay_material("bay-gondola-ivory", (0.62, 0.59, 0.54), roughness=0.46)
    p["fixture_slate"] = make_bay_material("bay-fixture-slate", (0.18, 0.17, 0.16), roughness=0.48)
    p["endcap_cream"] = make_bay_material("bay-endcap-cream", (0.46, 0.46, 0.42), roughness=0.50)
    p["price_red"] = make_bay_material("bay-price-accent-red", (0.58, 0.10, 0.08), roughness=0.44)
    p["conveyor_rubber"] = make_bay_material("bay-conveyor-rubber", (0.10, 0.11, 0.12), roughness=0.78)
    p["chalkboard"] = make_bay_material("bay-chalkboard", (0.09, 0.13, 0.11), roughness=0.86)
    p["caster_rubber"] = make_bay_material("bay-caster-rubber", (0.09, 0.10, 0.11), roughness=0.84)
    p["basket_red"] = make_bay_material("bay-basket-red", (0.60, 0.07, 0.06), roughness=0.36)
    p["cooler_white"] = make_bay_material("bay-cooler-interior-white", (0.82, 0.85, 0.87), roughness=0.40)

    # --- Physical emissive radiance on ACTUAL light emitters ONLY ---
    # 3500K HDR aisle linear LED troffer: [8.5, 7.6, 6.4] (crisp bright floor reflections!)
    p["led_linear"] = make_emissive_material(
        "bay-led-linear", (0.98, 0.95, 0.88), (1.0, 0.8941, 0.7529), strength=8.5, roughness=0.18
    )
    # 3050K HDR warm gallery troffer (produce, bakery, deli, oak checkouts): [9.0, 6.8, 4.2]
    p["led_gallery_warm"] = make_emissive_material(
        "bay-led-gallery-warm", (1.0, 0.91, 0.76), (1.0, 0.7556, 0.4667), strength=9.0, roughness=0.18
    )
    # 2900K HDR spun-copper dome pendant diffuser bulb: [9.5, 6.2, 3.0]
    p["pendant_bulb"] = make_emissive_material(
        "bay-pendant-lamp-bulb", (1.0, 0.86, 0.62), (1.0, 0.6526, 0.3158), strength=9.5, roughness=0.18
    )
    # 3300K warm dry-goods gondola under-shelf linear LED strip: [4.5, 3.8, 2.9]
    p["undershelf_led"] = make_emissive_material(
        "bay-undershelf-led", (1.0, 0.93, 0.82), (1.0, 0.8444, 0.6444), strength=4.5, roughness=0.22
    )
    # 5800K ice-cool vertical cooler mullion LED strip: [6.2, 7.6, 8.8]
    p["cooler_led"] = make_emissive_material(
        "bay-cooler-led", (0.86, 0.94, 1.0), (0.7045, 0.8636, 1.0), strength=8.8, roughness=0.20
    )
    # 3100K warm deli showcase accent strip: [6.4, 4.8, 3.0]
    p["deli_led"] = make_emissive_material(
        "bay-deli-led", (1.0, 0.90, 0.74), (1.0, 0.750, 0.4688), strength=6.4, roughness=0.22
    )
    # Backlit exterior BAY MARKET channel letters
    p["sign_letters"] = make_emissive_material("bay-sign-letters", (1.0, 0.96, 0.88), (1.0, 0.88, 0.68), strength=3.6, roughness=0.24)
    # Non-emissive crisp painted department lettering
    p["dept_letters"] = make_bay_material("bay-dept-letters", (0.94, 0.91, 0.84), roughness=0.40)
    # Active checkout electronics / laser / door sensor LEDs
    p["pos_screen"] = make_emissive_material("bay-pos-screen", (0.24, 0.56, 0.88), (0.28, 0.62, 0.96), strength=1.8, roughness=0.22)
    p["scanner_green"] = make_emissive_material("bay-scanner-green", (0.10, 0.14, 0.12), (0.18, 0.92, 0.36), strength=1.7, roughness=0.20)
    p["sensor_red"] = make_emissive_material("bay-sensor-led", (0.14, 0.10, 0.10), (0.90, 0.16, 0.12), strength=1.5, roughness=0.22)

    # --- Produce, bakery & deli goods (zero fake emissive) ---
    p["apple_red"] = make_bay_material("bay-produce-apple-red", hex_to_linear("cf2e26"), roughness=0.34)
    p["apple_green"] = make_bay_material("bay-produce-apple-green", hex_to_linear("74b238"), roughness=0.36)
    p["orange"] = make_bay_material("bay-produce-orange", hex_to_linear("ee821c"), roughness=0.44)
    p["lemon"] = make_bay_material("bay-produce-lemon", hex_to_linear("eed02e"), roughness=0.42)
    p["lime"] = make_bay_material("bay-produce-lime", hex_to_linear("4a9c2e"), roughness=0.42)
    p["avocado"] = make_bay_material("bay-produce-avocado", hex_to_linear("2f4a24"), roughness=0.58)
    p["tomato"] = make_bay_material("bay-produce-tomato", hex_to_linear("dc3624"), roughness=0.30)
    p["pepper_yellow"] = make_bay_material("bay-produce-pepper-yellow", hex_to_linear("f2be22"), roughness=0.32)
    p["greens"] = make_bay_material("bay-produce-greens", hex_to_linear("34843a"), roughness=0.66)
    p["banana"] = make_bay_material("bay-produce-banana", hex_to_linear("eac63c"), roughness=0.48)
    p["stem_brown"] = make_bay_material("bay-produce-stem", hex_to_linear("4a3520"), roughness=0.78)
    p["bread_crust"] = make_bay_material("bay-bakery-crust", hex_to_linear("ce8c42"), roughness=0.72)
    p["pastry_gold"] = make_bay_material("bay-bakery-pastry", hex_to_linear("df9f46"), roughness=0.54)
    p["cheese_gold"] = make_bay_material("bay-deli-cheese", hex_to_linear("f0d47e"), roughness=0.50)
    p["cheese_rind"] = make_bay_material("bay-deli-cheese-rind", hex_to_linear("b83028"), roughness=0.42)
    p["deli_meat"] = make_bay_material("bay-deli-meat", hex_to_linear("b8483c"), roughness=0.56)

    # --- Packaged dry-goods & beverage retail palette (zero fake emissive) ---
    pkg_specs = [
        ("pkg_cereal_red", "bay-pkg-cereal-red", "ce382f", 0.46),
        ("pkg_cereal_gold", "bay-pkg-cereal-gold", "e6b838", 0.46),
        ("pkg_cereal_blue", "bay-pkg-cereal-blue", "2e68b4", 0.46),
        ("pkg_pasta_green", "bay-pkg-pasta-green", "34864c", 0.48),
        ("pkg_sauce_crimson", "bay-pkg-sauce-crimson", "a82a24", 0.36),
        ("pkg_cream_oat", "bay-pkg-cream-oat", "ece2cc", 0.58),
        ("pkg_snack_orange", "bay-pkg-snack-orange", "e46e28", 0.44),
        ("pkg_snack_purple", "bay-pkg-snack-purple", "74428e", 0.44),
        ("pkg_coffee_brown", "bay-pkg-coffee-brown", "64422c", 0.52),
        ("pkg_tea_teal", "bay-pkg-tea-teal", "2c888e", 0.46),
        ("pkg_milk_white", "bay-pkg-milk-white", "f5f4ef", 0.34),
        ("pkg_oj_amber", "bay-pkg-oj-amber", "ee9420", 0.36),
        ("pkg_soda_cobalt", "bay-pkg-soda-cobalt", "2456b8", 0.34),
        ("pkg_olive_green", "bay-pkg-olive-green", "507434", 0.34),
    ]
    for key, mat_name, hx, rough in pkg_specs:
        p[key] = make_bay_material(mat_name, hex_to_linear(hx), roughness=rough)

    return p


# ==============================================================================
# BMesh & Object Geometry Builders (All Arguments in Game Y-Up Coordinates!)
# ==============================================================================

def _link_object(obj, collection=None) -> None:
    col = collection if collection is not None else bpy.context.scene.collection
    if obj.name not in col.objects:
        col.objects.link(obj)


def _assign_material(obj, mat) -> None:
    if mat is None:
        return
    if len(obj.data.materials) == 0:
        obj.data.materials.append(mat)
    else:
        obj.data.materials[0] = mat


def set_smooth(obj, smooth: bool = True) -> None:
    """Blender 4.1+/5.x safe polygon shading (never touches removed `use_auto_smooth`)."""
    _require_bpy()
    mesh = obj.data
    if not mesh or not hasattr(mesh, "polygons"):
        return
    mesh.polygons.foreach_set("use_smooth", [bool(smooth)] * len(mesh.polygons))
    mesh.update()


def apply_bevel(obj, width: float = 0.008, segments: int = 2, angle_limit_deg: float = 30.0) -> None:
    """Apply a clean BMesh edge bevel in-place (Blender 4.x/5.x safe `affect='EDGES'`)."""
    _require_bpy()
    if width <= 0.0 or segments <= 0:
        return
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    rad_limit = math.radians(angle_limit_deg)
    edges = [
        e for e in bm.edges
        if len(e.link_faces) == 2 and e.calc_face_angle(0.0) >= rad_limit
    ]
    if edges:
        bmesh.ops.bevel(
            bm,
            geom=edges,
            offset=float(width),
            offset_type="OFFSET",
            segments=int(segments),
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def _create_bmesh_object(name: str, bm, mat=None, smooth: bool = False, collection=None, recalc_normals: bool = True):
    if recalc_normals:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    else:
        bm.normal_update()
    if smooth:
        for f in bm.faces:
            f.smooth = True
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    _assign_material(obj, mat)
    _link_object(obj, collection)
    return obj


def add_box(
    name: str,
    x0: float,
    y0: float,
    z0: float,
    x1: float,
    y1: float,
    z1: float,
    mat=None,
    bevel: float = 0.0,
    bevel_segments: int = 1,
    smooth: bool = False,
    collection=None,
):
    """Create an axis-aligned box in game Y-up coords `[x0..x1, y0..y1, z0..z1]`."""
    _require_bpy()
    if x1 < x0:
        x0, x1 = x1, x0
    if y1 < y0:
        y0, y1 = y1, y0
    if z1 < z0:
        z0, z1 = z1, z0
    dx, dy, dz = x1 - x0, y1 - y0, z1 - z0
    if dx < 1e-6 or dy < 1e-6 or dz < 1e-6:
        return None
    cx, cy, cz = (x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5
    # In Blender Z-up: size_x = dx, size_y = dz, size_z = dy
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(dx, dz, dy), verts=bm.verts)
    if bevel > 0.0:
        max_b = min(dx, dy, dz) * 0.45
        b_w = min(float(bevel), max_b)
        if b_w > 1e-5:
            bmesh.ops.bevel(
                bm,
                geom=list(bm.edges),
                offset=b_w,
                offset_type="OFFSET",
                segments=max(1, int(bevel_segments)),
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )
    bmesh.ops.translate(bm, vec=g2b(cx, cy, cz), verts=bm.verts)
    return _create_bmesh_object(name, bm, mat=mat, smooth=smooth, collection=collection)


def add_beveled_box(
    name: str,
    x0: float,
    y0: float,
    z0: float,
    x1: float,
    y1: float,
    z1: float,
    mat=None,
    bevel: float = 0.008,
    segments: int = 2,
    smooth: bool = False,
    collection=None,
):
    """Convenience alias for `add_box` with crisp chamfer/bevel enabled by default."""
    return add_box(
        name, x0, y0, z0, x1, y1, z1,
        mat=mat, bevel=bevel, bevel_segments=segments, smooth=smooth, collection=collection,
    )


def add_cylinder(
    name: str,
    cx: float,
    y0: float,
    cz: float,
    radius_bottom: float,
    radius_top: float,
    height: float,
    segments: int = 16,
    mat=None,
    axis: str = "Y",
    cap_ends: bool = True,
    smooth: bool = True,
    collection=None,
):
    """Create a cylinder/frustum in game Y-up coords.

    - `axis="Y"`: vertical cylinder from `y0` to `y0 + height` centered at `(cx, cz)`.
    - `axis="X"`: horizontal along `+X` from `cx` to `cx + height` centered at `(y0, cz)`.
    - `axis="Z"`: horizontal along `+Z` from `cz` to `cz + height` centered at `(cx, y0)`.
    """
    _require_bpy()
    if height < 1e-6:
        return None
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=cap_ends,
        cap_tris=False,
        segments=max(3, int(segments)),
        radius1=float(radius_bottom),
        radius2=float(radius_top),
        depth=float(height),
    )
    # `create_cone` is centered at origin along Blender +Z (which equals game +Y)
    axis_u = axis.upper()
    if axis_u == "Y":
        center_b = g2b(cx, y0 + height * 0.5, cz)
    elif axis_u == "X":
        bmesh.ops.rotate(bm, cent=(0.0, 0.0, 0.0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "Y"), verts=bm.verts)
        center_b = g2b(cx + height * 0.5, y0, cz)
    elif axis_u == "Z":
        # Blender +Z rotated +90 deg around X maps +Z -> -Y (which is game +Z)
        bmesh.ops.rotate(bm, cent=(0.0, 0.0, 0.0), matrix=Matrix.Rotation(math.pi * 0.5, 3, "X"), verts=bm.verts)
        center_b = g2b(cx, y0, cz + height * 0.5)
    else:
        raise ValueError(f"Unsupported cylinder axis '{axis}' (use X, Y, or Z)")

    bmesh.ops.translate(bm, vec=center_b, verts=bm.verts)
    return _create_bmesh_object(name, bm, mat=mat, smooth=smooth, collection=collection)


def add_sphere(
    name: str,
    cx: float,
    cy: float,
    cz: float,
    rx: float,
    ry: float | None = None,
    rz: float | None = None,
    segments: int = 14,
    ring_count: int = 8,
    mat=None,
    smooth: bool = True,
    collection=None,
):
    """Create a UV sphere / ellipsoid in game Y-up coords."""
    _require_bpy()
    ry = rx if ry is None else ry
    rz = rx if rz is None else rz
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(
        bm,
        u_segments=max(6, int(segments)),
        v_segments=max(4, int(ring_count)),
        radius=1.0,
    )
    bmesh.ops.scale(bm, vec=(float(rx), float(rz), float(ry)), verts=bm.verts)
    bmesh.ops.translate(bm, vec=g2b(cx, cy, cz), verts=bm.verts)
    return _create_bmesh_object(name, bm, mat=mat, smooth=smooth, collection=collection)


def add_lathe(
    name: str,
    cx: float,
    y0: float,
    cz: float,
    profile_ry: Sequence[tuple[float, float]],
    segments: int = 16,
    mat=None,
    cap_bottom: bool = True,
    cap_top: bool = True,
    smooth: bool = True,
    collection=None,
):
    """Revolve a 2D `(radius, y_offset)` profile around vertical game +Y axis."""
    _require_bpy()
    if len(profile_ry) < 2:
        return None
    bm = bmesh.new()
    rings: list[list[Any]] = []
    segs = max(4, int(segments))
    for r, dy in profile_ry:
        ring = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            px = cx + r * math.cos(a)
            pz = cz + r * math.sin(a)
            py = y0 + dy
            ring.append(bm.verts.new(g2b(px, py, pz)))
        rings.append(ring)
    for ri in range(len(rings) - 1):
        r0, r1 = rings[ri], rings[ri + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            try:
                bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            except ValueError:
                pass
    if cap_bottom and profile_ry[0][0] > 1e-5:
        try:
            bm.faces.new(list(reversed(rings[0])))
        except ValueError:
            pass
    if cap_top and profile_ry[-1][0] > 1e-5:
        try:
            bm.faces.new(list(rings[-1]))
        except ValueError:
            pass
    return _create_bmesh_object(name, bm, mat=mat, smooth=smooth, collection=collection)


def add_tube_path(
    name: str,
    points_game: Sequence[Sequence[float]],
    radius: float = 0.015,
    segments: int = 10,
    mat=None,
    closed: bool = False,
    cap_ends: bool = True,
    smooth: bool = True,
    collection=None,
):
    """Sweep a circular tubular cross-section along a 3D polyline in game Y-up coords."""
    _require_bpy()
    pts = [Vector(g2b(p[0], p[1], p[2])) for p in points_game]
    if len(pts) < 2:
        return None
    bm = bmesh.new()
    segs = max(4, int(segments))
    rings: list[list[Any]] = []
    prev_n = None

    n_pts = len(pts)
    for i, p in enumerate(pts):
        if closed:
            t_vec = (pts[(i + 1) % n_pts] - pts[(i - 1) % n_pts])
        elif i == 0:
            t_vec = pts[1] - pts[0]
        elif i == n_pts - 1:
            t_vec = pts[-1] - pts[-2]
        else:
            t1 = (pts[i] - pts[i - 1]).normalized()
            t2 = (pts[i + 1] - pts[i]).normalized()
            t_vec = t1 + t2
            if t_vec.length < 1e-6:
                t_vec = t2
        if t_vec.length < 1e-8:
            t_vec = Vector((0.0, 0.0, 1.0))
        else:
            t_vec.normalize()

        if prev_n is None:
            ref = Vector((0.0, 0.0, 1.0)) if abs(t_vec.z) < 0.9 else Vector((1.0, 0.0, 0.0))
            n_vec = (ref - t_vec * ref.dot(t_vec)).normalized()
        else:
            n_vec = prev_n - t_vec * prev_n.dot(t_vec)
            if n_vec.length < 1e-6:
                ref = Vector((0.0, 0.0, 1.0)) if abs(t_vec.z) < 0.9 else Vector((1.0, 0.0, 0.0))
                n_vec = (ref - t_vec * ref.dot(t_vec)).normalized()
            else:
                n_vec.normalize()
        prev_n = n_vec
        b_vec = t_vec.cross(n_vec).normalized()

        ring = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            offset = (n_vec * math.cos(a) + b_vec * math.sin(a)) * float(radius)
            ring.append(bm.verts.new(p + offset))
        rings.append(ring)

    ring_count = len(rings) if closed else len(rings) - 1
    for i in range(ring_count):
        r0 = rings[i]
        r1 = rings[(i + 1) % len(rings)]
        for s in range(segs):
            sn = (s + 1) % segs
            try:
                bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            except ValueError:
                pass

    if not closed and cap_ends:
        try:
            bm.faces.new(list(reversed(rings[0])))
        except ValueError:
            pass
        try:
            bm.faces.new(list(rings[-1]))
        except ValueError:
            pass

    return _create_bmesh_object(name, bm, mat=mat, smooth=smooth, collection=collection)


def add_extruded_poly(
    name: str,
    poly_2d: Sequence[tuple[float, float]],
    plane: str,
    offset0: float,
    offset1: float,
    mat=None,
    bevel: float = 0.0,
    bevel_segments: int = 1,
    smooth: bool = False,
    collection=None,
):
    """Extrude a 2D polygon along an axis in game Y-up coords.

    - `plane="XY"`: `poly_2d` is `[(x, y), ...]`, extruded along game Z from `offset0` to `offset1`.
    - `plane="XZ"`: `poly_2d` is `[(x, z), ...]`, extruded along game Y from `offset0` to `offset1`.
    - `plane="ZY"`: `poly_2d` is `[(z, y), ...]`, extruded along game X from `offset0` to `offset1`.
    """
    _require_bpy()
    if len(poly_2d) < 3 or abs(offset1 - offset0) < 1e-6:
        return None
    plane_u = plane.upper()
    if offset1 < offset0:
        offset0, offset1 = offset1, offset0

    def _pt(u: float, v: float, w: float) -> tuple[float, float, float]:
        if plane_u == "XY":
            return g2b(u, v, w)
        if plane_u == "XZ":
            return g2b(u, w, v)
        if plane_u == "ZY":
            return g2b(w, v, u)
        raise ValueError(f"Unsupported plane '{plane}' (use XY, XZ, or ZY)")

    bm = bmesh.new()
    v0 = [bm.verts.new(_pt(u, v, offset0)) for u, v in poly_2d]
    v1 = [bm.verts.new(_pt(u, v, offset1)) for u, v in poly_2d]
    n = len(poly_2d)
    bm.faces.new(list(reversed(v0)))
    bm.faces.new(list(v1))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((v0[i], v0[j], v1[j], v1[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel > 0.0:
        bmesh.ops.bevel(
            bm,
            geom=list(bm.edges),
            offset=float(bevel),
            offset_type="OFFSET",
            segments=max(1, int(bevel_segments)),
            profile=0.5,
            affect="EDGES",
            clamp_overlap=True,
        )
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return _create_bmesh_object(name, bm, mat=mat, smooth=smooth, collection=collection)


def add_3d_text(
    name: str,
    text: str,
    center_game: Sequence[float],
    right_game: Sequence[float],
    up_game: Sequence[float],
    normal_game: Sequence[float],
    size: float = 0.42,
    extrude: float = 0.045,
    bevel_depth: float = 0.008,
    bevel_resolution: int = 1,
    resolution_u: int = 2,
    space_character: float = 1.08,
    mat=None,
    collection=None,
):
    """Create beveled 3D architectural channel lettering in Overpass Bold (the sign art's
    verified copy, `market_fonts`; never Blender's built-in font, which changes between
    Blender releases), oriented cleanly in game Y-up coordinates and converted to a
    triangulated mesh.

    Parameters:
      - `center_game`: center of the text block in game Y-up coords `(gx, gy, gz)`.
      - `right_game`: unit vector pointing left-to-right for the viewer in game coords.
      - `up_game`: unit vector pointing up for the viewer (typically `(0, 1, 0)`).
      - `normal_game`: unit vector pointing out of the front letter face toward the viewer.

    Example orientations (verified right-handed):
      - Howard St facade facing -Z (viewer looks +Z):
          right=(-1, 0, 0), up=(0, 1, 0), normal=(0, 0, -1)
      - 2nd St facade facing -X (viewer looks +X):
          right=(0, 0, 1), up=(0, 1, 0), normal=(-1, 0, 0)
      - Interior blade facing +Z (viewer looks -Z):
          right=(1, 0, 0), up=(0, 1, 0), normal=(0, 0, 1)
    """
    _require_bpy()
    r_b = Vector(g2b(*right_game)).normalized()
    u_b = Vector(g2b(*up_game)).normalized()
    n_b = Vector(g2b(*normal_game)).normalized()
    # Verify right-handed orientation so converted text is never inside-out or mirrored
    if r_b.cross(u_b).dot(n_b) <= 0.5:
        raise ValueError(
            f"Text basis for '{text}' must be right-handed: right={right_game}, up={up_game}, normal={normal_game}"
        )

    import market_fonts as mf  # noqa: WPS433 (Blender-only path)

    curve = bpy.data.curves.new(name=f"{name}_curve", type="FONT")
    curve.font = bpy.data.fonts.load(str(mf.font_path("bold")), check_existing=True)
    curve.body = text
    curve.size = float(size)
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    curve.extrude = float(extrude) * 0.5  # Blender extrudes symmetrically +-extrude
    curve.bevel_depth = float(bevel_depth)
    curve.bevel_resolution = int(bevel_resolution)
    curve.resolution_u = max(1, int(resolution_u))
    curve.space_character = float(space_character)

    obj = bpy.data.objects.new(name, curve)
    _link_object(obj, collection)

    # Shift text forward along its local +Z so its back face starts at `center_game`
    # and front face protrudes outward along `normal_game` by `extrude`.
    c_b = Vector(g2b(*center_game)) + n_b * (float(extrude) * 0.5)
    mat4 = Matrix((
        (r_b.x, u_b.x, n_b.x, c_b.x),
        (r_b.y, u_b.y, n_b.y, c_b.y),
        (r_b.z, u_b.z, n_b.z, c_b.z),
        (0.0,   0.0,   0.0,   1.0),
    ))
    obj.matrix_world = mat4

    # Convert FONT curve to editable mesh via evaluated depsgraph (no viewport mode quirks)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(depsgraph)
    mesh = bpy.data.meshes.new_from_object(
        eval_obj,
        preserve_all_data_layers=False,
        depsgraph=depsgraph,
    )
    mesh.name = name
    # Bake world transform into vertices so normals & bounds are exact
    mesh.transform(mat4)

    # Remove temporary curve object and replace with baked mesh object
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.curves.remove(curve, do_unlink=True)

    mesh_obj = bpy.data.objects.new(name, mesh)
    _assign_material(mesh_obj, mat)
    _link_object(mesh_obj, collection)
    set_smooth(mesh_obj, False)
    return mesh_obj


def join_objects(objects: Sequence[Any], name: str, collection=None):
    """Join multiple mesh objects into a single clean mesh object with preserved materials."""
    _require_bpy()
    meshes = [o for o in objects if o is not None and o.type == "MESH" and len(o.data.polygons) > 0]
    if not meshes:
        raise ValueError(f"join_objects('{name}'): no non-empty mesh objects provided")
    if len(meshes) == 1:
        meshes[0].name = name
        meshes[0].data.name = name
        return meshes[0]

    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = name
    joined.data.name = name
    if collection is not None:
        _link_object(joined, collection)
    return joined


def _safe_gltf_export_kwargs(desired: dict[str, Any]) -> dict[str, Any]:
    """Filter `bpy.ops.export_scene.gltf` kwargs against the running Blender version's RNA."""
    props = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    return {k: v for k, v in desired.items() if k in props}


def export_glb(
    filepath: Path | str,
    objects: Sequence[Any] | None = None,
    node_name: str | None = None,
    provenance_source: str | None = None,
    attribution: str = ASSET_ATTRIBUTION_PART,
    write_provenance: bool = False,
    extra_provenance: dict[str, Any] | None = None,
    embed_textures: bool = False,
) -> dict[str, Any]:
    """Export selected mesh objects (or entire scene) to a deterministic glTF 2.0 `.glb`
    with `export_yup=True` and `TEXCOORD_0` guaranteed on every mesh primitive, then
    inspect and return ground-truth metadata.

    By default (`embed_textures=False`), preview image nodes linked to `Principled BSDF`
    are temporarily stashed during export and restored afterward so GLBs carry exact
    scalar PBR factors (`baseColorFactor = [1, 1, 1, 1]` on opaque UV0 materials, exact
    tint/alpha on clear PET/glass) with `images == 0` while external 512x512 RGBA8 PNGs
    are bound via `textures[]` in the provenance manifest.

    Compatible with Blender 4.2, 4.5, and 5.1+.
    """
    _require_bpy()
    out_path = Path(filepath).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)

    target_objs = (
        [o for o in objects if o is not None and o.type == "MESH"]
        if objects is not None
        else [o for o in bpy.context.scene.objects if o.type == "MESH"]
    )
    if not target_objs:
        raise ValueError(f"export_glb({out_path}): no mesh objects to export")

    # Guarantee every exported mesh has a UV layer so `cook_glb_with_uv0` always finds
    # `TEXCOORD_0` on every primitive (including untextured sub-meshes in textured GLBs).
    for o in target_objs:
        if o.data is not None and len(o.data.uv_layers) == 0:
            o.data.uv_layers.new(name="UVMap")

    # Stash linked preview textures when exporting external-PNG game GLBs so scalar
    # `baseColorFactor` / `roughnessFactor` / `metallicFactor` / `alpha` stay exact,
    # and restore links afterward so Blender Cycles/EEVEE renders remain intact.
    stashed_links: list[tuple[Any, Any, Any]] = []
    if not embed_textures:
        seen_mats: set[int] = set()
        for o in target_objs:
            for mat in o.data.materials:
                if mat is None or id(mat) in seen_mats or not getattr(mat, "node_tree", None):
                    continue
                seen_mats.add(id(mat))
                bsdf = mat.node_tree.nodes.get("Principled BSDF")
                if bsdf is None:
                    continue
                for sock_name in (
                    "Base Color",
                    "Roughness",
                    "Metallic",
                    "Alpha",
                    "Emission Color",
                    "Emission",
                    "Normal",
                ):
                    sock = bsdf.inputs.get(sock_name)
                    if sock is not None and sock.is_linked:
                        for link in list(sock.links):
                            stashed_links.append((mat.node_tree, link.from_socket, link.to_socket))
                            mat.node_tree.links.remove(link)

    try:
        if node_name and len(target_objs) == 1:
            target_objs[0].name = node_name
            target_objs[0].data.name = node_name

        bpy.ops.object.select_all(action="DESELECT")
        for o in target_objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = target_objs[0]

        desired = {
            "filepath": str(out_path),
            "export_format": "GLB",
            "use_selection": True,
            "export_yup": True,
            "export_apply": True,
            "export_materials": "EXPORT",
            "export_normals": True,
            "export_texcoords": True,
            "export_tangents": False,
            "export_colors": False,
            "export_attributes": False,
            "export_animations": False,
            "export_extras": False,
            "export_cameras": False,
            "export_lights": False,
            "export_image_format": "AUTO" if embed_textures else "NONE",
        }
        bpy.ops.export_scene.gltf(**_safe_gltf_export_kwargs(desired))
    finally:
        for tree, from_sock, to_sock in stashed_links:
            try:
                tree.links.new(from_sock, to_sock)
            except Exception:
                pass

    info = inspect_glb(out_path)
    info["url"] = url_for_asset(out_path)
    if write_provenance:
        src = provenance_source or "Original Blender modular glTF 2.0 model for Bay Market"
        write_part_provenance(out_path, source=src, attribution=attribution, extra=extra_provenance)
    return info
