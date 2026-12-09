"""Standalone photoreal 28" commercial weathered traffic safety cone (Blender).

Anatomy at 1:1 MUTCD commercial scale (`710 mm` tall, `355 x 355 mm` weighted base):
- Heavy bevelled recycled black rubber base (`molded_rubber`) with 4 corner rubber
  cleat feet, octagonal tapered base collar & molded socket fillet
- Tapered cylindrical UV0-wrapped PVC cone body sampling `gas-uv-props-service`
  `cone_pvc` (sun-faded orange PVC + dual 3M prismatic honeycomb reflective tape
  collars + authentic tire scuffs, tar flecks & road-splash lower patina!)
- Molded rolled top collar lip with open hollow center bore
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any

PROPS_DIR = Path(__file__).resolve().parent
if str(PROPS_DIR) not in sys.path:
    sys.path.insert(0, str(PROPS_DIR))

import prop_common as PC  # noqa: E402
import tex_props as TP  # noqa: E402


def build_safety_cone(
    name: str,
    p: dict[str, Any],
    segs: int = 32,
) -> list[Any]:
    out: list[Any] = []
    m_rub = p["molded_rubber"]
    m_uv = p["uv_props_service"]

    # 1. Heavy recycled black rubber weighted square base (`355 x 355 mm`) with corner feet & stepped collar
    out.append(PC.box(f"{name}-base-low", -0.178, 0.008, -0.178, 0.178, 0.028, 0.178, m_rub, bevel=0.008, segs=2))
    out.append(PC.box(f"{name}-base-top", -0.162, 0.024, -0.162, 0.162, 0.042, 0.162, m_rub, bevel=0.009, segs=2))
    for sx in (-1, 1):
        for sz in (-1, 1):
            cx, cz = sx * 0.140, sz * 0.140
            out.append(PC.box(f"{name}-foot-{sx:+d}-{sz:+d}", cx - 0.034, 0.0, cz - 0.034, cx + 0.034, 0.012, cz + 0.034, m_rub, bevel=0.003))
    out.append(PC.cyl(f"{name}-fillet", 0.0, 0.038, 0.0, 0.136, 0.020, m_rub, segs=segs, r_top=0.124))

    # 2. Tapered UV0-wrapped sun-faded dusty orange PVC cone body (`0.044..0.712 m`)
    # Real-world ref (`wm_orange_traffic_cone_that_has_seen_be.jpg`): subtle chipped/worn top rim lip!
    stations = (
        (0.044, 0.124, 0.00),
        (0.180, 0.104, 0.20),
        (0.350, 0.080, 0.46),
        (0.510, 0.056, 0.70),
        (0.675, 0.030, 0.94),
        (0.702, 0.026, 0.98),
        (0.712, 0.0285, 1.00),
    )
    rings = []
    v_fracs = []
    for si, (y_s, r_s, vf) in enumerate(stations):
        ring = []
        for k in range(segs):
            ang = 2.0 * math.pi * k / segs
            # Subtle weathered top rim chip/dip on one side (real worn cone detail!)
            dy_wear = -0.005 * max(0.0, math.cos(ang - 0.6)) ** 4 if si >= len(stations) - 1 else 0.0
            ring.append((r_s * math.cos(ang), y_s + dy_wear, r_s * math.sin(ang)))
        rings.append(ring)
        v_fracs.append(vf)

    out.append(PC.add_uv_loft(
        f"{name}-cone", rings, m_uv, TP.uv_rect(TP.SERVICE_RECTS["cone_pvc"], inset_px=12.0),
        v_fracs=v_fracs, cap_bottom=False, cap_top=False, smooth=True,
    ))
    out.append(PC.cyl(f"{name}-bore", 0.0, 0.692, 0.0, 0.020, 0.015, p["caulk_dark"], segs=20))

    return [o for o in out if o is not None]


if __name__ == "__main__":
    PC.standalone_cli("prop-safety-cone", lambda n, p: build_safety_cone(n, p))
