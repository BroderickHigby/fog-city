#!/usr/bin/env python3
"""Headless Blender 5.3 EEVEE close-up studio contact sheet renderer for all 16 Bay Market
pantry grocery GLBs.

Re-imports the ACTUAL exported `.glb` files and attaches the ACTUAL 512x512 RGBA8
`*_albedo.png`, `*_normal.png`, `*_orm.png` textures via Principled BSDF (exact parity
with `draw.wgsl`'s `F_UV0_MAPS` + `F_BLEND | F_GLASS` Fresnel glass!) to visually verify:
  - Crisp readable typography (zero mirrored, upside-down, or stretched labels)
  - Zero UV seams or blank placeholder surfaces
  - Realistic material contrast (matte kraft vs spot-gloss logo vs acetate window vs
    knurled metallic lids vs brushed tinplate chimes vs translucent glass vs foil crinkle)
  - Real sculpted silhouettes (bevels, recessed pasta window, gusseted coffee pouch + valve,
    ribbed soup can, pillow-puffed chip bag, shouldered jars & olive oil bottle)

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python-exit-code 1 --python scripts/blender-buildings/supermarket/assets/pantry/render_contact_sheet.py \
      -- /path/to/output_dir
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path
from typing import Any

import bpy  # type: ignore
from mathutils import Euler, Vector  # type: ignore

REPO_ROOT = Path(__file__).resolve().parents[5]
PANTRY_DIR = REPO_ROOT / "public" / "assets" / "buildings" / "supermarket" / "goods" / "pantry"


def _set_engine_eevee(scene: Any) -> None:
    for eng in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT", "CYCLES"):
        try:
            scene.render.engine = eng
            print(f"[contact-sheet] Using render engine: {eng}")
            return
        except TypeError:
            continue


def _wire_pbr_textures_for_preview(objs: list[Any], prov: dict[str, Any]) -> None:
    """Bind the real external 512x512 RGBA8 PBR PNGs onto imported GLB materials for EEVEE QA."""
    tex_by_mat = {t["material"]: t for t in prov.get("textures", [])}
    seen_mats: set[str] = set()
    for obj in objs:
        if obj.type != "MESH":
            continue
        for mat in obj.data.materials:
            if mat is None or mat.name in seen_mats:
                continue
            seen_mats.add(mat.name)
            tree = mat.node_tree
            if tree is None:
                continue
            bsdf = tree.nodes.get("Principled BSDF")
            if bsdf is None:
                continue

            # Blender appends `.001`, `.002` when importing duplicate GLBs in the same scene!
            base_name = mat.name.split(".", 1)[0]
            # Glass preview shader (faithful to GLB baseColorFactor + Fresnel dielectric specular!)
            if "glass" in base_name:
                if "emerald" in base_name:
                    bsdf.inputs["Base Color"].default_value = (0.006, 0.055, 0.014, 1.0)
                    bsdf.inputs["Alpha"].default_value = 0.62
                    bsdf.inputs["Roughness"].default_value = 0.035
                else:
                    bsdf.inputs["Base Color"].default_value = (0.08, 0.12, 0.11, 1.0)
                    bsdf.inputs["Alpha"].default_value = 0.15
                    bsdf.inputs["Roughness"].default_value = 0.035
                if "IOR" in bsdf.inputs:
                    bsdf.inputs["IOR"].default_value = 1.52
                if "Coat Weight" in bsdf.inputs:
                    bsdf.inputs["Coat Weight"].default_value = 1.0
                    bsdf.inputs["Coat Roughness"].default_value = 0.03
                try:
                    mat.surface_render_method = "BLENDED"
                except (AttributeError, TypeError):
                    pass
                continue

            spec = tex_by_mat.get(base_name)
            if spec is None:
                continue

            p_alb = REPO_ROOT / "public" / spec["albedo"]["url"].lstrip("/")
            p_nrm = REPO_ROOT / "public" / spec["normal"]["url"].lstrip("/")
            p_orm = REPO_ROOT / "public" / spec["orm"]["url"].lstrip("/")

            # Albedo (sRGB)
            n_alb = tree.nodes.new("ShaderNodeTexImage")
            img_alb = bpy.data.images.load(str(p_alb), check_existing=True)
            img_alb.colorspace_settings.name = "sRGB"
            n_alb.image = img_alb

            # ORM (Non-Color: R=AO, G=Roughness, B=Metallic)
            n_orm = tree.nodes.new("ShaderNodeTexImage")
            img_orm = bpy.data.images.load(str(p_orm), check_existing=True)
            img_orm.colorspace_settings.name = "Non-Color"
            n_orm.image = img_orm

            n_sep = tree.nodes.new("ShaderNodeSeparateColor")
            tree.links.new(n_orm.outputs["Color"], n_sep.inputs["Color"])

            # Multiply Albedo by AO subtly (`ao * 0.85 + 0.15`, matching draw.wgsl!)
            n_ao_mul = tree.nodes.new("ShaderNodeMath")
            n_ao_mul.operation = "MULTIPLY_ADD"
            n_ao_mul.inputs[1].default_value = 0.85
            n_ao_mul.inputs[2].default_value = 0.15
            tree.links.new(n_sep.outputs["Red"], n_ao_mul.inputs[0])

            n_mix = tree.nodes.new("ShaderNodeMix")
            n_mix.data_type = "RGBA"
            n_mix.blend_type = "MULTIPLY"
            n_mix.inputs["Factor"].default_value = 1.0
            tree.links.new(n_alb.outputs["Color"], n_mix.inputs["A"])
            tree.links.new(n_ao_mul.outputs["Value"], n_mix.inputs["B"])
            tree.links.new(n_mix.outputs["Result"], bsdf.inputs["Base Color"])

            tree.links.new(n_sep.outputs["Green"], bsdf.inputs["Roughness"])
            tree.links.new(n_sep.outputs["Blue"], bsdf.inputs["Metallic"])

            # Normal map (Non-Color OpenGL tangent-space)
            n_nrm_tex = tree.nodes.new("ShaderNodeTexImage")
            img_nrm = bpy.data.images.load(str(p_nrm), check_existing=True)
            img_nrm.colorspace_settings.name = "Non-Color"
            n_nrm_tex.image = img_nrm

            n_nrm_map = tree.nodes.new("ShaderNodeNormalMap")
            n_nrm_map.inputs["Strength"].default_value = float(spec.get("normal_strength", 1.0))
            tree.links.new(n_nrm_tex.outputs["Color"], n_nrm_map.inputs["Color"])
            tree.links.new(n_nrm_map.outputs["Normal"], bsdf.inputs["Normal"])


def import_sku(sku: str, pos_blender: tuple[float, float, float], yaw_deg: float = 0.0) -> list[Any]:
    """Import an exported `.glb`, place its root at `pos_blender`, rotate around Blender `+Z`,
    and attach its real 512x512 PBR PNGs."""
    glb_path = PANTRY_DIR / f"{sku}.glb"
    prov_path = PANTRY_DIR / f"{sku}.provenance.json"
    prov = json.loads(prov_path.read_text(encoding="utf-8"))

    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(glb_path))
    added = [o for o in bpy.data.objects if o not in before]

    # Parent root imported nodes under a clean locator Empty at `pos_blender`
    root = bpy.data.objects.new(f"root_{sku}", None)
    bpy.context.scene.collection.objects.link(root)
    root.location = pos_blender
    root.rotation_euler = Euler((0.0, 0.0, math.radians(yaw_deg)), "XYZ")

    for o in added:
        if o.parent is None:
            o.parent = root

    _wire_pbr_textures_for_preview(added, prov)
    return added


def _setup_studio_scene(res_x: int, res_y: int) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    _set_engine_eevee(scene)
    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    if hasattr(scene, "eevee"):
        if hasattr(scene.eevee, "taa_render_samples"):
            scene.eevee.taa_render_samples = 48
        if hasattr(scene.eevee, "use_shadows"):
            scene.eevee.use_shadows = True

    # Clean neutral-warm studio color management
    scene.view_settings.view_transform = "AgX" if "AgX" in [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items] else "Filmic"
    scene.view_settings.exposure = 0.15

    # Soft bright studio environment world (grocery overhead daylight!)
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.38, 0.37, 0.35, 1.0)
        bg.inputs["Strength"].default_value = 0.95

    # 3-point softbox retail studio lights (camera sits at +Y looking -Y!)
    def add_area(name: str, loc: tuple[float, float, float], rot_deg: tuple[float, float, float], energy: float, size: float, color: tuple[float, float, float]) -> None:
        ld = bpy.data.lights.new(name=name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        scene.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = tuple(math.radians(a) for a in rot_deg)

    # Key softbox upper-front-left (+X, +Y, +Z)
    add_area("KeyLight", (1.2, 2.2, 1.8), (-42, 26, 155), energy=95.0, size=1.4, color=(1.0, 0.98, 0.94))
    # Fill softbox front-right (-X, +Y, +Z)
    add_area("FillLight", (-1.4, 2.0, 1.1), (-25, -35, -145), energy=50.0, size=1.8, color=(0.94, 0.97, 1.0))
    # Overhead retail LED strip light (catches top flaps, lid buttons, glass shoulders, foil sheen!)
    add_area("TopStrip", (0.0, 0.25, 2.1), (0, 0, 0), energy=65.0, size=2.2, color=(1.0, 0.97, 0.91))
    # Rim backlight behind shelf to separate dark bottles & glass outlines!
    add_area("RimBack", (0.0, -1.6, 1.2), (62, 0, 0), energy=55.0, size=2.0, color=(1.0, 0.96, 0.90))


def _add_oak_shelf(name: str, x_span: float, y_depth: float, z_top: float, thickness: float = 0.028) -> None:
    """Add a clean warm oak display plank whose top surface sits at Blender `z = z_top`."""
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(0.0, 0.0, z_top - thickness * 0.5))
    o = bpy.context.active_object
    o.name = name
    o.scale = (x_span, y_depth, thickness)
    mat = bpy.data.materials.new(f"mat_{name}")
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.36, 0.24, 0.14, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.52
    o.data.materials.append(mat)


def _add_backdrop(y_pos: float = -0.45, z_mid: float = 0.45) -> None:
    bpy.ops.mesh.primitive_plane_add(size=4.5, location=(0.0, y_pos, z_mid), rotation=(math.radians(90), 0.0, 0.0))
    o = bpy.context.active_object
    o.name = "StudioBackdrop"
    mat = bpy.data.materials.new("mat_backdrop")
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.14, 0.15, 0.16, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.88
    o.data.materials.append(mat)


def _place_camera(loc: tuple[float, float, float], target: tuple[float, float, float], lens_mm: float = 65.0) -> None:
    cam_d = bpy.data.cameras.new("StudioCam")
    cam_d.lens = lens_mm
    cam_d.clip_start = 0.02
    cam_d.clip_end = 50.0
    cam_o = bpy.data.objects.new("StudioCam", cam_d)
    bpy.context.scene.collection.objects.link(cam_o)
    cam_o.location = loc
    direction = Vector(target) - Vector(loc)
    cam_o.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam_o


def render_front_contact_sheet(out_png: Path) -> None:
    """Render ALL 16 pantry SKUs on a 2-tier oak display shelf (front hero facing camera!)."""
    _setup_studio_scene(2200, 1400)
    _add_backdrop(y_pos=-0.35, z_mid=0.38)
    _add_oak_shelf("ShelfBottom", x_span=2.10, y_depth=0.40, z_top=0.0)
    _add_oak_shelf("ShelfTop", x_span=2.10, y_depth=0.40, z_top=0.36)

    # Remember: looking from +Y toward -Y, POSITIVE X is image LEFT, NEGATIVE X is image RIGHT!
    # TOP SHELF (8 tall items: 4 cereals + 2 pastas + 2 snack bags)
    top_items = [
        ("cereal-granola",        0.74,  0.0,  -4.0),
        ("cereal-oat-loops",      0.51,  0.0,  -2.0),
        ("cereal-crunch-flakes",  0.28,  0.0,   2.0),
        ("cereal-berry-clusters", 0.05,  0.0,   4.0),
        ("pasta-rigatoni",       -0.16,  0.0,  -3.0),
        ("pasta-spaghetti",      -0.31,  0.0,   3.0),
        ("chips-sea-salt",       -0.51,  0.0,  -4.0),
        ("chips-tortilla",       -0.73,  0.0,   4.0),
    ]
    for sku, x, y, yaw in top_items:
        import_sku(sku, (x, y, 0.36), yaw_deg=yaw)

    # BOTTOM SHELF (8 medium/compact items: 3 coffee bags + 2 sauce jars + 1 olive oil + 2 soup cans)
    bot_items = [
        ("coffee-mission",    0.66, 0.02, -5.0),
        ("coffee-fog-city",   0.48, 0.02,  0.0),
        ("coffee-pacific",    0.30, 0.02,  5.0),
        ("sauce-marinara",    0.10, 0.02, -6.0),
        ("sauce-pesto",      -0.04, 0.02,  6.0),
        ("olive-oil-bottle", -0.20, 0.02,  0.0),
        ("soup-chowder",     -0.38, 0.02, -4.0),
        ("soup-tomato",      -0.53, 0.02,  4.0),
    ]
    for sku, x, y, yaw in bot_items:
        import_sku(sku, (x, y, 0.0), yaw_deg=yaw)

    _place_camera(loc=(0.01, 2.55, 0.42), target=(0.01, 0.0, 0.34), lens_mm=46.0)
    bpy.context.scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)
    print(f"[contact-sheet] Rendered front 16-SKU sheet -> {out_png}")


def render_macro_34_sheet(out_png: Path) -> None:
    """Render tight 0.35 m macro 3/4-angle showcase proving sculptural silhouettes, glass
    transparency, knurled lids, degassing valve, gussets, recessed pasta window, and side Nutrition Facts!"""
    _setup_studio_scene(2200, 1200)
    _add_backdrop(y_pos=-0.30, z_mid=0.20)
    _add_oak_shelf("MacroBench", x_span=1.60, y_depth=0.50, z_top=0.0)

    # 7 hero families staggered cleanly at dynamic 3/4 angles (~25-42 deg) so sides/tops/valves/ribs shine!
    heroes = [
        ("cereal-granola",    0.48, -0.02, -32.0),  # shows front + right Nutrition Facts side + top tuck crease!
        ("pasta-rigatoni",    0.27,  0.03, -22.0),  # shows recessed arched die-cut acetate window + rigatoni!
        ("coffee-fog-city",   0.11,  0.02,  32.0),  # shows pinched side gusset + top tear notch + 3D valve!
        ("sauce-marinara",   -0.03,  0.06, -12.0),  # shows clear glass + chunky marinara + knurled gold lid + safety button!
        ("olive-oil-bottle", -0.15,  0.01,  14.0),  # shows slender emerald glass + gold foil capsule + cotton label!
        ("soup-chowder",     -0.27,  0.07, -14.0),  # shows rolled steel chimes + horizontal ribs + stamped lid!
        ("chips-tortilla",   -0.44,  0.00,  26.0),  # shows organic pillow puffing + crinkle sheen + crimped foil seals!
    ]
    for sku, x, y, yaw in heroes:
        import_sku(sku, (x, y, 0.0), yaw_deg=yaw)

    _place_camera(loc=(0.02, 1.56, 0.36), target=(0.02, 0.02, 0.14), lens_mm=46.0)
    bpy.context.scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)
    print(f"[contact-sheet] Rendered 3/4 macro showcase -> {out_png}")


def render_target04_shelf_qa(out_png: Path) -> None:
    """Render a 3-tier under-shelf-LED dry-goods shelf layout matching target-04-dry-goods.jpg:
      - Top shelf: snug rows of Noe Valley Roasters & Fog City Espresso coffee bags
      - Mid shelf: snug rows of Telegraph Hill Marinara & Sweet Basil Pesto glass jars
      - Bot shelf: snug rows of North Beach Rigatoni & Spaghetti pasta cartons
    """
    _setup_studio_scene(2200, 1300)
    # Warm ivory pegboard-tone backdrop matching target-04
    bpy.ops.mesh.primitive_plane_add(size=4.5, location=(0.0, -0.22, 0.55), rotation=(math.radians(90), 0.0, 0.0))
    bg_o = bpy.context.active_object
    bg_m = bpy.data.materials.new("mat_pegboard")
    bg_m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.58, 0.53, 0.44, 1.0)
    bg_m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.85
    bg_o.data.materials.append(bg_m)

    # 3 shelves with dark retail lip & warm 3500K under-shelf linear LED strips above each row!
    for idx, z_sh in enumerate((0.0, 0.34, 0.62)):
        _add_oak_shelf(f"GondolaShelf_{idx}", x_span=1.90, y_depth=0.40, z_top=z_sh, thickness=0.026)
        # Warm under-shelf linear LED bar tucked above each product row
        ld = bpy.data.lights.new(name=f"UnderLED_{idx}", type="AREA")
        ld.shape = "RECTANGLE"
        ld.size = 1.65
        ld.size_y = 0.03
        ld.energy = 16.0
        ld.color = (1.0, 0.90, 0.74)
        lo = bpy.data.objects.new(f"UnderLED_{idx}", ld)
        bpy.context.scene.collection.objects.link(lo)
        lo.location = (0.0, 0.14, z_sh + 0.285 if idx > 0 else 0.30)
        lo.rotation_euler = (math.radians(-18), 0.0, 0.0)

    # Top shelf (z=0.62): snug rows of coffee-mission (left, +X) & coffee-fog-city (right, -X)
    for i in range(4):
        import_sku("coffee-mission", (0.54 - i * 0.124, 0.04 + (i % 2) * 0.004, 0.62), yaw_deg=-1.5 + (i % 3) * 1.4)
    for i in range(5):
        import_sku("coffee-fog-city", (-0.01 - i * 0.124, 0.04 + ((i + 1) % 2) * 0.004, 0.62), yaw_deg=1.4 - (i % 3) * 1.3)

    # Middle shelf (z=0.34): snug rows of sauce-marinara (left, +X) & sauce-pesto (right, -X)
    for i in range(6):
        import_sku("sauce-marinara", (0.56 - i * 0.089, 0.05 + (i % 2) * 0.003, 0.34), yaw_deg=-2.0 + (i % 3) * 1.8)
    for i in range(5):
        import_sku("sauce-pesto", (-0.08 - i * 0.089, 0.05 + ((i + 1) % 2) * 0.003, 0.34), yaw_deg=1.5 - (i % 3) * 1.4)

    # Bottom shelf (z=0.00): snug rows of pasta-rigatoni (left, +X) & pasta-spaghetti (right, -X)
    for i in range(4):
        import_sku("pasta-rigatoni", (0.52 - i * 0.115, 0.05, 0.0), yaw_deg=-1.0 + (i % 2) * 1.5)
    for i in range(4):
        import_sku("pasta-spaghetti", (-0.06 - i * 0.115, 0.05, 0.0), yaw_deg=1.0 - (i % 2) * 1.5)

    _place_camera(loc=(0.0, 2.02, 0.45), target=(0.0, 0.04, 0.43), lens_mm=48.0)
    bpy.context.scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)
    print(f"[contact-sheet] Rendered target-04 shelf QA -> {out_png}")


def main() -> None:
    argv = sys.argv
    # the output folder after `--`, else the repo's git-ignored `tmp/` (never a system path).
    out_dir = Path(argv[argv.index("--") + 1]) if "--" in argv and len(argv) > argv.index("--") + 1 else REPO_ROOT / "tmp" / "supermarket-qa" / "pantry"
    out_dir.mkdir(parents=True, exist_ok=True)
    render_front_contact_sheet(out_dir / "pantry_contact_sheet_front.png")
    render_macro_34_sheet(out_dir / "pantry_contact_sheet_macro_34.png")
    render_target04_shelf_qa(out_dir / "pantry_contact_sheet_target04_shelf.png")


if __name__ == "__main__":
    main()
