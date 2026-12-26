"""The T. rex of the bison paddock: our own design, 1.35 times the size of a big real one, so a car fits between its legs.
Proportions from the published skeletons of Tyrannosaurus rex (hip height about 3.5 m, 12 m long); colors are ours."""
import sys

import numpy as np

from sculpt import Animal, mix, noise, smooth, srgb

A = Animal(step=0.034, k=0.16)
b, L, O = A.bone, A.limb, A.ball

# ---------------------------------------------------------------- bones
b('hips', None, (0, 3.35, 0))
b('spine', 'hips', (0, 3.45, -0.75)); b('chest', 'spine', (0, 3.55, -1.6))
b('neck1', 'chest', (0, 3.95, -2.45)); b('neck2', 'neck1', (0, 4.45, -2.95))
b('head', 'neck2', (0, 4.82, -3.3)); b('jaw', 'head', (0, 4.58, -3.38))
tail = [(0, 3.3, .85), (0, 3.22, 1.9), (0, 3.18, 3.0), (0, 3.2, 4.1), (0, 3.28, 5.2), (0, 3.4, 6.2)]
for i, p in enumerate(tail):
    b(f'tail{i + 1}', f'tail{i}' if i else 'hips', p)
for s, n in ((-1, 'L'), (1, 'R')):
    b('thigh' + n, 'hips', (.46 * s, 3.2, -.05)); b('shin' + n, 'thigh' + n, (.62 * s, 2.05, -.72))
    b('foot' + n, 'shin' + n, (.6 * s, 1.02, .22)); b('toes' + n, 'foot' + n, (.6 * s, .2, -.22))
    b('arm' + n, 'chest', (.46 * s, 3.1, -2.25)); b('hand' + n, 'arm' + n, (.56 * s, 2.72, -2.08))

# ---------------------------------------------------------------- body
L('hips', (0, 3.38, .25), (0, 3.4, -.5), .74, .8, .80, .3)
L('spine', (0, 3.32, -.6), (0, 3.36, -1.3), .84, .86, .86, .3)
L('chest', (0, 3.36, -1.4), (0, 3.6, -2.1), .86, .66, .82, .3)
L('hips', (0, 3.92, .5), (0, 4.0, -.7), .2, .22, .6, .3)          # the ridge of the back
L('chest', (0, 4.0, -1.0), (0, 4.05, -2.1), .22, .22, .6, .3)
L('chest', (0, 2.75, -1.75), (0, 2.78, -.9), .32, .3, 1.0, .35)     # the keel under the chest
L('neck1', (0, 3.85, -2.2), (0, 4.42, -2.85), .60, .47, .84, .25)
L('neck2', (0, 4.38, -2.8), (0, 4.8, -3.3), .47, .44, .9, .22)
L('neck1', (0, 3.4, -2.45), (0, 4.2, -3.05), .30, .24, .9, .25)     # the throat
prev = (0, 3.36, .3)
rt = [.70, .57, .44, .32, .21, .115, .03]
pts = tail + [(0, 3.55, 7.1)]
for i, p in enumerate(tail):
    L(f'tail{i + 1}', p, pts[i + 1], rt[i], rt[i + 1], .82, .05)
L('hips', (0, 3.36, .2), tail[0], .74, .62, .8, .3)
# ---------------------------------------------------------------- legs
for s, n in ((-1, 'L'), (1, 'R')):
    t, k, a, m = np.array((.46 * s, 3.2, -.05)), np.array((.62 * s, 2.05, -.72)), np.array((.6 * s, 1.02, .22)), np.array((.6 * s, .24, -.2))
    L('thigh' + n, t + (.02 * s, .08, .06), k + (0, .32, .1), .68, .38, .66, .24)
    L('thigh' + n, t + (.06 * s, -.2, .28), k + (0, .1, .16), .46, .27, .74, .2)
    L('thigh' + n, k + (0, .2, .02), k, .32, .29, .85, .14)
    L('shin' + n, k, a + (0, .28, -.1), .29, .165, .85, .14)
    L('shin' + n, k + (0, -.12, .16), k + (0, -.62, .5), .29, .17, .85, .16)   # the calf
    L('shin' + n, a + (0, .28, -.1), a, .165, .17, .9, .1)
    L('foot' + n, a, m + (0, .06, .02), .17, .16, 1.05, .1)
    O('foot' + n, m + (0, .0, .02), .21, 1.25, .12)
    for i, (dx, dz, r) in enumerate(((-.30, -.50, .095), (0, -.66, .105), (.30, -.50, .095))):
        q = m + (dx * .5, -.06, dz * .5); e = m + (dx, -.135, dz)
        L('toes' + n, m + (dx * .22, -.02, -.05), q, .115, r, 1.1, .06)
        L('toes' + n, q, e, r, r * .74, 1.1, .05)
        A.spike('toes' + n, e + (0, .0, .0), e + (dx * .14, -.075, dz * .40), .062, srgb('#2c2620'), flat=.8)
    L('foot' + n, m + (0, .02, .1), m + (-.13 * s, .02, .24), .07, .045, 1, .05)
    A.spike('foot' + n, m + (-.13 * s, .02, .24), m + (-.17 * s, -.1, .36), .04, srgb('#2c2620'))
    # the small arms
    sh, el, h = np.array((.46 * s, 3.1, -2.25)), np.array((.56 * s, 2.72, -2.08)), np.array((.5 * s, 2.52, -2.42))
    L('arm' + n, sh, el, .19, .12, 1, .14)
    L('hand' + n, el, h, .115, .08, 1, .05)
    for d in (-.05, .05):
        f = h + (d, -.1, -.1)
        L('hand' + n, h, f, .042, .03, 1, .02)
        A.spike('hand' + n, f, f + (d * .2, -.11, -.02), .026, srgb('#2c2620'))

# ---------------------------------------------------------------- head: the skull is deep behind and narrow in front
BIG = 1.22  # (the head is the size of a car: a third bigger than the first sketch)
H = lambda x, y, z: (x * BIG, 4.82 + y * BIG, -3.3 + z * BIG)
L('head', H(0, .10, -.02), H(0, .12, -.42), .37 * BIG, .36 * BIG, .92, .14)
L('head', H(0, .10, -.42), H(0, .07, -.95), .29 * BIG, .235 * BIG, .78, .14)
L('head', H(0, .06, -.95), H(0, .02, -1.38), .225 * BIG, .185 * BIG, .78, .1)
L('head', H(0, .32, -.45), H(0, .20, -1.2), .06 * BIG, .055 * BIG, 1.5, .1)      # the bridge of the nose
for s in (-1, 1):
    O('head', H(.25 * s, .02, -.12), .24 * BIG, .8, .14)                   # the jaw muscle
    L('head', H(.20 * s, .335, -.33), H(.17 * s, .36, -.56), .085 * BIG, .06 * BIG, 1, .05)   # the brow horn
    L('head', H(.17 * s, -.09, -.5), H(.11 * s, -.10, -1.35), .085 * BIG, .075 * BIG, .8, .06)   # the upper lip
    L('head', H(.21 * s, .0, -.45), H(.17 * s, .03, -.8), .075 * BIG, .06 * BIG, .8, .08)       # the cheek bone
    A.carve(H(.40 * s, .20, -.50), H(.30 * s, .20, -.50), .075 * BIG, .06 * BIG)
    A.carve(H(.24 * s, .13, -.78), H(.40 * s, .13, -.86), .09 * BIG, .07 * BIG, 1, .08)
    A.carve(H(.16 * s, .14, -1.42), H(.10 * s, .12, -1.40), .035 * BIG, .03 * BIG)
    A.orb('head', H(.262 * s, .205, -.50), .062 * BIG, srgb('#d8901c'), .1)
    A.orb('head', H(.300 * s, .207, -.512), .031 * BIG, srgb('#060504'), .05)
    for i in range(12):
        z = -.42 - i * .082
        size = (.10, .13, .16, .19, .19, .16, .14, .17, .15, .12, .1, .09)[i]
        x = np.interp(-z, [.4, 1.3], [.185, .105])
        A.spike('head', H(x * s, -.13, z), H(x * s * .96, -.15 - size, z + .035), .032 * BIG, srgb('#d9cba6'), 5, .3)
for x, z in ((-.05, -1.47), (.05, -1.47)):
    A.spike('head', H(x, -.1, z), H(x, -.23, z + .01), .026 * BIG, srgb('#d9cba6'), 5, .3)
# the lower jaw hangs open in the model; the game shuts it
ang = np.radians(27)
jx = np.array((0, 4.58, -3.38))


def J(x, y, z):
    c, s = np.cos(ang), np.sin(ang)
    return jx + BIG * np.array((x, y * c + z * s, -y * s + z * c))


L('jaw', J(0, -.12, -.02), J(0, -.15, -.5), .17 * BIG, .14 * BIG, 1.25, .1, 1)
L('jaw', J(0, -.15, -.5), J(0, -.10, -1.22), .125 * BIG, .085 * BIG, 1.35, .1, 1)
for s in (-1, 1):
    L('jaw', J(.20 * s, -.06, .02), J(.10 * s, -.05, -1.2), .085 * BIG, .055 * BIG, .8, .06, 1)
    for i in range(11):
        z = -.42 - i * .076
        size = (.08, .1, .12, .13, .13, .12, .12, .11, .1, .09, .08)[i]
        x = np.interp(-z, [.4, 1.2], [.158, .085])
        A.spike('jaw', J(x * s, -.03, z), J(x * s, size - .01, z + .02), .027 * BIG, srgb('#d3c49c'), 5, .3)
A.limb('jaw', J(0, -.035, -.3), J(0, -.02, -.95), .085 * BIG, .055 * BIG, 1.25, .05, 1)      # the tongue

# ---------------------------------------------------------------- hide
n1, n2, n3 = noise(3), noise(8), noise(21)


def relief(x, y, z):
    r = .016 * n1(x, y, z, .22) + .010 * n2(x, y, z, .10)
    neck = smooth(-2.0, -2.5, z) * smooth(-3.6, -3.1, z)
    r = r + neck * .016 * np.sin((y * .7 - z) * 34 + 2 * n1(x, y, z, .5))            # folds of the neck
    r = r - .035 * smooth(.16, .0, np.abs(x)) * smooth(3.4, 3.8, y) * smooth(-2.9, -2.0, z) * np.maximum(0, np.sin(z * 21))    # a row of bumps on the back
    return r


def color(P, N, shade):
    x, y, z = P.T
    top, flank, belly = srgb('#3b3a2a'), srgb('#6d5f41'), srgb('#b9a57d')
    up = N[:, 1] * .5 + .5
    c = mix(belly, flank, smooth(.12, .42, up))
    c = mix(c, top, smooth(.52, .9, up + .16 * n1(x, y, z, .5)))
    # dark bands across the back and tail, broken up
    band = np.sin(z * 5.2 + 1.6 * n1(x, y, z, .9) + .8 * np.abs(x)) + .5 * n2(x, y, z, .3)
    c = mix(c, srgb('#231f18'), .72 * smooth(.35, .9, band) * smooth(.36, .66, up) * smooth(-3.0, -2.3, z))
    # a rusty head and throat
    head = smooth(-3.0, -3.6, z)
    c = mix(c, srgb('#7a4327'), .55 * head * smooth(.35, .75, up))
    c = mix(c, srgb('#2a2019'), .6 * head * smooth(.62, 1.0, up))
    # the inside of the mouth: between the jaws, facing the other jaw
    jawtop = np.abs(x) < .2
    q = (P - jx) / BIG
    hx, hy, hz = P[:, 0] / BIG, (y - 4.82) / BIG, (z + 3.3) / BIG
    yy = q[:, 1] * np.cos(ang) - q[:, 2] * np.sin(ang); zz = q[:, 1] * np.sin(ang) + q[:, 2] * np.cos(ang)
    low = (zz < .05) & (zz > -1.27) & (yy > -.085) & (yy < .1) & (N[:, 1] > .25) & (np.abs(q[:, 0]) < np.interp(-zz, [.4, 1.2], [.15, .075]))
    high = (hz < -.12) & (hz > -1.38) & (hy < -.06) & (hy > -.24) & (N[:, 1] < -.35) & (np.abs(hx) < np.interp(-hz, [.4, 1.3], [.17, .09]))
    deep = (hz < 0) & (hz > -.45) & (hy < -.02) & (hy > -.40) & (np.abs(hx) < .15) & (N[:, 2] < -.3)
    inside = (low & jawtop) | high | deep
    c[inside] = mix(srgb('#8d2f33'), srgb('#5a1a20'), smooth(-4.4, -3.6, z[inside]))
    c = c * (1 + .16 * n2(x, y, z, .07) + .12 * n3(x, y, z, .28))[:, None]
    c = c * (0.35 + .65 * shade)[:, None]
    rough = np.where(inside, .32, .74 + .1 * n2(x, y, z, .12))
    # mud on the feet
    mud = smooth(.75, .1, y + .12 * n1(x, y, z, .2))
    return mix(c, srgb('#4a3c2a'), .6 * mud), rough


if __name__ == '__main__':
    A.save(sys.argv[1], A.build(color, relief, scale=1.35, uv=.62), name='trex')
