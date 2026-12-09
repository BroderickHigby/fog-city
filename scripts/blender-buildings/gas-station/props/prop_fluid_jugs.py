"""Standalone photoreal automotive fluid containers (Blender), matched 1:1 to
real-world photographic references (`wm_windshield_washer_fluid_can.jpg` and
`wm_motor_oil.jpg`):

1. `build_washer_jug`: 1-Gallon All-Season Windshield Washer Fluid jug (`152 x 112 x 295 mm`)
   - Lower 75% glowing vivid cyan-blue liquid reservoir (`#2aa2cc` showing real fluid level!)
   - Upper 25% frosted milky-white translucent HDPE air-space shoulder & genuine HOLLOW
     molded carry handle pass-through loop (`#e6ecee`) meeting at a crisp horizontal meniscus!
   - Molded volume graduation ticks along the narrow side + bright red ribbed tamper-ring cap
   - Crisp 4K UV0 front & back waterproof product labels (`FOGLINE WINDSHIELD WASHER FLUID`)
2. `build_oil_bottle`: 1-Quart Full Synthetic 5W-30 Motor Oil bottle (`108 x 62 x 228 mm`)
   - Satin metallic-silver/gunmetal HDPE blow-molded asymmetric bottle (`wm_motor_oil.jpg`)
     with strongly sloped pouring shoulder & off-center ribbed metallic tamper-ring cap
   - 8 sculpted horizontal molded finger-grip ribs recessed along the curved outer spine!
   - Sloped die-cut trapezoidal 4K UV0 front & back labels (`FOGLINE FULL SYNTHETIC 5W-30`)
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


def build_washer_jug(name: str, p: dict[str, Any]) -> list[Any]:
    """1-Gallon translucent HDPE washer jug with vivid cyan-blue fluid level & frosted white shoulder."""
    out: list[Any] = []
    # Real-world ref (`wm_windshield_washer_fluid_can.jpg`):
    # vivid translucent cyan-blue fluid in lower 76% + frosted milky-white air-space shoulder/handle + red cap!
    m_fluid = p.get("washer_cyan") or p["pkg_blue"]
    m_hdpe_w = p["enamel_white"]
    m_cap_r = p["enamel_red"]
    m_uv = p["uv_props_service"]

    # 1. Lower cyan-blue filled reservoir (`y = 0.000 .. 0.194`, crisp meniscus at `y = 0.194`!)
    out.append(PC.box(f"{name}-fluid-body", -0.076, 0.0, -0.056, 0.076, 0.194, 0.056, m_fluid, bevel=0.015, segs=3))
    # Subtle molded volume graduation ticks along the narrow `+X` side (real ref detail!)
    for ry in (0.040, 0.074, 0.108, 0.142, 0.174):
        out.append(PC.box(f"{name}-grad-{ry:.3f}", 0.075, ry, -0.012, 0.078, ry + 0.004, 0.012, m_fluid, bevel=0.001))

    # 2. Upper frosted milky-white HDPE air-space shoulder & genuine HOLLOW carry handle (`y = 0.190 .. 0.264`)
    # Seamless flush meniscus continuation matching lower reservoir width/bevel!
    out.append(PC.box(f"{name}-air-band", -0.0755, 0.186, -0.0555, 0.0755, 0.214, 0.0555, m_hdpe_w, bevel=0.014, segs=3))
    out.append(PC.box(f"{name}-upper-spout", 0.004, 0.200, -0.053, 0.073, 0.260, 0.053, m_hdpe_w, bevel=0.014, segs=3))
    # Genuine HOLLOW ergonomic carry handle loop on `-X` side (cleanly bridged with zero bevel notch!)
    out.append(PC.box(f"{name}-hdl-post", -0.073, 0.198, -0.018, -0.046, 0.258, 0.018, m_hdpe_w, bevel=0.005, segs=2))
    out.append(PC.box(f"{name}-hdl-top", -0.073, 0.238, -0.018, 0.020, 0.262, 0.018, m_hdpe_w, bevel=0.005, segs=2))

    # 3. Threaded neck + bright red ribbed tamper-evident screw cap (`x = +0.039`, exact ref color!)
    out.append(PC.cyl(f"{name}-neck", 0.039, 0.256, 0.0, 0.022, 0.016, m_hdpe_w, segs=20))
    out.append(PC.cyl(f"{name}-tamper", 0.039, 0.268, 0.0, 0.0255, 0.006, m_cap_r, segs=20))
    out.append(PC.cyl(f"{name}-cap", 0.039, 0.273, 0.0, 0.0245, 0.021, m_cap_r, segs=20))

    # 4. Crisp 4K UV0 front & back waterproof product labels
    uv_w = TP.uv_rect(TP.SERVICE_RECTS["jug_washer"], inset_px=12.0)
    out.append(PC.add_uv_quad_local(
        f"{name}-lbl-f",
        [(-0.056, 0.030, 0.0572), (0.056, 0.030, 0.0572), (0.056, 0.162, 0.0572), (-0.056, 0.162, 0.0572)],
        m_uv, uv_w,
    ))
    out.append(PC.add_uv_quad_local(
        f"{name}-lbl-b",
        [(0.056, 0.030, -0.0572), (-0.056, 0.030, -0.0572), (-0.056, 0.162, -0.0572), (0.056, 0.162, -0.0572)],
        m_uv, uv_w,
    ))
    return [o for o in out if o is not None]


def build_oil_bottle(name: str, p: dict[str, Any]) -> list[Any]:
    """1-Quart metallic-silver asymmetric Full Synthetic 5W-30 motor oil bottle (`wm_motor_oil.jpg`)."""
    out: list[Any] = []
    # Real-world ref (`wm_motor_oil.jpg`): satin metallic-silver blow-molded HDPE + ribbed spine + silver cap!
    m_bot = p["brushed_stainless"]
    m_cap = p["enamel_charcoal"]
    m_uv = p["uv_props_service"]

    bm = bmesh.new()
    # Profile `(y, x_min, x_max, z_half)` capturing the iconic strongly sloped shoulder & recessed grip spine!
    profile = (
        (0.000, -0.048, 0.048, 0.025),
        (0.012, -0.052, 0.053, 0.030),
        (0.095, -0.052, 0.051, 0.030),
        (0.132, -0.052, 0.046, 0.028),  # curved ergonomic grip indent on `+X` spine
        (0.162, -0.052, 0.051, 0.026),  # upper shoulder flare on `+X`
        (0.184, -0.016, 0.044, 0.022),  # steep diagonal pour shoulder from `-X` up to `+X`!
        (0.202,  0.006, 0.042, 0.018),  # offset neck collar on `+X`
    )
    segs = 24
    rows = []
    for py, x0, x1, zh in profile:
        cx = 0.5 * (x0 + x1)
        xh = 0.5 * (x1 - x0)
        ring = []
        for k in range(segs):
            ang = 2.0 * math.pi * k / segs
            ca, sa = math.cos(ang), math.sin(ang)
            rx = math.copysign(abs(ca) ** 0.62, ca) * xh
            rz = math.copysign(abs(sa) ** 0.62, sa) * zh
            ring.append(bm.verts.new(Vector(mc.g2b(cx + rx, py, rz))))
        rows.append(ring)
    for ri in range(len(rows) - 1):
        ra, rb = rows[ri], rows[ri + 1]
        for k in range(segs):
            kn = (k + 1) % segs
            bm.faces.new((ra[k], ra[kn], rb[kn], rb[k]))
    bm.faces.new(list(reversed(rows[0])))
    bm.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    out.append(mc._create_bmesh_object(f"{name}-body", bm, mat=m_bot, smooth=True))

    # 8 subtle horizontal molded finger-grip ridges in matching silver HDPE (`wm_motor_oil.jpg`!)
    for gi in range(8):
        gy = 0.100 + gi * 0.0078
        t_g = (gi - 3.5) / 3.5
        gx = 0.0462 + 0.0032 * (t_g * t_g)
        out.append(PC.box(f"{name}-grip-{gi}", gx - 0.003, gy, -0.013, gx + 0.0018, gy + 0.0032, 0.013, m_bot, bevel=0.001))

    # Offset neck, tamper-evident collar & ribbed screw cap (`x = +0.024`)
    out.append(PC.cyl(f"{name}-neck", 0.024, 0.199, 0.0, 0.015, 0.014, m_bot, segs=20))
    out.append(PC.cyl(f"{name}-tamper", 0.024, 0.209, 0.0, 0.0185, 0.005, m_bot, segs=20))
    out.append(PC.cyl(f"{name}-cap", 0.024, 0.213, 0.0, 0.0175, 0.019, m_bot, segs=20))

    # Die-cut sloped trapezoidal 4K UV0 front & back labels strictly proud (`z = +-0.0318`) of `0.030` belly!
    uv_o = TP.uv_rect(TP.SERVICE_RECTS["jug_oil"], inset_px=12.0)
    out.append(PC.add_uv_quad_local(
        f"{name}-lbl-f",
        [(-0.041, 0.020, 0.0318), (0.040, 0.020, 0.0318), (0.038, 0.146, 0.0314), (-0.041, 0.130, 0.0316)],
        m_uv, uv_o,
    ))
    out.append(PC.add_uv_quad_local(
        f"{name}-lbl-b",
        [(0.040, 0.020, -0.0318), (-0.041, 0.020, -0.0318), (-0.041, 0.130, -0.0316), (0.038, 0.146, -0.0314)],
        m_uv, uv_o,
    ))
    return [o for o in out if o is not None]


if __name__ == "__main__":
    def _both(n, p):
        a = PC.place_all(build_washer_jug(f"{n}-washer", p), (-0.12, 0.0, 0.0))
        b = PC.place_all(build_oil_bottle(f"{n}-oil", p), (0.12, 0.0, 0.0))
        return a + b

    PC.standalone_cli("prop-fluid-jugs", _both)
