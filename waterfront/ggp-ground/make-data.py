# Golden Gate Park ground data (data.json) from an OpenStreetMap extract (ODbL): the park's own
# paths with their surface and width, the areas that keep the aerial (water, sand, play areas,
# parking, flower beds, hard courts), the woodland areas, and the park sidewalks along the drives.
# Offline tool, not run by the game or the tests:
#   python3 make-data.py <OSM json from tools/osm_extract.py> <public/tiles/sf/roads.json> data.json
# Paths that run on a game road (JFK Drive is a car-free promenade in OSM, a race course here)
# and crossings are left out; the game draws those as roads.
import json, sys, math
osm, roads, out = json.load(open(sys.argv[1])), json.load(open(sys.argv[2])), sys.argv[3]
X0, Z0, X1, Z1 = -10320, 2300, -5220, 3500
outline = osm['outline'][0]
def inside(x, z, poly):
    c = False; j = len(poly) - 1
    for i in range(len(poly)):
        xi, zi = poly[i]; xj, zj = poly[j]
        if (zi > z) != (zj > z) and x < (xj - xi) * (z - zi) / (zj - zi) + xi: c = not c
        j = i
    return c
def segd(x, z, a, b):
    dx, dz = b[0] - a[0], b[1] - a[1]; l = dx * dx + dz * dz
    t = max(0, min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) if l > 0 else 0
    return math.hypot(x - a[0] - dx * t, z - a[1] - dz * t)
def lined(x, z, pts): return min(segd(x, z, pts[i - 1], pts[i]) for i in range(1, len(pts)))
# game roads near the park, for the "runs on a road" test
groads = []
for e in roads['edges']:
    if e.get('kind') in ('freeway', 'ramp'): continue
    p = e['points']
    if max(q[0] for q in p) < X0 - 50 or min(q[0] for q in p) > X1 + 50 or max(q[1] for q in p) < Z0 - 50 or min(q[1] for q in p) > Z1 + 50: continue
    groads.append((e.get('widthM', 8) / 2, p))
def road_edge(x, z):
    return min((lined(x, z, p) - h for h, p in groads), default=1e9)
def resample(pts, step):
    out = [pts[0]]
    for i in range(1, len(pts)):
        a, b = pts[i - 1], pts[i]; n = max(1, math.ceil(math.hypot(b[0] - a[0], b[1] - a[1]) / step))
        for k in range(1, n + 1): out.append([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n])
    return out
HARD = {'asphalt', 'concrete', 'paving_stones', 'paved', 'sett', 'concrete:plates', 'bricks', 'wood', 'metal', ''}
SOFT = {'dirt', 'compacted', 'gravel', 'fine_gravel', 'ground', 'woodchips', 'unpaved', 'sand', 'grass', 'earth', 'mud', 'pebblestone'}
def width(p):
    try:
        w = float(p['width'].replace('m', '').strip())
        if 0.8 <= w <= 12: return w
    except Exception: pass
    k, s = p['kind'], p['surface']
    if k == 'pedestrian': return 4.0
    if k == 'service': return 4.2
    if k == 'cycleway': return 3.0
    if k == 'track': return 3.0
    if k == 'bridleway': return 2.6
    if k == 'steps': return 2.2
    if k == 'path': return 2.4 if s in ('asphalt', 'concrete', 'paved') else 1.4
    return {'asphalt': 2.4, 'concrete': 2.1, 'paving_stones': 2.2, 'paved': 2.2, 'dirt': 1.4, 'compacted': 1.8, 'gravel': 1.8, 'fine_gravel': 1.8, 'ground': 1.2, 'woodchips': 1.4, 'unpaved': 1.5}.get(s, 2.0)
r1 = lambda v: round(v, 1)
paths, sidewalks, dropped = [], [], {'road': 0, 'outside': 0, 'crossing': 0}
for p in osm['paths']:
    pts = p['points']
    if p['footway'] in ('crossing', 'traffic_island'): dropped['crossing'] += 1; continue
    inside_n = sum(inside(x, z, outline) for x, z in pts)
    if inside_n == 0: dropped['outside'] += 1; continue
    w = width(p)
    rs = resample(pts, 4)
    on_road = sum(road_edge(x, z) < 1.0 for x, z in rs) / len(rs)
    if p['footway'] == 'sidewalk':
        sidewalks.append({'w': w, 'p': [[r1(x), r1(z)] for x, z in pts]}); continue
    if on_road > 0.6: dropped['road'] += 1; continue
    s = p['surface']
    soft = (s in SOFT) or (s == '' and p['kind'] in ('track', 'bridleway', 'path'))
    if p['kind'] in ('track', 'bridleway') and s in ('asphalt', 'concrete', 'paved'): soft = False
    paths.append({'id': p['id'], 'k': p['kind'], 's': s, 'w': w, 'soft': 1 if soft else 0, 'p': [[r1(x), r1(z)] for x, z in pts]})
KEEP = {'natural:water', 'natural:sand', 'leisure:playground', 'amenity:parking', 'landuse:flowerbed', 'natural:bare_rock'}
WOOD = {'natural:wood', 'landuse:forest', 'natural:scrub', 'natural:heath'}
areas = []
for a in osm['areas']:
    k = a['kind']
    kind = 'keep' if k in KEEP else 'wood' if k in WOOD else None
    if k == 'leisure:pitch' and a['surface'] not in ('', 'grass'): kind = 'keep'
    if k == 'leisure:track': kind = 'keep'
    if not kind: continue
    rings = a['rings']
    if not any(inside(x, z, outline) for x, z in rings[0]): continue
    areas.append({'kind': kind, 'what': k, 'name': a['name'], 'rings': [[[r1(x), r1(z)] for x, z in r] for r in rings]})
doc = {'source': osm['source'], 'frame': 'local metres: x east, z south, origin the Ferry Building clock tower', 'bounds': [X0, Z0, X1, Z1],
       'outline': [[r1(x), r1(z)] for x, z in outline], 'paths': paths, 'sidewalks': sidewalks, 'areas': areas}
json.dump(doc, open(out, 'w'), separators=(',', ':'))
print('paths', len(paths), 'soft', sum(p['soft'] for p in paths), 'sidewalks', len(sidewalks), 'areas', len(areas), dropped)
