"""Build wallMeterRecessed-v1.glb: a realistic San Francisco PG&E flush recessed stucco meter cabinet door.

Usage (headless, Blender 4.5 / 5.x):
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \\
      --python scripts/assets/build-wall-meter-recessed-v1.py -- [--renders DIR] [--no-build]

Design & dimensions (PG&E Electric & Gas Service Requirements / EUSERC 301-302A semi-flush stucco panel):
  * Frame: glTF Y up, origin at sidewalk grade on the building wall mounting plane:
      +X along the building wall (viewer left when looking at front -Z),
      +Y up, +Z into the wall (z = 0 flush on stucco wall face),
      -Z outward toward the sidewalk/street.
  * Ultra-low profile (only 23 mm proud of the wall, zero protruding conduit on sidewalks;
    underground lateral and riser run inside the stud wall behind the stucco):
      - 360 x 580 mm painted stucco plaster-stop flange (y = 1.08 .. 1.66 m) with a 14 mm rear
        embed collar (+Z into wall) so it seats cleanly on slight wall angles without floating,
        four corner stainless flange screws, and a sloped 18 mm rain-shedding top drip cap.
      - Split flush steel door panels separated by a dark recessed reveal:
          * Upper utility-sealed meter cover (y = 1.335 .. 1.645 m) with a flush stainless-rimmed
            EPDM-gasketed circular glass reading window (center y = 1.485 m, within PG&E 48-75 in
            spec) revealing the recessed Form 2S SmartMeter LCD readout behind the door plane.
          * Lower hinged customer breaker access door (y = 1.095 .. 1.320 m) with continuous left
            piano hinge, recessed stainless latch & barrel-key cylinder, brass tamper seal, stamped
            horizontal cooling louvers, weathered EUSERC spec plate, and muted 240V caution decal.
  * Warm architectural putty-grey painted steel finish matching real San Francisco Sunset,
    Richmond, Marina, and Excelsior zero-lot-line rowhouse recessed utility panels.
  * Supersampled 1024x1024 Cycles bake -> 512x512 baseline JPEG PBR maps (albedo, normal, ORM).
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
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SCRIPT = os.path.abspath(__file__)
OUT_DIR = os.path.join(ROOT, 'public', 'assets', 'street-props')
OUT_GLB = os.path.join(OUT_DIR, 'wallMeterRecessed-v1.glb')
OUT_PROV = os.path.join(OUT_DIR, 'wall-meter-recessed-v1.provenance.json')

BAKE_PX = 1024
ATLAS_PX = 512
BAKE_MARGIN = 8
SHARP_ANGLE = math.radians(38.0)
TAU = math.tau

SOURCES = [
    dict(
        id='pge-greenbook-flush-meter-height',
        value='flush/semi-flush meter socket centerline 48 in to 75 in (1.22 m to 1.90 m) above grade; stucco must not overhang panel rim',
        url='https://www.pge.com/assets/pge/docs/account/service-requests/greenbook-manual-full.pdf',
        usedFor='meter reading window center at y = 1.485 m, outer plaster-stop trim flush at z = 0',
    ),
    dict(
        id='euserc-301-302a-semi-flush',
        value='semi-flush stucco-mount NEMA 3R 200A meter-main panel ~14 in wide x 23 in tall trim flange, flush cover doors',
        url='https://www.euserc.com/',
        usedFor='0.360 x 0.580 m outer flange, 0.023 m total outward projection, split utility/breaker doors',
    ),
]

P = dict
PAINTS = {
    'putty_steel':   P(c='#93918a', r=0.62, m=0.14, mottle=0.22, fade=0.26, streak=0.44, grime=0.24, wear=0.36, wear_col='#c2c1bc', wear_metal=0.62, rust=0.06, bump=0.011),
    'putty_trim':    P(c='#87857e', r=0.66, m=0.16, mottle=0.20, fade=0.22, streak=0.48, grime=0.32, wear=0.34, wear_col='#b8b7b2', wear_metal=0.60, rust=0.08, bump=0.013),
    'seam_dark':     P(c='#1d1f21', r=0.88, m=0.08, mottle=0.08, grime=0.45, bump=0.002),
    'stainless':     P(c='#bcc0c2', r=0.28, m=0.88, mottle=0.10, streak=0.18, wear=0.18, wear_col='#d6dadc', wear_metal=0.94, rust=0.03, bump=0.005),
    'steel_hw':      P(c='#757a7c', r=0.48, m=0.72, mottle=0.16, grime=0.36, wear=0.26, wear_col='#aeb2b4', wear_metal=0.84, rust=0.18, bump=0.012),
    'rubber_black':  P(c='#1c1e20', r=0.78, m=0.02, mottle=0.10, fade=0.24, grime=0.30, bump=0.007),
    'brass_seal':    P(c='#b79242', r=0.40, m=0.82, mottle=0.16, grime=0.26, wear=0.22, wear_col='#d4b464', wear_metal=0.90, bump=0.006),
    'meter_face':    P(c='#c5cac5', r=0.10, m=0.08, mottle=0.03, dust=0.16, bump=0.001),
    'caution_decal': P(c='#c9a134', r=0.46, m=0.02, mottle=0.10, fade=0.26, streak=0.22, grime=0.22, bump=0.002),
    'ul_plate':      P(c='#b8bcba', r=0.38, m=0.60, mottle=0.08, streak=0.18, bump=0.002),
}

UV_REGIONS = {
    'body':          (0.010, 0.010, 0.545, 0.990),
    'meter_face':    (0.565, 0.535, 0.990, 0.990),
    'caution_decal': (0.565, 0.255, 0.990, 0.510),
    'ul_plate':      (0.565, 0.015, 0.990, 0.230),
}

MY = 1.465


class Mesh:
    def __init__(self):
        self.v = []
        self.f = []
        self.p = []
        self.s = []

    def add(self, pts, faces, paint, smooth=False):
        b = len(self.v)
        for x, y, z in pts:
            self.v.append((x, -z, y))
        for face in faces:
            self.f.append(tuple(b + i for i in face))
            self.p.append(paint)
            self.s.append(smooth)

    def box(self, x0, x1, y0, y1, z0, z1, paint, skip=()):
        pts = [
            (x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
            (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1),
        ]
        all_f = {
            '-z': (0, 3, 2, 1),
            '+z': (4, 5, 6, 7),
            '-y': (0, 1, 5, 4),
            '+y': (3, 7, 6, 2),
            '-x': (0, 4, 7, 3),
            '+x': (1, 2, 6, 5),
        }
        faces = [f for k, f in all_f.items() if k not in skip]
        self.add(pts, faces, paint, smooth=False)

    def bevel_box(self, x0, x1, y0, y1, z0, z1, bev, paint, skip_back=True):
        if bev <= 0.0 or bev * 2.5 >= min(x1 - x0, y1 - y0, z1 - z0):
            self.box(x0, x1, y0, y1, z0, z1, paint, skip=('+z',) if skip_back else ())
            return
        bx0, bx1 = x0 + bev, x1 - bev
        by0, by1 = y0 + bev, y1 - bev
        bz0 = z0 + bev
        pts = [
            (bx0, by0, z0), (bx1, by0, z0), (bx1, by1, z0), (bx0, by1, z0),
            (x0, y0, bz0), (x1, y0, bz0), (x1, y1, bz0), (x0, y1, bz0),
            (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1),
        ]
        faces = [
            (0, 3, 2, 1),
            (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7),
            (4, 5, 9, 8), (5, 6, 10, 9), (6, 7, 11, 10), (7, 4, 8, 11),
        ]
        if not skip_back:
            faces.append((8, 9, 10, 11))
        self.add(pts, faces, paint, smooth=False)

    def lathe_z(self, cx, cy, prof, segs, paint, smooth=True, cap0=False, cap1=False):
        pts = []
        for z, r in prof:
            for k in range(segs):
                a = TAU * k / segs
                pts.append((cx + r * math.cos(a), cy + r * math.sin(a), z))
        faces = []
        for i in range(len(prof) - 1):
            a0, b0 = i * segs, (i + 1) * segs
            for k in range(segs):
                kn = (k + 1) % segs
                faces.append((a0 + k, a0 + kn, b0 + kn, b0 + k))
        if cap0 and prof[0][1] > 1e-6:
            c = len(pts)
            pts.append((cx, cy, prof[0][0]))
            for k in range(segs):
                kn = (k + 1) % segs
                faces.append((c, kn, k))
        if cap1 and prof[-1][1] > 1e-6:
            c = len(pts)
            pts.append((cx, cy, prof[-1][0]))
            b0 = (len(prof) - 1) * segs
            for k in range(segs):
                kn = (k + 1) % segs
                faces.append((c, b0 + k, b0 + kn))
        self.add(pts, faces, paint, smooth=smooth)

    def cyl_y(self, cx, cz, y0, y1, r, segs, paint, smooth=True, cap0=True, cap1=True):
        pts = []
        for y in (y0, y1):
            for k in range(segs):
                a = TAU * k / segs
                pts.append((cx + r * math.cos(a), y, cz + r * math.sin(a)))
        faces = []
        for k in range(segs):
            kn = (k + 1) % segs
            faces.append((k, kn, segs + kn, segs + k))
        if cap0:
            c = len(pts)
            pts.append((cx, y0, cz))
            for k in range(segs):
                kn = (k + 1) % segs
                faces.append((c, kn, k))
        if cap1:
            c = len(pts)
            pts.append((cx, y1, cz))
            for k in range(segs):
                kn = (k + 1) % segs
                faces.append((c, segs + k, segs + kn))
        self.add(pts, faces, paint, smooth=smooth)

    def extrude_x(self, x0, x1, prof_yz, paint, caps=True):
        n = len(prof_yz)
        pts = [(x0, y, z) for y, z in prof_yz] + [(x1, y, z) for y, z in prof_yz]
        faces = []
        for i in range(n):
            inext = (i + 1) % n
            faces.append((i, inext, n + inext, n + i))
        if caps and n >= 3:
            faces.append(tuple(range(n - 1, -1, -1)))
            faces.append(tuple(range(n, 2 * n)))
        self.add(pts, faces, paint, smooth=False)


def build_recessed_meter(m: Mesh):
    # Narrow-pier San Francisco EUSERC flush stucco utility cabinet door:
    # 240 x 480 mm outer plaster-stop flange (fits strictly inside 280-300 mm rowhouse corner piers!),
    # 22 mm max wall projection (zero sidewalk intrusion).

    # 1. Rear wall embed collar (extends 14 mm into wall so zero floating gap on angled stucco)
    m.box(-0.110, 0.110, 1.150, 1.610, 0.000, 0.014, 'putty_trim', skip=('-z', '+z'))

    # 2. Outer stucco plaster-stop trim flange (240 x 480 mm, 8.5 mm proud)
    m.bevel_box(-0.120, 0.120, 1.140, 1.620, -0.0085, 0.000, 0.0022, 'putty_trim', skip_back=True)

    # Dark inner shadow recess behind the split door panels (crisp 2 mm seam)
    m.box(-0.107, 0.107, 1.152, 1.608, -0.0105, -0.008, 'seam_dark', skip=('+z',))

    # Sloped top rain-shedding micro-drip-cap (projects 17 mm total, drains rainwater off top seam)
    drip = [
        (1.632, 0.000),
        (1.623, -0.017),
        (1.616, -0.017),
        (1.616, -0.0085),
        (1.620, -0.0085),
        (1.620, 0.000),
    ]
    m.extrude_x(-0.122, 0.122, drip, 'putty_trim', caps=True)

    # Four flush stainless hex flange screws on the outer trim corners
    for sx in (-0.113, 0.113):
        for sy in (1.149, 1.611):
            m.lathe_z(sx, sy, [(-0.0108, 0.0032), (-0.0085, 0.0036)], 6, 'stainless', smooth=False, cap0=True)

    # 3. Upper utility-sealed meter cover panel (y = 1.356 .. 1.606 m, 16 mm proud)
    m.bevel_box(-0.105, 0.105, 1.356, 1.606, -0.016, -0.0095, 0.0018, 'putty_steel', skip_back=True)

    # Subtle utility-seal security screws on upper cover corners
    for sx in (-0.094, 0.094):
        for sy in (1.368, 1.594):
            m.lathe_z(sx, sy, [(-0.0182, 0.0030), (-0.016, 0.0034)], 6, 'steel_hw', smooth=False, cap0=True)

    # 4. Flush recessed circular meter viewing port (ONLY 22 mm max projection from wall!)
    m.lathe_z(0.0, MY, [
        (-0.0158, 0.064),
        (-0.0195, 0.062),
        (-0.0208, 0.058),
        (-0.0200, 0.054),
    ], 32, 'stainless', smooth=True)
    m.lathe_z(0.0, MY, [
        (-0.0200, 0.055),
        (-0.0218, 0.053),
        (-0.0216, 0.050),
        (-0.0155, 0.048),
    ], 32, 'rubber_black', smooth=True)
    for k in range(4):
        ang = math.radians(45 + 90 * k)
        rx = 0.060 * math.cos(ang)
        ry = MY + 0.060 * math.sin(ang)
        m.lathe_z(rx, ry, [(-0.0212, 0.0020), (-0.019, 0.0024)], 8, 'stainless', smooth=True, cap0=True)

    # Recessed SmartMeter faceplate visible cleanly through the flush viewing window
    segs = 32
    f_pts = [(0.0, MY, -0.0162)]
    for k in range(segs):
        a = TAU * k / segs
        f_pts.append((0.0495 * math.cos(a), MY + 0.0495 * math.sin(a), -0.0162))
    f_faces = [(0, 1 + (k + 1) % segs, 1 + k) for k in range(segs)]
    m.add(f_pts, f_faces, 'meter_face', smooth=False)

    # Bottom utility locking lug & brass tamper-seal tag under viewing bezel
    m.bevel_box(-0.011, 0.011, MY - 0.074, MY - 0.061, -0.0215, -0.0155, 0.0012, 'stainless', skip_back=True)
    m.box(-0.006, 0.006, MY - 0.088, MY - 0.072, -0.0205, -0.0160, 'brass_seal', skip=('+z',))

    # 5. Lower hinged customer breaker access door (y = 1.154 .. 1.348 m, 16 mm proud)
    m.bevel_box(-0.104, 0.104, 1.154, 1.348, -0.016, -0.0095, 0.0018, 'putty_steel', skip_back=True)

    # Continuous vertical stainless piano hinge on viewer-left (glTF +X)
    m.cyl_y(0.105, -0.0135, 1.162, 1.340, 0.0040, 10, 'stainless', smooth=True, cap0=True, cap1=True)
    for hy in (1.188, 1.230, 1.272, 1.314):
        m.cyl_y(0.105, -0.0135, hy - 0.0018, hy + 0.0018, 0.0045, 10, 'seam_dark', smooth=False, cap0=False, cap1=False)

    # Recessed finger-pull pocket + utility barrel-key lock on viewer-right (-X)
    m.box(-0.097, -0.075, 1.236, 1.282, -0.0170, -0.0150, 'seam_dark', skip=('+z',))
    m.bevel_box(-0.095, -0.077, 1.238, 1.280, -0.0202, -0.0160, 0.0012, 'stainless', skip_back=True)
    m.lathe_z(-0.086, 1.266, [(-0.0220, 0.0060), (-0.0202, 0.0064)], 14, 'stainless', smooth=True, cap0=True)
    m.lathe_z(-0.086, 1.266, [(-0.0223, 0.0032), (-0.0219, 0.0032)], 10, 'seam_dark', smooth=False, cap0=True)
    m.box(-0.091, -0.081, 1.243, 1.255, -0.0214, -0.0198, 'steel_hw', skip=('+z',))

    # 6. Four stamped horizontal cooling louvers along lower door bottom margin
    for ly in (1.170, 1.180, 1.190, 1.200):
        m.box(-0.068, 0.078, ly - 0.0028, ly + 0.0008, -0.0166, -0.0155, 'seam_dark', skip=('+z',))
        louver = [
            (ly + 0.0036, -0.0160),
            (ly - 0.0012, -0.0192),
            (ly - 0.0024, -0.0184),
            (ly - 0.0008, -0.0160),
        ]
        m.extrude_x(-0.068, 0.078, louver, 'putty_steel', caps=True)

    # 7. Dedicated-UV weathered caution decal (viewer left) & EUSERC plate (center-right)
    # Bounds: x in [-0.004, +0.086] (viewer left=+0.086 -> right=-0.004), y in [1.236, 1.304]
    m.box(-0.004, 0.086, 1.236, 1.304, -0.0170, -0.0158, 'caution_decal', skip=('+z',))
    # Bounds: x in [-0.068, -0.012] (viewer left=-0.012 -> right=-0.068), y in [1.240, 1.294]
    m.box(-0.068, -0.012, 1.240, 1.294, -0.0170, -0.0158, 'ul_plate', skip=('+z',))

    return {
        'meterCenterHeightM': MY,
        'flangeSizeM': [0.240, 0.480, 0.022],
        'wallProjectionM': 0.022,
    }


# ============================================================================ Blender helpers

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.use_denoising = False


def select_only(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def to_object(m: Mesh, name: str):
    me = bpy.data.meshes.new(name)
    me.from_pydata(m.v, [], m.f)
    me.polygons.foreach_set('use_smooth', m.s)
    paints = sorted(set(m.p))
    pid = {k: i for i, k in enumerate(paints)}
    attr = me.attributes.new('paint', 'FLOAT', 'FACE')
    attr.data.foreach_set('value', [float(pid[k]) for k in m.p])
    me.update()
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    select_only(obj)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    mod = obj.modifiers.new('split', 'EDGE_SPLIT')
    mod.split_angle = SHARP_ANGLE
    mod.use_edge_angle = True
    bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj, paints


def unwrap_dedicated(obj, paints):
    me = obj.data
    select_only(obj)
    uv_layer = me.uv_layers.new(name='atlas')
    me.uv_layers.active = uv_layer

    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(58.0), island_margin=0.015, area_weight=0.25)
    bpy.ops.object.mode_set(mode='OBJECT')
    uv_layer = me.uv_layers['atlas']

    vals = np.empty(len(me.polygons), dtype=np.float32)
    me.attributes['paint'].data.foreach_get('value', vals)
    face_paints = [paints[int(round(v))] for v in vals]

    bu0, bv0, bu1, bv1 = UV_REGIONS['body']
    mu0, mv0, mu1, mv1 = UV_REGIONS['meter_face']
    cu0, cv0, cu1, cv1 = UV_REGIONS['caution_decal']
    uu0, uv0, uu1, uv1 = UV_REGIONS['ul_plate']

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

    for poly, pname in zip(me.polygons, face_paints):
        if pname == 'meter_face':
            for li in poly.loop_indices:
                v = me.vertices[me.loops[li].vertex_index].co
                sx = -v.x
                sy = v.z - MY
                u = mu0 + (mu1 - mu0) * ((sx / 0.051) * 0.48 + 0.50)
                vv = mv0 + (mv1 - mv0) * ((sy / 0.051) * 0.48 + 0.50)
                uv_layer.data[li].uv = (u, vv)
        elif pname == 'caution_decal':
            for li in poly.loop_indices:
                v = me.vertices[me.loops[li].vertex_index].co
                tu = (0.086 - v.x) / 0.090
                tv = (v.z - 1.236) / 0.068
                u = cu0 + (cu1 - cu0) * (0.02 + 0.96 * tu)
                vv = cv0 + (cv1 - cv0) * (0.02 + 0.96 * tv)
                uv_layer.data[li].uv = (u, vv)
        elif pname == 'ul_plate':
            for li in poly.loop_indices:
                v = me.vertices[me.loops[li].vertex_index].co
                tu = (-0.012 - v.x) / 0.056
                tv = (v.z - 1.240) / 0.054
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
    sc = bpy.context.scene
    me = obj.data
    occluders = []
    for oname, pts in (
        ('_wall', [(-2.5, -0.0005, -0.5), (2.5, -0.0005, -0.5), (2.5, -0.0005, 3.5), (-2.5, -0.0005, 3.5)]),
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
    ao.inputs['Distance'].default_value = 0.22

    bev = N.new('ShaderNodeBevel')
    bev.samples = 8
    bev.inputs['Radius'].default_value = 0.006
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

    pos_b = got['pos'] * 6.0 - 2.0
    P_gltf = np.stack([pos_b[:, :, 0], pos_b[:, :, 2], -pos_b[:, :, 1]], axis=-1)
    n_b = got['nrm'] * 2.0 - 1.0
    N_gltf = np.stack([n_b[:, :, 0], n_b[:, :, 2], -n_b[:, :, 1]], axis=-1)
    nlen = np.maximum(np.linalg.norm(N_gltf, axis=-1, keepdims=True), 1e-6)
    N_gltf /= nlen
    pid = np.rint(got['id'] * 64.0).astype(np.int32)
    cover = got['cov'] > 0.5
    return cover, pid, P_gltf, N_gltf, np.clip(got['ao'], 0.0, 1.0), np.clip(got['edge'], 0.0, 1.0)


# ============================================================================ procedural PBR weathering & crisp decals

def hex_lin(h):
    h = h.lstrip('#')
    s = np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], dtype=np.float32)
    return np.where(s <= 0.04045, s / 12.92, ((s + 0.055) / 1.055) ** 2.4)


def vnoise3(P, freq, seed=0):
    q = P * freq + np.array([seed * 13.37, seed * 7.13, seed * 19.71], dtype=np.float32)
    i = np.floor(q).astype(np.int64)
    f = q - i
    u = f * f * (3.0 - 2.0 * f)

    def h(ix, iy, iz):
        n = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1597334677) & 0x7fffffff
        n = ((n ^ (n >> 13)) * 1274126177) & 0xffffffff
        return ((n ^ (n >> 16)) & 0xffffff).astype(np.float32) / float(0x1000000)

    c000 = h(i[:, :, 0], i[:, :, 1], i[:, :, 2])
    c100 = h(i[:, :, 0] + 1, i[:, :, 1], i[:, :, 2])
    c010 = h(i[:, :, 0], i[:, :, 1] + 1, i[:, :, 2])
    c110 = h(i[:, :, 0] + 1, i[:, :, 1] + 1, i[:, :, 2])
    c001 = h(i[:, :, 0], i[:, :, 1], i[:, :, 2] + 1)
    c101 = h(i[:, :, 0] + 1, i[:, :, 1], i[:, :, 2] + 1)
    c011 = h(i[:, :, 0], i[:, :, 1] + 1, i[:, :, 2] + 1)
    c111 = h(i[:, :, 0] + 1, i[:, :, 1] + 1, i[:, :, 2] + 1)

    x00 = c000 + (c100 - c000) * u[:, :, 0]
    x10 = c010 + (c110 - c010) * u[:, :, 0]
    x01 = c001 + (c101 - c001) * u[:, :, 0]
    x11 = c011 + (c111 - c011) * u[:, :, 0]
    y0 = x00 + (x10 - x00) * u[:, :, 1]
    y1 = x01 + (x11 - x01) * u[:, :, 1]
    return y0 + (y1 - y0) * u[:, :, 2]


def fbm3(P, freq, octaves=3, seed=0):
    acc = np.zeros(P.shape[:2], dtype=np.float32)
    amp = 0.5
    norm = 0.0
    for o in range(octaves):
        acc += amp * vnoise3(P, freq * (2.0 ** o), seed + o * 17)
        norm += amp
        amp *= 0.5
    return acc / norm


def mix(a, b, t):
    return a * (1.0 - t) + b * t


def clamp01(x):
    return np.clip(x, 0.0, 1.0)


def smoothstep(e0, e1, x):
    t = clamp01((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)


FONT_5X7 = {
    'A': ('01110', '10001', '10001', '11111', '10001', '10001', '10001'),
    'C': ('01110', '10001', '10000', '10000', '10000', '10001', '01110'),
    'E': ('11111', '10000', '10000', '11110', '10000', '10000', '11111'),
    'G': ('01110', '10001', '10000', '10111', '10001', '10001', '01110'),
    'H': ('10001', '10001', '10001', '11111', '10001', '10001', '10001'),
    'I': ('11111', '00100', '00100', '00100', '00100', '00100', '11111'),
    'K': ('10001', '10010', '10100', '11000', '10100', '10010', '10001'),
    'L': ('10000', '10000', '10000', '10000', '10000', '10000', '11111'),
    'N': ('10001', '11001', '10101', '10011', '10001', '10001', '10001'),
    'O': ('01110', '10001', '10001', '10001', '10001', '10001', '01110'),
    'R': ('11110', '10001', '10001', '11110', '10100', '10010', '10001'),
    'S': ('01111', '10000', '10000', '01110', '00001', '00001', '11110'),
    'T': ('11111', '00100', '00100', '00100', '00100', '00100', '00100'),
    'U': ('10001', '10001', '10001', '10001', '10001', '10001', '01110'),
    'V': ('10001', '10001', '10001', '10001', '10001', '01010', '00100'),
    'W': ('10001', '10001', '10001', '10101', '10101', '11011', '10001'),
    '0': ('01110', '10011', '10101', '10101', '11001', '10001', '01110'),
    '2': ('01110', '10001', '00001', '00110', '01000', '10000', '11111'),
    '4': ('00010', '00110', '01010', '10010', '11111', '00010', '00010'),
    ' ': ('00000', '00000', '00000', '00000', '00000', '00000', '00000'),
}


def draw_bitmap_text(mask_out, sx, sy, text, cx, cy, cw, ch, gap=0.25):
    n = len(text)
    if n == 0:
        return
    step = cw * (1.0 + gap)
    total_w = n * cw + (n - 1) * cw * gap
    x_start = cx - total_w * 0.5
    for idx, ch_c in enumerate(text):
        glyph = FONT_5X7.get(ch_c)
        if not glyph:
            continue
        gx0 = x_start + idx * step
        gx1 = gx0 + cw
        gy0 = cy - ch * 0.5
        gy1 = cy + ch * 0.5
        in_g = (sx >= gx0) & (sx <= gx1) & (sy >= gy0) & (sy <= gy1)
        if not np.any(in_g):
            continue
        col_i = np.clip(((sx[in_g] - gx0) / cw * 5.0).astype(np.int32), 0, 4)
        row_i = np.clip(((gy1 - sy[in_g]) / ch * 7.0).astype(np.int32), 0, 6)
        hit = np.array([glyph[r][c] == '1' for r, c in zip(row_i, col_i)], dtype=bool)
        if np.any(hit):
            ys, xs = np.where(in_g)
            mask_out[ys[hit], xs[hit]] = True


def weather(paints, cover, pid, P, N, ao, edge):
    H, W = pid.shape
    col = np.zeros((H, W, 3), dtype=np.float32)
    rough = np.full((H, W), 0.60, dtype=np.float32)
    metal = np.zeros((H, W), dtype=np.float32)
    bump = np.zeros((H, W), dtype=np.float32)

    low = fbm3(P, 6.0, 3, seed=11)
    mid = fbm3(P, 26.0, 3, seed=29)
    fine = fbm3(P, 95.0, 2, seed=47)
    streak_p = np.stack([P[:, :, 0] * 3.8, P[:, :, 1] * 0.45, P[:, :, 2] * 3.8], axis=-1)
    streaks = smoothstep(0.45, 0.85, fbm3(streak_p, 20.0, 3, seed=71))

    ao_dark = smoothstep(0.18, 0.90, ao)
    edge_w = smoothstep(0.06, 0.48, edge)
    under_drip = smoothstep(1.58, 1.66, P[:, :, 1]) * (1.0 - smoothstep(1.655, 1.665, P[:, :, 1]))

    dust_col = hex_lin('#494741')
    rust_col = hex_lin('#5b321a')

    for i, name in enumerate(paints):
        m = cover & (pid == i)
        if not np.any(m):
            continue
        p = PAINTS[name]
        base = hex_lin(p['c'])
        c = np.broadcast_to(base, (H, W, 3)).copy()
        r = np.full((H, W), p['r'], dtype=np.float32)
        mt = np.full((H, W), p['m'], dtype=np.float32)
        bm = np.zeros((H, W), dtype=np.float32)

        if p.get('mottle', 0):
            mv = (low - 0.5) * 0.7 + (mid - 0.5) * 0.3
            c *= (1.0 + mv * p['mottle'] * 0.36)[:, :, None]
            r += mv * p['mottle'] * 0.14
        if p.get('fade', 0):
            sun = clamp01(0.45 + 0.55 * N[:, :, 1]) * p['fade']
            c = mix(c, c * 1.15 + 0.014, (sun * 0.35)[:, :, None])
            r += sun * 0.10
        if p.get('streak', 0):
            st = streaks * p['streak'] * (0.28 + 0.65 * under_drip + 0.35 * (1.0 - ao_dark))
            c = mix(c, dust_col, clamp01(st * 0.42)[:, :, None])
            r += st * 0.14
        if p.get('grime', 0):
            gr = (1.0 - ao_dark) * p['grime'] * (0.55 + 0.45 * mid)
            c = mix(c, dust_col, clamp01(gr * 0.48)[:, :, None])
            r += gr * 0.18
        if p.get('dust', 0):
            ds = p['dust'] * (0.35 + 0.65 * (1.0 - ao_dark)) * (0.6 + 0.4 * mid)
            c = mix(c, dust_col, clamp01(ds * 0.32)[:, :, None])
            r += ds * 0.12
        if p.get('wear', 0):
            wr = edge_w * p['wear'] * (0.5 + 0.5 * mid)
            wc = hex_lin(p['wear_col'])
            c = mix(c, wc, clamp01(wr * 0.55)[:, :, None])
            mt = mix(mt, p['wear_metal'], clamp01(wr * 0.65))
            r = mix(r, 0.34, clamp01(wr * 0.55))
        if p.get('rust', 0):
            rs = smoothstep(0.55, 0.85, mid) * p['rust'] * (0.35 * edge_w + 0.65 * (1.0 - ao_dark))
            c = mix(c, rust_col, clamp01(rs * 0.52)[:, :, None])
            r += rs * 0.25
            mt *= (1.0 - clamp01(rs * 0.7))
        if p.get('bump', 0):
            bm = (fine - 0.5) * p['bump'] + (mid - 0.5) * p['bump'] * 0.5

        col[m] = c[m]
        rough[m] = clamp01(r[m])
        metal[m] = clamp01(mt[m])
        bump[m] = bm[m]

    # --- Recessed SmartMeter register faceplate behind flush glass window ---
    if 'meter_face' in paints:
        mi = paints.index('meter_face')
        fm = cover & (pid == mi)
        if np.any(fm):
            sx = (-P[:, :, 0]) * (0.060 / 0.049)
            sy = (P[:, :, 1] - MY) * (0.060 / 0.049)
            rad = np.hypot(sx, sy)

            # Deep recessed bezel shadow ring & dark inner meter chassis
            ring_outer = fm & (rad > 0.053)
            col[ring_outer] = hex_lin('#25282b')
            rough[ring_outer] = 0.22
            metal[ring_outer] = 0.10

            # Subtle recessed radial depth shading inside the flush viewing glass
            face_inner = fm & (rad <= 0.053)
            col[face_inner] = mix(hex_lin('#d6d9d3'), hex_lin('#8c928e'), clamp01((rad[face_inner] / 0.053) ** 2 * 0.45)[:, None])
            rough[face_inner] = 0.11  # glossy viewing window glass!
            metal[face_inner] = 0.06

            # LCD digital kWh display bezel + green-grey LCD window + "04829"
            lcd_frame = fm & (np.abs(sx) < 0.036) & (sy > -0.008) & (sy < 0.022)
            col[lcd_frame] = hex_lin('#1b1f1e')
            lcd_bg = fm & (np.abs(sx) < 0.032) & (sy > -0.004) & (sy < 0.018)
            col[lcd_bg] = hex_lin('#8ea08c')

            SEG = {
                '0': (1, 1, 1, 1, 1, 1, 0),
                '4': (0, 1, 1, 0, 0, 1, 1),
                '8': (1, 1, 1, 1, 1, 1, 1),
                '2': (1, 1, 0, 1, 1, 0, 1),
                '9': (1, 1, 1, 1, 0, 1, 1),
            }
            digits = '04829'
            for idx, dch in enumerate(digits):
                dx = -0.022 + idx * 0.011
                dy = 0.007
                a, b, c_s, d, e, f, g = SEG[dch]
                w_h, h_h, th = 0.0036, 0.0068, 0.0014
                dm = np.zeros((H, W), dtype=bool)
                if a: dm |= (np.abs(sx - dx) < w_h) & (np.abs(sy - (dy + h_h)) < th)
                if d: dm |= (np.abs(sx - dx) < w_h) & (np.abs(sy - (dy - h_h)) < th)
                if g: dm |= (np.abs(sx - dx) < w_h) & (np.abs(sy - dy) < th)
                if b: dm |= (np.abs(sx - (dx + w_h)) < th) & (sy > dy) & (sy < dy + h_h)
                if c_s: dm |= (np.abs(sx - (dx + w_h)) < th) & (sy > dy - h_h) & (sy < dy)
                if f: dm |= (np.abs(sx - (dx - w_h)) < th) & (sy > dy) & (sy < dy + h_h)
                if e: dm |= (np.abs(sx - (dx - w_h)) < th) & (sy > dy - h_h) & (sy < dy)
                dm &= lcd_bg
                col[dm] = hex_lin('#141916')

            # Blue PG&E utility header + "CL200 240V"
            hdr = fm & (rad < 0.050) & (sy > 0.025) & (sy < 0.036)
            col[hdr] = hex_lin('#24507a')
            hdr_txt = np.zeros((H, W), dtype=bool)
            draw_bitmap_text(hdr_txt, sx, sy, 'CL200 240V', 0.0, 0.0305, 0.0040, 0.0062, gap=0.28)
            hdr_txt &= hdr
            col[hdr_txt] = hex_lin('#e2e7ec')

            # Lower tick bars, red status indicator, optical port ring
            tick_mask = fm & (np.abs(sx) < 0.024) & (sy > -0.015) & (sy < -0.011) & (np.sin(sx * 720.0) > 0.1)
            col[tick_mask] = hex_lin('#25282a')
            red_led = fm & (sx > -0.018) & (sx < 0.006) & (sy > -0.025) & (sy < -0.020)
            col[red_led] = hex_lin('#b02d24')
            opt_r = np.hypot(sx - 0.022, sy + 0.023)
            opt_ring = fm & (opt_r < 0.009)
            col[opt_ring] = hex_lin('#1f2225')
            opt_dot = fm & (opt_r < 0.0045)
            col[opt_dot] = hex_lin('#555b5e')

            # Soft diagonal specular sheen across the flush viewing glass
            in_glass = fm & (rad < 0.058)
            g_band = np.exp(-(((sx[in_glass] + sy[in_glass] * 0.85) - 0.022) / 0.017) ** 2) * 0.15
            col[in_glass] = mix(col[in_glass], hex_lin('#e6eef2'), g_band[:, None])

    # --- Muted Caution 240V Decal ---
    if 'caution_decal' in paints:
        ci = paints.index('caution_decal')
        cm = cover & (pid == ci)
        if np.any(cm):
            sx = -P[:, :, 0]
            sy = P[:, :, 1]
            dx = (sx - (-0.041)) / 0.045
            dy = (sy - 1.270) / 0.034
            border = cm & ((np.abs(dx) > 0.84) | (np.abs(dy) > 0.80))
            col[border] = hex_lin('#18191a')
            sep = cm & (np.abs(dy - 0.16) < 0.065) & (np.abs(dx) < 0.84)
            col[sep] = hex_lin('#18191a')
            c_txt = np.zeros((H, W), dtype=bool)
            draw_bitmap_text(c_txt, dx, dy, 'CAUTION', 0.0, 0.48, 0.17, 0.40, gap=0.22)
            draw_bitmap_text(c_txt, dx, dy, 'HIGH', 0.30, -0.08, 0.11, 0.23, gap=0.20)
            draw_bitmap_text(c_txt, dx, dy, 'VOLTAGE', 0.30, -0.35, 0.095, 0.20, gap=0.18)
            draw_bitmap_text(c_txt, dx, dy, '240V AC', 0.30, -0.61, 0.095, 0.20, gap=0.18)
            tri_x, tri_y = dx + 0.50, dy + 0.36
            tri_out = (tri_y > -0.34) & (tri_y < 0.36) & (np.abs(tri_x) < 0.30 * (0.36 - tri_y) / 0.70)
            tri_in = (tri_y > -0.24) & (tri_y < 0.22) & (np.abs(tri_x) < 0.20 * (0.22 - tri_y) / 0.46)
            bolt = (np.abs(tri_x) < 0.042) & (tri_y > -0.15) & (tri_y < 0.12)
            bolt |= (np.abs(tri_x) < 0.042) & (tri_y > -0.22) & (tri_y < -0.17)
            c_txt |= (tri_out & ~tri_in) | bolt
            c_txt &= cm & (np.abs(dx) < 0.84) & (np.abs(dy) < 0.80)
            col[c_txt] = hex_lin('#171819')

    # --- Brushed Metal EUSERC Utility Spec Plate ---
    if 'ul_plate' in paints:
        ui = paints.index('ul_plate')
        um = cover & (pid == ui)
        if np.any(um):
            sx = -P[:, :, 0]
            sy = P[:, :, 1]
            dx = (sx - 0.040) / 0.028
            dy = (sy - 1.267) / 0.027
            border = um & ((np.abs(dx) > 0.84) | (np.abs(dy) > 0.80))
            col[border] = hex_lin('#252728')
            u_txt = np.zeros((H, W), dtype=bool)
            draw_bitmap_text(u_txt, dx, dy, 'EUSERC', 0.0, 0.36, 0.19, 0.42, gap=0.22)
            lines = (np.abs(dx) < 0.72) & (
                (np.abs(dy + 0.05) < 0.06) | (np.abs(dy + 0.28) < 0.06) | (np.abs(dy + 0.50) < 0.06)
            )
            u_txt |= lines
            u_txt &= um & (np.abs(dx) < 0.84) & (np.abs(dy) < 0.80)
            col[u_txt] = hex_lin('#222426')

    ao_b = mix(np.ones_like(ao), ao, 0.78)
    col *= mix(1.0, ao_b, 0.38)[:, :, None]

    gx = np.zeros_like(bump)
    gy = np.zeros_like(bump)
    gx[:, 1:-1] = (bump[:, 2:] - bump[:, :-2]) * 18.0
    gy[1:-1, :] = (bump[2:, :] - bump[:-2, :]) * 18.0
    nx = -gx
    ny = -gy
    nz = np.ones_like(bump)
    nl = np.sqrt(nx * nx + ny * ny + nz * nz)
    nrm = np.stack([nx / nl * 0.5 + 0.5, ny / nl * 0.5 + 0.5, nz / nl * 0.5 + 0.5], axis=-1)

    return clamp01(col), clamp01(rough), clamp01(metal), clamp01(nrm), clamp01(ao_b)


def box_down(a, factor):
    H, W = a.shape[:2]
    h, w = H // factor, W // factor
    if a.ndim == 3:
        return a.reshape(h, factor, w, factor, a.shape[2]).mean(axis=(1, 3))
    return a.reshape(h, factor, w, factor).mean(axis=(1, 3))


def lin_to_srgb(x):
    x = np.clip(x, 0.0, 1.0)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * (x ** (1.0 / 2.4)) - 0.055)


def save_jpeg(arr, path, encode=False, quality=92):
    H, W = arr.shape[:2]
    rgb = lin_to_srgb(arr) if encode else np.clip(arr, 0.0, 1.0)
    rgba = np.ones((H, W, 4), dtype=np.float32)
    rgba[:, :, :3] = rgb
    im = bpy.data.images.new('_save', W, H, alpha=False)
    im.colorspace_settings.name = 'sRGB' if encode else 'Non-Color'
    im.pixels.foreach_set(rgba.ravel())
    sc = bpy.context.scene
    sc.render.image_settings.file_format = 'JPEG'
    sc.render.image_settings.color_mode = 'RGB'
    sc.render.image_settings.quality = quality
    sc.view_settings.view_transform = 'Standard'
    sc.view_settings.look = 'None'
    im.save_render(path, scene=sc)
    bpy.data.images.remove(im)


def apply_material(obj, maps):
    mat = bpy.data.materials.new('body')
    mat.use_nodes = True
    nt = mat.node_tree
    N, L = nt.nodes, nt.links
    N.clear()
    out = N.new('ShaderNodeOutputMaterial')
    bsdf = N.new('ShaderNodeBsdfPrincipled')
    L.new(bsdf.outputs['BSDF'], out.inputs['Surface'])

    t_col = N.new('ShaderNodeTexImage')
    t_col.image = bpy.data.images.load(maps['albedo'])
    t_col.image.colorspace_settings.name = 'sRGB'
    L.new(t_col.outputs['Color'], bsdf.inputs['Base Color'])

    t_orm = N.new('ShaderNodeTexImage')
    t_orm.image = bpy.data.images.load(maps['orm'])
    t_orm.image.colorspace_settings.name = 'Non-Color'
    sep = N.new('ShaderNodeSeparateColor')
    L.new(t_orm.outputs['Color'], sep.inputs['Color'])
    L.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    L.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])

    ao_out = N.new('ShaderNodeGroup')
    gtree = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
    gtree.interface.new_socket(name='Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    ao_out.node_tree = gtree
    L.new(sep.outputs['Red'], ao_out.inputs['Occlusion'])

    t_nrm = N.new('ShaderNodeTexImage')
    t_nrm.image = bpy.data.images.load(maps['normal'])
    t_nrm.image.colorspace_settings.name = 'Non-Color'
    nmap = N.new('ShaderNodeNormalMap')
    nmap.inputs['Strength'].default_value = 1.0
    L.new(t_nrm.outputs['Color'], nmap.inputs['Color'])
    L.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])

    obj.data.materials.clear()
    obj.data.materials.append(mat)


def export_glb(obj, path):
    select_only(obj)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format='GLB',
        use_selection=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials='EXPORT',
        export_image_format='JPEG',
        export_jpeg_quality=92,
        export_yup=True,
        export_apply=True,
    )


def read_glb_info(path):
    raw = open(path, 'rb').read()
    _, _, length = struct.unpack_from('<III', raw, 0)
    assert length == len(raw)
    jlen, jtype = struct.unpack_from('<II', raw, 12)
    assert jtype == 0x4E4F534A
    doc = json.loads(raw[20:20 + jlen].decode('utf-8'))
    blen, btype = struct.unpack_from('<II', raw, 20 + jlen)
    assert btype == 0x004E4942
    bin_off = 28 + jlen
    bin_data = raw[bin_off:bin_off + blen]

    tris = 0
    mn = [1e9, 1e9, 1e9]
    mx = [-1e9, -1e9, -1e9]
    for mesh in doc.get('meshes', []):
        for prim in mesh.get('primitives', []):
            idx_acc = doc['accessors'][prim['indices']]
            tris += idx_acc['count'] // 3
            pos_acc = doc['accessors'][prim['attributes']['POSITION']]
            for k in range(3):
                mn[k] = min(mn[k], pos_acc['min'][k])
                mx[k] = max(mx[k], pos_acc['max'][k])

    imgs = []
    for im in doc.get('images', []):
        bv = doc['bufferViews'][im['bufferView']]
        off = bv.get('byteOffset', 0)
        b = bin_data[off:off + bv['byteLength']]
        baseline = False
        if b[:2] == b'\xff\xd8':
            i = 2
            while i < len(b) - 4:
                if b[i] != 0xff:
                    break
                marker = b[i + 1]
                if marker == 0xc0:
                    baseline = True
                    break
                if marker in (0xc2, 0xd9):
                    break
                seglen = struct.unpack_from('>H', b, i + 2)[0]
                i += 2 + seglen
        imgs.append({'mime': im.get('mimeType'), 'bytes': len(b), 'baseline': baseline})

    return {
        'triangles': tris,
        'dims': [mx[k] - mn[k] for k in range(3)],
        'min': mn,
        'max': mx,
        'materials': [m.get('name', '') for m in doc.get('materials', [])],
        'images': imgs,
    }


def render_previews(render_dir):
    os.makedirs(render_dir, exist_ok=True)
    reset()
    sc = bpy.context.scene
    sc.cycles.samples = 48
    sc.cycles.use_denoising = True
    sc.view_settings.view_transform = 'AgX'
    sc.render.image_settings.file_format = 'PNG'

    w = bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    wn = w.node_tree.nodes
    wl = w.node_tree.links
    wn.clear()
    wo = wn.new('ShaderNodeOutputWorld')
    bg = wn.new('ShaderNodeBackground')
    bg.inputs['Strength'].default_value = 0.75
    sky = wn.new('ShaderNodeTexSky')
    sky.sky_type = 'SINGLE_SCATTERING'
    sky.sun_elevation = math.radians(38)
    sky.sun_rotation = math.radians(135)
    wl.new(sky.outputs['Color'], bg.inputs['Color'])
    wl.new(bg.outputs['Background'], wo.inputs['Surface'])

    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.2
    sun.data.angle = math.radians(2.2)
    sun.rotation_euler = (math.radians(48), math.radians(12), math.radians(-145))
    sc.collection.objects.link(sun)

    # Warm cream San Francisco Sunset/Richmond stucco backdrop wall
    wm = bpy.data.materials.new('stucco')
    wb = next(n for n in wm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    wb.inputs['Base Color'].default_value = (0.56, 0.52, 0.45, 1.0)
    wb.inputs['Roughness'].default_value = 0.88
    me_w = bpy.data.meshes.new('wall')
    me_w.from_pydata([(-2, 0, 0), (2, 0, 0), (2, 0, 3.0), (-2, 0, 3.0)], [], [[0, 1, 2, 3]])
    ow = bpy.data.objects.new('wall', me_w)
    ow.data.materials.append(wm)
    sc.collection.objects.link(ow)

    bpy.ops.import_scene.gltf(filepath=OUT_GLB)

    def shoot(name, loc, target, lens=50.0, res=(900, 1100)):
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

    shoot('recessed-front-3q.png', (-0.38, 1.05, 1.38), (0.0, 0.01, 1.37), lens=50.0, res=(900, 1100))
    shoot('recessed-closeup.png', (-0.12, 0.62, 1.38), (0.0, 0.01, 1.37), lens=55.0, res=(900, 900))
    shoot('recessed-side-profile.png', (-0.85, 0.25, 1.37), (0.0, 0.01, 1.37), lens=55.0, res=(800, 1000))
    print(f'[wall-meter-recessed-v1] renders written to {render_dir}')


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
        extra = build_recessed_meter(m)
        obj, paints = to_object(m, 'wallMeterRecessed')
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
                'albedo': os.path.join(tdir, 'wallMeterRecessed-albedo.jpg'),
                'orm': os.path.join(tdir, 'wallMeterRecessed-orm.jpg'),
                'normal': os.path.join(tdir, 'wallMeterRecessed-normal.jpg'),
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
            'version': 'wall-meter-recessed-v1',
            'note': (
                'San Francisco PG&E flush recessed stucco electric meter cabinet door modelled from '
                'parameters by scripts/assets/build-wall-meter-recessed-v1.py in Blender: no imported, '
                'generated or traced geometry and no downloaded imagery. Frame: glTF Y up, origin at '
                'sidewalk grade on the wall mounting plane (z = 0 flush on stucco wall), +X along the '
                'wall, -Z outward (max projection 23 mm).'
            ),
            'assets': {
                'wallMeterRecessed': {
                    'path': 'public/assets/street-props/wallMeterRecessed-v1.glb',
                    'url': '/assets/street-props/wallMeterRecessed-v1.glb',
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
                        'script': 'scripts/assets/build-wall-meter-recessed-v1.py',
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
            f'[wall-meter-recessed-v1] built {OUT_GLB}: {info["triangles"]} tris, {len(data)} B, '
            f'dims {[round(d, 3) for d in info["dims"]]}, images {len(info["images"])}'
        )

    if render_dir:
        render_previews(render_dir)


if __name__ == '__main__':
    main()
