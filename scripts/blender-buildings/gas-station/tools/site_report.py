#!/usr/bin/env python3
"""Report the surroundings of a fuel-station record in the city data.

    python3 scripts/blender-buildings/gas-station/tools/site_report.py <record id> [<record id> ...]

Prints the canopy's oriented box, the nearest roads and sidewalks, and the
neighbouring building footprints, so the station's layout can be fitted to the
real lot. Read-only: it reads public/data/sf/sf-city.json.gz and nothing else.
"""

from __future__ import annotations

import gzip
import json
import math
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
CITY = REPO / "public" / "data" / "sf" / "sf-city.json.gz"


def seg_dist(px, pz, ax, az, bx, bz):
    dx, dz = bx - ax, bz - az
    L2 = dx * dx + dz * dz
    t = 0.0 if L2 < 1e-12 else max(0.0, min(1.0, ((px - ax) * dx + (pz - az) * dz) / L2))
    cx, cz = ax + dx * t, az + dz * t
    return math.hypot(px - cx, pz - cz), (cx, cz), (dx / math.sqrt(L2) if L2 > 0 else 0.0, dz / math.sqrt(L2) if L2 > 0 else 0.0)


def polyline_dist(px, pz, pts):
    best = None
    for i in range(0, len(pts) - 2, 2):
        d, c, u = seg_dist(px, pz, pts[i], pts[i + 1], pts[i + 2], pts[i + 3])
        if best is None or d < best[0]:
            best = (d, c, u)
    return best


def obb(pts):
    P = [(pts[i], pts[i + 1]) for i in range(0, len(pts), 2)]
    best = None
    n = len(P)
    for i in range(n):
        x0, y0 = P[i]
        x1, y1 = P[(i + 1) % n]
        L = math.hypot(x1 - x0, y1 - y0)
        if L < 1e-6:
            continue
        ux, uy = (x1 - x0) / L, (y1 - y0) / L
        us = [(p[0] - x0) * ux + (p[1] - y0) * uy for p in P]
        vs = [-(p[0] - x0) * uy + (p[1] - y0) * ux for p in P]
        w, h = max(us) - min(us), max(vs) - min(vs)
        if best is None or w * h < best[0]:
            cu, cv = (max(us) + min(us)) / 2, (max(vs) + min(vs)) / 2
            c = (x0 + ux * cu - uy * cv, y0 + uy * cu + ux * cv)
            if h > w:
                # Orient u along the longer side so `w` is always the long extent.
                best = (w * h, h, w, c, (-uy, ux), i)
            else:
                best = (w * h, w, h, c, (ux, uy), i)
    return best


def main() -> None:
    ids = [int(a) for a in sys.argv[1:]]
    city = json.loads(gzip.open(CITY, "rt").read())
    by_id = {b["id"]: b for b in city["detailBuildings"]}
    coarse = city.get("coarseBuildings") or []
    for rid in ids:
        b = by_id.get(rid)
        if b is None:
            print(f"== {rid}: no such detail building")
            continue
        a, w, h, c, u, edge = obb(b["points"])
        print(f"== {rid}  area {b['area']} m2  height {b.get('height')}  ring {len(b['points']) // 2} pts")
        print(f"   canopy box {w:.2f} x {h:.2f} m, centre ({c[0]:.2f}, {c[1]:.2f}), long axis u=({u[0]:.4f}, {u[1]:.4f}) heading {math.degrees(math.atan2(u[1], u[0])):.2f} deg, from edge {edge}")
        print("   ring:", [(round(b['points'][i], 2), round(b['points'][i + 1], 2)) for i in range(0, len(b['points']), 2)])
        roads = []
        for r in city["roads"]:
            d = polyline_dist(c[0], c[1], r["points"])
            if d and d[0] < 90.0:
                roads.append((d[0], r, d[1], d[2]))
        roads.sort(key=lambda t: t[0])
        for d, r, cp, ru in roads[:6]:
            print(f"   road {r['id']:>10} {r.get('name', ''):<28} {r.get('highway', ''):<12} lanes {r.get('lanes', '')!s:<3} sidewalk {r.get('sidewalk', ''):<6} layer {r.get('layer', '')!s:<3} dist {d:6.2f} m at ({cp[0]:.1f}, {cp[1]:.1f}) dir ({ru[0]:.3f}, {ru[1]:.3f})")
        sw = []
        for s in city["sidewalkWays"]:
            d = polyline_dist(c[0], c[1], s["points"])
            if d and d[0] < 60.0:
                sw.append((d[0], s, d[1]))
        sw.sort(key=lambda t: t[0])
        for d, s, cp in sw[:4]:
            print(f"   sidewalk way {s['id']:>10} dist {d:6.2f} m at ({cp[0]:.1f}, {cp[1]:.1f})")
        near = []
        for o in city["detailBuildings"]:
            if o["id"] == rid:
                continue
            oc = o.get("centroid") or [0, 0]
            dd = math.hypot(oc[0] - c[0], oc[1] - c[1])
            if dd < 55.0:
                near.append((dd, o))
        for o in coarse:
            oc = o.get("centroid") or [0, 0]
            dd = math.hypot(oc[0] - c[0], oc[1] - c[1])
            if dd < 55.0:
                near.append((dd, o))
        near.sort(key=lambda t: t[0])
        print(f"   {len(near)} buildings within 55 m:")
        for dd, o in near[:22]:
            oa, ow, oh, oc2, ou, _ = obb(o["points"]) if o.get("points") else (0, 0, 0, (0, 0), (0, 0), 0)
            print(f"     {o['id']:>10} dist {dd:5.1f} area {o.get('area', 0):6.0f} h {o.get('height', 0):5} box {ow:5.1f}x{oh:5.1f} centre ({oc2[0]:.1f}, {oc2[1]:.1f}) bld {o.get('building', '')} amen {o.get('amenity', '')}")


if __name__ == "__main__":
    main()
