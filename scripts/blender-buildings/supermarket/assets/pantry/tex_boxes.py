#!/usr/bin/env python3
"""High-DPI (1024x1024 -> 512x512 LANCZOS) PBR texture generators for:
  1. Cereal Boxes (4 SKUs):
       - cereal-granola        ("PRESIDIO MILL")
       - cereal-oat-loops      ("TWIN PEAKS OATS")
       - cereal-crunch-flakes  ("MARINA CRUNCH")
       - cereal-berry-clusters ("SUNSET HARVEST")
  2. Artisan Pasta Boxes (2 SKUs):
       - pasta-rigatoni        ("NORTH BEACH PASTA CO.")
       - pasta-spaghetti       ("NORTH BEACH PASTA CO.")
"""

from __future__ import annotations

import math
import random
from typing import Any

from PIL import Image, ImageDraw, ImageFilter

from pantry_layouts import CEREAL_UV, PASTA_UV, PASTA_WINDOW_UV_NORM
import tex_common as tc


# ==============================================================================
# 1. CEREAL BOXES (4 SKUs)
# ==============================================================================

CEREAL_CONFIGS: dict[str, dict[str, Any]] = {
    "cereal-granola": {
        "brand_top": "PRESIDIO",
        "brand_bot": "MILL",
        "subtitle": "HONEY ALMOND",
        "product": "ARTISAN GRANOLA",
        "tagline": "SMALL-BATCH OVEN TOASTED • SAN FRANCISCO",
        "net_wt": "NET WT 14 OZ (397g)",
        "badge_top": "100%",
        "badge_bot": "WHOLE GRAIN",
        "calories": "210",
        "serving": "2/3 cup (55g)",
        "servings": "About 7 servings",
        "barcode": "0 74821 10412 6",
        "bg_top": (244, 235, 214),
        "bg_bot": (228, 212, 182),
        "header_bg": (24, 72, 48),
        "accent": (196, 92, 38),
        "gold": (218, 168, 62),
        "text_main": (28, 42, 32),
        "brand_fill": (248, 240, 214),
        "bowl_kind": "granola",
        "story_title": "MILLED BY THE GOLDEN GATE",
        "story_lines": [
            "Rolled whole-grain California oats,",
            "slow-baked in small batches with wild",
            "coastal clover honey, toasted almond",
            "slices, and a hint of warm sea salt.",
        ],
        "ingredients": "Whole grain rolled oats, clover honey, roasted almonds, expeller-pressed sunflower oil, golden flaxseed, sea salt, vanilla bean.",
        "seed": 101,
    },
    "cereal-oat-loops": {
        "brand_top": "TWIN PEAKS",
        "brand_bot": "OATS",
        "subtitle": "HONEY TOASTED",
        "product": "WHOLE-GRAIN LOOPS",
        "tagline": "CRISPY BAKED OAT RINGS • HEART HEALTHY",
        "net_wt": "NET WT 12.2 OZ (346g)",
        "badge_top": "24g",
        "badge_bot": "WHOLE GRAIN",
        "calories": "140",
        "serving": "1 cup (37g)",
        "servings": "About 9 servings",
        "barcode": "0 74821 10428 7",
        "bg_top": (246, 200, 58),
        "bg_bot": (226, 164, 28),
        "header_bg": (22, 46, 92),
        "accent": (198, 52, 34),
        "gold": (252, 224, 118),
        "text_main": (24, 38, 68),
        "brand_fill": (255, 248, 222),
        "bowl_kind": "loops",
        "story_title": "MORNING ABOVE THE FOG",
        "story_lines": [
            "Crisp golden loops stone-ground from",
            "100% whole-grain Western oats and",
            "lightly glazed with golden orchard",
            "honey for every bright SF morning.",
        ],
        "ingredients": "Whole grain oat flour, cane sugar, oat bran, golden honey, calcium carbonate, sea salt, vitamin E (mixed tocopherols).",
        "seed": 202,
    },
    "cereal-crunch-flakes": {
        "brand_top": "MARINA",
        "brand_bot": "CRUNCH",
        "subtitle": "GOLDEN SUNBURST",
        "product": "HONEY CORN FLAKES",
        "tagline": "EXTRA CRISPY TOASTED CORN • NON-GMO",
        "net_wt": "NET WT 15 OZ (425g)",
        "badge_top": "NO",
        "badge_bot": "ARTIFICIAL",
        "calories": "150",
        "serving": "1 cup (40g)",
        "servings": "About 10 servings",
        "barcode": "0 74821 10435 5",
        "bg_top": (28, 102, 178),
        "bg_bot": (16, 66, 134),
        "header_bg": (226, 104, 22),
        "accent": (248, 194, 38),
        "gold": (255, 214, 74),
        "text_main": (252, 248, 238),
        "brand_fill": (255, 250, 232),
        "bowl_kind": "flakes",
        "story_title": "CRISP AS A BAY BREEZE",
        "story_lines": [
            "Sun-ripened heirloom golden corn,",
            "steam-rolled and kettle-toasted to a",
            "stay-crunchy blistered crisp that",
            "shines right down to the last spoon.",
        ],
        "ingredients": "Milled organic yellow corn, cane sugar, barley malt extract, coastal sea salt, wildflower honey, iron, B-vitamins.",
        "seed": 303,
    },
    "cereal-berry-clusters": {
        "brand_top": "SUNSET",
        "brand_bot": "HARVEST",
        "subtitle": "WILD BERRY & VANILLA",
        "product": "CRISP OAT CLUSTERS",
        "tagline": "REAL STRAWBERRIES & BLUEBERRIES • BAY BAKED",
        "net_wt": "NET WT 13.5 OZ (383g)",
        "badge_top": "REAL",
        "badge_bot": "BERRIES",
        "calories": "180",
        "serving": "3/4 cup (48g)",
        "servings": "About 8 servings",
        "barcode": "0 74821 10449 2",
        "bg_top": (122, 28, 66),
        "bg_bot": (84, 18, 46),
        "header_bg": (248, 236, 210),
        "accent": (214, 58, 74),
        "gold": (236, 182, 78),
        "text_main": (252, 244, 228),
        "brand_fill": (106, 22, 54),
        "bowl_kind": "berries",
        "story_title": "COASTAL ORCHARD HARVEST",
        "story_lines": [
            "Sweet crunchy vanilla-oat clusters",
            "tossed with freeze-dried California",
            "strawberries, tart wild blueberries,",
            "and crispy whole-wheat ribbons.",
        ],
        "ingredients": "Whole grain oats, whole wheat flakes, cane sugar, freeze-dried strawberries, wild blueberries, sunflower oil, vanilla extract, sea salt.",
        "seed": 404,
    },
}


def _draw_cereal_bowl(
    albedo: Image.Image,
    height: Image.Image,
    rough: Image.Image,
    cx: int,
    cy: int,
    rx: int,
    ry: int,
    kind: str,
    seed: int,
) -> None:
    """Draw a rich editorial illustrated cereal bowl with layered highlights & milk."""
    rng = random.Random(seed + 77)
    da = ImageDraw.Draw(albedo)
    dh = ImageDraw.Draw(height)
    dr = ImageDraw.Draw(rough)

    # Soft cast shadow beneath bowl
    shadow = Image.new("RGBA", albedo.size, (0, 0, 0, 0))
    ds = ImageDraw.Draw(shadow)
    ds.ellipse((cx - int(rx * 0.92), cy + int(ry * 0.42), cx + int(rx * 0.92), cy + int(ry * 0.98)), fill=(15, 12, 10, 125))
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=10))
    albedo.alpha_composite(shadow)

    # Ceramic bowl body (lower hemisphere aligned flush with rim ellipse horizontal diameter!)
    rim_cy = cy - int(ry * 0.14)
    bowl_bot_y = cy + int(ry * 0.84)
    bowl_h = bowl_bot_y - rim_cy
    da.pieslice((cx - rx, rim_cy - bowl_h, cx + rx, bowl_bot_y), start=0, end=180, fill=(246, 244, 238, 255), outline=(196, 190, 180, 255), width=3)
    # Ceramic bowl shading crescent on right/bottom
    da.pieslice((cx - int(rx * 0.94), rim_cy - int(bowl_h * 0.92), cx + int(rx * 0.94), bowl_bot_y - 4), start=18, end=162, fill=(224, 219, 210, 255))
    # Decorative colored band on bowl exterior
    band_col = {
        "granola": (34, 96, 64, 255),
        "loops": (28, 62, 124, 255),
        "flakes": (224, 112, 26, 255),
        "berries": (154, 38, 76, 255),
    }[kind]
    da.arc((cx - int(rx * 0.95), rim_cy - int(bowl_h * 0.90), cx + int(rx * 0.95), bowl_bot_y - 10), start=14, end=166, fill=band_col, width=7)

    # Bowl rim ellipse + milk pool centered at rim_cy so corners join seamlessly!
    rim_box = (cx - rx, rim_cy - int(ry * 0.42), cx + rx, rim_cy + int(ry * 0.42))
    da.ellipse(rim_box, fill=(252, 250, 246, 255), outline=(206, 200, 190, 255), width=3)
    inner_box = (cx - int(rx * 0.90), rim_cy - int(ry * 0.34), cx + int(rx * 0.90), rim_cy + int(ry * 0.34))
    milk_col = (248, 244, 232, 255) if kind != "berries" else (252, 240, 238, 255)
    da.ellipse(inner_box, fill=milk_col)

    # Spot-gloss varnish over the bowl illustration so it pops under store LEDs!
    dr.ellipse((cx - rx, cy - int(ry * 0.62), cx + rx, bowl_bot_y), fill=62)
    dh.ellipse((cx - rx, cy - int(ry * 0.62), cx + rx, bowl_bot_y), fill=136)

    # Fill bowl with SKU-specific cereal pieces (mounded realistically!)
    if kind == "granola":
        # Golden-brown oat clusters + sliced almonds + honey shine
        for i in range(68):
            ang = rng.uniform(0, math.tau)
            rad = (rng.random() ** 0.62)
            px = cx + math.cos(ang) * rx * 0.80 * rad
            py = cy - ry * 0.16 + math.sin(ang) * ry * 0.34 * rad - (1.0 - rad) * ry * 0.24
            r = rng.randint(9, 18)
            tone = rng.choice(((198, 140, 62), (176, 114, 44), (218, 166, 84), (154, 96, 36)))
            da.ellipse((px - r, py - r * 0.75, px + r, py + r * 0.75), fill=tone + (255,), outline=(112, 68, 22, 255), width=1)
            da.ellipse((px - r * 0.5, py - r * 0.5, px + r * 0.15, py - r * 0.05), fill=(242, 204, 134, 220))
            dh.ellipse((px - r, py - r * 0.7, px + r, py + r * 0.7), fill=148)
        # Sliced almonds
        for i in range(18):
            px = cx + rng.uniform(-rx * 0.65, rx * 0.65)
            py = cy - ry * 0.22 + rng.uniform(-ry * 0.25, ry * 0.22)
            da.ellipse((px - 14, py - 7, px + 14, py + 7), fill=(242, 226, 192, 255), outline=(146, 94, 46, 255), width=2)
    elif kind == "loops":
        # Crisp toasted O-shaped oat rings + milk splash highlights
        for i in range(56):
            ang = rng.uniform(0, math.tau)
            rad = (rng.random() ** 0.65)
            px = cx + math.cos(ang) * rx * 0.78 * rad
            py = cy - ry * 0.15 + math.sin(ang) * ry * 0.32 * rad - (1.0 - rad) * ry * 0.20
            orad = rng.randint(13, 18)
            irad = int(orad * 0.42)
            tone = rng.choice(((226, 174, 78), (212, 154, 62), (238, 192, 96)))
            da.ellipse((px - orad, py - orad * 0.78, px + orad, py + orad * 0.78), fill=tone + (255,), outline=(156, 102, 32, 255), width=2)
            da.ellipse((px - irad, py - irad * 0.75, px + irad, py + irad * 0.75), fill=(198, 178, 146, 255))
            da.arc((px - orad + 3, py - orad * 0.75 + 2, px + orad - 3, py + orad * 0.75 - 2), start=200, end=330, fill=(254, 236, 168, 255), width=2)
            dh.ellipse((px - orad, py - orad * 0.75, px + orad, py + orad * 0.75), fill=146)
    elif kind == "flakes":
        # Golden blistered cornflakes + bright milk splash crown
        for i in range(62):
            ang = rng.uniform(0, math.tau)
            rad = (rng.random() ** 0.6)
            px = cx + math.cos(ang) * rx * 0.80 * rad
            py = cy - ry * 0.18 + math.sin(ang) * ry * 0.30 * rad - (1.0 - rad) * ry * 0.24
            pts = []
            r_base = rng.randint(13, 21)
            rot = rng.uniform(0, math.tau)
            for k in range(6):
                a = rot + k * math.tau / 6.0
                rr = r_base * rng.uniform(0.68, 1.15)
                pts.append((px + math.cos(a) * rr, py + math.sin(a) * rr * 0.65))
            tone = rng.choice(((246, 188, 42), (234, 162, 24), (252, 206, 68), (218, 142, 18)))
            da.polygon(pts, fill=tone + (255,), outline=(168, 96, 12, 255))
            dh.polygon(pts, fill=148)
        # Stylized dynamic milk splash droplets above bowl
        for sx, sy, sr in [(-56, -72, 11), (-24, -84, 8), (38, -76, 12), (66, -58, 9)]:
            da.ellipse((cx + sx - sr, cy + sy - sr, cx + sx + sr, cy + sy + sr), fill=(254, 252, 248, 235))
    else:
        # Vanilla oat clusters + ruby strawberry slices + blueberries
        for i in range(54):
            ang = rng.uniform(0, math.tau)
            rad = (rng.random() ** 0.65)
            px = cx + math.cos(ang) * rx * 0.78 * rad
            py = cy - ry * 0.15 + math.sin(ang) * ry * 0.30 * rad - (1.0 - rad) * ry * 0.22
            r = rng.randint(10, 17)
            tone = rng.choice(((222, 174, 96), (206, 152, 74), (238, 198, 126)))
            da.ellipse((px - r, py - r * 0.75, px + r, py + r * 0.75), fill=tone + (255,), outline=(144, 94, 42, 255), width=1)
        # Ruby strawberries
        for i in range(9):
            px = cx + rng.uniform(-rx * 0.66, rx * 0.66)
            py = cy - ry * 0.24 + rng.uniform(-ry * 0.24, ry * 0.20)
            da.polygon([(px, py - 18), (px + 15, py + 8), (px, py + 16), (px - 15, py + 8)], fill=(208, 32, 48, 255), outline=(140, 16, 28, 255))
            da.ellipse((px - 5, py - 3, px + 5, py + 6), fill=(248, 162, 166, 220))
        # Deep indigo blueberries
        for i in range(14):
            px = cx + rng.uniform(-rx * 0.70, rx * 0.70)
            py = cy - ry * 0.20 + rng.uniform(-ry * 0.26, ry * 0.22)
            da.ellipse((px - 10, py - 10, px + 10, py + 10), fill=(36, 48, 108, 255), outline=(18, 24, 62, 255), width=1)
            da.ellipse((px - 5, py - 6, px - 1, py - 2), fill=(158, 176, 236, 230))

    # Crisp spoon handle poking cleanly at right edge of bowl
    da.polygon(
        [
            (cx + int(rx * 0.56), cy - int(ry * 0.24)),
            (cx + int(rx * 1.02), cy - int(ry * 0.62)),
            (cx + int(rx * 1.07), cy - int(ry * 0.50)),
            (cx + int(rx * 0.64), cy - int(ry * 0.14)),
        ],
        fill=(214, 218, 224, 255),
        outline=(132, 138, 148, 255),
    )


def generate_cereal_textures(sku: str) -> dict[str, dict[str, Any]]:
    """Build 512x512 albedo, normal, and ORM maps for one cereal box SKU."""
    cfg = CEREAL_CONFIGS[sku]
    albedo, height, ao, rough, metal = tc.make_blank_pbr(base_rough=155, base_metal=0, base_ao=248, base_height=128)
    # Fill canvas background with primary box tone so zero white bleed can ever show at UV seams
    albedo.paste(cfg["bg_bot"] + (255,), (0, 0, tc.TEX_HI, tc.TEX_HI))
    da = ImageDraw.Draw(albedo)
    dh = ImageDraw.Draw(height)
    dao = ImageDraw.Draw(ao)
    dr = ImageDraw.Draw(rough)
    dm = ImageDraw.Draw(metal)

    # Subtle coated cardboard micro-grain across entire box
    grain = tc.make_paper_grain(tc.TEX_HI, cfg["seed"], strength=8)
    height = Image.blend(height, grain, 0.55)
    dh = ImageDraw.Draw(height)

    # ---------------- FRONT PANEL (-Z) ----------------
    fx0, fy0, fx1, fy1 = CEREAL_UV["front"]
    fw, fh = fx1 - fx0, fy1 - fy0
    fcx = (fx0 + fx1) // 2
    # Pad bleed +6 px
    tc.draw_vgrad(albedo, (fx0 - 6, fy0 - 6, fx1 + 6, fy1 + 6), cfg["bg_top"], cfg["bg_bot"])
    if cfg["bowl_kind"] == "flakes":
        # Radiant sunburst stripes behind bowl
        for k in range(18):
            a0 = k * math.tau / 18.0
            a1 = a0 + math.tau / 36.0
            cy_s = fy0 + int(fh * 0.62)
            pts = [
                (fcx, cy_s),
                (fcx + int(math.cos(a0) * 320), cy_s + int(math.sin(a0) * 320)),
                (fcx + int(math.cos(a1) * 320), cy_s + int(math.sin(a1) * 320)),
            ]
            # Clip via temporary mask inside front box
            ray = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
            ImageDraw.Draw(ray).polygon([(p[0] - fx0, p[1] - fy0) for p in pts], fill=(255, 224, 96, 36))
            albedo.alpha_composite(ray, (fx0, fy0))
    tc.draw_radial_glow(albedo, fcx, fy0 + int(fh * 0.62), 185, (255, 246, 214), alpha_max=72)

    # Editorial top brand header crest
    hdr_h = int(fh * 0.30)
    da.rectangle((fx0 - 6, fy0 - 6, fx1 + 6, fy0 + hdr_h), fill=cfg["header_bg"] + (255,))
    # Curved bottom arch / accent rule under header
    da.rectangle((fx0 - 6, fy0 + hdr_h - 10, fx1 + 6, fy0 + hdr_h + 2), fill=cfg["gold"] + (255,))
    da.rectangle((fx0 - 6, fy0 + hdr_h + 2, fx1 + 6, fy0 + hdr_h + 8), fill=cfg["accent"] + (255,))
    # Metallic gold hairline shimmer on accent rule
    dm.rectangle((fx0, fy0 + hdr_h - 10, fx1, fy0 + hdr_h + 2), fill=155)
    dr.rectangle((fx0, fy0 + hdr_h - 10, fx1, fy0 + hdr_h + 2), fill=66)

    # Small SF Heritage eyebrow
    f_eyebrow = tc.fit_font("avenir_demi", "SAN FRANCISCO • EST. 1984", fw - 40, 17)
    eye_col = cfg["gold"] if cfg["bowl_kind"] != "berries" else (130, 42, 66)
    tc.draw_text_tracked(da, fcx, fy0 + 26, "SAN FRANCISCO • EST. 1984", f_eyebrow, eye_col + (255,), tracking=2.2)

    # Bold stacked Brand Wordmark (embossed normal + spot-gloss!)
    f_b1 = tc.fit_font("clarendon_black", cfg["brand_top"], fw - 36, 58)
    bb1 = tc.draw_text_centered(
        da, fcx, fy0 + 78, cfg["brand_top"], f_b1, cfg["brand_fill"] + (255,),
        shadow_offset=(3, 4), shadow_fill=(0, 0, 0, 90),
    )
    f_b2 = tc.fit_font("clarendon_bold", cfg["brand_bot"], fw - 60, 50)
    bb2 = tc.draw_text_centered(
        da, fcx, fy0 + 138, cfg["brand_bot"], f_b2, cfg["gold"] + (255,) if cfg["bowl_kind"] != "berries" else cfg["accent"] + (255,),
        shadow_offset=(2, 3), shadow_fill=(0, 0, 0, 85),
    )
    # Emboss glyphs + spot-gloss varnish (`G=58`) on brand logo!
    tc.draw_text_centered(dh, fcx, fy0 + 78, cfg["brand_top"], f_b1, (156,))
    tc.draw_text_centered(dh, fcx, fy0 + 138, cfg["brand_bot"], f_b2, (154,))
    tc.draw_text_centered(dr, fcx, fy0 + 78, cfg["brand_top"], f_b1, (58,))
    tc.draw_text_centered(dr, fcx, fy0 + 138, cfg["brand_bot"], f_b2, (58,))

    # Product flavor subtitle ribbon
    sub_y = fy0 + hdr_h + 32
    f_sub = tc.fit_font("avenir_cond_bold", cfg["subtitle"], fw - 44, 28)
    tc.draw_text_tracked(da, fcx, sub_y, cfg["subtitle"], f_sub, cfg["accent"] + (255,) if cfg["bowl_kind"] in ("granola", "loops") else cfg["gold"] + (255,), tracking=2.0)
    f_prod = tc.fit_font("din_cond", cfg["product"], fw - 38, 44)
    bb_prod = tc.draw_text_centered(
        da, fcx, sub_y + 40, cfg["product"], f_prod, cfg["text_main"] + (255,),
        shadow_offset=(2, 2), shadow_fill=(0, 0, 0, 55),
    )
    tc.draw_text_centered(dr, fcx, sub_y + 40, cfg["product"], f_prod, (62,))

    # Hero illustrated cereal bowl
    _draw_cereal_bowl(albedo, height, rough, fcx, fy0 + int(fh * 0.68), rx=148, ry=114, kind=cfg["bowl_kind"], seed=cfg["seed"])

    # Scalloped nutrition seal badge tucked cleanly at upper-right below product title (zero text overlap!)
    bx, by = fx1 - 54, fy0 + hdr_h + 150
    tc.draw_starburst_badge(da, bx, by, 40, 34, 16, cfg["accent"] + (255,), outline=cfg["gold"] + (255,), width=3)
    tc.draw_text_centered(da, bx, by - 10, cfg["badge_top"], tc.get_font("arial_black", 20), (255, 250, 238, 255))
    tc.draw_text_centered(da, bx, by + 11, cfg["badge_bot"], tc.get_font("din_cond", 13), (255, 244, 212, 255))
    dr.ellipse((bx - 40, by - 40, bx + 40, by + 40), fill=60)

    # Bottom footer strip (tagline + net weight)
    foot_y0 = fy1 - 68
    da.rectangle((fx0 - 6, foot_y0, fx1 + 6, fy1 + 6), fill=cfg["header_bg"] + (255,))
    da.line((fx0 - 6, foot_y0, fx1 + 6, foot_y0), fill=cfg["gold"] + (255,), width=3)
    f_tag = tc.fit_font("avenir_demi", cfg["tagline"], fw - 28, 16)
    tag_col = (248, 242, 224, 255) if cfg["bowl_kind"] != "berries" else (96, 22, 52, 255)
    tc.draw_text_centered(da, fcx, foot_y0 + 21, cfg["tagline"], f_tag, tag_col)
    f_wt = tc.fit_font("helv_bold", cfg["net_wt"], fw - 40, 20)
    tc.draw_text_centered(da, fcx, foot_y0 + 48, cfg["net_wt"], f_wt, cfg["gold"] + (255,) if cfg["bowl_kind"] != "berries" else cfg["accent"] + (255,))

    # ---------------- RIGHT SIDE (-X): NUTRITION FACTS ----------------
    rx0, ry0, rx1, ry1 = CEREAL_UV["right"]
    rw, rh = rx1 - rx0, ry1 - ry0
    tc.draw_vgrad(albedo, (rx0 - 4, ry0 - 4, rx1 + 4, ry1 + 4), cfg["bg_top"], cfg["bg_bot"])
    da.rectangle((rx0 - 4, ry0 - 4, rx1 + 4, ry0 + 62), fill=cfg["header_bg"] + (255,))
    tc.draw_text_centered(da, (rx0 + rx1) * 0.5, ry0 + 30, cfg["brand_top"], tc.fit_font("din_cond", cfg["brand_top"], rw - 16, 26), cfg["brand_fill"] + (255,))
    tc.draw_nutrition_facts(
        da,
        (rx0 + 8, ry0 + 74, rx1 - 8, ry0 + 458),
        servings=cfg["servings"],
        serving_size=cfg["serving"],
        calories=cfg["calories"],
    )
    # Ingredients snippet below Nutrition Facts
    iy = ry0 + 470
    da.rectangle((rx0 + 8, iy, rx1 - 8, ry1 - 12), fill=(250, 247, 240, 255), outline=(140, 136, 128, 255), width=1)
    f_ing_h = tc.get_font("helv_bold", 12)
    f_ing = tc.get_font("helv_reg", 10)
    da.text((rx0 + 13, iy + 6), "INGREDIENTS:", font=f_ing_h, fill=(24, 24, 28, 255))
    # Wrap ingredients cleanly
    words = cfg["ingredients"].split()
    line, ty = "", iy + 22
    for w_tok in words:
        cand = f"{line} {w_tok}".strip()
        if da.textlength(cand, font=f_ing) <= rw - 28:
            line = cand
        else:
            if ty < ry1 - 24:
                da.text((rx0 + 13, ty), line, font=f_ing, fill=(40, 40, 44, 255))
            ty += 13
            line = w_tok
    if line and ty < ry1 - 22:
        da.text((rx0 + 13, ty), line, font=f_ing, fill=(40, 40, 44, 255))
    # Subtle cardboard glue seam micro-normal down center of right panel edge
    dh.line((rx0 + 4, ry0, rx0 + 4, ry1), fill=142, width=3)
    dao.line((rx0 + 4, ry0, rx0 + 4, ry1), fill=222, width=3)

    # ---------------- BACK PANEL (+Z): STORY + BARCODE ----------------
    bx0, by0, bx1, by1 = CEREAL_UV["back"]
    bw, bh = bx1 - bx0, by1 - by0
    bcx = (bx0 + bx1) // 2
    tc.draw_vgrad(albedo, (bx0 - 4, by0 - 4, bx1 + 4, by1 + 4), cfg["bg_top"], cfg["bg_bot"])
    da.rectangle((bx0 - 4, by0 - 4, bx1 + 4, by0 + 106), fill=cfg["header_bg"] + (255,))
    da.rectangle((bx0 - 4, by0 + 102, bx1 + 4, by0 + 110), fill=cfg["gold"] + (255,))
    tc.draw_text_centered(da, bcx, by0 + 42, f"{cfg['brand_top']} {cfg['brand_bot']}", tc.fit_font("clarendon_bold", f"{cfg['brand_top']} {cfg['brand_bot']}", bw - 30, 34), cfg["brand_fill"] + (255,))
    tc.draw_text_tracked(da, bcx, by0 + 80, cfg["product"], tc.fit_font("avenir_demi", cfg["product"], bw - 40, 17), cfg["gold"] + (255,) if cfg["bowl_kind"] != "berries" else cfg["accent"] + (255,), tracking=1.6)

    # Editorial SF story card
    card = (bx0 + 24, by0 + 132, bx1 - 24, by0 + 392)
    da.rounded_rectangle(card, radius=14, fill=(252, 248, 240, 245), outline=cfg["gold"] + (255,), width=3)
    tc.draw_text_centered(da, bcx, by0 + 164, cfg["story_title"], tc.fit_font("clarendon_bold", cfg["story_title"], bw - 80, 21), (36, 42, 48, 255))
    da.line((bcx - 90, by0 + 184, bcx + 90, by0 + 184), fill=cfg["accent"] + (255,), width=3)
    f_st = tc.get_font("georgia_reg", 19)
    for idx, sl in enumerate(cfg["story_lines"]):
        tc.draw_text_centered(da, bcx, by0 + 216 + idx * 32, sl, f_st, (48, 50, 54, 255))
    tc.draw_text_centered(da, bcx, by0 + 360, "PACKED IN SAN FRANCISCO, CALIFORNIA", tc.get_font("avenir_bold", 14), cfg["accent"] + (255,))

    # Serving icons strip
    for i, (top_t, bot_t) in enumerate([("0g", "TRANS FAT"), ("NON", "GMO"), ("SF", "ROASTED")]):
        cx_i = bx0 + 78 + i * 124
        cy_i = by0 + 448
        da.ellipse((cx_i - 36, cy_i - 36, cx_i + 36, cy_i + 36), fill=cfg["header_bg"] + (255,), outline=cfg["gold"] + (255,), width=3)
        tc.draw_text_centered(da, cx_i, cy_i - 9, top_t, tc.get_font("arial_black", 18), cfg["gold"] + (255,) if cfg["bowl_kind"] != "berries" else cfg["accent"] + (255,))
        tc.draw_text_centered(da, cx_i, cy_i + 14, bot_t, tc.get_font("din_cond", 13), cfg["brand_fill"] + (255,))

    # Crisp UPC barcode bottom-right of back
    tc.draw_barcode(da, (bx1 - 216, by1 - 118, bx1 - 24, by1 - 20), digits=cfg["barcode"])
    # Recycled paperboard mark bottom-left
    da.rounded_rectangle((bx0 + 24, by1 - 112, bx0 + 168, by1 - 24), radius=8, fill=(246, 242, 234, 240), outline=(80, 96, 82, 255), width=2)
    tc.draw_text_centered(da, bx0 + 96, by1 - 84, "100% RECYCLED", tc.get_font("din_cond", 18), (34, 82, 52, 255))
    tc.draw_text_centered(da, bx0 + 96, by1 - 54, "PAPERBOARD", tc.get_font("avenir_bold", 14), (42, 56, 46, 255))

    # ---------------- TOP FLAP (+Y) & RECESSED CREASE ----------------
    tx0, ty0, tx1, ty1 = CEREAL_UV["top"]
    tcx, tcy = (tx0 + tx1) // 2, (ty0 + ty1) // 2
    da.rectangle((tx0 - 6, ty0 - 6, tx1 + 6, ty1 + 6), fill=cfg["header_bg"] + (255,))
    da.line((tx0, tcy, tx1, tcy), fill=(18, 18, 22, 110), width=4)
    # Recessed tuck-flap crease & thumb tab in normal + AO!
    dh.line((tx0, tcy, tx1, tcy), fill=90, width=6)
    dao.line((tx0, tcy, tx1, tcy), fill=165, width=7)
    da.arc((tcx - 36, tcy - 22, tcx + 36, tcy + 22), start=180, end=360, fill=cfg["gold"] + (255,), width=3)
    dh.arc((tcx - 36, tcy - 22, tcx + 36, tcy + 22), start=180, end=360, fill=92, width=4)
    tc.draw_text_centered(da, tcx, ty0 + 36, f"{cfg['brand_top']} {cfg['brand_bot']}  •  {cfg['product']}", tc.fit_font("din_cond", f"{cfg['brand_top']} {cfg['brand_bot']}  •  {cfg['product']}", tx1 - tx0 - 30, 26), cfg["brand_fill"] + (255,))
    tc.draw_text_centered(da, tcx, ty1 - 30, "LIFT TAB TO OPEN  •  BEST BY NOV 2027", tc.get_font("avenir_demi", 14), cfg["gold"] + (255,) if cfg["bowl_kind"] != "berries" else cfg["accent"] + (255,))

    # ---------------- BOTTOM FLAP (-Y) ----------------
    bmx0, bmy0, bmx1, bmy1 = CEREAL_UV["bottom"]
    bmcy = (bmy0 + bmy1) // 2
    da.rectangle((bmx0 - 6, bmy0 - 6, bmx1 + 6, bmy1 + 6), fill=cfg["bg_bot"] + (255,))
    dh.line((bmx0, bmcy, bmx1, bmcy), fill=96, width=5)
    dao.line((bmx0, bmcy, bmx1, bmcy), fill=180, width=6)
    tc.draw_text_centered(da, (bmx0 + bmx1) // 2, bmcy - 22, f"BAY MARKET SELECT • LOT SF-2026-{cfg['seed']}", tc.get_font("helv_bold", 15), cfg["text_main"] + (255,))

    # ---------------- LEFT SIDE (+X, drawn upright then rotated 90° CW) ----------------
    lw, lh = CEREAL_UV["left_upright_size"]
    left_alb = Image.new("RGBA", (lw, lh), cfg["header_bg"] + (255,))
    dla = ImageDraw.Draw(left_alb)
    tc.draw_vgrad(left_alb, (0, 0, lw, lh), cfg["header_bg"], cfg["bg_bot"])
    dla.rectangle((6, 12, lw - 6, lh - 12), outline=cfg["gold"] + (255,), width=3)
    tc.draw_text_centered(dla, lw // 2, 54, cfg["brand_top"], tc.fit_font("clarendon_bold", cfg["brand_top"], lw - 20, 24), cfg["brand_fill"] + (255,))
    tc.draw_text_centered(dla, lw // 2, 84, cfg["brand_bot"], tc.fit_font("clarendon_bold", cfg["brand_bot"], lw - 24, 22), cfg["gold"] + (255,) if cfg["bowl_kind"] != "berries" else cfg["accent"] + (255,))
    tc.draw_starburst_badge(dla, lw // 2, 180, 42, 36, 14, cfg["accent"] + (255,), outline=cfg["gold"] + (255,), width=2)
    tc.draw_text_centered(dla, lw // 2, 170, cfg["badge_top"], tc.get_font("arial_black", 20), (255, 252, 242, 255))
    tc.draw_text_centered(dla, lw // 2, 192, cfg["badge_bot"], tc.get_font("din_cond", 12), (255, 244, 212, 255))
    tc.draw_text_centered(dla, lw // 2, 276, "WHOLE", tc.get_font("din_cond", 28), cfg["text_main"] + (255,))
    tc.draw_text_centered(dla, lw // 2, 306, "GRAIN", tc.get_font("din_cond", 28), cfg["text_main"] + (255,))
    tc.draw_text_centered(dla, lw // 2, 336, "GOODNESS", tc.get_font("avenir_bold", 15), cfg["text_main"] + (255,))
    tc.draw_text_centered(dla, lw // 2, 430, "SAN FRANCISCO", tc.get_font("avenir_demi", 13), cfg["text_main"] + (255,))
    tc.draw_text_centered(dla, lw // 2, 452, "BAY AREA CRAFT", tc.get_font("avenir_demi", 13), cfg["text_main"] + (255,))
    tc.draw_text_centered(dla, lw // 2, 518, cfg["net_wt"], tc.fit_font("helv_bold", cfg["net_wt"], lw - 18, 12), cfg["text_main"] + (255,))

    rot_left = left_alb.rotate(-90, expand=True)
    lx0, ly0, lx1, ly1 = CEREAL_UV["left_rot90cw"]
    albedo.paste(rot_left, (lx0, ly0))
    # Side glue-seam bevel line along left panel seam
    dh.line((lx0, ly0 + 5, lx1, ly0 + 5), fill=142, width=3)
    dao.line((lx0, ly0 + 5, lx1, ly0 + 5), fill=222, width=3)

    # Subtle overall paper modulation so colors feel printed on real cardstock
    albedo = tc.apply_paper_tint(albedo, grain, amount=0.04)
    return tc.save_pbr_set(sku, albedo, height, ao, rough, metal, normal_strength=2.8)


# ==============================================================================
# 2. ARTISAN PASTA BOXES (2 SKUs)
# ==============================================================================

PASTA_CONFIGS: dict[str, dict[str, Any]] = {
    "pasta-rigatoni": {
        "sku": "pasta-rigatoni",
        "pasta_kind": "rigatoni",
        "title": "RIGATONI",
        "cut_no": "NO. 24  •  BRONZE DIE",
        "cook_time": "11 MIN",
        "net_wt": "NET WT 17.6 OZ (500g)",
        # Crisp matte deep Italian navy #12233B matching target-04 DSLR shelf!
        "bg_top": (20, 39, 64),
        "bg_bot": (15, 31, 52),
        "header_band": None,
        "card_trim": (24, 42, 70),
        "gold": (226, 186, 102),
        "cream": (252, 246, 234),
        "accent": (182, 54, 42),
        "is_kraft": False,
        "calories": "200",
        "barcode": "0 74821 20811 5",
        "seed": 505,
    },
    "pasta-spaghetti": {
        "sku": "pasta-spaghetti",
        "pasta_kind": "spaghetti",
        "title": "SPAGHETTI",
        "cut_no": "NO. 5  •  SLOW DRIED",
        "cook_time": "9 MIN",
        "net_wt": "NET WT 17.6 OZ (500g)",
        # Warm luminous semolina cream #E4D5B8 paired with #12233B navy header matching target-04!
        "bg_top": (232, 218, 190),
        "bg_bot": (220, 204, 172),
        "header_band": (18, 35, 59),
        "card_trim": (204, 188, 158),
        "gold": (18, 35, 59),
        "cream": (18, 35, 59),
        "accent": (168, 42, 34),
        "is_kraft": False,
        "calories": "200",
        "barcode": "0 74821 20825 2",
        "seed": 606,
    },
}


def _draw_pasta_window(
    albedo: Image.Image,
    height: Image.Image,
    ao: Image.Image,
    rough: Image.Image,
    win_box: tuple[int, int, int, int],
    kind: str,
    seed: int,
) -> None:
    """Paint brightly lit golden bronze-die durum rigatoni or bundled spaghetti inside
    a razor-clean glossy arched cello window with crisp studio specular reflection."""
    wx0, wy0, wx1, wy1 = win_box
    ww, wh = wx1 - wx0, wy1 - wy0
    rng = random.Random(seed + 88)

    # Create arched stadium window mask
    mask = Image.new("L", (ww, wh), 0)
    dm = ImageDraw.Draw(mask)
    rad = ww // 2
    dm.rounded_rectangle((0, 0, ww - 1, wh - 1), radius=min(rad, 56), fill=255)

    win_alb = Image.new("RGBA", (ww, wh), (86, 62, 24, 255))
    win_h = Image.new("L", (ww, wh), 96)
    win_ao = Image.new("L", (ww, wh), 212)
    da = ImageDraw.Draw(win_alb)
    dh = ImageDraw.Draw(win_h)
    dao = ImageDraw.Draw(win_ao)

    if kind == "rigatoni":
        # Brightly lit golden bronze-die ridged rigatoni tubes tumbled naturally behind glossy cello
        for layer in range(3):
            n_pieces = 26 if layer < 2 else 19
            base_bright = 0.84 + layer * 0.14
            for _ in range(n_pieces):
                cx = rng.uniform(14, ww - 14)
                cy = rng.uniform(14, wh - 14)
                ang = rng.uniform(-0.75, 0.75)
                tube_len = rng.uniform(54, 72)
                tube_w = rng.uniform(22, 28)
                ca, sa = math.cos(ang), math.sin(ang)
                nx, ny = -sa, ca

                strips = 7
                for s in range(strips):
                    frac = (s + 0.5) / strips - 0.5
                    cyl_shade = math.cos(frac * math.pi * 0.90)
                    rib = 1.0 if (s % 2 == 0) else 0.82
                    lum = max(0.42, min(1.16, base_bright * (0.56 + 0.58 * cyl_shade) * rib))
                    col = (
                        min(255, int(246 * lum)),
                        min(255, int(206 * lum)),
                        min(255, int(112 * lum)),
                        255,
                    )
                    off = frac * tube_w
                    p0 = (cx - ca * tube_len * 0.5 + nx * off, cy - sa * tube_len * 0.5 + ny * off)
                    p1 = (cx + ca * tube_len * 0.5 + nx * off, cy + sa * tube_len * 0.5 + ny * off)
                    w_line = max(3, int(tube_w / strips) + 1)
                    da.line((p0, p1), fill=col, width=w_line)
                    hv = int(118 + 48 * cyl_shade * rib)
                    dh.line((p0, p1), fill=hv, width=w_line)
                # Crisp dark hollow elliptical tube end opening!
                ex = cx + ca * tube_len * 0.48
                ey = cy + sa * tube_len * 0.48
                da.ellipse((ex - 7, ey - 10, ex + 7, ey + 10), fill=(116, 80, 28, 255), outline=(244, 204, 114, 255), width=2)
                dao.ellipse((ex - 7, ey - 10, ex + 7, ey + 10), fill=115)
    else:
        # Brightly lit tightly bundled golden durum-semolina spaghetti strands running vertically
        strand_w = 6
        for x in range(-4, ww + 6, strand_w):
            jx = x + rng.uniform(-0.8, 0.8)
            tilt = rng.uniform(-2.4, 2.4)
            shade = rng.uniform(0.92, 1.12)
            da.line((jx - 2, 0, jx + tilt - 2, wh), fill=(138, 100, 38, 255), width=strand_w + 2)
            col = (min(255, int(248 * shade)), min(255, int(208 * shade)), min(255, int(112 * shade)), 255)
            da.line((jx, 0, jx + tilt, wh), fill=col, width=strand_w - 1)
            hi = (min(255, int(255 * shade)), min(255, int(236 * shade)), min(255, int(162 * shade)), 255)
            da.line((jx - 1, 0, jx + tilt - 1, wh), fill=hi, width=2)
            dh.line((jx, 0, jx + tilt, wh), fill=164, width=3)
            dh.line((jx + 3, 0, jx + tilt + 3, wh), fill=98, width=2)
            dao.line((jx + 3, 0, jx + tilt + 3, wh), fill=182, width=2)

    # Inner recessed frame shadow around edge of die-cut window
    inner_sh = Image.new("RGBA", (ww, wh), (0, 0, 0, 0))
    dsh = ImageDraw.Draw(inner_sh)
    dsh.rounded_rectangle((0, 0, ww - 1, wh - 1), radius=min(rad, 56), outline=(14, 10, 6, 155), width=11)
    inner_sh = inner_sh.filter(ImageFilter.GaussianBlur(radius=5))
    win_alb.alpha_composite(inner_sh)

    # Crisp clear cellophane reflection sheen!
    glare = Image.new("RGBA", (ww, wh), (0, 0, 0, 0))
    dg = ImageDraw.Draw(glare)
    dg.polygon([(int(ww * 0.08), 0), (int(ww * 0.34), 0), (0, int(wh * 0.54)), (0, int(wh * 0.24))], fill=(255, 255, 255, 72))
    dg.polygon([(int(ww * 0.44), 0), (int(ww * 0.53), 0), (0, int(wh * 0.76)), (0, int(wh * 0.66))], fill=(255, 255, 255, 38))
    glare = glare.filter(ImageFilter.GaussianBlur(radius=1.8))
    win_alb.alpha_composite(glare)

    albedo.paste(win_alb, (wx0, wy0), mask)
    height.paste(win_h, (wx0, wy0), mask)
    ao.paste(win_ao, (wx0, wy0), mask)
    # Ultra-glossy clear cellophane window roughness (`G=16`, rough=0.06) contrasting matte carton!
    win_rough = Image.new("L", (ww, wh), 16)
    rough.paste(win_rough, (wx0, wy0), mask)


def generate_pasta_textures(sku: str) -> dict[str, dict[str, Any]]:
    """Build 512x512 albedo, normal, and ORM maps for one North Beach Pasta Co. SKU."""
    cfg = PASTA_CONFIGS[sku]
    base_rough = 212 if cfg["is_kraft"] else 198
    albedo, height, ao, rough, metal = tc.make_blank_pbr(base_rough=base_rough, base_metal=0, base_ao=248, base_height=128)
    albedo.paste(cfg["bg_bot"] + (255,), (0, 0, tc.TEX_HI, tc.TEX_HI))

    if cfg["is_kraft"]:
        grain_h, flecks = tc.make_kraft_fiber_grain(tc.TEX_HI, cfg["seed"])
    else:
        grain_h = tc.make_paper_grain(tc.TEX_HI, cfg["seed"], strength=12)
        flecks = grain_h
    height = Image.blend(height, grain_h, 0.6)

    da = ImageDraw.Draw(albedo)
    dh = ImageDraw.Draw(height)
    dao = ImageDraw.Draw(ao)
    dr = ImageDraw.Draw(rough)
    dm = ImageDraw.Draw(metal)

    # ---------------- FRONT PANEL (-Z) ----------------
    fx0, fy0, fx1, fy1 = PASTA_UV["front"]
    fw, fh = fx1 - fx0, fy1 - fy0
    fcx = (fx0 + fx1) // 2
    tc.draw_vgrad(albedo, (fx0 - 6, fy0 - 6, fx1 + 6, fy1 + 6), cfg["bg_top"], cfg["bg_bot"])

    # Optional deep navy heritage top brand block for semolina-cream spaghetti carton (matching target-04!)
    hdr_col = cfg.get("header_band")
    if hdr_col is not None:
        da.rectangle((fx0 - 6, fy0 - 6, fx1 + 6, fy0 + 184), fill=hdr_col + (255,))
        hdr_text = (252, 246, 234)
        hdr_gold = (226, 186, 102)
    else:
        hdr_text = cfg["cream"]
        hdr_gold = cfg["gold"]

    # Classic double-line Italian frame border
    da.rectangle((fx0 + 14, fy0 + 14, fx1 - 14, fy1 - 14), outline=cfg["gold"] + (255,), width=3)
    da.rectangle((fx0 + 21, fy0 + 21, fx1 - 21, fy1 - 21), outline=cfg["gold"] + (255,), width=1)
    if hdr_col is not None:
        da.rectangle((fx0 + 14, fy0 + 14, fx1 - 14, fy0 + 184), outline=hdr_gold + (255,), width=3)
    else:
        dm.rectangle((fx0 + 13, fy0 + 13, fx1 - 13, fy1 - 13), outline=160, width=4)
        dr.rectangle((fx0 + 13, fy0 + 13, fx1 - 13, fy1 - 13), outline=68, width=4)

    # Top emblem: North Beach Pasta Co.
    eyebrow_y = fy0 + 52
    tc.draw_text_tracked(da, fcx, eyebrow_y, "SAN FRANCISCO • SINCE 1928", tc.fit_font("copperplate_reg", "SAN FRANCISCO • SINCE 1928", fw - 56, 14), hdr_gold + (255,), tracking=1.8)
    da.line((fcx - 105, eyebrow_y + 18, fcx + 105, eyebrow_y + 18), fill=hdr_gold + (255,), width=2)

    # Brand crest banner
    f_nb = tc.fit_font("didot_bold", "NORTH BEACH", fw - 52, 40)
    bb_nb = tc.draw_text_centered(da, fcx, fy0 + 108, "NORTH BEACH", f_nb, hdr_text + (255,))
    f_pc = tc.fit_font("copperplate_bold", "PASTA CO.", fw - 72, 28)
    tc.draw_text_tracked(da, fcx, fy0 + 150, "PASTA CO.", f_pc, hdr_gold + (255,), tracking=3.5)
    dh.rectangle((bb_nb[0] - 6, bb_nb[1] - 4, bb_nb[2] + 6, bb_nb[3] + 4), fill=142)

    # Heritage red-crimson banner ribbon
    rib_y0, rib_y1 = fy0 + 184, fy0 + 224
    da.rectangle((fx0 + 24, rib_y0, fx1 - 24, rib_y1), fill=cfg["accent"] + (255,))
    tc.draw_text_tracked(da, fcx, (rib_y0 + rib_y1) // 2, "100% ORGANIC DURUM SEMOLINA", tc.fit_font("avenir_demi", "100% ORGANIC DURUM SEMOLINA", fw - 60, 14), (252, 246, 232, 255), tracking=1.0)

    # Bold Italian pasta cut title (Didot / Baskerville)
    f_cut = tc.fit_font("baskerville_bold", cfg["title"], fw - 44, 52)
    tc.draw_text_centered(da, fcx, fy0 + 276, cfg["title"], f_cut, cfg["cream"] + (255,))
    tc.draw_text_tracked(da, fcx, fy0 + 322, cfg["cut_no"], tc.fit_font("baskerville_italic", cfg["cut_no"], fw - 64, 20), cfg["gold"] + (255,), tracking=1.2)

    # Subtle decorative Italian wheat diamond divider
    dy_div = fy0 + 356
    da.line((fx0 + 48, dy_div, fcx - 18, dy_div), fill=cfg["gold"] + (255,), width=2)
    da.line((fcx + 18, dy_div, fx1 - 48, dy_div), fill=cfg["gold"] + (255,), width=2)
    da.polygon([(fcx, dy_div - 8), (fcx + 10, dy_div), (fcx, dy_div + 8), (fcx - 10, dy_div)], fill=cfg["gold"] + (255,))

    # Die-cut acetate window exact normalized coords (matches 3D recessed window cutout!)
    u0, v_up0, u1, v_up1 = PASTA_WINDOW_UV_NORM
    wx0 = int(round(fx0 + u0 * fw))
    wx1 = int(round(fx0 + u1 * fw))
    wy0 = int(round(fy1 - v_up1 * fh))
    wy1 = int(round(fy1 - v_up0 * fh))
    _draw_pasta_window(albedo, height, ao, rough, (wx0, wy0, wx1, wy1), cfg["pasta_kind"], cfg["seed"])
    # Gold bezel trim outlining the arched die-cut window
    da.rounded_rectangle((wx0 - 4, wy0 - 4, wx1 + 4, wy1 + 4), radius=min((wx1 - wx0) // 2, 58), outline=cfg["gold"] + (255,), width=4)

    # Cooking Time Badge neatly centered BELOW the 3D recessed window cutout (100% flat front panel, zero bezel clip!)
    pill_y0 = wy1 + 18
    pill_y1 = wy1 + 58
    da.rounded_rectangle((fcx - 108, pill_y0, fcx + 108, pill_y1), radius=20, fill=cfg["accent"] + (255,), outline=(252, 244, 224, 255), width=3)
    tc.draw_text_centered(da, fcx, (pill_y0 + pill_y1) // 2, f"AL DENTE  •  {cfg['cook_time']}", tc.get_font("din_cond", 25), (255, 250, 238, 255))
    dr.rounded_rectangle((fcx - 108, pill_y0, fcx + 108, pill_y1), radius=20, fill=72)

    # Bottom net weight + origin line
    tc.draw_text_centered(da, fcx, fy1 - 60, "ARTISAN BRONZE-EXTRUSION • CALIFORNIA", tc.fit_font("avenir_demi", "ARTISAN BRONZE-EXTRUSION • CALIFORNIA", fw - 44, 13), cfg["gold"] + (255,))
    tc.draw_text_centered(da, fcx, fy1 - 34, cfg["net_wt"], tc.fit_font("baskerville_bold", cfg["net_wt"], fw - 48, 20), cfg["cream"] + (255,))

    # ---------------- RIGHT SIDE (-X): NUTRITION FACTS ----------------
    rx0, ry0, rx1, ry1 = PASTA_UV["right"]
    rw = rx1 - rx0
    tc.draw_vgrad(albedo, (rx0 - 4, ry0 - 4, rx1 + 4, ry1 + 4), cfg["bg_top"], cfg["bg_bot"])
    tc.draw_text_centered(da, (rx0 + rx1) * 0.5, ry0 + 44, "NORTH BEACH", tc.fit_font("didot_bold", "NORTH BEACH", rw - 16, 19), cfg["cream"] + (255,))
    tc.draw_text_centered(da, (rx0 + rx1) * 0.5, ry0 + 70, cfg["title"], tc.fit_font("baskerville_bold", cfg["title"], rw - 16, 20), cfg["gold"] + (255,))
    tc.draw_nutrition_facts(
        da,
        (rx0 + 8, ry0 + 100, rx1 - 8, ry0 + 520),
        servings="About 8 servings",
        serving_size="2 oz (56g)",
        calories=cfg["calories"],
        rows=[
            ("Total Fat", "1g", "1%"),
            ("Sodium", "0mg", "0%"),
            ("Total Carb.", "42g", "15%"),
            ("  Dietary Fiber", "2g", "7%"),
            ("  Total Sugars", "2g", ""),
            ("Protein", "7g", "14%"),
            ("Iron", "1.8mg", "10%"),
        ],
    )
    da.rectangle((rx0 + 8, ry0 + 540, rx1 - 8, ry1 - 24), fill=(250, 246, 238, 255), outline=(80, 80, 84, 255), width=1)
    da.text((rx0 + 14, ry0 + 550), "INGREDIENTS:", font=tc.get_font("helv_bold", 11), fill=(24, 24, 28, 255))
    for i, ln in enumerate(["Organic durum", "wheat semolina,", "filtered spring", "water.", "", "CONTAINS: WHEAT."]):
        da.text((rx0 + 14, ry0 + 568 + i * 16), ln, font=tc.get_font("helv_reg", 11), fill=(42, 42, 46, 255))

    # ---------------- BACK PANEL (+Z): COOKING GUIDE & BARCODE ----------------
    bx0, by0, bx1, by1 = PASTA_UV["back"]
    bw = bx1 - bx0
    bcx = (bx0 + bx1) // 2
    tc.draw_vgrad(albedo, (bx0 - 4, by0 - 4, bx1 + 4, by1 + 4), cfg["bg_top"], cfg["bg_bot"])
    da.rectangle((bx0 + 14, by0 + 14, bx1 - 14, by1 - 14), outline=cfg["gold"] + (255,), width=2)
    tc.draw_text_centered(da, bcx, by0 + 64, "NORTH BEACH PASTA CO.", tc.fit_font("didot_bold", "NORTH BEACH PASTA CO.", bw - 44, 25), cfg["cream"] + (255,))
    tc.draw_text_centered(da, bcx, by0 + 100, "TRADITIONAL BRONZE-DIE CRAFT", tc.fit_font("baskerville_italic", "TRADITIONAL BRONZE-DIE CRAFT", bw - 56, 17), cfg["gold"] + (255,))

    # Parchment story & cooking instructions card
    da.rounded_rectangle((bx0 + 26, by0 + 132, bx1 - 26, by0 + 610), radius=10, fill=(250, 246, 236, 245), outline=cfg["gold"] + (255,), width=2)
    tc.draw_text_centered(da, bcx, by0 + 168, "PREPARATION", tc.get_font("copperplate_bold", 22), (26, 38, 62, 255))
    da.line((bcx - 80, by0 + 188, bcx + 80, by0 + 188), fill=cfg["accent"] + (255,), width=2)
    steps = [
        "1. Bring 4 quarts salted water",
        "   to a rolling boil.",
        f"2. Add {cfg['title'].lower()} and stir gently.",
        f"3. Cook {cfg['cook_time'].lower()} for firm al dente.",
        "4. Reserve 1/2 cup pasta water;",
        "   toss with Telegraph Hill sauce.",
    ]
    f_step = tc.get_font("georgia_reg", 17)
    for i, st in enumerate(steps):
        da.text((bx0 + 44, by0 + 214 + i * 34), st, font=f_step, fill=(38, 40, 46, 255))

    tc.draw_text_centered(da, bcx, by0 + 454, "WHY BRONZE DIES MATTER", tc.get_font("baskerville_bold", 18), (156, 42, 34, 255))
    for i, ln in enumerate([
        "Extruding dough slowly through",
        "rough bronze dies creates micro-",
        "grooves that cling effortlessly",
        "to rich marinara & basil pesto.",
    ]):
        tc.draw_text_centered(da, bcx, by0 + 488 + i * 26, ln, tc.get_font("georgia_italic", 16), (52, 52, 56, 255))

    tc.draw_barcode(da, (bx0 + 62, by1 - 154, bx1 - 62, by1 - 46), digits=cfg["barcode"])

    # ---------------- LEFT SIDE (+X): HERITAGE ----------------
    lx0, ly0, lx1, ly1 = PASTA_UV["left"]
    lcx = (lx0 + lx1) // 2
    tc.draw_vgrad(albedo, (lx0 - 4, ly0 - 4, lx1 + 4, ly1 + 4), cfg["bg_top"], cfg["bg_bot"])
    da.rectangle((lx0 + 10, ly0 + 16, lx1 - 10, ly1 - 16), outline=cfg["gold"] + (255,), width=2)
    tc.draw_starburst_badge(da, lcx, ly0 + 130, 44, 38, 16, cfg["accent"] + (255,), outline=(252, 244, 224, 255), width=2)
    tc.draw_text_centered(da, lcx, ly0 + 118, "BRONZE", tc.get_font("din_cond", 18), (255, 248, 226, 255))
    tc.draw_text_centered(da, lcx, ly0 + 140, "DRAWN", tc.get_font("din_cond", 18), (255, 248, 226, 255))
    for i, word in enumerate(["SLOW", "DRIED", "18 HRS", "IN", "NORTH", "BEACH", "SF, CA"]):
        tc.draw_text_centered(da, lcx, ly0 + 260 + i * 56, word, tc.fit_font("copperplate_bold", word, lx1 - lx0 - 26, 24), cfg["cream"] + (255,) if i % 2 == 0 else cfg["gold"] + (255,))

    # ---------------- TOP, BOTTOM & BEVEL TRIM ----------------
    tx0, ty0, tx1, ty1 = PASTA_UV["top"]
    da.rectangle((tx0 - 6, ty0 - 6, tx1 + 6, ty1 + 6), fill=cfg["bg_top"] + (255,))
    da.rectangle((tx0 + 10, ty0 + 10, tx1 - 10, ty1 - 10), outline=cfg["gold"] + (255,), width=2)
    tc.draw_text_centered(da, (tx0 + tx1) // 2, ty0 + 48, f"NORTH BEACH PASTA CO.", tc.fit_font("didot_bold", "NORTH BEACH PASTA CO.", tx1 - tx0 - 30, 22), cfg["cream"] + (255,))
    tc.draw_text_centered(da, (tx0 + tx1) // 2, ty0 + 96, f"{cfg['title']}  •  {cfg['cook_time']}", tc.get_font("baskerville_bold", 22), cfg["gold"] + (255,))
    dh.line((tx0, (ty0 + ty1) // 2, tx1, (ty0 + ty1) // 2), fill=94, width=5)
    dao.line((tx0, (ty0 + ty1) // 2, tx1, (ty0 + ty1) // 2), fill=175, width=6)

    bmx0, bmy0, bmx1, bmy1 = PASTA_UV["bottom"]
    da.rectangle((bmx0 - 6, bmy0 - 6, bmx1 + 6, bmy1 + 6), fill=cfg["bg_bot"] + (255,))
    tc.draw_text_centered(da, (bmx0 + bmx1) // 2, (bmy0 + bmy1) // 2, "PRODUCT OF CALIFORNIA • RECYCLABLE CARTON", tc.get_font("avenir_demi", 14), cfg["cream"] + (255,))

    trim_box = PASTA_UV["bevel_trim"]
    da.rectangle((trim_box[0] - 6, trim_box[1] - 6, trim_box[2] + 6, trim_box[3] + 6), fill=cfg["card_trim"] + (255,))

    # Apply subtle uncoated paper / kraft tactile tint (preserve window crispness!)
    albedo = tc.apply_paper_tint(albedo, flecks, amount=0.075 if cfg["is_kraft"] else 0.04)
    # Re-composite window cleanly over paper tint so acetate highlights stay sparkling clear
    _draw_pasta_window(albedo, height, ao, rough, (wx0, wy0, wx1, wy1), cfg["pasta_kind"], cfg["seed"])
    da = ImageDraw.Draw(albedo)
    da.rounded_rectangle((wx0 - 4, wy0 - 4, wx1 + 4, wy1 + 4), radius=min((wx1 - wx0) // 2, 58), outline=cfg["gold"] + (255,), width=4)
    da.rounded_rectangle((fcx - 108, pill_y0, fcx + 108, pill_y1), radius=20, fill=cfg["accent"] + (255,), outline=(252, 244, 224, 255), width=3)
    tc.draw_text_centered(da, fcx, (pill_y0 + pill_y1) // 2, f"AL DENTE  •  {cfg['cook_time']}", tc.get_font("din_cond", 25), (255, 250, 238, 255))

    return tc.save_pbr_set(sku, albedo, height, ao, rough, metal, normal_strength=3.0)
