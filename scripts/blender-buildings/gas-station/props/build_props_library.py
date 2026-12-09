"""Standalone Blender Hero Prop Library exporter & Cycles studio contact-sheet renderer.

Exports all 8 individual photoreal Blender assets as standalone verified glTF 2.0 `.glb`
files AND renders a 2x4 studio 3-point lighting contact sheet in Blender Cycles (with
full UV0 albedo + OpenGL normal + ORM PBR maps wired!) so every single asset can be
inspected & critiqued up close before being instanced into the Fogline fuel station.

Usage:
    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
        --python-exit-code 1 --python scripts/blender-buildings/gas-station/props/build_props_library.py -- \
        --export-dir tmp/gas-station/props-glb --preview-dir tmp/gas-station/props-preview
"""

from __future__ import annotations

import argparse
import math
import subprocess
import sys
from pathlib import Path
from typing import Any, Callable

PROPS_DIR = Path(__file__).resolve().parent
STATION_DIR = PROPS_DIR.parent
for d in (str(PROPS_DIR), str(STATION_DIR)):
    if d not in sys.path:
        sys.path.insert(0, d)

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import gas_common as gc  # noqa: E402
import market_common as mc  # noqa: E402
import materials  # noqa: E402
import prop_cardboard_box  # noqa: E402
import prop_coffee_cup  # noqa: E402
import prop_common as PC  # noqa: E402
import prop_fluid_jugs  # noqa: E402
import prop_milk_crate  # noqa: E402
import prop_safety_cone  # noqa: E402
import prop_soda_can  # noqa: E402
import prop_street_litter  # noqa: E402
import prop_trash_bag  # noqa: E402


def _setup_studio_scene(samples: int = 48, res: tuple[int, int] = (720, 540)) -> None:
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.render.resolution_x = res[0]
    scene.render.resolution_y = res[1]
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"

    # Soft studio cyclorama world
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.14, 0.15, 0.17, 1.0)
        bg.inputs[1].default_value = 0.55

    # Matte neutral concrete studio floor sweep
    floor_mat = mc.make_material("studio-floor", (0.20, 0.20, 0.21), roughness=0.78)
    mc.add_box("studio-floor", -4.0, -0.04, -4.0, 4.0, 0.0, 4.0, mat=floor_mat)

    # Classic 3-point studio area lighting (warm key + cool fill + crisp rim)
    def add_area(lname: str, loc_g: tuple[float, float, float], target_g: tuple[float, float, float], energy: float, size: float, color):
        ldata = bpy.data.lights.new(lname, type="AREA")
        ldata.energy = energy
        ldata.size = size
        ldata.color = color
        lobj = bpy.data.objects.new(lname, ldata)
        bpy.context.collection.objects.link(lobj)
        lobj.location = Vector(mc.g2b(*loc_g))
        direction = Vector(mc.g2b(*target_g)) - lobj.location
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    add_area("Key", (1.2, 1.4, 1.2), (0.0, 0.15, 0.0), 120.0, 1.2, (1.0, 0.96, 0.90))
    add_area("Fill", (-1.3, 0.9, 1.1), (0.0, 0.15, 0.0), 42.0, 1.6, (0.82, 0.90, 1.0))
    add_area("Rim", (-0.6, 1.2, -1.3), (0.0, 0.15, 0.0), 75.0, 0.9, (1.0, 0.98, 0.95))


def _render_studio_shot(
    out_png: Path,
    eye_g: tuple[float, float, float],
    target_g: tuple[float, float, float],
    lens_mm: float = 55.0,
) -> None:
    cam_data = bpy.data.cameras.new("StudioCam")
    cam_data.lens = lens_mm
    cam_obj = bpy.data.objects.new("StudioCam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = Vector(mc.g2b(*eye_g))
    direction = Vector(mc.g2b(*target_g)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam_obj
    bpy.context.scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)


def _catalog() -> list[tuple[str, str, Callable[[dict[str, Any]], list[Any]], tuple[float, float, float], tuple[float, float, float]]]:
    def _cups(p):
        return (
            PC.place_all(prop_coffee_cup.build_coffee_cup("cup-up", p, tipped=False), (-0.068, 0.0, 0.0), yaw_deg=112.0)
            + PC.place_all(prop_coffee_cup.build_coffee_cup("cup-tip", p, tipped=True), (0.072, 0.0, 0.01), yaw_deg=26.0)
        )

    def _cans(p):
        return (
            PC.place_all(prop_soda_can.build_soda_can("can-cola", p, "can_cola", 0.50), (-0.07, 0.0, 0.03), yaw_deg=18.0)
            + PC.place_all(prop_soda_can.build_soda_can("can-spark", p, "can_spark", 0.42), (0.06, 0.0, 0.05), yaw_deg=-35.0)
            + PC.place_all(prop_soda_can.build_soda_can("can-volt", p, "can_volt", 0.56), (0.00, 0.0, -0.05), yaw_deg=142.0)
        )

    def _bags(p):
        return (
            PC.place_all(prop_trash_bag.build_trash_bag("bag-a", p, 0.28, 0.44, 0.25, 9101), (-0.18, 0.0, 0.0), yaw_deg=12.0)
            + PC.place_all(prop_trash_bag.build_trash_bag("bag-b", p, 0.24, 0.36, 0.22, 9102), (0.20, 0.0, 0.08), yaw_deg=-48.0)
        )

    def _boxes(p):
        return (
            PC.place_all(prop_cardboard_box.build_cardboard_box("box-a", p, 0.62, 0.54, 0.022, 0.08), (0.0, 0.0, 0.0), yaw_deg=-72.0)
            + PC.place_all(prop_cardboard_box.build_cardboard_box("box-b", p, 0.48, 0.40, 0.020, 0.07), (0.05, 0.0, 0.08), yaw_deg=-82.0)
        )

    def _crates(p):
        return (
            PC.place_all(prop_milk_crate.build_milk_crate("crate-b1", p, "blue"), (-0.19, 0.0, 0.0), yaw_deg=-58.0)
            + PC.place_all(prop_milk_crate.build_milk_crate("crate-b2", p, "blue"), (-0.19, 0.28, 0.0), yaw_deg=-68.0)
            + PC.place_all(prop_milk_crate.build_milk_crate("crate-blk", p, "black"), (0.20, 0.0, 0.04), yaw_deg=-32.0)
        )

    def _cone(p):
        return PC.place_all(prop_safety_cone.build_safety_cone("cone", p), (0.0, 0.0, 0.0), yaw_deg=24.0)

    def _jugs(p):
        return (
            PC.place_all(prop_fluid_jugs.build_washer_jug("jug-wash", p), (-0.10, 0.0, 0.0), yaw_deg=18.0)
            + PC.place_all(prop_fluid_jugs.build_oil_bottle("bot-oil", p), (0.10, 0.0, 0.02), yaw_deg=-16.0)
        )

    def _litter(p):
        return prop_street_litter.build_street_litter_sample("litter", p)

    return [
        ("coffee_cup", "1. Coffee Cups (16 oz Fogline)", _cups, (0.03, 0.21, 0.48), (0.0, 0.072, 0.0)),
        ("soda_can", "2. Crushed 12 oz Soda Cans", _cans, (0.04, 0.20, 0.42), (0.0, 0.032, 0.0)),
        ("trash_bag", "3. Tied Black LDPE Trash Bags", _bags, (0.20, 0.56, 1.38), (0.0, 0.24, 0.02)),
        ("cardboard_box", "4. Collapsed Shipping Cartons", _boxes, (0.22, 0.48, 1.36), (0.0, 0.28, 0.0)),
        ("milk_crate", "5. Molded HDPE Milk Crates", _crates, (0.18, 0.62, 1.40), (0.0, 0.26, 0.0)),
        ("safety_cone", "6. 28\" Weathered Safety Cone", _cone, (0.28, 0.72, 1.82), (0.0, 0.36, 0.0)),
        ("fluid_jugs", "7. Washer Jug & 5W-30 Oil", _jugs, (0.06, 0.28, 0.74), (0.0, 0.145, 0.0)),
        ("street_litter", "8. Receipts, Chip Bag, Leaves & Butts", _litter, (0.02, 0.34, 0.48), (0.0, 0.02, 0.01)),
    ]


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--export-dir", default="tmp/gas-station/props-glb")
    ap.add_argument("--preview-dir", default="tmp/gas-station/props-preview")
    ap.add_argument("--samples", type=int, default=40)
    ap.add_argument("--no-preview", action="store_true")
    args = ap.parse_args(argv)

    # 1. Regenerate deterministic UV0 prop textures first
    py = mc.pillow_python()
    subprocess.run([py, str(STATION_DIR / "tex_props.py"), "--out", str(gc.STATION_DIR / "textures")], check=True)

    exp_dir = Path(args.export_dir).resolve()
    prev_dir = Path(args.preview_dir).resolve()
    exp_dir.mkdir(parents=True, exist_ok=True)
    if not args.no_preview:
        prev_dir.mkdir(parents=True, exist_ok=True)

    rendered_tiles: list[tuple[str, Path]] = []
    for slug, label, fn, eye_g, tgt_g in _catalog():
        # Export standalone glTF 2.0 `.glb` (images == 0)
        mc.reset_scene()
        pal = materials.palette()
        objs = fn(pal)
        joined = gc.join(objs, slug)
        glb_p = exp_dir / f"{slug}.glb"
        gc.export_glb(glb_p, [joined])
        print(f"[props-lib] exported {slug:16s} -> {glb_p.name} ({gc.triangle_count([joined]):5d} tris)")

        # Render Blender Cycles studio preview with wired UV0 PBR textures
        if not args.no_preview:
            PC.bind_cycles_pbr_textures(pal)
            _setup_studio_scene(samples=args.samples, res=(720, 540))
            tile_p = prev_dir / f"studio_{slug}.png"
            _render_studio_shot(tile_p, eye_g, tgt_g, lens_mm=58.0)
            rendered_tiles.append((label, tile_p))

    # Stitch crisp labeled 4x2 Cycles studio contact sheet via Pillow
    if rendered_tiles:
        stitch_code = f"""
from PIL import Image, ImageDraw, ImageFont
from pathlib import Path
import sys
sys.path.insert(0, {str(STATION_DIR)!r})
import tex_station as TS
tiles = {[(lbl, str(p)) for lbl, p in rendered_tiles]!r}
tw, th = 720, 540
pad, hdr = 14, 52
W = 4 * tw + 5 * pad
H = 2 * th + 3 * pad + hdr
sheet = Image.new("RGB", (W, H), (18, 20, 24))
d = ImageDraw.Draw(sheet)
d.text((pad, 14), "FOGLINE STATION — STANDALONE PHOTOREAL BLENDER HERO PROP LIBRARY (CYCLES STUDIO LOOKDEV)", font=TS.font("bold", 26), fill=(240, 242, 246))
for i, (lbl, pth) in enumerate(tiles):
    col, row = i % 4, i // 4
    x = pad + col * (tw + pad)
    y = hdr + pad + row * (th + pad)
    im = Image.open(pth).convert("RGB")
    sheet.paste(im, (x, y))
    d.rectangle((x, y + th - 36, x + tw, y + th), fill=(14, 16, 20))
    d.text((x + 12, y + th - 28), lbl, font=TS.font("bold", 19), fill=(244, 198, 56))
out_p = Path({str(prev_dir / "studio_contact_sheet.png")!r})
sheet.save(out_p, format="PNG", compress_level=6)
print("[props-lib] wrote", out_p)
"""
        subprocess.run([py, "-c", stitch_code], check=True)


if __name__ == "__main__":
    main()
