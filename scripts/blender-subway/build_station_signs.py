#!/usr/bin/env python3
"""Deterministic generator for 1:1 San Francisco Embarcadero Station signs, LED arrival
displays, and photorealistic backlit transit ad / civic poster lightboxes.

Writes all 15 hash-verified RGBA8 sRGB PNGs plus `signs.provenance.json` into:
  public/assets/stations/embarcadero/signs/

Format contract (station-signs-v1):
  - 2:3 portrait (1024x1536): poster0..poster7 (kind="poster"), sign_emergency (kind="plaque")
  - 4:1 landscape (2048x512): sign_embarcadero_bart, sign_embarcadero_muni, sign_dir_ew,
                              sign_exit_market (kind="wayfinding"),
                              sign_led_bart, sign_led_muni (kind="led")

All artwork is original (Apache-2.0); zero third-party copyrighted logos, brands, or imagery.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import random
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps

REPO_ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = REPO_ROOT / "public" / "assets" / "stations" / "embarcadero" / "signs"
PLATES_DIR = OUT_DIR / "plates"

PORTRAIT_SIZE = (1024, 1536)
LANDSCAPE_SIZE = (2048, 512)

# --------------------------------------------------------------------------- fonts

_FONT_CACHE: Dict[Tuple[str, int], ImageFont.FreeTypeFont] = {}

FONT_CANDIDATES: Dict[str, List[Tuple[str, int]]] = {
    "sans_reg": [
        ("/System/Library/Fonts/HelveticaNeue.ttc", 0),
        (str(REPO_ROOT / "external/sign-art/overpass/x/Overpass-3.0.5/webfonts/overpass-webfont/overpass-regular.ttf"), 0),
        ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 0),
    ],
    "sans_med": [
        ("/System/Library/Fonts/HelveticaNeue.ttc", 10),
        (str(REPO_ROOT / "external/sign-art/overpass/x/Overpass-3.0.5/webfonts/overpass-webfont/overpass-semibold.ttf"), 0),
        ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 0),
    ],
    "sans_bold": [
        ("/System/Library/Fonts/HelveticaNeue.ttc", 1),
        (str(REPO_ROOT / "external/sign-art/overpass/x/Overpass-3.0.5/webfonts/overpass-webfont/overpass-bold.ttf"), 0),
        ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 0),
    ],
    "sans_light": [
        ("/System/Library/Fonts/HelveticaNeue.ttc", 7),
        ("/System/Library/Fonts/HelveticaNeue.ttc", 0),
        ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 0),
    ],
    "sans_cond": [
        ("/System/Library/Fonts/HelveticaNeue.ttc", 4),
        ("/System/Library/Fonts/Supplemental/DIN Condensed Bold.ttf", 0),
        ("/System/Library/Fonts/HelveticaNeue.ttc", 1),
    ],
    "editorial_heavy": [
        ("/System/Library/Fonts/Avenir Next.ttc", 8),
        ("/System/Library/Fonts/Avenir Next.ttc", 0),
        ("/System/Library/Fonts/HelveticaNeue.ttc", 1),
    ],
    "editorial_bold": [
        ("/System/Library/Fonts/Avenir Next.ttc", 0),
        ("/System/Library/Fonts/HelveticaNeue.ttc", 1),
    ],
    "editorial_demi": [
        ("/System/Library/Fonts/Avenir Next.ttc", 2),
        ("/System/Library/Fonts/HelveticaNeue.ttc", 10),
    ],
    "editorial_med": [
        ("/System/Library/Fonts/Avenir Next.ttc", 5),
        ("/System/Library/Fonts/HelveticaNeue.ttc", 0),
    ],
    "editorial_reg": [
        ("/System/Library/Fonts/Avenir Next.ttc", 7),
        ("/System/Library/Fonts/HelveticaNeue.ttc", 0),
    ],
    "serif_bold": [
        ("/System/Library/Fonts/Supplemental/Baskerville.ttc", 1),
        ("/System/Library/Fonts/Optima.ttc", 1),
        ("/System/Library/Fonts/HelveticaNeue.ttc", 1),
    ],
    "serif_semi": [
        ("/System/Library/Fonts/Supplemental/Baskerville.ttc", 4),
        ("/System/Library/Fonts/Optima.ttc", 1),
        ("/System/Library/Fonts/HelveticaNeue.ttc", 10),
    ],
    "serif_reg": [
        ("/System/Library/Fonts/Supplemental/Baskerville.ttc", 0),
        ("/System/Library/Fonts/Optima.ttc", 0),
        ("/System/Library/Fonts/HelveticaNeue.ttc", 0),
    ],
    "serif_italic": [
        ("/System/Library/Fonts/Supplemental/Baskerville.ttc", 2),
        ("/System/Library/Fonts/HelveticaNeue.ttc", 2),
    ],
    "humanist_bold": [
        ("/System/Library/Fonts/Optima.ttc", 1),
        ("/System/Library/Fonts/Avenir Next.ttc", 2),
    ],
    "humanist_reg": [
        ("/System/Library/Fonts/Optima.ttc", 0),
        ("/System/Library/Fonts/Avenir Next.ttc", 5),
    ],
    "din_bold": [
        ("/System/Library/Fonts/Supplemental/DIN Alternate Bold.ttf", 0),
        ("/System/Library/Fonts/HelveticaNeue.ttc", 1),
    ],
    "din_cond": [
        ("/System/Library/Fonts/Supplemental/DIN Condensed Bold.ttf", 0),
        ("/System/Library/Fonts/HelveticaNeue.ttc", 4),
    ],
    "futura_bold": [
        ("/System/Library/Fonts/Supplemental/Futura.ttc", 2),
        ("/System/Library/Fonts/Avenir Next.ttc", 0),
    ],
}


def get_font(style: str, size: int) -> ImageFont.FreeTypeFont:
    key = (style, size)
    if key in _FONT_CACHE:
        return _FONT_CACHE[key]
    for path, idx in FONT_CANDIDATES.get(style, FONT_CANDIDATES["sans_bold"]):
        if os.path.exists(path):
            try:
                f = ImageFont.truetype(path, size, index=idx)
                _FONT_CACHE[key] = f
                return f
            except Exception:
                continue
    f = ImageFont.load_default()
    _FONT_CACHE[key] = f
    return f


# --------------------------------------------------------------------------- typography helpers

def measure_tracked(font: ImageFont.FreeTypeFont, text: str, tracking: float = 0.0) -> Tuple[float, float, float, float]:
    """Return (width, height, top_offset, bottom_offset) for tracked single-line text."""
    if not text:
        return (0.0, 0.0, 0.0, 0.0)
    total_w = 0.0
    min_top = 1e9
    max_bot = -1e9
    for i, ch in enumerate(text):
        adv = font.getlength(ch)
        bb = font.getbbox(ch)
        if bb:
            min_top = min(min_top, bb[1])
            max_bot = max(max_bot, bb[3])
        total_w += adv
        if i + 1 < len(text):
            total_w += tracking
    if min_top > max_bot:
        min_top, max_bot = 0.0, float(font.size)
    return (total_w, max_bot - min_top, min_top, max_bot)


def draw_tracked_text(
    draw: ImageDraw.ImageDraw,
    xy: Tuple[float, float],
    text: str,
    font: ImageFont.FreeTypeFont,
    fill: Tuple[int, ...],
    tracking: float = 0.0,
    align: str = "left",  # left | center | right
    valign: str = "top",  # top | middle | bottom | baseline
) -> Tuple[float, float, float, float]:
    """Render single-line text with precise letter tracking and optical alignment."""
    w, h, top_off, bot_off = measure_tracked(font, text, tracking)
    x, y = xy
    if align == "center":
        x -= w * 0.5
    elif align == "right":
        x -= w
    if valign == "top":
        y_draw = y - top_off
    elif valign == "middle":
        y_draw = y - (top_off + bot_off) * 0.5
    elif valign == "bottom":
        y_draw = y - bot_off
    else:
        y_draw = y
    cur_x = x
    for i, ch in enumerate(text):
        draw.text((cur_x, y_draw), ch, font=font, fill=fill)
        cur_x += font.getlength(ch) + (tracking if i + 1 < len(text) else 0.0)
    return (x, y_draw + top_off, x + w, y_draw + bot_off)


def draw_text_with_soft_shadow(
    base: Image.Image,
    xy: Tuple[float, float],
    text: str,
    font: ImageFont.FreeTypeFont,
    fill: Tuple[int, int, int, int],
    tracking: float = 0.0,
    align: str = "left",
    valign: str = "top",
    shadow_color: Tuple[int, int, int, int] = (0, 0, 0, 120),
    shadow_offset: Tuple[float, float] = (0.0, 4.0),
    shadow_blur: float = 10.0,
) -> Tuple[float, float, float, float]:
    """Composite crisp tracked text with a gentle realistic optical drop shadow."""
    sh = Image.new("RGBA", base.size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    draw_tracked_text(
        sd,
        (xy[0] + shadow_offset[0], xy[1] + shadow_offset[1]),
        text,
        font,
        shadow_color,
        tracking=tracking,
        align=align,
        valign=valign,
    )
    if shadow_blur > 0.0:
        sh = sh.filter(ImageFilter.GaussianBlur(radius=shadow_blur))
    base.alpha_composite(sh)
    td = ImageDraw.Draw(base)
    return draw_tracked_text(td, xy, text, font, fill, tracking=tracking, align=align, valign=valign)


# --------------------------------------------------------------------------- lighting, grain & scrims

def deterministic_grain(size: Tuple[int, int], seed: int, amplitude: int = 3) -> Image.Image:
    """Create a deterministic fine monochrome photographic / acrylic micro-grain tile."""
    tw, th = 256, 256
    rng = random.Random(seed)
    buf = bytes(max(0, min(255, 128 + rng.randint(-amplitude, amplitude))) for _ in range(tw * th))
    tile = Image.frombytes("L", (tw, th), buf)
    out = Image.new("L", size)
    for y in range(0, size[1], th):
        for x in range(0, size[0], tw):
            out.paste(tile, (x, y))
    return out


def make_vertical_scrim(
    size: Tuple[int, int],
    y0_frac: float,
    y1_frac: float,
    color: Tuple[int, int, int],
    alpha_start: int,
    alpha_end: int,
    power: float = 1.4,
) -> Image.Image:
    """Fast smooth vertical alpha scrim band for effortless photographic text contrast."""
    w, h = size
    strip = Image.new("RGBA", (1, h), (color[0], color[1], color[2], 0))
    px = strip.load()
    y0 = int(round(y0_frac * h))
    y1 = int(round(y1_frac * h))
    span = max(1, y1 - y0)
    for y in range(max(0, y0), min(h, y1)):
        t = (y - y0) / span
        # Smooth ease curve
        u = t ** power if alpha_end >= alpha_start else 1.0 - ((1.0 - t) ** power)
        a = int(round(alpha_start + (alpha_end - alpha_start) * u))
        px[0, y] = (color[0], color[1], color[2], max(0, min(255, a)))
    return strip.resize((w, h), Image.Resampling.NEAREST)


def apply_backlit_finish(
    img: Image.Image,
    seed: int,
    edge_falloff: float = 0.16,
    tube_bands: int = 2,
    tube_contrast: float = 0.035,
    grain_amp: int = 3,
    gasket_px: int = 12,
    gasket_alpha: int = 155,
    warm_tint: Tuple[float, float, float] = (1.0, 1.0, 0.99),
) -> Image.Image:
    """Apply authentic backlit subway lightbox / polycarbonate sign physical finish:
    - Subtle internal T8 fluorescent diffuser luminance falloff toward frame edges
    - Recessed rubber gasket / stainless bezel perimeter contact shadow
    - Ultra-fine deterministic duratrans / opal polycarbonate micro-grain
    """
    w, h = img.size
    rgb = img.convert("RGB")

    # 1. Build low-res smooth illumination map (fast bilinear upsample)
    mw, mh = 128, 128
    illum_r = bytearray(mw * mh)
    illum_g = bytearray(mw * mh)
    illum_b = bytearray(mw * mh)
    idx = 0
    for iy in range(mh):
        ny = (iy + 0.5) / mh
        dy = (ny - 0.5) * 2.0  # -1..1
        # Subtle internal horizontal fluorescent tube diffuser modulation
        tube = 1.0 + tube_contrast * math.cos(2.0 * math.pi * tube_bands * ny - math.pi) if tube_bands > 0 else 1.0
        for ix in range(mw):
            nx = (ix + 0.5) / mw
            dx = (nx - 0.5) * 2.0
            # Soft rectangular super-ellipse edge falloff (frame shadows diffuser perimeter)
            r_box = (abs(dx) ** 3.2 + abs(dy) ** 3.2) ** (1.0 / 3.2)
            fall = 1.0 - edge_falloff * min(1.35, r_box * r_box)
            # Subtle slight central brightness lift from internal diffuser reflector
            gain = max(0.65, min(1.06, fall * tube))
            illum_r[idx] = max(0, min(255, int(round(255.0 * gain * warm_tint[0]))))
            illum_g[idx] = max(0, min(255, int(round(255.0 * gain * warm_tint[1]))))
            illum_b[idx] = max(0, min(255, int(round(255.0 * gain * warm_tint[2]))))
            idx += 1
    lm = Image.merge(
        "RGB",
        (
            Image.frombytes("L", (mw, mh), bytes(illum_r)),
            Image.frombytes("L", (mw, mh), bytes(illum_g)),
            Image.frombytes("L", (mw, mh), bytes(illum_b)),
        ),
    ).resize((w, h), Image.Resampling.BILINEAR)
    rgb = ImageChops.multiply(rgb, lm)

    # 2. Fine deterministic film / acrylic micro-grain (soft-light style via centered add/sub)
    if grain_amp > 0:
        g = deterministic_grain((w, h), seed, amplitude=grain_amp)
        g_rgb = Image.merge("RGB", (g, g, g))
        # Apply subtle signed grain: rgb + (g - 128)
        pos = ImageChops.subtract(g_rgb, Image.new("RGB", (w, h), (128, 128, 128)))
        neg = ImageChops.subtract(Image.new("RGB", (w, h), (128, 128, 128)), g_rgb)
        rgb = ImageChops.subtract(ImageChops.add(rgb, pos), neg)

    out = rgb.convert("RGBA")

    # 3. Inner rubber gasket / frame recess contact shadow around the 4 outer edges
    if gasket_px > 0 and gasket_alpha > 0:
        frame = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        fd = ImageDraw.Draw(frame)
        # Outer dark contact rim
        for i in range(gasket_px):
            t = 1.0 - (i / gasket_px)
            a = int(round(gasket_alpha * (t ** 2.1)))
            if a <= 0:
                continue
            fd.rectangle((i, i, w - 1 - i, h - 1 - i), outline=(5, 7, 11, a))
        # Crisp thin dark hairline seal right at edge
        fd.rectangle((0, 0, w - 1, h - 1), outline=(4, 6, 9, 235), width=2)
        out.alpha_composite(frame)

    return out


# --------------------------------------------------------------------------- vector transit icons

def draw_transit_arrow(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    size: float,
    direction: str,
    color: Tuple[int, ...],
) -> None:
    """Draw a crisp Frutiger/Helvetica Swiss architectural transit arrow."""
    s = size * 0.5
    shaft = s * 0.25
    head_len = s * 0.82
    pts = [
        (-s, -shaft),
        (s - head_len * 0.62, -shaft),
        (s - head_len * 1.12, -s * 0.88),
        (s - head_len * 0.56, -s * 0.88),
        (s, 0.0),
        (s - head_len * 0.56, s * 0.88),
        (s - head_len * 1.12, s * 0.88),
        (s - head_len * 0.62, shaft),
        (-s, shaft),
    ]
    ang_map = {
        "right": 0.0,
        "left": math.pi,
        "up": -math.pi * 0.5,
        "down": math.pi * 0.5,
        "up_right": -math.pi * 0.25,
        "up_left": -math.pi * 0.75,
    }
    ang = ang_map[direction]
    ca, sa = math.cos(ang), math.sin(ang)
    rot = [(cx + px * ca - py * sa, cy + px * sa + py * ca) for px, py in pts]
    draw.polygon(rot, fill=color)


def draw_muni_bullet(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    r: float,
    letter: str,
    bg: Tuple[int, int, int],
    ring_w: int = 6,
) -> None:
    """Draw an authentic SFMTA Muni Metro colored circular route bullet."""
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(242, 245, 248, 255))
    ri = r - ring_w
    draw.ellipse((cx - ri, cy - ri, cx + ri, cy + ri), fill=(bg[0], bg[1], bg[2], 255))
    font = get_font("sans_bold", int(round(r * 1.24)))
    draw_tracked_text(draw, (cx, cy + r * 0.02), letter, font, (246, 248, 250, 255), align="center", valign="middle")


def draw_elevator_icon(draw: ImageDraw.ImageDraw, cx: float, cy: float, s: float, color: Tuple[int, ...]) -> None:
    """Crisp ISO transit elevator pictogram."""
    r = s * 0.44
    bw = max(2, int(round(s * 0.075)))
    draw.rounded_rectangle((cx - r, cy - r * 0.78, cx + r, cy + r * 0.92), radius=int(s * 0.08), outline=color, width=bw)
    # Up/down tiny chevrons above box
    ay = cy - r * 1.05
    d = s * 0.12
    draw.polygon([(cx - d * 1.4, ay + d * 0.6), (cx - d * 0.7, ay - d * 0.4), (cx, ay + d * 0.6)], fill=color)
    draw.polygon([(cx + d * 0.1, ay - d * 0.3), (cx + d * 0.8, ay + d * 0.7), (cx + d * 1.5, ay - d * 0.3)], fill=color)
    # Two clean minimalist passenger silhouettes inside cab
    for dx in (-r * 0.34, r * 0.34):
        hr = s * 0.085
        hy = cy - r * 0.28
        draw.ellipse((cx + dx - hr, hy - hr, cx + dx + hr, hy + hr), fill=color)
        draw.rounded_rectangle(
            (cx + dx - hr * 1.2, hy + hr * 1.25, cx + dx + hr * 1.2, cy + r * 0.68),
            radius=int(hr * 0.6),
            fill=color,
        )


def draw_stairs_icon(draw: ImageDraw.ImageDraw, cx: float, cy: float, s: float, color: Tuple[int, ...]) -> None:
    """Crisp ISO stairs transit pictogram."""
    r = s * 0.45
    bw = max(2, int(round(s * 0.075)))
    draw.rounded_rectangle((cx - r, cy - r, cx + r, cy + r), radius=int(s * 0.08), outline=color, width=bw)
    # Stepped staircase silhouette
    x0, y0 = cx - r * 0.68, cy + r * 0.62
    step_w = (r * 1.36) / 4.0
    step_h = (r * 1.15) / 4.0
    poly = [(x0, y0)]
    for i in range(4):
        poly.append((x0 + i * step_w, y0 - (i + 1) * step_h))
        poly.append((x0 + (i + 1) * step_w, y0 - (i + 1) * step_h))
    poly.append((x0 + 4 * step_w, y0))
    draw.polygon(poly, fill=color)


def draw_exit_door_icon(draw: ImageDraw.ImageDraw, cx: float, cy: float, s: float, color: Tuple[int, ...]) -> None:
    """Crisp transit street-exit doorway + arrow pictogram."""
    r = s * 0.45
    bw = max(2, int(round(s * 0.075)))
    # Open doorway frame on left/top/bottom
    draw.rounded_rectangle((cx - r, cy - r, cx + r, cy + r), radius=int(s * 0.08), outline=color, width=bw)
    draw_transit_arrow(draw, cx + r * 0.02, cy, s * 0.58, "up_right", color)


def draw_handset_icon(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float, color: Tuple[int, ...]) -> None:
    """Crisp emergency telephone / intercom handset + acoustic waves icon."""
    # Curved handset receiver drawn cleanly with thick arc + receiver ear/mouth capsules
    w = max(4, int(round(r * 0.24)))
    box = (cx - r * 0.62, cy - r * 0.62, cx + r * 0.62, cy + r * 0.62)
    draw.arc(box, start=125, end=235, fill=color, width=w)
    # Upper & lower handset capsules
    for ang_deg in (132, 228):
        ang = math.radians(ang_deg)
        px = cx + math.cos(ang) * r * 0.50
        py = cy + math.sin(ang) * r * 0.50
        cr = r * 0.21
        draw.ellipse((px - cr, py - cr, px + cr, py + cr), fill=color)
    # Concentric sound / signal waves to the right
    sw = max(3, int(round(r * 0.11)))
    for scale in (0.38, 0.66):
        wb = (cx - r * scale * 0.4 + r * 0.16, cy - r * scale, cx + r * scale * 1.1 + r * 0.16, cy + r * scale)
        draw.arc(wb, start=-42, end=42, fill=color, width=sw)


def draw_contactless_icon(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float, color: Tuple[int, ...]) -> None:
    """Standard EMV/transit contactless tap wave icon (4 nested arcs)."""
    w = max(3, int(round(r * 0.11)))
    for k, frac in enumerate((0.28, 0.52, 0.76, 1.00)):
        rr = r * frac
        draw.arc((cx - rr, cy - rr, cx + rr, cy + rr), start=-38, end=38, fill=color, width=w)


# --------------------------------------------------------------------------- 5x7 physical LED dot-matrix font

LED_FONT_5X7: Dict[str, List[str]] = {
    "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    "B": ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
    "C": ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
    "D": ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "F": ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
    "G": ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
    "H": ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    "I": ["111", "010", "010", "010", "010", "010", "111"],
    "J": ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
    "K": ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
    "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
    "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
    "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    "Q": ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
    "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
    "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
    "U": ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
    "V": ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
    "W": ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
    "X": ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
    "Y": ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
    "Z": ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
    "0": ["01110", "10011", "10101", "10101", "11001", "10001", "01110"],
    "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
    "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
    "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
    "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    "6": ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
    "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
    "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
    "m": ["00000", "00000", "11010", "10101", "10101", "10101", "10001"],
    "i": ["0", "1", "0", "1", "1", "1", "1"],
    "n": ["0000", "0000", "1011", "1101", "1001", "1001", "1001"],
    "c": ["0000", "0000", "0111", "1000", "1000", "1000", "0111"],
    "a": ["0000", "0000", "0110", "0001", "0111", "1001", "0111"],
    "r": ["0000", "0000", "1011", "1100", "1000", "1000", "1000"],
    "•": ["00", "00", "11", "11", "00", "00", "00"],
    "-": ["000", "000", "000", "111", "000", "000", "000"],
    ":": ["0", "1", "1", "0", "1", "1", "0"],
    " ": ["00", "00", "00", "00", "00", "00", "00"],
}


def led_text_cols(text: str) -> int:
    total = 0
    for i, ch in enumerate(text):
        glyph = LED_FONT_5X7.get(ch, LED_FONT_5X7[" "])
        total += len(glyph[0])
        if i + 1 < len(text):
            total += 1
    return total


def blit_led_text(grid: Dict[Tuple[int, int], int], col0: int, row0: int, text: str, palette_idx: int) -> None:
    c = col0
    for i, ch in enumerate(text):
        glyph = LED_FONT_5X7.get(ch, LED_FONT_5X7[" "])
        gw = len(glyph[0])
        for r, line in enumerate(glyph):
            for x, bit in enumerate(line):
                if bit == "1":
                    grid[(c + x, row0 + r)] = palette_idx
        c += gw + (1 if i + 1 < len(text) else 0)


def render_led_board(
    bezel_label: str,
    rows_spec: Sequence[Tuple[str, str, str, int, int, int]],
    palettes: Sequence[Tuple[Tuple[int, int, int], Tuple[int, int, int], Tuple[int, int, int]]],
    seed: int,
    cols: int = 122,
    size: Tuple[int, int] = LANDSCAPE_SIZE,
) -> Image.Image:
    """Render an authentic dark smoked-acrylic overhead transit LED dot-matrix arrival sign.

    Each entry in `rows_spec` is (left_text, mid_text, right_text, pal_left, pal_mid, pal_right).
    Each palette entry is (bloom_rgb, body_rgb, core_rgb).
    """
    w, h = size
    img = Image.new("RGBA", (w, h), (11, 13, 17, 255))
    d = ImageDraw.Draw(img)

    # Outer matte dark-anodized housing bezel with subtle machined bevel
    d.rectangle((0, 0, w - 1, h - 1), fill=(15, 17, 21, 255))
    # Subtle horizontal brushed bezel texture
    grain = deterministic_grain((w, h), seed + 91, amplitude=4)
    g_rgb = Image.merge("RGB", (grain, grain, grain))
    pos = ImageChops.subtract(g_rgb, Image.new("RGB", (w, h), (128, 128, 128)))
    neg = ImageChops.subtract(Image.new("RGB", (w, h), (128, 128, 128)), g_rgb)
    bezel_rgb = ImageChops.subtract(ImageChops.add(img.convert("RGB"), pos), neg)
    img = bezel_rgb.convert("RGBA")
    d = ImageDraw.Draw(img)

    # Top anodized label bar & recessed smoked window geometry
    pad_x = int(round(w * 0.024))
    win_y0 = int(round(h * 0.145))
    win_y1 = int(round(h * 0.905))
    win_x0 = pad_x
    win_x1 = w - pad_x

    # Top silk-screened transit label on anodized frame
    lbl_font = get_font("sans_med", int(round(h * 0.056)))
    draw_tracked_text(
        d,
        (win_x0 + 8, win_y0 * 0.50),
        bezel_label,
        lbl_font,
        (132, 142, 156, 255),
        tracking=4.0,
        align="left",
        valign="middle",
    )
    # Right bezel tiny status indicator & station ID
    draw_tracked_text(
        d,
        (win_x1 - 8, win_y0 * 0.50),
        "EMBARCADERO",
        lbl_font,
        (108, 118, 132, 255),
        tracking=3.5,
        align="right",
        valign="middle",
    )
    # Subtle recessed corner mounting fasteners on outer bezel
    for sx in (pad_x * 0.45, w - pad_x * 0.45):
        for sy in (win_y0 * 0.50, (win_y1 + h) * 0.50):
            sr = max(4, int(round(h * 0.015)))
            d.ellipse((sx - sr, sy - sr, sx + sr, sy + sr), fill=(26, 30, 36, 255), outline=(7, 9, 12, 255), width=2)
            d.line((sx - sr * 0.6, sy, sx + sr * 0.6, sy), fill=(10, 12, 15, 255), width=2)

    # Recessed dark aluminum chamfer around smoked polycarbonate lens
    d.rounded_rectangle((win_x0 - 8, win_y0 - 8, win_x1 + 8, win_y1 + 8), radius=10, fill=(5, 6, 8, 255), outline=(34, 38, 46, 255), width=2)
    d.rounded_rectangle((win_x0, win_y0, win_x1, win_y1), radius=6, fill=(7, 8, 11, 255))

    # Physical LED matrix grid inside the smoked display window
    rows = 23
    inner_x0 = win_x0 + 20
    inner_x1 = win_x1 - 20
    inner_y0 = win_y0 + 16
    inner_y1 = win_y1 - 16
    pitch_x = (inner_x1 - inner_x0) / cols
    pitch_y = (inner_y1 - inner_y0) / rows
    pitch = min(pitch_x, pitch_y)
    grid_w = pitch * cols
    grid_h = pitch * rows
    gx0 = (win_x0 + win_x1 - grid_w) * 0.5
    gy0 = (win_y0 + win_y1 - grid_h) * 0.5

    # Populate lit diodes on the exact physical matrix
    lit: Dict[Tuple[int, int], int] = {}
    row_starts = [3, 13]
    for r_idx, (left_t, mid_t, right_t, pl, pm, pr) in enumerate(rows_spec[:2]):
        r0 = row_starts[r_idx]
        left_w = led_text_cols(left_t)
        mid_w = led_text_cols(mid_t)
        right_w = led_text_cols(right_t)
        blit_led_text(lit, 2, r0, left_t, pl)
        if right_t:
            r_col = cols - 2 - right_w
            m_col = 86 - mid_w
            if m_col <= 2 + left_w + 3:
                raise RuntimeError(f"LED row '{left_t}' collides with '{mid_t}' (cols={cols})")
            blit_led_text(lit, r_col, r0, right_t, pr)
            blit_led_text(lit, m_col, r0, mid_t, pm)
        else:
            m_col = cols - 3 - mid_w
            if m_col <= 2 + left_w + 4:
                raise RuntimeError(f"LED row '{left_t}' collides with '{mid_t}' (cols={cols})")
            blit_led_text(lit, m_col, r0, mid_t, pm)

    # 1. Draw subtle physical unlit LED diode sockets across the ENTIRE smoked lens matrix
    dot_r = pitch * 0.345
    unlit_layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ud = ImageDraw.Draw(unlit_layer)
    for r in range(rows):
        cy = gy0 + (r + 0.5) * pitch
        for c in range(cols):
            cx = gx0 + (c + 0.5) * pitch
            ud.ellipse((cx - dot_r, cy - dot_r, cx + dot_r, cy + dot_r), fill=(15, 17, 22, 255), outline=(22, 25, 31, 255), width=1)
    img.alpha_composite(unlit_layer)

    # 2. Multi-scale optical halation / bloom + crisp physical LED diodes + hot cores
    bloom_wide = Image.new("RGB", (w, h), (0, 0, 0))
    bloom_tight = Image.new("RGB", (w, h), (0, 0, 0))
    diode_layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    bw_d = ImageDraw.Draw(bloom_wide)
    bt_d = ImageDraw.Draw(bloom_tight)
    dd = ImageDraw.Draw(diode_layer)

    rng = random.Random(seed + 777)
    for (c, r), pal_i in sorted(lit.items()):
        cx = gx0 + (c + 0.5) * pitch
        cy = gy0 + (r + 0.5) * pitch
        b_col, body_col, core_col = palettes[pal_i]
        # Subtle real-world LED binning luminance micro-variance (+-5%)
        jitter = 0.95 + 0.10 * rng.random()
        bc = tuple(min(255, int(v * jitter)) for v in b_col)
        mc = tuple(min(255, int(v * jitter)) for v in body_col)
        cc = tuple(min(255, int(v * (0.97 + 0.03 * rng.random()))) for v in core_col)

        # Wide & tight bloom sources
        br_w = dot_r * 1.45
        bw_d.ellipse((cx - br_w, cy - br_w, cx + br_w, cy + br_w), fill=bc)
        br_t = dot_r * 1.15
        bt_d.ellipse((cx - br_t, cy - br_t, cx + br_t, cy + br_t), fill=mc)

        # Crisp physical diode lens + glowing core
        dd.ellipse((cx - dot_r, cy - dot_r, cx + dot_r, cy + dot_r), fill=(mc[0], mc[1], mc[2], 255))
        cr = dot_r * 0.54
        dd.ellipse((cx - cr, cy - cr, cx + cr, cy + cr), fill=(cc[0], cc[1], cc[2], 255))

    bloom_wide = bloom_wide.filter(ImageFilter.GaussianBlur(radius=pitch * 1.35))
    bloom_tight = bloom_tight.filter(ImageFilter.GaussianBlur(radius=pitch * 0.42))

    # Scale bloom intensities so glow is lush & realistic without washing out adjacent dark gaps
    bloom_wide = ImageEnhance.Brightness(bloom_wide).enhance(0.58)
    bloom_tight = ImageEnhance.Brightness(bloom_tight).enhance(0.52)

    # Mask bloom inside the smoked lens window
    win_mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(win_mask).rounded_rectangle((win_x0, win_y0, win_x1, win_y1), radius=6, fill=255)
    base_rgb = img.convert("RGB")
    glow_sum = ImageChops.add(bloom_wide, bloom_tight)
    glow_clipped = Image.composite(glow_sum, Image.new("RGB", (w, h), (0, 0, 0)), win_mask)
    base_rgb = ImageChops.add(base_rgb, glow_clipped)
    out = base_rgb.convert("RGBA")
    out.alpha_composite(diode_layer)

    # 3. Subtle diagonal reflection across smoked protective acrylic lens (very gentle!)
    sheen = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    sd = ImageDraw.Draw(sheen)
    sd.polygon(
        [
            (win_x0 + w * 0.08, win_y0),
            (win_x0 + w * 0.24, win_y0),
            (win_x0 + w * 0.12, win_y1),
            (win_x0 - w * 0.02, win_y1),
        ],
        fill=(185, 205, 230, 12),
    )
    sd.polygon(
        [
            (win_x0 + w * 0.58, win_y0),
            (win_x0 + w * 0.67, win_y0),
            (win_x0 + w * 0.55, win_y1),
            (win_x0 + w * 0.46, win_y1),
        ],
        fill=(185, 205, 230, 8),
    )
    sheen = sheen.filter(ImageFilter.GaussianBlur(radius=22))
    sheen_masked = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    sheen_masked.paste(sheen, (0, 0), win_mask)
    out.alpha_composite(sheen_masked)

    # Subtle outer frame edge contact shadow
    fd = ImageDraw.Draw(out)
    fd.rectangle((0, 0, w - 1, h - 1), outline=(4, 5, 8, 240), width=3)
    return out


# --------------------------------------------------------------------------- wayfinding signs (4:1, 2048x512)

def build_sign_embarcadero_bart() -> Image.Image:
    """Authentic San Francisco BART hanging station name sign (dark charcoal-navy backlit
    polycarbonate face, iconic cyan-blue bottom accent bar, crisp Helvetica Neue Bold 'Embarcadero')."""
    sw, sh = LANDSCAPE_SIZE[0] * 2, LANDSCAPE_SIZE[1] * 2
    img = Image.new("RGBA", (sw, sh), (15, 20, 28, 255))
    d = ImageDraw.Draw(img)

    # Subtle internal top-to-bottom polycarbonate lighting tone
    top_band = make_vertical_scrim((sw, sh), 0.0, 0.85, (28, 36, 49), 18, 42, power=1.0)
    img.alpha_composite(top_band)
    d = ImageDraw.Draw(img)

    # Iconic BART architectural cyan-blue bottom backlit bar (~14% of height)
    bar_y0 = int(round(sh * 0.855))
    d.rectangle((0, bar_y0 - 8, sw, bar_y0), fill=(7, 10, 15, 255))
    d.rectangle((0, bar_y0, sw, sh), fill=(0, 152, 218, 255))
    # Gentle luminous cyan highlight along top half of the cyan bar
    cyan_grad = make_vertical_scrim((sw, sh), 0.855, 1.0, (48, 198, 245), 90, 0, power=1.2)
    img.alpha_composite(cyan_grad)
    d = ImageDraw.Draw(img)

    # Left original architectural twin-rail civic transit emblem (brand-free!)
    em_x = int(round(sw * 0.056))
    em_y = int(round(sh * 0.43))
    d.rounded_rectangle((em_x, em_y - 62, em_x + 114, em_y - 20), radius=12, fill=(0, 162, 228, 255))
    d.rounded_rectangle((em_x + 28, em_y + 20, em_x + 142, em_y + 62), radius=12, fill=(238, 243, 248, 255))
    # Subtle vertical architectural separator rule
    div_x = int(round(sw * 0.114))
    d.rectangle((div_x, int(sh * 0.18), div_x + 5, int(sh * 0.70)), fill=(62, 78, 100, 255))

    # Dominant razor-sharp backlit white Helvetica Neue Bold station name: "Embarcadero"
    title_font = get_font("sans_bold", int(round(sh * 0.315)))
    title_layer = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    td = ImageDraw.Draw(title_layer)
    draw_tracked_text(
        td,
        (int(round(sw * 0.145)), int(round(sh * 0.425))),
        "Embarcadero",
        title_font,
        (244, 247, 251, 255),
        tracking=3.0,
        align="left",
        valign="middle",
    )
    # Subtle backlit opal acrylic diffusion halo behind white letters
    halo = title_layer.filter(ImageFilter.GaussianBlur(radius=7.0))
    halo_a = halo.split()[3].point(lambda v: int(v * 0.28))
    halo.putalpha(halo_a)
    img.alpha_composite(halo)
    img.alpha_composite(title_layer)

    # Right-aligned crisp transit sub-designation with generous architectural separation
    d = ImageDraw.Draw(img)
    sub_font = get_font("sans_med", int(round(sh * 0.080)))
    sub2_font = get_font("sans_reg", int(round(sh * 0.062)))
    draw_tracked_text(
        d,
        (int(round(sw * 0.952)), int(round(sh * 0.355))),
        "BAY AREA RAIL",
        sub_font,
        (178, 212, 236, 255),
        tracking=5.5,
        align="right",
        valign="middle",
    )
    draw_tracked_text(
        d,
        (int(round(sw * 0.952)), int(round(sh * 0.535))),
        "PLATFORM LEVEL",
        sub2_font,
        (132, 152, 174, 255),
        tracking=5.0,
        align="right",
        valign="middle",
    )

    out = img.resize(LANDSCAPE_SIZE, Image.Resampling.LANCZOS)
    return apply_backlit_finish(out, seed=101, edge_falloff=0.17, tube_bands=1, tube_contrast=0.04, grain_amp=3, gasket_px=12, gasket_alpha=175)


def build_sign_embarcadero_muni() -> Image.Image:
    """Authentic SFMTA Muni Metro hanging platform sign ('Embarcadero', Inbound/Outbound,
    authentic color line bullets J K L M N T)."""
    sw, sh = LANDSCAPE_SIZE[0] * 2, LANDSCAPE_SIZE[1] * 2
    img = Image.new("RGBA", (sw, sh), (17, 20, 27, 255))
    d = ImageDraw.Draw(img)

    # Thin architectural SF transit crimson top accent strip (brand-free)
    d.rectangle((0, 0, sw, int(round(sh * 0.085))), fill=(194, 30, 44, 255))
    d.rectangle((0, int(round(sh * 0.085)), sw, int(round(sh * 0.095))), fill=(8, 10, 14, 255))

    # Left station name + subtitle
    title_font = get_font("sans_bold", int(round(sh * 0.268)))
    sub_font = get_font("sans_med", int(round(sh * 0.096)))

    t_layer = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    td = ImageDraw.Draw(t_layer)
    draw_tracked_text(
        td,
        (int(round(sw * 0.045)), int(round(sh * 0.405))),
        "Embarcadero",
        title_font,
        (244, 247, 250, 255),
        tracking=2.0,
        align="left",
        valign="middle",
    )
    draw_tracked_text(
        td,
        (int(round(sw * 0.048)), int(round(sh * 0.725))),
        "Muni Metro   •   Inbound / Outbound",
        sub_font,
        (194, 205, 218, 255),
        tracking=1.5,
        align="left",
        valign="middle",
    )
    halo = t_layer.filter(ImageFilter.GaussianBlur(radius=6.0))
    halo.putalpha(halo.split()[3].point(lambda v: int(v * 0.24)))
    img.alpha_composite(halo)
    img.alpha_composite(t_layer)

    d = ImageDraw.Draw(img)
    # Clean vertical divider before line bullets with generous spacing
    div_x = int(round(sw * 0.512))
    d.rectangle((div_x, int(sh * 0.20), div_x + 4, int(sh * 0.84)), fill=(62, 70, 84, 255))

    # Authentic SFMTA Muni Metro line bullets: J K L M N T (well-spaced circles!)
    lines = [
        ("J", (232, 138, 0)),    # Church Orange
        ("K", (82, 158, 198)),   # Ingleside Sky Blue
        ("L", (146, 62, 142)),   # Taraval Purple
        ("M", (0, 136, 82)),     # Ocean View Green
        ("N", (0, 84, 158)),     # Judah Ocean Blue
        ("T", (206, 30, 40)),    # Third St Crimson
    ]
    r = int(round(sh * 0.118))
    x_start = int(round(sw * 0.568))
    x_end = int(round(sw * 0.942))
    step = (x_end - x_start) / (len(lines) - 1)
    cy = int(round(sh * 0.455))
    for i, (code, col) in enumerate(lines):
        draw_muni_bullet(d, x_start + i * step, cy, r, code, col, ring_w=8)

    # Small clean caption under the bullets
    cap_font = get_font("sans_med", int(round(sh * 0.075)))
    draw_tracked_text(
        d,
        ((x_start + x_end) * 0.5, int(round(sh * 0.77))),
        "SUBWAY LIGHT RAIL LINES",
        cap_font,
        (146, 158, 174, 255),
        tracking=6.0,
        align="center",
        valign="middle",
    )

    out = img.resize(LANDSCAPE_SIZE, Image.Resampling.LANCZOS)
    return apply_backlit_finish(out, seed=102, edge_falloff=0.17, tube_bands=1, tube_contrast=0.04, grain_amp=3, gasket_px=12, gasket_alpha=175)


def build_sign_dir_ew() -> Image.Image:
    """Authentic overhead directional wayfinding sign (Eastbound / Westbound +
    Platform 1 / Platform 2 + Elevators / Stairs / Market St Exit)."""
    sw, sh = LANDSCAPE_SIZE[0] * 2, LANDSCAPE_SIZE[1] * 2
    img = Image.new("RGBA", (sw, sh), (15, 20, 29, 255))
    d = ImageDraw.Draw(img)

    # Bottom architectural utility strip
    foot_y0 = int(round(sh * 0.72))
    d.rectangle((0, foot_y0, sw, sh), fill=(11, 34, 56, 255))
    d.rectangle((0, foot_y0, sw, foot_y0 + 10), fill=(0, 156, 222, 255))

    # Central vertical divider on top zone
    cx = sw // 2
    d.rectangle((cx - 3, int(sh * 0.12), cx + 3, int(sh * 0.62)), fill=(58, 74, 96, 255))

    # Left: <- Eastbound  (Platform 1 • East Bay / Oakland)
    arr_sz = int(round(sh * 0.27))
    draw_transit_arrow(d, int(round(sw * 0.068)), int(round(sh * 0.36)), arr_sz, "left", (244, 247, 250, 255))

    main_font = get_font("sans_bold", int(round(sh * 0.215)))
    sub_font = get_font("sans_med", int(round(sh * 0.078)))

    draw_tracked_text(
        d,
        (int(round(sw * 0.122)), int(round(sh * 0.285))),
        "Eastbound",
        main_font,
        (244, 247, 251, 255),
        tracking=2.0,
        align="left",
        valign="middle",
    )
    bb_l = draw_tracked_text(
        d,
        (int(round(sw * 0.124)), int(round(sh * 0.525))),
        "Platform 1   •   Oakland / East Bay",
        sub_font,
        (164, 200, 226, 255),
        tracking=1.2,
        align="left",
        valign="middle",
    )

    # Right: Westbound ->  (SFO / Millbrae • Platform 2)
    draw_transit_arrow(d, int(round(sw * 0.932)), int(round(sh * 0.36)), arr_sz, "right", (244, 247, 250, 255))
    draw_tracked_text(
        d,
        (int(round(sw * 0.878)), int(round(sh * 0.285))),
        "Westbound",
        main_font,
        (244, 247, 251, 255),
        tracking=2.0,
        align="right",
        valign="middle",
    )
    bb_r = draw_tracked_text(
        d,
        (int(round(sw * 0.876)), int(round(sh * 0.525))),
        "SFO / Millbrae   •   Platform 2",
        sub_font,
        (164, 200, 226, 255),
        tracking=1.2,
        align="right",
        valign="middle",
    )
    if bb_l[2] >= cx - 50 or bb_r[0] <= cx + 50:
        raise RuntimeError(f"sign_dir_ew sublines crowd center divider: {bb_l} vs {bb_r} (cx={cx})")

    # Bottom strip: crisp ISO pictograms + Elevators / Stairs / Market St Exit
    fy = int(round((foot_y0 + 10 + sh) * 0.50))
    ico_s = int(round(sh * 0.155))
    foot_font = get_font("sans_med", int(round(sh * 0.105)))

    items = [
        ("elevator", "Elevators", 0.22),
        ("stairs", "Stairs & Escalators", 0.50),
        ("exit", "Market St Exit", 0.79),
    ]
    for kind, label, fx_frac in items:
        tw, _, _, _ = measure_tracked(foot_font, label, tracking=2.0)
        total_w = ico_s + 26 + tw
        x0 = sw * fx_frac - total_w * 0.5
        icx = x0 + ico_s * 0.5
        if kind == "elevator":
            draw_elevator_icon(d, icx, fy, ico_s, (236, 244, 250, 255))
        elif kind == "stairs":
            draw_stairs_icon(d, icx, fy, ico_s, (236, 244, 250, 255))
        else:
            draw_exit_door_icon(d, icx, fy, ico_s, (124, 232, 186, 255))
        draw_tracked_text(
            d,
            (x0 + ico_s + 26, fy),
            label,
            foot_font,
            (236, 244, 250, 255),
            tracking=2.0,
            align="left",
            valign="middle",
        )

    out = img.resize(LANDSCAPE_SIZE, Image.Resampling.LANCZOS)
    return apply_backlit_finish(out, seed=103, edge_falloff=0.16, tube_bands=1, tube_contrast=0.038, grain_amp=3, gasket_px=12, gasket_alpha=175)


def build_sign_exit_market() -> Image.Image:
    """Authentic concourse street-exit wayfinding sign ('EXIT -> Market St & Drumm St /
    Ferry Building • California St Cable Car')."""
    sw, sh = LANDSCAPE_SIZE[0] * 2, LANDSCAPE_SIZE[1] * 2
    img = Image.new("RGBA", (sw, sh), (14, 21, 26, 255))
    d = ImageDraw.Draw(img)

    # Left bold emerald-green backlit EXIT architectural zone
    exit_w = int(round(sw * 0.245))
    d.rectangle((0, 0, exit_w, sh), fill=(0, 122, 82, 255))
    d.rectangle((exit_w, 0, exit_w + 10, sh), fill=(8, 12, 15, 255))
    # Matching thin emerald accent bar along bottom right
    d.rectangle((exit_w + 10, int(round(sh * 0.885)), sw, sh), fill=(0, 122, 82, 255))

    # Crisp geometric up-right exit arrow + bold EXIT inside green zone
    draw_transit_arrow(d, int(round(exit_w * 0.27)), int(round(sh * 0.50)), int(round(sh * 0.34)), "up", (245, 250, 247, 255))
    exit_font = get_font("sans_bold", int(round(sh * 0.255)))
    draw_tracked_text(
        d,
        (int(round(exit_w * 0.44)), int(round(sh * 0.50))),
        "Exit",
        exit_font,
        (246, 250, 248, 255),
        tracking=3.0,
        align="left",
        valign="middle",
    )

    # Primary street intersection & landmark wayfinding (clean margins, single left exit arrow)
    t_layer = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    td = ImageDraw.Draw(t_layer)
    main_font = get_font("sans_bold", int(round(sh * 0.232)))
    sub_font = get_font("sans_med", int(round(sh * 0.098)))
    tx = exit_w + int(round(sw * 0.044))

    bb_m = draw_tracked_text(
        td,
        (tx, int(round(sh * 0.345))),
        "Market St & Drumm St",
        main_font,
        (244, 248, 250, 255),
        tracking=1.8,
        align="left",
        valign="middle",
    )
    bb_s = draw_tracked_text(
        td,
        (tx + 4, int(round(sh * 0.655))),
        "Ferry Building   •   Embarcadero Plaza   •   Cable Car",
        sub_font,
        (178, 214, 198, 255),
        tracking=1.2,
        align="left",
        valign="middle",
    )
    if bb_m[2] > sw - 120 or bb_s[2] > sw - 120:
        raise RuntimeError(f"sign_exit_market text clips right edge: {bb_m}, {bb_s} (sw={sw})")
    halo = t_layer.filter(ImageFilter.GaussianBlur(radius=6.0))
    halo.putalpha(halo.split()[3].point(lambda v: int(v * 0.22)))
    img.alpha_composite(halo)
    img.alpha_composite(t_layer)

    out = img.resize(LANDSCAPE_SIZE, Image.Resampling.LANCZOS)
    return apply_backlit_finish(out, seed=104, edge_falloff=0.16, tube_bands=1, tube_contrast=0.038, grain_amp=3, gasket_px=12, gasket_alpha=175)


def build_sign_led_bart() -> Image.Image:
    """Photorealistic smoked-acrylic BART overhead LED train arrival sign."""
    palettes = [
        # 0: Signature BART ruby-red/orange LED diodes (destination + ETA)
        ((220, 26, 10), (255, 56, 22), (255, 206, 150)),
        # 1: Crisp warm amber-orange LED diodes (train length & secondary row contrast)
        ((230, 82, 12), (255, 134, 28), (255, 226, 165)),
    ]
    rows_spec = [
        ("MILLBRAE", "3 min", "6 CAR", 0, 0, 1),
        ("ANTIOCH", "7 min", "8 CAR", 0, 0, 1),
    ]
    return render_led_board("NEXT TRAINS   •   REGIONAL RAIL", rows_spec, palettes, seed=201)


def build_sign_led_muni() -> Image.Image:
    """Photorealistic smoked-acrylic SFMTA Muni Metro overhead LED arrival board."""
    palettes = [
        # 0: Signature Muni amber-gold LED diodes
        ((232, 112, 8), (255, 172, 22), (255, 242, 186)),
        # 1: Bright warm orange-amber accent for ETA contrast
        ((235, 86, 10), (255, 140, 26), (255, 232, 172)),
    ]
    rows_spec = [
        ("N JUDAH", "2 min", "", 0, 1, 1),
        ("M OCEAN VIEW", "5 min", "", 0, 1, 1),
    ]
    return render_led_board("MUNI METRO   •   NEXT TRAINS", rows_spec, palettes, seed=202, cols=114)


# --------------------------------------------------------------------------- emergency call box plaque (2:3, 1024x1536)

def build_sign_emergency() -> Image.Image:
    """Authentic brushed-metal & polycarbonate SF transit Emergency Call Box faceplate."""
    sw, sh = PORTRAIT_SIZE[0] * 2, PORTRAIT_SIZE[1] * 2
    img = Image.new("RGBA", (sw, sh), (44, 49, 57, 255))
    d = ImageDraw.Draw(img)

    # Subtle brushed anodized stainless steel horizontal streaks
    rng = random.Random(301)
    for y in range(0, sh, 3):
        v = 45 + rng.randint(-6, 7)
        d.line((0, y, sw, y), fill=(v, v + 3, v + 7, 255), width=3)

    # Outer industrial bevel perimeter border
    pad = 48
    d.rounded_rectangle((pad, pad, sw - pad, sh - pad), radius=34, fill=(32, 36, 43, 255), outline=(142, 150, 162, 255), width=10)
    d.rounded_rectangle((pad + 16, pad + 16, sw - pad - 16, sh - pad - 16), radius=24, outline=(18, 21, 26, 255), width=6)

    # 4 corner brushed-steel tamper-resistant security screws
    for sx in (pad + 72, sw - pad - 72):
        for sy in (pad + 72, sh - pad - 72):
            sr = 28
            d.ellipse((sx - sr, sy - sr, sx + sr, sy + sr), fill=(116, 124, 134, 255), outline=(22, 25, 30, 255), width=5)
            d.ellipse((sx - sr + 8, sy - sr + 8, sx + sr - 8, sy + sr - 8), outline=(168, 174, 184, 255), width=3)
            d.line((sx - 14, sy - 6, sx + 14, sy + 6), fill=(36, 40, 46, 255), width=6)

    # Top high-visibility safety-yellow & signal-red EMERGENCY banner
    bx0, bx1 = pad + 64, sw - pad - 64
    by0, by1 = pad + 136, pad + 472
    d.rounded_rectangle((bx0, by0, bx1, by1), radius=22, fill=(232, 182, 24, 255), outline=(20, 22, 26, 255), width=8)
    # Crisp crimson inner header strip
    d.rounded_rectangle((bx0 + 22, by0 + 22, bx1 - 22, by1 - 22), radius=14, fill=(192, 26, 32, 255))
    em_font = get_font("din_cond", 256)
    draw_tracked_text(
        d,
        (sw * 0.5, (by0 + by1) * 0.505),
        "EMERGENCY",
        em_font,
        (246, 248, 250, 255),
        tracking=14.0,
        align="center",
        valign="middle",
    )

    # Central circular crimson emergency intercom medallion
    mcx, mcy, mr = sw * 0.5, sh * 0.378, 290
    d.ellipse((mcx - mr - 16, mcy - mr - 16, mcx + mr + 16, mcy + mr + 16), fill=(22, 25, 31, 255))
    d.ellipse((mcx - mr, mcy - mr, mcx + mr, mcy + mr), fill=(194, 28, 34, 255), outline=(238, 242, 246, 255), width=16)
    draw_handset_icon(d, mcx - 22, mcy, mr * 0.70, (246, 248, 250, 255))

    # Bold high-contrast instructional copy
    h1_font = get_font("sans_bold", 142)
    h2_font = get_font("sans_bold", 94)
    sub_font = get_font("sans_med", 64)
    draw_tracked_text(d, (sw * 0.5, sh * 0.558), "PUSH FOR HELP", h1_font, (244, 247, 250, 255), tracking=6.0, align="center", valign="middle")
    # Safety yellow horizontal rule
    d.rectangle((bx0 + 40, int(sh * 0.618), bx1 - 40, int(sh * 0.626)), fill=(232, 182, 24, 255))
    draw_tracked_text(d, (sw * 0.5, sh * 0.672), "STATION AGENT INTERCOM", h2_font, (238, 200, 72, 255), tracking=4.0, align="center", valign="middle")
    draw_tracked_text(d, (sw * 0.5, sh * 0.722), "24-HOUR DIRECT ASSISTANCE", sub_font, (200, 208, 218, 255), tracking=5.0, align="center", valign="middle")

    # Recessed industrial acoustic speaker louver grille
    gx0, gx1 = bx0 + 110, bx1 - 110
    gy0, gy1 = int(sh * 0.770), int(sh * 0.875)
    d.rounded_rectangle((gx0, gy0, gx1, gy1), radius=18, fill=(20, 23, 28, 255), outline=(92, 98, 108, 255), width=6)
    for sy in range(gy0 + 36, gy1 - 24, 34):
        d.rounded_rectangle((gx0 + 52, sy, gx1 - 52, sy + 14), radius=7, fill=(7, 9, 12, 255))
        d.line((gx0 + 58, sy + 16, gx1 - 58, sy + 16), fill=(62, 68, 76, 255), width=2)

    # Bottom footer plate ID & subtle raised Braille dots
    braille_y = int(sh * 0.905)
    for bi in range(14):
        bx = sw * 0.5 - 390 + bi * 60
        for dr_y in (-10, 10):
            if (bi + (1 if dr_y > 0 else 0)) % 3 != 0:
                d.ellipse((bx - 6, braille_y + dr_y - 6, bx + 6, braille_y + dr_y + 6), fill=(176, 184, 194, 255))
    foot_font = get_font("din_bold", 48)
    draw_tracked_text(d, (sw * 0.5, sh * 0.946), "EMBARCADERO STATION  •  UNIT E-04", foot_font, (148, 156, 168, 255), tracking=6.0, align="center", valign="middle")

    out = img.resize(PORTRAIT_SIZE, Image.Resampling.LANCZOS)
    return apply_backlit_finish(out, seed=302, edge_falloff=0.07, tube_bands=0, tube_contrast=0.0, grain_amp=4, gasket_px=10, gasket_alpha=120)


# --------------------------------------------------------------------------- photographic backlit ad posters (poster0..poster5)

def load_photo_plate(idx: int, target_size: Tuple[int, int] = PORTRAIT_SIZE) -> Image.Image:
    """Load a generated photographic plate and crop/scale cleanly to exact 2:3 target_size."""
    p_jpg = PLATES_DIR / f"plate{idx}.jpg"
    p_png = PLATES_DIR / f"plate{idx}.png"
    src_path = p_jpg if p_jpg.exists() else p_png
    if not src_path.exists():
        raise FileNotFoundError(f"Missing photographic plate for poster{idx}: {p_jpg}")
    im = Image.open(src_path).convert("RGB")
    fitted = ImageOps.fit(im, target_size, method=Image.Resampling.LANCZOS, centering=(0.5, 0.5))
    # Subtle photographic print clarity sharpen after clean 1.2x upscale
    fitted = fitted.filter(ImageFilter.UnsharpMask(radius=1.1, percent=62, threshold=2))
    return fitted.convert("RGBA")


def build_poster0() -> Image.Image:
    """poster0: Golden Gate Bridge & Marin Headlands Coastal Trails (plate0)."""
    base = load_photo_plate(0)
    w, h = base.size

    # Gentle warm ivory sky lift at top & rich dark-slate footer scrim below the wildflowers
    base.alpha_composite(make_vertical_scrim((w, h), 0.0, 0.24, (242, 238, 228), 75, 0, power=1.5))
    base.alpha_composite(make_vertical_scrim((w, h), 0.77, 1.0, (9, 16, 26), 0, 244, power=1.22))

    # Crisp 2x typography overlay
    ov = Image.new("RGBA", (w * 2, h * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    sw, sh = ov.size

    # Top centered National-Park / SF Conservancy editorial headline in deep rich coastal navy
    kicker_f = get_font("editorial_demi", 44)
    title_f = get_font("humanist_bold", 136)
    sub_f = get_font("editorial_med", 46)

    draw_tracked_text(d, (sw * 0.5, sh * 0.048), "SAN FRANCISCO  •  MARIN HEADLANDS", kicker_f, (42, 62, 84, 245), tracking=12.0, align="center", valign="middle")
    draw_tracked_text(d, (sw * 0.5, sh * 0.112), "COASTAL HEADLANDS", title_f, (16, 28, 44, 255), tracking=10.0, align="center", valign="middle")
    # Crisp thin bridge-vermilion accent rule
    d.rectangle((int(sw * 0.36), int(sh * 0.156), int(sw * 0.64), int(sh * 0.160)), fill=(196, 62, 34, 245))
    draw_tracked_text(d, (sw * 0.5, sh * 0.184), "GOLDEN GATE TRAILS & OVERLOOKS", sub_f, (28, 46, 66, 248), tracking=9.0, align="center", valign="middle")

    # Bottom clean translucent transit-poster editorial footer
    d.rectangle((int(sw * 0.065), int(sh * 0.872), int(sw * 0.935), int(sh * 0.876)), fill=(236, 162, 46, 230))
    foot1 = get_font("editorial_bold", 54)
    foot2 = get_font("editorial_reg", 40)
    draw_tracked_text(d, (sw * 0.065, sh * 0.910), "EXPLORE 80 MILES OF BAY & OCEAN TRAILS", foot1, (246, 244, 238, 255), tracking=3.5, align="left", valign="middle")
    draw_tracked_text(d, (sw * 0.065, sh * 0.948), "Weekend Coastal Shuttle from Embarcadero Plaza   •   Open Sunrise to Sunset", foot2, (206, 216, 228, 245), tracking=1.2, align="left", valign="middle")

    base.alpha_composite(ov.resize((w, h), Image.Resampling.LANCZOS))
    return apply_backlit_finish(base, seed=400, edge_falloff=0.15, tube_bands=3, tube_contrast=0.025, grain_amp=3, gasket_px=12, gasket_alpha=155)


def build_poster1() -> Image.Image:
    """poster1: San Francisco Victorian Conservatory of Flowers (plate1)."""
    base = load_photo_plate(1)
    w, h = base.size

    # Gentle deep cobalt vignette at top sky + lush dark botanical-green scrim at bottom
    base.alpha_composite(make_vertical_scrim((w, h), 0.0, 0.25, (8, 36, 82), 145, 0, power=1.45))
    base.alpha_composite(make_vertical_scrim((w, h), 0.77, 1.0, (8, 24, 15), 0, 244, power=1.22))

    ov = Image.new("RGBA", (w * 2, h * 2), (0, 0, 0, 0))
    sw, sh = ov.size
    d = ImageDraw.Draw(ov)

    kicker_f = get_font("editorial_demi", 40)
    title1_f = get_font("serif_bold", 148)
    title2_f = get_font("serif_italic", 96)

    draw_text_with_soft_shadow(
        ov, (sw * 0.5, sh * 0.044), "GOLDEN GATE PARK  •  SAN FRANCISCO",
        kicker_f, (238, 212, 140, 255), tracking=11.0, align="center", valign="middle",
        shadow_color=(4, 16, 40, 120), shadow_offset=(0, 4), shadow_blur=10,
    )
    draw_text_with_soft_shadow(
        ov, (sw * 0.5, sh * 0.112), "CONSERVATORY",
        title1_f, (250, 248, 242, 255), tracking=12.0, align="center", valign="middle",
        shadow_color=(4, 18, 46, 150), shadow_offset=(0, 6), shadow_blur=14,
    )
    draw_text_with_soft_shadow(
        ov, (sw * 0.5, sh * 0.175), "of  Flowers",
        title2_f, (246, 236, 206, 255), tracking=6.0, align="center", valign="middle",
        shadow_color=(4, 18, 46, 145), shadow_offset=(0, 5), shadow_blur=12,
    )

    # Bottom crisp botanical exhibition footer
    d = ImageDraw.Draw(ov)
    d.rectangle((int(sw * 0.065), int(sh * 0.870), int(sw * 0.935), int(sh * 0.874)), fill=(238, 198, 92, 230))
    f1 = get_font("editorial_bold", 54)
    f2 = get_font("editorial_reg", 42)
    draw_tracked_text(d, (sw * 0.5, sh * 0.908), "SPRING BLOOMS & TROPICAL PAVILION", f1, (248, 246, 238, 255), tracking=5.0, align="center", valign="middle")
    draw_tracked_text(d, (sw * 0.5, sh * 0.948), "Open Tue–Sun 10 AM – 4:30 PM   •   Direct via Muni N Judah", f2, (206, 224, 210, 245), tracking=1.5, align="center", valign="middle")

    base.alpha_composite(ov.resize((w, h), Image.Resampling.LANCZOS))
    return apply_backlit_finish(base, seed=401, edge_falloff=0.15, tube_bands=3, tube_contrast=0.025, grain_amp=3, gasket_px=12, gasket_alpha=155)


def build_poster2() -> Image.Image:
    """poster2: San Francisco Bay Waterfront & Commuter Ferry (plate2)."""
    base = load_photo_plate(2)
    w, h = base.size

    # Top-left clean sky remains airy (Ferry Building spire rises at x=66%); deep maritime teal scrim at bottom water
    base.alpha_composite(make_vertical_scrim((w, h), 0.74, 1.0, (7, 24, 38), 0, 236, power=1.3))

    ov = Image.new("RGBA", (w * 2, h * 2), (0, 0, 0, 0))
    sw, sh = ov.size
    d = ImageDraw.Draw(ov)

    # Left-aligned bold modern maritime typography cleanly in the open sky left of the clock tower!
    kicker_f = get_font("sans_bold", 42)
    h1_f = get_font("editorial_heavy", 156)
    h2_f = get_font("editorial_demi", 112)
    sub_f = get_font("editorial_med", 42)

    lx = int(round(sw * 0.062))
    d.rectangle((lx, int(sh * 0.044), lx + 124, int(sh * 0.052)), fill=(224, 114, 42, 255))
    draw_tracked_text(d, (lx, sh * 0.072), "EMBARCADERO WATERFRONT", kicker_f, (24, 54, 82, 245), tracking=7.5, align="left", valign="middle")
    draw_tracked_text(d, (lx - 4, sh * 0.132), "BAY FERRY", h1_f, (12, 32, 54, 255), tracking=4.0, align="left", valign="middle")
    draw_tracked_text(d, (lx, sh * 0.198), "CROSSINGS", h2_f, (28, 72, 104, 245), tracking=9.0, align="left", valign="middle")

    # Bottom crisp route pills & terminal info over deep teal bay water
    pill_y = int(round(sh * 0.858))
    routes = ["OAKLAND", "ALAMEDA", "SAUSALITO", "VALLEJO"]
    pf = get_font("sans_bold", 38)
    px = lx
    for rname in routes:
        tw, _, _, _ = measure_tracked(pf, rname, tracking=4.0)
        pw = int(tw + 52)
        d.rounded_rectangle((px, pill_y - 34, px + pw, pill_y + 34), radius=34, fill=(14, 128, 158, 230), outline=(146, 222, 240, 210), width=3)
        draw_tracked_text(d, (px + pw * 0.5, pill_y), rname, pf, (246, 250, 252, 255), tracking=4.0, align="center", valign="middle")
        px += pw + 24

    f1 = get_font("editorial_bold", 54)
    f2 = get_font("editorial_reg", 42)
    draw_tracked_text(d, (lx, sh * 0.916), "SCENIC COMMUTER & WEEKEND SERVICE", f1, (246, 248, 250, 255), tracking=3.5, align="left", valign="middle")
    draw_tracked_text(d, (lx, sh * 0.954), "Walk 2 Minutes East from Embarcadero Station  •  Ferry Terminal Gate B", f2, (186, 218, 232, 245), tracking=1.0, align="left", valign="middle")

    base.alpha_composite(ov.resize((w, h), Image.Resampling.LANCZOS))
    return apply_backlit_finish(base, seed=402, edge_falloff=0.15, tube_bands=3, tube_contrast=0.025, grain_amp=3, gasket_px=12, gasket_alpha=155)


def build_poster3() -> Image.Image:
    """poster3: San Francisco Civic Symphony Concert Series (plate3)."""
    base = load_photo_plate(3)
    w, h = base.size

    # Moody espresso-gold luxury top & bottom scrims preserving gleaming cello & French horns
    base.alpha_composite(make_vertical_scrim((w, h), 0.0, 0.30, (12, 8, 5), 185, 0, power=1.55))
    base.alpha_composite(make_vertical_scrim((w, h), 0.80, 1.0, (10, 7, 4), 0, 232, power=1.4))

    ov = Image.new("RGBA", (w * 2, h * 2), (0, 0, 0, 0))
    sw, sh = ov.size
    d = ImageDraw.Draw(ov)

    kicker_f = get_font("editorial_med", 42)
    title_f = get_font("serif_semi", 156)
    sub_f = get_font("serif_italic", 66)

    draw_text_with_soft_shadow(
        ov, (sw * 0.5, sh * 0.056), "SAN FRANCISCO",
        kicker_f, (226, 188, 114, 255), tracking=18.0, align="center", valign="middle",
        shadow_color=(0, 0, 0, 160), shadow_offset=(0, 4), shadow_blur=10,
    )
    draw_text_with_soft_shadow(
        ov, (sw * 0.5, sh * 0.128), "CIVIC SYMPHONY",
        title_f, (248, 243, 232, 255), tracking=10.0, align="center", valign="middle",
        shadow_color=(0, 0, 0, 180), shadow_offset=(0, 6), shadow_blur=14,
    )
    d = ImageDraw.Draw(ov)
    d.rectangle((int(sw * 0.30), int(sh * 0.172), int(sw * 0.70), int(sh * 0.176)), fill=(214, 172, 92, 235))
    draw_text_with_soft_shadow(
        ov, (sw * 0.5, sh * 0.210), "Autumn — Winter Concert Season",
        sub_f, (234, 214, 172, 255), tracking=3.5, align="center", valign="middle",
        shadow_color=(0, 0, 0, 150), shadow_offset=(0, 4), shadow_blur=10,
    )

    # Bottom crisp concert-hall footer
    d = ImageDraw.Draw(ov)
    d.rectangle((int(sw * 0.08), int(sh * 0.878), int(sw * 0.92), int(sh * 0.881)), fill=(198, 158, 86, 200))
    f1 = get_font("editorial_demi", 50)
    f2 = get_font("editorial_reg", 40)
    draw_tracked_text(d, (sw * 0.5, sh * 0.916), "DAVIES CONCERT HALL   •   CIVIC CENTER", f1, (246, 240, 228, 255), tracking=6.5, align="center", valign="middle")
    draw_tracked_text(d, (sw * 0.5, sh * 0.952), "Three Stops West on Market St Subway   •   Evening & Matinee Performances", f2, (206, 192, 168, 240), tracking=1.5, align="center", valign="middle")

    base.alpha_composite(ov.resize((w, h), Image.Resampling.LANCZOS))
    return apply_backlit_finish(base, seed=403, edge_falloff=0.14, tube_bands=3, tube_contrast=0.022, grain_amp=3, gasket_px=12, gasket_alpha=160)


def build_poster4() -> Image.Image:
    """poster4: Historic Wooden Tall Ships & Maritime Harbor (plate4).
    Museum exhibition gallery-band layout leaving 80% unobstructed tall-ship photography!"""
    base = load_photo_plate(4)
    w, h = base.size

    # Classic crisp museum poster: full unobstructed sky/masts/ship, rich navy exhibition footer band at bottom 20%
    base.alpha_composite(make_vertical_scrim((w, h), 0.72, 0.84, (11, 22, 36), 0, 235, power=1.3))
    d0 = ImageDraw.Draw(base)
    d0.rectangle((0, int(round(h * 0.825)), w, h), fill=(11, 22, 36, 246))

    ov = Image.new("RGBA", (w * 2, h * 2), (0, 0, 0, 0))
    sw, sh = ov.size
    d = ImageDraw.Draw(ov)

    # Top-left restrained museum tag in open clear sky (dynamically measured width!)
    tag_f = get_font("editorial_bold", 34)
    tag_txt = "OPEN DAILY  •  10 AM – 5 PM"
    tw_tag, _, _, _ = measure_tracked(tag_f, tag_txt, tracking=3.2)
    tx0 = 112
    tx1 = int(round(tx0 + tw_tag + 76))
    d.rounded_rectangle((tx0, 108, tx1, 184), radius=12, fill=(14, 30, 48, 212), outline=(222, 184, 112, 230), width=3)
    draw_tracked_text(d, ((tx0 + tx1) * 0.5, 146), tag_txt, tag_f, (246, 244, 236, 255), tracking=3.2, align="center", valign="middle")

    # Clean museum typography inside lower navy exhibition band
    band_y = int(round(sh * 0.825))
    d.rectangle((0, band_y, sw, band_y + 10), fill=(214, 168, 84, 255))

    title_f = get_font("humanist_bold", 132)
    sub_f = get_font("editorial_med", 48)
    info_f = get_font("editorial_reg", 40)

    lx = int(round(sw * 0.065))
    draw_tracked_text(d, (lx, sh * 0.875), "MARITIME HARBOR", title_f, (248, 246, 240, 255), tracking=9.0, align="left", valign="middle")
    draw_tracked_text(d, (lx + 4, sh * 0.922), "HISTORIC TALL SHIPS & BAY HERITAGE COLLECTION", sub_f, (226, 188, 114, 255), tracking=5.0, align="left", valign="middle")
    draw_tracked_text(d, (lx + 4, sh * 0.958), "Aquatic Cove & Hyde Street Pier   •   Direct via Historic F Market Streetcar", info_f, (192, 208, 224, 242), tracking=1.2, align="left", valign="middle")

    base.alpha_composite(ov.resize((w, h), Image.Resampling.LANCZOS))
    return apply_backlit_finish(base, seed=404, edge_falloff=0.15, tube_bands=3, tube_contrast=0.025, grain_amp=3, gasket_px=12, gasket_alpha=155)


def build_poster5() -> Image.Image:
    """poster5: California Coastal Redwoods & Botanical Sanctuary (plate5)."""
    base = load_photo_plate(5)
    w, h = base.size

    # Smooth deep cedar-forest top & bottom scrims letting golden sunbeams pierce the center
    base.alpha_composite(make_vertical_scrim((w, h), 0.0, 0.32, (8, 20, 12), 205, 0, power=1.38))
    base.alpha_composite(make_vertical_scrim((w, h), 0.77, 1.0, (8, 18, 11), 0, 242, power=1.25))

    ov = Image.new("RGBA", (w * 2, h * 2), (0, 0, 0, 0))
    sw, sh = ov.size

    kicker_f = get_font("editorial_med", 40)
    title1_f = get_font("humanist_bold", 156)
    title2_f = get_font("editorial_demi", 74)

    draw_text_with_soft_shadow(
        ov, (sw * 0.5, sh * 0.052), "BAY AREA BOTANICAL & COASTAL WOODLANDS",
        kicker_f, (214, 228, 198, 255), tracking=10.0, align="center", valign="middle",
        shadow_color=(4, 14, 8, 160), shadow_offset=(0, 4), shadow_blur=10,
    )
    draw_text_with_soft_shadow(
        ov, (sw * 0.5, sh * 0.122), "REDWOOD",
        title1_f, (248, 246, 238, 255), tracking=16.0, align="center", valign="middle",
        shadow_color=(4, 14, 8, 175), shadow_offset=(0, 6), shadow_blur=14,
    )
    draw_text_with_soft_shadow(
        ov, (sw * 0.5, sh * 0.184), "SANCTUARY",
        title2_f, (244, 224, 158, 255), tracking=22.0, align="center", valign="middle",
        shadow_color=(3, 12, 6, 215), shadow_offset=(0, 6), shadow_blur=16,
    )

    d = ImageDraw.Draw(ov)
    d.rectangle((int(sw * 0.07), int(sh * 0.874), int(sw * 0.93), int(sh * 0.878)), fill=(166, 206, 134, 225))
    f1 = get_font("editorial_bold", 54)
    f2 = get_font("editorial_reg", 41)
    draw_tracked_text(d, (sw * 0.5, sh * 0.912), "ANCIENT GROVES & NATIVE FERN TRAILS", f1, (246, 246, 238, 255), tracking=5.0, align="center", valign="middle")
    draw_tracked_text(d, (sw * 0.5, sh * 0.950), "Guided Naturalist Walks Every Saturday   •   Transit Accessible", f2, (198, 218, 196, 245), tracking=1.2, align="center", valign="middle")

    base.alpha_composite(ov.resize((w, h), Image.Resampling.LANCZOS))
    return apply_backlit_finish(base, seed=405, edge_falloff=0.15, tube_bands=3, tube_contrast=0.025, grain_amp=3, gasket_px=12, gasket_alpha=155)


# --------------------------------------------------------------------------- poster6: 1:1 SF Bay Area Rail & Muni Metro System Map

def draw_smooth_route(
    draw: ImageDraw.ImageDraw,
    pts: Sequence[Tuple[float, float]],
    color: Tuple[int, int, int],
    width: int,
) -> None:
    """Draw a crisp rounded transit trunk line with clean circular corner joins."""
    if len(pts) < 2:
        return
    r = width * 0.5
    for i in range(len(pts) - 1):
        draw.line((pts[i], pts[i + 1]), fill=color + (255,), width=width)
    for px, py in pts:
        draw.ellipse((px - r, py - r, px + r, py + r), fill=color + (255,))


def build_poster6_system_map() -> Image.Image:
    """poster6: Ultra-crisp 1:1 San Francisco Bay Area Regional Rail & Muni Metro
    System Map poster with Embarcadero 'YOU ARE HERE' callout and authentic transit legend."""
    sw, sh = PORTRAIT_SIZE[0] * 2, PORTRAIT_SIZE[1] * 2  # 2048 x 3072
    img = Image.new("RGBA", (sw, sh), (242, 240, 234, 255))
    d = ImageDraw.Draw(img)

    # 1. Top sleek transit header banner
    hdr_h = 260
    d.rectangle((0, 0, sw, hdr_h), fill=(16, 28, 46, 255))
    d.rectangle((0, hdr_h, sw, hdr_h + 14), fill=(0, 152, 218, 255))
    hf1 = get_font("sans_bold", 84)
    hf2 = get_font("sans_med", 42)
    draw_tracked_text(d, (88, 96), "BAY AREA RAIL & SF METRO", hf1, (246, 248, 250, 255), tracking=3.5, align="left", valign="middle")
    draw_tracked_text(d, (92, 184), "REGIONAL TRANSIT NETWORK   •   EMBARCADERO CORRIDOR", hf2, (158, 206, 234, 255), tracking=5.0, align="left", valign="middle")
    # Right header pill badge
    d.rounded_rectangle((sw - 410, 74, sw - 80, 186), radius=18, fill=(0, 152, 218, 255))
    draw_tracked_text(d, (sw - 245, 130), "SYSTEM MAP", get_font("sans_bold", 42), (248, 250, 252, 255), tracking=4.0, align="center", valign="middle")

    # 2. Stylized geographic Bay Area map canvas (y = 274 .. 2410)
    map_y0, map_y1 = hdr_h + 14, 2415
    # Water background (Pacific Ocean & San Francisco Bay)
    d.rectangle((0, map_y0, sw, map_y1), fill=(202, 222, 236, 255))

    # Subtle cartographic water gridlines
    for gx in range(160, sw, 220):
        d.line((gx, map_y0, gx, map_y1), fill=(190, 212, 228, 255), width=2)
    for gy in range(map_y0 + 160, map_y1, 220):
        d.line((0, gy, sw, gy), fill=(190, 212, 228, 255), width=2)

    land = (242, 239, 231, 255)
    shore = (168, 192, 208, 255)

    # Marin Headlands (top-left)
    marin = [(0, map_y0), (960, map_y0), (960, 560), (770, 760), (540, 815), (320, 790), (0, 680)]
    d.polygon(marin, fill=land, outline=shore)

    # San Francisco Peninsula & South Bay west shore (left / lower-left)
    sf_pen = [
        (0, 1020), (340, 960), (620, 915), (860, 965), (965, 1110),
        (985, 1340), (955, 1620), (995, 1840), (1140, 2060),
        (1240, map_y1), (0, map_y1),
    ]
    d.polygon(sf_pen, fill=land, outline=shore)

    # East Bay landmass (right side: Richmond, Berkeley, Oakland, Alameda, Fremont/Berryessa, Contra Costa)
    east_bay = [
        (1240, map_y0), (sw, map_y0), (sw, map_y1), (1540, map_y1),
        (1490, 2120), (1415, 1820), (1325, 1520), (1295, 1280),
        (1250, 1060), (1215, 840), (1180, 620), (1215, 420),
    ]
    d.polygon(east_bay, fill=land, outline=shore)

    # Treasure Island / Yerba Buena Island in center of SF Bay
    ti = [(1065, 1030), (1135, 1030), (1145, 1125), (1080, 1140), (1055, 1085)]
    d.polygon(ti, fill=land, outline=shore)

    # Golden Gate Park green belt in west SF
    d.rounded_rectangle((175, 1220, 545, 1272), radius=14, fill=(208, 228, 198, 255))

    # Subtle italic cartographic water labels (clear of all route lines)
    wf = get_font("serif_italic", 40)
    draw_tracked_text(d, (1240, 1495), "SAN FRANCISCO", wf, (116, 152, 178, 255), tracking=5.5, align="center", valign="middle")
    draw_tracked_text(d, (1240, 1544), "BAY", wf, (116, 152, 178, 255), tracking=12.0, align="center", valign="middle")
    draw_tracked_text(d, (150, 880), "PACIFIC", get_font("serif_italic", 36), (116, 152, 178, 255), tracking=8.0, align="center", valign="middle")
    draw_tracked_text(d, (150, 922), "OCEAN", get_font("serif_italic", 36), (116, 152, 178, 255), tracking=8.0, align="center", valign="middle")

    # 3. Muni Metro Light Rail lines (SF west & south branches converging into Market St Subway)
    # Colors match official SFMTA palette
    c_j = (232, 138, 0)
    c_k = (82, 158, 198)
    c_l = (146, 62, 142)
    c_m = (0, 136, 82)
    c_n = (0, 84, 158)
    c_t = (206, 30, 40)

    # N Judah (Ocean Beach along GG Park into Market St -> Embarcadero -> Caltrain)
    draw_smooth_route(d, [(175, 1295), (560, 1295), (675, 1295), (852, 1118), (940, 1118), (940, 1310)], c_n, 16)
    # L Taraval (SF Zoo -> West Portal -> Market St -> Embarcadero)
    draw_smooth_route(d, [(175, 1545), (495, 1545), (575, 1465), (710, 1330), (866, 1134), (924, 1134)], c_l, 16)
    # M Ocean View (San Jose & Geneva -> Balboa Park -> West Portal -> Market St)
    draw_smooth_route(d, [(355, 1795), (495, 1655), (510, 1545), (590, 1465), (726, 1330), (880, 1148)], c_m, 16)
    # K Ingleside (Balboa Park -> West Portal -> Market St)
    draw_smooth_route(d, [(678, 1855), (550, 1725), (550, 1595), (605, 1480), (740, 1345), (894, 1162)], c_k, 16)
    # J Church (Balboa Park -> Church St -> Market St)
    draw_smooth_route(d, [(690, 1855), (640, 1740), (640, 1410), (755, 1345)], c_j, 16)
    # T Third St (Chinatown -> Union Sq -> Caltrain -> Sunnydale along eastern bayshore)
    draw_smooth_route(d, [(810, 1045), (810, 1235), (1034, 1375), (1034, 1765)], c_t, 16)

    # 4. Regional Rail (BART) 5 parallel trunk color ribbons!
    c_yel = (242, 194, 24)   # Antioch - SFO / Millbrae
    c_red = (218, 42, 46)    # Richmond - Millbrae
    c_blu = (0, 142, 206)    # Dublin/Pleasanton - Daly City
    c_grn = (48, 164, 72)    # Berryessa - Daly City
    c_org = (234, 122, 24)   # Richmond - Berryessa (East Bay)

    # Transbay Tube visual casing across SF Bay
    d.line(((922, 1165), (1345, 1165)), fill=(166, 194, 214, 255), width=92)
    draw_tracked_text(d, (1134, 1235), "TRANSBAY TUBE", get_font("sans_bold", 28), (74, 104, 128, 255), tracking=5.0, align="center", valign="middle")

    # Yellow Line: Antioch -> Concord -> MacArthur -> 12th St -> West Oakland -> Embarcadero -> Market St -> Mission -> Daly City -> SFO -> Millbrae
    draw_smooth_route(
        d,
        [
            (1910, 480), (1650, 480), (1560, 620), (1560, 880), (1440, 1000), (1440, 1138),
            (922, 1138), (720, 1340), (720, 1780), (620, 1880), (620, 2030), (880, 2240), (1055, 2325),
        ],
        c_yel,
        20,
    )
    # Red Line: Richmond -> Berkeley -> MacArthur -> 12th St -> West Oakland -> Embarcadero -> Market St -> Daly City -> Millbrae
    draw_smooth_route(
        d,
        [
            (1345, 420), (1345, 760), (1418, 860), (1418, 1160),
            (932, 1160), (742, 1350), (742, 1790), (642, 1890), (642, 2018), (900, 2225), (1065, 2305),
        ],
        c_red,
        20,
    )
    # Blue Line: Dublin/Pleasanton -> Castro Valley -> Bay Fair -> Lake Merritt -> West Oakland -> Embarcadero -> Daly City
    draw_smooth_route(
        d,
        [
            (1910, 1690), (1650, 1690), (1540, 1580), (1440, 1360), (1440, 1182),
            (942, 1182), (764, 1360), (764, 1800), (664, 1900), (664, 2005),
        ],
        c_blu,
        20,
    )
    # Green Line: Berryessa -> Fremont -> Bay Fair -> Lake Merritt -> West Oakland -> Embarcadero -> Daly City
    draw_smooth_route(
        d,
        [
            (1775, 2310), (1675, 2050), (1518, 1600), (1418, 1370), (1418, 1204),
            (952, 1204), (786, 1370), (786, 1810), (686, 1910), (686, 1995),
        ],
        c_grn,
        20,
    )
    # Orange Line: Richmond -> Berkeley -> MacArthur -> Lake Merritt -> Fremont -> Berryessa
    draw_smooth_route(
        d,
        [
            (1367, 420), (1367, 750), (1462, 855), (1462, 1355), (1562, 1575), (1700, 2040), (1798, 2300),
        ],
        c_org,
        20,
    )

    # 5. Crisp station dots & non-overlapping labels
    st_font = get_font("sans_bold", 30)
    st_small = get_font("sans_med", 27)

    def station_dot(x: float, y: float, label: str, dx: float, dy: float, align: str = "left", major: bool = False, bold_bg: bool = False):
        r = 16 if major else 11
        d.ellipse((x - r - 4, y - r - 4, x + r + 4, y + r + 4), fill=(18, 24, 34, 255))
        d.ellipse((x - r, y - r, x + r, y + r), fill=(250, 250, 248, 255))
        f = st_font if major else st_small
        tx, ty = x + dx, y + dy
        if bold_bg:
            tw, th, _, _ = measure_tracked(f, label, tracking=1.0)
            bx0 = tx - (tw if align == "right" else tw * 0.5 if align == "center" else 0) - 10
            d.rounded_rectangle((bx0, ty - th * 0.65, bx0 + tw + 20, ty + th * 0.65), radius=8, fill=(246, 244, 238, 230))
        draw_tracked_text(d, (tx, ty), label, f, (18, 26, 38, 255), tracking=0.8, align=align, valign="middle")

    # Market Street & SF Peninsula Stations
    station_dot(878, 1215, "Montgomery St", -30, -24, align="right", bold_bg=True)
    station_dot(826, 1268, "Powell St", -28, -22, align="right", bold_bg=True)
    station_dot(768, 1330, "Civic Center", -32, -24, align="right", major=True, bold_bg=True)
    station_dot(753, 1485, "16th St Mission", 48, 0, align="left")
    station_dot(753, 1590, "24th St Mission", 48, 0, align="left")
    station_dot(753, 1705, "Glen Park", 48, 0, align="left")
    station_dot(690, 1855, "Balboa Park", 52, 12, align="left", major=True)
    station_dot(654, 2005, "Daly City", -34, 0, align="right", major=True)
    station_dot(888, 2232, "SFO Airport", -32, 18, align="right", major=True)
    station_dot(1060, 2315, "Millbrae", 30, 0, align="left", major=True)

    # Muni West / South Terminals
    station_dot(175, 1295, "Ocean Beach (N)", 0, -34, align="left")
    station_dot(175, 1545, "SF Zoo (L)", 0, -34, align="left")
    station_dot(355, 1795, "Ocean View (M)", -10, 34, align="center")
    station_dot(1034, 1765, "Sunnydale (T)", 24, 0, align="left")

    # East Bay Stations
    station_dot(1355, 420, "Richmond", 32, 0, align="left", major=True)
    station_dot(1355, 650, "Downtown Berkeley", 34, 0, align="left")
    station_dot(1440, 865, "MacArthur", -32, 0, align="right", major=True)
    station_dot(1440, 1020, "12th St Oakland", 42, 0, align="left", major=True)
    station_dot(1335, 1171, "West Oakland", -16, -68, align="center", major=True, bold_bg=True)
    station_dot(1440, 1360, "Lake Merritt", -38, 8, align="right")
    station_dot(1540, 1580, "Bay Fair", -36, 12, align="right", major=True)
    station_dot(1910, 480, "Antioch", -12, -38, align="right", major=True)
    station_dot(1650, 480, "Concord", 0, -38, align="center")
    station_dot(1910, 1690, "Dublin / Pleasanton", -10, -40, align="right", major=True)
    station_dot(1685, 2045, "Fremont", 42, 0, align="left")
    station_dot(1786, 2305, "Berryessa / N. San Jose", -36, 0, align="right", major=True)

    # 6. Highlighted EMBARCADERO "YOU ARE HERE" hero marker + callout pill!
    ex, ey = 936, 1168
    d.ellipse((ex - 36, ey - 36, ex + 36, ey + 36), fill=(214, 34, 38, 255), outline=(255, 255, 255, 255), width=8)
    d.ellipse((ex - 14, ey - 14, ex + 14, ey + 14), fill=(255, 255, 255, 255))
    # Callout banner above Embarcadero pointing straight to the station pin
    cbx0, cby0, cbx1, cby1 = 625, 895, 1055, 1042
    d.polygon([(925, 1042), (962, 1042), (ex, ey - 40)], fill=(208, 32, 36, 255))
    d.rounded_rectangle((cbx0, cby0, cbx1, cby1), radius=18, fill=(208, 32, 36, 255), outline=(255, 255, 255, 255), width=6)
    draw_tracked_text(d, ((cbx0 + cbx1) * 0.5, cby0 + 44), "YOU ARE HERE", get_font("sans_bold", 34), (255, 236, 182, 255), tracking=6.0, align="center", valign="middle")
    draw_tracked_text(d, ((cbx0 + cbx1) * 0.5, cby0 + 102), "EMBARCADERO", get_font("sans_bold", 46), (255, 255, 255, 255), tracking=3.5, align="center", valign="middle")

    # 7. Crisp Swiss bottom Legend & Service Key panel (y = 2415 .. 3072)
    d.rectangle((0, map_y1, sw, sh), fill=(246, 245, 240, 255))
    d.rectangle((0, map_y1, sw, map_y1 + 8), fill=(16, 28, 46, 255))

    leg_hdr = get_font("sans_bold", 38)
    leg_txt = get_font("sans_med", 31)
    # Left column: Regional Rail (BART) lines
    lx = 86
    draw_tracked_text(d, (lx, map_y1 + 66), "REGIONAL RAIL LINES (LEVEL -3)", leg_hdr, (16, 28, 46, 255), tracking=3.0, align="left", valign="middle")
    rail_items = [
        (c_yel, "Antioch  —  SF / SFO Airport / Millbrae"),
        (c_red, "Richmond  —  SF / Millbrae"),
        (c_blu, "Dublin / Pleasanton  —  SF / Daly City"),
        (c_grn, "Berryessa / N. San Jose  —  SF / Daly City"),
        (c_org, "Richmond  —  Oakland / Berryessa (East Bay)"),
    ]
    for i, (col, desc) in enumerate(rail_items):
        ry = map_y1 + 138 + i * 74
        d.rounded_rectangle((lx, ry - 15, lx + 78, ry + 15), radius=15, fill=col + (255,))
        draw_tracked_text(d, (lx + 102, ry), desc, leg_txt, (32, 42, 56, 255), tracking=0.5, align="left", valign="middle")

    # Vertical separator
    d.rectangle((1085, map_y1 + 42, 1089, sh - 96), fill=(208, 212, 218, 255))

    # Right column: SF Muni Metro Light Rail lines
    rx = 1140
    draw_tracked_text(d, (rx, map_y1 + 66), "SF MUNI METRO (LEVEL -2)", leg_hdr, (16, 28, 46, 255), tracking=3.0, align="left", valign="middle")
    muni_items = [
        ("J", c_j, "Church  —  Balboa Park"),
        ("K", c_k, "Ingleside  —  Balboa Park"),
        ("L", c_l, "Taraval  —  SF Zoo"),
        ("M", c_m, "Ocean View  —  San Jose / Geneva"),
        ("N", c_n, "Judah  —  Ocean Beach"),
        ("T", c_t, "Third St  —  Sunnydale / Chinatown"),
    ]
    for i, (code, col, desc) in enumerate(muni_items):
        ry = map_y1 + 136 + i * 62
        draw_muni_bullet(d, rx + 24, ry, 24, code, col, ring_w=3)
        draw_tracked_text(d, (rx + 68, ry), desc, leg_txt, (32, 42, 56, 255), tracking=0.5, align="left", valign="middle")

    # Bottom footer strip
    d.rectangle((0, sh - 78, sw, sh), fill=(16, 28, 46, 255))
    draw_tracked_text(
        d,
        (sw * 0.5, sh - 39),
        "FREE TRANSFER ACCESSIBLE ELEVATORS AT ALL STATIONS   •   BAY AREA TRANSIT INFORMATION",
        get_font("sans_med", 30),
        (196, 216, 234, 255),
        tracking=4.0,
        align="center",
        valign="middle",
    )

    out = img.resize(PORTRAIT_SIZE, Image.Resampling.LANCZOS)
    return apply_backlit_finish(out, seed=406, edge_falloff=0.14, tube_bands=3, tube_contrast=0.025, grain_amp=3, gasket_px=12, gasket_alpha=155)


# --------------------------------------------------------------------------- poster7: Embarcadero Station Directory & Tap-to-Ride Guide

def build_poster7_rider_guide() -> Image.Image:
    """poster7: Authentic SF Transit Station Directory & Contactless Tap-to-Ride Fare Guide."""
    sw, sh = PORTRAIT_SIZE[0] * 2, PORTRAIT_SIZE[1] * 2  # 2048 x 3072
    img = Image.new("RGBA", (sw, sh), (244, 245, 242, 255))
    d = ImageDraw.Draw(img)

    # 1. Top deep-navy & cyan transit header
    hdr_h = 350
    d.rectangle((0, 0, sw, hdr_h), fill=(14, 28, 48, 255))
    d.rectangle((0, hdr_h, sw, hdr_h + 18), fill=(0, 154, 218, 255))
    draw_tracked_text(d, (92, 92), "SAN FRANCISCO TRANSIT  •  RIDER GUIDE", get_font("sans_bold", 40), (120, 206, 244, 255), tracking=7.5, align="left", valign="middle")
    draw_tracked_text(d, (88, 198), "EMBARCADERO STATION", get_font("sans_bold", 104), (248, 250, 252, 255), tracking=3.0, align="left", valign="middle")
    draw_tracked_text(d, (92, 288), "LEVEL DIRECTORY   •   TAP TO RIDE   •   FARES & TRANSFERS", get_font("sans_med", 40), (194, 214, 232, 255), tracking=4.5, align="left", valign="middle")

    # 2. Section 1 — 3-Level Station Architectural Cutaway Directory
    sec1_y = 430
    draw_tracked_text(d, (92, sec1_y), "STATION LEVEL DIRECTORY", get_font("sans_bold", 50), (14, 28, 48, 255), tracking=4.5, align="left", valign="middle")
    d.rectangle((92, sec1_y + 42, sw - 92, sec1_y + 48), fill=(0, 154, 218, 255))

    levels_info = [
        ("LEVEL -1", "CONCOURSE", (28, 54, 86), "Faregates, Ticket Machines, Station Agent Booth", "Street Exits: Market St, Drumm St, Ferry Building & Cable Car", None),
        ("LEVEL -2", "MUNI METRO", (190, 32, 46), "SF Light Rail Subway — Inbound & Outbound Platforms", "Frequent City Metro Service Every 3–6 Minutes", "muni"),
        ("LEVEL -3", "REGIONAL RAIL", (0, 134, 196), "East Bay, SFO Airport, Millbrae & Daly City Platforms", "Direct Transbay Tube & Peninsula Express Service", "rail"),
    ]
    cy = sec1_y + 84
    for badge, title, col, desc1, desc2, icons in levels_info:
        card_h = 285
        d.rounded_rectangle((92, cy, sw - 92, cy + card_h), radius=24, fill=(255, 255, 255, 255), outline=(212, 218, 226, 255), width=4)
        # Left colored level slab
        d.rounded_rectangle((92, cy, 430, cy + card_h), radius=24, fill=col + (255,))
        d.rectangle((390, cy, 430, cy + card_h), fill=col + (255,))
        draw_tracked_text(d, (261, cy + 102), badge, get_font("din_bold", 64), (248, 250, 252, 255), tracking=3.0, align="center", valign="middle")
        draw_tracked_text(d, (261, cy + 188), title, get_font("sans_bold", 34), (222, 238, 250, 255), tracking=3.5, align="center", valign="middle")

        draw_tracked_text(d, (478, cy + 72), desc1, get_font("sans_bold", 44), (18, 28, 42, 255), tracking=0.5, align="left", valign="middle")
        draw_tracked_text(d, (478, cy + 136), desc2, get_font("sans_reg", 36), (72, 86, 104, 255), tracking=0.5, align="left", valign="middle")

        if icons == "muni":
            bullets = [("J", (232, 138, 0)), ("K", (82, 158, 198)), ("L", (146, 62, 142)), ("M", (0, 136, 82)), ("N", (0, 84, 158)), ("T", (206, 30, 40))]
            for bi, (code, bc) in enumerate(bullets):
                draw_muni_bullet(d, 512 + bi * 86, cy + 220, 30, code, bc, ring_w=4)
        elif icons == "rail":
            bars = [("YELLOW", (242, 194, 24), (24, 28, 34)), ("BLUE", (0, 142, 206), (250, 250, 250)), ("GREEN", (48, 164, 72), (250, 250, 250)), ("RED", (218, 42, 46), (250, 250, 250))]
            bx = 478
            for lbl, bc, tc in bars:
                d.rounded_rectangle((bx, cy + 190, bx + 188, cy + 248), radius=14, fill=bc + (255,))
                draw_tracked_text(d, (bx + 94, cy + 219), lbl, get_font("sans_bold", 30), tc + (255,), tracking=3.0, align="center", valign="middle")
                bx += 208
        else:
            # Concourse service tags
            tags = ["TICKETS", "FAREGATES", "ELEVATORS", "MARKET ST"]
            bx = 478
            for tag in tags:
                d.rounded_rectangle((bx, cy + 190, bx + 225, cy + 246), radius=14, fill=(232, 238, 244, 255), outline=(182, 194, 208, 255), width=3)
                draw_tracked_text(d, (bx + 112.5, cy + 218), tag, get_font("sans_bold", 28), (32, 48, 70, 255), tracking=3.0, align="center", valign="middle")
                bx += 245
        cy += card_h + 36

    # 3. Section 2 — TAP TO RIDE Contactless Fare Card Panel (y = 1495 .. 2265)
    sec2_y = 1510
    d.rounded_rectangle((92, sec2_y, sw - 92, sec2_y + 730), radius=30, fill=(16, 36, 62, 255))
    draw_tracked_text(d, (156, sec2_y + 82), "TAP TO RIDE   •   ONE PASS FOR BAY TRANSIT", get_font("sans_bold", 50), (248, 250, 252, 255), tracking=3.5, align="left", valign="middle")
    d.rectangle((156, sec2_y + 126, sw - 156, sec2_y + 132), fill=(0, 174, 232, 255))

    # Left: Realistic original sleek Bay Transit contactless smart card graphic
    cx0, cy0, cx1, cy1 = 160, sec2_y + 196, 865, sec2_y + 628
    # Soft card shadow
    d.rounded_rectangle((cx0 + 16, cy0 + 20, cx1 + 16, cy1 + 20), radius=34, fill=(6, 14, 26, 170))
    # Card base (deep teal-cyan gradient)
    card_bg = Image.new("RGBA", (cx1 - cx0, cy1 - cy0), (0, 114, 168, 255))
    cd = ImageDraw.Draw(card_bg)
    # Stylized wave ribbons across card
    cd.polygon([(0, 240), (705, 110), (705, 432), (0, 432)], fill=(0, 86, 138, 255))
    cd.polygon([(0, 325), (705, 225), (705, 432), (0, 432)], fill=(12, 58, 98, 255))
    cd.polygon([(0, 228), (705, 98), (705, 118), (0, 248)], fill=(48, 206, 236, 255))
    # Mask to rounded card
    cmask = Image.new("L", card_bg.size, 0)
    ImageDraw.Draw(cmask).rounded_rectangle((0, 0, card_bg.size[0] - 1, card_bg.size[1] - 1), radius=34, fill=255)
    img.paste(card_bg, (cx0, cy0), cmask)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((cx0, cy0, cx1, cy1), radius=34, outline=(120, 218, 246, 180), width=4)
    # Card typography & contactless waves
    draw_tracked_text(d, (cx0 + 48, cy0 + 66), "BAY AREA", get_font("sans_med", 34), (176, 232, 248, 255), tracking=8.0, align="left", valign="middle")
    draw_tracked_text(d, (cx0 + 48, cy0 + 122), "TRANSIT PASS", get_font("sans_bold", 54), (250, 252, 255, 255), tracking=4.0, align="left", valign="middle")
    draw_contactless_icon(d, cx1 - 110, cy0 + 106, 62, (242, 250, 255, 255))
    draw_tracked_text(d, (cx0 + 48, cy1 - 56), "RAIL   •   METRO   •   BUS   •   FERRY", get_font("sans_bold", 25), (206, 236, 248, 255), tracking=2.6, align="left", valign="middle")

    # Right: 3 crisp numbered tap-to-ride steps
    steps = [
        ("1", "LOAD VALUE OR DAY PASS", "Add fare at Concourse ticket machines or mobile wallet."),
        ("2", "TAP CARD AT FAREGATE", "Hold card flat against the glowing blue reader until chime."),
        ("3", "TAP AGAIN ON EXIT", "Regional Rail calculates distance fare automatically on exit."),
    ]
    sx = 945
    for si, (num, stitle, sdesc) in enumerate(steps):
        sy = sec2_y + 225 + si * 165
        d.ellipse((sx, sy - 38, sx + 76, sy + 38), fill=(0, 168, 230, 255))
        draw_tracked_text(d, (sx + 38, sy), num, get_font("din_bold", 46), (250, 252, 255, 255), align="center", valign="middle")
        draw_tracked_text(d, (sx + 104, sy - 18), stitle, get_font("sans_bold", 40), (246, 250, 252, 255), tracking=2.0, align="left", valign="middle")
        draw_tracked_text(d, (sx + 104, sy + 32), sdesc, get_font("sans_reg", 32), (186, 212, 232, 255), tracking=0.3, align="left", valign="middle")

    # 4. Section 3 — Service Hours & Quick Reference Grid (y = 2300 .. 2940)
    sec3_y = 2300
    cards = [
        ("SERVICE HOURS", [
            ("Mon – Fri", "5:00 AM – 12:00 AM"),
            ("Saturday", "6:00 AM – 12:00 AM"),
            ("Sunday", "8:00 AM – 12:00 AM"),
            ("Peak Headways", "Every 4 – 8 min"),
        ]),
        ("RIDERS & ACCESSIBILITY", [
            ("Elevators", "Concourse to all levels"),
            ("Muni Transfers", "Free for 120 minutes"),
            ("Bicycles", "Allowed on all rail cars"),
            ("Emergency", "Yellow Call Boxes on wall"),
        ]),
    ]
    cw = (sw - 92 * 2 - 48) // 2
    for ci, (ctitle, rows_kv) in enumerate(cards):
        bx0 = 92 + ci * (cw + 48)
        d.rounded_rectangle((bx0, sec3_y, bx0 + cw, sec3_y + 575), radius=24, fill=(255, 255, 255, 255), outline=(210, 216, 224, 255), width=4)
        d.rounded_rectangle((bx0, sec3_y, bx0 + cw, sec3_y + 92), radius=24, fill=(26, 46, 72, 255))
        d.rectangle((bx0, sec3_y + 62, bx0 + cw, sec3_y + 92), fill=(26, 46, 72, 255))
        draw_tracked_text(d, (bx0 + 44, sec3_y + 46), ctitle, get_font("sans_bold", 38), (246, 248, 250, 255), tracking=4.0, align="left", valign="middle")
        for ri, (k, v) in enumerate(rows_kv):
            ry = sec3_y + 158 + ri * 106
            if ri > 0:
                d.line((bx0 + 40, ry - 52, bx0 + cw - 40, ry - 52), fill=(226, 230, 236, 255), width=3)
            draw_tracked_text(d, (bx0 + 44, ry), k, get_font("sans_bold", 34), (24, 38, 56, 255), tracking=0.5, align="left", valign="middle")
            draw_tracked_text(d, (bx0 + cw - 44, ry), v, get_font("sans_med", 34), (0, 108, 162, 255), tracking=0.5, align="right", valign="middle")

    # Bottom footer strip
    d.rectangle((0, sh - 110, sw, sh), fill=(14, 28, 48, 255))
    draw_tracked_text(
        d,
        (sw * 0.5, sh - 55),
        "STATION AGENT ON DUTY CONCOURSE LEVEL   •   DIAL 511 FOR REGIONAL TRANSIT",
        get_font("sans_med", 34),
        (194, 218, 236, 255),
        tracking=4.0,
        align="center",
        valign="middle",
    )

    out = img.resize(PORTRAIT_SIZE, Image.Resampling.LANCZOS)
    return apply_backlit_finish(out, seed=407, edge_falloff=0.14, tube_bands=3, tube_contrast=0.025, grain_amp=3, gasket_px=12, gasket_alpha=155)


# --------------------------------------------------------------------------- build & manifest

SIGN_SPECS = [
    # 8 backlit ad / civic posters (2:3 portrait, 1024x1536)
    ("poster0", "poster", 1.35, build_poster0, "Golden Gate Bridge & Marin Headlands Coastal Trails backlit photo poster"),
    ("poster1", "poster", 1.35, build_poster1, "San Francisco Conservatory of Flowers backlit photo poster"),
    ("poster2", "poster", 1.35, build_poster2, "San Francisco Bay Waterfront & Commuter Ferry backlit photo poster"),
    ("poster3", "poster", 1.35, build_poster3, "San Francisco Civic Symphony concert season backlit photo poster"),
    ("poster4", "poster", 1.35, build_poster4, "Maritime Harbor & Historic Tall Ships backlit photo poster"),
    ("poster5", "poster", 1.35, build_poster5, "California Coastal Redwoods & Botanical Sanctuary backlit photo poster"),
    ("poster6", "poster", 1.35, build_poster6_system_map, "Bay Area Regional Rail & SF Muni Metro 1:1 network system map"),
    ("poster7", "poster", 1.35, build_poster7_rider_guide, "Embarcadero Station 3-level directory & contactless tap-to-ride fare guide"),
    # 4 hanging polycarbonate wayfinding signs (4:1 landscape, 2048x512)
    ("sign_embarcadero_bart", "wayfinding", 1.55, build_sign_embarcadero_bart, "BART Embarcadero backlit hanging station name sign"),
    ("sign_embarcadero_muni", "wayfinding", 1.55, build_sign_embarcadero_muni, "SFMTA Muni Metro Embarcadero hanging platform sign with J K L M N T bullets"),
    ("sign_dir_ew", "wayfinding", 1.55, build_sign_dir_ew, "Overhead Eastbound / Westbound & Elevators / Stairs / Market St Exit wayfinding sign"),
    ("sign_exit_market", "wayfinding", 1.55, build_sign_exit_market, "Concourse street exit sign for Market St & Drumm St / Ferry Building"),
    # 2 smoked-acrylic overhead dot-matrix LED train arrival boards (4:1 landscape, 2048x512)
    ("sign_led_bart", "led", 3.2, build_sign_led_bart, "BART overhead red/amber dot-matrix LED train arrival board"),
    ("sign_led_muni", "led", 3.2, build_sign_led_muni, "Muni Metro overhead amber dot-matrix LED train arrival board"),
    # 1 emergency call box industrial plaque (2:3 portrait, 1024x1536)
    ("sign_emergency", "plaque", 0.0, build_sign_emergency, "Emergency Call Box brushed-metal & polycarbonate safety faceplate"),
]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out-dir", type=Path, default=OUT_DIR, help="Output directory for sign PNGs and signs.provenance.json")
    ap.add_argument("--only", nargs="*", help="Optional subset of material names to build (still writes full manifest when omitted)")
    args = ap.parse_args()

    out_dir: Path = args.out_dir
    out_dir.mkdir(parents=True, exist_ok=True)
    selected = set(args.only) if args.only else None

    entries = []
    for material, kind, emissive, builder_fn, desc in SIGN_SPECS:
        fname = f"{material}.png"
        out_path = out_dir / fname
        if selected is None or material in selected:
            im = builder_fn().convert("RGBA")
            expected = PORTRAIT_SIZE if kind in ("poster", "plaque") else LANDSCAPE_SIZE
            if im.size != expected:
                raise RuntimeError(f"{material}: generated size {im.size} != expected {expected}")
            # Deterministic PNG export (no timestamp/tEXt chunks)
            im.save(out_path, format="PNG", optimize=True, compress_level=9)
            print(f"built {fname:28s} {im.size[0]:4d}x{im.size[1]:4d}  {out_path.stat().st_size // 1024:4d} KB")

        if out_path.exists():
            with Image.open(out_path) as check:
                w, h = check.size
            entries.append(
                {
                    "material": material,
                    "file": fname,
                    "kind": kind,
                    "width": w,
                    "height": h,
                    "bytes": out_path.stat().st_size,
                    "sha256": sha256_file(out_path),
                    "emissive": emissive,
                    "description": desc,
                }
            )

    plates = []
    if PLATES_DIR.exists():
        for p in sorted(PLATES_DIR.glob("plate*.jpg")):
            with Image.open(p) as pim:
                pw, ph = pim.size
            plates.append(
                {
                    "file": f"plates/{p.name}",
                    "width": pw,
                    "height": ph,
                    "bytes": p.stat().st_size,
                    "sha256": sha256_file(p),
                    "source": "Original AI-generated San Francisco photographic plate (zero third-party logos or copyrighted imagery)",
                }
            )

    manifest = {
        "version": "station-signs-v1",
        "builder": "scripts/blender-subway/build_station_signs.py",
        "license": "Original project artwork (Apache-2.0); zero third-party copyrighted logos, brands, or imagery",
        "plates": plates,
        "signs": entries,
    }
    prov_path = out_dir / "signs.provenance.json"
    prov_path.write_text(json.dumps(manifest, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {prov_path.relative_to(REPO_ROOT)} ({len(entries)} signs, {len(plates)} plates)")


if __name__ == "__main__":
    main()
