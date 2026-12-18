"""San Francisco Ferry Building (A. Page Brown, 1898) -> public/models/ferry-building.glb

Sized and oriented from the SF building footprint (data/ferry-building-footprint.json,
sf16_bldgid 201006.0000058; see lib/ferry_frame.py). The horizontal origin is the clock tower's
centre. Model y=0 is the lowest surveyed paving; fcPlacementDatumM is the tower-site grade; the front (the Embarcadero / Market Street facade) faces glTF -Z.

Nodes:
  ferry_building            root
    building                wings, central pavilion, roof (one mesh, several materials)
    tower                   Giralda-style clock tower: shaft, clock stage with four dials,
                            belfry arcade, upper stage, lantern, cupola, flagpole
    tower_outline_lights    emissive strips along the tower's edges (light_tower_outline)
    clock_hour_N/E/S/W      hands; origin at the dial centre, local +Z = the dial's outward
    clock_minute_N/E/S/W    normal, at rest pointing at 12 (extras clockHand, clockAxis)
N/E/S/W are MODEL-frame directions, not compass points: N is the front dial (glTF -Z), E is
+X (the model's right), S is the back (+Z), W is -X. Placed at the landmark heading (233.8),
the N dial faces south-west up Market St. Each hand's extras say so: clockFaceFrame "model",
clockFaceNormal (model frame), clockFaceBearingDeg and clockFaceCompass (the world direction
the dial faces once placed, e.g. N -> 233.8 "SW").

Budget: 100k triangles.
"""

import math
import struct
import tempfile
import zlib

import numpy as np
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "lib"))

import bpy  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import fc  # noqa: E402
import ferry_frame  # noqa: E402
import ferry_south_market as market  # noqa: E402
import ferry_north_arcade as north_arcade  # noqa: E402
import ferry_north_market as north_market  # noqa: E402
import ferry_north_passage as north_passage  # noqa: E402
import ferry_south_return as south_return  # noqa: E402
import ferry_west_portico as west  # noqa: E402
from ferry_finish_palette import batch_flat_finishes  # noqa: E402
from colmap_surface import add_panel  # noqa: E402

BUDGET = 125_000
F = ferry_frame.frame()

# ------------------------------------------------------------------ plan (Blender frame)
# x right (north-west end), y forward (toward Market Street), z up; tower centre = origin.
X_END = round((F["u_range"][1] - F["u_range"][0]) / 2, 2)  # half length, ~101.6 m
Y_FACADE = round(F["v_facade"], 2)  # main Embarcadero facade line, ~-2.1
Y_PAV = round(F["v_pavilion"], 2)  # central pavilion front, 7.0
Y_BACK = round(F["v_back"], 2)  # bay-side facade, ~-50.8
PAV_X = round((F["pavilion_u"][1] - F["pavilion_u"][0]) / 2, 2)  # pavilion half width, ~22.5
END_PAV = 8.0  # end pavilion width

# Heights (m above ground). The lidar median roof is 15.2 m; the tower peak 71.4 m.
Z_BELT0, Z_BELT1 = 6.6, 7.2
Z_ENT = 12.6
Z_CORN = 13.2
Z_PARA = 13.7
Z_PARA_TOP = 14.75
Z_RIDGE = 17.2
PAV_CORN = 18.0
PAV_TOP = 20.6
TOWER_HALF = 5.7
CLOCK_Z = 37.0
DIAL_R = 3.35  # 22 ft dials

# ---------------------------------------------------------------------------- materials
fc.reset()
STONE = fc.material("sandstone", "#c0bcb4", 0.86)
TRIM = fc.material("sandstone_trim", "#d5d0c6", 0.8)
SHADE = fc.material("sandstone_shade", "#aaa69e", 0.9)
ROOF = fc.material("roof_slate", "#6f7471", 0.72)
ROOF_SEAM = fc.material("roof_seam", "#82877f", 0.6, 0.1)
GLASS = fc.material("glass_dark", "#354551", 0.18, 0.35)
SKY = fc.material("glass_skylight", "#8fa3b0", 0.12, 0.3)
DARK = fc.material("recess_dark", "#1d1b19", 0.95)
BRONZE = fc.material("bronze_dark", "#2a251f", 0.45, 0.6)
SASH = fc.material("painted_gray_arcade_sash", "#898a7e", .58, .16)
FAN_GLASS = fc.material("reflecting_fanlight_glass", "#313c3d", .27, .27)
LOW_GLASS = fc.material("lower_office_glass", "#384851", .24, .25)
BLIND = fc.material("rolled_cream_office_shades", "#9ea89f", .72)
PORTICO_SHADE = fc.material("sheltered_portico_interior", "#393831", .92)
POLE = fc.material("flagpole_white", "#ececec", 0.35, 0.2)
DIAL = fc.material("light_clock_face", "#f1e9d6", 0.5, emission="#fff0c8", strength=1.0)
# look-fix-4 (2026-12-02, owner: "the tower for the ferry building still looks a little bit too bright"): the tower has its
# own stone, about 12 % darker and a touch warmer than the wings, and rougher (less sky sheen on the lit faces), so it reads
# as warm off-white stone against the sky without clipped faces. The wings, the arcades and the rest of the city keep theirs.
TOWER_STONE = fc.material("tower_sandstone", "#aeaaa0", 0.93)
TOWER_TRIM = fc.material("tower_sandstone_trim", "#b8b3a8", 0.9)
TOWER_SHADE = fc.material("tower_sandstone_shade", "#9c958a", 0.94)
TOWER_BASE = (157, 150, 138)
OUTLINE = fc.material("light_tower_outline", "#f4e6c4", 0.4, emission="#ffd99a", strength=1.0)


def _png(pixels):
    """An 8-bit RGB PNG (bytes) from an (h, w, 3) uint8 array."""
    def chunk(kind, body):
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    rows = b"".join(b"\x00" + scan.tobytes() for scan in pixels)
    h, w = pixels.shape[:2]
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b""))


def _packed_image(png, filename, name, non_color=False):
    out_dir = os.environ.get("FOG_FERRY_EXPORT_DIR")
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out_dir) as directory:
        path = os.path.join(directory, filename)
        with open(path, "wb") as output:
            output.write(png)
        image = bpy.data.images.load(path)
        image.name = name
        if non_color:
            image.colorspace_settings.name = "Non-Color"
        image.pack()
    return image


def masonry_surface(material, extra=(), extra_normal=0.3, base=(172, 172, 168), tag=""):
    """Pack an original seamless ashlar texture with eight courses into the GLB, and its relief.

    ferry-bridge-look (2026-12-01): the photographs (Commons, work/ferry-bridge-look/SOURCES.md) show a pale,
    slightly cool grey stone whose joints read as fine dark lines, each block a touch lighter or darker than its
    neighbours, with soft weathering. The base tone is a little lower and cooler than before, the joints and the
    block-to-block tone stronger, and a tangent-space normal map from the same joint profile gives each course a
    shadow line in low sun. `extra` materials (the dressed trim) share both images, with a softer relief.
    """
    size = 512
    y, x = np.mgrid[:size, :size]
    row = y // 64
    bx = (x + (row % 2) * 64) % size
    block = bx // 128
    edge = np.minimum.reduce([bx % 128, 127 - bx % 128, y % 64, 63 - y % 64])
    rng = np.random.default_rng(1898)
    variation = rng.normal(0, 3.4, (8, 4))[row, block]
    grain = rng.normal(0, 1.6, (size, size)) + 1.4 * np.sin(x * math.tau / 64 + np.sin(y * math.tau / 128))
    # soft weathering: a slow wash across the tile and darker block bottoms (dust held on each bed joint)
    wash = 3.2 * np.sin(x * math.tau / size + 1.3) * np.cos(y * math.tau / size * 2 + .4)
    bed = -2.6 * np.exp(-(63 - y % 64) / 9.0)
    relief = -19 * np.exp(-edge ** 2 / 1.6) + 2.4 * np.exp(-(edge - 3) ** 2 / 2.4)
    tone = grain + variation + relief + wash + bed
    pixels = np.clip(np.array(base) + tone[:, :, None], 0, 255).astype("uint8")
    image = _packed_image(_png(pixels), f"ferry-sandstone{tag}.png", f"Ferry Building Gray - Colusa ashlar{tag}")
    # height: the joints are 6 mm deep, the block faces gently dressed; normal from its slope (tangent space,
    # +x along U, +y along V, OpenGL convention as the glTF exporter expects)
    height = -np.exp(-edge ** 2 / 3.0) + 0.024 * rng.normal(0, 1, (size, size)) + 0.04 * np.sin(x * math.tau / 32)
    gy, gx = np.gradient(height)
    k = 2.2
    n = np.stack([-gx * k, gy * k, np.ones_like(height)], axis=-1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    normal_pixels = np.clip((n * .5 + .5) * 255 + .5, 0, 255).astype("uint8")
    normal = _packed_image(_png(normal_pixels), f"ferry-sandstone-normal{tag}.png", f"Ferry Building Gray - ashlar relief{tag}", non_color=True)
    for mat, strength in ((material, .55),) + tuple((m, extra_normal) for m in extra):
        tree = mat.node_tree
        bsdf = tree.nodes.get("Principled BSDF")
        node = tree.nodes.new("ShaderNodeTexImage")
        node.image = image
        tree.links.new(node.outputs["Color"], bsdf.inputs["Base Color"])
        sample = tree.nodes.new("ShaderNodeTexImage")
        sample.image = normal
        relief_node = tree.nodes.new("ShaderNodeNormalMap")
        relief_node.inputs["Strength"].default_value = strength
        tree.links.new(sample.outputs["Color"], relief_node.inputs["Color"])
        tree.links.new(relief_node.outputs["Normal"], bsdf.inputs["Normal"])


def map_masonry(object_, stop_vertex=None):
    """World-metre UVs keep courses aligned across adjacent arched bay meshes."""
    mesh = object_.data
    uv = mesh.uv_layers[0] if mesh.uv_layers else mesh.uv_layers.new(name="UVMap")
    for face in mesh.polygons:
        if stop_vertex is not None and face.vertices[0] >= stop_vertex:
            continue
        material = mesh.materials[face.material_index]
        if material not in (STONE, TRIM, market.STONE, market.BASE, market.PAVING, north_arcade.PAVING, north_arcade.INNER, market.SOFFIT, north_market.FLOOR, north_market.SOFFIT, north_market.WALL, north_market.PLINTH):
            continue
        normal = face.normal
        for k in face.loop_indices:
            x, y, z = mesh.vertices[mesh.loops[k].vertex_index].co
            a, b = (x, y) if abs(normal.z) > .8 else (x if abs(normal.y) >= abs(normal.x) else y, z)
            tile = 2.7 if material in (market.STONE, market.BASE, north_arcade.INNER, north_market.PLINTH) else 1.8
            if material == STONE:
                uv.data[k].uv = (a / 5.4, b / 4.3)
            elif material == TRIM:
                # dressed trim: the same stone at a larger scale, so mouldings and quoins keep their tone and
                # grain but few joints (their blocks are drawn as geometry)
                uv.data[k].uv = (a / 9.0, b / 7.2)
            elif material in (market.PAVING, north_arcade.PAVING, north_market.FLOOR):
                uv.data[k].uv = (a / 2.65, b / 1.72)
            else:
                uv.data[k].uv = (a / tile, b / tile)


def rotz(a: float) -> Matrix:
    return Matrix.Rotation(a, 4, "Z")


def tr(x: float, y: float, z: float = 0.0) -> Matrix:
    return Matrix.Translation((x, y, z))


# --------------------------------------------------------------- facade building blocks
# Facade-local frame: the wall plane is y = 0, outward is +y, x runs along the wall.


def arch_pts(xc, a, zs, seg):
    return [(xc + a * math.cos(math.pi - math.pi * k / seg), zs + a * math.sin(math.pi - math.pi * k / seg)) for k in range(seg + 1)]


def arch_bay(mb, x0, x1, zb, zt, op, wall=STONE, reveal=SHADE, pane=GLASS):
    """Wall rectangle [x0,x1]x[zb,zt] pierced by one round-arched opening.

    op: dict xc, a (half width), zo (bottom), zs (spring), depth, seg, keystone, mullion.
    """
    if op.get("north_vendor"):
        north_market.arch(mb, x0, x1, zb, zt, op, upper=zb > 0)
        return
    xc, a, zo, zs, d = op["xc"], op["a"], op["zo"], op["zs"], op["depth"]
    if op.get("arcade_stone"):
        wall = reveal = market.STONE
    trim = market.STONE if op.get("arcade_stone") else TRIM
    seg = max(20, op.get("seg", 8)) if a >= 1.2 else op.get("seg", 8)
    P = arch_pts(xc, a, zs, seg)
    n = (0, 1, 0)
    if zo > zb + 1e-6:
        mb.poly_n([(x0, 0, zb), (x1, 0, zb), (x1, 0, zo), (x0, 0, zo)], wall, n)
    for left, right in ((x0, xc - a), (xc + a, x1)):
        if right <= left + 1e-6:
            continue
        bottom = zo
        if op.get("open_arcade"):
            # The splash course terminates at the arch jamb. Its narrow weathered
            # shoe wraps the jamb, giving a real, visible contact at the pavement.
            mb.box(left, -.83, zo, right, .021, .57, market.BASE, skip=("-z",))
            bottom = .57
        mb.poly_n([(left, 0, bottom), (right, 0, bottom), (right, 0, zs),
                   (left, 0, zs)], wall, n)
    if zs+a>zt and not op.get("measured_north"):
        # The original south gallery overlaps the next cornice by a few
        # centimetres. Preserve its tucked-under lip and winding at the crown.
        T=[(x0+(px-(xc-a))/(2*a)*(x1-x0),zt) for px,_ in P]
        for k in range(seg):
            mb.poly_n([(P[k][0],0,P[k][1]),(P[k+1][0],0,P[k+1][1]),
                       (T[k+1][0],0,zt),(T[k][0],0,zt)],wall,n)
    else:
        # The capitals and arch ring define the outline. The flat wall between
        # that curve and the level cornice needs one triangle per arch edge.
        # Its stone UVs are planar in world metres, independent of tessellation.
        for k, ((ax,az),(bx,bz)) in enumerate(zip(P,P[1:])):
            corner=x0 if 2*k<seg else x1
            mb.poly_n([(ax,0,az),(bx,0,bz),(corner,0,zt)],wall,n)
        crown = P[(seg+1)//2]
        mb.poly_n([(crown[0],0,crown[1]),(x0,0,zt),(x1,0,zt)],wall,n)
    if xc - a > x0 + 1e-6:
        mb.poly_n([(x0, 0, zs), (xc - a, 0, zs), (x0, 0, zt)], wall, n)
    if x1 > xc + a + 1e-6:
        mb.poly_n([(xc + a, 0, zs), (x1, 0, zs), (x1, 0, zt)], wall, n)
    # The street piers bound an open lateral passage in the south arcade.
    reveal_depth = .83 if op.get("open_arcade") else d
    mb.poly_n([(xc - a, 0, zo), (xc - a, -reveal_depth, zo), (xc - a, -reveal_depth, zs), (xc - a, 0, zs)], reveal, (1, 0, 0))
    mb.poly_n([(xc + a, 0, zo), (xc + a, -reveal_depth, zo), (xc + a, -reveal_depth, zs), (xc + a, 0, zs)], reveal, (-1, 0, 0))
    for k in range(seg):
        (ax, az), (bx, bz) = P[k], P[k + 1]
        mx, mz = (ax + bx) / 2, (az + bz) / 2
        mb.poly_n([(ax, 0, az), (bx, 0, bz), (bx, -reveal_depth, bz), (ax, -reveal_depth, az)], reveal, (xc - mx, 0, zs - mz))
    if zo > 0.05:
        mb.poly_n([(xc - a, 0, zo), (xc + a, 0, zo), (xc + a, -d, zo), (xc - a, -d, zo)], trim, (0, 0, 1))
    pts = [(xc - a, -d, zo), (xc + a, -d, zo)] + [(px, -d, pz) for px, pz in reversed(P)]
    if not op.get("open_arcade"):
        # The closed back/side window has a continuous opaque wall and arched
        # reveals on both jambs and all round its head. At the rear of that
        # aperture a rectangle presents the identical pane from every outside
        # direction. The two corners are fully masked by the stone reveal.
        if op.get("measured_north") or op.get("mullion") and d <= .5:
            pts=[(xc-a,-d,zo),(xc+a,-d,zo),(xc+a,-d,zs+a),(xc-a,-d,zs+a)]
        mb.poly_n(pts, pane, n)
    if op.get("mullion"):
        w = 0.11
        mb.box(xc - w / 2, -d, zo, xc + w / 2, -d + 0.08, zs + a, trim, skip=("-y",))
        mb.box(xc - a, -d, zs - w / 2, xc + a, -d + 0.08, zs + w / 2, trim, skip=("-y",))
    if a >= 1.2:
        # The arcades have dressed stone surrounds. Each wedge stands proud with a
        # narrow joint and an outward bevel that catches the low waterfront sun.
        count = 17 if a > 2 else 13
        band = min(.32, a * .15)
        for i in range(count):
            lo = math.pi * (i + .028) / count
            hi = math.pi * (i + .972) / count
            def point(angle, radius, depth):
                return (xc + radius * math.cos(angle), depth, zs + radius * math.sin(angle))
            face = [point(lo, a, .065), point(hi, a, .065),
                    point(hi, a + band - .035, .15), point(lo, a + band - .035, .15)]
            mb.poly_n(face, trim, n)
            if op.get("open_arcade"):
                # Closed bevels keep the wedge profiles legible inside the frame
                # without shifting the arch or changing the surveyed wall plane.
                mb.poly_n([face[0],face[1],point(hi,a,-.035),point(lo,a,-.035)],
                          trim, (0,0,-1))
                mb.poly_n([face[0],face[3],point(lo,a+band-.035,.015),point(lo,a,-.025)],
                          trim, (1,0,0))
                mb.poly_n([face[1],face[2],point(hi,a+band-.035,.015),point(hi,a,-.025)],
                          trim, (-1,0,0))
            mb.poly_n([face[2], face[3], point(lo, a + band, .012),
                       point(hi, a + band, .012)], wall, n)
        for side in (-1, 1):
            x = xc + side * (a + band / 2)
            rows = max(2, round((zs - zo) / .61))
            step = (zs - zo) / rows
            for i in range(rows):
                mb.boxc(x, .046, zo + step * (i + .5), band, .10,
                        step - .028, market.BASE if op.get("open_arcade") and i == 0 else trim,
                        skip=("-y", "-z"))
            mb.boxc(x, .09, zs - .08, band + .24, .19, .17, trim)
        if d >= 2 and not op.get("open_arcade"):
            # Bronze-framed recessed shopfront and transom behind the open arcade.
            for off in (-a * .46, 0, a * .46):
                mb.boxc(xc + off, -d + .13, (zo + zs) / 2, .075, .12, zs - zo, BRONZE)
            for h in (2.65, zs):
                mb.boxc(xc, -d + .14, h, 2 * a, .12, .085, BRONZE)
            mb.boxc(xc, -d / 2, zo + .035, 2 * a, d, .07, SHADE)
        if op.get("mullion") or (d >= 2 and not op.get("open_arcade")):
            for angle in (math.pi / 4, 3 * math.pi / 4):
                mb.push(tr(xc, -d + .15, zs) @ Matrix.Rotation(-angle, 4, "Y"))
                mb.box(0, 0, -.035, a, .065, .035, BRONZE)
                mb.pop()
    if op.get("keystone"):
        k = 0.28 if a < 1.6 else 0.4
        mb.box(xc - k, 0, zs + a - 0.15, xc + k, 0.14, zs + a + 0.55, trim, skip=("-y",))


def wall_row(mb, x0, x1, zb, zt, openings, wall=STONE, pane=GLASS):
    """A run of wall with openings; columns split half-way between neighbouring openings."""
    if not openings:
        mb.poly_n([(x0, 0, zb), (x1, 0, zb), (x1, 0, zt), (x0, 0, zt)], wall, (0, 1, 0))
        return
    ops = sorted(openings, key=lambda o: o["xc"])
    splits = [x0]
    for o1, o2 in zip(ops, ops[1:]):
        splits.append(((o1["xc"] + o1["a"]) + (o2["xc"] - o2["a"])) / 2)
    splits.append(x1)
    for i, o in enumerate(ops):
        arch_bay(mb, splits[i], splits[i + 1], zb, zt, o, wall=wall, pane=pane)


def ledge(mb, x0, x1, z0, z1, proud, mat=TRIM, ext=None):
    """A horizontal band along the wall (cornice, belt course), extended past the ends."""
    e = proud if ext is None else ext
    mb.box(x0 - e, 0, z0, x1 + e, proud, z1, mat, skip=("-y",))


def balustrade(mb, x0, x1, z0, z1, y=0.0, spacing=0.46, mat=TRIM):
    """Base rail, square balusters and top rail, standing on a ledge at height z0."""
    t = 0.32
    mb.box(x0, y - t, z0, x1, y + 0.02, z0 + 0.22, mat, skip=("-z",))
    mb.box(x0, y - t - 0.04, z1 - 0.2, x1, y + 0.06, z1, mat)
    n = max(1, int((x1 - x0) / spacing))
    step = (x1 - x0) / n
    for i in range(n):
        cx = x0 + step * (i + 0.5)
        mb.box(cx - 0.075, y - t + 0.08, z0 + 0.22, cx + 0.075, y - 0.06, z1 - 0.2, mat, skip=("-z", "+z"))


def pilaster(mb, xc, w, z0, z1, proud, mat=TRIM, cap=True):
    mb.box(xc - w / 2, 0, z0, xc + w / 2, proud, z1, mat, skip=("-y", "-z"))
    if cap:
        mb.box(xc - w / 2 - 0.12, 0, z1 - 0.28, xc + w / 2 + 0.12, proud + 0.12, z1, mat, skip=("-y",))


# ------------------------------------------------------- ferry-bridge-look: close detail (2026-12-01)
# From the Commons photographs (work/ferry-bridge-look/SOURCES.md): every cornice of the tower and the wings
# sits on a row of dentils that throws a dark comb of shadow; ball finials stand on the corners of each
# stage; the balustrades have turned balusters; the lower shaft is banded (rusticated) and its window
# panels are framed; the arches carry a moulded ring; the roof is laid in standing-seam metal.


def dentils(mb, x0, x1, z_top, height=.3, proud=.26, spacing=.42, width=.19, mat=None):
    """A row of dentil blocks hanging under a cornice, wall plane y = 0 (outward +y)."""
    mat = mat or TRIM
    n = max(1, int((x1 - x0) / spacing))
    step = (x1 - x0) / n
    for i in range(n):
        cx = x0 + step * (i + .5)
        mb.box(cx - width / 2, 0, z_top - height, cx + width / 2, proud, z_top, mat, skip=("-y", "+z"))
    # the fillet the dentils hang from
    mb.box(x0, 0, z_top - .06, x1, proud + .05, z_top, mat, skip=("-y",))


def turned_balustrade(mb, x0, x1, z0, z1, spacing=.36, mat=None):
    """Base, rail and round (turned) balusters, wall plane y = 0, the rail centred at y = -0.16."""
    mat = mat or TRIM
    y = -.16
    mb.box(x0, y - .2, z0, x1, y + .2, z0 + .2, mat, skip=("-z",))
    mb.box(x0, y - .24, z1 - .18, x1, y + .24, z1, mat)
    n = max(1, int((x1 - x0) / spacing))
    h = z1 - z0 - .38
    for i in range(n):
        cx = x0 + (x1 - x0) * (i + .5) / n
        mb.push(tr(cx, y, z0 + .2))
        mb.lathe([(.08, 0), (.12, h * .12), (.15, h * .34), (.09, h * .62), (.07, h * .82), (.1, h)], 6, mat, smooth=True)
        mb.pop()


def finial(mb, x, y, z, r=.34, mat=None):
    """A ball finial on a square plinth and a short neck (the corner balls of the tower stages)."""
    mat = mat or TRIM
    mb.box(x - r * .9, y - r * .9, z, x + r * .9, y + r * .9, z + r * .55, mat, skip=("-z",))
    mb.push(tr(x, y, z + r * .55))
    mb.lathe([(r * .55, 0), (r * .38, r * .35), (r * .5, r * .55)], 8, mat, smooth=True)
    mb.pop()
    mb.sphere((x, y, z + r * 1.1 + r), r, 10, 6, mat)


def archivolt(mb, xc, a, zs, band=.16, proud=.08, seg=8, mat=None):
    """A moulded ring round an arch head (wall plane y = 0)."""
    mat = mat or TRIM
    for k in range(seg):
        a0 = math.pi * k / seg
        a1 = math.pi * (k + 1) / seg
        p = [(xc + r * math.cos(t), y, zs + r * math.sin(t)) for (r, t, y) in
             ((a, a0, proud), (a, a1, proud), (a + band, a1, proud), (a + band, a0, proud))]
        mb.poly_n(p, mat, (0, 1, 0))
        mb.poly_n([(xc + (a + band) * math.cos(a0), 0, zs + (a + band) * math.sin(a0)),
                   (xc + (a + band) * math.cos(a1), 0, zs + (a + band) * math.sin(a1)),
                   (xc + (a + band) * math.cos(a1), proud, zs + (a + band) * math.sin(a1)),
                   (xc + (a + band) * math.cos(a0), proud, zs + (a + band) * math.sin(a0))], mat,
                  (math.cos((a0 + a1) / 2), 0, math.sin((a0 + a1) / 2)))


def tower_detail(mb):
    """Close and mid-distance relief on the clock tower (all four faces)."""
    H = TOWER_HALF
    hb = H - .3
    hu = 4.2
    z_shaft1, zb1, zu1 = 46.0, 54.6, 61.4
    for _, M in face_frames():
        mb.push(M @ tr(0, H))
        # banded (rusticated) base stage: proud courses with dark recessed joints between them
        for k in range(4):
            z0 = 18.06 + k * .585
            mb.box(-H + 1.0, 0, z0, H - 1.0, .07, z0 + .5, STONE, skip=("-y",))
        # framed window panels on the shaft: a raised architrave round the slit pair and the single window
        for (x0, x1, z0, z1) in ((-2.25, 2.25, 23.95, 28.0), (-1.2, 1.2, 28.75, 32.25)):
            for (a, b, c, d) in ((x0, x0 + .2, z0, z1), (x1 - .2, x1, z0, z1), (x0, x1, z0, z0 + .2), (x0, x1, z1 - .2, z1)):
                mb.box(a, 0, c, b, .09, d, TRIM, skip=("-y",))
        # sill course with a drip under the slits, the clock-stage band with dentils, the cornice dentils
        mb.box(-2.5, 0, 23.75, 2.5, .2, 23.95, TRIM, skip=("-y",))
        dentils(mb, -H - .25, H + .25, 41.8, height=.26, proud=.2, spacing=.38, width=.16)
        dentils(mb, -H - .3, H + .3, z_shaft1, height=.34, proud=.3)
        # moulded rings on the slit and window arches
        for xc in (-1.3, 1.3):
            archivolt(mb, xc, .38, 27.3, band=.12, proud=.06, seg=6)
        archivolt(mb, 0, .5, 31.4, band=.14, proud=.07, seg=6)
        mb.pop()
        # belfry: dentils under its cornice, rings on the five arches, impost blocks
        mb.push(M @ tr(0, hb))
        dentils(mb, -hb - .2, hb + .2, zb1, height=.3, proud=.28)
        for i in range(5):
            xc = -hb + 1.2 + i * (2 * hb - 2.4) / 4
            archivolt(mb, xc, .62, 52.5, band=.15, proud=.07, seg=6)
            for side in (-1, 1):
                mb.box(xc + side * .62 - .14, 0, 52.3, xc + side * .62 + .14, .2, 52.5, TRIM, skip=("-y",))
        mb.pop()
        # upper stage: dentils, keystone rings
        mb.push(M @ tr(0, hu))
        dentils(mb, -hu - .2, hu + .2, zu1, height=.28, proud=.24, spacing=.4)
        for dx in (-2.3, 0.0, 2.3):
            archivolt(mb, dx, .72, 59.6, band=.14, proud=.07, seg=6)
        mb.pop()
    # ball finials on the corners: the shaft balcony, the belfry terrace, the upper stage
    zt = zb1 + .9
    for sx in (1, -1):
        for sy in (1, -1):
            finial(mb, sx * (H + .12), sy * (H + .12), z_shaft1 + .95 + 1.05, r=.3)
            finial(mb, sx * (hb + .42), sy * (hb + .42), zt + 1.25, r=.36)
            finial(mb, sx * (hu + .35), sy * (hu + .35), zu1 + .7, r=.3)


def facade_detail(mb, length, front):
    """Dentils under the wing cornice; a necking band on the wing pilasters (wall plane y = 0)."""
    if front:
        dentils(mb, 0, length, Z_CORN, height=.32, proud=.6, spacing=.5, width=.22)


def wing_facade(mb, length, bays, ground="arcade", market_bays=(), north_entry=False):
    """Two-storey facade of the long wings: ground arcade or windows, upper arched windows."""
    bw = length / bays
    front = ground == "arcade"
    ground_ops, upper_ops = [], []
    for i in range(bays):
        xc = bw * (i + 0.5)
        if front:
            ground_ops.append(dict(xc=xc, a=min(2.05, bw * 0.35), zo=0.0, zs=3.68, depth=4.2, seg=8, keystone=True))
        else:
            ground_ops.append(dict(xc=xc, a=min(1.55, bw * 0.27), zo=0.9, zs=4.1, depth=0.45, seg=8, keystone=True, mullion=True))
        if front:
            upper_ops.append(dict(xc=xc, a=bw*.333, zo=7.63, zs=10.65, depth=.46, seg=20))
        else:
            upper_ops.append(dict(xc=xc, a=min(1.35, bw * 0.23), zo=8.1, zs=10.8, depth=.45, seg=8, mullion=True))
    if market_bays:
        for i in market_bays:
            ground_ops[i].update(open_arcade=True, arcade_stone=True)
            upper_ops[i]["arcade_stone"] = True
        mb.push(tr(bw * market_bays[0], 0))
        market.interior(mb, bw, len(market_bays), BRONZE)
        mb.pop()
    first = 0
    if north_entry:
        north_arcade.public_entry(mb, bw, BRONZE, LOW_GLASS)
        first = 2
        ground_ops[2].update(open_arcade=True, arcade_stone=True)
        mb.push(tr(3*bw,0))
        north_market.build(mb,bw)
        mb.pop()
        ground_ops[6]["seating"] = upper_ops[6]["seating"] = True
        mb.push(tr(6*bw,0))
        north_market.seating_bay(mb,bw)
        mb.pop()
        mb.push(tr(7*bw,0))
        north_market.paired_kiosk(mb,bw)
        mb.pop()
        mb.push(tr(9*bw,0))
        north_market.last_round_bay(mb,bw)
        mb.pop()
        for i in (7,8,9):
            ground_ops[i]["impost_course"] = True
            ground_ops[i]["seating"] = upper_ops[i]["seating"] = True
        for i in range(3,10):
            ground_ops[i]["north_vendor"] = upper_ops[i]["north_vendor"] = True
        ground_ops[2]["measured_north"] = True
        for op in upper_ops[:3]:
            op["measured_north"] = True
            op["arcade_stone"] = True
    wall_row(mb, first*bw, length, 0, Z_BELT0, ground_ops[first:])
    wall_row(mb, 0, length, Z_BELT1, Z_ENT, upper_ops, pane=FAN_GLASS if front else GLASS)
    if front:
        for i, op in enumerate(upper_ops):
            rooms = market.ROOMS_BY_BAY.get(i, ()) if market_bays else ()
            if north_entry and i < 3:
                rooms = ((1, None, 4), (None, 3, None), (0, None, 2))[i]
            if north_entry and 3 <= i < 10:
                rooms = ((None,3,1),(4,None,None),(None,2,None),(1,None,4),(None,3,None),(2,None,0),(None,1,None))[i-3]
            fanlight(mb, op["xc"], op["a"], op["zo"], op["zs"], large=False,
                     columns=3, rooms=rooms, masonry_recess=bool(north_entry))

    mb.poly_n([(0, 0, Z_BELT0), (length, 0, Z_BELT0), (length, 0, Z_BELT1), (0, 0, Z_BELT1)], STONE, (0, 1, 0))
    ledge(mb, 0, length, Z_BELT0, Z_BELT1, 0.22)
    for i in range(bays + 1):
        pilaster(mb, bw * i, 0.62, Z_BELT1, Z_ENT, 0.2,
                 mat=market.STONE if i in market_bays or (north_entry and 0 < i < 3) else TRIM)
    mb.poly_n([(0, 0, Z_ENT), (length, 0, Z_ENT), (length, 0, Z_CORN), (0, 0, Z_CORN)], STONE, (0, 1, 0))
    ledge(mb, 0, length, Z_ENT, Z_CORN, 0.32, ext=0.0)
    ledge(mb, 0, length, Z_CORN, Z_PARA, 0.78, ext=0.0)
    facade_detail(mb, length, front)
    if front:
        mb.box(0,-.36,Z_PARA,length,.14,Z_PARA_TOP-.14,STONE)
        ledge(mb,0,length,Z_PARA_TOP-.14,Z_PARA_TOP,.30,ext=0)
    else:
        balustrade(mb, 0, length, Z_PARA, Z_PARA_TOP, y=0.35)
        for i in range(bays + 1):
            mb.box(bw * i - 0.3, 0.0, Z_PARA, bw * i + 0.3, 0.55, Z_PARA_TOP + 0.15, TRIM)



def end_pavilion_face(mb, width, mirror=False):
    """The taller pavilion that terminates each wing (one big bay, quoins, solid attic)."""
    z_top = 14.7
    xc = width / 2
    wall_row(mb, 0, width, 0, Z_BELT0, [dict(xc=xc, a=2.3, zo=0.0, zs=3.9, depth=2.4, seg=10, keystone=True)])
    mb.poly_n([(0, 0, Z_BELT0), (width, 0, Z_BELT0), (width, 0, Z_BELT1), (0, 0, Z_BELT1)], STONE, (0, 1, 0))
    wall_row(mb, 0, width, Z_BELT1, z_top, [dict(xc=xc, a=1.7, zo=8.0, zs=11.4, depth=0.5, seg=10, mullion=True, keystone=True)])
    ledge(mb, 0, width, Z_BELT0, Z_BELT1, 0.28)
    for qx in (0.55, width - 0.55):
        for k in range(9):
            z0 = 0.3 + k * 1.55
            mb.box(qx - 0.6, 0, z0, qx + 0.6, 0.16, z0 + 1.2, TRIM, skip=("-y",))
    ledge(mb, 0, width, z_top, z_top + 0.6, 0.85, ext=0.0)
    mb.box(-0.1, -0.3, z_top + 0.6, width + 0.1, 0.25, 16.3, STONE)
    mb.box(xc - 2.0, -0.3, 16.3, xc + 2.0, 0.3, 17.0, TRIM)


def fanlight(mb, x, radius, sill, spring, large=True, columns=None, window_y=-.39, rooms=(), masonry_recess=False, portico=False):
    """Painted rectangular sash and star-pattern leadwork in the arched transom."""
    y = window_y
    cols = columns or (7 if large else 5)
    cell = 2 * radius / cols
    # Tall sash below the impost. On the restored west side the office shades
    # hang at slightly different heights behind the glass.
    for i in range(cols):
        left = x - radius + i * cell
        right = left + cell
        quad = [(left,y,sill),(right,y,sill),(right,y,spring),(left,y,spring)]
        lit = portico and i in ((1, 3, 4) if large else (1, 3))
        if lit:
            west.room_pane(mb, left, right, y, sill, spring, (i + round(abs(x))) % 4)
        elif rooms and rooms[i] is not None:
            u0, u1 = (rooms[i] + .015) / 5, (rooms[i] + .985) / 5
            mb.poly_n(quad, market.OFFICE, (0,1,0),
                      uv=[(u1,.012),(u0,.012),(u0,.988),(u1,.988)])
        else:
            mb.poly_n(quad, LOW_GLASS, (0,1,0))
        if large:
            drop = (.62, .84, .93, .91, .85, .57, .63)[(i + round(abs(x))) % 7]
            bottom = spring - drop * (spring - sill)
            mb.poly_n([(left,y+.01,bottom),(right,y+.01,bottom),(right,y+.01,spring),(left,y+.01,spring)], west.SHADE_LIT if lit else BLIND, (0,1,0))
    mb.boxc(x,y+.09,spring,2*radius,.15,.17,SASH,skip=("-y","-x","+x") if masonry_recess else ())
    for i in range(1,cols):
        off = -radius + i*cell
        end = spring + math.sqrt(radius**2-off**2)
        mb.boxc(x+off,y+.08,(end+sill)/2,.10,.13,end-sill,SASH,skip=("-y","-z","+z") if masonry_recess else ())
    # The preservation architects' curbside photograph shows an eight-ray star
    # in each full square. Clip both diagonals of partial cells at the arch.
    for row in range(math.ceil(radius/cell)):
        z0 = row*cell
        if row:
            width = 2*math.sqrt(radius**2-z0**2)
            mb.boxc(x,y+.075,spring+z0,width,.12,.075,SASH,skip=("-y","-x","+x") if masonry_recess else ())
        for i in range(cols):
            cx = (i+.5)*cell-radius
            cz = z0+cell/2
            for dx in (-1,1):
                # Intersect p(t)=(cx + dx*t, cz + t) with the circular head.
                linear=dx*cx+cz
                disc=linear*linear-2*(cx*cx+cz*cz-radius*radius)
                if disc<=0:
                    continue
                low=max(-cell/2,(-linear-math.sqrt(disc))/2)
                high=min(cell/2,(-linear+math.sqrt(disc))/2)
                if high<=low:
                    continue
                bx,bz=x+cx+dx*low,spring+cz+low
                ex,ez=x+cx+dx*high,spring+cz+high
                w=.021
                mb.poly_n([(bx-w,y+.10,bz+dx*w),(ex-w,y+.10,ez+dx*w),
                           (ex+w,y+.10,ez-dx*w),(bx+w,y+.10,bz-dx*w)],SASH,(0,1,0))


def portico_columns(mb, x):
    """Two Corinthian shafts above the shared square plinth at each pier."""
    mb.push(Matrix.Diagonal((1,1,1.17,1)))
    mb.boxc(x,.31,1.20,2.04,1.20,2.40,STONE,skip=("-z","+z"))
    mb.boxc(x,.32,.455,2.14,1.33,.06,west.CARVING_RECESS,skip=("-z",))
    for z,w,d,h in ((.22,2.37,1.5,.44),(2.31,2.28,1.43,.32),(2.63,2.12,1.4,.20)):
        mb.boxc(x,.36,z,w,d,h,TRIM)
    mb.pop()
    mb.push(tr(0,0,.87) @ Matrix.Diagonal((1,1,.862,1)))
    for offset in (-.47,.47):
        mb.push(tr(x+offset,.53))
        mb.lathe([(.48,2.69),(.48,2.91),(.55,2.99),(.53,3.13),(.43,3.35),
                  (.41,11.7),(.36,15.63),(.42,15.70),(.43,15.82)],16,TRIM)
        west.capital(mb, TRIM)
        mb.boxc(0,0,16.88,1.15,1.06,.23,TRIM,skip=("+z",))
        mb.pop()
    mb.boxc(x,.34,17.16,2.22,1.48,.33,TRIM,skip=("+z",))
    mb.pop()


def west_portico(mb):
    """Port of SF's 2024 measured portico and existing views, pp. 46–48:
    https://www.sfport.com/media/9504/download#page=46
    Three full-width fanlights and two low side lunettes above an open gallery.
    """
    half = PAV_X
    ends = [-half, -14.1, -4.7, 4.7, 14.1, half]
    depth = 8.68  # 28 ft 6 in from the outer piers to the return
    clear = 5.14
    mb.box(-half,-depth,.03,half,.08,.17,west.PAVING,skip=("-z",))
    mb.box(-half,-depth,clear,half,-.12,clear+.22,west.SOFFIT,skip=("+z",))
    for pier in ends[1:-1]:
        mb.boxc(pier,-depth/2,clear-.12,.34,depth-.30,.24,west.SOFFIT,skip=("+z",))
    for row in (-depth*.35,-depth*.72):
        mb.boxc(0,row,clear-.07,2*half,.19,.14,west.SOFFIT,skip=("+z",))
    for i,(start,end) in enumerate(zip(ends,ends[1:])):
        large = 0<i<4
        x=(start+end)/2
        width=end-start
        gap=width/2-(.96 if large else 1.08)
        # Glazed entrance wall set back behind the front so side-on views see
        # the covered gallery rather than a row of black windows at the curb.
        west.entrance(mb, start, end, x, gap, depth, PORTICO_SHADE, LOW_GLASS, BRONZE)
        for off in (-1,1):
            mb.box(x+off*gap if off>0 else start,-.85,.15,
                   end if off>0 else x+off*gap,0,clear+.2,STONE)
        mb.box(start,-.82,clear,end,0,clear+.42,TRIM)
        r=gap-.07
        spring,sill=(10.74,7.39) if large else (6.62,5.86)
        top=15.78 if large else 10.45
        arch_bay(mb,start,end,clear+.42,top,
                 dict(xc=x,a=r,zo=sill,zs=spring,depth=.46,seg=28),pane=FAN_GLASS)
        fanlight(mb,x,r,sill,spring,large,portico=True,masonry_recess=True)
        ledge(mb,start+.64,end-.64,sill-.29,sill+.045,.20)
        if large:
            ledge(mb,start+.72,end-.72,5.73,5.98,.30)
            ledge(mb,start+.72,end-.72,6.71,6.88,.24)
        if not large:
            # Tripartite rectangular clerestories are characteristic of the
            # narrower outside bays; their heads line up with the capitals.
            z0,z1=11.24,14.36
            mb.box(start,-.52,top,end,0,z0,STONE)
            mb.box(start,-.52,z1,end,0,15.78,STONE)
            for n in range(3):
                cx=x+(n-1)*1.55
                if n != (0 if x < 0 else 1):
                    mb.boxc(cx,-.41,(z0+z1)/2,1.15,.1,z1-z0,LOW_GLASS,skip=("+y",))
                    west.room_pane(mb,cx-.575,cx+.575,-.36,z0,z1,(n + (1 if x>0 else 0)) % 4)
                else:
                    mb.boxc(cx,-.41,(z0+z1)/2,1.15,.1,z1-z0,LOW_GLASS)
                mb.boxc(cx,-.32,(z0+z1)/2,.07,.1,z1-z0,SASH)
                mb.boxc(cx,-.32,13.38,1.15,.1,.07,SASH)
            for l,h in ((start,x-2.13),(x-.98,x-.57),(x+.57,x+.98),(x+2.13,end)):
                mb.box(l,-.43,z0,h,0,z1,STONE)
    for idx,x in enumerate(ends):
        # The terminal shafts stay within the pavilion corners.
        center=x + (.79 if idx==0 else -.79 if idx==5 else 0)
        portico_columns(mb,center)
        mb.boxc(center,.28,17.93,2.38,1.1,4.33,STONE)
        mb.boxc(center,.39,20.17,2.56,1.24,.24,TRIM)
    for bottom,top,projection in ((15.73,15.91,.48),(15.91,16.10,.67),(17.43,17.72,.44),(17.72,17.9,.62),
                                  (17.9,18.22,.8),(18.22,18.44,1.0),(20.30,20.58,.43)):
        ledge(mb,-half,half,bottom,top,projection)
    mb.box(-half,-.5,15.76,half,.10,17.46,STONE)
    mb.box(-half,-.5,18.42,half,.26,20.31,STONE)


# ------------------------------------------------------------------------------- building
def build_building():
    mb = fc.MeshBuilder()
    wing_len = X_END - PAV_X - END_PAV
    bays = 12
    # front wings (outward +Y), then end pavilions on the front facade
    # Preserve the authored window, kiosk and lighting UVs in their original
    # ten-bay coordinate system. Registration follows UV assignment in main().
    mb.push(tr(PAV_X, Y_FACADE))
    wing_facade(mb, wing_len * 10 / bays, 10, north_entry=True)
    mb.pop()
    old_north_vertices = len(mb.verts)
    new_north_start = len(mb.faces)
    mb.push(tr(0, Y_FACADE))
    north_passage.build(mb, FAN_GLASS, LOW_GLASS, SASH, TRIM, fanlight,
                        X_END, X_END - END_PAV)
    mb.pop()
    new_north_faces = range(new_north_start, len(mb.faces))
    mb.push(tr(-X_END + END_PAV, Y_FACADE))
    wing_facade(mb, wing_len, bays, market_bays=range(7, 12))
    mb.pop()
    mb.push(tr(-X_END, Y_FACADE + .4))
    end_pavilion_face(mb, END_PAV)
    mb.pop()
    # back facade (outward -Y), 34 bays of windows
    mb.push(tr(X_END, Y_BACK) @ rotz(math.pi))
    wing_facade(mb, 2 * X_END, 34, ground="windows")
    mb.pop()
    depth = Y_FACADE - Y_BACK
    side_len = depth - END_PAV
    # right end (outward +X): end pavilion return, then windows
    mb.push(tr(X_END, Y_FACADE + 0.4) @ rotz(-math.pi / 2))
    end_pavilion_face(mb, END_PAV + 0.4)
    mb.pop()
    mb.push(tr(X_END, Y_FACADE - END_PAV) @ rotz(-math.pi / 2))
    wing_facade(mb, side_len, 7, ground="windows")
    mb.pop()
    # left end (outward -X)
    mb.push(tr(-X_END, Y_BACK) @ rotz(math.pi / 2))
    wing_facade(mb, side_len, 7, ground="windows")
    mb.pop()
    mb.push(tr(-X_END, Y_FACADE - END_PAV) @ rotz(math.pi / 2))
    end_pavilion_face(mb, END_PAV + 0.4)
    mb.pop()
    # inner faces of the end pavilions where they step above the wing parapet
    for sx in (1, -1):
        x_in = sx * (X_END - END_PAV)
        mb.poly_n([(x_in, Y_FACADE, 0), (x_in, Y_FACADE + 0.4, 0), (x_in, Y_FACADE + 0.4, Z_PARA), (x_in, Y_FACADE, Z_PARA)], STONE, (-sx, 0, 0))
        mb.poly_n([(x_in, Y_FACADE + 0.4, Z_PARA), (x_in, Y_FACADE - END_PAV, Z_PARA), (x_in, Y_FACADE - END_PAV, 16.3), (x_in, Y_FACADE + 0.4, 16.3)], STONE, (-sx, 0, 0))
        mb.poly_n([(x_in, Y_FACADE - END_PAV, Z_PARA), (sx * X_END, Y_FACADE - END_PAV, Z_PARA), (sx * X_END, Y_FACADE - END_PAV, 16.3), (x_in, Y_FACADE - END_PAV, 16.3)], STONE, (0, -1, 0))
        mb.poly_n([(x_in, Y_FACADE + 0.7, 16.3), (sx * X_END, Y_FACADE + 0.7, 16.3), (sx * X_END, Y_FACADE - END_PAV, 16.3), (x_in, Y_FACADE - END_PAV, 16.3)], ROOF, (0, 0, 1))

    # ---- roof: two slopes to a ridge with a long glass monitor (the nave skylight)
    y_mid = (Y_FACADE + Y_BACK) / 2
    xr = X_END - END_PAV
    yf, yb = Y_FACADE - 0.1, Y_BACK + 0.1
    mb.poly_n([(-X_END, yf, Z_PARA), (X_END, yf, Z_PARA), (xr - 4, y_mid + 3.5, Z_RIDGE - 0.6), (-xr + 4, y_mid + 3.5, Z_RIDGE - 0.6)], ROOF, (0, 1, 1))
    mb.poly_n([(X_END, yb, Z_PARA), (-X_END, yb, Z_PARA), (-xr + 4, y_mid - 3.5, Z_RIDGE - 0.6), (xr - 4, y_mid - 3.5, Z_RIDGE - 0.6)], ROOF, (0, -1, 1))
    for sx in (1, -1):
        mb.poly_n([(sx * X_END, yf, Z_PARA), (sx * X_END, yb, Z_PARA), (sx * (xr - 4), y_mid - 3.5, Z_RIDGE - 0.6), (sx * (xr - 4), y_mid + 3.5, Z_RIDGE - 0.6)], ROOF, (sx, 0, 1))
    # skylight monitor
    sx0, sx1 = -xr + 4, xr - 4
    mb.poly_n([(sx0, y_mid + 3.5, Z_RIDGE - 0.6), (sx1, y_mid + 3.5, Z_RIDGE - 0.6), (sx1, y_mid + 3.5, Z_RIDGE + 0.3), (sx0, y_mid + 3.5, Z_RIDGE + 0.3)], STONE, (0, 1, 0))
    mb.poly_n([(sx0, y_mid - 3.5, Z_RIDGE - 0.6), (sx1, y_mid - 3.5, Z_RIDGE - 0.6), (sx1, y_mid - 3.5, Z_RIDGE + 0.3), (sx0, y_mid - 3.5, Z_RIDGE + 0.3)], STONE, (0, -1, 0))
    mb.poly_n([(sx0, y_mid + 3.5, Z_RIDGE + 0.3), (sx1, y_mid + 3.5, Z_RIDGE + 0.3), (sx1, y_mid, Z_RIDGE + 1.6), (sx0, y_mid, Z_RIDGE + 1.6)], SKY, (0, 1, 1))
    mb.poly_n([(sx1, y_mid - 3.5, Z_RIDGE + 0.3), (sx0, y_mid - 3.5, Z_RIDGE + 0.3), (sx0, y_mid, Z_RIDGE + 1.6), (sx1, y_mid, Z_RIDGE + 1.6)], SKY, (0, -1, 1))
    for xe, sgn in ((sx0, -1), (sx1, 1)):
        mb.poly_n([(xe, y_mid - 3.5, Z_RIDGE - 0.6), (xe, y_mid + 3.5, Z_RIDGE - 0.6), (xe, y_mid + 3.5, Z_RIDGE + 0.3), (xe, y_mid, Z_RIDGE + 1.6), (xe, y_mid - 3.5, Z_RIDGE + 0.3)], STONE, (sgn, 0, 0))
    # standing seams on the two long slopes (ferry-bridge-look): one every 1.25 m, so the roof reads as laid
    # metal from the air and its pitch shows in low sun
    for slope in (1, -1):
        y0, y1 = (yf, y_mid + 3.5) if slope > 0 else (yb, y_mid - 3.5)
        n_seams = int((sx1 - sx0) / 1.25)
        for i in range(n_seams + 1):
            x = sx0 + i * (sx1 - sx0) / n_seams
            mb.cyl_between((x, y0 + slope * .02, Z_PARA + .06), (x, y1, Z_RIDGE - 0.6 + .04), .05, 4, ROOF_SEAM, smooth=False, caps=False)
    # skylight ribs
    for i in range(0, int(sx1 - sx0) // 6 + 1):
        x = sx0 + i * 6
        mb.box(x - 0.08, y_mid - 3.55, Z_RIDGE + 0.25, x + 0.08, y_mid + 3.55, Z_RIDGE + 1.0, BRONZE)

    # ---- central pavilion: projects to Y_PAV, rises to PAV_TOP; its block runs back to y=-8
    yb_pav = -8.0
    mb.push(tr(0, Y_PAV))
    portico = fc.MeshBuilder()
    west_portico(portico)
    west.apply_stone(portico, STONE, TRIM, SHADE, PAV_X)
    mb.add(portico)
    mb.pop()
    # pavilion sides (outward +-X), from the facade line to the front
    for sx in (1, -1):
        L = Y_PAV - Y_FACADE
        if sx > 0:
            mb.push(tr(PAV_X, Y_PAV) @ rotz(-math.pi / 2))
        else:
            mb.push(tr(-PAV_X, Y_FACADE) @ rotz(math.pi / 2))
            south_return.build(mb, L, PAV_CORN, PAV_TOP, SASH, FAN_GLASS)
            mb.pop()
            continue
        wall_row(mb, 0, L, 0, 10.6, [dict(xc=L / 2, a=1.45, zo=0.6, zs=4.6, depth=0.5, seg=8, mullion=True, keystone=True)])
        wall_row(mb, 0, L, 10.6, PAV_CORN, [dict(xc=L / 2, a=1.45, zo=11.6, zs=14.4, depth=0.5, seg=8, mullion=True)])
        ledge(mb, 0, L, 10.3, 10.9, 0.35)
        ledge(mb, 0, L, PAV_CORN, PAV_CORN + 0.55, 0.95)
        mb.box(-0.2, -0.4, PAV_CORN + 0.55, L + 0.2, 0.3, PAV_TOP, STONE)
        mb.pop()
    # pavilion block above the wing roof, behind the facade line
    for sx in (1, -1):
        mb.poly_n([(sx * PAV_X, Y_FACADE, Z_PARA), (sx * PAV_X, yb_pav, Z_PARA), (sx * PAV_X, yb_pav, PAV_TOP), (sx * PAV_X, Y_FACADE, PAV_TOP)], STONE, (sx, 0, 0))
    mb.poly_n([(-PAV_X, yb_pav, Z_PARA), (PAV_X, yb_pav, Z_PARA), (PAV_X, yb_pav, PAV_TOP), (-PAV_X, yb_pav, PAV_TOP)], STONE, (0, -1, 0))
    ledge_y = yb_pav
    mb.box(-PAV_X - 0.4, ledge_y - 0.6, PAV_CORN, PAV_X + 0.4, ledge_y + 0.1, PAV_CORN + 0.55, TRIM)
    mb.poly_n([(-PAV_X, yb_pav, PAV_TOP - 0.3), (PAV_X, yb_pav, PAV_TOP - 0.3), (PAV_X, Y_PAV, PAV_TOP - 0.3), (-PAV_X, Y_PAV, PAV_TOP - 0.3)], ROOF, (0, 0, 1))
    return mb.build("building"), old_north_vertices, new_north_faces


# ---------------------------------------------------------------------------------- tower
def square(h):
    return [(-h, -h), (h, -h), (h, h), (-h, h)]


def face_frames():
    """(name, matrix) per tower face: local x along the face, local +y outward."""
    return [
        ("N", rotz(0.0)),  # outward +Y (front)
        ("E", rotz(-math.pi / 2)),  # outward +X
        ("S", rotz(math.pi)),  # outward -Y
        ("W", rotz(math.pi / 2)),  # outward -X
    ]


def dial_markings(mb):
    """Minute divisions and radial Roman numerals on all four 22-foot dials."""
    for m in range(60):
        mb.push(rotz(-m * math.tau / 60))
        mb.boxc(0, 3.15, .15, .080 if m % 5 == 0 else .04, .16, .035, BRONZE)
        mb.pop()
    strokes = {"I": [((0, -.42), (0, .42))],
               "V": [((-.15, .42), (0, -.42)), ((0, -.42), (.15, .42))],
               "X": [((-.15, -.42), (.15, .42)), ((-.15, .42), (.15, -.42))]}
    numerals = ("XII", "I", "II", "III", "IIII", "V", "VI", "VII", "VIII", "IX", "X", "XI")
    for h, numeral in enumerate(numerals):
        mb.push(rotz(-h * math.tau / 12) @ tr(0, 2.54, .146))
        widths = [.15 if c == "I" else .35 for c in numeral]
        x = -(sum(widths) + .055 * (len(numeral) - 1)) / 2
        for char, width in zip(numeral, widths):
            for (ax, ay), (bx, by) in strokes[char]:
                length = math.hypot(bx - ax, by - ay)
                mb.push(tr(x + width/2 + (ax + bx)/2, (ay + by)/2)
                        @ rotz(math.atan2(by - ay, bx - ax)))
                mb.boxc(0, 0, 0, length, .072, .035, BRONZE)
                mb.pop()
            x += width + .055
        mb.pop()


def build_tower(lights: fc.MeshBuilder) -> bpy.types.Object:
    mb = fc.MeshBuilder()
    H = TOWER_HALF
    z_shaft0, z_shaft1 = 18.0, 46.0
    for _, M in face_frames():
        mb.push(M @ tr(0, H))
        # shaft face with openings: two slits, one window, the clock panel (plain), window band
        mb.poly_n([(-H, 0, z_shaft0), (H, 0, z_shaft0), (H, 0, 23.6), (-H, 0, 23.6)], STONE, (0, 1, 0))
        wall_row(mb, -H, H, 23.6, 28.2, [dict(xc=-1.3, a=0.38, zo=24.4, zs=27.3, depth=0.35, seg=6), dict(xc=1.3, a=0.38, zo=24.4, zs=27.3, depth=0.35, seg=6)], pane=DARK)
        wall_row(mb, -H, H, 28.2, 32.6, [dict(xc=0.0, a=0.5, zo=29.0, zs=31.4, depth=0.35, seg=6)], pane=DARK)
        mb.poly_n([(-H, 0, 32.6), (H, 0, 32.6), (H, 0, 42.6), (-H, 0, 42.6)], STONE, (0, 1, 0))
        band = [dict(xc=-H + 1.1 + i * (2 * H - 2.2) / 4, a=0.42, zo=42.9, zs=44.0, depth=0.3, seg=4) for i in range(5)]
        wall_row(mb, -H, H, 42.6, 44.8, band, pane=DARK)
        mb.poly_n([(-H, 0, 44.8), (H, 0, 44.8), (H, 0, z_shaft1), (-H, 0, z_shaft1)], STONE, (0, 1, 0))
        # bands
        mb.box(-H - 0.3, 0, 20.4, H + 0.3, 0.3, 21.2, TRIM, skip=("-y",))
        mb.box(-H - 0.25, 0, 32.4, H + 0.25, 0.22, 32.8, TRIM, skip=("-y",))
        mb.box(-H - 0.25, 0, 41.8, H + 0.25, 0.22, 42.3, TRIM, skip=("-y",))
        # clock surround panel and dial
        mb.box(-4.3, 0, 32.8, 4.3, 0.12, 41.8, TRIM, skip=("-y", "-z"))
        mb.push(tr(0, 0.12, CLOCK_Z) @ Matrix.Rotation(-math.pi / 2, 4, "X"))
        # local z now points outward (+y in face frame)
        mb.lathe([(DIAL_R + 0.45, 0.0), (DIAL_R + 0.45, 0.16), (DIAL_R + 0.2, 0.28), (DIAL_R, 0.28), (DIAL_R, 0.12)], 96, BRONZE, smooth=False)
        mb.lathe([(DIAL_R, 0.12), (0.0, 0.12)], 96, DIAL, smooth=False)
        mb.push(rotz(math.pi))  # local x to viewer right, y to dial top
        dial_markings(mb)
        mb.pop()
        mb.pop()
        mb.pop()
    # corner quoins
    for sx in (1, -1):
        for sy in (1, -1):
            mb.box(sx * (H - 1.0), sy * (H - 1.0), 21.2, sx * (H + 0.22), sy * (H + 0.22), z_shaft1, STONE, skip=("-z", "+z"))
            lights.box(sx * (H + 0.22), sy * (H + 0.22), 21.2, sx * (H + 0.36), sy * (H + 0.36), z_shaft1, OUTLINE)

    # ---- cornice and balcony under the belfry
    mb.frustum(square(H + 0.3), square(H + 0.75), z_shaft1, z_shaft1 + 0.5, TRIM, top=False, bottom=True)
    mb.prism(square(H + 0.75), z_shaft1 + 0.5, z_shaft1 + 0.95, TRIM, top=True, bottom=False)
    zb0 = z_shaft1 + 0.95  # 46.95
    hb = H - 0.3  # belfry half width
    zb1 = 54.6
    for _, M in face_frames():
        mb.push(M @ tr(0, hb))
        ops = [dict(xc=-hb + 1.2 + i * (2 * hb - 2.4) / 4, a=0.62, zo=48.4, zs=52.5, depth=0.9, seg=6, keystone=False) for i in range(5)]
        wall_row(mb, -hb, hb, zb0, zb1, ops, pane=DARK)
        # columns between openings
        for i in range(6):
            if i in (0, 5):
                continue
            cx = -hb + 1.2 + (i - 0.5) * (2 * hb - 2.4) / 4
            mb.push(tr(cx, 0.18, 0))
            mb.cylinder(0.2, 48.4, 52.4, 8, TRIM, caps=False)
            mb.pop()
            mb.box(cx - 0.3, 0, 52.2, cx + 0.3, 0.42, 52.5, TRIM, skip=("-y",))
        # low balcony parapet
        mb.box(-hb - 0.6, 0.0, zb0, hb + 0.6, 0.55, zb0 + 1.05, TRIM, skip=("-y", "-z"))
        mb.box(-hb + 0.5, 0.55, zb0 + 0.25, hb - 0.5, 0.6, zb0 + 0.8, SHADE, skip=("-y",))
        mb.pop()
    for sx in (1, -1):
        for sy in (1, -1):
            mb.box(sx * (hb - 0.7), sy * (hb - 0.7), zb0, sx * (hb + 0.2), sy * (hb + 0.2), zb1, TRIM, skip=("-z", "+z"))
            lights.box(sx * (hb + 0.2), sy * (hb + 0.2), zb0 + 1.05, sx * (hb + 0.33), sy * (hb + 0.33), zb1, OUTLINE)
    # cornice over the belfry and the terrace parapet
    mb.frustum(square(hb + 0.25), square(hb + 0.8), zb1, zb1 + 0.5, TRIM, top=False, bottom=True)
    mb.prism(square(hb + 0.8), zb1 + 0.5, zb1 + 0.9, TRIM, top=True)
    zt = zb1 + 0.9  # 55.5
    for _, M in face_frames():
        mb.push(M @ tr(0, hb + 0.55))
        turned_balustrade(mb, -hb - 0.25, hb + 0.25, zt, zt + 1.0, spacing=0.36)
        mb.pop()
    for sx in (1, -1):
        for sy in (1, -1):
            mb.box(sx * (hb + 0.05), sy * (hb + 0.05), zt, sx * (hb + 0.8), sy * (hb + 0.8), zt + 1.25, TRIM)

    # ---- upper stage (three arches a face)
    hu = 4.2
    zu1 = 61.4
    for _, M in face_frames():
        mb.push(M @ tr(0, hu))
        ops = [dict(xc=dx, a=0.72, zo=56.9, zs=59.6, depth=0.7, seg=6, keystone=True) for dx in (-2.3, 0.0, 2.3)]
        wall_row(mb, -hu, hu, zt, zu1, ops, pane=DARK)
        mb.pop()
    for sx in (1, -1):
        for sy in (1, -1):
            mb.box(sx * (hu - 0.6), sy * (hu - 0.6), zt, sx * (hu + 0.25), sy * (hu + 0.25), zu1, TRIM, skip=("-z",))
            lights.box(sx * (hu + 0.25), sy * (hu + 0.25), zt + 1.25, sx * (hu + 0.38), sy * (hu + 0.38), zu1, OUTLINE)
    mb.frustum(square(hu + 0.2), square(hu + 0.65), zu1, zu1 + 0.4, TRIM, top=False, bottom=True)
    mb.prism(square(hu + 0.65), zu1 + 0.4, zu1 + 0.7, TRIM, top=True)

    # ---- lantern: octagonal colonnade
    zl0 = zu1 + 0.7  # 62.1
    zl1 = 65.7
    oct_r = 2.9
    mb.lathe([(oct_r + 0.2, zl0), (oct_r + 0.2, zl0 + 0.45), (0.0, zl0 + 0.45)], 8, TRIM, smooth=False, phase=math.pi / 8)
    mb.lathe([(1.9, zl0 + 0.45), (1.9, zl1)], 8, SHADE, smooth=False, phase=math.pi / 8)
    for k in range(8):
        a = 2 * math.pi * k / 8 + math.pi / 8
        mb.push(tr(2.6 * math.cos(a), 2.6 * math.sin(a), 0))
        mb.cylinder(0.2, zl0 + 0.45, zl1, 8, TRIM, caps=False)
        mb.pop()
    mb.lathe([(0.0, zl1), (oct_r + 0.15, zl1), (oct_r + 0.15, zl1 + 0.6), (0.0, zl1 + 0.6)], 8, TRIM, smooth=False, phase=math.pi / 8)

    # ---- cupola, finial, flagpole
    zc = zl1 + 0.6  # 66.3
    dome = [(2.65, zc), (2.6, zc + 0.6), (2.42, zc + 1.3), (2.1, zc + 2.0), (1.62, zc + 2.6), (1.05, zc + 3.1), (0.45, zc + 3.45), (0.0, zc + 3.55)]
    mb.lathe(dome, 24, STONE, smooth=True)
    zt2 = zc + 3.5
    mb.lathe([(0.48, zt2), (0.48, zt2 + 0.7), (0.62, zt2 + 0.8), (0.0, zt2 + 0.8)], 12, TRIM, smooth=False)
    mb.sphere((0, 0, zt2 + 1.15), 0.36, 12, 6, TRIM)
    mb.lathe([(0.12, zt2 + 1.45), (0.07, 75.3), (0.0, 75.4)], 8, POLE, smooth=True)
    # outline lights: cornice loops and dome ribs
    for z, h in ((z_shaft1 + 0.95, H + 0.8), (zb1 + 0.9, hb + 0.85), (zu1 + 0.7, hu + 0.7)):
        for _, M in face_frames():
            lights.push(M)
            lights.box(-h, h, z - 0.02, h, h + 0.12, z + 0.1, OUTLINE)
            lights.pop()
    for k in range(8):
        a = 2 * math.pi * k / 8
        pts = [(r * 1.03 * math.cos(a), r * 1.03 * math.sin(a), z) for r, z in dome[:-1]]
        for p0, p1 in zip(pts, pts[1:]):
            lights.cyl_between(p0, p1, 0.07, 4, OUTLINE, smooth=False, caps=False)
    lights.lathe([(oct_r + 0.25, zl1 + 0.6), (oct_r + 0.25, zl1 + 0.72)], 16, OUTLINE, smooth=False)
    tower_detail(mb)
    return mb.build("tower")


def tower_stone(object_):
    """The tower's own stone (look-fix-4): swap the wing stone for the tower's after its UVs are laid out."""
    swap = {STONE.name: TOWER_STONE, TRIM.name: TOWER_TRIM, SHADE.name: TOWER_SHADE}
    slots = object_.data.materials
    for i, m in enumerate(slots):
        if m is not None and m.name in swap:
            slots[i] = swap[m.name]


# ---------------------------------------------------------------------------- clock hands
def hand_mesh(length, width, tail, thick, mat) -> fc.MeshBuilder:
    """A hand pointing up (+Z in Blender = glTF +Y), lying in front of the dial (-Y)."""
    mb = fc.MeshBuilder()
    pts = [(-width / 2, -tail), (width / 2, -tail), (width * 0.32, length * 0.86), (0.0, length), (-width * 0.32, length * 0.86)]
    y0, y1 = -thick, 0.0
    # front (facing -Y, i.e. out of the dial) and back
    mb.poly_n([(x, y0, z) for x, z in pts], mat, (0, -1, 0))
    mb.poly_n([(x, y1, z) for x, z in pts], mat, (0, 1, 0))
    for i in range(len(pts)):
        (ax, az), (bx, bz) = pts[i], pts[(i + 1) % len(pts)]
        nx, nz = bz - az, -(bx - ax)
        mb.poly_n([(ax, y0, az), (bx, y0, bz), (bx, y1, bz), (ax, y1, az)], mat, (nx, 0, nz))
    return mb


COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]


def build_hands(root) -> list:
    out = []
    face_rot = {"N": math.pi, "E": math.pi / 2, "S": 0.0, "W": -math.pi / 2}
    face_normal = {"N": [0, 0, -1], "E": [1, 0, 0], "S": [0, 0, 1], "W": [-1, 0, 0]}  # glTF model frame
    face_turn = {"N": 0.0, "E": 90.0, "S": 180.0, "W": 270.0}  # bearing = heading + turn
    face_pos = {
        "N": (0.0, TOWER_HALF + 0.12, CLOCK_Z),
        "E": (TOWER_HALF + 0.12, 0.0, CLOCK_Z),
        "S": (0.0, -TOWER_HALF - 0.12, CLOCK_Z),
        "W": (-TOWER_HALF - 0.12, 0.0, CLOCK_Z),
    }
    for f in "NESW":
        for kind, length, width, off in (("hour", 2.25, 0.36, 0.2), ("minute", 3.15, 0.24, 0.3)):
            mb = hand_mesh(length, width, 0.45, 0.07, BRONZE)
            if kind == "minute":
                mb.push(Matrix.Rotation(math.pi / 2, 4, "X"))
                mb.cylinder(0.24, 0.0, 0.1, 12, BRONZE)  # centre boss, toward -Y after rotation
                mb.pop()
            # move the whole hand out in front of the dial plane (local -Y)
            for i, (x, y, z) in enumerate(mb.verts):
                mb.verts[i] = (x, y - off, z)
            ob = mb.build(f"clock_{kind}_{f}", parent=root, location=face_pos[f])
            ob.rotation_euler = (0.0, 0.0, face_rot[f])
            ob["clockHand"] = kind
            ob["clockAxis"] = [0, 0, 1]
            ob["clockFace"] = f
            # N/E/S/W name the dial in the MODEL frame; say so, and give the world direction
            # each dial faces once the landmark is placed (heading from the footprint)
            ob["clockFaceFrame"] = "model"
            ob["clockFaceNormal"] = face_normal[f]
            bearing = round((F["heading_deg"] + face_turn[f]) % 360.0, 1)
            ob["clockFaceBearingDeg"] = bearing
            ob["clockFaceCompass"] = COMPASS[int((bearing + 22.5) // 45) % 8]
            out.append(ob)
    return out


def main() -> None:
    masonry_surface(STONE, extra=(TRIM,))
    masonry_surface(TOWER_STONE, extra=(TOWER_TRIM,), base=TOWER_BASE, tag="-tower")
    market.materials()
    north_arcade.materials()
    north_market.materials()
    south_return.materials()
    west.materials()
    root = fc.empty("ferry_building")
    root["fcLandmark"] = "ferry-building"
    root["sourceFootprint"] = F["bldg_id"]
    b, old_north_vertices, new_north_faces = build_building()
    map_masonry(b)
    north_arcade.map_pendant_spill(b)
    north_market.map_lights(b, new_north_faces)
    south_return.map_surfaces(b)
    west.map_column_lighting(b)
    north_passage.register_original_vertices(b.data, old_north_vertices)
    map_masonry(b, stop_vertex=old_north_vertices)
    b.parent = root
    lights = fc.MeshBuilder()
    t = build_tower(lights)
    map_masonry(t)
    tower_stone(t)
    t.parent = root
    lo = lights.build("tower_outline_lights", parent=root)
    lo["nightLight"] = True
    # The west-facing tower was photographed from Market Street. Keep the dial and its
    # working hands inside the circular opening in the photographic surround.
    add_panel(root, "tower-arcade-band", (0, TOWER_HALF + .30, 44.25), (-1,0,0), (0,0,1), 11.34, 3.32)
    add_panel(root, "clock-surround", (0, TOWER_HALF + .145, CLOCK_Z), (-1,0,0), (0,0,1), 8.60, 8.60, opening=3.82)
    build_hands(root)
    # A standalone model stands on its lowest paving. Placement in the city uses
    # the tower's survey datum so the graded north arcade keeps its original height.
    bpy.context.view_layer.update()
    datum = -fc.world_bounds()[0].z
    root.location.z += datum
    root["fcPlacementDatumM"] = datum
    path = fc.export_glb("ferry-building.glb", BUDGET, out_dir=os.environ.get("FOG_FERRY_EXPORT_DIR"))
    market.weather_pier_feet(path)
    batch_flat_finishes(path)
    market.finish_glb(path)
    from ferry_south_market_textures import run_texture_bake
    packer = os.path.join(os.path.dirname(__file__), "..", "tools", "ferry_pack_textures.py")
    run_texture_bake(packer, path)


main()
