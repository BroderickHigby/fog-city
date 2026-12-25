"""The pictures of the de Young's galleries: all of them drawn here, none copied from a painting.

    python3 assets/blender/lib/de_young_art.py      (numpy and Pillow; about a minute)

writes assets/blender/data/de-young-art.json (title, room, place in the atlas, size on the wall). The atlas itself is
drawn by atlas() straight into the model (models/de_young_inside.py). Each picture is a scene of tones and shapes, then painted over with brush strokes, large to small.
"""
import json
import math
import os
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), "data")
ATLAS = 2048


def rgb(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float) / 255


def ramp(t, stops):
    """Colour at t (0..1) along [(t, '#hex'), ...]"""
    ts = [s[0] for s in stops]
    cs = np.array([rgb(s[1]) for s in stops])
    return np.stack([np.interp(t, ts, cs[:, k]) for k in range(3)], -1)


def cloud(w, h, rng, beta=2.2, sx=1.0, sy=1.0):
    """Soft noise, finer across by sx and finer up and down by sy (a sky of long flat clouds: sy over 1)."""
    fy, fx = np.fft.fftfreq(h)[:, None] * h * sx, np.fft.fftfreq(w)[None] * w * sy
    f = np.hypot(fx * h / w, fy)
    f[0, 0] = 1
    a = np.fft.ifft2(np.exp(2j * np.pi * rng.random((h, w))) / np.maximum(f, 1) ** beta).real
    return (a - a.mean()) / a.std()


def ridge(w, rng, base, amp, rough=1.6):
    f = np.arange(w)
    y = sum(np.sin(f / w * 2 * np.pi * k * .5 + rng.random() * 7) / k ** rough * (rng.random() + .4) for k in range(1, 60))
    return base + amp * y / np.abs(y).max()


class Scene:
    def __init__(s, w, h, seed):
        s.w, s.h, s.rng = w, h, np.random.default_rng(seed)
        s.y, s.x = np.mgrid[0:h, 0:w]
        s.u, s.v = s.x / w, s.y / h
        s.im = np.zeros((h, w, 3))

    def mix(s, mask, col):
        m = np.clip(mask, 0, 1)[..., None]
        s.im = s.im * (1 - m) + (col if np.ndim(col) == 3 else np.asarray(col)) * m

    def sky(s, stops, horizon=.6, clouds=.5, lit="#fff0d8", dark=None, beta=1.7):
        s.im = ramp(np.clip(s.v / horizon, 0, 1), stops)
        c = cloud(s.w, s.h, s.rng, beta, 1, 3.2)
        s.mix(np.clip((c - .3) * .9, 0, 1) * clouds * np.clip(1.25 - s.v / horizon, 0, 1), rgb(lit))
        if dark:
            s.mix(np.clip((-c - .5) * .7, 0, 1) * clouds, rgb(dark))

    def sun(s, u, v, r, col="#fff3cf", glow=.8, spread=.25):
        d = np.hypot((s.u - u) * s.w / s.h, s.v - v)
        s.mix(np.exp(-(d / spread) ** 1.3) * glow, rgb(col))
        s.mix((r - d) * s.h * .6, rgb("#fffbe8"))

    def hills(s, base, amp, top, foot, rough=1.6, snow=None, tex=.10):
        y = ridge(s.w, s.rng, base, amp, rough)[None]
        m = (s.v - y) * s.h
        t = np.clip((s.v - y) / max(.02, 1 - base), 0, 1)
        side = cloud(s.w, s.h, s.rng, 1.5, 1.6, 1)
        c = ramp(t, [(0, top), (1, foot)]) * (1 + tex * side[..., None])
        if snow:
            k = np.clip(.8 + side * .9 - (s.v - y) / (amp * 1.1), 0, 1)[..., None]
            c = c * (1 - k) + rgb(snow) * (1 + .12 * side[..., None]) * k
        s.mix(m, c)
        return y

    def water(s, line, near, shine=.6, ripple=.03):
        """Below `line` (0..1): the picture above, turned over, darkened and broken by ripples."""
        k = int(line * s.h)
        for y in range(k, s.h):
            d = y - k
            src = max(0, k - 1 - int(d * (k / max(1, s.h - k)) * .9))
            off = (np.sin(d * .9 + s.x[0] * .05) + np.sin(d * .37 + s.x[0] * .021 + 2)) * ripple * s.w * d / s.h
            row = s.im[src, np.clip(s.x[0] + off.astype(int), 0, s.w - 1)]
            s.im[y] = row * shine + rgb(near) * (1 - shine)
        n = cloud(s.w, s.h, s.rng, .9, .25, 3)
        s.mix((s.v > line) * np.clip(n - 1.1, 0, 1) * .5, rgb("#ffffff") * .9)

    def ground(s, line, top, foot, tex=.16):
        t = np.clip((s.v - line) / (1 - line), 0, 1)
        n = cloud(s.w, s.h, s.rng, 1.2, .5, 1.6)
        s.mix((s.v - line) * s.h, ramp(t, [(0, top), (1, foot)]) * (1 + tex * n[..., None]))

    def draw(s, f):
        img = Image.fromarray((np.clip(s.im, 0, 1) * 255).astype(np.uint8))
        f(ImageDraw.Draw(img), s.w, s.h, s.rng)
        s.im = np.asarray(img, float) / 255

    def fog(s, v, thick, col, amount=.8):
        n = cloud(s.w, s.h, s.rng, 1.9, .6, 2.5)
        s.mix(np.exp(-((s.v - v + n * thick * .3) / thick) ** 2) * amount, rgb(col))


def hexes(c):
    return tuple(int(c[i:i + 2], 16) for i in (1, 3, 5))


def pine(d, x, y, h, col, rng):
    d.line([(x, y), (x, y - h)], fill=hexes("#2a2018"), width=max(1, int(h / 30)))
    n = 13
    for i in range(n):
        t = i / n
        r = h * .20 * (1 - t) ** .8 * (.75 + .5 * rng.random())
        yy = y - h * (.14 + .86 * t)
        k = .75 + .5 * rng.random()
        c = tuple(min(255, int(v * k)) for v in hexes(col))
        d.polygon([(x - r, yy + r * .35), (x, yy - h * .10), (x + r, yy + r * .35), (x, yy + r * .1)], fill=c)


def oak(d, x, y, h, col, rng, trunk="#3a2a1c"):
    d.line([(x, y), (x - h * .04, y - h * .5)], fill=hexes(trunk), width=max(2, int(h / 14)))
    d.line([(x - h * .03, y - h * .35), (x + h * .22, y - h * .62)], fill=hexes(trunk), width=max(1, int(h / 26)))
    for i in range(70):
        a, r = rng.random() * 6.28, rng.random() ** .6
        cx, cy = x + math.cos(a) * r * h * .42, y - h * .68 + math.sin(a) * r * h * .26
        q = h * (.05 + .06 * rng.random())
        k = 1.25 - .6 * (cy - (y - h)) / (h * .6) + .2 * rng.random()
        d.ellipse([cx - q, cy - q * .7, cx + q, cy + q * .7], fill=tuple(int(max(0, min(255, v * k))) for v in hexes(col)))


# ---- the scenes ------------------------------------------------------------------------------------

def sierra(s, sky, mt, snow, near, tree, lake=True, sunat=None):
    s.sky(sky, .55, .6)
    if sunat:
        s.sun(*sunat, .025, glow=.9, spread=.3)
    s.hills(.36, .22, mt[0], mt[1], 1.25, snow)
    s.hills(.50, .08, mt[1], mt[2], 1.4)
    if lake:
        s.water(.62, near, .72)
    else:
        s.ground(.62, mt[2], near)
    s.hills(.93, .05, near, near, 1.5, tex=.25)

    def f(d, w, h, rng):
        for x in sorted(rng.random(9) * w, key=lambda q: -abs(q - w / 2)):
            e = abs(x / w - .5) * 2
            if e > .35:
                pine(d, x, h * (.90 + .08 * e), h * (.22 + .42 * e), tree, rng)
    s.draw(f)


def coast(s, sky, sea, rock, sunat=None, foam=.7):
    s.sky(sky, .5, .7)
    if sunat:
        s.sun(*sunat, .02, spread=.28)
    top = s.im.copy()
    s.water(.48, sea, .45, .01)
    n = cloud(s.w, s.h, s.rng, 1.0, .3, 4)
    s.mix((s.v > .5) * np.clip(n - .8 + (s.v - .75), 0, 1) * foam, rgb("#f3f4ee"))
    side = 1 if s.rng.random() < .5 else -1
    uu = s.u if side > 0 else 1 - s.u
    edge = ridge(s.h, s.rng, .34, .1)[:, None] + (s.v - .35) * .42
    tex = cloud(s.w, s.h, s.rng, 1.1, 2.4, .8)
    cliff = ramp(np.clip((s.v - .25) / .7, 0, 1), [(0, rock[0]), (.4, rock[1]), (1, rock[2])]) * (1 + .22 * tex[..., None])
    s.mix(((edge - uu) * s.w) * (s.v > .27 + uu * .3) , cliff)
    s.mix(np.exp(-((uu - edge) / .03) ** 2) * (s.v > .55) * .8, rgb("#f6f6f0"))
    del top


def bridge(s, sky, tower, fogc, sea="#3f5a63", night=False):
    s.sky(sky, .7, .5)
    s.hills(.58, .07, "#6d6a58" if not night else "#1c2630", "#4b5340" if not night else "#141c24")
    s.water(.72, sea, .55)

    def f(d, w, h, rng):
        c = hexes(tower)
        dk = tuple(int(v * .7) for v in c)
        deck = h * .60
        xs = (w * .28, w * .80)
        for x, k in zip(xs, (1.0, .62)):
            a, b, th = w * .018 * k, w * .034 * k, h * .52 * k
            for sx in (-1, 1):
                d.rectangle([x + sx * b - a / 2, deck - th * .86, x + sx * b + a / 2, h * .74], fill=c if sx < 0 else dk)
            for q in (.84, .62, .40, .18):
                d.rectangle([x - b, deck - th * q, x + b, deck - th * q + h * .022 * k], fill=dk)
        pts = [(-w * .1, deck - h * .06)] + [(x_, deck - h * .035 - (h * .41) * ((x_ - w * .54) / (w * .26)) ** 2 * (1 if x_ < w * .54 else .60)) for x_ in np.linspace(xs[0], xs[1], 40)] + [(w * 1.05, deck - h * .02)]
        d.line(pts, fill=c, width=max(2, int(h / 120)))
        for x_, y_ in pts[1:-1]:
            d.line([(x_, y_), (x_, deck)], fill=dk, width=1)
        d.rectangle([0, deck, w, deck + h * .022], fill=dk)
        if night:
            for x_ in np.linspace(0, w, 26):
                d.ellipse([x_ - 2, deck - 6, x_ + 2, deck - 2], fill=(255, 214, 140))
    s.draw(f)
    s.fog(.55, .08, fogc, .75)
    s.fog(.30, .06, fogc, .45)


def valley(s, sky, fields, tree, sunat=(.7, .42)):
    s.sky(sky, .5, .6)
    s.sun(*sunat, .02, spread=.35)
    s.hills(.45, .06, fields[0], fields[1])
    s.hills(.55, .07, fields[1], fields[2])
    s.ground(.66, fields[2], fields[3], .22)

    def f(d, w, h, rng):
        for k in range(16):
            y = .56 + .42 * (k / 16) ** 1.4
            oak(d, rng.random() * w, y * h, h * (.05 + .42 * (y - .55)) * (1.2 if k > 12 else 1), tree, rng)
    s.draw(f)


def orchard(s, sky, ground, leaf, bloom):
    s.sky(sky, .45, .6)
    s.hills(.40, .06, "#8fa0ae", "#7d9180")
    s.ground(.48, ground[0], ground[1], .2)

    def f(d, w, h, rng):
        for row in range(6):
            t = row / 5
            y = h * (.52 + .44 * t ** 1.3)
            size = h * (.08 + .30 * t)
            for i in range(-1, 9 - row):
                x = w * .5 + (i - (7 - row) / 2) * size * 1.25 + (row % 2) * size * .5
                oak(d, x, y, size, leaf if rng.random() < .4 else bloom, rng)
    s.draw(f)


def city(s, sky, wall, lit, sea=None):
    s.sky(sky, .7, .5)

    def f(d, w, h, rng):
        for row in range(7):
            t = row / 6
            y0 = h * (.42 + .10 * row)
            x = -10
            while x < w:
                bw = w * (.07 + .08 * t) * (.8 + .5 * rng.random())
                hill = math.sin(x / w * 4 + row) * h * .05
                top = min(h - 2, y0 + hill - h * (.05 + .07 * rng.random()))
                k = (.62 + .5 * t) * (.85 + .3 * rng.random())
                c = tuple(int(min(255, v * k)) for v in hexes(wall[rng.integers(len(wall))]))
                d.rectangle([x, top, x + bw, h], fill=c)
                d.polygon([(x + bw, top), (x + bw * 1.15, top - 4), (x + bw * 1.15, h), (x + bw, h)], fill=tuple(int(v * .7) for v in c))
                for wy in np.arange(top + h * .025, top + h * .13, h * .05):
                    for wx in np.arange(x + bw * .2, x + bw * .8, bw * .4):
                        if rng.random() < .45:
                            d.rectangle([wx, wy, wx + bw * .14, wy + h * .018], fill=hexes(lit) if rng.random() < .35 else tuple(int(v * .5) for v in c))
                x += bw
    s.draw(f)
    s.fog(.46, .07, "#e6e3da", .7)


def ships(s, sky, sea, sail):
    s.sky(sky, .62, .7)
    s.sun(.4, .5, .02, spread=.3)
    s.water(.62, sea, .6, .015)

    def f(d, w, h, rng):
        for x, y, k in ((.66, .80, 1.0), (.27, .69, .5), (.45, .655, .28)):
            X, Y, H = x * w, y * h, h * .62 * k
            d.polygon([(X - H * .42, Y - H * .09), (X + H * .46, Y - H * .12), (X + H * .34, Y + H * .05), (X - H * .34, Y + H * .05)], fill=(58, 40, 30))
            for mx in (-.22, .02, .24):
                m = X + mx * H
                d.line([(m, Y), (m, Y - H)], fill=(50, 36, 26), width=max(1, int(H / 70)))
                for q in range(4):
                    a, b = Y - H * (.18 + .2 * q), Y - H * (.36 + .2 * q)
                    r = H * (.13 - .02 * q)
                    k2 = .80 + .22 * rng.random()
                    c = tuple(int(v * k2) for v in hexes(sail))
                    d.polygon([(m - r, a), (m + r, a), (m + r * .8 + H * .02, b), (m - r * .8, b)], fill=tuple(min(255, v) for v in c))
            d.line([(X + H * .4, Y - H * .11), (X + H * .66, Y - H * .22)], fill=(50, 36, 26), width=max(1, int(H / 70)))
    s.draw(f)


def still(s, back, cloth, fruit, jug):
    s.im = ramp(np.clip(s.u * .7 + s.v * .4, 0, 1), [(0, back[0]), (1, back[1])])
    s.ground(.66, cloth[0], cloth[1], .10)

    def ball(d, x, y, r, col):
        for i in range(14, 0, -1):
            t = i / 14
            k = 1.25 - .85 * t
            d.ellipse([x - r * t - r * .25 * (1 - t), y - r * t - r * .25 * (1 - t), x + r * t - r * .25 * (1 - t), y + r * t - r * .25 * (1 - t)], fill=tuple(int(min(255, v * k + 8)) for v in hexes(col)))

    def f(d, w, h, rng):
        X, Y, H = w * .33, h * .78, h * .52
        prof = [(0, .20), (.08, .27), (.35, .31), (.6, .2), (.78, .10), (.95, .12), (1, .15)]
        for q in range(24):
            t = q / 23 * 2 - 1
            k = .55 + .6 * max(0, 1 - abs(t + .4)) ** 1.5
            c = tuple(int(min(255, v * k)) for v in hexes(jug))
            t2 = t + 2 / 23
            d.polygon([(X + r * H * t, Y - y * H) for y, r in prof] + [(X + r * H * t2, Y - y * H) for y, r in prof[::-1]], fill=c)
        for i in range(8):
            ball(d, w * (.5 + .055 * i + .03 * rng.random()), h * (.82 - .07 * (i % 2)), h * (.085 + .02 * rng.random()), fruit[i % len(fruit)])
    s.draw(f)


def field_colour(s, cols, soft=.02):
    s.im[:] = rgb(cols[0])
    n = cloud(s.w, s.h, s.rng, 1.6)
    y0 = .05
    for i, (c, hh) in enumerate(cols[1:]):
        m = np.minimum((s.v - y0) / soft, (y0 + hh - s.v) / soft)
        m = np.minimum(m, np.minimum((s.u - .06) / soft, (.94 - s.u) / soft)) + n * .35
        s.mix(np.clip(m, 0, 1) * .93, rgb(c) * (1 + .06 * n[..., None]))
        y0 += hh + .035


def grid_streets(s, back, cols):
    """The street grid of the city from above, bent by its hills."""
    s.im[:] = rgb(back)
    n, m = cloud(s.w, s.h, s.rng, 2.4), cloud(s.w, s.h, s.rng, 2.4)
    a = .62
    p = (s.u * math.cos(a) + s.v * math.sin(a)) * 13 + n * .5
    q = (-s.u * math.sin(a) + s.v * math.cos(a)) * 17 + m * .5
    cell = (np.floor(p) * 7 + np.floor(q) * 13).astype(int)
    k = np.abs(np.sin(cell * 12.9898) * 43758.5) % 1
    for i, c in enumerate(cols):
        s.mix((k > i / len(cols)) * 1.0 * (k <= (i + 1) / len(cols)), rgb(c) * (1 + .07 * n[..., None]))
    gap = np.minimum(np.abs(p - np.round(p)), np.abs(q - np.round(q)))
    s.mix(np.clip((.09 - gap) * 14, 0, 1), rgb(back))


def arcs(s, back, cols):
    s.im[:] = rgb(back)

    def f(d, w, h, rng):
        for i in range(26):
            x, y, r = rng.random() * w, h * (.25 + .8 * rng.random()), h * (.1 + .35 * rng.random())
            for j in range(4):
                q = r * (1 - j * .22)
                d.pieslice([x - q, y - q, x + q, y + q], 180, 360, fill=hexes(cols[(i + j) % len(cols)]))
    s.draw(f)


def drips(s, back, cols):
    s.im[:] = rgb(back)

    def f(d, w, h, rng):
        for i in range(150):
            x, y = rng.random(2) * (w, h)
            a = rng.random() * 6.28
            pts = []
            for _ in range(60):
                a += rng.normal() * .5
                x, y = x + math.cos(a) * w * .013, y + math.sin(a) * w * .013
                pts.append((x, y))
            d.line(pts, fill=hexes(cols[i % len(cols)]), width=int(1 + 4 * rng.random() ** 2), joint="curve")
    s.draw(f)


def weave(s, cols, n=22):
    """A woven cloth of stepped diamonds (a pattern of its own, not one of a people's)."""
    a, b = np.floor(s.u * n * s.w / s.h), np.floor(s.v * n)
    t = (np.abs((a % 14) - 6.5) + np.abs((b % 10) - 4.5) * 1.3).astype(int)
    k = (t + (b // 10).astype(int)) % len(cols)
    s.im = np.array([rgb(c) for c in cols])[k]
    thread = 1 + .10 * np.sin(s.x * 2.1) * np.sin(s.y * 2.1) + .05 * cloud(s.w, s.h, s.rng, 1)
    s.im = s.im * thread[..., None]


DAWN = [(0, "#5d7fa8"), (.55, "#d8b7a0"), (1, "#ffdfa6")]
NOON = [(0, "#3f78b4"), (.6, "#9cc3dc"), (1, "#e4ebe4")]
DUSK = [(0, "#2d3560"), (.5, "#a4567a"), (.8, "#f08a52"), (1, "#ffd27a")]
GREY = [(0, "#7c8a94"), (.6, "#b6bdbd"), (1, "#e2dfd2")]
STORM = [(0, "#2e3844"), (.6, "#6d7780"), (1, "#d9cda8")]
NIGHT = [(0, "#0b1230"), (.7, "#243a62"), (1, "#50668a")]
# title, room, width and height on the wall (m), scene
PICTURES = [
    ("First Snow over the High Sierra", "land", 3.2, 2.0, lambda s: sierra(s, NOON, ("#7b8796", "#5a6d70", "#3c5240"), "#f2f4f6", "#2f4230", "#2c4a34")),
    ("Alpenglow, Two Lakes", "land", 2.6, 1.7, lambda s: sierra(s, DUSK, ("#8a5a6a", "#5c4a62", "#38404a"), "#ffc2a0", "#22302c", "#1f3428", sunat=(.2, .5))),
    ("Morning on the Merced", "land", 2.0, 1.4, lambda s: sierra(s, DAWN, ("#a09a90", "#7c8878", "#5c6e4a"), "#f4e4cc", "#4a5a34", "#3a5634", sunat=(.75, .45))),
    ("The Pass in Storm Light", "land", 2.0, 1.4, lambda s: sierra(s, STORM, ("#4c5660", "#3c484a", "#58583c"), "#c8ccd0", "#3c4028", "#26382c", lake=False, sunat=(.7, .5))),
    ("Oaks near Sonoma", "land", 2.4, 1.5, lambda s: valley(s, DAWN, ("#a89a7a", "#c0a45c", "#c8a44c", "#8a7434"), "#4c5c2c")),
    ("Summer Hills", "land", 1.6, 1.1, lambda s: valley(s, NOON, ("#9aa684", "#ccb064", "#d6b458", "#a88a3c"), "#46602c", (.3, .3))),
    ("Evening, Mount Tamalpais", "land", 1.6, 1.1, lambda s: valley(s, DUSK, ("#6a4a6a", "#5a4a52", "#5a5638", "#3a3c24"), "#2c3820", (.25, .48))),
    ("Apple Bloom, Sebastopol", "rose", 1.7, 1.3, lambda s: orchard(s, NOON, ("#8fae5a", "#5c7c34"), "#6c9446", "#f2dce0")),
    ("Orchard Rows, Santa Clara", "rose", 1.7, 1.3, lambda s: orchard(s, DAWN, ("#b09a58", "#7a6a34"), "#5c7c3c", "#fbeedc")),
    ("Copper Jug and Oranges", "rose", 1.2, .95, lambda s: still(s, ("#3a2c24", "#6a4c38"), ("#d8c8a8", "#a08a68"), ["#e8862a", "#f0a030", "#d8641c"], "#c07040")),
    ("Blue Pitcher", "rose", 1.2, .95, lambda s: still(s, ("#6c7c74", "#a8b09c"), ("#f0eadc", "#c0b8a4"), ["#d8c040", "#a8b040", "#c84a30"], "#3c6494")),
    ("Plums on a White Cloth", "rose", 1.2, .95, lambda s: still(s, ("#2a2428", "#4c3c40"), ("#ece6dc", "#b0a8a0"), ["#5a3456", "#70406a", "#3e2a4c"], "#8c8c84")),
    ("Headland, Wind from the West", "sea", 2.4, 1.5, lambda s: coast(s, NOON, "#2c6478", ("#8c8a5c", "#8a7458", "#4a4038"))),
    ("Lands End, Low Sun", "sea", 2.4, 1.5, lambda s: coast(s, DUSK, "#3a4668", ("#6a5a44", "#6a4a40", "#2c2628"), (.72, .42))),
    ("Grey Swell", "sea", 1.7, 1.1, lambda s: coast(s, GREY, "#50686c", ("#6c7058", "#605848", "#38342e"))),
    ("Becalmed off the Bar", "sea", 2.2, 1.5, lambda s: ships(s, DAWN, "#5c7880", "#f0e2c4")),
    ("Harbor of the Clippers", "sea", 1.7, 1.1, lambda s: ships(s, GREY, "#5c7070", "#d8d0bc")),
    ("Red Bridge, White Fog", "city", 2.6, 1.6, lambda s: bridge(s, DAWN, "#c0432c", "#f2ece0")),
    ("The Bridge at Night", "city", 2.0, 1.3, lambda s: bridge(s, NIGHT, "#8c3428", "#56688a", "#16243c", True)),
    ("Rooftops, Russian Hill", "city", 2.0, 1.4, lambda s: city(s, NOON, ["#e8dcc4", "#d8b8a0", "#b8c4c0", "#f0ece0", "#c89878"], "#fff4d0")),
    ("Lights Come On", "city", 2.0, 1.4, lambda s: city(s, DUSK, ["#6c5a70", "#58506c", "#80607a", "#4c4860"], "#ffd070")),
    ("Avenue Grid I", "modern", 2.6, 2.6, lambda s: grid_streets(s, "#f0ead8", ["#d8492c", "#e8a83c", "#2c5c7c", "#8cb0a8", "#f0dcb0"])),
    ("Avenue Grid II", "modern", 2.0, 2.0, lambda s: grid_streets(s, "#1c2430", ["#3c5c8c", "#6c8cb0", "#d8c49c", "#a83c34", "#283c5c"])),
    ("Marine Layer", "modern", 2.2, 2.8, lambda s: field_colour(s, ["#8c9ca4", ("#e4e6e0", .30), ("#b4c0c4", .24), ("#4c6474", .28)])),
    ("Poppy Field at Noon", "modern", 2.2, 2.8, lambda s: field_colour(s, ["#c8501c", ("#f0a428", .22), ("#e8641c", .40), ("#7c2c20", .20)])),
    ("Seven Suns", "modern", 2.6, 1.8, lambda s: arcs(s, "#f0e6d0", ["#e07830", "#f0c050", "#d04838", "#3c6c78", "#f4ecd8"])),
    ("Cable, Slack and Taut", "modern", 3.0, 2.0, lambda s: drips(s, "#ece6d8", ["#1c1c20", "#a83828", "#2c4c74", "#1c1c20", "#d8a030"])),
    ("Cloth in Rust and Indigo", "weave", 2.0, 2.6, lambda s: weave(s, ["#8c3c24", "#d8b070", "#2c3450", "#c0642c", "#ecdcb8"])),
    ("Cloth in Moss and Cream", "weave", 2.0, 2.6, lambda s: weave(s, ["#4c5834", "#e8dcbc", "#8c7c3c", "#2c3428"], 18)),
    ("Cloth in Black and Ochre", "weave", 2.0, 2.6, lambda s: weave(s, ["#201c1c", "#c88c34", "#e4d0a0", "#6c3420"], 26)),
    ("The Bay before the City", "mural", 9.6, 3.6, lambda s: mural(s, DAWN, True)),
    ("Fog Comes Through the Gate", "mural", 9.6, 3.6, lambda s: mural(s, GREY, False)),
]


def mural(s, sky, sun):
    s.sky(sky, .55, .7)
    if sun:
        s.sun(.62, .44, .02, spread=.35)
    s.hills(.44, .06, "#8c8c94", "#7c8c80")
    s.hills(.52, .05, "#8a8a60", "#6c7848")
    s.water(.60, "#54747c", .7, .01)
    s.fog(.50, .07, "#f4ecdc", .5 if sun else .95)
    s.hills(.88, .08, "#a08c4c", "#5c5c30", tex=.25)

    def f(d, w, h, rng):
        for x in (.05, .11, .17, .83, .9, .97):
            oak(d, x * w, h * .95, h * (.35 + .25 * rng.random()), "#4c5c30", rng)
    s.draw(f)


def paint(s, stroke=1.0):
    """Paint the scene over with strokes along its forms, large to small."""
    base = np.clip(s.im, 0, 1)
    src = Image.fromarray((base * 255).astype(np.uint8))
    out = src.filter(ImageFilter.GaussianBlur(5))
    d = ImageDraw.Draw(out)
    lum = np.asarray(src.convert("L").filter(ImageFilter.GaussianBlur(3)), float)
    gy, gx = np.gradient(lum)
    turn = cloud(s.w, s.h, s.rng, 2.2) * .5
    for size, soft, share in ((9, 3, 1.6), (5, 1.5, 1.8), (2.6, 0, 1.3)):
        size *= stroke
        ref = np.asarray(src.filter(ImageFilter.GaussianBlur(soft)) if soft else src, float)
        n = int(share * s.w * s.h / (size * size * 3))
        xs, ys = (s.rng.random(n) * s.w).astype(int), (s.rng.random(n) * s.h).astype(int)
        tone = 1 + s.rng.normal(0, .035, n)
        for x, y, k in zip(xs.tolist(), ys.tolist(), tone.tolist()):
            g = math.hypot(gx[y, x], gy[y, x])
            a = math.atan2(gx[y, x], -gy[y, x]) if g > .8 else turn[y, x]
            c = ref[y, x] * k
            l = size * 1.7
            dx, dy = math.cos(a) * l, math.sin(a) * l
            d.line([(x - dx, y - dy), (x + dx, y + dy)], fill=(int(min(255, c[0])), int(min(255, c[1])), int(min(255, c[2]))), width=max(1, int(size)))
    im = np.asarray(out, float) / 255
    ridge_ = cloud(s.w, s.h, s.rng, .6, 1, 1)[..., None] * .012  # the tooth of the canvas
    return np.clip(im * (1 + ridge_), 0, 1)


def make(i):
    title, room, w, h, scene = PICTURES[i]
    pw, ph = PLACES[i][2:]
    s = Scene(pw, ph, 100 + i)
    scene(s)
    flat = room in ("weave",)
    return i, (np.clip(s.im, 0, 1) if flat else paint(s, .8 if room != "mural" else .7)) * 255


def places():
    """Pack the pictures in shelves on the atlas: about 200 pixels a metre, less for the largest."""
    size = [(1010, 379) if r == "mural" else tuple(int(round(k * (112 if r in ("modern", "weave") else 180 if w > 1.5 else 250))) for k in (w, h)) for _, r, w, h, _ in PICTURES]
    order = sorted(range(len(size)), key=lambda i: -size[i][1])
    x = y = row = 0
    out = {}
    for i in order:
        w, h = size[i]
        if x + w + 6 > ATLAS:
            x, y, row = 0, y + row + 6, 0
        out[i] = (x + 3, y + 3, w, h)
        x, row = x + w + 6, max(row, h)
    assert y + row <= ATLAS, y + row
    return [out[i] for i in range(len(size))], y + row


PLACES, USED = places()


def atlas():
    """All the pictures on one sheet (uint8, ATLAS x ATLAS x 3)."""
    sheet = np.zeros((ATLAS, ATLAS, 3), np.uint8) + 128
    with ProcessPoolExecutor() as pool:
        for i, im in pool.map(make, range(len(PICTURES))):
            x, y, w, h = PLACES[i]
            im = np.pad(im.astype(np.uint8), ((3, 3), (3, 3), (0, 0)), mode="edge")
            sheet[y - 3:y + h + 3, x - 3:x + w + 3] = im
    return sheet


if __name__ == "__main__":
    with open(os.path.join(OUT, "de-young-art.json"), "w") as f:
        json.dump([{"title": t, "room": r, "size": [w, h], "at": [round(v / ATLAS, 5) for v in PLACES[i]]} for i, (t, r, w, h, _) in enumerate(PICTURES)], f, indent=1)
    print("rows used", USED, "of", ATLAS)
