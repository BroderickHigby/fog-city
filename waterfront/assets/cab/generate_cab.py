"""Fog City waterfront hero cab (cab.glb): an original contemporary four-door taxi.

Headless only (the Blender UI is never opened). From the repository root:

    "$BLENDER" -b --factory-startup -noaudio --python-exit-code 1 \
        --python waterfront/assets/cab/generate_cab.py

writes waterfront/assets/cab/cab.glb. Check it with `node waterfront/assets/cab/check-cab.mjs`
and render look-dev views with render_cab.py (see README.md).

Frame (Blender): the cab faces +Y, its right side is +X, up is +Z and the ground is z = 0.
The glTF exporter maps that to front -Z, right +X, up +Y. Wheels are separate nodes whose
origin is the hub; they spin about local X with an identity rest rotation, like every other
Fog City car. No roof sign: the runtime adds one.

The curbside (right) rear door is its own node, door_RR, a child of the root. Its origin is the
hinge and it yaws about its local +Y (glTF; Blender +Z): 0 is shut, a positive angle swings it
outward. Its skin is cut from the same lofted body, so the closed pose is the body it came from.

The steering wheel (rim, hub, spokes) is node steering_wheel, a child of the root: its origin is
the rim centre and its rest rotation tilts it about X so its local glTF +Z is the column; the
runtime sets rotation.z = radPerSteer * car.steer. The column stays in the body. The root's
extras.cabin is the seat contract (bench, back, headroom, floor, toe space) for the occupants.

Everything is original: no make, badge, livery or real registration. The shared mesh and
export helpers come from assets/blender/lib (fc.py, vehicle.py) and are only imported.
"""
import json
import math
import os
import struct
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUT_DIR = os.environ.get('CAB_OUT_DIR') or str(HERE)   # an experiment can write elsewhere
sys.path.insert(0, str(ROOT / 'assets' / 'blender' / 'lib'))

import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import fc  # noqa: E402
import vehicle as V  # noqa: E402

# ------------------------------------------------------------------------------ dimensions
WR, WW = .34, .225              # tyre radius and width
AXLE, TRACK = 1.35, .80         # axle y (wheelbase 2.70, as the waterfront physics) and wheel x
ARCH_R, ARCH_Z = .405, .345     # wheel opening radius and centre height
FRONT, REAR = 2.22, -2.36       # body ends; the bumpers add about 8 cm at each end
YC, YH, YR, YD = .93, .30, -.90, -1.42   # cowl, windscreen header, roof rear, backlight base
RW, RH, CROWN, BAND = .735, 1.415, .05, .05
SH_IN, SH_UP = .065, .010       # the belt line sits this far in and up from the shoulder crease
CONVERTIBLE = os.environ.get('CAB_STYLE') == 'convertible'
M_TOP = 16                      # segments across the roof, windscreen and backlight
LZ0, LZ1 = .758, .925           # tail-lamp housing bottom and top
LID_X = .58                     # trunk-lid shut line half width
PLATE_TEXT = 'FOG CITY'

# The curbside rear door (door_RR). Shut lines as the closed body draws them: y of the front and
# rear edges, the sill z, and the dogleg over the rear arch as (y, z) ends.
DOOR_FRONT, DOOR_REAR_LO, DOOR_REAR_HI, DOOR_POST = -.34, -.92, -1.13, -.84
SILL_Z = .27
DOG = ((-.92, .60), (-1.13, .80))
HINGE = (.945, DOOR_FRONT, SILL_Z)      # outboard of everything on the door's front edge
DOOR_OPEN_DEG = 68
X_IN = .80                              # the door card and the cabin side trim
DRIP_GAP = .0025                        # the frame top stays this far under the drip rail
CABIN_FRONT, CABIN_REAR = -.25, -1.00   # rear footwell: partition and seat-back line
# Rear footwell under the front seats. Behind the front seat backs the partition is open from the
# floor up to TOE_Z; under the front seat cushions a lower toe pocket (roof POCKET_Z) runs on from
# TOE_Y to its front wall at POCKET_Y, so a seated fare's shoes rest flat on the floor.
TOE_Y, TOE_Z = .02, .60
POCKET_Y, POCKET_Z = .22, .43
KNEE_Y, KNEE_TOP = -.21, .86            # the fare's knee recess: the partition steps 4 cm forward below this
WALKER_R = .26                          # the waterfront crowd's body radius (promenade/crowd.mjs)

# The rear bench (fare seat, rear right). The seat back keeps the door work's line: its front face
# leans BACK_DEG from vertical through BACK_FOOT (y, z). The cushion top meets that face at the
# bight, CUSH_BIGHT_Z high, and rises CUSH_DEG toward its front edge CUSH_FRONT_Y.
BACK_DEG, BACK_FOOT = 10.2, (-.90, .45)
CUSH_DEG, CUSH_BIGHT_Z, CUSH_FRONT_Y, CUSH_T = 10.0, .356, -.47, .092
SEAT_X = .43                            # the fare's seat centre (x right)
SEAT_SINK = .025                        # how far a seated fare's buttocks press into the cushion
HIP_ABOVE_SEAT = .095                   # Rocketbox hip joint above its lowest seated vertex (measured, 1.8 m men)
HIP_FROM_BACK = .14                     # hip joint ahead of the seat-back face (measured, back 1 cm into the squab)
MAT_T = .0015                           # floor mats

# The steering wheel (node steering_wheel): rim centre, axis toward the driver (Blender frame), rim.
SW_C = (-.37, .50, 1.0)
SW_N = (0.0, -.82, .57)
SW_R, SW_TUBE = .18, .014
SW_COLUMN_END = (-.37, .66, .955)       # the column runs from the rim centre into the dash
SW_PER_STEER = -.75                     # rim turn about the node's +Z (glTF) per radian of car.steer
SW_MAX_STEER = .6                       # full lock of car.steer (rad): the rim turns 25.8 degrees
SW_SPOKES = (-40.0, 220.0)              # spoke angles in the rim plane (0 = 3 o'clock, 90 = 12 o'clock)

# Seat backs and headrests (Blender frame). The front backs recline FRONT_BACK_DEG; the rear top
# roll and headrests follow the rear back's BACK_DEG.
FRONT_BACK_C = {1: (.37, -.16, 1.06), -1: (-.37, -.16, 1.06)}
FRONT_BACK_SIZE, FRONT_BACK_DEG = (.50, .12, .26), 14.0
REAR_HEADREST = (-1.11, 1.13)           # (y, z) of the rear headrests, at x = +-SEAT_X
TOP_ROLL_C = (0, -1.04, .99)

F, R = FRONT, REAR
# y, half width, sill, shoulder crease, centre top. Close stations round the ends.
BODY = [
    (F, .770, .400, .788, .797), (F - .003, .793, .370, .790, .803), (F - .012, .812, .338, .795, .809),
    (F - .035, .842, .305, .803, .819), (F - .085, .870, .275, .815, .834), (F - .200, .903, .254, .837, .857),
    (F - .420, .924, .243, .861, .886), (1.45, .925, .237, .874, .899), (1.15, .925, .233, .886, .911),
    (YC, .925, .230, .896, .921), (.50, .925, .230, .904, .930), (0.0, .925, .230, .912, .939),
    (-.60, .925, .230, .921, .948), (-1.10, .925, .232, .930, .957), (YD, .925, .235, .936, .962),
    (-1.80, .925, .240, .954, .974), (R + .26, .918, .255, .965, .984), (R + .16, .903, .270, .972, .995),
    (R + .09, .890, .290, .977, .999), (R + .05, .874, .310, .975, .995), (R + .025, .855, .330, .968, .989),
    (R + .010, .862, .350, .944, .960), (R + .003, .835, .366, .941, .956), (R, .800, .380, .937, .952),
]


# ------------------------------------------------------------------------------ the body shape
def smooth_table(rows, y):
    """C1 cubic Hermite interpolation of a station table (as the civilian car generator)."""
    s = sorted(rows)
    if y <= s[0][0]:
        return list(s[0][1:])
    if y >= s[-1][0]:
        return list(s[-1][1:])
    for i, (a, b) in enumerate(zip(s, s[1:])):
        if a[0] <= y <= b[0]:
            dy = b[0] - a[0]
            t = (y - a[0]) / dy
            before, after = s[max(0, i - 1)], s[min(len(s) - 1, i + 2)]
            out = []
            for k in range(1, len(a)):
                m0 = (b[k] - before[k]) / (b[0] - before[0])
                m1 = (after[k] - a[k]) / (after[0] - a[0])
                v = ((2 * t**3 - 3 * t * t + 1) * a[k] + (t**3 - 2 * t * t + t) * dy * m0
                     + (-2 * t**3 + 3 * t * t) * b[k] + (t**3 - t * t) * dy * m1)
                out.append(max(min(a[k], b[k]), min(max(a[k], b[k]), v)))
            return out
    raise AssertionError(y)


def arch_floor(y, zb):
    for axle in (-AXLE, AXLE):
        d = y - axle
        if abs(d) < ARCH_R:
            zb = max(zb, ARCH_Z + math.sqrt(ARCH_R * ARCH_R - d * d))
    return zb


def panel_height(y, fraction, centre, edge):
    height = centre - (centre - edge) * fraction ** 2
    if y > YC:
        # Broad pressed bonnet channels fade out at the cowl and leading edge.
        t = (y - YC) / (F - YC)
        flute = math.exp(-((fraction - (.50 + .26 * (1 - t))) / .145) ** 2)
        height -= .030 * math.sin(math.pi * t) ** 2 * flute
    return height


def half_section(y):
    """Right half of the lower body, bottom centre -> top centre, as (x, z)."""
    hw, zb, zs, zt = smooth_table(BODY, y)
    zb = arch_floor(y, zb)
    side_top = zs - .035
    rc = max(.02, min(.07, (side_top - zb) * .35))
    pts = [(0.0, zb)]
    for k in range(5):
        th = k / 4 * math.pi / 2
        pts.append((hw - rc + rc * math.sin(th), zb + rc - rc * math.cos(th)))
    pts.append((hw, zb + rc + (side_top - zb - rc) * .5))
    pts.append((hw - .006, side_top))
    pts.append((hw - .010, zs - .012))          # the shoulder crease: a crisp highlight line
    pts.append((hw - .030, zs + .003))
    bw, bh = hw - SH_IN, zs + SH_UP
    pts.append((bw, bh))
    for f in (.8, .6, .4, .2, 0.0):              # crowned bonnet, deck or cabin floor
        pts.append((bw * f, panel_height(y, f, zt, bh)))
    return pts


def full_ring(y):
    half = half_section(y)
    return half + [(-x, z) for x, z in reversed(half[1:-1])]


def belt(y):
    hw, zb, zs, zt = smooth_table(BODY, y)
    return hw - SH_IN, zs + SH_UP


def body_top(y, x):
    hw, zb, zs, zt = smooth_table(BODY, y)
    bw, bh = hw - SH_IN, zs + SH_UP
    f = min(1.0, abs(x) / bw)
    return panel_height(y, f, zt, bh)


def body_x_at_z(y, z):
    ring = full_ring(y)
    hits = []
    for a, b in zip(ring, ring[1:] + ring[:1]):
        if min(a[1], b[1]) - 1e-9 <= z <= max(a[1], b[1]) + 1e-9 and abs(b[1] - a[1]) > 1e-9:
            hits.append(a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]))
    return max(hits) if hits else smooth_table(BODY, y)[0]


# ------------------------------------------------------------------------------ the greenhouse
def z_roof(x):
    return RH + CROWN * (1 - (x / RW) ** 2)


def gh_params(y):
    """Zone and t: t is 0 at the windscreen or backlight base and 1 at the roof."""
    if y >= YH:
        zone, base, t = 'ws', YC, (YC - y) / (YC - YH)
    elif y <= YR:
        zone, base, t = 'bl', YD, (y - YD) / (YR - YD)
    else:
        zone, base, t = 'roof', None, 1.0
    return zone, base, min(max(t, 0.0), 1.0)


def top_point(y, u):
    """A point across the windscreen, roof or backlight; u = 1 at the right edge, -1 at the left."""
    zone, base, t = gh_params(y)
    xr = u * (RW - BAND)
    zr = z_roof(xr)
    if base is None:
        return xr, zr
    xb = u * (belt(base)[0] - BAND)
    zb = body_top(base, xb) + .004
    return xb + (xr - xb) * t, zb + (zr - zb) * t


def p_point(y):
    """The pillar line: A-pillar, roof rail, then down the C-pillar beside the backlight."""
    zone, base, t = gh_params(y)
    if base is None:
        return RW, RH
    bx, bz = belt(base)
    return bx + (RW - bx) * t, bz + (RH - bz) * t


def gh_ring(y):
    bx, bz = belt(y)
    px, pz = p_point(y)
    L = math.hypot(px - bx, pz - bz)
    seal = 1 - .022 / L if L > .07 else .84
    side = [(bx, bz)] + [(bx + (px - bx) * f, bz + (pz - bz) * f) for f in (.34, .67, seal)] + [(px, pz)]
    top = [top_point(y, 1 - 2 * k / M_TOP) for k in range(M_TOP + 1)]
    return side + top + [(-x, z) for x, z in reversed(side)]


# ------------------------------------------------------------------------------ helpers
def dedupe(ys, eps=.0015):
    out = []
    for y in sorted(ys, reverse=True):
        if not out or out[-1] - y > eps:
            out.append(y)
    return out


def loft(mb, ys, ring_fn, mat_fn, closed=True, sink_fn=None):
    """Skin rings (x, z) placed at each y. Every ring runs counter-clockwise seen from the front,
    so a segment (dx, dz) faces (dz, -dx). sink_fn(j, y0, y1), when given, picks where each quad
    goes (a MeshBuilder or a Splitter); mb otherwise."""
    rings = [ring_fn(y) for y in ys]
    n = len(rings[0])
    for i in range(len(ys) - 1):
        ra, rb = rings[i], rings[i + 1]
        for j in range(n if closed else n - 1):
            j2 = (j + 1) % n
            dx = ra[j2][0] - ra[j][0] + rb[j2][0] - rb[j][0]
            dz = ra[j2][1] - ra[j][1] + rb[j2][1] - rb[j][1]
            q = [(ra[j][0], ys[i], ra[j][1]), (ra[j2][0], ys[i], ra[j2][1]),
                 (rb[j2][0], ys[i + 1], rb[j2][1]), (rb[j][0], ys[i + 1], rb[j][1])]
            mat = mat_fn(j, ys[i], ys[i + 1])
            if mat is not None:
                sink = sink_fn(j, ys[i], ys[i + 1]) if sink_fn else mb
                sink.poly_n(q, mat, (dz, 0, -dx), smooth=True)
    return rings


def end_path(end, y_from, z, x_inner=0.0, face_steps=10):
    """Right-hand plan path along the body outline at height z: the side from y_from round the
    corner to the end face, then across the face to x_inner. Returns [(x, y)]."""
    s = 1.0 if end > 0 else -1.0
    span = abs(end - y_from)
    ds = {span * (1 - k / 12) for k in range(13)}
    ds |= {d for d in (.26, .16, .09, .05, .025, .010, .003) if d < span}
    ds.add(0.0)
    pts = [(body_x_at_z(end - s * d, z), end - s * d) for d in sorted(ds, reverse=True)]
    x0 = pts[-1][0]
    for k in range(1, face_steps + 1):
        pts.append((x0 + (x_inner - x0) * k / face_steps, end))
    return pts


def span_path(right):
    """Mirror a right-hand path that ends on the centre line into a full-width path."""
    return right + [(-x, y) for x, y in reversed(right[:-1])]


def mirror(path):
    return [(-x, y) for x, y in path]


def sweep(mb, path, profile, mats, caps=True, cap_mat=None, taper=0, side_scale=1.0,
          taper_ends=(True, True)):
    """Sweep a profile [(offset along the outward plan normal, z)] along a plan path [(x, y)].
    The profile runs from inside-top, outward, down and back in, so a segment faces (-dz, do).
    taper: over this many points at each end the outward offsets shrink, so the piece blends
    into the body instead of ending in a block. side_scale: the share of the outward offset
    kept where the path runs along the car's side (a bumper sits nearly flush there).
    taper_ends: which ends taper (a piece cut at a shut line keeps its full section there)."""
    n = len(path)
    nrm = []
    for i in range(n):
        a, b = path[max(i - 1, 0)], path[min(i + 1, n - 1)]
        tx, ty = b[0] - a[0], b[1] - a[1]
        L = math.hypot(tx, ty) or 1.0
        nx, ny = ty / L, -tx / L
        if nx * path[i][0] + ny * path[i][1] < 0:
            nx, ny = -nx, -ny
        nrm.append((nx, ny))

    def scaled(i):
        f = side_scale + (1 - side_scale) * abs(nrm[i][1])
        if taper:
            e = min(1.0, (i + 1) / (taper + 1) if taper_ends[0] else 1.0,
                    (n - i) / (taper + 1) if taper_ends[1] else 1.0)
            f *= .12 + .88 * (e * e * (3 - 2 * e))
        return [(o * f if o > 0 else o, z) for o, z in profile]

    rings = [[(p[0] + nn[0] * o, p[1] + nn[1] * o, z) for o, z in scaled(i)]
             for i, (p, nn) in enumerate(zip(path, nrm))]
    seg = mats if isinstance(mats, (list, tuple)) else [mats] * (len(profile) - 1)
    for i in range(n - 1):
        mx, my = nrm[i][0] + nrm[i + 1][0], nrm[i][1] + nrm[i + 1][1]
        for j in range(len(profile) - 1):
            do = profile[j + 1][0] - profile[j][0]
            dz = profile[j + 1][1] - profile[j][1]
            q = [rings[i][j], rings[i][j + 1], rings[i + 1][j + 1], rings[i + 1][j]]
            mb.poly_n(q, seg[j], (-dz * mx, -dz * my, do * 2), smooth=True)
    if caps:
        for i, k in ((0, 1), (n - 1, n - 2)):
            tx, ty = path[i][0] - path[k][0], path[i][1] - path[k][1]
            mb.poly_n(rings[i], cap_mat or seg[0], (tx, ty, 0))


def add_object(mb, ob, mat):
    me = ob.data
    M = ob.matrix_world
    for face in me.polygons:
        mb.poly([tuple(M @ me.vertices[v].co) for v in face.vertices], mat, smooth=face.use_smooth)
    bpy.data.objects.remove(ob, do_unlink=True)
    if me.users == 0:
        bpy.data.meshes.remove(me)


def rbox(mb, center, size, radius, mat, seg=2, rot=(0.0, 0.0, 0.0)):
    """A box with manufactured edge radii (Blender bevel), optionally rotated (XYZ Euler)."""
    bpy.ops.mesh.primitive_cube_add(size=1)
    ob = bpy.context.object
    ob.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    radius = min(radius, min(size) * .45)
    if radius > 1e-4:
        mod = ob.modifiers.new('edge radius', 'BEVEL')
        mod.width = radius
        mod.segments = seg
        mod.limit_method = 'NONE'
        bpy.ops.object.modifier_apply(modifier=mod.name)
    for f in ob.data.polygons:
        f.use_smooth = True
    ob.location = center
    ob.rotation_euler = rot
    bpy.context.view_layer.update()
    add_object(mb, ob, mat)


def polyline(mb, pts, r, mat, seg=5):
    for a, b in zip(pts, pts[1:]):
        mb.cyl_between(a, b, r, seg, mat, caps=False)


def surface_line(mb, pts, mat, r=.0028):
    polyline(mb, pts, r, mat, seg=4)


def slab(mb, outline, O, U, Vv, N, depth, mat):
    """A raised polygon (u, v) on the plane O + U u + Vv v, embossed by depth along N."""
    P = [O + U * u + Vv * v for u, v in outline]
    T = [p + N * depth for p in P]
    mb.poly_n([tuple(p) for p in T], mat, tuple(N))
    c = sum(P, Vector()) / len(P)
    for i, a in enumerate(P):
        b = P[(i + 1) % len(P)]
        out = ((a + b) / 2 - c).normalized()
        mb.poly_n([tuple(a), tuple(b), tuple(T[(i + 1) % len(P)]), tuple(T[i])], mat, tuple(out))


# An original condensed plate face: each glyph is strokes in a unit box (x right, y up).
GLYPHS = {
    'F': [[(0, 0), (0, 1), (1, 1)], [(0, .54), (.78, .54)]],
    'O': [[(.28, 0), (.72, 0), (1, .2), (1, .8), (.72, 1), (.28, 1), (0, .8), (0, .2), (.28, 0)]],
    'C': [[(1, .8), (.75, 1), (.28, 1), (0, .8), (0, .2), (.28, 0), (.75, 0), (1, .2)]],
    'G': [[(1, .8), (.75, 1), (.28, 1), (0, .8), (0, .2), (.28, 0), (.75, 0), (1, .2), (1, .46), (.55, .46)]],
    'I': [[(.5, 0), (.5, 1)], [(.18, 1), (.82, 1)], [(.18, 0), (.82, 0)]],
    'T': [[(0, 1), (1, 1)], [(.5, 1), (.5, 0)]],
    'Y': [[(0, 1), (.5, .48), (1, 1)], [(.5, .48), (.5, 0)]],
}


def plate(mb, center, facing, mats):
    """A 305 x 152 mm plate reading FOG CITY, its face toward `facing` (+1 front, -1 rear)."""
    plate_mat, ink, accent, bright = mats
    cx, cy, cz = center
    rbox(mb, (cx, cy, cz), (.305, .007, .152), .007, plate_mat, seg=2)
    N = Vector((0, facing, 0))
    U = Vector((-facing, 0, 0))   # the reader's right: -X seen from the front, +X from behind
    Vv = Vector((0, 0, 1))
    O = Vector((cx, cy + facing * .0035, cz))
    w, adv, gw, gh, stroke = .0062, .035, .027, .056, .0062
    advances = [.020 if ch == ' ' else adv for ch in PLATE_TEXT]
    total = sum(advances) - (adv - gw)
    u = -total / 2
    v0 = -gh / 2 - .010
    k = 0
    for ch, a in zip(PLATE_TEXT, advances):
        for line in GLYPHS.get(ch, []):
            for p0, p1 in zip(line, line[1:]):
                k += 1
                a0 = Vector((u + p0[0] * gw, v0 + p0[1] * gh))
                a1 = Vector((u + p1[0] * gw, v0 + p1[1] * gh))
                d = (a1 - a0).normalized()
                n = Vector((-d.y, d.x))
                e0, e1 = a0 - d * stroke / 2, a1 + d * stroke / 2
                quad = [tuple(e0 - n * w / 2), tuple(e1 - n * w / 2), tuple(e1 + n * w / 2), tuple(e0 + n * w / 2)]
                # strokes overlap at the joints: alternate their depth so no two faces are coplanar
                slab(mb, quad, O, U, Vv, N, .0016 + .00012 * (k % 3), ink)
        u += a
    # embossed border, an amber band and two bolts
    for (u0, v0b, u1, v1) in ((-.146, .067, .146, .071), (-.146, -.071, .146, -.067),
                              (-.146, -.071, -.142, .071), (.142, -.071, .146, .071)):
        slab(mb, [(u0, v0b), (u1, v0b), (u1, v1), (u0, v1)], O, U, Vv, N, .0012, ink)
    slab(mb, [(-.07, .043), (.07, .043), (.07, .05), (-.07, .05)], O, U, Vv, N, .0010, accent)
    for bu in (-.112, .112):
        p = O + U * bu + Vv * .052
        mb.cyl_between(tuple(p), tuple(p + N * .003), .0055, 8, bright)


# ------------------------------------------------------------------------------ cutting the door
def _dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


CUTS = []   # every point a cut made; close_t_junctions() threads them into neighbouring edges


def _cut(a, b, n, d):
    """Where edge a-b crosses the plane n.p = d. The ends are ordered first, so the two faces
    that share an edge get the bit-identical point and weld."""
    if tuple(b) < tuple(a):
        a, b = b, a
    da, db = _dot(n, a) - d, _dot(n, b) - d
    t = da / (da - db)
    p = tuple(a[k] + (b[k] - a[k]) * t for k in range(3))
    CUTS.append(p)
    return p


def close_t_junctions(polys, cuts, eps=1e-7, h=.05):
    """A cut splits a face's edge but not always the neighbour's: every cut point that lies
    inside an edge becomes a vertex of that edge too, so the surface stays watertight.
    Returns the polygons, the same objects where nothing changed."""
    grid = {}
    for p in set(cuts):
        grid.setdefault(tuple(math.floor(c / h) for c in p), []).append(p)
    if not grid:
        return list(polys)
    lo = [min(p[k] for p in cuts) - eps for k in range(3)]
    hi = [max(p[k] for p in cuts) + eps for k in range(3)]
    out = []
    for pts in polys:
        res, changed = [], False
        for a, b in zip(pts, pts[1:] + pts[:1]):
            res.append(a)
            if any(max(a[k], b[k]) < lo[k] or min(a[k], b[k]) > hi[k] for k in range(3)):
                continue
            e = (b[0] - a[0], b[1] - a[1], b[2] - a[2])
            L2 = _dot(e, e)
            if L2 < 1e-14:
                continue
            c0 = [math.floor((min(a[k], b[k]) - eps) / h) for k in range(3)]
            c1 = [math.floor((max(a[k], b[k]) + eps) / h) for k in range(3)]
            found = []
            for i in range(c0[0], c1[0] + 1):
                for j in range(c0[1], c1[1] + 1):
                    for k in range(c0[2], c1[2] + 1):
                        for p in grid.get((i, j, k), ()):
                            v = (p[0] - a[0], p[1] - a[1], p[2] - a[2])
                            t = _dot(v, e) / L2
                            if 1e-9 < t < 1 - 1e-9 and _dot(v, v) - t * t * L2 < eps * eps:
                                found.append((t, p))
            if found:
                changed = True
                res += [p for _, p in sorted(found)]
        out.append(res if changed else pts)
    return out


def close_builder(mb, cuts, offset=(0.0, 0.0, 0.0)):
    """close_t_junctions on a MeshBuilder (whose points sit at world - offset)."""
    local = [tuple(p[k] - offset[k] for k in range(3)) for p in cuts]
    polys = [[mb.verts[i] for i in f] for f in mb.faces]
    for fi, (f, old, new) in enumerate(zip(mb.faces, polys, close_t_junctions(polys, local))):
        if new is old:
            continue
        idx, k = [], 0
        for p in new:
            if k < len(f) and p is old[k]:
                idx.append(f[k])
                k += 1
            else:
                mb.verts.append(p)
                idx.append(len(mb.verts) - 1)
        mb.faces[fi] = tuple(idx)


def split_poly(poly, n, d, eps=1e-7):
    """A convex polygon cut by a plane into the pieces on each side (one piece if it does not cross)."""
    s = [_dot(n, p) - d for p in poly]
    if all(v >= -eps for v in s) or all(v <= eps for v in s):
        return [poly]
    front, back = [], []
    k = len(poly)
    for i in range(k):
        a, b, sa, sb = poly[i], poly[(i + 1) % k], s[i], s[(i + 1) % k]
        if sa >= -eps:
            front.append(a)
        if sa <= eps:
            back.append(a)
        if (sa > eps and sb < -eps) or (sa < -eps and sb > eps):
            x = _cut(a, b, n, d)
            front.append(x)
            back.append(x)
    return [q for q in (front, back) if len(q) >= 3]


def plane(n, d, x=(-9, 9), y=(-9, 9), z=(-9, 9)):
    """A cutting plane n.p = d that only cuts polygons touching the box x, y, z."""
    return (n, d, x, y, z)


class Splitter:
    """A MeshBuilder stand-in: cuts each polygon by its planes, then sends every piece to the
    sink route(centroid) picks (None drops it). The surface keeps its exact shape."""

    def __init__(self, planes, route):
        self.planes, self.route = planes, route

    def poly_n(self, pts, mat, normal, smooth=False):
        pieces = [[tuple(p) for p in pts]]
        for n, d, bx, by, bz in self.planes:
            out = []
            for p in pieces:
                touches = all(min(q[k] for q in p) <= hi and max(q[k] for q in p) >= lo
                              for k, (lo, hi) in enumerate((bx, by, bz)))
                out += split_poly(p, n, d) if touches else [p]
            pieces = out
        for p in pieces:
            c = tuple(sum(q[k] for q in p) / len(p) for k in range(3))
            sink = self.route(c)
            if sink is not None:
                sink.poly_n(p, mat, normal, smooth)


def feed(tmp, sink):
    """Send everything built in a scratch MeshBuilder through a sink (a Splitter), as is."""
    for f, mi, smooth in zip(tmp.faces, tmp.face_mat, tmp.face_smooth):
        pts = [tmp.verts[i] for i in f]
        sink.poly_n(pts, tmp.mats[mi], newell(pts), smooth)


def newell(pts):
    nx = ny = nz = 0.0
    for a, b in zip(pts, pts[1:] + pts[:1]):
        nx += (a[1] - b[1]) * (a[2] + b[2])
        ny += (a[2] - b[2]) * (a[0] + b[0])
        nz += (a[0] - b[0]) * (a[1] + b[1])
    return (nx, ny, nz)


def oriented(pts, normal):
    """The winding MeshBuilder.poly_n gives these points for this normal."""
    nx, ny, nz = newell(pts)
    return list(reversed(pts)) if nx * normal[0] + ny * normal[1] + nz * normal[2] < 0 else list(pts)


class Recorder:
    """Passes polygons on to a sink and keeps them (in their final winding) for edge work."""

    def __init__(self, sink, store):
        self.sink, self.store = sink, store

    def poly_n(self, pts, mat, normal, smooth=False):
        self.store.append((oriented([tuple(p) for p in pts], normal), mat))
        self.sink.poly_n(pts, mat, normal, smooth)


def _key(p, eps=1e-5):
    return (round(p[0] / eps), round(p[1] / eps), round(p[2] / eps))


def boundary(faces):
    """Open edges of a patch as (a, b, out): a -> b in face winding, out points away from the
    patch along its surface."""
    seen = {}
    for pts, _ in faces:
        c = [sum(p[k] for p in pts) / len(pts) for k in range(3)]
        for a, b in zip(pts, pts[1:] + pts[:1]):
            ka, kb = _key(a), _key(b)
            if ka != kb:
                seen.setdefault((min(ka, kb), max(ka, kb)), []).append((a, b, c))
    out = []
    for uses in seen.values():
        if len(uses) != 1:
            continue
        a, b, c = uses[0]
        e = [b[k] - a[k] for k in range(3)]
        v = [(a[k] + b[k]) / 2 - c[k] for k in range(3)]
        f = _dot(v, e) / _dot(e, e)
        out.append((a, b, tuple(v[k] - e[k] * f for k in range(3))))
    return out


def ordered_loop(edges):
    """The open edges of a one-piece patch, chained into its outline (start points, in order)."""
    nxt = {_key(a): (a, b) for a, b, _ in edges}
    a, b = edges[0][0], edges[0][1]
    loop = [a]
    while _key(b) != _key(loop[0]):
        loop.append(b)
        b = nxt[_key(b)][1]
        if len(loop) > len(edges):
            raise AssertionError('door outline is not one loop')
    if len(loop) != len(edges):
        raise AssertionError(f'door outline: {len(loop)} of {len(edges)} edges in the loop')
    return loop


def neg(v):
    return tuple(-c for c in v)


def rim(mb, a, b, qa, qb, mat, out):
    """A shut face from skin edge a-b to inner edge qa-qb, as two triangles split on the same
    diagonal whichever way round the edge comes, so a door's face and its jamb coincide."""
    if _key(b) < _key(a):
        a, b, qa, qb = b, a, qb, qa
    for tri in ((a, b, qb), (a, qb, qa)):
        if len({_key(p) for p in tri}) == 3:
            mb.poly_n(list(tri), mat, out)


def fill(mb, outline, mat, normal):
    """A flat, possibly concave panel, triangulated from its outline."""
    from mathutils.geometry import tessellate_polygon
    pts = [Vector(p) for p in outline]
    for tri in tessellate_polygon([pts]):
        mb.poly_n([tuple(pts[i]) for i in tri], mat, normal)


def to_inner(p):
    """The greenhouse inner skin (headliner, pillar insides) is this map of the outer one."""
    return (p[0] * .982, p[1], .90 + (p[2] - .90) * .972)


def dog_z(y):
    (y0, z0), (y1, z1) = DOG
    return z0 + (z1 - z0) * (y - y0) / (y1 - y0)


def in_lower_door(y, z):
    """Side view (y, z) of the door below the belt: the shut lines the closed body draws."""
    if not (DOOR_REAR_HI < y < DOOR_FRONT) or z < SILL_Z:
        return False
    return y > DOOR_REAR_LO or z > dog_z(y)


def on_rear_edge(p, tol=1e-5):
    y, z = p[1], p[2]
    if abs(y - DOOR_REAR_LO) < tol:
        return z <= DOG[0][1] + tol
    if abs(y - DOOR_REAR_HI) < tol:
        return z >= DOG[1][1] - tol
    return DOOR_REAR_HI - tol <= y <= DOOR_REAR_LO + tol and abs(z - dog_z(y)) < tol


def jamb_inner(p):
    """Inner edge of a lower shut face. The rear faces lean forward inboard, so the radius from
    the hinge only grows toward the skin and the door swings clear of the rear jamb."""
    dy = 0.0
    if on_rear_edge(p):
        dy = (HINGE[0] - X_IN) * (p[0] - X_IN) / (HINGE[1] - p[1] - .03) + .003
    return (X_IN, p[1] + dy, p[2])


# ------------------------------------------------------------------------------ the fare's seat
def back_front(z):
    """The rear seat back's front face at height z (the slab, below the top roll): (y, z)."""
    return (BACK_FOOT[0] - (z - BACK_FOOT[1]) * math.tan(math.radians(BACK_DEG)), z)


def cushion_bight():
    """y where the cushion's top face meets the seat back."""
    return back_front(CUSH_BIGHT_Z)[0]


def cushion_top(y):
    """Height of the cushion's flat top face at y (between the bight and the rounded nose)."""
    return CUSH_BIGHT_Z + (y - cushion_bight()) * math.tan(math.radians(CUSH_DEG))


def cushion_frame():
    """The cushion box: its top face on cushion_top(), its rear edge 2 cm inside the back."""
    c = math.radians(CUSH_DEG)
    y_rear = cushion_bight() - .02
    y_mid = (CUSH_FRONT_Y + y_rear) / 2
    up = Vector((0, -math.sin(c), math.cos(c)))
    centre = Vector((0, y_mid, cushion_top(y_mid))) - up * (CUSH_T / 2)
    return dict(centre=centre, length=(CUSH_FRONT_Y - y_rear) / math.cos(c), rear=y_rear)


def ceiling_at(y, x):
    """Height of the first surface above a seated head at (x, y): the headliner under the roof,
    the backlight glass behind it (it has no inner skin)."""
    if y >= YR:
        return .90 + (z_roof(x / .982) - .90) * .972        # to_inner() of the roof
    zone, base, t = gh_params(y)
    bw = belt(base)[0]
    u = x / ((bw - BAND) * (1 - t) + (RW - BAND) * t)
    return top_point(y, u)[1]


def floor_rear_y():
    """Where the rear footwell floor meets the rear wheel tub (its liner sits at ARCH_R - .006)."""
    tr = ARCH_R - .002
    return -AXLE + tr * math.cos(math.asin((SILL_Z - ARCH_Z) / tr)) + .005


def gl(p):
    """A Blender point (x, y, z) in the glTF model frame (x, z, -y), rounded for extras."""
    return [round(p[0], 4), round(p[2], 4), round(-p[1], 4)]


def seat_contract():
    """The fare's seat and the driver's back as numbers, exported on the root as extras.cabin for
    the occupants' pose: everything in the glTF model frame, read from the same parameters that
    build the geometry (check-cab.mjs casts rays to confirm them against the mesh)."""
    t = math.tan(math.radians(BACK_DEG))
    # The fare's hip joint: buttocks SEAT_SINK into the cushion, HIP_FROM_BACK ahead of the back.
    hz = .44
    for _ in range(4):
        hy = back_front(hz)[0] + HIP_FROM_BACK
        hz = cushion_top(hy) - SEAT_SINK + HIP_ABOVE_SEAT
    yb = cushion_bight()
    back_top = Vector((0, BACK_FOOT[0], BACK_FOOT[1])) + Vector((0, -math.sin(math.radians(BACK_DEG)),
                                                                  math.cos(math.radians(BACK_DEG)))) * .52
    roll = Vector(TOP_ROLL_C) + Vector((0, math.cos(math.radians(BACK_DEG)), math.sin(math.radians(BACK_DEG)))) * .07
    head = Vector((SEAT_X, *REAR_HEADREST)) + Vector((0, math.cos(math.radians(BACK_DEG)),
                                                       math.sin(math.radians(BACK_DEG)))) * .04
    fb = math.radians(FRONT_BACK_DEG)
    f_c = Vector(FRONT_BACK_C[-1])
    f_up, f_fwd = Vector((0, -math.sin(fb), math.cos(fb))), Vector((0, math.cos(fb), math.sin(fb)))
    f_lo = f_c + f_fwd * FRONT_BACK_SIZE[1] / 2 - f_up * FRONT_BACK_SIZE[2] / 2
    f_hi = f_c + f_fwd * FRONT_BACK_SIZE[1] / 2 + f_up * FRONT_BACK_SIZE[2] / 2
    ceil = [[round(-y, 3), round(ceiling_at(y, SEAT_X), 4)] for y in (-.30, -.50, -.70, -.90, -.95, -1.0, -1.05, -1.10)]
    return {
        'frame': 'glTF model frame of cab.glb (metres; +x right, +y up, +z rear, front is -z; '
                 'y 0 on the tyre contact plane). The occupants group sits at identity under the '
                 'sprung body, so these are its local coordinates. Points on the seat centre plane are [y, z] '
                 '(height, then fore-aft); 3D points are [x, y, z].',
        'rearRight': {
            'seatX': SEAT_X,
            'cushion': {'material': 'upholstery', 'xRange': [-.78, .78], 'angleDeg': CUSH_DEG,
                        'bight': [round(CUSH_BIGHT_Z, 4), round(-yb, 4)],
                        'frontEdge': [round(cushion_top(CUSH_FRONT_Y), 4), round(-CUSH_FRONT_Y, 4)],
                        'flatTo': [round(cushion_top(CUSH_FRONT_Y - .05), 4), round(-(CUSH_FRONT_Y - .05), 4)],
                        'note': 'top face y = bight.y + (bight.z - z) * tan(angleDeg); flat from the bight to flatTo, '
                                'then a 41 mm round nose down to the plinth'},
            'hip': [SEAT_X, round(hz, 4), round(-hy, 4)],
            'hipNote': f'hip joint (midpoint of the two Bip01 thigh roots) of a seated 1.8 m Rocketbox rider: '
                       f'buttocks {SEAT_SINK:g} m into the cushion, {HIP_FROM_BACK:g} m ahead of the back face',
            'sinkM': SEAT_SINK,
            'back': {'angleDeg': BACK_DEG, 'material': 'upholstery',
                     'line': [[round(CUSH_BIGHT_Z, 4), round(-yb, 4)], [round(back_top.z, 4), round(-back_top.y, 4)]],
                     'topRollFront': [round(roll.z, 4), round(-roll.y, 4)], 'topRollRadius': .05,
                     'headrest': {'centre': [SEAT_X, REAR_HEADREST[1], -REAR_HEADREST[0]],
                                  'front': [round(head.z, 4), round(-head.y, 4)], 'width': .25, 'height': .13}},
            'head': {'ceiling': ceil, 'ceilingNote': '[z, y] at x = seatX: the headliner (flat to z 0.90), then the backlight glass',
                     'headlinerY': round(ceiling_at(-.60, SEAT_X), 4), 'roofEndsZ': -YR},
            'floor': {'y': SILL_Z, 'matTopY': round(SILL_Z + MAT_T, 4), 'matX': [.13, .67],
                      'matZ': [round(-(POCKET_Y - .012), 4), .465], 'zRange': [-POCKET_Y, round(-floor_rear_y(), 4)]},
            'feet': {'partitionZ': -CABIN_FRONT, 'kneeRecess': {'z': -KNEE_Y, 'trimZ': round(-KNEE_Y + .012, 4),
                                                              'trimX': [.12, .62], 'y': [TOE_Z, KNEE_TOP]},
                     'partitionOpenToY': TOE_Z, 'toeSpace': {'z': [-TOE_Y, -KNEE_Y], 'roofY': TOE_Z},
                     'toePocket': {'x': [0.0, X_IN], 'z': [-POCKET_Y, -TOE_Y], 'roofY': POCKET_Z},
                     'sideTrimX': X_IN,
                     'note': 'shoes flat on matTopY; heels in the toe space behind the step at toePocket.z[1], '
                             'toes on into the pocket; knees stay behind kneeRecess.trimZ (partitionZ above kneeRecess.y[1])'},
        },
        'driver': {'seatX': -.37,
                   'back': {'angleDeg': FRONT_BACK_DEG, 'line': [[round(f_lo.z, 4), round(-f_lo.y, 4)],
                                                               [round(f_hi.z, 4), round(-f_hi.y, 4)]],
                            'note': 'front face of the seat back above the belt; the seat below is not modelled'},
                   'headrest': {'centre': [-.37, 1.255, .21]},
                   'headlinerY': round(ceiling_at(-.05, -.37), 4)},
    }



# ------------------------------------------------------------------------------ materials
def materials():
    m = {}
    m['paint'] = fc.material('paint', '#e59a23', .28, .32)
    b = m['paint'].node_tree.nodes['Principled BSDF']
    b.inputs['Coat Weight'].default_value = .55
    b.inputs['Coat Roughness'].default_value = .12
    m['glass'] = fc.material('glass', '#25313b', .06, .10)
    m['glass'].node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value = .52
    m['glass'].surface_render_method = 'BLENDED'
    m['trim'] = fc.material('trim_black', '#121417', .48, .05)
    m['under'] = fc.material('underbody', '#0b0c0e', .9, double_sided=True)
    m['bright'] = fc.material('brightwork', '#cbc4b6', .22, .9)
    m['graphite'] = fc.material('graphite', '#2e3034', .55, .15)
    m['rubber'] = fc.material('rubber', '#1b1c1e', .88)
    m['rim'] = fc.material('rim', '#a3a7aa', .3, .85)
    m['interior'] = fc.material('interior', '#24211f', .9, double_sided=True)
    m['upholstery'] = fc.material('upholstery', '#704739' if CONVERTIBLE else '#5b5047', .76, double_sided=True)
    if CONVERTIBLE:
        m['glassSensor'] = fc.material('lidar_optical_window', '#172e3d', .13, .54)
        m['sensorBand'] = fc.material('lidar_scan_band', '#385462', .21, .44)
        m['livery'] = fc.material('cab_door_stamp', '#18232c', .44, .08)
        m['insert'] = fc.material('woven_seat_insert', '#b08560', .90)
        m['piping'] = fc.material('seat_welt', '#392e2a', .72)
        m['ruby'] = fc.material('rear_lens_ruby', '#560e19', .16, .18)
        m['tail_cover'] = fc.material('rear_lens_cover', '#ab8b90', .105, .05)
        cover = m['tail_cover'].node_tree.nodes['Principled BSDF']
        cover.inputs['Alpha'].default_value = .115
        cover.inputs['Coat Weight'].default_value = 1.0
        cover.inputs['Coat Roughness'].default_value = .085
        m['tail_cover'].surface_render_method = 'BLENDED'
        m['stop'] = fc.material('light_stop_cells', '#9e1624', .22, .12, emission='#d5101d')
        m['stop_center'] = fc.material('light_stop_centre', '#76101a', .20, .08, emission='#d71319')
    # emissive factor about 0.5: the runtime drives it at x0.48 (tail) and x2.1 (brake); a full
    # factor at x2.1 is tone-mapped to orange, half of it stays red.
    m['tail'] = fc.material('light_taillight', '#5e0705', .22, emission='#bf0603', strength=1)
    m['head'] = fc.material('light_headlight', '#e6ebec', .08, .1, emission='#fff3df', strength=1)
    m['clear'] = fc.material('lens_clear', '#dfe2e2', .1, .25)
    # the reverse-lamp lens: lens_clear's look, plus a warm white emission that ships switched
    # off (KHR_materials_emissive_strength 0, set after export); the runtime raises it in reverse.
    m['reverse'] = fc.material('light_reverse', '#dfe2e2', .1, .25, emission='#fff1df', strength=1)
    m['amber'] = fc.material('indicator_lens', '#e8891c', .2)
    m['red_dark'] = fc.material('lamp_red_dark', '#4b0a08', .32)
    m['plate'] = fc.material('plate', '#efe8d6', .55)
    m['ink'] = fc.material('plate_ink', '#1d2a46', .42)
    m['defrost'] = fc.material('defroster', '#8a5530', .45, .2)
    return m


# ------------------------------------------------------------------------------ build
def build_body(root, m, cabin):
    paint, glass, trim, under, bright = m['paint'], m['glass'], m['trim'], m['under'], m['bright']
    graphite, rubber, interior, upholstery = m['graphite'], m['rubber'], m['interior'], m['upholstery']
    mb = fc.MeshBuilder()
    dm = fc.MeshBuilder()                                # door_RR, built about its hinge
    dm.push(Matrix.Translation((-HINGE[0], -HINGE[1], -HINGE[2])))
    lower_skin, gh_skin = [], []
    door_lower, door_gh = Recorder(dm, lower_skin), Recorder(dm, gh_skin)

    # ---- lower body
    ys = {s[0] for s in BODY}
    y = F
    while y > R:
        ys.add(round(y, 5))
        y -= .075
    for a in (AXLE, -AXLE):
        ys |= {round(a + ARCH_R * math.cos(k * math.pi / 16), 5) for k in range(17)}
        ys |= {a + ARCH_R + .012, a - ARCH_R - .012}
    ys |= {YC, YC + .09, YH, YR, YD}
    body_ys = dedupe(ys)

    def body_mat(j, y0, y1):
        jj = j if j <= 14 else 29 - j
        ym = (y0 + y1) / 2
        if jj <= 2:
            return under
        if jj >= 10:
            if YD <= ym <= YC:
                return interior          # the cabin and parcel-shelf floor under the glass
            if YC < ym < YC + .09:
                return trim              # the wiper cowl
        return paint

    # The door's skin is cut out along its shut lines. Over the rear footwell the cabin floor at
    # belt height goes, and over the door its ledge (the door brings its own).
    (dy0, dz0), (dy1, dz1) = DOG
    dl = math.hypot(dz1 - dz0, dy1 - dy0)
    dn = (0.0, -(dz1 - dz0) / dl, (dy1 - dy0) / dl)
    lower = Splitter([
        plane((0, 1, 0), DOOR_FRONT, y=(-.36, -.32), z=(.2, 1.0)),
        plane((0, 1, 0), DOOR_REAR_LO, y=(-.94, -.90), z=(.2, .62)),
        plane((0, 1, 0), DOOR_REAR_HI, y=(-1.15, -1.11), z=(.78, 1.0)),
        plane((0, 0, 1), SILL_Z, y=(-.94, -.32), z=(.25, .29)),
        plane(dn, _dot(dn, (0, dy0, dz0)), y=(-1.15, -.90), z=(.58, .82)),
    ], lambda c: door_lower if c[0] > 0 and in_lower_door(c[1], c[2]) else mb)

    cabin_cut_end = YC if CONVERTIBLE else CABIN_FRONT

    def floor_route(c):
        x, y, z = c
        if abs(x) < X_IN and CABIN_REAR < y < cabin_cut_end:
            return None
        if x > X_IN and DOOR_REAR_HI - .002 < y < DOOR_FRONT:
            return None
        return mb

    floor = Splitter([
        plane((1, 0, 0), X_IN, y=(-1.2, cabin_cut_end + .05)), plane((1, 0, 0), -X_IN, y=(-1.2, cabin_cut_end + .05)),
        plane((0, 1, 0), cabin_cut_end, x=(-.9, .9)), plane((0, 1, 0), CABIN_REAR, x=(-.9, .9)),
        plane((0, 1, 0), DOOR_FRONT, x=(.75, 1.0)), plane((0, 1, 0), DOOR_REAR_HI - .002, x=(.75, 1.0)),
    ], floor_route)

    def body_sink(j, y0, y1):
        if y0 < -1.3 or y1 > cabin_cut_end + .10:
            return mb
        return lower if j <= 9 else floor if j <= 19 else mb

    rings = loft(mb, body_ys, full_ring, body_mat, sink_fn=body_sink)
    mb.poly_n([(x, body_ys[0], z) for x, z in rings[0]], paint, (0, 1, 0))
    mb.poly_n([(x, body_ys[-1], z) for x, z in rings[-1]], paint, (0, -1, 0))

    # ---- greenhouse
    gys = {round(YC + (YD - YC) * k / 46, 5) for k in range(47)}
    gys |= {YC, YH, YR, YD, .86, .82, -.30, -.38, -.80, -.84, -1.12, YR - .035, YD + .035}
    gys = dedupe(gys)
    nseg = 2 * 5 + M_TOP   # side (4) + band (1) each side, plus the top

    def gh_mat(j, y0, y1):
        ym = (y0 + y1) / 2
        jj = j if j < nseg // 2 else nseg - 1 - j
        zone = 'ws' if ym > YH else 'bl' if ym < YR else 'roof'
        if CONVERTIBLE and (zone != 'ws' or (jj < 4 and ym < .82)):
            return None
        if jj <= 3 and -.84 < ym < -.80:
            return trim                                              # post before the quarter glass
        if jj <= 2:
            if zone == 'ws':
                return glass if ym < .82 else trim                  # mirror sail
            if -.38 < ym < -.30:
                return trim                                          # B-pillar
            if ym > -.80:
                return glass
            # fixed quarter glass under the C-pillar: a six-light sedan greenhouse
            return glass if (jj <= 1 and ym > -1.12) else paint
        if jj == 3:
            return paint if ym < -.80 else trim                      # door-frame seal
        if jj == 4:
            return paint                                             # pillars and roof rail
        if zone == 'ws':
            return glass
        if zone == 'roof':
            return paint
        if jj == 5 or ym > YR - .035 or ym < YD + .035:
            return trim                                              # backlight frit
        return glass

    # The door's frame: the B-pillar half behind the shut line, the glass and its seal up to just
    # under the drip rail, the post, and the fixed quarter glass under the C-pillar. Where the
    # frame's inboard edge would swing back into the body (the post step, the quarter glass top
    # where it falls with the C-pillar, the rear edge) the frame stops short by a shut gap; the
    # body keeps an inner skin behind the gaps at the post and the C-pillar.
    z_top = RH - DRIP_GAP
    G_POST, G_REAR, G_CPIL = .008, .005, .003
    cy0 = YR                                       # the C-pillar starts falling here

    def z67(y):
        bx, bz = belt(y)
        px, pz = p_point(y)
        return bz + (pz - bz) * .67                # the quarter glass top (ring point 2)

    def gh_sinks(tz, door_sink, slots, body_sink):
        ztop, a0, a1 = tz(z_top), tz(z67(cy0) - G_CPIL), tz(z67(DOOR_REAR_HI) - G_CPIL)
        b = (a1 - a0) / (DOOR_REAR_HI - cy0)
        cuts = [plane((0, 1, 0), DOOR_FRONT, y=(-.36, -.32)),
                plane((0, 1, 0), DOOR_POST + G_POST, y=(-.86, -.82)),
                plane((0, 1, 0), DOOR_REAR_HI, y=(-1.15, -1.11)),
                plane((0, 1, 0), DOOR_REAR_HI + G_REAR, y=(-1.15, -1.11)),
                plane((0, 0, 1), ztop, y=(-.86, -.32), z=(ztop - .05, ztop + .05)),
                plane((0, -b, 1), a0 - b * cy0, y=(-1.15, cy0))]

        def route_for(j):
            def route(c):
                y, z = c[1], c[2]
                below = y > cy0 or z < a0 + b * (y - cy0)
                if DOOR_POST + G_POST < y < DOOR_FRONT and z < ztop:
                    return door_sink
                if DOOR_REAR_HI + G_REAR < y < DOOR_POST + G_POST and j <= 1:
                    return door_sink if below else slots[0]
                if DOOR_POST < y < DOOR_POST + G_POST and z < ztop:
                    return slots[0]
                if DOOR_REAR_HI < y < DOOR_REAR_HI + G_REAR and j <= 1:
                    return slots[1]
                return body_sink
            return route
        splitters = {j: Splitter(cuts, route_for(j)) for j in range(4)}
        return lambda j, y0, y1: splitters[j] if j <= 3 and not (y0 < -1.2 or y1 > -.28) else body_sink

    body_gh = []
    loft(mb, gys, gh_ring, gh_mat, closed=False,
         sink_fn=gh_sinks(lambda z: z, door_gh, (None, None), Recorder(mb, body_gh)))
    # headliner and pillar insides, so no view through the glass ends in a missing face
    def inner_ring(y):
        return [to_inner((x, 0.0, z))[0::2] for x, z in gh_ring(y)]

    loft(mb, gys, inner_ring, lambda j, y0, y1: None if gh_mat(j, y0, y1) in (glass, None) else interior, closed=False,
         sink_fn=gh_sinks(lambda z: to_inner((0, 0, z))[2], dm, (mb, None), mb))
    # the door glass seen from inside, and the frame's shut faces on the door and on the body
    for pts, mat in gh_skin:
        if mat is glass:
            dm.poly_n([to_inner(p) for p in pts], glass, (-1, 0, 0), smooth=True)

    def at_belt(p):
        bx, bz = belt(p[1])
        return abs(p[0] - bx) < 2e-3 and abs(p[2] - bz) < 2e-3

    for sink, faces in ((dm, gh_skin), (mb, body_gh)):
        fixed = close_t_junctions([pts for pts, _ in faces], CUTS)
        for a, b, out in boundary([(pts, mat) for pts, (_, mat) in zip(fixed, faces)]):
            if (at_belt(a) and at_belt(b)) or abs(a[1] - b[1]) < 1e-9 and a[1] in (YC, YD):
                continue
            rim(sink, a, b, to_inner(a), to_inner(b), trim, out)

    # ---- brightwork: drip rail, belt molding, windscreen and backlight reveals
    for s in (1, -1):
        drip, beltl, ws_rev, bl_rev = [], [], [], []
        for gy in sorted(set(gys[::2]) | {YC, YH, YR, YD}, reverse=True):
            px, pz = p_point(gy)
            if not CONVERTIBLE or gy >= YH:
                drip.append((s * (px + .004), gy, pz + .004))
            bx, bz = belt(gy)
            beltl.append((s * (bx + .004), gy, bz + .003))
            qx, qz = top_point(gy, 1)
            if gy >= YH:
                ws_rev.append((s * qx, gy, qz + .003))
            if gy <= YR:
                bl_rev.append((s * qx, gy, qz + .003))
        polyline(mb, drip, .0055, bright, seg=4)
        if s < 0:
            polyline(mb, beltl, .0065, bright, seg=4)
        else:   # the curbside moulding: the door carries its own length, capped at both cuts
            beltl = []
            m_rear, d_rear = DOOR_REAR_HI - .002, DOOR_REAR_HI + .003     # a gap at the rear bead
            for gy in sorted(set(gys[::2]) | {YC, YH, YR, YD, DOOR_FRONT, m_rear, d_rear}, reverse=True):
                bx, bz = belt(gy)
                beltl.append((bx + .004, gy, bz + .003))
            pieces = ([p for p in beltl if p[1] >= DOOR_FRONT], [p for p in beltl if p[1] <= m_rear],
                      [p for p in beltl if d_rear <= p[1] <= DOOR_FRONT])
            for sink, pts in zip((mb, mb, dm), pieces):
                polyline(sink, pts, .0065, bright, seg=4)
                for end, prev in ((pts[0], pts[1]), (pts[-1], pts[-2])):
                    if end[1] in (DOOR_FRONT, m_rear, d_rear):
                        d = (Vector(end) - Vector(prev)).normalized()
                        sink.cyl_between(tuple(Vector(end) - d * .001), end, .0065, 4, bright)
        polyline(mb, ws_rev, .005, bright, seg=4)
        if not CONVERTIBLE:
            polyline(mb, bl_rev, .005, bright, seg=4)
    for gy in ((YH, YC) if CONVERTIBLE else (YH, YC, YR, YD)):
        pts = []
        for k in range(M_TOP + 1):
            x, z = top_point(gy, 1 - 2 * k / M_TOP)
            pts.append((x, gy, z + .003))
        polyline(mb, pts, .005, bright, seg=4)
    # a black seal where the rear door glass meets the C-pillar
    if CONVERTIBLE:
        # The cabriolet's painted header and A pillars can be seen above the open cabin.
        for side in (-1, 1):
            mb.capsule((side * .846, YC, .932), (side * .727, YH, RH + .008), .030, .026, paint, seg=10, rings=2)
        mb.capsule((-.724, YH, RH + .009), (.724, YH, RH + .009), .025, .025, paint, seg=10, rings=2)
        # Folded cloth on the parcel shelf, with two overlapping soft folds.
        for y, z, radius in ((-1.34, 1.00, .076), (-1.43, .985, .065)):
            mb.capsule((-.66, y, z), (.66, y, z), radius, radius, trim, seg=12, rings=3)
    else:
        for s in (1, -1):
            bx, bz = belt(-.80)
            top = (s * (RW + .002), -.80, RH)
            if s > 0:     # on the door it stops under the drip rail, which it would brush in the swing
                f = (z_top - .004 - bz) / (RH - bz)
                top = (bx + .002 + (RW - bx) * f, -.80, z_top - .004)
            surface_line(dm if s > 0 else mb, [(s * (bx + .002), -.80, bz), top], trim, .004)

        # ---- backlight defroster lines (inside the glass) and its bus bars
        def bl_point(t, u, inset=.003):
            y = YD + t * (YR - YD)
            x, z = top_point(y, u)
            tz = z_roof(0) - (body_top(YD, 0) + .004)
            L = math.hypot(YR - YD, tz)
            ny, nz = -tz / L, (YR - YD) / L                # outward normal of the backlight
            return (x, y - ny * inset, z - nz * inset)

        tz = z_roof(0) - (body_top(YD, 0) + .004)
        dt = .0055 / math.hypot(YR - YD, tz)
        n_out = (0, -tz, YR - YD)
        for k in range(11):
            t = .12 + k * (.84 - .12) / 10
            us = [.84 - 1.68 * i / 20 for i in range(21)]
            for a, b in zip(us, us[1:]):
                q = [bl_point(t, a), bl_point(t, b), bl_point(t + dt, b), bl_point(t + dt, a)]
                mb.poly_n(q, m['defrost'], n_out)
        for u0, u1 in ((.84, .865), (-.865, -.84)):
            for i in range(8):
                t0, t1 = .10 + i * .1, .10 + (i + 1) * .1
                q = [bl_point(t0, u0), bl_point(t0, u1), bl_point(t1, u1), bl_point(t1, u0)]
                mb.poly_n(q, m['defrost'], n_out)

    # ---- interior: dash, steering wheel, seats and headrests, parcel shelf lamp
    def extrude_x(prof, x0, x1, mat):
        cy = sum(p[0] for p in prof) / len(prof)
        cz = sum(p[1] for p in prof) / len(prof)
        for (ya, za), (yb, zb) in zip(prof, prof[1:] + prof[:1]):
            q = [(x0, ya, za), (x0, yb, zb), (x1, yb, zb), (x1, ya, za)]
            mb.poly_n(q, mat, (0, (ya + yb) / 2 - cy, (za + zb) / 2 - cz), smooth=True)
        mb.poly_n([(x0, a, b) for a, b in prof], mat, (-1, 0, 0))
        mb.poly_n([(x1, a, b) for a, b in prof], mat, (1, 0, 0))

    extrude_x([(.905, .90), (.895, .922), (.78, .968), (.64, 1.005), (.57, 1.0), (.55, .95), (.60, .90)],
              -.76, .76, interior)
    rbox(mb, (-.37, .60, 1.012), (.34, .10, .05), .02, interior)                 # gauge hood
    rbox(mb, (.12, .66, 1.02), (.12, .06, .045), .008, m['trim'], seg=1)          # fare meter
    rbox(mb, (.12, .629, 1.022), (.09, .004, .022), .002, m['red_dark'], seg=1)
    # The steering column stays in the body; the rim, hub and spokes are the steering_wheel node.
    mb.cyl_between(SW_C, SW_COLUMN_END, .025, 8, trim)
    if CONVERTIBLE:
        # The closed sedan has a belt-height infill beneath the dark glass. An open
        # cockpit needs a real footwell between the front seats and the dashboard.
        mb.poly_n([(-X_IN, CABIN_FRONT, SILL_Z), (X_IN, CABIN_FRONT, SILL_Z),
                   (X_IN, YC, SILL_Z), (-X_IN, YC, SILL_Z)], interior, (0, 0, 1))
        mb.poly_n([(-X_IN, YC, SILL_Z), (X_IN, YC, SILL_Z), (X_IN, YC, .90),
                   (-X_IN, YC, .90)], interior, (0, -1, 0))
        for sign in (-1, 1):
            side = sign * X_IN
            mb.poly_n([(side, CABIN_FRONT, SILL_Z), (side, YC, SILL_Z),
                       (side, YC, body_top(YC, side)), (side, CABIN_FRONT, body_top(CABIN_FRONT, side))],
                      interior, (-sign, 0, 0))
            # Centreline of the lower back continues the recline of the measured
            # upper back. The wheel, palms, and upper back keep their original fit.
            rbox(mb, (sign * .37, -.091, .78), (.50, .115, .335), .041, upholstery,
                 rot=(math.radians(FRONT_BACK_DEG), 0, 0))
            rbox(mb, (sign * .37, .145, .575), (.51, .48, .114), .046, upholstery)
            rbox(mb, (sign * .37, .15, .63), (.35, .38, .018), .008, m['insert'])
            for rib in (-2, -1, 0, 1, 2):
                rbox(mb, (sign * .37, .15 + rib * .062, .64), (.33, .005, .004), .001, m['piping'], seg=1)
        rbox(mb, (0, .15, .45), (.18, .73, .23), .032, interior)
        rbox(mb, (0, -.06, .585), (.16, .25, .065), .022, upholstery)

    # Seat backs recline: a positive X tilt takes the top rearward (-y), the way the headrest posts
    # already lean. (The first builds tilted them forward.)
    for s in (1, -1):
        rbox(mb, FRONT_BACK_C[s], FRONT_BACK_SIZE, .045, upholstery, rot=(math.radians(FRONT_BACK_DEG), 0, 0))
        rbox(mb, (s * .37, -.21, 1.255), (.25, .085, .135), .035, upholstery, rot=(math.radians(10), 0, 0))
        for px in (-.07, .07):
            mb.cyl_between((s * .37 + px, -.19, 1.17), (s * .37 + px, -.205, 1.2), .006, 6, graphite)
        rbox(mb, (s * SEAT_X, REAR_HEADREST[0], REAR_HEADREST[1]), (.25, .08, .13), .032, upholstery,
             rot=(math.radians(BACK_DEG), 0, 0))
        for px in (-.065, .065):
            mb.cyl_between((s * SEAT_X + px, -1.115, .985), (s * SEAT_X + px, -1.128, 1.07), .006, 6, graphite)
        if CONVERTIBLE:
            # Ribbed saddle inserts and wraparound side bolsters on all four seats.
            # Work in each inclined backrest's frame so the welt follows its surface.
            for cx, cy, cz, tilt, width, height in (
                (s * .37, -.159, 1.064, FRONT_BACK_DEG, .47, .275),
                (s * SEAT_X, *back_front(.67), BACK_DEG, .56, .49),
            ):
                mb.push(Matrix.Translation((cx, cy, cz)) @ Matrix.Rotation(math.radians(tilt), 4, 'X'))
                face = .064 if height < .3 else .006
                rbox(mb, (0, face, 0), (width * .63, .025, height * .90), .012, m['insert'])
                for edge in (-1, 1):
                    rbox(mb, (edge * width * .42, face + .01, 0), (width * .15, .065, height), .025, upholstery)
                for rib in (-2, -1, 0, 1, 2):
                    rbox(mb, (0, face + .014, rib * height * .14), (width * .59, .005, .006), .002, m['piping'], seg=1)
                mb.pop()
            # Visible from the chase camera: a tailored rear pocket and piping on the front bucket.
            mb.push(Matrix.Translation(FRONT_BACK_C[s]) @ Matrix.Rotation(math.radians(FRONT_BACK_DEG), 4, 'X'))
            rbox(mb, (0, -.061, -.025), (.363, .012, .133), .005, m['insert'])
            rbox(mb, (0, -.069, .04), (.37, .009, .016), .004, upholstery)
            mb.pop()
    rbox(mb, TOP_ROLL_C, (1.42, .14, .13), .05, upholstery, rot=(math.radians(BACK_DEG), 0, 0))
    rbox(mb, (0, .33, 1.36), (.22, .03, .065), .012, trim)                          # rear-view mirror
    mb.cyl_between((0, .34, 1.39), (0, .35, 1.43), .008, 6, trim)
    rbox(mb, (0, -1.36, .995), (.30, .05, .035), .01, trim)                          # high stop lamp
    rbox(mb, (0, -1.386, .998), (.25, .006, .018), .003, m['tail'], seg=1)

    def fascia_panel(end, side, points, offset, depth, material):
        facing = 1 if end == F else -1
        origin = Vector((0, end + facing * offset, 0))
        slab(mb, points, origin, Vector((side, 0, 0)), Vector((0, 0, 1)),
             Vector((0, facing, 0)), depth, material)

    # ---- rear fascia: a narrow light guide across the deck, paired stop lamps and reverse lenses
    if CONVERTIBLE:
        for side in (-1, 1):
            rbox(mb, (side * .565, R - .006, .833), (.465, .022, .143), .009, trim)
            for x, width, lens in ((.407, .108, 'reverse'), (.544, .151, 'tail'), (.702, .146, 'amber')):
                rbox(mb, (side*x, R-.023, .850), (width, .018, .074), .007, m[lens])
                rbox(mb, (side*x, R-.024, .797), (width, .018, .025), .004, m['tail'])
    else:
        rear_lamps = span_path(end_path(R, R + .25, .865))
        sweep(mb, rear_lamps, [(-.007,.903),(.007,.903),(.012,.895),(.012,.841),(.007,.835),(-.007,.835)],
              graphite, taper=3)
        sweep(mb, rear_lamps, [(.010,.885),(.015,.883),(.016,.864),(.011,.861)],
              m['tail'], cap_mat=m['red_dark'], taper=2)
        for side in (-1, 1):
            # The lower blades taper toward the trunk badge, underneath the continuous upper guide.
            fascia_panel(R, side, [(.40,.841),(.78,.863),(.78,.805),(.66,.777),(.47,.796)], .004, .012, graphite)
            fascia_panel(R, side, [(.44,.828),(.759,.850),(.749,.828),(.478,.808)], .017, .004, m['tail'])
            fascia_panel(R, side, [(.54,.803),(.713,.813),(.678,.793),(.55,.794)], .017, .004, m['reverse'])
    rbox(mb, (0, R - .0015, .687), (.36, .006, .162), .006, trim, seg=1)            # plate pocket
    plate(mb, (0, R - .0068, .687), -1, (m['plate'], m['ink'], m['amber'], bright))
    rbox(mb, (0, R - .012, .772), (.15, .022, .010), .003, trim, seg=1)             # plate lamp hood
    # trunk lid shut lines
    for s in (1, -1):
        x = s * LID_X
        deck = []
        for yy in dedupe({YD - .035, -1.6, -1.8, -2.0, -2.15, R + .16, R + .09, R + .05, R + .025,
                          R + .010, R + .003, R}):
            deck.append((x, yy, body_top(yy, x) + .0015))
        deck.append((x, R - .0012, body_top(R, x) - .012))
        deck.append((x, R - .0012, LZ1 + .006))
        surface_line(mb, deck, trim)
        surface_line(mb, [(x, R - .0012, LZ0 - .006), (x, R - .0012, .588)], trim)
    surface_line(mb, [(-LID_X, R - .0012, .588), (LID_X, R - .0012, .588)], trim)
    surface_line(mb, [(x, YD - .035, body_top(YD - .035, x) + .0015) for x in
                      [LID_X - 2 * LID_X * k / 12 for k in range(13)]], trim)

    # Painted fascias roll into the quarter panels. The graphite underside gives the
    # bumper a separate lower edge and carries the diffuser ribs.
    fascia = [(-.029,.575),(.009,.575),(.035,.565),(.058,.536),(.067,.496),
              (.066,.453),(.054,.421),(.032,.397),(.005,.385),(-.028,.385)]
    lip = [(-.025,.405),(.037,.405),(.053,.386),(.052,.361),(.036,.339),(-.022,.339)]
    sweep(mb, span_path(end_path(R, R + .44, .47)), fascia, paint, taper=6, side_scale=.35)
    sweep(mb, span_path(end_path(R, R + .26, .38)), lip, graphite, taper=5)
    for side in (-1, 1):
        rbox(mb, (side*.63, R-.064, .471), (.18,.009,.023), .003, m['red_dark'])
    for x in (-.44,-.22,0,.22,.44):
        rbox(mb, (x,R-.021,.347), (.018,.081,.053), .007, graphite)

    if CONVERTIBLE:
        # Four circular sealed beams sit in a single slatted black fascia.
        rbox(mb, (0, F+.004, .711), (1.53, .025, .163), .012, trim)
        for side in (-1, 1):
            for x in (.47, .65):
                axis = Vector((side*x, F+.015, .716))
                for radius, depth, offset, material in ((.078,.014,0,bright), (.067,.013,.012,m['head'])):
                    a = axis + Vector((0, offset, 0))
                    mb.cyl_between(tuple(a), tuple(a + Vector((0,depth,0))), radius, 24, material)
            rbox(mb, (side*.127,F+.021,.713), (.223,.012,.136), .010, bright)
            rbox(mb, (side*.127,F+.031,.713), (.198,.012,.115), .008, trim)
            for flute in (-2,-1,0,1,2):
                rbox(mb, (side*.127+flute*.031,F+.039,.713), (.009,.005,.103), .002, graphite, seg=1)
            rbox(mb, (side*.626,F+.070,.498), (.218,.016,.046), .006, m['amber'])
        for end, inner in ((F, F-.42), (R, R+.40)):
            sweep(mb, span_path(end_path(end, inner, .552)),
                  [(.03,.573),(.049,.568),(.054,.552),(.048,.540),(.03,.537)], trim, taper=4)
    else:
        # Slim clear light guides turn the corner above the two recessed projector cells.
        for side in (-1, 1):
            fascia_panel(F, side, [(.285,.713),(.755,.766),(.763,.688),(.673,.650),(.378,.670)], .003, .013, graphite)
            fascia_panel(F, side, [(.309,.715),(.757,.762),(.753,.743),(.328,.696)], .017, .005, m['head'])
            for x,z in ((.545,.694),(.695,.708)):
                rbox(mb,(side*x,F+.018,z),(.074,.018,.038),.008,bright)
                rbox(mb,(side*x,F+.029,z),(.058,.010,.028),.004,m['head'])
            corner = end_path(F, F-.19, .748, x_inner=.756)
            sweep(mb, corner if side>0 else mirror(corner),
                  [(-.007,.767),(.007,.764),(.009,.748),(.005,.742),(-.007,.741)], m['head'], taper=3)
            rbox(mb,(side*body_x_at_z(F-.26,.741),F-.26,.741),(.009,.082,.018),.003,m['amber'])

        fascia_panel(F, 1, [(-.37,.681),(.37,.681),(.25,.617),(-.25,.617)], .001, .008, graphite)
        for z in (.637,.658):
            width=.25+(z-.617)*1.6
            rbox(mb,(0,F+.010,z),(2*width,.006,.008),.002,trim,seg=1)
    sweep(mb, span_path(end_path(F, F-.44, .47)), fascia, paint, taper=6, side_scale=.35)
    sweep(mb, span_path(end_path(F, F-.24, .38)), lip, graphite, taper=5)
    fascia_panel(F, 1, [(-.57,.518),(.57,.518),(.47,.402),(-.47,.402)], .066, .005, trim)
    for side in (-1,1):
        fascia_panel(F, side, [(.58,.499),(.746,.542),(.716,.430),(.558,.389)], .066, .006, graphite)
    rbox(mb, (0,F+.077,.468), (.33,.008,.17), .004, trim, seg=1)
    plate(mb, (0,F+.084,.468), 1, (m['plate'],m['ink'],m['amber'],bright))

    # Rocker molding sits below the opening door, with an upward kick near the rear wheel.
    for side in (-1,1):
        rocker = [(side*body_x_at_z(y,.265),y) for y in (.91,.83,.55,.20,-.20,-.55,-.79,-.90)]
        sweep(mb, rocker, [(-.01,.262),(.006,.262),(.016,.246),(.010,.231),(-.012,.229)],
              graphite, taper=2)

    def side_trace(yy, z0):
        out = []
        for x, z in half_section(yy):
            if z >= z0 - 1e-6 and x > belt(yy)[0] - 1e-6:
                out.append((x + .0016, yy, z + .0012))
        return [(body_x_at_z(yy, z0) + .0016, yy, z0)] + out

    for s in (1, -1):
        def flip(pts):
            return [(s * x, yy, z) for x, yy, z in pts]
        # the curbside rear door's shut-line beads are cut along the shut line, half each side
        # The rear halves split on the shut line, and the part of the door's half sunk inside
        # the skin stops at the rear jamb, which leans in; the body keeps no half on the shoulder
        # top, which the door's ledge sweeps.
        jp = []                                      # rear jamb planes, normals toward the door
        for (ya, za), (yb, zb) in (((DOOR_REAR_LO, .30), (DOOR_REAR_LO, .60)), (DOG[0], DOG[1])):
            pa, pb = Vector((.925, ya, za)), Vector((.925, yb, zb))
            qa = Vector(jamb_inner(tuple(pa)))
            n = (pb - pa).cross(qa - pa).normalized()
            if n.y < 0:
                n = -n
            jp.append((tuple(n), n.dot(pa)))

        def bead_route(c):
            if c[1] > DOOR_FRONT or c[2] < SILL_Z - .0002:
                return mb
            if c[2] < SILL_Z + .0002:
                return None
            if in_lower_door(c[1], c[2]):
                behind = c[0] < .925 and ((c[2] <= DOG[0][1] and _dot(jp[0][0], c) < jp[0][1] - 1e-7)
                                          or (DOOR_REAR_HI <= c[1] <= DOOR_REAR_LO
                                              and _dot(jp[1][0], c) < jp[1][1] - 1e-7))
                return None if behind else dm
            return None if c[1] > DOOR_REAR_HI - .01 and c[2] > .90 else mb

        bead_cut = Splitter([plane((0, 1, 0), DOOR_FRONT, y=(-.36, -.32), z=(.2, 1.0)),
                             plane((0, 0, 1), SILL_Z - .0002, y=(-.94, -.32), z=(.25, .29)),
                             plane((0, 0, 1), SILL_Z + .0002, y=(-.94, -.32), z=(.25, .29)),
                             lower.planes[1], lower.planes[4],
                             plane((0, 1, 0), DOOR_REAR_HI, y=(-1.15, -1.11), z=(.78, 1.3))]
                            + [plane(n, d, y=(-1.15, -.90), z=(.25, .82)) for n, d in jp], bead_route)

        def bead(pts):
            if s < 0:
                surface_line(mb, flip(pts), trim)
                return
            tmp = fc.MeshBuilder()
            surface_line(tmp, pts, trim)
            feed(tmp, bead_cut)
        surface_line(mb, flip(side_trace(.93, .27)), trim)
        bead(side_trace(-.34, .27))
        # the rear door carries the fixed quarter glass: its rear edge doglegs over the arch
        rear_edge = [(body_x_at_z(-.92, z) + .0016, -.92, z) for z in (.27, .45, .60)]
        rear_edge += [(body_x_at_z(-1.13, .80) + .0016, -1.13, .80)]
        rear_edge += [p for p in side_trace(-1.13, .80)[1:]]
        bx, bz = belt(-1.13)
        px, pz = p_point(-1.13)
        if not CONVERTIBLE:
            rear_edge.append((bx + (px - bx) * .67 + .002, -1.13, bz + (pz - bz) * .67 + .001))
        bead(rear_edge)
        bead([(body_x_at_z(yy, .27) + .0016, yy, .27) for yy in [.93 - 1.85 * k / 20 for k in range(21)]])
        hood = [(belt(yy)[0] - .012, yy, body_top(yy, belt(yy)[0] - .012) + .0015)
                for yy in [YC + .09 + (F - .01 - YC - .09) * k / 16 for k in range(17)]]
        surface_line(mb, flip(hood), trim)
        for hy, hz in ((-.22, .785), (-.84, .785)):
            hx = body_x_at_z(hy, hz)
            hb = dm if s > 0 and hy < DOOR_FRONT else mb
            rbox(hb, (s*(hx+.002), hy, hz), (.006,.148,.030), .003, trim)
            rbox(hb, (s*(hx+.006), hy, hz), (.008,.138,.023), .004, bright)
        # mirror: sail mount, arm, a squared graphite housing, mirror face toward the rear
        rbox(mb, (s * .875, .878, .962), (.03, .09, .05), .012, trim, seg=1)
        mb.cyl_between((s * .885, .875, .968), (s * .94, .858, .99), .013, 6, trim)
        rbox(mb, (s * 1.005, .848, 1.0), (.165, .081, .071), .028, paint)
        rbox(mb, (s * 1.007, .806, 1.0), (.142, .004, .052), .012, bright, seg=1)
    fuel = [(-1.86, .76), (-2.03, .76), (-2.03, .87), (-1.86, .87), (-1.86, .76)]
    surface_line(mb, [(body_x_at_z(yy, z) + .0016, yy, z) for yy, z in fuel], trim, .0022)

    def ws_z(x, yy):
        zone, base, t = gh_params(yy)
        xb = belt(YC)[0] - BAND
        u = max(-1.0, min(1.0, x / (xb + (RW - BAND - xb) * t)))
        return top_point(yy, u)[1]

    for x0, x1, pv in ((-.66, -.06, -.34), (.04, .58, .30)):
        y0, y1 = YC - .035, YC - .045
        mb.cyl_between((x0, y0, ws_z(x0, y0) + .014), (x1, y1, ws_z(x1, y1) + .014), .0055, 6, trim)
        mid = (x0 + x1) / 2
        mb.cyl_between((pv, YC + .05, body_top(YC + .05, pv) + .01), (mid, YC - .04, ws_z(mid, YC - .04) + .02),
                       .006, 6, trim)

    # ---- wheel tubs: dark liners and inner walls behind every opening
    for ya in (AXLE, -AXLE):
        for s in (1, -1):
            mb.push(Matrix.Translation((s * .80, ya, ARCH_Z)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'))
            mb.lathe([(ARCH_R - .006, -.137), (ARCH_R - .006, .137)], 24, under, arc=(math.pi / 2, 3 * math.pi / 2))
            mb.pop()
            wall = [(s * .663, ya + (ARCH_R - .006) * math.cos(a), ARCH_Z + (ARCH_R - .006) * math.sin(a))
                    for a in [k * math.pi / 16 for k in range(17)]]
            mb.poly_n(wall, under, (-s, 0, 0))

    finish_door(mb, dm, lower_skin, m)
    close_builder(mb, CUTS)
    close_builder(dm, CUTS, HINGE)
    body = V.weld(mb).build('body', parent=root, sharp_angle=44)
    door = V.weld(dm).build('door_RR', parent=root, location=HINGE, sharp_angle=44)
    door['door'] = 'RR'
    door['hingeAxis'] = [0, 1, 0]
    door['closedAngle'] = 0.0
    door['openAngle'] = round(math.radians(DOOR_OPEN_DEG), 4)
    door['openAngleDeg'] = DOOR_OPEN_DEG
    door['boardPoint'] = board_point(math.radians(DOOR_OPEN_DEG), min(v[0] for v in dm.verts))
    door['seatPoint'] = cabin['rearRight']['hip']            # the seated fare's hip (root extras.cabin)
    return body


def build_roadster(root, m, cabin):
    """Open two-seat roadster. Cross sections describe the bonnet, hips and deck in metres."""
    shell, door = fc.MeshBuilder(), fc.MeshBuilder()
    hinge=(.948, .48, SILL_Z)
    door.push(Matrix.Translation(tuple(-n for n in hinge)))
    paint, trim, glass = m['paint'], m['trim'], m['glass']
    right = cabin['frontRight']
    stations = [
        # fore/aft, half width, lower sill, wing crest, centre skin
        (2.32,.76,.258,.656,.674),(2.24,.80,.223,.703,.707),(2.09,.850,.192,.756,.735),
        (1.77,.900,.177,.812,.768),(1.38,.930,.171,.875,.802),(1.04,.908,.166,.885,.836),
        (.68,.880,.170,.868,.883),(.47,.880,.183,.882,.905),(.20,.870,.188,.896,.899),
        (-.20,.860,.189,.908,.901),(-.70,.916,.182,.933,.905),(-1.08,.939,.178,.950,.920),
        (-1.35,.948,.177,.969,.924),(-1.64,.939,.181,.956,.923),(-1.95,.924,.187,.917,.904),
        (-2.15,.900,.197,.866,.872),(-2.28,.847,.238,.821,.854),(-2.35,.80,.286,.805,.838)]
    fore, stern = stations[0][0], stations[-1][0]
    def shape(y):
        return smooth_table(stations, y)
    def shifted_y(x,y,z=None):
        # Horizontal corner wrap and a bumper returning under the exhaust/splitter.
        nose=max(0,(y-1.72)/.60)**2
        tail=max(0,(-y-1.76)/.59)**2
        across=abs(x)/.86
        under=max(0,(.63-z)/.39)**1.32 if z is not None else 0
        return y - nose*(.33*across**3.2+.155*under) + tail*(.37*across**3.0+.185*under)
    def deck(y, u):
        w, _, crest, h = shape(y)
        f = abs(u)
        crown = .056*math.exp(-((f-.39)/.29)**2)*max(0,1-abs(y-1.25)/1.0)
        shoulders = .035*math.exp(-((f-.75)/.18)**2)
        if -1.18 <= y <= .47 and f >= .83:
            edge=max(f*w, .802+(w-.802)*(f-.83)/.17)
            x=math.copysign(edge,u)
            height=crest+(.934-crest)*math.exp(-((y+.70)/.21)**2)
            return (x,shifted_y(x,y),height-.016*(1-f)/.17)
        return (u*w,shifted_y(u*w,y),h+(crest-h)*f**1.9+crown+shoulders)
    def side_at(y, i):
        w, base, crest, _ = shape(y)
        base=arch_floor(y,base)
        x,z=[(.77,base),(.9,base+.012),(.97,base+.037),(.994,base+(crest-base)*.26),
             (1.,base+(crest-base)*.62),(.999,crest-.043),(.987,crest-.011),(1.,crest)][i]
        return (w*x,shifted_y(w*x,y,z),z)
    ys=dedupe({y for y,*_ in stations}|{fore+(stern-fore)*i/120 for i in range(121)}
              |{a+ARCH_R*math.cos(k*math.pi/32) for a in [AXLE,-AXLE] for k in range(33)}
              |{.47,-1.18, .46,-1.19})
    def mirrored(p,s): return (s*p[0],p[1],p[2])
    for s in (-1,1):
        for y,j in zip(ys,ys[1:]):
            mid=(y+j)/2
            for i in range(7):
                dest=door if s==1 and -1.18<mid<.47 else shell
                a,b,c,d=side_at(y,i),side_at(j,i),side_at(j,i+1),side_at(y,i+1)
                dest.poly_n([mirrored(q,s) for q in (a,b,c,d)],trim if i<2 else paint,(s,0,.1),smooth=True)
            inside=-1.18<mid<.47
            for u,v in zip([0,.17,.36,.54,.70,.83,.92],[.17,.36,.54,.70,.83,.92,1]):
                if inside and u<.83: continue
                dest=door if inside and s==1 else shell
                dest.poly_n([deck(y,s*u),deck(j,s*u),deck(j,s*v),deck(y,s*v)],trim if inside and u==.83 else paint,(0,0,1),smooth=True)
        # Rounded body/rail inside face and continuous rocker blade.
        edge=[deck(y,.83*s) for y in ys if -1.18<=y<=.47]
        rail=door if s==1 else shell
        for a,b in zip(edge,edge[1:]):
            rail.poly_n([a,b,(b[0]*.98,b[1],.30),(a[0]*.98,a[1],.30)],m['interior'],(-s,0,0))
        seam=[(s*side_at(y,4)[0]+s*.001,shifted_y(side_at(y,4)[0],y),z) for y,z in
              [(.45,.858),(.414,.70),(.34,.37),(.19,.311),(-.81,.318),(-1.04,.393),(-1.10,.60),(-1.14,.914)]]
        surface_line(rail,seam,trim,.0032)
        rbox(rail,(s*.916,-.69,.824),(.014,.132,.021),.005,trim)
        for a in (AXLE,-AXLE):
            for k in range(24):
                p0=k*math.pi/24;p1=(k+1)*math.pi/24
                ys0=[a+ARCH_R*math.cos(v) for v in [p0,p1]]
                zs0=[ARCH_Z+ARCH_R*math.sin(v) for v in [p0,p1]]
                shell.poly_n([(s*shape(yy)[0]*f,yy,zz) for yy,zz,f in
                              [(ys0[0],zs0[0],.98),(ys0[1],zs0[1],.98),(ys0[1],zs0[1],.70),(ys0[0],zs0[0],.70)]],m['under'],(0,0,-1))
    shell.box(-.69,-1.25,.189,.69,1.2,.215,m['under'])
    shell.box(-.733,-1.17,.255,.733,.46,.270,m['interior'])
    def facepoint(y,x,z,offset=0):
        return (x, shifted_y(x,y,z)+(1 if y>0 else -1)*offset,z)
    for y,face in [(fore,1),(stern,-1)]:
        rim=[side_at(y,i) for i in range(8)]
        def cap(u,band):
            x,_,z=rim[band]
            top=deck(y,u)
            if band==7: return top
            # Follow the crest across the width as the fascia meets the upper skin.
            centre_delta=top[2]-rim[-1][2]
            return facepoint(y,x*u,z+centre_delta*(band/7)**3)
        for k in range(32):
            u,v=-1+2*k/32,-1+2*(k+1)/32
            for band in range(7):
                shell.poly_n([cap(u,band),cap(v,band),cap(v,band+1),cap(u,band+1)],paint,(0,face,0),smooth=True)

    # The grille, lights and lettering follow the curvature of the fascia.
    def panel(y, outline,mat,offset):
        # Tessellate the badge and lens onto the convex fascia. A single triangle
        # fan cuts through the body at the center of a broad inset.
        lo,hi=min(x for x,z in outline),max(x for x,z in outline)
        slices=sorted(set([x for x,z in outline]+[lo+(hi-lo)*i/24 for i in range(25)]))
        def limits(x):
            cuts=[]
            for (u,a),(v,b) in zip(outline,outline[1:]+outline[:1]):
                if min(u,v)-1e-8<=x<=max(u,v)+1e-8:
                    if abs(v-u)>1e-8: cuts.append(a+(b-a)*(x-u)/(v-u))
                    else: cuts.extend([a,b])
            return min(cuts),max(cuts)
        for x0,x1 in zip(slices,slices[1:]):
            if x1-x0<.0001: continue
            a,b=limits(x0); c,d=limits(x1)
            # The lower bumper tucks under in height as well as wrapping in plan.
            rows=max(1,math.ceil(max(b-a,d-c)/.025))
            for row in range(rows):
                t,u=row/rows,(row+1)/rows
                pts=[facepoint(y,x0,a+(b-a)*t,offset),facepoint(y,x1,c+(d-c)*t,offset)]
                if d-c>.00001: pts.append(facepoint(y,x1,c+(d-c)*u,offset))
                if b-a>.00001: pts.append(facepoint(y,x0,a+(b-a)*u,offset))
                if len(pts)>2: shell.poly_n(pts,mat,(0,1 if y>0 else -1,0),smooth=True)
    def trimline(y, coords,mat,offset,radius):
        polyline(shell,[facepoint(y,x,z,offset) for x,z in coords],radius,mat,6)
    grille=[(-.525,.532),(-.495,.591),(-.38,.615),(0,.621),(.38,.615),(.495,.591),(.525,.532),(.477,.373),
            (.410,.326),(.27,.304),(0,.300),(-.27,.304),(-.410,.326),(-.477,.373)]
    panel(fore,grille,trim,.010);trimline(fore,grille+[grille[0]],m['graphite'],.020,.013)
    # A staggered open-looking diamond insert within the tapered grille.
    for j in range(6):
        z=.325+j*.046
        for i in range(-9,10):
            x=(i+(j%2)/2)*.052
            if abs(x)>.388+.09*math.sin((z-.31)/.31*math.pi):continue
            trimline(fore,[(x-.026,z+.011),(x,z+.035),(x+.026,z+.011)],m['graphite'],.021,.0019)
    for s in (-1,1):
        def P(points): return [(s*x,z) for x,z in points]
        panel(fore,P([(.558,.335),(.574,.445),(.728,.48),(.765,.438),(.74,.324)]),trim,.015)
        for j in range(3):trimline(fore,P([(.59,.347+j*.028),(.731,.353+j*.028)]),m['graphite'],.027,.004)
        # Narrow swept lenses and a continuous lower J-shaped light guide.
        panel(fore,P([(.462,.631),(.562,.686),(.723,.706),(.758,.685),(.718,.629),(.526,.609)]),trim,.019)
        trimline(fore,P([(.50,.633),(.54,.624),(.688,.646),(.729,.669)]),m['head'],.029,.010)
        for k in range(2):
            x=.595+k*.073
            shell.cyl_between(facepoint(fore,s*x,.660,.019),facepoint(fore,s*x,.660,.034),.023,12,m['clear'])
        # The headlamp housing continues over each wing and narrows towards the arch.
        def upperLens(t,v):
            y=fore-.495*t
            lo=.668+.22*t; hi=.975-.065*t
            x,fy,z=deck(y,s*(lo+(hi-lo)*v))
            return (x,fy,z+.006)
        for i in range(16):
            t,u=i/16,(i+1)/16
            shell.poly_n([upperLens(t,0),upperLens(t,1),upperLens(u,1),upperLens(u,0)],m['graphite'],(0,0,1),smooth=True)
        for inset in [.18,.83]:
            run=[upperLens(i/18,inset) for i in range(19)]
            polyline(shell,[(x,y,z+.003) for x,y,z in run],.005,m['head'],6)
        # A dark vent sits immediately behind the front arch, picking up the side swage.
        vent=[(.55,.71),(.62,.745),(.92,.754),(.888,.716),(.635,.690)]
        def wingVent(y,z,offset):
            side=[side_at(y,i) for i in range(8)]
            for a,b in zip(side,side[1:]):
                if a[2]<=z<=b[2] and b[2]>a[2]:
                    return (s*(a[0]+(b[0]-a[0])*(z-a[2])/(b[2]-a[2])+offset),y,z)
            return (s*(side[-1][0]+offset),y,z)
        shell.poly_n([wingVent(y,z,.004) for y,z in vent],trim,(s,0,0))
        polyline(shell,[wingVent(y,z,.006) for y,z in [(.60,.715),(.69,.731),(.87,.737)]],.004,m['graphite'],6)
        # Lens stations run along the rear quarter. The optic faces follow the
        # curved steel below them, with a gasket, ruby reflector and domed guides.
        lens_sections = [
            # x, top, lower edge, centre of the running-light guide
            (.165,.744,.737,.741), (.225,.762,.733,.750), (.314,.782,.734,.767),
            (.397,.798,.726,.782), (.448,.802,.704,.778), (.492,.804,.695,.756),
            (.536,.806,.697,.742), (.578,.808,.715,.749), (.625,.809,.743,.775),
            (.676,.805,.757,.783), (.731,.797,.761,.781), (.779,.789,.772,.781),
        ]
        def optical_strip(x0, x1, sections, material, offset, height, relief):
            # Three facets across the face catch different reflections as the car turns.
            n = max(3, math.ceil((x1-x0)/.018))
            def profile(x):
                lo, hi = sections(x)
                h = max(.0003, (hi-lo)*height)
                mid = (hi+lo)/2
                return [facepoint(stern,s*x,mid+h*v,offset+relief*b)
                        for v,b in [(-.5,0),(-.28,.85),(.16,1),(.5,0)]]
            a = profile(x0)
            for k in range(1, n+1):
                b = profile(x0 + (x1-x0)*k/n)
                for j in range(3):
                    shell.poly_n([a[j],b[j],b[j+1],a[j+1]], material,(0,-1,0),smooth=True)
                a=b
        def outline(x):
            top,bottom,_ = smooth_table(lens_sections,x)
            return bottom,top
        def guide(x):
            top,bottom,z = smooth_table(lens_sections,x)
            h = min(.021, (top-bottom)*.49)
            return z-h/2,z+h/2
        optical_strip(.165,.779,outline,trim,.012,1.12,.003)
        optical_strip(.170,.776,outline,m['ruby'],.018,.94,.006)
        optical_strip(.176,.772,guide,m['tail'],.030,.87,.0045)
        def reflex(x):
            top,bottom,z = smooth_table(lens_sections,x)
            return bottom+.004, bottom+(z-bottom)*.43
        optical_strip(.383,.642,reflex,m['red_dark'],.026,.78,.003)
        # The clear injection-moulded shell carries a moving sky reflection over the internals.
        optical_strip(.171,.777,outline,m['tail_cover'],.038,.98,.012)
        # Six separate reflector chambers above the scallop. The dark separators
        # and silver lower rims stay visible when the red stop emitters come on.
        for i in range(6):
            x0=.406+i*.035
            def chamber(x):
                top,bottom,z = smooth_table(lens_sections,x)
                return min(top-.013,z+.014),top-.006
            optical_strip(x0,x0+.0295,chamber,m['graphite'],.028,1.16,.002)
            optical_strip(x0+.001,x0+.0285,chamber,m['stop'],.033,.82,.004)
        def reverse_optic(x):
            _,bottom,_ = smooth_table(lens_sections,x)
            return bottom+.005,bottom+.015
        optical_strip(.29,.395,reverse_optic,m['reverse'],.029,1,.003)
        optical_strip(.657,.742,reverse_optic,m['amber'],.029,.72,.002)
        panel(stern,P([(.352,.332),(.506,.376),(.682,.379),(.754,.34),(.744,.286),(.41,.278)]),trim,.010)
        for x in [.52,.63]:
            pt=facepoint(stern,s*x,.322,.025)
            shell.cyl_between(pt,(pt[0],pt[1]-.067,pt[2]),.045,20,m['bright'])
            shell.cyl_between((pt[0],pt[1]-.0675,pt[2]),(pt[0],pt[1]-.069,pt[2]),.034,20,trim)
        # The bonnet creases turn from the grille back toward the windscreen.
        for f in [.52,.84]:
            pts=[deck(.505+t*(fore-.505),s*(f+(1-t)*(.08 if f<.6 else -.04))) for t in [i/32 for i in range(33)]]
            if f>.8: surface_line(shell,[(x,y,z+.002) for x,y,z in pts],trim,.0024)
        for k in range(4):
            pts=[deck(.93+k*.041,s*u) for u in [.51,.56,.60,.64]]
            surface_line(shell,[(x,y,z+.003) for x,y,z in pts],m['graphite'],.006)
    plate(shell,facepoint(stern,0,.554,.024),-1,(m['plate'],m['ink'],m['amber'],m['bright']))
    panel(stern,[(-.78,.426),(-.72,.459),(-.47,.445),(-.28,.407),(.28,.407),(.47,.445),(.72,.459),(.78,.426),(.77,.30),(.48,.253),(-.48,.253),(-.77,.30)],m['graphite'],.014)
    panel(stern,[(-.219,.627),(.219,.627),(.23,.50),(.192,.46),(-.192,.46),(-.23,.50)],m['graphite'],.009)
    trimline(stern,[(-.74,.289),(-.43,.243),(0,.238),(.43,.243),(.74,.289)],trim,.017,.022)
    for x in (-.32,-.16,0,.16,.32):
        _,recess,_=facepoint(stern,x,.271)
        rbox(shell,(x,recess+.045,.264),(.017,.103,.058),.006,trim)
    trimline(fore,[(-.76,.286),(-.51,.259),(0,.241),(.51,.259),(.76,.286)],trim,.020,.021)

    # Compound windscreen: its header is behind the base, with a wraparound at both ends.
    def screen(u,t):
        return (u*(.784-.096*t), .47 - .685*t - .107*u*u, .917 + .392*t + .050*(1-u*u)*t)
    us=[-1+i/12 for i in range(25)]
    for u,v in zip(us,us[1:]):
        for i in range(4):
            t=i/4;t1=(i+1)/4
            shell.poly_n([screen(u,t),screen(v,t),screen(v,t1),screen(u,t1)],glass,(0,1,1),smooth=True)
    for t in (0,1):polyline(shell,[screen(u,t) for u in us],.018 if t else .021,trim)
    for s in (-1,1):
        p=[screen(s,k/10) for k in range(11)]
        polyline(shell,p,.029,paint);polyline(shell,[(x*.987,y-.005,z) for x,y,z in p],.013,trim)
        rbox(shell,(s*.57,.452,.916),(.322,.021,.016),.006,trim,rot=(0,0,s*.16))
        shell.cyl_between((s*.851,.288,.865),(s*.961,.242,.935),.023,8,trim)
        rbox(shell,(s*1.005,.20,.946),(.150,.156,.075),.029,paint)
        rbox(shell,(s*1.005,.126,.945),(.126,.008,.052),.015,m['bright'])
    driverShift=Vector((0,-.78,-.14))
    rbox(shell,(0,.345,.859),(1.45,.21,.110),.037,m['interior'])
    rbox(shell,(-.37,.60+driverShift.y,1.012+driverShift.z),(.35,.16,.09),.025,m['interior'])
    rbox(shell,(.12,.66+driverShift.y,1.02+driverShift.z),(.19,.075,.065),.011,trim)
    shell.cyl_between(Vector(SW_C)+driverShift,Vector(SW_COLUMN_END)+driverShift,.025,9,trim)
    shell.cyl_between((0,-.197,1.321),(0,-.209,1.266),.007,8,trim)
    rbox(shell,(0,-.208,1.251),(.205,.046,.061),.014,trim)
    rbox(shell,(0,-.69,.395),(.19,.875,.243),.043,m['interior'])
    rbox(shell,(0,-.80,.517),(.15,.29,.065),.021,m['upholstery'])
    rbox(shell,(0,-.454,.548),(.062,.082,.074),.021,m['graphite'])
    for s in (-1,1):
        # Bucket bases, back and wings. The curbside cushion follows the hip/floor used by the vault.
        x=-.37 if s<0 else .43
        dz=.073 if s<0 else 0
        c=cushion_frame()
        center=Vector(c['centre']);center.x=x;center.z+=dz
        bucket=fc.MeshBuilder()
        rbox(bucket,center,(.496,c['length'],CUSH_T),.040,m['upholstery'],rot=(math.radians(CUSH_DEG),0,0))
        for edge in (-1,1):
            rbox(bucket,(x+edge*.214,-.682,.447+dz),(.084,.412,.109),.039,m['upholstery'],rot=(math.radians(8),0,0))
        for i in range(7):
            y=-.84+i*.050
            rbox(bucket,(x,y,cushion_top(y)+dz+.001),(.318,.006,.004),.001,m['piping'],seg=1)
        backZ=.690+dz
        rbox(bucket,(x,-.969,backZ),(.475,.10,.638),.046,m['upholstery'],rot=(math.radians(11),0,0))
        rbox(bucket,(x,-.926,backZ),(.307,.044,.52),.021,m['insert'],rot=(math.radians(11),0,0))
        for i in range(7):
            z=backZ-.198+i*.059
            rbox(bucket,(x,-.901-(z-backZ)*.196,z),(.285,.010,.007),.003,m['piping'])
        for edge in (-1,1):
            rbox(bucket,(x+edge*.205,-.914,.724+dz),(.083,.144,.48),.037,m['upholstery'],rot=(.19,0,0))
        rbox(bucket,(x,-1.065,1.112+dz),(.263,.116,.213),.039,m['upholstery'],rot=(.16,0,0))
        V.weld(bucket).build('bucket_driver' if s<0 else 'bucket_passenger',parent=root,sharp_angle=43)
        pts=[(x-.175,-1.178,.943),(x-.156,-1.195,1.142),(x-.101,-1.212,1.218),(x+.10,-1.212,1.218),(x+.156,-1.195,1.142),(x+.175,-1.178,.943)]
        polyline(shell,pts,.025,m['bright'],8)
        # Weather-sealed lidar heads on brackets, one on either wing. These are separate from the mirrors.
        sensor=fc.MeshBuilder();px=s*.890;py=.72
        sensor.cyl_between((s*.788,py,.850),(px,py,.907),.022,10,m['graphite'])
        for low,high,r,mat in [(.897,.923,.071,m['graphite']),(.923,.939,.063,m['bright']),(.939,.996,.064,m['glassSensor'] ),(.996,1.011,.066,m['graphite']),(1.011,1.019,.052,m['bright'])]:
            sensor.cyl_between((px,py,low),(px,py,high),r,20,mat)
        sensor.cyl_between((px,py,.952),(px,py,.958),.065,20,m['sensorBand'])
        V.weld(sensor).build('lidar_left' if s<0 else 'lidar_right',parent=root,sharp_angle=50)

        # Original stencil lettering, molded directly onto each curved door skin.
        letters={'T':[((0,1),(1,1)),((.5,1),(.5,0))],
                 'A':[((0,0),(.45,1)),((.45,1),(.55,1)),((.55,1),(1,0)),((.23,.42),(.77,.42))],
                 'X':[((0,0),(1,1)),((1,0),(0,1))],
                 'I':[((.5,1),(.5,0)),((.16,1),(.84,1)),((.16,0),(.84,0))]}
        def stampx(y,z):
            p=[side_at(y,i) for i in range(5)]
            for a,b in zip(p,p[1:]):
                if a[2]<=z<=b[2]: return a[0]+(b[0]-a[0])*(z-a[2])/(b[2]-a[2])
            return p[-1][0]
        ink=m['livery']
        for idx,ch in enumerate('TAXI'):
            for (xa,za),(xb,zb) in letters[ch]:
                def glyph(x,z):
                    return Vector((-.34+s*((idx-1.5)*.175+(x-.5)*.128+z*.026), .537+z*.170))
                a,b=glyph(xa,za),glyph(xb,zb); direction=(b-a).normalized()
                normal=Vector((-direction.y,direction.x))*.012
                a-=direction*.008;b+=direction*.008
                quad=[(s*(stampx(y,z)+.0035),y,z) for y,z in [a-normal,b-normal,b+normal,a+normal]]
                (door if s==1 else shell).poly_n(quad,ink,(s,0,0))
        for k in range(17):
            y=-.69+k*.052
            for j in (0,1):
                if (j+k)%2:continue
                z=.481+j*.021
                quad=[(s*(stampx(y+dy,z+dz)+.003),y+dy,z+dz) for dy,dz in [(-.025,-.010),(.025,-.010),(.025,.010),(-.025,.010)]]
                (door if s==1 else shell).poly_n(quad,ink,(s,0,0))

    # Rear stamp above the plate, projected onto the tail between the lamps.
    for idx,ch in enumerate('TAXI'):
        for start,end in letters[ch]:
            def tail_mark(point):
                x,z=point
                return Vector(((idx-1.5)*.066+(x-.5)*.046+z*.008, .656+z*.065))
            a,b=tail_mark(start),tail_mark(end)
            d=(b-a).normalized()
            normal=Vector((-d.y,d.x))*.0045
            a-=d*.002
            b+=d*.002
            shell.poly_n([facepoint(stern,p.x,p.y,.007) for p in [a-normal,b-normal,b+normal,a+normal]],ink,(0,-1,0))

    for u,v in zip(us,us[1:]):
        a=deck(-1.18,u*.83);b=deck(-1.18,v*.83)
        shell.poly_n([a,b,(b[0],-1.18,.30),(a[0],-1.18,.30)],m['interior'],(0,1,0))
    # Rolled trailing edge of the deck lid, with a narrow shut line at both quarters.
    for s in (-1,1):
        line=[deck(y,s*f) for y,f in [(-1.37,.60),(-1.51,.64),(-1.80,.65),(-2.03,.655),(-2.18,.64),(-2.21,.57)]]
        surface_line(shell,[(x,y,z+.003) for x,y,z in line],trim,.0027)
    for i in range(28):
        a=-.67+1.34*i/28; b=-.67+1.34*(i+1)/28
        def lip(u,y,rise):
            x,yy,z=deck(y,u)
            return (x,yy,z+rise*(1-(abs(u)/.67)**4))
        shell.poly_n([lip(a,-2.12,.001),lip(b,-2.12,.001),lip(b,-2.25,.021),lip(a,-2.25,.021)],paint,(0,0,1),smooth=True)
        shell.poly_n([lip(a,-2.25,.021),lip(b,-2.25,.021),lip(b,-2.28,.001),lip(a,-2.28,.001)],trim,(0,-1,1),smooth=True)
    _,stopY,stopZ=deck(-2.25,0)
    rbox(shell,(0,stopY+.005,stopZ+.018),(.34,.029,.021),.005,trim)
    # A flush, brake-only strip in the deck-lid lip with lens dividers.
    rbox(shell,(0,stopY-.012,stopZ+.019),(.314,.008,.016),.003,m['ruby'])
    for i in range(10):
        rbox(shell,((i-4.5)*.0307,stopY-.018,stopZ+.019),(.0292,.006,.010),
             .002,m['stop_center'],seg=1)
    V.weld(shell).build('body',parent=root,sharp_angle=52)
    moving=V.weld(door).build('door_FR',parent=root,location=hinge,sharp_angle=50)
    moving['door']='FR'; moving['hingeAxis']=[0,1,0]; moving['openAngle']=round(math.radians(DOOR_OPEN_DEG),4)
    moving['boardPoint']=[1.33,0,1.08];moving['seatPoint']=right['hip'];moving['openAngleDeg']=DOOR_OPEN_DEG
    moving['closedAngle']=0


def build_steering_wheel(root, m):
    """The rim (exactly the first builds' polyline), a hub and two spokes as node steering_wheel.
    Its origin is the rim centre and its rest rotation is a pure tilt about X, so the node's local
    glTF +Z is the column axis (toward the driver), +X is 3 o'clock and +Y is 12 o'clock. The
    column stays in the body. Steering turns the node about local +Z only."""
    c, n = Vector(SW_C), Vector(SW_N).normalized()
    e1 = Vector((1, 0, 0))
    e2 = n.cross(e1).normalized()
    R = Matrix((e1, -n, e2)).transposed()          # Blender local X, Y, Z (glTF +X, -Z, +Y)
    frame = Matrix.Translation(c) @ R.to_4x4()
    sw = fc.MeshBuilder()
    sw.push(frame.inverted())                      # build in the cab frame, store about the pivot
    rim_pts = [tuple(c + (e1 * math.cos(a) + e2 * math.sin(a)) * SW_R) for a in [k * math.pi / 8 for k in range(17)]]
    polyline(sw, rim_pts, SW_TUBE, m['trim'], seg=6)
    sw.cyl_between(tuple(c - n * .008), tuple(c + n * .026), .05, 16, m['graphite'])        # hub (horn pad)
    for deg in SW_SPOKES:
        a = math.radians(deg)
        d = e1 * math.cos(a) + e2 * math.sin(a)
        sw.cyl_between(tuple(c + d * .045 + n * .012), tuple(c + d * (SW_R - .008)), .0095, 6, m['trim'])
    sw.pop()
    ob = V.weld(sw).build('steering_wheel', parent=root, location=tuple(c), sharp_angle=44)
    ob.rotation_mode = 'XYZ'
    ob.rotation_euler = R.to_euler('XYZ')
    tilt = math.atan2(-n.z, -n.y)                  # rotation about X: Blender -Y onto the axis
    axis_gl = [round(n.x, 4), round(n.z, 4), round(-n.y, 4)]
    ob['steeringWheel'] = True
    ob['pivot'] = gl(c)
    ob['steerAxis'] = [0, 0, 1]
    ob['steerAxisModel'] = axis_gl
    ob['restTiltX'] = round(tilt, 6)
    ob['radPerSteer'] = SW_PER_STEER
    ob['maxSteer'] = SW_MAX_STEER
    ob['maxTurnRad'] = round(abs(SW_PER_STEER) * SW_MAX_STEER, 4)
    ob['rimRadius'] = SW_R
    ob['rimTube'] = SW_TUBE
    ob['spokesDeg'] = list(SW_SPOKES)
    ob['columnInBody'] = [gl(c), gl(SW_COLUMN_END)]      # the fixed column (part of body), for reference
    ob['rule'] = ('rotation.z = radPerSteer * car.steer (rad, about local +Z, the column, pointing at the '
                  'driver). +Z turns the rim counter-clockwise as the driver sees it, so a right turn '
                  '(car.steer > 0) turns it clockwise. Rim angle 0 is local +X (3 o\'clock), PI/2 is +Y (12 o\'clock).')
    return ob


def finish_door(mb, dm, lower_skin, m):
    """Below the belt: the door's shut faces, window ledge and card; on the body, the painted
    jambs and sill and the rear footwell they open onto, with the bench a fare sits on."""
    paint, interior, upholstery = m['paint'], m['interior'], m['upholstery']
    bright, graphite = m['bright'], m['graphite']
    fixed = close_t_junctions([pts for pts, _ in lower_skin], CUTS)
    edges = boundary([(pts, mat) for pts, (_, mat) in zip(fixed, lower_skin)])
    # The rear shut faces lean forward inboard; near the rear corners the sill and the ledge
    # take the same inner line, so the card outline never doubles back on itself.
    rear_line = sorted({_key(p): jamb_inner(p) for a, b, _ in edges for p in (a, b) if on_rear_edge(p)}.values(),
                       key=lambda q: q[2])

    def rear_y(z):
        if z <= rear_line[0][2]:
            return rear_line[0][1]
        for q0, q1 in zip(rear_line, rear_line[1:]):
            if z <= q1[2]:
                return q0[1] + (q1[1] - q0[1]) * (z - q0[2]) / (q1[2] - q0[2])
        return rear_line[-1][1]

    def jamb_q(p):
        x, y, z = jamb_inner(p)
        return (x, max(y, rear_y(z)) if p[1] < -.6 else y, z)

    def door_q(p):                                 # the door's bottom face rises 8 mm inboard
        x, y, z = jamb_q(p)
        z = max(z, SILL_Z + .008)
        return (x, max(y, rear_y(z)) if p[1] < -.6 else y, z)

    def at_belt(p):
        bx, bz = belt(p[1])
        return abs(p[0] - bx) < 2e-3 and abs(p[2] - bz) < 2e-3

    for a, b, out in edges:
        top = at_belt(a) and at_belt(b)
        rim(dm, a, b, door_q(a), door_q(b), interior if top else paint, out)
        if not top:
            rim(mb, a, b, jamb_q(a), jamb_q(b), paint, neg(out))
    loop = []
    for p in ordered_loop(edges):                   # the door card (the clamps can repeat a point)
        q = door_q(p)
        if not loop or _key(q) != _key(loop[-1]):
            loop.append(q)
    fill(dm, loop[:-1] if _key(loop[-1]) == _key(loop[0]) else loop, interior, (-1, 0, 0))

    def card(sink, s):
        """Door-card trim: an upholstered insert, an armrest and the release lever."""
        rbox(sink, (s * (X_IN - .002), -.63, .60), (.008, .40, .28), .004, upholstery, seg=1)
        rbox(sink, (s * (X_IN - .032), -.63, .64), (.064, .34, .05), .018, upholstery)
        rbox(sink, (s * (X_IN - .008), -.43, .74), (.014, .075, .022), .005, bright, seg=1)

    card(dm, 1)
    card(mb, -1)                                   # the street-side rear door, seen across
    bx, bz = belt(-1.04)
    dm.cyl_between((bx - .028, -1.04, bz - .004), (bx - .028, -1.04, bz + .028), .0055, 8, bright)  # lock knob

    def top_at(y, x):                              # the belt-height floor kept round the footwell
        return body_top(y, x) + .002

    # The side trims stop at the rear wheel tub (its liner sits at ARCH_R - .006 round the axle).
    ty, tz, tr = -AXLE, ARCH_Z, ARCH_R - .002
    th0 = math.asin((SILL_Z - tz) / tr)

    def tub_arc(y_rear):
        """The tub outline from the floor up and back to y_rear, as (y, z)."""
        th1 = math.acos((y_rear - ty) / tr)
        return [(ty + tr * math.cos(t), tz + tr * math.sin(t))
                for t in [th0 + (th1 - th0) * k / 10 for k in range(11)]]

    # rear footwell: floor and mats running on under the front seats into a toe space, the
    # partition behind the front seats, the side trims. Behind the driver (x < 0) the toe space is
    # the first build's (front wall TOE_Y_L, roof TOE_Z_L), clear of the driver's seat. On the
    # fare's side (x > 0, under the empty front seat) the partition is open up to TOE_Z and a lower
    # toe pocket runs on under the front seat cushion, so shoes rest flat on the floor.
    TOE_Y_L, TOE_Z_L = -.05, .55
    floor_rear = floor_rear_y()
    for x0, x1, y_front in ((-X_IN, 0.0, TOE_Y_L), (0.0, X_IN, POCKET_Y)):
        mb.poly_n([(x0, y_front, SILL_Z), (x1, y_front, SILL_Z), (x1, floor_rear, SILL_Z),
                   (x0, floor_rear, SILL_Z)], interior, (0, 0, 1))
    mb.poly_n([(-X_IN, TOE_Y_L, TOE_Z_L), (0, TOE_Y_L, TOE_Z_L), (0, CABIN_FRONT, TOE_Z_L),
               (-X_IN, CABIN_FRONT, TOE_Z_L)], interior, (0, 0, -1))
    mb.poly_n([(-X_IN, TOE_Y_L, SILL_Z), (0, TOE_Y_L, SILL_Z), (0, TOE_Y_L, TOE_Z_L), (-X_IN, TOE_Y_L, TOE_Z_L)],
              interior, (0, -1, 0))
    mb.poly_n([(-X_IN, TOE_Y_L, SILL_Z), (-X_IN, CABIN_FRONT, SILL_Z), (-X_IN, CABIN_FRONT, TOE_Z_L),
               (-X_IN, TOE_Y_L, TOE_Z_L)], interior, (1, 0, 0))
    # the fare's side: the open partition bottom, the step under the front seat and the pocket
    mb.poly_n([(0, KNEE_Y, TOE_Z), (X_IN, KNEE_Y, TOE_Z), (X_IN, TOE_Y, TOE_Z), (0, TOE_Y, TOE_Z)],
              interior, (0, 0, -1))
    mb.poly_n([(0, TOE_Y, POCKET_Z), (X_IN, TOE_Y, POCKET_Z), (X_IN, TOE_Y, TOE_Z), (0, TOE_Y, TOE_Z)],
              interior, (0, -1, 0))
    mb.poly_n([(0, TOE_Y, POCKET_Z), (X_IN, TOE_Y, POCKET_Z), (X_IN, POCKET_Y, POCKET_Z), (0, POCKET_Y, POCKET_Z)],
              interior, (0, 0, -1))
    mb.poly_n([(0, POCKET_Y, SILL_Z), (X_IN, POCKET_Y, SILL_Z), (X_IN, POCKET_Y, POCKET_Z), (0, POCKET_Y, POCKET_Z)],
              interior, (0, -1, 0))
    pocket_side = [(CABIN_FRONT, SILL_Z), (POCKET_Y, SILL_Z), (POCKET_Y, POCKET_Z), (TOE_Y, POCKET_Z),
                   (TOE_Y, TOE_Z), (KNEE_Y, TOE_Z), (KNEE_Y, KNEE_TOP), (CABIN_FRONT, KNEE_TOP)]
    fill(mb, [(X_IN, y, z) for y, z in pocket_side], interior, (-1, 0, 0))
    fill(mb, [(0.0, y, z) for y, z in [(CABIN_FRONT, TOE_Z_L), (TOE_Y_L, TOE_Z_L), (TOE_Y_L, SILL_Z)]
              + pocket_side[1:]], interior, (1, 0, 0))
    mb.box(-.13, -.465, SILL_Z + .0002, -.67, -.11, SILL_Z + MAT_T, graphite)          # thin floor mats
    mb.box(.13, -.465, SILL_Z + .0002, .67, POCKET_Y - .012, SILL_Z + MAT_T, graphite)
    rbox(mb, (-.37, CABIN_FRONT - .012, .74), (.50, .024, .34), .02, upholstery, seg=1)
    rbox(mb, (.37, KNEE_Y - .006, .73), (.50, .012, .24), .006, upholstery, seg=1)    # knee-recess trim
    # the knee recess: the fare's half of the partition steps forward from CABIN_FRONT to KNEE_Y
    # below KNEE_TOP, as a front seat back's scooped rear panel does
    mb.poly_n([(0, CABIN_FRONT, KNEE_TOP), (X_IN, CABIN_FRONT, KNEE_TOP), (X_IN, KNEE_Y, KNEE_TOP), (0, KNEE_Y, KNEE_TOP)],
              interior, (0, 0, -1))
    mb.poly_n([(0, KNEE_Y, TOE_Z), (X_IN, KNEE_Y, TOE_Z), (X_IN, KNEE_Y, KNEE_TOP), (0, KNEE_Y, KNEE_TOP)],
              interior, (0, -1, 0))
    bw = belt(CABIN_FRONT)[0]
    xs = [X_IN] + [bw * f for f in (.8, .6, .4, .2)] + [0.0]
    for s, z_low in ((1, KNEE_TOP), (-1, TOE_Z_L)):  # the partition, each half down to its opening
        mb.poly_n([(s * x, CABIN_FRONT, top_at(CABIN_FRONT, s * x)) for x in xs]
                  + [(0.0, CABIN_FRONT, z_low), (s * X_IN, CABIN_FRONT, z_low)], interior, (0, -1, 0))
    mb.poly_n([(X_IN, CABIN_FRONT, SILL_Z), (X_IN, DOOR_FRONT, SILL_Z), (X_IN, DOOR_FRONT, top_at(DOOR_FRONT, X_IN)),
               (X_IN, CABIN_FRONT, top_at(CABIN_FRONT, X_IN))], interior, (-1, 0, 0))
    ys = [CABIN_FRONT + (-1.06 - CABIN_FRONT) * k / 6 for k in range(7)]
    fill(mb, [(-X_IN, y, top_at(y, -X_IN)) for y in ys]
         + [(-X_IN, y, z) for y, z in reversed(tub_arc(ys[-1]))] + [(-X_IN, ys[0], SILL_Z)], interior, (1, 0, 0))
    fill(mb, rear_line + [(X_IN, -1.16, top_at(-1.16, X_IN))] + [(X_IN, y, z) for y, z in reversed(tub_arc(-1.16))],
         interior, (-1, 0, 0))

    # the bench: a cushion that rises CUSH_DEG to its front edge, low enough for a tall fare's head
    # to clear the headliner, on a recessed plinth; and the back, reclined BACK_DEG, from inside the
    # cushion up to the top roll. The back is thin at its foot, where the floor pan rises over the
    # rear axle behind it, and its ends stay clear of the wheel tubs.
    cu = cushion_frame()
    rbox(mb, tuple(cu['centre']), (1.56, cu['length'], CUSH_T), .041, upholstery, rot=(math.radians(CUSH_DEG), 0, 0))
    rbox(mb, (0, -.70, .30), (1.52, .36, .06), .008, interior, seg=1)
    th = math.radians(BACK_DEG)
    up, back = Vector((0, -math.sin(th), math.cos(th))), Vector((0, -math.cos(th), -math.sin(th)))
    foot = Vector((0, *back_front(.33)))            # the back's front face, inside the cushion
    top = Vector((0, BACK_FOOT[0], BACK_FOOT[1])) + up * .52   # the door work's top edge, unchanged
    height = (top - foot).length
    rbox(mb, tuple(foot + up * (height / 2) + back * .0225), (1.56, .045, height), .02, upholstery,
         rot=(th, 0, 0))


def board_point(phi, dx, r=WALKER_R):
    """Where a walker of radius r stands to get in with the door at phi: the circle that fits
    between the body side and the swung door's most inboard plane (dx from the hinge), nearest
    the doorway. glTF model frame (x right, y up, z rear)."""
    hx, hy, _ = HINGE
    side_x = smooth_table(BODY, -.6)[0]
    c0 = (hx + dx * math.cos(phi), hy + dx * math.sin(phi))
    u = (math.sin(phi), -math.cos(phi))
    apex = (side_x, c0[1] + (side_x - c0[0]) / u[0] * u[1])
    bis = Vector((u[0], u[1] - 1)).normalized()
    d = r / math.sin(phi / 2)
    return [round(apex[0] + bis.x * d, 3), 0.0, round(-(apex[1] + bis.y * d), 3)]


def edit_glb_json(path, fn):
    """Rewrite a GLB's JSON chunk in place: fn(gltf) edits the parsed JSON; the binary is kept."""
    data = Path(path).read_bytes()
    n = struct.unpack_from('<I', data, 12)[0]
    gltf = json.loads(data[20:20 + n])
    rest = data[20 + n:]
    fn(gltf)
    js = json.dumps(gltf, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    head = struct.pack('<III', 0x46546C67, 2, 20 + len(js) + len(rest)) + struct.pack('<II', len(js), 0x4E4F534A)
    Path(path).write_bytes(head + js + rest)


def set_emissive_strength(path, strengths):
    """Ship named emissive materials switched off: KHR_materials_emissive_strength keeps the
    lit colour in emissiveFactor, and three.js reads the strength as emissiveIntensity."""
    def fn(gltf):
        for mat in gltf['materials']:
            if mat['name'] in strengths:
                mat.setdefault('extensions', {})['KHR_materials_emissive_strength'] = {
                    'emissiveStrength': strengths[mat['name']]}
        used = gltf.setdefault('extensionsUsed', [])
        if 'KHR_materials_emissive_strength' not in used:
            used.append('KHR_materials_emissive_strength')
    edit_glb_json(path, fn)


def add_node_extras(path, name, extras):
    """Nested extras (lists of pairs) that Blender ID properties cannot hold, added after export."""
    def fn(gltf):
        node = next(nd for nd in gltf['nodes'] if nd.get('name') == name)
        node.setdefault('extras', {}).update(extras)
    edit_glb_json(path, fn)


def build_wheel(name, side, loc, m, steer):
    """Low-profile tyre with open, split-spoke alloy wheel, rotor and inset lug nuts."""
    mb = fc.MeshBuilder()
    mb.push(Matrix.Rotation(math.pi / 2 * side, 4, 'Y'))
    seg = 40
    tyre = [(.238,-.100),(.276,-.113),(.312,-.109),(.330,-.099),(.339,-.085),
            (.340,-.050),(.336,-.046),(.336,-.036),(.340,-.032),(.340,.032),
            (.336,.036),(.336,.046),(.340,.050),(.339,.085),(.330,.099),
            (.312,.109),(.276,.113),(.238,.103)]
    mb.lathe(tyre, seg, m['rubber'], smooth=True)
    mb.lathe([(.238,.103),(.235,.109),(.225,.109),(.222,.100),(.222,-.094)], seg, m['rim'])
    # Shallow brake rotor and graphite barrel are visible through the open spokes.
    mb.lathe([(0,.020),(.185,.020),(.190,.026),(.185,.035),(0,.035)], seg, m['graphite'])
    mb.lathe([(.222,-.094),(.222,.094)], seg, m['trim'])
    face = Vector((0,0,1))
    for k in range(5):
        mb.push(Matrix.Rotation(2*math.pi*k/5,4,'Z'))
        for hand in (-1,1):
            outline=[(hand*x,y) for x,y in ((.002,.060),(.031,.060),(.080,.206),(.060,.221),(.015,.148))]
            slab(mb,outline,Vector((0,0,.065)),Vector((1,0,0)),Vector((0,1,0)),face,.036,m['rim'])
        mb.pop()
    mb.lathe([(.081,.075),(.081,.096),(.067,.105),(.045,.107),(0,.107)],seg,m['rim'])
    mb.lathe([(.039,.107),(.036,.110),(0,.110)],seg,m['graphite'])
    for k in range(5):
        a=2*math.pi*k/5+math.pi/5
        mb.push(Matrix.Translation((.060*math.cos(a),.060*math.sin(a),.104)))
        mb.cylinder(.007,0,.004,6,m['trim'],smooth=False)
        mb.pop()
    mb.pop()
    ob = mb.build(name, parent=None, location=loc, sharp_angle=40)
    ob['wheel'] = name.replace('wheel_', '')
    ob['spinAxis'] = [1, 0, 0]
    ob['radius'] = WR
    ob['steer'] = steer
    return ob


def main():
    fc.reset()
    m = materials()
    root = fc.empty('cab')
    root['fcModel'] = 'waterfront-cab'
    root['license'] = 'MIT'
    root['generator'] = 'waterfront/assets/cab/generate_cab.py'
    root['lengthM'] = 4.74 if CONVERTIBLE else 4.72
    root['bodyWidthM'] = 1.90 if CONVERTIBLE else 1.85
    root['wheelbaseM'] = 2 * AXLE
    root['plateText'] = PLATE_TEXT
    root['roofSign'] = 'none (the runtime adds one)'
    cabin = seat_contract()
    if CONVERTIBLE:
        cabin["bodyStyle"] = "convertible"
        cabin['frontRight'] = cabin.pop('rearRight')
        cabin['seatCount'] = 2
        cabin['driverOffset'] = [0, -.14, .78]
        cabin['frontRight']['cushion']['xRange'] = [.182, .678]
        cabin['frontRight']['head'] = {'open': True}
        cabin['frontRight']['feet'] = {'footwell': 'Open front passenger floor'}
        cabin['frontRight']['floor'] = {'y': .27, 'matTopY': .27, 'xRange': [0,.733], 'zRange': [-.46,1.17]}
        for seat,rise in [(cabin['driver'],.073),(cabin['frontRight'],0)]:
            tilt = math.radians(11)
            face = Vector((.690+rise, .969)) + Vector((math.sin(tilt),-math.cos(tilt)))*.05
            up = Vector((math.cos(tilt), math.sin(tilt)))
            seat['back'] = {'angleDeg': 11, 'material': 'upholstery',
                            'line': [[round(n,4) for n in face+up*along] for along in [-.319,.319]],
                            'note': 'front face of the bucket structure beneath the padded insert',
                            'headrest': {'centre': [seat['seatX'],1.112+rise,1.065], 'width': .263, 'height': .213}}
        cabin['driver']['headrest'] = cabin['driver']['back']['headrest']
        root['roofSign'] = 'door and rear fascia stamps'
        cabin['driver'].pop('headlinerY', None)
        build_roadster(root, m, cabin)
    else:
        build_body(root, m, cabin)
    wheel = build_steering_wheel(root, m)
    if CONVERTIBLE:
        wheel.location += Vector((0, -.78, -.14))
        wheel['pivot'] = gl(wheel.location)
        wheel['columnInBody'] = [gl(Vector(p)+Vector((0,-.78,-.14))) for p in (SW_C, SW_COLUMN_END)]
    for name, y, side in (('FL', AXLE, -1), ('FR', AXLE, 1), ('RL', -AXLE, -1), ('RR', -AXLE, 1)):
        wheel = build_wheel('wheel_' + name, side, (side * TRACK, y, WR), m, name.startswith('F'))
        wheel.parent = root
    path = fc.export_glb('cab-open.glb' if CONVERTIBLE else 'cab.glb', 45_000, out_dir=OUT_DIR)
    set_emissive_strength(path, {'light_reverse': 0.0})
    add_node_extras(path, 'cab', {'cabin': cabin})
    print(path)


if __name__ == '__main__':
    main()
