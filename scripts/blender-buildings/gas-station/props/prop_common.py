"""Shared geometry, UV0 cylindrical/box mapping, standalone GLB export & Cycles
preview helpers for the Fogline standalone photoreal Blender prop library
(`scripts/blender-buildings/gas-station/props/`).

Every prop module builds its mesh in local game coordinates about the origin
(`Y = 0` at resting ground contact) using authored UV0 coordinates on
`gas-uv-props-litter` and `gas-uv-props-service`, so each asset can be:
  1. Exported standalone as a verified glTF 2.0 `.glb` (`--export path.glb`),
  2. Rendered up close in a Blender Cycles 3-point studio (`build_props_library.py`), and
  3. Instanced directly into `parts_aging.py` / `gas-station.glb` with zero drift.
"""

from __future__ import annotations

import argparse
import math
import sys
from pathlib import Path
from typing import Any, Callable, Sequence

PROPS_DIR = Path(__file__).resolve().parent
STATION_DIR = PROPS_DIR.parent
if str(STATION_DIR) not in sys.path:
    sys.path.insert(0, str(STATION_DIR))

import bmesh  # noqa: E402
import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import gas_common as gc  # noqa: E402
import market_common as mc  # noqa: E402
import tex_props as TP  # noqa: E402

TEX_DIR = gc.STATION_DIR / "textures"


def box(name: str, x0: float, y0: float, z0: float, x1: float, y1: float, z1: float, mat, bevel: float = 0.0, segs: int = 1):
    return mc.add_box(name, x0, y0, z0, x1, y1, z1, mat=mat, bevel=bevel, bevel_segments=segs)


def cyl(name: str, cx: float, y0: float, cz: float, r: float, h: float, mat, segs: int = 20, axis: str = "Y", r_top: float | None = None, smooth: bool = True):
    return mc.add_cylinder(name, cx, y0, cz, r, r if r_top is None else r_top, h, segments=segs, mat=mat, axis=axis, smooth=smooth)


def add_uv_loft(
    name: str,
    rings: Sequence[Sequence[tuple[float, float, float]]],
    mat,
    uv_box: tuple[float, float, float, float],
    v_fracs: Sequence[float] | None = None,
    cap_bottom: bool = False,
    cap_top: bool = False,
    smooth: bool = True,
    flip_u: bool = True,
) -> Any:
    """Loft a sequence of closed rings `(x, y, z)` in game space with seamless UV0 wrap.

    `rings[0]` maps to `v_bot` (bottom of `uv_box`) and `rings[-1]` maps to `v_top`
    (top of `uv_box`), unless `v_fracs` overrides the per-ring `v` in `[0, 1]`.
    `flip_u=True` runs U from `u1 -> u0` so text wrapped around standard XZ `(cos, sin)`
    rings reads cleanly left-to-right from the outside.
    """
    u0, vb, u1, vt = uv_box
    n_rings = len(rings)
    segs = len(rings[0])
    if v_fracs is None:
        v_fracs = [i / max(1, n_rings - 1) for i in range(n_rings)]

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    v_rows = [[bm.verts.new(Vector(mc.g2b(*pt))) for pt in ring] for ring in rings]

    for ri in range(n_rings - 1):
        ra = v_rows[ri]
        rb = v_rows[ri + 1]
        va = vb + (vt - vb) * v_fracs[ri]
        vb_ = vb + (vt - vb) * v_fracs[ri + 1]
        for si in range(segs):
            sj = (si + 1) % segs
            fa = si / float(segs)
            fb = (si + 1) / float(segs)
            if flip_u:
                ua = u1 - (u1 - u0) * fa
                ub = u1 - (u1 - u0) * fb
            else:
                ua = u0 + (u1 - u0) * fa
                ub = u0 + (u1 - u0) * fb
            f = bm.faces.new((ra[si], ra[sj], rb[sj], rb[si]))
            for loop, uv in zip(f.loops, ((ua, va), (ub, va), (ub, vb_), (ua, vb_))):
                loop[uv_layer].uv = uv

    if cap_bottom:
        f_b = bm.faces.new(list(reversed(v_rows[0])))
        uv_c = ((u0 + u1) * 0.5, vb + (vt - vb) * 0.04)
        for loop in f_b.loops:
            loop[uv_layer].uv = uv_c
    if cap_top:
        f_t = bm.faces.new(v_rows[-1])
        uv_c = ((u0 + u1) * 0.5, vt - (vt - vb) * 0.04)
        for loop in f_t.loops:
            loop[uv_layer].uv = uv_c

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return mc._create_bmesh_object(name, bm, mat=mat, smooth=smooth, recalc_normals=False)


def add_uv_quad_local(
    name: str,
    pts: Sequence[tuple[float, float, float]],
    mat,
    uv_box: tuple[float, float, float, float],
    smooth: bool = False,
) -> Any:
    """Single UV0 quad in local game coords ordered `[BL, BR, TR, TL]`."""
    u0, vb, u1, vt = uv_box
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    vs = [bm.verts.new(Vector(mc.g2b(*pt))) for pt in pts]
    f = bm.faces.new(vs)
    for loop, uv in zip(f.loops, ((u0, vb), (u1, vb), (u1, vt), (u0, vt))):
        loop[uv_layer].uv = uv
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return mc._create_bmesh_object(name, bm, mat=mat, smooth=smooth, recalc_normals=False)


def bind_cycles_pbr_textures(p: dict[str, Any], tex_dir: Path | None = None) -> None:
    """Wire the generated PNG albedo/normal/ORM maps into Cycles shader nodes for studio previews.

    Only called during standalone Cycles studio previews (never during glTF export, which
    keeps `images == 0` and loads external verified PNGs via `gas-station.provenance.json`).
    """
    tdir = tex_dir or TEX_DIR
    mapping = (
        ("uv_props_litter", "props-litter"),
        ("uv_props_service", "props-service"),
        ("uv_station_aging", "station-aging"),
    )
    for key, stem in mapping:
        mat = p.get(key)
        if mat is None or not mat.use_nodes:
            continue
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf is None:
            continue
        def _find_tex(suffix: str) -> Path | None:
            for ext in (".jpg", ".png"):
                cand = tdir / f"{stem}_{suffix}{ext}"
                if cand.is_file():
                    return cand
            return None

        alb_p = _find_tex("albedo")
        nrm_p = _find_tex("normal")
        orm_p = _find_tex("orm")
        if alb_p is not None:
            tex_a = nt.nodes.new("ShaderNodeTexImage")
            tex_a.image = bpy.data.images.load(str(alb_p), check_existing=True)
            tex_a.image.colorspace_settings.name = "sRGB"
            nt.links.new(tex_a.outputs["Color"], bsdf.inputs["Base Color"])
        if orm_p is not None:
            tex_o = nt.nodes.new("ShaderNodeTexImage")
            tex_o.image = bpy.data.images.load(str(orm_p), check_existing=True)
            tex_o.image.colorspace_settings.name = "Non-Color"
            sep = nt.nodes.new("ShaderNodeSeparateColor")
            nt.links.new(tex_o.outputs["Color"], sep.inputs["Color"])
            nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
            nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
        if nrm_p is not None:
            tex_n = nt.nodes.new("ShaderNodeTexImage")
            tex_n.image = bpy.data.images.load(str(nrm_p), check_existing=True)
            tex_n.image.colorspace_settings.name = "Non-Color"
            nmap = nt.nodes.new("ShaderNodeNormalMap")
            nmap.inputs["Strength"].default_value = 0.85
            nt.links.new(tex_n.outputs["Color"], nmap.inputs["Color"])
            nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])


def place_all(objs: Sequence[Any], loc: tuple[float, float, float], yaw_deg: float = 0.0, pitch_deg: float = 0.0, roll_deg: float = 0.0) -> list[Any]:
    out = []
    for o in objs:
        if o is None:
            continue
        gc.place(o, loc, yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg)
        out.append(o)
    return out


def standalone_cli(prop_name: str, builder: Callable[[str, dict[str, Any]], list[Any]]) -> None:
    """Standard standalone CLI for exporting one photoreal prop as a glTF 2.0 `.glb`."""
    import materials

    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(description=f"Standalone Blender builder for {prop_name}.")
    ap.add_argument("--export", required=True, help="Output .glb path")
    args = ap.parse_args(argv)

    mc.reset_scene()
    pal = materials.palette()
    objs = builder(prop_name, pal)
    joined = gc.join(objs, prop_name)
    out_p = Path(args.export).resolve()
    out_p.parent.mkdir(parents=True, exist_ok=True)
    gc.export_glb(out_p, [joined])
    print(f"[{prop_name}] exported {out_p} ({gc.triangle_count([joined])} tris)")
