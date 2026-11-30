"""California Academy of Sciences (Renzo Piano, 2008) -> public/models/academy-of-sciences.glb.

Run in headless Blender (numpy) or any Python with numpy:
    blender -b --factory-startup -noaudio --python-exit-code 1 --python assets/blender/models/academy_of_sciences.py

Plan from the city record it replaces (201006.0000017 in public/tiles/sf/t-13_5.collider.json):
the 161 x 102 m outline is the edge of the photovoltaic canopy, with its notched corners and the
service link at the back. The record's roof (12.1 m) is the canopy and the flat roof; its LiDAR
block reaches 20 m, the two big mounds. The glass walls stand back under the canopy; the
front steps come down to the Music Concourse; the old limestone wing (African Hall) is the
north-east part of the front, as the photographs from the Hamon Tower show.

The living roof: seven mounds (two domes over the planetarium and the rainforest, five small
hills), round porthole skylights in rings on the domes, the glass and steel roof over the
central piazza. Every texture is drawn here (meadow, photovoltaic glass, limestone, glazing,
paving). The glazing and the piazza roof are light_office_glass, so they glow at night.

Frame: glTF metres, origin on the ground at the plan centre, front (the Concourse) toward -z.
Placement: content/landmarks.json "california-academy-of-sciences".
"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "lib"))
import ggp_kit as K  # noqa: E402

RECORD = "201006.0000017"
TERRAIN = K.Terrain(["t-13_5", "t-14_5", "t-13_4", "t-14_4"])
rec = {b["id"]: b for b in K.tile_records("t-13_5")["buildings"]}
fp = rec[RECORD]["footprint"]
OX = sum(fp[i][0] for i in (0, 1, 4, 11)) / 4
OZ = sum(fp[i][1] for i in (0, 1, 4, 11)) / 4
(xa, za), (xb, zb) = fp[0], fp[1]
HEADING = (math.degrees(math.atan2(xb - xa, -(zb - za))) + 90) % 360
F = K.Frame(OX, OZ, HEADING)
G0 = TERRAIN(OX, OZ)
M = [F.to_model(x, z) for x, z in fp]


def ground(mx, mz):
    return TERRAIN(*F.to_world(mx, mz)) - G0


FLOOR = rec[RECORD]["baseY"] - G0
CANOPY = FLOOR + 11.6  # top of the photovoltaic canopy and the flat roof edge
ROOF = FLOOR + 11.2  # meadow level
FRONT = M[0][1]
BACK = M[11][1]
LEFT = M[4][0]  # south-west end (-x)
RIGHT = M[13][0]  # north-east end (+x)
OUT = [(x, z) for x, z in M]  # canopy edge
# glass line: under the canopy, deep on the front (the entrance porch), shallower round the rest
GL = dict(front=FRONT + 11.0, back=BACK - 4.5, left=LEFT + 5.5, right=RIGHT - 5.5)
GREEN = dict(front=FRONT + 13.5, back=BACK - 7.5, left=LEFT + 9.0, right=RIGHT - 9.0)

kit = K.Kit()
rng = np.random.default_rng(2008)

# ------------------------------------------------------------------ textures


def meadow_set(N=1024, size=8.0, seed=3):
    """Native coastal meadow and sedum on the living roof: tufts, bare patches, flower specks."""
    u, v = K.grid_uv(N, N)
    n1 = K.noise(N, seed, beta=2.4, low=3)
    n2 = K.noise(N, seed + 1, beta=1.0, low=60)
    n3 = K.noise(N, seed + 2, beta=1.6, low=12)
    green = K.lin((88, 118, 52))
    olive = K.lin((122, 128, 66))
    straw = K.lin((150, 136, 92))
    t1 = K.smooth(-1.0, 1.4, n1)[..., None]
    t2 = K.smooth(0.9, 2.2, n3)[..., None]
    alb = green * (1 - t1) + olive * t1
    alb = alb * (1 - 0.45 * t2) + straw * 0.45 * t2
    alb = alb * (0.78 + 0.22 * K.smooth(-1.5, 1.5, n2))[..., None]
    rr = np.random.default_rng(seed)
    speck = rr.random((N, N))
    for color, p in (((236, 232, 214), 0.010), ((226, 196, 72), 0.006), ((190, 110, 150), 0.003)):
        m = (speck < p) & (n1 > -0.2)
        m = K.blur(m.astype(float), 0.7) > 0.25
        alb = np.where(m[..., None], K.lin(color), alb)
        speck = speck + p * 2
    h = 0.7 * n2 + 0.5 * n3
    rough = np.clip(0.86 + 0.08 * n2, 0, 1)
    mr = np.stack([np.full_like(rough, 255), rough * 255, np.zeros_like(rough)], -1).astype(np.uint8)
    return K.srgb8(alb), K.normal_map(h, 2.5), mr


def pv_set(N=512, size=4.0, seed=4):
    """Laminated glass with photovoltaic cells; clear gaps between cells (alpha cut-out)."""
    u, v = K.grid_uv(N, N)
    X, Y = u * size, v * size
    px, py = X % 1.0, Y % 2.0  # panels 1.0 x 2.0 m
    edge = np.minimum(np.minimum(px, 1 - px), np.minimum(py, 2 - py))
    cx, cy = (X % 0.125), (Y % 0.125)
    cell = (np.minimum(cx, 0.125 - cx) > 0.012) & (np.minimum(cy, 0.125 - cy) > 0.012) & (edge > 0.07)
    frame = edge < 0.03
    alb = np.where(cell[..., None], K.lin((30, 36, 52)), K.lin((170, 178, 180)))
    alb = np.where(frame[..., None], K.lin((206, 208, 206)), alb)
    alpha = np.where(cell | frame, 255, 60).astype(np.uint8)
    rough = np.where(cell, 0.18, np.where(frame, 0.45, 0.1))
    metal = np.where(frame, 0.6, 0.0)
    mr = np.stack([np.full_like(rough, 255), rough * 255, metal * 255], -1).astype(np.uint8)
    return np.concatenate([K.srgb8(alb), alpha[..., None]], -1), mr


def limestone_set(N=1024, size=4.8, seed=8):
    """Indiana-type limestone ashlar, 0.6 m courses, weathered."""
    u, v = K.grid_uv(N, N)
    X, Y = u * size, (1 - v) * size
    row = np.floor(Y / 0.6)
    off = (row % 2) * 0.6
    lx, ly = (X + off) % 1.2, Y % 0.6
    edge = np.minimum(np.minimum(lx, 1.2 - lx), np.minimum(ly, 0.6 - ly))
    bid = np.floor((X + off) / 1.2) * 7 + row * 13
    n1 = K.noise(N, seed, beta=1.3, low=30)
    n2 = K.noise(N, seed + 1, beta=2.6, low=2, stretch=(0.4, 4.0))
    tone = 0.93 + 0.05 * np.sin(bid * 1.9) + 0.04 * n1 - 0.06 * K.smooth(0.8, 2.0, n2)
    alb = K.lin((206, 192, 166)) * tone[..., None]
    joint = edge < 0.006
    alb = np.where(joint[..., None], K.lin((150, 140, 122)), alb)
    h = 0.25 * n1 - K.smooth(0.012, 0.0, edge)
    rough = np.clip(0.8 + 0.08 * n1, 0, 1)
    mr = np.stack([np.full_like(rough, 255), rough * 255, np.zeros_like(rough)], -1).astype(np.uint8)
    return K.srgb8(alb), K.normal_map(h, 2.5), mr


def glass_set(N=512, size=6.0, lit=0.96, pitch=1.5, transom=3.0):
    u, v = K.grid_uv(N, N)
    X, Y = u * size, (1 - v) * size
    mx = np.minimum(X % pitch, pitch - X % pitch)
    my = np.minimum(Y % transom, transom - Y % transom)
    frame = (mx < 0.03) | (my < 0.03)
    pane = np.floor(X / pitch) + 11 * np.floor(Y / transom)
    refl = K.noise(N, 13, beta=3.0, low=1.2, stretch=(0.3, 1.0))
    alb = K.lin((52, 62, 66)) * (0.85 + 0.25 * refl[..., None]) * (1 + 0.35 * K.smooth(1.0, 0.0, Y % transom))[..., None]
    alb = np.where(frame[..., None], K.lin((196, 198, 196)), alb)
    rough = np.where(frame, 0.4, 0.05)
    metal = np.where(frame, 0.5, 0.0)
    mr = np.stack([np.full_like(rough, 255), rough * 255, metal * 255], -1).astype(np.uint8)
    on = (np.sin(pane * 12.9898) * 43758.5453) % 1.0 < lit
    glow = np.where((on & ~frame)[..., None], np.array([1.0, 0.82, 0.58]) * (0.5 + 0.12 * ((np.sin(pane * 1.7) + 1) / 2) + 0.25 * K.smooth(transom, 0.4, Y % transom))[..., None], 0.0)
    return K.srgb8(alb), mr, K.srgb8(glow)


def paving_set(N=512, size=6.0, seed=17):
    u, v = K.grid_uv(N, N)
    X, Y = u * size, v * size
    lx, ly = X % 1.5, Y % 1.5
    edge = np.minimum(np.minimum(lx, 1.5 - lx), np.minimum(ly, 1.5 - ly))
    n1 = K.noise(N, seed, beta=1.2, low=12)
    n2 = K.noise(N, seed + 1, beta=2.6, low=2)
    alb = K.lin((176, 172, 162)) * (0.92 + 0.04 * n1 + 0.05 * n2)[..., None]
    alb = np.where((edge < 0.007)[..., None], K.lin((120, 116, 108)), alb)
    h = 0.2 * n1 - K.smooth(0.015, 0.0, edge)
    rough = np.clip(0.8 + 0.05 * n1, 0, 1)
    mr = np.stack([np.full_like(rough, 255), rough * 255, np.zeros_like(rough)], -1).astype(np.uint8)
    return K.srgb8(alb), K.normal_map(h, 2.0), mr


ma, mn, mm = meadow_set()
MEADOW = kit.material("academy_living_roof", base=kit.texture(ma, "living roof meadow", size=512), normal=kit.texture(mn, "meadow relief", size=256, q=4),
                      mr=kit.texture(mm, "meadow roughness", size=128, q=8), rough=1.0, tile=(8.0, 8.0))
pa_, pm_ = pv_set()
PV = kit.material("academy_pv_canopy", base=kit.texture(pa_, "photovoltaic glass"), mr=kit.texture(pm_, "pv metal roughness"),
                  rough=1.0, metal=1.0, double=True, cutoff=0.4, tile=(4.0, 4.0))
la, ln, lm = limestone_set()
LIME = kit.material("academy_limestone", base=kit.texture(la, "limestone ashlar", q=2), normal=kit.texture(ln, "limestone relief", size=512, q=4),
                    mr=kit.texture(lm, "limestone roughness", size=128, q=8), rough=1.0, tile=(4.8, 4.8))
ga, gm, ge = glass_set()
GLASS = kit.material("light_office_glass", base=kit.texture(ga, "curtain wall"), mr=kit.texture(gm, "curtain wall metal roughness"),
                     emissive=(1, 1, 1), emissive_tex=kit.texture(ge, "lit galleries"), rough=1.0, metal=1.0, tile=(6.0, 6.0))
pva, pvn, pvm = paving_set()
PAVE = kit.material("academy_paving", base=kit.texture(pva, "plaza paving", q=2), normal=kit.texture(pvn, "plaza relief", size=256, q=4),
                    mr=kit.texture(pvm, "plaza roughness", size=128, q=8), rough=1.0, tile=(6.0, 6.0))
STEEL = kit.material("academy_white_steel", color=(226, 228, 226), rough=0.42, metal=0.3)
DARK = kit.material("academy_shadow_steel", color=(86, 90, 92), rough=0.5, metal=0.6)
PORT = kit.material("academy_porthole_glass", color=(150, 166, 172), rough=0.06, metal=0.2)
RAIL = kit.material("academy_rail", color=(190, 194, 194), rough=0.35, metal=0.8)
FOLIAGE = kit.material("academy_foliage", base=kit.texture(K.foliage_atlas(seed=19), "fern and eucalyptus"), rough=0.85, double=True, cutoff=0.5)
TRUNK = kit.material("academy_trunk", color=(110, 96, 78), rough=0.95)
NOSING = kit.material("academy_stair_nosing", color=(206, 202, 194), rough=0.7)
SHADOW = kit.material("academy_stair_shadow", color=(92, 90, 86), rough=0.9)
DOORS = kit.material("light_office_glass.004", color=(150, 160, 166), base=kit.texture(glass_set(lit=1.0, pitch=1.5, transom=2.6)[0], "entrance doors"),
                     emissive=(1, 1, 1), emissive_tex=kit.texture(glass_set(lit=1.0, pitch=1.5, transom=2.6)[2], "entrance glow"), rough=0.08, metal=0.3, tile=(6.0, 6.0))
RED = kit.material("academy_red_pylon", color=(196, 58, 44), rough=0.5)

# ------------------------------------------------------------------ living roof height field

DOMES = [  # (x, z, radius, height above the meadow)
    (27.0, 2.0, 20.0, 9.2),   # north-east dome
    (-28.0, 2.0, 19.0, 8.8),  # south-west dome (rings of portholes)
    (56.0, -20.0, 10.0, 4.0),
    (57.0, 27.0, 11.0, 5.0),
    (-57.0, -21.0, 10.0, 4.5),
    (-58.0, 27.0, 10.0, 4.0),
    (0.0, 31.0, 9.0, 3.2),
]
PIAZZA = (-11.0, -12.0, 11.0, 14.0)  # x0, z0, x1, z1: the glass roof between the domes


def roof_h(x, z):
    h = 0.0
    for cx, cz, r, ht in DOMES:
        d = math.hypot(x - cx, z - cz) / r
        if d < 1:
            # dome profile: a sphere cap that eases into the flat meadow
            h = max(h, ht * (math.cos(d * math.pi / 2) ** 1.6))
    return ROOF + h


def build_roof():
    x0, x1, z0, z1 = GREEN["left"], GREEN["right"], GREEN["front"], GREEN["back"]
    nx, nz = int((x1 - x0) / 1.4), int((z1 - z0) / 1.4)
    xs = np.linspace(x0, x1, nx + 1)
    zs = np.linspace(z0, z1, nz + 1)
    # the meadow surface with a hole over the piazza: build it in strips that skip the piazza cells
    px0, pz0, px1, pz1 = PIAZZA
    G = np.array([[(x, roof_h(x, z), z) for z in zs] for x in xs])
    for i in range(nx):
        for j in range(nz):
            cx, cz = (xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2
            if px0 < cx < px1 and pz0 < cz < pz1:
                continue
            q = [G[i, j], G[i + 1, j], G[i + 1, j + 1], G[i, j + 1]]
            kit.poly([tuple(p) for p in q], MEADOW, face=(0, 1, 0))
    # glass and steel piazza roof: a shallow lattice vault
    nxp, nzp = 10, 12
    P = np.zeros((nxp + 1, nzp + 1, 3))
    for i in range(nxp + 1):
        for j in range(nzp + 1):
            u, w = i / nxp, j / nzp
            x, z = px0 + (px1 - px0) * u, pz0 + (pz1 - pz0) * w
            P[i, j] = (x, ROOF + 0.6 + 2.6 * math.sin(math.pi * u) * math.sin(math.pi * w), z)
    PIAZZA_GLASS = kit.material("light_office_glass.001", base=kit.texture(glass_set(lit=1.0, pitch=1.2, transom=1.2)[0], "piazza glass"),
                                emissive=(1, 1, 1), emissive_tex=kit.texture(glass_set(lit=1.0, pitch=1.2, transom=1.2)[2], "piazza glow"),
                                rough=0.08, metal=0.0, tile=(6.0, 6.0))
    kit.grid(P, PIAZZA_GLASS, smooth=True, flip=True)
    for i in range(0, nxp + 1, 2):
        for j in range(nzp):
            kit.tube(P[i, j] + (0, 0.05, 0), P[i, j + 1] + (0, 0.05, 0), 0.07, 0.07, 4, STEEL)
    for j in range(0, nzp + 1, 2):
        for i in range(nxp):
            kit.tube(P[i, j] + (0, 0.05, 0), P[i + 1, j] + (0, 0.05, 0), 0.07, 0.07, 4, STEEL)
    for a, b in [((px0, pz0), (px1, pz0)), ((px1, pz0), (px1, pz1)), ((px1, pz1), (px0, pz1)), ((px0, pz1), (px0, pz0))]:
        kit.wall(b, a, ROOF - 0.2, ROOF + 0.6, STEEL)
    # porthole skylights in rings on the two domes (some propped open)
    for di, (cx, cz, r, ht) in enumerate(DOMES[:2]):
        rings = [(0.18, 6), (0.38, 12), (0.58, 17)] if di == 1 else [(0.25, 7), (0.5, 12)]
        for rf, n in rings:
            for k in range(n):
                a = 2 * math.pi * k / n + rf * 3
                x, z = cx + math.cos(a) * r * rf, cz + math.sin(a) * r * rf
                y = roof_h(x, z)
                e = 0.3
                nrm = np.array([-(roof_h(x + e, z) - roof_h(x - e, z)) / (2 * e), 1.0, -(roof_h(x, z + e) - roof_h(x, z - e)) / (2 * e)])
                nrm /= np.linalg.norm(nrm)
                rad = 1.0 + 0.25 * (di == 0)
                tilt = 0.35 if (k % 4 == 0) else 0.0
                porthole(np.array([x, y, z]), nrm, rad, tilt, a)
    # edge of the meadow: a low steel upstand and the glass guard rail of the roof walk
    ring_ = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
    kit.walls(ring_, ROOF - 0.5, ROOF + 0.25, STEEL)


def porthole(c, n, r, tilt, a):
    t = np.cross(n, [0.0, 0.0, 1.0])
    t = t / (np.linalg.norm(t) + 1e-9)
    b = np.cross(n, t)
    seg = 14
    ang = np.linspace(0, 2 * math.pi, seg + 1)
    base = [c + r * (math.cos(q) * t + math.sin(q) * b) for q in ang]
    top = [p + n * 0.35 for p in base]
    G = np.stack([np.array(base), np.array(top)], 1)
    kit.grid(G, DARK, smooth=True, closed_u=True, flip=True)
    lid = [p + n * (0.36 + tilt * (1 + math.cos(q - a)) * 0.5 * r) for p, q in zip(top[:-1], ang[:-1])]
    kit.poly([tuple(p) for p in lid], PORT, face=tuple(n))


# ------------------------------------------------------------------ walls, canopy, plaza


def build_walls():
    gl = [(GL["left"], GL["front"]), (GL["right"], GL["front"]), (GL["right"], GL["back"]), (GL["left"], GL["back"])]
    gl = K.ccw(gl)
    for i in range(4):
        a, b = gl[i], gl[(i + 1) % 4]
        front = abs(a[1] - GL["front"]) < 0.01 and abs(b[1] - GL["front"]) < 0.01
        L = math.dist(a, b)
        if front:
            # limestone wing at the north-east end of the front, glass to the south-west
            split = GL["right"] - 46.0
            pa = a if a[0] > b[0] else b
            pb = b if a[0] > b[0] else a
            kit.wall(pa, (split, pa[1]), FLOOR - 4, ROOF, LIME)
            kit.wall((split, pa[1]), pb, FLOOR - 4, ROOF, GLASS)
            # arched niches on the limestone wing (the old African Hall front)
            for k in range(6):
                x = GL["right"] - 6 - k * 7.0
                niche(x, pa[1], 2.4, 6.2)
        else:
            kit.wall(a, b, FLOOR - 4, ROOF, GLASS)
        # mullion fins
        d = np.subtract(b, a) / L
        nrm = np.array([-d[1], d[0]])
        for u in np.arange(1.5, L - 0.5, 3.0):
            p = np.array(a) + d * u
            if front and p[0] > GL["right"] - 46.0:
                continue
            q0 = p + nrm * 0.02
            q1 = p + nrm * 0.32
            kit.walls([tuple(q0 - d * 0.05), tuple(q1 - d * 0.05), tuple(q1 + d * 0.05), tuple(q0 + d * 0.05)], FLOOR, ROOF - 0.2, STEEL)
    # interior floor slab line and the roof's fascia over the glass
    kit.walls(gl, ROOF - 0.3, ROOF + 0.1, DARK)


def niche(x, z, w, h):
    """A round-headed niche cut into the limestone face at z (the wall faces -z)."""
    y0 = FLOOR + 1.2
    seg = 10
    pts = [(x - w / 2, y0), (x + w / 2, y0)] + [(x + w / 2 * math.cos(math.pi * k / seg), y0 + h - w / 2 + w / 2 * math.sin(math.pi * k / seg)) for k in range(seg + 1)]
    back = z + 0.5
    kit.poly([(px, py, back) for px, py in pts[::-1]], LIME, face=(0, 0, -1))
    ring_ = pts[1:] + [pts[0]]
    for (ax, ay), (bx, by) in zip(ring_, ring_[1:] + ring_[:1]):
        kit.quad((ax, ay, z - 0.01), (bx, by, z - 0.01), (bx, by, back), (ax, ay, back), LIME, face=None)
    # dark frame so the niche reads from across the Concourse
    kit.poly([(px, py, z - 0.02) for px, py in [(x - w / 2 - 0.15, y0 - 0.15), (x + w / 2 + 0.15, y0 - 0.15), (x + w / 2 + 0.15, y0), (x - w / 2 - 0.15, y0)]], DARK, face=(0, 0, -1))


def build_canopy():
    out = K.ccw(OUT)
    inner = [(GREEN["left"], GREEN["front"]), (GREEN["right"], GREEN["front"]), (GREEN["right"], GREEN["back"]), (GREEN["left"], GREEN["back"])]
    # photovoltaic deck as strips between the meadow edge and the canopy edge (double sided, cut-out)
    xa, xb, za, zb = GREEN["left"], GREEN["right"], GREEN["front"], GREEN["back"]
    strips = [
        [(LEFT, FRONT), (RIGHT, FRONT), (RIGHT, za), (LEFT, za)],
        [(LEFT, zb), (RIGHT, zb), (RIGHT, BACK), (LEFT, BACK)],
        [(LEFT, za), (xa, za), (xa, zb), (LEFT, zb)],
        [(xb, za), (RIGHT, za), (RIGHT, zb), (xb, zb)],
    ]
    for s in strips:
        kit.flat(s, CANOPY, PV)
    # edge beam round the canopy and purlins every 1.5 m (the striped shade on the walls)
    kit.walls(out, CANOPY - 0.45, CANOPY + 0.05, STEEL)
    for x in np.arange(LEFT + 0.8, RIGHT - 0.8, 1.5):
        for z0, z1 in ((FRONT + 0.3, GL["front"]), (GL["back"], BACK - 0.3)):
            kit.box(x - 0.04, CANOPY - 0.42, z0, x + 0.04, CANOPY - 0.02, z1, STEEL)
    for z in np.arange(FRONT + 2, BACK - 2, 1.5):
        for x0, x1 in ((LEFT + 0.3, GL["left"]), (GL["right"], RIGHT - 0.3)):
            kit.box(x0, CANOPY - 0.42, z - 0.04, x1, CANOPY - 0.02, z + 0.04, STEEL)
    # slender columns on the canopy edge
    for x in np.arange(LEFT + 6, RIGHT - 3, 9.0):
        kit.cylinder(x, FRONT + 3.0, 0.2, FLOOR, CANOPY - 0.45, 10, STEEL)
        kit.cylinder(x, BACK - 2.0, 0.2, FLOOR - 1, CANOPY - 0.45, 10, STEEL)
    for z in np.arange(FRONT + 12, BACK - 6, 9.0):
        kit.cylinder(LEFT + 2.0, z, 0.2, FLOOR - 1, CANOPY - 0.45, 10, STEEL)
        kit.cylinder(RIGHT - 2.0, z, 0.2, FLOOR - 1, CANOPY - 0.45, 10, STEEL)
    # the glass elevator and stair tower to the roof walk (front, south-west of the entrance)
    ex, ez = -38.0, GL["front"] + 3.0
    kit.box(ex - 2.4, FLOOR, ez - 2.4, ex + 2.4, CANOPY + 3.2, ez + 2.4, GLASS, top=STEEL)
    for dx in (-2.4, 2.4):
        for dz in (-2.4, 2.4):
            kit.box(ex + dx - 0.12, FLOOR, ez + dz - 0.12, ex + dx + 0.12, CANOPY + 3.3, ez + dz + 0.12, STEEL)


def build_plaza():
    # paved porch and terraces at the floor level, kerbed down to the terrain
    def slab(pts, y):
        kit.flat(pts, y, PAVE)
        pts = K.ccw(pts)
        for a, b in zip(pts, pts[1:] + pts[:1]):
            L = math.dist(a, b)
            n = max(1, int(L / 4))
            for k in range(n):
                p = (a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)
                q = (a[0] + (b[0] - a[0]) * (k + 1) / n, a[1] + (b[1] - a[1]) * (k + 1) / n)
                g = min(ground(*p), ground(*q)) - 0.4
                if g < y - 0.05:
                    kit.wall(p, q, g, y, PAVE)

    slab([(LEFT, FRONT), (RIGHT, FRONT), (RIGHT, BACK), (LEFT, BACK)], FLOOR + 0.02)
    # the broad stair down to the Music Concourse, across the middle of the front
    foot = ground(0.0, FRONT - 6.0)
    drop = max(0.0, FLOOR - foot)
    n = max(1, int(round(drop / 0.17)))
    rise = drop / n
    for k in range(n):
        y = FLOOR - (k + 1) * rise
        z0 = FRONT - (k + 1) * 0.38
        kit.box(-34.0, min(y, ground(0, z0) - 0.3), z0, 34.0, y + rise * 0.02 if k else y + 0.0, z0 + 0.38, PAVE)
        kit.box(-34.0, y, z0, 34.0, y + rise, z0 + 0.38, PAVE)
    for x in (-34.6, 34.6):
        kit.box(x - 0.5, foot - 0.5, FRONT - n * 0.38, x + 0.5, FLOOR + 0.6, FRONT, LIME)
    # crisp nosings: a dark shadow line under each tread edge and a pale worn edge on top
    for k in range(n):
        y = FLOOR - k * rise
        z0 = FRONT - k * 0.38
        kit.box(-34.0, y - 0.04, z0 - 0.03, 34.0, y + 0.005, z0 + 0.02, NOSING)
        kit.box(-34.0, y - rise + 0.01, z0 - 0.02, 34.0, y - rise + 0.05, z0, SHADOW)
    build_entrance()


def build_entrance():
    """The central entrance on the Concourse axis: a glazed door screen set forward of the
    curtain wall, a thin steel-and-glass canopy over it on two posts, the red pylon beside it."""
    zg = GL["front"]
    x0, x1 = -9.0, 9.0
    zf = zg - 2.2
    # vestibule: glass front and sides, dark door frames
    kit.quad((x0, FLOOR, zf), (x1, FLOOR, zf), (x1, FLOOR + 4.2, zf), (x0, FLOOR + 4.2, zf), DOORS, face=(0, 0, -1))
    for xs in (x0, x1):
        kit.quad((xs, FLOOR, zf), (xs, FLOOR, zg), (xs, FLOOR + 4.2, zg), (xs, FLOOR + 4.2, zf), DOORS, face=(1 if xs > 0 else -1, 0, 0))
    for x in np.arange(x0, x1 + 0.01, 1.5):
        kit.box(x - 0.05, FLOOR, zf - 0.08, x + 0.05, FLOOR + 4.2, zf + 0.04, DARK)
    kit.box(x0, FLOOR + 2.55, zf - 0.08, x1, FLOOR + 2.7, zf + 0.04, DARK)
    kit.box(x0 - 0.1, FLOOR + 4.2, zf - 0.1, x1 + 0.1, FLOOR + 4.45, zg, DARK)
    # canopy: glass deck on steel beams, 6 m deep, on two slender posts
    cz0, cz1 = zf - 6.0, zf
    for x in np.arange(x0 - 1.0, x1 + 1.01, 2.0):
        kit.box(x - 0.06, FLOOR + 4.7, cz0, x + 0.06, FLOOR + 4.95, cz1, STEEL)
    kit.box(x0 - 1.1, FLOOR + 4.95, cz0, x1 + 1.1, FLOOR + 5.0, cz1, PORT)
    kit.box(x0 - 1.1, FLOOR + 4.6, cz0 - 0.1, x1 + 1.1, FLOOR + 5.05, cz0 + 0.05, STEEL)
    for x in (x0, x1):
        kit.cylinder(x, cz0 + 0.4, 0.11, FLOOR, FLOOR + 4.7, 10, STEEL)
    # the red pylon (no lettering)
    kit.box(11.2, FLOOR, zf - 1.6, 12.4, FLOOR + 10.5, zf - 1.1, RED)
    # palms and tree ferns in the front beds (from the photographs of the porch)
    for k, x in enumerate([-70, -62, 44, 52, 60, 68]):
        z = FRONT - 3.5 - (k % 2) * 3.0
        g = ground(x, z)
        h = 9.0 + 2.0 * (k % 3)
        kit.tube((x, g, z), (x + 0.2, g + h, z + 0.1), 0.32, 0.26, 9, TRUNK)
        for f in range(13):
            a = f * 2.39996
            kit.frond((x + 0.2, g + h, z + 0.1), (math.cos(a), math.sin(a)), 3.4, 1.2, 1.6, FOLIAGE, 0)


build_roof()
build_walls()
build_canopy()
build_plaza()


def shade(P, N, mat):
    name = kit.w.gltf["materials"][mat]["name"]
    out = np.ones((len(P), 3))
    if name in ("academy_pv_canopy", "academy_porthole_glass", "academy_foliage"):
        return out
    k = np.ones(len(P))
    under = (P[:, 1] < CANOPY - 0.5) & (P[:, 0] > LEFT) & (P[:, 0] < RIGHT) & (P[:, 2] > FRONT) & (P[:, 2] < BACK)
    if name.startswith("light_"):
        # the curtain wall stands in the canopy's shade; the piazza roof is open to the sky
        k = np.where(under & (P[:, 1] < ROOF - 0.2), 0.62, 1.0)
        return np.stack([k, k, k], 1)
    if name in ("academy_limestone", "academy_paving", "academy_white_steel"):
        k = np.where(under, 0.78, 1.0)
        k = k * (0.75 + 0.25 * K.smooth(0.0, 2.0, P[:, 1] - FLOOR + 0.3))
    if name == "academy_living_roof":
        k = 0.92 + 0.08 * np.sin(P[:, 0] * 0.11) * np.sin(P[:, 2] * 0.13 + 1.0)
    k = np.where(N[:, 1] < -0.5, k * 0.7, k)
    return np.stack([k, k, k], 1)


kit.shade = shade
lat, lon = K.to_latlon(OX, OZ)
kit.write("academy-of-sciences.glb", "california_academy_of_sciences", budget=150_000,
          extras={"heading": round(HEADING, 3), "lat": round(lat, 9), "lon": round(lon, 9), "record": RECORD})
print(f"[ggp] academy placement lat {lat:.9f} lon {lon:.9f} heading {HEADING:.2f} ground {G0:.2f} floor {FLOOR:.2f}")
