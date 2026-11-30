#!/usr/bin/env python3
"""High-DPI procedural PBR texture authoring utilities for Bay Market beverages & dairy.

All artwork is authored at 1024x1024 using Pillow + macOS system fonts and
downsampled via LANCZOS to 512x512 RGBA8 PNGs (`*_albedo.png`, `*_normal.png`,
`*_orm.png`) matching Earth Online's `eo_assets::kit::HIGH_RES` (512x512 RGBA8)
and `draw.wgsl` (`F_UV0_MAPS`) conventions:
  - `albedo.png`: sRGB RGBA8, alpha=255 (opaque labels) or tinted white for blend overlays
  - `normal.png`: tangent-space OpenGL (+Y up, neutral (128, 128, 255, 255))
  - `orm.png`:    R = Ambient Occlusion, G = Roughness, B = Metallic, A = 255
"""

from __future__ import annotations

import hashlib
import math
import random
from pathlib import Path
from typing import Iterable, Sequence

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

WORK_RES = 1024
OUT_RES = 512

# Verified macOS system fonts (checked on Darwin)
FONT_SPECS: dict[str, tuple[str, int]] = {
    "avenir_bold": ("/System/Library/Fonts/Avenir Next.ttc", 0),
    "avenir_bold_italic": ("/System/Library/Fonts/Avenir Next.ttc", 1),
    "avenir_demi": ("/System/Library/Fonts/Avenir Next.ttc", 2),
    "avenir_med": ("/System/Library/Fonts/Avenir Next.ttc", 5),
    "avenir_reg": ("/System/Library/Fonts/Avenir Next.ttc", 7),
    "futura_med": ("/System/Library/Fonts/Supplemental/Futura.ttc", 0),
    "futura_italic": ("/System/Library/Fonts/Supplemental/Futura.ttc", 1),
    "futura_bold": ("/System/Library/Fonts/Supplemental/Futura.ttc", 2),
    "futura_cond": ("/System/Library/Fonts/Supplemental/Futura.ttc", 3),
    "bodoni_book": ("/System/Library/Fonts/Supplemental/Bodoni 72.ttc", 0),
    "bodoni_italic": ("/System/Library/Fonts/Supplemental/Bodoni 72.ttc", 1),
    "bodoni_bold": ("/System/Library/Fonts/Supplemental/Bodoni 72.ttc", 2),
    "bask_reg": ("/System/Library/Fonts/Supplemental/Baskerville.ttc", 0),
    "bask_bold": ("/System/Library/Fonts/Supplemental/Baskerville.ttc", 1),
    "bask_semi": ("/System/Library/Fonts/Supplemental/Baskerville.ttc", 4),
    "helv_reg": ("/System/Library/Fonts/HelveticaNeue.ttc", 0),
    "helv_bold": ("/System/Library/Fonts/HelveticaNeue.ttc", 1),
    "helv_med": ("/System/Library/Fonts/HelveticaNeue.ttc", 10),
    "din_cond": ("/System/Library/Fonts/Supplemental/DIN Condensed Bold.ttf", 0),
    "din_bold": ("/System/Library/Fonts/Supplemental/DIN Alternate Bold.ttf", 0),
    "optima_reg": ("/System/Library/Fonts/Optima.ttc", 0),
    "optima_bold": ("/System/Library/Fonts/Optima.ttc", 1),
    "palatino_reg": ("/System/Library/Fonts/Palatino.ttc", 0),
    "palatino_italic": ("/System/Library/Fonts/Palatino.ttc", 1),
    "palatino_bold": ("/System/Library/Fonts/Palatino.ttc", 2),
}

_FONT_CACHE: dict[tuple[str, int], ImageFont.FreeTypeFont] = {}


def font(style: str, size: int) -> ImageFont.FreeTypeFont:
    """Load a cached macOS TrueType font at `size` px (for 1024x1024 work canvas)."""
    key = (style, int(size))
    if key in _FONT_CACHE:
        return _FONT_CACHE[key]
    path, idx = FONT_SPECS.get(style, FONT_SPECS["helv_reg"])
    try:
        f = ImageFont.truetype(path, int(size), index=idx)
    except Exception:
        f = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", int(size), index=0)
    _FONT_CACHE[key] = f
    return f


def draw_centered(
    draw: ImageDraw.ImageDraw,
    cx: float,
    y: float,
    text: str,
    fnt: ImageFont.FreeTypeFont,
    fill: tuple[int, ...],
    letter_spacing: float = 0.0,
    anchor: str = "ma",
) -> None:
    """Draw centered text with optional letter tracking (for editorial packaging headers)."""
    if abs(letter_spacing) < 0.01:
        draw.text((cx, y), text, font=fnt, fill=fill, anchor=anchor)
        return
    widths = [draw.textlength(ch, font=fnt) for ch in text]
    total = sum(widths) + letter_spacing * max(0, len(text) - 1)
    x = cx - total * 0.5
    v_anchor = "l" + anchor[1] if len(anchor) == 2 else "la"
    for ch, w in zip(text, widths):
        draw.text((x, y), ch, font=fnt, fill=fill, anchor=v_anchor)
        x += w + letter_spacing


def draw_vertical_gradient(
    img: Image.Image,
    box: tuple[int, int, int, int],
    top_rgb: tuple[int, int, int],
    bot_rgb: tuple[int, int, int],
) -> None:
    """Fill `box = (x0, y0, x1, y1)` with a smooth vertical RGB gradient."""
    x0, y0, x1, y1 = box
    h = max(1, y1 - y0)
    draw = ImageDraw.Draw(img)
    for dy in range(h):
        t = dy / max(1, h - 1)
        r = int(round(top_rgb[0] * (1.0 - t) + bot_rgb[0] * t))
        g = int(round(top_rgb[1] * (1.0 - t) + bot_rgb[1] * t))
        b = int(round(top_rgb[2] * (1.0 - t) + bot_rgb[2] * t))
        draw.line([(x0, y0 + dy), (x1, y0 + dy)], fill=(r, g, b, 255))


def draw_horizontal_gradient(
    img: Image.Image,
    box: tuple[int, int, int, int],
    left_rgb: tuple[int, int, int],
    right_rgb: tuple[int, int, int],
) -> None:
    """Fill `box = (x0, y0, x1, y1)` with a smooth horizontal RGB gradient."""
    x0, y0, x1, y1 = box
    w = max(1, x1 - x0)
    draw = ImageDraw.Draw(img)
    for dx in range(w):
        t = dx / max(1, w - 1)
        r = int(round(left_rgb[0] * (1.0 - t) + right_rgb[0] * t))
        g = int(round(left_rgb[1] * (1.0 - t) + right_rgb[1] * t))
        b = int(round(left_rgb[2] * (1.0 - t) + right_rgb[2] * t))
        draw.line([(x0 + dx, y0), (x0 + dx, y1)], fill=(r, g, b, 255))


def draw_nutrition_facts(
    draw: ImageDraw.ImageDraw,
    x0: int,
    y0: int,
    w: int,
    h: int,
    serving: str,
    calories: str,
    rows: Sequence[tuple[str, str]],
    bg: tuple[int, int, int, int] = (252, 252, 250, 255),
    fg: tuple[int, int, int, int] = (18, 22, 28, 255),
) -> None:
    """Render a crisp authentic US FDA Nutrition Facts panel inside `(x0, y0, x0+w, y0+h)`."""
    x1, y1 = x0 + w, y0 + h
    draw.rectangle([x0, y0, x1, y1], fill=bg, outline=fg, width=3)
    pad = max(6, w // 22)
    inner_w = max(40, w - 2 * pad)
    y = y0 + pad
    # Auto-fit "Nutrition Facts" strictly inside inner_w
    title_sz = max(13, int(w * 0.125))
    while title_sz > 11 and draw.textlength("Nutrition Facts", font=font("helv_bold", title_sz)) > inner_w:
        title_sz -= 1
    draw.text((x0 + pad, y), "Nutrition Facts", font=font("helv_bold", title_sz), fill=fg)
    y += int(title_sz * 1.15)
    draw.line([(x0 + pad, y), (x1 - pad, y)], fill=fg, width=2)
    y += 4
    sub_sz = max(9, int(w * 0.064))
    serv_txt = f"Serving size {serving}"
    while sub_sz > 8 and draw.textlength(serv_txt, font=font("helv_reg", sub_sz)) > inner_w:
        sub_sz -= 1
    draw.text((x0 + pad, y), serv_txt, font=font("helv_reg", sub_sz), fill=fg)
    y += int(sub_sz * 1.28)
    bar_h = max(5, min(9, h // 36))
    draw.rectangle([x0 + pad, y, x1 - pad, y + bar_h], fill=fg)
    y += bar_h + 3
    cal_sz = max(13, min(int(w * 0.118), int(h * 0.095)))
    draw.text((x0 + pad, y), "Calories", font=font("helv_bold", cal_sz), fill=fg)
    draw.text((x1 - pad, y - 1), calories, font=font("helv_bold", cal_sz + 2), fill=fg, anchor="ra")
    y += int((cal_sz + 2) * 1.16)
    thin_bar = max(3, bar_h // 2)
    draw.rectangle([x0 + pad, y, x1 - pad, y + thin_bar], fill=fg)
    y += thin_bar + 3
    dv_sz = max(8, sub_sz - 1)
    draw.text((x1 - pad, y), "% Daily Value*", font=font("helv_bold", dv_sz), fill=fg, anchor="ra")
    y += int(dv_sz * 1.25)

    footer_h = 16 if (y1 - y) > 70 else 0
    avail_h = max(16, (y1 - pad - footer_h) - y)
    n_rows = max(1, len(rows))
    step = avail_h / n_rows
    row_sz = max(8, min(int(w * 0.068), int(step * 0.72)))
    for i, (label, pct) in enumerate(rows):
        ry = int(round(y + i * step))
        if ry + row_sz > y1 - pad - footer_h:
            break
        draw.line([(x0 + pad, ry - 1), (x1 - pad, ry - 1)], fill=fg, width=1)
        draw.text((x0 + pad, ry + 1), label, font=font("helv_med", row_sz), fill=fg)
        if pct:
            draw.text((x1 - pad, ry + 1), pct, font=font("helv_bold", row_sz), fill=fg, anchor="ra")
    if footer_h:
        fy = y1 - pad - footer_h + 2
        draw.line([(x0 + pad, fy), (x1 - pad, fy)], fill=fg, width=2)
        foot_txt = "*% Daily Values on 2,000 cal diet."
        foot_sz = max(7, int(w * 0.048))
        while foot_sz > 7 and draw.textlength(foot_txt, font=font("helv_reg", foot_sz)) > inner_w:
            foot_sz -= 1
        draw.text((x0 + pad, fy + 3), foot_txt, font=font("helv_reg", foot_sz), fill=fg)


def draw_barcode(
    draw: ImageDraw.ImageDraw,
    x0: int,
    y0: int,
    w: int,
    h: int,
    code: str = "0 74218 00512 4",
    bg: tuple[int, int, int, int] = (255, 255, 255, 255),
    fg: tuple[int, int, int, int] = (15, 18, 22, 255),
) -> None:
    """Draw a sharp realistic UPC-A barcode with guard bars and readable digits."""
    draw.rectangle([x0, y0, x0 + w, y0 + h], fill=bg)
    seed = int(hashlib.sha256(code.encode("utf-8")).hexdigest()[:8], 16)
    rng = random.Random(seed)
    pad_x = max(6, w // 12)
    pad_top = max(5, h // 12)
    txt_h = max(13, int(h * 0.22))
    bx0, bx1 = x0 + pad_x, x0 + w - pad_x
    by0, by1 = y0 + pad_top, y0 + h - txt_h - 3
    guard_y1 = by1 + max(3, txt_h // 5)
    # 67 narrow module slots for visual crispness at 512px
    modules = 67
    span = max(1, bx1 - bx0)
    mod_w = span / modules
    pattern = [1, 0, 1]  # left guard
    for i in range(28):
        pattern.append(1 if rng.random() < 0.52 else 0)
    pattern.extend([0, 1, 0, 1, 0])  # center guard
    for i in range(28):
        pattern.append(1 if rng.random() < 0.52 else 0)
    pattern.extend([1, 0, 1])  # right guard
    for i, bit in enumerate(pattern[:modules]):
        if bit:
            px0 = int(round(bx0 + i * mod_w))
            px1 = max(px0 + 1, int(round(bx0 + (i + 0.92) * mod_w)))
            is_guard = i < 3 or (31 <= i <= 35) or i >= modules - 3
            draw.rectangle([px0, by0, px1, guard_y1 if is_guard else by1], fill=fg)
    f_sz = max(9, int(txt_h * 0.80))
    while f_sz > 8 and draw.textlength(code, font=font("helv_med", f_sz)) > (w - 8):
        f_sz -= 1
    draw.text(((x0 + x0 + w) * 0.5, y0 + h - 3), code, font=font("helv_med", f_sz), fill=fg, anchor="mb")


def draw_recycle_badge(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    r: float,
    fg: tuple[int, int, int, int],
    code_num: str = "1",
    subtitle: str = "PET",
) -> None:
    """Draw a clean chasing-arrows recycling triangle badge."""
    pts = []
    for k in range(3):
        ang = -math.pi * 0.5 + k * (2.0 * math.pi / 3.0)
        pts.append((cx + r * math.cos(ang), cy + r * math.sin(ang)))
    for k in range(3):
        p0 = pts[k]
        p1 = pts[(k + 1) % 3]
        mx0 = p0[0] * 0.85 + p1[0] * 0.15
        my0 = p0[1] * 0.85 + p1[1] * 0.15
        mx1 = p0[0] * 0.15 + p1[0] * 0.85
        my1 = p0[1] * 0.15 + p1[1] * 0.85
        draw.line([(mx0, my0), (mx1, my1)], fill=fg, width=max(2, int(r * 0.16)))
    draw.text((cx, cy + r * 0.06), code_num, font=font("helv_bold", max(10, int(r * 0.78))), fill=fg, anchor="mm")
    if subtitle:
        draw.text((cx, cy + r * 1.18), subtitle, font=font("helv_bold", max(9, int(r * 0.48))), fill=fg, anchor="mt")


def add_paper_grain(
    height_img: Image.Image,
    ao_img: Image.Image,
    rough_img: Image.Image,
    box: tuple[int, int, int, int],
    seed: int = 42,
    amp_height: float = 10.0,
    amp_rough: float = 12.0,
) -> None:
    """Stamp subtle organic uncoated paper fiber texture into height/AO/roughness maps."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    rng = random.Random(seed)
    # Build coarse grain at 1/2 resolution and bilinear upsample for crisp natural fiber feel
    gw, gh = max(4, w // 2), max(4, h // 2)
    buf = bytes(int(max(0, min(255, 128 + (rng.random() - 0.5) * 2.0 * amp_height * 2.2))) for _ in range(gw * gh))
    noise = Image.frombytes("L", (gw, gh), buf).resize((w, h), Image.Resampling.BILINEAR)
    # Horizontal subtle laid-paper fiber streaks
    streaks = Image.new("L", (w, h), 128)
    sd = ImageDraw.Draw(streaks)
    for sy in range(0, h, 3):
        v = int(128 + (rng.random() - 0.5) * amp_height * 1.4)
        sd.line([(0, sy), (w, sy)], fill=v, width=1)
    combined = ImageChops.blend(noise, streaks, 0.35)
    # Blend into height
    cur_h = height_img.crop(box)
    # Center around 128 -> additive offset
    out_h = ImageChops.add(cur_h, combined, scale=1, offset=-128)
    height_img.paste(out_h, box)
    # Subtle roughness micro-variation
    cur_r = rough_img.crop(box)
    r_mod = combined.point(lambda p: max(0, min(255, int(128 + (p - 128) * (amp_rough / max(1.0, amp_height))))))
    out_r = ImageChops.add(cur_r, r_mod, scale=1, offset=-128)
    rough_img.paste(out_r, box)
    # Subtle AO crevice darkening
    cur_a = ao_img.crop(box)
    a_mod = combined.point(lambda p: max(220, min(255, int(248 + (p - 128) * 0.25))))
    ao_img.paste(ImageChops.multiply(cur_a, a_mod), box)


def add_condensation_droplets(
    height_img: Image.Image,
    rough_img: Image.Image,
    ao_img: Image.Image,
    box: tuple[int, int, int, int],
    count: int = 160,
    seed: int = 101,
    min_r: float = 2.0,
    max_r: float = 9.0,
    droplet_height: int = 95,
    droplet_rough: int = 10,
    chill_haze_rough: int | None = None,
    aspect_x: float = 1.0,
) -> None:
    """Stamp chilled condensation water droplets (domed normal bumps + glossy low-roughness beads)."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    rng = random.Random(seed)
    h_layer = Image.new("L", (w, h), 0)
    hd = ImageDraw.Draw(h_layer)
    r_mask = Image.new("L", (w, h), 0)
    rd = ImageDraw.Draw(r_mask)
    ao_layer = Image.new("L", (w, h), 255)
    ad = ImageDraw.Draw(ao_layer)

    # Optional subtle chilled micro-mist patches in roughness
    if chill_haze_rough is not None:
        mist = Image.new("L", (w, h), 0)
        md = ImageDraw.Draw(mist)
        for _ in range(max(12, count // 6)):
            mx = rng.uniform(0, w)
            my = rng.uniform(0, h)
            mr = rng.uniform(w * 0.06, w * 0.16)
            md.ellipse([mx - mr, my - mr, mx + mr, my + mr], fill=rng.randint(55, 115))
        mist = mist.filter(ImageFilter.GaussianBlur(radius=14))
        base_r = rough_img.crop(box)
        haze_img = Image.new("L", (w, h), chill_haze_rough)
        blended_r = Image.composite(haze_img, base_r, mist)
        rough_img.paste(blended_r, box)

    for _ in range(count):
        # Skew size distribution toward many tiny beads + occasional elongated gravity drops
        u = rng.random()
        rad = min_r + (max_r - min_r) * (u * u * u)
        elong = rng.uniform(1.0, 1.45) if rad > (min_r + max_r) * 0.45 else rng.uniform(0.95, 1.15)
        rx = rad * aspect_x
        ry = rad * elong
        cx = rng.uniform(rx + 2, max(rx + 3, w - rx - 2))
        cy = rng.uniform(ry + 2, max(ry + 3, h - ry - 2))
        # Layered concentric dome for smooth convex lens normal
        steps = 4
        for s in range(steps):
            frac = 1.0 - s / steps
            val = int(droplet_height * math.sqrt(max(0.0, 1.0 - (1.0 - frac) ** 2)))
            rrx, rry = rx * frac, ry * frac
            # Slightly bottom-heavy gravity shift on larger drops
            dy = (1.0 - frac) * ry * 0.14
            hd.ellipse([cx - rrx, cy - rry + dy, cx + rrx, cy + rry + dy], fill=val)
        rd.ellipse([cx - rx * 1.05, cy - ry * 1.05, cx + rx * 1.05, cy + ry * 1.05], fill=255)
        # Tiny contact shadow ring just below each bead
        ad.ellipse([cx - rx, cy - ry + 1.5, cx + rx, cy + ry + 2.0], outline=236, width=1)

    h_layer = h_layer.filter(ImageFilter.GaussianBlur(radius=1.1))
    cur_h = height_img.crop(box)
    height_img.paste(ImageChops.add(cur_h, h_layer), box)

    r_mask = r_mask.filter(ImageFilter.GaussianBlur(radius=0.8))
    cur_r = rough_img.crop(box)
    drop_r = Image.new("L", (w, h), droplet_rough)
    rough_img.paste(Image.composite(drop_r, cur_r, r_mask), box)

    cur_a = ao_img.crop(box)
    ao_img.paste(ImageChops.multiply(cur_a, ao_layer), box)


def add_vertical_flutes(
    height_img: Image.Image,
    ao_img: Image.Image,
    box: tuple[int, int, int, int],
    flute_count: int = 56,
    amp_height: float = 70.0,
    ao_valley: int = 185,
) -> None:
    """Stamp periodic vertical knurled cap grip ribs into height & AO maps."""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    h_strip = Image.new("L", (w, 1), 128)
    a_strip = Image.new("L", (w, 1), 255)
    hp = h_strip.load()
    ap = a_strip.load()
    for x in range(w):
        phase = 2.0 * math.pi * flute_count * (x / max(1, w))
        s = 0.5 + 0.5 * math.cos(phase)
        # Rounded square-ish ridge profile
        ridge = math.pow(s, 0.72)
        hp[x, 0] = int(max(0, min(255, 128 + (ridge - 0.5) * 2.0 * amp_height)))
        ap[x, 0] = int(ao_valley + (255 - ao_valley) * ridge)
    h_tile = h_strip.resize((w, h), Image.Resampling.NEAREST)
    a_tile = a_strip.resize((w, h), Image.Resampling.NEAREST)
    cur_h = height_img.crop(box)
    height_img.paste(ImageChops.add(cur_h, h_tile, scale=1, offset=-128), box)
    cur_a = ao_img.crop(box)
    ao_img.paste(ImageChops.multiply(cur_a, a_tile), box)


def add_radial_crimp(
    height_img: Image.Image,
    ao_img: Image.Image,
    cx: float,
    cy: float,
    r_inner: float,
    r_outer: float,
    crimp_count: int = 48,
    amp_height: float = 55.0,
    ao_valley: int = 195,
) -> None:
    """Stamp radial crimped foil / crown-cap pleats around an annulus."""
    w, h = height_img.size
    x0 = max(0, int(cx - r_outer - 2))
    y0 = max(0, int(cy - r_outer - 2))
    x1 = min(w, int(cx + r_outer + 3))
    y1 = min(h, int(cy + r_outer + 3))
    hp = height_img.load()
    ap = ao_img.load()
    span = max(1.0, r_outer - r_inner)
    for y in range(y0, y1):
        dy = y - cy
        for x in range(x0, x1):
            dx = x - cx
            dist = math.hypot(dx, dy)
            if r_inner <= dist <= r_outer:
                ang = math.atan2(dy, dx)
                env = math.sin(math.pi * (dist - r_inner) / span)
                wave = math.cos(ang * crimp_count)
                dh = int(wave * env * amp_height)
                hp[x, y] = max(0, min(255, hp[x, y] + dh))
                ao_fac = (ao_valley + (255 - ao_valley) * (0.5 + 0.5 * wave)) / 255.0
                ao_mix = 1.0 - env * (1.0 - ao_fac)
                ap[x, y] = max(0, min(255, int(ap[x, y] * ao_mix)))


def add_radial_brush_metal(
    albedo: Image.Image,
    height_img: Image.Image,
    rough_img: Image.Image,
    cx: float,
    cy: float,
    r_max: float,
    base_rgb: tuple[int, int, int] = (214, 218, 224),
    base_rough: int = 48,
    seed: int = 7,
) -> None:
    """Paint spun concentric brushed aluminum (ideal for beverage can lids)."""
    rng = random.Random(seed)
    ad = ImageDraw.Draw(albedo)
    hd = ImageDraw.Draw(height_img)
    rd = ImageDraw.Draw(rough_img)
    # Fill disk
    ad.ellipse([cx - r_max, cy - r_max, cx + r_max, cy + r_max], fill=(*base_rgb, 255))
    rd.ellipse([cx - r_max, cy - r_max, cx + r_max, cy + r_max], fill=base_rough)
    # Concentric spun micro-grooves
    steps = int(r_max * 0.9)
    for i in range(steps, 1, -1):
        r = i * (r_max / max(1, steps))
        delta = rng.randint(-10, 10)
        c = tuple(max(0, min(255, ch + delta)) for ch in base_rgb)
        ad.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(*c, 255), width=1)
        hv = max(0, min(255, 128 + rng.randint(-12, 12)))
        hd.ellipse([cx - r, cy - r, cx + r, cy + r], outline=hv, width=1)
        rv = max(20, min(110, base_rough + rng.randint(-8, 12)))
        rd.ellipse([cx - r, cy - r, cx + r, cy + r], outline=rv, width=1)


def add_crinkled_foil(
    albedo: Image.Image,
    height_img: Image.Image,
    ao_img: Image.Image,
    rough_img: Image.Image,
    box: tuple[int, int, int, int],
    seed: int = 203,
    base_rough: int = 36,
    crinkle_amp: float = 52.0,
) -> None:
    """Author tactile subtly-crinkled metallic champagne-gold neck foil capsule normals,
    faceted micro-creases, gentle AO valleys, and glistening rough variation (matching target-03).
    """
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    rng = random.Random(seed)

    # 1. Multi-scale faceted crinkle height field (periodic horizontally for seamless wrap!)
    f_h = Image.new("L", (w, h), 128)
    fd = ImageDraw.Draw(f_h)
    # Soft vertical & diagonal foil wrap pleats (strongest near neck crimp top y=0..0.45*h)
    for k in range(38):
        px = rng.uniform(0, w)
        tilt = rng.uniform(-24.0, 24.0)
        y_start = rng.uniform(0, h * 0.25)
        y_end = rng.uniform(h * 0.55, h)
        # Alternate raised crease ridges and pressed valleys
        val = int(128 + rng.choice([-1, 1]) * rng.uniform(0.45, 1.0) * crinkle_amp)
        lw = rng.randint(3, 9)
        for shift in (-w, 0, w):
            fd.line([(px + shift, y_start), (px + shift + tilt, y_end)], fill=val, width=lw)
    # Fine diamond foil crinkle facets across upper neck crimp zone
    for k in range(110):
        cx = rng.uniform(0, w)
        cy = rng.uniform(4, h * 0.72)
        rx = rng.uniform(8, 28)
        ry = rng.uniform(6, 18)
        ang = rng.uniform(-0.7, 0.7)
        ca, sa = math.cos(ang), math.sin(ang)
        pts = [
            (cx - rx * ca, cy - rx * sa),
            (cx - ry * sa, cy + ry * ca),
            (cx + rx * ca, cy + rx * sa),
            (cx + ry * sa, cy - ry * ca),
        ]
        val = int(128 + rng.uniform(-0.85, 0.85) * crinkle_amp)
        for shift in (-w, 0, w):
            fd.polygon([(p[0] + shift, p[1]) for p in pts], fill=val)
    # Smooth slightly into realistic metallic foil facets (sharp enough to catch sparkling highlights!)
    f_h = f_h.filter(ImageFilter.GaussianBlur(radius=2.2))

    # Crisp horizontal embossed foil collar crease lines near top lip & bottom skirt hem
    fd2 = ImageDraw.Draw(f_h)
    for ry, val, lw in [(int(h * 0.14), 178, 4), (int(h * 0.19), 84, 3), (int(h * 0.93), 166, 4)]:
        fd2.line([(0, ry), (w, ry)], fill=val, width=lw)
    f_h = f_h.filter(ImageFilter.GaussianBlur(radius=0.8))

    cur_h = height_img.crop(box)
    height_img.paste(ImageChops.add(cur_h, f_h, scale=1, offset=-128), box)

    # Subtle AO darkening in pressed foil creases
    ao_mod = f_h.point(lambda p: max(206, min(255, int(236 + (p - 128) * 0.35))))
    cur_a = ao_img.crop(box)
    ao_img.paste(ImageChops.multiply(cur_a, ao_mod), box)

    # Subtle glistening metallic roughness variation (rough 0.11..0.19 -> 28..48)
    r_mod = f_h.point(lambda p: max(24, min(58, int(base_rough - (p - 128) * 0.22))))
    rough_img.paste(r_mod, box)

    # Subtle warm-champagne tonal shimmer following foil creases
    cur_alb = albedo.crop(box).convert("RGBA")
    r_ch, g_ch, b_ch, a_ch = cur_alb.split()
    tint_hi = f_h.point(lambda p: max(218, min(255, int(244 + (p - 128) * 0.24))))
    r_ch = ImageChops.multiply(r_ch, tint_hi)
    g_ch = ImageChops.multiply(g_ch, tint_hi)
    b_ch = ImageChops.multiply(b_ch, tint_hi)
    albedo.paste(Image.merge("RGBA", (r_ch, g_ch, b_ch, a_ch)), box)


def add_pet_rib_normals(
    height_img: Image.Image,
    rough_img: Image.Image,
    ao_img: Image.Image,
    box: tuple[int, int, int, int],
    rib_v_fracs: Sequence[float],
    band_half_px: float = 5.5,
    amp_height: float = 64.0,
) -> None:
    """Stamp crisp molded horizontal PET strength-rib bevel ridges & micro-valleys into
    the clear PET normal/roughness/AO patch so cooler LEDs paint bright horizontal white
    specular lines across every bottle rib (matching target-03-cooler-water.jpg).
    """
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    strip_h = Image.new("L", (1, h), 128)
    strip_a = Image.new("L", (1, h), 255)
    hp = strip_h.load()
    ap = strip_a.load()
    for y in range(h):
        vf = y / max(1, h - 1)
        dh = 0.0
        ao_v = 255.0
        for rvf in rib_v_fracs:
            dist_px = (vf - rvf) * h
            if abs(dist_px) <= band_half_px * 1.6:
                # Sharp indented groove bordered by crisp raised shoulder crests
                u = dist_px / band_half_px
                groove = -math.exp(-u * u * 2.2) + 0.42 * math.exp(-((abs(u) - 1.05) ** 2) * 3.8)
                dh += groove * amp_height
                ao_v = min(ao_v, 255.0 - 28.0 * math.exp(-u * u * 2.6))
        hp[0, y] = max(0, min(255, int(round(128.0 + dh))))
        ap[0, y] = max(210, min(255, int(round(ao_v))))

    h_tile = strip_h.resize((w, h), Image.Resampling.NEAREST)
    a_tile = strip_a.resize((w, h), Image.Resampling.NEAREST)
    cur_h = height_img.crop(box)
    height_img.paste(ImageChops.add(cur_h, h_tile, scale=1, offset=-128), box)
    cur_a = ao_img.crop(box)
    ao_img.paste(ImageChops.multiply(cur_a, a_tile), box)


def height_to_normal_opengl(height_img: Image.Image, strength: float = 2.4) -> Image.Image:
    """Convert a grayscale heightmap (`L` mode, 0..255) into a tangent-space
    OpenGL (+Y up, neutral (128, 128, 255, 255)) RGBA8 normal map at OUT_RES.

    Conventions verified against `native/eo-render/src/draw.wgsl:2410-2416`:
      - Image +X = increasing U (`+along`). Raised bump's right slope has dh/dx < 0 -> nx = -dh/dx > 0.
      - Image +Y (downward) = increasing V (`+across`). OpenGL +Y points UP (`-across`).
        Raised bump's top slope has dh/dy_img > 0 -> ny = +dh/dy_img > 0 -> `-across * ny` tilts normal UP!
    """
    h_small = height_img.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS)
    w, h = h_small.size
    src = h_small.tobytes()
    out = bytearray(w * h * 4)
    scale = float(strength) / 255.0

    for y in range(h):
        ym = max(0, y - 1) * w
        yc = y * w
        yp = min(h - 1, y + 1) * w
        row_out = y * w * 4
        for x in range(w):
            xm = x - 1 if x > 0 else 0
            xp = x + 1 if x < w - 1 else w - 1
            # 3x3 Sobel gradients
            tl = src[ym + xm]
            tc = src[ym + x]
            tr = src[ym + xp]
            ml = src[yc + xm]
            mr = src[yc + xp]
            bl = src[yp + xm]
            bc = src[yp + x]
            br = src[yp + xp]

            dh_dx = ((tr + 2 * mr + br) - (tl + 2 * ml + bl)) * 0.25 * scale
            dh_dy = ((bl + 2 * bc + br) - (tl + 2 * tc + tr)) * 0.25 * scale

            nx = -dh_dx
            ny = dh_dy  # OpenGL +Y up
            nz = 1.0
            inv_len = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
            nx *= inv_len
            ny *= inv_len
            nz *= inv_len

            idx = row_out + x * 4
            out[idx] = max(0, min(255, int(round((nx * 0.5 + 0.5) * 255.0))))
            out[idx + 1] = max(0, min(255, int(round((ny * 0.5 + 0.5) * 255.0))))
            out[idx + 2] = max(128, min(255, int(round((nz * 0.5 + 0.5) * 255.0))))
            out[idx + 3] = 255

    return Image.frombytes("RGBA", (w, h), bytes(out))


class PBRCanvas:
    """High-DPI 1024x1024 PBR texture authoring canvas exporting 512x512 RGBA8 maps."""

    def __init__(
        self,
        base_albedo: tuple[int, int, int, int] = (245, 245, 245, 255),
        base_ao: int = 255,
        base_rough: int = 128,
        base_metal: int = 0,
        base_height: int = 128,
    ) -> None:
        self.albedo = Image.new("RGBA", (WORK_RES, WORK_RES), base_albedo)
        self.ao = Image.new("L", (WORK_RES, WORK_RES), base_ao)
        self.rough = Image.new("L", (WORK_RES, WORK_RES), base_rough)
        self.metal = Image.new("L", (WORK_RES, WORK_RES), base_metal)
        self.height = Image.new("L", (WORK_RES, WORK_RES), base_height)

        self.da = ImageDraw.Draw(self.albedo)
        self.dao = ImageDraw.Draw(self.ao)
        self.dr = ImageDraw.Draw(self.rough)
        self.dm = ImageDraw.Draw(self.metal)
        self.dh = ImageDraw.Draw(self.height)

    def fill_pbr(
        self,
        box: tuple[int, int, int, int],
        albedo: tuple[int, int, int, int] | None = None,
        ao: int | None = None,
        rough: int | None = None,
        metal: int | None = None,
        height: int | None = None,
    ) -> None:
        if albedo is not None:
            self.da.rectangle(box, fill=albedo)
        if ao is not None:
            self.dao.rectangle(box, fill=ao)
        if rough is not None:
            self.dr.rectangle(box, fill=rough)
        if metal is not None:
            self.dm.rectangle(box, fill=metal)
        if height is not None:
            self.dh.rectangle(box, fill=height)

    def save_set(self, out_dir: Path, stem: str, normal_strength: float = 2.4) -> dict[str, Path]:
        """Downsample via LANCZOS to 512x512 RGBA8 and save albedo, normal, and ORM PNGs."""
        out_dir.mkdir(parents=True, exist_ok=True)
        albedo_512 = self.albedo.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS).convert("RGBA")
        ao_512 = self.ao.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS)
        rough_512 = self.rough.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS)
        metal_512 = self.metal.resize((OUT_RES, OUT_RES), Image.Resampling.LANCZOS)
        alpha_full = Image.new("L", (OUT_RES, OUT_RES), 255)
        orm_512 = Image.merge("RGBA", (ao_512, rough_512, metal_512, alpha_full))
        normal_512 = height_to_normal_opengl(self.height, strength=normal_strength)

        paths = {
            "albedo": out_dir / f"{stem}_albedo.png",
            "normal": out_dir / f"{stem}_normal.png",
            "orm": out_dir / f"{stem}_orm.png",
        }
        albedo_512.save(paths["albedo"], format="PNG", optimize=True)
        normal_512.save(paths["normal"], format="PNG", optimize=True)
        orm_512.save(paths["orm"], format="PNG", optimize=True)

        # Strict verification: 512x512 RGBA8
        for role, p in paths.items():
            with Image.open(p) as check:
                if check.size != (OUT_RES, OUT_RES) or check.mode != "RGBA":
                    raise RuntimeError(f"{p.name}: expected 512x512 RGBA, got {check.size} {check.mode}")
        return paths
