#!/usr/bin/env python3
"""Generate all 10 high-DPI (1024x1024 -> LANCZOS 512x512 RGBA8) PBR texture sets
for Bay Market's standalone beverage & dairy hero assets.

Run with a `python3` that has Pillow (labels in Overpass, see `market_fonts`):
  python3 scripts/blender-buildings/supermarket/assets/drinks/generate_textures.py

Outputs under `public/assets/buildings/supermarket/goods/drinks/`:
  1. water-bottle-500ml_{albedo,normal,orm}.png     ("MARIN SPRING")
  2. sparkling-glass-750ml_{albedo,normal,orm}.png  ("SONOMA FIZZ")
  3. soda-can-citrus_{albedo,normal,orm}.png        ("PACIFIC CITRUS")
  4. soda-can-cola_{albedo,normal,orm}.png          ("MISSION COLA")
  5. soda-can-berry_{albedo,normal,orm}.png         ("BAY BERRY")
  6. milk-jug-halfgal_{albedo,normal,orm}.png       ("POINT REYES DAIRY")
  7. oat-carton-original_{albedo,normal,orm}.png    ("FOG CITY OAT")
  8. oj-carton-fresh_{albedo,normal,orm}.png        ("VALENCIA GROVE")
  9. kombucha-480ml_{albedo,normal,orm}.png         ("GOLDEN GATE BREW")
 10. yogurt-cup_{albedo,normal,orm}.png             ("SONOMA CREAMERY")
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import tex_utils as tu  # noqa: E402
import uv_layout as uvl  # noqa: E402

REPO_ROOT = THIS_DIR.parents[4]
OUT_DIR = REPO_ROOT / "public" / "assets" / "buildings" / "supermarket" / "goods" / "drinks"
W = uvl.WORK_RES


# ==============================================================================
# Helper vector illustrations
# ==============================================================================

def _draw_mountain_art(draw: ImageDraw.ImageDraw, cx: float, y_base: float, span: float, h: float) -> None:
    """Fine-line Marin Headlands / Mt. Tamalpais mountain peaks + coastal waves."""
    x0 = cx - span * 0.5
    x1 = cx + span * 0.5
    # Distant mist ridge (soft glacier blue)
    far_pts = [
        (x0, y_base),
        (x0 + span * 0.14, y_base - h * 0.42),
        (x0 + span * 0.28, y_base - h * 0.28),
        (x0 + span * 0.44, y_base - h * 0.78),
        (x0 + span * 0.56, y_base - h * 0.62),
        (x0 + span * 0.72, y_base - h * 0.88),
        (x0 + span * 0.86, y_base - h * 0.45),
        (x1, y_base),
    ]
    draw.polygon(far_pts, fill=(142, 198, 232, 255))
    # Main Mt. Tamalpais twin peak silhouette (deep cobalt-slate)
    main_pts = [
        (x0 + span * 0.04, y_base),
        (x0 + span * 0.24, y_base - h * 0.58),
        (x0 + span * 0.36, y_base - h * 0.38),
        (x0 + span * 0.50, y_base - h * 0.96),
        (x0 + span * 0.63, y_base - h * 0.48),
        (x0 + span * 0.78, y_base - h * 0.68),
        (x0 + span * 0.96, y_base),
    ]
    draw.polygon(main_pts, fill=(22, 82, 148, 255))
    # Sunlit snow/mist facets on right slopes
    facet1 = [
        (x0 + span * 0.50, y_base - h * 0.96),
        (x0 + span * 0.57, y_base - h * 0.62),
        (x0 + span * 0.52, y_base - h * 0.50),
        (x0 + span * 0.47, y_base - h * 0.68),
    ]
    draw.polygon(facet1, fill=(215, 240, 252, 255))
    facet2 = [
        (x0 + span * 0.24, y_base - h * 0.58),
        (x0 + span * 0.31, y_base - h * 0.42),
        (x0 + span * 0.25, y_base - h * 0.34),
    ]
    draw.polygon(facet2, fill=(195, 232, 248, 255))
    # Crisp fine-line ridge highlight
    draw.line(main_pts[1:-1], fill=(240, 250, 255, 255), width=2)
    # Two flowing coastal spring wave ribbons under peaks
    for wi, (amp, phase, col, lw) in enumerate([
        (6.0, 0.0, (28, 134, 198, 255), 3),
        (4.5, 1.4, (112, 196, 234, 255), 2),
    ]):
        pts = []
        for s in range(41):
            t = s / 40.0
            px = x0 + t * span
            py = y_base + 7 + wi * 9 + amp * math.sin(t * 4.0 * math.pi + phase)
            pts.append((px, py))
        draw.line(pts, fill=col, width=lw)


def _draw_citrus_slice(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float, rind_col, pulp_col) -> None:
    """Vector illustrated sliced citrus wheel (Meyer lemon / yuzu / Valencia orange)."""
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=rind_col)
    r_pith = r * 0.88
    draw.ellipse([cx - r_pith, cy - r_pith, cx + r_pith, cy + r_pith], fill=(252, 248, 232, 255))
    r_pulp = r * 0.80
    n_seg = 10
    for k in range(n_seg):
        a0 = k * (360.0 / n_seg) + 4.0
        a1 = (k + 1) * (360.0 / n_seg) - 4.0
        draw.pieslice([cx - r_pulp, cy - r_pulp, cx + r_pulp, cy + r_pulp], start=a0, end=a1, fill=pulp_col)
    r_core = r * 0.14
    draw.ellipse([cx - r_core, cy - r_core, cx + r_core, cy + r_core], fill=(252, 248, 232, 255))


def _draw_leaf(draw: ImageDraw.ImageDraw, cx: float, cy: float, length: float, width: float, angle_deg: float, fill, vein) -> None:
    """Draw a botanical leaf polygon rotated at `angle_deg`."""
    rad = math.radians(angle_deg)
    ca, sa = math.cos(rad), math.sin(rad)
    local = [
        (0.0, 0.0),
        (length * 0.30, -width * 0.5),
        (length * 0.72, -width * 0.38),
        (length, 0.0),
        (length * 0.72, width * 0.38),
        (length * 0.30, width * 0.5),
    ]
    pts = [(cx + x * ca - y * sa, cy + x * sa + y * ca) for x, y in local]
    draw.polygon(pts, fill=fill)
    tip = (cx + length * 0.88 * ca, cy + length * 0.88 * sa)
    draw.line([(cx, cy), tip], fill=vein, width=2)


# ==============================================================================
# 1. water-bottle-500ml ("MARIN SPRING")
# ==============================================================================

def gen_water_bottle() -> dict[str, Path]:
    # Bright crisp pure-white label ground (#F6F7F9) so bottle labels pop cleanly against dark cooler back!
    white_lbl = (246, 248, 250, 255)
    navy_ink = (18, 62, 118, 255)
    cobalt = (26, 102, 168, 255)
    ice_mist = (218, 236, 249, 255)
    ice_line = (118, 178, 222, 255)

    c = tu.PBRCanvas(base_albedo=white_lbl, base_ao=255, base_rough=64, base_metal=0)

    # --- Label wraparound [0..1, 0.03..0.44] (bright clean white #F6F7F9 matching target-03!) ---
    lb = uvl.px_box(uvl.WATER_BOTTLE_UV["label"])
    x0, y0, x1, y1 = lb
    lh = y1 - y0
    # Clean white bleed margins (no dark border frames shrinking label contrast!)
    c.fill_pbr((0, 0, W, y1 + 16), albedo=white_lbl, rough=78, metal=0)
    tu.draw_vertical_gradient(c.albedo, (0, y0, W, y1), (249, 250, 252), (240, 246, 251))

    # Delicate whisper-thin glacier blue horizon band along lower 16% of label (seamless wrap!)
    wave_pts = [(0, y1)]
    for i in range(65):
        t = i / 64.0
        px = t * W
        py = y0 + lh * 0.80 + 14.0 * math.sin(t * 2.0 * math.pi - 0.6)
        wave_pts.append((px, py))
    wave_pts.append((W, y1))
    c.da.polygon(wave_pts, fill=ice_mist)
    # Crisp hairline sky-blue top & bottom pinstripe rules
    c.da.rectangle([0, y0, W, y0 + 5], fill=ice_line)
    c.da.rectangle([0, y1 - 7, W, y1], fill=ice_line)

    # Matte-satin coated water-resistant paper label roughness (orm.g ~82)
    c.fill_pbr((0, y0, W, y1), rough=82, metal=0)

    # FRONT HERO PANEL centered at u = 0.50 -> x = 512 (exact target-03 editorial hierarchy!)
    cx = 512
    # Crisp minimalist twin-peak Marin mountain line-art emblem (dark cobalt lines, airy white fill!)
    m_base = y0 + 114
    m_pts = [
        (cx - 102, m_base),
        (cx - 52, m_base - 54),
        (cx - 24, m_base - 28),
        (cx + 8, m_base - 76),
        (cx + 46, m_base - 32),
        (cx + 72, m_base - 48),
        (cx + 104, m_base),
    ]
    c.da.polygon(m_pts, fill=(230, 242, 252, 255))
    c.da.line(m_pts, fill=navy_ink, width=5)
    # Crisp sunlit snow-ridge inner accents
    c.da.line([(cx + 8, m_base - 76), (cx - 10, m_base - 44), (cx + 16, m_base - 48), (cx + 28, m_base - 24)], fill=cobalt, width=3)
    c.da.line([(cx - 52, m_base - 54), (cx - 42, m_base - 34), (cx - 64, m_base - 32)], fill=cobalt, width=3)
    # Minimalist horizon water rule beneath mountains
    c.da.line([(cx - 118, m_base + 5), (cx + 118, m_base + 5)], fill=ice_line, width=3)

    # BIG STACKED TWO-LINE BRAND TITLE ("MARIN" / "SPRING") — legible even from 1.5 m away!
    tu.draw_centered(c.da, cx, y0 + 132, "MARIN", tu.font("optima_bold", 78), navy_ink, letter_spacing=6.5)
    tu.draw_centered(c.da, cx, y0 + 216, "SPRING", tu.font("optima_bold", 68), navy_ink, letter_spacing=7.5)
    # Crisp clean subtitle & volume
    tu.draw_centered(c.da, cx, y0 + 302, "NATURAL ARTESIAN WATER", tu.font("avenir_demi", 20), cobalt, letter_spacing=3.2)
    tu.draw_centered(c.da, cx, y0 + 344, "500 mL (16.9 FL OZ)  •  MARIN COUNTY, CA", tu.font("avenir_bold", 15), (44, 88, 134, 255), letter_spacing=1.6)

    # LEFT SIDE PANEL (u in [0.05..0.28], x in [50..295]): Origin story + mineral icons + recycle + CRV
    lx = 172
    tu.draw_centered(c.da, lx, y0 + 42, "PURE COASTAL ORIGIN", tu.font("avenir_bold", 19), navy_ink, letter_spacing=1.6)
    story = [
        "Drawn from deep protected",
        "aquifers beneath the Marin",
        "ridge, naturally balanced with",
        "silica, calcium & magnesium.",
    ]
    sy = y0 + 78
    for line in story:
        tu.draw_centered(c.da, lx, sy, line, tu.font("avenir_reg", 15), (42, 74, 108, 255))
        sy += 22
    c.da.rounded_rectangle([62, y0 + 178, 282, y0 + 258], radius=8, fill=(255, 255, 255, 255), outline=ice_line, width=2)
    tu.draw_centered(c.da, lx, y0 + 185, "TYPICAL ANALYSIS (mg/L)", tu.font("avenir_bold", 12), navy_ink, letter_spacing=1.0)
    c.da.text((76, y0 + 206), "Calcium: 18   Magnesium: 9", font=tu.font("helv_med", 13), fill=(36, 62, 92, 255))
    c.da.text((76, y0 + 228), "Silica: 24    Bicarbonate: 86", font=tu.font("helv_med", 13), fill=(36, 62, 92, 255))
    tu.draw_recycle_badge(c.da, cx=114, cy=y0 + 308, r=20, fg=navy_ink, code_num="1", subtitle="PET")
    c.da.rounded_rectangle([156, y0 + 284, 282, y0 + 344], radius=6, fill=(246, 250, 254, 255), outline=navy_ink, width=2)
    tu.draw_centered(c.da, 219, y0 + 292, "CA CRV 5¢", tu.font("avenir_bold", 17), navy_ink)
    tu.draw_centered(c.da, 219, y0 + 318, "PLEASE RECYCLE", tu.font("avenir_demi", 11), cobalt)

    # RIGHT SIDE PANEL (u in [0.73..0.96], x in [748..982]): Nutrition Facts + Barcode
    tu.draw_nutrition_facts(
        c.da, x0=750, y0=y0 + 34, w=230, h=222,
        serving="1 Bottle (500 mL)", calories="0",
        rows=[
            ("Total Fat 0g", "0%"),
            ("Sodium 0mg", "0%"),
            ("Total Carb. 0g", "0%"),
            ("Protein 0g", ""),
            ("Calcium 9mg", "1%"),
        ],
    )
    tu.draw_barcode(c.da, x0=762, y0=y0 + 268, w=206, h=104, code="0 85421 00500 9")

    # Subtle chilled micro-condensation sheen on coated label
    tu.add_condensation_droplets(
        c.height, c.rough, c.ao, (0, y0 + 10, W, y1 - 10),
        count=110, seed=11, min_r=1.6, max_r=5.2, droplet_height=46, droplet_rough=12,
    )

    # --- Fresh Powder / Glacier Sky-Blue Ribbed Screw Cap + White Tamper Band [0..1, 0.48..0.65] ---
    cs = uvl.px_box(uvl.WATER_BOTTLE_UV["cap_side"])
    cx0, cy0, cx1, cy1 = cs
    split_y = cy0 + int((cy1 - cy0) * 0.76)
    cap_blue = (124, 184, 224, 255)   # Crisp glacier sky-blue matching target-03!
    cap_groove = (78, 136, 182, 255)
    c.fill_pbr((0, cy0 - 10, W, split_y), albedo=cap_blue, ao=255, rough=54, metal=0)
    c.fill_pbr((0, split_y - 4, W, split_y + 5), albedo=cap_groove, ao=162, rough=88, height=70)
    c.fill_pbr((0, split_y + 5, W, cy1 + 10), albedo=(244, 248, 252, 255), ao=248, rough=56, metal=0)
    tu.add_vertical_flutes(c.height, c.ao, (0, cy0, W, split_y - 4), flute_count=64, amp_height=76.0, ao_valley=184)
    tu.add_vertical_flutes(c.height, c.ao, (0, split_y + 5, W, cy1), flute_count=32, amp_height=34.0, ao_valley=212)

    # --- Circular cap top [0.04..0.30, 0.70..0.96] ---
    ct = uvl.px_box(uvl.WATER_BOTTLE_UV["cap_top"])
    c.fill_pbr((ct[0] - 12, ct[1] - 12, ct[2] + 12, ct[3] + 12), albedo=cap_blue, ao=255, rough=52, metal=0)
    tcx, tcy = (ct[0] + ct[2]) * 0.5, (ct[1] + ct[3]) * 0.5
    tr = (ct[2] - ct[0]) * 0.48
    c.dh.ellipse([tcx - tr * 0.92, tcy - tr * 0.92, tcx + tr * 0.92, tcy + tr * 0.92], outline=175, width=6)
    c.dao.ellipse([tcx - tr * 0.85, tcy - tr * 0.85, tcx + tr * 0.85, tcy + tr * 0.85], outline=220, width=4)
    c.da.ellipse([tcx - tr * 0.88, tcy - tr * 0.88, tcx + tr * 0.88, tcy + tr * 0.88], outline=(154, 206, 238, 255), width=3)
    drop_pts = [(tcx, tcy - tr * 0.40), (tcx + tr * 0.22, tcy + tr * 0.12), (tcx, tcy + tr * 0.34), (tcx - tr * 0.22, tcy + tr * 0.12)]
    c.dh.polygon(drop_pts, fill=165)

    # --- Clear PET Molded Horizontal Ribs + Ultra-Glossy Micro-Condensation [0.36..0.98, 0.69..0.98] ---
    # Ultra-glossy PET (rough=11..18 -> 0.043..0.070) with sharp horizontal molded rib normals
    # aligned to our sculpted lower/upper ribs so cooler LEDs paint bright horizontal highlight ribbons!
    pd = uvl.px_box(uvl.WATER_BOTTLE_UV["pet_drops"])
    c.fill_pbr((pd[0] - 12, pd[1] - 12, pd[2] + 12, pd[3] + 12), albedo=(255, 255, 255, 255), ao=255, rough=11, metal=0, height=128)
    tu.add_pet_rib_normals(
        c.height, c.rough, c.ao, pd,
        rib_v_fracs=(0.21, 0.265, 0.65, 0.71, 0.77, 0.83, 0.89),
        band_half_px=4.8,
        amp_height=74.0,
    )
    tu.add_condensation_droplets(
        c.height, c.rough, c.ao, pd,
        count=135, seed=108, min_r=1.2, max_r=3.8, droplet_height=42, droplet_rough=6, chill_haze_rough=18,
        aspect_x=1.65,
    )

    return c.save_set(OUT_DIR, "water-bottle-500ml", normal_strength=2.8)


# ==============================================================================
# 2. sparkling-glass-750ml ("SONOMA FIZZ")
# ==============================================================================

def gen_sparkling_glass() -> dict[str, Path]:
    parch_top = (248, 242, 224)
    parch_bot = (238, 228, 202)
    parch_rgba = (244, 237, 216, 255)
    deep_ink = (22, 38, 28, 255)
    emerald_dark = (16, 62, 34, 255)
    gold = (206, 170, 78, 255)
    gold_hi = (230, 198, 114, 255)

    c = tu.PBRCanvas(base_albedo=parch_rgba, base_ao=255, base_rough=174, base_metal=0)

    # --- Warm Vintage Cream & Antique-Gold Paper Body Label [0..1, 0.03..0.47] (target-03!) ---
    lb = uvl.px_box(uvl.SPARKLING_UV["label"])
    x0, y0, x1, y1 = lb
    c.fill_pbr((0, 0, W, y1 + 14), albedo=parch_rgba, rough=174, metal=0)
    tu.draw_vertical_gradient(c.albedo, (0, y0, W, y1), parch_top, parch_bot)

    # Delicate metallic antique-gold double hairline borders (clean cream edge, zero heavy dark bars!)
    for gy0, gy1 in [(y0 + 10, y0 + 18), (y0 + 23, y0 + 26), (y1 - 18, y1 - 10), (y1 - 26, y1 - 23)]:
        c.da.rectangle([0, gy0, W, gy1], fill=gold)
        c.dm.rectangle([0, gy0, W, gy1], fill=226)
        c.dr.rectangle([0, gy0, W, gy1], fill=44)
        c.dh.rectangle([0, gy0, W, gy1], fill=146)

    # Center editorial front panel at u = 0.50 (cx = 512) matching target-03 Sonoma Fizz!
    cx = 512
    fx0, fy0, fx1, fy1 = cx - 196, y0 + 36, cx + 196, y1 - 36
    c.da.rectangle([fx0, fy0, fx1, fy1], fill=(247, 241, 222, 255), outline=gold, width=3)
    c.dm.rectangle([fx0, fy0, fx1, fy1], outline=224, width=3)
    c.dr.rectangle([fx0, fy0, fx1, fy1], outline=44, width=3)
    c.da.rectangle([fx0 + 9, fy0 + 9, fx1 - 9, fy1 - 9], outline=(182, 148, 72, 255), width=2)

    # Refined gold heraldic crest medallion at top center of label
    ey = fy0 + 48
    c.da.ellipse([cx - 28, ey - 24, cx + 28, ey + 24], fill=gold, outline=(154, 118, 46, 255), width=3)
    c.dm.ellipse([cx - 28, ey - 24, cx + 28, ey + 24], fill=225)
    c.dr.ellipse([cx - 28, ey - 24, cx + 28, ey + 24], fill=44)
    c.dh.ellipse([cx - 28, ey - 24, cx + 28, ey + 24], fill=158)
    for bx, by, br in [(cx - 7, ey + 6, 5), (cx + 7, ey - 1, 6), (cx - 1, ey - 10, 4)]:
        c.da.ellipse([bx - br, by - br, bx + br, by + br], outline=(252, 246, 224, 255), width=2)
    tu.draw_centered(c.da, cx - 108, ey - 7, "EST. 1894", tu.font("bask_semi", 15), (96, 82, 48, 255), letter_spacing=1.8)
    tu.draw_centered(c.da, cx + 108, ey - 7, "SONOMA, CA", tu.font("bask_semi", 15), (96, 82, 48, 255), letter_spacing=1.8)

    # BIG STACKED TWO-LINE VINTAGE SERIF TITLE ("SONOMA" / "FIZZ") matching target-03!
    tu.draw_centered(c.da, cx, fy0 + 90, "SONOMA", tu.font("bodoni_bold", 64), deep_ink, letter_spacing=5.2)
    tu.draw_centered(c.da, cx, fy0 + 162, "FIZZ", tu.font("bodoni_bold", 60), deep_ink, letter_spacing=10.5)

    # Gold hairline rule + delicate italic subtitle
    c.da.line([(cx - 122, fy0 + 234), (cx + 122, fy0 + 234)], fill=gold, width=2)
    c.dm.line([(cx - 122, fy0 + 234), (cx + 122, fy0 + 234)], fill=224, width=2)
    tu.draw_centered(c.da, cx, fy0 + 246, "Sparkling Spring Water", tu.font("bodoni_italic", 27), (52, 62, 44, 255))
    tu.draw_centered(c.da, cx, fy0 + 286, "NATURALLY CARBONATED  •  750 mL", tu.font("avenir_demi", 14), (82, 74, 48, 255), letter_spacing=2.0)
    tu.draw_centered(c.da, cx, fy0 + 314, "25.3 FL OZ  •  VOLCANIC MINERAL SOURCE", tu.font("avenir_med", 12), (108, 96, 66, 255), letter_spacing=1.6)

    # Left panel: Sonoma volcanic spring heritage + mineral table
    lx = 152
    tu.draw_centered(c.da, lx, y0 + 54, "VOLCANIC SPRINGS", tu.font("bask_bold", 20), emerald_dark, letter_spacing=1.5)
    c.da.line([(68, y0 + 84), (236, y0 + 84)], fill=gold, width=2)
    lines = [
        "Bottled at the source in",
        "the Sonoma Valley hills.",
        "Crisp minerality and fine,",
        "persistent effervescence",
        "crafted for the table.",
    ]
    sy = y0 + 98
    for line in lines:
        tu.draw_centered(c.da, lx, sy, line, tu.font("bask_reg", 17), (52, 48, 38, 255))
        sy += 24
    c.da.rounded_rectangle([54, y0 + 244, 250, y0 + 336], radius=6, fill=(242, 234, 214, 255), outline=gold, width=2)
    tu.draw_centered(c.da, lx, y0 + 252, "MINERAL CONTENT", tu.font("avenir_bold", 12), emerald_dark, letter_spacing=1.2)
    c.da.text((68, y0 + 274), "Calcium 42mg/L  Silica 36mg/L", font=tu.font("helv_med", 12), fill=(48, 44, 34, 255))
    c.da.text((68, y0 + 296), "Magnesium 16mg/L  pH 6.2", font=tu.font("helv_med", 12), fill=(48, 44, 34, 255))
    tu.draw_centered(c.da, lx, y0 + 356, "CA CRV 10¢  •  GLASS RECYCLES", tu.font("avenir_bold", 13), emerald_dark)

    # Right panel: Nutrition Facts + Barcode
    tu.draw_nutrition_facts(
        c.da, x0=748, y0=y0 + 44, w=230, h=222,
        serving="12 fl oz (360 mL)", calories="0",
        rows=[
            ("Total Fat 0g", "0%"),
            ("Sodium 10mg", "0%"),
            ("Total Carb. 0g", "0%"),
            ("Protein 0g", ""),
            ("Calcium 15mg", "2%"),
        ],
        bg=(250, 245, 232, 255), fg=(20, 42, 30, 255),
    )
    tu.draw_barcode(c.da, x0=758, y0=y0 + 282, w=210, h=104, code="0 79412 00750 2", bg=(252, 248, 238, 255))

    # Rich textured cotton paper grain across body label
    tu.add_paper_grain(c.height, c.ao, c.rough, (0, y0, W, y1), seed=22, amp_height=12.0, amp_rough=14.0)

    # --- FULL Gleaming Crinkled Metallic Champagne-Gold Foil Neck Capsule [0..1, 0.50..0.67] ---
    # Exact target-03 champagne-gold metallic foil (metal=0.95 -> 242, rough=0.14 -> 36) with
    # tactile crumpled foil crinkle facets in normal map & roughness!
    nf = uvl.px_box(uvl.SPARKLING_UV["neck_foil"])
    c.fill_pbr((0, nf[1] - 10, W, nf[3] + 10), albedo=(218, 186, 98, 255), ao=255, rough=36, metal=242)
    tu.draw_vertical_gradient(c.albedo, (0, nf[1], W, nf[3]), (234, 204, 118), (198, 162, 74))
    # Subtle embossed lower trim band near shoulder hem of champagne capsule
    c.da.rectangle([0, nf[3] - 12, W, nf[3] - 6], fill=(172, 136, 56, 255))
    tu.add_crinkled_foil(
        c.albedo, c.height, c.ao, c.rough,
        nf, seed=203, base_rough=36, crinkle_amp=56.0,
    )

    # --- Gleaming Crinkled Metallic Gold Foil Capsule Top Medallion [0.04..0.28, 0.71..0.95] ---
    cc = uvl.px_box(uvl.SPARKLING_UV["crown_top"])
    c.fill_pbr((cc[0] - 14, cc[1] - 14, cc[2] + 14, cc[3] + 14), albedo=(224, 192, 106, 255), ao=255, rough=36, metal=242)
    ccx, ccy = (cc[0] + cc[2]) * 0.5, (cc[1] + cc[3]) * 0.5
    ccr = (cc[2] - cc[0]) * 0.49
    tu.add_radial_brush_metal(c.albedo, c.height, c.rough, ccx, ccy, ccr, base_rgb=(224, 192, 106), base_rough=36, seed=24)
    # Subtle blind-embossed crest ring on top of gold champagne foil capsule (stays pure metallic gold!)
    c.dh.ellipse([ccx - ccr * 0.74, ccy - ccr * 0.74, ccx + ccr * 0.74, ccy + ccr * 0.74], outline=176, width=6)
    c.dao.ellipse([ccx - ccr * 0.74, ccy - ccr * 0.74, ccx + ccr * 0.74, ccy + ccr * 0.74], outline=216, width=5)
    tu.add_radial_crimp(c.height, c.ao, ccx, ccy, ccr * 0.78, ccr * 1.02, crimp_count=28, amp_height=48.0, ao_valley=202)

    # --- Ultra-Glossy Jewel-Emerald Glass Patch [0.35..0.98, 0.70..0.98] ---
    # Mirror-smooth glass (rough=0.035 -> 9) with minimal fine condensation beads so vertical LED
    # reflections stay razor-sharp along the curved champagne shoulder!
    gd = uvl.px_box(uvl.SPARKLING_UV["glass_drops"])
    c.fill_pbr((gd[0] - 12, gd[1] - 12, gd[2] + 12, gd[3] + 12), albedo=(255, 255, 255, 255), ao=255, rough=9, metal=0, height=128)
    tu.add_condensation_droplets(
        c.height, c.rough, c.ao, gd,
        count=85, seed=204, min_r=1.1, max_r=3.2, droplet_height=34, droplet_rough=5, chill_haze_rough=None,
        aspect_x=1.85,
    )

    return c.save_set(OUT_DIR, "sparkling-glass-750ml", normal_strength=2.6)


# ==============================================================================
# 3. soda-can-citrus, soda-can-cola, soda-can-berry (355 mL SF Craft Sodas)
# ==============================================================================

def _paint_soda_can_common_metal(c: tu.PBRCanvas, seed: int) -> None:
    """Paint the brushed aluminum shoulder rim, concave top lid, pull tab, and bottom dome."""
    # Shoulder taper & rolled chime rim [0..1, 0.55..0.64]
    rb = uvl.px_box(uvl.SODA_CAN_UV["rim_band"])
    c.fill_pbr((0, rb[1] - 10, W, rb[3] + 10), albedo=(212, 217, 223, 255), ao=255, rough=46, metal=230)
    tu.draw_vertical_gradient(c.albedo, (0, rb[1], W, rb[3]), (228, 232, 238), (192, 198, 206))
    # Subtle chime crease line
    mid_r = (rb[1] + rb[3]) // 2
    c.dh.line([(0, mid_r), (W, mid_r)], fill=165, width=4)
    c.dao.line([(0, mid_r + 5), (W, mid_r + 5)], fill=208, width=4)

    # Concave brushed aluminum top lid [0.03..0.31, 0.69..0.97]
    lt = uvl.px_box(uvl.SODA_CAN_UV["lid_top"])
    c.fill_pbr((lt[0] - 12, lt[1] - 12, lt[2] + 12, lt[3] + 12), albedo=(208, 213, 220, 255), ao=255, rough=48, metal=228)
    lcx, lcy = (lt[0] + lt[2]) * 0.5, (lt[1] + lt[3]) * 0.5
    lr = (lt[2] - lt[0]) * 0.49
    tu.add_radial_brush_metal(c.albedo, c.height, c.rough, lcx, lcy, lr, base_rgb=(210, 215, 222), base_rough=46, seed=seed)
    # Recessed countersink groove ring inside rim
    c.dao.ellipse([lcx - lr * 0.90, lcy - lr * 0.90, lcx + lr * 0.90, lcy + lr * 0.90], outline=165, width=10)
    c.dh.ellipse([lcx - lr * 0.90, lcy - lr * 0.90, lcx + lr * 0.90, lcy + lr * 0.90], outline=82, width=8)
    # Engraved teardrop drinking score panel (front side = toward -Z = bottom of lid UV)
    score_box = [lcx - lr * 0.34, lcy + lr * 0.06, lcx + lr * 0.34, lcy + lr * 0.72]
    c.dh.ellipse(score_box, outline=68, width=5)
    c.dao.ellipse(score_box, outline=175, width=5)
    c.da.ellipse(score_box, outline=(165, 170, 178, 255), width=3)
    # Center rivet collar
    c.dh.ellipse([lcx - 16, lcy - 16, lcx + 16, lcy + 16], fill=178, outline=90, width=3)
    c.dao.ellipse([lcx - 18, lcy - 18, lcx + 18, lcy + 18], outline=180, width=4)

    # Pull tab brushed aluminum [0.36..0.64, 0.69..0.97]
    tb = uvl.px_box(uvl.SODA_CAN_UV["tab_metal"])
    c.fill_pbr((tb[0] - 12, tb[1] - 12, tb[2] + 12, tb[3] + 12), albedo=(222, 226, 232, 255), ao=255, rough=40, metal=234)
    tu.draw_vertical_gradient(c.albedo, tb, (232, 236, 242), (196, 202, 210))
    c.dh.rounded_rectangle([tb[0] + 16, tb[1] + 16, tb[2] - 16, tb[3] - 16], radius=24, outline=164, width=6)

    # Bottom concave dome [0.69..0.97, 0.69..0.97]
    bd = uvl.px_box(uvl.SODA_CAN_UV["bottom_dome"])
    c.fill_pbr((bd[0] - 12, bd[1] - 12, bd[2] + 12, bd[3] + 12), albedo=(194, 198, 204, 255), ao=235, rough=62, metal=220)
    bcx, bcy = (bd[0] + bd[2]) * 0.5, (bd[1] + bd[3]) * 0.5
    br = (bd[2] - bd[0]) * 0.46
    tu.add_radial_brush_metal(c.albedo, c.height, c.rough, bcx, bcy, br, base_rgb=(194, 198, 204), base_rough=62, seed=seed + 3)
    c.dao.ellipse([bcx - br * 0.65, bcy - br * 0.65, bcx + br * 0.65, bcy + br * 0.65], fill=180)


def gen_soda_can(sku: str) -> dict[str, Path]:
    c = tu.PBRCanvas(base_albedo=(215, 220, 225, 255), base_ao=255, base_rough=72, base_metal=108)
    bb = uvl.px_box(uvl.SODA_CAN_UV["body"])
    x0, y0, x1, y1 = bb
    bh = y1 - y0
    cx = 512

    if sku == "soda-can-citrus":
        # PACIFIC CITRUS — Sunlit golden tangerine & Pacific teal craft soda
        c.fill_pbr((0, 0, W, y1 + 16), albedo=(14, 114, 128, 255), rough=72, metal=108)
        tu.draw_vertical_gradient(c.albedo, (0, y0, W, y1), (252, 168, 24), (244, 112, 18))
        # Seamless Pacific teal coastal wave band along lower half
        wave = [(0, y1)]
        for i in range(65):
            t = i / 64.0
            wy = y0 + bh * 0.62 + 30.0 * math.sin(t * 2.0 * math.pi + 0.4)
            wave.append((t * W, wy))
        wave.append((W, y1))
        c.da.polygon(wave, fill=(14, 118, 132, 255))
        # Crisp bright lemon-yellow ribbon crest along wave
        ribbon = [(t / 64.0 * W, y0 + bh * 0.62 + 30.0 * math.sin(t / 64.0 * 2.0 * math.pi + 0.4)) for t in range(65)]
        c.da.line(ribbon, fill=(255, 226, 78, 255), width=10)
        # Top sunlit gold metallic rim band
        c.da.rectangle([0, y0, W, y0 + 26], fill=(12, 96, 112, 255))
        c.da.rectangle([0, y1 - 24, W, y1], fill=(10, 82, 96, 255))

        # Front artwork: vibrant sliced citrus wheels + leaves behind crisp title
        _draw_citrus_slice(c.da, cx - 122, y0 + 148, 66, (246, 198, 24, 255), (255, 222, 66, 255))
        _draw_citrus_slice(c.da, cx + 118, y0 + 162, 58, (238, 108, 16, 255), (252, 146, 36, 255))
        _draw_leaf(c.da, cx - 72, y0 + 96, 56, 26, -32, (28, 148, 72, 255), (146, 218, 128, 255))
        _draw_leaf(c.da, cx + 68, y0 + 106, 50, 22, -148, (22, 136, 68, 255), (138, 212, 120, 255))

        # Bold arched graphic badge
        c.da.rounded_rectangle([cx - 196, y0 + 164, cx + 196, y0 + 344], radius=24, fill=(12, 86, 102, 255), outline=(255, 226, 84, 255), width=5)
        tu.draw_centered(c.da, cx, y0 + 180, "SAN FRANCISCO CRAFT SODA", tu.font("avenir_bold", 16), (255, 226, 96, 255), letter_spacing=2.6)
        tu.draw_centered(c.da, cx, y0 + 204, "PACIFIC", tu.font("futura_bold", 60), (255, 255, 252, 255), letter_spacing=3.5)
        tu.draw_centered(c.da, cx, y0 + 270, "CITRUS", tu.font("futura_bold", 56), (255, 216, 58, 255), letter_spacing=6.0)
        tu.draw_centered(c.da, cx, y0 + 368, "SPARKLING YUZU & MEYER LEMON", tu.font("avenir_bold", 20), (255, 248, 224, 255), letter_spacing=2.0)
        tu.draw_centered(c.da, cx, y0 + 402, "REAL PRESSED JUICE  •  CANE SUGAR", tu.font("avenir_demi", 16), (186, 238, 242, 255), letter_spacing=1.6)
        tu.draw_centered(c.da, cx, y0 + 448, "12 FL OZ  (355 mL)", tu.font("avenir_bold", 19), (255, 232, 118, 255), letter_spacing=2.0)

        # Left side: Craft story + CA CRV
        tu.draw_centered(c.da, 152, y0 + 66, "SUN-RIPENED", tu.font("futura_bold", 24), (255, 252, 240, 255))
        tu.draw_centered(c.da, 152, y0 + 98, "CALIFORNIA CITRUS", tu.font("avenir_bold", 16), (12, 74, 88, 255), letter_spacing=1.4)
        for idx, ln in enumerate([
            "Cold-pressed Meyer lemon,",
            "aromatic yuzu zest & pure",
            "mountain spring water.",
            "No artificial flavors.",
        ]):
            tu.draw_centered(c.da, 152, y0 + 136 + idx * 24, ln, tu.font("avenir_demi", 15), (42, 32, 18, 255))
        c.da.rounded_rectangle([54, y0 + 356, 250, y0 + 432], radius=10, fill=(10, 82, 96, 255), outline=(255, 226, 84, 255), width=2)
        tu.draw_centered(c.da, 152, y0 + 368, "CA CRV 5¢  •  HI-ME 5¢", tu.font("avenir_bold", 15), (255, 234, 128, 255))
        tu.draw_centered(c.da, 152, y0 + 398, "ALUMINUM RECYCLES FOREVER", tu.font("avenir_demi", 11), (218, 246, 248, 255))

        # Right side: Nutrition + Barcode
        tu.draw_nutrition_facts(
            c.da, x0=748, y0=y0 + 44, w=232, h=276,
            serving="1 Can (355 mL)", calories="110",
            rows=[
                ("Total Fat 0g", "0%"),
                ("Sodium 15mg", "1%"),
                ("Total Carb. 27g", "10%"),
                ("Total Sugars 26g", ""),
                ("Incl. 22g Added", "44%"),
                ("Protein 0g", ""),
                ("Vitamin C 18mg", "20%"),
            ],
        )
        tu.draw_barcode(c.da, x0=758, y0=y0 + 340, w=212, h=116, code="0 84110 35501 6")
        seed = 31

    elif sku == "soda-can-cola":
        # MISSION COLA — Vintage SF crimson & warm cream small-batch cane sugar cola
        crimson = (164, 22, 30, 255)
        deep_red = (108, 12, 18, 255)
        cream = (248, 239, 218, 255)
        gold = (214, 174, 86, 255)
        c.fill_pbr((0, 0, W, y1 + 16), albedo=crimson, rough=70, metal=112)
        tu.draw_vertical_gradient(c.albedo, (0, y0, W, y1), (186, 26, 36), (118, 14, 20))

        # Vintage diagonal cream-and-gold sash sweeping seamlessly around can
        for offset, width, col in [(-6, 108, cream), (-6, 86, deep_red), (0, 74, cream)]:
            pts = []
            for i in range(65):
                t = i / 64.0
                py = y0 + bh * 0.54 + 34.0 * math.cos(t * 2.0 * math.pi) + offset
                pts.append((t * W, py))
            c.da.line(pts, fill=col, width=width)
        # Gold metallic pinstripes
        c.da.rectangle([0, y0, W, y0 + 26], fill=deep_red)
        c.da.rectangle([0, y0 + 26, W, y0 + 34], fill=gold)
        c.dm.rectangle([0, y0 + 26, W, y0 + 34], fill=210)
        c.da.rectangle([0, y1 - 34, W, y1 - 26], fill=gold)
        c.dm.rectangle([0, y1 - 34, W, y1 - 26], fill=210)
        c.da.rectangle([0, y1 - 26, W, y1], fill=deep_red)

        # Front Mission bell-arch crest medallion
        c.da.rounded_rectangle([cx - 204, y0 + 78, cx + 204, y0 + 388], radius=34, fill=deep_red, outline=gold, width=6)
        c.dm.rounded_rectangle([cx - 204, y0 + 78, cx + 204, y0 + 388], radius=34, outline=212, width=6)
        c.da.rounded_rectangle([cx - 190, y0 + 92, cx + 190, y0 + 374], radius=26, fill=crimson, outline=cream, width=3)
        tu.draw_centered(c.da, cx, y0 + 108, "SMALL BATCH  •  EST. 2014", tu.font("avenir_bold", 16), gold, letter_spacing=3.0)
        tu.draw_centered(c.da, cx, y0 + 142, "MISSION", tu.font("bodoni_bold", 70), cream, letter_spacing=4.0)
        # Retro cream banner for COLA
        c.da.rounded_rectangle([cx - 142, y0 + 224, cx + 142, y0 + 294], radius=12, fill=cream)
        tu.draw_centered(c.da, cx, y0 + 229, "COLA", tu.font("futura_bold", 54), deep_red, letter_spacing=10.0)
        tu.draw_centered(c.da, cx, y0 + 312, "KOLA NUT  •  VANILLA  •  KEY LIME", tu.font("avenir_bold", 15), gold, letter_spacing=1.8)
        tu.draw_centered(c.da, cx, y0 + 340, "PURE CANE SUGAR", tu.font("bask_bold", 19), cream, letter_spacing=2.6)
        tu.draw_centered(c.da, cx, y0 + 418, "12 FL OZ  (355 mL)  •  SAN FRANCISCO, CA", tu.font("avenir_bold", 16), cream, letter_spacing=1.8)

        # Left side: Botanical craft recipe + CRV
        c.da.rounded_rectangle([42, y0 + 58, 262, y0 + 264], radius=14, fill=deep_red, outline=gold, width=2)
        tu.draw_centered(c.da, 152, y0 + 70, "CRAFTED ON", tu.font("avenir_bold", 15), gold, letter_spacing=2.2)
        tu.draw_centered(c.da, 152, y0 + 96, "VALENCIA ST.", tu.font("bodoni_bold", 26), cream, letter_spacing=1.2)
        for idx, ln in enumerate([
            "Brewed in small kettles with",
            "toasted kola nut, Madagascar",
            "vanilla bean, cinnamon bark",
            "& bright California lime oil.",
        ]):
            tu.draw_centered(c.da, 152, y0 + 142 + idx * 24, ln, tu.font("bask_reg", 15), cream)
        c.da.rounded_rectangle([54, y0 + 356, 250, y0 + 432], radius=10, fill=deep_red, outline=gold, width=2)
        tu.draw_centered(c.da, 152, y0 + 368, "CA CRV 5¢  •  RECYCLE", tu.font("avenir_bold", 16), gold)
        tu.draw_centered(c.da, 152, y0 + 398, "CAFFEINE: 34mg / CAN", tu.font("avenir_demi", 12), cream)

        # Right side: Nutrition + Barcode
        tu.draw_nutrition_facts(
            c.da, x0=748, y0=y0 + 46, w=232, h=274,
            serving="1 Can (355 mL)", calories="140",
            rows=[
                ("Total Fat 0g", "0%"),
                ("Sodium 25mg", "1%"),
                ("Total Carb. 36g", "13%"),
                ("Total Sugars 35g", ""),
                ("Incl. 35g Added", "70%"),
                ("Protein 0g", ""),
            ],
            bg=cream, fg=(32, 16, 16, 255),
        )
        tu.draw_barcode(c.da, x0=758, y0=y0 + 338, w=212, h=116, code="0 84110 35502 3", bg=cream)
        seed = 32

    else:
        # BAY BERRY — Twilight boysenberry plum & electric hibiscus magenta
        plum = (64, 18, 76, 255)
        berry = (158, 24, 96, 255)
        pink = (242, 124, 182, 255)
        ivory = (252, 245, 248, 255)
        c.fill_pbr((0, 0, W, y1 + 16), albedo=plum, rough=70, metal=114)
        tu.draw_vertical_gradient(c.albedo, (0, y0, W, y1), (86, 20, 102), (44, 12, 58))

        # Sweeping botanical magenta wave ribbon
        wave = [(0, y1)]
        for i in range(65):
            t = i / 64.0
            wy = y0 + bh * 0.52 + 42.0 * math.sin(t * 2.0 * math.pi - 0.8)
            wave.append((t * W, wy))
        wave.append((W, y1))
        c.da.polygon(wave, fill=berry)
        c.da.rectangle([0, y0, W, y0 + 26], fill=(42, 10, 52, 255))
        c.da.rectangle([0, y0 + 26, W, y0 + 32], fill=pink)
        c.da.rectangle([0, y1 - 26, W, y1], fill=(42, 10, 52, 255))

        # Illustrated blackberry cluster & leaves behind hero title
        for bx, by, br in [
            (cx - 118, y0 + 132, 18), (cx - 100, y0 + 118, 17), (cx - 134, y0 + 148, 16),
            (cx - 112, y0 + 154, 18), (cx - 94, y0 + 142, 16), (cx - 122, y0 + 170, 15),
            (cx + 114, y0 + 138, 18), (cx + 132, y0 + 152, 16), (cx + 102, y0 + 156, 17), (cx + 120, y0 + 168, 15),
        ]:
            c.da.ellipse([bx - br, by - br, bx + br, by + br], fill=(38, 10, 48, 255), outline=(126, 44, 148, 255), width=2)
            c.da.ellipse([bx - br * 0.4, by - br * 0.5, bx + br * 0.1, by - br * 0.1], fill=(222, 156, 236, 255))
        _draw_leaf(c.da, cx - 88, y0 + 102, 54, 24, -40, (42, 134, 92, 255), (154, 224, 184, 255))
        _draw_leaf(c.da, cx + 86, y0 + 114, 52, 22, -138, (42, 134, 92, 255), (154, 224, 184, 255))

        # Hero emblem & modern geometric typography
        c.da.rounded_rectangle([cx - 196, y0 + 162, cx + 196, y0 + 356], radius=26, fill=(48, 12, 60, 255), outline=pink, width=4)
        tu.draw_centered(c.da, cx, y0 + 178, "NORTH COAST BOTANICAL SODA", tu.font("avenir_bold", 15), pink, letter_spacing=2.4)
        tu.draw_centered(c.da, cx, y0 + 206, "BAY BERRY", tu.font("futura_bold", 58), ivory, letter_spacing=3.2)
        c.da.line([(cx - 140, y0 + 282), (cx + 140, y0 + 282)], fill=pink, width=3)
        tu.draw_centered(c.da, cx, y0 + 298, "WILD BLACKBERRY & HIBISCUS", tu.font("avenir_bold", 18), (255, 206, 228, 255), letter_spacing=1.8)
        tu.draw_centered(c.da, cx, y0 + 328, "ANTIOXIDANT RICH  •  LIGHTLY SWEET", tu.font("avenir_med", 14), ivory, letter_spacing=1.4)
        tu.draw_centered(c.da, cx, y0 + 416, "12 FL OZ  (355 mL)", tu.font("avenir_bold", 20), ivory, letter_spacing=2.2)

        # Left side story + CRV
        tu.draw_centered(c.da, 152, y0 + 76, "COASTAL BERRY", tu.font("futura_bold", 22), pink)
        tu.draw_centered(c.da, 152, y0 + 106, "BOTANICAL INFUSION", tu.font("avenir_bold", 14), ivory, letter_spacing=1.6)
        for idx, ln in enumerate([
            "Steeped hibiscus petals",
            "blended with juicy Pacific",
            "blackberries & crisp",
            "sparkling spring water.",
        ]):
            tu.draw_centered(c.da, 152, y0 + 148 + idx * 24, ln, tu.font("avenir_reg", 15), ivory)
        c.da.rounded_rectangle([54, y0 + 356, 250, y0 + 432], radius=10, fill=(42, 10, 52, 255), outline=pink, width=2)
        tu.draw_centered(c.da, 152, y0 + 368, "CA CRV 5¢  •  RECYCLE", tu.font("avenir_bold", 16), pink)
        tu.draw_centered(c.da, 152, y0 + 398, "CAFFEINE FREE  •  VEGAN", tu.font("avenir_demi", 12), ivory)

        # Right side: Nutrition + Barcode
        tu.draw_nutrition_facts(
            c.da, x0=748, y0=y0 + 46, w=232, h=274,
            serving="1 Can (355 mL)", calories="90",
            rows=[
                ("Total Fat 0g", "0%"),
                ("Sodium 10mg", "0%"),
                ("Total Carb. 22g", "8%"),
                ("Total Sugars 20g", ""),
                ("Incl. 16g Added", "32%"),
                ("Protein 0g", ""),
            ],
            bg=ivory, fg=(38, 12, 46, 255),
        )
        tu.draw_barcode(c.da, x0=758, y0=y0 + 338, w=212, h=116, code="0 84110 35503 0", bg=ivory)
        seed = 33

    # Add realistic chilled condensation water droplets across the entire printed aluminum can!
    tu.add_condensation_droplets(
        c.height, c.rough, c.ao, (0, y0 + 14, W, y1 - 14),
        count=185, seed=seed * 17, min_r=2.0, max_r=8.2, droplet_height=88, droplet_rough=10,
    )
    _paint_soda_can_common_metal(c, seed=seed)
    return c.save_set(OUT_DIR, sku, normal_strength=2.4)


# ==============================================================================
# 4. milk-jug-halfgal ("POINT REYES DAIRY — Organic Whole Milk")
# ==============================================================================

def gen_milk_jug() -> dict[str, Path]:
    # Warm creamy translucent-look natural HDPE base (calibrated so never blows out under bright LEDs)
    hdpe_col = (234, 228, 214, 255)
    c = tu.PBRCanvas(base_albedo=hdpe_col, base_ao=255, base_rough=92, base_metal=0)

    # --- Natural HDPE body tile [0.03..0.47, 0.55..0.97] ---
    # Includes subtle blow-molded side-panel recessed circular grip dimple + structural ribs!
    hb = uvl.px_box(uvl.MILK_JUG_UV["hdpe_body"])
    hx0, hy0, hx1, hy1 = hb
    hw_b, hh_b = hx1 - hx0, hy1 - hy0
    c.fill_pbr((hx0 - 16, hy0 - 16, hx1 + 16, hy1 + 16), albedo=hdpe_col, ao=250, rough=86, metal=0, height=128)
    # Subtle recessed circular grip dimples positioned along the +X (u_frac ~ 0.16) and -X (u_frac ~ 0.66)
    # sides of the milk jug body (v_frac ~ 0.48..0.78 = mid-body y=0.05..0.13 m!)
    dimple_h = Image.new("L", (hw_b, hh_b), 128)
    dimple_ao = Image.new("L", (hw_b, hh_b), 255)
    dhd = ImageDraw.Draw(dimple_h)
    dad = ImageDraw.Draw(dimple_ao)
    # Subtle horizontal blow-mold shoulder crease (ri=6 -> v_frac=0.455) & base rim groove (ri=1 -> 0.91)
    for frac_y in (0.455, 0.91):
        ry = int(hh_b * frac_y)
        dhd.line([(0, ry), (hw_b, ry)], fill=98, width=5)
        dad.line([(0, ry), (hw_b, ry)], fill=224, width=7)
    # Recessed structural grip dimple medallions aligned exactly to +X (s=3/16=0.1875) & -X (s=11/16=0.6875)
    for frac_x in (0.1875, 0.6875):
        dcx = int(hw_b * frac_x)
        dcy = int(hh_b * 0.64)
        rx_d = int(hw_b * 0.088)
        ry_d = int(hh_b * 0.140)
        # Outer raised structural bead
        dhd.rounded_rectangle([dcx - rx_d - 6, dcy - ry_d - 6, dcx + rx_d + 6, dcy + ry_d + 6], radius=22, outline=158, width=5)
        # Recessed oval dish + deeper central circular thumb dimple (classic dairy jug panel!)
        dhd.rounded_rectangle([dcx - rx_d, dcy - ry_d, dcx + rx_d, dcy + ry_d], radius=18, fill=92)
        dad.rounded_rectangle([dcx - rx_d, dcy - ry_d, dcx + rx_d, dcy + ry_d], radius=18, fill=214, outline=186, width=4)
        cr = int(rx_d * 0.66)
        dhd.ellipse([dcx - cr, dcy - cr, dcx + cr, dcy + cr], fill=62, outline=146, width=4)
        dad.ellipse([dcx - cr, dcy - cr, dcx + cr, dcy + cr], fill=194, outline=172, width=4)
        # Molded center dot inside dimple
        dhd.ellipse([dcx - 6, dcy - 6, dcx + 6, dcy + 6], fill=152)
    dimple_h = dimple_h.filter(ImageFilter.GaussianBlur(radius=3.2))
    dimple_ao = dimple_ao.filter(ImageFilter.GaussianBlur(radius=4.0))
    c.height.paste(dimple_h, hb)
    c.ao.paste(dimple_ao, hb)
    tu.add_paper_grain(c.height, c.ao, c.rough, hb, seed=41, amp_height=1.8, amp_rough=6.0)

    # --- Front Creamery Label [0.03..0.47, 0.03..0.50] ---
    fl = uvl.px_box(uvl.MILK_JUG_UV["front_label"])
    fx0, fy0, fx1, fy1 = fl
    fw, fh = fx1 - fx0, fy1 - fy0
    fcx = (fx0 + fx1) * 0.5
    navy = (20, 46, 86, 255)
    barn_red = (182, 34, 38, 255)
    cream = (252, 247, 234, 255)
    pasture = (66, 128, 62, 255)

    c.fill_pbr((fx0 - 12, fy0 - 12, fx1 + 12, fy1 + 12), albedo=cream, ao=255, rough=116, metal=0)
    c.da.rounded_rectangle([fx0, fy0, fx1, fy1], radius=22, fill=cream, outline=navy, width=6)
    # Barn-red top heritage banner
    c.da.rounded_rectangle([fx0 + 8, fy0 + 8, fx1 - 8, fy0 + 96], radius=16, fill=barn_red)
    tu.draw_centered(c.da, fcx, fy0 + 18, "CERTIFIED ORGANIC  •  PASTURE RAISED", tu.font("avenir_bold", 15), (255, 232, 198, 255), letter_spacing=1.6)
    tu.draw_centered(c.da, fcx, fy0 + 44, "POINT REYES", tu.font("bodoni_bold", 42), (255, 252, 244, 255), letter_spacing=2.6)
    # Navy sub-banner
    c.da.rectangle([fx0 + 18, fy0 + 102, fx1 - 18, fy0 + 140], fill=navy)
    tu.draw_centered(c.da, fcx, fy0 + 108, "DAIRY CREAMERY", tu.font("avenir_bold", 22), cream, letter_spacing=4.2)

    # Charming Marin coastal pasture & red barn illustration (cleanly clipped inside frame!)
    px0, py0, px1, py1 = fx0 + 26, fy0 + 150, fx1 - 26, fy0 + 276
    pw_art, ph_art = px1 - px0, py1 - py0
    scene = Image.new("RGBA", (pw_art, ph_art), (200, 232, 248, 255))
    tu.draw_vertical_gradient(scene, (0, 0, pw_art, ph_art), (176, 218, 246), (236, 246, 250))
    sd_art = ImageDraw.Draw(scene)
    # Rolling green coastal hills clipped inside scene
    sd_art.pieslice([-40, 48, 270, ph_art + 110], 180, 360, fill=(92, 152, 76, 255))
    sd_art.pieslice([130, 38, pw_art + 60, ph_art + 120], 180, 360, fill=pasture)
    # Classic little red Point Reyes barn + silo on hill
    bx, by = pw_art * 0.5 - 10, 82
    sd_art.polygon([(bx - 28, by), (bx - 28, by - 22), (bx - 16, by - 38), (bx, by - 44), (bx + 16, by - 38), (bx + 28, by - 22), (bx + 28, by)], fill=barn_red, outline=(255, 250, 242, 255))
    sd_art.rectangle([bx - 8, by - 16, bx + 8, by], fill=(255, 250, 242, 255))
    sd_art.line([(bx - 8, by - 16), (bx + 8, by)], fill=barn_red, width=2)
    sd_art.line([(bx + 8, by - 16), (bx - 8, by)], fill=barn_red, width=2)
    sd_art.rectangle([bx + 30, by - 40, bx + 46, by], fill=(238, 232, 218, 255), outline=navy, width=1)
    sd_art.pieslice([bx + 30, by - 48, bx + 46, by - 32], 180, 360, fill=barn_red)
    c.albedo.paste(scene, (px0, py0))
    c.da.rectangle([px0, py0, px1, py1], outline=navy, width=3)

    # Bold product name: WHOLE MILK
    tu.draw_centered(c.da, fcx, fy0 + 290, "WHOLE MILK", tu.font("futura_bold", 48), barn_red, letter_spacing=2.2)
    tu.draw_centered(c.da, fcx, fy0 + 350, "GRADE A  •  VITAMIN D  •  HOMOGENIZED", tu.font("avenir_bold", 16), navy, letter_spacing=1.2)
    c.da.line([(fx0 + 34, fy0 + 382), (fx1 - 34, fy0 + 382)], fill=(198, 178, 138, 255), width=2)
    # Organic seal + volume
    c.da.ellipse([fx0 + 34, fy0 + 394, fx0 + 96, fy0 + 456], fill=pasture, outline=navy, width=3)
    tu.draw_centered(c.da, fx0 + 65, fy0 + 408, "LOCAL", tu.font("avenir_bold", 12), cream)
    tu.draw_centered(c.da, fx0 + 65, fy0 + 424, "ORGANIC", tu.font("avenir_bold", 11), cream)
    tu.draw_centered(c.da, fcx + 34, fy0 + 402, "HALF GALLON (1.89 L)", tu.font("avenir_bold", 22), navy, letter_spacing=0.8)
    tu.draw_centered(c.da, fcx + 34, fy0 + 432, "KEEP REFRIGERATED • MARIN CO., CA", tu.font("avenir_demi", 13), (78, 86, 98, 255))

    # --- Back Creamery Label [0.53..0.97, 0.03..0.50] ---
    bl = uvl.px_box(uvl.MILK_JUG_UV["back_label"])
    bx0, by0, bx1, by1 = bl
    bcx = (bx0 + bx1) * 0.5
    c.fill_pbr((bx0 - 12, by0 - 12, bx1 + 12, by1 + 12), albedo=cream, ao=255, rough=116, metal=0)
    c.da.rounded_rectangle([bx0, by0, bx1, by1], radius=22, fill=cream, outline=navy, width=6)
    tu.draw_centered(c.da, bcx, by0 + 18, "POINT REYES DAIRY  •  ORGANIC WHOLE MILK", tu.font("avenir_bold", 15), barn_red, letter_spacing=1.2)
    tu.draw_nutrition_facts(
        c.da, x0=bx0 + 18, y0=by0 + 46, w=214, h=288,
        serving="1 Cup (240 mL)", calories="150",
        rows=[
            ("Total Fat 8g", "10%"),
            ("Sat. Fat 5g", "25%"),
            ("Cholesterol 30mg", "10%"),
            ("Sodium 120mg", "5%"),
            ("Total Carb. 12g", "4%"),
            ("Total Sugars 12g", ""),
            ("Protein 8g", "16%"),
            ("Vitamin D 2.5mcg", "15%"),
            ("Calcium 300mg", "25%"),
        ],
        bg=(255, 253, 248, 255), fg=navy,
    )
    # Right side of back label: Ingredients & farm info
    ix = bx0 + 244
    c.da.text((ix, by0 + 54), "INGREDIENTS:", font=tu.font("avenir_bold", 13), fill=navy)
    for k, ln in enumerate(["Organic Grade A", "Pasture-Raised", "Milk, Vitamin D3.", "", "CONTAINS: MILK", "", "Family farmed", "on the Point", "Reyes coast", "since 1962."]):
        c.da.text((ix, by0 + 78 + k * 21), ln, font=tu.font("avenir_med", 13), fill=(46, 52, 62, 255))
    tu.draw_barcode(c.da, x0=bx0 + 112, y0=by0 + 350, w=226, h=110, code="0 76524 01890 8", bg=(255, 255, 255, 255))

    # --- Ribbed Red HDPE Screw Cap Side [0.53..0.97, 0.55..0.73] ---
    cs = uvl.px_box(uvl.MILK_JUG_UV["cap_side"])
    split_y = cs[1] + int((cs[3] - cs[1]) * 0.76)
    cap_red = (196, 26, 34, 255)
    c.fill_pbr((cs[0] - 12, cs[1] - 12, cs[2] + 12, cs[3] + 12), albedo=cap_red, ao=255, rough=54, metal=0)
    c.fill_pbr((cs[0], split_y - 4, cs[2], split_y + 4), albedo=(134, 14, 20, 255), ao=150, rough=90, height=74)
    tu.add_vertical_flutes(c.height, c.ao, (cs[0], cs[1], cs[2], split_y - 4), flute_count=44, amp_height=74.0, ao_valley=178)

    # --- Circular Red Cap Top [0.55..0.75, 0.76..0.96] ---
    ct = uvl.px_box(uvl.MILK_JUG_UV["cap_top"])
    c.fill_pbr((ct[0] - 12, ct[1] - 12, ct[2] + 12, ct[3] + 12), albedo=cap_red, ao=255, rough=52, metal=0)
    tcx, tcy = (ct[0] + ct[2]) * 0.5, (ct[1] + ct[3]) * 0.5
    tr = (ct[2] - ct[0]) * 0.46
    c.dh.ellipse([tcx - tr * 0.88, tcy - tr * 0.88, tcx + tr * 0.88, tcy + tr * 0.88], outline=172, width=6)
    c.dao.ellipse([tcx - tr * 0.82, tcy - tr * 0.82, tcx + tr * 0.82, tcy + tr * 0.82], outline=216, width=4)

    return c.save_set(OUT_DIR, "milk-jug-halfgal", normal_strength=2.4)


# ==============================================================================
# 5. oat-carton-original ("FOG CITY OAT") & oj-carton-fresh ("VALENCIA GROVE")
# ==============================================================================

def gen_carton(sku: str) -> dict[str, Path]:
    is_oat = sku == "oat-carton-original"

    if is_oat:
        bg_main = (238, 229, 212, 255)      # Warm linen oat beige
        accent1 = (46, 78, 108, 255)        # SF coastal fog slate blue
        accent2 = (182, 134, 68, 255)       # Golden toasted oat
        dark_ink = (26, 44, 64, 255)
        spout_col = (246, 245, 240, 255)    # Clean ivory-white twist spout
        roof_col = (54, 88, 118, 255)
    else:
        bg_main = (254, 152, 22, 255)       # Vibrant Valencia tangerine orange
        accent1 = (24, 112, 52, 255)        # California citrus grove green
        accent2 = (255, 224, 72, 255)       # Sunburst golden yellow
        dark_ink = (22, 74, 34, 255)
        spout_col = (244, 116, 18, 255)     # Bright orange twist spout
        roof_col = (26, 116, 54, 255)

    c = tu.PBRCanvas(base_albedo=bg_main, base_ao=255, base_rough=104, base_metal=0)

    rf = uvl.px_box(uvl.CARTON_UV["ridge_fin"])
    gr = uvl.px_box(uvl.CARTON_UV["gable_roof"])
    sd = uvl.px_box(uvl.CARTON_UV["sides"])
    sx0, sy0, sx1, sy1 = sd
    sh = sy1 - sy0
    pw = W // 4  # 256 px per panel -> exact 1:1 square texel ratio!

    # --- Top ridge fin [0..1, 0.02..0.07] + bleed ---
    c.fill_pbr((0, 0, W, rf[3]), albedo=roof_col, ao=245, rough=108, metal=0)
    # Heat-seal vertical crimp lines on ridge fin
    for rx in range(4, W, 10):
        c.dh.line([(rx, rf[1]), (rx, rf[3])], fill=158, width=3)
        c.dao.line([(rx + 4, rf[1]), (rx + 4, rf[3])], fill=215, width=2)
    # Date code stamp centered neatly on front ridge panel (x in [0..256])
    tu.draw_centered(c.da, 128, rf[1] + 16, "BEST BY DEC 18 2026  SF-04", tu.font("helv_bold", 13), (246, 244, 236, 255))

    # --- Gable roof panels [0..1, 0.07..0.21] ---
    c.fill_pbr((0, gr[1], W, gr[3]), albedo=roof_col, ao=252, rough=102, metal=0)
    # Subtle fold crease lines between panels and eaves
    c.dh.line([(0, gr[3]), (W, gr[3])], fill=88, width=5)
    c.dao.line([(0, gr[3]), (W, gr[3])], fill=210, width=5)
    for k in range(4):
        px = k * pw
        c.dh.line([(px, gr[1]), (px, sy1)], fill=96, width=4)
        c.dao.line([(px, gr[1]), (px, sy1)], fill=222, width=4)
        # Diagonal gusset fold creases on left (k=3) & right (k=1) roof panels
        if k in (1, 3):
            c.da.polygon([(px, gr[3]), (px + pw * 0.5, gr[1]), (px + pw, gr[3])], fill=accent1 if is_oat else (20, 96, 44, 255))
            c.dh.line([(px, gr[3]), (px + pw * 0.5, gr[1]), (px + pw, gr[3])], fill=82, width=4)
            c.dao.line([(px, gr[3]), (px + pw * 0.5, gr[1]), (px + pw, gr[3])], fill=195, width=5)
    # Front gable slope callout positioned cleanly below the twist spout cap!
    tu.draw_centered(c.da, 128, gr[3] - 28, "SHAKE WELL  •  KEEP COLD" if is_oat else "100% PURE SQUEEZED", tu.font("avenir_bold", 13), (248, 244, 232, 255), letter_spacing=1.2)
    tu.draw_centered(c.da, 640, gr[1] + 54, "FOG CITY OAT" if is_oat else "VALENCIA GROVE", tu.font("avenir_bold", 22), (248, 244, 232, 255), letter_spacing=2.0)

    # --- 4 Vertical Side Panels [0..1, 0.21..0.83] ---
    c.fill_pbr((0, sy0, W, sy1 + 14), albedo=bg_main, ao=255, rough=102, metal=0)

    if is_oat:
        # Panel 0 (FRONT -Z, x in [0..256]): FOG CITY OAT
        fcx = 128
        tu.draw_vertical_gradient(c.albedo, (0, sy0, 256, sy1), (242, 235, 220), (226, 214, 192))
        c.da.rectangle([0, sy0, 256, sy0 + 78], fill=accent1)
        tu.draw_centered(c.da, fcx, sy0 + 18, "SAN FRANCISCO ROASTERS'", tu.font("avenir_bold", 13), (196, 222, 242, 255), letter_spacing=1.6)
        tu.draw_centered(c.da, fcx, sy0 + 40, "BARISTA BLEND", tu.font("futura_bold", 22), (252, 248, 238, 255), letter_spacing=2.6)

        # Minimalist Golden Gate fog & oat stalk emblem
        c.da.ellipse([fcx - 74, sy0 + 98, fcx + 74, sy0 + 246], fill=accent1, outline=accent2, width=4)
        # Stylized fog layers & bridge towers
        c.da.rectangle([fcx - 34, sy0 + 128, fcx - 26, sy0 + 210], fill=(214, 92, 68, 255))
        c.da.rectangle([fcx + 26, sy0 + 128, fcx + 34, sy0 + 210], fill=(214, 92, 68, 255))
        c.da.line([(fcx - 62, sy0 + 178), (fcx + 62, sy0 + 178)], fill=(214, 92, 68, 255), width=4)
        # Soft fog wave cloud across lower circle
        for fx, fy, fr in [(fcx - 36, sy0 + 204, 24), (fcx, sy0 + 198, 28), (fcx + 36, sy0 + 206, 24)]:
            c.da.ellipse([fx - fr, fy - fr, fx + fr, fy + fr], fill=(242, 238, 228, 255))
        # Golden oat grains on sides
        for oy in range(0, 48, 12):
            c.da.ellipse([fcx - 10, sy0 + 128 + oy, fcx - 1, sy0 + 139 + oy], fill=(238, 198, 108, 255))
            c.da.ellipse([fcx + 1, sy0 + 128 + oy, fcx + 10, sy0 + 139 + oy], fill=(238, 198, 108, 255))

        tu.draw_centered(c.da, fcx, sy0 + 266, "FOG CITY", tu.font("futura_bold", 42), dark_ink, letter_spacing=2.4)
        tu.draw_centered(c.da, fcx, sy0 + 318, "OAT", tu.font("futura_bold", 64), accent1, letter_spacing=8.0)
        c.da.rounded_rectangle([32, sy0 + 402, 224, sy0 + 444], radius=14, fill=accent2)
        tu.draw_centered(c.da, fcx, sy0 + 412, "ORIGINAL  •  CREAMY", tu.font("avenir_bold", 17), (255, 252, 244, 255), letter_spacing=1.4)
        tu.draw_centered(c.da, fcx, sy0 + 468, "ORGANIC OATMILK", tu.font("avenir_bold", 19), dark_ink, letter_spacing=2.0)
        tu.draw_centered(c.da, fcx, sy0 + 498, "DAIRY FREE  •  STEAMABLE", tu.font("avenir_demi", 14), (82, 98, 114, 255), letter_spacing=1.2)
        c.da.rectangle([0, sy1 - 56, 256, sy1], fill=accent1)
        tu.draw_centered(c.da, fcx, sy1 - 40, "1 L  (33.8 FL OZ)", tu.font("avenir_bold", 20), (248, 244, 234, 255), letter_spacing=1.8)

        # Panel 1 (RIGHT -X, x in [256..512]): Nutrition Facts + Ingredients
        tu.draw_nutrition_facts(
            c.da, x0=270, y0=sy0 + 24, w=228, h=350,
            serving="1 Cup (240 mL)", calories="120",
            rows=[
                ("Total Fat 5g", "6%"),
                ("Sat. Fat 0.5g", "3%"),
                ("Sodium 100mg", "4%"),
                ("Total Carb. 16g", "6%"),
                ("Dietary Fiber 2g", "7%"),
                ("Total Sugars 4g", ""),
                ("Protein 3g", "6%"),
                ("Calcium 350mg", "25%"),
                ("Vitamin D 3mcg", "15%"),
            ],
            bg=(250, 246, 238, 255), fg=dark_ink,
        )
        c.da.text((274, sy0 + 392), "INGREDIENTS:", font=tu.font("avenir_bold", 14), fill=dark_ink)
        for idx, ln in enumerate([
            "Oat base (filtered water,",
            "organic gluten-free oats),",
            "cold-pressed sunflower oil,",
            "sea salt, calcium carbonate,",
            "vitamins D2 & B12.",
            "",
            "100% PLANT-BASED • NON-GMO",
        ]):
            c.da.text((274, sy0 + 414 + idx * 22), ln, font=tu.font("avenir_med", 14), fill=(48, 62, 76, 255))

        # Panel 2 (BACK +Z, x in [512..768]): Brand Story + Barcode
        bcx = 640
        c.da.rectangle([512, sy0, 768, sy0 + 78], fill=accent1)
        tu.draw_centered(c.da, bcx, sy0 + 28, "MADE FOR SF COFFEE", tu.font("futura_bold", 17), (248, 244, 234, 255), letter_spacing=1.0)
        for idx, ln in enumerate([
            "Crafted with Bay Area",
            "baristas for velvety",
            "microfoam that pours",
            "latte art without",
            "splitting, or cold over",
            "cereal & granola.",
        ]):
            tu.draw_centered(c.da, bcx, sy0 + 114 + idx * 30, ln, tu.font("bask_reg", 20), dark_ink)
        # 3 clean icon badges
        for ox, lbl in [(bcx - 76, "NO DAIRY"), (bcx, "NO NUTS"), (bcx + 76, "ORGANIC")]:
            c.da.ellipse([ox - 32, sy0 + 322, ox + 32, sy0 + 386], fill=accent1)
            tu.draw_centered(c.da, ox, sy0 + 344, lbl, tu.font("avenir_bold", 11), (252, 248, 238, 255))
        tu.draw_barcode(c.da, x0=540, y0=sy0 + 432, w=200, h=114, code="0 85912 01000 3")
        tu.draw_centered(c.da, bcx, sy1 - 44, "KEEP REFRIGERATED • USE IN 7 DAYS", tu.font("avenir_bold", 12), dark_ink)

        # Panel 3 (LEFT +X, x in [768..1024]): Bold Editorial Typography Wall
        lcx = 896
        c.da.rectangle([768, sy0, 1024, sy1], fill=accent1)
        for idx, word in enumerate(["VELVETY.", "CREAMY.", "STEAMABLE.", "OATMILK."]):
            col = (242, 206, 134, 255) if idx == 3 else (246, 242, 232, 255)
            tu.draw_centered(c.da, lcx, sy0 + 76 + idx * 78, word, tu.font("din_cond", 56), col, letter_spacing=2.0)
        c.da.line([(816, sy0 + 412), (976, sy0 + 412)], fill=accent2, width=4)
        tu.draw_centered(c.da, lcx, sy0 + 438, "FOG CITY OAT CO.", tu.font("avenir_bold", 18), (246, 242, 232, 255), letter_spacing=2.2)
        tu.draw_centered(c.da, lcx, sy0 + 468, "SAN FRANCISCO, CA", tu.font("avenir_med", 15), (196, 222, 240, 255), letter_spacing=1.8)
        tu.draw_recycle_badge(c.da, cx=lcx, cy=sy0 + 542, r=24, fg=(242, 206, 134, 255), code_num="", subtitle="CARTON")

    else:
        # VALENCIA GROVE — 100% Pure Squeezed California Orange Juice
        fcx = 128
        tu.draw_vertical_gradient(c.albedo, (0, sy0, 256, sy1), (255, 178, 30), (240, 106, 14))
        c.da.rectangle([0, sy0, 256, sy0 + 68], fill=accent1)
        tu.draw_centered(c.da, fcx, sy0 + 16, "CALIFORNIA GROWN", tu.font("avenir_bold", 14), accent2, letter_spacing=2.0)
        tu.draw_centered(c.da, fcx, sy0 + 38, "NEVER FROM CONCENTRATE", tu.font("avenir_bold", 14), (255, 252, 242, 255), letter_spacing=1.0)

        # Brand typography at top
        tu.draw_centered(c.da, fcx, sy0 + 88, "VALENCIA", tu.font("bodoni_bold", 38), (255, 252, 240, 255), letter_spacing=1.2)
        tu.draw_centered(c.da, fcx, sy0 + 134, "GROVE", tu.font("futura_bold", 38), dark_ink, letter_spacing=4.2)
        # Lush orchard orange & sliced orange illustration
        _draw_leaf(c.da, fcx - 18, sy0 + 228, 72, 32, -135, (24, 126, 52, 255), (126, 206, 104, 255))
        _draw_leaf(c.da, fcx + 12, sy0 + 224, 68, 28, -35, (28, 138, 58, 255), (134, 212, 108, 255))
        # Whole sunlit orange behind
        c.da.ellipse([fcx - 74, sy0 + 214, fcx + 42, sy0 + 330], fill=(246, 124, 14, 255), outline=(255, 206, 72, 255), width=3)
        c.da.ellipse([fcx - 54, sy0 + 232, fcx - 18, sy0 + 260], fill=(255, 198, 78, 255))
        # Sliced fresh orange wheel in foreground
        _draw_citrus_slice(c.da, fcx + 28, sy0 + 296, 66, (238, 104, 12, 255), (255, 168, 26, 255))

        # Crisp white/green banner for 100% ORANGE JUICE
        c.da.rounded_rectangle([16, sy0 + 382, 240, sy0 + 516], radius=18, fill=(255, 251, 240, 255), outline=accent1, width=4)
        tu.draw_centered(c.da, fcx, sy0 + 394, "100% PURE", tu.font("futura_bold", 24), accent1, letter_spacing=1.6)
        tu.draw_centered(c.da, fcx, sy0 + 428, "ORANGE JUICE", tu.font("futura_bold", 22), (226, 86, 12, 255), letter_spacing=0.6)
        tu.draw_centered(c.da, fcx, sy0 + 468, "NO PULP  •  COLD PRESSED", tu.font("avenir_bold", 14), dark_ink, letter_spacing=1.0)
        tu.draw_centered(c.da, fcx, sy0 + 490, "RICH IN VITAMIN C", tu.font("avenir_demi", 13), (186, 82, 12, 255))
        c.da.rectangle([0, sy1 - 56, 256, sy1], fill=accent1)
        tu.draw_centered(c.da, fcx, sy1 - 40, "1 L  (33.8 FL OZ)", tu.font("avenir_bold", 20), accent2, letter_spacing=1.8)

        # Panel 1 (RIGHT -X): Nutrition Facts
        tu.draw_vertical_gradient(c.albedo, (256, sy0, 512, sy1), (255, 246, 224), (252, 236, 204))
        tu.draw_nutrition_facts(
            c.da, x0=270, y0=sy0 + 24, w=228, h=350,
            serving="8 fl oz (240 mL)", calories="110",
            rows=[
                ("Total Fat 0g", "0%"),
                ("Sodium 0mg", "0%"),
                ("Total Carb. 26g", "9%"),
                ("Total Sugars 22g", ""),
                ("Incl. 0g Added", "0%"),
                ("Protein 2g", "4%"),
                ("Vitamin C 72mg", "80%"),
                ("Potassium 450mg", "10%"),
                ("Folate 45mcg", "10%"),
            ],
            bg=(255, 253, 248, 255), fg=dark_ink,
        )
        c.da.text((274, sy0 + 392), "INGREDIENTS:", font=tu.font("avenir_bold", 14), fill=dark_ink)
        for idx, ln in enumerate([
            "100% Pasteurized California",
            "Valencia Orange Juice.",
            "",
            "NO ADDED SUGAR.",
            "NO PRESERVATIVES.",
            "FLASH PASTEURIZED FOR",
            "FRESH-SQUEEZED FLAVOR.",
        ]):
            c.da.text((274, sy0 + 414 + idx * 22), ln, font=tu.font("avenir_med", 14), fill=(48, 62, 34, 255))

        # Panel 2 (BACK +Z): Orchard story + Barcode
        bcx = 640
        tu.draw_vertical_gradient(c.albedo, (512, sy0, 768, sy1), (255, 168, 26), (238, 102, 14))
        c.da.rectangle([512, sy0, 768, sy0 + 72], fill=accent1)
        tu.draw_centered(c.da, bcx, sy0 + 24, "SUN-KISSED GROVES", tu.font("futura_bold", 20), accent2, letter_spacing=1.6)
        c.da.rounded_rectangle([534, sy0 + 96, 746, sy0 + 382], radius=18, fill=(255, 250, 238, 255), outline=accent1, width=3)
        for idx, ln in enumerate([
            "Picked at peak sweetness",
            "in Central Valley orchards",
            "and squeezed within 24",
            "hours of harvest.",
            "",
            "One carton holds the",
            "juice of 14 fresh",
            "Valencia oranges.",
        ]):
            tu.draw_centered(c.da, bcx, sy0 + 118 + idx * 29, ln, tu.font("bask_reg", 19), dark_ink)
        tu.draw_barcode(c.da, x0=540, y0=sy0 + 422, w=200, h=116, code="0 78304 01001 5")
        tu.draw_centered(c.da, bcx, sy1 - 46, "KEEP CHILLED • BEST FRESH", tu.font("avenir_bold", 14), (255, 252, 240, 255))

        # Panel 3 (LEFT +X): Green orchard editorial panel
        lcx = 896
        c.da.rectangle([768, sy0, 1024, sy1], fill=accent1)
        _draw_citrus_slice(c.da, lcx, sy0 + 130, 68, (244, 118, 16, 255), (255, 178, 28, 255))
        for idx, word in enumerate(["100% PURE.", "SUN-RIPE.", "SQUEEZED", "FRESH."]):
            col = accent2 if idx in (0, 3) else (255, 252, 242, 255)
            tu.draw_centered(c.da, lcx, sy0 + 234 + idx * 62, word, tu.font("din_cond", 50), col, letter_spacing=2.0)
        tu.draw_centered(c.da, lcx, sy0 + 500, "VALENCIA GROVE CO.", tu.font("avenir_bold", 17), accent2, letter_spacing=2.0)
        tu.draw_centered(c.da, lcx, sy0 + 530, "CENTRAL VALLEY, CA", tu.font("avenir_med", 14), (222, 244, 224, 255), letter_spacing=1.6)

    # Subtle waxed paperboard fiber
    tu.add_paper_grain(c.height, c.ao, c.rough, (0, gr[1], W, sy1), seed=51 if is_oat else 52, amp_height=4.5, amp_rough=7.0)

    # --- Plastic twist spout collar & ribbed cap [0.02..0.46, 0.86..0.98] ---
    sp = uvl.px_box(uvl.CARTON_UV["spout_side"])
    c.fill_pbr((sp[0] - 10, sp[1] - 10, sp[2] + 10, sp[3] + 10), albedo=spout_col, ao=255, rough=48, metal=0)
    tu.add_vertical_flutes(c.height, c.ao, sp, flute_count=40, amp_height=62.0, ao_valley=188)

    st = uvl.px_box(uvl.CARTON_UV["spout_top"])
    c.fill_pbr((st[0] - 10, st[1] - 10, st[2] + 10, st[3] + 10), albedo=spout_col, ao=255, rough=46, metal=0)
    stx, sty = (st[0] + st[2]) * 0.5, (st[1] + st[3]) * 0.5
    strad = (st[2] - st[0]) * 0.44
    c.dh.ellipse([stx - strad, sty - strad, stx + strad, sty + strad], outline=170, width=4)

    bt = uvl.px_box(uvl.CARTON_UV["bottom"])
    c.fill_pbr((bt[0] - 10, bt[1] - 10, bt[2] + 10, bt[3] + 10), albedo=bg_main, ao=225, rough=128, metal=0)

    return c.save_set(OUT_DIR, sku, normal_strength=2.2)


# ==============================================================================
# 6. kombucha-480ml ("GOLDEN GATE BREW — Ginger Hibiscus")
# ==============================================================================

def gen_kombucha() -> dict[str, Path]:
    parch = (242, 229, 204, 255)
    hibiscus = (168, 28, 56, 255)
    turmeric = (212, 146, 36, 255)
    espresso = (46, 28, 20, 255)
    sage = (58, 96, 62, 255)

    c = tu.PBRCanvas(base_albedo=parch, base_ao=255, base_rough=178, base_metal=0)

    # --- Artisanal kraft botanical label [0..1, 0.03..0.47] ---
    lb = uvl.px_box(uvl.KOMBUCHA_UV["label"])
    x0, y0, x1, y1 = lb
    c.fill_pbr((0, 0, W, y1 + 14), albedo=parch, ao=255, rough=182, metal=0)
    tu.draw_vertical_gradient(c.albedo, (0, y0, W, y1), (246, 234, 210), (232, 214, 182))

    # Top & bottom botanical crimson & gold trim borders
    c.da.rectangle([0, y0, W, y0 + 20], fill=hibiscus)
    c.da.rectangle([0, y0 + 22, W, y0 + 28], fill=turmeric)
    c.da.rectangle([0, y1 - 28, W, y1 - 22], fill=turmeric)
    c.da.rectangle([0, y1 - 20, W, y1], fill=hibiscus)

    # Center botanical apothecary panel (u = 0.50 -> cx = 512)
    cx = 512
    c.da.rounded_rectangle([cx - 202, y0 + 42, cx + 202, y1 - 42], radius=18, fill=(248, 239, 220, 255), outline=espresso, width=4)
    c.da.rounded_rectangle([cx - 192, y0 + 52, cx + 192, y1 - 52], radius=12, outline=turmeric, width=2)

    # Illustrated hibiscus blossom & sage botanical leaves at top center
    hcy = y0 + 114
    _draw_leaf(c.da, cx - 32, hcy + 14, 58, 24, -152, sage, (148, 186, 134, 255))
    _draw_leaf(c.da, cx + 32, hcy + 14, 58, 24, -28, sage, (148, 186, 134, 255))
    # 5 velvety hibiscus petals
    for k in range(5):
        ang = math.radians(-90 + k * 72)
        px = cx + 24 * math.cos(ang)
        py = hcy + 24 * math.sin(ang)
        c.da.ellipse([px - 22, py - 22, px + 22, py + 22], fill=hibiscus, outline=(126, 16, 40, 255), width=2)
    c.da.ellipse([cx - 12, hcy - 12, cx + 12, hcy + 12], fill=(96, 14, 28, 255))
    c.da.line([(cx, hcy), (cx + 16, hcy - 22)], fill=turmeric, width=3)
    c.da.ellipse([cx + 12, hcy - 28, cx + 22, hcy - 18], fill=(244, 198, 68, 255))

    tu.draw_centered(c.da, cx, y0 + 162, "GOLDEN GATE BREW", tu.font("optima_bold", 31), espresso, letter_spacing=1.4)
    tu.draw_centered(c.da, cx, y0 + 208, "RAW ORGANIC KOMBUCHA", tu.font("avenir_bold", 17), sage, letter_spacing=3.0)
    # Hibiscus flavor banner
    c.da.rounded_rectangle([cx - 156, y0 + 238, cx + 156, y0 + 292], radius=10, fill=hibiscus)
    tu.draw_centered(c.da, cx, y0 + 248, "GINGER HIBISCUS", tu.font("bodoni_bold", 30), (255, 246, 228, 255), letter_spacing=1.8)
    tu.draw_centered(c.da, cx, y0 + 306, "LIVE PROBIOTICS  •  SMALL BATCH SF", tu.font("avenir_bold", 14), espresso, letter_spacing=1.8)
    tu.draw_centered(c.da, cx, y0 + 334, "UNPASTEURIZED  •  480 mL (16.2 FL OZ)", tu.font("avenir_demi", 14), (108, 68, 42, 255), letter_spacing=1.2)

    # Left panel: Brewing craft notes + CA CRV
    lx = 152
    tu.draw_centered(c.da, lx, y0 + 58, "WILD FERMENTED", tu.font("optima_bold", 20), hibiscus, letter_spacing=1.4)
    c.da.line([(68, y0 + 88), (236, y0 + 88)], fill=turmeric, width=2)
    for idx, ln in enumerate([
        "Slow-brewed in oak-aged",
        "vessels with organic green",
        "& black tea, cold-pressed",
        "Peruvian ginger root &",
        "whole hibiscus flowers.",
        "",
        "DO NOT SHAKE • KEEP COLD",
    ]):
        col = hibiscus if idx == 6 else espresso
        f = tu.font("avenir_bold", 13) if idx == 6 else tu.font("bask_reg", 16)
        tu.draw_centered(c.da, lx, y0 + 104 + idx * 25, ln, f, col)
    c.da.rounded_rectangle([54, y0 + 306, 250, y0 + 368], radius=8, fill=(236, 220, 192, 255), outline=espresso, width=2)
    tu.draw_centered(c.da, lx, y0 + 314, "CA CRV 5¢  •  APOTHECARY", tu.font("avenir_bold", 13), espresso)
    tu.draw_centered(c.da, lx, y0 + 338, "TRACE ALCOHOL < 0.5% ABV", tu.font("avenir_med", 11), (96, 56, 36, 255))

    # Right panel: Nutrition Facts + Barcode
    tu.draw_nutrition_facts(
        c.da, x0=748, y0=y0 + 46, w=232, h=226,
        serving="1 Bottle (480 mL)", calories="60",
        rows=[
            ("Total Fat 0g", "0%"),
            ("Sodium 10mg", "0%"),
            ("Total Carb. 14g", "5%"),
            ("Total Sugars 11g", ""),
            ("Protein 0g", ""),
            ("Organic Acids 95mg", ""),
        ],
        bg=(250, 243, 228, 255), fg=espresso,
    )
    tu.draw_barcode(c.da, x0=758, y0=y0 + 286, w=212, h=106, code="0 85219 00480 6", bg=(252, 246, 234, 255))
    tu.add_paper_grain(c.height, c.ao, c.rough, (0, y0, W, y1), seed=61, amp_height=15.0, amp_rough=16.0)

    # --- Matte Black Ribbed Phenolic Cap Side [0..1, 0.51..0.68] ---
    cs = uvl.px_box(uvl.KOMBUCHA_UV["cap_side"])
    c.fill_pbr((0, cs[1] - 10, W, cs[3] + 10), albedo=(30, 30, 34, 255), ao=255, rough=116, metal=0)
    tu.add_vertical_flutes(c.height, c.ao, cs, flute_count=68, amp_height=72.0, ao_valley=175)

    # --- Matte Black Cap Top [0.04..0.28, 0.72..0.96] ---
    ct = uvl.px_box(uvl.KOMBUCHA_UV["cap_top"])
    c.fill_pbr((ct[0] - 12, ct[1] - 12, ct[2] + 12, ct[3] + 12), albedo=(30, 30, 34, 255), ao=255, rough=112, metal=0)
    tcx, tcy = (ct[0] + ct[2]) * 0.5, (ct[1] + ct[3]) * 0.5
    tr = (ct[2] - ct[0]) * 0.45
    c.da.ellipse([tcx - tr * 0.85, tcy - tr * 0.85, tcx + tr * 0.85, tcy + tr * 0.85], outline=turmeric, width=4)
    tu.draw_centered(c.da, tcx, tcy - 18, "GG", tu.font("optima_bold", 38), turmeric)
    tu.draw_centered(c.da, tcx, tcy + 26, "RAW BREW", tu.font("avenir_bold", 14), (218, 198, 154, 255), letter_spacing=1.5)

    # --- Chilled Amber Glass Condensation Patch [0.35..0.98, 0.71..0.98] ---
    # Glossy deep-amber apothecary glass (rough=11 -> ~0.04, zero cloudy haze!)
    gd = uvl.px_box(uvl.KOMBUCHA_UV["glass_drops"])
    c.fill_pbr((gd[0] - 12, gd[1] - 12, gd[2] + 12, gd[3] + 12), albedo=(255, 255, 255, 255), ao=255, rough=11, metal=0, height=128)
    tu.add_condensation_droplets(
        c.height, c.rough, c.ao, gd,
        count=135, seed=607, min_r=1.3, max_r=4.4, droplet_height=52, droplet_rough=6, chill_haze_rough=None,
        aspect_x=1.70,
    )

    return c.save_set(OUT_DIR, "kombucha-480ml", normal_strength=2.5)


# ==============================================================================
# 7. yogurt-cup ("SONOMA CREAMERY — Strained Greek Yogurt — Honey Vanilla")
# ==============================================================================

def gen_yogurt_cup() -> dict[str, Path]:
    cobalt = (22, 74, 152, 255)
    deep_blue = (14, 48, 108, 255)
    honey = (232, 168, 34, 255)
    cream = (252, 250, 245, 255)

    c = tu.PBRCanvas(base_albedo=cream, base_ao=255, base_rough=60, base_metal=0)

    # --- Wraparound Tapered Cup Wall [0..1, 0.03..0.37] ---
    wb = uvl.px_box(uvl.YOGURT_UV["wall"])
    x0, y0, x1, y1 = wb
    wh = y1 - y0
    c.fill_pbr((0, 0, W, y1 + 14), albedo=cream, ao=255, rough=58, metal=0)
    # Upper coastal cobalt wave sweeping seamlessly around tub
    wave_top = [(0, y0)]
    for i in range(65):
        t = i / 64.0
        wy = y0 + wh * 0.42 + 18.0 * math.cos(t * 2.0 * math.pi)
        wave_top.append((t * W, wy))
    wave_top.append((W, y0))
    c.da.polygon(wave_top, fill=cobalt)
    # Golden honey trim ribbon along wave edge
    ribbon = [(i / 64.0 * W, y0 + wh * 0.42 + 18.0 * math.cos(i / 64.0 * 2.0 * math.pi)) for i in range(65)]
    c.da.line(ribbon, fill=honey, width=7)
    # Bottom cobalt band
    c.da.rectangle([0, y1 - 24, W, y1], fill=deep_blue)

    # Front Hero Design at u = 0.50 (cx = 512)
    cx = 512
    tu.draw_centered(c.da, cx, y0 + 18, "SONOMA CREAMERY", tu.font("optima_bold", 34), (255, 253, 248, 255), letter_spacing=3.4)
    tu.draw_centered(c.da, cx, y0 + 62, "STRAINED GREEK YOGURT", tu.font("avenir_bold", 21), (255, 224, 128, 255), letter_spacing=3.0)

    # Golden honeycomb hexagon motif neatly clear on left/right of front flavor title
    for hx, hy in [(cx - 178, y0 + 196), (cx - 160, y0 + 210), (cx - 178, y0 + 224), (cx + 178, y0 + 196), (cx + 160, y0 + 210), (cx + 178, y0 + 224)]:
        pts = [(hx + 11 * math.cos(math.radians(a)), hy + 11 * math.sin(math.radians(a))) for a in range(0, 360, 60)]
        c.da.polygon(pts, fill=honey, outline=(188, 122, 16, 255))

    tu.draw_centered(c.da, cx, y0 + 178, "HONEY VANILLA", tu.font("bodoni_bold", 40), deep_blue, letter_spacing=1.6)
    tu.draw_centered(c.da, cx, y0 + 234, "WHOLE MILK  •  WILDFLOWER HONEY", tu.font("avenir_bold", 14), (96, 114, 140, 255), letter_spacing=1.4)
    # Protein callout pill
    c.da.rounded_rectangle([cx - 134, y0 + 266, cx + 134, y0 + 306], radius=16, fill=cobalt)
    tu.draw_centered(c.da, cx, y0 + 275, "15g PROTEIN   •   5.3 OZ (150g)", tu.font("avenir_bold", 14), (255, 252, 244, 255), letter_spacing=0.8)
    tu.draw_centered(c.da, cx, y1 - 20, "LIVE & ACTIVE PROBIOTIC CULTURES  •  GRADE A", tu.font("avenir_bold", 12), (222, 236, 252, 255), letter_spacing=1.5)

    # Left panel: Cultures & Ingredients
    lx = 152
    tu.draw_centered(c.da, lx, y0 + 36, "THICK & VELVETY", tu.font("avenir_bold", 18), (255, 248, 232, 255), letter_spacing=1.4)
    tu.draw_centered(c.da, lx, y0 + 66, "TRIPLE STRAINED", tu.font("avenir_bold", 15), (255, 224, 128, 255), letter_spacing=1.8)
    for idx, ln in enumerate([
        "Cultured Grade A Organic",
        "Milk, California Wildflower",
        "Honey, Vanilla Bean Paste,",
        "Live Probiotic Cultures.",
    ]):
        tu.draw_centered(c.da, lx, y0 + 176 + idx * 24, ln, tu.font("avenir_med", 14), deep_blue)
    tu.draw_recycle_badge(c.da, cx=152, cy=y0 + 292, r=18, fg=cobalt, code_num="5", subtitle="PP")

    # Right panel: Compact Nutrition Facts + Barcode
    tu.draw_nutrition_facts(
        c.da, x0=716, y0=y0 + 22, w=158, h=296,
        serving="1 Cup (150g)", calories="160",
        rows=[
            ("Total Fat 4.5g", "6%"),
            ("Sat. Fat 3g", "15%"),
            ("Sodium 55mg", "2%"),
            ("Total Carb. 15g", "5%"),
            ("Sugars 12g", ""),
            ("Protein 15g", "30%"),
            ("Calcium 180mg", "15%"),
        ],
    )
    tu.draw_barcode(c.da, x0=882, y0=y0 + 176, w=128, h=138, code="0 74911 00150 4")

    # --- Crimped Metallic Foil Peel-Off Lid [0.03..0.57, 0.42..0.96] ---
    fl = uvl.px_box(uvl.YOGURT_UV["foil_lid"])
    fcx, fcy = (fl[0] + fl[2]) * 0.5, (fl[1] + fl[3]) * 0.5
    fr = (fl[2] - fl[0]) * 0.49
    # Metallic aluminum foil base across entire lid island (with bleed)
    c.fill_pbr((fl[0] - 14, fl[1] - 14, fl[2] + 14, fl[3] + 14), albedo=(216, 222, 230, 255), ao=255, rough=48, metal=220)
    tu.add_radial_brush_metal(c.albedo, c.height, c.rough, fcx, fcy, fr, base_rgb=(218, 224, 232), base_rough=46, seed=77)
    # Crimped metallic perimeter ring
    tu.add_radial_crimp(c.height, c.ao, fcx, fcy, fr * 0.84, fr * 1.02, crimp_count=64, amp_height=62.0, ao_valley=188)

    # Printed lid graphic inside crimped metallic aluminum rim
    # Metallic cobalt printed outer circle (semi-metallic foil ink sheen!)
    r_print = fr * 0.83
    c.da.ellipse([fcx - r_print, fcy - r_print, fcx + r_print, fcy + r_print], fill=cobalt, outline=honey, width=7)
    c.dm.ellipse([fcx - r_print, fcy - r_print, fcx + r_print, fcy + r_print], fill=95, outline=208, width=7)
    c.dr.ellipse([fcx - r_print, fcy - r_print, fcx + r_print, fcy + r_print], fill=68, outline=48, width=7)

    # Creamy center medallion
    r_mid = fr * 0.62
    c.da.ellipse([fcx - r_mid, fcy - r_mid, fcx + r_mid, fcy + r_mid], fill=cream, outline=honey, width=5)
    c.dm.ellipse([fcx - r_mid, fcy - r_mid, fcx + r_mid, fcy + r_mid], fill=28, outline=208, width=5)
    tu.draw_centered(c.da, fcx, fcy - 102, "SONOMA CREAMERY", tu.font("optima_bold", 20), deep_blue, letter_spacing=1.6)
    c.da.line([(fcx - 98, fcy - 70), (fcx + 98, fcy - 70)], fill=honey, width=4)
    tu.draw_centered(c.da, fcx, fcy - 54, "GREEK", tu.font("futura_bold", 48), cobalt, letter_spacing=4.5)
    tu.draw_centered(c.da, fcx, fcy + 4, "YOGURT", tu.font("futura_bold", 34), deep_blue, letter_spacing=5.5)
    c.da.rounded_rectangle([fcx - 108, fcy + 56, fcx + 108, fcy + 98], radius=14, fill=honey)
    tu.draw_centered(c.da, fcx, fcy + 65, "HONEY VANILLA", tu.font("avenir_bold", 20), (255, 253, 246, 255), letter_spacing=1.4)
    tu.draw_centered(c.da, fcx, fcy + 114, "15g PROTEIN  •  150g", tu.font("avenir_bold", 15), deep_blue)
    # "PEEL" indicator near rim
    # (the arrows are drawn: Overpass has no U+25B2)
    peel_y = fcy + fr * 0.72
    peel_f = tu.font("avenir_bold", 14)
    peel_col = (255, 232, 146, 255)
    tu.draw_centered(c.da, fcx, peel_y, "PEEL HERE", peel_f, peel_col, letter_spacing=1.6)
    peel_half = (c.da.textlength("PEEL HERE", font=peel_f) + 1.6 * 8) * 0.5
    for side in (-1.0, 1.0):
        ax = fcx + side * (peel_half + 13)
        c.da.polygon([(ax - 5, peel_y + 12), (ax + 5, peel_y + 12), (ax, peel_y + 3)], fill=peel_col)

    # --- Molded White Lip & Foil Underside [0.62..0.97, 0.42..0.68] ---
    lw = uvl.px_box(uvl.YOGURT_UV["lip_white"])
    c.fill_pbr((lw[0] - 12, lw[1] - 12, lw[2] + 12, lw[3] + 12), albedo=(250, 249, 246, 255), ao=255, rough=52, metal=0)

    # --- Cup Base [0.62..0.97, 0.72..0.96] ---
    cb = uvl.px_box(uvl.YOGURT_UV["cup_base"])
    c.fill_pbr((cb[0] - 12, cb[1] - 12, cb[2] + 12, cb[3] + 12), albedo=(246, 245, 242, 255), ao=238, rough=64, metal=0)

    return c.save_set(OUT_DIR, "yogurt-cup", normal_strength=2.4)


def main() -> None:
    generators = [
        ("water-bottle-500ml", gen_water_bottle),
        ("sparkling-glass-750ml", gen_sparkling_glass),
        ("soda-can-citrus", lambda: gen_soda_can("soda-can-citrus")),
        ("soda-can-cola", lambda: gen_soda_can("soda-can-cola")),
        ("soda-can-berry", lambda: gen_soda_can("soda-can-berry")),
        ("milk-jug-halfgal", gen_milk_jug),
        ("oat-carton-original", lambda: gen_carton("oat-carton-original")),
        ("oj-carton-fresh", lambda: gen_carton("oj-carton-fresh")),
        ("kombucha-480ml", gen_kombucha),
        ("yogurt-cup", gen_yogurt_cup),
    ]
    for name, fn in generators:
        tu.FONT_WEIGHTS_USED.clear()
        paths = fn()
        sizes = {k: p.stat().st_size for k, p in paths.items()}
        weights = ",".join(w for w in tu.mf.WEIGHTS if w in tu.FONT_WEIGHTS_USED)
        print(
            f"[textures] {name}: albedo={sizes['albedo']}B normal={sizes['normal']}B orm={sizes['orm']}B "
            f"overpass={weights}"
        )


if __name__ == "__main__":
    main()
