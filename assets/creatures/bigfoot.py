"""Bigfoot in the Presidio: our own design, 2.7 m (9 ft) tall, long arms, a sloping back, moss on the shoulders. Its fur is
in the shape and the color; the game adds the fur's picture (fur.py)."""
import sys

import numpy as np

from sculpt import Animal, mix, noise, smooth, srgb

A = Animal(step=0.0155, k=0.08)
b, L, O = A.bone, A.limb, A.ball
b('hips', None, (0, 1.28, .02))
b('spine', 'hips', (0, 1.46, .03)); b('chest', 'spine', (0, 1.8, .0)); b('neck', 'chest', (0, 2.16, -.12)); b('head', 'neck', (0, 2.3, -.2)); b('jaw', 'head', (0, 2.27, -.27))
for s, n in ((-1, 'L'), (1, 'R')):
    b('thigh' + n, 'hips', (.17 * s, 1.22, .02)); b('shin' + n, 'thigh' + n, (.2 * s, .7, -.05)); b('foot' + n, 'shin' + n, (.2 * s, .14, .07))
    b('arm' + n, 'chest', (.4 * s, 2.0, -.02)); b('fore' + n, 'arm' + n, (.52 * s, 1.46, .05)); b('hand' + n, 'fore' + n, (.53 * s, .98, -.08))
L('hips', (0, 1.3, .04), (0, 1.42, .04), .29, .29, 1.1, .1)
L('spine', (0, 1.4, .02), (0, 1.7, -.0), .3, .34, 1.08, .12)
L('chest', (0, 1.75, .0), (0, 1.98, .0), .36, .34, 1.2, .14)
L('chest', (0, 2.0, .06), (0, 2.18, -.06), .25, .19, 1.35, .14)
L('neck', (0, 2.1, -.05), (0, 2.28, -.17), .2, .17, 1.15, .1)
O('head', (0, 2.37, -.2), .175, .98, .07)
L('head', (0, 2.42, -.2), (0, 2.55, -.13), .13, .06, .8, .1)                # the high crest
L('head', (-.1, 2.405, -.335), (.1, 2.405, -.335), .04, .04, 1, .04)        # the brow
O('head', (0, 2.33, -.33), .075, 1.2, .05)
O('head', (0, 2.345, -.392), .033, 1.4, .025)
L('jaw', (-.045, 2.255, -.335), (.045, 2.255, -.335), .062, .062, 1, .045)
L('jaw', (0, 2.2, -.29), (0, 2.12, -.26), .085, .045, 1.1, .06)               # the beard
A.carve((-.055, 2.283, -.42), (.055, 2.283, -.42), .008, .008, 1, .008)
for s, n in ((-1, 'L'), (1, 'R')):
    A.carve((.07 * s, 2.372, -.40), (.07 * s, 2.372, -.35), .026, .02, 1, .02)
    A.orb('head', (.068 * s, 2.37, -.352), .022, srgb('#8a5a24'), .08)
    A.orb('head', (.069 * s, 2.371, -.367), .0095, srgb('#050403'), .05); A.orb('head', (.064 * s, 2.377, -.3735), .0035, srgb('#ffffff'), .05)
    L('head', (.165 * s, 2.35, -.18), (.19 * s, 2.37, -.17), .035, .025, .7, .03)
    t, k, a = np.array((.17 * s, 1.22, .02)), np.array((.2 * s, .7, -.05)), np.array((.2 * s, .14, .07))
    L('thigh' + n, t, k, .225, .145, .95, .1); L('shin' + n, k, a, .145, .095, 1, .08); L('shin' + n, k + (0, -.1, .05), k + (0, -.3, .06), .135, .1, 1, .08)
    L('foot' + n, a + (0, -.05, .02), a + (.02 * s, -.08, -.27), .085, .07, 1.25, .05)
    for i in range(5):
        x = (-.075 + .037 * i) * s
        O('foot' + n, a + (.02 * s + x, -.1, -.345 + .012 * i), .031 - .003 * i, 1, .015)
    sh, el, w = np.array((.4 * s, 2.0, -.02)), np.array((.52 * s, 1.46, .05)), np.array((.53 * s, .98, -.08))
    O('arm' + n, sh, .19, 1, .12); L('arm' + n, sh, el, .15, .11, 1, .08); L('fore' + n, el, w, .118, .075, 1, .06)
    L('hand' + n, w, w + (-.005 * s, -.13, -.02), .062, .058, .75, .04)
    for i in range(4):
        z = -.075 + i * .036
        L('hand' + n, w + (0, -.14, z), w + (-.015 * s, -.27 + .02 * abs(i - 1.3), z - .015), .023, .017, 1, .015)
    L('hand' + n, w + (-.02 * s, -.05, -.06), w + (-.05 * s, -.15, -.115), .023, .018, 1, .02)
n1, n2, n3 = noise(6), noise(19), noise(23)


def bare(x, y, z):
    """Where there is skin and no fur: the face, palms and soles."""
    face = smooth(.115, .085, np.hypot(x * .95, (y - 2.335) * .82)) * smooth(-.31, -.34, z) * smooth(2.23, 2.26, y)
    hand = smooth(.90, .84, y) * (np.abs(x) > .44)
    foot = smooth(.09, .05, y)
    return np.clip(face + hand + foot, 0, 1)


def relief(x, y, z):
    # locks: long down the body, clumped
    k = 1 - bare(x, y, z)
    a = n1(x * 1.0, y * .22, z * 1.0, .035) + .7 * n2(x, y * .3, z, .07)
    return k * (.012 * a - .012) + .002 * n3(x, y, z, .03)


def color(P, N, shade):
    x, y, z = P.T
    k = bare(x, y, z)
    lock = n1(x, y * .22, z, .035) + .7 * n2(x, y * .3, z, .07)
    c = mix(srgb('#46331f'), srgb('#8b6b49'), smooth(-.8, .9, -lock))
    c = mix(c, srgb('#b39165'), .5 * smooth(.2, .9, n2(x, y, z, .4)))
    moss = smooth(.5, .9, N[:, 1]) * smooth(1.85, 2.05, y) * smooth(2.28, 2.2, y) * smooth(-.1, .4, n1(x, y, z, .12) + .3)
    c = mix(c, srgb('#5c7a2c'), .8 * moss)
    c = mix(c, mix(srgb('#a07f68'), srgb('#6d5143'), smooth(.0, .6, n3(x, y, z, .06))), k)
    c = c * (.42 + .58 * shade)[:, None]
    return c, np.where(k > .5, .55, .9)


if __name__ == '__main__':
    A.save(sys.argv[1], A.build(color, relief, scale=1.0, uv=.35, ao=(.02, .06, .16), soft=.045), name='bigfoot')
