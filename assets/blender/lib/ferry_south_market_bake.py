"""Reproduce the Ferry Building's three west and south finish sets as PNGs.

Material inputs come from the game's facade, office and concrete kits and
Rob Tuytel's CC0 Sandstone Blocks 08 (https://polyhaven.com/a/sandstone_blocks_08).
The outdoor survey photographs are used only to specify placement and color.
"""
from hashlib import sha256
import json
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

import numpy as np
from PIL import Image, ImageFilter

from ferry_south_market_field_notes import draw_field_notes


LIB = Path(__file__).resolve().parent
TEXTURES = LIB.parents[2] / "public" / "textures"
IMPORT = LIB.parents[2] / "assets" / "imports" / "ferry-sandstone" / "manifest.json"


def source_scan(layer):
    entry = json.loads(IMPORT.read_text())["maps"][layer]
    path = TEXTURES / "ferry-sandstone" / entry["webp"]
    if sha256(path.read_bytes()).hexdigest() != entry["webpSha256"]:
        raise ValueError(f"Incorrect local CC0 sandstone source: {path.name}")
    return path


def rgb(path):
    with Image.open(path) as image:
        return np.asarray(image.convert("RGB"), dtype=float)


def gray_image(array):
    return Image.fromarray(np.clip(array, 0, 255).astype("uint8"))


def bake_market(work):
    def save(stem, array):
        gray_image(array).save(work / (stem + ".jpg"), quality=92, subsampling=0, optimize=True)

    raw = rgb(source_scan("diff"))
    y, x = np.indices(raw.shape[:2])
    lum = raw @ [.26, .59, .15]
    mid = np.median(lum)
    blur = np.asarray(gray_image(lum).filter(ImageFilter.GaussianBlur(3)), dtype=float)
    joints = np.clip(blur - lum - 1, 0, 14)
    # Follow the mortar depression through each of the five sampled courses.
    for row in range(5):
        center = round(row * 1024 / 5)
        offset = np.arange(-13, 14)
        course = gray_image(lum[(center + offset) % 1024]).filter(ImageFilter.BoxBlur(2))
        bed = (center + offset[np.asarray(course).argmin(axis=0)]) % 1024
        distance = np.abs((y - bed[None, :] + 512) % 1024 - 512)
        joints += 8 * np.exp(-.5 * (distance / 1.75) ** 2)
    variation = (lum - mid) * 1.78 - 1.15 * joints
    color = np.array([181, 177, 164]) + variation[:, :, None] + (raw - lum[:, :, None]) * .12
    save("colusa-stone", color)

    contact = np.clip((y / 1024 - .73) / .27, 0, 1) ** 1.65
    stain = contact * (29 + 8*np.sin(2*np.pi*x/1024) + 6*np.cos(4*np.pi*x/1024) + .23*(mid-lum))
    save("weathered-plinth", color - stain[:, :, None] * np.array([1., .91, .83]))
    arm = rgb(source_scan("arm"))
    rough = arm[:, :, 1]
    arm[:, :, 1] = np.clip(195 + (rough - np.median(rough))*1.70 + np.clip(joints, 0, 18)*.6, 133, 251)
    save("stone-arm", arm)
    shutil.copyfile(source_scan("nor_gl"), work / "stone-normal.webp")

    concrete = TEXTURES / "surfaces"
    lum = rgb(concrete / "concrete_albedo.webp") @ [.26, .59, .15]
    yy, xx = np.indices(lum.shape)
    edges = np.minimum(np.minimum(xx, 1024-xx), np.minimum(yy, 1024-yy))
    line = np.exp(-.5 * (edges / 1.05) ** 2)
    grain = (lum - np.median(lum))[:, :, None]
    save("portico-paving", np.array([146, 139, 124]) + grain*.78 - 30*line[:, :, None])
    save("portico-soffit", np.array([154, 149, 132]) + grain*.48)
    save("concrete-normal", rgb(concrete / "concrete_normal.webp"))
    save("concrete-arm", rgb(concrete / "concrete_orm.webp"))
    draw_field_notes().save(work / "produce-study.jpg", quality=90, subsampling=0, optimize=True)


def lossless_png(source, destination):
    with Image.open(source) as image:
        pixels = image.convert("RGB")
        pixels.info.clear()
        pixels.save(destination, compress_level=9)


def bake(destination):
    destination.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=destination) as temp:
        scratch = Path(temp)
        portico = scratch / "portico"
        market = scratch / "south-market"
        market.mkdir()
        subprocess.run(["sh", LIB / "ferry_west_portico_textures.sh", TEXTURES, portico], check=True)
        bake_market(market)
        south_return = scratch / "south-return"
        south_return.mkdir()
        subprocess.run(["magick", market / "colusa-stone.jpg", "-alpha", "off", "-fill", "#e6e1d8",
                        "-colorize", "52%", "-quality", "92", south_return / "dressed-ashlar.jpg"], check=True)
        for area in (portico, market, south_return):
            output = destination / area.name
            output.mkdir(exist_ok=True)
            for image in sorted(area.iterdir()):
                if not image.stem.startswith(("early-", "four-")):
                    lossless_png(image, output / (image.stem + ".png"))
        for stem in ("rooms-day", "rooms-night"):
            name = stem + ".png"
            shutil.copyfile(destination / "portico" / name, destination / "south-market" / name)


if __name__ == "__main__":
    bake(Path(sys.argv[1]))
