"""A repeating picture of reptile scales as a normal map (our own, from random cells): python3 scales.py OUT.webp"""
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree

N, rng = 512, np.random.default_rng(5)
g = 26
cells = (np.stack(np.meshgrid(np.arange(g), np.arange(g)), -1).reshape(-1, 2) + rng.uniform(.12, .88, (g * g, 2))) / g
tiled = np.concatenate([cells + (i, j) for i in (-1, 0, 1) for j in (-1, 0, 1)])
y, x = np.mgrid[0:N, 0:N] / N
d, _ = cKDTree(tiled).query(np.stack([x, y], -1).reshape(-1, 2), k=2)
edge = (d[:, 1] - d[:, 0]).reshape(N, N) * g
h = 1 - np.exp(-edge * 3.2)
h += .16 * gaussian_filter(rng.normal(size=(N, N)), 3, mode='wrap') * 6 + .10 * gaussian_filter(rng.normal(size=(N, N)), 1.2, mode='wrap')
h = gaussian_filter(h, 1.1, mode='wrap')
gx, gy = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 2.6, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 2.6
n = np.stack([-gx, gy, np.ones_like(h)], -1)
n /= np.linalg.norm(n, axis=-1, keepdims=True)
Image.fromarray(np.uint8((n * .5 + .5) * 255)).save(sys.argv[1], quality=78, method=6)
