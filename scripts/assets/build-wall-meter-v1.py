"""Build wallMeter-v1.glb: a realistic San Francisco PG&E surface-mounted electric utility meter assembly.

Usage (headless, Blender 4.5 / 5.x):
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \\
      --python scripts/assets/build-wall-meter-v1.py -- [--renders DIR] [--no-build]

Design & dimensions (PG&E Electric & Gas Service Requirements / EUSERC 301-302A / ANSI C12.10):
  * Frame: glTF Y up, origin at sidewalk grade on the wall mounting plane:
      +X along the building wall (viewer left when looking at front -Z),
      +Y up, +Z into the wall (z = 0 flush on wall face),
      -Z outward toward the sidewalk/street.
  * NEMA 3R galvanized sheet-steel ring-type meter-main enclosure (360 x 540 x 130 mm)
    with sloped rain-shedding drip hood, split utility-sealed meter cover and hinged
    lower customer breaker door, piano hinge, padlock hasp latch, corner wall-mounting
    ears with hex lag screws, stamped side cooling louvres, and bottom knockouts.
  * ANSI Form 2S SmartMeter at 1.435 m above grade (within PG&E 48-75 in spec):
    brushed stainless EUSERC sealing ring with bottom locking lug and brass tamper seal,
    black phenolic collar, stepped polycarbonate dome barrel, and high-res dedicated-UV
    LCD digital kWh meter faceplate + optical test port.
  * Grounded rigid galvanized steel conduit (RMC) assembly:
      - 1-1/2 in underground service lateral riser running continuously down to y = -0.18 m
        (embedded below grade so it never floats on San Francisco hills), sidewalk collar,
        two wall-bolted one-hole straps, and parallel #6 bare copper ground wire + clamp.
      - 1 in load feeder exiting bottom into a cast-aluminum Type LB conduit body turning
        90 deg cleanly into the building wall.
      - 1-1/4 in upper conduit exiting through a rain-tight top Myers hub to an upper
        Type LB conduit body entering the wall.
  * Dedicated high-texel-density UV layout:
      - meter_face gets a dedicated ~220x220 px region in the 512x512 atlas
      - caution_decal & ul_plate get dedicated sharp regions
      - cabinet & conduits smart-packed in the remaining atlas half
  * Supersampled 1024x1024 Cycles bake (paint id, world pos, normal, ambient occlusion
    against a real back wall + ground plane, and bevel edge mask) -> weathered PBR
    albedo, normal, and metallic-roughness maps downsampled to 512x512 baseline JPEGs.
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
OUT_GLB = os.path.join(OUT_DIR, 'wallMeter-v1.glb')
OUT_PROV = os.path.join(OUT_DIR, 'wall-meter-v1.provenance.json')

BAKE_PX = 1024
ATLAS_PX = 512
JPEG_QUALITY = 92
BAKE_MARGIN = 8
SHARP_ANGLE = math.radians(38.0)
TAU = math.tau

SOURCES = [
    dict(
        id='pge-greenbook-meter-height',
        value='meter socket centerline 48 in to 75 in (1.22 m to 1.90 m) above finished grade; typical 56 in (1.42 m)',
        url='https://www.pge.com/assets/pge/docs/account/service-requests/greenbook-manual-full.pdf',
        usedFor='meter socket centerline at y = 1.435 m above sidewalk grade',
    ),
    dict(
        id='euserc-301-302a-enclosure',
        value='surface-mounted ring-type NEMA 3R meter-main enclosure ~14 in wide x 21 in tall x 5 in deep, ANSI 61 utility grey powder-coated galvanized steel',
        url='https://www.euserc.com/',
        usedFor='enclosure 0.360 x 0.540 x 0.130 m, split utility/breaker covers, EUSERC sealing ring',
    ),
    dict(
        id='ansi-c12-10-form-2s',
        value='ANSI Form 2S S-base circular watt-hour meter diameter 6.95 in (176.5 mm), depth ~4.5 in (114 mm)',
        url='https://www.nema.org/standards/view/american-national-standard-for-physical-aspects-of-watt-hour-meters-safety-standard',
        usedFor='meter base r = 0.088 m, dome r = 0.084 m, sealing ring r = 0.093 m',
    ),
    dict(
        id='asme-b36-10-rmc-conduit',
        value='1-1/2 in RMC OD 1.900 in (48.3 mm); 1-1/4 in RMC OD 1.660 in (42.2 mm); 1 in RMC OD 1.315 in (33.4 mm)',
        url='https://www.engineeringtoolbox.com/asme-steel-pipes-sizes-d_42.html',
        usedFor='service riser r = 0.024 m, upper feeder r = 0.021 m, load conduit r = 0.017 m',
    ),
]

# Paint material definitions (linear weathering params evaluated in numpy)
P = dict
PAINTS = {
    'ansi61':        P(c='#797f81', r=0.58, m=0.16, mottle=0.22, fade=0.30, streak=0.52, grime=0.28, wear=0.45, wear_col='#b8bcbe', wear_metal=0.72, rust=0.12, bump=0.012),
    'ansi61_dark':   P(c='#595e61', r=0.64, m=0.22, mottle=0.20, fade=0.18, streak=0.42, grime=0.40, wear=0.35, wear_col='#9ca0a2', wear_metal=0.65, rust=0.14, bump=0.014),
    'seam_dark':     P(c='#1d2022', r=0.86, m=0.10, mottle=0.08, grime=0.45, bump=0.002),
    'galv_pipe':     P(c='#9ea3a0', r=0.44, m=0.72, mottle=0.26, fade=0.10, streak=0.46, grime=0.72, wear=0.28, wear_col='#c8ccca', wear_metal=0.86, rust=0.11, bump=0.018),
    'galv_cast':     P(c='#898f91', r=0.56, m=0.58, mottle=0.24, fade=0.12, streak=0.38, grime=0.55, wear=0.42, wear_col='#bcc0c0', wear_metal=0.80, rust=0.12, bump=0.024),
    'stainless':     P(c='#bec2c4', r=0.26, m=0.90, mottle=0.10, streak=0.20, wear=0.20, wear_col='#d8dcde', wear_metal=0.94, rust=0.03, bump=0.005),
    'steel_hw':      P(c='#747a7d', r=0.46, m=0.74, mottle=0.16, grime=0.40, wear=0.30, wear_col='#afb4b6', wear_metal=0.85, rust=0.26, bump=0.014),
    'rubber_black':  P(c='#1b1d1f', r=0.80, m=0.02, mottle=0.10, fade=0.26, grime=0.35, bump=0.007),
    'phenolic':      P(c='#232528', r=0.46, m=0.04, mottle=0.10, fade=0.20, grime=0.24, bump=0.006),
    'brass_seal':    P(c='#ba9440', r=0.38, m=0.84, mottle=0.16, grime=0.28, wear=0.24, wear_col='#d8b664', wear_metal=0.92, bump=0.006),
    'copper_wire':   P(c='#9c5938', r=0.44, m=0.80, mottle=0.22, grime=0.62, wear=0.24, wear_col='#c87c54', wear_metal=0.90, bump=0.010),
    'meter_barrel':  P(c='#424b50', r=0.16, m=0.10, mottle=0.08, dust=0.32, bump=0.004),
    'meter_face':    P(c='#cfd2cc', r=0.12, m=0.06, mottle=0.03, dust=0.14, bump=0.001),
    'caution_decal': P(c='#d6a92a', r=0.40, m=0.02, mottle=0.08, fade=0.20, streak=0.22, grime=0.20, bump=0.002),
    'ul_plate':      P(c='#bfc3c2', r=0.34, m=0.64, mottle=0.08, streak=0.18, bump=0.002),
}

# Dedicated high-resolution UV rectangles in the atlas for graphic surfaces
# (u0, v0, u1, v1) in [0, 1]^2
UV_REGIONS = {
    'body':          (0.010, 0.010, 0.545, 0.990),
    'meter_face':    (0.565, 0.535, 0.990, 0.990),  # ~218 x 233 px in 512 atlas!
    'caution_decal': (0.565, 0.255, 0.990, 0.510),  # ~218 x 130 px in 512 atlas!
    'ul_plate':      (0.565, 0.015, 0.990, 0.230),  # ~218 x 110 px in 512 atlas!
}


# ============================================================================ mesh builder

class Mesh:
    """Collector of vertices, faces and per-face paint tags in glTF Y-up space."""

    def __init__(self):
        self.v = []
        self.f = []
        self.p = []

    def vert(self, pt):
        i = len(self.v)
        self.v.append(Vector(pt))
        return i

    def face(self, idx, paint):
        if len(idx) >= 3 and len(set(idx)) == len(idx):
            self.f.append(tuple(idx))
            self.p.append(paint)

    def mark(self):
        return len(self.v), len(self.f)

    def apply(self, mk, mat):
        for i in range(mk[0], len(self.v)):
            self.v[i] = mat @ self.v[i]

    def place(self, mk, at=(0, 0, 0), axis=None, q=None):
        rot = q
        if axis is not None:
            d = Vector(axis).normalized()
            u = Vector((0, 1, 0))
            if d.dot(u) < -0.99999:
                rot = Quaternion((1, 0, 0), math.pi)
            else:
                rot = u.rotation_difference(d)
        mat = Matrix.Translation(at) @ (rot.to_matrix().to_4x4() if rot else Matrix.Identity(4))
        self.apply(mk, mat)

    def newell(self, idx):
        n = Vector((0, 0, 0))
        k = len(idx)
        for i in range(k):
            a, b = self.v[idx[i]], self.v[idx[(i + 1) % k]]
            n.x += (a.y - b.y) * (a.z + b.z)
            n.y += (a.z - b.z) * (a.x + b.x)
            n.z += (a.x - b.x) * (a.y + b.y)
        return n

    def centroid(self, idx):
        s = Vector((0, 0, 0))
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


def _bridge(m, rings, centres, paint):
    f0 = len(m.f)
    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        n = len(a)
        for i in range(n):
            j = (i + 1) % n
            q = [a[i], a[j], b[j], b[i]]
            seen = []
            for idx in q:
                if idx not in seen:
                    seen.append(idx)
            if len(seen) >= 3:
                m.face(seen, paint)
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


def front_plaque(m, x0, x1, y0, y1, z_front, z_back, paint, border_paint='ansi61_dark'):
    """Thin rectangular plaque mounted on the front face (-Z), with crisp dark edge rim
    and a single clean front quad tagged with `paint` so dedicated UV projection maps 1:1."""
    # Back/side thin frame
    box(m, (x0, y0, z_front + 0.0005), (x1, y1, z_back), border_paint)
    # Front face facing -Z
    v0 = m.vert((x1, y0, z_front))
    v1 = m.vert((x0, y0, z_front))
    v2 = m.vert((x0, y1, z_front))
    v3 = m.vert((x1, y1, z_front))
    m.face([v0, v1, v2, v3], paint)
    m.orient_cap(len(m.f) - 1, (0, 0, -1))


def chamfer_box(m, mn, mx, bevel, paint):
    x0, y0, z0 = mn
    x1, y1, z1 = mx
    b = min(bevel, (x1 - x0) * 0.25, (y1 - y0) * 0.25, (z1 - z0) * 0.25)
    if b <= 1e-5:
        return box(m, mn, mx, paint)
    rings = []
    centres = []
    cx, cy = (x0 + x1) * 0.5, (y0 + y1) * 0.5
    layers = [(z0, b), (z0 + b, 0.0), (z1 - b, 0.0), (z1, b)]
    for z, inset in layers:
        xi0, xi1 = x0 + inset, x1 - inset
        yi0, yi1 = y0 + inset, y1 - inset
        c_b = b * 0.7 if inset == 0.0 else b * 0.45
        pts = [
            (xi0 + c_b, yi0), (xi1 - c_b, yi0),
            (xi1, yi0 + c_b), (xi1, yi1 - c_b),
            (xi1 - c_b, yi1), (xi0 + c_b, yi1),
            (xi0, yi1 - c_b), (xi0, yi0 + c_b),
        ]
        rings.append([m.vert((px, py, z)) for (px, py) in pts])
        centres.append((cx, cy, z))
    _bridge(m, rings, centres, paint)
    m.face(list(rings[0]), paint)
    m.orient_cap(len(m.f) - 1, (0, 0, -1))
    m.face(list(rings[-1]), paint)
    m.orient_cap(len(m.f) - 1, (0, 0, 1))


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


def sweep(m, pts, radii, sides, paint, caps=True):
    pts = [Vector(p) for p in pts]
    n = len(pts)
    rad = lambda i: radii[min(i, len(radii) - 1)]

    def tan(i):
        return (pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized()

    t0 = tan(0)
    ref = Vector((0, 1, 0)) if abs(t0.y) < 0.9 else Vector((1, 0, 0))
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
            a = TAU * j / sides
            d = nrm * math.cos(a) + b * math.sin(a)
            ring.append(m.vert(pts[i] + d * rad(i)))
        rings.append(ring)
        centres.append(tuple(pts[i]))
    _bridge(m, rings, centres, paint)
    if caps:
        m.face(list(rings[0]), paint)
        m.orient_cap(len(m.f) - 1, -tan(0))
        m.face(list(rings[n - 1]), paint)
        m.orient_cap(len(m.f) - 1, tan(n - 1))


def hexbolt(m, at, radius, length, paint, axis=(0, 0, -1)):
    lathe(m, [(radius * 1.45, 0.0), (radius * 1.45, length * 0.28)], 8, paint, at=at, axis=axis)
    lathe(m, [(radius, length * 0.28), (radius, length)], 6, paint, at=at, axis=axis)


def pipe_strap(m, x, y, z_pipe, r_pipe, paint='galv_cast'):
    """Heavy one-hole galvanized RMC pipe strap wrapping a vertical conduit and bolted flush to z=0."""
    h = 0.022
    t = 0.0045
    r_out = r_pipe + t
    # Mounting tab flush on wall (+X side)
    box(m, (x + r_out - 0.002, y - h / 2, -0.006), (x + r_out + 0.026, y + h / 2, 0.005), paint)
    hexbolt(m, (x + r_out + 0.015, y, -0.006), 0.0065, 0.008, 'steel_hw', axis=(0, 0, -1))
    # Heel flange resting flush against wall (-X side)
    box(m, (x - r_out - 0.014, y - h / 2, -0.006), (x - r_out + 0.002, y + h / 2, 0.005), paint)
    n_arc = 10
    outer_pts = [(x - r_out, 0.002)]
    inner_pts = [(x - r_pipe, 0.002)]
    for i in range(n_arc + 1):
        a = math.pi - math.pi * i / n_arc
        outer_pts.append((x + math.cos(a) * r_out, z_pipe - math.sin(a) * r_out))
        inner_pts.append((x + math.cos(a) * r_pipe, z_pipe - math.sin(a) * r_pipe))
    outer_pts.append((x + r_out, 0.002))
    inner_pts.append((x + r_pipe, 0.002))
    y0, y1 = y - h / 2, y + h / 2
    for i in range(len(outer_pts) - 1):
        ox0, oz0 = outer_pts[i]
        ox1, oz1 = outer_pts[i + 1]
        ix0, iz0 = inner_pts[i]
        ix1, iz1 = inner_pts[i + 1]
        vo0b, vo1b = m.vert((ox0, y0, oz0)), m.vert((ox1, y0, oz1))
        vo0t, vo1t = m.vert((ox0, y1, oz0)), m.vert((ox1, y1, oz1))
        vi0b, vi1b = m.vert((ix0, y0, iz0)), m.vert((ix1, y0, iz1))
        vi0t, vi1t = m.vert((ix0, y1, iz0)), m.vert((ix1, y1, iz1))
        m.face([vo0b, vo1b, vo1t, vo0t], paint)
        m.face([vo0t, vo1t, vi1t, vi0t], paint)
        m.face([vi0b, vi1b, vo1b, vo0b], paint)


def lb_conduit_body(m, x, y, z_pipe, r_pipe, going_up=True):
    """Cast-aluminum Type LB 90-deg conduit body with removable oval cover plate & screws."""
    bw = r_pipe * 1.48
    bh = r_pipe * 3.1
    z_front = z_pipe - r_pipe * 1.38
    z_back = z_pipe + r_pipe * 0.95
    chamfer_box(m, (x - bw, y - bh, z_front), (x + bw, y + bh, z_back), 0.008, 'galv_cast')
    hy = y + bh if going_up else y - bh
    dir_y = 1.0 if going_up else -1.0
    lathe(m, [(r_pipe * 1.35, 0.0), (r_pipe * 1.35, 0.016), (r_pipe * 1.18, 0.022)], 12, 'galv_cast',
          at=(x, hy, z_pipe), axis=(0, dir_y, 0))
    lathe(m, [(r_pipe * 1.30, 0.0), (r_pipe * 1.16, abs(z_back) + 0.012)], 12, 'galv_cast',
          at=(x, y, z_back - 0.005), axis=(0, 0, 1))
    lathe(m, [(r_pipe * 1.95, 0.0), (r_pipe * 1.80, 0.010)], 14, 'rubber_black',
          at=(x, y, 0.006), axis=(0, 0, -1))
    chamfer_box(m, (x - bw * 0.86, y - bh * 0.84, z_front - 0.004), (x + bw * 0.86, y + bh * 0.84, z_front + 0.001),
                0.002, 'rubber_black')
    chamfer_box(m, (x - bw * 0.82, y - bh * 0.80, z_front - 0.010), (x + bw * 0.82, y + bh * 0.80, z_front - 0.003),
                0.004, 'galv_cast')
    for sy in (-1, 1):
        lathe(m, [(0.0045, 0.0), (0.0045, 0.004), (0.0, 0.005)], 6, 'stainless',
              at=(x, y + sy * bh * 0.60, z_front - 0.010), axis=(0, 0, -1))


def build_wall_meter(m):
    """Assemble the complete PG&E EUSERC surface-mounted electric utility meter.
    Note: front faces -Z, so looking at the meter from the sidewalk, viewer LEFT is +X
    and viewer RIGHT is -X."""
    W = 0.180  # 360 mm wide
    Y0, Y1 = 1.060, 1.600
    Z_WALL = 0.006
    Z_BOX = -0.126

    # 1. Rear mounting backplate & 4 corner wall-mounting ears bolted flush to wall
    box(m, (-W - 0.002, Y0, -0.005), (W + 0.002, Y1, Z_WALL), 'ansi61_dark')
    for sx in (-1, 1):
        ex = sx * (W - 0.032)
        for ey_a, ey_b, by in ((Y1 - 0.002, Y1 + 0.028, Y1 + 0.015), (Y0 - 0.028, Y0 + 0.002, Y0 - 0.015)):
            box(m, (ex - 0.018, ey_a, -0.006), (ex + 0.018, ey_b, Z_WALL), 'ansi61_dark')
            hexbolt(m, (ex, by, -0.006), 0.0065, 0.008, 'steel_hw', axis=(0, 0, -1))

    # 2. Main NEMA 3R sheet-steel cabinet body
    chamfer_box(m, (-W, Y0, Z_BOX), (W, Y1, -0.004), 0.005, 'ansi61')

    # 3. Sloped rain-shedding top hood (NEMA 3R folded drip cap)
    hx0, hx1 = -W - 0.006, W + 0.006
    hy_back = Y1 + 0.022
    hy_front = Y1 + 0.006
    hz_front = Z_BOX - 0.018
    v_fl_t = m.vert((hx0, hy_front, hz_front))
    v_fr_t = m.vert((hx1, hy_front, hz_front))
    v_bl_t = m.vert((hx0, hy_back, Z_WALL))
    v_br_t = m.vert((hx1, hy_back, Z_WALL))
    v_fl_b = m.vert((hx0, hy_front - 0.016, hz_front))
    v_fr_b = m.vert((hx1, hy_front - 0.016, hz_front))
    v_bl_b = m.vert((hx0, Y1 - 0.004, Z_WALL))
    v_br_b = m.vert((hx1, Y1 - 0.004, Z_WALL))
    f0 = len(m.f)
    m.face([v_fl_t, v_fr_t, v_br_t, v_bl_t], 'ansi61')
    m.face([v_fl_b, v_bl_b, v_br_b, v_fr_b], 'ansi61_dark')
    m.face([v_fl_b, v_fr_b, v_fr_t, v_fl_t], 'ansi61')
    m.face([v_bl_t, v_br_t, v_br_b, v_bl_b], 'ansi61_dark')
    m.face([v_bl_b, v_fl_b, v_fl_t, v_bl_t], 'ansi61')
    m.face([v_fr_b, v_br_b, v_br_t, v_fr_t], 'ansi61')
    m.orient_from(f0, (0.0, Y1 + 0.004, Z_BOX * 0.5))

    # 4. Recessed dark shadow seams
    box(m, (-W + 0.005, Y0 + 0.006, Z_BOX - 0.004), (W - 0.005, Y1 - 0.004, Z_BOX + 0.002), 'seam_dark')

    # 5. Upper utility-sealed meter cover panel
    Z_COV = Z_BOX - 0.011
    chamfer_box(m, (-W + 0.006, 1.278, Z_COV), (W - 0.006, 1.590, Z_BOX - 0.002), 0.003, 'ansi61')
    for sx in (-1, 1):
        for sy in (1.294, 1.574):
            lathe(m, [(0.0045, 0.0), (0.0045, 0.0035), (0.0, 0.0045)], 6, 'steel_hw',
                  at=(sx * (W - 0.022), sy, Z_COV), axis=(0, 0, -1))
    box(m, (-0.012, 1.270, Z_COV - 0.010), (0.012, 1.284, Z_COV + 0.001), 'steel_hw')

    # 6. Lower customer main-breaker hinged door (hinged on viewer LEFT = +X, latch on viewer RIGHT = -X)
    chamfer_box(m, (-W + 0.008, 1.070, Z_COV - 0.002), (W - 0.008, 1.266, Z_BOX - 0.002), 0.003, 'ansi61')
    for hy in (1.095, 1.155, 1.215):
        lathe(m, [(0.006, 0.0), (0.006, 0.032)], 8, 'ansi61_dark',
              at=(W - 0.004, hy, Z_COV + 0.002), axis=(0, 1, 0))
    # Right side (viewer right = -X) stamped latch pull & padlock hasp
    box(m, (-W + 0.012, 1.145, Z_COV - 0.014), (-W + 0.026, 1.192, Z_COV - 0.001), 'steel_hw')
    box(m, (-W + 0.016, 1.156, Z_COV - 0.024), (-W + 0.022, 1.181, Z_COV - 0.012), 'steel_hw')

    # Caution warning decal (viewer left: x in [-0.015, +0.135]) & UL plate (viewer right: x in [-0.128, -0.042])
    front_plaque(m, -0.015, 0.135, 1.122, 1.218, Z_COV - 0.0036, Z_COV - 0.0018, 'caution_decal', 'seam_dark')
    front_plaque(m, -0.128, -0.042, 1.128, 1.198, Z_COV - 0.0034, Z_COV - 0.0018, 'ul_plate', 'seam_dark')

    # 7. Stamped cooling louvre fins on the lower side wall (-X = viewer right)
    for k in range(4):
        ly = 1.105 + k * 0.028
        box(m, (-W - 0.007, ly, -0.095), (-W + 0.002, ly + 0.014, -0.032), 'ansi61_dark',
            q=Quaternion((0, 0, 1), math.radians(18)))

    # 8. ANSI Form 2S Glass-Domed SmartMeter & EUSERC Sealing Ring (36-sided smooth cylinder)
    MY = 1.435
    lathe(m, [(0.104, 0.0), (0.102, 0.009), (0.095, 0.012)], 36, 'ansi61',
          at=(0.0, MY, Z_COV + 0.001), axis=(0, 0, -1), caps=(False, True))
    Z_RING = Z_COV - 0.010
    lathe(m, [(0.094, 0.0), (0.096, 0.005), (0.096, 0.016), (0.092, 0.020), (0.087, 0.020)], 36, 'stainless',
          at=(0.0, MY, Z_RING), axis=(0, 0, -1), caps=(False, False))
    # Bottom locking lug & brass PG&E tamper seal barrel lock
    box(m, (-0.016, MY - 0.108, Z_RING - 0.018), (0.016, MY - 0.088, Z_RING - 0.002), 'stainless')
    lathe(m, [(0.008, 0.0), (0.008, 0.024)], 10, 'brass_seal',
          at=(0.0, MY - 0.106, Z_RING - 0.011), axis=(1, 0, 0))
    box(m, (-0.024, MY - 0.126, Z_RING - 0.014), (-0.008, MY - 0.106, Z_RING - 0.009), 'brass_seal')

    # Black phenolic base collar & gasket
    Z_BASE = Z_RING - 0.017
    lathe(m, [(0.088, 0.0), (0.088, 0.014), (0.085, 0.017)], 36, 'phenolic',
          at=(0.0, MY, Z_BASE), axis=(0, 0, -1), caps=(False, True))

    # Stepped polycarbonate dome barrel + chamfered rim
    Z_DOME0 = Z_BASE - 0.015
    Z_DOME_FACE = Z_DOME0 - 0.048
    lathe(
        m,
        [
            (0.0855, 0.0),
            (0.0850, 0.026),
            (0.0825, 0.032),
            (0.0820, 0.046),
            (0.0790, 0.052),
            (0.0755, 0.052),
            (0.0745, 0.047),
        ],
        36,
        'meter_barrel',
        at=(0.0, MY, Z_DOME0),
        axis=(0, 0, -1),
        caps=(False, False),
    )
    # Recessed high-gloss front dial face (dedicated ~220x220 UV projection!)
    lathe(
        m,
        [(0.0750, 0.0), (0.0680, 0.0020), (0.0420, 0.0036), (0.0, 0.0042)],
        36,
        'meter_face',
        at=(0.0, MY, Z_DOME_FACE),
        axis=(0, 0, -1),
        caps=(False, False),
    )
    # 3D ANSI C12.18 magnetic optical port (viewer bottom-right = -X) & demand-reset pin (viewer bottom-left = +X)
    lathe(m, [(0.0115, 0.0), (0.0115, 0.0062), (0.0080, 0.0062), (0.0080, 0.0038), (0.0, 0.0038)], 14, 'phenolic',
          at=(-0.032, MY - 0.036, Z_DOME_FACE - 0.0018), axis=(0, 0, -1), caps=(False, False))
    lathe(m, [(0.0055, 0.0), (0.0050, 0.0075), (0.0, 0.0085)], 10, 'stainless',
          at=(0.036, MY - 0.034, Z_DOME_FACE - 0.0022), axis=(0, 0, -1), caps=(False, False))

    # 9. Primary 1-1/2 in Underground Service Lateral Riser (viewer left = +0.092 m, continuous to y = -0.18 m)
    RX = 0.092
    RZ = -0.046
    R_RISER = 0.024
    lathe(m, [(0.034, 0.0), (0.034, 0.014), (0.030, 0.018)], 6, 'galv_cast',
          at=(RX, Y0, RZ), axis=(0, -1, 0))
    lathe(m, [(0.029, 0.016), (0.029, 0.034), (0.025, 0.038)], 14, 'galv_cast',
          at=(RX, Y0, RZ), axis=(0, -1, 0))
    lathe(m, [(R_RISER, -0.180), (R_RISER, Y0 - 0.030)], 14, 'galv_pipe',
          at=(RX, 0.0, RZ), caps=(True, False))
    lathe(m, [(R_RISER + 0.0045, 0.56), (R_RISER + 0.0045, 0.61)], 14, 'galv_cast',
          at=(RX, 0.0, RZ))
    # Sidewalk base sleeve escutcheon collar at y = 0.0
    lathe(m, [(0.042, -0.015), (0.042, 0.012), (0.034, 0.026), (R_RISER + 0.002, 0.028)], 16, 'galv_cast',
          at=(RX, 0.0, RZ), caps=(False, True))
    pipe_strap(m, RX, 0.34, RZ, R_RISER, 'galv_cast')
    pipe_strap(m, RX, 0.78, RZ, R_RISER, 'galv_cast')

    # Bare #6 AWG copper ground wire + brass bonding clamp beside riser (viewer far-left = +0.140 m)
    GX = 0.140
    GZ = -0.012
    sweep(
        m,
        [(GX - 0.012, Y0, -0.026), (GX, Y0 - 0.04, GZ), (GX, 0.55, GZ), (GX, 0.22, GZ), (GX, -0.16, GZ)],
        [0.0045],
        6,
        'copper_wire',
    )
    box(m, (GX - 0.009, 0.205, GZ - 0.008), (GX + 0.009, 0.235, 0.005), 'brass_seal')
    box(m, (GX - 0.008, 0.680, GZ - 0.007), (GX + 0.008, 0.696, 0.005), 'steel_hw')

    # 10. Secondary 1 in Load Feeder Conduit + Cast-Aluminum Type LB Body entering wall (viewer right = -0.095 m)
    LX = -0.095
    LZ = -0.046
    R_LOAD = 0.017
    lathe(m, [(0.026, 0.0), (0.026, 0.012), (0.022, 0.028)], 12, 'galv_cast',
          at=(LX, Y0, LZ), axis=(0, -1, 0))
    lathe(m, [(R_LOAD, 0.875), (R_LOAD, Y0 - 0.020)], 12, 'galv_pipe',
          at=(LX, 0.0, LZ), caps=(False, False))
    lb_conduit_body(m, LX, 0.835, LZ, R_LOAD, going_up=True)

    # 11. Upper 1-1/4 in Weatherproof Service Conduit + Top Myers Hub + Upper Type LB entering wall
    UX = 0.092
    UZ = -0.046
    R_UP = 0.021
    lathe(m, [(0.036, 0.0), (0.036, 0.012), (0.031, 0.018), (0.031, 0.036), (0.026, 0.042)], 12, 'galv_cast',
          at=(UX, Y1 + 0.010, UZ), axis=(0, 1, 0))
    lathe(m, [(R_UP, Y1 + 0.044), (R_UP, 1.835)], 14, 'galv_pipe',
          at=(UX, 0.0, UZ), caps=(False, False))
    pipe_strap(m, UX, 1.745, UZ, R_UP, 'galv_cast')
    lb_conduit_body(m, UX, 1.885, UZ, R_UP, going_up=False)

    # Unused stamped bottom knockout disc
    lathe(m, [(0.020, 0.0), (0.020, 0.002)], 12, 'ansi61_dark',
          at=(0.0, Y0, -0.068), axis=(0, -1, 0))

    return {
        'front': '-Z (sidewalk/street)',
        'wallPlaneZ': 0.0,
        'meterCenterM': [0.0, MY, round(Z_DOME_FACE, 4)],
        'riserBottomY': -0.18,
    }


# ============================================================================ Blender scene, dedicated UV & bake

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 16
    sc.cycles.use_denoising = False


def select_only(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def to_object(m, name):
    """Build a Blender mesh object; glTF (x, y, z) -> Blender (x, -z, y)."""
    me = bpy.data.meshes.new(name)
    verts = [(p.x, -p.z, p.y) for p in m.v]
    me.from_pydata(verts, [], m.f)
    paints = sorted(set(m.p))
    pid = {n: i for i, n in enumerate(paints)}
    attr = me.attributes.new('paint', 'FLOAT', 'FACE')
    attr.data.foreach_set('value', [float(pid[n]) for n in m.p])
    me.update()
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    if hasattr(me, 'set_sharp_from_angle'):
        me.set_sharp_from_angle(angle=SHARP_ANGLE)
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    return obj, paints


def unwrap_dedicated(obj, paints):
    """Smart-project body geometry into the left atlas half, and assign exact planar
    high-resolution UV rectangles to meter_face, caution_decal, and ul_plate."""
    select_only(obj)
    me = obj.data
    uv_layer = me.uv_layers.new(name='atlas')
    me.uv_layers.active = uv_layer

    # First smart-project EVERYTHING so body islands get packed cleanly
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(58.0), island_margin=0.015, area_weight=0.25)
    bpy.ops.object.mode_set(mode='OBJECT')
    uv_layer = me.uv_layers['atlas']

    # Read per-polygon paint ids
    vals = np.empty(len(me.polygons), dtype=np.float32)
    me.attributes['paint'].data.foreach_get('value', vals)
    face_paints = [paints[int(round(v))] for v in vals]

    # Remap body faces into UV_REGIONS['body'] and planar-project dedicated graphic faces
    bu0, bv0, bu1, bv1 = UV_REGIONS['body']
    mu0, mv0, mu1, mv1 = UV_REGIONS['meter_face']
    cu0, cv0, cu1, cv1 = UV_REGIONS['caution_decal']
    uu0, uv0, uu1, uv1 = UV_REGIONS['ul_plate']

    # Normalize body UV bounding box first
    b_umin, b_vmin, b_umax, b_vmax = 1e9, 1e9, -1e9, -1e9
    for poly, pname in zip(me.polygons, face_paints):
        if pname in ('meter_face', 'caution_decal', 'ul_plate'):
            continue
        for li in poly.loop_indices:
            uv = uv_layer.data[li].uv
            b_umin = min(b_umin, uv.x)
            b_umax = max(b_umax, uv.x)
            b_vmin = min(b_vmin, uv.y)
            b_vmax = max(b_vmax, uv.y)
    bw = max(b_umax - b_umin, 1e-6)
    bh = max(b_vmax - b_vmin, 1e-6)

    MY = 1.435
    for poly, pname in zip(me.polygons, face_paints):
        if pname == 'meter_face':
            # Planar front projection: viewer left->right is glTF +X -> -X (so u increases with -x)
            for li in poly.loop_indices:
                v = me.vertices[me.loops[li].vertex_index].co  # Blender (x, -z_gltf, y_gltf)
                sx = -v.x  # viewer right (+sx) = -x
                sy = v.z - MY
                u = mu0 + (mu1 - mu0) * ((sx / 0.076) * 0.48 + 0.50)
                vv = mv0 + (mv1 - mv0) * ((sy / 0.076) * 0.48 + 0.50)
                uv_layer.data[li].uv = (u, vv)
        elif pname == 'caution_decal':
            # Bounds in glTF: x in [-0.015, +0.135] (viewer left=+0.135 -> right=-0.015), y in [1.122, 1.218]
            for li in poly.loop_indices:
                v = me.vertices[me.loops[li].vertex_index].co
                tu = (0.135 - v.x) / 0.150
                tv = (v.z - 1.122) / 0.096
                u = cu0 + (cu1 - cu0) * (0.02 + 0.96 * tu)
                vv = cv0 + (cv1 - cv0) * (0.02 + 0.96 * tv)
                uv_layer.data[li].uv = (u, vv)
        elif pname == 'ul_plate':
            # Bounds in glTF: x in [-0.128, -0.042] (viewer left=-0.042 -> right=-0.128), y in [1.128, 1.198]
            for li in poly.loop_indices:
                v = me.vertices[me.loops[li].vertex_index].co
                tu = (-0.042 - v.x) / 0.086
                tv = (v.z - 1.128) / 0.070
                u = uu0 + (uu1 - uu0) * (0.02 + 0.96 * tu)
                vv = uv0 + (uv1 - uv0) * (0.02 + 0.96 * tv)
                uv_layer.data[li].uv = (u, vv)
        else:
            for li in poly.loop_indices:
                uv = uv_layer.data[li].uv
                u = bu0 + (bu1 - bu0) * ((uv.x - b_umin) / bw)
                vv = bv0 + (bv1 - bv0) * ((uv.y - b_vmin) / bh)
                uv_layer.data[li].uv = (u, vv)


def bake_channels(obj, res):
    """Cycles bake of paint id, glTF object pos, glTF normal, AO (against wall + ground), and edge mask."""
    sc = bpy.context.scene
    me = obj.data
    occluders = []
    for oname, pts in (
        ('_ground', [(-3.0, -3.0, 0.0), (3.0, -3.0, 0.0), (3.0, 3.0, 0.0), (-3.0, 3.0, 0.0)]),
        ('_wall', [(-2.5, -0.001, -0.5), (2.5, -0.001, -0.5), (2.5, -0.001, 3.5), (-2.5, -0.001, 3.5)]),
    ):
        gm = bpy.data.meshes.new(oname)
        gm.from_pydata(pts, [], [[0, 1, 2, 3]])
        go = bpy.data.objects.new(oname, gm)
        sc.collection.objects.link(go)
        occluders.append(go)

    mat = bpy.data.materials.new('_bake')
    nt = mat.node_tree
    N, L = nt.nodes, nt.links
    N.clear()
    out = N.new('ShaderNodeOutputMaterial')
    em = N.new('ShaderNodeEmission')
    L.new(em.outputs[0], out.inputs[0])

    tex = N.new('ShaderNodeTexImage')
    img = bpy.data.images.new('_target', res, res, alpha=False, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    tex.image = img
    N.active = tex

    attr = N.new('ShaderNodeAttribute')
    attr.attribute_name = 'paint'
    div = N.new('ShaderNodeMath')
    div.operation = 'DIVIDE'
    div.inputs[1].default_value = 64.0
    L.new(attr.outputs['Fac'], div.inputs[0])

    geom = N.new('ShaderNodeNewGeometry')
    p_add = N.new('ShaderNodeVectorMath')
    p_add.operation = 'ADD'
    p_add.inputs[1].default_value = (2.0, 2.0, 2.0)
    p_mul = N.new('ShaderNodeVectorMath')
    p_mul.operation = 'SCALE'
    p_mul.inputs['Scale'].default_value = 1.0 / 6.0
    L.new(geom.outputs['Position'], p_add.inputs[0])
    L.new(p_add.outputs['Vector'], p_mul.inputs[0])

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
    ao.inputs['Distance'].default_value = 0.28

    bev = N.new('ShaderNodeBevel')
    bev.samples = 8
    bev.inputs['Radius'].default_value = 0.010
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
    sc.render.bake.use_clear = True

    def run(socket, samples):
        sc.cycles.samples = samples
        for lk in list(em.inputs[0].links):
            L.remove(lk)
        L.new(socket, em.inputs[0])
        bpy.ops.object.bake(type='EMIT')
        buf = np.empty(res * res * 4, dtype=np.float32)
        img.pixels.foreach_get(buf)
        return buf.reshape(res, res, 4)[:, :, :3].copy()

    got = {
        'cov': run(cov.outputs[0], 1)[:, :, 0],
        'id': run(div.outputs[0], 1)[:, :, 0],
        'pos': run(p_mul.outputs['Vector'], 1),
        'nrm': run(n_add.outputs['Vector'], 1),
        'ao': run(ao.outputs['AO'], 24)[:, :, 0],
        'edge': run(sub.outputs[0], 8)[:, :, 0],
    }

    for go in occluders:
        bpy.data.objects.remove(go, do_unlink=True)
    bpy.data.images.remove(img)
    bpy.data.materials.remove(mat)

    Pb = got['pos'] * 6.0 - 2.0
    P = np.stack([Pb[..., 0], Pb[..., 2], -Pb[..., 1]], axis=-1)
    Nb = got['nrm'] * 2.0 - 1.0
    Nn = np.stack([Nb[..., 0], Nb[..., 2], -Nb[..., 1]], axis=-1)
    nlen = np.linalg.norm(Nn, axis=-1, keepdims=True)
    Nn = np.where(nlen > 1e-6, Nn / np.maximum(nlen, 1e-6), np.array([0.0, 1.0, 0.0]))
    pid = np.rint(got['id'] * 64.0).astype(np.int64)
    cover = got['cov'] > 0.5
    return cover, pid, P, Nn, np.clip(got['ao'], 0.0, 1.0), np.clip(got['edge'], 0.0, 1.0)


# ============================================================================ weathering & graphic overlays

def lin_hex(h):
    h = h.lstrip('#')
    rgb = np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], dtype=np.float64)
    return np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)


def srgb_encode(x):
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1.0 / 2.4) - 0.055)


def _hash(ix, iy, iz, seed):
    h = (
        (ix.astype(np.uint64) * np.uint64(0x9E3779B1))
        ^ (iy.astype(np.uint64) * np.uint64(0x85EBCA77))
        ^ (iz.astype(np.uint64) * np.uint64(0xC2B2AE3D))
        ^ np.uint64(seed)
    )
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
                w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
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


def draw_seven_seg_digit(mask, x, y, x0, y0, w, h, digit):
    """Rasterize a crisp 7-segment LCD digit where +x goes LEFT -> RIGHT."""
    segs = {
        0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg',
        5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg',
    }[digit]
    t = w * 0.20
    xm = x0 + w
    ym = y0 + h
    ymid = y0 + h * 0.5
    pad = t * 0.35
    if 'a' in segs:
        mask |= (x >= x0 + pad) & (x <= xm - pad) & (y >= ym - t) & (y <= ym)
    if 'd' in segs:
        mask |= (x >= x0 + pad) & (x <= xm - pad) & (y >= y0) & (y <= y0 + t)
    if 'g' in segs:
        mask |= (x >= x0 + pad) & (x <= xm - pad) & (y >= ymid - t * 0.5) & (y <= ymid + t * 0.5)
    if 'f' in segs:
        mask |= (x >= x0) & (x <= x0 + t) & (y >= ymid + pad * 0.25) & (y <= ym - pad)
    if 'e' in segs:
        mask |= (x >= x0) & (x <= x0 + t) & (y >= y0 + pad) & (y <= ymid - pad * 0.25)
    if 'b' in segs:
        mask |= (x >= xm - t) & (x <= xm) & (y >= ymid + pad * 0.25) & (y <= ym - pad)
    if 'c' in segs:
        mask |= (x >= xm - t) & (x <= xm) & (y >= y0 + pad) & (y <= ymid - pad * 0.25)


FONT_5X7 = {
    'A': ('01110', '10001', '10001', '11111', '10001', '10001', '10001'),
    'C': ('01110', '10001', '10000', '10000', '10000', '10001', '01110'),
    'E': ('11111', '10000', '10000', '11110', '10000', '10000', '11111'),
    'G': ('01110', '10001', '10000', '10111', '10001', '10001', '01110'),
    'H': ('10001', '10001', '10001', '11111', '10001', '10001', '10001'),
    'I': ('01110', '00100', '00100', '00100', '00100', '00100', '01110'),
    'K': ('10001', '10010', '10100', '11000', '10100', '10010', '10001'),
    'L': ('10000', '10000', '10000', '10000', '10000', '10000', '11111'),
    'M': ('10001', '11011', '10101', '10101', '10001', '10001', '10001'),
    'N': ('10001', '11001', '10101', '10011', '10001', '10001', '10001'),
    'O': ('01110', '10001', '10001', '10001', '10001', '10001', '01110'),
    'R': ('11110', '10001', '10001', '11110', '10100', '10010', '10001'),
    'S': ('01111', '10000', '10000', '01110', '00001', '00001', '11110'),
    'T': ('11111', '00100', '00100', '00100', '00100', '00100', '00100'),
    'U': ('10001', '10001', '10001', '10001', '10001', '10001', '01110'),
    'V': ('10001', '10001', '10001', '10001', '10001', '01010', '00100'),
    'W': ('10001', '10001', '10001', '10101', '10101', '11011', '10001'),
    '0': ('01110', '10001', '10011', '10101', '11001', '10001', '01110'),
    '2': ('01110', '10001', '00001', '00110', '01000', '10000', '11111'),
    '4': ('00010', '00110', '01010', '10010', '11111', '00010', '00010'),
    ' ': ('00000', '00000', '00000', '00000', '00000', '00000', '00000'),
}


def draw_text(mask, x, y, x0, y0, char_w, char_h, text, spacing=1.28):
    """Rasterize crisp 5x7 uppercase text onto boolean mask (left->right in +x, bottom->top in +y)."""
    step = char_w * spacing
    for ci, ch in enumerate(text):
        glyph = FONT_5X7.get(ch)
        if not glyph:
            continue
        gx = x0 + ci * step
        in_ch = (x >= gx) & (x < gx + char_w) & (y >= y0) & (y < y0 + char_h)
        if not in_ch.any():
            continue
        col_i = np.clip(((x[in_ch] - gx) / char_w * 5.0).astype(np.int64), 0, 4)
        row_i = np.clip(((1.0 - (y[in_ch] - y0) / char_h) * 7.0).astype(np.int64), 0, 6)
        hit = np.zeros(in_ch.sum(), dtype=bool)
        for r in range(7):
            row_str = glyph[r]
            for c_i in range(5):
                if row_str[c_i] == '1':
                    hit |= (row_i == r) & (col_i == c_i)
        mask[in_ch] |= hit


def paint_meter_face_details(col, rough, metal, height, mask, P, N):
    """Paint razor-sharp ANSI Form 2S SmartMeter dial graphics onto meter_face texels.
    Uses viewer screen coordinates: sx = -P.x (left->right), sy = P.y - MY (bottom->top)."""
    if not mask.any():
        return
    MY = 1.435
    sx = -P[mask, 0]  # +sx is viewer right!
    sy = P[mask, 1] - MY
    r = np.hypot(sx, sy)
    ang = np.arctan2(sy, sx)

    c = col[mask].copy()
    ro = rough[mask].copy()
    mt = metal[mask].copy()
    ht = height[mask].copy()

    # Brushed anodized silver-white faceplate with subtle radial shading
    c[:] = lin_hex('#d6d8d2') * (0.96 + 0.04 * np.cos(sy * 120.0))[:, None]
    # Glass dome interior depth vignette near perimeter
    rim_dark = ss(0.056, 0.074, r)
    c *= (1.0 - 0.65 * rim_dark)[:, None]

    # Outer dark rubber/polycarbonate inner seal band & brushed steel inner trim ring
    outer_ring = r >= 0.068
    c[outer_ring] = lin_hex('#1a1e21')
    ht[outer_ring] -= 0.015

    thin_ring = (r >= 0.0655) & (r < 0.068)
    c[thin_ring] = lin_hex('#a6abae')
    mt[thin_ring] = 0.65

    # Subtle dial perimeter tick marks along upper arc
    tick_band = (r >= 0.059) & (r <= 0.0635) & (sy > 0.018)
    ticks = tick_band & (np.abs(np.sin(ang * 24.0)) > 0.90)
    c[ticks] = lin_hex('#42484c')

    # Top blue-navy utility header plaque ("CL200 240V" style ANSI SmartMeter header)
    header = (sy >= 0.026) & (sy <= 0.049) & (np.abs(sx) <= 0.043) & (r < 0.062)
    c[header] = lin_hex('#1b3e66')
    h_stripe = (sy >= 0.0255) & (sy <= 0.0285) & (np.abs(sx) <= 0.043) & (r < 0.062)
    c[h_stripe] = lin_hex('#dde0da')
    hdr_txt = np.zeros(len(sx), dtype=bool)
    draw_text(hdr_txt, sx, sy, -0.035, 0.0325, 0.0058, 0.0105, 'CL200 240V', spacing=1.22)
    c[hdr_txt & header] = lin_hex('#e6e8e4')

    # Recessed dark LCD bezel window
    lcd_bezel = (sx >= -0.048) & (sx <= 0.048) & (sy >= -0.017) & (sy <= 0.022)
    c[lcd_bezel] = lin_hex('#181c1e')
    ht[lcd_bezel] -= 0.022

    # Inner reflective olive-grey LCD screen with slight top bezel shadow
    lcd_glass = (sx >= -0.044) & (sx <= 0.044) & (sy >= -0.013) & (sy <= 0.0185)
    lcd_tint = lin_hex('#85927c')
    top_sh = 1.0 - 0.22 * ss(0.010, 0.0185, sy[lcd_glass])
    c[lcd_glass] = lcd_tint * top_sh[:, None]

    # Razor-sharp 5-digit seven-segment kWh readout ("04829") reading LEFT -> RIGHT
    seg_mask = np.zeros(len(sx), dtype=bool)
    digits = [0, 4, 8, 2, 9]
    dw, dh, gap = 0.0112, 0.0185, 0.0032
    sx0 = -0.039
    for i, d in enumerate(digits):
        draw_seven_seg_digit(seg_mask, sx, sy, sx0 + i * (dw + gap), -0.0070, dw, dh, d)
    # Small "KWH" label in top-right of LCD
    draw_text(seg_mask, sx, sy, 0.022, 0.0120, 0.0052, 0.0050, 'KWH', spacing=1.20)
    # Tiny load-pulse indicator squares along bottom of LCD
    for i in range(5):
        bx0 = -0.036 + i * 0.014
        seg_mask |= (sx >= bx0) & (sx <= bx0 + 0.0065) & (sy >= -0.0112) & (sy <= -0.0092)
    seg_mask &= lcd_glass
    c[seg_mask] = lin_hex('#151d16')

    # White barcode + serial spec strip below LCD
    spec_band = (sx >= -0.042) & (sx <= 0.018) & (sy >= -0.031) & (sy <= -0.021)
    c[spec_band] = lin_hex('#efeee8')
    bi = np.floor((sx + 0.040) / 0.0014).astype(np.int64)
    bpat = ((bi * 7 + (bi // 3) * 5) % 3) == 0
    bars = spec_band & bpat & (sy >= -0.0295) & (sy <= -0.0225) & (sx >= -0.039) & (sx <= 0.015)
    c[bars] = lin_hex('#17191b')

    # Red/orange utility compliance bar + fine black rating rule below barcode
    tag = (sx >= -0.024) & (sx <= 0.014) & (sy >= -0.042) & (sy <= -0.036)
    c[tag] = lin_hex('#b83826')
    subrule = (sx >= -0.024) & (sx <= 0.014) & (sy >= -0.049) & (sy <= -0.045)
    c[subrule] = lin_hex('#2c3034')

    # Faceplate mounting screw heads (left & right)
    for px in (-0.054, 0.054):
        scr = np.hypot(sx - px, sy - 0.002) < 0.0040
        c[scr] = lin_hex('#44484c')
        mt[scr] = 0.72
        slot = scr & (np.abs(sy - 0.002) < 0.0010)
        c[slot] = lin_hex('#16181a')

    # Glossy glass dome surface sheen
    ro[:] = np.clip(0.09 + 0.14 * rim_dark, 0.08, 0.28)
    glint = np.exp(-(((sx + 0.024) / 0.024) ** 2 + ((sy - 0.030) / 0.018) ** 2)) * 0.085
    c = np.clip(c + glint[:, None], 0.0, 1.0)

    col[mask] = c
    rough[mask] = ro
    metal[mask] = mt
    height[mask] = ht


def paint_caution_decal(col, rough, height, mask, P):
    """Paint razor-sharp yellow/black CAUTION HIGH VOLTAGE decal (viewer left -> right)."""
    if not mask.any():
        return
    u = (0.135 - P[mask, 0]) / 0.150
    v = (P[mask, 1] - 1.122) / 0.096
    c = col[mask].copy()
    ro = rough[mask].copy()
    ht = height[mask].copy()

    yellow = lin_hex('#dfae24')
    black = lin_hex('#16181a')

    c[:] = yellow
    border = (u < 0.045) | (u > 0.955) | (v < 0.065) | (v > 0.935)
    c[border] = black

    # Top black header banner spelling "CAUTION"
    banner = (u >= 0.075) & (u <= 0.925) & (v >= 0.62) & (v <= 0.88)
    c[banner] = black
    hdr = np.zeros(len(u), dtype=bool)
    draw_text(hdr, u, v, 0.16, 0.665, 0.082, 0.165, 'CAUTION', spacing=1.22)
    c[hdr & banner] = yellow

    # Warning triangle on LEFT with bold lightning bolt
    tri_h = 0.54 - 0.15
    tri = (u >= 0.10) & (u <= 0.36) & (v >= 0.15) & (v <= 0.54) & ((v - 0.15) <= tri_h * (1.0 - np.abs(u - 0.23) / 0.13))
    c[tri] = black
    tri_in = (u >= 0.13) & (u <= 0.33) & (v >= 0.19) & (v <= 0.49) & ((v - 0.19) <= 0.30 * (1.0 - np.abs(u - 0.23) / 0.10))
    c[tri_in] = yellow
    bolt_top = tri_in & (v >= 0.33) & (v <= 0.45) & (np.abs((u - 0.225) - (v - 0.39) * 0.22) < 0.015)
    bolt_bot = tri_in & (v >= 0.22) & (v <= 0.35) & (np.abs((u - 0.240) - (v - 0.28) * 0.22) < 0.014)
    c[bolt_top | bolt_bot] = black

    # Crisp warning text on RIGHT ("HIGH" / "VOLTAGE" / "240V")
    body_txt = np.zeros(len(u), dtype=bool)
    draw_text(body_txt, u, v, 0.43, 0.425, 0.062, 0.105, 'HIGH', spacing=1.25)
    draw_text(body_txt, u, v, 0.41, 0.285, 0.058, 0.105, 'VOLTAGE', spacing=1.20)
    draw_text(body_txt, u, v, 0.43, 0.155, 0.055, 0.092, '240V AC', spacing=1.20)
    c[body_txt & ~border] = black

    ro[:] = 0.42
    ht[:] += 0.008
    col[mask] = c
    rough[mask] = ro
    height[mask] = ht


def paint_ul_plate(col, rough, metal, height, mask, P):
    """Paint brushed metallic UL / EUSERC specification nameplate (viewer left -> right)."""
    if not mask.any():
        return
    u = (-0.042 - P[mask, 0]) / 0.086
    v = (P[mask, 1] - 1.128) / 0.070
    c = col[mask].copy()
    ro = rough[mask].copy()
    mt = metal[mask].copy()
    ht = height[mask].copy()

    c[:] = lin_hex('#cacdca')
    border = (u < 0.06) | (u > 0.94) | (v < 0.08) | (v > 0.92)
    c[border] = lin_hex('#26292c')
    top = (u >= 0.09) & (u <= 0.91) & (v >= 0.67) & (v <= 0.86)
    c[top] = lin_hex('#262b30')
    top_txt = np.zeros(len(u), dtype=bool)
    draw_text(top_txt, u, v, 0.17, 0.705, 0.086, 0.125, 'EUSERC', spacing=1.28)
    c[top_txt & top] = lin_hex('#d8dcd8')
    for lv, ue in ((0.54, 0.86), (0.41, 0.78), (0.28, 0.84), (0.16, 0.66)):
        ln = (u >= 0.12) & (u <= ue) & (np.abs(v - lv) < 0.026)
        c[ln] = lin_hex('#32363a')
    ro[:] = 0.36
    mt[:] = 0.68
    ht[:] += 0.006
    col[mask] = c
    rough[mask] = ro
    metal[mask] = mt
    height[mask] = ht


def weather(paints, cover, pid, P, N, ao, edge):
    H, W = pid.shape
    Pf = P.reshape(-1, 3)
    Nf = N.reshape(-1, 3)
    aof = ao.ravel()
    edgef = edge.ravel()
    pidf = pid.ravel()

    seed = zlib.crc32(b'wallMeter-v1-pbr')
    y = Pf[:, 1]
    up = np.clip(Nf[:, 1], 0.0, 1.0)
    n1 = fbm(Pf * 4.5, seed + 1, 4)
    n2 = fbm(Pf * 16.0, seed + 2, 4)
    n3 = fbm(Pf * np.array([38.0, 2.0, 38.0]), seed + 3, 3)  # rain streaks
    n4 = fbm(Pf * 28.0, seed + 4, 3)
    n5 = fbm(Pf * 2.4, seed + 5, 3)
    spangle = fbm(Pf * 75.0, seed + 7, 2)  # fine galvanized zinc spangle

    em = np.clip(edgef * 6.5, 0.0, 1.0)
    convex = em * ss(0.48, 0.88, aof)
    dust = lin_hex('#686054')
    rust_col = lin_hex('#6d3b1e')

    # Localized rainwater drip streaks beneath rain hood, meter ring, and panel seam
    hood_drip = np.exp(-((np.maximum(1.590 - y, 0.0)) / 0.16) ** 1.4) * (y < 1.592) * ss(0.42, 0.72, n3)
    ring_drip = np.exp(-(((Pf[:, 0]) / 0.095) ** 2)) * np.exp(-((np.maximum(1.335 - y, 0.0)) / 0.18) ** 1.2) * (y < 1.345) * ss(0.38, 0.68, n3)
    seam_drip = np.exp(-((np.maximum(1.272 - y, 0.0)) / 0.10) ** 1.3) * (y < 1.275) * ss(0.45, 0.74, n3)
    drip_stain = np.clip(hood_drip * 0.42 + ring_drip * 0.36 + seam_drip * 0.28, 0.0, 0.60)

    col = np.zeros((len(pidf), 3), dtype=np.float64)
    rough = np.ones(len(pidf), dtype=np.float64) * 0.7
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
        ht = (n2[s] - 0.5) * p.get('bump', 0.010)

        if name in ('galv_pipe', 'galv_cast'):
            c *= (0.88 + 0.24 * spangle[s])[:, None]
            r += (spangle[s] - 0.5) * 0.16
            ht += (spangle[s] - 0.5) * 0.012

        c *= (1.0 + p.get('mottle', 0.1) * (n1[s] - 0.5) * 2.0)[:, None]
        c *= (1.0 + p.get('mottle', 0.1) * 0.55 * (n2[s] - 0.5) * 2.0)[:, None]

        if p.get('fade'):
            lum = (c * np.array([0.2126, 0.7152, 0.0722])).sum(1, keepdims=True)
            faded = lum * 1.14 + 0.025
            k = (p['fade'] * (0.28 + 0.72 * up[s]) * (0.55 + 0.9 * n5[s]))[:, None]
            c = c + (faded - c) * np.clip(k, 0.0, 0.85)
            r = r + 0.08 * k[:, 0]

        if p.get('streak'):
            mk = ss(0.46, 0.74, n3[s]) * p['streak'] * (0.65 + 0.35 * (1.0 - up[s]))
            if name in ('ansi61', 'ansi61_dark'):
                mk = np.clip(mk + drip_stain[s], 0.0, 0.85)
            c *= (1.0 - 0.36 * mk)[:, None]
            r = r + 0.10 * mk

        if p.get('wear'):
            w = p['wear'] * ss(0.14, 0.56, convex[s]) * ss(0.30, 0.66, n4[s])
            c = c + (lin_hex(p.get('wear_col', '#b0b4b6')) - c) * w[:, None]
            r = r + (0.34 - r) * w
            mt = mt + (p.get('wear_metal', 0.6) - mt) * w
            ht -= w * 0.010

        if p.get('rust'):
            q = n2[s] * 0.50 + em[s] * 0.34 + (1.0 - ss(0.0, 0.45, y[s])) * 0.20 + n4[s] * 0.14
            rr = np.clip(p['rust'] * ss(0.54, 0.76, q) * 2.4, 0.0, 0.82)
            c = c + (rust_col * (0.75 + 0.5 * n1[s])[:, None] - c) * rr[:, None]
            r = r + (0.88 - r) * rr
            mt = mt * (1.0 - rr)
            ht += rr * 0.018

        if p.get('dust'):
            d = p['dust'] * (0.45 + 0.55 * n1[s]) * (0.35 + 0.65 * up[s])
            c = c + (dust * 1.35 - c) * (d * 0.45)[:, None]
            r = r + (0.65 - r) * d * 0.55

        if p.get('grime'):
            g = p['grime'] * (0.88 * (1.0 - ss(0.0, 0.36, y[s])) + 0.24 * (1.0 - ss(0.0, 1.0, y[s]))) * (0.65 + 0.7 * n4[s])
            g = g + p['grime'] * 0.36 * (1.0 - aof[s]) * (0.5 + n2[s])
            g = np.clip(g, 0.0, 0.90)
            c = c + (dust * (0.8 + 0.4 * n1[s])[:, None] - c) * g[:, None]
            r = r + (0.93 - r) * g
            mt = mt * (1.0 - g * 0.85)

        col[s] = c
        rough[s] = r
        metal[s] = mt
        height[s] = ht

    # High-res 2D graphic overlays (dedicated UV regions!)
    if 'meter_face' in paints:
        paint_meter_face_details(col, rough, metal, height, pidf == paints.index('meter_face'), Pf, Nf)
    if 'caution_decal' in paints:
        paint_caution_decal(col, rough, height, pidf == paints.index('caution_decal'), Pf)
        # Subtle coastal dust / streak tint over decal so it blends with the aged box
        ds = pidf == paints.index('caution_decal')
        col[ds] *= (0.90 + 0.14 * n1[ds])[:, None] * (1.0 - 0.18 * drip_stain[ds])[:, None]
    if 'ul_plate' in paints:
        paint_ul_plate(col, rough, metal, height, pidf == paints.index('ul_plate'), Pf)
        us = pidf == paints.index('ul_plate')
        col[us] *= (0.92 + 0.12 * n1[us])[:, None]

    # Bake soft wall & crevice AO into albedo
    is_face = (pidf == paints.index('meter_face')) if 'meter_face' in paints else np.zeros(len(pidf), dtype=bool)
    ao_strength = np.where(is_face, 0.22, 0.62)
    col *= ((1.0 - ao_strength) + ao_strength * aof)[:, None]

    col = np.clip(col, 0.004, 0.96).reshape(H, W, 3)
    rough = np.clip(rough, 0.08, 0.98).reshape(H, W)
    metal = np.clip(metal, 0.0, 0.95).reshape(H, W)
    height = height.reshape(H, W)

    if cover.any():
        col[~cover] = col[cover].mean(axis=0)
        rough[~cover] = rough[cover].mean()
        metal[~cover] = metal[cover].mean()
        height[~cover] = 0.0

    # Tangent-space normal map (OpenGL +Y up)
    dv, du = np.gradient(height)
    strength = 1.8
    nrm = np.stack([-du * strength, -dv * strength, np.ones_like(height)], axis=-1)
    nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True)
    nrm = nrm * 0.5 + 0.5

    return col, rough, metal, nrm, ao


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


def apply_material(obj, maps):
    me = obj.data
    mat = bpy.data.materials.new('body')
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')

    uvn = nt.nodes.new('ShaderNodeUVMap')
    uvn.uv_map = 'atlas'

    ta = nt.nodes.new('ShaderNodeTexImage')
    ta.image = bpy.data.images.load(maps['albedo'])
    to = nt.nodes.new('ShaderNodeTexImage')
    to.image = bpy.data.images.load(maps['orm'])
    to.image.colorspace_settings.name = 'Non-Color'
    tn = nt.nodes.new('ShaderNodeTexImage')
    tn.image = bpy.data.images.load(maps['normal'])
    tn.image.colorspace_settings.name = 'Non-Color'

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

    me.materials.clear()
    me.materials.append(mat)
    me.polygons.foreach_set('material_index', [0] * len(me.polygons))
    if 'paint' in me.attributes:
        me.attributes.remove(me.attributes['paint'])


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


def render_previews(render_dir):
    """Render Cycles studio & wall-mounted close-ups of wallMeter-v1.glb for visual verification."""
    os.makedirs(render_dir, exist_ok=True)
    reset()
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 48
    sc.cycles.use_denoising = False
    for vt in ('AgX', 'Filmic', 'Standard'):
        try:
            sc.view_settings.view_transform = vt
            break
        except TypeError:
            continue

    world = bpy.data.worlds.new('w')
    sc.world = world
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.58, 0.65, 0.74, 1.0)
    bg.inputs['Strength'].default_value = 0.85

    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.8
    sun.data.angle = math.radians(2.2)
    sun.rotation_euler = (math.radians(48), math.radians(12), math.radians(-145))
    sc.collection.objects.link(sun)

    gm = bpy.data.materials.new('sidewalk')
    gb = next(n for n in gm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    gb.inputs['Base Color'].default_value = (0.34, 0.33, 0.31, 1.0)
    gb.inputs['Roughness'].default_value = 0.92
    me_g = bpy.data.meshes.new('g')
    me_g.from_pydata([(-2, 0, 0), (2, 0, 0), (2, 3, 0), (-2, 3, 0)], [], [[0, 1, 2, 3]])
    og = bpy.data.objects.new('g', me_g)
    og.data.materials.append(gm)
    sc.collection.objects.link(og)

    wm = bpy.data.materials.new('wall')
    wb = next(n for n in wm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    wb.inputs['Base Color'].default_value = (0.48, 0.44, 0.39, 1.0)
    wb.inputs['Roughness'].default_value = 0.86
    me_w = bpy.data.meshes.new('wall')
    me_w.from_pydata([(-2, 0, 0), (2, 0, 0), (2, 0, 3.0), (-2, 0, 3.0)], [], [[0, 1, 2, 3]])
    ow = bpy.data.objects.new('wall', me_w)
    ow.data.materials.append(wm)
    sc.collection.objects.link(ow)

    bpy.ops.import_scene.gltf(filepath=OUT_GLB)

    def shoot(name, loc, target, lens=50.0, res=(900, 1200)):
        cd = bpy.data.cameras.new('cam')
        cd.lens = lens
        cam = bpy.data.objects.new('cam', cd)
        sc.collection.objects.link(cam)
        cam.location = Vector(loc)
        cam.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        sc.camera = cam
        sc.render.resolution_x, sc.render.resolution_y = res
        sc.render.filepath = os.path.join(render_dir, name)
        bpy.ops.render.render(write_still=True)
        bpy.data.objects.remove(cam, do_unlink=True)

    # 1. Full height mounted assembly 3/4 view (sidewalk base collar to upper LB!)
    shoot('wallMeter-full-3q.png', (-0.95, 2.35, 1.15), (0.0, 0.06, 0.96), lens=40.0, res=(800, 1200))
    # 2. Close-up of SmartMeter dial & caution decal
    shoot('wallMeter-closeup-dial.png', (-0.22, 0.72, 1.34), (0.0, 0.12, 1.32), lens=55.0, res=(900, 900))
    # 3. Side profile showing flush wall mount, LB conduit bodies & grounded riser
    shoot('wallMeter-side-profile.png', (-1.20, 0.48, 1.05), (0.0, 0.08, 1.00), lens=44.0, res=(800, 1100))
    print(f'[wall-meter-v1] renders written to {render_dir}')


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    render_dir = None
    if '--renders' in argv:
        i = argv.index('--renders')
        render_dir = argv[i + 1]
        del argv[i:i + 2]
    no_build = '--no-build' in argv

    if not no_build:
        reset()
        m = Mesh()
        extra = build_wall_meter(m)
        obj, paints = to_object(m, 'wallMeter')
        unwrap_dedicated(obj, paints)
        cover, pid, P, Nn, ao, edge = bake_channels(obj, BAKE_PX)
        col, rough, metal, nrm, ao_b = weather(paints, cover, pid, P, Nn, ao, edge)

        f = BAKE_PX // ATLAS_PX
        col5 = box_down(col, f)
        rough5 = box_down(rough, f)
        metal5 = box_down(metal, f)
        ao5 = box_down(ao_b, f)
        nrm5 = box_down(nrm, f)
        nrm5 = nrm5 * 2.0 - 1.0
        nrm5 /= np.linalg.norm(nrm5, axis=-1, keepdims=True)
        nrm5 = nrm5 * 0.5 + 0.5
        orm5 = np.stack([ao5, rough5, metal5], axis=-1)

        with tempfile.TemporaryDirectory() as tdir:
            maps = {
                'albedo': os.path.join(tdir, 'wallMeter-albedo.jpg'),
                'orm': os.path.join(tdir, 'wallMeter-orm.jpg'),
                'normal': os.path.join(tdir, 'wallMeter-normal.jpg'),
            }
            save_jpeg(col5, maps['albedo'], encode=True, quality=92)
            save_jpeg(orm5, maps['orm'], encode=False, quality=90)
            save_jpeg(nrm5, maps['normal'], encode=False, quality=95)
            apply_material(obj, maps)
            os.makedirs(OUT_DIR, exist_ok=True)
            export_glb(obj, OUT_GLB)

        info = read_glb_info(OUT_GLB)
        data = open(OUT_GLB, 'rb').read()
        assert info['materials'][0] == 'body', f'unexpected materials: {info["materials"]}'
        assert all(im['baseline'] and im['mime'] == 'image/jpeg' for im in info['images']), f'bad images: {info["images"]}'

        prov = {
            'version': 'wall-meter-v1',
            'note': (
                'San Francisco PG&E surface-mounted electric utility meter assembly modelled from parameters '
                'by scripts/assets/build-wall-meter-v1.py in Blender: no imported, generated or traced geometry '
                'and no downloaded imagery. Frame: glTF Y up, origin at sidewalk grade on the wall mounting plane '
                '(z = 0 flush on building wall), +X along the wall, -Z outward toward the sidewalk/street.'
            ),
            'assets': {
                'wallMeter': {
                    'path': 'public/assets/street-props/wallMeter-v1.glb',
                    'url': '/assets/street-props/wallMeter-v1.glb',
                    'sha256': hashlib.sha256(data).hexdigest(),
                    'bytes': len(data),
                    'triangles': info['triangles'],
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
                        'script': 'scripts/assets/build-wall-meter-v1.py',
                        'scriptSha256': hashlib.sha256(open(SCRIPT, 'rb').read()).hexdigest(),
                        'blender': bpy.app.version_string,
                        'license': 'authored for this repository',
                    },
                    **extra,
                }
            },
            'dimensionSources': SOURCES,
        }
        with open(OUT_PROV, 'w') as fh:
            json.dump(prov, fh, indent=2)
            fh.write('\n')

        print(
            f'[wall-meter-v1] built {OUT_GLB}: {info["triangles"]} tris, {len(data)} B, '
            f'dims {[round(d, 3) for d in info["dims"]]}, images {len(info["images"])}'
        )

    if render_dir:
        render_previews(render_dir)


if __name__ == '__main__':
    main()
