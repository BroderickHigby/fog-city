"""Look-dev renders of a cab GLB (headless Cycles, the Blender UI is never opened).

    "$BLENDER" -b --factory-startup -noaudio --python-exit-code 1 \
        --python waterfront/assets/cab/render_cab.py -- OUT_DIR [GLB] [view,view,...] [DOOR_DEG] [reverse]

Writes OUT_DIR/<prefix>-<view>.png. The prefix is the GLB's file name without .glb (plus
-door<DEG> when the door is open). Keep the renders outside the repository. Lighting is the
waterfront's own reflection HDR plus a low warm sun. The GLB's own materials are used, as
waterfront/vehicle.js does today; the tail lamps are shown lit (brake), and with `reverse`
the reverse lamps too. DOOR_DEG swings door_RR about its hinge (0 shut, 68 its open angle).
Views: chase (the game's chase camera at rest), rear, rear34, front34, side, plate, wheel,
glass, and for the curbside door: roadside (a pedestrian at the curb), doorway (into the
opened door), top (the swing seen from above).
"""
import math
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(ROOT / 'assets' / 'blender' / 'lib'))

import bpy  # noqa: E402
from mathutils import Vector  # noqa: E402

import fc  # noqa: E402

args = fc.script_args()
out = Path(args[0])
glb = Path(args[1]) if len(args) > 1 and args[1] else HERE / 'cab.glb'
views = args[2].split(',') if len(args) > 2 and args[2] else ['chase', 'rear', 'rear34', 'front34', 'side', 'plate', 'wheel', 'glass']
door_deg = float(args[3]) if len(args) > 3 else 0.0
reverse = len(args) > 4 and args[4] == 'reverse'
out.mkdir(parents=True, exist_ok=True)

fc.reset()
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.samples = 40
sc.cycles.use_denoising = True
sc.cycles.max_bounces = 6
sc.render.threads_mode = 'FIXED'
sc.render.threads = 6
sc.render.resolution_x, sc.render.resolution_y = 1280, 720
sc.view_settings.view_transform = 'AgX'
sc.render.image_settings.file_format = 'PNG'

world = bpy.data.worlds.new('hdr')
sc.world = world
world.use_nodes = True
nt = world.node_tree
env = nt.nodes.new('ShaderNodeTexEnvironment')
env.image = bpy.data.images.load(str(ROOT / 'waterfront' / 'assets' / 'venice_sunset_1k.hdr'))
nt.links.new(env.outputs['Color'], nt.nodes['Background'].inputs['Color'])
nt.nodes['Background'].inputs['Strength'].default_value = .9

ground = fc.material('studio_asphalt', '#34373c', .62)
mb = fc.MeshBuilder()
mb.box(-60, -60, -.02, 60, 60, 0.0, ground)
mb.build('ground')
sun = bpy.data.lights.new('sun', 'SUN')
sun.energy = 2.2
sun.color = fc.hex_rgb('#ffd8b0')
sun.angle = math.radians(3)
sun_ob = bpy.data.objects.new('sun', sun)
sun_ob.rotation_euler = (math.radians(62), 0, math.radians(-140))
sc.collection.objects.link(sun_ob)

before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=str(glb))
car = [o for o in bpy.data.objects if o not in before]
for o in car:
    if o.type != 'MESH':
        continue
    for slot in o.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes:
            continue
        b = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if b is None:
            continue
        if mat.name == 'light_taillight':
            b.inputs['Emission Strength'].default_value = 2.0
        if mat.name == 'light_reverse':            # shipped dark (emissive strength 0)
            b.inputs['Emission Strength'].default_value = 1.6 if reverse else 0.0
door = bpy.data.objects.get('door_RR')
if door is not None:
    door.rotation_mode = 'XYZ'
    door.rotation_euler = (0, 0, math.radians(door_deg))   # glTF +Y yaw is Blender +Z


def camera(loc, look, lens=None, fov_v=None):
    cam_data = bpy.data.cameras.new('cam')
    if fov_v is not None:
        cam_data.sensor_fit = 'VERTICAL'
        cam_data.angle_y = math.radians(fov_v)
    else:
        cam_data.lens = lens
    cam = bpy.data.objects.new('cam', cam_data)
    cam.location = loc
    cam.rotation_euler = (Vector(look) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    sc.collection.objects.link(cam)
    sc.camera = cam


# Blender frame: the cab faces +Y. The game's chase camera at rest sits 5.30 m behind the
# centre and 2.06 m above car.y (the road is about 0.26 m above car.y), aimed 10.5 m ahead.
VIEWS = {
    'chase': dict(loc=(0, -5.30, 1.80), look=(0, 10.5, 1.17), fov_v=56),
    'rear': dict(loc=(0, -6.2, 1.25), look=(0, 0, .78), lens=60),
    'rear34': dict(loc=(-3.6, -5.2, 1.55), look=(0, -.4, .70), lens=50),
    'front34': dict(loc=(4.2, 4.9, 1.45), look=(0, .2, .70), lens=50),
    'side': dict(loc=(8.5, 0.0, .95), look=(0, 0, .72), lens=50),
    'plate': dict(loc=(.25, -3.4, .95), look=(0, -2.37, .72), lens=85),
    'wheel': dict(loc=(2.35, -2.35, .55), look=(.8, -1.35, .36), lens=70),
    'glass': dict(loc=(0, -4.1, 2.05), look=(0, -1.2, 1.05), lens=55),
    'roadside': dict(loc=(4.6, -.9, 1.62), look=(.6, -.65, .80), lens=40),
    'doorway': dict(loc=(2.05, -1.55, 1.30), look=(.2, -.70, .62), lens=24),
    'top': dict(loc=(1.2, -.7, 6.0), look=(1.2, -.7, 0.0), lens=50),
}
prefix = glb.stem + (f'-door{door_deg:g}' if door_deg else '')
for name in views:
    v = VIEWS[name]
    camera(v['loc'], v['look'], lens=v.get('lens'), fov_v=v.get('fov_v'))
    sc.render.filepath = str(out / f'{prefix}-{name}.png')
    bpy.ops.render.render(write_still=True)
    print('[render]', sc.render.filepath)
