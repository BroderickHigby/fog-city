"""Build the bull-kelp forest's plant templates (`public/assets/ocean/kelp-forest.glb`).

blender -b --python-exit-code 1 --python scripts/blender-ocean/build_kelp_forest.py

Bull kelp (Nereocystis luetkeana) as it grows on the exposed rocky coast at
Mile Rocks and Lands End: a branched holdfast on rock, one long whip-like
stipe that widens upward into a single gas float (pneumatocyst), and a bunch
of long strap blades from the top of the float. Three levels of detail, each
a parametric template the habitat shader bends per plant (eo-render
`ocean_life/kelp_forest.wgsl`): nothing here is placed or posed.

Vertex layout (the habitat loader's POSITION, NORMAL and COLOR_0, plus two
texture-coordinate sets that carry the part each vertex belongs to):

  TEXCOORD_0 = (role, s), TEXCOORD_1 = (id, param)
  role 0  holdfast: POSITION in metres about the root, rigid.
  role 1  stipe:    POSITION.xz the ring offset (metres, radius r(s)), s the
                    share of the stipe's length from the holdfast.
  role 2  float:    POSITION in metres in the float's frame (y along the stipe).
  role 3  blade:    s the share of the blade's length from its attachment,
                    id the blade's number, param -1/+1 its edge;
                    POSITION = (length factor, fan azimuth (rad), half width (m)).

Sizes (the shader scales them per plant within the cited ranges):
- Holdfast: up to about 40 cm across (UNH PhycoKey, Nereocystis, after Abbott
  and Hollenberg 1976, Marine Algae of California): a mound 20 cm across with
  haptera to about 34 cm. INFERRED haptera count and shape.
- Stipe: thin and solid at the base, hollow and wider toward the float.
  INFERRED radii: 6 mm at the holdfast, 2.5 cm under the float.
- Float: largest bulb circumference recorded about 45 cm (Frye 1906, "The size
  of kelps on the Pacific coast of North America", Botanical Gazette), so at
  most about 14 cm across; 10 cm here (INFERRED, a mid-size float).
- Blades: 30 to 60 from the top of the stipe, each up to 4 m long (UNH
  PhycoKey, after Abbott and Hollenberg 1976): 48 in the near template, from
  four branches; strap-like and flat, as on wave-exposed coasts (Koehl and
  Alberte 1988, Marine Biology 99, 435-444); width up to 10 cm here (INFERRED,
  under the 15 cm often quoted).
- Pigment: brown algae reflect little blue (fucoxanthin) and more green to
  red light; linear albedo about 0.15-0.27, olive-brown to golden (INFERRED).
"""
import hashlib
import json
import math
import struct
from pathlib import Path

import bpy

root = Path(__file__).resolve().parents[2]
out = root / "public/assets/ocean"
out.mkdir(parents=True, exist_ok=True)
gltf = dict(asset=dict(version="2.0", generator="Earth Online kelp forest build"),
            scenes=[dict(nodes=[])], scene=0, nodes=[], meshes=[], bufferViews=[], accessors=[])
blob = bytearray()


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
        acc.update(min=list(map(min, zip(*values))), max=list(map(max, zip(*values))))
    if normalized:
        acc["normalized"] = True
    gltf["accessors"].append(acc)
    return len(gltf["accessors"]) - 1


def blender_normals(coords, faces):
    """Smooth vertex normals of a rigid part, computed by Blender (Y-up in, Y-up out)."""
    mesh = bpy.data.meshes.new("kelp part")
    mesh.from_pydata([(x, -z, y) for x, y, z in coords], [], faces)
    mesh.update()
    normals = [(v.normal.x, v.normal.z, -v.normal.y) for v in mesh.vertices]
    bpy.data.meshes.remove(mesh)
    return normals


class Part:
    def __init__(self):
        self.pos, self.nrm, self.rgba, self.uv0, self.uv1, self.tris = [], [], [], [], [], []

    def add(self, pos, nrm, rgb, role, s, ident, param):
        self.pos.append(tuple(pos))
        self.nrm.append(tuple(nrm))
        self.rgba.append(tuple(max(0, min(255, round(255 * c))) for c in rgb) + (0,))
        self.uv0.append((float(role), float(s)))
        self.uv1.append((float(ident), float(param)))
        return len(self.pos) - 1

    def quad(self, a, b, c, d):
        self.tris += [(a, b, c), (a, c, d)]


def lerp(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def holdfast(part, haptera, sides, rings):
    """A knobbly mound of haptera at the stipe's foot, root-like flanges
    spreading from its lower flank and down to grip the rock."""
    first = len(part.pos)
    coords, faces = [], []
    golden = 2.39996
    for h in range(haptera):
        az = h * golden
        tier = h % 2
        reach = 0.12 + 0.05 * ((h * 7) % 5) / 4                     # 12-17 cm from the centre
        top = 0.055 - 0.02 * tier                                    # leaves the mound 3.5-5.5 cm up
        r0, r1 = 0.018 - 0.003 * tier, 0.009
        d = (math.cos(az), math.sin(az))
        start = len(coords)
        for j in range(rings):
            t = j / (rings - 1)
            out_r = 0.05 + (reach - 0.05) * math.sin(0.5 * math.pi * t) ** 0.9
            y = top * (1 - t) ** 1.4 - 0.02 * t                     # sinks into the substrate at the tip
            wob = 0.01 * math.sin(3.1 * t + h)
            c = (d[0] * out_r - d[1] * wob, y, d[1] * out_r + d[0] * wob)
            tx, ty, tz = d[0], -1.4 * top * (1 - t) ** 0.4 - 0.02, d[1]
            n1 = (-d[1], 0.0, d[0])
            tl = math.sqrt(tx * tx + ty * ty + tz * tz)
            tx, ty, tz = tx / tl, ty / tl, tz / tl
            n2 = (n1[1] * tz - n1[2] * ty, n1[2] * tx - n1[0] * tz, n1[0] * ty - n1[1] * tx)
            r = r0 + (r1 - r0) * t
            for k in range(sides):
                a = 2 * math.pi * k / sides
                coords.append(tuple(c[i] + r * (math.cos(a) * n1[i] + math.sin(a) * n2[i]) for i in range(3)))
            if j:
                for k in range(sides):
                    a0 = start + (j - 1) * sides + k
                    b0 = start + (j - 1) * sides + (k + 1) % sides
                    faces.append((a0, b0, b0 + sides, a0 + sides))
    # The mound: a low dome of packed haptera (knobbed), narrowing into the stipe.
    start = len(coords)
    around = 10
    profile = [(-0.02, 0.095), (0.015, 0.09), (0.045, 0.075), (0.075, 0.052), (0.1, 0.03), (0.125, 0.012)]
    for j, (y, r) in enumerate(profile):
        for k in range(around):
            a = 2 * math.pi * k / around
            knob = 1 + 0.16 * math.sin(5 * a + 7 * y + 1.3) * math.sin(3 * a - 11 * y) * (1 - j / len(profile))
            coords.append((r * knob * math.cos(a), y, r * knob * math.sin(a)))
        if j:
            for k in range(around):
                a0 = start + (j - 1) * around + k
                b0 = start + (j - 1) * around + (k + 1) % around
                faces.append((a0, b0, b0 + around, a0 + around))
    normals = blender_normals(coords, faces)
    for p, n in zip(coords, normals):
        shade = 0.85 + 0.3 * (0.5 + 0.5 * math.sin(41 * p[0] + 37 * p[2]))
        part.add(p, n, (0.17 * shade, 0.13 * shade, 0.075 * shade), 0, 0, 0, 0)
    for f in faces:
        a, b, c, d = (first + i for i in f)
        part.tris += [(a, c, b), (a, d, c)]


def stipe(part, sides, rings):
    """Rings along the stipe; the shader lays its centreline per plant."""
    first = len(part.pos)
    for j in range(rings):
        u = j / (rings - 1)
        s = 1 - (1 - u) ** 1.45                                      # rings closer toward the float
        r = 0.006 + 0.011 * s ** 2.4 + 0.009 * max(0.0, (s - 0.9) / 0.1) ** 2
        rgb = lerp((0.15, 0.11, 0.05), (0.25, 0.18, 0.075), s ** 1.3)
        for k in range(sides):
            a = 2 * math.pi * k / sides
            part.add((r * math.cos(a), 0, r * math.sin(a)), (math.cos(a), 0, math.sin(a)), rgb, 1, s, 0, 0)
        if j:
            for k in range(sides):
                a0 = first + (j - 1) * sides + k
                b0 = first + (j - 1) * sides + (k + 1) % sides
                part.quad(a0, a0 + sides, b0 + sides, b0)


FLOAT_PROFILE = [(0.0, 0.026), (0.05, 0.03), (0.10, 0.04), (0.14, 0.049), (0.175, 0.05),
                 (0.205, 0.043), (0.225, 0.03), (0.236, 0.014), (0.24, 0.0)]


def pneumatocyst(part, sides, keep):
    """The float: the stipe's end swelling into a bulb (frame: y along the stipe)."""
    profile = [FLOAT_PROFILE[i] for i in keep]
    first = len(part.pos)
    coords, faces = [], []
    for j, (y, r) in enumerate(profile):
        for k in range(sides):
            a = 2 * math.pi * k / sides
            coords.append((max(r, 1e-4) * math.cos(a), y, max(r, 1e-4) * math.sin(a)))
        if j:
            for k in range(sides):
                a0 = (j - 1) * sides + k
                b0 = (j - 1) * sides + (k + 1) % sides
                faces.append((a0, a0 + sides, b0 + sides, b0))
    normals = blender_normals(coords, faces)
    for p, n in zip(coords, normals):
        t = p[1] / 0.24
        part.add(p, n, lerp((0.24, 0.175, 0.075), (0.2, 0.145, 0.06), t), 2, t, 0, 0)
    for f in faces:
        a, b, c, d = (first + i for i in f)
        part.quad(a, b, c, d)


def blades(part, count, rows, width_gain):
    """Strap blades from four branches on the float, as a fan the shader bends."""
    for b in range(count):
        branch = b % 4
        k = b // 4
        per = max(1, count // 4)
        azimuth = branch * math.pi / 2 + 0.9 * ((k + 0.5) / per - 0.5) + 0.21 * math.sin(7.3 * b)
        length = 0.42 + 0.58 * (0.5 + 0.5 * math.sin(2.7 * b + 1.3)) ** 0.7   # 0.42-1 of the plant's longest
        first = len(part.pos)
        for i in range(rows):
            a = i / (rows - 1)
            w = 0.05 * width_gain * min(1.0, (a + 0.04) / 0.16) ** 0.8 * (1 - 0.3 * a)
            if a > 0.86:
                w *= math.sqrt(max(0.0, 1 - ((a - 0.86) / 0.14) ** 2)) * 0.9 + 0.1
            rgb = lerp((0.13, 0.1, 0.045), (0.2, 0.15, 0.065), min(1.0, a / 0.35))
            if a > 0.7:
                rgb = lerp(rgb, (0.24, 0.19, 0.1), (a - 0.7) / 0.3)    # eroded, paler tips
            for edge in (-1, 1):
                part.add((length, azimuth, w), (0, 1, 0), rgb, 3, a, b, edge)
            if i:
                p = first + (i - 1) * 2
                part.quad(p, p + 1, p + 3, p + 2)


def write(name, part):
    pos = accessor(part.pos, 5126, "VEC3", "3f", 34962, bounds=True)
    nrm = accessor(part.nrm, 5126, "VEC3", "3f", 34962)
    col = accessor(part.rgba, 5121, "VEC4", "4B", 34962, normalized=True)
    uv0 = accessor(part.uv0, 5126, "VEC2", "2f", 34962)
    uv1 = accessor(part.uv1, 5126, "VEC2", "2f", 34962)
    assert len(part.pos) < 65536
    idx = accessor([(i,) for t in part.tris for i in t], 5123, "SCALAR", "H", 34963)
    gltf["meshes"].append(dict(name=name, primitives=[dict(
        attributes=dict(POSITION=pos, NORMAL=nrm, COLOR_0=col, TEXCOORD_0=uv0, TEXCOORD_1=uv1), indices=idx, mode=4)]))
    gltf["scenes"][0]["nodes"].append(len(gltf["nodes"]))
    gltf["nodes"].append(dict(mesh=len(gltf["meshes"]) - 1, name=name))
    print(name, len(part.pos), "vertices", len(part.tris), "triangles")


# Near: every part. Mid: no holdfast, fewer and wider blades (the canopy's
# blade area kept). Far: a three-sided stipe, a small float and eight blades.
near = Part()
holdfast(near, 14, 5, 5)
stipe(near, 6, 30)
pneumatocyst(near, 8, range(len(FLOAT_PROFILE)))
blades(near, 48, 16, 1.0)
write("nereo-near", near)

mid = Part()
stipe(mid, 4, 12)
pneumatocyst(mid, 6, [0, 2, 4, 6, 8])
blades(mid, 24, 8, 1.25)
write("nereo-mid", mid)

far = Part()
stipe(far, 3, 7)
pneumatocyst(far, 4, [0, 4, 8])
blades(far, 8, 4, 2.5)
write("nereo-far", far)

while len(blob) % 4:
    blob.append(0)
gltf["buffers"] = [dict(byteLength=len(blob))]
header = json.dumps(gltf, separators=(",", ":"), allow_nan=False).encode()
header += b" " * (-len(header) % 4)
glb = (struct.pack("<4sII", b"glTF", 2, 28 + len(blob) + len(header))
       + struct.pack("<I4s", len(header), b"JSON") + header + struct.pack("<I4s", len(blob), b"BIN\0") + blob)
asset = out / "kelp-forest.glb"
asset.write_bytes(glb)
(out / "kelp-forest.provenance.json").write_text(json.dumps(dict(
    url="/assets/ocean/kelp-forest.glb", bytes=len(glb), sha256=hashlib.sha256(glb).hexdigest(),
    author="Earth Online contributors", license="Project license (LICENSE)",
    builder="scripts/blender-ocean/build_kelp_forest.py", blender=bpy.app.version_string,
    source="Procedural geometry written by the builder; no input file, no third-party geometry or texture.",
    description="Bull kelp (Nereocystis luetkeana) plant templates in three levels of detail: holdfast, stipe, "
                "pneumatocyst and strap blades, bent per plant by the habitat shader.",
    references=[
        "UNH PhycoKey, Nereocystis (after Abbott and Hollenberg 1976, Marine Algae of California): 30-60 blades, each up to 4 m; holdfast up to 40 cm",
        "Frye 1906, The size of kelps on the Pacific coast of North America, Botanical Gazette: float circumference to about 45 cm",
        "Koehl and Alberte 1988, Marine Biology 99:435-444: flat strap blades on wave-exposed coasts",
    ],
), indent=2) + "\n")
