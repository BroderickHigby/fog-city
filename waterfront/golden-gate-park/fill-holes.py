"""Fill the holes the park's aerial pictures keep for buildings the game does not draw.

The pictures' alpha is the park footprint, with roads and building footprints cut out of it. A
building with no record in the street tiles leaves a hole where the bare city ground shows through
the lawn (a dark square beside the Conservatory). This fills every small hole that no drawn
building covers, with the colors round it. A second run changes nothing.

    python waterfront/golden-gate-park/fill-holes.py [--dry]      (Pillow)
"""
import glob
import json
import os
import sys
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
PATCHES = {f'park{i}': (-10320 + 1020 * i, 2300, -9300 + 1020 * i, 3500) for i in range(5)}
PATCHES['valley'] = (-5970, 2470, -5700, 2670)
MAX_M2 = 400          # larger holes are roads, parking lots and big buildings
CUT = 46              # the ground material's alpha test (.18)
COVERED = 0.25        # a hole a drawn building covers this much of is left alone
MODELED = {'valley'}  # the Conservatory's own model stands in for the buildings here: fill every small hole

buildings = []
for f in glob.glob(os.path.join(ROOT, 'public/tiles/sf/*.collider.json')):
    tile = json.load(open(f))
    box = tile.get('ground') or {}
    if box and (box['x0'] > -5200 or box['z0'] > 3500 or box['z0'] + (box['nz'] - 1) * box['cellSizeM'] < 2300):
        continue
    buildings += [b['footprint'] for b in tile['buildings']]


def holes(alpha):
    """Every connected patch of cut pixels that does not reach the picture's edge."""
    w, h = alpha.size
    a = alpha.tobytes()
    seen = bytearray(w * h)
    for start in range(w * h):
        if a[start] >= CUT or seen[start]:
            continue
        stack, cells, edge = [start], [], False
        seen[start] = 1
        while stack:
            p = stack.pop()
            cells.append(p)
            x, y = p % w, p // w
            if x in (0, w - 1) or y in (0, h - 1):
                edge = True
            for q, ok in ((p - 1, x > 0), (p + 1, x < w - 1), (p - w, y > 0), (p + w, y < h - 1)):
                if ok and not seen[q] and a[q] < CUT:
                    seen[q] = 1
                    stack.append(q)
        if not edge:
            yield cells


def fill(name, bounds, dry):
    path = os.path.join(HERE, name + '.webp')
    im = Image.open(path).convert('RGBA')
    w, h = im.size
    sx, sz = w / (bounds[2] - bounds[0]), h / (bounds[3] - bounds[1])
    built = Image.new('L', im.size, 0)
    draw = ImageDraw.Draw(built)
    for ring in buildings:
        pts = [((x - bounds[0]) * sx, (z - bounds[1]) * sz) for x, z in ring]
        if any(-50 < x < w + 50 and -50 < y < h + 50 for x, y in pts):
            draw.polygon(pts, fill=255)
    built = built.tobytes()
    mask = bytearray(w * h)
    for cells in holes(im.getchannel('A')):
        m2 = len(cells) / (sx * sz)
        if m2 > MAX_M2 or (name not in MODELED and sum(1 for p in cells if built[p]) > COVERED * len(cells)):
            continue
        x = sum(p % w for p in cells) / len(cells) / sx + bounds[0]
        z = sum(p // w for p in cells) / len(cells) / sz + bounds[1]
        if m2 >= 6:
            print(f'{name}: {m2:.0f} m2 at {x:.0f}, {z:.0f}')
        for p in cells:
            mask[p] = 255
    if dry or not any(mask):
        return
    hole = Image.frombytes('L', im.size, bytes(mask)).filter(ImageFilter.MaxFilter(3))
    # colors spread inward from the edge of each hole, a pixel a step
    rgb, todo = im.convert('RGB').load(), {(i % w, i // w) for i, v in enumerate(hole.tobytes()) if v}
    while todo:
        ring = {}
        for x, y in todo:
            near = [rgb[x + i, y + j] for i in (-1, 0, 1) for j in (-1, 0, 1)
                    if 0 <= x + i < w and 0 <= y + j < h and (x + i, y + j) not in todo]
            if near:
                ring[x, y] = tuple(sum(c) // len(near) for c in zip(*near))
        for (x, y), c in ring.items():
            rgb[x, y] = c
        todo -= ring.keys()
    out = Image.new('RGBA', im.size)
    source = im.load()
    pixels, holed = out.load(), hole.load()
    for y in range(h):
        for x in range(w):
            pixels[x, y] = (*rgb[x, y], 255) if holed[x, y] else source[x, y]
    out.save(path, quality=90, method=6)


for patch, box in PATCHES.items():
    fill(patch, box, '--dry' in sys.argv)
