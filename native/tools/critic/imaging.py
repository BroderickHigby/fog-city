"""Colour spaces, masks and filters for the critic tools (Pillow, no numpy).

Colour-space words used in every output:
  "sRGB-encoded"   8-bit display values / 255, the sRGB transfer curve applied (what the PNG or JPEG holds);
  "display-linear" the same values with the sRGB curve removed (linear-light display RGB, Rec. 709 primaries, D65);
  "Oklab"          Oklab computed from display-linear values;
  "CIELAB"         CIE 1976 L*a*b* (D65) computed from display-linear values.
A display-linear value is not scene radiance: the game's tone curve and a
camera's processing both sit before it.
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import common  # noqa: E402,F401  (puts Pillow on the path under -I)
from PIL import Image, ImageDraw, ImageFilter, ImageOps  # noqa: E402


SRGB = "sRGB-encoded"
LINEAR = "display-linear"
OKLAB = "Oklab (from display-linear)"
CIELAB = "CIELAB D65 (from display-linear)"
LOG_LUM = "log2 display-linear luminance"


def srgb_to_linear(v):
    """One sRGB-encoded value in [0, 1] to display-linear."""
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def linear_to_srgb(v):
    v = 0.0 if v < 0.0 else (1.0 if v > 1.0 else v)
    return v * 12.92 if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055


LUT = [srgb_to_linear(i / 255.0) for i in range(256)]


def luminance(r, g, b):
    """Relative luminance of display-linear Rec. 709 RGB."""
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def _cbrt(x):
    return x ** (1.0 / 3.0) if x >= 0 else -((-x) ** (1.0 / 3.0))


def oklab(r, g, b):
    """Oklab (L, a, b) of display-linear sRGB (Ottosson 2020)."""
    l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
    m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
    s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
    l, m, s = _cbrt(l), _cbrt(m), _cbrt(s)
    return (
        0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    )


def oklch(r, g, b):
    """Oklab lightness, chroma and hue (degrees, 0-360) of display-linear sRGB."""
    L, a, bb = oklab(r, g, b)
    return L, math.hypot(a, bb), math.degrees(math.atan2(bb, a)) % 360.0


_XN, _YN, _ZN = 0.95047, 1.0, 1.08883


def cielab(r, g, b):
    """CIE L*a*b* (D65) of display-linear sRGB."""
    x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / _XN
    y = (0.2126729 * r + 0.7151522 * g + 0.0721750 * b) / _YN
    z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / _ZN

    def f(t):
        return t ** (1.0 / 3.0) if t > 216.0 / 24389.0 else t * (24389.0 / 27.0 / 116.0) + 16.0 / 116.0

    fx, fy, fz = f(x), f(y), f(z)
    return 116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz)


def ciede2000(lab1, lab2):
    """CIEDE2000 colour difference (kL = kC = kH = 1; Sharma, Wu and Dalal 2005)."""
    L1, a1, b1 = lab1
    L2, a2, b2 = lab2
    C1, C2 = math.hypot(a1, b1), math.hypot(a2, b2)
    Cm = (C1 + C2) / 2.0
    G = 0.5 * (1.0 - math.sqrt(Cm ** 7 / (Cm ** 7 + 25.0 ** 7)))
    a1p, a2p = (1.0 + G) * a1, (1.0 + G) * a2
    C1p, C2p = math.hypot(a1p, b1), math.hypot(a2p, b2)
    h1p = math.degrees(math.atan2(b1, a1p)) % 360.0 if C1p else 0.0
    h2p = math.degrees(math.atan2(b2, a2p)) % 360.0 if C2p else 0.0
    dLp, dCp = L2 - L1, C2p - C1p
    if C1p * C2p == 0:
        dhp = 0.0
    elif abs(h2p - h1p) <= 180:
        dhp = h2p - h1p
    elif h2p - h1p > 180:
        dhp = h2p - h1p - 360
    else:
        dhp = h2p - h1p + 360
    dHp = 2.0 * math.sqrt(C1p * C2p) * math.sin(math.radians(dhp / 2.0))
    Lpm, Cpm = (L1 + L2) / 2.0, (C1p + C2p) / 2.0
    if C1p * C2p == 0:
        hpm = h1p + h2p
    elif abs(h1p - h2p) <= 180:
        hpm = (h1p + h2p) / 2.0
    elif h1p + h2p < 360:
        hpm = (h1p + h2p + 360) / 2.0
    else:
        hpm = (h1p + h2p - 360) / 2.0
    T = (1 - 0.17 * math.cos(math.radians(hpm - 30)) + 0.24 * math.cos(math.radians(2 * hpm))
         + 0.32 * math.cos(math.radians(3 * hpm + 6)) - 0.20 * math.cos(math.radians(4 * hpm - 63)))
    dtheta = 30 * math.exp(-(((hpm - 275) / 25) ** 2))
    Rc = 2 * math.sqrt(Cpm ** 7 / (Cpm ** 7 + 25.0 ** 7))
    Sl = 1 + 0.015 * (Lpm - 50) ** 2 / math.sqrt(20 + (Lpm - 50) ** 2)
    Sc = 1 + 0.045 * Cpm
    Sh = 1 + 0.015 * Cpm * T
    Rt = -math.sin(math.radians(2 * dtheta)) * Rc
    return math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh))


# ---------------------------------------------------------------------------
# Frames.


class Frame:
    """An image at a working size: display-linear channels as flat lists, row-major."""

    def __init__(self, w, h, r, g, b, source_size=None, path=None):
        self.w, self.h = w, h
        self.r, self.g, self.b = r, g, b
        self.source_size = source_size or (w, h)
        self.path = path

    @property
    def n(self):
        return self.w * self.h

    def encoded(self):
        """The sRGB-encoded channels (from the display-linear working values)."""
        return ([linear_to_srgb(v) for v in self.r], [linear_to_srgb(v) for v in self.g], [linear_to_srgb(v) for v in self.b])

    def lum(self):
        return [luminance(r, g, b) for r, g, b in zip(self.r, self.g, self.b)]


def open_image(path):
    """An image file as RGB with its EXIF orientation applied (no other metadata kept)."""
    im = Image.open(path)
    im = ImageOps.exif_transpose(im)
    return im.convert("RGB")


def working_size(size, max_edge):
    w, h = size
    if not max_edge or max(w, h) <= max_edge:
        return w, h
    s = max_edge / float(max(w, h))
    return max(1, round(w * s)), max(1, round(h * s))


def frame_from_image(im, max_edge=None, path=None):
    """A Frame: decoded to display-linear first, then reduced with a box filter (so a mean is a mean of light)."""
    size = working_size(im.size, max_edge)
    chans = []
    for c in im.split():
        lin = [LUT[v] for v in c.getdata()]
        f = Image.new("F", im.size)
        f.putdata(lin)
        if size != im.size:
            f = f.resize(size, Image.BOX)
        chans.append(list(f.getdata()))
    return Frame(size[0], size[1], chans[0], chans[1], chans[2], source_size=im.size, path=path)


def load_frame(path, max_edge=None):
    return frame_from_image(open_image(path), max_edge, path)


def frame_to_image(fr):
    """The Frame as an 8-bit sRGB-encoded RGB image."""
    rr, gg, bb = fr.encoded()
    data = bytes(v for px in zip(rr, gg, bb) for v in (int(px[0] * 255 + 0.5), int(px[1] * 255 + 0.5), int(px[2] * 255 + 0.5)))
    return Image.frombytes("RGB", (fr.w, fr.h), data)


# ---------------------------------------------------------------------------
# Masks: flat lists of 0/1 at a Frame's size.


def mask_from_image(path, size, value=None):
    """A mask from a PNG: with `value`, pixels equal to it (a label image; RGB tuples or a grey level); else grey >= 128."""
    im = Image.open(path)
    if value is not None:
        im = im.convert("RGB") if isinstance(value, (list, tuple)) else im.convert("L")
        if im.size != size:
            im = im.resize(size, Image.NEAREST)
        v = tuple(value) if isinstance(value, (list, tuple)) else value
        return [1 if p == v else 0 for p in im.getdata()]
    im = im.convert("L")
    if im.size != size:
        im = im.resize(size, Image.BOX)
    return [1 if p >= 128 else 0 for p in im.getdata()]


def mask_from_polygons(polys, size, units="norm", ref_size=None):
    """A mask from polygons: `units` "norm" (0-1 of width and height) or "px" (pixels of `ref_size`)."""
    w, h = size
    im = Image.new("L", size, 0)
    d = ImageDraw.Draw(im)
    for poly in polys:
        if units == "px":
            rw, rh = ref_size or size
            pts = [(x * w / float(rw), y * h / float(rh)) for x, y in poly]
        else:
            pts = [(x * w, y * h) for x, y in poly]
        if len(pts) >= 3:
            d.polygon(pts, fill=255)
    return [1 if p else 0 for p in im.getdata()]


def mask_to_image(m, size):
    im = Image.new("L", size)
    im.putdata([255 if v else 0 for v in m])
    return im


def mask_and(a, b):
    return [1 if x and y else 0 for x, y in zip(a, b)]


def mask_not(a):
    return [0 if x else 1 for x in a]


def closing(m, size, px):
    """Morphological closing (dilate then erode) with a square of side `px` (odd)."""
    px = max(3, px | 1)
    im = mask_to_image(m, size).filter(ImageFilter.MaxFilter(px)).filter(ImageFilter.MinFilter(px))
    return [1 if p >= 128 else 0 for p in im.getdata()]


def _flood_from_top(cand, w, h):
    """The candidate pixels 4-connected to the top row."""
    out = bytearray(w * h)
    stack = [x for x in range(w) if cand[x]]
    for i in stack:
        out[i] = 1
    while stack:
        i = stack.pop()
        x, y = i % w, i // w
        for j in ((i - 1) if x > 0 else -1, (i + 1) if x < w - 1 else -1, (i - w) if y > 0 else -1, (i + w) if y < h - 1 else -1):
            if j >= 0 and cand[j] and not out[j]:
                out[j] = 1
                stack.append(j)
    return list(out)


def otsu(values, bins=64):
    """Otsu's threshold of a list of numbers (None for fewer than 2 distinct values)."""
    if not values:
        return None
    lo, hi = min(values), max(values)
    if hi - lo < 1e-9:
        return None
    hist = [0] * bins
    for v in values:
        hist[min(bins - 1, int((v - lo) / (hi - lo) * bins))] += 1
    total = len(values)
    sum_all = sum(i * c for i, c in enumerate(hist))
    wb = sb = 0.0
    best, best_t = -1.0, 0
    for i, c in enumerate(hist):
        wb += c
        if wb == 0 or wb == total:
            continue
        sb += i * c
        mb, mf = sb / wb, (sum_all - sb) / (total - wb)
        between = wb * (total - wb) * (mb - mf) ** 2
        if between > best:
            best, best_t = between, i
    return lo + (best_t + 1) * (hi - lo) / bins


AUTO_RULES = {
    "sky": "sRGB-encoded: blue >= red, luminance >= 0.25 x the frame's 99.5th percentile, saturation <= 0.6, 4-connected to the top row",
    "veg": "sRGB-encoded: green > 1.03 x red and green > 1.03 x blue, max channel >= 0.03, not sky",
    "veg_sun/veg_shade": "veg split at Otsu's threshold of log2 display-linear luminance within veg",
}


def auto_masks(fr):
    """Heuristic class masks (sky, veg, veg_sun, veg_shade): a fallback where no annotation exists; rules in AUTO_RULES."""
    rr, gg, bb = fr.encoded()
    lum = fr.lum()
    ref = sorted(lum)[min(len(lum) - 1, int(0.995 * len(lum)))] if lum else 1.0
    cand = []
    for r, g, b, y in zip(rr, gg, bb, lum):
        mx, mn = max(r, g, b), min(r, g, b)
        sat = (mx - mn) / mx if mx > 0 else 0.0
        cand.append(1 if (b >= r and y >= 0.25 * ref and sat <= 0.6) else 0)
    sky = _flood_from_top(cand, fr.w, fr.h)
    veg = []
    for r, g, b, s in zip(rr, gg, bb, sky):
        veg.append(1 if (not s and g > 1.03 * r and g > 1.03 * b and max(r, g, b) >= 0.03) else 0)
    logs = [math.log2(y + 1e-5) for y, v in zip(lum, veg) if v]
    t = otsu(logs)
    if t is None:
        sun, shade = veg[:], [0] * len(veg)
    else:
        sun = [1 if v and math.log2(y + 1e-5) >= t else 0 for y, v in zip(lum, veg)]
        shade = [1 if v and not s else 0 for v, s in zip(veg, sun)]
    return {"sky": sky, "veg": veg, "veg_sun": sun, "veg_shade": shade}


# ---------------------------------------------------------------------------
# Filters in float precision (Pillow's 5 x 5 kernel runs on 32-bit integer images).

_BINOMIAL5 = [1, 4, 6, 4, 1, 4, 16, 24, 16, 4, 6, 24, 36, 24, 6, 4, 16, 24, 16, 4, 1, 4, 6, 4, 1]
INT_SCALE = 4096.0


def _to_int_image(vals, size, scale=INT_SCALE, offset=0.0):
    im = Image.new("I", size)
    im.putdata([int(round((v + offset) * scale)) for v in vals])
    return im


def _from_int_image(im, scale=INT_SCALE, offset=0.0):
    return [p / scale - offset for p in im.getdata()]


def gaussian(vals, size, passes, scale=INT_SCALE, offset=0.0):
    """`passes` passes of the 5-tap binomial kernel (variance 1 px^2 each: sigma = sqrt(passes) px)."""
    if passes <= 0:
        return list(vals)
    im = _to_int_image(vals, size, scale, offset)
    k = ImageFilter.Kernel((5, 5), _BINOMIAL5, scale=256)
    for _ in range(passes):
        im = im.filter(k)
    return _from_int_image(im, scale, offset)


def dog_bands(vals, size, sigmas=(1, 2, 4, 8, 16), offset=20.0):
    """Difference-of-Gaussians bands: [I - G(s0), G(s0) - G(s1), ...]; sigma in working pixels."""
    blurred = [list(vals)]
    done = 0
    cur = list(vals)
    for s in sigmas:
        need = int(round(s * s))
        cur = gaussian(cur, size, need - done, offset=offset)
        done = need
        blurred.append(cur)
    return [[a - b for a, b in zip(blurred[i], blurred[i + 1])] for i in range(len(sigmas))]


# ---------------------------------------------------------------------------
# Distributions.


def percentile(sorted_vals, p):
    """Linear-interpolated percentile (p in 0-100) of a sorted list."""
    if not sorted_vals:
        return None
    k = (len(sorted_vals) - 1) * p / 100.0
    lo = int(math.floor(k))
    hi = min(lo + 1, len(sorted_vals) - 1)
    return sorted_vals[lo] + (sorted_vals[hi] - sorted_vals[lo]) * (k - lo)


def quantiles(vals, n=101):
    s = sorted(vals)
    return [percentile(s, 100.0 * i / (n - 1)) for i in range(n)] if s else []


def emd_1d(qa, qb):
    """1-D earth mover's distance between two distributions given as equal-length quantile lists (the mean |Fa^-1 - Fb^-1|)."""
    if not qa or not qb or len(qa) != len(qb):
        return None
    # trapezoid over the quantile levels
    d = [abs(a - b) for a, b in zip(qa, qb)]
    return sum((d[i] + d[i + 1]) / 2.0 for i in range(len(d) - 1)) / (len(d) - 1)
