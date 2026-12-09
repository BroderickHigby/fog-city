#!/usr/bin/env python3
"""Build the Fog City taxi body (fogTaxi) for eo-agents from the Fog City game's own model.

Source: the Fog City browser game's playable taxi, `waterfront/assets/cab/cab-cross-open.glb`
(MIT, Copyright 2026 Fog City contributors; built by Blender Python in that repository's
`waterfront/assets/cab/generate_crossover.py`). This script changes no geometry by hand. It:

- turns the model from Fog City's frame (+Y up, -Z forward, +X right) into the fleet frame
  (lhd-v1: +Y up, +Z toward the nose, +X left) with a half turn about Y;
- rebuilds the node tree as the rig eo-agents reads (`vehicles::cook_body_opts`): the steer
  pivots `Wheel_FL/FR/RL/RR` at the hubs with `Wheel_XX_Spin` children, the hinged driver
  door `Door_FL` with its hinge extras, `Seat_FL`/`Seat_FR` at the hips, and
  `SteeringWheel` > `SteeringWheel_Rim`;
- renames the materials to the fleet's names, so the lamps take the fleet's lamp channels;
- bakes the paint's livery texture (yellow, checker, teal waves, bridge, TAXI lettering)
  into geometry: each paint triangle is split where the texture changes colour, and each
  piece takes a flat material of its colour class (`VehiclePaint` for the yellow,
  `VehicleLivery*` for the rest). The fleet bodies carry no textures, so the livery lives
  in the triangles. Other textured parts (seats, tyres, rims, grille) take their texture's
  mean colour.

LOD 0, 1 and 2 differ only in how finely the livery is split (and LOD 2 drops the cabin
interior). The build needs no network. The JPEG maps are decoded with macOS `sips` (or
pass `--decoded DIR` with `<image-name>.bmp` files already decoded).

Writes (from the repository root):
  public/assets/vehicles/fog-taxi/fogTaxi-lod{0,1,2}.glb
  public/assets/vehicles/fog-taxi/fog-taxi.provenance.json
  native/eo-agents/data/fog-taxi.json

Usage:
  python3 scripts/assets/fog-taxi/build_fog_taxi.py --source <path to cab-cross-open.glb>
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import struct
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
OUT_DIR = os.path.join(ROOT, "public", "assets", "vehicles", "fog-taxi")
CATALOGUE = os.path.join(ROOT, "native", "eo-agents", "data", "fog-taxi.json")
BODY_ID = "fogTaxi"
SOURCE_SHA256 = "expected source digest is recorded in the provenance at build time"

# Livery colour classes (sRGB 0..255), from the paint atlas. Each sample of the atlas takes
# the nearest class; the shaded yellows fold into the paint.
CLASSES = [
    ("paint", (242, 178, 26)),
    ("paint", (208, 144, 16)),
    ("paint", (240, 208, 80)),
    ("Black", (18, 18, 18)),
    ("Black", (48, 48, 48)),
    ("White", (240, 240, 232)),
    ("White", (208, 208, 200)),
    ("Teal", (20, 84, 88)),
    ("TealDeep", (16, 48, 52)),
    ("Orange", (240, 116, 24)),
    ("Vermilion", (212, 80, 48)),
    ("Grey", (112, 112, 112)),
    ("Sky", (48, 112, 144)),
]

# The colours generate_crossover.py names (body paint, Bay teal and bridge vermilion screenprints).
GENERATOR_COLOURS = {"paint": "#ffbe27", "Teal": "#14666b", "Vermilion": "#c45632"}

# Fog City material -> fleet material name.
RENAME = {
    "paint": "VehiclePaint",
    "trim_black": "VehicleTrimBlack",
    "decal_matte": "VehicleTrimBlack",
    "grille_mesh": "VehicleTrimBlack",
    "brightwork": "VehicleChrome",
    "lamp_red_dark": "VehicleLampHousingRed",
    "light_taillight": "VehicleTaillamp",
    "light_stop_cells": "VehicleBrakeLamp",
    "light_stop_centre": "VehicleBrakeLamp",
    "light_reverse": "VehicleReverse",
    "rear_lens_cover": "VehicleTaillampLens",
    "light_headlight": "VehicleHeadlamp",
    "indicator_lens": "VehicleIndicator",
    "glass": "VehicleGlass",
    "sensor_shell": "VehicleTrimGloss",
    "sensor_glass": "VehicleSensorGlass",
    "rubber": "VehicleTrimSatin",
    "underbody": "VehicleUnderbody",
    "upholstery": "VehicleSeatFabric",
    "interior": "VehicleInterior",
    "tyre": "VehicleTyre",
    "rim": "VehicleAlloy",
}
INTERIOR = {"VehicleSeatFabric", "VehicleInterior"}

# Livery split per LOD: (smallest triangle edge in atlas pixels that may still split, max depth).
LOD_SPLIT = [(6.0, 8), (20.0, 6), (64.0, 4)]


def srgb_to_linear(c: float) -> float:
    c /= 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def read_glb(path: str):
    b = open(path, "rb").read()
    assert b[:4] == b"glTF", "not a GLB"
    jl = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20 : 20 + jl])
    off = 20 + jl
    bl = struct.unpack("<I", b[off : off + 4])[0]
    return j, b[off + 8 : off + 8 + bl], hashlib.sha256(b).hexdigest()


COMP = {5126: ("f", 4), 5125: ("I", 4), 5123: ("H", 2), 5121: ("B", 1)}
NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def accessor(j, blob, i):
    a = j["accessors"][i]
    bv = j["bufferViews"][a["bufferView"]]
    fmt, size = COMP[a["componentType"]]
    n = NCOMP[a["type"]]
    stride = bv.get("byteStride", size * n)
    base = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    out = []
    for k in range(a["count"]):
        o = base + k * stride
        out.append(struct.unpack_from("<" + fmt * n, blob, o))
    if n == 1:
        out = [v[0] for v in out]
    return out


def quat_mat(q):
    x, y, z, w = q
    return [
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ]


def node_matrix(n):
    """4x4 row-major local matrix of a glTF node."""
    if "matrix" in n:
        m = n["matrix"]
        return [[m[c * 4 + r] for c in range(4)] for r in range(4)]
    t = n.get("translation", [0, 0, 0])
    r = quat_mat(n.get("rotation", [0, 0, 0, 1]))
    s = n.get("scale", [1, 1, 1])
    return [
        [r[0][0] * s[0], r[0][1] * s[1], r[0][2] * s[2], t[0]],
        [r[1][0] * s[0], r[1][1] * s[1], r[1][2] * s[2], t[1]],
        [r[2][0] * s[0], r[2][1] * s[1], r[2][2] * s[2], t[2]],
        [0, 0, 0, 1],
    ]


def mat_mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def xform_point(m, p):
    return tuple(m[i][0] * p[0] + m[i][1] * p[1] + m[i][2] * p[2] + m[i][3] for i in range(3))


def xform_normal(m, n):
    # Rigid transforms only (checked below): the normal takes the rotation part.
    v = [m[i][0] * n[0] + m[i][1] * n[1] + m[i][2] * n[2] for i in range(3)]
    l = math.sqrt(sum(c * c for c in v)) or 1.0
    return tuple(c / l for c in v)


def to_fleet(p):
    """Fog City frame -> fleet frame: a half turn about Y."""
    return (-p[0], p[1], -p[2])


class Image:
    def __init__(self, path):
        b = open(path, "rb").read()
        off = struct.unpack("<I", b[10:14])[0]
        self.w, h = struct.unpack("<ii", b[18:26])
        bpp = struct.unpack("<H", b[28:30])[0] // 8
        self.h = abs(h)
        row = (self.w * bpp + 3) // 4 * 4
        self.px = bytearray(self.w * self.h * 3)
        for y in range(self.h):
            r = off + (y if h < 0 else self.h - 1 - y) * row
            for x in range(self.w):
                s = r + x * bpp
                d = (y * self.w + x) * 3
                self.px[d] = b[s + 2]
                self.px[d + 1] = b[s + 1]
                self.px[d + 2] = b[s]

    def at(self, uv):
        x = min(self.w - 1, max(0, int(uv[0] % 1.0 * self.w)))
        y = min(self.h - 1, max(0, int(uv[1] % 1.0 * self.h)))
        d = (y * self.w + x) * 3
        return self.px[d], self.px[d + 1], self.px[d + 2]


def decode_images(j, blob, decoded_dir):
    """Every image of the source as an `Image`, decoded through BMP."""
    out = []
    with tempfile.TemporaryDirectory() as tmp:
        for i, im in enumerate(j.get("images", [])):
            name = im.get("name") or f"image{i}"
            bmp = os.path.join(decoded_dir, name + ".bmp") if decoded_dir else None
            if not bmp or not os.path.isfile(bmp):
                bv = j["bufferViews"][im["bufferView"]]
                ext = ".png" if im.get("mimeType") == "image/png" else ".jpg"
                src = os.path.join(tmp, name + ext)
                with open(src, "wb") as f:
                    f.write(blob[bv.get("byteOffset", 0) : bv.get("byteOffset", 0) + bv["byteLength"]])
                bmp = os.path.join(tmp, name + ".bmp")
                subprocess.run(["sips", "-s", "format", "bmp", src, "--out", bmp], check=True, capture_output=True)
            out.append(Image(bmp))
    return out


def classify(rgb):
    best, bd = None, 1e18
    for name, c in CLASSES:
        d = (rgb[0] - c[0]) ** 2 + (rgb[1] - c[1]) ** 2 + (rgb[2] - c[2]) ** 2
        if d < bd:
            best, bd = name, d
    return best


class Livery:
    """Splits paint triangles where the atlas changes class."""

    def __init__(self, image, min_px, max_depth):
        self.img = image
        self.min_px = min_px
        self.max_depth = max_depth
        self.sums = {}

    def sample(self, uv):
        rgb = self.img.at(uv)
        k = classify(rgb)
        s = self.sums.setdefault(k, [0.0, 0.0, 0.0, 0])
        s[0] += srgb_to_linear(rgb[0])
        s[1] += srgb_to_linear(rgb[1])
        s[2] += srgb_to_linear(rgb[2])
        s[3] += 1
        return k

    def split(self, tri, depth, emit):
        (pa, na, ua), (pb, nb, ub), (pc, nc, uc) = tri
        mid = lambda x, y: tuple((x[i] + y[i]) * 0.5 for i in range(len(x)))
        def nmid(x, y):
            v = [(x[i] + y[i]) for i in range(3)]
            l = math.sqrt(sum(c * c for c in v)) or 1.0
            return tuple(c / l for c in v)
        uab, ubc, uca = mid(ua, ub), mid(ub, uc), mid(uc, ua)
        cen = tuple((ua[i] + ub[i] + uc[i]) / 3.0 for i in range(2))
        ks = [self.sample(u) for u in (ua, ub, uc, uab, ubc, uca, cen)]
        edge_px = max(
            math.hypot((x[0] - y[0]) * self.img.w, (x[1] - y[1]) * self.img.h) for x, y in ((ua, ub), (ub, uc), (uc, ua))
        )
        if len(set(ks)) == 1 or depth >= self.max_depth or edge_px < self.min_px:
            # Majority, ties to the centre's class.
            count = {}
            for k in ks:
                count[k] = count.get(k, 0) + 1
            top = max(count.values())
            k = ks[6] if count[ks[6]] == top else sorted(k for k, c in count.items() if c == top)[0]
            emit(k, tri)
            return
        pab, pbc, pca = mid(pa, pb), mid(pb, pc), mid(pc, pa)
        nab, nbc, nca = nmid(na, nb), nmid(nb, nc), nmid(nc, na)
        a, b, c = (pa, na, ua), (pb, nb, ub), (pc, nc, uc)
        ab, bc, ca = (pab, nab, uab), (pbc, nbc, ubc), (pca, nca, uca)
        for t in ((a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca)):
            self.split(t, depth + 1, emit)


class Mesh:
    """Triangles by material, vertices deduplicated."""

    def __init__(self):
        self.prims = {}  # material -> (vertex list, index list, key map)

    def add(self, material, tri):
        verts, idx, keys = self.prims.setdefault(material, ([], [], {}))
        for p, n in tri:
            key = (round(p[0], 5), round(p[1], 5), round(p[2], 5), round(n[0], 3), round(n[1], 3), round(n[2], 3))
            i = keys.get(key)
            if i is None:
                i = len(verts)
                keys[key] = i
                verts.append((p, n))
            idx.append(i)

    def triangles(self):
        return sum(len(i) // 3 for _, i, _ in self.prims.values())


def build_lod(j, blob, images, lod, materials_out, mean_cache):
    min_px, max_depth = LOD_SPLIT[lod]
    livery = Livery(images[0], min_px, max_depth)
    meshes = {}  # output node name -> Mesh

    def mesh(name):
        return meshes.setdefault(name, Mesh())

    # World matrices of the source nodes.
    world = {}
    def walk(i, parent):
        m = mat_mul(parent, node_matrix(j["nodes"][i]))
        world[i] = m
        for c in j["nodes"][i].get("children", []):
            walk(c, m)
    ident = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]]
    for r in j["scenes"][j.get("scene", 0)]["nodes"]:
        walk(r, ident)

    # Where each source part goes: (output node, origin in the fleet frame).
    pivots = {}
    for i, n in enumerate(j["nodes"]):
        name = n.get("name", "")
        t = xform_point(world[i], (0, 0, 0))
        pivots[name] = to_fleet(t)

    def target(name):
        if name.startswith("wheel_"):
            k = name[6:]
            return f"Wheel_{k}_Tyre", pivots[name]
        if name == "door_FL":
            return "Door_FL_Panel", pivots[name]
        if name == "seat_FL":
            return "Seat_FL_Base", None
        if name == "seat_FR":
            return "Seat_FR_Base", None
        if name == "steering_wheel":
            return "SteeringWheel_Rim", None
        return "Body", (0.0, 0.0, 0.0)

    seat_bounds = {}
    for i, n in enumerate(j["nodes"]):
        if "mesh" not in n:
            continue
        name = n.get("name", "")
        out_name, origin = target(name)
        m = world[i]
        for prim in j["meshes"][n["mesh"]]["primitives"]:
            src_mat = j["materials"][prim["material"]]
            mname = src_mat["name"]
            fleet = RENAME[mname]
            if lod == 2 and fleet in INTERIOR:
                continue
            pos = accessor(j, blob, prim["attributes"]["POSITION"])
            nor = accessor(j, blob, prim["attributes"]["NORMAL"])
            uvs = accessor(j, blob, prim["attributes"]["TEXCOORD_0"]) if "TEXCOORD_0" in prim["attributes"] else None
            idx = accessor(j, blob, prim["indices"])
            wp = [to_fleet(xform_point(m, p)) for p in pos]
            wn = [to_fleet(xform_normal(m, q)) for q in nor]
            if out_name.startswith("Seat_"):
                lo, hi = seat_bounds.setdefault(out_name, ([1e9] * 3, [-1e9] * 3))
                for p in wp:
                    for k in range(3):
                        lo[k] = min(lo[k], p[k])
                        hi[k] = max(hi[k], p[k])
            tris = [(idx[k], idx[k + 1], idx[k + 2]) for k in range(0, len(idx), 3)]
            if mname == "paint":
                def emit(cls, tri, out=out_name):
                    mat = "VehiclePaint" if cls == "paint" else f"VehicleLivery{cls}"
                    mesh(out).add(mat, [(p, q) for p, q, _ in tri])
                for a, b, c in tris:
                    livery.split(((wp[a], wn[a], uvs[a]), (wp[b], wn[b], uvs[b]), (wp[c], wn[c], uvs[c])), 0, emit)
                continue
            if uvs is not None and "baseColorTexture" in src_mat.get("pbrMetallicRoughness", {}):
                # The texture's mean colour over this material's triangles (area-weighted), once per build.
                tex = images[src_mat["pbrMetallicRoughness"]["baseColorTexture"]["index"]]
                acc = mean_cache.setdefault(fleet if fleet != "VehicleTrimBlack" else mname, [0.0, 0.0, 0.0, 0.0])
                if lod == 0:
                    for a, b, c in tris:
                        e1 = [wp[b][k] - wp[a][k] for k in range(3)]
                        e2 = [wp[c][k] - wp[a][k] for k in range(3)]
                        cr = (e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0])
                        area = 0.5 * math.sqrt(sum(x * x for x in cr))
                        u = tuple((uvs[a][k] + uvs[b][k] + uvs[c][k]) / 3.0 for k in range(2))
                        rgb = tex.at(u)
                        for k in range(3):
                            acc[k] += area * srgb_to_linear(rgb[k])
                        acc[3] += area
            for a, b, c in tris:
                mesh(out_name).add(fleet, [(wp[a], wn[a]), (wp[b], wn[b]), (wp[c], wn[c])])
    return meshes, pivots, seat_bounds, livery.sums


def material_json(name, src_by_fleet, livery_colour, mean_cache):
    """The fleet material: the source factors, or the livery / texture mean colour."""
    if name == "VehiclePaint" or name.startswith("VehicleLivery"):
        cls = "paint" if name == "VehiclePaint" else name[len("VehicleLivery") :]
        base = list(livery_colour[cls]) + [1.0]
        rough, metal = (0.32, 0.0)
        return {"name": name, "pbrMetallicRoughness": {"baseColorFactor": base, "roughnessFactor": rough, "metallicFactor": metal}}
    src = src_by_fleet[name]
    pbr = src.get("pbrMetallicRoughness", {})
    out = {"name": name, "pbrMetallicRoughness": {}}
    if "baseColorTexture" in pbr:
        key = name if name != "VehicleTrimBlack" else src["name"]
        acc = mean_cache.get(key)
        base = [acc[k] / acc[3] for k in range(3)] + [1.0] if acc and acc[3] > 0 else [0.05, 0.05, 0.05, 1.0]
        out["pbrMetallicRoughness"] = {"baseColorFactor": base, "roughnessFactor": 0.6, "metallicFactor": 0.0}
        if name == "VehicleAlloy":
            out["pbrMetallicRoughness"].update({"roughnessFactor": 0.3, "metallicFactor": 0.85})
    else:
        out["pbrMetallicRoughness"] = {
            "baseColorFactor": pbr.get("baseColorFactor", [1, 1, 1, 1]),
            "roughnessFactor": pbr.get("roughnessFactor", 1.0),
            "metallicFactor": pbr.get("metallicFactor", 1.0),
        }
    if "emissiveFactor" in src:
        out["emissiveFactor"] = src["emissiveFactor"]
    if src.get("alphaMode") == "BLEND":
        out["alphaMode"] = "BLEND"
    return out


def body_length(path):
    """The Body mesh's length along the nose (m), read back from a written GLB."""
    with open(path, "rb") as f:
        data = f.read()
    n = struct.unpack("<I", data[12:16])[0]
    gltf = json.loads(data[20 : 20 + n])
    body = next(nd for nd in gltf["nodes"] if nd.get("name") == "Body")
    lo, hi = 1e9, -1e9
    for prim in gltf["meshes"][body["mesh"]]["primitives"]:
        acc = gltf["accessors"][prim["attributes"]["POSITION"]]
        lo, hi = min(lo, acc["min"][2]), max(hi, acc["max"][2])
    return hi - lo


def write_glb(path, meshes, pivots, seat_bounds, materials, extras):
    """The fleet rig as a GLB (POSITION, NORMAL, uint32 indices; no textures)."""
    mat_names = sorted({m for me in meshes.values() for m in me.prims})
    mat_index = {n: i for i, n in enumerate(mat_names)}
    gl = {"asset": {"version": "2.0", "generator": "scripts/assets/fog-taxi/build_fog_taxi.py"}, "scene": 0, "scenes": [{"nodes": []}],
          "nodes": [], "meshes": [], "accessors": [], "bufferViews": [], "buffers": [], "materials": [materials[n] for n in mat_names]}
    blob = bytearray()

    def view(data, target):
        while len(blob) % 4:
            blob.append(0)
        gl["bufferViews"].append({"buffer": 0, "byteOffset": len(blob), "byteLength": len(data), "target": target})
        blob.extend(data)
        return len(gl["bufferViews"]) - 1

    def add_mesh(name, origin):
        me = meshes.get(name)
        if not me or not me.prims:
            return None
        prims = []
        for mat in sorted(me.prims):
            verts, idx, _ = me.prims[mat]
            pos = [tuple(p[k] - origin[k] for k in range(3)) for p, _ in verts]
            nor = [n for _, n in verts]
            pb = b"".join(struct.pack("<3f", *p) for p in pos)
            nb = b"".join(struct.pack("<3f", *n) for n in nor)
            ib = struct.pack(f"<{len(idx)}I", *idx)
            lo = [min(p[k] for p in pos) for k in range(3)]
            hi = [max(p[k] for p in pos) for k in range(3)]
            a0 = len(gl["accessors"])
            gl["accessors"].append({"bufferView": view(pb, 34962), "componentType": 5126, "count": len(pos), "type": "VEC3", "min": lo, "max": hi})
            gl["accessors"].append({"bufferView": view(nb, 34962), "componentType": 5126, "count": len(nor), "type": "VEC3"})
            gl["accessors"].append({"bufferView": view(ib, 34963), "componentType": 5125, "count": len(idx), "type": "SCALAR"})
            prims.append({"attributes": {"POSITION": a0, "NORMAL": a0 + 1}, "indices": a0 + 2, "material": mat_index[mat]})
        gl["meshes"].append({"name": name, "primitives": prims})
        return len(gl["meshes"]) - 1

    def node(name, translation=None, mesh=None, extras=None, children=None):
        n = {"name": name}
        if translation is not None and any(abs(c) > 0 for c in translation):
            n["translation"] = [round(c, 6) for c in translation]
        if mesh is not None:
            n["mesh"] = mesh
        if extras:
            n["extras"] = extras
        if children:
            n["children"] = children
        gl["nodes"].append(n)
        return len(gl["nodes"]) - 1

    roots = []
    body = add_mesh("Body", (0.0, 0.0, 0.0))
    roots.append(node("Body", mesh=body, extras={"zstack": "exterior"}))
    for w in ("FL", "FR", "RL", "RR"):
        hub = pivots[f"wheel_{w}"]
        tyre = node(f"Wheel_{w}_Tyre", mesh=add_mesh(f"Wheel_{w}_Tyre", hub))
        spin = node(f"Wheel_{w}_Spin", extras={"spinAxis": [1.0, 0.0, 0.0]}, children=[tyre])
        roots.append(node(f"Wheel_{w}", translation=hub, extras={"steers": w[0] == "F"}, children=[spin]))
    hinge = pivots["door_FL"]
    panel = node("Door_FL_Panel", mesh=add_mesh("Door_FL_Panel", hinge))
    # Fog City's door_FL opens -68 degrees about +Y; a half turn about Y keeps that sense.
    roots.append(node("Door_FL", translation=hinge, extras={"hingeAxis": [0.0, 1.0, 0.0], "openSign": -1.0, "openLimitRadians": 1.1868238913561442}, children=[panel]))
    for s in ("FL", "FR"):
        name = f"Seat_{s}_Base"
        if name not in meshes:
            continue
        lo, hi = seat_bounds[name]
        # The hip: the cushion's centre in x, a third of the seat's depth from its front, at the cushion's top (Fog City's hip height).
        hip = ((lo[0] + hi[0]) * 0.5, extras["hipY"], hi[2] - (hi[2] - lo[2]) * 0.55)
        base = node(name, mesh=add_mesh(name, hip))
        roots.append(node(f"Seat_{s}", translation=hip, extras={"occupant": "driver" if s == "FL" else "passenger"}, children=[base]))
    if "SteeringWheel_Rim" in meshes:
        piv = pivots["steering_wheel"]
        rim = node("SteeringWheel_Rim", mesh=add_mesh("SteeringWheel_Rim", piv))
        roots.append(node("SteeringWheel", translation=piv, children=[rim]))
    root_extras = {k: v for k, v in extras.items() if k != "hipY"}
    gl["scenes"][0]["nodes"] = roots
    gl["scenes"][0]["extras"] = root_extras
    while len(blob) % 4:
        blob.append(0)
    gl["buffers"].append({"byteLength": len(blob)})
    js = json.dumps(gl, sort_keys=True, separators=(",", ":")).encode()
    while len(js) % 4:
        js += b" "
    total = 12 + 8 + len(js) + 8 + len(blob)
    data = struct.pack("<III", 0x46546C67, 2, total) + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(blob), 0x004E4942) + bytes(blob)
    with open(path, "wb") as f:
        f.write(data)
    return hashlib.sha256(data).hexdigest(), len(data)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--source", required=True, help="Fog City's waterfront/assets/cab/cab-cross-open.glb")
    ap.add_argument("--source-commit", default="", help="the Fog City commit the source file is from (recorded)")
    ap.add_argument("--decoded", default="", help="a folder of <image-name>.bmp already decoded from the source's maps")
    args = ap.parse_args()
    j, blob, src_sha = read_glb(args.source)
    for n in j["nodes"]:
        assert all(abs(s - 1.0) < 1e-6 for s in n.get("scale", [1, 1, 1])), "scaled nodes are not handled"
    images = decode_images(j, blob, args.decoded or None)
    src_by_fleet = {}
    for m in j["materials"]:
        src_by_fleet.setdefault(RENAME[m["name"]], m)
    os.makedirs(OUT_DIR, exist_ok=True)
    mean_cache = {}
    lods = []
    livery_colour = None
    for lod in range(3):
        meshes, pivots, seat_bounds, sums = build_lod(j, blob, images, lod, None, mean_cache)
        if livery_colour is None:
            livery_colour = {k: tuple(s[i] / s[3] for i in range(3)) for k, s in sums.items() if s[3] > 0}
            # The generator's own paint and screenprint colours win over the atlas means (the atlas has shading baked in).
            for k, hexc in GENERATOR_COLOURS.items():
                livery_colour[k] = tuple(srgb_to_linear(int(hexc[i : i + 2], 16)) for i in (1, 3, 5))
        names = {m for me in meshes.values() for m in me.prims}
        materials = {n: material_json(n, src_by_fleet, livery_colour, mean_cache) for n in names}
        extras = {"fleetBody": BODY_ID, "frame": "lhd-v1", "source": "Fog City waterfront/assets/cab/cab-cross-open.glb", "sourceSha256": src_sha, "license": "MIT", "hipY": 0.4832390258711265}
        path = os.path.join(OUT_DIR, f"{BODY_ID}-lod{lod}.glb")
        sha, size = write_glb(path, meshes, pivots, seat_bounds, materials, extras)
        tris = sum(me.triangles() for me in meshes.values())
        lods.append({"file": os.path.basename(path), "url": f"/assets/vehicles/fog-taxi/{BODY_ID}-lod{lod}.glb", "sha256": sha, "bytes": size, "triangles": tris})
        print(f"lod{lod}: {tris} triangles, {size} bytes, {sha[:12]}")
    paint = livery_colour["paint"]
    to_srgb = lambda c: round(255 * (12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055))
    paint_hex = "#%02x%02x%02x" % tuple(to_srgb(c) for c in paint)
    with open(os.path.join(HERE, "build_fog_taxi.py"), "rb") as f:
        gen_sha = hashlib.sha256(f.read()).hexdigest()
    catalogue = {
        "generated_by": "scripts/assets/fog-taxi/build_fog_taxi.py",
        "body": BODY_ID,
        "paint_hex": paint_hex,
        "length_m": round(body_length(os.path.join(OUT_DIR, f"{BODY_ID}-lod0.glb")), 2),
        "wheel_radius_m": 0.34,
        "lods": [{"url": l["url"], "sha256": l["sha256"], "bytes": l["bytes"]} for l in lods],
    }
    with open(CATALOGUE, "w") as f:
        json.dump(catalogue, f, indent=1)
        f.write("\n")
    provenance = {
        "schemaVersion": 1,
        "asset": "fog-taxi",
        "name": "The Fog City taxi (yellow electric crossover convertible), as an eo-agents fleet body",
        "licence": "MIT (Copyright 2026 Fog City contributors), the licence of the source model",
        "licenceText": "public/assets/vehicles/fog-taxi/LICENSE.txt",
        "thirdPartyContent": False,
        "copyrightOwner": "Fog City contributors",
        "source": {"repository": "Fog City (the owner's browser game)", "path": "waterfront/assets/cab/cab-cross-open.glb", "commit": args.source_commit, "sha256": src_sha, "builtBy": "Blender Python, waterfront/assets/cab/generate_crossover.py in that repository (no text- or image-to-3D generator)"},
        "generator": "scripts/assets/fog-taxi/build_fog_taxi.py",
        "generatorSha256": gen_sha,
        "frame": "lhd-v1, as the fleet: glTF +Y up, +X left, +Z toward the nose, metres, the ground at y = 0",
        "consumer": "native/eo-agents/data/fog-taxi.json (eo-agents `Library::install_fog_taxi`, eo-app --taxi); every GLB is SHA-256 checked at load",
        "paintHex": paint_hex,
        "livery": {k: "#%02x%02x%02x" % tuple(to_srgb(c) for c in v) for k, v in sorted(livery_colour.items())},
        "outputs": lods,
    }
    with open(os.path.join(OUT_DIR, "fog-taxi.provenance.json"), "w") as f:
        json.dump(provenance, f, indent=1)
        f.write("\n")
    print("paint", paint_hex)


if __name__ == "__main__":
    sys.exit(main())
