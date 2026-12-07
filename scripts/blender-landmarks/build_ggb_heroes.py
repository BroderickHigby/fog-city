"""Build the Golden Gate Bridge authored F_UV0_MAPS hero GLBs (Blender 5.1+ / Cycles).

Usage (headless):
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/blender-landmarks/build_ggb_heroes.py -- [name ...] [--renders DIR] [--no-build]

Authored hero assets (public/assets/landmarks/golden-gate/):
  1. ggb_art_deco_lamp.glb        - 1937 stepped Art Deco fluted light standard, ribbed
                                    cast-iron plinth, stepped finial, cantilevered arm &
                                    prismatic amber glass globe (cleanly shrouding
                                    eo_landmarks::golden_gate::lamp_standard at head=10.0m).
  2. ggb_emergency_callbox.glb    - Golden Gate safety-yellow / crisis-red helpline &
                                    motorist call box on bolted stanchion with recessed
                                    handset door seam, weathered enamel & stainless plate.
  3. ggb_cable_collar_band.glb    - Cast-steel main-cable suspender band (r_cable=0.462m)
                                    with riveted end collar flanges, recessed hex bolts,
                                    and marine salt-air wear.
  4. ggb_walkway_plaque_bench.glb - Historic 1937 cast-bronze dedication plaque on stepped
                                    Art Deco stanchion + weathered timber/cast-iron tower
                                    overlook bench + brushed stainless outrigger brackets.

Material pipeline:
  * Samples native 4K (4096x4096) CC0-1.0 scanned PBR maps from EO_CC0_ROOT / external/cc0:
      - polyhaven/blue_metal_plate (4K diff/nor_gl/arm)     : cast steel & micro-pitting
      - polyhaven/painted_metal_shutter (4K diff/nor_gl/arm): weathered marine enamel paint
      - ambientcg/Metal009 (4K Color/NormalGL/Roughness)    : brushed stainless & bronze base
      - ambientcg/Planks010 (4K Color/NormalGL/Roughness/AO): weathered overlook bench timber
  * Combines triplanar-sampled 4K CC0 scanned surface detail with Cycles float32 bakes
    (paint ID, object position, normal, Ambient Occlusion, Bevel curvature edge mask) and
    deterministic architectural micro-relief (Art Deco fluting, cast-steel micro-rivets,
    handset door seams, embossed bronze inscription borders, prismatic glass flutes).
  * Exports glTF 2.0 Y-up GLBs with a single `body` PBR material carrying 1024x1024
    baseline-JPEG albedo (sRGB), tangent-space normal (Non-Color), and ORM
    (R=AO, G=roughness, B=metalness, Non-Color) maps matching `eo_render::authored::Uv0HeroLibrary`.
  * Audits every exported GLB and writes SHA-256 provenance to
    `public/assets/landmarks/golden-gate/ggb-heroes.provenance.json`.
"""

import bpy
import hashlib
import json
import math
import os
import struct
import subprocess
import sys
import zlib

import numpy as np
from mathutils import Matrix, Quaternion, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SCRIPT = os.path.abspath(__file__)
OUT_DIR = os.path.join(ROOT, 'public', 'assets', 'landmarks', 'golden-gate')
PROVENANCE_PATH = os.path.join(OUT_DIR, 'ggb-heroes.provenance.json')

ATLAS_PX = 1024
JPEG_QUALITY = 90
BAKE_MARGIN = 8
SHARP_ANGLE = math.radians(44.0)
TAU = math.tau
PI = math.pi


# ============================================================================ CC0 4K texture loader

def discover_cc0_root():
    candidates = [
        os.environ.get('EO_CC0_ROOT', ''),
        os.path.join(ROOT, 'external', 'cc0'),
    ]
    # When invoked from a git worktree, also check the shared main repository's external/cc0.
    try:
        common_dir = subprocess.check_output(
            ['git', 'rev-parse', '--git-common-dir'],
            cwd=ROOT,
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
        if common_dir:
            common_abs = os.path.abspath(os.path.join(ROOT, common_dir))
            candidates.append(os.path.join(os.path.dirname(common_abs), 'external', 'cc0'))
    except (OSError, subprocess.SubprocessError):
        pass
    for path in candidates:
        if path and os.path.isdir(path):
            return path
    return None


CC0_SOURCES = {
    'cast_steel': {
        'id': 'polyhaven/blue_metal_plate',
        'license': 'CC0-1.0',
        'resolution': '4K',
        'albedo': 'polyhaven/blue_metal_plate/blue_metal_plate_diff_4k.jpg',
        'normal': 'polyhaven/blue_metal_plate/blue_metal_plate_nor_gl_4k.jpg',
        'arm':    'polyhaven/blue_metal_plate/blue_metal_plate_arm_4k.jpg',
    },
    'marine_paint': {
        'id': 'polyhaven/painted_metal_shutter',
        'license': 'CC0-1.0',
        'resolution': '4K',
        'albedo': 'polyhaven/painted_metal_shutter/painted_metal_shutter_diff_4k.jpg',
        'normal': 'polyhaven/painted_metal_shutter/painted_metal_shutter_nor_gl_4k.jpg',
        'arm':    'polyhaven/painted_metal_shutter/painted_metal_shutter_arm_4k.jpg',
    },
    'stainless': {
        'id': 'ambientcg/Metal009',
        'license': 'CC0-1.0',
        'resolution': '4K',
        'albedo':    'ambientcg/Metal009/x/Metal009_4K-JPG_Color.jpg',
        'normal':    'ambientcg/Metal009/x/Metal009_4K-JPG_NormalGL.jpg',
        'roughness': 'ambientcg/Metal009/x/Metal009_4K-JPG_Roughness.jpg',
    },
    'timber': {
        'id': 'ambientcg/Planks010',
        'license': 'CC0-1.0',
        'resolution': '4K',
        'albedo':    'ambientcg/Planks010/x/Planks010_4K-JPG_Color.jpg',
        'normal':    'ambientcg/Planks010/x/Planks010_4K-JPG_NormalGL.jpg',
        'roughness': 'ambientcg/Planks010/x/Planks010_4K-JPG_Roughness.jpg',
        'ao':        'ambientcg/Planks010/x/Planks010_4K-JPG_AmbientOcclusion.jpg',
    },
}

_CC0_CACHE = {}
_CC0_PROVENANCE = {}


def _load_image_np(abs_path, colorspace='Non-Color'):
    """Load a 4K CC0 image through Blender into an (H, W, 3) float32 numpy array."""
    img = bpy.data.images.load(abs_path, check_existing=False)
    img.colorspace_settings.name = colorspace
    w, h = img.size[0], img.size[1]
    buf = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(buf)
    arr = buf.reshape(h, w, 4)[:, :, :3].copy()
    bpy.data.images.remove(img)
    return arr, (w, h)


def get_cc0_pack(cc0_root, key):
    """Load & cache native 4K CC0 PBR maps for `key` (returns dict of numpy arrays + provenance)."""
    if key in _CC0_CACHE:
        return _CC0_CACHE[key]
    spec = CC0_SOURCES[key]
    pack = {}
    prov_files = {}
    if cc0_root is not None:
        for role in ('albedo', 'normal', 'arm', 'roughness', 'ao'):
            rel = spec.get(role)
            if not rel:
                continue
            full = os.path.join(cc0_root, rel)
            if not os.path.isfile(full):
                raise FileNotFoundError(f'required 4K CC0 texture missing: {full}')
            cs = 'sRGB' if role == 'albedo' else 'Non-Color'
            arr, dims = _load_image_np(full, colorspace=cs)
            assert dims[0] >= 4096 and dims[1] >= 4096, f'{full}: expected >= 4K, got {dims}'
            pack[role] = arr
            prov_files[role] = {
                'relPath': rel,
                'size': [dims[0], dims[1]],
                'sha256': hashlib.sha256(open(full, 'rb').read()).hexdigest(),
            }
        # Derive a scalar micro-height proxy from normal map slope + albedo luma contrast
        if 'normal' in pack:
            n = pack['normal']
            # NormalGL green/red deviations capture real scanned surface micro-relief
            pack['relief'] = ((n[:, :, 0] - 0.5) * 0.65 + (n[:, :, 1] - 0.5) * 0.65).astype(np.float32)
        if 'albedo' in pack:
            a = pack['albedo']
            luma = 0.2126 * a[:, :, 0] + 0.7152 * a[:, :, 1] + 0.0722 * a[:, :, 2]
            pack['luma_var'] = (luma - float(luma.mean())).astype(np.float32)
        if 'arm' in pack:
            pack['ao_map'] = pack['arm'][:, :, 0]
            pack['rough_map'] = pack['arm'][:, :, 1]
        else:
            if 'roughness' in pack:
                pack['rough_map'] = pack['roughness'][:, :, 0]
            if 'ao' in pack:
                pack['ao_map'] = pack['ao'][:, :, 0]
    _CC0_PROVENANCE[key] = {
        'id': spec['id'],
        'license': spec['license'],
        'resolution': spec['resolution'],
        'files': prov_files,
    }
    _CC0_CACHE[key] = pack
    return pack


def sample_triplanar_4k(arr, P, N, tile_per_m):
    """Fast deterministic triplanar lookup directly into a native 4096x4096 numpy array."""
    h, w = arr.shape[0], arr.shape[1]
    an = np.abs(N)
    # Sharp triplanar blend weights
    w3 = np.power(an + 1e-4, 4.0)
    w3 /= np.sum(w3, axis=1, keepdims=True)

    def lookup(u, v):
        ix = np.mod(np.floor(u * tile_per_m * w).astype(np.int64), w)
        iy = np.mod(np.floor(v * tile_per_m * h).astype(np.int64), h)
        return arr[iy, ix]

    sx = lookup(P[:, 2], P[:, 1])
    sy = lookup(P[:, 0], P[:, 2])
    sz = lookup(P[:, 0], P[:, 1])
    if arr.ndim == 3:
        return sx * w3[:, 0:1] + sy * w3[:, 1:2] + sz * w3[:, 2:3]
    return sx * w3[:, 0] + sy * w3[:, 1] + sz * w3[:, 2]


# ============================================================================ paint palette
# Authentic Golden Gate Bridge materials referencing >= 4K CC0 PBR maps:
#   International Orange: #C0362C (goldengate.org screen equivalent; warm vermilion-red marine steel)
#   Weathered steel highlight / salt chalking / cast-iron micro-rivets / brushed stainless / bronze /
#   prismatic amber glass / safety-yellow & crisis-red callbox enamel / weathered redwood bench slats.

P = dict
PAINTS = {
    'intl_orange':       P(c='#C0362C', r=0.50, m=0.14, cc0='cast_steel', tile=0.42, mottle=0.14,
                           salt=0.22, rust=0.15, grime=0.34, wear=0.38, wear_col='#8D473C', wear_metal=0.68,
                           flute=0.45),
    'intl_orange_cast':  P(c='#B53229', r=0.56, m=0.18, cc0='cast_steel', tile=0.55, mottle=0.16,
                           salt=0.26, rust=0.22, grime=0.40, wear=0.42, wear_col='#86463B', wear_metal=0.72,
                           collar_rivets=0.55),
    'intl_orange_trim':  P(c='#CA3E32', r=0.44, m=0.16, cc0='cast_steel', tile=0.50, mottle=0.12,
                           salt=0.16, rust=0.10, grime=0.18, wear=0.44, wear_col='#DC725A', wear_metal=0.52,
                           flute=0.35),
    'amber_prismatic':   P(c='#ECAF3A', r=0.13, m=0.02, cc0='stainless', tile=0.90, mottle=0.05,
                           prism=0.92, wear=0.12, wear_col='#FFD97E'),
    'cast_steel_band':   P(c='#B8342A', r=0.52, m=0.24, cc0='cast_steel', tile=0.65, mottle=0.14,
                           salt=0.30, rust=0.26, grime=0.20, wear=0.48, wear_col='#8E5246', wear_metal=0.80,
                           band_detail=0.95),
    'hex_bolt_galv':     P(c='#7A7F84', r=0.40, m=0.88, cc0='stainless', tile=1.40, mottle=0.12,
                           rust=0.22, wear=0.54, wear_col='#B5BABF', wear_metal=0.96),
    'callbox_yellow':    P(c='#DF9F1A', r=0.36, m=0.08, cc0='cast_steel', tile=0.65, mottle=0.12,
                           salt=0.16, rust=0.08, grime=0.22, wear=0.40, wear_col='#C6B798', wear_metal=0.48),
    'callbox_red':       P(c='#C42620', r=0.34, m=0.08, cc0='cast_steel', tile=0.70, mottle=0.10,
                           salt=0.14, grime=0.14, wear=0.34, wear_col='#E0786A', wear_metal=0.40),
    'callbox_door':      P(c='#D39318', r=0.40, m=0.10, cc0='cast_steel', tile=0.75, mottle=0.14,
                           grime=0.26, wear=0.42, wear_col='#B59D6C', wear_metal=0.55, seam=0.85),
    'callbox_dark_seam': P(c='#1C2024', r=0.78, m=0.25, cc0='cast_steel', tile=1.20, mottle=0.08),
    'stainless_brush':   P(c='#C2C6CA', r=0.28, m=0.92, cc0='stainless', tile=1.35, mottle=0.10,
                           salt=0.10, grime=0.14, wear=0.38, wear_col='#E2E6EA', wear_metal=0.97),
    'stainless_plate':   P(c='#C6CACF', r=0.30, m=0.88, cc0='stainless', tile=1.40, mottle=0.08,
                           grime=0.12, wear=0.32, wear_col='#E4E8EC', wear_metal=0.96, callbox_plate=0.90),
    'cast_iron_dark':    P(c='#2B3034', r=0.52, m=0.68, cc0='cast_steel', tile=0.85, mottle=0.14,
                           salt=0.16, rust=0.18, grime=0.36, wear=0.42, wear_col='#6D747A', wear_metal=0.88),
    'redwood_weathered': P(c='#7E4B31', r=0.74, m=0.00, cc0='timber', tile=0.72, mottle=0.18,
                           salt=0.16, fade=0.26, grime=0.22, wear=0.30, wear_col='#A47958'),
    'bronze_plaque':     P(c='#594423', r=0.42, m=0.82, cc0='stainless', tile=1.10, mottle=0.14,
                           verdigris=0.38, wear=0.46, wear_col='#C49F55', wear_metal=0.94, plaque=0.95),
    'bronze_rim':        P(c='#8A6C39', r=0.30, m=0.88, cc0='stainless', tile=1.20, mottle=0.12,
                           verdigris=0.20, wear=0.52, wear_col='#D6B364', wear_metal=0.96),
}


def lin(hexstr):
    h = hexstr.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return np.array([x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c])


def to_srgb8(x):
    x = np.clip(x, 0.0, 1.0)
    s = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1.0 / 2.4) - 0.055)
    return np.clip(np.round(s * 255.0), 0, 255).astype(np.uint8)


# ============================================================================ modelling kit
# Works in glTF Y-up space (`X` right, `Y` up, `Z` front). Blender receives `(x, -z, y)`
# (determinant +1), preserving CCW outward face winding.

class Mesh:
    def __init__(self):
        self.v = []
        self.f = []
        self.p = []

    def vert(self, p):
        self.v.append((float(p[0]), float(p[1]), float(p[2])))
        return len(self.v) - 1

    def face(self, idx, paint):
        assert paint in PAINTS, f'unknown paint {paint}'
        self.f.append(tuple(idx))
        self.p.append(paint)

    def mark(self):
        return (len(self.v), len(self.f))

    def apply(self, mark, mat):
        for i in range(mark[0], len(self.v)):
            self.v[i] = tuple(mat @ Vector(self.v[i]))

    def place(self, mark, at=(0, 0, 0), axis=None, q=None, scale=None):
        m = Matrix.Identity(4)
        if scale is not None:
            m = Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
        if axis is not None:
            m = Vector((0, 1, 0)).rotation_difference(Vector(axis).normalized()).to_matrix().to_4x4() @ m
        if q is not None:
            m = q.to_matrix().to_4x4() @ m
        m = Matrix.Translation(Vector(at)) @ m
        self.apply(mark, m)

    def newell(self, idx):
        n = Vector((0.0, 0.0, 0.0))
        for a, b in zip(idx, idx[1:] + idx[:1]):
            pa, pb = self.v[a], self.v[b]
            n.x += (pa[1] - pb[1]) * (pa[2] + pb[2])
            n.y += (pa[2] - pb[2]) * (pa[0] + pb[0])
            n.z += (pa[0] - pb[0]) * (pa[1] + pb[1])
        return n

    def centroid(self, idx):
        c = Vector((0.0, 0.0, 0.0))
        for i in idx:
            c += Vector(self.v[i])
        return c / len(idx)

    def reverse(self, fi):
        self.f[fi] = tuple(reversed(self.f[fi]))

    def orient_from(self, f0, inside):
        inside_v = Vector(inside)
        for fi in range(f0, len(self.f)):
            if self.newell(list(self.f[fi])).dot(self.centroid(self.f[fi]) - inside_v) < 0:
                self.reverse(fi)

    def orient_cap(self, fi, outward):
        if self.newell(list(self.f[fi])).dot(Vector(outward)) < 0:
            self.reverse(fi)


def _bridge(m, rings, centres, paint, closed=True):
    f0 = len(m.f)
    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        n = len(a)
        for i in range(n if closed else n - 1):
            j = (i + 1) % n
            q = []
            for x in (a[i], b[i], b[j], a[j]):
                if x not in q:
                    q.append(x)
            if len(q) >= 3:
                m.face(q, paint)
    score = 0.0
    for fi in range(f0, len(m.f)):
        idx = m.f[fi]
        nrm = m.newell(list(idx))
        c = m.centroid(idx)
        k = min(range(len(centres)), key=lambda kk: (Vector(centres[kk]) - c).length)
        r = c - Vector(centres[k])
        if nrm.length > 1e-12 and r.length > 1e-9:
            score += nrm.normalized().dot(r.normalized()) * nrm.length
    if score < 0:
        for fi in range(f0, len(m.f)):
            m.reverse(fi)
    return f0


def box(m, mn, mx, paint, q=None, pivot=None, bottom=True, top=True):
    mn, mx = Vector(mn), Vector(mx)
    c = (mn + mx) / 2.0
    mk = m.mark()
    ids = [m.vert((mx.x if k & 1 else mn.x, mx.y if k & 2 else mn.y, mx.z if k & 4 else mn.z)) for k in range(8)]
    f0 = len(m.f)
    quads = [(1, 3, 7, 5), (4, 6, 2, 0), (4, 5, 7, 6), (0, 2, 3, 1)]
    if top:
        quads.append((2, 6, 7, 3))
    if bottom:
        quads.append((0, 1, 5, 4))
    for quad in quads:
        m.face([ids[i] for i in quad], paint)
    m.orient_from(f0, c)
    if q is not None:
        pv = Vector(pivot) if pivot is not None else c
        m.apply(mk, Matrix.Translation(pv) @ q.to_matrix().to_4x4() @ Matrix.Translation(-pv))
    return mk


def chamfer_prism(m, rings_spec, paint, at=(0, 0, 0), axis=None, caps=(False, True)):
    """Loft a sequence of `(half_x, half_z, chamfer, y)` chamfered rectangular rings (8 verts/ring)."""
    mk = m.mark()
    rings, centres = [], []
    for (hx, hz, ch, y) in rings_spec:
        ch = min(ch, hx * 0.45, hz * 0.45)
        pts = [
            (hx - ch, hz), (hx, hz - ch), (hx, -hz + ch), (hx - ch, -hz),
            (-hx + ch, -hz), (-hx, -hz + ch), (-hx, hz - ch), (-hx + ch, hz),
        ]
        rings.append([m.vert((px, y, pz)) for (px, pz) in pts])
        centres.append((0.0, y, 0.0))
    _bridge(m, rings, centres, paint)
    if caps[0]:
        m.face(list(rings[0]), paint)
        m.orient_cap(len(m.f) - 1, (0, -1, 0))
    if caps[1]:
        m.face(list(rings[-1]), paint)
        m.orient_cap(len(m.f) - 1, (0, 1, 0))
    m.place(mk, at=at, axis=axis)
    return mk


def lathe(m, prof, sides, paint, at=(0, 0, 0), axis=None, phase=0.0, caps=(True, True), q=None):
    mk = m.mark()
    rings, centres = [], []
    for (r, y) in prof:
        if r <= 1e-7:
            i = m.vert((0.0, y, 0.0))
            rings.append([i] * sides)
        else:
            ring = []
            for s in range(sides):
                a = phase + TAU * s / sides
                ring.append(m.vert((r * math.cos(a), y, r * math.sin(a))))
            rings.append(ring)
        centres.append((0.0, y, 0.0))
    _bridge(m, rings, centres, paint)
    if caps[0] and prof[0][0] > 1e-7:
        m.face(list(rings[0]), paint)
        m.orient_cap(len(m.f) - 1, (0, -1, 0))
    if caps[1] and prof[-1][0] > 1e-7:
        m.face(list(rings[-1]), paint)
        m.orient_cap(len(m.f) - 1, (0, 1, 0))
    m.place(mk, at=at, axis=axis, q=q)
    return mk


def beam_between(m, p0, p1, w, d, paint):
    """Build a crisp rectangular beam from p0 to p1 with cross-section (w along X, d perp)."""
    a, b = Vector(p0), Vector(p1)
    v = b - a
    L = v.length
    if L < 1e-6:
        return
    tg = v / L
    ref = Vector((1, 0, 0)) if abs(tg.x) < 0.9 else Vector((0, 0, 1))
    u = tg.cross(ref).normalized()
    v2 = u.cross(tg).normalized()
    hw, hd = w * 0.5, d * 0.5
    sec = [(-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd)]
    r0 = [m.vert(a + u * sx + v2 * sy) for (sx, sy) in sec]
    r1 = [m.vert(b + u * sx + v2 * sy) for (sx, sy) in sec]
    _bridge(m, [r0, r1], [tuple(a), tuple(b)], paint)
    m.face(list(r0), paint)
    m.orient_cap(len(m.f) - 1, -tg)
    m.face(list(r1), paint)
    m.orient_cap(len(m.f) - 1, tg)


# ============================================================================ 1. Art Deco Lamp Standard

def build_ggb_art_deco_lamp(m):
    """1937 Golden Gate Bridge stepped Art Deco light standard (~186 tris).

    Pivot at (0, 0, 0) on curb top (`deck_top + 0.20 m`). Cantilevered luminaire arm
    extends along +Z over the roadway (`z = 0.0 .. +1.30 m`). Cleanly shrouds the
    existing procedural `golden_gate::lamp_standard` (`head = 10.0 m`: base box ±0.30m
    to y=0.90m, shaft ±0.12m to y=9.75m, brace to z=0.70m, hood ±0.21m x z=0.30..1.20m)
    with >= 2.5 cm clearance on every face so zero z-fighting ever occurs.
    """
    # 1. Stepped Art Deco ribbed cast-iron base plinth + tapered fluted column + 1937 stepped finial
    #    Single continuous 8-sided chamfered-square prism (7 vertical segments = 112 tris + 6 top cap = 118 tris).
    chamfer_prism(
        m,
        [
            (0.365, 0.365, 0.065, 0.00),   # bolted cast-iron anchor flange on curb
            (0.340, 0.340, 0.060, 0.94),   # ribbed cast-iron plinth body (clears procedural 0.30m x 0.90m)
            (0.245, 0.245, 0.055, 1.18),   # first Art Deco setback collar
            (0.175, 0.175, 0.045, 1.42),   # fluted tapered shaft foot (clears ±0.12m beam)
            (0.160, 0.160, 0.042, 9.20),   # upper shaft collar below cantilevered bracket
            (0.170, 0.170, 0.045, 10.08),  # crown deck above luminaire arm
            (0.115, 0.115, 0.032, 10.34),  # stepped Art Deco finial tier 1
            (0.055, 0.055, 0.016, 10.62),  # stepped Art Deco finial spire apex
        ],
        'intl_orange',
        caps=(False, True),
    )

    # 2. Stepped cast-iron mid-plinth decorative collar band at y=0.94..1.05 (12 tris, zero bottom cap)
    box(m, (-0.365, 0.00, -0.365), (0.365, 0.13, 0.365), 'intl_orange_cast', bottom=False)

    # 3. Cantilevered Art Deco luminaire bracket: diagonal knee strut + horizontal arm (24 tris)
    beam_between(m, (0.0, 9.26, 0.08), (0.0, 9.96, 0.74), 0.18, 0.22, 'intl_orange_cast')
    box(m, (-0.115, 9.88, 0.10), (0.115, 10.09, 0.76), 'intl_orange_trim')

    # 4. Cast-steel ribbed Art Deco luminaire hood enclosing procedural box (z=0.30..1.20, y=9.77..10.03)
    box(m, (-0.255, 9.73, 0.26), (0.255, 10.09, 1.28), 'intl_orange_cast')
    # Stepped Art Deco dorsal fin crest atop hood (10 tris)
    box(m, (-0.165, 10.09, 0.36), (0.165, 10.17, 1.18), 'intl_orange_trim', bottom=False)

    # 5. Faceted prismatic amber glass luminaire globe hanging beneath the hood (20 tris)
    lathe(
        m,
        [
            (0.155, 9.48),
            (0.215, 9.56),
            (0.225, 9.74),
        ],
        sides=6,
        paint='amber_prismatic',
        at=(0.0, 0.0, 0.78),
        phase=PI / 6.0,
        caps=(True, False),
    )


# ============================================================================ 2. Emergency Call Box

def build_ggb_emergency_callbox(m):
    """Iconic Golden Gate Bridge safety-yellow & crisis-red emergency call box (~216 tris).

    Pivot at (0, 0, 0) on east pedestrian walkway concrete (`deck_top + 0.20 m`).
    Front handset door & brushed stainless instruction nameplate face +Z.
    Width (X) = 0.30 m, depth (Z) = 0.26 m, height (Y) = 1.88 m.
    """
    # 1. Heavy bolted square cast-steel stanchion baseplate + 4 corner anchor bolts
    box(m, (-0.13, 0.00, -0.13), (0.13, 0.028, 0.13), 'intl_orange_cast', bottom=False)
    for sx in (-0.092, 0.092):
        for sz in (-0.092, 0.092):
            box(m, (sx - 0.015, 0.028, sz - 0.015), (sx + 0.015, 0.052, sz + 0.015), 'hex_bolt_galv', bottom=False)

    # 2. Vertical galvanized/orange stanchion column with lower junction collar
    box(m, (-0.052, 0.028, -0.052), (0.052, 1.66, 0.052), 'intl_orange', bottom=False)
    box(m, (-0.068, 0.24, -0.068), (0.068, 0.34, 0.068), 'cast_iron_dark')

    # 3. Weatherproof safety-yellow cast-aluminum call box cabinet (y=1.06..1.58)
    box(m, (-0.145, 1.06, -0.105), (0.145, 1.56, 0.110), 'callbox_yellow')
    # Sloped rain-shedding top visor hood overhanging front door (+Z)
    box(m, (-0.155, 1.56, -0.115), (0.155, 1.615, 0.145), 'callbox_red')

    # 4. Dark recessed handset door shadow seam + proud hinged front door panel
    box(m, (-0.122, 1.095, 0.108), (0.122, 1.465, 0.118), 'callbox_dark_seam', bottom=False)
    box(m, (-0.112, 1.106, 0.116), (0.112, 1.454, 0.132), 'callbox_door')

    # 5. Crisis-red top banner plate above door + brushed stainless instruction nameplate + pull handle
    box(m, (-0.125, 1.475, 0.110), (0.125, 1.545, 0.124), 'callbox_red')
    box(m, (-0.088, 1.245, 0.131), (0.088, 1.415, 0.140), 'stainless_plate')
    # Chrome T-pull handset door latch handle
    box(m, (0.058, 1.145, 0.132), (0.092, 1.225, 0.158), 'stainless_brush')

    # 6. Top crisis-red beacon strobe dome & stainless mounting collar + stub antenna (y=1.615..1.88)
    box(m, (-0.065, 1.615, -0.065), (0.065, 1.665, 0.065), 'stainless_brush', bottom=False)
    lathe(
        m,
        [(0.056, 1.665), (0.052, 1.745), (0.032, 1.775), (0.0, 1.785)],
        sides=6,
        paint='callbox_red',
        caps=(False, False),
    )
    box(m, (-0.008, 1.77, -0.008), (0.008, 1.89, 0.008), 'stainless_brush', bottom=False)


# ============================================================================ 3. Main-Cable Suspender Collar Band

def build_ggb_cable_collar_band(m):
    """Cast-steel main-cable suspender collar band with riveted flanges & hex bolts (~156 tris).

    Centered at (0, 0, 0) on the main cable centerline.
    Local +X = cable tangent (length 1.32 m, x in [-0.66, +0.66]);
    Local +Y = perpendicular up in cable vertical plane;
    Local +Z = horizontal across bridge.
    Cleanly envelops the 0.924 m main cable and `cables.rs` procedural band (r=0.577 m, len=1.20 m)
    with +2.3 cm clearance (r_body=0.600 m, r_collar=0.642 m) so zero z-fighting occurs.
    """
    # 1. Sculpted 10-sided cast-steel cylindrical band sleeve rotated so revolution axis is +X
    #    Profile: stepped riveted end flanges + central body + dual recessed suspender rope grooves
    q_x = Quaternion((0.0, 0.0, 1.0), -PI / 2.0)  # maps +Y lathe axis -> +X cable axis
    lathe(
        m,
        [
            (0.560, -0.66),  # bevelled south end lip
            (0.642, -0.64),  # south riveted collar flange outer
            (0.642, -0.53),  # south collar inner shoulder
            (0.600, -0.50),  # main barrel south
            (0.600,  0.50),  # main barrel north
            (0.642,  0.53),  # north collar inner shoulder
            (0.642,  0.64),  # north riveted collar flange outer
            (0.560,  0.66),  # bevelled north end lip
        ],
        sides=10,
        paint='cast_steel_band',
        q=q_x,
        caps=(False, False),
    )

    # 2. Heavy split-flange cast-steel clamping ears along lower seam (y = -0.71..-0.54, z = ±0.24)
    #    with 6 real recessed hex clamping bolts (3 per side)
    box(m, (-0.54, -0.72, -0.22), (0.54, -0.54, -0.05), 'intl_orange_cast')
    box(m, (-0.54, -0.72,  0.05), (0.54, -0.54,  0.22), 'intl_orange_cast')

    for bx in (-0.36, 0.0, 0.36):
        # Through-bolt protruding cleanly from both outer clamping flanges
        box(m, (bx - 0.048, -0.68, -0.285), (bx + 0.048, -0.585, -0.22), 'hex_bolt_galv')
        box(m, (bx - 0.048, -0.68,  0.22),  (bx + 0.048, -0.585,  0.285), 'hex_bolt_galv')


# ============================================================================ 4. Historic Bronze Plaque + Overlook Bench

def build_ggb_walkway_plaque_bench(m):
    """Historic 1937 bronze dedication plaque on Art Deco stanchion + overlook bench +
    brushed stainless structural outrigger brackets (~404 tris).

    Pivot at (0, 0, 0) on South/North Tower walkway bay concrete (`deck_top + 0.20 m`).
    Facing +Z (outward toward approaching pedestrians). Total width X = 2.40 m ([-1.20..+1.20]),
    depth Z = 0.66 m ([-0.33..+0.33]), seat top Y = 0.455 m, plaque top Y = 1.38 m.
    """
    # --- Part A: South/North Tower Overlook Weathered Redwood & Cast-Iron Bench (x in [-1.18, +0.42]) ---
    # 3 stepped Art Deco cast-iron bench leg frames with bolted floor feet & armrests
    for lx in (-1.08, -0.38, 0.32):
        # Bolted floor shoe + front & rear legs + seat support bar
        box(m, (lx - 0.048, 0.00, -0.27), (lx + 0.048, 0.032, 0.27), 'cast_iron_dark', bottom=False)
        box(m, (lx - 0.032, 0.032,  0.16), (lx + 0.032, 0.43,  0.23), 'cast_iron_dark', bottom=False)
        box(m, (lx - 0.032, 0.032, -0.23), (lx + 0.032, 0.43, -0.16), 'cast_iron_dark', bottom=False)
        box(m, (lx - 0.030, 0.38,  -0.23), (lx + 0.030, 0.43,  0.23), 'cast_iron_dark')
        # Angled backrest stanchion rising to y=0.87
        beam_between(m, (lx, 0.42, -0.19), (lx, 0.87, -0.30), 0.052, 0.056, 'cast_iron_dark')
        # Outer Art Deco stepped armrests on the two end frames
        if lx in (-1.08, 0.32):
            box(m, (lx - 0.036, 0.59, -0.23), (lx + 0.036, 0.635, 0.21), 'intl_orange_trim')
            box(m, (lx - 0.026, 0.43,  0.15), (lx + 0.026, 0.59,  0.205), 'cast_iron_dark', bottom=False)

    # 4 weathered redwood timber seat slats (y = 0.425..0.460, z = -0.18..+0.25)
    for sz in (-0.135, -0.015, 0.105, 0.220):
        box(m, (-1.18, 0.425, sz - 0.046), (0.42, 0.460, sz + 0.046), 'redwood_weathered')

    # 3 angled weathered redwood backrest slats (tilted 14 deg back)
    q_back = Quaternion((1.0, 0.0, 0.0), math.radians(-14.0))
    for by, bz in ((0.56, -0.215), (0.695, -0.250), (0.83, -0.285)):
        box(m, (-1.18, by - 0.052, bz - 0.022), (0.42, by + 0.052, bz + 0.022),
            'redwood_weathered', q=q_back, pivot=(-0.38, by, bz))

    # Brushed stainless rear outrigger tie-back brackets anchoring bench to tower bay edge
    for ox in (-0.98, 0.22):
        box(m, (ox - 0.035, 0.14, -0.33), (ox + 0.035, 0.20, -0.19), 'stainless_brush')
        box(m, (ox - 0.045, 0.06, -0.34), (ox + 0.045, 0.28, -0.31), 'stainless_brush')

    # --- Part B: Historic 1937 Cast-Bronze Dedication Plaque on Art Deco Stanchion (x in [+0.68, +1.26]) ---
    px = 0.97
    # Stepped Art Deco International-Orange cast-iron pedestal stanchion
    box(m, (px - 0.16, 0.00, -0.15), (px + 0.16, 0.08, 0.15), 'intl_orange_cast', bottom=False)
    box(m, (px - 0.11, 0.08, -0.10), (px + 0.11, 0.22, 0.10), 'intl_orange_cast', bottom=False)
    box(m, (px - 0.065, 0.22, -0.065), (px + 0.065, 0.98, 0.065), 'intl_orange', bottom=False)
    # Brushed stainless Art Deco collar accent below plaque cradle
    box(m, (px - 0.085, 0.94, -0.085), (px + 0.085, 1.02, 0.085), 'stainless_brush')

    # Tilted reading lectern housing & recessed historic cast-bronze dedication plaque (tilted 30 deg)
    q_plaque = Quaternion((1.0, 0.0, 0.0), math.radians(-30.0))
    piv = (px, 1.15, 0.02)
    # Outer stepped International-Orange frame backing
    box(m, (px - 0.30, 0.97, -0.04), (px + 0.30, 1.35, 0.035), 'intl_orange_cast', q=q_plaque, pivot=piv)
    # Raised machined cast-bronze border bezel
    box(m, (px - 0.275, 0.995, 0.032), (px + 0.275, 1.325, 0.056), 'bronze_rim', q=q_plaque, pivot=piv)
    # Inscribed cast-bronze dedication plaque face (sits proud inside bezel with embossed normal relief)
    box(m, (px - 0.245, 1.022, 0.052), (px + 0.245, 1.298, 0.068), 'bronze_plaque', q=q_plaque, pivot=piv)


HEROES = {
    'ggb_art_deco_lamp': {
        'build': build_ggb_art_deco_lamp,
        'slot': 'golden_gate_art_deco_lamp_standards',
        'pivot': 'curb-top center (0, 0, 0); cantilevered luminaire arm reaches +Z over roadway; head=10.0m',
        'overhead': False,
        'ao': 0.65,
        'max_tris': 210,
    },
    'ggb_emergency_callbox': {
        'build': build_ggb_emergency_callbox,
        'slot': 'golden_gate_walkway_emergency_callboxes',
        'pivot': 'walkway base flange center (0, 0, 0); handset door & stainless nameplate face +Z',
        'overhead': False,
        'ao': 0.35,
        'max_tris': 260,
    },
    'ggb_cable_collar_band': {
        'build': build_ggb_cable_collar_band,
        'slot': 'golden_gate_main_cable_suspender_bands',
        'pivot': 'main cable centerline center (0, 0, 0); cable tangent along +X, vertical up +Y, across +Z',
        'overhead': True,
        'ao': 0.45,
        'max_tris': 240,
    },
    'ggb_walkway_plaque_bench': {
        'build': build_ggb_walkway_plaque_bench,
        'slot': 'golden_gate_tower_bay_plaque_and_bench',
        'pivot': 'walkway bay floor center (0, 0, 0); bench on -X, bronze plaque on +X, both face +Z',
        'overhead': False,
        'ao': 0.45,
        'max_tris': 480,
    },
}


# ============================================================================ Blender mesh + Cycles bake

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    if sc.world is None:
        sc.world = bpy.data.worlds.new('World')


def select_only(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def to_object(m, name):
    # Convert glTF Y-up `(x, y, z)` -> Blender Z-up `(x, -z, y)` (det = +1, keeps CCW winding)
    bverts = [(x, -z, y) for (x, y, z) in m.v]
    me = bpy.data.meshes.new(name)
    me.from_pydata(bverts, [], m.f)
    me.validate(verbose=False)
    paints = sorted(set(m.p), key=m.p.index)
    attr = me.attributes.new('paint', 'FLOAT', 'FACE')
    attr.data.foreach_set('value', [float(paints.index(p)) for p in m.p])
    me.shade_smooth()
    me.set_sharp_from_angle(angle=SHARP_ANGLE)
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    return obj, paints


def unwrap(obj):
    select_only(obj)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(
        angle_limit=math.radians(58),
        margin_method='FRACTION',
        island_margin=0.006,
        area_weight=0.0,
        correct_aspect=True,
        scale_to_bounds=False,
    )
    try:
        bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=0.006, shape_method='CONCAVE')
    except TypeError:
        bpy.ops.uv.pack_islands(rotate=True, margin=0.006)
    bpy.ops.object.mode_set(mode='OBJECT')


def ground_plane():
    me = bpy.data.meshes.new('ground')
    me.from_pydata([(-12, -12, 0), (12, -12, 0), (12, 12, 0), (-12, 12, 0)], [], [[0, 1, 2, 3]])
    obj = bpy.data.objects.new('ground', me)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def bake(obj, res, overhead, ao_dist):
    """Cycles float32 bakes: paint ID, object position, normal, AO, bevel curvature, valid-texel mask."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.use_denoising = False
    sc.cycles.seed = 0
    sc.cycles.use_animated_seed = False
    sc.render.bake.margin = BAKE_MARGIN
    sc.render.bake.margin_type = 'EXTEND'
    if not overhead:
        ground_plane()

    xs = [v.co for v in obj.data.vertices]
    mn = Vector((min(c.x for c in xs), min(c.y for c in xs), min(c.z for c in xs))) - Vector((0.01, 0.01, 0.01))
    mx = Vector((max(c.x for c in xs), max(c.y for c in xs), max(c.z for c in xs))) + Vector((0.01, 0.01, 0.01))
    size = mx - mn

    mat = bpy.data.materials.new('bake')
    mat.use_nodes = True
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    nt = mat.node_tree
    N, L = nt.nodes, nt.links
    N.clear()
    out = N.new('ShaderNodeOutputMaterial')
    emit = N.new('ShaderNodeEmission')
    emit.inputs['Strength'].default_value = 1.0
    L.new(emit.outputs['Emission'], out.inputs['Surface'])
    tex = N.new('ShaderNodeTexImage')

    attr = N.new('ShaderNodeAttribute')
    attr.attribute_type = 'GEOMETRY'
    attr.attribute_name = 'paint'
    idm = N.new('ShaderNodeMath')
    idm.operation = 'MULTIPLY'
    idm.inputs[1].default_value = 1.0 / 64.0
    L.new(attr.outputs['Fac'], idm.inputs[0])

    tc = N.new('ShaderNodeTexCoord')
    sub = N.new('ShaderNodeVectorMath')
    sub.operation = 'SUBTRACT'
    sub.inputs[1].default_value = mn
    L.new(tc.outputs['Object'], sub.inputs[0])
    div = N.new('ShaderNodeVectorMath')
    div.operation = 'DIVIDE'
    div.inputs[1].default_value = size
    L.new(sub.outputs['Vector'], div.inputs[0])

    geo = N.new('ShaderNodeNewGeometry')
    nrm = N.new('ShaderNodeVectorMath')
    nrm.operation = 'MULTIPLY_ADD'
    nrm.inputs[1].default_value = (0.5, 0.5, 0.5)
    nrm.inputs[2].default_value = (0.5, 0.5, 0.5)
    L.new(geo.outputs['Normal'], nrm.inputs[0])

    ao = N.new('ShaderNodeAmbientOcclusion')
    ao.samples = 16
    ao.inputs['Distance'].default_value = ao_dist

    bev = N.new('ShaderNodeBevel')
    bev.samples = 8
    bev.inputs['Radius'].default_value = 0.008
    dot = N.new('ShaderNodeVectorMath')
    dot.operation = 'DOT_PRODUCT'
    L.new(bev.outputs['Normal'], dot.inputs[0])
    L.new(geo.outputs['Normal'], dot.inputs[1])
    edge = N.new('ShaderNodeMath')
    edge.operation = 'SUBTRACT'
    edge.inputs[0].default_value = 1.0
    L.new(dot.outputs['Value'], edge.inputs[1])

    one_val = N.new('ShaderNodeValue')
    one_val.outputs[0].default_value = 1.0

    passes = {
        'mask': (one_val.outputs[0], 1, 0),
        'id':   (idm.outputs[0], 1, BAKE_MARGIN),
        'pos':  (div.outputs['Vector'], 1, BAKE_MARGIN),
        'nrm':  (nrm.outputs['Vector'], 1, BAKE_MARGIN),
        'ao':   (ao.outputs['AO'], 20, BAKE_MARGIN),
        'edge': (edge.outputs[0], 12, BAKE_MARGIN),
    }

    select_only(obj)
    got = {}
    for pname, (sock, samples, margin) in passes.items():
        img = bpy.data.images.new(f'bake-{pname}', res, res, alpha=False, float_buffer=True)
        img.colorspace_settings.name = 'Non-Color'
        tex.image = img
        nt.nodes.active = tex
        for lnk in list(emit.inputs['Color'].links):
            L.remove(lnk)
        L.new(sock, emit.inputs['Color'])
        sc.cycles.samples = samples
        bpy.ops.object.bake(type='EMIT', margin=margin, margin_type='EXTEND', use_clear=True)
        px = np.empty(res * res * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        got[pname] = px.reshape(res * res, 4)[:, :3].astype(np.float64)
        bpy.data.images.remove(img)

    for o in list(bpy.context.scene.objects):
        if o.name.startswith('ground'):
            bpy.data.objects.remove(o, do_unlink=True)
    obj.data.materials.clear()
    bpy.data.materials.remove(mat)

    pb = np.array(mn) + got['pos'] * np.array(size)
    P_pos = np.stack([pb[:, 0], pb[:, 2], -pb[:, 1]], axis=1)
    nb = got['nrm'] * 2.0 - 1.0
    Nn = np.stack([nb[:, 0], nb[:, 2], -nb[:, 1]], axis=1)
    Nn /= np.maximum(np.linalg.norm(Nn, axis=1, keepdims=True), 1e-6)
    pid = np.rint(got['id'][:, 0] * 64.0).astype(np.int64)
    mask = got['mask'][:, 0] > 0.5
    return pid, P_pos, Nn, np.clip(got['ao'][:, 0], 0.0, 1.0), np.clip(got['edge'][:, 0], 0.0, 1.0), mask


# ============================================================================ 4K CC0 + procedural PBR synthesis

def _hash(ix, iy, iz, seed):
    h = (ix.astype(np.uint64) * np.uint64(0x9E3779B1)) ^ (iy.astype(np.uint64) * np.uint64(0x85EBCA77)) \
        ^ (iz.astype(np.uint64) * np.uint64(0xC2B2AE3D)) ^ np.uint64(seed)
    h ^= h >> np.uint64(15)
    h *= np.uint64(0x2C1B3C6D)
    h ^= h >> np.uint64(12)
    h *= np.uint64(0x297A2D39)
    h ^= h >> np.uint64(15)
    return (h & np.uint64(0xFFFFFF)).astype(np.float64) / float(0xFFFFFF)


def vnoise(P_pts, seed):
    Pi = np.floor(P_pts)
    f = P_pts - Pi
    f = f * f * (3.0 - 2.0 * f)
    Pi = Pi.astype(np.int64)
    out = np.zeros(len(P_pts))
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
                out += _hash(Pi[:, 0] + dx, Pi[:, 1] + dy, Pi[:, 2] + dz, seed) * w
    return out


def fbm(P_pts, seed, octaves=4):
    tot, amp, norm = np.zeros(len(P_pts)), 1.0, 0.0
    for o in range(octaves):
        tot += vnoise(P_pts * (2.0 ** o), seed + o * 1013) * amp
        norm += amp
        amp *= 0.5
    return tot / norm


def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def synthesize_pbr_maps(name, paints, pid, P_pos, Nn, ao, edge, mask, res, overhead, cc0_root):
    """Synthesize albedo, roughness, metalness, and tangent-space normal map from 4K CC0 maps + Cycles bakes."""
    n = len(pid)
    seed = zlib.crc32(name.encode())
    y = P_pos[:, 1]
    up = np.clip(Nn[:, 1], 0.0, 1.0)
    n1 = fbm(P_pos * 3.8, seed + 1, 4)
    n2 = fbm(P_pos * 14.0, seed + 2, 3)
    n3 = fbm(P_pos * 48.0, seed + 3, 2)
    em = np.clip(edge * 6.0, 0.0, 1.0)
    convex = em * ss(0.48, 0.90, ao)

    salt_chalk = lin('#D9D3C7')
    rust_col = lin('#6C3318')
    dust_col = lin('#544C42')
    verdigris_col = lin('#467361')

    col = np.zeros((n, 3))
    rough = np.ones(n)
    metal = np.zeros(n)
    height = np.zeros(n)
    ao_out = ao.copy()

    for i, pname in enumerate(paints):
        s = pid == i
        if not s.any():
            continue
        p = PAINTS[pname]
        cnt = int(s.sum())
        c = np.tile(lin(p['c']), (cnt, 1))
        r = np.full(cnt, p['r'])
        mt = np.full(cnt, p['m'])
        h = np.zeros(cnt)
        ps = P_pos[s]
        ns = Nn[s]

        # 1. Native 4K CC0 PBR scanned micro-detail (triplanar sampled directly from 4096x4096 maps)
        cc0_key = p.get('cc0')
        if cc0_key and cc0_root is not None:
            pack = get_cc0_pack(cc0_root, cc0_key)
            tile = p.get('tile', 0.6)
            if cc0_key == 'timber' and 'albedo' in pack:
                # Blend genuine 4K redwood plank grain with rich weathered SF bridge cedar tone
                alb4k = sample_triplanar_4k(pack['albedo'], ps, ns, tile)
                luma4k = (0.2126 * alb4k[:, 0] + 0.7152 * alb4k[:, 1] + 0.0722 * alb4k[:, 2])
                c *= np.clip(0.68 + 0.65 * luma4k, 0.45, 1.38)[:, None]
            elif 'luma_var' in pack:
                lv = sample_triplanar_4k(pack['luma_var'], ps, ns, tile)
                c *= np.clip(1.0 + lv * 0.55, 0.72, 1.28)[:, None]
            if 'rough_map' in pack:
                rm = sample_triplanar_4k(pack['rough_map'], ps, ns, tile)
                r = np.clip(r + (rm - float(pack['rough_map'].mean())) * 0.42, 0.08, 0.96)
            if 'ao_map' in pack:
                am = sample_triplanar_4k(pack['ao_map'], ps, ns, tile)
                ao_out[s] = np.clip(ao_out[s] * (0.72 + 0.28 * am), 0.15, 1.0)
            if 'relief' in pack:
                h += sample_triplanar_4k(pack['relief'], ps, ns, tile) * 0.65

        # 2. Broad + medium organic mottling
        mot = p.get('mottle', 0.12)
        c *= (1.0 + mot * (n1[s] - 0.5) * 2.0)[:, None]
        c *= (1.0 + mot * 0.50 * (n2[s] - 0.5) * 2.0)[:, None]

        # 3. Architectural relief features (Art Deco fluting, cast-steel micro-rivets,
        #    prismatic amber luminaire glass ribs, callbox door seams, bronze inscription)
        if p.get('flute'):
            fl = p['flute']
            # Vertical Art Deco recessed flutes on shaft/plinth + stepped chevron rings every 2.0 m
            ang = np.arctan2(ps[:, 2], ps[:, 0])
            flute_wave = 0.5 + 0.5 * np.cos(ang * 16.0)
            band = ss(0.88, 0.97, np.abs(np.cos(ps[:, 1] * PI / 1.85)))
            h += fl * (0.34 * flute_wave + 0.28 * band)
            c *= (1.0 - 0.08 * (1.0 - flute_wave) + 0.05 * band)[:, None]

        if p.get('collar_rivets'):
            rv = p['collar_rivets']
            # Subtle cast-iron flange micro-rivets along base/hood perimeter seams
            gx = np.abs(np.sin(ps[:, 0] * PI / 0.11))
            gz = np.abs(np.sin(ps[:, 2] * PI / 0.11))
            seam_band = ss(0.03, 0.055, np.abs(ps[:, 1] - 0.07)) * (1.0 - ss(0.055, 0.08, np.abs(ps[:, 1] - 0.07)))
            d2 = np.where(np.abs(ns[:, 0]) > 0.6, (1.0 - gz) ** 2, (1.0 - gx) ** 2)
            dome = np.exp(-d2 * 55.0) * (0.35 + 0.65 * seam_band)
            h += rv * 0.40 * dome
            c *= (1.0 + 0.06 * dome)[:, None]

        if p.get('band_detail'):
            # Cylindrical-coordinate cable-band detail (ZERO stretching!):
            #   1) Radial micro-rivet rings ONLY on the two stepped end collars (|x| in 0.53..0.64)
            #   2) Two crisp cast suspender-rope saddle channels at x = ±0.225 (PAIR_GAP_M = 0.45 m)
            theta = np.arctan2(ps[:, 2], ps[:, 1])
            in_collar = (np.abs(ps[:, 0]) > 0.535) & (np.abs(ps[:, 0]) < 0.635)
            # 16 radial rivets cleanly spaced around each collar ring
            ring_x = (np.abs(ps[:, 0]) - 0.585) / 0.028
            ring_t = np.sin(theta * 8.0)  # 16 zeros around 2*PI
            d2_riv = ring_x ** 2 + (ring_t * 3.0) ** 2
            riv_dome = np.where(in_collar, np.exp(-d2_riv * 3.8), 0.0)
            riv_ring = np.where(in_collar, np.exp(-np.abs(d2_riv - 0.35) * 14.0), 0.0)
            # Dual cast rope-saddle grooves across upper half of barrel (y > -0.15)
            g_south = np.exp(-((ps[:, 0] + 0.225) / 0.042) ** 2)
            g_north = np.exp(-((ps[:, 0] - 0.225) / 0.042) ** 2)
            upper_half = ss(-0.18, 0.08, ps[:, 1])
            groove = np.clip((g_south + g_north) * upper_half, 0.0, 1.0)
            # Subtle cast lip ridges bordering each rope groove
            lip_s = np.exp(-((np.abs(ps[:, 0] + 0.225) - 0.062) / 0.016) ** 2)
            lip_n = np.exp(-((np.abs(ps[:, 0] - 0.225) - 0.062) / 0.016) ** 2)
            lip = np.clip((lip_s + lip_n) * upper_half, 0.0, 1.0)
            h += 0.55 * riv_dome - 0.16 * riv_ring - 0.42 * groove + 0.28 * lip
            c *= (1.0 + 0.08 * riv_dome - 0.12 * riv_ring - 0.22 * groove + 0.07 * lip)[:, None]

        if p.get('callbox_plate'):
            # Brushed stainless instruction nameplate with crisp etched dark header & line graphics
            ux = ps[:, 0]
            uy = ps[:, 1] - 1.33
            in_p = (np.abs(ux) < 0.082) & (np.abs(uy) < 0.080) & (ns[:, 2] > 0.6)
            hdr = in_p & (uy > 0.042) & (uy < 0.068) & (np.abs(ux) < 0.070)
            sub_lines = in_p & (uy > -0.062) & (uy < 0.030) & (np.abs(ux) < 0.064)
            etch_row = np.where(sub_lines, ss(0.55, 0.88, np.sin(uy * 340.0)) * ss(0.25, 0.58, n3[s]), 0.0)
            etch = np.clip(np.where(hdr, 0.85, 0.0) + etch_row * 0.70, 0.0, 1.0)
            dark_ink = lin('#1E2428')
            c = c + (dark_ink - c) * (etch * 0.82)[:, None]
            r = r + 0.35 * etch
            mt = mt * (1.0 - 0.65 * etch)
            h -= 0.25 * etch

        if p.get('prism'):
            # Faceted vertical prismatic amber glass lens ribs + horizontal Fresnel steps
            ang = np.arctan2(ps[:, 2] - 0.78, ps[:, 0])
            ribs = 0.5 + 0.5 * np.cos(ang * 24.0)
            steps = 0.5 + 0.5 * np.sin(ps[:, 1] * 140.0)
            h += 0.75 * ribs + 0.30 * steps
            c *= (0.86 + 0.26 * ribs)[:, None]
            r = np.clip(r * (0.75 + 0.35 * (1.0 - ribs)), 0.08, 0.35)

        if p.get('seam'):
            # Crisp recessed panel border & louver ventilation slots on callbox front
            sm = p['seam']
            border_x = ss(0.085, 0.105, np.abs(ps[:, 0]))
            border_y = ss(0.145, 0.168, np.abs(ps[:, 1] - 1.28))
            groove = np.clip(np.maximum(border_x, border_y), 0.0, 1.0)
            # Horizontal acoustic speaker louvers near bottom of door
            in_louver = (np.abs(ps[:, 0]) < 0.068) & (ps[:, 1] > 1.13) & (ps[:, 1] < 1.21) & (ns[:, 2] > 0.6)
            slot = np.where(in_louver, ss(0.55, 0.90, np.sin(ps[:, 1] * 340.0)), 0.0)
            h -= sm * (0.35 * groove + 0.55 * slot)
            c *= (1.0 - 0.28 * groove - 0.55 * slot)[:, None]

        if p.get('plaque'):
            # Embossed 1937 cast-bronze dedication plaque: crisp double-bevel frame,
            # 4 corner bronze rosette bolts, bold title bar + fine multi-line inscription!
            px_rel = ps[:, 0] - 0.97
            # Project along tilted plaque face plane (tilted 30 deg about X around pivot y=1.15, z=0.02)
            dy = ps[:, 1] - 1.15
            dz = ps[:, 2] - 0.02
            py_rel = dy * math.cos(math.radians(30.0)) + dz * math.sin(math.radians(30.0))
            in_face = (np.abs(px_rel) < 0.238) & (np.abs(py_rel) < 0.132) & (ns[:, 2] > 0.35)
            # Crisp narrow raised Art Deco double border
            outer_frame = in_face & ((np.abs(px_rel) > 0.214) | (np.abs(py_rel) > 0.112))
            inner_rule = in_face & (
                ((np.abs(px_rel) > 0.198) & (np.abs(px_rel) < 0.205) & (np.abs(py_rel) < 0.103)) |
                ((np.abs(py_rel) > 0.096) & (np.abs(py_rel) < 0.103) & (np.abs(px_rel) < 0.205))
            )
            # 4 corner cast-bronze rosette studs
            cx_d = np.abs(px_rel) - 0.184
            cy_d = np.abs(py_rel) - 0.082
            rosette = np.where(in_face, np.exp(-(cx_d ** 2 + cy_d ** 2) / (0.011 ** 2)), 0.0)
            # Embossed title header + fine 8-line dedication body with organic word spacing
            title_band = in_face & (py_rel > 0.056) & (py_rel < 0.076) & (np.abs(px_rel) < 0.155)
            title_glyph = np.where(title_band, ss(0.32, 0.72, np.sin(px_rel * 210.0) * 0.5 + n3[s]), 0.0)
            body_zone = in_face & (py_rel > -0.078) & (py_rel < 0.038) & (np.abs(px_rel) < 0.165)
            body_rows = ss(0.55, 0.90, np.sin(py_rel * 420.0))
            word_gaps = ss(0.30, 0.65, np.sin(px_rel * 95.0 + n2[s] * 4.0) * 0.5 + 0.5)
            glyph_fine = ss(0.25, 0.75, n3[s])
            body_text = np.where(body_zone, body_rows * word_gaps * (0.45 + 0.55 * glyph_fine), 0.0)
            raised = np.clip(
                np.where(outer_frame, 0.92, 0.0)
                + np.where(inner_rule, 0.75, 0.0)
                + rosette * 0.95
                + title_glyph * 0.85
                + body_text * 0.70,
                0.0, 1.0,
            )
            h += 0.52 * raised
            brass_hi = lin('#D4B162')
            c = c + (brass_hi - c) * (raised * 0.82)[:, None]
            r = np.clip(r - 0.18 * raised, 0.18, 0.85)

        # 4. Pacific marine salt-air chalking & sun bleach on upward-facing surfaces
        if p.get('salt'):
            st = p['salt']
            chalk = st * (0.35 + 0.65 * up[s]) * ss(0.38, 0.78, n1[s] * 0.6 + n2[s] * 0.4) * 0.42
            c = c + (salt_chalk - c) * chalk[:, None]
            r = r + (0.86 - r) * chalk
            mt = mt * (1.0 - chalk * 0.65)

        if p.get('fade'):
            lum = (c * np.array([0.2126, 0.7152, 0.0722])).sum(1, keepdims=True)
            faded = lum * 1.15 + 0.025
            k = (p['fade'] * (0.35 + 0.65 * up[s]) * (0.55 + 0.75 * n1[s]))[:, None]
            c = c + (faded - c) * np.clip(k, 0.0, 0.78)
            r += 0.08 * k[:, 0]

        # 5. Convex bevel edge wear (revealing primer / bright bare metal on sharp Art Deco arrises)
        if p.get('wear'):
            w = p['wear'] * ss(0.14, 0.58, convex[s]) * (0.48 + 0.52 * ss(0.30, 0.72, n2[s]))
            c = c + (lin(p.get('wear_col', '#9A9A9A')) - c) * w[:, None]
            r = r + (0.38 - r) * w
            mt = mt + (p.get('wear_metal', mt) - mt) * w

        # 6. Salt-air crevice rust & bronze verdigris patina
        if p.get('rust'):
            q = n2[s] * 0.50 + (1.0 - ao_out[s]) * 0.42 + n3[s] * 0.16
            rr = np.clip(p['rust'] * ss(0.50, 0.78, q) * 1.9, 0.0, 0.76)
            c = c + (rust_col * (0.78 + 0.44 * n1[s])[:, None] - c) * rr[:, None]
            r = r + (0.90 - r) * rr
            mt = mt * (1.0 - rr)

        if p.get('verdigris'):
            q = (1.0 - ao_out[s]) * 0.58 + n2[s] * 0.42
            vg = np.clip(p['verdigris'] * ss(0.46, 0.78, q) * 1.8, 0.0, 0.70)
            c = c + (verdigris_col - c) * vg[:, None]
            r = r + (0.88 - r) * vg
            mt = mt * (1.0 - vg * 0.85)

        # 7. Ground-contact splash & curb salt grime near y = 0
        if p.get('grime') and not overhead:
            g = p['grime'] * (0.68 * (1.0 - ss(0.0, 0.22, y[s])) + 0.42 * (1.0 - ao_out[s])) * (0.58 + 0.72 * n2[s])
            g = np.clip(g, 0.0, 0.76)
            c = c + (dust_col * (0.8 + 0.4 * n1[s])[:, None] - c) * g[:, None]
            r = r + (0.92 - r) * g
            mt = mt * (1.0 - g * 0.80)

        # Soft AO albedo modulation (full AO lives in ORM R channel)
        c *= (0.64 + 0.36 * ao_out[s])[:, None]
        col[s] = c
        rough[s] = r
        metal[s] = mt
        height[s] = h

    # Derive clean tangent-space normal map from 2D height field strictly inside UV islands
    h2 = height.reshape(res, res)
    m2 = mask.reshape(res, res)
    pid2 = pid.reshape(res, res)
    dx = np.zeros_like(h2)
    dy = np.zeros_like(h2)
    same_x = m2[:, :-1] & m2[:, 1:] & (pid2[:, :-1] == pid2[:, 1:])
    same_y = m2[:-1, :] & m2[1:, :] & (pid2[:-1, :] == pid2[1:, :])
    dx[:, :-1] = np.where(same_x, h2[:, 1:] - h2[:, :-1], 0.0)
    dy[:-1, :] = np.where(same_y, h2[1:, :] - h2[:-1, :], 0.0)
    strength = 2.8
    nx = -dx * strength
    ny = -dy * strength
    nz = np.ones_like(h2)
    inv_l = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    nrm8 = np.stack([
        np.clip(np.round((nx * inv_l * 0.5 + 0.5) * 255.0), 0, 255),
        np.clip(np.round((ny * inv_l * 0.5 + 0.5) * 255.0), 0, 255),
        np.clip(np.round((nz * inv_l * 0.5 + 0.5) * 255.0), 0, 255),
    ], axis=2).astype(np.uint8).reshape(res * res, 3)

    return np.clip(col, 0.0, 1.0), np.clip(rough, 0.06, 1.0), np.clip(metal, 0.0, 1.0), ao_out, nrm8


def make_image(name, rgb8, res, colorspace):
    img = bpy.data.images.new(name, res, res, alpha=False)
    img.colorspace_settings.name = colorspace
    px = np.ones((res * res, 4), dtype=np.float32)
    px[:, :3] = rgb8.astype(np.float32) / 255.0
    img.pixels.foreach_set(px.ravel())
    path = os.path.join(bpy.app.tempdir, f'{name}.png')
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    return img


def assign_body_material(obj, albedo_img, nrm_img, mr_img):
    """Assign single `body` PBR material sharing albedo, tangent-space normal, and ORM maps."""
    me = obj.data
    me.materials.clear()
    mat = bpy.data.materials.new('body')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')

    t0 = nt.nodes.new('ShaderNodeTexImage')
    t0.image = albedo_img
    nt.links.new(t0.outputs['Color'], bsdf.inputs['Base Color'])

    t1 = nt.nodes.new('ShaderNodeTexImage')
    t1.image = nrm_img
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nm.inputs['Strength'].default_value = 0.85
    nt.links.new(t1.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])

    t2 = nt.nodes.new('ShaderNodeTexImage')
    t2.image = mr_img
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(t2.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])

    me.materials.append(mat)
    if 'paint' in me.attributes:
        me.attributes.remove(me.attributes['paint'])


def export_glb(obj, path):
    select_only(obj)
    props = bpy.ops.export_scene.gltf.get_rna_type().properties
    kw = dict(
        filepath=path,
        export_format='GLB',
        use_selection=True,
        export_image_format='JPEG',
        export_jpeg_quality=JPEG_QUALITY,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials='EXPORT',
        export_animations=False,
        export_skins=False,
        export_morph=False,
        export_extras=False,
        export_cameras=False,
        export_lights=False,
        export_all_vertex_colors=False,
    )
    if 'export_vertex_color' in props:
        vc = props['export_vertex_color'].enum_items.keys()
        if 'NONE' in vc:
            kw['export_vertex_color'] = 'NONE'
    if 'export_attributes' in props:
        kw['export_attributes'] = False
    bpy.ops.export_scene.gltf(**kw)


def read_glb(path):
    """Audit exported GLB: glTF 2.0 header, bounds, triangles, materials, baseline JPEG images & UV0."""
    data = open(path, 'rb').read()
    magic, ver, length = struct.unpack_from('<4sII', data, 0)
    assert magic == b'glTF' and ver == 2 and length == len(data), f'{path}: invalid GLB header'
    off = 12
    js, blob = None, b''
    while off < length:
        clen, ctype = struct.unpack_from('<I4s', data, off)
        chunk = data[off + 8: off + 8 + clen]
        if ctype == b'JSON':
            js = json.loads(chunk)
        elif ctype == b'BIN\x00':
            blob = chunk
        off += 8 + clen
    mn, mx = [1e9] * 3, [-1e9] * 3
    tris = 0
    for mesh in js['meshes']:
        for prim in mesh['primitives']:
            acc = js['accessors'][prim['attributes']['POSITION']]
            for i in range(3):
                mn[i] = min(mn[i], acc['min'][i])
                mx[i] = max(mx[i], acc['max'][i])
            tris += (js['accessors'][prim['indices']]['count'] if 'indices' in prim else acc['count']) // 3
            assert 'TEXCOORD_0' in prim['attributes'], f'{path}: missing TEXCOORD_0'
            assert 'NORMAL' in prim['attributes'], f'{path}: missing NORMAL'
    images = []
    for img in js.get('images', []):
        bv = js['bufferViews'][img['bufferView']]
        b = blob[bv.get('byteOffset', 0): bv.get('byteOffset', 0) + bv['byteLength']]
        baseline = b[:2] == b'\xff\xd8' and b'\xff\xc0' in b and b'\xff\xc2' not in b
        w = h = None
        idx = b.find(b'\xff\xc0')
        if idx >= 0:
            h, w = struct.unpack_from('>HH', b, idx + 5)
        images.append({'mime': img.get('mimeType'), 'baseline': baseline, 'size': [w, h], 'bytes': len(b)})
    mats = [mt.get('name') for mt in js.get('materials', [])]
    mat0 = js['materials'][0]
    has_maps = {
        'baseColor': 'baseColorTexture' in mat0.get('pbrMetallicRoughness', {}),
        'normal': 'normalTexture' in mat0,
        'metallicRoughness': 'metallicRoughnessTexture' in mat0.get('pbrMetallicRoughness', {}),
    }
    return {
        'min': mn, 'max': mx, 'dims': [mx[i] - mn[i] for i in range(3)],
        'triangles': tris, 'materials': mats, 'images': images, 'hasMaps': has_maps,
    }


def build_hero(name, spec, cc0_root):
    os.makedirs(OUT_DIR, exist_ok=True)
    reset()
    m = Mesh()
    spec['build'](m)
    res = spec.get('atlas', ATLAS_PX)
    obj, paints = to_object(m, name)

    unwrap(obj)
    pid, P_pos, Nn, ao, edge, mask = bake(obj, res, spec.get('overhead', False), spec.get('ao', 0.45))
    col, rough, metal, ao_out, nrm8 = synthesize_pbr_maps(
        name, paints, pid, P_pos, Nn, ao, edge, mask, res, spec.get('overhead', False), cc0_root
    )

    albedo_img = make_image(f'{name}-albedo', to_srgb8(col), res, 'sRGB')
    nrm_img = make_image(f'{name}-normal', nrm8, res, 'Non-Color')
    mr8 = np.stack([
        np.clip(np.round(ao_out * 255.0), 0, 255),
        np.clip(np.round(rough * 255.0), 0, 255),
        np.clip(np.round(metal * 255.0), 0, 255),
    ], axis=1).astype(np.uint8)
    mr_img = make_image(f'{name}-orm', mr8, res, 'Non-Color')

    assign_body_material(obj, albedo_img, nrm_img, mr_img)
    out_path = os.path.join(OUT_DIR, f'{name}.glb')
    export_glb(obj, out_path)

    info = read_glb(out_path)
    raw = open(out_path, 'rb').read()
    assert info['materials'][0] == 'body', f'{name}: first material {info["materials"][0]}'
    assert all(im['baseline'] and im['mime'] == 'image/jpeg' for im in info['images']), f'{name}: images {info["images"]}'
    assert all(info['hasMaps'].values()), f'{name}: missing PBR maps {info["hasMaps"]}'
    assert info['triangles'] <= spec['max_tris'], (
        f'{name}: {info["triangles"]} tris exceeds budget {spec["max_tris"]}'
    )

    used_cc0 = sorted({PAINTS[p]['cc0'] for p in paints if 'cc0' in PAINTS[p]})
    row = {
        'path': f'public/assets/landmarks/golden-gate/{name}.glb',
        'url': f'/assets/landmarks/golden-gate/{name}.glb',
        'slot': spec['slot'],
        'pivotAnchor': spec['pivot'],
        'sha256': hashlib.sha256(raw).hexdigest(),
        'bytes': len(raw),
        'triangles': info['triangles'],
        'dimensionsM': [round(d, 4) for d in info['dims']],
        'boundsM': {
            'min': [round(x, 4) for x in info['min']],
            'max': [round(x, 4) for x in info['max']],
        },
        'atlasPx': res,
        'materials': info['materials'],
        'maps': info['hasMaps'],
        'images': info['images'],
        'cc0Sources': [
            _CC0_PROVENANCE[k] for k in used_cc0 if k in _CC0_PROVENANCE
        ],
        'source': {
            'generator': 'deterministic Blender 5.1 model + Cycles bake sampled from 4K CC0 PBR maps (scripts/blender-landmarks/build_ggb_heroes.py)',
            'script': 'scripts/blender-landmarks/build_ggb_heroes.py',
            'scriptSha256': hashlib.sha256(open(SCRIPT, 'rb').read()).hexdigest(),
            'blender': bpy.app.version_string,
            'license': 'authored for this repository (material micro-detail from CC0-1.0 4K scans)',
        },
    }
    print(
        f'[ggb-heroes] {name}: {info["triangles"]} tris, {len(raw):,} B, '
        f'dims={row["dimensionsM"]}, bounds=[{row["boundsM"]["min"]}..{row["boundsM"]["max"]}]'
    )
    return row


# ============================================================================ studio inspection renders

def render_studio_sheets(render_dir, names):
    """Render Cycles studio sheets of re-imported `.glb` files for visual QA."""
    os.makedirs(render_dir, exist_ok=True)
    reset()
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 48
    sc.cycles.use_denoising = True
    for vt in ('AgX', 'Filmic', 'Standard'):
        try:
            sc.view_settings.view_transform = vt
            break
        except TypeError:
            continue

    world = bpy.data.worlds.new('studio_world')
    sc.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.56, 0.64, 0.74, 1.0)
    bg.inputs['Strength'].default_value = 0.75

    sun = bpy.data.objects.new('sun_key', bpy.data.lights.new('sun_key', 'SUN'))
    sun.data.energy = 3.8
    sun.data.color = (1.0, 0.94, 0.85)
    sun.data.angle = math.radians(2.2)
    sun.rotation_euler = (math.radians(44), math.radians(10), math.radians(-35))
    sc.collection.objects.link(sun)

    fill = bpy.data.objects.new('sun_fill', bpy.data.lights.new('sun_fill', 'SUN'))
    fill.data.energy = 1.1
    fill.data.color = (0.76, 0.86, 1.0)
    fill.data.angle = math.radians(16.0)
    fill.rotation_euler = (math.radians(56), math.radians(-10), math.radians(145))
    sc.collection.objects.link(fill)

    gmat = bpy.data.materials.new('studio_ground')
    gmat.use_nodes = True
    gbsdf = next(n for n in gmat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    gbsdf.inputs['Base Color'].default_value = (0.28, 0.28, 0.27, 1.0)
    gbsdf.inputs['Roughness'].default_value = 0.85

    def bounds(objs):
        bpy.context.view_layer.update()
        pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
        return (
            Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))),
            Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts))),
        )

    def shoot(path, objs, res_x, res_y, az, el=20.0, pad=1.18):
        mn, mx = bounds(objs)
        c = (mn + mx) * 0.5
        cam_d = bpy.data.cameras.new('cam')
        cam_d.type = 'ORTHO'
        cam = bpy.data.objects.new('cam', cam_d)
        sc.collection.objects.link(cam)
        d = Vector((
            math.sin(math.radians(az)) * math.cos(math.radians(el)),
            -math.cos(math.radians(az)) * math.cos(math.radians(el)),
            math.sin(math.radians(el)),
        ))
        cam.location = c + d * 45.0
        cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        rot = cam.rotation_euler.to_matrix()
        right, upv = rot @ Vector((1, 0, 0)), rot @ Vector((0, 1, 0))
        corners = [Vector((x, y, z)) for x in (mn.x, mx.x) for y in (mn.y, mx.y) for z in (mn.z, mx.z)]
        w = max(abs((p - c).dot(right)) for p in corners) * 2.0
        h = max(abs((p - c).dot(upv)) for p in corners) * 2.0
        cam_d.ortho_scale = max(w, h * (res_x / res_y)) * pad
        cam_d.clip_end = 500.0
        sc.camera = cam
        sc.render.resolution_x, sc.render.resolution_y = res_x, res_y
        sc.render.filepath = path
        bpy.ops.render.render(write_still=True)
        bpy.data.objects.remove(cam, do_unlink=True)

    for name in names:
        glb_path = os.path.join(OUT_DIR, f'{name}.glb')
        if not os.path.exists(glb_path):
            continue
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=glb_path)
        objs = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
        mn, mx = bounds(objs)
        gme = bpy.data.meshes.new('g')
        span = max(mx.x - mn.x, mx.y - mn.y, 1.0) * 3.0
        cx, cy = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5
        gme.from_pydata([
            (cx - span, cy - span, mn.z - 0.002),
            (cx + span, cy - span, mn.z - 0.002),
            (cx + span, cy + span, mn.z - 0.002),
            (cx - span, cy + span, mn.z - 0.002),
        ], [], [[0, 1, 2, 3]])
        gobj = bpy.data.objects.new('g', gme)
        gobj.data.materials.append(gmat)
        sc.collection.objects.link(gobj)
        az = 40.0 if name != 'ggb_cable_collar_band' else 28.0
        el = 14.0 if name == 'ggb_art_deco_lamp' else 22.0
        shoot(os.path.join(render_dir, f'studio-{name}.png'), objs, 900, 900, az=az, el=el)
        for o in objs + [gobj]:
            bpy.data.objects.remove(o, do_unlink=True)
    print(f'[ggb-heroes] studio sheets rendered to {render_dir}')


# ============================================================================ main

def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    render_dir = None
    if '--renders' in argv:
        i = argv.index('--renders')
        render_dir = argv[i + 1]
        del argv[i:i + 2]
    no_build = '--no-build' in argv
    only = [a for a in argv if not a.startswith('--')] or list(HEROES)

    cc0_root = discover_cc0_root()
    assert cc0_root is not None, (
        '4K CC0 PBR source directory not found (set EO_CC0_ROOT or populate external/cc0)'
    )
    print(f'[ggb-heroes] sampling 4K CC0 PBR maps from {cc0_root}')

    rows = {}
    if os.path.exists(PROVENANCE_PATH):
        rows = json.load(open(PROVENANCE_PATH)).get('assets', {})

    if not no_build:
        for name in only:
            rows[name] = build_hero(name, HEROES[name], cc0_root)
        os.makedirs(OUT_DIR, exist_ok=True)
        prov = {
            'version': 'ggb-heroes-v1',
            'note': (
                'Golden Gate Bridge authored F_UV0_MAPS hero GLBs built deterministically by '
                'scripts/blender-landmarks/build_ggb_heroes.py, sampling >= 4K CC0-1.0 scanned '
                'PBR maps (Poly Haven blue_metal_plate & painted_metal_shutter; ambientCG Metal009 '
                '& Planks010) combined with Cycles float32 AO/Bevel bakes. Frame: glTF Y-up, single '
                '`body` material carrying 1024x1024 baseline-JPEG albedo, tangent-space normal, '
                'and ORM (R=AO, G=roughness, B=metalness) maps.'
            ),
            'assets': {k: rows[k] for k in sorted(rows)},
        }
        with open(PROVENANCE_PATH, 'w') as f:
            json.dump(prov, f, indent=2)
            f.write('\n')
        print(f'[ggb-heroes] wrote {PROVENANCE_PATH}')

    if render_dir:
        render_studio_sheets(render_dir, only)


if __name__ == '__main__':
    main()
