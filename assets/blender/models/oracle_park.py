"""Oracle Park (24 Willie Mays Plaza, home of the San Francisco Giants) -> public/models/oracle-park.glb
and its far tier public/models/oracle-park_far.glb.

Run in headless Blender (its Python has numpy) or any Python with numpy:
    blender -b --factory-startup -noaudio --python-exit-code 1 --python assets/blender/models/oracle_park.py
Inputs (both written by tools in assets/blender/tools/, run them first after a change):
    assets/blender/data/oracle-park-site.json    oracle_park_site.mjs   (the code-built ballpark's plan and levels)
    public/textures/oracle-park/atlas.webp       oracle_park_atlas.py   (lettering, marks, flags; cells in
                                                                         assets/blender/data/oracle-park-atlas.json)

The ballpark itself (field, seating bowl, brick halls, clock towers, cove arcade, light towers, scoreboard
body, bottle frame and glove, Portwalk) is drawn in code by waterfront/ballpark/. This model adds what makes
the place Oracle Park, built to photographs (sources in the asset-pass SOURCES.md):
- the bronze statue of Willie Mays on the granite block in Willie Mays Plaza, with its plaque;
- the "HOME OF THE SAN FRANCISCO GIANTS" band on the gate marquee, under the ORACLE PARK letters;
- the roof sign over the north-east wall: ORACLE PARK letters on a steel frame, facing The Embarcadero;
- ORACLE PARK above the clock on all four faces of both clock towers;
- the green GIANTS banners and black SF banners on the King Street and Third Street piers;
- the white Coca-Cola script on the red label of the left-field bottle (both sides);
- on the scoreboard: the clock, the arc of ORACLE PARK letters over it and the flags;
- a row of flags on the arcade roof over McCovey Cove;
- kayaks and paddleboards waiting in McCovey Cove off the right-field wall;
- strings of lights round the trunks of the 24 plaza palms (shown at night only).

The far tier is the whole park in under 3,000 triangles: field (drawn texture), bowl, brick halls, towers,
arcade, scoreboard, light towers, bottle and glove, plaza and Portwalk. waterfront/oracle-park/ shows it in
place of the code-built ballpark and this model from far away.

Frame: glTF metres, +y up. The landmark is placed at home plate with heading 0, so model +x is east and
+z is south; model y 0 is the ground at home plate. The root extras give the field level in model
coordinates ("fieldY"): the layer lines it up with the drawn field.
"""
import contextlib
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "lib"))
import ggp_kit as K  # noqa: E402

DATA = os.path.join(K.REPO, "assets", "blender", "data")
with open(os.path.join(DATA, "oracle-park-site.json")) as f:
    SITE = json.load(f)
with open(os.path.join(DATA, "oracle-park-atlas.json")) as f:
    ATLAS = json.load(f)
ATLAS_FILE = os.path.join(K.REPO, "public", "textures", "oracle-park", "atlas.webp")

HX, HZ = SITE["home"]
Y0 = SITE["y0"]            # field level, world
G0 = SITE["groundHome"]    # ground at home plate, world: the landmark's y
FY = Y0 - G0               # field level, model
FP = SITE["footprint"]
FPG = SITE["footprintGround"]
SHELL = SITE["shell"]
HALL_TOP = Y0 + SHELL["hallTop"]
RNG = np.random.default_rng(2000)


def V(x, y, z):
    """World position (metres, y absolute) -> model."""
    return np.array([x - HX, y - G0, z - HZ], dtype=np.float64)


def unit2(dx, dz):
    l = math.hypot(dx, dz) or 1.0
    return dx / l, dz / l


def frame(x, y, z, n):
    """Local frame at a world point for a face looking along n = (nx, nz): +x to the viewer's right,
    +y up, +z toward the viewer."""
    nx, nz = n
    m = np.eye(4)
    m[:3, 0] = (nz, 0.0, -nx)
    m[:3, 1] = (0.0, 1.0, 0.0)
    m[:3, 2] = (nx, 0.0, nz)
    m[:3, 3] = V(x, y, z)
    return m


# ------------------------------------------------------------------ WebP embedding

CWEBP = shutil.which("cwebp")
TMP = tempfile.mkdtemp(prefix="oracle-park-tex-")


def _embed_webp(k, data, name):
    g = k.w.gltf
    images = g.setdefault("images", [])
    images.append({"name": name, "bufferView": k.w._view(data, None), "mimeType": "image/webp"})
    textures = g.setdefault("textures", [])
    textures.append({"sampler": 0, "extensions": {"EXT_texture_webp": {"source": len(images) - 1}}})
    for key in ("extensionsUsed", "extensionsRequired"):
        if "EXT_texture_webp" not in g.setdefault(key, []):
            g[key].append("EXT_texture_webp")
    return len(textures) - 1


def tex(k, arr, name, quality=90):
    """Embed an image drawn here (uint8 HxWx3/4): WebP through cwebp when present, else PNG."""
    arr = np.ascontiguousarray(np.clip(arr, 0, 255).astype(np.uint8))
    if CWEBP is None:
        return k.texture(arr, name)
    src = os.path.join(TMP, "t.png")
    dst = os.path.join(TMP, "t.webp")
    with open(src, "wb") as fh:
        fh.write(K.png(arr))
    cmd = [CWEBP, "-quiet", "-mt", "-m", "6", "-q", str(quality)]
    if arr.ndim == 3 and arr.shape[2] == 4:
        cmd += ["-alpha_q", "100", "-exact"]
    subprocess.run(cmd + [src, "-o", dst], check=True)
    with open(dst, "rb") as fh:
        return _embed_webp(k, fh.read(), name)


def tex_file(k, path, name):
    with open(path, "rb") as fh:
        return _embed_webp(k, fh.read(), name)


AW, AH = ATLAS["size"]


def cell(name, inset=1.5):
    """Atlas cell as (u0, v_top, u1, v_bottom)."""
    x, y, w, h = ATLAS["cells"][name]
    return (x + inset) / AW, (y + inset) / AH, (x + w - inset) / AW, (y + h - inset) / AH


def aspect(name):
    _, _, w, h = ATLAS["cells"][name]
    return w / h


class Paint:
    """Vertex colour by part: `with paint(mat, rgb):` colours everything added to that material inside."""

    def __init__(self, kit, shaded=()):
        self.kit = kit
        self.ranges = {}
        self.shaded = set(shaded)

    @contextlib.contextmanager
    def __call__(self, mat, rgb):
        b = self.kit._batch(mat)
        start = b.count
        yield
        self.ranges.setdefault(mat, []).append((start, b.count, K.lin(rgb)))

    def shade(self, P, N, mat):
        col = np.ones((len(P), 3))
        for s, e, c in self.ranges.get(mat, []):
            col[s:e] = c
        if mat in self.shaded:
            # soft form shading for the bronze: undersides darker, tops catch the sky
            k = 0.74 + 0.26 * np.clip(N[:, 1] * 0.6 + 0.5, 0, 1)
            col = col * k[:, None]
        return col


# ================================================================== the near model

kit = K.Kit()
ATLAS_TEX = tex_file(kit, ATLAS_FILE, "oracle-park-atlas")


def string_lights(size=64, seed=5):
    """A palm trunk wrapped in light strings, 0.6 m tile: dark wrap with warm bulbs (base), bulbs on black (glow)."""
    r = np.random.default_rng(seed)
    v, u = np.mgrid[0:size, 0:size]
    glow = np.zeros((size, size))
    for row in range(8):
        for colm in range(8):
            cx = (colm + 0.5 + (0.5 if row % 2 else 0.0) + 0.18 * r.standard_normal()) * size / 8
            cy = (row + 0.5 + 0.18 * r.standard_normal()) * size / 8
            dx = np.minimum(np.abs(u + 0.5 - cx), size - np.abs(u + 0.5 - cx))
            dy = np.minimum(np.abs(v + 0.5 - cy), size - np.abs(v + 0.5 - cy))
            glow = np.maximum(glow, np.exp(-(dx * dx + dy * dy) / (2 * 1.25 ** 2)))
    base = np.array([44, 34, 26])[None, None, :] * (1 - glow[..., None]) + np.array([255, 222, 170])[None, None, :] * glow[..., None]
    emis = np.array([255, 236, 200])[None, None, :] * np.clip(glow * 1.25, 0, 1)[..., None]
    return base, emis


_b, _e = string_lights()
PAINT = kit.material("oracle_park_paint", rough=0.62)
BRONZE = kit.material("oracle_park_bronze", rough=0.58, metal=0.42)
GRAPHICS = kit.material("oracle_park_graphics", base=ATLAS_TEX, rough=0.72, cutoff=0.5)
LETTERS = kit.material("light_tower_outline", base=ATLAS_TEX, rough=0.5, emissive=(1.0, 1.0, 1.0), emissive_tex=ATLAS_TEX, cutoff=0.5)
CLOCK = kit.material("light_clock_face", base=ATLAS_TEX, rough=0.5, emissive=(1.0, 1.0, 1.0), emissive_tex=ATLAS_TEX, cutoff=0.5)
STRINGS = kit.material("light_bridge_lamp", base=tex(kit, _b, "oracle-park-string-lights"), rough=0.8,
                       emissive=(1.0, 0.66, 0.34), emissive_tex=tex(kit, _e, "oracle-park-string-lights-glow"), tile=(0.6, 0.6))
kit.node_extras["light_bridge_lamp"] = {"nightLight": True}
paint = Paint(kit, shaded=(BRONZE,))
kit.shade = paint.shade

STEEL = (34, 46, 44)        # the park's dark green-black steel
POLE = (226, 226, 220)


def card(k, x0, y0, x1, y1, z, mat, uv, back=False):
    """A lettered rectangle in the local frame, facing +z (or -z with the picture the right way round)."""
    u0, vt, u1, vb = uv
    if back:
        k.poly([(x1, y0, z), (x0, y0, z), (x0, y1, z), (x1, y1, z)], mat, uv=[(u0, vb), (u1, vb), (u1, vt), (u0, vt)])
    else:
        k.poly([(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)], mat, uv=[(u0, vb), (u1, vb), (u1, vt), (u0, vt)])


def bar(k, p0, p1, r, mat, seg=5):
    k.tube(p0, p1, r, r, seg, mat, cap=True)


# ------------------------------------------------------------------ Willie Mays statue

def sweep(k, path, radii, mat, seg=12):
    """A round limb along a bent path: rings square to the path (parallel transport), smooth shaded."""
    P = np.asarray(path, dtype=np.float64)
    n = len(P)
    T = np.zeros_like(P)
    T[0], T[-1] = P[1] - P[0], P[-1] - P[-2]
    T[1:-1] = P[2:] - P[:-2]
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    u = np.cross(T[0], (0.0, 0.0, 1.0) if abs(T[0][2]) < 0.9 else (1.0, 0.0, 0.0))
    u /= np.linalg.norm(u)
    a = np.linspace(0, 2 * math.pi, seg + 1)
    G = np.zeros((seg + 1, n, 3))
    for j in range(n):
        u = u - T[j] * np.dot(u, T[j])
        u /= np.linalg.norm(u)
        v = np.cross(T[j], u)
        G[:, j] = P[j] + radii[j] * (np.cos(a)[:, None] * u + np.sin(a)[:, None] * v)
    k.grid(G, mat, smooth=True, closed_u=True)


def bent(a, b, c):
    """Nine points along a two-bone limb a-b-c with a rounded joint at b (give sweep() nine radii)."""
    a, b, c = (np.asarray(p, dtype=np.float64) for p in (a, b, c))
    lerp = lambda p, q, t: p + (q - p) * t
    return [a, lerp(a, b, 0.35), lerp(a, b, 0.7), lerp(a, b, 0.9), b * 0.6 + (lerp(a, b, 0.9) + lerp(b, c, 0.1)) * 0.2,
            lerp(b, c, 0.1), lerp(b, c, 0.3), lerp(b, c, 0.65), c]


def loft(k, rings, mat, seg=16):
    """Stacked elliptical rings (cx, cy, cz, rx, rz, yaw in degrees), bottom to top: a trunk that leans and turns."""
    a = np.linspace(0, 2 * math.pi, seg + 1)
    G = np.zeros((seg + 1, len(rings), 3))
    for j, (cx, cy, cz, rx, rz, yaw) in enumerate(rings):
        c_, s_ = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
        x, z = rx * np.cos(a), -rz * np.sin(a)
        G[:, j] = np.stack([cx + c_ * x + s_ * z, np.full_like(a, cy), cz - s_ * x + c_ * z], 1)
    k.grid(G, mat, smooth=True, closed_u=True)


LEG = [0.132, 0.134, 0.122, 0.110, 0.110, 0.108, 0.100, 0.066, 0.054]   # flannel trousers bloused below the knee, stocking
ARM = [0.074, 0.072, 0.064, 0.060, 0.060, 0.058, 0.054, 0.047, 0.043]


def figure(k, mat, bat=True):
    """A ballplayer in his follow-through, 1.83 m at scale 1, facing -z: the weight on the bent front (left)
    leg, the rear leg trailing with its heel up, the trunk leaning into the first step and turned open, the
    head up after the ball, the right arm across the chest and the bat trailing low behind in the left hand."""
    hipL, kneeL, ankL = (-0.105, 0.96, -0.05), (-0.17, 0.50, -0.37), (-0.18, 0.09, -0.30)
    hipR, kneeR, ankR = (0.10, 0.97, 0.04), (0.14, 0.52, 0.30), (0.16, 0.21, 0.74)
    sweep(k, bent(hipL, kneeL, ankL), LEG, mat)
    sweep(k, bent(hipR, kneeR, ankR), LEG, mat)
    k.ellipsoid((-0.18, 0.055, -0.41), (0.062, 0.055, 0.17), 12, 6, mat)       # front shoe, flat on the base
    sweep(k, [(0.16, 0.21, 0.74), (0.16, 0.12, 0.70), (0.158, 0.04, 0.60)], [0.056, 0.062, 0.05], mat, seg=10)   # rear shoe on its toe
    k.ellipsoid((0.158, 0.045, 0.59), (0.058, 0.045, 0.085), 10, 5, mat)
    # trunk: hips, belt, the jersey loose over the ribs, shoulders, neck
    loft(k, [(0.0, 0.845, 0.0, 0.10, 0.09, 12), (0.0, 0.88, 0.0, 0.19, 0.145, 14), (0.0, 0.97, -0.01, 0.205, 0.155, 18), (0.0, 1.06, -0.04, 0.192, 0.145, 23),
             (0.0, 1.10, -0.055, 0.180, 0.138, 26), (0.0, 1.27, -0.12, 0.205, 0.150, 39), (0.0, 1.40, -0.17, 0.228, 0.156, 48),
             (0.0, 1.475, -0.20, 0.200, 0.130, 52), (0.0, 1.52, -0.215, 0.10, 0.09, 52), (0.0, 1.585, -0.235, 0.064, 0.064, 52)], mat)
    yaw = math.radians(52)
    shR = (0.225 * math.cos(yaw), 1.455, -0.20 - 0.225 * math.sin(yaw))
    shL = (-0.225 * math.cos(yaw), 1.455, -0.20 + 0.225 * math.sin(yaw))
    for sh in (shR, shL):
        k.ellipsoid(sh, (0.082, 0.078, 0.082), 12, 6, mat)
    # head: lifted, cap with a short peak
    head = (-0.01, 1.685, -0.262)
    k.ellipsoid(head, (0.094, 0.118, 0.106), 16, 9, mat)
    k.ellipsoid((head[0], head[1] + 0.05, head[2] + 0.012), (0.102, 0.084, 0.114), 16, 6, mat, y_cut=head[1] + 0.04)
    for dy, up in ((0.058, 1), (0.05, -1)):
        k.poly([(head[0] - 0.08, head[1] + dy, head[2] - 0.08), (head[0] + 0.08, head[1] + dy, head[2] - 0.08),
                (head[0] + 0.054, head[1] + dy + 0.03, head[2] - 0.21), (head[0] - 0.054, head[1] + dy + 0.03, head[2] - 0.21)], mat, face=(0, up, 0))
    # right arm: across the chest, forearm up, as the swing lets go
    elR, haR = (0.26, 1.20, -0.52), (0.04, 1.26, -0.72)
    sweep(k, bent(shR, elR, haR), ARM, mat, seg=10)
    k.ellipsoid(haR, (0.054, 0.060, 0.058), 10, 5, mat)
    # left arm: back and down, the hand closed on the handle
    elL, haL = (-0.31, 1.24, 0.20), (-0.43, 1.02, 0.44)
    sweep(k, bent(shL, elL, haL), ARM, mat, seg=10)
    k.ellipsoid(haL, (0.056, 0.060, 0.058), 10, 5, mat)
    if bat:
        d = np.array([-0.28, -0.50, 0.66])
        d /= np.linalg.norm(d)
        h = np.array(haL)
        sweep(k, [h - d * 0.09, h - d * 0.06, h + d * 0.28, h + d * 0.55, h + d * 0.70, h + d * 0.86, h + d * 0.875], [0.028, 0.019, 0.021, 0.032, 0.038, 0.037, 0.014], mat, seg=10)


def statue():
    pl = SITE["plinth"]
    g = SITE["ground"]["plinth"] + 0.07
    # the granite block (waterfront/ballpark/site.mjs) looks along f toward the gate; the figure faces the street
    h = math.atan2(247 - pl["x"], -(1912 - pl["z"]))
    fx, fz = math.sin(h), -math.cos(h)
    yaw = math.atan2(fx, fz)   # facing = (-fx, -fz) = (-sin yaw, -cos yaw)
    m = K.translate(*V(pl["x"], g + 1.35, pl["z"])) @ K.rot_y(yaw) @ K.scale(1.5)
    with kit.xf(m):
        with paint(BRONZE, (132, 104, 70)):
            # a low bronze base cast with the figure
            kit.prism([(-0.42, -0.58), (0.42, -0.58), (0.42, 0.72), (-0.42, 0.72)], -0.002, 0.035, BRONZE, top=BRONZE)
            with kit.xf(K.translate(0.0, 0.03, 0.0)):
                figure(kit, BRONZE)
    # the bronze tablet on the street face of the block
    with kit.xf(frame(pl["x"] - fx * 1.325, g, pl["z"] - fz * 1.325, (-fx, -fz))):
        card(kit, -0.52, 0.52, 0.52, 1.14, 0.0, GRAPHICS, cell("plaque"))


# ------------------------------------------------------------------ gate band

def gate_band():
    mq = SITE["marquee"]
    h = mq["heading"]
    fx, fz, rx, rz = math.sin(h), -math.cos(h), math.cos(h), math.sin(h)
    g = SITE["ground"]["marquee"] + 0.07

    def arc(t, lift, d):
        s = (t - 0.5) * mq["span"]
        return V(mq["x"] + rx * s + fx * d, g + mq["rise"] - 3.2 * (2 * t - 1) ** 2 + lift, mq["z"] + rz * s + fz * d)

    u0, vt, u1, vb = cell("band")
    n, lo, hi = 24, 0.03, 0.97
    for i in range(n):
        t0, t1 = lo + (hi - lo) * i / n, lo + (hi - lo) * (i + 1) / n
        ua, ub = u0 + (u1 - u0) * (1 - (t1 - lo) / (hi - lo)), u0 + (u1 - u0) * (1 - (t0 - lo) / (hi - lo))
        kit.poly([arc(t1, -0.97, 0.16), arc(t0, -0.97, 0.16), arc(t0, -0.03, 0.16), arc(t1, -0.03, 0.16)], LETTERS,
                 uv=[(ua, vb), (ub, vb), (ub, vt), (ua, vt)])


# ------------------------------------------------------------------ roof sign over the north-east wall

def roof_sign():
    a, b = FP[3], FP[4]
    L = math.hypot(b[0] - a[0], b[1] - a[1])
    tx, tz = (b[0] - a[0]) / L, (b[1] - a[1]) / L
    n = (-tz, tx)
    mx, mz = (a[0] + b[0]) / 2 - n[0] * 1.1, (a[1] + b[1]) / 2 - n[1] * 1.1
    wide = 36.0
    tall = wide / aspect("letters")
    band = wide / aspect("band")
    with kit.xf(frame(mx, HALL_TOP, mz, n)):
        card(kit, -wide / 2, 0.35, wide / 2, 0.35 + band, 0.0, LETTERS, cell("band"))
        y0 = 0.35 + band + 0.45
        card(kit, -wide / 2, y0, wide / 2, y0 + tall, 0.0, LETTERS, cell("letters"))
        top = y0 + tall + 0.35
        with paint(PAINT, STEEL):
            for i in range(10):
                x = -wide / 2 - 0.4 + (wide + 0.8) * i / 9
                kit.box(x - 0.13, -0.3, -0.38, x + 0.13, top, -0.12, PAINT)
                bar(kit, (x, top - 0.2, -0.25), (x, -0.2, -3.6), 0.07, PAINT, 4)
                bar(kit, (x, y0 - 0.2, -0.25), (x, -0.2, -1.9), 0.06, PAINT, 4)
            for y in (0.2, 0.35 + band + 0.2, y0 + tall * 0.5, top - 0.1):
                kit.box(-wide / 2 - 0.5, y - 0.09, -0.36, wide / 2 + 0.5, y + 0.09, -0.14, PAINT)
            kit.box(-wide / 2 - 0.5, -0.25, -3.75, wide / 2 + 0.5, -0.05, -3.5, PAINT)


# ------------------------------------------------------------------ clock tower letters

def tower_letters():
    kh = math.atan2(FP[13][0] - FP[12][0], -(FP[13][1] - FP[12][1]))
    ct = SHELL["clockTower"]
    wide = 6.6
    tall = wide / aspect("letters")
    for key in ("plazaTower", "kingTower"):
        t = SITE["sites"][key]
        cornice = SITE["ground"][key] - 0.4 + ct["height"] * 0.78
        for k in range(4):
            ang = kh + k * math.pi / 2
            n = (math.sin(ang), -math.cos(ang))
            d = ct["size"] / 2 + 0.09
            with kit.xf(frame(t["x"] + n[0] * d, cornice - 0.52 - tall, t["z"] + n[1] * d, n)):
                card(kit, -wide / 2, 0.0, wide / 2, tall, 0.0, LETTERS, cell("letters"))


# ------------------------------------------------------------------ street banners

def banner_row(a, b, bay, street, skip=()):
    L = math.hypot(b[0] - a[0], b[1] - a[1])
    tx, tz = (b[0] - a[0]) / L, (b[1] - a[1]) / L
    n = (-tz, tx)
    count = max(1, round(L / bay))
    pitch = L / count
    for j in range(1, count):
        if j in skip:
            continue
        s = j * pitch
        green = j % 2 == 0
        if not green and j % 3 == 2:
            continue   # this pier already carries the low ORACLE PARK pennant of waterfront/ballpark/facade.mjs
        name = "banner_green" if green else "banner_black"
        w = 1.25 if green else 0.86
        hgt = w / aspect(name)
        top = street + (14.0 if green else 9.6)
        # a frame whose +x runs out from the wall, so the banner hangs square to it
        m = np.eye(4)
        m[:3, 0] = (n[0], 0.0, n[1])
        m[:3, 1] = (0.0, 1.0, 0.0)
        m[:3, 2] = (-n[1], 0.0, n[0])
        m[:3, 3] = V(a[0] + tx * s + n[0] * 0.12, top - hgt, a[1] + tz * s + n[1] * 0.12)
        with kit.xf(m):
            card(kit, 0.22, 0.0, 0.22 + w, hgt, 0.012, GRAPHICS, cell(name))
            card(kit, 0.22, 0.0, 0.22 + w, hgt, -0.012, GRAPHICS, cell(name), back=True)
            with paint(PAINT, STEEL):
                bar(kit, (-0.1, hgt + 0.04, 0.0), (0.3 + w, hgt + 0.04, 0.0), 0.035, PAINT)
                bar(kit, (-0.1, -0.04, 0.0), (0.3 + w, -0.04, 0.0), 0.03, PAINT)


def banners():
    g = lambda i, j: max((FPG[i] + FPG[j]) / 2, Y0 - 0.5)
    banner_row(FP[12], FP[13], 7.65, g(12, 13), skip=(23, 24))      # King Street, up to the plaza clock tower
    banner_row(FP[28], FP[29], 7.65, g(28, 29))      # Third Street


# ------------------------------------------------------------------ the bottle's label

def coke_label():
    fl = SITE["fanLot"]
    bx, bz = fl["bottleBase"]
    cx, cz = fl["bottleCap"]
    tx, tz = unit2(cx - bx, cz - bz)
    cs, sn = math.cos(fl["tilt"]), math.sin(fl["tilt"])
    floor = Y0 + fl["mezzanineRise"]

    def pos(along, side, up):
        return V(bx + tx * (along * cs - up * sn) - tz * side, floor + 3.75 + along * sn + up * cs, bz + tz * (along * cs - up * sn) + tx * side)

    def radius(t):   # the red fascia of waterfront/ballpark/fan-lot.mjs, plus a hand's breadth
        return float(np.interp(t, [8.65, 10.0, 13.45], [4.24, 4.28, 4.06])) + 0.07

    def vertex(t, ang):
        r = radius(t)
        return pos(t, r * math.cos(ang), r * math.sin(ang))

    ts = [9.0, 10.0, 11.6, 13.12]
    arc_len = (ts[-1] - ts[0]) * aspect("coke")
    span = arc_len / radius(11.0)
    u0, vt, u1, vb = cell("coke")
    # reading direction: tangent x (toward the cap) must look out of the bottle
    p = vertex(11.0, 0.0)
    d_ang = vertex(11.0, 0.01) - p
    d_t = vertex(11.01, 0.0) - p
    out = p - pos(11.0, 0.0, 0.0)
    sign = 1.0 if float(np.dot(np.cross(d_ang, d_t), out)) > 0 else -1.0
    nu = 22
    for centre in (math.radians(22), math.radians(158)):
        G = np.zeros((nu + 1, len(ts), 3))
        UV = np.zeros((nu + 1, len(ts), 2))
        for i in range(nu + 1):
            ang = centre + sign * span * (i / nu - 0.5)
            for j, t in enumerate(ts):
                G[i, j] = vertex(t, ang)
                UV[i, j] = (u0 + (u1 - u0) * i / nu, vb + (vt - vb) * (t - ts[0]) / (ts[-1] - ts[0]))
        kit.grid(G, LETTERS, smooth=True, uv=UV)


# ------------------------------------------------------------------ scoreboard: clock, letters, flags

def flag(k, x, y, z, w, name, toward):
    """Two faces of a flag flying along `toward` (unit x, z) from a pole at local (x, z); top edge at y."""
    hgt = w / aspect(name)
    u0, vt, u1, vb = cell(name)
    ex, ez = toward
    a, b = (x, y - hgt, z), (x + ex * w, y - hgt - 0.12, z + ez * w)
    c, d = (x + ex * w, y - 0.12, z + ez * w), (x, y, z)
    k.poly([a, b, c, d], GRAPHICS, uv=[(u0, vb), (u1, vb), (u1, vt), (u0, vt)])
    k.poly([b, a, d, c], GRAPHICS, uv=[(u1, vb), (u0, vb), (u0, vt), (u1, vt)])


def scoreboard():
    B = SHELL["board"]
    f = (math.sin(B["heading"]), -math.cos(B["heading"]))
    top = Y0 + B["bottom"] + B["height"]
    yc = top + 3.6
    with kit.xf(frame(B["x"] - f[0] * 0.62, 0.0 + G0, B["z"] - f[1] * 0.62, f)):
        yb = top - G0    # local y is model y here (frame origin at world y = G0)
        ycl = yc - G0
        card(kit, -2.42, ycl - 2.42, 2.42, ycl + 2.42, 0.0, CLOCK, cell("clock"))
        wide = 27.0
        tall = wide / aspect("letters")
        u0, vt, u1, vb = cell("letters")
        seg = 18
        base = lambda x: ycl + 3.05 - 2.5 * (x / (wide / 2)) ** 2
        for i in range(seg):
            xa, xb = -wide / 2 + wide * i / seg, -wide / 2 + wide * (i + 1) / seg
            ua, ub = u0 + (u1 - u0) * i / seg, u0 + (u1 - u0) * (i + 1) / seg
            kit.poly([(xa, base(xa), 0.3), (xb, base(xb), 0.3), (xb, base(xb) + tall, 0.3), (xa, base(xa) + tall, 0.3)], LETTERS,
                     uv=[(ua, vb), (ub, vb), (ub, vt), (ua, vt)])
        with paint(PAINT, STEEL):
            for x in (-12.6, -9.2, -5.8, 5.8, 9.2, 12.6):
                bar(kit, (x, yb + 0.6, 0.1), (x, base(x) + tall * 0.8, 0.1), 0.11, PAINT, 5)
            for k_ in range(seg):
                xa, xb = -wide / 2 + wide * k_ / seg, -wide / 2 + wide * (k_ + 1) / seg
                bar(kit, (xa, base(xa) - 0.12, 0.12), (xb, base(xb) - 0.12, 0.12), 0.07, PAINT, 4)
                bar(kit, (xa, base(xa) + tall + 0.12, 0.12), (xb, base(xb) + tall + 0.12, 0.12), 0.07, PAINT, 4)
        flags = [(-22.3, "flag_black"), (-19.3, "flag_orange"), (-16.3, "flag_us"), (16.3, "flag_orange"), (19.3, "flag_black"), (22.3, "flag_orange")]
        for x, name in flags:
            with paint(PAINT, POLE):
                kit.tube((x, yb + 0.7, -1.2), (x, yb + 8.2, -1.2), 0.07, 0.045, 6, PAINT, cap=True)
            flag(kit, x, yb + 8.1, -1.2, 2.6, name, (0.0, -1.0))


def arcade_flags():
    a, b = FP[39], FP[40]
    L = math.hypot(b[0] - a[0], b[1] - a[1])
    tx, tz = (b[0] - a[0]) / L, (b[1] - a[1]) / L
    n = (-tz, tx)   # toward the cove
    y = Y0 + SHELL["arcadeTop"]
    names = ["flag_orange", "flag_black", "flag_us"]
    wind = unit2(1.0, -0.25)
    for i in range(1, 10):
        s = L * i / 10
        x, z = a[0] + tx * s - n[0] * 1.5, a[1] + tz * s - n[1] * 1.5
        p = V(x, y, z)
        with paint(PAINT, POLE):
            kit.tube(p, p + np.array([0, 6.0, 0]), 0.06, 0.04, 6, PAINT, cap=True)
        flag(kit, p[0], p[1] + 5.9, p[2], 1.9, names[i % 3], wind)


# ------------------------------------------------------------------ McCovey Cove: kayaks and paddleboards

WATER = 0.065
HULLS = [(200, 44, 40), (236, 196, 40), (240, 110, 30), (38, 96, 170), (150, 196, 60), (238, 236, 228), (50, 150, 150), (240, 110, 30), (200, 44, 40), (236, 196, 40)]
SKIN = [(204, 160, 128), (128, 88, 62), (176, 128, 98)]


def paddler(k, seat, shirt, skin, cap, paddle=True):
    sx, sy, sz = seat
    with paint(PAINT, shirt):
        k.tube((sx, sy, sz), (sx, sy + 0.46, sz + 0.02), 0.17, 0.20, 9, PAINT)
        k.ellipsoid((sx, sy + 0.46, sz + 0.02), (0.20, 0.10, 0.15), 9, 4, PAINT)
        for s in (-1, 1):
            k.tube((sx + s * 0.20, sy + 0.44, sz), (sx + s * 0.30, sy + 0.30, sz - 0.26), 0.055, 0.045, 6, PAINT)
    with paint(PAINT, skin):
        k.ellipsoid((sx, sy + 0.68, sz), (0.095, 0.115, 0.105), 9, 5, PAINT)
        for s in (-1, 1):
            k.ellipsoid((sx + s * 0.31, sy + 0.30, sz - 0.28), (0.045, 0.045, 0.045), 6, 3, PAINT)
    with paint(PAINT, cap):
        k.ellipsoid((sx, sy + 0.73, sz - 0.01), (0.105, 0.075, 0.115), 9, 4, PAINT, y_cut=sy + 0.715)
    if paddle:
        with paint(PAINT, (40, 44, 46)):
            bar(k, (sx - 1.05, sy + 0.40, sz - 0.30), (sx + 1.05, sy + 0.22, sz - 0.26), 0.017, PAINT, 5)
        with paint(PAINT, (236, 196, 90)):
            for s, dy in ((-1, 0.40), (1, 0.22)):
                x0, y0 = sx + s * 1.02, sy + dy
                pts = [(x0, y0 - 0.09, sz - 0.30), (x0 + s * 0.36, y0 - 0.11, sz - 0.27), (x0 + s * 0.36, y0 + 0.09, sz - 0.27), (x0, y0 + 0.07, sz - 0.30)]
                k.poly(pts, PAINT)
                k.poly(pts[::-1], PAINT)


def kayak(k, x, z, heading, hull, i):
    stations = [(-2.25, 0.008, 0.12), (-1.68, 0.21, 0.16), (-0.82, 0.32, 0.18), (0.0, 0.36, 0.17), (0.9, 0.31, 0.15), (1.75, 0.16, 0.16), (2.16, 0.008, 0.19)]
    section = lambda zz, w, h: [(-w, h, zz), (w, h, zz), (w * 0.82, -0.07, zz), (0.0, -0.16, zz), (-w * 0.82, -0.07, zz)]
    m = K.translate(*V(x, WATER, z)) @ K.rot_y(math.radians(heading))
    with kit.xf(m):
        last = section(*stations[0])
        for st in stations[1:]:
            nxt = section(*st)
            for a in range(5):
                b = (a + 1) % 5
                mid = (np.array(last[a]) + np.array(last[b]) + np.array(nxt[a]) + np.array(nxt[b])) / 4
                out = (mid[0], mid[1] - 0.02 if a else 1.0, 0.0)
                with paint(PAINT, (221, 216, 198) if a in (2, 3) else hull):
                    k.poly([last[a], last[b], nxt[b], nxt[a]], PAINT, face=out if a else (0, 1, 0))
            last = nxt
        with paint(PAINT, (30, 38, 40)):
            k.box(-0.23, 0.172, -0.20, 0.23, 0.19, 0.55, PAINT)
        paddler(k, (0.0, 0.16, 0.18), [(236, 120, 36), (200, 44, 40), (38, 96, 170), (238, 236, 228)][i % 4], SKIN[i % 3], [(30, 44, 80), (24, 24, 24), (240, 110, 30)][i % 3])


def paddleboard(k, x, z, heading, colour, i):
    m = K.translate(*V(x, WATER, z)) @ K.rot_y(math.radians(heading))
    with kit.xf(m):
        with paint(PAINT, colour):
            pts = [(0.0, -1.7), (0.3, -1.35), (0.4, -0.3), (0.38, 1.1), (0.22, 1.6), (-0.22, 1.6), (-0.38, 1.1), (-0.4, -0.3), (-0.3, -1.35)]
            k.prism(pts, -0.03, 0.09, PAINT, top=PAINT)
        with paint(PAINT, (40, 60, 90)):
            for s in (-1, 1):
                k.tube((s * 0.12, 0.09, 0.1), (s * 0.11, 0.92, 0.12), 0.07, 0.085, 7, PAINT)
        with paint(PAINT, [(240, 110, 30), (238, 236, 228)][i % 2]):
            k.tube((0.0, 0.90, 0.12), (0.0, 1.46, 0.08), 0.16, 0.19, 9, PAINT)
            k.ellipsoid((0.0, 1.46, 0.08), (0.19, 0.09, 0.14), 9, 4, PAINT)
            for s in (-1, 1):
                k.tube((s * 0.19, 1.44, 0.07), (s * 0.24 + 0.08, 1.12, -0.18), 0.05, 0.042, 6, PAINT)
        with paint(PAINT, SKIN[(i + 1) % 3]):
            k.ellipsoid((0.0, 1.66, 0.06), (0.09, 0.11, 0.10), 9, 5, PAINT)
        with paint(PAINT, (24, 24, 24)):
            k.ellipsoid((0.0, 1.71, 0.05), (0.1, 0.07, 0.11), 9, 4, PAINT, y_cut=1.695)
            bar(k, (0.30, 1.90, -0.10), (0.34, 0.10, -0.42), 0.017, PAINT, 5)
            k.poly([(0.26, 0.12, -0.40), (0.42, 0.12, -0.44), (0.42, -0.25, -0.50), (0.26, -0.25, -0.46)], PAINT)
            k.poly([(0.26, -0.25, -0.46), (0.42, -0.25, -0.50), (0.42, 0.12, -0.44), (0.26, 0.12, -0.40)], PAINT)


def cove():
    spots = [(404, 2006, 20), (411, 1998, -35), (418, 2009, 62), (426, 1996, 8), (433, 2003, -18), (441, 1990, 40),
             (449, 1998, -55), (456, 1984, 25), (463, 1993, 75), (471, 1978, -8)]
    for i, (x, z, hdg) in enumerate(spots):
        kayak(kit, x, z, hdg + 205, HULLS[i], i)
    for i, (x, z, hdg) in enumerate([(437, 2012, 30), (466, 2001, -40)]):
        paddleboard(kit, x, z, hdg + 205, [(238, 236, 228), (50, 150, 150)][i], i)


# ------------------------------------------------------------------ plaza palms: strings of lights

def palm_lights():
    for x, z, h, g in SITE["palms"]:
        cx, _, cz = V(x, 0.0, z)
        kit.cylinder(cx, cz, 0.34, g - G0 + 1.1, g - G0 + 0.62 * h, 10, STRINGS, r1=0.27)


statue()
gate_band()
roof_sign()
tower_letters()
banners()
coke_label()
scoreboard()
arcade_flags()
cove()
palm_lights()

lat, lon = K.to_latlon(HX, HZ)
kit.write("oracle-park.glb", "oracle_park", budget=150_000,
          extras={"oraclePark": True, "fieldY": round(FY, 3), "far": "models/oracle-park_far.glb",
                  "generator": "assets/blender/models/oracle_park.py"})


# ================================================================== the far tier

kit2 = K.Kit()
BEAR = math.radians(SITE["bearingDeg"])
FU, RU = (math.sin(BEAR), -math.cos(BEAR)), (math.cos(BEAR), math.sin(BEAR))


def to_field(x, z):
    dx, dz = x - HX, z - HZ
    return dx * FU[0] + dz * FU[1], dx * RU[0] + dz * RU[1]


def field_texture(size=256):
    """The playing field from above, in field coordinates (u toward centre field, v to first base)."""
    ring = np.array([to_field(x, z) for x, z in SITE["fieldOutline"]])
    lo, hi = ring.min(0) - 2.0, ring.max(0) + 2.0
    vv, uu = np.mgrid[0:size, 0:size]
    u = lo[0] + (uu + 0.5) / size * (hi[0] - lo[0])
    v = lo[1] + (vv + 0.5) / size * (hi[1] - lo[1])
    inside = np.zeros(u.shape, bool)
    edge = np.full(u.shape, 1e9)
    n = len(ring)
    for i in range(n):
        (ax, ay), (bx, by) = ring[i], ring[(i + 1) % n]
        cond = ((ay > v) != (by > v)) & (u < (bx - ax) * (v - ay) / (by - ay + 1e-12) + ax)
        inside ^= cond
        d, _ = K._segment_dist(u, v, ax, ay, bx, by)
        edge = np.minimum(edge, d)
    ft = 0.3048
    grass = np.array([0.105, 0.26, 0.085])
    stripe = np.where(np.floor((u + v) / 6.0) % 2 == 0, 1.0, 0.86) * np.where(np.floor((u - v) / 6.0) % 2 == 0, 1.0, 0.92)
    c = grass[None, None, :] * stripe[..., None]
    dirt = np.array([0.36, 0.17, 0.085])
    skin = (np.hypot(u - 60.5 * ft, v) < 95 * ft) & (np.abs(v) < u + 1.0)
    infield = (np.abs(u - 90 * ft * 0.7071) + np.abs(v)) < 90 * ft * 0.7071 - 1.2
    is_dirt = (skin & ~infield) | (np.hypot(u, v) < 13 * ft) | (np.hypot(u - 60.5 * ft, v) < 9 * ft) | (edge < 4.3) \
        | ((np.abs(np.abs(v) - u) < 1.0) & (u < 90 * ft * 0.7071 + 2))
    c = np.where(is_dirt[..., None], dirt[None, None, :], c)
    chalk = (np.abs(np.abs(v) - u) < 0.28) & (u > 0)
    c = np.where(chalk[..., None], np.array([0.85, 0.85, 0.8])[None, None, :], c)
    c = np.where(inside[..., None], c, np.array([0.19, 0.185, 0.17])[None, None, :])
    return K.srgb8(c), lo, hi


_field, F_LO, F_HI = field_texture()
_ft = tex(kit2, _field, "oracle-park-field")
FAR = kit2.material("oracle_park_far", rough=0.85)
FAR_FIELD = kit2.material("light_tower_flood", base=_ft, rough=0.9, emissive=(0.42, 0.44, 0.40), emissive_tex=_ft)
FAR_LAMP = kit2.material("light_bridge_lamp", color=(240, 236, 220), rough=0.5, emissive=(1.0, 0.97, 0.9))
FAR_SCREEN = kit2.material("light_kiosk_screen", color=(30, 46, 66), rough=0.4, emissive=(0.35, 0.5, 0.8))
paint2 = Paint(kit2)

SEAT, CONC, BRICK, CREAM = (40, 82, 60), (150, 146, 138), (150, 80, 60), (196, 185, 166)
ROOF, DARK, PAVE, GLASS = (92, 94, 92), (40, 54, 54), (166, 156, 146), (44, 62, 58)


def P2(x, z, y):
    return V(x, y, z)


def far_tier():
    k = kit2
    # field
    ring = SITE["fieldOutline"]
    uv = []
    for x, z in ring:
        fu, fv = to_field(x, z)
        uv.append(((fu - F_LO[0]) / (F_HI[0] - F_LO[0]), (fv - F_LO[1]) / (F_HI[1] - F_LO[1])))
    k.poly([P2(x, z, Y0 + 0.05) for x, z in ring], FAR_FIELD, uv=uv, face=(0, 1, 0))
    # open floors inside the outline, the plaza and the Portwalk
    with paint2(FAR, PAVE):
        k.flat([(x - HX, z - HZ) for x, z in FP], Y0 - 0.02 - G0, FAR)
        k.flat([(x - HX, z - HZ) for x, z in SITE["plaza"]], SITE["ground"]["plinth"] + 0.07 - G0, FAR)
    with paint2(FAR, (150, 148, 142)):
        k.flat([(x - HX, z - HZ) for x, z in SITE["portwalk"]], SITE["portwalkY"] - G0, FAR)
    # bowl: lower deck, club level, upper deck, and the steel back wall above the hall roof
    st = SITE["stations"][::4]
    if st[-1] is not SITE["stations"][-1]:
        st = st + [SITE["stations"][-1]]
    rim_top = SITE["rimTop"]
    prof = [(0.0, 1.2), (0.36, 9.0), (0.36, 12.4), (0.50, 14.4), (0.50, 18.0), (1.0, rim_top)]

    def at(s, fr, y):
        return P2(s[0] + s[2] * s[4] * fr, s[1] + s[3] * s[4] * fr, Y0 + y)

    for a, b in zip(st, st[1:]):
        for j in range(len(prof) - 1):
            (f0, y0), (f1, y1) = prof[j], prof[j + 1]
            riser = abs(f1 - f0) < 1e-6
            with paint2(FAR, CONC if riser else SEAT):
                k.poly([at(a, f0, y0), at(b, f0, y0), at(b, f1, y1), at(a, f1, y1)], FAR,
                       face=(-a[2], 0.2, -a[3]) if riser else (0, 1, 0))
        with paint2(FAR, DARK):
            k.poly([at(a, 1.0, SHELL["hallTop"]), at(b, 1.0, SHELL["hallTop"]), at(b, 1.0, rim_top), at(a, 1.0, rim_top)], FAR, face=(a[2], 0, a[3]))
    # the street hall: roof between the outline and the bowl rim, brick walls with a glazed band
    lf = SITE["stations"][0]
    ow = SITE["outfieldWall"]
    lwx, lwz = unit2(ow[1][0] - ow[0][0], ow[1][1] - ow[0][1])
    bleacher_end = (lf[0] + lwz * 22, lf[1] - lwx * 22)
    rim = [(s[0] + s[2] * s[4], s[1] + s[3] * s[4]) for s in st]
    hall = [(lf[0], lf[1]), bleacher_end] + [tuple(p) for p in FP[:40]] + rim[::-1]
    with paint2(FAR, ROOF):
        k.flat([(x - HX, z - HZ) for x, z in hall], HALL_TOP - G0, FAR)
    chain = FP[:40]
    for i in range(len(chain) - 1):
        a, b = chain[i], chain[i + 1]
        if math.hypot(b[0] - a[0], b[1] - a[1]) < 1.0:
            continue
        nx, nz = -(b[1] - a[1]), (b[0] - a[0])
        for y0, y1, col in ((Y0 - 1.2, Y0 + 7.0, BRICK), (Y0 + 7.0, Y0 + 16.4, (112, 74, 62) if i < 30 else BRICK), (Y0 + 16.4, HALL_TOP, BRICK)):
            with paint2(FAR, col):
                k.poly([P2(a[0], a[1], y0), P2(b[0], b[1], y0), P2(b[0], b[1], y1), P2(a[0], a[1], y1)], FAR, face=(nx, 0, nz))
    # cove arcade (cream, dark arches) and the brick perimeter on the north-east and east
    a, b = FP[39], FP[40]
    nx, nz = -(b[1] - a[1]), (b[0] - a[0])
    for y0, y1, col in ((Y0 - 1.5, Y0 + 0.8, CREAM), (Y0 + 0.8, Y0 + 5.2, (112, 108, 98)), (Y0 + 5.2, Y0 + SHELL["arcadeTop"], CREAM)):
        with paint2(FAR, col):
            k.poly([P2(a[0], a[1], y0), P2(b[0], b[1], y0), P2(b[0], b[1], y1), P2(a[0], a[1], y1)], FAR, face=(nx, 0, nz))
    per = FP[40:] + [FP[0]]
    for a, b in zip(per, per[1:]):
        if math.hypot(b[0] - a[0], b[1] - a[1]) < 1.0:
            continue
        nx, nz = -(b[1] - a[1]), (b[0] - a[0])
        with paint2(FAR, BRICK):
            k.poly([P2(a[0], a[1], Y0 - 1.5), P2(b[0], b[1], Y0 - 1.5), P2(b[0], b[1], Y0 + SHELL["perimeterTop"]), P2(a[0], a[1], Y0 + SHELL["perimeterTop"])], FAR, face=(nx, 0, nz))
            k.poly([P2(b[0], b[1], Y0 - 1.5), P2(a[0], a[1], Y0 - 1.5), P2(a[0], a[1], Y0 + SHELL["perimeterTop"]), P2(b[0], b[1], Y0 + SHELL["perimeterTop"])], FAR, face=(-nx, 0, -nz))
    # left-field bleachers
    with paint2(FAR, SEAT):
        a, b = ow[0], ow[1]
        k.poly([P2(a[0], a[1], Y0 + 2.4), P2(b[0], b[1], Y0 + 2.4), P2(b[0] + lwz * 20, b[1] - lwx * 20, Y0 + 10.4), P2(a[0] + lwz * 20, a[1] - lwx * 20, Y0 + 10.4)], FAR, face=(0, 1, 0))
    # clock towers and small towers
    kh = math.atan2(FP[13][0] - FP[12][0], -(FP[13][1] - FP[12][1]))
    for key, spec in (("plazaTower", SHELL["clockTower"]), ("kingTower", SHELL["clockTower"]), ("marinaTower", SHELL["smallTower"]), ("odoulTower", SHELL["smallTower"])):
        t = SITE["sites"][key]
        half, hgt = spec["size"] / 2, spec["height"]
        base = Y0 - 1.0
        with k.xf(K.translate(*V(t["x"], base, t["z"])) @ K.rot_y(-kh)):
            with paint2(FAR, BRICK):
                k.box(-half, 0, -half, half, hgt * 0.78, half, FAR)
            with paint2(FAR, CREAM):
                k.box(-half - 0.6, hgt * 0.78, -half - 0.6, half + 0.6, hgt * 0.815, half + 0.6, FAR)
            with paint2(FAR, (86, 98, 94)):
                c = [(-half - 0.6, -half - 0.6), (half + 0.6, -half - 0.6), (half + 0.6, half + 0.6), (-half - 0.6, half + 0.6)]
                for i in range(4):
                    p, q = c[i], c[(i + 1) % 4]
                    k.poly([(p[0], hgt * 0.815, p[1]), (q[0], hgt * 0.815, q[1]), (0, hgt, 0)], FAR, face=((p[0] + q[0]), 1.0, (p[1] + q[1])))
            with paint2(FAR, (240, 238, 228)):
                r = spec["clock"] * 0.75
                for dx, dz in ((0, -1), (1, 0), (0, 1), (-1, 0)):
                    cx, cz = dx * (half + 0.08), dz * (half + 0.08)
                    sx, sz = -dz, dx
                    yq = hgt * 0.78 - spec["clock"] * 0.9 - 0.8
                    k.poly([(cx - sx * r, yq - r, cz - sz * r), (cx + sx * r, yq - r, cz + sz * r), (cx + sx * r, yq + r, cz + sz * r), (cx - sx * r, yq + r, cz - sz * r)], FAR, face=(dx, 0, dz))
    # scoreboard, its light towers and the three roof light frames
    B = SHELL["board"]
    f = (math.sin(B["heading"]), -math.cos(B["heading"]))
    bw = B["width"] / 2
    with k.xf(frame(B["x"], G0, B["z"], f)):
        y0, y1 = Y0 + B["bottom"] - G0, Y0 + B["bottom"] + B["height"] - G0
        with paint2(FAR, DARK):
            k.box(-bw - 0.6, y0 - 0.8, -4.0, bw + 0.6, y1 + 0.8, -0.6, FAR)
            for x in (-bw + 2, -bw / 3, bw / 3, bw - 2):
                k.box(x - 1, FY - 0.4, -5.5, x + 1, y0, -3.5, FAR)
        k.poly([(-bw, y0, -0.5), (bw, y0, -0.5), (bw, y1, -0.5), (-bw, y1, -0.5)], FAR_SCREEN)
        with paint2(FAR, (226, 84, 40)):
            k.poly([(-13, y1 + 6.0, -0.4), (13, y1 + 6.0, -0.4), (13, y1 + 8.6, -0.4), (-13, y1 + 8.6, -0.4)], FAR)
        with paint2(FAR, (240, 238, 228)):
            k.poly([(-2.3, y1 + 1.3, -0.4), (2.3, y1 + 1.3, -0.4), (2.3, y1 + 5.9, -0.4), (-2.3, y1 + 5.9, -0.4)], FAR)
        lt = Y0 + SHELL["lightTop"] - G0
        for x in (-bw - 6, bw + 6):
            with paint2(FAR, DARK):
                k.box(x - 1.3, FY - 0.4, -4.3, x + 1.3, lt - 9, -1.7, FAR)
                k.box(x - 5.6, lt - 9, -2.1, x + 5.6, lt - 1, -1.9, FAR)
            k.poly([(x - 5.5, lt - 9, -1.85), (x + 5.5, lt - 9, -1.85), (x + 5.5, lt - 1, -1.2), (x - 5.5, lt - 1, -1.2)], FAR_LAMP)
    for rf in SITE["sites"]["roofFrames"]:
        # each frame stands on the rim and looks at the pitcher's mound
        dx, dz = unit2(HX + 18 * FU[0] - rf["x"], HZ + 18 * FU[1] - rf["z"])
        with k.xf(frame(rf["x"], G0, rf["z"], (dx, dz))):
            lt = Y0 + SHELL["lightTop"] - G0
            with paint2(FAR, DARK):
                for x in (-8, 0, 8):
                    k.box(x - 0.7, Y0 + rim_top - G0 - 0.4, -0.7, x + 0.7, lt - 4.4, 0.7, FAR)
                k.box(-11.6, lt - 4.4, -0.5, 11.6, lt - 0.4, -0.1, FAR)
            k.poly([(-11.5, lt - 4.3, 0.0), (11.5, lt - 4.3, 0.0), (11.5, lt - 0.5, 0.7), (-11.5, lt - 0.5, 0.7)], FAR_LAMP)
    # fan lot: promenade deck, the bottle and the glove
    fl = SITE["fanLot"]
    bx, bz = fl["bottleBase"]
    cx, cz = fl["bottleCap"]
    tx, tz = unit2(cx - bx, cz - bz)
    cs, sn = math.cos(fl["tilt"]), math.sin(fl["tilt"])
    floor = Y0 + fl["mezzanineRise"]
    with paint2(FAR, (170, 150, 140)):
        k.flat([(bx - 12 - HX, bz - 12 - HZ), (cx + 10 - HX, bz - 12 - HZ), (cx + 14 - HX, cz + 20 - HZ), (bx - 6 - HX, cz + 16 - HZ)], floor - G0, FAR)
    profile = [(0.0, 3.8), (3.4, 3.5), (8.65, 4.2), (13.45, 4.0), (18.25, 2.3), (22.7, 1.25), (24.38, 1.5)]
    seg = 8
    for j in range(len(profile) - 1):
        (t0, r0), (t1, r1) = profile[j], profile[j + 1]
        with paint2(FAR, (204, 30, 36) if j == 2 else (52, 132, 112)):
            for i in range(seg):
                a0, a1 = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg

                def pt(t, r, a):
                    side, up = r * math.cos(a), r * math.sin(a)
                    return V(bx + tx * (t * cs - up * sn) - tz * side, floor + 3.75 + t * sn + up * cs, bz + tz * (t * cs - up * sn) + tx * side)
                q = [pt(t0, r0, a0), pt(t1, r1, a0), pt(t1, r1, a1), pt(t0, r0, a1)]
                mid = sum(q) / 4 - pt((t0 + t1) / 2, 0.0, 0.0)
                k.poly(q, FAR, face=tuple(mid))
    gx, gz = fl["glove"]
    with paint2(FAR, (150, 100, 66)):
        k.ellipsoid(tuple(V(gx, floor + 3.2, gz)), (4.6, 3.3, 1.6), 8, 4, FAR)
    # flat caps on the scoreboard block and the perimeter are not needed from the air; the field glows at night


far_tier()
kit2.shade = paint2.shade
kit2.write("oracle-park_far.glb", "oracle_park_far", budget=3_000, extras={"oracleParkFar": True, "fieldY": round(FY, 3), "near": "models/oracle-park.glb"})
shutil.rmtree(TMP, ignore_errors=True)

# weld the shared vertices, quantise and meshopt-pack both files (the kit writes every polygon apart)
NODE = shutil.which("node")
if NODE:
    for name in ("oracle-park.glb", "oracle-park_far.glb"):
        subprocess.run([NODE, os.path.join(K.REPO, "assets", "blender", "tools", "weld-meshopt.mjs"), os.path.join(K.MODELS, name)], check=True, cwd=K.REPO)
else:
    print("[oracle-park] WARNING: node not on the PATH; the GLBs are written unwelded and uncompressed")
print(f"[oracle-park] placement lat {lat:.9f} lon {lon:.9f} heading 0 ground {G0:.3f} field level (model) {FY:.3f}")
