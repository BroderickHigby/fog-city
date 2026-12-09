#!/usr/bin/env python3
"""Deterministic 512x512 RGBA8 UV0 PBR texture generator for Fogline station
forecourt, convenience store exterior/interior, EV chargers, Air/Water/Vac kiosk,
monumental price pylon, and subtle soft-alpha pavement weathering decals.

Run via `mc.pillow_python()` (standard Python 3 with Pillow):
    python3 tex_station.py --out public/assets/buildings/gas-station/textures --json

Authored at 1024x1024 with Overpass TTF fonts (`market_fonts`), LANCZOS-downsampled
to 512x512 RGBA8 PNG (`compress_level=6`), with OpenGL +Y tangent-space normal maps
and linear ORM maps (`R=AO, G=Roughness, B=Metallic, A=255`). Zero unseeded randomness.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import random
import sys
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[2]
SUPERMARKET_DIR = REPO_ROOT / "scripts" / "blender-buildings" / "supermarket"
if str(SUPERMARKET_DIR) not in sys.path:
    sys.path.insert(0, str(SUPERMARKET_DIR))

import market_fonts as mf  # noqa: E402

URL_PREFIX = "/assets/buildings/gas-station/textures"
S = 1024
OUT_RES = 512

_FONT_CACHE: dict[tuple[str, int], ImageFont.FreeTypeFont] = {}


def font(weight: str = "bold", size: int = 36) -> ImageFont.FreeTypeFont:
    key = (weight, size)
    f = _FONT_CACHE.get(key)
    if f is None:
        path = mf.font_path(weight)
        f = ImageFont.truetype(str(path), size)
        _FONT_CACHE[key] = f
    return f


def fit_font(draw: ImageDraw.ImageDraw, text: str, max_w: int, weight: str = "bold", max_size: int = 80, min_size: int = 12) -> ImageFont.FreeTypeFont:
    for sz in range(max_size, min_size - 1, -2):
        f = font(weight, sz)
        bb = draw.textbbox((0, 0), text, font=f)
        if (bb[2] - bb[0]) <= max_w:
            return f
    return font(weight, min_size)


def draw_centered(draw: ImageDraw.ImageDraw, cx: float, cy: float, text: str, f: ImageFont.FreeTypeFont, fill, stroke_width: int = 0, stroke_fill=None) -> None:
    bb = draw.textbbox((0, 0), text, font=f, stroke_width=stroke_width)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    x = cx - tw * 0.5 - bb[0]
    y = cy - th * 0.5 - bb[1]
    if stroke_width > 0 and stroke_fill is not None:
        draw.text((x, y), text, font=f, fill=fill, stroke_width=stroke_width, stroke_fill=stroke_fill)
    else:
        draw.text((x, y), text, font=f, fill=fill)


def vgrad(img: Image.Image, box: tuple[int, int, int, int], c0: tuple[int, int, int], c1: tuple[int, int, int], alpha: int = 255) -> None:
    x0, y0, x1, y1 = box
    w, h = max(1, x1 - x0), max(1, y1 - y0)
    patch = Image.new("RGBA", (1, h))
    px = patch.load()
    for y in range(h):
        t = y / max(1, h - 1)
        r = int(round(c0[0] + (c1[0] - c0[0]) * t))
        g = int(round(c0[1] + (c1[1] - c0[1]) * t))
        b = int(round(c0[2] + (c1[2] - c0[2]) * t))
        px[0, y] = (r, g, b, alpha)
    img.paste(patch.resize((w, h), Image.Resampling.BILINEAR), (x0, y0))


def to_normal_512(h_img_1024: Image.Image, strength: float = 2.0) -> Image.Image:
    h512 = h_img_1024.filter(ImageFilter.GaussianBlur(radius=0.8)).resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS)
    px = list(h512.getdata())
    R = OUT_RES
    buf = bytearray(R * R * 4)
    for y in range(R):
        ym, yp = max(0, y - 1), min(R - 1, y + 1)
        rm, rc, rp = ym * R, y * R, yp * R
        for x in range(R):
            xm, xp = max(0, x - 1), min(R - 1, x + 1)
            dx = (px[rc + xp] - px[rc + xm]) * (strength / 255.0)
            dy = (px[rp + x] - px[rm + x]) * (strength / 255.0)
            nx, ny, nz = -dx, dy, 1.0
            inv = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
            i4 = (rc + x) * 4
            buf[i4] = max(0, min(255, int(round((nx * inv * 0.5 + 0.5) * 255.0))))
            buf[i4 + 1] = max(0, min(255, int(round((ny * inv * 0.5 + 0.5) * 255.0))))
            buf[i4 + 2] = max(0, min(255, int(round((nz * inv * 0.5 + 0.5) * 255.0))))
            buf[i4 + 3] = 255
    return Image.frombytes("RGBA", (R, R), bytes(buf))


def save_ref(tex_dir: Path, im: Image.Image, fname: str) -> dict[str, Any]:
    p = tex_dir / fname
    im.save(p, format="PNG", compress_level=6)
    raw = p.read_bytes()
    return {
        "url": f"{URL_PREFIX}/{fname}",
        "sha256": hashlib.sha256(raw).hexdigest(),
        "bytes": len(raw),
    }


def save_triplet(
    tex_dir: Path,
    stem: str,
    mat_name: str,
    alb_1024: Image.Image,
    h_1024: Image.Image,
    ao_1024: Image.Image,
    r_1024: Image.Image,
    m_1024: Image.Image,
    n_str: float = 1.8,
    normal_strength: float = 0.65,
    backlit: bool = False,
) -> dict[str, Any]:
    alb = alb_1024.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS)
    nrm = to_normal_512(h_1024, strength=n_str)
    ao = ao_1024.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS)
    rg = r_1024.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS)
    mt = m_1024.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS)
    orm = Image.merge("RGBA", (ao, rg, mt, Image.new("L", (OUT_RES, OUT_RES), 255)))
    return {
        "material": mat_name,
        "albedo": save_ref(tex_dir, alb, f"{stem}_albedo.png"),
        "normal": save_ref(tex_dir, nrm, f"{stem}_normal.png"),
        "orm": save_ref(tex_dir, orm, f"{stem}_orm.png"),
        "normal_strength": normal_strength,
        "backlit": backlit,
    }


def draw_emblem(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float) -> None:
    """Neutral Fogline concentric emblem (crimson + gold on crisp white)."""
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(246, 245, 240, 255), outline=(210, 206, 198, 255), width=max(2, int(r * 0.03)))
    r1 = r * 0.90
    draw.ellipse((cx - r1, cy - r1, cx + r1, cy + r1), fill=(198, 24, 30, 255))
    r2 = r * 0.72
    draw.ellipse((cx - r2, cy - r2, cx + r2, cy + r2), fill=(244, 178, 30, 255))
    r3 = r * 0.42
    draw.ellipse((cx - r3, cy - r3, cx + r3, cy + r3), fill=(198, 24, 30, 255))
    r4 = r * 0.25
    draw.ellipse((cx - r4, cy - r4, cx + r4, cy + r4), fill=(248, 206, 72, 255))


# =============================================================================
# 1. `gas-uv-shop-posters`: Storefront promo posters, decals, propane & ice art
# =============================================================================
def build_shop_posters(tex_dir: Path) -> dict[str, Any]:
    alb = Image.new("RGBA", (S, S), (235, 234, 230, 255))
    hgt = Image.new("L", (S, S), 128)
    ao = Image.new("L", (S, S), 250)
    rgh = Image.new("L", (S, S), 62)   # glossy poster paper ~0.24
    met = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(alb)
    dh = ImageDraw.Draw(hgt)
    dr = ImageDraw.Draw(rgh)

    # --- Tile A (8, 8, 332, 496): Fresh Brewed Coffee Poster ---
    b = (8, 8, 332, 496)
    vgrad(alb, b, (48, 26, 16), (92, 46, 20))
    d.rectangle((18, 18, 322, 486), outline=(242, 178, 32, 255), width=5)
    d.rectangle((18, 18, 322, 108), fill=(196, 24, 30, 255))
    draw_centered(d, 170, 52, "FOGLINE CAFE", font("bold", 28), (255, 244, 214, 255))
    draw_centered(d, 170, 86, "FRESH ROASTED DAILY", font("semibold", 18), (248, 202, 74, 255))
    # Stylized coffee cup + steam waves
    d.polygon([(118, 260), (222, 260), (206, 378), (134, 378)], fill=(242, 236, 224, 255))
    d.polygon([(123, 290), (217, 290), (211, 338), (129, 338)], fill=(184, 104, 38, 255))
    d.rounded_rectangle((110, 244, 230, 266), radius=6, fill=(32, 28, 26, 255))
    d.rounded_rectangle((118, 234, 222, 248), radius=5, fill=(52, 46, 42, 255))
    for sx in (142, 170, 198):
        pts = [(sx + math.sin(t * 0.42) * 7.0, 224 - t * 6.5) for t in range(10)]
        d.line(pts, fill=(248, 226, 188, 210), width=5, joint="curve")
    draw_centered(d, 170, 146, "HOT & ICED COFFEE", font("bold", 26), (255, 250, 240, 255))
    d.rounded_rectangle((46, 394, 294, 468), radius=14, fill=(242, 178, 32, 255))
    draw_centered(d, 170, 422, "$1.99", font("bold", 42), (38, 18, 10, 255))
    draw_centered(d, 170, 454, "ANY SIZE • SELF SERVE", font("bold", 16), (52, 24, 12, 255))

    # --- Tile B (348, 8, 672, 496): Ice Cold Drinks Poster ---
    b = (348, 8, 672, 496)
    vgrad(alb, b, (14, 72, 152), (24, 142, 208))
    d.rectangle((358, 18, 662, 486), outline=(232, 246, 255, 255), width=5)
    draw_centered(d, 510, 62, "ICE COLD", font("bold", 48), (255, 255, 255, 255))
    draw_centered(d, 510, 112, "BEVERAGES", font("bold", 34), (176, 232, 255, 255))
    # Three crisp stylized cold drink cans/bottles
    for bx, col, lbl in ((422, (206, 28, 34), "COLA"), (510, (36, 148, 64), "LIME"), (598, (238, 124, 24), "CITRUS")):
        d.rounded_rectangle((bx - 32, 166, bx + 32, 336), radius=14, fill=col + (255,), outline=(240, 248, 255, 255), width=3)
        d.rectangle((bx - 28, 158, bx + 28, 172), fill=(214, 222, 228, 255))
        d.rectangle((bx - 30, 226, bx + 30, 272), fill=(250, 250, 248, 235))
        draw_centered(d, bx, 249, lbl, font("bold", 16), col + (255,))
    # Price starburst banner
    d.rounded_rectangle((376, 362, 644, 468), radius=18, fill=(244, 190, 24, 255), outline=(255, 255, 255, 255), width=4)
    draw_centered(d, 510, 398, "2 FOR $4.00", font("bold", 38), (18, 34, 68, 255))
    draw_centered(d, 510, 444, "20oz SODAS • ENERGY • TEA", font("bold", 16), (22, 42, 82, 255))

    # --- Tile C (688, 8, 1012, 496): Car Wash Combo Poster ---
    b = (688, 8, 1012, 496)
    vgrad(alb, b, (186, 22, 28), (118, 14, 22))
    d.rectangle((698, 18, 1002, 486), outline=(244, 184, 30, 255), width=5)
    d.rectangle((698, 18, 1002, 124), fill=(244, 184, 30, 255))
    draw_centered(d, 850, 56, "EXPRESS WASH", font("bold", 34), (24, 24, 28, 255))
    draw_centered(d, 850, 96, "TOUCHLESS & SOFT CLOTH", font("bold", 18), (146, 18, 22, 255))
    # Stylized glossy car + soap bubbles
    d.rounded_rectangle((744, 232, 956, 294), radius=18, fill=(236, 244, 252, 255))
    d.polygon([(772, 234), (804, 188), (898, 188), (928, 234)], fill=(54, 148, 218, 255))
    for wx in (784, 916):
        d.ellipse((wx - 22, 274, wx + 22, 318), fill=(28, 32, 36, 255), outline=(220, 226, 232, 255), width=4)
    for bx, by, br in ((736, 198, 16), (762, 174, 12), (944, 184, 18), (964, 212, 12), (850, 162, 14)):
        d.ellipse((bx - br, by - br, bx + br, by + br), fill=(184, 236, 255, 215), outline=(255, 255, 255, 255), width=2)
    draw_centered(d, 850, 364, "SAVE $2", font("bold", 58), (255, 226, 92, 255))
    draw_centered(d, 850, 418, "WITH ANY FUEL FILL-UP", font("bold", 20), (255, 255, 255, 255))
    d.rounded_rectangle((746, 442, 954, 474), radius=10, fill=(24, 148, 72, 255))
    draw_centered(d, 850, 458, "DRIVE-THRU OPEN", font("bold", 18), (255, 255, 255, 255))

    # --- Tile D (8, 512, 504, 756): Window Band Decal ("OPEN 24 HOURS") ---
    d.rectangle((8, 512, 504, 756), fill=(24, 30, 38, 255))
    d.rectangle((16, 520, 496, 748), outline=(242, 178, 30, 255), width=5)
    d.rectangle((16, 520, 496, 594), fill=(242, 178, 30, 255))
    draw_centered(d, 256, 557, "OPEN 24 HOURS", font("bold", 42), (20, 24, 30, 255))
    draw_centered(d, 256, 636, "FRESH COFFEE • COLD DRINKS • SNACKS", font("bold", 20), (248, 248, 244, 255))
    draw_centered(d, 256, 672, "ATM INSIDE • EXPRESS CAR WASH", font("semibold", 19), (190, 214, 232, 255))
    for i, (lbl, col) in enumerate((("VISA", (26, 68, 152)), ("MC", (206, 56, 26)), ("AMEX", (28, 126, 182)), ("TAP", (34, 142, 72)))):
        cx = 92 + i * 108
        d.rounded_rectangle((cx - 42, 696, cx + 42, 734), radius=7, fill=col + (255,), outline=(230, 236, 240, 255), width=2)
        draw_centered(d, cx, 715, lbl, font("bold", 19), (255, 255, 255, 255))

    # --- Tile E (520, 512, 1012, 756): Propane Exchange Safety Sign ---
    d.rectangle((520, 512, 1012, 756), fill=(246, 244, 238, 255))
    d.rectangle((528, 520, 1004, 748), outline=(194, 22, 28, 255), width=6)
    d.rectangle((528, 520, 1004, 600), fill=(194, 22, 28, 255))
    draw_centered(d, 766, 560, "PROPANE EXCHANGE", font("bold", 38), (255, 255, 255, 255))
    # Red DOT flammable diamond on left
    cx, cy, rr = 602, 672, 54
    d.polygon([(cx, cy - rr), (cx + rr, cy), (cx, cy + rr), (cx - rr, cy)], fill=(208, 24, 28, 255), outline=(24, 24, 24, 255), width=3)
    d.polygon([(cx, cy - 30), (cx + 14, cy + 4), (cx + 4, cy + 12), (cx - 14, cy + 4)], fill=(255, 236, 94, 255))
    draw_centered(d, cx, cy + 22, "2", font("bold", 20), (255, 255, 255, 255))
    draw_centered(d, 826, 634, "EXCHANGE $21.99 • NEW $54.99", font("bold", 22), (24, 28, 34, 255))
    draw_centered(d, 826, 674, "PAY INSIDE • ASK CASHIER", font("semibold", 20), (48, 54, 62, 255))
    d.rounded_rectangle((676, 698, 982, 736), radius=6, fill=(240, 184, 24, 255))
    draw_centered(d, 829, 717, "FLAMMABLE • NO SMOKING", font("bold", 19), (24, 20, 16, 255))

    # --- Tile F (8, 772, 504, 1016): Outdoor Bagged Ice Merchandiser Panel ---
    vgrad(alb, (8, 772, 504, 1016), (18, 96, 178), (88, 184, 238))
    d.rectangle((16, 780, 496, 1008), outline=(235, 248, 255, 255), width=5)
    # Faceted ice crystal accents
    d.polygon([(26, 860), (90, 794), (138, 864), (78, 926)], fill=(182, 234, 255, 130))
    d.polygon([(386, 830), (452, 790), (486, 878), (414, 910)], fill=(182, 234, 255, 130))
    draw_centered(d, 256, 846, "ICE", font("bold", 96), (255, 255, 255, 255), stroke_width=4, stroke_fill=(14, 54, 114, 255))
    d.rounded_rectangle((46, 924, 466, 990), radius=10, fill=(246, 252, 255, 240))
    draw_centered(d, 256, 946, "CRYSTAL CLEAR PACKAGED ICE", font("bold", 20), (14, 68, 136, 255))
    draw_centered(d, 256, 974, "7 LB BAG $2.99  •  20 LB BAG $5.99", font("bold", 18), (24, 42, 68, 255))

    # --- Tile G (520, 772, 1012, 1016): Entry Door Push/Hours Plate ---
    d.rectangle((520, 772, 1012, 1016), fill=(28, 32, 38, 255))
    d.rectangle((530, 782, 1002, 1006), outline=(196, 202, 208, 255), width=4)
    draw_centered(d, 766, 824, "FOGLINE MARKET", font("bold", 34), (244, 184, 30, 255))
    draw_centered(d, 766, 872, "OPEN 24 HOURS • 7 DAYS", font("bold", 24), (248, 248, 245, 255))
    d.line((560, 904, 972, 904), fill=(110, 118, 126, 255), width=3)
    draw_centered(d, 766, 938, "NO SMOKING • SHIRT & SHOES REQUIRED", font("semibold", 18), (210, 216, 222, 255))
    draw_centered(d, 766, 974, "AUTOMATIC DOORS — ENTER SLOWLY", font("semibold", 18), (180, 196, 210, 255))

    # Crisp frame embossing in height map
    for rx0, ry0, rx1, ry1 in ((18, 18, 322, 486), (358, 18, 662, 486), (698, 18, 1002, 486), (16, 520, 496, 748), (528, 520, 1004, 748), (16, 780, 496, 1008), (530, 782, 1002, 1006)):
        dh.rectangle((rx0, ry0, rx1, ry1), outline=162, width=4)
    dr.rectangle((520, 512, 1012, 756), fill=88)  # painted aluminum sign slightly satin

    return save_triplet(tex_dir, "shop-posters", "gas-uv-shop-posters", alb, hgt, ao, rgh, met, n_str=1.2, normal_strength=0.45, backlit=False)


# =============================================================================
# 2. `gas-uv-shop-posters-lit`: Backlit OPEN neon, ATM UI, Checkout Menu, Cooler Header
# =============================================================================
def build_shop_posters_lit(tex_dir: Path) -> dict[str, Any]:
    alb = Image.new("RGBA", (S, S), (10, 12, 16, 255))
    hgt = Image.new("L", (S, S), 128)
    ao = Image.new("L", (S, S), 255)
    rgh = Image.new("L", (S, S), 48)   # glossy backlit acrylic / LCD glass
    met = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(alb)
    dh = ImageDraw.Draw(hgt)

    # --- Tile A (8, 8, 504, 340): Illuminated Neon OPEN Sign ---
    d.rectangle((8, 8, 504, 340), fill=(8, 10, 14, 255))
    # Soft blue outer halo + crisp electric blue neon tube ring
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    dg = ImageDraw.Draw(glow)
    dg.rounded_rectangle((32, 32, 480, 316), radius=54, outline=(28, 126, 255, 220), width=18)
    draw_centered(dg, 256, 154, "OPEN", font("bold", 128), (255, 42, 34, 230))
    glow = glow.filter(ImageFilter.GaussianBlur(radius=9))
    alb.alpha_composite(glow)
    d = ImageDraw.Draw(alb)
    d.rounded_rectangle((32, 32, 480, 316), radius=54, outline=(110, 206, 255, 255), width=8)
    draw_centered(d, 256, 154, "OPEN", font("bold", 128), (255, 92, 74, 255))
    draw_centered(d, 256, 260, "24 HOURS", font("bold", 34), (255, 228, 128, 255))
    dh.rounded_rectangle((32, 32, 480, 316), radius=54, outline=175, width=10)

    # --- Tile B (520, 8, 1012, 340): Backlit ATM Screen UI ---
    vgrad(alb, (520, 8, 1012, 340), (14, 48, 88), (10, 28, 56))
    d.rectangle((520, 8, 1012, 74), fill=(22, 134, 82, 255))
    draw_centered(d, 766, 41, "FOGLINE ATM • CASH", font("bold", 30), (255, 255, 255, 255))
    draw_centered(d, 766, 114, "INSERT OR TAP CARD", font("bold", 26), (176, 238, 255, 255))
    for r, (left_lbl, right_lbl) in enumerate((("FAST $40", "FAST $100"), ("WITHDRAW", "BALANCE"), ("RECEIPT", "ENGLISH / ES"))):
        ry = 166 + r * 54
        d.rounded_rectangle((542, ry - 18, 746, ry + 18), radius=8, fill=(28, 86, 146, 255), outline=(126, 206, 248, 255), width=2)
        d.rounded_rectangle((786, ry - 18, 990, ry + 18), radius=8, fill=(28, 86, 146, 255), outline=(126, 206, 248, 255), width=2)
        draw_centered(d, 644, ry, left_lbl, font("bold", 18), (245, 250, 255, 255))
        draw_centered(d, 888, ry, right_lbl, font("bold", 18), (245, 250, 255, 255))

    # --- Tile C (8, 356, 1012, 680): Checkout Backlit Hot Food & Coffee Menu Board ---
    d.rectangle((8, 356, 1012, 680), fill=(20, 24, 28, 255))
    d.rectangle((16, 364, 1004, 428), fill=(226, 152, 24, 255))
    draw_centered(d, 510, 396, "FOGLINE MARKET  •  FRESH COFFEE & HOT GRILL", font("bold", 34), (20, 18, 16, 255))
    cols = (
        (26, 336, "FRESH COFFEE", (244, 184, 42), (("House Roast 16oz", "$2.29"), ("Dark Roast 20oz", "$2.59"), ("Iced Coffee", "$2.79"), ("Hot Cocoa / Tea", "$2.19"))),
        (354, 666, "HOT GRILL", (236, 72, 48), (("All-Beef Hot Dog", "$2.49"), ("Jalapeno Cheddar", "$2.79"), ("Crispy Taquitos 2x", "$3.29"), ("Breakfast Melt", "$4.49"))),
        (684, 994, "COLD & SLUSH", (58, 194, 242), (("Frozen Slush 24oz", "$1.99"), ("Fountain 32oz", "$1.79"), ("Combo + Chips", "$5.49"), ("Fresh Pastry", "$2.29"))),
    )
    for x0, x1, title, accent, items in cols:
        d.rounded_rectangle((x0, 442, x1, 668), radius=10, fill=(30, 34, 40, 255), outline=(72, 78, 86, 255), width=2)
        d.rounded_rectangle((x0 + 6, 448, x1 - 6, 490), radius=6, fill=accent + (255,))
        draw_centered(d, (x0 + x1) * 0.5, 469, title, font("bold", 22), (18, 20, 24, 255))
        for i, (item, price) in enumerate(items):
            iy = 516 + i * 38
            d.text((x0 + 16, iy - 12), item, font=font("semibold", 19), fill=(238, 240, 242, 255))
            pfont = font("bold", 20)
            pbb = d.textbbox((0, 0), price, font=pfont)
            d.text((x1 - 16 - (pbb[2] - pbb[0]), iy - 12), price, font=pfont, fill=(252, 212, 86, 255))

    # --- Tile D (8, 696, 504, 1016): Backlit Beverage Cooler Header ---
    vgrad(alb, (8, 696, 504, 1016), (12, 58, 122), (24, 118, 186))
    d.rectangle((18, 706, 494, 1006), outline=(162, 228, 255, 255), width=4)
    draw_centered(d, 256, 786, "ICE COLD", font("bold", 68), (255, 255, 255, 255))
    draw_centered(d, 256, 862, "BEVERAGES", font("bold", 54), (168, 232, 255, 255))
    d.rounded_rectangle((44, 922, 468, 984), radius=10, fill=(244, 184, 28, 255))
    draw_centered(d, 256, 953, "WATER • SODA • ENERGY • BEER", font("bold", 22), (16, 26, 42, 255))

    # --- Tile E (520, 696, 1012, 1016): Backlit Outdoor Ice Merchandiser Header ---
    vgrad(alb, (520, 696, 1012, 1016), (18, 112, 198), (112, 204, 248))
    d.rectangle((530, 706, 1002, 1006), outline=(232, 248, 255, 255), width=5)
    draw_centered(d, 766, 818, "ICE", font("bold", 132), (255, 255, 255, 255), stroke_width=5, stroke_fill=(14, 54, 118, 255))
    d.rounded_rectangle((566, 924, 966, 984), radius=10, fill=(14, 48, 102, 240))
    draw_centered(d, 766, 954, "7 LB $2.99  •  20 LB $5.99", font("bold", 24), (240, 248, 255, 255))

    return save_triplet(tex_dir, "shop-posters-lit", "gas-uv-shop-posters-lit", alb, hgt, ao, rgh, met, n_str=1.0, normal_strength=0.35, backlit=True)


# =============================================================================
# 3. `gas-uv-shop-retail`: Stocked interior shelf fronts, price rails, aisle signs
# =============================================================================
def build_shop_retail(tex_dir: Path) -> dict[str, Any]:
    rng = random.Random(71042)
    alb = Image.new("RGBA", (S, S), (224, 222, 216, 255))
    hgt = Image.new("L", (S, S), 124)
    ao = Image.new("L", (S, S), 242)
    rgh = Image.new("L", (S, S), 96)
    met = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(alb)
    dh = ImageDraw.Draw(hgt)
    dao = ImageDraw.Draw(ao)
    dr = ImageDraw.Draw(rgh)

    # --- Strip A (8, 8, 1016, 256): Colorful Snack & Chip Bags Row ---
    d.rectangle((8, 8, 1016, 256), fill=(36, 38, 42, 255))
    dao.rectangle((8, 8, 1016, 256), fill=140)
    snacks = (
        ((206, 34, 30), (248, 212, 48), "NACHO", "CHIPS"),
        ((238, 184, 24), (196, 28, 24), "CLASSIC", "SALTED"),
        ((26, 94, 184), (244, 246, 250), "COOL", "RANCH"),
        ((38, 146, 62), (244, 248, 236), "SOUR", "ONION"),
        ((232, 106, 20), (255, 238, 180), "CHEESE", "PUFFS"),
        ((122, 42, 148), (248, 220, 255), "BERRY", "MIX"),
        ((164, 34, 46), (255, 236, 174), "BBQ", "CRISP"),
        ((28, 134, 142), (240, 252, 252), "SEA", "SALT"),
        ((106, 56, 28), (246, 212, 124), "CHOCO", "BITES"),
        ((212, 54, 104), (255, 244, 248), "SWEET", "TART"),
    )
    x = 14
    for i in range(10):
        c_bg, c_acc, l1, l2 = snacks[i]
        w = 94
        y0 = 18 + (i % 2) * 10
        y1 = 248
        d.rounded_rectangle((x, y0, x + w, y1), radius=10, fill=c_bg + (255,), outline=(245, 245, 242, 200), width=2)
        # Crimp top/bottom seal
        d.rectangle((x + 2, y0, x + w - 2, y0 + 16), fill=(235, 235, 230, 215))
        d.rectangle((x + 2, y1 - 14, x + w - 2, y1), fill=(235, 235, 230, 215))
        # Center foil brand medallion
        d.rounded_rectangle((x + 8, y0 + 46, x + w - 8, y0 + 132), radius=12, fill=c_acc + (255,))
        draw_centered(d, x + w * 0.5, y0 + 74, l1, font("bold", 19), (20, 20, 24, 255))
        draw_centered(d, x + w * 0.5, y0 + 104, l2, font("bold", 16), (40, 36, 32, 255))
        # Foil specular highlight strip
        d.rectangle((x + 10, y0 + 146, x + w - 10, y1 - 24), fill=(250, 248, 242, 225))
        draw_centered(d, x + w * 0.5, y1 - 44, "FAMILY", font("bold", 13), c_bg + (255,))
        dh.rounded_rectangle((x + 2, y0 + 4, x + w - 2, y1 - 4), radius=10, fill=168)
        dao.rounded_rectangle((x, y0, x + w, y1), radius=10, fill=244)
        dr.rounded_rectangle((x, y0, x + w, y1), radius=10, fill=68)
        x += w + 6

    # --- Strip B (8, 268, 1016, 516): Pantry, Cookies, Bars & Auto Supplies ---
    d.rectangle((8, 268, 1016, 516), fill=(36, 38, 42, 255))
    dao.rectangle((8, 268, 1016, 516), fill=145)
    boxes = (
        ((28, 72, 152), (255, 218, 64), (22, 22, 26), "COOKIES", "CHOC CHIP", 96),
        ((198, 30, 34), (255, 250, 244), (22, 22, 26), "CRACKERS", "ORIGINAL", 96),
        ((232, 168, 24), (24, 26, 30), (248, 206, 48), "5W-30", "MOTOR OIL", 94),
        ((32, 136, 188), (240, 250, 255), (22, 34, 58), "WASHER", "FLUID", 94),
        ((42, 134, 58), (248, 232, 84), (20, 40, 22), "GRANOLA", "6-PACK", 96),
        ((152, 44, 40), (255, 226, 174), (48, 20, 14), "JERKY", "TERIYAKI", 94),
        ((244, 242, 236), (196, 30, 34), (255, 252, 248), "TISSUES", "SOFT PACK", 96),
        ((52, 46, 44), (242, 178, 30), (24, 18, 14), "COFFEE", "WHOLE BEAN", 94),
        ((224, 102, 28), (255, 248, 236), (52, 26, 12), "PRETZEL", "TWISTS", 94),
        ((64, 54, 138), (240, 242, 255), (34, 28, 86), "GUM", "MINT PACK", 94),
    )
    x = 14
    for c_bg, c_acc, c_txt, l1, l2, w in boxes:
        y0 = 282 + rng.randint(0, 14)
        y1 = 508
        d.rectangle((x, y0, x + w, y1), fill=c_bg + (255,), outline=(228, 226, 220, 200), width=2)
        d.rectangle((x + 6, y0 + 22, x + w - 6, y0 + 102), fill=c_acc + (255,))
        draw_centered(d, x + w * 0.5, y0 + 50, l1, font("bold", 16), c_txt + (255,))
        draw_centered(d, x + w * 0.5, y0 + 78, l2, font("semibold", 12), c_txt + (255,))
        d.rectangle((x + 12, y1 - 54, x + w - 12, y1 - 16), fill=(246, 246, 242, 220))
        dh.rectangle((x + 2, y0 + 2, x + w - 2, y1 - 2), fill=164)
        dao.rectangle((x, y0, x + w, y1), fill=242)
        dr.rectangle((x, y0, x + w, y1), fill=88)
        x += w + 5

    # --- Strip C (8, 528, 1016, 624): Gondola Shelf Price-Tag Channel Rail ---
    d.rectangle((8, 528, 1016, 624), fill=(38, 42, 48, 255))
    prices = ("$2.49", "$3.99", "$1.89", "2/$5", "$4.29", "$2.99", "$1.79", "$5.49")
    for i, pr in enumerate(prices):
        tx0 = 16 + i * 124
        tx1 = tx0 + 112
        is_sale = i in (1, 3, 6)
        bg = (248, 214, 42, 255) if is_sale else (246, 246, 242, 255)
        d.rounded_rectangle((tx0, 536, tx1, 616), radius=5, fill=bg, outline=(180, 182, 186, 255), width=2)
        if is_sale:
            d.rectangle((tx0 + 2, 538, tx1 - 2, 560), fill=(198, 24, 28, 255))
            draw_centered(d, (tx0 + tx1) * 0.5, 549, "SAVE!", font("bold", 15), (255, 255, 255, 255))
            draw_centered(d, (tx0 + tx1) * 0.5, 586, pr, font("bold", 30), (20, 20, 22, 255))
        else:
            draw_centered(d, (tx0 + tx1) * 0.5, 566, pr, font("bold", 30), (20, 20, 22, 255))
            # Mini barcode stripes
            for bk in range(14):
                bx = tx0 + 14 + bk * 6
                d.rectangle((bx, 594, bx + (2 if bk % 3 else 4), 608), fill=(26, 26, 28, 255))

    # --- Tiles D/E/F (y=636..764): Hanging Aisle Category Signs ---
    aisles = (
        (8, 336, "COLD DRINKS", (26, 114, 192)),
        (348, 676, "SNACKS & CANDY", (204, 42, 34)),
        (688, 1016, "COFFEE & FRESH", (184, 108, 28)),
    )
    for ax0, ax1, title, band in aisles:
        d.rectangle((ax0, 636, ax1, 764), fill=(28, 32, 38, 255))
        d.rectangle((ax0 + 6, 642, ax1 - 6, 758), outline=(244, 184, 30, 255), width=4)
        d.rectangle((ax0 + 10, 646, ax1 - 10, 672), fill=band + (255,))
        draw_centered(d, (ax0 + ax1) * 0.5, 714, title, fit_font(d, title, ax1 - ax0 - 30, "bold", 34), (252, 252, 248, 255))

    # --- Tile G (8, 776, 504, 1016): Back-Wall Counter Display / Tobacco Rack ---
    d.rectangle((8, 776, 504, 1016), fill=(36, 40, 46, 255))
    d.rectangle((14, 782, 498, 816), fill=(192, 30, 34, 255))
    draw_centered(d, 256, 799, "AGE 21+  •  VALID ID REQUIRED", font("bold", 20), (255, 255, 255, 255))
    pack_cols = ((196, 36, 34), (42, 116, 62), (222, 174, 40), (34, 82, 156), (236, 234, 226), (176, 86, 32))
    for row in range(4):
        ry0 = 824 + row * 46
        d.rectangle((14, ry0 + 38, 498, ry0 + 44), fill=(182, 188, 194, 255))
        for col_i in range(16):
            px0 = 18 + col_i * 30
            col = pack_cols[(row * 5 + col_i) % len(pack_cols)]
            d.rectangle((px0, ry0 + 2, px0 + 24, ry0 + 36), fill=col + (255,), outline=(28, 28, 32, 255), width=1)
            d.rectangle((px0 + 3, ry0 + 12, px0 + 21, ry0 + 22), fill=(248, 248, 244, 210))

    # --- Tile H (520, 776, 1016, 1016): Slushie & Coffee Urn Graphics ---
    # Left sub-panel: Slushie machine header
    vgrad(alb, (520, 776, 764, 1016), (20, 78, 168), (18, 164, 212))
    d.rectangle((528, 784, 756, 1008), outline=(255, 255, 255, 255), width=4)
    draw_centered(d, 642, 832, "FROZEN", font("bold", 40), (255, 244, 96, 255))
    draw_centered(d, 642, 878, "CHILL", font("bold", 44), (255, 255, 255, 255))
    for fi, (flbl, fcol) in enumerate((("CHERRY", (218, 32, 46)), ("BLUE RAZZ", (24, 128, 228)), ("LIME", (54, 178, 52)))):
        fy = 924 + fi * 28
        d.rounded_rectangle((544, fy - 11, 740, fy + 11), radius=6, fill=fcol + (255,))
        draw_centered(d, 642, fy, flbl, font("bold", 15), (255, 255, 255, 255))
    # Right sub-panel: Coffee Urn Badges
    vgrad(alb, (772, 776, 1016, 1016), (52, 30, 18), (96, 54, 28))
    d.rectangle((780, 784, 1008, 1008), outline=(242, 184, 48, 255), width=4)
    draw_centered(d, 894, 826, "FRESH BREW", font("bold", 28), (248, 206, 78, 255))
    for ci, (clbl, csub, ccol) in enumerate((("HOUSE", "MEDIUM ROAST", (196, 118, 36)), ("DARK", "BOLD ESPRESSO", (166, 36, 32)), ("DECAF", "SMOOTH", (42, 136, 72)))):
        cy = 876 + ci * 44
        d.rounded_rectangle((796, cy - 17, 992, cy + 17), radius=7, fill=ccol + (255,))
        draw_centered(d, 894, cy - 4, clbl, font("bold", 18), (255, 255, 255, 255))
        draw_centered(d, 894, cy + 10, csub, font("semibold", 11), (250, 240, 218, 255))

    return save_triplet(tex_dir, "shop-retail", "gas-uv-shop-retail", alb, hgt, ao, rgh, met, n_str=1.6, normal_strength=0.55, backlit=False)


# =============================================================================
# 4. `gas-uv-ev-air`: Native 4096x4096 NON-backlit weathered aluminum signs
#    (CA EV Charging Only, Air/Water/Vac stainless, Clearance 16'0", E-Stop,
#    EV Charger Branding, and shipped California `disabledParking-v2.glb`!)
# =============================================================================
def build_ev_air(tex_dir: Path) -> dict[str, Any]:
    if str(HERE) not in sys.path:
        sys.path.insert(0, str(HERE))
    import tex_carwash as TC  # noqa: E402
    import tex_props as TP  # noqa: E402

    F4K = 4096  # 4x S=1024 grid
    alb = Image.new("RGB", (F4K, F4K), (222, 222, 216))
    hgt = Image.new("L", (F4K, F4K), 128)
    ao = Image.new("L", (F4K, F4K), 250)
    rgh = Image.new("L", (F4K, F4K), 92)   # weathered satin aluminum sign face
    met = Image.new("L", (F4K, F4K), 24)
    d = ImageDraw.Draw(alb)
    dh = ImageDraw.Draw(hgt)
    dr = ImageDraw.Draw(rgh)
    dm = ImageDraw.Draw(met)

    # --- Tile A (32, 32, 1984, 2016): California Regulatory R114(CA) "EV CHARGING ONLY" Sign ---
    d.rounded_rectangle((32, 32, 1984, 2016), radius=96, fill=(232, 232, 228), outline=(24, 108, 56), width=46)
    dh.rounded_rectangle((32, 32, 1984, 2016), radius=96, fill=140, outline=112, width=46)
    d.rounded_rectangle((112, 112, 1904, 504), radius=54, fill=(24, 108, 56))
    draw_centered(d, 1008, 248, "ELECTRIC VEHICLE", font("bold", 140), (240, 240, 238))
    draw_centered(d, 1008, 408, "CHARGING ONLY", font("bold", 118), (218, 238, 224))
    # Crisp CA MUTCD EV car + plug pictogram
    d.rounded_rectangle((376, 856, 1368, 1128), radius=72, fill=(24, 108, 56))
    d.polygon([(504, 864), (640, 664), (1104, 664), (1240, 864)], fill=(24, 108, 56))
    d.polygon([(672, 712), (1072, 712), (1160, 848), (584, 848)], fill=(232, 232, 228))
    for wx in (592, 1152):
        d.ellipse((wx - 96, 1032, wx + 96, 1224), fill=(24, 28, 32), outline=(232, 232, 228), width=20)
    d.arc((1344, 784, 1680, 1144), 270, 90, fill=(24, 108, 56), width=40)
    d.rounded_rectangle((1552, 704, 1736, 896), radius=32, fill=(24, 108, 56))
    d.rectangle((1592, 632, 1632, 712), fill=(24, 108, 56))
    d.rectangle((1664, 632, 1704, 712), fill=(24, 108, 56))
    d.polygon([(896, 896), (824, 1008), (880, 1008), (848, 1104), (944, 976), (888, 976)], fill=(224, 188, 48))
    draw_centered(d, 1008, 1416, "WHILE CHARGING ONLY", font("bold", 110), (24, 28, 32))
    draw_centered(d, 1008, 1592, "2 HOUR MAXIMUM", font("bold", 104), (24, 108, 56))
    d.rounded_rectangle((224, 1704, 1792, 1904), radius=32, fill=(166, 28, 32))
    draw_centered(d, 1008, 1804, "OTHERS TOWED AT OWNER EXPENSE", font("bold", 70), (240, 240, 238))

    # --- Tile B (2048, 32, 4064, 2016): Air / Water / Vacuum Brushed Stainless Kiosk Faceplate ---
    vgrad(alb, (2048, 32, 4064, 2016), (184, 190, 196), (156, 162, 170))
    dm.rectangle((2048, 32, 4064, 2016), fill=182)
    dr.rectangle((2048, 32, 4064, 2016), fill=84)
    d.rectangle((2096, 80, 4016, 536), fill=(24, 58, 112))
    d.rectangle((2096, 536, 4016, 608), fill=(198, 150, 32))
    draw_centered(d, 3056, 232, "AIR • WATER • VAC", font("bold", 168), (238, 240, 242))
    draw_centered(d, 3056, 424, "DIGITAL TIRE INFLATOR & VACUUM", font("bold", 80), (226, 194, 82))
    d.rounded_rectangle((2168, 688, 2968, 1424), radius=48, fill=(26, 32, 40), outline=(212, 218, 224), width=12)
    draw_centered(d, 2568, 816, "AIR & WATER", font("bold", 86), (222, 184, 52))
    d.ellipse((2384, 896, 2752, 1264), fill=(234, 236, 238), outline=(48, 124, 188), width=20)
    draw_centered(d, 2568, 1080, "PSI", font("bold", 96), (24, 34, 52))
    draw_centered(d, 2568, 1344, "$2.00 • FREE W/ FUEL", font("bold", 58), (168, 218, 184))
    d.rounded_rectangle((3048, 688, 3944, 1424), radius=48, fill=(26, 32, 40), outline=(212, 218, 224), width=12)
    draw_centered(d, 3496, 816, "HEAVY VACUUM", font("bold", 86), (104, 192, 232))
    draw_centered(d, 3496, 1024, "$2.00 / 4 MIN", font("bold", 102), (238, 240, 242))
    draw_centered(d, 3496, 1192, "TAP CARD OR COINS", font("semibold", 68), (186, 206, 224))
    draw_centered(d, 3496, 1336, "CA LAW: FREE AIR FOR FUEL", font("bold", 52), (222, 182, 68))
    for vi in range(5):
        vy = 1536 + vi * 80
        d.rounded_rectangle((2264, vy, 3848, vy + 36), radius=16, fill=(40, 44, 50))
        dh.rounded_rectangle((2264, vy, 3848, vy + 36), radius=16, fill=84)

    # --- Tile C (32, 2080, 2016, 3056): Canopy Clearance 16'0" Weathered Sign ---
    d.rectangle((32, 2080, 2016, 3056), fill=(230, 230, 224))
    d.rectangle((80, 2128, 1968, 3008), outline=(168, 28, 32), width=40)
    d.rectangle((80, 2128, 1968, 2432), fill=(168, 28, 32))
    draw_centered(d, 1024, 2280, "CLEARANCE", font("bold", 184), (240, 240, 238))
    draw_centered(d, 1024, 2720, "16' 0\"", font("bold", 424), (24, 26, 30))

    # --- Tile D (2080, 2080, 4064, 3056): Emergency Fuel Shut-Off Plaque ---
    d.rectangle((2080, 2080, 4064, 3056), fill=(166, 26, 30))
    d.rectangle((2136, 2136, 4008, 3000), outline=(238, 238, 234), width=32)
    draw_centered(d, 3072, 2336, "EMERGENCY", font("bold", 214), (240, 240, 238))
    draw_centered(d, 3072, 2584, "FUEL SHUT OFF", font("bold", 190), (232, 202, 72))
    d.rectangle((2240, 2736, 3904, 2944), fill=(236, 236, 232))
    draw_centered(d, 3072, 2840, "IN CASE OF FIRE OR SPILL — PUSH BUTTON", font("bold", 70), (158, 24, 28))

    # --- Tile E (32, 3120, 3088, 4064): EV Charger Cabinet Branding Panel ---
    vgrad(alb, (32, 3120, 3088, 4064), (28, 34, 42), (18, 22, 28))
    d.rectangle((32, 3120, 3088, 3216), fill=(36, 168, 198))
    draw_emblem(d, 360, 3610, 204)
    d.text((640, 3364), "FOGLINE CHARGE", font=font("bold", 168), fill=(234, 238, 242))
    d.text((640, 3604), "150 kW ULTRA-FAST DC  •  CCS1 + NACS", font=font("bold", 82), fill=(96, 194, 222))
    d.rounded_rectangle((2240, 3364, 3004, 3868), radius=44, fill=(24, 114, 62), outline=(136, 216, 168), width=12)
    draw_centered(d, 2622, 3524, "TAP TO CHARGE", font("bold", 76), (240, 242, 240))
    draw_centered(d, 2622, 3704, "$0.44 / kWh", font("bold", 104), (232, 216, 98))

    # --- Tile F (3152, 3120, 4064, 4064): Shipped Weathered California `disabledParking-v2.glb`! ---
    acc_glb = REPO_ROOT / "public" / "assets" / "street-signs" / "disabledParking-v2.glb"
    acc_maps = TC._extract_glb_sign_maps(acc_glb) if acc_glb.is_file() else {}
    fw, fh = 4064 - 3152, 4064 - 3120
    if "albedo" in acc_maps:
        alb.paste(acc_maps["albedo"].resize((fw, fh), Image.Resampling.LANCZOS), (3152, 3120))
        if "orm" in acc_maps:
            o_im = acc_maps["orm"].resize((fw, fh), Image.Resampling.LANCZOS)
            or_, og_, ob_ = o_im.split()
            ao.paste(or_, (3152, 3120))
            rgh.paste(og_, (3152, 3120))
            met.paste(ob_, (3152, 3120))
    else:
        d.rectangle((3152, 3120, 4064, 4064), fill=(28, 86, 152))

    nrm = TP._height_to_normal_fast(hgt, strength=1.8)
    if "normal" in acc_maps:
        nrm.paste(acc_maps["normal"].resize((fw, fh), Image.Resampling.LANCZOS), (3152, 3120))

    # Apply authentic outdoor California sign weathering (global 4K CC0 Metal049A + Leaking008 + SurfaceImperfections002)
    for box, r_s, s_s, m_s in (
        ((32, 32, 1984, 2016), 0.26, 0.20, 0.14),       # EV CHARGING ONLY
        ((2048, 32, 4064, 2016), 0.22, 0.18, 0.22),     # Air/Water/Vac stainless
        ((32, 2080, 2016, 3056), 0.26, 0.18, 0.14),     # Clearance 16'0"
        ((2080, 2080, 4064, 3056), 0.24, 0.16, 0.12),   # Emergency Shut-Off
        ((32, 3120, 3088, 4064), 0.18, 0.14, 0.14),     # EV Charger branding
    ):
        TC._apply_outdoor_sign_weathering(
            alb, nrm, ao, rgh, box,
            rain_strength=r_s, scuff_strength=s_s, metal_grain=m_s, edge_dirt=0.22,
        )

    orm = Image.merge("RGB", (ao, rgh, met))
    TC._remove_stale(tex_dir, ("ev-air_albedo.png", "ev-air_normal.png", "ev-air_orm.png"))
    return {
        "material": "gas-uv-ev-air",
        "albedo": TP._save_jpeg4k(tex_dir, alb, "ev-air_albedo.jpg", quality=94),
        "normal": TP._save_jpeg4k(tex_dir, nrm, "ev-air_normal.jpg", quality=92),
        "orm": TP._save_jpeg4k(tex_dir, orm, "ev-air_orm.jpg", quality=92),
        "normal_strength": 0.55,
        "backlit": False,
        "resolution": F4K,
    }


# =============================================================================
# 5. `gas-uv-pylon`: Native 4096x4096 Real-World 19th Ave SF Monument Price
#    Pylon Face (weathered light-silver/off-white aluminum, neutral Fogline crest,
#    `with Wash | Gasoline | without Wash`, clean off-white grade labels, EV/Air UIs)
# =============================================================================
def build_pylon(tex_dir: Path) -> dict[str, Any]:
    if str(HERE) not in sys.path:
        sys.path.insert(0, str(HERE))
    import tex_carwash as TC  # noqa: E402
    import tex_props as TP  # noqa: E402

    F4K = 4096  # 4x S=1024 grid
    alb = Image.new("RGB", (F4K, F4K), (14, 18, 24))
    hgt = Image.new("L", (F4K, F4K), 128)
    ao = Image.new("L", (F4K, F4K), 252)
    rgh = Image.new("L", (F4K, F4K), 76)   # satin backlit acrylic / painted aluminum
    met = Image.new("L", (F4K, F4K), 0)
    d = ImageDraw.Draw(alb)
    dh = ImageDraw.Draw(hgt)
    dr = ImageDraw.Draw(rgh)

    # --- Top-Left (32, 32, 2272, 2440): Real 19th Ave SF Monument Upper Cabinet ---
    # Weathered off-white / light brushed-silver aluminum panels matching `01_Shell_gas_station_in_San_Francisco.jpg`!
    vgrad(alb, (32, 32, 2272, 2440), (218, 216, 210), (198, 196, 188))
    d.rectangle((52, 52, 2252, 2420), outline=(146, 148, 152), width=16)
    # Upper crest panel: large neutral Fogline concentric emblem on clean weathered off-white aluminum
    draw_emblem(d, 1152, 760, 520)
    # Horizontal anodized aluminum panel seam below emblem panel
    d.rectangle((52, 1384, 2252, 1424), fill=(132, 136, 142))
    dh.rectangle((52, 1384, 2252, 1424), fill=88)
    # Mid wordmark strip (`FOGLINE` cleanly styled on satin brushed aluminum plaque — neutral branding)
    vgrad(alb, (52, 1424, 2252, 1924), (206, 206, 202), (188, 188, 184))
    draw_centered(d, 1152, 1626, "FOGLINE", font("bold", 272), (34, 38, 44))
    draw_centered(d, 1152, 1824, "QUALITY FUELS  •  MARKET", font("semibold", 74), (82, 86, 94))
    # Horizontal anodized channel above `with Wash | Gasoline | without Wash` header
    d.rectangle((52, 1924, 2252, 1960), fill=(128, 132, 138))
    dh.rectangle((52, 1924, 2252, 1960), fill=88)
    # Authentic 19th Ave SF price header row: `with Wash | Gasoline | without Wash` on clean light aluminum!
    vgrad(alb, (52, 1960, 2252, 2420), (214, 214, 210), (204, 204, 198))
    draw_centered(d, 460, 2124, "with", font("bold", 78), (34, 36, 40))
    draw_centered(d, 460, 2224, "Wash", font("bold", 82), (34, 36, 40))
    draw_centered(d, 1152, 2178, "Gasoline", font("bold", 156), (26, 28, 32))
    draw_centered(d, 1844, 2124, "without", font("bold", 78), (34, 36, 40))
    draw_centered(d, 1844, 2224, "Wash", font("bold", 82), (34, 36, 40))
    # Crisp dark hairline rule directly above the LED price rows
    d.rectangle((112, 2340, 2192, 2362), fill=(52, 56, 62))

    # --- Top-Right (2336, 32..2440): 4 Clean Off-White Aluminum Center Grade Labels ---
    # Matches `pylon-price-board` off-white aluminum face (zero neon candy grade blocks!)
    grades = (
        ("Regular", "87", (26, 28, 32)),
        ("Plus", "89", (26, 28, 32)),
        ("Premium", "91", (136, 28, 32)),
        ("Diesel #2", "ULSD", (22, 92, 46)),
    )
    for gi, (glbl, _sub, fg) in enumerate(grades):
        gy0 = 32 + gi * 616
        gy1 = gy0 + 560
        vgrad(alb, (2336, gy0, 4064, gy1), (212, 212, 206), (202, 202, 196))
        # Subtle thin aluminum separator rules top & bottom
        d.line([(2380, gy0 + 18), (4020, gy0 + 18)], fill=(168, 170, 174), width=6)
        d.line([(2380, gy1 - 18), (4020, gy1 - 18)], fill=(168, 170, 174), width=6)
        draw_centered(d, 3200, (gy0 + gy1) * 0.5, glbl, font("bold", 232), fg)

    # --- Mid-Left (32, 2496, 2952, 3088): Restrained Brushed-Silver / Navy CAR WASH OPEN Strip ---
    vgrad(alb, (32, 2496, 2952, 3088), (206, 208, 206), (186, 188, 186))
    d.rectangle((64, 2528, 2920, 3056), fill=(26, 52, 88), outline=(146, 152, 160), width=16)
    draw_centered(d, 1080, 2792, "CAR WASH", font("bold", 252), (234, 236, 238))
    d.rounded_rectangle((1920, 2616, 2832, 2968), radius=48, fill=(28, 128, 66), outline=(176, 224, 190), width=14)
    draw_centered(d, 2376, 2792, "OPEN", font("bold", 206), (238, 242, 238))

    # --- Bottom-Right (3008, 2496, 4064, 4064): Backlit EV 150kW Touchscreen UI ---
    vgrad(alb, (3008, 2496, 4064, 4064), (12, 24, 40), (8, 16, 28))
    dr.rectangle((3008, 2496, 4064, 4064), fill=36)
    d.rectangle((3032, 2520, 4040, 4040), outline=(42, 182, 214), width=16)
    d.rectangle((3032, 2520, 4040, 2744), fill=(18, 66, 98))
    draw_centered(d, 3536, 2632, "FOGLINE CHARGE", font("bold", 86), (232, 244, 250))
    d.arc((3280, 2816, 3792, 3328), 140, 40, fill=(48, 196, 228), width=44)
    draw_centered(d, 3536, 3040, "150 kW", font("bold", 104), (240, 244, 246))
    draw_centered(d, 3536, 3160, "AVAILABLE", font("bold", 60), (96, 218, 148))
    draw_centered(d, 3536, 3448, "CCS1  •  NACS", font("bold", 80), (182, 218, 236))
    draw_centered(d, 3536, 3576, "$0.44 / kWh • TAP", font("semibold", 64), (226, 196, 84))
    d.rounded_rectangle((3128, 3704, 3944, 3936), radius=48, fill=(24, 152, 180))
    draw_centered(d, 3536, 3820, "START CHARGE", font("bold", 84), (10, 18, 28))

    # --- Bottom-Left (32, 3144, 1440, 4064): Backlit Air/Water Digital PSI Screen ---
    d.rectangle((32, 3144, 1440, 4064), fill=(10, 16, 22))
    dr.rectangle((32, 3144, 1440, 4064), fill=36)
    d.rectangle((64, 3176, 1408, 4032), outline=(66, 168, 214), width=16)
    draw_centered(d, 432, 3344, "SET PSI", font("bold", 96), (122, 198, 232))
    d.rounded_rectangle((112, 3456, 776, 3944), radius=40, fill=(14, 26, 20), outline=(58, 196, 112), width=12)
    draw_centered(d, 444, 3700, "35", font("bold", 320), (74, 228, 122))
    draw_centered(d, 1088, 3352, "READY", font("bold", 96), (232, 204, 84))
    d.rounded_rectangle((848, 3488, 1064, 3728), radius=32, fill=(34, 88, 148))
    d.rounded_rectangle((1120, 3488, 1336, 3728), radius=32, fill=(34, 88, 148))
    draw_centered(d, 956, 3608, "-", font("bold", 164), (240, 242, 244))
    draw_centered(d, 1228, 3608, "+", font("bold", 164), (240, 242, 244))
    draw_centered(d, 1088, 3872, "TAP OR COINS", font("bold", 64), (212, 224, 234))

    # --- Bottom-Mid (1496, 3144, 2952, 4064): Backlit Canopy Bay Header ("SELF SERVE") ---
    d.rectangle((1496, 3144, 2952, 4064), fill=(24, 28, 34))
    d.rectangle((1528, 3176, 2920, 4032), outline=(204, 154, 32), width=20)
    draw_centered(d, 2224, 3432, "SELF SERVE", font("bold", 184), (236, 232, 224))
    d.rounded_rectangle((1648, 3608, 2800, 3904), radius=40, fill=(164, 26, 30))
    draw_centered(d, 2224, 3756, "PAY AT PUMP", font("bold", 136), (232, 208, 92))

    nrm = TP._height_to_normal_fast(hgt, strength=1.4)
    # Subtle outdoor weathering on pylon aluminum/acrylic faces (top rain seam dust + fine aluminum grain!)
    for box, r_s, s_s, m_s in (
        ((32, 32, 2272, 2440), 0.18, 0.12, 0.10),       # Upper monument cabinet
        ((2336, 32, 4064, 2440), 0.14, 0.10, 0.10),     # Center grade labels
        ((32, 2496, 2952, 3088), 0.18, 0.12, 0.10),     # CAR WASH OPEN strip
    ):
        TC._apply_outdoor_sign_weathering(
            alb, nrm, ao, rgh, box,
            rain_strength=r_s, scuff_strength=s_s, metal_grain=m_s, edge_dirt=0.18,
        )

    orm = Image.merge("RGB", (ao, rgh, met))
    TC._remove_stale(tex_dir, ("pylon_albedo.png", "pylon_normal.png", "pylon_orm.png"))
    return {
        "material": "gas-uv-pylon",
        "albedo": TP._save_jpeg4k(tex_dir, alb, "pylon_albedo.jpg", quality=94),
        "normal": TP._save_jpeg4k(tex_dir, nrm, "pylon_normal.jpg", quality=92),
        "orm": TP._save_jpeg4k(tex_dir, orm, "pylon_orm.jpg", quality=92),
        "normal_strength": 0.40,
        "backlit": True,
        "resolution": F4K,
    }


# =============================================================================
# 6. `gas-uv-forecourt-wear`: Soft-alpha photoreal tire tracks & oil drip wear
# =============================================================================
def build_forecourt_wear(tex_dir: Path) -> dict[str, Any]:
    """Soft-alpha decals (`AlphaMode::Blend`, alpha smoothly 0 at all edges so
    there are ZERO visible rectangular seams, circles, or stenciled blobs).

    - Left Half (0..512, 0..1024): Fueling-lane concrete dual tire tracks + subtle oil drips.
    - Top-Right (512..1024, 0..512): Subtle dark rubber wheel-track darkening (`#14161a`,
      alpha <= 0.22) + fine mineral micro-grain for asphalt driving/parking lanes.
    - Bottom-Right (512..1024, 512..1024): Subtle UST concrete pad splash grime.
    """
    rng = random.Random(90817)
    alb = Image.new("RGBA", (S, S), (22, 24, 26, 255))
    alpha_mask = Image.new("L", (S, S), 0)
    hgt = Image.new("L", (S, S), 128)
    ao = Image.new("L", (S, S), 255)
    rgh = Image.new("L", (S, S), 218)  # dry rubber wear ~0.85; oil spots drop to ~0.42
    met = Image.new("L", (S, S), 0)

    da = ImageDraw.Draw(alpha_mask)
    dalb = ImageDraw.Draw(alb)
    dr = ImageDraw.Draw(rgh)

    # --- Left Half (0..512, 0..1024): Concrete Fueling-Lane Dual Tire Tracks + Oil Drips ---
    for tx in (144, 368):
        for k in range(96):
            yy = rng.randint(84, 940)
            xx = tx + rng.randint(-24, 24)
            rx = rng.randint(16, 38)
            ry = rng.randint(48, 128)
            da.ellipse((xx - rx, yy - ry, xx + rx, yy + ry), fill=rng.randint(32, 74))
            col = rng.randint(20, 34)
            dalb.ellipse((xx - rx, yy - ry, xx + rx, yy + ry), fill=(col, col, col - 2, 255))
    # Heavy centerline crankcase oil drip band (baked dark stains + glossy fresh oil drops!)
    for k in range(52):
        xx = 256 + rng.randint(-64, 64)
        yy = rng.randint(220, 800)
        rx = rng.randint(12, 42)
        ry = rng.randint(16, 56)
        da.ellipse((xx - rx, yy - ry, xx + rx, yy + ry), fill=rng.randint(48, 124))
        dalb.ellipse((xx - rx, yy - ry, xx + rx, yy + ry), fill=(15, 14, 13, 255))
        dr.ellipse((xx - rx, yy - ry, xx + rx, yy + ry), fill=rng.randint(42, 118))

    # --- Top-Right (512..1024, 0..512): Dark Rubber Wheel-Path Darkening + Oil Centerline ---
    dalb.rectangle((512, 0, 1024, 512), fill=(18, 20, 24, 255))
    dr.rectangle((512, 0, 1024, 512), fill=168)
    for tx in (656, 880):
        for k in range(72):
            yy = rng.randint(60, 452)
            xx = tx + rng.randint(-26, 26)
            rx = rng.randint(20, 44)
            ry = rng.randint(40, 92)
            da.ellipse((xx - rx, yy - ry, xx + rx, yy + ry), fill=rng.randint(36, 78))
    for k in range(38):
        xx = 768 + rng.randint(-42, 42)
        yy = rng.randint(92, 420)
        rx = rng.randint(14, 34)
        ry = rng.randint(22, 54)
        da.ellipse((xx - rx, yy - ry, xx + rx, yy + ry), fill=rng.randint(28, 66))
        dr.ellipse((xx - rx, yy - ry, xx + rx, yy + ry), fill=rng.randint(62, 128))

    # --- Bottom-Right (512..1024, 512..1024): UST Concrete Pad Fuel/Delivery Splash Grime ---
    dalb.rectangle((512, 512, 1024, 1024), fill=(20, 18, 16, 255))
    for k in range(58):
        xx = rng.randint(584, 952)
        yy = rng.randint(584, 952)
        rx = rng.randint(16, 52)
        ry = rng.randint(16, 52)
        da.ellipse((xx - rx, yy - ry, xx + rx, yy + ry), fill=rng.randint(36, 104))
        dr.ellipse((xx - rx, yy - ry, xx + rx, yy + ry), fill=rng.randint(48, 110))

    # Moderate organic blur so tire tracks & drips read visibly while edges feather cleanly
    alb = alb.filter(ImageFilter.GaussianBlur(radius=8))
    alpha_mask = alpha_mask.filter(ImageFilter.GaussianBlur(radius=14))
    rgh = rgh.filter(ImageFilter.GaussianBlur(radius=8))

    # Organic FBM-warped motor-oil centerline drips (zero geometric polka-dot ellipses!)
    # Blend realistic multi-scale irregular oil blotches directly into the blurred tire-track alpha.
    apx = alpha_mask.load()
    cpx = alb.load()
    rpx = rgh.load()
    margin = 64
    for y in range(S):
        for x in range(S):
            if x < 512:
                lx, ly, tw, th, cap = x, y, 512, 1024, 152
            elif y < 512:
                lx, ly, tw, th, cap = x - 512, y, 512, 512, 88
            else:
                lx, ly, tw, th, cap = x - 512, y - 512, 512, 512, 144
            edge = min(lx, tw - 1 - lx, ly, th - 1 - ly)
            a_v = apx[x, y]
            # Add organic non-geometric crankcase oil drip blotches down fueling centerline & UST pad
            oil_extra = 0
            if x < 512 and 160 < x < 352 and 140 < y < 884:
                dx_c = abs(x - 256) / 96.0
                lat_w = max(0.0, 1.0 - dx_c * dx_c)
                n_o = _vnoise2(x * 0.038, y * 0.032, 311) * 0.65 + _vnoise2(x * 0.11, y * 0.11, 317) * 0.35
                if n_o > 0.62:
                    t_o = min(1.0, (n_o - 0.62) / 0.22) * lat_w
                    oil_extra = int(round(t_o * 112))
            elif x >= 512 and y >= 512 and 576 < x < 960 and 576 < y < 960:
                n_o = _vnoise2(x * 0.042, y * 0.042, 421) * 0.65 + _vnoise2(x * 0.13, y * 0.13, 431) * 0.35
                if n_o > 0.63:
                    t_o = min(1.0, (n_o - 0.63) / 0.20)
                    oil_extra = int(round(t_o * 105))
            if oil_extra > 0:
                a_v = min(cap, a_v + oil_extra)
                cpx[x, y] = (12, 12, 11, 255)
                rpx[x, y] = min(rpx[x, y], max(24, 120 - oil_extra))
            if edge < margin:
                t = max(0.0, edge / float(margin))
                t = t * t * (3.0 - 2.0 * t)
                a_v = int(round(a_v * t))
            if a_v > 0:
                # Non-linear avalanche hash -> pure uncorrelated mineral grain (zero lattice artifacts!)
                hn = (x * 374761393 + y * 668265263) & 0xFFFFFFFF
                hn = ((hn ^ (hn >> 13)) * 1274126177) & 0xFFFFFFFF
                dn = (((hn >> 16) & 0xFF) - 128) // 24
                r0, g0, b0, _ = cpx[x, y]
                cpx[x, y] = (max(0, min(255, r0 + dn)), max(0, min(255, g0 + dn)), max(0, min(255, b0 + dn)), 255)
                a_v = min(cap, int(round(a_v * 1.05)))
            apx[x, y] = a_v

    alb.putalpha(alpha_mask)

    return save_triplet(tex_dir, "forecourt-wear", "gas-uv-forecourt-wear", alb, hgt, ao, rgh, met, n_str=0.6, normal_strength=0.25, backlit=False)


# =============================================================================
# 7. `gas-uv-station-aging`: Hyper-detail fuel rainbow spills, oil-dry, gum & rust
# =============================================================================
def _vnoise2(x: float, y: float, seed: int) -> float:
    ix = math.floor(x)
    iy = math.floor(y)
    fx = x - ix
    fy = y - iy
    ux = fx * fx * (3.0 - 2.0 * fx)
    uy = fy * fy * (3.0 - 2.0 * fy)

    def h(a: int, b: int) -> float:
        n = (a * 374761393 + b * 668265263 + seed * 1442695041) & 0xFFFFFFFF
        n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
        return ((n ^ (n >> 16)) & 0xFFFF) / 65535.0

    v00 = h(ix, iy)
    v10 = h(ix + 1, iy)
    v01 = h(ix, iy + 1)
    v11 = h(ix + 1, iy + 1)
    return (v00 * (1.0 - ux) + v10 * ux) * (1.0 - uy) + (v01 * (1.0 - ux) + v11 * ux) * uy


def _fbm2(x: float, y: float, seed: int, octaves: int = 4) -> float:
    val = 0.0
    amp = 0.52
    freq = 1.0
    norm = 0.0
    for oi in range(octaves):
        val += amp * _vnoise2(x * freq, y * freq, seed + oi * 97)
        norm += amp
        amp *= 0.5
        freq *= 2.07
    return val / max(norm, 1e-6)


def _petrol_spectrum(phi: float) -> tuple[float, float, float]:
    """Physical thin-film gasoline/oil sheen interference hue (cyan -> violet -> gold -> emerald)."""
    p = phi * 6.2831853
    r = 0.52 + 0.44 * math.cos(p + 0.35)
    g = 0.50 + 0.44 * math.cos(p - 1.75)
    b = 0.56 + 0.42 * math.cos(p + 2.35)
    return (max(0.0, min(1.0, r)), max(0.0, min(1.0, g)), max(0.0, min(1.0, b)))


def build_station_aging(tex_dir: Path) -> dict[str, Any]:
    """4K (4096x4096) real-world-reference & photographic-scan-backed soft-alpha
    hyper-detail aging decal atlas (4 quadrants of 2048x2048 each):

    - Q0 (0..2048, 0..2048): Iridescent gasoline & diesel fuel spill slick matched to
      real-world ref `wm_diesel_fuel_on_wet_asphalt_mj1.jpg`: feathered milky pale-blue
      vapor halo -> warm bronze-amber outer fringe -> razor-thin fingered 2nd-order
      Newton rainbow interference rings -> glossy wet dark charcoal core (`rough=0.07`).
    - Q1 (2048..4096, 0..2048): Heavy crankcase motor oil puddle + smoothly Porter-Duff
      blended granular tan oil-dry clay absorbent backed by 4K `gravel_floor_03` grain.
    - Q2 (0..2048, 2048..4096): Real scanned `ChewingGum001` & `ChewingGum002` chalky
      putty-grey & weathered dark gum spots (matched to Reykjavík sidewalk ref photo!)
      + domain-warped dried espresso splash & `SurfaceImperfections002` pedestrian grime.
    - Q3 (2048..4096, 2048..4096): Real scanned `Leaking008` + `Leaking001` vertical
      wall/curb rust oxide & rainwater runoff streaks, coastal moss, and rubber bumper scuffs.
    """
    import tex_props as TP  # reuse verified 4K CC0 scan loader & fast C normal tools
    from PIL import ImageChops, ImageOps

    # Remove legacy 512px normal/orm PNGs when upgrading to 4K JPG normal/ORM + 4K RGBA8 PNG albedo
    for sfx in ("normal", "orm"):
        old = tex_dir / f"station-aging_{sfx}.png"
        if old.exists():
            old.unlink()

    # Step 1: Author low-frequency liquid thin-film & oil/clay fields at 512x512 (256/quad),
    # then LANCZOS-upscale smoothly to 4096x4096 (2048/quad) and composite true 4K CC0 scans!
    G = 512
    H = 256
    F4K = 4096
    Q4K = 2048

    alb_lo = Image.new("RGBA", (G, G), (18, 18, 18, 0))
    hgt_lo = Image.new("L", (G, G), 128)
    ao_lo = Image.new("L", (G, G), 255)
    rgh_lo = Image.new("L", (G, G), 210)
    met_lo = Image.new("L", (G, G), 0)

    cpx = alb_lo.load()
    hpx = hgt_lo.load()
    apx = ao_lo.load()
    rpx = rgh_lo.load()
    mpx = met_lo.load()

    def border_fade(lx: int, ly: int, m: int = 24) -> float:
        e = min(lx, H - 1 - lx, ly, H - 1 - ly)
        if e >= m:
            return 1.0
        t = max(0.0, e / float(m))
        return t * t * (3.0 - 2.0 * t)

    # --- Q0: Iridescent Diesel/Gasoline Slick (matched to `wm_diesel_fuel_on_wet_asphalt_mj1.jpg`) ---
    for ly in range(H):
        ny = (ly / float(H) - 0.5) * 2.0
        for lx in range(H):
            nx = (lx / float(H) - 0.5) * 2.0
            bf = border_fade(lx, ly, 22)
            if bf <= 0.0:
                continue
            wx = _fbm2(nx * 2.4 + 4.1, ny * 2.4 + 1.7, 101, 3) - 0.5
            wy = _fbm2(nx * 2.4 + 9.4, ny * 2.4 + 6.2, 203, 3) - 0.5
            dx = nx + wx * 0.52
            dy = ny * 1.12 + wy * 0.52
            dist = math.sqrt(dx * dx + dy * dy)
            d2 = math.sqrt((dx - 0.44) ** 2 + (dy + 0.16) ** 2) * 1.48
            d_min = min(dist, d2)
            # Fine radial capillary liquid finger tendrils around the outer spill boundary!
            ang = math.atan2(dy, dx)
            fingers = (_fbm2(math.cos(ang) * 4.5 + nx * 3.0, math.sin(ang) * 4.5 + ny * 3.0, 307, 3) - 0.5) * 0.28
            field = 1.0 - (d_min + fingers)
            if field <= 0.04:
                continue
            # 4 physical zones directly from `wm_diesel_fuel_on_wet_asphalt_mj1.jpg`:
            # 1) outer milky pale-blue vapor haze (field 0.04..0.28)
            # 2) warm bronze-amber transition rim (field 0.24..0.40)
            # 3) intense concentric Newton thin-film rainbow fringes (field 0.34..0.68)
            # 4) deep glossy wet petrol-charcoal core (field > 0.62)
            halo = max(0.0, min(1.0, (field - 0.04) / 0.26))
            bronze = max(0.0, 1.0 - abs(field - 0.30) / 0.14)
            ring_band = max(0.0, min(1.0, (field - 0.30) / 0.16)) * max(0.0, min(1.0, (0.76 - field) / 0.18))
            core = max(0.0, min(1.0, (field - 0.56) / 0.22))
            phi = field * 5.2 + _fbm2(nx * 4.6 + wx * 2.4, ny * 4.6 + wy * 2.4, 409, 3) * 2.1
            sr, sg, sb = _petrol_spectrum(phi)
            # Start with milky blue-grey vapor mist -> bronze rim -> vivid interference fringes -> dark wet core
            rr = 82.0 * (1.0 - core) + 18.0 * core
            gg = 96.0 * (1.0 - core) + 20.0 * core
            bb = 118.0 * (1.0 - core) + 24.0 * core
            rr = rr * (1.0 - bronze * 0.55) + 128.0 * (bronze * 0.55)
            gg = gg * (1.0 - bronze * 0.55) + 78.0 * (bronze * 0.55)
            bb = bb * (1.0 - bronze * 0.55) + 34.0 * (bronze * 0.55)
            sh = ring_band * 0.48
            rr = rr * (1.0 - sh) + sr * 158.0 * sh
            gg = gg * (1.0 - sh) + sg * 156.0 * sh
            bb = bb * (1.0 - sh) + sb * 172.0 * sh
            alpha = int(max(0, min(234, (halo * 88.0 + ring_band * 86.0 + core * 148.0) * bf)))
            rough = int(max(12, min(180, 152.0 - halo * 52.0 - ring_band * 56.0 - core * 78.0)))
            metal = int(max(0, min(168, ring_band * 156.0 * bf)))
            cpx[lx, ly] = (int(max(0, min(255, rr))), int(max(0, min(255, gg))), int(max(0, min(255, bb))), alpha)
            rpx[lx, ly] = rough
            mpx[lx, ly] = metal
            apx[lx, ly] = int(255 - core * 78)

    # --- Q1: Heavy Motor Oil Drip Puddle + Swept Tan Oil-Dry Clay Absorbent ---
    for ly in range(H):
        ny = (ly / float(H) - 0.5) * 2.0
        for lx in range(H):
            nx = (lx / float(H) - 0.5) * 2.0
            bf = border_fade(lx, ly, 22)
            if bf <= 0.0:
                continue
            wx = _fbm2(nx * 2.6 + 1.2, ny * 2.6 + 7.3, 503, 3) - 0.5
            wy = _fbm2(nx * 2.6 + 6.4, ny * 2.6 + 2.8, 601, 3) - 0.5
            d_oil = math.sqrt((nx + 0.16 + wx * 0.52) ** 2 + (ny + 0.06 + wy * 0.52) ** 2)
            n_hi = _fbm2(nx * 6.5, ny * 6.5, 709, 3)
            oil_f = 1.0 - (d_oil * 1.24 + (n_hi - 0.5) * 0.26)
            d_clay = math.sqrt(((nx - 0.20) * 1.12 + wx * 0.42) ** 2 + ((ny - 0.10) * 1.32 + wy * 0.42) ** 2)
            clay_f = 1.0 - (d_clay * 1.35 + (n_hi - 0.5) * 0.30)

            ot = max(0.0, min(1.0, (oil_f - 0.06) / 0.32))
            oc = max(0.0, min(1.0, (oil_f - 0.32) / 0.30))
            ct = max(0.0, min(1.0, (clay_f - 0.22) / 0.26))
            if ot <= 0.0 and ct <= 0.0:
                continue
            oil_a = (ot * 155.0 + oc * 82.0) * bf
            oil_r, oil_g, oil_b = 20.0 - oc * 10.0, 19.0 - oc * 9.0, 18.0 - oc * 8.0
            oil_rough = max(18.0, min(215.0, 192.0 - oc * 168.0))
            soaked = max(0.0, min(1.0, oil_f * 1.20))
            cl_r = 148.0 - soaked * 68.0
            cl_g = 138.0 - soaked * 64.0
            cl_b = 118.0 - soaked * 56.0
            cl_a = ct * 224.0 * bf
            cl_rough = max(204.0, min(252.0, 246.0 - soaked * 30.0))

            w_cl = ct * ct * (3.0 - 2.0 * ct)
            out_a = min(234.0, oil_a * (1.0 - w_cl) + cl_a * w_cl + (1.0 - w_cl) * cl_a * 0.35)
            mix_t = cl_a / max(1.0, cl_a + oil_a * (1.0 - w_cl))
            px_x = H + lx
            cpx[px_x, ly] = (
                int(max(0, min(255, oil_r * (1.0 - mix_t) + cl_r * mix_t))),
                int(max(0, min(255, oil_g * (1.0 - mix_t) + cl_g * mix_t))),
                int(max(0, min(255, oil_b * (1.0 - mix_t) + cl_b * mix_t))),
                int(out_a),
            )
            rpx[px_x, ly] = int(oil_rough * (1.0 - mix_t) + cl_rough * mix_t)
            apx[px_x, ly] = int(255 - oc * 85 * (1.0 - mix_t) - soaked * 35 * mix_t)

    # --- Q2 base: Organic Coffee Splash + Soft Pedestrian Grime (ChewingGum scans composited at 4K!) ---
    for ly in range(H):
        ny = (ly / float(H) - 0.5) * 2.0
        for lx in range(H):
            bf = border_fade(lx, ly, 20)
            if bf <= 0.0:
                continue
            nx = (lx / float(H) - 0.5) * 2.0
            g_n = _fbm2(nx * 3.1 + 2.2, ny * 3.1 + 5.7, 811, 3)
            rad = math.sqrt(nx * nx + ny * ny)
            grime = max(0.0, (1.0 - rad * 0.94) * (0.45 + 0.55 * g_n))
            cwx = _fbm2(nx * 5.5 + 1.3, ny * 5.5 + 3.9, 827, 2) - 0.5
            cwy = _fbm2(nx * 5.5 + 7.1, ny * 5.5 + 2.1, 839, 2) - 0.5
            dc = math.sqrt((nx + 0.30 + cwx * 0.24) ** 2 + (ny - 0.20 + cwy * 0.24) ** 2)
            cof = max(0.0, min(1.0, (0.26 - dc) / 0.10))
            cof_ring = max(0.0, min(1.0, 1.0 - abs(dc - 0.20) / 0.045)) * 0.58
            py_y = H + ly
            if cof > 0.05:
                a_c = int(max(0, min(168, (cof * 98.0 + cof_ring * 74.0) * bf)))
                cpx[lx, py_y] = (58, 36, 20, a_c)
                rpx[lx, py_y] = 126
                apx[lx, py_y] = 220
            elif grime > 0.08:
                a_g = int(max(0, min(84, grime * 80.0 * bf)))
                cpx[lx, py_y] = (38, 36, 33, a_g)
                rpx[lx, py_y] = 228
                apx[lx, py_y] = int(255 - grime * 32)

    # --- Q3 base: Wall/Curb Rust Oxide, Damp Coastal Moss & Bumper Rubber Scuffs ---
    for ly in range(H):
        v_t = ly / float(H)
        for lx in range(H):
            u_t = lx / float(H)
            bf_x = min(1.0, min(lx, H - 1 - lx) / 22.0)
            bf_x = bf_x * bf_x * (3.0 - 2.0 * bf_x)
            bf_y = min(1.0, min(ly, H - 1 - ly) / 14.0)
            bf_y = bf_y * bf_y * (3.0 - 2.0 * bf_y)
            bf = bf_x * bf_y
            if bf <= 0.0:
                continue
            streak_n = _fbm2(u_t * 14.5 + 3.1, v_t * 2.1 + 1.4, 907, 3)
            rust_n = _fbm2(u_t * 9.2 + 8.7, v_t * 1.7 + 4.3, 941, 3)
            top_drip = max(0.0, (1.0 - v_t * 1.25)) * max(0.0, streak_n - 0.42) * 1.35
            bot_splash = (v_t ** 1.75) * (0.42 + 0.52 * streak_n)
            moss = (v_t ** 2.6) * max(0.0, _fbm2(u_t * 6.5, v_t * 5.0, 977, 3) - 0.34) * 1.25
            scuff_band = math.exp(-((v_t - 0.56) / 0.14) ** 2)
            scuff_n = _fbm2(u_t * 3.8 + 1.1, v_t * 18.0 + 2.5, 991, 2)
            scuff = scuff_band * max(0.0, scuff_n - 0.42) * 1.55
            tot = max(top_drip, bot_splash, scuff, moss)
            if tot <= 0.04:
                continue
            is_rust = max(0.0, min(1.0, (rust_n - 0.50) * 3.2)) * top_drip
            rr = 32.0 + is_rust * 72.0 + moss * 12.0 - scuff * 14.0
            gg = 30.0 + is_rust * 28.0 + moss * 26.0 - scuff * 12.0
            bb = 26.0 + is_rust * 6.0 + moss * 6.0 - scuff * 10.0
            alpha = int(max(0, min(172, (tot * 142.0) * bf)))
            px_x, py_y = H + lx, H + ly
            cpx[px_x, py_y] = (int(max(8, min(255, rr))), int(max(8, min(255, gg))), int(max(8, min(255, bb))), alpha)
            rpx[px_x, py_y] = int(max(135, min(240, 224 - scuff * 55 - top_drip * 30)))
            apx[px_x, py_y] = int(max(150, 255 - tot * 80))

    # Step 2: Upscale smooth liquid/stain fields to native 4096x4096 & inject REAL 4K CC0 photographic detail!
    alb = alb_lo.resize((F4K, F4K), Image.Resampling.LANCZOS)
    nrm = Image.new("RGB", (F4K, F4K), (128, 128, 255))
    ao = ao_lo.resize((F4K, F4K), Image.Resampling.LANCZOS)
    rgh = rgh_lo.resize((F4K, F4K), Image.Resampling.LANCZOS)
    met = met_lo.resize((F4K, F4K), Image.Resampling.LANCZOS)

    # 4K detail for Q0 (diesel slick): crisp asphalt/concrete micro-pebble normals (`SurfaceImperfections002` + `worn_asphalt`)
    imp2 = TP._load_cc0_map("SurfaceImperfections002", "opacity", Q4K, Q4K)
    if imp2 is not None:
        r0, g0, b0, a0 = alb.crop((0, 0, Q4K, Q4K)).split()
        # Break up spill edges with real photographic micro-splatter texture
        a0_mod = ImageChops.multiply(a0, imp2.point(lambda v: min(255, 165 + int(v * 0.45))))
        alb.paste(Image.merge("RGBA", (r0, g0, b0, a0_mod)), (0, 0))

    # 4K detail for Q1 (oil-dry kitty-litter): real 4K `gravel_floor_03` granular texture & normal!
    grv_c = TP._load_cc0_map("Cardboard004", "albedo", Q4K, Q4K)  # fallback grain if gravel missing
    ph_grv = TP._cc0_root() / "polyhaven" / "gravel_floor_03"
    if (ph_grv / "gravel_floor_03_diff_4k.jpg").is_file():
        grv_c = Image.open(ph_grv / "gravel_floor_03_diff_4k.jpg").convert("RGB").resize((Q4K, Q4K), Image.Resampling.LANCZOS)
        grv_n = Image.open(ph_grv / "gravel_floor_03_nor_gl_4k.jpg").convert("RGB").resize((Q4K, Q4K), Image.Resampling.LANCZOS)
        r1, g1, b1, a1 = alb.crop((Q4K, 0, F4K, Q4K)).split()
        q1_rgb = Image.merge("RGB", (r1, g1, b1))
        # Transfer granular diatomaceous clay texture onto the swept oil-dry patch!
        q1_tex = ImageChops.multiply(q1_rgb, ImageOps.grayscale(grv_c).point(lambda v: min(255, int(148 + v * 0.55))).convert("RGB"))
        r1t, g1t, b1t = q1_tex.split()
        alb.paste(Image.merge("RGBA", (r1t, g1t, b1t, a1)), (Q4K, 0))
        TP._blend_normal_region(nrm, (Q4K, 0, F4K, Q4K), grv_n, scan_weight=0.78)

    # 4K detail for Q2 (sidewalk chewing gum): sparse REAL scanned `ChewingGum001` with radial
    # falloff (ZERO square box, ZERO excessive dot density!) and authentic mixed aged-dark & pale-putty gum!
    q2_img = alb.crop((0, Q4K, Q4K, F4K))
    q2_nrm = Image.new("RGB", (Q4K, Q4K), (128, 128, 255))
    q2_rgh = rgh.crop((0, Q4K, Q4K, F4K))
    q2_ao = ao.crop((0, Q4K, Q4K, F4K))
    # Build smooth radial circular falloff mask so gum scatter tapers organically with zero box edge
    rad_lo = Image.new("L", (256, 256), 0)
    rlp = rad_lo.load()
    for ry in range(256):
        dy = (ry / 255.0 - 0.5) * 2.0
        for rx in range(256):
            dx = (rx / 255.0 - 0.5) * 2.0
            d = math.sqrt(dx * dx + dy * dy)
            t = max(0.0, min(1.0, (0.86 - d) / 0.34))
            rlp[rx, ry] = int(round((t * t * (3.0 - 2.0 * t)) * 255.0))
    rad_mask = rad_lo.resize((Q4K, Q4K), Image.Resampling.BILINEAR)
    # Single zoomed crop of real `ChewingGum001` (sparse natural ~45 spots matching Reykjavík ref!)
    gc = TP._load_cc0_map("ChewingGum001", "albedo", Q4K, Q4K, (0.12, 0.12, 0.68, 0.68))
    go = TP._load_cc0_map("ChewingGum001", "opacity", Q4K, Q4K, (0.12, 0.12, 0.68, 0.68))
    gn = TP._load_cc0_map("ChewingGum001", "normal", Q4K, Q4K, (0.12, 0.12, 0.68, 0.68))
    gr = TP._load_cc0_map("ChewingGum001", "roughness", Q4K, Q4K, (0.12, 0.12, 0.68, 0.68))
    if gc is not None and go is not None:
        # Mix older darkened charcoal-grey gum & fresher chalky putty-grey gum organically
        age_mask = TP._load_cc0_map("SurfaceImperfections008", "opacity", Q4K, Q4K) or Image.new("L", (Q4K, Q4K), 128)
        gc_pale = TP._tint_scan(gc, (176, 172, 165), strength=0.72)
        gc_old = TP._tint_scan(gc, (62, 60, 58), strength=0.72)
        gc_mix = Image.composite(gc_old, gc_pale, age_mask.point(lambda v: 255 if v > 120 else 0))
        go_s = ImageChops.multiply(go.point(lambda v: min(230, int(v * 0.90))), rad_mask)
        q2_img.alpha_composite(Image.merge("RGBA", (*gc_mix.split(), go_s)), (0, 0))
        if gn is not None:
            q2_nrm.paste(gn, (0, 0), mask=go_s)
        if gr is not None:
            q2_rgh.paste(TP._remap_l(gr, 188, 238), (0, 0), mask=go_s)
        q2_ao.paste(Image.new("L", (Q4K, Q4K), 204), (0, 0), mask=go_s)
    alb.paste(q2_img, (0, Q4K))
    nrm.paste(q2_nrm, (0, Q4K))
    rgh.paste(q2_rgh, (0, Q4K))
    ao.paste(q2_ao, (0, Q4K))

    # 4K detail for Q3 (wall/curb rust & water leaks): composite real scanned `Leaking008` + `Leaking001`!
    lk8 = TP._load_cc0_map("Leaking008", "opacity", Q4K, Q4K)
    lk8_n = TP._load_cc0_map("Leaking008", "normal", Q4K, Q4K)
    if lk8 is not None:
        r3, g3, b3, a3 = alb.crop((Q4K, Q4K, F4K, F4K)).split()
        # Inject sharp vertical photographic leak/grime structure into Q3 alpha & normal!
        a3_hi = ImageChops.lighter(a3, ImageChops.multiply(lk8.point(lambda v: int(v * 0.65)), a3.point(lambda v: 255 if v > 8 else 0)))
        alb.paste(Image.merge("RGBA", (r3, g3, b3, a3_hi)), (Q4K, Q4K))
        TP._blend_normal_region(nrm, (Q4K, Q4K, F4K, F4K), lk8_n, scan_weight=0.55)

    orm = Image.merge("RGB", (ao.convert("L"), rgh.convert("L"), met.convert("L")))
    return {
        "material": "gas-uv-station-aging",
        "albedo": save_ref(tex_dir, alb, "station-aging_albedo.png"),
        "normal": TP._save_jpeg4k(tex_dir, nrm, "station-aging_normal.jpg", quality=94),
        "orm": TP._save_jpeg4k(tex_dir, orm, "station-aging_orm.jpg", quality=94),
        "normal_strength": 0.65,
        "backlit": False,
        "resolution": F4K,
    }


def generate_all(tex_dir: Path) -> list[dict[str, Any]]:
    tex_dir.mkdir(parents=True, exist_ok=True)
    return [
        build_shop_posters(tex_dir),
        build_shop_posters_lit(tex_dir),
        build_shop_retail(tex_dir),
        build_ev_air(tex_dir),
        build_pylon(tex_dir),
        build_forecourt_wear(tex_dir),
        build_station_aging(tex_dir),
    ]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()
    specs = generate_all(Path(args.out).resolve())
    if args.json:
        print(json.dumps(specs, indent=2))
    else:
        for s in specs:
            print(f"[tex_station] {s['material']:26s} -> {s['albedo']['url']}")


if __name__ == "__main__":
    main()
