#!/usr/bin/env python3
"""The one picture of the phone race's road: waterfront/phone-race/looks/road.webp, 512 px, tileable.
Red: asphalt grain (from the city's own asphalt scan, public/textures/surfaces/sources.json). Green: soft blotches.
Blue: distance to the nearest crack (0 on it). Run: python3 scripts/assets/phone-road-picture.py"""
import os
import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
N = 512
rng = np.random.default_rng(7)

scan = np.asarray(Image.open(os.path.join(ROOT, 'public/textures/surfaces/asphalt_albedo.webp')).convert('L').resize((N, N), Image.LANCZOS), dtype=np.float32)
f = np.fft.rfft2(scan); f[:5, :5] = 0; f[-4:, :5] = 0  # no large tones: green holds those
grain = np.fft.irfft2(f, s=(N, N)); grain = np.clip(.5 + grain / (5.5 * grain.std()), 0, 1)

fy, fx = np.fft.fftfreq(N)[:, None] * N, np.fft.rfftfreq(N)[None] * N
r = np.hypot(fx, fy); r[0, 0] = 1
def cloud(power, low, high):
    spec = np.fft.rfft2(rng.standard_normal((N, N))) * r ** -power * (r >= low) * (r <= high)
    c = np.fft.irfft2(spec, s=(N, N)); return c / c.std()
blotch = np.clip(.5 + cloud(1.6, 1, 60) * .19, 0, 1)

# Cracks: the borders of a tileable Voronoi net, bent by noise, kept in some places only.
pts = rng.random((17, 2)) * N
warp = [cloud(1.3, 4, 120) * 7 for _ in range(2)]
yy, xx = np.mgrid[0:N, 0:N].astype(np.float32)
xx, yy = xx + warp[0], yy + warp[1]
near = np.full((2, N, N), 1e9)
for px, py in pts:
    for ox in (-N, 0, N):
        for oy in (-N, 0, N):
            d = np.hypot(xx - px - ox, yy - py - oy)
            near = np.sort(np.stack([near[0], near[1], d]), axis=0)[:2]
crack = np.clip((near[1] - near[0]) / 9, 0, 1)
crack = np.clip(crack + np.clip(cloud(1.8, 1, 5) * .8 + .1, 0, 1), 0, 1)

out = np.stack([grain, blotch, crack], -1)
Image.fromarray((out * 255 + .5).astype(np.uint8)).save(os.path.join(ROOT, 'waterfront/phone-race/looks/road.webp'), quality=88, method=6, exact=True)
