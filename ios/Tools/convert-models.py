"""Run in Blender's Python to convert the same game meshes into native USDZ."""

from pathlib import Path
import bpy

repository = Path(__file__).resolve().parents[2]
destination = repository / "ios/FogCity/Assets"
models = {
    "Cab": "waterfront/assets/cab/cab-cross-open.glb",
    "GoldenGate": "public/models/golden-gate-span.glb",
}
for name, source in models.items():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(repository / source))
    if name == "Cab":
        # The web player cab sets its paint at runtime. Keep the original labels, glass and trim.
        paint = bpy.data.materials.get("paint")
        if paint and paint.use_nodes:
            paint.node_tree.nodes.get("Principled BSDF").inputs[
                "Base Color"
            ].default_value = (0.92, 0.49, 0.045, 1)
    kwargs = dict(
        filepath=str(destination / (name + ".usdz")),
        convert_orientation=True,
        export_animation=False,
    )
    for prop in bpy.ops.wm.usd_export.get_rna_type().properties:
        if prop.identifier == "export_up_axis":
            kwargs["export_up_axis"] = "Y"
        if prop.identifier == "export_forward_axis":
            kwargs["export_forward_axis"] = "NEGATIVE_Z"
    bpy.ops.wm.usd_export(**kwargs)
