"""Golden Gate Park museum kit: a numpy mesh builder, drawn PBR textures and a PNG encoder.

Used by de_young.py, academy_of_sciences.py, temple_of_music.py and conservatory.py. Runs in
Blender's bundled Python (numpy) or any Python with numpy: no Pillow, no downloaded pixels.
Every texture is drawn here or by the calling script. Output goes through glbwrite.GlbWriter.

Frame: glTF metres, +x right, +y up, +z back; a landmark's front faces -z.
"""
from __future__ import annotations

import contextlib
import json
import math
import os
import struct
import sys
import zlib

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from glbwrite import ARRAY_BUFFER, FLOAT, UBYTE, GlbWriter  # noqa: E402

REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
MODELS = os.path.join(REPO, "public", "models")

# ------------------------------------------------------------------ site data


def tile_records(tile):
    with open(os.path.join(REPO, "public", "tiles", "sf", tile + ".collider.json")) as f:
        return json.load(f)


class Terrain:
    """The game's ground (src/sim/world.ts heightOnField) from the committed tile lattices."""

    def __init__(self, tiles):
        self.fields = [tile_records(t)["ground"] for t in tiles]

    def __call__(self, x, z):
        for g in self.fields:
            fx = (x - g["x0"]) / g["cellSizeM"]
            fz = (z - g["z0"]) / g["cellSizeM"]
            if 0 <= fx <= g["nx"] - 1 and 0 <= fz <= g["nz"] - 1:
                ix = min(int(math.floor(fx)), g["nx"] - 2)
                iz = min(int(math.floor(fz)), g["nz"] - 2)
                tx, tz = fx - ix, fz - iz
                h = g["heights"]
                n = g["nx"]
                h00, h10, h01, h11 = h[iz * n + ix], h[iz * n + ix + 1], h[(iz + 1) * n + ix], h[(iz + 1) * n + ix + 1]
                if tx + tz <= 1:
                    return h00 + (h10 - h00) * tx + (h01 - h00) * tz
                return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz)
        return float("nan")


M_PER_DEG_LAT = 110992.5853
M_PER_DEG_LON = 88075.7734
ORIGIN = (37.7955, -122.3937)


def to_latlon(x, z):
    return ORIGIN[0] - z / M_PER_DEG_LAT, ORIGIN[1] + x / M_PER_DEG_LON


class Frame:
    """World (x east, z south) <-> model frame of a landmark placed at (ox, oz) facing heading_deg."""

    def __init__(self, ox, oz, heading_deg):
        self.ox, self.oz = ox, oz
        h = math.radians(heading_deg)
        self.c, self.s = math.cos(h), math.sin(h)

    def to_model(self, x, z):
        dx, dz = x - self.ox, z - self.oz
        return dx * self.c + dz * self.s, -dx * self.s + dz * self.c

    def to_world(self, mx, mz):
        return self.ox + mx * self.c - mz * self.s, self.oz + mx * self.s + mz * self.c


# ------------------------------------------------------------------ images


def png(arr) -> bytes:
    """Encode an HxW, HxWx3 or HxWx4 uint8 array as PNG (Sub or Up filter, whichever is smaller)."""
    a = np.ascontiguousarray(np.clip(arr, 0, 255).astype(np.uint8))
    if a.ndim == 2:
        a = a[:, :, None]
    h, w, c = a.shape
    ctype = {1: 0, 2: 4, 3: 2, 4: 6}[c]
    rows = a.reshape(h, w * c).astype(np.int16)
    sub = rows.copy()
    sub[:, c:] = (rows[:, c:] - rows[:, :-c]) & 255
    up = rows.copy()
    up[1:] = (rows[1:] - rows[:-1]) & 255
    best = None
    for ftype, data in ((1, sub), (2, up)):
        raw = np.concatenate([np.full((h, 1), ftype, np.uint8), data.astype(np.uint8)], 1).tobytes()
        z = zlib.compress(raw, 9)
        if best is None or len(z) < len(best):
            best = z

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, ctype, 0, 0, 0))
            + chunk(b"IDAT", best) + chunk(b"IEND", b""))


def noise(shape, seed, beta=2.0, low=1.0, stretch=(1.0, 1.0)):
    """Tileable fractal noise (spectral synthesis), zero mean, unit deviation."""
    if isinstance(shape, int):
        shape = (shape, shape)
    h, w = shape
    r = np.random.default_rng(seed)
    F = np.fft.fft2(r.standard_normal((h, w)))
    fy = np.fft.fftfreq(h)[:, None] * h * stretch[1]
    fx = np.fft.fftfreq(w)[None, :] * w * stretch[0]
    f = np.sqrt(fx * fx + fy * fy)
    amp = 1.0 / np.maximum(f, low) ** (beta / 2)
    amp[0, 0] = 0
    out = np.real(np.fft.ifft2(F * amp))
    out -= out.mean()
    return out / (out.std() + 1e-9)


def blur(img, sigma):
    """Tileable Gaussian blur (pixels) of a 2D or 3D array."""
    if sigma <= 0:
        return img
    h, w = img.shape[:2]
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.fftfreq(w)[None, :]
    g = np.exp(-2 * (math.pi * sigma) ** 2 * (fx * fx + fy * fy))
    if img.ndim == 2:
        return np.real(np.fft.ifft2(np.fft.fft2(img) * g))
    return np.stack([np.real(np.fft.ifft2(np.fft.fft2(img[..., k]) * g)) for k in range(img.shape[2])], -1)


def normal_map(height, strength):
    """Height (any units, larger = out) -> glTF (OpenGL, +Y up the image) tangent-space normal map."""
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 0.5
    dy = (np.roll(height, 1, 0) - np.roll(height, -1, 0)) * 0.5
    n = np.stack([-dx * strength, -dy * strength, np.ones_like(height)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return ((n * 0.5 + 0.5) * 255 + 0.5).astype(np.uint8)


def srgb8(lin):
    lin = np.clip(lin, 0, 1)
    s = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)
    return (s * 255 + 0.5).astype(np.uint8)


def lin(rgb255):
    c = np.asarray(rgb255, dtype=np.float64) / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def grid_uv(h, w):
    """Pixel-centre coordinates in [0, 1)."""
    v, u = np.mgrid[0:h, 0:w]
    return (u + 0.5) / w, (v + 0.5) / h


def _segment_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = np.clip(((px - ax) * dx + (py - ay) * dy) / max(dx * dx + dy * dy, 1e-12), 0, 1)
    return np.hypot(px - ax - dx * t, py - ay - dy * t), t


def foliage_atlas(size=512, seed=11):
    """RGBA atlas, two cells side by side: a tree-fern frond (left) and a hanging eucalyptus spray
    (right). Base of each cell is its bottom centre; alpha is the cut-out."""
    H, Wc = size, size // 2
    out = np.zeros((H, 2 * Wc, 4), np.float64)
    rng = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:H, 0:Wc]
    py = 1 - (yy + 0.5) / H  # 0 bottom .. 1 top
    px = (xx + 0.5) / Wc  # 0 .. 1
    # fern frond: rachis curving slightly, pinnae on both sides
    leaf = np.zeros((H, Wc))
    shade = np.zeros((H, Wc))
    rach = lambda t: 0.5 + 0.05 * math.sin(t * 2.6)
    for k in range(46):
        t = 0.04 + 0.94 * k / 45
        for side in (-1, 1):
            ln = 0.42 * math.sin(math.pi * min(1, t * 1.06)) ** 0.75 + 0.02
            ang = math.radians(62 + 10 * t)
            ax, ay = rach(t), t
            bx, by = ax + side * ln * math.sin(ang), ay + ln * math.cos(ang) * 0.42
            d, s = _segment_dist(px, py, ax, ay, bx, by)
            wid = 0.020 * (1 - 0.65 * s) * (1.1 - 0.5 * t)
            # serrated edge: small lobes along each pinna
            lob = 0.006 * np.abs(np.sin(s * 38 + k))
            m = d < wid + lob
            leaf = np.maximum(leaf, m)
            shade = np.where(m, 0.75 + 0.35 * s + 0.08 * rng.standard_normal(), shade)
    d, _ = _segment_dist(px, py, 0.5, 0.0, rach(1), 1.0)
    stem = d < 0.007
    leaf = np.maximum(leaf, stem)
    g = np.stack([0.17 * shade, 0.32 * shade, 0.08 * shade], -1)
    g = np.where(stem[..., None], np.array([0.22, 0.17, 0.08]), g)
    out[:, :Wc, :3] = g
    out[:, :Wc, 3] = leaf
    # eucalyptus spray: a twig with long sickle leaves hanging down
    leaf2 = np.zeros((H, Wc))
    col2 = np.zeros((H, Wc, 3))
    twig = [(0.5, 0.02), (0.48, 0.35), (0.53, 0.62), (0.5, 0.95)]
    for (ax, ay), (bx, by) in zip(twig, twig[1:]):
        d, _ = _segment_dist(px, py, ax, ay, bx, by)
        m = d < 0.006
        leaf2 = np.maximum(leaf2, m)
        col2[m] = (0.30, 0.22, 0.15)
    for k in range(13):
        t = 0.12 + 0.82 * k / 12
        side = -1 if k % 2 else 1
        bx = 0.5 + side * (0.10 + 0.05 * rng.random())
        ax, ay = 0.5 + 0.02 * side, t
        ln = 0.30 + 0.08 * rng.random()
        # sickle: two segments drooping
        mx_, my_ = ax + side * ln * 0.45, ay - ln * 0.35
        ex, ey = mx_ + side * ln * 0.15, my_ - ln * 0.55
        for (sx, sy), (tx, ty), w0, w1 in (((ax, ay), (mx_, my_), 0.012, 0.032), ((mx_, my_), (ex, ey), 0.032, 0.004)):
            d, s = _segment_dist(px, py, sx, sy, tx, ty)
            m = d < (w0 + (w1 - w0) * s)
            leaf2 = np.maximum(leaf2, m)
            tone = 0.85 + 0.25 * rng.random()
            col2[m] = np.array([0.20, 0.29, 0.22]) * tone
    out[:, Wc:, :3] = col2
    out[:, Wc:, 3] = leaf2
    # pad colour under transparent texels so mipmaps do not darken the cut edges
    rgb = out[..., :3]
    a = out[..., 3:4]
    fill = blur(rgb * a, 6) / np.maximum(blur(a, 6), 1e-3)
    out[..., :3] = np.where(a > 0.5, rgb, fill)
    img = np.concatenate([srgb8(out[..., :3]), (out[..., 3:] * 255).astype(np.uint8)], -1)
    return img


def value_noise3(P, scale, seed=0):
    """Smooth 3D value noise in [0, 1] at world positions P (N, 3), feature size `scale` metres."""
    q = np.asarray(P, dtype=np.float64) / scale
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)

    def h(ix, iy, iz):
        v = (ix * 73856093) ^ (iy * 19349663) ^ (iz * 83492791) ^ (seed * 2654435761)
        v = (v ^ (v >> 13)) * 1274126177
        return ((v ^ (v >> 16)) & 0xFFFF) / 65535.0

    out = 0.0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
                out = out + w * h(i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz)
    return out


# ------------------------------------------------------------------ geometry helpers


def _norm(v):
    v = np.asarray(v, dtype=np.float64)
    n = np.linalg.norm(v)
    return v / n if n > 1e-12 else v


def rot_y(a):
    c, s = math.cos(a), math.sin(a)
    # Rotation about +y, glTF frame. Positive a turns +x toward -z (counter-clockwise from above).
    return np.array([[c, 0, s, 0], [0, 1, 0, 0], [-s, 0, c, 0], [0, 0, 0, 1]], dtype=np.float64)


def translate(x, y, z):
    m = np.eye(4)
    m[:3, 3] = (x, y, z)
    return m


def scale(sx, sy=None, sz=None):
    m = np.eye(4)
    m[0, 0], m[1, 1], m[2, 2] = sx, sx if sy is None else sy, sx if sz is None else sz
    return m


def polygon_area(pts2):
    a = 0.0
    for i in range(len(pts2)):
        x1, y1 = pts2[i]
        x2, y2 = pts2[(i + 1) % len(pts2)]
        a += x1 * y2 - x2 * y1
    return a / 2


def ccw(pts2):
    """The outline ordered so Kit.wall faces out along every edge (counter-clockwise on the map)."""
    pts2 = [tuple(p) for p in pts2]
    return pts2 if polygon_area([(x, -z) for x, z in pts2]) > 0 else pts2[::-1]


def ear_clip(pts2):
    """Triangulate a simple 2D polygon; returns index triples (counter-clockwise input order kept)."""
    n = len(pts2)
    if n < 3:
        return []
    idx = list(range(n))
    if polygon_area(pts2) < 0:
        idx.reverse()
    tris = []
    P = [tuple(map(float, p)) for p in pts2]

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    def inside(p, a, b, c):
        return cross(a, b, p) >= -1e-12 and cross(b, c, p) >= -1e-12 and cross(c, a, p) >= -1e-12

    guard = 0
    while len(idx) > 3 and guard < 10000:
        guard += 1
        m = len(idx)
        found = False
        for k in range(m):
            i0, i1, i2 = idx[(k - 1) % m], idx[k], idx[(k + 1) % m]
            a, b, c = P[i0], P[i1], P[i2]
            if cross(a, b, c) <= 1e-12:
                continue
            if any(inside(P[j], a, b, c) for j in idx if j not in (i0, i1, i2)):
                continue
            tris.append((i0, i1, i2))
            idx.pop(k)
            found = True
            break
        if not found:
            break
    if len(idx) == 3:
        tris.append(tuple(idx))
    return tris


# ------------------------------------------------------------------ builder


def tangents(P, N, UV, I):
    """Per-vertex glTF tangents (xyz along +u, w the handedness; the bitangent runs up the image)."""
    P = P.astype(np.float64)
    N = N.astype(np.float64)
    st = np.stack([UV[:, 0], -UV[:, 1]], 1).astype(np.float64)
    i0, i1, i2 = I[:, 0], I[:, 1], I[:, 2]
    e1, e2 = P[i1] - P[i0], P[i2] - P[i0]
    d1, d2 = st[i1] - st[i0], st[i2] - st[i0]
    det = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]
    r = np.where(np.abs(det) > 1e-12, 1.0 / np.where(np.abs(det) > 1e-12, det, 1.0), 0.0)[:, None]
    t = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) * r
    b = (e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) * r
    T = np.zeros_like(P)
    B = np.zeros_like(P)
    for k in (i0, i1, i2):
        np.add.at(T, k, t)
        np.add.at(B, k, b)
    T = T - N * np.sum(N * T, 1, keepdims=True)
    bad = np.linalg.norm(T, axis=1) < 1e-9
    if bad.any():
        alt = np.cross(N[bad], np.where(np.abs(N[bad][:, 1:2]) < 0.9, [[0.0, 1.0, 0.0]], [[1.0, 0.0, 0.0]]))
        T[bad] = alt
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    w = np.where(np.sum(np.cross(N, T) * B, 1) < 0, -1.0, 1.0)
    return np.concatenate([T, w[:, None]], 1).astype(np.float32)


class _Batch:
    __slots__ = ("pos", "nrm", "uv", "idx", "count", "flat_ao", "aook")

    def __init__(self):
        self.pos, self.nrm, self.uv, self.idx = [], [], [], []
        self.aook = []  # per appended chunk: (vertex count, True when baked occlusion may land on it)
        self.count = 0
        self.flat_ao = False


class Kit:
    def __init__(self):
        self.w = GlbWriter()
        self.w.gltf["samplers"] = [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}]
        self.batches: dict[int, _Batch] = {}
        self.order: list[int] = []
        self.M = np.eye(4)
        self._stack = []
        self.shade = None  # f(positions (N,3), normals (N,3)) -> rgb (N,3) in 0..1, linear
        self.tile = {}  # material -> (tile_u, tile_v) metres per texture repeat
        # Opt-in baked ambient occlusion (park-polish, 2026-11-30). subdiv: quads and grid rows are cut so no
        # edge is longer than this (metres), so the occlusion has vertices to land on. ao: see bake_ao().
        self.subdiv = None
        self.ao = None
        self.node_extras = {}  # material name -> glTF node extras (for example {"nightLight": True})

    # transforms --------------------------------------------------------------
    @contextlib.contextmanager
    def xf(self, m):
        self._stack.append(self.M)
        self.M = self.M @ m
        try:
            yield
        finally:
            self.M = self._stack.pop()

    def _apply(self, pts):
        p = np.asarray(pts, dtype=np.float64).reshape(-1, 3)
        return p @ self.M[:3, :3].T + self.M[:3, 3]

    def _apply_dir(self, n):
        n = np.asarray(n, dtype=np.float64).reshape(-1, 3) @ self.M[:3, :3].T
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)

    # images / materials ------------------------------------------------------
    def texture(self, arr, name, size=None, q=None):
        """Embed an image as PNG. size: box-filter down to this many pixels across; q: quantise
        every channel to steps of q (keeps the file small where the eye cannot tell)."""
        arr = np.asarray(arr)
        if size is not None and arr.shape[0] > size:
            f = arr.shape[0] // size
            a = arr.astype(np.float64)
            a = a.reshape(size, f, a.shape[1] // f, f, *a.shape[2:]).mean(axis=(1, 3))
            arr = (a + 0.5).astype(np.uint8)
        if q:
            arr = (np.round(arr.astype(np.float64) / q) * q).clip(0, 255).astype(np.uint8)
        g = self.w.gltf
        images = g.setdefault("images", [])
        images.append({"name": name, "bufferView": self.w._view(png(arr), None), "mimeType": "image/png"})
        textures = g.setdefault("textures", [])
        textures.append({"source": len(images) - 1, "sampler": 0})
        return len(textures) - 1

    def material(self, name, color=(255, 255, 255), rough=0.8, metal=0.0, base=None, normal=None,
                 normal_scale=1.0, mr=None, emissive=None, emissive_tex=None, double=False, cutoff=None,
                 tile=(1.0, 1.0), blend=False):
        c = list(lin(color)) + [1.0]
        m = {"name": name, "pbrMetallicRoughness": {"baseColorFactor": [float(v) for v in c],
                                                    "metallicFactor": float(metal), "roughnessFactor": float(rough)}}
        if base is not None:
            m["pbrMetallicRoughness"]["baseColorTexture"] = {"index": base}
        if mr is not None:
            m["pbrMetallicRoughness"]["metallicRoughnessTexture"] = {"index": mr}
        if normal is not None:
            m["normalTexture"] = {"index": normal, "scale": float(normal_scale)}
        if emissive is not None:
            m["emissiveFactor"] = [float(v) for v in emissive]
            if emissive_tex is not None:
                m["emissiveTexture"] = {"index": emissive_tex}
        if double:
            m["doubleSided"] = True
        if blend:
            m["alphaMode"] = "BLEND"
        if cutoff is not None:
            m["alphaMode"] = "MASK"
            m["alphaCutoff"] = float(cutoff)
        self.w.gltf["materials"].append(m)
        mid = len(self.w.gltf["materials"]) - 1
        self.tile[mid] = tile
        return mid

    def _batch(self, mat):
        b = self.batches.get(mat)
        if b is None:
            b = self.batches[mat] = _Batch()
            self.order.append(mat)
        return b

    # primitives --------------------------------------------------------------
    def _face_uv(self, P, n, mat, uv_rot=0.0, uv_off=(0.0, 0.0)):
        tu, tv = self.tile.get(mat, (1.0, 1.0))
        if abs(n[1]) > 0.72:
            u, v = P[:, 0], P[:, 2]
            if uv_rot:
                c, s = math.cos(uv_rot), math.sin(uv_rot)
                u, v = u * c - v * s, u * s + v * c
        else:
            b = np.array([0.0, 1.0, 0.0]) - n * n[1]
            b = _norm(b)
            t = _norm(np.cross(b, n))
            u, v = P @ t, P @ b
        return np.stack([(u + uv_off[0]) / tu, -(v + uv_off[1]) / tv], 1)

    def poly(self, pts, mat, uv=None, flip=False, uv_rot=0.0, uv_off=(0.0, 0.0), face=None):
        """A planar polygon (any simple outline), front side counter-clockwise. face: a direction
        the front must look along (the winding is reversed when it does not)."""
        P = self._apply(pts)
        if flip:
            P = P[::-1]
            if uv is not None:
                uv = list(uv)[::-1]
        if len(P) < 3:
            return
        n = np.zeros(3)
        for i in range(len(P)):
            a, b = P[i], P[(i + 1) % len(P)]
            n += np.array([(a[1] - b[1]) * (a[2] + b[2]), (a[2] - b[2]) * (a[0] + b[0]), (a[0] - b[0]) * (a[1] + b[1])])
        if np.linalg.norm(n) < 1e-10:
            return
        n = _norm(n)
        if face is not None and float(np.dot(n, self._apply_dir(face)[0])) < 0:
            P = P[::-1]
            if uv is not None:
                uv = list(uv)[::-1]
            n = -n
        # project to 2D on the plane for triangulation
        ax = _norm(P[1] - P[0]) if np.linalg.norm(P[1] - P[0]) > 1e-9 else _norm(np.cross(n, [0.31, 0.77, 0.55]))
        ay = np.cross(n, ax)
        q = np.stack([(P - P[0]) @ ax, (P - P[0]) @ ay], 1)
        tris = [(0, k, k + 1) for k in range(1, len(P) - 1)] if len(P) <= 4 and polygon_area(q) > 0 else ear_clip(q)
        UV = np.asarray(uv, dtype=np.float64) if uv is not None else self._face_uv(P, n, mat, uv_rot, uv_off)
        if self.subdiv and len(P) == 4 and len(tris) == 2:
            s_ = self.subdiv
            nu = min(16, max(1, math.ceil(max(np.linalg.norm(P[1] - P[0]), np.linalg.norm(P[2] - P[3])) / s_)))
            nv = min(16, max(1, math.ceil(max(np.linalg.norm(P[3] - P[0]), np.linalg.norm(P[2] - P[1])) / s_)))
            if nu > 1 or nv > 1:
                fu = np.linspace(0, 1, nu + 1)[:, None, None]
                fv = np.linspace(0, 1, nv + 1)[None, :, None]
                bil = lambda Q: ((1 - fu) * (1 - fv) * Q[0] + fu * (1 - fv) * Q[1] + fu * fv * Q[2] + (1 - fu) * fv * Q[3])
                G, GU = bil(P), bil(UV)
                ids = np.arange((nu + 1) * (nv + 1)).reshape(nu + 1, nv + 1)
                a_, b_, c_, d_ = ids[:-1, :-1], ids[1:, :-1], ids[1:, 1:], ids[:-1, 1:]
                tri = np.concatenate([np.stack([a_, b_, c_], -1).reshape(-1, 3), np.stack([a_, c_, d_], -1).reshape(-1, 3)])
                b = self._batch(mat)
                b.pos.append(G.reshape(-1, 3))
                b.nrm.append(np.repeat(n[None], (nu + 1) * (nv + 1), 0))
                b.uv.append(GU.reshape(-1, 2))
                b.idx.append(tri + b.count)
                b.aook.append(((nu + 1) * (nv + 1), True))
                b.count += (nu + 1) * (nv + 1)
                return
        b = self._batch(mat)
        b.pos.append(P)
        b.nrm.append(np.repeat(n[None], len(P), 0))
        b.uv.append(UV)
        b.idx.append(np.asarray(tris, dtype=np.int64).reshape(-1, 3) + b.count)
        # a large polygon drawn as a few long triangles cannot carry occlusion: keep it unshaded
        big = self.subdiv is not None and abs(polygon_area(q)) > 4 * self.subdiv ** 2 and not (len(P) == 4 and len(tris) == 2)
        b.aook.append((len(P), not big))
        b.count += len(P)

    def quad(self, a, b, c, d, mat, **kw):
        self.poly([a, b, c, d], mat, **kw)

    def flat(self, pts2, y, mat, down=False):
        """A horizontal polygon from (x, z) points at height y, facing up (or down)."""
        self.poly([(x, y, z) for x, z in pts2], mat, face=(0, -1 if down else 1, 0))

    def walls(self, pts2, y0, y1, mat, **kw):
        """Walls round an outline, all facing out."""
        pts2 = ccw(pts2)
        for i in range(len(pts2)):
            self.wall(pts2[i], pts2[(i + 1) % len(pts2)], y0, y1, mat, **kw)

    def grid(self, G, mat, smooth=True, uv=None, flip=False, closed_u=False):
        """A (nu+1, nv+1, 3) surface. Normal = d/du x d/dv (flip to invert). uv: (nu+1, nv+1, 2) or None."""
        G = np.asarray(G, dtype=np.float64)
        if self.subdiv and G.shape[1] > 1:
            # cut long profile rows (a column shaft) so the baked occlusion has vertices along them
            seg = np.linalg.norm(np.diff(G, axis=1), axis=2).max(0)
            cuts = [max(1, min(16, math.ceil(L / self.subdiv))) for L in seg]
            if max(cuts) > 1:
                cols, uvs = [G[:, :1]], [] if uv is None else [np.asarray(uv)[:, :1]]
                for j, k in enumerate(cuts):
                    for t in range(1, k + 1):
                        f = t / k
                        cols.append(G[:, j:j + 1] * (1 - f) + G[:, j + 1:j + 2] * f)
                        if uv is not None:
                            U_ = np.asarray(uv)
                            uvs.append(U_[:, j:j + 1] * (1 - f) + U_[:, j + 1:j + 2] * f)
                G = np.concatenate(cols, 1)
                if uv is not None:
                    uv = np.concatenate(uvs, 1)
        nu, nv = G.shape[0] - 1, G.shape[1] - 1
        P = self._apply(G.reshape(-1, 3)).reshape(G.shape)
        if uv is None:
            du = np.linalg.norm(np.diff(P, axis=0), axis=2)
            dv = np.linalg.norm(np.diff(P, axis=1), axis=2)
            u = np.concatenate([np.zeros((1, nv + 1)), np.cumsum(du, 0)], 0)
            v = np.concatenate([np.zeros((nu + 1, 1)), np.cumsum(dv, 1)], 1)
            tu, tv = self.tile.get(mat, (1.0, 1.0))
            uv = np.stack([u / tu, -v / tv], -1)
        b = self._batch(mat)
        if smooth:
            if closed_u:
                du_ = np.roll(P, -1, 0) - np.roll(P, 1, 0)
                du_[0] = P[1] - P[-2]
                du_[-1] = du_[0]
            else:
                du_ = np.gradient(P, axis=0)
            dv_ = np.gradient(P, axis=1)
            N = np.cross(du_, dv_)
            if flip:
                N = -N
            # poles and pinched rows have no tangent: borrow the neighbours' normals
            for _ in range(3):
                zero = np.linalg.norm(N, axis=2) < 1e-9
                if not zero.any():
                    break
                fill = np.roll(N, 1, 1) + np.roll(N, -1, 1) + np.roll(N, 1, 0) + np.roll(N, -1, 0)
                N[zero] = fill[zero]
            zero = np.linalg.norm(N, axis=2) < 1e-9
            N[zero] = (0.0, 1.0, 0.0)
            N /= np.maximum(np.linalg.norm(N, axis=2, keepdims=True), 1e-12)
            ids = np.arange((nu + 1) * (nv + 1)).reshape(nu + 1, nv + 1) + b.count
            a, c_, d, e = ids[:-1, :-1], ids[1:, :-1], ids[1:, 1:], ids[:-1, 1:]
            if flip:
                tri = np.concatenate([np.stack([a, d, c_], -1).reshape(-1, 3), np.stack([a, e, d], -1).reshape(-1, 3)])
            else:
                tri = np.concatenate([np.stack([a, c_, d], -1).reshape(-1, 3), np.stack([a, d, e], -1).reshape(-1, 3)])
            b.pos.append(P.reshape(-1, 3))
            b.nrm.append(N.reshape(-1, 3))
            b.uv.append(np.asarray(uv).reshape(-1, 2))
            b.idx.append(tri)
            b.aook.append(((nu + 1) * (nv + 1), True))
            b.count += (nu + 1) * (nv + 1)
        else:
            UV = np.asarray(uv)
            for i in range(nu):
                for j in range(nv):
                    q = [P[i, j], P[i + 1, j], P[i + 1, j + 1], P[i, j + 1]]
                    quv = [UV[i, j], UV[i + 1, j], UV[i + 1, j + 1], UV[i, j + 1]]
                    if flip:
                        q, quv = q[::-1], quv[::-1]
                    with self.xf(np.linalg.inv(self.M)):
                        self.poly(q, mat, uv=quv)

    def prism(self, outline, y0, y1, wall, top=None, bottom=None, uv_off=(0.0, 0.0)):
        """Vertical extrusion of an (x, z) outline between heights y0 and y1, walls facing out."""
        pts = [tuple(p) for p in outline]
        # outline is in (x, z); polygon_area on (x, -z) is positive when counter-clockwise seen from above
        ccw = polygon_area([(x, -z) for x, z in pts]) > 0
        if not ccw:
            pts = pts[::-1]
        n = len(pts)
        for i in range(n):
            (x0, z0), (x1, z1) = pts[i], pts[(i + 1) % n]
            if math.hypot(x1 - x0, z1 - z0) < 1e-6:
                continue
            self.poly([(x0, y0, z0), (x1, y0, z1), (x1, y1, z1), (x0, y1, z0)], wall, uv_off=uv_off)
        if top is not None:
            self.poly([(x, y1, z) for x, z in pts], top, flip=True)
        if bottom is not None:
            self.poly([(x, y0, z) for x, z in pts], bottom)

    def box(self, x0, y0, z0, x1, y1, z1, mat, top=None, bottom=False, sides=None):
        top = mat if top is None else top
        self.prism([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], y0, y1, mat if sides is None else sides, top, mat if bottom else None)

    def cylinder(self, cx, cz, r, y0, y1, seg, mat, cap=None, r1=None, phase=0.0):
        r1 = r if r1 is None else r1
        a = np.linspace(0, 2 * math.pi, seg + 1) + phase
        G = np.zeros((seg + 1, 2, 3))
        G[:, 0] = np.stack([cx + r * np.cos(a), np.full_like(a, y0), cz - r * np.sin(a)], 1)
        G[:, 1] = np.stack([cx + r1 * np.cos(a), np.full_like(a, y1), cz - r1 * np.sin(a)], 1)
        self.grid(G, mat, smooth=True, closed_u=True)
        if cap is not None:
            self.poly([(cx + r1 * math.cos(t), y1, cz - r1 * math.sin(t)) for t in a[:-1]], cap)

    def lathe(self, profile, seg, mat, cx=0.0, cz=0.0, a0=0.0, a1=2 * math.pi, smooth=True):
        """Revolve [(r, y), ...] (bottom to top) about the vertical through (cx, cz); faces outward."""
        a = np.linspace(a0, a1, seg + 1)
        G = np.zeros((seg + 1, len(profile), 3))
        for j, (r, y) in enumerate(profile):
            G[:, j] = np.stack([cx + r * np.cos(a), np.full_like(a, y), cz - r * np.sin(a)], 1)
        closed = abs((a1 - a0) - 2 * math.pi) < 1e-9
        self.grid(G, mat, smooth=smooth, closed_u=closed)

    def tube(self, p0, p1, r0, r1, seg, mat, cap=False):
        p0, p1 = np.asarray(p0, float), np.asarray(p1, float)
        axis = p1 - p0
        L = np.linalg.norm(axis)
        if L < 1e-9:
            return
        w = axis / L
        u = _norm(np.cross(w, [0, 1, 0] if abs(w[1]) < 0.9 else [1, 0, 0]))
        v = np.cross(w, u)
        a = np.linspace(0, 2 * math.pi, seg + 1)
        G = np.zeros((seg + 1, 2, 3))
        for j, (p, r) in enumerate(((p0, r0), (p1, r1))):
            G[:, j] = p + r * (np.cos(a)[:, None] * u + np.sin(a)[:, None] * v)
        self.grid(G, mat, smooth=True, closed_u=True, flip=True)
        if cap:
            self.poly([p1 + r1 * (math.cos(t) * u + math.sin(t) * v) for t in a[:-1]], mat)

    def ellipsoid(self, c, r, seg, rings, mat, y_cut=None):
        cx, cy, cz = c
        rx, ry, rz = r
        th = np.linspace(0, 2 * math.pi, seg + 1)
        lo = -math.pi / 2 if y_cut is None else math.asin(max(-1, min(1, (y_cut - cy) / ry)))
        ph = np.linspace(lo, math.pi / 2, rings + 1)
        G = np.zeros((seg + 1, rings + 1, 3))
        for j, p in enumerate(ph):
            G[:, j] = np.stack([cx + rx * math.cos(p) * np.cos(th), np.full_like(th, cy + ry * math.sin(p)),
                                cz - rz * math.cos(p) * np.sin(th)], 1)
        self.grid(G, mat, smooth=True, closed_u=True)

    def wall(self, p0, p1, y0, y1, mat, openings=(), glass=None, depth=0.35, reveal=None, cell=None):
        """A vertical wall from p0 = (x, z) to p1, outward normal = (p1 - p0) x up. openings:
        (u0, u1, v0, v1) with u metres from p0 and v absolute heights; each gets reveals of `depth`
        (material `reveal`, default the wall's) and a `glass` pane at the back."""
        p0, p1 = np.asarray(p0, float), np.asarray(p1, float)
        d = p1 - p0
        L = float(np.linalg.norm(d))
        if L < 1e-6:
            return
        t = d / L
        n = np.array([-t[1], t[0]])  # outward in (x, z)
        reveal = mat if reveal is None else reveal
        ops = sorted([tuple(o) for o in openings if o[1] > o[0] and o[3] > o[2]], key=lambda o: o[0])
        cuts = sorted({0.0, L, *[min(max(o[0], 0), L) for o in ops], *[min(max(o[1], 0), L) for o in ops]})

        def P(u, y, inset=0.0):
            q = p0 + t * u - n * inset
            return (q[0], y, q[1])

        def rect(a_, b_, ya, yb):
            # split into cells (cell = (du, dv) metres) so vertex shading can carry a large image
            if cell is None:
                self.quad(P(a_, ya), P(b_, ya), P(b_, yb), P(a_, yb), mat)
                return
            nu_ = max(1, int(math.ceil((b_ - a_) / cell[0] - 1e-6)))
            nv_ = max(1, int(math.ceil((yb - ya) / cell[1] - 1e-6)))
            for i_ in range(nu_):
                for j_ in range(nv_):
                    u0_, u1_ = a_ + (b_ - a_) * i_ / nu_, a_ + (b_ - a_) * (i_ + 1) / nu_
                    v0_, v1_ = ya + (yb - ya) * j_ / nv_, ya + (yb - ya) * (j_ + 1) / nv_
                    self.quad(P(u0_, v0_), P(u1_, v0_), P(u1_, v1_), P(u0_, v1_), mat)

        for a, b in zip(cuts, cuts[1:]):
            if b - a < 1e-6:
                continue
            m = (a + b) / 2
            holes = sorted([(o[2], o[3]) for o in ops if o[0] <= m <= o[1]])
            y = y0
            for h0, h1 in holes:
                if h0 > y:
                    rect(a, b, y, min(h0, y1))
                y = max(y, h1)
            if y < y1:
                rect(a, b, y, y1)
        for op in ops:
            u0, u1, v0, v1 = op[:4]
            if len(op) > 4 and op[4] == "open":
                continue  # a plain cut: whatever builds the opening closes it
            u0, u1 = max(u0, 0), min(u1, L)
            # jambs, sill, head (all face into the opening), then the pane
            self.quad(P(u0, v0), P(u0, v0, depth), P(u0, v1, depth), P(u0, v1), reveal)
            self.quad(P(u1, v1), P(u1, v1, depth), P(u1, v0, depth), P(u1, v0), reveal)
            self.quad(P(u1, v0), P(u1, v0, depth), P(u0, v0, depth), P(u0, v0), reveal)
            self.quad(P(u0, v1), P(u0, v1, depth), P(u1, v1, depth), P(u1, v1), reveal)
            if glass is not None:
                self.quad(P(u0, v0, depth), P(u1, v0, depth), P(u1, v1, depth), P(u0, v1, depth), glass)

    def ring(self, outer, inner, y, mat, down=False):
        """Flat band between two outlines with the same vertex count, at height y."""
        k = len(outer)
        for i in range(k):
            j = (i + 1) % k
            q = [(outer[i][0], y, outer[i][1]), (outer[j][0], y, outer[j][1]), (inner[j][0], y, inner[j][1]), (inner[i][0], y, inner[i][1])]
            nrm_up = ((q[1][2] - q[0][2]) * (q[2][0] - q[0][0]) - (q[1][0] - q[0][0]) * (q[2][2] - q[0][2])) > 0
            if nrm_up == down:
                q = q[::-1]
            self.poly(q, mat)

    # plants (foliage_atlas cells) ---------------------------------------------
    def frond(self, base, direction, length, width, droop, mat, cell=0, twist=0.0):
        """One arching card: two bent quads from base along direction (x, z) with a droop."""
        bx, by, bz = base
        dx, dz = direction
        L = math.hypot(dx, dz) or 1.0
        dx, dz = dx / L, dz / L
        sx, sz = -dz, dx  # side
        u0, u1 = (0.0, 0.5) if cell == 0 else (0.5, 1.0)
        pts = []
        for k, t in enumerate((0.0, 0.5, 1.0)):
            r = length * t
            y = by + length * 0.55 * math.sin(t * 1.4) - droop * t * t
            cx, cz = bx + dx * r, bz + dz * r
            tw = twist * t
            hw = width * 0.5
            pts.append(((cx - sx * hw, y - tw, cz - sz * hw), (cx + sx * hw, y + tw, cz + sz * hw), 1.0 - t))
        for (a0, a1, v0), (b0, b1, v1) in zip(pts, pts[1:]):
            self.poly([a0, a1, b1, b0], mat, uv=[(u0, v0), (u1, v0), (u1, v1), (u0, v1)])

    def tree_fern(self, x, y, z, trunk_h, trunk_mat, leaf_mat, rng, fronds=11):
        self.tube((x, y, z), (x + 0.1 * rng.standard_normal(), y + trunk_h, z + 0.1 * rng.standard_normal()), 0.16, 0.13, 7, trunk_mat)
        top = (x, y + trunk_h, z)
        for k in range(fronds):
            a = k * 2.39996 + rng.random() * 0.4
            self.frond(top, (math.cos(a), math.sin(a)), 2.3 + 0.8 * rng.random(), 1.1, 1.3 + 0.4 * rng.random(), leaf_mat, 0)

    def eucalyptus(self, x, y, z, h, bark, leaf, rng, sprays=26, reach=None):
        lean = (0.04 * rng.standard_normal(), 0.04 * rng.standard_normal())
        top = (x + lean[0] * h, y + h, z + lean[1] * h)
        self.tube((x, y, z), top, 0.22 + 0.01 * h, 0.07, 8, bark)
        for k in range(sprays):
            t = 0.45 + 0.55 * rng.random()
            a = rng.random() * 2 * math.pi
            r = (1.0 - t) * h * 0.22 + 0.8
            if reach is not None:
                r = min(r, reach)
            cx = x + lean[0] * h * t + math.cos(a) * r
            cz = z + lean[1] * h * t + math.sin(a) * r
            cy = y + h * t
            if k % 3 == 0:
                self.tube((x + lean[0] * h * t, cy - 0.8, z + lean[1] * h * t), (cx, cy, cz), 0.05, 0.02, 4, bark)
            # hanging spray: card pointing down, slightly outward
            w = 1.1 + 0.4 * rng.random()
            ln = 1.6 + 0.6 * rng.random()
            sx, sz = -math.sin(a) * w / 2, math.cos(a) * w / 2
            ox, oz = math.cos(a) * 0.35, math.sin(a) * 0.35
            self.poly([(cx - sx, cy, cz - sz), (cx + sx, cy, cz + sz), (cx + sx + ox, cy - ln, cz + sz + oz), (cx - sx + ox, cy - ln, cz - sz + oz)],
                      leaf, uv=[(0.5, 0.0), (1.0, 0.0), (1.0, 1.0), (0.5, 1.0)])

    # output ------------------------------------------------------------------
    def bake_ao(self, rays=40, dist=3.0, strength=0.85, floor=0.0, skip=(), only=None, gamma=1.0):
        """Ask write() to bake ambient occlusion into the vertex colour (multiplied with shade()).
        rays per vertex over the hemisphere (cosine weighted), occluders within `dist` metres count,
        nearer ones more. floor: a horizontal ground plane at this height also occludes (None: none).
        skip: material names that get no occlusion; only: if given, the only names that get it.
        Needs Blender's mathutils (run the script in headless Blender)."""
        self.ao = dict(rays=rays, dist=dist, strength=strength, floor=floor, skip=set(skip), only=None if only is None else set(only), gamma=gamma)

    def _bake_ao(self):
        from mathutils import Vector
        from mathutils.bvhtree import BVHTree
        cfg = self.ao
        verts, faces = [], []
        for mat in self.order:
            b = self.batches[mat]
            if not b.count:
                continue
            P = np.concatenate(b.pos)
            I = np.concatenate(b.idx)
            base = len(verts)
            verts.extend(map(tuple, P.tolist()))
            faces.extend((I + base).tolist())
        if cfg["floor"] is not None:
            allp = np.asarray(verts)
            lo, hi = allp.min(0) - 20, allp.max(0) + 20
            y = cfg["floor"]
            base = len(verts)
            verts += [(lo[0], y, lo[2]), (hi[0], y, lo[2]), (hi[0], y, hi[2]), (lo[0], y, hi[2])]
            faces += [[base, base + 1, base + 2], [base, base + 2, base + 3]]
        tree = BVHTree.FromPolygons(verts, faces, all_triangles=True)
        # fixed cosine-weighted hemisphere directions about +z (golden spiral)
        R = cfg["rays"]
        k = np.arange(R) + 0.5
        r = np.sqrt(k / R)
        th = k * math.pi * (3 - math.sqrt(5))
        H = np.stack([r * np.cos(th), r * np.sin(th), np.sqrt(np.maximum(0, 1 - r * r))], 1)
        out = {}
        D = cfg["dist"]
        for mat in self.order:
            b = self.batches[mat]
            name = self.w.gltf["materials"][mat]["name"]
            if not b.count or name in cfg["skip"] or (cfg["only"] is not None and name not in cfg["only"]):
                continue
            P = np.concatenate(b.pos)
            N = np.concatenate(b.nrm)
            N = N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
            occ = np.zeros(len(P))
            cache = {}
            for i in range(len(P)):
                key = (round(P[i, 0], 3), round(P[i, 1], 3), round(P[i, 2], 3), round(N[i, 0], 2), round(N[i, 1], 2), round(N[i, 2], 2))
                if key in cache:
                    occ[i] = cache[key]
                    continue
                n = N[i]
                t = np.cross(n, (0.0, 1.0, 0.0) if abs(n[1]) < 0.9 else (1.0, 0.0, 0.0))
                t /= np.linalg.norm(t)
                bt = np.cross(n, t)
                dirs = H[:, :1] * t + H[:, 1:2] * bt + H[:, 2:] * n
                o = Vector((P[i] + n * 0.015).tolist())
                acc = 0.0
                for d in dirs:
                    hit = tree.ray_cast(o, Vector(d.tolist()), D)
                    if hit[0] is not None:
                        acc += 1.0 - (hit[3] / D) ** 2
                v = acc / R
                cache[key] = v
                occ[i] = v
            ok = np.concatenate([np.full(n_, f_) for n_, f_ in b.aook]) if b.aook else np.ones(len(P), bool)
            if len(ok) == len(P):
                occ = np.where(ok, occ, 0.0)
            k_ = 1.0 - cfg["strength"] * np.clip(occ, 0, 1) ** cfg["gamma"]
            out[mat] = k_
            print(f"[ggp] ao {name}: {len(P)} vertices, mean {k_.mean():.3f}, min {k_.min():.3f}")
        return out

    def triangles(self):
        return sum(sum(len(t) for t in b.idx) for b in self.batches.values())

    def write(self, filename, root_name, extras=None, node_names=None, budget=None):
        w = self.w
        children = []
        tris = 0
        occl = self._bake_ao() if self.ao is not None else {}
        for mat in self.order:
            b = self.batches[mat]
            if not b.count:
                continue
            P = np.concatenate(b.pos).astype(np.float32)
            N = np.concatenate(b.nrm).astype(np.float32)
            UV = np.concatenate(b.uv).astype(np.float32)
            I = np.concatenate(b.idx).astype(np.uint32)
            tris += len(I)
            attrs = {"TEXCOORD_0": (UV, FLOAT, False)}
            if "normalTexture" in w.gltf["materials"][mat]:
                attrs["TANGENT"] = (tangents(P, N, UV, I), FLOAT, False)
            col = None
            if self.shade is not None:
                col = np.clip(self.shade(P.astype(np.float64), N.astype(np.float64), mat), 0, 1)
            if self.ao is not None and mat in occl:
                k = occl[mat]
                col = (np.ones((len(P), 3)) if col is None else col) * k[:, None]
            if col is not None:
                rgba = np.concatenate([col, np.ones((len(col), 1))], 1)
                attrs["COLOR_0"] = ((rgba * 255 + 0.5).astype(np.uint8), UBYTE, True)
            name = w.gltf["materials"][mat]["name"]
            node_name = (node_names or {}).get(name, name)
            mesh = w.mesh(node_name, P, N, I, mat, extra_attributes=attrs)
            children.append(w.node(node_name, mesh=mesh, **({"extras": self.node_extras[name]} if name in self.node_extras else {})))
        if budget is not None and tris > budget:
            raise SystemExit(f"{filename}: {tris} triangles exceeds budget {budget}")
        w.node(root_name, children=children, extras=extras, root=True)
        path = os.path.join(MODELS, filename)
        w.write(path)
        allp = np.concatenate([np.concatenate(self.batches[m].pos) for m in self.order if self.batches[m].count])
        lo, hi = allp.min(0), allp.max(0)
        print(f"[ggp] wrote {os.path.relpath(path, REPO)}: {tris} triangles, {len(children)} materials, "
              f"size {hi[0]-lo[0]:.1f} x {hi[1]-lo[1]:.1f} x {hi[2]-lo[2]:.1f} m (y {lo[1]:.2f}..{hi[1]:.2f}), "
              f"{os.path.getsize(path)//1024} KiB")
        return path
