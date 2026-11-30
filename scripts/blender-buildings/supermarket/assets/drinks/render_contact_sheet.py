#!/usr/bin/env python3
"""End-to-end Blender EEVEE studio contact-sheet renderer for Bay Market's 10 drink GLBs.

Imports the ACTUAL exported `.glb` files from `public/assets/buildings/supermarket/goods/drinks/`,
reads each `<name>.provenance.json`, attaches the exact external 512x512 RGBA8 PBR textures
(`albedo`, `normal`, `orm`), and renders crisp close-up studio contact sheets for visual QA.

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python-exit-code 1 --python scripts/blender-buildings/supermarket/assets/drinks/render_contact_sheet.py \
      -- --out-dir /path/to/output_dir
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any

import bpy  # type: ignore
from mathutils import Euler, Vector  # type: ignore

THIS_DIR = Path(__file__).resolve().parent
REPO_ROOT = THIS_DIR.parents[4]
DRINKS_DIR = REPO_ROOT / "public" / "assets" / "buildings" / "supermarket" / "goods" / "drinks"

ALL_SKUS = [
    "water-bottle-500ml",
    "sparkling-glass-750ml",
    "soda-can-citrus",
    "soda-can-cola",
    "soda-can-berry",
    "milk-jug-halfgal",
    "oat-carton-original",
    "oj-carton-fresh",
    "kombucha-480ml",
    "yogurt-cup",
]


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--out-dir", type=str, required=True)
    return p.parse_args(argv)


def reset_scene(res_x: int, res_y: int) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    # Use EEVEE (Blender 5.x uses BLENDER_EEVEE / BLENDER_EEVEE_NEXT)
    for eng in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT", "CYCLES"):
        try:
            scene.render.engine = eng
            break
        except TypeError:
            continue
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    if hasattr(scene.eevee, "taa_render_samples"):
        scene.eevee.taa_render_samples = 48
    if hasattr(scene.eevee, "use_raytracing"):
        scene.eevee.use_raytracing = True
    scene.view_settings.view_transform = "AgX" if "AgX" in [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items] else "Filmic"
    scene.view_settings.exposure = -0.35

    # Clean studio world environment (controlled dark-slate reflection room so clear PET/glass rims pop!)
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = (0.18, 0.21, 0.25, 1.0)
    bg.inputs["Strength"].default_value = 0.55
    out = nt.nodes.new("ShaderNodeOutputWorld")
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])


def add_studio_stage(
    width: float = 2.6,
    depth: float = 1.6,
    floor_z: float = 0.0,
    back_y: float = -0.38,
    shelf_stripes: bool = False,
) -> None:
    """Create a honed slate studio tabletop + darker slate backdrop (with optional subtle
    horizontal cooler-shelf stripes behind bottles to verify crystal-clear transparency!).
    """
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(0.0, -0.05, floor_z - 0.0005))
    fl = bpy.context.active_object
    fl.name = "StudioFloor"
    fl.scale = (width, depth, 1.0)
    mat_fl = bpy.data.materials.new("StudioFloorMat")
    mat_fl.use_nodes = True
    bsdf = mat_fl.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (0.14, 0.16, 0.19, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.34
    fl.data.materials.append(mat_fl)

    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(0.0, back_y, 0.50), rotation=(math.pi * 0.5, 0.0, 0.0))
    bk = bpy.context.active_object
    bk.name = "StudioBackdrop"
    bk.scale = (width, 1.4, 1.0)
    mat_bk = bpy.data.materials.new("StudioBackMat")
    mat_bk.use_nodes = True
    nt = mat_bk.node_tree
    bsdf_b = nt.nodes["Principled BSDF"]
    bsdf_b.inputs["Roughness"].default_value = 0.85
    if shelf_stripes:
        # Procedural crisp horizontal cooler-back ventilation/shelf stripes behind bottles
        # so real glass/PET optical transparency & refraction-like edges are unmistakable!
        tc = nt.nodes.new("ShaderNodeTexCoord")
        wave = nt.nodes.new("ShaderNodeTexWave")
        wave.wave_type = "BANDS"
        wave.bands_direction = "Z"
        wave.wave_profile = "SAW"
        wave.inputs["Scale"].default_value = 18.0
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.32
        ramp.color_ramp.elements[0].color = (0.045, 0.055, 0.070, 1.0)
        ramp.color_ramp.elements[1].position = 0.38
        ramp.color_ramp.elements[1].color = (0.28, 0.32, 0.37, 1.0)
        nt.links.new(tc.outputs["Object"], wave.inputs["Vector"])
        nt.links.new(wave.outputs["Fac"], ramp.inputs["Fac"])
        nt.links.new(ramp.outputs["Color"], bsdf_b.inputs["Base Color"])
    else:
        bsdf_b.inputs["Base Color"].default_value = (0.08, 0.10, 0.13, 1.0)
    bk.data.materials.append(mat_bk)


def add_studio_lights(center_x: float = 0.0, span: float = 1.2) -> None:
    """Calibrated 3-point commercial product studio lighting + crisp rim softbox for glass/PET."""
    lights = [
        ("KeyLight", "AREA", (center_x - span * 0.55, 0.90, 0.68), (center_x, 0.0, 0.18), 26.0, (1.0, 0.97, 0.93), 0.72),
        ("FillLight", "AREA", (center_x + span * 0.60, 0.85, 0.45), (center_x, 0.0, 0.18), 14.0, (0.90, 0.96, 1.0), 0.85),
        ("RimLight", "AREA", (center_x, -0.32, 0.62), (center_x, 0.0, 0.18), 24.0, (0.92, 0.97, 1.0), 1.15),
        ("TopLight", "AREA", (center_x, 0.12, 1.05), (center_x, 0.0, 0.15), 14.0, (1.0, 0.98, 0.95), 1.35),
    ]
    for name, kind, loc, target, energy, color, size in lights:
        ldata = bpy.data.lights.new(name=name, type=kind)
        ldata.energy = energy
        ldata.color = color
        if kind == "AREA":
            ldata.size = size
        lobj = bpy.data.objects.new(name=name, object_data=ldata)
        bpy.context.scene.collection.objects.link(lobj)
        lobj.location = Vector(loc)
        direction = Vector(target) - Vector(loc)
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def _load_image(path: Path, colorspace: str) -> Any:
    img = bpy.data.images.load(str(path), check_existing=True)
    img.colorspace_settings.name = colorspace
    return img


def bind_provenance_textures(objs: list[Any], prov: dict[str, Any]) -> None:
    """Wire the exact external albedo/normal/orm PNGs from `provenance.json` into the
    imported GLB's Principled BSDF materials — mirroring `draw.wgsl` (`F_UV0_MAPS`)!
    """
    tex_by_mat = {entry["material"]: entry for entry in prov.get("textures", [])}
    seen_mats = set()

    for obj in objs:
        if obj.type != "MESH":
            continue
        for mat in obj.data.materials:
            if mat is None or mat.name in seen_mats:
                continue
            seen_mats.add(mat.name)
            # Strip Blender duplicate suffix `.001` if any when matching provenance
            base_name = mat.name.split(".", 1)[0]
            spec = tex_by_mat.get(mat.name) or tex_by_mat.get(base_name)
            mat.use_nodes = True
            nt = mat.node_tree
            bsdf = nt.nodes.get("Principled BSDF")
            if bsdf is None:
                continue
            # Read GLB baseColorFactor + alpha before wiring
            bc = tuple(bsdf.inputs["Base Color"].default_value[:3])
            alpha_val = float(bsdf.inputs["Alpha"].default_value) if "Alpha" in bsdf.inputs else 1.0
            is_blend = (alpha_val < 0.98) or (getattr(mat, "blend_method", "OPAQUE") == "BLEND")

            if is_blend:
                if hasattr(mat, "blend_method"):
                    mat.blend_method = "BLEND"
                if hasattr(mat, "surface_render_method"):
                    mat.surface_render_method = "BLENDED"
                # Exact Schlick Fresnel alpha boost matching `draw.wgsl:2195-2196`:
                #   fres = 0.04 + 0.96 * pow(1 - dot(N, V), 5.0)
                #   alpha = clamp(alpha_val + fres * 0.55 * (1 - alpha_val), 0, 1)
                lw = nt.nodes.new("ShaderNodeLayerWeight")
                lw.inputs["Blend"].default_value = 0.5  # Facing = 1 - dot(N, V)
                pow5 = nt.nodes.new("ShaderNodeMath")
                pow5.operation = "POWER"
                pow5.inputs[1].default_value = 5.0
                nt.links.new(lw.outputs["Facing"], pow5.inputs[0])

                schlick = nt.nodes.new("ShaderNodeMath")
                schlick.operation = "MULTIPLY_ADD"
                schlick.inputs[1].default_value = 0.96
                schlick.inputs[2].default_value = 0.04
                nt.links.new(pow5.outputs["Value"], schlick.inputs[0])

                fres_mix = nt.nodes.new("ShaderNodeMath")
                fres_mix.operation = "MULTIPLY_ADD"
                fres_mix.inputs[1].default_value = 0.55 * (1.0 - alpha_val)
                fres_mix.inputs[2].default_value = alpha_val
                fres_mix.use_clamp = True
                nt.links.new(schlick.outputs["Value"], fres_mix.inputs[0])
                nt.links.new(fres_mix.outputs["Value"], bsdf.inputs["Alpha"])
                if "IOR" in bsdf.inputs:
                    bsdf.inputs["IOR"].default_value = 1.50
                if "Coat Weight" in bsdf.inputs:
                    bsdf.inputs["Coat Weight"].default_value = 0.85
                    bsdf.inputs["Coat Roughness"].default_value = 0.03

            if spec is None:
                continue

            alb_path = REPO_ROOT / "public" / spec["albedo"]["url"].lstrip("/")
            nrm_path = REPO_ROOT / "public" / spec["normal"]["url"].lstrip("/")
            orm_path = REPO_ROOT / "public" / spec["orm"]["url"].lstrip("/")
            norm_str = float(spec.get("normal_strength", 1.0))

            # Albedo * m.base.rgb * (AO * 0.85 + 0.15)
            n_alb = nt.nodes.new("ShaderNodeTexImage")
            n_alb.image = _load_image(alb_path, "sRGB")

            n_orm = nt.nodes.new("ShaderNodeTexImage")
            n_orm.image = _load_image(orm_path, "Non-Color")
            sep = nt.nodes.new("ShaderNodeSeparateColor")
            nt.links.new(n_orm.outputs["Color"], sep.inputs["Color"])

            # Multiply albedo by GLB base tint
            mul_tint = nt.nodes.new("ShaderNodeMix")
            mul_tint.data_type = "RGBA"
            mul_tint.blend_type = "MULTIPLY"
            mul_tint.inputs["Factor"].default_value = 1.0
            mul_tint.inputs[7].default_value = (bc[0], bc[1], bc[2], 1.0)
            nt.links.new(n_alb.outputs["Color"], mul_tint.inputs[6])

            # Subtle AO multiply (matches draw.wgsl: ao * 0.85 + 0.15)
            mul_ao = nt.nodes.new("ShaderNodeMix")
            mul_ao.data_type = "RGBA"
            mul_ao.blend_type = "MULTIPLY"
            mul_ao.inputs["Factor"].default_value = 0.85
            nt.links.new(mul_tint.outputs[2], mul_ao.inputs[6])
            nt.links.new(sep.outputs["Red"], mul_ao.inputs[7])

            nt.links.new(mul_ao.outputs[2], bsdf.inputs["Base Color"])
            nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
            nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

            # Tangent-space OpenGL normal map
            n_nrm = nt.nodes.new("ShaderNodeTexImage")
            n_nrm.image = _load_image(nrm_path, "Non-Color")
            nmap = nt.nodes.new("ShaderNodeNormalMap")
            nmap.inputs["Strength"].default_value = norm_str
            nt.links.new(n_nrm.outputs["Color"], nmap.inputs["Color"])
            nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])


def import_sku(sku: str, loc_b: tuple[float, float, float], yaw_deg: float = 0.0, pitch_deg: float = 0.0) -> list[Any]:
    """Import `<sku>.glb` (game Y-up -> Blender Z-up on import!), attach its provenance
    textures, and place at Blender coordinates `loc_b` with optional yaw/pitch.
    Note: game front `-Z` imports as Blender `+Y`, so at `yaw_deg = 0` front faces `+Y`!
    """
    glb_path = DRINKS_DIR / f"{sku}.glb"
    prov_path = DRINKS_DIR / f"{sku}.provenance.json"
    prov = json.loads(prov_path.read_text(encoding="utf-8"))

    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(glb_path))
    added = [o for o in bpy.data.objects if o not in before]

    # Create parent empty so multi-node imports transform cleanly as one unit
    root = bpy.data.objects.new(f"Root_{sku}", None)
    bpy.context.scene.collection.objects.link(root)
    for o in added:
        if o.parent is None:
            o.parent = root
    root.location = Vector(loc_b)
    root.rotation_euler = Euler((math.radians(pitch_deg), 0.0, math.radians(yaw_deg)), "XYZ")

    bind_provenance_textures(added, prov)
    return added


def render_camera(
    loc: tuple[float, float, float],
    target: tuple[float, float, float],
    lens_mm: float,
    out_path: Path,
) -> None:
    cam_data = bpy.data.cameras.new("StudioCam")
    cam_data.lens = lens_mm
    cam_data.clip_start = 0.01
    cam_data.clip_end = 50.0
    cam = bpy.data.objects.new("StudioCam", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = Vector(loc)
    direction = Vector(target) - Vector(loc)
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam
    bpy.context.scene.render.filepath = str(out_path)
    bpy.ops.render.render(write_still=True)
    print(f"[contact] Rendered {out_path}")


def main() -> None:
    args = parse_args()
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    # ------------------------------------------------------------------
    # Sheet 1: Full Front Lineup of all 10 SKUs (100% uncropped, front `-Z` facing camera!)
    # ------------------------------------------------------------------
    reset_scene(1920, 1080)
    add_studio_stage(width=3.2, depth=2.2, floor_z=0.0, back_y=-0.38)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -0.18, 0.125))
    riser = bpy.context.active_object
    riser.scale = (1.60, 0.28, 0.25)
    mat_r = bpy.data.materials.new("RiserMat")
    mat_r.use_nodes = True
    mat_r.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.14, 0.16, 0.19, 1.0)
    mat_r.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.42
    riser.data.materials.append(mat_r)

    add_studio_lights(center_x=0.0, span=1.4)

    # Note: camera at +Y looking -Y sees +X on left, -X on right!
    top_row = [
        ("water-bottle-500ml", 0.34),
        ("sparkling-glass-750ml", 0.17),
        ("milk-jug-halfgal", 0.00),
        ("oat-carton-original", -0.18),
        ("oj-carton-fresh", -0.34),
    ]
    for sku, x in top_row:
        import_sku(sku, (x, -0.14, 0.25), yaw_deg=0.0)

    bot_row = [
        ("soda-can-citrus", 0.34),
        ("soda-can-cola", 0.17),
        ("soda-can-berry", 0.00),
        ("kombucha-480ml", -0.17),
        ("yogurt-cup", -0.34),
    ]
    for sku, x in bot_row:
        import_sku(sku, (x, 0.09, 0.0), yaw_deg=0.0)

    # Pull back cleanly so ALL 10 items from y=0.0 to y=0.535 fit with generous margin!
    render_camera(
        loc=(0.0, 1.56, 0.34),
        target=(0.0, -0.04, 0.26),
        lens_mm=44.0,
        out_path=out_dir / "drinks_contact_front.png",
    )

    # ------------------------------------------------------------------
    # Sheet 2: Angled 3/4 + Side/Rear/Top Inspection (hollow handle, lids, pull tabs, spouts!)
    # ------------------------------------------------------------------
    reset_scene(1920, 1080)
    add_studio_stage(width=3.2, depth=2.2, floor_z=0.0, back_y=-0.38)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -0.18, 0.125))
    riser = bpy.context.active_object
    riser.scale = (1.60, 0.28, 0.25)
    mat_r = bpy.data.materials.new("RiserMat2")
    mat_r.use_nodes = True
    mat_r.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.14, 0.16, 0.19, 1.0)
    mat_r.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.42
    riser.data.materials.append(mat_r)
    add_studio_lights(center_x=0.0, span=1.4)

    top_angles = [
        ("water-bottle-500ml", 0.34, 142.0),       # Back-right Nutrition Facts + barcode + zero seam
        ("sparkling-glass-750ml", 0.17, -40.0),    # 3/4 shoulder ring + neck foil + crown cap
        ("milk-jug-halfgal", 0.00, -76.0),         # Side 3/4: TRUE HOLLOW D-LOOP HANDLE daylight test!
        ("oat-carton-original", -0.18, -42.0),     # 3/4 gable roof + spout + recessed side gusset + Nutrition
        ("oj-carton-fresh", -0.34, 42.0),          # 3/4 opposite side: left editorial wall + gable spout
    ]
    for sku, x, yaw in top_angles:
        import_sku(sku, (x, -0.14, 0.25), yaw_deg=yaw)

    bot_angles = [
        ("soda-can-citrus", 0.34, -35.0),          # Concave aluminum lid + 3D pull tab!
        ("soda-can-cola", 0.17, 138.0),            # Back-side Nutrition Facts + barcode
        ("soda-can-berry", 0.00, 38.0),            # 3/4 craft story + pull tab
        ("kombucha-480ml", -0.17, -38.0),          # 3/4 dark amber glass + matte cap + botanical label
        ("yogurt-cup", -0.34, -22.0),              # Top crimped metallic foil lid + protruding peel tab!
    ]
    for sku, x, yaw in bot_angles:
        import_sku(sku, (x, 0.09, 0.0), yaw_deg=yaw)

    render_camera(
        loc=(0.0, 1.42, 0.88),
        target=(0.0, -0.03, 0.24),
        lens_mm=44.0,
        out_path=out_dir / "drinks_contact_angles.png",
    )

    # ------------------------------------------------------------------
    # Sheet 3: Ultra Close-Up 0.35 m Hero Inspection against striped cooler backdrop
    # Verifies crystal-clear PET transparency + ribs + meniscus, jewel emerald glass,
    # translucent amber kombucha glass, and sculpted milk jug recessed side grip dimple!
    # ------------------------------------------------------------------
    reset_scene(1920, 1080)
    add_studio_stage(width=2.2, depth=1.6, floor_z=0.0, back_y=-0.24, shelf_stripes=True)
    add_studio_lights(center_x=0.0, span=1.0)

    import_sku("water-bottle-500ml", (0.215, 0.01, 0.0), yaw_deg=0.0)
    import_sku("water-bottle-500ml", (0.130, -0.01, 0.0), yaw_deg=-48.0)
    import_sku("sparkling-glass-750ml", (0.042, -0.02, 0.0), yaw_deg=8.0)
    import_sku("kombucha-480ml", (-0.045, 0.01, 0.0), yaw_deg=10.0)
    import_sku("soda-can-citrus", (-0.118, 0.04, 0.0), yaw_deg=14.0)
    import_sku("milk-jug-halfgal", (-0.215, -0.02, 0.0), yaw_deg=-68.0)

    render_camera(
        loc=(0.0, 0.78, 0.21),
        target=(0.0, 0.0, 0.14),
        lens_mm=50.0,
        out_path=out_dir / "drinks_closeup_hero.png",
    )

    # ------------------------------------------------------------------
    # Sheet 4: Direct target-03-cooler-water.jpg Simulation (Dark Charcoal Cooler Back + Vertical LEDs)
    # ------------------------------------------------------------------
    reset_scene(1920, 1080)
    # Dark enclosed cooler world so dark charcoal interior reads true to target-03!
    bpy.context.scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.02, 0.025, 0.03, 1.0)
    bpy.context.scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.25
    # Dark charcoal cooler interior (#1A1D21 -> linear ~0.010, 0.012, 0.015, rough 0.72)
    bpy.ops.mesh.primitive_plane_add(size=1.0, location=(0.0, -0.24, 0.30), rotation=(math.pi * 0.5, 0.0, 0.0))
    bk = bpy.context.active_object
    bk.scale = (1.8, 1.2, 1.0)
    mbk = bpy.data.materials.new("CoolerCharcoal")
    mbk.use_nodes = True
    mbk.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.008, 0.010, 0.012, 1.0)
    mbk.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.78
    bk.data.materials.append(mbk)

    # Brushed anodized silver cooler shelf rail
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, -0.02, -0.012))
    sh = bpy.context.active_object
    sh.scale = (1.2, 0.34, 0.024)
    msh = bpy.data.materials.new("CoolerShelfSilver")
    msh.use_nodes = True
    msh.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.58, 0.62, 0.66, 1.0)
    msh.node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value = 0.85
    msh.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.26
    sh.data.materials.append(msh)

    # Cooler center matte-black anodized mullion bar dividing Water (left = +X) from Sonoma Fizz (right = -X)
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.14, 0.22))
    mul = bpy.context.active_object
    mul.scale = (0.045, 0.04, 0.65)
    mmul = bpy.data.materials.new("CoolerMullionBlack")
    mmul.use_nodes = True
    mmul.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.015, 0.017, 0.020, 1.0)
    mmul.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.45
    mul.data.materials.append(mmul)

    # Crisp cool-white vertical mullion LED strips + overhead shelf LED bar tucked behind door frame!
    cooler_lights = [
        ("CoolerVertL", (0.36, 0.15, 0.22), (0.14, 0.02, 0.14), 14.0, (0.94, 0.98, 1.0), 0.04, 0.55),
        ("CoolerVertC1", (0.04, 0.15, 0.22), (0.18, 0.02, 0.14), 12.0, (0.95, 0.98, 1.0), 0.04, 0.55),
        ("CoolerVertC2", (-0.04, 0.15, 0.22), (-0.18, 0.02, 0.14), 12.0, (0.98, 0.97, 0.93), 0.04, 0.55),
        ("CoolerVertR", (-0.36, 0.15, 0.22), (-0.14, 0.02, 0.14), 14.0, (0.98, 0.97, 0.94), 0.04, 0.55),
        ("CoolerTop", (0.0, 0.06, 0.40), (0.0, 0.02, 0.10), 22.0, (0.96, 0.98, 1.0), 0.95, 0.14),
    ]
    for name, loc, tgt, energy, col, sx, sy in cooler_lights:
        ld = bpy.data.lights.new(name=name, type="AREA")
        ld.shape = "RECTANGLE"
        ld.size = sx
        ld.size_y = sy
        ld.energy = energy
        ld.color = col
        lo = bpy.data.objects.new(name=name, object_data=ld)
        bpy.context.scene.collection.objects.link(lo)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()

    # Left bay (+X): 2 rows of snugly shoulder-to-shoulder Marin Spring 500mL bottles
    for r_idx, y_b in enumerate((0.04, -0.035)):
        for i in range(4):
            bx = 0.075 + i * 0.067
            import_sku("water-bottle-500ml", (bx, y_b, 0.0), yaw_deg=((i * 7 + r_idx * 5) % 5) - 2.0)

    # Right bay (-X): 2 rows of snugly shoulder-to-shoulder Sonoma Fizz 750mL emerald bottles
    for r_idx, y_b in enumerate((0.04, -0.048)):
        for i in range(3):
            bx = -0.085 - i * 0.084
            import_sku("sparkling-glass-750ml", (bx, y_b, 0.0), yaw_deg=((i * 5 + r_idx * 3) % 5) - 2.0)

    render_camera(
        loc=(0.0, 0.86, 0.165),
        target=(0.0, -0.02, 0.145),
        lens_mm=54.0,
        out_path=out_dir / "drinks_target03_cooler_match.png",
    )


if __name__ == "__main__":
    main()
