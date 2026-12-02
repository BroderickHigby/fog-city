"""Build the reef-life library: Franciscan Complex rock families, cobbles, shell
fragments and the life attached to a Northern California rocky reef and to the
Bay's near-shore rock, as small instanced Y-up meshes with vertex pigments.

    blender -b --python-exit-code 1 --python scripts/blender-ocean/export_reef_life.py
    blender -b --python-exit-code 1 --python scripts/blender-ocean/export_reef_life.py -- --preview out.png

Writes public/assets/ocean/reef-life.glb and its provenance (SHA-256 by this
script). Everything is procedural: no scan, texture or third-party geometry.
The layout follows export_habitat.py (POSITION, NORMAL, COLOR_0 as RGBA8, one
triangle primitive per mesh, Y up, metres or normalised units as noted).

Rock families (normalised: footprint about +-1 in x and z, the surface over
the local origin at y = 1, a buried skirt to y = -0.35; eo-render
ocean_life/reef_life.rs scales them into the habitat's stone placements).
Their shapes follow the Franciscan Complex mapped at Lands End, Mile Rocks and
the offshore outcrops: pillow basalt and blocky jointed greenstone, thick- and
thin-bedded greywacke sandstone with shale partings, and thin-bedded,
tightly folded radiolarian chert (Schlocker 1974, USGS Professional Paper
782, "Geology of the San Francisco North quadrangle"; Blake, Graymer and
Jones 2000, USGS MF-2337; Cochrane et al. 2015, USGS Open-File Report
2015-1068, "California State Waters Map Series - Offshore San Francisco":
rocky outcrop of the Franciscan Complex off Lands End and Mile Rocks).

The vertex alpha of a rock is its ambient occlusion (crevices hold the
anemones and urchins); of a plant, the share of the way from its attachment
to its tip (how far it sways); of an animal, 0 (rigid) or a part code.
"""
import hashlib
import json
import math
import random
import struct
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public/assets/ocean"
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
noise.seed_set(20261201)
TAU = math.tau

# ---------------------------------------------------------------------------
# Small mesh helpers (Blender frame: z up) and the export (glTF frame: y up).
# ---------------------------------------------------------------------------


def rot(axis, a):
    return Matrix.Rotation(a, 3, axis)


def poly_from_planes(planes, size=6.0):
    """The convex cell {p : n.p <= d for every (n, d)} as (verts, faces)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=size)
    for n, d in planes:
        n = Vector(n).normalized()
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        res = bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-7, plane_co=n * d, plane_no=n, clear_outer=True)
        cut = [e for e in res["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
        if cut:
            bmesh.ops.holes_fill(bm, edges=cut, sides=0)
    bm.verts.index_update()
    verts = [tuple(v.co) for v in bm.verts]
    faces = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return verts, faces


def box_planes(c, half, frame, rng, jitter=0.11):
    c = Vector(c)
    planes = []
    for i in range(3):
        for s in (-1, 1):
            n = (frame.col[i] * s + Vector([rng.uniform(-jitter, jitter) for _ in range(3)])).normalized()
            planes.append((n, n.dot(c) + half[i]))
    return planes


def chipped(planes, rng, n=8, lo=0.05, hi=0.26, keep_base=True):
    """Knock random corners and edges off a convex cell: fractured, not sawn."""
    v, _ = poly_from_planes(planes)
    if not v:
        return [], []
    pts = [Vector(p) for p in v]
    c = sum(pts, Vector()) / len(pts)
    extra = []
    for _ in range(n):
        u = Vector([rng.gauss(0, 1) for _ in range(3)]).normalized()
        if keep_base and u.z < -0.25:
            continue
        sup = max(u.dot(p) for p in pts)
        depth = sup - u.dot(c)
        extra.append((u, sup - depth * rng.uniform(lo, hi)))
    return poly_from_planes(planes + extra)


def ellipsoid(c, radii, frame, seg=24, rings=14):
    verts, faces = [], []
    for j in range(rings + 1):
        phi = math.pi * j / rings - math.pi / 2
        for i in range(seg):
            th = TAU * i / seg
            p = Vector((math.cos(phi) * math.cos(th) * radii[0], math.cos(phi) * math.sin(th) * radii[1], math.sin(phi) * radii[2]))
            verts.append(tuple(frame @ p + Vector(c)))
    for j in range(rings):
        for i in range(seg):
            a = j * seg + i
            b = j * seg + (i + 1) % seg
            faces.append((a, b, b + seg, a + seg))
    return verts, faces


def hull(points):
    bm = bmesh.new()
    for p in points:
        bm.verts.new(p)
    bmesh.ops.convex_hull(bm, input=bm.verts[:])
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.verts.index_update()
    verts = [tuple(v.co) for v in bm.verts]
    faces = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return verts, faces


def boulder(rng, c, radii, frame, points=42):
    """A sub-angular boulder: the hull of points scattered near an ellipsoid."""
    pts = []
    for _ in range(points):
        u = Vector([rng.gauss(0, 1) for _ in range(3)]).normalized()
        r = rng.uniform(0.86, 1.0)
        pts.append(Vector(c) + frame @ Vector((u.x * radii[0] * r, u.y * radii[1] * r, u.z * radii[2] * r)))
    return hull(pts)


def join(pieces):
    verts, faces = [], []
    for v, f in pieces:
        base = len(verts)
        verts.extend(v)
        faces.extend(tuple(i + base for i in face) for face in f)
    return verts, faces


def blender_object(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    return ob


def apply_modifiers(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    ob.modifiers.clear()
    old = ob.data
    ob.data = me
    bpy.data.meshes.remove(old)


def arrays(ob):
    me = ob.data
    co = np.empty(len(me.vertices) * 3, np.float64)
    me.vertices.foreach_get("co", co)
    me.calc_loop_triangles()
    tris = np.empty(len(me.loop_triangles) * 3, np.int64)
    me.loop_triangles.foreach_get("vertices", tris)
    return co.reshape(-1, 3), tris.reshape(-1, 3)


def set_coords(ob, co):
    ob.data.vertices.foreach_set("co", co.astype(np.float64).ravel())
    ob.data.update()


def vertex_normals(co, tris):
    fn = np.cross(co[tris[:, 1]] - co[tris[:, 0]], co[tris[:, 2]] - co[tris[:, 0]])
    vn = np.zeros_like(co)
    for k in range(3):
        np.add.at(vn, tris[:, k], fn)
    return vn / np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-12)


def split_sharp(co, tris, angle_deg):
    """Per-corner normals smoothed only across faces within `angle_deg`, then
    one output vertex per (vertex, normal): fracture edges stay crisp."""
    fn = np.cross(co[tris[:, 1]] - co[tris[:, 0]], co[tris[:, 2]] - co[tris[:, 0]])
    area = np.linalg.norm(fn, axis=1)
    unit = fn / np.maximum(area[:, None], 1e-12)
    incident = [[] for _ in range(len(co))]
    for f, t in enumerate(tris):
        for v in t:
            incident[v].append(f)
    cos = math.cos(math.radians(angle_deg))
    out_co, out_n, out_src, index, out_tris = [], [], [], {}, []
    for f, t in enumerate(tris):
        tri = []
        for v in t:
            fs = incident[v]
            near = [g for g in fs if unit[g] @ unit[f] > cos]
            n = (fn[near]).sum(axis=0)
            n = n / max(np.linalg.norm(n), 1e-12)
            key = (int(v), tuple(np.round(n * 64).astype(int)))
            if key not in index:
                index[key] = len(out_co)
                out_co.append(co[v])
                out_n.append(n)
                out_src.append(v)
            tri.append(index[key])
        out_tris.append(tri)
    return np.array(out_co), np.array(out_n), np.array(out_src), np.array(out_tris)


def occlusion(co, n, tris, reach, rays=24, seed=5, ground=None):
    """Share of a cosine-weighted hemisphere open within `reach` (1 open, 0 shut),
    with the bed as a plane at z = `ground` (Blender frame) when given."""
    verts = [tuple(p) for p in co]
    polys = [tuple(int(i) for i in t) for t in tris]
    if ground is not None:
        b = len(verts)
        verts += [(-9, -9, ground), (9, -9, ground), (9, 9, ground), (-9, 9, ground)]
        polys += [(b, b + 1, b + 2), (b, b + 2, b + 3)]
    tree = BVHTree.FromPolygons(verts, polys, all_triangles=True)
    rng = random.Random(seed)
    dirs = []
    for k in range(rays):
        u1, u2 = (k + 0.5) / rays, rng.random()
        r = math.sqrt(u1)
        dirs.append((r * math.cos(TAU * u2), r * math.sin(TAU * u2), math.sqrt(max(0.0, 1 - u1))))
    ao = np.ones(len(co))
    for i, (p, nn) in enumerate(zip(co, n)):
        nn = Vector(nn)
        t1 = nn.orthogonal().normalized()
        t2 = nn.cross(t1)
        o = Vector(p) + nn * (reach * 0.01)
        hits = 0
        for dx, dy, dz in dirs:
            d = t1 * dx + t2 * dy + nn * dz
            if tree.ray_cast(o, d, reach)[0] is not None:
                hits += 1
        ao[i] = 1 - hits / rays
    return ao


# ---------------------------------------------------------------------------
# The glTF container (same accessor layout as export_habitat.py).
# ---------------------------------------------------------------------------
gltf = dict(asset=dict(version="2.0", generator="Earth Online reef-life cook"),
            scenes=[dict(nodes=[])], scene=0, nodes=[], meshes=[], bufferViews=[], accessors=[])
blob = bytearray()
SUMMARY = []
PREVIEW = []


def accessor(values, component, kind, fmt, target, bounds=False, normalized=False):
    while len(blob) % 4:
        blob.append(0)
    start = len(blob)
    for value in values:
        blob.extend(struct.pack("<" + fmt, *value))
    view = len(gltf["bufferViews"])
    gltf["bufferViews"].append(dict(buffer=0, byteOffset=start, byteLength=len(blob) - start, target=target))
    acc = dict(bufferView=view, componentType=component, count=len(values), type=kind)
    if bounds:
        acc.update(min=[float(x) for x in map(min, zip(*values))], max=[float(x) for x in map(max, zip(*values))])
    if normalized:
        acc["normalized"] = True
    gltf["accessors"].append(acc)
    return len(gltf["accessors"]) - 1


def emit(name, pos, nrm, rgba, tris, yup=True):
    """pos, nrm: (n, 3) in the glTF frame (y up) unless yup is False (Blender's z up)."""
    pos = np.asarray(pos, np.float64)
    nrm = np.asarray(nrm, np.float64)
    if not yup:
        pos = np.stack([pos[:, 0], pos[:, 2], -pos[:, 1]], 1)
        nrm = np.stack([nrm[:, 0], nrm[:, 2], -nrm[:, 1]], 1)
    nrm = nrm / np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-12)
    rgba = np.clip(np.round(np.asarray(rgba) * 255), 0, 255).astype(int)
    tris = np.asarray(tris, np.int64)
    assert len(pos) < 65536 and tris.max() < len(pos)
    p = accessor([tuple(map(float, v)) for v in pos], 5126, "VEC3", "3f", 34962, bounds=True)
    n = accessor([tuple(map(float, v)) for v in nrm], 5126, "VEC3", "3f", 34962)
    c = accessor([tuple(map(int, v)) for v in rgba], 5121, "VEC4", "4B", 34962, normalized=True)
    i = accessor([(int(x),) for x in tris.ravel()], 5123, "SCALAR", "H", 34963)
    gltf["meshes"].append(dict(name=name, primitives=[dict(attributes=dict(POSITION=p, NORMAL=n, COLOR_0=c), indices=i, mode=4)]))
    gltf["scenes"][0]["nodes"].append(len(gltf["nodes"]))
    gltf["nodes"].append(dict(mesh=len(gltf["meshes"]) - 1, name=name))
    SUMMARY.append((name, len(pos), len(tris)))
    PREVIEW.append((name, pos, rgba, tris))
    print(f"{name:28s} {len(pos):6d} verts {len(tris):6d} tris")


# ---------------------------------------------------------------------------
# Rock families.
# ---------------------------------------------------------------------------
# Linear pigments of the bare stone, before any growth (INFERRED from the
# mapped lithologies' hand-specimen colours in Schlocker 1974: dark green-grey
# greenstone, grey to brownish greywacke, red and green radiolarian chert).
GREENSTONE = (0.050, 0.060, 0.047)
GREYWACKE = (0.105, 0.098, 0.080)
CHERT_RED = (0.118, 0.050, 0.036)
CHERT_GREEN = (0.070, 0.078, 0.062)


def fam_greenstone_block(rng):
    """Jointed greenstone: one mass split by two near-vertical joint sets into
    blocks of differing height with open joints between them."""
    yaw = rng.uniform(0, TAU)
    F = rot("Z", yaw)
    j1 = (F @ Vector((1, rng.uniform(-0.2, 0.2), 0))).normalized()
    j2 = (F @ Vector((rng.uniform(-0.25, 0.25), 1, 0))).normalized()
    d1, d2, gap = rng.uniform(-0.75, -0.45), rng.uniform(0.35, 0.6), 0.03
    base = box_planes((0, 0, 0.2), (1.0, 0.86, 0.55), F @ rot("X", rng.uniform(-0.05, 0.05)), rng)
    blocks = [
        ([(-j1, -(d1 + gap)), (j2, d2 - gap)], 0.80),
        ([(j1, d1 - gap)], rng.uniform(0.42, 0.62)),
        ([(-j1, -(d1 + gap)), (-j2, -(d2 + gap))], rng.uniform(0.55, 0.92)),
    ]
    pieces = []
    for cuts, top in blocks:
        t = Vector((rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2), 1)).normalized()
        pieces.append(chipped(base + cuts + [(t, top)], rng, n=16))
    return pieces, dict(crack=2.4, crack_depth=0.030, lump=0.022, chip=0.006, geology="greenstone")


def fam_greenstone_split(rng):
    """A tall greenstone block cleft by a deep open joint, with a fallen
    fragment at its foot."""
    yaw = rng.uniform(0, TAU)
    F = rot("Z", yaw)
    j = (F @ Vector((1, rng.uniform(-0.15, 0.15), rng.uniform(-0.1, 0.1)))).normalized()
    base = box_planes((0, 0, 0.25), (0.85, 0.75, 0.62), F, rng)
    a = chipped(base + [(-j, 0.06), (Vector((0.05, 0.03, 1)).normalized(), 0.95)], rng, n=12)
    b = chipped(base + [(j, -0.14), (Vector((-0.06, 0.02, 1)).normalized(), 0.68)], rng, n=12)
    frag_c = F @ Vector((0.2, -1.0, 0.05))
    frag = chipped(box_planes(frag_c, (0.32, 0.24, 0.2), F @ rot("X", 0.45) @ rot("Y", 0.3), rng), rng, n=8, keep_base=False)
    return [a, b, frag], dict(crack=2.0, crack_depth=0.032, lump=0.024, chip=0.006, geology="greenstone")


def fam_pillow_mound(rng):
    """Pillow basalt (greenstone): rounded lobes stacked on a bedrock base,
    with re-entrant creases between them."""
    pieces = [ellipsoid((0, 0, -0.18), (1.05, 0.95, 0.38), rot("Z", rng.uniform(0, TAU)))]
    pieces.append(ellipsoid((0, 0, 0.5), (0.55, 0.47, 0.5), rot("Z", rng.uniform(0, TAU)) @ rot("X", 0.15)))
    for k in range(7):
        a = k * TAU / 7 + rng.uniform(-0.3, 0.3)
        r = rng.uniform(0.52, 0.78)
        c = (r * math.cos(a), r * math.sin(a), rng.uniform(0.05, 0.3))
        radii = (rng.uniform(0.32, 0.48), rng.uniform(0.26, 0.38), rng.uniform(0.25, 0.36))
        pieces.append(ellipsoid(c, radii, rot("Z", a + rng.uniform(-0.5, 0.5)) @ rot("Y", rng.uniform(-0.3, 0.3))))
    return pieces, dict(crack=3.4, crack_depth=0.022, lump=0.018, chip=0.004, geology="greenstone", radial=True)


def bed_stack(rng, beds, F, shift_dir, sides=7):
    """Bedded greywacke: thick sandstone beds and thin shale partings that
    weather back, so each sandstone bed stands out as a ledge. Each bed breaks
    back by its own amount on each side (no concentric steps)."""
    pieces = []
    for z0, z1, radius, shift in beds:
        wander = Vector((rng.uniform(-0.22, 0.22), rng.uniform(-0.22, 0.22), 0))
        c = shift_dir * shift + wander * (z1 > 0.12)
        planes = [(Vector((rng.uniform(-0.05, 0.05), rng.uniform(-0.05, 0.05), -1)).normalized(), -z0),
                  (Vector((rng.uniform(-0.07, 0.07), rng.uniform(-0.07, 0.07), 1)).normalized(), z1)]
        a0 = rng.uniform(0, TAU)
        for k in range(sides):
            a = a0 + k * TAU / sides + rng.uniform(-0.3, 0.3)
            n = Vector((math.cos(a), math.sin(a) * 0.86, rng.uniform(-0.2, 0.2))).normalized()
            planes.append((n, n.dot(c) + radius * rng.uniform(0.74, 1.1)))
        planes = [(F @ n, d) for n, d in planes]
        pieces.append(chipped(planes, rng, n=6, lo=0.02, hi=0.10))
    return pieces


def fam_greywacke_ledge(rng):
    yaw = rng.uniform(0, TAU)
    F = rot("Z", yaw)
    out = Vector((1, 0, 0))
    beds = [(-0.35, 0.03, 1.0, 0.0), (0.03, 0.10, 0.80, 0.02), (0.10, 0.40, 0.95, 0.10),
            (0.40, 0.46, 0.74, 0.12), (0.46, 0.74, 0.86, 0.22), (0.74, 0.79, 0.62, 0.20),
            (0.79, 1.0, 0.70, 0.14)]
    pieces = bed_stack(rng, beds, F, out)
    return pieces, dict(crack=1.6, crack_depth=0.026, lump=0.014, chip=0.005, geology="greywacke", lamination=(F @ Vector((0, 0, 1)), 36.0))


def fam_greywacke_tilted(rng):
    """Bedding dipping about 30 degrees: a sawtooth of bed edges."""
    yaw = rng.uniform(0, TAU)
    dip = rng.uniform(0.42, 0.6)
    F = rot("Z", yaw) @ rot("Y", dip)
    pieces = []
    z = -1.4
    while z < 1.4:
        t = rng.uniform(0.18, 0.36)
        shale = rng.uniform(0.05, 0.09)
        jut = rng.uniform(1.5, 1.75)
        for z0, z1, r in ((z, z + t, jut), (z + t, z + t + shale, jut - 0.3)):
            planes = [(F @ Vector((0, 0, -1)), -z0), (F @ Vector((0, 0, 1)), z1)]
            for k in range(8):
                a = k * TAU / 8 + rng.uniform(-0.15, 0.15)
                n = F @ Vector((math.cos(a), math.sin(a), 0))
                planes.append((n, r * rng.uniform(0.94, 1.04)))
            planes += [(Vector((0, 0, -1)), 0.35)]
            for k in range(9):
                a = k * TAU / 9
                n = Vector((math.cos(a), math.sin(a) * 0.95, 0))
                planes.append((n, 1.0 - 0.06 * math.sin(3 * a)))
            # The top weathers down to a crest: a cone, 1.1 high over the
            # origin, falling 1 in 1.2 outward.
            planes.append((Vector((0.0, 0.0, 1.0)), 1.1))
            for k in range(6):
                a = k * TAU / 6
                n = Vector((math.cos(a), math.sin(a), 1.2)).normalized()
                planes.append((n, 1.1 * n.z))
            v, f = chipped(planes, rng, n=4, lo=0.02, hi=0.08)
            if v:
                pieces.append((v, f))
        z += t + shale
    return pieces, dict(crack=1.8, crack_depth=0.024, lump=0.012, chip=0.005, geology="greywacke", lamination=(F @ Vector((0, 0, 1)), 40.0))


def fam_chert_ribs(rng):
    """Thin-bedded radiolarian chert, tightly folded and steeply dipping:
    resistant chert ribs separated by recessed shale partings."""
    yaw = rng.uniform(0, TAU)
    F = rot("Z", yaw)
    base = box_planes((0, 0, 0.2), (1.0, 0.62, 0.62), F @ rot("X", rng.uniform(-0.1, 0.1)), rng, jitter=0.08)
    ridge = [(F @ Vector((0, s * 0.8, 1)).normalized(), 0.92) for s in (-1, 1)]
    body = chipped(base + ridge, rng, n=14, lo=0.04, hi=0.2)
    knob = chipped(box_planes(F @ Vector((0.55, 0.1, 0.45)), (0.38, 0.4, 0.4), F @ rot("Z", 0.4), rng), rng, n=8)
    bed_n = (F @ rot("Y", rng.uniform(1.05, 1.25)) @ Vector((0, 0, 1))).normalized()
    fold = (F @ Vector((0, 1, 0))).normalized()
    return [body, knob], dict(crack=1.5, crack_depth=0.02, lump=0.012, chip=0.005, geology="chert", ribs=(bed_n, fold, 9.0, 0.024))


def fam_boulder_pile(rng):
    """Sub-angular boulders heaped together with open gaps between them."""
    pieces = [boulder(rng, (0, 0, 0.56), (0.52, 0.45, 0.4), rot("Z", rng.uniform(0, TAU)) @ rot("X", 0.2))]
    for k in range(5):
        a = k * TAU / 5 + rng.uniform(-0.35, 0.35)
        r = rng.uniform(0.55, 0.85)
        s = rng.uniform(0.3, 0.46)
        c = (r * math.cos(a), r * math.sin(a), s * 0.45)
        pieces.append(boulder(rng, c, (s * 1.1, s * 0.9, s * 0.8), rot("Z", rng.uniform(0, TAU)) @ rot("X", rng.uniform(-0.4, 0.4))))
    pieces.append(ellipsoid((0, 0, -0.25), (0.9, 0.85, 0.22), Matrix.Identity(3), seg=16, rings=8))
    return pieces, dict(crack=2.6, crack_depth=0.02, lump=0.016, chip=0.006, geology="mixed")


def fam_slab_overhang(rng):
    """A thick slab resting on a block and a boulder: an overhang with a
    shaded hollow under it."""
    yaw = rng.uniform(0, TAU)
    F = rot("Z", yaw)
    base = chipped(box_planes(F @ Vector((-0.3, 0, 0.0)), (0.62, 0.6, 0.38), F, rng), rng, n=10)
    slab = chipped(box_planes(F @ Vector((0.12, 0.0, 0.6)), (0.95, 0.66, 0.14), F @ rot("Y", -0.16) @ rot("X", 0.05), rng), rng, n=12, keep_base=False)
    prop = boulder(rng, F @ Vector((0.82, 0.12, 0.14)), (0.26, 0.24, 0.22), F)
    return [base, slab, prop], dict(crack=1.8, crack_depth=0.024, lump=0.014, chip=0.006, geology="greywacke")


def fam_cobble_round(rng):
    return [ellipsoid((0, 0, 0.28), (1.0, 0.8, 0.52), rot("Z", rng.uniform(0, TAU)), seg=20, rings=12)], dict(crack=0, crack_depth=0, lump=0.04, chip=0.004, geology="mixed")


def fam_cobble_angular(rng):
    return [boulder(rng, (0, 0, 0.3), (0.95, 0.75, 0.55), rot("Z", rng.uniform(0, TAU)), points=22)], dict(crack=0, crack_depth=0, lump=0.02, chip=0.006, geology="greenstone", wear=6)


def fam_cobble_slab(rng):
    return [boulder(rng, (0, 0, 0.12), (1.0, 0.78, 0.3), rot("Z", rng.uniform(0, TAU)) @ rot("X", 0.12), points=18)], dict(crack=0, crack_depth=0, lump=0.012, chip=0.005, geology="greywacke", wear=6)


def rock_colour(geology, p, ao, extra=0.0):
    x, y, z = p
    v = Vector((x, y, z))
    grain = 0.78 + 0.32 * (0.5 + 0.5 * noise.noise(v * 2.3)) + 0.12 * noise.noise(v * 11.0)
    if geology == "mixed":
        pick = noise.noise(v * 0.9 + Vector((3.1, 1.7, 0.4)))
        geology = "greenstone" if pick < -0.1 else ("greywacke" if pick < 0.25 else "chert")
    if geology == "greenstone":
        c = Vector(GREENSTONE)
        vein = abs(noise.noise(v * 2.6 + Vector((7.0, 0, 0))))
        c = c.lerp(Vector((0.16, 0.17, 0.15)), max(0.0, 1 - vein / 0.035) * 0.7)
    elif geology == "greywacke":
        c = Vector(GREYWACKE) * (0.92 + 0.12 * math.sin(extra * 6.0 + 2.0 * noise.noise(v * 1.3)))
    else:
        band = 0.5 + 0.5 * math.sin(extra * 3.0 + 1.5 * noise.noise(v * 1.7))
        c = Vector(CHERT_RED).lerp(Vector(CHERT_GREEN), band * band)
    c = c * grain * (0.55 + 0.45 * ao)
    return (c.x, c.y, c.z)


def build_rock(name, family, seed, voxel, lods, crease=62.0):
    rng = random.Random(seed)
    pieces, style = family(rng)
    pieces = [p for p in pieces if p[0]]
    verts, faces = join(pieces)
    ob = blender_object(name, verts, faces)
    mod = ob.modifiers.new("union", "REMESH")
    mod.mode = "VOXEL"
    mod.voxel_size = voxel
    mod.adaptivity = 0.0
    # Wave and sand wear round every arris a little (no sawn edges).
    smooth = ob.modifiers.new("wear", "SMOOTH")
    smooth.factor = 0.5
    smooth.iterations = style.get("wear", 4)
    apply_modifiers(ob)
    co, tris = arrays(ob)
    n = vertex_normals(co, tris)
    # Weathering: broad bulges and hollows (no face stays planar), open joints
    # (Voronoi cell edges), mid-scale knobs and chips.
    disp = np.zeros(len(co))
    off = Vector((seed * 0.37, seed * 0.11, seed * 0.23))
    for i, p in enumerate(co):
        v = Vector(p) + off
        d = (style["lump"] * 2.6 * noise.fractal(v * 1.15, 0.6, 2.1, 3)
             + style["lump"] * 0.9 * noise.noise(v * 4.3)
             + style["chip"] * 1.6 * noise.noise(v * 9.0))
        if style["crack"]:
            dist, _ = noise.voronoi(v * style["crack"], distance_metric="DISTANCE", exponent=2.5)
            edge = dist[1] - dist[0]
            d -= style["crack_depth"] * max(0.0, 1 - edge / 0.07) ** 2
        if "ribs" in style:
            bn, fold, freq, amp = style["ribs"]
            s = v.dot(bn) + 0.14 * math.sin(3.1 * v.dot(fold))
            tri = abs((s * freq) % 1.0 - 0.5) * 2
            d += amp * (0.5 - tri ** 0.6)
        if "lamination" in style:
            ln, freq = style["lamination"]
            d += 0.004 * math.sin(v.dot(ln) * freq * TAU / 2.0)
        if p[2] < -0.05:
            d *= max(0.0, 1 + p[2] * 3)
        disp[i] = d
    co = co + n * disp[:, None]
    # Normalise: the surface over the origin at 1, the exposed footprint within +-1.
    tree = BVHTree.FromPolygons([tuple(p) for p in co], [tuple(int(i) for i in t) for t in tris], all_triangles=True)
    hit = tree.ray_cast(Vector((0.0, 0.0, 5.0)), Vector((0.0, 0.0, -1.0)), 10.0)[0]
    assert hit is not None and hit.z > 0.3, f"{name}: nothing solid over the origin ({hit})"
    above = co[co[:, 2] > 0.02]
    sx = 1.0 / max(np.abs(above[:, 0]).max(), 1e-3)
    sy = 1.0 / max(np.abs(above[:, 1]).max(), 1e-3)
    co = co * np.array([sx, sy, 1.0 / hit.z])
    co[:, 2] = np.maximum(co[:, 2], -0.35)
    set_coords(ob, co)
    rock_meta[name] = dict(top=float(co[:, 2].max()), origin_top=1.0)
    full_tris = len(tris)
    for lod, target in enumerate(lods):
        copy = ob.copy()
        copy.data = ob.data.copy()
        scene.collection.objects.link(copy)
        if target < full_tris:
            dec = copy.modifiers.new("lod", "DECIMATE")
            dec.decimate_type = "COLLAPSE"
            dec.ratio = target / full_tris
            apply_modifiers(copy)
        c2, t2 = arrays(copy)
        c2[:, 2] = np.maximum(c2[:, 2], -0.35)   # decimation may push the skirt lower
        pos, nrm, src, tri = split_sharp(c2, t2, crease)
        reach = 0.45
        ao = occlusion(pos, nrm, tri, reach, ground=0.0)
        geo = style["geology"]
        cols = []
        for p, a in zip(pos, ao):
            extra = 0.0
            if "ribs" in style:
                extra = Vector(p).dot(style["ribs"][0]) * 9.0
            elif "lamination" in style:
                extra = Vector(p).dot(style["lamination"][0]) * 8.0
            cols.append((*rock_colour(geo, p, a, extra), a))
        emit(name if lod == 0 else f"{name}-lod1", pos, nrm, cols, tri, yup=False)
        bpy.data.objects.remove(copy, do_unlink=True)
    bpy.data.objects.remove(ob, do_unlink=True)


rock_meta = {}

# ---------------------------------------------------------------------------
# Attached life, in metres, y up, attachment at the origin.
# ---------------------------------------------------------------------------


class Mesh:
    def __init__(self):
        self.p, self.c, self.t = [], [], []

    def grid(self, f, nu, nv, closed_u=False, colour=None, cap=None):
        """f(u, v) -> (pos, rgba) over u in [0,1) or [0,1], v in [0,1]."""
        first = len(self.p)
        cols = nu if closed_u else nu + 1
        for j in range(nv + 1):
            for i in range(cols):
                pos, rgba = f(i / nu, j / nv)
                self.p.append(pos)
                self.c.append(rgba)
        for j in range(nv):
            for i in range(nu):
                a = first + j * cols + i
                b = first + j * cols + (i + 1) % cols if closed_u else a + 1
                self.t.append((a, b, b + cols))
                self.t.append((a, b + cols, a + cols))
        return first

    def tri(self, pts, cols):
        base = len(self.p)
        self.p.extend(pts)
        self.c.extend(cols)
        self.t.append((base, base + 1, base + 2))

    def fan(self, centre, ring, cc, rc):
        base = len(self.p)
        self.p.append(centre)
        self.c.append(cc)
        self.p.extend(ring)
        self.c.extend([rc] * len(ring))
        m = len(ring)
        for i in range(m):
            self.t.append((base, base + 1 + (i + 1) % m, base + 1 + i))

    def emit(self, name):
        pos = np.array(self.p, np.float64)
        tris = np.array(self.t, np.int64)
        emit(name, pos, vertex_normals(pos, tris), self.c, tris)


def v3(x, y, z):
    return (float(x), float(y), float(z))


def urchin(name, test_d, spine_len, spines, test_rgb, spine_rgb, tip_rgb, seed, thick=1.0, test_grid=(10, 6)):
    """A sea urchin on the rock: a low-domed test and a cover of spines.
    Purple urchin Strongylocentrotus purpuratus: test to about 10 cm, spines
    short and dense; red urchin Mesocentrotus franciscanus: test to about
    18 cm, spines to about 7 cm (CDFW, "Sea urchins", California Marine Life
    Status Report / Enhanced Status Report, 2001-2021)."""
    rng = random.Random(seed)
    m = Mesh()
    r = test_d / 2
    h = 0.55 * r
    cy = 0.42 * h

    def test(u, v):
        th, ph = u * TAU, (v - 0.5) * math.pi
        x = r * math.cos(ph) * math.cos(th)
        z = r * math.cos(ph) * math.sin(th)
        y = max(cy + h * math.sin(ph), 0.002)
        return v3(x, y, z), (*test_rgb, 0.0)
    m.grid(test, test_grid[0], test_grid[1], closed_u=True)
    golden = math.pi * (3 - math.sqrt(5))
    for k in range(spines):
        yv = 1 - 1.25 * (k + 0.5) / spines
        rr = math.sqrt(max(0.0, 1 - yv * yv))
        th = k * golden
        d = Vector((rr * math.cos(th), yv, rr * math.sin(th)))
        if d.y < -0.25:
            continue
        base = Vector((d.x * r, cy + d.y * h, d.z * r))
        nrm = Vector((d.x / r, d.y / h, d.z / r)).normalized()
        axis = (nrm + Vector([rng.uniform(-0.25, 0.25) for _ in range(3)])).normalized()
        if base.y < 0.004:
            continue
        t1 = axis.orthogonal().normalized()
        t2 = axis.cross(t1)
        w = spine_len * 0.08 * thick
        L = spine_len * rng.uniform(0.75, 1.15)
        corners = [base + (t1 * math.cos(a) + t2 * math.sin(a)) * w for a in (0, TAU / 3, 2 * TAU / 3)]
        tip = base + axis * L
        for a in range(3):
            m.tri([tuple(corners[a]), tuple(corners[(a + 1) % 3]), tuple(tip)], [(*spine_rgb, 0.0), (*spine_rgb, 0.0), (*tip_rgb, 0.0)])
    m.emit(name)


def star(name, R, core, thick, sharp, seed, arm_lift=0.0, rgb=(0.8, 0.8, 0.8)):
    """A five-armed sea star lying on the substrate. Bat star Patiria miniata:
    broad webbed arms, to about 20 cm across; ochre star Pisaster ochraceus:
    stout tapering arms, commonly 25 cm across (Morris, Abbott and Haderlie
    1980, "Intertidal Invertebrates of California", Stanford University Press;
    CDFW Marine Species Portal)."""
    rng = random.Random(seed)
    m = Mesh()
    seg, rings = 40, 3
    phase = rng.uniform(0, TAU)

    def outline(th):
        arm = (0.5 + 0.5 * math.cos(5 * (th - phase))) ** sharp
        return core + (R - core) * arm, arm

    def top(u, v):
        th = u * TAU
        rho, arm = outline(th)
        s = v
        y = 0.004 + thick * (1 - s * s) ** 0.7 * (0.55 + 0.45 * (1 - s) + 0.25 * arm) + arm_lift * s ** 2 * arm
        return v3(rho * s * math.cos(th), y, rho * s * math.sin(th)), (*rgb, 1.0 - s)
    first = m.grid(top, seg, rings, closed_u=True)
    # The rim down to the rock.
    cols = seg
    rim0 = first + rings * cols
    base = len(m.p)
    for i in range(seg):
        x, y, z = m.p[rim0 + i]
        m.p.append((x * 1.02, 0.0005, z * 1.02))
        m.c.append((*rgb, 0.0))
    for i in range(seg):
        a, b = rim0 + i, rim0 + (i + 1) % seg
        m.t.append((a, base + (i + 1) % seg, b))
        m.t.append((a, base + i, base + (i + 1) % seg))
    m.emit(name)


def metridium(name, h, seed):
    """Plumose anemone Metridium farcimen / M. senile: a smooth column, a
    collar and a lobed crown of fine tentacles. M. farcimen grows to about
    1 m tall on deep walls and piles, M. senile to about 10 cm (Fautin and
    Hand 2000; Morris, Abbott and Haderlie 1980). Unit height, scaled per site."""
    rng = random.Random(seed)
    m = Mesh()
    col_r = 0.11 * h

    def column(u, v):
        th = u * TAU
        y = v * 0.8 * h
        r = col_r * (1.35 - 0.55 * math.sin(math.pi * min(v * 1.3, 1)) ** 0.5 + 0.25 * v ** 4)
        if v < 0.06:
            r *= 1.25
        return v3(r * math.cos(th), y, r * math.sin(th)), (1.0, 1.0, 1.0, 0.0)
    m.grid(column, 10, 7, closed_u=True)
    lobes = rng.choice((4, 5, 6))
    lp = rng.uniform(0, TAU)

    def crown(u, v):
        # The oral disc closes the top; the tentacle crown domes over it in
        # many small ruffled lobes and falls back at its rim: a fluffy cap,
        # not a ring.
        th = u * TAU
        R = v * (col_r * 1.15 + h * 0.2 * (1 + 0.16 * math.sin(lobes * th + lp)))
        frill = 0.04 * h * (math.sin(17 * th + 3 * v) + 0.6 * math.sin(29 * th + lp)) * v ** 1.5
        y = 0.8 * h + 0.11 * h * math.sin(math.pi * min(1.0, 0.25 + 0.75 * v)) + frill - 0.05 * h * v ** 3
        return v3(R * math.cos(th), y, R * math.sin(th)), (1.0, 1.0, 1.0, 0.5 + 0.5 * v)
    m.grid(crown, 48, 5, closed_u=True)
    m.emit(name)


def corynactis(name, seed):
    """A clone of strawberry anemones Corynactis californica: polyps about
    1-2.5 cm across, packed into carpets on vertical rock (Chadwick 1987,
    Biol. Bull. 173; Morris, Abbott and Haderlie 1980). The colour is the
    clone's, set per instance; the vertex alpha marks the knobbed tentacle
    tips (white-tipped acrospheres)."""
    rng = random.Random(seed)
    m = Mesh()
    pts = []
    while len(pts) < 14:
        p = (rng.uniform(-0.06, 0.06), rng.uniform(-0.06, 0.06))
        if math.hypot(*p) < 0.065 and all(math.hypot(p[0] - q[0], p[1] - q[1]) > 0.019 for q in pts):
            pts.append(p)
        if len(pts) > 1000:
            break
    for x, z in pts:
        r = rng.uniform(0.0055, 0.0085)
        hh = rng.uniform(0.006, 0.012)
        ring_lo = [v3(x + r * math.cos(a), 0, z + r * math.sin(a)) for a in [k * TAU / 7 for k in range(7)]]
        ring_hi = [v3(x + r * 1.15 * math.cos(a), hh, z + r * 1.15 * math.sin(a)) for a in [k * TAU / 7 for k in range(7)]]
        base = len(m.p)
        m.p.extend(ring_lo + ring_hi)
        m.c.extend([(1, 1, 1, 0.0)] * 7 + [(1, 1, 1, 0.6)] * 7)
        for k in range(7):
            a, b = base + k, base + (k + 1) % 7
            m.t.append((a, b + 7, b))
            m.t.append((a, a + 7, b + 7))
        m.fan(v3(x, hh * 0.85, z), ring_hi, (1, 1, 1, 0.25), (1, 1, 1, 1.0))
    m.emit(name)


def sponge(name, R, h, seed):
    """An encrusting sponge cushion with a lobed margin; oscula are drawn by
    the shader. Yellow, orange and red encrusting sponges are common on
    shaded walls of central and northern California reefs (Lee, Elvin and
    Reiswig 2007, "The Sponges of California", California Academy of
    Sciences)."""
    rng = random.Random(seed)
    m = Mesh()
    lobes = [rng.uniform(0, TAU) for _ in range(3)]

    def top(u, v):
        th = u * TAU
        rr = R * (1 + 0.2 * math.sin(3 * th + lobes[0]) + 0.1 * math.sin(5 * th + lobes[1]))
        s = v
        y = 0.002 + h * (1 - s ** 2.2) ** 0.6 * (1 + 0.25 * noise.noise(Vector((math.cos(th) * 3, math.sin(th) * 3, s * 2 + seed))))
        return v3(rr * s * math.cos(th), y, rr * s * math.sin(th)), (1, 1, 1, 0.0)
    m.grid(top, 22, 5, closed_u=True)
    m.emit(name)


def coralline_tuft(name, seed):
    """Articulated coralline algae (Calliarthron, Bossiella): jointed,
    dichotomously branched fronds about 5-15 cm tall, pink to lilac with
    pale tips (Abbott and Hollenberg 1976, "Marine Algae of California",
    Stanford University Press)."""
    rng = random.Random(seed)
    m = Mesh()

    def branch(p, d, length, width, depth):
        e = p + d * length
        t1 = d.orthogonal().normalized()
        t2 = d.cross(t1)
        along0 = min(1.0, p.length / 0.11)
        along1 = min(1.0, e.length / 0.11)
        ring0 = [p + (t1 * math.cos(a) * width + t2 * math.sin(a) * width * 0.45) for a in (0, TAU / 4, TAU / 2, 3 * TAU / 4)]
        ring1 = [e + (t1 * math.cos(a) * width * 0.85 + t2 * math.sin(a) * width * 0.4) for a in (0, TAU / 4, TAU / 2, 3 * TAU / 4)]
        base = len(m.p)
        m.p.extend([tuple(q) for q in ring0 + ring1])
        tip = 1.0 if depth == 0 else 0.0
        m.c.extend([(1, 1, 1, along0)] * 4 + [(1 + 0.4 * tip, 1 + 0.4 * tip, 1 + 0.4 * tip, along1)] * 4)
        for k in range(4):
            a, b = base + k, base + (k + 1) % 4
            m.t.append((a, b, b + 4))
            m.t.append((a, b + 4, a + 4))
        if depth > 0:
            for s in (-1, 1):
                nd = (d + t1 * s * rng.uniform(0.35, 0.6) + t2 * rng.uniform(-0.2, 0.2) + Vector((0, 0.25, 0))).normalized()
                branch(e, nd, length * rng.uniform(0.78, 0.95), width * 0.86, depth - 1)
    for k in range(3):
        a = k * TAU / 3 + rng.uniform(-0.4, 0.4)
        d = Vector((0.35 * math.cos(a), 1, 0.35 * math.sin(a))).normalized()
        branch(Vector((0, 0, 0)), d, rng.uniform(0.026, 0.034), 0.0034, 2)
    m.emit(name)


def red_tuft(name, seed):
    """Foliose red algae (Mazzaella, Chondracanthus, Callophyllis): a few
    lanceolate to divided blades 10-20 cm long from a small holdfast (Abbott
    and Hollenberg 1976)."""
    rng = random.Random(seed)
    m = Mesh()
    for k in range(7):
        a = k * TAU / 7 + rng.uniform(-0.3, 0.3)
        lean = rng.uniform(0.25, 0.75)
        L = rng.uniform(0.09, 0.17)
        W = rng.uniform(0.018, 0.035)
        curl = rng.uniform(-0.6, 0.6)
        d = Vector((math.cos(a), 0, math.sin(a)))
        side = Vector((-d.z, 0, d.x))

        def blade(u, v, d=d, side=side, lean=lean, L=L, W=W, curl=curl):
            s = v
            w = W * math.sin(math.pi * min(1.0, 0.15 + s * 0.95)) ** 0.7
            centre = d * (L * s * lean + 0.3 * L * s * s * lean) + Vector((0, L * s * (1 - 0.5 * lean * s), 0))
            q = centre + side * ((u - 0.5) * 2 * w) + Vector((0, curl * w * (u - 0.5) ** 2 * 2, 0))
            return tuple(q), (1, 1, 1, s)
        m.grid(blade, 2, 5)
    m.emit(name)


def kelp_blade(m, base, direction, side, L, W, droop, ripple, rgb, along0=0.4):
    def f(u, v):
        s = v
        w = W * (math.sin(math.pi * min(1.0, 0.08 + s)) ** 0.6) * (1 - 0.35 * s)
        down = Vector((0, -droop * s * s * L, 0))
        q = base + direction * (L * s) + down + side * ((u - 0.5) * 2 * w) + Vector((0, ripple * w * math.sin(9 * s + 6 * u), 0))
        return tuple(q), (*rgb, along0 + (1 - along0) * s)
    m.grid(f, 2, 6)


def pterygophora(name, seed):
    """Pterygophora californica: a woody, erect stipe about 1 m (to 2 m)
    with lateral sporophyll blades along its upper part and one terminal
    blade (Abbott and Hollenberg 1976; Reed 1990, Ecology 71: 776-787).
    1 m tall; scaled per site."""
    rng = random.Random(seed)
    m = Mesh()
    H = 1.0
    bend = Vector((rng.uniform(-0.06, 0.06), 0, rng.uniform(-0.06, 0.06)))

    def centre(s):
        return Vector((0, H * s, 0)) + bend * s * s

    def stipe(u, v):
        th = u * TAU
        r = 0.013 * (1 - 0.55 * v)
        c = centre(v)
        return v3(c.x + r * math.cos(th), c.y, c.z + r * math.sin(th)), (0.75, 0.62, 0.45, 0.15 * v)
    m.grid(stipe, 6, 10, closed_u=True)
    count = rng.randint(9, 13)
    for k in range(count):
        s = 0.62 + 0.36 * k / count
        a = (k % 2) * math.pi + rng.uniform(-0.4, 0.4) + 0.3
        d = Vector((math.cos(a), rng.uniform(0.6, 1.1), math.sin(a))).normalized()
        side = Vector((-d.z, 0, d.x)).normalized()
        kelp_blade(m, centre(s), d, side, rng.uniform(0.24, 0.36), rng.uniform(0.022, 0.034), rng.uniform(0.25, 0.5), 0.3, (1, 1, 1), 0.3)
    top = centre(1.0)
    d = Vector((bend.x * 3, 1, bend.z * 3)).normalized()
    # The terminal blade: long, narrow and limp (it read as a paddle).
    kelp_blade(m, top, d, Vector((1, 0, 0)), 0.6, 0.026, 0.95, 0.35, (1, 1, 1), 0.3)
    m.emit(name)


def laminaria(name, seed):
    """Laminaria setchellii: a stiff erect stipe 20-80 cm and a blade split
    into many digits (Abbott and Hollenberg 1976; Druehl 2000, "Pacific
    Seaweeds", Harbour Publishing). 0.8 m tall; scaled per site."""
    rng = random.Random(seed)
    m = Mesh()
    S = 0.38

    def stipe(u, v):
        th = u * TAU
        r = 0.009 * (1 - 0.35 * v)
        return v3(r * math.cos(th) + 0.02 * v * v, S * v, r * math.sin(th)), (0.75, 0.62, 0.45, 0.1 * v)
    m.grid(stipe, 6, 8, closed_u=True)
    top = Vector((0.02, S, 0))
    digits = rng.randint(7, 10)
    face = rng.uniform(0, TAU)
    for k in range(digits):
        spread = (k / (digits - 1) - 0.5) * 1.3
        d = Vector((math.sin(spread) * math.cos(face), math.cos(spread) * 0.9 + 0.2, math.sin(spread) * math.sin(face))).normalized()
        side = Vector((-math.sin(face), 0, math.cos(face)))
        kelp_blade(m, top, d, side, rng.uniform(0.32, 0.44), rng.uniform(0.012, 0.018), rng.uniform(0.3, 0.6), 0.2, (1, 1, 1), 0.35)
    m.emit(name)


def mussel_clump(name, seed):
    """Bay mussels (Mytilus galloprovincialis / M. trossulus, 4-7 cm)
    attached by byssus in an upright clump (Cohen and Carlton 1995,
    "Nonindigenous Aquatic Species in a United States Estuary: San
    Francisco Bay and Delta", USFWS / NOAA Sea Grant report)."""
    rng = random.Random(seed)
    m = Mesh()
    for k in range(9):
        a = rng.uniform(0, TAU)
        r = rng.uniform(0.0, 0.045)
        base = Vector((r * math.cos(a), 0, r * math.sin(a)))
        L = rng.uniform(0.04, 0.065)
        d = Vector((rng.uniform(-0.6, 0.6), 1, rng.uniform(-0.6, 0.6))).normalized()
        side = d.cross(Vector((math.cos(a), 0, math.sin(a)))).normalized()
        if side.length < 0.1:
            side = Vector((1, 0, 0))
        flat = d.cross(side).normalized()

        def shell(u, v, base=base, d=d, side=side, flat=flat, L=L):
            th = u * TAU
            s = v
            w = 0.24 * L * math.sin(math.pi * s) ** 0.6 * (0.55 + 0.45 * s)
            q = base + d * (L * s) + side * (w * math.cos(th)) + flat * (0.55 * w * math.sin(th))
            return tuple(q), (1, 1, 1, 0.0)
        m.grid(shell, 6, 4, closed_u=True)
    m.emit(name)


def barnacles(name, seed):
    """Subtidal acorn barnacles (Balanus crenatus, Amphibalanus improvisus;
    about 1-2 cm) packed on rock and shell in the Bay (Cohen and Carlton 1995)."""
    rng = random.Random(seed)
    m = Mesh()
    pts = []
    while len(pts) < 13:
        p = (rng.uniform(-0.05, 0.05), rng.uniform(-0.05, 0.05))
        if math.hypot(*p) < 0.055 and all(math.hypot(p[0] - q[0], p[1] - q[1]) > 0.017 for q in pts):
            pts.append(p)
    for x, z in pts:
        r0 = rng.uniform(0.006, 0.010)
        hh = r0 * rng.uniform(0.8, 1.3)
        lo = [v3(x + r0 * math.cos(a), 0, z + r0 * math.sin(a)) for a in [k * TAU / 6 for k in range(6)]]
        hi = [v3(x + 0.45 * r0 * math.cos(a), hh, z + 0.45 * r0 * math.sin(a)) for a in [k * TAU / 6 for k in range(6)]]
        base = len(m.p)
        m.p.extend(lo + hi)
        m.c.extend([(1, 1, 1, 0.0)] * 6 + [(1, 1, 1, 0.5)] * 6)
        for k in range(6):
            a, b = base + k, base + (k + 1) % 6
            m.t.append((a, b + 6, b))
            m.t.append((a, a + 6, b + 6))
        m.fan(v3(x, hh * 0.82, z), hi, (1, 1, 1, 1.0), (1, 1, 1, 0.5))
    m.emit(name)


def shell_fragment(name, L, W, cup, seed):
    """A broken valve lying on the bed (shell hash between the rocks)."""
    rng = random.Random(seed)
    m = Mesh()
    bite = rng.uniform(0.6, 0.85)

    def f(u, v):
        x = (u - 0.5) * L
        z = (v - 0.5) * W * (1 - 0.3 * (u - 0.5))
        if u > bite:
            z *= 1 - (u - bite) * 2
        y = 0.003 + cup * (1 - (2 * u - 1) ** 2) * (1 - (2 * v - 1) ** 2)
        return v3(x, y, z), (1, 1, 1, 0.0)
    m.grid(f, 4, 3)
    m.emit(name)


# ---------------------------------------------------------------------------
# Build the library. The order is the loader's (reef_life.rs MESHES).
# ---------------------------------------------------------------------------
FAMILIES = [
    ("greenstone-block", fam_greenstone_block, 11),
    ("greenstone-split", fam_greenstone_split, 23),
    ("pillow-mound", fam_pillow_mound, 37),
    ("greywacke-ledge", fam_greywacke_ledge, 41),
    ("greywacke-tilted", fam_greywacke_tilted, 53),
    ("chert-ribs", fam_chert_ribs, 67),
    ("boulder-pile", fam_boulder_pile, 71),
    ("slab-overhang", fam_slab_overhang, 89),
]
for name, fam, seed in FAMILIES:
    build_rock(name, fam, seed, 0.022, (2200, 480))
for name, fam, seed in [("cobble-round", fam_cobble_round, 5), ("cobble-angular", fam_cobble_angular, 7), ("cobble-slab", fam_cobble_slab, 13)]:
    build_rock(name, fam, seed, 0.05, (150,), crease=55.0)

# Linear vertex pigments; the shader multiplies by each species' palette.
urchin("urchin-purple", 0.065, 0.026, 62, (0.05, 0.02, 0.06), (0.13, 0.045, 0.16), (0.24, 0.13, 0.27), 3)
urchin("urchin-red", 0.12, 0.06, 66, (0.07, 0.015, 0.02), (0.20, 0.03, 0.035), (0.28, 0.07, 0.07), 4)
star("bat-star", 0.085, 0.05, 0.015, 1.4, 5)
star("ochre-star", 0.13, 0.03, 0.03, 2.4, 6, arm_lift=0.012)
metridium("plumose-anemone", 1.0, 7)
corynactis("strawberry-anemones", 8)
sponge("sponge-cushion", 0.075, 0.035, 9)
coralline_tuft("coralline-tuft", 10)
red_tuft("red-tuft", 11)
pterygophora("pterygophora", 12)
laminaria("laminaria", 13)
mussel_clump("mussel-clump", 14)
barnacles("barnacle-cluster", 15)
shell_fragment("shell-clam", 0.045, 0.035, 0.008, 16)
shell_fragment("shell-mussel", 0.05, 0.022, 0.006, 17)
# Coarse urchins for beyond about 2.5 m, where a full cover of spines is a
# few pixels of sub-pixel triangles: fewer, thicker spines on a coarser test.
urchin("urchin-purple-lod1", 0.065, 0.026, 18, (0.05, 0.02, 0.06), (0.13, 0.045, 0.16), (0.24, 0.13, 0.27), 3, thick=2.2, test_grid=(6, 4))
urchin("urchin-red-lod1", 0.12, 0.06, 18, (0.07, 0.015, 0.02), (0.20, 0.03, 0.035), (0.28, 0.07, 0.07), 4, thick=2.2, test_grid=(6, 4))

while len(blob) % 4:
    blob.append(0)
gltf["buffers"] = [dict(byteLength=len(blob))]
header = json.dumps(gltf, separators=(",", ":"), allow_nan=False).encode()
header += b" " * (-len(header) % 4)
glb = struct.pack("<4sII", b"glTF", 2, 28 + len(blob) + len(header)) + struct.pack("<I4s", len(header), b"JSON") + header + struct.pack("<I4s", len(blob), b"BIN\0") + blob
OUT.mkdir(parents=True, exist_ok=True)
asset = OUT / "reef-life.glb"
asset.write_bytes(glb)
script = Path(__file__).resolve()
(OUT / "reef-life.provenance.json").write_text(json.dumps(dict(
    url="/assets/ocean/reef-life.glb", bytes=len(glb), sha256=hashlib.sha256(glb).hexdigest(),
    source="procedural", builder="scripts/blender-ocean/export_reef_life.py",
    builderSha256=hashlib.sha256(script.read_bytes()).hexdigest(),
    author="Earth Online contributors", license="Project license (LICENSE)", blender=bpy.app.version_string,
    description="Original procedural geometry and vertex pigments: Franciscan Complex rock families (greenstone, "
                "pillow basalt, bedded greywacke, ribbed chert, boulder piles, slabs) with two levels of detail, cobbles, "
                "shell fragments, and the attached life of a Northern California rocky reef and the Bay's near-shore rock "
                "(urchins, sea stars, plumose and strawberry anemones, sponges, articulated coralline and foliose red algae, "
                "Pterygophora and Laminaria understory kelps, mussels, barnacles). No scan, texture or third-party geometry.",
    references=[
        "Schlocker 1974, USGS Professional Paper 782, Geology of the San Francisco North quadrangle",
        "Blake, Graymer and Jones 2000, USGS Miscellaneous Field Studies Map MF-2337",
        "Cochrane et al. 2015, USGS Open-File Report 2015-1068, California State Waters Map Series - Offshore San Francisco",
        "Abbott and Hollenberg 1976, Marine Algae of California, Stanford University Press",
        "Morris, Abbott and Haderlie 1980, Intertidal Invertebrates of California, Stanford University Press",
        "Lee, Elvin and Reiswig 2007, The Sponges of California, California Academy of Sciences",
        "Cohen and Carlton 1995, Nonindigenous Aquatic Species in a United States Estuary (USFWS / NOAA Sea Grant)",
        "CDFW, California's Living Marine Resources / Enhanced Status Reports: red and purple sea urchins",
    ],
    meshes=[dict(name=n, vertices=v, triangles=t) for n, v, t in SUMMARY],
    rockTops=rock_meta,
), indent=2) + "\n")
print("wrote", asset, len(glb), "bytes")


# ---------------------------------------------------------------------------
# Optional contact sheet for review (not shipped).
# ---------------------------------------------------------------------------
if "--preview" in ARGS:
    out_png = ARGS[ARGS.index("--preview") + 1]
    for ob in list(scene.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    cols = 8
    for k, (name, pos, rgba, tris) in enumerate(PREVIEW):
        if name.endswith("-lod1") and "--lod1" not in ARGS:
            continue
        p = np.asarray(pos)
        size = max(np.ptp(p, axis=0).max(), 1e-3)
        verts = [(x / size, -z / size, y / size) for x, y, z in p]
        me = bpy.data.meshes.new(name)
        me.from_pydata(verts, [], [tuple(int(i) for i in t) for t in tris])
        attr = me.color_attributes.new("Col", "FLOAT_COLOR", "POINT")
        lin = np.asarray(rgba, np.float64) / 255.0
        lin[:, :3] = np.clip(lin[:, :3] * 2.2, 0, 1)
        attr.data.foreach_set("color", lin.ravel())
        me.update()
        ob = bpy.data.objects.new(name, me)
        scene.collection.objects.link(ob)
        idx = sum(1 for q in scene.objects) - 1
        ob.location = ((idx % cols) * 1.3, -(idx // cols) * 1.3, 0)
        ob.rotation_euler = (0, 0, 0.6)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    rows = (len(scene.objects) - 1 + cols - 1) // cols
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = max(cols, rows * 1.6) * 1.35
    cam.location = ((cols - 1) * 0.65, -(rows - 1) * 0.65 - 6.0, 6.5)
    cam.rotation_euler = (math.radians(48), 0, 0)
    scene.camera = cam
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "VERTEX"
    scene.display.shading.show_cavity = True
    scene.render.resolution_x = 2400
    scene.render.resolution_y = int(2400 * rows * 1.3 / cols) + 200
    scene.render.filepath = out_png
    bpy.ops.render.render(write_still=True)
    print("preview", out_png)
