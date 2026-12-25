"""The whale under the Golden Gate Bridge: a humpback of our own sculpting, about 38 m (125 ft) long, twice as long as a
large real one. Proportions from the published ones of Megaptera novaeangliae. Sculpted at an eighth of its size."""
import sys

import numpy as np

from sculpt import Animal, mix, noise, smooth, srgb

A = Animal(step=0.026, k=0.12)
b, L, O = A.bone, A.limb, A.ball
b('root', None, (0, 0, 0))
b('head', 'root', (0, 0, -.7)); b('jaw', 'head', (0, -.22, -.75))
back = [(0, .02, .45), (0, .04, 1.15), (0, .06, 1.75), (0, .07, 2.2)]
for i, p in enumerate(back):
    b(f'tail{i + 1}', f'tail{i}' if i else 'root', p)
b('fluke', 'tail4', (0, .07, 2.52))
for s, n in ((-1, 'L'), (1, 'R')):
    b('arm' + n, 'root', (.42 * s, -.18, -.72)); b('hand' + n, 'arm' + n, (1.05 * s, -.34, -.42))

L('root', (0, .02, -.75), (0, .02, .3), .56, .54, 1.02, .2)
L('root', (0, -.14, -.7), (0, -.1, .2), .5, .44, 1.04, .25)
r = [.54, .42, .27, .165, .12, .09]
pts = [(0, .02, .3)] + back + [(0, .07, 2.55)]
for i in range(5):
    L(('root', 'tail1', 'tail2', 'tail3', 'tail4')[i], pts[i], pts[i + 1], r[i], r[i + 1], (.98, .92, .8, .66, .6)[i], .08)
# the hump and small back fin, then the knuckles down to the tail
L('tail1', (0, .42, .62), (0, .60, .98), .17, .035, .45, .14)
L('tail1', (0, .36, .95), (0, .3, 1.35), .14, .08, .5, .12)
for i in range(6):
    z = 1.3 + i * .17
    O('tail2' if z < 1.75 else 'tail3', (0, .33 - .30 * (z - 1.3), z), .06, .7, .07)
# the head: flat above, a deep grooved throat below
L('head', (0, .12, -.7), (0, .04, -1.72), .42, .15, 1.15, .16)
L('head', (0, .22, -.8), (0, .12, -1.55), .2, .1, 1.3, .16)
O('head', (0, .4, -.86), .09, 1.1, .1)               # the blowhole's guard
L('jaw', (0, -.2, -.7), (0, -.1, -1.7), .43, .19, 1.2, .2, 1)
for s in (-1, 1):
    A.carve((.44 * s, -.0, -.95), (.24 * s, -.05, -1.8), .014, .01, 1, .04)       # the mouth's line
    A.orb('head', (.455 * s, -.045, -.86), .032, srgb('#0b0a0a'), .08)
    O('head', (.43 * s, -.045, -.86), .055, 1, .05)
    # knobs on the snout and jaw
    for i in range(5):
        O('head', (.1 * s * (1 + .3 * (i % 2)), .22 - .045 * i, -1.02 - i * .17), .03, 1.1, .02)
    for i in range(4):
        O('jaw', (np.interp(i, [0, 3], [.44, .2]) * s, -.17, -1.15 - i * .17), .028, 1, .02, 1)
    # the long arms, knobbed in front
    n = 'L' if s < 0 else 'R'
    a, m, t = np.array((.36 * s, -.2, -.72)), np.array((1.02 * s, -.35, -.42)), np.array((1.55 * s, -.44, .06))
    for q in (0, .16):
        L('arm' + n, a + (0, 0, q), m + (0, 0, q * 1.1), .1, .075, 1, .1)
        L('hand' + n, m + (0, 0, q * 1.1), t + (0, 0, q * .2), .075, .03, 1, .09)
    for i in range(6):
        p = a + (m - a) * (i / 3) if i < 3 else m + (t - m) * ((i - 3) / 3)
        O('arm' + n if i < 3 else 'hand' + n, p + (0, 0, -.085), .042, 1, .04)
    # the tail's two blades
    f0, f1, f2 = np.array((.04 * s, .07, 2.5)), np.array((.5 * s, .07, 2.68)), np.array((.95 * s, .07, 3.02))
    L('fluke', f0, f1, .085, .06, 1.2, .08)
    L('fluke', f1, f2, .06, .022, 1.2, .06)
    for q in (.2, .4, .6, .8):
        p = f0 + (f2 - f0) * q + (0, 0, -.06 * (1 - q))
        L('fluke', p, p + (-.06 * s, 0, .34 * (1 - q) + .06), .055, .028, 1, .12)
n1, n2, n3 = noise(4), noise(13), noise(31)


def relief(x, y, z):
    # the throat's pleats, from the chin to the belly's middle
    a = np.arctan2(x, -(y + .02))
    throat = smooth(1.35, 1.1, np.abs(a)) * smooth(.35, .0, z) * smooth(-1.85, -1.6, z)
    return .005 * n1(x, y, z, .1) + throat * .017 * np.maximum(0, np.sin(a * 21))


def color(P, N, shade):
    x, y, z = P.T
    up = N[:, 1] * .5 + .5
    dark, pale = srgb('#46535f'), srgb('#dfe5e6')
    # slate above, white below; the edge between them wanders
    c = mix(pale, dark, smooth(.16, .46, up + .2 * n1(x, y, z, .3) + .12 * smooth(.3, 1.2, z)))
    c = mix(c, srgb('#333e49'), .7 * smooth(.55, .95, up))
    # the arms go white from the shoulder outward
    white = mix(srgb('#eef1ef'), srgb('#7d8993'), smooth(.6, .95, up + .3 * n1(x, y, z, .18)))
    c = mix(c, white, smooth(.62, .95, np.abs(x)) * smooth(1.6, 1.2, z))
    under = (z > 2.45) & (N[:, 1] < -.2)
    c = np.where(under[:, None], mix(srgb('#eceeea'), srgb('#36414b'), smooth(.1, .5, n1(x, y, z, .25) + 1.2 * smooth(.6, .95, np.abs(x)))), c)
    # barnacles: few, on the snout, chin and arms
    spots = smooth(.7, .82, n2(x, y, z, .05)) * smooth(.15, .5, n1(x, y, z, .35)) * smooth(-.9, -1.4, z)
    c = mix(c, srgb('#c9c4b4'), .6 * spots)
    c = c * (1 + .05 * n3(x, y, z, .3))[:, None] * (.5 + .5 * shade)[:, None]
    return c, .24 + .4 * spots


if __name__ == '__main__':
    A.save(sys.argv[1], A.build(color, relief, scale=8.0, uv=.5, ao=(.05, .14, .3)), name='whale')
