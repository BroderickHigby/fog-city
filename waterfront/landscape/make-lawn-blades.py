"""Draws lawn-blades.webp: a mown lawn from above, as light and shade only (mean 0.5), that tiles.

    python3 waterfront/landscape/make-lawn-blades.py

The tile is 1.28 m (lawn-blades.js samples it at that size): 24,000 blades of 3 to 8 cm lie in
clumps over each other, each dark at its root and light at its tip, the later ones higher and lighter.
Original artwork, made here from random numbers.
"""
import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SIZE, UP = 512, 3
rng = random.Random(41)
N = SIZE * UP
PX = N / 1.28  # pixels per metre
image = Image.new("L", (N, N), 46)
draw = ImageDraw.Draw(image)
GRID = 20  # one clump in each cell of a jittered grid, so that the soil never shows in large holes
clumps = [((i + rng.random()) * N / GRID, (k + rng.random()) * N / GRID, rng.random() * math.tau) for i in range(GRID) for k in range(GRID)]
BLADES = 24000
for i in range(BLADES):
    level = i / BLADES
    cx, cz, turn = rng.choice(clumps)
    x, z = cx + rng.gauss(0, 0.05 * PX), cz + rng.gauss(0, 0.05 * PX)
    a = turn + rng.gauss(0, 0.9)
    length, width = rng.uniform(0.03, 0.08) * PX, rng.uniform(0.003, 0.006) * PX
    bend, tone = rng.gauss(0, 0.5), rng.uniform(0.6, 1.12) * (0.62 + 0.38 * level)
    points = [(x, z)]
    for k in range(4):
        b = a + bend * k / 4
        points.append((points[-1][0] + math.cos(b) * length / 4, points[-1][1] + math.sin(b) * length / 4))
    for ox in (-N, 0, N):
        for oz in (-N, 0, N):
            if not all(-0.1 * PX < p + o < N + 0.1 * PX for p, o in ((x, ox), (z, oz))):
                continue
            for k in range(4):
                (x0, z0), (x1, z1) = points[k], points[k + 1]
                shade = int(min(255, tone * (70 + 150 * (k + 0.5) / 4)))
                draw.line((x0 + ox, z0 + oz, x1 + ox, z1 + oz), fill=shade, width=max(1, round(width * (1 - 0.18 * k))))
small = np.asarray(image.resize((SIZE, SIZE), Image.BOX), dtype=np.float32)
# Take out what is wider than a clump, so that the repeat does not show, then centre on 0.5.
wide = np.asarray(Image.fromarray(np.tile(small, (3, 3)).astype(np.uint8)).filter(ImageFilter.GaussianBlur(24)), dtype=np.float32)[SIZE:2 * SIZE, SIZE:2 * SIZE]
flat = small - wide
flat = np.clip(127.5 + flat * (46 / flat.std()), 0, 255)
flat += 127.5 - flat.mean()
out = Path(__file__).with_name("lawn-blades.webp")
Image.fromarray(np.clip(flat, 0, 255).astype(np.uint8)).save(out, quality=82, method=6)
print(out, out.stat().st_size, "bytes, mean", flat.mean(), "deviation", flat.std())
