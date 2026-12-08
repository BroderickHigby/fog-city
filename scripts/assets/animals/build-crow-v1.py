"""Build the shipped American crow models from their rigged source: crow-closed and crow-open.

Usage (headless, Blender 5.3.0; scripts/assets/animals/run-crow-v1.py runs both jobs and
writes the provenance):

  blender -b --factory-startup --python-exit-code 1 --python scripts/assets/animals/build-crow-v1.py -- \
      --job {crow-closed,crow-open} --src-dir artifacts/tripo/crow-v1 --out-dir DIR

Follows the exact retopology, skinning, Cycles atlas bake, and 4-LOD GLB contract established by
scripts/assets/animals/build-animals-v1.py so crow-closed and crow-open share the 52-bone Bird_Rig
joint order and load cleanly through eo-agents creatures.rs.
"""

import argparse
import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector

PINNED_BLENDER = (5, 3, 0)
ATLAS_PX = 1024
JPEG_QUALITY = 90
BAKE_MARGIN = 8
NORMAL_DIFFUSION_STEPS = 2
FACING = '+Z (glTF); the sources face -Y in Blender, which the exporter turns into +Z'

# A real American crow (Corvus brachyrhynchos) is 40-53 cm bill tip to tail tip (Cornell Lab,
# All About Birds) with a 85-100 cm wingspan. Standing with its neck slightly tucked, the rest
# pose is matched to 0.42 m (noticeably larger than the 0.30 m standing rock pigeon).
CROW_FIELD_GUIDE_LENGTH_M = (0.40, 0.53)
CROW_STANDING_LENGTH_M = 0.42

EYELIDS_BONES = ['Eyelid_Upper.L', 'Eyelid_Lower.L', 'Eyelid_Upper.R', 'Eyelid_Lower.R']
EYELIDS_IDLE = ['Bird_Eyelid_Upper.L_Idle', 'Bird_Eyelid_Lower.L_Idle',
                'Bird_Eyelid_Upper.R_Idle', 'Bird_Eyelid_Lower.R_Idle']
EYELIDS_FLY = ['Bird_Eyelid_Upper.L_Fly', 'Bird_Eyelid_Lower.L_Fly',
               'Bird_Eyelid_Upper.R_Fly', 'Bird_Eyelid_Lower.R_Fly']
BEAK_INSIDE_IDLE = ['Beak_InnerMouth_Idle', 'Beak_LowerInner_Idle', 'Beak_Palate_Idle', 'Beak_Tongue_Idle']
BEAK_INSIDE_FLY = ['Beak_InnerMouth_Fly', 'Beak_LowerInner_Fly', 'Beak_Palate_Fly', 'Beak_Tongue_Fly']

CROW = dict(
    blend='american_crow_rigged.blend', rig='Bird_Rig',
    flat={},
    remesh_pose=None,
    deform_extra=['Root'] + EYELIDS_BONES,
    voxel=0.0014, min_island=0.002,
    lods=[6000, 2000, 600, 200],
    lod_voxel={3: 0.004},
    clips=[('Walk', 'Bird_Walk'), ('Idle', 'Bird_Idle'), ('Eat', 'Bird_Eat'), ('Fly', 'Bird_Fly'),
           ('TakeOff', 'cut:Bird_Walk_And_Fly'), ('Land', 'Bird_Land')],
    bake=dict(cage=0.005, ray=0.015, ao=0.04),
    takeoff=dict(first=104, last_window=(128, 142)),
)
JOBS = {
    'crow-closed': dict(CROW, body=['Bird_Mesh_Idle'] + BEAK_INSIDE_IDLE,
                        parts={'eyelids': (EYELIDS_IDLE, (0,), 40)}, out='crow-closed'),
    'crow-open': dict(CROW, body=['Bird_Mesh_Fly'] + BEAK_INSIDE_FLY,
                      parts={'eyelids': (EYELIDS_FLY, (0,), 40)}, out='crow-open'),
}


def log(*a):
    print('[crow]', *a, flush=True)


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument('--job', required=True, choices=list(JOBS))
    ap.add_argument('--src-dir', required=True)
    ap.add_argument('--out-dir', required=True)
    ap.add_argument('--keep-blend', action='store_true')
    return ap.parse_args(argv)


def scene():
    return bpy.context.scene


def link(ob):
    scene().collection.objects.link(ob)
    return ob


def select_only(*obs):
    for o in scene().objects:
        o.select_set(False)
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def tris_of(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def apply_modifier(ob, mod):
    select_only(ob)
    bpy.ops.object.modifier_apply(modifier=mod.name)


def remove_object(ob):
    me = ob.data if ob.type == 'MESH' else None
    bpy.data.objects.remove(ob, do_unlink=True)
    if me is not None and me.users == 0:
        bpy.data.meshes.remove(me)


def deform_names(rig):
    return [b.name for b in rig.data.bones if b.use_deform]


def static_copy(src, name, bone_group=None):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = src.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
    me.name = name
    me.transform(ev.matrix_world)
    ob = link(bpy.data.objects.new(name, me))
    for g in src.vertex_groups:
        ob.vertex_groups.new(name=g.name)
    if bone_group:
        vg = ob.vertex_groups.get(bone_group) or ob.vertex_groups.new(name=bone_group)
        vg.add(list(range(len(me.vertices))), 1.0, 'REPLACE')
    return ob


def join(obs, name):
    obs = [o for o in obs if o is not None]
    select_only(*obs)
    if len(obs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = name
    ob.data.name = name
    return ob


def triangulate(ob):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.to_mesh(ob.data)
    bm.free()


def coords(ob):
    co = np.empty(len(ob.data.vertices) * 3)
    ob.data.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


def set_coords(ob, P):
    ob.data.vertices.foreach_set('co', np.asarray(P, dtype=np.float64).ravel())
    ob.data.update()


def armature_mod(ob, rig):
    for m in list(ob.modifiers):
        if m.type == 'ARMATURE':
            ob.modifiers.remove(m)
    mod = ob.modifiers.new('Armature', 'ARMATURE')
    mod.object = rig
    mod.use_vertex_groups = True
    mod.use_bone_envelopes = False
    mod.use_deform_preserve_volume = False
    return mod


def unhide_all():
    def walk(lc):
        lc.exclude = False
        lc.hide_viewport = False
        for c in lc.children:
            walk(c)
    walk(bpy.context.view_layer.layer_collection)
    for c in bpy.data.collections:
        c.hide_viewport = False
        c.hide_render = False
    for o in bpy.data.objects:
        o.hide_viewport = False
        o.hide_render = False
        o.hide_set(False)


def mute_constraints(rig, mute):
    for pb in rig.pose.bones:
        for c in pb.constraints:
            c.mute = mute


def weight_matrix(ob, names):
    col = {g.index: names.index(g.name) for g in ob.vertex_groups if g.name in names}
    W = np.zeros((len(ob.data.vertices), len(names)))
    for v in ob.data.vertices:
        for g in v.groups:
            j = col.get(g.group)
            if j is not None:
                W[v.index, j] += g.weight
    s = W.sum(axis=1)
    W[s > 0] /= s[s > 0, None]
    return W, s > 0


def clean_weights(ob, names, limit=4):
    W, has = weight_matrix(ob, names)
    if not has.all():
        raise SystemExit(f'{ob.name}: {int((~has).sum())} vertices carry no deform weight')
    order = np.argsort(-W, axis=1, kind='stable')[:, :limit]
    keep = np.zeros_like(W)
    rows = np.arange(len(W))[:, None]
    keep[rows, order] = W[rows, order]
    keep[keep < 1e-3] = 0.0
    keep /= keep.sum(axis=1, keepdims=True)
    for g in list(ob.vertex_groups):
        ob.vertex_groups.remove(g)
    groups = [ob.vertex_groups.new(name=n) for n in names]
    for j, g in enumerate(groups):
        idx = np.nonzero(keep[:, j])[0]
        for i in idx:
            g.add([int(i)], float(keep[i, j]), 'REPLACE')
    return keep


def deform_matrices(rig, names):
    out = np.empty((len(names), 4, 4))
    for j, n in enumerate(names):
        out[j] = np.array(rig.pose.bones[n].matrix @ rig.data.bones[n].matrix_local.inverted())
    return out


def skin_points(P, W, D):
    M = np.einsum('vb,bij->vij', W, D)
    Ph = np.concatenate([P, np.ones((len(P), 1))], axis=1)
    return np.einsum('vij,vj->vi', M, Ph)[:, :3]


def unskin_points(P, W, D):
    M = np.einsum('vb,bij->vij', W, D)
    Ph = np.concatenate([P, np.ones((len(P), 1))], axis=1)
    return np.linalg.solve(M, Ph[..., None])[..., 0][:, :3]


def transfer_weights(dst, src, names):
    for n in names:
        if dst.vertex_groups.get(n) is None:
            dst.vertex_groups.new(name=n)
    mod = dst.modifiers.new('weights', 'DATA_TRANSFER')
    mod.object = src
    mod.use_vert_data = True
    mod.data_types_verts = {'VGROUP_WEIGHTS'}
    mod.vert_mapping = 'POLYINTERP_NEAREST'
    mod.layers_vgroup_select_src = 'ALL'
    mod.layers_vgroup_select_dst = 'NAME'
    mod.mix_mode = 'REPLACE'
    mod.mix_factor = 1.0
    apply_modifier(dst, mod)


def drop_small_islands(ob, min_fraction):
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.verts.ensure_lookup_table()
    seen = np.zeros(len(bm.verts), dtype=bool)
    islands = []
    for v in bm.verts:
        if seen[v.index]:
            continue
        stack, members = [v], []
        seen[v.index] = True
        while stack:
            x = stack.pop()
            members.append(x)
            for e in x.link_edges:
                y = e.other_vert(x)
                if not seen[y.index]:
                    seen[y.index] = True
                    stack.append(y)
        islands.append(members)
    biggest = max(len(i) for i in islands)
    dead = [v for i in islands if len(i) < min_fraction * biggest for v in i]
    bmesh.ops.delete(bm, geom=dead, context='VERTS')
    bm.to_mesh(ob.data)
    bm.free()
    return len(islands), sum(1 for i in islands if len(i) >= min_fraction * biggest)


def decimate_to(ob, target, symmetric=True):
    for _ in range(3):
        now = tris_of(ob)
        if now <= target * 1.01:
            break
        mod = ob.modifiers.new('decimate', 'DECIMATE')
        mod.decimate_type = 'COLLAPSE'
        mod.ratio = target / now
        mod.use_collapse_triangulate = True
        mod.use_symmetry = symmetric
        mod.symmetry_axis = 'X'
        apply_modifier(ob, mod)
    triangulate(ob)


def diffuse_normals(ob, steps=NORMAL_DIFFUSION_STEPS):
    me = ob.data
    triangulate(ob)
    P = coords(ob)
    F = np.empty(len(me.polygons) * 3, dtype=np.int64)
    me.polygons.foreach_get('vertices', F)
    F = F.reshape(-1, 3)
    fn = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    N = np.zeros_like(P)
    for k in range(3):
        np.add.at(N, F[:, k], fn)
    E = np.empty(len(me.edges) * 2, dtype=np.int64)
    me.edges.foreach_get('vertices', E)
    E = E.reshape(-1, 2)
    deg = np.bincount(E.ravel(), minlength=len(P)).astype(np.float64)
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
    for _ in range(steps):
        acc = N.copy()
        np.add.at(acc, E[:, 0], N[E[:, 1]])
        np.add.at(acc, E[:, 1], N[E[:, 0]])
        N = acc / (1.0 + deg[:, None])
        N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
    me.shade_smooth()
    me.normals_split_custom_set_from_vertices([tuple(n) for n in N])


def unwrap(ob, margin=0.004):
    select_only(ob)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), margin_method='FRACTION', island_margin=margin,
                             area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=margin, shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')


def face_tag(ob, value):
    attr = ob.data.attributes.get('part') or ob.data.attributes.new('part', 'INT', 'FACE')
    attr.data.foreach_set('value', [value] * len(ob.data.polygons))


def keep_parts(ob, allowed):
    attr = ob.data.attributes['part']
    vals = np.empty(len(ob.data.polygons), dtype=np.int32)
    attr.data.foreach_get('value', vals)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.faces.ensure_lookup_table()
    dead = [bm.faces[i] for i in np.nonzero(~np.isin(vals, allowed))[0]]
    bmesh.ops.delete(bm, geom=dead, context='FACES')
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bm.to_mesh(ob.data)
    bm.free()


def transfer_uvs_by_island(dst, src):
    from bpy_extras.mesh_utils import mesh_linked_uv_islands
    from mathutils.bvhtree import BVHTree
    from mathutils.geometry import barycentric_transform
    sm = src.data
    triangulate(src)
    uvl = sm.uv_layers[0]
    co = [v.co.copy() for v in sm.vertices]
    tris = [tuple(p.vertices) for p in sm.polygons]
    tri_uv = [[uvl.data[li].uv.copy() for li in p.loop_indices] for p in sm.polygons]
    island_of = np.zeros(len(tris), dtype=np.int64)
    islands = mesh_linked_uv_islands(sm)
    for i, faces in enumerate(islands):
        island_of[faces] = i
    whole = BVHTree.FromPolygons(co, tris)
    per = []
    for faces in islands:
        per.append((BVHTree.FromPolygons(co, [tris[f] for f in faces]), faces))
    dm = dst.data
    uv_dst = dm.uv_layers.new(name=uvl.name)
    for p in dm.polygons:
        c = sum((dm.vertices[v].co for v in p.vertices), Vector()) / len(p.vertices)
        _, _, fi, _ = whole.find_nearest(c)
        tree, faces = per[island_of[fi]]
        for li in p.loop_indices:
            q = dm.vertices[dm.loops[li].vertex_index].co
            hit, _, j, _ = tree.find_nearest(q)
            f = faces[j]
            a, b, d = (co[v] for v in tris[f])
            ua, ub, ud = (Vector((u.x, u.y, 0.0)) for u in tri_uv[f])
            uv = barycentric_transform(hit, a, b, d, ua, ub, ud)
            uv_dst.data[li].uv = (uv.x, uv.y)


def voxel_lod(src, voxel, target, names):
    name = src.name
    me = src.data.copy()
    ob = link(bpy.data.objects.new(f'{name}:voxel', me))
    for a in [a for a in me.attributes if a.name == 'part']:
        me.attributes.remove(a)
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    mod = ob.modifiers.new('voxel', 'REMESH')
    mod.mode = 'VOXEL'
    mod.voxel_size = voxel
    mod.adaptivity = 0.0
    apply_modifier(ob, mod)
    drop_small_islands(ob, 0.01)
    decimate_to(ob, target, symmetric=True)
    for g in src.vertex_groups:
        ob.vertex_groups.new(name=g.name)
    transfer_uvs_by_island(ob, src)
    transfer_weights(ob, src, names)
    clean_weights(ob, names)
    remove_object(src)
    ob.name = name
    return ob


def bounds(ob):
    P = coords(ob)
    return P.min(axis=0), P.max(axis=0)


def source_socket(sock):
    return sock.links[0].from_socket if sock.is_linked else None


def bake_material(mat, flat):
    m = mat.copy()
    m.name = f'bake:{mat.name}'
    nt = m.node_tree
    N, L = nt.nodes, nt.links
    out = next(n for n in N if n.type == 'OUTPUT_MATERIAL' and n.is_active_output)
    bsdf = next((n for n in N if n.type == 'BSDF_PRINCIPLED'), None)
    if bsdf is None:
        bsdf = N.new('ShaderNodeBsdfPrincipled')
    if mat.name in flat:
        for l in list(bsdf.inputs['Base Color'].links) + list(bsdf.inputs['Roughness'].links):
            L.remove(l)
        bsdf.inputs['Base Color'].default_value = (*flat[mat.name][0], 1.0)
        bsdf.inputs['Roughness'].default_value = flat[mat.name][1]
        bsdf.inputs['Metallic'].default_value = 0.0
    emit = N.new('ShaderNodeEmission')
    emit.inputs['Strength'].default_value = 1.0
    comb = N.new('ShaderNodeCombineColor')
    ao = N.new('ShaderNodeAmbientOcclusion')
    ao.samples = 16
    ao.only_local = False
    passes = {}
    base = source_socket(bsdf.inputs['Base Color'])
    passes['albedo'] = base if base is not None else tuple(bsdf.inputs['Base Color'].default_value)
    for ch, name in (('Green', 'Roughness'), ('Blue', 'Metallic')):
        s = source_socket(bsdf.inputs[name])
        if s is not None:
            L.new(s, comb.inputs[ch])
        else:
            comb.inputs[ch].default_value = bsdf.inputs[name].default_value
    L.new(ao.outputs['AO'], comb.inputs['Red'])
    passes['orm'] = comb.outputs['Color']
    return m, dict(out=out, bsdf=bsdf, emit=emit, passes=passes, ao=ao)


def route(info, which):
    nt = info['out'].id_data
    L = nt.links
    for l in list(info['out'].inputs['Surface'].links):
        L.remove(l)
    for l in list(info['emit'].inputs['Color'].links):
        L.remove(l)
    if which == 'normal':
        L.new(info['bsdf'].outputs[0], info['out'].inputs['Surface'])
        return
    src = info['passes'][which]
    if isinstance(src, tuple):
        info['emit'].inputs['Color'].default_value = src
    else:
        L.new(src, info['emit'].inputs['Color'])
    L.new(info['emit'].outputs['Emission'], info['out'].inputs['Surface'])


def bake_atlas(low, highs, res, flat, cage, ray, ao_dist, name):
    sc = scene()
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.use_denoising = False
    sc.cycles.use_adaptive_sampling = False
    sc.cycles.seed = 0
    sc.cycles.use_animated_seed = False
    sc.cycles.sample_clamp_direct = 0.0
    sc.cycles.sample_clamp_indirect = 0.0
    bk = sc.render.bake
    bk.use_selected_to_active = True
    bk.use_cage = False
    bk.cage_extrusion = cage
    bk.max_ray_distance = ray
    bk.margin = BAKE_MARGIN
    bk.margin_type = 'EXTEND'
    bk.normal_space = 'TANGENT'
    bk.normal_r, bk.normal_g, bk.normal_b = 'POS_X', 'POS_Y', 'POS_Z'
    for attr in ('visible_camera', 'visible_diffuse', 'visible_glossy', 'visible_transmission',
                 'visible_volume_scatter', 'visible_shadow'):
        setattr(low, attr, False)
    infos = []
    for h in highs:
        for slot in h.material_slots:
            if slot.material is None:
                continue
            m, info = bake_material(slot.material, flat)
            info['ao'].inputs['Distance'].default_value = ao_dist
            slot.material = m
            infos.append(info)
    target = bpy.data.materials.new(f'{name}:bake-target')
    tex = target.node_tree.nodes.new('ShaderNodeTexImage')
    target.node_tree.nodes.active = tex
    low.data.materials.clear()
    low.data.materials.append(target)
    select_only(low, *highs)
    for h in highs:
        h.select_set(True)
    low.select_set(True)
    bpy.context.view_layer.objects.active = low
    got = {}
    for which, kind, samples in (('albedo', 'EMIT', 16), ('normal', 'NORMAL', 16), ('orm', 'EMIT', 64)):
        img = bpy.data.images.new(f'{name}-{which}', res, res, alpha=False, float_buffer=True)
        img.colorspace_settings.name = 'Non-Color'
        tex.image = img
        for info in infos:
            route(info, which)
        sc.cycles.samples = samples
        log(f'{name}: baking {which} ({samples} samples)')
        bpy.ops.object.bake(type=kind, margin=BAKE_MARGIN, margin_type='EXTEND', use_clear=True,
                            use_selected_to_active=True, cage_extrusion=cage, max_ray_distance=ray)
        px = np.empty(res * res * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        got[which] = px.reshape(res, res, 4)[:, :, :3].astype(np.float64)
        bpy.data.images.remove(img)
    low.data.materials.clear()
    bpy.data.materials.remove(target)
    for attr in ('visible_camera', 'visible_diffuse', 'visible_glossy', 'visible_transmission',
                 'visible_volume_scatter', 'visible_shadow'):
        setattr(low, attr, True)

    def srgb8(x):
        x = np.clip(x, 0.0, 1.0)
        s = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)
        return np.clip(np.round(s * 255.0), 0, 255).astype(np.uint8)

    def lin8(x):
        return np.clip(np.round(np.clip(x, 0.0, 1.0) * 255.0), 0, 255).astype(np.uint8)

    return dict(albedo=srgb8(got['albedo']), normal=lin8(got['normal']), orm=lin8(got['orm']))


def write_image(rgb8, path, fmt, colorspace):
    h, w, _ = rgb8.shape
    img = bpy.data.images.new(os.path.basename(path), w, h, alpha=False)
    img.colorspace_settings.name = 'Non-Color'
    px = np.ones((h, w, 4), dtype=np.float32)
    px[:, :, :3] = rgb8.astype(np.float32) / 255.0
    img.pixels.foreach_set(px.ravel())
    img.file_format = fmt
    img.filepath_raw = path
    img.save(filepath=path, quality=JPEG_QUALITY if fmt == 'JPEG' else 90)
    bpy.data.images.remove(img)
    out = bpy.data.images.load(path)
    out.colorspace_settings.name = colorspace
    return out


def plain_material(ob, name, imgs):
    m = bpy.data.materials.get(name)
    if m is None:
        a = imgs['albedo'].reshape(-1, 3).astype(np.float64) / 255.0
        o = imgs['orm'].reshape(-1, 3).astype(np.float64) / 255.0
        used = a.sum(axis=1) > 0
        srgb = a[used].mean(axis=0)
        lin = np.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)
        m = bpy.data.materials.new(name)
        m.use_backface_culling = True
        bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        bsdf.inputs['Base Color'].default_value = (*[round(float(x), 4) for x in lin], 1.0)
        bsdf.inputs['Roughness'].default_value = round(float(o[used, 1].mean()), 4)
        bsdf.inputs['Metallic'].default_value = 0.0
    ob.data.materials.clear()
    ob.data.materials.append(m)
    return m


def final_material(ob, name, albedo, normal, orm):
    m = bpy.data.materials.get(name)
    if m is not None:
        ob.data.materials.clear()
        ob.data.materials.append(m)
        return m
    m = bpy.data.materials.new(name)
    m.use_backface_culling = True
    nt = m.node_tree
    N, L = nt.nodes, nt.links
    bsdf = next(n for n in N if n.type == 'BSDF_PRINCIPLED')
    t0 = N.new('ShaderNodeTexImage')
    t0.image = albedo
    L.new(t0.outputs['Color'], bsdf.inputs['Base Color'])
    t1 = N.new('ShaderNodeTexImage')
    t1.image = orm
    sep = N.new('ShaderNodeSeparateColor')
    L.new(t1.outputs['Color'], sep.inputs['Color'])
    L.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    L.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
    t2 = N.new('ShaderNodeTexImage')
    t2.image = normal
    nm = N.new('ShaderNodeNormalMap')
    L.new(t2.outputs['Color'], nm.inputs['Color'])
    L.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    ob.data.materials.clear()
    ob.data.materials.append(m)
    return m


def export_glb(path, objs, animations):
    select_only(*objs)
    props = bpy.ops.export_scene.gltf.get_rna_type().properties
    kw = dict(filepath=path, export_format='GLB', use_selection=True, use_visible=False, use_renderable=False,
              export_image_format='AUTO', export_texcoords=True, export_normals=True, export_tangents=False,
              export_materials='EXPORT', export_yup=True, export_apply=False, export_extras=False,
              export_cameras=False, export_lights=False, export_morph=False,
              export_skins=True, export_def_bones=True, export_all_influences=False, export_influence_nb=4,
              export_rest_position_armature=True, export_animations=animations)
    if animations:
        kw.update(export_animation_mode='ACTIONS', export_force_sampling=True, export_frame_step=1,
                  export_anim_slide_to_zero=True, export_reset_pose_bones=True, export_bake_animation=False,
                  export_optimize_animation_size=True, export_anim_single_armature=True)
    vc = props['export_vertex_color'].enum_items.keys() if 'export_vertex_color' in props else []
    if 'NONE' in vc:
        kw['export_vertex_color'] = 'NONE'
    if 'export_all_vertex_colors' in props:
        kw['export_all_vertex_colors'] = False
    if 'export_attributes' in props:
        kw['export_attributes'] = False
    if 'export_shared_accessors' in props:
        kw['export_shared_accessors'] = False
    bpy.ops.export_scene.gltf(**{k: v for k, v in kw.items() if k in props or k == 'filepath'})


def exporter_version():
    import io_scene_gltf2
    return '.'.join(str(x) for x in io_scene_gltf2.bl_info['version'])


def key_basis(rig, bases, frame):
    for pb in rig.pose.bones:
        m = bases[pb.name]
        loc, rot, scl = m.decompose()
        pb.location = loc
        pb.scale = scl
        if pb.rotation_mode == 'QUATERNION':
            prev = Quaternion(pb.rotation_quaternion)
            if prev.dot(rot) < 0:
                rot.negate()
            pb.rotation_quaternion = rot
            path = 'rotation_quaternion'
        elif pb.rotation_mode == 'AXIS_ANGLE':
            ax, ang = rot.to_axis_angle()
            pb.rotation_axis_angle = (ang, *ax)
            path = 'rotation_axis_angle'
        else:
            pb.rotation_euler = rot.to_euler(pb.rotation_mode, pb.rotation_euler)
            path = 'rotation_euler'
        for p in ('location', path, 'scale'):
            pb.keyframe_insert(p, frame=frame, group=pb.name)


def rest_pose_of(rig, bone, P, root_identity):
    return bone.matrix_local.copy() if bone.name in root_identity and bone.parent is None else P[bone.name]


def bases_from_pose(rig, P, root_identity=()):
    out = {}
    for b in rig.data.bones:
        rest = b.matrix_local
        if b.name in root_identity:
            out[b.name] = Matrix.Identity(4)
            continue
        if b.parent is None:
            out[b.name] = rest.inverted() @ P[b.name]
        else:
            ppose = rest_pose_of(rig, b.parent, P, root_identity)
            rel = b.parent.matrix_local.inverted() @ rest
            out[b.name] = rel.inverted() @ ppose.inverted() @ P[b.name]
    return out


def new_action(rig, name):
    act = bpy.data.actions.new(name)
    rig.animation_data_create()
    rig.animation_data.action = act
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    return act


def cut_takeoff(rig, spec):
    sc = scene()
    src = bpy.data.actions[spec['clips_src']['TakeOff']]
    rig.animation_data.action = src
    fly = bpy.data.actions['Bird_Fly']
    wings = [b.name for b in rig.data.bones if b.name.startswith(('Wing_', 'Clavicle', 'Feather_'))]

    def local(names):
        return {n: rig.pose.bones[n].matrix_basis.copy() for n in names}

    rig.animation_data.action = fly
    sc.frame_set(int(fly.frame_range[0]))
    fly0 = local(wings)
    rig.animation_data.action = src
    first = spec['takeoff']['first']
    lo, hi = spec['takeoff']['last_window']
    best = None
    for f in range(lo, hi + 1):
        sc.frame_set(f)
        cur = local(wings)
        d = sum(abs(cur[n].to_quaternion().rotation_difference(fly0[n].to_quaternion()).angle) for n in wings)
        if best is None or d < best[0] - 1e-9:
            best = (d, f)
    last = best[1]
    pivot = rig.data.bones['Spine'].head_local.copy()
    frames = []
    for f in range(first, last + 1):
        sc.frame_set(f)
        P = {b.name: rig.pose.bones[b.name].matrix.copy() for b in rig.data.bones}
        R = P['Root']
        pitch = rig.pose.bones['Root'].matrix_basis.to_euler('XYZ').x
        newR = Matrix.Translation(pivot) @ Matrix.Rotation(pitch, 4, 'X') @ Matrix.Translation(-pivot)
        fix = newR @ R.inverted()
        frames.append({n: (Matrix.Identity(4) if n == 'Root' else fix @ m) for n, m in P.items()})
    out = new_action(rig, 'TakeOff')
    for i, P in enumerate(frames):
        key_basis(rig, bases_from_pose(rig, P, root_identity=('Root',)), i + 1)
    return out, dict(source=f'{os.path.basename(spec["blend"])} action {src.name}, frames {first}-{last}',
                     method='in place: Root path, turn and bank dropped; Root pitch kept as Pelvis pitch about the Spine head; '
                            f'last frame = the wingbeat in frames {lo}-{hi} closest to Fly frame 1')


def clip_root_travel(rig, act):
    sc = scene()
    rig.animation_data.action = act
    root = next(b for b in rig.data.bones if b.use_deform and (b.parent is None or not b.parent.use_deform))
    f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
    pts = []
    for f in range(f0, f1 + 1):
        sc.frame_set(f)
        h = rig.pose.bones[root.name].head
        pts.append((h.x, h.z, -h.y))
    pts = np.array(pts)
    return dict(rootJoint=root.name, frames=f1 - f0 + 1,
                travelM=[round(float(x), 4) for x in pts[-1] - pts[0]],
                minM=[round(float(x), 4) for x in pts.min(axis=0)],
                maxM=[round(float(x), 4) for x in pts.max(axis=0)])


def build_crow(spec, out_dir, keep_blend):
    sc = scene()
    rig = bpy.data.objects[spec['rig']]
    keep = set(spec['body']) | {n for objs, _, _ in spec['parts'].values() for n in objs} | {rig.name}
    for ob in list(bpy.data.objects):
        if ob.name not in keep | {'Bird_Mesh_Idle'}:
            bpy.data.objects.remove(ob, do_unlink=True)
    for ob in bpy.data.objects:
        if ob.type == 'MESH' and ob.animation_data:
            ob.animation_data_clear()
    unhide_all()

    # One real-world scale for both crow meshes, from the wings-folded scan at rest (bill tip to tail tip).
    rig.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    probe = static_copy(bpy.data.objects['Bird_Mesh_Idle'], 'probe')
    mn, mx = bounds(probe)
    remove_object(probe)
    rig.data.pose_position = 'POSE'
    length = float(mx[1] - mn[1])
    game_scale = dict(
        value=round(CROW_STANDING_LENGTH_M / length, 4),
        modelLengthM=round(length, 4),
        standingLengthM=CROW_STANDING_LENGTH_M,
        fieldGuideLengthM=list(CROW_FIELD_GUIDE_LENGTH_M),
        note='the wings-folded American crow scan at rest (standing), bill tip to tail tip, matched to a '
             '0.42 m standing American crow (Cornell Lab All About Birds: 0.40-0.53 m total length); '
             'the same value applies to both crow-closed and crow-open meshes',
    )

    for ob in list(bpy.data.objects):
        if ob.name not in keep:
            remove_object(ob)
    if rig.parent is not None or rig.matrix_world != Matrix.Identity(4):
        raise SystemExit(f'{rig.name} is not at the origin')
    for n in spec['deform_extra']:
        rig.data.bones[n].use_deform = True
    names = deform_names(rig)
    log(f'{spec["out"]}: {len(names)} deform bones, gameScale={game_scale["value"]}')
    fps = sc.render.fps / sc.render.fps_base
    report = dict(job=spec['out'], blender=bpy.app.version_string, gltfExporter=exporter_version(), fps=fps,
                  joints=names, facing=FACING)

    spec = dict(spec, clips_src={k: v.split(':')[-1] for k, v in spec['clips']})
    clip_actions, clip_notes = {}, {}
    for name, srcname in spec['clips']:
        if srcname.startswith('cut:'):
            act, note = cut_takeoff(rig, spec)
        else:
            act, note = bpy.data.actions[srcname], dict(source=f'{os.path.basename(spec["blend"])} action {srcname}')
        clip_actions[name] = act
        clip_notes[name] = note

    mute_constraints(rig, True)
    rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    rig.data.pose_position = 'REST'
    bpy.context.view_layer.update()

    def high_of(objnames, tag):
        parts = []
        for n in objnames:
            src = bpy.data.objects[n]
            bone = src.parent_bone if src.parent_type == 'BONE' else None
            parts.append(static_copy(src, f'high:{n}', bone_group=bone))
        return join(parts, f'high:{tag}')

    high_body = high_of(spec['body'], 'body')
    high_parts = {k: high_of(objs, k) for k, (objs, _, _) in spec['parts'].items()}
    low_parts, parts_lod0 = {}, 0
    for k, (objs, lods, per) in spec['parts'].items():
        pieces = []
        for n in objs:
            src = bpy.data.objects[n]
            piece = static_copy(src, f'low:{n}', bone_group=src.parent_bone if src.parent_type == 'BONE' else None)
            decimate_to(piece, per, symmetric=False)
            pieces.append(piece)
        low_parts[k] = join(pieces, f'low:{k}')
        parts_lod0 += tris_of(low_parts[k])
    for o in [high_body, *high_parts.values(), *low_parts.values()]:
        for g in [g for g in o.vertex_groups if g.name not in names]:
            o.vertex_groups.remove(g)
    for n in list(spec['body']) + [n for objs, _, _ in spec['parts'].values() for n in objs]:
        remove_object(bpy.data.objects[n])
    report['highTriangles'] = tris_of(high_body) + sum(tris_of(o) for o in high_parts.values())

    rig.data.pose_position = 'POSE'
    rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    report['remeshPose'] = 'rest'
    bpy.context.view_layer.update()
    D = deform_matrices(rig, names)

    for o in [high_body, *high_parts.values()]:
        armature_mod(o, rig)
    bpy.context.view_layer.update()
    posed = static_copy(high_body, 'posed:body')

    vox = static_copy(high_body, 'voxel')
    for g in list(vox.vertex_groups):
        vox.vertex_groups.remove(g)
    mod = vox.modifiers.new('voxel', 'REMESH')
    mod.mode = 'VOXEL'
    mod.voxel_size = spec['voxel']
    mod.adaptivity = 0.0
    mod.use_smooth_shade = True
    apply_modifier(vox, mod)
    n_isl, n_kept = drop_small_islands(vox, spec['min_island'])
    report['voxel'] = dict(sizeM=spec['voxel'], triangles=tris_of(vox), islands=n_isl, islandsKept=n_kept)
    log(f'{spec["out"]}: voxel skin {tris_of(vox)} tris, {n_isl} islands, {n_kept} kept')
    low = static_copy(vox, 'low:body')
    decimate_to(low, spec['lods'][0] - parts_lod0)
    sw = low.modifiers.new('shrinkwrap', 'SHRINKWRAP')
    sw.target = vox
    sw.wrap_method = 'NEAREST_SURFACEPOINT'
    sw.wrap_mode = 'ON_SURFACE'
    apply_modifier(low, sw)
    transfer_weights(low, posed, names)
    W = clean_weights(low, names)
    P_posed = coords(low)
    P_rest = unskin_points(P_posed, W, D)
    err = np.abs(skin_points(P_rest, W, D) - P_posed).max()
    if err > 1e-5:
        raise SystemExit(f'{spec["out"]}: unskinning does not round-trip ({err} m)')
    set_coords(low, P_rest)
    face_tag(low, 0)
    for i, (k, lp) in enumerate(low_parts.items()):
        face_tag(lp, i + 1)
        clean_weights(lp, names)
    low = join([low] + list(low_parts.values()), 'lod0')
    clean_weights(low, names)
    diffuse_normals(low)
    unwrap(low)
    report['lod0Parts'] = {k: dict(objects=objs, lods=list(lods)) for k, (objs, lods, _) in spec['parts'].items()}

    armature_mod(low, rig)
    bpy.context.view_layer.update()
    b = spec['bake']
    imgs = bake_atlas(low, [high_body, *high_parts.values()], ATLAS_PX, spec['flat'], b['cage'], b['ray'], b['ao'], spec['out'])
    tex_dir = os.path.join(out_dir, 'tex')
    os.makedirs(tex_dir, exist_ok=True)
    albedo = write_image(imgs['albedo'], os.path.join(tex_dir, f'{spec["out"]}-basecolor.jpg'), 'JPEG', 'sRGB')
    normal = write_image(imgs['normal'], os.path.join(tex_dir, f'{spec["out"]}-normal.png'), 'PNG', 'Non-Color')
    orm = write_image(imgs['orm'], os.path.join(tex_dir, f'{spec["out"]}-orm.jpg'), 'JPEG', 'Non-Color')
    report['atlas'] = dict(px=ATLAS_PX, baseColor='JPEG (sRGB)', normal='PNG (tangent space, OpenGL +Y)',
                           metallicRoughness='JPEG: R occlusion, G roughness, B metallic',
                           lods='embedded in LOD0 only; LOD1-3 have an untextured material and LOD0\'s UVs',
                           bake=dict(engine='Cycles', device='CPU', seed=0, samples=dict(baseColor=16, normal=16, orm=64),
                                     cageExtrusionM=b['cage'], maxRayDistanceM=b['ray'], aoDistanceM=b['ao'],
                                     marginPx=BAKE_MARGIN, pose='rest'))

    for o in [high_body, *high_parts.values(), posed, vox]:
        remove_object(o)
    rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    mute_constraints(rig, False)
    bpy.context.view_layer.update()

    for a in list(bpy.data.actions):
        if a not in clip_actions.values():
            bpy.data.actions.remove(a)
    for name, a in clip_actions.items():
        a.name = f'tmp:{name}'
    for name, a in clip_actions.items():
        a.name = name
        a.use_fake_user = True
    report['clips'] = []
    for name, a in clip_actions.items():
        rec = dict(name=name, **clip_notes[name])
        rec['rootMotion'] = clip_root_travel(rig, a)
        report['clips'].append(rec)
    rig.animation_data.action = clip_actions[spec['clips'][0][0]]
    sc.frame_set(int(rig.animation_data.action.frame_range[0]))
    rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)

    lod0 = low
    lod0.modifiers.clear()
    lod0.parent = rig
    armature_mod(lod0, rig)
    lods = []
    for k, target in enumerate(spec['lods']):
        me = lod0.data.copy()
        ob = link(bpy.data.objects.new(f'{spec["out"]}-lod{k}', me))
        for g in lod0.vertex_groups:
            ob.vertex_groups.new(name=g.name)
        allowed = [0] + [i + 1 for i, (_, (_, plods, _)) in enumerate(spec['parts'].items()) if k in plods]
        keep_parts(ob, allowed)
        if k in spec.get('lod_voxel', {}):
            ob = voxel_lod(ob, spec['lod_voxel'][k], target, names)
            diffuse_normals(ob)
        elif k > 0:
            decimate_to(ob, target, symmetric=True)
            clean_weights(ob, names)
            diffuse_normals(ob)
        if 'part' in ob.data.attributes:
            ob.data.attributes.remove(ob.data.attributes['part'])
        if k == 0:
            final_material(ob, spec['out'], albedo, normal, orm)
        else:
            plain_material(ob, f'{spec["out"]}-lod', imgs)
        ob.parent = rig
        armature_mod(ob, rig)
        lods.append(ob)
    remove_object(lod0)
    report['lods'] = []
    os.makedirs(out_dir, exist_ok=True)
    for k, ob in enumerate(lods):
        for o in lods:
            o.hide_set(o is not ob)
        path = os.path.join(out_dir, f'{spec["out"]}-lod{k}.glb')
        export_glb(path, [rig, ob], animations=(k == 0))
        rec = dict(file=os.path.basename(path), lod=k, targetTriangles=spec['lods'][k], triangles=tris_of(ob),
                   vertices=len(ob.data.vertices), clips=(k == 0))
        if k in spec.get('lod_voxel', {}):
            rec['method'] = (f'decimated from a {spec["lod_voxel"][k] * 1000:g} mm voxel copy of LOD0; UVs (the LOD0 atlas, '
                             'each face within one UV island) and weights transferred from LOD0')
        report['lods'].append(rec)
        log(f'{spec["out"]}: lod{k} {tris_of(ob)} tris -> {path}')
    report['gameScale'] = game_scale
    if keep_blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out_dir, f'{spec["out"]}.blend'), compress=True)
    return report


def main():
    a = parse_args()
    if tuple(bpy.app.version) != PINNED_BLENDER:
        raise SystemExit(f'Blender {bpy.app.version_string}; crow-v1 is built with {".".join(map(str, PINNED_BLENDER))}')
    spec = JOBS[a.job]
    bpy.ops.wm.open_mainfile(filepath=os.path.join(a.src_dir, spec['blend']), load_ui=False)
    scene().frame_set(1)
    report = build_crow(spec, a.out_dir, a.keep_blend)
    with open(os.path.join(a.out_dir, f'{a.job}.report.json'), 'w') as f:
        json.dump(report, f, indent=1, sort_keys=True)
        f.write('\n')
    log(f'{a.job}: done')


main()
