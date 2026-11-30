"""Pier 39 parking garage (2550 Powell Street, the block of Beach, Powell and Stockton Streets
and The Embarcadero) -> public/models/pier39-garage.glb and its far tier
public/models/pier39-garage_far.glb.

Run in headless Blender (its Python has numpy) or any Python with numpy:
    blender -b --factory-startup -noaudio --python-exit-code 1 --python assets/blender/models/pier39_garage.py

Plan and height come from the city record piece this model replaces: "201006.0000037:span:garage",
the solid end that src/io/street-spans.ts cuts from the combined Pier 39 record (parcel 0015001)
in public/tiles/sf/t-4_-3.collider.json. The piece is a 114 x 61 m block, the roof 15 m over the
street (LiDAR 12 to 18 m). The plan is squared to that outline within half a metre: the deep west
half reaches The Embarcadero, the east half steps back behind a row of trees, the north-east tower
stands out over the Stockton Street plaza, and the pedestrian bridge (span:pier39) lands beside it.

What the photographs show, and what is drawn (sources in the asset-pass SOURCES.md):
- An open-deck cast concrete garage: the ground floor and four parking decks behind a light grey
  frame, and parking on the roof. Square columns at an 8.1 m bay stand in front of each slab edge;
  at each slab a wide cap block (the end of the floor beam) projects past the column. On each deck
  edge a band of dark weathered timber boards forms the guard, two steel cables above it. The roof
  has a plain concrete parapet. Inside: transverse beams, girders with painted "SLOW" notices,
  blue-banded columns, white stall lines; yellow stall lines and light poles on the roof.
- The ground floor is closed by chain-link panels between the columns behind a clipped hedge on
  Beach and Powell Streets. The vehicle entrance is the second bay from Stockton on Beach Street
  (a hanging clearance bar, 6 ft 8 in, two barrier arms, a striped awning); the exit is on the
  Stockton plaza side under a blue and white striped "PUBLIC PARKING" awning.
- The south-west and north-west corners are ribbed concrete stair towers rising above the roof,
  ivy climbing the south-west one. The west end of the Beach Street front is a planted wall: three
  bays of ivy on a trellis with rows of small white planters.
- The north-east tower carries a tall mural of grey whales surfacing in a blue sea (an original
  painting drawn here, no artist mark), lit by floodlights on arms at its top.
- The pedestrian bridge from Pier 39 reaches the third level beside that tower; the landing is a
  short platform with glazed doors in the deck face.
- No brand marks: a white "P" on blue, "PUBLIC PARKING", "PIER 39" on the wayfinding panel by the
  bridge (a place name), arrows, "SLOW", "ENTER", "EXIT", "DO NOT ENTER" and the clearance bar.

Night: the deck soffits and floors are light_office_glass materials whose emissive maps are pools
of cool white under each fixture (the fixtures are light_tower_flood), the roof pole lamps are
light_bridge_lamp, the bridge doors glow, the mural floodlights are light_tower_flood. Nothing
blends; the chain-link, the stencils and the climbing ivy are alpha cut-outs.

Parked cars are not in this file: the root node's extras list the occupied stalls ("parkedCars":
x, y, z, yaw, colour index, length scale, shade per car, in this model's frame) and
waterfront/pier39-garage/index.js draws them as instanced stand-ins. The far tier (under 3,000
triangles, swapped in past 900 m by the same module) is the banded block, the roof, the towers,
the planted wall and the mural.

Frame: glTF metres, +y up; origin on the ground at the plan centre; +x runs east along Beach
Street, the front (The Embarcadero face) toward -z. Placement: content/landmarks.json
"pier39-garage". Every texture is drawn here or in ggp_kit; no downloaded pixels.
"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "lib"))
import ggp_kit as K  # noqa: E402

PIECE = "201006.0000037:span:garage"
SOURCE = "201006.0000037"
TERRAIN = K.Terrain(["t-4_-3", "t-3_-3", "t-4_-4", "t-3_-4"])
# The garage piece of the record (src/io/street-spans.ts, cut "garage"), world x, z.
FOOT = [(-1519.8, -1406.3), (-1521.58, -1417.8), (-1526.78, -1416.9), (-1527.32, -1420.24), (-1542.52, -1417.85),
        (-1543.23, -1422.75), (-1581.35, -1417.09), (-1583.54, -1430.79), (-1597.52, -1428.54), (-1597.91, -1431.12),
        (-1600.1, -1430.74), (-1600.52, -1433.83), (-1639.59, -1427.77), (-1638.99, -1422.77), (-1642.81, -1422.25),
        (-1642.94, -1421.46), (-1635.01, -1371.59), (-1630.76, -1372.16), (-1629.99, -1367.14), (-1522.04, -1384.17),
        (-1524.44, -1401.77)]
# The Beach Street face (piece vertices 18 -> 19) sets the model's x axis.
(xa, za), (xb, zb) = FOOT[18], FOOT[19]
HEADING = math.degrees(math.atan2(zb - za, xb - xa)) % 360
OX, OZ = -1581.0, -1400.0
F = K.Frame(OX, OZ, HEADING)
G0 = TERRAIN(OX, OZ)
# The bridge walking surface (src/io/street-spans.ts "pier39" elevations) is the third level.
BRIDGE_TOP = 10.4


def ground(mx, mz):
    return TERRAIN(*F.to_world(mx, mz)) - G0


# ------------------------------------------------------------------ plan (model frame)

S_Z, E_X, W_X = 24.82, 55.95, -57.80
OUTLINE = [(-53.5, S_Z), (E_X, S_Z), (E_X, -11.62), (40.82, -11.62), (40.82, -16.77), (2.30, -16.77),
           (2.30, -30.80), (-12.90, -30.80), (-12.90, -36.50), (-53.60, -36.50), (-53.60, -30.80), (W_X, -30.80),
           (W_X, 19.70), (-53.5, 19.70)]
BAY = (E_X - W_X) / 14.0
XS = [W_X + i * BAY for i in range(15)]
HALF = 9.10
MODULE = 2 * HALF
GIRDERS = [S_Z - MODULE, S_Z - 2 * MODULE, S_Z - 3 * MODULE]  # 6.62, -11.58, -29.78
FLOOR_G = 0.25
LEVELS = [FLOOR_G, 3.45, round(BRIDGE_TOP - G0, 3), 9.70, 12.55, 15.40]
L2, L3, L4, L5, ROOF = LEVELS[1:]
DECKS = LEVELS[1:5]
SLAB = 0.30
PARAPET = ROOF + 1.10
TOWER_TOP = ROOF + 2.75
WHALE_TOP = 18.30

SW_TOWER = [(W_X, 11.80, XS[1], 19.70), (-53.5, 19.70, XS[1], S_Z)]  # (x0, z0, x1, z1) rectangles
NW_TOWER = [(-53.60, -36.50, -45.40, -28.90)]
NE_TOWER = (E_X, -8.33, 61.45, 3.31)
LANDING = [(E_X, 7.06), (61.43, 3.31), (E_X, 3.31)]  # the wedge between the deck, the tower and the bridge
RAMP = (7.60, -10.30, 13.60, 5.30)  # roof ramp opening, down to level 5 toward +z
GREEN = (XS[1], XS[4])  # planted wall on Beach Street
ENTRY = (XS[12], XS[13])  # vehicle entrance bay on Beach Street
EXIT = (8.0, 15.0)  # exit lane on the east face (z range)
HOLES = [*SW_TOWER, *NW_TOWER]


def edges(poly):
    out = []
    n = len(poly)
    for i in range(n):
        a, b = np.array(poly[i], float), np.array(poly[(i + 1) % n], float)
        d = b - a
        L = float(np.linalg.norm(d))
        t = d / L
        nrm = np.array([-t[1], t[0]])
        prev = np.array(poly[i - 1], float)
        nxt = np.array(poly[(i + 2) % n], float)
        # reflex ends: the turn into this edge (at a) or out of it (at b) is clockwise on the map
        turn = lambda p, q, r: (q[0] - p[0]) * (-(r[1] - q[1])) - (-(q[1] - p[1])) * (r[0] - q[0])
        out.append({"a": a, "b": b, "L": L, "t": t, "n": nrm, "reflex_a": turn(prev, a, b) < 0, "reflex_b": turn(a, b, nxt) < 0})
    return out


assert K.polygon_area([(x, -z) for x, z in OUTLINE]) > 0, "OUTLINE must run counter-clockwise on the map"
EDGES = edges(OUTLINE)


def inside(x, z, poly=OUTLINE):
    c = False
    n = len(poly)
    for i in range(n):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % n]
        if (z1 > z) != (z2 > z) and x < (x2 - x1) * (z - z1) / (z2 - z1) + x1:
            c = not c
    return c


def edge_depth(x, z):
    """Distance from (x, z) to the outline (the open facade), vectorised."""
    x = np.asarray(x, float)
    z = np.asarray(z, float)
    best = np.full(x.shape, 1e9)
    for e in EDGES:
        d, _ = K._segment_dist(x, z, e["a"][0], e["a"][1], e["b"][0], e["b"][1])
        best = np.minimum(best, d)
    return best


def in_rects(x, z, rects, pad=0.0):
    return any(x0 - pad <= x <= x1 + pad and z0 - pad <= z <= z1 + pad for x0, z0, x1, z1 in rects)


def clip_poly(subject, x0, z0, x1, z1):
    """Sutherland-Hodgman: a polygon clipped to an axis-aligned rectangle."""
    out = list(subject)
    for axis, bound, keep_greater in ((0, x0, True), (0, x1, False), (1, z0, True), (1, z1, False)):
        src, out = out, []
        if not src:
            break
        for i in range(len(src)):
            p, q = src[i - 1], src[i]
            pin = p[axis] >= bound if keep_greater else p[axis] <= bound
            qin = q[axis] >= bound if keep_greater else q[axis] <= bound
            if qin:
                if not pin:
                    out.append(_cut(p, q, axis, bound))
                out.append(q)
            elif pin:
                out.append(_cut(p, q, axis, bound))
    clean = []
    for p in out:
        if not clean or abs(p[0] - clean[-1][0]) > 1e-6 or abs(p[1] - clean[-1][1]) > 1e-6:
            clean.append(p)
    if len(clean) > 1 and abs(clean[0][0] - clean[-1][0]) < 1e-6 and abs(clean[0][1] - clean[-1][1]) < 1e-6:
        clean.pop()
    return clean if len(clean) >= 3 and abs(K.polygon_area(clean)) > 1e-4 else []


def _cut(p, q, axis, bound):
    t = (bound - p[axis]) / (q[axis] - p[axis])
    return (p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t)


def rect_minus(r, h):
    x0, z0, x1, z1 = r
    hx0, hz0, hx1, hz1 = h
    if hx1 <= x0 or hx0 >= x1 or hz1 <= z0 or hz0 >= z1:
        return [r]
    out = []
    if hz0 > z0:
        out.append((x0, z0, x1, hz0))
    if hz1 < z1:
        out.append((x0, hz1, x1, z1))
    a, b = max(z0, hz0), min(z1, hz1)
    if hx0 > x0:
        out.append((x0, a, hx0, b))
    if hx1 < x1:
        out.append((hx1, a, x1, b))
    return out


def inset_outline(d):
    """The rectilinear outline moved inward by d (every edge parallel to an axis)."""
    lines = []
    for e in EDGES:
        p = e["a"] - e["n"] * d
        lines.append((p, e["t"]))
    pts = []
    n = len(lines)
    for i in range(n):
        (p1, t1), (p2, t2) = lines[i - 1], lines[i]
        A = np.array([[t1[0], -t2[0]], [t1[1], -t2[1]]])
        s = np.linalg.solve(A, p2 - p1)
        q = p1 + t1 * s[0]
        pts.append((float(q[0]), float(q[1])))
    return pts


def cells(poly, holes=(), step=(BAY / 2, HALF / 2)):
    """The plan cut into grid cells (aligned with the column grid) so vertex shade can vary."""
    xs = np.arange(W_X - 4 * step[0], E_X + 4 * step[0], step[0])
    zs = np.arange(S_Z + 2 * step[1], -40.0 - step[1], -step[1])
    out = []
    for i in range(len(xs) - 1):
        for j in range(len(zs) - 1):
            pieces = [(xs[i], zs[j + 1], xs[i + 1], zs[j])]
            for h in holes:
                pieces = [q for p in pieces for q in rect_minus(p, h)]
            for x0, z0, x1, z1 in pieces:
                c = clip_poly(poly, x0, z0, x1, z1)
                if c:
                    out.append(c)
    return out


def z_runs(x, poly):
    """Inside intervals of the vertical line at x through the polygon."""
    hits = []
    n = len(poly)
    for i in range(n):
        (x1, z1), (x2, z2) = poly[i], poly[(i + 1) % n]
        if (x1 > x) != (x2 > x):
            hits.append(z1 + (z2 - z1) * (x - x1) / (x2 - x1))
    hits.sort()
    return list(zip(hits[0::2], hits[1::2]))


def x_runs(z, poly):
    hits = []
    n = len(poly)
    for i in range(n):
        (x1, z1), (x2, z2) = poly[i], poly[(i + 1) % n]
        if (z1 > z) != (z2 > z):
            hits.append(x1 + (x2 - x1) * (z - z1) / (z2 - z1))
    hits.sort()
    return list(zip(hits[0::2], hits[1::2]))


kit = K.Kit()
rng = np.random.default_rng(39)

# ------------------------------------------------------------------ stroke font (signs, stencils)

GLYPHS = {
    "A": [[(0, 0), (0, 4), (2, 6), (4, 4), (4, 0)], [(0, 3), (4, 3)]],
    "B": [[(0, 0), (0, 6), (3, 6), (4, 5), (4, 4), (3, 3), (0, 3)], [(3, 3), (4, 2), (4, 1), (3, 0), (0, 0)]],
    "C": [[(4, 5), (3, 6), (1, 6), (0, 5), (0, 1), (1, 0), (3, 0), (4, 1)]],
    "D": [[(0, 0), (0, 6), (3, 6), (4, 5), (4, 1), (3, 0), (0, 0)]],
    "E": [[(4, 6), (0, 6), (0, 0), (4, 0)], [(0, 3), (3, 3)]],
    "G": [[(4, 5), (3, 6), (1, 6), (0, 5), (0, 1), (1, 0), (3, 0), (4, 1), (4, 3), (2.2, 3)]],
    "I": [[(2, 0), (2, 6)], [(1, 0), (3, 0)], [(1, 6), (3, 6)]],
    "K": [[(0, 0), (0, 6)], [(4, 6), (0, 2)], [(1.4, 3.4), (4, 0)]],
    "L": [[(0, 6), (0, 0), (4, 0)]],
    "N": [[(0, 0), (0, 6), (4, 0), (4, 6)]],
    "O": [[(1, 0), (3, 0), (4, 1), (4, 5), (3, 6), (1, 6), (0, 5), (0, 1), (1, 0)]],
    "P": [[(0, 0), (0, 6), (3, 6), (4, 5), (4, 4), (3, 3), (0, 3)]],
    "R": [[(0, 0), (0, 6), (3, 6), (4, 5), (4, 4), (3, 3), (0, 3)], [(2, 3), (4, 0)]],
    "S": [[(4, 5), (3, 6), (1, 6), (0, 5), (0, 4), (1, 3), (3, 3), (4, 2), (4, 1), (3, 0), (1, 0), (0, 1)]],
    "T": [[(0, 6), (4, 6)], [(2, 6), (2, 0)]],
    "U": [[(0, 6), (0, 1), (1, 0), (3, 0), (4, 1), (4, 6)]],
    "W": [[(0, 6), (1, 0), (2, 3), (3, 0), (4, 6)]],
    "X": [[(0, 0), (4, 6)], [(0, 6), (4, 0)]],
    "3": [[(0, 5), (1, 6), (3, 6), (4, 5), (4, 4), (3, 3), (1.5, 3)], [(3, 3), (4, 2), (4, 1), (3, 0), (1, 0), (0, 1)]],
    "6": [[(4, 5), (3, 6), (1, 6), (0, 5), (0, 1), (1, 0), (3, 0), (4, 1), (4, 2), (3, 3), (1, 3), (0, 2)]],
    "8": [[(1, 3), (0, 4), (0, 5), (1, 6), (3, 6), (4, 5), (4, 4), (3, 3), (1, 3), (0, 2), (0, 1), (1, 0), (3, 0), (4, 1), (4, 2), (3, 3)]],
    "9": [[(4, 3), (1, 3), (0, 4), (0, 5), (1, 6), (3, 6), (4, 5), (4, 1), (3, 0), (1, 0), (0, 1)]],
    "'": [[(2, 6), (2, 4.4)]],
    '"': [[(1.2, 6), (1.2, 4.4)], [(2.8, 6), (2.8, 4.4)]],
    "-": [[(1, 3), (3, 3)]],
    ">": [[(0, 3), (4, 3)], [(2.3, 4.8), (4, 3), (2.3, 1.2)]],
    " ": [],
}


def draw_text(img, text, x0, y0, h, color, weight=0.17, spacing=1.45):
    """Stroke letters into img (H, W, C float) with the top-left of the first cell at (x0, y0), cap height h px."""
    H, W = img.shape[:2]
    s = h / 6.0
    r = max(0.8, weight * h * 0.5)
    for k, ch in enumerate(text):
        ox = x0 + k * 4 * s * spacing
        strokes = GLYPHS[ch]
        if not strokes:
            continue
        xa, xb = int(max(0, ox - r - 2)), int(min(W, ox + 4 * s + r + 2))
        ya, yb = int(max(0, y0 - r - 2)), int(min(H, y0 + 6 * s + r + 2))
        if xa >= xb or ya >= yb:
            continue
        yy, xx = np.mgrid[ya:yb, xa:xb]
        px, py = xx + 0.5, yy + 0.5
        d = np.full(px.shape, 1e9)
        for line in strokes:
            for (ax, ay), (bx, by) in zip(line, line[1:]):
                dd, _ = K._segment_dist(px, py, ox + ax * s, y0 + (6 - ay) * s, ox + bx * s, y0 + (6 - by) * s)
                d = np.minimum(d, dd)
        cov = np.clip(r + 0.5 - d, 0, 1)[..., None]
        img[ya:yb, xa:xb] = img[ya:yb, xa:xb] * (1 - cov) + np.asarray(color, float) * cov


def text_width(text, h, spacing=1.45):
    s = h / 6.0
    return (len(text) - 1) * 4 * s * spacing + 4 * s


def draw_centred(img, text, cx, y0, h, color, weight=0.17, spacing=1.45, fit=None):
    """Like draw_text, centred on cx; shrinks the cap height until the line fits `fit` pixels."""
    while fit is not None and text_width(text, h, spacing) > fit and h > 6:
        h *= 0.94
    draw_text(img, text, cx - text_width(text, h, spacing) / 2, y0, h, color, weight, spacing)


# ------------------------------------------------------------------ textures

def concrete_set(N=1024, size=4.0, seed=3, rgb=(166, 164, 158), streaks=0.09):
    n1 = K.noise(N, seed, beta=1.6, low=6)
    n2 = K.noise(N, seed + 1, beta=2.4, low=2)
    st = K.noise(N, seed + 2, beta=2.0, low=3, stretch=(0.22, 6.0))
    speck = K.blur((rng.random((N, N)) < 0.004).astype(float), 0.8)
    tone = 1 + 0.05 * n1 + 0.025 * n2 - streaks * K.smooth(0.3, 2.0, st) - 0.25 * np.clip(speck * 3, 0, 1)
    alb = K.lin(rgb) * tone[..., None]
    h = 0.35 * n2 - 1.2 * np.clip(speck * 3, 0, 1)
    return K.srgb8(alb), K.normal_map(h, 1.6)


def ribbed_set(N=512, size=2.4, seed=21):
    alb8, _ = concrete_set(N, size, seed, rgb=(170, 166, 158), streaks=0.1)
    u, v = K.grid_uv(N, N)
    X = u * size
    ph = (X % 0.30) / 0.30
    rib = np.abs(np.sin(math.pi * ph)) ** 0.6
    n2 = K.noise(N, seed + 5, beta=2.4, low=2)
    alb = K.lin(alb8.astype(float)) * (0.84 + 0.16 * rib)[..., None]
    return K.srgb8(alb), K.normal_map(rib * 6.0 + 0.3 * n2, 1.4)


def wood_set(W=1024, H=256, size=(4.0, 0.94), seed=7, boards=6):
    u, v = K.grid_uv(H, W)
    X, Y = u * size[0], (1 - v) * size[1]
    bh = size[1] / boards
    row = np.floor(Y / bh)
    ly = Y % bh
    grain = K.noise((H, W), seed, beta=2.2, low=2, stretch=(9.0, 0.35))
    blot = K.noise((H, W), seed + 1, beta=1.4, low=4)
    seam = (np.floor((X + row * 1.37) / 2.4))
    tone = 0.92 + 0.08 * np.sin(row * 2.3 + seam * 1.7) + 0.07 * grain + 0.05 * blot
    base = K.lin((84, 62, 48)) * tone[..., None]
    grey = K.lin((112, 102, 94))
    weather = np.clip(0.35 + 0.35 * blot + 0.25 * (Y / size[1]), 0, 1)[..., None] * 0.62
    alb = base * (1 - weather) + grey * weather * tone[..., None]
    gap = np.minimum(ly, bh - ly) < 0.007
    end = (np.minimum((X + row * 1.37) % 2.4, 2.4 - (X + row * 1.37) % 2.4) < 0.006)
    alb = np.where((gap | end)[..., None], K.lin((30, 24, 20)), alb)
    bolt = (np.hypot((X % 2.4) - 0.12, ly - bh / 2) < 0.012)
    alb = np.where(bolt[..., None], K.lin((70, 66, 60)), alb)
    h = 0.6 * grain - 3.0 * K.smooth(0.012, 0.0, np.minimum(ly, bh - ly)) - 2.0 * end
    return K.srgb8(alb), K.normal_map(h, 1.8)


def floor_set(W=512, H=1024, roof=False, seed=11):
    """One module of deck: a bay (BAY m, u) by two half modules (MODULE m, v from the south line).
    Stall rows 5.2 m deep at both ends, the drive aisle between."""
    u, v = K.grid_uv(H, W)
    X, Y = u * BAY, v * MODULE
    n1 = K.noise((H, W), seed, beta=1.5, low=5)
    n2 = K.noise((H, W), seed + 1, beta=2.4, low=2)
    tone = 1 + 0.05 * n1 + 0.03 * n2
    rgb = (166, 165, 160) if roof else (136, 135, 131)
    alb = K.lin(rgb) * tone[..., None]
    # tyre polish down the aisle, oil drips in the stalls
    aisle = K.smooth(5.0, 6.5, Y) * K.smooth(MODULE - 5.0, MODULE - 6.5, Y)
    track = np.exp(-((Y - MODULE / 2) % 2.6 - 1.3) ** 2 / 0.3) * aisle
    alb = alb * (1 - 0.07 * track * (0.6 + 0.4 * n1))[..., None]
    for k in range(3):
        cx = 0.325 + 2.49 * (k + 0.5)
        for cy in (1.6, MODULE - 1.6):
            r = np.hypot((X - cx) / 0.7, (Y - cy) / 0.9)
            spot = K.smooth(1.0, 0.2, r) * (0.5 + 0.5 * K.smooth(-0.5, 1.0, n2))
            alb = alb * (1 - (0.10 if roof else 0.22) * spot)[..., None]
    paint = K.lin((236, 198, 60)) if roof else K.lin((214, 214, 206))
    stall = (Y < 5.2) | (Y > MODULE - 5.2)
    lines = np.zeros_like(X, dtype=bool)
    for lx in (0.325, 0.325 + 2.49, 0.325 + 4.98, BAY - 0.325):
        lines |= np.abs(X - lx) < (0.07 if roof else 0.05)
    wear = K.smooth(-1.2, 0.6, n2)
    stripe = (lines & stall).astype(float) * (0.65 + 0.35 * wear)
    if roof:
        stripe = stripe * 0.28
        for lx in (0.325, 0.325 + 2.49, 0.325 + 4.98, BAY - 0.325):
            for cy in (0.45, 5.0, MODULE - 5.0, MODULE - 0.45):
                stripe = np.maximum(stripe, (np.hypot(X - lx, (Y - cy) * 1.0) < 0.075).astype(float))
    alb = alb * (1 - stripe[..., None]) + paint * stripe[..., None]
    h = 0.3 * n2 + 0.6 * stripe
    glow = None
    if not roof:
        g = np.zeros_like(X)
        for cy in (HALF / 2, HALF + HALF / 2):
            r = np.hypot((X - BAY / 2) / 2.6, (Y - cy) / 2.3)
            g = g + np.exp(-r * r * 1.6)
        g = 0.05 + 0.33 * np.clip(g, 0, 1)
        glow = K.srgb8(np.array([0.86, 0.93, 1.0]) * g[..., None])
    return K.srgb8(alb), K.normal_map(h, 1.2), glow


def soffit_set(W=256, H=512, seed=13):
    u, v = K.grid_uv(H, W)
    X, Y = u * BAY, v * MODULE
    n1 = K.noise((H, W), seed, beta=1.5, low=4)
    alb = K.lin((172, 171, 166)) * (1 + 0.05 * n1)[..., None]
    g = np.zeros_like(X)
    for cy in (HALF / 2, HALF + HALF / 2):
        r = np.hypot((X - BAY / 2) / 1.7, (Y - cy) / 1.5)
        g = g + np.exp(-r * r * 1.2)
    g = 0.07 + 0.62 * np.clip(g, 0, 1)
    glow = K.srgb8(np.array([0.84, 0.92, 1.0]) * g[..., None])
    return K.srgb8(alb), glow


def chainlink(N=512, size=2.0):
    u, v = K.grid_uv(N, N)
    X, Y = u * size, v * size
    s = 0.06
    a = np.abs(((X + Y) / s) % 1.0 - 0.5)
    b = np.abs(((X - Y) / s) % 1.0 - 0.5)
    w = 0.5 - 0.085
    wire = np.clip((np.maximum(a, b) - w) / 0.03, 0, 1)
    rgb = np.ones((N, N, 3)) * K.lin((150, 154, 150))
    return np.concatenate([K.srgb8(rgb), (wire * 255)[..., None].astype(np.uint8)], -1)


def leaves(N, size, count, length, seed, greens, flowers=0.0, cut=0.0):
    """Tileable leaf cover: RGBA (alpha = leaf coverage after `cut`) and a height map."""
    r = np.random.default_rng(seed)
    col = np.zeros((N, N, 3))
    col[:] = K.lin((22, 34, 18))
    hgt = np.zeros((N, N))
    cov = np.zeros((N, N))
    px = N / size
    Lp = length * px
    R = int(Lp * 0.9) + 2
    yy, xx = np.mgrid[-R:R + 1, -R:R + 1]
    for i in range(count):
        cx, cy = r.random() * N, r.random() * N
        ang = r.random() * math.pi
        sc = 0.7 + 0.6 * r.random()
        ca, sa = math.cos(ang), math.sin(ang)
        lu = (xx * ca + yy * sa) / (Lp * 0.5 * sc)
        lv = (-xx * sa + yy * ca) / (Lp * 0.33 * sc)
        d = lu * lu + lv * lv
        m = d < 1
        if not m.any():
            continue
        h0 = r.random() * 0.6 + i / count
        shade = 0.7 + 0.5 * r.random()
        g = np.asarray(greens[r.integers(len(greens))], float)
        c = K.lin(g) * shade
        if flowers and r.random() < flowers:
            c = K.lin((214, 120, 156)) * (0.8 + 0.3 * r.random())
        hl = h0 + 0.25 * (1 - d)
        ix = (np.round(cx + xx).astype(int)) % N
        iy = (np.round(cy + yy).astype(int)) % N
        sel = m & (hl > hgt[iy, ix])
        vein = 0.88 + 0.12 * np.abs(lv)
        col[iy[sel], ix[sel]] = c * (0.85 + 0.15 * (1 - d[sel]))[:, None] * vein[sel][:, None]
        hgt[iy[sel], ix[sel]] = hl[sel]
        cov[iy[sel], ix[sel]] = 1.0
    alpha = cov
    if cut:
        holes = K.noise(N, seed + 9, beta=1.8, low=3)
        alpha = cov * (holes > -0.2 + cut * 1.2)
    return np.concatenate([K.srgb8(col), (alpha * 255)[..., None].astype(np.uint8)], -1), hgt


def mural(W=768, H=1176, seed=27):
    """Grey whales surfacing in the bay under a pale sky: an original painting after the photographed theme
    (a spy-hopping head rising past the horizon, a second whale's back, rings of water, one gull)."""
    u, v = K.grid_uv(H, W)
    X, Y = u, v  # 0..1 across, 0..1 down
    asp = H / W
    hz = 0.42
    sky_t = np.clip(Y / hz, 0, 1)
    sky = K.lin((150, 196, 228)) * (1 - sky_t[..., None]) + K.lin((224, 236, 242)) * sky_t[..., None]
    cloud = K.noise((H, W), seed, beta=3.2, low=1.5, stretch=(2.5, 0.4))
    streak = np.clip(np.sin((X * 0.8 + Y * 1.4) * 9.0) * 0.5 + 0.5, 0, 1) ** 6
    sky = sky + (0.08 * K.smooth(0.4, 1.8, cloud) + 0.05 * streak)[..., None] * (1 - 0.5 * sky_t)[..., None]
    sea_t = np.clip((Y - hz) / (1 - hz), 0, 1)
    deep = K.lin((86, 156, 196)) * (1 - sea_t[..., None]) ** 1.6 + K.lin((16, 58, 112)) * (1 - (1 - sea_t[..., None]) ** 1.6)
    rip = K.noise((H, W), seed + 1, beta=2.4, low=4, stretch=(4.0, 0.12))
    glint = K.smooth(1.3, 2.2, rip) * (1 - sea_t) ** 0.7
    sea = deep * (1 + 0.14 * rip)[..., None] + (0.12 * glint)[..., None]
    img = np.where((Y < hz)[..., None], sky, sea)
    img = np.where((np.abs(Y - hz) < 0.0016)[..., None], K.lin((110, 162, 200)), img)
    # the spy-hopping whale: a broad rounded head out of the water, slate grey, mottled pale
    cx, top, base = 0.45, 0.285, 0.735
    t = np.clip((Y - top) / (base - top), 0, 1)
    half = 0.124 * np.sin(np.clip(t * 1.3, 0, 1) * math.pi / 2) ** 0.62 + 0.012 * t
    lean = 0.045 * (1 - t) ** 1.4
    dx = X - (cx + lean)
    body = (np.abs(dx) < half) & (Y > top) & (Y < base)
    side = np.clip(dx / np.maximum(half, 1e-3) * 0.5 + 0.5, 0, 1)
    mott = K.noise((H, W), seed + 2, beta=1.6, low=6)
    patches = K.smooth(0.9, 1.5, K.noise((H, W), seed + 3, beta=1.9, low=4))
    barn = K.smooth(1.0, 1.35, K.noise((H, W), seed + 4, beta=0.9, low=40)) * (1 - 0.7 * t)
    slate = K.lin((66, 72, 82)) * (1.25 - 0.62 * side ** 1.3)[..., None] * (1 + 0.1 * mott)[..., None]
    slate = slate * (1 - 0.3 * K.smooth(0.82, 1.0, t))[..., None]
    pale = K.lin((168, 170, 168)) * (1.1 - 0.45 * side)[..., None]
    whale = slate * (1 - 0.55 * patches[..., None]) + pale * 0.55 * patches[..., None]
    whale = whale * (1 - barn[..., None]) + K.lin((214, 212, 202)) * barn[..., None]
    rim = K.smooth(0.18, 0.0, side) * 0.25
    whale = whale + rim[..., None] * K.lin((220, 230, 236))
    # mouth line down the near side and the eye just above the water
    mouth = np.abs(dx - (-half * 0.55 + 0.006 * np.sin(t * 6))) < 0.0018
    mouth &= (t > 0.08) & (t < 0.9)
    whale = np.where(mouth[..., None], K.lin((30, 32, 36)), whale)
    eye = np.hypot((X - (cx - 0.07)) * 1.0, (Y - (top + 0.8 * (base - top))) * asp) < 0.011
    whale = np.where(eye[..., None], K.lin((14, 14, 16)), whale)
    img = np.where(body[..., None], whale, img)
    # the second whale's back with its knuckles, low and to the right
    bx, by = 0.70, 0.79
    ft = np.clip((by - Y) / 0.095, 0, 1)
    fin_half = 0.045 * (1 - ft) ** 0.8 * (1 - 0.25 * ft)
    back = (np.abs(X - bx - 0.03 * ft ** 1.5) < fin_half) & (Y < by) & (Y > by - 0.095)
    shade_b = K.lin((54, 60, 70)) * (1.15 - 0.45 * np.clip((X - bx + 0.045) / 0.09, 0, 1))[..., None] * (1 + 0.12 * mott)[..., None]
    img = np.where(back[..., None], shade_b, img)
    # water rings, foam and spray at both bodies
    foamn = K.noise((H, W), seed + 5, beta=1.4, low=30)
    for (rx, ry, ax, ay) in ((cx + 0.005, base - 0.004, 0.2, 0.028), (bx + 0.005, by + 0.002, 0.11, 0.018)):
        rr = np.hypot((X - rx) / ax, (Y - ry) / ay)
        ring = ((np.abs(rr - 1.0) < 0.06) | (np.abs(rr - 1.35) < 0.04)) & (Y > ry - 0.006)
        img = np.where(ring[..., None], K.lin((176, 212, 230)), img)
        foam = (rr < 0.8) & (Y > ry - 0.01) & (foamn > -0.1)
        img = np.where(foam[..., None], K.lin((226, 238, 242)), img)
    spray = (np.hypot((X - cx) / 0.2, (Y - (base - 0.02)) / 0.06) < 1) & (Y < base) & (foamn > 1.0) & ~body
    img = np.where(spray[..., None], K.lin((236, 242, 244)), img)
    # one gull
    gx, gy = 0.22, 0.12
    for sgn in (-1, 1):
        d, _ = K._segment_dist(X, Y * asp, gx, gy * asp, gx + sgn * 0.045, (gy - 0.012) * asp)
        img = np.where((d < 0.004)[..., None], K.lin((246, 246, 244)), img)
    # paint on concrete: faint board marks and fading
    grain = K.noise((H, W), seed + 6, beta=2.4, low=2)
    img = img * (0.95 + 0.05 * grain)[..., None] + 0.025
    return K.srgb8(img)


def sign_atlas(N=1024):
    """Opaque signs: P, PUBLIC PARKING, PIER 39, the awning stripes, the clearance bar, arms, ENTER/EXIT."""
    img = np.ones((N, N, 3)) * K.lin((240, 240, 236))
    blue = K.lin((22, 74, 148))
    white = K.lin((244, 244, 240))
    # 0: P (0..256, 0..256)
    img[0:256, 0:256] = blue
    img[14:242, 14:242] = white
    img[24:232, 24:232] = blue
    draw_text(img, "P", 78, 50, 150, white, weight=0.32)
    # 1: PUBLIC PARKING (0..256, 256..1024)
    img[0:256, 256:1024] = blue
    img[10:246, 266:1014] = white
    img[18:238, 274:1006] = blue
    draw_centred(img, "PUBLIC", 640, 34, 80, white, weight=0.22, fit=680)
    draw_centred(img, "PARKING", 640, 140, 80, white, weight=0.22, fit=680)
    # 2: PIER 39 > (256..512, 0..512)
    img[256:512, 0:512] = blue
    img[266:502, 10:502] = white
    img[274:494, 18:494] = blue
    draw_centred(img, "PIER 39", 256, 300, 110, white, weight=0.24, fit=440)
    draw_centred(img, ">", 256, 436, 40, white, weight=0.3)
    # 3: awning stripes (256..512, 512..1024): blue and white, 8 stripes
    xx = np.arange(512)[None, :]
    stripe = ((xx // 64) % 2 == 0)
    img[256:512, 512:1024] = np.where(stripe[..., None], blue, white)
    # 4: clearance bar (512..640, 0..1024): yellow and black diagonal bands, a white plate with text
    yy, xx = np.mgrid[512:640, 0:1024]
    band = ((xx + yy) // 48) % 2 == 0
    img[512:640, 0:1024] = np.where(band[..., None], K.lin((232, 192, 30)), K.lin((22, 22, 22)))
    img[530:622, 300:724] = white
    draw_centred(img, "CLEARANCE 6'-8\"", 512, 552, 48, K.lin((20, 20, 20)), weight=0.2, spacing=1.32, fit=400)
    # 5: barrier arm stripes (640..704, 0..512): red and white
    xx = np.arange(512)[None, :]
    img[640:704, 0:512] = np.where((((xx // 64) % 2) == 0)[..., None], K.lin((200, 30, 30)), white)
    # 6: DO NOT ENTER (640..768, 512..1024)
    img[640:768, 512:1024] = K.lin((196, 28, 28))
    draw_centred(img, "DO NOT ENTER", 768, 676, 54, white, weight=0.22, spacing=1.3, fit=470)
    # 7: blade PARK (768..1024, 0..128), letters stacked
    img[768:1024, 0:128] = blue
    for k, ch in enumerate("PARK"):
        draw_text(img, ch, 44, 778 + k * 61, 48, white, weight=0.26)
    # 8: ENTER (768..896, 128..512) and EXIT (896..1024, 128..512)
    img[768:896, 128:512] = K.lin((30, 120, 60))
    draw_centred(img, "ENTER >", 320, 800, 60, white, weight=0.22, spacing=1.3, fit=350)
    img[896:1024, 128:512] = K.lin((30, 120, 60))
    draw_centred(img, "EXIT >", 320, 928, 60, white, weight=0.22, spacing=1.3, fit=350)
    # 9: valance PUBLIC PARKING on blue (768..832, 512..1024)
    img[768:832, 512:1024] = blue
    draw_centred(img, "PUBLIC PARKING", 768, 782, 40, white, weight=0.22, spacing=1.3, fit=470)
    # 10: plain blue (832..896, 512..1024) and dark steel (896..960, 512..1024)
    img[832:896, 512:1024] = blue
    img[896:960, 512:1024] = K.lin((40, 42, 44))
    return K.srgb8(img)


ATLAS = {  # (u0, v0, u1, v1) in 0..1, v down
    "P": (0, 0, 0.25, 0.25), "PUBLIC": (0.25, 0, 1, 0.25), "PIER": (0, 0.25, 0.5, 0.5), "AWNING": (0.5, 0.25, 1, 0.5),
    "BAR": (0, 0.5, 1, 0.625), "ARM": (0, 0.625, 0.5, 0.6875), "DNE": (0.5, 0.625, 1, 0.75), "BLADE": (0, 0.75, 0.125, 1),
    "ENTER": (0.125, 0.75, 0.5, 0.875), "EXIT": (0.125, 0.875, 0.5, 1), "VALANCE": (0.5, 0.75, 1, 0.8125),
    "BLUE": (0.52, 0.82, 0.98, 0.87), "STEEL": (0.52, 0.885, 0.98, 0.935),
}


def stencil(W=512, H=128):
    img = np.zeros((H, W, 4))
    rgb = np.zeros((H, W, 3))
    draw_centred(rgb, "SLOW", 256, 20, 88, (1.0, 1.0, 1.0), weight=0.26, spacing=1.38, fit=470)
    a = rgb[..., 0]
    img[..., :3] = K.lin((18, 18, 18))
    img[..., 3] = a
    return np.concatenate([K.srgb8(img[..., :3]), (np.clip(a, 0, 1) * 255)[..., None].astype(np.uint8)], -1)


print("[garage] drawing textures")
ca, cn = concrete_set()
CONC = kit.material("pier39_garage_concrete", base=kit.texture(ca, "precast concrete", size=512, q=2), normal=kit.texture(cn, "concrete relief", size=256, q=4),
                    rough=0.9, tile=(4.0, 4.0))
INNER = kit.material("pier39_garage_concrete_inner", base=0, normal=1, color=(214, 212, 206), rough=0.92, tile=(4.0, 4.0))
ra, rn = ribbed_set()
RIB = kit.material("pier39_garage_ribbed_concrete", base=kit.texture(ra, "ribbed tower concrete", q=4), normal=kit.texture(rn, "tower ribs", size=256, q=4),
                   rough=0.9, tile=(2.4, 2.4))
wa, wn = wood_set()
WOOD = kit.material("pier39_garage_timber_guard", base=kit.texture(wa, "timber guard boards", q=4), normal=kit.texture(wn, "board relief", size=128, q=6),
                    rough=0.82, tile=(4.0, 0.86))
fa, fn, fg = floor_set()
FLOOR = kit.material("light_office_glass.010", base=kit.texture(fa, "deck floor and stall lines", q=2), normal=kit.texture(fn, "deck relief", size=256, q=4),
                     emissive=(1, 1, 1), emissive_tex=kit.texture(fg, "deck light pools", size=256, q=2), rough=0.78, tile=(BAY, MODULE))
ra2, rn2, _ = floor_set(roof=True, seed=17)
ROOFDECK = kit.material("pier39_garage_roof_deck", base=kit.texture(ra2, "roof deck and yellow stall lines", q=4), normal=kit.texture(rn2, "roof relief", size=256, q=4),
                        rough=0.85, tile=(BAY, MODULE))
sa, sg = soffit_set()
SOFFIT = kit.material("light_office_glass.011", base=kit.texture(sa, "deck soffit", q=2), emissive=(1, 1, 1),
                      emissive_tex=kit.texture(sg, "soffit light pools", q=2), rough=0.95, tile=(BAY, MODULE))
FENCE = kit.material("pier39_garage_chain_link", base=kit.texture(chainlink(), "chain link"), rough=0.5, metal=0.6, double=True, cutoff=0.45, tile=(2.0, 2.0))
hl_rgba, hl_h = leaves(1024, 2.0, 9000, 0.05, 41, [(44, 82, 34), (58, 98, 40), (36, 66, 30), (70, 110, 46)], flowers=0.02)
HEDGE = kit.material("pier39_garage_hedge", base=kit.texture(hl_rgba[..., :3], "clipped hedge leaves", size=512, q=2), normal=kit.texture(K.normal_map(hl_h * 6, 1.5), "hedge relief", size=256, q=4),
                     rough=0.85, tile=(2.0, 2.0))
iv_rgba, iv_h = leaves(1024, 2.5, 5200, 0.085, 43, [(88, 130, 44), (110, 150, 52), (66, 108, 38), (126, 160, 60), (52, 92, 34)])
IVY = kit.material("pier39_garage_planted_wall", base=kit.texture(iv_rgba[..., :3], "planted wall ivy", size=512, q=2), normal=kit.texture(K.normal_map(iv_h * 5, 1.5), "ivy relief", size=256, q=4),
                   rough=0.8, tile=(2.5, 2.5))
cl_rgba, _ = leaves(512, 2.5, 1900, 0.08, 47, [(70, 104, 40), (88, 122, 46), (58, 92, 36)], cut=0.2)
CLIMB = kit.material("pier39_garage_climbing_ivy", base=kit.texture(cl_rgba, "climbing ivy", q=4), rough=0.8, double=True, cutoff=0.5, tile=(2.5, 2.5))
MURAL = kit.material("pier39_garage_whale_mural", base=kit.texture(mural(), "whale mural", q=4), rough=0.82)
SIGNS = kit.material("pier39_garage_signs", base=kit.texture(sign_atlas(), "signs", q=2), rough=0.55, metal=0.1)
STENCIL = kit.material("pier39_garage_stencil", base=kit.texture(stencil(), "SLOW stencil"), rough=0.8, cutoff=0.5)
BLUE = kit.material("pier39_garage_blue_paint", color=(38, 86, 156), rough=0.6)
NAVY = kit.material("pier39_garage_parapet_navy", color=(30, 44, 84), rough=0.7)
WHITE = kit.material("pier39_garage_white_planters", color=(226, 226, 220), rough=0.7)
STEEL = kit.material("pier39_garage_galvanised", color=(132, 136, 134), rough=0.45, metal=0.7)
DARK = kit.material("pier39_garage_dark_steel", color=(46, 48, 50), rough=0.5, metal=0.6)
DOORS = kit.material("light_office_glass.012", color=(150, 160, 166), emissive=(0.92, 0.88, 0.78), rough=0.1, metal=0.3)
FIXTURE = kit.material("light_tower_flood.001", color=(150, 152, 154), emissive=(0.9, 0.96, 1.0), rough=0.4)
LAMP = kit.material("light_bridge_lamp.001", color=(232, 230, 220), emissive=(1.0, 0.9, 0.74), rough=0.3)
FLOOD = kit.material("light_tower_flood.002", color=(220, 222, 224), emissive=(1.0, 0.95, 0.85), rough=0.3)


# ------------------------------------------------------------------ geometry helpers

def P3(e, u, y, o):
    q = e["a"] + e["t"] * u + e["n"] * o
    return (float(q[0]), float(y), float(q[1]))


def ebox(e, u0, u1, y0, y1, o0, o1, mat, faces=("front", "back", "top", "bottom", "start", "end"), front_mat=None, uv_off=(0.0, 0.0)):
    """A box on an edge frame: u along the edge, o outward from the outline, y up."""
    if u1 - u0 < 1e-4 or y1 - y0 < 1e-4 or o1 - o0 < 1e-5:
        return
    n3 = (float(e["n"][0]), 0.0, float(e["n"][1]))
    t3 = (float(e["t"][0]), 0.0, float(e["t"][1]))
    neg = lambda v: tuple(-c for c in v)
    q = lambda u, y, o: P3(e, u, y, o)
    if "front" in faces:
        kit.poly([q(u0, y0, o1), q(u1, y0, o1), q(u1, y1, o1), q(u0, y1, o1)], front_mat or mat, face=n3, uv_off=uv_off)
    if "back" in faces:
        kit.poly([q(u0, y0, o0), q(u1, y0, o0), q(u1, y1, o0), q(u0, y1, o0)], mat, face=neg(n3), uv_off=uv_off)
    if "top" in faces:
        kit.poly([q(u0, y1, o0), q(u1, y1, o0), q(u1, y1, o1), q(u0, y1, o1)], mat, face=(0, 1, 0))
    if "bottom" in faces:
        kit.poly([q(u0, y0, o0), q(u1, y0, o0), q(u1, y0, o1), q(u0, y0, o1)], mat, face=(0, -1, 0))
    if "start" in faces:
        kit.poly([q(u0, y0, o0), q(u0, y0, o1), q(u0, y1, o1), q(u0, y1, o0)], mat, face=neg(t3))
    if "end" in faces:
        kit.poly([q(u1, y0, o0), q(u1, y0, o1), q(u1, y1, o1), q(u1, y1, o0)], mat, face=t3)


def abox(x0, y0, z0, x1, y1, z1, mat, faces=("px", "nx", "pz", "nz", "py", "ny")):
    """Axis-aligned box in the model frame."""
    if "py" in faces:
        kit.poly([(x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1)], mat, face=(0, 1, 0))
    if "ny" in faces:
        kit.poly([(x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1)], mat, face=(0, -1, 0))
    if "px" in faces:
        kit.poly([(x1, y0, z0), (x1, y0, z1), (x1, y1, z1), (x1, y1, z0)], mat, face=(1, 0, 0))
    if "nx" in faces:
        kit.poly([(x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0)], mat, face=(-1, 0, 0))
    if "pz" in faces:
        kit.poly([(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)], mat, face=(0, 0, 1))
    if "nz" in faces:
        kit.poly([(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)], mat, face=(0, 0, -1))


def atlas_quad(corners, key, mat=None, face=None, flip_u=False):
    """corners: bottom-left, bottom-right, top-right, top-left; textured with one atlas cell."""
    u0, v0, u1, v1 = ATLAS[key]
    if flip_u:
        u0, u1 = u1, u0
    kit.poly(corners, mat if mat is not None else SIGNS, uv=[(u0, v1), (u1, v1), (u1, v0), (u0, v0)], face=face)


def u_of(e, x, z):
    return float(np.dot(np.array([x, z]) - e["a"], e["t"]))


def blocked(e, u, level):
    """Facade spans that something else fills: towers, the planted wall, the landing, the bridge door."""
    m = e["a"] + e["t"] * u
    x, z = float(m[0]), float(m[1])
    for x0, z0, x1, z1 in HOLES:
        if x0 - 0.05 <= x <= x1 + 0.05 and z0 - 0.05 <= z <= z1 + 0.05:
            return "tower"
    if abs(z - S_Z) < 0.1 and GREEN[0] <= x <= GREEN[1]:
        return "green"
    if abs(x - E_X) < 0.1 and NE_TOWER[1] <= z <= NE_TOWER[3]:
        return "tower"
    if abs(x - E_X) < 0.1 and LANDING[2][1] <= z <= LANDING[0][1] and level <= L3 + 0.01:
        return "landing"
    return None


def spans(e, level, step=0.25):
    """Open runs along an edge at a level (pieces not blocked)."""
    us = np.arange(0.0, e["L"] + 1e-6, step)
    if us[-1] < e["L"]:
        us = np.append(us, e["L"])
    runs, start = [], None
    for k in range(len(us) - 1):
        mid = (us[k] + us[k + 1]) / 2
        free = blocked(e, mid, level) is None
        if free and start is None:
            start = us[k]
        if not free and start is not None:
            runs.append((start, us[k]))
            start = None
    if start is not None:
        runs.append((start, us[-1]))
    return runs


def column_us(e):
    """Perimeter column stations along an edge: the structural grid, and both ends."""
    a, b = e["a"], e["b"]
    if abs(e["t"][1]) < 0.01:  # runs along x
        xs = [x for x in XS if min(a[0], b[0]) + 0.3 < x < max(a[0], b[0]) - 0.3]
        us = [u_of(e, x, a[1]) for x in xs]
    else:
        zs = [S_Z - k * HALF for k in range(9)]
        zs = [z for z in zs if min(a[1], b[1]) + 0.3 < z < max(a[1], b[1]) - 0.3]
        us = [u_of(e, a[0], z) for z in zs]
    return sorted([0.33] + us + [e["L"] - 0.33])


# ------------------------------------------------------------------ the frame, decks and guards


def column(e, u, y0, y1, w=0.33, o0=-0.82, o1=-0.16, c=0.07, mat=None):
    """A perimeter column with chamfered outer corners (its back is inside the deck)."""
    mat = mat or CONC
    pts = [(u - w, o0), (u - w, o1 - c), (u - w + c, o1), (u + w - c, o1), (u + w, o1 - c), (u + w, o0)]
    for (ua, oa), (ub, ob) in zip(pts, pts[1:]):
        du, do = ub - ua, ob - oa
        L = math.hypot(du, do)
        # outward normal of the segment in the (u, o) plane
        no, nu = du / L, -do / L
        face = (float(e["n"][0] * no + e["t"][0] * nu), 0.0, float(e["n"][1] * no + e["t"][1] * nu))
        kit.poly([P3(e, ua, y0, oa), P3(e, ub, y0, ob), P3(e, ub, y1, ob), P3(e, ua, y1, oa)], mat, face=face)
    kit.poly([P3(e, u - w, y0, o0), P3(e, u + w, y0, o0), P3(e, u + w, y1, o0), P3(e, u - w, y1, o0)], mat,
             face=(-float(e["n"][0]), 0.0, -float(e["n"][1])))


def build_facades():
    for e in EDGES:
        ext0 = 0.8 if e["reflex_a"] else 0.0
        ext1 = 0.8 if e["reflex_b"] else 0.0
        cols = column_us(e)
        # columns and the caps at each deck
        for u in cols:
            what = blocked(e, u, L2)
            if what in ("tower", "green"):
                continue
            column(e, u, -0.45, ROOF - 0.55)
            for lv in DECKS:
                if blocked(e, u, lv) == "landing":
                    continue
                ebox(e, u - 0.8, u + 0.8, lv - 0.62, lv - 0.14, -0.70, 0.0, CONC, faces=("front", "top", "bottom", "start", "end"))
                ebox(e, u - 0.45, u + 0.45, lv - 0.86, lv - 0.62, -0.70, -0.08, CONC, faces=("front", "bottom", "start", "end"))
        # deck edges: the slab edge, the timber guard, two cables
        for lv in DECKS:
            for u0, u1 in spans(e, lv):
                a0 = u0 - (ext0 if u0 < 0.01 else 0.0)
                a1 = u1 + (ext1 if u1 > e["L"] - 0.01 else 0.0)
                ebox(e, a0, a1, lv - 0.56, lv + 0.06, -0.80, -0.46, CONC, faces=("front", "bottom"))
                ebox(e, a0, a1, lv + 0.06, lv + 0.92, -0.62, -0.50, WOOD, faces=("front", "top", "back"), uv_off=(0.0, -(lv + 0.06)))
                for cy in (lv + 1.10, lv + 1.27, lv + 1.44):
                    ebox(e, a0, a1, cy, cy + 0.024, -0.57, -0.546, STEEL, faces=("front", "bottom", "top"))
        # the roof parapet with its cap
        for u0, u1 in spans(e, ROOF):
            a0 = u0 - (ext0 if u0 < 0.01 else 0.0)
            a1 = u1 + (ext1 if u1 > e["L"] - 0.01 else 0.0)
            ebox(e, a0, a1, ROOF - 0.62, PARAPET - 0.12, -0.52, -0.06, CONC, faces=("front", "bottom"))
            ebox(e, a0, a1, ROOF, PARAPET - 0.12, -0.52, -0.06, NAVY, faces=("back",))
            ebox(e, a0, a1, PARAPET - 0.12, PARAPET, -0.60, 0.0, CONC, faces=("front", "top", "bottom"))
            ebox(e, a0, a1, PARAPET - 0.12, PARAPET, -0.60, 0.0, BLUE, faces=("back",))
        # pilasters on the parapet's inner face at the columns (painted with it)
        for u in cols:
            if blocked(e, u, ROOF) is None and 0.5 < u < e["L"] - 0.5:
                ebox(e, u - 0.3, u + 0.3, ROOF, PARAPET - 0.12, -0.70, -0.52, NAVY, faces=("back", "start", "end"))
        # the ground floor: a kerb, chain-link between the columns (not at the vehicle lanes)
        for u0, u1 in spans(e, FLOOR_G):
            ebox(e, u0, u1, -0.45, FLOOR_G + 0.22, -0.80, -0.44, CONC, faces=("front", "top"))
            for k in range(len(cols) - 1):
                c0, c1 = max(cols[k] + 0.33, u0), min(cols[k + 1] - 0.33, u1)
                if c1 - c0 < 0.3:
                    continue
                mid = e["a"] + e["t"] * ((c0 + c1) / 2)
                if abs(mid[1] - S_Z) < 0.1 and ENTRY[0] - 0.4 <= mid[0] <= ENTRY[1] + 0.4:
                    continue
                if abs(mid[0] - E_X) < 0.1 and EXIT[0] - 1.0 <= mid[1] <= EXIT[1] + 1.0:
                    continue
                kit.poly([P3(e, c0, FLOOR_G + 0.22, -0.62), P3(e, c1, FLOOR_G + 0.22, -0.62), P3(e, c1, 2.55, -0.62), P3(e, c0, 2.55, -0.62)], FENCE,
                         face=(float(e["n"][0]), 0, float(e["n"][1])))
                ebox(e, c0, c1, 2.55, 2.61, -0.65, -0.59, STEEL, faces=("front", "top", "bottom"))
                for pu in np.arange(c0 + 0.03, c1, 2.4)[1:]:
                    ebox(e, pu - 0.03, pu + 0.03, FLOOR_G + 0.22, 2.55, -0.66, -0.58, STEEL, faces=("front", "start", "end"))


def build_floors():
    inner = inset_outline(0.5)
    roof_in = inset_outline(0.3)
    holes = HOLES + [(E_X - 0.1, NE_TOWER[1], E_X + 0.1, NE_TOWER[3])]
    off = (-W_X, -S_Z)
    for lv in LEVELS:
        top_poly = roof_in if lv == ROOF else inner
        hs = holes + ([RAMP] if lv == ROOF else [])
        for c in cells(top_poly, hs):
            kit.poly([(x, lv, z) for x, z in c], ROOFDECK if lv == ROOF else FLOOR, face=(0, 1, 0), uv_off=off)
        if lv == FLOOR_G:
            continue
        hs2 = holes + ([RAMP] if lv == ROOF else [])
        for c in cells(inner, hs2):
            kit.poly([(x, lv - SLAB, z) for x, z in c], SOFFIT, face=(0, -1, 0), uv_off=off)


def build_structure():
    inner = inset_outline(0.5)
    for k, lv in enumerate(LEVELS[1:]):
        floor_below = LEVELS[k]
        soffit = lv - SLAB
        # transverse beams on the column lines, deep girders across them
        for x in XS[1:-1]:
            for z0, z1 in z_runs(x, inner):
                pieces = [(x - 0.2, z0, x + 0.2, z1)]
                for h in HOLES + ([RAMP] if lv == ROOF else []):
                    pieces = [q for p in pieces for q in rect_minus(p, h)]
                for px0, pz0, px1, pz1 in pieces:
                    if pz1 - pz0 > 0.5:
                        abox(px0, soffit - 0.55, pz0, px1, soffit, pz1, INNER, faces=("px", "nx", "ny"))
        for gz in GIRDERS:
            for x0, x1 in x_runs(gz, inner):
                pieces = [(x0, gz - 0.25, x1, gz + 0.25)]
                for h in HOLES:
                    pieces = [q for p in pieces for q in rect_minus(p, h)]
                for px0, pz0, px1, pz1 in pieces:
                    abox(px0, soffit - 0.72, pz0, px1, soffit, pz1, INNER, faces=("pz", "nz", "ny"))
                # painted SLOW notices on the girder faces seen from Beach Street
                if gz == GIRDERS[0] and lv <= L5 + 0.01:
                    for i in (2, 6, 9):
                        cx = XS[i] + BAY / 2
                        if x0 < cx - 1 < cx + 1 < x1:
                            kit.poly([(cx - 0.8, soffit - 0.66, gz + 0.262), (cx + 0.8, soffit - 0.66, gz + 0.262), (cx + 0.8, soffit - 0.06, gz + 0.262),
                                      (cx - 0.8, soffit - 0.06, gz + 0.262)], STENCIL, uv=[(0, 1), (1, 1), (1, 0), (0, 0)], face=(0, 0, 1))
        # interior columns, the bottom metre painted blue
        for gz in GIRDERS:
            for x in XS[1:-1]:
                if not inside(x, gz, inner) or edge_depth(np.array([x]), np.array([gz]))[0] < 1.2:
                    continue
                if in_rects(x, gz, HOLES, 0.6) or (lv == ROOF and in_rects(x, gz, [RAMP], 0.6)):
                    continue
                y0 = floor_below
                abox(x - 0.3, y0, gz - 0.3, x + 0.3, y0 + 1.0, gz + 0.3, BLUE, faces=("px", "nx", "pz", "nz"))
                abox(x - 0.3, y0 + 1.0, gz - 0.3, x + 0.3, soffit - 0.55, gz + 0.3, INNER, faces=("px", "nx", "pz", "nz"))
        # fixtures under each half module
        for i in range(14):
            cx = XS[i] + BAY / 2
            for j in range(8):
                cz = S_Z - HALF * j - HALF / 2
                if not inside(cx, cz, inner) or in_rects(cx, cz, HOLES, 0.5) or (lv == ROOF and in_rects(cx, cz, [RAMP], 0.5)):
                    continue
                abox(cx - 0.6, soffit - 0.09, cz - 0.14, cx + 0.6, soffit, cz + 0.14, FIXTURE, faces=("px", "nx", "pz", "nz", "ny"))


def build_ramp():
    x0, z0, x1, z1 = RAMP
    # the sloped slab from the roof (z0) down to level 5 (z1)
    kit.poly([(x0, ROOF, z0), (x1, ROOF, z0), (x1, L5, z1), (x0, L5, z1)], ROOFDECK, face=(0, 1, 0), uv_off=(-W_X, -S_Z))
    kit.poly([(x0, ROOF - SLAB, z0), (x1, ROOF - SLAB, z0), (x1, L5 - SLAB + 0.02, z1 - 1.0), (x0, L5 - SLAB + 0.02, z1 - 1.0)], INNER, face=(0, -1, 0))
    for x, s in ((x0, -1), (x1, 1)):
        kit.poly([(x, ROOF - SLAB, z0), (x, ROOF, z0), (x, L5, z1), (x, L5 - SLAB, z1 - 1.0)], INNER, face=(s, 0, 0))
    # low walls round the opening on the roof, a yellow kerb line
    abox(x0 - 0.25, ROOF, z0 + 0.6, x0, ROOF + 1.0, z1 + 0.25, CONC)
    abox(x1, ROOF, z0 + 0.6, x1 + 0.25, ROOF + 1.0, z1 + 0.25, CONC)
    abox(x0, ROOF, z1, x1, ROOF + 1.0, z1 + 0.25, CONC, faces=("pz", "nz", "py"))


def build_towers():
    # south-west and north-west stair towers: ribbed concrete, above the roof, a door on the roof side
    for rects, ivy in ((SW_TOWER, True), (NW_TOWER, False)):
        outline = _union_outline(rects)
        kit.walls(outline, -0.45, TOWER_TOP, RIB)
        kit.flat(outline, TOWER_TOP, CONC)
        # parapet coping
        oc = outline
        for i in range(len(oc)):
            a, b = oc[i], oc[(i + 1) % len(oc)]
            e = {"a": np.array(a, float), "t": (np.array(b, float) - np.array(a, float)) / math.dist(a, b)}
            e["n"] = np.array([-e["t"][1], e["t"][0]])
            ebox(e, -0.1, math.dist(a, b) + 0.1, TOWER_TOP - 0.08, TOWER_TOP + 0.12, -0.1, 0.12, CONC, faces=("front", "top", "bottom"))
        x0, z0, x1, z1 = rects[0]
        # roof door into the stair
        dz = z0 if rects is SW_TOWER else z1
        face = -1 if rects is SW_TOWER else 1
        cx = (x0 + x1) / 2
        kit.poly([(cx - 0.55, ROOF, dz + face * 0.02), (cx + 0.55, ROOF, dz + face * 0.02), (cx + 0.55, ROOF + 2.15, dz + face * 0.02), (cx - 0.55, ROOF + 2.15, dz + face * 0.02)],
                 DARK, face=(0, 0, face))
        if ivy:
            # climbing ivy on the Powell and Beach faces, thicker low down
            for (a, b, n) in (((W_X - 0.06, 19.7), (W_X - 0.06, 11.8), (-1, 0, 0)), ((-53.5, S_Z + 0.06), (XS[1], S_Z + 0.06), (0, 0, 1))):
                kit.poly([(a[0], 0.3, a[1]), (b[0], 0.3, b[1]), (b[0], 9.5, b[1]), (a[0], 9.5, a[1])], CLIMB, face=n)
    # the whale tower at the north-east corner, the mural facing the Stockton plaza
    x0, z0, x1, z1 = NE_TOWER
    kit.poly([(x1, -0.45, z0), (x1, -0.45, z1), (x1, WHALE_TOP, z1), (x1, WHALE_TOP, z0)], RIB, face=(1, 0, 0))
    abox(x0, -0.45, z0, x1, WHALE_TOP, z1, RIB, faces=("pz", "nz", "py"))
    kit.poly([(x1 + 0.03, 0.30, z1), (x1 + 0.03, 0.30, z0), (x1 + 0.03, WHALE_TOP - 0.25, z0), (x1 + 0.03, WHALE_TOP - 0.25, z1)], MURAL,
             uv=[(0, 1), (1, 1), (1, 0), (0, 0)], face=(1, 0, 0))
    abox(x0 - 0.1, WHALE_TOP - 0.05, z0 - 0.15, x1 + 0.2, WHALE_TOP + 0.18, z1 + 0.15, CONC, faces=("px", "pz", "nz", "py", "ny"))
    # four floodlights on arms over the mural
    for z in np.linspace(z0 + 1.6, z1 - 1.6, 4):
        abox(x1 + 0.1, WHALE_TOP + 0.05, z - 0.04, x1 + 1.7, WHALE_TOP + 0.13, z + 0.04, DARK)
        abox(x1 + 1.45, WHALE_TOP - 0.35, z - 0.22, x1 + 1.85, WHALE_TOP + 0.05, z + 0.22, DARK, faces=("px", "nx", "pz", "nz", "py"))
        kit.poly([(x1 + 1.47, WHALE_TOP - 0.36, z - 0.2), (x1 + 1.83, WHALE_TOP - 0.36, z - 0.2), (x1 + 1.83, WHALE_TOP - 0.36, z + 0.2), (x1 + 1.47, WHALE_TOP - 0.36, z + 0.2)],
                 FLOOD, face=(0, -1, 0))


def _union_outline(rects):
    if len(rects) == 1:
        x0, z0, x1, z1 = rects[0]
        return K.ccw([(x0, z1), (x1, z1), (x1, z0), (x0, z0)])
    # the south-west tower: an L of two rectangles sharing the line z = 19.7
    (ax0, az0, ax1, az1), (bx0, bz0, bx1, bz1) = rects
    return K.ccw([(ax0, az0), (ax1, az0), (ax1, bz1), (bx0, bz1), (bx0, az1), (ax0, az1)])


def build_landing():
    """The bridge landing: a platform at level 3 between the deck, the whale tower and the bridge,
    glazed doors into the deck, a ribbed enclosure below it (the stair to the plaza)."""
    a, b, c = LANDING
    kit.poly([(x, L3, z) for x, z in (a, b, c)], CONC, face=(0, 1, 0))
    kit.poly([(x, L3 - 0.6, z) for x, z in (a, b, c)], CONC, face=(0, -1, 0))
    # enclosure wall under the landing along the bridge chord, and its edge band
    nrm = (-(b[1] - a[1]), 0, b[0] - a[0])
    kit.poly([(a[0], -0.45, a[1]), (b[0], -0.45, b[1]), (b[0], L3 - 0.6, b[1]), (a[0], L3 - 0.6, a[1])], RIB, face=nrm)
    kit.poly([(a[0], L3 - 0.6, a[1]), (b[0], L3 - 0.6, b[1]), (b[0], L3, b[1]), (a[0], L3, a[1])], CONC, face=nrm)
    # the door wall in the deck face: glazing between a concrete lintel and the floor
    z0, z1 = c[1], a[1]
    x = E_X - 0.55
    kit.poly([(x, L3, z0), (x, L3, z1), (x, L3 + 2.35, z1), (x, L3 + 2.35, z0)], DOORS, face=(1, 0, 0))
    abox(x - 0.05, L3 + 2.35, z0, x + 0.1, L4 - 0.56, z1, CONC)
    for zz in np.linspace(z0, z1, 4):
        abox(x - 0.02, L3, zz - 0.05, x + 0.08, L3 + 2.35, zz + 0.05, DARK, faces=("px", "pz", "nz"))
    abox(x - 0.02, L3 + 2.30, z0, x + 0.08, L3 + 2.40, z1, DARK, faces=("px", "ny"))
    # the PIER 39 wayfinding panel on the level 4 edge over the landing, facing the plaza
    zc = (z0 + z1) / 2 + 6.0
    atlas_quad([(E_X + 0.08, L4 + 0.05, zc + 2.4), (E_X + 0.08, L4 + 0.05, zc - 2.4), (E_X + 0.08, L4 + 2.45, zc - 2.4), (E_X + 0.08, L4 + 2.45, zc + 2.4)], "PIER", face=(1, 0, 0))


def build_entrances():
    # Beach Street entrance: clearance bar, arms, ticket posts, the awning
    x0, x1 = ENTRY
    zf = S_Z - 0.40
    atlas_quad([(x0 + 0.4, 2.12, zf + 0.12), (x1 - 0.4, 2.12, zf + 0.12), (x1 - 0.4, 2.40, zf + 0.12), (x0 + 0.4, 2.40, zf + 0.12)], "BAR", face=(0, 0, 1))
    atlas_quad([(x1 - 0.4, 2.12, zf - 0.12), (x0 + 0.4, 2.12, zf - 0.12), (x0 + 0.4, 2.40, zf - 0.12), (x1 - 0.4, 2.40, zf - 0.12)], "BAR", face=(0, 0, -1))
    abox(x0 + 0.4, 2.12, zf - 0.12, x1 - 0.4, 2.40, zf + 0.12, DARK, faces=("py", "ny"))
    for cx in (x0 + 0.5, x1 - 0.5):
        abox(cx - 0.03, 2.40, zf - 0.03, cx + 0.03, L2 - 0.56, zf + 0.03, DARK, faces=("px", "nx", "pz", "nz"))
    mid = (x0 + x1) / 2
    zi = S_Z - 3.2
    for lane, (ax, dirn) in enumerate(((x0 + 0.9, 1), (mid + 0.5, 1))):
        abox(ax - 0.18, FLOOR_G, zi - 0.18, ax + 0.18, FLOOR_G + 1.05, zi + 0.18, DARK)  # arm post
        atlas_quad([(ax + 0.18, FLOOR_G + 0.92, zi + 0.04), (ax + 3.2, FLOOR_G + 0.92, zi + 0.04), (ax + 3.2, FLOOR_G + 1.02, zi + 0.04), (ax + 0.18, FLOOR_G + 1.02, zi + 0.04)], "ARM", face=(0, 0, 1))
        atlas_quad([(ax + 3.2, FLOOR_G + 0.92, zi - 0.04), (ax + 0.18, FLOOR_G + 0.92, zi - 0.04), (ax + 0.18, FLOOR_G + 1.02, zi - 0.04), (ax + 3.2, FLOOR_G + 1.02, zi - 0.04)], "ARM", face=(0, 0, -1))
        abox(ax - 0.75, FLOOR_G, zi + 0.3, ax - 0.35, FLOOR_G + 1.35, zi + 0.7, STEEL)  # ticket post
    abox(mid - 0.2, FLOOR_G, zi - 2.0, mid + 0.2, FLOOR_G + 0.2, S_Z - 0.6, CONC)  # lane divider kerb
    awning(EDGES[0], u_of(EDGES[0], x0 + 0.2, S_Z), u_of(EDGES[0], x1 - 0.2, S_Z), "ENTER")
    # the Stockton plaza exit: awning, arm, DO NOT ENTER
    e = EDGES[1]
    awning(e, u_of(e, E_X, EXIT[1]), u_of(e, E_X, EXIT[0]), "EXIT")
    xi = E_X - 3.0
    zc = (EXIT[0] + EXIT[1]) / 2
    abox(xi - 0.18, FLOOR_G, EXIT[0] + 0.2, xi + 0.18, FLOOR_G + 1.05, EXIT[0] + 0.56, DARK)
    atlas_quad([(xi + 0.04, FLOOR_G + 0.92, EXIT[0] + 0.56), (xi + 0.04, FLOOR_G + 0.92, EXIT[0] + 3.8), (xi + 0.04, FLOOR_G + 1.02, EXIT[0] + 3.8), (xi + 0.04, FLOOR_G + 1.02, EXIT[0] + 0.56)], "ARM", face=(1, 0, 0))
    atlas_quad([(xi + 0.05, FLOOR_G + 1.25, zc + 1.0), (xi + 0.05, FLOOR_G + 1.25, zc - 1.0), (xi + 0.05, FLOOR_G + 1.75, zc - 1.0), (xi + 0.05, FLOOR_G + 1.75, zc + 1.0)], "DNE", face=(1, 0, 0))
    abox(xi - 0.05, FLOOR_G, zc - 0.04, xi + 0.05, FLOOR_G + 1.25, zc + 0.04, DARK)


def awning(e, u0, u1, word):
    """A blue and white striped awning on the ground-floor head of an edge: a sloped cloth, a valance."""
    if u1 < u0:
        u0, u1 = u1, u0
    y0, y1, out = 2.75, 3.25, 1.5
    n3 = (float(e["n"][0]), 0.0, float(e["n"][1]))
    nn = math.hypot(1.7, 0.5)
    slope = (n3[0] * 0.5 / nn, 1.7 / nn, n3[2] * 0.5 / nn)
    pieces = max(1, int(round((u1 - u0) / 2.4)))
    for k in range(pieces):
        a, b = u0 + (u1 - u0) * k / pieces, u0 + (u1 - u0) * (k + 1) / pieces
        atlas_quad([P3(e, a, y0, out), P3(e, b, y0, out), P3(e, b, y1, -0.2), P3(e, a, y1, -0.2)], "AWNING", face=slope)
    kit.poly([P3(e, u1, y0, out), P3(e, u0, y0, out), P3(e, u0, y1, -0.2), P3(e, u1, y1, -0.2)], DARK, face=tuple(-c for c in slope))
    atlas_quad([P3(e, u0, y0 - 0.32, out), P3(e, u1, y0 - 0.32, out), P3(e, u1, y0, out), P3(e, u0, y0, out)], "VALANCE", face=n3)
    bu = ATLAS["BLUE"]
    for u, s in ((u0, -1.0), (u1, 1.0)):
        kit.poly([P3(e, u, y0 - 0.32, out), P3(e, u, y0, out), P3(e, u, y1, -0.2), P3(e, u, y0 - 0.32, -0.2)], SIGNS,
                 uv=[(bu[0], bu[3]), (bu[2], bu[3]), (bu[2], bu[1]), (bu[0], bu[1])], face=(float(e["t"][0]) * s, 0, float(e["t"][1]) * s))
    # the lane word on the deck edge above
    um = (u0 + u1) / 2
    atlas_quad([P3(e, um - 1.3, L2 + 1.06, -0.48), P3(e, um + 1.3, L2 + 1.06, -0.48), P3(e, um + 1.3, L2 + 1.92, -0.48), P3(e, um - 1.3, L2 + 1.92, -0.48)], word, face=n3)


def build_signs():
    # P squares at the corners, PUBLIC PARKING panels on Powell Street and on the plaza side
    e_w = EDGES[11]  # the west face (Powell Street), running south
    u = u_of(e_w, W_X, -22.0)
    n3 = (float(e_w["n"][0]), 0, float(e_w["n"][1]))
    atlas_quad([P3(e_w, u - 3.3, L4 + 0.05, 0.06), P3(e_w, u + 3.3, L4 + 0.05, 0.06), P3(e_w, u + 3.3, L5 - 0.7, 0.06), P3(e_w, u - 3.3, L5 - 0.7, 0.06)], "PUBLIC", face=n3)
    atlas_quad([P3(e_w, u + 3.6, L4 + 0.05, 0.06), P3(e_w, u + 5.7, L4 + 0.05, 0.06), P3(e_w, u + 5.7, L5 - 0.7, 0.06), P3(e_w, u + 3.6, L5 - 0.7, 0.06)], "P", face=n3)
    # blade sign on the south-west tower corner, both faces
    bx, bz = -53.5 + 0.6, S_Z + 0.9
    _blade(bx, bz)
    # PUBLIC PARKING and P on the east face north of the exit, over the plaza
    e = EDGES[1]
    n3 = (1, 0, 0)
    ue = u_of(e, E_X, 20.6)
    atlas_quad([P3(e, ue - 3.0, L3 + 0.05, 0.06), P3(e, ue + 3.0, L3 + 0.05, 0.06), P3(e, ue + 3.0, L3 + 2.05, 0.06), P3(e, ue - 3.0, L3 + 2.05, 0.06)], "PUBLIC", face=n3)
    # P on the Embarcadero face of the west block, by the corner
    e_n = EDGES[8]
    un = u_of(e_n, -20.0, -36.5)
    atlas_quad([P3(e_n, un - 1.1, L3 + 0.1, 0.06), P3(e_n, un + 1.1, L3 + 0.1, 0.06), P3(e_n, un + 1.1, L3 + 2.2, 0.06), P3(e_n, un - 1.1, L3 + 2.2, 0.06)], "P", face=(0, 0, -1))
    atlas_quad([P3(e_n, un + 1.4, L3 + 0.1, 0.06), P3(e_n, un + 7.4, L3 + 0.1, 0.06), P3(e_n, un + 7.4, L3 + 2.1, 0.06), P3(e_n, un + 1.4, L3 + 2.1, 0.06)], "PUBLIC", face=(0, 0, -1))


def _blade(bx, bz):
    # a vertical blue blade, 0.9 m wide, standing out from the corner on a bracket
    x0, x1 = bx - 0.45, bx + 0.45
    for z, f in ((bz + 0.05, 1), (bz - 0.05, -1)):
        atlas_quad([(x0, 6.4, z), (x1, 6.4, z), (x1, 10.4, z), (x0, 10.4, z)], "BLADE", face=(0, 0, f), flip_u=(f < 0))
    abox(x0, 6.4, bz - 0.05, x1, 10.4, bz + 0.05, DARK, faces=("px", "nx", "py", "ny"))
    abox(bx - 0.03, 10.4, bz - 0.9, bx + 0.03, 10.5, bz, DARK)
    abox(bx - 0.03, 6.3, bz - 0.9, bx + 0.03, 6.4, bz, DARK)


def build_green_wall():
    x0, x1 = GREEN
    z = S_Z + 0.08
    kit.poly([(x0, 0.55, z), (x1, 0.55, z), (x1, PARAPET, z), (x0, PARAPET, z)], IVY, face=(0, 0, 1))
    # the trellis frame edges and cap
    abox(x0 - 0.2, -0.3, S_Z - 0.6, x0 + 0.1, PARAPET + 0.05, z + 0.05, CONC, faces=("pz", "nx", "px", "py"))
    abox(x1 - 0.1, -0.3, S_Z - 0.6, x1 + 0.2, PARAPET + 0.05, z + 0.05, CONC, faces=("pz", "nx", "px", "py"))
    abox(x0, PARAPET - 0.1, S_Z - 0.6, x1, PARAPET + 0.12, z + 0.12, CONC, faces=("pz", "py", "ny"))
    abox(x0, 0.0, S_Z - 0.4, x1, 0.6, z + 0.25, CONC, faces=("pz", "py"))
    # rows of small white planters
    for row, y in enumerate(np.linspace(2.6, PARAPET - 1.6, 5)):
        for k, x in enumerate(np.linspace(x0 + 1.6, x1 - 1.6, 9)):
            xx = x + (1.3 if row % 2 else 0.0)
            if xx > x1 - 1.0:
                continue
            abox(xx - 0.35, y, z, xx + 0.35, y + 0.24, z + 0.26, WHITE, faces=("pz", "px", "nx", "py", "ny"))
            kit.ellipsoid((xx, y + 0.3, z + 0.14), (0.4, 0.2, 0.17), 6, 3, IVY)


def hedge_run(a, b, nrm, depth=1.05, height=1.45, step=0.5, seed=0):
    """A clipped hedge outside a facade from a to b (x, z), out along nrm (x, z)."""
    a, b, n = np.array(a, float), np.array(b, float), np.array(nrm, float)
    L = float(np.linalg.norm(b - a))
    t = (b - a) / L
    m = max(2, int(math.ceil(L / step)))
    prof = [(0.12, -0.15), (0.13, 0.6), (0.15, height - 0.3), (0.3, height - 0.04), (depth * 0.5, height + 0.02), (depth - 0.3, height - 0.04),
            (depth - 0.1, height - 0.3), (depth - 0.06, 0.6), (depth, -0.15)]
    G = np.zeros((m + 1, len(prof), 3))
    for i in range(m + 1):
        u = L * i / m
        base = a + t * u
        g = ground(base[0] + n[0] * depth * 0.5, base[1] + n[1] * depth * 0.5)
        for j, (o, y) in enumerate(prof):
            bump = 0.05 * math.sin(u * 2.3 + j * 1.7 + seed) + 0.04 * math.sin(u * 5.1 + seed * 3 + j) + 0.03 * math.sin(u * 11.7 + j * 2.9)
            q = base + n * (o + (bump if 0 < j < len(prof) - 1 else 0.0))
            yy = (g + y + (bump * 0.8 if 1 < j < len(prof) - 2 else 0.0)) if y > 0 else g + y
            G[i, j] = (q[0], yy, q[1])
    # winding: faces out (away from the wall, and up)
    kit.grid(G, HEDGE, flip=float(np.cross(np.r_[t[0], 0, t[1]], np.r_[0, 1, 0])[[0, 2]] @ n) > 0)
    for i in (0, m):
        kit.poly([tuple(G[i, j]) for j in range(len(prof))], HEDGE, face=(t[0] * (1 if i else -1), 0, t[1] * (1 if i else -1)))


def build_hedges():
    z = S_Z
    # Beach Street, from the planted wall to the entrance, and from the entrance to the corner
    hedge_run((GREEN[1] + 0.4, z), (ENTRY[0] - 0.6, z), (0, 1), seed=1)
    hedge_run((ENTRY[1] + 0.6, z), (E_X - 0.4, z), (0, 1), seed=2)
    hedge_run((-53.5 + 0.3, z), (GREEN[0] - 0.4, z), (0, 1), height=1.1, seed=3)
    # Powell Street, its whole length, round into the corner notch
    hedge_run((W_X, 19.3), (W_X, -30.4), (-1, 0), seed=4)
    hedge_run((-53.5, 19.7), (W_X + 0.1, 19.7), (0, 1), height=1.1, seed=5)


def build_roof_details():
    for x, lv, zc, nose in stalls():
        if lv != ROOF:
            continue
        zh = zc + nose * 1.95
        abox(x - 0.85, ROOF, zh - 0.08, x + 0.85, ROOF + 0.13, zh + 0.08, CONC, faces=("px", "nx", "pz", "nz", "py"))
    # the whale tower's lift overrun and roof hatch
    x0, z0, x1, z1 = NE_TOWER
    abox(x0 + 0.4, WHALE_TOP + 0.18, z0 + 1.0, x0 + 3.2, WHALE_TOP + 1.7, z0 + 4.4, CONC, faces=("px", "nx", "pz", "nz", "py"))
    # conduit runs under the decks along the fixture lines
    inner = inset_outline(0.6)
    for lv in LEVELS[1:]:
        for j in range(8):
            cz = S_Z - HALF * j - HALF / 2
            for xa, xb in x_runs(cz, inner):
                abox(xa, lv - SLAB - 0.06, cz + 0.2, xb, lv - SLAB, cz + 0.26, STEEL, faces=("pz", "nz", "ny"))


def build_poles():
    spots = []
    for gz in GIRDERS[:2]:
        for i in (1, 4, 7, 10, 13):
            x = XS[i]
            if in_rects(x, gz, [RAMP], 1.0) or in_rects(x, gz, HOLES, 1.0) or not inside(x, gz):
                continue
            spots.append((x, gz))
    for x, z in spots:
        abox(x - 0.32, ROOF, z - 0.32, x + 0.32, ROOF + 0.75, z + 0.32, CONC, faces=("px", "nx", "pz", "nz", "py"))
        kit.cylinder(x, z, 0.1, ROOF + 0.75, ROOF + 6.6, 8, STEEL, r1=0.07)
        for s in (-1, 1):
            abox(x - 0.04, ROOF + 6.45, z - 0.04 if s > 0 else z - 1.15, x + 0.04, ROOF + 6.52, z + 1.15 if s > 0 else z + 0.04, STEEL, faces=("px", "nx", "py", "ny"))
            hz = z + s * 1.15
            abox(x - 0.22, ROOF + 6.32, hz - 0.32, x + 0.22, ROOF + 6.52, hz + 0.32, STEEL, faces=("px", "nx", "pz", "nz", "py"))
            kit.poly([(x - 0.2, ROOF + 6.31, hz - 0.3), (x + 0.2, ROOF + 6.31, hz - 0.3), (x + 0.2, ROOF + 6.31, hz + 0.3), (x - 0.2, ROOF + 6.31, hz + 0.3)], LAMP, face=(0, -1, 0))
    return spots


# ------------------------------------------------------------------ parked cars (for the runtime)

PALETTE = ["#e8e6e0", "#d9d7d2", "#1d2024", "#2e3136", "#8c9095", "#b4b7ba", "#5d6268", "#2a3d5a", "#7a1f1f", "#40566e", "#6b5b4a", "#1f3b2e"]
WEIGHTS = np.array([0.15, 0.1, 0.13, 0.08, 0.13, 0.1, 0.07, 0.07, 0.06, 0.05, 0.03, 0.03])


def stalls():
    inner = inset_outline(0.6)
    rows = []  # (z_centre, nose direction +1 = toward +z)
    rows.append((S_Z - 0.95 - 2.4, 1))    # along Beach Street, noses to the guard
    for gz in GIRDERS:
        rows.append((gz - 0.45 - 2.6, 1))     # north of a girder line, noses toward it
        rows.append((gz + 0.45 + 2.6, -1))    # south of it
    for z in (-16.77, -11.62, -30.8, -36.5):
        rows.append((z + 0.95 + 2.4, -1))
    out = []
    taken = []
    for lv in LEVELS:
        for zc, nose in rows:
            for i in range(14):
                for k in range(3):
                    x = XS[i] + 0.325 + 2.49 * (k + 0.5)
                    pts = [(x - 1.0, zc - 2.35), (x + 1.0, zc - 2.35), (x + 1.0, zc + 2.35), (x - 1.0, zc + 2.35)]
                    if not all(inside(px, pz, inner) for px, pz in pts):
                        continue
                    if any(in_rects(px, pz, HOLES, 0.4) for px, pz in pts):
                        continue
                    if lv == ROOF and any(in_rects(px, pz, [RAMP], 1.2) for px, pz in pts):
                        continue
                    if lv == FLOOR_G and (ENTRY[0] - 1 < x < E_X + 1 and zc > GIRDERS[0]):
                        continue
                    if any(t[0] == lv and abs(t[1] - x) < 2.0 and abs(t[2] - zc) < 4.8 for t in taken):
                        continue
                    taken.append((lv, x, zc))
                    out.append((x, lv, zc, nose))
    return out


def parked():
    occ = {LEVELS[0]: 0.74, L2: 0.72, L3: 0.68, L4: 0.58, L5: 0.48, ROOF: 0.3}
    cars = []
    for x, lv, zc, nose in stalls():
        depth = float(edge_depth(np.array([x]), np.array([zc]))[0])
        p = occ[lv] * (1.0 if (lv == ROOF or depth < 9.0) else 0.42)
        if rng.random() > p:
            continue
        c = int(rng.choice(len(PALETTE), p=WEIGHTS / WEIGHTS.sum()))
        yaw = (0.0 if nose > 0 else math.pi) + rng.normal(0, 0.025)
        dz = rng.normal(0, 0.12)
        dx = rng.normal(0, 0.08)
        shade = 1.0 if lv == ROOF else round(float(1.0 - 0.6 * K.smooth(0.5, 15.0, depth)), 2)
        scale = round(float(0.92 + 0.16 * rng.random()), 2)
        cars += [round(x + dx, 2), round(lv, 2), round(zc + dz, 2), round(yaw, 3), c, scale, shade]
    return cars


# ------------------------------------------------------------------ shading (vertex colour)

def shade(P, N, mat):
    name = kit.w.gltf["materials"][mat]["name"]
    out = np.ones((len(P), 3))
    if name in ("pier39_garage_whale_mural", "pier39_garage_signs", "light_tower_flood.001", "light_tower_flood.002", "light_bridge_lamp.001", "light_office_glass.012"):
        return out
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    depth = edge_depth(x, z)
    ins = np.array([inside(a, b) for a, b in zip(x, z)])
    d = np.where(ins, depth, 0.0)
    roof = y > ROOF - 0.05
    k = 1.0 - 0.7 * K.smooth(0.0, 10.0, d) * (~roof)
    k = k * np.where((y < L2) & ins & (d > 0.8), 0.82, 1.0)
    k = k * np.where(N[:, 1] < -0.5, 0.74, 1.0)
    if name in ("pier39_garage_concrete", "pier39_garage_ribbed_concrete"):
        g = np.array([ground(a, b) for a, b in zip(x, z)]) if len(P) < 60000 else np.zeros(len(P))
        k = k * (0.84 + 0.16 * K.smooth(0.0, 1.6, y - g))
        streak = K.value_noise3(np.stack([x * 1.4, y * 0.12, z * 1.4], 1), 1.0, 5)
        k = k * (0.94 + 0.1 * streak)
    if name == "pier39_garage_hedge":
        k = 0.78 + 0.3 * K.smooth(0.0, 1.4, y - np.array([ground(a, b) for a, b in zip(x, z)]))
    return np.stack([k, k * 0.995, k * 0.985], 1)


kit.shade = shade

print("[garage] building geometry")
build_facades()
build_floors()
build_structure()
build_ramp()
build_towers()
build_landing()
build_entrances()
build_signs()
build_green_wall()
build_hedges()
build_roof_details()
POLES = build_poles()
CARS = parked()
print(f"[garage] {len(CARS) // 7} parked cars, {len(POLES)} roof poles, L3 {L3:.3f} (bridge {BRIDGE_TOP} - ground {G0:.3f})")

lat, lon = K.to_latlon(OX, OZ)
kit.write("pier39-garage.glb", "pier39_garage", budget=120_000,
          extras={"heading": round(HEADING, 3), "lat": round(lat, 9), "lon": round(lon, 9), "record": PIECE, "far": "models/pier39-garage_far.glb",
                  "farFromM": 900, "levels": [round(v, 3) for v in LEVELS], "parkedCars": CARS, "carColors": PALETTE, "carStride": 7})
print(f"[garage] placement lat {lat:.9f} lon {lon:.9f} heading {HEADING:.3f} ground {G0:.3f}")

# ------------------------------------------------------------------ far tier (< 3,000 triangles)


def far_facade(W=256, H=512):
    """One bay over the full height: column, slab edges, timber, dark decks; the lit decks at night."""
    v = (np.arange(H) + 0.5) / H
    u = (np.arange(W) + 0.5) / W
    Y = (1 - v)[:, None] * (PARAPET + 0.45) - 0.45
    X = u[None, :] * BAY
    img = np.ones((H, W, 3)) * K.lin((34, 35, 37))
    glow = np.zeros((H, W, 3))
    lightc = K.lin((178, 175, 167))
    for lv in DECKS:
        img = np.where(((Y > lv - 0.56) & (Y < lv + 0.06))[..., None], lightc, img)
        img = np.where(((Y >= lv + 0.06) & (Y < lv + 0.92))[..., None], K.lin((90, 70, 56)), img)
    for k, lv in enumerate(LEVELS[:-1]):
        top = LEVELS[k + 1] - 0.56
        bottom = lv + (1.0 if lv > FLOOR_G else 0.2)
        gap = (Y > bottom) & (Y < top)
        g = 0.55 * K.smooth(bottom, top, Y)
        glow = np.where(gap[..., None], np.array([0.8, 0.88, 0.95]) * g[..., None], glow)
    img = np.where((Y > ROOF - 0.6)[..., None], lightc, img)
    col = np.abs(X - 0.33) < 0.33
    img = np.where(col[..., None], lightc * 0.96, img)
    glow = np.where(col[..., None] | (Y > ROOF - 0.6)[..., None], 0, glow)
    return K.srgb8(img), K.srgb8(glow)


kit2 = K.Kit()
kit = kit2
ff, fg2 = far_facade()
FAR_FACE = kit2.material("light_office_glass.020", base=kit2.texture(ff, "far decks"), emissive=(1, 1, 1), emissive_tex=kit2.texture(fg2, "far deck glow"), rough=0.9)
FAR_ROOF = kit2.material("pier39_garage_roof_deck", base=kit2.texture(ra2, "far roof deck", size=256), rough=0.85, tile=(BAY, MODULE))
FAR_CONC = kit2.material("pier39_garage_concrete", color=(170, 166, 158), rough=0.9)
FAR_IVY = kit2.material("pier39_garage_planted_wall", color=(84, 120, 46), rough=0.85)
FAR_MURAL = kit2.material("pier39_garage_whale_mural", base=kit2.texture(mural(192, 294), "far whale mural"), rough=0.85)
FAR_DARK = kit2.material("pier39_garage_dark_steel", color=(40, 40, 42), rough=0.8)
CONC, RIB, MURAL, IVY, DARK = FAR_CONC, FAR_CONC, FAR_MURAL, FAR_IVY, FAR_DARK
pts = K.ccw(OUTLINE)
run = 0.0
for i in range(len(pts)):
    a, b = pts[i], pts[(i + 1) % len(pts)]
    L = math.dist(a, b)
    u0, u1 = run / BAY, (run + L) / BAY
    run += L
    kit2.poly([(a[0], -0.45, a[1]), (b[0], -0.45, b[1]), (b[0], PARAPET, b[1]), (a[0], PARAPET, a[1])], FAR_FACE,
              uv=[(u0, 1), (u1, 1), (u1, 0), (u0, 0)], face=(-(b[1] - a[1]), 0, b[0] - a[0]))
kit2.poly([(x, ROOF + 0.02, z) for x, z in pts], FAR_ROOF, face=(0, 1, 0), uv_off=(-W_X, -S_Z))
x0, z0, x1, z1 = RAMP
kit2.poly([(x0, ROOF + 0.05, z0), (x1, ROOF + 0.05, z0), (x1, ROOF + 0.05, z1), (x0, ROOF + 0.05, z1)], FAR_DARK, face=(0, 1, 0))
for rects in (SW_TOWER, NW_TOWER):
    o = _union_outline(rects)
    kit2.walls(o, -0.45, TOWER_TOP, FAR_CONC)
    kit2.flat(o, TOWER_TOP, FAR_CONC)
x0, z0, x1, z1 = NE_TOWER
kit2.prism([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], -0.45, WHALE_TOP, FAR_CONC, top=FAR_CONC)
kit2.poly([(x1 + 0.05, 0.3, z1), (x1 + 0.05, 0.3, z0), (x1 + 0.05, WHALE_TOP - 0.25, z0), (x1 + 0.05, WHALE_TOP - 0.25, z1)], FAR_MURAL,
          uv=[(0, 1), (1, 1), (1, 0), (0, 0)], face=(1, 0, 0))
kit2.poly([(GREEN[0], 0.55, S_Z + 0.1), (GREEN[1], 0.55, S_Z + 0.1), (GREEN[1], PARAPET, S_Z + 0.1), (GREEN[0], PARAPET, S_Z + 0.1)], FAR_IVY, face=(0, 0, 1))


def shade_far(P, N, mat):
    k = np.where(N[:, 1] < -0.5, 0.65, 1.0)
    return np.stack([k, k, k], 1)


kit2.shade = shade_far
kit2.write("pier39-garage_far.glb", "pier39_garage_far", budget=3_000, extras={"near": "models/pier39-garage.glb"})
