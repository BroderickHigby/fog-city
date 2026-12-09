"""1:1 commercial California fuel dispenser hero asset (Blender).

Engineered from real-world US/California forecourt dispenser dimensions and
anatomy (Wayne Ovation / Gilbarco Encore 700 S MDE-3802 / MDE-3985 envelope:
2.38 m / 93.7 in overall height, 1.08 m / 42.5 in pedestal width, 0.60 m /
23.6 in depth, 1.44 m curved wrap-around overhead canopy valance, open-air
portal window between twin tall structural columns, downward valance high-hose
hang with 360-degree safety breakaway, coiled spring cuff & molded clamp flag,
front-recessed molded CARB EVR Phase II nozzle boots with axis-aligned ribbed
vapor-recovery bellows & sculpted balance nozzles, clean lower hydraulic
cabinet with cam lock & kickplate scuff band, and high-res 512x512 UV0 PBR &
backlit displays generated deterministically by `tex_dispenser.py`).

Built in local game coordinates about the origin (width along Z, primary
customer faces toward +X and -X, Y = 0 on top of the pump island) so it can be
placed onto each island in `parts_site.build_dispensers()` or exported
standalone:

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \\
        --python-exit-code 1 --python scripts/blender-buildings/gas-station/asset_fuel_dispenser.py -- \\
        --export tmp/gas-station/fuel-dispenser-hero.glb --number 2 --diesel
"""

from __future__ import annotations

import argparse
import math
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import gas_common as gc
import market_common as mc
import params as P
import tex_dispenser as TD


@dataclass(frozen=True)
class PumpSideState:
    """Live per-side operational state of one fueling position (Pumps 1..8)."""

    number: int
    sale: str                         # e.g. "27.68", "44.50", "00.00"
    gallons: str                      # e.g. "05.708", "10.000", "00.000"
    status: str                       # "FUELING", "DONE", or "READY"
    active_grade: str | None = None   # "87", "89", "91", "DSL", or None
    receipt_out: bool = False         # curled printed thermal receipt stub in chute


def _box(name, x0, y0, z0, x1, y1, z1, mat, bevel=0.0, segs=1):
    return mc.add_box(name, x0, y0, z0, x1, y1, z1, mat=mat, bevel=bevel, bevel_segments=segs)


def _cyl(name, cx, y0, cz, r, h, mat, segs=20, axis="Y", r_top=None, smooth=True):
    return mc.add_cylinder(
        name, cx, y0, cz, r, r if r_top is None else r_top, h,
        segments=segs, mat=mat, axis=axis, smooth=smooth,
    )


def _cyl_x_out(name, x_base, cy, cz, r, length, sx, mat, segs=16, smooth=True):
    """Cylinder along X starting at `x_base` and extending outward along `sx` (+1 or -1)."""
    x0 = x_base if sx > 0 else (x_base - length)
    return _cyl(name, x0, cy, cz, r, length, mat, segs=segs, axis="X", smooth=smooth)


def _cyl_z_out(name, cx, cy, z_base, r, length, sz, mat, segs=12, smooth=True):
    """Cylinder along Z starting at `z_base` and extending outward along `sz` (+1 or -1)."""
    z0 = z_base if sz > 0 else (z_base - length)
    return _cyl(name, cx, cy, z0, r, length, mat, segs=segs, axis="Z", smooth=smooth)


def _text(name, s, center, normal, size, mat, extrude=0.002, flat=True):
    r, u = gc.face_basis(normal)
    return gc.add_text(
        name, s, center, r, u, normal, size=size, extrude=extrude,
        bevel_depth=0.0 if flat else min(0.003, size * 0.02),
        mat=mat, resolution_u=1 if flat else 2,
    )


def _uv_panel(
    name: str,
    center: tuple[float, float, float],
    normal: tuple[float, float, float],
    width: float,
    height: float,
    mat,
    uv_box: tuple[float, float, float, float],
    offset: float = 0.0,
):
    """UV0-mapped rectangular panel using `tex_dispenser.uv_rect(...)` coords."""
    return gc.add_uv_panel(
        name, center, normal, width, height, mat=mat, uv_rect=uv_box, offset=offset,
    )


def _uv_disc(
    name: str,
    center: tuple[float, float, float],
    normal: tuple[float, float, float],
    radius: float,
    mat,
    uv_circle: tuple[float, float, float],
    segments: int = 28,
):
    """Die-cut circular UV0-mapped disc (zero square background around circular seals!)."""
    import bmesh

    r_ax, u_ax = gc.face_basis(normal)
    uc, vc, ur = uv_circle
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    v_ctr = bm.verts.new(mc.g2b(*center))
    ring = []
    ring_uv = []
    for i in range(segments):
        a = 2.0 * math.pi * i / segments
        ca, sa = math.cos(a), math.sin(a)
        pt = (
            center[0] + (r_ax[0] * ca + u_ax[0] * sa) * radius,
            center[1] + (r_ax[1] * ca + u_ax[1] * sa) * radius,
            center[2] + (r_ax[2] * ca + u_ax[2] * sa) * radius,
        )
        ring.append(bm.verts.new(mc.g2b(*pt)))
        ring_uv.append((uc + ca * ur, vc + sa * ur))
    for i in range(segments):
        j = (i + 1) % segments
        f = bm.faces.new((v_ctr, ring[i], ring[j]))
        f.loops[0][uv_layer].uv = (uc, vc)
        f.loops[1][uv_layer].uv = ring_uv[i]
        f.loops[2][uv_layer].uv = ring_uv[j]
    return mc._create_bmesh_object(name, bm, mat=mat, smooth=False, recalc_normals=False)


def _ensure_uv_mats(p: dict[str, Any]) -> dict[str, Any]:
    """Resolve the 4 `gas-uv-pump-*` materials from `p`, with standalone fallbacks."""
    defs = {
        "uv_pump_lcd": ("gas-uv-pump-lcd", 0.14, True, 1.05),
        "uv_pump_crind": ("gas-uv-pump-crind", 0.14, True, 1.05),
        "uv_pump_decals": ("gas-uv-pump-decals", 0.35, False, 0.0),
        "uv_pump_valance": ("gas-uv-pump-valance", 0.22, False, 0.0),
    }
    mats: dict[str, Any] = {}
    for key, (mname, rough, backlit, strength) in defs.items():
        m = p.get(key)
        if m is None:
            m = mc.make_uv_material(
                mname,
                base_color=(1.0, 1.0, 1.0),
                roughness=rough,
                emissive=(1.0, 1.0, 1.0) if backlit else None,
                emissive_strength=strength if backlit else 0.0,
            )
        mats[key] = m
    return mats


def _rounded_rect_xz(w_z: float, d_x: float, r: float, segs: int = 12) -> list[tuple[float, float]]:
    """Smooth rounded rectangle outline in XZ (game space: `(x, z)`), elongated along Z."""
    hx = d_x * 0.5
    hz = w_z * 0.5
    r = min(r, hx - 0.005, hz - 0.005)
    corners = (
        (hx - r, hz - r, 0.0, math.pi * 0.5),
        (-hx + r, hz - r, math.pi * 0.5, math.pi),
        (-hx + r, -hz + r, math.pi, math.pi * 1.5),
        (hx - r, -hz + r, math.pi * 1.5, math.pi * 2.0),
    )
    pts: list[tuple[float, float]] = []
    for cx, cz, a0, a1 in corners:
        for i in range(segs + 1):
            a = a0 + (a1 - a0) * i / segs
            pts.append((cx + r * math.cos(a), cz + r * math.sin(a)))
    return pts


def _revolved_along_axis(
    name: str,
    p0: tuple[float, float, float],
    p1: tuple[float, float, float],
    profile: list[tuple[float, float]],
    mat,
    segs: int = 18,
):
    """Axis-aligned revolved mesh along vector `p0 -> p1` (game space).

    `profile` is a list of `(t, radius)` pairs with `t` in `[0, 1]` along the
    axis. Ideal for angled CARB vapor-recovery accordion bellows, tapered
    rubber bend-restrictor sleeves, and contoured nozzle barrels.
    """
    import bmesh
    from mathutils import Vector

    v0 = Vector(mc.g2b(*p0))
    v1 = Vector(mc.g2b(*p1))
    axis = v1 - v0
    length = axis.length
    if length < 1e-6 or len(profile) < 2:
        return None
    ax = axis / length
    ref = Vector((0.0, 0.0, 1.0)) if abs(ax.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    u = (ref - ax * ref.dot(ax)).normalized()
    w = ax.cross(u)

    bm = bmesh.new()
    rings = []
    for t, rad in profile:
        c = v0 + axis * t
        ring = []
        for si in range(segs):
            ang = 2.0 * math.pi * si / segs
            d = u * math.cos(ang) + w * math.sin(ang)
            ring.append(bm.verts.new(c + d * rad))
        rings.append(ring)

    for ri in range(len(rings) - 1):
        r_a = rings[ri]
        r_b = rings[ri + 1]
        for si in range(segs):
            sj = (si + 1) % segs
            bm.faces.new((r_a[si], r_a[sj], r_b[sj], r_b[si]))

    # Cap ends cleanly
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return mc._create_bmesh_object(name, bm, mat=mat, smooth=True)


def _curled_receipt_strip(
    name: str,
    slot_x: float,
    slot_y: float,
    slot_z: float,
    sx: float,
    width: float,
    mat,
    uv_box: tuple[float, float, float, float],
):
    """Curled 3D printed thermal paper receipt emerging gracefully from the printer chute."""
    import bmesh

    # Profile steps `(outward_dx, drop_dy)` curling downward from slot mouth
    steps = (
        (0.002, 0.000),
        (0.016, -0.003),
        (0.030, -0.012),
        (0.040, -0.027),
        (0.044, -0.045),
        (0.041, -0.062),
    )
    hw = width * 0.5
    u0, vb, u1, vt = uv_box
    n_seg = len(steps) - 1

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    # Build thin double-sided ribbon with clean front-printed UV0 and white underside
    top_rows = []
    for i, (dx, dy) in enumerate(steps):
        px = slot_x + sx * dx
        py = slot_y + dy
        # Viewer-right along normal `(sx, 0, 0)` is `z = slot_z - sx * u`
        v_left = bm.verts.new(mc.g2b(px, py, slot_z + sx * hw))
        v_right = bm.verts.new(mc.g2b(px, py, slot_z - sx * hw))
        top_rows.append((v_left, v_right))

    for i in range(n_seg):
        t0 = i / float(n_seg)
        t1 = (i + 1) / float(n_seg)
        va_l, va_r = top_rows[i]
        vb_l, vb_r = top_rows[i + 1]
        # Front/top printed face (CCW viewed from +sx / above)
        f = bm.faces.new((vb_l, vb_r, va_r, va_l))
        v_lo = vt - t1 * (vt - vb)
        v_hi = vt - t0 * (vt - vb)
        uvs = ((u0, v_lo), (u1, v_lo), (u1, v_hi), (u0, v_hi))
        for loop, uv in zip(f.loops, uvs):
            loop[uv_layer].uv = uv

    # Thin underside offset slightly inward so paper never disappears from low oblique angle
    bot_rows = []
    for dx, dy in steps:
        px = slot_x + sx * (dx - 0.0012)
        py = slot_y + dy - 0.0010
        v_left = bm.verts.new(mc.g2b(px, py, slot_z + sx * hw))
        v_right = bm.verts.new(mc.g2b(px, py, slot_z - sx * hw))
        bot_rows.append((v_left, v_right))

    for i in range(n_seg):
        va_l, va_r = bot_rows[i]
        vb_l, vb_r = bot_rows[i + 1]
        f = bm.faces.new((va_l, va_r, vb_r, vb_l))
        # Sample clean white paper margin for reverse face
        uv_white = (u0 + (u1 - u0) * 0.06, vt - (vt - vb) * 0.05)
        for loop in f.loops:
            loop[uv_layer].uv = uv_white

    return mc._create_bmesh_object(name, bm, mat=mat, smooth=True, recalc_normals=False)


def _front_nozzle_boot_and_hose(
    name: str,
    p: dict[str, Any],
    uvm: dict[str, Any],
    sx: float,
    col_u: float,
    hose_u: float,
    diesel: bool = False,
) -> list[Any]:
    """1:1 front-recessed molded nozzle boot, contoured CARB Phase II balance nozzle
    with axis-aligned ribbed vapor-recovery accordion bellows, and smooth overhead
    valance high-hose hang with breakaway, coiled spring tension cuff & UV0 promo flag.
    """
    out: list[Any] = []
    hd = P.DISP_D * 0.5
    fx = sx * hd
    n = (sx, 0.0, 0.0)
    z_of = lambda u: -sx * u
    z_span = lambda u0, u1: (min(z_of(u0), z_of(u1)), max(z_of(u0), z_of(u1)))
    in_x = lambda depth0, depth1: (fx + depth0, fx + depth1) if sx > 0 else (fx - depth1, fx - depth0)

    ss = p["brushed_stainless"]
    ec = p["enamel_charcoal"]
    rb = p["molded_rubber"]
    er = p["enamel_red"]
    eg = p["enamel_green"]
    hose_mat = p["hose_green"] if diesel else rb
    shroud_mat = eg if diesel else rb

    # 1. Deep front-recessed molded polymer nozzle boot pocket (Y = 0.85 .. 1.31 m)
    #    Raised +0.16 m to align cleanly with the taller 0.84 m commercial lower cabinet!
    z_cz = z_of(col_u)
    za, zb = z_span(col_u - 0.078, col_u + 0.078)
    z_in_a, z_in_b = z_span(col_u - 0.059, col_u + 0.059)
    dy = 0.160

    # Seamless enameled column jamb strips framing left/right of the recessed boot pocket
    xa_j, xb_j = in_x(-0.124, -0.004)
    for tag_j, (ju0, ju1) in (("l", (col_u - 0.088, col_u - 0.076)), ("r", (col_u + 0.076, col_u + 0.088))):
        zj0, zj1 = z_span(ju0, ju1)
        out.append(_box(f"{name}-col-jamb-{tag_j}", xa_j, P.DISP_LOWER_H, zj0, xb_j, 1.148 + dy, zj1, p["enamel_white"], bevel=0.004))

    # Recessed dark back wall, brushed-stainless inner wear liner & internal lift flapper
    xa, xb = in_x(-0.122, -0.104)
    out.append(_box(f"{name}-boot-back", xa, 0.700 + dy, z_in_a, xb, 1.125 + dy, z_in_b, ec))
    xa_wl, xb_wl = in_x(-0.104, -0.098)
    out.append(_box(f"{name}-boot-liner", xa_wl, 0.880 + dy, z_span(col_u - 0.048, col_u + 0.048)[0], xb_wl, 1.105 + dy, z_span(col_u - 0.048, col_u + 0.048)[1], ss, bevel=0.002))
    xa_f, xb_f = in_x(-0.088, -0.054)
    zf0, zf1 = z_span(col_u - 0.041, col_u + 0.041)
    out.append(_box(f"{name}-boot-flapper", xa_f, 0.742 + dy, zf0, xb_f, 0.875 + dy, zf1, ss, bevel=0.005, segs=2))
    out.append(_cyl(f"{name}-boot-hinge", fx - sx * 0.074, 0.742 + dy, z_cz - 0.054, 0.007, 0.108, p["chrome"], segs=10, axis="Z"))

    # Molded rubber boot sidewalls, sculpted curved hood cowl, lower drip sill & drain slot
    xa_s, xb_s = in_x(-0.114, 0.020)
    for tag_w, (wu0, wu1) in (("l", (col_u - 0.078, col_u - 0.059)), ("r", (col_u + 0.059, col_u + 0.078))):
        zw0, zw1 = z_span(wu0, wu1)
        out.append(_box(f"{name}-boot-wall-{tag_w}", xa_s, 0.700 + dy, zw0, xb_s, 1.132 + dy, zw1, rb, bevel=0.006, segs=2))
    xa_t, xb_t = in_x(-0.114, 0.036)
    out.append(_box(f"{name}-boot-hood", xa_t, 1.076 + dy, za, xb_t, 1.148 + dy, zb, rb, bevel=0.015, segs=3))
    out.append(_box(f"{name}-boot-sill", xa_s, 0.694 + dy, za, xb_s, 0.728 + dy, zb, rb, bevel=0.008, segs=2))
    xa_dr, xb_dr = in_x(-0.082, -0.020)
    out.append(_box(f"{name}-boot-drain", xa_dr, 0.726 + dy, z_span(col_u - 0.038, col_u + 0.038)[0], xb_dr, 0.730 + dy, z_span(col_u - 0.038, col_u + 0.038)[1], p["grate"]))

    # Crisp UV0 UNLEADED / DIESEL #2 hood plaque (98 x 46 mm, 2.13:1)
    out.append(_uv_panel(
        f"{name}-boot-badge",
        (fx + sx * 0.0375, 1.112 + dy, z_cz),
        n,
        0.098,
        0.046,
        uvm["uv_pump_decals"],
        TD.uv_rect(TD.DECAL_RECTS["boot_dsl" if diesel else "boot_gas"]),
    ))

    # 2. Contoured California CARB EVR Phase II Balance Nozzle seated angled UP & INWARD
    spout_p0 = (fx + sx * 0.012, 0.955 + dy, z_cz)
    spout_p1 = (fx - sx * 0.090, 1.084 + dy, z_cz)
    out.append(_revolved_along_axis(
        f"{name}-spout",
        spout_p0,
        spout_p1,
        [(0.0, 0.017), (0.55, 0.014), (0.85, 0.0125), (1.0, 0.0115)],
        p["chrome"],
        segs=16,
    ))
    bellows_p0 = (fx + sx * 0.010, 0.958 + dy, z_cz)
    bellows_p1 = (fx - sx * 0.070, 1.060 + dy, z_cz)
    bellows_prof: list[tuple[float, float]] = [
        (0.00, 0.027),
        (0.06, 0.042),
        (0.11, 0.042),
        (0.16, 0.022),
    ]
    n_pleats = 6
    for pi in range(n_pleats):
        t_base = 0.18 + pi * (0.70 / n_pleats)
        t_peak = t_base + 0.048
        t_val = t_base + 0.096
        r_peak = 0.030 - pi * 0.0010
        r_val = 0.021 - pi * 0.0006
        bellows_prof.append((t_peak, r_peak))
        bellows_prof.append((min(0.90, t_val), r_val))
    bellows_prof.extend([(0.93, 0.036), (0.98, 0.036), (1.00, 0.021)])
    out.append(_revolved_along_axis(f"{name}-bellows", bellows_p0, bellows_p1, bellows_prof, rb, segs=18))

    # Contoured cast-aluminum valve body + machined chrome cap & rubber scuff guard
    xa_v, xb_v = in_x(-0.022, 0.054)
    zv0, zv1 = z_span(col_u - 0.027, col_u + 0.027)
    out.append(_box(f"{name}-noz-body", xa_v, 0.848 + dy, zv0, xb_v, 0.968 + dy, zv1, ss, bevel=0.012, segs=3))
    out.append(_cyl(f"{name}-noz-cap", fx + sx * 0.022, 0.962 + dy, z_cz, 0.021, 0.012, p["chrome"], segs=16))
    out.append(_cyl(f"{name}-noz-pivot", fx + sx * 0.054, 0.842 + dy, z_cz - 0.027, 0.006, 0.054, p["chrome"], segs=10, axis="Z"))
    xa_sh, xb_sh = in_x(-0.014, 0.066)
    zs0, zs1 = z_span(col_u - 0.032, col_u + 0.032)
    out.append(_box(f"{name}-noz-shroud", xa_sh, 0.864 + dy, zs0, xb_sh, 0.958 + dy, zs1, shroud_mat, bevel=0.015, segs=3))
    xa_rb, xb_rb = in_x(0.060, 0.070)
    zrb0, zrb1 = z_span(col_u - 0.021, col_u + 0.021)
    for ri in range(4):
        ry = 0.884 + dy + ri * 0.017
        out.append(_box(f"{name}-noz-rib-{ri}", xa_rb, ry, zrb0, xb_rb, ry + 0.006, zrb1, rb, bevel=0.002))

    grip_p0 = (fx + sx * 0.036, 0.678 + dy, z_cz)
    grip_p1 = (fx + sx * 0.024, 0.862 + dy, z_cz)
    out.append(_revolved_along_axis(
        f"{name}-noz-grip",
        grip_p0,
        grip_p1,
        [(0.0, 0.021), (0.18, 0.023), (0.65, 0.024), (1.0, 0.026)],
        shroud_mat,
        segs=16,
    ))

    guard_ctrl = [
        (fx + sx * 0.034, 0.692 + dy, z_cz),
        (fx + sx * 0.086, 0.692 + dy, z_cz),
        (fx + sx * 0.106, 0.728 + dy, z_cz),
        (fx + sx * 0.110, 0.788 + dy, z_cz),
        (fx + sx * 0.095, 0.840 + dy, z_cz),
        (fx + sx * 0.050, 0.860 + dy, z_cz),
    ]
    out.append(gc.add_hose(f"{name}-noz-guard", guard_ctrl, radius=0.0070, mat=p["chrome"], segments=10, steps=6))
    out.append(_cyl(f"{name}-noz-guard-boss", fx + sx * 0.036, 0.680 + dy, z_cz, 0.025, 0.016, ss, segs=16))

    trig_ctrl = [
        (fx + sx * 0.054, 0.842 + dy, z_cz),
        (fx + sx * 0.076, 0.794 + dy, z_cz),
        (fx + sx * 0.084, 0.736 + dy, z_cz),
        (fx + sx * 0.070, 0.716 + dy, z_cz),
    ]
    out.append(gc.add_hose(f"{name}-noz-trigger", trig_ctrl, radius=0.0070, mat=p["chrome"], segments=8, steps=4))
    xa_cl, xb_cl = in_x(0.052, 0.082)
    zcl0, zcl1 = z_span(col_u - 0.006, col_u + 0.006)
    out.append(_box(f"{name}-noz-clip", xa_cl, 0.708 + dy, zcl0, xb_cl, 0.720 + dy, zcl1, ss, bevel=0.002))
    for ni in range(3):
        xa_n, xb_n = in_x(0.054 + ni * 0.011, 0.061 + ni * 0.011)
        out.append(_box(f"{name}-noz-notch-{ni}", xa_n, 0.696 + dy, zcl0, xb_n, 0.707 + dy, zcl1, p["chrome"]))

    out.append(_cyl(f"{name}-swivel-top", fx + sx * 0.036, 0.646 + dy, z_cz, 0.021, 0.036, p["chrome"], segs=18))
    out.append(_cyl(f"{name}-swivel-ring", fx + sx * 0.036, 0.638 + dy, z_cz, 0.023, 0.010, rb, segs=18))
    out.append(_cyl(f"{name}-swivel-bot", fx + sx * 0.036, 0.614 + dy, z_cz, 0.020, 0.026, p["chrome"], segs=18))
    out.append(_cyl(f"{name}-swivel-hex", fx + sx * 0.036, 0.586 + dy, z_cz, 0.024, 0.028, p["brass"], segs=6, smooth=False))
    out.append(_cyl(f"{name}-swivel-crimp", fx + sx * 0.036, 0.556 + dy, z_cz, 0.022, 0.030, ss, segs=16))
    out.append(_cyl(f"{name}-swivel-boot", fx + sx * 0.036, 0.520 + dy, z_cz, 0.019, 0.038, rb, segs=16, r_top=0.0225))

    # 3. Sleek Downward Valance High-Hose Hang from 1.24 m valance shoulder (`Y = 2.04 m`)
    hz_out = z_of(hose_u)
    hx_out = sx * 0.135
    sgn_u = 1.0 if hose_u > 0 else -1.0

    out.append(_cyl(f"{name}-outlet-flange", hx_out, P.DISP_VALANCE_Y0 - 0.014, hz_out, 0.042, 0.018, ss, segs=20))
    out.append(_cyl(f"{name}-outlet-boss", hx_out, P.DISP_VALANCE_Y0 - 0.042, hz_out, 0.028, 0.030, p["chrome"], segs=18))
    out.append(_cyl(f"{name}-outlet-nut", hx_out, P.DISP_VALANCE_Y0 - 0.068, hz_out, 0.024, 0.026, p["brass"], segs=6, smooth=False))

    out.append(_cyl(f"{name}-whip-hose", hx_out, 1.812, hz_out, 0.0185, 0.162, hose_mat, segs=18))

    out.append(_cyl(f"{name}-breakaway-top", hx_out, 1.788, hz_out, 0.023, 0.024, p["chrome"], segs=18))
    out.append(_cyl(f"{name}-breakaway-sleeve", hx_out, 1.722, hz_out, 0.028, 0.068, rb, segs=20))
    out.append(_cyl(f"{name}-breakaway-band", hx_out, 1.748, hz_out, 0.0295, 0.018, eg if diesel else er, segs=20))
    out.append(_cyl(f"{name}-breakaway-bot", hx_out, 1.700, hz_out, 0.023, 0.024, p["chrome"], segs=18))

    for si in range(7):
        out.append(_cyl(
            f"{name}-spring-{si}", hx_out, 1.584 + si * 0.016, hz_out,
            0.0245 if si % 2 == 0 else 0.0215, 0.009, ss, segs=12,
        ))

    # Molded fuel-grade hose clamp collar + sleek double-sided UV0 mini promo flag
    out.append(_cyl(f"{name}-flag-collar", hx_out, 1.448, hz_out, 0.0235, 0.118, rb, segs=14))
    flag_z0, flag_z1 = z_span(hose_u + sgn_u * 0.022, hose_u + sgn_u * 0.106)
    flag_zc = 0.5 * (flag_z0 + flag_z1)
    out.append(_box(f"{name}-hose-flag", hx_out - 0.0055, 1.436, flag_z0, hx_out + 0.0055, 1.564, flag_z1, ec, bevel=0.003))
    flag_rect = TD.uv_rect(TD.VALANCE_RECTS["hose_flag_dsl" if diesel else "hose_flag_gas"])
    for f_sx in (1.0, -1.0):
        out.append(_uv_panel(
            f"{name}-hose-flag-uv-{f_sx:+.0f}",
            (hx_out + f_sx * 0.0065, 1.500, flag_zc),
            (f_sx, 0.0, 0.0),
            0.078,
            0.118,
            uvm["uv_pump_valance"],
            flag_rect,
        ))

    out.append(_cyl(f"{name}-hose-clamp", hx_out + sx * 0.010, 1.210, z_of(hose_u + sgn_u * 0.010), 0.024, 0.034, ss, segs=14))

    # Smooth CARB coaxial hose gravity catenary dipping cleanly above curb to raised swivel
    hose_ctrl = [
        (hx_out, 1.590, hz_out),
        (hx_out + sx * 0.012, 1.210, z_of(hose_u + sgn_u * 0.012)),
        (hx_out + sx * 0.036, 0.790, z_of(hose_u + sgn_u * 0.018)),
        (hx_out + sx * 0.072, 0.480, z_of(hose_u + sgn_u * 0.008)),
        (fx + sx * 0.024, 0.340, z_of(hose_u - sgn_u * 0.036)),
        (fx + sx * 0.048, 0.340, z_of(col_u + sgn_u * 0.048)),
        (fx + sx * 0.044, 0.500, z_of(col_u + sgn_u * 0.016)),
        (fx + sx * 0.036, 0.530 + dy, z_cz),
    ]
    out.append(gc.add_hose(f"{name}-hose", hose_ctrl, radius=P.DISP_HOSE_R, mat=hose_mat, segments=16, steps=12))
    return [o for o in out if o is not None]


def build_fuel_dispenser(
    name: str,
    p: dict[str, Any],
    sides: tuple[PumpSideState, PumpSideState] | None = None,
    number: int = 2,
    prices: tuple[str, str, str] = ("4.459", "4.659", "4.859"),
    diesel_price: str | None = None,
) -> list[Any]:
    """One 1:1 commercial California fuel dispenser built about the origin.

    Pedestal width along Z (`P.DISP_W = 1.08 m`), depth along X (`P.DISP_D = 0.60 m`),
    overall curved canopy valance height `P.DISP_H = 2.38 m` (93.7 in), valance width
    `1.44 m`. `sides` is `(side_a_state, side_b_state)` for the `+X` and `-X` faces.
    """
    if sides is None:
        sides = (
            PumpSideState(number=number, sale="27.68", gallons="05.708", status="FUELING", active_grade="91"),
            PumpSideState(number=number - 1, sale="44.50", gallons="10.000", status="DONE", active_grade="87", receipt_out=True),
        )
    _ = prices  # PPU LCD prices rendered crisply at 512px via `tex_dispenser.py`
    has_diesel = diesel_price is not None

    uvm = _ensure_uv_mats(p)

    out: list[Any] = []
    hw = P.DISP_W * 0.5          # 0.54 m
    hd = P.DISP_D * 0.5          # 0.30 m
    plinth_h = P.DISP_PLINTH_H   # 0.11 m
    lower_h = P.DISP_LOWER_H     # 0.68 m
    head_top = P.DISP_HEAD_TOP_Y # 1.56 m
    vy0 = P.DISP_VALANCE_Y0      # 1.94 m
    vy1 = P.DISP_VALANCE_Y1      # 2.38 m

    ss = p["brushed_stainless"]
    dp = p["diamond_plate"]
    ew = p["enamel_white"]
    ey = p["enamel_yellow"]
    er = p["enamel_red"]
    eg = p["enamel_green"]
    ec = p["enamel_charcoal"]
    rb = p["molded_rubber"]

    # =========================================================================
    # 1. BASE PLINTH, DIAMOND-PLATE SUMP FLANGE & ANCHOR HARDWARE (Y = 0..0.08 m)
    # =========================================================================
    out.append(_box(f"{name}-sump-plate", -hd - 0.018, 0.0, -hw - 0.018, hd + 0.018, 0.026, hw + 0.018, dp, bevel=0.005, segs=2))
    out.append(_box(f"{name}-plinth-rubber", -hd + 0.008, 0.026, -hw + 0.008, hd - 0.008, 0.056, hw - 0.008, rb, bevel=0.004))
    out.append(_box(f"{name}-plinth-riser", -hd + 0.014, 0.056, -hw + 0.012, hd - 0.014, plinth_h - 0.008, hw - 0.012, ec, bevel=0.003))
    out.append(_box(f"{name}-plinth-drip", -hd + 0.004, plinth_h - 0.008, -hw + 0.002, hd - 0.004, plinth_h, hw - 0.002, ss, bevel=0.002))
    for bx in (-hd - 0.001, hd + 0.001):
        for bz in (-hw - 0.001, hw + 0.001):
            ax = bx - math.copysign(0.022, bx)
            az = bz - math.copysign(0.022, bz)
            out.append(_cyl(f"{name}-washer-{ax:+.2f}-{az:+.2f}", ax, 0.026, az, 0.015, 0.004, ss, segs=12))
            out.append(_cyl(f"{name}-anchor-{ax:+.2f}-{az:+.2f}", ax, 0.030, az, 0.0095, 0.010, p["chrome"], segs=6, smooth=False))

    # =========================================================================
    # 2. TALL LOWER HYDRAULIC CABINET (Y = 0.08 .. 0.84 m) — Blueprint Sheet M-301
    # =========================================================================
    out.append(_box(f"{name}-lower-core", -hd + 0.008, plinth_h, -hw + 0.004, hd - 0.008, lower_h, hw - 0.004, ew, bevel=0.012, segs=2))
    for tag_z, sz_sign in (("n", 1.0), ("s", -1.0)):
        sz_edge = sz_sign * hw
        za_e, zb_e = (sz_edge - 0.032, sz_edge + 0.002) if sz_sign > 0 else (sz_edge - 0.002, sz_edge + 0.032)
        out.append(_box(f"{name}-lower-edge-{tag_z}", -hd - 0.002, plinth_h, za_e, hd + 0.002, lower_h, zb_e, ss, bevel=0.006, segs=2))
        zv0, zv1 = (sz_edge - 0.006, sz_edge + 0.004) if sz_sign > 0 else (sz_edge - 0.004, sz_edge + 0.006)
        out.append(_box(f"{name}-louver-box-{tag_z}", -0.140, 0.240, zv0, 0.140, 0.400, zv1, p["grate"]))
        zs_a, zs_b = (sz_edge + 0.002, sz_edge + 0.008) if sz_sign > 0 else (sz_edge - 0.008, sz_edge - 0.002)
        for li in range(6):
            ly = 0.252 + li * 0.024
            out.append(_box(f"{name}-louver-slat-{tag_z}-{li}", -0.130, ly, zs_a, 0.130, ly + 0.011, zs_b, ss, bevel=0.002))
        out.append(_uv_panel(
            f"{name}-ul-plate-{tag_z}",
            (0.0, 0.560, sz_edge + sz_sign * 0.005),
            (0.0, 0.0, sz_sign),
            0.135,
            0.135,
            uvm["uv_pump_decals"],
            TD.uv_rect(TD.DECAL_RECTS["ul_plate"]),
        ))
        for fx_b in (-hd + 0.030, hd - 0.030):
            for fy_b in (0.165, 0.460, 0.765):
                out.append(_cyl_z_out(f"{name}-bolt-lo-{tag_z}-{fx_b:+.2f}-{fy_b:.2f}", fx_b, fy_b, sz_edge + sz_sign * 0.002, 0.005, 0.004, sz_sign, p["chrome"], segs=6, smooth=False))

    out.append(_box(f"{name}-belt-trim", -hd - 0.003, lower_h - 0.010, -hw - 0.002, hd + 0.003, lower_h + 0.008, hw + 0.002, ss, bevel=0.004))

    # =========================================================================
    # 3. TWIN TALL STRUCTURAL COLUMNS (Y = 0.84 .. 2.04 m, |Z| = 0.355..0.530 m)
    # =========================================================================
    for tag_z, sz_sign, (cz0, cz1) in (("s", -1.0, (-hw, -0.355)), ("n", 1.0, (0.355, hw))):
        out.append(_box(f"{name}-col-core-{tag_z}", -0.170, lower_h, cz0 + 0.004, 0.170, vy0, cz1 - 0.004, ew, bevel=0.008, segs=2))
        out.append(_box(f"{name}-col-upper-{tag_z}", -hd + 0.004, 1.304, cz0 + 0.004, hd - 0.004, vy0, cz1 - 0.004, ew, bevel=0.012, segs=3))
        out.append(_box(f"{name}-col-flare-{tag_z}", -hd - 0.007, vy0 - 0.075, cz0 - 0.004, hd + 0.007, vy0, cz1 + 0.004, ew, bevel=0.014, segs=3))
        edge_z = cz0 if tag_z == "s" else cz1
        ez0, ez1 = (edge_z - 0.004, edge_z + 0.022) if tag_z == "s" else (edge_z - 0.022, edge_z + 0.004)
        out.append(_box(f"{name}-col-armor-{tag_z}", -hd + 0.002, lower_h, ez0, hd - 0.002, vy0, ez1, ss, bevel=0.007, segs=2))
        for sy_seam in (1.304, 1.620):
            zsa, zsb = (edge_z - 0.006, edge_z + 0.002) if tag_z == "s" else (edge_z - 0.002, edge_z + 0.006)
            out.append(_box(f"{name}-col-seam-{tag_z}-{sy_seam:.2f}", -hd + 0.006, sy_seam - 0.004, zsa, hd - 0.006, sy_seam + 0.004, zsb, ec))
        zra, zrb = (edge_z - 0.009, edge_z - 0.002) if tag_z == "s" else (edge_z + 0.002, edge_z + 0.009)
        out.append(_box(f"{name}-rub-rail-{tag_z}", -0.052, 0.880, zra, 0.052, 1.940, zrb, ss, bevel=0.003))
        for fx_b in (-hd + 0.026, hd - 0.026):
            for fy_b in (1.06, 1.48, 1.88):
                out.append(_cyl_z_out(f"{name}-bolt-col-{tag_z}-{fx_b:+.2f}-{fy_b:.2f}", fx_b, fy_b, edge_z + sz_sign * 0.004, 0.005, 0.004, sz_sign, p["chrome"], segs=6, smooth=False))
        if not has_diesel:
            if tag_z == "n":
                out.append(_box(f"{name}-col-solid-a-{tag_z}", 0.166, lower_h, cz0 + 0.004, hd - 0.004, 1.308, cz1 - 0.004, ew, bevel=0.010, segs=2))
            else:
                out.append(_box(f"{name}-col-solid-b-{tag_z}", -hd + 0.004, lower_h, cz0 + 0.004, -0.166, 1.308, cz1 - 0.004, ew, bevel=0.010, segs=2))

    # =========================================================================
    # 4. CENTRAL ELECTRONICS HEAD (Y = 0.84 .. 1.62 m, Z = -0.355..+0.355 m)
    # =========================================================================
    out.append(_box(f"{name}-head-recess", -hd + 0.046, lower_h, -0.357, hd - 0.046, head_top, 0.357, ew, bevel=0.008))
    out.append(_box(f"{name}-head-brow", -hd + 0.002, 1.432, -0.357, hd - 0.002, head_top, 0.357, ew, bevel=0.013, segs=3))
    out.append(_box(f"{name}-head-topcap", -hd - 0.002, head_top - 0.014, -0.360, hd + 0.002, head_top + 0.008, 0.360, ss, bevel=0.005))
    out.append(_box(f"{name}-head-shelf", -hd + 0.012, lower_h, -0.357, hd - 0.012, 1.094, 0.357, ew, bevel=0.010, segs=3))
    out.append(_box(f"{name}-shelf-lip", -hd + 0.006, 1.090, -0.357, hd - 0.006, 1.098, 0.357, ss, bevel=0.002))

    # Open-portal double-sided Promo Topper Sign (`Y = 1.685 .. 1.985 m`)
    out.append(_box(f"{name}-promo-base", -0.040, head_top + 0.008, -0.245, 0.040, head_top + 0.056, 0.245, ss, bevel=0.006))
    out.append(_box(f"{name}-promo-frame", -0.019, head_top + 0.054, -0.278, 0.019, 1.994, 0.278, ss, bevel=0.009, segs=2))
    out.append(_box(f"{name}-promo-core", -0.014, head_top + 0.066, -0.264, 0.014, 1.982, 0.264, ec))

    # =========================================================================
    # 5. SLEEK CURVED WRAP-AROUND CANOPY VALANCE (Y = 2.04 .. 2.38 m, 1.24 x 0.64 m)
    # =========================================================================
    vw, vd = P.DISP_VALANCE_W, P.DISP_VALANCE_D
    out.append(mc.add_extruded_poly(f"{name}-val-botlip", _rounded_rect_xz(vw + 0.018, vd + 0.018, 0.20, segs=14), "XZ", vy0, vy0 + 0.034, mat=ew, bevel=0.006, bevel_segments=2))
    out.append(mc.add_extruded_poly(f"{name}-val-body", _rounded_rect_xz(vw, vd, 0.19, segs=14), "XZ", vy0 + 0.032, vy1 - 0.032, mat=ey, bevel=0.004))
    out.append(mc.add_extruded_poly(f"{name}-val-toplip", _rounded_rect_xz(vw + 0.018, vd + 0.018, 0.20, segs=14), "XZ", vy1 - 0.034, vy1, mat=ew, bevel=0.006, bevel_segments=2))
    out.append(mc.add_extruded_poly(f"{name}-val-roof", _rounded_rect_xz(vw - 0.04, vd - 0.04, 0.17, segs=10), "XZ", vy1 - 0.002, vy1 + 0.010, mat=ec))
    out.append(mc.add_extruded_poly(f"{name}-val-trim-lo", _rounded_rect_xz(vw + 0.022, vd + 0.022, 0.202, segs=14), "XZ", vy0 + 0.030, vy0 + 0.038, mat=ss))
    out.append(mc.add_extruded_poly(f"{name}-val-trim-hi", _rounded_rect_xz(vw + 0.022, vd + 0.022, 0.202, segs=14), "XZ", vy1 - 0.038, vy1 - 0.030, mat=ss))
    for lx in (-0.17, 0.17):
        out.append(_box(f"{name}-val-led-trim-{lx:+.2f}", lx - 0.046, vy0 - 0.008, -0.258, lx + 0.046, vy0 + 0.004, 0.258, ss, bevel=0.003))
        out.append(_box(f"{name}-val-led-recess-{lx:+.2f}", lx - 0.036, vy0 - 0.009, -0.242, lx + 0.036, vy0 - 0.003, 0.242, ec))
        out.append(_box(f"{name}-val-led-{lx:+.2f}", lx - 0.028, vy0 - 0.010, -0.230, lx + 0.028, vy0 - 0.004, 0.230, p["led_downlight"]))

    # =========================================================================
    # 6. BOTH CUSTOMER FACES (+X = side 'a', -X = side 'b') — 1:1 Aspect-Locked
    # =========================================================================
    for side, sx, st in (("a", 1.0, sides[0]), ("b", -1.0, sides[1])):
        fx = sx * hd
        n = (sx, 0.0, 0.0)
        z_of = lambda u: -sx * u
        z_span = lambda u0, u1: (min(z_of(u0), z_of(u1)), max(z_of(u0), z_of(u1)))
        in_x = lambda depth0, depth1: (fx + depth0, fx + depth1) if sx > 0 else (fx - depth1, fx - depth0)

        # --- A. TALL LOWER HYDRAULIC ACCESS DOOR (Y = 0.092 .. 0.828 m -> 0.970 x 0.736 m, 1.318:1) ---
        ga0, gb0 = in_x(-0.008, 0.001)
        zg0, zg1 = z_span(-0.494, 0.494)
        out.append(_box(f"{name}-door-gasket-{side}", ga0, 0.090, zg0, gb0, 0.830, zg1, rb, bevel=0.003))
        da0, db0 = in_x(-0.002, 0.005)
        zd0, zd1 = z_span(-0.486, 0.486)
        out.append(_box(f"{name}-door-panel-{side}", da0, 0.096, zd0, db0, 0.824, zd1, ew, bevel=0.003))
        out.append(_uv_panel(
            f"{name}-door-uv-{side}",
            (fx + sx * 0.0065, 0.460, z_of(0.0)),
            n,
            0.970,
            0.736,
            uvm["uv_pump_valance"],
            TD.uv_rect(TD.VALANCE_RECTS["lower_door"]),
        ))
        # Chrome cylinder cam lock at upper-left (`u = -0.335`, Y = 0.785 m)
        lock_z = z_of(-0.335)
        out.append(_cyl_x_out(f"{name}-lock-bezel-{side}", fx + sx * 0.005, 0.785, lock_z, 0.016, 0.006, sx, ss, segs=18))
        out.append(_cyl_x_out(f"{name}-lock-core-{side}", fx + sx * 0.010, 0.785, lock_z, 0.010, 0.005, sx, p["chrome"], segs=16))
        ka0, kb0 = in_x(0.014, 0.017)
        zk0, zk1 = z_span(-0.337, -0.333)
        out.append(_box(f"{name}-lock-slot-{side}", ka0, 0.778, zk0, kb0, 0.792, zk1, p["grate"]))

        # --- B. SLEEK CURVED CANOPY VALANCE GRAPHICS (Y = 2.04 .. 2.38 m) ---
        vfx = sx * (vd * 0.5)
        # Main UV0 branding face (900 x 258 mm = 3.488:1 -> exact match to 960 x 276 px!)
        out.append(_uv_panel(
            f"{name}-val-uv-{side}",
            (vfx + sx * 0.004, 2.210, z_of(0.0)),
            n,
            0.900,
            0.258,
            uvm["uv_pump_valance"],
            TD.uv_rect(TD.VALANCE_RECTS["valance_main"]),
        ))
        out.append(_uv_panel(
            f"{name}-val-safety-uv-{side}",
            (vfx + sx * 0.0115, 2.057, z_of(0.0)),
            n,
            0.880,
            0.026,
            uvm["uv_pump_valance"],
            TD.uv_rect(TD.VALANCE_RECTS["valance_safety"]),
        ))
        if has_diesel:
            out.append(_uv_panel(
                f"{name}-val-dsl-uv-{side}",
                (vfx + sx * 0.0055, 2.210, z_of(-0.014)),
                n,
                0.420,
                0.191,
                uvm["uv_pump_valance"],
                TD.uv_rect(TD.VALANCE_RECTS["valance_diesel_badge"]),
            ))
        # Restrained, crisp commercial WHITE 3D beveled pump numeral (0.135 m, down from 0.215 m!)
        out.append(_text(
            f"{name}-val-num-{side}", str(st.number),
            (vfx + sx * 0.007, 2.186, z_of(0.345)), n, 0.135, p["text_white"], extrude=0.0035, flat=False,
        ))

        # --- C. OPEN-PORTAL DOUBLE-SIDED PROMO TOPPER SIGN (520 x 276 mm = 1.884:1) ---
        out.append(_uv_panel(
            f"{name}-promo-uv-{side}",
            (sx * 0.0205, 1.835, z_of(0.0)),
            n,
            0.520,
            0.276,
            uvm["uv_pump_valance"],
            TD.uv_rect(TD.VALANCE_RECTS["promo_topper"]),
        ))
        pa0, pb0 = (0.023, 0.025) if sx > 0 else (-0.025, -0.023)
        out.append(_box(f"{name}-promo-glass-{side}", pa0, 1.697, -0.260, pb0, 1.973, 0.260, p["glass_register"]))

        # --- D. EYE-LEVEL BACKLIT SALE/GALLONS LCD REGISTER (Y = 1.448 .. 1.600 m) ---
        ba0, bb0 = in_x(-0.004, 0.011)
        zb_l0, zb_l1 = z_span(-0.330, 0.165)
        out.append(_box(f"{name}-lcd-frame-{side}", ba0, 1.448, zb_l0, bb0, 1.600, zb_l1, ec, bevel=0.006, segs=2))
        reg_key = f"reg_{st.number}" if f"reg_{st.number}" in TD.LCD_RECTS else "reg_2"
        out.append(_uv_panel(
            f"{name}-lcd-uv-{side}",
            (fx + sx * 0.012, 1.524, z_of(-0.0825)),
            n,
            0.464,
            0.140,
            uvm["uv_pump_lcd"],
            TD.uv_rect(TD.LCD_RECTS[reg_key]),
        ))
        ga0, gb0 = in_x(0.0155, 0.018)
        out.append(_box(f"{name}-lcd-glass-{side}", ga0, 1.456, zb_l0 + 0.008, gb0, 1.592, zb_l1 - 0.008, p["glass_register"]))

        # Compact, restrained Pump Position Tag + Status Pill beside LCD (NOT a huge competing billboard!)
        zn0, zn1 = z_span(0.188, 0.306)
        out.append(_box(f"{name}-pnum-frame-{side}", ba0, 1.494, zn0 - 0.004, bb0, 1.598, zn1 + 0.004, ec, bevel=0.003))
        out.append(_box(f"{name}-pnum-bg-{side}", in_x(0.004, 0.013)[0], 1.500, zn0, in_x(0.004, 0.013)[1], 1.592, zn1, ey, bevel=0.003, segs=2))
        out.append(_text(
            f"{name}-pnum-txt-{side}", str(st.number),
            (fx + sx * 0.015, 1.546, z_of(0.247)), n, 0.058, p["text_dark"], extrude=0.002, flat=False,
        ))
        stat_key = f"status_{st.status}" if f"status_{st.status}" in TD.LCD_RECTS else "status_READY"
        out.append(_box(f"{name}-pstat-frame-{side}", ba0, 1.454, zn0 - 0.002, bb0, 1.484, zn1 + 0.002, ec, bevel=0.002))
        out.append(_uv_panel(
            f"{name}-pstat-uv-{side}",
            (fx + sx * 0.012, 1.469, z_of(0.247)),
            n,
            0.118,
            0.024,
            uvm["uv_pump_lcd"],
            TD.uv_rect(TD.LCD_RECTS[stat_key]),
        ))

        # --- E. RECESSED CENTRAL CRIND PAYMENT & ATM MEDIA BAY (Y = 1.096 .. 1.428 m) ---
        rx_f = fx - sx * 0.046
        rin_x = lambda d0, d1: (rx_f + d0, rx_f + d1) if sx > 0 else (rx_f - d1, rx_f - d0)
        cr_a, cr_b = rin_x(0.0, 0.009)
        zcr0, zcr1 = z_span(-0.332, 0.332)
        out.append(_box(f"{name}-crind-bg-{side}", cr_a, 1.098, zcr0, cr_b, 1.428, zcr1, ec, bevel=0.005))
        for su_c in (-0.318, 0.318):
            for sy_c in (1.112, 1.414):
                out.append(_cyl_x_out(f"{name}-crind-scr-{side}-{su_c:+.2f}-{sy_c:.2f}", rx_f + sx * 0.009, sy_c, z_of(su_c), 0.004, 0.003, sx, ss, segs=6, smooth=False))

        # 1) 10.4" Color ATM/CRIND Screen (220 x 200 mm = 1.100:1) + 8 Aligned Soft-Keys!
        ms_a, ms_b = rin_x(0.008, 0.015)
        zms0, zms1 = z_span(-0.284, 0.014)
        out.append(_box(f"{name}-media-bezel-{side}", ms_a, 1.186, zms0, ms_b, 1.416, zms1, p["sign_dark"], bevel=0.005, segs=2))
        crind_key = f"crind_{st.status}" if f"crind_{st.status}" in TD.CRIND_RECTS else "crind_READY"
        out.append(_uv_panel(
            f"{name}-media-uv-{side}",
            (rx_f + sx * 0.016, 1.302, z_of(-0.135)),
            n,
            0.220,
            0.200,
            uvm["uv_pump_crind"],
            TD.uv_rect(TD.CRIND_RECTS[crind_key]),
        ))
        mg_a, mg_b = rin_x(0.0185, 0.0205)
        out.append(_box(f"{name}-media-glass-{side}", mg_a, 1.202, z_span(-0.245, -0.025)[0], mg_b, 1.402, z_span(-0.245, -0.025)[1], p["glass_register"]))
        sk_a, sk_b = rin_x(0.014, 0.023)
        for ki, yf in enumerate((0.24, 0.43, 0.62, 0.81)):
            ky = 1.402 - yf * 0.200
            for ku in (-0.264, -0.006):
                zsk0, zsk1 = z_span(ku - 0.009, ku + 0.009)
                out.append(_box(f"{name}-softkey-{side}-{ki}-{ku:+.2f}", sk_a, ky - 0.008, zsk0, sk_b, ky + 0.008, zsk1, ss, bevel=0.003, segs=2))

        # 2) Thermal Receipt Printer Chute + Header + Curled Stub
        out.append(_uv_panel(
            f"{name}-rcpt-hdr-{side}",
            (rx_f + sx * 0.010, 1.174, z_of(-0.172)),
            n,
            0.098,
            0.024,
            uvm["uv_pump_decals"],
            TD.uv_rect(TD.DECAL_RECTS["receipt_hdr"]),
        ))
        rc_a, rc_b = rin_x(0.008, 0.025)
        zrc0, zrc1 = z_span(-0.238, -0.106)
        out.append(_box(f"{name}-receipt-hood-{side}", rc_a, 1.112, zrc0, rc_b, 1.158, zrc1, rb, bevel=0.005, segs=2))
        rs_a, rs_b = rin_x(0.023, 0.027)
        out.append(_box(f"{name}-receipt-slot-{side}", rs_a, 1.132, z_span(-0.214, -0.130)[0], rs_b, 1.143, z_span(-0.214, -0.130)[1], p["grate"]))
        out.append(_box(f"{name}-receipt-tear-{side}", rs_a, 1.143, z_span(-0.216, -0.128)[0], rs_b, 1.147, z_span(-0.216, -0.128)[1], p["chrome"]))
        if st.receipt_out:
            out.append(_curled_receipt_strip(
                f"{name}-receipt-stub-{side}",
                rx_f + sx * 0.024,
                1.137,
                z_of(-0.172),
                sx,
                0.068,
                uvm["uv_pump_decals"],
                TD.uv_rect(TD.DECAL_RECTS["receipt_stub"]),
            ))

        # 3) Slotted Intercom Speaker Grille + Illuminated Red HELP Call Button
        out.append(_cyl_x_out(f"{name}-intercom-{side}", rx_f + sx * 0.009, 1.140, z_of(-0.068), 0.021, 0.006, sx, ss, segs=18))
        for li in range(4):
            ly = 1.128 + li * 0.008
            il_a, il_b = rin_x(0.015, 0.018)
            out.append(_box(f"{name}-intercom-slot-{side}-{li}", il_a, ly, z_span(-0.079, -0.057)[0], il_b, ly + 0.003, z_span(-0.079, -0.057)[1], p["grate"]))
        hb_a, hb_b = rin_x(0.009, 0.021)
        zhl0, zhl1 = z_span(-0.032, 0.010)
        out.append(_box(f"{name}-help-btn-{side}", hb_a, 1.120, zhl0, hb_b, 1.160, zhl1, er, bevel=0.004, segs=2))
        out.append(_uv_panel(
            f"{name}-help-uv-{side}",
            (rx_f + sx * 0.022, 1.140, z_of(-0.011)),
            n,
            0.036,
            0.032,
            uvm["uv_pump_decals"],
            TD.uv_rect(TD.DECAL_RECTS["intercom_help"]),
        ))

        # 4) Contactless NFC Tap Pad (118 x 80 mm = 1.475:1)
        nf_a, nf_b = rin_x(0.008, 0.022)
        znf0, znf1 = z_span(0.182, 0.308)
        out.append(_box(f"{name}-nfc-pad-{side}", nf_a, 1.320, znf0, nf_b, 1.412, znf1, p["sign_dark"], bevel=0.006, segs=2))
        out.append(_uv_panel(
            f"{name}-nfc-uv-{side}",
            (rx_f + sx * 0.023, 1.366, z_of(0.245)),
            n,
            0.118,
            0.080,
            uvm["uv_pump_crind"],
            TD.uv_rect(TD.CRIND_RECTS["nfc_pad"]),
        ))

        # 5) Chrome EMV Chip Card Reader Throat (118 x 94 mm = 1.255:1)
        out.append(_box(f"{name}-emv-plate-{side}", nf_a, 1.198, z_span(0.180, 0.310)[0], nf_b, 1.304, z_span(0.180, 0.310)[1], ss, bevel=0.005, segs=2))
        out.append(_uv_panel(
            f"{name}-emv-uv-{side}",
            (rx_f + sx * 0.023, 1.251, z_of(0.245)),
            n,
            0.118,
            0.094,
            uvm["uv_pump_crind"],
            TD.uv_rect(TD.CRIND_RECTS["emv_bezel"]),
        ))
        em_a, em_b = rin_x(0.022, 0.037)
        out.append(_box(f"{name}-emv-collar-t-{side}", em_a, 1.258, z_span(0.203, 0.287)[0], em_b, 1.269, z_span(0.203, 0.287)[1], p["chrome"], bevel=0.003))
        out.append(_box(f"{name}-emv-collar-b-{side}", em_a, 1.233, z_span(0.203, 0.287)[0], em_b, 1.244, z_span(0.203, 0.287)[1], p["chrome"], bevel=0.003))
        out.append(_box(f"{name}-emv-slot-{side}", rin_x(0.022, 0.035)[0], 1.244, z_span(0.209, 0.281)[0], rin_x(0.022, 0.035)[1], 1.258, z_span(0.209, 0.281)[1], p["grate"]))

        # 6) Privacy-Shielded 4x4 Brushed-Stainless PCI EPP PIN Keypad (116 x 136 mm = 0.853:1)
        ep_a, ep_b = rin_x(0.008, 0.039)
        zep0, zep1 = z_span(0.024, 0.164)
        out.append(_box(f"{name}-epp-hood-t-{side}", ep_a, 1.304, zep0, ep_b, 1.320, zep1, ec, bevel=0.004, segs=2))
        out.append(_box(f"{name}-epp-hood-l-{side}", ep_a, 1.164, z_span(0.024, 0.036)[0], ep_b, 1.320, z_span(0.024, 0.036)[1], ec, bevel=0.004, segs=2))
        out.append(_box(f"{name}-epp-hood-r-{side}", ep_a, 1.164, z_span(0.152, 0.164)[0], ep_b, 1.320, z_span(0.152, 0.164)[1], ec, bevel=0.004, segs=2))
        out.append(_box(f"{name}-epp-plate-{side}", nf_a, 1.168, z_span(0.036, 0.152)[0], nf_b, 1.304, z_span(0.036, 0.152)[1], ss))
        out.append(_uv_panel(
            f"{name}-epp-bg-{side}",
            (rx_f + sx * 0.0225, 1.236, z_of(0.094)),
            n,
            0.116,
            0.136,
            uvm["uv_pump_decals"],
            TD.uv_rect(TD.DECAL_RECTS["epp_keypad"]),
        ))
        kp_a, kp_b = rin_x(0.022, 0.028)
        for r in range(4):
            for c in range(4):
                ku = 0.052 + c * 0.0282
                ky = 1.280 - r * 0.0295
                kmat = ss if c < 3 else (er, ey, eg, ec)[r]
                zk0, zk1 = z_span(ku - 0.0096, ku + 0.0096)
                out.append(_box(f"{name}-epp-key-{side}-{r}-{c}", kp_a, ky - 0.0102, zk0, kp_b, ky + 0.0102, zk1, kmat, bevel=0.0024))
                out.append(_uv_panel(
                    f"{name}-epp-key-uv-{side}-{r}-{c}",
                    (rx_f + sx * 0.0287, ky, z_of(ku)),
                    n,
                    0.0180,
                    0.0190,
                    uvm["uv_pump_decals"],
                    TD.epp_key_uv(r, c),
                ))
                if r == 1 and c == 1:
                    out.append(_cyl_x_out(f"{name}-epp-dot5-{side}", rx_f + sx * 0.0285, ky - 0.0058, z_of(ku), 0.0018, 0.0024, sx, p["chrome"], segs=8))

        # --- F. UNIFORM 1:1 CALIFORNIA FTC OCTANE SELECTOR ROW (Y = 0.856 .. 1.088 m) ---
        # Identical 124 mm commercial module width on BOTH 3-grade (Pumps 1-6) and 4-grade (Pumps 7-8)!
        # Viewer-space left-to-right: 87 -> 89 -> 91 [-> DSL], ZERO horizontal stretching!
        sx_f = fx - sx * 0.012
        sin_x = lambda d0, d1: (sx_f + d0, sx_f + d1) if sx > 0 else (sx_f - d1, sx_f - d0)
        ghw = 0.062  # uniform 124 mm color bay on every pump (Blueprint Sheet M-301 Detail A!)
        if has_diesel:
            grade_defs = (
                ("87", p["wash_blue"], -0.207),
                ("89", p["paint_blue"], -0.069),
                ("91", er, 0.069),
                ("DSL", eg, 0.207),
            )
        else:
            grade_defs = (
                ("87", p["wash_blue"], -0.146),
                ("89", p["paint_blue"], 0.000),
                ("91", er, 0.146),
            )

        for grade, stripe_mat, gu in grade_defs:
            gz = z_of(gu)
            is_fueling_grade = (st.active_grade == grade) and (st.status == "FUELING")

            # Color-coded vertical product bay (124 x 232 mm)
            st_a, st_b = sin_x(0.0, 0.006)
            z0g, z1g = z_span(gu - ghw, gu + ghw)
            out.append(_box(f"{name}-gstripe-{side}-{grade}", st_a, 0.856, z0g, st_b, 1.088, z1g, stripe_mat, bevel=0.003))

            # Aspect-locked 4-digit PPU LCD (`102 x 38 mm` = 2.684:1 -> `312 x 116 px`, ZERO squishing!)
            pl_a, pl_b = sin_x(0.005, 0.012)
            z0p, z1p = z_span(gu - 0.055, gu + 0.055)
            out.append(_box(f"{name}-gppu-frame-{side}-{grade}", pl_a, 1.034, z0p, pl_b, 1.080, z1p, ec, bevel=0.003))
            out.append(_uv_panel(
                f"{name}-gppu-uv-{side}-{grade}",
                (sx_f + sx * 0.013, 1.057, gz),
                n,
                0.102,
                0.038,
                uvm["uv_pump_lcd"],
                TD.uv_rect(TD.LCD_RECTS[f"ppu_{grade}"]),
            ))
            pg_a, pg_b = sin_x(0.0155, 0.0175)
            out.append(_box(f"{name}-gppu-glass-{side}-{grade}", pg_a, 1.038, z_span(gu - 0.051, gu + 0.051)[0], pg_b, 1.076, z_span(gu - 0.051, gu + 0.051)[1], p["glass_register"]))

            # Compact sculpted glossy-black domed push-button housing (106 x 156 mm)
            bt_a, bt_b = sin_x(0.005, 0.027)
            z0b, z1b = z_span(gu - 0.053, gu + 0.053)
            out.append(_box(f"{name}-gdome-{side}-{grade}", bt_a, 0.868, z0b, bt_b, 1.024, z1b, ec, bevel=0.012, segs=3))

            # 5-LED indicator lens bar (`88 x 16 mm` = 5.50:1 -> exact match!)
            out.append(_uv_panel(
                f"{name}-gled-uv-{side}-{grade}",
                (sx_f + sx * 0.028, 1.008, gz),
                n,
                0.088,
                0.016,
                uvm["uv_pump_lcd"],
                TD.uv_rect(TD.LCD_RECTS["leds_on" if is_fueling_grade else "leds_off"]),
            ))

            # True FTC 16 CFR Part 306 octane sticker + PUSH bar (`90 x 118 mm` = 0.763:1 -> `256 x 336 px`!)
            out.append(_uv_panel(
                f"{name}-gsticker-uv-{side}-{grade}",
                (sx_f + sx * 0.028, 0.935, gz),
                n,
                0.090,
                0.118,
                uvm["uv_pump_decals"],
                TD.uv_rect(TD.DECAL_RECTS[f"octane_{grade}"]),
            ))

        # Sculpted brushed-stainless side bezel rails framing the 3-grade selector bay
        # (matches commercial 3-grade Encore 700 S insert blanks so margins read machined, not empty)
        if not has_diesel:
            for side_tag, u0_m, u1_m in (("l", -0.328, -0.226), ("r", 0.226, 0.328)):
                zm0, zm1 = z_span(u0_m, u1_m)
                out.append(_box(f"{name}-gmargin-plate-{side}-{side_tag}", sin_x(0.0, 0.005)[0], 0.858, zm0, sin_x(0.0, 0.005)[1], 1.086, zm1, ss, bevel=0.0025))
                out.append(_box(f"{name}-gmargin-inset-{side}-{side_tag}", sin_x(0.004, 0.008)[0], 0.878, z_span(u0_m + 0.014, u1_m - 0.014)[0], sin_x(0.004, 0.008)[1], 1.066, z_span(u0_m + 0.014, u1_m - 0.014)[1], ec, bevel=0.002))
                for fy_m in (0.870, 1.074):
                    out.append(_cyl_x_out(f"{name}-gmargin-scr-{side}-{side_tag}-{fy_m:.2f}", sx_f + sx * 0.006, fy_m, z_of((u0_m + u1_m) * 0.5), 0.004, 0.003, sx, p["chrome"], segs=8))

        # --- G. CALIFORNIA COMPLIANCE & REGULATORY DECALS ON TWIN COLUMNS ---
        # Right column above raised nozzle boot (`Y = 1.33 .. 1.66 m`): CA Warning + Ethanol!
        dc_a, dc_b = in_x(-0.001, 0.0025)
        zw_a, zw_b = z_span(0.368, 0.518)
        out.append(_box(f"{name}-ca-warn-plate-{side}", dc_a, 1.390, zw_a, dc_b, 1.630, zw_b, ec))
        out.append(_uv_panel(
            f"{name}-ca-warn-uv-{side}",
            (fx + sx * 0.0038, 1.510, z_of(0.443)),
            n,
            0.148,
            0.238,
            uvm["uv_pump_decals"],
            TD.uv_rect(TD.DECAL_RECTS["ca_warning"]),
        ))
        out.append(_box(f"{name}-ethanol-plate-{side}", dc_a, 1.334, zw_a, dc_b, 1.376, zw_b, ec))
        out.append(_uv_panel(
            f"{name}-ethanol-uv-{side}",
            (fx + sx * 0.0038, 1.355, z_of(0.443)),
            n,
            0.148,
            0.040,
            uvm["uv_pump_decals"],
            TD.uv_rect(TD.DECAL_RECTS["ethanol_strip"]),
        ))

        # Left column (`Y = 1.36 .. 1.65 m`): Die-cut County Weights & Measures Seal + CA ADA Plaque!
        zl_w0, zl_w1 = z_span(-0.514, -0.370)
        out.append(_cyl_x_out(f"{name}-seal-rim-{side}", fx + sx * 0.001, 1.586, z_of(-0.442), 0.058, 0.0022, sx, ss, segs=28))
        out.append(_uv_disc(
            f"{name}-seal-uv-{side}",
            (fx + sx * 0.0040, 1.586, z_of(-0.442)),
            n,
            0.056,
            uvm["uv_pump_decals"],
            TD.ca_seal_uv_circle(),
            segments=28,
        ))
        out.append(_box(f"{name}-ada-plate-{side}", dc_a, 1.364, zl_w0, dc_b, 1.508, zl_w1, p["paint_blue"], bevel=0.002))
        out.append(_uv_panel(
            f"{name}-ada-uv-{side}",
            (fx + sx * 0.0038, 1.436, z_of(-0.442)),
            n,
            0.142,
            0.142,
            uvm["uv_pump_decals"],
            TD.uv_rect(TD.DECAL_RECTS["ada_plaque"]),
        ))

        # --- H. FRONT-RECESSED NOZZLE BOOT(S) & SLEEK VALANCE HIGH-HOSE(S) ---
        out += _front_nozzle_boot_and_hose(f"{name}-gas-{side}", p, uvm, sx, col_u=0.4425, hose_u=0.555, diesel=False)
        if has_diesel:
            out += _front_nozzle_boot_and_hose(f"{name}-dsl-{side}", p, uvm, sx, col_u=-0.4425, hose_u=-0.555, diesel=True)

    # =========================================================================
    # 7. VALANCE END-CAP PUMP NUMBERS (restrained commercial scale)
    # =========================================================================
    vz_end = vw * 0.5
    vmid_y = (vy0 + vy1) * 0.5
    for end, sz in (("n", 1.0), ("s", -1.0)):
        za_e, zb_e = (vz_end, vz_end + 0.006) if sz > 0 else (-vz_end - 0.006, -vz_end)
        out.append(_box(f"{name}-val-end-bg-{end}", -0.14, vy0 + 0.05, za_e, 0.14, vy1 - 0.05, zb_e, er, bevel=0.004, segs=2))
        out.append(_box(f"{name}-val-end-div-{end}", -0.007, vy0 + 0.07, za_e, 0.007, vy1 - 0.07, zb_e + (0.002 if sz > 0 else -0.002), ey))
        out.append(_text(f"{name}-val-end-a-{end}", str(sides[0].number), (0.072, vmid_y, sz * (vz_end + 0.008)), (0.0, 0.0, sz), 0.105, p["text_white"], extrude=0.003, flat=False))
        out.append(_text(f"{name}-val-end-b-{end}", str(sides[1].number), (-0.072, vmid_y, sz * (vz_end + 0.008)), (0.0, 0.0, sz), 0.105, p["text_white"], extrude=0.003, flat=False))

    return [o for o in out if o is not None]


def main() -> None:
    import materials

    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--export", required=True, help="Output path for standalone fuel-dispenser GLB")
    ap.add_argument("--number", type=int, default=2)
    ap.add_argument("--diesel", action="store_true", help="Include dedicated green Diesel nozzle and selector")
    args = ap.parse_args(argv)

    mc.reset_scene()
    pal = materials.palette()
    sides = (
        PumpSideState(number=args.number, sale="27.68", gallons="05.708", status="FUELING", active_grade="91"),
        PumpSideState(number=args.number - 1, sale="44.50", gallons="10.000", status="DONE", active_grade="87", receipt_out=True),
    )
    objs = build_fuel_dispenser("fuel-dispenser", pal, sides=sides, diesel_price="5.199" if args.diesel else None)
    joined = gc.join(objs, "fuel_dispenser")
    out_path = Path(args.export).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    info = gc.export_glb(out_path, [joined])
    print(f"[fuel-dispenser] wrote {out_path} ({info['triangles']} tris, {len(info['materials'])} materials, images={info['images']}, uv0={info['all_primitives_have_uv0']}, sha256 {info['sha256'][:16]}...)")


if __name__ == "__main__":
    main()
