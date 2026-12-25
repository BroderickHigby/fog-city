"""de Young Museum (Herzog & de Meuron, 2005), Golden Gate Park -> public/models/de-young.glb
and its far tier public/models/de-young_far.glb.

Run in headless Blender (its Python has numpy) or any Python with numpy:
    blender -b --factory-startup -noaudio --python-exit-code 1 --python assets/blender/models/de_young.py

Plan and height come from the city record this model replaces (201006.0000063 and its LiDAR
"tower" block in public/tiles/sf/t-14_5.collider.json): a 151 x 76 m body, 14 m to the roof,
the slot court cut in from the north-east end and the inner court beside it, the stub wall that
ends the enclosed galleries at the cafe, and the record's 20 -> 21 edge, which is the Hamon
Tower's top overhanging the north-east facade. The record's tower block sits at the plan centre
(the pipeline's generic tower); the photographs put the tower at the north-east end, so it is
drawn there.

v2 (2026-11-28, second pass):
- The skin is drawn as copper sheets 1.2 m wide and 2.4 m tall on an aligned grid (no courses),
  each embossed with round bumps and dimples of several sizes and punched with perforations of
  several sizes; metal, roughness about 0.5, a strong normal map. The walls are cut into sheet
  cells so the vertex shade carries one large soft image across each facade (the dappled
  canopy light of the real skin) and sheet-to-sheet tone change.
- The Hamon Tower is one continuous twisted volume: a rectangle in the building grid at the
  ground, ruled faces turning to the parallelogram top along the record's overhang edge,
  flaring mostly along the building's length; thin dark window slits flush in the skin and a
  flush glazed observation floor under a copper band.
- The roof is three long bands at slightly different heights joined by folds; the deep wedge
  entrance cut with a sloped soffit; the lobby glass shows a lit interior; the cafe canopy is
  a thin cantilevered plate; the forecourt paving and the entrance stones follow the terrain.
- The far tier (de-young_far.glb, under 3,000 triangles) is swapped in by
  waterfront/ggp-concourse/index.js past 900 m.

v3 (2026-11-30, bridge-deyoung): the copper reads warm brown in sun and in shade (it was a dark metal
that turned black wherever the sun did not reach).
- Skin: low metalness, a red-brown base, and every wall sheet is its own quad mapped to one of the 32
  sheets of the texture, so the sheet seams follow the geometry and no two neighbours match. Each sheet
  has its own tone (about 12 %) in the vertex colour. The dot sizes follow a canopy picture that is cut
  into 0.3 m cells, so the wall shows a mosaic from the lawn, dots near.
- Tower: sheets 1.2 m wide in rows of 1.1 m, a darker shadow under each floor's window band, a pale
  glazed observation floor that mirrors the sky, and a louvred copper screen above it (alpha mask, one
  sided: the sky shows through).
- Roof: grey-brown standing-seam trays running the length of the building, long ribs, nine white
  skylights, the two court cuts.
- The lawn palms are no longer in this file: waterfront/ggp-concourse/de-young-garden.js stands the
  game's date palm models there.

Materials are drawn here and in ggp_kit. Glazing materials are light_office_glass, so the lobby,
the court glass, the tower slits and the observation floor glow at night. Reference photographs
(Wikimedia Commons, listed in the asset-pass SOURCES.md) were used for comparison only.

Frame: glTF metres, origin on the ground at the plan centre, front (the Music Concourse
facade) toward -z. Placement: content/landmarks.json "de-young".
"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "lib"))
import ggp_kit as K  # noqa: E402

RECORD = "201006.0000063"
TERRAIN = K.Terrain(["t-14_5", "t-13_5", "t-14_4", "t-13_4"])
rec = {b["id"]: b for b in K.tile_records("t-14_5")["buildings"]}
fp = rec[RECORD]["footprint"]
OX = sum(fp[i][0] for i in (1, 2, 7, 21)) / 4
OZ = sum(fp[i][1] for i in (1, 2, 7, 21)) / 4
x6, z6 = fp[6]
x7, z7 = fp[7]
HEADING = (math.degrees(math.atan2(x7 - x6, -(z7 - z6))) + 90) % 360
F = K.Frame(OX, OZ, HEADING)
G0 = TERRAIN(OX, OZ)
M = [F.to_model(x, z) for x, z in fp]


def ground(mx, mz):
    """Terrain height in the model frame (0 = the placement height at the origin)."""
    return TERRAIN(*F.to_world(mx, mz)) - G0


FLOOR = rec[RECORD]["baseY"] - G0
ROOF = FLOOR + 14.0
NE = (M[7][0] + M[8][0] + M[16][0] + M[19][0]) / 4
SW = (M[1][0] + M[2][0]) / 2
FRONT = (M[2][1] + M[3][1] + M[6][1] + M[7][1]) / 4
BACK = (M[0][1] + M[1][1]) / 2
CAFE_X = M[3][0]
SKIRT = -6.0
SHEET = (1.2, 2.4)

kit = K.Kit()
rng = np.random.default_rng(1894)

# ------------------------------------------------------------------ textures


def copper_set(N=2048, size=9.6, seed=5):
    """Copper sheets 1.2 x 2.4 m on an aligned grid (8 x 4 sheets a tile), embossed bumps and dimples of
    several sizes and perforations of several sizes. The sizes follow a soft canopy-light picture cut into
    0.3 m cells (the real skin is a photograph of tree canopy turned into dot sizes). 213 px/m."""
    u, v = K.grid_uv(N, N)
    X, Y = u * size, (1 - v) * size
    col, row = np.floor(X / 1.2), np.floor(Y / 2.4)
    lx, ly = X % 1.2, Y % 2.4
    edge = np.minimum(np.minimum(lx, 1.2 - lx), np.minimum(ly, 2.4 - ly))
    sid = col * 7 + row * 31
    # the dappled-light field: soft blobs (period = tile), sheet by sheet a little different
    field = K.noise(N, seed, beta=3.0, low=1.5)
    field = K.smooth(-1.3, 1.5, field + 0.35 * K.noise(N, seed + 1, beta=2.0, low=5))
    cell_m = 0.3
    ci_, cj_ = np.floor(X / cell_m), np.floor(Y / cell_m)
    ix = np.clip(((ci_ + 0.5) * cell_m / size * N).astype(int), 0, N - 1)
    iy = np.clip(((1 - (cj_ + 0.5) * cell_m / size) * N).astype(int), 0, N - 1)
    jit = (np.abs(np.sin(ci_ * 91.7 + cj_ * 37.3) * 43758.5453) % 1.0 - 0.5) * 0.34
    mosaic = np.round(np.clip(field[iy, ix] + jit, 0, 1) * 5) / 5  # six steps, cell by cell
    pitch = 0.075
    gx, gy = X / pitch, Y / pitch
    rowi = np.floor(gy)
    shift = (rowi % 2) * 0.5
    cx = np.floor(gx - shift) + 0.5 + shift
    cy = rowi + 0.5
    d = np.hypot(gx - cx, gy - cy) * pitch
    ci = np.floor(gx - shift)
    cell = np.abs(np.sin(ci * 12.9898 + rowi * 78.233) * 43758.5453) % 1.0
    # bumps out where the picture is bright, dimples in where it is mid, perforations in the dark
    f = mosaic
    r_bump = np.where(f > 0.55, 0.010 + 0.022 * (f - 0.55) / 0.45 + 0.004 * cell, 0.0)
    r_dim = np.where((f > 0.22) & (f <= 0.55), 0.009 + 0.016 * (f - 0.22) / 0.33, 0.0)
    r_hole = np.where(f <= 0.32, np.where(cell < 0.8, 0.007 + 0.012 * cell, 0.0), 0.0)
    bump = np.sqrt(np.clip(1 - (d / np.maximum(r_bump, 1e-6)) ** 2, 0, 1)) * (r_bump > 0)
    dim = np.sqrt(np.clip(1 - (d / np.maximum(r_dim, 1e-6)) ** 2, 0, 1)) * (r_dim > 0)
    hole = (d < r_hole) & (r_hole > 0)
    keep = edge > 0.035  # no relief on the sheet borders
    bump, dim, hole = bump * keep, dim * keep, hole & keep
    height = 1.0 * bump - 0.8 * dim - 1.4 * hole
    seam = edge < 0.011
    height = height - 1.0 * seam - 0.25 * K.smooth(0.03, 0.0, edge)
    # colour: warm red-brown copper, each sheet its own hue, dark run-off streaks and a little grey-green bloom
    tone = 0.97 + 0.04 * np.sin(sid * 1.93) + 0.035 * K.noise(N, seed + 2, beta=2.0, low=4, stretch=(0.3, 4.0))
    hue = 0.5 + 0.5 * np.sin(sid * 0.77 + 1.0)
    warm = K.lin((184, 134, 102))
    red = K.lin((170, 118, 98))
    base = (warm * (1 - hue[..., None]) + red * hue[..., None]) * tone[..., None]
    streak = K.smooth(0.9, 2.1, K.noise(N, seed + 3, beta=2.2, low=3, stretch=(0.22, 4.0)))
    base = base * (1 - 0.34 * streak[..., None]) + K.lin((104, 90, 78)) * 0.34 * streak[..., None]
    bloom = K.smooth(1.25, 2.5, K.noise(N, seed + 6, beta=2.6, low=2)) * 0.2
    base = base * (1 - bloom[..., None]) + K.lin((104, 124, 108)) * bloom[..., None]
    base = base * (0.80 + 0.38 * mosaic[..., None])  # the canopy picture, held as tone when the dots are too small to see
    rim = K.smooth(0.0, 0.35, bump + dim) * (1 - K.smooth(0.35, 0.9, bump + dim))
    base = base * (1 + 0.34 * bump[..., None] - 0.2 * rim[..., None] - 0.22 * dim[..., None])
    base = np.where(hole[..., None], K.lin((40, 27, 22)), base)
    base = base * (1 - 0.16 * K.smooth(0.075, 0.011, edge))[..., None]  # a soft dark band keeps the joint at a distance
    base = np.where(seam[..., None], base * 0.42, base)
    rough = np.clip(0.6 + 0.06 * K.noise(N, seed + 4, beta=1.4, low=8) - 0.1 * bump + 0.14 * streak + 0.4 * hole, 0.3, 1)
    metal = np.clip(0.9 - 0.4 * streak - 0.9 * hole - 0.3 * seam, 0, 1)
    mr = np.stack([np.full_like(rough, 255), rough * 255, metal * 255], -1).astype(np.uint8)
    return K.srgb8(base), K.normal_map(K.blur(height, 0.7), 7.0), mr


def roof_set(N=1024, size=19.2, seed=41):
    """The roof from the tower: grey-brown copper trays 0.6 m wide running the length of the building
    (image x), standing seams between them, tray ends every 3.2 m staggered, worn and rain-marked."""
    u, v = K.grid_uv(N, N)
    X, Y = u * size, (1 - v) * size
    tray = np.floor(Y / 0.6)
    ly = Y % 0.6
    seam_d = np.minimum(ly, 0.6 - ly)
    shift = (tray * 1.37) % 3.2
    lx = (X + shift) % 3.2
    joint = np.minimum(lx, 3.2 - lx) < 0.014
    pid = tray * 13 + np.floor((X + shift) / 3.2) * 7
    h = np.abs(np.sin(pid * 12.9898) * 43758.5453) % 1.0
    n1 = K.noise(N, seed, beta=2.4, low=2, stretch=(4.0, 0.4))  # streaks along the trays
    n2 = K.noise(N, seed + 1, beta=1.2, low=12)
    tone = 0.86 + 0.2 * h + 0.07 * n1 + 0.04 * n2
    warm = K.lin((122, 98, 86))
    grey = K.lin((110, 96, 92))
    mix = K.smooth(-1.4, 1.4, K.noise(N, seed + 2, beta=2.2, low=4))
    base = (warm * (1 - mix[..., None]) + grey * mix[..., None]) * tone[..., None]
    stand = K.smooth(0.03, 0.0, seam_d)
    base = base * (1 - 0.45 * stand[..., None])
    base = np.where(joint[..., None], base * 0.6, base)
    height = stand * 1.0 - 0.4 * joint + 0.08 * n2
    rough = np.clip(0.66 + 0.08 * n2 - 0.1 * h, 0.3, 1)
    mr = np.stack([np.full_like(rough, 255), rough * 255, np.full_like(rough, 0.25 * 255)], -1).astype(np.uint8)
    return K.srgb8(base), K.normal_map(K.blur(height, 0.8), 3.0), mr


def screen_set(N=512, size=2.4, seed=17):
    """The perforated copper screen round the top of the tower, with alpha: louvres 0.41 m tall with open
    slots between them, round holes of several sizes in the louvres. RGBA."""
    u, v = K.grid_uv(N, N)
    X, Y = u * size, (1 - v) * size
    ly = Y % 0.6
    slot = ly > 0.41
    pitch = 0.12
    gx, gy = X / pitch, Y / pitch
    rowi = np.floor(gy)
    sh = (rowi % 2) * 0.5
    d = np.hypot(gx - (np.floor(gx - sh) + 0.5 + sh), gy - (rowi + 0.5)) * pitch
    cell = np.abs(np.sin(np.floor(gx - sh) * 12.9898 + rowi * 78.233) * 43758.5453) % 1.0
    hole = (d < 0.016 + 0.026 * cell) & (ly > 0.05) & (ly < 0.36)
    n = K.noise(N, seed, beta=2.0, low=3, stretch=(0.3, 3.0))
    base = K.lin((178, 128, 98)) * (0.92 + 0.08 * n)[..., None]
    base = base * np.where((ly < 0.04) | ((ly > 0.37) & ~slot), 0.6, 1.0)[..., None]
    alpha = np.where(slot | hole, 0.0, 1.0)
    rgba = np.concatenate([K.srgb8(base), (alpha * 255).astype(np.uint8)[..., None]], -1)
    return rgba


def glass_set(N=512, size=6.4, lit=0.92, seed=9, interior=True, pane=(30, 34, 37), pane_metal=0.35, paint=None):
    """Lobby glazing: dark reflective glass on 1.6 m mullions; behind it a hint of the lit lobby
    (pale floor line, ceiling with light strips); warm emissive panes for the night."""
    u, v = K.grid_uv(N, N)
    X, Y = u * size, (1 - v) * size
    mx = np.minimum(X % 1.6, 1.6 - X % 1.6)
    my = Y % 6.4
    frame = (mx < 0.035) | (my < 0.05) | (np.abs(my - 4.1) < 0.04)
    refl = 0.5 + 0.5 * K.noise(N, seed, beta=3.0, low=1.5, stretch=(1.0, 0.3))
    alb = K.lin(pane) * (0.8 + 0.4 * refl[..., None])
    if paint == "sky":
        # a painted reflection of the sky: blue with soft pale cloud (the scene gives a mirror nothing to reflect)
        cloud = K.smooth(0.2, 1.5, K.noise(N, seed + 5, beta=2.6, low=1.5, stretch=(1.0, 0.45)))
        alb = K.lin((138, 176, 222)) * (0.9 + 0.2 * refl[..., None]) * (1 - cloud[..., None]) + K.lin((232, 238, 244)) * cloud[..., None]
    elif paint == "park":
        # the lobby glass under the overhang: pale sky high in the pane, the lawn and the trees low in it
        sky = K.lin((120, 142, 164)) * (0.85 + 0.3 * refl[..., None])
        trees = K.smooth(0.3, -0.5, K.noise(N, seed + 6, beta=2.2, low=3, stretch=(1.0, 0.5)) + (my - 2.6) * 0.9)
        lawn = K.smooth(1.2, 0.5, my)
        alb = sky * (1 - trees[..., None]) + K.lin((44, 66, 44)) * trees[..., None]
        alb = alb * (1 - lawn[..., None]) + K.lin((84, 124, 62)) * lawn[..., None]
    if interior:
        floor_line = K.smooth(0.5, 0.0, my) * 0.9
        ceiling = K.smooth(3.4, 3.9, my) * (1 - K.smooth(4.0, 4.1, my))
        strip = ceiling * (np.abs(((X * 0.9) % 1.0) - 0.5) < 0.18)
        warm_band = K.smooth(0.6, 1.4, my) * (1 - K.smooth(2.6, 3.3, my)) * 0.025
        alb = alb + (floor_line * 0.10 + ceiling * 0.09 + strip * 0.36 + warm_band)[..., None] * np.array([1.0, 0.95, 0.86])
    alb = np.where(frame[..., None], K.lin((44, 38, 34)), alb)
    rough = np.where(frame, 0.45, 0.06)
    metal = np.where(frame, 0.75, pane_metal)
    mr = np.stack([np.full_like(rough, 255), rough * 255, metal * 255], -1).astype(np.uint8)
    pid = np.floor(X / 1.6) + 7 * np.floor(Y / 6.4)
    on = (np.sin(pid * 12.9898) * 43758.5453) % 1.0 < lit
    warm = np.array([1.0, 0.74, 0.46]) * (0.32 + 0.12 * ((np.sin(pid * 3.1) + 1) / 2))[..., None]
    glow = np.where((on & ~frame)[..., None], warm * (0.55 + 0.45 * K.smooth(1.0, 3.8, my))[..., None], 0.0)
    return K.srgb8(alb), mr, K.srgb8(glow)


def paving_set(N=512, size=4.8, seed=21):
    """Buff concrete pavers 1.2 x 0.6 m, stack bond, the forecourt and terraces."""
    u, v = K.grid_uv(N, N)
    X, Y = u * size, v * size
    lx, ly = X % 1.2, Y % 0.6
    edge = np.minimum(np.minimum(lx, 1.2 - lx), np.minimum(ly, 0.6 - ly))
    pid = np.floor(X / 1.2) * 13 + np.floor(Y / 0.6) * 7
    n1 = K.noise(N, seed, beta=1.2, low=10)
    n2 = K.noise(N, seed + 1, beta=2.4, low=2)
    tone = 0.92 + 0.05 * np.sin(pid * 2.3) + 0.04 * n1 + 0.05 * n2
    alb = K.lin((160, 154, 144)) * tone[..., None]
    alb = np.where((edge < 0.008)[..., None], K.lin((100, 96, 90)), alb)
    h = 0.15 * n1 - K.smooth(0.02, 0.0, edge) * 1.0
    rough = np.clip(0.82 + 0.06 * n1, 0, 1)
    mr = np.stack([np.full_like(rough, 255), rough * 255, np.zeros_like(rough)], -1).astype(np.uint8)
    return K.srgb8(alb), K.normal_map(h, 2.0), mr


def slate_set(N=512, size=2.0, seed=33):
    """Broken slate chips in the slot courts."""
    n = K.noise(N, seed, beta=1.0, low=40)
    cells = K.noise(N, seed + 1, beta=2.2, low=14)
    chip = np.abs(np.sin(cells * 3.0))
    alb = K.lin((58, 62, 66)) * (0.75 + 0.35 * chip + 0.08 * n)[..., None]
    alb = alb * np.array([1.0, 1.02, 1.08])
    h = chip + 0.2 * n
    rough = np.clip(0.75 - 0.2 * chip, 0, 1)
    mr = np.stack([np.full_like(rough, 255), rough * 255, np.zeros_like(rough)], -1).astype(np.uint8)
    return K.srgb8(alb), K.normal_map(h, 6.0), mr


ca, cn, cm = copper_set()
T_CU = (kit.texture(ca, "copper sheets", size=1024, q=3), kit.texture(cn, "copper relief", q=7), kit.texture(cm, "copper metal roughness", size=512, q=8))
CU_METAL = 0.22  # the skin is a weathered sheet, not a mirror: it keeps its brown in shade
COPPER = kit.material("de_young_copper", base=T_CU[0], normal=T_CU[1], mr=T_CU[2], rough=1.0, metal=CU_METAL, tile=(9.6, 9.6))
ra_, rn_, rm_ = roof_set()
COPPER_ROOF = kit.material("de_young_copper_roof", base=kit.texture(ra_, "roof trays", q=4), normal=kit.texture(rn_, "roof seams", size=512, q=6),
                           mr=kit.texture(rm_, "roof metal roughness", size=128, q=8), rough=1.0, metal=1.0, tile=(19.2, 19.2))
SOFFIT = kit.material("de_young_copper_soffit", color=(232, 224, 220), base=T_CU[0], normal=T_CU[1], mr=T_CU[2], rough=1.0, metal=CU_METAL, tile=(9.6, 9.6))
SCREEN = kit.material("de_young_copper_screen", base=kit.texture(screen_set(), "tower screen"), rough=0.6, metal=CU_METAL, cutoff=0.5, tile=(2.4, 2.4))
ga, gm, ge = glass_set(pane_metal=0.0, paint="park")
LOBBY = dict(base=kit.texture(ga, "lobby glazing"), mr=kit.texture(gm, "glazing metal roughness"), emissive=(1, 1, 1), emissive_tex=kit.texture(ge, "lit lobby"),
             rough=1.0, metal=1.0, tile=(6.4, 6.4))
GLASS = kit.material("light_office_glass", **LOBBY)
# what the game takes away once the rooms behind are there (waterfront/de-young/house.mjs): the ground floor's panes and the door frames
LOW_GLASS = kit.material("light_office_glass.004", **LOBBY)
sa_, sm_, se_ = glass_set(lit=0.55, seed=4, interior=False, pane_metal=0.0, paint="sky")
T_SKY_GLASS = (kit.texture(sa_, "tower glazing"), kit.texture(sm_, "tower glazing metal roughness"))
STRIP = kit.material("light_office_glass.002", color=(176, 180, 184), base=T_SKY_GLASS[0], mr=T_SKY_GLASS[1],
                     emissive=(0.9, 0.9, 0.9), emissive_tex=kit.texture(se_, "tower slit glow"), rough=1.0, metal=1.0, tile=(6.4, 6.4))
_, _, oe_ = glass_set(lit=1.0, seed=8, interior=False)
OBS = kit.material("light_office_glass.003", color=(255, 255, 255), base=T_SKY_GLASS[0], mr=T_SKY_GLASS[1],
                   emissive=(1, 1, 1), emissive_tex=kit.texture(oe_, "observation glow"), rough=1.0, metal=1.0, tile=(6.4, 6.4))
pa, pn, pm = paving_set()
PAVING = kit.material("de_young_paving", base=kit.texture(pa, "court pavers", q=2), normal=kit.texture(pn, "paver relief", size=256, q=4),
                      mr=kit.texture(pm, "paver roughness", size=128, q=8), rough=1.0, tile=(4.8, 4.8))
sa, sn, sm = slate_set()
T_SL = (kit.texture(sa, "slate chips", size=256), kit.texture(sn, "slate relief", size=256, q=4), kit.texture(sm, "slate roughness", size=128, q=8))
SLATE = kit.material("de_young_slate", base=T_SL[0], normal=T_SL[1], mr=T_SL[2], rough=1.0, tile=(2.0, 2.0))
STONE = kit.material("de_young_court_stone", color=(198, 190, 176), base=T_SL[0], normal=T_SL[1], mr=T_SL[2], rough=1.0, tile=(1.7, 1.7))
FOLIAGE = kit.material("de_young_foliage", base=kit.texture(K.foliage_atlas(), "fern and eucalyptus"), rough=0.85, double=True, cutoff=0.5)
BARK = kit.material("de_young_bark", color=(176, 164, 146), rough=0.9)
FERN_TRUNK = kit.material("de_young_fern_trunk", color=(74, 56, 40), rough=0.95)
SKYLIGHT = kit.material("de_young_skylight", color=(236, 240, 240), rough=0.45)
WATER = kit.material("de_young_pool_water", color=(30, 46, 44), rough=0.03)
BRONZE = kit.material("de_young_bronze", color=(86, 64, 44), rough=0.42, metal=0.9)
PLANT = kit.material("de_young_planting", color=(96, 132, 70), base=T_SL[0], normal=T_SL[1], rough=1.0, tile=(0.9, 0.9))
FIN = kit.material("de_young_bronze_fin", color=(60, 48, 38), rough=0.45, metal=0.7)
DOOR_FRAME = kit.material("de_young_door_frame", color=(60, 48, 38), rough=0.45, metal=0.7)
FURN = kit.material("de_young_cafe_furniture", color=(70, 72, 74), rough=0.5, metal=0.6)

# ------------------------------------------------------------------ sheets
# Every copper quad no larger than a sheet is one sheet of the skin: it takes one of the texture's 32 sheets
# (so its seams lie on its own edges and no two neighbours match) and the vertex colour gives it its own tone.
# kit.poly is wrapped for that; PANEL keeps, vertex by vertex in batch order, the quad's centre and two hashes.
PANEL = {}
PANEL_MATS = {COPPER, SOFFIT, SCREEN}
SHEET_MATS = {COPPER, SOFFIT}
_kit_poly = kit.poly


def _hash01(c, k):
    return float(abs(math.sin(c[0] * 12.9898 * k + c[1] * 78.233 + c[2] * 37.719 * k + k * 3.1) * 43758.5453) % 1.0)


def sheet_uv(w, h, c):
    """Texture corners (P0 bottom left, P1 bottom right, P2 top right, P3 top left) of one sheet for a w x h quad."""
    col, row = int(_hash01(c, 1.0) * 8) % 8, int(_hash01(c, 2.0) * 4) % 4
    x0 = col * 1.2
    x1 = x0 + (1.2 if w >= 0.8 else w)
    if h >= 2.0:
        y0, y1 = row * 2.4, row * 2.4 + 2.4
    elif _hash01(c, 3.0) < 0.5:
        y0, y1 = row * 2.4, row * 2.4 + h
    else:
        y0, y1 = row * 2.4 + 2.4 - h, row * 2.4 + 2.4
    return [(x0 / 9.6, 1 - y0 / 9.6), (x1 / 9.6, 1 - y0 / 9.6), (x1 / 9.6, 1 - y1 / 9.6), (x0 / 9.6, 1 - y1 / 9.6)]


def panel_poly(pts, mat, uv=None, **kw):
    b = kit._batch(mat)
    before = b.count
    c = None
    if mat in PANEL_MATS:
        P = np.asarray(pts, dtype=np.float64).reshape(-1, 3)
        c = P.mean(0)
        if mat in SHEET_MATS and uv is None and len(P) == 4:
            e1, e3 = P[1] - P[0], P[3] - P[0]
            w, h = float(np.linalg.norm(e1)), float(np.linalg.norm(e3))
            if 0.2 <= w <= 1.27 and 0.2 <= h <= 2.55 and abs(e3[1]) > 0.8 * h and abs(e1[1]) < 0.35 * w:
                uv = sheet_uv(w, h, c)
    _kit_poly(pts, mat, uv=uv, **kw)
    n = b.count - before
    if c is not None and n:
        PANEL.setdefault(mat, []).append(np.repeat([[c[0], c[1], c[2], _hash01(c, 5.0), _hash01(c, 7.0)]], n, 0))


kit.poly = panel_poly

# ------------------------------------------------------------------ plan

RECESS = (NE + 8.0, 2.5, 6.5)  # (x0, x1, depth): the lobby glass under the overhang along the front
ENTRY = (-24.0, -6.0, 13.0)  # the deep wedge entrance cut: x0, x1 at the facade, depth
WEDGE = [(NE, M[19][1]), M[18], M[17], (NE, M[16][1])]  # slot court open to the north-east
COURT = [M[13], M[12], M[11], M[10]]
LINK = (M[9][0], M[9][1] + 1.3, M[9][1] - 1.3)  # the narrow glazed slot to the inner court
WEDGE_POLY = WEDGE
COURT_POLY = [M[9]] + COURT
SPLIT = FLOOR + 5.6  # top of the ground floor: soffit of the overhang
# three long roof bands (front, middle, back) and their heights above ROOF
BANDS = [(FRONT, -24.0, 0.0), (-24.0, 12.0, 0.7), (12.0, BACK, 0.3)]
FOLD = 2.6  # the middle band must hold both courts and the slot whole (z -21.9 .. 10.4)  # width of the sloped fold between bands


def _inside(p, poly):
    x, z = p
    c = False
    for i in range(len(poly)):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % len(poly)]
        if (z1 > z) != (z2 > z) and x < x1 + (z - z1) * (x2 - x1) / (z2 - z1):
            c = not c
    return c


def roof_at(z):
    """Roof height (relative to ROOF) across the bands, with sloped folds between them."""
    for k in range(len(BANDS) - 1):
        zb = BANDS[k][1]
        if abs(z - zb) < FOLD / 2:
            t = (z - (zb - FOLD / 2)) / FOLD
            return BANDS[k][2] + (BANDS[k + 1][2] - BANDS[k][2]) * t
    for z0, z1, h in BANDS:
        if z0 - 1e-6 <= z <= z1 + 1e-6:
            return h
    return 0.0


def cheek(side, z):
    """x of the entrance cut's cheek at depth z (side -1 left, +1 right)."""
    e0, e1, edep = ENTRY
    cx = (e0 + e1) / 2
    xf = e0 if side < 0 else e1
    xb = cx + side * 2.5
    return xf + (xb - xf) * (z - FRONT) / edep


def outline(lower):
    pts = [(NE, FRONT)]
    if lower:
        x0, x1, dep = RECESS
        e0, e1, edep = ENTRY
        zd = FRONT + dep
        pts += [(x0, FRONT), (x0, zd), (cheek(-1, zd), zd), (cheek(-1, FRONT + edep), FRONT + edep),
                (cheek(1, FRONT + edep), FRONT + edep), (cheek(1, zd), zd), (x1, zd), (x1, FRONT)]
    pts += [(CAFE_X, FRONT), (CAFE_X, -5.0), (SW, -5.0), (SW, BACK), (NE, BACK)]
    pts += WEDGE
    pts += [(NE, LINK[1]), (LINK[0], LINK[1])] + COURT + [(LINK[0], LINK[2]), (NE, LINK[2])]
    return pts


def edge_kind(a, b):
    """Is this outline edge a court or slot face (glazed below, darker)?"""
    on_ne = abs(a[0] - NE) < 0.01 and abs(b[0] - NE) < 0.01
    on_rect = on_ne or abs(a[1] - b[1]) < 0.01 and (abs(a[1] - FRONT) < 0.01 or abs(a[1] - BACK) < 0.01) or abs(a[0] - b[0]) < 0.01 and (abs(a[0] - SW) < 0.01 or abs(a[0] - CAFE_X) < 0.01)
    return not on_rect


# ------------------------------------------------------------------ body


def build_body():
    low, up = K.ccw(outline(True)), K.ccw(outline(False))
    # ground floor: copper to the skirt; lobby glass in the overhang recess, glazing on the courts
    for i in range(len(low)):
        a, b = low[i], low[(i + 1) % len(low)]
        L = math.dist(a, b)
        if L < 0.05:
            continue
        ops = []
        in_recess = abs(a[1] - b[1]) > 0.01 or abs(a[1] - FRONT) > 0.01
        recess_face = RECESS[0] - 0.1 <= min(a[0], b[0]) and max(a[0], b[0]) <= RECESS[1] + 0.1 and a[1] > FRONT + 0.1 and b[1] > FRONT + 0.1
        if recess_face:
            ops = [(0.3, L - 0.3, FLOOR, SPLIT - 0.35)]
        elif edge_kind(a, b) and L > 3 and in_recess:
            ops = [(0.6 + k, min(L - 0.6, k + 7.5), FLOOR + 0.25, SPLIT - 0.6) for k in np.arange(0.0, L - 2, 9.0)]
        elif abs(a[1] - FRONT) < 0.01 and abs(b[1] - FRONT) < 0.01 and min(a[0], b[0]) > RECESS[1] - 1 and L > 10:
            ops = [(u, u + 9.6, FLOOR, FLOOR + 3.9) for u in (6.4, 28.8)]  # shop and cafe glass
        elif abs(a[0] - CAFE_X) < 0.01 and abs(b[0] - CAFE_X) < 0.01:
            ops = [(0.5, L - 0.5, FLOOR, FLOOR + 4.6)]
        kit.wall(a, b, SKIRT, SPLIT, COPPER, ops, LOW_GLASS, depth=0.45, cell=SHEET)
        # bronze mullion fins on long glazed runs
        for o in ops:
            if o[1] - o[0] > 5:
                d = (np.subtract(b, a) / L)
                n = np.array([-d[1], d[0]])
                for uu in np.arange(o[0] + 1.6, o[1] - 0.3, 1.6):
                    p = np.array(a) + d * uu - n * 0.45
                    kit.walls([tuple(p - d * 0.04), tuple(p - d * 0.04 + n * 0.3), tuple(p + d * 0.04 + n * 0.3), tuple(p + d * 0.04)], o[2], o[3], FIN)
    # galleries: copper up to the band roof (sloped where an edge crosses a fold); slit windows;
    # the front wall is cut open over the entrance
    for i in range(len(up)):
        a, b = up[i], up[(i + 1) % len(up)]
        L = math.dist(a, b)
        if L < 0.05:
            continue
        ops = []
        front = abs(a[1] - FRONT) < 0.01 and abs(b[1] - FRONT) < 0.01
        if front and L > 60:
            ops = [(u, u + 0.9, SPLIT + 1.5, ROOF - 2.2) for u in (L * 0.15, L * 0.71)]
            e0, e1, _ = ENTRY
            ua, ub = abs(e0 - a[0]), abs(e1 - a[0])
            ops.append((min(ua, ub), max(ua, ub), SPLIT, ROOF - 3.0, "open"))
        if abs(a[0] - SW) < 0.01 and abs(b[0] - SW) < 0.01:
            ops = [(L * 0.4, L * 0.4 + 1.1, SPLIT + 0.8, ROOF - 3.0)]
        wall_to_roof(a, b, SPLIT, ops)
    # soffit of the lobby overhang, open where the entrance cut rises
    x0, x1, dep = RECESS
    zd = FRONT + dep
    kit.flat([(x0, FRONT), (ENTRY[0], FRONT), (cheek(-1, zd), zd), (x0, zd)], SPLIT, SOFFIT, down=True)
    kit.flat([(ENTRY[1], FRONT), (x1, FRONT), (x1, zd), (cheek(1, zd), zd)], SPLIT, SOFFIT, down=True)


def wall_to_roof(a, b, y0, ops=(), mat=None):
    """A copper wall from y0 up to the roof band over its edge, split where it crosses a fold."""
    mat = COPPER if mat is None else mat
    cuts = [0.0, 1.0]
    for z0, z1, _ in BANDS[:-1]:
        for zc in (z1 - FOLD / 2, z1 + FOLD / 2):
            if (a[1] - zc) * (b[1] - zc) < 0:
                cuts.append((zc - a[1]) / (b[1] - a[1]))
    cuts = sorted(cuts)
    L = math.dist(a, b)
    for t0, t1 in zip(cuts, cuts[1:]):
        p = (a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0)
        q = (a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1)
        hp, hq = ROOF + roof_at(p[1]) + 0.45, ROOF + roof_at(q[1]) + 0.45
        sub = [(o[0] - t0 * L, o[1] - t0 * L) + tuple(o[2:]) for o in ops if t0 * L <= o[0] and o[1] <= t1 * L + 1e-6]
        kit.wall(p, q, y0, min(hp, hq), mat, sub, GLASS, depth=0.6, cell=SHEET)
        if abs(hp - hq) > 0.01:
            kit.poly([(p[0], min(hp, hq), p[1]), (q[0], min(hp, hq), q[1]), (q[0], hq, q[1]), (p[0], hp, p[1])], mat)


def build_entry():
    """The deep wedge cut over the main entrance: the soffit rises from the doors to the facade,
    the copper cheeks fold in from the facade, the glass doors at the back of the cut."""
    e0, e1, edep = ENTRY
    hi, lo = ROOF - 3.0, SPLIT
    zb = FRONT + edep
    for side in (-1, 1):
        steps = 8
        for k in range(steps):
            z0, z1 = FRONT + edep * k / steps, FRONT + edep * (k + 1) / steps
            x0, x1 = cheek(side, z0), cheek(side, z1)
            t0, t1 = hi + (lo - hi) * (z0 - FRONT) / edep, hi + (lo - hi) * (z1 - FRONT) / edep
            kit.poly([(x0, SPLIT, z0), (x1, SPLIT, z1), (x1, t1, z1), (x0, t0, z0)], SOFFIT, face=(-side, 0, 0))
    kit.poly([(e0, hi, FRONT), (e1, hi, FRONT), (cheek(1, zb), lo, zb), (cheek(-1, zb), lo, zb)], SOFFIT, face=(0, -1, -0.3))
    # door frames at the back of the cut
    for xx in np.arange(cheek(-1, zb) + 1.25, cheek(1, zb) - 0.2, 1.25):
        kit.box(xx - 0.04, FLOOR, zb - 0.7, xx + 0.04, lo - 0.3, zb - 0.45, DOOR_FRAME)
    kit.box(cheek(-1, zb), lo - 0.6, zb - 0.75, cheek(1, zb), lo - 0.3, zb - 0.45, DOOR_FRAME)


def roof_box(x0, y0, z0, x1, y1, z1, mat):
    """A box on the roof with its top facing up (kit.box winds its top downward, which left the skylights open)."""
    ring = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
    kit.walls(ring, y0, y1, mat)
    kit.flat(ring, y1, mat)


def build_roof():
    """Three long copper bands at slightly different heights joined by folds, the courts cut
    through the middle band, the canopy plate over the cafe terrace, standing seams, skylights."""
    f0 = BANDS[0][1] - FOLD / 2
    f1 = BANDS[0][1] + FOLD / 2
    g0 = BANDS[1][1] - FOLD / 2
    g1 = BANDS[1][1] + FOLD / 2
    h = [ROOF + bb[2] + 0.45 for bb in BANDS]
    kit.flat([(NE, FRONT), (SW, FRONT), (SW, f0), (NE, f0)], h[0], COPPER_ROOF)
    assert f1 < min(z for _, z in COURT_POLY) - 0.3 and g0 > max(M[19][1], M[18][1]) + 0.2, "a court crosses a fold"
    mid = [(NE, f1), (SW, f1), (SW, g0), (NE, g0), (NE, M[19][1]), M[18], M[17], (NE, M[16][1]),
           (NE, LINK[1]), (LINK[0], LINK[1])] + COURT + [(LINK[0], LINK[2]), (NE, LINK[2])]
    kit.flat(mid, h[1], COPPER_ROOF)
    kit.flat([(NE, g1), (SW, g1), (SW, BACK), (NE, BACK)], h[2], COPPER_ROOF)
    for za, zb_, ha, hb in ((f0, f1, h[0], h[1]), (g0, g1, h[1], h[2])):
        kit.poly([(NE, ha, za), (SW, ha, za), (SW, hb, zb_), (NE, hb, zb_)], COPPER_ROOF, face=(0, 1, 0))
    # court edges: copper upstands round the openings so the roof reads as a plate with cuts
    for poly in (WEDGE_POLY, COURT_POLY):
        pts = K.ccw(poly)[::-1]
        for a, b in zip(pts, pts[1:] + pts[:1]):
            kit.wall(a, b, ROOF - 1.0, h[1] + 0.25, COPPER)
    # the cafe canopy: a thin plate cantilevered past the gallery end (0.55 m edge)
    cz1 = -5.0
    for (za, zb_) in ((FRONT, f0), (f0, f1), (f1, cz1)):
        ha, hb = ROOF + roof_at(za) + 0.45, ROOF + roof_at(zb_) + 0.45
        kit.poly([(SW, ha - 0.55, za), (SW, hb - 0.55, zb_), (SW, hb, zb_), (SW, ha, za)], COPPER, face=(1, 0, 0))
        kit.poly([(CAFE_X, ha - 0.55, za), (SW, ha - 0.55, za), (SW, hb - 0.55, zb_), (CAFE_X, hb - 0.55, zb_)], SOFFIT, face=(0, -1, 0))
    kit.wall((SW, FRONT), (CAFE_X, FRONT), h[0] - 0.55, h[0], COPPER)
    for (za, zb_) in ((FRONT, f0), (f0, f1), (f1, cz1)):
        kit.wall((CAFE_X, za), (CAFE_X, zb_), SPLIT, ROOF + roof_at(max(za, zb_)) + 0.45 - 0.55, COPPER, cell=SHEET) if False else None
    wall_to_roof((CAFE_X, FRONT), (CAFE_X, cz1), SPLIT)
    kit.wall((CAFE_X, cz1), (SW, cz1), SPLIT, h[1] - 0.55, COPPER, cell=SHEET)
    # long ribs along each band (the lines seen from the tower); the trays between them are in the texture
    for z0, z1, hh in BANDS:
        for z in np.arange(z0 + 2.4, z1 - 1.2, 4.8):
            for x0 in np.arange(NE + 0.6, SW - 0.6, 12.0):
                x1 = min(x0 + 12.0, SW - 0.6)
                m = ((x0 + x1) / 2, z)
                if any(_inside((xx, z), hp) for hp in (WEDGE_POLY, COURT_POLY) for xx in (x0, m[0], x1)) or (m[0] < -40 and m[1] > 18) or abs(z - LINK[1] + 1.3) < 1.6 and m[0] < LINK[0]:
                    continue
                if abs(roof_at(z) - hh) > 0.01:
                    continue
                y = ROOF + hh + 0.45
                roof_box(x0, y, z - 0.09, x1, y + 0.2, z + 0.09, COPPER_ROOF)
    # long white skylights over the galleries, each in a copper curb
    for x0, x1, z0, z1 in SKYLIGHTS:
        y = ROOF + roof_at((z0 + z1) / 2) + 0.45
        roof_box(x0 - 0.25, y, z0 - 0.25, x1 + 0.25, y + 0.38, z1 + 0.25, COPPER_ROOF)
        roof_box(x0, y + 0.38, z0, x1, y + 0.52, z1, SKYLIGHT)
        for xx in np.arange(x0 + 2.4, x1 - 0.6, 2.4):
            roof_box(xx - 0.04, y + 0.52, z0, xx + 0.04, y + 0.56, z1, COPPER_ROOF)


# (x0, x1, z0, z1): pairs at the front, singles over the middle and the back, clear of the courts and the tower
SKYLIGHTS = [(-34, -6, -33.4, -30.6), (-34, -8, -29.0, -26.6), (0, 26, -32.6, -29.8), (2, 24, -28.2, -25.8), (30, 56, -31.0, -28.2),
             (8, 34, 3.6, 6.4), (36, 60, 1.6, 4.4), (14, 44, 17.6, 20.4), (-22, 2, 24.4, 27.2)]

# ------------------------------------------------------------------ Hamon Tower
# A rectangle in the building grid at the ground, ruled faces twisting to the parallelogram top:
# its north-east edge is the record's 20 -> 21 edge, the other pair stays along the building.
dirx, dirz = M[21][0] - M[20][0], M[21][1] - M[20][1]
dl = math.hypot(dirx, dirz)
dirx, dirz = dirx / dl, dirz / dl
TOP_A = M[21]
TOP_D = (TOP_A[0] - dirx * 21.0, TOP_A[1] - dirz * 21.0)
TOP = [TOP_A, (TOP_A[0] + 25.0, TOP_A[1]), (TOP_D[0] + 25.0, TOP_D[1]), TOP_D]  # A B C D
BASE = [(-62.0, BACK - 0.5), (-50.0, BACK - 0.5), (-50.0, 21.0), (-62.0, 21.0)]
T_TOP = FLOOR + 44.2
T_OBS0, T_OBS1 = FLOOR + 37.0, FLOOR + 40.3  # the glazed observation floor
SLITS = [FLOOR + y for y in (18.0, 22.4, 26.8, 31.2)]  # one window band a floor, 4.4 m apart
SLIT_H = 0.95


def section(y):
    t = np.clip((y - FLOOR) / (T_TOP - FLOOR), 0, 1)
    # the twist eases in low and flares out in the upper third (park-polish: the photographs show the
    # body slim to the slits and the top block spreading over the roof)
    t = t * t * (3 - 2 * t) * 0.3 + t ** 1.55 * 0.7
    return [((1 - t) * b[0] + t * a[0], (1 - t) * b[1] + t * a[1]) for a, b in zip(TOP, BASE)]


def build_tower(far=False):
    edges = [(ROOF + 0.2, None)]
    for s_ in SLITS:
        edges += [(s_, STRIP), (s_ + SLIT_H, None)]
    edges += [(T_OBS0, OBS), (T_OBS1, SCREEN), (T_TOP, None)]
    # bands bottom to top: (y0, y1, material, rows)
    bands = []
    for (a, m), (b, _) in zip(edges, edges[1:]):
        mat = COPPER if m is None else m
        rows = 1 if far or mat in (STRIP, OBS) else max(1, int(math.ceil((b - a) / (1.3 if mat == SCREEN else 1.15))))
        bands.append((a, b, mat, rows))
    if far:
        bands = [(ROOF + 0.2, T_OBS0, COPPER, 1), (T_OBS0, T_OBS1, OBS, 1), (T_OBS1, T_TOP, COPPER, 1)]
    top, base = section(T_TOP), section(ROOF + 0.2)
    for i in range(4):
        j = (i + 1) % 4
        longest = max(math.dist(top[i], top[j]), math.dist(base[i], base[j]))
        for y_a, y_b, mat, rows in bands:
            cols = 1 if far else (6 if mat in (STRIP, OBS) else max(1, int(math.ceil(longest / 1.2))))
            for r in range(rows):
                y0, y1 = y_a + (y_b - y_a) * r / rows, y_a + (y_b - y_a) * (r + 1) / rows
                s0, s1 = section(y0), section(y1)
                for c in range(cols):
                    t0, t1 = c / cols, (c + 1) / cols
                    p00 = (s0[i][0] + (s0[j][0] - s0[i][0]) * t0, y0, s0[i][1] + (s0[j][1] - s0[i][1]) * t0)
                    p10 = (s0[i][0] + (s0[j][0] - s0[i][0]) * t1, y0, s0[i][1] + (s0[j][1] - s0[i][1]) * t1)
                    p11 = (s1[i][0] + (s1[j][0] - s1[i][0]) * t1, y1, s1[i][1] + (s1[j][1] - s1[i][1]) * t1)
                    p01 = (s1[i][0] + (s1[j][0] - s1[i][0]) * t0, y1, s1[i][1] + (s1[j][1] - s1[i][1]) * t0)
                    kit.quad(p00, p10, p11, p01, mat)
    kit.flat(section(T_TOP), T_TOP, COPPER_ROOF)
    if not far:
        # mullions on the observation floor
        s0, s1 = section(T_OBS0), section(T_OBS1)
        for i in range(4):
            j = (i + 1) % 4
            L = math.dist(s0[i], s0[j])
            for k in range(1, int(L / 1.8)):
                t = k * 1.8 / L
                kit.tube((s0[i][0] + (s0[j][0] - s0[i][0]) * t, T_OBS0, s0[i][1] + (s0[j][1] - s0[i][1]) * t),
                         (s1[i][0] + (s1[j][0] - s1[i][0]) * t, T_OBS1, s1[i][1] + (s1[j][1] - s1[i][1]) * t), 0.05, 0.05, 4, FIN)


# ------------------------------------------------------------------ courts, forecourt, pool


def build_courts():
    for poly in (WEDGE_POLY, COURT_POLY):
        kit.flat(poly, FLOOR + 0.05, SLATE)
        cxp = sum(p[0] for p in poly) / len(poly)
        czp = sum(p[1] for p in poly) / len(poly)
        kit.flat([(cxp + (x - cxp) * 0.9, czp + (z - czp) * 0.8) for x, z in poly], FLOOR + 0.12, PLANT)
    kit.flat([(NE, LINK[1]), (LINK[0], LINK[1]), (LINK[0], LINK[2]), (NE, LINK[2])], FLOOR + 0.05, SLATE)

    def lower(x):
        return M[16][1] if x < M[17][0] else M[17][1] + (x - M[17][0]) / (M[18][0] - M[17][0]) * (M[18][1] - M[17][1])

    def upper(x):
        return M[19][1] + (x - NE) / (M[18][0] - NE) * (M[18][1] - M[19][1])

    # dense tree ferns (they show from the air as a green line in the slot) and eucalyptus
    for k in range(32):
        x = NE + 2 + (k + 0.5) / 32 * 68
        w = upper(x) - lower(x)
        if w < 2.2:
            continue
        zc = (upper(x) + lower(x)) / 2 + (rng.random() - 0.5) * (w - 2.0) * 0.6
        kit.tree_fern(x, FLOOR, zc, 2.4 + 2.6 * rng.random(), FERN_TRUNK, FOLIAGE, rng, fronds=14)
    for x, h in [(-56, 19.0), (-44, 17.0), (-30, 16.5), (-18, 14.0)]:
        kit.eucalyptus(x, FLOOR, (upper(x) + lower(x)) / 2, h, BARK, FOLIAGE, rng, reach=1.4)
    cx = sum(p[0] for p in COURT_POLY) / len(COURT_POLY)
    cz = sum(p[1] for p in COURT_POLY) / len(COURT_POLY)
    for dx, dz, h in [(-6, -1, 18.0), (5, 2, 15.5), (10, -3, 12.0)]:
        kit.eucalyptus(cx + dx, FLOOR, cz + dz, h, BARK, FOLIAGE, rng, sprays=24)
    for k in range(22):
        a = k * 2.39996
        x, z = cx - 14 + (k % 8) * 3.8 + rng.random(), cz + 3.6 * math.sin(a)
        if _inside((x, z), COURT_POLY):
            kit.tree_fern(x, FLOOR, z, 1.4 + 1.8 * rng.random(), FERN_TRUNK, FOLIAGE, rng, fronds=12)


def draped(x0, z0, x1, z1, mat, lift=0.06, step=2.4, floor=None):
    """Paving on a grid that follows the terrain (never below `floor`), so it reads as paving."""
    nx = max(1, int(math.ceil((x1 - x0) / step)))
    nz = max(1, int(math.ceil((z1 - z0) / step)))
    G = np.zeros((nx + 1, nz + 1, 3))
    for i in range(nx + 1):
        for j in range(nz + 1):
            x, z = x0 + (x1 - x0) * i / nx, z0 + (z1 - z0) * j / nz
            y = ground(x, z)
            if floor is not None:
                y = max(y, floor)
            G[i, j] = (x, y + lift, z)
    kit.grid(G, mat, smooth=True, flip=True)


def build_grounds():
    # the park draws its lawn 9.5 cm above the ground, so paving in front of the house lies above that
    # forecourt along the Concourse front and the entrance court, on the terrain
    draped(NE - 2.0, FRONT - 9.0, CAFE_X, FRONT - 0.2, PAVING, lift=0.11, floor=FLOOR - 0.5)
    draped(RECESS[0], FRONT, RECESS[1], FRONT + RECESS[2], PAVING, lift=0.11, floor=FLOOR)
    e0, e1, edep = ENTRY
    draped(e0, FRONT + RECESS[2], e1, FRONT + edep, PAVING, lift=0.11, floor=FLOOR)
    # cafe terrace under the canopy
    draped(CAFE_X, FRONT - 6.0, SW + 6.0, -5.2, PAVING, floor=FLOOR - 0.3)
    # Goldsworthy's split stones in the entrance court: long low blocks seated on the paving
    # cafe tables under the canopy
    for i in range(5):
        for j in range(4):
            x, z = CAFE_X + 2.5 + i * 3.0, FRONT + 3.0 + j * 3.6
            g = max(ground(x, z), FLOOR - 0.3) + 0.06
            kit.cylinder(x, z, 0.04, g, g + 0.72, 6, FURN)
            kit.cylinder(x, z, 0.45, g + 0.72, g + 0.76, 12, FURN, cap=FURN)
    # the Pool of Enchantment
    px, pz = -46.0, FRONT - 21.0
    rim = [(px + 15 * math.cos(a) * (1 + 0.12 * math.sin(3 * a)), pz + 7.5 * math.sin(a) * (1 + 0.1 * math.cos(2 * a))) for a in np.linspace(0, 2 * math.pi, 40, endpoint=False)]
    # the water stands just above the highest ground under it (it lay under the lawn, all but a crescent)
    wl = max([ground(px, pz), FLOOR - 1.5] + [ground(x, z) for x, z in rim]) + 0.07
    kit.flat(rim, wl, WATER)
    print(f"[ggp] de-young pool: water {wl:.2f}, ground under it {min(ground(x, z) for x, z in rim):.2f} to {max(ground(x, z) for x, z in rim):.2f}")
    inner = [(px + (x - px) * 1.08, pz + (z - pz) * 1.12) for x, z in rim]
    for i in range(len(rim)):
        j = (i + 1) % len(rim)
        a, b = rim[i], rim[j]
        g = max(ground(*inner[i]), wl - 0.2)
        kit.quad((inner[i][0], g + 0.35, inner[i][1]), (a[0], wl - 0.02, a[1]), (b[0], wl - 0.02, b[1]), (inner[j][0], g + 0.35, inner[j][1]), PLANT, face=(0, 1, 0))
        # and a planted berm from the bank down to the lawn, where the ground falls away from the water
        gj = max(ground(*inner[j]), wl - 0.2)
        o0, o1 = (px + (a[0] - px) * 1.3, pz + (a[1] - pz) * 1.42), (px + (b[0] - px) * 1.3, pz + (b[1] - pz) * 1.42)
        kit.quad((o0[0], ground(*o0) - 0.12, o0[1]), (inner[i][0], g + 0.35, inner[i][1]), (inner[j][0], gj + 0.35, inner[j][1]), (o1[0], ground(*o1) - 0.12, o1[1]), PLANT, face=(0, 1, 0))
    for k in range(9):
        a = k * 0.7
        r = 1.2 + 0.4 * rng.random()
        kit.ellipsoid((px + 2.5 * math.cos(a), wl, pz + 1.2 * math.sin(a)), (r, 0.6 + 0.5 * rng.random(), r * 0.8), 9, 4, STONE, y_cut=wl - 0.05)
    kit.ellipsoid((px + 0.4, wl + 1.0, pz), (0.45, 0.9, 0.35), 8, 6, BRONZE)
    for dx in (-1.6, 1.8):
        kit.ellipsoid((px + dx, wl + 0.9, pz + 0.5), (0.9, 0.45, 0.3), 8, 5, BRONZE)
    for k in range(40):
        a = rng.random() * 2 * math.pi
        r = 0.5 + 0.45 * rng.random()
        x, z = px + 15 * r * math.cos(a), pz + 7.5 * r * math.sin(a)
        if abs(x - px) < 4.5 and abs(z - pz) < 2.6:
            continue
        kit.frond((x, wl, z), (math.cos(a * 3), math.sin(a * 3)), 0.9, 0.5, 0.5, FOLIAGE, 0)
    # The Canary Island date palms on the lawn are the game's own palm models, stood there by
    # waterfront/ggp-concourse/de-young-garden.js.


# ------------------------------------------------------------------ shading (vertex colour)

FACADE_IMAGE_SCALE = (7.0, 19.0)


def shade(P, N, mat):
    name = kit.w.gltf["materials"][mat]["name"]
    out = np.ones((len(P), 3))
    if name in ("de_young_skylight", "de_young_pool_water", "de_young_foliage"):
        return out
    if name.startswith("light_"):
        x0, x1, dep = RECESS
        under = (P[:, 0] > x0 - 0.5) & (P[:, 0] < x1 + 0.5) & (P[:, 2] < FRONT + ENTRY[2] + 0.5) & (P[:, 1] < SPLIT)
        k = np.where(under, 0.92, 0.95)
        return np.stack([k, k, k], 1)
    y = P[:, 1]
    k = np.ones(len(P))
    tint = np.ones((len(P), 3))
    if name == "de_young_copper_roof":
        # the three bands read apart from the air, and the plate darkens a little toward its edges
        band = np.select([P[:, 2] < BANDS[0][1] - FOLD / 2, P[:, 2] < BANDS[1][1] - FOLD / 2], [0.92, 1.0], 0.96)
        k = band * np.where(N[:, 1] < 0.5, 0.82, 1.0)
        return np.stack([k, k, k], 1)
    if name.startswith("de_young_copper"):
        rec = PANEL.get(mat)
        C = np.concatenate(rec) if rec else None
        if C is None or len(C) != len(P):
            if rec:
                print(f"[ggp] de-young: sheet record of {name} does not match ({0 if C is None else len(C)} of {len(P)} vertices); position shading used")
            C = np.concatenate([P, np.full((len(P), 2), 0.5)], 1)
        # one large soft image across the skin, sheet by sheet: the dappled light the dimples draw on the facade
        img = 0.62 * K.value_noise3(C[:, :3], FACADE_IMAGE_SCALE[0], 3) + 0.38 * K.value_noise3(C[:, :3], FACADE_IMAGE_SCALE[1], 11)
        k = 0.86 + 0.24 * K.smooth(0.25, 0.8, img)
        k = k * (1.0 + 0.24 * (C[:, 3] - 0.5))  # each sheet its own tone, about 12 % either way
        if name != "de_young_copper_soffit":
            # the tower: a shadow gathers under each floor's window band
            tower = C[:, 1] > ROOF + 1.3
            fl = ((C[:, 1] - SLITS[0] - SLIT_H) % 4.4) / 4.4
            k = np.where(tower, k * (1.05 - 0.2 * K.smooth(0.45, 1.0, fl)), k)
        g = np.array([ground(x, z) for x, z in zip(P[:, 0], P[:, 2])]) if len(P) < 200000 else np.full(len(P), FLOOR)
        k = k * (0.86 + 0.14 * K.smooth(0.0, 2.8, y - np.maximum(g, FLOOR - 0.5)))
        inner = np.array([_inside((x, z), WEDGE_POLY) or _inside((x, z), COURT_POLY) for x, z in zip(P[:, 0] + N[:, 0] * 0.6, P[:, 2] + N[:, 2] * 0.6)])
        k = k * np.where(inner & (y < ROOF), 0.8, 1.0)
        k = k / 1.24  # the brightest sheet is the texture's own colour; the rest fall below it
        r2 = (C[:, 4] - 0.5)[:, None]
        tint = 1.0 + r2 * np.array([0.05, 0.0, -0.06])  # and its own cast, redder or greyer
    k = np.where(N[:, 1] < -0.5, k * (0.9 if name == "de_young_copper_soffit" else 0.65), k)
    return np.stack([k, k * 0.99, k * 0.985], 1) * tint


kit.shade = shade


# ------------------------------------------------------------------ night: light washed up the copper walls
# (park-polish, 2026-11-30) In-ground fixtures along the outer walls throw soft pools up the copper at
# night. Drawn as thin blended planes just off the wall in light_tower_flood.004 (dark by day, scaled at
# night by src/render/lights.ts) on a node marked nightLight, so they are hidden by day. Opaque (the landmark
# test forbids blending): the planes wear the copper itself, so only the glow shows.
def wash_set(W=64, H=192):
    u, v = K.grid_uv(H, W)  # u across (0..1), v down the image
    x = (u - 0.5) * 2
    up = 1 - v  # 0 at the foot, 1 at the top
    spread = 0.28 + 0.55 * up  # the beam opens as it climbs
    across = np.exp(-(x / spread) ** 2 * 2.2)
    rise = np.clip(1 - up, 0, 1) ** 1.4 * K.smooth(0.0, 0.06, up)
    a = np.clip(across * rise * 1.35, 0, 1)
    warm = np.stack([np.full_like(a, 255), np.full_like(a, 206), np.full_like(a, 150)], -1) * a[..., None]
    return warm.astype(np.uint8)


we = wash_set()
WASH = kit.material("light_tower_flood.004", base=T_CU[0], normal=T_CU[1], mr=T_CU[2], rough=1.0, metal=CU_METAL,
                    emissive=(1.0, 1.0, 1.0), emissive_tex=kit.texture(we, "wall wash glow"))
kit.node_extras["light_tower_flood.004"] = {"nightLight": True}


def build_washes():
    low = K.ccw(outline(True))
    cx = sum(p[0] for p in low) / len(low)
    for i in range(len(low)):
        a, b = np.array(low[i]), np.array(low[(i + 1) % len(low)])
        L = float(np.linalg.norm(b - a))
        if L < 8 or edge_kind(tuple(a), tuple(b)):
            continue
        x0, x1, dep = RECESS
        if abs(a[1] - FRONT) < 0.01 and abs(b[1] - FRONT) < 0.01 and min(a[0], b[0]) > x0 - 1 and max(a[0], b[0]) < x1 + 1:
            continue  # the lobby glass: lit from inside already
        d = (b - a) / L
        n = np.array([d[1], -d[0]])
        mid = (a + b) / 2
        if _inside(tuple(mid + n * 0.6), low):
            n = -n
        for u in np.arange(4.0, L - 3.0, 9.6):
            c = a + d * u + n * 0.07
            g = ground(c[0], c[1])
            p0, p1 = c - d * 3.2, c + d * 3.2
            y0, y1 = max(g, FLOOR) - 0.05, max(g, FLOOR) + 11.5
            kit.poly([(p0[0], y0, p0[1]), (p1[0], y0, p1[1]), (p1[0], y1, p1[1]), (p0[0], y1, p0[1])], WASH,
                     uv=[(0, 1), (1, 1), (1, 0), (0, 0)], face=(n[0], 0, n[1]))


build_body()
build_entry()
build_roof()
build_tower()
build_courts()
build_grounds()
build_washes()

lat, lon = K.to_latlon(OX, OZ)
print(f"[ggp] de-young plan: NE {NE:.2f} SW {SW:.2f} FRONT {FRONT:.2f} BACK {BACK:.2f} CAFE_X {CAFE_X:.2f} FLOOR {FLOOR:.2f} ROOF {ROOF:.2f} LINK {LINK}")
print("[ggp] de-young courts: wedge", [(round(x, 1), round(z, 1)) for x, z in WEDGE_POLY], "court", [(round(x, 1), round(z, 1)) for x, z in COURT_POLY])
print("[ggp] de-young tower: base", BASE, "top", [(round(x, 1), round(z, 1)) for x, z in TOP])
kit.write("de-young.glb", "de_young", budget=60_000,
          extras={"heading": round(HEADING, 3), "lat": round(lat, 9), "lon": round(lon, 9), "record": RECORD, "far": "models/de-young_far.glb", "farFromM": 900})
print(f"[ggp] de-young placement lat {lat:.9f} lon {lon:.9f} heading {HEADING:.2f} ground {G0:.2f} floor {FLOOR:.2f}")

# ------------------------------------------------------------------ far tier (< 300 triangles)
kit2 = K.Kit()
kit = kit2
ca2 = K.blur(ca.astype(np.float64), 2.0).astype(np.uint8)
FAR_CU = kit2.material("de_young_copper", color=(214, 214, 214), base=kit2.texture(ca2, "copper sheets far", size=256), rough=0.62, metal=CU_METAL, tile=(9.6, 9.6))
FAR_ROOF = kit2.material("de_young_copper_roof", color=(104, 86, 76), rough=0.66, metal=0.2)
FAR_GLASS = kit2.material("de_young_far_glass", color=(40, 44, 46), rough=0.1, metal=0.4)
FAR_OBS = kit2.material("de_young_far_observation_glass", color=(132, 150, 168), rough=0.08, metal=1.0)
FAR_GREEN = kit2.material("de_young_far_courts", color=(46, 56, 42), rough=0.95)
COPPER, COPPER_ROOF, SOFFIT, STRIP, OBS = FAR_CU, FAR_ROOF, FAR_CU, FAR_GLASS, FAR_OBS
up = K.ccw(outline(False))
kit2.walls(up, SKIRT, ROOF + 0.6, FAR_CU)
x0, x1, dep = RECESS
kit2.quad((x0, FLOOR, FRONT - 0.02), (x1, FLOOR, FRONT - 0.02), (x1, SPLIT, FRONT - 0.02), (x0, SPLIT, FRONT - 0.02), FAR_GLASS, face=(0, 0, -1))
for z0, z1, hh in BANDS:
    kit2.flat([(NE, z0), (SW, z0), (SW, z1), (NE, z1)], ROOF + hh + 0.6, FAR_ROOF)
for poly in (WEDGE_POLY, COURT_POLY):
    kit2.flat(poly, ROOF + 1.9, FAR_GREEN)
FAR_SKY = kit2.material("de_young_far_skylight", color=(236, 240, 240), rough=0.45)
for x0, x1, z0, z1 in SKYLIGHTS:  # the white strips read from the air
    kit2.flat([(x0, z0), (x1, z0), (x1, z1), (x0, z1)], ROOF + roof_at((z0 + z1) / 2) + 0.78, FAR_SKY)
build_tower(far=True)


def shade_far(P, N, mat):
    k = np.where(N[:, 1] < -0.5, 0.65, 1.0)
    return np.stack([k, k, k], 1)


kit2.shade = shade_far
kit2.write("de-young_far.glb", "de_young_far", budget=300, extras={"near": "models/de-young.glb"})
