"""Spreckels Temple of Music (1900), the Golden Gate Park bandshell -> public/models/spreckels-temple-of-music.glb.

Run in headless Blender (numpy) or any Python with numpy:
    blender -b --factory-startup -noaudio --python-exit-code 1 --python assets/blender/models/temple_of_music.py

Plan from the city record it replaces (201006.0006337 in public/tiles/sf/t-14_5.collider.json):
the 20 m wide proscenium block with the stage that projects to the front, the 18 m deep shell
behind it, and the two 15 m colonnade wings, 5 m deep. Heights from the record's LiDAR: 20.3 m
to the attic, 12.4 m over the colonnades. Form from the photographs: a round arch with a
coffered barrel and half dome, single Corinthian columns on pedestals at the piers, relief
spandrels, a full entablature and a plain attic; double rows of Corinthian columns in each wing
under a coffered ceiling, a balustrade on top. Colusa sandstone, drawn here as an ashlar texture.

Night: the vault and the front of the arch use light_tower_flood (the bandshell is floodlit).

Frame: glTF metres, origin on the ground at the plan centre, the stage facing -z (north-east,
toward the Music Concourse). Placement: content/landmarks.json "spreckels-temple-of-music".
"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "lib"))
import ggp_kit as K  # noqa: E402

RECORD = "201006.0006337"
TERRAIN = K.Terrain(["t-14_5", "t-13_5", "t-14_4", "t-13_4"])
rec = {b["id"]: b for b in K.tile_records("t-14_5")["buildings"]}
fp = rec[RECORD]["footprint"]
OX = sum(fp[i][0] for i in (1, 8, 9, 16, 17, 0)) / 6
OZ = sum(fp[i][1] for i in (1, 8, 9, 16, 17, 0)) / 6
(xa, za), (xb, zb) = fp[8], fp[9]
HEADING = (math.degrees(math.atan2(xb - xa, -(zb - za))) - 90) % 360
F = K.Frame(OX, OZ, HEADING)
G0 = TERRAIN(OX, OZ)
M = [F.to_model(x, z) for x, z in fp]


def ground(mx, mz):
    return TERRAIN(*F.to_world(mx, mz)) - G0


FLOOR = min(rec[RECORD]["baseY"] - G0, 0.4)
kit = K.Kit()
# Soft shadow baked into the vertex colour (park-polish, 2026-11-30): the coffers of the vault and the
# wing ceilings, under the cornices and between the columns. Faces are cut to 0.6 m so it has room to fall.
kit.subdiv = 0.6
kit.bake_ao(rays=48, dist=3.2, strength=0.88, floor=0.0, skip=("temple_stage_back",), gamma=0.8)
rng = np.random.default_rng(1900)

# ------------------------------------------------------------------ textures


def sandstone_set(N=1024, size=4.4, seed=12):
    """Colusa sandstone ashlar: 0.55 m courses, 1.1 m blocks, warm buff with grey weathering."""
    u, v = K.grid_uv(N, N)
    X, Y = u * size, (1 - v) * size
    row = np.floor(Y / 0.55)
    off = (row % 2) * 0.55
    lx, ly = (X + off) % 1.1, Y % 0.55
    edge = np.minimum(np.minimum(lx, 1.1 - lx), np.minimum(ly, 0.55 - ly))
    bid = np.floor((X + off) / 1.1) * 11 + row * 5
    n1 = K.noise(N, seed, beta=1.2, low=40)
    n2 = K.noise(N, seed + 1, beta=2.4, low=2, stretch=(0.3, 5.0))
    n3 = K.noise(N, seed + 2, beta=2.0, low=6)
    tone = 0.92 + 0.06 * np.sin(bid * 2.7) + 0.035 * n1 + 0.04 * n3
    alb = K.lin((196, 178, 142)) * tone[..., None]
    grime = K.smooth(0.6, 2.2, n2)[..., None] * 0.22
    alb = alb * (1 - grime) + K.lin((128, 124, 112)) * grime
    joint = edge < 0.006
    alb = np.where(joint[..., None], alb * 0.78, alb)
    h = 0.3 * n1 + 0.2 * n3 - K.smooth(0.014, 0.0, edge) * 1.2
    rough = np.clip(0.84 + 0.06 * n1, 0, 1)
    mr = np.stack([np.full_like(rough, 255), rough * 255, np.zeros_like(rough)], -1).astype(np.uint8)
    return K.srgb8(alb), K.normal_map(h, 2.2), mr


def planks_set(N=256, size=2.4):
    u, v = K.grid_uv(N, N)
    X, Y = u * size, v * size
    w = 0.15
    pid = np.floor(X / w)
    seam = (X % w) < 0.008
    n = K.noise(N, 41, beta=1.8, low=2, stretch=(0.2, 3.0))
    alb = K.lin((112, 84, 60)) * (0.85 + 0.12 * np.sin(pid * 3.3) + 0.06 * n)[..., None]
    alb = np.where(seam[..., None], alb * 0.5, alb)
    return K.srgb8(alb)


sa, sn, sm = sandstone_set()
T_ST = (kit.texture(sa, "colusa sandstone ashlar", q=2), kit.texture(sn, "sandstone relief", size=512, q=4), kit.texture(sm, "sandstone roughness", size=128, q=8))
STONE = kit.material("temple_sandstone", base=T_ST[0], normal=T_ST[1], mr=T_ST[2], rough=1.0, tile=(4.4, 4.4))
TRIM = kit.material("temple_sandstone_trim", color=(236, 230, 218), base=T_ST[0], normal=T_ST[1], mr=T_ST[2], rough=1.0, tile=(2.2, 2.2))
SHADE = kit.material("temple_sandstone_shade", color=(168, 160, 148), base=T_ST[0], normal=T_ST[1], mr=T_ST[2], rough=1.0, tile=(2.2, 2.2))
VAULT = kit.material("light_tower_flood", color=(232, 226, 212), base=T_ST[0], normal=T_ST[1], mr=T_ST[2], rough=1.0,
                     emissive=(0.20, 0.16, 0.11), emissive_tex=T_ST[0], tile=(2.2, 2.2))
VAULT_DEEP = kit.material("light_tower_flood.002", color=(214, 206, 192), base=T_ST[0], normal=T_ST[1], mr=T_ST[2], rough=1.0,
                          emissive=(0.10, 0.08, 0.055), emissive_tex=T_ST[0], tile=(2.2, 2.2))
FACE = kit.material("light_tower_flood.001", base=T_ST[0], normal=T_ST[1], mr=T_ST[2], rough=1.0,
                    emissive=(0.13, 0.10, 0.07), emissive_tex=T_ST[0], tile=(4.4, 4.4))
STAGE = kit.material("temple_stage_boards", base=kit.texture(planks_set(), "stage boards"), rough=0.7, tile=(2.4, 2.4))
DARK = kit.material("temple_stage_back", color=(58, 52, 46), rough=0.9)

# ------------------------------------------------------------------ elements

AR = 6.4  # arch radius (span 12.8 m)
SPRING = FLOOR + 8.6  # springing line
ARCH_TOP = SPRING + AR
FRONT = M[19][1]  # face of the arch block
STAGE_FRONT = M[22][1]
WING_FRONT, WING_BACK = M[17][1], M[16][1]
BLOCK_X = M[14][0]
WING_X = M[16][0]
SHELL_BACK = M[8][1]
ENT0, ENT1 = ARCH_TOP + 0.35, ARCH_TOP + 2.6  # entablature
ATTIC = FLOOR + 20.2
WING_COL = 7.4  # column height in the wings
WING_ENT = FLOOR + 1.0 + WING_COL
WING_TOP = WING_ENT + 1.4


def column(x, z, y0, h, r, mat=STONE, cap=TRIM, seg=16):
    """Corinthian column: Attic base, shaft with entasis, a leafy bell capital and an abacus."""
    base = [(r * 1.42, y0), (r * 1.42, y0 + 0.18), (r * 1.3, y0 + 0.24), (r * 1.18, y0 + 0.36), (r * 1.08, y0 + 0.42)]
    kit.lathe(base, seg, mat, cx=x, cz=z)
    sh = [(r * 1.0, y0 + 0.42), (r * 0.99, y0 + 0.42 + h * 0.33), (r * 0.94, y0 + 0.42 + h * 0.7), (r * 0.86, y0 + h - 1.0 * r * 1.6)]
    kit.lathe(sh, seg, mat, cx=x, cz=z)
    yb = y0 + h - 1.6 * r
    nu, nv = 24, 6
    G = np.zeros((nu + 1, nv + 1, 3))
    for i in range(nu + 1):
        a = 2 * math.pi * i / nu
        for j in range(nv + 1):
            t = j / nv
            leaf = 1 + 0.16 * abs(math.sin(4 * a + (0.4 if j > 3 else 0))) * math.sin(math.pi * min(1, t * 1.4))
            rr = r * (0.86 + 0.52 * t ** 1.6) * leaf
            G[i, j] = (x + rr * math.cos(a), yb + 1.45 * r * t, z - rr * math.sin(a))
    kit.grid(G, cap, smooth=True, closed_u=True)
    s = r * 1.45
    kit.box(x - s, yb + 1.45 * r, z - s, x + s, yb + 1.45 * r + 0.18, z + s, cap)


def entablature(x0, x1, z0, z1, y0, y1, front_only=False):
    """Architrave, frieze and a projecting cornice as stepped boxes."""
    h = y1 - y0
    kit.box(x0, y0, z0, x1, y0 + h * 0.32, z1, TRIM)
    kit.box(x0 + 0.05, y0 + h * 0.32, z0 + 0.06, x1 - 0.05, y0 + h * 0.68, z1 - 0.06, STONE)
    kit.box(x0 - 0.35, y0 + h * 0.68, z0 - 0.35, x1 + 0.35, y0 + h * 0.8, z1 + 0.35, TRIM)
    kit.box(x0 - 0.55, y0 + h * 0.8, z0 - 0.55, x1 + 0.55, y1, z1 + 0.55, TRIM)
    # dentils under the cornice on the front
    for x in np.arange(x0 + 0.1, x1 - 0.1, 0.32):
        kit.box(x, y0 + h * 0.62, z0 - 0.12, x + 0.16, y0 + h * 0.68, z0 + 0.06, TRIM)


def balustrade(x0, x1, z, y0, along_x=True, z1=None):
    """Plinth, turned balusters and a handrail along x at depth z."""
    kit.box(x0, y0, z - 0.25, x1, y0 + 0.2, z + 0.25, TRIM)
    kit.box(x0 - 0.04, y0 + 0.92, z - 0.29, x1 + 0.04, y0 + 1.08, z + 0.29, TRIM)
    prof = [(0.085, 0.2), (0.11, 0.26), (0.065, 0.34), (0.13, 0.55), (0.07, 0.8), (0.1, 0.86), (0.1, 0.92)]
    n = int((x1 - x0) / 0.32)
    for k in range(n):
        x = x0 + (k + 0.5) * (x1 - x0) / n
        kit.lathe([(r, y0 + y) for r, y in prof], 6, TRIM, cx=x, cz=z)


def vault():
    """Coffered barrel (front) and half dome (back) under the arch, faces toward the stage."""
    depth = 6.0
    zf, zb = FRONT + 0.9, FRONT + 0.9 + depth
    cy = SPRING
    nu, rows = 14, 4
    margin, deep = 0.17, 0.16

    def barrel(u, w, rad):
        a = math.pi * u
        return np.array([rad * math.cos(a), cy + rad * math.sin(a), zf + depth * w])

    def dome(u, w, rad):
        a = math.pi * u
        phi = (math.pi / 2) * w
        return np.array([rad * math.cos(a) * math.cos(phi), cy + rad * math.sin(a) * math.cos(phi), zb + rad * math.sin(phi)])

    def coffers(fn, nu_, nv_, phi_rows=False):
        for i in range(nu_):
            for j in range(nv_):
                u0, u1, w0, w1 = i / nu_, (i + 1) / nu_, j / nv_, (j + 1) / nv_
                mu, mw = (u1 - u0) * margin, (w1 - w0) * margin * 1.6
                outer = [fn(u0, w0, AR), fn(u1, w0, AR), fn(u1, w1, AR), fn(u0, w1, AR)]
                innr = [fn(u0 + mu, w0 + mw, AR), fn(u1 - mu, w0 + mw, AR), fn(u1 - mu, w1 - mw, AR), fn(u0 + mu, w1 - mw, AR)]
                deepr = [fn(u0 + mu * 1.6, w0 + mw * 1.6, AR + deep), fn(u1 - mu * 1.6, w0 + mw * 1.6, AR + deep),
                         fn(u1 - mu * 1.6, w1 - mw * 1.6, AR + deep), fn(u0 + mu * 1.6, w1 - mw * 1.6, AR + deep)]
                centre = fn((u0 + u1) / 2, (w0 + w1) / 2, 0.0)
                for k in range(4):
                    l = (k + 1) % 4
                    for quad, mat in (([outer[k], outer[l], innr[l], innr[k]], VAULT), ([innr[k], innr[l], deepr[l], deepr[k]], VAULT_DEEP)):
                        c = sum(quad) / 4
                        kit.quad(*[tuple(p) for p in quad], mat, face=tuple(centre - c))
                c = sum(deepr) / 4
                kit.quad(*[tuple(p) for p in deepr], VAULT_DEEP, face=tuple(centre - c))

    coffers(barrel, nu, rows)
    coffers(dome, nu, 5)
    # side walls of the stage below the springing line, and the back wall of the apse
    for sx in (-1, 1):
        kit.quad((sx * AR, FLOOR + 1.4, FRONT), (sx * AR, FLOOR + 1.4, zb), (sx * AR, cy, zb), (sx * AR, cy, FRONT), VAULT, face=(-sx, 0, 0))
    seg = 16
    for k in range(seg):
        a0, a1 = math.pi * k / seg, math.pi * (k + 1) / seg
        p0 = (AR * math.cos(a0), zb + AR * math.sin(a0))
        p1 = (AR * math.cos(a1), zb + AR * math.sin(a1))
        kit.quad((p0[0], FLOOR + 1.4, p0[1]), (p1[0], FLOOR + 1.4, p1[1]), (p1[0], cy, p1[1]), (p0[0], cy, p0[1]), VAULT, face=(-math.cos((a0 + a1) / 2), 0, -math.sin((a0 + a1) / 2)))


def arch_block():
    x0, x1 = -BLOCK_X, BLOCK_X
    # front face of the proscenium with the arch cut out (polygon with an arched notch)
    seg = 20
    arc = [(AR * math.cos(math.pi * k / seg), SPRING + AR * math.sin(math.pi * k / seg)) for k in range(seg + 1)]
    left = [(x0, FLOOR), (-AR, FLOOR), (-AR, SPRING)] + [p for p in arc[::-1]][1:-1] + [(AR, SPRING), (AR, FLOOR), (x1, FLOOR), (x1, ENT0), (x0, ENT0)]
    # the polygon above runs round the arch; triangulated by ear clipping
    kit.poly([(x, y, FRONT) for x, y in left], FACE, face=(0, 0, -1))
    # archivolt: a moulded band round the arch
    for k in range(seg):
        a0, a1 = math.pi * k / seg, math.pi * (k + 1) / seg
        for r0, r1, dz in ((AR, AR + 0.75, 0.18),):
            pa = [(r0 * math.cos(a0), SPRING + r0 * math.sin(a0)), (r1 * math.cos(a0), SPRING + r1 * math.sin(a0)),
                  (r1 * math.cos(a1), SPRING + r1 * math.sin(a1)), (r0 * math.cos(a1), SPRING + r0 * math.sin(a1))]
            kit.poly([(x, y, FRONT - dz) for x, y in pa], TRIM, face=(0, 0, -1))
            kit.quad((pa[1][0], pa[1][1], FRONT - dz), (pa[2][0], pa[2][1], FRONT - dz), (pa[2][0], pa[2][1], FRONT), (pa[1][0], pa[1][1], FRONT), TRIM,
                     face=(math.cos((a0 + a1) / 2), math.sin((a0 + a1) / 2), 0))
            kit.quad((pa[0][0], pa[0][1], FRONT - dz), (pa[3][0], pa[3][1], FRONT - dz), (pa[3][0], pa[3][1], FRONT + 0.9), (pa[0][0], pa[0][1], FRONT + 0.9), TRIM,
                     face=(-math.cos((a0 + a1) / 2), -math.sin((a0 + a1) / 2), 0))
    # keystone and the relief spandrels (raised panels with figures suggested by mounded relief)
    kit.box(-0.55, ARCH_TOP - 0.2, FRONT - 0.45, 0.55, ENT0 + 0.1, FRONT, TRIM)
    for sx in (-1, 1):
        for k in range(5):
            cx = sx * (AR + 0.9 + 0.55 * k)
            cy = SPRING + AR * 0.75 + 0.35 * k * (1 if k < 3 else -1) + 0.6
            kit.ellipsoid((cx, cy, FRONT - 0.02), (0.75, 0.45 + 0.1 * (k % 2), 0.22), 8, 4, TRIM, y_cut=None)
    # pier sides, the block's flanks and back
    for p0, p1 in (((x0, FRONT), (x0, SHELL_BACK)), ((x0, SHELL_BACK), (x1, SHELL_BACK)), ((x1, SHELL_BACK), (x1, FRONT))):
        kit.wall(p0, p1, FLOOR - 1.5, ENT0, STONE)
    # roof of the shell and the attic
    entablature(x0, x1, FRONT - 0.15, SHELL_BACK, ENT0, ENT1)
    kit.box(x0 + 0.3, ENT1, FRONT + 0.2, x1 - 0.3, ATTIC - 0.45, FRONT + 6.5, STONE)
    kit.box(x0 + 0.1, ATTIC - 0.45, FRONT, x1 - 0.1, ATTIC, FRONT + 6.7, TRIM)
    kit.box(-6.0, ENT1 + 0.5, FRONT + 0.1, 6.0, ATTIC - 0.9, FRONT + 0.25, SHADE)  # the attic's blank panel
    kit.box(x0 + 0.6, ENT1, FRONT + 6.5, x1 - 0.6, ENT1 + 1.2, SHELL_BACK - 0.6, STONE)
    # pedestals and the great columns at the piers, with pilasters behind
    for sx in (-1, 1):
        x = sx * (AR + (BLOCK_X - AR) / 2)
        kit.box(x - 1.15, FLOOR, FRONT - 1.6, x + 1.15, FLOOR + 2.6, FRONT, TRIM)
        column(x, FRONT - 0.8, FLOOR + 2.6, ENT0 - FLOOR - 2.6, 0.62)
        kit.box(x - 0.9, FLOOR + 2.6, FRONT - 0.18, x + 0.9, ENT0, FRONT, STONE)
    vault()
    # the stage: a raised platform under the arch, out to the record's apron, steps at the front
    sf = STAGE_FRONT
    kit.box(-AR - 1.0, FLOOR - 1.5, sf, AR + 1.0, FLOOR + 1.4, FRONT + 6.9 + AR, STAGE, sides=STONE)
    for k in range(3):
        kit.box(-4.0, FLOOR - 0.5, sf - 0.45 * (k + 1), 4.0, FLOOR + 1.4 - 0.45 * (k + 1), sf - 0.45 * k, STONE)


def wing(sx):
    xa, xb = sx * BLOCK_X, sx * WING_X
    x0, x1 = min(xa, xb), max(xa, xb)
    z0, z1 = WING_FRONT, WING_BACK
    kit.box(x0, FLOOR - 1.0, z0, x1, FLOOR + 1.0, z1, STONE)  # stylobate
    n = 7
    for row, z in ((0, z0 + 0.7), (1, z1 - 0.7)):
        for k in range(n):
            x = xa + (xb - xa) * (k + 0.6) / (n + 0.2)
            column(x, z, FLOOR + 1.0, WING_COL, 0.36)
    # end pier
    kit.box(xb - sx * 1.7 if sx > 0 else xb, FLOOR + 1.0, z0, xb if sx > 0 else xb + 1.7, WING_ENT, z1, STONE)
    entablature(x0, x1, z0, z1, WING_ENT, WING_TOP)
    # coffered ceiling seen from the walk
    kit.flat([(x0, z0 + 0.4), (x1, z0 + 0.4), (x1, z1 - 0.4), (x0, z1 - 0.4)], WING_ENT - 0.02, SHADE, down=True)
    for x in np.arange(x0 + 1.0, x1 - 0.5, 1.6):
        kit.box(x, WING_ENT - 0.35, z0 + 0.4, x + 0.25, WING_ENT, z1 - 0.4, TRIM)
    kit.box(x0, WING_TOP, z0 + 0.3, x1, WING_TOP + 0.15, z1 - 0.3, STONE)
    balustrade(x0 + 0.2, x1 - 0.2, z0 + 0.25, WING_TOP)
    balustrade(x0 + 0.2, x1 - 0.2, z1 - 0.25, WING_TOP)
    xe = xb - sx * 0.6
    kit.box(xe - 0.6, WING_TOP, z0, xe + 0.6, WING_TOP + 1.25, z1, TRIM)  # end post


arch_block()
wing(-1)
wing(1)


def shade(P, N, mat):
    name = kit.w.gltf["materials"][mat]["name"]
    k = 0.72 + 0.28 * K.smooth(FLOOR - 1.0, FLOOR + 3.5, P[:, 1])
    k = np.where(N[:, 1] < -0.5, k * 0.72, k)
    inside = (np.abs(P[:, 0]) < AR + 0.05) & (P[:, 2] > FRONT + 0.5) & (P[:, 1] < ARCH_TOP)
    k = np.where(inside, k * (0.9 + 0.1 * K.smooth(FLOOR, ARCH_TOP, P[:, 1])), k)
    return np.stack([k, k * 0.99, k * 0.97], 1)


kit.shade = shade
lat, lon = K.to_latlon(OX, OZ)
kit.write("spreckels-temple-of-music.glb", "spreckels_temple_of_music", budget=150_000,
          extras={"heading": round(HEADING, 3), "lat": round(lat, 9), "lon": round(lon, 9), "record": RECORD})
print(f"[ggp] temple placement lat {lat:.9f} lon {lon:.9f} heading {HEADING:.2f} ground {G0:.2f} floor {FLOOR:.2f}")
