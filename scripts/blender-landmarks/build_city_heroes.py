"""Build the San Francisco City Landmark F_UV0_MAPS Hero GLBs (Blender 5.x / Cycles).

Usage (headless):
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \\
      --python scripts/blender-landmarks/build_city_heroes.py -- [name ...] [--renders DIR] [--no-build]

Generates six deterministic, lightweight (< 1,000 tris each) authored hero GLBs
for San Francisco's Bay Bridge West Span, Ferry Building, Conservatory of Flowers,
and Mission Dolores Park:
  * bay_bridge_luminaire_hero.glb         - Art Deco galvanized steel luminaire + ribbed lens
  * ferry_arcade_lantern_hero.glb         - Historic dark wrought-iron & frosted-glass arcade lantern
  * ferry_bollard_hero.glb                - Fluted cast-iron waterfront bollard + weathered bronze cap
  * conservatory_botanical_plaque_hero.glb - Victorian cast-bronze botanical plaque & fluted stone urn
  * dolores_acorn_lamp_hero.glb           - Fluted dark-green SF acorn streetlamp + frosted globe
  * dolores_park_bench_hero.glb           - Weathered redwood-slat & cast-concrete SF park bench

Material pipeline:
  * Loads verified 4K CC0-1.0 PBR texture sets from `<repo>/external/cc0` (or
    `EO_CC0_ROOT`, falling back to git common-dir `external/cc0` in worktrees;
    never hard-codes an absolute path).
  * Cycles float32 bakes of paint ID, 3D object position, smooth normal,
    Ambient Occlusion, Bevel curvature edge mask, and exact UV coverage mask.
  * Triplanar-samples the 4K CC0 albedo, roughness/AO, and tangent-space normal
    relief per paint slot, combining real scanned 4K micro-detail with Cycles AO,
    convex edge wear, crevice verdigris/rust, base splash grime, and engraved
    plaque/fluting relief into a single 1024x1024 baseline-JPEG UV0 PBR atlas
    (albedo + tangent-space normal + ORM [R=AO, G=roughness, B=metalness]).
  * Audits every exported GLB (glTF 2.0 header, TEXCOORD_0, NORMAL, baseline
    JPEG, triangle count, bounds) and writes SHA-256 digests + 4K CC0 provenance
    to `public/assets/landmarks/city-heroes/city-heroes.provenance.json`.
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
OUT_DIR = os.path.join(ROOT, 'public', 'assets', 'landmarks', 'city-heroes')
PROVENANCE_PATH = os.path.join(OUT_DIR, 'city-heroes.provenance.json')

ATLAS_PX = 1024
JPEG_QUALITY = 90
BAKE_MARGIN = 8
SHARP_ANGLE = math.radians(44.0)
TAU = math.tau
PI = math.pi


# ============================================================================ 4K CC0 PBR source loader

CC0_SETS = {
    'metal009': {
        'id': 'Metal009',
        'source': 'ambientcg',
        'licence': 'CC0-1.0',
        'resolution': '4k',
        'albedo': 'ambientcg/Metal009/x/Metal009_4K-JPG_Color.jpg',
        'normal': 'ambientcg/Metal009/x/Metal009_4K-JPG_NormalGL.jpg',
        'roughness': 'ambientcg/Metal009/x/Metal009_4K-JPG_Roughness.jpg',
        'ao': None,
    },
    'painted_metal': {
        'id': 'painted_metal_shutter',
        'source': 'polyhaven',
        'licence': 'CC0-1.0',
        'resolution': '4k',
        'albedo': 'polyhaven/painted_metal_shutter/painted_metal_shutter_diff_4k.jpg',
        'normal': 'polyhaven/painted_metal_shutter/painted_metal_shutter_nor_gl_4k.jpg',
        'arm': 'polyhaven/painted_metal_shutter/painted_metal_shutter_arm_4k.jpg',
    },
    'sandstone': {
        'id': 'white_sandstone_blocks_02',
        'source': 'polyhaven',
        'licence': 'CC0-1.0',
        'resolution': '4k',
        'albedo': 'polyhaven/white_sandstone_blocks_02/white_sandstone_blocks_02_diff_4k.jpg',
        'normal': 'polyhaven/white_sandstone_blocks_02/white_sandstone_blocks_02_nor_gl_4k.jpg',
        'arm': 'polyhaven/white_sandstone_blocks_02/white_sandstone_blocks_02_arm_4k.jpg',
    },
    'planks010': {
        'id': 'Planks010',
        'source': 'ambientcg',
        'licence': 'CC0-1.0',
        'resolution': '4k',
        'albedo': 'ambientcg/Planks010/x/Planks010_4K-JPG_Color.jpg',
        'normal': 'ambientcg/Planks010/x/Planks010_4K-JPG_NormalGL.jpg',
        'roughness': 'ambientcg/Planks010/x/Planks010_4K-JPG_Roughness.jpg',
        'ao': 'ambientcg/Planks010/x/Planks010_4K-JPG_AmbientOcclusion.jpg',
    },
    'concrete042a': {
        'id': 'Concrete042A',
        'source': 'ambientcg',
        'licence': 'CC0-1.0',
        'resolution': '4k',
        'albedo': 'ambientcg/Concrete042A/x/Concrete042A_4K-JPG_Color.jpg',
        'normal': 'ambientcg/Concrete042A/x/Concrete042A_4K-JPG_NormalGL.jpg',
        'roughness': 'ambientcg/Concrete042A/x/Concrete042A_4K-JPG_Roughness.jpg',
        'ao': 'ambientcg/Concrete042A/x/Concrete042A_4K-JPG_AmbientOcclusion.jpg',
    },
}


def discover_cc0_root():
    """Locate `<repo>/external/cc0` without hard-coding any absolute path."""
    env = os.environ.get('EO_CC0_ROOT')
    if env and os.path.isdir(env):
        return os.path.abspath(env)
    direct = os.path.join(ROOT, 'external', 'cc0')
    if os.path.isdir(direct):
        return direct
    try:
        common = subprocess.check_output(
            ['git', 'rev-parse', '--git-common-dir'],
            cwd=ROOT,
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
        if common:
            common_abs = os.path.abspath(os.path.join(ROOT, common))
            parent_cc0 = os.path.join(os.path.dirname(common_abs), 'external', 'cc0')
            if os.path.isdir(parent_cc0):
                return parent_cc0
    except Exception:
        pass
    raise RuntimeError(
        '4K CC0 texture root not found; set EO_CC0_ROOT or run `python3 scripts/setup-assets.py`'
    )


_CC0_CACHE = {}


def _load_image_np(path, downsample=4):
    """Load a 4K JPEG via Blender into a numpy float32 array `(H, W, 3)` in [0, 1].

    Asserts source texture is >= 4096px wide, then box-filters down to 1024x1024
    for anti-aliased triplanar sampling onto our 1024x1024 baked UV atlas.
    """
    if not os.path.isfile(path):
        raise FileNotFoundError(f'Missing 4K CC0 texture: {path}')
    img = bpy.data.images.load(path, check_existing=False)
    w, h = img.size[0], img.size[1]
    assert w >= 4096 and h >= 4096, f'{path}: expected >= 4K texture, got {w}x{h}'
    buf = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(buf)
    bpy.data.images.remove(img)
    arr = buf.reshape(h, w, 4)[:, :, :3]
    if downsample > 1 and (h % downsample == 0) and (w % downsample == 0):
        nh, nw = h // downsample, w // downsample
        arr = arr.reshape(nh, downsample, nw, downsample, 3).mean(axis=(1, 3))
    return arr.astype(np.float32)


def get_cc0_set(cc0_root, key):
    """Load and cache a 4K CC0 PBR set (albedo linear ratio, roughness delta, height/bump)."""
    if key in _CC0_CACHE:
        return _CC0_CACHE[key]
    spec = CC0_SETS[key]
    alb = _load_image_np(os.path.join(cc0_root, spec['albedo']), downsample=4)
    # Convert sRGB to linear and normalize around mean luminance so tinting preserves scanned variation
    alb_lin = np.where(alb <= 0.04045, alb / 12.92, np.power((alb + 0.055) / 1.055, 2.4))
    mean_c = np.maximum(alb_lin.mean(axis=(0, 1), keepdims=True), 0.05)
    alb_rel = np.clip(alb_lin / mean_c, 0.35, 1.85).astype(np.float32)

    nrm = _load_image_np(os.path.join(cc0_root, spec['normal']), downsample=4)
    # Extract scalar micro-relief height proxy from normal slope (X+Y) + luminance detail
    nx = nrm[:, :, 0] * 2.0 - 1.0
    ny = nrm[:, :, 1] * 2.0 - 1.0
    lum = alb[:, :, 0] * 0.299 + alb[:, :, 1] * 0.587 + alb[:, :, 2] * 0.114
    lum_rel = lum - float(lum.mean())
    bump = np.clip(0.5 + 0.35 * (nx - ny) + 0.65 * lum_rel, 0.0, 1.0).astype(np.float32)

    if 'arm' in spec:
        arm = _load_image_np(os.path.join(cc0_root, spec['arm']), downsample=4)
        ao_map = arm[:, :, 0]
        rough_map = arm[:, :, 1]
    else:
        rough_map = _load_image_np(os.path.join(cc0_root, spec['roughness']), downsample=4)[:, :, 0]
        if spec.get('ao'):
            ao_map = _load_image_np(os.path.join(cc0_root, spec['ao']), downsample=4)[:, :, 0]
        else:
            ao_map = np.ones_like(rough_map)
    rough_delta = (rough_map - float(rough_map.mean())).astype(np.float32)

    out = {
        'alb_rel': alb_rel,
        'bump': bump,
        'rough_delta': rough_delta,
        'ao': ao_map.astype(np.float32),
        'meta': {
            'id': spec['id'],
            'source': spec['source'],
            'licence': spec['licence'],
            'resolution': spec['resolution'],
            'albedoRel': spec['albedo'],
            'normalRel': spec['normal'],
        },
    }
    _CC0_CACHE[key] = out
    return out


def sample_triplanar(cc0, P, N, tile_m, linear_axis=None):
    """Triplanar-sample a cached 4K CC0 set at 3D points `P` with normals `N`."""
    alb_tex = cc0['alb_rel']
    bump_tex = cc0['bump']
    rdel_tex = cc0['rough_delta']
    ao_tex = cc0['ao']
    h, w = bump_tex.shape

    def fetch(u, v):
        ix = np.mod(np.floor(u * w).astype(np.int64), w)
        iy = np.mod(np.floor(v * h).astype(np.int64), h)
        return alb_tex[iy, ix], bump_tex[iy, ix], rdel_tex[iy, ix], ao_tex[iy, ix]

    inv = 1.0 / max(tile_m, 1e-4)
    if linear_axis == 'x':
        # Directional timber grain aligned along bench length (+X)
        u = P[:, 0] * inv * 0.55
        v = (P[:, 1] * 1.1 + P[:, 2] * 1.1) * inv
        return fetch(u, v)

    w_abs = np.abs(N) ** 4
    w_sum = np.maximum(w_abs.sum(axis=1, keepdims=True), 1e-6)
    wt = w_abs / w_sum

    a_x, b_x, r_x, o_x = fetch(P[:, 2] * inv, P[:, 1] * inv)
    a_y, b_y, r_y, o_y = fetch(P[:, 0] * inv, P[:, 2] * inv)
    a_z, b_z, r_z, o_z = fetch(P[:, 0] * inv, P[:, 1] * inv)

    alb = a_x * wt[:, 0:1] + a_y * wt[:, 1:2] + a_z * wt[:, 2:3]
    bump = b_x * wt[:, 0] + b_y * wt[:, 1] + b_z * wt[:, 2]
    rdel = r_x * wt[:, 0] + r_y * wt[:, 1] + r_z * wt[:, 2]
    ao_s = o_x * wt[:, 0] + o_y * wt[:, 1] + o_z * wt[:, 2]
    return alb, bump, rdel, ao_s


# ============================================================================ paint palette

P = dict
PAINTS = {
    # Bay Bridge West Span Art Deco luminaire
    'bay_galv_steel': P(
        c='#8f9598', r=0.38, m=0.84, cc0='metal009', tile=0.55, cc0_str=0.42,
        bump=0.52, wear=0.38, wear_col='#c6ccd0', wear_metal=0.94, rust=0.12,
    ),
    'bay_steel_dark': P(
        c='#485055', r=0.46, m=0.78, cc0='metal009', tile=0.50, cc0_str=0.38,
        bump=0.50, wear=0.44, wear_col='#8d949a', wear_metal=0.92, rust=0.16,
    ),
    'bay_ribbed_lens': P(
        c='#eef2f0', r=0.18, m=0.0, cc0='metal009', tile=0.35, cc0_str=0.06,
        rib_lens=0.85, bump=0.18,
    ),

    # Ferry Building arcade lantern & waterfront bollard (clean 4K cast/rolled metal, zero shutter stripes)
    'wrought_iron': P(
        c='#202428', r=0.44, m=0.76, cc0='metal009', tile=0.48, cc0_str=0.34,
        bump=0.48, wear=0.42, wear_col='#6d747a', wear_metal=0.90, rust=0.10,
    ),
    'lantern_brass': P(
        c='#b88e46', r=0.30, m=0.90, cc0='metal009', tile=0.40, cc0_str=0.28,
        bump=0.32, wear=0.44, wear_col='#e4c57a', wear_metal=0.96,
    ),
    'frosted_glass': P(
        c='#f3ead8', r=0.18, m=0.0, cc0='concrete042a', tile=0.40, cc0_str=0.05,
        frosted=0.75, bump=0.12,
    ),
    'bollard_iron': P(
        c='#23292e', r=0.46, m=0.72, cc0='metal009', tile=0.52, cc0_str=0.36,
        bump=0.52, wear=0.48, wear_col='#707980', wear_metal=0.88, grime=0.42, rust=0.12,
    ),
    'weathered_bronze': P(
        c='#7a603a', r=0.36, m=0.84, cc0='metal009', tile=0.42, cc0_str=0.36,
        bump=0.44, wear=0.54, wear_col='#d6b166', wear_metal=0.94, verdigris=0.42,
    ),

    # Conservatory of Flowers botanical plaque & monolithic carved limestone pedestal urn
    'fluted_stone': P(
        c='#d4ccb9', r=0.76, m=0.0, cc0='concrete042a', tile=0.70, cc0_str=0.46,
        bump=0.58, wear=0.26, wear_col='#ebe5d8', grime=0.40, moss=0.34,
    ),
    'plaque_bronze_rim': P(
        c='#7e6338', r=0.34, m=0.86, cc0='metal009', tile=0.38, cc0_str=0.32,
        bump=0.40, wear=0.54, wear_col='#dab76b', wear_metal=0.95, verdigris=0.34,
    ),
    'plaque_tablet': P(
        c='#2c2317', r=0.46, m=0.74, cc0='metal009', tile=0.35, cc0_str=0.24,
        bump=0.30, plaque_text=1.0, verdigris=0.22,
    ),

    # Dolores Park historic SF acorn streetlamp & redwood/concrete bench
    'park_green_iron': P(
        c='#24332a', r=0.46, m=0.54, cc0='metal009', tile=0.58, cc0_str=0.34,
        bump=0.46, wear=0.44, wear_col='#607268', wear_metal=0.82, grime=0.36, rust=0.08,
    ),
    'acorn_globe': P(
        c='#f2ecde', r=0.18, m=0.0, cc0='concrete042a', tile=0.35, cc0_str=0.04,
        acorn_rib=0.85, bump=0.14,
    ),
    'redwood_slat': P(
        c='#7b4d31', r=0.70, m=0.0, cc0='planks010', tile=0.85, cc0_str=0.58,
        linear_axis='x', bump=0.74, fade=0.22, wear=0.34, wear_col='#a97955', grime=0.14,
    ),
    'cast_concrete': P(
        c='#b8b5af', r=0.82, m=0.0, cc0='concrete042a', tile=0.75, cc0_str=0.56,
        bump=0.70, wear=0.22, wear_col='#d4d1ca', grime=0.46, moss=0.18,
    ),
    'galv_bolt': P(
        c='#9fa6ac', r=0.32, m=0.90, cc0='metal009', tile=0.25, cc0_str=0.26,
        bump=0.28, wear=0.45, wear_col='#d4dae0', wear_metal=0.96,
    ),
}


def lin(hexstr):
    h = hexstr.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return np.array([x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c])


def to_srgb8(x):
    x = np.clip(x, 0.0, 1.0)
    s = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1.0 / 2.4) - 0.055)
    return np.clip(np.round(s * 255.0), 0, 255).astype(np.uint8)


# ============================================================================ Y-up modelling kit

def V3(x, y=None, z=None):
    return Vector(x) if y is None else Vector((x, y, z))


class Mesh:
    """Right-handed glTF Y-up builder converted to Blender Z-up via (x, -z, y)."""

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


def lathe(m, prof, sides, paint, at=(0, 0, 0), axis=None, shape=None, phase=0.0, caps=(True, True), q=None):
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
                f = shape(a) if shape else 1.0
                ring.append(m.vert((r * f * math.cos(a), y, r * f * math.sin(a))))
            rings.append(ring)
        centres.append((0.0, y, 0.0))
    _bridge(m, rings, centres, paint)
    if caps[0] and prof[0][0] > 1e-7:
        fi = len(m.f)
        m.face(rings[0], paint)
        m.orient_cap(fi, (0, -1, 0))
    if caps[1] and prof[-1][0] > 1e-7:
        fi = len(m.f)
        m.face(rings[-1], paint)
        m.orient_cap(fi, (0, 1, 0))
    m.place(mk, at=at, axis=axis, q=q)


def box(m, center, size, paint, q=None):
    mk = m.mark()
    hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
    pts = [
        (-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
        (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz),
    ]
    v = [m.vert(p) for p in pts]
    quads = [
        ((0, 3, 2, 1), (0, 0, -1)),
        ((4, 5, 6, 7), (0, 0, 1)),
        ((0, 1, 5, 4), (0, -1, 0)),
        ((2, 3, 7, 6), (0, 1, 0)),
        ((0, 4, 7, 3), (-1, 0, 0)),
        ((1, 2, 6, 5), (1, 0, 0)),
    ]
    for qidx, nrm in quads:
        fi = len(m.f)
        m.face([v[i] for i in qidx], paint)
        m.orient_cap(fi, nrm)
    m.place(mk, at=center, q=q)


def extrude_x(m, profile_yz, x0, x1, paint, caps=(True, True)):
    """Extrude a closed 2D `(y, z)` polygon along X from `x0` to `x1`."""
    r0 = [m.vert((x0, y, z)) for (y, z) in profile_yz]
    r1 = [m.vert((x1, y, z)) for (y, z) in profile_yz]
    cy = sum(p[0] for p in profile_yz) / len(profile_yz)
    cz = sum(p[1] for p in profile_yz) / len(profile_yz)
    _bridge(m, [r0, r1], [(x0, cy, cz), (x1, cy, cz)], paint, closed=True)
    if caps[0]:
        fi = len(m.f)
        m.face(r0, paint)
        m.orient_cap(fi, (-1, 0, 0))
    if caps[1]:
        fi = len(m.f)
        m.face(r1, paint)
        m.orient_cap(fi, (1, 0, 0))


def strut(m, a, b, r0, r1, sides, paint, caps=(True, True)):
    va, vb = V3(a), V3(b)
    d = vb - va
    L = d.length
    if L < 1e-6:
        return
    lathe(m, [(r0, 0.0), (r1, L)], sides, paint, at=va, axis=d, caps=caps)


def hex_bolt(m, pos, radius, height, paint, axis=(0, 1, 0)):
    lathe(
        m,
        [(radius * 1.25, 0.0), (radius * 1.25, height * 0.25), (radius, height * 0.28),
         (radius, height * 0.90), (radius * 0.78, height)],
        6,
        paint,
        at=pos,
        axis=axis,
    )


# ============================================================================ 6 City Landmark Hero Builders

def build_bay_bridge_luminaire(m):
    """Bay Bridge West Span industrial Art Deco galvanized steel luminaire + ribbed lens.

    Pivot (0, 0, 0) = top stringer/arm mounting plane center.
    Long axis along X (`2.44 m`), width `0.38 m` along Z, hanging down to `y = -0.32 m`.
    """
    # 1. Stepped Art Deco galvanized steel housing body (extruded X profile with chamfered end cowls)
    body_prof = [
        (-0.08, -0.11), (-0.08, 0.11),
        (-0.11, 0.14), (-0.15, 0.16),
        (-0.19, 0.19), (-0.23, 0.19),
        (-0.23, -0.19), (-0.19, -0.19),
        (-0.15, -0.16), (-0.11, -0.14),
    ]
    extrude_x(m, body_prof, -1.10, 1.10, 'bay_galv_steel', caps=(False, False))

    # Tapered Art Deco chamfered end cowls at +/-X
    for sign in (-1.0, 1.0):
        x_in = sign * 1.10
        x_out = sign * 1.22
        r_in = [m.vert((x_in, y, z)) for (y, z) in body_prof]
        r_out = [m.vert((x_out, y * 0.90 - 0.015, z * 0.74)) for (y, z) in body_prof]
        _bridge(m, [r_in, r_out], [(x_in, -0.15, 0.0), (x_out, -0.15, 0.0)], 'bay_galv_steel')
        fi = len(m.f)
        m.face(r_out, 'bay_galv_steel')
        m.orient_cap(fi, (sign, 0, 0))

    # 2. Art Deco triple dorsal cooling fin ribs on top spine
    for dz, h in [(-0.055, 0.025), (0.0, 0.036), (0.055, 0.025)]:
        box(m, (0.0, -0.08 + h * 0.5, dz), (2.10, h, 0.018), 'bay_steel_dark')

    # 3. Twin heavy bolted top suspension mounting brackets (flush at y=0)
    for bx in (-0.78, 0.78):
        box(m, (bx, -0.042, 0.0), (0.16, 0.084, 0.18), 'bay_steel_dark')
        box(m, (bx, -0.010, 0.0), (0.24, 0.020, 0.28), 'bay_galv_steel')
        for dx in (-0.08, 0.08):
            for dz in (-0.10, 0.10):
                hex_bolt(m, (bx + dx, -0.020, dz), 0.014, 0.016, 'galv_bolt', axis=(0, -1, 0))

    # 4. Dark anodized reflector bezel frame + 6 side latch clips
    for dz in (-0.165, 0.165):
        box(m, (0.0, -0.245, dz), (2.22, 0.032, 0.028), 'bay_steel_dark')
    for dx in (-1.09, 1.09):
        box(m, (dx, -0.245, 0.0), (0.042, 0.032, 0.358), 'bay_steel_dark')
    for lx in (-0.76, 0.0, 0.76):
        for dz in (-0.188, 0.188):
            box(m, (lx, -0.235, dz), (0.055, 0.045, 0.018), 'galv_bolt')

    # 5. Sculpted prismatic ribbed borosilicate diffuser lens underneath
    lens_prof = [
        (-0.235, -0.145), (-0.235, 0.145),
        (-0.275, 0.125), (-0.305, 0.065),
        (-0.312, 0.0),
        (-0.305, -0.065), (-0.275, -0.125),
    ]
    extrude_x(m, lens_prof, -1.04, 1.04, 'bay_ribbed_lens')


def build_ferry_arcade_lantern(m):
    """Ferry Building historic dark wrought-iron & frosted-glass hanging arcade lantern.

    Pivot (0, 0, 0) = top arcade ceiling rosette plate (`y = 0`).
    Hangs straight down to `y = -1.16 m`, max diameter `0.50 m`.
    """
    # 1. Beaux-Arts cast-iron ceiling rosette canopy & suspension stem
    lathe(
        m,
        [
            (0.145, 0.0), (0.145, -0.022), (0.115, -0.042),
            (0.065, -0.065), (0.040, -0.085),
            (0.018, -0.105), (0.018, -0.250),
            (0.036, -0.270), (0.040, -0.290), (0.036, -0.310),
            (0.018, -0.330), (0.018, -0.420),
            (0.048, -0.445), (0.036, -0.470),
        ],
        8,
        'wrought_iron',
        caps=(True, False),
    )

    # 2. Stepped 8-sided Beaux-Arts wrought-iron pagoda crown hood
    lathe(
        m,
        [
            (0.042, -0.465), (0.085, -0.495), (0.145, -0.535),
            (0.225, -0.585), (0.258, -0.610), (0.258, -0.635),
            (0.210, -0.650), (0.188, -0.650),
        ],
        8,
        'wrought_iron',
        phase=PI / 8.0,
        caps=(False, True),
    )

    # Inner warm aged-brass reflector collar inside upper hood
    lathe(
        m,
        [(0.175, -0.635), (0.175, -0.670), (0.155, -0.670)],
        8,
        'lantern_brass',
        phase=PI / 8.0,
    )

    # 3. 8-sided tapered warm frosted-glass lantern diffuser panes
    lathe(
        m,
        [
            (0.168, -0.655),
            (0.178, -0.685),
            (0.158, -0.860),
            (0.132, -1.010),
            (0.0, -1.025),
        ],
        8,
        'frosted_glass',
        phase=PI / 8.0,
        caps=(True, False),
    )

    # 4. 8 vertical wrought-iron corner mullions + mid horizontal sash band + bottom basket ring
    for i in range(8):
        a = PI / 8.0 + TAU * i / 8.0
        ca, sa = math.cos(a), math.sin(a)
        p_top = (0.192 * ca, -0.640, 0.192 * sa)
        p_bot = (0.146 * ca, -1.015, 0.146 * sa)
        strut(m, p_top, p_bot, 0.012, 0.011, 5, 'wrought_iron')
        # Decorative scrolled roof ridge rib on pagoda hood
        p_peak = (0.055 * ca, -0.480, 0.055 * sa)
        p_eave = (0.250 * ca, -0.615, 0.250 * sa)
        strut(m, p_peak, p_eave, 0.010, 0.012, 4, 'wrought_iron')

    # Bottom molded cast-iron basket & turned acorn drop finial
    lathe(
        m,
        [
            (0.152, -1.005), (0.156, -1.025), (0.125, -1.045),
            (0.068, -1.068), (0.036, -1.088), (0.044, -1.110),
            (0.024, -1.135), (0.0, -1.165),
        ],
        8,
        'wrought_iron',
        phase=PI / 8.0,
        caps=(True, False),
    )


def build_ferry_bollard(m):
    """Ferry Building fluted cast-iron waterfront/arcade bollard with weathered bronze cap.

    Pivot (0, 0, 0) = ground base center (`y = 0`), height `1.04 m`, base dia `0.34 m`.
    """
    # 1. Grounded bolted cast-iron base plinth + torus mouldings
    lathe(
        m,
        [
            (0.172, -0.04), (0.172, 0.035), (0.152, 0.055),
            (0.145, 0.115), (0.128, 0.140),
        ],
        12,
        'bollard_iron',
        caps=(True, False),
    )
    # 4 recessed anchor bolt heads on base flange
    for i in range(4):
        a = PI / 4.0 + TAU * i / 4.0
        hex_bolt(m, (0.155 * math.cos(a), 0.032, 0.155 * math.sin(a)), 0.014, 0.018, 'galv_bolt')

    # 2. Classic 8-flute tapered cast-iron shaft (16 sides -> alternating peaks & concave flutes!)
    lathe(
        m,
        [
            (0.126, 0.140),
            (0.120, 0.270),
            (0.112, 0.480),
            (0.104, 0.700),
            (0.100, 0.785),
        ],
        16,
        'bollard_iron',
        shape=lambda a: 1.0 + 0.068 * math.cos(8.0 * a),
        caps=(False, False),
    )

    # Twin decorative collar bands & stepped neck ring
    for (y0, y1, r) in [(0.265, 0.295, 0.130), (0.765, 0.805, 0.122)]:
        lathe(
            m,
            [(r * 0.92, y0 - 0.008), (r, y0), (r, y1), (r * 0.92, y1 + 0.008)],
            12,
            'bollard_iron',
            caps=(False, False),
        )

    # 2 opposing cast-iron chain-eye mooring lugs on +/-X
    for sign in (-1.0, 1.0):
        box(m, (sign * 0.125, 0.720, 0.0), (0.045, 0.055, 0.032), 'bollard_iron')

    # 3. Iconic domed weathered-bronze cap with finial crown
    lathe(
        m,
        [
            (0.118, 0.808),
            (0.128, 0.832),
            (0.124, 0.865),
            (0.106, 0.920),
            (0.072, 0.972),
            (0.036, 1.005),
            (0.042, 1.020),
            (0.022, 1.036),
            (0.0, 1.045),
        ],
        12,
        'weathered_bronze',
        caps=(True, False),
    )


def build_conservatory_botanical_plaque(m):
    """Conservatory of Flowers Victorian cast-bronze botanical plaque & fluted stone urn pedestal.

    Pivot (0, 0, 0) = brick floor center (`y = 0`), height `1.24 m`, plaque faces `+Z`.
    """
    # 1. Stepped square carved stone Victorian plinth
    box(m, (0.0, 0.045, 0.0), (0.46, 0.09, 0.46), 'fluted_stone')
    box(m, (0.0, 0.120, 0.0), (0.39, 0.06, 0.39), 'fluted_stone')

    # 2. Classic 8-flute carved stone pedestal shaft (16 sides for real sculpted fluting!) + Attic base + capital abacus
    lathe(
        m,
        [(0.175, 0.150), (0.165, 0.185), (0.145, 0.215)],
        16,
        'fluted_stone',
        caps=(True, False),
    )
    lathe(
        m,
        [(0.142, 0.215), (0.136, 0.490), (0.128, 0.745)],
        16,
        'fluted_stone',
        shape=lambda a: 1.0 + 0.068 * math.cos(8.0 * a),
        caps=(False, False),
    )
    lathe(
        m,
        [(0.132, 0.745), (0.158, 0.778), (0.172, 0.805)],
        16,
        'fluted_stone',
        caps=(False, True),
    )
    box(m, (0.0, 0.835, 0.0), (0.38, 0.06, 0.38), 'fluted_stone')

    # 3. Sculpted Victorian gadrooned campana pedestal urn trim crowning the capital
    lathe(
        m,
        [
            (0.118, 0.865), (0.100, 0.905), (0.072, 0.945),
            (0.120, 0.985), (0.162, 1.060), (0.178, 1.135),
            (0.190, 1.168), (0.172, 1.182), (0.145, 1.160),
            (0.105, 1.120), (0.055, 1.135), (0.068, 1.170),
            (0.042, 1.215), (0.0, 1.245),
        ],
        16,
        'fluted_stone',
        shape=lambda a: 1.0 + 0.042 * math.cos(8.0 * a),
        caps=(True, False),
    )

    # 4. Upward-tilted (-34 deg) Victorian cast-bronze botanical specimen plaque facing +Z viewer
    q_tilt = Quaternion((1.0, 0.0, 0.0), math.radians(-34.0))
    plaque_center = (0.0, 0.84, 0.245)
    # Twin scrolled cast-bronze bracket arms anchoring plaque cleanly to capital/shaft
    for sx in (-0.115, 0.115):
        strut(m, (sx, 0.66, 0.130), (sx, 0.79, 0.225), 0.015, 0.014, 5, 'plaque_bronze_rim')
        strut(m, (sx, 0.84, 0.180), (sx, 0.85, 0.232), 0.014, 0.013, 5, 'plaque_bronze_rim')

    # Outer beveled cast-bronze frame
    box(m, plaque_center, (0.38, 0.24, 0.024), 'plaque_bronze_rim', q=q_tilt)
    # Recessed dark oxidized bronze tablet face (sits cleanly proud on +Z in local frame)
    face_off = q_tilt @ Vector((0.0, 0.0, 0.013))
    box(m, tuple(Vector(plaque_center) + face_off), (0.33, 0.19, 0.008), 'plaque_tablet', q=q_tilt)
    # 4 corner cast-bronze rosette rivets
    for dx in (-0.165, 0.165):
        for dy in (-0.098, 0.098):
            off = q_tilt @ Vector((dx, dy, 0.014))
            n_dir = q_tilt @ Vector((0.0, 0.0, 1.0))
            hex_bolt(m, tuple(Vector(plaque_center) + off), 0.010, 0.007, 'plaque_bronze_rim', axis=n_dir)


def build_dolores_acorn_lamp(m):
    """Dolores Park fluted dark-green cast-iron historic SF acorn streetlamp.

    Pivot (0, 0, 0) = ground center (`y = 0`, buried plinth skirt down to `-0.22 m`).
    Frosted milk-glass acorn globe centered at `y = 4.65 m` (matching `ACORN_LAMP_HEIGHT_M`),
    ornate cast-iron spire finial reaches `y = 5.14 m`.
    """
    # 1. Stepped octagonal Victorian cast-iron plinth with buried hillside skirt
    lathe(
        m,
        [
            (0.225, -0.22), (0.225, 0.08), (0.205, 0.14),
            (0.175, 0.22), (0.162, 0.68), (0.135, 0.78),
            (0.115, 0.86), (0.092, 0.94),
        ],
        8,
        'park_green_iron',
        phase=PI / 8.0,
        caps=(True, False),
    )
    # Proud electrical access door plate on +Z plinth face + 2 bronze fasteners
    box(m, (0.0, 0.44, 0.155), (0.14, 0.30, 0.020), 'park_green_iron')
    for dy in (-0.11, 0.11):
        hex_bolt(m, (0.0, 0.44 + dy, 0.166), 0.010, 0.008, 'galv_bolt', axis=(0, 0, 1))

    # 2. Slender 8-flute tapered dark-green cast-iron column (16 sides -> crisp physical fluting!)
    lathe(
        m,
        [
            (0.090, 0.94),
            (0.078, 2.00),
            (0.066, 3.25),
            (0.056, 4.18),
        ],
        16,
        'park_green_iron',
        shape=lambda a: 1.0 + 0.065 * math.cos(8.0 * a),
        caps=(False, False),
    )

    # 3. Ornate flared Victorian capital calyx + 4 decorative support scroll ribs
    lathe(
        m,
        [
            (0.060, 4.16), (0.094, 4.21), (0.074, 4.26),
            (0.110, 4.33), (0.145, 4.39), (0.132, 4.43),
        ],
        10,
        'park_green_iron',
        caps=(False, True),
    )
    for i in range(4):
        a = TAU * i / 4.0
        ca, sa = math.cos(a), math.sin(a)
        strut(m, (0.065 * ca, 4.18, 0.065 * sa), (0.138 * ca, 4.39, 0.138 * sa), 0.014, 0.012, 4, 'park_green_iron')

    # 4. Vertically ribbed translucent frosted milk-glass acorn luminaire globe (16 sides, 8 crisp flutes!)
    lathe(
        m,
        [
            (0.118, 4.41),
            (0.175, 4.50),
            (0.200, 4.63),
            (0.194, 4.77),
            (0.148, 4.88),
            (0.090, 4.94),
        ],
        16,
        'acorn_globe',
        shape=lambda a: 1.0 + 0.028 * math.cos(8.0 * a),
        caps=(False, False),
    )

    # 5. Tiered cast-iron acorn leaf cap & pointed Victorian spire finial (`y = 4.92..5.14 m`)
    lathe(
        m,
        [
            (0.096, 4.92), (0.086, 4.96), (0.048, 5.00),
            (0.054, 5.02), (0.026, 5.06), (0.012, 5.10),
            (0.0, 5.15),
        ],
        8,
        'park_green_iron',
        caps=(True, False),
    )


def build_dolores_park_bench(m):
    """Dolores Park weathered redwood-slat & cast-concrete SF park bench with bolt fasteners.

    Pivot (0, 0, 0) = floor center (`y = 0`, concrete feet extend to `-0.12 m` for sloped hills).
    Width `1.92 m` along X, depth `0.62 m` along Z, faces `+Z`, seat `y = 0.45 m`, back `y = 0.86 m`.
    """
    # 1. Twin sculpted SF Rec & Park cast-concrete contoured end stanchions (`x = +/-0.72 m`)
    # Profile in (y, z) extruded along X for crisp chamfered side silhouettes
    stanchion_prof = [
        (-0.12, 0.25),   # front foot bottom (buried skirt)
        (0.06, 0.25),    # front foot flare
        (0.41, 0.22),    # front seat knee
        (0.43, 0.16),    # seat rail front top
        (0.39, -0.17),   # seat rail rear dip
        (0.84, -0.27),   # rear backrest upright top
        (0.84, -0.34),   # rear backrest outer spine top
        (0.34, -0.25),   # rear lumbar heel
        (-0.12, -0.24),  # rear foot bottom
        (-0.12, -0.11),  # rear foot inner heel
        (0.18, -0.11),   # inner arch rear
        (0.24, 0.00),    # central underside arch crown
        (0.18, 0.12),    # inner arch front
        (-0.12, 0.12),   # front foot inner toe
    ]
    for sx in (-0.72, 0.72):
        extrude_x(m, stanchion_prof, sx - 0.052, sx + 0.052, 'cast_concrete')
        # Molded concrete armrest lip hugging front/mid stanchion top
        box(m, (sx, 0.56, 0.04), (0.092, 0.055, 0.36), 'cast_concrete')
        box(m, (sx, 0.48, 0.18), (0.084, 0.13, 0.068), 'cast_concrete')

    # Central galvanized steel under-seat & rear slat tie-straps (cleanly tucked behind/under slats!)
    box(m, (0.0, 0.410, 0.025), (0.038, 0.014, 0.35), 'galv_bolt')
    box(m, (0.0, 0.700, -0.244), (0.038, 0.30, 0.014), 'galv_bolt',
        q=Quaternion((1.0, 0.0, 0.0), math.radians(-14.0)))

    # 2. Five contoured weathered California redwood seat slats (`1.92 m` along X)
    seat_slats = [
        (0.448, 0.200, 8.0),
        (0.440, 0.115, 2.0),
        (0.432, 0.030, -2.0),
        (0.425, -0.055, -5.0),
        (0.422, -0.138, -8.0),
    ]
    for (sy, sz, pitch_deg) in seat_slats:
        q = Quaternion((1.0, 0.0, 0.0), math.radians(pitch_deg))
        box(m, (0.0, sy, sz), (1.92, 0.036, 0.072), 'redwood_slat', q=q)
        # Raised galvanized carriage-bolt heads over each concrete stanchion
        up_n = q @ Vector((0.0, 1.0, 0.0))
        top_off = up_n * 0.018
        for sx in (-0.72, 0.72):
            hex_bolt(m, (sx + top_off.x, sy + top_off.y, sz + top_off.z), 0.011, 0.008, 'galv_bolt', axis=up_n)

    # 3. Three contoured weathered California redwood backrest slats (ergonomic 14° rake)
    q_back = Quaternion((1.0, 0.0, 0.0), math.radians(-14.0))
    back_n = q_back @ Vector((0.0, 0.0, 1.0))
    for (by, bz) in [(0.585, -0.195), (0.705, -0.225), (0.825, -0.255)]:
        box(m, (0.0, by, bz), (1.92, 0.082, 0.030), 'redwood_slat', q=q_back)
        bolt_off = back_n * 0.015
        for sx in (-0.72, 0.72):
            hex_bolt(m, (sx + bolt_off.x, by + bolt_off.y, bz + bolt_off.z), 0.011, 0.008, 'galv_bolt', axis=back_n)


HEROES = {
    'bay_bridge_luminaire_hero': {
        'build': build_bay_bridge_luminaire,
        'landmark': 'Bay Bridge West Span',
        'slot': 'bay_bridge_roadway_and_lower_deck_luminaire',
        'pivot': 'top stringer/arm mounting center (0, 0, 0); long axis along +X (2.44 m), hangs to y = -0.31 m',
        'overhead': True,
        'ao': 0.28,
        'bevel': None,
        'cc0_keys': ['metal009'],
    },
    'ferry_arcade_lantern_hero': {
        'build': build_ferry_arcade_lantern,
        'landmark': 'Ferry Building',
        'slot': 'ferry_building_arcade_hanging_lantern',
        'pivot': 'arcade ceiling canopy center (0, 0, 0); hangs down to y = -1.16 m',
        'overhead': True,
        'ao': 0.30,
        'bevel': None,
        'cc0_keys': ['metal009', 'concrete042a'],
    },
    'ferry_bollard_hero': {
        'build': build_ferry_bollard,
        'landmark': 'Ferry Building',
        'slot': 'ferry_building_waterfront_arcade_bollard',
        'pivot': 'plaza ground center (0, 0, 0); height 1.04 m with 0.04 m buried base skirt',
        'overhead': False,
        'ao': 0.32,
        'bevel': None,
        'cc0_keys': ['metal009'],
    },
    'conservatory_botanical_plaque_hero': {
        'build': build_conservatory_botanical_plaque,
        'landmark': 'Conservatory of Flowers',
        'slot': 'conservatory_botanical_plaque_and_pedestal_urn',
        'pivot': 'floor plinth center (0, 0, 0); height 1.24 m, upward-angled bronze plaque faces +Z',
        'overhead': False,
        'ao': 0.34,
        'bevel': None,
        'cc0_keys': ['concrete042a', 'metal009'],
    },
    'dolores_acorn_lamp_hero': {
        'build': build_dolores_acorn_lamp,
        'landmark': 'Mission Dolores Park',
        'slot': 'dolores_park_historic_sf_acorn_streetlamp',
        'pivot': 'ground base center (0, 0, 0); buried skirt to -0.22 m, globe at 4.65 m, finial 5.15 m',
        'overhead': False,
        'ao': 0.36,
        'bevel': None,
        'cc0_keys': ['metal009', 'concrete042a'],
    },
    'dolores_park_bench_hero': {
        'build': build_dolores_park_bench,
        'landmark': 'Mission Dolores Park',
        'slot': 'dolores_park_redwood_and_concrete_bench',
        'pivot': 'ground center (0, 0, 0); long axis along +X (1.92 m), faces +Z, seat height 0.44 m',
        'overhead': False,
        'ao': 0.34,
        'bevel': None,
        'cc0_keys': ['planks010', 'concrete042a', 'metal009'],
    },
}


# ============================================================================ Blender mesh conversion & Cycles bake

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def select_only(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def to_object(m, name):
    # Convert glTF Y-up `(x, y, z)` to Blender Z-up `(x, -z, y)` (det = +1)
    verts = [(x, -z, y) for (x, y, z) in m.v]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], m.f)
    me.update()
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
        angle_limit=math.radians(60),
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
        'ao':   (ao.outputs['AO'], 16, BAKE_MARGIN),
        'edge': (edge.outputs[0], 10, BAKE_MARGIN),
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


# ============================================================================ 4K CC0 PBR synthesis & normal map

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


def fbm(P_pts, seed, octaves=3):
    tot, amp, norm = np.zeros(len(P_pts)), 1.0, 0.0
    for o in range(octaves):
        tot += vnoise(P_pts * (2.0 ** o), seed + o * 1013) * amp
        norm += amp
        amp *= 0.5
    return tot / norm


def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def synthesize_pbr(name, cc0_root, paints, pid, P_pos, Nn, ao, edge, mask, res, overhead):
    """Combine 4K CC0 scanned textures with Cycles AO, curvature wear, patina & tangent normals."""
    n = len(pid)
    seed = zlib.crc32(name.encode())
    y = P_pos[:, 1]
    up = np.clip(Nn[:, 1], 0.0, 1.0)
    n1 = fbm(P_pos * 4.5, seed + 1, 3)
    n2 = fbm(P_pos * 18.0, seed + 2, 3)

    em = np.clip(edge * 6.0, 0.0, 1.0)
    convex = em * ss(0.45, 0.88, ao)

    dust_col = lin('#5e5548')
    rust_col = lin('#6b381e')
    verd_col = lin('#446e5c')
    moss_col = lin('#3a542c')
    gold_ink = lin('#d6b264')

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
        ao_local = ao[s].copy()

        # 1. Triplanar 4K CC0 scan micro-albedo, roughness modulation, AO & bump relief
        if p.get('cc0'):
            cc0 = get_cc0_set(cc0_root, p['cc0'])
            alb_rel, bump_s, rdel_s, ao_s = sample_triplanar(
                cc0, P_pos[s], Nn[s], p.get('tile', 0.6), linear_axis=p.get('linear_axis')
            )
            strength = p.get('cc0_str', 0.45)
            c *= (1.0 + strength * (alb_rel - 1.0))
            r += rdel_s * (0.28 * strength + 0.08)
            h += p.get('bump', 0.5) * (bump_s - 0.5) * 1.4
            ao_local = ao_local * (0.78 + 0.22 * ao_s)

        # 2. Optical prismatic ribs on Bay Bridge luminaire lens
        if p.get('rib_lens'):
            rib = 0.5 + 0.5 * np.sin(P_pos[s, 2] * 340.0)
            c *= (0.93 + 0.09 * rib)[:, None]
            r += 0.05 * (1.0 - rib)
            h += 0.68 * rib

        # 3. Frosted architectural milk glass subtle vertical warmth & micro-etch
        if p.get('frosted'):
            glow = ss(-1.02, -0.68, y[s])
            c *= (0.86 + 0.18 * glow)[:, None]
            h += 0.14 * (n2[s] - 0.5)

        # 4. Fluted vertical ribbing on Dolores Park acorn globe
        if p.get('acorn_rib'):
            ang = np.arctan2(P_pos[s, 2], P_pos[s, 0])
            rib = 0.5 + 0.5 * np.cos(ang * 36.0)
            glow = ss(4.42, 4.78, y[s])
            c *= (0.88 + 0.14 * glow * (0.92 + 0.08 * rib))[:, None]
            h += 0.52 * rib

        # 5. Engraved Victorian botanical specimen bronze plaque lines & ornate border relief
        if p.get('plaque_text'):
            # Project onto upward-tilted (-34 deg around X) plaque local axes
            u_p = P_pos[s, 0]
            ang_p = math.radians(34.0)
            v_p = (P_pos[s, 1] - 0.84) * math.cos(ang_p) + (P_pos[s, 2] - 0.245) * math.sin(ang_p)
            in_border = (np.abs(u_p) > 0.145) | (np.abs(v_p) > 0.078)
            inner_frame = (~in_border) & ((np.abs(u_p) > 0.138) | (np.abs(v_p) > 0.072))
            # Fine decorative Victorian header rule + botanical medallion emblem + delicate engraved text lines
            header_rule = (np.abs(u_p) < 0.120) & (np.abs(v_p - 0.026) < 0.0028)
            medallion = (np.hypot(u_p, v_p - 0.052) < 0.015) & (np.hypot(u_p, v_p - 0.052) > 0.010)
            text_bands = np.zeros(cnt, dtype=bool)
            for vy, half_w, freq in [
                (0.050, 0.108, 420.0),
                (0.008, 0.112, 520.0),
                (-0.010, 0.102, 540.0),
                (-0.028, 0.094, 520.0),
                (-0.046, 0.076, 560.0),
            ]:
                # Keep medallion clear on title row
                keep = (np.abs(u_p) > 0.024) if vy > 0.04 else np.ones(cnt, dtype=bool)
                band = (np.abs(v_p - vy) < 0.0038) & (np.abs(u_p) < half_w) & keep
                glyph = (np.sin(u_p * freq + vy * 310.0) > -0.25) & (np.sin(u_p * 72.0 + vy * 120.0) > -0.65)
                text_bands |= (band & glyph)
            raised = (inner_frame | header_rule | medallion | text_bands).astype(np.float64)
            c = c + (gold_ink - c) * (raised * 0.72)[:, None]
            r = r + (0.32 - r) * (raised * 0.72)
            mt = mt + (0.94 - mt) * (raised * 0.72)
            h += raised * 0.75

        # 6. Sun-bleach fade on upward-facing timber slats
        if p.get('fade'):
            lum = (c * np.array([0.2126, 0.7152, 0.0722])).sum(1, keepdims=True)
            faded = lum * 1.16 + 0.02
            k = (p['fade'] * (0.30 + 0.70 * up[s]) * (0.55 + 0.75 * n1[s]))[:, None]
            c = c + (faded - c) * np.clip(k, 0.0, 0.75)
            r += 0.07 * k[:, 0]

        # 7. Convex Cycles Bevel edge wear (polished bronze/steel/wood corners)
        if p.get('wear'):
            w = p['wear'] * ss(0.12, 0.56, convex[s]) * (0.48 + 0.52 * ss(0.28, 0.72, n2[s]))
            c = c + (lin(p.get('wear_col', '#a0a0a0')) - c) * w[:, None]
            r = r + (0.36 - r) * w
            mt = mt + (p.get('wear_metal', mt) - mt) * w

        # 8. Marine rust & bronze verdigris nestled inside AO crevices
        if p.get('rust'):
            q = n2[s] * 0.50 + (1.0 - ao_local) * 0.45 + n1[s] * 0.15
            rr = np.clip(p['rust'] * ss(0.50, 0.80, q) * 2.1, 0.0, 0.75)
            c = c + (rust_col * (0.80 + 0.40 * n1[s])[:, None] - c) * rr[:, None]
            r = r + (0.88 - r) * rr
            mt = mt * (1.0 - rr)

        if p.get('verdigris'):
            q = (1.0 - ao_local) * 0.55 + n2[s] * 0.35 + up[s] * 0.15
            vg = np.clip(p['verdigris'] * ss(0.46, 0.76, q) * 1.8, 0.0, 0.72)
            c = c + (verd_col * (0.82 + 0.36 * n1[s])[:, None] - c) * vg[:, None]
            r = r + (0.86 - r) * vg
            mt = mt * (1.0 - vg * 0.85)

        # 9. Base ground splash grime & damp greenhouse/park moss
        if p.get('grime') and not overhead:
            g = p['grime'] * (0.72 * (1.0 - ss(0.0, 0.22, y[s])) + 0.38 * (1.0 - ao_local)) * (0.62 + 0.65 * n2[s])
            g = np.clip(g, 0.0, 0.76)
            c = c + (dust_col * (0.82 + 0.36 * n1[s])[:, None] - c) * g[:, None]
            r = r + (0.92 - r) * g
            mt = mt * (1.0 - g * 0.85)

        if p.get('moss') and not overhead:
            ms = p['moss'] * (1.0 - ss(0.02, 0.28, y[s])) * ss(0.32, 0.72, n1[s] * 0.6 + n2[s] * 0.4)
            ms = np.clip(ms, 0.0, 0.65)
            c = c + (moss_col - c) * ms[:, None]
            r = r + (0.94 - r) * ms

        c *= (0.62 + 0.38 * ao_local)[:, None]
        col[s] = c
        rough[s] = r
        metal[s] = mt
        height[s] = h
        ao_out[s] = ao_local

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

    return (
        np.clip(col, 0.0, 1.0),
        np.clip(rough, 0.06, 1.0),
        np.clip(metal, 0.0, 1.0),
        np.clip(ao_out, 0.0, 1.0),
        nrm8,
    )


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
        i = b.find(b'\xff\xc0')
        if i >= 0:
            h, w = struct.unpack_from('>HH', b, i + 5)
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

    if spec.get('bevel'):
        w, seg = spec['bevel']
        select_only(obj)
        mod = obj.modifiers.new('bevel', 'BEVEL')
        mod.width = w
        mod.segments = seg
        mod.limit_method = 'ANGLE'
        mod.angle_limit = math.radians(48)
        mod.use_clamp_overlap = True
        bpy.ops.object.modifier_apply(modifier='bevel')
        obj.data.set_sharp_from_angle(angle=SHARP_ANGLE)

    unwrap(obj)
    pid, P_pos, Nn, ao, edge, mask = bake(obj, res, spec.get('overhead', False), spec.get('ao', 0.30))
    col, rough, metal, ao_out, nrm8 = synthesize_pbr(
        name, cc0_root, paints, pid, P_pos, Nn, ao, edge, mask, res, spec.get('overhead', False)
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
    assert info['triangles'] <= 1200, f'{name}: {info["triangles"]} tris exceeds lightweight hero target'

    cc0_sources = [get_cc0_set(cc0_root, k)['meta'] for k in spec['cc0_keys']]
    row = {
        'path': f'public/assets/landmarks/city-heroes/{name}.glb',
        'url': f'/assets/landmarks/city-heroes/{name}.glb',
        'landmark': spec['landmark'],
        'slot': spec['slot'],
        'pivotAnchor': spec['pivot'],
        'sha256': hashlib.sha256(raw).hexdigest(),
        'bytes': len(raw),
        'triangles': info['triangles'],
        'dimensionsM': [round(d, 4) for d in info['dims']],
        'boundsM': {'min': [round(x, 4) for x in info['min']], 'max': [round(x, 4) for x in info['max']]},
        'atlasPx': res,
        'materials': info['materials'],
        'maps': info['hasMaps'],
        'images': info['images'],
        'cc0Sources': cc0_sources,
        'source': {
            'generator': 'procedural Blender model + Cycles-baked 4K CC0 PBR atlas (scripts/blender-landmarks/build_city_heroes.py)',
            'script': 'scripts/blender-landmarks/build_city_heroes.py',
            'scriptSha256': hashlib.sha256(open(SCRIPT, 'rb').read()).hexdigest(),
            'blender': bpy.app.version_string,
            'license': 'CC0-1.0 textures / authored geometry for this repository',
        },
    }
    print(f'[city-heroes] {name}: {info["triangles"]} tris, {len(raw):,} B, dims={row["dimensionsM"]}, '
          f'bounds=[{row["boundsM"]["min"]}..{row["boundsM"]["max"]}]')
    return row


# ============================================================================ studio QA renders

def render_studio_sheets(render_dir, names):
    os.makedirs(render_dir, exist_ok=True)
    reset()
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 32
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
    bg.inputs['Color'].default_value = (0.55, 0.60, 0.66, 1.0)
    bg.inputs['Strength'].default_value = 0.75

    sun = bpy.data.objects.new('sun_key', bpy.data.lights.new('sun_key', 'SUN'))
    sun.data.energy = 3.8
    sun.data.color = (1.0, 0.93, 0.84)
    sun.data.angle = math.radians(2.5)
    sun.rotation_euler = (math.radians(46), math.radians(12), math.radians(-38))
    sc.collection.objects.link(sun)

    fill = bpy.data.objects.new('sun_fill', bpy.data.lights.new('sun_fill', 'SUN'))
    fill.data.energy = 1.2
    fill.data.color = (0.76, 0.86, 1.0)
    fill.data.angle = math.radians(18.0)
    fill.rotation_euler = (math.radians(58), math.radians(-10), math.radians(140))
    sc.collection.objects.link(fill)

    gmat = bpy.data.materials.new('studio_ground')
    gmat.use_nodes = True
    gbsdf = next(n for n in gmat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    gbsdf.inputs['Base Color'].default_value = (0.24, 0.24, 0.23, 1.0)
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
        cam.location = c + d * 40.0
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
        cleanup = list(objs)
        if name != 'bay_bridge_luminaire_hero':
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
            cleanup.append(gobj)
        el = -24.0 if name == 'bay_bridge_luminaire_hero' else 22.0
        az = 30.0 if name != 'conservatory_botanical_plaque_hero' else 18.0
        shoot(os.path.join(render_dir, f'studio-{name}.png'), objs, 768, 768, az=az, el=el)
        for o in cleanup:
            bpy.data.objects.remove(o, do_unlink=True)
    print(f'[city-heroes] studio sheets rendered to {render_dir}')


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
    rows = {}
    if os.path.exists(PROVENANCE_PATH):
        rows = json.load(open(PROVENANCE_PATH)).get('assets', {})

    if not no_build:
        for name in only:
            rows[name] = build_hero(name, HEROES[name], cc0_root)
        os.makedirs(OUT_DIR, exist_ok=True)
        prov = {
            'version': 'city-heroes-v1',
            'note': 'San Francisco city landmark F_UV0_MAPS hero GLBs (Bay Bridge West Span, '
                    'Ferry Building, Conservatory of Flowers, Mission Dolores Park) built deterministically '
                    'by scripts/blender-landmarks/build_city_heroes.py from verified >= 4K CC0-1.0 PBR sources '
                    'and Cycles AO/bevel bakes. Frame: glTF Y-up, single `body` material carrying 1024x1024 '
                    'baseline-JPEG albedo, tangent-space normal, and ORM (R=AO, G=roughness, B=metalness) maps.',
            'assets': {k: rows[k] for k in sorted(rows)},
        }
        with open(PROVENANCE_PATH, 'w') as f:
            json.dump(prov, f, indent=2)
            f.write('\n')
        print(f'[city-heroes] wrote {PROVENANCE_PATH}')

    if render_dir:
        render_studio_sheets(render_dir, only)


if __name__ == '__main__':
    main()
