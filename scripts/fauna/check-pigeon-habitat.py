#!/usr/bin/env python3
"""Check the rock pigeons' habitat grid against real sightings, offline.

The game sites its pigeon flocks (`--pigeons`) from a 32 m habitat grid that
eo-app builds from the city's own open data (`native/eo-app/src/fauna.rs`).
This script asks how well that grid matches where rock pigeons are actually
seen: it downloads the research-grade iNaturalist Rock Pigeon (Columba livia,
taxon 3017) sightings in San Francisco at run time and compares them with a
JSON dump of the grid.

    # 1. dump the grid (an eo-app unit test, no command-line switch)
    cd native && EO_PIGEON_HABITAT_JSON=/tmp/habitat.json \\
        cargo test --release -p eo-app --bins fauna::tests::dump -- --nocapture
    # 2. compare
    python3 scripts/fauna/check-pigeon-habitat.py --habitat /tmp/habitat.json \\
        --map /tmp/pigeon-habitat.png

The sightings are CC BY-NC (their observers' licences): they are used only
here, at run time, and are never committed or shipped. `--cache FILE` keeps
the downloaded coordinates (no observer data) in a file you choose outside the
repository so a second run makes no requests. Requests use a generic
User-Agent and wait one second between pages.

The target (the plan's W3): at least 70 % of the sightings on the game's
streets fall in cells scoring 0.5 or more, while those cells hold at most
25 % of the street length. The street length is the dump's `streetLength`
(the city's at-grade streets, `STREET_CLASSES` in fauna.rs); a sighting
counts when a cell within ~200 m has street length (others are off the
game's map: the bay, Marin, the islands without streets).

Output: the numbers on stdout (and `--json FILE`), and with `--map FILE.png`
a map of the scored cells with the sightings over them (and a `.svg` beside
it with a legend). Python 3 standard library only.
"""

import argparse
import base64
import json
import math
import struct
import sys
import time
import urllib.parse
import urllib.request
import zlib

API = "https://api.inaturalist.org/v1/observations"
QUERY = {
    "taxon_id": "3017",
    "swlat": "37.70",
    "swlng": "-122.52",
    "nelat": "37.835",
    "nelng": "-122.35",
    "quality_grade": "research",
    "per_page": "200",
    "order_by": "id",
    "order": "asc",
}
USER_AGENT = "habitat-check/1.0 (offline open-data map check)"
# A sighting is on the game's map when a street lies within this many cells
# (32 m each: ~200 m), so piers, plazas and park interiors count and the bay,
# the islands and Marin do not.
ON_MAP_CELLS = 6


def fetch(max_pages, pause):
    """Every research-grade sighting in the box: [{lat, lon, acc, obscured, date, hour}]."""
    out = []
    page = 1
    while page <= max_pages:
        q = dict(QUERY, page=str(page))
        url = API + "?" + urllib.parse.urlencode(q)
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=60) as r:
            body = json.loads(r.read().decode("utf-8"))
        results = body.get("results") or []
        for o in results:
            loc = o.get("location")
            if not loc:
                continue
            lat, lon = (float(v) for v in loc.split(","))
            t = o.get("time_observed_at") or ""
            hour = None
            if len(t) >= 13 and t[10] == "T":
                try:
                    hour = int(t[11:13])
                except ValueError:
                    hour = None
            out.append({
                "lat": lat,
                "lon": lon,
                "acc": o.get("positional_accuracy"),
                "obscured": bool(o.get("obscured")) or (o.get("geoprivacy") not in (None, "open")),
                "date": o.get("observed_on"),
                "hour": hour,
            })
        total = body.get("total_results") or 0
        sys.stderr.write("page %d: %d sightings (%d of %d)\n" % (page, len(results), len(out), total))
        if not results or page * int(QUERY["per_page"]) >= total:
            break
        page += 1
        time.sleep(pause)
    return out


def load_habitat(path):
    with open(path, "r", encoding="utf-8") as f:
        h = json.load(f)
    if h.get("version") != "pigeon-habitat-v1":
        raise SystemExit("not a pigeon habitat dump: %s" % path)
    return h


class Grid:
    def __init__(self, h):
        self.h = h
        self.w, self.hh = h["w"], h["h"]
        self.x0, self.z0 = h["origin"]
        self.cell = h["cell"]
        self.score = h["score"]
        self.kinds = h["kinds"]
        self.street = h["streetLength"]
        p = h["projection"]
        gs = h["groundScale"]
        self.clat, self.clon = p["centerLat"], p["centerLon"]
        # the repo's projection (eo_data::Frame, `projectLatLon`), on the scaled ground plan
        self.mlat, self.mlon = p["metersPerDegLat"] * gs, p["metersPerDegLon"] * gs
        self.bits = h["kindBits"]

    def xz(self, lat, lon):
        return ((lon - self.clon) * self.mlon, -(lat - self.clat) * self.mlat)

    def ij(self, lat, lon):
        x, z = self.xz(lat, lon)
        i = int(math.floor((x - self.x0) / self.cell))
        j = int(math.floor((z - self.z0) / self.cell))
        if 0 <= i < self.w and 0 <= j < self.hh:
            return i, j
        return None

    def at(self, i, j):
        return j * self.w + i

    def near(self, i, j, r=1):
        for dj in range(-r, r + 1):
            for di in range(-r, r + 1):
                ii, jj = i + di, j + dj
                if 0 <= ii < self.w and 0 <= jj < self.hh:
                    yield self.at(ii, jj)


def png(path, w, h, rows):
    """Write an RGB PNG (rows: list of bytes, 3*w each)."""
    raw = b"".join(b"\x00" + bytes(r) for r in rows)

    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(data)
    return data


def ramp(s):
    """Score 0..1 -> colour (dim gold below 0.5, orange to red above)."""
    stops = [(0.0, (70, 62, 40)), (0.49, (150, 120, 50)), (0.5, (235, 140, 40)), (1.0, (230, 40, 40))]
    for (a, ca), (b, cb) in zip(stops, stops[1:]):
        if s <= b:
            t = 0.0 if b == a else (s - a) / (b - a)
            return tuple(int(ca[k] + (cb[k] - ca[k]) * t) for k in range(3))
    return stops[-1][1]


def esc(t):
    return t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def draw_map(g, pts, threshold, path, scale, stats):
    # crop to the streets' extent
    rows = [j for j in range(g.hh) if any(g.street[g.at(i, j)] > 0 for i in range(g.w))]
    cols = [i for i in range(g.w) if any(g.street[g.at(i, j)] > 0 for j in range(g.hh))]
    j0, j1, i0, i1 = max(rows[0] - 4, 0), min(rows[-1] + 4, g.hh - 1), max(cols[0] - 4, 0), min(cols[-1] + 4, g.w - 1)
    W, H = (i1 - i0 + 1) * scale, (j1 - j0 + 1) * scale
    img = [bytearray(3 * W) for _ in range(H)]
    wood = g.bits["wood"]
    for j in range(j0, j1 + 1):
        for i in range(i0, i1 + 1):
            c = g.at(i, j)
            s = g.score[c] / 255.0
            if g.kinds[c] & wood:
                col = (34, 80, 44)
            elif s > 0:
                col = ramp(s)
            elif g.street[c] > 0:
                col = (58, 58, 62)
            else:
                col = (22, 24, 30)
            if s == 0 and g.street[c] > 0 and g.kinds[c] & wood:
                col = (34, 80, 44)
            for y in range((j - j0) * scale, (j - j0 + 1) * scale):
                r = img[y]
                for x in range((i - i0) * scale, (i - i0 + 1) * scale):
                    r[3 * x:3 * x + 3] = bytes(col)
    for p in pts:
        x, z = g.xz(p["lat"], p["lon"])
        px = int((x - g.x0) / g.cell * scale) - i0 * scale
        py = int((z - g.z0) / g.cell * scale) - j0 * scale
        hit = p["score"] >= threshold
        col = (120, 230, 255) if hit else (255, 60, 230)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if 0 <= px + dx < W and 0 <= py + dy < H:
                    img[py + dy][3 * (px + dx):3 * (px + dx) + 3] = bytes(col)
    data = png(path, W, H, img)
    # an SVG beside it with a legend
    svg = path[:-4] + ".svg" if path.lower().endswith(".png") else path + ".svg"
    pad = 440
    b64 = base64.b64encode(data).decode("ascii")
    lines = [
        "Rock pigeon habitat (game grid) vs iNaturalist sightings",
        "%d sightings on the game's streets; %.1f%% in cells scoring >= %.1f" % (stats["on_map"], 100 * stats["in_scored"], threshold),
        "those cells hold %.1f%% of the street length (lift %.1fx)" % (100 * stats["coverage"], stats["lift"]),
        "target: >= 70%% of sightings, <= 25%% of street length: %s" % ("MET" if stats["met"] else "NOT MET"),
    ]
    legend = [((120, 230, 255), "sighting in a cell >= %.1f" % threshold), ((255, 60, 230), "sighting elsewhere"), (ramp(1.0), "score 1.0"), (ramp(0.5), "score 0.5"), (ramp(0.3), "score < 0.5"), ((34, 80, 44), "woodland (vetoed)"), ((58, 58, 62), "street, unscored")]
    out = ['<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d">' % (W + pad, max(H, 400), W + pad, max(H, 400))]
    out.append('<rect width="100%" height="100%" fill="#16181e"/>')
    out.append('<image x="0" y="0" width="%d" height="%d" href="data:image/png;base64,%s" style="image-rendering:pixelated"/>' % (W, H, b64))
    y = 24
    for k, t in enumerate(lines):
        out.append('<text x="%d" y="%d" fill="#e8e8e8" font-family="Helvetica,Arial,sans-serif" font-size="%d">%s</text>' % (W + 12, y, 13 if k == 0 else 11, esc(t)))
        y += 22 if k == 0 else 18
    y += 12
    for col, t in legend:
        out.append('<rect x="%d" y="%d" width="14" height="14" fill="rgb(%d,%d,%d)"/>' % (W + 12, y - 11, col[0], col[1], col[2]))
        out.append('<text x="%d" y="%d" fill="#e8e8e8" font-family="Helvetica,Arial,sans-serif" font-size="11">%s</text>' % (W + 32, y, esc(t)))
        y += 20
    out.append('<text x="%d" y="%d" fill="#9aa" font-family="Helvetica,Arial,sans-serif" font-size="10">North up; 1 px = %.0f m / %d (world metres)</text>' % (W + 12, y + 10, g.cell, scale))
    out.append('<text x="%d" y="%d" fill="#9aa" font-family="Helvetica,Arial,sans-serif" font-size="10">Sightings: iNaturalist, research grade, CC BY-NC;</text>' % (W + 12, y + 28))
    out.append('<text x="%d" y="%d" fill="#9aa" font-family="Helvetica,Arial,sans-serif" font-size="10">fetched at run time, not shipped.</text>' % (W + 12, y + 42))
    out.append("</svg>")
    with open(svg, "w", encoding="utf-8") as f:
        f.write("\n".join(out))
    return svg


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--habitat", required=True, help="the grid dump (EO_PIGEON_HABITAT_JSON)")
    ap.add_argument("--cache", help="keep / reuse the downloaded coordinates in this file (outside the repository)")
    ap.add_argument("--map", help="write a PNG map here (and an SVG with a legend beside it)")
    ap.add_argument("--json", help="write the numbers here")
    ap.add_argument("--threshold", type=float, default=0.5, help="a scored cell (default 0.5)")
    ap.add_argument("--max-accuracy", type=float, default=100.0, help="drop sightings less accurate than this, m (default 100)")
    ap.add_argument("--since", help="only sightings observed on or after this date (YYYY-MM-DD)")
    ap.add_argument("--max-pages", type=int, default=60)
    ap.add_argument("--pause", type=float, default=1.0, help="seconds between pages (default 1)")
    ap.add_argument("--scale", type=int, default=2, help="map pixels per cell (default 2)")
    a = ap.parse_args()

    g = Grid(load_habitat(a.habitat))
    sightings = None
    if a.cache:
        try:
            with open(a.cache, "r", encoding="utf-8") as f:
                sightings = json.load(f)
            sys.stderr.write("%d sightings from %s\n" % (len(sightings), a.cache))
        except FileNotFoundError:
            sightings = None
    if sightings is None:
        sightings = fetch(a.max_pages, a.pause)
        if a.cache:
            with open(a.cache, "w", encoding="utf-8") as f:
                json.dump(sightings, f)

    fetched = len(sightings)
    kept = [s for s in sightings if not s["obscured"] and (s["acc"] is None or s["acc"] <= a.max_accuracy)]
    if a.since:
        kept = [s for s in kept if (s.get("date") or "") >= a.since]
    on_map, off_map = [], 0
    for s in kept:
        ij = g.ij(s["lat"], s["lon"])
        if ij is None or not any(g.street[c] > 0 for c in g.near(ij[0], ij[1], ON_MAP_CELLS)):
            off_map += 1
            continue
        c = g.at(*ij)
        s["score"] = g.score[c] / 255.0
        s["near"] = max(g.score[k] for k in g.near(ij[0], ij[1], 1)) / 255.0
        s["kinds"] = g.kinds[c]
        on_map.append(s)
    t = a.threshold
    t8 = int(round(t * 255))
    total_len = sum(g.street)
    scored_len = sum(l for l, sc in zip(g.street, g.score) if sc >= t8)
    n = len(on_map)
    hit = sum(1 for s in on_map if s["score"] >= t - 1e-9)
    hit_near = sum(1 for s in on_map if s["near"] >= t - 1e-9)
    in_wood = sum(1 for s in on_map if s["kinds"] & g.bits["wood"])
    by_kind = {}
    for name, bit in sorted(g.bits.items()):
        by_kind[name] = sum(1 for s in on_map if s["kinds"] & bit) / max(n, 1)
    hours = [s["hour"] for s in on_map if s.get("hour") is not None]
    share = hit / max(n, 1)
    coverage = scored_len / max(total_len, 1e-9)
    stats = {
        "fetched": fetched,
        "kept": len(kept),
        "on_map": n,
        "off_map": off_map,
        "in_scored": share,
        "in_scored_or_neighbour": hit_near / max(n, 1),
        "in_woodland_cells": in_wood,
        "coverage": coverage,
        "lift": share / max(coverage, 1e-9),
        "street_km": total_len / 1000.0,
        "scored_street_km": scored_len / 1000.0,
        "cells_scored": sum(1 for v in g.score if v >= t8),
        "by_kind": by_kind,
        "hours_07_19": sum(1 for h in hours if 7 <= h < 19) / max(len(hours), 1),
        "threshold": t,
        "met": share >= 0.70 and coverage <= 0.25,
    }
    print("sightings: %d fetched, %d kept (not obscured, accuracy <= %.0f m%s), %d on the game's streets, %d off them" % (fetched, len(kept), a.max_accuracy, ", since " + a.since if a.since else "", n, off_map))
    print("in cells scoring >= %.2f: %d of %d = %.1f%% (with a neighbour: %.1f%%)" % (t, hit, n, 100 * share, 100 * stats["in_scored_or_neighbour"]))
    print("those cells: %d, %.1f of %.1f km of street = %.1f%% (lift %.1fx)" % (stats["cells_scored"], scored_len / 1000, total_len / 1000, 100 * coverage, stats["lift"]))
    print("sightings in woodland cells: %d; by cell kind: %s" % (in_wood, ", ".join("%s %.0f%%" % (k, 100 * v) for k, v in by_kind.items())))
    print("sightings with a time between 07:00 and 19:00: %.0f%%" % (100 * stats["hours_07_19"]))
    print("target >= 70%% of sightings in <= 25%% of street length: %s" % ("MET" if stats["met"] else "NOT MET"))
    if a.json:
        with open(a.json, "w", encoding="utf-8") as f:
            json.dump(stats, f, indent=2)
    if a.map:
        svg = draw_map(g, on_map, t, a.map, a.scale, stats)
        print("map: %s (legend: %s)" % (a.map, svg))
    return 0 if stats["met"] else 1


if __name__ == "__main__":
    sys.exit(main())
