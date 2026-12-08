#!/usr/bin/env python3
"""Deterministic generator for 1:1 San Francisco Embarcadero Station signs, LED arrival
displays, Clipper TVM / Station Agent Booth UI art, and photorealistic backlit transit
ad / civic poster lightboxes.

Writes all hash-verified RGBA8 sRGB PNGs plus `signs.provenance.json` into:
  public/assets/stations/embarcadero/signs/

Format contract (station-signs-v1):
  - 2:3 portrait (1024x1536): poster0..poster7 (kind="poster"), sign_emergency (kind="plaque")
  - 1.12:1.50 portrait (1024x1372): poster_gallery_yellow/magenta/orange/green (kind="poster")
  - 6.65:1 landscape (2048x308): sign_corridor_metro_exit (kind="wayfinding")
  - 6.4:1..8:1 blades & plaques: sign_embarcadero_bart, sign_embarcadero_muni, sign_dir_ew,
                                 sign_exit_platform, sign_exit_market, sign_elev_to_trains,
                                 sign_agent_booth, sign_muni_dir, sign_letter_e,
                                 sign_led_bart, sign_led_muni
  - 1:2 portrait (1024x2048): sign_tvm_ui (kind="wayfinding")
  - 1:1 square   (1024x1024): sign_booth_monitor (kind="wayfinding")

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
GALLERY_POSTER_SIZE = (1024, 1372)  # Exact 1.12:1.50 portrait gallery poster ratio for corridor wall frames
LANDSCAPE_SIZE = (2048, 512)
BLADE_CORRIDOR_SIZE = (2048, 308)   # Exact 6.65:1 concourse corridor hanging Metro | Exit blade
BLADE_7X1 = (2048, 292)        # Authentic 7:1 BART 6-inch/12-inch modular backlit blade
BLADE_64X1 = (2048, 320)       # Authentic 6.4:1 BART/Muni overhead strip & LED arrival bar
BLADE_8X1 = (2048, 256)        # Authentic 8:1 razor-slim 6-inch concourse blade ('Elevator to Trains')
EXIT_BOX_SIZE = (2048, 448)    # Authentic 4.57:1 1970s Embarcadero hanging bronze 'EXIT ->' lightbox
MUNI_PLAQUE_SIZE = (1664, 640) # Authentic 2.6:1 flat matte-charcoal Muni elevator shaft plaque
MUNI_LED_SIZE = (1600, 500)    # Authentic 3.2:1 compact full-color RGB SFMTA Muni LED arrival screen
LETTER_E_SIZE = (512, 512)     # Authentic 1:1 square concrete-fin 'E' Embarcadero station plaque
TVM_SIZE = (1024, 2048)
SQUARE_SIZE = (1024, 1024)

# --------------------------------------------------------------------------- fonts

_FONT_CACHE: Dict[Tuple[str, int], ImageFont.FreeTypeFont] = {}

FONT_CANDIDATES: Dict[str, List[Tuple[str, int]]] = {
    # Humanist Frutiger-lineage transit sans (official BART BFS 1.7 wayfinding proportions)
    "transit_reg": [
        ("/System/Library/Fonts/LucidaGrande.ttc", 0),
        ("/System/Library/Fonts/HelveticaNeue.ttc", 0),
        (str(REPO_ROOT / "external/sign-art/overpass/x/Overpass-3.0.5/webfonts/overpass-webfont/overpass-regular.ttf"), 0),
        ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 0),
    ],
    "transit_bold": [
        ("/System/Library/Fonts/LucidaGrande.ttc", 1),
        ("/System/Library/Fonts/HelveticaNeue.ttc", 1),
        (str(REPO_ROOT / "external/sign-art/overpass/x/Overpass-3.0.5/webfonts/overpass-webfont/overpass-bold.ttf"), 0),
        ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 0),
    ],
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
    "mono_reg": [
        ("/System/Library/Fonts/Menlo.ttc", 0),
        ("/System/Library/Fonts/SFNSMono.ttf", 0),
        ("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 0),
    ],
    "mono_bold": [
        ("/System/Library/Fonts/Menlo.ttc", 1),
        ("/System/Library/Fonts/SFNSMono.ttf", 0),
        ("/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf", 0),
    ],
    "cjk_bold": [
        ("/System/Library/Fonts/Hiragino Sans GB.ttc", 2),
        ("/System/Library/Fonts/STHeiti Medium.ttc", 1),
        ("/System/Library/Fonts/Hiragino Sans GB.ttc", 0),
        ("/System/Library/Fonts/HelveticaNeue.ttc", 1),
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


def make_brushed_metal(
    size: Tuple[int, int],
    seed: int,
    base_rgb: Tuple[int, int, int] = (108, 114, 123),
    streak_amp: int = 8,
    vertical_shade: float = 0.08,
) -> Image.Image:
    """Create a realistic horizontal brushed stainless steel / anodized aluminum base layer."""
    w, h = size
    rng = random.Random(seed)
    # Build 1xH vertical profile + subtle horizontal streak variation at 256xH tile for speed
    tw = 256
    r_buf = bytearray(tw * h)
    g_buf = bytearray(tw * h)
    b_buf = bytearray(tw * h)
    br, bg, bb = base_rgb
    idx = 0
    for y in range(h):
        ny = y / max(1, h - 1)
        # Subtle overhead-to-floor architectural shading gradient
        shade = 1.0 + vertical_shade * (0.45 - ny)
        row_delta = rng.randint(-streak_amp, streak_amp)
        # Occasional crisp machined hairline streak
        if rng.random() < 0.08:
            row_delta += rng.choice((-streak_amp // 2, streak_amp // 2))
        rr = br * shade + row_delta
        gg = bg * shade + row_delta
        bbv = bb * shade + row_delta
        for _ in range(tw):
            micro = rng.randint(-2, 2)
            r_buf[idx] = max(0, min(255, int(round(rr + micro))))
            g_buf[idx] = max(0, min(255, int(round(gg + micro))))
            b_buf[idx] = max(0, min(255, int(round(bbv + micro))))
            idx += 1
    tile = Image.merge(
        "RGB",
        (
            Image.frombytes("L", (tw, h), bytes(r_buf)),
            Image.frombytes("L", (tw, h), bytes(g_buf)),
            Image.frombytes("L", (tw, h), bytes(b_buf)),
        ),
    )
    out = Image.new("RGB", (w, h))
    for x in range(0, w, tw):
        out.paste(tile, (x, 0))
    return out.convert("RGBA")


def apply_poster_print_finish(
    img: Image.Image,
    seed: int,
    sat_scale: float = 0.87,
    black_lift: int = 12,
    white_ceil: int = 224,
    gamma: float = 1.03,
    cool_tint: Tuple[float, float, float] = (0.975, 0.996, 1.012),
    edge_falloff: float = 0.17,
    tube_bands: int = 3,
    tube_contrast: float = 0.028,
    grain_amp: int = 3,
    shadow_top_px: int = 26,
    shadow_side_px: int = 21,
    shadow_bot_px: int = 20,
) -> Image.Image:
    """Integrate backlit transit posters naturally into subterranean station lighting:
    1. Moderate outdoor photo saturation (~10-14%) so print ink sits naturally on concrete/brick.
    2. Print-ink gamut compression: lift dead blacks (~10-14), compress peak whites (~224).
    3. Subtle cool-neutral fluorescent white-balance tint (~3%) matching subterranean station lamps.
    4. Smooth internal diffuser luminance falloff + duratrans acrylic micro-grain.
    5. Crisp recessed lightbox frame shadow vignette (18-26 px, stronger at top overhang lip)
       computed with separable corner-accurate ambient occlusion so the poster sits *inside*
       its glass frame instead of floating on top of the wall.
    """
    w, h = img.size
    rgb = img.convert("RGB")

    # 1. Gentle print-ink saturation moderation
    if sat_scale != 1.0:
        rgb = ImageEnhance.Color(rgb).enhance(sat_scale)

    # 2 & 3. Combined per-channel print gamut compression + subtle cool-neutral fluorescent cast
    span = float(white_ceil - black_lift)
    luts: List[int] = []
    for ch_tint in cool_tint:
        for v in range(256):
            t = v / 255.0
            # Soft print-ink gamma + black lift + white compression + fluorescent balance
            mapped = (black_lift + span * (t ** gamma)) * ch_tint
            # Respect lifted black floor and compressed print white ceiling
            mapped = max(float(black_lift - 1), min(float(white_ceil + 2), mapped))
            luts.append(max(0, min(255, int(round(mapped)))))
    rgb = rgb.point(luts)

    # 4. Internal backlit fluorescent diffuser uniformity + subtle vertical acrylic gradient + micro-grain
    base_lit = apply_backlit_finish(
        rgb,
        seed=seed,
        edge_falloff=edge_falloff,
        tube_bands=tube_bands,
        tube_contrast=tube_contrast,
        grain_amp=grain_amp,
        gasket_px=0,
        gasket_alpha=0,
        warm_tint=(1.0, 1.0, 1.0),
    )

    # 5. Separable corner-accurate recessed lightbox frame shadow vignette
    #    Vertical profile (1 x h): stronger overhang shadow along top lip, softer at bottom
    v_strip = Image.new("L", (1, h), 255)
    vpx = v_strip.load()
    for y in range(h):
        k = 1.0
        if y < shadow_top_px:
            t = 1.0 - (y / float(shadow_top_px))
            # Stronger top aluminum frame overhang shadow
            k = min(k, 1.0 - 0.88 * (t ** 1.65))
        if (h - 1 - y) < shadow_bot_px:
            t = 1.0 - ((h - 1 - y) / float(shadow_bot_px))
            k = min(k, 1.0 - 0.72 * (t ** 1.85))
        # Ultra-subtle vertical diffuser uniformity bias (top 8% slightly dimmer behind recess)
        ny = y / max(1, h - 1)
        if ny < 0.08:
            k *= 0.965 + 0.035 * (ny / 0.08)
        vpx[0, y] = max(0, min(255, int(round(255.0 * k))))

    h_strip = Image.new("L", (w, 1), 255)
    hpx = h_strip.load()
    for x in range(w):
        k = 1.0
        d_edge = min(x, w - 1 - x)
        if d_edge < shadow_side_px:
            t = 1.0 - (d_edge / float(shadow_side_px))
            k = 1.0 - 0.76 * (t ** 1.80)
        hpx[x, 0] = max(0, min(255, int(round(255.0 * k))))

    vis_mask = ImageChops.multiply(
        v_strip.resize((w, h), Image.Resampling.NEAREST),
        h_strip.resize((w, h), Image.Resampling.NEAREST),
    )
    shadow_alpha = ImageOps.invert(vis_mask)
    shadow_layer = Image.new("RGBA", (w, h), (5, 7, 11, 255))
    shadow_layer.putalpha(shadow_alpha)
    base_lit.alpha_composite(shadow_layer)

    # Crisp thin dark rubber gasket perimeter seal right at UV border
    gd = ImageDraw.Draw(base_lit)
    gd.rectangle((0, 0, w - 1, h - 1), outline=(4, 6, 9, 240), width=3)
    return base_lit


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
    ring_w: int = 0,
    font_key: str = "sans_bold",
) -> None:
    """Draw an authentic SFMTA Muni Metro colored circular route bullet (solid circle matching real Embarcadero)."""
    if ring_w > 0:
        draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(242, 245, 248, 255))
        ri = r - ring_w
    else:
        # Subtle crisp 2 px dark edge seam so the enamel circle seats naturally on matte charcoal/black
        draw.ellipse((cx - r - 2, cy - r - 2, cx + r + 2, cy + r + 2), fill=(12, 13, 15, 255))
        ri = r
    draw.ellipse((cx - ri, cy - ri, cx + ri, cy + ri), fill=(bg[0], bg[1], bg[2], 255))
    font = get_font(font_key, int(round(ri * 1.28)))
    draw_tracked_text(draw, (cx, cy + ri * 0.01), letter, font, (245, 247, 249, 255), align="center", valign="middle")


def draw_exit_arrow_tile(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    size: float,
    direction: str = "right",
    tile_rgb: Tuple[int, int, int] = (244, 244, 238),
    arrow_rgb: Tuple[int, int, int] = (14, 14, 16),
) -> None:
    """Draw the iconic Embarcadero 1970s glowing rounded-white square exit tile with thin dark arrow."""
    hs = size * 0.5
    rad = max(6, int(round(size * 0.16)))
    draw.rounded_rectangle((cx - hs, cy - hs, cx + hs, cy + hs), radius=rad, fill=tile_rgb + (255,))
    # Clean slender Swiss arrow stroke matching real Embarcadero EXIT box
    arm = hs * 0.62
    sw = max(4, int(round(size * 0.075)))
    ang_map = {"right": 0.0, "left": math.pi, "up": -math.pi * 0.5, "down": math.pi * 0.5, "up_right": -math.pi * 0.25}
    ang = ang_map[direction]
    ca, sa = math.cos(ang), math.sin(ang)

    def tf(px: float, py: float) -> Tuple[float, float]:
        return (cx + px * ca - py * sa, cy + px * sa + py * ca)

    # Shaft + crisp 45-deg open chevron head
    p_tail = tf(-arm * 0.95, 0.0)
    p_tip = tf(arm * 0.92, 0.0)
    p_top = tf(arm * 0.16, -arm * 0.68)
    p_bot = tf(arm * 0.16, arm * 0.68)
    draw.line([p_tail, p_tip], fill=arrow_rgb + (255,), width=sw)
    draw.line([p_top, p_tip, p_bot], fill=arrow_rgb + (255,), width=sw, joint="curve")


def draw_wheelchair_tile(draw: ImageDraw.ImageDraw, cx: float, cy: float, size: float) -> None:
    """Authentic Federal Standard 595B Blue (#0066B2) ISA wheelchair accessibility tile."""
    hs = size * 0.5
    rad = max(4, int(round(size * 0.12)))
    draw.rounded_rectangle((cx - hs, cy - hs, cx + hs, cy + hs), radius=rad, fill=(0, 104, 180, 255))
    fg = (246, 248, 250, 255)
    sw = max(3, int(round(size * 0.078)))
    # Head dot
    hr = size * 0.082
    hx, hy = cx - size * 0.04, cy - size * 0.27
    draw.ellipse((hx - hr, hy - hr, hx + hr, hy + hr), fill=fg)
    # Torso & lap & leg
    draw.line([(hx, hy + hr * 1.1), (hx + size * 0.01, cy + size * 0.06)], fill=fg, width=sw)
    draw.line([(hx + size * 0.01, cy - size * 0.05), (cx + size * 0.17, cy - size * 0.05)], fill=fg, width=max(2, int(sw * 0.85)))
    draw.line([(hx + size * 0.01, cy + size * 0.06), (cx + size * 0.20, cy + size * 0.06), (cx + size * 0.27, cy + size * 0.29)], fill=fg, width=sw, joint="curve")
    draw.line([(cx + size * 0.27, cy + size * 0.29), (cx + size * 0.34, cy + size * 0.26)], fill=fg, width=max(2, int(sw * 0.85)))
    # Wheel arc
    wr = size * 0.20
    wx, wy = cx - size * 0.04, cy + size * 0.13
    draw.arc((wx - wr, wy - wr, wx + wr, wy + wr), start=25, end=275, fill=fg, width=sw)


def draw_white_pictogram_tile(draw: ImageDraw.ImageDraw, cx: float, cy: float, size: float, kind: str) -> None:
    """Authentic white square pictogram tile (dark silhouette) matching BART concourse 'Elevator to Trains' blade."""
    hs = size * 0.5
    rad = max(4, int(round(size * 0.12)))
    draw.rounded_rectangle((cx - hs, cy - hs, cx + hs, cy + hs), radius=rad, fill=(244, 246, 248, 255))
    ink = (14, 16, 18, 255)
    if kind == "elevator":
        draw_elevator_icon(draw, cx, cy + size * 0.02, size * 0.72, ink)
    elif kind == "rail":
        # Minimalist front-view transit railcar silhouette (Muni / BART icon)
        rw, rh = size * 0.30, size * 0.34
        draw.rounded_rectangle((cx - rw, cy - rh, cx + rw, cy + rh * 0.68), radius=max(3, int(size * 0.08)), fill=ink)
        # Windshield cutout + twin headlights
        draw.rounded_rectangle((cx - rw * 0.72, cy - rh * 0.70, cx + rw * 0.72, cy - rh * 0.04), radius=2, fill=(244, 246, 248, 255))
        lr = max(2, int(round(size * 0.048)))
        for sx in (-0.42, 0.42):
            draw.ellipse((cx + sx * rw - lr, cy + rh * 0.24 - lr, cx + sx * rw + lr, cy + rh * 0.24 + lr), fill=(244, 246, 248, 255))
        # Twin rail tracks below
        tw = max(2, int(round(size * 0.055)))
        draw.line([(cx - rw * 0.55, cy + rh * 0.68), (cx - rw * 0.85, cy + rh * 1.04)], fill=ink, width=tw)
        draw.line([(cx + rw * 0.55, cy + rh * 0.68), (cx + rw * 0.85, cy + rh * 1.04)], fill=ink, width=tw)
    elif kind == "muni_badge":
        # Stylized flowing transit ribbon/wave icon inside white tile (SFMTA red-accent transit symbol)
        w_s = max(3, int(round(size * 0.11)))
        pts = [
            (cx - hs * 0.66, cy + hs * 0.26),
            (cx - hs * 0.32, cy - hs * 0.26),
            (cx, cy + hs * 0.18),
            (cx + hs * 0.32, cy - hs * 0.26),
            (cx + hs * 0.66, cy + hs * 0.26),
        ]
        draw.line(pts, fill=(196, 28, 38, 255), width=w_s, joint="curve")
    elif kind == "metro_train":
        # Neutral original front-view metro / light-rail train silhouette with roof pantograph & tracks
        tile_w = (244, 246, 248, 255)
        sw = max(2, int(round(size * 0.044)))
        # Subtle overhead catenary wire & V-pantograph above cab
        draw.line([(cx - size * 0.16, cy - size * 0.38), (cx + size * 0.16, cy - size * 0.38)], fill=ink, width=max(2, int(round(size * 0.036))))
        draw.line([(cx - size * 0.09, cy - size * 0.38), (cx, cy - size * 0.28), (cx + size * 0.09, cy - size * 0.38)], fill=ink, width=max(2, int(round(size * 0.034))))
        # Rounded streamlined metro cab body
        rw, rh_top, rh_bot = size * 0.28, size * 0.28, size * 0.22
        draw.rounded_rectangle((cx - rw, cy - rh_top, cx + rw, cy + rh_bot), radius=max(4, int(round(size * 0.085))), fill=ink)
        # Destination header slit
        draw.rounded_rectangle((cx - rw * 0.50, cy - rh_top + size * 0.042, cx + rw * 0.50, cy - rh_top + size * 0.082), radius=2, fill=tile_w)
        # Wide curved windshield cutout
        draw.rounded_rectangle((cx - rw * 0.76, cy - rh_top + size * 0.115, cx + rw * 0.76, cy + size * 0.015), radius=max(2, int(round(size * 0.03))), fill=tile_w)
        # Twin bright round headlights
        lr = max(2.5, size * 0.046)
        for sx in (-0.48, 0.48):
            draw.ellipse((cx + sx * rw - lr, cy + size * 0.118 - lr, cx + sx * rw + lr, cy + size * 0.118 + lr), fill=tile_w)
        # Converging rails & sleeper tie below
        draw.line([(cx - rw * 0.55, cy + rh_bot), (cx - rw * 0.90, cy + size * 0.39)], fill=ink, width=sw)
        draw.line([(cx + rw * 0.55, cy + rh_bot), (cx + rw * 0.90, cy + size * 0.39)], fill=ink, width=sw)
        draw.line([(cx - rw * 0.78, cy + size * 0.325), (cx + rw * 0.78, cy + size * 0.325)], fill=ink, width=max(2, int(round(size * 0.036))))
    elif kind == "rail_transfer":
        # Neutral original regional-rail & bidirectional transfer icon (zero third-party trademarks)
        tile_w = (244, 246, 248, 255)
        blue = (0, 104, 176, 255)
        # Sleek upper regional rail nose silhouette
        rw = size * 0.30
        draw.rounded_rectangle((cx - rw, cy - size * 0.37, cx + rw, cy + size * 0.04), radius=max(4, int(round(size * 0.09))), fill=ink)
        draw.rounded_rectangle((cx - rw * 0.74, cy - size * 0.29, cx + rw * 0.74, cy - size * 0.11), radius=max(2, int(round(size * 0.03))), fill=tile_w)
        lr = max(2.2, size * 0.042)
        for sx in (-0.48, 0.48):
            draw.ellipse((cx + sx * rw - lr, cy - size * 0.03 - lr, cx + sx * rw + lr, cy - size * 0.03 + lr), fill=tile_w)
        # Opposing crisp horizontal transfer arrows below train
        aw = max(3, int(round(size * 0.056)))
        y_a1 = cy + size * 0.165
        y_a2 = cy + size * 0.305
        # Upper right-pointing transfer arrow (blue)
        draw.line([(cx - size * 0.32, y_a1), (cx + size * 0.22, y_a1)], fill=blue, width=aw)
        draw.polygon([(cx + size * 0.14, y_a1 - size * 0.075), (cx + size * 0.35, y_a1), (cx + size * 0.14, y_a1 + size * 0.075)], fill=blue)
        # Lower left-pointing transfer arrow (dark ink)
        draw.line([(cx - size * 0.22, y_a2), (cx + size * 0.32, y_a2)], fill=ink, width=aw)
        draw.polygon([(cx - size * 0.14, y_a2 - size * 0.075), (cx - size * 0.35, y_a2), (cx - size * 0.14, y_a2 + size * 0.075)], fill=ink)
    elif kind == "exit_person":
        # Crisp ISO 7010 running-figure-through-open-doorway pictogram in rich emerald green
        em = (0, 134, 64, 255)
        tile_w = (244, 246, 248, 255)
        # Open doorway rectangle on right half
        dx0, dy0, dx1, dy1 = cx + size * 0.04, cy - size * 0.37, cx + size * 0.37, cy + size * 0.37
        draw.rectangle((dx0, dy0, dx1, dy1), fill=em)
        # Crisp inner door opening cut out on left-bottom so doorway reads cleanly
        jamb = size * 0.068
        draw.rectangle((dx0 + jamb, dy0 + jamb, dx1 - jamb, dy1), fill=tile_w)
        # Slightly open door leaf perspective sliver on far right inside frame
        draw.polygon([
            (dx1 - jamb, dy0 + jamb),
            (dx1 - jamb * 2.1, dy0 + jamb * 1.45),
            (dx1 - jamb * 2.1, dy1 - jamb * 0.65),
            (dx1 - jamb, dy1),
        ], fill=em)
        # Dynamic ISO running figure stepping right toward doorway
        lw = max(3, int(round(size * 0.078)))
        jr = lw * 0.48

        def seg(p0: Tuple[float, float], p1: Tuple[float, float], w_px: int = lw) -> None:
            draw.line([p0, p1], fill=em, width=w_px)
            r0 = w_px * 0.48
            draw.ellipse((p0[0] - r0, p0[1] - r0, p0[0] + r0, p0[1] + r0), fill=em)
            draw.ellipse((p1[0] - r0, p1[1] - r0, p1[0] + r0, p1[1] + r0), fill=em)

        # Head
        hr = size * 0.072
        hx, hy = cx - size * 0.03, cy - size * 0.255
        draw.ellipse((hx - hr, hy - hr, hx + hr, hy + hr), fill=em)
        # Torso leaning forward
        p_sh = (cx - size * 0.07, cy - size * 0.13)
        p_hip = (cx - size * 0.14, cy + size * 0.055)
        seg(p_sh, p_hip, max(4, int(round(size * 0.098))))
        # Leading arm reaching toward doorway
        p_el_f = (cx + size * 0.05, cy - size * 0.125)
        p_ha_f = (cx + size * 0.14, cy - size * 0.055)
        seg(p_sh, p_el_f, int(lw * 0.84))
        seg(p_el_f, p_ha_f, int(lw * 0.80))
        # Trailing arm bent back
        p_el_b = (cx - size * 0.22, cy - size * 0.095)
        p_ha_b = (cx - size * 0.30, cy + size * 0.015)
        seg(p_sh, p_el_b, int(lw * 0.84))
        seg(p_el_b, p_ha_b, int(lw * 0.80))
        # Front striding leg stepping into doorway
        p_kn_f = (cx + size * 0.02, cy + size * 0.12)
        p_ft_f = (cx + size * 0.10, cy + size * 0.305)
        seg(p_hip, p_kn_f, int(lw * 0.92))
        seg(p_kn_f, p_ft_f, int(lw * 0.88))
        # Trailing push-off leg
        p_kn_b = (cx - size * 0.21, cy + size * 0.205)
        p_ft_b = (cx - size * 0.34, cy + size * 0.275)
        seg(p_hip, p_kn_b, int(lw * 0.92))
        seg(p_kn_b, p_ft_b, int(lw * 0.88))
    elif kind == "bus":
        # Crisp ISO front-view municipal transit bus silhouette
        tile_w = (244, 246, 248, 255)
        bw, bh_t, bh_b = size * 0.285, size * 0.345, size * 0.225
        # Side mirrors protruding left & right
        mw = size * 0.055
        for sx in (-1.0, 1.0):
            mx = cx + sx * (bw + mw * 0.95)
            draw.rounded_rectangle((mx - mw * 0.65, cy - size * 0.21, mx + mw * 0.65, cy - size * 0.045), radius=2, fill=ink)
            draw.line([(cx + sx * bw, cy - size * 0.16), (mx, cy - size * 0.16)], fill=ink, width=max(2, int(round(size * 0.032))))
        # Main rounded bus body
        draw.rounded_rectangle((cx - bw, cy - bh_t, cx + bw, cy + bh_b), radius=max(4, int(round(size * 0.075))), fill=ink)
        # Destination header bar
        draw.rounded_rectangle((cx - bw * 0.56, cy - bh_t + size * 0.045, cx + bw * 0.56, cy - bh_t + size * 0.095), radius=2, fill=tile_w)
        # Wide panoramic front windshield
        draw.rounded_rectangle((cx - bw * 0.80, cy - bh_t + size * 0.135, cx + bw * 0.80, cy + size * 0.018), radius=max(2, int(round(size * 0.028))), fill=tile_w)
        # Twin round headlights + center grille slat
        lr = max(2.4, size * 0.046)
        for sx in (-0.58, 0.58):
            draw.ellipse((cx + sx * bw - lr, cy + size * 0.12 - lr, cx + sx * bw + lr, cy + size * 0.12 + lr), fill=tile_w)
        draw.rounded_rectangle((cx - bw * 0.24, cy + size * 0.10, cx + bw * 0.24, cy + size * 0.145), radius=2, fill=tile_w)
        # Twin front tires protruding below bumper
        tw_h = size * 0.068
        for sx in (-0.56, 0.56):
            tx = cx + sx * bw
            draw.rounded_rectangle((tx - tw_h, cy + bh_b - size * 0.03, tx + tw_h, cy + size * 0.355), radius=max(2, int(round(size * 0.032))), fill=ink)
    elif kind == "ferry":
        # Crisp ISO San Francisco Bay commuter ferry & twin wave lines
        tile_w = (244, 246, 248, 255)
        # Centered funnel / mast
        draw.rounded_rectangle((cx - size * 0.055, cy - size * 0.365, cx + size * 0.055, cy - size * 0.25), radius=2, fill=ink)
        # Upper bridge / pilothouse
        draw.rounded_rectangle((cx - size * 0.175, cy - size * 0.275, cx + size * 0.175, cy - size * 0.125), radius=max(2, int(round(size * 0.03))), fill=ink)
        draw.rounded_rectangle((cx - size * 0.125, cy - size * 0.235, cx + size * 0.125, cy - size * 0.17), radius=2, fill=tile_w)
        # Main cabin deck with 3 crisp windows
        draw.rounded_rectangle((cx - size * 0.275, cy - size * 0.14, cx + size * 0.275, cy + size * 0.015), radius=max(2, int(round(size * 0.028))), fill=ink)
        for wx_f in (-0.165, 0.0, 0.165):
            draw.rounded_rectangle((cx + size * wx_f - size * 0.052, cy - size * 0.10, cx + size * wx_f + size * 0.052, cy - size * 0.025), radius=2, fill=tile_w)
        # Flared vessel hull
        draw.polygon([
            (cx - size * 0.355, cy + size * 0.01),
            (cx + size * 0.355, cy + size * 0.01),
            (cx + size * 0.245, cy + size * 0.185),
            (cx - size * 0.245, cy + size * 0.185),
        ], fill=ink)
        # Two crisp stylized sinusoidal water wave bars beneath hull
        ww = max(3, int(round(size * 0.048)))
        for wy_off in (0.265, 0.355):
            wy = cy + size * wy_off
            pts_w = []
            steps = 24
            for i in range(steps + 1):
                t = i / float(steps)
                px = cx - size * 0.34 + t * size * 0.68
                py = wy + math.sin(t * 4.0 * math.pi) * size * 0.026
                pts_w.append((px, py))
            draw.line(pts_w, fill=ink, width=ww, joint="curve")
    elif kind == "streetcar":
        # Crisp ISO historic San Francisco streetcar side-profile with diamond pantograph & wire
        tile_w = (244, 246, 248, 255)
        sw = max(2, int(round(size * 0.036)))
        # Overhead catenary wire & diamond pantograph
        wire_y = cy - size * 0.345
        draw.line([(cx - size * 0.36, wire_y), (cx + size * 0.36, wire_y)], fill=ink, width=sw)
        pant = [
            (cx, wire_y),
            (cx + size * 0.095, cy - size * 0.245),
            (cx, cy - size * 0.145),
            (cx - size * 0.095, cy - size * 0.245),
            (cx, wire_y),
        ]
        draw.line(pant, fill=ink, width=max(2, int(round(size * 0.034))))
        # Streetcar body with clerestory roof cap
        draw.rounded_rectangle((cx - size * 0.23, cy - size * 0.165, cx + size * 0.23, cy - size * 0.10), radius=3, fill=ink)
        draw.rounded_rectangle((cx - size * 0.345, cy - size * 0.125, cx + size * 0.345, cy + size * 0.195), radius=max(4, int(round(size * 0.068))), fill=ink)
        # 3 crisp arched passenger windows
        for wx_f in (-0.205, 0.0, 0.205):
            draw.rounded_rectangle((cx + size * wx_f - size * 0.072, cy - size * 0.07, cx + size * wx_f + size * 0.072, cy + size * 0.055), radius=max(2, int(round(size * 0.025))), fill=tile_w)
        # Crisp lower side accent pinstripe
        draw.line([(cx - size * 0.29, cy + size * 0.12), (cx + size * 0.29, cy + size * 0.12)], fill=tile_w, width=max(2, int(round(size * 0.026))))
        # Twin bogie wheels resting on steel rail
        wr = size * 0.058
        for bx_f in (-0.19, 0.19):
            bx = cx + size * bx_f
            draw.ellipse((bx - wr, cy + size * 0.22 - wr, bx + wr, cy + size * 0.22 + wr), fill=ink)
            ir = wr * 0.36
            draw.ellipse((bx - ir, cy + size * 0.22 - ir, bx + ir, cy + size * 0.22 + ir), fill=tile_w)
        draw.line([(cx - size * 0.36, cy + size * 0.315), (cx + size * 0.36, cy + size * 0.315)], fill=ink, width=max(3, int(round(size * 0.044))))
    elif kind == "stairs":
        # Crisp ISO ascending staircase + minimalist climbing pedestrian figure
        x0, y0 = cx - size * 0.34, cy + size * 0.34
        step_w = (size * 0.68) / 4.0
        step_h = (size * 0.56) / 4.0
        poly = [(x0, y0)]
        for i in range(4):
            poly.append((x0 + i * step_w, y0 - (i + 1) * step_h))
            poly.append((x0 + (i + 1) * step_w, y0 - (i + 1) * step_h))
        poly.append((x0 + 4 * step_w, y0))
        draw.polygon(poly, fill=ink)
        # Minimalist ascending figure above mid-steps
        lw = max(3, int(round(size * 0.068)))

        def st_seg(p0: Tuple[float, float], p1: Tuple[float, float], w_px: int = lw) -> None:
            draw.line([p0, p1], fill=ink, width=w_px)
            r0 = w_px * 0.46
            draw.ellipse((p0[0] - r0, p0[1] - r0, p0[0] + r0, p0[1] + r0), fill=ink)
            draw.ellipse((p1[0] - r0, p1[1] - r0, p1[0] + r0, p1[1] + r0), fill=ink)

        hr = size * 0.066
        hx, hy = cx - size * 0.055, cy - size * 0.31
        draw.ellipse((hx - hr, hy - hr, hx + hr, hy + hr), fill=ink)
        p_sh = (cx - size * 0.075, cy - size * 0.195)
        p_hp = (cx - size * 0.115, cy - size * 0.025)
        st_seg(p_sh, p_hp, max(4, int(round(size * 0.088))))
        # Arms
        st_seg(p_sh, (cx + size * 0.04, cy - size * 0.125), int(lw * 0.78))
        st_seg(p_sh, (cx - size * 0.195, cy - size * 0.085), int(lw * 0.78))
        # Stepping legs onto steps 1 & 2
        st_seg(p_hp, (cx + size * 0.015, cy + size * 0.03), int(lw * 0.86))
        st_seg((cx + size * 0.015, cy + size * 0.03), (cx + size * 0.015, cy + size * 0.11), int(lw * 0.84))
        st_seg(p_hp, (cx - size * 0.195, cy + size * 0.135), int(lw * 0.86))
        st_seg((cx - size * 0.195, cy + size * 0.135), (cx - size * 0.195, cy + size * 0.21), int(lw * 0.84))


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
    "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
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
    size: Tuple[int, int] = BLADE_64X1,
) -> Image.Image:
    """Render an authentic dark smoked-acrylic BART overhead LED dot-matrix arrival strip.

    Pure edge-to-edge dark smoked-acrylic face with ZERO fake printed bezel labels or painted screws.
    Each entry in `rows_spec` is (left_text, mid_text, right_text, pal_left, pal_mid, pal_right).
    """
    _ = bezel_label
    w, h = size
    img = Image.new("RGBA", (w, h), (5, 6, 8, 255))
    d = ImageDraw.Draw(img)

    # Slim perimeter aluminum seating recess (physical box provides the real 3D housing!)
    pad_x = int(round(w * 0.012))
    pad_y = int(round(h * 0.055))
    win_x0, win_y0 = pad_x, pad_y
    win_x1, win_y1 = w - pad_x, h - pad_y
    d.rounded_rectangle((win_x0, win_y0, win_x1, win_y1), radius=4, fill=(4, 5, 7, 255))

    # Physical LED matrix grid inside the smoked display window
    rows = 21
    inner_x0 = win_x0 + 18
    inner_x1 = win_x1 - 18
    inner_y0 = win_y0 + 10
    inner_y1 = win_y1 - 10
    pitch_x = (inner_x1 - inner_x0) / cols
    pitch_y = (inner_y1 - inner_y0) / rows
    pitch = min(pitch_x, pitch_y)
    grid_w = pitch * cols
    grid_h = pitch * rows
    gx0 = (win_x0 + win_x1 - grid_w) * 0.5
    gy0 = (win_y0 + win_y1 - grid_h) * 0.5

    # Populate lit diodes on the exact physical matrix
    lit: Dict[Tuple[int, int], int] = {}
    row_starts = [2, 12]
    for r_idx, (left_t, mid_t, right_t, pl, pm, pr) in enumerate(rows_spec[:2]):
        r0 = row_starts[r_idx]
        left_w = led_text_cols(left_t)
        mid_w = led_text_cols(mid_t)
        right_w = led_text_cols(right_t)
        blit_led_text(lit, 2, r0, left_t, pl)
        if right_t:
            r_col = cols - 2 - right_w
            m_col = int(round(cols * 0.72)) - mid_w
            if m_col <= 2 + left_w + 3:
                raise RuntimeError(f"LED row '{left_t}' collides with '{mid_t}' (cols={cols})")
            blit_led_text(lit, r_col, r0, right_t, pr)
            blit_led_text(lit, m_col, r0, mid_t, pm)
        else:
            m_col = cols - 3 - mid_w
            if m_col <= 2 + left_w + 4:
                raise RuntimeError(f"LED row '{left_t}' collides with '{mid_t}' (cols={cols})")
            blit_led_text(lit, m_col, r0, mid_t, pm)

    # 1. Subtle unlit LED diode sockets across the smoked glass face
    dot_r = pitch * 0.36
    unlit_layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    ud = ImageDraw.Draw(unlit_layer)
    for r in range(rows):
        cy = gy0 + (r + 0.5) * pitch
        for c in range(cols):
            cx = gx0 + (c + 0.5) * pitch
            ud.ellipse((cx - dot_r, cy - dot_r, cx + dot_r, cy + dot_r), fill=(9, 10, 12, 255))
    img.alpha_composite(unlit_layer)

    # 2. Multi-scale optical halation + crisp physical LED diodes + hot cores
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
        jitter = 0.94 + 0.12 * rng.random()
        bc = tuple(min(255, int(v * jitter)) for v in b_col)
        mc = tuple(min(255, int(v * jitter)) for v in body_col)
        cc = tuple(min(255, int(v * (0.97 + 0.03 * rng.random()))) for v in core_col)

        br_w = dot_r * 1.48
        bw_d.ellipse((cx - br_w, cy - br_w, cx + br_w, cy + br_w), fill=bc)
        br_t = dot_r * 1.15
        bt_d.ellipse((cx - br_t, cy - br_t, cx + br_t, cy + br_t), fill=mc)
        dd.ellipse((cx - dot_r, cy - dot_r, cx + dot_r, cy + dot_r), fill=(mc[0], mc[1], mc[2], 255))
        cr = dot_r * 0.52
        dd.ellipse((cx - cr, cy - cr, cx + cr, cy + cr), fill=(cc[0], cc[1], cc[2], 255))

    bloom_wide = bloom_wide.filter(ImageFilter.GaussianBlur(radius=pitch * 1.35))
    bloom_tight = bloom_tight.filter(ImageFilter.GaussianBlur(radius=pitch * 0.40))
    bloom_wide = ImageEnhance.Brightness(bloom_wide).enhance(0.56)
    bloom_tight = ImageEnhance.Brightness(bloom_tight).enhance(0.50)

    win_mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(win_mask).rounded_rectangle((win_x0, win_y0, win_x1, win_y1), radius=4, fill=255)
    base_rgb = img.convert("RGB")
    glow_sum = ImageChops.add(bloom_wide, bloom_tight)
    glow_clipped = Image.composite(glow_sum, Image.new("RGB", (w, h), (0, 0, 0)), win_mask)
    base_rgb = ImageChops.add(base_rgb, glow_clipped)
    out = base_rgb.convert("RGBA")
    out.alpha_composite(diode_layer)

    # Subtle outer frame edge contact shadow
    fd = ImageDraw.Draw(out)
    fd.rectangle((0, 0, w - 1, h - 1), outline=(3, 4, 5, 245), width=3)
    return out


# --------------------------------------------------------------------------- 1:1 photoreal Embarcadero wayfinding signs

def _matte_black_lightbox(size: Tuple[int, int]) -> Image.Image:
    """Dead-flat opaque matte-black acrylic lightbox mask (RGB 6,6,7 -> emits 0.0 in draw.wgsl)."""
    return Image.new("RGBA", size, (6, 6, 7, 255))


def _composite_opal_glow(base: Image.Image, fg_layer: Image.Image, radius: float = 5.5, alpha_scale: float = 0.24) -> None:
    """Subtle internal fluorescent opal-acrylic diffusion strictly around cutout luminous glyphs."""
    halo = fg_layer.filter(ImageFilter.GaussianBlur(radius=radius))
    halo.putalpha(halo.split()[3].point(lambda v: int(v * alpha_scale)))
    base.alpha_composite(halo)
    base.alpha_composite(fg_layer)


def _finish_lightbox_mask(img: Image.Image, out_size: Tuple[int, int], seed: int) -> Image.Image:
    """Downsample 2x -> 1x with ultra-subtle acrylic diffuser variation, keeping opaque blacks truly black."""
    out = img.resize(out_size, Image.Resampling.LANCZOS)
    w, h = out.size
    # Gentle edge contact shadow where the sign sits inside its extruded aluminum channel
    gd = ImageDraw.Draw(out)
    gd.rectangle((0, 0, w - 1, h - 1), outline=(3, 3, 4, 240), width=4)
    gd.rectangle((4, 4, w - 5, h - 5), outline=(4, 4, 5, 160), width=3)
    # Minimal micro-variation on bright regions only (keeps black mask <= 7 so backlit_mask stays 0.0!)
    grain = deterministic_grain((w, h), seed, amplitude=2)
    rgb = out.convert("RGB")
    lum = rgb.convert("L")
    # Apply +/-2 luma grain ONLY where luma > 28 (cutout letters & icons)
    mask_lit = lum.point(lambda v: 255 if v > 28 else 0)
    g_rgb = Image.merge("RGB", (grain, grain, grain))
    pos = ImageChops.subtract(g_rgb, Image.new("RGB", (w, h), (128, 128, 128)))
    neg = ImageChops.subtract(Image.new("RGB", (w, h), (128, 128, 128)), g_rgb)
    grained = ImageChops.subtract(ImageChops.add(rgb, pos), neg)
    final_rgb = Image.composite(grained, rgb, mask_lit)
    return final_rgb.convert("RGBA")


def build_sign_embarcadero_bart() -> Image.Image:
    """1:1 BART Facilities Standards (BFS 1.7) 7:1 hanging station name blade:
    Pure opaque matte-black backlit acrylic mask, stark white humanist 'Embarcadero' with generous
    architectural negative space, and subtle restrained 4-line Embarcadero service dots on far right.
    Zero fake logos, zero cyan racing stripes, zero 'BAY AREA RAIL / PLATFORM LEVEL' fluff."""
    sw, sh = BLADE_7X1[0] * 2, BLADE_7X1[1] * 2
    img = _matte_black_lightbox((sw, sh))
    fg = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    fd = ImageDraw.Draw(fg)

    title_font = get_font("transit_bold", int(round(sh * 0.44)))
    draw_tracked_text(
        fd,
        (int(round(sw * 0.048)), int(round(sh * 0.49))),
        "Embarcadero",
        title_font,
        (244, 245, 247, 255),
        tracking=1.5,
        align="left",
        valign="middle",
    )

    # Restrained official BART Embarcadero line color pills on far right (Red, Yellow, Blue, Green)
    bart_cols = [
        (220, 44, 46),   # Richmond-Millbrae Red
        (238, 198, 22),  # Antioch-SFO Yellow
        (0, 146, 212),   # Dublin/Pleasanton Blue
        (56, 168, 72),   # Berryessa Green
    ]
    pill_w = int(round(sh * 0.24))
    pill_h = int(round(sh * 0.14))
    pill_gap = int(round(sh * 0.08))
    total_pw = len(bart_cols) * pill_w + (len(bart_cols) - 1) * pill_gap
    px0 = int(round(sw * 0.952)) - total_pw
    py0 = int(round(sh * 0.50 - pill_h * 0.5))
    for i, col in enumerate(bart_cols):
        x0 = px0 + i * (pill_w + pill_gap)
        fd.rounded_rectangle((x0, py0, x0 + pill_w, py0 + pill_h), radius=int(pill_h * 0.45), fill=col + (255,))

    _composite_opal_glow(img, fg, radius=5.0, alpha_scale=0.22)
    return _finish_lightbox_mask(img, BLADE_7X1, seed=101)


def build_sign_embarcadero_muni() -> Image.Image:
    """1:1 SFMTA Muni Metro hanging platform blade (6.4:1):
    Pure opaque matte-black acrylic mask, crisp white 'Embarcadero' on left and the 5 real
    Embarcadero Muni Metro circles (J K M N T) cleanly spaced on the right. Zero stripes or clutter."""
    sw, sh = BLADE_64X1[0] * 2, BLADE_64X1[1] * 2
    img = _matte_black_lightbox((sw, sh))
    fg = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    fd = ImageDraw.Draw(fg)

    title_font = get_font("transit_bold", int(round(sh * 0.42)))
    draw_tracked_text(
        fd,
        (int(round(sw * 0.045)), int(round(sh * 0.49))),
        "Embarcadero",
        title_font,
        (244, 245, 247, 255),
        tracking=1.5,
        align="left",
        valign="middle",
    )

    # Exact 5 SFMTA Muni Metro lines serving Embarcadero (matching real photo: J K M N T)
    lines = [
        ("J", (224, 150, 44)),   # Church Orange
        ("K", (102, 166, 214)),  # Ingleside Sky Blue
        ("M", (24, 140, 94)),    # Ocean View Green
        ("N", (28, 90, 166)),    # Judah Ocean Blue
        ("T", (202, 48, 58)),    # Third St Crimson
    ]
    r = int(round(sh * 0.22))
    x_end = int(round(sw * 0.945)) - r
    step = r * 2.38
    x_start = x_end - step * (len(lines) - 1)
    cy = int(round(sh * 0.50))
    for i, (code, col) in enumerate(lines):
        draw_muni_bullet(fd, x_start + i * step, cy, r, code, col, ring_w=0, font_key="transit_bold")

    _composite_opal_glow(img, fg, radius=5.0, alpha_scale=0.20)
    return _finish_lightbox_mask(img, BLADE_64X1, seed=102)


def build_sign_muni_dir() -> Image.Image:
    """1:1 Photoreal replica of the real Embarcadero Muni Metro central elevator-shaft plaque
    (kind='plaque', emissive=0.0, 2.6:1 aspect):
    - Flat matte dark-charcoal silkscreened aluminum/vinyl plaque (RGB 38,40,44)
    - Top row: crisp white '<- Eastbound   Westbound ->' with clean transit arrows
    - Bottom row centered: exact 5 solid SFMTA Muni circles (J K M N T) matching real photo."""
    sw, sh = MUNI_PLAQUE_SIZE[0] * 2, MUNI_PLAQUE_SIZE[1] * 2
    img = Image.new("RGBA", (sw, sh), (38, 40, 44, 255))
    d = ImageDraw.Draw(img)

    # Subtle matte vinyl / anodized panel micro-grain & gentle top-to-bottom ambient tone
    grain = deterministic_grain((sw, sh), seed=119, amplitude=4)
    g_rgb = Image.merge("RGB", (grain, grain, grain))
    pos = ImageChops.subtract(g_rgb, Image.new("RGB", (sw, sh), (128, 128, 128)))
    neg = ImageChops.subtract(Image.new("RGB", (sw, sh), (128, 128, 128)), g_rgb)
    rgb = ImageChops.subtract(ImageChops.add(img.convert("RGB"), pos), neg)
    img = rgb.convert("RGBA")
    d = ImageDraw.Draw(img)

    # Clean matte edge hairline (plaque bolted flush on the black-glass elevator shaft)
    d.rectangle((0, 0, sw - 1, sh - 1), outline=(24, 25, 28, 255), width=8)

    # Top row: <-  Eastbound     Westbound  -> (matching real Embarcadero photo proportions!)
    top_y = int(round(sh * 0.300))
    arr_sz = int(round(sh * 0.158))
    main_font = get_font("transit_bold", int(round(sh * 0.148)))

    draw_transit_arrow(d, int(round(sw * 0.082)), top_y, arr_sz, "left", (242, 243, 245, 255))
    bb_l = draw_tracked_text(
        d,
        (int(round(sw * 0.132)), top_y - 3),
        "Eastbound",
        main_font,
        (242, 243, 245, 255),
        tracking=1.0,
        align="left",
        valign="middle",
    )

    draw_transit_arrow(d, int(round(sw * 0.918)), top_y, arr_sz, "right", (242, 243, 245, 255))
    bb_r = draw_tracked_text(
        d,
        (int(round(sw * 0.868)), top_y - 3),
        "Westbound",
        main_font,
        (242, 243, 245, 255),
        tracking=1.0,
        align="right",
        valign="middle",
    )
    if bb_l[2] >= bb_r[0] - 80:
        raise RuntimeError(f"sign_muni_dir labels overlap: {bb_l} vs {bb_r}")

    # Bottom row centered: exact 5 solid SFMTA circles (J K M N T) from real Embarcadero photo
    lines = [
        ("J", (224, 150, 44)),   # Church Orange
        ("K", (102, 166, 214)),  # Ingleside Sky Blue
        ("M", (24, 140, 94)),    # Ocean View Green
        ("N", (28, 90, 166)),    # Judah Ocean Blue
        ("T", (202, 48, 58)),    # Third St Crimson
    ]
    r = int(round(sh * 0.172))
    step = r * 2.34
    cx_mid = sw * 0.50
    x0 = cx_mid - step * (len(lines) - 1) * 0.5
    bot_y = int(round(sh * 0.705))
    for i, (code, col) in enumerate(lines):
        draw_muni_bullet(d, x0 + i * step, bot_y, r, code, col, ring_w=0, font_key="transit_bold")

    return img.resize(MUNI_PLAQUE_SIZE, Image.Resampling.LANCZOS)


def build_sign_dir_ew() -> Image.Image:
    """1:1 BART modular overhead directional blade (6.4:1) for BART level & Concourse faregates:
    Pure opaque matte-black acrylic face, crisp white '<- East Bay / Oakland' left and
    'SFO / Millbrae ->' right with clean muted platform numbers. Zero navy footer or cartoon icons."""
    sw, sh = BLADE_64X1[0] * 2, BLADE_64X1[1] * 2
    img = _matte_black_lightbox((sw, sh))
    fg = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    fd = ImageDraw.Draw(fg)

    arr_sz = int(round(sh * 0.34))
    main_font = get_font("transit_bold", int(round(sh * 0.30)))
    sub_font = get_font("transit_reg", int(round(sh * 0.132)))
    cy_main = int(round(sh * 0.37))
    cy_sub = int(round(sh * 0.74))

    # Left: <- Eastbound / Platform 1  •  East Bay
    draw_transit_arrow(fd, int(round(sw * 0.052)), int(round(sh * 0.50)), arr_sz, "left", (244, 245, 247, 255))
    draw_tracked_text(fd, (int(round(sw * 0.098)), cy_main), "Eastbound", main_font, (244, 245, 247, 255), tracking=1.5, align="left", valign="middle")
    bb_l = draw_tracked_text(fd, (int(round(sw * 0.100)), cy_sub), "Platform 1  •  East Bay", sub_font, (186, 192, 198, 255), tracking=1.0, align="left", valign="middle")

    # Right: Westbound -> / SFO / Millbrae  •  Platform 2
    draw_transit_arrow(fd, int(round(sw * 0.948)), int(round(sh * 0.50)), arr_sz, "right", (244, 245, 247, 255))
    draw_tracked_text(fd, (int(round(sw * 0.902)), cy_main), "Westbound", main_font, (244, 245, 247, 255), tracking=1.5, align="right", valign="middle")
    bb_r = draw_tracked_text(fd, (int(round(sw * 0.900)), cy_sub), "SFO / Millbrae  •  Platform 2", sub_font, (186, 192, 198, 255), tracking=1.0, align="right", valign="middle")
    if bb_l[2] >= bb_r[0] - 140:
        raise RuntimeError(f"sign_dir_ew sublines overlap: {bb_l} vs {bb_r}")

    _composite_opal_glow(img, fg, radius=5.0, alpha_scale=0.22)
    return _finish_lightbox_mask(img, BLADE_64X1, seed=103)


def build_sign_exit_platform() -> Image.Image:
    """1:1 Photoreal replica of Embarcadero Station's iconic 1970s hanging platform EXIT lightbox
    (4.57:1, matching Row 2 of real Embarcadero photo):
    - Dead-flat pure opaque matte-black acrylic face (RGB 6,6,7)
    - Left: glowing warm incandescent amber-yellow 'EXIT' (RGB 255,224,114)
    - Center: wide authentic black negative space
    - Right: glowing rounded-square white tile with thin crisp dark right arrow '->'."""
    sw, sh = EXIT_BOX_SIZE[0] * 2, EXIT_BOX_SIZE[1] * 2
    img = _matte_black_lightbox((sw, sh))
    fg = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    fd = ImageDraw.Draw(fg)

    # Warm glowing yellow-amber EXIT letters on left (classic 1970s Embarcadero transit sans)
    exit_font = get_font("sans_bold", int(round(sh * 0.54)))
    draw_tracked_text(
        fd,
        (int(round(sw * 0.085)), int(round(sh * 0.505))),
        "EXIT",
        exit_font,
        (255, 224, 114, 255),
        tracking=6.0,
        align="left",
        valign="middle",
    )

    # Glowing rounded-square white acrylic tile with crisp thin dark arrow on far right
    tile_sz = sh * 0.54
    draw_exit_arrow_tile(
        fd,
        cx=sw * 0.880,
        cy=sh * 0.50,
        size=tile_sz,
        direction="right",
        tile_rgb=(246, 246, 242),
        arrow_rgb=(12, 12, 14),
    )

    # Warm incandescent backlit diffusion around EXIT & tile
    _composite_opal_glow(img, fg, radius=10.0, alpha_scale=0.34)
    return _finish_lightbox_mask(img, EXIT_BOX_SIZE, seed=108)


def build_sign_exit_market() -> Image.Image:
    """1:1 BART Concourse street-exit hanging blade (6.4:1, used over concourse faregates & street lift):
    Pure opaque matte-black acrylic mask, warm-yellow 'Exit' + crisp white up-arrow tile on left,
    and clean white 'Market St • Drumm St' with generous black negative space. Zero green mall slab."""
    sw, sh = BLADE_64X1[0] * 2, BLADE_64X1[1] * 2
    img = _matte_black_lightbox((sw, sh))
    fg = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    fd = ImageDraw.Draw(fg)

    # Left glowing rounded-white up-arrow tile + warm-yellow 'Exit'
    tile_sz = sh * 0.54
    draw_exit_arrow_tile(fd, cx=sw * 0.062, cy=sh * 0.50, size=tile_sz, direction="up", tile_rgb=(246, 246, 242), arrow_rgb=(12, 12, 14))
    exit_font = get_font("transit_bold", int(round(sh * 0.42)))
    draw_tracked_text(fd, (int(round(sw * 0.118)), int(round(sh * 0.49))), "Exit", exit_font, (255, 224, 114, 255), tracking=2.0, align="left", valign="middle")

    # Right clean street intersection in crisp white Frutiger-lineage sans
    st_font = get_font("transit_bold", int(round(sh * 0.36)))
    draw_tracked_text(
        fd,
        (int(round(sw * 0.295)), int(round(sh * 0.495))),
        "Market St  •  Drumm St",
        st_font,
        (244, 245, 247, 255),
        tracking=1.5,
        align="left",
        valign="middle",
    )

    _composite_opal_glow(img, fg, radius=5.5, alpha_scale=0.24)
    return _finish_lightbox_mask(img, BLADE_64X1, seed=104)


def build_sign_elev_to_trains() -> Image.Image:
    """1:1 Photoreal replica of Embarcadero Concourse's razor-slim 6-inch hanging 'Elevator to Trains'
    blade (8:1, matching Row 3 / upper-right of real Embarcadero photo):
    Pure opaque matte-black face: '<-' + [elevator] [Muni] [rail] [wheelchair blue] + 'Elevator to Trains'."""
    sw, sh = BLADE_8X1[0] * 2, BLADE_8X1[1] * 2
    img = _matte_black_lightbox((sw, sh))
    fg = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    fd = ImageDraw.Draw(fg)

    cy = sh * 0.50
    tile_sz = sh * 0.58
    gap = sh * 0.10

    # Left crisp white arrow with clean black gap before the first tile
    draw_transit_arrow(fd, sw * 0.044, cy, sh * 0.42, "left", (245, 246, 248, 255))

    # 4 compact square transit tiles matching real photo: [elevator] [Muni] [BART rail] [blue wheelchair]
    tx0 = sw * 0.128
    draw_white_pictogram_tile(fd, tx0 + 0 * (tile_sz + gap), cy, tile_sz, "elevator")
    draw_white_pictogram_tile(fd, tx0 + 1 * (tile_sz + gap), cy, tile_sz, "muni_badge")
    draw_white_pictogram_tile(fd, tx0 + 2 * (tile_sz + gap), cy, tile_sz, "rail")
    draw_wheelchair_tile(fd, tx0 + 3 * (tile_sz + gap), cy, tile_sz)

    # Clean white title-case 'Elevator to Trains'
    text_x = tx0 + 3 * (tile_sz + gap) + tile_sz * 0.5 + sh * 0.28
    lbl_font = get_font("transit_bold", int(round(sh * 0.44)))
    draw_tracked_text(
        fd,
        (text_x, cy - 2),
        "Elevator to Trains",
        lbl_font,
        (245, 246, 248, 255),
        tracking=1.5,
        align="left",
        valign="middle",
    )

    _composite_opal_glow(img, fg, radius=4.5, alpha_scale=0.22)
    return _finish_lightbox_mask(img, BLADE_8X1, seed=109)


def build_sign_corridor_metro_exit() -> Image.Image:
    """1:1 Photoreal replica of Embarcadero Concourse corridor's iconic hanging Metro | Exit blade
    (2048 x 308 px, exact 6.65:1 ratio, matching corridor.jpg):
    - Dead-flat pure opaque matte-black acrylic lightbox face (`_matte_black_lightbox`)
    - Left ~68% dark section:
        * Top row: crisp white `↑` + white neutral metro-train tile + crisp white `Metro`
        * Bottom row: crisp white `←` + white neutral rail-transfer tile + blue ISA accessibility tile
    - Right ~32% glowing emerald-green Exit & street-transit block:
        * Top row: vivid backlit emerald-green module (`#00994c`..`#00b85c` with internal opal glow)
          carrying crisp white `↑`, glowing white square ISO exit-doorway tile, and crisp white `Exit`
        * Bottom row: tight row of 5 crisp glowing white square pictogram tiles
          (bus, ferry, streetcar, stairs, elevator) + crisp white `↑` arrow on the right
    100% original neutral transit iconography; zero third-party trademarks or logos."""
    sw, sh = BLADE_CORRIDOR_SIZE[0] * 2, BLADE_CORRIDOR_SIZE[1] * 2  # 4096 x 616
    img = _matte_black_lightbox((sw, sh))

    cy_top = int(round(sh * 0.286))   # 176
    cy_bot = int(round(sh * 0.718))   # 442
    white = (246, 248, 250, 255)

    # 1. Right ~32% vivid glowing emerald-green backlit Exit module (top row, matching corridor.jpg)
    gx0, gy0, gx1, gy1 = int(round(sw * 0.676)), int(round(sh * 0.088)), int(round(sw * 0.974)), int(round(sh * 0.484))
    gw, gh = gx1 - gx0, gy1 - gy0
    green_panel = Image.new("RGBA", (gw, gh), (0, 158, 78, 255))
    # Smooth internal T8 fluorescent backlit gradient (#00994c outer -> #00b85c luminous emerald core)
    gm_w, gm_h = 64, 32
    gr_r = bytearray(gm_w * gm_h)
    gr_g = bytearray(gm_w * gm_h)
    gr_b = bytearray(gm_w * gm_h)
    idx = 0
    for iy in range(gm_h):
        ny = (iy + 0.5) / gm_h
        dy = (ny - 0.5) * 2.0
        for ix in range(gm_w):
            nx = (ix + 0.5) / gm_w
            dx = (nx - 0.5) * 2.0
            rad_fall = max(0.0, 1.0 - 0.28 * (dx * dx * 0.45 + dy * dy))
            # Core ~ (10, 192, 98), edge ~ (0, 152, 76)
            gr_r[idx] = int(round(10 * rad_fall))
            gr_g[idx] = int(round(150 + 44 * rad_fall))
            gr_b[idx] = int(round(74 + 26 * rad_fall))
            idx += 1
    green_grad = Image.merge(
        "RGB",
        (
            Image.frombytes("L", (gm_w, gm_h), bytes(gr_r)),
            Image.frombytes("L", (gm_w, gm_h), bytes(gr_g)),
            Image.frombytes("L", (gm_w, gm_h), bytes(gr_b)),
        ),
    ).resize((gw, gh), Image.Resampling.BILINEAR).convert("RGBA")
    gmask = Image.new("L", (gw, gh), 0)
    ImageDraw.Draw(gmask).rounded_rectangle((0, 0, gw - 1, gh - 1), radius=14, fill=255)
    green_layer = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    green_layer.paste(green_grad, (gx0, gy0), gmask)
    _composite_opal_glow(img, green_layer, radius=7.5, alpha_scale=0.26)

    # 2. Crisp luminous foreground typography, arrows & pictogram tiles on both dark & green panels
    fg = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    fd = ImageDraw.Draw(fg)

    # ---- Left ~68% section (dark matte-black blade)
    arr_sz = int(round(sh * 0.270))   # 166
    tile_l = int(round(sh * 0.338))   # 208
    x_arr_l = int(round(sw * 0.039))  # 160
    x_tile1 = int(round(sw * 0.092))  # 377 (left edge ~273)

    # Top-left: ↑  [metro_train]  Metro
    draw_transit_arrow(fd, x_arr_l, cy_top, arr_sz, "up", white)
    draw_white_pictogram_tile(fd, x_tile1, cy_top, tile_l, "metro_train")
    metro_font = get_font("transit_bold", int(round(sh * 0.312)))
    bb_metro = draw_tracked_text(
        fd,
        (x_tile1 + tile_l * 0.5 + 52, cy_top - 4),
        "Metro",
        metro_font,
        white,
        tracking=2.0,
        align="left",
        valign="middle",
    )

    # Bottom-left: ←  [rail_transfer] [wheelchair blue]
    draw_transit_arrow(fd, x_arr_l, cy_bot, arr_sz, "left", white)
    draw_white_pictogram_tile(fd, x_tile1, cy_bot, tile_l, "rail_transfer")
    draw_wheelchair_tile(fd, x_tile1 + tile_l + 24, cy_bot, tile_l)

    # ---- Right ~32% top row (inside emerald-green backlit Exit module, optically centered!)
    exit_arr_sz = int(round(sh * 0.262))   # 161
    exit_tile_sz = int(round(sh * 0.322))  # 198
    exit_font = get_font("transit_bold", int(round(sh * 0.305)))
    exit_txt_w, _, _, _ = measure_tracked(exit_font, "Exit", tracking=2.0)
    gap_arr_tile = 48
    gap_tile_txt = 62
    group_w = exit_arr_sz + gap_arr_tile + exit_tile_sz + gap_tile_txt + exit_txt_w
    group_x0 = (gx0 + gx1 - group_w) * 0.5
    exit_arr_x = group_x0 + exit_arr_sz * 0.5
    exit_tile_cx = group_x0 + exit_arr_sz + gap_arr_tile + exit_tile_sz * 0.5
    exit_text_x = exit_tile_cx + exit_tile_sz * 0.5 + gap_tile_txt
    draw_transit_arrow(fd, exit_arr_x, cy_top, exit_arr_sz, "up", white)
    draw_white_pictogram_tile(fd, exit_tile_cx, cy_top, exit_tile_sz, "exit_person")
    bb_exit = draw_tracked_text(
        fd,
        (exit_text_x, cy_top - 4),
        "Exit",
        exit_font,
        (248, 250, 250, 255),
        tracking=2.0,
        align="left",
        valign="middle",
    )
    if bb_exit[2] > gx1 - 44 or group_x0 < gx0 + 44:
        raise RuntimeError(f"sign_corridor_metro_exit 'Exit' overflows green box: {bb_exit} vs ({gx0}, {gx1})")

    # ---- Right ~32% bottom row (5 crisp white square pictogram tiles + white ↑ on matte black)
    tile_r = int(round(sh * 0.332))   # 204
    gap_r = 22
    arr_r_x = gx1 - 92
    draw_transit_arrow(fd, arr_r_x, cy_bot, arr_sz, "up", white)

    right_icons = ("bus", "ferry", "streetcar", "stairs", "elevator")
    # Anchor right edge of elevator tile cleanly beside the right ↑ arrow
    tiles_right_edge = arr_r_x - arr_sz * 0.5 - 38
    tile_r_start_cx = tiles_right_edge - tile_r * 0.5 - (len(right_icons) - 1) * (tile_r + gap_r)
    if tile_r_start_cx - tile_r * 0.5 <= bb_metro[2] + 360:
        raise RuntimeError(f"sign_corridor_metro_exit bottom tiles collide with left side: {tile_r_start_cx} vs {bb_metro}")
    for idx_ic, kind_ic in enumerate(right_icons):
        tcx = tile_r_start_cx + idx_ic * (tile_r + gap_r)
        draw_white_pictogram_tile(fd, tcx, cy_bot, tile_r, kind_ic)

    _composite_opal_glow(img, fg, radius=5.0, alpha_scale=0.22)
    return _finish_lightbox_mask(img, BLADE_CORRIDOR_SIZE, seed=115)


def build_sign_letter_e() -> Image.Image:
    """1:1 Square brushed-aluminum / off-white enamel 'E' station-letter plaque mounted on
    Embarcadero's cantilevered concrete platform wall fins (visible in real photo)."""
    sw, sh = LETTER_E_SIZE[0] * 2, LETTER_E_SIZE[1] * 2
    img = Image.new("RGBA", (sw, sh), (208, 206, 200, 255))
    d = ImageDraw.Draw(img)

    # Subtle concrete-dust / weathered satin enamel variation
    grain = deterministic_grain((sw, sh), seed=131, amplitude=7)
    g_rgb = Image.merge("RGB", (grain, grain, grain))
    pos = ImageChops.subtract(g_rgb, Image.new("RGB", (sw, sh), (128, 128, 128)))
    neg = ImageChops.subtract(Image.new("RGB", (sw, sh), (128, 128, 128)), g_rgb)
    img = ImageChops.subtract(ImageChops.add(img.convert("RGB"), pos), neg).convert("RGBA")
    d = ImageDraw.Draw(img)

    # Crisp dark bevel border + 4 tiny flush corner mounting rivets
    d.rectangle((0, 0, sw - 1, sh - 1), outline=(92, 90, 86, 255), width=10)
    for rx in (52, sw - 52):
        for ry in (52, sh - 52):
            d.ellipse((rx - 12, ry - 12, rx + 12, ry + 12), fill=(154, 152, 146, 255), outline=(88, 86, 82, 255), width=3)

    # Classic stark matte-black bold 'E'
    ef = get_font("sans_bold", int(round(sh * 0.64)))
    draw_tracked_text(d, (sw * 0.50, sh * 0.505), "E", ef, (24, 24, 26, 255), align="center", valign="middle")
    return img.resize(LETTER_E_SIZE, Image.Resampling.LANCZOS)


def build_sign_led_bart() -> Image.Image:
    """1:1 Sleek BART overhead smoked-glass LED train arrival strip (6.4:1, edge-to-edge LED window,
    zero fake printed bezel text or painted screws)."""
    palettes = [
        # 0: Signature BART ruby-red/orange LED diodes (destination + ETA)
        ((220, 26, 10), (255, 58, 22), (255, 208, 152)),
        # 1: Crisp warm amber-orange LED diodes (train length)
        ((232, 86, 12), (255, 138, 28), (255, 228, 168)),
    ]
    rows_spec = [
        ("ANTIOCH", "3 min", "8 CAR", 0, 0, 1),
        ("SFO/MILLBRAE", "6 min", "6 CAR", 0, 0, 1),
    ]
    return render_led_board("", rows_spec, palettes, seed=201, cols=136, size=BLADE_64X1)


def build_sign_led_muni() -> Image.Image:
    """1:1 Photoreal replica of Embarcadero Muni Metro's compact full-color RGB LED overhead display
    (3.2:1, matching Row 4 of real Embarcadero photo):
    - Pure smoked-black RGB LED matrix (ZERO fake printed bezel text or painted screws!)
    - Row 1: Glowing emerald-green 'M' circle + bright white 'OCEAN VIEW' + amber '3 MIN  11 MIN'
    - Row 2: Glowing ocean-blue 'N' circle + bright white 'JUDAH' + amber '6 MIN  14 MIN'
    - Subtle fine physical LED pixel-grid modulation across active glyphs so it reads as a real LED screen."""
    w, h = MUNI_LED_SIZE
    sw, sh = w * 2, h * 2
    img = Image.new("RGBA", (sw, sh), (5, 6, 8, 255))

    # Draw bright full-color Muni LED graphic at 2x
    fg = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    fd = ImageDraw.Draw(fg)

    pad_x = int(round(sw * 0.042))
    r_bul = int(round(sh * 0.165))
    bul_x = pad_x + r_bul
    dest_x = bul_x + r_bul + int(round(sw * 0.032))
    eta_x = int(round(sw * 0.955))

    f_dest = get_font("sans_bold", int(round(sh * 0.175)))
    f_sub = get_font("sans_med", int(round(sh * 0.112)))
    f_eta = get_font("din_bold", int(round(sh * 0.185)))

    entries = [
        (0.285, "M", (24, 178, 108), "OCEAN VIEW", "OUTBOUND  •  2-CAR TRAIN", "3 MIN"),
        (0.730, "N", (32, 118, 224), "JUDAH", "OUTBOUND  •  2-CAR TRAIN", "6 MIN"),
    ]
    for y_frac, code, col, dest, sub, eta in entries:
        cy = int(round(sh * y_frac))
        # Glowing full-color LED circle route bullet
        draw_muni_bullet(fd, bul_x, cy, r_bul, code, col, ring_w=0, font_key="sans_bold")
        draw_tracked_text(fd, (dest_x, cy - int(sh * 0.055)), dest, f_dest, (242, 246, 252, 255), tracking=3.0, align="left", valign="middle")
        draw_tracked_text(fd, (dest_x + 2, cy + int(sh * 0.095)), sub, f_sub, (244, 194, 72, 255), tracking=2.5, align="left", valign="middle")
        draw_tracked_text(fd, (eta_x, cy - int(sh * 0.015)), eta, f_eta, (255, 224, 96, 255), tracking=2.0, align="right", valign="middle")

    # Subtle dark hairline row separator
    fd.rectangle((pad_x, int(sh * 0.505), sw - pad_x, int(sh * 0.512)), fill=(28, 34, 42, 255))

    # Downsample to 1x and apply authentic physical RGB SMD LED pixel-pitch dot grid + subtle optical bloom!
    fg_1x = fg.resize((w, h), Image.Resampling.LANCZOS)
    # Physical fine LED pitch mask (6 px dot pitch -> crisp illuminated SMD diodes with dark micro-gaps)
    pitch = 6
    dot_mask = Image.new("L", (w, h), 58)
    md = ImageDraw.Draw(dot_mask)
    for py in range(0, h, pitch):
        for px in range(0, w, pitch):
            md.ellipse((px + 1, py + 1, px + pitch - 2, py + pitch - 2), fill=255)
    # Modulate foreground LEDs by physical pixel pitch
    r_ch, g_ch, b_ch, a_ch = fg_1x.split()
    a_mod = ImageChops.multiply(a_ch, dot_mask)
    led_dots = Image.merge("RGBA", (r_ch, g_ch, b_ch, a_mod))

    # Soft physical RGB LED halation behind diodes
    bloom = fg_1x.filter(ImageFilter.GaussianBlur(radius=6.0))
    bloom.putalpha(bloom.split()[3].point(lambda v: int(v * 0.42)))

    out = img.resize((w, h), Image.Resampling.LANCZOS)
    # Subtle unlit SMD diode grid floor
    unlit = Image.new("RGBA", (w, h), (10, 12, 15, 255))
    unlit.putalpha(dot_mask.point(lambda v: 90 if v > 128 else 0))
    out.alpha_composite(unlit)
    out.alpha_composite(bloom)
    out.alpha_composite(led_dots)

    od = ImageDraw.Draw(out)
    od.rectangle((0, 0, w - 1, h - 1), outline=(3, 4, 5, 245), width=3)
    return out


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
    return apply_poster_print_finish(base, seed=400, sat_scale=0.87, edge_falloff=0.17, tube_bands=3, tube_contrast=0.028)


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
    return apply_poster_print_finish(base, seed=401, sat_scale=0.86, edge_falloff=0.17, tube_bands=3, tube_contrast=0.028)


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
    return apply_poster_print_finish(base, seed=402, sat_scale=0.87, edge_falloff=0.17, tube_bands=3, tube_contrast=0.028)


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
    return apply_poster_print_finish(base, seed=403, sat_scale=0.88, black_lift=11, white_ceil=224, edge_falloff=0.16, tube_bands=3, tube_contrast=0.024)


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
    return apply_poster_print_finish(base, seed=404, sat_scale=0.87, edge_falloff=0.17, tube_bands=3, tube_contrast=0.028)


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
    return apply_poster_print_finish(base, seed=405, sat_scale=0.87, black_lift=11, white_ceil=224, edge_falloff=0.17, tube_bands=3, tube_contrast=0.026)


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
    return apply_poster_print_finish(out, seed=406, sat_scale=0.90, black_lift=13, white_ceil=222, edge_falloff=0.16, tube_bands=3, tube_contrast=0.026)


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
    return apply_poster_print_finish(out, seed=407, sat_scale=0.90, black_lift=13, white_ceil=222, edge_falloff=0.16, tube_bands=3, tube_contrast=0.026)


# --------------------------------------------------------------------------- vivid color-block corridor gallery posters (1.12:1.50, 1024x1372)

def _make_gallery_color_field(
    size: Tuple[int, int],
    base_rgb: Tuple[int, int, int],
    top_lift: Tuple[int, int, int] = (6, 6, 4),
    bot_shade: Tuple[int, int, int] = (-8, -8, -6),
    seed: int = 440,
) -> Image.Image:
    """Create a rich Swiss silkscreen flat color field with whisper-subtle vertical gallery studio
    tone modulation and tactile paper micro-grain (preserves high saturation)."""
    w, h = size
    strip = Image.new("RGB", (1, h))
    px = strip.load()
    br, bg, bb = base_rgb
    for y in range(h):
        t = y / max(1, h - 1)
        # Gentle smooth top-to-bottom gallery lighting rolloff across paper plane
        u = 1.0 - t
        dr = top_lift[0] * u + bot_shade[0] * t
        dg = top_lift[1] * u + bot_shade[1] * t
        db = top_lift[2] * u + bot_shade[2] * t
        px[0, y] = (
            max(0, min(255, int(round(br + dr)))),
            max(0, min(255, int(round(bg + dg)))),
            max(0, min(255, int(round(bb + db)))),
        )
    rgb = strip.resize((w, h), Image.Resampling.NEAREST)
    # Fine deterministic matte poster-stock fiber tooth
    grain = deterministic_grain((w, h), seed, amplitude=3)
    g_rgb = Image.merge("RGB", (grain, grain, grain))
    pos = ImageChops.subtract(g_rgb, Image.new("RGB", (w, h), (128, 128, 128)))
    neg = ImageChops.subtract(Image.new("RGB", (w, h), (128, 128, 128)), g_rgb)
    rgb = ImageChops.subtract(ImageChops.add(rgb, pos), neg)
    return rgb.convert("RGBA")


def _finish_gallery_poster(img_2x: Image.Image, seed: int) -> Image.Image:
    """Downsample 2x Swiss gallery poster to 1024x1372 (1.12:1.50) and apply vivid-preserving
    slim-frame corridor print finish matching the right-wall gallery row in corridor.jpg."""
    out = img_2x.resize(GALLERY_POSTER_SIZE, Image.Resampling.LANCZOS)
    return apply_poster_print_finish(
        out,
        seed=seed,
        sat_scale=1.02,
        black_lift=8,
        white_ceil=248,
        gamma=0.98,
        cool_tint=(1.00, 1.00, 1.00),
        edge_falloff=0.06,
        tube_bands=2,
        tube_contrast=0.014,
        grain_amp=3,
        shadow_top_px=13,
        shadow_side_px=10,
        shadow_bot_px=10,
    )


def build_poster_gallery_yellow() -> Image.Image:
    """poster_gallery_yellow: Vivid canary-yellow (#f2d027) Swiss-grid San Francisco civic transit
    architecture poster matching the prominent yellow foreground gallery poster in corridor.jpg."""
    sw, sh = GALLERY_POSTER_SIZE[0] * 2, GALLERY_POSTER_SIZE[1] * 2  # 2048 x 2744
    img = _make_gallery_color_field((sw, sh), base_rgb=(242, 208, 39), top_lift=(8, 7, 4), bot_shade=(-10, -10, -4), seed=441)
    d = ImageDraw.Draw(img)

    ink = (20, 21, 24, 255)
    soft_ink = (48, 46, 36, 255)
    grid_col = (212, 178, 22, 255)
    cream = (250, 248, 238, 255)
    m = 136  # crisp Swiss outer margin

    # Subtle Swiss 4-column modular grid hairlines
    col_w = (sw - 2 * m) / 4.0
    for ci in range(1, 4):
        gx = int(round(m + ci * col_w))
        d.line((gx, m, gx, sh - m), fill=grid_col, width=2)

    # Top Swiss index bar & thick modernist black rule
    d.rectangle((m, 128, sw - m, 140), fill=ink)
    draw_tracked_text(d, (m, 188), "SAN FRANCISCO CIVIC TRANSIT ARTS", get_font("sans_bold", 42), ink, tracking=5.5, align="left", valign="middle")
    draw_tracked_text(d, (sw - m, 188), "NO. 01", get_font("din_bold", 46), ink, tracking=4.0, align="right", valign="middle")
    d.line((m, 232, sw - m, 232), fill=ink, width=4)

    # Stacked bold International Typographic Style headline (upper-mid left mass matching corridor.jpg!)
    h_font = get_font("editorial_heavy", 214)
    lines_h = ["BUILT FOR", "THE BAY", "EVERY DAY."]
    hy = 445
    for idx_l, txt in enumerate(lines_h):
        bb = draw_tracked_text(d, (m - 6, hy + idx_l * 224), txt, h_font, ink, tracking=1.0, align="left", valign="middle")
        if bb[2] > sw - m:
            raise RuntimeError(f"poster_gallery_yellow headline line '{txt}' clipped: {bb}")

    # Crisp modernist editorial pull-line beneath headline
    d.rectangle((m, 1084, m + 380, 1098), fill=ink)
    draw_tracked_text(d, (m, 1166), "MARKET STREET SUBWAY  •  CONCOURSE ARCHITECTURE", get_font("sans_bold", 46), soft_ink, tracking=3.0, align="left", valign="middle")
    draw_tracked_text(d, (m, 1230), "FIFTY YEARS OF CIVIC DESIGN, GRANITE & LIGHT", get_font("sans_med", 40), soft_ink, tracking=2.0, align="left", valign="middle")

    # Lower Swiss geometric motif: minimalist San Francisco transit tunnel arch & suspension cables
    # Keeps canary yellow strongly dominant (>78% of canvas!)
    ax_c, ay_b = int(sw * 0.64), 2290
    outer_r = 560
    # Concentric crisp black & cream geometric transit arch bands (semicircle opening downward)
    d.pieslice((ax_c - outer_r, ay_b - outer_r, ax_c + outer_r, ay_b + outer_r), start=180, end=360, fill=ink)
    r_mid = 456
    d.pieslice((ax_c - r_mid, ay_b - r_mid, ax_c + r_mid, ay_b + r_mid), start=180, end=360, fill=(242, 208, 39, 255))
    r_in = 344
    d.pieslice((ax_c - r_in, ay_b - r_in, ax_c + r_in, ay_b + r_in), start=180, end=360, fill=cream)
    r_core = 216
    d.pieslice((ax_c - r_core, ay_b - r_core, ax_c + r_core, ay_b + r_core), start=180, end=360, fill=ink)
    # Minimalist vertical suspension rhythm lines rising left of arch
    for vi in range(5):
        vx = m + vi * 84
        vh_top = 1520 + vi * 78
        d.rectangle((vx, vh_top, vx + 18, ay_b), fill=ink)
    # Crisp horizontal datum line anchoring the geometric composition
    d.rectangle((m, ay_b - 10, sw - m, ay_b + 8), fill=ink)

    # Bottom clean Swiss 2-column gallery footer
    d.ellipse((m, 2402, m + 96, 2498), fill=ink)
    draw_tracked_text(d, (m + 48, 2450), "SF", get_font("sans_bold", 44), (242, 208, 39, 255), tracking=2.0, align="center", valign="middle")
    draw_tracked_text(d, (m + 132, 2426), "EMBARCADERO CONCOURSE GALLERY", get_font("sans_bold", 42), ink, tracking=3.0, align="left", valign="middle")
    draw_tracked_text(d, (m + 132, 2480), "PUBLIC CIVIC EXHIBITION   •   OPEN ALL HOURS", get_font("sans_med", 36), soft_ink, tracking=2.0, align="left", valign="middle")
    draw_tracked_text(d, (sw - m, 2452), "LEVEL -1", get_font("din_bold", 54), ink, tracking=4.0, align="right", valign="middle")
    d.rectangle((m, sh - 138, sw - m, sh - 128), fill=ink)

    return _finish_gallery_poster(img, seed=441)


def build_poster_gallery_magenta() -> Image.Image:
    """poster_gallery_magenta: Vivid hot-magenta (#d92b7a) Swiss-grid San Francisco performing arts
    & design biennial poster matching the bold magenta poster beside yellow in corridor.jpg."""
    sw, sh = GALLERY_POSTER_SIZE[0] * 2, GALLERY_POSTER_SIZE[1] * 2  # 2048 x 2744
    img = _make_gallery_color_field((sw, sh), base_rgb=(217, 43, 122), top_lift=(8, 4, 6), bot_shade=(-12, -5, -8), seed=442)
    d = ImageDraw.Draw(img)

    white = (250, 246, 248, 255)
    blush = (248, 214, 229, 255)
    plum = (132, 16, 70, 255)
    ink = (22, 16, 22, 255)
    m = 136

    # Top crisp Swiss editorial masthead
    d.rectangle((m, 128, sw - m, 138), fill=white)
    draw_tracked_text(d, (m, 188), "SAN FRANCISCO CIVIC ARTS COMMISSION", get_font("sans_bold", 40), white, tracking=5.0, align="left", valign="middle")
    draw_tracked_text(d, (sw - m, 188), "SERIES 02", get_font("din_bold", 44), blush, tracking=4.0, align="right", valign="middle")
    d.line((m, 232, sw - m, 232), fill=blush, width=3)

    # Bold stacked Swiss typographic hierarchy (white + crisp charcoal accent)
    h_font = get_font("editorial_heavy", 232)
    h_sub = get_font("editorial_heavy", 172)
    draw_tracked_text(d, (m - 6, 428), "SOUND", h_font, white, tracking=2.0, align="left", valign="middle")
    draw_tracked_text(d, (m - 6, 654), "& FORM", h_font, ink, tracking=2.0, align="left", valign="middle")
    bb3 = draw_tracked_text(d, (m - 2, 858), "IN THE CITY", h_sub, white, tracking=4.0, align="left", valign="middle")
    if bb3[2] > sw - m:
        raise RuntimeError(f"poster_gallery_magenta headline clipped: {bb3}")

    # Crisp editorial subtitle block
    d.rectangle((m, 992, sw - m, 998), fill=white)
    draw_tracked_text(d, (m, 1054), "AUTUMN CHAMBER MUSIC, ARCHITECTURE & PUBLIC STAGE", get_font("sans_bold", 39), blush, tracking=2.8, align="left", valign="middle")

    # Modernist Bauhaus/Swiss overlapping acoustic quarter-circles & diagonal wave grid (y = 1160..2290)
    # Vibrant hot magenta stays clearly dominant while creating strong graphic silhouette from afar
    gx_r = sw - m
    gy_b = 2270
    # Large deep-plum anchor quarter-circle (lower right)
    r1 = 840
    d.pieslice((gx_r - r1, gy_b - r1, gx_r + r1, gy_b + r1), start=180, end=270, fill=plum)
    # Overlapping crisp white quarter-circle shifted left
    r2 = 590
    d.pieslice((gx_r - 240 - r2, gy_b - r2, gx_r - 240 + r2, gy_b + r2), start=180, end=270, fill=white)
    # Inner magenta knockout disc so the magenta field breathes right through the motif
    r3 = 360
    d.pieslice((gx_r - 240 - r3, gy_b - r3, gx_r - 240 + r3, gy_b + r3), start=180, end=270, fill=(217, 43, 122, 255))
    # Crisp charcoal focal disc floating on Swiss grid intersection
    dcx, dcy, dr = m + 250, 1575, 198
    d.ellipse((dcx - dr, dcy - dr, dcx + dr, dcy + dr), fill=ink)
    d.ellipse((dcx - 66, dcy - 66, dcx + 66, dcy + 66), fill=white)
    # 5 crisp parallel acoustic bars anchoring left column
    for bi in range(5):
        by = 1915 + bi * 64
        bw_bar = 440 - bi * 48
        d.rectangle((m, by, m + bw_bar, by + 26), fill=white if bi % 2 == 0 else ink)

    # Bottom clean Swiss venue & transit schedule grid
    d.rectangle((m, 2345, sw - m, 2353), fill=white)
    draw_tracked_text(d, (m, 2426), "CIVIC AUDITORIUM  •  WAR MEMORIAL PLAZA", get_font("sans_bold", 44), white, tracking=3.2, align="left", valign="middle")
    draw_tracked_text(d, (m, 2492), "OCT 14 – DEC 20   •   FREE EVENING RECITALS", get_font("sans_med", 38), blush, tracking=2.2, align="left", valign="middle")
    draw_tracked_text(d, (m, 2552), "DIRECT VIA MARKET STREET METRO & REGIONAL RAIL", get_font("sans_bold", 34), ink, tracking=3.0, align="left", valign="middle")
    d.rectangle((m, sh - 134, sw - m, sh - 124), fill=ink)

    return _finish_gallery_poster(img, seed=442)


def build_poster_gallery_orange() -> Image.Image:
    """poster_gallery_orange: Warm vermilion-orange (#e85c24) Swiss-grid San Francisco Bay crossing
    & maritime transit poster echoing SF's International Orange heritage and corridor.jpg."""
    sw, sh = GALLERY_POSTER_SIZE[0] * 2, GALLERY_POSTER_SIZE[1] * 2  # 2048 x 2744
    img = _make_gallery_color_field((sw, sh), base_rgb=(232, 92, 36), top_lift=(8, 6, 3), bot_shade=(-12, -8, -4), seed=443)
    d = ImageDraw.Draw(img)

    cream = (250, 246, 236, 255)
    apricot = (252, 212, 186, 255)
    ink = (22, 18, 16, 255)
    rust = (168, 52, 16, 255)
    m = 136

    # Top Swiss masthead
    d.rectangle((m, 128, sw - m, 140), fill=cream)
    draw_tracked_text(d, (m, 188), "SAN FRANCISCO WATERFRONT & MARITIME ARCHIVE", get_font("sans_bold", 38), cream, tracking=4.5, align="left", valign="middle")
    draw_tracked_text(d, (sw - m, 188), "NO. 03", get_font("din_bold", 44), ink, tracking=4.0, align="right", valign="middle")
    d.line((m, 232, sw - m, 232), fill=ink, width=4)

    # Hero Swiss title
    h_font = get_font("editorial_heavy", 218)
    bb1 = draw_tracked_text(d, (m - 6, 428), "CROSSING", h_font, cream, tracking=2.0, align="left", valign="middle")
    bb2 = draw_tracked_text(d, (m - 6, 650), "THE STRAIT", h_font, ink, tracking=1.0, align="left", valign="middle")
    if bb1[2] > sw - m or bb2[2] > sw - m:
        raise RuntimeError(f"poster_gallery_orange headline clipped: {bb1}, {bb2}")

    draw_tracked_text(d, (m, 818), "BRIDGES   •   FERRIES   •   SUBWAY   •   STREETCAR", get_font("sans_bold", 40), apricot, tracking=4.2, align="left", valign="middle")
    d.rectangle((m, 876, sw - m, 884), fill=ink)

    # Bold Swiss geometric bridge tower & Pacific sun disc (y = 980..2260)
    # Deep cream rising sun disc behind stepped art-deco tower silhouette
    sun_cx, sun_cy, sun_r = int(sw * 0.50), 1465, 360
    d.ellipse((sun_cx - sun_r, sun_cy - sun_r, sun_cx + sun_r, sun_cy + sun_r), fill=cream)
    # Subtle burnt-rust coastal horizon band cutting behind tower base
    d.rectangle((m, 2060, sw - m, 2248), fill=rust)
    # Stepped geometric suspension bridge tower centered on sun disc (original abstract Swiss form)
    # Draw diagonal Swiss suspension cable rays BEFORE dark tower legs so they emerge cleanly from tower edges
    tc = sw // 2
    col_off = 164
    deck_y = 2032
    for k in range(1, 5):
        frac = k / 4.0
        # Left span cables
        d.line([(tc - col_off - 42, 1088), (int(m + (tc - col_off - m) * (1.0 - frac * 0.88)), deck_y)], fill=cream, width=10)
        # Right span cables
        d.line([(tc + col_off + 42, 1088), (int(sw - m - (sw - m - (tc + col_off)) * (1.0 - frac * 0.88)), deck_y)], fill=cream, width=10)
    for sx in (-1, 1):
        # Outer stepped art-deco leg
        lx = tc + sx * col_off
        d.rectangle((lx - 58, 1060, lx + 58, 2248), fill=ink)
        d.rectangle((lx - 72, 1340, lx + 72, 2248), fill=ink)
        d.rectangle((lx - 86, 1740, lx + 86, 2248), fill=ink)
    # Horizontal tower cross-struts
    for sy_b, sh_b in ((1115, 58), (1385, 62), (1680, 66), (1995, 74)):
        d.rectangle((tc - col_off - 58, sy_b, tc + col_off + 58, sy_b + sh_b), fill=ink)
    # Crisp horizontal roadway datum spanning across tower
    d.rectangle((m, deck_y, sw - m, deck_y + 28), fill=cream)
    # Geometric bay water stripes below roadway
    for wi in range(3):
        wy = 2116 + wi * 44
        d.rectangle((m + wi * 48, wy, sw - m - wi * 48, wy + 12), fill=apricot)

    # Bottom clean Swiss exhibition footer
    d.rectangle((m, 2340, sw - m, 2348), fill=cream)
    draw_tracked_text(d, (m, 2426), "EMBARCADERO WATERFRONT PAVILION", get_font("sans_bold", 45), cream, tracking=3.2, align="left", valign="middle")
    draw_tracked_text(d, (m, 2492), "THE ENGINEERING & ART OF BAY AREA CROSSINGS", get_font("sans_med", 38), apricot, tracking=1.8, align="left", valign="middle")
    draw_tracked_text(d, (m, 2554), "OPEN DAILY 9 AM – 6 PM   •   STEPS FROM STATION EXIT", get_font("sans_bold", 34), ink, tracking=2.8, align="left", valign="middle")
    d.rectangle((m, sh - 134, sw - m, sh - 124), fill=ink)

    return _finish_gallery_poster(img, seed=443)


def build_poster_gallery_green() -> Image.Image:
    """poster_gallery_green: Fresh sage-lime (#7cc47f) Swiss-grid San Francisco coastal parks
    & car-free greenways poster matching the vivid green gallery poster in corridor.jpg."""
    sw, sh = GALLERY_POSTER_SIZE[0] * 2, GALLERY_POSTER_SIZE[1] * 2  # 2048 x 2744
    img = _make_gallery_color_field((sw, sh), base_rgb=(124, 196, 127), top_lift=(8, 8, 6), bot_shade=(-10, -12, -8), seed=444)
    d = ImageDraw.Draw(img)

    forest = (16, 54, 34, 255)
    pine = (32, 92, 54, 255)
    cream = (246, 248, 240, 255)
    mint = (182, 228, 178, 255)
    m = 136

    # Crisp pale gallery top sky masthead band (subtle echo of the green poster's upper band in corridor.jpg!)
    d.rectangle((0, 0, sw, 470), fill=cream)
    d.rectangle((0, 470, sw, 484), fill=forest)
    draw_tracked_text(d, (m, 152), "SAN FRANCISCO GREENWAYS & PARKS", get_font("sans_bold", 42), forest, tracking=5.0, align="left", valign="middle")
    draw_tracked_text(d, (sw - m, 152), "NO. 04", get_font("din_bold", 46), pine, tracking=4.0, align="right", valign="middle")
    d.line((m, 202, sw - m, 202), fill=forest, width=4)
    draw_tracked_text(d, (m - 6, 336), "PARK TO OCEAN", get_font("editorial_heavy", 184), forest, tracking=2.0, align="left", valign="middle")

    # Dominant lush sage-lime field below (y = 484 .. 2744 -> >82% fresh sage-lime!)
    draw_tracked_text(d, (m, 578), "CAR-FREE COASTAL TRAILS BY METRO & BUS", get_font("sans_bold", 46), forest, tracking=3.5, align="left", valign="middle")
    draw_tracked_text(d, (m, 646), "GOLDEN GATE PARK   •   PRESIDIO   •   LANDS END", get_font("sans_med", 38), pine, tracking=2.8, align="left", valign="middle")
    d.line((m, 706, sw - m, 706), fill=forest, width=4)

    # Minimalist Swiss botanical & coastal hills geometric emblem (y = 820..2260)
    # Layered circular coastal sun + stylized Monterey cypress grove + contour rings
    scx, scy = int(sw * 0.50), 1530
    # Subtle pale-mint concentric topographic contour rings
    for rr in (620, 515, 410):
        d.ellipse((scx - rr, scy - rr, scx + rr, scy + rr), outline=mint, width=10)
    # Crisp cream sun disc on upper right of composition
    d.ellipse((scx + 150, 920, scx + 490, 1260), fill=cream)
    # Layered geometric coastal hill arcs clipped cleanly to Swiss inner margins [m..sw-m, ..2245]
    hills = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    hd = ImageDraw.Draw(hills)
    hd.pieslice((m - 120, 1580, m + 1280, 2980), start=180, end=360, fill=pine)
    hd.pieslice((sw - m - 1180, 1700, sw - m + 140, 3020), start=180, end=360, fill=forest)
    hmask = Image.new("L", (sw, sh), 0)
    ImageDraw.Draw(hmask).rectangle((m, 0, sw - m, 2245), fill=255)
    img.alpha_composite(Image.composite(hills, Image.new("RGBA", (sw, sh), (0, 0, 0, 0)), hmask))
    d = ImageDraw.Draw(img)
    # Subtle crisp geometric cypress canopy circles & vertical trunks standing on the left ridge
    for tx, ty, tr, col_c in ((m + 240, 1460, 148, forest), (m + 455, 1340, 174, pine), (m + 660, 1510, 132, forest)):
        d.rectangle((tx - 16, ty, tx + 16, 2245), fill=forest)
        d.ellipse((tx - tr, ty - tr, tx + tr, ty + tr), fill=col_c)
    # Crisp cream horizon footpath cutting horizontally across the hills
    d.rectangle((m, 2232, sw - m, 2250), fill=cream)

    # Bottom clean Swiss transit-to-parks footer on vibrant sage-lime field
    draw_tracked_text(d, (m, 2376), "RIDE DIRECT FROM EMBARCADERO STATION", get_font("sans_bold", 46), forest, tracking=3.0, align="left", valign="middle")
    draw_tracked_text(d, (m, 2444), "METRO N JUDAH  •  MUNI 5 FULTON  •  WEEKEND PARK SHUTTLE", get_font("sans_med", 36), pine, tracking=1.6, align="left", valign="middle")
    d.rectangle((m, 2514, sw - m, 2524), fill=forest)
    draw_tracked_text(d, (m, 2576), "FREE MAPS AT CONCOURSE INFORMATION KIOSK", get_font("sans_bold", 34), forest, tracking=3.2, align="left", valign="middle")
    d.rounded_rectangle((sw - m - 252, 2546, sw - m, 2608), radius=10, fill=forest)
    draw_tracked_text(d, (sw - m - 126, 2577), "SF PARKS", get_font("din_bold", 36), cream, tracking=3.5, align="center", valign="middle")

    return _finish_gallery_poster(img, seed=444)


# --------------------------------------------------------------------------- transit infrastructure UI & booth textures

def _draw_flush_screw(draw: ImageDraw.ImageDraw, cx: float, cy: float, r: float) -> None:
    """Draw a tiny recessed stainless steel tamper-resistant fastener."""
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(86, 92, 102, 255), outline=(22, 26, 32, 255), width=max(2, int(r * 0.18)))
    ri = r * 0.62
    draw.ellipse((cx - ri, cy - ri, cx + ri, cy + ri), outline=(138, 144, 154, 220), width=max(1, int(r * 0.12)))
    draw.line((cx - r * 0.45, cy - r * 0.22, cx + r * 0.45, cy + r * 0.22), fill=(28, 32, 38, 255), width=max(2, int(r * 0.22)))


def _draw_recessed_panel_shadow(
    img: Image.Image,
    box: Tuple[int, int, int, int],
    top_px: int = 24,
    side_px: int = 16,
    bot_px: int = 12,
    max_alpha: int = 195,
) -> None:
    """Composite a smooth physically recessed inner shadow inside `box` (stronger at top)."""
    x0, y0, x1, y1 = box
    rw, rh = x1 - x0, y1 - y0
    if rw <= 2 or rh <= 2:
        return
    v_strip = Image.new("L", (1, rh), 255)
    vpx = v_strip.load()
    for y in range(rh):
        k = 1.0
        if y < top_px:
            t = 1.0 - (y / float(top_px))
            k = min(k, 1.0 - (max_alpha / 255.0) * (t ** 1.6))
        if (rh - 1 - y) < bot_px:
            t = 1.0 - ((rh - 1 - y) / float(bot_px))
            k = min(k, 1.0 - (max_alpha * 0.55 / 255.0) * (t ** 1.8))
        vpx[0, y] = max(0, min(255, int(round(255.0 * k))))

    h_strip = Image.new("L", (rw, 1), 255)
    hpx = h_strip.load()
    for x in range(rw):
        d_edge = min(x, rw - 1 - x)
        k = 1.0
        if d_edge < side_px:
            t = 1.0 - (d_edge / float(side_px))
            k = 1.0 - (max_alpha * 0.72 / 255.0) * (t ** 1.75)
        hpx[x, 0] = max(0, min(255, int(round(255.0 * k))))

    vis = ImageChops.multiply(
        v_strip.resize((rw, rh), Image.Resampling.NEAREST),
        h_strip.resize((rw, rh), Image.Resampling.NEAREST),
    )
    sh = Image.new("RGBA", (rw, rh), (4, 6, 10, 255))
    sh.putalpha(ImageOps.invert(vis))
    img.alpha_composite(sh, (x0, y0))


def build_sign_tvm_ui() -> Image.Image:
    """Authentic 1:1 San Francisco BART / Clipper Ticket Vending Machine front panel
    (1024x2048 portrait, rendered 2x at 2048x4096):
    - Deep BART/Clipper navy backlit header fascia with cyan + orange/white accent band
    - Recessed dark-bezel interactive touchscreen UI (~42% of height): Add Value, Buy New
      Clipper Card, $5/$10/$20/$40 quick-load buttons, Bay Area Rail fare table,
      ENGLISH / ESPANOL / 中文 selector, and subtle screen glass sheen
    - Brushed stainless steel hardware control deck: prominent circular blue contactless
      TAP CLIPPER CARD NFC target disc, recessed bill acceptor ($1 $5 $10 $20), coin slot,
      chip card & flush stainless ADA keypad, hooded card/receipt & coin return dispensers
    - Dark anodized base kick panel with subtle floor-level scuff gradient
    """
    sw, sh = TVM_SIZE[0] * 2, TVM_SIZE[1] * 2  # 2048 x 4096
    # Satin medium-dark brushed stainless steel chassis (calibrated so emissive=0.55 reads as metal, not glowing white!)
    img = make_brushed_metal((sw, sh), seed=510, base_rgb=(106, 113, 122), streak_amp=7, vertical_shade=0.07)
    d = ImageDraw.Draw(img)

    # Outer folded sheet-metal cabinet side chamfers & subtle machined highlights
    d.rectangle((0, 0, 24, sh), fill=(68, 74, 82, 255))
    d.rectangle((24, 0, 32, sh), fill=(138, 145, 154, 255))
    d.rectangle((sw - 24, 0, sw, sh), fill=(62, 68, 76, 255))
    d.rectangle((sw - 32, 0, sw - 24, sh), fill=(134, 141, 150, 255))
    d.rectangle((0, 0, sw, 22), fill=(52, 58, 66, 255))

    # ------------------------------------------------------------------ Zone 1: Backlit Navy Header Fascia
    hx0, hy0, hx1, hy1 = 56, 48, sw - 56, 594
    # Recessed dark anodized fascia frame
    d.rounded_rectangle((hx0 - 12, hy0 - 12, hx1 + 12, hy1 + 12), radius=24, fill=(14, 18, 25, 255), outline=(146, 154, 164, 255), width=4)

    # Deep BART/Clipper navy backlit polycarbonate panel with internal fluorescent glow gradient
    hdr_panel = Image.new("RGBA", (hx1 - hx0, hy1 - hy0), (14, 32, 62, 255))
    hdr_panel.alpha_composite(make_vertical_scrim(hdr_panel.size, 0.0, 0.55, (28, 64, 114), 24, 110, power=1.1))
    hdr_panel.alpha_composite(make_vertical_scrim(hdr_panel.size, 0.55, 0.90, (10, 22, 44), 0, 95, power=1.2))
    hd = ImageDraw.Draw(hdr_panel)
    hw, hh = hdr_panel.size

    # Signature BART cyan + crisp white hairline + Clipper warm transit orange accent band along fascia base
    hd.rectangle((0, hh - 60, hw, hh - 26), fill=(0, 158, 224, 255))
    hd.rectangle((0, hh - 60, hw, hh - 46), fill=(44, 192, 244, 255))
    hd.rectangle((0, hh - 26, hw, hh - 20), fill=(230, 238, 246, 255))
    hd.rectangle((0, hh - 20, hw, hh), fill=(228, 114, 30, 255))

    # Left original civic twin-rail transit emblem (consistent with sign_embarcadero_bart.png)
    em_x, em_y = 66, 232
    hd.rounded_rectangle((em_x, em_y - 54, em_x + 114, em_y - 14), radius=11, fill=(0, 168, 234, 255))
    hd.rounded_rectangle((em_x + 28, em_y + 14, em_x + 142, em_y + 54), radius=11, fill=(236, 242, 248, 255))
    # Thin vertical architectural divider
    hd.rectangle((248, 86, 253, hh - 96), fill=(68, 102, 144, 255))

    # Crisp backlit header typography with subtle opal acrylic halo
    ht_layer = Image.new("RGBA", (hw, hh), (0, 0, 0, 0))
    htd = ImageDraw.Draw(ht_layer)
    draw_tracked_text(htd, (292, 118), "BAY AREA RAIL   •   CLIPPER", get_font("sans_bold", 48), (110, 208, 248, 255), tracking=7.5, align="left", valign="middle")
    bb_h = draw_tracked_text(htd, (288, 254), "TICKETS & CLIPPER", get_font("sans_bold", 118), (242, 246, 252, 255), tracking=3.5, align="left", valign="middle")
    draw_tracked_text(htd, (292, 388), "ADD VALUE   •   BUY NEW CARD   •   CHECK BALANCE", get_font("sans_med", 40), (178, 208, 234, 255), tracking=4.0, align="left", valign="middle")
    if bb_h[2] > hw - 260:
        raise RuntimeError(f"sign_tvm_ui header text too wide: {bb_h} vs hw={hw}")

    halo = ht_layer.filter(ImageFilter.GaussianBlur(radius=6.0))
    halo.putalpha(halo.split()[3].point(lambda v: int(v * 0.24)))
    hdr_panel.alpha_composite(halo)
    hdr_panel.alpha_composite(ht_layer)
    hd = ImageDraw.Draw(hdr_panel)

    # Right header circular contactless symbol badge
    rcx, rcy, rr = hw - 134, 242, 82
    hd.ellipse((rcx - rr, rcy - rr, rcx + rr, rcy + rr), fill=(10, 48, 92, 255), outline=(42, 184, 240, 255), width=6)
    draw_contactless_icon(hd, rcx - 26, rcy, 52, (238, 246, 252, 255))

    # Mask header to crisp rounded rectangle and paste onto stainless face
    hmask = Image.new("L", (hw, hh), 0)
    ImageDraw.Draw(hmask).rounded_rectangle((0, 0, hw - 1, hh - 1), radius=16, fill=255)
    img.paste(hdr_panel, (hx0, hy0), hmask)
    _draw_recessed_panel_shadow(img, (hx0, hy0, hx1, hy1), top_px=16, side_px=10, bot_px=8, max_alpha=120)
    d = ImageDraw.Draw(img)

    # ------------------------------------------------------------------ Zone 2: Recessed Interactive Touchscreen UI (~42% height)
    bz_x0, bz_y0, bz_x1, bz_y1 = 72, 646, sw - 72, 2368  # 1722 px = 42.0% of 4096
    # Outer metallic bevel & deep recessed charcoal bezel
    d.rounded_rectangle((bz_x0 - 6, bz_y0 - 6, bz_x1 + 6, bz_y1 + 6), radius=34, fill=(58, 64, 72, 255), outline=(148, 156, 166, 255), width=4)
    d.rounded_rectangle((bz_x0, bz_y0, bz_x1, bz_y1), radius=28, fill=(20, 24, 30, 255), outline=(42, 48, 58, 255), width=4)
    # 4 recessed corner bezel fasteners
    for sx in (bz_x0 + 26, bz_x1 - 26):
        for sy in (bz_y0 + 26, bz_y1 - 26):
            _draw_flush_screw(d, sx, sy, 12)

    sx0, sy0, sx1, sy1 = bz_x0 + 52, bz_y0 + 52, bz_x1 - 52, bz_y1 - 52  # 1800 x 1618 LCD viewport
    sc_w, sc_h = sx1 - sx0, sy1 - sy0
    screen = Image.new("RGBA", (sc_w, sc_h), (13, 24, 41, 255))
    screen.alpha_composite(make_vertical_scrim((sc_w, sc_h), 0.0, 1.0, (22, 40, 68), 65, 10, power=1.2))
    sd = ImageDraw.Draw(screen)

    # 2a. Top Touchscreen Status Bar
    bar_h = 104
    sd.rectangle((0, 0, sc_w, bar_h), fill=(9, 18, 32, 255))
    sd.rectangle((0, bar_h - 5, sc_w, bar_h), fill=(0, 158, 224, 255))
    sd.ellipse((46, 38, 74, 66), fill=(42, 218, 118, 255))
    draw_tracked_text(sd, (94, 52), "EMBARCADERO STATION", get_font("sans_bold", 38), (232, 240, 248, 255), tracking=3.0, align="left", valign="middle")
    draw_tracked_text(sd, (sc_w - 46, 52), "BART / CLIPPER KIOSK   •   10:42 AM", get_font("mono_bold", 32), (144, 194, 228, 255), tracking=1.0, align="right", valign="middle")

    # 2b. Kiosk Welcome Prompt
    draw_tracked_text(sd, (sc_w * 0.5, 162), "Tap Your Clipper Card or Choose an Option", get_font("sans_bold", 54), (242, 246, 252, 255), tracking=1.2, align="center", valign="middle")
    draw_tracked_text(sd, (sc_w * 0.5, 222), "Cash, Credit / Debit & Mobile Wallet Accepted   •   No Convenience Fee", get_font("sans_reg", 33), (156, 188, 216, 255), tracking=0.8, align="center", valign="middle")

    # 2c. Two Primary Hero Action Buttons (Add Value / Buy New Clipper Card)
    pad_s = 50
    btn_gap = 38
    btn_w = (sc_w - pad_s * 2 - btn_gap) // 2
    btn_y0, btn_y1 = 274, 562
    # Left Hero Button: ADD VALUE TO CLIPPER
    lx0, lx1 = pad_s, pad_s + btn_w
    sd.rounded_rectangle((lx0, btn_y0, lx1, btn_y1), radius=24, fill=(0, 96, 156, 255), outline=(66, 194, 244, 255), width=5)
    sd.rounded_rectangle((lx0 + 6, btn_y0 + 6, lx1 - 6, btn_y0 + 58), radius=18, fill=(14, 122, 188, 120))
    # Mini Clipper contactless smartcard graphic inside left button
    cx0, cy0, cx1, cy1 = lx0 + 38, btn_y0 + 78, lx0 + 206, btn_y0 + 190
    sd.rounded_rectangle((cx0, cy0, cx1, cy1), radius=14, fill=(10, 56, 102, 255), outline=(146, 222, 248, 255), width=4)
    sd.polygon([(cx0 + 4, cy0 + 64), (cx1 - 4, cy0 + 28), (cx1 - 4, cy0 + 44), (cx0 + 4, cy0 + 80)], fill=(232, 122, 34, 255))
    sd.polygon([(cx0 + 4, cy0 + 82), (cx1 - 4, cy0 + 46), (cx1 - 4, cy1 - 4), (cx0 + 4, cy1 - 4)], fill=(0, 146, 208, 255))
    draw_contactless_icon(sd, cx1 - 42, cy0 + 36, 24, (242, 250, 255, 255))
    draw_tracked_text(sd, (lx0 + 236, btn_y0 + 84), "ADD VALUE TO", get_font("sans_bold", 44), (218, 240, 252, 255), tracking=2.5, align="left", valign="middle")
    draw_tracked_text(sd, (lx0 + 236, btn_y0 + 154), "CLIPPER CARD", get_font("sans_bold", 62), (248, 251, 255, 255), tracking=2.0, align="left", valign="middle")
    draw_tracked_text(sd, (lx0 + 236, btn_y0 + 226), "Load fare or pass onto existing card", get_font("sans_reg", 30), (186, 226, 246, 255), tracking=0.4, align="left", valign="middle")

    # Right Hero Button: BUY NEW CLIPPER CARD
    rx0, rx1 = lx1 + btn_gap, lx1 + btn_gap + btn_w
    sd.rounded_rectangle((rx0, btn_y0, rx1, btn_y1), radius=24, fill=(14, 108, 106, 255), outline=(88, 214, 204, 255), width=5)
    sd.rounded_rectangle((rx0 + 6, btn_y0 + 6, rx1 - 6, btn_y0 + 58), radius=18, fill=(24, 136, 132, 120))
    # Crisp circular '+' new card badge
    pcx, pcy, pr = rx0 + 114, btn_y0 + 134, 60
    sd.ellipse((pcx - pr, pcy - pr, pcx + pr, pcy + pr), fill=(8, 72, 74, 255), outline=(142, 236, 226, 255), width=5)
    sd.rectangle((pcx - 28, pcy - 7, pcx + 28, pcy + 7), fill=(246, 252, 250, 255))
    sd.rectangle((pcx - 7, pcy - 28, pcx + 7, pcy + 28), fill=(246, 252, 250, 255))
    draw_tracked_text(sd, (rx0 + 210, btn_y0 + 84), "BUY NEW", get_font("sans_bold", 44), (214, 244, 240, 255), tracking=2.5, align="left", valign="middle")
    draw_tracked_text(sd, (rx0 + 210, btn_y0 + 154), "CLIPPER CARD", get_font("sans_bold", 62), (248, 252, 252, 255), tracking=2.0, align="left", valign="middle")
    draw_tracked_text(sd, (rx0 + 210, btn_y0 + 226), "$3.00 card fee + initial transit value", get_font("sans_reg", 30), (186, 236, 230, 255), tracking=0.4, align="left", valign="middle")

    # 2d. Quick-Add Dollar Preset Buttons ($5, $10, $20, $40)
    draw_tracked_text(sd, (pad_s, 612), "QUICK ADD VALUE", get_font("sans_bold", 33), (124, 194, 232, 255), tracking=5.5, align="left", valign="middle")
    q_gap = 28
    q_w = (sc_w - pad_s * 2 - q_gap * 3) // 4
    qy0, qy1 = 648, 822
    presets = [
        ("$5", "SINGLE TRIP", False),
        ("$10", "ROUND TRIP", False),
        ("$20", "POPULAR", True),
        ("$40", "COMMUTER", False),
    ]
    for qi, (amt, tag, active) in enumerate(presets):
        qx0 = pad_s + qi * (q_w + q_gap)
        qx1 = qx0 + q_w
        fill_c = (18, 72, 118, 255) if active else (20, 38, 62, 255)
        out_c = (62, 194, 246, 255) if active else (72, 108, 146, 255)
        sd.rounded_rectangle((qx0, qy0, qx1, qy1), radius=20, fill=fill_c, outline=out_c, width=5 if active else 4)
        if active:
            sd.rounded_rectangle((qx0 + 6, qy0 + 6, qx1 - 6, qy0 + 36), radius=14, fill=(38, 120, 178, 110))
        draw_tracked_text(sd, ((qx0 + qx1) * 0.5, qy0 + 70), amt, get_font("din_bold", 84), (246, 250, 254, 255), tracking=2.0, align="center", valign="middle")
        tag_col = (128, 218, 248, 255) if active else (150, 178, 206, 255)
        draw_tracked_text(sd, ((qx0 + qx1) * 0.5, qy0 + 138), tag, get_font("sans_bold", 26), tag_col, tracking=4.0, align="center", valign="middle")

    # 2e. Bay Area Rail Fare Reference Table Readout
    tx0, ty0, tx1, ty1 = pad_s, 864, sc_w - pad_s, 1344
    sd.rounded_rectangle((tx0, ty0, tx1, ty1), radius=20, fill=(9, 17, 30, 255), outline=(52, 82, 116, 255), width=4)
    # Table header
    sd.rounded_rectangle((tx0, ty0, tx1, ty0 + 72), radius=20, fill=(18, 38, 66, 255))
    sd.rectangle((tx0, ty0 + 44, tx1, ty0 + 72), fill=(18, 38, 66, 255))
    draw_tracked_text(sd, (tx0 + 34, ty0 + 36), "BAY AREA RAIL FARES FROM EMBARCADERO", get_font("sans_bold", 32), (132, 206, 244, 255), tracking=3.5, align="left", valign="middle")
    draw_tracked_text(sd, (tx1 - 270, ty0 + 36), "ONE-WAY", get_font("sans_bold", 28), (168, 202, 228, 255), tracking=2.5, align="right", valign="middle")
    draw_tracked_text(sd, (tx1 - 38, ty0 + 36), "ROUND TRIP", get_font("sans_bold", 28), (168, 202, 228, 255), tracking=2.5, align="right", valign="middle")

    fare_rows = [
        ((0, 152, 218), "SF Local  (Montgomery • Powell • Civic Ctr)", "$2.40", "$4.80"),
        ((242, 194, 24), "Oakland / Downtown Berkeley (Transbay)", "$4.25", "$8.50"),
        ((48, 164, 72), "Daly City / Balboa Park / Colma", "$3.85", "$7.70"),
        ((218, 42, 46), "SFO International Airport (Direct)", "$10.55", "$21.10"),
        ((232, 138, 0), "Muni Metro Single Ride (Level -2)", "$2.50", "2-HR XFER"),
    ]
    row_h = 80
    for ri, (dot_c, dest, ow, rt) in enumerate(fare_rows):
        ry0 = ty0 + 76 + ri * row_h
        if ri % 2 == 1:
            sd.rectangle((tx0 + 4, ry0, tx1 - 4, ry0 + row_h), fill=(14, 25, 42, 255))
        if ri > 0:
            sd.line((tx0 + 26, ry0, tx1 - 26, ry0), fill=(30, 48, 72, 255), width=2)
        rmid = ry0 + row_h * 0.5
        sd.ellipse((tx0 + 34, rmid - 11, tx0 + 56, rmid + 11), fill=dot_c + (255,))
        draw_tracked_text(sd, (tx0 + 76, rmid), dest, get_font("sans_med", 34), (222, 232, 242, 255), tracking=0.4, align="left", valign="middle")
        draw_tracked_text(sd, (tx1 - 270, rmid), ow, get_font("mono_bold", 34), (242, 248, 252, 255), tracking=0.5, align="right", valign="middle")
        draw_tracked_text(sd, (tx1 - 38, rmid), rt, get_font("mono_reg", 32), (146, 198, 228, 255), tracking=0.5, align="right", valign="middle")

    # 2f. Bottom Language Selector (ENGLISH / ESPANOL / 中文) + Utility Buttons
    ly0, ly1 = 1404, 1528
    # Language pills on left
    lang_specs = [
        (pad_s, pad_s + 278, "ENGLISH", "sans_bold", 38, True),
        (pad_s + 300, pad_s + 578, "ESPAÑOL", "sans_bold", 38, False),
        (pad_s + 600, pad_s + 812, "中文", "cjk_bold", 44, False),
    ]
    for lx_a, lx_b, lbl, fstyle, fsz, is_active in lang_specs:
        fc = (0, 134, 198, 255) if is_active else (20, 38, 62, 255)
        oc = (96, 212, 250, 255) if is_active else (76, 110, 148, 255)
        sd.rounded_rectangle((lx_a, ly0, lx_b, ly1), radius=18, fill=fc, outline=oc, width=4)
        draw_tracked_text(sd, ((lx_a + lx_b) * 0.5, (ly0 + ly1) * 0.5), lbl, get_font(fstyle, fsz), (244, 248, 252, 255), tracking=2.0, align="center", valign="middle")

    # Right secondary utility buttons
    cb_x0, cb_x1 = sc_w - pad_s - 660, sc_w - pad_s - 290
    sd.rounded_rectangle((cb_x0, ly0, cb_x1, ly1), radius=18, fill=(18, 34, 56, 255), outline=(80, 124, 166, 255), width=4)
    draw_tracked_text(sd, ((cb_x0 + cb_x1) * 0.5, (ly0 + ly1) * 0.5), "CHECK BALANCE", get_font("sans_bold", 32), (218, 236, 248, 255), tracking=2.0, align="center", valign="middle")

    ada_x0, ada_x1 = sc_w - pad_s - 266, sc_w - pad_s
    sd.rounded_rectangle((ada_x0, ly0, ada_x1, ly1), radius=18, fill=(16, 46, 78, 255), outline=(66, 174, 228, 255), width=4)
    draw_tracked_text(sd, ((ada_x0 + ada_x1) * 0.5, (ly0 + ly1) * 0.5), "ADA AUDIO", get_font("sans_bold", 32), (144, 220, 250, 255), tracking=2.0, align="center", valign="middle")

    # Subtle protective laminated glass diagonal reflection sheen across touchscreen
    sheen = Image.new("RGBA", (sc_w, sc_h), (0, 0, 0, 0))
    shd = ImageDraw.Draw(sheen)
    shd.polygon([(sc_w * 0.14, 0), (sc_w * 0.34, 0), (sc_w * 0.08, sc_h), (-sc_w * 0.10, sc_h)], fill=(195, 222, 246, 16))
    shd.polygon([(sc_w * 0.62, 0), (sc_w * 0.72, 0), (sc_w * 0.46, sc_h), (sc_w * 0.36, sc_h)], fill=(195, 222, 246, 10))
    sheen = sheen.filter(ImageFilter.GaussianBlur(radius=28))
    screen.alpha_composite(sheen)

    # Paste LCD cleanly into recessed bezel + cast inner bezel overhang shadow
    smask = Image.new("L", (sc_w, sc_h), 0)
    ImageDraw.Draw(smask).rounded_rectangle((0, 0, sc_w - 1, sc_h - 1), radius=12, fill=255)
    img.paste(screen, (sx0, sy0), smask)
    _draw_recessed_panel_shadow(img, (sx0, sy0, sx1, sy1), top_px=26, side_px=16, bot_px=14, max_alpha=185)
    d = ImageDraw.Draw(img)

    # ------------------------------------------------------------------ Zone 3: Brushed Stainless Hardware Control Deck
    # Horizontal stainless sheet-metal seam separating screen housing from payment hardware deck
    d.rectangle((34, 2410, sw - 34, 2417), fill=(42, 47, 54, 255))
    d.rectangle((34, 2417, sw - 34, 2423), fill=(138, 146, 156, 255))

    # 3a. LEFT MODULE: Prominent Circular Blue Contactless TAP CLIPPER CARD NFC Reader Pad
    nx0, ny0, nx1, ny1 = 88, 2462, 996, 3092
    d.rounded_rectangle((nx0 - 5, ny0 - 5, nx1 + 5, ny1 + 5), radius=30, fill=(46, 52, 60, 255), outline=(142, 150, 160, 255), width=3)
    d.rounded_rectangle((nx0, ny0, nx1, ny1), radius=26, fill=(20, 24, 31, 255), outline=(54, 62, 74, 255), width=4)
    for sx in (nx0 + 30, nx1 - 30):
        for sy in (ny0 + 30, ny1 - 30):
            _draw_flush_screw(d, sx, sy, 11)

    draw_tracked_text(d, ((nx0 + nx1) * 0.5, ny0 + 62), "TAP CLIPPER CARD", get_font("sans_bold", 48), (236, 242, 248, 255), tracking=3.5, align="center", valign="middle")
    draw_tracked_text(d, ((nx0 + nx1) * 0.5, ny0 + 114), "HOLD FLAT ON BLUE TARGET", get_font("sans_med", 28), (132, 194, 234, 255), tracking=3.5, align="center", valign="middle")

    # Prominent circular deep-blue contactless Clipper target disc with glowing cyan LED ring
    tcx, tcy, tr = (nx0 + nx1) * 0.5, ny0 + 350, 192
    # Soft cyan halo around target ring
    ring_glow = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    rgd = ImageDraw.Draw(ring_glow)
    rgd.ellipse((tcx - tr - 10, tcy - tr - 10, tcx + tr + 10, tcy + tr + 10), outline=(0, 184, 242, 140), width=18)
    ring_glow = ring_glow.filter(ImageFilter.GaussianBlur(radius=14))
    img.alpha_composite(ring_glow)
    d = ImageDraw.Draw(img)

    d.ellipse((tcx - tr, tcy - tr, tcx + tr, tcy + tr), fill=(0, 166, 230, 255))
    d.ellipse((tcx - (tr - 12), tcy - (tr - 12), tcx + (tr - 12), tcy + (tr - 12)), fill=(8, 36, 72, 255))
    d.ellipse((tcx - (tr - 22), tcy - (tr - 22), tcx + (tr - 22), tcy + (tr - 22)), fill=(0, 90, 156, 255))
    d.ellipse((tcx - (tr - 48), tcy - (tr - 48), tcx + (tr - 48), tcy + (tr - 48)), fill=(10, 114, 182, 255), outline=(112, 212, 248, 220), width=4)
    # Concentric contactless waves optically centered inside target disc
    draw_contactless_icon(d, tcx - 40, tcy - 14, 86, (242, 248, 252, 255))
    draw_tracked_text(d, (tcx, tcy + 98), "TAP HERE", get_font("sans_bold", 28), (222, 242, 252, 255), tracking=5.0, align="center", valign="middle")

    # Bottom 4 contactless reader status LEDs (1 lit emerald green ready + 3 unlit)
    led_y = ny1 - 42
    for li in range(4):
        lx = tcx - 90 + li * 60
        if li == 0:
            d.ellipse((lx - 13, led_y - 13, lx + 13, led_y + 13), fill=(36, 218, 114, 255), outline=(142, 248, 186, 255), width=3)
        else:
            d.ellipse((lx - 11, led_y - 11, lx + 11, led_y + 11), fill=(32, 38, 46, 255), outline=(66, 74, 86, 255), width=2)

    # 3b. RIGHT UPPER MODULE: Recessed Banknote / Bill Acceptor ($1  $5  $10  $20)
    bx0, by0, bx1, by1 = 1044, 2462, sw - 88, 2758
    d.rounded_rectangle((bx0 - 5, by0 - 5, bx1 + 5, by1 + 5), radius=26, fill=(46, 52, 60, 255), outline=(142, 150, 160, 255), width=3)
    d.rounded_rectangle((bx0, by0, bx1, by1), radius=22, fill=(22, 26, 33, 255), outline=(56, 64, 76, 255), width=4)
    draw_tracked_text(d, (bx0 + 44, by0 + 54), "INSERT BILLS", get_font("sans_bold", 42), (232, 238, 244, 255), tracking=3.5, align="left", valign="middle")
    # Crisp banknote denomination pills ($1  $5  $10  $20)
    dx_cur = bx1 - 40
    for denom in reversed(("$1", "$5", "$10", "$20")):
        pw = 96 if len(denom) == 3 else 78
        d.rounded_rectangle((dx_cur - pw, by0 + 30, dx_cur, by0 + 78), radius=10, fill=(22, 74, 52, 255), outline=(72, 164, 118, 230), width=3)
        draw_tracked_text(d, (dx_cur - pw * 0.5, by0 + 54), denom, get_font("din_bold", 34), (226, 244, 234, 255), tracking=1.0, align="center", valign="middle")
        dx_cur -= pw + 14

    # Recessed metallic bill-entry throat bezel & pitch-black horizontal slot + emerald entry chevrons
    fx0, fy0, fx1, fy1 = bx0 + 76, by0 + 116, bx1 - 76, by1 - 36
    d.rounded_rectangle((fx0, fy0, fx1, fy1), radius=18, fill=(38, 43, 52, 255), outline=(92, 100, 112, 255), width=4)
    d.polygon([(fx0 + 18, fy0 + 18), (fx1 - 18, fy0 + 18), (fx1 - 44, fy0 + 52), (fx0 + 44, fy0 + 52)], fill=(18, 21, 26, 255))
    d.polygon([(fx0 + 44, fy1 - 52), (fx1 - 44, fy1 - 52), (fx1 - 18, fy1 - 18), (fx0 + 18, fy1 - 18)], fill=(54, 60, 70, 255))
    # Deep pitch-black bill insertion mouth
    d.rounded_rectangle((fx0 + 48, (fy0 + fy1) * 0.5 - 16, fx1 - 48, (fy0 + fy1) * 0.5 + 16), radius=6, fill=(4, 5, 8, 255), outline=(74, 82, 94, 255), width=2)
    # Glowing emerald directional entry chevrons on bezel
    for cx_arr in (fx0 + 130, (fx0 + fx1) * 0.5, fx1 - 130):
        ay = fy1 - 24
        d.polygon([(cx_arr - 16, ay + 8), (cx_arr, ay - 10), (cx_arr + 16, ay + 8)], fill=(48, 216, 126, 255))

    # 3c. RIGHT MIDDLE MODULE: Coin Slot & Return (Left) + EMV Card & Flush ADA Steel Keypad (Right)
    # Left sub-module: Coin entry + return button
    cx0, cy0, cx1, cy1 = 1044, 2790, 1456, 3092
    d.rounded_rectangle((cx0 - 4, cy0 - 4, cx1 + 4, cy1 + 4), radius=24, fill=(46, 52, 60, 255), outline=(142, 150, 160, 255), width=3)
    d.rounded_rectangle((cx0, cy0, cx1, cy1), radius=20, fill=(22, 26, 33, 255), outline=(56, 64, 76, 255), width=4)
    draw_tracked_text(d, ((cx0 + cx1) * 0.5, cy0 + 44), "COINS", get_font("sans_bold", 36), (232, 238, 244, 255), tracking=3.5, align="center", valign="middle")
    draw_tracked_text(d, ((cx0 + cx1) * 0.5, cy0 + 84), "5¢  10¢  25¢  $1", get_font("sans_med", 26), (156, 174, 194, 255), tracking=1.5, align="center", valign="middle")
    # Machined stainless coin entry bezel + vertical slot
    cs_cx, cs_cy = cx0 + 118, cy0 + 196
    d.rounded_rectangle((cs_cx - 48, cs_cy - 76, cs_cx + 48, cs_cy + 76), radius=18, fill=(116, 124, 134, 255), outline=(168, 176, 186, 255), width=4)
    d.rounded_rectangle((cs_cx - 26, cs_cy - 54, cs_cx + 26, cs_cy + 54), radius=10, fill=(38, 43, 50, 255))
    d.rounded_rectangle((cs_cx - 9, cs_cy - 44, cs_cx + 9, cs_cy + 44), radius=4, fill=(4, 5, 7, 255))
    # Stainless coin-return push lever button beside coin slot
    rb_x0, rb_y0, rb_x1, rb_y1 = cx0 + 210, cy0 + 132, cx1 - 34, cy0 + 260
    d.rounded_rectangle((rb_x0, rb_y0, rb_x1, rb_y1), radius=14, fill=(84, 92, 102, 255), outline=(148, 156, 166, 255), width=4)
    d.rounded_rectangle((rb_x0 + 10, rb_y0 + 10, rb_x1 - 10, rb_y1 - 10), radius=9, fill=(58, 64, 74, 255))
    draw_tracked_text(d, ((rb_x0 + rb_x1) * 0.5, (rb_y0 + rb_y1) * 0.5 - 14), "COIN", get_font("sans_bold", 26), (222, 228, 236, 255), tracking=2.0, align="center", valign="middle")
    draw_tracked_text(d, ((rb_x0 + rb_x1) * 0.5, (rb_y0 + rb_y1) * 0.5 + 18), "RETURN", get_font("sans_bold", 24), (194, 202, 212, 255), tracking=1.5, align="center", valign="middle")

    # Right sub-module: EMV Chip Card Slot + Recessed Flush Brushed-Steel ADA Keypad
    kx0, ky0, kx1, ky1 = 1484, 2790, sw - 88, 3092
    d.rounded_rectangle((kx0 - 4, ky0 - 4, kx1 + 4, ky1 + 4), radius=24, fill=(46, 52, 60, 255), outline=(142, 150, 160, 255), width=3)
    d.rounded_rectangle((kx0, ky0, kx1, ky1), radius=20, fill=(22, 26, 33, 255), outline=(56, 64, 76, 255), width=4)
    draw_tracked_text(d, ((kx0 + kx1) * 0.5, ky0 + 40), "CREDIT / DEBIT", get_font("sans_bold", 32), (232, 238, 244, 255), tracking=3.0, align="center", valign="middle")
    # Recessed EMV chip-card insertion slot with subtle blue illuminated lip
    d.rounded_rectangle((kx0 + 34, ky0 + 68, kx1 - 34, ky0 + 108), radius=10, fill=(38, 46, 58, 255), outline=(58, 164, 220, 220), width=3)
    d.rounded_rectangle((kx0 + 52, ky0 + 80, kx1 - 52, ky0 + 96), radius=4, fill=(4, 5, 8, 255))

    # Recessed flush brushed-steel 4x3 ADA keypad (clean laser-etched stainless membrane keys)
    kp_x0, kp_y0, kp_x1, kp_y1 = kx0 + 36, ky0 + 122, kx1 - 36, ky1 - 22
    d.rounded_rectangle((kp_x0, kp_y0, kp_x1, kp_y1), radius=10, fill=(32, 36, 44, 255), outline=(74, 82, 94, 255), width=2)
    keys = [
        ("1", None), ("2", None), ("3", None), ("X", (196, 52, 48)),
        ("4", None), ("5", None), ("6", None), ("<", (218, 164, 34)),
        ("7", None), ("8", None), ("9", None), ("OK", (34, 154, 86)),
    ]
    kw = (kp_x1 - kp_x0 - 26) / 4.0
    kh = (kp_y1 - kp_y0 - 20) / 3.0
    kf = get_font("din_bold", 25)
    for idx_k, (klbl, kcol) in enumerate(keys):
        kr, kc = divmod(idx_k, 4)
        rx_a = kp_x0 + 8 + kc * (kw + 3.2)
        ry_a = kp_y0 + 6 + kr * (kh + 3.2)
        rx_b = rx_a + kw - 3
        ry_b = ry_a + kh - 3
        d.rounded_rectangle((rx_a, ry_a, rx_b, ry_b), radius=6, fill=(72, 78, 88, 255), outline=(112, 118, 128, 255), width=2)
        if kcol is not None:
            d.rectangle((rx_a + 10, ry_b - 9, rx_b - 10, ry_b - 4), fill=kcol + (255,))
        draw_tracked_text(d, ((rx_a + rx_b) * 0.5, (ry_a + ry_b) * 0.5 - (2 if kcol else 0)), klbl, kf, (232, 238, 244, 255), align="center", valign="middle")

    # 3d. LOWER FULL-WIDTH DISPENSER DECK: Card/Receipt Hopper + Coin Change Cup
    dy0, dy1 = 3132, 3466
    # Left: Card & Receipt Dispenser Hopper
    dx0_l, dx1_l = 88, 1172
    draw_tracked_text(d, (dx0_l + 6, dy0 + 18), "TAKE CLIPPER CARD & RECEIPT", get_font("sans_bold", 34), (24, 30, 38, 255), tracking=3.5, align="left", valign="middle")
    hx_a, hy_a, hx_b, hy_b = dx0_l, dy0 + 48, dx1_l, dy1
    d.rounded_rectangle((hx_a - 4, hy_a - 4, hx_b + 4, hy_b + 4), radius=24, fill=(42, 48, 56, 255), outline=(146, 154, 164, 255), width=3)
    d.rounded_rectangle((hx_a, hy_a, hx_b, hy_b), radius=20, fill=(14, 17, 22, 255), outline=(58, 64, 74, 255), width=4)
    # Inner angled brushed stainless retrieval basin floor
    d.polygon([(hx_a + 24, hy_b - 16), (hx_b - 24, hy_b - 16), (hx_b - 58, hy_a + 112), (hx_a + 58, hy_a + 112)], fill=(54, 60, 68, 255))
    d.line((hx_a + 58, hy_a + 112, hx_b - 58, hy_a + 112), fill=(88, 96, 108, 255), width=4)
    # Recessed horizontal card/receipt ejection slot with gentle emerald status bar
    d.rounded_rectangle((hx_a + 140, hy_a + 54, hx_b - 140, hy_a + 78), radius=6, fill=(4, 5, 7, 255))
    d.rectangle((hx_a + 180, hy_a + 44, hx_b - 180, hy_a + 50), fill=(36, 188, 112, 210))
    _draw_recessed_panel_shadow(img, (hx_a + 8, hy_a + 8, hx_b - 8, hy_b - 8), top_px=64, side_px=26, bot_px=14, max_alpha=215)
    d = ImageDraw.Draw(img)

    # Right: Stainless Coin Return Hopper
    dx0_r, dx1_r = 1228, sw - 88
    draw_tracked_text(d, (dx0_r + 6, dy0 + 18), "CHANGE & COIN RETURN", get_font("sans_bold", 34), (24, 30, 38, 255), tracking=3.5, align="left", valign="middle")
    cx_a, cy_a, cx_b, cy_b = dx0_r, dy0 + 48, dx1_r, dy1
    d.rounded_rectangle((cx_a - 4, cy_a - 4, cx_b + 4, cy_b + 4), radius=24, fill=(42, 48, 56, 255), outline=(146, 154, 164, 255), width=3)
    d.rounded_rectangle((cx_a, cy_a, cx_b, cy_b), radius=20, fill=(14, 17, 22, 255), outline=(58, 64, 74, 255), width=4)
    # Hinged stainless flap & angled change bowl inside
    d.rounded_rectangle((cx_a + 32, cy_a + 24, cx_b - 32, cy_a + 126), radius=12, fill=(46, 52, 60, 255), outline=(74, 82, 92, 255), width=3)
    d.polygon([(cx_a + 26, cy_b - 16), (cx_b - 26, cy_b - 16), (cx_b - 58, cy_a + 148), (cx_a + 58, cy_a + 148)], fill=(60, 66, 76, 255))
    _draw_recessed_panel_shadow(img, (cx_a + 8, cy_a + 8, cx_b - 8, cy_b - 8), top_px=58, side_px=24, bot_px=16, max_alpha=210)
    d = ImageDraw.Draw(img)

    # ------------------------------------------------------------------ Zone 4: Dark Anodized Base Kick Panel
    kick_y0 = 3524
    # Raised horizontal brushed stainless bumper rail
    d.rectangle((24, kick_y0 - 16, sw - 24, kick_y0 + 14), fill=(128, 136, 146, 255))
    d.rectangle((24, kick_y0 - 16, sw - 24, kick_y0 - 10), fill=(158, 166, 176, 255))
    d.rectangle((24, kick_y0 + 10, sw - 24, kick_y0 + 18), fill=(36, 40, 48, 255))

    kick = make_brushed_metal((sw - 48, sh - (kick_y0 + 18)), seed=511, base_rgb=(26, 30, 37), streak_amp=4, vertical_shade=0.14)
    kick.alpha_composite(make_vertical_scrim(kick.size, 0.50, 1.0, (8, 10, 14), 0, 125, power=1.4))
    img.paste(kick, (24, kick_y0 + 18))
    d = ImageDraw.Draw(img)

    # Clean civic transit service stencil & ADA notice on kick panel
    draw_tracked_text(
        d,
        (sw * 0.5, kick_y0 + 110),
        "BAY AREA RAIL   •   TVM UNIT E-02   •   ADA ACCESSIBLE   •   DIAL 511 FOR ASSISTANCE",
        get_font("sans_med", 29),
        (114, 128, 144, 255),
        tracking=3.2,
        align="center",
        valign="middle",
    )
    # Recessed lower maintenance door seam + 2 flush security latches
    d.rounded_rectangle((88, kick_y0 + 168, sw - 88, sh - 68), radius=14, outline=(14, 17, 22, 255), width=5)
    for sx in (148, sw - 148):
        _draw_flush_screw(d, sx, kick_y0 + 224, 14)
        _draw_flush_screw(d, sx, sh - 122, 14)

    out = img.resize(TVM_SIZE, Image.Resampling.LANCZOS)
    return apply_backlit_finish(
        out,
        seed=512,
        edge_falloff=0.08,
        tube_bands=0,
        tube_contrast=0.0,
        grain_amp=2,
        gasket_px=12,
        gasket_alpha=175,
        warm_tint=(0.985, 0.996, 1.008),
    )


def build_sign_agent_booth() -> Image.Image:
    """1:1 BART Station Agent booth backlit overhead fascia (7:1):
    Dead-flat pure opaque matte-black acrylic face with crisp centered white 'STATION AGENT'
    only — zero fake logos, zero cyan racing stripes, zero '(i)' badge, zero painted border."""
    sw, sh = BLADE_7X1[0] * 2, BLADE_7X1[1] * 2
    img = _matte_black_lightbox((sw, sh))
    fg = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    fd = ImageDraw.Draw(fg)

    f_main = get_font("transit_bold", int(round(sh * 0.42)))
    draw_tracked_text(
        fd,
        (sw * 0.50, sh * 0.50),
        "STATION AGENT",
        f_main,
        (244, 245, 247, 255),
        tracking=12.0,
        align="center",
        valign="middle",
    )
    _composite_opal_glow(img, fg, radius=5.0, alpha_scale=0.22)
    return _finish_lightbox_mask(img, BLADE_7X1, seed=521)


def build_sign_booth_monitor() -> Image.Image:
    """Dark-mode transit operations telemetry screen for the dual monitors inside the
    Station Agent Booth (1024x1024 square, rendered 2x at 2048x2048):
    - Schematic Embarcadero concourse faregate arrays (East/West) + Muni & BART track/platform status
    - Live BART & Muni Metro train ETA & headway telemetry table
    - 2x2 low-light monochrome station CCTV camera monitor grid + escalator/elevator/call-box status
    """
    sw, sh = SQUARE_SIZE[0] * 2, SQUARE_SIZE[1] * 2  # 2048 x 2048
    img = Image.new("RGBA", (sw, sh), (18, 21, 27, 255))
    d = ImageDraw.Draw(img)

    # Outer matte charcoal monitor bezel + power indicator LED
    d.rectangle((0, 0, sw - 1, sh - 1), fill=(20, 23, 29, 255), outline=(46, 52, 62, 255), width=6)
    d.ellipse((sw - 58, sh - 22, sw - 42, sh - 6), fill=(40, 224, 120, 255))

    pad = 30
    vx0, vy0, vx1, vy1 = pad, pad, sw - pad, sh - pad  # 1988 x 1988 display viewport
    vw, vh = vx1 - vx0, vy1 - vy0
    ui = Image.new("RGBA", (vw, vh), (9, 14, 22, 255))
    ud = ImageDraw.Draw(ui)

    # Subtle dark ops background gridlines
    for gx in range(64, vw, 64):
        ud.line((gx, 0, gx, vh), fill=(14, 21, 33, 255), width=1)
    for gy in range(64, vh, 64):
        ud.line((0, gy, vw, gy), fill=(14, 21, 33, 255), width=1)

    # ------------------------------------------------------------------ Top Telemetry Bar
    ud.rectangle((0, 0, vw, 108), fill=(14, 23, 37, 255))
    ud.rectangle((0, 0, vw, 6), fill=(0, 174, 238, 255))
    ud.rectangle((0, 105, vw, 108), fill=(36, 62, 92, 255))

    # Left OPS badge & console ID
    ud.rounded_rectangle((28, 24, 198, 84), radius=10, fill=(0, 138, 198, 255))
    draw_tracked_text(ud, (113, 54), "OPS-CTRL", get_font("mono_bold", 28), (246, 250, 254, 255), tracking=1.0, align="center", valign="middle")
    draw_tracked_text(ud, (224, 54), "EMBARCADERO STATION   •   AGENT CONSOLE 01", get_font("sans_bold", 34), (226, 236, 246, 255), tracking=2.5, align="left", valign="middle")

    # Right nominal status pill + live clock
    ud.rounded_rectangle((vw - 610, 26, vw - 294, 82), radius=10, fill=(14, 58, 42, 255), outline=(44, 206, 126, 255), width=3)
    ud.ellipse((vw - 588, 44, vw - 568, 64), fill=(52, 236, 138, 255))
    draw_tracked_text(ud, (vw - 554, 54), "ALL NOMINAL", get_font("mono_bold", 28), (156, 244, 194, 255), tracking=1.0, align="left", valign="middle")
    draw_tracked_text(ud, (vw - 32, 54), "10:42:18 PST", get_font("mono_bold", 34), (118, 208, 246, 255), tracking=1.0, align="right", valign="middle")

    # ------------------------------------------------------------------ Panel 1 (Top): Schematic Faregates & Platform Array
    p1x0, p1y0, p1x1, p1y1 = 26, 130, vw - 26, 864
    ud.rounded_rectangle((p1x0, p1y0, p1x1, p1y1), radius=16, fill=(12, 19, 30, 255), outline=(38, 60, 88, 255), width=3)
    ud.rounded_rectangle((p1x0, p1y0, p1x1, p1y0 + 58), radius=16, fill=(18, 30, 48, 255))
    ud.rectangle((p1x0, p1y0 + 36, p1x1, p1y0 + 58), fill=(18, 30, 48, 255))
    draw_tracked_text(ud, (p1x0 + 26, p1y0 + 29), "CONCOURSE FAREGATES & PLATFORM TRACK SCHEMATIC", get_font("sans_bold", 29), (124, 204, 242, 255), tracking=3.0, align="left", valign="middle")
    draw_tracked_text(ud, (p1x1 - 26, p1y0 + 29), "GATES: 16/16 ARMED   |   PAID ZONE: 42 PAX   |   LIFT: L-1", get_font("mono_bold", 24), (156, 214, 190, 255), tracking=0.5, align="right", valign="middle")

    # 1a. East & West Faregate Bank Status Array
    for bank_idx, (bank_lbl, prefix, bx_start) in enumerate((("EAST FARE ARRAY (DRUMM ST)", "E", p1x0 + 30), ("WEST FARE ARRAY (MAIN ST)", "W", p1x0 + 986))):
        draw_tracked_text(ud, (bx_start, p1y0 + 94), bank_lbl, get_font("mono_bold", 25), (176, 198, 220, 255), tracking=1.0, align="left", valign="middle")
        # 8 schematic faregate lanes per bank (lane 8 = ADA wide)
        for gi in range(8):
            gx = bx_start + gi * 114
            gy = p1y0 + 124
            gw = 104
            gh = 104
            is_ada = gi == 7
            fc = (12, 46, 72, 255) if is_ada else (16, 30, 46, 255)
            oc = (44, 186, 240, 255) if is_ada else (46, 118, 92, 255)
            ud.rounded_rectangle((gx, gy, gx + gw, gy + gh), radius=10, fill=fc, outline=oc, width=3)
            # Active green status pip (one lane pulsing amber/open for commuter throughput!)
            pip_c = (242, 186, 42, 255) if (bank_idx == 0 and gi == 2) else (48, 226, 126, 255)
            ud.ellipse((gx + gw - 24, gy + 12, gx + gw - 10, gy + 26), fill=pip_c)
            draw_tracked_text(ud, (gx + 14, gy + 24), f"{prefix}{gi + 1}", get_font("mono_bold", 26), (232, 242, 250, 255), align="left", valign="middle")
            mode_txt = "ADA" if is_ada else ("OPEN" if (bank_idx == 0 and gi == 2) else "ARM")
            mode_col = (104, 214, 248, 255) if is_ada else ((246, 206, 86, 255) if mode_txt == "OPEN" else (112, 224, 156, 255))
            draw_tracked_text(ud, (gx + gw * 0.5, gy + 74), mode_txt, get_font("mono_bold", 23), mode_col, align="center", valign="middle")
        # Inline TVM & Booth status micro-strip underneath each bank
        sy = p1y0 + 248
        ud.rounded_rectangle((bx_start, sy, bx_start + 902, sy + 44), radius=8, fill=(14, 24, 38, 255), outline=(36, 54, 78, 255), width=2)
        draw_tracked_text(ud, (bx_start + 18, sy + 22), f"BOOTH-{prefix}: STAFFED  •  TVM 1–4: ONLINE  •  PERIMETER GLASS: LOCKED", get_font("mono_reg", 20), (146, 198, 212, 255), align="left", valign="middle")

    # 1b. Dual-Level Track & Platform Occupancy Schematic (Muni L-2 & BART L-3)
    ud.line((p1x0 + 24, p1y0 + 318, p1x1 - 24, p1y0 + 318), fill=(32, 50, 74, 255), width=2)
    levels_sch = [
        ("LEVEL -2  •  MUNI METRO", p1y0 + 350, (206, 44, 58), [
            ("INBOUND (L2-A)", 0.24, 0.20, (0, 122, 204), "N JUDAH  [BOARDING]"),
            ("OUTBOUND (L2-B)", 0.66, 0.18, (0, 158, 96), "M OCEAN VIEW  [APP]"),
        ]),
        ("LEVEL -3  •  REGIONAL RAIL (BART)", p1y0 + 544, (0, 156, 224), [
            ("PLATFORM 1  •  EASTBOUND", 0.62, 0.24, (238, 174, 24), "ANTIOCH 8-CAR  [TUBE CLR]"),
            ("PLATFORM 2  •  WESTBOUND", 0.18, 0.26, (226, 62, 48), "MILLBRAE 6-CAR  [3 MIN]"),
        ]),
    ]
    for lvl_title, ly, acc_c, tracks in levels_sch:
        ud.rectangle((p1x0 + 30, ly - 14, p1x0 + 40, ly + 14), fill=acc_c + (255,))
        draw_tracked_text(ud, (p1x0 + 56, ly), lvl_title, get_font("sans_bold", 26), (222, 234, 246, 255), tracking=2.5, align="left", valign="middle")
        # Track 1 (upper rail), Center Island Platform, Track 2 (lower rail)
        tx_l, tx_r = p1x0 + 360, p1x1 - 40
        tw_span = tx_r - tx_l
        # Upper track line
        y_t1, y_pl, y_t2 = ly + 46, ly + 92, ly + 138
        ud.line((tx_l, y_t1, tx_r, y_t1), fill=(58, 82, 110, 255), width=8)
        ud.line((tx_l, y_t2, tx_r, y_t2), fill=(58, 82, 110, 255), width=8)
        # Central island platform schematic rectangle
        ud.rounded_rectangle((tx_l + 110, y_pl - 22, tx_r - 110, y_pl + 22), radius=8, fill=(24, 38, 56, 255), outline=(88, 118, 150, 255), width=2)
        draw_tracked_text(ud, ((tx_l + tx_r) * 0.5, y_pl), "EMBARCADERO ISLAND PLATFORM   •   CROWD: NORMAL", get_font("mono_bold", 21), (176, 206, 230, 255), tracking=1.0, align="center", valign="middle")
        # Signal aspect dots at tunnel portals
        for sx_sig in (tx_l + 18, tx_r - 18):
            ud.ellipse((sx_sig - 9, y_t1 - 9, sx_sig + 9, y_t1 + 9), fill=(48, 224, 126, 255))
            ud.ellipse((sx_sig - 9, y_t2 - 9, sx_sig + 9, y_t2 + 9), fill=(48, 224, 126, 255))
        # Left track labels + glowing occupied train blocks
        for ti, (t_lbl, frac0, frac_w, tr_col, tr_txt) in enumerate(tracks):
            yt = y_t1 if ti == 0 else y_t2
            draw_tracked_text(ud, (p1x0 + 34, yt), t_lbl, get_font("mono_reg", 22), (144, 174, 202, 255), align="left", valign="middle")
            bx_a = tx_l + tw_span * frac0
            bx_b = bx_a + tw_span * frac_w
            ud.rounded_rectangle((bx_a, yt - 16, bx_b, yt + 16), radius=7, fill=tr_col + (255,), outline=(242, 248, 252, 220), width=2)
            draw_tracked_text(ud, ((bx_a + bx_b) * 0.5, yt), tr_txt, get_font("mono_bold", 20), (10, 14, 20, 255) if sum(tr_col) > 420 else (246, 250, 254, 255), align="center", valign="middle")

    # ------------------------------------------------------------------ Panel 2 (Lower Left): Live Train ETA Table
    p2x0, p2y0, p2x1, p2y1 = 26, 892, 980, vh - 26
    ud.rounded_rectangle((p2x0, p2y0, p2x1, p2y1), radius=16, fill=(12, 19, 30, 255), outline=(38, 60, 88, 255), width=3)
    ud.rounded_rectangle((p2x0, p2y0, p2x1, p2y0 + 58), radius=16, fill=(18, 30, 48, 255))
    ud.rectangle((p2x0, p2y0 + 36, p2x1, p2y0 + 58), fill=(18, 30, 48, 255))
    draw_tracked_text(ud, (p2x0 + 26, p2y0 + 29), "LIVE TRAIN ARRIVALS  •  HEADWAYS", get_font("sans_bold", 29), (124, 204, 242, 255), tracking=2.8, align="left", valign="middle")

    # Table column header
    ud.rectangle((p2x0 + 4, p2y0 + 60, p2x1 - 4, p2y0 + 106), fill=(15, 25, 40, 255))
    col_plt = p2x1 - 375
    col_car = p2x1 - 240
    col_eta = p2x1 - 28
    draw_tracked_text(ud, (p2x0 + 26, p2y0 + 83), "LINE", get_font("mono_bold", 22), (132, 166, 196, 255), align="left", valign="middle")
    draw_tracked_text(ud, (p2x0 + 132, p2y0 + 83), "DESTINATION", get_font("mono_bold", 22), (132, 166, 196, 255), align="left", valign="middle")
    draw_tracked_text(ud, (col_plt, p2y0 + 83), "PLT", get_font("mono_bold", 22), (132, 166, 196, 255), align="center", valign="middle")
    draw_tracked_text(ud, (col_car, p2y0 + 83), "CONSIST", get_font("mono_bold", 22), (132, 166, 196, 255), align="center", valign="middle")
    draw_tracked_text(ud, (col_eta, p2y0 + 83), "ETA", get_font("mono_bold", 22), (132, 166, 196, 255), align="right", valign="middle")

    eta_rows = [
        ("YEL", (242, 194, 24), (18, 22, 28), "MILLBRAE / SFO", "P2", "6 CAR", "3 MIN", (255, 196, 72)),
        ("YEL", (242, 194, 24), (18, 22, 28), "ANTIOCH", "P1", "8 CAR", "7 MIN", (236, 242, 248)),
        ("BLU", (0, 142, 206), (248, 250, 252), "DALY CITY", "P2", "8 CAR", "9 MIN", (236, 242, 248)),
        ("GRN", (48, 164, 72), (248, 250, 252), "BERRYESSA / SJ", "P1", "6 CAR", "12 MIN", (236, 242, 248)),
        ("N", (0, 84, 158), (248, 250, 252), "JUDAH / OCEAN BCH", "M2", "2 CAR", "2 MIN", (72, 234, 152)),
        ("M", (0, 136, 82), (248, 250, 252), "OCEAN VIEW", "M2", "2 CAR", "5 MIN", (236, 242, 248)),
        ("J", (232, 138, 0), (248, 250, 252), "CHURCH / BALBOA", "M1", "1 CAR", "6 MIN", (236, 242, 248)),
        ("T", (206, 30, 40), (248, 250, 252), "THIRD ST / SUNNYD", "M1", "2 CAR", "8 MIN", (236, 242, 248)),
    ]
    er_h = 104
    for ei, (code, bgc, fgc, dest, plt, cars, eta, eta_c) in enumerate(eta_rows):
        ey0 = p2y0 + 110 + ei * er_h
        if ei % 2 == 1:
            ud.rectangle((p2x0 + 4, ey0, p2x1 - 4, ey0 + er_h), fill=(15, 24, 38, 255))
        if ei > 0:
            ud.line((p2x0 + 18, ey0, p2x1 - 18, ey0), fill=(26, 42, 62, 255), width=2)
        emid = ey0 + er_h * 0.5
        ud.rounded_rectangle((p2x0 + 24, emid - 22, p2x0 + 108, emid + 22), radius=10, fill=bgc + (255,))
        draw_tracked_text(ud, (p2x0 + 66, emid), code, get_font("sans_bold", 26), fgc + (255,), align="center", valign="middle")
        bb_d = draw_tracked_text(ud, (p2x0 + 132, emid), dest, get_font("mono_bold", 25), (224, 234, 244, 255), align="left", valign="middle")
        bb_p = draw_tracked_text(ud, (col_plt, emid), plt, get_font("mono_bold", 25), (138, 198, 232, 255), align="center", valign="middle")
        bb_c = draw_tracked_text(ud, (col_car, emid), cars, get_font("mono_reg", 24), (170, 192, 214, 255), align="center", valign="middle")
        bb_e = draw_tracked_text(ud, (col_eta, emid), eta, get_font("mono_bold", 28), eta_c + (255,), align="right", valign="middle")
        if bb_d[2] >= bb_p[0] - 18 or bb_p[2] >= bb_c[0] - 18 or bb_c[2] >= bb_e[0] - 18:
            raise RuntimeError(f"sign_booth_monitor ETA row '{dest}' overlaps: {bb_d}, {bb_p}, {bb_c}, {bb_e}")

    # Lower power & tube status strip inside Panel 2
    ud.rectangle((p2x0 + 4, p2y1 - 68, p2x1 - 4, p2y1 - 4), fill=(16, 28, 44, 255))
    draw_tracked_text(ud, ((p2x0 + p2x1) * 0.5, p2y1 - 36), "TRANSBAY TUBE: NORMAL  •  TRACTION 1000V DC: OK  •  VENT: AUTO", get_font("mono_reg", 21), (136, 192, 214, 255), align="center", valign="middle")

    # ------------------------------------------------------------------ Panel 3 (Lower Right): 2x2 CCTV Grid + Systems
    p3x0, p3y0, p3x1, p3y1 = 1006, 892, vw - 26, vh - 26
    ud.rounded_rectangle((p3x0, p3y0, p3x1, p3y1), radius=16, fill=(12, 19, 30, 255), outline=(38, 60, 88, 255), width=3)
    ud.rounded_rectangle((p3x0, p3y0, p3x1, p3y0 + 58), radius=16, fill=(18, 30, 48, 255))
    ud.rectangle((p3x0, p3y0 + 36, p3x1, p3y0 + 58), fill=(18, 30, 48, 255))
    draw_tracked_text(ud, (p3x0 + 26, p3y0 + 29), "STATION CCTV MONITOR  •  EQUIPMENT", get_font("sans_bold", 29), (124, 204, 242, 255), tracking=2.8, align="left", valign="middle")

    # 2x2 Low-light architectural monochrome CCTV feeds
    cams = [
        ("CAM-01  CONCOURSE E", 0, 0, "concourse"),
        ("CAM-02  FARE ARRAY", 1, 0, "faregates"),
        ("CAM-03  MUNI PLAT", 0, 1, "platform"),
        ("CAM-04  BART PLAT", 1, 1, "platform"),
    ]
    c_gap = 20
    c_w = (p3x1 - p3x0 - 44 - c_gap) // 2
    c_h = 286
    for cam_lbl, cc, cr, scene_kind in cams:
        cx0 = p3x0 + 22 + cc * (c_w + c_gap)
        cy0 = p3y0 + 78 + cr * (c_h + c_gap)
        cx1, cy1 = cx0 + c_w, cy0 + c_h
        # Dark phosphor monochrome CCTV feed background
        ud.rectangle((cx0, cy0, cx1, cy1), fill=(16, 22, 26, 255), outline=(60, 82, 98, 255), width=2)
        # Subtle perspective architectural lines representing real subway camera angles
        vp_x = (cx0 + cx1) * 0.5 + (18 if cc == 0 else -18)
        vp_y = cy0 + c_h * 0.44
        # Ceiling / floor perspective rays
        for px_e in (cx0, cx1):
            ud.line((vp_x, vp_y, px_e, cy0 + 28), fill=(46, 62, 72, 255), width=2)
            ud.line((vp_x, vp_y, px_e, cy1 - 20), fill=(52, 68, 78, 255), width=2)
        # Glowing overhead linear light troughs receding to vanishing point
        for t in (0.18, 0.36, 0.58, 0.82):
            ly_c = vp_y - (vp_y - (cy0 + 26)) * t
            lx_span = (c_w * 0.34) * t
            ud.line((vp_x - lx_span, ly_c, vp_x + lx_span, ly_c), fill=(144, 178, 192, 210), width=max(2, int(6 * t)))
        if scene_kind == "faregates":
            # Row of schematic faregate pedestals across foreground
            for fg in range(6):
                fx = cx0 + 42 + fg * 66
                ud.rectangle((fx, cy1 - 118, fx + 22, cy1 - 24), fill=(72, 94, 106, 255), outline=(112, 138, 152, 255), width=1)
                ud.rectangle((fx + 22, cy1 - 140, fx + 62, cy1 - 36), outline=(78, 112, 128, 180), width=2)
        elif scene_kind == "platform":
            # Island platform edge + subtle commuter silhouettes
            ud.polygon([(vp_x - 42, vp_y + 18), (vp_x + 42, vp_y + 18), (cx1 - 44, cy1), (cx0 + 44, cy1)], fill=(36, 48, 56, 255))
            ud.line((vp_x - 42, vp_y + 18, cx0 + 44, cy1), fill=(168, 158, 78, 210), width=3)
            ud.line((vp_x + 42, vp_y + 18, cx1 - 44, cy1), fill=(168, 158, 78, 210), width=3)
            for px_c, py_c, sc in ((vp_x - 36, cy1 - 68, 1.0), (vp_x + 54, cy1 - 84, 0.85)):
                ud.ellipse((px_c - 6 * sc, py_c - 34 * sc, px_c + 6 * sc, py_c - 22 * sc), fill=(116, 142, 154, 255))
                ud.rectangle((px_c - 8 * sc, py_c - 20 * sc, px_c + 8 * sc, py_c + 16 * sc), fill=(96, 120, 134, 255))
        else:
            # Concourse floor grid + TVM bank silhouette on right
            ud.rectangle((cx1 - 134, cy1 - 148, cx1 - 32, cy1 - 26), fill=(52, 70, 84, 255), outline=(92, 118, 136, 255), width=2)
            ud.rectangle((cx1 - 122, cy1 - 122, cx1 - 44, cy1 - 78), fill=(86, 132, 158, 220))
        # Subtle horizontal CCTV scanlines
        for sy_s in range(cy0 + 4, cy1, 6):
            ud.line((cx0 + 2, sy_s, cx1 - 2, sy_s), fill=(6, 10, 14, 72), width=1)
        # Camera HUD overlay bar + REC indicator
        ud.rectangle((cx0 + 2, cy0 + 2, cx1 - 2, cy0 + 36), fill=(8, 12, 18, 195))
        draw_tracked_text(ud, (cx0 + 12, cy0 + 19), cam_lbl, get_font("mono_bold", 20), (206, 228, 238, 255), align="left", valign="middle")
        ud.ellipse((cx1 - 76, cy0 + 12, cx1 - 62, cy0 + 26), fill=(224, 52, 52, 255))
        draw_tracked_text(ud, (cx1 - 12, cy0 + 19), "REC", get_font("mono_bold", 19), (234, 122, 122, 255), align="right", valign="middle")

    # Compact Escalator / Elevator / Intercom Equipment Telemetry Grid below CCTV
    eq_y0 = p3y0 + 78 + 2 * (c_h + c_gap) + 8
    draw_tracked_text(ud, (p3x0 + 24, eq_y0 + 16), "VERTICAL CIRCULATION & SAFETY", get_font("mono_bold", 24), (144, 194, 226, 255), tracking=1.5, align="left", valign="middle")
    eq_items = [
        ("ESC-ST1  UP", "RUN", (48, 224, 126)),
        ("ESC-ST2  DN", "RUN", (48, 224, 126)),
        ("ESC-M1   UP", "RUN", (48, 224, 126)),
        ("ESC-B1   DN", "RUN", (48, 224, 126)),
        ("ELEV-01  L-1", "AUTO", (72, 198, 246)),
        ("CALLBOX 8/8", "RDY", (48, 224, 126)),
    ]
    ew = (p3x1 - p3x0 - 44 - 20) // 2
    eh = 78
    for qi, (ename, estat, ecol) in enumerate(eq_items):
        er, ec = divmod(qi, 2)
        ex0 = p3x0 + 22 + ec * (ew + 20)
        ey0 = eq_y0 + 44 + er * (eh + 16)
        ud.rounded_rectangle((ex0, ey0, ex0 + ew, ey0 + eh), radius=10, fill=(16, 26, 40, 255), outline=(40, 62, 88, 255), width=2)
        draw_tracked_text(ud, (ex0 + 18, ey0 + eh * 0.5), ename, get_font("mono_bold", 24), (214, 228, 240, 255), align="left", valign="middle")
        ud.rounded_rectangle((ex0 + ew - 108, ey0 + 18, ex0 + ew - 14, ey0 + eh - 18), radius=8, fill=(12, 42, 36, 255), outline=ecol + (255,), width=2)
        draw_tracked_text(ud, (ex0 + ew - 61, ey0 + eh * 0.5), estat, get_font("mono_bold", 22), ecol + (255,), align="center", valign="middle")

    # Subtle anti-glare diagonal reflection + recessed LCD edge shadow
    sheen = Image.new("RGBA", (vw, vh), (0, 0, 0, 0))
    shd = ImageDraw.Draw(sheen)
    shd.polygon([(vw * 0.08, 0), (vw * 0.24, 0), (vw * 0.02, vh), (-vw * 0.14, vh)], fill=(180, 214, 242, 12))
    sheen = sheen.filter(ImageFilter.GaussianBlur(radius=24))
    ui.alpha_composite(sheen)

    img.paste(ui, (vx0, vy0))
    _draw_recessed_panel_shadow(img, (vx0, vy0, vx1, vy1), top_px=16, side_px=12, bot_px=10, max_alpha=155)

    out = img.resize(SQUARE_SIZE, Image.Resampling.LANCZOS)
    return apply_backlit_finish(
        out,
        seed=530,
        edge_falloff=0.06,
        tube_bands=0,
        tube_contrast=0.0,
        grain_amp=2,
        gasket_px=8,
        gasket_alpha=150,
        warm_tint=(0.985, 0.996, 1.010),
    )


# --------------------------------------------------------------------------- build & manifest

SIGN_SPECS = [
    # 8 backlit ad / civic posters (2:3 portrait, 1024x1536) — calibrated emissive 0.44-0.50
    ("poster0", "poster", PORTRAIT_SIZE, 0.44, build_poster0, "Golden Gate Bridge & Marin Headlands Coastal Trails backlit photo poster"),
    ("poster1", "poster", PORTRAIT_SIZE, 0.44, build_poster1, "San Francisco Conservatory of Flowers backlit photo poster"),
    ("poster2", "poster", PORTRAIT_SIZE, 0.44, build_poster2, "San Francisco Bay Waterfront & Commuter Ferry backlit photo poster"),
    ("poster3", "poster", PORTRAIT_SIZE, 0.50, build_poster3, "San Francisco Civic Symphony concert season backlit photo poster"),
    ("poster4", "poster", PORTRAIT_SIZE, 0.46, build_poster4, "Maritime Harbor & Historic Tall Ships backlit photo poster"),
    ("poster5", "poster", PORTRAIT_SIZE, 0.50, build_poster5, "California Coastal Redwoods & Botanical Sanctuary backlit photo poster"),
    ("poster6", "poster", PORTRAIT_SIZE, 0.44, build_poster6_system_map, "Bay Area Regional Rail & SF Muni Metro 1:1 network system map"),
    ("poster7", "poster", PORTRAIT_SIZE, 0.44, build_poster7_rider_guide, "Embarcadero Station 3-level directory & contactless tap-to-ride fare guide"),
    # 4 vivid color-block Swiss civic gallery posters for the Embarcadero concourse corridor wall (1.12:1.50, 1024x1372)
    ("poster_gallery_yellow", "poster", GALLERY_POSTER_SIZE, 0.48, build_poster_gallery_yellow, "Vivid canary-yellow Swiss-grid SF civic transit architecture gallery poster"),
    ("poster_gallery_magenta", "poster", GALLERY_POSTER_SIZE, 0.50, build_poster_gallery_magenta, "Vivid hot-magenta Swiss-grid SF civic performing arts & design gallery poster"),
    ("poster_gallery_orange", "poster", GALLERY_POSTER_SIZE, 0.50, build_poster_gallery_orange, "Warm vermilion-orange Swiss-grid SF Bay crossing & maritime transit gallery poster"),
    ("poster_gallery_green", "poster", GALLERY_POSTER_SIZE, 0.48, build_poster_gallery_green, "Fresh sage-lime Swiss-grid SF coastal parks & car-free greenways gallery poster"),
    # 1:1 photoreal Embarcadero hanging wayfinding lightboxes & matte plaques (opaque black masks, selective letter glow!)
    ("sign_corridor_metro_exit", "wayfinding", BLADE_CORRIDOR_SIZE, 1.30, build_sign_corridor_metro_exit, "1:1 Embarcadero concourse corridor 6.65:1 hanging Metro | green Exit backlit blade"),
    ("sign_embarcadero_bart", "wayfinding", BLADE_7X1, 1.15, build_sign_embarcadero_bart, "1:1 BART Embarcadero 7:1 matte-black hanging station blade"),
    ("sign_embarcadero_muni", "wayfinding", BLADE_64X1, 1.10, build_sign_embarcadero_muni, "1:1 SFMTA Muni Metro Embarcadero 6.4:1 hanging platform blade with J K M N T circles"),
    ("sign_muni_dir", "plaque", MUNI_PLAQUE_SIZE, 0.0, build_sign_muni_dir, "1:1 Embarcadero Muni Metro matte-charcoal elevator-shaft Eastbound/Westbound J K M N T plaque"),
    ("sign_dir_ew", "wayfinding", BLADE_64X1, 1.15, build_sign_dir_ew, "1:1 BART Eastbound / Westbound 6.4:1 matte-black directional blade"),
    ("sign_exit_platform", "wayfinding", EXIT_BOX_SIZE, 1.55, build_sign_exit_platform, "1:1 1970s Embarcadero platform hanging bronze-box warm-yellow EXIT + white arrow lightbox"),
    ("sign_exit_market", "wayfinding", BLADE_64X1, 1.15, build_sign_exit_market, "1:1 BART concourse matte-black Exit Market St & Drumm St blade"),
    ("sign_elev_to_trains", "wayfinding", BLADE_8X1, 1.25, build_sign_elev_to_trains, "1:1 Embarcadero concourse razor-slim 6-inch hanging 'Elevator to Trains' blade"),
    ("sign_letter_e", "plaque", LETTER_E_SIZE, 0.0, build_sign_letter_e, "1:1 Embarcadero concrete track-wall fin square enamel 'E' station plaque"),
    # 2 smoked-acrylic overhead LED train arrival displays
    ("sign_led_bart", "led", BLADE_64X1, 2.60, build_sign_led_bart, "1:1 BART sleek 6.4:1 overhead red/amber LED arrival strip"),
    ("sign_led_muni", "led", MUNI_LED_SIZE, 2.35, build_sign_led_muni, "1:1 SFMTA Muni Metro compact full-color RGB LED arrival screen"),
    # 1 emergency call box industrial plaque (2:3 portrait, 1024x1536)
    ("sign_emergency", "plaque", PORTRAIT_SIZE, 0.0, build_sign_emergency, "Emergency Call Box brushed-metal & polycarbonate safety faceplate"),
    # 3 concourse transit infrastructure UI & Station Agent Booth textures
    ("sign_tvm_ui", "wayfinding", TVM_SIZE, 0.55, build_sign_tvm_ui, "BART / Clipper Ticket Vending Machine 1:1 front panel UI & stainless hardware deck"),
    ("sign_agent_booth", "wayfinding", BLADE_7X1, 1.10, build_sign_agent_booth, "1:1 BART Station Agent Booth minimal matte-black backlit overhead strip"),
    ("sign_booth_monitor", "wayfinding", SQUARE_SIZE, 0.65, build_sign_booth_monitor, "Station Agent Booth dark-mode transit operations telemetry monitor screen"),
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
    for material, kind, expected_size, emissive, builder_fn, desc in SIGN_SPECS:
        fname = f"{material}.png"
        out_path = out_dir / fname
        if selected is None or material in selected:
            im = builder_fn().convert("RGBA")
            if im.size != expected_size:
                raise RuntimeError(f"{material}: generated size {im.size} != expected {expected_size}")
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
