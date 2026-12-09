"""Standalone photoreal 55-gallon tied black LDPE garbage bag (Blender).

Sculpted high-resolution procedural mesh (`28 x 20` UV-wrapped grid with seamless
cylindrical UV0 mapping onto `gas-uv-props-service` `trash_bag` crinkled LDPE
normal/roughness map + iconic red drawstring cinch band):
- Heavy gravity-slumped base resting flat at `Y = 0`
- Organic internal-trash bulges (subtle asymmetric box/bottle lumps stretching the LDPE)
- Smooth radial cloth tension folds converging into a tightly cinched drawstring neck
- Twin flared tied plastic bunny-ear flaps crowning the knot!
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


def build_trash_bag(
    name: str,
    p: dict[str, Any],
    rx: float = 0.28,
    ry: float = 0.44,
    rz: float = 0.26,
    seed: int = 9101,
    segs_u: int = 48,
    segs_v: int = 36,
) -> list[Any]:
    out: list[Any] = []
    m_uv = p["uv_props_service"]

    # Deterministic organic internal trash lumps & asymmetric gravity slump direction per bag
    bulges = (
        (0.75 + seed * 0.37, 0.34, 0.14),
        (2.45 + seed * 0.61, 0.48, 0.12),
        (4.25 + seed * 0.29, 0.28, 0.13),
        (5.40 + seed * 0.43, 0.58, 0.10),
    )
    slump_ang = (seed * 1.93) % (2.0 * math.pi)
    slump_x = math.cos(slump_ang) * 0.14 * rx
    slump_z = math.sin(slump_ang) * 0.14 * rz

    rings: list[list[tuple[float, float, float]]] = []
    v_fracs: list[float] = []
    segs_v = max(segs_v, 36)
    for iv in range(segs_v + 1):
        v = iv / float(segs_v)
        v_fracs.append(v)

        if v < 0.10:
            # Wide gravity-settled base resting flat & heavy on asphalt
            t_b = v / 0.10
            y_base = t_b * 0.04 * ry
            r_prof = 0.56 + 0.56 * math.sin(t_b * math.pi * 0.5)
        elif v < 0.78:
            # Smooth continuous cushion-sack belly & rounded shoulder (zero horizontal step seam)
            t_m = (v - 0.10) / 0.68
            y_base = (0.04 + 0.74 * (t_m ** 0.92)) * ry
            shoulder = math.pow(math.sin(0.22 * math.pi + t_m * 0.76 * math.pi), 0.74)
            r_prof = max(0.20, 1.04 * shoulder + 0.14 * ((1.0 - t_m) ** 2.0))
        elif v < 0.87:
            # Cinched red drawstring neck smoothly tucked into rounded shoulder
            t_n = (v - 0.78) / 0.09
            y_base = (0.78 + 0.075 * t_n) * ry
            r_prof = 0.20 - 0.042 * math.sin(t_n * math.pi)
        else:
            # Soft compact crumpled plastic rosette tuft above tie
            t_e = (v - 0.87) / 0.13
            y_base = (0.855 + 0.135 * math.sin(t_e * math.pi * 0.65)) * ry
            r_prof = max(0.018, 0.21 * math.sin((0.25 + 0.75 * t_e) * math.pi))

        ring: list[tuple[float, float, float]] = []
        for iu in range(segs_u):
            ang = 2.0 * math.pi * iu / segs_u
            # Smooth organic LDPE stretch folds converging into the gathered neck (zero harsh facets!)
            gather = max(0.0, (v - 0.45) / 0.55)
            fold_amp = 0.022 + 0.095 * (gather ** 1.45)
            fold = (
                1.0
                + fold_amp * math.sin(ang * 5.0 + seed * 0.9 + v * 1.4)
                + (fold_amp * 0.62) * math.cos(ang * 3.0 - seed * 0.6 + v * 2.0)
                + 0.018 * math.sin(ang * 7.0 + v * 2.6 + seed)
            )
            ear = 1.0 + (0.38 * max(0.0, (v - 0.87) / 0.13) * (0.5 + 0.5 * math.cos(ang * 3.0 + seed)))
            lump = 0.0
            for b_ang, b_v, b_amp in bulges:
                da = math.atan2(math.sin(ang - b_ang), math.cos(ang - b_ang))
                dv = (v - b_v) * 2.8
                lump += b_amp * math.exp(-(da * da * 1.7 + dv * dv))
            rk = r_prof * fold * ear * (1.0 + lump)
            lean_t = math.sin(min(1.0, v / 0.85) * math.pi * 0.65)
            gx = math.cos(ang) * rx * rk + slump_x * lean_t
            gz = math.sin(ang) * rz * rk + slump_z * lean_t
            gy = max(0.0, y_base + (0.018 * ry * math.cos(ang * 3.0 + seed) if v > 0.87 else 0.0))
            ring.append((gx, gy, gz))
        rings.append(ring)

    out.append(PC.add_uv_loft(
        f"{name}-bag", rings, m_uv, TP.uv_rect(TP.SERVICE_RECTS["trash_bag"], inset_px=12.0),
        v_fracs=v_fracs, cap_bottom=True, cap_top=True, smooth=True,
    ))

    return [o for o in out if o is not None]


if __name__ == "__main__":
    PC.standalone_cli("prop-trash-bag", lambda n, p: build_trash_bag(n, p))
