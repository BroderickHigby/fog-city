"""Foschia Spider: the player's open two-seat supercar, built from riptide-spider.glb.

Keeps the Riptide's nose, doors, wheels, tub and seats. Replaces everything behind the seats: the closed
canopy goes, and an open deck with two fairings, a louvred engine cover, a ducktail, a black tail panel
with a full-width light bar and a diffuser with centre exhausts come in. The windscreen gets a clean header.

  python build_foschia.py raw.glb && node pack.mjs raw.glb ../foschia-spider.glb

Needs the `bpy` module (5.x), numpy and Pillow; about 45 s on four cores.

Blender frame: +x right, +y forward, +z up, z 0 on the tyre contact plane, metres.
"""
import math
import os
import sys

import bpy                                 # (first: it brings bmesh and mathutils)
import bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
SOURCE = os.path.join(HERE, '..', 'riptide-spider.glb')
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', 'foschia-spider.glb')
PAINT = (0.76, 0.092, 0.010, 1)          # International Orange, a little deeper than the bridge
Y_FRONT, Y_KNEE, X_SIDE, X_TAIL, Z_LOW = -.60, -1.35, .800, .845, .615
SCREEN_Y = .10                            # the windscreen pillars end here

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SOURCE)
O = bpy.data.objects
MAT = {m.name: m for m in bpy.data.materials}
body = O['body']


def smooth(a, b, t):
    t = np.clip((t - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def x_edge(y):
    """Half width of the new deck at y: along the haunch, then out to the corner of the tail."""
    return X_SIDE + (X_TAIL - X_SIDE) * smooth(Y_KNEE, -1.62, y) if y < Y_KNEE else X_SIDE


# ---- cut the old tail out of the body ------------------------------------------------------------
names = [m.name for m in body.data.materials]
tail_tree = BVHTree.FromPolygons([v.co for v in body.data.vertices],
                                 [tuple(p.vertices) for p in body.data.polygons if names[p.material_index] == 'paint'])


def paint_z(x, y):
    hit = tail_tree.ray_cast(Vector((x, y, .93)), Vector((0, 0, -1)))[0]
    return hit.z if hit else None


def paint_back(x, z):
    hit = tail_tree.ray_cast(Vector((x, -4, z)), Vector((0, 1, 0)))[0]
    return hit.y if hit else None


bm = bmesh.new()
bm.from_mesh(body.data)
keep_normal = bm.loops.layers.float_vector.new('n0')
corner = body.data.corner_normals
i = 0
for f in bm.faces:
    for l in f.loops:
        l[keep_normal] = corner[i].vector
        i += 1


def cut(point, normal, where):
    geom = [f for f in bm.faces if where(f)]
    es = {e for f in geom for e in f.edges}
    vs = {v for f in geom for v in f.verts}
    bmesh.ops.bisect_plane(bm, geom=list(vs) + list(es) + geom, plane_co=point, plane_no=normal, dist=1e-6)


is_paint = lambda f: names[f.material_index] == 'paint'
rear = lambda f: f.calc_center_median().y < -.45 and names[f.material_index] in ('paint', 'carbon')
for s in (-1, 1):
    cut((s * X_SIDE, 0, 0), (1, 0, 0), lambda f: rear(f) and f.calc_center_median().y > -1.72)
    ys = np.linspace(Y_KNEE, -1.62, 6)
    for a, b in zip(ys[:-1], ys[1:]):
        xa, xb = x_edge(a), x_edge(b)
        cut((s * xa, a, 0), (b - a, -(xb - xa) * s, 0), lambda f: rear(f) and -1.75 < f.calc_center_median().y < -1.25)
        cut((0, a, 0), (0, 1, 0), lambda f: rear(f) and f.calc_center_median().z > .6)
    cut((s * X_TAIL, 0, 0), (1, 0, 0), lambda f: rear(f) and f.calc_center_median().y < -1.5)
cut((0, 0, Z_LOW), (0, 0, 1), lambda f: rear(f) and f.calc_center_median().y < -1.55)
# the diffuser's outer ends hid the rear tyres from behind: it now ends at END, level with their inner side
END, Z_END = .700, .335
low_end = lambda f: names[f.material_index] in ('carbon', 'trim_black', 'underbody', 'interior') and f.calc_center_median().y < -1.70 and f.calc_center_median().z < .40
for s in (-1, 1):
    cut((s * END, 0, 0), (1, 0, 0), low_end)
cut((0, 0, Z_END), (0, 0, 1), low_end)
LAMPS = {'light_stop_cells', 'lamp_red_dark', 'light_taillight', 'light_stop_centre', 'light_reverse', 'plate'}
# the windscreen: pillars, frame and glass end in one straight cut
screen = lambda f: f.calc_center_median().z > .97 and -.35 < f.calc_center_median().y < .5
cut((0, SCREEN_Y, 0), (0, 1, 0), screen)
black = lambda f: is_paint(f) and .05 < f.calc_center_median().y < 1.0 and abs(f.calc_center_median().x) < .80
cut((0, 0, .872), (0, 0, 1), black)
for f in bm.faces:                                       # black windscreen pillars, as the header
    if black(f) and f.calc_center_median().z > .872:
        f.material_index = names.index('trim_gloss')
dead = []
for f in bm.faces:
    c, m = f.calc_center_median(), names[f.material_index]
    if m in LAMPS:
        dead.append(f)
    elif screen(f) and c.y < SCREEN_Y:
        dead.append(f)
    elif c.y < -.40 and c.z > (.70 if c.y > -1.55 else Z_LOW) and abs(c.x) < x_edge(c.y):
        dead.append(f)                                   # canopy, old deck, old tail
    elif c.y < -.40 and max(v.co.z for v in f.verts) > .92:
        dead.append(f)                                   # the rest of the canopy's frame
    elif m != 'paint' and -.80 < c.y < -.45 and c.z > .87:
        dead.append(f)                                   # its last stubs at the doors
    elif m in ('trim_black', 'carbon') and c.y > 2.27 and c.z < .23 and abs(c.x) < .54:
        dead.append(f)                                   # the old splitter and its corner blades
    elif m == 'brightwork' and c.y < -1.5:
        dead.append(f)                                   # old exhausts
    elif low_end(f) and abs(c.x) > END and c.z < Z_END:
        dead.append(f)                                   # the skin behind the rear tyres
bmesh.ops.delete(bm, geom=dead, context='FACES')
bm.to_mesh(body.data)
bm.free()
me = body.data
n0 = np.empty(len(me.loops) * 3, dtype=np.float32)
me.attributes['n0'].data.foreach_get('vector', n0)
n0 = n0.reshape(-1, 3)
n0 /= np.maximum(np.linalg.norm(n0, axis=1, keepdims=True), 1e-6)
# the quarter panels' edge at the doors had torn shading: take the normals from 12 cm behind the edge
kd_at, kd_n = [], []
loops = [(l, me.vertices[me.loops[l].vertex_index].co) for p in me.polygons if names[p.material_index] == 'paint' and -1.0 < p.center.y < -.6 and abs(p.center.x) > .78 for l in p.loop_indices]
for l, co in loops:
    if -.98 < co.y < -.84:
        kd_at.append((math.copysign(1, co.x), co.z))
        kd_n.append(n0[l])
kd_at, kd_n = np.array(kd_at), np.array(kd_n)
for l, co in loops:
    if co.y > -.84 and abs(n0[l][0]) + abs(n0[l][2]) > .5:
        w = np.exp(-((kd_at[:, 1] - co.z) / .012) ** 2) * (kd_at[:, 0] * co.x > 0)
        if w.sum() > .05:
            n = (w[:, None] * kd_n).sum(0)
            t = float(smooth(-.84, -.80, co.y))
            n = n / np.linalg.norm(n) * t + n0[l] * (1 - t)
            n0[l] = n / np.linalg.norm(n)
me.normals_split_custom_set(n0.tolist())
me.attributes.remove(me.attributes['n0'])

for d in ('door_FL', 'door_FR'):                          # the frame of the old side window
    b = bmesh.new()
    b.from_mesh(O[d].data)
    M = O[d].matrix_world
    bmesh.ops.delete(b, geom=[f for f in b.faces if (M @ f.calc_center_median()).y < 0 and max((M @ v.co).z for v in f.verts) > (.93 if (M @ f.calc_center_median()).y > -.45 else .885)], context='FACES')
    b.to_mesh(O[d].data)
    b.free()

# the headrests stood over the heads: 12 cm lower (into the seat), so the driver shows from behind
for d in ('bucket_driver', 'bucket_passenger'):
    M = O[d].matrix_world
    for v in O[d].data.vertices:
        at = M @ v.co
        if at.z > 1.037:
            at.z -= .125
            v.co = M.inverted() @ at

# ---- new parts -----------------------------------------------------------------------------------
parts = []


def add(name, verts, faces, mat, flat=False, sharp=40):
    m = bpy.data.meshes.new(name)
    m.from_pydata([tuple(map(float, v)) for v in verts], [], faces)
    b = bmesh.new()
    b.from_mesh(m)
    bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(b, faces=b.faces)
    b.to_mesh(m)
    b.free()
    m.materials.append(MAT[mat])
    o = O.new(name, m)
    bpy.context.scene.collection.objects.link(o)
    if not flat:
        m.shade_smooth()
        m.set_sharp_from_angle(angle=math.radians(sharp))
    parts.append(o)
    return o


def grid(name, P, mat, **kw):
    """P: rows x cols x 3."""
    r, c = P.shape[:2]
    return add(name, P.reshape(-1, 3), [(i * c + j, i * c + j + 1, (i + 1) * c + j + 1, (i + 1) * c + j) for i in range(r - 1) for j in range(c - 1)], mat, **kw)


def sweep(name, path, section, mat, up=(0, 0, 1), caps=True, **kw):
    """`section` (u along side, v along up) swept along `path`."""
    path = np.asarray(path, float)
    t = np.gradient(path, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    side = np.cross(t, up)
    side /= np.linalg.norm(side, axis=1, keepdims=True)
    u = np.cross(side, t)
    n = len(section)
    V = np.concatenate([[p + s * a + w * b for a, b in section] for p, s, w in zip(path, side, u)])
    F = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(path) - 1) for j in range(n)]
    if caps:
        F += [tuple(range(n)), tuple(range((len(path) - 1) * n, len(path) * n))]
    return add(name, V, F, mat, **kw)


def rounded(w, h, r=.3, k=3):
    """Rounded rectangle section."""
    r *= min(w, h)
    out = []
    for cx, cy, a in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        out += [(cx + r * math.cos(math.radians(a + 90 * i / k)), cy + r * math.sin(math.radians(a + 90 * i / k))) for i in range(k + 1)]
    return out


# the tail's plan curve and heights
xs = np.linspace(0, X_TAIL + .001, 30)
back70 = np.array([paint_back(min(x, .84), .70) for x in xs])
low = np.array([paint_back(min(x, .84), Z_LOW - .004) for x in xs])
fit70, fitlow = np.polyfit(xs ** 2, back70, 4), np.polyfit(xs ** 2, low, 4)
y70 = lambda x: np.polyval(fit70, np.square(x))
ylow = lambda x: np.polyval(fitlow, np.square(x))
lip_y = lambda x: y70(x) - .012 * (1 - smooth(.5, .84, np.abs(x)))
corner_z = paint_z(X_TAIL + .004, float(lip_y(X_TAIL)) + .004) or .72
LIP = .925
side_y = np.linspace(Y_FRONT, float(lip_y(X_TAIL)), 60)
side_z = []
for y in side_y:
    side_z.append(paint_z(x_edge(y) + .004, y) or (side_z[-1] if side_z else .885))
side_fit = np.polyfit(side_y + 1.2, side_z, 7)              # (a smooth curve: steps here show as ripples in the paint)
edge_z = lambda y: np.polyval(side_fit, np.clip(y, side_y[-1], side_y[0]) + 1.2)
print('haunch fit', round(float(np.abs(edge_z(side_y) - side_z).max()), 4))


def deck_z(x, y, ye):
    s = np.clip(np.abs(x) / x_edge(y), 0, 1)
    v = np.clip((y - Y_FRONT) / (ye - Y_FRONT), 0, 1)
    centre = np.interp(v, [0, .3, .55, .75, .9, 1], [.930, .921, .908, .900, .908, LIP])
    z = edge_z(y) + (centre - edge_z(y)) * (1 - s ** (3.2 + 2 * v))
    # the fairings behind the seats
    run = np.clip((y - Y_FRONT) / (-1.50 - Y_FRONT), 0, 1)
    w = .215 - .10 * run
    d = np.clip(np.abs(np.abs(x) - (.375 + .02 * run)) / w, 0, 1)
    return z + .150 * (1 - run) ** 1.25 * (1 + .9 * run) * (1 - d ** 2.4) ** 1.5


vent = lambda y: np.interp(-y, [.70, 1.46], [.135, .285])
V0, V1 = -.72, -1.44
rows = np.linspace(0, 1, 64)
span = float(lip_y(0)) - Y_FRONT
v0, v1 = (V0 - Y_FRONT) / span, (V1 - Y_FRONT) / span
rows = np.sort(np.concatenate([rows, [v0, v1]]))
cols = 30
DECK = np.zeros((len(rows), 2 * cols + 12, 3))
for i, v in enumerate(rows):
    yc = Y_FRONT + v * span
    vw = vent(yc)
    outer = np.linspace(0, 1, cols)
    xe_guess = x_edge(yc)
    xo = vw + (xe_guess - vw) * outer
    line = np.concatenate([-xo[::-1], np.linspace(-vw, vw, 14)[1:-1], xo])
    for j, x in enumerate(line):
        ye = float(lip_y(x))
        y = Y_FRONT + v * (ye - Y_FRONT)
        xx = np.sign(x) * (x_edge(y) if abs(abs(x) - xe_guess) < 1e-9 else abs(x) * x_edge(y) / xe_guess if v > v1 else abs(x))
        DECK[i, j] = (xx, y, deck_z(xx, y, ye))
i0, i1 = int(np.argmin(abs(rows - v0))), int(np.argmin(abs(rows - v1)))
jl, jr = cols - 1, cols + 12
r, c = DECK.shape[:2]
faces = [(i * c + j, i * c + j + 1, (i + 1) * c + j + 1, (i + 1) * c + j) for i in range(r - 1) for j in range(c - 1)
         if not (i0 <= i < i1 and jl <= j < jr)]
add('deck', DECK.reshape(-1, 3), faces, 'paint', sharp=50)
# folded edges: the shut lines along the haunches, the front edge, the sides of the engine bay
for side in (0, c - 1):
    s = -1 if side == 0 else 1
    e = DECK[:, side]
    grid('deck_edge', np.stack([e, e + [-s * .004, 0, -.006], e + [-s * .006, 0, -.05]]), 'trim_black')
bay = np.concatenate([DECK[i0:i1 + 1, jl], DECK[i1, jl + 1:jr + 1], DECK[i0:i1, jr][::-1], DECK[i0, jl:jr][::-1]])
grid('bay_wall', np.stack([bay, bay - [0, 0, .07]]), 'trim_black', sharp=30)
floor = DECK[i0:i1 + 1, jl:jr + 1] - [0, 0, .062]
grid('bay_floor', floor, 'underbody')
# the engine bay's louvres: blades across the bay, tipped to the rear
rim = bay * [1.055, 1, 1] + np.where(np.abs(bay[:, 1:2] - V0) < .004, .014, 0) * [0, 1, 0] - np.where(np.abs(bay[:, 1:2] - V1) < .004, .014, 0) * [0, 1, 0]
rim[:, 2] = [deck_z(a, b, float(lip_y(a))) for a, b in rim[:, :2]]
grid('bay_rim', np.stack([rim - [0, 0, .002], rim + [0, 0, .003], bay + [0, 0, .003], bay - [0, 0, .01]]), 'trim_black', sharp=30)
for q in np.linspace(.08, .92, 6):
    y = V0 + (V1 - V0) * q
    w = float(vent(y)) - .004
    x = np.linspace(-w, w, 15)
    z = np.array([deck_z(a, y, float(lip_y(a))) for a in x])
    top = np.stack([x, np.full(15, y + .044), z - .004], 1)
    P = np.stack([top, top + [0, -.030, -.006], top + [0, -.074, -.040], top + [0, -.070, -.046], top + [0, .006, -.008], top])
    grid('louvre', P, 'trim_gloss', sharp=30)

# the cabin's rear wall, under the deck's front edge, with a roll hoop behind each seat
front = DECK[0]
wall = np.stack([front, front + [0, .012, -.010], front + [0, .018, -.05], np.column_stack([front[:, 0], front[:, 1] + .02, np.full(c, .32)])])
grid('rear_wall', wall, 'interior', sharp=35)
for s in (-1, 1):
    a = np.linspace(0, math.pi, 25)
    path = np.column_stack([s * .375 + .150 * np.cos(a), np.full(25, Y_FRONT + .055), .93 + .145 * np.sin(a) ** .62])
    sweep('hoop', path, rounded(.034, .034, .5, 3), 'brightwork', up=(0, 1, 0))

# the ducktail's edge and the tail panel
X = np.linspace(-X_TAIL, X_TAIL, 61)
lip = DECK[-1]
lipx = lip[:, 0]
lz = np.interp(X, lipx, lip[:, 2])
ly = lip_y(X)
lo = ylow(X)
taper = 1 - smooth(.70, X_TAIL, np.abs(X))
edge = np.stack([np.column_stack([X, ly, lz]), np.column_stack([X, ly - .006, lz - .006]),
                 np.column_stack([X, ly - .004, lz - .020]), np.column_stack([X, ly + .012 + .02 * taper, lz - .026])])
grid('ducktail', edge, 'paint', sharp=60)
depth = .012 + .045 * taper
q = np.linspace(0, 1, 9)
panel = np.stack([np.column_stack([X, (ly + .010) * (1 - t) + (lo + .012) * t + depth * math.sin(math.pi * min(1, .2 + t * .75)) ** .5,
                                   (lz - .024) * (1 - t) + (Z_LOW + .000) * t]) for t in q])
grid('tail_panel', panel, 'trim_gloss', sharp=60)
shelf = np.stack([np.column_stack([X, lo + .0, np.full(61, Z_LOW)]), np.column_stack([X, lo + .012, np.full(61, Z_LOW + .003)]), np.column_stack([X, lo + .012 + depth, np.full(61, Z_LOW)])])
grid('tail_shelf', shelf, 'paint', sharp=60)


def on_panel(x, t, out=0.0):
    """A point on the tail panel at x, t from the top (0) to the shelf (1), moved `out` to the rear."""
    i = np.interp(t, q, np.arange(len(q)))
    a = int(min(i, len(q) - 2))
    f = i - a
    p = panel[a] * (1 - f) + panel[a + 1] * f
    return np.array([x, np.interp(x, X, p[:, 1]) - out, np.interp(x, X, p[:, 2])])


def strip(name, x0, x1, t, h, out, mat, n=40, deep=.02):
    path = [on_panel(x, t, out - deep / 2) for x in np.linspace(x0, x1, n)]
    return sweep(name, path, rounded(deep, h, .45, 3), mat)


# one thin bar across the whole tail, a second row under it that lights with the brakes
strip('bar_housing', -.815, .815, .25, .040, .010, 'lamp_red_dark', 60)
strip('light_bar', -.80, .80, .25, .015, .019, 'light_taillight', 60)
for s in (-1, 1):
    strip('stop_cells', s * .24, s * .775, .38, .012, .014, 'light_stop_cells', 30)
    strip('reverse', s * .24, s * .36, .82, .010, .010, 'light_reverse', 10)
strip('stop_centre', -.20, .20, .38, .012, .014, 'light_stop_centre', 14)

# plate, exhausts and diffuser
yb = float(paint_back(0, .52))
W, H = .152, .076
uvp = (.3050, .6950, .3365, .5310)
pl = add('plate', [(-W, yb - .010, .455), (W, yb - .010, .455), (W, yb - .008, .455 + 2 * H), (-W, yb - .008, .455 + 2 * H)], [(0, 1, 2, 3)], 'plate', flat=True)
sweep('plate_frame', [(-W - .012, yb + .000, .455 + H), (W + .012, yb + .000, .455 + H)], rounded(.016, 2 * H + .022, .2, 2), 'trim_black')
for s in (-1, 1):
    a = np.linspace(0, 2 * math.pi, 33)
    ring = lambda rad, y: np.column_stack([s * .105 + rad * np.cos(a), np.full(33, y), .300 + rad * np.sin(a)])
    ye = -2.045
    grid('exhaust', np.stack([ring(.060, ye + .16), ring(.060, ye + .004), ring(.057, ye), ring(.052, ye + .001), ring(.050, ye + .008)]), 'brightwork', sharp=50)
    grid('exhaust_in', np.stack([ring(.050, ye + .008), ring(.046, ye + .10), ring(.0005, ye + .11)]), 'underbody', sharp=50)
for x in (-.66, -.48, -.30, .30, .48, .66):
    y1 = float(paint_back(abs(x), .44)) + .010
    fin = [(x, y1 + .40, .105), (x, y1 + .00, .115), (x, y1 - .035, .16), (x, y1 + .010, .33), (x, y1 + .40, .22)]
    V = [(p[0] + d, p[1], p[2]) for d in (-.005, .005) for p in fin]
    add('fin', V, [(0, 1, 2, 3, 4), (9, 8, 7, 6, 5)] + [(i, (i + 1) % 5, (i + 1) % 5 + 5, i + 5) for i in range(5)], 'carbon', flat=True)

for s in (-1, 1):                                        # the diffuser's end plates, beside the tyres
    y1 = float(paint_back(END - .01, .40))
    side = [(y1 + .015, Z_END), (y1 + .030, .24), (y1 + .060, .125), (-1.62, .125), (-1.62, Z_END)]
    V = [(s * (END + d), y, z) for d in (-.006, .006) for y, z in side]
    add('end_plate', V, [(0, 1, 2, 3, 4), (9, 8, 7, 6, 5)] + [(i, (i + 1) % 5, (i + 1) % 5 + 5, i + 5) for i in range(5)], 'carbon', flat=True)

# ---- black openings, laid over the skin: nose, doors, tail corners ----------------------------
def skin(o):
    return BVHTree.FromPolygons([o.matrix_world @ v.co for v in o.data.vertices], [tuple(p.vertices) for p in o.data.polygons])


body_skin = skin(body)


def curve(points, n):
    """n points on a smooth line through `points` (a, z), top to bottom."""
    p = np.array(points, float)
    t = np.linspace(0, 1, len(p))
    k = min(3, len(p) - 1)
    q = np.linspace(0, 1, n)
    return np.column_stack([np.polyval(np.polyfit(t, p[:, 0], k), q), np.polyval(np.polyfit(t, p[:, 1], k), q)])


def opening(name, tree, one, two, place, mat, n=16, m=26, out=.007, least=None):
    """A patch between the lines `one` and `two`, dropped on `tree`; `place(a, z)` gives a ray (from, along)."""
    A, B = curve(one, m), curve(two, m)
    P = np.zeros((m, n, 3))
    for i in range(m):
        for j, t in enumerate(np.linspace(0, 1, n)):
            at, way = place(*(A[i] * (1 - t) + B[i] * t))
            hit, normal = tree.ray_cast(Vector(at), Vector(way))[:2]
            if least and hit.y < least(at[0]):
                hit = Vector((at[0], least(at[0]), at[2]))
            edge = i in (0, m - 1) or j in (0, n - 1)
            P[i, j] = hit - Vector(way) * (-.002 if edge else out)
    return grid(name, P, mat, sharp=60)


X = np.linspace(-.86, .86, 61)
nose = np.array([body_skin.ray_cast(Vector((x, 4, .30)), Vector((0, -1, 0)))[0].y for x in X])
nose = np.polyval(np.polyfit(X ** 2, nose, 4), X ** 2) - .045
# (down to the splitter, over the holes the old corner blades leave)
opening('mouth', body_skin, [(-.68, .335), (-.62, .26), (-.55, .134)], [(.68, .335), (.62, .26), (.55, .134)],
        lambda a, z: ((a, 4, z), (0, -1, 0)), 'trim_black', n=61, m=18, out=.014, least=lambda a: np.interp(a, X, nose) - .012)
grid('splitter', np.stack([np.column_stack([X * k, nose + d, np.full(61, z) + .02 * (np.abs(X) / .86) ** 4]) for k, d, z in
                           ((.98, -.05, .150), (1.0, .030, .137), (1.012, .052, .134), (1.012, .052, .126), (.98, -.10, .120))]), 'carbon', sharp=30)
for s in (-1, 1):
    opening('tail_vent', body_skin, [(s * .872, .70), (s * .860, .55), (s * .884, .39)], [(s * .902, .70), (s * .926, .55), (s * .908, .39)],
            lambda a, z: ((a, -4, z), (0, 1, 0)), 'trim_black', n=6, m=20)
    for y0, y1, at in ((.635, .570, .64), (-.560, -.635, -.68)):          # dark behind the doors' shut lines
        Z = np.linspace(.22, .80, 12)
        x = np.array([abs(body_skin.ray_cast(Vector((s * 3, at, z)), Vector((-s, 0, 0)))[0].x) for z in Z]) - .035
        grid('jamb', np.stack([np.column_stack([s * x, np.full(12, y), Z]) for y in (y0, y1)]), 'underbody')
DOOR_PARTS = {}
for d, s in (('door_FL', -1), ('door_FR', 1)):
    DOOR_PARTS[d] = opening('side_vent', skin(O[d]), [(.572, .655), (.53, .56), (.40, .45), (.17, .345)], [(.47, .665), (.37, .56), (.25, .45), (.10, .35)],
                            lambda a, z: ((s * 3, a, z), (-s, 0, 0)), 'trim_black', n=10, m=30)

# the windscreen header, on the ends of the pillars
gl = [i for i, n in enumerate(names) if n == 'glass'][0]
top = {}
for p in me.polygons:
    if p.material_index == gl:
        for v in p.vertices:
            co = me.vertices[v].co
            if abs(co.y - SCREEN_Y) < .002 and co.z > .97:
                top[round(co.x, 3)] = co.z
ends = [v.co for p in me.polygons if names[p.material_index] in ('paint', 'trim_gloss') for v in (me.vertices[i] for i in p.vertices) if abs(v.co.y - SCREEN_Y) < .002 and v.co.z > .97]
xm = max(abs(v.x) for v in ends)
zm = np.mean([v.z for v in ends if abs(v.x) > xm - .05])
gx = np.array(sorted(top))
gz = np.array([top[k] for k in gx])
ax = np.abs(gx)
crown = max(gz)                                        # the glass is highest at the centre: a clean arch over it
drop = np.max(np.where(ax > .3, (crown - gz) / np.maximum(ax / xm, .01) ** 2.6, 0))
hx = np.linspace(-xm + .006, xm - .006, 41)
hz = crown - max(0, min(drop, crown - zm)) * (np.abs(hx) / xm) ** 2.6
hz = hz + (zm + .010 - hz) * smooth(.86, 1, np.abs(hx) / xm)
print('screen', crown, zm, drop, np.round(gz[::4], 3))
sweep('header', np.column_stack([hx, np.full(41, SCREEN_Y - .012), hz - .004]), rounded(.055, .042, .45, 4), 'trim_gloss')
print('header', round(xm, 3), round(float(zm), 3), 'glass', len(gx), 'corner', corner_z)

# ---- UVs, join, materials ------------------------------------------------------------------------
UV0, UV1 = me.uv_layers[0].name, me.uv_layers[1].name
for o in parts:
    m = o.data
    a, b = m.uv_layers.new(name=UV0), m.uv_layers.new(name=UV1)
    for p in m.polygons:
        n = p.normal
        for l in p.loop_indices:
            co = m.vertices[m.loops[l].vertex_index].co
            a.data[l].uv = (.5, .5)
            u, v = (co.x, co.y) if abs(n.z) > .6 else (co.x, co.z) if abs(n.y) > .5 else (co.y, co.z)
            b.data[l].uv = (u * 4.75, v * 4.75)
    if o.name == 'plate':
        for l in m.loops:
            co = m.vertices[l.vertex_index].co
            a.data[l.index].uv = (uvp[0] if co.x < 0 else uvp[1], uvp[2] if co.z < .455 + H else uvp[3])
def look(name, color=None, rough=None, metal=None):
    b = MAT[name].node_tree.nodes['Principled BSDF'].inputs
    if color:
        for l in list(b['Base Color'].links) if name != 'paint' else []:
            MAT[name].node_tree.links.remove(l)
        b['Base Color'].default_value = color
    if rough is not None:
        b['Roughness'].default_value = rough
    if metal is not None:
        b['Metallic'].default_value = metal


look('rim', (.15, .153, .16, 1), .42, .9)
look('caliper', (.055, .056, .06, 1), .4, .4)
PAINTED = [o for o in parts if o.data.materials[0].name == 'paint']

# ---- ambient occlusion: the old islands keep 80 % of the map, the new deck gets the rest -----------
for o in [body, O['door_FL'], O['door_FR']]:
    m = o.data
    uv = m.uv_layers[0].data
    for p in m.polygons:
        if m.materials[p.material_index].name == 'paint':
            for l in p.loop_indices:
                uv[l].uv = (uv[l].uv[0] * .8, uv[l].uv[1])
for o in PAINTED:
    m = o.data
    for l in m.loops:
        co = m.vertices[l.vertex_index].co if o.name.startswith('deck') else Vector((.3, -1.42, 0))   # (one clean spot for the narrow edges)
        m.uv_layers[0].data[l.index].uv = (.815 + .175 * np.clip((Y_FRONT - co.y) / 1.36, 0, 1), .5 + .56 * co.x)

for d, o in DOOR_PARTS.items():
    parts.remove(o)
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    O[d].select_set(True)
    bpy.context.view_layer.objects.active = O[d]
    bpy.ops.object.join()
bpy.ops.object.select_all(action='DESELECT')
for o in parts:
    o.select_set(True)
    o.parent = body.parent
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
SIZE = 1024
bake = bpy.data.images.new('foschia_ao', SIZE, SIZE, alpha=False, float_buffer=True)
bake.colorspace_settings.name = 'Non-Color'
spare = bpy.data.images.new('spare', 16, 16)
nodes = {}
for m in bpy.data.materials:
    m.use_nodes = True
    n = m.node_tree.nodes.new('ShaderNodeTexImage')
    n.image = bake if m.name == 'paint' else spare
    m.node_tree.nodes.active = n
    nodes[m.name] = n
bpy.ops.mesh.primitive_plane_add(size=30)
ground = bpy.context.object
scene = bpy.context.scene
scene.world = scene.world or bpy.data.worlds.new('w')
scene.world.light_settings.distance = 1.5
scene.render.engine = 'CYCLES'
scene.cycles.samples = 96
scene.cycles.device = 'CPU'
for k, name in enumerate(('body', 'door_FL', 'door_FR')):
    bpy.ops.object.select_all(action='DESELECT')
    O[name].select_set(True)
    bpy.context.view_layer.objects.active = O[name]
    O[name].data.uv_layers.active_index = 0
    bpy.ops.object.bake(type='AO', margin=6, use_clear=(k == 0))
O.remove(ground)
px = np.empty(SIZE * SIZE * 4, dtype=np.float32)
bake.pixels.foreach_get(px)
ao = px.reshape(SIZE, SIZE, 4)[::-1, :, 0]
for m in bpy.data.materials:
    m.node_tree.nodes.remove(nodes[m.name])
ao = np.clip(ao * 1.12, 0, 1) ** .65                    # (sky light also reaches in from the side)
ao[ao < .02] = .55                                       # outside the islands

# ---- names, contract, export ---------------------------------------------------------------------
from PIL import Image                                     # noqa: E402
import tempfile                                           # noqa: E402

tmp = tempfile.mkdtemp()
png = os.path.join(tmp, 'foschia_ao.png')
Image.fromarray((255 * np.where(ao > .0031, 1.055 * ao ** (1 / 2.4) - .055, 12.92 * ao)).astype(np.uint8), 'L').convert('RGB').save(png)
new = bpy.data.images.load(png)
new.name = 'foschia_ao'
for n in MAT['paint'].node_tree.nodes:
    if n.type == 'TEX_IMAGE' and n.image and n.image.name.startswith('paint_ao'):
        n.image = new
    if n.type == 'MIX' and n.data_type == 'RGBA' or n.type == 'MIX_RGB':
        for s in n.inputs:
            if s.type == 'RGBA' and not s.is_linked:
                s.default_value = PAINT
bvh = BVHTree.FromPolygons([v.co for v in body.data.vertices], [tuple(p.vertices) for p in body.data.polygons])
sill = max((bvh.ray_cast(Vector((x, y, .8)), Vector((0, 0, -1)))[0] or Vector((0, 0, 0))).z for x in (.74, .78, .82) for y in (-.2, 0, .2))
print('sill', round(sill, 3))
for d in ('door_FL', 'door_FR'):
    O[d]['sillY'] = round(sill, 4)
cab = O['cab']
cab['id'], cab['modelName'] = 'foschia-spider', 'Foschia Spider'
cab['generator'] = 'waterfront/assets/cab/foschia/build_foschia.py'
cab['heightM'] = 1.23
cab['tints'] = ['#d9480f']
bpy.ops.export_scene.gltf(filepath=OUT, export_yup=True, export_extras=True, export_image_format='WEBP', export_image_quality=90)
