"""Build the Fogline fuel station and export it as a game-ready glTF 2.0 model.

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
        --python-exit-code 1 --python scripts/blender-buildings/gas-station/build_gas_station.py -- \
        [--out public/assets/buildings/gas-station] [--preview DIR] [--views a,b] [--samples N] [--night]

The model is deterministic: the same script and the same inputs give the same
bytes. It carries no embedded images. Every exterior surface is named after a
kit finish so `eo_render::cc0::kit_class()` routes it through the shared 4K CC0
scans; light emitters and screens are `gas-*` factor materials, because a
kit-named material never emits in the renderer.
"""

from __future__ import annotations

import argparse
import json
import math
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import asset_carwash_machine  # noqa: E402
import gas_common as gc  # noqa: E402
import market_common as mc  # noqa: E402
import materials  # noqa: E402
import params as P  # noqa: E402
import parts_aging  # noqa: E402
import parts_buildings  # noqa: E402
import parts_carwash  # noqa: E402
import parts_site  # noqa: E402

TEX_GENERATORS = (
    "tex_station.py",
    "tex_dispenser.py",
    "tex_carwash.py",
    "tex_props.py",
)


def build_textures(out_dir: Path) -> list[dict]:
    """Run all present deterministic Pillow UV0 texture generators via `mc.pillow_python()`.

    Each script accepts `--out <out_dir>/textures --json` and prints a JSON array
    of provenance `textures[]` entries to stdout.
    """
    tex_dir = out_dir / "textures"
    tex_dir.mkdir(parents=True, exist_ok=True)
    py = mc.pillow_python()
    by_mat: dict[str, dict] = {}
    for fname in TEX_GENERATORS:
        script = HERE / fname
        if not script.is_file():
            continue
        res = subprocess.run(
            [py, str(script), "--out", str(tex_dir), "--json"],
            capture_output=True,
            text=True,
        )
        if res.returncode != 0:
            raise SystemExit(
                f"[gas-station] {fname} failed (exit {res.returncode}):\n"
                f"stdout:\n{res.stdout}\nstderr:\n{res.stderr}"
            )
        raw = res.stdout.strip()
        if not raw:
            continue
        # Tolerate diagnostic lines before the final JSON array if any
        idx = raw.find("[")
        specs = json.loads(raw[idx:] if idx >= 0 else raw)
        if not isinstance(specs, list):
            raise SystemExit(f"[gas-station] {fname} did not output a JSON list")
        for spec in specs:
            mat_name = spec["material"]
            if mat_name in by_mat:
                raise SystemExit(f"[gas-station] duplicate UV0 texture material '{mat_name}' from {fname}")
            by_mat[mat_name] = spec
        print(f"[gas-station] {fname:18s} {len(specs):2d} UV0 texture sets -> {tex_dir}")
    return [by_mat[k] for k in sorted(by_mat)]

PARTS = (
    ("site", parts_site.build_site),
    ("canopy", parts_site.build_canopy),
    ("islands", parts_site.build_islands),
    ("dispensers", parts_site.build_dispensers),
    ("shop", parts_buildings.build_shop),
    ("interior", parts_buildings.build_interior),
    ("carwash", parts_carwash.build_carwash),
    ("carwash_machine", asset_carwash_machine.build_carwash_machine),
    ("pylon", parts_buildings.build_pylon),
    ("props", parts_buildings.build_props),
    ("aging", parts_aging.build_aging),
)


def collision_boxes() -> list[dict]:
    """Axis-aligned solids in the model's own frame, for the runtime's collision.

    The shop is not one solid: its walls stand as four boxes with the entrance
    left clear, and its fixtures stand inside, so the interior can be walked.
    """
    out: list[dict] = []

    def box(name, x0, y0, z0, x1, y1, z1):
        out.append({"name": name, "lo": [round(x0, 3), round(y0, 3), round(z0, 3)], "hi": [round(x1, 3), round(y1, 3), round(z1, 3)]})

    t = P.SHOP_WALL_T
    sx0, sx1 = P.SHOP_X
    sz0, sz1 = P.SHOP_Z
    top = P.SHOP_PARAPET_Y
    box("shop-wall-left", sx0, 0.0, sz0, sx0 + t, top, sz1)
    box("shop-wall-right", sx1 - t, 0.0, sz0, sx1, top, sz1)
    box("shop-wall-rear", sx0 + t, 0.0, sz1 - t, sx1 - t, top, sz1)
    box("shop-front-left", sx0 + t, 0.0, sz0, P.DOOR_X[0] - 0.03, top, sz0 + t)
    box("shop-front-right", P.DOOR_X[1] + 0.03, 0.0, sz0, sx1 - t, top, sz0 + t)
    box("shop-front-lintel", P.DOOR_X[0] - 0.03, P.DOOR_H, sz0, P.DOOR_X[1] + 0.03, top, sz0 + t)
    for r, gx in enumerate(P.GONDOLA_XS):
        box(f"gondola-{r}", gx - P.GONDOLA_HALF_W, 0.0, P.GONDOLA_Z[0], gx + P.GONDOLA_HALF_W, P.GONDOLA_H, P.GONDOLA_Z[1])
    box("cooler-wall", P.COOLER_X[0], 0.0, sz1 - t - P.COOLER_DEPTH, P.COOLER_X[1], P.COOLER_H, sz1 - t)
    box("fountain-bar", 25.48, 0.0, sz1 - t - 0.82, 30.32, 2.92, sz1 - t)
    box("counter", P.COUNTER_X[0], 0.0, P.COUNTER_Z[0], P.COUNTER_X[1], P.COUNTER_H, P.COUNTER_Z[1])
    box("back-counter", P.COUNTER_X[0] + 0.2, 0.0, P.BACK_COUNTER_Z[0], P.COUNTER_X[1] - 0.2, P.BACK_COUNTER_H, P.BACK_COUNTER_Z[1])
    box("coffee-counter", P.SHOP_INT_X[0], 0.0, P.COFFEE_Z[0], P.SHOP_INT_X[0] + 0.75, P.COFFEE_H, P.COFFEE_Z[1])
    box("freezer", P.FREEZER_X[0], 0.0, P.FREEZER_Z[0], P.FREEZER_X[1], P.FREEZER_H, P.FREEZER_Z[1])
    for iz, cz in enumerate(P.ISLAND_ZS):
        for ix, cx in enumerate(P.COLUMN_XS):
            box(f"column-{iz}-{ix}", cx - P.COLUMN_W * 0.5, 0.0, cz - P.COLUMN_W * 0.5, cx + P.COLUMN_W * 0.5, P.CLEAR_H, cz + P.COLUMN_W * 0.5)
        box(f"island-{iz}", P.ISLAND_X[0], 0.0, cz - P.ISLAND_W * 0.5, P.ISLAND_X[1], P.ISLAND_H, cz + P.ISLAND_W * 0.5)
        for ix, dx in enumerate(P.DISPENSER_XS):
            box(f"dispenser-{iz}-{ix}", dx - P.DISP_W * 0.5, 0.0, cz - P.DISP_D * 0.5, dx + P.DISP_W * 0.5, P.ISLAND_H + P.DISP_H, cz + P.DISP_D * 0.5)
    box("planter", P.PLANTER_X[0], 0.0, P.PLANTER_Z[0], P.PLANTER_X[1], P.PLANTER_H + P.HEDGE_H, P.PLANTER_Z[1])
    box("drive-planter", P.DRIVE_PLANTER_X[0], 0.0, P.DRIVE_PLANTER_Z[0], P.DRIVE_PLANTER_X[1], P.PLANTER_H + P.HEDGE_H, P.DRIVE_PLANTER_Z[1])
    box("sw-planter", P.SW_PLANTER_X[0], 0.0, P.SW_PLANTER_Z[0], P.SW_PLANTER_X[1], P.PLANTER_H + P.HEDGE_H, P.SW_PLANTER_Z[1])
    box("low-wall", 0.30, 0.0, P.LOW_WALL_Z[0], 0.30 + P.LOW_WALL_T, P.LOW_WALL_H, P.LOW_WALL_Z[1])
    box("east-wall-south", P.EAST_WALL_SOUTH_X[0], 0.0, P.EAST_WALL_Z[0], P.EAST_WALL_SOUTH_X[1], P.EAST_WALL_SOUTH_H, P.EAST_WALL_Z[1])
    box("east-wall-north", P.EAST_WALL_NORTH_X[0], 0.0, P.EAST_WALL_Z[0], P.EAST_WALL_NORTH_X[1], P.EAST_WALL_NORTH_H, P.EAST_WALL_Z[1])
    # Drive-through car wash solids: equipment bay, east wall, portal piers,
    # lintels and roof, leaving the full tunnel passage (CARWASH_PORTAL_Z x [0, CARWASH_PORTAL_H]) clear.
    cwx0, cwx1 = P.CARWASH_X
    cwz0, cwz1 = P.CARWASH_Z
    cw_pt = P.CARWASH_PORTAL_WALL_T
    cw_top = P.CARWASH_PARAPET_Y
    box("carwash-equip", cwx0, 0.0, P.CARWASH_EQUIP_Z[0], cwx1, cw_top, P.CARWASH_EQUIP_Z[1])
    box("carwash-wall-east", cwx0, 0.0, cwz1 - P.CARWASH_WALL_T, cwx1, cw_top, cwz1)
    box("carwash-roof", cwx0, P.CARWASH_CEIL_Y, P.CARWASH_TUNNEL_Z[0], cwx1, cw_top, cwz1 - P.CARWASH_WALL_T)
    for tag, px0, px1 in (("south", cwx0, cwx0 + cw_pt), ("north", cwx1 - cw_pt, cwx1)):
        box(f"carwash-{tag}-pier-w", px0, 0.0, P.CARWASH_TUNNEL_Z[0], px1, cw_top, P.CARWASH_PORTAL_Z[0])
        box(f"carwash-{tag}-pier-e", px0, 0.0, P.CARWASH_PORTAL_Z[1], px1, cw_top, cwz1 - P.CARWASH_WALL_T)
        box(f"carwash-{tag}-lintel", px0, P.CARWASH_PORTAL_H, P.CARWASH_PORTAL_Z[0], px1, cw_top, P.CARWASH_PORTAL_Z[1])
    box("carwash-pay-island", P.PAY_ISLAND_X[0], 0.0, P.PAY_ISLAND_Z[0], P.PAY_ISLAND_X[1], 2.15, P.PAY_ISLAND_Z[1])
    box("carwash-gantry-w", P.CLEARANCE_GANTRY_X - 0.10, 0.0, P.CARWASH_PORTAL_Z[0] - 0.40, P.CLEARANCE_GANTRY_X + 0.10, 3.60, P.CARWASH_PORTAL_Z[0] - 0.20)
    box("carwash-gantry-e", P.CLEARANCE_GANTRY_X - 0.10, 0.0, P.CARWASH_PORTAL_Z[1] + 0.20, P.CLEARANCE_GANTRY_X + 0.10, 3.60, P.CARWASH_PORTAL_Z[1] + 0.40)
    box("carwash-gantry-top", P.CLEARANCE_GANTRY_X - 0.10, P.CLEARANCE_BAR_Y, P.CARWASH_PORTAL_Z[0] - 0.40, P.CLEARANCE_GANTRY_X + 0.10, 3.60, P.CARWASH_PORTAL_Z[1] + 0.40)
    box("trash-enclosure", P.TRASH_X[0], 0.0, P.TRASH_Z[0], P.TRASH_X[1], P.TRASH_H, P.TRASH_Z[1])
    box("ice-merchandiser", P.ICE_X[0], 0.0, P.ICE_Z[0], P.ICE_X[1], P.ICE_H, P.ICE_Z[1])
    box("propane-cage", P.PROPANE_X[0], 0.0, P.PROPANE_Z[0], P.PROPANE_X[1], P.PROPANE_H, P.PROPANE_Z[1])
    box("air-station", P.AIR_POS[0] - 0.35, 0.0, P.AIR_POS[1] - 0.45, P.AIR_POS[0] + 0.35, 1.62, P.AIR_POS[1] + 0.45)
    for i, ez in enumerate(P.EV_ZS):
        box(f"ev-charger-{i}", P.EV_X - 0.31, 0.0, ez - 0.31, P.EV_X, P.EV_H, ez + 0.31)
    # the pylon's plinth, as the box that contains it once turned
    a = math.radians(P.PYLON_YAW_DEG)
    hx = (P.PYLON_PAD_W * 0.5) * abs(math.cos(a)) + (P.PYLON_PAD_D * 0.5) * abs(math.sin(a))
    hz = (P.PYLON_PAD_W * 0.5) * abs(math.sin(a)) + (P.PYLON_PAD_D * 0.5) * abs(math.cos(a))
    box("pylon", P.PYLON_POS[0] - hx, 0.0, P.PYLON_POS[1] - hz, P.PYLON_POS[0] + hx, P.PYLON_CABINET_Y[1], P.PYLON_POS[1] + hz)
    return out


def practical_lights() -> list[dict]:
    """Where the station's own emitters are, for the runtime's night lighting."""
    out = []
    # Crisp 5000K commercial canopy LED downlights
    for lx in P.DOWNLIGHT_XS:
        for lz in P.DOWNLIGHT_ZS:
            out.append({"kind": "canopy-downlight", "pos": [lx, P.CLEAR_H - 0.04, lz], "colour": [0.98, 0.96, 0.92], "power_w": 55.0})
    # Warm 3800K convenience-store linear LED troffers
    ix0, ix1 = P.SHOP_X[0] + P.SHOP_WALL_T, P.SHOP_X[1] - P.SHOP_WALL_T
    z0, z1 = P.SHOP_Z[0] + P.SHOP_WALL_T, P.SHOP_Z[1] - P.SHOP_WALL_T
    nx = max(2, round((ix1 - ix0 - 3.0) / 3.2))
    nz = max(2, round((z1 - z0 - 3.0) / 3.2))
    for ix in range(nx):
        for iz in range(nz):
            tx = ix0 + 1.5 + (ix1 - ix0 - 3.0) * ix / (nx - 1)
            tz = z0 + 1.5 + (z1 - z0 - 3.0) * iz / (nz - 1)
            out.append({"kind": "shop-troffer", "pos": [tx, P.INTERIOR_CEIL_Y - 0.05, tz], "colour": [1.0, 0.90, 0.76], "power_w": 36.0})
    # Crisp 5800K beverage cooler wall wash + warm focal fountain/coffee bar wash inside the shop
    cx0, cx1 = P.COOLER_X
    for ci in range(3):
        tx = cx0 + (cx1 - cx0) * (ci + 0.5) / 3.0
        out.append({"kind": "shop-troffer", "pos": [tx, 1.85, z1 - P.COOLER_DEPTH - 0.45], "colour": [0.76, 0.92, 1.0], "power_w": 24.0})
    for fx_l in (26.6, 29.2):
        out.append({"kind": "shop-troffer", "pos": [fx_l, 2.12, z1 - 1.15], "colour": [1.0, 0.90, 0.76], "power_w": 26.0})
    for lx in P.CARWASH_LIGHT_XS:
        out.append({"kind": "carwash-light", "pos": [lx, P.CARWASH_CEIL_Y - 0.08, P.CARWASH_LANE_Z], "colour": [0.86, 0.95, 1.0], "power_w": 68.0})
    # Motivated exterior car-wash portal & pay-kiosk hood spill lights so glossy wet runoff reflects cleanly at night
    out.append({"kind": "carwash-light", "pos": [16.4, 3.05, P.CARWASH_LANE_Z], "colour": [0.90, 0.95, 1.0], "power_w": 56.0})
    out.append({"kind": "carwash-light", "pos": [13.2, 2.35, P.CARWASH_LANE_Z - 0.45], "colour": [1.0, 0.91, 0.74], "power_w": 36.0})
    out.append({"kind": "carwash-light", "pos": [41.2, 2.55, P.CARWASH_LANE_Z], "colour": [0.94, 0.93, 0.88], "power_w": 38.0})
    return out


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(gc.STATION_DIR))
    ap.add_argument("--preview", default=None)
    ap.add_argument("--views", default="hero,aerial,pump,shopfront")
    ap.add_argument("--samples", type=int, default=96)
    ap.add_argument("--width", type=int, default=1600)
    ap.add_argument("--height", type=int, default=900)
    ap.add_argument("--night", action="store_true")
    ap.add_argument("--no-export", action="store_true")
    args = ap.parse_args(argv)

    out_dir = Path(args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    texture_specs = [] if args.no_export else build_textures(out_dir)

    mc.reset_scene()
    palette = materials.palette()

    parts = []
    report = []
    for name, fn in PARTS:
        objs = fn(palette)
        joined = gc.join(objs, name)
        if joined is None:
            raise SystemExit(f"[gas-station] part '{name}' built nothing")
        tris = gc.triangle_count([joined])
        report.append({"part": name, "triangles": tris, "materials": len(joined.data.materials)})
        parts.append(joined)
        print(f"[gas-station] {name:11s} {tris:7d} triangles, {len(joined.data.materials):3d} materials")

    total = sum(r["triangles"] for r in report)
    print(f"[gas-station] total      {total:7d} triangles in {len(parts)} parts")
    if args.no_export:
        return

    glb_path = out_dir / "gas-station.glb"
    info = gc.export_glb(glb_path, parts)
    print(f"[gas-station] wrote {glb_path} ({info['bytes']} bytes, sha256 {info['sha256'][:16]}..., {info['primitives']} primitives, {len(info['materials'])} materials, {info['images']} images)")
    if info["images"] != 0:
        raise SystemExit("[gas-station] the GLB must carry no embedded images")
    if not info["all_primitives_have_uv0"]:
        raise SystemExit(f"[gas-station] primitives without TEXCOORD_0: {info['missing_uv0_materials']}")

    doc = gc.write_provenance(
        glb_path,
        info,
        {
            "name": "Fogline fuel station",
            "brand": "The station's architecture, proportions and colours follow the real station on this lot (the reference set's photograph sf-shell-19th.jpg). The operator's emblem and the store's name are trademarks and are not reproduced: a neutral mark and an invented name stand in their place.",
            "frame": {
                "convention": "game / glTF local, right-handed, +Y up, metres",
                "x": "along the main-street frontage",
                "y": "up; 0 is the top of the forecourt slab",
                "z": "from the property line into the lot (the public sidewalk is at z < 0)",
                "lot_m": [P.LOT_W, P.LOT_D],
                "shopCeilingM": P.INTERIOR_CEIL_Y,
            },
            "placement": {
                "canopyRecord": str(P.SITE_RECORDS["canopy"]),
                "shopRecord": str(P.SITE_RECORDS["shop"]),
                "canopyCentreModel": [(P.CANOPY_X[0] + P.CANOPY_X[1]) * 0.5, (P.CANOPY_Z[0] + P.CANOPY_Z[1]) * 0.5],
                "shopCentreModel": [(P.SHOP_RECORD_X[0] + P.SHOP_RECORD_X[1]) * 0.5, (P.SHOP_RECORD_Z[0] + P.SHOP_RECORD_Z[1]) * 0.5],
                "shopBuildingCentreModel": [(P.SHOP_X[0] + P.SHOP_X[1]) * 0.5, (P.SHOP_Z[0] + P.SHOP_Z[1]) * 0.5],
                "note": "the runtime stands the model on the canopy record's outline, turned so +Z runs east into the lot, and checks the OSM shop record centre against shopCentreModel (the 8.5 m store sits in the west half of that record and the attached drive-through car wash sits in the east half over OSM tunnel 1357099403)",
            },
            "parts": report,
            "materials": materials.palette_report(),
            "textures": texture_specs,
            "materialRouting": "kit-named materials resolve through eo_render::cc0::kit_class() to 4K CC0 PBR scans; gas-uv-* materials bind external deterministic 512x512 RGBA8 UV0 PBR/backlit texture maps; gas-* materials are scalar glTF factors/emitters; glass-station-* are low-diffuse Fresnel blended glass so the modelled interior shows through",
            "tableValues": {
                "accessibleSpaceWidthM": P.ACCESSIBLE_SPACE_W,
                "accessibleSpaceLengthM": P.ACCESSIBLE_SPACE_L,
                "accessAisleWidthM": P.ACCESSIBLE_AISLE_W,
                "hatchSpacingMaxM": P.ACCESSIBLE_HATCH_SPACING,
                "noParkingLetterHeightMinM": P.ACCESSIBLE_LETTER_H,
                "isaSymbolSizeMinM": P.ACCESSIBLE_ISA_SIZE,
                "accessibleSignBottomMinM": P.ACCESSIBLE_SIGN_BOTTOM,
                "accessibleSignAreaMinM2": P.ACCESSIBLE_SIGN_AREA,
                "accessibleVerticalClearanceMinM": P.ACCESSIBLE_CLEAR_H,
                "offStreetStallM": [P.STALL_W, P.STALL_L],
                "lotLineWidthM": P.LOT_LINE_W,
            },
            "sources": P.SOURCES,
            "collision": collision_boxes(),
            "practicalLights": practical_lights(),
            "notInThisAsset": "the kerb, the sidewalk, the driveway aprons and every street marking are built by eo-street from the California street-standards table",
        },
    )
    print(f"[gas-station] wrote {glb_path.with_suffix('.provenance.json')} ({len(doc['collision'])} collision boxes, {len(doc['practicalLights'])} lights, {len(texture_specs)} UV0 texture sets)")

    if args.preview:
        import preview

        preview.add_ground()
        written = preview.render(
            Path(args.preview).resolve(),
            [v for v in args.views.split(",") if v],
            samples=args.samples,
            width=args.width,
            height=args.height,
            night=args.night,
        )
        for w in written:
            print(f"[gas-station] preview {w}")


if __name__ == "__main__":
    main()
