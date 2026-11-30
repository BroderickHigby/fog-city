#!/usr/bin/env python3
"""Master texture generator for all 16 Bay Market pantry SKUs.

Runs under Python 3 with Pillow (labels in Overpass, see `market_fonts`) and writes 48 crisp
512x512 RGBA8 PNGs (`<sku>_albedo.png`, `<sku>_normal.png`, `<sku>_orm.png`) into
`public/assets/buildings/supermarket/goods/pantry/`.
"""

from __future__ import annotations

import json
import sys
import time
from pathlib import Path

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

from pantry_layouts import (
    CEREAL_SKUS,
    COFFEE_SKUS,
    PASTA_SKUS,
    SAUCE_SKUS,
    SNACK_SKUS,
    SOUP_SKUS,
)
import tex_boxes
import tex_common as tc
import tex_jars_bottles_cans as tex_jbc
import tex_pouches


def _report(sku: str) -> None:
    weights = ",".join(w for w in tc.mf.WEIGHTS if w in tc.FONT_WEIGHTS_USED)
    print(f"  [tex] {sku} ok (overpass={weights})")
    tc.FONT_WEIGHTS_USED.clear()


def generate_all() -> dict[str, dict]:
    t0 = time.time()
    tc.FONT_WEIGHTS_USED.clear()
    manifest: dict[str, dict] = {}
    for sku in CEREAL_SKUS:
        manifest[sku] = tex_boxes.generate_cereal_textures(sku)
        _report(sku)
    for sku in PASTA_SKUS:
        manifest[sku] = tex_boxes.generate_pasta_textures(sku)
        _report(sku)
    for sku in SAUCE_SKUS:
        manifest[sku] = tex_jbc.generate_sauce_textures(sku)
        _report(sku)
    manifest["olive-oil-bottle"] = tex_jbc.generate_olive_oil_textures()
    _report("olive-oil-bottle")
    for sku in COFFEE_SKUS:
        manifest[sku] = tex_pouches.generate_coffee_textures(sku)
        _report(sku)
    for sku in SOUP_SKUS:
        manifest[sku] = tex_jbc.generate_soup_textures(sku)
        _report(sku)
    for sku in SNACK_SKUS:
        manifest[sku] = tex_pouches.generate_snack_textures(sku)
        _report(sku)

    print(f"[pantry-tex] Generated {len(manifest)} SKU PBR sets ({len(manifest) * 3} PNGs) in {time.time() - t0:.2f}s -> {tc.PANTRY_OUT_DIR}")
    return manifest


if __name__ == "__main__":
    generate_all()
