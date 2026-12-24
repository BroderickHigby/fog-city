#!/usr/bin/env python3
"""Makes the small race's own copy of the street that car paint and glass mirror.

    python3 scripts/assets/phone-reflection.py        (needs numpy and Pillow with WebP; about a second)

waterfront/assets/urban_street_01_512.hdr (Poly Haven, CC0) holds its light as four bytes a point, and a visitor on the web
waits for 464 kB of it. One byte a color says the same light to 0.2 % when the steps are equal ones for the eye (powers of
two), and lossless WebP stores that in 163 kB. waterfront/phone-race/looks/reflection.mjs reads it back with the same numbers.
"""
import re
from pathlib import Path

import numpy as np
from PIL import Image

REPO = Path(__file__).resolve().parents[2]
SOURCE = REPO / "waterfront/assets/urban_street_01_512.hdr"
COPY = REPO / "waterfront/phone-race/looks/reflection.webp"
READER = REPO / "waterfront/phone-race/looks/reflection.mjs"


def light(data):
    """The light of a run-length coded .hdr panorama: rows of (red, green, blue)."""
    body = data[data.index(b"\n\n") + 2 :]
    line = body[: body.index(b"\n")]
    height, width = (int(n) for n in re.findall(rb"\d+", line))
    packed, at, out = body[len(line) + 1 :], 0, np.zeros((height, width, 4), np.uint8)
    for y in range(height):
        assert packed[at] == packed[at + 1] == 2, "not a run-length coded picture"
        at += 4
        for channel in range(4):
            x = 0
            while x < width:
                n = packed[at]
                if n > 128:
                    n -= 128
                    out[y, x : x + n, channel] = packed[at + 1]
                    at += 2
                else:
                    out[y, x : x + n, channel] = np.frombuffer(packed[at + 1 : at + 1 + n], np.uint8)
                    at += 1 + n
                x += n
    return out[..., :3] * np.ldexp(1.0, out[..., 3].astype(int) - 136)[..., None]


if __name__ == "__main__":
    low, high = (float(n) for n in re.search(r"LOW = (-?[\d.]+), HIGH = (-?[\d.]+)", READER.read_text()).groups())
    source = light(SOURCE.read_bytes())
    assert source.max() < 2**high - 2**low, "the sun is brighter than the numbers in reflection.mjs reach"
    steps = np.round((np.log2(source + 2**low) - low) / (high - low) * 255).astype(np.uint8)
    Image.fromarray(steps).save(COPY, "WEBP", lossless=True, quality=100, method=6)
    back = 2 ** (np.asarray(Image.open(COPY).convert("RGB")) / 255 * (high - low) + low) - 2**low
    print(f"{SOURCE.stat().st_size / 1e3:.0f} kB, now {COPY.stat().st_size / 1e3:.0f} kB; off by {np.mean(np.abs(back - source) / (source + 0.05)) * 100:.2f} % of the light on average, {np.max(np.abs(back - source) / (source + 0.05)) * 100:.1f} % at most")
