"""The inside of the Conservatory of Flowers: public/models/conservatory-inside.glb.

Called by assets/blender/models/conservatory.py with the plan (waterfront/conservatory/plan.json)
and the whitewashed panes of the finished shell. numpy only; every leaf is modelled here, no
photographs and no downloaded meshes.

The rooms follow the real house: the lowland tropics with tall palms under the dome, the highland
tropics (tree ferns, orchids) in the east wing, the aquatic plants round a pond at its end, potted
plants in the west wing and a flower show at its end.

Nodes: "lining" (the bright side of the whitewash), "frame", "floor", "ground" (soil, kerbs, benches,
pots), "water", "lamps", one "plant:<n>" for each modelled plant (never drawn where it lies), and
"planting", whose extras list where they stand: [plant, x, y, z, turn, size, tone] for each.
Vertex colour is linear; it carries the shade low in the beds.
"""
import math

import numpy as np

import ggp_kit as K
from glbwrite import ARRAY_BUFFER, FLOAT, UBYTE, GlbWriter

BYTE = 5120


def lin(rgb):
    v = np.asarray(rgb, float) / 255
    return np.where(v <= .04045, v / 12.92, ((v + .055) / 1.055) ** 2.4)


class Mesh:
    """Triangles with smooth or flat normals and linear vertex colours."""

    def __init__(self):
        self.p, self.n, self.c, self.i, self.uv, self.count = [], [], [], [], [], 0

    def add(self, p, n, c, i, uv=None):
        p = np.asarray(p, float).reshape(-1, 3)
        c = np.asarray(c, float)
        self.p.append(p); self.n.append(np.asarray(n, float).reshape(-1, 3))
        self.c.append(np.broadcast_to(c, p.shape) if c.ndim == 1 else c)
        self.uv.append(np.zeros((len(p), 2)) if uv is None else np.asarray(uv, float))
        self.i.append(np.asarray(i, int).reshape(-1) + self.count); self.count += len(p)

    def arrays(self):
        return tuple(np.concatenate(v) for v in (self.p, self.n, self.c, self.i, self.uv))

    def put(self, other, at, turn=0, size=1, tone=1.0):
        """Another mesh's triangles, turned about y, scaled and moved here."""
        p, n, c, i, uv = other
        m = K.rot_y(turn)[:3, :3]
        self.add(p @ m.T * size + np.asarray(at, float), n @ m.T, c * tone, i, uv)

    def quad(self, a, b, c, d, color, uv=None):
        a, b, c, d = (np.asarray(v, float) for v in (a, b, c, d))
        n = np.cross(b - a, c - a); n /= np.linalg.norm(n) + 1e-12
        self.add([a, b, c, d], [n] * 4, color, [0, 1, 2, 0, 2, 3], uv)

    def box(self, x, z, w, d, y0, y1, color):
        X, Z = (x - w / 2, x + w / 2), (z - d / 2, z + d / 2)
        q = lambda *v: self.quad(*v, color)
        q((X[0], y1, Z[0]), (X[0], y1, Z[1]), (X[1], y1, Z[1]), (X[1], y1, Z[0]))
        q((X[0], y0, Z[0]), (X[1], y0, Z[0]), (X[1], y0, Z[1]), (X[0], y0, Z[1]))
        q((X[0], y0, Z[0]), (X[0], y1, Z[0]), (X[1], y1, Z[0]), (X[1], y0, Z[0]))
        q((X[0], y0, Z[1]), (X[1], y0, Z[1]), (X[1], y1, Z[1]), (X[0], y1, Z[1]))
        q((X[0], y0, Z[0]), (X[0], y0, Z[1]), (X[0], y1, Z[1]), (X[0], y1, Z[0]))
        q((X[1], y0, Z[0]), (X[1], y1, Z[0]), (X[1], y1, Z[1]), (X[1], y0, Z[1]))

    def tube(self, points, radii, color, seg=6, tip=None):
        """A round limb through points; colour may run to `tip`."""
        P = np.asarray(points, float); R = np.broadcast_to(np.asarray(radii, float), len(P))
        t = np.gradient(P, axis=0); t /= np.linalg.norm(t, axis=1, keepdims=True) + 1e-12
        side = np.cross(t, [0, 1, 0]); bad = np.linalg.norm(side, axis=1) < .05
        side[bad] = np.cross(t[bad], [1, 0, 0]); side /= np.linalg.norm(side, axis=1, keepdims=True)
        for k in range(1, len(P)):  # no twist from ring to ring
            side[k] = side[k - 1] - t[k] * (side[k - 1] @ t[k]); side[k] /= np.linalg.norm(side[k])
        up = np.cross(side, t); a = np.arange(seg) * 2 * math.pi / seg
        N = side[:, None] * np.cos(a)[None, :, None] + up[:, None] * np.sin(a)[None, :, None]
        V = P[:, None] + N * R[:, None, None]
        f = np.linspace(0, 1, len(P))[:, None, None]
        C = np.broadcast_to(np.asarray(color) * (1 - f) + np.asarray(color if tip is None else tip) * f, V.shape)
        i = [(r * seg + k, (r + 1) * seg + k, (r + 1) * seg + (k + 1) % seg, r * seg + k, (r + 1) * seg + (k + 1) % seg, r * seg + (k + 1) % seg)
             for r in range(len(P) - 1) for k in range(seg)]
        self.add(V.reshape(-1, 3), N.reshape(-1, 3), C.reshape(-1, 3), i)

    def lathe(self, at, profile, color, seg=14):
        x, y, z = at; R = np.array(profile, float); a = np.arange(seg) * 2 * math.pi / seg
        V = np.stack([x + R[:, :1] * np.cos(a), np.broadcast_to(y + R[:, 1:], (len(R), seg)), z + R[:, :1] * np.sin(a)], -1)
        d = np.gradient(R, axis=0); n = np.stack([d[:, 1], -d[:, 0]], 1); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
        N = np.stack([n[:, :1] * np.cos(a), np.broadcast_to(n[:, 1:], (len(R), seg)), n[:, :1] * np.sin(a)], -1)
        i = [(r * seg + k, (r + 1) * seg + k, (r + 1) * seg + (k + 1) % seg, r * seg + k, (r + 1) * seg + (k + 1) % seg, r * seg + (k + 1) % seg)
             for r in range(len(R) - 1) for k in range(seg)]
        self.add(V.reshape(-1, 3), N.reshape(-1, 3), color, i)


# ------------------------------------------------------------------ leaves

def arc(base, az, rise, fall, length, n):
    """n+1 points of a stem that leaves at angle `rise` over level and ends at `fall`, with its tangents."""
    e = np.linspace(rise, fall, n + 1); mid = (e[1:] + e[:-1]) / 2; h = length / n
    r = np.concatenate([[0], np.cumsum(np.cos(mid) * h)]); y = np.concatenate([[0], np.cumsum(np.sin(mid) * h)])
    d = np.array([math.cos(az), 0, math.sin(az)])
    P = np.asarray(base, float) + d * r[:, None] + np.array([0, 1., 0]) * y[:, None]
    T = d * np.cos(e)[:, None] + np.array([0, 1., 0]) * np.sin(e)[:, None]
    return P, T


def blade(m, P, T, width, color, tip=None, fold=.25, rib=None, wave=0, side=None):
    """A leaf along P: middle rib and two edges raised by `fold`. width: one half width a point."""
    W = np.asarray(width, float); n = len(P)
    if side is None:
        side = np.cross(T, [0, 1, 0]); side /= np.linalg.norm(side, axis=1, keepdims=True) + 1e-9
    up = np.cross(side, T)
    edge = fold * W + wave * np.sin(np.arange(n) * 2.1) * W
    L = P - side * W[:, None] + up * edge[:, None]; R = P + side * W[:, None] + up * edge[:, None]
    nl = up + side * fold; nr = up - side * fold
    V = np.stack([L, P, R], 1).reshape(-1, 3); N = np.stack([nl, up, nr], 1).reshape(-1, 3)
    f = np.linspace(0, 1, n)[:, None]; c0 = np.asarray(color); c1 = np.asarray(color if tip is None else tip)
    C = c0 * (1 - f) + c1 * f; mid = C * 1.25 if rib is None else np.broadcast_to(np.asarray(rib), C.shape)
    i = []
    for k in range(n - 1):
        a = k * 3
        i += [a, a + 3, a + 4, a, a + 4, a + 1, a + 1, a + 4, a + 5, a + 1, a + 5, a + 2]
    m.add(V, N, np.stack([C, mid, C], 1).reshape(-1, 3), i)


def pinnate(m, P, T, length, width, color, tip=None, pairs=18, lean=.75, droop=.35, start=.12, taper=None):
    """Leaflets in pairs along a rib: each one a folded blade of two triangles a half."""
    s = np.linspace(start, .985, pairs); t = np.linspace(0, 1, len(P)); at = np.stack([np.interp(s, t, P[:, k]) for k in range(3)], 1)
    tan = np.stack([np.interp(s, t, T[:, k]) for k in range(3)], 1); tan /= np.linalg.norm(tan, axis=1, keepdims=True)
    side = np.cross(tan, [0, 1, 0]); side /= np.linalg.norm(side, axis=1, keepdims=True) + 1e-9; up = np.cross(side, tan)
    size = (np.sin(np.pi * np.clip(s * .86 + .12, 0, 1)) ** .7 if taper is None else taper(s)) * length
    for sgn in (-1, 1):
        d = side * sgn + tan * lean; d /= np.linalg.norm(d, axis=1, keepdims=True)
        wide = np.cross(d, up); wide /= np.linalg.norm(wide, axis=1, keepdims=True); L = size[:, None]
        mid = at + d * L * .45 + up * L * .06; end = at + d * L - np.array([0, 1., 0]) * L * droop
        w = width * (.5 + .5 * size / length)[:, None]
        V = np.stack([at, mid - wide * w, mid + wide * w, end], 1).reshape(-1, 3)
        N = np.stack([up, up - wide * .5, up + wide * .5, up + d * .5], 1).reshape(-1, 3)
        f = s[:, None]; c = np.asarray(color) * (1 - f) + np.asarray(color if tip is None else tip) * f
        C = np.stack([c * .8, c, c, c * 1.15], 1).reshape(-1, 3)
        k = np.arange(pairs)[:, None] * 4
        m.add(V, N, C, (k + np.array([[0, 1, 3, 0, 3, 2]])).reshape(-1))


def shaded(m, height, floor=.38, reach=None):
    """Darken what is low and near the stem: light comes from above and from the sides."""
    p, n, c, i, uv = m.arrays()
    r = np.hypot(p[:, 0], p[:, 2]); reach = reach or max(.2, np.percentile(r, 85))
    k = np.clip(.5 * p[:, 1] / height + .5 * r / reach, 0, 1)
    n = n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-9)
    return p, n, c * (floor + (1 - floor) * k)[:, None], i, uv


GREEN, DEEP, LIME, OLIVE, FRESH = lin((74, 122, 44)), lin((38, 84, 38)), lin((148, 178, 62)), lin((104, 122, 54)), lin((104, 156, 60))
BARK, TRUNK, STRAW = lin((92, 74, 56)), lin((140, 128, 108)), lin((168, 142, 92))


def palm(rng, height=8.5, fronds=17, length=3.3):
    m = Mesh(); n = 14
    y = np.linspace(-.1, height, n); lean = rng.random() * 6.28; bow = .5 * (y / height) ** 2
    P = np.stack([np.cos(lean) * bow, y, np.sin(lean) * bow], 1)
    # ringed trunk: every other ring a little wider and darker
    ring = np.repeat(P, 2, 0)[1:-1]; ring[1::2, 1] += .06
    m.tube(P, np.linspace(.2, .12, n) * (1 + .1 * (np.arange(n) % 2)), TRUNK * .8, 9, TRUNK)
    top = P[-1]
    m.tube([top - [0, .1, 0], top + [0, .5, 0], top + [0, .95, 0]], [.14, .15, .07], FRESH * .8, 9, GREEN)
    for k in range(fronds):
        u = k / fronds; az = k * 2.39996; rise = 1.35 - 1.25 * u + rng.normal() * .08
        Q, T = arc(top + [0, .85 - .25 * u, 0], az, rise, rise - 1.75, length * (.85 + .25 * rng.random()), 9)
        m.tube(Q, np.linspace(.035, .008, 10), LIME * .8, 4, GREEN)
        pinnate(m, Q, T, .72, .038, GREEN * (.9 + .2 * rng.random()), FRESH, pairs=30, lean=.55, droop=.42, start=.14)
    p, nn, c, i, uv = m.arrays()
    return p, nn / (np.linalg.norm(nn, axis=1, keepdims=True) + 1e-9), c, i, uv


def fan_palm(rng, stems=11, height=1.5, radius=.62):
    m = Mesh()
    for k in range(stems):
        az = k * 2.39996; rise = 1.35 - .9 * k / stems
        Q, T = arc((0, 0, 0), az, rise, rise - .5, height * (.8 + .5 * rng.random()), 4)
        m.tube(Q, [.016, .013, .012, .011, .01], OLIVE, 4)
        hub, d = Q[-1], T[-1]; side = np.cross(d, [0, 1, 0]); side /= np.linalg.norm(side); up = np.cross(side, d); d2 = d * .8 - up * .35; d2 /= np.linalg.norm(d2)
        c = GREEN * (.85 + .35 * rng.random())
        for j in range(18):
            a = (j / 17 - .5) * 4.7; v = d2 * math.cos(a) + side * math.sin(a); L = radius * (.82 + .18 * math.cos(a * .5))
            w = np.cross(v, up); w /= np.linalg.norm(w)
            A, B, C_, D = hub, hub + v * L * .6 - w * .05 + up * .03, hub + v * L * .6 + w * .05 + up * .0, hub + v * L - [0, .09, 0]
            m.add([A, B, C_, D], [up, up - w * .5, up + w * .5, up + v * .4], np.stack([c * .7, c, c * .82, c * 1.2]), [0, 1, 3, 0, 3, 2])
    return shaded(m, height * 1.2)


def tree_fern(rng, height=2.4, fronds=15, length=2.1):
    m = Mesh(); y = np.linspace(-.05, height, 8)
    m.tube(np.stack([.08 * np.sin(y), y, .06 * np.cos(y * 1.3) - .06], 1), .13 + .025 * (np.arange(8) % 2), BARK * .55, 8, BARK * .8)
    top = np.array([.08 * math.sin(height), height, .06 * math.cos(height * 1.3) - .06])
    for k in range(fronds):
        rise = 1.1 - .75 * k / fronds
        Q, T = arc(top, k * 2.39996, rise, rise - 1.6, length * (.85 + .3 * rng.random()), 8)
        m.tube(Q, np.linspace(.018, .005, 9), BARK, 3, GREEN)
        c = FRESH * (.75 + .25 * rng.random())
        pinnate(m, Q, T, .5, .055, c, LIME, pairs=24, lean=.35, droop=.25, start=.1, taper=lambda s: np.sin(np.pi * np.clip(s * .82 + .16, 0, 1)) ** .8)
    for k in range(3):  # young fronds still rolled up
        Q, T = arc(top, k * 2.1 + .4, 1.5, .9, .5, 5); m.tube(Q, .022, LIME * .7, 4); m.tube(Q[-1] + np.array([[0, 0, 0], [.05, .04, 0], [.02, .09, 0], [-.04, .05, 0]]), .02, LIME * .8, 4)
    p, n, c, i, uv = m.arrays()
    return p, n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-9), c, i, uv


def fern(rng, fronds=13, length=.75):
    m = Mesh()
    for k in range(fronds):
        rise = 1.3 - .85 * k / fronds
        Q, T = arc((0, 0, 0), k * 2.39996, rise, rise - 1.5, length * (.75 + .5 * rng.random()), 5)
        c = GREEN * (.8 + .5 * rng.random())
        pinnate(m, Q, T, .15, .02, c, LIME, pairs=16, lean=.3, droop=.15, start=.08)
    return shaded(m, .5, .3)


def banana(rng, leaves=8, height=2.6):
    m = Mesh(); m.tube([(0, -.1, 0), (.02, height * .3, 0), (.03, height * .62, .02)], [.13, .11, .07], OLIVE * .9, 9, LIME * .8)
    for k in range(leaves):
        rise = 1.45 - 1.0 * k / leaves; L = height * (.62 + .2 * rng.random())
        Q, T = arc((.03, height * (.5 + .1 * rng.random()), .02), k * 2.39996, rise, rise - 1.35, L + .35, 12)
        t = np.linspace(0, 1, 13); w = np.where(t < .16, .03, .27 * np.sin(np.pi * np.clip((t - .12) / .9, 0, 1)) ** .55) + .004
        w = w * np.where((np.arange(13) % 4 == 2) & (t > .3), .8, 1)  # torn edges
        blade(m, Q, T, w, FRESH * (.8 + .3 * rng.random()), LIME, fold=.18, rib=LIME * 1.2, wave=.1)
    return shaded(m, height, .5)


def monstera(rng, leaves=15):
    m = Mesh()
    for k in range(leaves):
        az = k * 2.39996; rise = 1.4 - 1.05 * k / leaves
        Q, T = arc((0, 0, 0), az, rise, rise - .55, .65 + .75 * rng.random(), 4)
        m.tube(Q, .014, GREEN * .8, 4)
        hub, d = Q[-1], T[-1]; side = np.cross(d, [0, 1, 0]); side /= np.linalg.norm(side); up = np.cross(side, d)
        d = d * .72 - up * .7; d /= np.linalg.norm(d); up = np.cross(side, d); S = .34 + .16 * rng.random()
        # a heart outline with deep cuts, as a fan round a point on the rib
        a = np.linspace(-math.pi, math.pi, 31); r = (.62 + .38 * np.cos(a)) ** .5 * (1 - .32 * ((np.arange(31) % 4) == 2) * (np.abs(a) > .5)); r[[0, -1]] = .25
        x, y = r * np.sin(a) * .78, r * np.cos(a) * .85 + .15
        E = hub + (side * x[:, None] + d * y[:, None] - up * (x[:, None] ** 2 * .35)) * S
        C0 = hub + d * S * .3 + up * .02; c = DEEP * (1.0 + .5 * rng.random())
        m.add(np.vstack([[C0], E]), np.vstack([[up], up + side * x[:, None] * .5]), np.vstack([[c * 1.5], np.repeat([c], 31, 0)]), [v for j in range(1, 31) for v in (0, j, j + 1)])
    return shaded(m, 1.1, .35)


def bromeliad(rng, heart):
    m = Mesh()
    for k in range(22):
        u = k / 22; Q, T = arc((0, .02, 0), k * 2.39996, 1.4 - .95 * u, .75 - 1.35 * u, .2 + .3 * u, 5)
        t = np.linspace(0, 1, 6); blade(m, Q, T, .034 * (1 - t ** 2.2) + .003, heart if u < .42 else GREEN * .9, heart * .8 if u < .42 else FRESH, fold=.5)
    return shaded(m, .32, .5)


def flower(m, at, look, size, color, eye, petals=5, cup=.35):
    """Petals round an eye, facing `look`."""
    look = np.asarray(look, float); look /= np.linalg.norm(look); s = np.cross(look, [.13, 1, .07]); s /= np.linalg.norm(s); u = np.cross(s, look); at = np.asarray(at, float)
    for k in range(petals):
        a = k * 2 * math.pi / petals; d = s * math.cos(a) + u * math.sin(a); w = np.cross(look, d)
        tip = at + (d + look * cup) * size; mid = at + (d * .6 + look * cup * .35) * size
        m.add([at, mid - w * size * .36, mid + w * size * .36, tip], [look, look - d * .3, look - d * .3, look + d * .3], np.stack([eye, color, color, color * 1.1]), [0, 1, 3, 0, 3, 2])
    m.add([at + look * size * .12 + s * size * .13, at + look * size * .12 - s * size * .13 + u * size * .1, at + look * size * .22 - u * size * .13], [look] * 3, eye, [0, 1, 2])


def orchid(rng, color):
    m = Mesh(); eye = lin((236, 190, 60))
    for k in range(7):
        Q, T = arc((0, 0, 0), k * 2.39996, .75, -.35, .26 + .1 * rng.random(), 4); blade(m, Q, T, [.02, .036, .038, .03, .004], DEEP * 1.3, GREEN, fold=.35)
    for k in range(3):
        az = k * 2.2 + rng.random(); Q, T = arc((0, 0, 0), az, 1.45, -.25, .72 + .2 * rng.random(), 10); m.tube(Q, .006, OLIVE, 3)
        for j in range(4, 11): flower(m, Q[j] - [0, .02, 0], np.array([math.cos(az + (-1) ** j * .9), .15, math.sin(az + (-1) ** j * .9)]), .058, color * (.85 + .3 * rng.random()), eye)
    return shaded(m, .3, .55)


def strelitzia(rng):
    m = Mesh(); orange, blue = lin((244, 128, 24)), lin((44, 70, 190))
    for k in range(12):
        rise = 1.45 - .6 * k / 12; Q, T = arc((0, 0, 0), k * 2.39996, rise, rise - .35, 1.1 + .35 * rng.random(), 8); t = np.linspace(0, 1, 9)
        blade(m, Q, T, np.where(t < .5, .012, .13 * np.sin(np.pi * np.clip((t - .45) / .57, 0, 1)) ** .7 + .004), DEEP * 1.3, GREEN, fold=.4, rib=LIME)
    for k in range(4):
        az = k * 1.7 + .5; Q, T = arc((0, 0, 0), az, 1.42, 1.0, 1.25 + .2 * rng.random(), 4); m.tube(Q, .013, OLIVE, 4); d = np.array([math.cos(az), .1, math.sin(az)])
        blade(m, *arc(Q[-1], az, .1, .2, .24, 3), [.022, .026, .016, .002], lin((120, 60, 70)), orange, fold=1)
        for j in range(4): blade(m, *arc(Q[-1] + d * .05 * j, az, 1.5 - j * .22, 1.2 - j * .2, .19, 3), [.012, .024, .02, .002], orange, fold=.4)
        blade(m, *arc(Q[-1] + d * .1, az, .75, .65, .17, 3), [.008, .014, .014, .002], blue, fold=.5)
    return shaded(m, 1.1, .45)


def croton(rng, colors, leaves=70, height=.75):
    m = Mesh()
    for k in range(5): m.tube([(0, 0, 0), (.1 * math.cos(k * 1.3), height * .5, .1 * math.sin(k * 1.3)), (.2 * math.cos(k * 1.3), height * .8, .2 * math.sin(k * 1.3))], .01, BARK, 4)
    for k in range(leaves):
        u = (k + .5) / leaves; az = k * 2.39996; r = .3 * math.sqrt(u) * (.6 + .5 * rng.random()); y = height * (.35 + .6 * (1 - u) + .1 * rng.random())
        Q, T = arc((r * math.cos(az), y, r * math.sin(az)), az, .95 - .8 * u, -.5 - .3 * u, .2 + .1 * rng.random(), 2)
        c = colors[int(rng.integers(len(colors)))]; blade(m, Q, T, [.012, .036, .003], c, c * 1.1, fold=.3, rib=colors[0] * 1.4)
    return shaded(m, height, .4)


def bloom_bush(rng, color, size=.42, flowers=26, petal=.06):
    m = Mesh(); eye = lin((244, 214, 90))
    for k in range(75):
        u = (k + .5) / 75; el = math.asin(1 - u * 1.05); az = k * 2.39996; d = np.array([math.cos(el) * math.cos(az), math.sin(el), math.cos(el) * math.sin(az)])
        Q, T = arc(d * [size, size * .8, size] * (.55 + .35 * rng.random()), az, el * .8, el * .8 - .9, size * .42, 2); blade(m, Q, T, np.array([.02, .1, .006]) * size * 1.3, GREEN * (.75 + .5 * rng.random()), FRESH, fold=.25)
    for k in range(flowers):
        u = (k + .5) / flowers; el = math.asin(1 - u * .85); az = k * 2.39996 + 1; d = np.array([math.cos(el) * math.cos(az), math.sin(el), math.cos(el) * math.sin(az)])
        flower(m, d * [size, size * .85, size] * (1.02 + .1 * rng.random()), d + [0, .3, 0], petal, color * (.8 + .35 * rng.random()), eye, petals=5, cup=.4)
    return shaded(m, size, .55, size)


def grass_mat(rng, color=None, n=15, length=.28):
    m = Mesh(); c0 = GREEN if color is None else color
    for k in range(n):
        a = rng.random() * 6.28; r = .22 * math.sqrt(rng.random()); rise = .9 + .5 * rng.random()
        Q, T = arc((r * math.cos(a), 0, r * math.sin(a)), a + rng.normal() * .6, rise, rise - 1.5, length * (.7 + .6 * rng.random()), 3); blade(m, Q, T, [.02, .024, .017, .001], c0 * (.7 + .6 * rng.random()), LIME, fold=.3)
    return shaded(m, .22, .35)


def lily_pad(r=.95):
    """The giant water lily: a flat pad with a turned-up rim, ribbed, with its notch."""
    m = Mesh(); seg = 40; a = np.linspace(.09, 2 * math.pi - .09, seg); rows = [(0, .012), (.5, .012), (.93, .016), (1.0, .05), (1.015, .11)]
    V = [[(r * k * math.cos(t), y, r * k * math.sin(t)) for t in a] for k, y in rows]
    c = [FRESH * .8, FRESH, LIME * .85, LIME, lin((150, 84, 70))]
    C = [[c[j] * (1.18 if q % 4 == 0 and 0 < j < 3 else 1) for q in range(seg)] for j in range(5)]
    N = [[(0, 1, 0) if j < 3 else (-math.cos(t), .5, -math.sin(t)) for t in a] for j in range(5)]
    m.add(np.array(V).reshape(-1, 3), np.array(N).reshape(-1, 3), np.array(C).reshape(-1, 3),
          [v for j in range(4) for q in range(seg - 1) for v in (j * seg + q, j * seg + q + 1, (j + 1) * seg + q + 1, j * seg + q, (j + 1) * seg + q + 1, (j + 1) * seg + q)])
    p, n, c, i, uv = m.arrays(); return p, n / np.linalg.norm(n, axis=1, keepdims=True), c, i, uv


def lotus(color):
    m = Mesh(); eye = lin((244, 200, 70))
    for ring, (n, e, L) in enumerate([(9, .35, .17), (8, .85, .15), (6, 1.2, .12)]):
        for k in range(n):
            Q, T = arc((0, .03, 0), k * 2 * math.pi / n + ring * .35, e, e + .35, L, 3); blade(m, Q, T, [.015, .035, .032, .002], color * 1.1, color * (.7 + .15 * ring), fold=.5)
    m.lathe((0, .03, 0), [(.0, .07), (.03, .07), (.02, 0)], eye, 8); p, n, c, i, uv = m.arrays(); return p, n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-9), c, i, uv


def reeds(rng, n=30, height=1.7):
    m = Mesh()
    for k in range(n):
        a = rng.random() * 6.28; r = .2 * math.sqrt(rng.random()); Q, T = arc((r * math.cos(a), 0, r * math.sin(a)), a, 1.5, 1.2, height * (.7 + .4 * rng.random()), 3); m.tube(Q, .007, GREEN, 3, FRESH)
        for j in range(12):  # papyrus: a tuft of threads
            b = j * 2.4; P2, T2 = arc(Q[-1], b, 1.0, -.5, .2, 2); blade(m, P2, T2, [.003, .006, .001], FRESH, LIME, fold=0)
    return shaded(m, height, .5)


def hanging(rng, color):
    """A basket on three chains with trailing stems; its hook is at y 0."""
    m = Mesh(); y = -1.0
    m.lathe((0, y, 0), [(.0, -.2), (.13, -.17), (.22, -.05), (.25, .03)], BARK * .7, 12)
    for k in range(3): m.tube([(.24 * math.cos(k * 2.09), y, .24 * math.sin(k * 2.09)), (0, 0, 0)], .005, lin((60, 60, 56)), 3)
    for k in range(34):
        az = k * 2.39996; Q, T = arc((.12 * math.cos(az), y + .03, .12 * math.sin(az)), az, .9 - .5 * (k % 3) / 2, -1.45, .4 + .55 * rng.random(), 6)
        pinnate(m, Q, T, .09, .024, GREEN * (.8 + .5 * rng.random()), LIME, pairs=9, lean=.3, droop=.2)
        if k % 2: flower(m, Q[3] + [0, .02, 0], np.array([math.cos(az), .7, math.sin(az)]), .05, color * (.85 + .3 * rng.random()), lin((250, 226, 130)))
    p, n, c, i, uv = m.arrays(); return p, n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-9), c, i, uv


# ------------------------------------------------------------------ where everything stands

def inside_ring(x, z, ring):
    hit = False
    for (ax, az), (bx, bz) in zip(ring, ring[1:] + ring[:1]):
        if (az > z) != (bz > z) and x < (bx - ax) * (z - az) / (bz - az) + ax: hit = not hit
    return hit


def bed_ring(bed, n=40):
    if 'poly' in bed: return [tuple(p) for p in bed['poly']]
    cx, cz, rx, rz = bed['ellipse']
    return [(cx + rx * math.cos(t), cz + rz * math.sin(t)) for t in np.arange(n) * 2 * math.pi / n]


def edge_distance(x, z, ring):
    best = 1e9
    for (ax, az), (bx, bz) in zip(ring, ring[1:] + ring[:1]):
        dx, dz = bx - ax, bz - az; t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); best = min(best, math.hypot(x - ax - dx * t, z - az - dz * t))
    return best


def plants(plan, solids):
    rng = np.random.default_rng(1879); R = lambda: np.random.default_rng(int(rng.integers(1 << 30)))
    pink, white, violet, yellow, red, orange, coral = (lin(v) for v in ((226, 92, 150), (244, 240, 232), (140, 84, 190), (246, 200, 50), (206, 38, 40), (240, 122, 32), (244, 128, 108)))
    pool = lambda make, n: [make(R()) for _ in range(n)]
    P = dict(palm=[palm(R(), h) for h in (9.6, 7.4, 6.0)], small_palm=[palm(R(), 1.55, 12, 1.35)], fan=pool(fan_palm, 2), treefern=[tree_fern(R(), h) for h in (2.5, 1.7)], fern=pool(fern, 3), banana=[banana(R(), 8, h) for h in (3.0, 2.2)],
             monstera=pool(monstera, 2), brom=[bromeliad(R(), c) for c in (red, orange, pink)], orchid=[orchid(R(), c) for c in (pink, white, violet, yellow)], bird=pool(strelitzia, 2),
             croton=[croton(R(), c) for c in ([yellow * .6, GREEN, red * .6], [orange * .7, DEEP * 1.4, yellow * .7])], bush=[bloom_bush(R(), c) for c in (pink, white, red, yellow, violet, coral)],
             mat=[grass_mat(R()), grass_mat(R(), FRESH), grass_mat(R(), DEEP * 1.5)], reeds=pool(reeds, 1), basket=[hanging(R(), c) for c in (pink, coral, violet, white)], pad=[lily_pad()], lotus=[lotus(c) for c in (pink, white)])
    kinds = [m for kit in P.values() for m in kit]; first = {}; at = []
    for kind, kit in P.items(): first[kind] = sum(len(P[k]) for k in first)
    def stand(n, x, y, z, turn, size, tone): at.append([n] + [round(float(v), 3) for v in (x, y, z, turn, size, tone)])
    floor = plan['floor']; soil = floor + plan['curb'] - .06
    points = [(k if isinstance(k, tuple) else k.arrays())[0][::3] for k in kinds]
    def held(n, x, y, z, turn, size):
        """The plant's turn and size with its leaves under the glass: turned, then made smaller until none go through it."""
        p = points[n]; p = p[p[:, 1] > .1]
        while size > .3:
            for k in range(6):
                a = turn + k * 1.047; c, s = math.cos(a), math.sin(a)
                q = np.stack([x + (p[:, 0] * c + p[:, 2] * s) * size, y + p[:, 1] * size, z + (p[:, 2] * c - p[:, 0] * s) * size], 1)
                if np.logical_or.reduce([(q @ ns.T <= ds - .08 * (np.abs(ns[:, 1]) < .99) + 1e-6).all(1) for ns, ds in solids]).all(): return a, size
            size *= .93
        return turn, size
    def set_(kind, x, z, y=soil, size=1.0, which=None):
        kit = P[kind]; k = int(rng.integers(len(kit))) if which is None else which % len(kit)
        n = first[kind] + k; turn, size = rng.random() * 6.28, size * (.88 + .24 * rng.random())
        if kind != 'basket': turn, size = held(n, x, y, z, turn, size)
        stand(n, x, y, z, turn, size, .9 + .2 * rng.random())
    def scatter(bed, kind, count, gap, inset, size=1.0, taken=None, tries=60):
        ring = bed_ring(bed); xs, zs = zip(*ring); taken = [] if taken is None else taken
        for _ in range(count):
            for _ in range(tries):
                x, z = rng.uniform(min(xs), max(xs)), rng.uniform(min(zs), max(zs))
                if inside_ring(x, z, ring) and edge_distance(x, z, ring) >= inset and all(math.hypot(x - a, z - b) >= (gap + g) / 2 for a, b, g in taken):
                    set_(kind, x, z, size=size); taken.append((x, z, gap)); break
        return taken
    beds = {b['id']: b for b in plan['beds']}
    # the lowland tropics: tall palms in the round bed, bananas and big leaves in the corners
    b = beds['palms']
    for k, (x, z) in enumerate([(-2.2, -1.6), (-.6, -3.0), (-3.3, -3.1)]): set_('palm', x, z, which=k)
    t = [(-2.2, -1.6, .5), (-.6, -3.0, .5), (-3.3, -3.1, .5)]
    scatter(b, 'monstera', 6, 1.3, .75, taken=t); scatter(b, 'fan', 3, 1.4, .8, taken=t); scatter(b, 'brom', 14, .5, .3, taken=t); scatter(b, 'fern', 12, .5, .3, .8, taken=t); scatter(b, 'mat', 60, .26, .12, 1.3, taken=t)
    for name in ('corner-0', 'corner-1', 'corner-2', 'corner-3'):
        t = scatter(beds[name], 'banana', 2, 1.6, .5); scatter(beds[name], 'fan', 1, 1.0, .5, taken=t); scatter(beds[name], 'fern', 8, .5, .25, taken=t); scatter(beds[name], 'mat', 26, .26, .12, 1.4, taken=t)
    b = beds['north']; t = scatter(b, 'banana', 3, 2.0, .6); scatter(b, 'bird', 3, 1.3, .5, taken=t); scatter(b, 'croton', 5, .7, .35, taken=t); scatter(b, 'fern', 8, .5, .25, taken=t); scatter(b, 'mat', 30, .26, .12, 1.4, taken=t)
    # the highland tropics: tree ferns with orchids at their feet; the potted plants: palms, crotons, flowers
    for name, b in beds.items():
        if name.startswith('east-'):
            t = scatter(b, 'treefern', 2, 2.4, 1.2); scatter(b, 'monstera', 1, 1.4, 1.0, taken=t); scatter(b, 'orchid', 13, .55, .28, 1.15, taken=t); scatter(b, 'fern', 12, .6, .3, taken=t); scatter(b, 'mat', 46, .3, .14, 1.4, taken=t)
        elif name.startswith('west-'):
            t = scatter(b, 'small_palm', 2, 2.2, 1.1); scatter(b, 'bird', 1, 1.5, .8, taken=t); scatter(b, 'croton', 6, .8, .45, taken=t); scatter(b, 'bush', 7, .8, .45, .8, taken=t); scatter(b, 'fern', 6, .6, .3, taken=t); scatter(b, 'mat', 42, .3, .14, 1.4, taken=t)
        elif name in ('pond-wall', 'pond-south', 'pond-north'):
            t = scatter(b, 'reeds', 5 if 'wall' in name else 2, 1.9, .4); scatter(b, 'fern', 10 if 'wall' in name else 4, .6, .3, taken=t); scatter(b, 'orchid', 5, .6, .3, taken=t); scatter(b, 'mat', 34 if 'wall' in name else 14, .3, .14, 1.4, taken=t)
        elif name.startswith('flowers-'):
            t = scatter(b, 'bird', 4 if 'wall' in name else 1, 1.6, .4); scatter(b, 'bush', 13 if 'wall' in name else 5, .75, .4, .85, taken=t); scatter(b, 'mat', 34 if 'wall' in name else 14, .3, .14, 1.4, taken=t)
        elif name.startswith('hall-'):
            t = scatter(b, 'small_palm', 1, 2.0, .6, .95); scatter(b, 'croton', 3, .8, .4, taken=t); scatter(b, 'bush', 4, .8, .42, .8, taken=t); scatter(b, 'fern', 5, .5, .28, taken=t); scatter(b, 'mat', 24, .3, .14, 1.4, taken=t)
    # the flower show: bands of one color round the oval, orchids and a palm on top
    cx, cz, rx, rz = beds['flowers']['ellipse']
    for ring, (f, which, n) in enumerate([(.86, 1, 30), (.64, 0, 22), (.42, 4, 14)]):
        for k in range(n):
            a = (k + ring * .5) * 2 * math.pi / n; set_('bush', cx + rx * f * math.cos(a), cz + rz * f * math.sin(a), soil + .1 * ring, .72, which if k % 6 else 3)
    for z in (-9.4, -6.6, -3.8): set_('bird' if z != -6.6 else 'small_palm', cx, z, soil + .2)
    scatter(beds['flowers'], 'mat', 60, .3, .12, 1.3)
    # the pond: giant pads, smaller ones, open flowers
    cx, cz, rx, rz = beds['pond']['ellipse']; water = floor + plan['curb'] - .1
    pads = [(-.9, -3.9, 1), (.95, -2.4, 1.05), (-.85, -.6, 1.12), (1.0, 1.0, .95), (-.6, 2.5, 1.05), (.75, 3.9, .8), (.6, -4.6, .55), (-1.6, 1.0, .5), (0, -1.9, .42), (1.75, -.6, .5), (.1, 4.9, .45), (-1.2, 4.1, .5)]
    for x, z, s in pads: stand(first['pad'], cx + x, water, cz + z, rng.random() * 6.28, s, .85 + .3 * rng.random())
    for k, (x, z) in enumerate([(.1, -3.2), (.15, .2), (.2, 2.0), (-.35, -5.2), (1.7, 2.5), (-1.9, -2.2), (-.35, 3.75)]): stand(first['lotus'] + k % 2, cx + x, water, cz + z, k, 1.5, 1)
    # baskets hang along the wings and round the flower show
    for xs in ((-25.2, -22.5, -16.5, -13.8), (9.6, 12.3, 18.0, 20.7)):
        for k, x in enumerate(xs): set_('basket', x, -5.15 if k % 2 else .35, 4.15, 1, k)
    for k, z in enumerate((-13.5, -9.0, -4.2, .4)):
        for side in (-1, 1): set_('basket', 29.3 + side * 3.3, z, 4.2, 1, k)
    return [k if isinstance(k, tuple) else k.arrays() for k in kinds], at


# ------------------------------------------------------------------ the house

PROFILE = [(math.cos(math.pi * k / 14), math.sin(math.pi * k / 14)) for k in range(15)]


def octagon(cx, cz, hx, hz, c):
    return [(cx + x, cz + z) for x, z in [(-hx + c, -hz), (-hx, -hz + c), (-hx, hz - c), (-hx + c, hz), (hx - c, hz), (hx, hz - c), (hx, -hz + c), (hx - c, -hz)]]


def tiles(size=512):
    """Worn stone flags for the paths: warm grey, 4 x 4 a repeat, in running bond."""
    y, x = np.mgrid[0:size, 0:size] / size * 4; row = np.floor(y); u = x + .5 * (row % 2); col = np.floor(u) % 4
    d = np.minimum(np.minimum(u % 1, 1 - u % 1), np.minimum(y % 1, 1 - y % 1)); tone = (np.abs(np.sin((row * 7 + col * 13 + 3) * 12.9898) * 43758.5) % 1) - .5
    n = K.noise(size, 5, 1.6) * .035 + K.noise(size, 9, .8) * .025
    k = (1 + .16 * tone + n) * (1 - .55 * np.exp(-(d / .018) ** 2)); k = k * (1 - .12 * np.exp(-(d / .09) ** 2))
    return np.stack([k * 146, k * (134 + 6 * tone), k * 114], -1)


def panes(size=128):
    """The whitewash with the light behind it: bright panes, dark bars between them. One repeat is one 1.35 m bay."""
    y, x = np.mgrid[0:size, 0:size] / size; img = np.full((size, size, 3), (232., 238., 226.))
    cell = np.floor(x * 9) * 7 + np.floor(y * 10) * 13; img *= (1 + .06 * ((np.abs(np.sin(cell * 12.9898) * 43758.5) % 1) - .5))[..., None]
    for k in range(9): img[np.abs(x - k / 9) < .006] *= .82
    for k in range(10): img[np.abs(y - k / 10) < .005] *= .9
    for k in range(3): img[np.abs((x - k / 3 + .5) % 1 - .5) < .026] = (120, 124, 116)
    return img


def build(plan, lining, solids, path):
    w = GlbWriter(); g = w.gltf; floor = plan['floor']; curb = floor + plan['curb']
    def image(name, pixels):
        g.setdefault('images', []).append({'name': name, 'bufferView': w._view(K.png(pixels), None), 'mimeType': 'image/png'}); g.setdefault('textures', []).append({'source': len(g['images']) - 1}); return len(g['textures']) - 1
    def material(name, rough=.85, metal=0., texture=None, two=False):
        m = w.material(name, (1, 1, 1, 1), rough, metal, two)
        if texture is not None: g['materials'][m]['pbrMetallicRoughness']['baseColorTexture'] = {'index': texture}
        return m
    def write(name, arrays, mat, uv=False):
        p, n, c, i, t = arrays; n = n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-9)
        n4 = np.concatenate([np.round(n * 127), np.zeros((len(n), 1))], 1); c4 = np.concatenate([np.clip(c, 0, 1) * 255 + .5, np.full((len(c), 1), 255)], 1)
        acc = lambda a, comp, typ, dtype: (g['accessors'].append({'bufferView': w._view(a.astype(dtype).tobytes(), ARRAY_BUFFER), 'componentType': comp, 'count': len(a), 'type': typ, 'normalized': True}), len(g['accessors']) - 1)[1]
        # normals and colours as bytes (KHR_mesh_quantization): half the size of floats
        nv = acc(n4, BYTE, 'VEC3', 'i1'); g['bufferViews'][g['accessors'][nv]['bufferView']]['byteStride'] = 4
        attrs = {'POSITION': w.accessor(p.astype(np.float32), FLOAT, ARRAY_BUFFER, minmax=True), 'NORMAL': nv, 'COLOR_0': acc(c4, UBYTE, 'VEC4', 'u1')}
        if uv: attrs['TEXCOORD_0'] = w.accessor(t, FLOAT, ARRAY_BUFFER)
        ids = w.accessor(i, 5123 if len(p) < 65536 else 5125, 34963)
        g['meshes'].append({'name': name, 'primitives': [{'attributes': attrs, 'indices': ids, 'material': mat, 'mode': 4}]}); w.node(name, mesh=len(g['meshes']) - 1, root=True); return len(i) // 3
    g['extensionsUsed'] = ['KHR_mesh_quantization']; g['extensionsRequired'] = ['KHR_mesh_quantization']
    white = lin((240, 238, 226)); iron = lin((222, 222, 210)); stone = lin((160, 142, 122)); soil = lin((52, 38, 28)); wood = lin((126, 84, 52)); green = lin((36, 62, 46)); clay = lin((178, 98, 66))
    # the bright side of the whitewash, a hand's width inside the panes
    m = Mesh()
    for pts, uv, n, (cx, cy, cz) in lining:
        mid = pts.mean(0); toward = np.array([0 if cx is None else cx - mid[0], cy - mid[1], cz - mid[2]]); n = n if n @ toward > 0 else -n
        q = pts + n * .06; ids = [v for k in range(1, len(q) - 1) for v in (0, k, k + 1)]
        if np.cross(q[1] - q[0], q[2] - q[0]) @ n < 0: ids = ids[::-1]
        m.add(q, [n] * len(q), (1, 1, 1), ids, uv)
    counts = {'lining': write('lining', m.arrays(), material('Bright whitewash', .9, texture=image('panes', panes())), True)}
    # floor: each room's plan, kept apart by a hair so that none of them shimmers
    m = Mesh(); r = plan['rooms']; x0, x1, z0, z1 = r['galleries']
    clip = lambda ring, keep: [p for a, b in zip(ring, ring[1:] + ring[:1]) for p in ([a] if keep(a) >= 0 else []) + ([tuple(np.array(a) + (np.array(b) - np.array(a)) * keep(a) / (keep(a) - keep(b)))] if (keep(a) >= 0) != (keep(b) >= 0) else [])]
    def slab(ring):
        P = [(x, floor, z) for x, z in ring]; ids = [v for k in range(1, len(P) - 1) for v in (0, k, k + 1)]
        if np.cross(np.subtract(P[1], P[0]), np.subtract(P[2], P[0]))[1] < 0: ids = ids[::-1]
        m.add(P, [(0, 1, 0)] * len(P), (1, 1, 1), ids, [(x / 2.4, z / 2.4) for x, z in ring])
    slab([(x0, z0), (x0, z1), (x1, z1), (x1, z0)])
    for name in ('rotunda', 'vestibule', 'pond', 'flowers'):
        ring = octagon(*r[name]); front = clip(ring, lambda p: z0 - p[1]); back = clip(ring, lambda p: p[1] - z1)
        if name == 'vestibule': front = clip(ring, lambda p: r['rotunda'][1] - r['rotunda'][3] - p[1])
        for part in (front, back if name != 'vestibule' else []):
            if len(part) > 2: slab(part)
        if name in ('pond', 'flowers'):  # the strip beyond the wing's end wall
            s = 1 if name == 'flowers' else -1; edge = x1 if s > 0 else x0; slab(clip(clip(clip(ring, lambda p: s * (p[0] - edge)), lambda p: p[1] - z0), lambda p: z1 - p[1]))
    d = plan['door']; slab([(d['x'] - d['half'] - .1, d['z'] - .1), (d['x'] - d['half'] - .1, d['z']), (d['x'] + d['half'] + .1, d['z']), (d['x'] + d['half'] + .1, d['z'] - .1)])
    counts['floor'] = write('floor', m.arrays(), material('Path flags', .8, texture=image('flags', tiles())), True)
    # beds: a stone kerb round dark soil that rises a little to the middle
    m = Mesh()
    for bed in plan['beds']:
        ring = bed_ring(bed); area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1])); ring = ring if area > 0 else ring[::-1]
        P = np.array(ring); prev, nxt = np.roll(P, 1, 0), np.roll(P, -1, 0); e0 = P - prev; e1 = nxt - P
        n0 = np.stack([e0[:, 1], -e0[:, 0]], 1); n1 = np.stack([e1[:, 1], -e1[:, 0]], 1); n0 /= np.linalg.norm(n0, axis=1, keepdims=True); n1 /= np.linalg.norm(n1, axis=1, keepdims=True)
        out = (n0 + n1); out /= (np.sum(out * n0, 1, keepdims=True)); inner = P - out * .16; lip = P + out * .03
        for k in range(len(P)):
            j = (k + 1) % len(P); a, b = P[k], P[j]; v = lambda q, y: (q[0], y, q[1]); tone = stone * (.9 + .2 * ((k * 7) % 5) / 4)
            m.add([v(a, floor), v(b, floor), v(b, curb - .07), v(a, curb - .07)], [(n1[k][0], .1, n1[k][1])] * 4, np.stack([tone * .5, tone * .5, tone, tone]), [0, 2, 1, 0, 3, 2])
            m.quad(v(lip[k], curb - .07), v(lip[k], curb), v(lip[j], curb), v(lip[j], curb - .07), tone * 1.15)
            m.quad(v(lip[k], curb), v(inner[k], curb), v(inner[j], curb), v(lip[j], curb), tone * 1.3)
            m.quad(v(inner[k], curb - .3), v(inner[j], curb - .3), v(inner[j], curb), v(inner[k], curb), tone * .6)
        if not bed.get('water'):
            c = inner.mean(0); V = [(c[0], curb + .02, c[1])] + [(q[0], curb - .06, q[1]) for q in inner]; n = len(inner)
            m.add(V, [(0, 1, 0)] * (n + 1), soil, [v for k in range(n) for v in (0, 1 + k, 1 + (k + 1) % n)][::-1])
    # benches between the beds of the wings
    for x, z, turn in plan['benches']:
        s = 1 if turn == 0 else -1
        for k in range(4): m.box(x, z + s * (-.16 + .11 * k), 1.6, .085, floor + .42, floor + .455, wood * (.9 + .06 * k))
        for k in range(3): m.box(x, z - s * (.24 + .02 * k), 1.6, .03, floor + .54 + .12 * k, floor + .63 + .12 * k, wood)
        for sx in (-.66, .66):
            m.box(x + sx, z - s * .23, .05, .05, floor, floor + .88, green); m.box(x + sx, z + s * .17, .05, .05, floor, floor + .42, green); m.box(x + sx, z - s * .03, .05, .42, floor + .38, floor + .42, green)
    # clay pots with ferns stand along the hall and by the wings (against the columns, out of the path)
    for x, z in plan['columns']: m.lathe((x, floor, z), [(.0, .0), (.17, .0), (.17, .1), (.1, .16), (.1, .2)], stone, 10)
    counts['ground'] = write('ground', m.arrays(), material('Beds and benches', .92, two=True))
    # the white timber and iron that carries the glass
    m = Mesh()
    for x, z in plan['columns']: m.tube([(x, floor, z), (x, floor + 4, z), (x, 7.95, z)], [.085, .07, .065], iron, 10); m.lathe((x, 7.5, z), [(.07, 0), (.09, .05), (.09, .12), (.2, .38), (.24, .45)], white, 10)
    drum = octagon(-2, -2, 6.35, 6.35, 3.72)
    for (ax, az), (bx, bz) in zip(drum, drum[1:] + drum[:1]):
        at = lambda s, y, px, pz: (-2 + (px + 2) * s, y, -2 + (pz + 2) * s)
        m.tube([at(.985, 8.0, ax, az), at(.985, 8.0, bx, bz)], .13, white, 6); m.tube([at(.96, 9.9, ax, az), at(.96, 9.9, bx, bz)], .09, white, 6)
        for px, pz, wide in ((ax, az, .07), ((ax + bx) / 2, (az + bz) / 2, .04)): m.tube([at(s, y, px, pz) for y, s in [(8.0, .98), (10.1, .98), (11.6, .975), (13.1, .84), (14.3, .63), (15.2, .32), (15.7, .08)]], wide, white, 6)
        # arches of open ironwork between the columns
        n = 10; pts = [((ax + (bx - ax) * k / n), 6.75 + 1.05 * math.sin(math.pi * k / n) ** .6, az + (bz - az) * k / n) for k in range(n + 1)]; m.tube([at(.985, y, x, z) for x, y, z in pts], .035, white, 5)
    def arch(x, wide):
        m.tube([(x, floor, -7.5), (x, 2.5, -7.5)] + [(x, 2.5 + 2.02 * s, -2.4 - 5.08 * c) for c, s in PROFILE[1:-1]] + [(x, 2.5, 2.7), (x, floor, 2.7)], wide, white, 6)
    for x in np.concatenate([np.linspace(-26.4, -12.6, 6), np.linspace(8.6, 22.0, 6)]): arch(x, .045)
    for x in (-27.75, -10.95, 6.95, 23.55): arch(x, .1); m.tube([(x, 3.2, -6.95), (x, 3.2, 2.15)], .04, white, 6)
    for z in (-7.3, -2.4, 2.5):  # rails along the wings; the baskets hang from the two at the sides
        for a, b in ((-27.7, -11.0), (7.0, 23.5)): m.tube([(a, 2.55 if z != -2.4 else 4.5, z), (b, 2.55 if z != -2.4 else 4.5, z)], .035, white, 5)
    for z in (-5.15, .35):
        for a, b in ((-27.7, -11.0), (7.0, 23.5)): m.tube([(a, 4.17, z), (b, 4.17, z)], .02, white, 4)
    for cx in (-33.5, 29.3):
        ring = octagon(cx, -6.6, 5.6, 10.7, 2.0)
        for (ax, az) in ring:
            m.tube([(ax, floor, az), (ax, 2.95, az)] + [(cx + (ax - cx) * s, y, -6.6 + (az + 6.6) * s) for y, s in ((4.4, .82), (5.5, .52), (5.95, .25))], .055, white, 6)
        for s, y in ((.985, 2.95), (.82, 4.4), (.52, 5.5)):
            pts = [(cx + (x - cx) * s, y, -6.6 + (z + 6.6) * s) for x, z in ring]
            for a, b in zip(pts, pts[1:] + pts[:1]):
                if y > 3 or not (abs(a[0] - b[0]) < .01 and (a[0] - cx) * (-2 - cx) > 0): m.tube([a, b], .04, white, 5)
        for z in (-13.5, -9.0, -4.2, .4): m.tube([(cx - 4.2, 4.22, z), (cx + 4.2, 4.22, z)], .025, white, 4)
    for z in (-17.2, -14.3, -11.4): m.tube([(-5.95, floor, z), (-5.95, 3.6, z), (-5.2, 4.9, z), (-4.4, 5.45, z), (.4, 5.45, z), (1.2, 4.9, z), (1.95, 3.6, z), (1.95, floor, z)], .05, white, 6)
    counts['frame'] = write('frame', m.arrays(), material('White ironwork', .55))
    # round lamps on the frame, for the evening
    m = Mesh(); globe = [(.0, -.13), (.075, -.1), (.12, -.03), (.12, .03), (.075, .1), (.0, .13)]
    spots = [(x, 4.05, -2.4) for x in (-25, -19.4, -13.8, 9.9, 15.2, 20.6)] + [(x, 6.5, z) for x, z in plan['columns']] + [(cx, 4.7, z) for cx in (-33.5, 29.3) for z in (-12, -6.6, -1.2)] + [(-2, 4.7, z) for z in (-16, -12.8)]
    for x, y, z in spots: m.lathe((x, y, z), globe, (1, 1, 1), 10)
    counts['lamps'] = write('lamps', m.arrays(), material('Globe lamps', .4))
    m = Mesh(); ring = bed_ring(next(b for b in plan['beds'] if b.get('water'))); y = curb - .1; cx, cz = np.mean(ring, 0); n = len(ring)
    m.add([(cx, y, cz)] + [(x, y, z) for x, z in ring], [(0, 1, 0)] * (n + 1), lin((30, 52, 44)), [v for k in range(n) for v in (0, 1 + (k + 1) % n, 1 + k)])
    counts['water'] = write('water', m.arrays(), material('Pond water', .06))
    leaf = material('Hothouse leaves', .62, two=True)
    kinds, at = plants(plan, solids)
    for n, arrays in enumerate(kinds): counts[f'plant:{n}'] = write(f'plant:{n}', arrays, leaf)
    w.node('planting', extras={'at': at}, root=True)
    print('planted', len(at), 'triangles', sum(counts[f'plant:{a[0]}'] for a in at))
    w.write(path); print('inside', sum(counts.values()), counts)
