"""Build the shipped animal models from their rigged sources: the French bulldog and the rock pigeon.

Usage (headless, Blender 5.3.0; scripts/assets/animals/run-animals-v1.py runs every job and
writes the provenance):

  blender -b --factory-startup --python-exit-code 1 --python scripts/assets/animals/build-animals-v1.py -- \
      --job {bulldog,pigeon-closed,pigeon-open,dog-props} --src-dir artifacts/tripo/animals-v1 --out-dir DIR

The sources are the owner's rigged Blender scenes (off-repo store, artifacts/tripo/animals-v1/):
the bulldog's `dog_rigged.blend` (mesh Dog_Body on DogRig, 95 deform bones, nine actions) and
the pigeon's `pigeon_rigged_demo.blend` (Bird_Mesh_Idle with the wings folded and
Bird_Mesh_Fly with them spread, both on Bird_Rig), plus `universal_bird_skeleton.glb` for the
pigeon's Eat clip. Their meshes are scans made with Tripo: millions of triangles in topology that
tears under plain collapse decimation (see scripts/assets/bake-street-furniture-prop.py), so
every model is retopologised here:

  * the high mesh: the body joined with the small meshes that close it (the dog's eyes; the
    pigeon's beak interior), with the rig's weights; bone-parented meshes get their bone at 1.0;
  * a remesh pose: the rig at rest with the dog's jaw at its widest frame of Bark, so the lips stay
    apart in the new surface (the pigeon is remeshed at rest: see PIGEON['remesh_pose']);
  * voxel remesh of the posed high mesh (one closed, manifold skin; small floating islands
    dropped), collapse decimation to the LOD0 budget, shrinkwrap back onto the voxel skin;
  * weights transferred from the posed high mesh, limited to 4 and normalised; then the mesh is
    taken back to the rest pose by inverting its own linear-blend skinning (exact for the weights
    it carries), so the mouth closes and opens on the rig as the source does;
  * parts that move apart from the skin (the dog's tongue and teeth, the pigeon's eyelids) are
    decimated on their own and joined as separate islands, LOD0 only (the tongue also LOD1);
  * diffused shading normals (vertex normals smoothed by a few steps of heat diffusion);
  * one smart-UV atlas, baked in Cycles (CPU, seed 0) from the posed high mesh: base colour,
    tangent-space normal, and ORM (R occlusion, G roughness, B metallic);
  * LOD1..3 by collapse decimation of LOD0, so the UVs and weights carry over and every LOD shares
    the atlas and the joints (the pigeon's LOD3 from a coarse voxel copy of LOD0, see `lod_voxel`).

GLB contract (eo-agents creatures loader): metres, +Y up, the animal facing +Z; one skin of deform
bones only, the same joint order in every LOD (and in both pigeon meshes); one mesh node with one
triangle primitive (POSITION, NORMAL, TEXCOORD_0, JOINTS_0, WEIGHTS_0, indices); one material,
in LOD0 with embedded base colour (JPEG), normal (PNG) and metallic-roughness (JPEG) textures and in
LOD1..3 without textures (the game draws every LOD with LOD0's atlas, on the same UVs); clips only
in LOD0, sampled (LINEAR; STEP for a channel that holds still), named exactly as in `clips` below. The pigeon is not rescaled: it is about
2.2 times a real rock pigeon standing, and the report records the `gameScale` the game applies.

The dog-props job writes the static props: the Pee puddle and the Poop pieces (from the bio_props
meshes in dog_rigged.blend, at the last frame of their actions). The leash is drawn by the game.

Each job writes its GLBs and `<job>.report.json` (what the provenance needs that the GLB does not
say) into --out-dir. Nothing here reads the clock or a random source without a fixed seed.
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
PROP_ATLAS_PX = 256
JPEG_QUALITY = 90
BAKE_MARGIN = 8
NORMAL_DIFFUSION_STEPS = 2
FACING = '+Z (glTF); the sources face -Y in Blender, which the exporter turns into +Z'

# A real rock pigeon (Columba livia) is 30-36 cm bill tip to tail tip (Cornell Lab, All About Birds;
# 34 cm, Audubon), measured on a bird laid flat with its neck stretched. Standing, its neck tucked, it is
# shorter from bill to tail: the scan at rest (standing) is matched to 0.30 m. That is an estimate: at the
# field-guide 0.34 m the drawn birds read too big beside the 3 ft sidewalk squares (owner, 2026-12-02).
PIGEON_FIELD_GUIDE_LENGTH_M = (0.30, 0.36)
PIGEON_STANDING_LENGTH_M = 0.30

DOG_TEETH = ['Tooth_LowerCanine_L', 'Tooth_LowerCanine_R', 'Tooth_UpperCanine_L', 'Tooth_UpperCanine_R'] + \
    [f'Tooth_LowerIncisor_{i}' for i in range(6)] + [f'Tooth_UpperIncisor_{i}' for i in range(6)]
EYELIDS = ['Pigeon_Eyelid_Upper.L', 'Pigeon_Eyelid_Lower.L', 'Pigeon_Eyelid_Upper.R', 'Pigeon_Eyelid_Lower.R']
EYELIDS_BONES = ['Eyelid_Upper.L', 'Eyelid_Lower.L', 'Eyelid_Upper.R', 'Eyelid_Lower.R']
BEAK_INSIDE = ['Beak_InnerMouth', 'Beak_LowerInner', 'Beak_Palate', 'Beak_Tongue']

BULLDOG = dict(
    blend='bulldog/dog_rigged.blend', rig='DogRig',
    body=['Dog_Body', 'Eye_L', 'Eye_R'],
    # name: (objects, LODs that keep it, triangles per object at LOD0)
    parts={'tongue': (['Tongue'], (0, 1), 160), 'teeth': (DOG_TEETH, (0,), 12)},
    # The eye shader is procedural; the atlas gets a dark, glossy eye (as the source's own export does).
    flat={'Dog_Eye': ((0.022, 0.011, 0.006), 0.08)},
    remesh_pose=dict(action='Bark', bones=['jaw'], widest='jaw'),
    deform_extra=[],
    voxel=0.0018, min_island=0.002,
    lods=[20000, 6000, 2000, 600],
    clips=[('Walk', 'Walk'), ('Run', 'Run'), ('Idle', 'Idle'), ('Crouch', 'Crouch'), ('Bark', 'Bark'),
           ('Pee', 'Pee'), ('Poop', 'Poop'), ('Flip', 'Flip'), ('SlideDown', 'SlideDown')],
    bake=dict(cage=0.006, ray=0.02, ao=0.05),
    out='bulldog',
)
PIGEON = dict(
    blend='pigeon/pigeon_rigged_demo.blend', rig='Bird_Rig',
    parts={'eyelids': (EYELIDS, (0,), 40)},
    flat={},
    # At rest: the scan is open behind the beak, so with the beak open the voxel fill leaks into the
    # body and most of the skin is lost (measured: 121k triangles in 2908 pieces against one 776k
    # skin at rest). The beak stays fused; it opens by stretching (under a centimetre in the game).
    remesh_pose=None,
    # The demo rig's Root carries the demo's path and the eyelid bones carry the eyelid meshes;
    # both become joints, so the skin's root is Root (the clips' Pelvis motion stays a joint
    # channel) and the eyelids blink.
    deform_extra=['Root'] + EYELIDS_BONES,
    voxel=0.0014, min_island=0.002,
    lods=[6000, 2000, 600, 200],
    # LOD3 (200 triangles) is decimated from a coarse voxel copy of LOD0, not from LOD0: collapsing
    # LOD0 itself that far, pinned by its UV seams and fine feather layers, left a folded shape
    # without a head; the 4 mm copy decimates to a pigeon with head, bill, tail and legs. Its UVs
    # (LOD0's atlas, island by island) and weights are transferred from LOD0.
    lod_voxel={3: 0.004},
    clips=[('Walk', 'Bird_Walk'), ('Idle', 'Bird_Idle'), ('Eat', 'retarget:Bird_Eat'), ('Fly', 'Bird_Fly'),
           ('TakeOff', 'cut:Bird_Walk_And_Fly'), ('Land', 'Bird_Land')],
    bake=dict(cage=0.005, ray=0.015, ao=0.04),
    eat_glb='pigeon/universal_bird_skeleton.glb',
    # TakeOff: Bird_Walk_And_Fly from the frame the open-wing mesh takes over (the demo swaps
    # meshes there) to the wingbeat closest to the Fly loop's first frame in this window.
    takeoff=dict(first=104, last_window=(128, 142)),
)
JOBS = {
    'bulldog': BULLDOG,
    'pigeon-closed': dict(PIGEON, body=['Bird_Mesh_Idle'] + BEAK_INSIDE, out='pigeon-closed'),
    'pigeon-open': dict(PIGEON, body=['Bird_Mesh_Fly'] + BEAK_INSIDE, out='pigeon-open'),
    'dog-props': dict(blend='bulldog/dog_rigged.blend', rig='DogRig'),
}


def log(*a):
    print('[animals]', *a, flush=True)


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument('--job', required=True, choices=list(JOBS))
    ap.add_argument('--src-dir', required=True)
    ap.add_argument('--out-dir', required=True)
    ap.add_argument('--keep-blend', action='store_true', help='also save the built scene (for inspection)')
    return ap.parse_args(argv)


# ---------------------------------------------------------------------------------------------- scene helpers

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
    """The evaluated mesh of `src` (its modifiers applied, at the rig's current pose) in world
    space, as a new object carrying `src`'s vertex group names (bone-parented: `bone_group` 1.0)."""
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
    """Everything visible and evaluated (hidden collections and objects are not in the depsgraph)."""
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


# ---------------------------------------------------------------------------------------------- weights

def weight_matrix(ob, names):
    """V x B weights of `ob` over the bones `names`, normalised; and which vertices have any."""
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
    """Keep only deform-bone groups; at most `limit` influences per vertex; normalised; and the
    groups written in the rig's deform order (stable across LODs)."""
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
    """Rest positions of skinned points P (linear blend skinning inverted per vertex)."""
    M = np.einsum('vb,bij->vij', W, D)
    Ph = np.concatenate([P, np.ones((len(P), 1))], axis=1)
    return np.linalg.solve(M, Ph[..., None])[..., 0][:, :3]


def transfer_weights(dst, src, names):
    """dst's deform weights from the nearest face of src (interpolated)."""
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


# ---------------------------------------------------------------------------------------------- geometry

def drop_small_islands(ob, min_fraction):
    """Remove connected pieces smaller than `min_fraction` of the largest (voxel crumbs)."""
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
    """Shading normals: area-weighted vertex normals smoothed by a few steps of heat diffusion
    over the mesh edges, set as custom normals (separate islands stay apart)."""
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
    """UVs for `dst` from `src`'s UV layout: each face of `dst` takes the UV island of the `src`
    face nearest its centre, and each corner the UV of the nearest point of that island, so no
    face spans a seam of the atlas (interpolating per corner smears the texture across seams)."""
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
    """A LOD remade from a voxel copy of `src` (decimated to `target`), with `src`'s UVs and
    weights transferred onto it; replaces `src`."""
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


# ---------------------------------------------------------------------------------------------- bake

def source_socket(sock):
    return sock.links[0].from_socket if sock.is_linked else None


def bake_material(mat, flat):
    """A copy of `mat` whose output can be switched between its BSDF (normal pass) and an
    emission of its base colour, or of (AO, roughness, metallic)."""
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
    """Bake base colour, tangent normal and ORM of `highs` onto `low`'s UVs (selected to active,
    everything evaluated at the rig's current pose). Returns 8-bit numpy images, rows bottom up."""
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
    """Save an 8-bit image (rows bottom up) as a JPEG or PNG file (pixels as given, no colour
    management) and load it back from disk, so the exporter embeds the file's own bytes."""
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
    """An untextured material for LOD1..3: the game draws them with LOD0's atlas, so the file
    carries only a material slot; its factors are the atlas's mean (for any other viewer)."""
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


def final_material(ob, name, albedo, normal, orm, alpha=None):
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
    if alpha is not None:
        bsdf.inputs['Alpha'].default_value = alpha
        m.surface_render_method = 'BLENDED'
    ob.data.materials.clear()
    ob.data.materials.append(m)
    return m


# ---------------------------------------------------------------------------------------------- export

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


# ---------------------------------------------------------------------------------------------- clips

def key_basis(rig, bases, frame):
    """Key every pose bone at `frame` from armature-local `bases` (matrix_basis per bone)."""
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


def bases_from_pose(rig, P, root_identity=()):
    """matrix_basis per bone that gives armature-space pose matrices P (bones in `root_identity`
    are held at rest and their children absorb their motion)."""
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


def rest_pose_of(rig, bone, P, root_identity):
    return bone.matrix_local.copy() if bone.name in root_identity and bone.parent is None else P[bone.name]


def new_action(rig, name):
    act = bpy.data.actions.new(name)
    rig.animation_data_create()
    rig.animation_data.action = act
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    return act


def retarget_eat(rig, glb, src_name):
    """Eat from the universal skeleton GLB: the same bone names, so each bone takes the source
    bone's armature-space change from its rest (heads coincide), re-solved into this rig's bases."""
    objs0, acts0 = set(bpy.data.objects), set(bpy.data.actions)
    bpy.ops.import_scene.gltf(filepath=glb)
    new_objs = [o for o in bpy.data.objects if o not in objs0]
    src = next(o for o in new_objs if o.type == 'ARMATURE')
    act = next(a for a in bpy.data.actions if a not in acts0 and a.name.split('.')[0] == src_name)
    src.animation_data.action = act
    f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
    names = [b.name for b in rig.data.bones]
    missing = [n for n in names if n not in src.pose.bones]
    if missing:
        raise SystemExit(f'Eat source lacks bones {missing}')
    frames = []
    sc = scene()
    for f in range(f0, f1 + 1):
        sc.frame_set(f)
        P = {}
        for n in names:
            S = src.matrix_world @ src.pose.bones[n].matrix
            Rs = src.matrix_world @ src.data.bones[n].matrix_local
            P[n] = S @ Rs.inverted() @ rig.data.bones[n].matrix_local
        frames.append(P)
    for o in new_objs:
        remove_object(o) if o.type == 'MESH' else bpy.data.objects.remove(o, do_unlink=True)
    for a in [a for a in bpy.data.actions if a not in acts0]:
        bpy.data.actions.remove(a)
    out = new_action(rig, 'Eat')
    for i, P in enumerate(frames):
        key_basis(rig, bases_from_pose(rig, P), i + 1)
    root = [frames[0]['Root'].translation, frames[-1]['Root'].translation]
    return out, dict(source=f'{os.path.basename(glb)} action {src_name}, frames {f0}-{f1}',
                     method='retargeted by bone name: each bone keeps the source bone\'s armature-space change from rest',
                     rootTravelBlenderM=[round(x, 4) for x in (root[1] - root[0])])


def cut_takeoff(rig, spec):
    """TakeOff from the demo's walk-and-fly: in place like every other pigeon clip (the demo's path,
    turn and bank on Root dropped), the climb's nose-up pitch kept and folded into Pelvis about the
    body's centre (the game drops the root joint's channels)."""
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
    return out, dict(source=f'pigeon_rigged_demo.blend action {src.name}, frames {first}-{last}',
                     method='in place: Root path, turn and bank dropped; Root pitch kept as Pelvis pitch about the Spine head; '
                            f'last frame = the wingbeat in frames {lo}-{hi} closest to Fly frame 1')


def clip_root_travel(rig, act):
    """The root joint's translation from the clip's first to last frame, glTF axes (x, y, z)."""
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


# ---------------------------------------------------------------------------------------------- jobs

def open_source(path):
    bpy.ops.wm.open_mainfile(filepath=path, load_ui=False)


def build_creature(spec, src_dir, out_dir, keep_blend):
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
    game_scale = None
    if spec['out'].startswith('pigeon'):
        # One scale for the bird, from the wings-folded scan at rest (bill tip to tail tip).
        rig.data.pose_position = 'REST'
        bpy.context.view_layer.update()
        probe = static_copy(bpy.data.objects['Bird_Mesh_Idle'], 'probe')
        mn, mx = bounds(probe)
        remove_object(probe)
        rig.data.pose_position = 'POSE'
        length = float(mx[1] - mn[1])
        game_scale = dict(value=round(PIGEON_STANDING_LENGTH_M / length, 4), modelLengthM=round(length, 4),
                          standingLengthM=PIGEON_STANDING_LENGTH_M, fieldGuideLengthM=list(PIGEON_FIELD_GUIDE_LENGTH_M),
                          note='the wings-folded scan at rest (standing), bill tip to tail tip, matched to a standing bird, '
                               'which is shorter than the field-guide length (a bird laid flat, neck stretched); the same value '
                               'for both meshes; the game applies it as the instance scale (baking it into the clips would distort '
                               'their translations). The scan\'s wings are short for its body: spread, they span about 0.45 m at '
                               'this scale, under the field guide\'s 0.50-0.67 m')
    for ob in list(bpy.data.objects):
        if ob.name not in keep:
            remove_object(ob)
    if rig.parent is not None or rig.matrix_world != Matrix.Identity(4):
        raise SystemExit(f'{rig.name} is not at the origin')
    for n in spec['deform_extra']:
        rig.data.bones[n].use_deform = True
    names = deform_names(rig)
    log(f'{spec["out"]}: {len(names)} deform bones')
    fps = sc.render.fps / sc.render.fps_base
    report = dict(job=spec['out'], blender=bpy.app.version_string, gltfExporter=exporter_version(), fps=fps,
                  joints=names, facing=FACING)

    # -- clips first (the remesh pose and the take-off read the source actions)
    spec = dict(spec, clips_src={k: v.split(':')[-1] for k, v in spec['clips']})
    clip_actions, clip_notes = {}, {}
    for name, srcname in spec['clips']:
        if srcname.startswith('retarget:'):
            act, note = retarget_eat(rig, os.path.join(src_dir, spec['eat_glb']), srcname.split(':')[1])
        elif srcname.startswith('cut:'):
            act, note = cut_takeoff(rig, spec)
        else:
            act, note = bpy.data.actions[srcname], dict(source=f'{os.path.basename(spec["blend"])} action {srcname}')
        clip_actions[name] = act
        clip_notes[name] = note

    # -- the high mesh at rest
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
            ob = static_copy(src, f'high:{n}', bone_group=bone)
            parts.append(ob)
        ob = join(parts, f'high:{tag}')
        return ob

    high_body = high_of(spec['body'], 'body')
    high_parts = {k: high_of(objs, k) for k, (objs, _, _) in spec['parts'].items()}
    # the parts' low versions, at rest, each source object decimated on its own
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

    # -- the remesh pose: rest, with the mouth at its widest frame of a clip
    rp = spec['remesh_pose']
    rig.data.pose_position = 'POSE'
    rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    if rp is None:
        report['remeshPose'] = 'rest'
    else:
        act = clip_actions.get(rp['action']) or bpy.data.actions[rp['action']]
        rig.animation_data.action = act
        widest = None
        for f in range(int(act.frame_range[0]), int(act.frame_range[1]) + 1):
            sc.frame_set(f)
            ang = rig.pose.bones[rp['widest']].matrix_basis.to_quaternion().angle
            if widest is None or ang > widest[0] + 1e-9:
                widest = (ang, f, {b: rig.pose.bones[b].matrix_basis.copy() for b in rp['bones']})
        rig.animation_data.action = None
        for pb in rig.pose.bones:
            pb.matrix_basis = Matrix.Identity(4)
        for b, m in widest[2].items():
            rig.pose.bones[b].matrix_basis = m
        report['remeshPose'] = dict(action=rp['action'], frame=widest[1], bones=rp['bones'],
                                    widestDeg=round(math.degrees(widest[0]), 2))
        log(f'{spec["out"]}: remesh pose {rp["action"]} frame {widest[1]} ({math.degrees(widest[0]):.1f} deg)')
    bpy.context.view_layer.update()
    D = deform_matrices(rig, names)

    for o in [high_body, *high_parts.values()]:
        armature_mod(o, rig)
    bpy.context.view_layer.update()
    posed = static_copy(high_body, 'posed:body')

    # -- voxel skin, decimated, shrinkwrapped back onto it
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
    # back to rest: invert the mesh's own skinning at the remesh pose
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

    # -- bake at the remesh pose (the high mesh's mouth matches the voxel skin's)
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
                                     marginPx=BAKE_MARGIN, pose='remesh pose'))

    # -- clean up the scene: only the rig and the LODs stay
    for o in [high_body, *high_parts.values(), posed, vox]:
        remove_object(o)
    rig.animation_data.action = None
    for pb in rig.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    mute_constraints(rig, False)
    bpy.context.view_layer.update()

    # -- clips: only the named actions remain, named as the contract says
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

    # -- the LODs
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
        allowed = [0] + [i + 1 for i, (pk, (objs, plods, _)) in enumerate(spec['parts'].items()) if k in plods]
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
        mn, mx = bounds(ob)
        rec = dict(file=os.path.basename(path), lod=k, targetTriangles=spec['lods'][k], triangles=tris_of(ob),
                   vertices=len(ob.data.vertices), clips=(k == 0))
        if k in spec.get('lod_voxel', {}):
            rec['method'] = (f'decimated from a {spec["lod_voxel"][k] * 1000:g} mm voxel copy of LOD0; UVs (the LOD0 atlas, '
                             'each face within one UV island) and weights transferred from LOD0')
        report['lods'].append(rec)
        log(f'{spec["out"]}: lod{k} {tris_of(ob)} tris -> {path}')
    if game_scale:
        report['gameScale'] = game_scale
    if keep_blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out_dir, f'{spec["out"]}.blend'), compress=True)
    return report


def build_props(spec, src_dir, out_dir, keep_blend):
    """The Pee puddle and the Poop pieces at the end of their clips."""
    sc = scene()
    rig = bpy.data.objects[spec['rig']]
    for ob in bpy.data.objects:
        if ob.name in ('Dog_Fur',):
            bpy.data.objects.remove(ob, do_unlink=True)
    unhide_all()
    report = dict(job='dog-props', blender=bpy.app.version_string, gltfExporter=exporter_version(), facing=FACING, props=[])
    os.makedirs(out_dir, exist_ok=True)
    tex_dir = os.path.join(out_dir, 'tex')
    os.makedirs(tex_dir, exist_ok=True)

    def root_at(action, frame):
        """The root joint's motion at `frame` (its pose over its rest, in the model's frame)."""
        rig.animation_data.action = bpy.data.actions[action]
        sc.frame_set(frame)
        return rig.pose.bones['root'].matrix @ rig.data.bones['root'].matrix_local.inverted()

    for name, action, objs, target, alpha in (('dog-puddle', 'Pee', ['Pee_Puddle'], None, 0.62),
                                               ('dog-poop', 'Poop', ['Poop_1', 'Poop_2'], 480, None)):
        act = bpy.data.actions[action]
        last = int(act.frame_range[1])
        R = root_at(action, last)
        for n in objs:
            o = bpy.data.objects[n]
            o.hide_viewport = False
            o.hide_render = False
        sc.frame_set(last)
        high = join([static_copy(bpy.data.objects[n], f'high:{n}') for n in objs], f'high:{name}')
        for g in list(high.vertex_groups):
            high.vertex_groups.remove(g)
        mn, mx = bounds(high)
        centre = Vector(((mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, mn[2]))
        high.data.transform(Matrix.Translation(-centre))
        low = static_copy(high, f'low:{name}')
        if target:
            decimate_to(low, target, symmetric=False)
        diffuse_normals(low)
        unwrap(low, margin=0.01)
        if name == 'dog-puddle':
            # A transmissive liquid in the source; drawn as the source's wet film over the
            # pavement: dark amber, glossy, partly transparent.
            m = high.data.materials[0]
            bsdf = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
            bsdf.inputs['Base Color'].default_value = (0.13, 0.10, 0.05, 1.0)
            bsdf.inputs['Roughness'].default_value = 0.10
        imgs = bake_atlas(low, [high], PROP_ATLAS_PX, {}, 0.004, 0.01, 0.02, name)
        albedo = write_image(imgs['albedo'], os.path.join(tex_dir, f'{name}-basecolor.jpg'), 'JPEG', 'sRGB')
        normal = write_image(imgs['normal'], os.path.join(tex_dir, f'{name}-normal.png'), 'PNG', 'Non-Color')
        orm = write_image(imgs['orm'], os.path.join(tex_dir, f'{name}-orm.jpg'), 'JPEG', 'Non-Color')
        remove_object(high)
        final_material(low, name, albedo, normal, orm, alpha=alpha)
        low.name = name
        path = os.path.join(out_dir, f'{name}.glb')
        export_glb(path, [low], animations=False)
        # where the prop lies in the dog's frame at the clip's last frame (the root joint's travel
        # over the clip taken out), glTF axes
        rel = R.inverted() @ centre
        report['props'].append(dict(file=f'{name}.glb', triangles=tris_of(low), source=f'dog_rigged.blend objects {objs} '
                                    f'at the last frame ({last}) of action {action} (scripts/bio_props.py of the dog rig)',
                                    placement=dict(clip=action, frame=last, originInDogFrameM=[round(rel.x, 4), round(rel.z, 4), round(-rel.y, 4)]),
                                    alpha=alpha))
        remove_object(low)
        log(f'{name}: {path}')

    if keep_blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out_dir, 'dog-props.blend'), compress=True)
    return report


def main():
    a = parse_args()
    if tuple(bpy.app.version) != PINNED_BLENDER:
        raise SystemExit(f'Blender {bpy.app.version_string}; the animals are built with {".".join(map(str, PINNED_BLENDER))}')
    spec = JOBS[a.job]
    open_source(os.path.join(a.src_dir, spec['blend']))
    scene().frame_set(1)
    if a.job == 'dog-props':
        report = build_props(spec, a.src_dir, a.out_dir, a.keep_blend)
    else:
        report = build_creature(spec, a.src_dir, a.out_dir, a.keep_blend)
    with open(os.path.join(a.out_dir, f'{a.job}.report.json'), 'w') as f:
        json.dump(report, f, indent=1, sort_keys=True)
        f.write('\n')
    log(f'{a.job}: done')


main()
