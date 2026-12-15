#!/usr/bin/env python3
"""The grid starters' number plates (waterfront/load-time/grid-fleet.mjs), cut from the fleet's own textures.

  python3 waterfront/load-time/grid-plates/make.py        (needs Pillow and NumPy; run from the repository root)

The six starter cars on the opening grid carry no textures, so their plates were plain grey until the full
models arrived. This cuts each family's plate out of the picture its full model already uses (the cream
plate in the body atlas of the four family cars, the plate picture of the two sports cars), packs the
cuts (each distinct plate once) into one small sheet and writes where each came from and went to:
  plates.webp   the sheet (one picture for all six starters), with a plain white corner
  plates.json   { white: [u, v], plates: { family: [ { from: [u0, v0, u1, v1], to: [u0, v0, u1, v1] }, ... ] } }
                (texture coordinates)
The build draws a starter's trim with the sheet: it moves the plates' corners from `from` to `to` and points
every other corner at the white spot.
Nothing is drawn here: the registrations are the ones the full models show, so nothing changes when a
starter is replaced by its full model.
"""
import io, json, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
FLEET = ROOT / 'public/models/waterfront-fleet'
OUT = Path(__file__).resolve().parent
FAMILIES = ['sedan', 'compact-hatch', 'short-pickup', 'utility-suv', 'longshore-roadster', 'riptide-spider']
CELL = (96, 48)   # a plate on the sheet, as it lies in its source (an upright one is 48 x 96)
SHEET = (384, 96)
SAME, SAME_CAR = 8, 30   # two cuts are one picture when they differ by less than this a channel on average (0 to 255)
WHITE = 32   # the side of the sheet's plain white corner (bottom right)
BORDER = {'longshore-roadster': 11, 'riptide-spider': 11}   # texels of dark frame outside the cream field
SURROUND = 3   # the family cars' plate faces reach 2 to 3 texels past the cream field

def glb_images(path):
    """name -> bytes of each picture in a GLB, and material name -> the name of its base colour picture."""
    data = path.read_bytes()
    length = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20 + length])
    bin_at = 20 + length + 8
    pictures = []
    for image in doc.get('images', []):
        view = doc['bufferViews'][image['bufferView']]
        start = bin_at + view.get('byteOffset', 0)
        pictures.append((image.get('name', ''), data[start:start + view['byteLength']]))
    def source(texture):
        t = doc['textures'][texture]
        return t.get('extensions', {}).get('EXT_texture_webp', {}).get('source', t.get('source'))
    base = {}
    for material in doc['materials']:
        tex = material.get('pbrMetallicRoughness', {}).get('baseColorTexture')
        if tex is not None: base[material['name']] = pictures[source(tex['index'])]
    return base

def components(mask):
    h, w = mask.shape
    seen = np.zeros_like(mask, bool)
    for y, x in zip(*np.nonzero(mask)):
        if seen[y, x]: continue
        stack, box, n = [(y, x)], [x, y, x, y], 0
        seen[y, x] = True
        while stack:
            cy, cx = stack.pop(); n += 1
            box = [min(box[0], cx), min(box[1], cy), max(box[2], cx), max(box[3], cy)]
            for ny, nx in ((cy + 1, cx), (cy - 1, cx), (cy, cx + 1), (cy, cx - 1)):
                if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                    seen[ny, nx] = True; stack.append((ny, nx))
        yield box[0], box[1], box[2] + 1, box[3] + 1, n

def plate_boxes(picture):
    """The cream plates of a picture: filled boxes about twice as long as they are wide, lying or upright."""
    rgb = np.asarray(picture.convert('RGB')).astype(int)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    cream = (r > 215) & (g > 210) & (b > 180) & (b < 240) & (r - b > 6)
    boxes = []
    for x0, y0, x1, y1, n in components(cream):
        w, h = x1 - x0, y1 - y0
        long, short = max(w, h), min(w, h)
        if not (short >= 30 and 60 <= long <= 420 and 1.5 < long / short < 2.4 and n > 0.5 * w * h): continue
        # (a plate has dark characters on it; a cream swatch of the same shape has none)
        ink = (rgb[y0:y1, x0:x1].sum(axis=2) < 300).mean()
        if 0.12 < ink < 0.45: boxes.append((x0, y0, x1, y1))
    return sorted(boxes)

def main():
    sheet = Image.new('RGB', SHEET, (236, 233, 220))
    table, cells, x, y, row = {}, [], 0, 0, 0
    for family in FAMILIES:
        base = glb_images(FLEET / f'{family}.glb')
        name, data = base.get('plate') or base['paint']
        picture = Image.open(io.BytesIO(data)).convert('RGB')
        boxes = plate_boxes(picture)
        if not 1 <= len(boxes) <= 2: sys.exit(f'{family}: expected one or two plates in {name}, found {boxes}')
        table[family] = []
        for x0, y0, x1, y1 in boxes:
            pad = BORDER.get(family, SURROUND)
            x0, y0, x1, y1 = x0 - pad, y0 - pad, x1 + pad, y1 + pad
            upright = y1 - y0 > x1 - x0
            w, h = (CELL[1], CELL[0]) if upright else CELL
            cut = picture.crop((x0, y0, x1, y1)).resize((w, h), Image.LANCZOS)
            # A car's front and rear plates, and the two sports cars' plates, are one picture: keep it once.
            # (a car's two plates lie a fraction of a texel apart in its picture, so they compare more loosely)
            same = next((at for kept, at, of in cells if kept.size == cut.size and
                         np.abs(np.asarray(kept).astype(int) - np.asarray(cut).astype(int)).mean() < (SAME_CAR if of == family else SAME)), None)
            if same is None:
                if x + w > SHEET[0]: x, y, row = 0, y + row, 0
                sheet.paste(cut, (x, y))
                same = (x, y)
                cells.append((cut, same, family))
                x, row = x + w, max(row, h)
            W, H = picture.size
            # (half a texel in on the sheet: a plate's edge never samples its neighbour)
            table[family].append({'from': [x0 / W, y0 / H, x1 / W, y1 / H],
                                  'to': [(same[0] + .5) / SHEET[0], (same[1] + .5) / SHEET[1],
                                         (same[0] + w - .5) / SHEET[0], (same[1] + h - .5) / SHEET[1]]})
    if y + row > SHEET[1]: sys.exit('the sheet is full')
    # A plain white spot for everything on a starter that is not a plate (its colour comes from its vertices).
    wx, wy = SHEET[0] - WHITE, SHEET[1] - WHITE
    if x > wx and y + row > wy: sys.exit('no room for the white spot')
    sheet.paste((255, 255, 255), (wx, wy, SHEET[0], SHEET[1]))
    table = {'white': [(wx + WHITE / 2) / SHEET[0], (wy + WHITE / 2) / SHEET[1]], 'plates': table}
    sheet.save(OUT / 'plates.webp', 'WEBP', quality=90, method=6)
    (OUT / 'plates.json').write_text(json.dumps(table) + '\n')
    print(f'plates.webp {(OUT / "plates.webp").stat().st_size} bytes, {len(cells)} pictures;', {k: len(v) for k, v in table['plates'].items()})

if __name__ == '__main__': main()
