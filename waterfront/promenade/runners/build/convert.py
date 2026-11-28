"""Convert one Microsoft Rocketbox (MIT) avatar into a promenade runner GLB.
Usage: blender -b --python convert.py -- SOURCE_DIRECTORY CHARACTER OUTPUT.glb [DEBUG_DIRECTORY]
SOURCE_DIRECTORY is fetch.py's output; CHARACTER is a runners.json "source" (its "wardrobe" is
applied: wardrobe.py). Otherwise the crowd's conversion (assets/imports/rocketbox-crowd/convert.py),
so a runner loads and plays exactly like a crowd pedestrian: the original skinned mesh and rig,
idle/walk/run clips retargeted from the matching library skeleton with planar root travel removed,
facing glTF -Z, feet at the origin, textures capped at 512 pixels. Works on Blender 4.5 and 5.x.
"""
import bpy, math, os, sys, json, struct, glob
from mathutils import Matrix, Vector
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import wardrobe

args = sys.argv[sys.argv.index('--') + 1:]
source, character, output = args[:3]
debug = args[3] if len(args) > 3 else None
spec = json.load(open(os.path.join(HERE, 'runners.json')))
entry = next(c for c in spec['characters'] if c['source'] == character)
gender = entry['gender']
char_dir = os.path.join(source, character)
prefix = os.path.basename(sorted(glob.glob(os.path.join(char_dir, '*_body_color.tga')))[0]).split('_body_color')[0]
clips = spec['clips'][gender]
IDLE_FRAMES = 150


def action_fcurves(action):
    """F-curves of an action: the legacy list (Blender 4.x) or every channelbag (slotted, 5.x)."""
    if hasattr(action, 'fcurves'):
        return list(action.fcurves)
    out = []
    for layer in action.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                out.extend(bag.fcurves)
    return out


bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.fbx(filepath=os.path.join(char_dir, character + '.fbx'), use_anim=False)
rig = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
mesh = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
mesh.name = 'crowd_body'
base_objects = set(bpy.data.objects)
root = bpy.data.objects.new('runner:' + entry['id'], None); bpy.context.scene.collection.objects.link(root)
for obj in base_objects:
    if obj.parent is None: obj.parent = root
root.rotation_euler.z = math.pi  # Rocketbox faces -Y; the game requires glTF -Z (= Blender +Y).
root['source'] = 'Microsoft Rocketbox ' + character; root['license'] = 'MIT'; root['heightM'] = 1.7
root['gender'] = gender; root['walkSpeedMps'] = 1.35; root['runSpeedMps'] = 3.5
root['runner'] = entry['id']; root['wardrobe'] = json.dumps(entry.get('wardrobe', {}), separators=(',', ':'))
bpy.context.view_layer.update()

# The running clothes: geometry first (it reads the authored rest pose), then the textures.
body_images = {}
for mat in mesh.data.materials:
    part = 'head' if 'head' in mat.name else 'opacity' if 'opacity' in mat.name else 'body'
    if part == 'body':
        body_images['color'] = bpy.data.images.load(os.path.join(char_dir, prefix + '_body_color.tga'), check_existing=False)
        body_images['normal'] = bpy.data.images.load(os.path.join(char_dir, prefix + '_body_normal.tga'), check_existing=False)
body_slot = next(i for i, m in enumerate(mesh.data.materials) if 'head' not in m.name and 'opacity' not in m.name)
report = wardrobe.dress(mesh, rig, body_slot, body_images['color'], body_images['normal'], entry.get('wardrobe', {}), gender, debug)

for mat in mesh.data.materials:
    part = 'head' if 'head' in mat.name else 'opacity' if 'opacity' in mat.name else 'body'
    mat.name = 'crowd_' + ('face' if part == 'head' else 'hair' if part == 'opacity' else 'body')
    mat.use_nodes = True; mat.node_tree.nodes.clear()
    nodes = mat.node_tree.nodes; links = mat.node_tree.links
    shader = nodes.new('ShaderNodeBsdfPrincipled'); out = nodes.new('ShaderNodeOutputMaterial'); links.new(shader.outputs['BSDF'], out.inputs['Surface'])
    shader.inputs['Roughness'].default_value = .64 if part == 'body' else .56
    shader.inputs['Metallic'].default_value = 0
    color = body_images['color'] if part == 'body' else bpy.data.images.load(os.path.join(char_dir, prefix + '_' + part + '_color.tga'), check_existing=False)
    target = 512
    if color.size[0] > target: color.scale(target, target)
    color.file_format = 'PNG' if part == 'opacity' else 'JPEG'
    if part != 'opacity':
        converted = os.path.join(source, 'converted'); os.makedirs(converted, exist_ok=True)
        color.filepath_raw = os.path.join(converted, character + '_' + part + '_color.jpg'); color.save()
        color = bpy.data.images.load(color.filepath_raw, check_existing=False)
    color.pack(); tex = nodes.new('ShaderNodeTexImage'); tex.image = color; links.new(tex.outputs['Color'], shader.inputs['Base Color'])
    if part == 'opacity':
        links.new(tex.outputs['Alpha'], shader.inputs['Alpha']); mat.surface_render_method = 'DITHERED'; mat.use_transparency_overlap = False
    else:
        image = body_images['normal'] if part == 'body' else bpy.data.images.load(os.path.join(char_dir, prefix + '_' + part + '_normal.tga'), check_existing=False)
        image.colorspace_settings.name = 'Non-Color'
        if image.size[0] > 512: image.scale(512, 512)
        image.file_format = 'PNG'; image.pack(); normal_tex = nodes.new('ShaderNodeTexImage'); normal_tex.image = image
        normal = nodes.new('ShaderNodeNormalMap'); links.new(normal_tex.outputs['Color'], normal.inputs['Color']); links.new(normal.outputs['Normal'], shader.inputs['Normal'])

# Motion: as the crowd's converter (world-space retarget, planar root travel removed).
body_names = {'Bip01 Pelvis', 'Bip01 Spine', 'Bip01 Spine1', 'Bip01 Spine2', 'Bip01 Neck', 'Bip01 Head'}
body_names.update(b.name for b in rig.data.bones if any(t in b.name for t in ['Clavicle', 'UpperArm', 'Forearm', 'Hand', 'Finger', 'Thigh', 'Calf', 'Foot', 'Toe']))
rig.animation_data_create(); rig.animation_data.action = None
for old in list(bpy.data.actions): bpy.data.actions.remove(old)
bpy.context.scene.render.fps = 30
clip_info = []
for label in ['idle', 'walk', 'run']:
    filename = os.path.basename(clips[label])
    before = set(bpy.data.objects); before_actions = set(bpy.data.actions)
    bpy.ops.import_scene.fbx(filepath=os.path.join(source, filename), use_anim=True)
    imported = list(set(bpy.data.objects) - before); actor = next(o for o in imported if o.type == 'ARMATURE')
    src_action = actor.animation_data.action; start, end = map(int, src_action.frame_range)
    if label == 'idle': end = min(end, start + IDLE_FRAMES - 1)
    samples = []; origin = None; last_origin = None
    for frame in range(start, end + 1):
        bpy.context.scene.frame_set(frame); bpy.context.view_layer.update()
        pelvis = actor.matrix_world @ actor.pose.bones['Bip01 Pelvis'].matrix
        xy = Vector((pelvis.translation.x, pelvis.translation.y, 0))
        if origin is None: origin = xy.copy()
        last_origin = xy.copy()
        desired = {}
        for name in body_names:
            if name not in actor.pose.bones: continue
            world = actor.matrix_world @ actor.pose.bones[name].matrix
            world.translation -= xy
            desired[name] = rig.matrix_world.inverted() @ root.matrix_world @ world
        samples.append(desired)
    action = bpy.data.actions.new(label); rig.animation_data.action = action
    for index, desired in enumerate(samples):
        for name, matrix in desired.items():
            bone = rig.pose.bones[name]; parent = bone.parent
            parent_matrix = desired.get(parent.name) if parent else None
            if parent and parent_matrix is None: parent_matrix = parent.matrix
            kwargs = {'invert': True}
            if parent: kwargs.update(parent_matrix=parent_matrix, parent_matrix_local=parent.bone.matrix_local)
            basis = bone.bone.convert_local_to_pose(matrix, bone.bone.matrix_local, **kwargs)
            bone.rotation_mode = 'QUATERNION'; bone.location, bone.rotation_quaternion, bone.scale = basis.decompose()
            bone.keyframe_insert('location', frame=index + 1); bone.keyframe_insert('rotation_quaternion', frame=index + 1); bone.keyframe_insert('scale', frame=index + 1)
    for curve in action_fcurves(action):
        for key in curve.keyframe_points: key.interpolation = 'LINEAR'
    duration = (end - start) / 30
    speed = (last_origin - origin).length / duration if duration else 0
    if label == 'walk' and speed > .1: root['walkSpeedMps'] = round(speed, 4)
    if label == 'run' and speed > .1: root['runSpeedMps'] = round(speed, 4)
    clip_info.append({'name': label, 'frames': len(samples), 'duration': duration, 'sourceSpeed': speed})
    slot = rig.animation_data.action_slot if hasattr(rig.animation_data, 'action_slot') else None
    rig.animation_data.action = None
    track = rig.animation_data.nla_tracks.new(); track.name = label; strip = track.strips.new(label, 1, action)
    if slot is not None and hasattr(strip, 'action_slot'): strip.action_slot = slot
    strip.action_frame_start = 1; strip.action_frame_end = len(samples)
    for obj in imported: bpy.data.objects.remove(obj, do_unlink=True)
    for other in list(set(bpy.data.actions) - before_actions):
        if other != action and other.users == 0: bpy.data.actions.remove(other)
rig.animation_data.action = None
for track in rig.animation_data.nla_tracks: track.mute = True
for bone in rig.pose.bones: bone.matrix_basis = Matrix.Identity(4)
bpy.context.scene.frame_set(1); bpy.context.view_layer.update()
points = [mesh.matrix_world @ v.co for v in mesh.data.vertices]; floor = min(p.z for p in points)
root.location.z -= floor
root['heightM'] = round(max(p.z for p in points) - floor, 4)
bpy.context.view_layer.update()
world_matrix = mesh.matrix_world.copy(); mesh.parent = None; mesh.matrix_world = world_matrix
for track in rig.animation_data.nla_tracks: track.mute = False
for obj in list(bpy.data.objects):
    if obj != root and obj != rig and obj != mesh: bpy.data.objects.remove(obj, do_unlink=True)
bpy.context.scene.frame_set(1); bpy.context.view_layer.update()
bpy.ops.export_scene.gltf(filepath=output, export_format='GLB', export_extras=True, export_yup=True, export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_frame_step=1, export_optimize_animation_size=True, export_skins=True, export_def_bones=False, export_tangents=True, export_morph=False, export_image_format='AUTO', export_jpeg_quality=90)
with open(output, 'rb') as handle: glb = handle.read()
json_length = struct.unpack_from('<I', glb, 12)[0]
document = json.loads(glb[20:20 + json_length])
with open(os.path.join(HERE, '..', 'LICENSE.md')) as handle: notice = handle.read()
document['asset']['copyright'] = notice
encoded = json.dumps(document, separators=(',', ':')).encode('utf8')
encoded += b' ' * ((-len(encoded)) % 4)
remaining = glb[20 + json_length:]
with open(output, 'wb') as handle:
    handle.write(struct.pack('<4sII', b'glTF', 2, 20 + len(encoded) + len(remaining)))
    handle.write(struct.pack('<II', len(encoded), 0x4e4f534a)); handle.write(encoded); handle.write(remaining)
print('RUNNER_INFO', json.dumps({'character': character, 'id': entry['id'], 'height': root['heightM'], 'clips': clip_info, 'wardrobe': report, 'output': output, 'bytes': os.path.getsize(output)}))
