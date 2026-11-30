#!/usr/bin/env python3
"""Organic bmesh geometry builders, exact UV0 atlas mapping, shared weathered
cedar produce crate, and UV0-preserving glTF 2.0 (.glb) + provenance exporter
for Bay Market standalone fresh produce, bakery, and deli assets.

Coordinate convention:
  - Author in Game Y-up: +X right (when looking +Z), +Y up, -Z front showcase.
  - Convert to Blender Z-up via `g2b(gx, gy, gz) = (gx, -gz, gy)`.
  - Export with `export_yup=True`, which maps `(bx, by, bz) -> (bx, bz, -by) = (gx, gy, gz)`.
  - Origin at bottom center `y = 0.0`, front showcase / price tag facing `-Z`.
"""

from __future__ import annotations

import hashlib
import json
import math
import struct
from pathlib import Path
from typing import Any, Callable, Sequence

import bpy  # type: ignore
import bmesh  # type: ignore
from mathutils import Vector  # type: ignore

REPO_ROOT = Path(__file__).resolve().parents[5]
OUT_DIR = REPO_ROOT / "public" / "assets" / "buildings" / "supermarket" / "goods" / "fresh"
URL_PREFIX = "/assets/buildings/supermarket/goods/fresh"

Rect = tuple[float, float, float, float]


def g2b(gx: float, gy: float, gz: float) -> tuple[float, float, float]:
    """Game Y-up `(gx, gy, gz)` -> Blender Z-up `(gx, -gz, gy)`."""
    return (float(gx), -float(gz), float(gy))


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


def xform_game(
    lx: float,
    ly: float,
    lz: float,
    pos: Sequence[float] = (0.0, 0.0, 0.0),
    yaw_deg: float = 0.0,
    pitch_deg: float = 0.0,
    roll_deg: float = 0.0,
    scale: float | Sequence[float] = 1.0,
) -> tuple[float, float, float]:
    """Transform local Game Y-up `(lx, ly, lz)` by scale -> roll(Z) -> pitch(X) -> yaw(Y) -> translate."""
    if isinstance(scale, (int, float)):
        sx = sy = sz = float(scale)
    else:
        sx, sy, sz = float(scale[0]), float(scale[1]), float(scale[2])
    x, y, z = lx * sx, ly * sy, lz * sz

    if roll_deg != 0.0:
        cr, sr = math.cos(math.radians(roll_deg)), math.sin(math.radians(roll_deg))
        x, y = x * cr - y * sr, x * sr + y * cr
    if pitch_deg != 0.0:
        cp, sp = math.cos(math.radians(pitch_deg)), math.sin(math.radians(pitch_deg))
        y, z = y * cp - z * sp, y * sp + z * cp
    if yaw_deg != 0.0:
        cy, sy_ = math.cos(math.radians(yaw_deg)), math.sin(math.radians(yaw_deg))
        x, z = x * cy + z * sy_, -x * sy_ + z * cy

    return (x + float(pos[0]), y + float(pos[1]), z + float(pos[2]))


def map_uv(lu: float, lv_top: float, rect: Rect, margin: float = 0.005) -> tuple[float, float]:
    """Map local `(lu, lv_top)` in `[0, 1]^2` into atlas `rect=(u0, v0_top, u1, v1_top)`.

    Returns Blender UV `(bu, bv)` where `bv = 1.0 - v_top` so both Blender EEVEE
    and exported glTF `TEXCOORD_0` (`v_gltf = 1 - bv = v_top`) match PNG row order.
    """
    u0, v0, u1, v1 = rect
    m_u = min(margin, (u1 - u0) * 0.12)
    m_v = min(margin, (v1 - v0) * 0.12)
    bu = (u0 + m_u) + max(0.0, min(1.0, lu)) * ((u1 - m_u) - (u0 + m_u))
    v_top = (v0 + m_v) + max(0.0, min(1.0, lv_top)) * ((v1 - m_v) - (v0 + m_v))
    return (bu, 1.0 - v_top)


def make_uv_material(
    name: str,
    roughness: float = 0.55,
    metallic: float = 0.0,
    double_sided: bool = False,
) -> Any:
    """Create a clean UV0-textured Principled BSDF material with `baseColorFactor = [1, 1, 1, 1]`."""
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    mat.diffuse_color = (1.0, 1.0, 1.0, 1.0)
    mat.use_backface_culling = not bool(double_sided)
    tree = mat.node_tree
    bsdf = tree.nodes.get("Principled BSDF")
    if bsdf is None:
        tree.nodes.clear()
        bsdf = tree.nodes.new("ShaderNodeBsdfPrincipled")
        out = tree.nodes.new("ShaderNodeOutputMaterial")
        tree.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Roughness"].default_value = float(roughness)
    bsdf.inputs["Metallic"].default_value = float(metallic)
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.5
    return mat


class UVMeshBuilder:
    """Multi-material bmesh builder with explicit per-loop UV0 coordinates."""

    def __init__(self, materials: Sequence[Any]) -> None:
        self.materials = list(materials)
        self.mat_idx = {m.name: i for i, m in enumerate(self.materials)}
        self.bm = bmesh.new()
        self.uv_layer = self.bm.loops.layers.uv.new("UVMap")

    def _mi(self, mat_name: str) -> int:
        return self.mat_idx[mat_name]

    def add_quad(
        self,
        mat_name: str,
        pts_game: Sequence[tuple[float, float, float]],
        uvs_local: Sequence[tuple[float, float]],
        rect: Rect,
        smooth: bool = False,
        margin: float = 0.005,
        outward_hint_game: Sequence[float] | None = None,
    ) -> Any:
        pts_b = [Vector(g2b(*p)) for p in pts_game]
        uvs_list = list(uvs_local)
        if outward_hint_game is not None and len(pts_b) >= 3:
            hint_b = Vector(g2b(*outward_hint_game))
            n = (pts_b[1] - pts_b[0]).cross(pts_b[2] - pts_b[0])
            if n.dot(hint_b) < 0.0:
                pts_b.reverse()
                uvs_list.reverse()
        verts = [self.bm.verts.new(p) for p in pts_b]
        try:
            f = self.bm.faces.new(verts)
        except ValueError:
            return None
        f.material_index = self._mi(mat_name)
        f.smooth = smooth
        for loop, (lu, lv) in zip(f.loops, uvs_list):
            loop[self.uv_layer].uv = map_uv(lu, lv, rect, margin=margin)
        return f

    def add_box(
        self,
        mat_name: str,
        cx: float,
        cy: float,
        cz: float,
        sx: float,
        sy: float,
        sz: float,
        rect: Rect,
        yaw_deg: float = 0.0,
        pitch_deg: float = 0.0,
        roll_deg: float = 0.0,
        front_neg_z_rect: Rect | None = None,
        uv_tile_x: float = 1.0,
        uv_tile_y: float = 1.0,
        smooth: bool = False,
        margin: float = 0.005,
    ) -> None:
        """Add an oriented box centered at `(cx, cy, cz)` in Game Y-up with guaranteed outward normals.

        If `front_neg_z_rect` is given, the `-Z` front face uses that rect oriented upright
        left-to-right for a viewer standing at `-Z` looking toward `+Z` (`+X` left, `-X` right).
        """
        hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
        pos = (cx, cy, cz)

        def pt(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
            return xform_game(lx, ly, lz, pos=pos, yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg)

        def nrm_dir(nx: float, ny: float, nz: float) -> tuple[float, float, float]:
            return xform_game(nx, ny, nz, pos=(0.0, 0.0, 0.0), yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg)

        u_hi = min(1.0, max(0.05, uv_tile_x))
        v_hi = min(1.0, max(0.05, uv_tile_y))

        faces = [
            # Front (-Z) — upright left-to-right text orientation when viewed from -Z (+X is viewer's left!)
            (
                [pt(hx, -hy, -hz), pt(-hx, -hy, -hz), pt(-hx, hy, -hz), pt(hx, hy, -hz)],
                [(0.0, 1.0), (1.0, 1.0), (1.0, 0.0), (0.0, 0.0)] if front_neg_z_rect else [(0.0, v_hi), (u_hi, v_hi), (u_hi, 0.0), (0.0, 0.0)],
                front_neg_z_rect if front_neg_z_rect is not None else rect,
                nrm_dir(0.0, 0.0, -1.0),
            ),
            # Back (+Z)
            (
                [pt(-hx, -hy, hz), pt(hx, -hy, hz), pt(hx, hy, hz), pt(-hx, hy, hz)],
                [(0.0, v_hi), (u_hi, v_hi), (u_hi, 0.0), (0.0, 0.0)],
                rect,
                nrm_dir(0.0, 0.0, 1.0),
            ),
            # Left (-X)
            (
                [pt(-hx, -hy, -hz), pt(-hx, -hy, hz), pt(-hx, hy, hz), pt(-hx, hy, -hz)],
                [(0.0, v_hi), (u_hi, v_hi), (u_hi, 0.0), (0.0, 0.0)],
                rect,
                nrm_dir(-1.0, 0.0, 0.0),
            ),
            # Right (+X)
            (
                [pt(hx, -hy, hz), pt(hx, -hy, -hz), pt(hx, hy, -hz), pt(hx, hy, hz)],
                [(0.0, v_hi), (u_hi, v_hi), (u_hi, 0.0), (0.0, 0.0)],
                rect,
                nrm_dir(1.0, 0.0, 0.0),
            ),
            # Top (+Y)
            (
                [pt(-hx, hy, -hz), pt(-hx, hy, hz), pt(hx, hy, hz), pt(hx, hy, -hz)],
                [(0.0, v_hi), (0.0, 0.0), (u_hi, 0.0), (u_hi, v_hi)],
                rect,
                nrm_dir(0.0, 1.0, 0.0),
            ),
            # Bottom (-Y)
            (
                [pt(-hx, -hy, hz), pt(-hx, -hy, -hz), pt(hx, -hy, -hz), pt(hx, -hy, hz)],
                [(0.0, 0.0), (0.0, v_hi), (u_hi, v_hi), (u_hi, 0.0)],
                rect,
                nrm_dir(0.0, -1.0, 0.0),
            ),
        ]
        for pts, uvs, rct, nhint in faces:
            self.add_quad(mat_name, pts, uvs, rct, smooth=smooth, margin=margin, outward_hint_game=nhint)

    def add_lathe_sculpt(
        self,
        mat_name: str,
        rect: Rect,
        rings: int,
        segs: int,
        sculpt_fn: Callable[[float, float, float], tuple[float, float, float]],
        pos: Sequence[float] = (0.0, 0.0, 0.0),
        yaw_deg: float = 0.0,
        pitch_deg: float = 0.0,
        roll_deg: float = 0.0,
        scale: float | Sequence[float] = 1.0,
        smooth: bool = True,
        u_offset: float = 0.0,
        cap_poles: bool = True,
        margin: float = 0.006,
    ) -> None:
        """Build an organic sculpted closed/open surface from `(v_ring, u_seg)` grid.

        `sculpt_fn(u, v_top, theta) -> (lx, ly, lz)` in local Game Y-up, where:
          - `v_top = 0.0` is TOP pole, `v_top = 1.0` is BOTTOM pole.
          - `theta` sweeps `0 .. 2*pi` around local +Y (`x = r*cos(theta), z = r*sin(theta)`).
        Uses `segs + 1` seam-split UV columns so there is zero backward-UV wrap seam!
        """
        mi = self._mi(mat_name)
        grid: list[list[Any]] = []
        uv_grid: list[list[tuple[float, float]]] = []

        for ri in range(rings + 1):
            v_top = ri / float(rings)
            row_v = []
            row_uv = []
            for sj in range(segs + 1):
                u_frac = sj / float(segs)
                theta = (u_frac + u_offset) * 2.0 * math.pi
                # Evaluate exact periodic theta at sj == segs so seam positions are bit-identical
                if sj == segs:
                    theta = u_offset * 2.0 * math.pi
                lx, ly, lz = sculpt_fn(u_frac, v_top, theta)
                gx, gy, gz = xform_game(lx, ly, lz, pos=pos, yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg, scale=scale)
                row_v.append(self.bm.verts.new(g2b(gx, gy, gz)))
                row_uv.append(map_uv(u_frac, v_top, rect, margin=margin))
            grid.append(row_v)
            uv_grid.append(row_uv)

        # Connect quads with outward normal!
        # Let's check winding: as theta increases (0 -> pi/2), Game (x, z) moves from (+1,0) to (0,+1)
        # In Blender (x, -z, y): moves from (+1,0,y) to (0,-1,y) (CLOCKWISE viewed from Blender +Z!)
        # As ri increases (v_top 0 -> 1), y decreases (moves DOWN in Blender -Z).
        # Let d_s = v[ri, sj+1] - v[ri, sj] ≈ (0, -1, 0) at theta=0.
        # Let d_r = v[ri+1, sj] - v[ri, sj] ≈ (0, 0, -1) going downward.
        # d_s × d_r = (0,-1,0) × (0,0,-1) = (+1, 0, 0) = OUTWARD (+X)!!
        # Therefore `(v00, v01, v11, v10)` has exact OUTWARD normals!
        for ri in range(rings):
            for sj in range(segs):
                v00 = grid[ri][sj]
                v01 = grid[ri][sj + 1]
                v11 = grid[ri + 1][sj + 1]
                v10 = grid[ri + 1][sj]
                try:
                    f = self.bm.faces.new((v00, v01, v11, v10))
                except ValueError:
                    continue
                f.material_index = mi
                f.smooth = smooth
                f.loops[0][self.uv_layer].uv = uv_grid[ri][sj]
                f.loops[1][self.uv_layer].uv = uv_grid[ri][sj + 1]
                f.loops[2][self.uv_layer].uv = uv_grid[ri + 1][sj + 1]
                f.loops[3][self.uv_layer].uv = uv_grid[ri + 1][sj]

        if cap_poles:
            # Tiny non-degenerate pole caps (top facing +Y -> reversed(row 0), bottom facing -Y -> row rings)
            # Top cap normal should point Blender +Z: since sj goes CW from +Z, reversing goes CCW (+Z)!
            top_ring = grid[0][:segs]
            bot_ring = grid[rings][:segs]
            if len(top_ring) >= 3:
                try:
                    ft = self.bm.faces.new(list(reversed(top_ring)))
                    ft.material_index = mi
                    ft.smooth = smooth
                    for k, lp in enumerate(ft.loops):
                        ang = 2.0 * math.pi * k / len(top_ring)
                        lp[self.uv_layer].uv = map_uv(0.5 + 0.08 * math.cos(ang), 0.02 + 0.02 * math.sin(ang), rect, margin=margin)
                except ValueError:
                    pass
            if len(bot_ring) >= 3:
                try:
                    fb = self.bm.faces.new(list(bot_ring))
                    fb.material_index = mi
                    fb.smooth = smooth
                    for k, lp in enumerate(fb.loops):
                        ang = 2.0 * math.pi * k / len(bot_ring)
                        lp[self.uv_layer].uv = map_uv(0.5 + 0.08 * math.cos(ang), 0.98 - 0.02 * math.sin(ang), rect, margin=margin)
                except ValueError:
                    pass

    def add_swept_tube(
        self,
        mat_name: str,
        rect: Rect,
        spine_pts_local: Sequence[tuple[float, float, float]],
        segs: int,
        radius_fn: Callable[[float, float], tuple[float, float]],
        pos: Sequence[float] = (0.0, 0.0, 0.0),
        yaw_deg: float = 0.0,
        pitch_deg: float = 0.0,
        roll_deg: float = 0.0,
        scale: float | Sequence[float] = 1.0,
        smooth: bool = True,
        cap_ends: bool = True,
        margin: float = 0.006,
    ) -> None:
        """Sweep a custom cross-section along a 3D local Game Y-up spine curve.

        `radius_fn(t_along, theta) -> (rad_n, rad_b)` where `t_along` in `[0, 1]` maps to `v_top`,
        and `theta` in `[0, 2*pi)` maps to `u`. Uses parallel-transport frame so curves never twist!
        """
        mi = self._mi(mat_name)
        n_pts = len(spine_pts_local)
        if n_pts < 2:
            return

        # Convert spine points to transformed Blender vectors
        pts_b = [
            Vector(g2b(*xform_game(p[0], p[1], p[2], pos=pos, yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg, scale=scale)))
            for p in spine_pts_local
        ]
        # Estimate scalar scale factor for cross-section radii
        if isinstance(scale, (int, float)):
            rad_scale = float(scale)
        else:
            rad_scale = (abs(float(scale[0])) + abs(float(scale[1])) + abs(float(scale[2]))) / 3.0

        grid: list[list[Any]] = []
        uv_grid: list[list[tuple[float, float]]] = []
        prev_n: Vector | None = None

        for i, p in enumerate(pts_b):
            t_along = i / float(n_pts - 1)
            if i == 0:
                t_vec = pts_b[1] - pts_b[0]
            elif i == n_pts - 1:
                t_vec = pts_b[-1] - pts_b[-2]
            else:
                t1 = (pts_b[i] - pts_b[i - 1]).normalized()
                t2 = (pts_b[i + 1] - pts_b[i]).normalized()
                t_vec = t1 + t2
                if t_vec.length < 1e-6:
                    t_vec = t2
            if t_vec.length < 1e-8:
                t_vec = Vector((0.0, 0.0, 1.0))
            else:
                t_vec.normalize()

            if prev_n is None:
                ref = Vector((0.0, 0.0, 1.0)) if abs(t_vec.z) < 0.88 else Vector((1.0, 0.0, 0.0))
                n_vec = (ref - t_vec * ref.dot(t_vec)).normalized()
            else:
                n_vec = prev_n - t_vec * prev_n.dot(t_vec)
                if n_vec.length < 1e-6:
                    ref = Vector((0.0, 0.0, 1.0)) if abs(t_vec.z) < 0.88 else Vector((1.0, 0.0, 0.0))
                    n_vec = (ref - t_vec * ref.dot(t_vec)).normalized()
                else:
                    n_vec.normalize()
            prev_n = n_vec
            b_vec = t_vec.cross(n_vec).normalized()

            row_v = []
            row_uv = []
            for sj in range(segs + 1):
                u_frac = sj / float(segs)
                theta = 0.0 if sj == segs else u_frac * 2.0 * math.pi
                rn, rb = radius_fn(t_along, theta)
                offset = (n_vec * (rn * math.cos(theta)) + b_vec * (rb * math.sin(theta))) * rad_scale
                row_v.append(self.bm.verts.new(p + offset))
                row_uv.append(map_uv(u_frac, t_along, rect, margin=margin))
            grid.append(row_v)
            uv_grid.append(row_uv)

        # Check winding: at theta=0, d_s = +b_vec, d_t = +t_vec.
        # d_t × d_s = t_vec × b_vec = -n_vec (inward). So d_s × d_t = +n_vec (OUTWARD)!
        # Quad `(v[i, sj], v[i, sj+1], v[i+1, sj+1], v[i+1, sj])`:
        # edge1 = d_s (+b_vec), edge2 = d_t (+t_vec) -> cross = b_vec × t_vec = +n_vec?
        # Wait: t × n = b => n × b = t => b × t = n!! YES! +n_vec = OUTWARD!
        for i in range(n_pts - 1):
            for sj in range(segs):
                v00 = grid[i][sj]
                v01 = grid[i][sj + 1]
                v11 = grid[i + 1][sj + 1]
                v10 = grid[i + 1][sj]
                try:
                    f = self.bm.faces.new((v00, v01, v11, v10))
                except ValueError:
                    continue
                f.material_index = mi
                f.smooth = smooth
                f.loops[0][self.uv_layer].uv = uv_grid[i][sj]
                f.loops[1][self.uv_layer].uv = uv_grid[i][sj + 1]
                f.loops[2][self.uv_layer].uv = uv_grid[i + 1][sj + 1]
                f.loops[3][self.uv_layer].uv = uv_grid[i + 1][sj]

        if cap_ends:
            # Start cap normal should point -t_vec (since sj goes +b_vec around +t_vec, reversed points -t_vec)
            r_start = grid[0][:segs]
            r_end = grid[-1][:segs]
            try:
                f0 = self.bm.faces.new(list(reversed(r_start)))
                f0.material_index = mi
                f0.smooth = False
                for k, lp in enumerate(f0.loops):
                    a = 2.0 * math.pi * k / segs
                    lp[self.uv_layer].uv = map_uv(0.5 + 0.1 * math.cos(a), 0.04 + 0.02 * math.sin(a), rect, margin=margin)
            except ValueError:
                pass
            try:
                f1 = self.bm.faces.new(list(r_end))
                f1.material_index = mi
                f1.smooth = False
                for k, lp in enumerate(f1.loops):
                    a = 2.0 * math.pi * k / segs
                    lp[self.uv_layer].uv = map_uv(0.5 + 0.1 * math.cos(a), 0.96 - 0.02 * math.sin(a), rect, margin=margin)
            except ValueError:
                pass

    def add_thin_sheet(
        self,
        mat_name: str,
        rect: Rect,
        nu: int,
        nv: int,
        surf_fn: Callable[[float, float], tuple[float, float, float]],
        thickness: float = 0.0018,
        pos: Sequence[float] = (0.0, 0.0, 0.0),
        yaw_deg: float = 0.0,
        pitch_deg: float = 0.0,
        roll_deg: float = 0.0,
        scale: float | Sequence[float] = 1.0,
        smooth: bool = True,
        margin: float = 0.006,
    ) -> None:
        """Build a thin two-sided solid organic sheet (lettuce leaf, prosciutto ribbon, folded paper)."""
        mi = self._mi(mat_name)
        pts_top: list[list[Vector]] = []
        uvs: list[list[tuple[float, float]]] = []
        for iv in range(nv + 1):
            vv = iv / float(nv)
            row_p = []
            row_uv = []
            for iu in range(nu + 1):
                uu = iu / float(nu)
                lx, ly, lz = surf_fn(uu, vv)
                gx, gy, gz = xform_game(lx, ly, lz, pos=pos, yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg, scale=scale)
                row_p.append(Vector(g2b(gx, gy, gz)))
                row_uv.append(map_uv(uu, vv, rect, margin=margin))
            pts_top.append(row_p)
            uvs.append(row_uv)

        # Estimate vertex normals from grid finite differences for clean thickness offset
        top_verts: list[list[Any]] = []
        bot_verts: list[list[Any]] = []
        half_t = thickness * 0.5
        for iv in range(nv + 1):
            tv_row = []
            bv_row = []
            iv0 = max(0, iv - 1)
            iv1 = min(nv, iv + 1)
            for iu in range(nu + 1):
                iu0 = max(0, iu - 1)
                iu1 = min(nu, iu + 1)
                du = pts_top[iv][iu1] - pts_top[iv][iu0]
                dv = pts_top[iv1][iu] - pts_top[iv0][iu]
                n = du.cross(dv)
                if n.length < 1e-8:
                    n = Vector((0.0, 0.0, 1.0))
                else:
                    n.normalize()
                p = pts_top[iv][iu]
                tv_row.append(self.bm.verts.new(p + n * half_t))
                bv_row.append(self.bm.verts.new(p - n * half_t))
            top_verts.append(tv_row)
            bot_verts.append(bv_row)

        for iv in range(nv):
            for iu in range(nu):
                # Top face (+n)
                try:
                    ft = self.bm.faces.new((
                        top_verts[iv][iu],
                        top_verts[iv][iu + 1],
                        top_verts[iv + 1][iu + 1],
                        top_verts[iv + 1][iu],
                    ))
                    ft.material_index = mi
                    ft.smooth = smooth
                    ft.loops[0][self.uv_layer].uv = uvs[iv][iu]
                    ft.loops[1][self.uv_layer].uv = uvs[iv][iu + 1]
                    ft.loops[2][self.uv_layer].uv = uvs[iv + 1][iu + 1]
                    ft.loops[3][self.uv_layer].uv = uvs[iv + 1][iu]
                except ValueError:
                    pass
                # Bottom face (-n)
                try:
                    fb = self.bm.faces.new((
                        bot_verts[iv][iu],
                        bot_verts[iv + 1][iu],
                        bot_verts[iv + 1][iu + 1],
                        bot_verts[iv][iu + 1],
                    ))
                    fb.material_index = mi
                    fb.smooth = smooth
                    fb.loops[0][self.uv_layer].uv = uvs[iv][iu]
                    fb.loops[1][self.uv_layer].uv = uvs[iv + 1][iu]
                    fb.loops[2][self.uv_layer].uv = uvs[iv + 1][iu + 1]
                    fb.loops[3][self.uv_layer].uv = uvs[iv][iu + 1]
                except ValueError:
                    pass

    def add_cylinder_or_wedge(
        self,
        mat_name: str,
        side_rect: Rect,
        top_rect: Rect,
        cut_rect: Rect,
        radius: float,
        height: float,
        segs: int = 24,
        arc_start_deg: float = 0.0,
        arc_sweep_deg: float = 360.0,
        bulge: float = 0.0,
        pos: Sequence[float] = (0.0, 0.0, 0.0),
        yaw_deg: float = 0.0,
        pitch_deg: float = 0.0,
        roll_deg: float = 0.0,
        smooth_side: bool = True,
        margin: float = 0.006,
    ) -> None:
        """Build a cheese wheel (full or cut-wedge arc) with convex belly bulge & distinct side/top/cut UVs."""
        mi = self._mi(mat_name)
        is_full = arc_sweep_deg >= 359.5
        n_seg = max(4, int(round(segs * (arc_sweep_deg / 360.0))))
        # 5 vertical rings so cheese wheel edge has a soft organic rounded belly & slight crown bevel!
        v_levels = [
            (0.0, 0.94),
            (0.12, 1.0 + bulge * 0.55),
            (0.50, 1.0 + bulge),
            (0.88, 1.0 + bulge * 0.55),
            (1.0, 0.94),
        ]

        def xpt(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
            return xform_game(lx, ly, lz, pos=pos, yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg)

        rings_v: list[list[Any]] = []
        rings_uv: list[list[tuple[float, float]]] = []
        a0 = math.radians(arc_start_deg)
        a_span = math.radians(arc_sweep_deg)

        for vf, rf in v_levels:
            ly = vf * height
            row_v = []
            row_uv = []
            for sj in range(n_seg + 1):
                u_frac = sj / float(n_seg)
                ang = a0 if (is_full and sj == n_seg) else (a0 + u_frac * a_span)
                lx = radius * rf * math.cos(ang)
                lz = radius * rf * math.sin(ang)
                row_v.append(self.bm.verts.new(g2b(*xpt(lx, ly, lz))))
                row_uv.append(map_uv(u_frac, 1.0 - vf, side_rect, margin=margin))
            rings_v.append(row_v)
            rings_uv.append(row_uv)

        # Outer curved rind faces:
        # Note vf goes bottom (0) -> top (1), so rings_v[ri+1] is ABOVE rings_v[ri] (+Z in Blender).
        # At ang=0, increasing sj moves +z_game = -y_blender; ri+1 moves +z_blender.
        # (-y_b) × (+z_b) = (-x_b) inward! So reverse order `(v00, v10, v11, v01)` -> OUTWARD!
        for ri in range(len(v_levels) - 1):
            for sj in range(n_seg):
                v00 = rings_v[ri][sj]
                v01 = rings_v[ri][sj + 1]
                v11 = rings_v[ri + 1][sj + 1]
                v10 = rings_v[ri + 1][sj]
                try:
                    f = self.bm.faces.new((v00, v10, v11, v01))
                except ValueError:
                    continue
                f.material_index = mi
                f.smooth = smooth_side
                f.loops[0][self.uv_layer].uv = rings_uv[ri][sj]
                f.loops[1][self.uv_layer].uv = rings_uv[ri + 1][sj]
                f.loops[2][self.uv_layer].uv = rings_uv[ri + 1][sj + 1]
                f.loops[3][self.uv_layer].uv = rings_uv[ri][sj + 1]

        # Top (gently domed crown ring + center) & bottom cap fans
        c_top = self.bm.verts.new(g2b(*xpt(0.0, height * (1.03 + bulge * 0.25), 0.0)))
        c_bot = self.bm.verts.new(g2b(*xpt(0.0, 0.0, 0.0)))
        c_uv_t = map_uv(0.5, 0.5, top_rect, margin=margin)
        top_row = rings_v[-1]
        bot_row = rings_v[0]
        # Intermediate mid-dome ring on top for soft rounded cheese-wheel shoulder shading
        mid_top_v = []
        mid_top_uv = []
        for sj in range(n_seg + 1):
            ang = a0 if (is_full and sj == n_seg) else (a0 + (sj / float(n_seg)) * a_span)
            mid_top_v.append(self.bm.verts.new(g2b(*xpt(radius * 0.55 * math.cos(ang), height * (1.022 + bulge * 0.16), radius * 0.55 * math.sin(ang)))))
            mid_top_uv.append(map_uv(0.5 + 0.26 * math.cos(ang), 0.5 + 0.26 * math.sin(ang), top_rect, margin=margin))

        for sj in range(n_seg):
            ang0 = a0 + (sj / float(n_seg)) * a_span
            ang1 = a0 + ((sj + 1) / float(n_seg)) * a_span
            uv0 = map_uv(0.5 + 0.45 * math.cos(ang0), 0.5 + 0.45 * math.sin(ang0), top_rect, margin=margin)
            uv1 = map_uv(0.5 + 0.45 * math.cos(ang1), 0.5 + 0.45 * math.sin(ang1), top_rect, margin=margin)
            # Outer top bevel ring quad (+Y / +Z_bl)
            try:
                fq = self.bm.faces.new((mid_top_v[sj], mid_top_v[sj + 1], top_row[sj + 1], top_row[sj]))
                fq.material_index = mi
                fq.smooth = smooth_side
                fq.loops[0][self.uv_layer].uv = mid_top_uv[sj]
                fq.loops[1][self.uv_layer].uv = mid_top_uv[sj + 1]
                fq.loops[2][self.uv_layer].uv = uv1
                fq.loops[3][self.uv_layer].uv = uv0
            except ValueError:
                pass
            # Inner top crown triangle (+Y / +Z_bl)
            try:
                ft = self.bm.faces.new((c_top, mid_top_v[sj + 1], mid_top_v[sj]))
                ft.material_index = mi
                ft.smooth = smooth_side
                ft.loops[0][self.uv_layer].uv = c_uv_t
                ft.loops[1][self.uv_layer].uv = mid_top_uv[sj + 1]
                ft.loops[2][self.uv_layer].uv = mid_top_uv[sj]
            except ValueError:
                pass
            # Bottom triangle (-Y / -Z_bl): (c_bot, bot_row[sj], bot_row[sj+1])
            try:
                fb = self.bm.faces.new((c_bot, bot_row[sj], bot_row[sj + 1]))
                fb.material_index = mi
                fb.smooth = False
                fb.loops[0][self.uv_layer].uv = c_uv_t
                fb.loops[1][self.uv_layer].uv = uv0
                fb.loops[2][self.uv_layer].uv = uv1
            except ValueError:
                pass

        # If cut wheel / wedge, add the two crisp interior cut-cheese paste faces with verified OUTWARD normals!
        if not is_full:
            c_mid_v = [self.bm.verts.new(g2b(*xpt(0.0, vf * height, 0.0))) for vf, _ in v_levels]
            # Cut face at ang = a0 (normal points toward -ang, i.e., OUTWARD from cheese!)
            for ri in range(len(v_levels) - 1):
                vf0 = v_levels[ri][0]
                vf1 = v_levels[ri + 1][0]
                try:
                    f_a = self.bm.faces.new((c_mid_v[ri], c_mid_v[ri + 1], rings_v[ri + 1][0], rings_v[ri][0]))
                    f_a.material_index = mi
                    f_a.smooth = False
                    f_a.loops[0][self.uv_layer].uv = map_uv(0.0, 1.0 - vf0, cut_rect, margin=margin)
                    f_a.loops[1][self.uv_layer].uv = map_uv(0.0, 1.0 - vf1, cut_rect, margin=margin)
                    f_a.loops[2][self.uv_layer].uv = map_uv(1.0, 1.0 - vf1, cut_rect, margin=margin)
                    f_a.loops[3][self.uv_layer].uv = map_uv(1.0, 1.0 - vf0, cut_rect, margin=margin)
                except ValueError:
                    pass
                # Cut face at ang = a0 + a_span (normal points toward +ang, OUTWARD from cheese!)
                try:
                    f_b = self.bm.faces.new((c_mid_v[ri], rings_v[ri][n_seg], rings_v[ri + 1][n_seg], c_mid_v[ri + 1]))
                    f_b.material_index = mi
                    f_b.smooth = False
                    f_b.loops[0][self.uv_layer].uv = map_uv(0.0, 1.0 - vf0, cut_rect, margin=margin)
                    f_b.loops[1][self.uv_layer].uv = map_uv(1.0, 1.0 - vf0, cut_rect, margin=margin)
                    f_b.loops[2][self.uv_layer].uv = map_uv(1.0, 1.0 - vf1, cut_rect, margin=margin)
                    f_b.loops[3][self.uv_layer].uv = map_uv(0.0, 1.0 - vf1, cut_rect, margin=margin)
                except ValueError:
                    pass
            # Close tiny top dome slit above c_mid_v[-1] on both cut faces
            try:
                ft_a = self.bm.faces.new((c_mid_v[-1], c_top, mid_top_v[0], rings_v[-1][0]))
                ft_a.material_index = mi
                ft_a.smooth = False
                for lp, uv_c in zip(ft_a.loops, [(0.0, 0.1), (0.0, 0.0), (0.5, 0.0), (1.0, 0.1)]):
                    lp[self.uv_layer].uv = map_uv(uv_c[0], uv_c[1], cut_rect, margin=margin)
            except ValueError:
                pass
            try:
                ft_b = self.bm.faces.new((c_mid_v[-1], rings_v[-1][n_seg], mid_top_v[n_seg], c_top))
                ft_b.material_index = mi
                ft_b.smooth = False
                for lp, uv_c in zip(ft_b.loops, [(0.0, 0.1), (1.0, 0.1), (0.5, 0.0), (0.0, 0.0)]):
                    lp[self.uv_layer].uv = map_uv(uv_c[0], uv_c[1], cut_rect, margin=margin)
            except ValueError:
                pass

    def to_object(self, name: str) -> Any:
        # IMPORTANT: Do NOT call `bmesh.ops.recalc_face_normals` blindly across UV-split open shells!
        # Every primitive constructs mathematically verified outward CCW winding directly.
        self.bm.normal_update()
        mesh = bpy.data.meshes.new(name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for mat in self.materials:
            mesh.materials.append(mat)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj


# ==============================================================================
# Shared Weathered Cedar Produce Crate Builder (0.56 m x 0.16 m x 0.38 m)
# ==============================================================================

CEDAR_PLANKS_RECT: Rect = (0.00, 0.00, 1.00, 0.74)
CEDAR_POSTS_RECT: Rect = (0.00, 0.76, 0.54, 1.00)
CEDAR_METAL_RECT: Rect = (0.56, 0.76, 1.00, 1.00)


def add_weathered_cedar_crate(
    builder: UVMeshBuilder,
    cedar_mat: str,
    produce_mat: str,
    chalk_rect: Rect,
    has_center_divider: bool = False,
) -> dict[str, float]:
    """Build a crisp slatted weathered cedar produce crate (`0.56 x 0.16 x 0.38 m`)
    centered at `(0, 0)` with base at `y = 0.0` and angled chalkboard price tag clip facing `-Z`.

    Returns interior bounds dict `{x0, x1, z0, z1, y_floor, y_rim}` for organic produce heaping.
    """
    W, H, D = 0.56, 0.16, 0.38
    hw, hd = W * 0.5, D * 0.5
    slat_t = 0.011

    # 2 underside wooden runners/skids so crate sits cleanly at y = 0.0
    for sx in (-hw + 0.055, hw - 0.055):
        builder.add_box(cedar_mat, sx, 0.005, 0.0, 0.032, 0.010, D - 0.02, CEDAR_POSTS_RECT)

    # 4 slatted bottom deck planks (y = 0.010 .. 0.022)
    n_bot = 4
    bot_span = D - 0.028
    bot_w = (bot_span / n_bot) - 0.008
    for i in range(n_bot):
        bz = -bot_span * 0.5 + (i + 0.5) * (bot_span / n_bot)
        builder.add_box(cedar_mat, 0.0, 0.016, bz, W - 0.024, 0.012, bot_w, CEDAR_PLANKS_RECT, uv_tile_y=0.33)

    # 4 solid vertical cedar corner posts (inside slats)
    post_w = 0.028
    for px in (-hw + slat_t + post_w * 0.5, hw - slat_t - post_w * 0.5):
        for pz in (-hd + slat_t + post_w * 0.5, hd - slat_t - post_w * 0.5):
            builder.add_box(cedar_mat, px, 0.010 + (H - 0.012) * 0.5, pz, post_w, H - 0.012, post_w, CEDAR_POSTS_RECT)

    # 3 horizontal front (-Z) and back (+Z) cedar slats with authentic harvest-crate air gaps
    slat_ys = [(0.034, 0.038), (0.084, 0.038), (0.136, 0.040)]
    for idx, (sy_c, sh) in enumerate(slat_ys):
        v0 = idx * 0.24
        slat_r: Rect = (0.00, v0, 1.00, v0 + 0.24)
        for sz_sign in (-1.0, 1.0):
            cz = sz_sign * (hd - slat_t * 0.5)
            builder.add_box(cedar_mat, 0.0, sy_c, cz, W, sh, slat_t, slat_r)
            # Tiny forged dark-iron brads at corner posts
            for bx in (-hw + 0.025, hw - 0.025):
                builder.add_box(
                    cedar_mat, bx, sy_c, sz_sign * (hd + 0.0012),
                    0.005, 0.005, 0.0025, CEDAR_METAL_RECT,
                )

    # 3 horizontal left (-X) & right (+X) end slats (top end slat split slightly for carry-handle notch!)
    for idx, (sy_c, sh) in enumerate(slat_ys):
        v0 = idx * 0.24
        slat_r = (0.00, v0, 0.72, v0 + 0.24)
        for sx_sign in (-1.0, 1.0):
            cx = sx_sign * (hw - slat_t * 0.5)
            if idx == 2:
                # Top end rail with recessed center carry-handle cutout
                for side_z in (-1.0, 1.0):
                    builder.add_box(
                        cedar_mat, cx, sy_c, side_z * (hd - 0.072),
                        slat_t, sh, 0.122, slat_r,
                    )
                # Lower thin handle lip under the notch
                builder.add_box(cedar_mat, cx, sy_c - 0.011, 0.0, slat_t, 0.016, 0.116, slat_r)
            else:
                builder.add_box(cedar_mat, cx, sy_c, 0.0, slat_t, sh, D - 2.0 * slat_t, slat_r)

    if has_center_divider:
        # Interior cedar divider board splitting crate into left & right compartments
        builder.add_box(cedar_mat, 0.0, 0.088, 0.0, 0.012, 0.132, D - 0.026, CEDAR_POSTS_RECT)

    # Sloped interior display riser deck (how real specialty grocers display overflowing mounds without dark holes!)
    # Recessed nicely behind front slats so real produce fills the front slat gaps while rising tall toward the rear!
    builder.add_box(
        cedar_mat, 0.0, 0.056, 0.025,
        W - 0.068, 0.014, D - 0.090, CEDAR_POSTS_RECT,
        pitch_deg=11.0,
    )

    # Real 3D warm-cedar wooden-framed chalkboard price sign (matching target-05-produce-deli.jpg!)
    # Perched cleanly above the rear-center lip tilted 16° toward the shopper (-Z) so the overflowing fruit mound
    # in front is 100% unobstructed while the crisp white chalk price sign reads cleanly above it!
    sign_x = 0.0
    sign_z = hd - 0.032  # sits strictly inside crate Z bounds (+0.158), supported off rear top rail!
    sign_cy = H + 0.098
    pitch_s = 16.0
    card_w, card_h, card_t = 0.156, 0.094, 0.007
    frame_b = 0.010  # 10 mm warm natural honey-cedar picture-frame molding!

    # Cedar rear mounting cleat connecting frame cleanly to rear top slat
    builder.add_box(cedar_mat, sign_x, H + 0.026, hd - 0.020, 0.044, 0.062, 0.016, CEDAR_POSTS_RECT)

    # Slate chalkboard tablet facing -Z (white chalk typography on matte slate)
    builder.add_box(
        produce_mat,
        sign_x, sign_cy, sign_z,
        card_w, card_h, card_t,
        rect=(chalk_rect[0], chalk_rect[1], chalk_rect[0] + 0.03, chalk_rect[1] + 0.03),
        front_neg_z_rect=chalk_rect,
        pitch_deg=pitch_s,
        margin=0.002,
    )

    # 4 real 3D warm honey-cedar timber frame rails surrounding the chalkboard (top, bottom, left, right)
    def _frame_piece(lx: float, ly: float, lz: float, sx: float, sy: float, sz: float) -> None:
        px, py, pz = xform_game(lx, ly, lz, pos=(sign_x, sign_cy, sign_z), pitch_deg=pitch_s)
        builder.add_box(cedar_mat, px, py, pz, sx, sy, sz, CEDAR_POSTS_RECT, pitch_deg=pitch_s)

    fw_tot = card_w + 2.0 * frame_b
    fh_tot = card_h + 2.0 * frame_b
    ft_d = card_t + 0.005
    _frame_piece(0.0,  (card_h + frame_b) * 0.5, -0.001, fw_tot, frame_b, ft_d)  # top cedar rail
    _frame_piece(0.0, -(card_h + frame_b) * 0.5, -0.001, fw_tot, frame_b, ft_d)  # bottom cedar rail
    _frame_piece(-(card_w + frame_b) * 0.5, 0.0, -0.001, frame_b, card_h, ft_d)  # left cedar stile
    _frame_piece( (card_w + frame_b) * 0.5, 0.0, -0.001, frame_b, card_h, ft_d)  # right cedar stile
    # Cedar back panel behind slate so sign looks finished from back side too!
    _frame_piece(0.0, 0.0, card_t * 0.5 + 0.002, fw_tot - 0.004, fh_tot - 0.004, 0.004)

    return {
        "x0": -hw + slat_t + 0.016,
        "x1": hw - slat_t - 0.016,
        "z0": -hd + slat_t + 0.016,
        "z1": hd - slat_t - 0.016,
        "y_floor": 0.022,
        "y_rim": H,
    }


# ==============================================================================
# GLB Binary Inspection, UV0 Export & Provenance Generation
# ==============================================================================

def inspect_glb_strict(glb_path: Path) -> dict[str, Any]:
    """Parse GLB binary, verifying TEXCOORD_0 on every primitive, zero embedded images, bounds & tris."""
    raw = glb_path.read_bytes()
    magic, version, length = struct.unpack_from("<4sII", raw, 0)
    if magic != b"glTF" or version != 2:
        raise ValueError(f"{glb_path}: invalid glTF 2.0 header")

    offset = 12
    doc: dict[str, Any] = {}
    bin_blob = b""
    while offset + 8 <= len(raw):
        chunk_len, chunk_type = struct.unpack_from("<I4s", raw, offset)
        chunk_data = raw[offset + 8:offset + 8 + chunk_len]
        if chunk_type == b"JSON":
            doc = json.loads(chunk_data.decode("utf-8"))
        elif chunk_type == b"BIN\x00":
            bin_blob = chunk_data
        offset += 8 + chunk_len

    images = doc.get("images", [])
    if len(images) != 0:
        raise ValueError(f"{glb_path}: expected 0 embedded images, found {len(images)}")

    accessors = doc.get("accessors", [])
    buffer_views = doc.get("bufferViews", [])
    meshes = doc.get("meshes", [])
    materials = [m.get("name", "") for m in doc.get("materials", [])]

    total_tris = 0
    total_verts = 0
    mn = [math.inf, math.inf, math.inf]
    mx = [-math.inf, -math.inf, -math.inf]

    for m in meshes:
        for prim in m.get("primitives", []):
            attrs = prim.get("attributes", {})
            if "POSITION" not in attrs:
                raise ValueError(f"{glb_path}: primitive missing POSITION")
            if "TEXCOORD_0" not in attrs:
                raise ValueError(f"{glb_path}: primitive missing TEXCOORD_0 (required by cook_glb_with_uv0)")
            pos_acc = accessors[attrs["POSITION"]]
            nv = int(pos_acc["count"])
            total_verts += nv
            if "indices" in prim:
                total_tris += int(accessors[prim["indices"]]["count"]) // 3
            else:
                total_tris += nv // 3
            if "min" in pos_acc and "max" in pos_acc:
                for k in range(3):
                    mn[k] = min(mn[k], float(pos_acc["min"][k]))
                    mx[k] = max(mx[k], float(pos_acc["max"][k]))
            else:
                # Read binary buffer directly
                bv = buffer_views[pos_acc["bufferView"]]
                off = int(bv.get("byteOffset", 0)) + int(pos_acc.get("byteOffset", 0))
                stride = int(bv.get("byteStride", 12))
                for i in range(nv):
                    px, py, pz = struct.unpack_from("<fff", bin_blob, off + i * stride)
                    mn[0] = min(mn[0], px); mx[0] = max(mx[0], px)
                    mn[1] = min(mn[1], py); mx[1] = max(mx[1], py)
                    mn[2] = min(mn[2], pz); mx[2] = max(mx[2], pz)

    bounds = [[round(v, 4) for v in mn], [round(v, 4) for v in mx]]
    return {
        "bytes": len(raw),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "triangles": total_tris,
        "vertices": total_verts,
        "materials": materials,
        "bounds_m": bounds,
    }


def export_fresh_glb(
    name: str,
    obj: Any,
    textures_meta: list[dict[str, Any]],
    source_script: str,
    out_dir: Path = OUT_DIR,
) -> dict[str, Any]:
    """Snap bottom center precisely to `(x_mid=0, y_min=0, z_mid=0)` if needed?
    Preserves authored X/Z centering and enforces exact `min_y == 0.0`, exports clean GLB
    with `TEXCOORD_0` and zero embedded textures, and writes `<name>.provenance.json`."""
    out_dir = Path(out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    glb_path = out_dir / f"{name}.glb"

    # Guarantee UV layer exists on object mesh
    if not obj.data.uv_layers:
        obj.data.uv_layers.new(name="UVMap")

    # Enforce exact bottom at Blender Z = 0.0 (Game Y = 0.0)
    min_bz = min(v.co.z for v in obj.data.vertices)
    if abs(min_bz) > 1e-5:
        for v in obj.data.vertices:
            v.co.z -= min_bz
        obj.data.update()

    # Ensure zero linked textures remain on Principled BSDF so glTF writes exact scalar factors
    for mat in obj.data.materials:
        if mat is None or not mat.node_tree:
            continue
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if bsdf is None:
            continue
        for sock_name in ("Base Color", "Roughness", "Metallic", "Alpha", "Normal", "Emission Color"):
            sock = bsdf.inputs.get(sock_name)
            if sock is not None and sock.is_linked:
                for link in list(sock.links):
                    mat.node_tree.links.remove(link)
        bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)

    obj.name = name
    obj.data.name = name
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    props = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    desired = {
        "filepath": str(glb_path),
        "export_format": "GLB",
        "use_selection": True,
        "export_yup": True,
        "export_apply": True,
        "export_materials": "EXPORT",
        "export_normals": True,
        "export_texcoords": True,
        "export_tangents": False,
        "export_colors": False,
        "export_attributes": False,
        "export_animations": False,
        "export_extras": False,
        "export_cameras": False,
        "export_lights": False,
        "export_image_format": "NONE",
    }
    bpy.ops.export_scene.gltf(**{k: v for k, v in desired.items() if k in props})

    info = inspect_glb_strict(glb_path)
    # Verify every material listed in textures_meta exists in exported GLB
    for tm in textures_meta:
        if tm["material"] not in info["materials"]:
            raise ValueError(
                f"{name}.glb: texture spec material '{tm['material']}' not in exported GLB materials {info['materials']}"
            )

    pub = (REPO_ROOT / "public").resolve()
    try:
        url = "/" + glb_path.relative_to(pub).as_posix()
    except ValueError:
        url = f"{URL_PREFIX}/{glb_path.name}"

    prov = {
        "url": url,
        "bytes": info["bytes"],
        "sha256": info["sha256"],
        "bounds_m": info["bounds_m"],
        "bounds": info["bounds_m"],
        "triangles": info["triangles"],
        "license": "MIT",
        "attribution": "Earth Online contributors.",
        "source": f"Original Blender glTF 2.0 model generated by {source_script}",
        "textures": textures_meta,
    }
    # Name Overpass (and the weights lettered) when a price tag or flag is in its maps
    import fresh_texlib as _tex  # noqa: WPS433 (also puts `market_fonts` on the path)
    import market_fonts as _mf  # noqa: WPS433

    weights = sorted({w for tm in textures_meta for w in _tex.FONT_USE.get(tm["albedo"]["url"], ())})
    if weights:
        prov["components"] = [_mf.provenance_component(
            weights, used="the price tag and flag lettering rasterised into its texture maps",
        )]
    prov_path = out_dir / f"{name}.provenance.json"
    prov_path.write_text(json.dumps(prov, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return {
        "name": name,
        "glb": str(glb_path),
        "provenance": str(prov_path),
        "triangles": info["triangles"],
        "bounds_m": info["bounds_m"],
        "materials": info["materials"],
    }
