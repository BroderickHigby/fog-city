"""Standalone photoreal crushed 12 oz aluminum soda can (Blender).

Anatomy at 1:1 millimeter scale (`66 mm` diameter x `122 mm` length):
- Double-beveled tapered aluminum top & bottom neck chimes
- Asymmetric multi-station crumpled/creased waist deformation (real metallic fold ridges!)
- Full cylindrical UV0 wrap sampling `BAY COLA` / `PACIFIC SPARK` / `FOGLINE VOLT`
  artwork, nutrition panel, barcode, brushed-aluminum metallic ORM & road scuffs
- Recessed concave aluminum top lid dish + sculpted 3D pull-tab ring, rivet & dark vent hole
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any

PROPS_DIR = Path(__file__).resolve().parent
if str(PROPS_DIR) not in sys.path:
    sys.path.insert(0, str(PROPS_DIR))

import bmesh  # noqa: E402
from mathutils import Vector  # noqa: E402

import market_common as mc  # noqa: E402
import prop_common as PC  # noqa: E402
import tex_props as TP  # noqa: E402

VARIANTS = ("can_cola", "can_spark", "can_volt")


def build_soda_can(
    name: str,
    p: dict[str, Any],
    variant: str = "can_cola",
    crush: float = 0.56,
    segs: int = 32,
) -> list[Any]:
    out: list[Any] = []
    if variant not in TP.LITTER_RECTS:
        variant = "can_cola"
    m_uv = p["uv_props_litter"]
    m_alu = p["chrome"]
    m_dark = p["caulk_dark"]

    r0 = 0.033
    length = 0.122
    half_l = length * 0.5

    # 13 axial stations for crisp real-world crushed-aluminum polygonal buckle creases
    # (`wm_crushed_coca_cola_can_can.jpg`): intact rolled chimes + sharply pinched waist!
    stations = (
        (0.00, 0.80, 0.00, 0.000),
        (0.04, 0.96, 0.05, 0.000),
        (0.11, 1.00, 0.14, 0.001),
        (0.20, 1.00, 0.42, -0.002),
        (0.30, 1.00, 0.82, -0.005),
        (0.41, 1.00, 0.96, -0.007),
        (0.50, 1.00, 1.00, -0.008),
        (0.60, 1.00, 0.88, -0.006),
        (0.71, 1.00, 0.66, -0.003),
        (0.82, 1.00, 0.28, -0.001),
        (0.90, 0.99, 0.10, 0.000),
        (0.95, 0.94, 0.05, 0.000),
        (1.00, 0.82, 0.00, 0.000),
    )

    def can_pt(t: float, ang: float, r_s: float, cw: float, by: float) -> tuple[float, float, float]:
        tx = (t - 0.5) * length
        cr = crush * cw
        # Sharp triangular/diamond buckle creases (`abs(sin(...))` gives crisp aluminum fold ridges!)
        ridge1 = abs(math.sin(ang * 2.0 + t * 3.8))
        ridge2 = abs(math.cos(ang * 3.0 - t * 5.2))
        crease = 1.0 - cr * (0.26 * ridge1 + 0.16 * ridge2)
        sy = r0 * r_s * (1.0 - cr * 0.54) * crease
        sz = r0 * r_s * (1.0 + cr * 0.36) * (1.0 + 0.09 * cr * math.cos(ang * 2.0 + t * 2.0))
        ty = r0 * 0.84 + math.sin(ang) * sy + by * crush
        tz = math.cos(ang) * sz
        return (tx, max(0.0012, ty), tz)

    rings = []
    v_fracs = []
    for t, r_s, cw, by in stations:
        # Phase-shift ring start by `+pi/2` so bold front graphic (`u = 0.0..0.65`) faces UP/camera!
        rings.append([can_pt(t, 2.0 * math.pi * k / segs + math.pi * 0.65, r_s, cw, by) for k in range(segs)])
        v_fracs.append(t)

    out.append(PC.add_uv_loft(
        f"{name}-body", rings, m_uv, TP.uv_rect(TP.LITTER_RECTS[variant]),
        v_fracs=v_fracs, cap_bottom=False, cap_top=False, smooth=True,
    ))

    # Recessed metallic aluminum bottom & top lids
    bm_ends = bmesh.new()
    for end_t, r_rim, recess in ((0.0, r0 * 0.80, 0.005), (1.0, r0 * 0.82, -0.004)):
        x_rim = (end_t - 0.5) * length
        x_in = x_rim + recess
        cy = r0 * 0.86
        r_out = [bm_ends.verts.new(Vector(mc.g2b(x_rim, cy + math.sin(2.0 * math.pi * k / segs) * r_rim, math.cos(2.0 * math.pi * k / segs) * r_rim))) for k in range(segs)]
        r_in = [bm_ends.verts.new(Vector(mc.g2b(x_in, cy + math.sin(2.0 * math.pi * k / segs) * (r_rim * 0.88), math.cos(2.0 * math.pi * k / segs) * (r_rim * 0.88)))) for k in range(segs)]
        for k in range(segs):
            kn = (k + 1) % segs
            bm_ends.faces.new((r_out[k], r_out[kn], r_in[kn], r_in[k]))
        bm_ends.faces.new(list(reversed(r_in)) if end_t == 0.0 else r_in)

    # 3D stamped pull-tab ring & rivet on top lid (`x = +half_l - 0.003`)
    x_tab = half_l - 0.0025
    cy = r0 * 0.86
    tab_pts = (
        (-0.005, -0.004), (0.013, -0.005), (0.015, 0.000), (0.013, 0.005), (-0.005, 0.004), (-0.007, 0.000),
    )
    tv_f = [bm_ends.verts.new(Vector(mc.g2b(x_tab + 0.0012, cy + dy, dz))) for dy, dz in tab_pts]
    tv_b = [bm_ends.verts.new(Vector(mc.g2b(x_tab, cy + dy, dz))) for dy, dz in tab_pts]
    bm_ends.faces.new(tv_f)
    for k in range(len(tv_f)):
        kn = (k + 1) % len(tv_f)
        bm_ends.faces.new((tv_b[k], tv_b[kn], tv_f[kn], tv_f[k]))
    bmesh.ops.recalc_face_normals(bm_ends, faces=bm_ends.faces)
    out.append(mc._create_bmesh_object(f"{name}-alu-lids", bm_ends, mat=m_alu, smooth=False))

    # Dark popped drinking vent oval on top lid
    bm_vent = bmesh.new()
    vv = []
    for k in range(8):
        ang = 2.0 * math.pi * k / 8
        vv.append(bm_vent.verts.new(Vector(mc.g2b(half_l - 0.0035, cy - 0.012 + math.cos(ang) * 0.007, math.sin(ang) * 0.0055))))
    bm_vent.faces.new(vv)
    bmesh.ops.recalc_face_normals(bm_vent, faces=bm_vent.faces)
    out.append(mc._create_bmesh_object(f"{name}-vent", bm_vent, mat=m_dark, smooth=False))

    return [o for o in out if o is not None]


if __name__ == "__main__":
    PC.standalone_cli("prop-soda-can", lambda n, p: build_soda_can(n, p, variant="can_cola"))
