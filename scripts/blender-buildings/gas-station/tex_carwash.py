#!/usr/bin/env python3
"""Deterministic 4K/2K real-world-ref UV0 PBR texture generator for the Fogline
drive-through car wash (`gas-uv-wash-menu`, `gas-uv-wash-kiosk`, `gas-uv-wash-signs`,
`gas-uv-wash-floor`, `gas-uv-wash-fascia`).

Reuses existing internal shipped assets & verified global 4K CC0-1.0 scans (zero
new CC0 downloads):
- `public/assets/street-signs/doNotEnter-v1.glb` (weathered California R5-1 sign
  albedo + microprismatic retroreflective normal & ORM maps -> `UV_EXIT_ONLY`)
- `public/assets/street-signals/signal-lenses-v1.png` (optical LED Fresnel traffic
  signal lenses -> `UV_SIG_RED_OFF` & `UV_SIG_GRN_ON`)
- Global 4K CC0 scans from `external/cc0/`: `RoadLines004`, `TireTracks001`,
  `Leaking001`, `Leaking003`, `Leaking008`, `SurfaceImperfections002`,
  `SurfaceImperfections008`, `Metal009`, `Metal049A`

Opaque sheets write deterministic baseline 4:4:4 Q94 JPEGs (native 4096x4096 for
`wash-menu`, `wash-signs` & `wash-fascia`, 2048x2048 for `wash-kiosk`); `wash-floor`
writes a 4096x4096 RGBA8 PNG albedo + 4096x4096 baseline JPEG normal/ORM so `eo-app`'s
opt-in UV4K pipeline cooks them to 4K BC7/BC5 GPU arrays with 16x anisotropy.

This module can be imported inside Blender's Python (without Pillow) for its UV0
atlas rectangle constants (`TC.UV_*`), and executed standalone under `python3`
(`market_common.pillow_python()`):

    python3 scripts/blender-buildings/gas-station/tex_carwash.py \
        --out public/assets/buildings/gas-station/textures --json
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import random
import struct
import sys
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[2]
SUPERMARKET_DIR = REPO_ROOT / "scripts" / "blender-buildings" / "supermarket"
for _p in (str(HERE), str(SUPERMARKET_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

DEFAULT_OUT_DIR = REPO_ROOT / "public" / "assets" / "buildings" / "gas-station" / "textures"
URL_PREFIX = "/assets/buildings/gas-station/textures"
SIGN_GLB_DNE = REPO_ROOT / "public" / "assets" / "street-signs" / "doNotEnter-v1.glb"
SIGNAL_LENSES_PNG = REPO_ROOT / "public" / "assets" / "street-signals" / "signal-lenses-v1.png"

R_GRID = 1024  # canonical virtual coordinate grid for UV rect definitions


def _uv(x0: float, y0: float, x1: float, y1: float, pad: float = 2.0) -> tuple[float, float, float, float]:
    """Convert Pillow top-down rect `[x0, y0, x1, y1]` (in 1024-grid units) to
    Blender UV0 `(u0, v0, u1, v1)` where `v=1` is Pillow top (`y=0`).
    """
    u0 = (x0 + pad) / R_GRID
    u1 = (x1 - pad) / R_GRID
    v0 = 1.0 - (y1 - pad) / R_GRID
    v1 = 1.0 - (y0 + pad) / R_GRID
    return (u0, v0, u1, v1)


# ==============================================================================
# Canonical UV0 Atlas Rectangles (shared by parts_carwash.py, parts_site.py,
# and asset_carwash_machine.py)
# ==============================================================================

# Sheet 1: `gas-uv-wash-menu` (4096x4096 JPEG, backlit: true)
UV_MENU = _uv(0, 0, 1024, 1024, pad=1.0)

# Sheet 2: `gas-uv-wash-kiosk` (2048x2048 JPEG, backlit: true)
UV_KIOSK_SCREEN = _uv(0, 0, 540, 512)
UV_OPEN_LED = _uv(540, 0, 810, 180)
UV_GO_LED = _uv(540, 180, 810, 360)
UV_SIG_GRN_ON = _uv(816, 0, 1020, 204, pad=1.5)  # exact 204x204 square for optical green lens
UV_PAY_BEZEL = _uv(0, 512, 512, 768)
UV_PLC_HMI = _uv(512, 512, 1024, 768)
UV_STAGE_PRESOAK = _uv(0, 768, 512, 896)
UV_STAGE_TRIPLEFOAM = _uv(512, 768, 1024, 896)
UV_STAGE_SPOTFREE = _uv(0, 896, 512, 1024)
UV_STAGE_TURBODRY = _uv(512, 896, 1024, 1024)

# Sheet 3: `gas-uv-wash-signs` (4096x4096 JPEG, backlit: false, opaque)
UV_INSTR_SIGN = _uv(0, 0, 360, 580)
UV_PAY_PULL = _uv(360, 0, 624, 340)
UV_SIG_RED_OFF = _uv(360, 340, 600, 580, pad=1.5)  # exact 240x240 square for unlit red lens
UV_CLEARANCE_BAR = _uv(624, 0, 1024, 128)
UV_THANK_YOU = _uv(624, 128, 1024, 212)
UV_GAUGE_DIAL = _uv(624, 212, 824, 412, pad=1.5)
UV_EXIT_ONLY = _uv(824, 212, 1024, 412, pad=1.5)   # shipped California doNotEnter-v1.glb
UV_KEYPAD = _uv(624, 412, 824, 612)
UV_ESTOP_SIGN = _uv(824, 412, 1024, 612)
UV_DRUM_PRESOAK = _uv(0, 612, 170, 1024)
UV_DRUM_FOAM = _uv(170, 612, 341, 1024)
UV_DRUM_WAX = _uv(341, 612, 512, 1024)
UV_PAY_HEADER = _uv(512, 640, 1024, 832)
UV_INTERCOM = _uv(512, 832, 1024, 1024)

# Sheet 4: `gas-uv-wash-floor` (4096x4096 RGBA8 PNG albedo + 4096 JPEG nrm/orm, AlphaMode::Blend)
UV_FLOOR_FOAM = _uv(0, 0, 512, 512, pad=2.0)
UV_FLOOR_TRACKS = _uv(512, 0, 1024, 512, pad=2.0)
UV_APPROACH_WET = _uv(0, 512, 512, 1024, pad=2.0)
UV_EXIT_WET = _uv(512, 512, 1024, 1024, pad=2.0)

# Sheet 5: `gas-uv-wash-fascia` (4096x4096 JPEG, backlit: false, opaque)
# Dedicated 4K coastal-weathered enameled-steel portal fascia panels for South (`CAR WASH`)
# and North (`EXIT`) portals PLUS two non-duplicate Pay Kiosk `PAY HERE` crown wraps
# (`+Z` hood-sheltered driver face vs `-X` sun-baked & lane-scuffed approach face).
UV_FASCIA_SOUTH = _uv(0, 0, 1024, 384, pad=2.0)
UV_FASCIA_NORTH = _uv(0, 384, 1024, 768, pad=2.0)
UV_PAY_HEADER_Z = _uv(0, 768, 512, 1024, pad=2.0)
UV_PAY_HEADER_X = _uv(512, 768, 1024, 1024, pad=2.0)


# ==============================================================================
# Shared Helpers (imported lazily on standalone execution)
# ==============================================================================

def _extract_glb_sign_maps(glb_path: Path):
    """Extract embedded `(albedo, normal, orm)` PIL images from a shipped California
    street-sign GLB (`public/assets/street-signs/*.glb`), cropped cleanly to the
    sign-face region `(0, 0, W, int(H * 480 / 512))` (excluding the bottom 32 px
    post/back material strip).
    """
    from PIL import Image

    data = glb_path.read_bytes()
    jlen, _jtype = struct.unpack_from("<II", data, 12)
    doc = json.loads(data[20 : 20 + jlen])
    bin_off = 20 + jlen + 8
    out: dict[str, Any] = {}
    for img_desc in doc.get("images", []):
        name = str(img_desc.get("name", "")).lower()
        bv = doc["bufferViews"][img_desc["bufferView"]]
        off = bin_off + bv.get("byteOffset", 0)
        im = Image.open(io.BytesIO(data[off : off + bv["byteLength"]])).convert("RGB")
        # Crop away the bottom 32/512 post/back strip
        face_h = int(round(im.height * (480.0 / 512.0)))
        im = im.crop((0, 0, im.width, face_h))
        if "albedo" in name:
            out["albedo"] = im
        elif "normal" in name:
            out["normal"] = im
        elif "orm" in name:
            out["orm"] = im
    return out


def _save_jpeg_ref(im, out_dir: Path, fname: str, quality: int = 94) -> dict[str, Any]:
    p = out_dir / fname
    im.convert("RGB").save(
        p, format="JPEG", quality=quality, subsampling=0, progressive=False, optimize=False
    )
    raw = p.read_bytes()
    return {
        "url": f"{URL_PREFIX}/{fname}",
        "sha256": hashlib.sha256(raw).hexdigest(),
        "bytes": len(raw),
    }


def _save_png_rgba_ref(im, out_dir: Path, fname: str) -> dict[str, Any]:
    p = out_dir / fname
    im.convert("RGBA").save(p, format="PNG", compress_level=6)
    raw = p.read_bytes()
    return {
        "url": f"{URL_PREFIX}/{fname}",
        "sha256": hashlib.sha256(raw).hexdigest(),
        "bytes": len(raw),
    }


def _remove_stale(out_dir: Path, names: tuple[str, ...]) -> None:
    for fn in names:
        p = out_dir / fn
        if p.is_file():
            p.unlink()


def _draw_centered(draw, box, text: str, font, fill):
    x0, y0, x1, y1 = box
    draw.text(((x0 + x1) * 0.5, (y0 + y1) * 0.5), text, font=font, fill=fill, anchor="mm")


def _draw_fogline_mark(draw, cx: float, cy: float, r: float):
    """Neutral Fogline concentric emblem (off-white outer, muted crimson & warm ochre)."""
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(230, 228, 222))
    r1 = r * 0.86
    draw.ellipse((cx - r1, cy - r1, cx + r1, cy + r1), fill=(158, 30, 34))
    r2 = r * 0.64
    draw.ellipse((cx - r2, cy - r2, cx + r2, cy + r2), fill=(208, 152, 34))
    r3 = r * 0.38
    draw.ellipse((cx - r3, cy - r3, cx + r3, cy + r3), fill=(158, 30, 34))
    r4 = r * 0.22
    draw.ellipse((cx - r4, cy - r4, cx + r4, cy + r4), fill=(214, 166, 48))


def _draw_checkmark(draw, cx: float, cy: float, size: float, circle_col, check_col=(236, 238, 240)):
    r = size * 0.5
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=circle_col)
    w = max(2, int(size * 0.16))
    pts = [
        (cx - r * 0.48, cy + r * 0.02),
        (cx - r * 0.10, cy + r * 0.42),
        (cx + r * 0.52, cy - r * 0.36),
    ]
    draw.line(pts, fill=check_col, width=w, joint="curve")


def _load_imp_mask(asset_id: str, w: int, h: int, crop_box: tuple[float, float, float, float] | None = None, flip_x: bool = False):
    """Load an ambientCG opacity/imperfection grayscale mask (`opacity` -> `albedo` -> `roughness`),
    cropped to a seed-unique region so no two signs ever repeat identical wear.
    """
    from PIL import Image, ImageOps
    import tex_props as TP

    im = TP._load_cc0_map(asset_id, "opacity", w, h, crop_box=crop_box)
    if im is None:
        alb = TP._load_cc0_map(asset_id, "albedo", w, h, crop_box=crop_box)
        if alb is not None:
            im = ImageOps.grayscale(alb)
    if im is None:
        im = TP._load_cc0_map(asset_id, "roughness", w, h, crop_box=crop_box)
    if im is not None and flip_x:
        im = ImageOps.mirror(im)
    return im


def _seed_crop(rng: random.Random, min_span: float = 0.58, max_span: float = 0.88) -> tuple[tuple[float, float, float, float], bool]:
    span_u = rng.uniform(min_span, max_span)
    span_v = rng.uniform(min_span, max_span)
    u0 = rng.uniform(0.0, 1.0 - span_u)
    v0 = rng.uniform(0.0, 1.0 - span_v)
    return (round(u0, 3), round(v0, 3), round(u0 + span_u, 3), round(v0 + span_v, 3)), (rng.random() < 0.5)


def _apply_outdoor_sign_weathering(
    alb_rgb,
    nrm_rgb,
    ao_l,
    rgh_l,
    box: tuple[int, int, int, int],
    *,
    substrate: str = "aluminum",
    seed: int = 101,
    leak_id: str = "Leaking008",
    rain_strength: float = 0.28,
    scuff_strength: float = 0.22,
    salt_haze: float = 0.16,
    uv_bleach: float = 0.22,
    edge_chip: float = 0.22,
    metal_grain: float = 0.12,
    edge_dirt: float = 0.26,
    bolts: tuple[tuple[float, float], ...] = (),
    drip_anchors: tuple[tuple[float, float, float], ...] = (),
    bird_drops: int = 0,
    mildew_top: float = 0.0,
    bottom_debris: float = 0.0,
    soap_splash: float = 0.0,
    sticker_ghost: tuple[float, float, float, float] | None = None,
    m_l=None,
) -> None:
    """Substrate-aware coastal San Francisco sign weathering using local verified CC0 scans
    (`Leaking001/003/008`, `SurfaceImperfections002/008`, `Metal009`, `Metal049A`).

    Enforces material physics:
    - Bare aluminum chips oxidize chalky light-grey (`roughness ~0.64`, NEVER orange rust).
    - Orange-brown iron-oxide rust streaks bleed ONLY from steel mounting bolts/fasteners
      or chipped painted-steel substrates (`substrate == "painted_steel"`).
    - Every sign samples a unique seed-derived crop & leak scan so zero signs clone wear.
    - Drives bold grazing-light roughness contrast (glossy intact center vs chalky/dusty wear)
      and pixel-aligned micro-normal relief for peeled edges, bolt rust crusts & bird drops.
    """
    from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps
    import tex_props as TP

    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    if w <= 8 or h <= 8:
        return

    rng = random.Random(seed)
    crop_leak, flip_leak = _seed_crop(rng, 0.55, 0.90)
    crop_scuff, flip_scuff = _seed_crop(rng, 0.52, 0.88)
    crop_salt, flip_salt = _seed_crop(rng, 0.50, 0.88)
    crop_metal, _ = _seed_crop(rng, 0.55, 0.92)

    relief_h = Image.new("L", (w, h), 128)
    rd_h = ImageDraw.Draw(relief_h)
    relief_dirty = False

    # 1. Brushed aluminum / weathered steel micro-grain normal & subtle albedo modulation
    if metal_grain > 0.01:
        metal_id = "Metal009" if substrate == "painted_steel" else "Metal049A"
        m_alb = TP._load_cc0_map(metal_id, "albedo", w, h, crop_box=crop_metal)
        m_nrm = TP._load_cc0_map(metal_id, "normal", w, h, crop_box=crop_metal)
        if m_alb is not None:
            g = ImageOps.grayscale(m_alb)
            mod = g.point(lambda v: max(195, min(255, int(round(255.0 - (255.0 - v) * metal_grain)))))
            patch = alb_rgb.crop(box)
            alb_rgb.paste(ImageChops.multiply(patch, Image.merge("RGB", (mod, mod, mod))), (x0, y0))
        if m_nrm is not None:
            flat = Image.new("RGB", (w, h), (128, 128, 255))
            sub_n = Image.blend(flat, m_nrm, min(0.45, metal_grain * 1.45))
            cur_n = nrm_rgb.crop(box)
            nrm_rgb.paste(TP._combine_normals(cur_n, sub_n), (x0, y0))

    # 2. Top-down UV sun bleaching & polymer chalking (warms/chalks top 62%, jumps roughness!)
    if uv_bleach > 0.01:
        vy = Image.new("L", (1, h), 0)
        vpx = vy.load()
        for yy in range(h):
            t = yy / max(1, h - 1)
            wt = max(0.0, 1.0 - t / 0.68) ** 1.35 * 0.85 + 0.15
            vpx[0, yy] = max(0, min(255, int(round(min(1.0, wt) * 255.0))))
        uv_grad = vy.resize((w, h), Image.Resampling.BILINEAR)
        imp_uv = _load_imp_mask("SurfaceImperfections008", w, h, crop_box=crop_salt, flip_x=flip_salt)
        if imp_uv is not None:
            imp_hi = ImageOps.autocontrast(imp_uv, cutoff=4)
            uv_mask = ImageChops.multiply(uv_grad, Image.blend(Image.new("L", (w, h), 185), imp_hi, 0.45))
        else:
            uv_mask = uv_grad
        # Desaturate + subtly lift upper paint toward chalky coastal fade (or warm-amber yellow on acrylic)
        patch = alb_rgb.crop(box)
        gray = ImageOps.grayscale(patch)
        if substrate == "acrylic_lightbox":
            # Acrylic yellows warm amber-cream & develops soft milky surface chalking
            yellowed = Image.merge(
                "RGB",
                (
                    gray.point(lambda v: min(255, int(round(v * 0.96 + 24)))),
                    gray.point(lambda v: min(255, int(round(v * 0.90 + 18)))),
                    gray.point(lambda v: min(255, int(round(v * 0.72 + 4)))),
                ),
            )
            faded = Image.blend(patch, yellowed, min(0.50, uv_bleach * 0.85))
        else:
            chalk = Image.merge(
                "RGB",
                (
                    gray.point(lambda v: min(255, int(round(v * 0.78 + 56)))),
                    gray.point(lambda v: min(255, int(round(v * 0.78 + 54)))),
                    gray.point(lambda v: min(255, int(round(v * 0.77 + 50)))),
                ),
            )
            faded = Image.blend(patch, chalk, min(0.46, uv_bleach * 0.78))
        eff_uv = uv_mask.point(lambda v: int(round(v * min(1.0, uv_bleach * 1.35))))
        alb_rgb.paste(Image.composite(faded, patch, eff_uv), (x0, y0))
        TP._overlay_masked_l(rgh_l, box, 204 if substrate != "acrylic_lightbox" else 188, uv_mask, strength=min(0.85, uv_bleach * 1.65))

    # 3. Gravity rain-runoff streaks (`Leaking001/003/008`) heaviest at top drip cap + anchor plumes
    leak = _load_imp_mask(leak_id, w, h, crop_box=crop_leak, flip_x=flip_leak)
    if rain_strength > 0.01 and leak is not None:
        leak_hi = ImageOps.autocontrast(leak, cutoff=3)
        vy = Image.new("L", (1, h), 0)
        vpx = vy.load()
        for yy in range(h):
            t = yy / max(1, h - 1)
            wt = max(0.0, 1.0 - t / 0.48) ** 1.25 + 0.50 * max(0.0, (t - 0.82) / 0.18) ** 1.3 + 0.16
            vpx[0, yy] = max(0, min(255, int(round(min(1.0, wt) * 255.0))))
        vmask = vy.resize((w, h), Image.Resampling.BILINEAR)
        rain_m = ImageChops.multiply(leak_hi, vmask)
        TP._overlay_masked_color(alb_rgb, box, (34, 31, 26), rain_m, strength=rain_strength)
        TP._overlay_masked_l(rgh_l, box, 222, rain_m, strength=min(0.96, rain_strength * 1.45))
        TP._overlay_masked_l(ao_l, box, 168, rain_m, strength=min(0.75, rain_strength * 0.90))

    # 3b. Geometry-anchored drip trails (under gooseneck arms, channel letters, visor hoods)
    if drip_anchors:
        am = Image.new("L", (w, h), 0)
        ad = ImageDraw.Draw(am)
        for au, av, aw in drip_anchors:
            ax = au * w
            ay0 = av * h
            half_w = max(6.0, aw * w * 0.5)
            # Multiple soft vertical drip fingers fanning slightly downward from the anchor
            for fi in range(5):
                fx = ax + rng.uniform(-half_w * 0.72, half_w * 0.72)
                flen = h * rng.uniform(0.24, 0.62)
                fw = max(3, int(round(half_w * rng.uniform(0.18, 0.44))))
                steps = 10
                for si in range(steps):
                    t0 = si / steps
                    t1 = (si + 1) / steps
                    att = (1.0 - t0) ** 1.35
                    val = int(round(225 * att * rng.uniform(0.75, 1.0)))
                    y_a = ay0 + t0 * flen
                    y_b = ay0 + t1 * flen
                    w_seg = max(2, int(round(fw * (1.0 - t0 * 0.35))))
                    ad.line([(fx, y_a), (fx + rng.uniform(-2.0, 2.0), y_b)], fill=val, width=w_seg)
        am = am.filter(ImageFilter.GaussianBlur(radius=max(3.0, min(w, h) * 0.008)))
        if leak is not None:
            l_mod = ImageOps.autocontrast(leak, cutoff=2).point(lambda v: min(255, int(round(92 + v * 0.75))))
            am = ImageChops.multiply(am, l_mod)
        TP._overlay_masked_color(alb_rgb, box, (32, 29, 25), am, strength=min(0.56, rain_strength * 1.40 + 0.14))
        TP._overlay_masked_l(rgh_l, box, 226, am, strength=0.88)
        TP._overlay_masked_l(ao_l, box, 162, am, strength=0.65)

    # 4. Coastal shaded north-side olive-grey marine mildew/algae bloom under top drip cap
    if mildew_top > 0.01:
        my = Image.new("L", (1, h), 0)
        mpx = my.load()
        for yy in range(h):
            t = yy / max(1, h - 1)
            wt = max(0.0, 1.0 - t / 0.28) ** 1.55
            mpx[0, yy] = max(0, min(255, int(round(wt * 255.0))))
        mm = my.resize((w, h), Image.Resampling.BILINEAR)
        if leak is not None:
            mm = ImageChops.multiply(mm, ImageOps.autocontrast(leak, cutoff=2).point(lambda v: min(255, int(round(76 + v * 0.82)))))
        TP._overlay_masked_color(alb_rgb, box, (42, 50, 34), mm, strength=mildew_top)
        TP._overlay_masked_l(rgh_l, box, 234, mm, strength=min(0.95, mildew_top * 1.6))
        TP._overlay_masked_l(ao_l, box, 152, mm, strength=min(0.80, mildew_top * 1.2))

    # 5. Coastal salt-haze mineral water-spot rings (`SurfaceImperfections008`) + micro-scuffs (`002`)
    if salt_haze > 0.01:
        s_imp = _load_imp_mask("SurfaceImperfections008", w, h, crop_box=crop_salt, flip_x=flip_salt)
        if s_imp is not None:
            s_hi = ImageOps.autocontrast(s_imp, cutoff=6)
            spot_m = s_hi.point(lambda v: 0 if v < 126 else min(255, int(round((v - 126) * 2.15))))
            TP._overlay_masked_color(alb_rgb, box, (198, 200, 194), spot_m, strength=salt_haze * 0.52)
            TP._overlay_masked_l(rgh_l, box, 212, spot_m, strength=min(0.92, salt_haze * 2.4))
    if scuff_strength > 0.01:
        imp2 = _load_imp_mask("SurfaceImperfections002", w, h, crop_box=crop_scuff, flip_x=flip_scuff)
        if imp2 is not None:
            i2_hi = ImageOps.autocontrast(imp2, cutoff=4)
            scuff_m = i2_hi.point(lambda v: 0 if v < 118 else min(255, int(round((v - 118) * 1.95))))
            TP._overlay_masked_color(alb_rgb, box, (148, 144, 136), scuff_m, strength=scuff_strength * 0.45)
            TP._overlay_masked_l(rgh_l, box, 208, scuff_m, strength=min(0.92, scuff_strength * 1.85))

    # 6. Alkaline white car-wash soap-scale mineral crust splashed along lower 24%
    if soap_splash > 0.01:
        sy_img = Image.new("L", (1, h), 0)
        spx = sy_img.load()
        for yy in range(h):
            t = yy / max(1, h - 1)
            wt = max(0.0, (t - 0.72) / 0.28) ** 1.45
            spx[0, yy] = max(0, min(255, int(round(wt * 255.0))))
        sm = sy_img.resize((w, h), Image.Resampling.BILINEAR)
        s_imp = _load_imp_mask("SurfaceImperfections008", w, h, crop_box=crop_scuff, flip_x=not flip_salt)
        if s_imp is not None:
            s_hi = ImageOps.autocontrast(s_imp, cutoff=5).point(lambda v: 0 if v < 72 else min(255, int(round((v - 72) * 1.5))))
            sm = ImageChops.multiply(sm, s_hi)
        TP._overlay_masked_color(alb_rgb, box, (212, 214, 208), sm, strength=soap_splash)
        TP._overlay_masked_l(rgh_l, box, 226, sm, strength=min(0.95, soap_splash * 1.7))

    # 7. Interior bottom-lip debris/mildew/dead-insect specks for backlit acrylic lightboxes
    if bottom_debris > 0.01:
        dm = Image.new("L", (w, h), 0)
        dd = ImageDraw.Draw(dm)
        y_base = int(h * 0.945)
        # Soft damp dust band trapped behind bottom aluminum retainer channel
        for yy in range(int(h * 0.915), h):
            frac = max(0.0, (yy - h * 0.915) / max(1.0, h * 0.085)) ** 1.6
            dd.line([(0, yy), (w - 1, yy)], fill=int(round(frac * 210 * bottom_debris)))
        # Tiny settled insect/grit clusters along bottom interior gasket
        for _ in range(int(36 * bottom_debris + 12)):
            bx = rng.uniform(w * 0.03, w * 0.97)
            by = rng.uniform(h * 0.935, h * 0.992)
            rx = rng.uniform(3.0, 12.0) * (w / 2048.0)
            ry = rng.uniform(2.0, 6.5) * (h / 2048.0)
            dd.ellipse((bx - rx, by - ry, bx + rx, by + ry), fill=int(rng.uniform(155, 245)))
        dm = dm.filter(ImageFilter.GaussianBlur(radius=max(1.5, w * 0.0014)))
        TP._overlay_masked_color(alb_rgb, box, (26, 22, 18), dm, strength=min(0.85, bottom_debris * 1.15))
        TP._overlay_masked_l(ao_l, box, 128, dm, strength=0.80)
        TP._overlay_masked_l(rgh_l, box, 228, dm, strength=0.85)

    # 8. Steel mounting bolts / rivets with gravity iron-oxide rust tears (strictly below steel bolts!)
    if bolts:
        rust_m = Image.new("L", (w, h), 0)
        rust_core = Image.new("L", (w, h), 0)
        r_d = ImageDraw.Draw(rust_m)
        rc_d = ImageDraw.Draw(rust_core)
        unit = max(14.0, min(w, h) * 0.018)
        for bu, bv in bolts:
            bx, by = bu * w, bv * h
            # Tight dark-oxide rust halo around steel bolt washer
            hr = unit * rng.uniform(0.95, 1.35)
            rc_d.ellipse((bx - hr, by - hr, bx + hr, by + hr), fill=235)
            rd_h.ellipse((bx - hr * 0.7, by - hr * 0.7, bx + hr * 0.7, by + hr * 0.7), fill=152)
            relief_dirty = True
            # Tapering vertical iron-oxide teardrop streak pulled down by SF coastal rain
            streak_len = h * rng.uniform(0.11, 0.24)
            steps = 14
            for si in range(steps):
                t0 = si / steps
                t1 = (si + 1) / steps
                att = (1.0 - t0) ** 1.45
                sw = max(2, int(round(unit * (0.78 - 0.50 * t0))))
                val = int(round(240 * att))
                r_d.line(
                    [(bx + rng.uniform(-1.5, 1.5), by + t0 * streak_len),
                     (bx + rng.uniform(-1.5, 1.5), by + t1 * streak_len)],
                    fill=val,
                    width=sw,
                )
        rust_m = rust_m.filter(ImageFilter.GaussianBlur(radius=max(2.0, unit * 0.28)))
        rust_core = rust_core.filter(ImageFilter.GaussianBlur(radius=max(1.5, unit * 0.16)))
        if leak is not None:
            l_hi = ImageOps.autocontrast(leak, cutoff=2).point(lambda v: min(255, int(round(108 + v * 0.65))))
            rust_m = ImageChops.multiply(rust_m, l_hi)
        # Warm burnt-sienna rust trail + darker iron-oxide crust at washer seat
        TP._overlay_masked_color(alb_rgb, box, (132, 62, 26), rust_m, strength=0.72)
        TP._overlay_masked_color(alb_rgb, box, (78, 36, 18), rust_core, strength=0.68)
        comb_r = ImageChops.lighter(rust_m, rust_core)
        TP._overlay_masked_l(rgh_l, box, 224, comb_r, strength=0.92)
        TP._overlay_masked_l(ao_l, box, 158, comb_r, strength=0.65)
        if m_l is not None:
            TP._overlay_masked_l(m_l, box, 0, comb_r, strength=0.90)

    # 9. Substrate-accurate edge & corner paint chipping (NO orange rust on aluminum!)
    if edge_chip > 0.01 and substrate != "acrylic_lightbox":
        cm = Image.new("L", (w, h), 0)
        cd = ImageDraw.Draw(cm)
        rim = max(12, int(round(min(w, h) * 0.042)))
        n_chips = int(22 * edge_chip + 10)
        for _ in range(n_chips):
            # Cluster chips heavily along bottom lip, corners & mounting edges
            edge_pick = rng.random()
            if edge_pick < 0.36:  # corners
                cx = rng.uniform(0, rim * 2.2) if rng.random() < 0.5 else rng.uniform(w - rim * 2.2, w)
                cy = rng.uniform(0, rim * 2.2) if rng.random() < 0.45 else rng.uniform(h - rim * 2.2, h)
            elif edge_pick < 0.68:  # bottom edge
                cx = rng.uniform(0, w)
                cy = rng.uniform(h - rim * 1.4, h)
            elif edge_pick < 0.86:  # top edge
                cx = rng.uniform(0, w)
                cy = rng.uniform(0, rim * 1.2)
            else:  # left/right sides
                cx = rng.uniform(0, rim) if rng.random() < 0.5 else rng.uniform(w - rim, w)
                cy = rng.uniform(0, h)
            rx = rng.uniform(rim * 0.28, rim * 1.15)
            ry = rng.uniform(rim * 0.20, rim * 0.82)
            # Jagged multi-vertex chip polygon
            pts = []
            for vi in range(7):
                ang = (vi / 7.0) * math.tau + rng.uniform(-0.22, 0.22)
                rr = rng.uniform(0.55, 1.15)
                pts.append((cx + math.cos(ang) * rx * rr, cy + math.sin(ang) * ry * rr))
            cd.polygon(pts, fill=int(rng.uniform(180, 255)))
            rd_h.polygon(pts, fill=94)  # recessed bare-substrate chip step!
            relief_dirty = True
        imp_chip = _load_imp_mask("SurfaceImperfections002", w, h, crop_box=crop_scuff, flip_x=not flip_scuff)
        if imp_chip is not None:
            cm = ImageChops.multiply(cm, ImageOps.autocontrast(imp_chip, cutoff=5).point(lambda v: 0 if v < 56 else 255))
        if substrate == "aluminum":
            # Bare oxidized chalky aluminum — light silver-grey, NEVER orange rust!
            TP._overlay_masked_color(alb_rgb, box, (186, 190, 194), cm, strength=0.88)
            TP._overlay_masked_l(rgh_l, box, 158, cm, strength=0.85)
            if m_l is not None:
                TP._overlay_masked_l(m_l, box, 128, cm, strength=0.85)
        elif substrate == "painted_steel":
            # Steel edge rust halo + exposed dark steel core + matte rough iron oxide!
            rust_halo = cm.filter(ImageFilter.MaxFilter(size=max(3, int(min(w, h) * 0.006) | 1)))
            rust_halo = rust_halo.filter(ImageFilter.GaussianBlur(radius=max(1.5, min(w, h) * 0.003)))
            TP._overlay_masked_color(alb_rgb, box, (112, 50, 24), rust_halo, strength=0.82)
            TP._overlay_masked_color(alb_rgb, box, (68, 42, 30), cm, strength=0.78)
            TP._overlay_masked_l(rgh_l, box, 228, rust_halo, strength=0.94)
            TP._overlay_masked_l(ao_l, box, 148, rust_halo, strength=0.65)
            if m_l is not None:
                TP._overlay_masked_l(m_l, box, 0, rust_halo, strength=0.90)
        elif substrate == "pvc":
            TP._overlay_masked_color(alb_rgb, box, (206, 198, 168), cm, strength=0.78)
            TP._overlay_masked_l(rgh_l, box, 214, cm, strength=0.90)

    # 10. Pedestrian-height peeled sticker / adhesive-tape residue ghost
    if sticker_ghost is not None:
        su0, sv0, su1, sv1 = sticker_ghost
        sx0, sy0, sx1, sy1 = int(su0 * w), int(sv0 * h), int(su1 * w), int(sv1 * h)
        sm = Image.new("L", (w, h), 0)
        sd = ImageDraw.Draw(sm)
        sd.rounded_rectangle((sx0, sy0, sx1, sy1), radius=max(4, int((sx1 - sx0) * 0.05)), fill=195)
        # Torn diagonal corner remnant of white paper backing
        sd.polygon([(sx0, sy0), (sx0 + int((sx1 - sx0) * 0.36), sy0), (sx0, sy0 + int((sy1 - sy0) * 0.42))], fill=245)
        if imp_sc := _load_imp_mask("SurfaceImperfections002", w, h, crop_box=crop_salt):
            sm = ImageChops.multiply(sm, ImageOps.autocontrast(imp_sc, cutoff=4).point(lambda v: min(255, int(round(65 + v * 0.85)))))
        TP._overlay_masked_color(alb_rgb, box, (138, 132, 118), sm, strength=0.58)
        # Ragged paper scrap corner
        pm = Image.new("L", (w, h), 0)
        ImageDraw.Draw(pm).polygon(
            [(sx0 + 3, sy0 + 3), (sx0 + int((sx1 - sx0) * 0.28), sy0 + 3), (sx0 + 3, sy0 + int((sy1 - sy0) * 0.32))],
            fill=235,
        )
        TP._overlay_masked_color(alb_rgb, box, (222, 218, 206), pm, strength=0.76)
        TP._overlay_masked_l(rgh_l, box, 232, sm, strength=0.90)
        rd_h.rectangle((sx0, sy0, sx1, sy1), outline=146, width=max(2, w // 400))
        relief_dirty = True

    # 11. Subtle coastal gull/pigeon chalk streaks near top rail
    if bird_drops > 0:
        bm = Image.new("L", (w, h), 0)
        bd = ImageDraw.Draw(bm)
        for _ in range(bird_drops):
            bx = rng.uniform(w * 0.14, w * 0.88)
            by = rng.uniform(h * 0.01, h * 0.09)
            r0 = max(5.0, min(w, h) * rng.uniform(0.008, 0.016))
            bd.ellipse((bx - r0, by - r0 * 0.7, bx + r0, by + r0 * 0.9), fill=235)
            rd_h.ellipse((bx - r0, by - r0 * 0.7, bx + r0, by + r0 * 0.9), fill=160)
            relief_dirty = True
            dlen = h * rng.uniform(0.08, 0.19)
            for si in range(8):
                t0 = si / 8.0
                t1 = (si + 1) / 8.0
                rw = max(2, int(round(r0 * (0.65 - 0.45 * t0))))
                bd.line([(bx, by + t0 * dlen), (bx + rng.uniform(-2, 2), by + t1 * dlen)], fill=int(215 * (1.0 - t0 * 0.7)), width=rw)
        bm = bm.filter(ImageFilter.GaussianBlur(radius=max(1.2, min(w, h) * 0.0022)))
        TP._overlay_masked_color(alb_rgb, box, (226, 224, 214), bm, strength=0.72)
        TP._overlay_masked_l(rgh_l, box, 234, bm, strength=0.92)

    # 12. Perimeter frame-gasket shadow & dust accumulation
    if edge_dirt > 0.01:
        ew = max(8, int(round(min(w, h) * 0.034)))
        em = Image.new("L", (w, h), 0)
        ed = ImageDraw.Draw(em)
        for i in range(ew):
            frac = (1.0 - i / float(ew)) ** 1.55
            val = int(round(frac * 255.0 * edge_dirt))
            ed.rectangle((i, i, w - 1 - i, h - 1 - i), outline=val)
        TP._overlay_masked_color(alb_rgb, box, (24, 22, 20), em, strength=0.82)
        TP._overlay_masked_l(ao_l, box, 144, em, strength=0.88)
        TP._overlay_masked_l(rgh_l, box, 224, em, strength=0.78)

    # Fold pixel-aligned chip/bolt/bird/adhesive micro-relief cleanly into the tangent normal map
    if relief_dirty:
        rel_n = TP._height_to_normal_fast(relief_h, strength=1.7)
        cur_n = nrm_rgb.crop(box)
        nrm_rgb.paste(TP._combine_normals(cur_n, rel_n), (x0, y0))


def _draw_led_matrix_panel(
    alb,
    h_draw,
    r_draw,
    rect: tuple[int, int, int, int],
    lines: list[tuple[str, int, tuple[int, int, int]]],
    border_col: tuple[int, int, int] | None = None,
    pitch: int = 16,
    arrow_right: bool = False,
    seed: int = 71,
    dead_count: int = 2,
    lens_wear: float = 0.26,
):
    """Render a weathered commercial dark-matrix discrete-LED dot display inside `rect`
    with deterministic per-diode brightness variation, 2-3 dim/aged LEDs (preserving
    100% letter legibility), and a dusty water-spotted polycarbonate cover lens.
    """
    from PIL import Image, ImageDraw, ImageOps
    import market_fonts as mf

    rng = random.Random(seed)
    x0, y0, x1, y1 = rect
    w, h = x1 - x0, y1 - y0
    draw = ImageDraw.Draw(alb)
    draw.rectangle((x0, y0, x1, y1), fill=(8, 11, 14))
    r_draw.rectangle((x0, y0, x1, y1), fill=118)
    h_draw.rectangle((x0, y0, x1, y1), fill=116)

    mask = Image.new("RGB", (w, h), (0, 0, 0))
    md = ImageDraw.Draw(mask)
    if len(lines) == 1:
        txt, sz, col = lines[0]
        cx = w * (0.40 if arrow_right else 0.50)
        md.text((cx, h * 0.52), txt, font=mf.pil_font("bold", sz), fill=col, anchor="mm")
    else:
        for li, (txt, sz, col) in enumerate(lines):
            frac = (li + 0.55) / len(lines)
            md.text((w * 0.50, h * frac), txt, font=mf.pil_font("bold", sz), fill=col, anchor="mm")

    if arrow_right:
        ac = lines[0][2]
        ax = int(w * 0.78)
        ay = int(h * 0.50)
        ah = int(h * 0.24)
        md.line(
            [(ax - ah * 0.55, ay - ah), (ax + ah * 0.35, ay), (ax - ah * 0.55, ay + ah)],
            fill=ac,
            width=max(16, pitch * 2),
        )

    if border_col is not None:
        inset = max(10, pitch)
        md.rectangle((inset, inset, w - inset - 1, h - inset - 1), outline=border_col, width=max(6, pitch - 2))

    mpx = mask.load()
    rad = max(3, int(round(pitch * 0.35)))
    lit_coords: list[tuple[int, int, int, int, int]] = []
    for gy in range(pitch // 2, h - pitch // 2 + 1, pitch):
        for gx in range(pitch // 2, w - pitch // 2 + 1, pitch):
            pr, pg, pb = mpx[gx, gy]
            if pr > 30 or pg > 30 or pb > 30:
                lit_coords.append((gx, gy, pr, pg, pb))

    # Pick a couple of burned-out / weak LED diodes deterministically without ever breaking legibility
    dead_set: set[tuple[int, int]] = set()
    dim_set: set[tuple[int, int]] = set()
    if len(lit_coords) > 24 and dead_count > 0:
        picks = rng.sample(lit_coords, min(dead_count * 2, len(lit_coords) // 10))
        for di, (gx, gy, _, _, _) in enumerate(picks):
            if di < dead_count:
                dead_set.add((gx, gy))
            else:
                dim_set.add((gx, gy))

    for gy in range(pitch // 2, h - pitch // 2 + 1, pitch):
        for gx in range(pitch // 2, w - pitch // 2 + 1, pitch):
            pr, pg, pb = mpx[gx, gy]
            px_abs, py_abs = x0 + gx, y0 + gy
            if pr > 30 or pg > 30 or pb > 30:
                if (gx, gy) in dead_set:
                    # Burned-out dark LED lens cap
                    draw.ellipse((px_abs - rad, py_abs - rad, px_abs + rad, py_abs + rad), fill=(18, 22, 24))
                    h_draw.ellipse((px_abs - rad, py_abs - rad, px_abs + rad, py_abs + rad), fill=142)
                    r_draw.ellipse((px_abs - rad, py_abs - rad, px_abs + rad, py_abs + rad), fill=96)
                    continue
                gain = rng.uniform(0.32, 0.52) if (gx, gy) in dim_set else rng.uniform(0.84, 1.08)
                # Subtle warm amber phosphor drift on aged LEDs
                wr = min(246, int(pr * 0.94 * gain + 10 * gain))
                wg = min(246, int(pg * 0.92 * gain + 8 * gain))
                wb = min(246, int(pb * 0.88 * gain + 6 * gain))
                halo = (int(wr * 0.30), int(wg * 0.30), int(wb * 0.30))
                draw.ellipse((px_abs - rad - 3, py_abs - rad - 3, px_abs + rad + 3, py_abs + rad + 3), fill=halo)
                draw.ellipse((px_abs - rad, py_abs - rad, px_abs + rad, py_abs + rad), fill=(wr, wg, wb))
                h_draw.ellipse((px_abs - rad, py_abs - rad, px_abs + rad, py_abs + rad), fill=166)
                r_draw.ellipse((px_abs - rad, py_abs - rad, px_abs + rad, py_abs + rad), fill=46)
            else:
                draw.ellipse((px_abs - rad + 1, py_abs - rad + 1, px_abs + rad - 1, py_abs + rad - 1), fill=(15, 19, 23))
                h_draw.ellipse((px_abs - rad + 1, py_abs - rad + 1, px_abs + rad - 1, py_abs + rad - 1), fill=136)

    # Dusty polycarbonate cover lens water-spot roughness & top visor rain grime
    if lens_wear > 0.01:
        import tex_props as TP

        crop_s, flip_s = _seed_crop(rng, 0.50, 0.85)
        imp_s = _load_imp_mask("SurfaceImperfections008", w, h, crop_box=crop_s, flip_x=flip_s)
        r_img_ref = getattr(r_draw, "_image", None)
        if imp_s is not None and r_img_ref is not None:
            s_hi = ImageOps.autocontrast(imp_s, cutoff=5)
            spot_m = s_hi.point(lambda v: 0 if v < 104 else min(255, int(round((v - 104) * 1.95 * lens_wear * 2.5))))
            TP._overlay_masked_l(r_img_ref, rect, 182, spot_m, strength=0.85)
            TP._overlay_masked_color(alb, rect, (124, 128, 124), spot_m, strength=0.14 * lens_wear)
        r_draw.rectangle((x0, y0, x1, y0 + max(10, int(h * 0.14))), fill=178)
        r_draw.rectangle((x0, y1 - max(8, int(h * 0.09)), x1, y1), fill=168)
        for yy in range(y0, y0 + max(8, int(h * 0.12))):
            frac = 1.0 - (yy - y0) / max(1.0, h * 0.12)
            if frac > 0.35:
                draw.line([(x0, yy), (x1 - 1, yy)], fill=(10, 12, 14))


# ==============================================================================
# Sheet 1: `gas-uv-wash-menu` (Native 4096x4096 Weathered Commercial Menu Board)
# ==============================================================================

def _build_menu_sheet(out_dir: Path) -> dict[str, Any]:
    """Native 4096x4096 commercial express-wash menu lightbox with realistic
    muted acrylic colors, subtle outdoor frame grime, and non-blooming night exposure.
    """
    from PIL import Image, ImageDraw
    import market_fonts as mf
    import tex_props as TP

    S = 4096
    alb = Image.new("RGB", (S, S), (18, 22, 30))
    h_img = Image.new("L", (S, S), 128)
    ao_img = Image.new("L", (S, S), 248)
    r_img = Image.new("L", (S, S), 64)  # satin-gloss outdoor acrylic (~0.25)
    m_img = Image.new("L", (S, S), 0)

    d = ImageDraw.Draw(alb)
    hd = ImageDraw.Draw(h_img)
    rd = ImageDraw.Draw(r_img)

    # Outer dark aluminum gasket border + muted slate acrylic backing
    d.rectangle((0, 0, S - 1, S - 1), fill=(16, 19, 24))
    d.rectangle((56, 56, S - 57, S - 57), fill=(22, 28, 38))
    hd.rectangle((56, 56, S - 57, S - 57), fill=142)

    # Header band (weathered commercial navy, zero neon saturation)
    for y in range(56, 744):
        t = (y - 56) / 688.0
        col = (int(20 + 10 * t), int(44 + 16 * t), int(78 + 22 * t))
        d.line([(56, y), (S - 57, y)], fill=col)
    # Muted ochre & crimson brand accent stripes
    d.rectangle((56, 744, S - 57, 792), fill=(186, 138, 34))
    d.rectangle((56, 792, S - 57, 824), fill=(144, 30, 34))

    _draw_fogline_mark(d, 432, 400, 244)
    d.text((784, 272), "FOGLINE", font=mf.pil_font("bold", 268), fill=(230, 232, 236), anchor="lm")
    d.text((2140, 280), "EXPRESS WASH", font=mf.pil_font("bold", 190), fill=(214, 168, 52), anchor="lm")
    d.text(
        (792, 552),
        "100% SOFT-CLOTH TUNNEL  •  SPOT-FREE RO RINSE  •  TURBO DRY",
        font=mf.pil_font("semibold", 92),
        fill=(178, 196, 214),
        anchor="lm",
    )

    # Three realistic desaturated commercial tier cards matching real SF express wash boards
    # (ULTIMATE top red header slightly UV-faded toward warm brick-salmon; taped `$18` vinyl
    # price-update patch sits over a slightly darker, sun-protected older price outline!)
    tiers = [
        (
            888, 1856,
            "ULTIMATE", "$18", "BEST VALUE",
            (154, 48, 46), (232, 232, 226), (28, 33, 42), (168, 56, 52), (98, 42, 42),
            [
                ("Ceramic Paint Shield", "Triple Foam Polish"),
                ("Underbody Rust Flush", "Wheel & Tire Shine"),
                ("Spot-Free RO Rinse", "High-Velocity Turbo Dry"),
            ],
        ),
        (
            1920, 2816,
            "DELUXE", "$15", "POPULAR",
            (172, 128, 34), (20, 22, 26), (28, 34, 44), (182, 134, 34), (108, 84, 32),
            [
                ("Triple Foam Conditioner", "Clear-Coat Wax"),
                ("Underbody Flush", "Wheel Blaster"),
                ("Spot-Free RO Rinse", "High-Velocity Turbo Dry"),
            ],
        ),
        (
            2880, 3648,
            "EXPRESS", "$11", None,
            (28, 72, 124), (234, 236, 238), (26, 33, 44), (48, 108, 168), (44, 78, 118),
            [
                ("Soft-Cloth Wash Bath", "High-PH Pre-Soak"),
                ("Spot-Free RO Rinse", "High-Velocity Turbo Dry"),
            ],
        ),
    ]

    f_tier = mf.pil_font("bold", 214)
    f_price = mf.pil_font("bold", 252)
    f_badge = mf.pil_font("bold", 88)
    f_feat = mf.pil_font("semibold", 104)

    for y0, y1, title, price, badge, hdr_col, hdr_txt, bg_col, chk_col, border_col, rows in tiers:
        d.rounded_rectangle((120, y0, S - 120, y1), radius=60, fill=bg_col, outline=border_col, width=14)
        hd.rounded_rectangle((120, y0, S - 120, y1), radius=60, fill=148, outline=110, width=14)
        hh = 304
        d.rounded_rectangle((120, y0, S - 120, y0 + hh), radius=60, fill=hdr_col)
        d.rectangle((120, y0 + hh - 60, S - 120, y0 + hh), fill=hdr_col)
        d.text((248, y0 + hh * 0.52), title, font=f_tier, fill=hdr_txt, anchor="lm")
        if badge:
            bx0 = 1580 if title == "ULTIMATE" else 1340
            b_fill = (204, 166, 56) if title == "ULTIMATE" else (24, 30, 40)
            b_txt = (20, 18, 16) if title == "ULTIMATE" else (216, 178, 66)
            d.rounded_rectangle((bx0, y0 + 72, bx0 + 712, y0 + 224), radius=72, fill=b_fill)
            _draw_centered(d, (bx0, y0 + 72, bx0 + 712, y0 + 224), badge, f_badge, b_txt)
        if title == "ULTIMATE":
            # Sun-protected darker crimson ghost rectangle + slightly offset vinyl `$18` price-change sticker!
            px0, py0, px1, py1 = S - 796, y0 + 24, S - 178, y0 + hh - 20
            d.rectangle((px0 - 12, py0 - 6, px1 + 8, py1 + 10), fill=(122, 26, 28))
            d.rounded_rectangle((px0, py0, px1, py1), radius=14, fill=(138, 28, 30), outline=(92, 20, 22), width=6)
            hd.rounded_rectangle((px0, py0, px1, py1), radius=14, fill=162, outline=118, width=6)
            rd.rounded_rectangle((px0, py0, px1, py1), radius=14, fill=48)  # newer glossier vinyl patch!
            # Subtle translucent tape strip securing the top-right edge of the price update decal
            d.rectangle((px1 - 92, py0 - 16, px1 + 16, py0 + 54), fill=(198, 188, 152))
            rd.rectangle((px1 - 92, py0 - 16, px1 + 16, py0 + 54), fill=152)
            hd.rectangle((px1 - 92, py0 - 16, px1 + 16, py0 + 54), fill=174)
        d.text((S - 248, y0 + hh * 0.52), price, font=f_price, fill=hdr_txt, anchor="rm")

        body_y0 = y0 + hh + 56
        row_h = (y1 - body_y0 - 40) / max(1, len(rows))
        for ri, (left_txt, right_txt) in enumerate(rows):
            ry = body_y0 + (ri + 0.5) * row_h
            _draw_checkmark(d, 296, ry, 108, chk_col)
            d.text((400, ry), left_txt, font=f_feat, fill=(210, 218, 226), anchor="lm")
            _draw_checkmark(d, 2160, ry, 108, chk_col)
            d.text((2264, ry), right_txt, font=f_feat, fill=(210, 218, 226), anchor="lm")

    # Bottom footer strip
    d.rectangle((56, 3704, S - 57, S - 57), fill=(18, 24, 34))
    d.rectangle((56, 3704, S - 57, 3728), fill=(188, 140, 32))
    _draw_centered(
        d,
        (96, 3736, S - 96, S - 72),
        "SAVE $2 WITH FUEL RECEIPT CODE  •  PAY AT KIOSK →",
        mf.pil_font("bold", 116),
        (216, 178, 62),
    )
    # Glossy acrylic center (`46` ~0.18) vs matte gasket frame (`148`), leaving high grazing contrast
    rd.rectangle((56, 56, S - 57, S - 57), fill=46)
    rd.rectangle((0, 0, 56, S), fill=148)
    rd.rectangle((S - 56, 0, S, S), fill=148)
    rd.rectangle((0, 0, S, 56), fill=148)
    rd.rectangle((0, S - 56, S, S), fill=148)

    # Subtle aged fluorescent tube backlight dimming in lower-left & top-right corners (reads at night!)
    from PIL import ImageChops, ImageFilter
    tube_v = Image.new("L", (256, 256), 255)
    tvd = ImageDraw.Draw(tube_v)
    tvd.ellipse((-45, 165, 118, 300), fill=182)   # aging ballast end shadow lower-left
    tvd.ellipse((175, -35, 305, 92), fill=208)    # subtle dim upper-right corner
    tube_v = tube_v.filter(ImageFilter.GaussianBlur(radius=28.0)).resize((S, S), Image.Resampling.BILINEAR)
    alb = ImageChops.multiply(alb, Image.merge("RGB", (tube_v, tube_v, tube_v)))

    nrm = TP._height_to_normal_fast(h_img, strength=1.8)
    _apply_outdoor_sign_weathering(
        alb, nrm, ao_img, r_img, (0, 0, S, S),
        substrate="acrylic_lightbox",
        seed=401,
        leak_id="Leaking008",
        rain_strength=0.34,
        scuff_strength=0.22,
        salt_haze=0.24,
        uv_bleach=0.28,
        edge_chip=0.0,
        metal_grain=0.05,
        edge_dirt=0.40,
        # Drip trails directly aligned beneath the 2 real 3D gooseneck light arms (`u = 0.184, 0.816`)
        drip_anchors=((0.184, 0.012, 0.09), (0.816, 0.012, 0.09), (0.50, 0.012, 0.06)),
        bird_drops=1,
        bottom_debris=0.62,
        m_l=m_img,
    )
    orm = Image.merge("RGB", (ao_img, r_img, m_img))
    _remove_stale(out_dir, ("wash-menu_albedo.png", "wash-menu_normal.png", "wash-menu_orm.png"))
    return {
        "material": "gas-uv-wash-menu",
        "albedo": _save_jpeg_ref(alb, out_dir, "wash-menu_albedo.jpg"),
        "normal": _save_jpeg_ref(nrm, out_dir, "wash-menu_normal.jpg", quality=92),
        "orm": _save_jpeg_ref(orm, out_dir, "wash-menu_orm.jpg", quality=92),
        "normal_strength": 0.52,
        "backlit": True,
    }


# ==============================================================================
# Sheet 2: `gas-uv-wash-kiosk` (2048x2048 JPEG, Backlit Kiosk UI, LED Signs &
# Shipped Optical Fresnel Green Traffic Lens)
# ==============================================================================

def _build_kiosk_sheet(out_dir: Path) -> dict[str, Any]:
    from PIL import Image, ImageChops, ImageDraw, ImageOps
    import market_fonts as mf
    import tex_props as TP

    S = 2048  # 2x R_GRID
    alb = Image.new("RGB", (S, S), (10, 14, 20))
    h_img = Image.new("L", (S, S), 128)
    ao_img = Image.new("L", (S, S), 250)
    r_img = Image.new("L", (S, S), 34)
    m_img = Image.new("L", (S, S), 0)

    d = ImageDraw.Draw(alb)
    hd = ImageDraw.Draw(h_img)
    rd = ImageDraw.Draw(r_img)

    # --- Region A (0..1080, 0..1024): Pay Kiosk Touchscreen UI ---
    d.rectangle((0, 0, 1080, 1024), fill=(14, 26, 44))
    rd.rectangle((0, 0, 1080, 1024), fill=22)  # glossy capacitive touch glass (~0.09)
    d.rectangle((0, 0, 1080, 136), fill=(22, 54, 98))
    d.rectangle((0, 136, 1080, 148), fill=(198, 148, 34))
    _draw_fogline_mark(d, 76, 68, 44)
    d.text((138, 70), "FOGLINE EXPRESS WASH", font=mf.pil_font("bold", 50), fill=(238, 240, 244), anchor="lm")
    d.ellipse((832, 48, 868, 84), fill=(42, 206, 98))
    d.text((884, 68), "READY", font=mf.pil_font("bold", 38), fill=(142, 232, 168), anchor="lm")

    _draw_centered(d, (32, 168, 1048, 268), "SELECT WASH OR ENTER CODE", mf.pil_font("bold", 56), (232, 238, 246))
    cards = [
        (36, 288, 362, 720, "ULTIMATE", "$18", "Ceramic + Foam", (152, 34, 38), (242, 244, 246)),
        (378, 288, 702, 720, "DELUXE", "$15", "Foam + Wax", (188, 136, 28), (20, 22, 26)),
        (718, 288, 1044, 720, "EXPRESS", "$11", "Soft Cloth", (30, 82, 146), (242, 244, 246)),
    ]
    for cx0, cy0, cx1, cy1, lbl, pr, sub, col, tcol in cards:
        d.rounded_rectangle((cx0, cy0, cx1, cy1), radius=26, fill=col, outline=(218, 224, 232), width=6)
        hd.rounded_rectangle((cx0, cy0, cx1, cy1), radius=26, fill=146, outline=108, width=6)
        _draw_centered(d, (cx0, cy0 + 24, cx1, cy0 + 124), lbl, mf.pil_font("bold", 52), tcol)
        _draw_centered(d, (cx0, cy0 + 132, cx1, cy0 + 300), pr, mf.pil_font("bold", 120), tcol)
        _draw_centered(d, (cx0, cy0 + 312, cx1, cy1 - 24), sub, mf.pil_font("semibold", 36), tcol)

    d.rounded_rectangle((36, 756, 524, 888), radius=22, fill=(30, 132, 68), outline=(128, 216, 158), width=4)
    _draw_centered(d, (36, 756, 524, 888), "ENTER WASH CODE", mf.pil_font("bold", 42), (240, 244, 242))
    d.rounded_rectangle((556, 756, 1044, 888), radius=22, fill=(32, 76, 130), outline=(116, 182, 232), width=4)
    _draw_centered(d, (556, 756, 1044, 888), "TAP OR INSERT CARD", mf.pil_font("bold", 40), (236, 244, 250))
    _draw_centered(d, (32, 912, 1048, 1000), "CARDS • TAP PAY • CASH  |  NO CHANGE OVER $5", mf.pil_font("semibold", 33), (162, 192, 218))

    # Realistic greasy fingerprint smudge roughness patches right over popular touch targets (`0.09 -> 0.44`)
    # plus perimeter bezel dust & coastal spray water spots!
    from PIL import ImageFilter
    fp_m = Image.new("L", (1080, 1024), 0)
    fpd = ImageDraw.Draw(fp_m)
    for fx, fy, rx, ry, val in (
        (206, 520, 96, 84, 185),   # ULTIMATE $18 button cluster
        (542, 512, 118, 98, 235),  # DELUXE $15 most-tapped button
        (882, 528, 92, 78, 175),   # EXPRESS $11 button cluster
        (280, 822, 112, 56, 195),  # ENTER WASH CODE
        (800, 822, 136, 62, 245),  # TAP OR INSERT CARD
    ):
        fpd.ellipse((fx - rx, fy - ry, fx + rx, fy + ry), fill=val)
    fp_m = fp_m.filter(ImageFilter.GaussianBlur(radius=28.0))
    imp_fp = _load_imp_mask("SurfaceImperfections008", 1080, 1024, crop_box=(0.12, 0.14, 0.78, 0.84))
    if imp_fp is not None:
        fp_m = ImageChops.multiply(fp_m, ImageOps.autocontrast(imp_fp, cutoff=4).point(lambda v: min(255, int(round(115 + v * 0.62)))))
    TP._overlay_masked_l(r_img, (0, 0, 1080, 1024), 114, fp_m, strength=0.92)
    TP._overlay_masked_color(alb, (0, 0, 1080, 1024), (156, 162, 166), fp_m, strength=0.08)
    # Bezel dust rim along glass perimeter
    for bi in range(18):
        fv = int(round(((1.0 - bi / 18.0) ** 1.5) * 185))
        rd.rectangle((bi, bi, 1079 - bi, 1023 - bi), outline=max(32, fv))

    # --- Region B (1080, 0, 1620, 360): Weathered LED Dot-Matrix OPEN Sign ---
    _draw_led_matrix_panel(
        alb, hd, rd, (1080, 0, 1620, 360),
        [("OPEN", 184, (36, 212, 96))],
        border_col=(24, 154, 72),
        pitch=16,
        seed=201,
        dead_count=3,
        lens_wear=0.34,
    )

    # --- Region C (1080, 360, 1620, 720): Weathered LED Dot-Matrix GO > Sign ---
    _draw_led_matrix_panel(
        alb, hd, rd, (1080, 360, 1620, 720),
        [("GO", 204, (36, 216, 102))],
        border_col=(24, 154, 72),
        pitch=16,
        arrow_right=True,
        seed=202,
        dead_count=2,
        lens_wear=0.28,
    )

    # --- Region G (1632, 0, 2040, 408): Shipped Optical LED Fresnel GREEN Traffic Signal Lens ---
    lx0, ly0, lx1, ly1 = 1632, 0, 2040, 408
    lw, lh = lx1 - lx0, ly1 - ly0
    d.rectangle((lx0, ly0, lx1, ly1), fill=(12, 24, 20))
    if SIGNAL_LENSES_PNG.is_file():
        sheet = Image.open(SIGNAL_LENSES_PNG).convert("RGB")
        hw_s, hh_s = sheet.width // 2, sheet.height // 2
        unlit_grn = sheet.crop((0, hh_s, hw_s, sheet.height)).resize((lw, lh), Image.Resampling.LANCZOS)
        lit_fresnel = sheet.crop((hw_s, hh_s, sheet.width, sheet.height)).resize((lw, lh), Image.Resampling.LANCZOS)
        # Tint the optical Fresnel LED matrix emerald traffic-signal green over the green lens housing
        tint = Image.new("RGB", (lw, lh), (58, 224, 146))
        lit_grn = ImageChops.multiply(lit_fresnel, tint)
        blended = ImageChops.add(unlit_grn, lit_grn, scale=1.18, offset=0)
        alb.paste(blended, (lx0, ly0))
        # Optical Fresnel cell bump into heightmap + glossy polycarbonate glass roughness
        f_gray = ImageOps.grayscale(lit_fresnel)
        h_img.paste(f_gray.point(lambda v: int(round(114 + v * 0.22))), (lx0, ly0))
        rd.rectangle((lx0, ly0, lx1, ly1), fill=22)

    # --- Region D (0, 1024, 1024, 1536): Payment Module Backlit Graphic Bezel ---
    d.rectangle((0, 1024, 1024, 1536), fill=(18, 22, 28))
    rd.rectangle((0, 1024, 1024, 1536), fill=72)
    d.rounded_rectangle((28, 1052, 376, 1508), radius=20, fill=(24, 30, 38), outline=(56, 172, 92), width=6)
    _draw_centered(d, (36, 1068, 368, 1156), "INSERT BILLS", mf.pil_font("bold", 44), (108, 224, 142))
    _draw_centered(d, (36, 1156, 368, 1244), "$1  $5  $10  $20", mf.pil_font("bold", 40), (224, 232, 228))
    for cy_off in (1308, 1380, 1444):
        d.polygon(
            [(140, cy_off - 20), (202, cy_off + 24), (264, cy_off - 20),
             (240, cy_off - 20), (202, cy_off + 6), (164, cy_off - 20)],
            fill=(48, 210, 102),
        )
    d.rounded_rectangle((400, 1052, 780, 1508), radius=20, fill=(18, 36, 60), outline=(72, 162, 224), width=6)
    _draw_centered(d, (408, 1072, 772, 1156), "TAP OR INSERT", mf.pil_font("bold", 44), (232, 240, 248))
    ncx, ncy = 556, 1292
    for rad in (32, 60, 88, 116):
        d.arc((ncx - rad, ncy - rad, ncx + rad, ncy + rad), start=-46, end=46, fill=(104, 204, 242), width=12)
    d.ellipse((ncx - 10, ncy - 10, ncx + 10, ncy + 10), fill=(104, 204, 242))
    for bi, (bc, bt) in enumerate((((28, 70, 152), "CHIP"), ((182, 52, 36), "TAP"), ((198, 148, 28), "PIN"))):
        bx = 424 + bi * 112
        d.rounded_rectangle((bx, 1412, bx + 96, 1476), radius=10, fill=bc)
        _draw_centered(d, (bx, 1412, bx + 96, 1476), bt, mf.pil_font("bold", 28), (242, 244, 246))
    d.rounded_rectangle((804, 1052, 996, 1508), radius=20, fill=(26, 32, 40), outline=(136, 154, 174), width=4)
    _draw_centered(d, (808, 1080, 992, 1184), "RECEIPT", mf.pil_font("bold", 38), (222, 230, 238))
    d.polygon([(860, 1280), (900, 1352), (940, 1280)], fill=(214, 168, 46))
    d.rectangle((840, 1392, 960, 1424), fill=(8, 10, 14))

    # --- Region E (1024, 1024, 2048, 1536): Chemical Room PLC/HMI SCADA Monitor ---
    d.rectangle((1024, 1024, 2048, 1536), fill=(10, 20, 32))
    d.rectangle((1024, 1024, 2048, 1108), fill=(22, 48, 80))
    d.text((1056, 1066), "FOGLINE TUNNEL PLC  •  AUTO RUN", font=mf.pil_font("bold", 44), fill=(116, 224, 156), anchor="lm")
    bars = [
        ("PRE-SOAK", 0.82, (48, 140, 224)),
        ("TRIPLE FM", 0.74, (196, 68, 138)),
        ("CERAMIC", 0.91, (214, 162, 40)),
        ("RO RINSE", 0.88, (54, 204, 196)),
    ]
    for bi, (blbl, frac, bcol) in enumerate(bars):
        bx = 1064 + bi * 236
        d.rectangle((bx, 1148, bx + 172, 1396), fill=(18, 28, 42), outline=(88, 112, 138), width=4)
        fy = int(1396 - frac * 232)
        d.rectangle((bx + 8, fy, bx + 164, 1388), fill=bcol)
        _draw_centered(d, (bx, 1404, bx + 172, 1456), blbl, mf.pil_font("bold", 30), (208, 224, 238))
        _draw_centered(d, (bx, fy + 20, bx + 172, fy + 68), f"{int(frac * 100)}%", mf.pil_font("bold", 36), (12, 16, 22))
    d.rectangle((1052, 1464, 2020, 1520), fill=(14, 32, 52))
    _draw_centered(d, (1052, 1464, 2020, 1520), "LINE: 1140 PSI  |  CONVEYOR: 38 RPM  |  NO FAULTS", mf.pil_font("semibold", 34), (132, 226, 168))

    # --- Region F (0..2048, 1536..2048): Four Weathered Tunnel Overhead LED Stage Banners ---
    _draw_led_matrix_panel(alb, hd, rd, (0, 1536, 1024, 1792), [("PRE-SOAK", 132, (62, 198, 232))], border_col=(28, 128, 172), pitch=12, seed=203, dead_count=3, lens_wear=0.38)
    _draw_led_matrix_panel(alb, hd, rd, (1024, 1536, 2048, 1792), [("TRIPLE FOAM", 112, (224, 112, 172))], border_col=(198, 156, 48), pitch=12, seed=204, dead_count=4, lens_wear=0.40)
    _draw_led_matrix_panel(alb, hd, rd, (0, 1792, 1024, 2048), [("SPOT-FREE", 128, (104, 214, 232))], border_col=(48, 162, 188), pitch=12, seed=205, dead_count=2, lens_wear=0.36)
    _draw_led_matrix_panel(alb, hd, rd, (1024, 1792, 2048, 2048), [("TURBO DRY", 132, (232, 164, 42))], border_col=(188, 118, 26), pitch=12, seed=206, dead_count=3, lens_wear=0.34)

    nrm = TP._height_to_normal_fast(h_img, strength=1.8)
    # Subtle outdoor grime & thumb-wear scuffing on Payment Bezel (`Region D`)
    _apply_outdoor_sign_weathering(
        alb, nrm, ao_img, r_img, (0, 1024, 1024, 1536),
        substrate="acrylic_lightbox", seed=207, leak_id="Leaking008",
        rain_strength=0.14, scuff_strength=0.22, salt_haze=0.18, uv_bleach=0.08,
        edge_chip=0.0, metal_grain=0.0, edge_dirt=0.28, m_l=m_img,
    )
    orm = Image.merge("RGB", (ao_img, r_img, m_img))
    _remove_stale(out_dir, ("wash-kiosk_albedo.png", "wash-kiosk_normal.png", "wash-kiosk_orm.png"))
    return {
        "material": "gas-uv-wash-kiosk",
        "albedo": _save_jpeg_ref(alb, out_dir, "wash-kiosk_albedo.jpg"),
        "normal": _save_jpeg_ref(nrm, out_dir, "wash-kiosk_normal.jpg", quality=92),
        "orm": _save_jpeg_ref(orm, out_dir, "wash-kiosk_orm.jpg", quality=92),
        "normal_strength": 0.48,
        "backlit": True,
    }


# ==============================================================================
# Sheet 3: `gas-uv-wash-signs` (Native 4096x4096 Real-World-Ref Weathered Signs,
# Shipped `doNotEnter-v1.glb` & Shipped Unlit Red Optical Lens)
# ==============================================================================

def _build_signs_sheet(out_dir: Path) -> dict[str, Any]:
    from PIL import Image, ImageDraw, ImageOps
    import market_fonts as mf
    import tex_props as TP

    S = 4096  # 4x R_GRID
    alb = Image.new("RGB", (S, S), (218, 220, 218))
    h_img = Image.new("L", (S, S), 128)
    ao_img = Image.new("L", (S, S), 250)
    r_img = Image.new("L", (S, S), 96)   # weathered satin painted aluminum (~0.38)
    m_img = Image.new("L", (S, S), 24)

    d = ImageDraw.Draw(alb)
    hd = ImageDraw.Draw(h_img)
    rd = ImageDraw.Draw(r_img)
    md = ImageDraw.Draw(m_img)

    # --- Region A (0, 0, 1440, 2320): Weathered Aluminum Driver Entry Safety Sign ---
    d.rectangle((0, 0, 1440, 2320), fill=(224, 224, 218))
    rd.rectangle((0, 0, 1440, 2320), fill=72)  # satin baked-enamel aluminum (~0.28) for grazing contrast
    d.rounded_rectangle((36, 36, 1404, 2284), radius=48, fill=(228, 228, 222), outline=(34, 40, 48), width=20)
    hd.rounded_rectangle((36, 36, 1404, 2284), radius=48, fill=140, outline=108, width=20)
    d.rounded_rectangle((56, 56, 1384, 420), radius=34, fill=(26, 66, 118))
    _draw_centered(d, (56, 72, 1384, 256), "BEFORE ENTERING", mf.pil_font("bold", 122), (236, 236, 232))
    _draw_centered(d, (56, 256, 1384, 404), "FOLLOW CONVEYOR SAFETY STEPS", mf.pil_font("semibold", 64), (222, 186, 68))
    # UV-weathered warm brick-salmon safety crimson bar
    d.rectangle((70, 456, 1370, 744), fill=(166, 44, 44))
    _draw_centered(d, (70, 456, 1370, 744), "SHIFT TO NEUTRAL (N)", mf.pil_font("bold", 108), (238, 236, 232))

    steps = [
        ("1", "SHIFT INTO NEUTRAL", "Keep engine running"),
        ("2", "FOOT OFF BRAKE", "Do not press brake in tunnel"),
        ("3", "HANDS OFF WHEEL", "Track guides your tires"),
        ("4", "FOLD MIRRORS", "Remove loose antennas & racks"),
    ]
    for si, (num, main_t, sub_t) in enumerate(steps):
        sy = 804 + si * 308
        d.ellipse((104, sy + 20, 280, sy + 196), fill=(26, 66, 118))
        _draw_centered(d, (104, sy + 20, 280, sy + 196), num, mf.pil_font("bold", 116), (236, 236, 232))
        d.text((332, sy + 84), main_t, font=mf.pil_font("bold", 84), fill=(26, 30, 36), anchor="lm")
        d.text((332, sy + 192), sub_t, font=mf.pil_font("semibold", 58), fill=(76, 82, 92), anchor="lm")
        if si < 3:
            d.line([(104, sy + 276), (1336, sy + 276)], fill=(186, 190, 194), width=6)

    d.rectangle((70, 2052, 1370, 2248), fill=(198, 152, 34))
    _draw_centered(d, (70, 2052, 1370, 2248), "REMAIN IN VEHICLE  •  WATCH EXIT SIGNAL", mf.pil_font("bold", 56), (22, 24, 28))
    for rx, ry in ((100, 100), (1340, 100), (100, 2220), (1340, 2220)):
        d.ellipse((rx - 22, ry - 22, rx + 22, ry + 22), fill=(116, 112, 108), outline=(48, 38, 32), width=6)
        hd.ellipse((rx - 22, ry - 22, rx + 22, ry + 22), fill=186)
        md.ellipse((rx - 22, ry - 22, rx + 22, ry + 22), fill=215)

    # --- Region A2 (1440, 0, 2496, 1360): Kiosk -X Side "PULL FORWARD TO PAY" Placard ---
    d.rectangle((1440, 0, 2496, 1360), fill=(224, 224, 218))
    rd.rectangle((1440, 0, 2496, 1360), fill=72)
    d.rounded_rectangle((1472, 32, 2464, 1328), radius=42, fill=(228, 228, 222), outline=(34, 42, 54), width=18)
    hd.rounded_rectangle((1472, 32, 2464, 1328), radius=42, fill=140, outline=108, width=18)
    d.rounded_rectangle((1492, 52, 2444, 340), radius=28, fill=(26, 66, 118))
    _draw_centered(d, (1492, 68, 2444, 208), "AUTOMATED PAY", mf.pil_font("bold", 94), (238, 238, 234))
    _draw_centered(d, (1492, 204, 2444, 324), "FOGLINE EXPRESS WASH", mf.pil_font("semibold", 56), (218, 178, 60))
    _draw_centered(d, (1492, 396, 2444, 520), "PULL FORWARD", mf.pil_font("bold", 104), (24, 28, 34))
    _draw_centered(d, (1492, 512, 2444, 624), "TO DRIVER WINDOW", mf.pil_font("bold", 78), (164, 46, 44))
    # Bold directional arrow pointing right (+Z toward pay window!)
    d.rectangle((1640, 696, 2120, 772), fill=(26, 66, 118))
    d.polygon([(2088, 624), (2300, 734), (2088, 844)], fill=(26, 66, 118))
    # Payment acceptance badges
    d.rounded_rectangle((1524, 900, 2412, 1120), radius=24, fill=(214, 216, 212), outline=(146, 152, 158), width=6)
    _draw_centered(d, (1524, 920, 2412, 1012), "TAP CARD • CHIP • CASH", mf.pil_font("bold", 62), (26, 32, 40))
    _draw_centered(d, (1524, 1012, 2412, 1104), "OR ENTER FUEL RECEIPT CODE", mf.pil_font("semibold", 48), (64, 72, 82))
    d.rectangle((1492, 1156, 2444, 1296), fill=(196, 150, 32))
    _draw_centered(d, (1492, 1156, 2444, 1296), "MAX HEIGHT 7' 0\"  •  NO DUALS", mf.pil_font("bold", 54), (22, 24, 28))
    # Corner steel mounting bolt seats matching physical 3D bolts on `cw-kiosk-instr-uv`
    for rx, ry in ((1518, 84), (2418, 84), (1518, 1276), (2418, 1276)):
        d.ellipse((rx - 18, ry - 18, rx + 18, ry + 18), fill=(108, 104, 100), outline=(46, 36, 30), width=5)
        hd.ellipse((rx - 18, ry - 18, rx + 18, ry + 18), fill=182)
        md.ellipse((rx - 18, ry - 18, rx + 18, ry + 18), fill=210)

    # --- Region A3 (1440, 1360, 2400, 2320): Shipped Unlit RED Optical Fresnel Lens ---
    rx0, ry0, rx1, ry1 = 1440, 1360, 2400, 2320
    rw, rh = rx1 - rx0, ry1 - ry0
    d.rectangle((rx0, ry0, rx1, ry1), fill=(24, 22, 22))
    if SIGNAL_LENSES_PNG.is_file():
        sheet = Image.open(SIGNAL_LENSES_PNG).convert("RGB")
        hw_s, hh_s = sheet.width // 2, sheet.height // 2
        unlit_red = sheet.crop((0, 0, hw_s, hh_s)).resize((rw, rh), Image.Resampling.LANCZOS)
        alb.paste(unlit_red, (rx0, ry0))
        f_gray = ImageOps.grayscale(unlit_red)
        h_img.paste(f_gray.point(lambda v: int(round(118 + v * 0.18))), (rx0, ry0))
        rd.rectangle((rx0, ry0, rx1, ry1), fill=24)
        md.rectangle((rx0, ry0, rx1, ry1), fill=0)

    # --- Region B (2496, 0, 4096, 512): Weathered Yellow PVC Clearance Bar Graphic ---
    bw, bh = 1600, 512
    bar_img = Image.new("RGB", (bw, bh), (186, 140, 22))
    bd = ImageDraw.Draw(bar_img)
    for sx in range(-180, 380, 110):
        pts_l = [(sx, bh), (sx + 58, bh), (sx + 180, 0), (sx + 122, 0)]
        bd.polygon(pts_l, fill=(18, 20, 22))
        pts_r = [(bw - sx, bh), (bw - sx - 58, bh), (bw - sx - 180, 0), (bw - sx - 122, 0)]
        bd.polygon(pts_r, fill=(18, 20, 22))
    bd.rectangle((272, 24, bw - 272, bh - 24), fill=(192, 146, 24), outline=(16, 18, 20), width=22)
    _draw_centered(bd, (292, 42, bw - 292, 232), "MAX CLEARANCE", mf.pil_font("bold", 108), (14, 16, 18))
    _draw_centered(bd, (292, 212, bw - 292, 468), "7' 0\"", mf.pil_font("bold", 252), (14, 16, 18))

    # Realistic vehicle roof-rack, antenna & black-rubber impact scrape gouges sweeping across lower half
    # of `7' 0"` and chipping hazard chevrons (tells the story of tall SUVs/vans grazing the PVC tube!)
    rng_bar = random.Random(3031)
    for _ in range(14):
        sx0 = rng_bar.uniform(90, bw * 0.58)
        slen = rng_bar.uniform(180, 540)
        sy0 = rng_bar.uniform(bh * 0.44, bh * 0.90)
        arc_dy = rng_bar.uniform(-22.0, 26.0)
        is_rubber = rng_bar.random() < 0.62
        sc_col = (28, 30, 32) if is_rubber else (218, 206, 154)
        sw = int(rng_bar.uniform(4, 13))
        pts_s = []
        for ki in range(9):
            t = ki / 8.0
            px_s = sx0 + t * slen
            py_s = sy0 + math.sin(t * math.pi) * arc_dy + rng_bar.uniform(-2.5, 2.5)
            pts_s.append((px_s, py_s))
        bd.line(pts_s, fill=sc_col, width=sw, joint="curve")
        # Emboss recessed gouge + matte roughness onto main canvas
        pts_abs = [(2496 + px_s, py_s) for px_s, py_s in pts_s]
        hd.line(pts_abs, fill=92 if not is_rubber else 138, width=sw + 2)
        rd.line(pts_abs, fill=224, width=sw + 6)

    alb.paste(bar_img, (2496, 0))
    # Preserve matte gouge scratches while keeping unscraped PVC satin-gloss (~0.30)
    rd.rectangle((2496, 0, 4096, 512), fill=76)
    rng_bar2 = random.Random(3031)
    for _ in range(14):
        sx0 = rng_bar2.uniform(90, bw * 0.58)
        slen = rng_bar2.uniform(180, 540)
        sy0 = rng_bar2.uniform(bh * 0.44, bh * 0.90)
        arc_dy = rng_bar2.uniform(-22.0, 26.0)
        _ = rng_bar2.random()
        sw = int(rng_bar2.uniform(4, 13))
        pts_abs = [(2496 + sx0 + (ki / 8.0) * slen, sy0 + math.sin((ki / 8.0) * math.pi) * arc_dy + rng_bar2.uniform(-2.5, 2.5)) for ki in range(9)]
        rd.line(pts_abs, fill=224, width=sw + 6)
    md.rectangle((2496, 0, 4096, 512), fill=0)

    # --- Region B2 (2496, 512, 4096, 848): THANK YOU Exit Lintel Sign ---
    d.rectangle((2496, 512, 4096, 848), fill=(24, 62, 112))
    rd.rectangle((2496, 512, 4096, 848), fill=74)
    d.rectangle((2522, 538, 4070, 822), outline=(202, 158, 38), width=16)
    _draw_centered(d, (2536, 548, 4056, 694), "THANK YOU FOR VISITING FOGLINE", mf.pil_font("bold", 82), (234, 236, 238))
    _draw_centered(d, (2536, 690, 4056, 814), "WATCH FOR PEDESTRIANS ON LINCOLN WAY", mf.pil_font("semibold", 64), (218, 186, 78))
    for rx, ry in ((2564, 574), (4028, 574), (2564, 786), (4028, 786)):
        d.ellipse((rx - 14, ry - 14, rx + 14, ry + 14), fill=(116, 114, 110), outline=(44, 36, 30), width=4)
        hd.ellipse((rx - 14, ry - 14, rx + 14, ry + 14), fill=176)
        md.ellipse((rx - 14, ry - 14, rx + 14, ry + 14), fill=210)

    # --- Region C (2496, 848, 3296, 1648): Analog Liquid-Filled PSI Pressure Gauge ---
    gcx, gcy, gr = 2896, 1248, 370
    d.rectangle((2496, 848, 3296, 1648), fill=(48, 54, 62))
    d.ellipse((gcx - gr, gcy - gr, gcx + gr, gcy + gr), fill=(232, 230, 222), outline=(88, 94, 102), width=24)
    rd.ellipse((gcx - gr, gcy - gr, gcx + gr, gcy + gr), fill=24)
    hd.ellipse((gcx - gr, gcy - gr, gcx + gr, gcy + gr), fill=118, outline=168, width=24)
    d.arc((gcx - 300, gcy - 300, gcx + 300, gcy + 300), start=-12, end=42, fill=(178, 32, 32), width=34)
    f_gnum = mf.pil_font("bold", 50)
    for ti in range(31):
        frac = ti / 30.0
        ang = math.radians(225.0 - frac * 270.0)
        is_maj = (ti % 6 == 0)
        r_in = 250 if is_maj else 276
        r_out = 312
        x_a, y_a = gcx + math.cos(ang) * r_in, gcy - math.sin(ang) * r_in
        x_b, y_b = gcx + math.cos(ang) * r_out, gcy - math.sin(ang) * r_out
        tcol = (172, 28, 28) if frac >= 0.8 else (22, 26, 30)
        d.line([(x_a, y_a), (x_b, y_b)], fill=tcol, width=12 if is_maj else 6)
        if is_maj:
            tx, ty = gcx + math.cos(ang) * 196, gcy - math.sin(ang) * 196
            d.text((tx, ty), str(ti * 50), font=f_gnum, fill=tcol, anchor="mm")
    d.text((gcx, gcy + 88), "PSI", font=mf.pil_font("bold", 76), fill=(24, 30, 38), anchor="mm")
    d.text((gcx, gcy + 180), "LIQUID FILLED", font=mf.pil_font("semibold", 42), fill=(84, 92, 104), anchor="mm")
    n_ang = math.radians(225.0 - (1080.0 / 1500.0) * 270.0)
    d.line(
        [(gcx - math.cos(n_ang) * 76, gcy + math.sin(n_ang) * 76),
         (gcx + math.cos(n_ang) * 268, gcy - math.sin(n_ang) * 268)],
        fill=(18, 20, 24),
        width=18,
    )
    d.ellipse((gcx - 40, gcy - 40, gcx + 40, gcy + 40), fill=(36, 40, 46), outline=(172, 142, 62), width=10)

    # --- Region D (3296, 848, 4096, 1648): Shipped Weathered California DO NOT ENTER Sign ---
    # Directly embeds `public/assets/street-signs/doNotEnter-v1.glb` albedo + microprismatic normal & ORM!
    dne_box = (3296, 848, 4096, 1648)
    dne_maps = _extract_glb_sign_maps(SIGN_GLB_DNE) if SIGN_GLB_DNE.is_file() else {}
    if "albedo" in dne_maps:
        alb.paste(dne_maps["albedo"].resize((800, 800), Image.Resampling.LANCZOS), (3296, 848))
        if "orm" in dne_maps:
            o_im = dne_maps["orm"].resize((800, 800), Image.Resampling.LANCZOS)
            or_, og_, ob_ = o_im.split()
            ao_img.paste(or_, (3296, 848))
            r_img.paste(og_, (3296, 848))
            m_img.paste(ob_, (3296, 848))
    else:
        d.rectangle(dne_box, fill=(224, 224, 220))
        d.ellipse((3336, 888, 4056, 1608), fill=(168, 30, 32))
        d.rectangle((3436, 1204, 3956, 1292), fill=(234, 234, 230))
    # CA MUTCD centerline steel mounting bolt seats matching physical 3D bolts on `cw-dne-uv`
    for rx, ry in ((3696, 916), (3696, 1580)):
        d.ellipse((rx - 14, ry - 14, rx + 14, ry + 14), fill=(104, 98, 92), outline=(48, 36, 28), width=4)
        hd.ellipse((rx - 14, ry - 14, rx + 14, ry + 14), fill=176)
        md.ellipse((rx - 14, ry - 14, rx + 14, ry + 14), fill=208)

    # --- Region F1 (2496, 1648, 3296, 2448): Brushed Stainless Wash-Code Keypad ---
    d.rectangle((2496, 1648, 3296, 2448), fill=(156, 162, 168))
    rd.rectangle((2496, 1648, 3296, 2448), fill=82)
    md.rectangle((2496, 1648, 3296, 2448), fill=208)
    keys = [["1", "2", "3"], ["4", "5", "6"], ["7", "8", "9"], ["CLR", "0", "ENT"]]
    for r_i, row in enumerate(keys):
        for c_i, ktxt in enumerate(row):
            kx0 = 2540 + c_i * 244
            ky0 = 1688 + r_i * 182
            kx1, ky1 = kx0 + 212, ky0 + 152
            kfill = (166, 38, 38) if ktxt == "CLR" else ((34, 128, 68) if ktxt == "ENT" else (198, 204, 210))
            tfill = (238, 240, 242) if ktxt in ("CLR", "ENT") else (22, 26, 30)
            d.rounded_rectangle((kx0, ky0, kx1, ky1), radius=20, fill=kfill, outline=(52, 58, 66), width=8)
            hd.rounded_rectangle((kx0, ky0, kx1, ky1), radius=20, fill=172, outline=96, width=8)
            # Glossy finger-polished key centers vs matte grime-rimmed key bezels
            rd.rounded_rectangle((kx0 + 16, ky0 + 16, kx1 - 16, ky1 - 16), radius=14, fill=48)
            _draw_centered(d, (kx0, ky0, kx1, ky1), ktxt, mf.pil_font("bold", 68 if len(ktxt) > 1 else 86), tfill)

    # --- Region F2 (3296, 1648, 4096, 2448): OSHA Red EMERGENCY STOP Sign ---
    d.rectangle((3296, 1648, 4096, 2448), fill=(226, 226, 220))
    rd.rectangle((3296, 1648, 4096, 2448), fill=76)
    d.rounded_rectangle((3328, 1680, 4064, 2416), radius=36, fill=(228, 228, 222), outline=(164, 28, 32), width=24)
    d.rectangle((3348, 1700, 4044, 1976), fill=(164, 28, 32))
    _draw_centered(d, (3348, 1712, 4044, 1968), "EMERGENCY\nSTOP", mf.pil_font("bold", 104), (238, 238, 236))
    _draw_centered(d, (3348, 2012, 4044, 2196), "PULL RED CORD", mf.pil_font("bold", 84), (164, 28, 32))
    _draw_centered(d, (3348, 2196, 4044, 2384), "HALTS CONVEYOR\n& ALL MACHINERY", mf.pil_font("semibold", 60), (26, 30, 36))
    for rx, ry in ((3374, 1726), (4018, 1726), (3374, 2370), (4018, 2370)):
        d.ellipse((rx - 14, ry - 14, rx + 14, ry + 14), fill=(116, 114, 110), outline=(44, 36, 30), width=4)
        hd.ellipse((rx - 14, ry - 14, rx + 14, ry + 14), fill=176)

    # --- Region E (0, 2448, 2048, 4096): Three 55-Gallon Chemical Drum Industrial Labels ---
    drums = [
        (0, 680, "PRE-SOAK", "#104", "HIGH-PH ALKALINE", (24, 76, 146), (222, 228, 236)),
        (680, 1364, "TRIPLE FOAM", "#210", "POLISH CONDITIONER", (148, 34, 96), (234, 224, 230)),
        (1364, 2048, "CERAMIC WAX", "#305", "HYDROPHOBIC SEAL", (174, 118, 24), (236, 230, 220)),
    ]
    for dx0, dx1, dtitle, dcode, dsub, dcol, dbg in drums:
        d.rectangle((dx0 + 24, 2472, dx1 - 24, 4072), fill=dbg, outline=(32, 36, 42), width=14)
        d.rectangle((dx0 + 32, 2480, dx1 - 32, 2944), fill=dcol)
        _draw_centered(d, (dx0 + 32, 2504, dx1 - 32, 2684), "FOGLINE PRO", mf.pil_font("bold", 72), (238, 240, 242))
        _draw_centered(d, (dx0 + 32, 2676, dx1 - 32, 2912), dcode, mf.pil_font("bold", 132), (232, 204, 86))
        _draw_centered(d, (dx0 + 36, 2992, dx1 - 36, 3196), dtitle, mf.pil_font("bold", 74), (22, 26, 32))
        _draw_centered(d, (dx0 + 36, 3188, dx1 - 36, 3328), dsub, mf.pil_font("semibold", 46), (68, 76, 86))
        dcx, dcy = (dx0 + dx1) * 0.5, 3624
        dr = 160
        d.polygon([(dcx, dcy - dr), (dcx + dr, dcy), (dcx, dcy + dr), (dcx - dr, dcy)], fill=(238, 238, 234), outline=(172, 28, 32), width=22)
        d.text((dcx, dcy + 8), "!", font=mf.pil_font("bold", 168), fill=(20, 22, 26), anchor="mm")
        _draw_centered(d, (dx0 + 32, 3856, dx1 - 32, 4032), "55 GAL / 208 L", mf.pil_font("bold", 70), (28, 34, 42))

    # --- Region F3 (2048, 2560, 4096, 3328): Weathered Painted-Steel Pay Kiosk Crown Header Wrap ---
    d.rectangle((2048, 2560, 4096, 3328), fill=(198, 148, 32))
    rd.rectangle((2048, 2560, 4096, 3328), fill=74)
    d.rectangle((2048, 2560, 4096, 2628), fill=(160, 38, 38))
    d.rectangle((2048, 3260, 4096, 3328), fill=(24, 66, 118))
    _draw_fogline_mark(d, 2340, 2944, 178)
    d.text((2596, 2856), "PAY HERE", font=mf.pil_font("bold", 252), fill=(20, 24, 30), anchor="lm")
    d.text((2604, 3104), "FOGLINE EXPRESS WASH", font=mf.pil_font("bold", 104), fill=(24, 58, 108), anchor="lm")
    # Vehicle mirror/bumper rubber graze along lower-left lane corner of crown wrap
    d.line([(2056, 3145), (2188, 3182), (2294, 3228)], fill=(36, 34, 32), width=26, joint="curve")
    rd.line([(2056, 3145), (2188, 3182), (2294, 3228)], fill=228, width=32, joint="curve")

    # --- Region F4 (2048, 3328, 4096, 4096): Brushed Stainless Speaker Intercom & Call Attendant ---
    d.rectangle((2048, 3328, 4096, 4096), fill=(166, 172, 178))
    rd.rectangle((2048, 3328, 4096, 4096), fill=82)
    md.rectangle((2048, 3328, 4096, 4096), fill=205)
    for gy in range(3436, 3996, 66):
        for gx in range(2148, 2980, 66):
            d.ellipse((gx - 20, gy - 20, gx + 20, gy + 20), fill=(18, 20, 24))
            hd.ellipse((gx - 20, gy - 20, gx + 20, gy + 20), fill=64)
            md.ellipse((gx - 20, gy - 20, gx + 20, gy + 20), fill=0)
    d.rounded_rectangle((3072, 3424, 4024, 4000), radius=48, fill=(164, 28, 32), outline=(232, 234, 236), width=16)
    _draw_centered(d, (3084, 3448, 4012, 3728), "HELP / INTERCOM", mf.pil_font("bold", 96), (238, 240, 242))
    _draw_centered(d, (3084, 3724, 4012, 3972), "PRESS FOR ATTENDANT", mf.pil_font("semibold", 68), (228, 204, 118))

    nrm = TP._height_to_normal_fast(h_img, strength=2.0)
    # Paste shipped microprismatic normal map for DO NOT ENTER verbatim before coastal aging overlays
    if "normal" in dne_maps:
        nrm.paste(dne_maps["normal"].resize((800, 800), Image.Resampling.LANCZOS), (3296, 848))

    # Substrate-accurate coastal SF weathering on every sign tile (unique seeds & CC0 leak scans!)
    # 1. BEFORE ENTERING (Aluminum plaque: steel corner rivets bleed rust; aluminum edges chip chalky grey!)
    _apply_outdoor_sign_weathering(
        alb, nrm, ao_img, r_img, (0, 0, 1440, 2320),
        substrate="aluminum", seed=301, leak_id="Leaking001",
        rain_strength=0.34, scuff_strength=0.22, salt_haze=0.24, uv_bleach=0.26,
        edge_chip=0.28, metal_grain=0.14, edge_dirt=0.26,
        bolts=((0.069, 0.043), (0.931, 0.043), (0.069, 0.957), (0.931, 0.957)),
        bird_drops=1, soap_splash=0.44, m_l=m_img,
    )
    # 2. PULL FORWARD TO PAY (Aluminum approach placard: 4 corner steel bolts + peeled sticker ghost!)
    _apply_outdoor_sign_weathering(
        alb, nrm, ao_img, r_img, (1440, 0, 2496, 1360),
        substrate="aluminum", seed=302, leak_id="Leaking008",
        rain_strength=0.32, scuff_strength=0.24, salt_haze=0.20, uv_bleach=0.26,
        edge_chip=0.26, metal_grain=0.14, edge_dirt=0.26,
        bolts=((0.074, 0.062), (0.926, 0.062), (0.074, 0.938), (0.926, 0.938)),
        sticker_ghost=(0.06, 0.67, 0.25, 0.79), m_l=m_img,
    )
    # 3. MAX CLEARANCE 7' 0" (Hanging yellow PVC tube plate: heavy roof scrapes + sun bleach)
    _apply_outdoor_sign_weathering(
        alb, nrm, ao_img, r_img, (2496, 0, 4096, 512),
        substrate="pvc", seed=303, leak_id="Leaking003",
        rain_strength=0.24, scuff_strength=0.34, salt_haze=0.14, uv_bleach=0.16,
        edge_chip=0.28, metal_grain=0.04, edge_dirt=0.24, m_l=m_img,
    )
    # 4. THANK YOU Exit Lintel Sign (Aluminum inside north exit: condensation streaks + corner bolts)
    _apply_outdoor_sign_weathering(
        alb, nrm, ao_img, r_img, (2496, 512, 4096, 848),
        substrate="aluminum", seed=304, leak_id="Leaking003",
        rain_strength=0.30, scuff_strength=0.18, salt_haze=0.24, uv_bleach=0.14,
        edge_chip=0.20, metal_grain=0.12, edge_dirt=0.28,
        bolts=((0.042, 0.18), (0.958, 0.18), (0.042, 0.82), (0.958, 0.82)),
        mildew_top=0.18, m_l=m_img,
    )
    # 5. DO NOT ENTER (Shipped CA MUTCD retroreflective aluminum: 2 centerline steel bolts + delicate coastal salt)
    _apply_outdoor_sign_weathering(
        alb, nrm, ao_img, r_img, (3296, 848, 4096, 1648),
        substrate="aluminum", seed=305, leak_id="Leaking003",
        rain_strength=0.18, scuff_strength=0.12, salt_haze=0.20, uv_bleach=0.10,
        edge_chip=0.16, metal_grain=0.04, edge_dirt=0.16,
        bolts=((0.50, 0.085), (0.50, 0.915)),
        mildew_top=0.18, m_l=m_img,
    )
    # 6. Keypad stainless, E-STOP aluminum, Chemical drums, PAY HERE painted steel, Intercom stainless
    _apply_outdoor_sign_weathering(
        alb, nrm, ao_img, r_img, (2496, 1648, 3296, 2448),
        substrate="aluminum", seed=306, leak_id="Leaking008",
        rain_strength=0.16, scuff_strength=0.24, salt_haze=0.16, uv_bleach=0.06,
        edge_chip=0.08, metal_grain=0.22, edge_dirt=0.24, m_l=m_img,
    )
    _apply_outdoor_sign_weathering(
        alb, nrm, ao_img, r_img, (3296, 1648, 4096, 2448),
        substrate="aluminum", seed=307, leak_id="Leaking001",
        rain_strength=0.26, scuff_strength=0.18, salt_haze=0.22, uv_bleach=0.14,
        edge_chip=0.22, metal_grain=0.12, edge_dirt=0.26,
        bolts=((0.098, 0.098), (0.902, 0.098), (0.098, 0.902), (0.902, 0.902)),
        soap_splash=0.26, m_l=m_img,
    )
    _apply_outdoor_sign_weathering(
        alb, nrm, ao_img, r_img, (0, 2448, 2048, 4096),
        substrate="pvc", seed=308, leak_id="Leaking003",
        rain_strength=0.22, scuff_strength=0.20, salt_haze=0.16, uv_bleach=0.08,
        edge_chip=0.14, metal_grain=0.06, edge_dirt=0.24, soap_splash=0.22, m_l=m_img,
    )
    _apply_outdoor_sign_weathering(
        alb, nrm, ao_img, r_img, (2048, 2560, 4096, 3328),
        substrate="painted_steel", seed=309, leak_id="Leaking001",
        rain_strength=0.38, scuff_strength=0.26, salt_haze=0.22, uv_bleach=0.34,
        edge_chip=0.38, metal_grain=0.16, edge_dirt=0.30,
        drip_anchors=((0.14, 0.01, 0.14), (0.42, 0.01, 0.18), (0.72, 0.01, 0.16), (0.91, 0.01, 0.10)),
        bird_drops=1, m_l=m_img,
    )
    _apply_outdoor_sign_weathering(
        alb, nrm, ao_img, r_img, (2048, 3328, 4096, 4096),
        substrate="aluminum", seed=310, leak_id="Leaking008",
        rain_strength=0.18, scuff_strength=0.20, salt_haze=0.16, uv_bleach=0.06,
        edge_chip=0.10, metal_grain=0.20, edge_dirt=0.24, m_l=m_img,
    )

    orm = Image.merge("RGB", (ao_img, r_img, m_img))
    _remove_stale(out_dir, ("wash-signs_albedo.png", "wash-signs_normal.png", "wash-signs_orm.png"))
    return {
        "material": "gas-uv-wash-signs",
        "albedo": _save_jpeg_ref(alb, out_dir, "wash-signs_albedo.jpg"),
        "normal": _save_jpeg_ref(nrm, out_dir, "wash-signs_normal.jpg", quality=92),
        "orm": _save_jpeg_ref(orm, out_dir, "wash-signs_orm.jpg", quality=92),
        "normal_strength": 0.68,
        "backlit": False,
    }


# ==============================================================================
# Sheet 4: `gas-uv-wash-floor` (Native 4096x4096 RGBA8 PNG Albedo + 4K JPEG
# Normal/ORM — Tunnel Foam + Global 4K CC0 RoadLines004 / TireTracks001 /
# SurfaceImperfections008 Wet Approach & Exit Runoff Decals!)
# ==============================================================================

def _build_floor_sheet(out_dir: Path) -> dict[str, Any]:
    """4096x4096 AlphaMode::Blend floor decal sheet divided into 4 x 2048x2048 quadrants:
    - Top-Left  (`UV_FLOOR_FOAM`):   tunnel soapy micro-bubble runoff filaments
    - Top-Right (`UV_FLOOR_TRACKS`): tunnel glossy wet dark wheel-track sheen
    - Bot-Left  (`UV_APPROACH_WET`): car-wash approach chipped white/yellow markings
                                     masked with global `RoadLines004` + `SurfaceImperfections002`
                                     AND glossy dark wet tire-runoff tracks draining out of bay
    - Bot-Right (`UV_EXIT_WET`):     car-wash exit wet tire runoff tracks + chipped edge lines
    """
    from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps
    import tex_props as TP

    rng = random.Random(31919)
    S = 4096
    Q = 2048

    alb = Image.new("RGBA", (S, S), (22, 26, 30, 0))
    h_img = Image.new("L", (S, S), 128)
    ao_img = Image.new("L", (S, S), 248)
    r_img = Image.new("L", (S, S), 22)   # glossy wet film default (~0.086)
    m_img = Image.new("L", (S, S), 0)

    def _edge_fade_mask(w: int, h: int, px_x: int = 84, px_y: int = 84):
        mx = Image.new("L", (w, 1), 255)
        mpx = mx.load()
        for x in range(w):
            fx = min(x / float(px_x), (w - 1 - x) / float(px_x), 1.0)
            mpx[x, 0] = int(round((fx * fx) * 255.0))
        my = Image.new("L", (1, h), 255)
        mpy = my.load()
        for y in range(h):
            fy = min(y / float(px_y), (h - 1 - y) / float(px_y), 1.0)
            mpy[0, y] = int(round((fy * fy) * 255.0))
        return ImageChops.multiply(
            mx.resize((w, h), Image.Resampling.NEAREST),
            my.resize((w, h), Image.Resampling.NEAREST),
        )

    # ------------------------------------------------- Q1 Top-Left (0, 0): Tunnel Foam
    foam = Image.new("RGBA", (Q, Q), (224, 236, 246, 0))
    h_q1 = Image.new("L", (Q, Q), 128)
    r_q1 = Image.new("L", (Q, Q), 16)
    htd = ImageDraw.Draw(h_q1)
    rtd = ImageDraw.Draw(r_q1)

    riv = Image.new("RGBA", (Q, Q), (218, 232, 244, 0))
    rvd = ImageDraw.Draw(riv)
    for rxi in (440.0, 1024.0, 1608.0):
        for _ in range(18):
            xb = rxi + rng.gauss(0.0, 140.0)
            ys = rng.uniform(120.0, 560.0)
            ye = rng.uniform(1460.0, 1920.0)
            freq = rng.uniform(0.9, 1.8)
            phase = rng.uniform(0.0, math.tau)
            amp = rng.uniform(12.0, 36.0)
            pts = [
                (xb + math.sin((si / 40.0) * math.pi * freq + phase) * amp, ys + (ye - ys) * (si / 40.0))
                for si in range(41)
            ]
            rvd.line(pts, fill=(214, 230, 244, int(rng.uniform(10, 22))), width=int(rng.uniform(28, 56)), joint="curve")
            rvd.line(pts, fill=(236, 244, 252, int(rng.uniform(14, 32))), width=int(rng.uniform(8, 20)), joint="curve")
    riv = riv.filter(ImageFilter.GaussianBlur(radius=10.0))
    foam = Image.alpha_composite(foam, riv)

    bub = Image.new("RGBA", (Q, Q), (242, 248, 255, 0))
    bd = ImageDraw.Draw(bub)
    for rxi in (440.0, 1024.0, 1608.0):
        for _ in range(32):
            xb = rxi + rng.gauss(0.0, 136.0)
            yc = rng.uniform(260.0, 1780.0)
            span_y = rng.uniform(140.0, 420.0)
            phase = rng.uniform(0.0, math.tau)
            amp = rng.uniform(8.0, 28.0)
            n_bub = rng.randint(18, 34)
            for bi in range(n_bub):
                u = (bi / max(1, n_bub - 1)) - 0.5
                by = yc + u * span_y + rng.gauss(0.0, 10.0)
                bx = xb + math.sin(u * math.pi * 1.4 + phase) * amp + rng.gauss(0.0, 11.0)
                if not (120 < bx < Q - 120 and 120 < by < Q - 120):
                    continue
                env = max(0.15, 1.0 - (2.0 * u) ** 2)
                br = rng.uniform(2.0, 6.5) * (0.65 + 0.5 * env)
                ba = int(rng.uniform(32, 88) * env)
                if rng.random() < 0.5:
                    bd.ellipse((bx - br, by - br, bx + br, by + br), outline=(246, 250, 255, ba), width=2)
                else:
                    bd.ellipse((bx - br * 0.75, by - br * 0.75, bx + br * 0.75, by + br * 0.75), fill=(240, 247, 254, int(ba * 0.85)))
                htd.ellipse((bx - br, by - br, bx + br, by + br), fill=154)
                rtd.ellipse((bx - br, by - br, bx + br, by + br), fill=72)
    bub = bub.filter(ImageFilter.GaussianBlur(radius=1.2))
    foam = Image.alpha_composite(foam, bub)
    fade_q = _edge_fade_mask(Q, Q, 140, 140)
    fr, fg, fb, fa = foam.split()
    fa = ImageChops.multiply(fa, fade_q).point(lambda v: min(92, v))
    alb.paste(Image.merge("RGBA", (fr, fg, fb, fa)), (0, 0))
    h_img.paste(h_q1, (0, 0))
    r_img.paste(r_q1, (0, 0))

    # ------------------------------------------------- Q2 Top-Right (2048, 0): Glossy Mirror-Wet Tunnel Puddles
    # Replaces pale painted strokes with dark glossy water-film puddles & wet wheel-path darkening (`r ~ 0.025`)!
    imp_wet = TP._load_cc0_map("SurfaceImperfections008", "roughness", Q, Q)
    imp_wear = TP._load_cc0_map("SurfaceImperfections002", "roughness", Q, Q)
    tire_scan = TP._load_cc0_map("TireTracks001", "opacity", Q, Q)
    if tire_scan is None:
        tc = TP._load_cc0_map("TireTracks001", "albedo", Q, Q)
        if tc is not None:
            tire_scan = ImageOps.invert(ImageOps.grayscale(tc))
    road_lines = TP._load_cc0_map("RoadLines004", "roughness", Q, Q)
    leak_scan = TP._load_cc0_map("Leaking008", "opacity", Q, Q)
    if leak_scan is None:
        lc = TP._load_cc0_map("Leaking008", "albedo", Q, Q)
        if lc is not None:
            leak_scan = ImageOps.invert(ImageOps.grayscale(lc))

    wet_breakup = (
        ImageOps.autocontrast(imp_wet, cutoff=5).point(lambda v: 0 if v < 44 else min(255, int(round((v - 44) * 1.45))))
        if imp_wet is not None
        else Image.new("L", (Q, Q), 215)
    )
    tire_detail = (
        ImageOps.autocontrast(tire_scan, cutoff=3).point(lambda v: min(255, int(round(128 + v * 0.55))))
        if tire_scan is not None
        else Image.new("L", (Q, Q), 210)
    )

    q2_m = Image.new("L", (Q, Q), 0)
    q2d = ImageDraw.Draw(q2_m)
    for txc in (540, 1508):
        for _ in range(28):
            cx = txc + rng.gauss(0.0, 120.0)
            cy = rng.uniform(220, Q - 220)
            rx = rng.uniform(90, 210)
            ry = rng.uniform(180, 380)
            q2d.ellipse((cx - rx, cy - ry, cx + rx, cy + ry), fill=int(rng.uniform(110, 195)))
    q2_m = q2_m.filter(ImageFilter.GaussianBlur(radius=34.0))
    q2_m = ImageChops.multiply(q2_m, Image.blend(Image.new("L", (Q, Q), 196), wet_breakup, 0.55))
    q2_m = ImageChops.multiply(q2_m, fade_q).point(lambda v: min(148, v))
    q2_rgb = Image.new("RGB", (Q, Q), (10, 13, 17))
    q2_r_, q2_g_, q2_b_ = q2_rgb.split()
    alb.paste(Image.merge("RGBA", (q2_r_, q2_g_, q2_b_, q2_m)), (Q, 0))
    r_img.paste(Image.new("L", (Q, Q), 7), (Q, 0))  # glassy mirror-wet sheen inside tunnel

    # Crisp high-contrast photographic road-aggregate chipping mask (black pits = bare blacktop
    # showing through chipped paint; white = intact weathered thermoplastic paint)
    if imp_wear is not None:
        iw_hi = ImageOps.autocontrast(imp_wear, cutoff=5)
        if road_lines is not None:
            rl_hi = ImageOps.autocontrast(road_lines, cutoff=5)
            chip_base = Image.blend(iw_hi, rl_hi, 0.48)
        else:
            chip_base = iw_hi
        paint_survive = chip_base.point(lambda v: 0 if v < 92 else min(255, int(round((v - 92) * 2.10))))
    else:
        paint_survive = Image.new("L", (Q, Q), 215)

    def _draw_organic_runoff_mask(is_exit: bool) -> Image.Image:
        """Build unmistakable organic wet-tire & curving drainage-rivulet runoff mask."""
        m = Image.new("L", (Q, Q), 0)
        md = ImageDraw.Draw(m)
        portal_y = Q - 70 if is_exit else 70
        sgn_y = -1.0 if is_exit else 1.0
        for px_lobe, rx_lobe, ry_lobe, val_lobe in (
            (585, 310, 235, 226),
            (1024, 355, 250, 210),
            (1445, 330, 260, 242),
            (790, 235, 185, 198),
            (1260, 255, 210, 218),
            (370, 185, 125, 148),
            (1660, 200, 135, 158),
        ):
            cy = portal_y + sgn_y * (ry_lobe * 0.48)
            md.ellipse((px_lobe - rx_lobe, cy - ry_lobe, px_lobe + rx_lobe, cy + ry_lobe), fill=val_lobe)

        # Multi-strand meandering glossy dark wet tire tracks + prominent curving east runoff stream
        # matching `card1-drivethru-day.png` & `card2-drivethru-night.png`!
        for x_start, x_drift, base_w, max_a, n_strands, reach in (
            (596, -28, 86, 224, 14, 0.88 if not is_exit else 0.92),     # West tire wet track
            (1438, 220 if not is_exit else -32, 108, 250, 18, 0.98),    # East tire track + main drainage stream!
            (1024, 38 if not is_exit else 12, 56, 192, 8, 0.50),        # Center trench drip trickle
        ):
            for _ in range(n_strands):
                x_off = rng.gauss(0.0, base_w * 0.40)
                w_st = max(12, int(rng.uniform(base_w * 0.22, base_w * 0.56)))
                freq = rng.uniform(1.0, 2.2)
                phase = rng.uniform(0.0, math.tau)
                amp = rng.uniform(8.0, 24.0)
                t_max = min(0.98, reach * rng.uniform(0.70, 1.05))
                n_seg = 28
                for k in range(n_seg):
                    t0 = (k / n_seg) * t_max
                    t1 = ((k + 1) / n_seg) * t_max
                    y0_s = (Q - 48 - t0 * (Q - 104)) if is_exit else (48 + t0 * (Q - 104))
                    y1_s = (Q - 48 - t1 * (Q - 104)) if is_exit else (48 + t1 * (Q - 104))
                    x0_s = x_start + x_off + x_drift * (t0 ** 1.18) + math.sin(t0 * math.pi * freq + phase) * amp
                    x1_s = x_start + x_off + x_drift * (t1 ** 1.18) + math.sin(t1 * math.pi * freq + phase) * amp
                    att = max(0.0, 1.0 - (t0 / max(0.1, t_max)) ** 1.65)
                    av = int(round(max_a * att * rng.uniform(0.76, 1.0)))
                    if av > 10:
                        md.line([(x0_s, y0_s), (x1_s, y1_s)], fill=av, width=w_st)
        m = m.filter(ImageFilter.GaussianBlur(radius=12.0))
        # Preserve strong core opacity (`175..238`) while stamping crisp tire-tread & puddle breakup
        mod = ImageChops.multiply(
            tire_detail,
            Image.blend(Image.new("L", (Q, Q), 224), wet_breakup, 0.36),
        )
        m = ImageChops.multiply(m, mod)
        return m.point(lambda v: min(238, int(round(v * 1.38))))

    # ------------------------------------------------- Q3 Bot-Left (0, 2048): Approach Worn Markings + Wet Runoff!
    q3_rgb = Image.new("RGB", (Q, Q), (7, 9, 11))
    q3_r = Image.new("L", (Q, Q), 214)
    q3_h = Image.new("L", (Q, Q), 128)
    q3_ao = Image.new("L", (Q, Q), 248)

    fade_q3 = _edge_fade_mask(Q, Q, 60, 60)
    wet_m = ImageChops.multiply(_draw_organic_runoff_mask(is_exit=False), fade_q3).point(lambda v: min(210, int(v * 0.88)))
    q3_a = wet_m.copy()
    # Variable glossy dark wet water film (`14..42` -> `0.055..0.165`) driven by scanned puddle
    # breakup over deep charcoal wet tarmac (`(5, 6, 8)`) so wet tracks glint cleanly without chalky fog!
    wet_r_map = imp_wet.point(lambda v: int(round(14 + v * 0.11))) if imp_wet is not None else Image.new("L", (Q, Q), 24)
    q3_r = Image.composite(wet_r_map, q3_r, wet_m.point(lambda v: min(255, int(v * 2.0))))
    q3_ao = Image.composite(Image.new("L", (Q, Q), 148), q3_ao, wet_m)
    if imp_wet is not None:
        q3_h = Image.composite(imp_wet.point(lambda v: int(round(118 + v * 0.09))), q3_h, wet_m)

    # 2. Heavily weathered chipped California road markings (`RoadLines004` + `SurfaceImperfections002`!)
    def _stamp_chipped_paint(
        mask_shape,
        color_rgb: tuple[int, int, int],
        *,
        alpha_scale: float = 0.88,
        rough_val: int = 214,
        apply_tire_scrub: bool = False,
    ):
        nonlocal q3_rgb, q3_a, q3_r, q3_h
        mask_soft = mask_shape.filter(ImageFilter.GaussianBlur(radius=2.2))
        eff = ImageChops.multiply(mask_soft, paint_survive)
        if apply_tire_scrub:
            # Localized wheel-path abrasion across horizontal stop bar ONLY (never erases yellow guide stripes!)
            scrub = Image.new("L", (Q, Q), 250)
            sd = ImageDraw.Draw(scrub)
            sd.rectangle((485, 490, 725, 635), fill=98)
            sd.rectangle((1315, 490, 1585, 635), fill=88)
            scrub = scrub.filter(ImageFilter.GaussianBlur(radius=28.0))
            eff = ImageChops.multiply(eff, scrub)
        eff = ImageChops.multiply(eff, fade_q3)
        eff = eff.point(lambda v: 0 if v < 38 else min(236, int(round((v - 38) * 1.48 * alpha_scale))))
        paint_col = Image.new("RGB", (Q, Q), color_rgb)
        if leak_scan is not None:
            dirt = ImageOps.autocontrast(leak_scan, cutoff=5).point(lambda v: max(160, 255 - int(v * 0.38)))
            paint_col = ImageChops.multiply(paint_col, Image.merge("RGB", (dirt, dirt, dirt)))
        q3_rgb = Image.composite(paint_col, q3_rgb, eff)
        q3_a = ImageChops.lighter(q3_a, eff)
        q3_r = Image.composite(Image.new("L", (Q, Q), rough_val), q3_r, eff)
        q3_h = Image.composite(Image.new("L", (Q, Q), 142), q3_h, eff)

    # 2a. Outer white approach lane borders + horizontal pay-kiosk STOP BAR + directional ARROW
    m_white = Image.new("L", (Q, Q), 0)
    mwd = ImageDraw.Draw(m_white)
    mwd.rectangle((104, 96, 148, 1984), fill=255)
    mwd.rectangle((1900, 96, 1944, 1984), fill=255)
    mwd.rectangle((164, 536, 1884, 586), fill=255)
    acx = 1024
    mwd.polygon(
        [(acx, 730), (acx + 152, 918), (acx + 64, 918), (acx + 64, 1154),
         (acx - 64, 1154), (acx - 64, 918), (acx - 152, 918)],
        fill=255,
    )
    _stamp_chipped_paint(m_white, (194, 191, 184), alpha_scale=0.88, rough_val=214, apply_tire_scrub=True)

    # 2b. Inner weathered chipped traffic-yellow tire-guide stripes (clearly visible leading into bay!)
    m_yel = Image.new("L", (Q, Q), 0)
    myd = ImageDraw.Draw(m_yel)
    myd.rectangle((566, 60, 616, 1420), fill=255)
    myd.rectangle((1432, 60, 1482, 1420), fill=255)
    _stamp_chipped_paint(m_yel, (196, 152, 42), alpha_scale=0.88, rough_val=206, apply_tire_scrub=False)

    # Coat dark damp tire-runoff stream cleanly OVER the chipped road paint (porous damp roughness!)
    wet_over = wet_m.point(lambda v: int(round(v * 0.72)))
    q3_rgb = Image.composite(Image.new("RGB", (Q, Q), (6, 7, 9)), q3_rgb, wet_over)
    q3_r = Image.composite(wet_r_map, q3_r, wet_over)

    q3_r_, q3_g_, q3_b_ = q3_rgb.split()
    alb.paste(Image.merge("RGBA", (q3_r_, q3_g_, q3_b_, q3_a)), (0, Q))
    h_img.paste(q3_h, (0, Q))
    r_img.paste(q3_r, (0, Q))
    ao_img.paste(q3_ao, (0, Q))

    # ------------------------------------------------- Q4 Bot-Right (2048, 2048): Exit Wet Runoff + Edge Lines!
    q4_rgb = Image.new("RGB", (Q, Q), (6, 7, 9))
    q4_r = Image.new("L", (Q, Q), 210)
    q4_h = Image.new("L", (Q, Q), 128)
    q4_ao = Image.new("L", (Q, Q), 248)

    wet4 = ImageChops.multiply(_draw_organic_runoff_mask(is_exit=True), fade_q3).point(lambda v: min(204, int(v * 0.88)))
    q4_a = wet4.copy()
    q4_r = Image.composite(wet_r_map, q4_r, wet4.point(lambda v: min(255, int(v * 2.0))))
    q4_ao = Image.composite(Image.new("L", (Q, Q), 160), q4_ao, wet4)

    m_w4 = Image.new("L", (Q, Q), 0)
    ImageDraw.Draw(m_w4).rectangle((104, 120, 148, Q - 110), fill=255)
    ImageDraw.Draw(m_w4).rectangle((1900, 120, 1944, Q - 110), fill=255)
    eff4 = ImageChops.multiply(ImageChops.multiply(m_w4, paint_survive), fade_q3)
    eff4 = eff4.point(lambda v: 0 if v < 38 else min(228, int(round((v - 38) * 1.40))))
    q4_rgb = Image.composite(Image.new("RGB", (Q, Q), (192, 189, 182)), q4_rgb, eff4)
    q4_a = ImageChops.lighter(q4_a, eff4)
    q4_r = Image.composite(Image.new("L", (Q, Q), 212), q4_r, eff4)

    q4_r_, q4_g_, q4_b_ = q4_rgb.split()
    alb.paste(Image.merge("RGBA", (q4_r_, q4_g_, q4_b_, q4_a)), (Q, Q))
    h_img.paste(q4_h, (Q, Q))
    r_img.paste(q4_r, (Q, Q))
    ao_img.paste(q4_ao, (Q, Q))

    nrm = TP._height_to_normal_fast(h_img, strength=1.9)
    orm = Image.merge("RGB", (ao_img, r_img, m_img))
    _remove_stale(out_dir, ("wash-floor_normal.png", "wash-floor_orm.png"))
    return {
        "material": "gas-uv-wash-floor",
        "albedo": _save_png_rgba_ref(alb, out_dir, "wash-floor_albedo.png"),
        "normal": _save_jpeg_ref(nrm, out_dir, "wash-floor_normal.jpg", quality=92),
        "orm": _save_jpeg_ref(orm, out_dir, "wash-floor_orm.jpg", quality=92),
        "normal_strength": 0.62,
        "backlit": False,
    }


# ==============================================================================
# Sheet 5: `gas-uv-wash-fascia` (Native 4096x4096 Coastal-Weathered Enameled-Steel
# South `CAR WASH` & North `EXIT` Portal Fascia Panels)
# ==============================================================================

def _build_fascia_sheet(out_dir: Path) -> dict[str, Any]:
    """4096x4096 opaque UV0 fascia & kiosk crown sheet:
    - Row 1 (`0..1536`, `UV_FASCIA_SOUTH`): Sun-baked south `CAR WASH` enameled-steel
      fascia (`4.50 m x 0.88 m`) with 3-module cabinet seams, exact letter-aligned
      drip trails beneath `C A R   W A S H`, steel flange bolts, bottom edge rust & gull chalk.
    - Row 2 (`1536..3072`, `UV_FASCIA_NORTH`): Shaded north `EXIT` fascia facing Lincoln
      Way with coastal marine mildew/algae bloom under top drip cap, heavier rain runoff,
      exact letter-aligned drip trails beneath `E X I T`, panel seams & corner steel rust.
    - Row 3 Left (`0..2048, 3072..4096`, `UV_PAY_HEADER_Z`): Pay Kiosk driver-facing (`+Z`)
      crown wrap sheltered under the overhanging weather hood (hood drip shadow, cleaner
      upper band, right-side wear — zero clone overlap with `-X`!).
    - Row 3 Right (`2048..4096, 3072..4096`, `UV_PAY_HEADER_X`): Pay Kiosk approach-facing
      (`-X`) crown wrap exposed to afternoon sun & lane traffic (sun-bleached ochre top,
      distinct `Leaking008` streaks, lower-left black-rubber mirror graze & corner steel rust).
    """
    from PIL import Image, ImageDraw
    import market_fonts as mf
    import tex_props as TP

    S = 4096
    H = 1536  # 4096x1536 per fascia band (rows 0..1536 and 1536..3072)
    HY = 3072  # 2048x1024 per unique PAY HERE crown face (row 3072..4096)
    alb = Image.new("RGB", (S, S), (196, 146, 34))
    h_img = Image.new("L", (S, S), 128)
    ao_img = Image.new("L", (S, S), 248)
    r_img = Image.new("L", (S, S), 72)   # satin baked-enamel steel (~0.28) for bold grazing contrast
    m_img = Image.new("L", (S, S), 28)

    d = ImageDraw.Draw(alb)
    hd = ImageDraw.Draw(h_img)
    ad = ImageDraw.Draw(ao_img)
    rd = ImageDraw.Draw(r_img)
    md = ImageDraw.Draw(m_img)

    def _paint_fascia_band(y_off: int, is_north: bool) -> None:
        red_h = int(round(H * (0.07 / 0.88)))       # top 7 cm red accent strip (122 px)
        blue_y = int(round(H * (0.79 / 0.88)))      # bottom 9 cm blue strip starts at 1379 px
        red_col = (158, 34, 36) if is_north else (172, 42, 40)
        yel_col = (194, 144, 34) if is_north else (206, 154, 38)
        blu_col = (26, 70, 122) if is_north else (30, 76, 132)

        d.rectangle((0, y_off, S, y_off + red_h), fill=red_col)
        d.rectangle((0, y_off + red_h, S, y_off + blue_y), fill=yel_col)
        d.rectangle((0, y_off + blue_y, S, y_off + H), fill=blu_col)

        # Horizontal sheet-metal fold-line reveal creases between red/yellow & yellow/blue bands
        for gy in (y_off + red_h, y_off + blue_y):
            d.rectangle((0, gy - 4, S, gy + 4), fill=(48, 38, 26))
            hd.rectangle((0, gy - 5, S, gy + 5), fill=88)
            ad.rectangle((0, gy - 7, S, gy + 7), fill=162)
            rd.rectangle((0, gy - 7, S, gy + 7), fill=216)

        # Two vertical 3-section bolted commercial cabinet panel seams (`u = 1/3, 2/3`)
        for sx in (1365, 2731):
            d.rectangle((sx - 6, y_off, sx + 6, y_off + H), fill=(36, 32, 26))
            d.rectangle((sx - 12, y_off, sx - 6, y_off + H), fill=(116, 78, 34))
            d.rectangle((sx + 6, y_off, sx + 12, y_off + H), fill=(116, 78, 34))
            hd.rectangle((sx - 8, y_off, sx + 8, y_off + H), fill=72)
            ad.rectangle((sx - 16, y_off, sx + 16, y_off + H), fill=142)
            rd.rectangle((sx - 18, y_off, sx + 18, y_off + H), fill=222)

        # Steel mounting flange screws along top & bottom cabinet lips
        bolt_us = (0.032, 0.17, 0.318, 0.348, 0.50, 0.652, 0.682, 0.83, 0.968)
        for bu in bolt_us:
            bx = int(round(bu * S))
            for by in (y_off + 72, y_off + H - 72):
                d.ellipse((bx - 14, by - 14, bx + 14, by + 14), fill=(96, 86, 78), outline=(44, 30, 22), width=4)
                hd.ellipse((bx - 14, by - 14, bx + 14, by + 14), fill=182)
                md.ellipse((bx - 14, by - 14, bx + 14, by + 14), fill=190)

    def _paint_pay_header(x_off: int, is_approach_x: bool) -> None:
        w_h, h_h = 2048, 1024
        y_off = HY
        yel = (196, 146, 34) if is_approach_x else (202, 152, 32)
        red = (166, 44, 42) if is_approach_x else (154, 32, 34)
        d.rectangle((x_off, y_off, x_off + w_h, y_off + h_h), fill=yel)
        rd.rectangle((x_off, y_off, x_off + w_h, y_off + h_h), fill=72)
        d.rectangle((x_off, y_off, x_off + w_h, y_off + 92), fill=red)
        d.rectangle((x_off, y_off + h_h - 92, x_off + w_h, y_off + h_h), fill=(24, 66, 118))
        _draw_fogline_mark(d, x_off + 292, y_off + 512, 206)
        d.text((x_off + 556, y_off + 404), "PAY HERE", font=mf.pil_font("bold", 268), fill=(18, 22, 28), anchor="lm")
        d.text((x_off + 566, y_off + 696), "FOGLINE EXPRESS WASH", font=mf.pil_font("bold", 108), fill=(22, 56, 106), anchor="lm")
        if is_approach_x:
            # Approach `-X` face exposed to cars turning in: lower-left mirror/bumper rubber graze
            d.line([(x_off + 12, y_off + 784), (x_off + 172, y_off + 836), (x_off + 318, y_off + 894)], fill=(34, 32, 30), width=28, joint="curve")
            rd.line([(x_off + 12, y_off + 784), (x_off + 172, y_off + 836), (x_off + 318, y_off + 894)], fill=228, width=36, joint="curve")
        else:
            # Driver `+Z` face under cantilevered overhang hood: subtle horizontal hood-lip grime + right-corner scuff
            d.line([(x_off + 1780, y_off + 850), (x_off + 1940, y_off + 888), (x_off + 2036, y_off + 912)], fill=(44, 42, 38), width=20, joint="curve")
            rd.line([(x_off + 1780, y_off + 850), (x_off + 1940, y_off + 888), (x_off + 2036, y_off + 912)], fill=220, width=28, joint="curve")

    _paint_fascia_band(0, is_north=False)
    _paint_fascia_band(H, is_north=True)
    _paint_pay_header(0, is_approach_x=False)
    _paint_pay_header(2048, is_approach_x=True)

    nrm = TP._height_to_normal_fast(h_img, strength=2.2)

    bolt_us = (0.032, 0.17, 0.318, 0.348, 0.50, 0.652, 0.682, 0.83, 0.968)
    top_bolts = tuple((u, 0.047) for u in bolt_us) + tuple((u, 0.953) for u in (0.032, 0.318, 0.348, 0.652, 0.682, 0.968))

    # Row 1: South-facing sun-baked `CAR WASH` painted-steel fascia (locked letter-foot drip anchors!)
    _apply_outdoor_sign_weathering(
        alb, nrm, ao_img, r_img, (0, 0, S, H),
        substrate="painted_steel",
        seed=501,
        leak_id="Leaking001",
        rain_strength=0.36,
        scuff_strength=0.26,
        salt_haze=0.24,
        uv_bleach=0.32,
        edge_chip=0.34,
        metal_grain=0.16,
        edge_dirt=0.32,
        bolts=top_bolts,
        drip_anchors=(
            (0.325, 0.56, 0.034), (0.378, 0.56, 0.034), (0.430, 0.56, 0.034),
            (0.508, 0.56, 0.042), (0.568, 0.56, 0.034), (0.618, 0.56, 0.034), (0.668, 0.56, 0.034),
            (0.333, 0.02, 0.030), (0.667, 0.02, 0.030),
        ),
        bird_drops=2,
        mildew_top=0.12,
        m_l=m_img,
    )

    # Row 2: North-facing shaded coastal `EXIT` painted-steel fascia (exact E-X-I-T letter-foot drips!)
    _apply_outdoor_sign_weathering(
        alb, nrm, ao_img, r_img, (0, H, S, H * 2),
        substrate="painted_steel",
        seed=502,
        leak_id="Leaking003",
        rain_strength=0.42,
        scuff_strength=0.24,
        salt_haze=0.26,
        uv_bleach=0.14,
        edge_chip=0.30,
        metal_grain=0.16,
        edge_dirt=0.36,
        bolts=top_bolts,
        drip_anchors=(
            (0.418, 0.56, 0.032), (0.472, 0.56, 0.032), (0.515, 0.56, 0.022), (0.555, 0.56, 0.032),
            (0.333, 0.02, 0.034), (0.667, 0.02, 0.034),
        ),
        bird_drops=1,
        mildew_top=0.46,
        m_l=m_img,
    )

    # Row 3 Left: Driver-facing `+Z` PAY HERE crown wrap (sheltered under hood, distinct seed & leak!)
    _apply_outdoor_sign_weathering(
        alb, nrm, ao_img, r_img, (0, HY, 2048, S),
        substrate="painted_steel",
        seed=503,
        leak_id="Leaking003",
        rain_strength=0.26,
        scuff_strength=0.20,
        salt_haze=0.18,
        uv_bleach=0.18,
        edge_chip=0.24,
        metal_grain=0.14,
        edge_dirt=0.28,
        drip_anchors=((0.22, 0.01, 0.14), (0.62, 0.01, 0.16), (0.86, 0.01, 0.10)),
        bird_drops=0,
        mildew_top=0.14,
        m_l=m_img,
    )

    # Row 3 Right: Approach-facing `-X` PAY HERE crown wrap (sun-baked, hood-drip + rubber graze!)
    _apply_outdoor_sign_weathering(
        alb, nrm, ao_img, r_img, (2048, HY, S, S),
        substrate="painted_steel",
        seed=504,
        leak_id="Leaking008",
        rain_strength=0.38,
        scuff_strength=0.26,
        salt_haze=0.24,
        uv_bleach=0.34,
        edge_chip=0.36,
        metal_grain=0.16,
        edge_dirt=0.32,
        drip_anchors=((0.14, 0.01, 0.14), (0.46, 0.01, 0.18), (0.78, 0.01, 0.14)),
        bird_drops=1,
        m_l=m_img,
    )

    orm = Image.merge("RGB", (ao_img, r_img, m_img))
    _remove_stale(out_dir, ("wash-fascia_albedo.png", "wash-fascia_normal.png", "wash-fascia_orm.png"))
    return {
        "material": "gas-uv-wash-fascia",
        "albedo": _save_jpeg_ref(alb, out_dir, "wash-fascia_albedo.jpg"),
        "normal": _save_jpeg_ref(nrm, out_dir, "wash-fascia_normal.jpg", quality=92),
        "orm": _save_jpeg_ref(orm, out_dir, "wash-fascia_orm.jpg", quality=92),
        "normal_strength": 0.72,
        "backlit": False,
    }


def generate_all(out_dir: Path | str = DEFAULT_OUT_DIR) -> list[dict[str, Any]]:
    """Generate all 5 deterministic car-wash UV0 PBR texture sets."""
    out_p = Path(out_dir).resolve()
    out_p.mkdir(parents=True, exist_ok=True)
    return [
        _build_menu_sheet(out_p),
        _build_kiosk_sheet(out_p),
        _build_signs_sheet(out_p),
        _build_floor_sheet(out_p),
        _build_fascia_sheet(out_p),
    ]


def main() -> None:
    ap = argparse.ArgumentParser(description="Generate deterministic 4K car-wash UV0 PBR textures")
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT_DIR, help="Output textures directory")
    ap.add_argument("--json", action="store_true", help="Emit manifest texture entries as JSON on stdout")
    args = ap.parse_args()

    entries = generate_all(args.out)
    if args.json:
        print(json.dumps(entries, indent=1))
    else:
        for e in entries:
            print(f"[tex_carwash] {e['material']:20s} backlit={str(e['backlit']):5s} albedo={e['albedo']['sha256'][:12]}...")


if __name__ == "__main__":
    main()
