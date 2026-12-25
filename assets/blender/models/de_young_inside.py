"""The rooms of the de Young Museum -> public/models/de-young-inside.glb, and their plan for the game ->
waterfront/de-young/plan.json.

    python3 assets/blender/models/de_young_inside.py      (numpy and Pillow; about a minute)

Frame: that of de_young.py (its outside), glTF meters, floor at 0, the Music Concourse front toward -z. In here a plan
point is (u, v) = (x, z). The rooms stand 0.7 m inside the copper, and their windows lie on the glass of the outside.

What is real: the wedge entrance, the double-height court with its wide stairs, stone floors below and eucalyptus boards
in the galleries, the fern courts seen through the glass, painted rooms upstairs for the American pictures, a dark
wooden gallery, and the lift to the observation floor of the tower. The room sizes are ours, fitted to the outside
model. The pictures are our own (lib/de_young_art.py).

The light is painted into the vertex colors and the materials are unlit, so the rooms need no lamp in the game's scene.
"""
import io
import json
import math
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(HERE, "lib"))
import de_young_art  # noqa: E402
import ggp_kit as K  # noqa: E402

# ------------------------------------------------------------------ the outside it stands in (de_young.py)
RECORD = "201006.0000063"
rec = {b["id"]: b for b in K.tile_records("t-14_5")["buildings"]}
fp = rec[RECORD]["footprint"]
OX, OZ = (sum(fp[i][k] for i in (1, 2, 7, 21)) / 4 for k in (0, 1))
HEADING = (math.degrees(math.atan2(fp[7][0] - fp[6][0], -(fp[7][1] - fp[6][1]))) + 90) % 360
F = K.Frame(OX, OZ, HEADING)
M = [F.to_model(x, z) for x, z in fp]
NE = (M[7][0] + M[8][0] + M[16][0] + M[19][0]) / 4
SW = (M[1][0] + M[2][0]) / 2
FRONT = (M[2][1] + M[3][1] + M[6][1] + M[7][1]) / 4
BACK = (M[0][1] + M[1][1]) / 2
CAFE = M[3][0]
RECESS = (NE + 8.0, 2.5, 6.5)
ENTRY = (-24.0, -6.0, 13.0)
SPLIT = 5.6
WEDGE = [(NE, M[19][1]), M[18], M[17], (NE, M[16][1])]
COURT = [M[13], M[12], M[11], M[10]]
LINK = (M[9][0], M[9][1] + 1.3, M[9][1] - 1.3)


def cheek(side, z):
    cx = (ENTRY[0] + ENTRY[1]) / 2
    a = ENTRY[0] if side < 0 else ENTRY[1]
    return a + (cx + side * 2.5 - a) * (z - FRONT) / ENTRY[2]


def outline(lower):
    pts = [(NE, FRONT)]
    if lower:
        x0, x1, dep = RECESS
        zd, zb = FRONT + dep, FRONT + ENTRY[2]
        pts += [(x0, FRONT), (x0, zd), (cheek(-1, zd), zd), (cheek(-1, zb), zb), (cheek(1, zb), zb), (cheek(1, zd), zd), (x1, zd), (x1, FRONT)]
    pts += [(CAFE, FRONT), (CAFE, -5.0), (SW, -5.0), (SW, BACK), (NE, BACK)] + WEDGE
    return pts + [(NE, LINK[1]), (LINK[0], LINK[1])] + COURT + [(LINK[0], LINK[2]), (NE, LINK[2])]


def glass():
    """The ground floor glass of the outside: [(from, to, bottom, top)], 0.45 m behind the copper's face."""
    low, out = K.ccw(outline(True)), []
    for a, b in zip(low, low[1:] + low[:1]):
        L = math.dist(a, b)
        if L < .05:
            continue
        ops = []
        court = not (abs(a[0] - b[0]) < .01 and any(abs(a[0] - q) < .01 for q in (NE, SW, CAFE)) or abs(a[1] - b[1]) < .01 and any(abs(a[1] - q) < .01 for q in (FRONT, BACK)))
        inrec = RECESS[0] - .1 <= min(a[0], b[0]) and max(a[0], b[0]) <= RECESS[1] + .1 and a[1] > FRONT + .1 and b[1] > FRONT + .1
        if inrec:
            ops = [(.3, L - .3, 0, SPLIT - .35)]
        elif court and L > 3:
            ops = [(.6 + k, min(L - .6, k + 7.5), .25, SPLIT - .6) for k in np.arange(0.0, L - 2, 9.0)]
        elif abs(a[1] - FRONT) < .01 and abs(b[1] - FRONT) < .01 and min(a[0], b[0]) > RECESS[1] - 1 and L > 10:
            ops = [(q, q + 9.6, 0, 3.9) for q in (6.4, 28.8)]
        elif abs(a[0] - CAFE) < .01 and abs(b[0] - CAFE) < .01:
            ops = [(.5, L - .5, 0, 4.6)]
        d = np.subtract(b, a) / L
        n = np.array([-d[1], d[0]])
        for u0, u1, y0, y1 in ops:
            if u1 - u0 > .4:
                out.append((tuple(np.add(a, d * u0) - n * .45), tuple(np.add(a, d * u1) - n * .45), y0, y1))
    return out


GLASS = glass()
DIR = np.subtract(M[21], M[20]) / math.dist(M[21], M[20])
TOP_D = tuple(np.subtract(M[21], DIR * 21.0))
TOP = [M[21], (M[21][0] + 25.0, M[21][1]), (TOP_D[0] + 25.0, TOP_D[1]), TOP_D]
BASE = [(-62.0, BACK - .5), (-50.0, BACK - .5), (-50.0, 21.0), (-62.0, 21.0)]


def section(y):
    """The tower's outline at height y."""
    t = min(1, max(0, y / 44.2))
    t = t * t * (3 - 2 * t) * .3 + t ** 1.55 * .7
    return [((1 - t) * b[0] + t * a[0], (1 - t) * b[1] + t * a[1]) for a, b in zip(TOP, BASE)]


# ------------------------------------------------------------------ the plan
LOW = .34  # the ground floor: the lawn round the museum reaches .25 m over the zero of the outside model
UP, LOW_CEIL, UP_CEIL, SKY = 6.0, 5.3, 12.8, 13.2
DECK, DECK_CEIL = 37.05, 40.2


def rect(u0, v0, u1, v1):
    return [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]


COURT_RING = [(-16.4, -24.3), (36.6, -24.3), (36.6, 8.6), (.6, 8.6), (-16.4, 5.6)]
VOID = (-9.0, -19.5, 23.5, 4.0)
STAIR = dict(u0=22.8, u1=34.6, v0=-14.0, v1=-6.0)
HOLES = [VOID, (VOID[2], STAIR["v0"], STAIR["u1"], STAIR["v1"])]
DOOR = dict(u=-14.3, half=1.6, height=3.0, v=FRONT + ENTRY[2] + .01)
WEST = -53.1  # (past it the hill stands higher than the floor)
HALL = [(WEST, -30.8), (-21.5, -30.8), (-18.3, -24.3), (-17.2, -24.3), (-17.2, -19.9), (-18.3, -20.1), (-32.7, -22.8), (WEST, -22.8)]
deck_ring = None


def inset(ring, d):
    c = np.mean(ring, 0)
    out = []
    n = len(ring)
    lines = []
    for i in range(n):
        a, b = np.array(ring[i]), np.array(ring[(i + 1) % n])
        e = (b - a) / np.linalg.norm(b - a)
        m = np.array([-e[1], e[0]])
        if m @ (c - a) < 0:
            m = -m
        lines.append((a + m * d, e))
    for i in range(n):
        (p, e), (q, f) = lines[i - 1], lines[i]
        t = np.linalg.solve(np.array([e, -f]).T, q - p)[0]
        out.append(tuple(p + e * t))
    return out


deck_ring = inset(section(38.6), .95)
# id: ring, floor, ceiling, wall color, floor material, light, convex pieces (when the ring is not convex)
ROOMS = {
    "court": dict(ring=COURT_RING, floor=LOW, ceil=LOW_CEIL, wall=(232, 226, 214), floormat="stone", light=1.0),
    "hall": dict(ring=HALL, floor=LOW, ceil=LOW_CEIL, wall=(230, 224, 212), floormat="stone", light=.95,
                 pieces=[[(WEST, -30.8), (-21.5, -30.8), (-18.3, -24.3), (-18.3, -22.8), (WEST, -22.8)], [(-32.7, -22.8), (-18.3, -22.8), (-18.3, -20.1)], [(-18.3, -24.3), (-17.2, -24.3), (-17.2, -19.9), (-18.3, -20.1)]]),
    "foyer": dict(ring=[(-8.5, -30.8), (2.9, -30.8), (2.9, -25.1), (-11.4, -25.1)], floor=LOW, ceil=LOW_CEIL, wall=(232, 226, 214), floormat="stone", light=1.0),
    "store": dict(ring=rect(3.7, -37.2, 34.0, -25.1), floor=LOW, ceil=LOW_CEIL, wall=(222, 214, 198), floormat="wood", light=.95),
    "vessels": dict(ring=rect(37.4, -24.3, 57.5, 8.6), floor=LOW, ceil=LOW_CEIL, wall=(176, 160, 136), floormat="wood", light=.78),
    "modern": dict(ring=rect(1.4, 9.4, 36.4, 37.3), floor=LOW, ceil=LOW_CEIL, wall=(238, 236, 230), floormat="wood", light=.95),
    "glass": dict(ring=rect(-47.6, 11.0, .6, 37.3), floor=LOW, ceil=LOW_CEIL, wall=(150, 156, 154), floormat="wood", light=.75),
    "tower-hall": dict(ring=rect(-65.6, 11.1, -48.4, 33.6), floor=LOW, ceil=LOW_CEIL, wall=(112, 106, 98), floormat="stone", light=.62),
    "balcony": dict(ring=COURT_RING, floor=UP, ceil=SKY, wall=(236, 230, 218), floormat="wood", light=1.0),
    "land": dict(ring=rect(37.4, -24.3, 57.4, 8.6), floor=UP, ceil=UP_CEIL, wall=(88, 108, 86), floormat="wood", light=.86),
    "rose": dict(ring=rect(35.0, -37.2, 57.4, -25.1), floor=UP, ceil=UP_CEIL, wall=(168, 106, 96), floormat="wood", light=.86),
    "sea": dict(ring=rect(14.6, -37.2, 34.2, -25.1), floor=UP, ceil=UP_CEIL, wall=(92, 116, 134), floormat="wood", light=.86),
    "city": dict(ring=rect(-4.6, -37.2, 13.8, -25.1), floor=UP, ceil=UP_CEIL, wall=(206, 186, 148), floormat="wood", light=.88),
    "light": dict(ring=rect(1.4, 9.4, 36.4, 37.3), floor=UP, ceil=UP_CEIL, wall=(240, 238, 232), floormat="wood", light=.98),
    "weave": dict(ring=rect(-47.6, 11.0, .6, 37.3), floor=UP, ceil=UP_CEIL - 2, wall=(84, 60, 44), floormat="darkwood", light=.6),
    "deck": dict(ring=deck_ring, floor=DECK, ceil=DECK_CEIL, wall=(90, 84, 78), floormat="stone", light=.95, lift=True),
}
# (from room, to room, rectangle between their walls, height)
WAYS = [
    ("door", "court", (DOOR["u"] - DOOR["half"], DOOR["v"], DOOR["u"] + DOOR["half"], -24.3), DOOR["height"]),
    ("court", "hall", (-17.2, -24.0, -16.4, -20.2), 4.4),
    ("court", "foyer", (-10.0, -25.1, 2.2, -24.3), 4.4),
    ("court", "store", (14.0, -25.1, 19.0, -24.3), 3.4),
    ("court", "vessels", (36.6, -21.5, 37.4, -17.0), 3.6),
    ("court", "vessels", (36.6, .5, 37.4, 5.0), 3.6),
    ("court", "modern", (10.0, 8.6, 15.0, 9.4), 3.8),
    ("court", "modern", (27.0, 8.6, 32.0, 9.4), 3.8),
    ("modern", "glass", (.6, 20.0, 1.4, 25.0), 3.6),
    ("glass", "tower-hall", (-48.4, 15.0, -47.6, 19.5), 3.6),
    ("balcony", "land", (36.6, -19.5, 37.4, -15.0), 3.6),
    ("balcony", "land", (36.6, -2.0, 37.4, 3.0), 3.6),
    ("land", "rose", (44.5, -25.1, 49.0, -24.3), 3.6),
    ("rose", "sea", (34.2, -33.4, 35.0, -29.4), 3.6),
    ("sea", "city", (13.8, -33.4, 14.6, -29.4), 3.6),
    ("city", "balcony", (2.0, -25.1, 6.4, -24.3), 3.6),
    ("balcony", "light", (14.0, 8.6, 19.0, 9.4), 3.8),
    ("light", "weave", (.6, 20.0, 1.4, 25.0), 3.4),
]
# walls that stand free in a room: room, u0, v0, u1, v1, height
SCREENS = [("modern", 11.0, 17.0, 11.5, 30.0, 4.2), ("modern", 25.5, 17.0, 26.0, 30.0, 4.2), ("glass", -24.2, 19.0, -23.7, 31.0, 3.6),
           ("land", 47.2, -15.0, 47.7, -2.0, 4.4), ("light", 18.6, 16.0, 19.1, 30.0, 4.6), ("weave", -16.0, 17.0, -15.5, 31.0, 3.4), ("weave", -32.0, 17.0, -31.5, 31.0, 3.4)]
# the two lift cars: center, half width, depth back from the door (the door looks toward -v)
LIFTS = [("tower-hall", -58.3, 22.0, 1.35, 2.7), ("deck", -59.8, 28.2, 1.35, 2.7)]
CAR_H = 2.7


def hang():
    """Every picture's place: (index, room, center u, v, y over the floor, normal)."""
    with open(os.path.join(HERE, "data", "de-young-art.json")) as f:
        art = json.load(f)
    by = {}
    for i, a in enumerate(art):
        by.setdefault(a["room"], []).append(i)
    out = []

    def on(i, room, u, v, n, eye=1.62):
        h = art[i]["size"][1]
        out.append((i, room, u, v, max(eye, h / 2 + .75), n))

    a = by["land"]
    for i, (u, v, n) in zip(a, [(47.7, -8.5, (1, 0)), (47.2, -8.5, (-1, 0)), (57.4, -17.5, (-1, 0)), (57.4, -9.0, (-1, 0)), (57.4, .5, (-1, 0)), (41.5, 8.6, (0, -1)), (53.0, 8.6, (0, -1))]):
        on(i, "land", u, v, n)
    a = by["rose"]
    for i, (u, v, n) in zip(a, [(40.0, -37.2, (0, 1)), (45.5, -37.2, (0, 1)), (51.0, -37.2, (0, 1)), (57.4, -31.0, (-1, 0)), (40.0, -25.1, (0, -1))]):
        on(i, "rose", u, v, n)
    a = by["sea"]
    for i, (u, v, n) in zip(a, [(19.0, -37.2, (0, 1)), (24.5, -37.2, (0, 1)), (30.0, -37.2, (0, 1)), (20.0, -25.1, (0, -1)), (28.5, -25.1, (0, -1))]):
        on(i, "sea", u, v, n)
    a = by["city"]
    for i, (u, v, n) in zip(a, [(-4.6, -31.2, (1, 0)), (1.5, -37.2, (0, 1)), (7.5, -37.2, (0, 1)), (10.5, -25.1, (0, -1))]):
        on(i, "city", u, v, n)
    a = by["modern"]
    for i, (room, u, v, n) in zip(a, [("light", 18.6, 23.0, (-1, 0)), ("light", 19.1, 23.0, (1, 0)), ("modern", 11.0, 23.5, (-1, 0)), ("modern", 11.5, 23.5, (1, 0)), ("modern", 25.5, 23.5, (-1, 0)), ("light", 36.4, 23.0, (-1, 0))]):
        on(i, room, u, v, n)
    a = by["weave"]
    for i, (u, v, n) in zip(a, [(-15.5, 24.0, (1, 0)), (-31.5, 24.0, (1, 0)), (-47.6, 24.0, (1, 0))]):
        on(i, "weave", u, v, n)
    a = by["mural"]
    on(a[0], "court", -16.4, -2.4, (1, 0))
    on(a[1], "modern", 18.9, 37.3, (0, -1))
    return art, out


ART, HUNG = hang()

# ------------------------------------------------------------------ textures and materials
kit = K.Kit()


def webp(im, name, q=84):
    buf = io.BytesIO()
    im.save(buf, "WEBP", quality=q, method=6)
    g = kit.w.gltf
    g.setdefault("images", []).append({"name": name, "bufferView": kit.w._view(buf.getvalue(), None), "mimeType": "image/webp"})
    g.setdefault("textures", []).append({"extensions": {"EXT_texture_webp": {"source": len(g["images"]) - 1}}, "sampler": 0})
    return len(g["textures"]) - 1


def picture(lin):
    return Image.fromarray(K.srgb8(lin))


def boards(tones, N=1024, size=4.8, seed=3, plank=.16):
    u, v = K.grid_uv(N, N)
    X, Y = u * size, v * size
    row = np.floor(Y / plank)
    X2 = X + (row * 1.37) % 2.4
    pid = row * 17 + np.floor(X2 / 2.4) * 5
    h = np.abs(np.sin(pid * 12.9898) * 43758.5453) % 1
    grain = K.noise(N, seed, beta=1.5, low=2, stretch=(6.0, .25)) * .06 + K.noise(N, seed + 1, beta=2.2, low=2, stretch=(3.0, .5)) * .05
    a, b = K.lin(tones[0]), K.lin(tones[1])
    base = (a * (1 - h[..., None]) + b * h[..., None]) * (1 + grain + .05 * np.sin(pid * 3.3))[..., None]
    ly, lx = Y % plank, X2 % 2.4
    gap = (np.minimum(ly, plank - ly) < .003) | (np.minimum(lx, 2.4 - lx) < .003)
    return np.where(gap[..., None], base * .45, base)


def slabs(N=1024, size=4.8, seed=9):
    u, v = K.grid_uv(N, N)
    X, Y = u * size, v * size
    row = np.floor(Y / .8)
    X2 = X + (row % 2) * .6
    pid = row * 13 + np.floor(X2 / 1.2) * 7
    n = K.noise(N, seed, beta=2.0, low=2) * .05 + K.noise(N, seed + 1, beta=1.0, low=20) * .035
    base = K.lin((196, 184, 164)) * (1 + n + .05 * np.sin(pid * 2.3))[..., None]
    ly, lx = Y % .8, X2 % 1.2
    gap = (np.minimum(ly, .8 - ly) < .004) | (np.minimum(lx, 1.2 - lx) < .004)
    return np.where(gap[..., None], base * .6, base)


def unlit(name, base=None, tile=(1, 1), double=False):
    m = kit.material(name, base=base, tile=tile, rough=1.0, double=double)
    kit.w.gltf["materials"][m]["extensions"] = {"KHR_materials_unlit": {}}
    return m


kit.w.gltf["extensionsUsed"] = sorted({*kit.w.gltf.get("extensionsUsed", []), "KHR_materials_unlit", "EXT_texture_webp"})
kit.w.gltf["extensionsRequired"] = sorted({*kit.w.gltf.get("extensionsRequired", []), "EXT_texture_webp"})
PLAIN = unlit("de_young_in_plain")
STONE = unlit("de_young_in_stone", webp(picture(slabs()).resize((768, 768), Image.LANCZOS), "court stone"), (4.8, 4.8))
WOOD = unlit("de_young_in_wood", webp(picture(boards(((152, 96, 66), (178, 122, 86)))).resize((768, 768), Image.LANCZOS), "eucalyptus boards"), (4.8, 4.8))
ART_TEX = webp(Image.fromarray(de_young_art.atlas()), "pictures", 88)
ARTMAT = unlit("de_young_in_art", ART_TEX)
LAMP = unlit("de_young_in_lamp")  # what shines: the ceiling panes, the light tracks
GLAZE = kit.material("de_young_in_glass", color=(188, 208, 210), rough=.05, blend=True)
kit.w.gltf["materials"][GLAZE]["pbrMetallicRoughness"]["baseColorFactor"][3] = .16
kit.w.gltf["materials"][GLAZE]["extensions"] = {"KHR_materials_unlit": {}}
kit.w.gltf["materials"][GLAZE]["doubleSided"] = True
FLOORS = {"stone": (STONE, (1, 1, 1)), "wood": (WOOD, (1, 1, 1)), "darkwood": (WOOD, (.5, .42, .38))}

# each vertex keeps the tint (linear) and the room of the piece it was drawn for
TINT = {}
now = {"tint": (1, 1, 1), "room": None, "kind": "thing"}
_poly, _grid = kit.poly, kit.grid


def keep(mat, before):
    n = kit._batch(mat).count - before
    if n:
        TINT.setdefault(mat, []).append((n, now["tint"], now["room"], now["kind"]))


def poly(pts, mat, **kw):
    b = kit._batch(mat).count
    _poly(pts, mat, **kw)
    keep(mat, b)


def grid(G, mat, **kw):
    b = kit._batch(mat).count
    _grid(G, mat, **kw)
    keep(mat, b)


kit.poly, kit.grid = poly, grid


def tube(p0, p1, r0, r1, seg, mat):
    """The kit's tube faces inward, which its own thin rods never show from close by."""
    p0, p1 = np.asarray(p0, float), np.asarray(p1, float)
    w = (p1 - p0) / np.linalg.norm(p1 - p0)
    u = np.cross(w, [0, 1, 0] if abs(w[1]) < .9 else [1, 0, 0])
    u /= np.linalg.norm(u)
    v, a = np.cross(w, u), np.linspace(0, 2 * math.pi, seg + 1)
    ring = np.cos(a)[:, None] * u + np.sin(a)[:, None] * v
    kit.grid(np.stack([p0 + r0 * ring, p1 + r1 * ring], 1), mat, smooth=True, closed_u=True)


def using(room=None, tint=None, kind="thing"):
    now.update(room=room or now["room"], tint=now["tint"] if tint is None else tint, kind=kind)


def col(*c):
    return tuple(K.lin(c))


# ------------------------------------------------------------------ surfaces
CELL = 1.7


def clip(poly2, a, b):
    """The part of a polygon on the left of a -> b."""
    out = []
    side = lambda p: (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
    for p, q in zip(poly2, poly2[1:] + poly2[:1]):
        s, t = side(p), side(q)
        if s >= -1e-9:
            out.append(p)
        if (s > 1e-9 and t < -1e-9) or (s < -1e-9 and t > 1e-9):
            k = s / (s - t)
            out.append((p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k))
    return out


def lines(lo, hi, extra=()):
    c = [lo, hi, *[e for e in extra if lo < e < hi]]
    c += [k * CELL for k in range(math.ceil(lo / CELL), math.floor(hi / CELL) + 1) if all(abs(k * CELL - e) > .25 for e in c)]
    return sorted(set(c))


def area(p):
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:] + p[:1])) / 2


def sheet(piece, y, mat, down=False, holes=(), tint=(1, 1, 1), kind="floor"):
    """A floor or a ceiling over a convex piece, cut in cells for the painted light, with rectangles left out."""
    using(tint=tint, kind=kind)
    ring = list(piece) if area(list(piece)) > 0 else list(piece)[::-1]
    us, vs = [p[0] for p in ring], [p[1] for p in ring]
    U = lines(min(us), max(us), [h[k] for h in holes for k in (0, 2)])
    V = lines(min(vs), max(vs), [h[k] for h in holes for k in (1, 3)])
    for u0, u1 in zip(U, U[1:]):
        for v0, v1 in zip(V, V[1:]):
            m = ((u0 + u1) / 2, (v0 + v1) / 2)
            if any(h[0] < m[0] < h[2] and h[1] < m[1] < h[3] for h in holes):
                continue
            c = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
            for a, b in zip(ring, ring[1:] + ring[:1]):
                c = clip(c, a, b)
                if len(c) < 3:
                    break
            c = [p for i, p in enumerate(c) if math.dist(p, c[i - 1]) > 1e-6]
            if len(c) >= 3 and abs(area(c)) > 1e-5:
                kit.poly([(p[0], y, p[1]) for p in c], mat, face=(0, -1 if down else 1, 0))


def upright(a, b, y0, y1, mat, toward, holes=(), tint=(1, 1, 1), kind="wall"):
    """A wall from a to b that shows its face toward `toward` (a plan direction). holes: (s0, s1, y0, y1) along it."""
    using(tint=tint, kind=kind)
    L = math.dist(a, b)
    holes = [(max(0, s0), min(L, s1), max(y0, h0), min(y1, h1)) for s0, s1, h0, h1 in holes if s1 > .01 and s0 < L - .01]
    S = [0, L, *[h[k] for h in holes for k in (0, 1)]]
    S = sorted(set(round(s, 5) for s in S + [k * CELL for k in range(1, int(L / CELL) + 1) if all(abs(k * CELL - e) > .3 for e in S)]))
    Y = [y0, y1, *[h[k] for h in holes for k in (2, 3)]]
    low = [y0 + .3] if y1 - y0 > 1 else []
    Y = sorted(set(round(y, 5) for y in Y + [q for q in low + [y0 + k * 1.2 for k in range(1, int((y1 - y0) / 1.2) + 1)] if y0 < q < y1 and all(abs(q - e) > .2 for e in Y)]))
    d = np.subtract(b, a) / L
    P = lambda s, y: (a[0] + d[0] * s, y, a[1] + d[1] * s)
    for s0, s1 in zip(S, S[1:]):
        for h0, h1 in zip(Y, Y[1:]):
            ms, mh = (s0 + s1) / 2, (h0 + h1) / 2
            if any(q[0] < ms < q[1] and q[2] < mh < q[3] for q in holes):
                continue
            kit.poly([P(s0, h0), P(s1, h0), P(s1, h1), P(s0, h1)], mat, face=(toward[0], 0, toward[1]))


def edges(ring):
    """(a, b, the way into the room) of each side."""
    ring = [tuple(p) for p in ring]
    turn = 1 if area(ring) > 0 else -1
    for a, b in zip(ring, ring[1:] + ring[:1]):
        L = math.dist(a, b)
        yield a, b, (-(b[1] - a[1]) / L * turn, (b[0] - a[0]) / L * turn)


WINDOWS = []


def holes_in(name, room, a, b, n):
    """The ways and the windows cut in one side of a room."""
    L = math.dist(a, b)
    d = np.subtract(b, a) / L
    along = lambda p: float(np.dot(np.subtract(p, a), d))
    off = lambda p: float(np.dot(np.subtract(p, a), n))
    out = []
    for one, two, (u0, v0, u1, v1), h in WAYS:
        if name not in (one, two):
            continue
        near = [c for c in rect(u0, v0, u1, v1) if abs(off(c)) < .02]
        if len(near) == 2 and all(-.01 < along(c) < L + .01 for c in near):
            s = sorted(along(c) for c in near)
            out.append((s[0], s[1], room["floor"], room["floor"] + h))
    if room["floor"] == LOW:
        for p, q, y0, y1 in GLASS:
            if -.62 < off(p) < -.08 and -.62 < off(q) < -.08:
                s0, s1 = sorted((along(p), along(q)))
                s0, s1 = max(s0, .12), min(s1, L - .12)
                y0, y1 = max(y0 + .1, LOW), min(y1, room["ceil"] - .12)
                if s1 - s0 > .5 and not any(s0 < o[1] and s1 > o[0] for o in out):
                    out.append((s0, s1, y0, y1))
                    pt = lambda s, k=0: tuple(np.add(a, d * s) - np.multiply(n, k))
                    WINDOWS.append(dict(room=name, a=pt(s0), b=pt(s1), bottom=y0, top=y1, n=n, gap=-(off(p) + off(q)) / 2))
    return out


def room_walls(name, room):
    using(room=name)
    white = col(*room["wall"])
    for a, b, n in edges(room["ring"]):
        cut = holes_in(name, room, a, b, n)
        y0, y1 = room["floor"], room["ceil"]
        if name == "balcony":
            # one tall wall round the court: below is the court's own (its ceiling is the floor of the balcony)
            pass
        upright(a, b, y0, y1, PLAIN, n, cut, white)
        # a dark foot along the wall
        L = math.dist(a, b)
        d = np.subtract(b, a) / L
        stops = sorted([(s0, s1) for s0, s1, h0, _ in cut if h0 <= y0 + .01])
        s = 0
        using(tint=tuple(c * .42 for c in white), kind="wall")
        for s0, s1 in stops + [(L, L)]:
            if s0 - s > .05:
                p, q = np.add(a, d * s) + np.multiply(n, .015), np.add(a, d * s0) + np.multiply(n, .015)
                kit.poly([(p[0], y0, p[1]), (q[0], y0, q[1]), (q[0], y0 + .11, q[1]), (p[0], y0 + .11, p[1])], PLAIN, face=(n[0], 0, n[1]))
            s = s1


def build_rooms():
    for name, room in ROOMS.items():
        using(room=name)
        pieces = room.get("pieces", [room["ring"]])
        mat, tint = FLOORS[room["floormat"]]
        if name == "deck":
            f_, c_ = section(DECK), section(DECK_CEIL)
            sheet(f_, DECK, mat, tint=tint)
            sheet(c_, DECK_CEIL, PLAIN, down=True, tint=col(214, 208, 198), kind="ceiling")
            continue
        for p in pieces:
            sheet(p, room["floor"], mat, holes=HOLES if name == "balcony" else (), tint=tint)
            c = (66, 48, 36) if name == "weave" else (92, 88, 82) if name == "tower-hall" else (240, 238, 232)
            sheet(p, room["ceil"], PLAIN, down=True, holes=HOLES if name == "court" else PANES.get(name, ()), tint=col(*c), kind="ceiling")
        room_walls(name, room)
    # the ways between rooms: floor, head and two sides
    for one, two, (u0, v0, u1, v1), h in WAYS:
        r = ROOMS[two if one == "door" else one]
        using(room=two if one == "door" else one)
        y, along_u = r["floor"], (u1 - u0) < (v1 - v0)  # walked along u
        mat, tint = FLOORS["stone" if r["floormat"] == "stone" else "wood"]
        kit_floor = rect(u0, v0, u1, v1)
        using(tint=tint, kind="floor")
        kit.flat(kit_floor, y, mat)
        w = tuple(c * .92 for c in col(*r["wall"]))
        using(tint=w, kind="wall")
        kit.flat(kit_floor, y + h, PLAIN, down=True)
        for (a, b, n) in ([((u0, v0), (u1, v0), (0, 1)), ((u0, v1), (u1, v1), (0, -1))] if along_u else [((u0, v0), (u0, v1), (1, 0)), ((u1, v0), (u1, v1), (-1, 0))]):
            upright(a, b, y, y + h, PLAIN, n, tint=w)
    # window reveals, back to the glass
    for w in WINDOWS:
        using(room=w["room"], tint=col(228, 222, 210), kind="wall")
        a, b, n, g = np.array(w["a"]), np.array(w["b"]), np.array(w["n"]), w["gap"] + .06
        a2, b2 = a - n * g, b - n * g
        q = lambda p, y: (p[0], y, p[1])
        for pts, face in [([q(a, w["bottom"]), q(b, w["bottom"]), q(b2, w["bottom"]), q(a2, w["bottom"])], (0, 1, 0)),
                          ([q(a, w["top"]), q(b, w["top"]), q(b2, w["top"]), q(a2, w["top"])], (0, -1, 0)),
                          ([q(a, w["bottom"]), q(a2, w["bottom"]), q(a2, w["top"]), q(a, w["top"])], (*(b - a),)),
                          ([q(b, w["bottom"]), q(b2, w["bottom"]), q(b2, w["top"]), q(b, w["top"])], (*(a - b),))]:
            face = face if len(face) == 3 else (face[0], 0, face[1])
            kit.poly(pts, PLAIN, face=face)
        # its own thin pane, for when the game takes the dark glass of the outside away
        using(tint=(1, 1, 1), kind="thing")
        kit.poly([q(a2, w["bottom"]), q(b2, w["bottom"]), q(b2, w["top"]), q(a2, w["top"])], GLAZE, face=(n[0], 0, n[1]))
        # under it a sill that faces the street, down to the foot of the outside's glass
        using(tint=col(150, 144, 134), kind="thing")
        kit.poly([q(a2, -.05), q(b2, -.05), q(b2, w["bottom"]), q(a2, w["bottom"])], PLAIN, face=(-n[0], 0, -n[1]))
        # thin bronze bars on the glass
        L = float(np.linalg.norm(b - a))
        d = (b - a) / L
        k = max(1, round(L / 1.6))
        using(tint=col(60, 50, 42), kind="thing")
        for i in range(1, k):
            p = a2 + d * (L * i / k) + n * .05
            bar(p, d, n, .03, .05, w["bottom"], w["top"])


def bar(p, d, n, hw, hd, y0, y1, mat=None):
    """An upright bar at p with half width hw along d and half depth hd along n."""
    ring = [tuple(p + d * i * hw + n * j * hd) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    kit.walls(ring, y0, y1, PLAIN if mat is None else mat)


def block(u0, v0, u1, v1, y0, y1, mat=None, top=True, under=False):
    mat = PLAIN if mat is None else mat
    kit.walls(rect(u0, v0, u1, v1), y0, y1, mat)
    if top:
        kit.flat(rect(u0, v0, u1, v1), y1, mat)
    if under:
        kit.flat(rect(u0, v0, u1, v1), y0, mat, down=True)


# bright panes in the ceilings: daylight from the roof lights
PANES = {"balcony": [(-6.0, -17.0, 20.0, -13.0), (-6.0, -9.5, 20.0, -5.5), (-6.0, -2.0, 20.0, 2.0)],
         "light": [(5.0, 14.0, 9.0, 33.0), (28.0, 14.0, 32.0, 33.0), (14.0, 14.0, 17.0, 33.0), (20.5, 14.0, 23.5, 33.0)],
         "land": [(41.0, -21.0, 44.0, 5.0), (51.0, -21.0, 54.0, 5.0)]}


def build_light():
    for name, panes in PANES.items():
        c = ROOMS[name]["ceil"]
        using(room=name)
        for h in panes:
            using(tint=(1.0, .99, .95), kind="lamp")
            kit.flat(rect(*h), c + .45, LAMP, down=True)
            for a, b, n in edges(rect(*h)):
                upright(a, b, c, c + .45, PLAIN, n, tint=col(244, 242, 236), kind="lamp")
    # light tracks: a dark rail with small bright heads, over each hung wall
    for i, name, u, v, y, n in HUNG:
        room = ROOMS[name]
        w = ART[i]["size"][0]
        c = room["ceil"]
        p = np.array([u, v]) + np.multiply(n, 1.6)
        d = np.array([-n[1], n[0]], float)
        if any(h[0] - .2 < p[0] < h[2] + .2 and h[1] - .2 < p[1] < h[3] + .2 for h in PANES.get(name, ())):
            continue
        using(room=name, tint=col(40, 40, 42))
        a, b = p - d * w * .55, p + d * w * .55
        lo, hi = np.minimum(a, b) - .02, np.maximum(a, b) + .02
        block(lo[0], lo[1], hi[0], hi[1], c - .10, c - .04, top=False, under=True)
        for k in range(max(2, round(w / 1.2))):
            q = a + (b - a) * (k + .5) / max(2, round(w / 1.2))
            using(tint=col(40, 40, 42))
            kit.cylinder(q[0], q[1], .055, c - .34, c - .10, 8, PLAIN)
            using(tint=(1, .93, .78), kind="lamp")
            kit.flat([(q[0] + .05 * math.cos(t), q[1] + .05 * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 8, endpoint=False)], c - .341, LAMP, down=True)


def build_pictures():
    for i, name, u, v, y, n in HUNG:
        a = ART[i]
        w, h = a["size"]
        x0, y0, tw, th = a["at"]
        n = np.array(n, float)
        d = np.array([n[1], -n[0]])  # to the right for someone who looks at it
        c = np.array([u, v], float)
        Y = ROOMS[name]["floor"] + y
        P = lambda s, k, o: (c[0] + d[0] * s + n[0] * o, Y + k, c[1] + d[1] * s + n[1] * o)
        modern = a["room"] in ("modern", "weave", "mural")
        f = .035 if modern else .13
        tone = col(52, 46, 42) if modern else [col(172, 132, 68), col(150, 108, 54), col(120, 82, 46)][i % 3]
        using(room=name, tint=(1, 1, 1), kind="art")
        kit.poly([P(-w / 2, -h / 2, .045), P(w / 2, -h / 2, .045), P(w / 2, h / 2, .045), P(-w / 2, h / 2, .045)], ARTMAT,
                 uv=[(x0, y0 + th), (x0 + tw, y0 + th), (x0 + tw, y0), (x0, y0)], face=(n[0], 0, n[1]))
        # the frame: a front that slopes in to the canvas, and its sides
        W, H = w / 2, h / 2
        o_, i_ = .085 if not modern else .06, .05
        corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        for (sa, ka), (sb, kb) in zip(corners, corners[1:] + corners[:1]):
            k = 1.0 if ka == kb == 1 else .72 if ka == kb else .86  # lit from above
            using(tint=tuple(t * k for t in tone), kind="art")
            kit.poly([P(sa * (W + f), ka * (H + f), o_), P(sb * (W + f), kb * (H + f), o_), P(sb * W, kb * H, i_), P(sa * W, ka * H, i_)], PLAIN, face=(n[0], 0, n[1]))
            side = (d * (sa + sb) / 2)
            kit.poly([P(sa * (W + f), ka * (H + f), 0), P(sb * (W + f), kb * (H + f), 0), P(sb * (W + f), kb * (H + f), o_), P(sa * (W + f), ka * (H + f), o_)], PLAIN,
                     face=(side[0], (ka + kb) / 2, side[1]))
        # its shadow on the wall, and the label
        for g, k in ((.05, .72), (.11, .88)):
            using(tint=tuple(t * k for t in col(*ROOMS[name]["wall"])), kind="wall")
            q = .012 - g * .06
            kit.poly([P(-W - f - g * .4, -H - f - g * 1.6, q), P(W + f + g * .4, -H - f - g * 1.6, q), P(W + f + g * .4, H, q), P(-W - f - g * .4, H, q)], PLAIN, face=(n[0], 0, n[1]))
        using(tint=col(244, 242, 236), kind="art")
        s = W + f + .28
        kit.poly([P(s, -.16 + 1.35 - y, .012), P(s + .2, -.16 + 1.35 - y, .012), P(s + .2, -.02 + 1.35 - y, .012), P(s, -.02 + 1.35 - y, .012)], PLAIN, face=(n[0], 0, n[1]))


STAIRS_N = 36
THINGS = []  # what stops a walker: (id, ring, bottom or None, top)


def solid(name, ring, top, under=None):
    THINGS.append(dict(id=f"{name}-{len(THINGS)}", ring=[[round(float(a), 3), round(float(b), 3)] for a, b in ring], top=round(float(top), 3), **({} if under is None else {"under": round(float(under), 3)})))


def build_stairs():
    u0, u1, v0, v1 = STAIR["u0"], STAIR["u1"], STAIR["v0"], STAIR["v1"]
    using(room="court")
    tr, rise = (u1 - u0) / STAIRS_N, (UP - LOW) / STAIRS_N
    for k in range(STAIRS_N):
        a, y = u0 + tr * k, LOW + rise * k
        for i in range(2):
            va, vb = v0 + (v1 - v0) * i / 2, v0 + (v1 - v0) * (i + 1) / 2
            using(tint=(.6, .6, .6), kind="stair")
            kit.poly([(a, y, va), (a, y, vb), (a, y + rise - .035, vb), (a, y + rise - .035, va)], STONE, face=(-1, 0, 0))
            using(tint=(1, 1, 1), kind="stair")  # (the edge of the tread: seen from below it is all there is of it)
            kit.poly([(a, y + rise - .035, va), (a, y + rise - .035, vb), (a, y + rise, vb), (a, y + rise, va)], STONE, face=(-1, 0, 0))
            # a dark strip along the front of each step, so the flight reads from below and from the top
            for b, c, t in ((a, a + .06, .42), (a + .06, a + tr, 1)):
                using(tint=(t, t, t), kind="stair")
                kit.poly([(b, y + rise, va), (c, y + rise, va), (c, y + rise, vb), (b, y + rise, vb)], STONE, face=(0, 1, 0))
    # the sides (walls to the floor), with a stone cheek and a glass rail
    for v, n in ((v0, -1), (v1, 1)):
        o = v + n * .3
        slope = lambda u: LOW + (UP - LOW) * (u - u0) / (u1 - u0)
        for k in range(9):
            a, b = u0 - .3 + (u1 - u0 + .3) * k / 9, u0 - .3 + (u1 - u0 + .3) * (k + 1) / 9
            ya, yb = max(LOW, slope(a)) + .22, max(LOW, slope(b)) + .22
            using(tint=col(222, 214, 198), kind="wall")
            kit.poly([(a, LOW, o), (b, LOW, o), (b, yb, o), (a, ya, o)], PLAIN, face=(0, 0, n))
            kit.poly([(a, ya - .5, v), (b, yb - .5, v), (b, yb, v), (a, ya, v)], PLAIN, face=(0, 0, -n))
            kit.poly([(a, ya, v), (b, yb, v), (b, yb, o), (a, ya, o)], PLAIN, face=(0, 1, 0))
            m = v + n * .15
            using(tint=(1, 1, 1))
            kit.poly([(a, ya, m), (b, yb, m), (b, yb + .85, m), (a, ya + .85, m)], GLAZE, face=(0, 0, n))
            using(tint=col(120, 82, 56))
            tube((a, ya + .88, m), (b, yb + .88, m), .035, .035, 6, PLAIN)
        using(tint=col(222, 214, 198), kind="wall")
        lo, hi = sorted((v, o))
        kit.poly([(u0 - .3, LOW, lo), (u0 - .3, LOW, hi), (u0 - .3, LOW + .22, hi), (u0 - .3, LOW + .22, lo)], PLAIN, face=(-1, 0, 0))
        for k in range(12):
            a, b = u0 - .3 + (u1 - u0 + .3) * k / 12, u0 - .3 + (u1 - u0 + .3) * (k + 1) / 12
            solid("stair-side", rect(a, lo, b, hi), max(LOW, slope(b)) + 1.2)
        # behind: under the landing the stairs end in a wall
    using(tint=col(222, 214, 198), kind="wall")
    upright((u1, v0 - .3), (u1, v1 + .3), LOW, LOW_CEIL, PLAIN, (1, 0), tint=col(222, 214, 198))
    solid("stair-back", rect(u1 - .2, v0 - .3, u1, v1 + .3), LOW_CEIL)
    for k in range(1, 24):  # nobody walks in under the steps
        a = u0 + (u1 - u0) * k / 24
        solid("stair-fill", rect(a, v0, a + (u1 - u0) / 24, v1), LOW + (UP - LOW) * k / 24 - .02)


def build_edges():
    """The edge of the upper floor round the opening, and its rail."""
    using(room="balcony")
    A, B = HOLES
    loop = [(A[0], A[1]), (A[2], A[1]), (A[2], B[1]), (B[2], B[1]), (B[2], B[3]), (A[2], B[3]), (A[2], A[3]), (A[0], A[3])]
    for a, b, n in edges(loop):
        upright(a, b, LOW_CEIL, UP, PLAIN, n, tint=col(226, 220, 208), kind="wall")
        if a == (B[2], B[1]) or b == (B[2], B[3]) and a[0] == B[2]:
            continue  # the head of the stairs is open
        a_, b_ = np.array(a) - np.multiply(n, .12), np.array(b) - np.multiply(n, .12)
        L = float(np.linalg.norm(b_ - a_))
        d = (b_ - a_) / L
        k = max(1, round(L / 2))
        for i in range(k):
            p, q = a_ + d * L * i / k, a_ + d * L * (i + 1) / k
            using(tint=(1, 1, 1))
            kit.poly([(p[0], UP, p[1]), (q[0], UP, q[1]), (q[0], UP + 1.02, q[1]), (p[0], UP + 1.02, p[1])], GLAZE, face=(n[0], 0, n[1]))
        using(tint=col(120, 82, 56))
        tube((a_[0], UP + 1.06, a_[1]), (b_[0], UP + 1.06, b_[1]), .035, .035, 6, PLAIN)
        nn = np.array(n)
        solid("rail", [tuple(a_ - d * .1 - nn * .06), tuple(b_ + d * .1 - nn * .06), tuple(b_ + d * .1 + nn * .06), tuple(a_ - d * .1 + nn * .06)], UP + 1.5, UP - .5)


def build_screens():
    for name, u0, v0, u1, v1, h in SCREENS:
        r = ROOMS[name]
        c = col(*r["wall"])
        using(room=name)
        for a, b, n in edges(rect(u0, v0, u1, v1)):
            upright(a, b, r["floor"], r["floor"] + h, PLAIN, (-n[0], -n[1]), tint=c)
        using(tint=c, kind="floor")
        kit.flat(rect(u0, v0, u1, v1), r["floor"] + h, PLAIN)
        solid("screen", rect(u0, v0, u1, v1), r["floor"] + h, None if r["floor"] == LOW else r["floor"] - .3)


def build_lifts():
    for name, u, v, hw, dep in LIFTS:
        r = ROOMS[name]
        y, top = r["floor"], r["ceil"]
        using(room=name)
        t = .35
        o = rect(u - hw - t, v, u + hw + t, v + dep + t)
        shell = col(74, 62, 52)
        for a, b, n in edges(o):
            front = abs(a[1] - v) < .01 and abs(b[1] - v) < .01
            s = sorted(abs(q - a[0]) for q in (u - .95, u + .95))
            upright(a, b, y, top, PLAIN, (-n[0], -n[1]), [(s[0], s[1], y, y + 2.45)] if front else (), tint=shell)
        inner = rect(u - hw, v + t, u + hw, v + dep)
        for a, b, n in edges(inner):
            front = abs(a[1] - v - t) < .01 and abs(b[1] - v - t) < .01
            s = sorted(abs(q - a[0]) for q in (u - .95, u + .95))
            upright(a, b, y, y + CAR_H, PLAIN, n, [(s[0], s[1], y, y + 2.45)] if front else (), tint=col(176, 134, 92))
        using(tint=(1, .96, .86), kind="lamp")
        kit.flat(inner, y + CAR_H, LAMP, down=True)
        using(tint=col(96, 72, 52), kind="floor")
        kit.flat(inner, y + .012, PLAIN)
        kit.flat(rect(u - .95, v, u + .95, v + t), y + .012, PLAIN)
        using(tint=col(150, 112, 76), kind="wall")
        kit.flat(rect(u - .95, v, u + .95, v + t), y + 2.45, PLAIN, down=True)
        for x, n in ((u - .95, 1), (u + .95, -1)):
            upright((x, v), (x, v + t), y, y + 2.45, PLAIN, (n, 0), tint=col(150, 112, 76))
        # a bright mark over the door
        using(tint=(1, .9, .7), kind="lamp")
        kit.poly([(u - .3, y + 2.62, v - .01), (u + .3, y + 2.62, v - .01), (u, y + 2.95, v - .01)], LAMP, face=(0, 0, -1))
        low = None if y == LOW else y - .3
        solid("lift", rect(u - hw - t, v, u - hw, v + dep + t), top, low)
        solid("lift", rect(u + hw, v, u + hw + t, v + dep + t), top, low)
        solid("lift", rect(u - hw - t, v + dep, u + hw + t, v + dep + t), top, low)
        solid("lift", rect(u - hw - t, v, u - .95, v + t), top, low)
        solid("lift", rect(u + .95, v, u + hw + t, v + t), top, low)


def lathe(profile, seg, u, v, y, tint, mat=None):
    using(tint=tint)
    kit.lathe([(r, y + h) for r, h in profile], seg, PLAIN if mat is None else mat, cx=u, cz=v)


def plinth(name, u, v, h=.95, w=.35, tone=(232, 228, 220)):
    y = ROOMS[name]["floor"]
    using(room=name, tint=col(*tone))
    block(u - w, v - w, u + w, v + w, y, y + h)
    solid("plinth", rect(u - w, v - w, u + w, v + w), y + h + .6, None if y == LOW else y - .3)
    return y + h


def bench(name, u, v, along_u=True, L=1.1):
    y = ROOMS[name]["floor"]
    a, b = (L, .28) if along_u else (.28, L)
    using(room=name, tint=col(128, 88, 60))
    block(u - a, v - b, u + a, v + b, y + .36, y + .44, under=True)
    using(tint=col(52, 48, 46))
    for s in (-.75, .75):
        p, q = (u + a * s, v) if along_u else (u, v + b * s)
        block(p - (.04 if along_u else .22), q - (.22 if along_u else .04), p + (.04 if along_u else .22), q + (.22 if along_u else .04), y, y + .36, top=False)
    solid("bench", rect(u - a, v - b, u + a, v + b), y + .95, None if y == LOW else y - .3)


def build_things():
    rng = np.random.default_rng(5)
    # the ticket desk and the store
    using(room="court", tint=col(240, 238, 232))
    block(-7.0, -19.0, -6.0, -11.0, LOW, LOW + 1.08)
    using(tint=col(128, 88, 60))
    block(-7.1, -19.1, -5.9, -10.9, LOW + 1.08, LOW + 1.14, under=True)
    solid("desk", rect(-7.1, -19.1, -5.9, -10.9), LOW + 1.6)
    for u in (7.5, 12.0, 22.0, 26.5, 30.8):
        for v in (-34.6, -30.4):
            using(room="store", tint=col(150, 104, 70))
            block(u - 1.2, v - .5, u + 1.2, v + .5, LOW + .78, LOW + .86, under=True)
            using(tint=col(60, 52, 46))
            block(u - 1.1, v - .42, u + 1.1, v + .42, LOW, LOW + .78, top=False)
            solid("table", rect(u - 1.2, v - .5, u + 1.2, v + .5), LOW + 1.5)
            for k in range(7):  # books in piles
                b, h = u - 1.0 + k * .33, .05 + .16 * rng.random()
                using(tint=col(*[int(c) for c in rng.integers(60, 220, 3)]))
                block(b - .12, v - .3, b + .12, v - .02, LOW + .86, LOW + .86 + h)
                block(b - .11, v + .06, b + .12, v + .32, LOW + .86, LOW + .86 + h * .7)
    # clay and bronze vessels
    shapes = [[(0, 0), (.13, 0), (.24, .16), (.27, .32), (.18, .5), (.1, .58), (.13, .66), (.11, .66), (.08, .58)],
              [(0, 0), (.1, 0), (.12, .05), (.3, .2), (.34, .3), (.32, .3), (.1, .12), (0, .1)],
              [(0, 0), (.15, 0), (.17, .3), (.13, .52), (.2, .7), (.18, .7), (.1, .52)],
              [(0, 0), (.09, 0), (.05, .1), (.2, .3), (.24, .46), (.16, .62), (.06, .7), (.09, .8), (.07, .8), (.03, .7)]]
    tones = [(168, 92, 58), (92, 70, 52), (188, 150, 104), (70, 84, 78), (140, 60, 44), (196, 178, 150)]
    k = 0
    for u in (42.0, 47.5, 53.0):
        for v in (-19.0, -12.5, -6.0, 1.5):
            y = plinth("vessels", u, v, .9 + .15 * (k % 2), .36, (214, 206, 190))
            lathe(shapes[k % 4], 20, u, v, y, col(*tones[k % 6]))
            using(tint=(1, 1, 1))
            for a, b, n in edges(rect(u - .36, v - .36, u + .36, v + .36)):
                kit.poly([(a[0], y, a[1]), (b[0], y, b[1]), (b[0], y + .95, b[1]), (a[0], y + .95, a[1])], GLAZE, face=(-n[0], 0, -n[1]))
            k += 1
    # colored glass on low tables, in the light of the ferns
    hues = [(40, 140, 150), (214, 120, 40), (170, 40, 60), (90, 150, 70), (60, 90, 170), (220, 180, 70)]
    k = 0
    for u in (-42.0, -35.0, -28.5, -18.0, -11.5, -5.0):
        for v in (15.5, 24.0, 32.0):
            y = plinth("glass", u, v, .8, .42, (72, 76, 76))
            s = 1.1 + .5 * rng.random()
            c = hues[k % 6]
            lathe([(r * s, h * s) for r, h in shapes[(k + 1) % 4]], 24, u, v, y, col(*c))
            using(tint=(1, .97, .9), kind="lamp")  # each stands on a lit plate
            kit.flat([(u + .36 * math.cos(t), v + .36 * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 20, endpoint=False)], y + .004, LAMP)
            k += 1
    # three large bronzes in the modern gallery and one in the court
    def knot(room, u, v, R, r, p, q, tone, h):
        y = plinth(room, u, v, h, .8, (226, 222, 214))
        n, m = 96, 8
        t = np.linspace(0, 2 * math.pi, n + 1)
        c = lambda t: np.stack([(R + .45 * R * np.cos(q * t)) * np.cos(p * t), .5 * R * np.sin(q * t), (R + .45 * R * np.cos(q * t)) * np.sin(p * t)], -1)
        C, T = c(t), c(t + 1e-3) - c(t - 1e-3)
        T /= np.linalg.norm(T, axis=1, keepdims=True)
        A = np.cross(T, [0.0, 1.0, 0.0])
        A /= np.linalg.norm(A, axis=1, keepdims=True)
        B = np.cross(T, A)
        th = np.linspace(0, 2 * math.pi, m + 1)
        G = C[:, None] + r * (np.cos(th)[None, :, None] * A[:, None] + np.sin(th)[None, :, None] * B[:, None])
        G = G[..., [0, 2, 1]] * [1, 1, 1]  # stands upright
        G = G + [u, y + R * 1.45 + r, v]
        using(room=room, tint=col(*tone))
        kit.grid(G, PLAIN, smooth=True, closed_u=False, flip=False)

    knot("modern", 18.5, 15.0, .55, .13, 2, 3, (150, 96, 52), .5)
    knot("modern", 31.5, 24.0, .6, .1, 3, 2, (70, 92, 84), .5)
    knot("light", 27.5, 23.0, .6, .12, 2, 5, (176, 70, 48), .45)
    knot("court", 8.0, -12.0, .85, .19, 2, 3, (138, 88, 50), .55)
    # the split stones of the forecourt go on through the door: low blocks to sit on
    for u, v, a, b in ((-12.5, -8.0, 1.1, .6), (2.0, -1.0, 1.4, .7), (16.0, -2.5, .9, .8), (15.5, -17.0, 1.2, .55)):
        using(room="court", tint=(.92, .9, .86))
        for s in (-1, 1):
            lo, hi = sorted((u + s * .02, u + s * a))
            block(lo, v - b, hi, v + b, LOW, LOW + .46, STONE)
        solid("stone", rect(u - a, v - b, u + a, v + b), LOW + .95)
    for name, u, v, along in (("land", 52.5, -8.5, False), ("land", 42.0, -8.5, False), ("rose", 46.0, -31.0, True), ("sea", 24.5, -31.2, True), ("city", 4.5, -30.8, True),
                              ("light", 10.0, 23.0, False), ("weave", -8.0, 24.0, False), ("weave", -23.8, 24.0, False), ("weave", -40.0, 24.0, False), ("modern", 6.0, 28.5, False),
                              ("hall", -30.0, -28.6, True), ("hall", -44.0, -28.6, True), ("tower-hall", -52.0, 30.0, False)):
        bench(name, u, v, along)
    # carved bowls on dark tables under the cloths
    k = 0
    for u in (-6.0, -22.0, -26.0, -38.0, -42.5):
        for v in (14.5, 33.5):
            y = plinth("weave", u, v, .75, .55, (46, 34, 28))
            lathe([(r * 1.4, h * 1.4) for r, h in shapes[1]], 20, u, v, y, col(*[(120, 74, 44), (84, 52, 34), (150, 104, 62)][k % 3]))
            k += 1
    # hanging in the tower hall: rings of brass wire, one in the other
    for u, v, s in ((-63.4, 17.4, 1.0), (-60.4, 14.2, .7), (-53.0, 15.5, 1.15), (-63.2, 31.5, 1.2), (-52.5, 24.0, .8)):
        using(room="tower-hall", tint=col(196, 156, 92))
        c = LOW_CEIL
        y = 3.0
        for j, (dy, r) in enumerate(((.62, .22), (.38, .42), (.05, .55), (-.3, .46), (-.55, .24))):
            t = np.linspace(0, 2 * math.pi, 21)
            G = np.stack([np.stack([u + (r * s + .022 * math.cos(q)) * np.cos(t), np.full_like(t, y + dy * s + .022 * math.sin(q)), v + (r * s + .022 * math.cos(q)) * np.sin(t)], -1) for q in np.linspace(0, 2 * math.pi, 5)], 1)
            kit.grid(G, PLAIN, smooth=True, flip=True)
        for q in range(8):
            a = q * math.pi / 4
            pts = [(r * s, dy * s) for dy, r in ((.62, .22), (.38, .42), (.05, .55), (-.3, .46), (-.55, .24))]
            for (r0, h0), (r1, h1) in zip(pts, pts[1:]):
                tube((u + r0 * math.cos(a), y + h0, v + r0 * math.sin(a)), (u + r1 * math.cos(a), y + h1, v + r1 * math.sin(a)), .009, .009, 3, PLAIN)
        tube((u, y + .62 * s, v), (u, c, v), .006, .006, 3, PLAIN)


def build_front():
    """The entrance: a bronze and glass front across the back of the outside's wedge, with two leaves."""
    v = DOOR["v"] + .30
    a, b = cheek(-1, DOOR["v"]) - .05, cheek(1, DOOR["v"]) + .05
    u0, u1, h = DOOR["u"] - DOOR["half"], DOOR["u"] + DOOR["half"], LOW + DOOR["height"]
    using(room="court")
    dark = col(66, 54, 44)
    # the wall of the front hall seen from outside (its back would be open), with the doorway left out
    upright((a, v), (b, v), 0, SPLIT, PLAIN, (0, -1), [(u0 - a, u1 - a, 0, h)], tint=col(214, 206, 192))
    using(tint=dark)
    for u in (u0 - .06, u1 + .06):
        block(u - .06, v - .12, u + .06, v + .05, 0, h + .12, top=False)
    block(u0 - .12, v - .12, u1 + .12, v + .05, h, h + .14, under=True)
    kit.poly([(u0, -.3, DOOR["v"]), (u1, -.3, DOOR["v"]), (u1, LOW, DOOR["v"]), (u0, LOW, DOOR["v"])], PLAIN, face=(0, 0, -1))
    # leaves: hinged at the sides, each its own node (the game turns them)


def build_blinds():
    """Panes of the outside with no room behind them get a pale blind, 5 cm behind the glass."""
    using(room="hall", tint=col(206, 200, 188), kind="thing")
    for a, b, y0, y1 in GLASS:
        a, b = np.array(a), np.array(b)
        L = float(np.linalg.norm(b - a))
        d = (b - a) / L
        n = np.array([d[1], -d[0]])  # out of the building
        spans = [sorted((float((np.array(w["a"]) - a) @ d), float((np.array(w["b"]) - a) @ d))) for w in WINDOWS if w["room"] != "deck" and abs((np.array(w["a"]) - a) @ n) < .7 and abs((np.array(w["b"]) - a) @ n) < .7
                 and -.7 < (np.array(w["a"]) - a) @ d < L + .7 and -.7 < (np.array(w["b"]) - a) @ d < L + .7]
        s = 0
        for s0, s1 in sorted(spans) + [(L, L)]:
            if s0 - s > .02:
                p, q = a + d * s - n * .05, a + d * s0 - n * .05
                kit.poly([(p[0], y0 - .05, p[1]), (q[0], y0 - .05, q[1]), (q[0], y1 + .05, q[1]), (p[0], y1 + .05, p[1])], PLAIN, face=(n[0], 0, n[1]))
            s = max(s, s1)
        for s0, s1 in spans:  # over the ceiling
            if y1 > LOW_CEIL - .12:
                p, q = a + d * s0 - n * .05, a + d * s1 - n * .05
                kit.poly([(p[0], LOW_CEIL - .12, p[1]), (q[0], LOW_CEIL - .12, q[1]), (q[0], y1 + .05, q[1]), (p[0], y1 + .05, p[1])], PLAIN, face=(n[0], 0, n[1]))


def build_deck():
    """The observation floor: a rail along the glass."""
    using(room="deck", tint=col(120, 82, 56))
    ring = deck_ring
    for a, b in zip(ring, ring[1:] + ring[:1]):
        tube((a[0], DECK + 1.05, a[1]), (b[0], DECK + 1.05, b[1]), .035, .035, 6, PLAIN)
        L = math.dist(a, b)
        for k in range(int(L / 2.2) + 1):
            t = k / int(L / 2.2)
            p = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
            kit.cylinder(p[0], p[1], .022, DECK, DECK + 1.05, 6, PLAIN)
    for a, b, n in edges(ring):
        a, b, n = np.array(a), np.array(b), np.array(n)
        d = (b - a) / np.linalg.norm(b - a)
        solid("deck-rail", [tuple(a - d * .3), tuple(b + d * .3), tuple(b + d * .3 - n * .25), tuple(a - d * .3 - n * .25)], DECK_CEIL, DECK - .3)
        WINDOWS.append(dict(room="deck", a=tuple(a), b=tuple(b), bottom=DECK, top=DECK_CEIL, n=tuple(n), gap=.9))


# ------------------------------------------------------------------ the painted light

def dist_to(ring, u, v):
    d = np.full(len(u), 1e9)
    for a, b in zip(ring, list(ring[1:]) + [ring[0]]):
        e = np.subtract(b, a)
        t = np.clip(((u - a[0]) * e[0] + (v - a[1]) * e[1]) / (e @ e), 0, 1)
        d = np.minimum(d, np.hypot(u - a[0] - e[0] * t, v - a[1] - e[1] * t))
    return d


def shade(P, N, mat):
    out = np.ones((len(P), 3))
    at = 0
    for n, tint, name, kind in TINT.get(mat, []):
        s = slice(at, at + n)
        at += n
        p, q = P[s], N[s]
        r = ROOMS[name]
        u, y, v = p[:, 0], p[:, 1], p[:, 2]
        up = y - r["floor"]
        L = r["light"]
        if kind == "lamp":
            k = np.ones(n)
        elif kind == "art":
            k = np.full(n, min(1, L * 1.12))
        elif kind == "wall":
            top = (SKY if name in ("court", "balcony") else r["ceil"]) - y
            k = L * (.80 + .05 * q[:, 0] - .045 * q[:, 2]) * (1 - .28 * np.exp(-np.maximum(up, 0) / .45)) * (1 - .14 * np.exp(-np.maximum(top, 0) / .7))
            for i, room, pu, pv, py, pn in HUNG:
                if room == name:
                    d = np.abs((u - pu) * pn[0] + (v - pv) * pn[1])
                    if d.min() < .4:
                        w, h = ART[i]["size"]
                        a = np.abs((u - pu) * -pn[1] + (v - pv) * pn[0])
                        k = k + (d < .4) * .26 * L * np.exp(-(a / (w * .62)) ** 4) * np.exp(-((up - py - .3) / (h * .5 + 1.1)) ** 2)
        elif kind in ("floor", "ceiling"):
            ring = r["ring"] if name != "deck" else section(38.6)
            near = dist_to(ring, u, v)
            for room, a, b, c, d, _ in SCREENS:
                if room == name and kind == "floor":
                    near = np.minimum(near, dist_to(rect(a, b, c, d), u, v))
            k = L * (.88 if kind == "floor" else .84) * (1 - (.34 if kind == "floor" else .2) * np.exp(-near / .9))
            if name == "court" and kind == "floor":  # under the opening the day comes down
                inside = (u > VOID[0]) & (u < VOID[2]) & (v > VOID[1]) & (v < VOID[3])
                k = k * np.where(inside, 1.08, .80)
            for w in WINDOWS:
                if w["room"] == name and name != "deck":
                    d = dist_to([w["a"], w["b"]], u, v)
                    k = k + (.24 if kind == "floor" else .1) * np.exp(-d / 2.2)
        elif kind == "stair":
            k = L * (.93 + .04 * q[:, 1]) * np.ones(n)
        else:
            k = L * (.62 + .34 * np.maximum(q[:, 1], 0) + .10 * q[:, 0] - .08 * q[:, 2] - .22 * np.maximum(-q[:, 1], 0))
        out[s] = np.clip(np.outer(k, tint), 0, 1)
    assert at == len(P), (mat, at, len(P))
    return out


kit.shade = shade

build_rooms()
build_light()
build_pictures()
build_stairs()
build_edges()
build_screens()
build_lifts()
build_things()
build_front()
build_blinds()
build_deck()

# ------------------------------------------------------------------ the plan for the game
R = lambda ring: [[round(float(a), 3), round(float(b), 3)] for a, b in ring]
tour = [[-14.3, -40], [-14.3, -27], [-14.3, -22.5], [-19, -22.2], [-35, -26.8], [-50, -26.8], [-35, -26.8], [-19, -22.2], [-12, -22], [-4, -23], [-3, -28], [-3, -23], [16.5, -23],
        [16.5, -32.5], [16.5, -23], [34, -20.5], [35, -19], [39.5, -19], [39.5, 3], [35, 3], [29.5, 6.5], [29.5, 14], [21.5, 14], [21.5, 33], [14.5, 33], [14.5, 13.5], [7.5, 13.5], [4, 22.5],
        [-2.5, 22.5], [-2.5, 28], [-14.5, 28], [-14.5, 17.4], [-45, 17.4], [-51, 17.4], [-58.3, 20], [-51, 17.4], [-45, 17.4], [-14.5, 17.4], [-2.5, 17.4], [-2.5, 22.5], [8, 22.5], [8, 13], [12.5, 12], [12.5, 6],
        [20.5, 3], [20.5, -10], [35.7, -10], [35.7, .5], [40, .5], [44.5, 4.5], [50.5, 4.5], [50.5, -20], [46.7, -21], [46.7, -28], [43, -33.8], [37, -31.4], [32, -31.4], [28, -33.8], [21, -33.8], [17, -31.4], [11, -31.4], [8.5, -33.8], [1.5, -33.8], [1.5, -28.6], [4.2, -28],
        [4.2, -22], [-12.5, -22], [-12.5, 5], [16.5, 6.3], [16.5, 12], [7, 13], [4, 22.5], [-2.5, 22.5], [-2.5, 28.6], [-12, 28.6], [-12, 33.2], [-12, 15], [-19.5, 15.2], [-28.5, 15.4], [-34.5, 15.2], [-34.5, 28], [-34.5, 15.2], [-28.5, 15.4], [-19.5, 15.2], [-12, 15], [-2.5, 16.5], [-2.5, 22.5], [4, 22.5], [7, 13],
        [16.5, 12], [16.5, 6.3], [35.7, 6.3], [35.7, -10], [20.5, -10], [12, -18.2], [-4, -21.5], [-14.3, -22.3], [-14.3, -27], [-14.3, -40]]
plan = {
    "about": "Written by assets/blender/models/de_young_inside.py: change it there.",
    "heading": round(HEADING, 3), "floor": LOW, "up": UP, "deck": DECK,
    "door": {"at": [DOOR["u"], round(DOOR["v"] + .30, 3)], "half": DOOR["half"], "height": DOOR["height"]},
    "rooms": [dict(id=n, ring=R(r["ring"]), floor=r["floor"], ceiling=SKY if n == "court" else r["ceil"], middle=m, **({"lift": True} if r.get("lift") else {}))
              for (n, r), m in zip(ROOMS.items(), [[3, -10], [-40, -26], [-2, -27.5], [17, -32.5], [45, -9], [18, 20], [-14.5, 28], [-58, 18], [-12.5, -15], [43.5, -12], [43, -33.5], [21, -33.5], [8, -33.8], [23, 19], [-12, 28], [-57, 25.5]])],
    "ways": [dict(between=[a, b], ring=R(rect(*q)), floor=ROOMS[b]["floor"], height=h) for a, b, q, h in WAYS],
    "holes": [R(rect(*h)) for h in HOLES],
    "stair": {"from": [STAIR["u0"], (STAIR["v0"] + STAIR["v1"]) / 2, LOW], "to": [STAIR["u1"], (STAIR["v0"] + STAIR["v1"]) / 2, UP], "half": (STAIR["v1"] - STAIR["v0"]) / 2},
    "lift": [{"name": n, "at": [u, round(v + 1.5, 3)], "floor": ROOMS[n]["floor"], "out": [0, -1]} for n, u, v, _, _ in LIFTS],
    "windows": [{"room": w["room"], "from": [round(float(c), 3) for c in w["a"]], "to": [round(float(c), 3) for c in w["b"]], "bottom": w["bottom"], "top": w["top"]} for w in WINDOWS],
    "skin": R(K.ccw(outline(True))), "skinUp": R(K.ccw(outline(False))), "tower": R(section(38.6)), "deckFloor": R(section(DECK)),
    "solids": THINGS, "tour": tour,
    "pictures": [ART[h[0]]["title"] for h in sorted(HUNG)],
}
with open(os.path.join(K.REPO, "waterfront", "de-young", "plan.json"), "w") as f:
    f.write(json.dumps(plan, separators=(",", ":")).replace('],"', '],\n"').replace('},{', '},\n{') + "\n")


def mesh(name, P, N, I, mat, extra_attributes=None):
    """A mesh without normals (unlit), and without a place in a picture where it has none: 1.5 MB less."""
    g = kit.w.gltf
    at = kit.w.mesh_with_normals(name, P, N[:1], I, mat, extra_attributes={k: v for k, v in extra_attributes.items() if k != "TEXCOORD_0" or "baseColorTexture" in g["materials"][mat]["pbrMetallicRoughness"]})
    del g["meshes"][at]["primitives"][0]["attributes"]["NORMAL"]
    return at


kit.w.mesh_with_normals, kit.w.mesh = kit.w.mesh, mesh
print(kit.triangles(), "triangles;", len(HUNG), "pictures;", len(WINDOWS), "windows")
kit.write("de-young-inside.glb", "de-young-inside", budget=70_000, extras={"pictures": plan["pictures"]})
