#!/usr/bin/env python3
"""Makes the phone's small copies of the large loose pictures (trees, streets, decks, house and pier materials).

    python3 scripts/assets/phone-pictures.py            (needs numpy and Pillow with WebP; about 20 s)
    python3 scripts/assets/phone-pictures.py --check    (writes nothing; fails when a copy is missing or out of date)

A phone draws a picture with color at most 512 px a side, one without color at most 256 (waterfront/air-perf/
texture-gate.js, load-time/device-profile.mjs). The browser still decodes the whole file first: 17 MB for 2048 x 2048.
On Bay Street the trees of several parks ask for the same leaf pictures at once, some 400 MB in 6 seconds, and iOS stops
a page near 2,048 MB. So a phone loads a copy that already has its size: waterfront/load-time/phone-pictures.mjs.

Each copy pixel is the mean of the pixels it covers, as in the graphics chip's own smaller sizes: colors are averaged as
light, leaves by how solid they are, and maps without color as they are stored.

Writes public/textures/phone/ (listed in waterfront/public-assets.txt), the list of keys the game reads
(waterfront/load-time/phone-pictures.json) and the record of what each copy was made from (phone-pictures.json here).
Run it again after a change to one of the pictures; waterfront/load-time/phone-pictures.spec-node.mjs says when.
"""
import hashlib
import json
import re
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

REPO = Path(__file__).resolve().parents[2]
FOLDERS = [
    "public/textures/vegetation/*.webp",
    "public/textures/surfaces/*.webp",
    "waterfront/deck-surfaces/*.webp",
    "waterfront/marina-houses/textures/*.webp",
    "waterfront/marina-houses/kit/textures/stucco-detail.webp",
    "waterfront/soma-streets/precast-*.webp",
    "waterfront/pier39/plaza-pavers*.webp",
    "waterfront/pier39/timber*.webp",
    "waterfront/ballpark/textures/brick-*.webp",
    "waterfront/fishermans-wharf/painted-timber.webp",
]
COLOR_PX, DATA_PX = 512, 256
DATA = re.compile(r"normal|orm|rough|^stucco-detail\.")  # maps the game reads as numbers, not as colors
QUALITY = {"color": 90, "data": 94}
COPIES = REPO / "public/textures/phone"
LIST = REPO / "waterfront/load-time/phone-pictures.json"
RECORD = REPO / "scripts/assets/phone-pictures.json"
INVENTORY = REPO / "waterfront/public-assets.txt"


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def key_of(source):
    """The file's name in the load gate (waterfront/load-time/policy.mjs assetKey) in a built game."""
    return source.removeprefix("public/") if source.startswith("public/") else "asset:" + source.rsplit("/", 1)[1]


def copy_of(key):
    """As phoneFile() in waterfront/load-time/phone-pictures.mjs."""
    return "textures/phone/" + key.removeprefix("textures/").replace("asset:", "asset/")


def light(v):
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def srgb(v):
    return np.where(v <= 0.0031308, v * 12.92, 1.055 * np.maximum(v, 0) ** (1 / 2.4) - 0.055)


def small(picture, size, color):
    pixels = np.asarray(picture, dtype=np.float32) / 255
    mean = lambda plane: np.asarray(Image.fromarray(plane.astype(np.float32)).resize(size, Image.BOX))
    rgb = light(pixels[..., :3]) if color else pixels[..., :3]
    if pixels.shape[2] == 4:
        alpha = pixels[..., 3]
        solid = mean(alpha)
        # (where nothing is solid, the plain mean: the color around a leaf, which the graphics chip blends in at its edge)
        planes = [np.where(solid > 1 / 512, mean(rgb[..., c] * alpha) / np.maximum(solid, 1e-6), mean(rgb[..., c])) for c in range(3)]
    else:
        solid, planes = None, [mean(rgb[..., c]) for c in range(3)]
    out = np.stack(planes, axis=2)
    out = srgb(out) if color else out
    if solid is not None:
        out = np.dstack([out, solid])
    return Image.fromarray(np.rint(np.clip(out, 0, 1) * 255).astype(np.uint8))


def make(source):
    path = REPO / source
    color = not DATA.search(path.name)
    limit = COLOR_PX if color else DATA_PX
    with Image.open(path) as picture:
        side = max(picture.size)
        if side <= limit:
            return None
        size = tuple(max(1, round(s * limit / side)) for s in picture.size)
        key = key_of(source)
        copy = REPO / "public" / copy_of(key)
        copy.parent.mkdir(parents=True, exist_ok=True)
        mode = "RGBA" if "A" in picture.getbands() else "RGB"
        kind = "color" if color else "data"
        small(picture.convert(mode), size, color).save(copy, "WEBP", quality=QUALITY[kind], alpha_quality=100, method=6, exact=True)
    return key, {"source": source, "made_from": sha(path), "copy": sha(copy), "kind": kind, "size": list(size)}


def sources():
    files = sorted({p.relative_to(REPO).as_posix() for folder in FOLDERS for p in REPO.glob(folder)})
    names = {}
    for file in files:
        if not file.startswith("public/"):
            others = [p for top in ("waterfront", "src") for p in (REPO / top).rglob(file.rsplit("/", 1)[1])]
            assert len(others) == 1, f"two files are named {file.rsplit('/', 1)[1]}: a built game cannot tell them apart"
        assert names.setdefault(key_of(file), file) == file
    return files


def check(files):
    record = json.loads(RECORD.read_text())["pictures"]
    late = [k for k, r in record.items() if not (REPO / r["source"]).exists() or sha(REPO / r["source"]) != r["made_from"]
            or not (REPO / "public" / copy_of(k)).exists() or sha(REPO / "public" / copy_of(k)) != r["copy"]]
    assert not late, "out of date: " + ", ".join(late)
    print(len(record), "copies are up to date")


if __name__ == "__main__":
    files = sources()
    if "--check" in sys.argv:
        check(files)
        sys.exit()
    with ProcessPoolExecutor() as pool:
        made = dict(sorted(m for m in pool.map(make, files) if m))
    keep = {REPO / "public" / copy_of(key) for key in made}
    for old in COPIES.rglob("*.webp"):
        if old not in keep:
            old.unlink()
    LIST.write_text(json.dumps(list(made), indent=0) + "\n")
    RECORD.write_text(json.dumps({"made_by": "scripts/assets/phone-pictures.py", "pictures": made}, indent=1) + "\n")
    lines = [l for l in INVENTORY.read_text().splitlines() if not l.startswith("textures/phone/")]
    at = next(i for i, l in enumerate(lines) if l.startswith("textures/") and l > "textures/phone/")
    INVENTORY.write_text("\n".join(lines[:at] + sorted(copy_of(k) for k in made) + lines[at:]) + "\n")
    before = sum((REPO / r["source"]).stat().st_size for r in made.values())
    after = sum(p.stat().st_size for p in keep)
    print(len(made), "copies,", round(after / 1e6, 2), "MB in place of", round(before / 1e6, 1), "MB")
