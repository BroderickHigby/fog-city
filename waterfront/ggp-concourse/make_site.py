"""Draw the Music Concourse ground patch: waterfront/golden-gate-park/concourse.webp.

Run in headless Blender (it reads and writes WebP), then the PNG is encoded with cwebp:
    blender -b --factory-startup -noaudio --python-exit-code 1 --python waterfront/ggp-concourse/make_site.py

Source: the park's own NAIP crop (waterfront/golden-gate-park/park3.webp, 1 m per pixel, USDA
public domain; see that folder's SOURCES.md), resampled to 2.5 px per metre over
x -6790..-6250, z 2550..2990. Inside the sunken bowl the aerial is reclassified into lawn,
decomposed granite and paving and redrawn with crisp edges: the central walk on the Concourse
axis, the ring round the central lawn circle, the three fountain plazas, the cross walks, the
perimeter walk and the gravel floor under the plane-tree grid and the bandshell benches. The
holes the aerial leaves for buildings become paving where the new museum models stand; road
holes stay transparent so the game's roads show. Tree crowns photographed from above are
removed from the bowl floor (the 3D pollards stand there now).
"""
import math
import os
import subprocess
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
import json  # noqa: E402

with open(os.path.join(HERE, "layout.json")) as f:
    _L = json.load(f)
AXIS_DEG, CENTRE, FOUNTAINS, BOWL, CROSS_U = _L["AXIS_DEG"], _L["CENTRE"], _L["FOUNTAINS"], _L["BOWL"], _L["CROSS_U"]

X0, Z0, X1, Z1 = -6790.0, 2550.0, -6250.0, 2990.0
PPM = 2.5
W, H = int((X1 - X0) * PPM), int((Z1 - Z0) * PPM)


def load(path):
    img = bpy.data.images.load(path)
    w, h = img.size
    a = np.empty(w * h * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(h, w, 4)[::-1]  # row 0 = north


naip = load(os.path.join(REPO, "waterfront/golden-gate-park/park3.webp"))  # x -7260.., z 2300.., 1 m/px
zz, xx = np.mgrid[0:H, 0:W]
wx = X0 + (xx + 0.5) / PPM
wz = Z0 + (zz + 0.5) / PPM


def sample(img, x, z, ox=-7260.0, oz=2300.0, ppm=1.0):
    fx = (x - ox) * ppm - 0.5
    fz = (z - oz) * ppm - 0.5
    ix = np.clip(np.floor(fx).astype(int), 0, img.shape[1] - 2)
    iz = np.clip(np.floor(fz).astype(int), 0, img.shape[0] - 2)
    tx = np.clip(fx - ix, 0, 1)[..., None]
    tz = np.clip(fz - iz, 0, 1)[..., None]
    a = img[iz, ix] * (1 - tx) + img[iz, ix + 1] * tx
    b = img[iz + 1, ix] * (1 - tx) + img[iz + 1, ix + 1] * tx
    return a * (1 - tz) + b * tz


src = sample(naip, wx, wz)
rgb, alpha = src[..., :3].copy(), src[..., 3].copy()

# Concourse frame: u along the axis toward the north-east, v across toward the south-east
ang = math.radians(AXIS_DEG)
ax, az = math.sin(ang), -math.cos(ang)
px, pz = math.cos(ang), math.sin(ang)
dx, dz = wx - CENTRE[0], wz - CENTRE[1]
U = dx * ax + dz * az
V = dx * px + dz * pz


def blur(img, s):
    h, w = img.shape[:2]
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.fftfreq(w)[None, :]
    g = np.exp(-2 * (math.pi * s) ** 2 * (fx * fx + fy * fy))
    if img.ndim == 2:
        return np.real(np.fft.ifft2(np.fft.fft2(img) * g))
    return np.stack([np.real(np.fft.ifft2(np.fft.fft2(img[..., k]) * g)) for k in range(img.shape[2])], -1)


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


# classify the aerial (values are sRGB 0..1)
r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
lum = (r + g + b) / 3
green = g - np.maximum(r, b)
tan = (r - b) * (1 - smooth(0.02, 0.06, green))
crown = (lum < 0.32) & (green > 0.0)
w_lawn = np.where(crown, 0, smooth(0.0, 0.05, green))
w_dg = np.where(crown, 0, smooth(0.04, 0.11, tan))
w_pave = np.where(crown, 0, (1 - w_lawn) * (1 - w_dg))
known = np.where(crown, 0.0, 1.0)
k = blur(known, 4 * PPM) + 1e-4
lawn_s = blur(w_lawn, 4 * PPM) / k
dg_s = blur(w_dg, 4 * PPM) / k
inside = (np.abs(V) < BOWL["half_width"]) & (U > BOWL["u0"]) & (U < BOWL["u1"])

rng = np.random.default_rng(7)
fine = blur(rng.standard_normal((H, W)), 0.8)
mid = blur(rng.standard_normal((H, W)), 6)
LAWN = np.array([0.38, 0.50, 0.25])
DG = np.array([0.74, 0.66, 0.51])
PAVE = np.array([0.62, 0.60, 0.57])
BED = np.array([0.30, 0.27, 0.20])


def paint(mask, color, var=0.05):
    m = np.clip(mask, 0, 1)[..., None]
    c = color[None, None, :] * (1 + var * fine[..., None] + 0.6 * var * mid[..., None])
    return m, c


# bowl floor: lawn or gravel panels from the aerial, then the walks drawn on top
# the gravel floor of the plane-tree grid fills the south-west half; lawn panels the north-east
cls_dg = smooth(0.35, 0.65, blur((U < 0.0).astype(float), 0.8 * PPM))
bench = (U > BOWL["bench_u"][0]) & (U < BOWL["bench_u"][1]) & (np.abs(V) < BOWL["bench_v"])
cls_dg = np.maximum(cls_dg, bench.astype(float))
floor = LAWN[None, None] * (1 - cls_dg[..., None]) + DG[None, None] * cls_dg[..., None]
floor = floor * (1 + 0.07 * fine[..., None] + 0.05 * mid[..., None])
# keep some of the aerial's lawn mottling (wear, shade) on the lawns
floor = np.where((cls_dg < 0.5)[..., None], floor * 0.75 + rgb * 0.25 * (1 - crown[..., None]) + LAWN * 0.25 * crown[..., None], floor)
out = np.where(inside[..., None], floor, rgb)

walk = np.zeros((H, W))
walk = np.maximum(walk, (np.abs(V) < 4.2) & (U > BOWL["u0"]) & (U < BOWL["u1"]))
for uc in CROSS_U:
    walk = np.maximum(walk, (np.abs(U - uc) < 2.4) & (np.abs(V) < BOWL["half_width"]))
walk = np.maximum(walk, inside & (np.abs(np.abs(V) - (BOWL["half_width"] - 3.0)) < 2.2))
for fu, kind, r_plaza, r_basin in FOUNTAINS:
    d = np.hypot(U - fu, V)
    walk = np.maximum(walk, d < r_plaza)
# central lawn circle with its ring walk
d0 = np.hypot(U, V)
walk = np.maximum(walk, (d0 > 9.0) & (d0 < 15.0))
walk = np.where(d0 < 9.0, 0.0, walk)
edge = blur(walk.astype(float), 0.6)
m, c = paint(edge, PAVE, 0.04)
out = out * (1 - m) + c * m
lawn_circle = blur((d0 < 9.0).astype(float), 0.6)
m, c = paint(lawn_circle, LAWN, 0.06)
out = out * (1 - m) + c * m
# flower beds round the central circle and along the bowl rim (dark soil with colour flecks)
beds = inside & (np.abs(np.abs(V) - (BOWL["half_width"] - 6.6)) < 1.0) & (np.abs(U) > 18)
bed_m = blur(beds.astype(float), 0.6)
fleck = (rng.random((H, W)) < 0.18)[..., None] * np.array([0.55, 0.25, 0.30])
out = out * (1 - bed_m[..., None]) + (BED + fleck) * bed_m[..., None]

# the lawn strip between the de Young's Concourse facade and the drive (palms stand on it)
DY_V = -101.0
lawn_front = (V > DY_V - 1.0) & (V < DY_V + 30.0) & (U > -95) & (U < 70) & ~inside & (alpha > 0.5)
lm = blur(lawn_front.astype(float), 1.2 * PPM)
out = out * (1 - lm[..., None]) + (LAWN * (1 + 0.06 * fine[..., None] + 0.05 * mid[..., None])) * lm[..., None]

# building holes under the new models become paving; road holes stay open
sys.path.insert(0, os.path.join(REPO, "assets/blender/lib"))
import ggp_kit as K  # noqa: E402

polys = []
for tile, ids in (("t-14_5", ("201006.0000063", "201006.0006337")), ("t-13_5", ("201006.0000017",))):
    recs = {r["id"]: r for r in K.tile_records(tile)["buildings"]}
    for i in ids:
        polys.append(recs[i]["footprint"])


def in_poly(x, z, poly):
    c = np.zeros(x.shape, bool)
    n = len(poly)
    for i in range(n):
        x1, z1 = poly[i]
        x2, z2 = poly[(i + 1) % n]
        cond = ((z1 > z) != (z2 > z)) & (x < x1 + (z - z1) * (x2 - x1) / (z2 - z1 + 1e-12))
        c ^= cond
    return c


footprint = np.zeros((H, W), bool)
for poly in polys:
    footprint |= in_poly(wx, wz, poly)
# a 6 m margin round each museum is paved forecourt where the aerial had no ground
near = blur(footprint.astype(float), 6 * PPM) > 0.02
hole = alpha < 0.5
fill = hole & (footprint | near)
out = np.where(fill[..., None], PAVE * (1 + 0.04 * fine[..., None] + 0.04 * mid[..., None]), out)
alpha_out = np.where(hole & ~fill, 0.0, 1.0)
# feather the patch edge into the park image under it
ex = np.minimum(np.minimum(xx, W - 1 - xx), np.minimum(zz, H - 1 - zz)) / PPM
alpha_out = np.where(ex < 1.0, 0.0, alpha_out)

png = os.path.join(HERE, ".concourse-site.png")
img = bpy.data.images.new("concourse", W, H, alpha=True)
pix = np.concatenate([np.clip(out, 0, 1), alpha_out[..., None]], -1)[::-1].astype(np.float32)
img.pixels.foreach_set(pix.ravel())
img.filepath_raw = png
img.file_format = "PNG"
img.save()
dst = os.path.join(REPO, "waterfront/golden-gate-park/concourse.webp")
subprocess.run(["cwebp", "-quiet", "-q", "84", "-alpha_q", "100", "-exact", png, "-o", dst], check=True)
os.remove(png)
print(f"[ggp] wrote {os.path.relpath(dst, REPO)} {W}x{H} ({os.path.getsize(dst)//1024} KiB)")
