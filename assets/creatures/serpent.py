"""The sea monster off Ocean Beach: a sea serpent of our own design, about 115 m (380 ft) long. Sculpted straight, at a sixth
of its size; the game bends it along its back (waterfront/wild/serpent-body.js)."""
import sys

import numpy as np

from sculpt import Animal, mix, noise, smooth, srgb

A = Animal(step=0.034, k=0.1)
b, L, O = A.bone, A.limb, A.ball
N = 16                       # joints along the back, s1 behind the head .. s16 before the tail's fan
STEP = 1.15
z_of = lambda i: -7.2 + STEP * i
b('root', None, (0, 0, 0))
b('head', 'root', (0, 0, z_of(0))); b('jaw', 'head', (0, -.16, z_of(0) - .12))
for i in range(1, N + 1):
    b(f's{i}', 'root', (0, 0, z_of(i - 1)))
b('fan', 'root', (0, 0, z_of(N)))

R = lambda t: np.interp(t, [0, .06, .2, .42, .6, .8, 1], [.36, .33, .42, .66, .6, .33, .1])
for i in range(1, N + 1):
    a, c = (i - 1) / N, i / N
    L(f's{i}', (0, 0, z_of(i - 1)), (0, 0, z_of(i)), R(a), R(c), .92, .04)
    # the sail along the back: a thin, high fin with a ragged edge
    h0, h1 = [1.0 * R(q) + np.interp(q, [0, .1, .45, .8, 1], [.12, .5, .42, .3, .1]) for q in (a, c)]
    for k in range(3):
        q = (k + .5) / 3
        z = z_of(i - 1) + STEP * q
        r, h = R(a + (c - a) * q), h0 + (h1 - h0) * q
        L(f's{i}', (0, r * .7, z - .12), (0, h, z + .22), .075, .035, .6, .11)
    if 2 <= i <= N - 1:
        L(f's{i}', (0, R(a) + .1, z_of(i - 1)), (0, R(c) + .1, z_of(i)), .09, .09, .35, .1)
# the tail's fan
for s in (-1, 0, 1):
    L('fan', (0, 0, z_of(N) - .1), (.95 * s, .06 * (1 - abs(s)), z_of(N) + 1.15 - .25 * abs(s)), .1, .05, 1, .2)
for s in (-1, 1):
    for q in (.3, .55, .8):
        L('fan', (0, 0, z_of(N) + .1), (.95 * s * q, 0, z_of(N) + 1.02), .07, .045, 1, .22)
# ---------------------------------------------------------------- head: long, flat over the eyes, a crown of spines behind
H = lambda x, y, z: (x, y, z_of(0) + z)
L('head', H(0, .06, .1), H(0, .1, -.45), .37, .36, 1.05, .14)
L('head', H(0, .06, -.45), H(0, .0, -1.15), .29, .2, 1.1, .14)
O('head', H(0, .03, -1.25), .19, 1.15, .08)
for s in (-1, 1):
    L('head', H(.2 * s, .3, -.2), H(.17 * s, .24, -.75), .1, .07, 1, .06)            # the brow
    L('head', H(.2 * s, -.08, -.3), H(.13 * s, -.1, -1.2), .09, .08, 1, .06)          # the lip
    L('head', H(.1 * s, .12, -1.2), H(.12 * s, .2, -1.3), .07, .06, 1, .05)           # the nostril's rim
    A.carve(H(.12 * s, .22, -1.36), H(.11 * s, .14, -1.26), .035, .03)
    A.carve(H(.44 * s, .17, -.52), H(.32 * s, .17, -.5), .08, .06)
    A.orb('head', H(.27 * s, .165, -.5), .085, srgb('#ffd23a'), .08)
    A.orb('head', H(.325 * s, .17, -.52), .042, srgb('#04060a'), .05)
    for i in range(9):
        z = -.42 - i * .1
        n = (.09, .12, .17, .13, .1, .12, .18, .14, .1)[i]
        x = np.interp(-z, [.4, 1.3], [.22, .13])
        A.spike('head', H(x * s, -.13, z), H(x * s * 1.02, -.14 - n, z + .03), .03, srgb('#e9e2c8'), 5, .3)
    # the frill: spines with skin between them
    tips = [(.35, .85, .75), (.72, .62, .8), (.95, .2, .78), (.85, -.25, .7)]
    prev = None
    for x, y, z in tips:
        tip = np.array(H(x * s, y, z)); base = np.array(H(.28 * s * min(1, x + .3), .28 * y, .05))
        L('head', base, tip, .07, .028, 1, .05)
        if prev is not None:
            for q in (.3, .5, .68, .84):
                L('head', prev[0] + (prev[1] - prev[0]) * q, base + (tip - base) * q, .036, .036, 1, .06)
        prev = (base, tip)
    # feelers at the chin and brow
    L('head', H(.16 * s, .0, -1.2), H(.55 * s, -.25, -.95), .035, .014, 1, .04)
    L('head', H(.55 * s, -.25, -.95), H(.85 * s, -.2, -.45), .016, .012, 1, .02)
ang = np.radians(24)
jx = np.array(H(0, -.16, -.12))


def J(x, y, z):
    c, s = np.cos(ang), np.sin(ang)
    return jx + np.array((x, y * c + z * s, -y * s + z * c))


L('jaw', J(0, -.08, .05), J(0, -.08, -.95), .19, .12, 1.25, .1, 1)
for s in (-1, 1):
    L('jaw', J(.2 * s, -.02, -.1), J(.11 * s, 0, -1.0), .075, .055, .9, .06, 1)
    for i in range(8):
        z = -.36 - i * .09
        x = np.interp(-z, [.3, 1.0], [.2, .11])
        A.spike('jaw', J(x * s, .02, z), J(x * s, .05 + (.1, .13, .1, .15, .1, .11, .16, .12)[i], z + .02), .027, srgb('#e2dabd'), 5, .3)
L('jaw', J(0, .03, -.15), J(0, .06, -.75), .09, .05, 1.3, .05, 1)

n1, n2, n3 = noise(5), noise(17), noise(29)


def relief(x, y, z):
    r = .010 * n1(x, y, z, .16)
    # broad plates under the belly
    under = smooth(.05, -.25, y)
    return r - under * .018 * np.maximum(0, np.sin(z * 26)) * (z > z_of(0) + .4)


def color(P, Nn, shade):
    x, y, z = P.T
    up = Nn[:, 1] * .5 + .5
    c = mix(srgb('#cfc99a'), srgb('#2f8077'), smooth(.12, .42, up))
    c = mix(c, srgb('#123f4a'), smooth(.5, .92, up + .14 * n1(x, y, z, .5)))
    spot = n1(x, y, z, .34) + .5 * n2(x, y, z, .15)
    c = mix(c, srgb('#0c2a36'), .7 * smooth(.35, .7, spot) * smooth(.35, .6, up))
    # fins, frill and fan: orange at the edges
    t = np.clip((z - z_of(0)) / (STEP * N), 0, 1)
    out = smooth(1.02, 1.5, np.hypot(x / .92, y) / np.maximum(.1, R(t))) * (z > z_of(0) + .0)
    fan = smooth(z_of(N) + .1, z_of(N) + .9, z)
    c = mix(c, srgb('#d8602a'), np.clip(np.maximum(out * smooth(.0, .3, z - z_of(0)), fan) * .85, 0, 1))
    q = P - jx
    yy = q[:, 1] * np.cos(ang) - q[:, 2] * np.sin(ang); zz = q[:, 1] * np.sin(ang) + q[:, 2] * np.cos(ang)
    hz = z - z_of(0)
    inside = ((zz < .05) & (zz > -1.0) & (yy > -.03) & (yy < .14) & (Nn[:, 1] > .2) & (np.abs(x) < .17)) | ((hz < -.12) & (hz > -1.25) & (y < -.08) & (y > -.3) & (Nn[:, 1] < -.3) & (np.abs(x) < .17))
    c[inside] = srgb('#a03a48')
    c = c * (1 + .14 * n2(x, y, z, .06) + .1 * n3(x, y, z, .3))[:, None] * (.4 + .6 * shade)[:, None]
    return c, np.where(inside, .25, .34 + .08 * n2(x, y, z, .1))


if __name__ == '__main__':
    A.save(sys.argv[1], A.build(color, relief, scale=6.0, uv=.5, soft=.12), name='serpent')
