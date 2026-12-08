"""Build the Embarcadero & Ferry Building hero street-prop GLBs (v1).

Usage (headless, Blender 4.5 / 5.x):
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \\
      --python scripts/assets/build-embarcadero-props-v1.py -- \\
      [kind ...] [--renders DIR] [--no-build]

Assets built into public/assets/street-props/:
  1. lampEmbarcadero-v1.glb      - Historic SF Embarcadero teal-blue twin-globe streetlamp
                                   (5.45 m tall, +/-0.68 m scroll cross-arms along +/-X,
                                   materials: ["body", "lamp_glass"], <= 3,600 tris).
  2. ferryCafePatio-v1.glb       - Modular 1-bay Ferry Building south arcade cafe patio
                                   (4.20 m x 2.70 m x 2.58 m; golden-yellow octagonal
                                   canvas market umbrella, 2 charcoal-green bistro tables,
                                   4 slatted metal chairs, cast-iron X-brace railing/posts,
                                   and chamfered planter with dark soil & low shrub;
                                   materials: ["body"], <= 5,500 tris).
  3. embarcaderoTreeGrate-v1.glb - Circular multi-segment weathered bronze/cast-iron
                                   Embarcadero promenade tree grate (1.80 m outer diameter,
                                   y = -0.020..+0.025 m watertight skirt & beveled rim,
                                   0.56 m inner bark-mulch opening; materials: ["body"],
                                   <= 1,800 tris).

Provenance manifest written alongside the GLBs:
  public/assets/street-props/embarcadero-props-v1.provenance.json

Frame convention (matches street-props-v2 and eo-render props_lib.rs):
  glTF Y-up, metres, scale 1.0, origin at ground center y = 0.0,
  +X along street/promenade/arcade frontage, -Z toward roadway/promenade front,
  +Z toward sidewalk/arcade back.
  Each GLB embeds 3 baseline 512x512 JPEGs (supersampled from 1024x1024 Cycles bakes):
  albedo (sRGB), tangent-space normal (OpenGL +Y), and ORM (R=AO, G=roughness, B=metalness).
"""

import bpy
import hashlib
import json
import math
import os
import struct
import sys
import tempfile
import zlib

import numpy as np
from mathutils import Matrix, Quaternion, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SCRIPT = os.path.abspath(__file__)
OUT_DIR = os.path.join(ROOT, 'public', 'assets', 'street-props')
OUT_PROV = os.path.join(OUT_DIR, 'embarcadero-props-v1.provenance.json')

BAKE_PX = 1024
ATLAS_PX = 512
JPEG_QUALITY = 92
BAKE_MARGIN = 8
SHARP_ANGLE = math.radians(38.0)
TAU = math.tau

# Warm 3000 K night luminaire glow (normalized to unit peak, matching street-props-v2).
LAMP_EMISSIVE = (1.0, 0.73, 0.45)

SOURCES = [
    dict(
        id='sf-embarcadero-historic-twin-lamp',
        value='Historic San Francisco Embarcadero waterfront promenade fluted cast-iron twin-globe ornamental light standard (~17.5-18 ft / 5.45 m overall, twin upright frosted acorn globes on +/-0.68 m scroll arms, teal-blue coastal paint with weathered zinc/pewter dome caps)',
        url='https://www.sfpuc.gov/sites/default/files/documents/20220201StreetlightCatalog.pdf',
        usedFor='lampEmbarcadero-v1.glb overall height (5.45 m), octagonal bolted plinth, fluted shaft, twin scroll arms (+/-0.68 m), upright frosted acorn globes and zinc caps',
    ),
    dict(
        id='sf-ferry-building-arcade-cafe',
        value='Ferry Building south arcade outdoor dining patio bay (~4.2 m modular arcade pitch, ~2.8 m octagonal warm buttercream/golden-yellow canvas market umbrella, dark charcoal-green square Parisian bistro tables and slatted metal chairs, dark olive-charcoal cast-iron X-brace railing with paneled corner piers and square planters)',
        url='https://www.ferrybuildingmarketplace.com/',
        usedFor='ferryCafePatio-v1.glb modular 4.20 m x 2.70 m bay footprint, umbrella canopy height (2.02-2.58 m), bistro table height (0.74 m), chair seat height (0.45 m), cast-iron railing height (0.95 m, piers 1.05 m)',
    ),
    dict(
        id='sf-better-streets-tree-grate',
        value='San Francisco Embarcadero promenade circular cast-iron pedestrian tree grate (6 ft / 1.80 m outer diameter, 22 in / 0.56 m inner trunk opening, ADA flush lip <= 1/4 in bevel transition, multi-segment radial drainage slots)',
        url='https://sfbetterstreets.org/find-project-types/greening-elements/street-trees/',
        usedFor='embarcaderoTreeGrate-v1.glb 1.80 m outer diameter, 0.56 m inner bark-mulch bed, 4-segment bolted cast-iron web and raised beveled retaining ring',
    ),
]

# ============================================================================ paints
# Linear weathering parameters evaluated per texel in numpy.
P = dict
PAINTS = {
    # --- lampEmbarcadero ---
    # Deep authentic SF Embarcadero marine teal-blue cast iron (#1b5566 - #256878)
    'emb_teal':       P(c='#1c5768', r=0.44, m=0.26, mottle=0.14, fade=0.14, streak=0.26, grime=0.14,
                        wear=0.40, wear_col='#50808c', wear_metal=0.52, rust=0.08, salt=0.22, bump=0.012),
    'emb_teal_dark':  P(c='#144250', r=0.50, m=0.24, mottle=0.15, fade=0.10, streak=0.28, grime=0.22,
                        wear=0.36, wear_col='#477380', wear_metal=0.48, rust=0.12, salt=0.26, bump=0.014),
    'bolt_rust':      P(c='#3d4040', r=0.60, m=0.56, mottle=0.18, grime=0.35, wear=0.28, wear_col='#74787a',
                        wear_metal=0.72, rust=0.58, bump=0.018),
    'zinc_cap':       P(c='#6d757c', r=0.40, m=0.72, mottle=0.38, fade=0.08, streak=0.52,
                        wear=0.38, wear_col='#adb4b9', wear_metal=0.88, rust=0.10, salt=0.36, bump=0.024),
    'lamp_glass':     P(c='#f2f3ed', r=0.22, m=0.00, mottle=0.03, dust=0.10, bump=0.001),

    # --- ferryCafePatio ---
    # Warm sunlit golden-buttercream canvas matching 2761.jpg & Ferry Building patio ref
    'umbrella_gold':  P(c='#edc046', r=0.84, m=0.00, mottle=0.07, fade=0.00, streak=0.06,
                        canvas=1.0, bump=0.011),
    'umbrella_trim':  P(c='#dca934', r=0.86, m=0.00, mottle=0.08, fade=0.00, streak=0.08,
                        canvas=1.0, bump=0.013),
    'wood_pole':      P(c='#654026', r=0.52, m=0.04, mottle=0.18, fade=0.10, streak=0.18,
                        wood=1.0, bump=0.014),
    'umbrella_base':  P(c='#25292a', r=0.54, m=0.44, mottle=0.14, grime=0.24,
                        wear=0.34, wear_col='#5e6466', wear_metal=0.66, rust=0.08, bump=0.014),
    'bistro_green':   P(c='#2f382f', r=0.54, m=0.14, mottle=0.06, fade=0.04, streak=0.08, grime=0.10,
                        wear=0.24, wear_col='#5b645a', wear_metal=0.42, rust=0.02, bump=0.002),
    'bistro_frame':   P(c='#242b24', r=0.48, m=0.28, mottle=0.08, fade=0.05, grime=0.16,
                        wear=0.26, wear_col='#565e55', wear_metal=0.52, rust=0.04, bump=0.004),
    'railing_iron':   P(c='#333a32', r=0.50, m=0.36, mottle=0.12, fade=0.10, streak=0.20, grime=0.22,
                        wear=0.36, wear_col='#626960', wear_metal=0.58, rust=0.06, bump=0.012),
    'railing_dark':   P(c='#252b24', r=0.56, m=0.32, mottle=0.14, fade=0.08, streak=0.22, grime=0.28,
                        wear=0.30, wear_col='#555c53', wear_metal=0.54, rust=0.08, bump=0.014),
    'soil_dark':      P(c='#241b13', r=0.96, m=0.00, mottle=0.32, bump=0.034),
    'shrub_dark':     P(c='#23391d', r=0.76, m=0.00, mottle=0.26, fade=0.10, foliage=1.0, bump=0.022),
    'shrub_mid':      P(c='#365428', r=0.72, m=0.00, mottle=0.26, fade=0.14, foliage=1.0, bump=0.020),
    'shrub_tip':      P(c='#496b34', r=0.68, m=0.00, mottle=0.24, fade=0.16, foliage=1.0, bump=0.018),

    # --- embarcaderoTreeGrate ---
    # Cool dark gunmetal-steel outer retaining ring vs warm weathered bronze-iron grate plate
    'grate_rim':      P(c='#2a2a2b', r=0.44, m=0.64, mottle=0.16, grime=0.18,
                        wear=0.50, wear_col='#6e7072', wear_metal=0.82, rust=0.12, bump=0.016),
    'grate_plate':    P(c='#5e4939', r=0.50, m=0.54, mottle=0.20, grime=0.16,
                        wear=0.46, wear_col='#92785e', wear_metal=0.76, rust=0.34, bump=0.018),
    'grate_bolt':     P(c='#433a32', r=0.46, m=0.68, mottle=0.16, grime=0.22,
                        wear=0.34, wear_col='#7e7368', wear_metal=0.80, rust=0.36, bump=0.014),
    'bark_mulch':     P(c='#36281c', r=0.94, m=0.00, mottle=0.30, bump=0.034),
}

SLOT_OF = {'lamp_glass': 'lamp_glass'}
SLOT_ORDER = ['body', 'lamp_glass']


def lin_hex(hexstr):
    h = hexstr.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return np.array([x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c], dtype=np.float64)


def srgb_encode(x):
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1.0 / 2.4) - 0.055)


# ============================================================================ mesh kit

class Mesh:
    """Collector of vertices, faces, and per-face paint tags in glTF Y-up space."""

    def __init__(self):
        self.v = []
        self.f = []
        self.p = []

    def vert(self, pt):
        i = len(self.v)
        self.v.append(Vector(pt))
        return i

    def face(self, idx, paint):
        assert paint in PAINTS, paint
        if len(idx) >= 3 and len(set(idx)) == len(idx):
            self.f.append(tuple(idx))
            self.p.append(paint)

    def mark(self):
        return len(self.v), len(self.f)

    def apply(self, mk, mat):
        for i in range(mk[0], len(self.v)):
            self.v[i] = mat @ self.v[i]

    def place(self, mk, at=(0, 0, 0), axis=None, q=None, scale=None):
        mat = Matrix.Identity(4)
        if scale is not None:
            mat = Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
        if axis is not None:
            d = Vector(axis).normalized()
            u = Vector((0, 1, 0))
            if d.dot(u) < -0.99999:
                rot = Quaternion((1, 0, 0), math.pi)
            else:
                rot = u.rotation_difference(d)
            mat = rot.to_matrix().to_4x4() @ mat
        if q is not None:
            mat = q.to_matrix().to_4x4() @ mat
        mat = Matrix.Translation(Vector(at)) @ mat
        self.apply(mk, mat)

    def newell(self, idx):
        n = Vector((0.0, 0.0, 0.0))
        k = len(idx)
        for i in range(k):
            a, b = self.v[idx[i]], self.v[idx[(i + 1) % k]]
            n.x += (a.y - b.y) * (a.z + b.z)
            n.y += (a.z - b.z) * (a.x + b.x)
            n.z += (a.x - b.x) * (a.y + b.y)
        return n

    def centroid(self, idx):
        s = Vector((0.0, 0.0, 0.0))
        for i in idx:
            s += self.v[i]
        return s / len(idx)

    def reverse(self, fi):
        self.f[fi] = tuple(reversed(self.f[fi]))

    def orient_from(self, f0, centre):
        c = Vector(centre)
        for fi in range(f0, len(self.f)):
            if self.newell(self.f[fi]).dot(self.centroid(self.f[fi]) - c) < 0:
                self.reverse(fi)

    def orient_cap(self, fi, outward):
        if self.newell(self.f[fi]).dot(Vector(outward)) < 0:
            self.reverse(fi)


def _bridge(m, rings, centres, paint, closed=True):
    f0 = len(m.f)
    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        n = len(a)
        for i in range(n if closed else n - 1):
            j = (i + 1) % n
            seen = []
            for idx in (a[i], a[j], b[j], b[i]):
                if idx not in seen:
                    seen.append(idx)
            if len(seen) >= 3:
                m.face(seen, paint)
    score = 0.0
    for fi in range(f0, len(m.f)):
        idx = m.f[fi]
        nrm = m.newell(idx)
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
        m.face(list(rings[0]), paint)
        m.orient_cap(len(m.f) - 1, (0, -1, 0))
    if caps[1] and prof[-1][0] > 1e-7:
        m.face(list(rings[-1]), paint)
        m.orient_cap(len(m.f) - 1, (0, 1, 0))
    m.place(mk, at=at, axis=axis, q=q)
    return mk


def sweep(m, pts, radii, sides, paint, caps=True, closed_loop=False, squash=None, phase=0.0):
    pts = [Vector(p) for p in pts]
    n = len(pts)
    rad = lambda i: radii[min(i, len(radii) - 1)]

    def tan(i):
        if closed_loop:
            return (pts[(i + 1) % n] - pts[(i - 1) % n]).normalized()
        return (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()

    t0 = tan(0)
    ref = Vector((0, 0, 1)) if abs(t0.z) < 0.9 else Vector((1, 0, 0))
    nrm = t0.cross(ref).normalized()
    prev = t0
    rings, centres = [], []
    for i in range(n):
        t = tan(i)
        nrm = (prev.rotation_difference(t) @ nrm).normalized()
        prev = t
        b = t.cross(nrm)
        ring = []
        for j in range(sides):
            a = phase + TAU * j / sides
            d = nrm * (math.cos(a) * (squash or 1.0)) + b * math.sin(a)
            ring.append(m.vert(pts[i] + d * rad(i)))
        rings.append(ring)
        centres.append(tuple(pts[i]))
    if closed_loop:
        rings.append(rings[0])
        centres.append(centres[0])
    _bridge(m, rings, centres, paint)
    if caps and not closed_loop:
        m.face(list(rings[0]), paint)
        m.orient_cap(len(m.f) - 1, -tan(0))
        m.face(list(rings[n - 1]), paint)
        m.orient_cap(len(m.f) - 1, tan(n - 1))


def box(m, mn, mx, paint, q=None, pivot=None):
    mn, mx = Vector(mn), Vector(mx)
    c = (mn + mx) / 2
    mk = m.mark()
    ids = [m.vert((mx.x if k & 1 else mn.x, mx.y if k & 2 else mn.y, mx.z if k & 4 else mn.z)) for k in range(8)]
    f0 = len(m.f)
    for quad in ((1, 3, 7, 5), (4, 6, 2, 0), (2, 6, 7, 3), (0, 1, 5, 4), (4, 5, 7, 6), (0, 2, 3, 1)):
        m.face([ids[i] for i in quad], paint)
    m.orient_from(f0, c)
    if q is not None:
        pv = Vector(pivot) if pivot is not None else c
        m.apply(mk, Matrix.Translation(pv) @ q.to_matrix().to_4x4() @ Matrix.Translation(-pv))
    return mk


def cube(m, c, size, paint, q=None):
    c, size = Vector(c), Vector(size)
    return box(m, c - size / 2, c + size / 2, paint, q=q, pivot=c)


def bar(m, p0, p1, w, t, paint):
    """Rectangular bar from p0 to p1, width w and thickness t."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    L = d.length
    if L < 1e-6:
        return
    mk = m.mark()
    box(m, (-w / 2, 0.0, -t / 2), (w / 2, L, t / 2), paint)
    dn = d / L
    u = Vector((0, 1, 0))
    q = Quaternion((1, 0, 0), math.pi) if dn.dot(u) < -0.99999 else u.rotation_difference(dn)
    m.place(mk, at=p0, q=q)


def bez(p, k):
    p = [Vector(x) for x in p]
    out = []
    for i in range(k + 1):
        t = i / k
        u = 1.0 - t
        out.append(p[0] * (u * u * u) + p[1] * (3 * u * u * t) + p[2] * (3 * u * t * t) + p[3] * (t * t * t))
    return out


def flutes(n, depth):
    return lambda a: 1.0 - depth * (0.5 - 0.5 * math.cos(n * a))


def superellipse(p):
    return lambda a: (abs(math.cos(a)) ** p + abs(math.sin(a)) ** p) ** (-1.0 / p)


def hexbolt(m, at, r, h, paint, axis=(0, 1, 0)):
    lathe(m, [(r * 1.48, 0.0), (r * 1.48, h * 0.25)], 8, paint, at=at, axis=axis, caps=(False, True))
    lathe(m, [(r, h * 0.25), (r, h)], 6, paint, at=at, axis=axis, caps=(False, True))


# ============================================================================ 1. lampEmbarcadero

def build_lamp_embarcadero(m):
    """Historic SF Embarcadero teal-blue double-globe ornamental cast-iron streetlamp.
    Origin at plinth center y = 0.0, twin scroll arms along +/-X (+/-0.68 m), height 5.45 m."""
    # 1. Octagonal bolted base flange & pedestal plinth (y = 0.00..0.22 m)
    lathe(m, [(0.242, 0.000), (0.242, 0.028), (0.232, 0.038)], 8, 'emb_teal_dark',
          phase=math.pi / 8, caps=(True, True))
    # 4 corner anchor hex bolts & washers on the diagonal ledges of the octagonal flange
    for k in range(4):
        a = (k * 0.5 + 0.25) * math.pi
        lathe(m, [(0.019, 0.0), (0.019, 0.007), (0.013, 0.008), (0.013, 0.026)], 6, 'bolt_rust',
              at=(0.205 * math.cos(a), 0.034, 0.205 * math.sin(a)), caps=(False, True))
    # Octagonal plinth body with crisp beveled shoulder
    lathe(m, [(0.194, 0.036), (0.194, 0.196), (0.180, 0.214)], 8, 'emb_teal',
          phase=math.pi / 8, caps=(False, True))

    # 2. Crisp stepped classical torus & scotia base moldings (y = 0.214..0.365 m)
    base_mold = [
        (0.184, 0.214), (0.192, 0.232), (0.168, 0.252),
        (0.178, 0.280), (0.154, 0.308), (0.162, 0.334), (0.148, 0.356),
    ]
    lathe(m, base_mold, 14, 'emb_teal_dark', caps=(False, False))

    # 3. Fluted flared cast-iron bell base (y = 0.355..0.960 m) - 36 sides = silky 12 concave flutes!
    bell = [
        (0.152, 0.355), (0.128, 0.540), (0.106, 0.760), (0.092, 0.960),
    ]
    lathe(m, bell, 36, 'emb_teal', shape=flutes(12, 0.072), caps=(False, False))

    # 4. Crisp architectural astragal / rosette base collar (y = 0.958..1.118 m)
    # Upper & lower torus beads framing a recessed decorative collar ring (matches ref 1!)
    collar = [
        (0.092, 0.958), (0.114, 0.978), (0.101, 1.004),
        (0.103, 1.064), (0.115, 1.088), (0.090, 1.116),
    ]
    lathe(m, collar, 14, 'emb_teal_dark', caps=(False, False))

    # 5. Slender fluted tapered shaft (y = 1.110..4.285 m)
    shaft = [
        (0.086, 1.110), (0.062, 4.285),
    ]
    lathe(m, shaft, 24, 'emb_teal', shape=flutes(12, 0.072), caps=(False, False))

    # 6. Capital collar rings, central hub drum & ribbed pineapple finial (y = 4.28..5.04 m)
    hub = [
        (0.062, 4.280), (0.088, 4.312), (0.072, 4.352),
        (0.092, 4.395), (0.078, 4.415), (0.078, 4.705), (0.096, 4.736), (0.066, 4.772),
    ]
    lathe(m, hub, 12, 'emb_teal', caps=(False, True))
    # Ribbed central pineapple/acorn finial (y = 4.77..5.04 m)
    finial = [
        (0.042, 4.770), (0.058, 4.825), (0.064, 4.885),
        (0.052, 4.955), (0.000, 5.042),
    ]
    lathe(m, finial, 16, 'emb_teal_dark', shape=flutes(8, 0.065), caps=(False, False))

    # 7. Twin ornate cross-arms, CONNECTED smooth cast-iron scroll filigree & upright lanterns (+/-0.68 m)
    arm_x = 0.680
    lights = []
    for sx in (-1.0, 1.0):
        # Molded horizontal cross-bar (upper/lower flange + recessed web)
        x0, x1 = (sx * 0.072, sx * 0.625) if sx > 0 else (sx * 0.625, sx * 0.072)
        box(m, (x0, 4.604, -0.027), (x1, 4.630, 0.027), 'emb_teal')
        box(m, (x0, 4.568, -0.017), (x1, 4.606, 0.017), 'emb_teal_dark')
        box(m, (x0, 4.546, -0.025), (x1, 4.570, 0.025), 'emb_teal')

        # A. Upper inner ear-scroll: smooth 13-pt curve sweeping out of hub, arching gracefully
        # and curling into a cast-iron eye resting cleanly on the cross-bar!
        ear = bez([
            (sx * 0.074, 4.620, 0.0),
            (sx * 0.102, 4.758, 0.0),
            (sx * 0.215, 4.772, 0.0),
            (sx * 0.212, 4.682, 0.0),
        ], 10)
        ear.extend([
            Vector((sx * 0.194, 4.654, 0.0)),
            Vector((sx * 0.168, 4.656, 0.0)),
            Vector((sx * 0.158, 4.682, 0.0)),
        ])
        sweep(m, ear, [0.021, 0.020, 0.019, 0.018, 0.017, 0.016, 0.015, 0.014, 0.014, 0.013, 0.013, 0.012, 0.012, 0.012],
              4, 'emb_teal', squash=0.78, phase=math.pi / 4.0)

        # B. Lush sweeping main lower S-brace (hub -> sweeping lower arc -> outer socket box, bold cast bar)
        s_pts = bez([
            (sx * 0.074, 4.462, 0.0),
            (sx * 0.185, 4.285, 0.0),
            (sx * 0.415, 4.325, 0.0),
            (sx * 0.628, 4.552, 0.0),
        ], 14)
        sweep(m, s_pts, [0.024, 0.023, 0.022, 0.021, 0.020, 0.019, 0.018, 0.018, 0.017, 0.017, 0.016, 0.016, 0.016, 0.016, 0.016],
              4, 'emb_teal', squash=0.80, phase=math.pi / 4.0)

        # C. Smooth connected inner volute spiral (18 pts — silky curves, zero polygon kinks!) + central cast boss
        vol = [
            Vector((sx * 0.115, 4.552, 0.0)),
            Vector((sx * 0.172, 4.538, 0.0)),
        ]
        for i in range(16):
            t = i / 15.0
            ang = math.pi * 0.64 - t * TAU * 0.94
            rr = 0.088 * (1.0 - 0.64 * t)
            vol.append(Vector((sx * (0.242 + rr * math.cos(ang)), 4.460 + rr * math.sin(ang), 0.0)))
        sweep(m, vol, [0.019 - 0.007 * (k / 17.0) for k in range(18)],
              4, 'emb_teal_dark', squash=0.78, phase=math.pi / 4.0)
        # Cast-iron volute eye rosette button at spiral center
        lathe(m, [(0.020, -0.016), (0.020, 0.016)], 8, 'emb_teal',
              at=(sx * 0.242, 4.460, 0.0), axis=(0, 0, 1), caps=(True, True))

        # D. Smooth connected outer reverse scroll leaf (12 pts — silky curves!)
        vol2 = bez([
            (sx * 0.372, 4.398, 0.0),
            (sx * 0.422, 4.544, 0.0),
            (sx * 0.542, 4.554, 0.0),
            (sx * 0.528, 4.474, 0.0),
        ], 10)
        vol2.extend([
            Vector((sx * 0.504, 4.460, 0.0)),
            Vector((sx * 0.484, 4.476, 0.0)),
        ])
        sweep(m, vol2, [0.017 - 0.006 * (k / 12.0) for k in range(13)],
              4, 'emb_teal_dark', squash=0.78, phase=math.pi / 4.0)

        # Square molded lantern mounting box at x = +/-0.68 m
        cx = sx * arm_x
        box(m, (cx - 0.064, 4.636, -0.064), (cx + 0.064, 4.666, 0.064), 'emb_teal')
        box(m, (cx - 0.052, 4.508, -0.052), (cx + 0.052, 4.638, 0.052), 'emb_teal_dark')
        box(m, (cx - 0.062, 4.480, -0.062), (cx + 0.062, 4.510, 0.062), 'emb_teal')
        # Turned drop acorn pendant finial underneath socket box
        drop = [
            (0.000, 4.335), (0.024, 4.370), (0.032, 4.410),
            (0.022, 4.454), (0.038, 4.482),
        ]
        lathe(m, drop, 8, 'emb_teal_dark', at=(cx, 0.0, 0.0), caps=(False, False))

        # Fluted lantern fitter cup pedestal with crisp molded upper rim (y = 4.664..4.812 m)
        cup = [
            (0.054, 4.664), (0.072, 4.718), (0.114, 4.776), (0.126, 4.800), (0.106, 4.814),
        ]
        lathe(m, cup, 14, 'emb_teal', shape=flutes(7, 0.045), at=(cx, 0.0, 0.0), caps=(False, True))

        # Classical frosted-white glass acorn/globe lantern (lamp_glass!) - fuller refined tulip curve
        globe = [
            (0.106, 4.812), (0.140, 4.872), (0.162, 4.950),
            (0.170, 5.040), (0.162, 5.142),
        ]
        lathe(m, globe, 16, 'lamp_glass', at=(cx, 0.0, 0.0), caps=(False, False))

        # True S-curve ogee weathered pewter/zinc bell dome cap & spire finial (y = 5.138..5.450 m)
        cap = [
            (0.160, 5.138), (0.182, 5.152), (0.176, 5.178),
            (0.146, 5.222), (0.106, 5.276), (0.052, 5.328),
            (0.034, 5.354), (0.044, 5.368), (0.022, 5.388), (0.000, 5.450),
        ]
        lathe(m, cap, 16, 'zinc_cap', at=(cx, 0.0, 0.0), caps=(True, False))

        lights.append([round(cx, 3), 4.975, 0.0])

    return {
        'front': '-Z (promenade/roadway)',
        'lights': lights,
        'heightM': 5.45,
        'armReachM': arm_x,
        'lightNote': 'twin upright acorn lamp_glass centres on +/-0.68 m scroll arms along +/-X',
    }


# ============================================================================ 2. ferryCafePatio

def _build_umbrella(m, cx, cz):
    """2.80 m vertex-diameter (2.59 m flat-to-flat) octagonal golden-yellow canvas market
    umbrella with weighted cast-iron base, dark wood pole, 8 ribs+struts, scalloped eaves,
    and vented upper wind cap."""
    # Weighted circular cast-iron umbrella base + pole collar sleeve
    base_prof = [
        (0.285, 0.000), (0.285, 0.028), (0.260, 0.048), (0.190, 0.062),
        (0.062, 0.072), (0.036, 0.082), (0.036, 0.360), (0.040, 0.372), (0.026, 0.378),
    ]
    lathe(m, base_prof, 14, 'umbrella_base', at=(cx, 0.0, cz), caps=(True, True))
    # Two tightening thumbscrews on the base sleeve
    for yy in (0.22, 0.31):
        lathe(m, [(0.008, 0.0), (0.008, 0.022), (0.015, 0.026), (0.015, 0.036)], 6, 'umbrella_base',
              at=(cx + 0.034, yy, cz), axis=(1, 0, 0), caps=(False, True))

    # Central dark walnut wooden pole, pulley cord & bronze runner hub
    lathe(m, [(0.024, 0.365), (0.024, 2.520)], 8, 'wood_pole', at=(cx, 0.0, cz), caps=(False, False))
    lathe(m, [(0.004, 0.420), (0.004, 1.800)], 4, 'umbrella_trim', at=(cx + 0.036, 0.0, cz), caps=(False, False))
    lathe(m, [(0.038, 1.775), (0.044, 1.805), (0.044, 1.860), (0.036, 1.882)], 10, 'umbrella_base',
          at=(cx, 0.0, cz), caps=(True, True))
    # Upper hub notch
    lathe(m, [(0.040, 2.350), (0.046, 2.380), (0.040, 2.415)], 10, 'umbrella_base',
          at=(cx, 0.0, cz), caps=(True, True))

    # 8 wooden radial ribs & 8 diagonal struts visible from street level
    r_outer = 1.400
    phase = math.pi / 8.0  # flat edges face +/-Z and +/-X -> depth = 2*1.40*cos(22.5 deg) = 2.587 m
    for k in range(8):
        a = phase + TAU * k / 8.0
        ca, sa = math.cos(a), math.sin(a)
        p_hub = (cx + 0.035 * ca, 2.385, cz + 0.035 * sa)
        p_tip = (cx + (r_outer - 0.04) * ca, 2.012, cz + (r_outer - 0.04) * sa)
        bar(m, p_hub, p_tip, 0.016, 0.022, 'wood_pole')
        p_run = (cx + 0.036 * ca, 1.825, cz + 0.036 * sa)
        p_mid = (cx + 0.66 * ca, 2.212, cz + 0.66 * sa)
        bar(m, p_run, p_mid, 0.013, 0.016, 'wood_pole')

    # Double-sided octagonal main canvas canopy (16-vertex rings: 8 rib corners + 8 gently
    # sagging mid-panel points + subtle drooping hem valance!)
    n_circ = 16
    canopy_rings = [
        # (r_rib, y_rib, r_mid_scale, y_mid_sag)
        (0.280, 2.405, 0.945, -0.005),
        (0.680, 2.275, 0.935, -0.012),
        (1.060, 2.145, 0.930, -0.018),
        (r_outer, 2.022, 0.928, -0.020),
    ]
    top_rings, bot_rings = [], []
    thick = 0.008
    for (rr, yy, mscale, sag) in canopy_rings:
        rt, rb = [], []
        for s in range(n_circ):
            a = phase + TAU * s / n_circ
            is_mid = (s % 2) == 1
            rad = rr * (mscale if is_mid else 1.0)
            y_cur = yy + (sag if is_mid else 0.0)
            rt.append(m.vert((cx + rad * math.cos(a), y_cur, cz + rad * math.sin(a))))
            rb.append(m.vert((cx + rad * math.cos(a), y_cur - thick, cz + rad * math.sin(a))))
        top_rings.append(rt)
        bot_rings.append(rb)

    # Slight scalloped canvas hem lip around outer edge
    hem_ring = []
    for s in range(n_circ):
        a = phase + TAU * s / n_circ
        is_mid = (s % 2) == 1
        rad = r_outer * (0.932 if is_mid else 1.004)
        y_cur = 1.988 + (-0.016 if is_mid else 0.0)
        hem_ring.append(m.vert((cx + rad * math.cos(a), y_cur, cz + rad * math.sin(a))))

    # Top canopy faces (normal up)
    for k in range(len(top_rings) - 1):
        a, b = top_rings[k], top_rings[k + 1]
        for s in range(n_circ):
            ns = (s + 1) % n_circ
            m.face([a[s], a[ns], b[ns], b[s]], 'umbrella_gold')
            m.orient_cap(len(m.f) - 1, (0, 1, 0))
    # Underside canopy faces (normal down, warm shadowed shade)
    for k in range(len(bot_rings) - 1):
        a, b = bot_rings[k], bot_rings[k + 1]
        for s in range(n_circ):
            ns = (s + 1) % n_circ
            m.face([a[s], b[s], b[ns], a[ns]], 'umbrella_trim')
            m.orient_cap(len(m.f) - 1, (0, -1, 0))
    # Outer scalloped hem lip (outer & inner faces)
    for s in range(n_circ):
        ns = (s + 1) % n_circ
        a_mid = phase + TAU * (s + 0.5) / n_circ
        out_dir = (math.cos(a_mid), 0.0, math.sin(a_mid))
        m.face([top_rings[-1][s], top_rings[-1][ns], hem_ring[ns], hem_ring[s]], 'umbrella_trim')
        m.orient_cap(len(m.f) - 1, out_dir)
        m.face([bot_rings[-1][s], hem_ring[s], hem_ring[ns], bot_rings[-1][ns]], 'umbrella_trim')
        m.orient_cap(len(m.f) - 1, (-out_dir[0], -0.2, -out_dir[2]))

    # Vented upper wind cap (double-sided with soft wavy eaves, hovering over vent opening)
    cap_rings_t, cap_rings_b = [], []
    cap_spec = [
        (0.032, 2.525, 1.000, 0.000),
        (0.240, 2.462, 0.945, -0.006),
        (0.455, 2.388, 0.935, -0.014),
    ]
    for (rr, yy, mscale, sag) in cap_spec:
        rt, rb = [], []
        for s in range(n_circ):
            a = phase + TAU * s / n_circ
            is_mid = (s % 2) == 1
            rad = rr * (mscale if is_mid else 1.0)
            y_cur = yy + (sag if is_mid else 0.0)
            rt.append(m.vert((cx + rad * math.cos(a), y_cur, cz + rad * math.sin(a))))
            rb.append(m.vert((cx + rad * math.cos(a), y_cur - 0.006, cz + rad * math.sin(a))))
        cap_rings_t.append(rt)
        cap_rings_b.append(rb)
    for k in range(len(cap_rings_t) - 1):
        a, b = cap_rings_t[k], cap_rings_t[k + 1]
        ab, bb = cap_rings_b[k], cap_rings_b[k + 1]
        for s in range(n_circ):
            ns = (s + 1) % n_circ
            m.face([a[s], a[ns], b[ns], b[s]], 'umbrella_gold')
            m.orient_cap(len(m.f) - 1, (0, 1, 0))
            m.face([ab[s], bb[s], bb[ns], ab[ns]], 'umbrella_trim')
            m.orient_cap(len(m.f) - 1, (0, -1, 0))
    # Close wind-cap rim edge
    for s in range(n_circ):
        ns = (s + 1) % n_circ
        a_mid = phase + TAU * (s + 0.5) / n_circ
        m.face([cap_rings_t[-1][s], cap_rings_t[-1][ns], cap_rings_b[-1][ns], cap_rings_b[-1][s]], 'umbrella_trim')
        m.orient_cap(len(m.f) - 1, (math.cos(a_mid), 0.0, math.sin(a_mid)))

    # Turned dark-wood finial knob at peak (y = 2.520..2.580 m)
    lathe(m, [(0.030, 2.518), (0.022, 2.536), (0.032, 2.556), (0.022, 2.572), (0.0, 2.580)],
          10, 'wood_pole', at=(cx, 0.0, cz), caps=(False, False))


def _build_bistro_table(m, tx, tz, yaw_deg):
    """Dark charcoal-green Parisian square bistro table (0.72 x 0.72 m, h = 0.74 m)
    with chamfered rounded-square tabletop and 4 curved bent-tube splayed feet."""
    mk = m.mark()
    sq = superellipse(4.6)
    # Rounded-square tabletop with rolled rim & subtle underside skirt
    top_prof = [
        (0.320, 0.706), (0.354, 0.712), (0.360, 0.724),
        (0.356, 0.738), (0.340, 0.742),
    ]
    lathe(m, top_prof, 16, 'bistro_green', shape=sq, phase=0.0, caps=(True, True))
    # Central pedestal column + hub collar
    lathe(m, [(0.026, 0.220), (0.026, 0.708)], 8, 'bistro_frame', caps=(True, False))
    lathe(m, [(0.048, 0.676), (0.048, 0.708)], 8, 'bistro_frame', caps=(True, False))
    # 4 splayed curved tubular legs (matching ref 2 center!)
    for k in range(4):
        a = (k * 0.5 + 0.25) * math.pi
        ca, sa = math.cos(a), math.sin(a)
        pts = bez([
            (0.018 * ca, 0.255, 0.018 * sa),
            (0.050 * ca, 0.165, 0.050 * sa),
            (0.240 * ca, 0.115, 0.240 * sa),
            (0.275 * ca, 0.012, 0.275 * sa),
        ], 5)
        sweep(m, pts, [0.013, 0.013, 0.012, 0.012, 0.012, 0.011], 5, 'bistro_frame', caps=True)
        # Small foot glide pad at y = 0.0
        lathe(m, [(0.016, 0.000), (0.014, 0.015)], 6, 'umbrella_base',
              at=(0.275 * ca, 0.0, 0.275 * sa), caps=(True, False))
    m.place(mk, at=(tx, 0.0, tz), q=Quaternion((0, 1, 0), math.radians(yaw_deg)))


def _build_bistro_chair(m, cx, cz, yaw_deg):
    """Dark charcoal-green Parisian slatted bent-metal cafe chair.
    Local chair faces +Z (front legs at +Z, backrest at -Z). Seat y = 0.45 m, top y = 0.83 m."""
    mk = m.mark()
    w = 0.195  # half-width (total ~0.39 m)
    # Two continuous rear leg -> backrest side frame tubes (vertical bottom feet flush at y = 0.000!)
    for sx in (-1.0, 1.0):
        rear = [
            (sx * (w + 0.015), 0.000, -0.225),
            (sx * (w + 0.015), 0.020, -0.225),
            (sx * w, 0.240, -0.185),
            (sx * w, 0.445, -0.170),
            (sx * w, 0.640, -0.205),
            (sx * w, 0.815, -0.235),
        ]
        sweep(m, rear, [0.010], 5, 'bistro_frame', caps=True)
        # Front leg curving back into seat side rail
        front = [
            (sx * (w + 0.010), 0.000, 0.195),
            (sx * (w + 0.010), 0.020, 0.195),
            (sx * w, 0.230, 0.175),
            (sx * w, 0.435, 0.165),
            (sx * w, 0.442, -0.170),
        ]
        sweep(m, front, [0.010], 5, 'bistro_frame', caps=True)
    # Top backrest hoop rail & under-seat cross-bars
    bar(m, (-w, 0.815, -0.235), (w, 0.815, -0.235), 0.016, 0.016, 'bistro_frame')
    bar(m, (-w, 0.395, 0.155), (w, 0.395, 0.155), 0.014, 0.014, 'bistro_frame')
    bar(m, (-w, 0.395, -0.165), (w, 0.395, -0.165), 0.014, 0.014, 'bistro_frame')

    # 5 horizontal curved metal seat slats (y ~ 0.445..0.456 m)
    seat_zs = (-0.130, -0.062, 0.006, 0.074, 0.142)
    seat_ys = (0.448, 0.445, 0.448, 0.452, 0.446)
    for zs, ys in zip(seat_zs, seat_ys):
        pitch = -0.16 if zs > 0.10 else (0.06 if zs < -0.08 else 0.0)
        cube(m, (0.0, ys, zs), (w * 1.94, 0.009, 0.044), 'bistro_green',
             q=Quaternion((1, 0, 0), pitch))

    # 4 horizontal curved metal backrest slats (y = 0.585..0.785 m)
    for k in range(4):
        t = k / 3.0
        yb = 0.585 + t * 0.200
        zb = -0.194 - t * 0.036
        cube(m, (0.0, yb, zb), (w * 1.92, 0.042, 0.009), 'bistro_green',
             q=Quaternion((1, 0, 0), -0.16))

    m.place(mk, at=(cx, 0.0, cz), q=Quaternion((0, 1, 0), math.radians(yaw_deg)))


def _build_railing_post(m, px, pz):
    """Tall dark olive-charcoal molded cast-iron patio pier post (0.20 m wide, 1.05 m tall)
    with stepped plinth, recessed side panels, cornice collar, and pyramidal cap."""
    # Stepped plinth base
    box(m, (px - 0.112, 0.000, pz - 0.112), (px + 0.112, 0.062, pz + 0.112), 'railing_dark')
    box(m, (px - 0.098, 0.060, pz - 0.098), (px + 0.098, 0.128, pz + 0.098), 'railing_iron')
    # Recessed inner shaft core
    box(m, (px - 0.076, 0.125, pz - 0.076), (px + 0.076, 0.920, pz + 0.076), 'railing_dark')
    # 4 corner raised vertical pilasters creating genuine recessed panel relief on all 4 faces!
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            box(m, (px + sx * 0.068 - 0.018, 0.126, pz + sz * 0.068 - 0.018),
                (px + sx * 0.068 + 0.018, 0.918, pz + sz * 0.068 + 0.018), 'railing_iron')
    # Horizontal top/bottom panel framing bands
    box(m, (px - 0.088, 0.126, pz - 0.088), (px + 0.088, 0.175, pz + 0.088), 'railing_iron')
    box(m, (px - 0.088, 0.870, pz - 0.088), (px + 0.088, 0.920, pz + 0.088), 'railing_iron')
    # Molded cornice collar & beveled pyramidal cap (y = 0.920..1.050 m)
    box(m, (px - 0.106, 0.920, pz - 0.106), (px + 0.106, 0.958, pz + 0.106), 'railing_iron')
    box(m, (px - 0.112, 0.956, pz - 0.112), (px + 0.112, 0.988, pz + 0.112), 'railing_dark')
    # Beveled pyramidal cap (lathe 4-sided square pyramid rotated 45 deg)
    lathe(m, [(0.156, 0.988), (0.045, 1.038), (0.000, 1.050)], 4, 'railing_iron',
          at=(px, 0.0, pz), phase=math.pi / 4.0, caps=(False, False))


def _build_railing_panel(m, x0, x1, pz):
    """Open cast-iron Ferry Building patio fence panel with top/frieze/bottom rails,
    vertical pickets, bold diagonal X-brace, and central cast rosette medallion."""
    # Top handrail, upper frieze bar, bottom rail
    box(m, (x0, 0.908, pz - 0.024), (x1, 0.946, pz + 0.024), 'railing_iron')
    box(m, (x0, 0.788, pz - 0.016), (x1, 0.814, pz + 0.016), 'railing_iron')
    box(m, (x0, 0.072, pz - 0.018), (x1, 0.104, pz + 0.018), 'railing_dark')
    # Vertical end stiles + 7 evenly spaced pickets
    span = x1 - x0
    n_pickets = 8
    for i in range(n_pickets + 1):
        px = x0 + 0.015 + (span - 0.030) * (i / n_pickets)
        hw = 0.012 if i in (0, n_pickets) else 0.0085
        box(m, (px - hw, 0.098, pz - hw), (px + hw, 0.912, pz + hw), 'railing_iron')
    # Bold diagonal X-brace bars (signature Ferry Building cafe barrier silhouette!)
    bar(m, (x0 + 0.020, 0.100, pz), (x1 - 0.020, 0.796, pz), 0.020, 0.022, 'railing_iron')
    bar(m, (x0 + 0.020, 0.796, pz), (x1 - 0.020, 0.100, pz), 0.020, 0.022, 'railing_iron')
    # Central circular rosette medallion at X intersection
    mx, my = (x0 + x1) * 0.5, 0.448
    lathe(m, [(0.044, -0.016), (0.044, 0.016), (0.026, 0.024)], 10, 'railing_dark',
          at=(mx, my, pz), axis=(0, 0, -1), caps=(True, True))


def _build_planter_with_shrub(m, px, pz):
    """Chamfered dark olive-charcoal square planter box (0.56 x 0.56 m, h = 0.60 m)
    with recessed panels, dark organic potting soil, and low ornamental shrub tufts."""
    # Stepped plinth base
    box(m, (px - 0.280, 0.000, pz - 0.280), (px + 0.280, 0.052, pz + 0.280), 'railing_dark')
    box(m, (px - 0.264, 0.050, pz - 0.264), (px + 0.264, 0.092, pz + 0.264), 'railing_iron')
    # Recessed paneled core
    box(m, (px - 0.232, 0.090, pz - 0.232), (px + 0.232, 0.525, pz + 0.232), 'railing_dark')
    # 4 raised corner stiles creating recessed panel faces on all 4 sides
    for sx in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            box(m, (px + sx * 0.214 - 0.034, 0.090, pz + sz * 0.214 - 0.034),
                (px + sx * 0.214 + 0.034, 0.525, pz + sz * 0.214 + 0.034), 'railing_iron')
    # Top molded collar rim (4 perimeter coping bars forming genuine open top!)
    for (x0, x1, z0, z1) in (
        (px - 0.282, px + 0.282, pz - 0.282, pz - 0.218),
        (px - 0.282, px + 0.282, pz + 0.218, pz + 0.282),
        (px - 0.282, px - 0.218, pz - 0.220, pz + 0.220),
        (px + 0.218, px + 0.282, pz - 0.220, pz + 0.220),
    ):
        box(m, (x0, 0.522, z0), (x1, 0.588, z1), 'railing_iron')
    # Dark organic soil mound inside open top
    soil = [
        (0.228, 0.524), (0.175, 0.546), (0.095, 0.560), (0.000, 0.568),
    ]
    lathe(m, soil, 12, 'soil_dark', at=(px, 0.0, pz), shape=superellipse(3.6), caps=(False, False))

    # Layered organic ornamental boxwood/rosemary shrub: dark shaded inner foliage mass +
    # 30 soft rounded curved leafy boughs (valid manifold 2-sided leaves with distinct offset
    # underside vertices -> zero Blender BMesh duplicate-face warnings!)
    mk_core = m.mark()
    lathe(m, [(0.175, 0.542), (0.200, 0.610), (0.172, 0.688), (0.105, 0.742), (0.000, 0.762)],
          10, 'shrub_dark', shape=lambda a: 1.0 + 0.10 * math.sin(3 * a) + 0.07 * math.cos(5 * a),
          caps=(False, False))
    m.place(mk_core, at=(px, 0.0, pz))

    sprig_tiers = [
        # (count, y_base, r_offset, length, width, tilt_deg, paint)
        (12, 0.562, 0.100, 0.165, 0.088, 66.0, 'shrub_dark'),
        (11, 0.630, 0.072, 0.155, 0.084, 48.0, 'shrub_mid'),
        (7,  0.692, 0.036, 0.130, 0.074, 28.0, 'shrub_tip'),
    ]
    seed_i = 0
    for (cnt, yb, roff, slen, sw, tilt, pt) in sprig_tiers:
        for k in range(cnt):
            seed_i += 1
            a = TAU * (k + 0.37 * math.sin(seed_i * 2.13)) / cnt + (0.31 * (yb * 10.0))
            jit_y = 0.022 * math.sin(seed_i * 3.7)
            jit_t = math.radians(tilt + 8.0 * math.cos(seed_i * 4.3))
            jit_len = slen * (0.88 + 0.24 * abs(math.sin(seed_i * 1.9)))
            jit_w = sw * (0.90 + 0.22 * abs(math.cos(seed_i * 2.7)))
            # Soft rounded arched boxwood leaf-cluster sprig (separate top & bottom verts!)
            mk = m.mark()
            pts_t = [
                (0.0, 0.0, 0.002),
                (-jit_w * 0.52, jit_len * 0.34, 0.018),
                (0.0, jit_len * 0.38, 0.030),
                (jit_w * 0.52, jit_len * 0.34, 0.018),
                (-jit_w * 0.44, jit_len * 0.78, 0.008),
                (0.0, jit_len * 0.86, 0.018),
                (jit_w * 0.44, jit_len * 0.78, 0.008),
                (0.0, jit_len, -0.006),
            ]
            t_id = [m.vert(p) for p in pts_t]
            b_id = [m.vert((p[0], p[1], p[2] - 0.005)) for p in pts_t]
            # Upper arched sunlit foliage faces
            m.face([t_id[0], t_id[1], t_id[2]], pt)
            m.face([t_id[0], t_id[2], t_id[3]], pt)
            m.face([t_id[1], t_id[4], t_id[5], t_id[2]], pt)
            m.face([t_id[2], t_id[5], t_id[6], t_id[3]], pt)
            m.face([t_id[4], t_id[7], t_id[5]], pt)
            m.face([t_id[5], t_id[7], t_id[6]], pt)
            # Separate offset underside foliage faces (valid non-overlapping manifold verts!)
            pt_u = 'shrub_dark'
            m.face([b_id[0], b_id[2], b_id[1]], pt_u)
            m.face([b_id[0], b_id[3], b_id[2]], pt_u)
            m.face([b_id[1], b_id[2], b_id[5], b_id[4]], pt_u)
            m.face([b_id[2], b_id[3], b_id[6], b_id[5]], pt_u)
            m.face([b_id[4], b_id[5], b_id[7]], pt_u)
            m.face([b_id[5], b_id[6], b_id[7]], pt_u)
            q_rot = Quaternion((0, 1, 0), a) @ Quaternion((1, 0, 0), jit_t) @ Quaternion((0, 1, 0), 0.30 * math.sin(seed_i * 5.1))
            m.place(mk, at=(px + roff * math.sin(a), yb + jit_y, pz + roff * math.cos(a)), q=q_rot)


def build_ferry_cafe_patio(m):
    """Modular 1-bay Ferry Building south arcade cafe patio module.
    Width 4.20 m (x in [-2.10, +2.10], seamless end-to-end tiling at 4.20 m pitch),
    depth 2.70 m (z in [-1.35, +1.35]), height 2.58 m, origin y = 0.0."""
    # 1. Large warm golden-yellow canvas market umbrella centered neatly in the bay
    _build_umbrella(m, cx=-0.02, cz=0.04)

    # 2. Two charcoal-green Parisian square bistro tables + 4 naturally tucked slatted chairs
    _build_bistro_table(m, tx=-1.04, tz=0.22, yaw_deg=2.5)
    _build_bistro_table(m, tx=1.02, tz=0.18, yaw_deg=-3.0)

    _build_bistro_chair(m, cx=-1.56, cz=0.26, yaw_deg=84.0)
    _build_bistro_chair(m, cx=-0.62, cz=0.69, yaw_deg=-144.0)
    _build_bistro_chair(m, cx=0.58, cz=0.65, yaw_deg=148.0)
    _build_bistro_chair(m, cx=1.55, cz=0.12, yaw_deg=-86.0)

    # 3. Front perimeter (-Z promenade-facing) cast-iron railing barrier (z = -1.18 m)
    # Seamless at 4.20 m pitch: left pier [-2.100..-1.876], panel 1 [-1.90..0.00],
    # center pier [-0.01..+0.21], panel 2 [+0.20..+2.100] meets next bay's left pier!
    pz = -1.18
    _build_railing_post(m, px=-1.988, pz=pz)
    _build_railing_post(m, px=0.10, pz=pz)
    _build_railing_panel(m, x0=-1.89, x1=0.00, pz=pz)
    _build_railing_panel(m, x0=0.20, x1=2.10, pz=pz)

    # 4. Chamfered square planter box with dark soil & low ornamental shrub
    _build_planter_with_shrub(m, px=-1.56, pz=-0.78)

    return {
        'front': '-Z (promenade/roadway)',
        'bayPitchM': 4.20,
        'railingZ': pz,
        'umbrellaHeightM': 2.58,
        'tilingNote': 'Tiles seamlessly end-to-end along +X at 4.20 m pitch (right panel meets next bay left pier at x = +2.10)',
    }


# ============================================================================ 3. embarcaderoTreeGrate

def build_embarcadero_tree_grate(m):
    """Circular multi-segment weathered bronze/cast-iron Embarcadero promenade tree grate.
    Outer diameter 1.80 m (r = 0.90 m), watertight seating skirt y = -0.020 m,
    raised beveled outer steel ring y = +0.025 m, 0.56 m inner bark-mulch opening."""
    sides = 48
    # 1. Silky-round 48-sided outer beveled gunmetal-steel retaining ring + -0.020 m watertight skirt
    rim_prof = [
        (0.900, -0.020),
        (0.900, 0.008),
        (0.892, 0.022),
        (0.864, 0.025),
        (0.852, 0.021),
        (0.848, 0.017),
    ]
    lathe(m, rim_prof, sides, 'grate_rim', caps=(False, False))

    # 2. Multi-segment circular weathered bronze cast-iron grate plate (r = 0.278..0.850 m)
    # Clean streamlined radial rings so the 48-sided outer/inner circles stay silky smooth
    # while staying well under 1,800 triangles; deep radial slots + crisp bevel normals baked at 1024->512!
    plate_prof = [
        (0.850, 0.017),
        (0.844, 0.021),  # outer flange band
        (0.628, 0.021),  # mid-ring
        (0.458, 0.021),  # inner-mid ring
        (0.308, 0.022),  # raised inner collar lip around trunk opening
        (0.282, 0.022),
        (0.278, 0.002),  # deep watertight inner collar wall down into mulch bed!
    ]
    lathe(m, plate_prof, sides, 'grate_plate', caps=(False, False))

    # 3. Four subtle real 3D radial quarter-seam divider bands + countersunk hex bolt bosses
    for k in range(4):
        ang = k * math.pi * 0.5
        q = Quaternion((0, 1, 0), ang)
        for side_s in (-1.0, 1.0):
            mk = m.mark()
            box(m, (0.310, 0.0190, side_s * 0.014 - 0.010), (0.846, 0.0220, side_s * 0.014 + 0.010), 'grate_plate')
            m.place(mk, q=q)
        bx, bz = 0.822 * math.cos(ang), -0.822 * math.sin(ang)
        lathe(m, [(0.018, 0.020), (0.018, 0.0228), (0.011, 0.0238)], 8, 'grate_bolt',
              at=(bx, 0.0, bz), caps=(False, True))

    # 4. Watertight central 0.56 m diameter organic shredded cedar bark-mulch bed
    # Extends cleanly to r = 0.296 UNDER the inner collar lip at y = 0.003 so ZERO gap can ever show!
    mulch_prof = [
        (0.296, 0.003), (0.270, 0.009), (0.205, 0.013), (0.115, 0.016), (0.000, 0.019),
    ]
    lathe(m, mulch_prof, 32, 'bark_mulch', caps=(False, False))

    return {
        'front': '-Z (promenade/roadway)',
        'outerDiameterM': 1.80,
        'innerOpeningDiameterM': 0.56,
        'skirtBottomY': -0.020,
        'rimTopY': 0.025,
    }


# ============================================================================ Blender plumbing & UV

def reset():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for col in (bpy.data.meshes, bpy.data.materials, bpy.data.images,
                bpy.data.lights, bpy.data.cameras, bpy.data.worlds, bpy.data.curves):
        for item in list(col):
            if item.users == 0:
                col.remove(item)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.use_denoising = False
    sc.cycles.seed = 0
    sc.cycles.use_animated_seed = False


def select_only(obj):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def to_object(m, name):
    """Build a Blender mesh object; glTF (x, y, z) -> Blender (x, -z, y)."""
    me = bpy.data.meshes.new(name)
    verts = [(p.x, -p.z, p.y) for p in m.v]
    me.from_pydata(verts, [], [list(f) for f in m.f])
    me.update()
    assert len(me.polygons) == len(m.f), f'{name}: {len(me.polygons)} vs {len(m.f)}'
    paints = sorted(set(m.p), key=m.p.index)
    pid = {n: i for i, n in enumerate(paints)}
    attr = me.attributes.new('paint', 'FLOAT', 'FACE')
    attr.data.foreach_set('value', [float(pid[n]) for n in m.p])
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    if hasattr(me, 'set_sharp_from_angle'):
        me.set_sharp_from_angle(angle=SHARP_ANGLE)
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    return obj, paints


def unwrap_smart(obj):
    select_only(obj)
    me = obj.data
    uvl = me.uv_layers.new(name='atlas')
    me.uv_layers.active = uvl
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(58.0), island_margin=0.008,
                             area_weight=0.15, correct_aspect=True, scale_to_bounds=False)
    try:
        bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=0.008, shape_method='CONCAVE')
    except TypeError:
        bpy.ops.uv.pack_islands(rotate=True, margin=0.008)
    bpy.ops.object.mode_set(mode='OBJECT')


def unwrap_tree_grate(obj, paints):
    """Dedicated top-down planar UV mapping for the circular tree grate so the entire
    1.80 m disc fills ~92% of the atlas (~470x470 px -> 3.8 mm/texel!), giving razor-sharp
    radial drainage slots, bevel normals, quarter seams, bolts, and shredded bark mulch."""
    select_only(obj)
    me = obj.data
    uvl = me.uv_layers.new(name='atlas')
    me.uv_layers.active = uvl
    # Top-down planar projection for all grate/mulch faces inside [0.04, 0.96]^2
    # Blender (x, y, z) corresponds to glTF (x, -z_gltf, y_gltf), so horizontal is (x, y)
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = me.vertices[me.loops[li].vertex_index].co
            u = 0.5 + (v.x / 0.905) * 0.455
            vv = 0.5 + (v.y / 0.905) * 0.455
            # Slight radial push for outer vertical skirt so it shares outer rim steel color cleanly
            if v.z < 0.005:
                r = math.hypot(v.x, v.y)
                if r > 0.88:
                    u = 0.5 + (v.x / r) * 0.460
                    vv = 0.5 + (v.y / r) * 0.460
            uvl.data[li].uv = (max(0.01, min(0.99, u)), max(0.01, min(0.99, vv)))


def bake_channels(obj, res, ground_z=0.0, ao_dist=0.40, bevel_r=0.008):
    """Cycles bake of coverage, paint id, glTF object pos, glTF normal, AO, and edge mask."""
    sc = bpy.context.scene
    me = obj.data
    gm = bpy.data.meshes.new('_ground')
    gm.from_pydata([(-20.0, -20.0, ground_z), (20.0, -20.0, ground_z),
                    (20.0, 20.0, ground_z), (-20.0, 20.0, ground_z)], [], [[0, 1, 2, 3]])
    go = bpy.data.objects.new('_ground', gm)
    sc.collection.objects.link(go)

    xs = [v.co for v in me.vertices]
    mn = Vector((min(c.x for c in xs), min(c.y for c in xs), min(c.z for c in xs))) - Vector((0.02, 0.02, 0.02))
    mx = Vector((max(c.x for c in xs), max(c.y for c in xs), max(c.z for c in xs))) + Vector((0.02, 0.02, 0.02))
    size = mx - mn

    mat = bpy.data.materials.new('_bake')
    nt = mat.node_tree
    N, L = nt.nodes, nt.links
    N.clear()
    out = N.new('ShaderNodeOutputMaterial')
    em = N.new('ShaderNodeEmission')
    em.inputs['Strength'].default_value = 1.0
    L.new(em.outputs[0], out.inputs[0])

    tex = N.new('ShaderNodeTexImage')
    img = bpy.data.images.new('_target', res, res, alpha=False, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    tex.image = img
    N.active = tex

    attr = N.new('ShaderNodeAttribute')
    attr.attribute_type = 'GEOMETRY'
    attr.attribute_name = 'paint'
    div = N.new('ShaderNodeMath')
    div.operation = 'DIVIDE'
    div.inputs[1].default_value = 64.0
    L.new(attr.outputs['Fac'], div.inputs[0])

    geom = N.new('ShaderNodeNewGeometry')
    p_sub = N.new('ShaderNodeVectorMath')
    p_sub.operation = 'SUBTRACT'
    p_sub.inputs[1].default_value = mn
    p_div = N.new('ShaderNodeVectorMath')
    p_div.operation = 'DIVIDE'
    p_div.inputs[1].default_value = size
    L.new(geom.outputs['Position'], p_sub.inputs[0])
    L.new(p_sub.outputs['Vector'], p_div.inputs[0])

    n_mul = N.new('ShaderNodeVectorMath')
    n_mul.operation = 'SCALE'
    n_mul.inputs['Scale'].default_value = 0.5
    n_add = N.new('ShaderNodeVectorMath')
    n_add.operation = 'ADD'
    n_add.inputs[1].default_value = (0.5, 0.5, 0.5)
    L.new(geom.outputs['Normal'], n_mul.inputs[0])
    L.new(n_mul.outputs['Vector'], n_add.inputs[0])

    ao = N.new('ShaderNodeAmbientOcclusion')
    ao.samples = 24
    ao.inputs['Distance'].default_value = ao_dist

    bev = N.new('ShaderNodeBevel')
    bev.samples = 8
    bev.inputs['Radius'].default_value = bevel_r
    dot = N.new('ShaderNodeVectorMath')
    dot.operation = 'DOT_PRODUCT'
    L.new(geom.outputs['Normal'], dot.inputs[0])
    L.new(bev.outputs['Normal'], dot.inputs[1])
    sub = N.new('ShaderNodeMath')
    sub.operation = 'SUBTRACT'
    sub.inputs[0].default_value = 1.0
    L.new(dot.outputs['Value'], sub.inputs[1])

    cov = N.new('ShaderNodeValue')
    cov.outputs[0].default_value = 1.0

    me.materials.clear()
    me.materials.append(mat)
    select_only(obj)
    sc.render.bake.margin = BAKE_MARGIN
    sc.render.bake.margin_type = 'EXTEND'
    sc.render.bake.use_clear = True

    passes = {
        'cov':  (cov.outputs[0], 1),
        'id':   (div.outputs[0], 1),
        'pos':  (p_div.outputs['Vector'], 1),
        'nrm':  (n_add.outputs['Vector'], 1),
        'ao':   (ao.outputs['AO'], 24),
        'edge': (sub.outputs[0], 16),
    }
    got = {}
    for pname, (sock, samples) in passes.items():
        for lnk in list(em.inputs['Color'].links):
            L.remove(lnk)
        L.new(sock, em.inputs['Color'])
        sc.cycles.samples = samples
        bpy.ops.object.bake(type='EMIT', margin=BAKE_MARGIN, margin_type='EXTEND', use_clear=True)
        px = np.empty(res * res * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        got[pname] = px.reshape(res, res, 4)[:, :, :3].astype(np.float64)

    bpy.data.objects.remove(go, do_unlink=True)
    bpy.data.meshes.remove(gm)
    me.materials.clear()
    bpy.data.materials.remove(mat)
    bpy.data.images.remove(img)

    # Decode Blender (x, y, z) -> glTF (x, z, -y)
    pb = np.array(mn)[None, None, :] + got['pos'] * np.array(size)[None, None, :]
    P = np.stack([pb[:, :, 0], pb[:, :, 2], -pb[:, :, 1]], axis=-1)
    nb = got['nrm'] * 2.0 - 1.0
    Nn = np.stack([nb[:, :, 0], nb[:, :, 2], -nb[:, :, 1]], axis=-1)
    Nn /= np.maximum(np.linalg.norm(Nn, axis=-1, keepdims=True), 1e-6)
    pid = np.rint(got['id'][:, :, 0] * 64.0).astype(np.int64)
    cover = got['cov'][:, :, 0] > 0.5
    return cover, pid, P, Nn, np.clip(got['ao'][:, :, 0], 0.0, 1.0), np.clip(got['edge'][:, :, 0], 0.0, 1.0)


# ============================================================================ weathering & detail

def _hash(ix, iy, iz, seed):
    h = (ix.astype(np.uint64) * np.uint64(0x9E3779B1)) ^ (iy.astype(np.uint64) * np.uint64(0x85EBCA77)) \
        ^ (iz.astype(np.uint64) * np.uint64(0xC2B2AE3D)) ^ np.uint64(seed)
    h ^= h >> np.uint64(15)
    h *= np.uint64(0x2C1B3C6D)
    h ^= h >> np.uint64(12)
    h *= np.uint64(0x297A2D39)
    h ^= h >> np.uint64(15)
    return (h & np.uint64(0xFFFFFF)).astype(np.float64) / float(0xFFFFFF)


def vnoise(P, seed):
    Pi = np.floor(P)
    f = P - Pi
    f = f * f * (3.0 - 2.0 * f)
    Pi = Pi.astype(np.int64)
    out = np.zeros(len(P), dtype=np.float64)
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[:, 0] if dx else 1.0 - f[:, 0]) * (f[:, 1] if dy else 1.0 - f[:, 1]) * (f[:, 2] if dz else 1.0 - f[:, 2])
                out += _hash(Pi[:, 0] + dx, Pi[:, 1] + dy, Pi[:, 2] + dz, seed) * w
    return out


def fbm(P, seed, octaves=4):
    tot = np.zeros(len(P), dtype=np.float64)
    amp, norm = 1.0, 0.0
    for o in range(octaves):
        tot += vnoise(P * (2.0 ** o), seed + o * 1013) * amp
        norm += amp
        amp *= 0.5
    return tot / norm


def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def apply_tree_grate_pattern(col, rough, metal, ao_out, height, P, cover, n1, n2, n4):
    """Carve razor-sharp Embarcadero circular cast-iron radial drainage slots (3 concentric rings
    matching ref 3: 17 outer / 13 middle / 10 inner per quadrant), deep recessed dark shadow voids
    with simulated cast-iron inner-wall thickness, quarter-seam parting grooves, countersunk hex
    bolts, burnished bronze patina, and individual scattered fibrous cedar bark chips."""
    H, W = cover.shape
    x = P[:, :, 0]
    z = P[:, :, 2]
    r = np.hypot(x, z)
    ang = np.arctan2(z, x) % TAU  # [0, 2pi)
    q_ang = ang % (math.pi * 0.5)  # angle inside quadrant [0, pi/2)
    seam_ang = np.minimum(q_ang, math.pi * 0.5 - q_ang)
    seam_dist = r * seam_ang

    # Radial slot cutout signed-distance mask (3 concentric rings matching ref 3's dense rhythm!)
    rings = [
        (0.654, 0.794, 17, 0.056, 0.44),
        (0.484, 0.610, 13, 0.082, 0.44),
        (0.316, 0.438, 10, 0.122, 0.44),
    ]
    slot_depth = np.zeros((H, W), dtype=np.float64)
    slot_wall = np.zeros((H, W), dtype=np.float64)
    bevel_edge = np.zeros((H, W), dtype=np.float64)

    for (r0, r1, n_slots, ang_pad, duty) in rings:
        span = math.pi * 0.5 - 2.0 * ang_pad
        u_q = (q_ang - ang_pad) / span
        in_ang = (u_q >= 0.0) & (u_q <= 1.0)
        cell = u_q * n_slots
        local_u = (cell - np.floor(cell)) - 0.5  # [-0.5, 0.5]
        pitch_m = r * (span / n_slots)
        hw_m = 0.5 * duty * pitch_m
        du_m = np.abs(local_u) * pitch_m
        r_mid = 0.5 * (r0 + r1)
        hr_m = 0.5 * (r1 - r0)
        dr_m = np.abs(r - r_mid)
        cap_r = np.minimum(hw_m * 0.75, 0.006)
        qx = np.maximum(du_m - (hw_m - cap_r), 0.0)
        qy = np.maximum(dr_m - (hr_m - cap_r), 0.0)
        sdf = np.hypot(qx, qy) - cap_r + np.minimum(np.maximum(du_m - (hw_m - cap_r), dr_m - (hr_m - cap_r)), 0.0)
        sdf = np.where(in_ang & (seam_dist > 0.022), sdf, 0.05)

        # Deep crisp cutout (sdf < 0), bright inner beveled cast-iron lip right at perimeter
        depth = 1.0 - ss(-0.0022, 0.0018, sdf)
        # Simulated cast-iron inner vertical wall thickness (faint warm metallic rim along outer edge of slot!)
        wall_lit = depth * ss(r0, r1, r) * (1.0 - ss(-0.006, -0.001, sdf))
        lip = ss(-0.0005, 0.0032, sdf) * (1.0 - ss(0.0032, 0.010, sdf))
        slot_depth = np.maximum(slot_depth, depth)
        slot_wall = np.maximum(slot_wall, wall_lit)
        bevel_edge = np.maximum(bevel_edge, lip)

    # Quarter-seam parting groove (crisp dark split along 0, 90, 180, 270 deg)
    in_plate = (r >= 0.282) & (r <= 0.850)
    seam_groove = (1.0 - ss(0.0012, 0.0042, seam_dist)) * in_plate.astype(np.float64)
    seam_flank = ss(0.019, 0.024, seam_dist) * (1.0 - ss(0.024, 0.030, seam_dist)) * in_plate.astype(np.float64)

    # Crisp recessed ring frame groove around outer perimeter & concentric bands
    ring_groove = np.zeros((H, W), dtype=np.float64)
    for rb in (0.310, 0.442, 0.478, 0.614, 0.650, 0.798, 0.848):
        ring_groove = np.maximum(ring_groove, 1.0 - ss(0.0012, 0.0040, np.abs(r - rb)))
    ring_groove *= in_plate.astype(np.float64)

    # Recessed bolt sockets & hex socket heads at r = 0.822 m on the 4 quarter-seams
    bolt_ring = np.zeros((H, W), dtype=np.float64)
    bolt_hole = np.zeros((H, W), dtype=np.float64)
    for k in range(4):
        ba = k * math.pi * 0.5
        bd = np.hypot(x - 0.822 * math.cos(ba), z - 0.822 * math.sin(ba))
        bolt_ring = np.maximum(bolt_ring, (1.0 - ss(0.013, 0.017, bd)) * ss(0.009, 0.012, bd))
        bolt_hole = np.maximum(bolt_hole, 1.0 - ss(0.0032, 0.0052, bd))

    # Warm burnished bronze foot-traffic sheen on top bars & crisp slot bevel edges
    n1_2d = n1.reshape(H, W)
    n2_2d = n2.reshape(H, W)
    n4_2d = n4.reshape(H, W)
    burnish = (bevel_edge * 0.72 + ss(0.32, 0.82, r) * 0.18) * (0.62 + 0.55 * n1_2d)
    burnish *= (1.0 - slot_depth) * in_plate
    bronze_hi = lin_hex('#9b7e5e')
    col[:] = col + (bronze_hi[None, None, :] - col) * (burnish[:, :, None] * 0.42)
    rough[:] = rough + (0.30 - rough) * (burnish * 0.48)
    metal[:] = metal + (0.78 - metal) * (burnish * 0.36)

    # Subtle bright machined highlight on the dark gunmetal outer retaining ring bevel!
    outer_bevel = ss(0.854, 0.866, r) * (1.0 - ss(0.888, 0.896, r))
    col[:] = col + (lin_hex('#5c5d5e')[None, None, :] - col) * (outer_bevel[:, :, None] * 0.30)
    rough[:] = rough + (0.32 - rough) * (outer_bevel * 0.40)

    # Carve PITCH-BLACK deep recessed slot voids (linear 0.001 -> stays crisp deep black under AgX!)
    dark_void = np.array([0.001, 0.0009, 0.0008], dtype=np.float64)
    carve = np.clip(slot_depth + seam_groove * 0.94 + bolt_hole * 0.94 + ring_groove * 0.32, 0.0, 1.0)
    col[:] = col * (1.0 - carve[:, :, None]) + dark_void[None, None, :] * carve[:, :, None]
    # Tiny warm metallic glint along inner top bevel edge of slot wall
    col[:] = col + lin_hex('#382b20')[None, None, :] * (slot_wall[:, :, None] * 0.35)
    rough[:] = rough * (1.0 - carve) + 0.98 * carve
    metal[:] = metal * (1.0 - carve)
    ao_out[:] = ao_out * (1.0 - slot_depth * 0.97 - seam_groove * 0.82)

    # Strong beveled relief height for crisp tangent-space normal catches on every single slot!
    height[:] = height - slot_depth * 0.110 - seam_groove * 0.048 - ring_groove * 0.022 - bolt_ring * 0.028 + bevel_edge * 0.015 + seam_flank * 0.009

    # Photographic shredded cedar bark-mulch bed (r < 0.282 m): 900 deterministic fibrous wood chips!
    in_mulch = r < 0.282
    if in_mulch.any():
        rim_ao = ss(0.282, 0.228, r)
        soil_base = lin_hex('#1a120c')
        mc = soil_base[None, None, :] * (0.65 + 0.55 * n2_2d[:, :, None])
        mh = (n4_2d - 0.5) * 0.012
        chip_occ = np.ones((H, W), dtype=np.float64)

        # Bounding pixel window covering the central mulch disc (fast vectorized chip stenciling!)
        ys_m, xs_m = np.where(in_mulch)
        y0, y1 = int(ys_m.min()), int(ys_m.max()) + 1
        x0, x1 = int(xs_m.min()), int(xs_m.max()) + 1
        sub_x = x[y0:y1, x0:x1]
        sub_z = z[y0:y1, x0:x1]
        sub_mc = mc[y0:y1, x0:x1]
        sub_mh = mh[y0:y1, x0:x1]
        sub_occ = chip_occ[y0:y1, x0:x1]

        rng = np.random.default_rng(276106)
        palette = np.array([
            lin_hex('#2f2217'), lin_hex('#433121'), lin_hex('#57412d'),
            lin_hex('#6b5139'), lin_hex('#85684b'), lin_hex('#3b2c1e'),
        ])
        sh_h, sh_w = sub_x.shape
        # Estimate pixel scale in meters inside the mulch window
        m_per_px = 0.58 / max(sh_w, 1)
        for _ in range(950):
            rr = 0.278 * math.sqrt(rng.random())
            th = rng.random() * TAU
            cx_c, cz_c = rr * math.cos(th), rr * math.sin(th)
            rot = rng.random() * math.pi
            clen = rng.uniform(0.008, 0.026)  # half-length (16-52 mm wood chip!)
            cwid = rng.uniform(0.0020, 0.0055)  # half-width (4-11 mm fibrous sliver!)
            # Bounding slice in sub-array
            rad_px = int((clen + 0.005) / m_per_px) + 2
            px_c = int((cx_c - sub_x[0, 0]) / (sub_x[0, -1] - sub_x[0, 0]) * (sh_w - 1))
            py_c = int((cz_c - sub_z[0, 0]) / (sub_z[-1, 0] - sub_z[0, 0]) * (sh_h - 1))
            ix0, ix1 = max(0, px_c - rad_px), min(sh_w, px_c + rad_px + 1)
            iy0, iy1 = max(0, py_c - rad_px), min(sh_h, py_c + rad_px + 1)
            if ix0 >= ix1 or iy0 >= iy1:
                continue
            dx_p = sub_x[iy0:iy1, ix0:ix1] - cx_c
            dz_p = sub_z[iy0:iy1, ix0:ix1] - cz_c
            ca, sa = math.cos(rot), math.sin(rot)
            lu = dx_p * ca + dz_p * sa
            lv = -dx_p * sa + dz_p * ca
            # Tapered fibrous splinter mask + subtle cast drop-shadow underneath!
            taper = 1.0 - 0.35 * np.clip(np.abs(lu) / clen, 0.0, 1.0)
            inside = (np.abs(lu) <= clen) & (np.abs(lv) <= cwid * taper)
            shadow = (np.abs(lu - 0.0025) <= clen * 1.05) & (np.abs(lv - 0.0025) <= cwid * 1.15) & ~inside
            if shadow.any():
                sub_mc[iy0:iy1, ix0:ix1][shadow] *= 0.62
                sub_occ[iy0:iy1, ix0:ix1][shadow] *= 0.72
            if inside.any():
                col_c = palette[rng.integers(0, len(palette))] * rng.uniform(0.82, 1.18)
                # Subtle fibrous ridge profile along wood chip length
                ridge = 1.0 - 0.45 * (np.abs(lv) / np.maximum(cwid * taper, 1e-5))
                sub_mc[iy0:iy1, ix0:ix1][inside] = col_c * (0.78 + 0.34 * ridge[inside])[:, None]
                sub_mh[iy0:iy1, ix0:ix1][inside] = 0.012 + 0.022 * ridge[inside]
                sub_occ[iy0:iy1, ix0:ix1][inside] = 0.78 + 0.22 * ridge[inside]

        mc[y0:y1, x0:x1] = sub_mc
        mh[y0:y1, x0:x1] = sub_mh
        chip_occ[y0:y1, x0:x1] = sub_occ
        mc *= (0.34 + 0.66 * rim_ao[:, :, None])
        col[in_mulch] = mc[in_mulch]
        rough[in_mulch] = 0.94
        metal[in_mulch] = 0.0
        ao_out[in_mulch] = np.clip(chip_occ[in_mulch] * (0.35 + 0.65 * rim_ao[in_mulch]), 0.10, 1.0)
        height[in_mulch] = mh[in_mulch]


def weather(kind, paints, cover, pid, P, N, ao, edge):
    H, W = pid.shape
    Pf = P.reshape(-1, 3)
    Nf = N.reshape(-1, 3)
    aof = ao.ravel()
    edgef = edge.ravel()
    pidf = pid.ravel()

    seed = zlib.crc32(f'embarcadero-{kind}-v1'.encode())
    y = Pf[:, 1]
    up = np.clip(Nf[:, 1], 0.0, 1.0)
    n1 = fbm(Pf * 3.2, seed + 1, 4)
    n2 = fbm(Pf * 11.0, seed + 2, 4)
    n3 = fbm(Pf * np.array([28.0, 1.6, 28.0]), seed + 3, 3)  # rain streaks
    n4 = fbm(Pf * 20.0, seed + 4, 3)
    n5 = fbm(Pf * 1.4, seed + 5, 3)
    grain_fine = fbm(Pf * 64.0, seed + 6, 2)

    em = np.clip(edgef * 6.8, 0.0, 1.0)
    convex = em * ss(0.48, 0.88, aof)
    dust = lin_hex('#6d6559')
    rust_col = lin_hex('#6e3b1f')
    salt_col = lin_hex('#a8b8b6')

    col = np.zeros((len(pidf), 3), dtype=np.float64)
    rough = np.full(len(pidf), 0.70, dtype=np.float64)
    metal = np.zeros(len(pidf), dtype=np.float64)
    height = np.zeros(len(pidf), dtype=np.float64)

    for i, name in enumerate(paints):
        s = pidf == i
        if not s.any():
            continue
        p = PAINTS[name]
        c = np.tile(lin_hex(p['c']), (s.sum(), 1))
        r = np.full(s.sum(), p['r'], dtype=np.float64)
        mt = np.full(s.sum(), p['m'], dtype=np.float64)
        ht = (n2[s] - 0.5) * p.get('bump', 0.010) + (grain_fine[s] - 0.5) * p.get('bump', 0.010) * 0.5

        c *= (1.0 + p.get('mottle', 0.1) * (n1[s] - 0.5) * 2.0)[:, None]
        c *= (1.0 + p.get('mottle', 0.1) * 0.55 * (n2[s] - 0.5) * 2.0)[:, None]

        # Woven canvas micro-weave + radial sunlit cloth fold shading on umbrella!
        if p.get('canvas'):
            # Subtle radial panel rib shading + woven warp/weft bump
            dx = Pf[s, 0] + 0.02
            dz = Pf[s, 2] - 0.04
            rad = np.hypot(dx, dz)
            ang = np.arctan2(dz, dx) - math.pi / 8.0
            # Soft seam crease along each of the 8 octagonal ribs + gentle mid-panel sun lift
            seam = np.abs(np.sin(4.0 * ang))  # 0 at rib seams, 1 at panel center
            seam_sh = 0.88 + 0.16 * ss(0.0, 0.25, seam)
            # Subtle cloth weave grid
            wx = np.sin(Pf[s, 0] * 260.0) * 0.5 + 0.5
            wz = np.sin(Pf[s, 2] * 260.0) * 0.5 + 0.5
            weave = (wx + wz) * 0.5 - 0.5
            # Warm sunlit center-panel translucency gradient (brighter warm buttercream in center)
            sun_warm = 0.94 + 0.10 * ss(0.15, 1.25, rad) * (0.5 + 0.5 * up[s])
            c *= (seam_sh * sun_warm)[:, None]
            # Slight underside darkening where normal faces downward (realistic canvas shadow!)
            under = ss(-0.15, 0.25, Nf[s, 1])
            c *= (0.72 + 0.28 * under)[:, None]
            ht += weave * 0.008 + (1.0 - ss(0.0, 0.18, seam)) * 0.014

        # Wood grain vertical streaks on umbrella pole & ribs
        if p.get('wood'):
            wg = fbm(Pf[s] * np.array([45.0, 3.5, 45.0]), seed + 41, 3)
            c *= (0.80 + 0.40 * wg)[:, None]
            r += (0.5 - wg) * 0.12
            ht += (wg - 0.5) * 0.016

        # Multi-tone organic leaf-cluster breakup on planter shrub!
        if p.get('foliage'):
            lf = fbm(Pf[s] * 48.0, seed + 51, 3)
            tip = ss(0.58, 0.82, y[s]) * (0.35 + 0.65 * up[s])
            sun_leaf = lin_hex('#527036')
            c = c * (0.74 + 0.52 * lf)[:, None]
            c = c + (sun_leaf - c) * (tip * ss(0.35, 0.72, lf) * 0.55)[:, None]
            ht += (lf - 0.5) * 0.036

        # Frosted milky-white lamp glass subtle warm-cream inner depth
        if name == 'lamp_glass':
            # Slight soft darkening near top pewter cap & bottom teal cup
            g_mid = 1.0 - np.abs((y[s] - 4.975) / 0.175) ** 2
            c *= (0.88 + 0.14 * np.clip(g_mid, 0.0, 1.0))[:, None]

        if p.get('fade'):
            lum = (c * np.array([0.2126, 0.7152, 0.0722])).sum(1, keepdims=True)
            faded = lum * 1.12 + 0.020
            k = (p['fade'] * (0.30 + 0.70 * up[s]) * (0.55 + 0.90 * n5[s]))[:, None]
            c = c + (faded - c) * np.clip(k, 0.0, 0.75)
            r = r + 0.07 * k[:, 0]

        if p.get('salt'):
            # Coastal bay salt-spray bloom along lower base & exposed rims
            sl = p['salt'] * ss(0.54, 0.82, n4[s] * 0.65 + n1[s] * 0.35) * (0.35 + 0.65 * (1.0 - ss(0.15, 1.4, y[s])))
            c = c + (salt_col - c) * (sl * 0.28)[:, None]
            r = r + 0.14 * sl

        if p.get('streak'):
            mk = ss(0.48, 0.74, n3[s]) * p['streak'] * (0.60 + 0.40 * (1.0 - up[s]))
            c *= (1.0 - 0.30 * mk)[:, None]
            r = r + 0.08 * mk

        if p.get('wear'):
            w = p['wear'] * ss(0.14, 0.58, convex[s]) * ss(0.30, 0.68, n4[s])
            c = c + (lin_hex(p.get('wear_col', '#909496')) - c) * w[:, None]
            r = r + (0.36 - r) * w
            mt = mt + (p.get('wear_metal', 0.55) - mt) * w
            ht -= w * 0.008

        if p.get('rust'):
            q = n2[s] * 0.52 + em[s] * 0.28 + (1.0 - ss(0.0, 0.45, y[s])) * 0.22 + n4[s] * 0.14
            rr = np.clip(p['rust'] * ss(0.56, 0.78, q) * 2.1, 0.0, 0.78)
            c = c + (rust_col * (0.75 + 0.5 * n1[s])[:, None] - c) * rr[:, None]
            r = r + (0.86 - r) * rr
            mt = mt * (1.0 - rr)
            ht += rr * 0.015

        if p.get('dust'):
            d = p['dust'] * (0.45 + 0.55 * n1[s]) * (0.40 + 0.60 * up[s])
            c = c + (dust * 1.35 - c) * (d * 0.40)[:, None]
            r = r + (0.58 - r) * d * 0.50

        if p.get('grime'):
            g = p['grime'] * (0.80 * (1.0 - ss(0.0, 0.30, y[s])) + 0.22 * (1.0 - ss(0.0, 0.95, y[s]))) * (0.65 + 0.70 * n4[s])
            g = g + p['grime'] * 0.34 * (1.0 - aof[s]) * (0.50 + n2[s])
            g = np.clip(g, 0.0, 0.84)
            c = c + (dust * (0.78 + 0.44 * n1[s])[:, None] - c) * g[:, None]
            r = r + (0.90 - r) * g
            mt = mt * (1.0 - g * 0.80)

        col[s] = c
        rough[s] = r
        metal[s] = mt
        height[s] = ht

    # Crevice & contact AO baked softly into albedo (keep lamp_glass & umbrella bright!)
    is_bright = np.zeros(len(pidf), dtype=bool)
    for bname in ('lamp_glass', 'umbrella_gold'):
        if bname in paints:
            is_bright |= (pidf == paints.index(bname))
    ao_w = np.where(is_bright, 0.26, 0.54)
    col *= ((1.0 - ao_w) + ao_w * aof)[:, None]

    col = col.reshape(H, W, 3)
    rough = rough.reshape(H, W)
    metal = metal.reshape(H, W)
    ao_out = ao.copy()
    height = height.reshape(H, W)

    # Dedicated supersampled radial slot & bark-mulch detail for embarcaderoTreeGrate
    if kind == 'embarcaderoTreeGrate':
        apply_tree_grate_pattern(col, rough, metal, ao_out, height, P, cover, n1, n2, n4)
        col = np.clip(col, 0.0008, 0.96)
    else:
        col = np.clip(col, 0.004, 0.96)
    rough = np.clip(rough, 0.10, 0.98)
    metal = np.clip(metal, 0.0, 0.92)
    ao_out = np.clip(ao_out, 0.02, 1.0)

    if cover.any():
        col[~cover] = col[cover].mean(axis=0)
        rough[~cover] = rough[cover].mean()
        metal[~cover] = metal[cover].mean()
        ao_out[~cover] = 1.0
        height[~cover] = 0.0

    # Tangent-space normal map (OpenGL +Y up)
    dv, du = np.gradient(height)
    strength = 4.2 if kind == 'embarcaderoTreeGrate' else 2.2
    nrm = np.stack([-du * strength, -dv * strength, np.ones_like(height)], axis=-1)
    nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True)
    nrm = nrm * 0.5 + 0.5
    return col, rough, metal, nrm, ao_out


def box_down(a, f):
    h, w = a.shape[:2]
    return a.reshape(h // f, f, w // f, f, *a.shape[2:]).mean(axis=(1, 3))


def save_jpeg(rgb, path, encode, quality=JPEG_QUALITY):
    a = srgb_encode(rgb) if encode else np.clip(rgb, 0.0, 1.0)
    h, w = a.shape[:2]
    img = bpy.data.images.new(os.path.basename(path), w, h, alpha=False)
    img.colorspace_settings.name = 'Non-Color'
    rgba = np.concatenate([a, np.ones((h, w, 1))], axis=2).astype(np.float32)
    img.pixels.foreach_set(rgba.ravel())
    img.filepath_raw = path
    img.file_format = 'JPEG'
    img.save(quality=quality)
    bpy.data.images.remove(img)


def apply_materials(obj, paints, maps):
    me = obj.data
    vals = np.empty(len(me.polygons), dtype=np.float32)
    me.attributes['paint'].data.foreach_get('value', vals)
    face_paints = [paints[int(round(v))] for v in vals]

    slots = []
    for p in face_paints:
        s = SLOT_OF.get(p, 'body')
        if s not in slots:
            slots.append(s)
    slots.sort(key=SLOT_ORDER.index)
    if 'body' not in slots:
        slots.insert(0, 'body')

    # Load shared images once so all material slots reuse the exact 3 embedded JPEGs!
    img_alb = bpy.data.images.load(maps['albedo'])
    img_orm = bpy.data.images.load(maps['orm'])
    img_orm.colorspace_settings.name = 'Non-Color'
    img_nrm = bpy.data.images.load(maps['normal'])
    img_nrm.colorspace_settings.name = 'Non-Color'

    me.materials.clear()
    for s in slots:
        mat = bpy.data.materials.new(s)
        nt = mat.node_tree
        bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')

        uvn = nt.nodes.new('ShaderNodeUVMap')
        uvn.uv_map = 'atlas'

        ta = nt.nodes.new('ShaderNodeTexImage')
        ta.image = img_alb
        to = nt.nodes.new('ShaderNodeTexImage')
        to.image = img_orm
        tn = nt.nodes.new('ShaderNodeTexImage')
        tn.image = img_nrm
        for t in (ta, to, tn):
            nt.links.new(uvn.outputs['UV'], t.inputs['Vector'])

        nt.links.new(ta.outputs['Color'], bsdf.inputs['Base Color'])
        sep = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(to.outputs['Color'], sep.inputs['Color'])
        nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
        nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])

        nm = nt.nodes.new('ShaderNodeNormalMap')
        nm.uv_map = 'atlas'
        nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])

        if s == 'lamp_glass':
            bsdf.inputs['Emission Color'].default_value = (*LAMP_EMISSIVE, 1.0)
            bsdf.inputs['Emission Strength'].default_value = 1.0

        me.materials.append(mat)

    idx = [slots.index(SLOT_OF.get(p, 'body')) for p in face_paints]
    me.polygons.foreach_set('material_index', idx)
    if 'paint' in me.attributes:
        me.attributes.remove(me.attributes['paint'])
    return slots


def canonical_indices(path):
    with open(path, 'rb') as f:
        b = bytearray(f.read())
    jlen = struct.unpack_from('<I', b, 12)[0]
    gj = json.loads(bytes(b[20:20 + jlen]))
    boff = 20 + jlen + 8
    for mesh in gj['meshes']:
        for prim in mesh['primitives']:
            acc = gj['accessors'][prim['indices']]
            view = gj['bufferViews'][acc['bufferView']]
            fmt = {5121: 'B', 5123: 'H', 5125: 'I'}[acc['componentType']]
            start = boff + view.get('byteOffset', 0) + acc.get('byteOffset', 0)
            n = acc['count']
            idx = list(struct.unpack_from(f'<{n}{fmt}', b, start))
            tris = []
            for t in range(0, n, 3):
                a = idx[t:t + 3]
                k = a.index(min(a))
                tris.append(tuple(a[k:] + a[:k]))
            tris.sort()
            struct.pack_into(f'<{n}{fmt}', b, start, *[i for t in tris for i in t])
    with open(path, 'wb') as f:
        f.write(b)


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
    )
    if 'export_vertex_color' in props and 'NONE' in props['export_vertex_color'].enum_items.keys():
        kw['export_vertex_color'] = 'NONE'
    if 'export_all_vertex_colors' in props:
        kw['export_all_vertex_colors'] = False
    if 'export_attributes' in props:
        kw['export_attributes'] = False
    bpy.ops.export_scene.gltf(**kw)
    canonical_indices(path)


def read_glb_info(path):
    data = open(path, 'rb').read()
    magic, ver, length = struct.unpack_from('<4sII', data, 0)
    assert magic == b'glTF' and ver == 2 and length == len(data)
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
    return {
        'min': mn,
        'max': mx,
        'dims': [mx[i] - mn[i] for i in range(3)],
        'triangles': tris,
        'materials': mats,
        'images': images,
    }


KINDS = {
    'lampEmbarcadero': dict(
        build=build_lamp_embarcadero,
        budget=3600,
        ground_z=0.0,
        ao_dist=0.45,
        bevel_r=0.008,
        unwrap='smart',
    ),
    'ferryCafePatio': dict(
        build=build_ferry_cafe_patio,
        budget=5500,
        ground_z=0.0,
        ao_dist=0.55,
        bevel_r=0.008,
        unwrap='smart',
    ),
    'embarcaderoTreeGrate': dict(
        build=build_embarcadero_tree_grate,
        budget=1800,
        ground_z=-0.022,
        ao_dist=0.14,
        bevel_r=0.005,
        unwrap='grate',
    ),
}


def build_kind(kind):
    spec = KINDS[kind]
    reset()
    m = Mesh()
    extra = spec['build'](m) or {}
    obj, paints = to_object(m, kind)
    if spec['unwrap'] == 'grate':
        unwrap_tree_grate(obj, paints)
    else:
        unwrap_smart(obj)

    cover, pid, P, Nn, ao, edge = bake_channels(
        obj, BAKE_PX, ground_z=spec['ground_z'], ao_dist=spec['ao_dist'], bevel_r=spec['bevel_r']
    )
    col, rough, metal, nrm, ao_b = weather(kind, paints, cover, pid, P, Nn, ao, edge)

    f = BAKE_PX // ATLAS_PX
    col5 = box_down(col, f)
    rough5 = box_down(rough, f)
    metal5 = box_down(metal, f)
    ao5 = box_down(ao_b, f)
    nrm5 = box_down(nrm, f)
    nrm5 = nrm5 * 2.0 - 1.0
    nrm5 /= np.maximum(np.linalg.norm(nrm5, axis=-1, keepdims=True), 1e-6)
    nrm5 = nrm5 * 0.5 + 0.5
    orm5 = np.stack([ao5, rough5, metal5], axis=-1)

    out_glb = os.path.join(OUT_DIR, f'{kind}-v1.glb')
    os.makedirs(OUT_DIR, exist_ok=True)
    with tempfile.TemporaryDirectory() as tdir:
        maps = {
            'albedo': os.path.join(tdir, f'{kind}-albedo.jpg'),
            'orm': os.path.join(tdir, f'{kind}-orm.jpg'),
            'normal': os.path.join(tdir, f'{kind}-normal.jpg'),
        }
        save_jpeg(col5, maps['albedo'], encode=True, quality=92)
        save_jpeg(orm5, maps['orm'], encode=False, quality=90)
        save_jpeg(nrm5, maps['normal'], encode=False, quality=95)
        apply_materials(obj, paints, maps)
        export_glb(obj, out_glb)

    info = read_glb_info(out_glb)
    data = open(out_glb, 'rb').read()
    assert info['materials'][0] == 'body', f'{kind}: first material {info["materials"]}'
    assert all(im['baseline'] and im['mime'] == 'image/jpeg' for im in info['images']), f'{kind}: bad images {info["images"]}'
    assert info['triangles'] <= spec['budget'], f'{kind}: {info["triangles"]} tris exceeds budget {spec["budget"]}'

    row = {
        'path': f'public/assets/street-props/{kind}-v1.glb',
        'url': f'/assets/street-props/{kind}-v1.glb',
        'sha256': hashlib.sha256(data).hexdigest(),
        'bytes': len(data),
        'triangles': info['triangles'],
        'triangleBudget': spec['budget'],
        'dimensionsM': [round(d, 4) for d in info['dims']],
        'boundsM': {
            'min': [round(x, 4) for x in info['min']],
            'max': [round(x, 4) for x in info['max']],
        },
        'scale': 1.0,
        'materials': info['materials'],
        'atlasPx': ATLAS_PX,
        'images': info['images'],
        'source': {
            'generator': 'procedural Blender model and Cycles-baked PBR weathering atlas (this script); no imported, generated or traced geometry',
            'script': 'scripts/assets/build-embarcadero-props-v1.py',
            'scriptSha256': hashlib.sha256(open(SCRIPT, 'rb').read()).hexdigest(),
            'blender': bpy.app.version_string,
            'license': 'authored for this repository',
        },
        **extra,
    }
    print(
        f'[embarcadero-props-v1] {kind}: {info["triangles"]}/{spec["budget"]} tris, '
        f'{len(data)} B, dims {[round(d, 3) for d in info["dims"]]}, '
        f'min {[round(x, 3) for x in info["min"]]}, max {[round(x, 3) for x in info["max"]]}, '
        f'mats {info["materials"]}, imgs {len(info["images"])}'
    )
    return row


# ============================================================================ Cycles studio critique renders

def setup_studio_scene():
    reset()
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 48
    sc.cycles.use_denoising = False
    for vt in ('AgX', 'Filmic', 'Standard'):
        try:
            sc.view_settings.view_transform = vt
            break
        except TypeError:
            continue

    world = bpy.data.worlds.new('studio_w')
    sc.world = world
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.76, 0.79, 0.82, 1.0)
    bg.inputs['Strength'].default_value = 0.95

    # Key sunlight (SF coastal afternoon angle)
    sun = bpy.data.objects.new('key_sun', bpy.data.lights.new('key_sun', 'SUN'))
    sun.data.energy = 3.2
    sun.data.angle = math.radians(3.0)
    sun.rotation_euler = (math.radians(46), math.radians(10), math.radians(-140))
    sc.collection.objects.link(sun)

    # Soft cool fill light from opposite side so shadow detail reads clearly
    fill = bpy.data.objects.new('fill_sun', bpy.data.lights.new('fill_sun', 'SUN'))
    fill.data.energy = 0.85
    fill.data.angle = math.radians(18.0)
    fill.data.color = (0.85, 0.92, 1.0)
    fill.rotation_euler = (math.radians(60), math.radians(-15), math.radians(45))
    sc.collection.objects.link(fill)

    # Clean light-grey studio floor (simulating pale Embarcadero concrete)
    gm = bpy.data.materials.new('studio_floor')
    gb = next(n for n in gm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    gb.inputs['Base Color'].default_value = (0.62, 0.63, 0.64, 1.0)
    gb.inputs['Roughness'].default_value = 0.90
    me_g = bpy.data.meshes.new('studio_floor')
    me_g.from_pydata([(-25, -25, 0), (25, -25, 0), (25, 25, 0), (-25, 25, 0)], [], [[0, 1, 2, 3]])
    og = bpy.data.objects.new('studio_floor', me_g)
    og.data.materials.append(gm)
    sc.collection.objects.link(og)
    return sc


def import_daylight_glb(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    objs = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
    # Turn off night emissive during daytime studio critique so frosted glass & textures read true
    for o in objs:
        for mt in o.data.materials:
            if mt and mt.node_tree:
                for nd in mt.node_tree.nodes:
                    if nd.type == 'BSDF_PRINCIPLED':
                        nd.inputs['Emission Strength'].default_value = 0.0
    return objs


def shoot_cam(sc, filepath, loc, target, lens=50.0, res=(900, 900), ortho_scale=None):
    cd = bpy.data.cameras.new('cam')
    if ortho_scale is not None:
        cd.type = 'ORTHO'
        cd.ortho_scale = ortho_scale
    else:
        cd.lens = lens
    cd.clip_end = 500.0
    cam = bpy.data.objects.new('cam', cd)
    sc.collection.objects.link(cam)
    cam.location = Vector(loc)
    cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    sc.camera = cam
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.filepath = filepath
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(cam, do_unlink=True)


def render_critique_sheets(render_dir, kinds):
    """Render Cycles studio critique shots (front, side, 3/4, close-up) for each asset.
    Note: after glTF import into Blender, glTF -Z (front) maps to Blender +Y!"""
    os.makedirs(render_dir, exist_ok=True)

    if 'lampEmbarcadero' in kinds:
        sc = setup_studio_scene()
        import_daylight_glb(os.path.join(OUT_DIR, 'lampEmbarcadero-v1.glb'))
        # Full front elevation (matching ref 1 left!)
        shoot_cam(sc, os.path.join(render_dir, 'lamp-front.png'),
                  (0.0, 9.5, 2.72), (0.0, 0.0, 2.72), res=(700, 1200), ortho_scale=5.95)
        # Full 3/4 street angle
        shoot_cam(sc, os.path.join(render_dir, 'lamp-3q.png'),
                  (-4.2, 7.6, 2.50), (0.0, 0.0, 2.70), lens=50.0, res=(750, 1200))
        # Close-up of twin scroll arms, pineapple finial, frosted globes & pewter caps (matching ref 1 top-right!)
        shoot_cam(sc, os.path.join(render_dir, 'lamp-closeup-head.png'),
                  (0.0, 3.2, 4.88), (0.0, 0.0, 4.88), res=(1000, 820), ortho_scale=1.95)
        # Close-up of bolted octagonal plinth & fluted flared bell base (matching ref 1 bottom-right!)
        shoot_cam(sc, os.path.join(render_dir, 'lamp-closeup-base.png'),
                  (-0.55, 1.85, 0.56), (0.0, 0.0, 0.48), lens=52.0, res=(850, 850))

    if 'ferryCafePatio' in kinds:
        sc = setup_studio_scene()
        import_daylight_glb(os.path.join(OUT_DIR, 'ferryCafePatio-v1.glb'))
        # Promenade-facing front 3/4 hero view (like walking past Ferry Building in 2761.jpg!)
        shoot_cam(sc, os.path.join(render_dir, 'patio-front-3q.png'),
                  (-3.8, 5.4, 2.05), (0.0, 0.0, 1.12), lens=44.0, res=(1200, 860))
        # Front straight-on elevation from promenade (-Z -> Blender +Y)
        shoot_cam(sc, os.path.join(render_dir, 'patio-front.png'),
                  (0.0, 7.2, 1.32), (0.0, 0.0, 1.25), res=(1200, 780), ortho_scale=4.75)
        # Opposite side 3/4 showing underside ribs, bistro tables, slatted chairs & planter
        shoot_cam(sc, os.path.join(render_dir, 'patio-side-3q.png'),
                  (4.2, 4.1, 1.75), (-0.1, 0.1, 1.05), lens=44.0, res=(1100, 820))
        # Close-up of X-brace cast-iron barrier, pier post, planter shrub & bistro set
        shoot_cam(sc, os.path.join(render_dir, 'patio-closeup-detail.png'),
                  (-2.55, 3.35, 1.18), (-1.10, 0.55, 0.62), lens=48.0, res=(950, 800))

    if 'embarcaderoTreeGrate' in kinds:
        sc = setup_studio_scene()
        import_daylight_glb(os.path.join(OUT_DIR, 'embarcaderoTreeGrate-v1.glb'))
        # Pure top-down orthographic (matching ref 3 left!)
        shoot_cam(sc, os.path.join(render_dir, 'grate-top.png'),
                  (0.0, 0.01, 4.0), (0.0, 0.0, 0.0), res=(960, 960), ortho_scale=2.05)
        # 3/4 elevated view (matching ref 3 right!)
        shoot_cam(sc, os.path.join(render_dir, 'grate-3q.png'),
                  (0.0, 2.35, 1.55), (0.0, 0.0, 0.0), lens=50.0, res=(1050, 780))
        # Low grazing pedestrian angle (like 2761.jpg foreground!)
        shoot_cam(sc, os.path.join(render_dir, 'grate-grazing.png'),
                  (-0.85, 2.45, 0.62), (0.0, 0.0, 0.01), lens=46.0, res=(1050, 720))

    print(f'[embarcadero-props-v1] studio critique renders written to {render_dir}')


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    render_dir = None
    if '--renders' in argv:
        i = argv.index('--renders')
        render_dir = argv[i + 1]
        del argv[i:i + 2]
    no_build = '--no-build' in argv
    argv = [a for a in argv if not a.startswith('--')]
    only = argv or list(KINDS)

    rows = {}
    if os.path.exists(OUT_PROV):
        try:
            rows = json.load(open(OUT_PROV)).get('assets', {})
        except Exception:
            rows = {}

    if not no_build:
        for kind in only:
            rows[kind] = build_kind(kind)
        prov = {
            'version': 'embarcadero-props-v1',
            'note': (
                'San Francisco Embarcadero promenade and Ferry Building hero street furniture modelled '
                'from parameters by scripts/assets/build-embarcadero-props-v1.py in Blender: no imported, '
                'generated or traced geometry and no downloaded imagery. Frame: glTF Y up, origin at '
                'ground centre y = 0.0, +X along the street/promenade/arcade, -Z toward roadway/promenade '
                'front. Materials share one albedo, one tangent-space normal, and one ORM JPEG per asset; '
                '`body` is always first.'
            ),
            'assets': {k: rows[k] for k in sorted(rows)},
            'dimensionSources': SOURCES,
            'materialNames': {
                'body': 'all opaque weathered surfaces (cast iron, zinc cap, canvas umbrella, bistro set, railing, planter/shrub, tree grate & bark mulch)',
                'lamp_glass': 'frosted milky-white acorn lantern globes on lampEmbarcadero; emissiveFactor is the 3000 K night colour scaled by lamp state',
            },
        }
        with open(OUT_PROV, 'w') as fh:
            json.dump(prov, fh, indent=2)
            fh.write('\n')
        print(f'[embarcadero-props-v1] wrote {OUT_PROV}')

    if render_dir:
        render_critique_sheets(render_dir, [k for k in only if os.path.exists(os.path.join(OUT_DIR, f'{k}-v1.glb'))])


if __name__ == '__main__':
    main()
