"""Hyper-detail aging, fuel spills, trash, windblown leaves & lived-in station storytelling.

Builds the 11th part (`aging`) of the Fogline fuel station at 19th Ave & Lincoln Way
(`EST. 1998`), instancing every 3D litter & service prop directly from the standalone
4K photoreal Blender Hero Prop Library (`scripts/blender-buildings/gas-station/props/`):

1. 4K (4096x4096) soft-alpha UV0 PBR ground & wall decals (`gas-uv-station-aging`):
   - Q0: Iridescent gasoline & diesel fuel spill slicks beside pump nozzles & UST lids
   - Q1: Dark crankcase motor oil pan puddles + swept tan granular oil-dry clay
   - Q2: Real scanned SF sidewalk chewing gum, dried espresso splash & boot grime
   - Q3: Real scanned vertical rust drips, coastal moss, exhaust soot & tire/bumper scuffs
2. Standalone 4K photoreal Blender Hero Props (all grounded flush, zero floating, zero
   obstruction to the walkable shop entrance or car-wash drive-through bore):
   - `prop_coffee_cup`: 16 oz Fogline Roasters paper cups with embossed waffle kraft sleeves & black sip lids
   - `prop_soda_can`: Crushed 12 oz aluminum cans (`BAY COLA`, `PACIFIC`, `VOLT 16`) with scraped silver crease scars
   - `prop_trash_bag`: Glossy crinkled 55-gal black LDPE garbage bags with red drawstrings & gathered rosette knots
   - `prop_cardboard_box`: Bowed collapsed `Cardboard004` shipping cartons with BOPP tape, barcode labels & damp base
   - `prop_milk_crate`: Open-lattice molded HDPE `PACIFIC DAIRY` milk crates
   - `prop_safety_cone`: Weathered 28" dusty orange traffic cones with 3M tile-grid collars & tire-skid grime
   - `prop_fluid_jugs`: 1-gal cyan fluid-level windshield washer jug (hollow handle) & 1-qt metallic 5W-30 oil bottle
   - `prop_street_litter`: Curled printed thermal receipts, crinkled foil `SUNSET KETTLE CHIPS` pouches,
     260 veined dried coastal eucalyptus/oak leaves, and 36 cork-speckled cigarette butts
   - Plus crumpled wadded paper towels, overflowing island trash-bin liner flaps, asymmetric crash-hoop
     bumper scuffs, and a tar-sealed saw-cut asphalt utility trench repair patch.
"""

from __future__ import annotations

import math
import random
import sys
from pathlib import Path
from typing import Any

import bmesh
from mathutils import Vector

HERE = Path(__file__).resolve().parent
PROPS_DIR = HERE / "props"
for _d in (str(HERE), str(PROPS_DIR)):
    if _d not in sys.path:
        sys.path.insert(0, _d)

import gas_common as gc  # noqa: E402
import market_common as mc  # noqa: E402
import params as P  # noqa: E402
import prop_cardboard_box  # noqa: E402
import prop_coffee_cup  # noqa: E402
import prop_common as PC  # noqa: E402
import prop_fluid_jugs  # noqa: E402
import prop_milk_crate  # noqa: E402
import prop_safety_cone  # noqa: E402
import prop_soda_can  # noqa: E402
import prop_street_litter  # noqa: E402
import prop_trash_bag  # noqa: E402


def _box(name, x0, y0, z0, x1, y1, z1, mat, bevel=0.0, segs=1):
    return mc.add_box(name, x0, y0, z0, x1, y1, z1, mat=mat, bevel=bevel, bevel_segments=segs)


def _cyl(name, cx, y0, cz, r, h, mat, segs=24, axis="Y", r_top=None, smooth=True):
    return mc.add_cylinder(name, cx, y0, cz, r, r if r_top is None else r_top, h, segments=segs, mat=mat, axis=axis, smooth=smooth)


# UV0 pixel rects in 1024x1024 virtual coordinates for 4K `gas-uv-station-aging`
UV_FUEL_SLICK = (0, 0, 512, 512)
UV_OIL_CLAY = (512, 0, 1024, 512)
UV_GUM_GRIME = (0, 512, 512, 1024)
UV_RUST_SCUFF = (512, 512, 1024, 1024)


def _ground_decal(
    name: str,
    cx: float,
    cz: float,
    w: float,
    d: float,
    y: float,
    yaw_deg: float,
    mat,
    uv_px: tuple[int, int, int, int],
):
    """Rotated horizontal soft-alpha UV0 decal quad facing +Y at exact height `y`."""
    a = math.radians(yaw_deg)
    ca, sa = math.cos(a), math.sin(a)
    hw, hd = w * 0.5, d * 0.5

    def pt(lx: float, lz: float) -> tuple[float, float, float]:
        return (cx + lx * ca - lz * sa, y, cz + lx * sa + lz * ca)

    pts = [pt(-hw, -hd), pt(hw, -hd), pt(hw, hd), pt(-hw, hd)]
    return gc.add_uv_quad(name, pts, mat=mat, uv_px=uv_px, tex_size=1024.0)


def _wall_decal(
    name: str,
    center: tuple[float, float, float],
    normal: tuple[float, float, float],
    w: float,
    h: float,
    mat,
    uv_px: tuple[int, int, int, int] = UV_RUST_SCUFF,
    offset: float = 0.0045,
):
    """Vertical soft-alpha UV0 grime/rust/scuff decal quad proud of a wall or curb face."""
    return gc.add_uv_panel(name, center, normal, w, h, mat=mat, uv_px=uv_px, tex_size=1024.0, offset=offset)


def _add_crumpled_wad(
    bm,
    x: float,
    y: float,
    z: float,
    radius: float,
    rng: random.Random,
) -> None:
    """Multi-faceted crumpled paper towel / napkin wad resting flush on ground."""
    ret = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    for v in ret["verts"]:
        j = rng.uniform(0.58, 1.24)
        gx = x + v.co.x * radius * j
        gy = y + max(0.002, (v.co.z * 0.65 + 0.62) * radius * j)
        gz = z - v.co.y * radius * j
        v.co = Vector(mc.g2b(gx, gy, gz))


# ----------------------------------------------------------------------- builder
def build_aging(p: dict[str, Any]) -> list[Any]:
    out: list[Any] = []
    rng = random.Random(199809)
    m_age = p["uv_station_aging"]
    m_lit = p["uv_props_litter"]

    # =========================================================================
    # 1. 4K IRIDESCENT GASOLINE & DIESEL FUEL SPILL SLICKS (Q0)
    # =========================================================================
    fuel_spills = (
        (19.42, 11.42, 1.38, 1.18, 0.0052, 18.0),    # Pump 2 hero iridescent gas spill
        (18.92, 13.98, 1.18, 1.02, 0.0052, -34.0),   # Pump 1 east side fuel spill
        (26.32, 11.38, 1.15, 0.96, 0.0052, 62.0),    # Pump 4 north-east bay spill
        (25.78, 14.02, 1.05, 0.92, 0.0052, 142.0),   # Pump 3 older spill
        (19.38, 3.44, 1.36, 1.14, 0.0052, -22.0),    # Pump 6 west bay spill
        (19.04, 5.98, 1.16, 0.98, 0.0052, 108.0),    # Pump 5 spill
        (25.82, 5.88, 1.72, 1.38, 0.0052, -14.0),    # Pump 7 HEAVY Diesel #2 spill
        (26.35, 3.48, 1.24, 1.08, 0.0052, 46.0),     # Pump 8 Diesel/Unleaded spill
        (33.35, 11.25, 1.35, 1.15, 0.0062, 24.0),    # UST delivery pad spill 1
        (32.70, 13.95, 1.48, 1.24, 0.0062, -48.0),   # UST delivery pad spill 2
        (18.52, 12.42, 0.56, 0.44, P.ISLAND_H + 0.0062, 31.0),  # Pump 2 island deck drip
    )
    for i, (cx, cz, w, d, yy, yaw) in enumerate(fuel_spills):
        out.append(_ground_decal(f"aging-fuel-spill-{i}", cx, cz, w, d, yy, yaw, m_age, UV_FUEL_SLICK))

    # =========================================================================
    # 2. 4K MOTOR OIL PAN PUDDLES + SWEPT TAN OIL-DRY CLAY ABSORBENT (Q1)
    # =========================================================================
    oil_clay_patches = (
        (18.75, 10.22, 1.28, 1.08, 0.0056, -15.0),   # Pump 2 fueling lane engine drip + swept kitty-litter
        (19.35, 2.38, 1.18, 0.96, 0.0056, 125.0),    # Pump 6 fueling lane oil-dry sweep
        (26.18, 7.08, 1.38, 1.16, 0.0056, 42.0),     # Pump 7 Diesel lane heavy crankcase drip
        (7.95, 3.35, 1.25, 1.05, 0.0050, -52.0),     # Air/Water bay hood-pop oil/coolant stain
    )
    for i, (cx, cz, w, d, yy, yaw) in enumerate(oil_clay_patches):
        out.append(_ground_decal(f"aging-oil-clay-{i}", cx, cz, w, d, yy, yaw, m_age, UV_OIL_CLAY))
    # Dumpster leachate uses the dark glossy oil/splash quadrant of `uv_forecourt_wear`
    # `(512, 512, 1024, 1024)` (smooth feathered dark wet grease/runoff — ZERO rainbow petrol,
    # ZERO tan kitty-litter square, ZERO white chewing-gum polka dots!).
    m_wear = p["uv_forecourt_wear"]
    uv_leachate = (512, 512, 1024, 1024)
    out.append(_ground_decal("aging-dumpster-leachate", 3.16, 6.60, 1.65, 1.38, 0.0052, 24.0, m_wear, uv_leachate))
    out.append(_ground_decal("aging-dumpster-leachate-2", 2.94, 5.98, 1.25, 1.05, 0.0046, -56.0, m_wear, uv_leachate))
    out.append(_ground_decal("aging-wash-queue-oil", 13.85, 34.45, 1.15, 0.92, 0.0050, -14.0, m_age, UV_OIL_CLAY))

    # Soft feathered near-field ground contact-AO & curb grime decals anchoring dumpster props,
    # corrugated enclosure threshold, and car-wash gantry/bollard footprints cleanly to the pavement!
    uv_ao_pad = (512, 0, 1024, 512)
    for ai, (ax, az, aw, ad, ayaw) in enumerate((
        (2.58, 7.00, 1.10, 4.40, 0.0),      # Dumpster corrugated double-door threshold shadow/grime
        (2.80, 8.55, 0.95, 1.25, 8.0),      # Stacked blue & black milk crates + washer jug contact AO
        (2.82, 7.52, 1.10, 1.05, -12.0),    # Cardboard cartons ground contact shadow
        (3.08, 5.48, 1.35, 1.45, 14.0),     # 3-bag garbage cluster ground contact shadow
        (16.55, 32.45, 0.72, 0.72, 0.0),    # Car-wash clearance gantry west baseplate contact grime
        (16.55, 36.85, 0.72, 0.72, 0.0),    # Car-wash clearance gantry east baseplate contact grime
        (17.62, 32.57, 0.56, 0.56, 0.0),    # Car-wash south-west portal bollard contact grime
        (17.62, 36.73, 0.56, 0.56, 0.0),    # Car-wash south-east portal bollard contact grime
        (11.76, 31.74, 0.58, 0.58, 0.0),    # Pay-island south bollard contact grime
        (16.04, 31.74, 0.58, 0.58, 0.0),    # Pay-island north bollard contact grime
    )):
        out.append(_ground_decal(f"aging-contact-ao-{ai}", ax, az, aw, ad, 0.0024, ayaw, m_wear, uv_ao_pad))

    # =========================================================================
    # 3. 4K SCANNED SIDEWALK CHEWING GUM, COFFEE SPLASH & BOOT GRIME (Q2)
    # =========================================================================
    gum_patches = (
        (27.50, 21.15, 2.30, 1.50, 0.0058, 0.0),     # Storefront main entrance apron
        (29.85, 21.20, 2.10, 1.45, 0.0058, 165.0),   # North storefront promenade
        (23.10, 21.25, 2.20, 1.45, 0.0058, 22.0),    # South storefront promenade
        (37.90, 20.95, 1.85, 1.30, 0.0058, -18.0),   # Ice merchandiser & propane cage traffic
        (22.60, 12.70, 1.55, 1.10, P.ISLAND_H + 0.0058, 12.0),   # East island trash bin grime & gum
        (22.60, 4.70, 1.55, 1.10, P.ISLAND_H + 0.0058, -170.0),  # West island trash bin grime & gum
        (7.15, 2.35, 1.50, 1.35, 0.0052, 48.0),      # Air/Water/Vac standing apron
        (14.65, 32.55, 1.45, 1.15, 0.0052, -28.0),   # Car-wash pay kiosk driver window drop zone
    )
    for i, (cx, cz, w, d, yy, yaw) in enumerate(gum_patches):
        out.append(_ground_decal(f"aging-gum-grime-{i}", cx, cz, w, d, yy, yaw, m_age, UV_GUM_GRIME))

    # =========================================================================
    # 4. 4K VERTICAL RUST DRIPS, COASTAL MOSS, EXHAUST SOOT & CURB SCUFFS (Q3)
    # =========================================================================
    for iz, cz in enumerate(P.ISLAND_ZS):
        for side_s, sz in (("w", -1.0), ("e", 1.0)):
            z_face = cz + sz * (P.ISLAND_W * 0.5)
            for xi, xc in enumerate((19.5, 22.6, 25.7)):
                out.append(_wall_decal(f"aging-curb-{iz}-{side_s}-{xi}", (xc, 0.075, z_face), (0.0, 0.0, sz), 2.85, 0.135, m_age, offset=0.005))
    for iz, cz in enumerate(P.COLUMN_ZS):
        for ix, cx in enumerate(P.COLUMN_XS):
            cw2 = P.COLUMN_W * 0.5 + 0.009
            for tag, pos, nrm in (
                ("w", (cx, P.ISLAND_H + 0.42, cz - cw2), (0.0, 0.0, -1.0)),
                ("e", (cx, P.ISLAND_H + 0.42, cz + cw2), (0.0, 0.0, 1.0)),
                ("s", (cx - cw2, P.ISLAND_H + 0.42, cz), (-1.0, 0.0, 0.0)),
                ("n", (cx + cw2, P.ISLAND_H + 0.42, cz), (1.0, 0.0, 0.0)),
            ):
                out.append(_wall_decal(f"aging-col-{iz}-{ix}-{tag}", pos, nrm, P.COLUMN_W * 0.94, 0.72, m_age, offset=0.005))
    for wi, wz in enumerate((23.6, 26.2, 28.8)):
        out.append(_wall_decal(f"aging-southwall-{wi}", (P.SHOP_X[0], 0.92, wz), (-1.0, 0.0, 0.0), 2.55, 1.78, m_age, offset=0.006))
    out.append(_wall_decal("aging-cw-lintel-s", (P.CARWASH_X[0], P.CARWASH_PORTAL_H + 0.34, P.CARWASH_LANE_Z), (-1.0, 0.0, 0.0), 3.60, 0.62, m_age, offset=0.006))
    out.append(_wall_decal("aging-cw-lintel-n", (P.CARWASH_X[1], P.CARWASH_PORTAL_H + 0.34, P.CARWASH_LANE_Z), (1.0, 0.0, 0.0), 3.60, 0.62, m_age, offset=0.006))
    # Lower splash/runoff grime along the east concrete boundary wall & car-wash approach piers
    ez_in = P.EAST_WALL_Z[0]
    for ewi, ewx in enumerate((7.2, 10.6, 14.0, 16.8)):
        out.append(_wall_decal(f"aging-eastwall-base-{ewi}", (ewx, 0.24, ez_in), (0.0, 0.0, -1.0), 3.30, 0.46, m_age, offset=0.006))
    out.append(_wall_decal("aging-planter-sw", (P.SW_PLANTER_X[1], 0.12, 2.45), (1.0, 0.0, 0.0), 3.20, 0.21, m_age, offset=0.005))
    out.append(_wall_decal("aging-planter-drv", (8.90, 0.12, P.DRIVE_PLANTER_Z[0]), (0.0, 0.0, -1.0), 4.50, 0.21, m_age, offset=0.005))
    out.append(_wall_decal("aging-planter-lincoln", (P.PLANTER_X[0], 0.12, (P.PLANTER_Z[0] + P.PLANTER_Z[1]) * 0.5), (-1.0, 0.0, 0.0), 5.20, 0.21, m_age, offset=0.005))

    # =========================================================================
    # 5. SAW-CUT ASPHALT UTILITY TRENCH REPAIR PATCH (SW Forecourt Blacktop)
    # =========================================================================
    px0, px1, pz0, pz1 = 9.20, 12.10, 4.10, 5.25
    out.append(_box("aging-asphalt-patch", px0, 0.0, pz0, px1, 0.0038, pz1, p["asphalt_patch"], bevel=0.002))
    st = 0.022
    out.append(_box("aging-patch-seam-w", px0 - st, 0.0, pz0 - st, px0 + st, 0.0046, pz1 + st, p["caulk_dark"]))
    out.append(_box("aging-patch-seam-e", px1 - st, 0.0, pz0 - st, px1 + st, 0.0046, pz1 + st, p["caulk_dark"]))
    out.append(_box("aging-patch-seam-s", px0 - st, 0.0, pz0 - st, px1 + st, 0.0046, pz0 + st, p["caulk_dark"]))
    out.append(_box("aging-patch-seam-n", px0 - st, 0.0, pz1 - st, px1 + st, 0.0046, pz1 + st, p["caulk_dark"]))

    # =========================================================================
    # 6. ASYMMETRIC BUMPER SCRAPE MARKS ON LANE-FACING YELLOW CRASH HOOPS
    # =========================================================================
    for iz, cz in enumerate(P.ISLAND_ZS):
        hr = P.HOOP_W * 0.5
        for hi, hx in enumerate(P.HOOP_XS):
            sz_f = -hr if (iz + hi) % 2 == 0 else hr
            scuff_y = P.ISLAND_H + (0.31 if hi == 0 else 0.37)
            out.append(_cyl(f"aging-hoop-scuff-{iz}-{hi}", hx, scuff_y, cz + sz_f, P.HOOP_R + 0.002, 0.036, p["scuff_rubber"], segs=12))

    # =========================================================================
    # 7. OVERFLOWING ISLAND TRASH BINS (LINER FLAPS & 4K CRINKLED LDPE MOUNDS)
    # =========================================================================
    bm_bin_bag = bmesh.new()
    for iz, cz in enumerate(P.ISLAND_ZS):
        for ib, bx in enumerate((P.BIN_X - 0.36, P.BIN_X + 0.36)):
            bz = cz + (0.28 if ib == 0 else -0.28)
            by_lip = P.ISLAND_H + 0.715
            for side_k in range(2):
                ang = (0.0 if side_k == 0 else math.pi * 0.5) + (iz * 0.8 + ib * 1.3)
                ox = bx + math.cos(ang) * 0.228
                oz = bz + math.sin(ang) * 0.228
                nx, nz = math.cos(ang), math.sin(ang)
                tx, tz = -nz, nx
                w_fl = 0.13
                h_fl = rng.uniform(0.055, 0.095)
                v0 = bm_bin_bag.verts.new(Vector(mc.g2b(ox - tx * w_fl, by_lip + 0.015, oz - tz * w_fl)))
                v1 = bm_bin_bag.verts.new(Vector(mc.g2b(ox + tx * w_fl, by_lip + 0.015, oz + tz * w_fl)))
                v2 = bm_bin_bag.verts.new(Vector(mc.g2b(ox + tx * w_fl * 0.72 + nx * 0.014, by_lip - h_fl, oz + tz * w_fl * 0.72 + nz * 0.014)))
                v3 = bm_bin_bag.verts.new(Vector(mc.g2b(ox - tx * w_fl * 0.85 + nx * 0.010, by_lip - h_fl * 0.82, oz - tz * w_fl * 0.85 + nz * 0.010)))
                bm_bin_bag.faces.new((v0, v1, v2, v3))
            # 4K crinkled black LDPE trash mound sitting cleanly inside the open bin chute (clear of 4 corner posts!)
            out += PC.place_all(
                prop_trash_bag.build_trash_bag(f"aging-bin-mound-{iz}-{ib}", p, 0.105, 0.105, 0.105, 8100 + iz * 10 + ib, segs_u=24, segs_v=14),
                (bx, by_lip - 0.020, bz),
                yaw_deg=rng.uniform(0.0, 360.0),
            )
    if bm_bin_bag.faces:
        out.append(mc._create_bmesh_object("aging-bin-liners", bm_bin_bag, mat=p["litter_trash_bag"], smooth=False))
    else:
        bm_bin_bag.free()

    # =========================================================================
    # 8. STANDALONE 4K BLENDER HERO LITTER: CUPS, CRUSHED CANS, RECEIPTS, CHIPS & BUTTS
    # =========================================================================
    # 8a. 16 oz Fogline Roasters Coffee Cups (`prop_coffee_cup`)
    coffee_cups = (
        (P.BIN_X - 0.42, P.ISLAND_H + 1.01, P.ISLAND_ZS[1] + 0.24, 118.0, False),    # forgotten upright atop East island bin hood
        (18.02, P.ISLAND_H + 0.835, P.ISLAND_ZS[1] + 0.34, 82.0, False),             # upright centered on Pump 2 squeegee hood
        (19.95, 0.002, 11.82, 64.0, True),                                            # tipped beside Pump 2 island curb
        (23.38, P.ISLAND_H + 0.002, P.ISLAND_ZS[1] - 0.34, -118.0, True),             # tipped clear of East island trash bin
        (22.25, 0.002, 5.56, 15.0, True),                                             # tipped beside West island curb
        (26.48, 0.002, 5.52, 132.0, True),                                            # tipped near Pump 7 Diesel curb
        (7.72, 0.002, 1.62, -74.0, True),                                             # tipped beside Air/Water concrete plinth
        (15.20, 0.002, 24.40, 48.0, True),                                            # near south ADA/EV wheel stop
        (14.55, 0.002, 32.30, -18.0, True),                                           # dropped beside car-wash pay kiosk
        (26.15, 0.002, 21.65, 115.0, False),                                          # upright near storefront window sill
    )
    for i, (cx, cy, cz, yaw, tip) in enumerate(coffee_cups):
        out += PC.place_all(
            prop_coffee_cup.build_coffee_cup(f"aging-cup-{i}", p, tipped=tip, segs=24),
            (cx, cy, cz),
            yaw_deg=yaw,
        )

    # 8b. Crushed 12 oz Aluminum Soda Cans (`prop_soda_can`: BAY COLA / PACIFIC / VOLT 16)
    crushed_cans = (
        (18.55, 0.002, 11.90, 34.0, "can_cola", 0.56),
        (22.15, 0.002, 13.48, -62.0, "can_spark", 0.46),
        (23.22, P.ISLAND_H + 0.002, 12.92, 110.0, "can_volt", 0.58),
        (25.35, 0.002, 5.58, 18.0, "can_volt", 0.50),
        (19.70, 0.002, 3.85, -135.0, "can_cola", 0.52),
        (6.48, 0.002, 2.75, 76.0, "can_spark", 0.54),
        (2.38, 0.002, 3.55, -28.0, "can_cola", 0.44),
        (3.38, 0.002, 6.22, 52.0, "can_volt", 0.60),
        (11.15, 0.002, 29.45, -84.0, "can_spark", 0.48),
        (13.85, 0.002, 32.22, 145.0, "can_spark", 0.52),
        (29.35, 0.002, 21.80, 12.0, "can_volt", 0.42),
        (36.90, 0.002, 21.10, -45.0, "can_cola", 0.50),
        (42.90, 0.002, 13.20, 88.0, "can_spark", 0.54),
        (14.92, 0.002, 28.42, -12.0, "can_cola", 0.48),
    )
    for i, (cx, cy, cz, yaw, var, cr) in enumerate(crushed_cans):
        out += PC.place_all(
            prop_soda_can.build_soda_can(f"aging-can-{i}", p, variant=var, crush=cr, segs=24),
            (cx, cy, cz),
            yaw_deg=yaw,
        )

    # 8c. Curled Printed 4K Thermal Receipts (`prop_street_litter.build_thermal_receipt`)
    receipt_spots = (
        (19.62, 0.001, 11.96, 22.0, 401),          # Pump 2 fuel receipt on concrete
        (23.30, P.ISLAND_H + 0.001, 12.60, -38.0, 402),
        (26.58, P.ISLAND_H + 0.001, 12.16, 112.0, 403),
        (25.65, 0.001, 5.48, -64.0, 404),          # Pump 7 Diesel receipt
        (14.95, 0.001, 32.35, 16.0, 405),          # Car-wash pay kiosk receipt 1
        (15.32, 0.001, 32.48, -88.0, 406),         # Car-wash pay kiosk receipt 2
        (7.65, 0.001, 2.85, 44.0, 407),
        (26.10, 0.001, 20.85, -14.0, 408),         # Storefront promenade receipt
    )
    for i, (rx, ry, rz, yaw, rseed) in enumerate(receipt_spots):
        out += PC.place_all(
            prop_street_litter.build_thermal_receipt(f"aging-rcpt-{i}", p, seed=rseed),
            (rx, ry, rz),
            yaw_deg=yaw,
        )

    # 8d. Crinkled Metallic Foil `SUNSET KETTLE CHIPS` Pouches (`prop_street_litter.build_chip_bag`)
    chip_spots = (
        (22.35, 0.001, 11.84, 28.0, 501),          # beside East island bin curb (clear of kerb!)
        (25.95, 0.001, 5.52, -46.0, 502),          # beside Pump 7 curb
        (6.82, 0.001, 3.08, 118.0, 503),           # near Air/Water bay (clear of soda can!)
        (14.30, 0.001, 32.18, -22.0, 504),         # beside car-wash pay kiosk
        (3.18, 0.001, 8.06, 74.0, 505),            # beside dumpster enclosure (clear of milk crate!)
        (28.40, 0.001, 21.45, -112.0, 506),        # storefront walkway edge
    )
    for i, (fx, fy, fz, yaw, fseed) in enumerate(chip_spots):
        out += PC.place_all(
            prop_street_litter.build_chip_bag(f"aging-chips-{i}", p, seed=fseed),
            (fx, fy, fz),
            yaw_deg=yaw,
        )

    # 8e. Crumpled Windshield Paper Towel Wads (tucked around island trash bins & squeegees)
    bm_paper = bmesh.new()
    bm_kraft_lit = bmesh.new()
    for px, py, pz, rad in (
        (18.65, P.ISLAND_H + 0.003, 12.92, 0.036),
        (22.05, P.ISLAND_H + 0.003, 12.88, 0.040),
        (22.42, 0.003, 11.92, 0.036),
        (23.18, 0.003, 13.45, 0.038),
        (22.12, P.ISLAND_H + 0.003, 4.92, 0.042),
        (22.92, 0.003, 5.45, 0.036),
        (18.90, 0.003, 3.92, 0.038),
        (13.20, 0.003, 32.15, 0.038),
        (6.75, 0.003, 1.58, 0.040),
        (2.62, 0.003, 6.85, 0.044),
        (2.80, 0.003, 7.65, 0.042),
        (28.85, 0.003, 21.55, 0.036),
        (15.60, 0.003, 22.85, 0.034),
        (11.60, 0.003, 29.85, 0.038),
    ):
        _add_crumpled_wad(bm_paper, px, py, pz, rad, rng)
    for px, py, pz, rad in (
        (22.52, 0.003, 13.46, 0.046),
        (2.74, 0.003, 5.65, 0.052),
        (10.25, 0.003, 29.55, 0.044),
        (7.85, 0.003, 1.88, 0.042),
        (36.20, 0.003, 21.40, 0.044),
    ):
        _add_crumpled_wad(bm_kraft_lit, px, py, pz, rad, rng)
    out.append(mc._create_bmesh_object("aging-litter-paper", bm_paper, mat=p["litter_paper"], smooth=False))
    out.append(mc._create_bmesh_object("aging-litter-kraft", bm_kraft_lit, mat=p["litter_kraft"], smooth=False))

    # 8f. UV0 Cork-Speckled Cigarette Butts (`prop_street_litter.append_cig_butt_to_bmesh`)
    bm_cigs = bmesh.new()
    uv_cigs = bm_cigs.loops.layers.uv.new("UVMap")
    cig_zones = (
        (22.5, 11.92, 0.001, 1.1, 0.25, 7),
        (22.5, 5.48, 0.001, 1.1, 0.25, 6),
        (19.2, 11.90, 0.001, 0.8, 0.22, 5),
        (7.2, 1.65, 0.001, 0.9, 0.45, 6),
        (25.8, 21.55, 0.001, 1.4, 0.35, 6),
        (2.7, 6.80, 0.001, 0.4, 1.20, 6),
    )
    for zx, zz, zy, rx, rz, cnt in cig_zones:
        for _ in range(cnt):
            prop_street_litter.append_cig_butt_to_bmesh(
                bm_cigs, uv_cigs,
                zx + rng.uniform(-rx, rx), zy, zz + rng.uniform(-rz, rz),
                rng.uniform(0.0, 360.0),
            )
    bmesh.ops.recalc_face_normals(bm_cigs, faces=bm_cigs.faces)
    out.append(mc._create_bmesh_object("aging-cig-butts", bm_cigs, mat=m_lit, smooth=True, recalc_normals=False))

    # =========================================================================
    # 9. 260 WINDBLOWN 4K VEINED DRY EUCALYPTUS / OAK LEAVES IN CURB WIND-TRAPS
    # =========================================================================
    bm_leaves = bmesh.new()
    uv_leaves = bm_leaves.loops.layers.uv.new("UVMap")
    leaf_traps = (
        (P.PLANTER_X[0] - 0.35, (P.PLANTER_Z[0] + P.PLANTER_Z[1]) * 0.5, 0.001, 0.42, 3.1, 48),       # Lincoln Way planter curb (closest to GGP!)
        (P.SW_PLANTER_X[1] + 0.35, 2.45, 0.001, 0.45, 1.85, 36),   # SW planter curb near Air/Water
        (8.90, P.DRIVE_PLANTER_Z[0] - 0.35, 0.001, 2.5, 0.42, 42), # South drive planter curb
        (17.20, P.ISLAND_ZS[1], 0.001, 0.45, 0.72, 22),            # East island south bullnose wind pocket
        (17.20, P.ISLAND_ZS[0], 0.001, 0.45, 0.72, 20),            # West island south bullnose wind pocket
        (28.05, P.ISLAND_ZS[0], 0.001, 0.45, 0.72, 20),            # West island north bullnose wind pocket
        (2.85, 7.00, 0.001, 0.55, 2.10, 26),                       # Trash enclosure curb drift
        (15.75, 25.80, 0.001, 0.42, 3.10, 28),                     # South EV wall base wind pocket
        (16.90, 36.85, 0.001, 1.20, 0.35, 18),                     # Car-wash east curb wind trap
    )
    for tx, tz, ty, rx, rz, count in leaf_traps:
        for _ in range(count):
            prop_street_litter.append_dry_leaf_to_bmesh(
                bm_leaves, uv_leaves,
                tx + rng.gauss(0.0, rx * 0.45),
                ty,
                tz + rng.gauss(0.0, rz * 0.45),
                rng.uniform(0.0, 360.0),
                length=rng.uniform(0.056, 0.098),
                curl=rng.uniform(0.004, 0.011),
            )
    bmesh.ops.recalc_face_normals(bm_leaves, faces=bm_leaves.faces)
    out.append(mc._create_bmesh_object("aging-dry-leaves", bm_leaves, mat=m_lit, smooth=False, recalc_normals=False))

    # =========================================================================
    # 10. STANDALONE 4K SERVICE CLUTTER: CONES, GARBAGE BAGS, MILK CRATES, CARTONS, JUGS
    # =========================================================================
    # 10a. Weathered 28" Traffic Cones (`prop_safety_cone` — clear of lanes & car-wash bore!)
    out += PC.place_all(prop_safety_cone.build_safety_cone("aging-cone-ust", p), (31.75, 0.0, 10.35), yaw_deg=17.0)
    out += PC.place_all(prop_safety_cone.build_safety_cone("aging-cone-wash", p), (16.05, 0.0, 32.22), yaw_deg=-26.0)

    # 10b. Gravity-Slumped Organic Black 55-Gal LDPE Garbage Bags (`prop_trash_bag` — zero interpenetration!)
    out += PC.place_all(prop_trash_bag.build_trash_bag("aging-bag-0", p, 0.25, 0.38, 0.23, 9101), (2.98, 0.0, 5.34), yaw_deg=18.0)
    out += PC.place_all(prop_trash_bag.build_trash_bag("aging-bag-1", p, 0.24, 0.43, 0.22, 9102), (2.94, 0.0, 6.06), yaw_deg=-64.0)
    out += PC.place_all(prop_trash_bag.build_trash_bag("aging-bag-2", p, 0.24, 0.35, 0.22, 9103), (3.64, 0.0, 5.66), yaw_deg=134.0)

    # 10c. Open-Lattice Molded HDPE Dairy Milk Crates (`prop_milk_crate`: `PACIFIC DAIRY`)
    out += PC.place_all(prop_milk_crate.build_milk_crate("aging-crate-0", p, "blue"), (2.76, 0.0, 8.65), yaw_deg=8.0)
    out += PC.place_all(prop_milk_crate.build_milk_crate("aging-crate-1", p, "blue"), (2.77, 0.282, 8.64), yaw_deg=-5.0)
    out += PC.place_all(prop_milk_crate.build_milk_crate("aging-crate-2", p, "black"), (2.74, 0.0, 8.20), yaw_deg=14.0)

    # 10d. Three Distinct Corrugated Shipping Cartons (upright closed box, open half-crushed box
    # with splayed flaps, and collapsed flat sheet beside — ZERO Russian-doll clones, ZERO clipping!)
    out += PC.place_all(prop_cardboard_box.build_cardboard_box("aging-carton-0", p, 0.44, 0.56, 0.34, variant="closed_3d"), (2.72, 0.0, 7.72), yaw_deg=174.0)
    out += PC.place_all(prop_cardboard_box.build_cardboard_box("aging-carton-1", p, 0.40, 0.30, 0.32, variant="open_crushed"), (3.24, 0.0, 7.12), yaw_deg=-26.0)
    out += PC.place_all(prop_cardboard_box.build_cardboard_box("aging-carton-2", p, 0.44, 0.44, 0.020, 0.068, variant="flat"), (2.60, 0.0, 7.06), yaw_deg=-4.0)

    # 10e. Automotive Fluid Containers (`prop_fluid_jugs` — clear of bin body & kickplate!)
    out += PC.place_all(prop_fluid_jugs.build_washer_jug("aging-washer-jug", p), (21.84, P.ISLAND_H, P.ISLAND_ZS[1] + 0.34), yaw_deg=24.0)
    out += PC.place_all(prop_fluid_jugs.build_oil_bottle("aging-oil-quart", p), (6.92, 0.0, 1.56), yaw_deg=-36.0)
    # Second service pair neatly tucked near the dumpster/back-of-house delivery area so they read up close too!
    out += PC.place_all(prop_fluid_jugs.build_washer_jug("aging-washer-back", p), (2.78, 0.0, 9.12), yaw_deg=82.0)
    out += PC.place_all(prop_fluid_jugs.build_oil_bottle("aging-oil-back", p), (2.82, 0.0, 9.36), yaw_deg=64.0)

    return [o for o in out if o is not None]
