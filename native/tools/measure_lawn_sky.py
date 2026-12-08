#!/usr/bin/env python3
"""Stage 0 measurement tool for lawn, sky, and sunlight/shade contrast metrics.

Measures one or more PNG/JPEG frames (game renders and/or real reference
photographs) and outputs structured JSON plus a readable summary table.

Regression and diagnostic signals only: automated image statistics never
approve a visual quality bar (AGENTS.md, "Quality claims").

Dependencies: Python 3 standard library + Pillow (optional numpy not required).

Usage:
  python3 native/tools/measure_lawn_sky.py IMAGE [IMAGE ...]
      [--eye-height 1.7] [--fov 60.0] [--pitch -2.0] [--distance M]
      [--region [lawn:|sky:|pavement:]x0,y0,x1,y1]
      [--max-edge 1280] [--json-out FILE.json] [--json-only | --table-only]
"""

import argparse
import json
import math
import os
import sys
from typing import Dict, List, Optional, Sequence, Tuple

try:
    from PIL import Image, ImageFilter, ImageOps
except ImportError as exc:
    sys.stderr.write(
        f"error: Pillow (PIL) is required to decode images: {exc}\n"
    )
    sys.exit(2)


# ---------------------------------------------------------------------------
# Colour spaces (matching native/tools/critic/imaging.py conventions).

SRGB_SPACE = "sRGB-encoded"
LINEAR_SPACE = "display-linear"
OKLAB_SPACE = "Oklab (from display-linear)"
TARGET_SCALES_MM = (1, 2, 4, 8, 16, 32, 64)
LUM_PERCENTILES = (5, 25, 50, 75, 95)


def srgb_to_linear(v: float) -> float:
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def linear_to_srgb(v: float) -> float:
    if v <= 0.0:
        return 0.0
    if v >= 1.0:
        return 1.0
    return v * 12.92 if v <= 0.0031308 else 1.055 * (v ** (1.0 / 2.4)) - 0.055


SRGB_LUT = [srgb_to_linear(i / 255.0) for i in range(256)]


def rec709_luminance(r: float, g: float, b: float) -> float:
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def _cbrt(x: float) -> float:
    return x ** (1.0 / 3.0) if x >= 0.0 else -((-x) ** (1.0 / 3.0))


def linear_to_oklch(r: float, g: float, b: float) -> Tuple[float, float, float]:
    """Display-linear Rec. 709 RGB -> Oklch (L, C, h_deg in [0, 360))."""
    l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
    m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
    s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
    l_, m_, s_ = _cbrt(l), _cbrt(m), _cbrt(s)
    L = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_
    a = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_
    bb = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_
    C = math.hypot(a, bb)
    h = math.degrees(math.atan2(bb, a)) % 360.0 if C > 1e-12 else 0.0
    return L, C, h


# ---------------------------------------------------------------------------
# Basic statistics.


def percentile(sorted_vals: Sequence[float], p: float) -> Optional[float]:
    if not sorted_vals:
        return None
    k = (len(sorted_vals) - 1) * (p / 100.0)
    lo = int(math.floor(k))
    hi = min(lo + 1, len(sorted_vals) - 1)
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (k - lo)


def otsu_threshold(values: Sequence[float], bins: int = 64) -> Optional[float]:
    if len(values) < 2:
        return None
    lo, hi = min(values), max(values)
    if hi - lo < 1e-9:
        return None
    hist = [0] * bins
    scale = bins / (hi - lo)
    for v in values:
        idx = int((v - lo) * scale)
        if idx >= bins:
            idx = bins - 1
        hist[idx] += 1
    total = len(values)
    sum_all = sum(i * c for i, c in enumerate(hist))
    wb = 0.0
    sb = 0.0
    best_var = -1.0
    best_bin = 0
    for i, c in enumerate(hist):
        wb += c
        if wb == 0.0 or wb == total:
            continue
        sb += i * c
        mb = sb / wb
        mf = (sum_all - sb) / (total - wb)
        between = wb * (total - wb) * (mb - mf) ** 2
        if between > best_var:
            best_var = between
            best_bin = i
    return lo + (best_bin + 1) * (hi - lo) / bins


def circular_mean_deg(angles_deg: Sequence[float], weights: Optional[Sequence[float]] = None) -> Optional[float]:
    if not angles_deg:
        return None
    sx = 0.0
    sy = 0.0
    if weights is None:
        for a in angles_deg:
            rad = math.radians(a)
            sx += math.cos(rad)
            sy += math.sin(rad)
    else:
        for a, w in zip(angles_deg, weights):
            rad = math.radians(a)
            sx += w * math.cos(rad)
            sy += w * math.sin(rad)
    if math.hypot(sx, sy) < 1e-12:
        return 0.0
    return math.degrees(math.atan2(sy, sx)) % 360.0


# ---------------------------------------------------------------------------
# Fast 16-bit Gaussian blur via Pillow's C-accelerated RGB GaussianBlur.
#
# Gaussian blur is linear: G(256*H + L) = 256*G(H) + G(L). Encoding a float
# field in [0, 1] across the R (high byte) and G (low byte) channels of an RGB
# image preserves 16-bit precision at full C speed for any radius.


def encode_u16_rgb(vals: Sequence[float], size: Tuple[int, int]) -> Image.Image:
    buf = bytearray(len(vals) * 3)
    j = 0
    for v in vals:
        if v <= 0.0:
            q = 0
        elif v >= 1.0:
            q = 65535
        else:
            q = int(v * 65535.0 + 0.5)
        buf[j] = q >> 8
        buf[j + 1] = q & 255
        j += 3
    return Image.frombytes("RGB", size, bytes(buf))


def blur_u16_rgb(im: Image.Image, sigma: float) -> List[float]:
    blurred = im.filter(ImageFilter.GaussianBlur(radius=sigma)) if sigma > 0.0 else im
    raw = blurred.tobytes()
    n = len(raw) // 3
    inv = 1.0 / 65535.0
    return [(raw[i * 3] * 256 + raw[i * 3 + 1]) * inv for i in range(n)]


# ---------------------------------------------------------------------------
# Image loading and region parsing.


def parse_region_arg(spec: str) -> Tuple[str, Tuple[float, float, float, float]]:
    if ":" in spec:
        kind, coords = spec.split(":", 1)
        kind = kind.strip().lower()
        if kind not in ("lawn", "sky", "pavement"):
            raise ValueError(f"unknown region kind '{kind}' (expected lawn, sky, or pavement)")
    else:
        kind, coords = "lawn", spec
    parts = [float(p.strip()) for p in coords.split(",")]
    if len(parts) != 4:
        raise ValueError(f"region '{spec}' must have 4 comma-separated floats x0,y0,x1,y1 in [0,1]")
    x0, y0, x1, y1 = parts
    if not (0.0 <= x0 < x1 <= 1.0 and 0.0 <= y0 < y1 <= 1.0):
        raise ValueError(f"region '{spec}' must satisfy 0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1")
    return kind, (x0, y0, x1, y1)


def rect_mask(w: int, h: int, rect: Tuple[float, float, float, float]) -> bytearray:
    x0 = max(0, min(w, int(round(rect[0] * w))))
    y0 = max(0, min(h, int(round(rect[1] * h))))
    x1 = max(0, min(w, int(round(rect[2] * w))))
    y1 = max(0, min(h, int(round(rect[3] * h))))
    m = bytearray(w * h)
    row_fill = b"\x01" * (x1 - x0)
    for y in range(y0, y1):
        base = y * w + x0
        m[base : base + (x1 - x0)] = row_fill
    return m


def load_image(path: str, max_edge: int) -> Tuple[int, int, Tuple[int, int], bytes]:
    im = Image.open(path)
    im = ImageOps.exif_transpose(im).convert("RGB")
    src_size = im.size
    w, h = src_size
    if max_edge > 0 and max(w, h) > max_edge:
        scale = max_edge / float(max(w, h))
        w = max(1, round(w * scale))
        h = max(1, round(h * scale))
        im = im.resize((w, h), Image.BOX)
    return w, h, src_size, im.tobytes()


# ---------------------------------------------------------------------------
# Segmentation (sky, lawn, pavement).


def _flood_from_top(cand: bytearray, w: int, h: int) -> bytearray:
    out = bytearray(w * h)
    stack = [x for x in range(w) if cand[x]]
    for i in stack:
        out[i] = 1
    while stack:
        i = stack.pop()
        x = i % w
        y = i // w
        if x > 0:
            j = i - 1
            if cand[j] and not out[j]:
                out[j] = 1
                stack.append(j)
        if x + 1 < w:
            j = i + 1
            if cand[j] and not out[j]:
                out[j] = 1
                stack.append(j)
        if y > 0:
            j = i - w
            if cand[j] and not out[j]:
                out[j] = 1
                stack.append(j)
        if y + 1 < h:
            j = i + w
            if cand[j] and not out[j]:
                out[j] = 1
                stack.append(j)
    return out


def _morph_closing(mask: bytearray, w: int, h: int, size: int = 5) -> bytearray:
    size = max(3, size | 1)
    im = Image.frombytes("L", (w, h), bytes(255 if v else 0 for v in mask))
    im = im.filter(ImageFilter.MaxFilter(size)).filter(ImageFilter.MinFilter(size))
    raw = im.tobytes()
    return bytearray(1 if b >= 128 else 0 for b in raw)


def segment_frame(
    w: int,
    h: int,
    rgb_bytes: bytes,
    lum: Sequence[float],
    regions: Dict[str, Tuple[float, float, float, float]],
) -> Tuple[bytearray, bytearray, bytearray, Dict[str, str]]:
    n = w * h
    sources: Dict[str, str] = {}

    # 1. Sky mask (upper band, 4-connected to top row, or explicit region)
    if "sky" in regions:
        sky_mask = rect_mask(w, h, regions["sky"])
        sources["sky"] = "region"
    else:
        lum_sorted = sorted(lum)
        y_ref = percentile(lum_sorted, 99.5) or 1.0
        y_thresh = 0.28 * y_ref
        y_limit = int(0.60 * h)
        cand = bytearray(n)
        for idx in range(y_limit * w):
            o = idx * 3
            r = rgb_bytes[o] / 255.0
            g = rgb_bytes[o + 1] / 255.0
            b = rgb_bytes[o + 2] / 255.0
            mx = max(r, g, b)
            mn = min(r, g, b)
            sat = (mx - mn) / mx if mx > 1e-6 else 0.0
            is_green_veg = g > 1.04 * r and g > 1.04 * b
            if (
                not is_green_veg
                and lum[idx] >= y_thresh
                and mx >= 0.42
                and b >= 0.94 * r
                and sat <= 0.80
            ):
                cand[idx] = 1
        sky_mask = _flood_from_top(cand, w, h)
        sources["sky"] = "auto"

    # 2. Lawn mask (ground/hillside green & straw grass + enclosed shade)
    if "lawn" in regions:
        lawn_mask = rect_mask(w, h, regions["lawn"])
        for i in range(n):
            if sky_mask[i]:
                lawn_mask[i] = 0
        sources["lawn"] = "region"
    else:
        y_start = int(0.12 * h)
        seed_grass = bytearray(n)
        for idx in range(y_start * w, n):
            if sky_mask[idx]:
                continue
            o = idx * 3
            rb, gb, bb = rgb_bytes[o], rgb_bytes[o + 1], rgb_bytes[o + 2]
            r_s, g_s, b_s = rb / 255.0, gb / 255.0, bb / 255.0
            mx = max(r_s, g_s, b_s)
            if mx < 0.03:
                continue
            # Live green leaf (fast sRGB gate first)
            is_green = g_s > 1.04 * r_s and g_s > 1.08 * b_s
            is_straw = False
            if not is_green and r_s >= 1.22 * b_s and g_s >= 1.12 * b_s and g_s >= 0.72 * r_s:
                # Confirm genuine yellow-straw chroma in Oklab to exclude warm concrete/asphalt
                _, C, h_deg = linear_to_oklch(SRGB_LUT[rb], SRGB_LUT[gb], SRGB_LUT[bb])
                if C >= 0.032 and 62.0 <= h_deg <= 112.0:
                    is_straw = True
            if is_green or is_straw:
                seed_grass[idx] = 1

        # Close small gaps so shaded blades & soil interstices inside the lawn are included
        closed = _morph_closing(seed_grass, w, h, size=7)
        lawn_mask = bytearray(n)
        for idx in range(y_start * w, n):
            if sky_mask[idx]:
                continue
            if seed_grass[idx]:
                lawn_mask[idx] = 1
            elif closed[idx]:
                # Keep enclosed dark/neutral shade pixels inside the turf
                if lum[idx] < 0.22:
                    lawn_mask[idx] = 1
        sources["lawn"] = "auto"

    # 3. Pavement mask (lower ground band achromatic non-lawn, non-sky)
    if "pavement" in regions:
        pavement_mask = rect_mask(w, h, regions["pavement"])
        for i in range(n):
            if sky_mask[i]:
                pavement_mask[i] = 0
        sources["pavement"] = "region"
    else:
        y_start = int(0.45 * h)
        pavement_mask = bytearray(n)
        for idx in range(y_start * w, n):
            if sky_mask[idx] or lawn_mask[idx]:
                continue
            o = idx * 3
            r_s = rgb_bytes[o] / 255.0
            g_s = rgb_bytes[o + 1] / 255.0
            b_s = rgb_bytes[o + 2] / 255.0
            mx = max(r_s, g_s, b_s)
            mn = min(r_s, g_s, b_s)
            sat = (mx - mn) / mx if mx > 1e-6 else 0.0
            if 0.035 <= mx <= 0.92 and sat <= 0.22:
                pavement_mask[idx] = 1
        sources["pavement"] = "auto"

    return sky_mask, lawn_mask, pavement_mask, sources


# ---------------------------------------------------------------------------
# Metric computations.


def estimate_lawn_distance_m(
    h: int,
    lawn_indices: Sequence[int],
    w: int,
    eye_height_m: float,
    fov_deg: float,
    pitch_deg: float,
    distance_override: Optional[float],
) -> Tuple[float, float, str]:
    """Return (distance_m, mm_per_px, method)."""
    rad_per_px = (2.0 * math.tan(math.radians(fov_deg * 0.5))) / float(h)
    if distance_override is not None and distance_override > 0.0:
        d = distance_override
        return d, d * rad_per_px * 1000.0, "override"

    if lawn_indices:
        rows = sorted(i // w for i in lawn_indices)
        y_med = percentile(rows, 50) or (0.75 * h)
    else:
        y_med = 0.75 * h

    focal_px = h / (2.0 * math.tan(math.radians(fov_deg * 0.5)))
    ray_down_rad = math.atan2(y_med - 0.5 * h, focal_px) - math.radians(pitch_deg)
    if ray_down_rad > math.radians(2.0):
        d = eye_height_m / math.sin(ray_down_rad)
        d = max(0.5, min(40.0, d))
        method = "geometry_from_eye_fov_pitch"
    else:
        d = eye_height_m / math.tan(math.radians(12.0))
        method = "fallback_12deg"
    return d, d * rad_per_px * 1000.0, method


def compute_sun_shade_ratio(lum: Sequence[float], indices: Sequence[int]) -> Dict[str, Optional[float]]:
    if len(indices) < 16:
        return {
            "pixels": len(indices),
            "p90_p10_ratio": None,
            "cluster_ratio": None,
            "p10_linear": None,
            "p90_linear": None,
            "bright_median_linear": None,
            "dark_median_linear": None,
            "bright_share": None,
            "dark_share": None,
        }
    vals = sorted(lum[i] for i in indices)
    p10 = percentile(vals, 10) or 0.0
    p90 = percentile(vals, 90) or 0.0
    p90_p10 = (p90 / p10) if p10 > 1e-6 else None

    logs = [math.log2(v + 1e-5) for v in vals]
    t = otsu_threshold(logs)
    if t is None:
        return {
            "pixels": len(indices),
            "p90_p10_ratio": p90_p10,
            "cluster_ratio": 1.0,
            "p10_linear": p10,
            "p90_linear": p90,
            "bright_median_linear": percentile(vals, 50),
            "dark_median_linear": percentile(vals, 50),
            "bright_share": 1.0,
            "dark_share": 0.0,
        }

    dark = [v for v, lv in zip(vals, logs) if lv < t]
    bright = [v for v, lv in zip(vals, logs) if lv >= t]
    d_med = percentile(dark, 50)
    b_med = percentile(bright, 50)
    cluster_ratio = (b_med / d_med) if (b_med is not None and d_med is not None and d_med > 1e-6) else None
    return {
        "pixels": len(indices),
        "p90_p10_ratio": p90_p10,
        "cluster_ratio": cluster_ratio,
        "p10_linear": p10,
        "p90_linear": p90,
        "bright_median_linear": b_med,
        "dark_median_linear": d_med,
        "bright_share": len(bright) / float(len(vals)),
        "dark_share": len(dark) / float(len(vals)),
    }


def compute_lawn_metrics(
    w: int,
    h: int,
    rgb_bytes: bytes,
    lum: Sequence[float],
    lawn_mask: bytearray,
    eye_height_m: float,
    fov_deg: float,
    pitch_deg: float,
    distance_override: Optional[float],
) -> Dict[str, object]:
    n_total = w * h
    indices = [i for i in range(n_total) if lawn_mask[i]]
    n = len(indices)
    if n == 0:
        return {
            "pixels": 0,
            "frame_share": 0.0,
            "shares": None,
            "mean_srgb": None,
            "oklab": None,
            "luminance_percentiles": None,
            "multiscale_rms_contrast_mm": None,
            "floor_visibility_proxy": None,
        }

    # Accumulate sRGB, linear RGB, Oklch, and luminance
    sum_rs = sum_gs = sum_bs = 0.0
    sum_rl = sum_gl = sum_bl = 0.0
    ok_L: List[float] = []
    ok_C: List[float] = []
    ok_h: List[float] = []
    lawn_lum: List[float] = []

    for idx in indices:
        o = idx * 3
        rb, gb, bb = rgb_bytes[o], rgb_bytes[o + 1], rgb_bytes[o + 2]
        rs, gs, bs = rb / 255.0, gb / 255.0, bb / 255.0
        rl, gl, bl = SRGB_LUT[rb], SRGB_LUT[gb], SRGB_LUT[bb]
        sum_rs += rs
        sum_gs += gs
        sum_bs += bs
        sum_rl += rl
        sum_gl += gl
        sum_bl += bl
        L, C, h_deg = linear_to_oklch(rl, gl, bl)
        ok_L.append(L)
        ok_C.append(C)
        ok_h.append(h_deg)
        lawn_lum.append(lum[idx])

    mean_srgb = {"r": sum_rs / n, "g": sum_gs / n, "b": sum_bs / n}
    mean_lin = (sum_rl / n, sum_gl / n, sum_bl / n)
    mean_L, mean_C, mean_h = linear_to_oklch(*mean_lin)
    pix_med_L = percentile(sorted(ok_L), 50)
    pix_med_C = percentile(sorted(ok_C), 50)
    pix_mean_h = circular_mean_deg(ok_h, ok_C)

    lum_sorted = sorted(lawn_lum)
    lum_pcts = {f"p{p}": percentile(lum_sorted, p) for p in LUM_PERCENTILES}
    med_y = lum_pcts["p50"] or 1e-4
    mean_y = sum(lawn_lum) / n
    p10_y = percentile(lum_sorted, 10) or 1e-6
    p90_y = percentile(lum_sorted, 90) or 1e-6
    has_sun_shade_split = (p90_y / max(p10_y, 1e-6)) >= 2.2
    logs = [math.log2(y + 1e-5) for y in lawn_lum]
    t_shade = otsu_threshold(logs) if has_sun_shade_split else None

    # Classify each lawn pixel into live_leaf / straw / bleached_straw / shade
    c_live = c_straw = c_bleached = c_shade = 0
    c_interstice_dark = 0
    for j, idx in enumerate(indices):
        L = ok_L[j]
        C = ok_C[j]
        h_deg = ok_h[j]
        y_val = lawn_lum[j]
        o = idx * 3
        rs = rgb_bytes[o] / 255.0
        gs = rgb_bytes[o + 1] / 255.0

        if y_val < 0.35 * med_y and C < 0.045:
            c_interstice_dark += 1

        is_shade = L < 0.34 or (
            t_shade is not None and logs[j] < t_shade and L < 0.48
        )
        if is_shade:
            c_shade += 1
        elif 55.0 <= h_deg <= 112.0 and L >= 0.62 and C < 0.065:
            c_bleached += 1
        elif 50.0 <= h_deg < 112.0 and (h_deg < 108.0 or rs >= 0.96 * max(gs, 1e-4)):
            c_straw += 1
        else:
            c_live += 1

    shares = {
        "live_leaf": c_live / n,
        "straw": c_straw / n,
        "bleached_straw": c_bleached / n,
        "shade": c_shade / n,
    }

    # Multi-scale RMS contrast at 1, 2, 4, 8, 16, 32, 64 mm
    dist_m, mm_per_px, dist_method = estimate_lawn_distance_m(
        h, indices, w, eye_height_m, fov_deg, pitch_deg, distance_override
    )
    lum_im = encode_u16_rgb(lum, (w, h))
    blur_cache: Dict[float, List[float]] = {}

    def get_blur(sigma: float) -> List[float]:
        key = round(sigma, 3)
        if key not in blur_cache:
            blur_cache[key] = blur_u16_rgb(lum_im, key)
        return blur_cache[key]

    multiscale: Dict[str, Dict[str, object]] = {}
    sqrt2 = math.sqrt(2.0)
    norm_denom = max(mean_y, 1e-4)
    for s_mm in TARGET_SCALES_MM:
        sigma_px = s_mm / max(mm_per_px, 1e-6)
        if sigma_px < 0.35:
            multiscale[f"{s_mm}mm"] = {
                "scale_mm": s_mm,
                "sigma_px": round(sigma_px, 4),
                "resolvable": False,
                "rms_contrast": None,
            }
            continue
        s_lo = sigma_px / sqrt2
        s_hi = sigma_px * sqrt2
        g_lo = lum if s_lo < 0.35 else get_blur(s_lo)
        g_hi = get_blur(s_hi)
        sq_sum = 0.0
        for idx in indices:
            d = g_lo[idx] - g_hi[idx]
            sq_sum += d * d
        rms = math.sqrt(sq_sum / n) / norm_denom
        multiscale[f"{s_mm}mm"] = {
            "scale_mm": s_mm,
            "sigma_px": round(sigma_px, 4),
            "resolvable": True,
            "rms_contrast": rms,
        }

    # Floor visibility proxy:
    # 1) flat_patch_share: fraction of lawn pixels with very low high-frequency
    #    micro-contrast (1.5 px DoG < 2% of median luminance), indicating smooth
    #    underlying floor showing through rather than blade micro-relief.
    # 2) interstice_dark_share: dark low-chroma soil/thatch gaps peeking between blades.
    g_micro = get_blur(1.5)
    flat_thresh = 0.02 * med_y
    flat_count = 0
    for idx in indices:
        if abs(lum[idx] - g_micro[idx]) < flat_thresh:
            flat_count += 1
    flat_patch_share = flat_count / n
    interstice_dark_share = c_interstice_dark / n

    return {
        "pixels": n,
        "frame_share": n / float(n_total),
        "geometry": {
            "estimated_distance_m": round(dist_m, 3),
            "mm_per_px": round(mm_per_px, 3),
            "distance_method": dist_method,
        },
        "shares": shares,
        "mean_srgb": {"space": SRGB_SPACE, **mean_srgb},
        "oklab": {
            "space": OKLAB_SPACE,
            "of_mean": {"L": mean_L, "C": mean_C, "h_deg": mean_h},
            "pixel_median": {"L": pix_med_L, "C": pix_med_C},
            "chroma_weighted_hue_deg": pix_mean_h,
        },
        "luminance_percentiles": {"space": LINEAR_SPACE, **lum_pcts},
        "multiscale_rms_contrast_mm": multiscale,
        "floor_visibility_proxy": {
            "flat_patch_share": flat_patch_share,
            "interstice_dark_share": interstice_dark_share,
            "definition": "flat_patch_share = fraction of lawn pixels with |Y - G(1.5px)| < 0.02*median_Y (higher = flatter exposed floor); interstice_dark_share = dark low-chroma soil/thatch gap fraction",
        },
    }


def compute_sky_metrics(
    w: int,
    h: int,
    rgb_bytes: bytes,
    lum: Sequence[float],
    sky_mask: bytearray,
    fov_deg: float,
) -> Dict[str, object]:
    n_total = w * h
    indices = [i for i in range(n_total) if sky_mask[i]]
    n = len(indices)
    if n == 0:
        return {
            "pixels": 0,
            "frame_share": 0.0,
            "cloud_share": None,
            "transition_share": None,
            "clear_sky_share": None,
            "cloud_top_p90": None,
            "cloud_base_p10": None,
            "cloud_top_to_base_ratio": None,
            "edge_softness_px": None,
            "edge_softness_deg": None,
            "edge_count": 0,
        }

    # Compute continuous cloudness score c in [0, 1] for every sky pixel.
    # Clear blue sky has high blue-vs-red ratio and Oklab blue chroma;
    # clouds and overcast decks have low blue chroma / neutral whiteness.
    cloudness = [0.0] * n_total
    cloud_lums: List[float] = []
    c_cloud = 0
    c_trans = 0
    c_clear = 0

    for idx in indices:
        o = idx * 3
        rb, gb, bb = rgb_bytes[o], rgb_bytes[o + 1], rgb_bytes[o + 2]
        rs, gs, bs = rb / 255.0, gb / 255.0, bb / 255.0
        rl, gl, bl = SRGB_LUT[rb], SRGB_LUT[gb], SRGB_LUT[bb]
        _, C, h_deg = linear_to_oklch(rl, gl, bl)

        # Blue-sky blueness metric: strong when b > r and hue is in sky blue [195..280].
        # Pale clear horizon sky typically has blue_excess ~0.14-0.25 and Oklab C ~0.035-0.06;
        # cloud cores & overcast decks have blue_excess <= 0.04 or C <= 0.015.
        blue_excess = max(0.0, (bs - rs) / max(bs, 1e-4))
        is_blue_hue = 195.0 <= h_deg <= 280.0
        if is_blue_hue:
            b_term = max(0.0, min(1.0, (blue_excess - 0.035) / 0.13))
            c_term = max(0.0, min(1.0, (C - 0.012) / 0.032))
            blueness = 0.55 * b_term + 0.45 * c_term
        else:
            blueness = 0.0
        c_val = max(0.0, min(1.0, 1.0 - blueness))
        cloudness[idx] = c_val

        if c_val >= 0.50:
            c_cloud += 1
            cloud_lums.append(lum[idx])
        if 0.20 <= c_val < 0.70:
            c_trans += 1
        if c_val < 0.20:
            c_clear += 1

    cloud_lums.sort()
    p90 = percentile(cloud_lums, 90)
    p10 = percentile(cloud_lums, 10)
    top_to_base = (p90 / p10) if (p90 is not None and p10 is not None and p10 > 1e-6) else None

    # Edge softness: median 10%-90% transition width (in pixels & degrees)
    # across horizontal and vertical scanlines inside the sky mask.
    widths_px: List[float] = []

    def scan_line(coords: Sequence[int]) -> None:
        state = 0  # 0=unknown, -1=clear(<=0.10), +1=cloud(>=0.90)
        trans_len = 0
        for idx in coords:
            if not sky_mask[idx]:
                state = 0
                trans_len = 0
                continue
            c_val = cloudness[idx]
            if c_val <= 0.10:
                if state == 1 and trans_len > 0:
                    widths_px.append(float(trans_len))
                state = -1
                trans_len = 0
            elif c_val >= 0.90:
                if state == -1 and trans_len > 0:
                    widths_px.append(float(trans_len))
                state = 1
                trans_len = 0
            else:
                if state != 0:
                    trans_len += 1

    # Sample every 2nd row and every 2nd column for speed & accuracy
    for y in range(0, h, 2):
        base = y * w
        scan_line(range(base, base + w))
    for x in range(0, w, 2):
        scan_line(range(x, n_total, w))

    widths_px.sort()
    med_px = percentile(widths_px, 50)
    deg_per_px = math.degrees((2.0 * math.tan(math.radians(fov_deg * 0.5))) / float(h))
    med_deg = (med_px * deg_per_px) if med_px is not None else None

    return {
        "pixels": n,
        "frame_share": n / float(n_total),
        "cloud_share": c_cloud / float(n),
        "transition_share": c_trans / float(n),
        "clear_sky_share": c_clear / float(n),
        "cloud_top_p90": p90,
        "cloud_base_p10": p10,
        "cloud_top_to_base_ratio": top_to_base,
        "edge_softness_px": med_px,
        "edge_softness_deg": med_deg,
        "edge_count": len(widths_px),
    }


def measure_image(
    path: str,
    eye_height_m: float,
    fov_deg: float,
    pitch_deg: float,
    distance_override: Optional[float],
    regions: Dict[str, Tuple[float, float, float, float]],
    max_edge: int,
) -> Dict[str, object]:
    w, h, src_size, rgb_bytes = load_image(path, max_edge)
    n = w * h
    lum = [
        rec709_luminance(
            SRGB_LUT[rgb_bytes[i * 3]],
            SRGB_LUT[rgb_bytes[i * 3 + 1]],
            SRGB_LUT[rgb_bytes[i * 3 + 2]],
        )
        for i in range(n)
    ]

    sky_mask, lawn_mask, pavement_mask, mask_sources = segment_frame(
        w, h, rgb_bytes, lum, regions
    )

    lawn = compute_lawn_metrics(
        w, h, rgb_bytes, lum, lawn_mask, eye_height_m, fov_deg, pitch_deg, distance_override
    )
    sky = compute_sky_metrics(w, h, rgb_bytes, lum, sky_mask, fov_deg)

    lawn_idx = [i for i in range(n) if lawn_mask[i]]
    pave_idx = [i for i in range(n) if pavement_mask[i]]
    light = {
        "lawn_sun_to_shade": compute_sun_shade_ratio(lum, lawn_idx),
        "pavement_sun_to_shade": compute_sun_shade_ratio(lum, pave_idx),
    }

    return {
        "image": path,
        "source_size": list(src_size),
        "working_size": [w, h],
        "camera_assumptions": {
            "eye_height_m": eye_height_m,
            "fov_deg": fov_deg,
            "pitch_deg": pitch_deg,
            "distance_override_m": distance_override,
        },
        "mask_sources": mask_sources,
        "lawn": lawn,
        "sky": sky,
        "light": light,
    }


# ---------------------------------------------------------------------------
# Summary table formatting.


def _fmt_pct(v: Optional[float]) -> str:
    return "-" if v is None else f"{v * 100.0:5.1f}%"


def _fmt_f(v: Optional[float], digits: int = 3) -> str:
    return "-" if v is None else f"{v:.{digits}f}"


def format_summary_table(results: Sequence[Dict[str, object]]) -> str:
    lines: List[str] = []
    for res in results:
        name = os.path.basename(str(res["image"]))
        w, h = res["working_size"]  # type: ignore[misc]
        lines.append(f"=== {name} ({w}x{h}) ===")

        lawn = res["lawn"]  # type: ignore[assignment]
        sky = res["sky"]  # type: ignore[assignment]
        light = res["light"]  # type: ignore[assignment]

        if lawn["pixels"] > 0:  # type: ignore[index]
            sh = lawn["shares"]  # type: ignore[index]
            ms = lawn["mean_srgb"]  # type: ignore[index]
            ok = lawn["oklab"]["of_mean"]  # type: ignore[index]
            lp = lawn["luminance_percentiles"]  # type: ignore[index]
            fp = lawn["floor_visibility_proxy"]  # type: ignore[index]
            geom = lawn["geometry"]  # type: ignore[index]
            lines.append(
                f"  LAWN ({_fmt_pct(lawn['frame_share'])} frame, d~{geom['estimated_distance_m']}m, {geom['mm_per_px']} mm/px):"
            )
            lines.append(
                f"    Shares   : live={_fmt_pct(sh['live_leaf'])}  straw={_fmt_pct(sh['straw'])}  "
                f"bleached={_fmt_pct(sh['bleached_straw'])}  shade={_fmt_pct(sh['shade'])}"
            )
            lines.append(
                f"    Colour   : mean sRGB=({ms['r']:.3f}, {ms['g']:.3f}, {ms['b']:.3f})  "
                f"Oklab h={ok['h_deg']:.1f}deg C={ok['C']:.3f} L={ok['L']:.3f}"
            )
            lines.append(
                f"    Lum pcts : p5={_fmt_f(lp['p5'])} p25={_fmt_f(lp['p25'])} "
                f"p50={_fmt_f(lp['p50'])} p75={_fmt_f(lp['p75'])} p95={_fmt_f(lp['p95'])}"
            )
            ms_rms = lawn["multiscale_rms_contrast_mm"]  # type: ignore[index]
            rms_parts = []
            for s_mm in TARGET_SCALES_MM:
                entry = ms_rms[f"{s_mm}mm"]
                val = _fmt_f(entry["rms_contrast"], 3) if entry["resolvable"] else "subpx"
                rms_parts.append(f"{s_mm}mm={val}")
            lines.append(f"    RMS(mm)  : {' '.join(rms_parts)}")
            lines.append(
                f"    Floor    : flat_patch={_fmt_pct(fp['flat_patch_share'])}  "
                f"interstice_dark={_fmt_pct(fp['interstice_dark_share'])}"
            )
        else:
            lines.append("  LAWN : no lawn pixels detected")

        if sky["pixels"] > 0:  # type: ignore[index]
            lines.append(
                f"  SKY  ({_fmt_pct(sky['frame_share'])} frame): "
                f"cloud={_fmt_pct(sky['cloud_share'])}  trans={_fmt_pct(sky['transition_share'])}  "
                f"clear={_fmt_pct(sky['clear_sky_share'])}"
            )
            lines.append(
                f"    Cloud Y  : top(p90)={_fmt_f(sky['cloud_top_p90'])}  "
                f"base(p10)={_fmt_f(sky['cloud_base_p10'])}  "
                f"p90/p10={_fmt_f(sky['cloud_top_to_base_ratio'], 2)}"
            )
            lines.append(
                f"    Edge 10-90: {_fmt_f(sky['edge_softness_px'], 1)} px / "
                f"{_fmt_f(sky['edge_softness_deg'], 2)} deg (n={sky['edge_count']})"
            )
        else:
            lines.append("  SKY  : no sky pixels detected")

        ls = light["lawn_sun_to_shade"]  # type: ignore[index]
        ps = light["pavement_sun_to_shade"]  # type: ignore[index]
        lines.append(
            f"  LIGHT: lawn sun/shade p90/p10={_fmt_f(ls['p90_p10_ratio'], 2)} "
            f"cluster={_fmt_f(ls['cluster_ratio'], 2)} | "
            f"pavement p90/p10={_fmt_f(ps['p90_p10_ratio'], 2)} "
            f"cluster={_fmt_f(ps['cluster_ratio'], 2)}"
        )
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# CLI entry point.


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Measure lawn, sky, and sunlight/shade metrics on renders or reference photos."
    )
    parser.add_argument("images", nargs="+", help="One or more PNG/JPEG image paths")
    parser.add_argument(
        "--eye-height",
        type=float,
        default=1.7,
        help="Camera eye height above ground in metres (default: 1.7)",
    )
    parser.add_argument(
        "--fov",
        type=float,
        default=60.0,
        help="Camera vertical field of view in degrees (default: 60.0)",
    )
    parser.add_argument(
        "--pitch",
        type=float,
        default=-2.0,
        help="Camera pitch in degrees, up positive (default: -2.0)",
    )
    parser.add_argument(
        "--distance",
        type=float,
        default=None,
        help="Optional override for nominal distance to lawn in metres",
    )
    parser.add_argument(
        "--region",
        action="append",
        default=[],
        help="Normalized ROI [lawn:|sky:|pavement:]x0,y0,x1,y1 in [0,1] (repeatable)",
    )
    parser.add_argument(
        "--max-edge",
        type=int,
        default=1280,
        help="Working resolution cap on longest edge; 0 = full res (default: 1280)",
    )
    parser.add_argument("--json-out", help="Optional file path to write full JSON output")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--json-only", action="store_true", help="Print JSON only")
    mode.add_argument("--table-only", action="store_true", help="Print summary table only")

    args = parser.parse_args(argv)
    regions: Dict[str, Tuple[float, float, float, float]] = {}
    for spec in args.region:
        try:
            kind, rect = parse_region_arg(spec)
        except ValueError as exc:
            parser.error(str(exc))
        regions[kind] = rect

    results = [
        measure_image(
            p,
            eye_height_m=args.eye_height,
            fov_deg=args.fov,
            pitch_deg=args.pitch,
            distance_override=args.distance,
            regions=regions,
            max_edge=args.max_edge,
        )
        for p in args.images
    ]

    payload = {"tool": "measure_lawn_sky.py", "version": 1, "results": results}
    if args.json_out:
        with open(args.json_out, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, indent=2)
            fh.write("\n")

    if args.json_only:
        print(json.dumps(payload, indent=2))
    elif args.table_only:
        print(format_summary_table(results))
    else:
        print(format_summary_table(results))
        print()
        print(json.dumps(payload, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
