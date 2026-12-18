"""Build Dax's body: the crowd's Male_Adult_06 GLB with sharper colour maps.

Usage (from the repository root, Python 3 with Pillow):
    python3 assets/imports/rocketbox-crowd/fetch.py /tmp/fog-crowd
    python3 assets/imports/rocketbox-crowd/dax.py /tmp/fog-crowd public/models/crowd/Male_Adult_06.glb public/models/crowd/dax.glb

Dax (Race Dax, waterfront/race) is the one crowd body the player sees up close: in the two-shot
beside his car, pulled out of it, and running for the taxi. The crowd files cap every map at
512 px (README.md). Here the body and head colour maps are made again from the pinned 2048 px
upstream sources at 1024 px. The mesh, rig, clips, normal maps and hair stay the crowd file's
own, so his body is the same skeleton and the same clips as before. Only these bytes change.

Memory: the two colour maps go from 512 to 1024 px. In the game (src/render/crowd-avatar-compact.ts)
the colour atlas of this one body grows by about 10 MB of GPU memory; the normal atlas does not change.
"""
from pathlib import Path
import io, json, struct, sys

from PIL import Image

SIDE = 1024
HAIR_ROUGHNESS = 0.95
QUALITY = 90
# The crowd GLB's image name -> the upstream texture it was made from (fetch.py reads the
# names from Male_Adult_06.fbx: the m011 set).
# The hair's opacity map: m011_opacity_color.tga at 512 px, as the crowd file, but its black
# texels (luma under HAIR_BLACK: an under-fringe strip and a few shadow locks) are drawn in a dark
# hair brown with thinner alpha. Upstream blends them as soft shadow; the game draws hair with an
# alpha cut (HAIR_ALPHA_CUT), which made them hard black bands.
HAIR = 'm011_opacity_color'
HAIR_BLACK = 16
HAIR_SHADOW_RGB = (38, 25, 16)
HAIR_SHADOW_ALPHA = 0.55
COLOUR = {
    'Male_Adult_06_body_color': 'm011_body_color.tga',
    'Male_Adult_06_head_color': 'm011_head_color.tga',
}


def read_glb(path: Path):
    data = path.read_bytes()
    magic, version, total = struct.unpack('<III', data[:12])
    if magic != 0x46546C67 or version != 2:
        raise SystemExit(f'{path}: not a glTF 2.0 binary')
    json_len, json_type = struct.unpack('<II', data[12:20])
    doc = json.loads(data[20:20 + json_len])
    at = 20 + json_len
    bin_len, bin_type = struct.unpack('<II', data[at:at + 8])
    if json_type != 0x4E4F534A or bin_type != 0x004E4942:
        raise SystemExit(f'{path}: unexpected chunk layout')
    return doc, data[at + 8:at + 8 + bin_len]


def write_glb(path: Path, doc, views):
    """Lay the buffer views out again, in order, each on a 4-byte boundary."""
    blob = bytearray()
    for view, payload in zip(doc['bufferViews'], views):
        blob += b'\0' * (-len(blob) % 4)
        view['byteOffset'] = len(blob)
        view['byteLength'] = len(payload)
        blob += payload
    blob += b'\0' * (-len(blob) % 4)
    doc['buffers'] = [{'byteLength': len(blob)}]
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(text) + 8 + len(blob))
    out += struct.pack('<II', len(text), 0x4E4F534A) + text
    out += struct.pack('<II', len(blob), 0x004E4942) + bytes(blob)
    path.write_bytes(out)


def jpeg(src: Path) -> bytes:
    image = Image.open(src).convert('RGB')
    if image.size != (2048, 2048):
        raise SystemExit(f'{src}: expected the 2048 px upstream source, got {image.size}')
    image = image.resize((SIDE, SIDE), Image.LANCZOS)
    buf = io.BytesIO()
    # (baseline, no metadata: the GLB carries the licence in asset.copyright, as the crowd files do)
    image.save(buf, 'JPEG', quality=QUALITY, optimize=True, subsampling=0)
    return buf.getvalue()


def hair_png(src: Path) -> bytes:
    image = Image.open(src).convert('RGBA')
    if image.size != (2048, 2048):
        raise SystemExit(f'{src}: expected the 2048 px upstream source, got {image.size}')
    r, g, b, a = image.split()
    # (the black texels: the under-fringe strip and a few shadow locks)
    black = Image.merge('RGB', (r, g, b)).convert('L').point(lambda v: 255 if v < HAIR_BLACK else 0)
    thin = a.point(lambda v: int(v * HAIR_SHADOW_ALPHA))
    tint = Image.new('RGBA', image.size, HAIR_SHADOW_RGB + (0,))
    tint.putalpha(thin)
    image.paste(tint, (0, 0), black)
    image = image.resize((512, 512), Image.LANCZOS)
    buf = io.BytesIO()
    image.save(buf, 'PNG', optimize=True)
    return buf.getvalue()


def hair_normals(doc, views):
    """Point every hair-card normal away from the middle of the hair (a soft round head of hair).

    Upstream blends the cards, so a card's facing hardly shows. Drawn with an alpha cut and lit, the
    cards whose normals face the scalp go dark: a black band along the hairline and dark streaks
    on the back of the head. Normals out from the hair's middle light every card as one mass.
    """
    prims = [p for m in doc['meshes'] for p in m['primitives'] if doc['materials'][p['material']].get('name') == 'crowd_hair']
    if len(prims) != 1:
        raise SystemExit('expected one crowd_hair primitive')
    pos_acc = doc['accessors'][prims[0]['attributes']['POSITION']]
    nrm_acc = doc['accessors'][prims[0]['attributes']['NORMAL']]
    for acc in (pos_acc, nrm_acc):
        view = doc['bufferViews'][acc['bufferView']]
        if acc['componentType'] != 5126 or acc['type'] != 'VEC3' or view.get('byteStride', 12) != 12:
            raise SystemExit('hair positions/normals: expected tightly packed float VEC3')
    lo, hi = pos_acc['min'], pos_acc['max']
    # (the middle of the hair: its box's middle across, a little below its middle in height)
    cx, cy, cz = (lo[0] + hi[0]) / 2, lo[1] + 0.42 * (hi[1] - lo[1]), (lo[2] + hi[2]) / 2
    pos = views[pos_acc['bufferView']]
    po = pos_acc.get('byteOffset', 0)
    nrm = bytearray(views[nrm_acc['bufferView']])
    no = nrm_acc.get('byteOffset', 0)
    for i in range(pos_acc['count']):
        x, y, z = struct.unpack_from('<3f', pos, po + 12 * i)
        dx, dy, dz = x - cx, y - cy, z - cz
        n = (dx * dx + dy * dy + dz * dz) ** 0.5 or 1.0
        struct.pack_into('<3f', nrm, no + 12 * i, dx / n, dy / n, dz / n)
    views[nrm_acc['bufferView']] = bytes(nrm)
    # Each card's winding to match: the game draws both sides of a card and turns the normal of a
    # back face round, so a card wound toward the scalp would be lit from inside.
    idx_acc = doc['accessors'][prims[0]['indices']]
    fmt = {5123: 'H', 5125: 'I'}[idx_acc['componentType']]
    size = struct.calcsize(fmt)
    io_ = idx_acc.get('byteOffset', 0)
    idx = bytearray(views[idx_acc['bufferView']])
    corner = lambda k: struct.unpack_from('<3f', pos, po + 12 * k)
    for t in range(idx_acc['count'] // 3):
        i0, i1, i2 = struct.unpack_from('<3' + fmt, idx, io_ + 3 * size * t)
        a0, a1, a2 = corner(i0), corner(i1), corner(i2)
        u = [a1[k] - a0[k] for k in range(3)]
        v = [a2[k] - a0[k] for k in range(3)]
        face = (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
        mid = [(a0[k] + a1[k] + a2[k]) / 3 - (cx, cy, cz)[k] for k in range(3)]
        if face[0] * mid[0] + face[1] * mid[1] + face[2] * mid[2] < 0:
            struct.pack_into('<3' + fmt, idx, io_ + 3 * size * t, i0, i2, i1)
    views[idx_acc['bufferView']] = bytes(idx)


def main():
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    sources, crowd, out = Path(sys.argv[1]) / 'Male_Adult_06', Path(sys.argv[2]), Path(sys.argv[3])
    doc, blob = read_glb(crowd)
    views = [blob[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']] for v in doc['bufferViews']]
    done = set()
    for image in doc['images']:
        name = image.get('name')
        if name in COLOUR:
            views[image['bufferView']] = jpeg(sources / COLOUR[name])
            image['mimeType'] = 'image/jpeg'
            done.add(name)
        elif name == HAIR:
            views[image['bufferView']] = hair_png(sources / 'm011_opacity_color.tga')
            image['mimeType'] = 'image/png'
            done.add(name)
    if done - {HAIR} != set(COLOUR) or HAIR not in done:
        raise SystemExit(f'{crowd}: maps not found: {sorted((set(COLOUR) | {HAIR}) - done)}')
    # The hair cards: matte, as the player's hair (src/render/player-body.ts HAIR_ROUGHNESS). At the
    # crowd's 0.56 the sky lights the cards seen edge-on as a grey band along the hairline.
    for material in doc['materials']:
        if material.get('name') == 'crowd_hair':
            material.setdefault('pbrMetallicRoughness', {})['roughnessFactor'] = HAIR_ROUGHNESS
    hair_normals(doc, views)
    doc.setdefault('scenes', [{}])[0].setdefault('extras', {})['character'] = 'dax'
    write_glb(out, doc, views)
    print(f'{out}: {out.stat().st_size / 1e6:.2f} MB')


if __name__ == '__main__':
    main()
