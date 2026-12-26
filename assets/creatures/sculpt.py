"""Sculpts an animal of our own design from soft shapes along its bones, for the wild surprises (waterfront/wild).

An animal is a list of bones and a list of shapes, each shape on one bone. The shapes melt into one body (a smooth
union of distances), marching cubes makes the skin, and each point of the skin follows the bones whose shapes are
nearest. No outside model, scan or picture goes in. `python3 assets/creatures/trex.py OUT` writes OUT.json and
OUT.bin; `node assets/creatures/pack.mjs OUT waterfront/wild/models/trex.glb` makes the game's file.

Frame: metres, +y up, the animal faces -z, +x is its right side. Needs numpy, scipy and scikit-image.
"""
import json
import sys

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from skimage.measure import marching_cubes

FAR = 9.0


def smin(a, b, k):
    """Smooth minimum: two shapes melt into each other over about k metres."""
    if k <= 0:
        return np.minimum(a, b)
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


class Animal:
    def __init__(self, step, k=0.12):
        self.step, self.k = step, k
        self.bones, self.shapes, self.carves, self.solids = [], [], [], []

    def bone(self, name, parent, at):
        self.bones.append(dict(name=name, parent=parent, at=[float(v) for v in at]))
        return name

    def index(self, name):
        return next(i for i, b in enumerate(self.bones) if b['name'] == name)

    def limb(self, bone, a, b, ra, rb, wide=1.0, k=None, group=0):
        """A tapered rod from a to b; wide: how broad it is against how tall."""
        self.shapes.append(dict(bone=bone, a=np.array(a, float), b=np.array(b, float), ra=ra, rb=rb, wide=wide, k=k, group=group))

    def ball(self, bone, at, r, wide=1.0, k=None, group=0):
        self.limb(bone, at, at, r, r, wide, k, group)

    def carve(self, a, b, ra, rb, wide=1.0, k=0.03):
        """Takes a tapered rod away (eye sockets, nostrils)."""
        self.carves.append(dict(a=np.array(a, float), b=np.array(b, float), ra=ra, rb=rb, wide=wide, k=k))

    def solid(self, bone, verts, faces, color, rough=0.5):
        """A hard part of its own (tooth, claw, eye), stuck to one bone."""
        self.solids.append(dict(bone=bone, v=np.asarray(verts, float), f=np.asarray(faces, int), color=color, rough=rough))

    def spike(self, bone, base, tip, r, color, sides=6, rough=0.35, flat=1.0):
        base, tip = np.array(base, float), np.array(tip, float)
        d = tip - base
        d /= np.linalg.norm(d)
        u = np.cross(d, [0, 1, 0] if abs(d[1]) < 0.9 else [1, 0, 0])
        u /= np.linalg.norm(u)
        w = np.cross(d, u)
        ring = [base + r * (np.cos(t) * u + flat * np.sin(t) * w) for t in np.linspace(0, 2 * np.pi, sides, endpoint=False)]
        mid = [(base + tip) / 2 + 0.62 * (p - base) for p in ring]
        v = ring + mid + [tip]
        f = []
        for i in range(sides):
            j = (i + 1) % sides
            f += [[i, j, sides + i], [j, sides + j, sides + i], [sides + i, sides + j, 2 * sides]]
        self.solid(bone, v, f, color, rough)

    def orb(self, bone, at, r, color, rough=0.12, n=8):
        v, f = [], []
        for i in range(n + 1):
            for j in range(2 * n):
                a, b = np.pi * i / n, np.pi * j / n
                v.append(np.array(at) + r * np.array([np.sin(a) * np.cos(b), np.cos(a), np.sin(a) * np.sin(b)]))
        for i in range(n):
            for j in range(2 * n):
                a, b = i * 2 * n + j, i * 2 * n + (j + 1) % (2 * n)
                f += [[a, b, a + 2 * n], [b, b + 2 * n, a + 2 * n]]
        self.solid(bone, v, f, color, rough)

    # ------------------------------------------------------------------ the field
    @staticmethod
    def _rod(s, X, Y, Z):
        a, b, w = s['a'], s['b'], s['wide']
        d = b - a
        # (broad shapes: measured in a space squeezed across, so a cut through one is an ellipse)
        dx, dy, dz = d[0] / w, d[1], d[2]
        px, py, pz = (X - a[0]) / w, Y - a[1], Z - a[2]
        L = dx * dx + dy * dy + dz * dz
        t = np.clip((px * dx + py * dy + pz * dz) / L, 0, 1) if L > 1e-9 else 0.0
        r = s['ra'] + (s['rb'] - s['ra']) * t
        q = np.sqrt((px - t * dx) ** 2 + (py - t * dy) ** 2 + (pz - t * dz) ** 2)
        return (q - r) * min(1.0, w)

    def field(self, relief=None, margin=0.35):
        lo = np.min([np.minimum(s['a'], s['b']) - max(s['ra'], s['rb']) * max(1, s['wide']) for s in self.shapes], 0) - margin
        hi = np.max([np.maximum(s['a'], s['b']) + max(s['ra'], s['rb']) * max(1, s['wide']) for s in self.shapes], 0) + margin
        n = np.ceil((hi - lo) / self.step).astype(int) + 1
        ax = [lo[i] + self.step * np.arange(n[i]) for i in range(3)]
        groups = sorted({s['group'] for s in self.shapes})
        D = {g: np.full(n, FAR, np.float32) for g in groups}
        for s in self.shapes:
            k = self.k if s['k'] is None else s['k']
            pad = 0.5 + k
            r = max(s['ra'], s['rb'])
            near = [np.minimum(s['a'], s['b'])[i] - (r * (max(1, s['wide']) if i == 0 else 1)) - pad for i in range(3)]
            far = [np.maximum(s['a'], s['b'])[i] + (r * (max(1, s['wide']) if i == 0 else 1)) + pad for i in range(3)]
            sl = tuple(slice(max(0, int((near[i] - lo[i]) / self.step)), min(n[i], int((far[i] - lo[i]) / self.step) + 2)) for i in range(3))
            X, Y, Z = np.meshgrid(*[ax[i][sl[i]] for i in range(3)], indexing='ij', sparse=True)
            D[s['group']][sl] = smin(D[s['group']][sl], self._rod(s, X, Y, Z), k)
        # (groups meet without melting: an upper and a lower jaw)
        F = D[groups[0]]
        for g in groups[1:]:
            F = np.minimum(F, D[g])
        X, Y, Z = np.meshgrid(*ax, indexing='ij', sparse=True)
        for c in self.carves:
            F = -smin(-F, self._rod(c, X, Y, Z), c['k'])
        if relief is not None:
            band = np.abs(F) < 6 * self.step
            i = np.nonzero(band)
            F[i] += relief(ax[0][i[0]], ax[1][i[1]], ax[2][i[2]]).astype(np.float32)
        self.lo = lo
        return F

    # ------------------------------------------------------------------ the skin
    def build(self, color, relief=None, soft=0.10, ao=(0.08, 0.2, 0.45), scale=1.0, uv=1.0):
        """color(P, N, shade): linear rgb and roughness of the skin points; returns the animal's arrays."""
        F = self.field(relief)
        v, f, _, _ = marching_cubes(F, 0.0, spacing=(self.step,) * 3)
        at = v / self.step
        g = np.stack(np.gradient(gaussian_filter(F, 0.7)), -1)
        N = np.stack([map_coordinates(g[..., i], at.T, order=1) for i in range(3)], -1)
        N /= np.maximum(1e-9, np.linalg.norm(N, axis=1, keepdims=True))
        shade = np.ones(len(v))
        for h in ao:
            d = map_coordinates(F, (at + N * h / self.step).T, order=1, mode='nearest')
            shade -= 0.42 * np.clip((h - d) / h, 0, 1)
        shade = np.clip(shade, 0.15, 1)
        P = v + self.lo
        # (marching cubes winds with the field's gradient: outward faces are turned to run counter-clockwise)
        e = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
        if np.mean(np.sum(e * N[f[:, 0]], 1)) < 0:
            f = f[:, ::-1]
        # the bones each point follows
        W = np.full((len(v), len(self.bones)), 1e3)
        for s in self.shapes:
            i = self.index(s['bone'])
            W[:, i] = np.minimum(W[:, i], self._rod(s, P[:, 0], P[:, 1], P[:, 2]))
        W = np.exp(-(W - W.min(1, keepdims=True)) / soft)
        C, R = color(P, N, shade)
        verts, norms, cols, rough, faces, weights, hard = [P], [N], [C], [R], [f], [W], [np.zeros(len(P))]
        at = len(P)
        for s in self.solids:
            n = np.zeros_like(s['v'])
            fn = np.cross(s['v'][s['f'][:, 1]] - s['v'][s['f'][:, 0]], s['v'][s['f'][:, 2]] - s['v'][s['f'][:, 0]])
            mid = s['v'].mean(0)
            flip = np.sum(fn * (s['v'][s['f']].mean(1) - mid), 1) < 0
            ff = s['f'].copy()
            ff[flip] = ff[flip][:, ::-1]
            fn[flip] *= -1
            for c in range(3):
                np.add.at(n, ff[:, c], fn)
            n /= np.maximum(1e-9, np.linalg.norm(n, axis=1, keepdims=True))
            w = np.zeros((len(n), len(self.bones)))
            w[:, self.index(s['bone'])] = 1
            verts.append(s['v']); norms.append(n); weights.append(w)
            cols.append(np.tile(s['color'], (len(n), 1))); rough.append(np.full(len(n), s['rough'])); hard.append(np.ones(len(n)))
            faces.append(ff + at)
            at += len(n)
        P, N, C, R, W, H, f = (np.concatenate(x) for x in (verts, norms, cols, rough, weights, hard, faces))
        # box-mapped scales: each triangle takes the two axes it faces, points on a border are doubled
        side = np.argmax(np.abs(N[f].sum(1)), 1)
        key = f * 3 + side[:, None]
        uniq, inv = np.unique(key.ravel(), return_inverse=True)
        src, ax = uniq // 3, uniq % 3
        f = inv.reshape(-1, 3)
        P, N, C, R, W, H = P[src], N[src], C[src], R[src], W[src], H[src]
        pick = np.array([[2, 1], [0, 2], [0, 1]])[ax]
        U = np.take_along_axis(P, pick, 1) / uv
        U[H > 0.5] = 0.0
        order = np.argsort(-W, 1)[:, :4]
        w4 = np.take_along_axis(W, order, 1)
        w4[w4 < 0.02] = 0
        w4 /= w4.sum(1, keepdims=True)
        order[w4 == 0] = 0
        return dict(position=(P * scale).astype('<f4'), normal=N.astype('<f4'), uv=U.astype('<f4'),
                    color=np.concatenate([np.clip(C, 0, 1), np.clip(R, 0, 1)[:, None]], 1).astype('<f4'),
                    joints=order.astype('<u2'), weights=w4.astype('<f4'), hard=H.astype('<f4'), index=f.astype('<u4'), scale=scale)

    def save(self, out, mesh, **extra):
        parts, at = {}, 0
        with open(out + '.bin', 'wb') as fh:
            for name in ('position', 'normal', 'uv', 'color', 'joints', 'weights', 'hard', 'index'):
                a = mesh[name]
                parts[name] = dict(offset=at, shape=list(a.shape), type=a.dtype.str)
                fh.write(a.tobytes())
                at += a.nbytes
        bones = [dict(b, at=[round(v * mesh['scale'], 5) for v in b['at']]) for b in self.bones]
        json.dump(dict(parts=parts, bones=bones, **extra), open(out + '.json', 'w'))
        print(out, len(mesh['position']), 'points', len(mesh['index']), 'triangles', file=sys.stderr)


def noise(seed, cells=32):
    """Smooth, repeating 3D noise in [-1, 1]: n(x, y, z, size) with bumps about `size` metres apart."""
    g = np.random.default_rng(seed).uniform(-1, 1, (cells,) * 3)

    def n(x, y, z, size):
        q = np.stack([np.asarray(x) / size, np.asarray(y) / size, np.asarray(z) / size]) % cells
        return map_coordinates(g, q.reshape(3, -1), order=1, mode='grid-wrap').reshape(np.shape(x))
    return n


def mix(a, b, t):
    t = np.asarray(t)[..., None] if np.ndim(t) else t
    return np.asarray(a) * (1 - t) + np.asarray(b) * t


def smooth(a, b, x):
    t = np.clip((np.asarray(x) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def srgb(h):
    c = np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
