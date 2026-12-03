"""Sutro Tower -> public/models/sutro-tower-v2.glb. Run with Blender --background --python.

The real tower's shape, from published dimensions and photographs (Wikipedia, "Sutro Tower";
sutrotower.org "Antenna Diagrams" for the level heights; Wikimedia Commons photographs listed in
waterfront/golden-gate-set/SOURCES.md):

- three legs 45.7 m apart at the base, drawn in to 18.3 m at the waist (Level 4, 169.8 m) and out
  again to 30.5 m at the antenna platform (Level 6, 229 m): an hourglass, not a mast;
- each leg is an open square lattice column (two chords and a zigzag web in every face, seen in
  the Twin Peaks sunrise photograph). It is drawn as four panel planes with a lattice texture
  (alpha MASK, cutoff 0.12): open steelwork near, a solid banded column from a distance;
- three red plated platforms between the legs at Level 2 (56.7 m), Level 3 (116.4 m) and Level 4
  (169.8 m): a deep fascia girder on each side, a dark soffit truss that deepens to the middle,
  microwave drums on the fascia;
- pale tube X bracing in every face between the levels;
- the white lattice ring at Level 5 (200.3 m);
- the crown at Level 6: three red lattice box trusses, each along one side of the top triangle and
  carried about 14 m past both legs, so two truss ends make a V at every leg top;
- three antenna masts on the leg tops to 297.8 m: a lattice mast, then the thick banded antenna
  cylinder and a whip, with guy lines fanning to the truss ends;
- red and white aviation bands on the legs, measured on the photograph from Grandview Park
  against the level heights: red to 26 m, white to 52, red to 79, white to 113, red to 139,
  white to 163, red to 189, white to 218, red to the platform.

The centre and the leg bearings (270, 30, 150) are the recovered site's LiDAR values
(assets/imports/fog-city-landmarks/.../data/landmark-sites.json, site "sutro-tower"), and the
base records it replaces are drawn as the sim has them, as the recovered proxy did.

Nodes:
  sutro_tower      root (extras fcLandmark "sutro-tower", topM)
    tower          near: legs, platforms, bracing, ring, crown, masts, antennas, guy lines
    far_tower      far: the same silhouette in solid members, under 1,500 triangles
                   (waterfront/golden-gate-set switches to it past 1,600 m)
    base           leg footings, the replaced records, the transmitter building's bands and dishes
    beacons        red aviation lights (light_status; nightLight)

Frame: origin on the ground at the centre of the base triangle; heading 0, so Blender +Y is
north and +X east. No text, no logos. The three lattice textures are drawn here (numpy) and
packed into the GLB.
"""

import math
from pathlib import Path
import subprocess
import sys
import tempfile

import bpy
import numpy as np

ROOT = Path(__file__).resolve().parents[3]
HISTORICAL = ROOT / "assets/imports/fog-city-landmarks/source/assets/blender"
sys.path.insert(0, str(HISTORICAL / "lib"))

import fc  # noqa: E402
import landmark_kit as LK  # noqa: E402

BUDGET = 8_000
S = LK.site("sutro-tower")

LEG_BEARINGS = (270.0, 30.0, 150.0)
R_BASE = 45.7 / math.sqrt(3)  # 26.4 m circumradius
R_WAIST = 18.3 / math.sqrt(3)  # 10.6 m
R_TOP = 30.5 / math.sqrt(3)  # 17.6 m
Z_L2 = 56.7  # the three plated platforms
Z_L3 = 116.4
Z_WAIST = 169.8  # Level 4
Z_L5 = 200.3  # white lattice ring
Z_PLAT = 229.0  # Level 6: the crown trusses and the mast feet
Z_TIP = 297.8
OVERHANG = 14.0  # each crown truss past the leg, metres
FOOT_TOP = 2.5
TILE_M = 7.2  # one lattice tile: two 3.6 m bays (a zig and a zag)
# Aviation bands on the legs: (top of band, red?)
BANDS = [(26.0, True), (52.0, False), (79.0, True), (113.0, False), (139.0, True), (163.0, False),
         (189.0, True), (218.0, False), (Z_PLAT, True)]
RED, WHITE, GREY = "#b9452f", "#ebe7dc", "#a9adaf"


def radius(z: float) -> float:
    if z <= Z_WAIST:
        return LK.lerp(R_BASE, R_WAIST, z / Z_WAIST)
    return LK.lerp(R_WAIST, R_TOP, (z - Z_WAIST) / (Z_PLAT - Z_WAIST))


def axes(i: int):
    dx, dy = LK.bearing_dir(LEG_BEARINGS[i])
    return (dx, dy), (-dy, dx)


def leg_point(i: int, z: float) -> tuple[float, float, float]:
    (dx, dy), _ = axes(i)
    r = radius(z)
    return (dx * r, dy * r, z)


def leg_width(z: float) -> float:
    """Face width of the square lattice leg (about 3.6 m in the photographs; a little bolder here)."""
    return LK.lerp(4.8, 3.2, z / Z_PLAT)


def square(c, w: float, rad, tan):
    h = w / 2
    return [(c[0] + (rad[0] * a + tan[0] * b) * h, c[1] + (rad[1] * a + tan[1] * b) * h) for a, b in ((1, 1), (-1, 1), (-1, -1), (1, -1))]


def lerp3(a, b, t):
    return tuple(LK.lerp(a[c], b[c], t) for c in range(3))


def lattice_png(path: str, color: str, w: int = 128, h: int = 256) -> str:
    """One lattice tile, two bays tall: chords at both edges, a rung at each bay line and one
    diagonal a bay, zig then zag. The paint colour fills the whole tile so no mip level darkens."""
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    x += 0.5
    y += 0.5
    chord = np.minimum(x, w - x) - 0.115 * w  # < 0 on a chord
    bay = h / 2
    rung = np.abs(((y + bay / 2) % bay) - bay / 2) - 0.05 * bay
    x0, x1 = 0.115 * w, 0.885 * w
    d = []
    for k, (ax, bx) in enumerate(((x0, x1), (x1, x0))):
        ay, by = k * bay, (k + 1) * bay
        ux, uy = bx - ax, by - ay
        n = math.hypot(ux, uy)
        d.append(np.where((y >= ay) & (y < by), np.abs((x - ax) * uy - (y - ay) * ux) / n, 1e3))
    diag = np.minimum(d[0], d[1]) - 0.062 * w
    dist = np.minimum(np.minimum(chord, rung), diag)
    alpha = np.clip(0.5 - dist, 0.0, 1.0)
    # a little weather: darker toward the member edges, never to the transparent texels
    shade = 0.9 + 0.1 * np.clip(-dist / (0.05 * w), 0.0, 1.0)
    r, g, b = (int(color[i:i + 2], 16) / 255.0 for i in (1, 3, 5))
    rgba = np.stack([r * shade, g * shade, b * shade, alpha], axis=-1).astype(np.float32)
    img = bpy.data.images.new(Path(path).stem, w, h, alpha=True)
    img.pixels.foreach_set(rgba[::-1].ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    return path


def panel(mb, a0, a1, b1, b0, mat, out, v0: float, v1: float) -> None:
    """A lattice panel a0-a1 (one chord) to b0-b1 (the other), v along the chords."""
    mb.poly_n([a0, b0, b1, a1], mat, out, uv=[(0.0, v0), (1.0, v0), (1.0, v1), (0.0, v1)])


def box_truss(mb, p0, p1, depth: float, width: float, mat, caps: bool = True) -> None:
    """A lattice box truss from p0 to p1 (centre line): four lattice faces and lattice ends."""
    ax = (p1[0] - p0[0], p1[1] - p0[1])
    L = math.hypot(*ax)
    t = (ax[0] / L, ax[1] / L)
    n = (-t[1] * width / 2, t[0] * width / 2)
    hz = depth / 2
    v1 = L / TILE_M
    c = lambda p, s, z: (p[0] + n[0] * s, p[1] + n[1] * s, p[2] + z)  # noqa: E731
    for s in (-1, 1):
        panel(mb, c(p0, s, -hz), c(p1, s, -hz), c(p1, s, hz), c(p0, s, hz), mat, (n[0] * s, n[1] * s, 0), 0.0, v1)
    for z in (-hz, hz):
        panel(mb, c(p0, -1, z), c(p1, -1, z), c(p1, 1, z), c(p0, 1, z), mat, (0, 0, z), 0.0, v1)
    if caps:
        for p, sgn in ((p0, -1), (p1, 1)):
            mb.poly_n([c(p, -1, -hz), c(p, 1, -hz), c(p, 1, hz), c(p, -1, hz)], mat, (t[0] * sgn, t[1] * sgn, 0),
                      uv=[(0.0, 0.0), (1.0, 0.0), (1.0, 0.5), (0.0, 0.5)])


def drum(mb, c, n, r: float, depth: float, mat, back) -> None:
    """A microwave drum on a short mount: axis along n (plan), centre c on the fascia face."""
    p0 = (c[0] + n[0] * 0.25, c[1] + n[1] * 0.25, c[2])
    p1 = (c[0] + n[0] * (0.25 + depth), c[1] + n[1] * (0.25 + depth), c[2])
    mb.cyl_between(p0, p1, r, 8, mat, smooth=True)
    LK.strut(mb, c, p0, 0.5, back)


def build() -> None:
    fc.reset()
    tex = tempfile.mkdtemp(prefix="sutro-lattice-")
    lat = {
        True: fc.material("lattice_aviation_red", RED, 0.6, image=lattice_png(f"{tex}/lattice_red.png", RED), alpha_clip=0.12, double_sided=True),
        False: fc.material("lattice_aviation_white", WHITE, 0.55, image=lattice_png(f"{tex}/lattice_white.png", WHITE), alpha_clip=0.12, double_sided=True),
    }
    lat_grey = fc.material("lattice_galvanised", GREY, 0.5, 0.4, image=lattice_png(f"{tex}/lattice_grey.png", GREY), alpha_clip=0.12, double_sided=True)
    red = fc.material("paint_aviation_red", RED, 0.55)
    white = fc.material("paint_aviation_white", WHITE, 0.5)
    brace = fc.material("brace_tube", "#d6d4cc", 0.5, 0.2)
    soffit = fc.material("soffit_dark", "#34373b", 0.8, 0.3)
    deck = fc.material("deck_grey", "#6f7378", 0.7, 0.3)
    drum_m = fc.material("antenna_drum", "#e2e0d8", 0.45)
    panel_m = fc.material("antenna_panel", "#c9ccce", 0.5, 0.2)
    cable = fc.material("guy_line", "#55585b", 0.6, 0.6)
    concrete = fc.material("concrete", "#b7b3aa", 0.85)
    stucco = fc.material("stucco_equipment", "#cbbfa6", 0.8)
    band_m = fc.material("stucco_band", "#e8e1cf", 0.75)
    glass = fc.material("glass_dark", "#2f3a42", 0.25, 0.1)
    roof = fc.material("roof_dark", "#55585c", 0.8)
    beacon = fc.material("light_status", "#5a1010", 0.4, emission="#ff2a18", strength=1.0)

    root = fc.empty("sutro_tower")
    root["fcLandmark"] = "sutro-tower"
    root["topM"] = Z_TIP
    root["farTierM"] = 1600.0

    tw = fc.MeshBuilder()
    far = fc.MeshBuilder()

    # ---- legs: square lattice columns, one panel set per aviation band, each foot on its footing
    for i in range(3):
        rad, tan = axes(i)
        fx, fy, _ = leg_point(i, 0.0)
        z0 = LK.ground(S, fx, fy) + FOOT_TOP
        for z1, is_red in BANDS:
            c0, c1 = leg_point(i, max(z0, 0.0)), leg_point(i, z1)
            q0, q1 = square(c0, leg_width(z0), rad, tan), square(c1, leg_width(z1), rad, tan)
            for k in range(4):
                j = (k + 1) % 4
                out = ((q0[k][0] + q0[j][0]) / 2 - c0[0], (q0[k][1] + q0[j][1]) / 2 - c0[1], 0.0)
                panel(tw, (*q0[k], z0), (*q1[k], z1), (*q1[j], z1), (*q0[j], z0), lat[is_red], out, z0 / TILE_M, z1 / TILE_M)
            LK.strut(far, (c0[0], c0[1], z0), c1, leg_width((z0 + z1) / 2), red if is_red else white)
            z0 = z1
        # leg-side antenna outriggers: a short arm and a whip, as the photographs show all the way up
        for z, reach in ((40.0, 3.4), (96.0, 3.0), (131.0, 3.2), (151.0, 2.8), (181.0, 2.6), (211.0, 2.6)):
            c = leg_point(i, z)
            for sgn in (-1, 1):
                tip = (c[0] + tan[0] * sgn * (leg_width(z) / 2 + reach), c[1] + tan[1] * sgn * (leg_width(z) / 2 + reach), z)
                LK.strut(tw, c, tip, 0.22, brace)
                LK.strut(tw, (tip[0], tip[1], z - 1.6), (tip[0], tip[1], z + 2.4), 0.3, panel_m)

    # ---- the three plated platforms: fascia girders outside the legs, a deck, a dark soffit truss
    # that deepens to the middle, microwave drums on the fascia, a rail
    for z, up, down, sag, drums in ((Z_L2, 1.4, 5.4, 4.6, 6), (Z_L3, 1.3, 5.2, 4.0, 4), (Z_WAIST, 1.2, 4.8, 3.0, 3)):
        zc, depth = z + (up - down) / 2, up + down
        for i in range(3):
            j = (i + 1) % 3
            a, b = leg_point(i, z), leg_point(j, z)
            mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            m = math.hypot(*mid)
            n = (mid[0] / m, mid[1] / m)  # outward from the tower's centre
            off = leg_width(z) / 2 - 0.5
            A = (a[0] + n[0] * off, a[1] + n[1] * off, zc)
            B = (b[0] + n[0] * off, b[1] + n[1] * off, zc)
            LK.strut(tw, A, B, 1.0, red, d=depth)
            LK.strut(far, A, B, 1.0, red, d=depth)
            LK.strut(tw, (A[0], A[1], z + up + 1.1), (B[0], B[1], z + up + 1.1), 0.16, brace)
            span = math.dist(A[:2], B[:2])
            for k in range(drums):
                t = (k + 0.9) / (drums + 0.8) if drums > 1 else 0.5
                r = (1.5, 1.05, 1.7, 1.2, 0.9)[(k + 2 * i) % 5]
                p = lerp3(A, B, t)
                drum(tw, (p[0] + n[0] * 0.5, p[1] + n[1] * 0.5, zc + (0.7, -0.8, 0.2)[k % 3]), n, r, 0.8, drum_m, deck)
            # whips and small panels standing on the fascia top
            for t, hgt in ((0.18, 4.5), (0.5, 6.5), (0.8, 3.5)):
                p = lerp3(A, B, t)
                LK.strut(tw, (p[0], p[1], z + up), (p[0], p[1], z + up + hgt * (span / 30 + 0.4)), 0.2, panel_m)
        tri = [leg_point(i, z + 0.2) for i in range(3)]
        tw.poly_n(tri, deck, (0, 0, 1))
        low = [leg_point(i, z - down) for i in range(3)]
        apex = (0.0, 0.0, z - down - sag)
        for i in range(3):
            tw.poly_n([low[i], low[(i + 1) % 3], apex], soffit, (0, 0, -1))
            far.poly_n([low[i], low[(i + 1) % 3], apex], soffit, (0, 0, -1))

    # ---- pale tube X bracing in every face between the levels
    spans = [(8.0, Z_L2 - 5.4, 0.62), (Z_L2 + 1.4, Z_L3 - 5.2, 0.6), (Z_L3 + 1.3, Z_WAIST - 4.8, 0.55),
             (Z_WAIST + 1.2, Z_L5 - 2.3, 0.36), (Z_L5 + 2.3, Z_PLAT - 2.1, 0.32)]
    for i in range(3):
        j = (i + 1) % 3
        for k, (z0, z1, w) in enumerate(spans):
            a0, a1, b0, b1 = leg_point(i, z0), leg_point(i, z1), leg_point(j, z0), leg_point(j, z1)
            if k == 0:
                gz = max(LK.ground(S, a0[0], a0[1]), LK.ground(S, b0[0], b0[1])) + 8.0
                a0, b0 = leg_point(i, gz), leg_point(j, gz)
                LK.strut(tw, a0, b0, 0.6, brace)  # the tie above the footings
            LK.strut(tw, a0, b1, w, brace)
            LK.strut(tw, b0, a1, w, brace)

    # ---- Level 5: the white lattice ring, with white panel antennas hung on it
    for i in range(3):
        j = (i + 1) % 3
        a, b = leg_point(i, Z_L5), leg_point(j, Z_L5)
        box_truss(tw, a, b, 4.6, 2.4, lat[False], caps=False)
        LK.strut(far, a, b, 1.6, white, d=4.6)
        mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        m = math.hypot(*mid)
        n = (mid[0] / m, mid[1] / m)
        for t in (0.2, 0.42, 0.63, 0.84):
            p = lerp3(a, b, t)
            LK.strut(tw, (p[0] + n[0] * 1.7, p[1] + n[1] * 1.7, Z_L5 - 3.2), (p[0] + n[0] * 1.7, p[1] + n[1] * 1.7, Z_L5 + 2.6), 0.7, white, d=0.3)

    # ---- Level 6, the crown: a red lattice box truss along each side of the top triangle, carried
    # OVERHANG past both legs
    ends = {i: [] for i in range(3)}
    for i in range(3):
        j = (i + 1) % 3
        a, b = leg_point(i, Z_PLAT), leg_point(j, Z_PLAT)
        L = math.dist(a[:2], b[:2])
        t = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
        p0 = (a[0] - t[0] * OVERHANG, a[1] - t[1] * OVERHANG, Z_PLAT)
        p1 = (b[0] + t[0] * OVERHANG, b[1] + t[1] * OVERHANG, Z_PLAT)
        box_truss(tw, p0, p1, 4.4, 3.2, lat[True])
        LK.strut(far, p0, p1, 3.2, red, d=4.4)
        for z in (Z_PLAT - 2.2, Z_PLAT + 2.2):  # solid chords keep the silhouette crisp
            for s in (-1.5, 1.5):
                o = (-t[1] * s, t[0] * s)
                LK.strut(tw, (p0[0] + o[0], p0[1] + o[1], z), (p1[0] + o[0], p1[1] + o[1], z), 0.42, red)
        ends[i].append(p0)
        ends[j].append(p1)
    # (the crown is open steelwork: no deck plate between the trusses)

    # ---- masts on the leg tops: a lattice mast with panel antennas, the thick banded antenna
    # cylinder, a whip, and guy lines fanning to the crown's truss ends
    mast_bands = [(Z_PLAT + 2.2, 243.0, True), (243.0, 258.0, False), (258.0, 272.0, True)]
    cyl_bands = [(272.0, 278.5, red), (278.5, 285.0, white), (285.0, 291.5, red)]
    for i in range(3):
        rad, tan = axes(i)
        x, y, _ = leg_point(i, Z_PLAT)
        mw = lambda z: LK.lerp(2.9, 2.0, (z - Z_PLAT) / (272.0 - Z_PLAT))  # noqa: E731
        for z0, z1, is_red in mast_bands:
            q0, q1 = square((x, y), mw(z0), rad, tan), square((x, y), mw(z1), rad, tan)
            for k in range(4):
                j = (k + 1) % 4
                out = ((q0[k][0] + q0[j][0]) / 2 - x, (q0[k][1] + q0[j][1]) / 2 - y, 0.0)
                panel(tw, (*q0[k], z0), (*q1[k], z1), (*q1[j], z1), (*q0[j], z0), lat[is_red] if is_red else lat_grey, out, z0 / TILE_M, z1 / TILE_M)
            LK.strut(far, (x, y, z0), (x, y, z1), (mw(z0) + mw(z1)) / 2, red if is_red else white)
        tw.push(fc.Matrix.Translation((x, y, 0)))
        for z0, z1, m in cyl_bands:
            tw.cylinder(1.05, z0, z1, 8, m, smooth=True, caps=(z1 == 291.5))
        tw.cylinder(0.9, 270.8, 272.0, 8, deck, smooth=True)
        tw.pop()
        LK.strut(far, (x, y, 272.0), (x, y, 291.5), 1.9, red)
        LK.strut(tw, (x, y, 291.5), (x, y, Z_TIP), 0.34, red)
        LK.strut(far, (x, y, 291.5), (x, y, Z_TIP), 0.5, red)
        # panel antenna stacks on the mast faces
        for k, zc in enumerate((238.0, 248.0, 262.0)):
            for s in ((1, 0), (-1, 0), (0, 1), (0, -1))[k % 2::2]:
                o = ((rad[0] * s[0] + tan[0] * s[1]) * (mw(zc) / 2 + 0.35), (rad[1] * s[0] + tan[1] * s[1]) * (mw(zc) / 2 + 0.35))
                LK.strut(tw, (x + o[0], y + o[1], zc - 3.4), (x + o[0], y + o[1], zc + 3.4), 0.9, panel_m, d=0.35, up=(o[0], o[1], 0.0))
        for e in ends[i]:
            LK.strut(tw, (x, y, 287.0), (e[0], e[1], Z_PLAT + 2.2), 0.2, cable)
            LK.strut(tw, (x, y, 268.0), (e[0], e[1], Z_PLAT + 2.2), 0.2, cable)
        for j in ((i + 1) % 3, (i + 2) % 3):  # to the middle of the two trusses that meet here
            o = leg_point(j, Z_PLAT)
            LK.strut(tw, (x, y, 280.0), ((x + o[0]) / 2, (y + o[1]) / 2, Z_PLAT + 2.2), 0.2, cable)

    tw.build("tower", parent=root, sharp_angle=30)
    far.build("far_tower", parent=root, sharp_angle=30)

    # ---- beacons: mast tips, crown truss ends, the platforms, the white bands of each leg
    bc = fc.MeshBuilder()
    for i in range(3):
        rad, _ = axes(i)
        x, y, _ = leg_point(i, Z_PLAT)
        bc.sphere((x, y, Z_TIP - 0.2), 1.1, 8, 4, beacon, smooth=True)
        for e in ends[i]:
            bc.sphere((e[0], e[1], Z_PLAT + 3.0), 0.9, 8, 4, beacon, smooth=True)
        for z in (Z_WAIST + 2.4, Z_L3 + 2.4, Z_L2 + 2.4, 96.0):
            c = leg_point(i, z)
            o = leg_width(z) / 2 + 0.6
            bc.sphere((c[0] + rad[0] * o, c[1] + rad[1] * o, z), 0.6, 8, 4, beacon, smooth=True)
    ob = bc.build("beacons", parent=root)
    ob["nightLight"] = True

    # ---- base: a concrete footing under each leg, the replaced records as the sim has them, and
    # the transmitter building dressed with a pale band, a window ribbon and roof dishes
    bs = fc.MeshBuilder()
    for i in range(3):
        fx, fy, _ = leg_point(i, 0.0)
        g = LK.ground(S, fx, fy)
        rot = math.radians(90 - LEG_BEARINGS[i])
        LK.box_on(bs, fx, fy, g - 2.5, g + FOOT_TOP, 8.0, 8.0, rot, concrete, skip=("-z",))
    hall = None
    for rec in S["records"]:
        if rec["heightSource"] == "override":
            LK.extrude_record(bs, rec, concrete)
        else:
            LK.extrude_record(bs, rec, stucco, top_mat=roof)
            if hall is None or rec["topY"] > hall["topY"]:
                hall = rec
    if hall is not None:
        ring, top = LK.ring_bl(hall), hall["topY"]
        cx, cy = sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)
        for k in range(len(ring)):
            a, b = ring[k], ring[(k + 1) % len(ring)]
            L = math.dist(a, b)
            if L < 5.0:
                continue
            n = ((b[1] - a[1]) / L, -(b[0] - a[0]) / L)
            if (a[0] + b[0] - 2 * cx) * n[0] + (a[1] + b[1] - 2 * cy) * n[1] < 0:
                n = (-n[0], -n[1])
            for z0, z1, m, e in ((top - 3.0, top - 0.9, band_m, 0.09), (top - 6.2, top - 4.4, glass, 0.06)):
                p = lambda q, z: (q[0] + n[0] * e, q[1] + n[1] * e, z)  # noqa: E731
                a1, b1 = lerp3((*a, 0), (*b, 0), 0.04), lerp3((*a, 0), (*b, 0), 0.96)
                bs.poly_n([p(a1, z0), p(b1, z0), p(b1, z1), p(a1, z1)], m, (n[0], n[1], 0))
        for k, (ox, oy, r) in enumerate(((-9.0, 6.0, 1.8), (4.0, -8.0, 1.4), (11.0, 9.0, 1.6), (-3.0, -15.0, 1.2))):
            px, py = cx + ox, cy + oy
            LK.strut(bs, (px, py, top), (px, py, top + 2.0), 0.3, deck)
            tilt = math.radians(60 * k + 20)
            d = (math.cos(tilt), math.sin(tilt))
            bs.cyl_between((px, py, top + 2.0), (px + d[0] * 0.7, py + d[1] * 0.7, top + 2.5), r, 8, drum_m, smooth=True)
        bs.box(cx - 5.0, cy - 3.0, top, cx + 1.0, cy + 2.0, top + 2.2, stucco)
    bs.build("base", parent=root, sharp_angle=40)

    raw = fc.export_glb("sutro-tower-v2.glb", BUDGET, out_dir=tex)
    output = ROOT / "public/models/sutro-tower-v2.glb"
    subprocess.run(["node", str(ROOT / "assets/blender/tools/pack-glb.mjs"), raw, str(output)], check=True)


if __name__ == "__main__":
    build()
