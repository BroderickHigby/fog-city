#!/usr/bin/env python3
"""Shared high-DPI (1024x1024 -> 512x512 LANCZOS) Pillow graphic design & PBR map
synthesis toolkit for Bay Market dry-goods & pantry assets.

Generates:
  - `<sku>_albedo.png` : 512x512 RGBA8 sRGB packaging artwork
  - `<sku>_normal.png` : 512x512 RGBA8 tangent-space OpenGL (+Y up) normal map
  - `<sku>_orm.png`    : 512x512 RGBA8 packed (R=AO, G=Roughness, B=Metallic, A=255)

Runs under standard macOS Python 3 with Pillow (`/usr/bin/python3`) and uses real
macOS system typography (`/System/Library/Fonts/`).
"""

from __future__ import annotations

import hashlib
import math
import random
from pathlib import Path
from typing import Any, Sequence

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont, ImageMath

REPO_ROOT = Path(__file__).resolve().parents[5]
PANTRY_OUT_DIR = REPO_ROOT / "public" / "assets" / "buildings" / "supermarket" / "goods" / "pantry"
PANTRY_URL_PREFIX = "/assets/buildings/supermarket/goods/pantry"

TEX_HI = 1024
TEX_OUT = 512

# ==============================================================================
# Verified macOS system font registry (font path, TTC face index)
# ==============================================================================

FONT_SPECS: dict[str, tuple[str, int]] = {
    "clarendon_black": ("/System/Library/Fonts/Supplemental/SuperClarendon.ttc", 7),
    "clarendon_bold": ("/System/Library/Fonts/Supplemental/SuperClarendon.ttc", 5),
    "clarendon_reg": ("/System/Library/Fonts/Supplemental/SuperClarendon.ttc", 0),
    "rockwell_bold": ("/System/Library/Fonts/Supplemental/Rockwell.ttc", 2),
    "rockwell_reg": ("/System/Library/Fonts/Supplemental/Rockwell.ttc", 0),
    "didot_bold": ("/System/Library/Fonts/Supplemental/Didot.ttc", 2),
    "didot_italic": ("/System/Library/Fonts/Supplemental/Didot.ttc", 1),
    "didot_reg": ("/System/Library/Fonts/Supplemental/Didot.ttc", 0),
    "baskerville_bold": ("/System/Library/Fonts/Supplemental/Baskerville.ttc", 1),
    "baskerville_semi": ("/System/Library/Fonts/Supplemental/Baskerville.ttc", 4),
    "baskerville_italic": ("/System/Library/Fonts/Supplemental/Baskerville.ttc", 2),
    "baskerville_reg": ("/System/Library/Fonts/Supplemental/Baskerville.ttc", 0),
    "copperplate_bold": ("/System/Library/Fonts/Supplemental/Copperplate.ttc", 2),
    "copperplate_reg": ("/System/Library/Fonts/Supplemental/Copperplate.ttc", 0),
    "georgia_bold": ("/System/Library/Fonts/Supplemental/Georgia Bold.ttf", 0),
    "georgia_italic": ("/System/Library/Fonts/Supplemental/Georgia Italic.ttf", 0),
    "georgia_reg": ("/System/Library/Fonts/Supplemental/Georgia.ttf", 0),
    "futura_cond_extra": ("/System/Library/Fonts/Supplemental/Futura.ttc", 4),
    "futura_bold": ("/System/Library/Fonts/Supplemental/Futura.ttc", 2),
    "futura_med": ("/System/Library/Fonts/Supplemental/Futura.ttc", 0),
    "din_cond": ("/System/Library/Fonts/Supplemental/DIN Condensed Bold.ttf", 0),
    "din_alt": ("/System/Library/Fonts/Supplemental/DIN Alternate Bold.ttf", 0),
    "avenir_bold": ("/System/Library/Fonts/Avenir Next.ttc", 0),
    "avenir_demi": ("/System/Library/Fonts/Avenir Next.ttc", 2),
    "avenir_reg": ("/System/Library/Fonts/Avenir Next.ttc", 7),
    "avenir_cond_bold": ("/System/Library/Fonts/Avenir Next Condensed.ttc", 0),
    "avenir_cond_demi": ("/System/Library/Fonts/Avenir Next Condensed.ttc", 2),
    "helv_bold": ("/System/Library/Fonts/HelveticaNeue.ttc", 1),
    "helv_cond_bold": ("/System/Library/Fonts/HelveticaNeue.ttc", 4),
    "helv_reg": ("/System/Library/Fonts/HelveticaNeue.ttc", 0),
    "arial_black": ("/System/Library/Fonts/Supplemental/Arial Black.ttf", 0),
    "arial_bold": ("/System/Library/Fonts/Supplemental/Arial Bold.ttf", 0),
    "arial_narrow_bold": ("/System/Library/Fonts/Supplemental/Arial Narrow Bold.ttf", 0),
    "script": ("/System/Library/Fonts/Supplemental/SignPainter.ttc", 1),
}

_FONT_CACHE: dict[tuple[str, int], ImageFont.FreeTypeFont] = {}


def get_font(key: str, size: int) -> ImageFont.FreeTypeFont:
    """Load and cache a crisp macOS TrueType font at integer pixel `size`."""
    sz = max(6, int(round(size)))
    ck = (key, sz)
    if ck in _FONT_CACHE:
        return _FONT_CACHE[ck]
    path, idx = FONT_SPECS.get(key, FONT_SPECS["helv_bold"])
    try:
        f = ImageFont.truetype(path, sz, index=idx)
    except OSError:
        f = ImageFont.truetype("/System/Library/Fonts/HelveticaNeue.ttc", sz, index=1)
    _FONT_CACHE[ck] = f
    return f


def fit_font(key: str, text: str, max_width: int, start_size: int, min_size: int = 10) -> ImageFont.FreeTypeFont:
    """Return the largest font <= `start_size` whose rendered `text` fits `max_width`."""
    sz = int(start_size)
    while sz > min_size:
        f = get_font(key, sz)
        bb = f.getbbox(text)
        w = bb[2] - bb[0]
        if w <= max_width:
            return f
        sz -= 2 if sz > 28 else 1
    return get_font(key, min_size)


# ==============================================================================
# Editorial Typography & Graphic Primitives
# ==============================================================================

def draw_text_centered(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    text: str,
    font: ImageFont.FreeTypeFont,
    fill: Sequence[int],
    stroke_width: int = 0,
    stroke_fill: Sequence[int] | None = None,
    shadow_offset: tuple[int, int] | None = None,
    shadow_fill: Sequence[int] = (0, 0, 0, 110),
) -> tuple[int, int, int, int]:
    """Draw `text` visually centered on `(cx, cy)` using exact glyph bbox."""
    bb = draw.textbbox((0, 0), text, font=font, stroke_width=stroke_width)
    w = bb[2] - bb[0]
    h = bb[3] - bb[1]
    x = int(round(cx - w * 0.5 - bb[0]))
    y = int(round(cy - h * 0.5 - bb[1]))
    f_val: Any = fill[0] if (not isinstance(fill, int) and len(fill) == 1) else (fill if isinstance(fill, int) else tuple(fill))
    sf_val: Any = (
        None
        if stroke_fill is None
        else (stroke_fill[0] if (not isinstance(stroke_fill, int) and len(stroke_fill) == 1) else (stroke_fill if isinstance(stroke_fill, int) else tuple(stroke_fill)))
    )
    if shadow_offset is not None:
        sh_val: Any = shadow_fill[0] if (not isinstance(shadow_fill, int) and len(shadow_fill) == 1) else (shadow_fill if isinstance(shadow_fill, int) else tuple(shadow_fill))
        draw.text(
            (x + shadow_offset[0], y + shadow_offset[1]),
            text,
            font=font,
            fill=sh_val,
            stroke_width=stroke_width,
            stroke_fill=sh_val,
        )
    draw.text(
        (x, y),
        text,
        font=font,
        fill=f_val,
        stroke_width=stroke_width,
        stroke_fill=sf_val,
    )
    return (x + bb[0], y + bb[1], x + bb[2], y + bb[3])


def draw_text_tracked(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    text: str,
    font: ImageFont.FreeTypeFont,
    fill: Sequence[int],
    tracking: float = 2.0,
) -> None:
    """Draw horizontally letter-spaced (tracked) uppercase editorial typography."""
    if not text:
        return
    advances = [draw.textlength(ch, font=font) for ch in text]
    total_w = sum(advances) + tracking * max(0, len(text) - 1)
    bb = draw.textbbox((0, 0), text, font=font)
    h = bb[3] - bb[1]
    cur_x = cx - total_w * 0.5
    y = cy - h * 0.5 - bb[1]
    for ch, adv in zip(text, advances):
        draw.text((cur_x, y), ch, font=font, fill=tuple(fill))
        cur_x += adv + tracking


def draw_vgrad(
    img: Image.Image,
    box: tuple[int, int, int, int],
    top_rgb: Sequence[int],
    bot_rgb: Sequence[int],
) -> None:
    """Fill rectangular `box = (x0, y0, x1, y1)` with a smooth vertical RGB gradient."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    if w <= 0 or h <= 0:
        return
    strip = Image.new("RGBA", (1, h))
    px = strip.load()
    for i in range(h):
        t = i / max(1, h - 1)
        r = int(round(top_rgb[0] * (1 - t) + bot_rgb[0] * t))
        g = int(round(top_rgb[1] * (1 - t) + bot_rgb[1] * t))
        b = int(round(top_rgb[2] * (1 - t) + bot_rgb[2] * t))
        px[0, i] = (r, g, b, 255)
    grad = strip.resize((w, h), Image.Resampling.NEAREST)
    img.paste(grad, (x0, y0))


def draw_radial_glow(
    img: Image.Image,
    cx: int,
    cy: int,
    radius: int,
    color_rgb: Sequence[int],
    alpha_max: int = 120,
) -> None:
    """Composite a soft radial spotlight/glow centered at `(cx, cy)`."""
    r = max(4, int(radius))
    overlay = Image.new("RGBA", (r * 2, r * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    steps = 16
    for i in range(steps, 0, -1):
        frac = i / steps
        rad = int(r * frac)
        a = int(alpha_max * ((1.0 - frac) ** 1.6))
        if a > 0:
            d.ellipse((r - rad, r - rad, r + rad, r + rad), fill=(color_rgb[0], color_rgb[1], color_rgb[2], a))
    overlay = overlay.filter(ImageFilter.GaussianBlur(radius=max(2, r // 10)))
    img.alpha_composite(overlay, (cx - r, cy - r))


def draw_starburst_badge(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    r_outer: float,
    r_inner: float,
    points: int,
    fill: Sequence[int],
    outline: Sequence[int] | None = None,
    width: int = 2,
) -> None:
    """Draw a classic scalloped/starburst artisanal product seal."""
    pts: list[tuple[float, float]] = []
    for i in range(points * 2):
        ang = (math.pi * i) / points - math.pi * 0.5
        rad = r_outer if (i % 2 == 0) else r_inner
        pts.append((cx + math.cos(ang) * rad, cy + math.sin(ang) * rad))
    draw.polygon(pts, fill=tuple(fill), outline=tuple(outline) if outline else None)
    if outline and width > 1:
        draw.line(pts + [pts[0]], fill=tuple(outline), width=width, joint="curve")


def draw_barcode(
    draw: ImageDraw.ImageDraw,
    box: tuple[int, int, int, int],
    digits: str = "0 74821 04192 8",
    bg: Sequence[int] = (252, 250, 245, 255),
    fg: Sequence[int] = (20, 20, 22, 255),
) -> None:
    """Draw a razor-sharp realistic UPC-A barcode with white quiet zone & digits."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    if w < 30 or h < 20:
        return
    draw.rectangle(box, fill=tuple(bg), outline=(180, 178, 172, 255), width=1)
    pad_x = max(6, int(w * 0.08))
    pad_top = max(4, int(h * 0.10))
    txt_h = max(12, int(h * 0.24))
    bar_y0 = y0 + pad_top
    bar_y1 = y1 - txt_h
    bar_y1_guard = y1 - int(txt_h * 0.55)

    # Deterministic 95-module UPC-A bar pattern seeded from digits
    rng = random.Random(digits)
    bits: list[int] = [1, 0, 1]  # left guard
    for _ in range(42):
        bits.append(1 if rng.random() < 0.48 else 0)
    bits.extend([0, 1, 0, 1, 0])  # center guard
    for _ in range(42):
        bits.append(1 if rng.random() < 0.48 else 0)
    bits.extend([1, 0, 1])  # right guard

    usable_w = max(10, w - 2 * pad_x)
    n = len(bits)
    for i, bit in enumerate(bits):
        if not bit:
            continue
        bx0 = x0 + pad_x + int(i * usable_w / n)
        bx1 = max(bx0 + 1, x0 + pad_x + int((i + 1) * usable_w / n))
        is_guard = (i < 3) or (45 <= i < 50) or (i >= n - 3)
        by1 = bar_y1_guard if is_guard else bar_y1
        draw.rectangle((bx0, bar_y0, bx1, by1), fill=tuple(fg))

    f = fit_font("din_alt", digits, max_width=w - 10, start_size=max(10, int(txt_h * 0.82)), min_size=8)
    draw_text_centered(draw, (x0 + x1) * 0.5, y1 - txt_h * 0.45, digits, f, fg)


def draw_nutrition_facts(
    draw: ImageDraw.ImageDraw,
    box: tuple[int, int, int, int],
    servings: str = "About 9 servings",
    serving_size: str = "2/3 cup (55g)",
    calories: str = "210",
    rows: Sequence[tuple[str, str, str]] | None = None,
    bg: Sequence[int] = (252, 250, 246, 255),
    fg: Sequence[int] = (18, 18, 20, 255),
) -> None:
    """Draw a high-DPI authentic FDA-style Nutrition Facts panel."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    if w < 60 or h < 120:
        return
    draw.rectangle(box, fill=tuple(bg), outline=tuple(fg), width=2)
    pad = max(5, int(w * 0.055))
    lx, rx = x0 + pad, x1 - pad
    inner_w = rx - lx
    y = y0 + pad

    # Header
    f_hdr = fit_font("arial_black", "Nutrition Facts", inner_w, start_size=max(14, int(w * 0.17)), min_size=10)
    draw.text((lx, y), "Nutrition Facts", font=f_hdr, fill=tuple(fg))
    y += int(f_hdr.size * 1.18)
    draw.line((lx, y, rx, y), fill=tuple(fg), width=2)
    y += 4

    f_sm = fit_font("helv_reg", f"Serving size {serving_size}", inner_w, start_size=max(9, int(w * 0.095)), min_size=8)
    f_smb = fit_font("helv_bold", f"Serving size {serving_size}", inner_w, start_size=max(9, int(w * 0.095)), min_size=8)
    draw.text((lx, y), servings, font=f_sm, fill=tuple(fg))
    y += int(f_sm.size * 1.18)
    draw.text((lx, y), "Serving size", font=f_smb, fill=tuple(fg))
    sw = draw.textlength(serving_size, font=f_smb)
    draw.text((rx - sw, y), serving_size, font=f_smb, fill=tuple(fg))
    y += int(f_smb.size * 1.25)

    # Thick calories bar
    bar_h = max(5, int(h * 0.016))
    draw.rectangle((lx, y, rx, y + bar_h), fill=tuple(fg))
    y += bar_h + 4

    f_cal_lbl = get_font("arial_bold", max(11, int(w * 0.115)))
    f_cal_num = get_font("arial_black", max(16, int(w * 0.21)))
    draw.text((lx, y), "Calories", font=f_cal_lbl, fill=tuple(fg))
    cw = draw.textlength(calories, font=f_cal_num)
    draw.text((rx - cw, y - 3), calories, font=f_cal_num, fill=tuple(fg))
    y += int(f_cal_num.size * 1.15)
    draw.rectangle((lx, y, rx, y + max(3, bar_h // 2)), fill=tuple(fg))
    y += max(3, bar_h // 2) + 4

    dv_txt = "% Daily Value*"
    f_xs = get_font("helv_bold", max(8, int(w * 0.082)))
    dvw = draw.textlength(dv_txt, font=f_xs)
    draw.text((rx - dvw, y), dv_txt, font=f_xs, fill=tuple(fg))
    y += int(f_xs.size * 1.25)

    default_rows = rows or [
        ("Total Fat", "4g", "5%"),
        ("  Sat. Fat", "0.5g", "3%"),
        ("Sodium", "140mg", "6%"),
        ("Total Carb.", "38g", "14%"),
        ("  Dietary Fiber", "5g", "18%"),
        ("  Total Sugars", "7g", ""),
        ("Protein", "6g", "12%"),
        ("Iron", "2.4mg", "15%"),
        ("Potassium", "210mg", "4%"),
    ]
    row_step = max(12, min(int((y1 - pad - y - 16) / max(1, len(default_rows))), int(w * 0.145)))
    f_row_b = get_font("helv_bold", max(8, int(row_step * 0.62)))
    f_row_r = get_font("helv_reg", max(8, int(row_step * 0.60)))
    for label, amt, pct in default_rows:
        if y + row_step > y1 - pad - 12:
            break
        draw.line((lx, y, rx, y), fill=(90, 90, 95, 255), width=1)
        y += 2
        is_sub = label.startswith("  ")
        f_use = f_row_r if is_sub else f_row_b
        draw.text((lx, y), f"{label} {amt}", font=f_use, fill=tuple(fg))
        if pct:
            pw = draw.textlength(pct, font=f_row_b)
            draw.text((rx - pw, y), pct, font=f_row_b, fill=tuple(fg))
        y += row_step - 2

    if y + 10 < y1 - pad:
        draw.rectangle((lx, y, rx, y + 3), fill=tuple(fg))
        y += 5
        f_foot = get_font("helv_reg", max(7, int(w * 0.068)))
        draw.text((lx, y), "*Based on a 2,000 calorie diet.", font=f_foot, fill=(55, 55, 60, 255))


# ==============================================================================
# Procedural Heightfield, Grain & PBR Map Synthesis (Pure C-Accelerated PIL)
# ==============================================================================

def make_noise_tile(size: int, seed: int, lo: int = 112, hi: int = 144, blur: float = 0.0) -> Image.Image:
    """Deterministic grayscale noise tile in `[lo, hi]` using seeded PRNG."""
    rng = random.Random(seed)
    span = max(1, hi - lo)
    raw = bytes(lo + rng.randrange(span + 1) for _ in range(size * size))
    img = Image.frombytes("L", (size, size), raw)
    if blur > 0.0:
        img = img.filter(ImageFilter.GaussianBlur(radius=blur))
    return img


def make_paper_grain(size: int, seed: int, strength: int = 10) -> Image.Image:
    """Fine coated/uncoated cardstock paper tooth heightfield centered at 128."""
    fine = make_noise_tile(size // 2, seed, 128 - strength, 128 + strength, blur=0.5).resize(
        (size, size), Image.Resampling.BILINEAR
    )
    coarse = make_noise_tile(size // 8, seed + 17, 128 - strength // 2, 128 + strength // 2, blur=1.2).resize(
        (size, size), Image.Resampling.BICUBIC
    )
    return Image.blend(fine, coarse, 0.35)


def make_laid_cotton_paper(size: int, seed: int) -> Image.Image:
    """Heavy laid cotton wine/olive-oil estate paper with subtle horizontal fiber ribs."""
    base = make_paper_grain(size, seed, strength=14)
    lines = Image.new("L", (size, size), 128)
    d = ImageDraw.Draw(lines)
    for y in range(0, size, 4):
        v = 136 if (y % 8 == 0) else 120
        d.line((0, y, size, y), fill=v, width=1)
    lines = lines.filter(ImageFilter.GaussianBlur(radius=0.8))
    return Image.blend(base, lines, 0.45)


def make_kraft_fiber_grain(size: int, seed: int) -> tuple[Image.Image, Image.Image]:
    """Return `(height_L, fleck_tint_L)` for tactile unbleached kraft paper coffee bags."""
    h = make_paper_grain(size, seed, strength=18)
    rng = random.Random(seed + 99)
    flecks = Image.new("L", (size, size), 128)
    df = ImageDraw.Draw(flecks)
    dh = ImageDraw.Draw(h)
    for _ in range(1800):
        x = rng.randrange(size)
        y = rng.randrange(size)
        ln = rng.randint(4, 16)
        ang = rng.uniform(0, math.pi)
        x2 = x + int(math.cos(ang) * ln)
        y2 = y + int(math.sin(ang) * ln)
        c = rng.choice((95, 108, 146, 158))
        df.line((x, y, x2, y2), fill=c, width=1)
        dh.line((x, y, x2, y2), fill=134 if c > 128 else 122, width=1)
    h = h.filter(ImageFilter.GaussianBlur(radius=0.7))
    return h, flecks


def make_foil_crinkle_height(size: int, seed: int) -> Image.Image:
    """Organic crinkly BOPP metallized chip-bag heightfield with soft creases."""
    c1 = make_noise_tile(24, seed, 40, 215, blur=1.4).resize((size, size), Image.Resampling.BICUBIC)
    c2 = make_noise_tile(48, seed + 31, 75, 180, blur=1.0).resize((size, size), Image.Resampling.BICUBIC)
    c3 = make_noise_tile(128, seed + 67, 108, 148, blur=0.8).resize((size, size), Image.Resampling.BILINEAR)
    h = Image.blend(c1, c2, 0.45)
    h = Image.blend(h, c3, 0.25)
    # Add diagonal tension crinkle streaks radiating subtly from pillow corners
    streak = Image.new("L", (size, size), 128)
    ds = ImageDraw.Draw(streak)
    rng = random.Random(seed + 111)
    for _ in range(42):
        x0 = rng.randrange(size)
        y0 = rng.randrange(size)
        ang = rng.uniform(-0.7, 0.7)
        ln = rng.randint(80, 260)
        v = rng.choice((102, 154))
        ds.line((x0, y0, x0 + int(math.cos(ang) * ln), y0 + int(math.sin(ang) * ln)), fill=v, width=rng.randint(5, 14))
    streak = streak.filter(ImageFilter.GaussianBlur(radius=9.0))
    return Image.blend(h, streak, 0.35)


def make_brushed_metal_height(size: int, seed: int, horizontal: bool = True) -> Image.Image:
    """Anisotropic brushed tinplate/foil steel micro-scratches."""
    if horizontal:
        n = make_noise_tile(size // 4, seed, 108, 148, blur=0.4).resize((size, size), Image.Resampling.BILINEAR)
        # Stretch horizontally by downscaling X then upscaling X
        n = n.resize((size // 12, size), Image.Resampling.BILINEAR).resize((size, size), Image.Resampling.BILINEAR)
    else:
        n = make_noise_tile(size // 4, seed, 108, 148, blur=0.4).resize((size, size), Image.Resampling.BILINEAR)
        n = n.resize((size, size // 12), Image.Resampling.BILINEAR).resize((size, size), Image.Resampling.BILINEAR)
    return n


def apply_paper_tint(albedo: Image.Image, grain_l: Image.Image, amount: float = 0.06) -> Image.Image:
    """Subtly modulate albedo brightness by a grain map centered at 128 for tactile realism."""
    r, g, b, a = albedo.split()
    scale = float(amount) / 128.0
    r2 = ImageMath.lambda_eval(
        lambda d: d["c"] * (1.0 + (d["g"] - 128.0) * scale),
        c=r.convert("F"),
        g=grain_l.convert("F"),
    )
    g2 = ImageMath.lambda_eval(
        lambda d: d["c"] * (1.0 + (d["g"] - 128.0) * scale),
        c=g.convert("F"),
        g=grain_l.convert("F"),
    )
    b2 = ImageMath.lambda_eval(
        lambda d: d["c"] * (1.0 + (d["g"] - 128.0) * scale),
        c=b.convert("F"),
        g=grain_l.convert("F"),
    )
    def to_u8(im: Image.Image) -> Image.Image:
        return ImageMath.lambda_eval(
            lambda d: d["min"](d["max"](d["x"] + 0.5, 0.0), 255.0), x=im
        ).convert("L")

    return Image.merge("RGBA", (to_u8(r2), to_u8(g2), to_u8(b2), a))


def height_to_normal(height_l: Image.Image, strength: float = 2.5) -> Image.Image:
    """Convert grayscale heightfield `height_l` to tangent-space OpenGL (+Y up) RGBA8 normal map.

    Exact math verified against `native/eo-render/src/draw.wgsl:2410-2416` and Blender EEVEE:
      - `dx = H(x+1, y) - H(x-1, y)` (slope right) -> `nx = -dx`
      - `dy = H(x, y+1) - H(x, y-1)` (slope down)  -> `ny = +dy` (OpenGL +Y up)
      - Neutral flat surface = `(128, 128, 255, 255)`.
    """
    hf = height_l.convert("F")
    hx_p = ImageChops.offset(hf, -1, 0)
    hx_m = ImageChops.offset(hf, 1, 0)
    hy_p = ImageChops.offset(hf, 0, -1)
    hy_m = ImageChops.offset(hf, 0, 1)
    s = float(strength) / 255.0
    dx = ImageMath.lambda_eval(lambda d: (d["p"] - d["m"]) * s, p=hx_p, m=hx_m)
    dy = ImageMath.lambda_eval(lambda d: (d["p"] - d["m"]) * s, p=hy_p, m=hy_m)
    inv = ImageMath.lambda_eval(
        lambda d: 1.0 / ((d["dx"] * d["dx"] + d["dy"] * d["dy"] + 1.0) ** 0.5),
        dx=dx,
        dy=dy,
    )
    nr = ImageMath.lambda_eval(
        lambda d: d["min"](d["max"]((0.5 - 0.5 * d["dx"] * d["inv"]) * 255.0 + 0.5, 0.0), 255.0),
        dx=dx,
        inv=inv,
    ).convert("L")
    ng = ImageMath.lambda_eval(
        lambda d: d["min"](d["max"]((0.5 + 0.5 * d["dy"] * d["inv"]) * 255.0 + 0.5, 0.0), 255.0),
        dy=dy,
        inv=inv,
    ).convert("L")
    nb = ImageMath.lambda_eval(
        lambda d: d["min"](d["max"]((0.5 + 0.5 * d["inv"]) * 255.0 + 0.5, 0.0), 255.0),
        inv=inv,
    ).convert("L")
    na = Image.new("L", height_l.size, 255)
    return Image.merge("RGBA", (nr, ng, nb, na))


def file_asset_ref(path: Path) -> dict[str, Any]:
    """Compute verified `AssetRef` dict (`url`, `sha256`, `bytes`) for a file under `public/`."""
    resolved = path.resolve()
    raw = resolved.read_bytes()
    rel = resolved.relative_to((REPO_ROOT / "public").resolve()).as_posix()
    return {
        "url": "/" + rel,
        "sha256": hashlib.sha256(raw).hexdigest(),
        "bytes": len(raw),
    }


def save_pbr_set(
    sku: str,
    albedo_hi: Image.Image,
    height_hi: Image.Image,
    ao_hi: Image.Image,
    rough_hi: Image.Image,
    metal_hi: Image.Image,
    normal_strength: float = 2.6,
    out_dir: Path = PANTRY_OUT_DIR,
) -> dict[str, dict[str, Any]]:
    """LANCZOS-downsample 1024x1024 authored canvases to 512x512 RGBA8 PNG PBR maps."""
    out_dir.mkdir(parents=True, exist_ok=True)
    albedo_512 = albedo_hi.convert("RGBA").resize((TEX_OUT, TEX_OUT), Image.Resampling.LANCZOS)
    height_512 = height_hi.convert("L").resize((TEX_OUT, TEX_OUT), Image.Resampling.LANCZOS)
    normal_512 = height_to_normal(height_512, strength=normal_strength)

    ao_512 = ao_hi.convert("L").resize((TEX_OUT, TEX_OUT), Image.Resampling.LANCZOS)
    rough_512 = rough_hi.convert("L").resize((TEX_OUT, TEX_OUT), Image.Resampling.LANCZOS)
    metal_512 = metal_hi.convert("L").resize((TEX_OUT, TEX_OUT), Image.Resampling.LANCZOS)
    alpha_512 = Image.new("L", (TEX_OUT, TEX_OUT), 255)
    orm_512 = Image.merge("RGBA", (ao_512, rough_512, metal_512, alpha_512))

    p_alb = out_dir / f"{sku}_albedo.png"
    p_nrm = out_dir / f"{sku}_normal.png"
    p_orm = out_dir / f"{sku}_orm.png"

    albedo_512.save(p_alb, format="PNG", compress_level=9)
    normal_512.save(p_nrm, format="PNG", compress_level=9)
    orm_512.save(p_orm, format="PNG", compress_level=9)

    return {
        "albedo": file_asset_ref(p_alb),
        "normal": file_asset_ref(p_nrm),
        "orm": file_asset_ref(p_orm),
    }


def make_blank_pbr(
    base_rough: int = 155,
    base_metal: int = 0,
    base_ao: int = 248,
    base_height: int = 128,
) -> tuple[Image.Image, Image.Image, Image.Image, Image.Image, Image.Image]:
    """Create matched 1024x1024 `(albedo, height, ao, rough, metal)` canvases."""
    return (
        Image.new("RGBA", (TEX_HI, TEX_HI), (245, 242, 236, 255)),
        Image.new("L", (TEX_HI, TEX_HI), base_height),
        Image.new("L", (TEX_HI, TEX_HI), base_ao),
        Image.new("L", (TEX_HI, TEX_HI), base_rough),
        Image.new("L", (TEX_HI, TEX_HI), base_metal),
    )
