#!/usr/bin/env python3
"""High-DPI (1024x1024 -> 512x512 LANCZOS) PBR texture generators for:
  5. Specialty Coffee Bags (3 SKUs):
       - coffee-mission  ("NOE VALLEY ROASTERS" — Mission Espresso)
       - coffee-fog-city ("FOG CITY ESPRESSO"   — Velvet House Roast)
       - coffee-pacific  ("PACIFIC COAST BLEND" — Coastal Single Origin)
  7. Pillow Foil Snack Chip Bags (2 SKUs):
       - chips-sea-salt  ("HALF MOON BAY KETTLE CHIPS")
       - chips-tortilla  ("MISSION STONE-GROUND TORTILLA CHIPS")
"""

from __future__ import annotations

import math
import random
from typing import Any

from PIL import Image, ImageDraw, ImageFilter

from pantry_layouts import COFFEE_UV, SNACK_UV
import tex_common as tc


# ==============================================================================
# 5. SPECIALTY COFFEE BAGS (3 SKUs)
# ==============================================================================

COFFEE_CONFIGS: dict[str, dict[str, Any]] = {
    "coffee-mission": {
        "brand_1": "NOE VALLEY",
        "brand_2": "ROASTERS",
        "blend": "MISSION ESPRESSO",
        "roast": "DARK ROAST • WHOLE BEAN",
        "roast_level": 5,
        "notes": "DARK CHOCOLATE • CARAMEL • ROASTED ALMOND",
        "net_wt": "NET WT 12 OZ (340g)",
        # Exact #CEB28C warm natural kraft matching target-04 DSLR shelf (holds crisp cream label contrast under LEDs!)
        "bg": (206, 178, 140),
        "bg_dark": (184, 154, 116),
        # Crisp high-contrast off-white cream editorial label card on warm kraft!
        "card_bg": (245, 239, 226),
        "card_border": (176, 154, 122),
        "accent": (46, 52, 48),
        "accent_text": (248, 243, 232),
        "gold": (152, 108, 44),
        "text_card": (32, 28, 24),
        "text_body": (48, 36, 24),
        "valve_col": (162, 138, 104),
        "emblem": "beans",
        "barcode": "0 74821 50111 3",
        "story": [
            "Small-batch drum roasted on 24th",
            "Street in San Francisco's Noe Valley.",
            "Rich syrupy crema balanced for bold",
            "espresso & morning pour-over.",
        ],
        "seed": 1101,
    },
    "coffee-fog-city": {
        "brand_1": "FOG CITY",
        "brand_2": "ESPRESSO",
        "blend": "GOLDEN GATE VELVET",
        "roast": "MEDIUM-DARK • WHOLE BEAN",
        "roast_level": 4,
        "notes": "VELVET COCOA • TOASTED HAZELNUT • BROWN SUGAR",
        "net_wt": "NET WT 12 OZ (340g)",
        # Exact #234B45 deep matte forest-teal matching target-04 DSLR shelf!
        "bg": (35, 75, 69),
        "bg_dark": (24, 56, 51),
        # High-contrast warm cream editorial label card popping off deep forest-teal!
        "card_bg": (238, 226, 200),
        "card_border": (184, 148, 86),
        "accent": (30, 56, 52),
        "accent_text": (246, 238, 218),
        "gold": (168, 112, 42),
        "text_card": (24, 42, 38),
        "text_body": (228, 222, 208),
        "valve_col": (28, 54, 48),
        "emblem": "bridge",
        "barcode": "0 74821 50126 7",
        "story": [
            "Crafted for chilly San Francisco",
            "mornings when the marine layer rolls",
            "in. Direct-trade Central American &",
            "Sumatra beans roasted to silk.",
        ],
        "seed": 1102,
    },
    "coffee-pacific": {
        "brand_1": "PACIFIC COAST",
        "brand_2": "BLEND",
        "blend": "COASTAL BRIGHT",
        "roast": "MEDIUM ROAST • WHOLE BEAN",
        "roast_level": 3,
        "notes": "MEYER LEMON • WILD HONEY • MILK CHOCOLATE",
        "net_wt": "NET WT 12 OZ (340g)",
        "bg": (242, 234, 218),
        "bg_dark": (226, 216, 196),
        "card_bg": (26, 62, 108),
        "card_border": (228, 182, 86),
        "accent": (214, 134, 34),
        "accent_text": (255, 250, 238),
        "gold": (242, 194, 82),
        "text_card": (252, 248, 238),
        "text_body": (26, 48, 82),
        "valve_col": (214, 204, 184),
        "emblem": "wave",
        "barcode": "0 74821 50134 2",
        "story": [
            "Washed high-elevation Ethiopian &",
            "Colombian lots roasted light-medium",
            "near Ocean Beach for sparkling",
            "citrus aromatics and sweet finish.",
        ],
        "seed": 1103,
    },
}


def _add_coffee_paper_creases(
    height: Image.Image,
    ao: Image.Image,
    rough: Image.Image,
    box: tuple[int, int, int, int],
    seed: int,
) -> None:
    """Paint natural tactile kraft paper-fold & pillow creases radiating from top & bottom
    pouch corners into height, AO, and subtle paper-fiber roughness variation (0.58..0.78)."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    rng = random.Random(seed + 313)

    h_ov = Image.new("L", (w, h), 128)
    ao_ov = Image.new("L", (w, h), 255)
    r_ov = Image.new("L", (w, h), 174)  # ~0.68 base matte kraft roughness
    dh = ImageDraw.Draw(h_ov)
    dao = ImageDraw.Draw(ao_ov)
    dr = ImageDraw.Draw(r_ov)

    # Diagonal upper shoulder pillow fold creases (catch soft under-shelf LED light just like target-04!)
    top_creases = [
        ((int(w * 0.04), int(h * 0.03)), (int(w * 0.28), int(h * 0.22)), 162, 18, 224),
        ((int(w * 0.96), int(h * 0.03)), (int(w * 0.72), int(h * 0.22)), 160, 18, 224),
        ((int(w * 0.14), int(h * 0.01)), (int(w * 0.36), int(h * 0.14)), 98, 12, 230),
        ((int(w * 0.86), int(h * 0.01)), (int(w * 0.64), int(h * 0.14)), 98, 12, 230),
        # Soft horizontal upper-shoulder tension pillow ridge across top third
        ((int(w * 0.08), int(h * 0.08)), (int(w * 0.92), int(h * 0.08)), 156, 22, 248),
        # Subtle lower corner pinch creases near flat stand-up base
        ((int(w * 0.03), int(h * 0.94)), (int(w * 0.20), int(h * 0.82)), 100, 12, 218),
        ((int(w * 0.97), int(h * 0.94)), (int(w * 0.80), int(h * 0.82)), 100, 12, 218),
    ]
    for p0, p1, hv, wid, aov in top_creases:
        dh.line((p0, p1), fill=hv, width=wid)
        dao.line((p0, p1), fill=aov, width=max(6, wid - 2))
        # Burnished slightly smoother paper sheen along raised fold ridges (`rough ~0.58`)!
        if hv > 132:
            dr.line((p0, p1), fill=148, width=wid + 4)

    # Subtle organic paper-fiber roughness patches (`rough 0.58..0.78` -> `148..199`)
    for _ in range(90):
        px = rng.randrange(w)
        py = rng.randrange(h)
        rx = rng.randint(14, 46)
        ry = rng.randint(10, 34)
        dr.ellipse((px - rx, py - ry, px + rx, py + ry), fill=rng.randint(150, 198))
        dh.ellipse((px - rx, py - ry, px + rx, py + ry), fill=rng.randint(120, 136))

    h_ov = h_ov.filter(ImageFilter.GaussianBlur(radius=6.0))
    ao_ov = ao_ov.filter(ImageFilter.GaussianBlur(radius=5.5))
    r_ov = r_ov.filter(ImageFilter.GaussianBlur(radius=6.0))

    # Blend crease relief smoothly over existing kraft fiber grain
    cur_h = height.crop(box)
    height.paste(Image.blend(cur_h, h_ov, 0.58), (x0, y0))
    cur_ao = ao.crop(box)
    ao.paste(Image.blend(cur_ao, ao_ov, 0.55), (x0, y0))
    rough.paste(r_ov, (x0, y0))


def _draw_coffee_emblem(draw: ImageDraw.ImageDraw, cx: int, cy: int, kind: str, fg: tuple[int, int, int], accent: tuple[int, int, int]) -> None:
    """Draw a clean geometric SF specialty coffee roaster crest."""
    draw.ellipse((cx - 56, cy - 56, cx + 56, cy + 56), outline=fg + (255,), width=4)
    draw.ellipse((cx - 48, cy - 48, cx + 48, cy + 48), outline=accent + (255,), width=2)
    if kind == "beans":
        # Stylized roasted coffee beans pair
        for dx, dy in [(-14, 0), (14, 0)]:
            draw.ellipse((cx + dx - 16, cy + dy - 26, cx + dx + 16, cy + dy + 26), fill=accent + (255,), outline=fg + (255,), width=3)
            draw.arc((cx + dx - 8, cy + dy - 22, cx + dx + 12, cy + dy + 22), start=110, end=250, fill=(40, 22, 14, 255), width=3)
    elif kind == "bridge":
        # Iconic twin-tower SF suspension arch silhouette over fog lines
        draw.line((cx - 38, cy + 16, cx + 38, cy + 16), fill=fg + (255,), width=4)
        for tx in (-18, 18):
            draw.rectangle((cx + tx - 4, cy - 28, cx + tx + 4, cy + 28), fill=accent + (255,))
        draw.arc((cx - 18, cy - 24, cx + 18, cy + 16), start=0, end=180, fill=fg + (255,), width=3)
        draw.line((cx - 40, cy + 6, cx - 18, cy - 26), fill=fg + (255,), width=2)
        draw.line((cx + 18, cy - 26, cx + 40, cy + 6), fill=fg + (255,), width=2)
    else:
        # Pacific sun & ocean wave crest
        draw.pieslice((cx - 28, cy - 30, cx + 28, cy + 24), start=180, end=360, fill=accent + (255,))
        for wy in (4, 16, 28):
            draw.arc((cx - 36, cy + wy - 10, cx - 4, cy + wy + 6), start=180, end=360, fill=fg + (255,), width=3)
            draw.arc((cx - 4, cy + wy - 10, cx + 28, cy + wy + 6), start=0, end=180, fill=fg + (255,), width=3)


def generate_coffee_textures(sku: str) -> dict[str, dict[str, Any]]:
    """Build 512x512 albedo, normal, and ORM maps for one gusseted SF coffee pouch."""
    cfg = COFFEE_CONFIGS[sku]
    # Matte kraft paper fiber roughness in 0.58..0.78 (`148..199`), base ~176 (0.69)
    albedo, height, ao, rough, metal = tc.make_blank_pbr(base_rough=176, base_metal=0, base_ao=248, base_height=128)
    albedo.paste(cfg["bg"] + (255,), (0, 0, tc.TEX_HI, tc.TEX_HI))
    kraft_h, kraft_flecks = tc.make_kraft_fiber_grain(tc.TEX_HI, cfg["seed"])
    height = Image.blend(height, kraft_h, 0.72)

    da = ImageDraw.Draw(albedo)
    dh = ImageDraw.Draw(height)
    dao = ImageDraw.Draw(ao)
    dr = ImageDraw.Draw(rough)
    dm = ImageDraw.Draw(metal)

    # ---------------- FRONT PANEL (-Z) ----------------
    fx0, fy0, fx1, fy1 = COFFEE_UV["front"]
    fw, fh = fx1 - fx0, fy1 - fy0
    fcx = (fx0 + fx1) // 2
    tc.draw_vgrad(albedo, (fx0 - 6, fy0 - 6, fx1 + 6, fy1 + 6), cfg["bg"], cfg["bg_dark"])
    # Sculpted tactile diagonal shoulder & corner paper-fold creases into normal/AO/roughness!
    _add_coffee_paper_creases(height, ao, rough, COFFEE_UV["front"], cfg["seed"])
    dh = ImageDraw.Draw(height)
    dao = ImageDraw.Draw(ao)
    dr = ImageDraw.Draw(rough)

    # Leave upper ~96 px clean creased kraft headroom around the 3D degassing valve!
    tc.draw_text_tracked(da, fcx, fy0 + 28, "DIRECT TRADE  •  SAN FRANCISCO", tc.get_font("avenir_demi", 13), cfg["text_body"] + (255,), tracking=1.6)

    # Hero Specialty Roaster Printed Label Card adhered cleanly onto kraft pouch
    card = (fx0 + 26, fy0 + 132, fx1 - 26, fy1 - 88)
    da.rounded_rectangle(card, radius=10, fill=cfg["card_bg"] + (255,), outline=cfg["card_border"] + (255,), width=3)
    # Raised uncoated paper sticker edge normal + tactile satin-matte label roughness (`G=156` ~0.61)
    dh.rounded_rectangle(card, radius=10, outline=150, width=4)
    dr.rounded_rectangle(card, radius=10, fill=156)
    dao.rounded_rectangle((card[0] - 3, card[1] - 3, card[2] + 3, card[3] + 3), radius=12, outline=202, width=4)

    # Roaster Brand Header
    f_b1 = tc.fit_font("rockwell_bold", cfg["brand_1"], fw - 76, 42)
    tc.draw_text_centered(da, fcx, card[1] + 46, cfg["brand_1"], f_b1, cfg["text_card"] + (255,))
    f_b2 = tc.fit_font("copperplate_bold", cfg["brand_2"], fw - 88, 28)
    tc.draw_text_tracked(da, fcx, card[1] + 86, cfg["brand_2"], f_b2, cfg["gold"] + (255,), tracking=3.2)

    # Custom SF Roaster Crest Emblem
    _draw_coffee_emblem(da, fcx, card[1] + 174, cfg["emblem"], cfg["gold"], cfg["accent"])

    # Blend Name Banner
    ban_y0, ban_y1 = card[1] + 248, card[1] + 302
    da.rectangle((card[0] + 16, ban_y0, card[2] - 16, ban_y1), fill=cfg["accent"] + (255,))
    tc.draw_text_centered(da, fcx, (ban_y0 + ban_y1) // 2, cfg["blend"], tc.fit_font("din_cond", cfg["blend"], fw - 96, 34), cfg["accent_text"] + (255,))

    # Roast level & tasting notes
    tc.draw_text_tracked(da, fcx, ban_y1 + 26, cfg["roast"], tc.get_font("avenir_bold", 14), cfg["gold"] + (255,), tracking=1.3)
    # 5-dot Roast Intensity Meter
    for i in range(5):
        dx = fcx - 56 + i * 28
        dy = ban_y1 + 52
        filled = (i < cfg["roast_level"])
        da.ellipse((dx - 7, dy - 7, dx + 7, dy + 7), fill=cfg["gold"] + (255,) if filled else cfg["card_bg"] + (255,), outline=cfg["gold"] + (255,), width=2)

    # Tasting notes wrapped cleanly into 2 lines
    parts = [p.strip() for p in cfg["notes"].split("•")]
    tc.draw_text_centered(da, fcx, ban_y1 + 84, "  •  ".join(parts[:2]), tc.fit_font("avenir_demi", "  •  ".join(parts[:2]), fw - 84, 14), cfg["text_card"] + (255,))
    if len(parts) > 2:
        tc.draw_text_centered(da, fcx, ban_y1 + 106, parts[2], tc.get_font("avenir_demi", 14), cfg["text_card"] + (255,))

    tc.draw_text_centered(da, fcx, card[3] - 20, "ROASTED WEEKLY IN SAN FRANCISCO", tc.get_font("avenir_bold", 12), cfg["gold"] + (255,))
    # Clean bottom kraft typography matching target-04 ("WHOLE BEAN • NET WT 12 OZ")
    tc.draw_text_centered(da, fcx, fy1 - 56, "WHOLE BEAN", tc.get_font("copperplate_bold", 16), cfg["text_body"] + (255,))
    tc.draw_text_centered(da, fcx, fy1 - 28, cfg["net_wt"], tc.get_font("helv_bold", 19), cfg["text_body"] + (255,))

    # ---------------- SIDE GUSSETS (Right & Left with vertical fold crease!) ----------------
    for key, title in (("right_gusset", "ROAST PROFILE"), ("left_gusset", "ORIGIN & BREW")):
        gx0, gy0, gx1, gy1 = COFFEE_UV[key]
        gcx = (gx0 + gx1) // 2
        tc.draw_vgrad(albedo, (gx0 - 4, gy0 - 4, gx1 + 4, gy1 + 4), cfg["bg"], cfg["bg_dark"])
        _add_coffee_paper_creases(height, ao, rough, COFFEE_UV[key], cfg["seed"] + (11 if key == "right_gusset" else 23))
        dh = ImageDraw.Draw(height)
        dao = ImageDraw.Draw(ao)
        dr = ImageDraw.Draw(rough)
        # Vertical pinched gusset center fold crease shadow + normal valley!
        dh.line((gcx, gy0, gcx, gy1), fill=78, width=10)
        dao.line((gcx, gy0, gcx, gy1), fill=152, width=12)
        da.rectangle((gx0 + 10, gy0 + 120, gx1 - 10, gy0 + 168), fill=cfg["accent"] + (255,))
        tc.draw_text_centered(da, gcx, gy0 + 144, title, tc.fit_font("din_cond", title, gx1 - gx0 - 24, 18), cfg["accent_text"] + (255,))
        lines = ["SMALL BATCH", "100% ARABICA", "FAIR TRADE", "CERTIFIED", "SF BAY AREA"] if key == "right_gusset" else ["POUR OVER", "ESPRESSO", "FRENCH PRESS", "DRIP BREW", "WHOLE BEAN"]
        for i, ln in enumerate(lines):
            tc.draw_text_centered(da, gcx, gy0 + 230 + i * 54, ln, tc.fit_font("avenir_bold", ln, gx1 - gx0 - 20, 14), cfg["text_body"] + (255,))

    # ---------------- BACK PANEL (+Z): STORY + BARCODE ----------------
    bx0, by0, bx1, by1 = COFFEE_UV["back"]
    bw = bx1 - bx0
    bcx = (bx0 + bx1) // 2
    tc.draw_vgrad(albedo, (bx0 - 4, by0 - 4, bx1 + 4, by1 + 4), cfg["bg"], cfg["bg_dark"])
    _add_coffee_paper_creases(height, ao, rough, COFFEE_UV["back"], cfg["seed"] + 47)
    dh = ImageDraw.Draw(height)
    dao = ImageDraw.Draw(ao)
    dr = ImageDraw.Draw(rough)
    da.rounded_rectangle((bx0 + 22, by0 + 48, bx1 - 22, by0 + 410), radius=12, fill=(250, 246, 238, 245), outline=cfg["accent"] + (255,), width=3)
    tc.draw_text_centered(da, bcx, by0 + 92, f"{cfg['brand_1']} {cfg['brand_2']}", tc.fit_font("rockwell_bold", f"{cfg['brand_1']} {cfg['brand_2']}", bw - 64, 24), (32, 30, 28, 255))
    da.line((bcx - 95, by0 + 114, bcx + 95, by0 + 114), fill=cfg["gold"] + (255,), width=3)
    for i, sl in enumerate(cfg["story"]):
        tc.draw_text_centered(da, bcx, by0 + 150 + i * 32, sl, tc.get_font("georgia_reg", 17), (44, 42, 38, 255))
    # Brew ratio box
    da.rectangle((bx0 + 42, by0 + 292, bx1 - 42, by0 + 382), fill=cfg["accent"] + (255,))
    tc.draw_text_centered(da, bcx, by0 + 318, "RECOMMENDED BREW RATIO", tc.get_font("din_cond", 18), (238, 202, 124, 255))
    tc.draw_text_centered(da, bcx, by0 + 352, "2 TBSP (18g) PER 10 OZ FILTERED WATER", tc.get_font("avenir_demi", 13), cfg["accent_text"] + (255,))
    # Roast date stamp + UPC barcode
    da.rounded_rectangle((bx0 + 30, by0 + 436, bx1 - 30, by0 + 484), radius=6, fill=cfg["accent"] + (255,))
    tc.draw_text_centered(da, bcx, by0 + 460, "ROASTED ON: NOV 2026  •  LOT SF-415", tc.get_font("din_alt", 16), (238, 202, 124, 255))
    tc.draw_barcode(da, (bx0 + 62, by1 - 144, bx1 - 62, by1 - 38), digits=cfg["barcode"])

    # ---------------- HEAT-SEALED CRIMPED TOP FIN + BOTTOM + DEGASSING VALVE ----------------
    fx0_t, fy0_t, fx1_t, fy1_t = COFFEE_UV["top_fin"]
    tc.draw_vgrad(albedo, (fx0_t - 4, fy0_t - 4, fx1_t + 4, fy1_t + 4), cfg["bg_dark"], cfg["bg"])
    # Vertical heat-seal crimp grooves!
    for x in range(fx0_t, fx1_t, 8):
        dh.line((x, fy0_t, x, fy1_t), fill=168, width=3)
        dh.line((x + 4, fy0_t, x + 4, fy1_t), fill=90, width=3)
        dao.line((x + 4, fy0_t, x + 4, fy1_t), fill=198, width=3)
    da.line((fx0_t, fy1_t - 18, fx1_t, fy1_t - 18), fill=cfg["gold"] + (255,), width=3)
    tc.draw_text_centered(da, (fx0_t + fx1_t) // 2, (fy0_t + fy1_t) // 2 - 8, "-- TEAR HERE TO OPEN  •  RESEALABLE ZIPPER --", tc.get_font("avenir_bold", 16), cfg["text_body"] + (255,))

    # Bottom gusset base
    bmx0, bmy0, bmx1, bmy1 = COFFEE_UV["bottom"]
    da.rectangle((bmx0 - 6, bmy0 - 6, bmx1 + 6, bmy1 + 6), fill=cfg["bg_dark"] + (255,))
    dh.line((bmx0, (bmy0 + bmy1) // 2, bmx1, (bmy0 + bmy1) // 2), fill=94, width=6)

    # Circular one-way plastic degassing valve button!
    vx, vy, vr = COFFEE_UV["valve"]
    da.ellipse((vx - vr - 6, vy - vr - 6, vx + vr + 6, vy + vr + 6), fill=cfg["valve_col"] + (255,))
    dr.ellipse((vx - vr - 6, vy - vr - 6, vx + vr + 6, vy + vr + 6), fill=72)  # Smooth satin-gloss polymer valve!
    dh.ellipse((vx - vr + 14, vy - vr + 14, vx + vr - 14, vy + vr - 14), outline=90, width=10)
    dao.ellipse((vx - vr + 14, vy - vr + 14, vx + vr - 14, vy + vr - 14), outline=170, width=10)
    da.ellipse((vx - vr + 20, vy - vr + 20, vx + vr - 20, vy + vr - 20), outline=(120, 114, 108, 255), width=3)
    # 4 iconic micro degassing vent pinholes in a cross pattern
    for dx, dy in [(-24, 0), (24, 0), (0, -24), (0, 24), (0, 0)]:
        da.ellipse((vx + dx - 8, vy + dy - 8, vx + dx + 8, vy + dy + 8), fill=(18, 18, 20, 255))
        dh.ellipse((vx + dx - 8, vy + dy - 8, vx + dx + 8, vy + dy + 8), fill=64)
        dao.ellipse((vx + dx - 8, vy + dy - 8, vx + dx + 8, vy + dy + 8), fill=120)

    # Subtle kraft fiber tint across bag
    albedo = tc.apply_paper_tint(albedo, kraft_flecks, amount=0.065)
    return tc.save_pbr_set(sku, albedo, height, ao, rough, metal, normal_strength=3.6)


# ==============================================================================
# 7. PILLOW-PUFFED FOIL SNACK CHIP BAGS (2 SKUs)
# ==============================================================================

SNACK_CONFIGS: dict[str, dict[str, Any]] = {
    "chips-sea-salt": {
        "kind": "kettle",
        "brand_1": "HALF MOON BAY",
        "brand_2": "KETTLE CHIPS",
        "flavor": "PACIFIC SEA SALT",
        "sub": "SMALL-BATCH THICK CUT • GOLDEN POTATOES",
        "net_wt": "NET WT 8 OZ (227g)",
        "bg_top": (26, 78, 126),
        "bg_bot": (16, 48, 86),
        "band": (222, 174, 78),
        "accent": (72, 168, 172),
        "title_col": (254, 248, 232),
        "calories": "150",
        "barcode": "0 74821 70211 6",
        "seed": 1201,
    },
    "chips-tortilla": {
        "kind": "tortilla",
        "brand_1": "MISSION",
        "brand_2": "TORTILLA CHIPS",
        "flavor": "STONE-GROUND CORN",
        "sub": "ORGANIC HEIRLOOM CORN • SEA SALT & LIME",
        "net_wt": "NET WT 10 OZ (283g)",
        "bg_top": (196, 52, 34),
        "bg_bot": (134, 28, 20),
        "band": (244, 178, 36),
        "accent": (28, 64, 108),
        "title_col": (255, 248, 224),
        "calories": "140",
        "barcode": "0 74821 70228 4",
        "seed": 1202,
    },
}


def _draw_chips_illustration(
    albedo: Image.Image,
    height: Image.Image,
    cx: int,
    cy: int,
    kind: str,
    seed: int,
) -> None:
    """Draw a mouthwatering overlapping cluster of kettle potato chips or stone-ground tortilla chips."""
    rng = random.Random(seed + 55)
    da = ImageDraw.Draw(albedo)
    dh = ImageDraw.Draw(height)

    # Radial spotlight glow behind chips
    tc.draw_radial_glow(albedo, cx, cy, 175, (255, 232, 148), alpha_max=104)
    # Use RGBA overlay for soft true alpha-composited chip drop shadows!
    sh_layer = Image.new("RGBA", albedo.size, (0, 0, 0, 0))
    dsh = ImageDraw.Draw(sh_layer)
    chip_layer = Image.new("RGBA", albedo.size, (0, 0, 0, 0))
    dc = ImageDraw.Draw(chip_layer)

    if kind == "kettle":
        # Overlapping curled golden kettle-cooked potato chips with toasted blister edges & fine salt!
        for i in range(20):
            ang = rng.uniform(0, math.tau)
            dist = rng.uniform(0, 108)
            px = cx + math.cos(ang) * dist * 1.18
            py = cy + math.sin(ang) * dist * 0.72
            rx = rng.randint(46, 66)
            ry = rng.randint(32, 46)
            rot = rng.uniform(0, math.tau)
            pts = []
            for k in range(14):
                a = rot + k * math.tau / 14.0
                wob = 0.85 + 0.16 * math.sin(k * 2.3 + i)
                pts.append((px + math.cos(a) * rx * wob, py + math.sin(a) * ry * wob))
            dsh.polygon([(x + 4, y + 7) for x, y in pts], fill=(14, 18, 28, 92))
            tone = rng.choice(((238, 190, 88), (228, 172, 68), (244, 204, 106), (218, 158, 56)))
            dc.polygon(pts, fill=tone + (255,), outline=(142, 86, 24, 255))
            # Warm toasted fold highlight & blister bubbles on chip surface
            for _ in range(4):
                bx = px + rng.uniform(-rx * 0.45, rx * 0.45)
                by = py + rng.uniform(-ry * 0.45, ry * 0.45)
                br = rng.randint(5, 11)
                dc.ellipse((bx - br, by - br * 0.8, bx + br, by + br * 0.8), fill=(198, 134, 42, 165))
                dh.ellipse((bx - br, by - br * 0.8, bx + br, by + br * 0.8), fill=152)
        # Delicate sparkling sea salt flecks strictly over chips!
        for _ in range(28):
            sx = cx + rng.uniform(-110, 110)
            sy = cy + rng.uniform(-62, 62)
            sz = rng.randint(2, 4)
            dc.polygon([(sx, sy - sz), (sx + sz, sy), (sx, sy + sz), (sx - sz, sy)], fill=(254, 254, 255, 220))
    else:
        # Overlapping crispy golden triangular stone-ground corn tortilla chips + toasted flecks + lime!
        for i in range(16):
            ang = rng.uniform(0, math.tau)
            dist = rng.uniform(0, 98)
            px = cx + math.cos(ang) * dist * 1.15
            py = cy + math.sin(ang) * dist * 0.72
            r = rng.randint(52, 72)
            rot = rng.uniform(0, math.tau)
            pts = [
                (px + math.cos(rot + k * math.tau / 3.0) * r, py + math.sin(rot + k * math.tau / 3.0) * r * 0.92)
                for k in range(3)
            ]
            dsh.polygon([(x + 4, y + 7) for x, y in pts], fill=(38, 10, 8, 96))
            tone = rng.choice(((242, 194, 82), (232, 178, 66), (248, 206, 98), (226, 168, 56)))
            dc.polygon(pts, fill=tone + (255,), outline=(168, 108, 28, 255))
            for _ in range(9):
                fx = px + rng.uniform(-r * 0.35, r * 0.35)
                fy = py + rng.uniform(-r * 0.35, r * 0.35)
                dc.ellipse((fx - 3, fy - 2, fx + 3, fy + 2), fill=(112, 64, 22, 220))
            dh.polygon(pts, fill=142)
        # Fresh green lime wedge tucked at lower-right corner of chip cluster!
        lx, ly = cx + 106, cy + 56
        dc.pieslice((lx - 46, ly - 46, lx + 46, ly + 46), start=30, end=210, fill=(44, 134, 42, 255), outline=(26, 86, 26, 255), width=3)
        dc.pieslice((lx - 38, ly - 38, lx + 38, ly + 38), start=34, end=206, fill=(176, 224, 96, 255))
        for k in range(4):
            a = math.radians(55 + k * 38)
            dc.line((lx, ly, lx + math.cos(a) * 36, ly + math.sin(a) * 36), fill=(238, 248, 198, 230), width=2)

    sh_layer = sh_layer.filter(ImageFilter.GaussianBlur(radius=4))
    albedo.alpha_composite(sh_layer)
    albedo.alpha_composite(chip_layer)


def generate_snack_textures(sku: str) -> dict[str, dict[str, Any]]:
    """Build 512x512 albedo, normal, and ORM maps for one pillow foil chip bag."""
    cfg = SNACK_CONFIGS[sku]
    # Brief: semi-glossy metallized BOPP sheen (`orm.g = 75`, `orm.b = 45`)!
    albedo, height, ao, rough, metal = tc.make_blank_pbr(base_rough=75, base_metal=45, base_ao=248, base_height=128)
    albedo.paste(cfg["bg_bot"] + (255,), (0, 0, tc.TEX_HI, tc.TEX_HI))
    # Organic crinkly foil normal map across entire bag!
    crinkle_h = tc.make_foil_crinkle_height(tc.TEX_HI, cfg["seed"])
    height = Image.blend(height, crinkle_h, 0.78)

    da = ImageDraw.Draw(albedo)
    dh = ImageDraw.Draw(height)
    dao = ImageDraw.Draw(ao)
    dr = ImageDraw.Draw(rough)
    dm = ImageDraw.Draw(metal)

    # ---------------- FRONT FACE (-Z) ----------------
    fx0, fy0, fx1, fy1 = SNACK_UV["front"]
    fw, fh = fx1 - fx0, fy1 - fy0
    fcx = (fx0 + fx1) // 2
    tc.draw_vgrad(albedo, (fx0 - 6, fy0 - 6, fx1 + 6, fy1 + 6), cfg["bg_top"], cfg["bg_bot"])

    # Metallic heat-crimped top & bottom seal bands (`48 px` tall inside front!)
    crimp_h = 46
    for band_y0, band_y1 in ((fy0 - 4, fy0 + crimp_h), (fy1 - crimp_h, fy1 + 4)):
        tc.draw_vgrad(albedo, (fx0 - 6, band_y0, fx1 + 6, band_y1), (196, 202, 210), (144, 150, 158))
        dm.rectangle((fx0 - 6, band_y0, fx1 + 6, band_y1), fill=190)
        dr.rectangle((fx0 - 6, band_y0, fx1 + 6, band_y1), fill=54)
        for x in range(fx0, fx1, 8):
            dh.line((x, band_y0, x, band_y1), fill=174, width=3)
            dh.line((x + 4, band_y0, x + 4, band_y1), fill=84, width=3)
            dao.line((x + 4, band_y0, x + 4, band_y1), fill=190, width=3)

    # Decorative geometric border frame below top seal (clipped strictly inside front panel!)
    if cfg["kind"] == "tortilla":
        # Iconic Mission tile chevron border!
        step = 24
        for x in range(fx0, fx1 - step + 1, step):
            da.polygon([(x, fy0 + crimp_h), (x + step // 2, fy0 + crimp_h + 18), (x + step, fy0 + crimp_h)], fill=cfg["band"] + (255,))
            da.polygon([(x, fy1 - crimp_h), (x + step // 2, fy1 - crimp_h - 18), (x + step, fy1 - crimp_h)], fill=cfg["band"] + (255,))
    else:
        # Coastal wave accent stripe
        da.rectangle((fx0 - 4, fy0 + crimp_h, fx1 + 4, fy0 + crimp_h + 10), fill=cfg["band"] + (255,))
        da.rectangle((fx0 - 4, fy0 + crimp_h + 10, fx1 + 4, fy0 + crimp_h + 18), fill=cfg["accent"] + (255,))

    # Bold Editorial Brand Banner
    tc.draw_text_tracked(da, fcx, fy0 + crimp_h + 44, "CALIFORNIA CRAFT • COOKED IN SMALL BATCHES", tc.fit_font("avenir_bold", "CALIFORNIA CRAFT • COOKED IN SMALL BATCHES", fw - 36, 14), cfg["band"] + (255,), tracking=1.4)
    f_b1 = tc.fit_font("clarendon_black", cfg["brand_1"], fw - 34, 52)
    tc.draw_text_centered(da, fcx, fy0 + crimp_h + 98, cfg["brand_1"], f_b1, cfg["title_col"] + (255,), stroke_width=3, stroke_fill=(24, 24, 30, 255), shadow_offset=(3, 5), shadow_fill=(0, 0, 0, 110))
    f_b2 = tc.fit_font("din_cond", cfg["brand_2"], fw - 30, 62)
    tc.draw_text_centered(da, fcx, fy0 + crimp_h + 158, cfg["brand_2"], f_b2, cfg["band"] + (255,), stroke_width=2, stroke_fill=(24, 20, 16, 255), shadow_offset=(3, 4), shadow_fill=(0, 0, 0, 100))

    # Bold Flavor Ribbon Pill
    fl_y0, fl_y1 = fy0 + crimp_h + 196, fy0 + crimp_h + 252
    da.rounded_rectangle((fx0 + 36, fl_y0, fx1 - 36, fl_y1), radius=26, fill=cfg["accent"] + (255,), outline=cfg["band"] + (255,), width=4)
    tc.draw_text_centered(da, fcx, (fl_y0 + fl_y1) // 2, cfg["flavor"], tc.fit_font("arial_black", cfg["flavor"], fw - 104, 30), (255, 252, 244, 255))

    # Mouthwatering Hero Chip Cluster Illustration!
    _draw_chips_illustration(albedo, height, fcx, fy0 + int(fh * 0.67), cfg["kind"], cfg["seed"])
    da = ImageDraw.Draw(albedo)

    # Bottom Callout + Net Weight above lower crimp seal
    da.rectangle((fx0 - 4, fy1 - crimp_h - 76, fx1 + 4, fy1 - crimp_h), fill=(18, 22, 28, 200))
    tc.draw_text_centered(da, fcx, fy1 - crimp_h - 54, cfg["sub"], tc.fit_font("avenir_demi", cfg["sub"], fw - 28, 15), cfg["band"] + (255,))
    tc.draw_text_centered(da, fcx, fy1 - crimp_h - 24, cfg["net_wt"], tc.get_font("helv_bold", 22), (255, 252, 244, 255))

    # ---------------- BACK FACE (+Z): NUTRITION FACTS, FIN SEAM & BARCODE ----------------
    bx0, by0, bx1, by1 = SNACK_UV["back"]
    bw = bx1 - bx0
    bcx = (bx0 + bx1) // 2
    tc.draw_vgrad(albedo, (bx0 - 6, by0 - 6, bx1 + 6, by1 + 6), cfg["bg_top"], cfg["bg_bot"])
    for band_y0, band_y1 in ((by0 - 4, by0 + crimp_h), (by1 - crimp_h, by1 + 4)):
        tc.draw_vgrad(albedo, (bx0 - 6, band_y0, bx1 + 6, band_y1), (196, 202, 210), (144, 150, 158))
        dm.rectangle((bx0 - 6, band_y0, bx1 + 6, band_y1), fill=190)
        dr.rectangle((bx0 - 6, band_y0, bx1 + 6, band_y1), fill=54)
        for x in range(bx0, bx1, 8):
            dh.line((x, band_y0, x, band_y1), fill=174, width=3)
            dh.line((x + 4, band_y0, x + 4, band_y1), fill=84, width=3)

    # Vertical back fin-seal crease down center of back face!
    dh.rectangle((bcx - 10, by0 + crimp_h, bcx + 10, by1 - crimp_h), fill=158)
    dao.line((bcx - 12, by0 + crimp_h, bcx - 12, by1 - crimp_h), fill=175, width=6)
    dao.line((bcx + 12, by0 + crimp_h, bcx + 12, by1 - crimp_h), fill=175, width=6)

    # Left half of back: Brand Story & Barcode
    tc.draw_text_centered(da, bx0 + bw // 4, by0 + crimp_h + 62, cfg["brand_1"], tc.fit_font("clarendon_bold", cfg["brand_1"], bw // 2 - 28, 22), cfg["title_col"] + (255,))
    da.rounded_rectangle((bx0 + 18, by0 + crimp_h + 94, bcx - 18, by0 + crimp_h + 388), radius=10, fill=(252, 248, 240, 238))
    story_lines = [
        "Thick-sliced California",
        "potatoes kettle-cooked",
        "slow in pure sunflower",
        "oil & dusted with crisp",
        "Pacific sea salt.",
    ] if cfg["kind"] == "kettle" else [
        "Whole heirloom corn",
        "steeped & stone-ground",
        "on lava millstones,",
        "toasted crisp with real",
        "lime & sea salt.",
    ]
    for i, sl in enumerate(story_lines):
        tc.draw_text_centered(da, bx0 + bw // 4, by0 + crimp_h + 138 + i * 34, sl, tc.get_font("georgia_reg", 16), (38, 38, 42, 255))
    tc.draw_text_centered(da, bx0 + bw // 4, by0 + crimp_h + 344, "GLUTEN FREE • NON-GMO", tc.get_font("din_cond", 20), cfg["bg_bot"] + (255,))
    tc.draw_barcode(da, (bx0 + 22, by1 - crimp_h - 154, bcx - 20, by1 - crimp_h - 32), digits=cfg["barcode"])

    # Right half of back: Nutrition Facts
    tc.draw_nutrition_facts(
        da,
        (bcx + 20, by0 + crimp_h + 34, bx1 - 20, by1 - crimp_h - 34),
        servings="About 8 servings",
        serving_size="1 oz (28g)",
        calories=cfg["calories"],
        rows=[
            ("Total Fat", "8g", "10%"),
            ("  Sat. Fat", "1g", "5%"),
            ("Sodium", "140mg", "6%"),
            ("Total Carb.", "16g", "6%"),
            ("  Dietary Fiber", "2g", "7%"),
            ("Protein", "2g", "4%"),
        ],
    )

    # ---------------- METALLIZED CRIMP EDGE & BACK FIN STRIP ----------------
    cx0, cy0, cx1, cy1 = SNACK_UV["crimp_edge"]
    tc.draw_vgrad(albedo, (cx0 - 6, cy0 - 6, cx1 + 6, cy1 + 6), (206, 212, 218), (154, 160, 168))
    dm.rectangle((cx0 - 6, cy0 - 6, cx1 + 6, cy1 + 6), fill=195)
    dr.rectangle((cx0 - 6, cy0 - 6, cx1 + 6, cy1 + 6), fill=52)
    for x in range(cx0, cx1, 8):
        dh.line((x, cy0, x, cy1), fill=176, width=3)
        dh.line((x + 4, cy0, x + 4, cy1), fill=82, width=3)

    return tc.save_pbr_set(sku, albedo, height, ao, rough, metal, normal_strength=2.4)
