#!/usr/bin/env python3
"""Canonical normalized UV atlas layout constants shared between
`generate_textures.py` (Pillow 1024x1024 -> 512x512) and `build_drinks.py` (Blender).

All boxes are `(u0, v0, u1, v1)` in PNG image coordinates where:
  - `u = 0.0` is left edge, `u = 1.0` is right edge
  - `v = 0.0` is TOP edge (glTF V=0), `v = 1.0` is BOTTOM edge (glTF V=1)
Convert to Blender UV via `uv_b(u, v) = (u, 1.0 - v)`.
"""

from __future__ import annotations

WORK_RES = 1024


def px_box(uv_box: tuple[float, float, float, float], res: int = WORK_RES) -> tuple[int, int, int, int]:
    """Convert normalized `(u0, v0, u1, v1)` to integer pixel box `(x0, y0, x1, y1)`."""
    u0, v0, u1, v1 = uv_box
    return (
        int(round(u0 * res)),
        int(round(v0 * res)),
        int(round(u1 * res)),
        int(round(v1 * res)),
    )


def pad_px_box(
    uv_box: tuple[float, float, float, float],
    pad_px: int = 8,
    res: int = WORK_RES,
) -> tuple[int, int, int, int]:
    """Pixel box expanded by `pad_px` for safe mipmap bleed margin."""
    x0, y0, x1, y1 = px_box(uv_box, res=res)
    return (
        max(0, x0 - pad_px),
        max(0, y0 - pad_px),
        min(res, x1 + pad_px),
        min(res, y1 + pad_px),
    )


def uv_b(u: float, v_img: float) -> tuple[float, float]:
    """Map PNG image UV `(u, v_img)` (top-left origin) to Blender UV `(u, 1 - v_img)`."""
    return (float(u), 1.0 - float(v_img))


# 1. water-bottle-500ml (shared atlas: label-uv, cap-uv, pet-clear droplets)
WATER_BOTTLE_UV = {
    "label": (0.0, 0.03, 1.0, 0.44),        # 1024 x 420 (2.44:1 ~ circumference/height)
    "cap_side": (0.0, 0.48, 1.0, 0.65),     # Ribbed cobalt blue cap + white tamper ring
    "cap_top": (0.04, 0.70, 0.30, 0.96),    # Circular molded cap top
    "pet_drops": (0.36, 0.69, 0.98, 0.98),  # Clear PET condensation droplet tile
}

# 2. sparkling-glass-750ml (label-uv: body + neck foil + crown cap; glass-emerald drops)
SPARKLING_UV = {
    "label": (0.0, 0.03, 1.0, 0.47),        # 1024 x 450 (2.28:1 ~ circumference/height)
    "neck_foil": (0.0, 0.50, 1.0, 0.67),    # Gold/emerald tapered foil neck collar
    "crown_top": (0.04, 0.71, 0.28, 0.95),  # Brushed gold crimped crown cap top & skirt
    "glass_drops": (0.35, 0.70, 0.98, 0.98),
}

# 3. soda-can-citrus / soda-can-cola / soda-can-berry (single atlas: can-uv)
SODA_CAN_UV = {
    "body": (0.0, 0.02, 1.0, 0.52),         # 1024 x 512 (2.00:1 ~ 207mm / 98mm)
    "rim_band": (0.0, 0.55, 1.0, 0.64),     # Bare spun aluminum taper & rolled chime
    "lid_top": (0.03, 0.69, 0.31, 0.97),    # Concave brushed aluminum top lid + scored mouth
    "tab_metal": (0.36, 0.69, 0.64, 0.97),  # Pull tab & rivet brushed aluminum
    "bottom_dome": (0.69, 0.69, 0.97, 0.97),
}

# 4. milk-jug-halfgal (single atlas: jug-uv)
MILK_JUG_UV = {
    "front_label": (0.03, 0.03, 0.47, 0.50),  # 450 x 481 (~0.94 aspect matching front recess)
    "back_label": (0.53, 0.03, 0.97, 0.50),   # 450 x 481 (nutrition facts + barcode)
    "hdpe_body": (0.03, 0.55, 0.47, 0.97),    # Creamy translucent-look HDPE body grain
    "cap_side": (0.53, 0.55, 0.97, 0.73),     # Ribbed crimson red screw cap + tamper ring
    "cap_top": (0.55, 0.76, 0.75, 0.96),      # Circular molded red cap top
}

# 5. oat-carton-original / oj-carton-fresh (single full-wrap atlas: carton-uv)
CARTON_UV = {
    "ridge_fin": (0.0, 0.02, 1.0, 0.07),      # Folded heat-crimped top ridge seal
    "gable_roof": (0.0, 0.07, 1.0, 0.21),     # 4 gable panels (front, right, back, left)
    "sides": (0.0, 0.21, 1.0, 0.83),          # 4 side walls: [0..0.25]=Front(-Z), [.25..5]=Right(-X), [.5..75]=Back(+Z), [.75..1]=Left(+X)
    "spout_side": (0.02, 0.86, 0.46, 0.98),   # Ribbed twist spout collar & cap
    "spout_top": (0.50, 0.86, 0.62, 0.98),    # Circular spout cap top
    "bottom": (0.68, 0.86, 0.98, 0.98),       # Carton base
}

# 6. kombucha-480ml (label-uv: botanical wrap + matte black cap; glass-amber drops)
KOMBUCHA_UV = {
    "label": (0.0, 0.03, 1.0, 0.47),          # 1024 x 450 (2.28:1 ~ circumference/height)
    "cap_side": (0.0, 0.51, 1.0, 0.68),       # Matte black ribbed phenolic screw cap
    "cap_top": (0.04, 0.72, 0.28, 0.96),      # Matte black circular cap top
    "glass_drops": (0.35, 0.71, 0.98, 0.98),  # Chilled amber glass condensation
}

# 7. yogurt-cup (single atlas: yogurt-uv)
YOGURT_UV = {
    "wall": (0.0, 0.03, 1.0, 0.37),           # 1024 x 348 (2.94:1 ~ tapered cup wrap)
    "foil_lid": (0.03, 0.42, 0.57, 0.96),     # 552 x 552 circular crimped foil lid + tab
    "lip_white": (0.62, 0.42, 0.97, 0.68),    # Glossy white thermoformed lip & foil underside
    "cup_base": (0.62, 0.72, 0.97, 0.96),     # Glossy white base foot ring
}
