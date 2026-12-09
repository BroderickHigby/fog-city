"""Standalone photoreal street litter & organic debris assets (Blender):

1. `build_thermal_receipt`: Curved, folded 3D printed thermal receipt (`80 x 155 mm`)
   carrying real legible UV0 typography (`FOGLINE FUELS #1904 • PUMP 02 • $27.68`).
2. `build_chip_bag`: Sculpted pillow-pouch crinkled metallic foil snack bag
   (`135 x 195 mm`, `SUNSET KETTLE CHIPS • SEA SALT`) with pinched crimped top/bottom
   heat-seals, puffed/flattened crinkle mesh & torn corner!
3. `build_dry_leaf`: Curved 3D botanical dry eucalyptus/coastal oak leaf (`90 mm`)
   with central folded midrib crease, upward curled dry edges, veined UV0 leaf texture
   & tiny wood petiole stem!
4. `build_cigarette_butt`: Realistic `36 mm` discarded cigarette butt wrapped in UV0
   cork-speckled tan filter + white paper + scorched tobacco ring + charred ash tip!
"""

from __future__ import annotations

import math
import random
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


def build_thermal_receipt(
    name: str,
    p: dict[str, Any],
    seed: int = 401,
) -> list[Any]:
    """Curved/folded 80 x 155 mm UV0 printed thermal fuel/wash receipt resting on ground."""
    rng = random.Random(seed)
    m_uv = p["uv_props_litter"]
    u0, vb, u1, vt = TP.uv_rect(TP.LITTER_RECTS["receipt"], inset_px=3.0)

    w = 0.076
    l = 0.152
    nx, ny = 3, 6
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    grid = []
    curl_k = rng.uniform(0.014, 0.026)
    fold_y = rng.uniform(0.35, 0.65)
    for iy in range(ny + 1):
        vf = iy / float(ny)
        lz = (0.5 - vf) * l  # top of receipt toward -Z, bottom toward +Z
        # Realistic curled ends + subtle fold crease lifting slightly off pavement
        lift_end = curl_k * (abs(vf - fold_y) ** 1.7)
        crease = 0.006 * math.exp(-((vf - fold_y) / 0.12) ** 2)
        row = []
        for ix in range(nx + 1):
            uf = ix / float(nx)
            lx = (uf - 0.5) * w
            cup_x = 0.005 * ((uf - 0.5) * 2.0) ** 2
            ly = 0.0028 + lift_end + crease + cup_x + rng.uniform(0.0, 0.0018)
            row.append(bm.verts.new(Vector(mc.g2b(lx, ly, lz))))
        grid.append(row)

    for iy in range(ny):
        v_lo = vb + (vt - vb) * (iy / float(ny))
        v_hi = vb + (vt - vb) * ((iy + 1) / float(ny))
        for ix in range(nx):
            u_lo = u0 + (u1 - u0) * (ix / float(nx))
            u_hi = u0 + (u1 - u0) * ((ix + 1) / float(nx))
            f = bm.faces.new((grid[iy][ix], grid[iy][ix + 1], grid[iy + 1][ix + 1], grid[iy + 1][ix]))
            for loop, uv in zip(f.loops, ((u_lo, v_lo), (u_hi, v_lo), (u_hi, v_hi), (u_lo, v_hi))):
                loop[uv_layer].uv = uv

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return [mc._create_bmesh_object(f"{name}-receipt", bm, mat=m_uv, smooth=True, recalc_normals=False)]


def build_chip_bag(
    name: str,
    p: dict[str, Any],
    seed: int = 502,
) -> list[Any]:
    """Sculpted crinkled metallic foil chip bag (`135 x 195 mm`, pillow-pouch with crimped ends)."""
    m_uv = p["uv_props_litter"]
    u0, vb, u1, vt = TP.uv_rect(TP.LITTER_RECTS["chip_bag"], inset_px=3.0)

    w = 0.135
    l = 0.195
    nx, ny = 6, 8
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    top_grid = []
    bot_grid = []
    for iy in range(ny + 1):
        vf = iy / float(ny)
        lz = (0.5 - vf) * l
        # Flat crimped seals at `vf=0` and `vf=1`; puffed/crushed pillow belly in middle!
        env_v = math.sin(vf * math.pi) ** 0.75
        t_row, b_row = [], []
        for ix in range(nx + 1):
            uf = ix / float(nx)
            lx = (uf - 0.5) * w
            env_u = math.sin(uf * math.pi) ** 0.65
            # Asymmetric crumpled foil creases across the discarded pouch (top strictly above bottom!)
            crinkle = (
                0.005 * math.sin(uf * 9.0 + vf * 11.0 + seed)
                + 0.003 * math.cos(uf * 14.0 - vf * 7.0 - seed * 0.6)
            )
            half_h = max(0.0035, 0.017 * env_u * env_v + crinkle * env_v)
            y_bot = max(0.0012, 0.003 + 0.004 * env_v + crinkle * 0.25)
            y_top = y_bot + half_h * 1.55
            t_row.append(bm.verts.new(Vector(mc.g2b(lx, y_top, lz))))
            b_row.append(bm.verts.new(Vector(mc.g2b(lx, y_bot, lz))))
        top_grid.append(t_row)
        bot_grid.append(b_row)

    for iy in range(ny):
        v_lo = vb + (vt - vb) * (iy / float(ny))
        v_hi = vb + (vt - vb) * ((iy + 1) / float(ny))
        for ix in range(nx):
            u_lo = u0 + (u1 - u0) * (ix / float(nx))
            u_hi = u0 + (u1 - u0) * ((ix + 1) / float(nx))
            ft = bm.faces.new((top_grid[iy][ix], top_grid[iy][ix + 1], top_grid[iy + 1][ix + 1], top_grid[iy + 1][ix]))
            for loop, uv in zip(ft.loops, ((u_lo, v_lo), (u_hi, v_lo), (u_hi, v_hi), (u_lo, v_hi))):
                loop[uv_layer].uv = uv
            fb = bm.faces.new((bot_grid[iy][ix + 1], bot_grid[iy][ix], bot_grid[iy + 1][ix], bot_grid[iy + 1][ix + 1]))
            for loop, uv in zip(fb.loops, ((u_hi, v_lo), (u_lo, v_lo), (u_lo, v_hi), (u_hi, v_hi))):
                loop[uv_layer].uv = uv

    # Stitch outer perimeter edges cleanly
    uv_edge = (u0 + (u1 - u0) * 0.5, vt - (vt - vb) * 0.04)
    for ix in range(nx):
        for f_e in (
            bm.faces.new((bot_grid[0][ix], bot_grid[0][ix + 1], top_grid[0][ix + 1], top_grid[0][ix])),
            bm.faces.new((top_grid[ny][ix], top_grid[ny][ix + 1], bot_grid[ny][ix + 1], bot_grid[ny][ix])),
        ):
            for loop in f_e.loops:
                loop[uv_layer].uv = uv_edge
    for iy in range(ny):
        for f_e in (
            bm.faces.new((top_grid[iy][0], top_grid[iy + 1][0], bot_grid[iy + 1][0], bot_grid[iy][0])),
            bm.faces.new((bot_grid[iy][nx], bot_grid[iy + 1][nx], top_grid[iy + 1][nx], top_grid[iy][nx])),
        ):
            for loop in f_e.loops:
                loop[uv_layer].uv = uv_edge

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return [mc._create_bmesh_object(f"{name}-chipbag", bm, mat=m_uv, smooth=True, recalc_normals=False)]


def append_dry_leaf_to_bmesh(
    bm,
    uv_layer,
    x: float,
    y: float,
    z: float,
    yaw_deg: float,
    length: float = 0.088,
    curl: float = 0.008,
) -> None:
    """Append one curved 3D midrib-folded veined dry leaf (with stem petiole) into a shared bmesh."""
    u0, vb, u1, vt = TP.uv_rect(TP.LITTER_RECTS["dry_leaf"], inset_px=4.0)
    a = math.radians(yaw_deg)
    ca, sa = math.cos(a), math.sin(a)
    hw = length * 0.22
    hl = length * 0.5

    def pt(lx: float, ly: float, lz: float):
        return bm.verts.new(Vector(mc.g2b(x + lx * ca - lz * sa, y + ly, z + lx * sa + lz * ca)))

    # 4 axial sections along midrib (`-hl .. +hl`) with V-folded dry blade & curled tip!
    # Also slight petiole stem at base (`-hl * 1.18`).
    v_stem = pt(-hl * 1.18, 0.004 + curl * 0.5, 0.0)
    v_m0 = pt(-hl * 0.85, 0.002, 0.0)
    v_l1 = pt(-hl * 0.35, 0.003 + curl * 0.75, -hw * 0.88)
    v_m1 = pt(-hl * 0.35, 0.0018, 0.0)
    v_r1 = pt(-hl * 0.35, 0.003 + curl * 0.90, hw * 0.88)
    v_l2 = pt(hl * 0.32, 0.004 + curl * 0.85, -hw * 0.72)
    v_m2 = pt(hl * 0.32, 0.0022, hw * 0.06)
    v_r2 = pt(hl * 0.32, 0.004 + curl * 1.05, hw * 0.78)
    v_tip = pt(hl, 0.005 + curl * 1.35, hw * 0.18)

    um = 0.5 * (u0 + u1)
    vm = 0.5 * (vb + vt)
    u_a = u0 + (u1 - u0) * 0.12
    u_b = u0 + (u1 - u0) * 0.38
    u_c = u0 + (u1 - u0) * 0.70

    tris_quads = (
        ((v_stem, v_l1, v_m0), ((u0, vm), (u_b, vb), (u_a, vm))),
        ((v_stem, v_m0, v_r1), ((u0, vm), (u_a, vm), (u_b, vt))),
        ((v_m0, v_l1, v_m1), ((u_a, vm), (u_b, vb), (u_b, vm))),
        ((v_m0, v_m1, v_r1), ((u_a, vm), (u_b, vm), (u_b, vt))),
        ((v_l1, v_l2, v_m2, v_m1), ((u_b, vb), (u_c, vb), (u_c, vm), (u_b, vm))),
        ((v_m1, v_m2, v_r2, v_r1), ((u_b, vm), (u_c, vm), (u_c, vt), (u_b, vt))),
        ((v_l2, v_tip, v_m2), ((u_c, vb), (u1, vm), (u_c, vm))),
        ((v_m2, v_tip, v_r2), ((u_c, vm), (u1, vm), (u_c, vt))),
    )
    for verts, uvs in tris_quads:
        f = bm.faces.new(verts)
        for loop, uv in zip(f.loops, uvs):
            loop[uv_layer].uv = uv


def append_cig_butt_to_bmesh(
    bm,
    uv_layer,
    x: float,
    y: float,
    z: float,
    yaw_deg: float,
) -> None:
    """Append one UV0-wrapped 36 mm cigarette butt (cork filter + white paper + charred ash)."""
    u0, vb, u1, vt = TP.uv_rect(TP.LITTER_RECTS["cig_wrap"], inset_px=3.0)
    r = 0.0042
    length = 0.036
    segs = 8
    a = math.radians(yaw_deg)
    ca, sa = math.cos(a), math.sin(a)

    # 3 stations: filter end -> paper junction -> slightly crushed charred ash tip
    st_x = (-length * 0.5, length * 0.06, length * 0.5)
    st_u = (u0, u0 + (u1 - u0) * 0.56, u1)
    st_sy = (1.0, 0.94, 0.72)  # slightly stubbed-out crushed tip!
    rows = []
    for sx, sy_k in zip(st_x, st_sy):
        ring = []
        for k in range(segs):
            ang = 2.0 * math.pi * k / segs
            ly = r * sy_k + math.sin(ang) * r * sy_k
            lz = math.cos(ang) * r * (2.0 - sy_k)
            ring.append(bm.verts.new(Vector(mc.g2b(x + sx * ca - lz * sa, y + max(0.0005, ly), z + sx * sa + lz * ca))))
        rows.append(ring)

    for ri in range(len(rows) - 1):
        ra, rb = rows[ri], rows[ri + 1]
        ua, ub = st_u[ri], st_u[ri + 1]
        for k in range(segs):
            kn = (k + 1) % segs
            va = vb + (vt - vb) * (k / float(segs))
            vb_ = vb + (vt - vb) * ((k + 1) / float(segs))
            f = bm.faces.new((ra[k], ra[kn], rb[kn], rb[k]))
            for loop, uv in zip(f.loops, ((ua, va), (ua, vb_), (ub, vb_), (ub, va))):
                loop[uv_layer].uv = uv
    f0 = bm.faces.new(list(reversed(rows[0])))
    for loop in f0.loops:
        loop[uv_layer].uv = (u0 + (u1 - u0) * 0.10, (vb + vt) * 0.5)
    f1 = bm.faces.new(rows[-1])
    for loop in f1.loops:
        loop[uv_layer].uv = (u1 - (u1 - u0) * 0.04, (vb + vt) * 0.5)


def build_street_litter_sample(name: str, p: dict[str, Any]) -> list[Any]:
    """Studio showcase group: thermal receipt + crinkled chip bag + 3 dry leaves + 2 cigarette butts."""
    out: list[Any] = []
    out += PC.place_all(build_thermal_receipt(f"{name}-rcpt", p, seed=401), (-0.11, 0.0, 0.0), yaw_deg=18.0)
    out += PC.place_all(build_chip_bag(f"{name}-chips", p, seed=502), (0.09, 0.0, 0.0), yaw_deg=-24.0)
    bm_l = bmesh.new()
    uv_l = bm_l.loops.layers.uv.new("UVMap")
    for lx, lz, lyaw in ((-0.02, 0.13, 25.0), (0.04, 0.15, -48.0), (-0.08, 0.14, 112.0)):
        append_dry_leaf_to_bmesh(bm_l, uv_l, lx, 0.0, lz, lyaw, length=0.092, curl=0.009)
    bmesh.ops.recalc_face_normals(bm_l, faces=bm_l.faces)
    out.append(mc._create_bmesh_object(f"{name}-leaves", bm_l, mat=p["uv_props_litter"], smooth=False, recalc_normals=False))

    bm_c = bmesh.new()
    uv_c = bm_c.loops.layers.uv.new("UVMap")
    append_cig_butt_to_bmesh(bm_c, uv_c, -0.02, 0.0, -0.11, 32.0)
    append_cig_butt_to_bmesh(bm_c, uv_c, 0.04, 0.0, -0.12, -54.0)
    bmesh.ops.recalc_face_normals(bm_c, faces=bm_c.faces)
    out.append(mc._create_bmesh_object(f"{name}-cigs", bm_c, mat=p["uv_props_litter"], smooth=True, recalc_normals=False))
    return out


if __name__ == "__main__":
    PC.standalone_cli("prop-street-litter", build_street_litter_sample)
