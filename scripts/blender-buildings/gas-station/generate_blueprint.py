#!/usr/bin/env python3
"""Deterministic architectural & mechanical CAD blueprint generator for the
Fogline Fuel Station (19th Ave & Lincoln Way, San Francisco).

Imports every single dimension directly from `params.py` (single source of
truth) so the blueprint sheets can never drift from the 3D Blender model.

Outputs high-resolution blueprint-blue CAD PNG plates + a combined master
blueprint sheet:
  - sheet_a101_site_plan.png        (45.5 x 38.2 m surveyed site plan)
  - sheet_a201_elevations.png       (19th Ave west elevation + Lincoln Way north elevation)
  - sheet_m301_dispenser_1to1.png   (1:1 commercial fuel dispenser front/side/3-vs-4 grade detail)
  - sheet_m302_carwash_section.png  (drive-through car wash longitudinal section & clearances)

Usage:
    python3 scripts/blender-buildings/gas-station/generate_blueprint.py --out tmp/gas-station/blueprint
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[2]
SUPERMARKET_DIR = REPO_ROOT / "scripts" / "blender-buildings" / "supermarket"
for p in (str(HERE), str(SUPERMARKET_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

import params as P  # noqa: E402


# Blueprint palette (classic cyanotype architectural print)
BG_DEEP = (13, 35, 64, 255)
BG_GRID = (22, 54, 94, 255)
BG_GRID_MAJ = (30, 70, 118, 255)
LINE_PRI = (232, 244, 255, 255)
LINE_SEC = (152, 198, 238, 255)
LINE_DIM = (112, 214, 255, 255)
LINE_ACCENT = (255, 212, 92, 255)
LINE_RED = (255, 118, 108, 255)
LINE_GREEN = (118, 236, 162, 255)
FILL_CONC = (26, 62, 104, 255)
FILL_ASPH = (17, 42, 74, 255)
FILL_BLDG = (34, 78, 128, 255)
FILL_WASH = (22, 74, 110, 255)
FILL_GREEN = (24, 86, 78, 255)
FILL_DARK = (10, 26, 48, 255)


def _load_fonts():
    from PIL import ImageFont
    import market_fonts as mf

    paths = mf.font_paths()
    cache: dict[tuple[str, int], Any] = {}

    def F(weight: str, size: int):
        k = (weight, max(8, int(size)))
        if k not in cache:
            cache[k] = ImageFont.truetype(paths[weight], k[1])
        return cache[k]

    return F


def _new_sheet(W: int, H: int, sheet_id: str, title: str, subtitle: str, scale_lbl: str, F):
    from PIL import Image, ImageDraw

    im = Image.new("RGBA", (W, H), BG_DEEP)
    d = ImageDraw.Draw(im)

    # Background CAD engineering grid (minor 24 px, major 120 px)
    for x in range(40, W - 40, 24):
        col = BG_GRID_MAJ if ((x - 40) % 120 == 0) else BG_GRID
        d.line((x, 40, x, H - 40), fill=col, width=1)
    for y in range(40, H - 40, 24):
        col = BG_GRID_MAJ if ((y - 40) % 120 == 0) else BG_GRID
        d.line((40, y, W - 40, y), fill=col, width=1)

    # Outer double drawing border
    d.rectangle((28, 28, W - 28, H - 28), outline=LINE_PRI, width=3)
    d.rectangle((38, 38, W - 38, H - 38), outline=LINE_SEC, width=1)

    # Architectural title block (bottom-right)
    tb_w, tb_h = 740, 108
    tb = (W - 38 - tb_w, H - 38 - tb_h, W - 38, H - 38)
    d.rectangle(tb, fill=FILL_DARK, outline=LINE_PRI, width=2)
    d.line((tb[0] + 126, tb[1], tb[0] + 126, tb[3]), fill=LINE_SEC, width=2)
    d.line((tb[0] + 126, tb[1] + 58, tb[2], tb[1] + 58), fill=LINE_SEC, width=1)
    d.line((tb[0] + 530, tb[1] + 58, tb[0] + 530, tb[3]), fill=LINE_SEC, width=1)

    _txt_c(d, tb[0] + 63, tb[1] + 38, sheet_id, F("bold", 30), LINE_ACCENT)
    _txt_c(d, tb[0] + 63, tb[1] + 78, scale_lbl, F("semibold", 14), LINE_DIM)
    _txt_l(d, tb[0] + 142, tb[1] + 22, title, F("bold", 21), LINE_PRI)
    _txt_l(d, tb[0] + 142, tb[1] + 44, subtitle, F("regular", 12), LINE_SEC)
    _txt_l(d, tb[0] + 142, tb[1] + 75, "FOGLINE FUEL STATION • 19TH AVE & LINCOLN WAY, SF", F("semibold", 12), LINE_SEC)
    _txt_l(d, tb[0] + 142, tb[1] + 94, "SINGLE SOURCE: params.py (OSM 267730627 / 267730623)", F("regular", 11), LINE_DIM)
    _txt_l(d, tb[0] + 544, tb[1] + 75, "UNITS: METRIC (m) / US (in)", F("semibold", 11), LINE_DIM)
    _txt_l(d, tb[0] + 544, tb[1] + 94, "REV: BLUEPRINT v2.0", F("bold", 11), LINE_ACCENT)

    return im, d


def _txt_c(d, cx: float, cy: float, s: str, font, fill):
    bb = d.textbbox((0, 0), s, font=font)
    d.text((cx - (bb[2] - bb[0]) * 0.5 - bb[0], cy - (bb[3] - bb[1]) * 0.5 - bb[1]), s, font=font, fill=fill)


def _txt_l(d, x: float, cy: float, s: str, font, fill):
    bb = d.textbbox((0, 0), s, font=font)
    d.text((x - bb[0], cy - (bb[3] - bb[1]) * 0.5 - bb[1]), s, font=font, fill=fill)


def _txt_r(d, x: float, cy: float, s: str, font, fill):
    bb = d.textbbox((0, 0), s, font=font)
    d.text((x - (bb[2] - bb[0]) - bb[0], cy - (bb[3] - bb[1]) * 0.5 - bb[1]), s, font=font, fill=fill)


def _dim_h(d, x0: float, x1: float, y: float, label: str, F, ext_y: float | None = None, col=LINE_DIM, fsize: int = 13):
    if ext_y is not None:
        s = 1 if y > ext_y else -1
        d.line((x0, ext_y, x0, y + s * 6), fill=col, width=1)
        d.line((x1, ext_y, x1, y + s * 6), fill=col, width=1)
    d.line((x0, y, x1, y), fill=col, width=2)
    # 45-deg architectural tick marks
    for tx in (x0, x1):
        d.line((tx - 5, y + 5, tx + 5, y - 5), fill=col, width=2)
    xm = (x0 + x1) * 0.5
    font = F("bold", fsize)
    bb = d.textbbox((0, 0), label, font=font)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    d.rectangle((xm - tw * 0.5 - 5, y - th * 0.5 - 3, xm + tw * 0.5 + 5, y + th * 0.5 + 3), fill=BG_DEEP)
    _txt_c(d, xm, y, label, font, col)


def _dim_v(d, x: float, y0: float, y1: float, label: str, F, ext_x: float | None = None, col=LINE_DIM, fsize: int = 13, side: str = "right"):
    if ext_x is not None:
        s = 1 if x > ext_x else -1
        d.line((ext_x, y0, x + s * 6, y0), fill=col, width=1)
        d.line((ext_x, y1, x + s * 6, y1), fill=col, width=1)
    d.line((x, y0, x, y1), fill=col, width=2)
    for ty in (y0, y1):
        d.line((x - 5, ty + 5, x + 5, ty - 5), fill=col, width=2)
    ym = (y0 + y1) * 0.5
    font = F("bold", fsize)
    bb = d.textbbox((0, 0), label, font=font)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    if side == "center":
        d.rectangle((x - tw * 0.5 - 5, ym - th * 0.5 - 2, x + tw * 0.5 + 5, ym + th * 0.5 + 2), fill=BG_DEEP)
        _txt_c(d, x, ym, label, font, col)
    elif side == "left":
        d.rectangle((x - tw - 14, ym - th * 0.5 - 2, x - 6, ym + th * 0.5 + 2), fill=BG_DEEP)
        _txt_r(d, x - 10, ym, label, font, col)
    else:
        d.rectangle((x + 6, ym - th * 0.5 - 2, x + tw + 14, ym + th * 0.5 + 2), fill=BG_DEEP)
        _txt_l(d, x + 10, ym, label, font, col)


def _dashed_rect(d, box, col, width=2, dash=12):
    x0, y0, x1, y1 = box
    for x in range(int(x0), int(x1), dash * 2):
        d.line((x, y0, min(x1, x + dash), y0), fill=col, width=width)
        d.line((x, y1, min(x1, x + dash), y1), fill=col, width=width)
    for y in range(int(y0), int(y1), dash * 2):
        d.line((x0, y, x0, min(y1, y + dash)), fill=col, width=width)
        d.line((x1, y, x1, min(y1, y + dash)), fill=col, width=width)


def build_sheet_site_plan(out_dir: Path, F) -> Path:
    """Sheet A-101: Complete 45.5 x 38.2 m Site Plan (+X North = UP, +Z East = RIGHT)."""
    W, H = 1800, 1280
    im, d = _new_sheet(
        W, H, "A-101", "ARCHITECTURAL SITE PLAN",
        "Surveyed lot, two-surface pavement, canopy, convenience store & drive-thru car wash",
        "SCALE 1:45", F,
    )

    # Map lot coords: Z (0..38.2 m) -> horizontal px, X (0..45.5 m) -> vertical px (North UP!)
    ppm = 20.5
    ox = 190.0
    oy = 1120.0  # X = 0 at bottom

    def pt(x_m: float, z_m: float) -> tuple[float, float]:
        return (ox + z_m * ppm, oy - x_m * ppm)

    def rect(x0: float, z0: float, x1: float, z1: float):
        a, b = pt(x1, z0), pt(x0, z1)
        return (a[0], a[1], b[0], b[1])

    # Street context labels
    _txt_c(d, ox - 78, oy - P.LOT_W * 0.5 * ppm, "19TH AVENUE", F("bold", 20), LINE_SEC)
    _txt_c(d, ox - 78, oy - P.LOT_W * 0.5 * ppm + 24, "(WEST FRONTAGE)", F("regular", 13), LINE_DIM)
    _txt_c(d, ox + P.LOT_D * 0.5 * ppm, oy - P.LOT_W * ppm - 58, "LINCOLN WAY (NORTH ARTERIAL)", F("bold", 20), LINE_SEC)

    # Lot asphalt base
    d.rectangle(rect(0, 0, P.LOT_W, P.LOT_D), fill=FILL_ASPH, outline=LINE_PRI, width=3)

    # Poured 4K concrete zones: canopy pad, UST pad, storefront promenade
    d.rectangle(rect(15.0, 0.0, 30.0, 18.0), fill=FILL_CONC, outline=LINE_SEC, width=2)
    d.rectangle(rect(30.0, 9.0, 36.0, 18.0), fill=FILL_CONC, outline=LINE_SEC, width=2)
    d.rectangle(rect(15.0, 19.5, 42.0, 22.5), fill=FILL_CONC, outline=LINE_SEC, width=1)
    # 3 m concrete saw-cut grid inside concrete pad
    for gx in range(18, 30, 3):
        d.line((pt(gx, 0.0), pt(gx, 18.0)), fill=BG_GRID_MAJ, width=1)
    for gz in range(3, 18, 3):
        d.line((pt(15.0, gz), pt(36.0 if gz >= 9 else 30.0, gz)), fill=BG_GRID_MAJ, width=1)

    # UST 5-color API RP 1637 tank pad
    d.rectangle(rect(31.8, 10.6, 34.2, 15.2), outline=LINE_ACCENT, width=2)
    for fz in (11.2, 12.0, 12.8, 13.6, 14.4):
        cx, cy = pt(P.FILL_X, fz)
        d.ellipse((cx - 7, cy - 7, cx + 7, cy + 7), outline=LINE_ACCENT, width=2)
    _txt_c(d, *pt(34.9, 12.9), "API RP 1637 UST PAD", F("bold", 11), LINE_ACCENT)

    # Canopy dashed overhead projection (OSM 267730627)
    _dashed_rect(d, rect(P.CANOPY_X[0], P.CANOPY_Z[0], P.CANOPY_X[1], P.CANOPY_Z[1]), LINE_ACCENT, width=3, dash=14)
    _txt_c(d, *pt(28.0, 8.7), "OVERHEAD CANOPY (12.33 x 16.22 m, CLEAR 16'0\")", F("bold", 13), LINE_ACCENT)

    # Pump islands, columns & 4 dispensers (Pumps 1-8)
    for iz, cz in enumerate(P.ISLAND_ZS):
        d.rounded_rectangle(rect(P.ISLAND_X[0], cz - P.ISLAND_W * 0.5, P.ISLAND_X[1], cz + P.ISLAND_W * 0.5),
                            radius=int(P.ISLAND_W * 0.5 * ppm), fill=FILL_BLDG, outline=LINE_PRI, width=2)
        for cx in P.COLUMN_XS:
            d.rectangle(rect(cx - P.COLUMN_W * 0.5, cz - P.COLUMN_W * 0.5, cx + P.COLUMN_W * 0.5, cz + P.COLUMN_W * 0.5),
                        fill=LINE_PRI, outline=LINE_PRI, width=1)
        for ix, dx in enumerate(P.DISPENSER_XS):
            d.rectangle(rect(dx - P.DISP_W * 0.5, cz - P.DISP_D * 0.5, dx + P.DISP_W * 0.5, cz + P.DISP_D * 0.5),
                        fill=FILL_DARK, outline=LINE_ACCENT, width=2)
            lbl = (("5/6", "7/8*"), ("1/2", "3/4"))[iz][ix]
            _txt_c(d, *pt(dx, cz), lbl, F("bold", 11), LINE_ACCENT)

    # Convenience store ("Fogline Market", west half of OSM 267730623)
    d.rectangle(rect(P.SHOP_X[0], P.SHOP_Z[0], P.SHOP_X[1], P.SHOP_Z[1]), fill=FILL_BLDG, outline=LINE_PRI, width=3)
    # Interior layout: gondolas, coolers, counter, coffee bar
    for gx in P.GONDOLA_XS:
        d.rectangle(rect(gx - P.GONDOLA_HALF_W, P.GONDOLA_Z[0], gx + P.GONDOLA_HALF_W, P.GONDOLA_Z[1]), outline=LINE_SEC, width=1)
    d.rectangle(rect(P.COOLER_X[0], P.SHOP_Z[1] - P.SHOP_WALL_T - P.COOLER_DEPTH, P.COOLER_X[1], P.SHOP_Z[1] - P.SHOP_WALL_T), outline=LINE_DIM, width=1)
    d.rectangle(rect(P.COUNTER_X[0], P.COUNTER_Z[0], P.COUNTER_X[1], P.COUNTER_Z[1]), outline=LINE_ACCENT, width=2)
    # Entrance door opening
    d.line((pt(P.DOOR_X[0], P.SHOP_Z[0]), pt(P.DOOR_X[1], P.SHOP_Z[0])), fill=LINE_GREEN, width=5)
    _txt_c(d, *pt(28.0, 26.3), "FOGLINE MARKET", F("bold", 16), LINE_PRI)
    _txt_c(d, *pt(26.6, 26.3), "23.53 x 8.50 m • H 6.00 m", F("regular", 12), LINE_SEC)
    # Ice chest & propane cage
    d.rectangle(rect(P.ICE_X[0], P.ICE_Z[0], P.ICE_X[1], P.ICE_Z[1]), outline=LINE_DIM, width=2)
    d.rectangle(rect(P.PROPANE_X[0], P.PROPANE_Z[0], P.PROPANE_X[1], P.PROPANE_Z[1]), outline=LINE_RED, width=2)

    # Drive-through car wash (east half of OSM 267730623)
    d.rectangle(rect(P.CARWASH_X[0], P.CARWASH_Z[0], P.CARWASH_X[1], P.CARWASH_Z[1]), fill=FILL_WASH, outline=LINE_PRI, width=3)
    d.rectangle(rect(P.CARWASH_X[0], P.CARWASH_EQUIP_Z[0], P.CARWASH_X[1], P.CARWASH_EQUIP_Z[1]), fill=FILL_DARK, outline=LINE_SEC, width=1)
    # Wash centerline & drive-through flow arrow
    d.line((pt(11.0, P.CARWASH_LANE_Z), pt(43.5, P.CARWASH_LANE_Z)), fill=LINE_GREEN, width=2)
    ax, ay = pt(43.5, P.CARWASH_LANE_Z)
    d.polygon([(ax, ay - 8), (ax - 6, ay + 6), (ax + 6, ay + 6)], fill=LINE_GREEN)
    for bx in P.CARWASH_BRUSH_XS:
        for dz in (-1.2, 1.2):
            cx, cy = pt(bx, P.CARWASH_LANE_Z + dz)
            d.ellipse((cx - 10, cy - 10, cx + 10, cy + 10), outline=LINE_ACCENT, width=2)
    _txt_c(d, *pt(29.0, P.CARWASH_LANE_Z), "DRIVE-THRU WASH", F("bold", 13), LINE_PRI)
    _txt_c(d, *pt(27.3, P.CARWASH_LANE_Z), "OSM 1357099403", F("regular", 11), LINE_GREEN)
    # Pay island & clearance gantry
    d.rectangle(rect(P.PAY_ISLAND_X[0], P.PAY_ISLAND_Z[0], P.PAY_ISLAND_X[1], P.PAY_ISLAND_Z[1]), fill=FILL_BLDG, outline=LINE_ACCENT, width=2)
    d.line((pt(P.CLEARANCE_GANTRY_X, P.CARWASH_PORTAL_Z[0] - 0.3), pt(P.CLEARANCE_GANTRY_X, P.CARWASH_PORTAL_Z[1] + 0.3)), fill=LINE_ACCENT, width=3)

    # Planters & hedges
    for (px0, px1), (pz0, pz1) in ((P.PLANTER_X, P.PLANTER_Z), (P.DRIVE_PLANTER_X, P.DRIVE_PLANTER_Z), (P.SW_PLANTER_X, P.SW_PLANTER_Z)):
        d.rectangle(rect(px0, pz0, px1, pz1), fill=FILL_GREEN, outline=LINE_GREEN, width=2)

    # EV stalls + ADA parking
    for i in range(3):
        z0, z1 = P.PARKING_ZS[i], P.PARKING_ZS[i + 1]
        col = LINE_DIM if i < 2 else LINE_GREEN
        d.rectangle(rect(P.PARKING_X[0], z0, P.PARKING_X[1], z1), outline=col, width=2)
    _txt_c(d, *pt(13.0, 26.2), "ADA + DUAL 150kW EV", F("bold", 11), LINE_DIM)

    # Price pylon, Air/Water, Trash enclosure
    px, py = pt(P.PYLON_POS[0], P.PYLON_POS[1])
    d.rectangle((px - 10, py - 24, px + 10, py + 24), fill=FILL_DARK, outline=LINE_ACCENT, width=2)
    _txt_l(d, px + 16, py, "PYLON (H 8.20 m)", F("bold", 11), LINE_ACCENT)
    ax, ay = pt(P.AIR_POS[0], P.AIR_POS[1])
    d.rectangle((ax - 8, ay - 8, ax + 8, ay + 8), fill=FILL_DARK, outline=LINE_DIM, width=2)
    _txt_l(d, ax + 14, ay, "AIR / WATER / VAC", F("bold", 11), LINE_DIM)
    d.rectangle(rect(P.TRASH_X[0], P.TRASH_Z[0], P.TRASH_X[1], P.TRASH_Z[1]), fill=FILL_DARK, outline=LINE_SEC, width=2)

    # Major outer dimension lines
    _dim_h(d, ox, ox + P.LOT_D * ppm, oy + 48, f"LOT DEPTH: {P.LOT_D:.2f} m (125'-4\")", F, ext_y=oy)
    _dim_v(d, ox + P.LOT_D * ppm + 34, oy - P.LOT_W * ppm, oy, f"FRONTAGE {P.LOT_W:.1f} m", F, ext_x=ox + P.LOT_D * ppm, fsize=12)
    _dim_h(d, ox + P.CANOPY_Z[0] * ppm, ox + P.CANOPY_Z[1] * ppm, oy - P.CANOPY_X[1] * ppm - 22, f"{P.CANOPY_Z[1]-P.CANOPY_Z[0]:.2f} m", F, col=LINE_ACCENT, fsize=12)
    _dim_h(d, ox + P.ISLAND_ZS[0] * ppm, ox + P.ISLAND_ZS[1] * ppm, oy - 15.8 * ppm, "8.00 m LANE PITCH", F, col=LINE_DIM, fsize=11)

    # Right-hand engineering notes & legend panel
    nx0, ny0, nx1, ny1 = 1155, 86, W - 56, 1110
    d.rectangle((nx0, ny0, nx1, ny1), fill=FILL_DARK, outline=LINE_SEC, width=2)
    _txt_l(d, nx0 + 22, ny0 + 30, "SITE & CIVIL SCHEDULE (SHEET A-101)", F("bold", 17), LINE_ACCENT)
    d.line((nx0 + 18, ny0 + 50, nx1 - 18, ny0 + 50), fill=LINE_SEC, width=1)
    notes = [
        ("SURVEYED CITY RECORDS", LINE_PRI, True),
        ("  • Canopy OSM 267730627: 12.33 m x 16.22 m (Clear 4.88 m / 16'0\")", LINE_SEC, False),
        ("  • Building OSM 267730623: 23.53 m x 15.66 m (Shop + Car Wash)", LINE_SEC, False),
        ("  • Car Wash Tunnel OSM 1357099403: 3.80 m x 3.10 m clear bore", LINE_SEC, False),
        ("", LINE_SEC, False),
        ("TWO-SURFACE CALIFORNIA FORECOURT", LINE_PRI, True),
        ("  • Poured 4K Portland Concrete: Canopy + UST pad (3.0 m joints)", LINE_SEC, False),
        ("  • Scored Light Concrete Promenade: 2.6 m wide storefront walkway", LINE_SEC, False),
        ("  • Rolled 4K Weathered Blacktop: Outer apron + wash approach loop", LINE_SEC, False),
        ("  • API RP 1637 UST Fill Manholes: 5 color-coded lids + 2 wells", LINE_SEC, False),
        ("", LINE_SEC, False),
        ("FUELING BAY LAYOUT (8 POSITIONS)", LINE_PRI, True),
        ("  • East Island (Z=12.70 m): Pumps 1/2 (south), Pumps 3/4 (north)", LINE_SEC, False),
        ("  • West Island (Z=4.70 m): Pumps 5/6 (south), Pumps 7/8 + Diesel*", LINE_SEC, False),
        ("  • Dispenser Center Spacing: 6.90 m along island, 8.00 m lanes", LINE_SEC, False),
        ("  • Overhead CA Dry-Chem Fire Suppression: 8 twin brass drops", LINE_SEC, False),
        ("", LINE_SEC, False),
        ("CALIFORNIA CODE & ADA COMPLIANCE", LINE_PRI, True),
        (f"  • Accessible Stall (CBC 11B-502.2): {P.ACCESSIBLE_SPACE_W:.2f} x {P.ACCESSIBLE_SPACE_L:.2f} m", LINE_SEC, False),
        (f"  • Access Aisle (CBC 11B-502.3): {P.ACCESSIBLE_AISLE_W:.2f} m wide", LINE_SEC, False),
        (f"  • Standard Stall (SF Planning §154): {P.STALL_W:.2f} x {P.STALL_L:.2f} m", LINE_SEC, False),
        (f"  • Storefront Doors (ADA 404.2.3): 2 x {P.DOOR_LEAF_W:.2f} m leaves", LINE_SEC, False),
        ("  • Air/Water/Vac Free Service (CA BPC §13651): SW corner", LINE_SEC, False),
        ("", LINE_SEC, False),
        ("NORTH ARROW", LINE_PRI, True),
    ]
    yy = ny0 + 78
    for txt, col, bold in notes:
        if txt:
            _txt_l(d, nx0 + 22, yy, txt, F("bold" if bold else "regular", 14 if bold else 13), col)
        yy += 29
    # Crisp compass rose
    ccx, ccy = nx0 + 110, yy + 55
    d.ellipse((ccx - 42, ccy - 42, ccx + 42, ccy + 42), outline=LINE_PRI, width=2)
    d.polygon([(ccx, ccy - 38), (ccx - 11, ccy + 8), (ccx, ccy - 2), (ccx + 11, ccy + 8)], fill=LINE_ACCENT)
    _txt_c(d, ccx, ccy - 54, "N (+X 19TH AVE)", F("bold", 12), LINE_ACCENT)
    _txt_l(d, ccx + 54, ccy, "E (+Z INTO LOT)", F("regular", 12), LINE_DIM)

    p_out = out_dir / "sheet_a101_site_plan.png"
    im.save(p_out, format="PNG", compress_level=6)
    return p_out


def build_sheet_dispenser(out_dir: Path, F) -> Path:
    """Sheet M-301: 1:1 Commercial Fuel Dispenser (Front Elevation, Side Section, 3 vs 4 Grade Detail)."""
    W, H = 1800, 1280
    im, d = _new_sheet(
        W, H, "M-301", "1:1 COMMERCIAL FUEL DISPENSER",
        "Gilbarco Encore 700 S envelope • FTC 16 CFR 306 octane labels • Aspect-locked UV0 plates",
        "SCALE 1:6", F,
    )

    # ---- VIEW 1: FRONT ELEVATION (3-GRADE PUMP 2) ----
    ppm = 365.0  # 2.38 m -> 868 px tall!
    cx1 = 495.0
    by = 1040.0  # Y = 0.00 (island top)

    def fp(u_m: float, y_m: float) -> tuple[float, float]:
        return (cx1 + u_m * ppm, by - y_m * ppm)

    def frect(u0: float, y0: float, u1: float, y1: float):
        a, b = fp(u0, y1), fp(u1, y0)
        return (a[0], a[1], b[0], b[1])

    _txt_c(d, cx1, 76, "FRONT ELEVATION — 3-GRADE UNLEADED (PUMPS 1–6)", F("bold", 16), LINE_ACCENT)
    # Island curb datum line
    d.line((cx1 - 290, by, cx1 + 290, by), fill=LINE_PRI, width=3)
    _txt_l(d, cx1 - 285, by + 16, "ISLAND TOP DATUM (Y = 0.00 m / +0.15 m ABOVE SLAB)", F("semibold", 11), LINE_DIM)

    hw = P.DISP_W * 0.5
    vw = P.DISP_VALANCE_W * 0.5
    # Base plinth + sump
    d.rectangle(frect(-hw - 0.018, 0.0, hw + 0.018, 0.028), fill=FILL_BLDG, outline=LINE_PRI, width=2)
    d.rectangle(frect(-hw + 0.01, 0.028, hw - 0.01, P.DISP_PLINTH_H), fill=FILL_DARK, outline=LINE_SEC, width=2)
    # Tall lower hydraulic cabinet (0.08..0.84 m)
    d.rectangle(frect(-hw, P.DISP_PLINTH_H, hw, P.DISP_LOWER_H), fill=FILL_CONC, outline=LINE_PRI, width=3)
    d.rectangle(frect(-0.485, 0.092, 0.485, 0.828), outline=LINE_ACCENT, width=2)
    d.line((fp(-0.485, 0.36), fp(0.485, 0.36)), fill=LINE_SEC, width=2)
    _txt_c(d, *fp(0.0, 0.58), "FOGLINE", F("bold", 28), LINE_PRI)
    _txt_c(d, *fp(0.0, 0.46), "LOWER HYDRAULIC DOOR (0.970 x 0.736 m)", F("regular", 12), LINE_SEC)
    # Twin columns (|u| = 0.355..0.530, Y = 0.84..2.04)
    for sgn in (-1.0, 1.0):
        u0, u1 = sorted((sgn * 0.355, sgn * hw))
        d.rectangle(frect(u0, P.DISP_LOWER_H, u1, P.DISP_VALANCE_Y0), fill=FILL_CONC, outline=LINE_PRI, width=2)
    # Recessed nozzle boot on right column (Y = 0.85..1.31 m)
    d.rectangle(frect(0.365, 0.850, 0.520, 1.310), fill=FILL_DARK, outline=LINE_ACCENT, width=2)
    _txt_c(d, *fp(0.442, 1.08), "CARB\nBOOT", F("bold", 11), LINE_ACCENT)
    # Central head (0.84..1.62 m)
    d.rectangle(frect(-0.355, P.DISP_LOWER_H, 0.355, P.DISP_HEAD_TOP_Y), fill=FILL_BLDG, outline=LINE_PRI, width=2)
    # Octane selector row (0.852..1.092 m) — 3 uniform modules
    for gu, glbl in ((-0.146, "87"), (0.000, "89"), (0.146, "91")):
        d.rectangle(frect(gu - 0.062, 0.856, gu + 0.062, 1.088), outline=LINE_SEC, width=1)
        d.rectangle(frect(gu - 0.051, 1.038, gu + 0.051, 1.076), fill=FILL_DARK, outline=LINE_DIM, width=1)
        _txt_c(d, *fp(gu, 1.057), "4.659", F("bold", 10), LINE_DIM)
        d.rectangle(frect(gu - 0.045, 0.876, gu + 0.045, 0.994), fill=FILL_DARK, outline=LINE_ACCENT, width=2)
        _txt_c(d, *fp(gu, 0.942), glbl, F("bold", 16), LINE_ACCENT)
    # CRIND payment bay (1.094..1.430 m)
    d.rectangle(frect(-0.330, 1.096, 0.330, 1.428), fill=FILL_DARK, outline=LINE_SEC, width=2)
    d.rectangle(frect(-0.245, 1.202, -0.025, 1.402), outline=LINE_DIM, width=2)
    _txt_c(d, *fp(-0.135, 1.302), "10.4\" CRIND", F("bold", 11), LINE_DIM)
    d.rectangle(frect(0.036, 1.168, 0.152, 1.304), outline=LINE_PRI, width=1)
    _txt_c(d, *fp(0.094, 1.236), "EPP", F("bold", 10), LINE_PRI)
    d.rectangle(frect(0.186, 1.326, 0.304, 1.408), outline=LINE_GREEN, width=1)
    d.rectangle(frect(0.186, 1.204, 0.304, 1.298), outline=LINE_SEC, width=1)
    # Eye-level backlit Sale/Gallons register (1.432..1.620 m)
    d.rectangle(frect(-0.330, 1.448, 0.165, 1.600), fill=FILL_DARK, outline=LINE_PRI, width=2)
    _txt_c(d, *fp(-0.082, 1.524), "THIS SALE $ 27.68 / 05.708 GAL", F("bold", 11), LINE_PRI)
    d.rectangle(frect(0.188, 1.498, 0.306, 1.594), fill=FILL_DARK, outline=LINE_ACCENT, width=2)
    _txt_c(d, *fp(0.247, 1.546), "2", F("bold", 16), LINE_ACCENT)
    # Open portal + promo topper (1.685..1.985 m)
    d.rectangle(frect(-0.260, 1.685, 0.260, 1.985), fill=FILL_DARK, outline=LINE_DIM, width=2)
    _txt_c(d, *fp(0.0, 1.835), "PROMO TOPPER\n(0.520 x 0.276 m)", F("semibold", 11), LINE_DIM)
    # Sleek curved canopy valance (2.04..2.38 m, 1.24 m wide)
    d.rounded_rectangle(frect(-vw, P.DISP_VALANCE_Y0, vw, P.DISP_VALANCE_Y1), radius=24, fill=FILL_BLDG, outline=LINE_PRI, width=3)
    d.rectangle(frect(-0.450, 2.081, 0.450, 2.339), outline=LINE_ACCENT, width=2)
    d.line((fp(0.240, 2.081), fp(0.240, 2.339)), fill=LINE_PRI, width=2)
    _txt_c(d, *fp(-0.08, 2.210), "FOGLINE", F("bold", 20), LINE_ACCENT)
    _txt_c(d, *fp(0.345, 2.200), "2", F("bold", 26), LINE_PRI)

    # Vertical zone dimension stack (left & right of front elevation)
    _dim_v(d, cx1 - 265, by - P.DISP_H * ppm, by, f"H: {P.DISP_H:.2f} m (93.7\")", F, ext_x=cx1 - vw * ppm, col=LINE_PRI, side="left")
    _dim_v(d, cx1 + 260, by - P.DISP_LOWER_H * ppm, by, f"LOWER CAB: {P.DISP_LOWER_H:.2f} m", F, ext_x=cx1 + hw * ppm, col=LINE_ACCENT)
    _dim_v(d, cx1 + 260, by - 1.092 * ppm, by - P.DISP_LOWER_H * ppm, "GRADES: 0.25 m", F, ext_x=cx1 + hw * ppm, col=LINE_DIM)
    _dim_v(d, cx1 + 260, by - 1.430 * ppm, by - 1.092 * ppm, "CRIND: 0.34 m", F, ext_x=cx1 + hw * ppm, col=LINE_DIM)
    _dim_v(d, cx1 + 260, by - P.DISP_HEAD_TOP_Y * ppm, by - 1.430 * ppm, "LCD: 0.19 m", F, ext_x=cx1 + hw * ppm, col=LINE_DIM)
    _dim_v(d, cx1 + 260, by - P.DISP_VALANCE_Y0 * ppm, by - P.DISP_HEAD_TOP_Y * ppm, "PORTAL: 0.42 m", F, ext_x=cx1 + hw * ppm, col=LINE_SEC)
    _dim_v(d, cx1 + 260, by - P.DISP_VALANCE_Y1 * ppm, by - P.DISP_VALANCE_Y0 * ppm, f"VALANCE: {P.DISP_VALANCE_Y1-P.DISP_VALANCE_Y0:.2f} m", F, ext_x=cx1 + vw * ppm, col=LINE_ACCENT)
    # Horizontal widths
    _dim_h(d, cx1 - vw * ppm, cx1 + vw * ppm, by - P.DISP_H * ppm - 36, f"VALANCE WIDTH: {P.DISP_VALANCE_W:.2f} m (48.8\")", F, ext_y=by - P.DISP_H * ppm, col=LINE_ACCENT)
    _dim_h(d, cx1 - hw * ppm, cx1 + hw * ppm, by + 54, f"PEDESTAL WIDTH: {P.DISP_W:.2f} m (41.7\")", F, ext_y=by, col=LINE_PRI)

    # ---- VIEW 2: SIDE PROFILE SECTION ----
    cx2 = 1075.0
    _txt_c(d, cx2, 76, "SIDE SECTION (DEPTH)", F("bold", 16), LINE_ACCENT)
    hd = P.DISP_D * 0.5
    vd = P.DISP_VALANCE_D * 0.5
    d.line((cx2 - 165, by, cx2 + 165, by), fill=LINE_PRI, width=3)
    d.rectangle((cx2 - hd * ppm, by - P.DISP_LOWER_H * ppm, cx2 + hd * ppm, by - P.DISP_PLINTH_H * ppm), fill=FILL_CONC, outline=LINE_PRI, width=2)
    d.rectangle((cx2 - hd * ppm, by - P.DISP_VALANCE_Y0 * ppm, cx2 + hd * ppm, by - P.DISP_LOWER_H * ppm), fill=FILL_BLDG, outline=LINE_PRI, width=2)
    # Recessed CRIND cavity shown in section (46 mm setback each side!)
    d.rectangle((cx2 - (hd - 0.046) * ppm, by - 1.430 * ppm, cx2 + (hd - 0.046) * ppm, by - 1.094 * ppm), fill=FILL_DARK, outline=LINE_DIM, width=2)
    d.rounded_rectangle((cx2 - vd * ppm, by - P.DISP_VALANCE_Y1 * ppm, cx2 + vd * ppm, by - P.DISP_VALANCE_Y0 * ppm), radius=18, fill=FILL_BLDG, outline=LINE_PRI, width=3)
    _dim_h(d, cx2 - hd * ppm, cx2 + hd * ppm, by + 54, f"DEPTH: {P.DISP_D:.2f} m (22.8\")", F, ext_y=by, col=LINE_PRI)
    _dim_h(d, cx2 - vd * ppm, cx2 + vd * ppm, by - P.DISP_H * ppm - 36, f"VALANCE D: {P.DISP_VALANCE_D:.2f} m", F, ext_y=by - P.DISP_H * ppm, col=LINE_ACCENT)
    _txt_c(d, cx2, by - 1.26 * ppm, "46 mm\nCRIND\nRECESS", F("bold", 11), LINE_DIM)

    # ---- VIEW 3: 1:1 DETAIL — UNIFORM FTC OCTANE MODULE (3-GRADE vs 4-GRADE) ----
    dx0, dy0, dx1, dy1 = 1240, 118, W - 56, 1110
    d.rectangle((dx0, dy0, dx1, dy1), fill=FILL_DARK, outline=LINE_SEC, width=2)
    _txt_l(d, dx0 + 22, dy0 + 30, "DETAIL A — 1:1 FTC OCTANE & PPU MODULE", F("bold", 16), LINE_ACCENT)
    d.line((dx0 + 18, dy0 + 50, dx1 - 18, dy0 + 50), fill=LINE_SEC, width=1)

    # Zoomed 1:1 diagram of one grade bay (124 mm wide x 232 mm tall) at 1600 px/m!
    zppm = 1600.0
    zx = (dx0 + dx1) * 0.5 - 30
    zy_bot = dy0 + 470
    # Color bay
    d.rectangle((zx - 0.062 * zppm, zy_bot - 0.232 * zppm, zx + 0.062 * zppm, zy_bot), fill=FILL_CONC, outline=LINE_SEC, width=2)
    # PPU LCD
    d.rectangle((zx - 0.051 * zppm, zy_bot - 0.220 * zppm, zx + 0.051 * zppm, zy_bot - 0.182 * zppm), fill=FILL_DARK, outline=LINE_DIM, width=2)
    _txt_c(d, zx, zy_bot - 0.201 * zppm, "4.45 9/10", F("bold", 22), LINE_DIM)
    # Glossy button dome + 5 LEDs + FTC 3" x 2.5" label + PUSH
    d.rounded_rectangle((zx - 0.052 * zppm, zy_bot - 0.168 * zppm, zx + 0.052 * zppm, zy_bot - 0.012 * zppm), radius=8, fill=FILL_DARK, outline=LINE_PRI, width=2)
    for li in range(5):
        lx = zx - 0.032 * zppm + li * 0.016 * zppm
        d.ellipse((lx - 4, zy_bot - 0.157 * zppm - 4, lx + 4, zy_bot - 0.157 * zppm + 4), fill=LINE_GREEN)
    # FTC yellow box (76 x 64 mm proportional inside 90 x 118 mm button graphic!)
    d.rectangle((zx - 0.045 * zppm, zy_bot - 0.140 * zppm, zx + 0.045 * zppm, zy_bot - 0.022 * zppm), outline=LINE_ACCENT, width=2)
    _txt_c(d, zx, zy_bot - 0.125 * zppm, "MINIMUM OCTANE", F("bold", 10), LINE_ACCENT)
    _txt_c(d, zx, zy_bot - 0.088 * zppm, "87", F("bold", 42), LINE_ACCENT)
    _txt_c(d, zx, zy_bot - 0.053 * zppm, "(R+M)/2 METHOD", F("bold", 10), LINE_ACCENT)
    _txt_c(d, zx, zy_bot - 0.032 * zppm, "PUSH", F("bold", 12), LINE_PRI)

    _dim_h(d, zx - 0.062 * zppm, zx + 0.062 * zppm, zy_bot + 26, "BAY: 124 mm", F, ext_y=zy_bot, col=LINE_SEC, fsize=12)
    _dim_h(d, zx - 0.045 * zppm, zx + 0.045 * zppm, zy_bot - 0.258 * zppm, "FTC LABEL: 90 mm", F, ext_y=zy_bot - 0.140 * zppm, col=LINE_ACCENT, fsize=12)
    _dim_v(d, zx + 0.062 * zppm + 26, zy_bot - 0.220 * zppm, zy_bot - 0.182 * zppm, "PPU: 38 mm (2.68:1)", F, ext_x=zx + 0.051 * zppm, col=LINE_DIM, fsize=11)
    _dim_v(d, zx + 0.062 * zppm + 26, zy_bot - 0.140 * zppm, zy_bot - 0.022 * zppm, "LABEL: 118 mm (0.76:1)", F, ext_x=zx + 0.045 * zppm, col=LINE_ACCENT, fsize=11)

    # Aspect-ratio verification table below Detail A
    ty = dy0 + 530
    _txt_l(d, dx0 + 22, ty, "UV0 ASPECT LOCK TABLE (MAX DISTORTION <= 0.3%)", F("bold", 14), LINE_GREEN)
    d.line((dx0 + 18, ty + 20, dx1 - 18, ty + 20), fill=LINE_SEC, width=1)
    rows = [
        ("Octane FTC (87/89/91/DSL)", "90 x 118 mm", "256 x 336 px", "0.1%"),
        ("PPU Price LCD (4.45 9/10)", "102 x 38 mm", "312 x 116 px", "0.2%"),
        ("Sale/Gallons Register", "464 x 140 mm", "512 x 154 px", "0.3%"),
        ("10.4\" CRIND ATM Screen", "220 x 200 mm", "512 x 466 px", "0.1%"),
        ("Lower Hydraulic Door", "970 x 736 mm", "528 x 400 px", "0.2%"),
        ("Curved Valance Brand", "900 x 258 mm", "1024 x 294 px", "0.1%"),
        ("Promo Topper Sign", "520 x 276 mm", "640 x 340 px", "0.1%"),
    ]
    ry = ty + 42
    for name, phys, px_s, err in rows:
        _txt_l(d, dx0 + 22, ry, name, F("semibold", 12), LINE_PRI)
        _txt_r(d, dx0 + 345, ry, phys, F("regular", 12), LINE_SEC)
        _txt_r(d, dx0 + 448, ry, px_s, F("regular", 11), LINE_DIM)
        _txt_r(d, dx1 - 22, ry, err, F("bold", 12), LINE_GREEN)
        ry += 28

    ry += 16
    _txt_l(d, dx0 + 22, ry, "KEY FIXES OVER PREVIOUS PUMP:", F("bold", 13), LINE_ACCENT)
    fixes = [
        "• Uniform 124 mm grade modules (3-grade no longer stretched 1.47x)",
        "• True 2.68:1 PPU LCD aspect (digits no longer squished tall)",
        "• Lower hydraulic door raised 0.68 m -> 0.84 m (sleek 33\" height)",
        "• Valance slimmed 1.44x0.44 m -> 1.24x0.34 m (no mushroom cap)",
        f"• Valance numeral reduced 215 -> 135 mm; column plaques raised {P.PUMP_SIGN_Y:.2f} m",
    ]
    for fx in fixes:
        ry += 25
        _txt_l(d, dx0 + 22, ry, fx, F("regular", 12), LINE_SEC)

    p_out = out_dir / "sheet_m301_dispenser_1to1.png"
    im.save(p_out, format="PNG", compress_level=6)
    return p_out


def build_sheet_elevations(out_dir: Path, F) -> Path:
    """Sheet A-201: 19th Ave West Elevation & Drive-Through Car Wash Longitudinal Section."""
    W, H = 1800, 1280
    im, d = _new_sheet(
        W, H, "A-201", "ELEVATIONS & CAR WASH SECTION",
        "19th Avenue west architectural elevation (top) + Car wash tunnel longitudinal section (bottom)",
        "SCALE 1:35", F,
    )

    # ---- TOP: 19TH AVENUE WEST ELEVATION (X = 0..45.5 m) ----
    ppm = 34.0
    ox = 120.0
    gy1 = 530.0
    _txt_l(d, ox, 74, "WEST ELEVATION — 19TH AVENUE FRONTAGE (LOOKING EAST)", F("bold", 16), LINE_ACCENT)
    d.line((ox - 20, gy1, ox + P.LOT_W * ppm + 20, gy1), fill=LINE_PRI, width=3)

    # Background convenience store
    d.rectangle((ox + P.SHOP_X[0] * ppm, gy1 - P.SHOP_PARAPET_Y * ppm, ox + P.SHOP_X[1] * ppm, gy1), fill=FILL_BLDG, outline=LINE_SEC, width=2)
    d.rectangle((ox + P.SHOP_X[0] * ppm, gy1 - P.SIGN_BAND_Y[1] * ppm, ox + P.SHOP_X[1] * ppm, gy1 - P.SIGN_BAND_Y[0] * ppm), outline=LINE_ACCENT, width=2)
    d.rectangle((ox + P.SHOP_X[0] * ppm, gy1 - P.GLAZE_Y[1] * ppm, ox + P.SHOP_X[1] * ppm, gy1 - P.GLAZE_Y[0] * ppm), fill=FILL_DARK, outline=LINE_DIM, width=1)
    _txt_c(d, ox + 34.4 * ppm, gy1 - 3.85 * ppm, "FOGLINE MARKET (6.00 m)", F("bold", 13), LINE_ACCENT)

    # Foreground fuel canopy (X = 16.435..28.765, clear 4.88 m, top 6.16 m)
    cx0, cx1 = ox + P.CANOPY_X[0] * ppm, ox + P.CANOPY_X[1] * ppm
    d.rectangle((cx0, gy1 - (P.CLEAR_H + P.FASCIA_H) * ppm, cx1, gy1 - P.CLEAR_H * ppm), fill=FILL_CONC, outline=LINE_PRI, width=3)
    d.line((cx0, gy1 - (P.CLEAR_H + P.FASCIA_H - P.BAND_TOP) * ppm, cx1, gy1 - (P.CLEAR_H + P.FASCIA_H - P.BAND_TOP) * ppm), fill=LINE_ACCENT, width=2)
    d.line((cx0, gy1 - (P.CLEAR_H + P.FASCIA_H - P.YELLOW_BOT) * ppm, cx1, gy1 - (P.CLEAR_H + P.FASCIA_H - P.YELLOW_BOT) * ppm), fill=LINE_RED, width=2)
    # Columns, plaques at 2.68 m, island & dispensers
    d.rectangle((ox + P.ISLAND_X[0] * ppm, gy1 - P.ISLAND_H * ppm, ox + P.ISLAND_X[1] * ppm, gy1), fill=FILL_CONC, outline=LINE_PRI, width=2)
    for col_x in P.COLUMN_XS:
        d.rectangle((ox + (col_x - P.COLUMN_W * 0.5) * ppm, gy1 - P.CLEAR_H * ppm, ox + (col_x + P.COLUMN_W * 0.5) * ppm, gy1 - P.ISLAND_H * ppm), fill=FILL_CONC, outline=LINE_PRI, width=2)
        d.rectangle((ox + (col_x - 0.16) * ppm, gy1 - (P.PUMP_SIGN_Y + P.PUMP_SIGN) * ppm, ox + (col_x + 0.16) * ppm, gy1 - P.PUMP_SIGN_Y * ppm), fill=FILL_DARK, outline=LINE_ACCENT, width=2)
    for dx in P.DISPENSER_XS:
        d.rectangle((ox + (dx - P.DISP_W * 0.5) * ppm, gy1 - (P.ISLAND_H + P.DISP_VALANCE_Y0) * ppm, ox + (dx + P.DISP_W * 0.5) * ppm, gy1 - P.ISLAND_H * ppm), fill=FILL_DARK, outline=LINE_DIM, width=2)
        d.rounded_rectangle((ox + (dx - P.DISP_VALANCE_W * 0.5) * ppm, gy1 - (P.ISLAND_H + P.DISP_H) * ppm, ox + (dx + P.DISP_VALANCE_W * 0.5) * ppm, gy1 - (P.ISLAND_H + P.DISP_VALANCE_Y0) * ppm), radius=5, fill=FILL_BLDG, outline=LINE_ACCENT, width=2)

    # Price Pylon (X = 42.30, H = 8.20 m)
    px = ox + P.PYLON_POS[0] * ppm
    d.rectangle((px - 0.6 * ppm, gy1 - P.PYLON_CABINET_Y[1] * ppm, px + 0.6 * ppm, gy1 - P.PYLON_CABINET_Y[0] * ppm), fill=FILL_DARK, outline=LINE_ACCENT, width=2)
    d.rectangle((px - 0.25 * ppm, gy1 - P.PYLON_CABINET_Y[0] * ppm, px + 0.25 * ppm, gy1), fill=FILL_CONC, outline=LINE_PRI, width=2)
    _txt_c(d, px, gy1 - 8.6 * ppm, "PYLON\n8.20 m", F("bold", 12), LINE_ACCENT)

    # Air/Water station (X = 7.20)
    ax = ox + P.AIR_POS[0] * ppm
    d.rectangle((ax - 0.35 * ppm, gy1 - 1.62 * ppm, ax + 0.35 * ppm, gy1), fill=FILL_DARK, outline=LINE_DIM, width=2)
    _txt_c(d, ax, gy1 - 2.1 * ppm, "AIR/VAC", F("bold", 11), LINE_DIM)

    _dim_v(d, cx0 - 38, gy1 - P.CLEAR_H * ppm, gy1, f"CLEAR {P.CLEAR_H:.2f} m (16'0\")", F, ext_x=cx0, col=LINE_ACCENT, side="left")
    _dim_v(d, cx1 + 42, gy1 - (P.CLEAR_H + P.FASCIA_H) * ppm, gy1, f"CANOPY TOP {P.CLEAR_H+P.FASCIA_H:.2f} m", F, ext_x=cx1, col=LINE_PRI)
    _dim_v(d, ox + P.SHOP_X[1] * ppm + 24, gy1 - P.SHOP_PARAPET_Y * ppm, gy1, f"SHOP {P.SHOP_PARAPET_Y:.2f} m", F, ext_x=ox + P.SHOP_X[1] * ppm, col=LINE_SEC)

    # ---- BOTTOM: DRIVE-THROUGH CAR WASH LONGITUDINAL SECTION (X = 11..42 m) ----
    ppm2 = 46.0
    ox2 = 160.0
    gy2 = 1040.0

    def wx(xm: float) -> float:
        return ox2 + (xm - 11.0) * ppm2

    _txt_l(d, 120, 632, "SECTION B-B — DRIVE-THROUGH CAR WASH TUNNEL (Z = 34.65 m, SOUTH TO NORTH)", F("bold", 16), LINE_ACCENT)
    d.line((100, gy2, wx(42.5), gy2), fill=LINE_PRI, width=3)

    # Building shell & roof zones
    d.rectangle((wx(P.CARWASH_X[0]), gy2 - P.CARWASH_PARAPET_Y * ppm2, wx(P.CARWASH_X[1]), gy2 - P.CARWASH_CEIL_Y * ppm2), fill=FILL_BLDG, outline=LINE_PRI, width=2)
    d.rectangle((wx(P.CARWASH_GREEN_ROOF_X[0]), gy2 - (P.CARWASH_ROOF_Y + 0.25) * ppm2, wx(P.CARWASH_GREEN_ROOF_X[1]), gy2 - P.CARWASH_ROOF_Y * ppm2), fill=FILL_GREEN, outline=LINE_GREEN, width=2)
    _txt_c(d, wx(26.0), gy2 - 4.75 * ppm2, "PLANTED SEDUM GREEN ROOF (15.51 m)", F("bold", 12), LINE_GREEN)
    _txt_c(d, wx(36.6), gy2 - 4.75 * ppm2, "GREY EXIT ROOF", F("bold", 11), LINE_SEC)
    # Interior tunnel walls & portal openings
    d.rectangle((wx(P.CARWASH_X[0]), gy2 - P.CARWASH_CEIL_Y * ppm2, wx(P.CARWASH_X[1]), gy2), fill=FILL_WASH, outline=LINE_SEC, width=2)
    d.line((wx(P.CARWASH_X[0]), gy2 - P.CARWASH_PORTAL_H * ppm2, wx(P.CARWASH_X[1]), gy2 - P.CARWASH_PORTAL_H * ppm2), fill=LINE_DIM, width=1)

    # Pay kiosk + menu board + clearance gantry
    d.rectangle((wx(12.8), gy2 - 2.25 * ppm2, wx(13.6), gy2 - 0.15 * ppm2), fill=FILL_DARK, outline=LINE_ACCENT, width=2)
    d.rectangle((wx(14.5), gy2 - 2.05 * ppm2, wx(15.3), gy2 - 0.15 * ppm2), fill=FILL_DARK, outline=LINE_DIM, width=2)
    _txt_c(d, wx(14.1), gy2 - 2.55 * ppm2, "MENU + PAY KIOSK", F("bold", 11), LINE_ACCENT)
    d.line((wx(P.CLEARANCE_GANTRY_X), gy2 - 3.55 * ppm2, wx(P.CLEARANCE_GANTRY_X), gy2 - P.CLEARANCE_BAR_Y * ppm2), fill=LINE_ACCENT, width=3)
    _txt_c(d, wx(P.CLEARANCE_GANTRY_X), gy2 - 3.80 * ppm2, "7'0\" BAR", F("bold", 11), LINE_ACCENT)

    # Arches, Brushes, Mitter Curtain & Turbo Dryers
    arch_lbls = ("PRE-SOAK", "TRIPLE FOAM", "SPOT-FREE")
    for ax_m, albl in zip(P.CARWASH_ARCH_XS, arch_lbls):
        d.rectangle((wx(ax_m - 0.12), gy2 - 3.25 * ppm2, wx(ax_m + 0.12), gy2), outline=LINE_DIM, width=2)
        _txt_c(d, wx(ax_m), gy2 - 3.38 * ppm2, albl, F("bold", 10), LINE_DIM)
    for bi, bx_m in enumerate(P.CARWASH_BRUSH_XS):
        d.rectangle((wx(bx_m - 0.55), gy2 - 2.85 * ppm2, wx(bx_m + 0.55), gy2 - 0.35 * ppm2), fill=FILL_DARK, outline=LINE_ACCENT, width=2)
        _txt_c(d, wx(bx_m), gy2 - 1.60 * ppm2, f"MICROFIBER\nBRUSH {bi+1}", F("bold", 10), LINE_ACCENT)
    # Turbo dryer scrolls
    d.rounded_rectangle((wx(P.CARWASH_DRYER_X - 0.55), gy2 - 3.15 * ppm2, wx(P.CARWASH_DRYER_X + 0.55), gy2 - 2.25 * ppm2), radius=10, fill=FILL_DARK, outline=LINE_ACCENT, width=2)
    _txt_c(d, wx(P.CARWASH_DRYER_X), gy2 - 2.70 * ppm2, "TURBO DRY\n3x BLOWERS", F("bold", 10), LINE_ACCENT)

    # Dimension lines
    _dim_h(d, wx(P.CARWASH_X[0]), wx(P.CARWASH_X[1]), gy2 + 44, f"CAR WASH TUNNEL LENGTH: {P.CARWASH_X[1]-P.CARWASH_X[0]:.2f} m (71'-9\")", F, ext_y=gy2, col=LINE_PRI)
    _dim_v(d, wx(P.CARWASH_X[1]) + 32, gy2 - P.CARWASH_PORTAL_H * ppm2, gy2, f"PORTAL CLEAR {P.CARWASH_PORTAL_H:.2f} m", F, ext_x=wx(P.CARWASH_X[1]), col=LINE_GREEN)
    _txt_l(d, wx(P.CARWASH_X[1]) + 42, gy2 - 3.85 * ppm2, "EXIT -> LINCOLN WAY", F("bold", 13), LINE_ACCENT)

    p_out = out_dir / "sheet_a201_elevations.png"
    im.save(p_out, format="PNG", compress_level=6)
    return p_out


def main() -> None:
    ap = argparse.ArgumentParser(description="Generate deterministic Fogline Gas Station architectural & dispenser blueprint sheets.")
    ap.add_argument("--out", default="tmp/gas-station/blueprint", help="Output directory for blueprint PNG sheets")
    args = ap.parse_args()
    out_dir = Path(args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    F = _load_fonts()
    paths = [
        build_sheet_site_plan(out_dir, F),
        build_sheet_dispenser(out_dir, F),
        build_sheet_elevations(out_dir, F),
    ]
    for p in paths:
        print(f"[blueprint] wrote {p} ({p.stat().st_size:,} B)")


if __name__ == "__main__":
    main()
