"""Photoreal automated tunnel car-wash machinery hero asset (Blender).

Models the complete industrial wash tunnel system inside the car wash bay
(`P.CARWASH_X`, `P.CARWASH_TUNNEL_Z`) while keeping the central drivable envelope
(`P.CARWASH_PORTAL_Z`, `Y in [0, 2.74]`) completely unobstructed:

  1. Recessed zero-moiré brushed-stainless trench drain, dark glossy wet
     tire-track bands, soft-alpha UV0 soap/foam puddle decals, bolted 4K
     diamond-plate conveyor curbs, safety-yellow guide rails, rubber rim guards,
     hinged chrome push-roller dogs, flared lead-in horns, and stainless
     photoelectric vehicle-sensor bollards.
  2. Three heavy bolted 4K brushed-stainless high-pressure chemical & rinse arches
     with bolted mid/top splice flanges, visible hex fasteners, perforated corner
     gussets, dual stainless spray booms, angled brass V-jet fan spray nozzles,
     stainless chemical manifold blocks with quarter-turn ball valves, readable
     UV0 liquid-filled pressure gauges, braided 4K rubber hoses, waterproof IP67
     LED cycle bars, and backlit UV0 LED dot-matrix stage banners (`PRE-SOAK`,
     `TRIPLE FOAM`, `SPOT-FREE`), plus full-length tunnel wall rigid electrical
     conduits, cast NEMA 4X J-boxes, and red emergency-stop pull cord + plaque.
  3. Two pairs of articulated wrap-around side wash brushes with twin overhead
     stainless I-beam linear guide rails, wheeled trolley carriages, tubular
     swing arms, coil return springs, pneumatic positioning cylinders, hydraulic
     top drive motors with bolted couplers & dual braided hydraulic hoses,
     bolted stainless hub flanges, and dense 4.5 mm thin curved/twisted
     multi-ply soft-cloth fringes with darker water-saturated wet tips
     (`Fabric030` 4K CC0).
  4. Articulated eccentric-drive oscillating overhead stainless rocker linkage
     carrying 5 staggered rows of thin softly draped S-wave soft-cloth mitter
     curtains with wet darkened lower fringes.
  5. Sculpted triple-turbine centrifugal air-dryer bank (`TURBO DRY`) with
     32-segment logarithmic spiral-scroll fiberglass volutes, visible 10-blade
     centrifugal impellers behind circular wire-mesh intake guards, coaxial
     finned blower motors, flexible ribbed black rubber accordion duct bellows,
     tapered brushed-stainless high-velocity air-knife nozzles, and bolted
     galvanized Unistrut suspension frames.
  6. Windowed chemical dosing equipment room visible through the two tunnel
     viewing windows: semi-translucent 55-gallon HDPE chemical drums with
     visible internal liquid levels & UV0 GHS labels, stainless wall shelving
     with 5-gallon backup carboys, wall-mounted peristaltic metering pump panel,
     colored translucent dosing tubes, analog manifold gauge, and backlit UV0
     PLC/HMI SCADA monitor.

Can also export standalone for inspection:
    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \\
        --python-exit-code 1 --python scripts/blender-buildings/gas-station/asset_carwash_machine.py -- \\
        --export tmp/gas-station/carwash-machine-hero.glb
"""

from __future__ import annotations

import argparse
import math
import random
import sys
from pathlib import Path
from typing import Any, Sequence

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import gas_common as gc
import market_common as mc
import params as P
import tex_carwash as TC


def _box(name, x0, y0, z0, x1, y1, z1, mat, bevel=0.0, segs=1):
    return mc.add_box(name, x0, y0, z0, x1, y1, z1, mat=mat, bevel=bevel, bevel_segments=segs)


def _cyl(name, cx, y0, cz, r, h, mat, segs=20, axis="Y", r_top=None, smooth=True):
    return mc.add_cylinder(
        name, cx, y0, cz, r, r if r_top is None else r_top, h,
        segments=segs, mat=mat, axis=axis, smooth=smooth,
    )


def _hex_bolt(name: str, cx: float, y0: float, cz: float, r: float, h: float, mat, axis: str = "Y"):
    """Crisp 6-sided industrial hex bolt head + washer."""
    return _cyl(name, cx, y0, cz, r, h, mat, segs=6, axis=axis, smooth=False)


def _uv_disc(
    name: str,
    cx: float,
    cy: float,
    cz: float,
    r: float,
    normal: Sequence[float],
    uv_rect: tuple[float, float, float, float],
    mat,
    segments: int = 24,
):
    """Flat circular UV0-mapped disc facing `normal`, mapped cleanly inside `uv_rect`."""
    import bmesh
    from mathutils import Vector

    right, up = gc.face_basis(normal)
    r_v = Vector(mc.g2b(*right)).normalized()
    u_v = Vector(mc.g2b(*up)).normalized()
    c_b = Vector(mc.g2b(cx, cy, cz))

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    ring = []
    u0, v0, u1, v1 = uv_rect
    uc, vc = (u0 + u1) * 0.5, (v0 + v1) * 0.5
    ur, vr = (u1 - u0) * 0.5, (v1 - v0) * 0.5
    uvs = []
    for s in range(segments):
        a = 2.0 * math.pi * s / segments
        ca, sa = math.cos(a), math.sin(a)
        ring.append(bm.verts.new(c_b + (r_v * ca + u_v * sa) * r))
        uvs.append((uc + ca * ur, vc + sa * vr))
    face = bm.faces.new(ring)
    for loop, uv in zip(face.loops, uvs):
        loop[uv_layer].uv = uv
    return mc._create_bmesh_object(name, bm, mat=mat, smooth=False, recalc_normals=False)


def _curved_uv_label(
    name: str,
    cx: float,
    y0: float,
    y1: float,
    cz: float,
    r: float,
    ang0_deg: float,
    ang1_deg: float,
    uv_rect: tuple[float, float, float, float],
    mat,
    segs: int = 12,
):
    """Cylindrical UV0 label wrapped cleanly around a vertical drum facing outward.

    Angles are in game XZ where `0 deg = +X`, `90 deg = +Z` (tunnel-facing).
    Viewer facing the cylinder sees left-to-right moving from `ang0_deg` -> `ang1_deg`.
    For a drum at `cz` facing `+Z` (viewer looks `-Z`), viewer-left is `-X` (180 deg -> 125 deg)
    and viewer-right is `+X` (55 deg), so `ang0_deg > ang1_deg` runs left-to-right.
    """
    import bmesh

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    u0, v0, u1, v1 = uv_rect
    bot_v = []
    top_v = []
    us = []
    for i in range(segs + 1):
        t = i / segs
        ang = math.radians(ang0_deg + (ang1_deg - ang0_deg) * t)
        px = cx + math.cos(ang) * r
        pz = cz + math.sin(ang) * r
        bot_v.append(bm.verts.new(mc.g2b(px, y0, pz)))
        top_v.append(bm.verts.new(mc.g2b(px, y1, pz)))
        us.append(u0 + (u1 - u0) * t)
    for i in range(segs):
        # CCW when seen from outside the cylinder moving left->right (`ang0 -> ang1` decreasing)
        f = bm.faces.new((bot_v[i], bot_v[i + 1], top_v[i + 1], top_v[i]))
        f.smooth = True
        loops_uv = ((us[i], v0), (us[i + 1], v0), (us[i + 1], v1), (us[i], v1))
        for lp, uv in zip(f.loops, loops_uv):
            lp[uv_layer].uv = uv
    return mc._create_bmesh_object(name, bm, mat=mat, smooth=True, recalc_normals=False)


def _coil_spring(name: str, p0: Sequence[float], p1: Sequence[float], coil_r: float, wire_r: float, turns: int, mat):
    """Helical tension spring swept along segment `p0 -> p1` in game space."""
    dx, dy, dz = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
    ln = math.sqrt(dx * dx + dy * dy + dz * dz)
    if ln < 1e-4:
        return None
    ax, ay, az = dx / ln, dy / ln, dz / ln
    # Orthogonal frame (u, v) perpendicular to axis
    rx, ry, rz = (0.0, 1.0, 0.0) if abs(ay) < 0.9 else (1.0, 0.0, 0.0)
    ux = ry * az - rz * ay
    uy = rz * ax - rx * az
    uz = rx * ay - ry * ax
    ul = math.sqrt(ux * ux + uy * uy + uz * uz) or 1.0
    ux, uy, uz = ux / ul, uy / ul, uz / ul
    vx = ay * uz - az * uy
    vy = az * ux - ax * uz
    vz = ax * uy - ay * ux

    pts = []
    steps = max(turns * 8, 16)
    for i in range(steps + 1):
        t = i / steps
        ang = 2.0 * math.pi * turns * t
        env = min(1.0, t * 8.0, (1.0 - t) * 8.0)
        cr = coil_r * env
        ca, sa = math.cos(ang) * cr, math.sin(ang) * cr
        pts.append((
            p0[0] + dx * t + ux * ca + vx * sa,
            p0[1] + dy * t + uy * ca + vy * sa,
            p0[2] + dz * t + uz * ca + vz * sa,
        ))
    return mc.add_tube_path(name, pts, radius=wire_r, segments=6, mat=mat)


def _finned_motor(name: str, cx: float, y0: float, cz: float, r: float, h: float, p: dict[str, Any], axis: str = "Y") -> list[Any]:
    """Industrial ribbed finned electric/hydraulic drive motor with bolted end-bells & terminal J-box."""
    out: list[Any] = []
    ec = p["enamel_charcoal"]
    ss = p["brushed_stainless"]
    ch = p["chrome"]
    out.append(_cyl(f"{name}-core", cx, y0, cz, r, h, ec, segs=20, axis=axis))
    n_fins = 10
    if axis == "Y":
        out.append(_cyl(f"{name}-cap-b", cx, y0 - 0.018, cz, r * 1.12, 0.036, ss, segs=20))
        out.append(_cyl(f"{name}-cap-t", cx, y0 + h - 0.018, cz, r * 1.08, 0.040, ss, segs=20))
        out.append(_cyl(f"{name}-shroud", cx, y0 + h + 0.018, cz, r * 0.96, 0.045, ec, segs=20, r_top=r * 0.72))
        for bi in range(6):
            a = 2.0 * math.pi * bi / 6.0
            out.append(_hex_bolt(f"{name}-bbolt-{bi}", cx + math.cos(a) * r * 1.04, y0 - 0.028, cz + math.sin(a) * r * 1.04, 0.009, 0.014, ch))
        for fi in range(n_fins):
            a = 2.0 * math.pi * fi / n_fins
            fx = cx + math.cos(a) * (r + 0.008)
            fz = cz + math.sin(a) * (r + 0.008)
            fin = _box(f"{name}-fin-{fi}", -0.009, 0.035, -0.007, 0.009, h - 0.035, 0.007, ec)
            if fin is not None:
                out.append(gc.place(fin, (fx, y0, fz), yaw_deg=-math.degrees(a)))
        out.append(_box(f"{name}-jbox", cx + r - 0.01, y0 + h * 0.34, cz - 0.058, cx + r + 0.080, y0 + h * 0.74, cz + 0.058, ec, bevel=0.006))
        out.append(_box(f"{name}-jbox-lid", cx + r + 0.074, y0 + h * 0.36, cz - 0.052, cx + r + 0.088, y0 + h * 0.72, cz + 0.052, ss, bevel=0.003))
    else:
        # Horizontal motor along Z (centrifugal dryer turbines & mitter drive).
        out.append(_cyl(f"{name}-cap-a", cx, y0, cz - 0.018, r * 1.10, 0.036, ss, segs=20, axis="Z"))
        out.append(_cyl(f"{name}-cap-b", cx, y0, cz + h - 0.018, r * 1.06, 0.038, ss, segs=20, axis="Z"))
        out.append(_cyl(f"{name}-cowl", cx, y0, cz + h + 0.018, r * 0.94, 0.048, ec, segs=20, axis="Z", r_top=r * 0.68))
        for fi in range(n_fins):
            a = 2.0 * math.pi * fi / n_fins
            fx = cx + math.cos(a) * (r + 0.008)
            fy = y0 + math.sin(a) * (r + 0.008)
            fin = _box(f"{name}-fin-{fi}", -0.009, -0.006, cz + 0.035, 0.009, 0.006, cz + h - 0.035, ec)
            if fin is not None:
                out.append(gc.place(fin, (fx, fy, 0.0), roll_deg=math.degrees(a)))
        out.append(_box(f"{name}-jbox", cx - 0.058, y0 + r - 0.01, cz + h * 0.24, cx + 0.058, y0 + r + 0.082, cz + h * 0.68, ec, bevel=0.006))
        out.append(_box(f"{name}-jbox-lid", cx - 0.052, y0 + r + 0.076, cz + h * 0.26, cx + 0.052, y0 + r + 0.088, cz + h * 0.66, ss, bevel=0.003))
    return [o for o in out if o is not None]


def _append_ribbon_to_bm(bm, stations: list[tuple[tuple[float, float, float], tuple[float, float, float], tuple[float, float, float], float, float]]):
    """Append a thin closed 3D ribbon swept along `stations` into `bm`.

    Each station is `(center_game, up_dir_game, thick_dir_game, half_width, half_thick)`.
    """
    rings = []
    for (cx, cy, cz), (ux, uy, uz), (tx, ty, tz), hw, ht in stations:
        c0 = mc.g2b(cx - tx * ht - ux * hw, cy - ty * ht - uy * hw, cz - tz * ht - uz * hw)
        c1 = mc.g2b(cx + tx * ht - ux * hw, cy + ty * ht - uy * hw, cz + tz * ht - uz * hw)
        c2 = mc.g2b(cx + tx * ht + ux * hw, cy + ty * ht + uy * hw, cz + tz * ht + uz * hw)
        c3 = mc.g2b(cx - tx * ht + ux * hw, cy - ty * ht + uy * hw, cz - tz * ht + uz * hw)
        rings.append([bm.verts.new(c0), bm.verts.new(c1), bm.verts.new(c2), bm.verts.new(c3)])

    for ri in range(len(rings) - 1):
        r0, r1 = rings[ri], rings[ri + 1]
        for k in range(4):
            kn = (k + 1) % 4
            try:
                f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
                f.smooth = True
            except ValueError:
                pass
    # Root and tip end caps
    try:
        bm.faces.new(list(reversed(rings[0])))
    except ValueError:
        pass
    try:
        bm.faces.new(rings[-1])
    except ValueError:
        pass


def _fluted_cloth_core(
    name: str,
    cx: float,
    cz: float,
    y0: float,
    y1: float,
    r_core: float,
    mat,
    phase_idx: int,
    segs: int = 28,
    rings_n: int = 18,
    dome_top: bool = True,
):
    """Organically fluted soft-cloth inner volume drum with rounded top dome cap.

    Prevents bald stick-spindle gaps inside radial wash brushes while keeping a
    lush, soft silhouette under the cascading layered cloth ribbons.
    """
    import bmesh

    bm = bmesh.new()
    rings = []
    h = y1 - y0
    for ri in range(rings_n + 1):
        u = ri / rings_n
        py = y0 + h * u
        # Barrel fullness + soft inward crown taper near top/bottom
        env = 0.86 + 0.16 * math.sin(math.pi * u)
        if u > 0.88:
            env *= 1.0 - 0.30 * ((u - 0.88) / 0.12) ** 1.6
        ring = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            flute = 1.0 + 0.085 * math.sin(a * 7.0 + u * 5.2 + phase_idx * 1.7) + 0.045 * math.cos(a * 11.0 - u * 3.8)
            r = r_core * env * flute
            ring.append(bm.verts.new(mc.g2b(cx + math.cos(a) * r, py, cz + math.sin(a) * r)))
        rings.append(ring)

    # Rounded plush dome cap over the top hub
    if dome_top:
        for di, (dy, dr) in enumerate(((0.045, 0.72), (0.095, 0.44), (0.132, 0.14))):
            ring = []
            for s in range(segs):
                a = 2.0 * math.pi * s / segs
                flute = 1.0 + 0.04 * math.sin(a * 6.0 + di)
                r = r_core * dr * flute
                ring.append(bm.verts.new(mc.g2b(cx + math.cos(a) * r, y1 + dy, cz + math.sin(a) * r)))
            rings.append(ring)

    for ri in range(len(rings) - 1):
        r0, r1 = rings[ri], rings[ri + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.smooth = True
    try:
        bm.faces.new(list(reversed(rings[0])))
    except ValueError:
        pass
    try:
        bm.faces.new(rings[-1])
    except ValueError:
        pass
    return mc._create_bmesh_object(name, bm, mat=mat, smooth=True, recalc_normals=True)


def _radial_cloth_brush(
    name: str,
    cx: float,
    cz: float,
    y0: float,
    y1: float,
    radius: float,
    p: dict[str, Any],
    phase_idx: int,
    spin_dir: float,
    rng: random.Random,
    tiers: int = 32,
    petals: int = 22,
    dome_top: bool = True,
) -> list[Any]:
    """High-poly plush shaggy commercial soft-cloth car-wash wrap brush.

    Matches real commercial NeoGlide / microfiber tunnel wrap curtains
    (`01_Auto_wash_interior.jpg`): an organically fluted dark wet cloth inner
    core wrapped in 32 dense tiers x 22 shaggy radially-cascading soft cloth
    flaps (`Fabric030` 4K CC0) draping downward with natural organic curl &
    varied reach — zero spiky needles and zero stiff basket-weave diagonal bands.
    """
    import bmesh

    out: list[Any] = []
    ss = p["brushed_stainless"]
    ch = p["chrome"]
    ec = p["enamel_charcoal"]
    cb_dry = p["cloth_blue"]
    cy_dry = p["cloth_yellow"]
    cb_wet = p.get("cloth_blue_wet", cb_dry)
    cy_wet = p.get("cloth_yellow_wet", cy_dry)

    # Central stainless spindle + bolted stainless mounting flanges at top/bottom.
    out.append(_cyl(f"{name}-shaft", cx, y0 - 0.07, cz, 0.048, (y1 - y0) + 0.30, ss, segs=18))
    out.append(_cyl(f"{name}-hub", cx, y0, cz, 0.095, y1 - y0, ec, segs=16))
    for fi, fy in enumerate((y0 - 0.022, y1 - 0.012)):
        out.append(_cyl(f"{name}-flange-{fi}", cx, fy, cz, 0.135, 0.030, ss, segs=20))
        bolt_y = fy - 0.010 if fi == 0 else fy + 0.028
        for bi in range(8):
            ba = 2.0 * math.pi * bi / 8.0
            out.append(_hex_bolt(
                f"{name}-fbolt-{fi}-{bi}",
                cx + math.cos(ba) * 0.112,
                bolt_y,
                cz + math.sin(ba) * 0.112,
                0.008,
                0.012,
                ch,
            ))

    # Organically fluted plush cobalt inner cloth volume drum + domed crown cap (`r_core = 0.62 * radius`)
    # so zero dark bald gaps ever appear between the cascading soft-cloth drapes!
    r_core = max(0.18, radius * 0.62)
    out.append(_fluted_cloth_core(
        f"{name}-core", cx, cz, y0 + 0.02, y1 - 0.02, r_core, cb_wet, phase_idx,
        segs=28, rings_n=18, dome_top=dome_top,
    ))

    # Dense lush shaggy soft-cloth flaps (36 tiers x 24 overlapping downward-draped strips).
    bms = {
        "blue_dry": bmesh.new(),
        "blue_wet": bmesh.new(),
        "yellow_dry": bmesh.new(),
        "yellow_wet": bmesh.new(),
    }

    tier_h = (y1 - y0) / tiers
    r_root = r_core * 0.84
    base_len = radius - r_root
    half_thick = 0.0018

    for ti in range(tiers):
        ty = y0 + (ti + 0.55) * tier_h
        u = (ti + 0.5) / tiers
        taper = 0.88 + 0.16 * math.sin(math.pi * u)
        if u > 0.90:
            taper *= 0.85
        band_col = "blue" if ((ti // 3) + phase_idx) % 2 == 0 else "yellow"
        bottom_wet = ti < max(4, tiers // 6)
        base_yaw_deg = ti * 137.508 + phase_idx * 23.0

        for pi in range(petals):
            ang0 = math.radians(base_yaw_deg + pi * (360.0 / petals) + rng.uniform(-6.5, 6.5))
            len_mul = rng.uniform(0.92, 1.12) if pi % 2 == 0 else rng.uniform(0.76, 0.94)
            plen = base_len * taper * len_mul
            sweep_rad = math.radians(rng.uniform(5.0, 12.0)) * spin_dir
            # Deeper downward wet drapery (`0.20..0.32 m`) so adjacent tiers shingle smoothly like wet terrycloth!
            droop = rng.uniform(0.20, 0.32) * (0.78 + 0.35 * (plen / max(0.08, base_len)))
            if y1 - y0 < 1.1:
                droop *= 0.52
            twist_max = math.radians(rng.uniform(-16.0, 16.0))
            h_root = rng.uniform(0.032, 0.044)
            y_jit = rng.uniform(-0.012, 0.012)
            curl_dir = rng.uniform(-0.020, 0.020)

            ts = (0.0, 0.22, 0.46, 0.70, 0.90, 1.0)
            pts_eval = []
            for t in ts:
                # Emerge smoothly out from fluted core then hang steeply down like heavy wet cloth drapery
                r_curve = math.sin(t * math.pi * 0.50) ** 0.75
                r_t = r_root + plen * r_curve
                ang_t = ang0 + sweep_rad * (t ** 1.45) + curl_dir * (t ** 2.2)
                px = cx + math.cos(ang_t) * r_t
                pz = cz + math.sin(ang_t) * r_t
                py = ty + y_jit - droop * (t ** 1.60)

                rx_n, rz_n = math.cos(ang_t), math.sin(ang_t)
                tx0, tz0 = -rz_n, rx_n
                tw = twist_max * (t ** 1.15)
                ct, st = math.cos(tw), math.sin(tw)
                ux, uy, uz = tx0 * ct, st * 0.35, tz0 * ct
                nx, ny, nz = rx_n * ct - tx0 * st * 0.28, 0.22 * (1.0 - t), rz_n * ct - tz0 * st * 0.28
                n_len = max(1e-5, math.sqrt(nx * nx + ny * ny + nz * nz))
                nx, ny, nz = nx / n_len, ny / n_len, nz / n_len
                width_env = 0.96 + 0.08 * math.sin(t * math.pi) - 0.24 * (t ** 3.0)
                hw = h_root * width_env
                ht = half_thick * (1.0 - 0.20 * t)
                pts_eval.append(((px, py, pz), (ux, uy, uz), (nx, ny, nz), hw, ht))

            key = f"{band_col}_wet" if bottom_wet else f"{band_col}_dry"
            _append_ribbon_to_bm(bms[key], pts_eval)

    mat_map = {
        "blue_dry": cb_dry,
        "blue_wet": cb_wet,
        "yellow_dry": cy_dry,
        "yellow_wet": cy_wet,
    }
    for key, bm in bms.items():
        if len(bm.faces) > 0:
            out.append(mc._create_bmesh_object(f"{name}-{key}", bm, mat=mat_map[key], smooth=True, recalc_normals=True))
        else:
            bm.free()

    return [o for o in out if o is not None]


def _wheel_scrub_brush(
    name: str,
    wx: float,
    wall_z: float,
    sgn: float,
    p: dict[str, Any],
    phase_idx: int,
    rng: random.Random,
) -> list[Any]:
    """Dedicated low-profile commercial rocker-panel & wheel-scrub brush unit."""
    out: list[Any] = []
    ss = p["brushed_stainless"]
    dp = p["diamond_plate"]
    ey = p["enamel_yellow"]
    ch = p["chrome"]
    rb = p["molded_rubber"]

    # Bolted stainless floor pivot stanchion near the tunnel wall (`+0.18 m` from wall)
    post_z = wall_z + sgn * 0.18
    brush_z = wall_z + sgn * 0.45
    out.append(_box(f"{name}-base", wx - 0.14, 0.0, post_z - 0.11, wx + 0.14, 0.024, post_z + 0.11, dp, bevel=0.004))
    out.append(_cyl(f"{name}-post", wx, 0.024, post_z, 0.042, 1.18, ss, segs=16))
    # Contoured yellow articulated cantilever pivot arm + pneumatic tensioner cylinder
    arm_z0, arm_z1 = (post_z, brush_z) if post_z < brush_z else (brush_z, post_z)
    out.append(_box(f"{name}-arm", wx - 0.055, 1.08, arm_z0 - 0.03, wx + 0.055, 1.17, arm_z1 + 0.03, ey, bevel=0.008))
    out.append(_cyl(f"{name}-piv", wx, 1.04, post_z, 0.022, 0.17, ch, segs=12))
    out.append(gc.add_hose(
        f"{name}-hose",
        [(wx + 0.06, 1.24, brush_z), (wx + 0.18, 1.38, post_z + sgn * 0.08), (wx + 0.14, 1.48, wall_z + sgn * 0.05)],
        radius=0.013, mat=rb, segments=8, steps=6,
    ))
    # Finned vertical hydraulic drive motor atop the low wheel-scrub spindle
    out += _finned_motor(f"{name}-motor", wx, 1.14, brush_z, 0.088, 0.30, p, axis="Y")
    # Compact dense wide-ribbon wheel/rocker scrub brush (`Y = 0.22..1.04 m`, `r = 0.31 m`)
    out += _radial_cloth_brush(
        f"{name}-drum", wx, brush_z, 0.22, 1.04, 0.31, p, phase_idx + 1, sgn, rng,
        tiers=11, petals=14, dome_top=False,
    )
    return [o for o in out if o is not None]


def _miter_curtain(name: str, mx: float, pz0: float, pz1: float, p: dict[str, Any], rng: random.Random) -> list[Any]:
    """Articulated oscillating stainless rocker truss + lush square-cut commercial mitter curtain."""
    import bmesh

    out: list[Any] = []
    ss = p["brushed_stainless"]
    ch = p["chrome"]
    ec = p["enamel_charcoal"]
    br = p["brass"]
    cb_dry = p["cloth_blue"]
    cy_dry = p["cloth_yellow"]
    cb_wet = p.get("cloth_blue_wet", cb_dry)
    cy_wet = p.get("cloth_yellow_wet", cy_dry)

    # Heavy bolted overhead stainless bridge frame + side carrier beams (cleanly below 3.52 m ceiling).
    out.append(_box(f"{name}-frame-s", mx - 0.56, 3.28, pz0 - 0.06, mx - 0.44, 3.43, pz1 + 0.06, ss, bevel=0.008))
    out.append(_box(f"{name}-frame-n", mx + 0.44, 3.28, pz0 - 0.06, mx + 0.56, 3.43, pz1 + 0.06, ss, bevel=0.008))
    out.append(_box(f"{name}-side-w", mx - 0.56, 3.26, pz0 - 0.06, mx + 0.56, 3.43, pz0 + 0.06, ss, bevel=0.008))
    out.append(_box(f"{name}-side-e", mx - 0.56, 3.26, pz1 - 0.06, mx + 0.56, 3.43, pz1 + 0.06, ss, bevel=0.008))

    # Eccentric oscillating gearmotor + machined crank disc + articulated stainless connecting rod & rocker arms
    out += _finned_motor(f"{name}-motor", mx - 0.34, 3.31, pz0 - 0.28, 0.084, 0.24, p, axis="Z")
    out.append(_cyl(f"{name}-crank-disc", mx - 0.34, 3.31, pz0 - 0.03, 0.080, 0.024, ss, segs=20, axis="Z"))
    out.append(_cyl(f"{name}-crank-pin", mx - 0.29, 3.34, pz0 - 0.01, 0.016, 0.052, ch, segs=12, axis="Z"))
    out.append(mc.add_tube_path(
        f"{name}-conrod",
        [(mx - 0.29, 3.34, pz0 + 0.03), (mx + 0.14, 3.30, pz0 + 0.03)],
        radius=0.015, segments=10, mat=ch,
    ))

    # Integrated overhead wetting spray pipe + brass wetting nozzles saturating the mitter strips
    out.append(_cyl(f"{name}-wetbar", mx - 0.48, 3.21, pz0 + 0.08, 0.016, (pz1 - pz0) - 0.16, ch, segs=12, axis="Z"))
    for wi in range(7):
        wz = pz0 + 0.28 + wi * (pz1 - pz0 - 0.56) / 6.0
        out.append(_cyl(f"{name}-wetnoz-{wi}", mx - 0.48, 3.17, wz, 0.009, 0.035, br, segs=8))

    # Pivoting stainless rocker hangers along west & east edges supporting 6 transverse hanger bars
    row_xs = (mx - 0.40, mx - 0.24, mx - 0.08, mx + 0.08, mx + 0.24, mx + 0.40)
    for side, sz in (("w", pz0 + 0.08), ("e", pz1 - 0.08)):
        out.append(_box(f"{name}-rocker-rail-{side}", mx - 0.46, 3.25, sz - 0.018, mx + 0.46, 3.31, sz + 0.018, ss, bevel=0.004))
        for pi, px in enumerate((mx - 0.28, mx + 0.28)):
            out.append(_box(f"{name}-pivot-link-{side}-{pi}", px - 0.020, 3.24, sz - 0.032, px + 0.020, 3.44, sz + 0.032, ec, bevel=0.004))
            out.append(_cyl(f"{name}-pivot-pin-{side}-{pi}", px, 3.39, sz - 0.042, 0.014, 0.084, ch, segs=10, axis="Z"))

    # 6 dense staggered rows x 24 wide SQUARE-CUT heavy wet microfiber hanging strips!
    # Arched car-silhouette drop (`Y = 2.08..2.22 m` over center lane, `1.70..1.90 m` at edges)
    # so the mitter curtain reads as real lush commercial drapery while keeping a dramatic
    # clean sightline down the wet tunnel to the sunlit north exit portal.
    bms = {
        "blue_dry": bmesh.new(),
        "blue_wet": bmesh.new(),
        "yellow_dry": bmesh.new(),
        "yellow_wet": bmesh.new(),
    }
    n_strips = 24
    for row_i, rx in enumerate(row_xs):
        out.append(_cyl(f"{name}-bar-{row_i}", rx, 3.27, pz0 + 0.06, 0.016, (pz1 - pz0) - 0.12, ss, segs=12, axis="Z"))
        z_shift = 0.038 if row_i % 2 == 1 else -0.038
        for si in range(n_strips):
            u_z = si / max(1, n_strips - 1)
            sz = pz0 + 0.12 + u_z * (pz1 - pz0 - 0.24) + z_shift * (0.5 if 0 < si < n_strips - 1 else 0.0)
            col_key = "blue" if (si + row_i) % 2 == 0 else "yellow"
            # Natural arched car-roof contour (`1.80 m` flanking shoulders, `2.24 m` arched center)
            # with organic fluttery S-fold twist & continuous single-material wet drape (zero harsh
            # horizontal two-tone polygon seam — continuous wet gradient runs in `cc0.wgsl`!).
            center_arch = math.sin(math.pi * u_z) ** 0.85
            bot_y = 1.80 + 0.44 * center_arch + 0.032 * math.sin(u_z * math.tau * 3.0 + row_i * 0.9) + rng.uniform(-0.045, 0.045)
            top_y = 3.265
            wave_amp_x = rng.uniform(0.045, 0.095) * (1.0 if (si + row_i) % 2 == 0 else -1.0)
            wave_phase = si * 0.62 + row_i * 1.12
            strip_hw = rng.uniform(0.056, 0.070)
            ht = 0.0020

            ts = (0.0, 0.18, 0.38, 0.58, 0.78, 0.92, 1.0)
            stations = []
            for t in ts:
                py = top_y + (bot_y - top_y) * t
                px = rx + wave_amp_x * math.sin(t * math.pi * 1.55 + wave_phase * 0.30) * (t ** 0.90)
                pz = sz + 0.034 * math.cos(t * math.pi * 1.25 + wave_phase) * (t ** 1.15)
                tw = 0.34 * math.sin(t * math.pi * 1.2 + wave_phase)
                ct, st = math.cos(tw), math.sin(tw)
                u_vec = (st, 0.0, ct)
                t_vec = (ct, 0.0, -st)
                hem_taper = 1.0 - 0.10 * (max(0.0, t - 0.85) / 0.15) ** 1.5
                hw = strip_hw * hem_taper
                stations.append(((px, py, pz), u_vec, t_vec, hw, ht))

            # Full-length continuous cloth strip — smooth gravity-soak darkening runs in
            # `cc0.wgsl` `CC0_L_FABRIC030` with zero horizontal two-tone polygon seam!
            _append_ribbon_to_bm(bms[f"{col_key}_dry"], stations)

    mat_map = {"blue_dry": cb_dry, "blue_wet": cb_wet, "yellow_dry": cy_dry, "yellow_wet": cy_wet}
    for key, bm in bms.items():
        if len(bm.faces) > 0:
            out.append(mc._create_bmesh_object(f"{name}-cloth-{key}", bm, mat=mat_map[key], smooth=True, recalc_normals=True))
        else:
            bm.free()

    return [o for o in out if o is not None]


def _turbine_dryer(name: str, cx: float, cy: float, cz: float, p: dict[str, Any]) -> list[Any]:
    """Sculpted centrifugal spiral-scroll air dryer with visible impeller blades,
    wire-mesh intake guard, flexible ribbed rubber bellows & air-knife nozzle.
    """
    out: list[Any] = []
    ss = p["brushed_stainless"]
    ch = p["chrome"]
    ey = p["enamel_yellow"]
    ec = p["enamel_charcoal"]
    rb = p["molded_rubber"]

    # Smooth 32-segment logarithmic spiral fiberglass scroll volute shell (extruded along Z).
    pts_xy: list[tuple[float, float]] = []
    steps = 30
    for i in range(steps):
        frac = i / (steps - 1)
        ang = math.radians(-88.0 + 312.0 * frac)
        rad = 0.155 + 0.115 * (frac ** 0.92)
        pts_xy.append((math.cos(ang) * rad, math.sin(ang) * rad))
    pts_xy.append((-0.185, -0.245))
    pts_xy.append((0.065, -0.245))
    volute = mc.add_extruded_poly(f"{name}-volute", pts_xy, "XY", -0.175, 0.175, mat=ey, bevel=0.018, bevel_segments=3, smooth=True)
    if volute is not None:
        out.append(gc.place(volute, (cx, cy, cz)))
    # Molded central fiberglass flange rib seam around the scroll housing
    rib_xy = [(x * 1.035, y * 1.035) for x, y in pts_xy]
    rib = mc.add_extruded_poly(f"{name}-volute-seam", rib_xy, "XY", -0.016, 0.016, mat=ey, bevel=0.004, smooth=True)
    if rib is not None:
        out.append(gc.place(rib, (cx, cy, cz)))

    # Bolted brushed-stainless side flange plates with perimeter hex bolt ring on both faces.
    out.append(_cyl(f"{name}-flange-w", cx, cy, cz - 0.200, 0.205, 0.026, ss, segs=28, axis="Z"))
    out.append(_cyl(f"{name}-flange-e", cx, cy, cz + 0.174, 0.205, 0.026, ss, segs=28, axis="Z"))
    for bi in range(8):
        ba = 2.0 * math.pi * bi / 8.0
        bx, by = cx + math.cos(ba) * 0.182, cy + math.sin(ba) * 0.182
        out.append(_hex_bolt(f"{name}-fbolt-w-{bi}", bx, by, cz - 0.210, 0.008, 0.012, ch, axis="Z"))

    # West intake: deep dark impeller shroud + real 10-blade centrifugal impeller + hub nosecone.
    out.append(_cyl(f"{name}-intake-cav", cx, cy, cz - 0.214, 0.156, 0.032, ec, segs=28, axis="Z"))
    out.append(_cyl(f"{name}-imp-hub", cx, cy, cz - 0.208, 0.044, 0.022, ss, segs=18, axis="Z", r_top=0.022))
    for bi in range(10):
        ba = bi * 36.0
        blade = _box(f"{name}-imp-blade-{bi}", 0.036, -0.012, -0.004, 0.142, 0.012, 0.004, p["steel_light"], bevel=0.002)
        if blade is not None:
            out.append(gc.place(blade, (cx, cy, cz - 0.200), pitch_deg=26.0, roll_deg=ba))

    # Fine circular wire-mesh intake safety guard (5 concentric rings + 8 radial wire struts).
    for gr in (0.034, 0.064, 0.094, 0.124, 0.152):
        out.append(gc.add_annulus(
            f"{name}-grille-r-{gr:.3f}", cx, cy, cz - 0.220,
            gr - 0.0045, gr + 0.0045, normal=(0.0, 0.0, -1.0), segments=28, mat=ss,
        ))
    for si in range(8):
        spoke = _box(f"{name}-grille-s-{si}", -0.156, -0.004, -0.004, 0.156, 0.004, 0.004, ss)
        if spoke is not None:
            out.append(gc.place(spoke, (cx, cy, cz - 0.221), roll_deg=si * 22.5))

    # East face: finned coaxial electric blower motor + armored electrical conduit whip.
    out += _finned_motor(f"{name}-motor", cx, cy, cz + 0.20, 0.112, 0.25, p, axis="Z")
    out.append(gc.add_hose(
        f"{name}-whip",
        [(cx, cy + 0.19, cz + 0.30), (cx - 0.14, cy + 0.29, cz + 0.32), (cx - 0.26, cy + 0.24, cz + 0.16)],
        radius=0.012, mat=rb, segments=8, steps=6,
    ))

    # Smooth sculpted cylindrical-to-oval aerodynamic fiberglass/stainless air-knife chute!
    # Replaces stacked rectangular black boxes with a smooth 20-segment lofted oval-to-duckbill diffuser chute.
    import bmesh

    def _loft_oval_chute(
        chute_name: str,
        rings_spec: list[tuple[float, float, float, float, float]],
        mat,
        segs: int = 20,
        cap_bottom: bool = False,
    ):
        """Loft a smooth closed-ring oval duct `(dx_center, dy_offset, half_x, half_z, sq_exp)`."""
        bm = bmesh.new()
        rings = []
        for dx_c, dy_c, hx, hz, exp_s in rings_spec:
            ring = []
            for s in range(segs):
                a = 2.0 * math.pi * s / segs
                ca, sa = math.cos(a), math.sin(a)
                # Superellipse smooth rounded-oval cross-section (`exp_s ~ 0.85` = sleek oval/squircle)
                sx = math.copysign(abs(ca) ** exp_s, ca) * hx
                sz = math.copysign(abs(sa) ** exp_s, sa) * hz
                ring.append(bm.verts.new(mc.g2b(cx + dx_c + sx, cy + dy_c, cz + sz)))
            rings.append(ring)
        for ri in range(len(rings) - 1):
            r0, r1 = rings[ri], rings[ri + 1]
            for s in range(segs):
                sn = (s + 1) % segs
                f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
                f.smooth = True
        try:
            bm.faces.new(rings[0])
        except ValueError:
            pass
        if cap_bottom:
            try:
                bm.faces.new(list(reversed(rings[-1])))
            except ValueError:
                pass
        return mc._create_bmesh_object(chute_name, bm, mat=mat, smooth=True, recalc_normals=True)

    # Bolted stainless discharge transition collar directly beneath the yellow fiberglass volute
    out.append(_loft_oval_chute(
        f"{name}-collar",
        [
            (-0.060, -0.236, 0.132, 0.172, 0.80),
            (-0.064, -0.260, 0.136, 0.176, 0.82),
        ],
        ss,
        segs=20,
        cap_bottom=True,
    ))
    # Smooth sculpted rounded-oval flexible black rubber coupling sleeve (3 gentle soft ribs, ZERO boxy steps!)
    out.append(_loft_oval_chute(
        f"{name}-bellows",
        [
            (-0.064, -0.258, 0.126, 0.168, 0.85),
            (-0.068, -0.274, 0.134, 0.176, 0.88),
            (-0.072, -0.290, 0.122, 0.166, 0.88),
            (-0.078, -0.306, 0.132, 0.178, 0.88),
            (-0.084, -0.322, 0.122, 0.172, 0.86),
        ],
        rb,
        segs=22,
        cap_bottom=True,
    ))
    # Sleek tapered brushed-stainless aerodynamic duckbill air-knife chute curving smoothly into approaching cars (-X)!
    out.append(_loft_oval_chute(
        f"{name}-airknife",
        [
            (-0.084, -0.318, 0.126, 0.178, 0.84),
            (-0.102, -0.365, 0.108, 0.198, 0.78),
            (-0.124, -0.420, 0.086, 0.218, 0.72),
            (-0.144, -0.474, 0.064, 0.232, 0.66),
        ],
        ss,
        segs=24,
        cap_bottom=True,
    ))
    # Slim contoured protective black rubber bumper trim around the tapered air-knife lip (cleanly >= 2.75 m!)
    out.append(_loft_oval_chute(
        f"{name}-lip-trim",
        [
            (-0.143, -0.468, 0.069, 0.237, 0.66),
            (-0.148, -0.486, 0.067, 0.237, 0.66),
        ],
        rb,
        segs=24,
        cap_bottom=True,
    ))
    # Dark aerodynamic exit nozzle mouth + internal stainless airflow diffuser vane
    out.append(_box(f"{name}-nozzle-slot", cx - 0.194, cy - 0.490, cz - 0.205, cx - 0.102, cy - 0.478, cz + 0.205, ec))
    out.append(_box(f"{name}-nozzle-vane", cx - 0.154, cy - 0.486, cz - 0.196, cx - 0.142, cy - 0.462, cz + 0.196, ss))

    # Vibration-isolation spring mounting brackets up to the galvanized Unistrut frame.
    for dz in (-0.14, 0.14):
        out.append(_box(f"{name}-mount-b-{dz:+.2f}", cx - 0.14, cy + 0.18, cz + dz - 0.032, cx + 0.14, cy + 0.21, cz + dz + 0.032, ec, bevel=0.004))
        rod_h = max(0.12, 3.40 - (cy + 0.20))
        out.append(_cyl(f"{name}-mount-rod-{dz:+.2f}", cx, cy + 0.20, cz + dz, 0.012, rod_h, ch, segs=10))
        out.append(_coil_spring(f"{name}-mount-spr-{dz:+.2f}", (cx, cy + 0.205, cz + dz), (cx, cy + 0.295, cz + dz), 0.024, 0.005, 5, ey))

    return [o for o in out if o is not None]


def _side_turbine_dryer(
    name: str,
    cx: float,
    cy: float,
    wall_z: float,
    sgn: float,
    p: dict[str, Any],
) -> list[Any]:
    """Angled side-contour commercial turbo blower mounted on a swept stainless wall/floor gantry arm."""
    out: list[Any] = []
    ss = p["brushed_stainless"]
    ch = p["chrome"]
    ey = p["enamel_yellow"]
    ec = p["enamel_charcoal"]
    rb = p["molded_rubber"]
    dp = p["diamond_plate"]

    bz = wall_z + sgn * 0.52
    # Heavy bolted stainless wall stanchion (seated cleanly inside the interior tile strip!)
    wp_z0 = wall_z + sgn * 0.012
    wp_z1 = wall_z + sgn * 0.038
    wza, wzb = (wp_z0, wp_z1) if wp_z0 < wp_z1 else (wp_z1, wp_z0)
    out.append(_box(f"{name}-wplate", cx - 0.18, cy - 0.34, wza, cx + 0.18, cy + 0.34, wzb, dp, bevel=0.004))
    for dy_arm in (-0.22, 0.22):
        out.append(mc.add_tube_path(
            f"{name}-arm-{dy_arm:+.2f}",
            [
                (cx, cy + dy_arm, wall_z + sgn * 0.036),
                (cx, cy + dy_arm * 0.72, wall_z + sgn * 0.26),
                (cx, cy + dy_arm * 0.42, bz - sgn * 0.14),
            ],
            radius=0.024, segments=12, mat=ss,
        ))

    # Compact yellow spiral-scroll side volute (oriented vertically in X-Y with intake facing lane)
    pts_xy: list[tuple[float, float]] = []
    steps = 24
    for i in range(steps):
        frac = i / (steps - 1)
        ang = math.radians(-85.0 + 305.0 * frac)
        rad = 0.125 + 0.090 * (frac ** 0.92)
        pts_xy.append((math.cos(ang) * rad, math.sin(ang) * rad))
    vol = mc.add_extruded_poly(f"{name}-volute", pts_xy, "XY", -0.145, 0.145, mat=ey, bevel=0.014, bevel_segments=3, smooth=True)
    if vol is not None:
        out.append(gc.place(vol, (cx, cy, bz)))
    # Stainless circular flange, intake guard & finned drive motor (strictly inside tunnel cavity!)
    fl_z = bz - 0.165 if sgn > 0 else bz + 0.143
    in_z = bz + 0.145 if sgn > 0 else bz - 0.169
    mot_z = bz - 0.34 if sgn > 0 else bz + 0.14
    out.append(_cyl(f"{name}-flange", cx, cy, fl_z, 0.165, 0.022, ss, segs=24, axis="Z"))
    out.append(_cyl(f"{name}-intake", cx, cy, in_z, 0.128, 0.024, ec, segs=22, axis="Z"))
    out += _finned_motor(f"{name}-motor", cx, cy, mot_z, 0.088, 0.20, p, axis="Z")
    # Tapered brushed-stainless side-blast air-knife nozzle aimed inward & slightly downward toward car doors!
    noz_pts = [
        (cx - 0.04, cy - 0.16, bz),
        (cx - 0.09, cy - 0.26, bz + sgn * 0.15),
        (cx - 0.14, cy - 0.34, bz + sgn * 0.28),
    ]
    out.append(mc.add_tube_path(f"{name}-duct", noz_pts, radius=0.072, segments=16, mat=ss))
    # Contoured black rubber protective air-knife nozzle cuff at exit tip
    tip_p = noz_pts[-1]
    out.append(_box(
        f"{name}-lip",
        tip_p[0] - 0.048, tip_p[1] - 0.14, tip_p[2] - 0.042,
        tip_p[0] + 0.048, tip_p[1] + 0.14, tip_p[2] + 0.042,
        rb, bevel=0.010,
    ))
    out.append(_box(
        f"{name}-slot",
        tip_p[0] - 0.026, tip_p[1] - 0.115, tip_p[2] + sgn * 0.030 - 0.014,
        tip_p[0] + 0.026, tip_p[1] + 0.115, tip_p[2] + sgn * 0.030 + 0.014,
        ec,
    ))
    return [o for o in out if o is not None]


def build_carwash_machine(p: dict[str, Any]) -> list[Any]:
    """Complete industrial tunnel car-wash machinery inside `P.CARWASH_X` x `P.CARWASH_TUNNEL_Z`."""
    out: list[Any] = []
    rng = random.Random(7419)

    x0, x1 = P.CARWASH_X
    eq0, eq1 = P.CARWASH_EQUIP_Z
    tz0, tz1 = P.CARWASH_TUNNEL_Z
    pz0, pz1 = P.CARWASH_PORTAL_Z
    lane_z = P.CARWASH_LANE_Z
    ceil = P.CARWASH_CEIL_Y
    ss = p["brushed_stainless"]
    dp = p["diamond_plate"]
    ey = p["enamel_yellow"]
    eb = p["wash_blue"]
    er = p["enamel_red"]
    ec = p["enamel_charcoal"]
    rb = p["molded_rubber"]
    ch = p["chrome"]
    br = p["brass"]
    galv = p["steel_light"]

    # UV0 materials (with standalone fallbacks if invoked outside build_gas_station.py)
    uv_kiosk = p.get("uv_wash_kiosk") or mc.make_uv_material(
        "gas-uv-wash-kiosk", roughness=0.16, emissive=(1.0, 1.0, 1.0), emissive_strength=1.15
    )
    uv_signs = p.get("uv_wash_signs") or mc.make_uv_material("gas-uv-wash-signs", roughness=0.32)
    wet_dark = p.get("wet_concrete_dark", p["deck_wash"])
    mist_mat = p.get("glass_mist")

    # ------------------------------------------------------------ 1. WET DECK, FLOODED SUMP GRATE & CONVEYOR
    # Continuous `F_WET_SURFACE` wheel-track strips (never overlaid with non-wet UV decals so
    # tunnel puddle reflections & specular runway glide unbroken across the full lane!).
    for ti, zt in enumerate((lane_z - 0.80, lane_z + 0.80)):
        out.append(_box(f"cwm-wet-track-{ti}", x0 + 0.25, 0.0030, zt - 0.27, x1 - 0.25, 0.0046, zt + 0.27, wet_dark, bevel=0.001))

    # Deeper, wider 0.58 m flooded center industrial sump pit + dark wet steel curb angles & 3D bar grating!
    grate_m = p["cast_iron"]
    curb_m = p["steel_dark"]
    out.append(_box("cwm-drain-curb-w", x0 + 0.34, 0.003, lane_z - 0.33, x1 - 0.34, 0.014, lane_z - 0.275, curb_m, bevel=0.002))
    out.append(_box("cwm-drain-curb-e", x0 + 0.34, 0.003, lane_z + 0.275, x1 - 0.34, 0.014, lane_z + 0.33, curb_m, bevel=0.002))
    out.append(_box("cwm-drain-curb-s", x0 + 0.34, 0.003, lane_z - 0.33, x0 + 0.42, 0.014, lane_z + 0.33, curb_m, bevel=0.002))
    out.append(_box("cwm-drain-curb-n", x1 - 0.42, 0.003, lane_z - 0.33, x1 - 0.34, 0.014, lane_z + 0.33, curb_m, bevel=0.002))
    out.append(_box("cwm-drain-trough", x0 + 0.42, 0.002, lane_z - 0.275, x1 - 0.42, 0.0072, lane_z + 0.275, p["caulk_dark"]))
    # 9 fine heel-proof cast-iron longitudinal load bars over dark flooded sump trench
    for bi in range(9):
        dz_bar = -0.232 + bi * (0.464 / 8.0)
        out.append(_box(f"cwm-drain-long-{bi}", x0 + 0.42, 0.0072, lane_z + dz_bar - 0.011, x1 - 0.42, 0.0145, lane_z + dz_bar + 0.011, grate_m))
    # Crisp 0.42 m modular cross-bars with bolted stainless section splice clamps
    n_cross = int((x1 - x0 - 0.96) / 0.42)
    for ci in range(n_cross + 1):
        cx_b = x0 + 0.48 + ci * 0.42
        is_joint = (ci % 3 == 0)
        bar_w = 0.036 if is_joint else 0.016
        out.append(_box(f"cwm-drain-x-{ci}", cx_b - bar_w * 0.5, 0.0082, lane_z - 0.275, cx_b + bar_w * 0.5, 0.0148, lane_z + 0.275, grate_m))
        if is_joint:
            for sz_b in (-0.245, 0.245):
                out.append(_hex_bolt(f"cwm-drain-bolt-{ci}-{sz_b:+.2f}", cx_b, 0.0148, lane_z + sz_b, 0.007, 0.005, ss))

    # Heavy commercial driver-side (west) conveyor track: twin dark-wet steel C-channels,
    # recessed steel chain slot, bolted cast-iron hatches, and forked dual-roller push dollies!
    conv_z = lane_z - 1.12
    out.append(_box("cwm-conv-deck", x0 + 0.24, 0.003, conv_z - 0.22, x1 - 0.24, 0.016, conv_z + 0.22, curb_m, bevel=0.003))
    out.append(_box("cwm-conv-lip-w", x0 + 0.26, 0.015, conv_z - 0.22, x1 - 0.26, 0.032, conv_z - 0.165, grate_m, bevel=0.004))
    out.append(_box("cwm-conv-lip-e", x0 + 0.26, 0.015, conv_z + 0.165, x1 - 0.26, 0.032, conv_z + 0.22, grate_m, bevel=0.004))
    out.append(_box("cwm-conv-slot", x0 + 0.36, 0.012, conv_z - 0.042, x1 - 0.36, 0.0175, conv_z + 0.042, ec))
    # Bolted dark-steel conveyor tensioner & inspection trapdoors along track
    for hi in range(7):
        hx = x0 + 1.10 + hi * 3.10
        out.append(_box(f"cwm-conv-hatch-{hi}", hx - 0.26, 0.015, conv_z - 0.16, hx + 0.26, 0.020, conv_z - 0.055, grate_m, bevel=0.002))
    # Realistic forked cast-steel dual-roller tire push dollies riding in the driver-side slot
    for di in range(7):
        dx_dog = x0 + 1.65 + di * 2.85
        for s_ch, dz_c in (("w", -0.058), ("e", 0.058)):
            out.append(_box(f"cwm-dolly-chk-{di}-{s_ch}", dx_dog - 0.11, 0.017, conv_z + dz_c - 0.014, dx_dog + 0.11, 0.052, conv_z + dz_c + 0.014, grate_m, bevel=0.004))
        out.append(_cyl(f"cwm-dolly-r1-{di}", dx_dog - 0.055, 0.048, conv_z - 0.088, 0.024, 0.176, ch, segs=14, axis="Z"))
        out.append(_cyl(f"cwm-dolly-r2-{di}", dx_dog + 0.055, 0.048, conv_z - 0.088, 0.024, 0.176, dp, segs=14, axis="Z"))
        out.append(_box(f"cwm-dolly-lug-{di}", dx_dog - 0.032, 0.017, conv_z - 0.036, dx_dog + 0.032, 0.040, conv_z + 0.036, sy_mat := p["safety_yellow"], bevel=0.003))

    # Slim contoured industrial safety-yellow chamfered steel guide rails
    sy = p["safety_yellow"]
    for side, rz in (("w", lane_z - 1.58), ("e", lane_z + 1.58)):
        sgn = -1.0 if side == "w" else 1.0
        out.append(_box(f"cwm-curb-dp-{side}", x0 + 0.15, 0.0, rz - 0.105, x1 - 0.15, 0.038, rz + 0.105, curb_m, bevel=0.006))
        out.append(_box(f"cwm-curb-rail-{side}", x0 + 0.15, 0.038, rz - 0.056, x1 - 0.15, 0.086, rz + 0.056, sy, bevel=0.010, segs=2))
        inner_z = rz - sgn * 0.095
        out.append(_box(f"cwm-curb-rub-{side}", x0 + 0.18, 0.018, inner_z - 0.020, x1 - 0.18, 0.076, inner_z + 0.020, rb, bevel=0.006))
        # Swept curved safety-yellow/dark-steel wheel lead-in corral guide tubes at south entrance!
        flare_z = rz + sgn * 0.13
        out.append(mc.add_tube_path(
            f"cwm-flare-tube-{side}",
            [
                (x0 - 0.62, 0.052, flare_z),
                (x0 - 0.28, 0.052, rz + sgn * 0.045),
                (x0 + 0.22, 0.052, rz),
            ],
            radius=0.034, segments=14, mat=curb_m,
        ))
        out.append(_cyl(f"cwm-flare-post-{side}", x0 - 0.62, 0.0, flare_z, 0.038, 0.105, sy, segs=14))
        # Dark galvanized floor anchor brackets & chrome vertical wheel-guide rollers spaced along track
        rx = x0 + 1.35
        ri = 0
        while rx < x1 - 1.10:
            out.append(_box(f"cwm-roller-brkt-{side}-{ri}", rx - 0.065, 0.0, rz - sgn * 0.145, rx + 0.065, 0.052, rz - sgn * 0.065, curb_m, bevel=0.004))
            out.append(_cyl(f"cwm-roller-{side}-{ri}", rx, 0.016, rz - sgn * 0.118, 0.028, 0.058, ch, segs=14))
            rx += 2.15
            ri += 1

    # Stainless photoelectric vehicle-sensor bollards at tunnel entrance and exit (outside the clear lane).
    for tag, px in (("in", x0 + 0.72), ("out", x1 - 0.72)):
        for side, pz in (("w", tz0 + 0.34), ("e", tz1 - 0.34)):
            out.append(_box(f"cwm-eye-base-{tag}-{side}", px - 0.095, 0.0, pz - 0.095, px + 0.095, 0.022, pz + 0.095, dp, bevel=0.003))
            out.append(_cyl(f"cwm-eye-post-{tag}-{side}", px, 0.022, pz, 0.042, 0.94, ss, segs=16))
            out.append(_box(f"cwm-eye-head-{tag}-{side}", px - 0.056, 0.68, pz - 0.056, px + 0.056, 0.92, pz + 0.056, ec, bevel=0.006))
            lens_z = pz + (0.059 if side == "w" else -0.059)
            out.append(_cyl(f"cwm-eye-lens-{tag}-{side}", px, 0.80, lens_z, 0.022, 0.010, p["led_price"] if tag == "in" else p["led_open"], segs=12, axis="Z"))

    # ------------------------------------------------------------ 2. TUNNEL WALL UTILITIES (CONDUIT, J-BOXES, E-STOP)
    # Overhead stainless utility cable-tray & dual pressurized stainless/chrome supply pipes
    out.append(_box("cwm-tray-w", x0 + 0.45, ceil - 0.22, tz0 + 0.06, x1 - 0.45, ceil - 0.11, tz0 + 0.29, ss, bevel=0.005))
    out.append(_cyl("cwm-supply-pipe-a", x0 + 0.45, ceil - 0.26, tz0 + 0.18, 0.028, (x1 - x0) - 0.90, ch, segs=14, axis="X"))
    out.append(_cyl("cwm-supply-pipe-b", x0 + 0.45, ceil - 0.26, tz0 + 0.26, 0.020, (x1 - x0) - 0.90, ss, segs=12, axis="X"))
    # Twin rigid galvanized electrical conduit runs along BOTH tunnel walls + stainless wall clamps
    for side, cz_w, sgn in (("w", tz0 + 0.055, 1.0), ("e", tz1 - 0.055, -1.0)):
        for ci, cy_c in enumerate((2.58, 2.74)):
            out.append(_cyl(f"cwm-conduit-{side}-{ci}", x0 + 0.48, cy_c, cz_w, 0.015, (x1 - x0) - 0.96, galv, segs=10, axis="X"))
            for si in range(11):
                sx = x0 + 1.20 + si * 1.90
                out.append(_box(f"cwm-cclamp-{side}-{ci}-{si}", sx - 0.016, cy_c - 0.024, cz_w - 0.022, sx + 0.016, cy_c + 0.024, cz_w + 0.022, ss))
        # Cast-aluminum waterproof NEMA 4X junction boxes at key equipment stations
        for ji, jx in enumerate((20.4, 26.0, 31.6, 35.8)):
            z_a = tz0 + 0.03 if side == "w" else tz1 - 0.13
            z_b = z_a + 0.10
            out.append(_box(f"cwm-jbox-{side}-{ji}", jx - 0.10, 2.48, z_a, jx + 0.10, 2.82, z_b, galv, bevel=0.008))
            out.append(_box(f"cwm-jbox-gask-{side}-{ji}", jx - 0.09, 2.50, z_a + (0.094 if side == "w" else -0.004), jx + 0.09, 2.80, z_a + (0.106 if side == "w" else 0.006), ec))
            out.append(_cyl(f"cwm-jgland-{side}-{ji}", jx, 2.42, (z_a + z_b) * 0.5, 0.014, 0.065, br, segs=8))

    # Red Emergency-Stop pull cord strung along the east tunnel wall + red NEMA pull station & UV0 OSHA sign
    out.append(_cyl("cwm-estop-cord", x0 + 1.00, 1.48, tz1 - 0.085, 0.007, (x1 - x0) - 2.00, er, segs=8, axis="X"))
    for ei in range(9):
        ex = x0 + 1.40 + ei * 2.35
        out.append(_cyl(f"cwm-estop-eye-{ei}", ex, 1.48, tz1 - 0.092, 0.008, 0.065, ss, segs=8, axis="Z"))
    # Red NEMA E-stop pull-switch station near entrance east wall + UV0 sign facing tunnel (-Z)
    esx = x0 + 1.05
    out.append(_box("cwm-estop-box", esx - 0.09, 1.38, tz1 - 0.14, esx + 0.09, 1.62, tz1 - 0.03, er, bevel=0.008))
    out.append(_cyl("cwm-estop-btn", esx, 1.50, tz1 - 0.175, 0.032, 0.036, er, segs=16, axis="Z"))
    out.append(_box("cwm-estop-sign-bg", esx - 0.15, 1.72, tz1 - 0.048, esx + 0.15, 2.04, tz1 - 0.030, ss, bevel=0.003))
    out.append(gc.add_uv_panel(
        "cwm-estop-sign-uv", (esx, 1.88, tz1 - 0.050), (0.0, 0.0, -1.0),
        0.28, 0.30, mat=uv_signs, uv_rect=TC.UV_ESTOP_SIGN,
    ))

    # ------------------------------------------------------------ 3. THREE CURVED TWIN-TUBE STAINLESS SPRAY ARCHES
    arch_uvs = (TC.UV_STAGE_PRESOAK, TC.UV_STAGE_TRIPLEFOAM, TC.UV_STAGE_SPOTFREE)
    arch_leds = (
        p["led_wash"],
        p.get("led_arch_foam", p["led_wash"]),
        p.get("led_arch_rinse", p["led_open"]),
    )
    arch_zw = tz0 + 0.165
    arch_ze = tz1 - 0.165
    haunch_r = 0.56
    arch_top_y = 3.36
    haunch_y0 = arch_top_y - haunch_r

    def _curved_arch_pts(x_coord: float, inset: float = 0.0) -> list[tuple[float, float, float]]:
        zw = arch_zw + inset
        ze = arch_ze - inset
        r = max(0.24, haunch_r - inset)
        top_y = arch_top_y - inset
        y_knee = top_y - r
        pts = [(x_coord, 0.026 if inset == 0.0 else 0.42, zw), (x_coord, y_knee, zw)]
        # Smooth 8-segment west haunch curve
        for k in range(1, 8):
            a = math.pi - (math.pi * 0.5) * (k / 8.0)
            pts.append((x_coord, y_knee + r * math.sin(a), zw + r + r * math.cos(a)))
        pts.append((x_coord, top_y, zw + r))
        pts.append((x_coord, top_y, ze - r))
        # Smooth 8-segment east haunch curve
        for k in range(1, 8):
            a = (math.pi * 0.5) * (1.0 - k / 8.0)
            pts.append((x_coord, y_knee + r * math.sin(a), ze - r + r * math.cos(a)))
        pts.append((x_coord, y_knee, ze))
        pts.append((x_coord, 0.026 if inset == 0.0 else 0.42, ze))
        return pts

    for ai, ax in enumerate(P.CARWASH_ARCH_XS):
        # Bolted diamond-plate floor baseplates with 4 hex anchor bolts each (inset cleanly clear of sanitary wall cove!)
        for side, lz in (("w", arch_zw), ("e", arch_ze)):
            out.append(_box(f"cwm-arch-base-{ai}-{side}", ax - 0.20, 0.0, lz - 0.11, ax + 0.20, 0.026, lz + 0.11, dp, bevel=0.004))
            for bx in (-0.14, 0.14):
                for bz in (-0.075, 0.075):
                    out.append(_hex_bolt(f"cwm-arch-bolt-{ai}-{side}-{bx:+.2f}-{bz:+.2f}", ax + bx, 0.026, lz + bz, 0.012, 0.018, ch))

        # Swept curved twin-tube brushed-stainless portal arch (`72 mm` OD tubular truss frame!)
        for ti_tube, dx_t in enumerate((-0.095, 0.095)):
            out.append(mc.add_tube_path(
                f"cwm-arch-tube-{ai}-{ti_tube}",
                _curved_arch_pts(ax + dx_t, inset=0.0),
                radius=0.036, segments=16, mat=ss,
            ))

        # Welded stainless horizontal ladder cross-rungs linking the front & rear arch tubes
        for ri_y in range(6):
            ry = 0.46 + ri_y * 0.44
            for side, lz in (("w", arch_zw), ("e", arch_ze)):
                out.append(_cyl(f"cwm-arch-rung-{ai}-{side}-{ri_y}", ax - 0.095, ry, lz, 0.015, 0.19, ss, segs=10, axis="X"))
        for ri_z in range(7):
            rz_r = (arch_zw + haunch_r) + ri_z * ((arch_ze - haunch_r) - (arch_zw + haunch_r)) / 6.0
            out.append(_cyl(f"cwm-arch-crung-{ai}-{ri_z}", ax - 0.095, arch_top_y, rz_r, 0.015, 0.19, ss, segs=10, axis="X"))
        # Angled haunch cross-rungs through the curved upper corners
        for side, sgn_h, hz_c in (("w", -1.0, arch_zw + haunch_r), ("e", 1.0, arch_ze - haunch_r)):
            for ang_d in (28.0, 58.0):
                ar = math.radians(ang_d)
                ry = haunch_y0 + haunch_r * math.sin(ar)
                rz_h = hz_c + sgn_h * haunch_r * math.cos(ar)
                out.append(_cyl(f"cwm-arch-hrung-{ai}-{side}-{int(ang_d)}", ax - 0.095, ry, rz_h, 0.015, 0.19, ss, segs=10, axis="X"))

        # Contoured anodized-charcoal upper shoulder shrouds with recessed IP67 frosted stage-colored LED bars!
        led_mat = arch_leds[ai]
        for side, lz, sgn_in in (("w", arch_zw, 1.0), ("e", arch_ze, -1.0)):
            sh_z0 = lz + sgn_in * 0.042
            sh_z1 = lz + sgn_in * 0.105
            za, zb = (sh_z0, sh_z1) if sh_z0 < sh_z1 else (sh_z1, sh_z0)
            out.append(_box(f"cwm-arch-shroud-{ai}-{side}", ax - 0.125, 1.72, za, ax + 0.125, 2.74, zb, ec, bevel=0.010))
            led_z0 = lz + sgn_in * 0.096
            led_z1 = lz + sgn_in * 0.116
            lza, lzb = (led_z0, led_z1) if led_z0 < led_z1 else (led_z1, led_z0)
            out.append(_box(f"cwm-led-{ai}-{side}", ax - 0.036, 1.80, lza, ax + 0.036, 2.66, lzb, led_mat, bevel=0.004))

        # Curved high-pressure chrome spray manifold nested cleanly inside the arch + angled brass V-jet nozzles
        out.append(mc.add_tube_path(
            f"cwm-boom-arch-{ai}",
            _curved_arch_pts(ax + 0.145, inset=0.115),
            radius=0.020, segments=12, mat=ch,
        ))
        for ni in range(11):
            nz = pz0 + 0.14 + ni * (pz1 - pz0 - 0.28) / 10.0
            noz_hex = _cyl(f"cwm-nozh-t-{ai}-{ni}", 0.0, -0.024, 0.0, 0.014, 0.026, br, segs=6, smooth=False)
            noz_tip = _cyl(f"cwm-nozt-t-{ai}-{ni}", 0.0, -0.064, 0.0, 0.008, 0.042, br, segs=10, r_top=0.013)
            for part in (noz_hex, noz_tip):
                if part is not None:
                    out.append(gc.place(part, (ax + 0.145, arch_top_y - 0.12, nz), roll_deg=-22.0))

        for side, nz_s, sgn in (("w", arch_zw + 0.115, 1.0), ("e", arch_ze - 0.115, -1.0)):
            for ny_i in range(7):
                ny = 0.56 + ny_i * 0.36
                nh = _cyl(f"cwm-nozh-s-{ai}-{side}-{ny_i}", 0.0, 0.0, 0.0, 0.013, 0.022, br, segs=6, axis="Z", smooth=False)
                nt = _cyl(f"cwm-nozt-s-{ai}-{side}-{ny_i}", 0.0, 0.0, 0.022, 0.011, 0.034, br, segs=10, axis="Z", r_top=0.007)
                yaw_noz = -24.0 if side == "w" else 156.0
                for part in (nh, nt):
                    if part is not None:
                        out.append(gc.place(part, (ax + 0.145, ny, nz_s + sgn * 0.014), yaw_deg=yaw_noz))

            # Dedicated low-level high-pressure side wheel-blaster spray manifold (hub/rocker height)
            out.append(_cyl(f"cwm-wheelboom-{ai}-{side}", ax - 0.145, 0.24, nz_s + sgn * 0.03, 0.018, 0.72, ch, segs=12))
            for wi_n in range(4):
                wy = 0.34 + wi_n * 0.18
                wnt = _cyl(f"cwm-wheelnoz-{ai}-{side}-{wi_n}", 0.0, 0.0, 0.016, 0.011, 0.030, br, segs=10, axis="Z", r_top=0.006)
                if wnt is not None:
                    out.append(gc.place(wnt, (ax - 0.145, wy, nz_s + sgn * 0.042), yaw_deg=-18.0 if side == "w" else 162.0))

        # High-pressure spray arch keeps crisp unobstructed sightlines down the curved stainless frames
        # (removed flat hard-edged mist quads that read as frosted plexiglass shields in Round 1).

        # Stainless chemical manifold block (eye-level west arch leg) + brass ball valves + UV0 gauge + braided hoses
        out.append(_box(f"cwm-manifold-{ai}", ax - 0.10, 1.12, arch_zw + 0.05, ax + 0.10, 1.56, arch_zw + 0.17, ss, bevel=0.008))
        out.append(_box(f"cwm-solenoid-{ai}", ax - 0.075, 1.16, arch_zw + 0.16, ax + 0.075, 1.40, arch_zw + 0.22, ec, bevel=0.005))
        for vi, (vy, vmat) in enumerate(((1.46, er), (1.26, ey))):
            out.append(_cyl(f"cwm-valve-body-{ai}-{vi}", ax + 0.10, vy, arch_zw + 0.11, 0.020, 0.052, br, segs=10, axis="X"))
            out.append(_box(f"cwm-valve-lever-{ai}-{vi}", ax + 0.12, vy + 0.016, arch_zw + 0.10, ax + 0.14, vy + 0.034, arch_zw + 0.20, vmat, bevel=0.003))
        out.append(_cyl(f"cwm-gauge-stem-{ai}", ax - 0.02, 1.56, arch_zw + 0.12, 0.012, 0.052, br, segs=8))
        out.append(_cyl(f"cwm-gauge-case-{ai}", ax - 0.048, 1.65, arch_zw + 0.12, 0.054, 0.036, ch, segs=24, axis="X"))
        out.append(_uv_disc(
            f"cwm-gauge-dial-{ai}", ax - 0.050, 1.65, arch_zw + 0.12, 0.048,
            (-1.0, 0.0, 0.0), TC.UV_GAUGE_DIAL, uv_signs, segments=24,
        ))
        out.append(gc.add_hose(
            f"cwm-hose-a-{ai}",
            [(ax, 1.56, arch_zw + 0.10), (ax - 0.22, 2.38, arch_zw + 0.14), (ax - 0.16, ceil - 0.26, tz0 + 0.22)],
            radius=0.017, mat=rb, segments=10, steps=7,
        ))
        out.append(gc.add_hose(
            f"cwm-hose-b-{ai}",
            [(ax + 0.06, 1.56, arch_zw + 0.13), (ax + 0.20, 2.24, arch_zw + 0.16), (ax + 0.145, 2.98, arch_zw + 0.12)],
            radius=0.014, mat=rb, segments=10, steps=7,
        ))

        # Crisp backlit UV0 LED dot-matrix stage banner suspended cleanly across the twin-tube arch crown
        out.append(_box(f"cwm-stage-box-{ai}", ax - 0.155, 3.245, lane_z - 0.76, ax - 0.115, 3.465, lane_z + 0.76, ec, bevel=0.006))
        out.append(_box(f"cwm-stage-hood-{ai}", ax - 0.21, 3.455, lane_z - 0.76, ax - 0.14, 3.475, lane_z + 0.76, ss))
        out.append(gc.add_uv_panel(
            f"cwm-stage-uv-{ai}", (ax - 0.158, 3.355, lane_z), (-1.0, 0.0, 0.0),
            1.44, 0.20, mat=uv_kiosk, uv_rect=arch_uvs[ai],
        ))

    # ------------------------------------------------------------ 4. WRAP-AROUND SOFT-CLOTH BRUSHES & WHEEL SCRUBBERS
    # Dedicated low-level wheel-scrub / rocker-panel brush pairs flanking the track
    for wi, wx in enumerate((22.45, 28.05)):
        out += _wheel_scrub_brush(f"cwm-wscrub-{wi}-w", wx, tz0 + 0.03, 1.0, p, wi, rng)
        out += _wheel_scrub_brush(f"cwm-wscrub-{wi}-e", wx, tz1 - 0.03, -1.0, p, wi, rng)

    for bi, bx in enumerate(P.CARWASH_BRUSH_XS):
        # Overhead twin brushed-stainless I-beam linear guide rails + wall mounting plates
        for dx_r in (-0.22, 0.22):
            out.append(_box(f"cwm-rail-web-{bi}-{dx_r:+.2f}", bx + dx_r - 0.014, 3.315, tz0 + 0.04, bx + dx_r + 0.014, 3.43, tz1 - 0.04, ss))
            out.append(_box(f"cwm-rail-bot-{bi}-{dx_r:+.2f}", bx + dx_r - 0.048, 3.295, tz0 + 0.04, bx + dx_r + 0.048, 3.318, tz1 - 0.04, ss, bevel=0.003))
            out.append(_box(f"cwm-rail-top-{bi}-{dx_r:+.2f}", bx + dx_r - 0.048, 3.428, tz0 + 0.04, bx + dx_r + 0.048, 3.452, tz1 - 0.04, ss, bevel=0.003))
        for side, wz in (("w", tz0 + 0.03), ("e", tz1 - 0.03)):
            out.append(_box(f"cwm-rail-wplate-{bi}-{side}", bx - 0.34, 3.26, wz - 0.016, bx + 0.34, 3.47, wz + 0.016, dp, bevel=0.004))

        for side, bz, wall_z in (("w", tz0 + 0.62, tz0 + 0.06), ("e", tz1 - 0.62, tz1 - 0.06)):
            sgn = 1.0 if side == "w" else -1.0
            # Heavy wheeled stainless/charcoal trolley carriage with 4 guide rollers riding on rail flanges
            out.append(_box(f"cwm-trolley-{bi}-{side}", bx - 0.28, 3.27, bz - 0.18, bx + 0.28, 3.36, bz + 0.18, ec, bevel=0.008))
            for rx_w in (-0.22, 0.22):
                for rz_w in (-0.12, 0.12):
                    out.append(_cyl(f"cwm-twheel-{bi}-{side}-{rx_w:+.2f}-{rz_w:+.2f}", bx + rx_w, 3.385, bz + rz_w, 0.030, 0.024, ch, segs=12, axis="X"))
            # Articulated yellow tubular steel swing arm + welded pivot clevis + stainless pin
            arm_z0, arm_z1 = (wall_z, bz) if wall_z < bz else (bz, wall_z)
            out.append(_box(f"cwm-arm-{bi}-{side}", bx - 0.068, 3.20, arm_z0, bx + 0.068, 3.31, arm_z1, ey, bevel=0.010))
            out.append(_box(f"cwm-clevis-{bi}-{side}", bx - 0.095, 3.18, wall_z + sgn * 0.02 - 0.06, bx + 0.095, 3.33, wall_z + sgn * 0.02 + 0.06, ss, bevel=0.005))
            out.append(_cyl(f"cwm-pivpin-{bi}-{side}", bx, 3.16, wall_z + sgn * 0.06, 0.024, 0.19, ch, segs=12))
            # Pneumatic positioning cylinder + coil return spring
            cyl_len = abs(bz - wall_z) * 0.78
            cyl_start = wall_z + 0.04 if side == "w" else wall_z - 0.04 - cyl_len
            out.append(_cyl(f"cwm-pneu-b-{bi}-{side}", bx + 0.15, 3.24, cyl_start, 0.036, cyl_len * 0.62, ss, segs=16, axis="Z"))
            out.append(_box(f"cwm-pneu-c1-{bi}-{side}", bx + 0.11, 3.20, cyl_start - 0.02, bx + 0.19, 3.28, cyl_start + 0.025, ec, bevel=0.004))
            out.append(_cyl(f"cwm-pneu-r-{bi}-{side}", bx + 0.15, 3.24, cyl_start + (cyl_len * 0.62 if side == "w" else 0.0), 0.016, cyl_len * 0.42, ch, segs=12, axis="Z"))
            out.append(_coil_spring(
                f"cwm-arm-spr-{bi}-{side}",
                (bx - 0.14, 3.24, wall_z + sgn * 0.08),
                (bx - 0.14, 3.24, bz - sgn * 0.10),
                0.026, 0.006, 9, ch,
            ))
            # Hydraulic top drive motor + bolted flange coupler + brass elbow fittings + dual braided hoses
            out += _finned_motor(f"cwm-bmotor-{bi}-{side}", bx, 2.74, bz, 0.118, 0.46, p, axis="Y")
            for hi, (h_off, h_r) in enumerate(((-0.04, 0.016), (0.04, 0.016))):
                out.append(_cyl(f"cwm-hfit-{bi}-{side}-{hi}", bx + 0.11, 3.04 + h_off, bz + h_off, 0.015, 0.045, br, segs=8, axis="X"))
                out.append(gc.add_hose(
                    f"cwm-hhose-{bi}-{side}-{hi}",
                    [
                        (bx + 0.15, 3.04 + h_off, bz + h_off),
                        (bx + 0.28, 2.86 + h_off, bz - sgn * 0.22 + h_off),
                        (bx + 0.22, 3.30, wall_z + sgn * 0.14 + h_off),
                    ],
                    radius=h_r, mat=rb, segments=10, steps=7,
                ))
            # Plush volumetric wrap-around commercial soft-cloth brush (`r = 0.47 m`, fluted wet core + wide draped shingles)
            spin_dir = 1.0 if side == "w" else -1.0
            out += _radial_cloth_brush(f"cwm-brush-{bi}-{side}", bx, bz, 0.24, 2.66, 0.47, p, bi, spin_dir, rng)

    # ------------------------------------------------------------ 5. HERO OSCILLATING COMMERCIAL MITTER CURTAIN
    # Single full-width hero mitter curtain mid-tunnel (`X = 25.35`) so the rear bay stays visually open,
    # revealing TRIPLE FOAM, Brush 1, SPOT-FREE, and the 5-turbine TURBO DRY bank against the sunlit exit!
    out += _miter_curtain("cwm-mit-0", 25.35, pz0, pz1, p, rng)

    # ------------------------------------------------------------ 6. 5-TURBINE STAGGERED AIR-KNIFE DRYER BANK
    dx = P.CARWASH_DRYER_X
    # Bolted galvanized Unistrut C-channel suspension frame + vertical threaded hanger rods
    for s_tag, ox in (("s", -0.34), ("n", 0.34)):
        out.append(_box(f"cwm-unistrut-{s_tag}", dx + ox - 0.045, 3.39, tz0 + 0.04, dx + ox + 0.045, 3.49, tz1 - 0.04, galv, bevel=0.005))
        out.append(_box(f"cwm-unistrut-slot-{s_tag}", dx + ox - 0.018, 3.385, tz0 + 0.10, dx + ox + 0.018, 3.405, tz1 - 0.10, ec))
        for rz_rod in (tz0 + 0.28, lane_z - 0.65, lane_z + 0.65, tz1 - 0.28):
            out.append(_cyl(f"cwm-hanger-rod-{s_tag}-{rz_rod:.2f}", dx + ox, 3.49, rz_rod, 0.010, ceil - 3.49, ch, segs=8))
            out.append(_hex_bolt(f"cwm-hanger-nut-{s_tag}-{rz_rod:.2f}", dx + ox, 3.372, rz_rod, 0.018, 0.016, ch))
    # Backlit UV0 LED dot-matrix TURBO DRY sign in hooded housing (cleanly below 3.52 m ceiling!)
    out.append(_box("cwm-dryer-sign-bg", dx - 0.42, 3.29, lane_z - 0.76, dx - 0.37, 3.49, lane_z + 0.76, ec, bevel=0.006))
    out.append(_box("cwm-dryer-sign-hood", dx - 0.47, 3.475, lane_z - 0.76, dx - 0.40, 3.495, lane_z + 0.76, ss))
    out.append(gc.add_uv_panel(
        "cwm-dryer-sign-uv", (dx - 0.424, 3.39, lane_z), (-1.0, 0.0, 0.0),
        1.44, 0.19, mat=uv_kiosk, uv_rect=TC.UV_STAGE_TURBODRY,
    ))
    # 3 lowered overhead spiral-scroll centrifugal blowers (`Y = 3.04 m`, duckbill chutes to `Y = 2.55 m`)
    for di, dz in enumerate((lane_z - 1.18, lane_z, lane_z + 1.18)):
        out += _turbine_dryer(f"cwm-dryer-{di}", dx, 3.04, dz, p)
    # 2 angled side-contour turbo blowers mounted on swept stainless wall gantry arms flanking the exit lane
    out += _side_turbine_dryer("cwm-sdryer-w", dx + 0.38, 2.08, tz0 + 0.05, 1.0, p)
    out += _side_turbine_dryer("cwm-sdryer-e", dx + 0.38, 2.08, tz1 - 0.05, -1.0, p)

    # ------------------------------------------------------------ 7. WINDOWED CHEMICAL DOSING ROOM
    # Glossy HDPE polyethylene 55-gal drums (opaque glossy shells so they never double-blend behind
    # the viewing window's Fresnel clearcoat glass, paired with subtle translucent-liquid glow bands
    # and clear sight-glass level gauges + crisp UV0 GHS labels!).
    drum_shells = (
        mc.make_emissive_material("gas-chem-drum-blue", (0.14, 0.44, 0.88), (0.06, 0.24, 0.56), strength=0.45, roughness=0.18),
        mc.make_emissive_material("gas-chem-drum-magenta", (0.82, 0.14, 0.52), (0.50, 0.06, 0.30), strength=0.45, roughness=0.18),
        mc.make_emissive_material("gas-chem-drum-amber", (0.90, 0.56, 0.08), (0.54, 0.32, 0.04), strength=0.45, roughness=0.18),
    )
    drum_caps_upper = (
        mc.make_material("gas-chem-hdpe-top-b", (0.62, 0.72, 0.84), roughness=0.22),
        mc.make_material("gas-chem-hdpe-top-m", (0.84, 0.66, 0.76), roughness=0.22),
        mc.make_material("gas-chem-hdpe-top-a", (0.86, 0.78, 0.62), roughness=0.22),
    )
    drum_liquids = (
        mc.make_material("gas-chem-liq-blue", (0.08, 0.36, 0.82), roughness=0.22),
        mc.make_material("gas-chem-liq-magenta", (0.76, 0.10, 0.46), roughness=0.22),
        mc.make_material("gas-chem-liq-amber", (0.84, 0.48, 0.06), roughness=0.22),
    )
    tube_mats = (
        mc.make_material("gas-chem-tube-blue", (0.16, 0.56, 0.96), roughness=0.22),
        mc.make_material("gas-chem-tube-magenta", (0.90, 0.22, 0.62), roughness=0.22),
        mc.make_material("gas-chem-tube-amber", (0.94, 0.64, 0.12), roughness=0.22),
    )
    drum_uvs = (TC.UV_DRUM_PRESOAK, TC.UV_DRUM_FOAM, TC.UV_DRUM_WAX)
    fill_fracs = (0.82, 0.74, 0.91)

    for wi, (wa, wb) in enumerate(((22.00, 25.50), (29.00, 32.50))):
        # Secondary spill-containment pallet with bright yellow perimeter rim & dark grating top
        out.append(_box(f"cwm-pallet-rim-{wi}", wa + 0.18, 0.03, eq0 + 0.18, wa + 2.48, 0.18, eq1 - 0.34, ey, bevel=0.008))
        out.append(_box(f"cwm-pallet-grate-{wi}", wa + 0.24, 0.175, eq0 + 0.24, wa + 2.42, 0.195, eq1 - 0.40, ec))

        # Three vividly lit 55-gallon chemical drums showing realistic fill meniscus & glossy HDPE upper rim!
        stand_y = 0.72
        out.append(_box(f"cwm-drum-stand-{wi}", wa + 0.22, 0.195, eq0 + 0.26, wa + 2.44, stand_y, eq1 - 0.42, ss, bevel=0.006))
        # Subtle under-board LED task-light strip illuminating the drum tops & dosing tubes through the glass!
        out.append(_box(f"cwm-chem-ledbar-{wi}", wa + 0.38, 1.78, eq0 + 0.14, wa + 2.28, 1.82, eq0 + 0.22, p["led_cooler"]))
        for ti in range(3):
            tx = wa + 0.58 + ti * 0.74
            tz = eq0 + 0.72
            r_d = 0.295
            h_d = 0.94
            liq_h = h_d * fill_fracs[ti]
            # Saturated filled lower section + lighter translucent-white empty headspace above meniscus!
            out.append(_cyl(f"cwm-chem-drum-{wi}-{ti}", tx, stand_y, tz, r_d, liq_h, drum_shells[ti], segs=24))
            out.append(_cyl(f"cwm-chem-top-{wi}-{ti}", tx, stand_y + liq_h, tz, r_d, h_d - liq_h, drum_caps_upper[ti], segs=24))
            for hy in (stand_y + 0.04, stand_y + 0.34, stand_y + 0.64, stand_y + h_d - 0.04):
                out.append(_cyl(f"cwm-chem-hoop-{wi}-{ti}-{hy:.2f}", tx, hy, tz, r_d + 0.010, 0.028, ss, segs=24))
            # Curved UV0 industrial chemical label facing tunnel (+Z)
            out.append(_curved_uv_label(
                f"cwm-chem-lbl-{wi}-{ti}", tx, stand_y + 0.18, stand_y + 0.78, tz,
                r_d + 0.008, 128.0, 52.0, drum_uvs[ti], uv_signs, segs=10,
            ))
            # Black bung caps + stainless drop-tube suction wand + curved colored dosing tube up to metering pump!
            out.append(_cyl(f"cwm-chem-bung-{wi}-{ti}", tx + 0.09, stand_y + h_d, tz, 0.036, 0.045, ec, segs=12))
            out.append(_cyl(f"cwm-chem-wand-{wi}-{ti}", tx - 0.06, stand_y + h_d, tz, 0.016, 0.34, ch, segs=10))
            pump_x = wa + 0.62 + ti * 0.68
            pump_y = 2.02
            out.append(gc.add_hose(
                f"cwm-dose-tube-in-{wi}-{ti}",
                [
                    (tx - 0.06, stand_y + h_d + 0.32, tz),
                    (tx - 0.08, 2.06, eq0 + 0.56),
                    (pump_x, pump_y - 0.06, eq0 + 0.24),
                ],
                radius=0.012, mat=tube_mats[ti], segments=8, steps=6,
            ))
            out.append(gc.add_hose(
                f"cwm-dose-tube-out-{wi}-{ti}",
                [
                    (pump_x, pump_y + 0.14, eq0 + 0.24),
                    (pump_x + 0.06, 2.48, eq0 + 0.36),
                    (pump_x + 0.06, 2.66, eq0 + 0.54),
                ],
                radius=0.012, mat=tube_mats[ti], segments=8, steps=5,
            ))

        # Wall-mounted stainless peristaltic/diaphragm metering pump panel + 3 chemical pumps + UV0 manifold gauge
        out.append(_box(f"cwm-pump-board-{wi}", wa + 0.36, 1.82, eq0 + 0.08, wa + 2.30, 2.42, eq0 + 0.14, ss, bevel=0.005))
        for ti in range(3):
            px = wa + 0.62 + ti * 0.68
            out.append(_box(f"cwm-mpump-{wi}-{ti}", px - 0.08, 1.94, eq0 + 0.14, px + 0.08, 2.16, eq0 + 0.28, eb if ti == 0 else (ec if ti == 1 else ey), bevel=0.006))
            out.append(_cyl(f"cwm-mpump-hd-{wi}-{ti}", px, 2.05, eq0 + 0.28, 0.055, 0.042, p["glass"], segs=16, axis="Z"))
            out.append(_cyl(f"cwm-mpump-chk-{wi}-{ti}", px, 2.16, eq0 + 0.24, 0.016, 0.045, br, segs=8))
        # Overhead stainless chemical manifold header + analog pressure gauge facing tunnel (+Z)
        out.append(_cyl(f"cwm-chem-hdr-{wi}", wa + 0.40, 2.66, eq0 + 0.54, 0.030, 2.10, ss, segs=14, axis="X"))
        out.append(_cyl(f"cwm-chem-gcase-{wi}", wa + 1.42, 2.66, eq0 + 0.56, 0.058, 0.036, ch, segs=22, axis="Z"))
        out.append(_uv_disc(
            f"cwm-chem-gdial-{wi}", wa + 1.42, 2.66, eq0 + 0.598, 0.052,
            (0.0, 0.0, 1.0), TC.UV_GAUGE_DIAL, uv_signs, segments=22,
        ))

        # Backlit UV0 PLC/HMI control cabinet mounted beside the pump board (visible right through the viewing window!)
        out.append(_box(f"cwm-plc-cab-{wi}", wa + 2.52, 1.56, eq0 + 0.10, wb - 0.18, 2.28, eq0 + 0.34, ec, bevel=0.008))
        out.append(_box(f"cwm-plc-bezel-{wi}", wa + 2.58, 1.82, eq0 + 0.335, wb - 0.24, 2.20, eq0 + 0.355, ss, bevel=0.004))
        out.append(gc.add_uv_panel(
            f"cwm-plc-screen-{wi}", ((wa + 2.58 + wb - 0.24) * 0.5, 2.01, eq0 + 0.358), (0.0, 0.0, 1.0),
            (wb - 0.24) - (wa + 2.58) - 0.04, 0.32, mat=uv_kiosk, uv_rect=TC.UV_PLC_HMI,
        ))
        out.append(_cyl(f"cwm-plc-led-g-{wi}", wa + 2.68, 1.68, eq0 + 0.34, 0.018, 0.015, p["led_open"], segs=12, axis="Z"))
        out.append(_cyl(f"cwm-plc-led-a-{wi}", wa + 2.78, 1.68, eq0 + 0.34, 0.018, 0.015, p["led_amber"], segs=12, axis="Z"))

        # Stainless steel 3-tier chemical supply shelving rack under the PLC cabinet holding 5-gal backup carboys
        sh_x0, sh_x1 = wa + 2.52, wb - 0.16
        sh_z0, sh_z1 = eq0 + 0.14, eq0 + 0.66
        for px_s in (sh_x0 + 0.02, sh_x1 - 0.02):
            for pz_s in (sh_z0 + 0.02, sh_z1 - 0.02):
                out.append(_cyl(f"cwm-shpost-{wi}-{px_s:.2f}-{pz_s:.2f}", px_s, 0.03, pz_s, 0.015, 1.48, ss, segs=10))
        for si, sy in enumerate((0.28, 0.84, 1.38)):
            out.append(_box(f"cwm-shelf-{wi}-{si}", sh_x0, sy, sh_z0, sh_x1, sy + 0.026, sh_z1, ss, bevel=0.003))
            if si < 2:
                for ji, (jx, jmat) in enumerate(((sh_x0 + 0.20, drum_liquids[0]), (sh_x0 + 0.52, drum_liquids[2]))):
                    out.append(_box(f"cwm-jug-{wi}-{si}-{ji}", jx - 0.11, sy + 0.026, sh_z0 + 0.10, jx + 0.11, sy + 0.38, sh_z0 + 0.36, jmat, bevel=0.018, segs=2))
                    out.append(_cyl(f"cwm-jug-cap-{wi}-{si}-{ji}", jx, sy + 0.38, sh_z0 + 0.23, 0.030, 0.035, ec, segs=10))

    return [o for o in out if o is not None]


def main() -> None:
    import materials

    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--export", required=True, help="Output path for standalone carwash-machine GLB")
    args = ap.parse_args(argv)

    mc.reset_scene()
    pal = materials.palette()
    objs = build_carwash_machine(pal)
    joined = gc.join(objs, "carwash_machine")
    out_path = Path(args.export).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    info = gc.export_glb(out_path, [joined])
    print(f"[carwash-machine] wrote {out_path} ({info['triangles']} tris, {len(info['materials'])} materials, sha256 {info['sha256'][:16]}...)")


if __name__ == "__main__":
    main()
