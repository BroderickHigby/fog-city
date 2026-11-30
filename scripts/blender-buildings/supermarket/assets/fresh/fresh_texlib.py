#!/usr/bin/env python3
"""Procedural high-DPI (1024->512 LANCZOS-3) PBR texture & macOS CoreText
typography engine for Bay Market standalone fresh produce, bakery, and deli assets.

Zero external Python package dependencies beyond `numpy` (bundled in Blender 5.3)
and macOS CoreGraphics/CoreText via `ctypes`.
Outputs strictly 512x512 RGBA8 PNGs:
  - `*_albedo.png` (sRGB color, A=255)
  - `*_normal.png` (OpenGL tangent-space +X right, +Y up, +Z out, neutral 128,128,255)
  - `*_orm.png`    (R=AO, G=Roughness, B=Metallic, A=255)
"""

from __future__ import annotations

import ctypes
import hashlib
import math
import struct
import zlib
from pathlib import Path
from typing import Any, Sequence

import numpy as np

# ==============================================================================
# Deterministic PNG RGBA8 writer & AssetRef helper
# ==============================================================================

REPO_ROOT = Path(__file__).resolve().parents[5]


def _png_chunk(tag: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(tag + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)


def save_png_rgba8(path: Path | str, rgba_u8: np.ndarray) -> dict[str, Any]:
    """Write an `(H, W, 4)` uint8 array as a deterministic RGBA8 PNG (color type 6)."""
    arr = np.ascontiguousarray(rgba_u8, dtype=np.uint8)
    if arr.ndim != 3 or arr.shape[2] != 4:
        raise ValueError(f"Expected (H, W, 4) uint8 RGBA array, got {arr.shape}")
    h, w, _ = arr.shape
    # Prepend filter byte 0 (None) to each scanline
    raw_rows = np.empty((h, w * 4 + 1), dtype=np.uint8)
    raw_rows[:, 0] = 0
    raw_rows[:, 1:] = arr.reshape(h, w * 4)
    compressed = zlib.compress(raw_rows.tobytes(), level=6)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    png_bytes = (
        b"\x89PNG\r\n\x1a\n"
        + _png_chunk(b"IHDR", ihdr)
        + _png_chunk(b"IDAT", compressed)
        + _png_chunk(b"IEND", b"")
    )
    out = Path(path).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_bytes(png_bytes)

    pub = (REPO_ROOT / "public").resolve()
    try:
        url = "/" + out.relative_to(pub).as_posix()
    except ValueError:
        url = f"/assets/buildings/supermarket/goods/fresh/{out.name}"
    return {
        "url": url,
        "bytes": len(png_bytes),
        "sha256": hashlib.sha256(png_bytes).hexdigest(),
    }


def verify_png_rgba8(path: Path | str, expected_res: int = 512) -> tuple[int, int, int, int]:
    """Quick structural header check on a PNG file -> `(width, height, bit_depth, color_type)`."""
    raw = Path(path).read_bytes()
    if raw[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"{path}: invalid PNG signature")
    if raw[12:16] != b"IHDR":
        raise ValueError(f"{path}: missing IHDR chunk")
    w, h, bit_depth, color_type = struct.unpack(">IIBB", raw[16:26])
    if w != expected_res or h != expected_res or bit_depth != 8 or color_type != 6:
        raise ValueError(
            f"{path}: expected {expected_res}x{expected_res} RGBA8 (8, 6), "
            f"got {w}x{h} ({bit_depth}, {color_type})"
        )
    return (w, h, bit_depth, color_type)


# ==============================================================================
# True Lanczos-3 2x separable downsampling (1024x1024 -> 512x512)
# ==============================================================================

def _lanczos3_weights(t: np.ndarray) -> np.ndarray:
    a = 3.0
    out = np.zeros_like(t, dtype=np.float64)
    small = np.abs(t) < 1e-8
    valid = (np.abs(t) < a) & (~small)
    tv = t[valid]
    out[small] = 1.0
    out[valid] = (np.sin(np.pi * tv) / (np.pi * tv)) * (np.sin(np.pi * tv / a) / (np.pi * tv / a))
    return out


def lanczos3_downsample_2x(img: np.ndarray) -> np.ndarray:
    """Separable Lanczos-3 2x downsample on `(2H, 2W, C)` or `(2H, 2W)` float array."""
    squeezed = False
    if img.ndim == 2:
        img = img[:, :, None]
        squeezed = True
    h2, w2, c = img.shape
    h, w = h2 // 2, w2 // 2
    # Center of output pixel i corresponds to input coordinate 2*i + 0.5
    # Kernel support for a=3 at scale 0.5 covers +/- 6 input pixels around 2*i + 0.5
    offsets = np.arange(-5, 7, dtype=np.float64)  # 12 taps: -5..+6 relative to 2*i
    # Distance from tap (2*i + off) to center (2*i + 0.5) in output-pixel units is (off - 0.5) / 2.0
    weights = _lanczos3_weights((offsets - 0.5) * 0.5)
    weights /= weights.sum()

    # Horizontal pass
    base_x = (np.arange(w) * 2)[:, None] + offsets.astype(np.int64)[None, :]
    idx_x = np.clip(base_x, 0, w2 - 1)
    tmp = np.einsum("hwkc,k->hwc", img[:, idx_x, :], weights, optimize=True)

    # Vertical pass
    base_y = (np.arange(h) * 2)[:, None] + offsets.astype(np.int64)[None, :]
    idx_y = np.clip(base_y, 0, h2 - 1)
    out = np.einsum("hkwc,k->hwc", tmp[idx_y, :, :], weights, optimize=True)
    return out[:, :, 0] if squeezed else out


# ==============================================================================
# Fast vectorized procedural noise primitives (NumPy)
# ==============================================================================

def _hash2(ix: np.ndarray, iy: np.ndarray, seed: int) -> np.ndarray:
    s_u32 = np.uint32((seed * 1442695041 + 1013904223) & 0xFFFFFFFF)
    with np.errstate(over="ignore"):
        n = (
            (ix.astype(np.int64) & 0xFFFFFFFF).astype(np.uint32) * np.uint32(374761393)
            + (iy.astype(np.int64) & 0xFFFFFFFF).astype(np.uint32) * np.uint32(668265263)
            + s_u32
        )
        n = (n ^ (n >> np.uint32(13))) * np.uint32(1274126177)
        n = n ^ (n >> np.uint32(16))
    return (n.astype(np.float32)) * np.float32(1.0 / 4294967296.0)


def value_noise(
    u: np.ndarray,
    v: np.ndarray,
    freq_x: float,
    freq_y: float,
    seed: int = 1,
    tile: bool = False,
) -> np.ndarray:
    x = u * freq_x
    y = v * freq_y
    ix = np.floor(x).astype(np.int64)
    iy = np.floor(y).astype(np.int64)
    fx = (x - ix).astype(np.float32)
    fy = (y - iy).astype(np.float32)
    sx = fx * fx * (3.0 - 2.0 * fx)
    sy = fy * fy * (3.0 - 2.0 * fy)

    ix1 = ix + 1
    iy1 = iy + 1
    if tile:
        px = max(1, int(round(freq_x)))
        py = max(1, int(round(freq_y)))
        ix = np.mod(ix, px)
        ix1 = np.mod(ix1, px)
        iy = np.mod(iy, py)
        iy1 = np.mod(iy1, py)

    v00 = _hash2(ix, iy, seed)
    v10 = _hash2(ix1, iy, seed)
    v01 = _hash2(ix, iy1, seed)
    v11 = _hash2(ix1, iy1, seed)
    return (v00 * (1.0 - sx) + v10 * sx) * (1.0 - sy) + (v01 * (1.0 - sx) + v11 * sx) * sy


def fbm2d(
    u: np.ndarray,
    v: np.ndarray,
    freq_x: float,
    freq_y: float,
    octaves: int = 4,
    lacunarity: float = 2.0,
    gain: float = 0.5,
    seed: int = 1,
    tile: bool = False,
) -> np.ndarray:
    total = np.zeros_like(u, dtype=np.float32)
    amp = 1.0
    norm = 0.0
    fx, fy = float(freq_x), float(freq_y)
    for o in range(octaves):
        total += amp * value_noise(u, v, fx, fy, seed=seed + o * 97, tile=tile)
        norm += amp
        amp *= gain
        fx *= lacunarity
        fy *= lacunarity
    return total / max(norm, 1e-6)


def worley2d(
    u: np.ndarray,
    v: np.ndarray,
    freq_x: float,
    freq_y: float,
    seed: int = 7,
    jitter: float = 0.85,
    tile: bool = False,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Return `(f1, f2, cell_id)` Worley cellular distances in `[0, ~1.4]`."""
    x = u * freq_x
    y = v * freq_y
    ix = np.floor(x).astype(np.int64)
    iy = np.floor(y).astype(np.int64)
    fx = (x - ix).astype(np.float32)
    fy = (y - iy).astype(np.float32)

    f1 = np.full_like(fx, 10.0, dtype=np.float32)
    f2 = np.full_like(fx, 10.0, dtype=np.float32)
    cid = np.zeros_like(fx, dtype=np.float32)

    px = max(1, int(round(freq_x)))
    py = max(1, int(round(freq_y)))

    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            cx = ix + dx
            cy = iy + dy
            if tile:
                cx_h = np.mod(cx, px)
                cy_h = np.mod(cy, py)
            else:
                cx_h, cy_h = cx, cy
            ox = 0.5 + (_hash2(cx_h, cy_h, seed) - 0.5) * jitter
            oy = 0.5 + (_hash2(cx_h, cy_h, seed + 313) - 0.5) * jitter
            rx = (dx + ox) - fx
            ry = (dy + oy) - fy
            d = np.sqrt(rx * rx + ry * ry)
            closer1 = d < f1
            between = (~closer1) & (d < f2)
            f2 = np.where(closer1, f1, np.where(between, d, f2))
            f1 = np.where(closer1, d, f1)
            cid = np.where(closer1, _hash2(cx_h, cy_h, seed + 701), cid)
    return f1, f2, cid


def smoothstep(edge0: Any, edge1: Any, x: np.ndarray) -> np.ndarray:
    t = np.clip((x - edge0) / np.maximum(edge1 - edge0, 1e-6), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def box_blur(arr: np.ndarray, radius: int = 1) -> np.ndarray:
    """Fast separable box blur on 2D float array."""
    if radius <= 0:
        return arr
    out = arr.astype(np.float32)
    k = 2 * radius + 1
    for axis in (0, 1):
        pad = np.pad(out, ((radius, radius), (0, 0)) if axis == 0 else ((0, 0), (radius, radius)), mode="edge")
        cs = np.cumsum(pad, axis=axis)
        if axis == 0:
            shifted = np.vstack([np.zeros((1, out.shape[1]), dtype=np.float32), cs[:-k, :]])
            out = (cs[k - 1:, :] - shifted) / float(k)
        else:
            shifted = np.hstack([np.zeros((out.shape[0], 1), dtype=np.float32), cs[:, :-k]])
            out = (cs[:, k - 1:] - shifted) / float(k)
    return out


def height_to_normal(height: np.ndarray, strength: float = 3.0) -> np.ndarray:
    """Convert 2D heightfield `height[y_down, x_right]` into OpenGL tangent-space normal `(H, W, 3)` in `[-1, 1]`.

    Matches `draw.wgsl:2415` (`along * bump.x - across * bump.y`, where `along=+X right`, `-across=+Y up`).
    """
    h = np.pad(height.astype(np.float32), 1, mode="edge")
    # 3x3 Sobel filter
    dh_dx = (
        (h[:-2, 2:] + 2.0 * h[1:-1, 2:] + h[2:, 2:])
        - (h[:-2, :-2] + 2.0 * h[1:-1, :-2] + h[2:, :-2])
    ) * 0.125
    dh_dy_down = (
        (h[2:, :-2] + 2.0 * h[2:, 1:-1] + h[2:, 2:])
        - (h[:-2, :-2] + 2.0 * h[:-2, 1:-1] + h[:-2, 2:])
    ) * 0.125

    nx = -dh_dx * strength
    ny = dh_dy_down * strength
    nz = np.ones_like(nx, dtype=np.float32)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-12)
    return np.stack([nx * inv_len, ny * inv_len, nz * inv_len], axis=-1)


# ==============================================================================
# Native macOS CoreText + CoreGraphics anti-aliased typography rasterizer
# ==============================================================================

class _CGFloat(ctypes.c_double):
    pass


class _CGPoint(ctypes.Structure):
    _fields_ = [("x", ctypes.c_double), ("y", ctypes.c_double)]


class _CGRect(ctypes.Structure):
    _fields_ = [
        ("x", ctypes.c_double),
        ("y", ctypes.c_double),
        ("w", ctypes.c_double),
        ("h", ctypes.c_double),
    ]


class _CoreTextEngine:
    def __init__(self) -> None:
        self.cf = ctypes.CDLL("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
        self.cg = ctypes.CDLL("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics")
        self.ct = ctypes.CDLL("/System/Library/Frameworks/CoreText.framework/CoreText")

        vp = ctypes.c_void_p
        sz = ctypes.c_size_t
        u32 = ctypes.c_uint32
        f64 = ctypes.c_double

        self.cf.CFStringCreateWithCString.argtypes = [vp, ctypes.c_char_p, u32]
        self.cf.CFStringCreateWithCString.restype = vp
        self.cf.CFDictionaryCreate.argtypes = [vp, ctypes.POINTER(vp), ctypes.POINTER(vp), ctypes.c_long, vp, vp]
        self.cf.CFDictionaryCreate.restype = vp
        self.cf.CFAttributedStringCreate.argtypes = [vp, vp, vp]
        self.cf.CFAttributedStringCreate.restype = vp
        self.cf.CFRelease.argtypes = [vp]
        self.cf.CFRelease.restype = None

        self.cg.CGColorSpaceCreateDeviceRGB.argtypes = []
        self.cg.CGColorSpaceCreateDeviceRGB.restype = vp
        self.cg.CGColorSpaceRelease.argtypes = [vp]
        self.cg.CGColorSpaceRelease.restype = None
        self.cg.CGColorCreate.argtypes = [vp, ctypes.POINTER(f64)]
        self.cg.CGColorCreate.restype = vp
        self.cg.CGColorRelease.argtypes = [vp]
        self.cg.CGColorRelease.restype = None

        self.cg.CGBitmapContextCreate.argtypes = [vp, sz, sz, sz, sz, vp, u32]
        self.cg.CGBitmapContextCreate.restype = vp
        self.cg.CGContextRelease.argtypes = [vp]
        self.cg.CGContextRelease.restype = None
        self.cg.CGContextSetAllowsAntialiasing.argtypes = [vp, ctypes.c_bool]
        self.cg.CGContextSetShouldAntialias.argtypes = [vp, ctypes.c_bool]
        self.cg.CGContextSetAllowsFontSmoothing.argtypes = [vp, ctypes.c_bool]
        self.cg.CGContextSetTextPosition.argtypes = [vp, f64, f64]
        self.cg.CGContextSetRGBFillColor.argtypes = [vp, f64, f64, f64, f64]
        self.cg.CGContextFillRect.argtypes = [vp, _CGRect]

        self.ct.CTFontCreateWithName.argtypes = [vp, f64, vp]
        self.ct.CTFontCreateWithName.restype = vp
        self.ct.CTLineCreateWithAttributedString.argtypes = [vp]
        self.ct.CTLineCreateWithAttributedString.restype = vp
        self.ct.CTLineGetTypographicBounds.argtypes = [
            vp,
            ctypes.POINTER(f64),
            ctypes.POINTER(f64),
            ctypes.POINTER(f64),
        ]
        self.ct.CTLineGetTypographicBounds.restype = f64
        self.ct.CTLineDraw.argtypes = [vp, vp]
        self.ct.CTLineDraw.restype = None

        # Lookup CoreText attribute keys and CF dictionary callbacks
        self.kCTFontAttributeName = vp.in_dll(self.ct, "kCTFontAttributeName")
        self.kCTForegroundColorAttributeName = vp.in_dll(self.ct, "kCTForegroundColorAttributeName")
        self.kCFTypeDictionaryKeyCallBacks = ctypes.addressof(
            ctypes.c_byte.in_dll(self.cf, "kCFTypeDictionaryKeyCallBacks")
        )
        self.kCFTypeDictionaryValueCallBacks = ctypes.addressof(
            ctypes.c_byte.in_dll(self.cf, "kCFTypeDictionaryValueCallBacks")
        )

    def _cfstr(self, s: str) -> ctypes.c_void_p:
        return self.cf.CFStringCreateWithCString(None, s.encode("utf-8"), 0x08000100)  # UTF8

    def render_lines(
        self,
        width: int,
        height: int,
        lines: Sequence[tuple[str, str, float, float, tuple[float, float, float]]],
        max_width_frac: float = 0.80,
    ) -> np.ndarray:
        """Render multiple centered lines of anti-aliased text into `(height, width, 4)` float32 RGBA (top-down).

        Each entry in `lines` is `(text, font_ps_name, font_size_px, y_top_frac, (r, g, b))`.
        Automatically scales down any line whose measured typographic width exceeds `width * max_width_frac`.
        """
        buf = np.zeros((height, width, 4), dtype=np.uint8)
        cs = self.cg.CGColorSpaceCreateDeviceRGB()
        # kCGImageAlphaPremultipliedLast = 1, kCGBitmapByteOrder32Big = (4 << 12) -> standard RGBA bytes
        ctx = self.cg.CGBitmapContextCreate(
            buf.ctypes.data,
            width,
            height,
            8,
            width * 4,
            cs,
            1 | (4 << 12),
        )
        self.cg.CGContextSetAllowsAntialiasing(ctx, True)
        self.cg.CGContextSetShouldAntialias(ctx, True)
        self.cg.CGContextSetAllowsFontSmoothing(ctx, True)

        max_w = width * float(max_width_frac)

        for text, font_name, font_size, y_top_frac, rgb in lines:
            def _make_line(sz_px: float):
                cf_fn = self._cfstr(font_name)
                ct_f = self.ct.CTFontCreateWithName(cf_fn, float(sz_px), None)
                self.cf.CFRelease(cf_fn)
                rgba_a = (ctypes.c_double * 4)(float(rgb[0]), float(rgb[1]), float(rgb[2]), 1.0)
                cg_c = self.cg.CGColorCreate(cs, rgba_a)
                ks = (ctypes.c_void_p * 2)(
                    self.kCTFontAttributeName.value,
                    self.kCTForegroundColorAttributeName.value,
                )
                vs = (ctypes.c_void_p * 2)(ct_f, cg_c)
                at = self.cf.CFDictionaryCreate(
                    None, ks, vs, 2,
                    self.kCFTypeDictionaryKeyCallBacks,
                    self.kCFTypeDictionaryValueCallBacks,
                )
                cf_t = self._cfstr(text)
                astr = self.cf.CFAttributedStringCreate(None, cf_t, at)
                ln = self.ct.CTLineCreateWithAttributedString(astr)
                asc = ctypes.c_double(0.0)
                desc = ctypes.c_double(0.0)
                lead = ctypes.c_double(0.0)
                lw = self.ct.CTLineGetTypographicBounds(ln, ctypes.byref(asc), ctypes.byref(desc), ctypes.byref(lead))
                self.cf.CFRelease(astr)
                self.cf.CFRelease(cf_t)
                self.cf.CFRelease(at)
                self.cg.CGColorRelease(cg_c)
                self.cf.CFRelease(ct_f)
                return ln, lw, asc.value, desc.value

            ct_line, line_w, asc_v, desc_v = _make_line(font_size)
            if line_w > max_w and line_w > 1.0:
                self.cf.CFRelease(ct_line)
                fitted_sz = font_size * (max_w / line_w)
                ct_line, line_w, asc_v, desc_v = _make_line(fitted_sz)

            # CoreGraphics origin is bottom-left; convert y_top_frac (0=top, 1=bottom) to CG baseline y
            center_y_cg = height * (1.0 - float(y_top_frac))
            baseline_y = center_y_cg - (asc_v - desc_v) * 0.5
            start_x = (width - line_w) * 0.5
            self.cg.CGContextSetTextPosition(ctx, start_x, baseline_y)
            self.ct.CTLineDraw(ct_line, ctx)
            self.cf.CFRelease(ct_line)

        self.cg.CGContextRelease(ctx)
        self.cg.CGColorSpaceRelease(cs)

        out = buf.astype(np.float32) / 255.0
        # Un-premultiply RGB where alpha > 0
        alpha = out[:, :, 3:4]
        safe_a = np.maximum(alpha, 1e-5)
        out[:, :, :3] = np.where(alpha > 1e-5, np.clip(out[:, :, :3] / safe_a, 0.0, 1.0), 0.0)
        return out


_CT_ENGINE: _CoreTextEngine | None = None


def get_coretext() -> _CoreTextEngine:
    global _CT_ENGINE
    if _CT_ENGINE is None:
        _CT_ENGINE = _CoreTextEngine()
    return _CT_ENGINE


# ==============================================================================
# 1024x1024 Atlas Canvas -> 512x512 RGBA8 PBR Map Set
# ==============================================================================

class AtlasCanvas:
    """Author a 1024x1024 PBR atlas, then LANCZOS-3 downsample to 512x512 RGBA8 PNGs.

    Atlas coordinates use normalized top-down `(u0, v0_top, u1, v1_top)` in `[0, 1]`,
    matching glTF `TEXCOORD_0` and PNG row order (`v_top=0` is top row).
    """

    def __init__(self, hi_res: int = 1024, out_res: int = 512) -> None:
        self.hi = int(hi_res)
        self.out = int(out_res)
        self.albedo = np.full((self.hi, self.hi, 3), 0.5, dtype=np.float32)
        self.normal = np.zeros((self.hi, self.hi, 3), dtype=np.float32)
        self.normal[:, :, 2] = 1.0
        self.ao = np.ones((self.hi, self.hi), dtype=np.float32)
        self.rough = np.full((self.hi, self.hi), 0.55, dtype=np.float32)
        self.metal = np.zeros((self.hi, self.hi), dtype=np.float32)

    def _rect_px(self, rect: tuple[float, float, float, float]) -> tuple[int, int, int, int]:
        u0, v0, u1, v1 = rect
        x0 = max(0, min(self.hi, int(round(u0 * self.hi))))
        y0 = max(0, min(self.hi, int(round(v0 * self.hi))))
        x1 = max(x0 + 1, min(self.hi, int(round(u1 * self.hi))))
        y1 = max(y0 + 1, min(self.hi, int(round(v1 * self.hi))))
        return x0, y0, x1, y1

    def uv_grid(self, rect: tuple[float, float, float, float]) -> tuple[np.ndarray, np.ndarray, tuple[int, int, int, int]]:
        x0, y0, x1, y1 = self._rect_px(rect)
        w = x1 - x0
        h = y1 - y0
        u = np.linspace(0.0, 1.0, w, endpoint=False, dtype=np.float32)[None, :].repeat(h, axis=0)
        v = np.linspace(0.0, 1.0, h, endpoint=False, dtype=np.float32)[:, None].repeat(w, axis=1)
        return u, v, (x0, y0, x1, y1)

    def write_region(
        self,
        box: tuple[int, int, int, int],
        albedo: np.ndarray,
        height: np.ndarray | None = None,
        normal_strength: float = 3.0,
        normal: np.ndarray | None = None,
        ao: np.ndarray | None = None,
        rough: np.ndarray | None = None,
        metal: np.ndarray | None = None,
        pad_px: int = 4,
    ) -> None:
        x0, y0, x1, y1 = box
        h, w = y1 - y0, x1 - x0
        alb = np.clip(albedo.astype(np.float32), 0.0, 1.0)
        if normal is not None:
            nrm = normal.astype(np.float32)
        elif height is not None:
            nrm = height_to_normal(height, strength=normal_strength)
        else:
            nrm = np.zeros((h, w, 3), dtype=np.float32)
            nrm[:, :, 2] = 1.0
        ao_a = np.clip(ao.astype(np.float32), 0.0, 1.0) if ao is not None else np.ones((h, w), dtype=np.float32)
        rg_a = np.clip(rough.astype(np.float32), 0.04, 1.0) if rough is not None else np.full((h, w), 0.55, dtype=np.float32)
        mt_a = np.clip(metal.astype(np.float32), 0.0, 1.0) if metal is not None else np.zeros((h, w), dtype=np.float32)

        self.albedo[y0:y1, x0:x1] = alb
        self.normal[y0:y1, x0:x1] = nrm
        self.ao[y0:y1, x0:x1] = ao_a
        self.rough[y0:y1, x0:x1] = rg_a
        self.metal[y0:y1, x0:x1] = mt_a

        # Edge-bleed padding inside the region's outer gutter if requested
        if pad_px > 0:
            p = pad_px
            for arr in (self.albedo, self.normal, self.ao, self.rough, self.metal):
                if y0 >= p:
                    arr[y0 - p:y0, x0:x1] = arr[y0:y0 + 1, x0:x1]
                if y1 + p <= self.hi:
                    arr[y1:y1 + p, x0:x1] = arr[y1 - 1:y1, x0:x1]
                if x0 >= p:
                    arr[y0:y1, x0 - p:x0] = arr[y0:y1, x0:x0 + 1]
                if x1 + p <= self.hi:
                    arr[y0:y1, x1:x1 + p] = arr[y0:y1, x1 - 1:x1]

    def export_pbr_set(self, out_dir: Path, stem: str) -> dict[str, Any]:
        """Downsample 1024->512 with Lanczos-3 and save `albedo`, `normal`, `orm` RGBA8 PNGs."""
        out_dir = Path(out_dir).resolve()
        out_dir.mkdir(parents=True, exist_ok=True)

        if self.hi == self.out * 2:
            alb_512 = np.clip(lanczos3_downsample_2x(self.albedo), 0.0, 1.0)
            nrm_512 = lanczos3_downsample_2x(self.normal)
            n_len = np.sqrt(np.sum(nrm_512 * nrm_512, axis=-1, keepdims=True) + 1e-12)
            nrm_512 = nrm_512 / n_len
            ao_512 = np.clip(lanczos3_downsample_2x(self.ao), 0.0, 1.0)
            rg_512 = np.clip(lanczos3_downsample_2x(self.rough), 0.04, 1.0)
            mt_512 = np.clip(lanczos3_downsample_2x(self.metal), 0.0, 1.0)
        else:
            alb_512 = np.clip(self.albedo, 0.0, 1.0)
            nrm_512 = self.normal
            ao_512 = np.clip(self.ao, 0.0, 1.0)
            rg_512 = np.clip(self.rough, 0.04, 1.0)
            mt_512 = np.clip(self.metal, 0.0, 1.0)

        ones = np.full((self.out, self.out, 1), 255, dtype=np.uint8)
        alb_u8 = np.concatenate([np.round(alb_512 * 255.0).astype(np.uint8), ones], axis=-1)
        nrm_u8 = np.concatenate(
            [np.round(np.clip(nrm_512 * 0.5 + 0.5, 0.0, 1.0) * 255.0).astype(np.uint8), ones],
            axis=-1,
        )
        orm_u8 = np.stack(
            [
                np.round(ao_512 * 255.0).astype(np.uint8),
                np.round(rg_512 * 255.0).astype(np.uint8),
                np.round(mt_512 * 255.0).astype(np.uint8),
                np.full((self.out, self.out), 255, dtype=np.uint8),
            ],
            axis=-1,
        )

        alb_ref = save_png_rgba8(out_dir / f"{stem}_albedo.png", alb_u8)
        nrm_ref = save_png_rgba8(out_dir / f"{stem}_normal.png", nrm_u8)
        orm_ref = save_png_rgba8(out_dir / f"{stem}_orm.png", orm_u8)
        verify_png_rgba8(out_dir / f"{stem}_albedo.png", self.out)
        verify_png_rgba8(out_dir / f"{stem}_normal.png", self.out)
        verify_png_rgba8(out_dir / f"{stem}_orm.png", self.out)
        return {"albedo": alb_ref, "normal": nrm_ref, "orm": orm_ref}


# ==============================================================================
# Reusable Procedural Material Painters (Organic, Photographic, Tactile!)
# ==============================================================================

def _mix3(c0: Sequence[float], c1: Sequence[float], t: np.ndarray) -> np.ndarray:
    tt = np.clip(t, 0.0, 1.0)[:, :, None]
    a = np.array(c0, dtype=np.float32)[None, None, :]
    b = np.array(c1, dtype=np.float32)[None, None, :]
    return a * (1.0 - tt) + b * tt


def paint_cedar_wood(canvas: AtlasCanvas, rect: tuple[float, float, float, float], seed: int = 11) -> None:
    """Weathered warm cedar produce crate planks with woodgrain fibers, rings, knots & plank joints."""
    u, v, box = canvas.uv_grid(rect)
    # 3 horizontal plank bands with subtle per-plank tone shift & crisp groove seams
    plank_id = np.floor(v * 3.0)
    pv = np.mod(v * 3.0, 1.0)
    plank_shift = ((plank_id * 0.37 + (seed % 7) * 0.13) % 1.0)

    warp = fbm2d(u + plank_shift, v, 3.0, 6.0, octaves=4, seed=seed) * 0.18
    rings = np.sin((v * 26.0 + warp * 14.0 + plank_id * 2.1) * np.pi) * 0.5 + 0.5
    fine_grain = fbm2d(u, v, 10.0, 95.0, octaves=4, seed=seed + 19)
    micro = fbm2d(u, v, 40.0, 180.0, octaves=2, seed=seed + 37)

    # Occasional weathered knots
    kx = (u - 0.28) * 1.0
    ky = (pv - 0.52) * 3.2
    knot1 = np.exp(-((kx * 8.5) ** 2 + (ky * 6.5) ** 2))
    kx2 = (u - 0.76) * 1.0
    ky2 = (pv - 0.38) * 3.2
    knot2 = np.exp(-((kx2 * 9.5) ** 2 + (ky2 * 7.0) ** 2))
    knot = np.clip(knot1 * (plank_id == 0) + knot2 * (plank_id == 2), 0.0, 1.0)

    # Subtle weathered silver-tan wear along plank edges
    edge_dist = np.minimum(pv, 1.0 - pv)
    seam = 1.0 - smoothstep(0.0, 0.032, edge_dist)
    weather = fbm2d(u, v, 6.0, 12.0, octaves=3, seed=seed + 53) * (1.0 - smoothstep(0.0, 0.22, edge_dist))

    grain_val = np.clip(rings * 0.45 + fine_grain * 0.40 + micro * 0.15, 0.0, 1.0)
    # Warm sunlit honey-cedar tones matching target-05 produce bins (#9B6334 -> #CE955D)
    albedo = _mix3((0.56, 0.36, 0.19), (0.80, 0.58, 0.36), grain_val)
    # Per-plank warmth modulation
    tone = (0.93 + 0.12 * ((plank_id == 1).astype(np.float32) * 0.6 + (plank_id == 2).astype(np.float32) * 0.35))[:, :, None]
    albedo = np.clip(albedo * tone, 0.0, 1.0)
    # Subtle natural pale cedar fibers
    albedo = albedo * (1.0 - weather[:, :, None] * 0.18) + np.array([0.74, 0.62, 0.48], dtype=np.float32) * (weather[:, :, None] * 0.18)
    # Darken knots & plank grooves
    albedo = albedo * (1.0 - knot[:, :, None] * 0.48) * (1.0 - seam[:, :, None] * 0.58)

    height = fine_grain * 0.45 + rings * 0.25 + micro * 0.15 - seam * 0.90 - knot * 0.28
    ao = np.clip(0.96 - seam * 0.48 - knot * 0.20 - (1.0 - fine_grain) * 0.08, 0.40, 1.0)
    rough = np.clip(0.64 + (1.0 - rings) * 0.12 + weather * 0.08 + seam * 0.12, 0.54, 0.88)
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=3.4, ao=ao, rough=rough, metal=metal)


def paint_chalkboard_tag(
    canvas: AtlasCanvas,
    rect: tuple[float, float, float, float],
    line1: str,
    line2: str,
    price_line: str,
    accent_rgb: tuple[float, float, float] = (0.98, 0.97, 0.93),
    seed: int = 23,
) -> None:
    """Slate chalkboard price sign framed by real 3D cedar wood molding: deep matte slate with
    subtle chalk dust and crisp bright hand-lettered white chalk typography matching target-05."""
    u, v, box = canvas.uv_grid(rect)
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0

    # Deep matte slate grain & gentle wiped chalk-dust cloud
    slate_grain = fbm2d(u, v, 14.0, 14.0, octaves=4, seed=seed)
    smudge = fbm2d(u, v, 3.5, 4.5, octaves=3, seed=seed + 17)
    smudge = smoothstep(0.38, 0.84, smudge) * 0.12

    albedo = _mix3((0.10, 0.11, 0.13), (0.16, 0.18, 0.20), slate_grain)
    albedo = np.clip(albedo + smudge[:, :, None] * np.array([0.82, 0.84, 0.82], dtype=np.float32), 0.0, 1.0)

    # Subtle hand-drawn chalk underline rule above price (outer border is real 3D cedar wood frame!)
    chalk_noise = 0.72 + 0.28 * fbm2d(u, v, 55.0, 55.0, octaves=2, seed=seed + 41)
    rule = (
        (1.0 - smoothstep(0.008, 0.018, np.abs(v - 0.60)))
        * smoothstep(0.14, 0.20, u)
        * (1.0 - smoothstep(0.80, 0.86, u))
        * 0.52
        * chalk_noise
    )
    frame_m = np.clip(rule, 0.0, 1.0)
    frame_col = np.array([0.92, 0.91, 0.86], dtype=np.float32)[None, None, :]
    albedo = albedo * (1.0 - frame_m[:, :, None]) + frame_col * frame_m[:, :, None]

    # Render crisp bright hand-lettered white chalk typography (target-05 style!)
    ct = get_coretext()
    f_small = max(18.0, h * 0.185)
    f_mid = max(22.0, h * 0.225)
    f_price = max(26.0, h * 0.295)

    text_rgba = ct.render_lines(
        w,
        h,
        [
            (line1, "ChalkboardSE-Regular", f_small, 0.21, (0.95, 0.95, 0.92)),
            (line2, "ChalkboardSE-Bold", f_mid, 0.44, (0.99, 0.98, 0.95)),
            (price_line, "ChalkboardSE-Bold", f_price, 0.79, accent_rgb),
        ],
        max_width_frac=0.84,
    )
    chalk_alpha = np.clip(text_rgba[:, :, 3] * (0.86 + 0.14 * chalk_noise), 0.0, 1.0)
    albedo = albedo * (1.0 - chalk_alpha[:, :, None]) + text_rgba[:, :, :3] * chalk_alpha[:, :, None]

    height = slate_grain * 0.30 + (chalk_alpha + frame_m) * 0.16
    ao = np.clip(0.95 - (1.0 - slate_grain) * 0.08, 0.78, 1.0)
    rough = np.clip(0.82 + (chalk_alpha + frame_m) * 0.12 + smudge * 0.12, 0.76, 0.96)
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=1.8, ao=ao, rough=rough, metal=metal)


def paint_metal_patch(
    canvas: AtlasCanvas,
    rect: tuple[float, float, float, float],
    base_rgb: tuple[float, float, float] = (0.76, 0.78, 0.80),
    rough_base: float = 0.28,
    metal_val: float = 0.92,
    brushed: bool = True,
    seed: int = 31,
) -> None:
    """Silky brushed stainless steel or dark powder-coated clip metal (zero grainy sparkle)."""
    u, v, box = canvas.uv_grid(rect)
    if brushed:
        streak = fbm2d(u, v, 3.0, 90.0, octaves=3, seed=seed)
        broad = fbm2d(u, v, 3.0, 3.0, octaves=2, seed=seed + 7)
        albedo = np.array(base_rgb, dtype=np.float32)[None, None, :] * (0.93 + 0.10 * streak[:, :, None])
        height = streak * 0.16 + broad * 0.08
        rough = np.clip(rough_base + (0.5 - streak) * 0.08 + (broad - 0.5) * 0.05, 0.20, 0.48)
        nstr = 0.55
    else:
        n = fbm2d(u, v, 18.0, 18.0, octaves=3, seed=seed)
        albedo = np.array(base_rgb, dtype=np.float32)[None, None, :] * (0.90 + 0.14 * n[:, :, None])
        height = n * 0.16
        rough = np.clip(rough_base + (n - 0.5) * 0.08, 0.18, 0.60)
        nstr = 1.0
    ao = np.full_like(rough, 0.96)
    metal = np.full_like(rough, metal_val, dtype=np.float32)
    canvas.write_region(box, albedo, height=height, normal_strength=nstr, ao=ao, rough=rough, metal=metal)


def paint_honeycrisp_apple(
    canvas: AtlasCanvas,
    rect: tuple[float, float, float, float],
    blush_bias: float = 0.66,
    seed: int = 41,
) -> None:
    """Vivid Honeycrisp apple skin matching target-05: bright golden-yellow base heavily blushed with
    vibrant coral-crimson streaks (NOT muddy brown!), lenticel dots, and glossy waxed clearcoat ORM (G=28..42, rough 0.11..0.17!)."""
    u, v, box = canvas.uv_grid(rect)
    stripe_warp = fbm2d(u, v, 5.0, 4.0, octaves=3, seed=seed, tile=True) * 0.08
    fine_stripes = fbm2d(u + stripe_warp, v, 36.0, 5.0, octaves=4, seed=seed + 13, tile=True)
    broad_blush = fbm2d(u, v, 2.0, 2.0, octaves=3, seed=seed + 29, tile=True)
    sun_cheek = 0.5 + 0.5 * np.cos((u - 0.35) * 2.0 * np.pi)
    lat_blush = smoothstep(0.06, 0.24, v) * (1.0 - smoothstep(0.76, 0.96, v))
    blush_signal = (
        fine_stripes * 0.34
        + broad_blush * 0.36
        + sun_cheek * 0.30
    ) * (0.45 + 0.55 * lat_blush)

    red_cover = smoothstep(0.46 - blush_bias * 0.30, 0.72 - blush_bias * 0.22, blush_signal)
    deep_cover = smoothstep(0.62 - blush_bias * 0.16, 0.90 - blush_bias * 0.10, blush_signal)

    # Luminous sunlit Honeycrisp yellow-gold & crisp vibrant coral-crimson (matching target-05!)
    gold_base = _mix3((0.95, 0.83, 0.38), (0.86, 0.80, 0.30), fbm2d(u, v, 7.0, 7.0, octaves=3, seed=seed + 3, tile=True))
    coral_red = _mix3((0.88, 0.22, 0.13), (0.76, 0.12, 0.10), fine_stripes)
    deep_crimson = _mix3((0.62, 0.07, 0.07), (0.48, 0.05, 0.06), broad_blush)

    albedo = gold_base * (1.0 - red_cover[:, :, None]) + coral_red * red_cover[:, :, None]
    albedo = albedo * (1.0 - deep_cover[:, :, None] * 0.55) + deep_crimson * (deep_cover[:, :, None] * 0.55)

    # Crisp Honeycrisp golden-yellow vertical streak highlights through the scarlet blush
    streak_hl = smoothstep(0.56, 0.84, fine_stripes) * red_cover * 0.22
    albedo = albedo * (1.0 - streak_hl[:, :, None]) + np.array([0.97, 0.78, 0.34], dtype=np.float32) * streak_hl[:, :, None]

    # Pale creamy lenticel pores
    f1, _, cid = worley2d(u, v, 52.0, 44.0, seed=seed + 51, tile=True)
    lenticels = (1.0 - smoothstep(0.04, 0.12, f1)) * (cid > 0.35).astype(np.float32) * 0.34
    albedo = albedo * (1.0 - lenticels[:, :, None]) + np.array([0.96, 0.90, 0.68], dtype=np.float32) * lenticels[:, :, None]

    # Tight natural golden-olive russeting strictly inside stem basin (v < 0.09) and calyx (v > 0.91)
    russet_noise = fbm2d(u, v, 14.0, 14.0, octaves=3, seed=seed + 71, tile=True)
    stem_russet = 1.0 - smoothstep(0.02, 0.09 + russet_noise * 0.03, v)
    calyx_russet = smoothstep(0.90 - russet_noise * 0.03, 0.97, v)
    russet = np.clip(stem_russet + calyx_russet, 0.0, 1.0)
    russet_col = _mix3((0.46, 0.38, 0.18), (0.32, 0.24, 0.12), russet_noise)
    albedo = albedo * (1.0 - russet[:, :, None] * 0.78) + russet_col * (russet[:, :, None] * 0.78)

    micro = fbm2d(u, v, 20.0, 20.0, octaves=3, seed=seed + 83, tile=True)
    height = micro * 0.16 - lenticels * 0.08 + russet * 0.18
    ao = np.clip(1.0 - stem_russet * 0.28 - calyx_russet * 0.24, 0.68, 1.0)
    # Glossy waxed clearcoat finish matching target-05 (orm.g ~28..42 => rough 0.11..0.17!)
    rough = np.clip(0.115 + micro * 0.052 + russet * 0.38, 0.11, 0.62)
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=1.3, ao=ao, rough=rough, metal=metal)


def paint_stem_and_leaf(canvas: AtlasCanvas, rect: tuple[float, float, float, float], seed: int = 51) -> None:
    """Split patch: left half = fibrous brown woody stem, right half = veined crisp green orchard leaf."""
    u, v, box = canvas.uv_grid(rect)
    is_leaf = u >= 0.45
    # Woody stem (u in 0..0.45)
    su = np.clip(u / 0.45, 0.0, 1.0)
    bark = fbm2d(su, v, 16.0, 6.0, octaves=3, seed=seed)
    stem_alb = _mix3((0.20, 0.13, 0.07), (0.38, 0.25, 0.14), bark)
    stem_h = bark * 0.65
    stem_r = 0.78 + bark * 0.12

    # Veined leaf (u in 0.45..1.0)
    lu = np.clip((u - 0.45) / 0.55, 0.0, 1.0)
    cx = np.abs(lu - 0.5) * 2.0
    midrib = 1.0 - smoothstep(0.0, 0.075, cx)
    # Angled herringbone lateral veins
    vein_phase = (v * 11.0 - cx * 4.5)
    veins = (1.0 - smoothstep(0.0, 0.14, np.abs(np.mod(vein_phase + 0.5, 1.0) - 0.5))) * (1.0 - smoothstep(0.0, 0.92, cx))
    leaf_var = fbm2d(lu, v, 8.0, 8.0, octaves=3, seed=seed + 11)
    leaf_alb = _mix3((0.16, 0.38, 0.11), (0.31, 0.56, 0.16), leaf_var)
    vein_col = np.array([0.48, 0.68, 0.24], dtype=np.float32)[None, None, :]
    v_mask = np.clip(midrib * 0.85 + veins * 0.45, 0.0, 1.0)
    leaf_alb = leaf_alb * (1.0 - v_mask[:, :, None]) + vein_col * v_mask[:, :, None]
    leaf_h = midrib * 0.55 + veins * 0.28 + leaf_var * 0.15
    leaf_r = 0.36 + leaf_var * 0.14 + v_mask * 0.10

    albedo = np.where(is_leaf[:, :, None], leaf_alb, stem_alb)
    height = np.where(is_leaf, leaf_h, stem_h)
    rough = np.where(is_leaf, leaf_r, stem_r)
    ao = np.where(is_leaf, 0.94 - (1.0 - leaf_var) * 0.10, 0.85 - (1.0 - bark) * 0.15)
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=3.2, ao=ao, rough=rough, metal=metal)


def paint_citrus_peel(
    canvas: AtlasCanvas,
    rect: tuple[float, float, float, float],
    kind: str = "orange",
    seed: int = 61,
) -> None:
    """Dimpled citrus rind (navel orange or Meyer lemon) with unmistakable oil-gland pores & calyx halo."""
    u, v, box = canvas.uv_grid(rect)
    macro = fbm2d(u, v, 6.0, 6.0, octaves=3, seed=seed, tile=True)
    # Multi-scale oil-gland pores (dense Worley pits)
    pore_freq = 56.0 if kind == "orange" else 64.0
    f1, _, cid = worley2d(u, v, pore_freq, pore_freq * 0.85, seed=seed + 19, jitter=0.82, tile=True)
    pores = 1.0 - smoothstep(0.08, 0.34, f1)
    f1_sub, _, _ = worley2d(u, v, 24.0, 22.0, seed=seed + 37, jitter=0.90, tile=True)
    pebble = smoothstep(0.05, 0.55, f1_sub)

    if kind == "orange":
        # Bright vibrant California navel orange (#F07C08 -> #FF981A) matching target-05!
        base = _mix3((0.92, 0.44, 0.03), (0.99, 0.59, 0.07), macro * 0.7 + pebble * 0.3)
        pore_tint = np.array([0.74, 0.31, 0.02], dtype=np.float32)[None, None, :]
        stem_halo = 1.0 - smoothstep(0.02, 0.08, v)
        navel_ring = smoothstep(0.91, 0.98, v)
        albedo = base * (1.0 - pores[:, :, None] * 0.26) + pore_tint * (pores[:, :, None] * 0.26)
        albedo = albedo * (1.0 - stem_halo[:, :, None] * 0.72) + np.array([0.26, 0.42, 0.12], dtype=np.float32) * (stem_halo[:, :, None] * 0.72)
        albedo = albedo * (1.0 - navel_ring[:, :, None] * 0.28)
        h_amp = 4.8
        rough = np.clip(0.24 + pores * 0.10 + (1.0 - macro) * 0.05, 0.22, 0.38)
    else:  # meyer lemon (#EED018 -> #FFE32C)
        base = _mix3((0.93, 0.79, 0.09), (0.99, 0.90, 0.19), macro * 0.7 + pebble * 0.3)
        pore_tint = np.array([0.78, 0.64, 0.06], dtype=np.float32)[None, None, :]
        tip_green = np.clip((1.0 - smoothstep(0.02, 0.10, v)) + smoothstep(0.91, 0.98, v) * 0.50, 0.0, 1.0)
        albedo = base * (1.0 - pores[:, :, None] * 0.22) + pore_tint * (pores[:, :, None] * 0.22)
        albedo = albedo * (1.0 - tip_green[:, :, None] * 0.50) + np.array([0.48, 0.62, 0.15], dtype=np.float32) * (tip_green[:, :, None] * 0.50)
        h_amp = 4.0
        rough = np.clip(0.23 + pores * 0.09 + (1.0 - macro) * 0.05, 0.20, 0.36)

    height = pebble * 0.35 + macro * 0.20 - pores * 0.68
    ao = np.clip(1.0 - pores * 0.20 - (1.0 - smoothstep(0.0, 0.07, v)) * 0.18, 0.68, 1.0)
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=h_amp, ao=ao, rough=rough, metal=metal)


def paint_hass_avocado(canvas: AtlasCanvas, rect: tuple[float, float, float, float], seed: int = 71) -> None:
    """California Hass avocado matching target-05: pebbly alligator-skin normal map,
    rich dark olive-forest-charcoal albedo (#2A361E with green-olive wart ridges, NEVER pitch-black!),
    and satin-waxy specular (rough ~0.34) so individual bumpy avocados pop clearly!"""
    u, v, box = canvas.uv_grid(rect)
    f1a, f2a, cida = worley2d(u, v, 32.0, 28.0, seed=seed, jitter=0.88, tile=True)
    f1b, _, _ = worley2d(u, v, 62.0, 56.0, seed=seed + 23, jitter=0.90, tile=True)
    bump_a = np.clip(1.0 - smoothstep(0.05, 0.62, f1a), 0.0, 1.0)
    bump_b = np.clip(1.0 - smoothstep(0.05, 0.55, f1b), 0.0, 1.0)
    crevice = 1.0 - smoothstep(0.0, 0.18, f2a - f1a)
    macro = fbm2d(u, v, 5.0, 5.0, octaves=3, seed=seed + 41, tile=True)

    height = bump_a * 0.72 + bump_b * 0.28 - crevice * 0.38 + macro * 0.12
    # Calibrated sRGB dark olive-forest-charcoal (#1B2313 valleys -> #2E3B1D olive-green wart crowns, matching target-05!)
    # Rich dark Hass skin that shows pebbly bumps & crevice AO cleanly in linear space (zero pitch-black crush, zero chalky grey!)
    neck_green = (1.0 - smoothstep(0.06, 0.42, v)) * 0.36
    dark_skin = _mix3((0.10, 0.13, 0.08), (0.16, 0.21, 0.11), macro)
    crown_col = _mix3((0.18, 0.24, 0.12), (0.28, 0.36, 0.17), np.clip(neck_green + cida * 0.38, 0.0, 1.0))
    albedo = dark_skin * (1.0 - bump_a[:, :, None] * 0.72) + crown_col * (bump_a[:, :, None] * 0.72)
    albedo = albedo * (1.0 - crevice[:, :, None] * 0.28)
    # Pale woody stem button scar at narrow top (v < 0.065)
    stem_scar = 1.0 - smoothstep(0.02, 0.07, v)
    albedo = albedo * (1.0 - stem_scar[:, :, None]) + np.array([0.58, 0.49, 0.32], dtype=np.float32) * stem_scar[:, :, None]

    ao = np.clip(0.96 - crevice * 0.32 - (1.0 - bump_a) * 0.10, 0.55, 1.0)
    # Satin-waxy avocado skin specular (rough ~0.31..0.42) catching soft specular dots on bump crowns!
    rough = np.clip(0.31 + crevice * 0.16 + (1.0 - bump_a) * 0.07, 0.28, 0.54)
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=6.8, ao=ao, rough=rough, metal=metal)


def paint_bell_pepper(
    canvas: AtlasCanvas,
    rect: tuple[float, float, float, float],
    color_kind: str = "red",
    seed: int = 81,
) -> None:
    """Mirror-glossy 4-lobed crimson red (#C41612) or bright golden yellow bell pepper (rough 0.10..0.15!)."""
    u, v, box = canvas.uv_grid(rect)
    lobe_wave = 0.5 + 0.5 * np.cos(u * 4.0 * 2.0 * np.pi)
    micro = fbm2d(u, v, 14.0, 14.0, octaves=3, seed=seed, tile=True)
    macro = fbm2d(u, v, 4.0, 4.0, octaves=3, seed=seed + 17, tile=True)

    if color_kind == "red":
        albedo = _mix3((0.70, 0.06, 0.05), (0.90, 0.11, 0.07), macro * 0.6 + lobe_wave * 0.4)
    elif color_kind == "yellow":
        albedo = _mix3((0.90, 0.64, 0.04), (0.99, 0.82, 0.10), macro * 0.6 + lobe_wave * 0.4)
    else:
        albedo = _mix3((0.15, 0.40, 0.08), (0.28, 0.58, 0.13), macro * 0.6 + lobe_wave * 0.4)

    calyx_blend = 1.0 - smoothstep(0.02, 0.09, v)
    albedo = albedo * (1.0 - calyx_blend[:, :, None] * 0.48) + np.array([0.24, 0.46, 0.11], dtype=np.float32) * (calyx_blend[:, :, None] * 0.48)

    height = lobe_wave * 0.22 + micro * 0.08
    ao = np.clip(0.93 + lobe_wave * 0.07 - calyx_blend * 0.15, 0.76, 1.0)
    # Mirror-glossy waxed bell pepper finish matching target-05 (rough 0.10..0.15!)
    rough = np.clip(0.105 + micro * 0.045 + calyx_blend * 0.26, 0.10, 0.48)
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=1.3, ao=ao, rough=rough, metal=metal)


def paint_banana_skin(canvas: AtlasCanvas, rect: tuple[float, float, float, float], seed: int = 91) -> None:
    """Golden-yellow banana peel with green crown gradient, fibrous stalk, longitudinal ridges & sugar flecks."""
    u, v, box = canvas.uv_grid(rect)
    # v=0 is woody crown stalk, v=0.08..0.20 green neck, v=0.22..0.88 golden yellow belly, v=0.92..1.0 dark blossom tip
    fibers = fbm2d(u, v, 36.0, 8.0, octaves=3, seed=seed, tile=True)
    macro = fbm2d(u, v, 6.0, 5.0, octaves=3, seed=seed + 13, tile=True)
    # 5 subtle longitudinal banana peel ridges around u
    ridges = 0.5 + 0.5 * np.cos(u * 5.0 * 2.0 * np.pi)

    yellow = _mix3((0.86, 0.69, 0.14), (0.96, 0.84, 0.26), macro * 0.65 + ridges * 0.35)
    green_neck = _mix3((0.46, 0.62, 0.16), (0.64, 0.74, 0.20), fibers)
    crown_col = _mix3((0.26, 0.22, 0.10), (0.42, 0.36, 0.16), fibers)
    tip_col = np.array([0.14, 0.09, 0.05], dtype=np.float32)[None, None, :]

    m_green = (1.0 - smoothstep(0.08, 0.28 + macro * 0.07, v))
    m_crown = (1.0 - smoothstep(0.03, 0.10, v))
    m_tip = smoothstep(0.90, 0.98, v)

    albedo = yellow * (1.0 - m_green[:, :, None]) + green_neck * m_green[:, :, None]
    albedo = albedo * (1.0 - m_crown[:, :, None]) + crown_col * m_crown[:, :, None]
    albedo = albedo * (1.0 - m_tip[:, :, None]) + tip_col * m_tip[:, :, None]

    # Tiny authentic sugar flecks & slight russet ridge scuffs on mid-body
    f1, _, cid = worley2d(u, v, 38.0, 52.0, seed=seed + 29, tile=True)
    fleck = (1.0 - smoothstep(0.03, 0.11, f1)) * (cid > 0.68).astype(np.float32) * smoothstep(0.16, 0.30, v) * (1.0 - smoothstep(0.82, 0.92, v))
    scuff = smoothstep(0.68, 0.84, fbm2d(u, v, 14.0, 6.0, octaves=3, seed=seed + 47, tile=True)) * ridges * 0.42 * smoothstep(0.20, 0.35, v)
    spot = np.clip(fleck * 0.72 + scuff, 0.0, 0.85)
    albedo = albedo * (1.0 - spot[:, :, None]) + np.array([0.36, 0.22, 0.09], dtype=np.float32) * spot[:, :, None]

    height = ridges * 0.25 + fibers * 0.22 + m_crown * 0.35
    ao = np.clip(0.96 - m_crown * 0.20 - m_tip * 0.28 - scuff * 0.10, 0.60, 1.0)
    rough = np.clip(0.42 + fibers * 0.12 + m_crown * 0.36 + spot * 0.22, 0.36, 0.88)
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=2.2, ao=ao, rough=rough, metal=metal)


def paint_lettuce_leaf(canvas: AtlasCanvas, rect: tuple[float, float, float, float], seed: int = 101) -> None:
    """Ruffled crisp butter/romaine lettuce leaf with pale central rib, branching veins & ruffled green margin."""
    u, v, box = canvas.uv_grid(rect)
    # v=0 is crisp pale leaf base, v=1 is ruffled lush green outer tip; u=0.5 is central rib
    dx = np.abs(u - 0.5) * 2.0
    rib_w = 0.22 * (1.0 - v * 0.72)
    rib = 1.0 - smoothstep(rib_w * 0.35, rib_w, dx)

    # Branching vascular veins curving upward from rib
    vein_warp = fbm2d(u, v, 10.0, 10.0, octaves=3, seed=seed) * 0.35
    v_phase = v * 14.0 - dx * 5.2 + vein_warp
    veins = (1.0 - smoothstep(0.0, 0.16, np.abs(np.mod(v_phase + 0.5, 1.0) - 0.5))) * (1.0 - smoothstep(0.15, 0.96, dx))
    # Crinkled leaf blister/savoy micro-undulation toward ruffled outer edge
    crinkle = fbm2d(u, v, 16.0, 18.0, octaves=4, seed=seed + 19) * smoothstep(0.15, 0.85, v)

    base_green = _mix3((0.68, 0.82, 0.34), (0.20, 0.48, 0.12), smoothstep(0.08, 0.88, v * 0.75 + dx * 0.35))
    edge_deep = _mix3((0.26, 0.54, 0.15), (0.14, 0.38, 0.09), crinkle)
    albedo = base_green * (1.0 - smoothstep(0.55, 0.98, v)[:, :, None] * 0.45) + edge_deep * (smoothstep(0.55, 0.98, v)[:, :, None] * 0.45)

    rib_col = np.array([0.84, 0.90, 0.64], dtype=np.float32)[None, None, :]
    vein_mask = np.clip(rib * 0.88 + veins * 0.42, 0.0, 1.0)
    albedo = albedo * (1.0 - vein_mask[:, :, None]) + rib_col * vein_mask[:, :, None]

    height = rib * 0.70 + veins * 0.32 + crinkle * 0.55
    ao = np.clip(0.95 - (1.0 - crinkle) * 0.14 - (1.0 - v) * 0.12, 0.68, 1.0)
    rough = np.clip(0.46 + crinkle * 0.16 - rib * 0.08, 0.36, 0.68)
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=3.6, ao=ao, rough=rough, metal=metal)


def paint_wicker_weave(canvas: AtlasCanvas, rect: tuple[float, float, float, float], seed: int = 111) -> None:
    """Woven willow wicker basket texture with over-under reeds, cane fibers & deep weave cavities."""
    u, v, box = canvas.uv_grid(rect)
    # Horizontal reeds (16 rows) crossing vertical stakes (12 columns)
    nx, ny = 12.0, 18.0
    gx = u * nx
    gy = v * ny
    ix = np.floor(gx)
    iy = np.floor(gy)
    fx = gx - ix
    fy = gy - iy

    # Over-under alternation
    parity = np.mod(ix + iy, 2.0)
    # Horizontal willow reed arch (highest in center of over-span, dips under stake)
    arch_h = np.sin(np.clip(fx, 0.0, 1.0) * np.pi)
    arch_v = np.sin(np.clip(fy, 0.0, 1.0) * np.pi)
    reed_profile_y = np.sin(np.clip(fy, 0.0, 1.0) * np.pi)
    reed_profile_x = np.sin(np.clip(fx, 0.0, 1.0) * np.pi)

    h_over = (0.35 + 0.65 * arch_h) * (0.25 + 0.75 * reed_profile_y)
    v_over = (0.30 + 0.65 * arch_v) * (0.25 + 0.75 * reed_profile_x)
    weave_h = np.where(parity < 0.5, h_over, v_over * 0.90)
    # Dark shadow gap where neither reed is thick
    gap = 1.0 - smoothstep(0.18, 0.42, weave_h)

    cane_fiber = fbm2d(u, v, 14.0, 80.0, octaves=3, seed=seed, tile=True)
    reed_var = _hash2(ix.astype(np.int64), iy.astype(np.int64), seed + 7)
    albedo = _mix3((0.46, 0.29, 0.14), (0.74, 0.55, 0.32), np.clip(weave_h * 0.55 + reed_var * 0.28 + cane_fiber * 0.17, 0.0, 1.0))
    albedo = albedo * (1.0 - gap[:, :, None] * 0.70)

    height = weave_h * 0.85 + cane_fiber * 0.15
    ao = np.clip(0.32 + weave_h * 0.68, 0.28, 1.0)
    rough = np.clip(0.72 + (1.0 - weave_h) * 0.16 + cane_fiber * 0.08, 0.66, 0.94)
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=5.2, ao=ao, rough=rough, metal=metal)


def paint_butcher_paper(
    canvas: AtlasCanvas,
    rect: tuple[float, float, float, float],
    kraft: bool = True,
    seed: int = 121,
) -> None:
    """Crinkled brown kraft butcher paper (or warm cream parchment paper)."""
    u, v, box = canvas.uv_grid(rect)
    # Sharp origami crumple facets via Voronoi cell edges
    f1, f2, _ = worley2d(u, v, 5.5, 5.5, seed=seed, jitter=0.92)
    crease = 1.0 - smoothstep(0.0, 0.11, f2 - f1)
    fiber = fbm2d(u, v, 45.0, 45.0, octaves=3, seed=seed + 13)
    fold = fbm2d(u, v, 4.0, 4.0, octaves=3, seed=seed + 29)

    if kraft:
        albedo = _mix3((0.60, 0.44, 0.27), (0.76, 0.60, 0.40), fold * 0.55 + fiber * 0.45)
        albedo = albedo * (1.0 - crease[:, :, None] * 0.12) + np.array([0.82, 0.70, 0.54], dtype=np.float32) * (crease[:, :, None] * 0.08)
        rough = np.clip(0.80 + fiber * 0.12, 0.76, 0.94)
    else:  # warm cream baking parchment with subtle buttery oil halos
        oil = smoothstep(0.55, 0.85, fbm2d(u, v, 3.5, 3.5, octaves=3, seed=seed + 51))
        albedo = _mix3((0.86, 0.81, 0.71), (0.95, 0.91, 0.83), fold * 0.5 + fiber * 0.5)
        albedo = albedo * (1.0 - oil[:, :, None] * 0.12)
        rough = np.clip(0.74 + fiber * 0.10 - oil * 0.22, 0.46, 0.88)

    height = fold * 0.45 + crease * 0.35 + fiber * 0.10
    ao = np.clip(0.95 - crease * 0.18 - (1.0 - fold) * 0.08, 0.72, 1.0)
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=2.8, ao=ao, rough=rough, metal=metal)


def paint_sourdough_crust(canvas: AtlasCanvas, rect: tuple[float, float, float, float], seed: int = 131) -> None:
    """Top-down planar artisan SF Tartine sourdough boule texture (aligned 1:1 with sculpted 3D ear & slash!):
    Deep caramelized mahogany blistered crust (glossy R=0.34) unevenly brushed with powdery white rice flour
    (matte R=0.88), dark charred ear ridge, and warm golden pulled-dough crumb inside the recessed score valley."""
    u, v, box = canvas.uv_grid(rect)
    # Planar boule coords centered at (0, 0) in [-1, 1]^2 (matches boule_sculpt sx, sz!)
    sx = (u - 0.5) * 2.08
    sz = (v - 0.5) * 2.08
    rad = np.sqrt(sx * sx + sz * sz)

    macro = fbm2d(u, v, 5.5, 5.5, octaves=4, seed=seed)
    med = fbm2d(u, v, 16.0, 16.0, octaves=4, seed=seed + 11)
    # Fine steam-baked crust blisters
    blist, _, _ = worley2d(u, v, 72.0, 72.0, seed=seed + 29)
    blister = 1.0 - smoothstep(0.08, 0.36, blist)
    # Delicate organic baking crackles
    crackle_n = fbm2d(u, v, 24.0, 24.0, octaves=3, seed=seed + 37)
    crackle = 1.0 - smoothstep(0.0, 0.065, np.abs(crackle_n - 0.5))

    # Signed distance `d` from curved C-shaped artisan ear score across crown (exact match to 3D geometry!)
    # Score curves gracefully across front-upper crown: sz_score(sx) = -0.14 + 0.30 * sx^2
    slash_env = np.clip(1.0 - (sx / 0.72) ** 2, 0.0, 1.0) ** 0.75
    d_raw = sz - (-0.14 + 0.30 * sx * sx)
    # Slight organic jagged tear edge along score lip
    d = d_raw + (med - 0.5) * 0.045

    # Valley interior: -0.15*env < d < +0.04*env (recessed open stretched oven-spring golden crumb!)
    w_val = np.maximum(0.02, 0.16 * slash_env)
    valley_mask = (1.0 - smoothstep(0.0, w_val, np.abs(d + 0.05 * slash_env))) * smoothstep(0.05, 0.30, slash_env)
    # Charred curling crust ear lip right along back edge of slash (+0.02 .. +0.16)
    ear_lip = (1.0 - smoothstep(0.0, 0.085, np.abs(d - 0.075 * slash_env))) * smoothstep(0.08, 0.35, slash_env)

    # Rich golden-amber-chestnut San Francisco sourdough bake matching target-05 bakery shelves!
    crown_bake = 1.0 - smoothstep(0.15, 0.92, rad)
    crust = _mix3((0.55, 0.25, 0.07), (0.34, 0.12, 0.03), np.clip(crown_bake * 0.52 + (1.0 - macro) * 0.48, 0.0, 1.0))
    crust = crust * (1.0 - blister[:, :, None] * 0.24) + np.array([0.80, 0.44, 0.14], dtype=np.float32) * (blister[:, :, None] * 0.24)
    crust = crust * (1.0 - ear_lip[:, :, None] * 0.52) + np.array([0.20, 0.06, 0.015], dtype=np.float32) * (ear_lip[:, :, None] * 0.52)

    # Organic hand-dusted white-ivory rice flour brushed across shoulders & crevices (balanced contrast!)
    flour_cloud = fbm2d(u, v, 3.5, 3.5, octaves=4, seed=seed + 47)
    flour_dust = fbm2d(u, v, 28.0, 28.0, octaves=3, seed=seed + 61)
    shoulder_bias = smoothstep(0.18, 0.78, rad) * (0.56 + 0.44 * smoothstep(-0.2, 0.6, sz))
    flour_raw = smoothstep(0.38, 0.76, flour_cloud * 0.58 + shoulder_bias * 0.30 + flour_dust * 0.12)
    flour_mask = np.clip(flour_raw * (1.0 - valley_mask * 0.95) * (1.0 - ear_lip * 0.85) * (1.0 - crackle * 0.65), 0.0, 0.86)
    flour_col = np.array([0.95, 0.92, 0.85], dtype=np.float32)[None, None, :]
    crust_alb = crust * (1.0 - flour_mask[:, :, None]) + flour_col * flour_mask[:, :, None]

    # Recessed score valley: warm golden-toasted open airy stretched dough crumb
    stretch = fbm2d(u * 0.7, v * 3.2, 16.0, 26.0, octaves=4, seed=seed + 79)
    pores, _, _ = worley2d(u, v, 46.0, 46.0, seed=seed + 83)
    pore_pit = 1.0 - smoothstep(0.08, 0.34, pores)
    inner_core = smoothstep(0.32, 0.90, valley_mask)
    valley_alb = _mix3((0.76, 0.46, 0.16), (0.93, 0.80, 0.54), np.clip(inner_core * 0.72 + stretch * 0.28, 0.0, 1.0))
    valley_alb = valley_alb * (1.0 - pore_pit[:, :, None] * 0.24)

    albedo = crust_alb * (1.0 - valley_mask[:, :, None]) + valley_alb * valley_mask[:, :, None]

    height = (
        macro * 0.28 + med * 0.22 + blister * 0.36
        + ear_lip * 0.65 - valley_mask * 0.55 - pore_pit * valley_mask * 0.35
        - crackle * 0.32
    )
    ao = np.clip(0.96 - valley_mask * 0.24 - pore_pit * valley_mask * 0.26 - crackle * 0.20 - ear_lip * 0.10, 0.46, 1.0)
    # Matte powdery flour (R=0.88) vs glossy steam-baked golden-chestnut crust (R=0.30)!
    rough = np.clip(0.30 + (1.0 - blister) * 0.10 + flour_mask * 0.58 + valley_mask * 0.38 + crackle * 0.18, 0.26, 0.94)
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=4.6, ao=ao, rough=rough, metal=metal)


def paint_baguette_crust(canvas: AtlasCanvas, rect: tuple[float, float, float, float], seed: int = 141) -> None:
    """Artisan crusty French baguette: deep golden-chestnut blistered crust, organic flour dusting,
    and realistic diagonal grigne score tears (dark toasted lips + stretched golden crust valley — zero polka dots!)."""
    u, v, box = canvas.uv_grid(rect)
    macro = fbm2d(u, v, 6.0, 12.0, octaves=4, seed=seed, tile=True)
    med = fbm2d(u, v, 18.0, 28.0, octaves=3, seed=seed + 7, tile=True)
    blist, _, _ = worley2d(u, v, 62.0, 86.0, seed=seed + 13, tile=True)
    blister = 1.0 - smoothstep(0.08, 0.38, blist)

    # 4 overlapping elongated diagonal French baguette grignes along the top crest (centered around u=0.5)
    # Match the exact longitudinal positions `tc = 0.18 + k * 0.20` used in `_add_sculpted_baguette`!
    slash_valley = np.zeros_like(u)
    ear_ridge = np.zeros_like(u)
    for k in range(4):
        tc = 0.18 + k * 0.205
        # Wrap circular distance in u around top face u=0.5
        du = ((u - 0.5 + 0.5) % 1.0) - 0.5
        dv = (v - tc)
        # Rotate 32° diagonally along the baguette length for classic overlapping French grignes!
        along = dv * 0.85 + du * 0.52
        across = dv * (-0.52) + du * 0.85 + (med - 0.5) * 0.025
        # Long narrow tapered diamond/spindle tear (NOT a round polka-dot oval!)
        d_val = (along / 0.105) ** 2 + (across / 0.048) ** 2
        slash_valley = np.maximum(slash_valley, 1.0 - smoothstep(0.25, 0.95, d_val))
        # Dark crispy caramelized grigne ear ridge right beside each slash!
        d_ear = (along / 0.115) ** 2 + ((across - 0.045) / 0.032) ** 2
        ear_ridge = np.maximum(ear_ridge, 1.0 - smoothstep(0.20, 0.95, d_ear))

    # Deep artisanal golden-mahogany baked French crust
    crust = _mix3((0.44, 0.18, 0.04), (0.74, 0.40, 0.11), macro * 0.62 + med * 0.20 + blister * 0.18)
    # Charred crispy caramel ridge lip
    crust = crust * (1.0 - ear_ridge[:, :, None] * 0.48) + np.array([0.22, 0.07, 0.02], dtype=np.float32) * (ear_ridge[:, :, None] * 0.48)
    # Stretched golden-amber grigne valley interior (warm baked golden crust, subtle pulled texture!)
    stretch = fbm2d(u * 2.5, v * 0.8, 22.0, 14.0, octaves=3, seed=seed + 29, tile=True)
    valley_col = _mix3((0.72, 0.46, 0.16), (0.88, 0.72, 0.42), np.clip(slash_valley * 0.65 + stretch * 0.35, 0.0, 1.0))
    albedo = crust * (1.0 - slash_valley[:, :, None]) + valley_col * slash_valley[:, :, None]

    # Powdery white artisan flour dusting brushed unevenly across crust shoulders (not inside slashes!)
    flour_n = fbm2d(u, v, 5.0, 9.0, octaves=4, seed=seed + 37, tile=True)
    flour = smoothstep(0.46, 0.80, flour_n) * (1.0 - slash_valley * 0.92) * (1.0 - ear_ridge * 0.75) * 0.62
    albedo = albedo * (1.0 - flour[:, :, None]) + np.array([0.92, 0.88, 0.80], dtype=np.float32) * flour[:, :, None]

    height = macro * 0.28 + med * 0.18 + blister * 0.30 + ear_ridge * 0.62 - slash_valley * 0.52
    ao = np.clip(0.96 - slash_valley * 0.28 - ear_ridge * 0.18, 0.48, 1.0)
    rough = np.clip(0.36 + flour * 0.52 + slash_valley * 0.32 + (1.0 - blister) * 0.10, 0.30, 0.94)
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=4.5, ao=ao, rough=rough, metal=metal)


def paint_croissant_pastry(canvas: AtlasCanvas, rect: tuple[float, float, float, float], seed: int = 151) -> None:
    """Laminated flaky butter croissant with golden egg-wash sheen & crisp overlapping pastry folds."""
    u, v, box = canvas.uv_grid(rect)
    # v runs along croissant body arc; u wraps around cross-section. Laminated fold bands run diagonally across v!
    flake_warp = fbm2d(u, v, 10.0, 8.0, octaves=3, seed=seed, tile=True) * 0.16
    layers = np.mod((v * 9.0 + u * 1.4 + flake_warp * 3.0), 1.0)
    # Each overlapping pastry step rises sharply then slopes smoothly
    step_edge = 1.0 - smoothstep(0.0, 0.16, layers)
    ridge_top = smoothstep(0.14, 0.72, layers) * (1.0 - smoothstep(0.84, 0.99, layers))
    fine_flakes = fbm2d(u, v, 36.0, 26.0, octaves=3, seed=seed + 19, tile=True)

    # Rich luminous golden-amber French egg-wash caramelized peaks vs buttery flaky inner seams
    seam_col = _mix3((0.88, 0.62, 0.24), (0.96, 0.76, 0.38), fine_flakes)
    glaze_col = _mix3((0.76, 0.38, 0.08), (0.56, 0.22, 0.03), fine_flakes * 0.5 + ridge_top * 0.5)
    albedo = seam_col * (1.0 - ridge_top[:, :, None] * 0.80) + glaze_col * (ridge_top[:, :, None] * 0.80)
    # Tiny pale crisp sugar/butter micro-flakes catching light
    micro_flake = smoothstep(0.70, 0.86, fine_flakes) * 0.25
    albedo = albedo * (1.0 - micro_flake[:, :, None]) + np.array([0.97, 0.86, 0.58], dtype=np.float32) * micro_flake[:, :, None]

    height = layers * 0.55 + fine_flakes * 0.32 - step_edge * 0.45
    ao = np.clip(0.95 - step_edge * 0.40 - (1.0 - fine_flakes) * 0.08, 0.50, 1.0)
    # Glossy warm egg-wash sheen on golden ridges (R=0.18..0.28) vs flakier matte pastry seams (R=0.52..0.66)
    rough = np.clip(0.54 - ridge_top * 0.34 + step_edge * 0.16 + micro_flake * 0.16, 0.18, 0.76)
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=4.4, ao=ao, rough=rough, metal=metal)


def paint_berry_danish(canvas: AtlasCanvas, rect: tuple[float, float, float, float], seed: int = 161) -> None:
    """Flaky golden pastry danish with glossy ruby-berry jam center, icing drizzle & powdered-sugar dusting."""
    u, v, box = canvas.uv_grid(rect)
    dx = (u - 0.5) * 2.0
    dy = (v - 0.5) * 2.0
    r = np.sqrt(dx * dx + dy * dy)
    ang = np.arctan2(dy, dx)

    # Outer flaky golden laminated pastry ring (r > 0.46) vs glossy berry compote well (r <= 0.46)
    well_mask = 1.0 - smoothstep(0.42, 0.52, r + fbm2d(u, v, 8.0, 8.0, octaves=2, seed=seed) * 0.08)
    flake = fbm2d(u, v, 24.0, 24.0, octaves=4, seed=seed + 11)
    pastry_rings = 0.5 + 0.5 * np.sin(r * 22.0 + flake * 3.0)
    pastry_alb = _mix3((0.72, 0.41, 0.12), (0.90, 0.66, 0.28), pastry_rings * 0.55 + flake * 0.45)

    # Powdered sugar dusting on pastry crown (0.56 < r < 0.90)
    sugar_noise = fbm2d(u, v, 42.0, 42.0, octaves=3, seed=seed + 23)
    sugar = smoothstep(0.45, 0.78, sugar_noise) * smoothstep(0.48, 0.64, r) * (1.0 - smoothstep(0.84, 0.98, r)) * 0.72
    # White vanilla icing drizzle ribbons crisscrossing the danish
    drizzle_wave = np.abs(np.sin((u * 5.0 + v * 2.0 + np.sin(v * 8.0) * 0.25) * np.pi))
    drizzle = (1.0 - smoothstep(0.0, 0.11, drizzle_wave)) * smoothstep(0.28, 0.44, r) * (1.0 - smoothstep(0.82, 0.94, r)) * 0.85

    # Glossy ruby-blackberry jam center with plump berry lumps
    bf1, _, bcid = worley2d(u, v, 14.0, 14.0, seed=seed + 37)
    berry_lump = 1.0 - smoothstep(0.08, 0.42, bf1)
    jam_alb = _mix3((0.26, 0.03, 0.08), (0.64, 0.07, 0.16), berry_lump * 0.65 + bcid * 0.35)
    # Occasional deep indigo blueberry highlights
    jam_alb = np.where((bcid > 0.62)[:, :, None], _mix3((0.12, 0.09, 0.24), (0.28, 0.18, 0.42), berry_lump), jam_alb)

    albedo = pastry_alb * (1.0 - well_mask[:, :, None]) + jam_alb * well_mask[:, :, None]
    white = np.array([0.96, 0.94, 0.91], dtype=np.float32)[None, None, :]
    top_sweet = np.clip(sugar * 0.78 + drizzle * 0.92, 0.0, 0.95)
    albedo = albedo * (1.0 - top_sweet[:, :, None]) + white * top_sweet[:, :, None]

    height = (1.0 - well_mask) * (0.45 + pastry_rings * 0.25 + flake * 0.20) + well_mask * (0.18 + berry_lump * 0.42) + drizzle * 0.16
    ao = np.clip(0.95 - (smoothstep(0.38, 0.48, r) * (1.0 - smoothstep(0.48, 0.56, r))) * 0.35, 0.55, 1.0)
    # Glossy jam center (R=0.14..0.22), glossy icing (R=0.25), matte powdered sugar (R=0.88), golden pastry (R=0.36)
    rough = np.where(well_mask > 0.5, 0.16 + (1.0 - berry_lump) * 0.08, 0.36 + flake * 0.16)
    rough = rough * (1.0 - sugar) + 0.88 * sugar
    rough = rough * (1.0 - drizzle) + 0.24 * drizzle
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=4.0, ao=ao, rough=rough, metal=metal)


def paint_carrara_marble(canvas: AtlasCanvas, rect: tuple[float, float, float, float], seed: int = 171) -> None:
    """Honed white-veined Carrara marble deli display slab."""
    u, v, box = canvas.uv_grid(rect)
    w1 = fbm2d(u, v, 3.0, 3.0, octaves=4, seed=seed)
    w2 = fbm2d(u + w1 * 0.45, v + w1 * 0.30, 5.5, 5.5, octaves=4, seed=seed + 19)
    # Feathery diagonal Carrara veins
    diag = (u * 1.4 + v * 1.1 + w2 * 1.35) * np.pi * 2.2
    primary_vein = np.exp(-((np.abs(np.sin(diag)) * 8.0) ** 1.6))
    secondary_vein = np.exp(-((np.abs(np.sin(diag * 2.1 + w1 * 4.0)) * 12.0) ** 1.5)) * 0.55
    cloud = smoothstep(0.35, 0.78, w2) * 0.18

    base = _mix3((0.88, 0.87, 0.84), (0.95, 0.94, 0.92), w1)
    vein_col = np.array([0.48, 0.51, 0.55], dtype=np.float32)[None, None, :]
    v_amt = np.clip(primary_vein * 0.58 + secondary_vein * 0.35 + cloud, 0.0, 0.72)
    albedo = base * (1.0 - v_amt[:, :, None]) + vein_col * v_amt[:, :, None]

    micro = fbm2d(u, v, 36.0, 36.0, octaves=2, seed=seed + 41)
    height = micro * 0.12 - primary_vein * 0.08
    ao = np.clip(0.98 - primary_vein * 0.06, 0.88, 1.0)
    # Honed satin Carrara stone finish
    rough = np.clip(0.24 + micro * 0.08 + primary_vein * 0.06, 0.18, 0.40)
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=1.2, ao=ao, rough=rough, metal=metal)


def paint_cheese_patch(
    canvas: AtlasCanvas,
    rect: tuple[float, float, float, float],
    kind: str,
    seed: int = 181,
) -> None:
    """Cheese materials: `gouda_wax`, `gouda_paste`, `brie_rind`, `brie_paste`, `cheddar`."""
    u, v, box = canvas.uv_grid(rect)
    macro = fbm2d(u, v, 7.0, 7.0, octaves=3, seed=seed, tile=True)
    micro = fbm2d(u, v, 32.0, 32.0, octaves=3, seed=seed + 17, tile=True)

    if kind == "gouda_wax":
        albedo = _mix3((0.52, 0.03, 0.03), (0.72, 0.06, 0.05), macro * 0.7 + micro * 0.3)
        height = macro * 0.25 + micro * 0.08
        ao = np.full_like(macro, 0.96)
        rough = np.clip(0.28 + micro * 0.10, 0.24, 0.40)
        nstr = 1.6
    elif kind == "gouda_paste":
        # Smooth pale-golden cheese with scattered tiny natural fermentation eyes
        f1, _, cid = worley2d(u, v, 20.0, 20.0, seed=seed + 31)
        eyes = (1.0 - smoothstep(0.05, 0.18, f1)) * (cid > 0.72).astype(np.float32)
        albedo = _mix3((0.88, 0.68, 0.26), (0.96, 0.82, 0.42), macro * 0.65 + micro * 0.35)
        albedo = albedo * (1.0 - eyes[:, :, None] * 0.25)
        height = macro * 0.18 - eyes * 0.65 + micro * 0.08
        ao = np.clip(0.96 - eyes * 0.45, 0.48, 1.0)
        rough = np.clip(0.42 + micro * 0.10 + eyes * 0.15, 0.36, 0.66)
        nstr = 2.8
    elif kind == "brie_rind":
        # Velvety bloomy white Penicillium mold rind with faint cross-hatched aging-mat ridges
        mat_grid = (np.sin(u * 26.0 * np.pi) * np.sin(v * 26.0 * np.pi)) * 0.5 + 0.5
        albedo = _mix3((0.86, 0.83, 0.75), (0.96, 0.95, 0.91), macro * 0.5 + micro * 0.5)
        height = micro * 0.45 + mat_grid * 0.28 + macro * 0.20
        ao = np.clip(0.94 - (1.0 - mat_grid) * 0.12, 0.78, 1.0)
        rough = np.clip(0.82 + micro * 0.12, 0.76, 0.95)
        nstr = 3.0
    elif kind == "brie_paste":
        # Soft luscious creamy ivory butter-sheen Brie interior
        albedo = _mix3((0.92, 0.84, 0.58), (0.98, 0.93, 0.74), macro * 0.7 + micro * 0.3)
        height = macro * 0.24 + micro * 0.10
        ao = np.full_like(macro, 0.96)
        rough = np.clip(0.28 + micro * 0.12, 0.22, 0.46)
        nstr = 1.8
    else:  # rustic aged cheddar with crystalline tyrosine flecks & crumbly facets
        f1, f2, _ = worley2d(u, v, 28.0, 28.0, seed=seed + 43)
        crumb = 1.0 - smoothstep(0.0, 0.14, f2 - f1)
        crystals = (1.0 - smoothstep(0.02, 0.10, f1)) * 0.35
        albedo = _mix3((0.74, 0.41, 0.08), (0.90, 0.58, 0.16), macro * 0.6 + micro * 0.4)
        albedo = albedo * (1.0 - crumb[:, :, None] * 0.18) + np.array([0.96, 0.90, 0.72], dtype=np.float32) * crystals[:, :, None]
        height = micro * 0.35 + macro * 0.25 - crumb * 0.45 + crystals * 0.22
        ao = np.clip(0.95 - crumb * 0.30, 0.60, 1.0)
        rough = np.clip(0.54 + micro * 0.14 + crumb * 0.15, 0.46, 0.78)
        nstr = 3.4

    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=nstr, ao=ao, rough=rough, metal=metal)


def paint_deli_flags_sheet(
    canvas: AtlasCanvas,
    rect: tuple[float, float, float, float],
    labels: Sequence[tuple[str, str]],
    seed: int = 191,
) -> None:
    """Place crisp aspect-matched cream-cardstock deli flag banners SIDE-BY-SIDE (columns) so typography has 1:1 aspect."""
    n = len(labels)
    u0_all, v0_all, u1_all, v1_all = rect
    col_du = (u1_all - u0_all) / float(n)
    ct = get_coretext()

    for idx, (top_txt, sub_txt) in enumerate(labels):
        sub_rect = (u0_all + idx * col_du, v0_all, u0_all + (idx + 1) * col_du, v1_all)
        u, v, box = canvas.uv_grid(sub_rect)
        x0, y0, x1, y1 = box
        w, h = x1 - x0, y1 - y0
        paper = fbm2d(u, v, 24.0, 24.0, octaves=3, seed=seed + idx * 17)
        albedo = _mix3((0.92, 0.88, 0.79), (0.98, 0.95, 0.90), paper)

        # Crisp dark-espresso artisan double border inside each flag
        b_edge = np.minimum(np.minimum(u, 1.0 - u) * (w / float(h)), np.minimum(v, 1.0 - v))
        border = (b_edge > 0.045) & (b_edge < 0.095)
        albedo[border] = np.array([0.24, 0.17, 0.10], dtype=np.float32)

        txt_rgba = ct.render_lines(
            w, h,
            [
                (top_txt, "Georgia-Bold", max(20.0, h * 0.30), 0.38, (0.07, 0.05, 0.04)),
                (sub_txt, "AvenirNext-DemiBold", max(14.0, h * 0.19), 0.72, (0.38, 0.20, 0.08)),
            ],
            max_width_frac=0.82,
        )
        a = txt_rgba[:, :, 3:4]
        albedo = albedo * (1.0 - a) + txt_rgba[:, :, :3] * a
        height = paper * 0.16
        ao = np.full_like(paper, 0.96)
        rough = np.clip(0.76 + paper * 0.10, 0.70, 0.90)
        canvas.write_region(box, albedo, height=height, normal_strength=1.2, ao=ao, rough=rough, metal=np.zeros_like(rough), pad_px=2)


def paint_prosciutto(canvas: AtlasCanvas, rect: tuple[float, float, float, float], seed: int = 201) -> None:
    """Thin-sliced Prosciutto di Parma: deep cured rose-terracotta muscle with delicate wispy translucent ivory fat veining."""
    u, v, box = canvas.uv_grid(rect)
    w1 = fbm2d(u, v, 3.5, 4.5, octaves=4, seed=seed, tile=True)
    w2 = fbm2d(u + w1 * 0.35, v + w1 * 0.25, 7.0, 14.0, octaves=4, seed=seed + 13, tile=True)
    muscle_fiber = fbm2d(u + w1 * 0.18, v, 14.0, 48.0, octaves=4, seed=seed + 29, tile=True)

    # Organic irregular creamy-ivory fat cap ONLY along one narrow natural edge (u > 0.84)
    fat_edge = smoothstep(0.80, 0.92, u + (w1 - 0.5) * 0.18) * 0.85
    # Delicate hair-thin feathery marbling veins (NOT thick candy stripes!)
    vein_ridg = np.exp(-((np.abs(w2 - 0.52) * 18.0) ** 1.6)) * 0.48
    vein_fine = np.exp(-((np.abs(fbm2d(u + w2 * 0.3, v, 14.0, 18.0, octaves=3, seed=seed + 41, tile=True) - 0.50) * 22.0) ** 1.5)) * 0.32
    fat = np.clip(fat_edge + (vein_ridg + vein_fine) * (1.0 - fat_edge * 0.5), 0.0, 0.92)

    # Authentic luminous cured rose-terracotta Prosciutto di Parma (reads rich inside chilled glass showcase!)
    meat = _mix3((0.42, 0.11, 0.10), (0.68, 0.24, 0.19), muscle_fiber * 0.65 + w1 * 0.35)
    fat_col = _mix3((0.88, 0.76, 0.65), (0.96, 0.89, 0.80), muscle_fiber)
    albedo = meat * (1.0 - fat[:, :, None]) + fat_col * fat[:, :, None]

    height = muscle_fiber * 0.34 + fat * 0.16
    ao = np.clip(0.95 - (1.0 - muscle_fiber) * 0.12, 0.78, 1.0)
    rough = np.clip(0.32 + (1.0 - fat) * 0.10 + (1.0 - muscle_fiber) * 0.06, 0.26, 0.52)
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=2.4, ao=ao, rough=rough, metal=metal)


def paint_salami(canvas: AtlasCanvas, rect: tuple[float, float, float, float], seed: int = 211) -> None:
    """Artisan Genoa salami slice: deep burgundy-crimson cured meat, subtle natural marbled fat flecks & peppercorns."""
    u, v, box = canvas.uv_grid(rect)
    dx = (u - 0.5) * 2.0
    dy = (v - 0.5) * 2.0
    r = np.sqrt(dx * dx + dy * dy)

    meat_n = fbm2d(u, v, 14.0, 14.0, octaves=4, seed=seed)
    warp = fbm2d(u, v, 6.0, 6.0, octaves=3, seed=seed + 7) * 0.08
    # Natural organic marbled fat flecks (varied sizes, soft edges, warm cream-pink blend — NOT loud polka dots!)
    f1, _, cid = worley2d(u + warp, v + warp, 18.0, 18.0, seed=seed + 19, jitter=0.94)
    f1_sm, _, cid_sm = worley2d(u, v, 32.0, 32.0, seed=seed + 29, jitter=0.92)
    fat_med = (1.0 - smoothstep(0.10, 0.30, f1)) * (cid > 0.58).astype(np.float32) * 0.78
    fat_sm = (1.0 - smoothstep(0.08, 0.26, f1_sm)) * (cid_sm > 0.65).astype(np.float32) * 0.52
    fat_fleck = np.clip(fat_med + fat_sm, 0.0, 0.85) * (1.0 - smoothstep(0.80, 0.90, r))

    pf1, _, pcid = worley2d(u, v, 14.0, 14.0, seed=seed + 43, jitter=0.90)
    pepper = (1.0 - smoothstep(0.05, 0.12, pf1)) * (pcid > 0.86).astype(np.float32) * (1.0 - smoothstep(0.80, 0.90, r))

    # Rich luminous burgundy-crimson dry-cured Genoa salami (reads appetizing inside glass deli case!)
    albedo = _mix3((0.36, 0.06, 0.06), (0.58, 0.13, 0.11), meat_n)
    albedo = albedo * (1.0 - fat_fleck[:, :, None]) + np.array([0.90, 0.80, 0.70], dtype=np.float32) * fat_fleck[:, :, None]
    albedo = albedo * (1.0 - pepper[:, :, None] * 0.88) + np.array([0.07, 0.05, 0.05], dtype=np.float32) * (pepper[:, :, None] * 0.88)

    # Subtle natural dry-aged outer rim (r > 0.88)
    rim = smoothstep(0.87, 0.96, r)
    albedo = albedo * (1.0 - rim[:, :, None] * 0.62) + np.array([0.56, 0.38, 0.32], dtype=np.float32) * (rim[:, :, None] * 0.62)

    height = meat_n * 0.25 + fat_fleck * 0.18 + pepper * 0.32 + rim * 0.14
    ao = np.clip(0.95 - pepper * 0.24 - (1.0 - meat_n) * 0.10, 0.65, 1.0)
    rough = np.clip(0.40 + (1.0 - fat_fleck) * 0.10 + rim * 0.28, 0.34, 0.76)
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=2.6, ao=ao, rough=rough, metal=metal)


def paint_olives_and_rosemary(canvas: AtlasCanvas, rect: tuple[float, float, float, float], seed: int = 221) -> None:
    """Split patch: glossy marinated Castelvetrano green olives (left), Kalamata purple olives (mid), fresh rosemary (right)."""
    u, v, box = canvas.uv_grid(rect)
    macro = fbm2d(u, v, 10.0, 10.0, octaves=3, seed=seed)
    micro = fbm2d(u, v, 34.0, 34.0, octaves=3, seed=seed + 13)
    # Oil-brine glistening droplets
    f1, _, _ = worley2d(u, v, 24.0, 24.0, seed=seed + 29)
    oil_drop = 1.0 - smoothstep(0.08, 0.26, f1)

    is_green = u < 0.36
    is_kala = (u >= 0.36) & (u < 0.72)

    green_alb = _mix3((0.36, 0.48, 0.11), (0.56, 0.68, 0.18), macro * 0.65 + micro * 0.35)
    kala_alb = _mix3((0.12, 0.05, 0.09), (0.28, 0.12, 0.18), macro * 0.65 + micro * 0.35)
    # Rosemary needle-leaf silvery pine-green + woody brown stem strip near u > 0.90
    is_rwood = u > 0.90
    rose_needle = _mix3((0.16, 0.32, 0.13), (0.30, 0.46, 0.24), micro)
    rose_wood = _mix3((0.28, 0.18, 0.10), (0.42, 0.28, 0.16), micro)
    rose_alb = np.where(is_rwood[:, :, None], rose_wood, rose_needle)

    albedo = np.where(is_green[:, :, None], green_alb, np.where(is_kala[:, :, None], kala_alb, rose_alb))
    # Glossy olive-oil brine sheen (R=0.12..0.22!) vs matte herbaceous rosemary (R=0.58)
    olive_r = np.clip(0.14 + (1.0 - oil_drop) * 0.08 + micro * 0.04, 0.10, 0.26)
    rose_r = np.where(is_rwood, 0.78, 0.56 + micro * 0.12)
    rough = np.where(is_green | is_kala, olive_r, rose_r)
    height = np.where(is_green | is_kala, macro * 0.22 + oil_drop * 0.18, micro * 0.45)
    ao = np.where(is_green | is_kala, 0.96, 0.90 - (1.0 - micro) * 0.12)
    metal = np.zeros_like(rough)
    canvas.write_region(box, albedo, height=height, normal_strength=2.2, ao=ao, rough=rough, metal=metal)


def build_shared_cedar_crate_textures(out_dir: Path) -> dict[str, Any]:
    """Generate the shared full-512x512 weathered cedar produce-crate PBR atlas:
      - `planks`: (0.00, 0.00, 1.00, 0.74) weathered cedar side/bottom slats
      - `posts`:  (0.00, 0.76, 0.54, 1.00) darker cedar corner posts & end-grain
      - `metal`:  (0.56, 0.76, 1.00, 1.00) matte dark forged steel price-tag clip & nails
    """
    cv = AtlasCanvas(1024, 512)
    paint_cedar_wood(cv, (0.00, 0.00, 1.00, 0.74), seed=11)
    # Warm golden honey-cedar corner posts & chalkboard molding frame
    u, v, box = cv.uv_grid((0.00, 0.76, 0.54, 1.00))
    grain = fbm2d(u, v, 24.0, 12.0, octaves=4, seed=17)
    rings = np.sin((u * 18.0 + grain * 5.0) * np.pi) * 0.5 + 0.5
    post_alb = _mix3((0.52, 0.34, 0.18), (0.76, 0.55, 0.34), grain * 0.55 + rings * 0.45)
    post_h = grain * 0.55 + rings * 0.25
    post_ao = np.clip(0.94 - (1.0 - grain) * 0.12, 0.70, 1.0)
    post_r = np.clip(0.64 + (1.0 - grain) * 0.12, 0.56, 0.86)
    cv.write_region(box, post_alb, height=post_h, normal_strength=3.0, ao=post_ao, rough=post_r, metal=np.zeros_like(post_r))

    # Dark wrought clip steel / crate nails
    paint_metal_patch(cv, (0.56, 0.76, 1.00, 1.00), base_rgb=(0.16, 0.17, 0.19), rough_base=0.34, metal_val=0.88, brushed=False, seed=31)
    return cv.export_pbr_set(out_dir, "cedar-crate")


if __name__ == "__main__":
    # Self-test CoreText + Lanczos-3 RGBA8 PNG pipeline into the repo's git-ignored `tmp/`
    # (or the folder given as the first argument).
    import sys

    test_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else REPO_ROOT / "tmp" / "supermarket-qa" / "fresh_texlib_test"
    cv = AtlasCanvas()
    paint_cedar_wood(cv, (0.0, 0.0, 0.5, 0.5))
    paint_honeycrisp_apple(cv, (0.5, 0.0, 1.0, 0.5))
    paint_chalkboard_tag(cv, (0.0, 0.5, 0.5, 1.0), "ORGANIC", "HONEYCRISP", "$2.99 / LB")
    paint_stem_and_leaf(cv, (0.5, 0.5, 1.0, 1.0))
    refs = cv.export_pbr_set(test_dir, "selftest")
    print("fresh_texlib self-test OK:", refs)
