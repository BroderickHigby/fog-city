#!/usr/bin/env python3
"""Bakes the ground plans of the city parks that have no module of their own (index.js draws them).

The city's lawn survey (public/tiles/sf/street-grass.json) holds every mown lawn as a polygon. What lies
between the lawns of one park is its paths, and where the gap is wide, its planted beds, courts and play
areas. This script reads that gap back out of the lawns:

  region  = the lawns closed over 14 m gaps, without streets, sidewalks and buildings
  path    = the part of the region within PATH_M of a lawn, plus the hand-drawn paths in parks.config.json
  bed     = the rest of the region: ground cover, shrubs and trees
  paved   = courts and play areas from parks.config.json

Alta Plaza, Lafayette and George Sterling are also described by hand in parks.config.json, in metres west of their east street
and south of their north street (`frame`): paths, stairs, walls, courts, play area and groves, from the park
department's plans and descriptions (SOURCES.md). The other parks get their trees by rule: in the beds, and
beside the paths. Buena Vista is a wooded hill (`woods`); its paths follow the terrain's own contour lines at
101, 122, 142 and 156 m, with stairs between them. The survey does not hold park trees, so all of these stand near the truth, not on it.

Output: plans/<id>.png (R: distance to the path edge, 128 = edge, 24 steps a metre, more is inside;
G: bed share; B: 255 paved, 140 the earth of a ball field, 100 lawn that the survey left out), plans.json (place, size and lawn area of each
plan, and what stands in it) and trees.json (rows for world.mjs: id, x, z, form, height, width).
Then run `node waterfront/city-parks/near-trees.mjs`.

  python3 -m venv .venv && .venv/bin/pip install numpy pillow scipy && .venv/bin/python waterfront/city-parks/make-parks.py
"""
import json, math, os, random, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
from scipy.spatial import ConvexHull

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..')
TILES = os.path.join(ROOT, 'public', 'tiles', 'sf')
CELL = 0.5      # metres a pixel
CLOSE_M = 7.0   # half of the widest gap that still belongs to the park
PATH_M = 1.9    # a path reaches this far from the lawn beside it
STEP = 24       # distance steps a metre in the red channel
EDGE_M = 6      # room round a park


def ring(r):
    return r if isinstance(r[0], list) else [r[i:i + 2] for i in range(0, len(r), 2)]


def placed(park, p):
    f = park.get('frame')
    if not f:
        return [p[0], p[1]]
    (ux, uz), a, b = f['u'], p[0], p[1]
    return [round(f['o'][0] + a * ux + b * uz, 2), round(f['o'][1] + a * uz - b * ux, 2)]


def disk(metres):
    n = int(round(metres / CELL))
    y, x = np.ogrid[-n:n + 1, -n:n + 1]
    return x * x + y * y <= n * n


def seg(x, z, ax, az, bx, bz):
    dx, dz = bx - ax, bz - az
    t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz or 1)))
    return math.hypot(x - ax - dx * t, z - az - dz * t)


def court(P, c, park):
    # A tennis court with its runs: 34 x 17 m, green round a blue court.
    along, across = 17.0, 8.5
    a, b = c['at']
    if 'angle' in c:
        # Degrees from east toward south, for a park without a street grid of its own.
        ux, uz = math.cos(math.radians(c['angle'])), math.sin(math.radians(c['angle']))
        ring_ = [[round(a + ux * s - uz * t, 2), round(b + uz * s + ux * t, 2)] for s, t in ((-along, -across), (-along, across), (along, across), (along, -across))]
    elif c['turn'] == 90:
        ring_ = [[a - across, b - along], [a + across, b - along], [a + across, b + along], [a - across, b + along]]
    else:
        ring_ = [[a - along, b - across], [a - along, b + across], [a + along, b + across], [a + along, b - across]]
    return {'kind': c['kind'], 'ring': [P(p) for p in ring_]}


def main():
    config = json.load(open(os.path.join(HERE, 'parks.config.json')))
    lawns = json.load(open(os.path.join(TILES, 'street-grass.json')))['grass']
    roads = json.load(open(os.path.join(TILES, 'roads.json')))['edges']
    buildings = json.load(open(sys.argv[1])) if len(sys.argv) > 1 else {}
    os.makedirs(os.path.join(HERE, 'plans'), exist_ok=True)
    plans = []
    forms, rows = ['upright-broadleaf', 'spreading-broadleaf', 'conifer', 'palm'], []
    street_trees = [t for t in json.load(open(os.path.join(TILES, 'street-trees.json')))['trees']]
    for number, park in enumerate(config['parks']):
        rng = random.Random(number + 7)
        P = lambda p, park=park: placed(park, p)
        if park.get('outline'):
            park['outline'] = [P(p) for p in park['outline']]
        courts = [court(P, c, park) for c in park.get('courts', [])]
        play = park.get('play')
        if play:
            play = {'at': P(play['at']), 'r': play['r']}
        cx, cz = park['at']
        reach = park['reach']
        near = [l for l in lawns if all(abs(p[0] - cx) < reach[0] and abs(p[1] - cz) < reach[1] for p in ring(l['rings'][0]))]
        pts = [p for l in near for p in ring(l['rings'][0])] or park['outline']
        x0 = math.floor(min(p[0] for p in pts) - EDGE_M); z0 = math.floor(min(p[1] for p in pts) - EDGE_M)
        x1 = math.ceil(max(p[0] for p in pts) + EDGE_M); z1 = math.ceil(max(p[1] for p in pts) + EDGE_M)
        for r in park.get('outline') and [park['outline']] or []:
            x0, z0 = min(x0, *(math.floor(p[0]) for p in r)), min(z0, *(math.floor(p[1]) for p in r))
            x1, z1 = max(x1, *(math.ceil(p[0]) for p in r)), max(z1, *(math.ceil(p[1]) for p in r))
        w, h = int((x1 - x0) / CELL), int((z1 - z0) / CELL)
        at = lambda p: ((p[0] - x0) / CELL, (p[1] - z0) / CELL)

        def mask(draw):
            im = Image.new('L', (w, h))
            draw(ImageDraw.Draw(im))
            return np.array(im) > 0

        def lawn_draw(d):
            for l in near:
                d.polygon([at(p) for p in ring(l['rings'][0])], fill=255, outline=255)
                for hole in l['rings'][1:]:
                    d.polygon([at(p) for p in ring(hole)], fill=0)

        def road_draw(d):
            for e in roads:
                if e['kind'] in ('freeway', 'ramp') or not any(x0 - 300 < p[0] < x1 + 300 and z0 - 300 < p[1] < z1 + 300 for p in e['points']):
                    continue
                walk = 2 * 3.2
                d.line([at(p) for p in e['points']], fill=255, width=int((e['widthM'] + walk) / CELL))

        lawn = nd.binary_closing(np.pad(mask(lawn_draw), 4), disk(0.6))[4:-4, 4:-4]
        street = mask(road_draw)
        built = mask(lambda d: [d.polygon([at(p) for p in b], fill=255) for b in buildings.get(park['id'], [])])
        pad = int(CLOSE_M / CELL) + 2
        if park.get('outline'):
            region = mask(lambda d: d.polygon([at(p) for p in park['outline']], fill=255))
        else:
            region = nd.binary_fill_holes(nd.binary_closing(np.pad(lawn, pad), disk(CLOSE_M))[pad:-pad, pad:-pad])
        region &= ~street
        paved = mask(lambda d: [d.polygon([at(p) for p in f['ring']], fill=255) for f in courts] + ([d.ellipse([*at([play['at'][0] - play['r'], play['at'][1] - play['r']]), *at([play['at'][0] + play['r'], play['at'][1] + play['r']])], fill=255)] if play else []))
        extra = mask(lambda d: [d.polygon([at(P(p)) for p in f['ring']], fill=255) for f in park.get('lawns', [])]) & region & ~lawn
        drawn = mask(lambda d: [d.line([at(P(p)) for p in f['line']], fill=255, width=max(1, int(round(f['width'] / CELL))), joint='curve') for f in park.get('paths', [])])
        # Skinned infields of ball fields: they lie in a lawn, the city's or the park's own.
        dirt = mask(lambda d: [d.polygon([at(P(p)) for p in f['ring']], fill=255) for f in park.get('dirt', [])]) & region
        # Beds drawn by hand, in a square that is paved from edge to edge (`granite`): the paving stops at them and at the lawns.
        planted = mask(lambda d: [d.polygon([at(P(p)) for p in f['ring']], fill=255) for f in park.get('beds', [])]) & region
        drawn &= ~planted & (~lawn if park.get('granite') else True)
        gap = region & ~lawn
        fresh = extra
        path_m = park.get('pathM', PATH_M)
        path = gap & (nd.distance_transform_edt(~lawn) * CELL <= path_m)
        # A path that is a hair wide is only the seam of two survey polygons.
        path = nd.binary_opening(path, disk(0.5)) | (drawn & region & (~lawn if not park.get('frame') else True))
        path &= ~paved & ~built
        extra &= ~path & ~paved & ~built & ~dirt
        dirt &= ~path & ~paved & ~built
        bed = gap & ~path & ~paved & ~built & ~extra & ~dirt
        # Leftovers of the opening go to the lawn, not to a sliver of bed.
        bed = nd.binary_opening(bed, disk(1.0))
        inside = nd.distance_transform_edt(path) * CELL
        outside = nd.distance_transform_edt(~path) * CELL
        signed = nd.gaussian_filter(np.where(path, inside - CELL / 2, -(outside - CELL / 2)), 0.8)
        # Nothing is drawn under a stair: its treads lie on the slope there.
        under = mask(lambda d: [d.line([at(P(p)) for p in f['line']], fill=255, width=max(1, int(round((f['width'] - 0.3) / CELL)))) for f in park.get('stairs', [])]) if park.get('stairs') else np.zeros_like(path)
        red = np.where(under, 0, np.clip(128 + signed * STEP, 0, 255))
        soft = lambda m: nd.gaussian_filter(m.astype(float), 0.8) * 255
        Image.fromarray(np.dstack([red, np.where(under, 0, soft(bed)), np.maximum(soft(paved), soft(extra) * (100 / 255) + soft(dirt) * (140 / 255))]).round().astype('uint8')).save(os.path.join(HERE, 'plans', park['id'] + '.png'), optimize=True)
        cell = CELL * CELL
        # --- what stands in the park ---------------------------------------------------------------
        far_path, far_solid = nd.distance_transform_edt(~path) * CELL, nd.distance_transform_edt(~(paved | built | street | dirt)) * CELL
        taken = [(t[1], t[2], 3.0) for t in street_trees if x0 < t[1] < x1 and z0 < t[2] < z1]
        pixel = lambda x, z: (int((z - z0) / CELL), int((x - x0) / CELL))

        def tree(x, z, form, h, tw, tight=0.36):
            i, k = pixel(x, z)
            if not (0 <= i < H and 0 <= k < w) or not region[i, k] or far_path[i, k] < 1.0 or far_solid[i, k] < 1.6:
                return False
            if any(math.hypot(x - tx, z - tz) < tight * (tw + 2 * tr) for tx, tz, tr in taken):
                return False
            f = 0.85 + 0.3 * rng.random()
            taken.append((x, z, tw * f / 2))
            rows.append([park.get('treeIds', 866000000 + number * 1000) + len(taken), round(x, 2), round(z, 2), forms.index(form) + 1, round(h * f, 2), round(tw * f, 2)])
            return True

        H, before = h, len(rows)
        for t in park.get('trees', []):
            if 'row' in t:
                (a0, b0), (a1, b1) = t['row']
                n = max(1, round(math.hypot(a1 - a0, b1 - b0) / t['step']))
                for q in range(n + 1):
                    tree(*P([a0 + (a1 - a0) * q / n + rng.uniform(-.5, .5), b0 + (b1 - b0) * q / n + rng.uniform(-.8, .8)]), t['form'], t['h'], t['w'])
            else:
                left = t['n']
                for _ in range(60 * t['n']):
                    if not left:
                        break
                    r, q = t['r'] * math.sqrt(rng.random()), rng.random() * math.tau
                    left -= tree(*P([t['grove'][0] + r * math.cos(q), t['grove'][1] + r * math.sin(q)]), t['form'], t['h'], t['w'])
        woods = park.get('woods')
        if woods:
            # A wooded hill: crowns that touch, one kind to a stand, none on a lawn or in a clearing.
            stands = [(x0 + rng.random() * w * CELL, z0 + rng.random() * H * CELL, rng.choice(woods['mix'])) for _ in range(woods['stands'])]
            for _ in range(woods['n'] * 60):
                if len(rows) - before >= woods['n']:
                    break
                i, k = rng.randrange(H), rng.randrange(w)
                x, z = x0 + (k + .5) * CELL, z0 + (i + .5) * CELL
                if not bed[i, k] or any(math.hypot(x - c['at'][0], z - c['at'][1]) < c['r'] for c in woods.get('clear', [])):
                    continue
                kind = next((s_['kind'] for s_ in woods.get('groves', []) if math.hypot(x - s_['at'][0], z - s_['at'][1]) < s_['r']), None)
                kind = kind or min(stands, key=lambda s_: math.hypot(x - s_[0], z - s_[1]))[2]
                tree(x, z, *(kind if rng.random() > .15 else rng.choice(woods['mix'])), tight=0.2)
        if not park.get('trees') and not woods:
            # By rule: groves in the beds (one kind each 45 m), single trees beside the paths, none on open lawn.
            kinds = [('conifer', 15, 9), ('spreading-broadleaf', 9, 9), ('upright-broadleaf', 13, 8), ('spreading-broadleaf', 7, 7)]
            want = min(150, int(bed.sum() * cell / 110 + path.sum() * cell / 95 + lawn.sum() * cell / 900))
            rim = nd.distance_transform_edt(region) * CELL
            for _ in range(want * 40):
                if len(rows) - before >= want:
                    break
                i, k = rng.randrange(H), rng.randrange(w)
                if not (bed[i, k] or (region[i, k] and (1.4 < far_path[i, k] < 4.5 or 2 < rim[i, k] < 8) and rng.random() < .3)):
                    continue
                x, z = x0 + (k + .5) * CELL, z0 + (i + .5) * CELL
                kind = kinds[(int(x // 45) * 7 + int(z // 45) * 13) % 4]
                tree(x, z, *kind)
        # Lamps and benches beside the paths, along the edge of the path.
        edge = np.argwhere((far_path > 0.5) & (far_path <= 1.0) & region & (far_solid > 1.5))
        rng.shuffle(order := list(range(len(edge))))
        gy, gx = np.gradient(nd.gaussian_filter(signed, 2))
        lamps, benches = [], []
        for q in order:
            i, k = edge[q]
            x, z = round(x0 + (k + .5) * CELL, 1), round(z0 + (i + .5) * CELL, 1)
            near_ = lambda kind, d: any(math.hypot(x - o[0], z - o[1]) < d for o in kind)
            if any(math.hypot(x - tx, z - tz) < 1.2 for tx, tz, _ in taken):
                continue
            if not near_(lamps, 27) and len(lamps) < 40:
                lamps.append([x, z])
            elif not near_(benches, 21) and not near_(lamps, 2.5) and len(benches) < 40:
                benches.append([x, z, round(math.atan2(gx[i, k], -gy[i, k]), 2)])
        # Walls, cut where a path crosses them and where a stair climbs through.
        stairs = [([P(p) for p in f['line']], f['width']) for f in park.get('stairs', [])]
        mid = [sum(p[0] for p in park['outline']) / len(park['outline']), sum(p[1] for p in park['outline']) / len(park['outline'])] if park.get('outline') else None
        on_path = lambda x, z: (lambda i, k: 0 <= i < H and 0 <= k < w and signed[i, k] > 0)(*pixel(x, z))

        def runs(f):
            out, run = [], []
            pts = [P(p) for p in f['line']]
            for (ax, az), (bx, bz) in zip(pts, pts[1:]):
                n = max(1, round(math.hypot(bx - ax, bz - az) / 1.6))
                nx, nz = -(bz - az) / math.hypot(bx - ax, bz - az), (bx - ax) / math.hypot(bx - ax, bz - az)
                if (mid[0] - ax) * nx + (mid[1] - az) * nz < 0:
                    nx, nz = -nx, -nz
                for q in range(n + 1):
                    x, z = ax + (bx - ax) * q / n, az + (bz - az) * q / n
                    at_stair = any(seg(x, z, *u, *v) < wide / 2 + 0.7 for line_, wide in stairs for u, v in zip(line_, line_[1:]))
                    crossed = on_path(x + 2 * nx, z + 2 * nz) and on_path(x + 3.5 * nx, z + 3.5 * nz) if f.get('edge') else on_path(x + 1.6 * nx, z + 1.6 * nz) and on_path(x - 1.6 * nx, z - 1.6 * nz)
                    if at_stair or crossed:
                        if len(run) > 2:
                            out.append(run)
                        run = []
                    else:
                        run.append([round(x, 2), round(z, 2)])
            return out + ([run] if len(run) > 2 else [])

        line = lambda f, *keys: {'line': [P(p) for p in f['line']], **{key: f[key] for key in keys if key in f}}
        # The outline on the street map: the known one, or the hull round the park's largest piece.
        shape = park.get('outline')
        if not shape:
            pieces, _ = nd.label(region)
            cells = np.argwhere(pieces == np.bincount(pieces[pieces > 0]).argmax())[::7]
            shape = [[x0 + cells[v][1] * CELL, z0 + cells[v][0] * CELL] for v in ConvexHull(cells).vertices]
        plans.append({'map': [[round(x), round(z)] for x, z in shape], 'id': park['id'], 'name': park['name'], 'x0': x0, 'z0': z0, 'x1': x0 + w * CELL, 'z1': z0 + h * CELL,
                      'lawnM2': int(lawn.sum() * cell), 'pathM2': int(path.sum() * cell), 'bedM2': int(bed.sum() * cell), 'trees': len(rows) - before, 'lamps': lamps, 'benches': benches,
                      'courts': courts, **({'play': play} if play else {}), **({'huts': park['huts']} if 'huts' in park else {}), **({'granite': [*park['frame']['o'], *park['frame']['u']]} if park.get('granite') else {}), 'walls': [{'line': r, 'top': f['top'], **{key: f[key] for key in ('edge', 'stone') if f.get(key)}} for f in park.get('walls', []) for r in runs(f)], 'stairs': [line(f, 'width', 'cheek') for f in park.get('stairs', [])]})
        print({k: v for k, v in plans[-1].items() if k not in ('map', 'lamps', 'benches', 'courts', 'walls', 'stairs')}, len(lamps), len(benches), os.path.getsize(os.path.join(HERE, 'plans', park['id'] + '.png')) // 1024, 'kB')
    json.dump({'cell': CELL, 'step': STEP, 'plans': plans}, open(os.path.join(HERE, 'plans.json'), 'w'), separators=(',', ':'))
    json.dump({'source': 'waterfront/city-parks/make-parks.py: places by rule and by the parks\' plans, not surveyed', 'forms': forms, 'rows': rows}, open(os.path.join(HERE, 'trees.json'), 'w'), separators=(',', ':'))
    print(len(rows), 'trees')


main()
