"""Build the Fort Mason Great Meadow ground cover. See SOURCES.md.

    python3 make-great-meadow.py <source-dir>

<source-dir> holds the USDA NAIP exports (great-meadow.jpg/.json, great-meadow-cir.jpg/.json) and
the NPS trail query response (nps-trails.json). The script verifies their SHA-256 hashes. It writes
great-meadow.webp, surfaces.json and paths.json beside itself. Needs Python 3 and Pillow only.
Then run `node make-turf.mjs` for the grass road clearance (turf.json).
`--measure` prints the photographed width of each NPS path instead of writing files.

Coordinates: the project frame (src/geo/project.ts). Metres, origin at the Ferry Building clock
tower, +x east, +z south. The NAIP extent is converted with the same equirectangular constants as
../make-surfaces.py. Image pixels map linearly onto that extent.
"""
from hashlib import sha256
from pathlib import Path
import json
import math
import sys
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter, ImageMath

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else None
SOURCE_HASHES = {
    'great-meadow.jpg': 'b12f94f92d2823461a58a17b35b7f0f908ae725b8f55bc7e17374d1628cfd3e1',
    'great-meadow-cir.jpg': '02ac6831e5b6bf5090ec623e14f6c60f3ae6f2a79068cd71bd42827eba49af51',
    'nps-trails.json': '5721fd9262a5eedfae1f1768666277c07297e17927f12746e7417983f591cd86',
}

# The open ground of the Great Meadow, traced on the 1330 x 1370 NAIP export (0.30 m pixels).
# Where it meets a street it runs to the DataSF centreline. The game's own carriageway and
# sidewalk are removed below, so the lawn always starts at the drawn sidewalk.
# Edges, clockwise from Laguna St and Bay St: Laguna St, the Fort Mason entrance plaza and the
# gatehouse, the Fort Mason Center lot, Lower Fort Mason St, the eucalyptus grove, the community
# garden, the headquarters lot and drive, Upper Fort Mason buildings and lot, Bay St.
COVER_PX = [
    (249, 1330), (193, 966), (140, 642), (172, 642), (178, 618), (232, 612), (300, 582),
    (352, 546), (352, 349), (678, 134), (705, 75), (745, 68), (790, 88), (822, 108), (840, 133),
    (862, 165), (885, 203), (905, 243), (925, 282), (945, 300), (980, 296), (1012, 290),
    (1040, 284), (1046, 330), (1048, 380), (1050, 420), (1080, 432), (1113, 436), (1114, 560),
    (1118, 600), (1115, 640), (1112, 690), (1108, 735), (1050, 742), (1000, 745), (975, 752),
    (965, 775), (900, 786), (852, 792), (845, 795), (838, 845), (828, 875), (812, 905),
    (808, 930), (815, 965), (790, 990), (745, 995), (742, 1060), (746, 1138), (746, 1233),
    (728, 1236),
]
# A paved connector from the east loop to the headquarters drive, visible in the photograph but
# not in the NPS trail layer. Pixel polyline and the plaza around the Burton statue (centre, radius).
TRACED_PATHS_PX = [[(1003, 690), (1040, 686), (1080, 680), (1114, 676)]]
STATUE_PLAZA_PX = ((866, 641), 21)
# DataSF Building Footprints (ynuv-fyni) at the meadow edge, as decoded from world.colliders.bin.
BUILDINGS = {
    '201006.0157931': [[-3179.68, -973.5], [-3183.53, -980.28], [-3190.26, -976.5], [-3186.41, -969.73], [-3183.15, -971.39]],
    '201006.0149580': [[-3356.14, -1091.77], [-3368.63, -1088.83], [-3367.16, -1082.65], [-3354.67, -1085.59]],
    '201006.0017582': [[-3142.8, -1023.22], [-3162.02, -1020.22], [-3160.12, -1008.06], [-3140.9, -1011.06]],
    '201006.0028800': [[-3133.84, -991.11], [-3161.43, -986.51], [-3160.42, -980.04], [-3132.71, -984.52]],
}
SIDEWALK_M = 2.35      # waterfront/curbs.mjs CURB_WIDTH, the drawn sidewalk beyond the kerb line
STREET_MARGIN_M = 0.45  # as ../turf.mjs SIDEWALK_CLEAR: the sidewalk bevel and a margin
BUILDING_MARGIN_M = 0.5
# Path widths. NPS gives the Great Meadow paths an 8 ft (2.44 m) average. The photograph measures
# 3.3 m at half maximum (`--measure`), which includes about 0.3 m of image blur. The Bay Trail
# measures 4.3-4.7 m on its open sections (NPS 2468452, 2468472, 2468486). Every NPS trail here,
# paved or "Unpaved Improved" (compacted gravel), is a path: it is cut out of the turf.
PATH_WIDTH_M = {'Great Meadow Paths': 3.0, 'Fort Mason Bay Trail': 4.2, 'traced': 2.6}
DEFAULT_PATH_WIDTH_M = 3.0
# This export is hazier than ../marina.webp (mean 152,148,138 against 118,136,113), and the
# clear-day sun turned it white in the game. Remove a constant haze, then restore contrast, so
# the meadow's brightness sits near the Marina Green crop.
HAZE = (52, 54, 61)
GAIN = 1.25
SATURATION = 1.15
PATH_TONE = (106, 106, 109)  # weathered asphalt, darker than the dry turf around it
REGISTER_SIGMA_M = 14.0  # smoothing radius of the trail-to-photo displacement field
K = 2                    # turf mask supersampling for the rings (0.15 m)


def local(wmx, wmy):
    radius = 6378137
    lon = math.degrees(wmx / radius)
    lat = math.degrees(math.atan(math.sinh(wmy / radius)))
    return ((lon + 122.3937) * 88075.7734, (37.7955 - lat) * 110992.5853)


def lonlat_local(lon, lat):
    return ((lon + 122.3937) * 88075.7734, (37.7955 - lat) * 110992.5853)


def read_sources():
    data = {}
    for name, digest in SOURCE_HASHES.items():
        raw = (SOURCE / name).read_bytes()
        if sha256(raw).hexdigest() != digest:
            raise ValueError(name + ' does not match its pinned SHA-256')
        data[name] = raw
    for name in ('great-meadow', 'great-meadow-cir'):
        meta = json.loads((SOURCE / (name + '.json')).read_text())
        if meta['sha256'] != SOURCE_HASHES[name + '.jpg']:
            raise ValueError(name + '.json does not describe the pinned image')
        data[name + '.meta'] = meta
    return data


class Frame:
    """Pixel <-> local metres for the NAIP export."""
    def __init__(self, extent, size):
        self.left, self.top = local(extent['xmin'], extent['ymax'])
        self.right, self.bottom = local(extent['xmax'], extent['ymin'])
        self.w, self.h = size
        self.mx = (self.right - self.left) / self.w
        self.mz = (self.bottom - self.top) / self.h

    def px(self, x, z, k=1):
        return ((x - self.left) / self.mx * k, (z - self.top) / self.mz * k)

    def world(self, u, v, k=1):
        return (self.left + u / k * self.mx, self.top + v / k * self.mz)


def densify(points, step):
    out = []
    for (ax, az), (bx, bz) in zip(points, points[1:]):
        n = max(1, math.ceil(math.hypot(bx - ax, bz - az) / step))
        out += [(ax + (bx - ax) * i / n, az + (bz - az) * i / n) for i in range(n)]
    out.append(points[-1])
    return out


def path_score(rgb, cir):
    """Bright where the surface is neutral or bluish and not dark in the near infrared."""
    r, _, b = rgb.split()
    nir = cir.split()[0]
    warm = ImageChops.subtract(r, b, 1, 0)
    cool = ImageChops.subtract(b, r, 1, 0)
    neutral = ImageChops.subtract(ImageChops.add(cool, Image.new('L', r.size, 40)), warm, 1, 0)
    lit = nir.point(lambda v: 255 if v >= 120 else max(0, (v - 60) * 4))
    return ImageChops.multiply(neutral.point(lambda v: max(0, min(255, (v - 25) * 12))), lit).filter(ImageFilter.GaussianBlur(1))


def register_trails(lines, score, frame):
    """Move the NPS lines onto the paths in the photograph with one smooth displacement field."""
    S = score.load()

    def at(x, z):
        u, v = frame.px(x, z)
        u -= .5; v -= .5
        i, j = int(math.floor(u)), int(math.floor(v))
        if i < 0 or j < 0 or i + 1 >= frame.w or j + 1 >= frame.h:
            return 0.0
        fu, fv = u - i, v - j
        return (S[i, j] * (1 - fu) * (1 - fv) + S[i + 1, j] * fu * (1 - fv)
                + S[i, j + 1] * (1 - fu) * fv + S[i + 1, j + 1] * fu * fv)

    samples = []
    for line in lines:
        pts = densify(line['points'], 1.0)
        for i, (x, z) in enumerate(pts):
            a, b = pts[max(0, i - 2)], pts[min(len(pts) - 1, i + 2)]
            dx, dz = b[0] - a[0], b[1] - a[1]
            length = math.hypot(dx, dz)
            if length < 1e-6:
                continue
            nx, nz = -dz / length, dx / length
            best = None
            for k in range(-24, 25):
                o = k / 10
                inside = sum(at(x + nx * (o + q / 10), z + nz * (o + q / 10)) for q in range(-10, 11, 2)) / 11
                flank = sum(at(x + nx * (o + s * q / 10), z + nz * (o + s * q / 10))
                            for s in (-1, 1) for q in (18, 22, 26)) / 6
                if best is None or inside - flank > best[0]:
                    best = (inside - flank, o)
            if best[0] > 20:
                samples.append((x, z, nx, nz, best[1]))

    def shift(x, z):
        sxx = szz = sxz = bx = bz = 0.0
        for sx, sz, nx, nz, o in samples:
            d2 = (sx - x) ** 2 + (sz - z) ** 2
            if d2 > 9 * REGISTER_SIGMA_M ** 2:
                continue
            w = math.exp(-d2 / (2 * REGISTER_SIGMA_M ** 2))
            sxx += w * nx * nx; szz += w * nz * nz; sxz += w * nx * nz
            bx += w * o * nx; bz += w * o * nz
        ridge = .6  # with few samples nearby, stay near the surveyed line
        sxx += ridge; szz += ridge
        det = sxx * szz - sxz * sxz
        return ((bx * szz - bz * sxz) / det, (bz * sxx - bx * sxz) / det)

    moved = []
    for line in lines:
        pts = densify(line['points'], 2.0)
        out = []
        for x, z in pts:
            dx, dz = shift(x, z)
            out.append((round(x + dx, 2), round(z + dz, 2)))
        moved.append({**line, 'points': out})
    residual = sorted(abs(o) for *_, o in samples)
    return moved, {'samples': len(samples), 'medianOffsetM': residual[len(residual) // 2] if residual else 0}


def measure_widths(paths, score, frame):
    """Median half-maximum width of each named path on the photograph (for PATH_WIDTH_M)."""
    S = score.load()
    found = {}
    for p in paths:
        pts = densify(p['points'], 1.5)
        for i in range(2, len(pts) - 2):
            (ax, az), (bx, bz) = pts[i - 2], pts[i + 2]
            length = math.hypot(bx - ax, bz - az) or 1
            nx, nz = -(bz - az) / length, (bx - ax) / length
            x, z = pts[i]
            prof = []
            for k in range(-40, 41):
                u, v = frame.px(x + nx * k / 10, z + nz * k / 10)
                prof.append(S[min(frame.w - 1, max(0, int(u))), min(frame.h - 1, max(0, int(v)))])
            peak = max(prof[30:51])
            base = (sum(prof[:6]) + sum(prof[-6:])) / 12
            if peak - base < 40:
                continue
            half = base + (peak - base) / 2
            c = 30 + prof[30:51].index(peak)
            lo = c
            while lo > 0 and prof[lo] >= half: lo -= 1
            hi = c
            while hi < 80 and prof[hi] >= half: hi += 1
            if 0 < lo and hi < 80:
                found.setdefault(p['name'] + ' / ' + p['surface'] + ' / ' + str(p['objectid']), []).append((hi - lo) / 10)
    for name, widths in sorted(found.items()):
        widths.sort()
        print('width', name, 'n', len(widths), 'median %.2f m' % widths[len(widths) // 2],
              'p25 %.2f p75 %.2f' % (widths[len(widths) // 4], widths[3 * len(widths) // 4]))


def draw_line(draw, pts, width, fill):
    draw.line(pts, fill=fill, width=max(1, round(width)), joint='curve')
    r = width / 2
    for x, y in (pts[0], pts[-1]):
        draw.ellipse([x - r, y - r, x + r, y + r], fill=fill)


def street_strips(frame, box):
    roads = json.loads((REPO / 'public/tiles/sf/roads.json').read_text())
    out = []
    for edge in roads['edges']:
        xs = [p[0] for p in edge['points']]; zs = [p[1] for p in edge['points']]
        if max(xs) < box[0] - 20 or min(xs) > box[2] + 20 or max(zs) < box[1] - 20 or min(zs) > box[3] + 20:
            continue
        out.append({'id': edge['id'], 'name': edge.get('name'), 'points': edge['points'],
                    'width': edge['widthM'] + 2 * (SIDEWALK_M + STREET_MARGIN_M)})
    return out


def masks(frame, paths, streets, k):
    """Coverage (photo alpha) and turf at k-times the photo resolution."""
    size = (frame.w * k, frame.h * k)
    cover = Image.new('L', size, 0)
    ImageDraw.Draw(cover).polygon([(x * k, y * k) for x, y in COVER_PX], fill=255)
    d = ImageDraw.Draw(cover)
    for s in streets:
        draw_line(d, [frame.px(x, z, k) for x, z in s['points']], s['width'] / frame.mx * k, 0)
    for ring in BUILDINGS.values():
        pts = [frame.px(x, z, k) for x, z in ring]
        d.polygon(pts, fill=0)
        d.line(pts + [pts[0]], fill=0, width=round(2 * BUILDING_MARGIN_M / frame.mx * k), joint='curve')
    turf = cover.copy()
    t = ImageDraw.Draw(turf)
    for p in paths:
        draw_line(t, [frame.px(x, z, k) for x, z in p['points']], p['width'] / frame.mx * k, 0)
    (cx, cy), r = STATUE_PLAZA_PX
    t.ellipse([(cx - r) * k, (cy - r) * k, (cx + r) * k, (cy + r) * k], fill=0)
    return cover, turf


def trace_rings(mask):
    """Boundary loops of the set pixels along pixel edges. Outer loops run clockwise on screen."""
    w, h = mask.size
    solid = mask.point(lambda v: 255 if v >= 128 else 0)
    m = solid.point(lambda v: v // 255).tobytes()
    inside = lambda x, y: 0 <= x < w and 0 <= y < h and m[y * w + x] == 1
    # Only pixels next to a clear pixel can carry a boundary edge.
    rim = ImageChops.subtract(solid, solid.filter(ImageFilter.MinFilter(3)))
    border = Image.new('L', (w, h), 0)
    ImageDraw.Draw(border).rectangle([0, 0, w - 1, h - 1], outline=255)
    edge = ImageChops.lighter(rim, ImageChops.multiply(border, solid)).tobytes()
    out = {}
    at = edge.find(255)
    while at >= 0:
        y, x = divmod(at, w)
        at = edge.find(255, at + 1)
        if not inside(x, y - 1): out.setdefault((x, y), []).append((x + 1, y))
        if not inside(x + 1, y): out.setdefault((x + 1, y), []).append((x + 1, y + 1))
        if not inside(x, y + 1): out.setdefault((x + 1, y + 1), []).append((x, y + 1))
        if not inside(x - 1, y): out.setdefault((x, y + 1), []).append((x, y))
    loops = []
    while out:
        start = next(iter(out))
        loop = [start]
        prev, cur = None, start
        while True:
            options = out[cur]
            if len(options) == 1:
                nxt = options.pop()
            else:
                # A saddle: turn right, so diagonal neighbours stay separate pieces.
                dx, dy = cur[0] - prev[0], cur[1] - prev[1]
                want = (cur[0] - dy, cur[1] + dx)
                nxt = want if want in options else options[0]
                options.remove(nxt)
            if not options:
                del out[cur]
            prev, cur = cur, nxt
            if cur == start:
                break
            loop.append(cur)
        loops.append(loop)
    return loops


def simplify(points, tolerance):
    """Douglas-Peucker on a closed loop."""
    def dp(pts):
        if len(pts) < 3:
            return pts
        (ax, ay), (bx, by) = pts[0], pts[-1]
        dx, dy = bx - ax, by - ay
        length = math.hypot(dx, dy) or 1e-9
        best, index = -1, 0
        for i in range(1, len(pts) - 1):
            px, py = pts[i]
            dist = abs((px - ax) * dy - (py - ay) * dx) / length
            if dist > best:
                best, index = dist, i
        if best <= tolerance:
            return [pts[0], pts[-1]]
        return dp(pts[:index + 1])[:-1] + dp(pts[index:])
    far = max(range(len(points)), key=lambda i: (points[i][0] - points[0][0]) ** 2 + (points[i][1] - points[0][1]) ** 2)
    a = dp(points[:far + 1])
    b = dp(points[far:] + [points[0]])
    return a[:-1] + b[:-1]


def area(ring):
    return sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(ring, ring[1:] + ring[:1])) / 2


def inside_ring(x, y, ring):
    hit = False
    for (xi, yi), (xj, yj) in zip(ring, ring[-1:] + ring[:-1]):
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            hit = not hit
    return hit


def keyhole(outer, holes):
    """Join holes to their outer ring with zero-width cuts, so a single ring keeps them."""
    ring = outer[:]
    for hole in sorted(holes, key=lambda h: min(p[0] for p in h)):
        hi = min(range(len(hole)), key=lambda i: hole[i][0])
        hx, hy = hole[hi]
        oi = min(range(len(ring)), key=lambda i: (ring[i][0] - hx) ** 2 + (ring[i][1] - hy) ** 2)
        loop = hole[hi:] + hole[:hi] + [hole[hi]]
        ring = ring[:oi + 1] + loop + ring[oi:]
    return ring


def turf_rings(turf, frame, k):
    rings = []
    loops = [simplify(loop, 1.0) for loop in trace_rings(turf)]
    loops = [l for l in loops if len(l) >= 3]
    outers = [l for l in loops if area(l) > 0]
    holes = [l for l in loops if area(l) < 0]
    min_px = 2.0 / (frame.mx * frame.mz) * k * k  # drop slivers under 2 square metres
    kept = []
    for outer in outers:
        if area(outer) < min_px:
            continue
        mine = [h for h in holes if -area(h) >= min_px and inside_ring(h[0][0] + .5, h[0][1] + .5, outer)]
        kept.append((outer, mine))
    for outer, mine in kept:
        ring = keyhole(outer, mine) if mine else outer
        world = [frame.world(u, v, k) for u, v in ring]
        rings.append([[round(x, 2), round(z, 2)] for x, z in world])
    return rings, sum(len(m) for _, m in kept)


def blend_fill(photo, valid):
    """Fill pixels where `valid` is 0 from the surrounding turf: a float pull-push pyramid."""
    weight = valid.convert('F').point(lambda v: v / 255)
    bands = [ImageMath.lambda_eval(lambda a: a['b'] * a['w'], b=b.convert('F'), w=weight) for b in photo.split()]
    levels = [(bands, weight)]
    while min(levels[-1][1].size) > 2:
        size = tuple(max(1, v // 2) for v in levels[-1][1].size)
        levels.append(([b.resize(size, Image.Resampling.BOX) for b in levels[-1][0]],
                       levels[-1][1].resize(size, Image.Resampling.BOX)))
    colour = None
    for premult, w in reversed(levels):
        local_ = [ImageMath.lambda_eval(lambda a: a['p'] / (a['w'] + 1e-6), p=p, w=w) for p in premult]
        if colour is None:
            colour = local_
            continue
        up = [c.resize(w.size, Image.Resampling.BILINEAR) for c in colour]
        # Trust this level where at least a quarter of it is turf; otherwise the coarser estimate.
        trust = ImageMath.lambda_eval(lambda a: a['min'](a['w'] * 4, 1.0), w=w)
        colour = [ImageMath.lambda_eval(lambda a: a['l'] * a['t'] + a['u'] * (1 - a['t']), l=l, u=u, t=trust)
                  for l, u in zip(local_, up)]
    return Image.merge('RGB', [c.convert('L') for c in colour])


def turf_grain(photo, valid, size=96):
    """High-pass grain of the most open patch of turf, mirrored to cover the image."""
    w, h = photo.size
    lum = photo.convert('L')
    high_all = ImageChops.subtract(lum, lum.filter(ImageFilter.GaussianBlur(6)), 1, 128)
    vb = valid.point(lambda v: 1 if v >= 128 else 0)
    best = None
    for y in range(0, h - size, 16):
        for x in range(0, w - size, 16):
            box = (x, y, x + size, y + size)
            if sum(vb.crop(box).histogram()[1:]) < size * size * .995:
                continue
            # The plainest fully open patch: no bench, marker or worn track in the grain.
            hist = high_all.crop(box).histogram()
            spread = sum(n * abs(v - 128) ** 3 for v, n in enumerate(hist))
            if best is None or spread < best[0]:
                best = (spread, x, y)
    _, x, y = best
    high = high_all.crop((x, y, x + size, y + size))
    tile = Image.new('L', (size * 2, size * 2))
    tile.paste(high, (0, 0)); tile.paste(high.transpose(Image.Transpose.FLIP_LEFT_RIGHT), (size, 0))
    tile.paste(high.transpose(Image.Transpose.FLIP_TOP_BOTTOM), (0, size))
    tile.paste(high.transpose(Image.Transpose.ROTATE_180), (size, size))
    grain = Image.new('L', (w, h))
    for ty in range(0, h, size * 2):
        for tx in range(0, w, size * 2):
            grain.paste(tile, (tx, ty))
    return grain, (x, y)


def main():
    data = read_sources()
    meta = data['great-meadow.meta']
    rgb = Image.open(SOURCE / 'great-meadow.jpg').convert('RGB')
    cir = Image.open(SOURCE / 'great-meadow-cir.jpg').convert('RGB')
    frame = Frame(meta['mapResponse']['extent'], rgb.size)
    box = (frame.left, frame.top, frame.right, frame.bottom)

    trails = json.loads(data['nps-trails.json'])
    lines = []
    for f in trails['features']:
        a = f['attributes']
        for part in f['geometry']['paths']:
            pts = [lonlat_local(lon, lat) for lon, lat in part]
            if not any(box[0] < x < box[2] and box[1] < z < box[3] for x, z in pts):
                continue
            name = a.get('name') or 'Fort Mason path'
            lines.append({'source': 'NPS', 'objectid': a['objectid'], 'name': name,
                          'surface': a['trailsurface'], 'width': PATH_WIDTH_M.get(name, DEFAULT_PATH_WIDTH_M),
                          'points': pts})
    score = path_score(rgb, cir)
    paths, registration = register_trails(lines, score, frame)
    if '--measure' in sys.argv:
        measure_widths(paths, score, frame)
        return
    for poly in TRACED_PATHS_PX:
        paths.append({'source': 'NAIP trace', 'objectid': None, 'name': 'Great Meadow connector',
                      'surface': 'Paved', 'width': PATH_WIDTH_M['traced'],
                      'points': [tuple(round(v, 2) for v in frame.world(u, v)) for u, v in poly]})
    streets = street_strips(frame, box)

    cover_k, turf_k = masks(frame, paths, streets, K)
    rings, holes = turf_rings(turf_k, frame, K)

    # Photograph: the same colour lift as the other coastal crops.
    photo = ImageEnhance.Color(rgb).enhance(1.10)
    cover = cover_k.resize(rgb.size, Image.Resampling.BOX)
    stroke4 = Image.new('L', (frame.w * 4, frame.h * 4), 0)
    s4 = ImageDraw.Draw(stroke4)
    for p in paths:
        draw_line(s4, [frame.px(x, z, 4) for x, z in p['points']], p['width'] / frame.mx * 4, 255)
    paved = stroke4.resize(rgb.size, Image.Resampling.BOX)
    # The statue plaza keeps its photographed paving; it is neither turf nor painted asphalt.
    plaza = Image.new('L', rgb.size, 0)
    (cx, cy), r = STATUE_PLAZA_PX
    ImageDraw.Draw(plaza).ellipse([cx - r - 1, cy - r - 1, cx + r + 1, cy + r + 1], fill=255)
    keep = ImageChops.lighter(paved.point(lambda v: 255 if v > 8 else 0), plaza)

    # Trees, their shade, sidewalk concrete, kerbside cars and street asphalt inside the cover are
    # not turf. The game has no trees here, so those pixels take the colour of the nearby lawn.
    r_, g_, b_ = rgb.split()
    nir = cir.split()[0]
    lum = ImageMath.lambda_eval(lambda a: (a['r'] + a['g'] + a['b']) / 3, r=r_, g=g_, b=b_).convert('L')
    dark = lum.point(lambda v: 255 if v < 128 else 0)
    neutral = ImageChops.subtract(b_, r_, 1, 254).point(lambda v: 255 if v >= 252 else 0)  # b - r >= -2
    low_ir = nir.point(lambda v: 255 if v < 125 else 0)
    # A lit crown top can be as bright as turf; its surroundings are not.
    shade = lum.filter(ImageFilter.GaussianBlur(2)).point(lambda v: 255 if v < 130 else 0)
    other = ImageChops.lighter(ImageChops.lighter(ImageChops.lighter(dark, neutral), low_ir), shade)
    other = ImageChops.multiply(other.filter(ImageFilter.MaxFilter(7)), cover.point(lambda v: 255 if v > 0 else 0))
    other = ImageChops.subtract(other, keep)
    valid = ImageChops.multiply(ImageChops.invert(other), cover.point(lambda v: 255 if v >= 250 else 0))
    valid = ImageChops.subtract(valid, keep)
    # Lit specks inside a crown are not lawn: keep only turf that survives an opening.
    valid = valid.filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(5))
    filled = blend_fill(photo, valid)
    grain, swatch = turf_grain(photo, valid)
    filled = Image.merge('RGB', [ImageChops.add(band, grain, 1, -128) for band in filled.split()])
    if '--debug' in sys.argv:
        for name, im in (('other', other), ('valid', valid), ('keep', keep), ('filled', filled)):
            im.save(Path(sys.argv[sys.argv.index('--debug') + 1]) / ('debug-' + name + '.png'))
    soft = other.filter(ImageFilter.GaussianBlur(1.2))
    photo = Image.composite(filled, photo, soft)

    # Haze removal and a small colour lift for the turf.
    photo = Image.merge('RGB', [band.point(lambda v, h=h: max(0, min(255, round((v - h) * GAIN))))
                                for band, h in zip(photo.split(), HAZE)])
    photo = ImageEnhance.Color(photo).enhance(SATURATION)
    # Paths: the photographed asphalt evened toward one tone at the drawn width. Through the haze
    # the asphalt measures about (126, 124, 115), too close to dry turf for the low game camera.
    hist = [0] * 256
    lp = photo.convert('L').load(); pv = paved.load()
    for y in range(frame.h):
        for x in range(frame.w):
            if pv[x, y] == 255:
                hist[lp[x, y]] += 1
    total, run, median = sum(hist), 0, 0
    for v, n in enumerate(hist):
        run += n
        if run * 2 >= total:
            median = v
            break
    detail = ImageEnhance.Contrast(photo).enhance(.35)
    asphalt = Image.blend(Image.new('RGB', rgb.size, PATH_TONE), detail, .2)
    photo = Image.composite(asphalt, photo, paved.point(lambda v: round(v * .85)))

    alpha = cover.filter(ImageFilter.GaussianBlur(.8))
    photo.putalpha(alpha)
    crop = alpha.getbbox()
    tile = photo.crop(crop)
    tile.save(HERE / 'great-meadow.webp', quality=84, method=6, exact=True)

    x0, z0 = frame.world(crop[0], crop[1])
    x1, z1 = frame.world(crop[2], crop[3])
    site = {'id': 'great-meadow', 'bounds': [round(v, 3) for v in (x0, z0, x1, z1)],
            'areas': [{'kind': 'meadow', 'ring': ring} for ring in rings]}
    (HERE / 'surfaces.json').write_text(json.dumps([site], separators=(',', ':')) + '\n')
    record = {
        'note': 'Paved surfaces inside the Great Meadow cover. Turf rings in surfaces.json exclude them.',
        'registration': {**registration, 'sigmaM': REGISTER_SIGMA_M},
        'photographedPathLuma': median,
        'pathTone': PATH_TONE,
        'grainSwatchPx': list(swatch),
        'statuePlaza': {'centre': [round(v, 2) for v in frame.world(*STATUE_PLAZA_PX[0])],
                        'radiusM': round(STATUE_PLAZA_PX[1] * frame.mx, 2)},
        'paths': [{k: v for k, v in p.items() if k != 'points'} | {'points': [list(q) for q in p['points']]} for p in paths],
        'streetsRemoved': sorted(s['id'] for s in streets),
        'buildingsRemoved': sorted(BUILDINGS),
    }
    (HERE / 'paths.json').write_text(json.dumps(record, separators=(',', ':')) + '\n')
    print('rings', len(rings), 'keyholed holes', holes, 'points', sum(len(r) for r in rings),
          'registration', registration, 'tile', tile.size, 'bounds', site['bounds'], 'asphalt', median)


if __name__ == '__main__':
    if SOURCE is None:
        raise SystemExit(__doc__)
    main()
