"""A repeating picture of long fur as a normal map (our own, from combed noise): python3 fur.py OUT.webp"""
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter1d, map_coordinates

N, rng = 512, np.random.default_rng(8)
y, x = np.mgrid[0:N, 0:N].astype(float)


def hairs(thick, long, wave):
    """Noise smeared down the picture: strands `thick` px wide and `long` px long, bent sideways into locks."""
    h = gaussian_filter1d(gaussian_filter1d(rng.normal(size=(N, N)), long, axis=0, mode='wrap'), thick, axis=1, mode='wrap')
    bend = wave * np.sin(2 * np.pi * (2 * y / N + np.sin(2 * np.pi * x / N) * .4)) + wave * .6 * np.sin(2 * np.pi * (3 * x / N + y / N))
    return map_coordinates(h / h.std(), [y, x + bend], order=1, mode='grid-wrap')


h = hairs(1.3, 26, 9) + 1.5 * hairs(4, 44, 14) + 2.2 * hairs(11, 60, 18)
gx, gy = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * .55, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * .55
n = np.stack([-gx, gy, np.ones_like(h)], -1)
n /= np.linalg.norm(n, axis=-1, keepdims=True)
Image.fromarray(np.uint8((n * .5 + .5) * 255)).save(sys.argv[1], quality=78, method=6)
