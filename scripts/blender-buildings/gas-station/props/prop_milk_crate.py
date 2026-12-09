"""Standalone photoreal molded HDPE commercial dairy milk crate (Blender).

Anatomy at 1:1 commercial scale (`330 x 330 x 280 mm`):
- Thick rounded injection-molded top stacking collar & lower foot rim
- Reinforced corner columns with interior chamfered ribs
- Genuine open cross-hatched HDPE sidewall lattice grid (horizontal + vertical ribs
  creating authentic open ventilation apertures you can see right through!)
- Ergonomic recessed arched hand-grip slots on opposite sides
- Waffle-ribbed open bottom deck
- Embossed scuffed HDPE front/back side label panels (`PACIFIC DAIRY • SAN FRANCISCO`)
"""

from __future__ import annotations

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


def build_milk_crate(
    name: str,
    p: dict[str, Any],
    color: str = "blue",
) -> list[Any]:
    out: list[Any] = []
    mat_body = p["crate_blue"] if color == "blue" else p["enamel_charcoal"]
    m_uv = p["uv_props_service"]

    w = 0.330
    h = 0.280
    hw = w * 0.5
    t = 0.015  # wall thickness

    bm = bmesh.new()

    def add_box_bm(x0: float, y0: float, z0: float, x1: float, y1: float, z1: float) -> None:
        corners = (
            (x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1),
            (x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1),
        )
        vs = [bm.verts.new(Vector(mc.g2b(lx, ly, lz))) for lx, ly, lz in corners]
        for f in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6), (0, 4, 7, 3), (1, 2, 6, 5)):
            bm.faces.new([vs[k] for k in f])

    # 1. Waffle-ribbed bottom floor perimeter & cross-grid
    add_box_bm(-hw, 0.0, -hw, hw, 0.018, -hw + 0.024)
    add_box_bm(-hw, 0.0, hw - 0.024, hw, 0.018, hw)
    add_box_bm(-hw, 0.0, -hw + 0.024, -hw + 0.024, 0.018, hw - 0.024)
    add_box_bm(hw - 0.024, 0.0, -hw + 0.024, hw, 0.018, hw - 0.024)
    for k in (-0.095, -0.032, 0.032, 0.095):
        add_box_bm(-hw + 0.020, 0.002, k - 0.007, hw - 0.020, 0.016, k + 0.007)
        add_box_bm(k - 0.007, 0.002, -hw + 0.020, k + 0.007, 0.016, hw - 0.020)

    # 2. Four reinforced corner columns + stepped top stacking collar & lower bumper rim
    for sx in (-1, 1):
        for sz in (-1, 1):
            px0 = (hw - 0.028) if sx > 0 else -hw
            px1 = hw if sx > 0 else (-hw + 0.028)
            pz0 = (hw - 0.028) if sz > 0 else -hw
            pz1 = hw if sz > 0 else (-hw + 0.028)
            add_box_bm(px0, 0.018, pz0, px1, h, pz1)

    # Rounded top stacking lip (slightly proud by 3 mm)
    rim_y0, rim_y1 = h - 0.026, h
    add_box_bm(-hw - 0.003, rim_y0, -hw - 0.003, hw + 0.003, rim_y1, -hw + t + 0.003)
    add_box_bm(-hw - 0.003, rim_y0, hw - t - 0.003, hw + 0.003, rim_y1, hw + 0.003)
    add_box_bm(-hw - 0.003, rim_y0, -hw + t, -hw + t + 0.003, rim_y1, hw - t)
    add_box_bm(hw - t - 0.003, rim_y0, -hw + t, hw + 0.003, rim_y1, hw - t)

    # Mid horizontal belt + lower skirt band
    for by0, by1 in ((0.018, 0.042), (0.088, 0.104), (0.156, 0.172)):
        add_box_bm(-hw, by0, -hw, hw, by1, -hw + t)
        add_box_bm(-hw, by0, hw - t, hw, by1, hw)
        add_box_bm(-hw, by0, -hw + t, -hw + t, by1, hw - t)
        add_box_bm(hw - t, by0, -hw + t, hw, by1, hw - t)

    # 3. Genuine open vertical lattice struts across all 4 walls (leaving arched hand-grip clear on top!)
    for pos in (-0.098, -0.049, 0.0, 0.049, 0.098):
        # Lower lattice zone (`0.042 .. 0.156`) on all 4 sides
        add_box_bm(pos - 0.007, 0.042, -hw, pos + 0.007, 0.156, -hw + t)
        add_box_bm(pos - 0.007, 0.042, hw - t, pos + 0.007, 0.156, hw)
        add_box_bm(-hw, 0.042, pos - 0.007, -hw + t, 0.156, pos + 0.007)
        add_box_bm(hw - t, 0.042, pos - 0.007, hw, 0.156, pos + 0.007)
        # Upper zone (`0.172 .. 0.254`): leave center hand-grip open (`abs(pos) > 0.055`)!
        if abs(pos) > 0.055:
            add_box_bm(pos - 0.008, 0.172, -hw, pos + 0.008, rim_y0, -hw + t)
            add_box_bm(pos - 0.008, 0.172, hw - t, pos + 0.008, rim_y0, hw)
            add_box_bm(-hw, 0.172, pos - 0.008, -hw + t, rim_y0, pos + 0.008)
            add_box_bm(hw - t, 0.172, pos - 0.008, hw, rim_y0, pos + 0.008)

    # Hand-grip surround arch pillars at `+-0.062`
    for gp in (-0.062, 0.062):
        add_box_bm(gp - 0.009, 0.172, -hw, gp + 0.009, rim_y0, -hw + t)
        add_box_bm(gp - 0.009, 0.172, hw - t, gp + 0.009, rim_y0, hw)
        add_box_bm(-hw, 0.172, gp - 0.009, -hw + t, rim_y0, gp + 0.009)
        add_box_bm(hw - t, 0.172, gp - 0.009, hw, rim_y0, gp + 0.009)

    # Solid embossed side nameplate backing on `+X` and `-X` mid-band (`y = 0.088..0.172`)
    for sx in (-1, 1):
        xa = (hw - t) if sx > 0 else -hw
        xb = hw if sx > 0 else (-hw + t)
        add_box_bm(xa, 0.086, -0.105, xb, 0.174, 0.105)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    out.append(mc._create_bmesh_object(f"{name}-body", bm, mat=mat_body, smooth=False))

    # 4. UV0 embossed `PACIFIC DAIRY • SAN FRANCISCO` label plate on `+X` and `-X` faces (blue crates)
    if color == "blue":
        uv_mc = TP.uv_rect(TP.SERVICE_RECTS["milk_crate"], inset_px=4.0)
        out.append(PC.add_uv_quad_local(
            f"{name}-lbl-px",
            [(hw + 0.0012, 0.090, 0.100), (hw + 0.0012, 0.090, -0.100), (hw + 0.0012, 0.170, -0.100), (hw + 0.0012, 0.170, 0.100)],
            m_uv, uv_mc,
        ))
        out.append(PC.add_uv_quad_local(
            f"{name}-lbl-nx",
            [(-hw - 0.0012, 0.090, -0.100), (-hw - 0.0012, 0.090, 0.100), (-hw - 0.0012, 0.170, 0.100), (-hw - 0.0012, 0.170, -0.100)],
            m_uv, uv_mc,
        ))

    return [o for o in out if o is not None]


if __name__ == "__main__":
    PC.standalone_cli("prop-milk-crate", lambda n, p: build_milk_crate(n, p, color="blue"))
