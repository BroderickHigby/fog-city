#!/usr/bin/env python3
"""Makes the small wall strips for phones from the full ones (public/textures/facades/, facade-kit.json "low").

    python3 scripts/assets/facade-kit-low.py        (needs numpy and Pillow with WebP)

A strip holds six square layers, top to bottom. Each small pixel is the plain mean of a block of large ones, so a
layer still tiles and takes nothing from the layer above or below it. Colors are averaged as light, not as sRGB.
"""
import json
from pathlib import Path

import numpy as np
from PIL import Image

FOLDER = Path(__file__).resolve().parents[2] / "public/textures/facades"
QUALITY = 94


def light(v):
    return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)


def srgb(v):
    return np.where(v <= 0.0031308, v * 12.92, 1.055 * np.maximum(v, 0) ** (1 / 2.4) - 0.055)


def small(strip, k, color):
    pixels = np.asarray(strip.convert("RGB"), dtype=np.float32) / 255
    if color:
        pixels = light(pixels)
    h, w, c = pixels.shape
    pixels = pixels.reshape(h // k, k, w // k, k, c).mean(axis=(1, 3))
    if color:
        pixels = srgb(pixels)
    return Image.fromarray(np.rint(np.clip(pixels, 0, 1) * 255).astype(np.uint8))


kit = json.loads((FOLDER / "facade-kit.json").read_text())
k, rest = divmod(kit["layerPx"], kit["low"]["layerPx"])
assert rest == 0, "the small layer must divide the large one"
for name in ("albedo", "detail"):
    strip = small(Image.open(FOLDER / kit[name]), k, color=name == "albedo")
    strip.save(FOLDER / kit["low"][name], "WEBP", quality=QUALITY, method=6)
    print(kit["low"][name], strip.size, (FOLDER / kit["low"][name]).stat().st_size, "bytes")
