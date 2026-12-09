#!/usr/bin/env python3
"""Deterministic 4K (4096x4096) photographic-scan-backed UV0 PBR texture generator
for the standalone photoreal Blender prop library
(`scripts/blender-buildings/gas-station/props/`).

Composites verified 4K CC0-1.0 photographic PBR scans from `external/cc0/`
(`Cardboard004`, `Plastic006`, `Plastic018B`, `Paper003`, `Foil003`, `Metal049A`,
`forest_leaves_04`, `SurfaceImperfections002`, `SurfaceImperfections008`,
`TireTracks001`, `Leaking008`) with real-world-reference-matched 4K packaging
artwork, embossed relief, organic photographic grime masks, and scan-derived
bare-aluminum fold-ridge wear at native 4096x4096 resolution (baseline 4:4:4
Q94 JPEG — zero chroma blur, bit-exact deterministic, decoded natively by
`eo_assets::jpeg` and cooked to 4096x4096 BC7/BC5 GPU arrays with 16x anisotropy
when `--gas-station` is active).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import random
import sys
from pathlib import Path
from typing import Any

try:
    from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps
    HAS_PIL = True
except ImportError:  # imported inside Blender purely for LITTER_RECTS / SERVICE_RECTS / uv_rect
    Image = ImageChops = ImageDraw = ImageFilter = ImageOps = None  # type: ignore[assignment]
    HAS_PIL = False

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[2]
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

TS = None
if HAS_PIL:
    import tex_station as TS  # noqa: E402

S = 4096

LITTER_RECTS: dict[str, tuple[int, int, int, int]] = {
    "cup_wrap": (0, 0, 2048, 1024),
    "cup_sleeve": (2048, 0, 4096, 720),
    "can_cola": (0, 1024, 1360, 2480),
    "can_spark": (1360, 1024, 2720, 2480),
    "can_volt": (2720, 1024, 4096, 2480),
    "receipt": (0, 2480, 1040, 4096),
    "chip_bag": (1040, 2480, 2640, 4096),
    "dry_leaf": (2640, 2480, 4096, 3440),
    "cig_wrap": (2640, 3440, 4096, 4096),
}

SERVICE_RECTS: dict[str, tuple[int, int, int, int]] = {
    "cardboard": (0, 0, 2560, 2048),
    "cone_pvc": (2560, 0, 4096, 2048),
    "trash_bag": (0, 2048, 2048, 4096),
    "jug_washer": (2048, 2048, 3072, 3120),
    "jug_oil": (3072, 2048, 4096, 3120),
    "milk_crate": (2048, 3120, 4096, 4096),
}


def uv_rect(box: tuple[int, int, int, int], inset_px: float = 12.0) -> tuple[float, float, float, float]:
    """Convert 4096x4096 Pillow `(x0, y0, x1, y1)` into Blender UV0 `(u0, v_bot, u1, v_top)`."""
    x0, y0, x1, y1 = box
    u0 = (x0 + inset_px) / float(S)
    u1 = (x1 - inset_px) / float(S)
    vt = 1.0 - (y0 + inset_px) / float(S)
    vb = 1.0 - (y1 - inset_px) / float(S)
    return (u0, vb, u1, vt)


# ------------------------------------------------------------------ 4K CC0 scan loader

def _cc0_root() -> Path:
    env = os.environ.get("EO_CC0_ROOT")
    if env and Path(env).is_dir():
        return Path(env)
    return REPO_ROOT / "external" / "cc0"


_SCAN_CACHE: dict[tuple[str, str, int, int], Image.Image | None] = {}


def _load_cc0_map(
    asset_id: str,
    role: str,
    w: int,
    h: int,
    crop_box: tuple[float, float, float, float] | None = None,
) -> Image.Image | None:
    """Load a verified 4K/2K/1K CC0 scan from `external/cc0/` and crop/fit cleanly to `(w, h)`."""
    key = (f"{asset_id}:{crop_box}", role, w, h)
    if key in _SCAN_CACHE:
        im = _SCAN_CACHE[key]
        return im.copy() if im is not None else None
    root = _cc0_root()
    candidates: list[Path] = []
    if asset_id == "forest_leaves_04":
        ph = root / "polyhaven" / asset_id
        role_map = {
            "albedo": f"{asset_id}_diff_4k.jpg",
            "normal": f"{asset_id}_nor_gl_4k.jpg",
            "arm": f"{asset_id}_arm_4k.jpg",
            "height": f"{asset_id}_disp_4k.jpg",
        }
        if role in role_map:
            candidates.append(ph / role_map[role])
    else:
        acg = root / "ambientcg" / asset_id / "x"
        suffixes = {
            "albedo": ("_4K-JPG_Color.jpg", "_2K-JPG_Color.jpg", "_1K-JPG_Color.jpg"),
            "normal": ("_4K-JPG_NormalGL.jpg", "_2K-JPG_NormalGL.jpg", "_1K-JPG_NormalGL.jpg"),
            "roughness": ("_4K-JPG_Roughness.jpg", "_2K-JPG_Roughness.jpg", "_1K-JPG_Roughness.jpg"),
            "ao": ("_4K-JPG_AmbientOcclusion.jpg", "_2K-JPG_AmbientOcclusion.jpg", "_1K-JPG_AmbientOcclusion.jpg"),
            "metalness": ("_4K-JPG_Metalness.jpg", "_2K-JPG_Metalness.jpg", "_1K-JPG_Metalness.jpg"),
            "height": ("_4K-JPG_Displacement.jpg", "_2K-JPG_Displacement.jpg", "_1K-JPG_Displacement.jpg"),
            "opacity": ("_4K-JPG_Opacity.jpg", "_2K-JPG_Opacity.jpg", "_1K-JPG_Opacity.jpg"),
        }
        for sfx in suffixes.get(role, ()):
            candidates.append(acg / f"{asset_id}{sfx}")
    path = next((p for p in candidates if p.is_file()), None)
    if path is None:
        _SCAN_CACHE[key] = None
        return None
    im = Image.open(path)
    if role in ("albedo", "normal", "arm"):
        im = im.convert("RGB")
    else:
        im = im.convert("L")
    if crop_box is not None:
        iw, ih = im.size
        im = im.crop((
            int(round(crop_box[0] * iw)),
            int(round(crop_box[1] * ih)),
            int(round(crop_box[2] * iw)),
            int(round(crop_box[3] * ih)),
        ))
    im = im.resize((w, h), Image.Resampling.LANCZOS)
    _SCAN_CACHE[key] = im
    return im.copy()


def _blend_normal_region(
    nrm_base: Image.Image,
    box: tuple[int, int, int, int],
    scan_nrm: Image.Image | None,
    scan_weight: float = 0.85,
) -> None:
    if scan_nrm is None:
        return
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    if scan_nrm.size != (w, h):
        scan_nrm = scan_nrm.resize((w, h), Image.Resampling.LANCZOS)
    flat = Image.new("RGB", (w, h), (128, 128, 255))
    if scan_weight < 0.999:
        scan_nrm = Image.blend(flat, scan_nrm, max(0.0, min(1.0, scan_weight)))
    nrm_base.paste(scan_nrm, (x0, y0))


def _height_to_normal_fast(h_img: Image.Image, strength: float = 2.0) -> Image.Image:
    hs = h_img.filter(ImageFilter.GaussianBlur(radius=1.4))
    scale = 8.0 / max(0.15, strength)
    nx = hs.filter(ImageFilter.Kernel((3, 3), [1, 0, -1, 2, 0, -2, 1, 0, -1], scale=scale, offset=128))
    ny = hs.filter(ImageFilter.Kernel((3, 3), [-1, -2, -1, 0, 0, 0, 1, 2, 1], scale=scale, offset=128))
    nz = Image.new("L", h_img.size, 248)
    return Image.merge("RGB", (nx, ny, nz))


def _combine_normals(scan_nrm: Image.Image, detail_nrm: Image.Image) -> Image.Image:
    sr, sg, sb = scan_nrm.split()
    dr, dg, _ = detail_nrm.split()
    rr = ImageChops.add(sr, dr, scale=1.0, offset=-128)
    rg = ImageChops.add(sg, dg, scale=1.0, offset=-128)
    return Image.merge("RGB", (rr, rg, sb))


def _tint_scan(scan_rgb: Image.Image, target_rgb: tuple[int, int, int], strength: float = 0.85) -> Image.Image:
    gray = ImageOps.grayscale(scan_rgb)
    mean = max(1.0, sum(gray.histogram()[i] * i for i in range(256)) / max(1, gray.width * gray.height))
    gain = 216.0 / mean
    norm = gray.point(lambda v: max(0, min(255, int(round(255.0 - (255.0 - v * gain) * strength)))))
    solid = Image.new("RGB", scan_rgb.size, target_rgb)
    return ImageChops.multiply(solid, Image.merge("RGB", (norm, norm, norm)))


def _remap_l(img_l: Image.Image, lo: int, hi: int) -> Image.Image:
    span = hi - lo
    return img_l.point(lambda v: max(0, min(255, int(round(lo + (v / 255.0) * span)))))


def _overlay_masked_color(dst_rgb: Image.Image, box: tuple[int, int, int, int], color_rgb: tuple[int, int, int], mask_l: Image.Image, strength: float = 1.0) -> None:
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    m = mask_l if mask_l.size == (w, h) else mask_l.resize((w, h), Image.Resampling.LANCZOS)
    if strength < 0.999:
        m = m.point(lambda v: int(round(v * strength)))
    patch = dst_rgb.crop(box)
    solid = Image.new("RGB", (w, h), color_rgb)
    dst_rgb.paste(Image.composite(solid, patch, m), (x0, y0))


def _overlay_masked_l(dst_l: Image.Image, box: tuple[int, int, int, int], val: int, mask_l: Image.Image, strength: float = 1.0) -> None:
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    m = mask_l if mask_l.size == (w, h) else mask_l.resize((w, h), Image.Resampling.LANCZOS)
    if strength < 0.999:
        m = m.point(lambda v: int(round(v * strength)))
    patch = dst_l.crop(box)
    solid = Image.new("L", (w, h), val)
    dst_l.paste(Image.composite(solid, patch, m), (x0, y0))


def _text_c(d: ImageDraw.ImageDraw, cx: float, cy: float, txt: str, fnt, fill) -> None:
    bb = d.textbbox((0, 0), txt, font=fnt)
    tw, th = bb[2] - bb[0], bb[3] - bb[1]
    d.text((cx - tw * 0.5 - bb[0], cy - th * 0.5 - bb[1]), txt, font=fnt, fill=fill)


def _barcode(d: ImageDraw.ImageDraw, x0: int, y0: int, x1: int, y1: int, seed: int) -> None:
    rng = random.Random(seed)
    d.rectangle((x0, y0, x1, y1), fill=(246, 245, 240))
    x = x0 + 22
    while x < x1 - 26:
        w = rng.choice((6, 8, 12, 16, 22))
        if x + w < x1 - 22:
            d.rectangle((x, y0 + 18, x + w, y1 - 28), fill=(18, 20, 22))
        x += w + rng.choice((6, 10, 14))


def _save_jpeg4k(tex_dir: Path, im: Image.Image, fname: str, quality: int = 94) -> dict[str, Any]:
    p = tex_dir / fname
    im.convert("RGB").save(p, format="JPEG", quality=quality, subsampling=0, progressive=False, optimize=False)
    raw = p.read_bytes()
    return {
        "url": f"{TS.URL_PREFIX}/{fname}",
        "sha256": hashlib.sha256(raw).hexdigest(),
        "bytes": len(raw),
    }


def _save_triplet_4k(
    tex_dir: Path,
    stem: str,
    mat_name: str,
    alb: Image.Image,
    nrm_scan: Image.Image,
    h_detail: Image.Image,
    ao: Image.Image,
    rgh: Image.Image,
    met: Image.Image,
    detail_n_str: float = 2.6,
    normal_strength: float = 0.85,
) -> dict[str, Any]:
    det_nrm = _height_to_normal_fast(h_detail, strength=detail_n_str)
    nrm_final = _combine_normals(nrm_scan, det_nrm)
    orm_final = Image.merge("RGB", (ao.convert("L"), rgh.convert("L"), met.convert("L")))
    return {
        "material": mat_name,
        "albedo": _save_jpeg4k(tex_dir, alb, f"{stem}_albedo.jpg", quality=94),
        "normal": _save_jpeg4k(tex_dir, nrm_final, f"{stem}_normal.jpg", quality=94),
        "orm": _save_jpeg4k(tex_dir, orm_final, f"{stem}_orm.jpg", quality=94),
        "normal_strength": normal_strength,
        "backlit": False,
        "resolution": S,
    }


def _foil_crease_ridge_mask(w: int, h: int, crop_box: tuple[float, float, float, float]) -> Image.Image:
    """Extract an organic sharp crease-ridge mask directly from real 4K `Foil003` NormalGL."""
    fn = _load_cc0_map("Foil003", "normal", w, h, crop_box)
    if fn is None:
        return Image.new("L", (w, h), 0)
    # High-frequency slope magnitude & Laplacian edge highlights exact sharp aluminum fold ridges!
    nr, ng, _ = fn.split()
    dx = ImageChops.difference(nr, Image.new("L", (w, h), 128))
    dy = ImageChops.difference(ng, Image.new("L", (w, h), 128))
    slope = ImageChops.lighter(dx, dy)
    # Emphasize sharp angular crease boundaries via FIND_EDGES on the normal field
    edges = slope.filter(ImageFilter.FIND_EDGES).filter(ImageFilter.GaussianBlur(radius=0.8))
    # Threshold sharply so ONLY genuine metallic fold crests flash bare silver aluminum!
    return edges.point(lambda v: 0 if v < 26 else min(255, int((v - 26) * 5.2)))


# ------------------------------------------------------------------ 1. LITTER 4K

def _build_props_litter(tex_dir: Path) -> dict[str, Any]:
    rng = random.Random(77101)
    alb = Image.new("RGB", (S, S), (228, 224, 216))
    nrm = Image.new("RGB", (S, S), (128, 128, 255))
    hgt = Image.new("L", (S, S), 128)
    ao = Image.new("L", (S, S), 255)
    rgh = Image.new("L", (S, S), 196)
    met = Image.new("L", (S, S), 0)

    da = ImageDraw.Draw(alb)
    dh = ImageDraw.Draw(hgt)
    dao = ImageDraw.Draw(ao)
    dr = ImageDraw.Draw(rgh)
    dm = ImageDraw.Draw(met)
    F = TS.font

    # --- 1. Fogline Roasters 16 oz paper cup wrap (0, 0, 2048, 1024) ---
    box = LITTER_RECTS["cup_wrap"]
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    pap_c = _load_cc0_map("Paper003", "albedo", w, h, (0.0, 0.0, 0.8, 0.4))
    pap_n = _load_cc0_map("Paper003", "normal", w, h, (0.0, 0.0, 0.8, 0.4))
    pap_r = _load_cc0_map("Paper003", "roughness", w, h, (0.0, 0.0, 0.8, 0.4))
    if pap_c is not None:
        alb.paste(_tint_scan(pap_c, (242, 240, 234), strength=0.22), (x0, y0))
        _blend_normal_region(nrm, box, pap_n, scan_weight=0.20)
        if pap_r is not None:
            rgh.paste(_remap_l(pap_r, 188, 224), (x0, y0))
    else:
        da.rectangle(box, fill=(240, 238, 232))
        dr.rectangle(box, fill=204)

    # Vertical paperboard overlap lap seam
    da.rectangle((x0 + 58, y0, x0 + 66, y1), fill=(224, 220, 212))
    dh.rectangle((x0 + 62, y0, x0 + 70, y1), fill=148)
    dao.rectangle((x0 + 56, y0, x0 + 62, y1), fill=226)
    # Minimalist café trim & SF roaster crest (matched to `wm_coffee_cup_sleeve.jpg`)
    da.rectangle((x0, y0 + 28, x1, y0 + 48), fill=(36, 48, 40))
    da.rectangle((x0, y1 - 68, x1, y1 - 46), fill=(168, 42, 34))
    for cx in (x0 + 520, x0 + 1544):
        da.ellipse((cx - 196, y0 + 260, cx + 196, y0 + 652), fill=(32, 46, 38), outline=(218, 178, 86), width=14)
        da.ellipse((cx - 156, y0 + 300, cx + 156, y0 + 612), outline=(240, 236, 224), width=5)
        _text_c(da, cx, y0 + 402, "FOGLINE", F("bold", 62), (246, 242, 232))
        _text_c(da, cx, y0 + 474, "COFFEE ROASTERS", F("bold", 26), (226, 186, 92))
        _text_c(da, cx, y0 + 534, "SAN FRANCISCO • EST 1998", F("regular", 20), (220, 224, 214))
    # Subtle feathered dried coffee drip trail using real `Leaking008` stain scan (ZERO hard circles!)
    leak = _load_cc0_map("Leaking008", "opacity", 320, 340, (0.15, 0.0, 0.55, 0.50))
    if leak is not None:
        leak_soft = leak.filter(ImageFilter.GaussianBlur(radius=3.0)).point(lambda v: min(255, int(v * 0.72)))
        _overlay_masked_color(alb, (x0 + 220, y0 + 42, x0 + 540, y0 + 382), (118, 78, 44), leak_soft, 0.65)
        _overlay_masked_l(rgh, (x0 + 220, y0 + 42, x0 + 540, y0 + 382), 146, leak_soft, 0.65)

    # --- 2. Embossed corrugated kraft coffee sleeve (2048, 0, 4096, 720) ---
    box = LITTER_RECTS["cup_sleeve"]
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    cb_c = _load_cc0_map("Cardboard004", "albedo", w, h, (0.0, 0.0, 0.85, 0.30))
    cb_n = _load_cc0_map("Cardboard004", "normal", w, h, (0.0, 0.0, 0.85, 0.30))
    cb_r = _load_cc0_map("Cardboard004", "roughness", w, h, (0.0, 0.0, 0.85, 0.30))
    if cb_c is not None:
        alb.paste(_tint_scan(cb_c, (176, 138, 98), strength=0.72), (x0, y0))
        _blend_normal_region(nrm, box, cb_n, scan_weight=0.65)
        if cb_r is not None:
            rgh.paste(_remap_l(cb_r, 210, 246), (x0, y0))
    else:
        da.rectangle(box, fill=(172, 136, 96))
        dr.rectangle(box, fill=232)

    # Embossed recessed waffle-grid squares (`wm_coffee_cup_sleeve.jpg`)
    cell = 54
    for gy in range(y0 + 22, y1 - 32, cell):
        for gx in range(x0 + 18, x1 - 36, cell):
            if (x0 + 820 < gx < x0 + 1240) or (x0 + 100 < gx < x0 + 220):
                continue
            da.rectangle((gx + 6, gy + 6, gx + cell - 10, gy + cell - 10), fill=(154, 118, 82), outline=(192, 154, 112), width=3)
            dh.rectangle((gx + 6, gy + 6, gx + cell - 10, gy + cell - 10), fill=82, outline=162, width=4)
            dao.rectangle((gx + 8, gy + 8, gx + cell - 12, gy + cell - 12), fill=208)
    da.rectangle((x0 + 148, y0, x0 + 160, y1), fill=(124, 92, 60))
    dh.rectangle((x0 + 158, y0, x0 + 178, y1), fill=176)
    dao.rectangle((x0 + 140, y0, x0 + 156, y1), fill=178)
    _text_c(da, x0 + 1030, y0 + 240, "CAUTION: HOT BEVERAGE", F("bold", 46), (48, 38, 28))
    _text_c(da, x0 + 1030, y0 + 340, "FOGLINE ROASTERS • 100% RECYCLED KRAFT", F("regular", 28), (58, 48, 36))
    _text_c(da, x0 + 1030, y0 + 440, "COMPOSTABLE • PLEASE RECYCLE", F("bold", 26), (44, 82, 54))

    # --- 3/4/5. Three crushed 12 oz aluminum cans (scan-derived crease-ridge paint wear!) ---
    can_specs = (
        ("can_cola", (184, 24, 28), (242, 238, 232), (222, 186, 52), (242, 242, 238), "BAY COLA", "CLASSIC ORIGINAL", (0.00, 0.00, 0.58, 0.62), 11),
        ("can_spark", (22, 74, 162), (236, 244, 252), (92, 198, 236), (242, 248, 252), "PACIFIC", "SPARKLING SELTZER", (0.24, 0.14, 0.82, 0.76), 22),
        ("can_volt", (24, 30, 34), (48, 214, 108), (34, 174, 84), (242, 246, 242), "VOLT 16", "ZERO SUGAR ENERGY", (0.38, 0.28, 0.96, 0.90), 33),
    )
    for key, bg, fg, accent, sub_c, brand, sub, fcrop, cseed in can_specs:
        box = LITTER_RECTS[key]
        x0, y0, x1, y1 = box
        w, h = x1 - x0, y1 - y0
        foil_n = _load_cc0_map("Foil003", "normal", w, h, fcrop)
        foil_ao = _load_cc0_map("Foil003", "ao", w, h, fcrop)
        met_c = _load_cc0_map("Metal049A", "albedo", w, h, (0.0, 0.0, 0.5, 0.5))
        met_r = _load_cc0_map("Metal049A", "roughness", w, h, (0.0, 0.0, 0.5, 0.5))

        if met_c is not None:
            alb.paste(_tint_scan(met_c, bg, strength=0.38), (x0, y0))
        else:
            da.rectangle(box, fill=bg)
        _blend_normal_region(nrm, box, foil_n, scan_weight=0.88)
        if foil_ao is not None:
            ao.paste(_remap_l(foil_ao, 178, 255), (x0, y0))
        if met_r is not None:
            rgh.paste(_remap_l(met_r, 54, 102), (x0, y0))
        else:
            dr.rectangle(box, fill=76)
        dm.rectangle(box, fill=198)

        # Bare brushed-silver top & bottom aluminum chimes
        chime_h = int(h * 0.085)
        for cy0, cy1 in ((y0, y0 + chime_h), (y1 - chime_h, y1)):
            if met_c is not None:
                alb.paste(_tint_scan(met_c.crop((0, 0, w, cy1 - cy0)), (214, 218, 224), strength=0.45), (x0, cy0))
            else:
                da.rectangle((x0, cy0, x1, cy1), fill=(214, 218, 224))
            dr.rectangle((x0, cy0, x1, cy1), fill=44)
            dm.rectangle((x0, cy0, x1, cy1), fill=248)

        # Crisp 4K beverage graphic wrap
        da.polygon([
            (x0, y0 + int(h * 0.46)), (x1, y0 + int(h * 0.34)),
            (x1, y0 + int(h * 0.44)), (x0, y0 + int(h * 0.57)),
        ], fill=accent)
        da.polygon([
            (x0, y0 + int(h * 0.58)), (x1, y0 + int(h * 0.46)),
            (x1, y0 + int(h * 0.49)), (x0, y0 + int(h * 0.61)),
        ], fill=fg)
        _text_c(da, x0 + w * 0.34, y0 + h * 0.28, brand, F("bold", 104), fg)
        _text_c(da, x0 + w * 0.34, y0 + h * 0.37, sub, F("bold", 34), sub_c)
        _text_c(da, x0 + w * 0.34, y0 + h * 0.80, "12 FL OZ (355 mL) • CA CRV 5¢", F("bold", 26), (235, 236, 232))

        nx0, ny0, nx1, ny1 = x0 + int(w * 0.67), y0 + int(h * 0.16), x0 + int(w * 0.96), y0 + int(h * 0.66)
        da.rectangle((nx0, ny0, nx1, ny1), fill=(242, 240, 236), outline=(24, 26, 28), width=4)
        dr.rectangle((nx0, ny0, nx1, ny1), fill=124)
        dm.rectangle((nx0, ny0, nx1, ny1), fill=24)
        _text_c(da, (nx0 + nx1) * 0.5, ny0 + 36, "Nutrition Facts", F("bold", 30), (20, 22, 24))
        da.rectangle((nx0 + 16, ny0 + 62, nx1 - 16, ny0 + 76), fill=(20, 22, 24))
        for ri, row_txt in enumerate(("Serv. size 1 Can", "Calories      140", "Total Fat       0g", "Sodium       45mg", "Total Carb    39g", "Total Sugars  39g", "Protein         0g")):
            ry = ny0 + 96 + ri * 58
            da.text((nx0 + 20, ry), row_txt, font=F("bold" if ri == 1 else "regular", 24), fill=(26, 28, 30))
            da.line((nx0 + 16, ry + 42, nx1 - 16, ry + 42), fill=(110, 112, 116), width=2)
        _barcode(da, nx0, ny1 + 24, nx1, y0 + int(h * 0.85), 900 + cseed)
        dm.rectangle((nx0, ny1 + 24, nx1, y0 + int(h * 0.85)), fill=18)

        # ORGANIC PHOTOGRAPHIC CREASE WEAR (`wm_crushed_coca_cola_can_can.jpg`):
        # Scrape painted lacquer down to bare bright silver aluminum strictly along REAL
        # crinkled aluminum fold crests extracted from `Foil003` NormalGL — ZERO fake lines!
        ridge_mask = _foil_crease_ridge_mask(w, h, fcrop)
        _overlay_masked_color(alb, box, (216, 220, 226), ridge_mask, strength=0.88)
        _overlay_masked_l(met, box, 248, ridge_mask, strength=0.95)
        _overlay_masked_l(rgh, box, 48, ridge_mask, strength=0.90)
        # Subtle road grime blotches from real `SurfaceImperfections002`
        grime = _load_cc0_map("SurfaceImperfections002", "opacity", w, h, (0.1 * (cseed % 4), 0.1, 0.7, 0.8))
        if grime is not None:
            _overlay_masked_color(alb, box, (68, 62, 54), grime, strength=0.22)
            _overlay_masked_l(rgh, box, 214, grime, strength=0.28)

    # --- 6. Printed 4K thermal gas receipt (0, 2480, 1040, 4096) ---
    box = LITTER_RECTS["receipt"]
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    pap_c = _load_cc0_map("Paper003", "albedo", w, h, (0.2, 0.1, 0.7, 0.9))
    pap_n = _load_cc0_map("Paper003", "normal", w, h, (0.2, 0.1, 0.7, 0.9))
    if pap_c is not None:
        alb.paste(_tint_scan(pap_c, (238, 236, 228), strength=0.34), (x0, y0))
        _blend_normal_region(nrm, box, pap_n, scan_weight=0.62)
    else:
        da.rectangle(box, fill=(238, 236, 228))
    dr.rectangle(box, fill=198)
    rcx = (x0 + x1) * 0.5
    lines = [
        ("FOGLINE FUELS #1904", 54, "bold"),
        ("19TH AVE & LINCOLN WAY", 34, "regular"),
        ("SAN FRANCISCO, CA 94122", 34, "regular"),
        ("--------------------------------", 30, "regular"),
        ("DATE 12/07/26   14:22:18", 32, "regular"),
        ("TRANS #448912   PUMP 02", 34, "bold"),
        ("UNLEADED 87  5.892 GAL", 34, "regular"),
        ("PRICE/GAL       $4.699", 34, "regular"),
        ("FUEL SUBTOTAL   $27.68", 36, "bold"),
        ("CA TAX INCL      $0.00", 32, "regular"),
        ("TOTAL PAID      $27.68", 44, "bold"),
        ("VISA **** 4821  APPRVD", 32, "regular"),
        ("--------------------------------", 30, "regular"),
        ("THANK YOU! DRIVE SAFE", 34, "bold"),
    ]
    yy = y0 + 88
    for txt, sz, wt in lines:
        _text_c(da, rcx, yy, txt, F(wt, sz), (46, 48, 52))
        yy += sz + 42
    _barcode(da, x0 + 96, y1 - 240, x1 - 96, y1 - 88, 4489)
    # Soft photographic street grime smudge via `SurfaceImperfections002` (ZERO hard circle!)
    smudge = _load_cc0_map("SurfaceImperfections002", "opacity", w, h, (0.2, 0.2, 0.9, 0.9))
    if smudge is not None:
        _overlay_masked_color(alb, box, (168, 156, 136), smudge, strength=0.22)
        _overlay_masked_l(rgh, box, 158, smudge, strength=0.24)
    for fy in (y0 + int(h * 0.36), y0 + int(h * 0.68)):
        dh.line((x0, fy, x1, fy), fill=174, width=14)
        dao.line((x0, fy + 8, x1, fy + 8), fill=222, width=10)

    # --- 7. Crinkled metallic foil chip bag (1040, 2480, 2640, 4096) ---
    box = LITTER_RECTS["chip_bag"]
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    foil_n = _load_cc0_map("Foil003", "normal", w, h, (0.05, 0.05, 0.78, 0.78))
    foil_ao = _load_cc0_map("Foil003", "ao", w, h, (0.05, 0.05, 0.78, 0.78))
    foil_r = _load_cc0_map("Foil003", "roughness", w, h, (0.05, 0.05, 0.78, 0.78))
    da.rectangle(box, fill=(218, 166, 36))
    _blend_normal_region(nrm, box, foil_n, scan_weight=0.92)
    if foil_ao is not None:
        ao.paste(_remap_l(foil_ao, 186, 255), (x0, y0))
    if foil_r is not None:
        rgh.paste(_remap_l(foil_r, 46, 104), (x0, y0))
    else:
        dr.rectangle(box, fill=68)
    dm.rectangle(box, fill=104)
    for cy0, cy1 in ((y0, y0 + 124), (y1 - 124, y1)):
        da.rectangle((x0, cy0, x1, cy1), fill=(186, 36, 26))
        for vx in range(x0, x1, 20):
            da.line((vx, cy0, vx, cy1), fill=(142, 22, 16), width=6)
            dh.line((vx, cy0, vx, cy1), fill=192, width=6)
    cx, cy = (x0 + x1) * 0.5, (y0 + y1) * 0.5
    da.ellipse((cx - 560, cy - 420, cx + 560, cy + 360), fill=(196, 34, 24), outline=(248, 224, 96), width=22)
    _text_c(da, cx, cy - 160, "SUNSET", F("bold", 168), (252, 244, 212))
    _text_c(da, cx, cy + 28, "KETTLE CHIPS", F("bold", 104), (252, 224, 86))
    _text_c(da, cx, cy + 196, "SEA SALT & CRACKED PEPPER", F("bold", 48), (244, 244, 238))
    _text_c(da, cx, y1 - 240, "NET WT 2 OZ (56.7g) • SMALL BATCH", F("bold", 42), (44, 34, 22))
    # Subtle metallic crinkle specular catch along real `Foil003` ridges!
    bag_ridges = _foil_crease_ridge_mask(w, h, (0.05, 0.05, 0.78, 0.78))
    _overlay_masked_l(rgh, box, 36, bag_ridges, strength=0.65)
    _overlay_masked_l(met, box, 172, bag_ridges, strength=0.55)

    # --- 8. Dried coastal eucalyptus / oak leaf (2640, 2480, 4096, 3440) ---
    # Pure real 4K `forest_leaves_04` photographic surface + crisp botanical midrib/veins (ZERO fake dots!)
    box = LITTER_RECTS["dry_leaf"]
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    lf_c = _load_cc0_map("forest_leaves_04", "albedo", w, h, (0.14, 0.16, 0.46, 0.38))
    lf_n = _load_cc0_map("forest_leaves_04", "normal", w, h, (0.14, 0.16, 0.46, 0.38))
    if lf_c is not None:
        alb.paste(_tint_scan(lf_c, (158, 114, 62), strength=0.86), (x0, y0))
        _blend_normal_region(nrm, box, lf_n, scan_weight=0.72)
    else:
        da.rectangle(box, fill=(148, 104, 56))
    dr.rectangle(box, fill=210)
    # Soft darkened dried leaf margin gradient (no hard bar!)
    for k in range(110):
        t = (1.0 - k / 110.0) ** 1.8
        for sy in (y0 + k, y1 - 1 - k):
            strip = alb.crop((x0, sy, x1, sy + 1))
            alb.paste(Image.blend(strip, Image.new("RGB", strip.size, (82, 52, 26)), t * 0.65), (x0, sy))
    ym = (y0 + y1) // 2
    da.line((x0 + 24, ym, x1 - 24, ym), fill=(88, 58, 30), width=14)
    dh.line((x0 + 24, ym, x1 - 24, ym), fill=210, width=18)
    dao.line((x0 + 24, ym + 10, x1 - 24, ym + 10), fill=188, width=10)
    for vx in range(x0 + 110, x1 - 90, 96):
        for sgn in (-1, 1):
            da.line((vx, ym, vx + 156, ym + sgn * 340), fill=(108, 72, 38), width=5)
            dh.line((vx, ym, vx + 156, ym + sgn * 340), fill=168, width=7)

    # --- 9. Discarded cigarette butt wrap (2640, 3440, 4096, 4096) ---
    box = LITTER_RECTS["cig_wrap"]
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    pap_c = _load_cc0_map("Paper003", "albedo", w, h, (0.0, 0.0, 0.5, 0.3))
    pap_n = _load_cc0_map("Paper003", "normal", w, h, (0.0, 0.0, 0.5, 0.3))
    if pap_c is not None:
        alb.paste(_tint_scan(pap_c, (232, 228, 218), strength=0.35), (x0, y0))
        _blend_normal_region(nrm, box, pap_n, scan_weight=0.55)
    dr.rectangle(box, fill=232)
    x_filt = x0 + int(w * 0.54)
    x_char = x0 + int(w * 0.84)
    da.rectangle((x0, y0, x_filt, y1), fill=(208, 148, 86))
    for _ in range(1800):
        cx_ = rng.randint(x0, x_filt - 16)
        cy_ = rng.randint(y0, y1 - 12)
        cw = rng.randint(8, 28)
        ch = rng.randint(6, 16)
        da.ellipse((cx_, cy_, cx_ + cw, cy_ + ch), fill=(224, 174, 114) if rng.random() < 0.5 else (178, 116, 62))
    da.rectangle((x_filt - 14, y0, x_filt, y1), fill=(198, 168, 86))
    dm.rectangle((x_filt - 14, y0, x_filt, y1), fill=180)
    da.rectangle((x_char - 64, y0, x_char, y1), fill=(116, 74, 38))
    da.rectangle((x_char, y0, x1, y1), fill=(48, 46, 44))
    for _ in range(900):
        ax = rng.randint(x_char - 44, x1 - 6)
        ay = rng.randint(y0, y1 - 6)
        ar = rng.randint(4, 14)
        c = rng.choice(((32, 30, 28), (68, 66, 62), (144, 142, 138), (94, 58, 28)))
        da.ellipse((ax - ar, ay - ar, ax + ar, ay + ar), fill=c)
        dh.ellipse((ax - ar, ay - ar, ax + ar, ay + ar), fill=rng.randint(72, 206))
    dr.rectangle((x_char, y0, x1, y1), fill=248)

    return _save_triplet_4k(tex_dir, "props-litter", "gas-uv-props-litter", alb, nrm, hgt, ao, rgh, met, detail_n_str=2.6, normal_strength=0.90)


# ------------------------------------------------------------------ 2. SERVICE 4K

def _build_props_service(tex_dir: Path) -> dict[str, Any]:
    rng = random.Random(88202)
    alb = Image.new("RGB", (S, S), (156, 124, 88))
    nrm = Image.new("RGB", (S, S), (128, 128, 255))
    hgt = Image.new("L", (S, S), 128)
    ao = Image.new("L", (S, S), 255)
    rgh = Image.new("L", (S, S), 210)
    met = Image.new("L", (S, S), 0)

    da = ImageDraw.Draw(alb)
    dh = ImageDraw.Draw(hgt)
    dao = ImageDraw.Draw(ao)
    dr = ImageDraw.Draw(rgh)
    dm = ImageDraw.Draw(met)
    F = TS.font

    # --- 1. Corrugated shipping carton (0, 0, 2560, 2048) ---
    box = SERVICE_RECTS["cardboard"]
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    cb_c = _load_cc0_map("Cardboard004", "albedo", w, h, (0.0, 0.0, 1.0, 0.8))
    cb_n = _load_cc0_map("Cardboard004", "normal", w, h, (0.0, 0.0, 1.0, 0.8))
    cb_r = _load_cc0_map("Cardboard004", "roughness", w, h, (0.0, 0.0, 1.0, 0.8))
    if cb_c is not None:
        alb.paste(_tint_scan(cb_c, (170, 134, 94), strength=0.88), (x0, y0))
        _blend_normal_region(nrm, box, cb_n, scan_weight=0.92)
        if cb_r is not None:
            rgh.paste(_remap_l(cb_r, 206, 248), (x0, y0))
    else:
        da.rectangle(box, fill=(166, 130, 92))
        dr.rectangle(box, fill=230)

    ym = y0 + h // 2
    da.line((x0, ym, x1, ym), fill=(72, 52, 34), width=12)
    dh.line((x0, ym, x1, ym), fill=46, width=16)
    dao.line((x0, ym, x1, ym), fill=148, width=22)

    # Semi-translucent glossy amber/clear BOPP packing tape over center seam
    ty0, ty1 = ym - 128, ym + 128
    tape_crop = alb.crop((x0 + 24, ty0, x1 - 24, ty1))
    tape_tint = Image.blend(tape_crop, Image.new("RGB", tape_crop.size, (198, 168, 118)), 0.42)
    alb.paste(tape_tint, (x0 + 24, ty0))
    da.rectangle((x0 + 24, ty0, x1 - 24, ty1), outline=(146, 118, 76), width=4)
    dr.rectangle((x0 + 24, ty0, x1 - 24, ty1), fill=46)
    dh.rectangle((x0 + 24, ty0, x1 - 24, ty1), fill=152)

    lx0, ly0, lx1, ly1 = x0 + 168, y0 + 156, x0 + 1140, y0 + 784
    da.rectangle((lx0, ly0, lx1, ly1), fill=(244, 242, 236), outline=(168, 164, 156), width=4)
    dr.rectangle((lx0, ly0, lx1, ly1), fill=154)
    dh.rectangle((lx0, ly0, lx1, ly1), fill=146)
    da.rectangle((lx0, ly0, lx1, ly0 + 116), fill=(22, 24, 28))
    _text_c(da, (lx0 + lx1) * 0.5, ly0 + 58, "BAY DISTRIBUTING • PRIORITY", F("bold", 44), (248, 248, 246))
    da.text((lx0 + 36, ly0 + 144), "SHIP TO: FOGLINE MARKET #1904", font=F("bold", 38), fill=(20, 22, 24))
    da.text((lx0 + 36, ly0 + 198), "1290 19TH AVE & LINCOLN WAY", font=F("regular", 32), fill=(38, 40, 44))
    da.text((lx0 + 36, ly0 + 244), "SAN FRANCISCO, CA 94122  WT 24 LB", font=F("regular", 32), fill=(38, 40, 44))
    _barcode(da, lx0 + 40, ly0 + 312, lx1 - 40, ly1 - 48, 1904)

    da.rectangle((x0 + 1420, y0 + 200, x0 + 2360, y0 + 540), outline=(44, 34, 24), width=14)
    _text_c(da, x0 + 1890, y0 + 312, "24 PK BEVERAGE", F("bold", 78), (44, 34, 24))
    _text_c(da, x0 + 1890, y0 + 440, "KEEP DRY • DO NOT CRUSH", F("bold", 42), (44, 34, 24))
    da.rectangle((x0 + 1780, y0 + 1240, x0 + 2340, y0 + 1620), outline=(146, 36, 26), width=12)
    _text_c(da, x0 + 2060, y0 + 1370, "FRAGILE", F("bold", 82), (146, 36, 26))
    _text_c(da, x0 + 2060, y0 + 1510, "THIS SIDE UP ↑↑", F("bold", 44), (44, 34, 24))

    for k in range(360):
        sy = y1 - 1 - k
        t = 1.0 - (k / 360.0)
        darken = int(t * t * 52)
        if darken > 2:
            strip = alb.crop((x0, sy, x1, sy + 1))
            alb.paste(ImageChops.subtract(strip, Image.new("RGB", strip.size, (darken, int(darken * 0.92), int(darken * 0.85)))), (x0, sy))

    # --- 2. Weathered 28" Traffic Cone PVC (2560, 0, 4096, 2048) ---
    # Matched 1:1 to real-world photo `wm_orange_traffic_cone_that_has_seen_be.jpg`!!
    # Real `Plastic018B` dusty orange PVC + 3M tile-grid collars + REAL PHOTOGRAPHIC
    # `SurfaceImperfections002` + `SurfaceImperfections008` + `Leaking008` asymmetric
    # black rubber tire-skid grime & trapped base silt — ZERO confetti rectangles!
    box = SERVICE_RECTS["cone_pvc"]
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    pl_c = _load_cc0_map("Plastic018B", "albedo", w, h, (0.0, 0.0, 0.75, 1.0))
    pl_n = _load_cc0_map("Plastic018B", "normal", w, h, (0.0, 0.0, 0.75, 1.0))
    pl_r = _load_cc0_map("Plastic018B", "roughness", w, h, (0.0, 0.0, 0.75, 1.0))
    if pl_c is not None:
        alb.paste(_tint_scan(pl_c, (224, 112, 54), strength=0.45), (x0, y0))
        _blend_normal_region(nrm, box, pl_n, scan_weight=0.58)
        if pl_r is not None:
            rgh.paste(_remap_l(pl_r, 118, 178), (x0, y0))
    else:
        da.rectangle(box, fill=(224, 112, 54))
        dr.rectangle(box, fill=144)

    crown = alb.crop((x0, y0, x1, y0 + 260))
    alb.paste(Image.blend(crown, Image.new("RGB", crown.size, (238, 146, 98)), 0.28), (x0, y0))

    bands = ((y0 + int(h * 0.14), y0 + int(h * 0.36)), (y0 + int(h * 0.44), y0 + int(h * 0.59)))
    for by0, by1 in bands:
        da.rectangle((x0, by0, x1, by1), fill=(214, 210, 196))
        dr.rectangle((x0, by0, x1, by1), fill=46)
        dm.rectangle((x0, by0, x1, by1), fill=96)
        dh.rectangle((x0, by0, x1, by1), fill=152)
        for gx in range(x0, x1, 96):
            da.line((gx, by0, gx, by1), fill=(156, 152, 138), width=4)
            dh.line((gx, by0, gx, by1), fill=96, width=4)
        for gy in range(by0, by1, 96):
            da.line((x0, gy, x1, gy), fill=(156, 152, 138), width=4)
            dh.line((x0, gy, x1, gy), fill=96, width=4)
        da.line((x0, by0, x1, by0), fill=(92, 86, 76), width=6)
        da.line((x0, by1, x1, by1), fill=(92, 86, 76), width=6)

    # Photographic asymmetric black tire-skid rubber abrasion & road grime on one flank!
    # Build a smooth horizontal Gaussian flank envelope (`u ~ 0.48`, width `~0.24`) multiplied
    # against real photographic `SurfaceImperfections002` + `SurfaceImperfections008` + `TireTracks001`!
    imp2 = _load_cc0_map("SurfaceImperfections002", "opacity", w, h, (0.0, 0.0, 1.0, 1.0))
    imp8 = _load_cc0_map("SurfaceImperfections008", "opacity", w, h, (0.0, 0.0, 1.0, 1.0))
    tire = _load_cc0_map("TireTracks001", "opacity", w, h, (0.15, 0.0, 0.85, 1.0))
    flank = Image.new("L", (w, 1), 0)
    fpx = flank.load()
    for xi in range(w):
        u = xi / float(max(1, w - 1))
        g = math.exp(-((u - 0.50) / 0.24) ** 2)
        fpx[xi, 0] = int(round(g * 255.0))
    flank_2d = flank.resize((w, h), Image.Resampling.BILINEAR)
    # Keep crown tip (`top 12%`) cleaner, concentrating rubber scuffs on mid & lower flanks
    vert_env = Image.new("L", (1, h), 255)
    vpx = vert_env.load()
    for yi in range(h):
        vf = yi / float(max(1, h - 1))
        vpx[0, yi] = int(round(max(0.0, min(1.0, (vf - 0.10) / 0.25)) * 255.0))
    env_2d = ImageChops.multiply(flank_2d, vert_env.resize((w, h), Image.Resampling.BILINEAR))

    if imp2 is not None:
        # High-contrast blotchy rubber tar splatters (exact look of `wm_orange_traffic_cone_that_has_seen_be.jpg`!)
        blotch = ImageOps.autocontrast(imp2, cutoff=4).point(lambda v: 0 if v < 96 else min(255, int((v - 96) * 2.4)))
        scuff_mask = ImageChops.multiply(blotch, env_2d)
        _overlay_masked_color(alb, box, (32, 30, 28), scuff_mask, strength=0.88)
        _overlay_masked_l(rgh, box, 234, scuff_mask, strength=0.92)
        _overlay_masked_l(met, box, 0, scuff_mask, strength=0.95)
    if imp8 is not None:
        # Dusty yellowish-grey road haze across the reflective bands & flanks
        haze = ImageChops.multiply(ImageOps.autocontrast(imp8, cutoff=2), env_2d)
        _overlay_masked_color(alb, box, (96, 86, 70), haze, strength=0.45)
        _overlay_masked_l(rgh, box, 206, haze, strength=0.50)
    if tire is not None:
        skid = ImageChops.multiply(tire.transpose(Image.Transpose.ROTATE_90).resize((w, h), Image.Resampling.LANCZOS), env_2d)
        _overlay_masked_color(alb, box, (26, 25, 24), skid, strength=0.55)
        _overlay_masked_l(rgh, box, 238, skid, strength=0.60)

    # Dark trapped street-silt accumulation ring along bottom base fillet
    for k in range(220):
        sy = y1 - 1 - k
        t = (1.0 - k / 220.0) ** 1.6
        if t > 0.04:
            strip = alb.crop((x0, sy, x1, sy + 1))
            alb.paste(Image.blend(strip, Image.new("RGB", strip.size, (46, 42, 38)), t * 0.78), (x0, sy))
            dr.line((x0, sy, x1, sy), fill=int(156 + 86 * t))

    # --- 3. Glossy Crinkled Black LDPE Garbage Bag (0, 2048, 2048, 4096) ---
    # Matched 1:1 to real-world photo `wm_brooklyn_ny_assorted_photos_12_garbage.jpg`!!
    # Uses REAL isotropic crinkled thin-sheet `Foil003_4K_NormalGL` blended with `Plastic006_4K`
    # glossy black LDPE albedo/roughness — ZERO artificial fence-picket vertical lines!
    box = SERVICE_RECTS["trash_bag"]
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    bag_c = _load_cc0_map("Plastic006", "albedo", w, h, (0.0, 0.0, 1.0, 1.0))
    bag_r = _load_cc0_map("Plastic006", "roughness", w, h, (0.0, 0.0, 1.0, 1.0))
    crinkle_n = _load_cc0_map("Foil003", "normal", w, h, (0.0, 0.0, 1.0, 1.0))
    crinkle_ao = _load_cc0_map("Foil003", "ao", w, h, (0.0, 0.0, 1.0, 1.0))
    if bag_c is not None:
        alb.paste(_tint_scan(bag_c, (34, 37, 42), strength=0.55), (x0, y0))
    else:
        da.rectangle(box, fill=(32, 35, 40))
    # Real multi-scale crinkled LDPE film normals (isotropic crumpled plastic folds!)
    _blend_normal_region(nrm, box, crinkle_n, scan_weight=0.92)
    if crinkle_ao is not None:
        ao.paste(_remap_l(crinkle_ao, 174, 255), (x0, y0))
    if bag_r is not None:
        # Glossy LDPE specular highlights catching sky light (`0.16..0.34`, i.e. 42..88)
        rgh.paste(_remap_l(bag_r, 42, 88), (x0, y0))
    else:
        dr.rectangle(box, fill=62)

    # Iconic matte-satin crimson Hefty drawstring band at neck (`v = 0.78..0.85` -> `y = y0 + 14.5%..21.5%`)
    by0, by1 = y0 + int(h * 0.145), y0 + int(h * 0.215)
    da.rectangle((x0, by0, x1, by1), fill=(176, 30, 32))
    dr.rectangle((x0, by0, x1, by1), fill=136)
    dh.rectangle((x0, by0, x1, by1), fill=162)
    da.line((x0, by0, x1, by0), fill=(116, 18, 20), width=8)
    da.line((x0, by1, x1, by1), fill=(116, 18, 20), width=8)

    # --- 4. 1-Gal Windshield Washer Fluid label (2048, 2048, 3072, 3120) ---
    box = SERVICE_RECTS["jug_washer"]
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    pl_r = _load_cc0_map("Plastic018B", "roughness", w, h, (0.1, 0.1, 0.5, 0.5))
    da.rectangle(box, fill=(244, 248, 252))
    dr.rectangle(box, fill=76)
    if pl_r is not None:
        rgh.paste(_remap_l(pl_r, 56, 112), (x0, y0))
    da.rectangle((x0, y0, x1, y0 + 240), fill=(14, 96, 178))
    da.rectangle((x0, y0 + 240, x1, y0 + 284), fill=(238, 184, 26))
    da.rectangle((x0, y1 - 168, x1, y1), fill=(18, 76, 146))
    cx = (x0 + x1) * 0.5
    _text_c(da, cx, y0 + 120, "FOGLINE", F("bold", 118), (248, 248, 250))
    _text_c(da, cx, y0 + 420, "WINDSHIELD", F("bold", 94), (16, 62, 128))
    _text_c(da, cx, y0 + 536, "WASHER FLUID", F("bold", 82), (16, 62, 128))
    da.rounded_rectangle((x0 + 116, y0 + 624, x1 - 116, y0 + 784), radius=32, fill=(24, 152, 208))
    _text_c(da, cx, y0 + 704, "ALL-SEASON  -20°F", F("bold", 62), (252, 252, 254))
    _text_c(da, cx, y1 - 84, "1 US GALLON (3.78 L) • BUG & GRIME", F("bold", 38), (242, 246, 250))

    # --- 5. 1-Qt Full Synthetic 5W-30 Motor Oil label (3072, 2048, 4096, 3120) ---
    box = SERVICE_RECTS["jug_oil"]
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    da.rectangle(box, fill=(22, 26, 32))
    dr.rectangle(box, fill=68)
    dm.rectangle(box, fill=54)
    da.polygon([(x0, y0), (x1, y0), (x1, y0 + 260), (x0, y0 + 340)], fill=(192, 198, 206))
    dm.polygon([(x0, y0), (x1, y0), (x1, y0 + 260), (x0, y0 + 340)], fill=216)
    da.rectangle((x0, y0 + 318, x1, y0 + 356), fill=(218, 168, 34))
    da.rectangle((x0, y1 - 154, x1, y1), fill=(184, 30, 28))
    cx = (x0 + x1) * 0.5
    _text_c(da, cx, y0 + 132, "FOGLINE", F("bold", 116), (20, 24, 28))
    _text_c(da, cx, y0 + 236, "FULL SYNTHETIC MOTOR OIL", F("bold", 42), (42, 46, 52))
    da.rounded_rectangle((x0 + 120, y0 + 428, x1 - 120, y0 + 676), radius=36, fill=(28, 128, 66), outline=(232, 186, 48), width=10)
    _text_c(da, cx, y0 + 552, "5W-30", F("bold", 168), (250, 248, 240))
    _text_c(da, cx, y0 + 772, "API SP • ILSAC GF-6A • ADVANCED WEAR", F("bold", 34), (218, 222, 226))
    _text_c(da, cx, y1 - 78, "1 US QUART (946 mL)", F("bold", 46), (248, 246, 242))

    # --- 6. Scuffed HDPE Dairy Milk Crate panel (2048, 3120, 4096, 4096) ---
    # Pure real 4K `Plastic018B` scratched HDPE scan + `SurfaceImperfections008` scuff clouds (ZERO fake lines!)
    box = SERVICE_RECTS["milk_crate"]
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    pl_c = _load_cc0_map("Plastic018B", "albedo", w, h, (0.0, 0.2, 1.0, 0.7))
    pl_n = _load_cc0_map("Plastic018B", "normal", w, h, (0.0, 0.2, 1.0, 0.7))
    pl_r = _load_cc0_map("Plastic018B", "roughness", w, h, (0.0, 0.2, 1.0, 0.7))
    if pl_c is not None:
        alb.paste(_tint_scan(pl_c, (42, 86, 146), strength=0.68), (x0, y0))
        _blend_normal_region(nrm, box, pl_n, scan_weight=0.88)
        if pl_r is not None:
            rgh.paste(_remap_l(pl_r, 134, 214), (x0, y0))
    else:
        da.rectangle(box, fill=(42, 86, 146))
        dr.rectangle(box, fill=174)
    da.rectangle((x0 + 68, y0 + 68, x1 - 68, y1 - 68), outline=(28, 56, 98), width=18)
    dh.rectangle((x0 + 68, y0 + 68, x1 - 68, y1 - 68), outline=84, width=22)
    cx, cy = (x0 + x1) * 0.5, (y0 + y1) * 0.5
    _text_c(da, cx, cy - 110, "PACIFIC DAIRY", F("bold", 156), (226, 232, 238))
    _text_c(da, cx, cy + 72, "SAN FRANCISCO • PROPERTY OF DAIRY", F("bold", 58), (192, 206, 224))
    _text_c(da, cx, cy + 196, "UNLAWFUL USE PUNISHABLE BY LAW", F("regular", 44), (168, 184, 204))
    mc_scuff = _load_cc0_map("SurfaceImperfections008", "opacity", w, h, (0.1, 0.1, 0.9, 0.7))
    if mc_scuff is not None:
        _overlay_masked_color(alb, box, (132, 160, 194), mc_scuff, strength=0.22)

    return _save_triplet_4k(tex_dir, "props-service", "gas-uv-props-service", alb, nrm, hgt, ao, rgh, met, detail_n_str=2.6, normal_strength=0.92)


def generate_all(tex_dir: Path) -> list[dict[str, Any]]:
    tex_dir.mkdir(parents=True, exist_ok=True)
    for stem in ("props-litter", "props-service"):
        for sfx in ("albedo", "normal", "orm"):
            old = tex_dir / f"{stem}_{sfx}.png"
            if old.exists():
                old.unlink()
    return [
        _build_props_litter(tex_dir),
        _build_props_service(tex_dir),
    ]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()
    specs = generate_all(Path(args.out))
    if args.json:
        print(json.dumps(specs))
    else:
        for s in specs:
            print(f"[tex_props] 4K {s['material']}: {s['albedo']['url']} ({s['albedo']['bytes']//1024} KB)")


if __name__ == "__main__":
    main()
