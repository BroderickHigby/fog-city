"""Preview renders of the station, straight from the built scene.

Not the game's renderer: this is Blender Cycles over the same geometry with the
material base colours, so it shows the model's shape, scale and detail. The
materials a player sees are the shared 4K CC0 scans the kit names route to in
`eo_render::cc0::kit_class()`; only a capture from `eo-app` shows those.
"""

from __future__ import annotations

import math
from pathlib import Path

import gas_common as gc
import market_common as mc
import params as P

VIEWS = {
    # name: (eye, target, lens_mm)
    "hero": ((22.6, 1.70, -16.0), (22.6, 2.8, 10.0), 26.0),
    "lincoln": ((63.5, 1.70, 24.5), (27.5, 2.8, 10.0), 30.0),
    "aerial": ((61.5, 34.0, -24.0), (25.5, 0.0, 18.0), 35.0),
    "pump": ((27.0, 1.55, 8.7), (26.0, 1.20, 12.4), 35.0),
    "shopfront": ((27.5, 1.65, 13.0), (27.5, 2.2, 22.1), 26.0),
    "corner": ((51.5, 1.70, -8.0), (31.5, 2.8, 12.0), 26.0),
    "pylon": ((51.5, 1.70, 5.4), (42.3, 4.8, 2.6), 35.0),
    "interior": ((27.5, 1.60, 23.2), (23.5, 1.3, 29.0), 22.0),
    "bays": ((5.5, 1.70, 25.8), (16.2, 1.4, 25.8), 26.0),
    "aisle": ((35.5, 1.70, 19.2), (22.5, 2.4, 12.0), 26.0),
    "carwash_entry": ((6.0, 1.65, 34.65), (22.0, 2.0, 34.65), 26.0),
    "carwash_inside": ((19.2, 1.55, 34.65), (36.0, 1.7, 34.65), 24.0),
    "carwash_exit": ((50.0, 1.70, 34.80), (34.0, 2.0, 34.65), 28.0),
}


def setup_world(sun_elevation_deg: float = 42.0, sun_azimuth_deg: float = 215.0, strength: float = 1.0) -> None:
    import bpy

    world = bpy.data.worlds.new("preview-world")
    bpy.context.scene.world = world
    world.use_nodes = True
    tree = world.node_tree
    tree.nodes.clear()
    out = tree.nodes.new("ShaderNodeOutputWorld")
    bg = tree.nodes.new("ShaderNodeBackground")
    sky = tree.nodes.new("ShaderNodeTexSky")
    # Blender 5.x replaced NISHITA with the single/multiple scattering models.
    for kind in ("MULTIPLE_SCATTERING", "SINGLE_SCATTERING", "HOSEK_WILKIE"):
        try:
            sky.sky_type = kind
            break
        except TypeError:
            continue
    if hasattr(sky, "sun_elevation"):
        sky.sun_elevation = math.radians(sun_elevation_deg)
    if hasattr(sky, "sun_rotation"):
        sky.sun_rotation = math.radians(sun_azimuth_deg)
    if hasattr(sky, "sun_disc"):
        sky.sun_disc = True
    bg.inputs["Strength"].default_value = strength
    tree.links.new(sky.outputs["Color"], bg.inputs["Color"])
    tree.links.new(bg.outputs["Background"], out.inputs["Surface"])


def add_ground() -> None:
    """A neutral ground plane beyond the lot, so the forecourt reads against a street."""
    import bpy

    mat = mc.make_material("preview-street", (0.09, 0.09, 0.095), roughness=0.85)
    mc.add_box("preview-ground", -60.0, -0.30, -60.0, P.LOT_W + 60.0, -P.SLAB_T - 0.02, P.LOT_D + 60.0, mat=mat)


def render(out_dir: Path, views: list[str], samples: int = 96, width: int = 1600, height: int = 900, night: bool = False) -> list[Path]:
    import bpy
    from mathutils import Vector

    out_dir.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX" if "AgX" in [i.identifier for i in scene.view_settings.bl_rna.properties["view_transform"].enum_items] else "Filmic"
    if night:
        setup_world(sun_elevation_deg=-8.0, strength=0.02)
        scene.view_settings.exposure = 2.0
    else:
        setup_world()
        # the scattering sky is physically bright: bring it down to a normal exposure
        scene.view_settings.exposure = -3.2

    cam_data = bpy.data.cameras.new("preview-cam")
    cam = bpy.data.objects.new("preview-cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam_data.sensor_width = 36.0
    cam_data.clip_start = 0.05
    cam_data.clip_end = 5000.0

    written: list[Path] = []
    for name in views:
        eye, target, lens = VIEWS[name]
        cam_data.lens = lens
        e = Vector(mc.g2b(*eye))
        t = Vector(mc.g2b(*target))
        cam.location = e
        cam.rotation_euler = (t - e).to_track_quat("-Z", "Y").to_euler()
        path = out_dir / f"{name}{'-night' if night else ''}.png"
        scene.render.filepath = str(path)
        bpy.ops.render.render(write_still=True)
        written.append(path)
    return written
