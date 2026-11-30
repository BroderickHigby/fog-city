#!/usr/bin/env python3
"""Render a Blender EEVEE close-up studio contact sheet of all 8 finished fresh
produce, bakery, and deli GLBs using their actual exported `.glb` meshes and
512x512 RGBA8 `albedo.png` + `normal.png` + `orm.png` PBR textures.

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
    --python-exit-code 1 --python scripts/blender-buildings/supermarket/assets/fresh/render_contact_sheet.py \
    -- --out /abs/path/to/contact-sheet.png
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import bpy  # type: ignore
from mathutils import Vector  # type: ignore
import numpy as np

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import fresh_geom as fg
import fresh_texlib as tex

ASSETS = [
    ("crate-apples", "CRATE: HONEYCRISP APPLES"),
    ("crate-citrus", "CRATE: ORANGES & LEMONS"),
    ("crate-avocados-peppers", "CRATE: AVOCADOS & PEPPERS"),
    ("crate-bananas-greens", "CRATE: BANANAS & LETTUCE"),
    ("bakery-sourdough-display", "BAKERY: SOURDOUGH & BAGUETTES"),
    ("bakery-croissant-tray", "BAKERY: CROISSANTS & DANISHES"),
    ("deli-cheese-platter", "DELI: MARBLE CHEESE PLATTER"),
    ("deli-charcuterie-pan", "DELI: CHARCUTERIE & OLIVES"),
]


def _wire_pbr_from_provenance(prov_path: Path) -> None:
    prov = json.loads(prov_path.read_text(encoding="utf-8"))
    pub_root = (fg.REPO_ROOT / "public").resolve()
    for spec in prov.get("textures", []):
        mat_name = spec["material"]
        mat = bpy.data.materials.get(mat_name)
        if mat is None:
            continue
        mat.use_nodes = True
        tree = mat.node_tree
        tree.nodes.clear()

        out = tree.nodes.new("ShaderNodeOutputMaterial")
        bsdf = tree.nodes.new("ShaderNodeBsdfPrincipled")
        tree.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        alb_p = pub_root / spec["albedo"]["url"].lstrip("/")
        nrm_p = pub_root / spec["normal"]["url"].lstrip("/")
        orm_p = pub_root / spec["orm"]["url"].lstrip("/")

        tex_alb = tree.nodes.new("ShaderNodeTexImage")
        tex_alb.image = bpy.data.images.load(str(alb_p), check_existing=True)
        tex_alb.image.colorspace_settings.name = "sRGB"

        tex_orm = tree.nodes.new("ShaderNodeTexImage")
        tex_orm.image = bpy.data.images.load(str(orm_p), check_existing=True)
        tex_orm.image.colorspace_settings.name = "Non-Color"

        sep = tree.nodes.new("ShaderNodeSeparateColor")
        tree.links.new(tex_orm.outputs["Color"], sep.inputs["Color"])

        # Multiply albedo by (ao * 0.85 + 0.15) to match draw.wgsl AO shading!
        ao_mul = tree.nodes.new("ShaderNodeMath")
        ao_mul.operation = "MULTIPLY_ADD"
        ao_mul.inputs[1].default_value = 0.85
        ao_mul.inputs[2].default_value = 0.15
        tree.links.new(sep.outputs["Red"], ao_mul.inputs[0])

        mix_ao = tree.nodes.new("ShaderNodeMix")
        mix_ao.data_type = "RGBA"
        mix_ao.blend_type = "MULTIPLY"
        mix_ao.inputs["Factor"].default_value = 1.0
        tree.links.new(tex_alb.outputs["Color"], mix_ao.inputs["A"])
        tree.links.new(ao_mul.outputs["Value"], mix_ao.inputs["B"])
        tree.links.new(mix_ao.outputs["Result"], bsdf.inputs["Base Color"])

        tree.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        tree.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

        tex_nrm = tree.nodes.new("ShaderNodeTexImage")
        tex_nrm.image = bpy.data.images.load(str(nrm_p), check_existing=True)
        tex_nrm.image.colorspace_settings.name = "Non-Color"

        nrm_map = tree.nodes.new("ShaderNodeNormalMap")
        nrm_map.space = "TANGENT"
        nrm_map.inputs["Strength"].default_value = float(spec.get("normal_strength", 1.0))
        tree.links.new(tex_nrm.outputs["Color"], nrm_map.inputs["Color"])
        tree.links.new(nrm_map.outputs["Normal"], bsdf.inputs["Normal"])


def _setup_studio(panel_w: int, panel_h: int) -> Any:
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = panel_w
    scene.render.resolution_y = panel_h
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    if hasattr(scene, "eevee"):
        if hasattr(scene.eevee, "taa_render_samples"):
            scene.eevee.taa_render_samples = 32
        if hasattr(scene.eevee, "use_shadows"):
            scene.eevee.use_shadows = True

    # AgX or Filmic color management with crisp studio contrast
    scene.view_settings.view_transform = "AgX" if "AgX" in [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items] else "Filmic"
    scene.view_settings.exposure = 0.25

    # Warm soft specialty-market studio ambient world
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.28, 0.26, 0.24, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    # Matte warm light-oak / limestone studio tabletop plane
    bpy.ops.mesh.primitive_plane_add(size=4.0, location=(0.0, 0.0, -0.0005))
    plane = bpy.context.active_object
    p_mat = bpy.data.materials.new("StudioTable")
    p_mat.use_nodes = True
    p_bsdf = p_mat.node_tree.nodes.get("Principled BSDF")
    p_bsdf.inputs["Base Color"].default_value = (0.42, 0.37, 0.31, 1.0)
    p_bsdf.inputs["Roughness"].default_value = 0.72
    plane.data.materials.append(p_mat)

    # 3-point warm grocery softbox lighting (remember: Game -Z = Blender +Y!)
    def add_area(name: str, loc: tuple[float, float, float], target: tuple[float, float, float], energy: float, size: float, color: tuple[float, float, float]):
        ld = bpy.data.lights.new(name=name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = loc
        direction = Vector(target) - Vector(loc)
        lo.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    # Key softbox from front-left-top (Blender -X, +Y, +Z)
    add_area("KeyLight", (-0.95, 1.05, 1.15), (0.0, 0.0, 0.10), energy=85.0, size=0.85, color=(1.0, 0.96, 0.89))
    # Cool soft fill from front-right (Blender +X, +Y, +Z)
    add_area("FillLight", (1.10, 0.80, 0.75), (0.0, 0.0, 0.08), energy=36.0, size=1.10, color=(0.88, 0.94, 1.0))
    # Crisp warm specular rim light from back-top (Blender -Y, +Z) to catch waxy apples, glossy olives & pastry gloss!
    add_area("RimLight", (0.15, -1.15, 0.95), (0.0, 0.0, 0.10), energy=65.0, size=0.75, color=(1.0, 0.94, 0.82))

    cam_data = bpy.data.cameras.new("StudioCam")
    cam_data.lens = 58.0
    cam_obj = bpy.data.objects.new("StudioCam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj
    return cam_obj


def _render_asset_panel(asset_name: str, panel_w: int, panel_h: int, tmp_dir: Path) -> np.ndarray:
    fg.reset_scene()
    cam = _setup_studio(panel_w, panel_h)

    glb_path = fg.OUT_DIR / f"{asset_name}.glb"
    prov_path = fg.OUT_DIR / f"{asset_name}.provenance.json"
    bpy.ops.import_scene.gltf(filepath=str(glb_path))
    _wire_pbr_from_provenance(prov_path)

    # Compute exact imported world bounding box in Blender Z-up
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for obj in bpy.context.scene.objects:
        if obj.type != "MESH" or obj.name == "Plane":
            continue
        for corner in obj.bound_box:
            wc = obj.matrix_world @ Vector(corner)
            mn.x = min(mn.x, wc.x); mx.x = max(mx.x, wc.x)
            mn.y = min(mn.y, wc.y); mx.y = max(mx.y, wc.y)
            mn.z = min(mn.z, wc.z); mx.z = max(mx.z, wc.z)

    center = (mn + mx) * 0.5
    size = mx - mn
    radius = max(size.x, size.y, size.z) * 0.55

    # Position camera on Game -Z showcase side (= Blender +Y!) with slight appetizing 3/4 horizontal offset & 34° elevation
    # Flatter platters (croissants, cheese, charcuterie) benefit from a slightly higher 42° viewing angle!
    is_flat = size.z < 0.18
    elev_deg = 42.0 if is_flat else 31.0
    azim_deg = 16.0  # slight 3/4 turn while keeping front -Z chalkboard / deli flags dead-legible!
    dist = radius * (2.68 if is_flat else 2.55)

    el = math.radians(elev_deg)
    az = math.radians(azim_deg)
    # Blender +Y = Game -Z front!
    cam_pos = Vector((
        center.x - math.sin(az) * math.cos(el) * dist,
        center.y + math.cos(az) * math.cos(el) * dist,
        center.z + math.sin(el) * dist,
    ))
    cam.location = cam_pos
    look = (center + Vector((0.0, 0.0, -size.z * 0.05))) - cam_pos
    cam.rotation_euler = look.to_track_quat("-Z", "Y").to_euler()

    panel_png = tmp_dir / f"{asset_name}.png"
    bpy.context.scene.render.filepath = str(panel_png)
    bpy.ops.render.render(write_still=True)

    # Read rendered PNG via Blender image API into numpy top-down RGBA uint8
    img = bpy.data.images.load(str(panel_png))
    w, h = img.size[0], img.size[1]
    px = np.array(img.pixels[:], dtype=np.float32).reshape((h, w, 4))
    # Blender image pixels are bottom-up -> flip to top-down
    px = np.flipud(px)
    return np.round(np.clip(px, 0.0, 1.0) * 255.0).astype(np.uint8)


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, required=True, help="Output PNG path for the studio contact sheet")
    ap.add_argument("--panel-w", type=int, default=512)
    ap.add_argument("--panel-h", type=int, default=420)
    ap.add_argument("--only", type=str, default="", help="Comma-separated subset of asset names to render")
    ap.add_argument("--panels", type=Path, default=None, help="Folder for the per-asset panel renders (default: beside --out)")
    args = ap.parse_args(argv)

    tmp_dir = args.panels if args.panels is not None else args.out.resolve().parent / "fresh_contact_panels"
    tmp_dir.mkdir(parents=True, exist_ok=True)

    selected = ASSETS
    if args.only.strip():
        want = {s.strip() for s in args.only.split(",") if s.strip()}
        selected = [a for a in ASSETS if a[0] in want]

    pw, ph = args.panel_w, args.panel_h
    label_h = 42
    cell_h = ph + label_h
    cols = min(4, len(selected))
    rows = max(1, math.ceil(len(selected) / float(cols)))
    sheet = np.full((rows * cell_h, cols * pw, 4), 255, dtype=np.uint8)
    sheet[:, :, :3] = np.array([26, 25, 24], dtype=np.uint8)

    ct = tex.get_coretext()
    for idx, (asset_name, caption) in enumerate(selected):
        r = idx // cols
        c = idx % cols
        panel = _render_asset_panel(asset_name, pw, ph, tmp_dir)
        y0 = r * cell_h
        x0 = c * pw
        sheet[y0:y0 + ph, x0:x0 + pw] = panel

        strip = np.zeros((label_h, pw, 4), dtype=np.uint8)
        strip[:, :, :3] = np.array([28, 27, 25], dtype=np.uint8)
        strip[:, :, 3] = 255
        txt = ct.render_lines(
            pw, label_h,
            [(caption, "AvenirNext-DemiBold", 19.0 if pw >= 700 else 17.0, 0.52, (0.94, 0.92, 0.87))],
            max_width_frac=0.92,
        )
        a = txt[:, :, 3:4]
        comp = strip[:, :, :3].astype(np.float32) * (1.0 - a) + (txt[:, :, :3] * 255.0) * a
        strip[:, :, :3] = np.round(np.clip(comp, 0.0, 255.0)).astype(np.uint8)
        sheet[y0 + ph:y0 + cell_h, x0:x0 + pw] = strip

    tex.save_png_rgba8(args.out, sheet)
    print(f"CONTACT SHEET SAVED: {args.out} ({sheet.shape[1]}x{sheet.shape[0]})")


if __name__ == "__main__":
    main()
