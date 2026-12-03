"""San Francisco City Hall (1 Dr Carlton B Goodlett Place, Bakewell and Brown, 1915) ->
public/models/city-hall.glb and its far tier public/models/city-hall_far.glb.

Run in headless Blender (its Python has numpy) or any Python with numpy:
    blender -b --factory-startup -noaudio --python-exit-code 1 --python assets/blender/models/city_hall.py
Textures are embedded as WebP (EXT_texture_webp) when `cwebp` is on the PATH, else as PNG.

Plan: the city record this model replaces ("201006.0000041", parcel 0787001,
public/tiles/sf/t-5_3.collider.json), turned into the model frame of content/landmarks.json
"city-hall" (heading 80.84: the front, toward -z, faces Polk Street and Civic Center Plaza; +x runs
south toward Grove Street; +z west toward Van Ness Avenue). The record is a 124 x 87 m block:
the long Polk and Van Ness fronts with a central pavilion (24.6 m, projecting 4.2 m on Polk and
7.3 m on Van Ness), corner pavilions 15.6 m wide projecting 0.9 m, and the McAllister and Grove
ends recessed 1.6 m between their corner pavilions. Heights: LiDAR 26.4 m to the attic over the
lowest corner (24 m over the Polk entrance), 88 m to the lantern; 93.7 m to the spire tip.

What the photographs show (sources in the asset-pass SOURCES.md), and what is drawn:
- Light Sierra granite. A rusticated base (ground floor and mezzanine) with channelled joints,
  a string course; above it a Roman Doric order: engaged columns along the wings with two floors
  of windows between them (the lower with cornice hoods), an entablature with a garland frieze,
  an attic storey with small windows and a balustrade.
- The Polk and Van Ness pavilions: three arched doorways in the rusticated base, a balcony with
  a gilded rail, six free-standing columns (paired at the ends) twelve metres tall in front of a
  loggia with three tall arched windows and oval cartouches, the entablature and a pediment with
  a sculpture group. On Van Ness the loggia is deeper.
- Corner pavilions with paired pilasters and small pediments; a colonnade along the McAllister
  and Grove ends.
- The roof: verdigris copper slopes behind the balustrade, a flat roof, and the glazed roofs of
  the two light courts that flank the rotunda (the "two wings with courtyards").
- The dome: a square base, a round podium with a balustrade and flags, the drum colonnade of
  sixteen columns with twelve pedimented windows and four buttress piers on the diagonals, an
  attic with garland panels and urns, the lead-grey dome with sixteen gilded ribs, gilded
  cartouches and bands, and the lantern in two stages with gold columns and finials, the spire.
- Grand steps and granite aprons at both entrances, ornate iron lamp standards with globe
  clusters, flagpoles along Polk Street, and the pollarded London plane groves of Civic Center
  Plaza on both sides of its axis (the trees the postcard view looks past).

Night: the stone, the dome and the gilding are light_tower_flood materials whose emissive maps are
the stone itself (the building is floodlit warm white; waterfront/city-hall/ tints them when the
city lights it in colours). Windows are light_office_glass (some offices lit), the lamp globes
light_bridge_lamp. The root extras name each flood material's role for that tinting.

Frame: glTF metres, +y up; origin on the ground at the dome axis (the landmark position); the
front (Polk Street) toward -z. Every texture is drawn here; no downloaded pixels.
"""
import math
import os
import shutil
import subprocess
import sys
import tempfile

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "lib"))
import ggp_kit as K  # noqa: E402

RECORD = "201006.0000041"
OX, OZ = -2248.398343355943, 1800.710406131346  # toLocal(37.7792763, -122.419228)
HEADING = 80.84
F = K.Frame(OX, OZ, HEADING)
TERRAIN = K.Terrain(["t-5_3", "t-4_3", "t-5_2", "t-4_2", "t-5_4", "t-4_4", "t-6_3", "t-6_2"])
G0 = TERRAIN(OX, OZ)


def ground(mx, mz):
    g = TERRAIN(*F.to_world(mx, mz))
    return (g - G0) if math.isfinite(g) else 0.0


RNG = np.random.default_rng(1915)

# ------------------------------------------------------------------ plan and heights (model frame)
XE = 63.6      # corner pavilion end faces
XE_IN = 62.0   # McAllister / Grove ends between the corner pavilions
ZC = 43.7      # corner pavilion fronts
ZW = 42.8      # wing fronts
XC = 48.0      # corner pavilion inner edge
ZE = 21.5      # end-facade corner pavilion inner edge
XP = 12.3      # central pavilion half width
XF = 15.3      # pavilion flank
ZPF, ZPB = 48.0, 50.2   # pavilion faces, Polk (front) and Van Ness (back)
ZFF, ZFB = 45.3, 44.5   # flank faces

Y_PL = -3.2        # plinth bottom (buried on the slope)
Y_B = 8.6          # top of the rusticated base
Y_SC = 9.2         # string course top
Y_C1 = 17.6        # wing capitals top
Y_EN = 19.6        # wing entablature top
Y_AT = 22.9        # attic top
Y_BAL = 23.8       # attic balustrade top
Y_PC0, Y_PC1 = 9.4, 21.4  # pavilion order
Y_PEN = 24.0       # pavilion entablature top
Y_PED = 29.3       # pavilion pediment apex
Y_ROOF = 23.0      # roof edge behind the balustrade
Y_RIDGE = 25.1     # copper hip top / flat roof
BLOCK = 21.0       # rotunda base block half size
# Rotunda heights measured on the frontal night photograph (refs 1, 2: the Polk front from the
# plaza axis and the drum close up), corrected for the dome standing 48 m behind the Polk face:
# podium top 39.6, drum entablature 53.6, dome springing 58, lantern platform 72, spire 93.7.
Y_BLOCK = 34.0
R_POD, Y_POD = 16.8, 39.6
R_DRUM, R_COL = 14.0, 15.7    # drum wall and the free column ring: a 1.1 m dark gap behind the shafts
Y_DC0, Y_DC1 = 39.8, 51.6
Y_DEN = 53.6
R_ATT, Y_ATT = 14.9, 57.4
Y_DOME0, R_DOME = 58.1, 14.3
Y_DOME1 = 72.2
Y_TOP = 93.7
LS = (Y_TOP - Y_DOME1) / 18.8   # lantern stages scale (drawn for an 18.8 m lantern)

kit = K.Kit()

# ------------------------------------------------------------------ WebP embedding

CWEBP = shutil.which("cwebp")
TMP = tempfile.mkdtemp(prefix="city-hall-tex-")


def tex(k, arr, name, quality=88, lossless=False):
    """Embed an image (uint8 HxWx3/4): WebP through cwebp when present, else PNG."""
    arr = np.ascontiguousarray(np.clip(arr, 0, 255).astype(np.uint8))
    if CWEBP is None:
        return k.texture(arr, name)
    src = os.path.join(TMP, "t.png")
    dst = os.path.join(TMP, "t.webp")
    with open(src, "wb") as f:
        f.write(K.png(arr))
    cmd = [CWEBP, "-quiet", "-mt", "-m", "6", "-q", str(quality)]
    if lossless:
        cmd += ["-lossless", "-exact"]
    elif arr.ndim == 3 and arr.shape[2] == 4:
        cmd += ["-alpha_q", "100", "-exact"]
    subprocess.run(cmd + [src, "-o", dst], check=True)
    with open(dst, "rb") as f:
        data = f.read()
    g = k.w.gltf
    images = g.setdefault("images", [])
    images.append({"name": name, "bufferView": k.w._view(data, None), "mimeType": "image/webp"})
    textures = g.setdefault("textures", [])
    textures.append({"sampler": 0, "extensions": {"EXT_texture_webp": {"source": len(images) - 1}}})
    for key in ("extensionsUsed", "extensionsRequired"):
        if "EXT_texture_webp" not in g.setdefault(key, []):
            g[key].append("EXT_texture_webp")
    return len(textures) - 1


# ------------------------------------------------------------------ textures (all drawn here)

def granite_field(H, W, seed, base=(201, 191, 173), contrast=1.0):
    """Linear RGB of warm grey Sierra granite: fine grain, dark mica specks, soft clouding."""
    n_fine = K.noise((H, W), seed, beta=0.6, low=1.0)
    n_mid = K.noise((H, W), seed + 1, beta=2.2, low=2.0)
    r = np.random.default_rng(seed + 2)
    specks = (r.random((H, W)) < 0.045).astype(np.float64)
    specks = K.blur(specks, 0.6)
    light = (r.random((H, W)) < 0.03).astype(np.float64)
    c = K.lin(base)[None, None, :] * np.ones((H, W, 1))
    k = 1.0 + contrast * (0.035 * n_fine + 0.05 * n_mid) - contrast * 0.55 * specks + 0.12 * contrast * K.blur(light, 0.5)
    c = c * k[..., None]
    warm = 0.02 * n_mid[..., None] * np.array([1.0, 0.6, -0.2])
    return np.clip(c + warm * c, 0, 1), n_fine


def ashlar(W=1024, H=512, tile=(3.0, 1.5), seed=7, base=(203, 193, 176)):
    """Smooth ashlar: 0.5 m courses of 1.5 m blocks, fine joints, faint weathering."""
    c, fine = granite_field(H, W, seed, base=base, contrast=0.8)
    ppm = W / tile[0]
    v, u = np.mgrid[0:H, 0:W]
    ym = (v + 0.5) / ppm
    xm = (u + 0.5) / ppm
    course = np.floor(ym / 0.5).astype(int)
    xs = xm + (course % 2) * 0.75
    dy = np.minimum(ym % 0.5, 0.5 - ym % 0.5)
    dx = np.minimum(xs % 1.5, 1.5 - xs % 1.5)
    j = np.minimum(K.smooth(0.0, 0.012, dy), K.smooth(0.0, 0.012, dx))
    bid = course * 5 + np.floor(xs / 1.5).astype(int)
    tone = 1.0 + 0.03 * np.sin(bid * 7.31 + 1.3)
    streak = K.noise((H, W), seed + 9, beta=2.0, stretch=(1.0, 0.1))
    c = c * (tone * (0.97 + 0.025 * streak))[..., None]
    c = c * (0.78 + 0.22 * j)[..., None]
    return K.srgb8(c), K.normal_map(j * 1.5 + 0.12 * fine, 1.0)


def trim_stone(W=512, H=512, seed=11):
    c, fine = granite_field(H, W, seed, base=(208, 199, 182), contrast=0.7)
    streak = K.noise((H, W), seed + 3, beta=2.0, stretch=(1.0, 0.08))
    c = c * (0.97 + 0.03 * streak)[..., None]
    return K.srgb8(c), K.normal_map(0.2 * fine, 1.0)


ELEV_H = 24.0   # the elevation maps span ground (image bottom) to 24 m (image top): v = -y / ELEV_H


def elevation(W=512, H=2048, seed=3, EW=256, EH=1024):
    """Two column bays of the facade elevation (u 0..1 = two bays, the column lines at u 0, 0.5, 1),
    ground to 24 m. The rusticated base (13 channel-jointed courses, three blocks a bay) below the
    string course, smooth ashlar above. Block-to-block tone, dark joints, the baked shade (behind the
    engaged columns, under the entablature and the attic cap, at the column feet, the splash zone),
    and rain streaks below every ledge and sill. Returns albedo, normal, and the night map: RGBA,
    rgb the floodlight pool of each bay (bright at the foot of the colonnade, falling toward the
    cornice), alpha 0 in the first bay and 1 in the second (the city lights alternate bays in two
    colours in December; waterfront/city-hall mixes the second colour by it)."""
    v, u = np.mgrid[0:H, 0:W]
    ub = (u + 0.5) / W * 2.0
    bay = np.floor(ub).astype(int)
    fb = ub - bay
    y = (1 - (v + 0.5) / H) * ELEV_H
    c, fine = granite_field(H, W, seed, base=(201, 191, 173), contrast=0.9)
    base = y < Y_B
    # rustication: 13 courses between 0.9 m and the string course, three blocks a bay, staggered
    ch = (Y_B - 0.9) / 13
    cr = np.clip((y - 0.9) / ch, 0, 12.999)
    course = np.floor(cr).astype(int)
    fy = cr - course
    xs = fb * 3 + 0.5 * (course % 2)
    fx = xs - np.floor(xs)
    groove = np.clip(np.minimum(np.minimum(fy, 1 - fy) / 0.09, np.minimum(fx, 1 - fx) / 0.04), 0, 1)
    groove = np.where(y < 0.9, 1.0, groove)
    rbid = course * 31 + np.floor(xs).astype(int) + bay * 7
    # ashlar above: 0.525 m courses, blocks 0.4 bay, fine joints
    ar = y / 0.525
    acourse = np.floor(ar).astype(int)
    afy = ar - acourse
    axs = fb / 0.4 + 0.5 * (acourse % 2) + bay * 0.3
    afx = axs - np.floor(axs)
    joint = np.clip(np.minimum(np.minimum(afy, 1 - afy) / 0.03, np.minimum(afx, 1 - afx) / 0.012), 0, 1)
    abid = acourse * 17 + np.floor(axs).astype(int)
    bid = np.where(base, rbid, abid)
    tone = 1.0 + 0.06 * np.sin(bid * 12.9898 + 0.7) * np.cos(bid * 4.1414) + 0.025 * np.sin(bid * 3.7)
    warm = 0.03 * np.sin(bid * 7.77 + 2.0)
    c = c * tone[..., None] * (1 + warm[..., None] * np.array([1.0, 0.3, -0.8]))
    c = c * np.where(base, 0.5 + 0.5 * groove, 0.72 + 0.28 * joint)[..., None]
    k = np.ones((H, W))
    # the base a little darker than the upper wall; the splash zone at the foot
    k *= np.where(base, 0.9, 1.0)
    k *= 1 - 0.16 * K.smooth(1.7, 0.9, y) * base
    k *= 1 - 0.12 * K.smooth(Y_B - 0.8, Y_B, y) * base
    # the colonnade: shade behind the engaged columns, under the entablature, at the column feet
    col = (y >= Y_SC - 0.05) & (y < Y_EN)
    dcol = np.minimum(fb, 1 - fb)
    k *= np.where(col, 1 - 0.34 * K.smooth(0.17, 0.0, dcol), 1.0)
    k *= np.where(col, 1 - 0.34 * K.smooth(Y_C1 - 1.6, Y_C1, y), 1.0)
    k *= 1 - 0.22 * col * K.smooth(0.15, 0.0, dcol) * K.smooth(Y_SC + 0.9, Y_SC, y)
    # the attic under its cap
    k *= np.where(y > Y_EN, 1 - 0.25 * K.smooth(Y_AT - 0.9, Y_AT, y), 1.0)
    # rain streaks: long vertical streaks hanging below each ledge and sill
    sn = K.noise((H, W), seed + 5, beta=2.2, stretch=(1.0, 0.035))
    sn2 = K.noise((H, W), seed + 6, beta=1.4, stretch=(1.0, 0.06))
    st = np.clip(0.5 * sn + 0.25 * sn2 - 0.1, 0, None) ** 1.5

    def hang(top, length, amp, umask=None):
        m = (y < top) * K.smooth(top - length, top, y)
        if umask is not None:
            m = m * umask
        return 1 - amp * m * st

    win = (np.abs(fb - 0.5) < 0.24).astype(float)
    k *= hang(Y_B, 2.6, 0.22)                    # below the string course
    k *= hang(1.24, 0.6, 0.25, win)              # below the ground-floor sills
    k *= hang(5.55, 0.9, 0.2, win)               # below the mezzanine sills
    k *= hang(Y_C1, 5.5, 0.28)                   # below the entablature, down the piers
    k *= hang(15.34, 0.6, 0.2, win)              # below the upper sills
    k *= hang(Y_AT, 2.8, 0.26)                   # below the attic cap
    k *= hang(20.34, 0.8, 0.2, win)              # below the attic sills
    c = c * k[..., None]
    height = np.where(base, groove * 4.0, joint * 1.3) + 0.14 * fine
    # night: the floodlight pool of each bay
    pool = np.where(base, 0.52 + 0.35 * np.exp(-(y - 0.9) / 1.4), 0.45)
    pool = np.where(col, 0.30 + 1.05 * np.exp(-(y - Y_SC) / 4.0), pool)
    pool = np.where(y >= Y_EN, 0.28 + 0.3 * np.exp(-(y - Y_EN) / 1.4), pool)
    hz = 0.55 + 0.45 * np.sin(math.pi * fb) ** 0.7
    emi = c / np.maximum(k, 0.3)[..., None] * (k ** 1.6)[..., None] * (pool * hz)[..., None]
    alb = K.srgb8(c)
    nrm = K.normal_map(height, 1.3)
    # the night map is smooth: a quarter of the size
    fy_, fx_ = H // EH, W // EW
    e_small = emi.reshape(EH, fy_, EW, fx_, 3).mean(axis=(1, 3))
    a_small = (bay.reshape(EH, fy_, EW, fx_).mean(axis=(1, 3)) > 0.5).astype(np.float64)
    e8 = np.concatenate([K.srgb8(e_small), (a_small * 255)[..., None].astype(np.uint8)], -1)
    return alb, nrm, e8


def _ell(px, py, cx, cy, rx, ry, ang=0.0):
    ca, sa = math.cos(ang), math.sin(ang)
    x, y = px - cx, py - cy
    u = (x * ca + y * sa) / rx
    w = (-x * sa + y * ca) / ry
    return np.sqrt(u * u + w * w)


def _bump(d, soft=0.25):
    """Rounded relief height from an ellipse distance (1 at the rim)."""
    return np.sqrt(np.clip(1 - d * d, 0, 1)) * K.smooth(1.0, 1.0 - soft, d) ** 0.3


def relief_atlas(N=1024, seed=17):
    """Carved granite atlas: rows A frieze garlands, B dentils, C drum rinceau, D pediment group,
    E drum attic panel + oval cartouche + small panel; F plain. Returns albedo, normal, cell table."""
    H = W = N
    hgt = np.zeros((H, W))
    v, u = np.mgrid[0:H, 0:W]
    px, py = (u + 0.5) / W, (v + 0.5) / H
    cells = {}
    # A: frieze, v 0..0.125: swags between rosettes (one period per atlas width)
    a0, a1 = 0.0, 0.125
    m = (py >= a0) & (py < a1)
    t = (py - a0) / (a1 - a0)
    for k in range(3):
        cx = (k + 0.5) / 3
        # rosette
        d = _ell(px, t * (a1 - a0), cx, 0.5 * (a1 - a0), 0.022, 0.022)
        hgt = np.where(m, np.maximum(hgt, 0.9 * _bump(d) + 0.25 * (np.cos(np.arctan2(t - 0.5, px - cx) * 8) > 0.2) * (d < 1)), hgt)
        # swag to the next rosette: a hanging catenary band with leaves
        x0, x1 = cx + 0.03, cx + 1 / 3 - 0.03
        s = (px - x0) / (x1 - x0)
        sag = 0.30 + 0.42 * np.sin(np.clip(s, 0, 1) * math.pi)
        band = np.abs(t - sag) < 0.11 + 0.05 * np.sin(np.clip(s, 0, 1) * math.pi)
        leafy = 0.7 + 0.3 * np.sin(px * 380 + t * 40) * np.cos(t * 55)
        ok = m & (s >= 0) & (s <= 1) & band
        hgt = np.where(ok, np.maximum(hgt, 0.55 * leafy), hgt)
        # ribbon ends hanging below the rosette
        rib = m & (np.abs(px - cx) < 0.004) & (t > 0.6) & (t < 0.92)
        hgt = np.where(rib, np.maximum(hgt, 0.4), hgt)
    cells["frieze"] = (0.0, a0, 1.0, a1)
    # B: dentils, v 0.125..0.1875
    b0, b1 = 0.125, 0.1875
    m = (py >= b0) & (py < b1)
    t = (py - b0) / (b1 - b0)
    dent = (np.mod(px * 48, 1.0) < 0.62) & (t > 0.35)
    hgt = np.where(m, np.where(dent, 0.8, 0.15 + 0.6 * (t < 0.22)), hgt)
    cells["dentils"] = (0.0, b0, 1.0, b1)
    # C: rinceau scroll, v 0.1875..0.25
    c0, c1 = 0.1875, 0.25
    m = (py >= c0) & (py < c1)
    t = (py - c0) / (c1 - c0)
    wave = 0.5 + 0.28 * np.sin(px * 2 * math.pi * 6)
    vine = np.abs(t - wave) < 0.07
    leaves = (np.abs(t - (wave + 0.22 * np.cos(px * 2 * math.pi * 6))) < 0.12) & (np.mod(px * 24, 1.0) < 0.5)
    hgt = np.where(m, np.maximum(0.6 * vine, 0.45 * leaves), hgt)
    cells["rinceau"] = (0.0, c0, 1.0, c1)
    # D: pediment sculpture group, v 0.25..0.625: figures in a triangle (apex at the top centre)
    d0, d1 = 0.25, 0.625
    m = (py >= d0) & (py < d1)
    t = (py - d0) / (d1 - d0)   # 0 top .. 1 base
    rng = np.random.default_rng(seed)
    group = np.zeros((H, W))
    # central seated figure with a shield
    figs = [(0.5, 0.72, 0.055, 0.25, 0.0, 1.0), (0.5, 0.42, 0.028, 0.06, 0.0, 1.0)]
    for side in (-1, 1):
        for i, (dx, hy, rx, ry, ang) in enumerate([(0.09, 0.70, 0.035, 0.22, 0.1), (0.16, 0.74, 0.032, 0.19, 0.2),
                                                   (0.23, 0.79, 0.03, 0.15, 0.35), (0.31, 0.84, 0.05, 0.09, 1.2),
                                                   (0.40, 0.90, 0.06, 0.06, 1.45)]):
            figs.append((0.5 + side * dx, hy, rx, ry, side * ang, 0.9))
            # heads
            figs.append((0.5 + side * (dx - 0.012 * math.sin(ang)), hy - ry * 0.9 * math.cos(ang), 0.012, 0.03, 0.0, 0.95))
    for cx, cy, rx, ry, ang, amp in figs:
        d = _ell(px, t * (d1 - d0) / 0.5, cx, cy * (d1 - d0) / 0.5, rx, ry * (d1 - d0) / 0.5 * 0.9, ang)
        group = np.maximum(group, amp * _bump(d, 0.4))
    shield = _ell(px, t, 0.5, 0.66, 0.035, 0.12)
    group = np.maximum(group, 1.05 * _bump(shield, 0.2))
    drape = 0.25 * (0.5 + 0.5 * np.sin(px * 260 + t * 30 + K.noise((H, W), seed + 5, beta=2.0) * 2)) * (group > 0.05)
    tri = np.abs(px - 0.5) < 0.5 * t
    hgt = np.where(m, np.where(tri, 0.1 + group + drape, 0.1), hgt)
    cells["pediment"] = (0.0, d0, 1.0, d1)
    # E: drum attic panel (0..0.5), oval cartouche (0.5..0.75), small square panel (0.75..1)
    e0, e1 = 0.625, 0.875
    m = (py >= e0) & (py < e1)
    t = (py - e0) / (e1 - e0)
    s = px / 0.5
    pm = m & (px < 0.5)
    frame = ((np.abs(s - 0.5) > 0.42) | (np.abs(t - 0.5) > 0.38)) & (np.abs(s - 0.5) < 0.47) & (np.abs(t - 0.5) < 0.44)
    wreath = np.abs(_ell(s, t, 0.5, 0.5, 0.17, 0.32) - 1.0) < 0.22
    swags = (np.abs(t - (0.35 + 0.25 * np.sin(np.clip((s - 0.1) / 0.25, 0, 1) * math.pi))) < 0.06) & (s > 0.1) & (s < 0.35)
    swags |= (np.abs(t - (0.35 + 0.25 * np.sin(np.clip((s - 0.65) / 0.25, 0, 1) * math.pi))) < 0.06) & (s > 0.65) & (s < 0.9)
    hgt = np.where(pm, 0.2 + 0.6 * frame + 0.7 * wreath * (0.8 + 0.2 * np.sin(s * 90)) + 0.5 * swags, hgt)
    cells["attic_panel"] = (0.0, e0, 0.5, e1)
    s = (px - 0.5) / 0.25
    om = m & (px >= 0.5) & (px < 0.75)
    d = _ell(s, t, 0.5, 0.5, 0.34, 0.44)
    ring = np.abs(d - 0.82) < 0.14
    scroll = (np.abs(_ell(s, t, 0.5, 0.5, 0.48, 0.5) - 0.95) < 0.07) & (np.abs(t - 0.5) > 0.3)
    hgt = np.where(om, np.where(d < 1.1, 0.15 + 0.85 * ring + 0.4 * (d < 0.68) + 0.4 * scroll, 0.1 + 0.4 * scroll), hgt)
    cells["cartouche"] = (0.5, e0, 0.75, e1)
    s = (px - 0.75) / 0.25
    qm = m & (px >= 0.75)
    fr = (np.maximum(np.abs(s - 0.5), np.abs(t - 0.5)) > 0.36) & (np.maximum(np.abs(s - 0.5), np.abs(t - 0.5)) < 0.45)
    ros = _ell(s, t, 0.5, 0.5, 0.18, 0.18)
    hgt = np.where(qm, 0.2 + 0.6 * fr + 0.7 * _bump(ros) * (0.7 + 0.3 * np.cos(np.arctan2(t - 0.5, s - 0.5) * 8)), hgt)
    cells["square_panel"] = (0.75, e0, 1.0, e1)
    cells["plain"] = (0.0, 0.9, 1.0, 1.0)
    hgt = K.blur(hgt, 0.8)
    c, fine = granite_field(H, W, seed + 30, base=(206, 197, 180), contrast=0.6)
    ao = np.clip(hgt - K.blur(hgt, 6) + 0.12, -0.3, 0.3)
    c = c * (0.84 + 0.5 * ao)[..., None]
    return K.srgb8(c), K.normal_map(hgt * 7.0 + 0.1 * fine, 1.0), cells


def dome_panel(W=512, H=1024, seed=23):
    """One dome gore (u across, v bottom..top): lead-coated grey with standing seams, streaks."""
    v, u = np.mgrid[0:H, 0:W]
    px, py = (u + 0.5) / W, (v + 0.5) / H
    base = K.lin((122, 131, 136))
    n = K.noise((H, W), seed, beta=2.4, stretch=(1.0, 0.25))
    fine = K.noise((H, W), seed + 1, beta=0.8)
    seam = np.abs(np.mod(px * 6, 1.0) - 0.5)
    ridge = K.smooth(0.47, 0.5, seam)
    bands = np.abs(np.mod(py * 14, 1.0) - 0.5) > 0.485
    k = 1.0 + 0.06 * n + 0.02 * fine - 0.05 * bands
    # streaking runs down from the cartouches and the top ring
    k -= 0.06 * K.smooth(0.0, 1.0, np.abs(K.noise((H, W), seed + 4, beta=2.0, stretch=(1.0, 0.05)))) * (py > 0.1)
    c = base[None, None, :] * k[..., None]
    c = c * (1 + 0.18 * ridge)[..., None]
    height = ridge * 3.0 + 0.2 * bands + 0.08 * fine
    return K.srgb8(c), K.normal_map(height, 1.6)


def copper_roof(W=512, H=512, seed=29):
    """Dark slate-blue standing-seam roof (the aerial photographs), tile 4 m (seams every 0.5 m)."""
    v, u = np.mgrid[0:H, 0:W]
    px = (u + 0.5) / W
    n = K.noise((H, W), seed, beta=2.2)
    n2 = K.noise((H, W), seed + 1, beta=1.0)
    c = K.lin((74, 86, 102))[None, None, :] * (1 + 0.09 * n + 0.04 * n2)[..., None]
    dark = K.lin((52, 60, 72))
    mix = np.clip(0.3 + 0.35 * K.noise((H, W), seed + 2, beta=2.6, stretch=(0.3, 1.0)), 0, 1)[..., None]
    c = c * (1 - 0.45 * mix) + dark * 0.45 * mix
    seam = K.smooth(0.46, 0.5, np.abs(np.mod(px * 8, 1.0) - 0.5))
    c = c * (1 + 0.15 * seam)[..., None]
    return K.srgb8(c), K.normal_map(seam * 3.0 + 0.1 * n2, 1.2)


def skylight(W=512, H=512):
    """Light-court glazing, tile 3 x 3 m: pale blue-grey glass, white frames every 1.5 m x 1 m."""
    v, u = np.mgrid[0:H, 0:W]
    px, py = (u + 0.5) / W, (v + 0.5) / H
    glass = K.lin((104, 126, 140)) * (1 + 0.2 * (1 - py))[..., None]
    fr = (np.abs(np.mod(px * 2, 1.0) - 0.5) > 0.47) | (np.abs(np.mod(py * 3, 1.0) - 0.5) > 0.46)
    c = np.where(fr[..., None], K.lin((196, 200, 198)), glass)
    return K.srgb8(c)


WIN_KINDS = ["sash", "square", "arch", "door"]


def window_atlas(W=1024, H=512, seed=31):
    """4 window kinds across, two rows: row 0 dark offices, row 1 lit. Glass carries a sky reflection
    (pale at the top, darker below, a soft cloud band) over a dim room with curtains at the sides;
    thin bronze muntins. Returns albedo, emissive."""
    cw, ch = W // 4, H // 2
    alb = np.zeros((H, W, 3))
    emi = np.zeros((H, W, 3))
    v, u = np.mgrid[0:ch, 0:cw]
    x, y = (u + 0.5) / cw, (v + 0.5) / ch   # y 0 top .. 1 bottom
    bronze = K.lin((46, 40, 32))
    cloud = K.noise((ch, cw), seed, beta=2.6, stretch=(0.4, 1.0))
    for col, kind in enumerate(WIN_KINDS):
        for row in range(2):
            lit = row == 1
            sky = np.stack([0.30 + 0.22 * (1 - y), 0.36 + 0.22 * (1 - y), 0.44 + 0.2 * (1 - y)], -1)
            sky = sky * (1 + 0.12 * cloud[..., None]) * (0.55 + 0.45 * (1 - y) ** 1.5)[..., None]
            curtain = (np.abs(x - 0.5) > 0.27).astype(float) * (0.8 + 0.2 * np.sin(x * 70))
            room = np.stack([0.045 + 0.0 * y, 0.04 + 0.0 * y, 0.035 + 0.0 * y], -1) * (1 + 0.6 * (y > 0.7))[..., None]
            room = room * (1 - curtain[..., None]) + K.lin((150, 132, 104)) * 0.35 * curtain[..., None]
            fres = 0.55 + 0.25 * (1 - y)
            glass = sky * fres[..., None] + room * (1 - fres)[..., None]
            frame = (x < 0.035) | (x > 0.965) | (y > 0.975)
            if kind == "sash":
                bars = (np.abs(x - 0.5) < 0.008) | (np.abs(y - 0.40) < 0.009) | (np.abs(np.mod(x * 3, 1.0) - 0.5) > 0.494) | (np.abs(np.mod(y * 5, 1.0) - 0.5) > 0.492)
                frame |= y < 0.025
                transom = y < 0.22
            elif kind == "square":
                bars = (np.abs(x - 0.5) < 0.01) | (np.abs(y - 0.5) < 0.01)
                frame |= y < 0.03
                transom = np.zeros_like(x, bool)
            elif kind == "arch":
                cy_ = 0.25
                fan = (y < cy_) & (np.abs(np.mod(np.arctan2(cy_ - y, x - 0.5) / math.pi * 8, 1.0) - 0.5) > 0.47)
                bars = fan | (np.abs(y - cy_) < 0.007) | (np.abs(x - 0.5) < 0.007) | ((y > cy_) & (np.abs(np.mod(y * 7, 1.0) - 0.5) > 0.488)) \
                    | ((y > cy_) & (np.abs(np.mod(x * 3, 1.0) - 0.5) > 0.49))
                transom = y < cy_
            else:  # door: bronze and glass doors under an iron grille fanlight
                cy_ = 0.24
                grille = (y < cy_) & ((np.abs(np.mod(np.arctan2(cy_ - y, x - 0.5) / math.pi * 12, 1.0) - 0.5) > 0.42)
                                      | (np.abs(np.sqrt((x - 0.5) ** 2 + (cy_ - y) ** 2) - 0.25) < 0.015))
                leaves = (y > cy_) & ((np.abs(x - 0.5) < 0.02) | (x < 0.07) | (x > 0.93) | (y > 0.94) | (np.abs(y - 0.62) < 0.02))
                bars = grille | leaves | (np.abs(y - cy_) < 0.015)
                transom = y < cy_
            inner = np.stack([1.0 - 0.25 * y, 0.80 - 0.25 * y, 0.55 - 0.2 * y], -1) * (0.8 + 0.2 * np.sin(x * 4.0))[..., None]
            if lit:
                g = sky * 0.35 + inner * 0.5 * (1 - 0.4 * curtain)[..., None]
                a = np.where((bars | frame)[..., None], bronze, g)
                e = np.where((bars | frame)[..., None], 0.0, inner * np.where(curtain > 0.5, 0.6, 1.0)[..., None] * np.where(transom, 0.75, 1.0)[..., None])
            else:
                a = np.where((bars | frame)[..., None], bronze, glass)
                e = np.where((bars | frame)[..., None], 0.0, 0.03 * inner * (1 + curtain)[..., None])
            alb[row * ch:(row + 1) * ch, col * cw:(col + 1) * cw] = a
            emi[row * ch:(row + 1) * ch, col * cw:(col + 1) * cw] = e
    return K.srgb8(alb), K.srgb8(emi)


def window_uv(kind, lit):
    col = WIN_KINDS.index(kind)
    row = 1 if lit else 0
    pad = 0.004
    return (col / 4 + pad, row / 2 + pad, (col + 1) / 4 - pad, (row + 1) / 2 - pad)


def balustrade(W=1024, H=256, tile=(3.0, 1.0), period=0.3, gold=False):
    """RGBA cut-out: plinth, rail and vase balusters (or a gilded scroll rail)."""
    v, u = np.mgrid[0:H, 0:W]
    xm = (u + 0.5) / W * tile[0]
    ym = (1 - (v + 0.5) / H) * tile[1]   # 0 bottom .. 1 top
    a = np.zeros((H, W))
    rail = ym > tile[1] - 0.14
    plinth = ym < 0.14
    lx = np.mod(xm, period) - period / 2
    t = np.clip((ym - 0.14) / (tile[1] - 0.28), 0, 1)
    if not gold:
        prof = 0.045 + 0.055 * np.exp(-((t - 0.32) / 0.17) ** 2) + 0.012 * (np.abs(t - 0.75) < 0.05) + 0.03 * ((t < 0.07) | (t > 0.93))
        bal = np.abs(lx) < prof
        a = (rail | plinth | bal).astype(np.float64)
        c, _ = granite_field(H, W, 41, base=(208, 199, 182), contrast=0.6)
        shade = np.where(bal & ~(rail | plinth), 0.75 + 0.25 * np.cos(np.clip(lx / np.maximum(prof, 1e-3), -1, 1) * 1.3), 1.0)
        c = c * shade[..., None]
    else:
        loops = np.abs(np.sqrt(lx ** 2 + (t - 0.5) ** 2 * (0.3 ** 2)) - 0.1) < 0.018
        bar = (np.abs(lx) < 0.012)
        a = (rail | plinth | loops | bar).astype(np.float64)
        c = K.lin((222, 178, 88))[None, None, :] * np.ones((H, W, 1)) * (0.85 + 0.15 * np.sin(xm * 40))[..., None]
    img = np.concatenate([K.srgb8(c), (a * 255)[..., None].astype(np.uint8)], -1)
    return img


def gold_cartouche(N=256):
    """RGBA: a gilded shield with scrolls and a crown leaf, for the dome gores."""
    v, u = np.mgrid[0:N, 0:N]
    x, y = (u + 0.5) / N, (v + 0.5) / N
    shield = _ell(x, y, 0.5, 0.52, 0.22, 0.3) < 1
    scrolls = (np.abs(_ell(x, y, 0.27, 0.35, 0.08, 0.08) - 1) < 0.35) | (np.abs(_ell(x, y, 0.73, 0.35, 0.08, 0.08) - 1) < 0.35)
    leaf = (_ell(x, y, 0.5, 0.15, 0.1, 0.07) < 1) | (_ell(x, y, 0.5, 0.88, 0.07, 0.07) < 1)
    a = shield | scrolls | leaf
    d = _ell(x, y, 0.5, 0.52, 0.22, 0.3)
    shade = 0.75 + 0.35 * np.clip(1 - d, 0, 1) + 0.1 * np.sin(x * 50) * scrolls
    c = K.lin((226, 180, 86))[None, None, :] * shade[..., None]
    return np.concatenate([K.srgb8(c), (a * 255)[..., None].astype(np.uint8)], -1)


def flag_us(W=256, H=136):
    v, u = np.mgrid[0:H, 0:W]
    stripe = (np.floor((v + 0.5) / H * 13).astype(int) % 2) == 0
    c = np.where(stripe[..., None], K.lin((178, 34, 52)), K.lin((236, 236, 236)))
    canton = (u < W * 0.4) & (v < H * 7 / 13)
    star = canton & (np.mod(u, 10) < 3) & (np.mod(v, 8) < 3) & ((u // 10 + v // 8) % 2 == 0)
    c = np.where(canton[..., None], K.lin((40, 52, 110)), c)
    c = np.where(star[..., None], K.lin((240, 240, 240)), c)
    return K.srgb8(c)


def flag_ca(W=256, H=136):
    v, u = np.mgrid[0:H, 0:W]
    x, y = (u + 0.5) / W, (v + 0.5) / H
    c = np.ones((H, W, 3)) * K.lin((238, 236, 230))
    c = np.where((y > 0.84)[..., None], K.lin((178, 34, 40)), c)
    star = _ell(x, y, 0.1, 0.12, 0.04, 0.06) < 1
    c = np.where(star[..., None], K.lin((178, 34, 40)), c)
    bear = (_ell(x, y, 0.5, 0.55, 0.2, 0.1) < 1) | (_ell(x, y, 0.66, 0.46, 0.06, 0.05) < 1) | \
           ((np.abs(x - 0.38) < 0.02) | (np.abs(x - 0.45) < 0.02) | (np.abs(x - 0.58) < 0.02) | (np.abs(x - 0.63) < 0.02)) & (y > 0.6) & (y < 0.72)
    c = np.where(bear[..., None], K.lin((90, 62, 40)), c)
    ground_ = (np.abs(y - 0.74) < 0.012) & (np.abs(x - 0.5) < 0.3)
    c = np.where(ground_[..., None], K.lin((70, 110, 50)), c)
    return K.srgb8(c)


def pavers(N=512, seed=71):
    """Granite pavers, tile 4 m: 0.8 x 0.4 m setts in stretcher courses, grey-buff, dark joints."""
    v, u = np.mgrid[0:N, 0:N]
    xm, ym = (u + 0.5) / N * 4.0, (v + 0.5) / N * 4.0
    row = np.floor(ym / 0.4).astype(int)
    xs = xm + (row % 2) * 0.4
    fx, fy = np.mod(xs, 0.8) / 0.8, np.mod(ym, 0.4) / 0.4
    j = np.clip(np.minimum(np.minimum(fx, 1 - fx) * 0.8, np.minimum(fy, 1 - fy) * 0.4) / 0.012, 0, 1)
    bid = row * 13 + np.floor(xs / 0.8).astype(int)
    c, fine = granite_field(N, N, seed, base=(170, 158, 136), contrast=0.8)
    c = c * (1 + 0.07 * np.sin(bid * 9.13) * np.cos(bid * 2.7))[..., None] * (0.6 + 0.4 * j)[..., None]
    stain = K.noise((N, N), seed + 4, beta=2.6)
    c = c * (0.94 + 0.05 * stain)[..., None]
    return K.srgb8(c)


def gravel(N=512, seed=73):
    """Decomposed granite under the groves, tile 3 m: warm tan, pebbles, leaf litter, root shade."""
    r = np.random.default_rng(seed)
    n = K.noise((N, N), seed, beta=0.4)
    m = K.noise((N, N), seed + 1, beta=2.4)
    c = K.lin((176, 152, 118))[None, None, :] * (1 + 0.07 * n + 0.08 * m)[..., None]
    peb = K.blur((r.random((N, N)) < 0.02).astype(float), 0.8)
    c = c * (1 + 0.35 * peb)[..., None]
    leaf = K.blur((r.random((N, N)) < 0.004).astype(float), 1.2) > 0.12
    c = np.where(leaf[..., None], K.lin((118, 96, 58)), c)
    return K.srgb8(c)


def lawn(N=512, seed=79):
    """Mown lawn, tile 6 m: blades noise, faint mowing stripes, clover patches."""
    n = K.noise((N, N), seed, beta=0.3)
    m = K.noise((N, N), seed + 1, beta=2.6)
    v, u = np.mgrid[0:N, 0:N]
    stripe = np.sign(np.sin((u + 0.5) / N * 2 * math.pi * 2))
    c = K.lin((92, 128, 56))[None, None, :] * (1 + 0.12 * n + 0.08 * m + 0.035 * stripe)[..., None]
    dry = np.clip(0.4 * K.noise((N, N), seed + 2, beta=2.8), 0, 1)[..., None]
    c = c * (1 - dry) + K.lin((128, 132, 70)) * dry
    return K.srgb8(c)


print("[city-hall] drawing textures")
ea, en, ee = elevation()
aa, an = ashlar()
ta, tn = trim_stone()
rel_a, rel_n, CELLS = relief_atlas()
da, dn = dome_panel()
ca_, cn_ = copper_roof()
wa, we = window_atlas()
bal = balustrade()
gbal = balustrade(gold=True)
gc = gold_cartouche()

T_ELEV = tex(kit, ea, "granite elevation", quality=80)
T_ELEV_N = tex(kit, en, "elevation joints", quality=60)
T_ELEV_E = tex(kit, ee, "elevation floodlight pools", quality=80)
T_ASH = tex(kit, aa, "granite ashlar", quality=80)
T_ASH_N = tex(kit, an, "ashlar joints", quality=70)
T_TRIM = tex(kit, ta, "granite trim")
T_TRIM_N = tex(kit, tn, "granite grain", quality=70)
T_REL = tex(kit, rel_a, "carved granite atlas", quality=80)
T_REL_N = tex(kit, rel_n, "carving relief", quality=68)
T_DOME = tex(kit, da, "dome lead gore")
# the dome at night: floodlit from the podium, much brighter than the lead by day (refs 1, 16)
T_DOME_E = tex(kit, K.srgb8(np.clip(K.lin(np.asarray(da, float)) * 2.4, 0, 1)), "dome floodlit", quality=80)
T_DOME_N = tex(kit, dn, "dome seams", quality=72)

# Flood-lit stone: the emissive map is the stone itself; roles for waterfront/city-hall tinting.
FLOOD_ROLES = {}


def flood(name, role, level, **kw):
    m = kit.material(name, emissive=tuple(level * c for c in (1.0, 0.86, 0.66)), **kw)
    FLOOD_ROLES[name] = role
    return m


# the wall materials map the elevation per pair of column bays (bwall()); faces drawn without explicit
# UVs (spandrels, returns) take it at about one pair of bays per 7.6 m
RUST = flood("light_tower_flood.101", "base", 0.35, base=T_ELEV, normal=T_ELEV_N, emissive_tex=T_ELEV_E, rough=0.88, tile=(7.6, ELEV_H))
WALL = flood("light_tower_flood.102", "wall", 0.6, base=T_ELEV, normal=T_ELEV_N, emissive_tex=T_ELEV_E, rough=0.85, tile=(7.6, ELEV_H))
TRIM = flood("light_tower_flood.103", "trim", 0.42, base=T_TRIM, normal=T_TRIM_N, emissive_tex=T_TRIM, rough=0.82, tile=(2.0, 2.0))
TYMP = flood("light_tower_flood.111", "trim", 0.30, base=T_TRIM, normal=T_TRIM_N, emissive_tex=T_TRIM, rough=0.85, color=(214, 208, 196), tile=(2.0, 2.0))
CARVE = flood("light_tower_flood.104", "trim", 0.40, base=T_REL, normal=T_REL_N, emissive_tex=T_REL, rough=0.85)
DRUM = flood("light_tower_flood.105", "drum", 1.0, base=T_ASH, normal=T_ASH_N, emissive_tex=T_ASH, rough=0.85, tile=(3.0, 1.5))
DOME = flood("light_tower_flood.106", "dome", 0.9, base=T_DOME, normal=T_DOME_N, emissive_tex=T_DOME_E, rough=0.55, metal=0.15)
GOLD = flood("light_tower_flood.107", "gold", 0.85, color=(236, 180, 72), rough=0.34, metal=0.35)
BAL = flood("light_tower_flood.108", "trim", 0.40, base=tex(kit, bal, "stone balustrade"), emissive_tex=None, rough=0.85, double=True, cutoff=0.5, tile=(3.0, 1.0))
GBAL = flood("light_tower_flood.109", "gold", 0.85, base=tex(kit, gbal, "gilded rail"), rough=0.4, metal=0.35, double=True, cutoff=0.5, tile=(3.0, 1.0))
GCART = flood("light_tower_flood.110", "gold", 0.85, base=tex(kit, gc, "gilded cartouche"), rough=0.4, metal=0.35, cutoff=0.5)
kit.w.gltf["materials"][BAL]["emissiveTexture"] = {"index": kit.w.gltf["materials"][BAL]["pbrMetallicRoughness"]["baseColorTexture"]["index"]}
STEP = kit.material("city_hall_granite_steps", base=T_TRIM, normal=T_TRIM_N, color=(226, 220, 208), rough=0.8, tile=(2.0, 2.0))
COPPER = kit.material("city_hall_slate_roof", base=tex(kit, ca_, "slate blue roof"), normal=tex(kit, cn_, "standing seams", quality=70), rough=0.62, metal=0.15, tile=(4.0, 4.0))
SKY = kit.material("city_hall_light_court_glazing", base=tex(kit, skylight(), "light court glazing"), rough=0.15, metal=0.4, tile=(3.0, 3.0))
MEMB = kit.material("city_hall_flat_roof", color=(70, 74, 80), rough=0.9)
GLASS = kit.material("light_office_glass.101", base=tex(kit, wa, "windows"), emissive=(1.0, 0.92, 0.8), emissive_tex=tex(kit, we, "lit offices"), rough=0.18, metal=0.2)
IRON = kit.material("city_hall_cast_iron", color=(34, 34, 32), rough=0.5, metal=0.6)
LAMP = kit.material("light_bridge_lamp.101", color=(240, 236, 222), emissive=(1.0, 0.9, 0.72), rough=0.3)
PAVE = kit.material("city_hall_plaza_pavers", base=tex(kit, pavers(), "plaza pavers", quality=82), rough=0.85, tile=(4.0, 4.0))
GRAVEL = kit.material("city_hall_plaza_gravel", base=tex(kit, gravel(), "grove gravel", quality=80), rough=0.95, tile=(3.0, 3.0))
GRASS = kit.material("city_hall_plaza_lawn", base=tex(kit, lawn(), "plaza lawn", quality=80), rough=0.95, tile=(6.0, 6.0))
FLAG_US = kit.material("city_hall_flag_us", base=tex(kit, flag_us(), "flag us"), rough=0.8, double=True)
FLAG_CA = kit.material("city_hall_flag_ca", base=tex(kit, flag_ca(), "flag california"), rough=0.8, double=True)
POLE = kit.material("city_hall_flagpole", color=(200, 200, 196), rough=0.35, metal=0.7)

# ------------------------------------------------------------------ geometry helpers


def E(p0, p1):
    """A facade frame from p0 to p1 (model x, z) whose outward normal is (-t_z, t_x)."""
    a, b = np.array(p0, float), np.array(p1, float)
    d = b - a
    L = float(np.linalg.norm(d))
    t = d / L
    n = np.array([-t[1], t[0]])
    return {"a": a, "t": t, "n": n, "L": L}


def P3(e, u, y, o):
    q = e["a"] + e["t"] * u + e["n"] * o
    return (float(q[0]), float(y), float(q[1]))


def ebox(e, u0, u1, y0, y1, o0, o1, mat, faces=("front", "back", "top", "bottom", "start", "end"), front_mat=None):
    if u1 - u0 < 1e-4 or y1 - y0 < 1e-4 or o1 - o0 < 1e-5:
        return
    n3 = (float(e["n"][0]), 0.0, float(e["n"][1]))
    t3 = (float(e["t"][0]), 0.0, float(e["t"][1]))
    neg = lambda v: tuple(-c for c in v)
    q = lambda u, y, o: P3(e, u, y, o)
    if "front" in faces:
        kit.poly([q(u0, y0, o1), q(u1, y0, o1), q(u1, y1, o1), q(u0, y1, o1)], front_mat or mat, face=n3)
    if "back" in faces:
        kit.poly([q(u0, y0, o0), q(u1, y0, o0), q(u1, y1, o0), q(u0, y1, o0)], mat, face=neg(n3))
    if "top" in faces:
        kit.poly([q(u0, y1, o0), q(u1, y1, o0), q(u1, y1, o1), q(u0, y1, o1)], mat, face=(0, 1, 0))
    if "bottom" in faces:
        kit.poly([q(u0, y0, o0), q(u1, y0, o0), q(u1, y0, o1), q(u0, y0, o1)], mat, face=(0, -1, 0))
    if "start" in faces:
        kit.poly([q(u0, y0, o0), q(u0, y0, o1), q(u0, y1, o1), q(u0, y1, o0)], mat, face=neg(t3))
    if "end" in faces:
        kit.poly([q(u1, y0, o0), q(u1, y0, o1), q(u1, y1, o1), q(u1, y1, o0)], mat, face=t3)


def fquad(e, u0, u1, y0, y1, o, mat, cell=None, rep=None):
    """A quad on the facade plane at offset o; cell = atlas (u0, v0, u1, v1), rep = metres per repeat in u."""
    pts = [P3(e, u0, y0, o), P3(e, u1, y0, o), P3(e, u1, y1, o), P3(e, u0, y1, o)]
    n3 = (float(e["n"][0]), 0.0, float(e["n"][1]))
    if cell is None:
        kit.poly(pts, mat, face=n3)
        return
    cu0, cv0, cu1, cv1 = cell
    if rep:
        a, b = u0 / rep, u1 / rep
        uv = [(a, cv1), (b, cv1), (b, cv0), (a, cv0)]
    else:
        uv = [(cu0, cv1), (cu1, cv1), (cu1, cv0), (cu0, cv0)]
    kit.poly(pts, mat, uv=uv, face=n3)


def fluted_shaft(cx, cz, prof, flutes, mat):
    """A shaft with `flutes` concave flutes (three samples a flute: arris, hollow, hollow) on the
    radius profile [(r, y), ...]; the hollows sink 7 % of the radius."""
    n = flutes * 3
    G = np.zeros((n + 1, len(prof), 3))
    for i in range(n + 1):
        a = 2 * math.pi * i / n
        k = i % 3
        depth = 0.0 if k == 0 else 0.07
        for j, (r, y) in enumerate(prof):
            rr = r * (1 - depth)
            G[i, j] = (cx + rr * math.cos(a), y, cz - rr * math.sin(a))
    kit.grid(G, mat, smooth=True, closed_u=True)


def column(e, u, o, y0, y1, r, seg=14, mat=None, base=True, cap=True, flutes=0):
    """Roman Doric column on a facade frame: square plinth, torus, shaft with entasis, echinus, abacus."""
    mat = TRIM if mat is None else mat
    c = P3(e, u, 0, o)
    cx, cz = c[0], c[2]
    h = y1 - y0
    yb = y0
    if base:
        s = r * 1.32
        kit.box(cx - s, y0, cz - s, cx + s, y0 + 0.22 * r / 0.5, cz + s, mat)
        yb = y0 + 0.22 * r / 0.5
        kit.lathe([(r * 1.22, yb), (r * 1.25, yb + 0.1 * r), (r * 1.12, yb + 0.24 * r), (r * 1.02, yb + 0.34 * r)], seg, mat, cx, cz)
        yb += 0.34 * r
    yc = y1 - (0.62 * r if cap else 0.0)
    prof = []
    for k in range(5):
        t = k / 4
        rr = r * (1.0 - 0.13 * t ** 1.4 + 0.02 * math.sin(t * math.pi))
        prof.append((rr, yb + (yc - yb) * t))
    if flutes:
        fluted_shaft(cx, cz, prof, flutes, mat)
    else:
        kit.lathe(prof, seg, mat, cx, cz)
    if cap:
        top = r * 0.87
        kit.lathe([(top, yc), (top * 1.05, yc + 0.08 * r), (r * 1.22, yc + 0.32 * r), (r * 1.25, yc + 0.36 * r)], seg, mat, cx, cz)
        s = r * 1.32
        kit.box(cx - s, yc + 0.36 * r, cz - s, cx + s, y1, cz + s, mat)


def pilaster(e, u0, u1, y0, y1, o, proud, mat=None):
    mat = TRIM if mat is None else mat
    ebox(e, u0, u1, y0, y1, o, o + proud, mat, faces=("front", "start", "end"))
    ebox(e, u0 - 0.06, u1 + 0.06, y1 - 0.45, y1, o, o + proud + 0.1, mat, faces=("front", "start", "end", "bottom"))
    ebox(e, u0 - 0.06, u1 + 0.06, y0, y0 + 0.35, o, o + proud + 0.08, mat, faces=("front", "start", "end", "top"))


def window(e, uc, w, y0, y1, o, depth, kind="sash", lit=None, hood=None, surround=True, sill=True):
    """A window opening's reveals, pane (atlas cell) and dressing. The wall's hole is cut by wall()."""
    if lit is None:
        lit = RNG.random() < 0.25
    u0, u1 = uc - w / 2, uc + w / 2
    q = lambda u, y, d: P3(e, u, y, o - d)
    # reveals face into the opening
    kit.quad(q(u0, y0, 0), q(u0, y0, depth), q(u0, y1, depth), q(u0, y1, 0), TRIM)
    kit.quad(q(u1, y1, 0), q(u1, y1, depth), q(u1, y0, depth), q(u1, y0, 0), TRIM)
    kit.quad(q(u1, y0, 0), q(u1, y0, depth), q(u0, y0, depth), q(u0, y0, 0), TRIM)
    kit.quad(q(u0, y1, 0), q(u0, y1, depth), q(u1, y1, depth), q(u1, y1, 0), TRIM)
    fquad(e, u0, u1, y0, y1, o - depth, GLASS, cell=window_uv(kind, lit))
    if surround:
        b = 0.16
        for a_, b_, c_, d_ in ((u0 - b, u0, y0, y1 + b), (u1, u1 + b, y0, y1 + b), (u0, u1, y1, y1 + b)):
            ebox(e, a_, b_, c_, d_, o, o + 0.07, TRIM, faces=("front", "start", "end", "top", "bottom"))
    if sill:
        ebox(e, u0 - 0.22, u1 + 0.22, y0 - 0.16, y0, o, o + 0.16, TRIM)
    if hood == "cornice":
        ebox(e, u0 - 0.35, u1 + 0.35, y1 + 0.18, y1 + 0.42, o, o + 0.32, TRIM)
        ebox(e, u0 - 0.2, u1 + 0.2, y1 + 0.16, y1 + 0.18 + 0.001, o, o + 0.2, TRIM, faces=("front",))
    elif hood == "pediment":
        ebox(e, u0 - 0.3, u1 + 0.3, y1 + 0.18, y1 + 0.34, o, o + 0.3, TRIM)
        pediment(e, (u0 + u1) / 2, (u1 - u0) / 2 + 0.36, y1 + 0.34, 0.55 + 0.08 * w, o, 0.3, TRIM, tympanum=TRIM)


def arch_window(e, uc, w, y0, ys, o, depth, kind="arch", lit=None, wallmat=None, keystone=True):
    """An arched opening: spandrels to the wall's rectangular hole, a reveal along the arch,
    an arched pane mapped to the atlas cell, an archivolt and a keystone."""
    if lit is None:
        lit = RNG.random() < 0.3
    wallmat = WALL if wallmat is None else wallmat
    r = w / 2
    u0, u1 = uc - r, uc + r
    ytop = ys + r
    nseg = 10
    arc = [(uc + r * math.cos(math.pi - math.pi * k / nseg), ys + r * math.sin(math.pi - math.pi * k / nseg)) for k in range(nseg + 1)]
    n3 = (float(e["n"][0]), 0.0, float(e["n"][1]))
    # spandrels (left: from the top-left corner down to the spring, along the arc to the crown)
    half = nseg // 2
    kit.poly([P3(e, u0, ytop, o)] + [P3(e, a, b, o) for a, b in arc[:half + 1]], wallmat, face=n3)
    kit.poly([P3(e, uc, ytop, o)] + [P3(e, a, b, o) for a, b in arc[half:]] + [P3(e, u1, ytop, o)], wallmat, face=n3)
    q = lambda u, y, d: P3(e, u, y, o - d)
    kit.quad(q(u0, y0, 0), q(u0, y0, depth), q(u0, ys, depth), q(u0, ys, 0), TRIM)
    kit.quad(q(u1, ys, 0), q(u1, ys, depth), q(u1, y0, depth), q(u1, y0, 0), TRIM)
    kit.quad(q(u1, y0, 0), q(u1, y0, depth), q(u0, y0, depth), q(u0, y0, 0), TRIM)
    for (a0, b0), (a1, b1) in zip(arc, arc[1:]):
        kit.quad(q(a0, b0, 0), q(a0, b0, depth), q(a1, b1, depth), q(a1, b1, 0), TRIM)
    cu0, cv0, cu1, cv1 = window_uv(kind, lit)
    outline = [(u0, y0), (u1, y0)] + [(a, b) for a, b in arc[::-1]]
    uv = [(cu0 + (cu1 - cu0) * (a - u0) / w, cv1 - (cv1 - cv0) * (b - y0) / (ytop - y0)) for a, b in outline]
    kit.poly([q(a, b, depth) for a, b in outline], GLASS, uv=uv, face=n3)
    # archivolt: a moulded band round the arch, proud of the wall
    band = 0.28
    outer = [(uc + (r + band) * math.cos(math.pi - math.pi * k / nseg), ys + (r + band) * math.sin(math.pi - math.pi * k / nseg)) for k in range(nseg + 1)]
    for (a0, b0), (a1, b1), (c0, d0), (c1, d1) in zip(arc, arc[1:], outer, outer[1:]):
        kit.poly([P3(e, a0, b0, o + 0.08), P3(e, c0, d0, o + 0.08), P3(e, c1, d1, o + 0.08), P3(e, a1, b1, o + 0.08)], TRIM, face=n3)
        kit.quad(P3(e, c0, d0, o), P3(e, c1, d1, o), P3(e, c1, d1, o + 0.08), P3(e, c0, d0, o + 0.08), TRIM)
    if keystone:
        ebox(e, uc - 0.32, uc + 0.32, ytop - 0.1, ytop + band + 0.35, o, o + 0.2, TRIM)
    ebox(e, u0 - 0.2, u0 + 0.05, y0, ys, o, o + 0.08, TRIM, faces=("front", "start"))
    ebox(e, u1 - 0.05, u1 + 0.2, y0, ys, o, o + 0.08, TRIM, faces=("front", "end"))


def pediment(e, uc, half, y0, rise, o, proud, mat, tympanum=None, sculpture=False):
    """A triangular pediment on a facade: raking cornices and a recessed tympanum."""
    n3 = (float(e["n"][0]), 0.0, float(e["n"][1]))
    t3 = (float(e["t"][0]), 0.0, float(e["t"][1]))
    ap = y0 + rise
    tym = tympanum or mat
    inset = 0.18 * half / 6
    # tympanum
    if sculpture:
        pts = [(uc - half, y0), (uc + half, y0), (uc, ap)]
        kit.poly([P3(e, a, b, o - 0.15) for a, b in pts], TYMP, face=n3)
        kit.poly([P3(e, uc - half, y0, o - 0.15), P3(e, uc + half, y0, o - 0.15), P3(e, uc, ap, o - 0.15)], TRIM, face=tuple(-c for c in n3))
        pediment_group(e, uc, half, y0, rise, o - 0.15)
    else:
        kit.poly([P3(e, uc - half, y0, o), P3(e, uc + half, y0, o), P3(e, uc, ap, o)], tym, face=n3)
        kit.poly([P3(e, uc - half, y0, o - 1.0), P3(e, uc + half, y0, o - 1.0), P3(e, uc, ap, o - 1.0)], tym, face=tuple(-c for c in n3))
        for side in (-1, 1):
            kit.poly([P3(e, uc + side * half, y0, o), P3(e, uc, ap, o), P3(e, uc, ap, o - 1.0), P3(e, uc + side * half, y0, o - 1.0)], tym, face=(0, 1, 0))
    # raking cornices: sloped slabs
    th = 0.42 * max(0.6, half / 8)
    for side in (-1, 1):
        a = (uc + side * (half + 0.3), y0 - 0.3 * rise / half)
        b = (uc, ap)
        # outer slab: front face and top
        f = [P3(e, a[0], a[1], o + proud), P3(e, b[0], b[1], o + proud), P3(e, b[0], b[1] + th, o + proud), P3(e, a[0], a[1] + th, o + proud)]
        if side > 0:
            f = [f[1], f[0], f[3], f[2]]
        kit.poly(f, mat, face=n3)
        kit.poly([P3(e, a[0], a[1] + th, o - 1.2), P3(e, a[0], a[1] + th, o + proud), P3(e, b[0], b[1] + th, o + proud), P3(e, b[0], b[1] + th, o - 1.2)], mat, face=(0, 1, 0))
        kit.poly([P3(e, a[0], a[1], o - 0.2), P3(e, a[0], a[1], o + proud), P3(e, b[0], b[1], o + proud), P3(e, b[0], b[1], o - 0.2)], mat, face=(0, -1, 0))
        kit.poly([P3(e, a[0], a[1], o + proud), P3(e, a[0], a[1] + th, o + proud), P3(e, a[0], a[1] + th, o - 0.2), P3(e, a[0], a[1], o - 0.2)], mat, face=(-side * float(e["t"][0]), 0, -side * float(e["t"][1])))
    # horizontal cornice under the tympanum
    ebox(e, uc - half - 0.25, uc + half + 0.25, y0 - 0.3, y0, o - 0.2, o + proud, mat)
    if sculpture:
        # modillions: block brackets under the raking cornices, every 0.9 m
        L = math.hypot(half, rise)
        n = int(L / 0.9)
        for side in (-1, 1):
            for k in range(1, n):
                t = k / n
                u = uc + side * half * (1 - t)
                yy = y0 + rise * t - 0.02
                ebox(e, u - 0.13, u + 0.13, yy - 0.26, yy, o, o + proud - 0.05, mat, faces=("front", "bottom", "start", "end"))


def wall(e, u0, u1, y0, y1, o, mat, holes=(), bay=None):
    """A wall on the facade plane at offset o between u0 and u1; holes (u0, u1, y0, y1) are cut.
    The elevation walls (RUST, WALL) map one pair of column bays per texture repeat: bay = (u of a
    column line, bay width); v is the height (ELEV_H per repeat), so ledges and pools line up."""
    if mat not in (RUST, WALL):
        a = P3(e, u0, 0, o)
        b = P3(e, u1, 0, o)
        kit.wall((a[0], a[2]), (b[0], b[2]), y0, y1, mat, openings=[(h[0] - u0, h[1] - u0, h[2], h[3], "open") for h in holes])
        return
    org, step = bay if bay is not None else (0.0, 3.8)
    n3 = (float(e["n"][0]), 0.0, float(e["n"][1]))
    ops = sorted([tuple(h) for h in holes if h[1] > h[0] and h[3] > h[2]], key=lambda h: h[0])
    cuts = sorted({u0, u1, *[min(max(h[0], u0), u1) for h in ops], *[min(max(h[1], u0), u1) for h in ops]})

    def rect(a_, b_, ya, yb):
        if yb - ya < 1e-4:
            return
        ua, ub_ = (a_ - org) / (2 * step), (b_ - org) / (2 * step)
        kit.poly([P3(e, a_, ya, o), P3(e, b_, ya, o), P3(e, b_, yb, o), P3(e, a_, yb, o)], mat,
                 uv=[(ua, -ya / ELEV_H), (ub_, -ya / ELEV_H), (ub_, -yb / ELEV_H), (ua, -yb / ELEV_H)], face=n3)

    for a_, b_ in zip(cuts, cuts[1:]):
        if b_ - a_ < 1e-6:
            continue
        m = (a_ + b_) / 2
        hs = sorted([(h[2], h[3]) for h in ops if h[0] <= m <= h[1]])
        yy = y0
        for h0, h1 in hs:
            if h0 > yy:
                rect(a_, b_, yy, min(h0, y1))
            yy = max(yy, h1)
        if yy < y1:
            rect(a_, b_, yy, y1)


def frieze(e, u0, u1, y0, y1, o, rep=3.8, cell="frieze"):
    fquad(e, u0, u1, y0, y1, o, CARVE, cell=CELLS[cell], rep=rep)


def entablature(e, u0, u1, y0, y1, o, depth_back=1.0, proud=0.75, rep=3.8):
    """Architrave (fasciae), carved frieze, dentils and a projecting cornice."""
    h = y1 - y0
    ya, yf, yc = y0 + 0.30 * h, y0 + 0.66 * h, y0 + 0.74 * h
    ebox(e, u0, u1, y0, y0 + 0.15 * h, o - depth_back, o, TRIM, faces=("front", "bottom", "start", "end"))
    ebox(e, u0, u1, y0 + 0.15 * h, ya, o - depth_back, o + 0.04, TRIM, faces=("front", "start", "end", "bottom"))
    ebox(e, u0, u1, ya, yf, o - depth_back, o, TRIM, faces=("start", "end"))
    frieze(e, u0, u1, ya, yf, o, rep=rep)
    ebox(e, u0 - 0.1, u1 + 0.1, yf, yc, o - depth_back, o + proud * 0.35, TRIM, faces=("bottom", "start", "end"))
    fquad(e, u0 - 0.1, u1 + 0.1, yf, yc, o + proud * 0.35, CARVE, cell=CELLS["dentils"], rep=2.0)
    ebox(e, u0 - 0.2, u1 + 0.2, yc, y1, o - depth_back, o + proud, TRIM)


def balustrade_run(e, u0, u1, y0, o, h=0.95, mat=None):
    mat = BAL if mat is None else mat
    pts = [P3(e, u0, y0, o), P3(e, u1, y0, o), P3(e, u1, y0 + h, o), P3(e, u0, y0 + h, o)]
    kit.poly(pts, mat, uv=[(u0 / 3.0, 1.0), (u1 / 3.0, 1.0), (u1 / 3.0, 0.0), (u0 / 3.0, 0.0)])
    ebox(e, u0, u1, y0 + h, y0 + h + 0.12, o - 0.16, o + 0.16, TRIM)
    # pedestals every few metres
    n = max(1, int((u1 - u0) / 4.0))
    for k in range(n + 1):
        u = u0 + (u1 - u0) * k / n
        ebox(e, u - 0.24, u + 0.24, y0, y0 + h + 0.18, o - 0.24, o + 0.24, TRIM)


# ------------------------------------------------------------------ facades

def bays(L, n, margin):
    """n bay centres between margin and L - margin, and the n + 1 column positions between them."""
    step = (L - 2 * margin) / n
    cols = [margin + k * step for k in range(n + 1)]
    return [c + step / 2 for c in cols[:-1]], cols, step


def base_storey(e, u0, u1, centres, o=0.0, top=Y_B, doors=()):
    """Rusticated ground floor and mezzanine with windows, the plinth and the string course."""
    holes = []
    for c in centres:
        if any(abs(c - d) < 1e-6 for d in doors):
            continue
        holes += [(c - 0.78, c + 0.78, 1.4, 4.7), (c - 0.7, c + 0.7, 5.7, 7.3)]
    step = centres[1] - centres[0] if len(centres) > 1 else 3.8
    bay = (centres[0] - step / 2, step)
    wall(e, u0, u1, 0.9, top, o, RUST, holes, bay=bay)
    for c in centres:
        if any(abs(c - d) < 1e-6 for d in doors):
            continue
        window(e, c, 1.56, 1.4, 4.7, o, 0.55, "sash", surround=False)
        window(e, c, 1.40, 5.7, 7.3, o, 0.5, "square", surround=False, sill=False)
        ebox(e, c - 0.35, c + 0.35, 4.7, 5.45, o, o + 0.12, TRIM)   # keystone block
    ebox(e, u0, u1, Y_PL, 0.9, o, o + 0.3, TRIM, faces=("front", "top", "start", "end"))
    ebox(e, u0 - 0.05, u1 + 0.05, top, top + 0.6, o - 0.4, o + 0.25, TRIM, faces=("front", "top", "bottom", "start", "end"))


def wing(e, n_bays, o_wall=-0.35, top_attic=True, columns=True, pediment_over=None, margin=1.2):
    """A wing front: base, an engaged Doric colonnade with two floors of windows, entablature, attic."""
    L = e["L"]
    centres, cols, step = bays(L, n_bays, margin)
    base_storey(e, 0, L, centres)
    yc0 = Y_SC
    holes = []
    for c in centres:
        holes += [(c - 0.8, c + 0.8, 10.0, 14.4), (c - 0.7, c + 0.7, 15.5, 16.9)]
    wall(e, 0, L, yc0, Y_C1, o_wall, WALL, holes, bay=(cols[0], step))
    for i, c in enumerate(centres):
        window(e, c, 1.6, 10.0, 14.4, o_wall, 0.45, "sash", hood="pediment" if (i % 2 == 0 and not columns) else "cornice")
        window(e, c, 1.4, 15.5, 16.9, o_wall, 0.4, "square", sill=True)
        # balconette under the main window
        ebox(e, c - 1.05, c + 1.05, 9.25, 9.95, o_wall, o_wall + 0.5, TRIM)
    if columns:
        for c in cols:
            column(e, c, o_wall + 0.42, yc0, Y_C1, 0.5, seg=12)
    entablature(e, 0, L, Y_C1, Y_EN, o_wall + 0.95, depth_back=1.4, proud=0.7, rep=step)
    if top_attic:
        holes = [(c - 0.55, c + 0.55, 20.5, 22.1) for c in centres]
        wall(e, 0, L, Y_EN, Y_AT, o_wall + 0.25, WALL, holes, bay=(cols[0], step))
        for c in centres:
            window(e, c, 1.1, 20.5, 22.1, o_wall + 0.25, 0.35, "square", surround=False, sill=False)
        for c in cols:
            ebox(e, c - 0.5, c + 0.5, Y_EN, Y_AT, o_wall + 0.25, o_wall + 0.45, TRIM, faces=("front", "start", "end"))
        ebox(e, -0.1, L + 0.1, Y_AT, Y_AT + 0.35, o_wall - 0.5, o_wall + 0.65, TRIM)
        balustrade_run(e, 0, L, Y_AT + 0.35, o_wall + 0.3, h=0.9)
    return centres, cols


def corner_pavilion(e, ped=True):
    """Corner pavilion front: paired pilasters at the edges, two engaged columns, three window bays,
    entablature, attic and (on the long fronts) a small pediment."""
    L = e["L"]
    centres = [L / 2 - 4.2, L / 2, L / 2 + 4.2]
    base_storey(e, 0, L, centres)
    holes = []
    for c in centres:
        holes += [(c - 0.8, c + 0.8, 10.0, 14.4), (c - 0.7, c + 0.7, 15.5, 16.9)]
    ow = -0.15
    wall(e, 0, L, Y_SC, Y_C1, ow, WALL, holes, bay=(L / 2 - 6.3, 4.2))
    for i, c in enumerate(centres):
        window(e, c, 1.6, 10.0, 14.4, ow, 0.45, "sash", hood="pediment" if i == 1 else "cornice")
        window(e, c, 1.4, 15.5, 16.9, ow, 0.4, "square")
    for u0 in (0.25, 1.65, L - 2.65, L - 1.25):
        pilaster(e, u0, u0 + 1.0, Y_SC, Y_C1, ow, 0.32)
    for c in (L / 2 - 2.1, L / 2 + 2.1):
        column(e, c, ow + 0.42, Y_SC, Y_C1, 0.5, seg=12)
    entablature(e, 0, L, Y_C1, Y_EN, ow + 0.95, depth_back=1.4, proud=0.7, rep=4.2)
    holes = [(c - 0.55, c + 0.55, 20.5, 22.1) for c in centres]
    wall(e, 0, L, Y_EN, Y_AT, ow + 0.25, WALL, holes, bay=(L / 2 - 6.3, 4.2))
    for c in centres:
        window(e, c, 1.1, 20.5, 22.1, ow + 0.25, 0.35, "square", surround=False, sill=False)
    ebox(e, -0.1, L + 0.1, Y_AT, Y_AT + 0.35, ow - 0.5, ow + 0.65, TRIM)
    if ped:
        pediment(e, L / 2, L / 2 - 1.3, Y_EN, 2.9, ow + 0.95, 0.55, TRIM, tympanum=WALL)
        balustrade_run(e, 0, 1.6, Y_AT + 0.35, ow + 0.3, h=0.9)
        balustrade_run(e, L - 1.6, L, Y_AT + 0.35, ow + 0.3, h=0.9)
    else:
        balustrade_run(e, 0, L, Y_AT + 0.35, ow + 0.3, h=0.9)


def pavilion(e, loggia):
    """The central pavilion: three arched doorways, a balcony with a gilded rail, six free columns
    (paired at the ends) before a loggia of three arched windows with cartouches, the entablature
    and the pediment with its sculpture group. loggia: depth of the upper wall behind the face."""
    L = e["L"]
    mid = L / 2
    doors = [mid - 4.8, mid, mid + 4.8]
    # rusticated base with three arched doorways
    holes = [(d - 1.4, d + 1.4, 0.0, 5.9) for d in doors]
    wall(e, 0, L, 0.9, Y_B, 0.0, RUST, [(h[0], h[1], 0.9, h[3]) for h in holes], bay=(mid - 7.2, 4.8))
    for d in doors:
        ebox(e, d - 1.4, d + 1.4, 0.0, 0.9, -0.6, -0.55, STEP, faces=("top",))
        arch_window(e, d, 2.8, 0.0, 4.5, 0.0, 0.6, kind="door", lit=True, wallmat=RUST)
    ebox(e, 0, L, Y_PL, 0.9, 0.0, 0.3, TRIM, faces=("front", "top", "start", "end"))
    for u0, u1 in ((0, doors[0] - 1.4), (doors[2] + 1.4, L)):
        ebox(e, u0, u1, Y_PL, 0.9, 0.0, 0.3, TRIM, faces=("front", "top", "start", "end"))
    # balcony slab and gilded rail
    ebox(e, -0.1, L + 0.1, Y_B, Y_PC0, -loggia - 0.2, 0.35, TRIM)
    gb = [P3(e, 0.4, Y_PC0, 0.25), P3(e, L - 0.4, Y_PC0, 0.25), P3(e, L - 0.4, Y_PC0 + 0.95, 0.25), P3(e, 0.4, Y_PC0 + 0.95, 0.25)]
    kit.poly(gb, GBAL, uv=[(0, 1), ((L - 0.8) / 3.0, 1), ((L - 0.8) / 3.0, 0), (0, 0)])
    ebox(e, 0.4, L - 0.4, Y_PC0 + 0.95, Y_PC0 + 1.05, 0.2, 0.3, GOLD)
    # loggia wall with three arched windows and cartouches
    ow = -loggia
    wins = doors
    holes = [(c - 1.45, c + 1.45, 10.2, 15.3 + 1.45) for c in wins]
    wall(e, 1.3, L - 1.3, Y_PC0, Y_PC1, ow, WALL, holes, bay=(mid - 7.2, 4.8))
    for c in wins:
        arch_window(e, c, 2.9, 10.2, 15.3, ow, 0.5, kind="arch")
        ebox(e, c - 1.6, c + 1.6, 10.0, 10.2, ow, ow + 0.25, TRIM)
        cartouche(e, c, 19.2, 1.15, 1.45, ow)
    # antae (corner piers) and the loggia returns
    for u0, u1 in ((0, 1.3), (L - 1.3, L)):
        ebox(e, u0, u1, Y_PC0, Y_PC1, ow, 0.05, WALL, faces=("front", "start", "end"))
        pilaster(e, u0 + 0.15, u1 - 0.15, Y_PC0, Y_PC1, 0.05, 0.12)
    # loggia ceiling
    ebox(e, 1.3, L - 1.3, Y_PC1 - 0.01, Y_PC1, ow, 0.0, TRIM, faces=("bottom",))
    # free-standing columns: pairs at the ends, two in the middle
    for c in (mid - 9.4, mid - 7.2, mid - 2.4, mid + 2.4, mid + 7.2, mid + 9.4):
        column(e, c, -0.7, Y_PC0, Y_PC1, 0.68, seg=16, flutes=20)
    entablature(e, 0, L, Y_PC1, Y_PEN, 0.05, depth_back=loggia + 0.3, proud=0.75, rep=L / 6)
    pediment(e, mid, mid + 0.1, Y_PEN, Y_PED - Y_PEN, 0.05, 0.6, TRIM, sculpture=True)


def local_frame(e, u, y, o):
    """4x4 from a local frame on the facade (x along it, y up, z out of the wall) to the model."""
    t = np.array([e["t"][0], 0.0, e["t"][1]])
    n = np.array([e["n"][0], 0.0, e["n"][1]])
    M = np.eye(4)
    M[:3, 0], M[:3, 1], M[:3, 2] = t, (0.0, 1.0, 0.0), n
    M[:3, 3] = P3(e, u, y, o)
    return M


def rot_z(a):
    c, s_ = math.cos(a), math.sin(a)
    return np.array([[c, -s_, 0, 0], [s_, c, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], dtype=np.float64)


def blob(M, c, r, mat, roll=0.0, seg=7, rings=4):
    """An ellipsoid at local centre c with radii r, turned by roll in the wall plane."""
    with kit.xf(M @ K.translate(*c) @ rot_z(roll)):
        kit.ellipsoid((0.0, 0.0, 0.0), r, seg, rings, mat)


# Figure poses for the pediment group, in units of the figure height, x toward the pediment centre:
# (x, y, z, rx, ry, rz, roll)
POSES = {
    "seated": [(0, 0.18, 0, 0.26, 0.18, 0.14, 0), (0, 0.36, 0.12, 0.16, 0.07, 0.17, 0), (0.02, 0.13, 0.24, 0.14, 0.13, 0.07, 0),
               (0, 0.6, 0, 0.11, 0.16, 0.08, 0), (0, 0.815, 0.01, 0.05, 0.065, 0.055, 0), (0, 0.71, 0.01, 0.14, 0.05, 0.07, 0),
               (-0.08, 0.14, 0.27, 0.03, 0.12, 0.04, 0.1), (0.1, 0.14, 0.27, 0.03, 0.12, 0.04, -0.1),
               (0.16, 0.55, 0.06, 0.035, 0.15, 0.04, 0.4), (-0.17, 0.63, 0.03, 0.035, 0.17, 0.04, -0.3),
               (0.28, 0.34, 0.1, 0.13, 0.17, 0.04, 0.05)],
    "standing": [(0, 0.3, 0, 0.12, 0.31, 0.085, 0), (0, 0.06, 0.02, 0.16, 0.07, 0.11, 0), (0.01, 0.62, 0, 0.1, 0.15, 0.07, 0.05),
                 (0.02, 0.835, 0.01, 0.048, 0.062, 0.052, 0), (0.15, 0.63, 0.03, 0.032, 0.17, 0.038, 0.35),
                 (-0.13, 0.6, 0.03, 0.032, 0.16, 0.038, -0.1), (0.01, 0.73, 0.01, 0.13, 0.045, 0.065, 0),
                 (-0.06, 0.3, 0.06, 0.028, 0.27, 0.045, 0.06), (0.05, 0.28, 0.065, 0.028, 0.25, 0.045, -0.05), (0.0, 0.5, 0.06, 0.09, 0.04, 0.05, 0.25)],
    "kneeling": [(0, 0.12, 0.05, 0.2, 0.12, 0.13, 0), (0.03, 0.4, 0, 0.1, 0.16, 0.075, 0.25), (0.1, 0.6, 0.01, 0.047, 0.06, 0.05, 0),
                 (-0.05, 0.16, 0.13, 0.12, 0.05, 0.05, 0.3),
                 (0.13, 0.43, 0.06, 0.035, 0.15, 0.04, 0.9), (-0.02, 0.5, 0.04, 0.035, 0.14, 0.04, -0.3)],
    "reclining": [(0, 0.14, 0, 0.3, 0.12, 0.12, 0.12), (0.33, 0.27, 0.01, 0.05, 0.065, 0.055, 0), (-0.1, 0.07, 0.1, 0.32, 0.04, 0.05, 0.05), (-0.33, 0.08, 0.02, 0.28, 0.07, 0.09, -0.05),
                  (0.25, 0.09, 0.06, 0.04, 0.12, 0.04, 1.3), (0.1, 0.31, 0.06, 0.035, 0.14, 0.04, -0.9)],
}
POSE_TOP = {"seated": 0.88, "standing": 0.91, "kneeling": 0.67, "reclining": 0.36}


def pediment_group(e, uc, half, y0, rise, o):
    """The sculpture group of the main pediments, modelled (about 3,800 triangles): a seated
    figure with a shield at the centre, standing, kneeling and reclining figures toward the corners,
    each sized to the rake above it and turned toward the centre."""
    plan = [(0.0, "seated")] + [(sgn * f, p) for f, p in ((0.18, "standing"), (0.36, "standing"), (0.53, "kneeling"),
                                                          (0.71, "reclining"), (0.87, "reclining")) for sgn in (-1, 1)]
    for f, pose in plan:
        u = uc + f * half
        avail = rise * (1 - abs(f) - (0.06 if pose == "reclining" else 0.02)) - 0.3
        h = max(0.8, avail / POSE_TOP[pose])
        mirror = -1.0 if f > 0 else 1.0   # +x of a pose points toward the centre
        M = local_frame(e, u, y0 + 0.02, o)
        for (x, y, z, rx, ry, rz, roll) in POSES[pose]:
            blob(M, (mirror * x * h, y * h, 0.05 + z * h + rz * h * 0.55), (rx * h, ry * h, rz * h), TRIM, roll=mirror * roll)


def cartouche(e, uc, yc, rx, ry, o):
    """A carved oval cartouche in real relief (about 500 triangles): a convex shield in a moulded rim,
    side scrolls, a leaf crown and a hanging garland of leaf bunches."""
    M = local_frame(e, uc, yc, o)
    blob(M, (0.0, 0.0, 0.0), (rx, ry, 0.26), TRIM, seg=10, rings=4)
    n, m, tr = 16, 4, 0.11
    G = np.zeros((n + 1, m + 1, 3))
    for i in range(n + 1):
        a = 2 * math.pi * i / n
        px, py = (rx + tr) * math.cos(a), (ry + tr) * math.sin(a)
        dx, dy = math.cos(a), math.sin(a)
        for j in range(m + 1):
            b = math.pi * j / m
            G[i, j] = (px + dx * tr * math.cos(b), py + dy * tr * math.cos(b), 0.02 + 0.16 * math.sin(b))
    with kit.xf(M):
        kit.grid(G, TRIM, smooth=True, closed_u=True)
    for sgn in (-1, 1):
        blob(M, (sgn * (rx + 0.22), 0.35 * ry, 0.05), (0.13, 0.32 * ry, 0.13), TRIM, roll=sgn * 0.25, seg=6, rings=3)
    blob(M, (0.0, ry + 0.24, 0.04), (0.32, 0.16, 0.12), TRIM, seg=6, rings=3)
    k = 6
    for i in range(k):
        t = i / (k - 1)
        x = -(rx + 0.25) + 2 * (rx + 0.25) * t
        yy = -0.35 * ry - (0.45 + 0.1 * rx) * math.sin(t * math.pi)
        blob(M, (x, yy, 0.06), (0.15, 0.12, 0.11), TRIM, roll=0.6 * (t - 0.5), seg=6, rings=3)


def flank(e):
    """The short faces between the pavilion and the wings (3 m piers), and the plan returns."""
    L = e["L"]
    ebox(e, 0, L, Y_PL, 0.9, 0.0, 0.3, TRIM, faces=("front", "top"))
    wall(e, 0, L, 0.9, Y_B, 0.0, RUST)
    ebox(e, -0.05, L + 0.05, Y_B, Y_B + 0.6, -0.4, 0.25, TRIM, faces=("front", "top", "bottom"))
    wall(e, 0, L, Y_SC, Y_PC1, -0.2, WALL)
    if L > 2:
        pilaster(e, L / 2 - 0.6, L / 2 + 0.6, Y_SC, Y_PC1, -0.2, 0.3)
    entablature(e, 0, L, Y_PC1, Y_PEN, 0.05, depth_back=1.2, proud=0.7, rep=3.8)
    ebox(e, 0, L, Y_PEN, Y_PEN + 0.5, -0.3, 0.1, TRIM, faces=("front", "top"))


def plain(e, top=Y_AT + 0.35):
    """A plan return: rusticated base, ashlar above, the string course, entablature and cap."""
    L = e["L"]
    if L < 0.05:
        return
    wall(e, 0, L, Y_PL, Y_B, 0.0, RUST)
    ebox(e, 0, L, Y_B, Y_B + 0.6, -0.4, 0.25, TRIM, faces=("front", "top", "bottom"))
    wall(e, 0, L, Y_B + 0.6, top, 0.0, WALL)


def build_facades():
    # long fronts: front (Polk, -z) runs +x -> -x; back (Van Ness, +z) runs -x -> +x
    for s in (-1, 1):   # s = -1 front, +1 back
        zc, zw = s * ZC, s * ZW
        pz = -ZPF if s < 0 else ZPB
        fz = -ZFF if s < 0 else ZFB
        seq = [((XE, zc), (XC, zc), "corner"), ((XC, zw), (XF, zw), "wing"), ((XF, fz), (XP, fz), "flank"),
               ((XP, pz), (-XP, pz), "pavilion"), ((-XP, fz), (-XF, fz), "flank"), ((-XF, zw), (-XC, zw), "wing"),
               ((-XC, zc), (-XE, zc), "corner")]
        for (p0, p1, kind) in seq:
            if s > 0:
                p0, p1 = (p1[0], p1[1]), (p0[0], p0[1])
            e = E(p0, p1)
            if kind == "corner":
                corner_pavilion(e)
            elif kind == "wing":
                wing(e, 9)
            elif kind == "flank":
                flank(e)
            else:
                pavilion(e, loggia=1.4 if s < 0 else 4.0)
        # plan returns (corner pavilion to wing, wing to flank, flank to pavilion)
        for x0, za, zb in ((XC, zc, zw), (XF, zw, fz), (XP, fz, pz)):
            for sx in (-1, 1):
                a, b = (sx * x0, za), (sx * x0, zb)
                e = E(a, b)
                mid = np.array([sx * x0, (za + zb) / 2])
                # outward must point away from the pavilion axis (sign of x)
                if e["n"][0] * sx < 0:
                    e = E(b, a)
                if x0 == XP:
                    plain(e, top=Y_PEN)
                elif x0 == XF:
                    plain(e, top=Y_PEN)
                else:
                    plain(e)
    # McAllister (x < 0) and Grove (x > 0) ends
    for sx in (-1, 1):
        x, xi = sx * XE, sx * XE_IN
        seq = [((x, -ZC), (x, -ZE), "cend"), ((xi, -ZE), (xi, ZE), "end"), ((x, ZE), (x, ZC), "cend")]
        for p0, p1, kind in seq:
            e = E(p0, p1)
            if e["n"][0] * sx < 0:
                e = E(p1, p0)
            if kind == "cend":
                corner_pavilion(e, ped=False)
            else:
                wing(e, 10)
        for z in (-ZE, ZE):
            e = E((x, z), (xi, z))
            if e["n"][1] * z < 0:
                e = E((xi, z), (x, z))
            plain(e)


# ------------------------------------------------------------------ roofs, rotunda block

def rect_flat(x0, z0, x1, z1, y, mat):
    kit.poly([(x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1)], mat, face=(0, 1, 0))


def hip(x0, z0, x1, z1, y0, y1, inset, mat):
    """A hip band from the rectangle's edge (y0) up to an inset rectangle (y1)."""
    o = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
    i = [(x0 + inset, z0 + inset), (x1 - inset, z0 + inset), (x1 - inset, z1 - inset), (x0 + inset, z1 - inset)]
    for k in range(4):
        a, b, c, d = o[k], o[(k + 1) % 4], i[(k + 1) % 4], i[k]
        kit.poly([(a[0], y0, a[1]), (b[0], y0, b[1]), (c[0], y1, c[1]), (d[0], y1, d[1])], mat, face=(0, 1, 0))


def build_roofs():
    rx, rz = XE_IN - 0.6, ZW - 0.6
    inset = 5.2
    hip(-rx, -rz, rx, rz, Y_ROOF, Y_RIDGE, inset, COPPER)
    # attic backs (inner face of the attic below the copper edge)
    ix, iz = rx - inset, rz - inset
    # flat roof between the copper, the light courts and the rotunda block
    cx0, cx1, cz = 24.0, 47.0, 26.0
    for z0, z1 in ((-iz, -cz), (cz, iz)):
        rect_flat(-ix, z0, ix, z1, Y_RIDGE, MEMB)
    for x0, x1 in ((-ix, -cx1), (-cx0, -BLOCK), (BLOCK, cx0), (cx1, ix)):
        rect_flat(x0, -cz, x1, cz, Y_RIDGE, MEMB)
    # the two light courts: glazed hip roofs with copper curbs
    for sx in (-1, 1):
        a, b = sorted((sx * cx0, sx * cx1))
        kit.box(a, Y_RIDGE, -cz, b, Y_RIDGE + 0.6, cz, COPPER)
        y0 = Y_RIDGE + 0.6
        w = (b - a) / 2
        ridge = y0 + 3.2
        xm = (a + b) / 2
        kit.poly([(a, y0, -cz), (a, y0, cz), (xm, ridge, cz - w), (xm, ridge, -cz + w)], SKY, face=(-1, 1, 0))
        kit.poly([(b, y0, cz), (b, y0, -cz), (xm, ridge, -cz + w), (xm, ridge, cz - w)], SKY, face=(1, 1, 0))
        kit.poly([(a, y0, -cz), (xm, ridge, -cz + w), (b, y0, -cz)], SKY, face=(0, 1, -1))
        kit.poly([(b, y0, cz), (xm, ridge, cz - w), (a, y0, cz)], SKY, face=(0, 1, 1))
        kit.tube((xm, ridge + 0.05, -cz + w), (xm, ridge + 0.05, cz - w), 0.12, 0.12, 6, COPPER)
    # gable roofs over the pavilions, from the pediments back to the rotunda block
    for s, z0 in ((-1, ZPF - 1.4), (1, ZPB - 4.0)):
        za, zb = s * (z0 - 0.3), s * BLOCK
        lo, hi = Y_PEN, Y_PED - 0.25
        for sx in (-1, 1):
            kit.poly([(sx * (XP + 0.3), lo, za), (0, hi, za), (0, hi, zb), (sx * (XP + 0.3), lo, zb)], COPPER, face=(sx, 1, 0))
        for sx in (-1, 1):
            kit.poly([(sx * XF, Y_PEN + 0.5, s * (ZW - 0.6)), (sx * XF, Y_PEN + 0.5, za), (sx * XP, Y_PEN + 0.5, za), (sx * XP, Y_PEN + 0.5, s * (ZW - 0.6))], MEMB, face=(0, 1, 0))
    # inner faces of the attic and balustrade (seen from the air): plain wall just inside the outline
    for e in (E((rx, -rz), (-rx, -rz)), E((-rx, rz), (rx, rz)), E((-rx, -rz), (-rx, rz)), E((rx, rz), (rx, -rz))):
        pass


def build_block():
    """The rotunda's square base above the roof: ashlar with arched windows, a cornice and balustrade."""
    b = BLOCK
    corners = [(b, -b), (-b, -b), (-b, b), (b, b)]
    for k in range(4):
        e = E(corners[k], corners[(k + 1) % 4])
        L = e["L"]
        cs = [L / 2 - 9, L / 2, L / 2 + 9]
        holes = [(c - 1.6, c + 1.6, 26.2, 29.2 + 1.6) for c in cs]
        wall(e, 0, L, Y_ROOF, Y_BLOCK - 1.0, 0.0, DRUM, holes)
        for c in cs:
            arch_window(e, c, 3.2, 26.2, 29.2, 0.0, 0.5, kind="arch", wallmat=DRUM)
            ebox(e, c - 1.9, c + 1.9, 25.9, 26.2, 0.0, 0.25, TRIM)
        # the block's corners: paired pilasters on a plinth, and a band at the springing
        for u0 in (0.0, L - 2.6):
            ebox(e, u0, u0 + 2.6, Y_ROOF, Y_BLOCK - 1.0, 0.0, 0.35, DRUM, faces=("front", "start", "end"))
            for du in (0.2, 1.45):
                pilaster(e, u0 + du, u0 + du + 0.95, Y_ROOF + 0.6, Y_BLOCK - 1.0, 0.35, 0.22)
        for c0, c1 in ((2.6, cs[0] - 1.9), (cs[0] + 1.9, cs[1] - 1.9), (cs[1] + 1.9, cs[2] - 1.9), (cs[2] + 1.9, L - 2.6)):
            ebox(e, c0, c1, 29.0, 29.35, 0.0, 0.14, TRIM)
            ebox(e, c0 + 0.4, c1 - 0.4, 30.0, 32.4, -0.12, 0.0, TRIM, faces=("front",))
        ebox(e, -0.2, L + 0.2, Y_ROOF, Y_ROOF + 0.6, 0.0, 0.45, TRIM, faces=("front", "top", "start", "end"))
        ebox(e, -0.4, L + 0.4, Y_BLOCK - 1.0, Y_BLOCK, -0.2, 0.65, TRIM)
        fquad(e, -0.3, L + 0.3, Y_BLOCK - 0.9, Y_BLOCK - 0.55, 0.66, CARVE, cell=CELLS["dentils"], rep=2.0)
        balustrade_run(e, 0.4, L - 0.4, Y_BLOCK, 0.35, h=0.9)
    rect_flat(-b, -b, b, b, Y_BLOCK, MEMB)


# ------------------------------------------------------------------ drum, dome, lantern

def polar(r, a):
    """Model (x, z) at radius r and angle a (radians, 0 = +x, pi/2 = -z, the front)."""
    return (r * math.cos(a), -r * math.sin(a))


def build_drum():
    # round podium and its balcony
    kit.cylinder(0, 0, R_POD - 0.2, Y_BLOCK, Y_POD - 0.7, 48, DRUM)
    kit.lathe([(R_POD - 0.2, Y_POD - 0.7), (R_POD + 0.25, Y_POD - 0.45), (R_POD + 0.25, Y_POD), (R_DRUM - 0.5, Y_POD)], 48, TRIM)
    n = 48
    for k in range(n):
        a0, a1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
        p0, p1 = polar(R_POD, a0), polar(R_POD, a1)
        u0 = R_POD * a0
        u1 = R_POD * a1
        kit.poly([(p0[0], Y_POD, p0[1]), (p1[0], Y_POD, p1[1]), (p1[0], Y_POD + 0.95, p1[1]), (p0[0], Y_POD + 0.95, p0[1])], BAL,
                 uv=[(-u0 / 3.0, 1.0), (-u1 / 3.0, 1.0), (-u1 / 3.0, 0.0), (-u0 / 3.0, 0.0)])
    kit.lathe([(R_POD - 0.12, Y_POD + 0.95), (R_POD + 0.12, Y_POD + 0.95), (R_POD + 0.12, Y_POD + 1.07), (R_POD - 0.12, Y_POD + 1.07)], 48, TRIM)
    # drum wall: 16 facets, 12 with pedimented windows, 4 behind the buttress piers
    seg = 16
    step = 2 * math.pi / seg
    rf = R_DRUM / math.cos(step / 2)
    for k in range(seg):
        ac = math.pi / 2 + k * step
        p0, p1 = polar(rf, ac - step / 2), polar(rf, ac + step / 2)   # left to right seen from outside
        e = E(p0, p1)
        L = e["L"]
        diag = k % 4 == 2
        if diag:
            wall(e, 0, L, Y_POD, Y_DC1, 0.0, DRUM)
            continue
        wy0, wy1 = Y_POD + 2.0, Y_DC1 - 2.6
        holes = [(L / 2 - 1.05, L / 2 + 1.05, wy0, wy1)]
        wall(e, 0, L, Y_POD, Y_DC1, 0.0, DRUM, holes)
        window(e, L / 2, 2.1, wy0, wy1, 0.0, 0.6, "sash", lit=True if k % 4 == 1 else None, hood="pediment" if k % 2 == 0 else "cornice")
        ebox(e, L / 2 - 1.3, L / 2 + 1.3, wy0 - 1.0, wy0 - 0.15, 0.0, 0.18, TRIM)
        ebox(e, L / 2 - 1.5, L / 2 + 1.5, Y_DC1 - 1.1, Y_DC1 - 0.9, 0.0, 0.05, TRIM, faces=("front",))
    # sixteen columns at the facet corners
    for k in range(seg):
        a = math.pi / 2 + k * step + step / 2
        cx, cz = polar(R_COL, a)
        column(E((0, 0), (1, 0)), cx, cz, Y_DC0, Y_DC1, 0.6, seg=12, flutes=16)
    # buttress piers on the diagonals, with paired pilasters and finials
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        ux, uz = math.cos(a), -math.sin(a)
        tx, tz = -uz, ux
        r0, r1, hw = R_DRUM - 0.4, R_POD + 1.4, 2.3
        pts = [(ux * r0 + tx * hw, uz * r0 + tz * hw), (ux * r1 + tx * hw, uz * r1 + tz * hw), (ux * r1 - tx * hw, uz * r1 - tz * hw), (ux * r0 - tx * hw, uz * r0 - tz * hw)]
        kit.prism(pts, Y_BLOCK, Y_DEN, DRUM, top=TRIM)
        face = E(pts[1], pts[2]) if E(pts[1], pts[2])["n"][0] * ux + E(pts[1], pts[2])["n"][1] * uz > 0 else E(pts[2], pts[1])
        for u0 in (0.3, 1.45, face["L"] - 2.35, face["L"] - 1.2):
            pilaster(face, u0, u0 + 0.85, Y_POD, Y_DC1, 0.0, 0.28)
        ebox(face, 0.9, face["L"] - 0.9, Y_POD + 2.3, Y_DC1 - 3.0, -0.25, 0.0, TRIM, faces=("front",))
        cartouche(face, face["L"] / 2, (Y_POD + Y_DC1) / 2 - 0.2, 0.8, 1.45, -0.25)
        # stepped cap and the finial group
        kit.prism([(px * 0.98 + ux * 0.25, pz * 0.98 + uz * 0.25) for px, pz in pts], Y_DEN, Y_DEN + 0.8, TRIM, top=TRIM)
        fx, fz = ux * (r0 + r1) / 2, uz * (r0 + r1) / 2
        kit.box(fx - 1.1, Y_DEN + 0.8, fz - 1.1, fx + 1.1, Y_DEN + 2.2, fz + 1.1, TRIM)
        kit.lathe([(0.0, Y_DEN + 2.2), (0.9, Y_DEN + 2.25), (1.0, Y_DEN + 2.7), (0.55, Y_DEN + 3.2), (0.8, Y_DEN + 3.9),
                   (0.95, Y_DEN + 4.6), (0.5, Y_DEN + 5.3), (0.2, Y_DEN + 5.6), (0.0, Y_DEN + 5.7)], 12, TRIM, fx, fz)
    # entablature ring with rinceau frieze, cornice
    rr = R_COL + 0.75
    kit.lathe([(R_DRUM - 0.3, Y_DC1), (rr, Y_DC1), (rr, Y_DC1 + 0.6), (rr + 0.05, Y_DC1 + 0.62)], 64, TRIM)
    ring_frieze(rr + 0.05, Y_DC1 + 0.62, Y_DC1 + 1.35, "rinceau", 64, reps=24)
    kit.lathe([(rr + 0.05, Y_DC1 + 1.35), (rr + 0.55, Y_DC1 + 1.65), (rr + 0.7, Y_DEN), (R_ATT - 0.4, Y_DEN)], 64, TRIM)
    # attic: 16 facets with garland panels, a cap, urns on the column lines
    ra = R_ATT / math.cos(step / 2)
    for k in range(seg):
        ac = math.pi / 2 + k * step
        p0, p1 = polar(ra, ac - step / 2), polar(ra, ac + step / 2)
        e = E(p0, p1)
        wall(e, 0, e["L"], Y_DEN, Y_ATT, 0.0, DRUM)
        fquad(e, 0.55, e["L"] - 0.55, Y_DEN + 0.9, Y_ATT - 0.6, 0.06, CARVE, cell=CELLS["attic_panel"])
    kit.lathe([(R_ATT - 0.1, Y_ATT), (R_ATT + 0.45, Y_ATT + 0.3), (R_ATT + 0.5, Y_DOME0 - 0.15), (R_DOME, Y_DOME0)], 64, TRIM)
    for k in range(seg):
        a = math.pi / 2 + k * step + step / 2
        x, z = polar(R_ATT + 0.1, a)
        kit.box(x - 0.42, Y_DOME0 - 0.15, z - 0.42, x + 0.42, Y_DOME0 + 0.55, z + 0.42, TRIM)
        kit.lathe([(0.0, Y_DOME0 + 0.55), (0.3, Y_DOME0 + 0.6), (0.22, Y_DOME0 + 0.85), (0.42, Y_DOME0 + 1.3), (0.3, Y_DOME0 + 1.75),
                   (0.12, Y_DOME0 + 1.95), (0.16, Y_DOME0 + 2.15), (0.0, Y_DOME0 + 2.3)], 8, TRIM, x, z)


def ring_frieze(r, y0, y1, cell, seg, reps):
    cu0, cv0, cu1, cv1 = CELLS[cell]
    for k in range(seg):
        a0, a1 = 2 * math.pi * k / seg, 2 * math.pi * (k + 1) / seg
        p0, p1 = polar(r, a0), polar(r, a1)
        ua, ub = -reps * k / seg, -reps * (k + 1) / seg
        kit.poly([(p0[0], y0, p0[1]), (p1[0], y0, p1[1]), (p1[0], y1, p1[1]), (p0[0], y1, p0[1])], CARVE,
                 uv=[(ua, cv1), (ub, cv1), (ub, cv0), (ua, cv0)])


def dome_profile(t):
    """t 0 (springing) .. 1 (top ring): (radius, height)."""
    phi = t * math.acos(4.0 / R_DOME)
    return R_DOME * math.cos(phi), Y_DOME0 + (Y_DOME1 - Y_DOME0) * math.sin(phi) / math.sin(math.acos(4.0 / R_DOME))


def build_dome():
    seg, rings, gores = 96, 26, 16
    G = np.zeros((seg + 1, rings + 1, 3))
    UV = np.zeros((seg + 1, rings + 1, 2))
    for j in range(rings + 1):
        r, y = dome_profile(j / rings)
        for i in range(seg + 1):
            a = 2 * math.pi * i / seg
            G[i, j] = (r * math.cos(a), y, -r * math.sin(a))
            UV[i, j] = (-gores * i / seg, 1.0 - j / rings)
    kit.grid(G, DOME, smooth=True, uv=UV, closed_u=True)
    # gilded ribs: raised strips on the gore seams
    for g in range(gores):
        a = 2 * math.pi * g / gores
        ca, sa = math.cos(a), -math.sin(a)
        tx, tz = -sa, ca
        R = np.zeros((4, rings + 1, 3))
        for j in range(rings + 1):
            r, y = dome_profile(j / rings)
            r2, y2 = dome_profile(min(1, (j + 0.5) / rings))
            r1_, y1_ = dome_profile(max(0, (j - 0.5) / rings))
            nr, ny = (y2 - y1_), -(r2 - r1_)
            ln = math.hypot(nr, ny) or 1
            nr, ny = nr / ln, ny / ln
            w = 0.42 * (0.55 + 0.45 * r / R_DOME)
            lift = 0.34
            for s, (dw, dl) in enumerate(((-w, 0.0), (-w * 0.8, lift), (w * 0.8, lift), (w, 0.0))):
                R[s, j] = (r * ca + nr * dl * ca + tx * dw, y + ny * dl, r * sa + nr * dl * sa + tz * dw)
        kit.grid(R, GOLD, smooth=False, uv=np.zeros((4, rings + 1, 2)))
    # gilded bands at the springing and below the top ring
    for (rb, yb, hb) in ((R_DOME + 0.05, Y_DOME0, 0.9),):
        kit.lathe([(rb, yb), (rb + 0.25, yb + 0.15), (rb + 0.22, yb + hb * 0.6), (rb + 0.05, yb + hb)], 96, GOLD)
    # gilded garlands: a festoon of leaf bunches between each pair of ribs under the top ring
    for g in range(gores):
        for i in range(6):
            t = (i + 0.5) / 6
            a = 2 * math.pi * (g + t) / gores
            tt = 0.88 - 0.1 * math.sin(t * math.pi)
            r, y = dome_profile(tt)
            blob(np.eye(4), (r * math.cos(a), y + 0.05, -r * math.sin(a)), (0.32, 0.26, 0.32), GOLD, seg=6, rings=3)
    rt, yt = dome_profile(1.0)
    kit.lathe([(rt + 0.35, yt - 0.25), (rt + 0.45, yt), (rt - 0.2, yt + 0.12)], 48, GOLD)
    # gilded cartouches on each gore, low and high
    for g in range(gores):
        a = 2 * math.pi * (g + 0.5) / gores
        for t, size in ((0.2, 2.9), (0.58, 2.1)):
            r, y = dome_profile(t)
            r2, y2 = dome_profile(t + 0.02)
            slope = math.atan2(y2 - y, r - r2)
            rr = r + 0.16
            c = np.array([rr * math.cos(a), y, -rr * math.sin(a)])
            tvec = np.array([-math.sin(a), 0.0, -math.cos(a)])
            up = np.array([-math.cos(a) * math.cos(slope), math.sin(slope), math.sin(a) * math.cos(slope)])
            up = up / np.linalg.norm(up)
            hw, hh = size * 0.42, size * 0.5
            pts = [c - tvec * hw - up * hh, c + tvec * hw - up * hh, c + tvec * hw + up * hh, c - tvec * hw + up * hh]
            kit.poly([tuple(p) for p in pts], GCART, uv=[(0, 1), (1, 1), (1, 0), (0, 0)], face=(math.cos(a), 0.3, -math.sin(a)))


def build_lantern():
    y0 = Y_DOME1
    # platform and the iron ring railing
    kit.lathe([(4.3, y0 - 0.1), (4.6, y0 + 0.2), (4.5, y0 + 0.45), (0.0, y0 + 0.45)], 32, TRIM)
    n = 32
    for k in range(n):
        a0, a1 = 2 * math.pi * k / n, 2 * math.pi * (k + 1) / n
        p0, p1 = polar(4.35, a0), polar(4.35, a1)
        u0, u1 = 4.35 * a0, 4.35 * a1
        kit.poly([(p0[0], y0 + 0.45, p0[1]), (p1[0], y0 + 0.45, p1[1]), (p1[0], y0 + 1.35, p1[1]), (p0[0], y0 + 1.35, p0[1])], GBAL,
                 uv=[(-u0 / 3.0, 1.0), (-u1 / 3.0, 1.0), (-u1 / 3.0, 0.0), (-u0 / 3.0, 0.0)])
    # stage 1: core with arched openings (dark), eight pairs of gilded columns
    ya, yb = y0 + 0.45 * LS, y0 + 6.2 * LS
    kit.cylinder(0, 0, 2.55, ya, yb, 24, DRUM)
    for k in range(8):
        a = math.pi / 2 + k * math.pi / 4
        p0, p1 = polar(2.62, a - 0.24), polar(2.62, a + 0.24)
        e = E(p0, p1)
        kit.poly([P3(e, 0.1, ya + 0.6, 0.0), P3(e, e["L"] - 0.1, ya + 0.6, 0.0), P3(e, e["L"] - 0.1, yb - 1.4, 0.0), P3(e, e["L"] / 2, yb - 0.75, 0.0),
                  P3(e, 0.1, yb - 1.4, 0.0)], GLASS, uv=[(0.5 + 0.005, 0.99), (0.75 - 0.005, 0.99), (0.75 - 0.005, 0.55), (0.625, 0.5), (0.5 + 0.005, 0.55)])
        for da in (-0.36, -0.52):
            for sgn in (-1, 1):
                cx, cz = polar(3.25, a + sgn * (0.39 if da == -0.36 else 0.5))
                kit.cylinder(cx, cz, 0.21, ya, yb - 0.55, 8, GOLD)
                kit.box(cx - 0.28, yb - 0.55, cz - 0.28, cx + 0.28, yb - 0.3, cz + 0.28, GOLD)
    kit.lathe([(2.4, yb - 0.3), (3.7, yb - 0.3), (3.75, yb + 0.55), (3.95, yb + 0.75), (3.9, yb + 0.95), (2.4, yb + 0.95)], 32, GOLD)
    # gilded urns on the cornice
    for k in range(8):
        x, z = polar(3.5, math.pi / 2 + k * math.pi / 4 + math.pi / 8)
        kit.lathe([(0.0, yb + 0.95), (0.25, yb + 1.0), (0.18, yb + 1.2), (0.32, yb + 1.55), (0.12, yb + 1.95), (0.0, yb + 2.1)], 8, GOLD, x, z)
    # stage 2: smaller tempietto
    yc, yd = yb + 0.95 * LS, yb + 4.4 * LS
    kit.cylinder(0, 0, 1.55, yc, yd, 16, DRUM)
    for k in range(8):
        x, z = polar(2.05, math.pi / 2 + k * math.pi / 4)
        kit.cylinder(x, z, 0.13, yc, yd - 0.4, 8, GOLD)
        a = math.pi / 2 + k * math.pi / 4
        p0, p1 = polar(1.6, a - 0.3), polar(1.6, a + 0.3)
        e = E(p0, p1)
        fquad(e, 0.12, e["L"] - 0.12, yc + 0.4, yd - 0.9, 0.0, GLASS, cell=window_uv("arch", True))
    kit.lathe([(1.4, yd - 0.4), (2.35, yd - 0.4), (2.4, yd + 0.2), (1.4, yd + 0.2)], 24, GOLD)
    # cupola with gilded ribs, the spire, ball and finial
    prof = [(2.1, yd + 0.2), (2.0, yd + 0.8 * LS), (1.6, yd + 1.6 * LS), (0.95, yd + 2.2 * LS), (0.6, yd + 2.45 * LS)]
    kit.lathe(prof, 24, GOLD)
    for k in range(8):
        a = 2 * math.pi * k / 8
        pts = [(r * math.cos(a), y + 0.04, -r * math.sin(a)) for r, y in prof]
        for (p, q) in zip(pts, pts[1:]):
            kit.tube(p, q, 0.12, 0.12, 4, GOLD)
    ys = yd + 2.45 * LS
    kit.lathe([(0.75, ys), (0.8, ys + 0.6), (0.55, ys + 0.8)], 16, GOLD)
    kit.lathe([(0.55, ys + 0.8), (0.34, ys + 3.5), (0.16, Y_TOP - 1.6), (0.05, Y_TOP - 1.2)], 16, DOME)
    for yy in (ys + 1.6, ys + 3.0):
        kit.cylinder(0, 0, 0.52 - (yy - ys) * 0.07, yy, yy + 0.25, 12, GOLD)
    kit.ellipsoid((0, Y_TOP - 0.95, 0), (0.32, 0.32, 0.32), 12, 6, GOLD)
    kit.lathe([(0.1, Y_TOP - 0.65), (0.14, Y_TOP - 0.45), (0.05, Y_TOP - 0.2), (0.0, Y_TOP)], 8, GOLD)


# ------------------------------------------------------------------ steps, lamps, flags, plaza

def build_entrances():
    for s, zp in ((-1, ZPF), (1, ZPB)):
        # forecourt apron and steps down to the sidewalk
        g = ground(0, s * (zp + 4.5))
        n = 5
        drop = max(0.5, -g)
        rise = drop / n
        tread = 0.48
        for k in range(n):
            z0, z1 = s * (zp + k * tread), s * (zp + (k + 1) * tread)
            y = -rise * (k + 1)
            a, b = sorted((z0, z1))
            kit.box(-13.6 + 0.1 * k, Y_PL, a, 13.6 - 0.1 * k, y + rise, b, STEP)
        za, zb = sorted((s * (zp + n * tread), s * (zp + n * tread + 2.0)))
        kit.box(-16.0, Y_PL, za, 16.0, -drop, zb, STEP)
        # cheek walls with lamp standards
        for sx in (-1, 1):
            a, b = sorted((s * zp, s * (zp + n * tread + 0.2)))
            kit.box(sx * 13.6 - 0.45, Y_PL, a, sx * 13.6 + 0.45, 0.5, b, TRIM)
            lamp_standard(sx * 13.6, 0.5, s * (zp + n * tread - 0.3), tall=5.2)
            lamp_standard(sx * 6.0, -drop, s * (zp + n * tread + 1.4), tall=4.6)


def lamp_standard(x, y, z, tall=5.0):
    """Ornate cast-iron lamp standard: a fluted post on a moulded base, a crown of five globes."""
    kit.lathe([(0.42, y), (0.42, y + 0.35), (0.3, y + 0.45), (0.26, y + 1.1), (0.34, y + 1.25), (0.18, y + 1.45),
               (0.13, y + tall - 0.8), (0.18, y + tall - 0.55), (0.1, y + tall - 0.35), (0.0, y + tall - 0.3)], 10, IRON, x, z)
    yt = y + tall
    kit.ellipsoid((x, yt + 0.3, z), (0.26, 0.34, 0.26), 10, 6, LAMP)
    kit.lathe([(0.0, yt + 0.62), (0.12, yt + 0.62), (0.05, yt + 0.9), (0.0, yt + 0.95)], 6, IRON, x, z)
    for k in range(4):
        a = k * math.pi / 2 + math.pi / 4
        ax, az = x + 0.62 * math.cos(a), z + 0.62 * math.sin(a)
        kit.tube((x, yt - 0.5, z), (ax, yt - 0.42, az), 0.04, 0.04, 4, IRON)
        kit.ellipsoid((ax, yt - 0.15, az), (0.2, 0.26, 0.2), 8, 5, LAMP)
        kit.cylinder(ax, az, 0.07, yt - 0.48, yt - 0.38, 6, IRON)


def flag(x, y, z, mat, w=2.6, h=1.4, phase=0.0, toward=(1.0, 0.0)):
    """A cloth flag hanging from a pole top at (x, y, z), flying toward (dx, dz)."""
    dx, dz = toward
    n = 6
    G = np.zeros((n + 1, 2, 3))
    UV = np.zeros((n + 1, 2, 2))
    for i in range(n + 1):
        t = i / n
        wave = 0.18 * math.sin(t * 5.0 + phase) * t
        px, pz = x + dx * w * t - dz * wave, z + dz * w * t + dx * wave
        droop = 0.25 * t * t
        G[i, 0] = (px, y - h - droop, pz)
        G[i, 1] = (px, y - droop * 0.4, pz)
        UV[i, 0] = (t, 1.0)
        UV[i, 1] = (t, 0.0)
    kit.grid(G, mat, smooth=True, uv=UV)


def flagpole(x, z, h, mat, phase, toward):
    g = ground(x, z)
    kit.cylinder(x, z, 0.09, g - 0.2, g + h, 8, POLE, r1=0.05)
    kit.ellipsoid((x, g + h + 0.1, z), (0.12, 0.12, 0.12), 6, 4, GOLD)
    flag(x, g + h - 0.2, z, mat, phase=phase, toward=toward)


def build_flags():
    # on the dome podium: the US flag at the front, California and the US at the sides
    for a, mat in ((math.pi / 2, FLAG_US), (math.pi / 2 + 0.75, FLAG_CA), (math.pi / 2 - 0.75, FLAG_CA)):
        x, z = polar(R_POD - 0.6, a)
        kit.cylinder(x, z, 0.07, Y_POD, Y_POD + 7.5, 8, POLE, r1=0.04)
        kit.ellipsoid((x, Y_POD + 7.6, z), (0.1, 0.1, 0.1), 6, 4, GOLD)
        flag(x, Y_POD + 7.3, z, mat, w=2.4, h=1.3, phase=a, toward=(0.94, -0.34))
    # along Polk Street, in front of the wings
    k = 0
    for sx in (-1, 1):
        for x in (19.5, 27.0, 34.5, 42.0):
            flagpole(sx * x, -62.5, 12.0, FLAG_US if k % 2 == 0 else FLAG_CA, k * 1.3, (0.94, -0.34))
            k += 1


# Civic Center Plaza (model frame: Polk Street centre z -72, Larkin z -219, McAllister x -100, Grove
# x +100): a paved promenade on the axis, the two groves of pollarded London planes on gravel either
# side of it, lawn panels with paths beyond. The trees themselves are drawn by
# waterfront/city-hall/plaza.js (instanced) from the positions in the root extras.
GROVE_X = [26.0, 32.0, 38.0, 44.0]
GROVE_Z = [-87.0 - 6.6 * k for k in range(18)]
PLAZA_Z0, PLAZA_Z1 = -83.0, -208.0


def drape(x0, z0, x1, z1, mat, cell=4.0, lift=0.1):
    """A rectangle of plaza ground following the terrain, lift metres over it."""
    nx = max(1, int(math.ceil((x1 - x0) / cell)))
    nz = max(1, int(math.ceil((z1 - z0) / cell)))
    G = np.zeros((nx + 1, nz + 1, 3))
    for i in range(nx + 1):
        for j in range(nz + 1):
            x = x0 + (x1 - x0) * i / nx
            z = z0 + (z1 - z0) * j / nz
            G[i, j] = (x, ground(x, z) + lift, z)
    tu, tv = kit.tile.get(mat, (1.0, 1.0))
    UV = np.stack([G[..., 0] / tu, -G[..., 2] / tv], -1)
    kit.grid(G, mat, smooth=True, uv=UV, flip=True)


def build_plaza():
    zc = (PLAZA_Z0 + PLAZA_Z1) / 2
    drape(-21.0, PLAZA_Z1, 21.0, PLAZA_Z0, PAVE)                       # the promenade on the axis
    for sx in (-1, 1):
        a, b = sorted((sx * 21.0, sx * 48.5))
        drape(a, PLAZA_Z1 + 2.0, b, PLAZA_Z0 - 1.0, GRAVEL, lift=0.11)  # the groves' gravel
        a, b = sorted((sx * 48.5, sx * 90.0))
        drape(a, PLAZA_Z1, b, PLAZA_Z0, PAVE, lift=0.09)               # paths round the lawns
        for z0, z1 in ((PLAZA_Z1 + 6.0, zc - 2.5), (zc + 2.5, PLAZA_Z0 - 6.0)):
            a, b = sorted((sx * 52.0, sx * 85.0))
            drape(a, z0, b, z1, GRASS, lift=0.12)                      # two lawn panels a side
    # the promenade's granite light pillars, each with a white globe (the rows on the plaza axis)
    for sx in (-1, 1):
        for k in range(13):
            x, z = sx * 19.5, -90.0 - 9.0 * k
            g = ground(x, z) + 0.1
            kit.box(x - 0.32, g - 0.2, z - 0.32, x + 0.32, g + 3.4, z + 0.32, STEP)
            kit.box(x - 0.4, g + 3.4, z - 0.4, x + 0.4, g + 3.6, z + 0.4, STEP)
            kit.ellipsoid((x, g + 3.95, z), (0.36, 0.36, 0.36), 10, 6, LAMP)
    rng = np.random.default_rng(7)
    trees = []
    for sx in (-1, 1):
        for x in GROVE_X:
            for z in GROVE_Z:
                px, pz = sx * x + 0.25 * rng.standard_normal(), z + 0.25 * rng.standard_normal()
                trees.append([round(px, 2), round(ground(px, pz), 2), round(pz, 2)])
    # ground heights for the plaza walkers: every 8 m over x -96..96, z -216..-56
    grid = {"x0": -96.0, "z0": -216.0, "step": 8.0, "nx": 25, "nz": 21,
            "y": [round(ground(-96.0 + 8.0 * i, -216.0 + 8.0 * j), 2) for j in range(21) for i in range(25)]}
    return trees, grid


# ------------------------------------------------------------------ shading (baked AO in vertex colours)

def envelope_depth(x, z):
    """How far a point lies inside the outer envelope of the facades (metres, 0 at the face)."""
    ax, az = np.abs(x), np.abs(z)
    zface = np.where(ax < XP, np.where(z < 0, ZPF, ZPB), np.where(ax < XF, np.where(z < 0, ZFF, ZFB), np.where(ax > XC, ZC, ZW)))
    xface = np.where(az > ZE, XE, XE_IN)
    return np.minimum(zface - az, xface - ax)


def shade(P, N, mat):
    """Baked shade in the vertex colour (waterfront/city-hall also multiplies the night floodlight by
    it): deep inside the loggias and behind the drum colonnade, soffits, the feet of columns, the
    tympanum behind the sculpture, the slight soiling of the stone."""
    name = kit.w.gltf["materials"][mat]["name"]
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    k = np.ones(len(P))
    if name.startswith("city_hall_plaza"):
        return np.stack([k, k, k], 1)
    if name.startswith("city_hall_plane") or name.startswith("city_hall_flag") or name == "light_bridge_lamp.101":
        return np.stack([k, k, k], 1)
    r = np.hypot(x, z)
    on_building = (np.abs(x) < XE + 1.5) & (np.abs(z) < ZPB + 1.5)
    d = envelope_depth(x, z)
    facing_out = (np.abs(N[:, 1]) < 0.5)
    recess = on_building & facing_out & (d > 0.6) & (y < Y_PEN) & (r > 30)
    k = k * np.where(recess, 0.70 - 0.16 * K.smooth(1.0, 4.0, d), 1.0)
    # soffits and the undersides of every cornice
    k = k * np.where(N[:, 1] < -0.5, 0.55, 1.0)
    # top faces catch the sky
    k = k * np.where(N[:, 1] > 0.7, 1.06, 1.0)
    k = k * (0.84 + 0.16 * K.smooth(-0.5, 2.5, y))
    # the drum wall in the shade of its colonnade, the podium under its balcony
    drum = (r < R_DRUM + 0.35) & (y > Y_POD) & (y < Y_DC1) & facing_out
    k = k * np.where(drum, 0.46, 1.0)
    k = k * np.where((r < R_POD) & (y > Y_BLOCK) & (y < Y_POD - 0.6) & facing_out, 0.8, 1.0)
    # column feet (the lowest ring of each shaft and its base) and the loggia behind the free columns
    for yb in (Y_SC, Y_PC0, Y_DC0):
        k = k * (1 - 0.2 * (np.abs(y - yb) < 0.7) * facing_out * K.smooth(0.7, 0.0, np.abs(y - yb)))
    if name == "light_tower_flood.111":
        k = k * 0.86
    streak = K.value_noise3(np.stack([x * 1.1, y * 0.08, z * 1.1], 1), 1.0, 3)
    k = k * (0.95 + 0.07 * streak)
    if name == "light_tower_flood.106":
        k = 0.88 + 0.12 * K.smooth(Y_DOME0, Y_DOME1, y)
    if name.startswith("light_tower_flood.10") and name in ("light_tower_flood.107", "light_tower_flood.109", "light_tower_flood.110"):
        k = np.clip(k, 0.75, 1.0)
    return np.stack([k, k * 0.99, k * 0.97], 1)


kit.shade = shade

MASKED = ("light_tower_flood.108", "light_tower_flood.109", "light_tower_flood.110")


def night_alpha(P, N, mat):
    """The floodlight falloff of the stone that has no night map of its own (columns, cornices, sills,
    surrounds): 1 at the foot of each order, falling toward its cornice; the attic dimmer. It rides in
    the vertex colour's alpha; waterfront/city-hall multiplies the emissive by it (opaque materials
    ignore vertex alpha otherwise; the masked ones keep 1)."""
    name = kit.w.gltf["materials"][mat]["name"]
    a = np.ones(len(P))
    if not name.startswith("light_tower_flood") or name in MASKED or name in ("light_tower_flood.101", "light_tower_flood.102"):
        return a
    x, y, z = P[:, 0], P[:, 1], P[:, 2]
    r = np.hypot(x, z)
    out = r > BLOCK + 2.0
    wing = 0.42 + 0.58 * np.exp(-np.clip(y - Y_SC, 0, None) / 4.5)
    a = np.where(out & (y < Y_SC), 0.62, a)
    a = np.where(out & (y >= Y_SC) & (y < Y_PEN + 0.6), wing, a)
    a = np.where(out & (y >= Y_EN) & (np.abs(z) < ZW + 0.4) & (np.abs(x) > XF), 0.36, a)
    return a


def write_alpha(k, filename, root_name, extras, budget):
    """Kit.write with the night falloff in the vertex colour's alpha."""
    w = k.w
    children = []
    tris = 0
    for mat in k.order:
        b = k.batches[mat]
        if not b.count:
            continue
        P = np.concatenate(b.pos)
        N = np.concatenate(b.nrm)
        UV = np.concatenate(b.uv).astype(np.float32)
        I = np.concatenate(b.idx).astype(np.uint32)
        tris += len(I)
        col = np.clip(k.shade(P, N, mat), 0, 1)
        al = np.clip(night_alpha(P, N, mat), 0, 1)
        rgba = np.concatenate([col, al[:, None]], 1)
        attrs = {"TEXCOORD_0": (UV, K.FLOAT, False), "COLOR_0": ((rgba * 255 + 0.5).astype(np.uint8), K.UBYTE, True)}
        if "normalTexture" in w.gltf["materials"][mat]:
            attrs["TANGENT"] = (K.tangents(P.astype(np.float32), N.astype(np.float32), UV, I), K.FLOAT, False)
        name = w.gltf["materials"][mat]["name"]
        mesh = w.mesh(name, P.astype(np.float32), N.astype(np.float32), I, mat, extra_attributes=attrs)
        children.append(w.node(name, mesh=mesh))
    if budget is not None and tris > budget:
        raise SystemExit(f"{filename}: {tris} triangles exceeds budget {budget}")
    w.node(root_name, children=children, extras=extras, root=True)
    path = os.path.join(K.MODELS, filename)
    w.write(path)
    print(f"[city-hall] wrote {os.path.relpath(path, K.REPO)}: {tris} triangles, {len(children)} materials, {os.path.getsize(path) // 1024} KiB")

print("[city-hall] building geometry")
counts = {}


def stage(name, fn, *a):
    t0 = kit.triangles()
    out = fn(*a)
    counts[name] = kit.triangles() - t0
    return out


stage("facades", build_facades)
stage("roofs", build_roofs)
stage("rotunda block", build_block)
stage("drum", build_drum)
stage("dome", build_dome)
stage("lantern", build_lantern)
stage("entrances", build_entrances)
stage("flags", build_flags)
TREES, PLAZA_GRID = stage("plaza ground", build_plaza)
print("[city-hall] triangles by part:", counts)

lat, lon = K.to_latlon(OX, OZ)
write_alpha(kit, "city-hall.glb", "city_hall", budget=150_000,
          extras={"heading": HEADING, "lat": round(lat, 9), "lon": round(lon, 9), "record": RECORD, "far": "models/city-hall_far.glb",
                  "farFromM": 900, "farToM": 850, "flood": FLOOD_ROLES, "groundAtOrigin": round(G0, 3),
                  "heights": {"attic": Y_BAL, "pediment": Y_PED, "dome": Y_DOME1, "top": Y_TOP},
                  "plaza": {"trees": TREES, "ground": PLAZA_GRID, "promenade": [-21.0, 21.0], "z": [PLAZA_Z1, PLAZA_Z0],
                            "lawns": [52.0, 85.0], "groves": [21.0, 48.5]}})

# ------------------------------------------------------------------ far tier (< 3,000 triangles)

kit2 = K.Kit()


def far_elevation(W=1024, H=256):
    """One wing bay repeated (u: 3.8 m per repeat across 4 bays), v: ground (bottom) .. 24 m (top)."""
    hgt_m = 24.0
    v, u = np.mgrid[0:H, 0:W]
    xm = (u + 0.5) / W * 4 * 3.8
    ym = (1 - (v + 0.5) / H) * hgt_m
    c, _ = granite_field(H, W, 61, base=(198, 188, 170), contrast=0.5)
    e = np.zeros((H, W))
    lx = np.mod(xm, 3.8) - 1.9
    win = np.zeros((H, W), bool)
    win |= (np.abs(lx) < 0.78) & (ym > 1.4) & (ym < 4.7)
    win |= (np.abs(lx) < 0.7) & (ym > 5.7) & (ym < 7.3)
    win |= (np.abs(lx) < 0.8) & (ym > 10.0) & (ym < 14.4)
    win |= (np.abs(lx) < 0.7) & (ym > 15.5) & (ym < 16.9)
    win |= (np.abs(lx) < 0.55) & (ym > 20.5) & (ym < 22.1)
    col = (np.abs(np.abs(lx) - 1.9) < 0.5) & (ym > Y_SC) & (ym < Y_C1)
    shade_ = np.ones((H, W))
    shade_ = np.where((ym < Y_B) & (np.mod(ym, 0.6) < 0.06), 0.7, shade_)
    shade_ = np.where((ym > Y_SC) & (ym < Y_C1) & ~col, 0.86, shade_)
    shade_ = np.where(col, 1.06 - 0.2 * (np.abs(np.abs(lx) - 1.9) / 0.5) ** 2, shade_)
    shade_ = np.where((ym > Y_C1 + 1.4) & (ym < Y_EN), 0.78, shade_)
    c = c * shade_[..., None]
    lit = (np.floor(xm / 3.8).astype(int) * 7 + np.floor(ym / 3).astype(int) * 3) % 5 < 2
    glass = np.where(lit[..., None], K.lin((150, 120, 80)), K.lin((44, 52, 60)))
    c = np.where(win[..., None], glass, c)
    emi = np.where(win[..., None], np.where(lit[..., None], np.array([1.0, 0.8, 0.55]), 0.02), c * 0.75)
    return K.srgb8(c), K.srgb8(emi)


fa, fe = far_elevation()
FT = tex(kit2, fa, "far elevation")
FE = tex(kit2, fe, "far elevation flood")
FAR_WALL = kit2.material("light_tower_flood.201", base=FT, emissive=(0.8, 0.7, 0.56), emissive_tex=FE, rough=0.85, tile=(15.2, 24.0))
fd, _ = dome_panel(128, 256)
FDT = tex(kit2, fd, "far dome")
FAR_DOME = kit2.material("light_tower_flood.202", base=FDT, emissive=(0.5, 0.43, 0.33), emissive_tex=FDT, rough=0.55)
FAR_STONE = kit2.material("light_tower_flood.203", color=(212, 207, 197), emissive=(0.46, 0.4, 0.3), rough=0.85)
FAR_GOLD = kit2.material("light_tower_flood.204", color=(226, 182, 92), emissive=(0.55, 0.47, 0.36), rough=0.4, metal=0.5)
FAR_COPPER = kit2.material("city_hall_far_copper", color=(74, 86, 102), rough=0.7)
FAR_ROOF = kit2.material("city_hall_far_roof", color=(90, 104, 116), rough=0.6)
FAR_TREES = kit2.material("city_hall_far_groves", color=(86, 112, 50), rough=0.95)


def far_prism(pts, y0, y1, wall_mat, top_mat):
    pts = [tuple(p) for p in pts]
    ccw = K.polygon_area([(x, -z) for x, z in pts]) > 0
    if not ccw:
        pts = pts[::-1]
    n = len(pts)
    for i in range(n):
        (x0, z0), (x1, z1) = pts[i], pts[(i + 1) % n]
        L = math.hypot(x1 - x0, z1 - z0)
        if L < 1e-6:
            continue
        kit2.poly([(x0, y0, z0), (x1, y0, z1), (x1, y1, z1), (x0, y1, z0)], wall_mat,
                  uv=[(0, 1 - y0 / 24.0), (L / 15.2, 1 - y0 / 24.0), (L / 15.2, 1 - y1 / 24.0), (0, 1 - y1 / 24.0)])
    if top_mat is not None:
        kit2.poly([(x, y1, z) for x, z in pts], top_mat, flip=True)


OUT = [(-XE, -ZC), (-XC, -ZC), (-XC, -ZW), (-XF, -ZW), (-XF, -ZFF), (-XP, -ZFF), (-XP, -ZPF), (XP, -ZPF), (XP, -ZFF), (XF, -ZFF), (XF, -ZW),
       (XC, -ZW), (XC, -ZC), (XE, -ZC), (XE, -ZE), (XE_IN, -ZE), (XE_IN, ZE), (XE, ZE), (XE, ZC), (XC, ZC), (XC, ZW), (XF, ZW), (XF, ZFB),
       (XP, ZFB), (XP, ZPB), (-XP, ZPB), (-XP, ZFB), (-XF, ZFB), (-XF, ZW), (-XC, ZW), (-XC, ZC), (-XE, ZC), (-XE, ZE), (-XE_IN, ZE),
       (-XE_IN, -ZE), (-XE, -ZE)]
far_prism(OUT, Y_PL, Y_BAL, FAR_WALL, None)
kit2.poly([(x, Y_ROOF, z) for x, z in [(-XE_IN, -ZW), (XE_IN, -ZW), (XE_IN, ZW), (-XE_IN, ZW)]], FAR_COPPER, face=(0, 1, 0))
kit2.poly([(x, Y_ROOF + 0.05, z) for x, z in [(-XE, -ZC), (-XC, -ZC), (-XC, -ZW), (-XE, -ZW)]], FAR_COPPER, face=(0, 1, 0))
for sx in (-1, 1):
    for sz in (-1, 1):
        a, b = sorted((sx * XC, sx * XE))
        c_, d_ = sorted((sz * ZW, sz * ZC))
        kit2.poly([(a, Y_BAL, c_), (b, Y_BAL, c_), (b, Y_BAL, d_), (a, Y_BAL, d_)], FAR_COPPER, face=(0, 1, 0))
    a, b = sorted((sx * 24.0, sx * 47.0))
    kit2.poly([(a, Y_RIDGE + 0.1, -26), (b, Y_RIDGE + 0.1, -26), (b, Y_RIDGE + 0.1, 26), (a, Y_RIDGE + 0.1, 26)], FAR_ROOF, face=(0, 1, 0))
for s, zp in ((-1, ZPF), (1, ZPB)):
    za, zb = s * zp, s * BLOCK
    for sx in (-1, 1):
        kit2.poly([(sx * XP, Y_BAL, za), (0, Y_PED, za), (0, Y_PED, zb), (sx * XP, Y_BAL, zb)], FAR_COPPER, face=(sx, 1, 0))
    kit2.poly([(-XP, Y_BAL, za), (XP, Y_BAL, za), (0, Y_PED, za)], FAR_STONE, face=(0, 0, s))
kit2.box(-BLOCK, Y_ROOF, -BLOCK, BLOCK, Y_BLOCK, BLOCK, FAR_STONE)
kit2.cylinder(0, 0, R_POD, Y_BLOCK, Y_POD + 1.0, 16, FAR_STONE)
kit2.cylinder(0, 0, R_COL + 0.4, Y_POD + 1.0, Y_DEN, 16, FAR_STONE)
kit2.cylinder(0, 0, R_ATT + 0.3, Y_DEN, Y_DOME0, 16, FAR_STONE)
for k in range(4):
    a = math.pi / 4 + k * math.pi / 2
    x, z = polar(R_POD, a)
    kit2.box(x - 2.2, Y_BLOCK, z - 2.2, x + 2.2, Y_DEN + 2.0, z + 2.2, FAR_STONE)
G = np.zeros((17, 6, 3))
UV = np.zeros((17, 6, 2))
for j in range(6):
    r, y = dome_profile(j / 5)
    for i in range(17):
        a = 2 * math.pi * i / 16
        G[i, j] = (r * math.cos(a), y, -r * math.sin(a))
        UV[i, j] = (-i, 1 - j / 5)
kit2.grid(G, FAR_DOME, smooth=True, uv=UV, closed_u=True)
kit2.cylinder(0, 0, 3.6, Y_DOME1, Y_DOME1 + 6.5, 8, FAR_GOLD)
kit2.cylinder(0, 0, 2.0, Y_DOME1 + 6.5, Y_DOME1 + 10.5, 8, FAR_STONE, r1=1.0)
kit2.cylinder(0, 0, 0.6, Y_DOME1 + 10.5, Y_TOP, 6, FAR_GOLD, r1=0.05)
for sx in (-1, 1):
    a, b = sx * (GROVE_X[0] - 2.6), sx * (GROVE_X[-1] + 2.6)
    a, b = sorted((a, b))
    z0, z1 = GROVE_Z[-1] - 3.0, GROVE_Z[0] + 3.0
    g = ground(sx * 36.0, -120.0)
    y0, y1 = g + 2.6, g + 5.8
    kit2.poly([(a, y1, z0), (b, y1, z0), (b, y1, z1), (a, y1, z1)], FAR_TREES, face=(0, 1, 0))
    for (p, q, f) in (((a, z0), (b, z0), (0, 0, -1)), ((b, z0), (b, z1), (1, 0, 0)), ((b, z1), (a, z1), (0, 0, 1)), ((a, z1), (a, z0), (-1, 0, 0))):
        kit2.poly([(p[0], y0, p[1]), (q[0], y0, q[1]), (q[0], y1, q[1]), (p[0], y1, p[1])], FAR_TREES, face=f)


def shade_far(P, N, mat):
    k = np.where(N[:, 1] < -0.5, 0.7, 1.0) * (0.9 + 0.1 * np.clip(P[:, 1] / 30.0, 0, 1))
    return np.stack([k, k, k], 1)


kit2.shade = shade_far
kit2.write("city-hall_far.glb", "city_hall_far", budget=3_000, extras={"near": "models/city-hall.glb",
                                                                      "flood": {"light_tower_flood.201": "wall", "light_tower_flood.202": "dome",
                                                                                "light_tower_flood.203": "drum", "light_tower_flood.204": "gold"}})
shutil.rmtree(TMP, ignore_errors=True)
# weld the shared vertices, quantise and meshopt-pack both files (the kit writes every polygon apart)
NODE = shutil.which("node")
if NODE:
    for f in ("city-hall.glb", "city-hall_far.glb"):
        subprocess.run([NODE, os.path.join(K.REPO, "assets", "blender", "tools", "weld-meshopt.mjs"), os.path.join(K.MODELS, f)], check=True, cwd=K.REPO)
else:
    print("[city-hall] WARNING: node not on the PATH; the GLBs are written unwelded and uncompressed")
print(f"[city-hall] placement lat {lat:.9f} lon {lon:.9f} heading {HEADING} ground {G0:.3f}")
