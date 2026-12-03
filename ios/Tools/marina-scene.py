"""Bake the Marina corridor from Fog City's road graph, terrain, trees and facade meshes."""

import bpy, json, math, random, subprocess, sys
from collections import defaultdict
from pathlib import Path
from mathutils import Vector

root = Path(__file__).resolve().parents[2]
assets = root / "ios/FogCity/Assets"
scratch = Path(sys.argv[-1])
homes = json.loads(scratch.read_text())
tiles = root / "public/tiles/sf"
OX, OZ = -4430.0, -1115.0
layers = defaultdict(lambda: [[], []])
tiles_by_index = {}
buildings = {}
for ix in range(-11, -6):
    for iz in range(-4, 0):
        source = tiles / f"t{ix}_{iz}.collider.json"
        if source.exists():
            tile = json.loads(source.read_text())
            tiles_by_index[ix, iz] = tile["ground"]
            for b in tile["buildings"]:
                buildings[b["id"]] = b


def height(x, z):
    g = tiles_by_index.get((math.floor(x / 500), math.floor(z / 500)))
    if not g:
        return 0.0
    sx = (x - g["x0"]) / 10
    sz = (z - g["z0"]) / 10
    ix = min(49, max(0, int(sx)))
    iz = min(49, max(0, int(sz)))
    fx = sx - ix
    fz = sz - iz
    a = g["heights"]
    p = iz * 51 + ix
    return (1 - fz) * (a[p] * (1 - fx) + a[p + 1] * fx) + fz * (
        a[p + 51] * (1 - fx) + a[p + 52] * fx
    )


def surface(x, z, lift=0):
    return (x, height(x, z) + lift, z)


def triangle(name, a, b, c):
    vs, faces = layers[name]
    idx = len(vs)
    vs.extend([a, b, c])
    faces.append((idx, idx + 1, idx + 2))


def quad(name, a, b, c, d):
    triangle(name, a, b, c)
    triangle(name, a, c, d)


def strip(name, a, b, width, lift, offset=0):
    dx = b[0] - a[0]
    dz = b[1] - a[1]
    d = math.hypot(dx, dz)
    if d < 0.1:
        return
    nx = -dz / d
    nz = dx / d
    corners = [
        surface(p[0] + nx * t, p[1] + nz * t, lift)
        for p, t in [
            (a, offset + width / 2),
            (b, offset + width / 2),
            (b, offset - width / 2),
            (a, offset - width / 2),
        ]
    ]
    quad(name, *corners)


def cone(name, x, y, z, r1, r2, ht, sides=8):
    for i in range(sides):
        a = math.tau * i / sides
        b = math.tau * (i + 1) / sides
        quad(
            name,
            (x + r1 * math.cos(a), y, z + r1 * math.sin(a)),
            (x + r2 * math.cos(a), y + ht, z + r2 * math.sin(a)),
            (x + r2 * math.cos(b), y + ht, z + r2 * math.sin(b)),
            (x + r1 * math.cos(b), y, z + r1 * math.sin(b)),
        )


bpy.ops.wm.read_factory_settings(use_empty=True)
# City DEM contains water cells. Water is a separate bay mesh beneath the dry shore.
for ix in range(-5000, -3520, 10):
    for iz in range(-1480, -800, 10):
        g = tiles_by_index.get((math.floor(ix / 500), math.floor(iz / 500)))
        if not g:
            continue
        gx = round((ix - g["x0"]) / 10)
        gz = round((iz - g["z0"]) / 10)
        if g["water"][gz * 51 + gx]:
            continue
        color = "lawn" if iz < -1080 - (ix + 4450) * 0.135 else "land"
        quad(
            color,
            surface(ix, iz),
            surface(ix, iz + 10),
            surface(ix + 10, iz + 10),
            surface(ix + 10, iz),
        )
quad(
    "water",
    (-16000, -0.4, -12000),
    (-16000, -0.4, -700),
    (-2500, -0.4, -700),
    (-2500, -0.4, -12000),
)

edges = json.loads((tiles / "roads.json").read_text())["edges"]
seen = set()
center = {}
for edge in edges:
    line = edge["points"]
    key = tuple(sorted([tuple(line[0]), tuple(line[-1])]))
    if key in seen:
        continue
    seen.add(key)
    for a, b in zip(line, line[1:]):
        if not all(-5000 < p[0] < -3580 and -1490 < p[1] < -800 for p in (a, b)):
            continue
        road = edge["name"] == "Marina Blvd"
        width = edge["widthM"]
        width = 16.6 if road else width
        dx = b[0] - a[0]
        dz = b[1] - a[1]
        length = math.hypot(dx, dz)
        if length < 1:
            continue
        strip("pavement", a, b, width + 4.6, 0.17)
        strip("asphalt", a, b, width, 0.21)
        if road:
            for p in [a, b]:
                center[p[0]] = [
                    round(p[0] - OX, 2),
                    round(p[1] - OZ, 2),
                    round(height(*p) + 0.21, 3),
                ]
            for offset in [-0.13, 0.13]:
                strip("gold", a, b, 0.12, 0.245, offset)
            for i in range(3, int(length - 3), 13):
                start = (a[0] + dx * i / length, a[1] + dz * i / length)
                end = (
                    a[0] + dx * min(i + 3.2, length) / length,
                    a[1] + dz * min(i + 3.2, length) / length,
                )
                for offset in [-4.0, 4.0]:
                    strip("stripe", start, end, 0.115, 0.246, offset)
# Shared hand-built house mesh colors are quantized only for batching native materials.
home_ids = set(homes["lots"])
palette = {}
for group in homes["groups"]:
    v = group["positions"]
    colors = group["colors"]
    glass = group["material"] == "glass"
    for i in range(0, len(v), 9):
        # Keep channel bins closer in dark trim and glass, where our eye sees finer steps.
        rgb = tuple(
            round(min(1, max(0, c)) ** 0.5 * 13) / 13 for c in colors[i : i + 3]
        )
        key = (
            ("window" if glass else "house")
            + "_"
            + "_".join(str(round(c * 13)) for c in rgb)
        )
        palette[key] = tuple(c * c for c in rgb)
        triangle(
            key, tuple(v[i : i + 3]), tuple(v[i + 3 : i + 6]), tuple(v[i + 6 : i + 9])
        )
for order, (bid, b) in enumerate(buildings.items()):
    ring = b["footprint"]
    if bid in home_ids or not all(
        -4880 < x < -3820 and -1245 < z < -815 for x, z in ring
    ):
        continue
    y = b["baseY"]
    top = b["topY"]
    shade = "block" + str(order % 4)
    for a, c in zip(ring, ring[1:] + ring[:1]):
        quad(
            shade,
            (a[0], y, a[1]),
            (a[0], top, a[1]),
            (c[0], top, c[1]),
            (c[0], y, c[1]),
        )
    if len(ring) > 2:
        from mathutils.geometry import tessellate_polygon

        verts = [Vector((p[0], -p[1], top)) for p in ring]
        for indices in tessellate_polygon([verts]):
            triangle("roof", *[(ring[i][0], top, ring[i][1]) for i in indices])
# Real street-tree positions and heights, with compact native crowns.
tree_records = json.loads((tiles / "street-trees.json").read_text())["trees"]
for ident, x, z, kind, h in tree_records:
    if not (-4810 < x < -3900 and -1260 < z < -905):
        continue
    base = height(x, z)
    h = max(3, min(15, h))
    cone("trunk", x, base, z, 0.18, 0.1, h * 0.72, 7)
    rng = random.Random(ident)
    for k in range(3):
        rad = h * (0.20 if kind == 1 else 0.25) * (1 - 0.1 * k)
        cx = x + rng.uniform(-0.5, 0.5)
        cz = z + rng.uniform(-0.5, 0.5)
        cone(
            "foliage" + str(k),
            cx,
            base + h * (0.47 + 0.13 * k),
            cz,
            rad * 0.55,
            rad,
            h * 0.14,
        )
        cone(
            "foliage" + str(k), cx, base + h * (0.61 + 0.13 * k), cz, rad, 0.1, h * 0.17
        )
# The surveyed Marin Headlands silhouette is shared with the waterfront horizon.
landform = homes["headlands"]
points = landform["positions"]
layers["headlands"] = [
    [tuple(points[i : i + 3]) for i in range(0, len(points), 3)],
    [
        tuple(landform["indices"][i : i + 3])
        for i in range(0, len(landform["indices"]), 3)
    ],
]
materials = {
    "headlands": (0.23, 0.32, 0.34),
    "water": (0.095, 0.27, 0.34),
    "lawn": (0.19, 0.31, 0.12),
    "land": (0.32, 0.32, 0.27),
    "pavement": (0.55, 0.51, 0.43),
    "asphalt": (0.10, 0.107, 0.115),
    "gold": (0.88, 0.52, 0.08),
    "stripe": (0.82, 0.80, 0.72),
    "roof": (0.31, 0.28, 0.25),
    "trunk": (0.16, 0.10, 0.06),
    "foliage0": (0.08, 0.16, 0.07),
    "foliage1": (0.12, 0.21, 0.08),
    "foliage2": (0.16, 0.25, 0.10),
    "block0": (0.63, 0.57, 0.48),
    "block1": (0.54, 0.55, 0.50),
    "block2": (0.61, 0.49, 0.41),
    "block3": (0.65, 0.63, 0.55),
    **palette,
}
for name, (vertices, faces) in layers.items():
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(x - OX, -(z - OZ), y) for x, y, z in vertices], [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*materials[name], 1)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*materials[name], 1)
    shader.inputs["Roughness"].default_value = (
        0.33 if name.startswith("window") or name == "water" else 0.83
    )
    if name in ["asphalt", "pavement"]:
        src = root / (
            "public/textures/surfaces/"
            + ("asphalt" if name == "asphalt" else "concrete")
            + "_albedo.webp"
        )
        png = scratch.parent / (name + ".png")
        subprocess.run(
            ["sips", "-s", "format", "png", str(src), "--out", str(png)],
            check=True,
            stdout=subprocess.DEVNULL,
        )
        uv = mesh.uv_layers.new(name="uv")
        size = 5 if name == "asphalt" else 3
        for loop in mesh.loops:
            pos = mesh.vertices[loop.vertex_index].co
            uv.data[loop.index].uv = (pos.x / size, pos.y / size)
        tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(str(png))
        mat.node_tree.links.new(tex.outputs["Color"], shader.inputs["Base Color"])
    mesh.materials.append(mat)
bpy.ops.wm.usd_export(
    filepath=str(assets / "Marina.usdz"),
    convert_orientation=True,
    export_animation=False,
)
route = [center[k] for k in sorted(center) if -4755 < k < -3840]
bridge = next(
    e
    for e in json.loads((root / "content/landmarks.json").read_text())["landmarks"]
    if e["id"] == "golden-gate-bridge"
)
(assets / "Route.json").write_text(
    json.dumps(
        {
            "name": "Marina Boulevard",
            "centerline": route,
            "width": 16.6,
            "bridge": [
                (bridge["lon"] + 122.3937) * 88075.7734 - OX,
                0,
                -(bridge["lat"] - 37.7955) * 110992.5853 - OZ,
                bridge["headingDeg"],
            ],
            "homes": len(home_ids),
            "attribution": "City and County of San Francisco, DataSF street centerlines and building footprints; Fog City Marina houses and Golden Gate Bridge.",
        },
        indent=2,
    )
    + "\n"
)
