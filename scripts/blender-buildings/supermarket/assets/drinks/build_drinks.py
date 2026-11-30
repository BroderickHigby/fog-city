#!/usr/bin/env python3
"""Headless Blender 5.x builder for all 10 standalone AAA Bay Market beverage & dairy GLBs.

Run via headless Blender:
  "$BLENDER" --background --factory-startup \
      --python-exit-code 1 --python scripts/blender-buildings/supermarket/assets/drinks/build_drinks.py

Exports under `public/assets/buildings/supermarket/goods/drinks/`:
  1. water-bottle-500ml.glb      + .provenance.json
  2. sparkling-glass-750ml.glb   + .provenance.json
  3. soda-can-citrus.glb         + .provenance.json
  4. soda-can-cola.glb           + .provenance.json
  5. soda-can-berry.glb          + .provenance.json
  6. milk-jug-halfgal.glb        + .provenance.json
  7. oat-carton-original.glb     + .provenance.json
  8. oj-carton-fresh.glb         + .provenance.json
  9. kombucha-480ml.glb          + .provenance.json
 10. yogurt-cup.glb              + .provenance.json

Asset Contract:
  - Game Y-up via `export_yup=True` (authored in Blender Z-up via `g2b(gx, gy, gz) = (gx, -gz, gy)`).
  - Origin at bottom center `(0.0, 0.0, 0.0)`, front hero label facing `-Z`.
  - Every mesh primitive exports valid `TEXCOORD_0` (required by `eo_assets::glb::cook_glb_with_uv0`).
  - Zero linked textures on Principled BSDF during export (`export_image_format="NONE"`);
    external 512x512 RGBA8 PBR sets are bound via `<name>.provenance.json` (`textures[]`).
"""

from __future__ import annotations

import hashlib
import json
import math
import struct
import sys
from pathlib import Path
from typing import Any, Callable, Sequence

import bpy  # type: ignore
import bmesh  # type: ignore
from mathutils import Matrix, Vector  # type: ignore

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import uv_layout as uvl  # noqa: E402

if str(THIS_DIR.parents[1]) not in sys.path:
    sys.path.insert(0, str(THIS_DIR.parents[1]))

import market_fonts as mf  # noqa: E402

REPO_ROOT = THIS_DIR.parents[4]
OUT_DIR = REPO_ROOT / "public" / "assets" / "buildings" / "supermarket" / "goods" / "drinks"
URL_PREFIX = "/assets/buildings/supermarket/goods/drinks"


# ==============================================================================
# Coordinate, Material, and Export Helpers
# ==============================================================================

def g2b(gx: float, gy: float, gz: float) -> tuple[float, float, float]:
    """Game Y-up -> Blender Z-up (orientation-preserving rotation, det = +1)."""
    return (float(gx), -float(gz), float(gy))


def clear_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(
    name: str,
    base_color: tuple[float, float, float, float] = (1.0, 1.0, 1.0, 1.0),
    roughness: float = 0.5,
    metallic: float = 0.0,
    blend: bool = False,
    double_sided: bool = False,
):
    """Create a clean glTF-compatible Principled BSDF material (no linked image nodes)."""
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf is None:
        bsdf = mat.node_tree.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (
        float(base_color[0]),
        float(base_color[1]),
        float(base_color[2]),
        1.0,
    )
    bsdf.inputs["Roughness"].default_value = float(roughness)
    bsdf.inputs["Metallic"].default_value = float(metallic)
    if "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = float(base_color[3])
    if blend:
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
        if hasattr(mat, "surface_render_method"):
            mat.surface_render_method = "BLENDED"
    else:
        if hasattr(mat, "blend_method"):
            mat.blend_method = "OPAQUE"
    mat.use_backface_culling = not bool(double_sided)
    return mat


def _ensure_uv_layer(bm) -> Any:
    uv = bm.loops.layers.uv.active
    if uv is None:
        uv = bm.loops.layers.uv.new("UVMap")
    return uv


def finish_bmesh_object(name: str, bm, mat, smooth: bool = True):
    """Finalize a BMesh into a Blender object with smooth/flat shading and guaranteed UVMap."""
    _ensure_uv_layer(bm)
    bm.normal_update()
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    else:
        mesh.polygons.foreach_set("use_smooth", [False] * len(mesh.polygons))
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if mat is not None:
        obj.data.materials.append(mat)
    return obj


def join_objects(objs: Sequence[Any], name: str):
    """Join mesh objects cleanly while preserving material slots and UVs."""
    meshes = [o for o in objs if o is not None and o.type == "MESH" and len(o.data.polygons) > 0]
    if not meshes:
        raise RuntimeError(f"join_objects({name}): empty object list")
    if len(meshes) == 1:
        meshes[0].name = name
        meshes[0].data.name = name
        return meshes[0]
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = name
    joined.data.name = name
    return joined


# ==============================================================================
# Sculpted UV-Mapped BMesh Primitives (Front = -Z, u = 0.50 centered on -Z!)
# ==============================================================================

def add_lathe_uv(
    bm,
    uv_layer,
    profile_ry: Sequence[tuple[float, float]],
    segs: int,
    uv_box: tuple[float, float, float, float],
    cx: float = 0.0,
    cz: float = 0.0,
    radius_mod: Callable[[float, float, float], float] | None = None,
    cap_bottom_uv: tuple[float, float, float, float] | None = None,
    cap_top_uv: tuple[float, float, float, float] | None = None,
    v_by_arclen: bool = True,
    mat_index: int = 0,
    u_offset: float = 0.0,
) -> None:
    """Revolve `profile_ry = [(r, y), ...]` (bottom-to-top) around `(cx, y, cz)` with
    seamless smooth normals and per-loop cylindrical UVs where `u = 0.50` faces `-Z`
    and `u` increases left-to-right for a viewer facing `-Z`.
    """
    n_rings = len(profile_ry)
    assert n_rings >= 2
    u0, v0, u1, v1 = uv_box

    # Compute normalized arc-length parameter t in [0 (bottom) .. 1 (top)]
    if v_by_arclen:
        cum = [0.0]
        for i in range(1, n_rings):
            dr = profile_ry[i][0] - profile_ry[i - 1][0]
            dy = profile_ry[i][1] - profile_ry[i - 1][1]
            cum.append(cum[-1] + math.hypot(dr, dy))
        total = max(1e-6, cum[-1])
        t_vals = [c / total for c in cum]
    else:
        y_min = profile_ry[0][1]
        y_span = max(1e-6, profile_ry[-1][1] - y_min)
        t_vals = [(y - y_min) / y_span for _, y in profile_ry]

    rings: list[list[Any]] = []
    for ri, (r_base, y) in enumerate(profile_ry):
        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * (s / segs)
            r = radius_mod(r_base, y, ang) if radius_mod is not None else r_base
            gx = cx + r * math.sin(ang)
            gz = cz + r * math.cos(ang)
            ring.append(bm.verts.new(g2b(gx, y, gz)))
        rings.append(ring)

    # Quad strips with per-loop UVs (t=0 bottom -> v_img=v1; t=1 top -> v_img=v0)
    for ri in range(n_rings - 1):
        r0 = rings[ri]
        r1 = rings[ri + 1]
        v_bot = v1 + (v0 - v1) * t_vals[ri]
        v_top = v1 + (v0 - v1) * t_vals[ri + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            ua = u0 + (u1 - u0) * ((s / segs) + u_offset)
            ub = u0 + (u1 - u0) * (((s + 1) / segs) + u_offset)
            try:
                f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            except ValueError:
                continue
            f.material_index = mat_index
            f.smooth = True
            uvs = [
                uvl.uv_b(ua, v_bot),
                uvl.uv_b(ub, v_bot),
                uvl.uv_b(ub, v_top),
                uvl.uv_b(ua, v_top),
            ]
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv

    # Optional bottom cap (outward normal -Y -> fan with reversed ring)
    if cap_bottom_uv is not None and profile_ry[0][0] > 1e-5:
        cu0, cv0, cu1, cv1 = cap_bottom_uv
        cuc, cvc = (cu0 + cu1) * 0.5, (cv0 + cv1) * 0.5
        cur, cvr = (cu1 - cu0) * 0.46, (cv1 - cv0) * 0.46
        r_cap, y_cap = profile_ry[0]
        vc = bm.verts.new(g2b(cx, y_cap, cz))
        for s in range(segs):
            sn = (s + 1) % segs
            a0 = 2.0 * math.pi * (s / segs)
            a1 = 2.0 * math.pi * (sn / segs)
            try:
                f = bm.faces.new((vc, rings[0][sn], rings[0][s]))
            except ValueError:
                continue
            f.material_index = mat_index
            f.smooth = False
            f.loops[0][uv_layer].uv = uvl.uv_b(cuc, cvc)
            f.loops[1][uv_layer].uv = uvl.uv_b(cuc - math.sin(a1) * cur, cvc + math.cos(a1) * cvr)
            f.loops[2][uv_layer].uv = uvl.uv_b(cuc - math.sin(a0) * cur, cvc + math.cos(a0) * cvr)

    # Optional top cap (outward normal +Y, oriented so viewer at -Z sees front at bottom of UV circle)
    if cap_top_uv is not None and profile_ry[-1][0] > 1e-5:
        cu0, cv0, cu1, cv1 = cap_top_uv
        cuc, cvc = (cu0 + cu1) * 0.5, (cv0 + cv1) * 0.5
        cur, cvr = (cu1 - cu0) * 0.48, (cv1 - cv0) * 0.48
        r_cap, y_cap = profile_ry[-1]
        vc = bm.verts.new(g2b(cx, y_cap, cz))
        for s in range(segs):
            sn = (s + 1) % segs
            a0 = 2.0 * math.pi * (s / segs)
            a1 = 2.0 * math.pi * (sn / segs)
            try:
                f = bm.faces.new((vc, rings[-1][s], rings[-1][sn]))
            except ValueError:
                continue
            f.material_index = mat_index
            f.smooth = False
            f.loops[0][uv_layer].uv = uvl.uv_b(cuc, cvc)
            f.loops[1][uv_layer].uv = uvl.uv_b(cuc - math.sin(a0) * cur, cvc - math.cos(a0) * cvr)
            f.loops[2][uv_layer].uv = uvl.uv_b(cuc - math.sin(a1) * cur, cvc - math.cos(a1) * cvr)


def add_concave_meniscus_volume(
    name: str,
    profile_ry: Sequence[tuple[float, float]],
    meniscus_drop: float,
    segs: int,
    mat,
    cx: float = 0.0,
    cz: float = 0.0,
):
    """Build an internal translucent liquid volume topped with a multi-ring concave meniscus."""
    bm = bmesh.new()
    uv_layer = _ensure_uv_layer(bm)
    # Wall & base
    add_lathe_uv(
        bm, uv_layer, profile_ry, segs=segs,
        uv_box=(0.05, 0.05, 0.95, 0.95),
        cx=cx, cz=cz,
        cap_bottom_uv=(0.05, 0.05, 0.95, 0.95),
        cap_top_uv=None,
    )
    # Build concave meniscus top (3 radial rings dipping cleanly toward center)
    r_top, y_top = profile_ry[-1]
    men_rings_spec = [
        (r_top, y_top),
        (r_top * 0.72, y_top - meniscus_drop * 0.55),
        (r_top * 0.36, y_top - meniscus_drop * 0.90),
    ]
    men_rings = []
    for r, y in men_rings_spec:
        ring = []
        for s in range(segs):
            ang = 2.0 * math.pi * (s / segs)
            ring.append(bm.verts.new(g2b(cx + r * math.sin(ang), y, cz + r * math.cos(ang))))
        men_rings.append(ring)
    for ri in range(len(men_rings) - 1):
        r0, r1 = men_rings[ri], men_rings[ri + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.smooth = True
            for lp in f.loops:
                lp[uv_layer].uv = (0.5, 0.5)
    vc = bm.verts.new(g2b(cx, y_top - meniscus_drop, cz))
    inner = men_rings[-1]
    for s in range(segs):
        sn = (s + 1) % segs
        f = bm.faces.new((vc, inner[s], inner[sn]))
        f.smooth = True
        for lp in f.loops:
            lp[uv_layer].uv = (0.5, 0.5)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    return finish_bmesh_object(name, bm, mat=mat, smooth=True)


# ==============================================================================
# Asset 1: water-bottle-500ml (HERO #1 — 0.205 m tall, 0.064 m dia)
# ==============================================================================

def build_water_bottle_500ml():
    clear_scene()
    segs = 18  # Crisp multi-ribbed silhouette cleanly inside 400-1,600 tri hero budget (~1,580 tris)

    # Ultra-glossy crystal-clear PET & pure neutral-cool water (zero muddy tint, bright white specular ribs!)
    mat_pet = make_material("pet-clear", (0.10, 0.14, 0.18, 0.14), roughness=0.04, metallic=0.0, blend=True)
    mat_water = make_material("water-inner", (0.12, 0.19, 0.24, 0.14), roughness=0.03, metallic=0.0, blend=True)
    mat_label = make_material("label-uv", (1.0, 1.0, 1.0, 1.0), roughness=0.32, metallic=0.0, blend=False)
    mat_cap = make_material("cap-uv", (1.0, 1.0, 1.0, 1.0), roughness=0.22, metallic=0.0, blend=False)

    # --- 1. Sculpted Clear PET Bottle Shell (`pet-clear`) matching target-03-cooler-water.jpg ---
    # 5-lobed petaloid base + 5 sharp horizontal molded lower strength ribs (y=0.017..0.068 m) +
    # recessed upper-mid label waist (y=0.071..0.128 m) + 2 upper shoulder rings + smooth dome + neck flange!
    pet_profile = [
        (0.008, 0.005),   # Center punt recess
        (0.020, 0.000),   # Resting foot ring
        (0.0295, 0.004),
        (0.0320, 0.0145), # Petaloid base swell
        # Lower strength rib 1
        (0.0290, 0.0200),
        (0.0320, 0.0255),
        # Lower strength rib 2
        (0.0290, 0.0310),
        (0.0320, 0.0365),
        # Lower strength rib 3
        (0.0290, 0.0420),
        (0.0320, 0.0475),
        # Lower strength rib 4
        (0.0290, 0.0530),
        (0.0320, 0.0585),
        # Lower strength rib 5 + crisp lip into recessed label waist
        (0.0292, 0.0640),
        (0.0310, 0.0700),
        (0.0310, 0.1280), # Recessed smooth waist under clean white MARIN SPRING label
        (0.0320, 0.1310),
        # Upper contoured shoulder ring 1
        (0.0295, 0.1350),
        (0.0318, 0.1395),
        # Upper contoured shoulder ring 2
        (0.0296, 0.1445),
        (0.0310, 0.1490),
        # Smooth domed glossy PET shoulder
        (0.0278, 0.1570),
        (0.0226, 0.1645),
        (0.0168, 0.1710),
        (0.0138, 0.1750),
        # Molded PET neck support / transfer flange ring
        (0.0168, 0.1765),
        (0.0168, 0.1788),
        (0.0136, 0.1800),
        (0.0136, 0.1835),
    ]

    def petaloid_mod(r_base: float, y: float, ang: float) -> float:
        # Subtle 5-lobed blow-molded PET base feet between y = 0.001 and y = 0.017
        if 0.001 < y < 0.017 and r_base > 0.018:
            env = math.sin(math.pi * (y - 0.001) / 0.016)
            lobe = 0.5 * (1.0 - math.cos(5.0 * ang))
            return r_base * (1.0 - 0.050 * env * lobe)
        return r_base

    bm_pet = bmesh.new()
    uv_pet = _ensure_uv_layer(bm_pet)
    add_lathe_uv(
        bm_pet, uv_pet, pet_profile, segs=segs,
        uv_box=uvl.WATER_BOTTLE_UV["pet_drops"],
        radius_mod=petaloid_mod,
        cap_bottom_uv=uvl.WATER_BOTTLE_UV["pet_drops"],
        v_by_arclen=False,
    )
    obj_pet = finish_bmesh_object("pet-clear", bm_pet, mat=mat_pet, smooth=True)

    # --- 2. Visible Internal Water Volume with Concave Meniscus (`water-inner`) ---
    water_profile = [
        (0.018, 0.008),
        (0.0285, 0.014),
        (0.0286, 0.068),
        (0.0288, 0.130),
        (0.0286, 0.148),
        (0.0258, 0.157),
        (0.0205, 0.166),
    ]
    obj_water = add_concave_meniscus_volume(
        "water-inner", water_profile, meniscus_drop=0.0024, segs=12, mat=mat_water
    )

    # --- 3. Crisp Bright-White Wraparound Label (`label-uv`) ---
    bm_lbl = bmesh.new()
    uv_lbl = _ensure_uv_layer(bm_lbl)
    # Sits 0.4 mm proud of the recessed waist (`y = 0.0705..0.1275 m`) matching target-03 proportions!
    lbl_profile = [
        (0.0314, 0.0705),
        (0.0314, 0.1275),
    ]
    add_lathe_uv(
        bm_lbl, uv_lbl, lbl_profile, segs=segs,
        uv_box=uvl.WATER_BOTTLE_UV["label"],
    )
    obj_lbl = finish_bmesh_object("label-uv", bm_lbl, mat=mat_label, smooth=True)

    # --- 4. Glacier-Blue Ribbed Screw Cap + White Tamper Band (`cap-uv`) ---
    bm_cap = bmesh.new()
    uv_cap = _ensure_uv_layer(bm_cap)
    cap_profile = [
        (0.0156, 0.1802),  # Tamper band bottom
        (0.0156, 0.1846),
        (0.0148, 0.1856),  # Tamper break groove
        (0.0158, 0.1868),  # Main ribbed cap skirt
        (0.0158, 0.2026),
        (0.0146, 0.2046),  # Chamfered cap top bevel
        (0.0132, 0.2050),
    ]
    add_lathe_uv(
        bm_cap, uv_cap, cap_profile, segs=16,
        uv_box=uvl.WATER_BOTTLE_UV["cap_side"],
        cap_top_uv=uvl.WATER_BOTTLE_UV["cap_top"],
    )
    obj_cap = finish_bmesh_object("cap-uv", bm_cap, mat=mat_cap, smooth=True)

    root = join_objects([obj_pet, obj_water, obj_lbl, obj_cap], "water-bottle-500ml")
    tex_mats = [
        ("label-uv", 1.0),
        ("cap-uv", 1.0),
        ("pet-clear", 1.0),
    ]
    return export_drink_asset(root, "water-bottle-500ml", tex_mats)


# ==============================================================================
# Asset 2: sparkling-glass-750ml ("SONOMA FIZZ" — 0.285 m tall, 0.078 m dia)
# ==============================================================================

def build_sparkling_glass_750ml():
    clear_scene()
    segs = 24

    # Deep jewel-emerald champagne/mineral glass (#0D4A1C sRGB -> linear ~0.004, 0.052, 0.010, rough=0.035)
    mat_glass = make_material("glass-emerald", (0.004, 0.052, 0.010, 0.64), roughness=0.035, metallic=0.0, blend=True)
    mat_liquid = make_material("sparkling-water-inner", (0.008, 0.062, 0.016, 0.22), roughness=0.03, metallic=0.0, blend=True)
    mat_label = make_material("label-uv", (1.0, 1.0, 1.0, 1.0), roughness=0.55, metallic=0.0, blend=False)

    # Classic sweeping Burgundy/Champagne jewel-emerald bottle silhouette with clean glossy shoulder
    # (foil capsule covers neck cleanly from y=0.194 m all the way to y=0.285 m!)
    glass_profile = [
        (0.012, 0.012),   # Heavy glass punt indent
        (0.028, 0.000),   # Resting glass heel
        (0.0368, 0.004),
        (0.0390, 0.014),  # Full cylinder body (dia 0.078 m)
        (0.0390, 0.144),
        # Smooth continuous champagne shoulder curve catching razor-sharp vertical cooler LED highlight!
        (0.0384, 0.156),
        (0.0366, 0.169),
        (0.0338, 0.182),
        (0.0295, 0.196),
        (0.0244, 0.212),
        (0.0196, 0.230),
        (0.0158, 0.250),
        (0.0142, 0.268),
    ]
    bm_g = bmesh.new()
    uv_g = _ensure_uv_layer(bm_g)
    add_lathe_uv(
        bm_g, uv_g, glass_profile, segs=segs,
        uv_box=uvl.SPARKLING_UV["glass_drops"],
        cap_bottom_uv=uvl.SPARKLING_UV["glass_drops"],
    )
    obj_glass = finish_bmesh_object("glass-emerald", bm_g, mat=mat_glass, smooth=True)

    # Subtle internal sparkling mineral water volume with concave meniscus
    liq_profile = [
        (0.026, 0.014),
        (0.0355, 0.018),
        (0.0355, 0.148),
        (0.0336, 0.166),
        (0.0298, 0.184),
        (0.0245, 0.204),
    ]
    obj_liq = add_concave_meniscus_volume(
        "sparkling-water-inner", liq_profile, meniscus_drop=0.0022, segs=18, mat=mat_liquid
    )

    # Warm cream/gold paper body label + FULL gleaming crinkled champagne-gold neck foil capsule!
    bm_l = bmesh.new()
    uv_l = _ensure_uv_layer(bm_l)
    # 1. Generous vintage cream paper wrap label (`y = 0.022..0.132 m`) matching target-03!
    add_lathe_uv(
        bm_l, uv_l,
        [(0.0394, 0.022), (0.0394, 0.132)],
        segs=segs, uv_box=uvl.SPARKLING_UV["label"],
    )
    # 2. Full gleaming subtly-crinkled metallic champagne-gold foil capsule (`y = 0.194..0.285 m`)!
    capsule_profile = [
        (0.0304, 0.194),  # Foil skirt hem cleanly hugging upper champagne shoulder
        (0.0276, 0.204),
        (0.0244, 0.215),
        (0.0212, 0.228),
        (0.0184, 0.242),
        (0.0162, 0.256),
        (0.0154, 0.268),
        (0.0166, 0.273),  # Classic foil-wrapped champagne neck collar swell!
        (0.0165, 0.280),
        (0.0152, 0.284),
        (0.0136, 0.285),  # Exact 0.285 m top!
    ]

    def foil_crinkle_mod(r_base: float, y: float, ang: float) -> float:
        # Subtle organic hand-crimped foil micro-ripple along the upper neck & collar (zero faceting!)
        if y > 0.210:
            env = min(1.0, (y - 0.210) / 0.055)
            pleat = 0.00028 * math.cos(7.0 * ang + 24.0 * y) + 0.00018 * math.sin(11.0 * ang - 18.0 * y)
            return r_base + env * pleat
        return r_base

    add_lathe_uv(
        bm_l, uv_l, capsule_profile, segs=segs,
        uv_box=uvl.SPARKLING_UV["neck_foil"],
        radius_mod=foil_crinkle_mod,
        cap_top_uv=uvl.SPARKLING_UV["crown_top"],
    )
    obj_lbl = finish_bmesh_object("label-uv", bm_l, mat=mat_label, smooth=True)

    root = join_objects([obj_glass, obj_liq, obj_lbl], "sparkling-glass-750ml")
    tex_mats = [
        ("label-uv", 1.0),
        ("glass-emerald", 0.55),
    ]
    return export_drink_asset(root, "sparkling-glass-750ml", tex_mats)


# ==============================================================================
# Assets 3-5: soda-can-citrus / soda-can-cola / soda-can-berry (0.122 m, 0.066 m)
# ==============================================================================

def build_soda_can(sku: str):
    clear_scene()
    segs = 24
    mat_can = make_material("can-uv", (1.0, 1.0, 1.0, 1.0), roughness=0.28, metallic=0.5, blend=False)

    bm = bmesh.new()
    uv_layer = _ensure_uv_layer(bm)

    # 1. Bottom recessed dome + tapered aluminum heel (mapped to bottom_dome & rim_band)
    heel_profile = [
        (0.0255, 0.000),  # Resting chime
        (0.0278, 0.0015),
        (0.0315, 0.0065),
        (0.0330, 0.0110),
    ]
    add_lathe_uv(bm, uv_layer, heel_profile, segs=segs, uv_box=uvl.SODA_CAN_UV["rim_band"])
    # Concave underside dome
    dome_profile = [
        (0.006, 0.0065),
        (0.016, 0.0052),
        (0.0235, 0.0020),
        (0.0255, 0.000),
    ]
    # Reverse order so underside faces downward (-Y)
    dome_rev = list(reversed(dome_profile))
    add_lathe_uv(
        bm, uv_layer, dome_rev, segs=segs,
        uv_box=uvl.SODA_CAN_UV["bottom_dome"],
        cap_bottom_uv=uvl.SODA_CAN_UV["bottom_dome"],
    )

    # 2. Full-wrap printed aluminum body cylinder (0.011 -> 0.104 m, dia 0.066 m)
    body_profile = [
        (0.0330, 0.0110),
        (0.0330, 0.1040),
    ]
    add_lathe_uv(bm, uv_layer, body_profile, segs=segs, uv_box=uvl.SODA_CAN_UV["body"])

    # 3. 2-stage necked-in aluminum shoulder + rolled metallic chime rim
    neck_profile = [
        (0.0330, 0.1040),
        (0.0318, 0.1085),
        (0.0285, 0.1145),
        (0.0272, 0.1180),
        (0.0280, 0.1206),  # Rolled double-seam lip outer swell
        (0.0272, 0.1220),  # Lip crest (exact 0.122 m!)
        (0.0260, 0.1214),  # Inner chime drop
        (0.0254, 0.1184),  # Countersink floor
    ]
    add_lathe_uv(bm, uv_layer, neck_profile, segs=segs, uv_box=uvl.SODA_CAN_UV["rim_band"])

    # 4. Concave spun-aluminum top lid deck (sits at y = 0.1184 -> 0.1178 m center)
    lid_box = uvl.SODA_CAN_UV["lid_top"]
    luc, lvc = (lid_box[0] + lid_box[2]) * 0.5, (lid_box[1] + lid_box[3]) * 0.5
    lur, lvr = (lid_box[2] - lid_box[0]) * 0.48, (lid_box[3] - lid_box[1]) * 0.48
    lid_r_outer = 0.0254
    lid_r_mid = 0.0160
    ring_out = []
    ring_mid = []
    for s in range(segs):
        a = 2.0 * math.pi * (s / segs)
        ring_out.append(bm.verts.new(g2b(lid_r_outer * math.sin(a), 0.1184, lid_r_outer * math.cos(a))))
        ring_mid.append(bm.verts.new(g2b(lid_r_mid * math.sin(a), 0.1180, lid_r_mid * math.cos(a))))
    v_ctr = bm.verts.new(g2b(0.0, 0.1178, 0.0))
    for s in range(segs):
        sn = (s + 1) % segs
        a0 = 2.0 * math.pi * (s / segs)
        a1 = 2.0 * math.pi * (sn / segs)
        f1 = bm.faces.new((ring_out[s], ring_out[sn], ring_mid[sn], ring_mid[s]))
        f1.smooth = True
        for lp, (rad_frac, ang) in zip(f1.loops, [(1.0, a0), (1.0, a1), (lid_r_mid / lid_r_outer, a1), (lid_r_mid / lid_r_outer, a0)]):
            lp[uv_layer].uv = uvl.uv_b(luc - math.sin(ang) * lur * rad_frac, lvc - math.cos(ang) * lvr * rad_frac)
        f2 = bm.faces.new((v_ctr, ring_mid[s], ring_mid[sn]))
        f2.smooth = True
        f2.loops[0][uv_layer].uv = uvl.uv_b(luc, lvc)
        f2.loops[1][uv_layer].uv = uvl.uv_b(luc - math.sin(a0) * lur * (lid_r_mid / lid_r_outer), lvc - math.cos(a0) * lvr * (lid_r_mid / lid_r_outer))
        f2.loops[2][uv_layer].uv = uvl.uv_b(luc - math.sin(a1) * lur * (lid_r_mid / lid_r_outer), lvc - math.cos(a1) * lvr * (lid_r_mid / lid_r_outer))

    # 5. Real 3D Riveted Pull Tab sitting atop the concave lid!
    # Tab extends from front-center (z = -0.008 m, nose over scored opening) back to finger ring (z = +0.015 m)
    tab_box = uvl.SODA_CAN_UV["tab_metal"]
    t_uv_mid = uvl.uv_b((tab_box[0] + tab_box[2]) * 0.5, (tab_box[1] + tab_box[3]) * 0.5)
    # Central rivet stud
    add_lathe_uv(
        bm, uv_layer,
        [(0.0024, 0.1178), (0.0024, 0.1200), (0.0018, 0.1204)],
        segs=8, uv_box=tab_box, cap_top_uv=tab_box,
    )
    # Sculpted stay-on tab body: hollow oval loop ring + front nose pad
    # Outer loop (12 verts) & inner finger hole (12 verts) extruded 1.1 mm thick
    outer_pts = []
    inner_pts = []
    n_tab = 12
    for i in range(n_tab):
        ang = 2.0 * math.pi * (i / n_tab)
        # Slightly wider at back finger loop (+Z), tapered nose over mouth (-Z)
        zc = 0.0035 + 0.0115 * math.cos(ang)
        xw = 0.0068 if math.cos(ang) >= 0 else 0.0056
        xc = xw * math.sin(ang)
        # Slight upward lift at rear finger end so you can see under the pull tab!
        ylift = 0.0009 * max(0.0, (zc - 0.002) / 0.013)
        outer_pts.append((xc, 0.1186 + ylift, zc))
        # Inner cutout hole biased slightly toward rear finger loop
        zi = 0.0055 + 0.0068 * math.cos(ang)
        xi = 0.0038 * math.sin(ang)
        inner_pts.append((xi, 0.1186 + ylift, zi))

    thick = 0.0011
    vo_bot = [bm.verts.new(g2b(x, y, z)) for x, y, z in outer_pts]
    vo_top = [bm.verts.new(g2b(x, y + thick, z)) for x, y, z in outer_pts]
    vi_bot = [bm.verts.new(g2b(x, y, z)) for x, y, z in inner_pts]
    vi_top = [bm.verts.new(g2b(x, y + thick, z)) for x, y, z in inner_pts]
    for i in range(n_tab):
        j = (i + 1) % n_tab
        for quad in [
            (vo_top[i], vo_top[j], vi_top[j], vi_top[i]),  # top face
            (vi_bot[i], vi_bot[j], vo_bot[j], vo_bot[i]),  # bottom face
            (vo_bot[i], vo_bot[j], vo_top[j], vo_top[i]),  # outer rim
            (vi_top[i], vi_top[j], vi_bot[j], vi_bot[i]),  # inner cutout wall
        ]:
            try:
                f = bm.faces.new(quad)
                f.smooth = False
                for lp in f.loops:
                    lp[uv_layer].uv = t_uv_mid
            except ValueError:
                pass

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = finish_bmesh_object(sku, bm, mat=mat_can, smooth=True)
    return export_drink_asset(obj, sku, [("can-uv", 1.0)])


# ==============================================================================
# Asset 6: milk-jug-halfgal ("POINT REYES DAIRY" — 0.245 m tall, hollow D-handle)
# ==============================================================================

def _rounded_rect_ring(
    hx: float,
    hz: float,
    corner_r: float,
    y: float,
    cx: float = 0.0,
    cz: float = 0.0,
    corner_segs: int = 3,
    side_dimple: float = 0.0,
) -> list[tuple[float, float, float]]:
    """Generate a CCW ring (viewed from +Y? Wait: increasing angle from +Z through +X, -Z, -X
    matching our cylindrical convention so quad `(r0[i], r0[i+1], r1[i+1], r1[i])` faces outward!).
    """
    r = min(corner_r, hx * 0.85, hz * 0.85)
    ix, iz = hx - r, hz - r
    # 4 corners ordered: (+X,+Z) -> (+X,-Z) -> (-X,-Z) -> (-X,+Z)
    # Wait: verify outward normal! From (+X,+Z) toward (+X,-Z) moves in -Z. (-Z) x (+Y) = (+X) = OUTWARD!
    # From (+X,-Z) toward (-X,-Z) moves in -X. (-X) x (+Y) = (-Z) = OUTWARD!
    # YES!! That matches our exact outward-facing convention!
    pts: list[tuple[float, float, float]] = []
    # Corner 0: (+ix, +iz), ang from 0 (+Z) to pi/2 (+X)
    # Corner 1: (+ix, -iz), ang from pi/2 (+X) to pi (-Z)
    # Corner 2: (-ix, -iz), ang from pi (-Z) to 3pi/2 (-X)
    # Corner 3: (-ix, +iz), ang from 3pi/2 (-X) to 2pi (+Z)
    corners = [
        (ix, iz, 0.0, 0.5 * math.pi),
        (ix, -iz, 0.5 * math.pi, math.pi),
        (-ix, -iz, math.pi, 1.5 * math.pi),
        (-ix, iz, 1.5 * math.pi, 2.0 * math.pi),
    ]
    for ci, (ox, oz, a0, a1) in enumerate(corners):
        for s in range(corner_segs + 1):
            a = a0 + (a1 - a0) * (s / corner_segs)
            gx = cx + ox + r * math.sin(a)
            gz = cz + oz + r * math.cos(a)
            pts.append((gx, y, gz))
        # Mid-edge vertex on the 4 flat sides for recessed grip dimples & clean normals!
        if ci == 0:  # +X side (between corner 0 and corner 1)
            pts.append((cx + hx - side_dimple, y, cz))
        elif ci == 1:  # -Z front side
            pts.append((cx, y, cz - hz))
        elif ci == 2:  # -X side
            pts.append((cx - hx + side_dimple, y, cz))
        else:  # +Z back side
            pts.append((cx, y, cz + hz))
    return pts


def build_milk_jug_halfgal():
    clear_scene()
    mat_jug = make_material("jug-uv", (1.0, 1.0, 1.0, 1.0), roughness=0.35, metallic=0.0, blend=False)

    bm = bmesh.new()
    uv_layer = _ensure_uv_layer(bm)
    hdpe_box = uvl.MILK_JUG_UV["hdpe_body"]
    hdpe_u0, hdpe_v0, hdpe_u1, hdpe_v1 = hdpe_box

    # --- 1. Sculpted Asymmetric HDPE Milk Jug Body with Recessed Side Grip Panel ---
    # Each slice: (y, hx, hz, corner_r, cz_offset, side_dimple)
    # Lower body fills [-0.051..+0.051] in X and Z (0.102 m square half-gallon base).
    # Above y = 0.145 m, rear wall (+Z) sweeps steeply forward toward pouring neck at z = -0.020 m,
    # leaving an open sculpted handle cutout in the rear upper corner for the hollow D-loop handle!
    slices = [
        (0.000, 0.045, 0.045, 0.015, 0.000, 0.000),  # Beveled resting foot
        (0.006, 0.050, 0.050, 0.017, 0.000, 0.000),
        (0.022, 0.051, 0.051, 0.017, 0.000, 0.000),
        (0.055, 0.051, 0.051, 0.017, 0.000, 0.0045),  # Recessed side grip dimple!
        (0.095, 0.051, 0.051, 0.017, 0.000, 0.0068),  # Deepened thumb grip dimple center
        (0.130, 0.051, 0.051, 0.017, 0.000, 0.0035),
        (0.148, 0.050, 0.049, 0.018, -0.002, 0.000),  # Shoulder crease
        # Asymmetric upper shoulder tapering toward front-center pouring neck (cz -> -0.019 m)
        (0.168, 0.045, 0.039, 0.019, -0.010, 0.000),
        (0.188, 0.036, 0.030, 0.019, -0.016, 0.000),
        (0.205, 0.026, 0.023, 0.018, -0.019, 0.000),
        (0.214, 0.0195, 0.0195, 0.018, -0.019, 0.000),  # Cylindrical pouring neck base
        (0.228, 0.0192, 0.0192, 0.018, -0.019, 0.000),  # Neck top (under cap)
    ]

    rings = []
    for y, hx, hz, cr, cz, dimp in slices:
        pts = _rounded_rect_ring(hx, hz, cr, y, cx=0.0, cz=cz, corner_segs=2, side_dimple=dimp)
        rings.append([bm.verts.new(g2b(*p)) for p in pts])

    n_ring_v = len(rings[0])
    for ri in range(len(rings) - 1):
        r0, r1 = rings[ri], rings[ri + 1]
        v_bot = hdpe_v1 + (hdpe_v0 - hdpe_v1) * (ri / (len(rings) - 1))
        v_top = hdpe_v1 + (hdpe_v0 - hdpe_v1) * ((ri + 1) / (len(rings) - 1))
        for s in range(n_ring_v):
            sn = (s + 1) % n_ring_v
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.smooth = True
            ua = hdpe_u0 + (hdpe_u1 - hdpe_u0) * (s / n_ring_v)
            ub = hdpe_u0 + (hdpe_u1 - hdpe_u0) * ((s + 1) / n_ring_v)
            for lp, uv in zip(f.loops, [uvl.uv_b(ua, v_bot), uvl.uv_b(ub, v_bot), uvl.uv_b(ub, v_top), uvl.uv_b(ua, v_top)]):
                lp[uv_layer].uv = uv

    # Cap bottom & neck top cleanly
    hdpe_mid = uvl.uv_b((hdpe_u0 + hdpe_u1) * 0.5, (hdpe_v0 + hdpe_v1) * 0.5)
    vb = bm.verts.new(g2b(0.0, 0.002, 0.0))
    for s in range(n_ring_v):
        sn = (s + 1) % n_ring_v
        f = bm.faces.new((vb, rings[0][sn], rings[0][s]))
        f.smooth = False
        for lp in f.loops:
            lp[uv_layer].uv = hdpe_mid
    vt = bm.verts.new(g2b(0.0, 0.228, -0.019))
    for s in range(n_ring_v):
        sn = (s + 1) % n_ring_v
        f = bm.faces.new((vt, rings[-1][s], rings[-1][sn]))
        f.smooth = False
        for lp in f.loops:
            lp[uv_layer].uv = hdpe_mid

    # --- 2. TRUE HOLLOW D-LOOP HANDLE (swept ergonomic oval-section tube!) ---
    # Anchored cleanly inside upper neck-shoulder (+Z side of neck at y=0.208, z=-0.002),
    # arching back to z=+0.047, sweeping down to y=0.118, and re-entering rear body at z=+0.036!
    handle_path = [
        (0.0, 0.208, -0.002, 0.011, 0.009),  # Embedded cleanly inside neck-shoulder
        (0.0, 0.208, 0.016, 0.010, 0.0085),  # Upper horizontal bar (daylight underneath!)
        (0.0, 0.205, 0.036, 0.0095, 0.0085),
        (0.0, 0.195, 0.0465, 0.0095, 0.0085),  # Top-rear elbow bend
        (0.0, 0.175, 0.0485, 0.0095, 0.0090),  # Ergonomic vertical grip bar
        (0.0, 0.150, 0.0485, 0.0095, 0.0090),
        (0.0, 0.128, 0.0465, 0.010, 0.0090),   # Lower elbow bend
        (0.0, 0.116, 0.036, 0.011, 0.0095),    # Blends seamlessly into lower rear body
        (0.0, 0.112, 0.024, 0.012, 0.010),
    ]
    h_segs = 10
    h_rings = []
    pts_b = [Vector(g2b(p[0], p[1], p[2])) for p in handle_path]
    for i, (gx, gy, gz, rx, ry_t) in enumerate(handle_path):
        if i == 0:
            t_vec = (pts_b[1] - pts_b[0]).normalized()
        elif i == len(pts_b) - 1:
            t_vec = (pts_b[-1] - pts_b[-2]).normalized()
        else:
            t_vec = ((pts_b[i] - pts_b[i - 1]).normalized() + (pts_b[i + 1] - pts_b[i]).normalized()).normalized()
        # Handle lies in the X=0 symmetry plane -> side normal is strictly +X = (1, 0, 0) in Blender!
        side = Vector((1.0, 0.0, 0.0))
        in_plane = t_vec.cross(side).normalized()
        ring = []
        for s in range(h_segs):
            a = 2.0 * math.pi * (s / h_segs)
            off = side * (rx * math.cos(a)) + in_plane * (ry_t * math.sin(a))
            ring.append(bm.verts.new(pts_b[i] + off))
        h_rings.append(ring)
    for ri in range(len(h_rings) - 1):
        r0, r1 = h_rings[ri], h_rings[ri + 1]
        for s in range(h_segs):
            sn = (s + 1) % h_segs
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.smooth = True
            for lp in f.loops:
                lp[uv_layer].uv = hdpe_mid

    # --- 3. Crisp Front (-Z) and Back (+Z) Creamery Labels ---
    # Seated 0.5 mm proud on the flat front & rear label zones (y = 0.030..0.132, x = -0.036..+0.036)
    def add_label_quad(z_pos: float, facing_neg_z: bool, box: tuple[float, float, float, float]):
        lu0, lv0, lu1, lv1 = box
        # Front (-Z) viewer sees +X on left, -X on right. Back (+Z) viewer sees -X on left, +X on right.
        x_left = 0.0365 if facing_neg_z else -0.0365
        x_right = -0.0365 if facing_neg_z else 0.0365
        y_bot, y_top = 0.028, 0.132
        v_bl = bm.verts.new(g2b(x_left, y_bot, z_pos))
        v_br = bm.verts.new(g2b(x_right, y_bot, z_pos))
        v_tr = bm.verts.new(g2b(x_right, y_top, z_pos))
        v_tl = bm.verts.new(g2b(x_left, y_top, z_pos))
        f = bm.faces.new((v_bl, v_br, v_tr, v_tl))
        f.smooth = False
        for lp, uv in zip(f.loops, [uvl.uv_b(lu0, lv1), uvl.uv_b(lu1, lv1), uvl.uv_b(lu1, lv0), uvl.uv_b(lu0, lv0)]):
            lp[uv_layer].uv = uv

    add_label_quad(-0.0516, facing_neg_z=True, box=uvl.MILK_JUG_UV["front_label"])
    add_label_quad(+0.0516, facing_neg_z=False, box=uvl.MILK_JUG_UV["back_label"])

    # --- 4. Ribbed Red Screw Cap + Tamper Ring on Offset Neck (`z = -0.019 m`) ---
    cap_profile = [
        (0.0204, 0.2245),  # Tamper ring bottom
        (0.0204, 0.2282),
        (0.0196, 0.2292),  # Tamper groove
        (0.0208, 0.2304),  # Main ribbed cap skirt
        (0.0208, 0.2428),
        (0.0195, 0.2446),
        (0.0180, 0.2450),  # Exact 0.245 m top!
    ]
    add_lathe_uv(
        bm, uv_layer, cap_profile, segs=22,
        uv_box=uvl.MILK_JUG_UV["cap_side"],
        cx=0.0, cz=-0.019,
        cap_top_uv=uvl.MILK_JUG_UV["cap_top"],
    )

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = finish_bmesh_object("milk-jug-halfgal", bm, mat=mat_jug, smooth=True)
    return export_drink_asset(obj, "milk-jug-halfgal", [("jug-uv", 1.0)])


# ==============================================================================
# Assets 7-8: oat-carton-original & oj-carton-fresh (0.235 m gabled carton)
# ==============================================================================

def build_carton(sku: str):
    clear_scene()
    mat_carton = make_material("carton-uv", (1.0, 1.0, 1.0, 1.0), roughness=0.40, metallic=0.0, blend=False)

    bm = bmesh.new()
    uv_layer = _ensure_uv_layer(bm)

    hw = 0.036   # 0.072 m wide (X)
    hd = 0.036   # 0.072 m deep (Z)
    y_eave = 0.175
    y_ridge = 0.217
    y_top = 0.235
    fin_half_z = 0.0032  # 6.4 mm thick folded heat-seal ridge fin
    gusset_in_x = hw - 0.005  # Authentic recessed triangular gable fold-in on +/-X sides!

    _, vs_top, _, vs_bot = uvl.CARTON_UV["sides"]
    _, vg_top, _, vg_bot = uvl.CARTON_UV["gable_roof"]
    _, vf_top, _, vf_bot = uvl.CARTON_UV["ridge_fin"]
    bt_box = uvl.CARTON_UV["bottom"]

    def make_quad(p0, p1, p2, p3, u0, v0, u1, v1, smooth: bool = False):
        """p0=BL, p1=BR, p2=TR, p3=TL from viewer's outside perspective (outward normal!)."""
        verts = [bm.verts.new(g2b(*p)) for p in (p0, p1, p2, p3)]
        f = bm.faces.new(verts)
        f.smooth = smooth
        for lp, uv in zip(f.loops, [uvl.uv_b(u0, v1), uvl.uv_b(u1, v1), uvl.uv_b(u1, v0), uvl.uv_b(u0, v0)]):
            lp[uv_layer].uv = uv
        return f

    def make_tri(p0, p1, p2, uv0, uv1, uv2, smooth: bool = False):
        verts = [bm.verts.new(g2b(*p)) for p in (p0, p1, p2)]
        f = bm.faces.new(verts)
        f.smooth = smooth
        for lp, uv in zip(f.loops, [uvl.uv_b(*uv0), uvl.uv_b(*uv1), uvl.uv_b(*uv2)]):
            lp[uv_layer].uv = uv
        return f

    # --- 1. Four Crisp Body Panels (with slight subtle 1.2 mm vertical chamfer feel via beveled corners) ---
    # Panel 0: FRONT (-Z), u in [0.00..0.25], viewer's left = +hw, right = -hw
    make_quad((hw, 0.0, -hd), (-hw, 0.0, -hd), (-hw, y_eave, -hd), (hw, y_eave, -hd), 0.00, vs_top, 0.25, vs_bot)
    # Panel 1: RIGHT (-X), u in [0.25..0.50], viewer's left = -hd, right = +hd
    make_quad((-hw, 0.0, -hd), (-hw, 0.0, hd), (-hw, y_eave, hd), (-hw, y_eave, -hd), 0.25, vs_top, 0.50, vs_bot)
    # Panel 2: BACK (+Z), u in [0.50..0.75], viewer's left = -hw, right = +hw
    make_quad((-hw, 0.0, hd), (hw, 0.0, hd), (hw, y_eave, hd), (-hw, y_eave, hd), 0.50, vs_top, 0.75, vs_bot)
    # Panel 3: LEFT (+X), u in [0.75..1.00], viewer's left = +hd, right = -hd
    make_quad((hw, 0.0, hd), (hw, 0.0, -hd), (hw, y_eave, -hd), (hw, y_eave, hd), 0.75, vs_top, 1.00, vs_bot)

    # Bottom cap
    make_quad(
        (-hw, 0.0, -hd), (hw, 0.0, -hd), (hw, 0.0, hd), (-hw, 0.0, hd),
        bt_box[0], bt_box[1], bt_box[2], bt_box[3],
    )

    # --- 2. Gabled Sloped Roof Panels + Recessed Triangular Fold-In Gussets ---
    # Front (-Z) sloped roof panel: u in [0.00..0.25]
    make_quad((hw, y_eave, -hd), (-hw, y_eave, -hd), (-hw, y_ridge, -fin_half_z), (hw, y_ridge, -fin_half_z), 0.00, vg_top, 0.25, vg_bot)
    # Back (+Z) sloped roof panel: u in [0.50..0.75]
    make_quad((-hw, y_eave, hd), (hw, y_eave, hd), (hw, y_ridge, fin_half_z), (-hw, y_ridge, fin_half_z), 0.50, vg_top, 0.75, vg_bot)

    # Right (-X) gable recessed triangular gusset + folded upper eave flaps (u in [0.25..0.50])
    # Center recessed triangle apex at (-gusset_in_x, y_ridge - 0.002, 0.0)
    r_apex = (-gusset_in_x, y_ridge - 0.002, 0.0)
    make_tri((-hw, y_eave, -hd), (-hw, y_eave, hd), r_apex, (0.25, vg_bot), (0.50, vg_bot), (0.375, vg_top))
    make_tri((-hw, y_eave, -hd), r_apex, (-hw, y_ridge, -fin_half_z), (0.25, vg_bot), (0.375, vg_top), (0.31, vg_top))
    make_tri(r_apex, (-hw, y_eave, hd), (-hw, y_ridge, fin_half_z), (0.375, vg_top), (0.50, vg_bot), (0.44, vg_top))
    make_tri(r_apex, (-hw, y_ridge, fin_half_z), (-hw, y_ridge, -fin_half_z), (0.375, vg_top), (0.42, vg_top), (0.33, vg_top))

    # Left (+X) gable recessed triangular gusset + folded upper eave flaps (u in [0.75..1.00])
    l_apex = (gusset_in_x, y_ridge - 0.002, 0.0)
    make_tri((hw, y_eave, hd), (hw, y_eave, -hd), l_apex, (0.75, vg_bot), (1.00, vg_bot), (0.875, vg_top))
    make_tri((hw, y_eave, hd), l_apex, (hw, y_ridge, fin_half_z), (0.75, vg_bot), (0.875, vg_top), (0.81, vg_top))
    make_tri(l_apex, (hw, y_eave, -hd), (hw, y_ridge, -fin_half_z), (0.875, vg_top), (1.00, vg_bot), (0.94, vg_top))
    make_tri(l_apex, (hw, y_ridge, -fin_half_z), (hw, y_ridge, fin_half_z), (0.875, vg_top), (0.92, vg_top), (0.83, vg_top))

    # --- 3. Folded Heat-Sealed Top Ridge Fin (`y = 0.217..0.235 m`) ---
    # Front ridge face (-Z)
    make_quad((hw, y_ridge, -fin_half_z), (-hw, y_ridge, -fin_half_z), (-hw, y_top, -fin_half_z * 0.7), (hw, y_top, -fin_half_z * 0.7), 0.00, vf_top, 0.25, vf_bot)
    # Back ridge face (+Z)
    make_quad((-hw, y_ridge, fin_half_z), (hw, y_ridge, fin_half_z), (hw, y_top, fin_half_z * 0.7), (-hw, y_top, fin_half_z * 0.7), 0.50, vf_top, 0.75, vf_bot)
    # Top narrow crest of ridge fin
    make_quad((hw, y_top, -fin_half_z * 0.7), (-hw, y_top, -fin_half_z * 0.7), (-hw, y_top, fin_half_z * 0.7), (hw, y_top, fin_half_z * 0.7), 0.00, vf_top, 0.25, vf_top + 0.005)
    # Right (-X) & Left (+X) end caps of ridge fin
    make_quad((-hw, y_ridge, -fin_half_z), (-hw, y_ridge, fin_half_z), (-hw, y_top, fin_half_z * 0.7), (-hw, y_top, -fin_half_z * 0.7), 0.35, vf_top, 0.40, vf_bot)
    make_quad((hw, y_ridge, fin_half_z), (hw, y_ridge, -fin_half_z), (hw, y_top, -fin_half_z * 0.7), (hw, y_top, fin_half_z * 0.7), 0.85, vf_top, 0.90, vf_bot)

    # --- 4. Sculpted Plastic Twist Spout Cap Mounted Orthogonally on Front (-Z) Gable Slope ---
    # Front gable runs from (y=0.175, z=-0.036) to (y=0.217, z=-0.0032):
    dy_s = y_ridge - y_eave       # +0.042
    dz_s = -fin_half_z - (-hd)    # +0.0328
    slope_len = math.hypot(dy_s, dz_s)
    # Outward unit normal in game Y-Z plane points (+Y, -Z):
    ny_g = dz_s / slope_len       # ~0.616
    nz_g = -dy_s / slope_len      # ~-0.788
    # Mount center halfway up front gable slope (slightly offset right/center: x = 0.0)
    sp_y = y_eave + 0.52 * dy_s
    sp_z = -hd + 0.52 * dz_s

    # Build spout in a temporary BMesh along local +Y, then rotate around X and place on roof!
    bm_sp = bmesh.new()
    uv_sp = _ensure_uv_layer(bm_sp)
    spout_profile = [
        (0.0142, -0.0020),  # Base flange seated flush into roof
        (0.0142, 0.0018),   # Molded flange ring
        (0.0114, 0.0024),   # Cap neck
        (0.0124, 0.0035),   # Ribbed twist cap skirt
        (0.0124, 0.0122),
        (0.0112, 0.0135),   # Chamfered top
        (0.0098, 0.0138),
    ]
    add_lathe_uv(
        bm_sp, uv_sp, spout_profile, segs=18,
        uv_box=uvl.CARTON_UV["spout_side"],
        cap_top_uv=uvl.CARTON_UV["spout_top"],
    )
    # In Blender coords, game +Y is Blender +Z, game -Z is Blender +Y!
    # We want Blender local +Z (0,0,1) mapped to Blender normal (0, -nz_g, ny_g) = (0, +0.788, +0.616).
    # Rotation around Blender +X by angle `-tilt` maps (0,0,1) -> (0, sin(tilt), cos(tilt))!
    tilt = math.atan2(-nz_g, ny_g)
    rot_m = Matrix.Rotation(-tilt, 4, "X")
    trans_m = Matrix.Translation(Vector(g2b(0.0, sp_y, sp_z)))
    bmesh.ops.transform(bm_sp, matrix=trans_m @ rot_m, verts=bm_sp.verts)

    obj_body = finish_bmesh_object(f"{sku}_body", bm, mat=mat_carton, smooth=False)
    obj_spout = finish_bmesh_object(f"{sku}_spout", bm_sp, mat=mat_carton, smooth=True)
    root = join_objects([obj_body, obj_spout], sku)
    return export_drink_asset(root, sku, [("carton-uv", 1.0)])


# ==============================================================================
# Asset 9: kombucha-480ml ("GOLDEN GATE BREW" — 0.212 m amber apothecary bottle)
# ==============================================================================

def build_kombucha_480ml():
    clear_scene()
    segs = 24

    # Translucent dark-amber apothecary glass so air-gap neck reads clearly see-through!
    mat_amber = make_material("glass-amber", (0.22, 0.07, 0.01, 0.48), roughness=0.04, metallic=0.0, blend=True)
    mat_brew = make_material("kombucha-inner", (0.34, 0.06, 0.03, 0.46), roughness=0.04, metallic=0.0, blend=True)
    mat_label = make_material("label-uv", (1.0, 1.0, 1.0, 1.0), roughness=0.70, metallic=0.0, blend=False)

    # Classic stubby Boston-round amber apothecary bottle
    bottle_profile = [
        (0.012, 0.006),   # Slight base punt
        (0.025, 0.000),   # Resting foot
        (0.0315, 0.003),
        (0.0340, 0.012),  # Cylindrical apothecary body (dia 0.068 m)
        (0.0340, 0.128),
        # Plump rounded apothecary shoulder
        (0.0332, 0.138),
        (0.0308, 0.148),
        (0.0265, 0.158),
        (0.0205, 0.167),
        (0.0156, 0.174),
        # Short glass neck + collar ring
        (0.0148, 0.180),
        (0.0162, 0.183),
        (0.0162, 0.186),
        (0.0146, 0.188),
        (0.0146, 0.193),
    ]
    bm_g = bmesh.new()
    uv_g = _ensure_uv_layer(bm_g)
    add_lathe_uv(
        bm_g, uv_g, bottle_profile, segs=segs,
        uv_box=uvl.KOMBUCHA_UV["glass_drops"],
        cap_bottom_uv=uvl.KOMBUCHA_UV["glass_drops"],
    )
    obj_glass = finish_bmesh_object("glass-amber", bm_g, mat=mat_amber, smooth=True)

    # Internal ruby-amber hibiscus kombucha liquid with concave meniscus
    brew_profile = [
        (0.022, 0.009),
        (0.0308, 0.014),
        (0.0308, 0.128),
        (0.0294, 0.140),
        (0.0262, 0.152),
        (0.0205, 0.163),
    ]
    obj_brew = add_concave_meniscus_volume(
        "kombucha-inner", brew_profile, meniscus_drop=0.0020, segs=20, mat=mat_brew
    )

    # Botanical craft paper label + matte-black ribbed phenolic cap (`label-uv`)
    bm_l = bmesh.new()
    uv_l = _ensure_uv_layer(bm_l)
    add_lathe_uv(
        bm_l, uv_l,
        [(0.0344, 0.026), (0.0344, 0.122)],
        segs=segs, uv_box=uvl.KOMBUCHA_UV["label"],
    )
    cap_profile = [
        (0.0168, 0.1895),
        (0.0168, 0.2095),
        (0.0156, 0.2116),
        (0.0142, 0.2120),  # Exact 0.212 m!
    ]
    add_lathe_uv(
        bm_l, uv_l, cap_profile, segs=24,
        uv_box=uvl.KOMBUCHA_UV["cap_side"],
        cap_top_uv=uvl.KOMBUCHA_UV["cap_top"],
    )
    obj_lbl = finish_bmesh_object("label-uv", bm_l, mat=mat_label, smooth=True)

    root = join_objects([obj_glass, obj_brew, obj_lbl], "kombucha-480ml")
    tex_mats = [
        ("label-uv", 1.0),
        ("glass-amber", 0.7),
    ]
    return export_drink_asset(root, "kombucha-480ml", tex_mats)


# ==============================================================================
# Asset 10: yogurt-cup ("SONOMA CREAMERY" — 0.092 m tapered tub + foil lid)
# ==============================================================================

def build_yogurt_cup():
    clear_scene()
    segs = 24
    mat_yog = make_material("yogurt-uv", (1.0, 1.0, 1.0, 1.0), roughness=0.25, metallic=0.0, blend=False)

    bm = bmesh.new()
    uv_layer = _ensure_uv_layer(bm)

    # 1. Stepped bottom foot ring & base (`cup_base`)
    base_profile = [
        (0.0285, 0.000),
        (0.0308, 0.0015),
        (0.0312, 0.0060),
    ]
    add_lathe_uv(
        bm, uv_layer, base_profile, segs=segs,
        uv_box=uvl.YOGURT_UV["cup_base"],
        cap_bottom_uv=uvl.YOGURT_UV["cup_base"],
    )

    # 2. Tapered printed yogurt cup wall (0.006 -> 0.084 m, r=0.0312 -> 0.0432 m)
    wall_profile = [
        (0.0312, 0.0060),
        (0.0432, 0.0840),
    ]
    add_lathe_uv(bm, uv_layer, wall_profile, segs=segs, uv_box=uvl.YOGURT_UV["wall"])

    # 3. Rolled thermoformed white lip flange (`lip_white`)
    lip_profile = [
        (0.0432, 0.0840),
        (0.0458, 0.0852),
        (0.0462, 0.0888),
        (0.0454, 0.0904),
    ]
    add_lathe_uv(bm, uv_layer, lip_profile, segs=segs, uv_box=uvl.YOGURT_UV["lip_white"])

    # 4. Crimped metallic foil peel-off lid (downturned crimped edge + slightly domed disk!)
    foil_box = uvl.YOGURT_UV["foil_lid"]
    fuc, fvc = (foil_box[0] + foil_box[2]) * 0.5, (foil_box[1] + foil_box[3]) * 0.5
    fur, fvr = (foil_box[2] - foil_box[0]) * 0.48, (foil_box[3] - foil_box[1]) * 0.48

    # Crimped foil perimeter skirt + domed top disk
    r_foil = 0.0466
    r_mid = 0.0385
    ring_skirt = []
    ring_edge = []
    ring_mid = []
    for s in range(segs):
        a = 2.0 * math.pi * (s / segs)
        crimp = 0.00035 * math.cos(24.0 * a)
        ring_skirt.append(bm.verts.new(g2b((r_foil + crimp) * math.sin(a), 0.0890, (r_foil + crimp) * math.cos(a))))
        ring_edge.append(bm.verts.new(g2b(r_foil * math.sin(a), 0.0910, r_foil * math.cos(a))))
        ring_mid.append(bm.verts.new(g2b(r_mid * math.sin(a), 0.0918, r_mid * math.cos(a))))
    v_top_c = bm.verts.new(g2b(0.0, 0.0920, 0.0))

    for s in range(segs):
        sn = (s + 1) % segs
        a0 = 2.0 * math.pi * (s / segs)
        a1 = 2.0 * math.pi * (sn / segs)
        # Skirt rim
        f0 = bm.faces.new((ring_skirt[s], ring_skirt[sn], ring_edge[sn], ring_edge[s]))
        f0.smooth = True
        for lp, (rad_f, ang) in zip(f0.loops, [(1.0, a0), (1.0, a1), (0.96, a1), (0.96, a0)]):
            lp[uv_layer].uv = uvl.uv_b(fuc - math.sin(ang) * fur * rad_f, fvc - math.cos(ang) * fvr * rad_f)
        # Outer foil ring
        f1 = bm.faces.new((ring_edge[s], ring_edge[sn], ring_mid[sn], ring_mid[s]))
        f1.smooth = True
        for lp, (rad_f, ang) in zip(f1.loops, [(0.96, a0), (0.96, a1), (r_mid / r_foil, a1), (r_mid / r_foil, a0)]):
            lp[uv_layer].uv = uvl.uv_b(fuc - math.sin(ang) * fur * rad_f, fvc - math.cos(ang) * fvr * rad_f)
        # Center lid medallion
        f2 = bm.faces.new((v_top_c, ring_mid[s], ring_mid[sn]))
        f2.smooth = True
        f2.loops[0][uv_layer].uv = uvl.uv_b(fuc, fvc)
        f2.loops[1][uv_layer].uv = uvl.uv_b(fuc - math.sin(a0) * fur * (r_mid / r_foil), fvc - math.cos(a0) * fvr * (r_mid / r_foil))
        f2.loops[2][uv_layer].uv = uvl.uv_b(fuc - math.sin(a1) * fur * (r_mid / r_foil), fvc - math.cos(a1) * fvr * (r_mid / r_foil))

    # 5. Protruding metallic foil peel-off tab ear at front (-Z, subtle thumb curl!)
    tab_pts = [
        (0.011, 0.0906, -0.0445),
        (-0.011, 0.0906, -0.0445),
        (-0.0085, 0.0916, -0.0550),
        (0.0085, 0.0916, -0.0550),
    ]
    t_th = 0.0008
    tb_bot = [bm.verts.new(g2b(x, y - t_th, z)) for x, y, z in tab_pts]
    tb_top = [bm.verts.new(g2b(x, y, z)) for x, y, z in tab_pts]
    # Foil silver edge UV for peel tab
    silver_uv = uvl.uv_b(fuc, fvc + fvr * 0.92)
    f_tt = bm.faces.new((tb_top[0], tb_top[1], tb_top[2], tb_top[3]))
    f_tb = bm.faces.new((tb_bot[3], tb_bot[2], tb_bot[1], tb_bot[0]))
    for f in (f_tt, f_tb):
        f.smooth = False
        for lp in f.loops:
            lp[uv_layer].uv = silver_uv
    for i in range(4):
        j = (i + 1) % 4
        fs = bm.faces.new((tb_bot[i], tb_bot[j], tb_top[j], tb_top[i]))
        fs.smooth = False
        for lp in fs.loops:
            lp[uv_layer].uv = silver_uv

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = finish_bmesh_object("yogurt-cup", bm, mat=mat_yog, smooth=True)
    return export_drink_asset(obj, "yogurt-cup", [("yogurt-uv", 1.0)])


# ==============================================================================
# Export, Binary GLB Verification & Provenance JSON Writer
# ==============================================================================

def sha256_and_bytes(path: Path) -> tuple[str, int]:
    raw = path.read_bytes()
    return hashlib.sha256(raw).hexdigest(), len(raw)


def inspect_glb_strict(glb_path: Path) -> dict[str, Any]:
    """Parse GLB binary header & JSON chunk to verify glTF 2.0, zero embedded images,
    TEXCOORD_0 on EVERY primitive, exact bounds, material names, and triangle count.
    """
    data = glb_path.read_bytes()
    if len(data) < 20 or data[:4] != b"glTF":
        raise RuntimeError(f"{glb_path.name}: invalid GLB magic")
    jlen = struct.unpack_from("<I", data, 12)[0]
    if data[16:20] != b"JSON":
        raise RuntimeError(f"{glb_path.name}: missing JSON chunk")
    doc = json.loads(data[20:20 + jlen].decode("utf-8"))

    if doc.get("images") or doc.get("textures"):
        raise RuntimeError(f"{glb_path.name}: GLB must not contain embedded images/textures")

    accessors = doc.get("accessors", [])
    total_tris = 0
    gmin = [float("inf")] * 3
    gmax = [float("-inf")] * 3
    prim_count = 0

    for mesh in doc.get("meshes", []):
        for prim in mesh.get("primitives", []):
            prim_count += 1
            attrs = prim.get("attributes", {})
            if "POSITION" not in attrs:
                raise RuntimeError(f"{glb_path.name}: primitive missing POSITION")
            if "TEXCOORD_0" not in attrs:
                raise RuntimeError(f"{glb_path.name}: primitive missing TEXCOORD_0 (required by cook_glb_with_uv0)")
            pos_acc = accessors[attrs["POSITION"]]
            if "min" in pos_acc and "max" in pos_acc:
                for k in range(3):
                    gmin[k] = min(gmin[k], float(pos_acc["min"][k]))
                    gmax[k] = max(gmax[k], float(pos_acc["max"][k]))
            if "indices" in prim:
                total_tris += int(accessors[prim["indices"]]["count"]) // 3
            else:
                total_tris += int(pos_acc["count"]) // 3

    mat_names = [m.get("name", "") for m in doc.get("materials", [])]
    bounds = [[round(v, 4) for v in gmin], [round(v, 4) for v in gmax]]
    sha, nbytes = sha256_and_bytes(glb_path)
    return {
        "sha256": sha,
        "bytes": nbytes,
        "triangles": total_tris,
        "primitives": prim_count,
        "materials": mat_names,
        "bounds": bounds,
    }


def _safe_gltf_export_kwargs(desired: dict[str, Any]) -> dict[str, Any]:
    props = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    return {k: v for k, v in desired.items() if k in props}


def asset_ref(path: Path) -> dict[str, Any]:
    sha, nbytes = sha256_and_bytes(path)
    return {
        "url": f"{URL_PREFIX}/{path.name}",
        "bytes": nbytes,
        "sha256": sha,
    }


def export_drink_asset(
    obj,
    stem: str,
    textured_materials: Sequence[tuple[str, float]],
) -> dict[str, Any]:
    """Export one drink GLB with `export_yup=True`, verify binary invariants, and
    write `<stem>.provenance.json`.
    """
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    glb_path = OUT_DIR / f"{stem}.glb"

    # Guarantee UVMap exists on mesh before export
    if not obj.data.uv_layers:
        obj.data.uv_layers.new(name="UVMap")

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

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
    bpy.ops.export_scene.gltf(**_safe_gltf_export_kwargs(desired))

    info = inspect_glb_strict(glb_path)

    # Verify all required 512x512 PBR texture PNGs exist on disk
    albedo_p = OUT_DIR / f"{stem}_albedo.png"
    normal_p = OUT_DIR / f"{stem}_normal.png"
    orm_p = OUT_DIR / f"{stem}_orm.png"
    for p in (albedo_p, normal_p, orm_p):
        if not p.is_file():
            raise FileNotFoundError(f"Missing generated texture {p}; run generate_textures.py first")

    textures_spec = []
    for mat_name, norm_str in textured_materials:
        if mat_name not in info["materials"]:
            raise RuntimeError(f"{stem}.glb: textured material '{mat_name}' missing from GLB materials {info['materials']}")
        textures_spec.append({
            "material": mat_name,
            "albedo": asset_ref(albedo_p),
            "normal": asset_ref(normal_p),
            "orm": asset_ref(orm_p),
            "normal_strength": float(norm_str),
        })

    prov = {
        "attribution": "Earth Online contributors.",
        "bounds": info["bounds"],
        "bounds_m": info["bounds"],
        "bytes": info["bytes"],
        "license": "MIT",
        "sha256": info["sha256"],
        "source": "Original Blender beverage asset generated by scripts/blender-buildings/supermarket/assets/drinks/build_drinks.py",
        "textures": textures_spec,
        "triangles": info["triangles"],
        "url": f"{URL_PREFIX}/{stem}.glb",
        # generate_textures.py draws every label in these Overpass weights (it prints them per SKU)
        "components": [mf.provenance_component(
            mf.WEIGHTS, used="the label lettering rasterised into its texture maps",
        )],
    }
    prov_path = OUT_DIR / f"{stem}.provenance.json"
    prov_path.write_text(json.dumps(prov, indent=2) + "\n", encoding="utf-8")

    bmin, bmax = info["bounds"]
    w = round(bmax[0] - bmin[0], 4)
    h = round(bmax[1] - bmin[1], 4)
    d = round(bmax[2] - bmin[2], 4)
    print(
        f"[drinks] {stem}.glb: {info['triangles']} tris, {info['bytes']}B, "
        f"size=({w}x{h}x{d})m, y_min={bmin[1]}, mats={info['materials']}"
    )
    return prov


def main() -> None:
    builders = [
        build_water_bottle_500ml,
        build_sparkling_glass_750ml,
        lambda: build_soda_can("soda-can-citrus"),
        lambda: build_soda_can("soda-can-cola"),
        lambda: build_soda_can("soda-can-berry"),
        build_milk_jug_halfgal,
        lambda: build_carton("oat-carton-original"),
        lambda: build_carton("oj-carton-fresh"),
        build_kombucha_480ml,
        build_yogurt_cup,
    ]
    results = [fn() for fn in builders]
    total_tris = sum(r["triangles"] for r in results)
    print(f"[drinks] Built {len(results)} beverage/dairy hero GLBs ({total_tris} total tris across all 10 SKUs).")


if __name__ == "__main__":
    main()
