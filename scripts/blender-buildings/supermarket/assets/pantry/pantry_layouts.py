#!/usr/bin/env python3
"""Canonical physical dimensions (metres, game Y-up) and 1024x1024 UV atlas pixel
rectangles shared identically between Pillow texture generators and Blender mesh builders.

Pure Python (zero `bpy` or `PIL` dependencies) so both standard Python 3 and headless
Blender Python can import it cleanly.

Coordinate & UV convention:
  - Pixel boxes are `(x0, y0, x1, y1)` on the 1024x1024 authoring canvas where
    `(0, 0)` is TOP-LEFT and `(1024, 1024)` is BOTTOM-RIGHT.
  - `px_to_blender_uv(px, py)` converts to Blender UV `(u, v_blender)` where
    `v_blender = 1.0 - py / 1024.0`. When Blender exports glTF 2.0 (`TEXCOORD_0`),
    it writes `(u, 1.0 - v_blender) = (px / 1024.0, py / 1024.0)`, which maps
    row 0 of the 512x512 PNG directly to `v_gltf = 0.0` in wgpu!
"""

from __future__ import annotations

TEX_HI = 1024.0


def px_to_blender_uv(px: float, py: float) -> tuple[float, float]:
    """Convert 1024x1024 top-left pixel coords to Blender bottom-left UV coords."""
    return (px / TEX_HI, 1.0 - (py / TEX_HI))


def rect_uv(box: tuple[int, int, int, int], u_local: float, v_local_up: float) -> tuple[float, float]:
    """Map local face coords `u_local in [0,1]` (left->right) and `v_local_up in [0,1]`
    (bottom->top) into Blender UV inside pixel rect `(x0, y0, x1, y1)`."""
    x0, y0, x1, y1 = box
    px = x0 + u_local * (x1 - x0)
    py = y1 - v_local_up * (y1 - y0)
    return px_to_blender_uv(px, py)


def rect_uv_rot90cw(box: tuple[int, int, int, int], u_local: float, v_local_up: float) -> tuple[float, float]:
    """Map local face coords into a rect whose upright artwork was rotated 90° clockwise
    (`img.rotate(-90, expand=True)`) before pasting into `box`."""
    x0, y0, x1, y1 = box
    px = x0 + v_local_up * (x1 - x0)
    py = y0 + u_local * (y1 - y0)
    return px_to_blender_uv(px, py)


def disc_uv(center_r: tuple[int, int, int], nx: float, ny: float) -> tuple[float, float]:
    """Map unit disc coords `(nx, ny)` in `[-1, 1]` (`+nx` = right, `+ny` = up in image)
    into Blender UV inside circular atlas region `(cx, cy, r)`."""
    cx, cy, r = center_r
    px = cx + nx * r
    py = cy - ny * r
    return px_to_blender_uv(px, py)


# ==============================================================================
# 1. Cereal Box (0.195 W x 0.305 H x 0.068 D) — 4 SKUs
# ==============================================================================

CEREAL_DIMS = (0.195, 0.305, 0.068)
CEREAL_UV = {
    "front": (12, 16, 434, 676),     # 422 x 660 (aspect 0.6394 vs 0.6393)
    "right": (448, 16, 594, 676),    # 146 x 660 (Nutrition Facts, -X face)
    "back": (608, 16, 1012, 648),    # 404 x 632 (Story + Barcode, +Z face)
    "top": (12, 696, 434, 844),      # 422 x 148 (+Y tuck flap)
    "bottom": (12, 864, 434, 1012),  # 422 x 148 (-Y base flap)
    "left_rot90cw": (452, 696, 1012, 824),  # 560 x 128 (Ingredients/SF story, +X face rotated 90° CW)
    "left_upright_size": (128, 560),
}

CEREAL_SKUS = (
    "cereal-granola",
    "cereal-oat-loops",
    "cereal-crunch-flakes",
    "cereal-berry-clusters",
)

# ==============================================================================
# 2. Pasta Box (0.110 W x 0.260 H x 0.045 D) — 2 SKUs
# ==============================================================================

PASTA_DIMS = (0.110, 0.260, 0.045)
PASTA_UV = {
    "front": (12, 16, 356, 828),     # 344 x 812 (aspect 0.4236 vs 0.4231)
    "right": (370, 16, 510, 828),    # 140 x 812 (Nutrition Facts)
    "back": (524, 16, 868, 828),     # 344 x 812 (Cooking instructions + barcode)
    "left": (882, 16, 1012, 828),    # 130 x 812 (North Beach artisan story)
    "top": (12, 852, 356, 994),      # 344 x 142
    "bottom": (380, 852, 724, 994),  # 344 x 142
    "bevel_trim": (750, 852, 1000, 994),  # inner die-cut window rim cardstock
}
# Die-cut arched acetate window on the front face in normalized local coords:
# u in [0.16, 0.84], v_up in [0.21, 0.52] (leaves clean bottom margin for Al Dente pill badge!)
PASTA_WINDOW_UV_NORM = (0.16, 0.21, 0.84, 0.52)

PASTA_SKUS = (
    "pasta-rigatoni",
    "pasta-spaghetti",
)

# ==============================================================================
# 3. Sauce Jar (0.082 dia x 0.165 H) — 2 SKUs
# ==============================================================================

SAUCE_DIMS = (0.082, 0.165, 0.082)
SAUCE_UV = {
    "label": (0, 16, 1024, 344),       # 1024 x 328 (360° wrap, front at x=512)
    "lid_skirt": (0, 368, 1024, 464),  # 1024 x 96 (knurled metallic lug skirt)
    "lid_top": (256, 740, 232),        # circle (cx, cy, r) with vacuum safety button
    "sauce_body": (524, 508, 1008, 992),  # 484 x 484 chunky marinara / basil pesto interior
}

SAUCE_SKUS = (
    "sauce-marinara",
    "sauce-pesto",
)

# ==============================================================================
# 4. Olive Oil Bottle (0.064 dia x 0.275 H) — 1 SKU
# ==============================================================================

OLIVE_DIMS = (0.064, 0.275, 0.064)
OLIVE_UV = {
    "label": (0, 12, 1024, 624),         # 1024 x 612 (360° estate wrap, front at x=512)
    "capsule_skirt": (0, 648, 1024, 836),  # 1024 x 188 (matte gold foil neck capsule)
    "capsule_top": (180, 930, 80),       # circle (cx, cy, r) embossed gold foil cap top
    "oil_swatch": (320, 860, 980, 1000),  # rich golden-olive oil interior
}

OLIVE_SKUS = ("olive-oil-bottle",)

# ==============================================================================
# 5. Coffee Bag (0.118 W x 0.215 H x 0.068 D gusseted pouch) — 3 SKUs
# ==============================================================================

COFFEE_DIMS = (0.118, 0.215, 0.068)
COFFEE_UV = {
    "front": (12, 12, 376, 676),         # 364 x 664
    "right_gusset": (388, 12, 514, 676),  # 126 x 664
    "back": (526, 12, 890, 676),         # 364 x 664
    "left_gusset": (902, 12, 1012, 676),  # 110 x 664
    "top_fin": (12, 700, 620, 824),      # 608 x 124 (crimped heat-seal top fin)
    "bottom": (12, 848, 420, 1008),      # 408 x 160 (folded kraft base)
    "valve": (820, 860, 118),            # circle (cx, cy, r) degassing valve button
}

COFFEE_SKUS = (
    "coffee-mission",
    "coffee-fog-city",
    "coffee-pacific",
)

# ==============================================================================
# 6. Soup Can (0.074 dia x 0.112 H) — 2 SKUs
# ==============================================================================

SOUP_DIMS = (0.074, 0.112, 0.074)
SOUP_UV = {
    "label": (0, 12, 1024, 444),         # 1024 x 432 (360° litho label, front at x=512)
    "metal_rim": (0, 468, 1024, 556),    # 1024 x 88 (rolled brushed steel chimes)
    "lid_top": (256, 790, 214),          # circle (cx, cy, r) stamped top steel lid
    "lid_bottom": (768, 790, 214),       # circle (cx, cy, r) stamped bottom steel lid
}

SOUP_SKUS = (
    "soup-tomato",
    "soup-chowder",
)

# ==============================================================================
# 7. Snack Bag (0.172 W x 0.255 H x 0.068 D pillow foil pouch) — 2 SKUs
# ==============================================================================

SNACK_DIMS = (0.172, 0.255, 0.068)
SNACK_UV = {
    "front": (12, 16, 500, 740),         # 488 x 724 (aspect 0.6740 vs 0.6745)
    "back": (524, 16, 1012, 740),        # 488 x 724
    "crimp_edge": (12, 770, 1012, 1008),  # 1000 x 238 (metallized foil crimp & fin)
}

SNACK_SKUS = (
    "chips-sea-salt",
    "chips-tortilla",
)

ALL_PANTRY_SKUS = (
    CEREAL_SKUS
    + PASTA_SKUS
    + SAUCE_SKUS
    + OLIVE_SKUS
    + COFFEE_SKUS
    + SOUP_SKUS
    + SNACK_SKUS
)
