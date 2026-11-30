#!/usr/bin/env python3
"""High-DPI (1024x1024 -> 512x512 LANCZOS) PBR texture generators for:
  3. Sauce Jars (2 SKUs):
       - sauce-marinara   ("TELEGRAPH HILL KITCHEN" — Heirloom Marinara)
       - sauce-pesto      ("TELEGRAPH HILL KITCHEN" — Sweet Basil Pesto)
  4. Olive Oil Bottle (1 SKU):
       - olive-oil-bottle ("NAPA VALLEY ESTATE" — Cold-Pressed Extra Virgin Olive Oil)
  6. Soup Cans (2 SKUs):
       - soup-chowder     ("FISHERMAN'S WHARF CLAM CHOWDER")
       - soup-tomato      ("SONOMA HEIRLOOM TOMATO BISQUE")
"""

from __future__ import annotations

import math
import random
from typing import Any

from PIL import Image, ImageDraw, ImageFilter

from pantry_layouts import OLIVE_UV, SAUCE_UV, SOUP_UV
import tex_common as tc


# ==============================================================================
# 3. SAUCE JARS (2 SKUs)
# ==============================================================================

SAUCE_CONFIGS: dict[str, dict[str, Any]] = {
    "sauce-marinara": {
        "kind": "marinara",
        "title": "HEIRLOOM MARINARA",
        "sub": "SAN MARZANO TOMATOES • FRESH BASIL & GARLIC",
        "net_wt": "NET WT 24 OZ (680g)",
        "accent": (148, 30, 20),
        "accent_dark": (104, 18, 12),
        "gold": (186, 146, 62),
        # Gleaming ribbed brass-gold lug lid (`metal=0.90 -> orm.b=230`, `rough=0.20 -> orm.g=51`)
        "lid_rgb": (226, 192, 104),
        "lid_dark": (166, 130, 52),
        "lid_rough": 51,
        "lid_metal": 230,
        "lid_text": (44, 30, 12),
        "calories": "80",
        "serving": "1/2 cup (125g)",
        "barcode": "0 74821 30114 0",
        "story": [
            "Simmered slow in North Beach with",
            "vine-ripened California plum tomatoes,",
            "cold-pressed Napa olive oil, roasted",
            "garlic, and sweet garden basil.",
        ],
        "seed": 701,
    },
    "sauce-pesto": {
        "kind": "pesto",
        "title": "SWEET BASIL PESTO",
        "sub": "GENOVESE BASIL • TOASTED PINE NUTS & AGED PARMESAN",
        "net_wt": "NET WT 12 OZ (340g)",
        "accent": (30, 74, 32),
        "accent_dark": (20, 52, 22),
        "gold": (176, 144, 68),
        # Sleek satin-black metal lug lid (`metal=0.90 -> orm.b=230`, `rough=0.20 -> orm.g=52`)
        "lid_rgb": (36, 38, 42),
        "lid_dark": (18, 20, 24),
        "lid_rough": 52,
        "lid_metal": 230,
        "lid_text": (224, 192, 114),
        "calories": "210",
        "serving": "1/4 cup (60g)",
        "barcode": "0 74821 30129 4",
        "story": [
            "Stone-pounded Ligurian style using",
            "fragrant Sonoma sweet basil, extra",
            "virgin olive oil, toasted pine nuts,",
            "aged cheese, and coastal sea salt.",
        ],
        "seed": 702,
    },
}


def _paint_sauce_interior(
    albedo: Image.Image,
    height: Image.Image,
    ao: Image.Image,
    rough: Image.Image,
    box: tuple[int, int, int, int],
    kind: str,
    seed: int,
) -> None:
    """Paint rich luminous ruby-red chunky marinara (#9E2212) or deep basil-emerald pesto (#264018)
    with natural organic pulp depth and olive-oil luster visible cleanly through crystal glass."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    rng = random.Random(seed + 44)
    base_col = (158, 34, 18, 255) if kind == "marinara" else (38, 64, 24, 255)
    sa = Image.new("RGBA", (w, h), base_col)
    sh = Image.new("L", (w, h), 126)
    sao = Image.new("L", (w, h), 236)
    sr = Image.new("L", (w, h), 38 if kind == "marinara" else 34)  # luminous oil-rich sauce gloss!
    da = ImageDraw.Draw(sa)
    dh = ImageDraw.Draw(sh)

    if kind == "marinara":
        # Rich luminous ruby-red slow-simmered crushed San Marzano tomato pulp (#9E2212 core!)
        for _ in range(1100):
            px, py = rng.randrange(w), rng.randrange(h)
            rx, ry = rng.randint(8, 26), rng.randint(6, 22)
            col = rng.choice(((176, 42, 22), (146, 28, 16), (192, 52, 24), (160, 34, 18), (126, 22, 12)))
            da.ellipse((px - rx, py - ry, px + rx, py + ry), fill=col + (255,))
            dh.ellipse((px - rx, py - ry, px + rx, py + ry), fill=rng.randint(114, 148))
        # Warm golden-orange simmered tomato-oil marbling swirls (gives authentic glass-jar glow!)
        for _ in range(220):
            px, py = rng.randrange(w), rng.randrange(h)
            rx, ry = rng.randint(6, 16), rng.randint(4, 10)
            da.ellipse((px - rx, py - ry, px + rx, py + ry), fill=(198, 78, 28, 255))
        # Ultra-fine subtle torn sweet basil flecks & warm tiny seeds (no dark muddy blotches!)
        for _ in range(110):
            px, py = rng.randrange(w), rng.randrange(h)
            rx, ry = rng.randint(2, 4), rng.randint(1, 3)
            da.ellipse((px - rx, py - ry, px + rx, py + ry), fill=(46, 72, 24, 255))
        for _ in range(90):
            px, py = rng.randrange(w), rng.randrange(h)
            da.ellipse((px - 2, py - 1, px + 2, py + 1), fill=(212, 134, 62, 255))
    else:
        # Deep jewel crushed Genovese sweet basil pesto (#264018 core!) with olive oil luster
        for _ in range(1400):
            px, py = rng.randrange(w), rng.randrange(h)
            rx, ry = rng.randint(5, 16), rng.randint(5, 14)
            col = rng.choice(((34, 58, 20), (44, 74, 26), (28, 48, 16), (52, 86, 30), (38, 64, 22)))
            da.ellipse((px - rx, py - ry, px + rx, py + ry), fill=col + (255,))
            dh.ellipse((px - rx, py - ry, px + rx, py + ry), fill=rng.randint(112, 152))
        # Subtle rich olive-oil golden-green shimmer pockets
        for _ in range(240):
            px, py = rng.randrange(w), rng.randrange(h)
            rx, ry = rng.randint(4, 11), rng.randint(3, 8)
            da.ellipse((px - rx, py - ry, px + rx, py + ry), fill=(76, 104, 34, 255))
        # Delicate micro-minced pine nuts & parmesan (organic muted olive-cream, zero chalky dots!)
        for _ in range(180):
            px, py = rng.randrange(w), rng.randrange(h)
            da.ellipse((px - 2, py - 2, px + 2, py + 2), fill=(138, 146, 86, 255))
            dh.ellipse((px - 2, py - 2, px + 2, py + 2), fill=158)

    sa = sa.filter(ImageFilter.GaussianBlur(radius=1.6))
    sh = sh.filter(ImageFilter.GaussianBlur(radius=1.6))
    albedo.paste(sa, (x0, y0))
    height.paste(sh, (x0, y0))
    ao.paste(sao, (x0, y0))
    rough.paste(sr, (x0, y0))


def generate_sauce_textures(sku: str) -> dict[str, dict[str, Any]]:
    """Build 512x512 albedo, normal, and ORM maps for one Telegraph Hill Kitchen sauce jar."""
    cfg = SAUCE_CONFIGS[sku]
    albedo, height, ao, rough, metal = tc.make_blank_pbr(base_rough=196, base_metal=0, base_ao=248, base_height=128)
    albedo.paste((246, 239, 226, 255), (0, 0, tc.TEX_HI, tc.TEX_HI))
    da = ImageDraw.Draw(albedo)
    dh = ImageDraw.Draw(height)
    dao = ImageDraw.Draw(ao)
    dr = ImageDraw.Draw(rough)
    dm = ImageDraw.Draw(metal)

    # ---------------- 1. CRISP OFF-WHITE CREAM PAPER WRAPAROUND LABEL (target-04!) ----------------
    lx0, ly0, lx1, ly1 = SAUCE_UV["label"]
    paper_h = tc.make_laid_cotton_paper(tc.TEX_HI, cfg["seed"])
    height.paste(paper_h.crop((lx0, ly0, lx1, ly1)), (lx0, ly0))

    # Crisp clean luminous off-white warm cotton paper (`#F5EEE0`) with ultra-refined hairline trim
    tc.draw_vgrad(albedo, (lx0, ly0 - 6, lx1, ly1 + 6), (250, 245, 234), (240, 233, 218))
    da.line((lx0, ly0 + 8, lx1, ly0 + 8), fill=cfg["gold"] + (255,), width=3)
    da.line((lx0, ly1 - 8, lx1, ly1 - 8), fill=cfg["gold"] + (255,), width=3)
    dm.rectangle((lx0, ly0 + 7, lx1, ly0 + 10), fill=185)
    dr.rectangle((lx0, ly0 + 7, lx1, ly0 + 10), fill=68)
    dm.rectangle((lx0, ly1 - 10, lx1, ly1 - 7), fill=185)
    dr.rectangle((lx0, ly1 - 10, lx1, ly1 - 7), fill=68)

    # Center Hero Front Panel (`x = 342..682`, tightly framed in front 120° cylinder arc!)
    fcx = 512
    # Clean editorial cream typography directly on bright cotton paper (matches target-04 clarity!)
    da.rounded_rectangle((fcx - 166, ly0 + 22, fcx + 166, ly1 - 22), radius=10, outline=cfg["gold"] + (255,), width=2)

    tc.draw_text_tracked(da, fcx, ly0 + 48, "SAN FRANCISCO • SMALL BATCH", tc.get_font("copperplate_reg", 13), (126, 104, 62, 255), tracking=1.6)
    f_br = tc.fit_font("baskerville_bold", "TELEGRAPH HILL", 300, 38)
    tc.draw_text_centered(da, fcx, ly0 + 96, "TELEGRAPH HILL", f_br, (28, 26, 24, 255))
    tc.draw_text_centered(dh, fcx, ly0 + 96, "TELEGRAPH HILL", f_br, (146,))
    tc.draw_text_tracked(da, fcx, ly0 + 136, "K I T C H E N", tc.get_font("copperplate_bold", 20), (88, 76, 56, 255), tracking=3.2)

    # Delicate horizontal editorial divider rule
    da.line((fcx - 122, ly0 + 162, fcx + 122, ly0 + 162), fill=cfg["gold"] + (255,), width=2)

    # Bold high-contrast flavor title directly on clean cream paper (zero dark box muddiness!)
    f_tit = tc.fit_font("baskerville_bold", cfg["title"], 298, 32)
    tc.draw_text_centered(da, fcx, ly0 + 200, cfg["title"], f_tit, cfg["accent"] + (255,))
    tc.draw_text_centered(dh, fcx, ly0 + 200, cfg["title"], f_tit, (144,))

    # Subtle refined botanical crest accents flanking "KITCHEN"
    if cfg["kind"] == "marinara":
        for sx in (-124, 124):
            da.ellipse((fcx + sx - 10, ly0 + 127, fcx + sx + 10, ly0 + 145), fill=(184, 34, 24, 255), outline=(116, 18, 14, 255), width=2)
            da.polygon([(fcx + sx, ly0 + 122), (fcx + sx + 4, ly0 + 129), (fcx + sx - 4, ly0 + 129)], fill=(42, 102, 42, 255))
    else:
        for sx in (-124, 124):
            da.ellipse((fcx + sx - 11, ly0 + 127, fcx + sx + 3, ly0 + 144), fill=(42, 106, 38, 255), outline=(22, 62, 22, 255), width=2)
            da.ellipse((fcx + sx - 2, ly0 + 129, fcx + sx + 12, ly0 + 145), fill=(58, 126, 48, 255), outline=(22, 62, 22, 255), width=2)

    da.line((fcx - 96, ly0 + 228, fcx + 96, ly0 + 228), fill=cfg["gold"] + (255,), width=2)
    tc.draw_text_centered(da, fcx, ly0 + 250, cfg["sub"], tc.fit_font("avenir_demi", cfg["sub"], 304, 13), (58, 52, 46, 255))
    tc.draw_text_centered(da, fcx, ly0 + 278, cfg["net_wt"], tc.get_font("baskerville_bold", 17), (34, 30, 26, 255))

    # Right wrap side (`x = 754..1016`): Nutrition Facts + Ingredients
    tc.draw_nutrition_facts(
        da,
        (764, ly0 + 24, 912, ly1 - 24),
        servings="About 5 servings",
        serving_size=cfg["serving"],
        calories=cfg["calories"],
        rows=[
            ("Total Fat", "4g" if cfg["kind"] == "marinara" else "19g", "5%" if cfg["kind"] == "marinara" else "24%"),
            ("Sodium", "340mg", "15%"),
            ("Total Carb.", "9g", "3%"),
            ("Protein", "2g", "4%"),
        ],
    )
    tc.draw_barcode(da, (14, ly0 + 186, 198, ly1 - 26), digits=cfg["barcode"])
    tc.draw_text_centered(da, 136, ly0 + 48, "NORTH BEACH RECIPE", tc.get_font("copperplate_bold", 17), cfg["accent"] + (255,))
    for i, sl in enumerate(cfg["story"]):
        tc.draw_text_centered(da, 136, ly0 + 82 + i * 22, sl, tc.get_font("georgia_italic", 14), (48, 44, 38, 255))

    # Subtle cotton paper tint on label region
    lbl_crop = albedo.crop((lx0, ly0, lx1, ly1))
    lbl_crop = tc.apply_paper_tint(lbl_crop, paper_h.crop((lx0, ly0, lx1, ly1)), amount=0.04)
    albedo.paste(lbl_crop, (lx0, ly0))
    da = ImageDraw.Draw(albedo)

    # ---------------- 2. GLEAMING KNURLED METALLIC TWIST-OFF LUG LID (`metal=0.90, rough=0.20`) ----------------
    sx0, sy0, sx1, sy1 = SAUCE_UV["lid_skirt"]
    tc.draw_vgrad(albedo, (sx0, sy0 - 4, sx1, sy1 + 4), cfg["lid_rgb"], cfg["lid_dark"])
    dm.rectangle((sx0, sy0 - 4, sx1, sy1 + 4), fill=cfg["lid_metal"])  # 230 = metal 0.90!
    dr.rectangle((sx0, sy0 - 4, sx1, sy1 + 4), fill=cfg["lid_rough"])  # 51 = rough 0.20!
    # Crisp 72-flute fine vertical metallic knurling ribs catching specular LED reflections!
    for k in range(72):
        kx = int(k * 1024 / 72)
        kw = 6
        dh.rectangle((kx, sy0 + 5, kx + kw, sy1 - 9), fill=180)
        dh.rectangle((kx + kw, sy0 + 5, kx + kw + 5, sy1 - 9), fill=80)
        dao.rectangle((kx + kw, sy0 + 5, kx + kw + 5, sy1 - 9), fill=178)
        da.line((kx + 2, sy0 + 4, kx + 2, sy1 - 8), fill=(min(255, cfg["lid_rgb"][0] + 28), min(255, cfg["lid_rgb"][1] + 28), min(255, cfg["lid_rgb"][2] + 28), 255), width=2)
    # Bottom rolled bead lip of metal lid
    dh.rectangle((sx0, sy1 - 10, sx1, sy1), fill=192)

    # Circular lid top with raised vacuum safety button & gleaming brushed metal (`metal=0.90, rough=0.20`)!
    cx, cy, rad = SAUCE_UV["lid_top"]
    da.ellipse((cx - rad - 8, cy - rad - 8, cx + rad + 8, cy + rad + 8), fill=cfg["lid_rgb"] + (255,))
    dm.ellipse((cx - rad - 8, cy - rad - 8, cx + rad + 8, cy + rad + 8), fill=cfg["lid_metal"])
    dr.ellipse((cx - rad - 8, cy - rad - 8, cx + rad + 8, cy + rad + 8), fill=cfg["lid_rough"])
    da.ellipse((cx - rad + 22, cy - rad + 22, cx + rad - 22, cy + rad - 22), outline=cfg["lid_dark"] + (255,), width=6)
    dh.ellipse((cx - rad + 18, cy - rad + 18, cx + rad - 18, cy + rad - 18), outline=84, width=10)
    dao.ellipse((cx - rad + 18, cy - rad + 18, cx + rad - 18, cy + rad - 18), outline=176, width=10)
    br = int(rad * 0.28)
    da.ellipse((cx - br, cy - br, cx + br, cy + br), fill=cfg["lid_rgb"] + (255,), outline=cfg["lid_dark"] + (255,), width=5)
    dh.ellipse((cx - br, cy - br, cx + br, cy + br), fill=172, outline=94, width=6)
    dao.ellipse((cx - br - 3, cy - br - 3, cx + br + 3, cy + br + 3), outline=182, width=6)
    tc.draw_text_centered(da, cx, cy - 8, "SAFETY", tc.get_font("din_cond", 20), cfg["lid_text"] + (255,))
    tc.draw_text_centered(da, cx, cy + 14, "BUTTON", tc.get_font("din_cond", 20), cfg["lid_text"] + (255,))
    tc.draw_text_centered(da, cx, cy - int(rad * 0.56), "TELEGRAPH HILL KITCHEN", tc.get_font("copperplate_bold", 20), cfg["lid_text"] + (255,))
    tc.draw_text_centered(da, cx, cy + int(rad * 0.56), "POPS UP WHEN SEAL IS BROKEN", tc.get_font("avenir_demi", 14), cfg["lid_text"] + (255,))

    # ---------------- 3. INTERIOR SAUCE MESH TEXTURE ----------------
    _paint_sauce_interior(albedo, height, ao, rough, SAUCE_UV["sauce_body"], cfg["kind"], cfg["seed"])

    return tc.save_pbr_set(sku, albedo, height, ao, rough, metal, normal_strength=3.4)


# ==============================================================================
# 4. OLIVE OIL BOTTLE (1 SKU)
# ==============================================================================

def _draw_olive_branch(draw: ImageDraw.ImageDraw, cx: int, cy: int, scale: float = 1.0) -> None:
    """Draw a delicate winery-estate botanical olive branch with leaves and olives."""
    s = scale
    # Graceful curved stem
    stem_pts = [
        (cx - 110 * s, cy + 22 * s),
        (cx - 50 * s, cy + 6 * s),
        (cx, cy - 2 * s),
        (cx + 55 * s, cy - 10 * s),
        (cx + 115 * s, cy - 20 * s),
    ]
    draw.line(stem_pts, fill=(84, 72, 42, 255), width=max(2, int(4 * s)))
    # Narrow silvery-olive leaves alternating along branch
    leaf_specs = [
        (-84, 4, -0.55), (-48, -14, -0.40), (-12, -20, -0.35), (28, -24, -0.30), (74, -28, -0.25),
        (-64, 24, 0.45), (-22, 16, 0.40), (22, 8, 0.35), (66, 2, 0.30), (102, -8, 0.15),
    ]
    for dx, dy, ang in leaf_specs:
        lx, ly = cx + dx * s, cy + dy * s
        ca, sa = math.cos(ang), math.sin(ang)
        pts = [
            (lx - ca * 26 * s, ly - sa * 26 * s),
            (lx - sa * 9 * s, ly + ca * 9 * s),
            (lx + ca * 28 * s, ly + sa * 28 * s),
            (lx + sa * 9 * s, ly - ca * 9 * s),
        ]
        draw.polygon(pts, fill=(92, 118, 66, 255), outline=(56, 76, 38, 255))
        draw.line((pts[0], pts[2]), fill=(138, 162, 108, 210), width=1)
    # Ripe green & deep Kalamata-purple Napa olives
    olives = [
        (-36, 6, (108, 134, 46)),
        (6, -4, (64, 44, 58)),
        (46, -12, (118, 144, 52)),
        (-2, 16, (72, 48, 62)),
    ]
    for dx, dy, col in olives:
        ox, oy = cx + dx * s, cy + dy * s
        draw.ellipse((ox - 11 * s, oy - 15 * s, ox + 11 * s, oy + 15 * s), fill=col + (255,), outline=(44, 42, 32, 255), width=2)
        draw.ellipse((ox - 5 * s, oy - 9 * s, ox + 1 * s, oy - 2 * s), fill=(216, 224, 186, 180))


def generate_olive_oil_textures() -> dict[str, dict[str, Any]]:
    """Build 512x512 albedo, normal, and ORM maps for Napa Valley Estate Olive Oil."""
    albedo, height, ao, rough, metal = tc.make_blank_pbr(base_rough=212, base_metal=0, base_ao=248, base_height=128)
    albedo.paste((244, 238, 224, 255), (0, 0, tc.TEX_HI, tc.TEX_HI))
    da = ImageDraw.Draw(albedo)
    dh = ImageDraw.Draw(height)
    dao = ImageDraw.Draw(ao)
    dr = ImageDraw.Draw(rough)
    dm = ImageDraw.Draw(metal)

    # ---------------- 1. HEAVY LAID COTTON-PAPER ESTATE LABEL ----------------
    lx0, ly0, lx1, ly1 = OLIVE_UV["label"]
    lw, lh = lx1 - lx0, ly1 - ly0
    cotton_h = tc.make_laid_cotton_paper(tc.TEX_HI, 808)
    height.paste(cotton_h.crop((lx0, ly0, lx1, ly1)), (lx0, ly0))
    tc.draw_vgrad(albedo, (lx0, ly0 - 6, lx1, ly1 + 6), (248, 243, 230), (238, 231, 214))

    # Full-wrap embossed gold foil border bands top & bottom
    gold = (188, 152, 72)
    gold_dark = (146, 114, 46)
    forest = (26, 56, 34)
    da.rectangle((lx0, ly0 + 10, lx1, ly0 + 22), fill=gold + (255,))
    da.rectangle((lx0, ly0 + 28, lx1, ly0 + 32), fill=forest + (255,))
    da.rectangle((lx0, ly1 - 22, lx1, ly1 - 10), fill=gold + (255,))
    da.rectangle((lx0, ly1 - 32, lx1, ly1 - 28), fill=forest + (255,))
    for rbox in ((lx0, ly0 + 10, lx1, ly0 + 22), (lx0, ly1 - 22, lx1, ly1 - 10)):
        dm.rectangle(rbox, fill=208)
        dr.rectangle(rbox, fill=76)
        dh.rectangle(rbox, fill=148)

    # Front Estate Crest Panel (centered at `x = 512`, framed cleanly inside front 125° bottle face!)
    fcx = 512
    # Embossed double gold rectangular estate frame
    outer_f = (fcx - 178, ly0 + 48, fcx + 178, ly1 - 48)
    inner_f = (fcx - 166, ly0 + 60, fcx + 166, ly1 - 60)
    da.rectangle(outer_f, outline=gold + (255,), width=5)
    da.rectangle(inner_f, outline=gold_dark + (255,), width=2)
    dm.rectangle(outer_f, outline=212, width=6)
    dr.rectangle(outer_f, outline=74, width=6)
    dh.rectangle(outer_f, outline=154, width=6)

    # Estate vintage header
    tc.draw_text_tracked(da, fcx, ly0 + 94, "ESTATE GROWN • FIRST HARVEST", tc.get_font("copperplate_reg", 14), gold_dark + (255,), tracking=1.5)
    # Embossed gold serif estate title (100% readable dead-on without curving around cylinder!)
    f_napa = tc.fit_font("didot_bold", "NAPA VALLEY", 304, 46)
    tc.draw_text_centered(da, fcx, ly0 + 154, "NAPA VALLEY", f_napa, forest + (255,))
    tc.draw_text_centered(dh, fcx, ly0 + 154, "NAPA VALLEY", f_napa, (148,))
    f_est = tc.fit_font("copperplate_bold", "ESTATE", 280, 30)
    tc.draw_text_tracked(da, fcx, ly0 + 204, "ESTATE", f_est, gold_dark + (255,), tracking=6.5)

    # Botanical olive branch etching centerpiece!
    _draw_olive_branch(da, fcx, ly0 + 292, scale=0.98)

    # Product description
    da.line((fcx - 134, ly0 + 354, fcx + 134, ly0 + 354), fill=gold + (255,), width=2)
    tc.draw_text_centered(da, fcx, ly0 + 388, "Cold-Pressed", tc.get_font("didot_italic", 32), forest + (255,))
    tc.draw_text_centered(da, fcx, ly0 + 432, "EXTRA VIRGIN", tc.fit_font("baskerville_bold", "EXTRA VIRGIN", 304, 34), (28, 34, 28, 255))
    tc.draw_text_tracked(da, fcx, ly0 + 474, "OLIVE OIL", tc.get_font("copperplate_bold", 25), gold_dark + (255,), tracking=4.2)
    da.line((fcx - 102, ly0 + 502, fcx + 102, ly0 + 502), fill=gold + (255,), width=2)
    tc.draw_text_centered(da, fcx, ly0 + 530, "CALIFORNIA • 500 mL (16.9 FL OZ)", tc.fit_font("avenir_demi", "CALIFORNIA • 500 mL (16.9 FL OZ)", 306, 14), (62, 58, 48, 255))

    # Back Panel Left (`x = 16..252`): Estate Tasting Notes + Barcode
    tc.draw_text_centered(da, 134, ly0 + 96, "TASTING NOTES", tc.get_font("copperplate_bold", 20), forest + (255,))
    da.line((60, ly0 + 116, 208, ly0 + 116), fill=gold + (255,), width=2)
    notes = [
        "Pressed within 4 hours of",
        "hand-harvesting in Calistoga.",
        "Vibrant green almond aroma,",
        "buttery orchard fruit, and a",
        "clean peppery finish ideal",
        "for finishing & dipping.",
    ]
    for i, ln in enumerate(notes):
        tc.draw_text_centered(da, 134, ly0 + 148 + i * 28, ln, tc.get_font("georgia_italic", 16), (54, 52, 46, 255))
    tc.draw_text_centered(da, 134, ly0 + 356, "ACIDITY < 0.2% • COOC CERTIFIED", tc.get_font("avenir_bold", 13), gold_dark + (255,))
    tc.draw_barcode(da, (28, ly1 - 156, 238, ly1 - 54), digits="0 74821 40201 4")

    # Back Panel Right (`x = 772..1008`): Nutrition Facts
    tc.draw_nutrition_facts(
        da,
        (782, ly0 + 68, 996, ly1 - 68),
        servings="About 33 servings",
        serving_size="1 Tbsp (15mL)",
        calories="120",
        rows=[
            ("Total Fat", "14g", "18%"),
            ("  Sat. Fat", "2g", "10%"),
            ("  Monounsat.", "10g", ""),
            ("Sodium", "0mg", "0%"),
            ("Total Carb.", "0g", "0%"),
            ("Protein", "0g", "0%"),
        ],
    )

    # Tactile cotton-paper tint across label
    lbl_crop = albedo.crop((lx0, ly0, lx1, ly1))
    lbl_crop = tc.apply_paper_tint(lbl_crop, cotton_h.crop((lx0, ly0, lx1, ly1)), amount=0.055)
    albedo.paste(lbl_crop, (lx0, ly0))
    da = ImageDraw.Draw(albedo)

    # ---------------- 2. GLEAMING BRUSHED GOLD FOIL NECK CAPSULE (`orm.b = 228, orm.g = 52`) ----------------
    cx0, cy0, cx1, cy1 = OLIVE_UV["capsule_skirt"]
    foil_h = tc.make_brushed_metal_height(tc.TEX_HI, 809, horizontal=True)
    crinkle_f = tc.make_foil_crinkle_height(tc.TEX_HI, 811)
    foil_mix = Image.blend(foil_h, crinkle_f, 0.35)
    height.paste(foil_mix.crop((cx0, cy0, cx1, cy1)), (cx0, cy0))
    tc.draw_vgrad(albedo, (cx0, cy0 - 6, cx1, cy1 + 6), (222, 188, 96), (186, 152, 68))
    dm.rectangle((cx0, cy0 - 6, cx1, cy1 + 6), fill=228)  # Gleaming metallic gold foil!
    dr.rectangle((cx0, cy0 - 6, cx1, cy1 + 6), fill=52)   # Crisp specular foil sheen!
    tear_y = cy0 + 48
    da.rectangle((cx0, tear_y, cx1, tear_y + 10), fill=(236, 204, 114, 255))
    dh.rectangle((cx0, tear_y, cx1, tear_y + 10), fill=164)
    dao.line((cx0, tear_y + 12, cx1, tear_y + 12), fill=186, width=4)
    tc.draw_text_tracked(da, 512, cy0 + 118, "NAPA VALLEY ESTATE", tc.get_font("copperplate_bold", 22), (108, 82, 26, 255), tracking=3.0)
    dh.rectangle((340, cy0 + 104, 684, cy0 + 132), fill=146)

    # Capsule top disc
    tx, ty, tr = OLIVE_UV["capsule_top"]
    da.ellipse((tx - tr - 6, ty - tr - 6, tx + tr + 6, ty + tr + 6), fill=(216, 182, 92, 255))
    dm.ellipse((tx - tr - 6, ty - tr - 6, tx + tr + 6, ty + tr + 6), fill=228)
    dr.ellipse((tx - tr - 6, ty - tr - 6, tx + tr + 6, ty + tr + 6), fill=50)
    da.ellipse((tx - tr + 14, ty - tr + 14, tx + tr - 14, ty + tr - 14), outline=(142, 112, 42, 255), width=3)
    dh.ellipse((tx - tr + 14, ty - tr + 14, tx + tr - 14, ty + tr - 14), outline=158, width=4)
    tc.draw_text_centered(da, tx, ty - 10, "NAPA", tc.get_font("copperplate_bold", 20), (116, 88, 28, 255))
    tc.draw_text_centered(da, tx, ty + 14, "ESTATE", tc.get_font("copperplate_reg", 15), (116, 88, 28, 255))

    # Deep rich Tuscan cold-pressed golden-olive oil interior swatch
    ox0, oy0, ox1, oy1 = OLIVE_UV["oil_swatch"]
    tc.draw_vgrad(albedo, (ox0, oy0, ox1, oy1), (88, 98, 20), (54, 64, 12))
    dr.rectangle((ox0, oy0, ox1, oy1), fill=38)

    return tc.save_pbr_set("olive-oil-bottle", albedo, height, ao, rough, metal, normal_strength=2.9)


# ==============================================================================
# 6. SOUP CANS (2 SKUs)
# ==============================================================================

SOUP_CONFIGS: dict[str, dict[str, Any]] = {
    "soup-chowder": {
        "kind": "chowder",
        "brand_top": "FISHERMAN'S WHARF",
        "title": "CLAM CHOWDER",
        "sub": "NEW ENGLAND & SF SOURDOUGH STYLE • CREAMY",
        "net_wt": "NET WT 18.5 OZ (524g)",
        "top_bg": (20, 44, 82),
        "bot_bg": (244, 236, 218),
        "accent": (184, 42, 36),
        "gold": (212, 172, 82),
        "title_col": (20, 42, 78),
        "calories": "220",
        "barcode": "0 74821 60112 7",
        "seed": 901,
    },
    "soup-tomato": {
        "kind": "tomato",
        "brand_top": "SONOMA HEIRLOOM",
        "title": "TOMATO BISQUE",
        "sub": "ORGANIC VINE-RIPENED • SWEET CREAM & BASIL",
        "net_wt": "NET WT 18.5 OZ (524g)",
        "top_bg": (176, 30, 26),
        "bot_bg": (246, 238, 220),
        "accent": (36, 88, 44),
        "gold": (216, 174, 74),
        "title_col": (152, 24, 22),
        "calories": "160",
        "barcode": "0 74821 60128 8",
        "seed": 902,
    },
}


def generate_soup_textures(sku: str) -> dict[str, dict[str, Any]]:
    """Build 512x512 albedo, normal, and ORM maps for one ribbed tinplate soup can."""
    cfg = SOUP_CONFIGS[sku]
    albedo, height, ao, rough, metal = tc.make_blank_pbr(base_rough=126, base_metal=0, base_ao=248, base_height=128)
    albedo.paste((210, 214, 218, 255), (0, 0, tc.TEX_HI, tc.TEX_HI))
    da = ImageDraw.Draw(albedo)
    dh = ImageDraw.Draw(height)
    dao = ImageDraw.Draw(ao)
    dr = ImageDraw.Draw(rough)
    dm = ImageDraw.Draw(metal)

    # ---------------- 1. 360° LITHO PAPER WRAP LABEL (front at x=512) ----------------
    lx0, ly0, lx1, ly1 = SOUP_UV["label"]
    lh = ly1 - ly0
    split_y = ly0 + int(lh * 0.44)
    # Classic two-tone heritage soup-can color blocking (bold top half, cream bottom half)
    da.rectangle((lx0, ly0 - 4, lx1, split_y), fill=cfg["top_bg"] + (255,))
    da.rectangle((lx0, split_y, lx1, ly1 + 4), fill=cfg["bot_bg"] + (255,))
    # Gold divider band + accent pinstripe
    da.rectangle((lx0, split_y - 8, lx1, split_y + 4), fill=cfg["gold"] + (255,))
    da.rectangle((lx0, split_y + 4, lx1, split_y + 9), fill=cfg["accent"] + (255,))
    dm.rectangle((lx0, split_y - 8, lx1, split_y + 4), fill=175)
    dr.rectangle((lx0, split_y - 8, lx1, split_y + 4), fill=68)

    # Front Hero Composition centered at `x = 512`, tightened inside front 120° cylinder arc (`±160 px`)!
    fcx = 512
    tc.draw_text_tracked(da, fcx, ly0 + 28, "SF CANNERY • EST. 1936", tc.get_font("avenir_demi", 13), cfg["gold"] + (255,), tracking=1.6)
    f_bt = tc.fit_font("clarendon_black", cfg["brand_top"], 312, 36)
    tc.draw_text_centered(da, fcx, ly0 + 78, cfg["brand_top"], f_bt, (254, 248, 234, 255), shadow_offset=(2, 3), shadow_fill=(0, 0, 0, 90))

    # Central circular illustration medallion bridging top & bottom halves!
    mcx, mcy, mr = fcx, split_y + 2, 70
    da.ellipse((mcx - mr, mcy - mr, mcx + mr, mcy + mr), fill=(252, 246, 232, 255), outline=cfg["gold"] + (255,), width=6)
    dm.ellipse((mcx - mr, mcy - mr, mcx + mr, mcy + mr), outline=185, width=6)
    dr.ellipse((mcx - mr, mcy - mr, mcx + mr, mcy + mr), fill=72)
    if cfg["kind"] == "chowder":
        # Stylized creamy clam chowder in sourdough bread bowl + wisps of steam!
        da.pieslice((mcx - 48, mcy - 16, mcx + 48, mcy + 50), start=0, end=180, fill=(182, 126, 58, 255), outline=(126, 78, 28, 255), width=3)
        da.ellipse((mcx - 46, mcy - 22, mcx + 46, mcy + 18), fill=(246, 236, 206, 255), outline=(168, 114, 48, 255), width=3)
        # Diced potato & clam chunks + parsley flecks
        for dx, dy in [(-18, -4), (6, -6), (22, 0), (-6, 6), (12, 8)]:
            da.ellipse((mcx + dx - 6, mcy + dy - 4, mcx + dx + 6, mcy + dy + 4), fill=(226, 206, 168, 255))
        for dx, dy in [(-10, -8), (14, -2), (-2, 2), (2, -10)]:
            da.ellipse((mcx + dx - 3, mcy + dy - 2, mcx + dx + 3, mcy + dy + 2), fill=(38, 112, 46, 255))
        for sx in (-16, 0, 16):
            da.arc((mcx + sx - 8, mcy - 54, mcx + sx + 8, mcy - 24), start=110, end=270, fill=(154, 174, 198, 200), width=3)
    else:
        # Plump heirloom crimson tomato + golden swirl cream + basil leaf
        da.ellipse((mcx - 44, mcy - 34, mcx + 44, mcy + 44), fill=(208, 36, 26, 255), outline=(136, 18, 14, 255), width=3)
        da.ellipse((mcx - 28, mcy - 24, mcx - 6, mcy - 4), fill=(246, 134, 116, 175))
        # Star calyx & fresh green basil leaf
        da.polygon([(mcx, mcy - 48), (mcx + 12, mcy - 28), (mcx, mcy - 22), (mcx - 12, mcy - 28)], fill=(42, 116, 46, 255))
        da.ellipse((mcx + 8, mcy - 42, mcx + 42, mcy - 18), fill=(52, 134, 54, 255), outline=(28, 76, 30, 255), width=2)

    # Bold lower product title & subtitle (100% readable inside front 120° cylinder arc!)
    f_tit = tc.fit_font("din_cond", cfg["title"], 298, 52)
    tc.draw_text_centered(da, fcx, split_y + 104, cfg["title"], f_tit, cfg["title_col"] + (255,))
    tc.draw_text_centered(da, fcx, split_y + 148, cfg["sub"], tc.fit_font("avenir_demi", cfg["sub"], 312, 13), (48, 46, 42, 255))
    # Red/Green Net Weight pill badge
    da.rounded_rectangle((fcx - 114, ly1 - 48, fcx + 114, ly1 - 14), radius=14, fill=cfg["accent"] + (255,))
    tc.draw_text_centered(da, fcx, ly1 - 31, cfg["net_wt"], tc.get_font("helv_bold", 15), (254, 250, 240, 255))

    # Right wrap side (`x = 768..1016`): Nutrition Facts
    tc.draw_nutrition_facts(
        da,
        (782, ly0 + 22, 996, ly1 - 22),
        servings="About 2 servings",
        serving_size="1 cup (245g)",
        calories=cfg["calories"],
        rows=[
            ("Total Fat", "9g" if cfg["kind"] == "chowder" else "5g", "12%" if cfg["kind"] == "chowder" else "6%"),
            ("Sodium", "640mg", "28%"),
            ("Total Carb.", "22g", "8%"),
            ("  Dietary Fiber", "2g", "7%"),
            ("Protein", "8g" if cfg["kind"] == "chowder" else "4g", "16%" if cfg["kind"] == "chowder" else "8%"),
        ],
    )

    # Left wrap side (`x = 12..256`): Heating Directions (all neatly on dark header in crisp cream!) + Barcode
    tc.draw_text_centered(da, 134, ly0 + 40, "HEATING DIRECTIONS", tc.get_font("din_cond", 24), cfg["gold"] + (255,))
    for i, ln in enumerate([
        "STOVETOP: Pour into saucepan.",
        "Heat gently over medium-low,",
        "stirring occasionally until hot.",
        "Do not boil. Serve with crusty",
        "San Francisco sourdough bread!",
    ]):
        ly_i = ly0 + 72 + i * 22
        col_i = (248, 242, 226, 255) if ly_i < split_y - 10 else (46, 44, 40, 255)
        tc.draw_text_centered(da, 134, ly_i, ln, tc.get_font("avenir_demi", 13), col_i)
    tc.draw_barcode(da, (26, ly1 - 132, 242, ly1 - 22), digits=cfg["barcode"])

    # Horizontal beaded side ribs baked into height + AO across entire 360° wrap!
    rib_fracs = (0.20, 0.36, 0.52, 0.68, 0.84)
    for rf in rib_fracs:
        ry = int(ly0 + rf * lh)
        dh.rectangle((lx0, ry - 5, lx1, ry + 5), fill=90)
        dh.rectangle((lx0, ry - 11, lx1, ry - 5), fill=152)
        dh.rectangle((lx0, ry + 5, lx1, ry + 11), fill=152)
        dao.rectangle((lx0, ry - 4, lx1, ry + 4), fill=198)
    height = height.filter(ImageFilter.GaussianBlur(radius=1.0))
    dh = ImageDraw.Draw(height)

    # ---------------- 2. ROLLED TINPLATE STEEL CHIMES & STAMPED LIDS (`orm.b = 230`) ----------------
    mx0, my0, mx1, my1 = SOUP_UV["metal_rim"]
    brush_h = tc.make_brushed_metal_height(tc.TEX_HI, cfg["seed"] + 33, horizontal=True)
    tc.draw_vgrad(albedo, (mx0, my0 - 4, mx1, my1 + 4), (218, 222, 228), (174, 180, 188))
    height.paste(brush_h.crop((mx0, my0, mx1, my1)), (mx0, my0))
    dm.rectangle((mx0, my0 - 4, mx1, my1 + 4), fill=230)  # Brief orm.b = 230!
    dr.rectangle((mx0, my0 - 4, mx1, my1 + 4), fill=68)

    # Top & Bottom stamped concentric steel lids
    for key, is_top in (("lid_top", True), ("lid_bottom", False)):
        cx, cy, rad = SOUP_UV[key]
        da.ellipse((cx - rad - 8, cy - rad - 8, cx + rad + 8, cy + rad + 8), fill=(204, 208, 214, 255))
        dm.ellipse((cx - rad - 8, cy - rad - 8, cx + rad + 8, cy + rad + 8), fill=230)
        dr.ellipse((cx - rad - 8, cy - rad - 8, cx + rad + 8, cy + rad + 8), fill=72)
        # Stamped concentric expansion beads (real canned-soup lid detail!)
        for f_rad in (0.86, 0.68, 0.50, 0.30):
            rr = int(rad * f_rad)
            da.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), outline=(156, 162, 170, 255), width=4)
            dh.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), outline=84, width=8)
            dh.ellipse((cx - rr + 7, cy - rr + 7, cx + rr - 7, cy + rr - 7), outline=168, width=6)
            dao.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), outline=186, width=6)
        if is_top:
            # Inkjet stamped expiration lot code on top lid
            tc.draw_text_centered(da, cx, cy - 12, "BEST BY OCT 2028", tc.get_font("din_alt", 18), (64, 68, 74, 195))
            tc.draw_text_centered(da, cx, cy + 14, f"SF CANNERY L{cfg['seed']}", tc.get_font("din_alt", 16), (64, 68, 74, 185))

    return tc.save_pbr_set(sku, albedo, height, ao, rough, metal, normal_strength=3.0)
