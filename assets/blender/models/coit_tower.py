"""Coit Tower on Telegraph Hill, detailed pass -> public/models/coit-telegraph-hill.glb
and its far tier public/models/coit-telegraph-hill_far.glb (under 3,000 triangles, swapped in past
800 m by waterfront/coit-park/plaza.js).

Builds on the recovered interim generator (assets/imports/fog-city-landmarks/.../landmarks_interim.py,
function coit) and keeps its plan, its site frame and its night uplight look. This pass adds what the
photographs of the real tower show and the interim shape left out:

  - the shaft: 24 concave flutes with crisp arrises (geometry), the horizontal pour lines of the
    1933 reinforced concrete every 1.7 m, faint board joints, the small slit windows that climb the
    stair core, rain streaks under the gallery and under each slit, and base grime
    (a drawn 1024 x 2048 colour map and a matching normal map)
  - the observation level: eight tall arched bays made into real niches (side walls, a ceiling and a
    back wall with the round window), a turned baluster rail at each sill, a projecting stringcourse
    under the bays, a cornice under the open lantern and a coping on top
  - the base: the same board-formed concrete, and the lobby murals as a dim hint behind the glazing

Second pass (coit-tower-2, 2026-11-30, review: "cool grey, metal streak, pour lines read as seams"):
  - warm cream-white concrete sampled from the sunlit photographs, deeper shade in the flute hollows
  - pour lines: wide, soft and uneven (each lift its own strength and tone, some nearly gone), so
    they read as cold joints of a pour, not as panel seams at 100 m; a damp dark band at the foot
  - higher roughness on the concrete (no steel sheen); the close-up concrete detail (board grain,
    pits, hairline cracks) is drawn at runtime by waterfront/coit-park/tower-detail.js
  - night: the floods light the shaft all round, brightest low and softer toward the crown; the
    niches are dim and dark at the back
  - base: the relief plaque over the portico, step nosings, sturdier rails, planting beds by the stair

Reference photographs (comparison only, none embedded): see the asset pass SOURCES.md.
Run: blender -b --factory-startup -noaudio --python-exit-code 1 --python assets/blender/models/coit_tower.py
(add `-- --far-only` to write only the far tier).
"""

import math
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
LEGACY = os.path.join(REPO, "assets", "imports", "fog-city-landmarks", "source", "assets", "blender", "models")
sys.path.insert(0, LEGACY)

import landmarks_interim as LI  # noqa: E402  (adds the legacy lib to sys.path)
import fc  # noqa: E402
import landmark_kit as LK  # noqa: E402

OUT = os.path.join(REPO, "public", "models")
FILENAME = "coit-telegraph-hill.glb"
FAR_FILENAME = "coit-telegraph-hill_far.glb"
BUDGET = 40_000
FAR_BUDGET = 3_000
TOP = LI.COIT_TOP  # 64 m
FLUTES = 24
TEX_W, TEX_H = 1024, 2048
POUR = 1.70        # m between pour (lift) lines on the shaft
SHAFT_TOP = 52.35
RNG = np.random.default_rng(1933)


# ----------------------------------------------------------------------------- drawn maps

def _grain(u, v, nx, ny):
    """Smooth value noise, periodic in u (around the tower)."""
    samples = RNG.normal(size=(ny + 1, nx))
    x, y = u * nx, v * ny
    ix, iy = x.astype(int) % nx, np.minimum(y.astype(int), ny - 1)
    fx, fy = x - np.floor(x), y - np.floor(y)
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    low = samples[iy, ix] * (1 - fx) + samples[iy, (ix + 1) % nx] * fx
    high = samples[iy + 1, ix] * (1 - fx) + samples[iy + 1, (ix + 1) % nx] * fx
    return low * (1 - fy) + high * fy


# Slit windows on the stair core: (height of the sill in m, u around the tower). They climb in a
# spiral, a pair of opposite faces each time, centred in a flute.
SLITS = [(7.6 + i * 3.55, ((i * 5) % FLUTES + 0.5) / FLUTES) for i in range(12)]
SLITS += [(m + 1.7, (u + 0.5) % 1.0) for m, u in SLITS[:-1]]


def surface_maps():
    """Colour (sRGB uint8), height (float) and the per-pixel detail factor for the night map."""
    u, v = np.meshgrid((np.arange(TEX_W) + .5) / TEX_W, (np.arange(TEX_H) + .5) / TEX_H)
    metres = (1 - v) * TOP
    circ = 2 * math.pi * 5.5  # m around the shaft
    # Large, soft tone changes between pours and across faces.
    tone = _grain(u, v, 9, 22) * 3.0 + _grain(u, v, 48, 60) * 1.6 + RNG.normal(0, 1.1, size=u.shape)
    height = RNG.normal(0, .05, size=u.shape)  # pitting
    # Flutes: shade the concave middle of each face a little, a crisp light arris.
    frac = (u * FLUTES) % 1
    ao = 1 - .19 * np.sin(math.pi * frac) ** 2
    arris = np.exp(-(np.minimum(frac, 1 - frac) * circ / FLUTES / .03) ** 2)
    tone += 5 * arris
    # Pour lines: cold joints between lifts. Wide and soft, uneven along their length, each lift its
    # own strength (some nearly gone) and its own tone, so they never read as panel seams.
    lift = metres - 5.95 + .03 * _grain(u, v, 31, 40)
    d = (lift / POUR + .5) % 1 - .5
    dm = d * POUR
    pours = np.floor(lift / POUR + .5).astype(int)
    lift_rng = np.random.default_rng(1934)
    strength = lift_rng.uniform(.15, 1.0, size=64)
    strength[lift_rng.random(64) < .3] *= .3
    lift_tone = lift_rng.normal(0, 3.2, size=64)
    k = np.clip(pours, 0, 63)
    along = np.clip(.65 + .45 * _grain(u, v, 40, 30), .15, 1.1)
    shaft_band = (metres > 6.1) * (metres < SHAFT_TOP - .3)
    groove = np.exp(-(dm / .055) ** 2) * shaft_band * strength[k] * along
    tone += -15 * groove + lift_tone[k] * (metres > 5.95) * (metres < SHAFT_TOP)
    height += -.30 * groove
    # Board joints of the formwork: faint, every 0.283 m inside each pour, offset per pour.
    pour_index = np.floor(lift / POUR + .5)
    board = ((lift + pour_index * .09) / .283) % 1
    bj = np.exp(-(np.minimum(board, 1 - board) * .283 / .006) ** 2) * (metres > 6.1) * (metres < SHAFT_TOP)
    tone -= 4.5 * bj
    height -= .22 * bj
    # Slit windows, with a streak under each sill.
    dark = np.zeros_like(u)
    streak = np.zeros_like(u)
    for sill, su in SLITS:
        du = ((u - su + .5) % 1 - .5) * circ
        inside = (np.abs(du) < .12) & (metres > sill) & (metres < sill + .78)
        frame = (np.abs(du) < .17) & (metres > sill - .05) & (metres < sill + .83) & ~inside
        dark = np.maximum(dark, inside * 1.0)
        tone += 5 * frame
        height -= 3.0 * inside
        below = np.clip((sill - metres) / 3.2, 0, 1)
        streak += np.exp(-(du / .14) ** 2) * (metres < sill) * (1 - below) * .9
    # Rain streaks from the gallery ledge down the upper shaft, and from the cornices above.
    streaks = np.clip(_grain(u, v * 0 + .5, 160, 1) * .8 + _grain(u, v, 90, 3) * .6, 0, None)
    from_ledge = np.exp(-np.clip(SHAFT_TOP - metres, 0, None) / 7.5) * (metres < SHAFT_TOP)
    from_top = np.exp(-np.clip(TOP - metres, 0, None) / 2.5)
    stain = streaks * (from_ledge * 1.0 + from_top * .6) + streak
    tone -= 20 * stain
    # Base grime and splash at the foot of the shaft and of the base walls.
    tone -= 12 * np.exp(-np.clip(metres - 5.95, 0, None) / 1.4) * (metres > 5.95)
    tone -= 16 * np.exp(-np.clip(metres, 0, None) / .9)
    # The damp dark band at the foot of the base walls (splash and moss, about 0.5 m high).
    tone -= 26 * np.clip(1 - metres / .55, 0, 1) ** .6
    # Warm cream-white, sampled from the sunlit faces in the reference photographs.
    base = np.array([222, 209, 184], dtype=float)
    green = np.array([-2, 1, -3], dtype=float)
    grime = np.exp(-np.clip(metres - 5.95, 0, None) / 2.0)[:, :, None] * (metres > 5.95)[:, :, None]
    rgb = (base[None, None, :] + tone[:, :, None]) * ao[:, :, None] + green * 3 * grime
    rgb = rgb * (1 - .78 * dark[:, :, None]) + np.array([24, 26, 28]) * .78 * dark[:, :, None]
    colour = np.uint8(np.clip(rgb, 0, 255))
    luma = (rgb @ np.array([.3, .59, .11])) / 210
    return colour, height, np.clip(luma, 0, 1.15), metres, u


def normal_map(height, strength=9.0):
    """Tangent-space normal map from a height field (rows top-down, u around, v up)."""
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * .5
    dy_down = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * .5
    dy_up = -dy_down
    n = np.dstack([-dx * strength * .1, -dy_up * strength * .1, np.ones_like(dx)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return np.uint8(np.clip((n * .5 + .5) * 255, 0, 255))


def night_map(detail, metres, u):
    """The floods at the foot of the shaft light it all round: bright white, brightest low and
    softer toward the crown, with the drawn surface detail in it. Three stronger beams keep a
    little modelling round the shaft, but no face is left dark (a dark face read as steel)."""
    beams = np.zeros_like(u)
    for azimuth, strength in [(.13, .8), (.42, .6), (.77, .9)]:
        offset = np.abs((u - azimuth + .5) % 1 - .5)
        width_at_height = .07 + .14 * np.clip(metres / 58, 0, 1)
        beams += strength * np.exp(-1.6 * (offset / width_at_height) ** 2)
    wash = .62 + .38 * np.clip(beams, 0, 1)
    rise = np.clip((metres - 5.3) / 2.2, 0, 1) ** .7
    # Warm cream and hot at the foot, cooler and softer toward the crown (refs/ref-2.jpg).
    t = np.clip((metres - 6) / 46, 0, 1)
    fall = 1 - .6 * t
    intensity = np.clip(wash * rise * fall, 0, 1)[:, :, None]
    colour = np.array([255, 232, 190]) * (1 - t)[..., None] + np.array([214, 212, 204]) * t[..., None]
    # Only part of the surface detail: the full flute shade times the lift tone read as a plaid.
    surface = (.55 + .45 * np.clip(detail, 0, 1.05))[:, :, None]
    night = (np.array([6, 6, 7]) + intensity * colour) * surface
    return np.uint8(np.clip(night, 0, 255))


def _icosphere(subdivisions=1):
    """Unit icosphere: (vertices, triangles). Subdivision 1 gives 42 vertices and 80 triangles."""
    p = (1 + 5 ** .5) / 2
    verts = [(-1, p, 0), (1, p, 0), (-1, -p, 0), (1, -p, 0), (0, -1, p), (0, 1, p),
             (0, -1, -p), (0, 1, -p), (p, 0, -1), (p, 0, 1), (-p, 0, -1), (-p, 0, 1)]
    verts = [tuple(c / math.sqrt(sum(x * x for x in v)) for c in v) for v in verts]
    tris = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2),
            (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5),
            (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    for _ in range(subdivisions):
        cache, out = {}, []

        def mid(a, b):
            key = (min(a, b), max(a, b))
            if key not in cache:
                m = [(verts[a][i] + verts[b][i]) / 2 for i in range(3)]
                n = math.sqrt(sum(x * x for x in m))
                verts.append(tuple(x / n for x in m))
                cache[key] = len(verts) - 1
            return cache[key]
        for a, b, c in tris:
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            out += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
        tris = out
    return verts, tris


ICO = _icosphere(1)


def shrub(mb, centre, radii, rot, mat):
    """A clipped shrub: a squashed icosphere with a little seeded lumpiness, smooth shaded."""
    verts, tris = ICO
    rng = np.random.default_rng(int(abs(centre[0] * 97 + centre[1] * 31)) % 100000)
    lump = rng.uniform(.9, 1.08, len(verts))
    cr, sr = math.cos(rot), math.sin(rot)
    idx = []
    for n, (x, y, z) in enumerate(verts):
        x, y, z = x * radii[0] * lump[n], y * radii[1] * lump[n], z * radii[2] * lump[n]
        idx.append(mb.v((centre[0] + x * cr - y * sr, centre[1] + x * sr + y * cr, centre[2] + max(z, -radii[2] * .55))))
    for a, b, c in tris:
        mb.face((idx[a], idx[b], idx[c]), mat, smooth=True)


def mural_map(w=512, h=256):
    """A dim hint of the 1934 fresco cycle seen through the lobby glass: ochre fields, green
    hills, blue sky bands and tall figures, darkened by the glass. No copy of the real murals."""
    rng = np.random.default_rng(1934)
    u, v = np.meshgrid(np.arange(w) / w, np.arange(h) / h)
    sky = np.array([96, 120, 128]); hills = np.array([88, 104, 66]); field = np.array([168, 132, 80])
    horizon = .38 + .06 * np.sin(u * math.tau * 3 + 1.3) + .03 * np.sin(u * math.tau * 11)
    img = np.where((v < horizon)[:, :, None], sky, np.where((v < horizon + .16)[:, :, None], hills, field)).astype(float)
    for _ in range(26):  # figures: warm, tall ovals
        cx, cy, rx, ry = rng.uniform(0, 1), rng.uniform(.45, .8), rng.uniform(.012, .022), rng.uniform(.12, .22)
        col = rng.choice([[150, 92, 64], [72, 70, 90], [180, 150, 110], [110, 60, 50]])
        mask = ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2 < 1
        img[mask] = col
    for x in np.linspace(0, 1, 9)[:-1]:  # panel frames
        img[:, (np.abs(u[0] - x) < .004)] = [60, 52, 44]
    img += rng.normal(0, 6, size=img.shape)
    # Seen through glass: darker, a cool sky reflection on the upper half.
    refl = np.clip(1 - v * 1.6, 0, 1)[:, :, None]
    img = img * .42 + np.array([120, 134, 146]) * .28 * refl
    return np.uint8(np.clip(img, 0, 255))


def to_image(name, rgb, folder, quality=88, non_color=False):
    """A packed WEBP Blender image from an sRGB uint8 array (rows top-down)."""
    h, w, _ = rgb.shape
    img = bpy.data.images.new(name, w, h, alpha=False, float_buffer=False)
    px = np.ones((h, w, 4), dtype=np.float32)
    px[:, :, :3] = rgb[::-1].astype(np.float32) / 255
    img.pixels.foreach_set(px.ravel())
    path = os.path.join(folder, name + ".webp")
    img.filepath_raw = path
    img.file_format = "WEBP"
    scene = bpy.context.scene
    scene.render.image_settings.file_format = "WEBP"
    scene.render.image_settings.quality = quality
    scene.render.image_settings.color_mode = "RGB"
    img.save_render(path, scene=scene)
    bpy.data.images.remove(img)
    out = bpy.data.images.load(path)
    out.pack()
    if non_color:
        out.colorspace_settings.name = "Non-Color"
    return out


def textured(name, colour, normal, rough, emission=None, metal=0.0):
    m = fc.material(name, "#ffffff", rough, metal, emission="#ffffff" if emission is not None else None, strength=1.0)
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = colour
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    if normal is not None:
        ntex = nt.nodes.new("ShaderNodeTexImage"); ntex.image = normal
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(ntex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    if emission is not None:
        etex = nt.nodes.new("ShaderNodeTexImage"); etex.image = emission
        nt.links.new(etex.outputs["Color"], bsdf.inputs["Emission Color"])
    return m


# ----------------------------------------------------------------------------- UVs

def cylinder_uv(obj, mural=None):
    """u = angle around the tower axis, v = height / 64 (the drawn maps' frame). Mural glass:
    8 repeats around, 0..1 over the window height."""
    mesh = obj.data
    uv = mesh.uv_layers.active or mesh.uv_layers.new(name="UVMap")
    mural_index = {i for i, m in enumerate(mesh.materials) if mural is not None and m == mural}
    for poly in mesh.polygons:
        pts = [mesh.vertices[mesh.loops[i].vertex_index].co for i in poly.loop_indices]
        angles = [(math.atan2(p.y, p.x) / math.tau) % 1 for p in pts]
        wrap = max(angles) - min(angles) > .5
        for i, a, p in zip(poly.loop_indices, angles, pts):
            if wrap and a < .5:
                a += 1
            if poly.material_index in mural_index:
                uv.data[i].uv = (a * 8, (p.z - .6) / 4.2)
            else:
                uv.data[i].uv = (a, p.z / TOP)
    return obj


# ----------------------------------------------------------------------------- model

def build():
    site = LK.site("coit-tower")
    fc.reset()
    folder = os.path.join(bpy.app.tempdir or "/tmp", "coit-maps")
    os.makedirs(folder, exist_ok=True)
    colour, height, detail, metres, u = surface_maps()
    col_img = to_image("coit-board-formed-concrete", colour, folder, 86)
    nrm_img = to_image("coit-board-formed-normal", normal_map(height), folder, 90, non_color=True)
    night_img = to_image("coit-uplights", night_map(detail, metres, u), folder, 86)
    mural_img = to_image("coit-lobby-murals", mural_map(), folder, 84)

    cement = textured("light_tower_flood", col_img, nrm_img, .98, emission=night_img)
    base_mat = textured("coit_base", col_img, nrm_img, .98)
    murals = textured("coit_lobby_murals", mural_img, None, .22)
    reveal = fc.material("coit_sheltered_concrete", "#b3a690", 0.97)
    # The niches of the observation level: deep shaded concrete by day, dark at the back at night
    # with only a faint warm spill from the deck lamps (light_* so the renderer scales it at night).
    deep = fc.material("light_office_glass", "#5e574c", 0.98, emission="#3a2f22", strength=1.0)
    nosing = fc.material("coit_step_nosing", "#8f877a", 0.95)
    plaque = fc.material("coit_relief_plaque", "#a2967f", 0.93)
    planting = fc.material("coit_planting", "#5d7242", 0.98)
    planting_light = fc.material("coit_planting_light", "#7a8a4e", 0.98)
    soil = fc.material("coit_bed_soil", "#5a4c3c", 0.99)
    tile = fc.material("coit_gallery_floor", "#827363", 0.96)
    glazing = fc.material("coit_steel_windows", "#3c474d", 0.38, 0.15)
    frame = fc.material("coit_window_frame", "#6f6a60", 0.75)
    root_obj = LI.root("coit_tower", "coit-tower", topM=TOP)
    root_obj["detail"] = "asset pass 2026-11-30: flutes, pour lines, niches, balusters, murals"

    # --- base gallery (plan, windows, stair and portico as in the interim model)
    import json
    base = LK.record(site, "201006.0006230")
    with open(os.path.join(fc.BLENDER_DIR, "data", "coit-stair.json"), encoding="utf8") as file:
        stair = json.load(file)
    base = {**base, "footprint": stair["galleryFootprint"]}
    body = fc.MeshBuilder()
    LI.banded_walls(body, base, [(base["topY"] - 0.45, base_mat), (base["topY"], cement)], top_mat=tile)
    # A coping band round the gallery roof.
    ring = LK.ring_bl(base)
    for i, (x, y) in enumerate(ring):
        bx, by = ring[(i + 1) % len(ring)]
        length = math.hypot(bx - x, by - y)
        if length < .3:
            continue
        ang = math.atan2(by - y, bx - x)
        LK.box_on(body, (x + bx) / 2 + math.sin(ang) * .06, (y + by) / 2 - math.cos(ang) * .06,
                  base["topY"] - .32, base["topY"] + .12, length + .12, .26, ang, base_mat)
    boundary = ring
    for i, (x, y) in enumerate(boundary):
        bx, by = boundary[(i + 1) % len(boundary)]
        length = math.hypot(bx - x, by - y)
        if length < 2.4 or min(y, by) > stair["galleryFront"] - 0.15:
            continue
        angle = math.atan2(by - y, bx - x)
        ux, uy = math.cos(angle), math.sin(angle)
        n = max(1, round(length / 3.0))
        width = (length - 0.6) / n
        for j in range(n):
            offset = 0.3 + (j + 0.5) * width
            cx, cy = x + ux * offset + uy * 0.06, y + uy * offset - ux * 0.06
            # Deep concrete reveal, steel sash, and the murals behind the glass.
            LK.box_on(body, cx, cy, 0.40, 5.04, width - 0.10, 0.10, angle, reveal)
            for mat, z0, z1, w, depth in [(frame, 0.48, 4.96, width - 0.26, 0.15),
                                           (murals, 0.62, 4.83, width - 0.40, 0.19),
                                           (frame, 3.66, 3.76, width - 0.40, 0.23),
                                           (frame, 0.60, 4.85, 0.08, 0.23),
                                           (frame, 2.10, 2.16, width - 0.40, 0.22)]:
                LK.box_on(body, cx, cy, z0, z1, w, depth, angle, mat)
            # Sill with a drip.
            LK.box_on(body, cx - uy * .08, cy + ux * .08, .30, .46, width - .1, .34, angle, base_mat)
    mid, half = stair["center"], stair["width"] / 2
    front = stair["galleryFront"]
    for i in range(stair["count"]):
        far = stair["outerEnd"] - i * stair["run"]
        near = far - stair["run"] if i + 1 < stair["count"] else front
        level = stair["firstTop"] + i * stair["rise"]
        body.box(mid - half, near, -4.6, mid + half, far, level, base_mat, skip=("-z", "-y"))
        # Worn nosing at the front edge of each tread, and the joint at each side.
        LK.box_on(body, mid, far - .035, level - .03, level + .012, stair["width"] - .04, .07, 0, nosing)
    for side in (-1, 1):
        xx = mid + side * (half - 0.22)
        for i in (1, 6, 11, 16, 20, 23):
            y = stair["outerEnd"] - (i + .5) * stair["run"]
            h = stair["firstTop"] + i * stair["rise"]
            LK.box_on(body, xx, y, h, h + .92, .09, .09, 0, frame)
            LK.box_on(body, xx, y, h, h + .05, .2, .2, 0, frame)
        LK.strut(body, (xx, stair["outerEnd"] - .82, stair["firstTop"] + stair["rise"] + .9),
                 (xx, stair["outerEnd"] - 23.5 * stair["run"], level + .9), .095, frame)
        LK.strut(body, (xx, stair["outerEnd"] - .82, stair["firstTop"] + stair["rise"] + .45),
                 (xx, stair["outerEnd"] - 23.5 * stair["run"], level + .45), .05, frame)
        # Planting beds beside the stair: a low concrete kerb, soil and clipped shrubs.
        bx = mid + side * (half + 1.25)
        y0, y1 = stair["outerEnd"] - 1.2, front + 1.4
        for k in range(4):
            ya, yb = y0 - k * (y0 - y1) / 4, y0 - (k + 1) * (y0 - y1) / 4
            gy = stair["firstTop"] + ((stair["outerEnd"] - (ya + yb) / 2) / stair["run"]) * stair["rise"] - .17
            # A low kerb (10 cm proud) and soil, so the shrubs, not the kerb, read from the street.
            LK.box_on(body, bx, (ya + yb) / 2, gy - .4, gy + .10, 1.9, abs(yb - ya) + .02, 0, base_mat)
            LK.box_on(body, bx, (ya + yb) / 2, gy + .10, gy + .14, 1.7, abs(yb - ya) - .18, 0, soil)
            for j, (ox, oy, r) in enumerate([(-.45, .3, .42), (.35, -.2, .5), (-.1, -.75, .38), (.4, .78, .36)]):
                cy = (ya + yb) / 2 + oy * abs(yb - ya) / 2.2
                rx = r * .8  # rounded clipped shrubs: squashed icospheres, height 0.7 of width
                shrub(body, (bx + ox, cy, gy + .14 + rx * .55), (rx, rx * .92, rx * .7), .3 * j,
                      planting if (j + k) % 2 else planting_light)
        px = mid + side * 2.18
        pts = [(px + (.36 if n % 2 else .30) * math.cos(math.tau * n / 32),
                front + .63 + (.36 if n % 2 else .30) * math.sin(math.tau * n / 32)) for n in range(32)]
        body.loft([[(x, y, level + .12) for x, y in pts], [(x, y, 4.62) for x, y in pts]], cement)
        LK.box_on(body, px, front + .63, level, level + .14, .83, .83, 0, base_mat)
        LK.box_on(body, px, front + .63, 4.50, 4.62, .80, .80, 0, base_mat)
    # The doors sit back in the portico, with the murals of the lobby behind the glass.
    LK.box_on(body, mid, front + .13, level, 4.72, 3.90, .28, 0, reveal)
    LK.box_on(body, mid, front + .29, level + .03, 3.73, 2.78, .10, 0, murals)
    LK.box_on(body, mid, front + .36, level + .03, 3.73, .07, .055, 0, frame)
    LK.box_on(body, mid, front + .38, 2.82, 2.92, 2.82, .065, 0, frame)
    LK.box_on(body, mid, front + .55, 4.58, 5.02, 5.55, 1.42, 0, cement)
    LK.box_on(body, mid, front + .60, 4.98, 5.14, 5.75, 1.55, 0, base_mat)
    # The relief plaque over the portico: a sunk panel with a raised oval medallion and a
    # lettered band (the dedication), weathered darker in its joints.
    LK.box_on(body, mid, front + .31, 3.92, 4.52, 3.30, .10, 0, reveal)
    LK.box_on(body, mid, front + .35, 3.98, 4.46, 3.12, .06, 0, plaque)
    for k in range(9):
        a = math.tau * k / 9
        LK.box_on(body, mid + .5 * math.cos(a) * .9, front + .395, 4.22 + .19 * math.sin(a), 4.26 + .19 * math.sin(a),
                  .32, .05, 0, plaque)
    for dx in (-1.05, 1.05):
        LK.box_on(body, mid + dx, front + .385, 4.16, 4.24, .9, .04, 0, frame)
        LK.box_on(body, mid + dx, front + .385, 4.30, 4.36, .7, .04, 0, frame)
    cylinder_uv(body.build("park_gallery", parent=root_obj, sharp_angle=32), mural=murals)

    # --- the fluted shaft
    shaft = fc.MeshBuilder()

    def point(radius, angle, h):
        return (radius * math.cos(angle), radius * math.sin(angle), h)

    per = 12

    def fluted(radius, h, depth):
        out = []
        for j in range(FLUTES * per):
            frac = (j % per) / per
            angle = math.tau * j / (FLUTES * per)
            out.append(point(radius - depth * math.sin(math.pi * frac) ** .85, angle, h))
        return out

    z0 = base["topY"] - 0.12
    shaft.loft([fluted(5.64, z0, .17), fluted(5.60, 20, .17), fluted(5.55, 41, .17),
                fluted(5.44, 51.4, .15), fluted(5.42, 51.9, .08), fluted(5.40, SHAFT_TOP, .02)], cement)
    # A plinth band where the shaft meets the gallery roof.
    shaft.lathe([(5.62, z0 - .05), (5.86, z0), (5.86, z0 + .42), (5.66, z0 + .55)], 96, base_mat, smooth=False)
    cylinder_uv(shaft.build("twenty_four_flutes", parent=root_obj, sharp_angle=12))

    # --- observation level, belvedere and open lantern
    gallery = fc.MeshBuilder()

    def annulus(radius, inner, za, zb, mat, seg=96):
        gallery.lathe([(inner, za), (radius, za), (radius, zb), (inner, zb), (inner, za)], seg, mat, smooth=False)

    def arches(radius, inner, za, zb, spring, rise, width, count):
        rim = [(-1, za), (-width, za)]
        steps = 4 if count == 24 else 12
        rim += [(width * math.sin(-math.pi / 2 + math.pi * j / steps),
                 spring + rise * math.sin(math.pi * j / steps)) for j in range(steps + 1)]
        rim += [(width, za), (1, za)]
        for bay in range(count):
            for (t, h), (s, k) in zip(rim, rim[1:]):
                a, b = (bay + t / 2) * math.tau / count, (bay + s / 2) * math.tau / count
                if b > a:
                    gallery.poly([point(radius, a, h), point(radius, b, k), point(radius, b, zb), point(radius, a, zb)], cement)
                    gallery.poly([point(inner, b, k), point(inner, a, h), point(inner, a, zb), point(inner, b, zb)], reveal)
                if max(h, k) > za:
                    gallery.poly([point(inner, a, h), point(inner, b, k), point(radius, b, k), point(radius, a, h)], reveal)

    # Stringcourse under the bays: a projecting moulded ring with a drip.
    gallery.lathe([(5.40, 51.95), (5.47, 52.02), (5.60, 52.18), (5.62, 52.40), (5.52, 52.48), (5.40, 52.52)],
                  96, cement, smooth=False)
    annulus(5.40, 3.00, 52.32, 52.70, cement)
    arches(5.40, 4.92, 52.68, 59.10, 57.27, 1.19, 0.71, 8)
    # Niches: radial side walls at each pier, a ceiling, and the back wall on the stair core.
    gallery.cylinder(3.03, 52.50, 59.06, 64, deep, caps=False)
    annulus(4.93, 3.00, 58.86, 59.08, deep, seg=64)
    for bay in range(8):
        pa = (bay + .5) * math.tau / 8
        c, s = math.cos(pa), math.sin(pa)
        quad = [(3.0, -.30), (4.94, -.52), (4.94, .52), (3.0, .30)]
        pts = [(r * c - t * s, r * s + t * c) for r, t in quad]
        gallery.prism(pts, 52.70, 58.88, deep, top=False)
    for bay in range(8):
        angle = bay * math.tau / 8
        normal = (math.cos(angle), math.sin(angle), 0)
        tangent = (-normal[1], normal[0])
        # Round window in the back wall, with a frame ring and a cross bar.
        circle = [(3.05 * normal[0] + 0.47 * math.cos(t) * tangent[0],
                   3.05 * normal[1] + 0.47 * math.cos(t) * tangent[1],
                   56.0 + 0.47 * math.sin(t)) for t in [math.tau * j / 24 for j in range(24)]]
        gallery.poly_n(circle, glazing, normal)
        rim = [(3.08 * normal[0] + 0.55 * math.cos(t) * tangent[0],
                3.08 * normal[1] + 0.55 * math.cos(t) * tangent[1],
                56.0 + 0.55 * math.sin(t)) for t in [math.tau * j / 24 for j in range(25)]]
        LK.tube(gallery, rim, .045, 5, frame)
        LK.box_on(gallery, 3.09 * normal[0], 3.09 * normal[1], 55.97, 56.03, .94, .04, angle + math.pi / 2, frame)
        # Turned balusters on a plinth, under a moulded rail, across the sill of the bay.
        for j in range(9):
            theta = angle + (j - 4) * 0.058
            x, y, _ = point(5.20, theta, 0)
            gallery.push(fc.Matrix.Translation((x, y, 52.70)))
            gallery.lathe([(0.075, 0), (0.075, .07), (0.045, .12), (0.085, .30), (0.05, .52), (0.04, .58),
                           (0.065, .64), (0.075, .70)], 8, cement, smooth=True)
            gallery.pop()
        for j in range(4):
            a0, a1 = angle + (j - 2) * .135, angle + (j - 1) * .135
            x0, y0, _ = point(5.20, a0, 0)
            x1, y1, _ = point(5.20, a1, 0)
            mx, my = (x0 + x1) / 2, (y0 + y1) / 2
            ln = math.hypot(x1 - x0, y1 - y0) + .02
            ang = math.atan2(y1 - y0, x1 - x0)
            LK.box_on(gallery, mx, my, 53.40, 53.56, ln, .24, ang, cement)
            LK.box_on(gallery, mx, my, 53.56, 53.62, ln, .30, ang, cement)
    # Cornice under the belvedere band and the band of 24 small arched lights.
    arches(5.32, 4.96, 59.08, 60.55, 59.92, 0.16, 0.52, 24)
    gallery.lathe([(5.32, 60.40), (5.46, 60.50), (5.54, 60.62), (5.54, 60.76), (5.34, 60.80)], 96, cement, smooth=False)
    annulus(5.34, 3.04, 60.50, 60.74, cement)
    arches(4.82, 4.44, 60.73, 63.79, 62.12, 0.91, 0.62, 8)
    annulus(4.84, 4.44, 63.70, TOP - .08, cement)
    gallery.lathe([(4.40, TOP - .1), (4.96, TOP - .1), (4.98, TOP), (4.40, TOP)], 96, cement, smooth=False)
    cylinder_uv(gallery.build("belvedere_and_open_lantern", parent=root_obj, sharp_angle=30))

    # Triangulate on export so every primitive gets exported tangents for its normal map
    # (Blender computes tangents only for triangles and quads; the gallery has n-gons).
    for ob in fc.mesh_objects():
        ob.modifiers.new("triangulate", "TRIANGULATE")
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, FILENAME)
    tris = fc.tri_count()
    if tris > BUDGET:
        raise SystemExit(f"{FILENAME}: {tris} triangles exceeds budget {BUDGET}")
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=False, export_yup=True, export_apply=True,
        export_extras=True, export_cameras=False, export_lights=False, export_animations=False,
        export_skins=False, export_morph=False, export_texcoords=True, export_normals=True,
        export_tangents=True, export_materials="EXPORT", export_image_format="AUTO",
        export_draco_mesh_compression_enable=False)
    print(f"[coit] wrote {os.path.relpath(path, REPO)}: {tris} tris, {os.path.getsize(path) // 1024} KiB")


def _shrink(img, k):
    """Mean of k x k pixel blocks (a smaller map for the far tier)."""
    h, w, c = img.shape
    return np.uint8(img.reshape(h // k, k, w // k, k, c).astype(np.float32).mean(axis=(1, 3)))


def _export(filename, budget, tangents):
    for ob in fc.mesh_objects():
        ob.modifiers.new("triangulate", "TRIANGULATE")
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, filename)
    tris = fc.tri_count()
    if tris > budget:
        raise SystemExit(f"{filename}: {tris} triangles exceeds budget {budget}")
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=False, export_yup=True, export_apply=True,
        export_extras=True, export_cameras=False, export_lights=False, export_animations=False,
        export_skins=False, export_morph=False, export_texcoords=True, export_normals=True,
        export_tangents=tangents, export_materials="EXPORT", export_image_format="AUTO",
        export_draco_mesh_compression_enable=False)
    print(f"[coit] wrote {os.path.relpath(path, REPO)}: {tris} tris, {os.path.getsize(path) // 1024} KiB")


def build_far():
    """The far tier: the same plan, site frame and drawn maps (at a quarter size), in under 3,000
    triangles. Read from 800 m and more: the fluted shaft (24 flutes, two edges each), the eight dark
    arched bays of the observation level, the band of small lights, the open lantern, the gallery
    block with its windows, and the north stair as a stepped ramp. The night uplight wash is the same
    emission map on the same light_tower_flood material."""
    fc.reset()
    folder = os.path.join(bpy.app.tempdir or "/tmp", "coit-maps-far")
    os.makedirs(folder, exist_ok=True)
    colour, _height, detail, metres, u = surface_maps()
    col_img = to_image("coit-far-concrete", _shrink(colour, 4), folder, 86)
    night_img = to_image("coit-far-uplights", _shrink(night_map(detail, metres, u), 4), folder, 86)
    cement = textured("light_tower_flood", col_img, None, .92, emission=night_img)
    base_mat = textured("coit_base", col_img, None, .93)
    deep = fc.material("light_office_glass", "#5f5a52", 0.96, emission="#8a7656", strength=1.0)
    glass = fc.material("coit_far_windows", "#4a4c48", 0.6)
    root_obj = LI.root("coit_tower_far", "coit-tower", topM=TOP)
    root_obj["near"] = "models/" + FILENAME

    import json
    site = LK.site("coit-tower")
    base = LK.record(site, "201006.0006230")
    with open(os.path.join(fc.BLENDER_DIR, "data", "coit-stair.json"), encoding="utf8") as file:
        stair = json.load(file)
    base = {**base, "footprint": stair["galleryFootprint"]}
    body = fc.MeshBuilder()
    LI.banded_walls(body, base, [(base["topY"] - 0.45, base_mat), (base["topY"], cement)], top_mat=base_mat)
    # The gallery windows as dark bands, a little proud of each long wall facing away from the stair.
    ring = LK.ring_bl(base)
    for i, (x, y) in enumerate(ring):
        bx, by = ring[(i + 1) % len(ring)]
        length = math.hypot(bx - x, by - y)
        if length < 2.4 or min(y, by) > stair["galleryFront"] - 0.15:
            continue
        angle = math.atan2(by - y, bx - x)
        LK.box_on(body, (x + bx) / 2 + math.sin(angle) * .03, (y + by) / 2 - math.cos(angle) * .03,
                  0.6, 4.8, length - 0.7, .08, angle, glass)
    # The north stair: four flights as stepped blocks.
    mid, half = stair["center"], stair["width"] / 2
    front, n = stair["galleryFront"], stair["count"]
    for k in range(4):
        i0, i1 = k * n // 4, (k + 1) * n // 4
        far = stair["outerEnd"] - i0 * stair["run"]
        near = stair["outerEnd"] - i1 * stair["run"] if k < 3 else front
        level = stair["firstTop"] + (i1 - 1) * stair["rise"]
        body.box(mid - half, near, -4.6, mid + half, far, level, base_mat, skip=("-z", "-y"))
    cylinder_uv(body.build("far_gallery", parent=root_obj))

    shaft = fc.MeshBuilder()

    def point(radius, angle, h):
        return (radius * math.cos(angle), radius * math.sin(angle), h)

    def fluted(radius, h, depth):
        # Two points a flute: the arris and the middle of the concave face.
        return [point(radius - (depth if j % 2 else 0), math.tau * j / (2 * FLUTES), h) for j in range(2 * FLUTES)]

    z0 = base["topY"] - 0.12
    shaft.loft([fluted(5.64, z0, .17), fluted(5.55, 41, .17), fluted(5.44, 51.4, .15), fluted(5.40, SHAFT_TOP, .02)],
               cement, smooth=False)
    cylinder_uv(shaft.build("far_shaft", parent=root_obj))

    top = fc.MeshBuilder()

    def band(radius, za, zb, mat, seg=24):
        top.lathe([(radius, za), (radius, zb)], seg, mat, smooth=False)

    # Stringcourse, the arcade level (eight piers and eight dark arched bays), the cornice and the
    # band of small lights, the open lantern (eight dark openings) and the coping.
    band(5.60, 51.95, 52.70, cement)
    for bay in range(8):
        a = bay * math.tau / 8
        w = .71 * math.tau / 16  # half the bay's angle (the near model's arch half width share)
        pts = [point(5.40, a - w, 52.70), point(5.40, a + w, 52.70), point(5.40, a + w, 57.27),
               point(5.40, a + w * .55, 58.20), point(5.40, a, 58.46), point(5.40, a - w * .55, 58.20),
               point(5.40, a - w, 57.27)]
        top.poly_n(pts, deep, (math.cos(a), math.sin(a), 0))
        # The pier between this bay and the next.
        p0, p1 = a + w, a + math.tau / 8 - w
        out = lambda t: (math.cos(t), math.sin(t), 0)  # noqa: E731
        top.poly_n([point(5.42, p0, 52.70), point(5.42, p1, 52.70), point(5.42, p1, 59.10), point(5.42, p0, 59.10)], cement, out((p0 + p1) / 2))
        top.poly_n([point(5.42, a - w, 58.20), point(5.42, a + w, 58.20), point(5.42, a + w, 59.10), point(5.42, a - w, 59.10)], cement, out(a))
    band(5.34, 59.08, 59.70, cement)
    band(5.30, 59.70, 60.30, deep)
    band(5.54, 60.30, 60.80, cement)
    top.poly_n([point(5.54, math.tau * j / 24, 60.80) for j in range(24)], cement, (0, 0, 1))
    for bay in range(8):
        a = (bay + .5) * math.tau / 8
        w = .62 * math.tau / 16
        top.poly_n([point(4.84, a - w, 60.80), point(4.84, a + w, 60.80), point(4.84, a + w, 62.4),
                    point(4.84, a, 63.0), point(4.84, a - w, 62.4)], deep, (math.cos(a), math.sin(a), 0))
        p0, p1 = a + w, a + math.tau / 8 - w
        top.poly_n([point(4.86, p0, 60.80), point(4.86, p1, 60.80), point(4.86, p1, 63.70), point(4.86, p0, 63.70)], cement, out((p0 + p1) / 2))
        top.poly_n([point(4.86, a - w, 62.4), point(4.86, a + w, 62.4), point(4.86, a + w, 63.70), point(4.86, a - w, 63.70)], cement, out(a))
    top.lathe([(4.40, 63.70), (4.98, 63.70), (4.98, TOP), (4.40, TOP)], 24, cement, smooth=False)
    cylinder_uv(top.build("far_belvedere", parent=root_obj))
    _export(FAR_FILENAME, FAR_BUDGET, tangents=False)


if __name__ == "__main__":
    if "--far-only" not in fc.script_args():
        build()
    build_far()
