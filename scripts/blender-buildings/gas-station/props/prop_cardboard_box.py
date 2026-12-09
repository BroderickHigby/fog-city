"""Standalone photoreal collapsed & folded corrugated shipping carton (Blender).

Anatomy at 1:1 scale:
- Multi-layer folded corrugated slab with genuine bowed/warped profile, slight
  separated upper flap lip, crisp bevelled corrugated flute edges, and full UV0
  mapping onto `gas-uv-props-service` `cardboard` (shipping label `FOGLINE MKT #1904`,
  barcode, `24 PK BEV`, `THIS SIDE UP`, glossy center packing tape, damp water stain!)
- Supports leaning naturally against dumpster enclosures or stacked flat.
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


def _add_uv_quad_face(bm, uv_layer, verts, uv_box):
    u0, v0, u1, v1 = uv_box
    f = bm.faces.new(verts)
    for lp, uv in zip(f.loops, ((u0, v0), (u1, v0), (u1, v1), (u0, v1))):
        lp[uv_layer].uv = uv
    return f


def _build_3d_carton(
    name: str,
    p: dict[str, Any],
    width: float,
    height: float,
    depth: float,
    open_top: bool,
    seed: int = 101,
) -> list[Any]:
    """Genuine 3D corrugated shipping box (either closed taped carton or open half-crushed
    box with irregular splayed flaps and a recessed dark interior cavity).
    """
    m_uv = p["uv_props_service"]
    u0, vb, u1, vt = TP.uv_rect(TP.SERVICE_RECTS["cardboard"], inset_px=6.0)
    du, dv = u1 - u0, vt - vb
    # Sub-regions inside the 4K cardboard quadrant: plain kraft panel (lower-left) & shipping side
    uv_plain = (u0 + du * 0.04, vb + dv * 0.06, u0 + du * 0.46, vb + dv * 0.44)
    uv_tape = (u0 + du * 0.50, vb + dv * 0.06, u0 + du * 0.94, vb + dv * 0.44)
    uv_side = (u0 + du * 0.04, vb + dv * 0.48, u0 + du * 0.94, vb + dv * 0.92)
    uv_dark = (u0 + du * 0.06, vb + dv * 0.06, u0 + du * 0.14, vb + dv * 0.14)

    hw, hd = width * 0.5, depth * 0.5
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    # Slight organic crush/bulge asymmetry so walls aren't rigid CAD planes
    def corner(sx: float, y: float, sz: float) -> Any:
        t = y / max(height, 1e-3)
        crush_x = (0.018 * math.sin(t * math.pi + seed * 0.7) * sx) if open_top else (0.006 * math.sin(t * math.pi) * sx)
        crush_z = (0.016 * math.cos(t * math.pi * 0.8 + seed) * sz) if open_top else (0.005 * math.sin(t * math.pi) * sz)
        droop_y = (-0.022 * t * (0.5 + 0.5 * sx)) if open_top and sz > 0 else 0.0
        return bm.verts.new(Vector(mc.g2b(sx * hd + crush_x, max(0.0, y + droop_y), sz * hw + crush_z)))

    # 3 vertical rings (bottom, mid-belly crush, top rim) for subtle organic deformation
    rings = []
    for fy in (0.0, 0.52, 1.0):
        y = fy * height
        rings.append([
            corner(-1.0, y, -1.0),
            corner(1.0, y, -1.0),
            corner(1.0, y, 1.0),
            corner(-1.0, y, 1.0),
        ])

    # 4 exterior walls (-Z, +X, +Z, -X) mapped to distinct cardboard panels.
    # Viewing each exterior wall from outside with +Y up, vertex `k` is viewer-RIGHT
    # and `kn` is viewer-LEFT, so pass `(um1, ..., um0, ...)` to read left-to-right!
    wall_uvs = (uv_plain, uv_tape if open_top else uv_plain, uv_plain, uv_side if not open_top else uv_plain)
    for k in range(4):
        kn = (k + 1) % 4
        wuv = wall_uvs[k]
        um0, vm0, um1, vm1 = wuv
        vm_mid = vm0 + (vm1 - vm0) * 0.52
        _add_uv_quad_face(bm, uv_layer, (rings[0][k], rings[0][kn], rings[1][kn], rings[1][k]), (um1, vm0, um0, vm_mid))
        _add_uv_quad_face(bm, uv_layer, (rings[1][k], rings[1][kn], rings[2][kn], rings[2][k]), (um1, vm_mid, um0, vm1))

    # Bottom cap
    _add_uv_quad_face(bm, uv_layer, (rings[0][3], rings[0][2], rings[0][1], rings[0][0]), uv_plain)

    if not open_top:
        # Closed taped top lid
        _add_uv_quad_face(bm, uv_layer, (rings[2][0], rings[2][1], rings[2][2], rings[2][3]), uv_tape)
    else:
        # Recessed dark inner cavity liner + 4 irregularly folded/splayed corrugated top flaps!
        in_top = [
            bm.verts.new(Vector(mc.g2b(-hd * 0.92, height * 0.96, -hw * 0.92))),
            bm.verts.new(Vector(mc.g2b(hd * 0.92, height * 0.96, -hw * 0.92))),
            bm.verts.new(Vector(mc.g2b(hd * 0.92, height * 0.96, hw * 0.92))),
            bm.verts.new(Vector(mc.g2b(-hd * 0.92, height * 0.96, hw * 0.92))),
        ]
        in_bot = [
            bm.verts.new(Vector(mc.g2b(-hd * 0.88, height * 0.24, -hw * 0.88))),
            bm.verts.new(Vector(mc.g2b(hd * 0.88, height * 0.24, -hw * 0.88))),
            bm.verts.new(Vector(mc.g2b(hd * 0.88, height * 0.24, hw * 0.88))),
            bm.verts.new(Vector(mc.g2b(-hd * 0.88, height * 0.24, hw * 0.88))),
        ]
        for k in range(4):
            kn = (k + 1) % 4
            _add_uv_quad_face(bm, uv_layer, (rings[2][k], rings[2][kn], in_top[kn], in_top[k]), uv_plain)
            _add_uv_quad_face(bm, uv_layer, (in_top[k], in_top[kn], in_bot[kn], in_bot[k]), uv_dark)
        _add_uv_quad_face(bm, uv_layer, (in_bot[0], in_bot[1], in_bot[2], in_bot[3]), uv_dark)

        # 4 distinct folded top flaps (two splayed outward/upward, two partially folded inward)
        flap_specs = (
            # (edge_idx, flap_len, pitch_deg, outward_sign)
            (0, width * 0.36, 36.0, -1.0),   # -Z flap lifted outward
            (2, width * 0.34, 18.0, 1.0),    # +Z flap slumped outward
            (1, depth * 0.42, 58.0, 1.0),    # +X front flap folded back-up
            (3, depth * 0.44, 28.0, -1.0),   # -X rear flap propped up at angle
        )
        for edge_k, flen, ang_deg, sgn in flap_specs:
            kn = (edge_k + 1) % 4
            va = rings[2][edge_k]
            vb_v = rings[2][kn]
            # Outward horizontal normal in Blender space for this edge
            edge_dir = (vb_v.co - va.co).normalized()
            out_n = edge_dir.cross(Vector((0.0, 0.0, 1.0))).normalized()
            if out_n.dot(va.co + vb_v.co) < 0:
                out_n = -out_n
            rad = math.radians(ang_deg)
            lift = out_n * (math.cos(rad) * flen * 0.65) + Vector((0.0, 0.0, math.sin(rad) * flen))
            if edge_k == 1:
                # Front flap folds slightly inward/downward for crushed realism
                lift = -out_n * (flen * 0.58) + Vector((0.0, 0.0, flen * 0.22))
            va_t = bm.verts.new(va.co + lift)
            vb_t = bm.verts.new(vb_v.co + lift)
            # Genuine 5 mm corrugated flap thickness (distinct underside verts -> real rim & zero duplicate face!)
            f_n = (vb_v.co - va.co).cross(va_t.co - va.co).normalized() * 0.005
            va_b = bm.verts.new(va.co - f_n)
            vb_b = bm.verts.new(vb_v.co - f_n)
            va_tb = bm.verts.new(va_t.co - f_n)
            vb_tb = bm.verts.new(vb_t.co - f_n)
            _add_uv_quad_face(bm, uv_layer, (va, vb_v, vb_t, va_t), uv_plain)
            _add_uv_quad_face(bm, uv_layer, (vb_b, va_b, va_tb, vb_tb), uv_plain)
            _add_uv_quad_face(bm, uv_layer, (va_t, vb_t, vb_tb, va_tb), uv_plain)
            _add_uv_quad_face(bm, uv_layer, (va_b, va, va_t, va_tb), uv_plain)
            _add_uv_quad_face(bm, uv_layer, (vb_v, vb_b, vb_tb, vb_t), uv_plain)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return [o for o in [mc._create_bmesh_object(f"{name}-carton", bm, mat=m_uv, smooth=False, recalc_normals=False)] if o is not None]


def build_cardboard_box(
    name: str,
    p: dict[str, Any],
    width: float = 0.62,
    height: float = 0.52,
    thickness: float = 0.022,
    lean_back: float = 0.085,
    variant: str = "flat",
) -> list[Any]:
    """Corrugated delivery box (`flat` collapsed sheet, `closed_3d` upright carton, or `open_crushed` open box)."""
    if variant == "closed_3d":
        return _build_3d_carton(name, p, width=width, height=height, depth=thickness, open_top=False, seed=207)
    if variant == "open_crushed":
        return _build_3d_carton(name, p, width=width, height=height, depth=thickness, open_top=True, seed=319)
    out: list[Any] = []
    m_uv = p["uv_props_service"]
    u0, vb, u1, vt = TP.uv_rect(TP.SERVICE_RECTS["cardboard"], inset_px=4.0)
    hw = width * 0.5

    # Build a 4x4 subdivided slightly bowed double-layer flattened carton so it looks
    # genuinely warped/folded (NOT a rigid geometric slab!) with clean UV0 mapping.
    nx, ny = 4, 4
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    front_grid = []
    back_grid = []
    for iy in range(ny + 1):
        vf = iy / float(ny)
        y = vf * height
        # Lean top back toward -X plus subtle organic cardboard bow
        lean_x = -lean_back * vf
        bow_y = 0.008 * math.sin(vf * math.pi)
        f_row = []
        b_row = []
        for ix in range(nx + 1):
            uf = ix / float(nx)
            z = (uf - 0.5) * width
            # Slight folded crease pinch along horizontal center & outward spring at top flaps
            bow_z = 0.006 * math.sin(uf * math.pi)
            flap_gap = 0.005 * max(0.0, (vf - 0.65) / 0.35) * (0.4 + 0.6 * abs(uf - 0.5))
            x_back = lean_x - bow_y * 0.4
            x_front = lean_x + thickness + bow_y + bow_z + flap_gap
            f_row.append(bm.verts.new(Vector(mc.g2b(x_front, y, z))))
            b_row.append(bm.verts.new(Vector(mc.g2b(x_back, y, z))))
        front_grid.append(f_row)
        back_grid.append(b_row)

    # Front UV0-mapped shipping face (+X normal -> viewer-right is -Z, so u runs +hw -> -hw)
    for iy in range(ny):
        v_lo = vb + (vt - vb) * (iy / float(ny))
        v_hi = vb + (vt - vb) * ((iy + 1) / float(ny))
        for ix in range(nx):
            # Flip U so text reads left-to-right when viewed from +X!
            u_r = u1 - (u1 - u0) * (ix / float(nx))
            u_l = u1 - (u1 - u0) * ((ix + 1) / float(nx))
            f = bm.faces.new((front_grid[iy][ix + 1], front_grid[iy][ix], front_grid[iy + 1][ix], front_grid[iy + 1][ix + 1]))
            for loop, uv in zip(f.loops, ((u_l, v_lo), (u_r, v_lo), (u_r, v_hi), (u_l, v_hi))):
                loop[uv_layer].uv = uv
            # Back face (plain kraft area)
            fb = bm.faces.new((back_grid[iy][ix], back_grid[iy][ix + 1], back_grid[iy + 1][ix + 1], back_grid[iy + 1][ix]))
            for loop in fb.loops:
                loop[uv_layer].uv = (u0 + (u1 - u0) * 0.25, vb + (vt - vb) * 0.20)

    # Corrugated perimeter edges (sampling clean kraft stripe band)
    uv_edge = (u0 + (u1 - u0) * 0.72, vb + (vt - vb) * 0.16)
    for ix in range(nx):
        for f_e in (
            bm.faces.new((back_grid[0][ix + 1], back_grid[0][ix], front_grid[0][ix], front_grid[0][ix + 1])),
            bm.faces.new((front_grid[ny][ix + 1], front_grid[ny][ix], back_grid[ny][ix], back_grid[ny][ix + 1])),
        ):
            for loop in f_e.loops:
                loop[uv_layer].uv = uv_edge
    for iy in range(ny):
        for f_e in (
            bm.faces.new((back_grid[iy][0], back_grid[iy + 1][0], front_grid[iy + 1][0], front_grid[iy][0])),
            bm.faces.new((front_grid[iy][nx], front_grid[iy + 1][nx], back_grid[iy + 1][nx], back_grid[iy][nx])),
        ):
            for loop in f_e.loops:
                loop[uv_layer].uv = uv_edge

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    out.append(mc._create_bmesh_object(f"{name}-carton", bm, mat=m_uv, smooth=False, recalc_normals=False))
    return [o for o in out if o is not None]


if __name__ == "__main__":
    PC.standalone_cli("prop-cardboard-box", lambda n, p: build_cardboard_box(n, p))
