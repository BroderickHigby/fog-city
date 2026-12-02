#!/usr/bin/env python3
"""Measure Golden Gate Park pavement widths from DataSF curbs and USDA orthoimagery.
Run with Python 3.12, numpy 2.2.6, rasterio 1.4.3, shapely 2.1.2 and osmium 4.3.2.
Inputs are pinned outside Git. Output station offsets are metres in the 1:1 city frame.
"""

import argparse
import gzip
import hashlib
import json
import re
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from itertools import pairwise
from pathlib import Path

import numpy as np
import osmium
import rasterio
import shapely as sh
from park_output import publish
from rasterio.warp import transform
from rasterio.windows import Window
from shapely.geometry import LineString, Point, Polygon, shape

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "public/data/sf"
STREET = ROOT / "native/eo-street/data/street-city.json.gz"
CURBS = "digital-curb-20261123.geojson"
CURB_URL = "https://data.sf.gov/resource/atn5-adnf.geojson?" + urllib.parse.urlencode(
    {
        "$select": "shape,objectid,street_name",
        "$where": "intersects(shape, 'POLYGON ((-122.516 37.763,-122.449 37.763,-122.449 37.775,-122.516 37.775,-122.516 37.763))')",
        "$limit": "50000",
        "$order": "objectid",
    }
)
ROW = "ggp-mta-curbs-20261123.geojson"
ROW_URL = (
    "https://services.sfmta.com/arcgis/rest/services/ROW/rightofway/MapServer/1/query?"
    + urllib.parse.urlencode(
        {
            "geometry": json.dumps(
                {
                    "xmin": -122.516,
                    "xmax": -122.449,
                    "ymin": 37.763,
                    "ymax": 37.775,
                    "spatialReference": {"wkid": 4326},
                },
                separators=(",", ":"),
            ),
            "geometryType": "esriGeometryEnvelope",
            "spatialRel": "esriSpatialRelIntersects",
            "inSR": 4326,
            "outSR": 4326,
            "outFields": "OBJECTID,CURB2_TYPE,BLOCKFACE_NAME",
            "returnGeometry": "true",
            "orderByFields": "OBJECTID",
            "f": "geojson",
        }
    )
)
TILES = ["m_3712212_se_10_060_20220519.tif", "m_3712213_sw_10_060_20220518.tif"]
PIN = dict(
    zip(
        [CURBS, *TILES],
        [
            "a5e381e53807c93256d97e566ebc20518809c1820e3657de6cc08f72f675fe72",
            "6dd12a40976da65e27eeb59dc5b98628d652713dd47b93832a000f1e0fb184f2",
            "a3bb422c3d19065933df1220ef698bb5360fd6901f9599ec8a8f172ba48ff057",
        ],
    )
)
PIN[ROW] = "628479ca6733d16567f02ec17925adf2ec5855b4115eacb3bed6ffe8a85ca21d"
LON, LAT, MX, MZ = -122.4194, 37.778, 87986.24747640654, 110574.0
PATH = {"footway", "path", "pedestrian"}
# These specialized meshes have their own deck/apron/bridge profiles.
SPECIAL = {
    "1208196258",
    "1208196259",
    "55413737",
    "31148288",
    "476283407",
    "476283408",
    "867911034",
    "906618460",
    "1168981589",
    "25176492",
}


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def compact(path):
    with gzip.open(path, "rt") as f:
        return json.load(f)


def frame(ll):
    return np.column_stack(((ll[:, 0] - LON) * MX, (LAT - ll[:, 1]) * MZ))


def street_label(name):
    words = re.findall(r"[a-z0-9]+", (name or "").lower())
    aliases = {"junior": "jr", "drive": "dr", "avenue": "ave", "east": "e", "west": "w"}
    words = [aliases.get(w, w) for w in words]
    if words in (["jfk", "promenade"], ["john", "f", "kennedy", "promenade"]):
        words = ["john", "f", "kennedy", "dr"]
    return " ".join(words)


class CurbMap:
    def __init__(self, path, bounds):
        lines, ids, labels = [], [], []
        for f in json.loads(path.read_text())["features"]:
            props = f["properties"]
            label = (
                props.get("street_name")
                or re.split(r"-[0-9]+-", props.get("BLOCKFACE_NAME") or "", 1)[0]
            )
            label = street_label(label)
            geom = shape(f["geometry"])
            for part in sh.get_parts(geom):
                xy = frame(np.asarray(part.coords)[:, :2])
                for a, b in pairwise(xy):
                    if (np.maximum(a, b) < bounds[:2]).any() or (
                        np.minimum(a, b) > bounds[2:]
                    ).any():
                        continue
                    if np.linalg.norm(b - a) > 0.01:
                        lines.append([a, b])
                        labels.append(label)
                        ids.append(
                            int(
                                f["properties"].get(
                                    "objectid", f["properties"].get("OBJECTID")
                                )
                            )
                        )
        self.labels = np.array(labels)
        self.edges = np.array(lines)
        self.ids = np.array(ids)
        self.index = sh.STRtree(sh.linestrings(self.edges))

    def edges_at(self, c, tangent, normal, width, label):
        reach = max(15.0, width * 1.4)
        ray = LineString([c - normal * reach, c + normal * reach])
        selected = self.index.query(ray, predicate="intersects")
        if len(selected) < 2:
            return None
        a, b = self.edges[selected].transpose(1, 0, 2)
        v = b - a
        du = v @ tangent
        parallel = np.abs(du) > 0.90 * np.linalg.norm(v, axis=1)
        if not np.any(parallel):
            return None
        a, v, du, selected = a[parallel], v[parallel], du[parallel], selected[parallel]
        hits = (a + v * (((c - a) @ tangent) / du)[:, None] - c) @ normal
        neg, pos = hits < 0, hits > 0
        if not neg.any() or not pos.any():
            return None
        i, j = (
            np.flatnonzero(neg)[np.argmax(hits[neg])],
            np.flatnonzero(pos)[np.argmin(hits[pos])],
        )
        # Blockface names can wrap corners or be absent. The immediate edges
        # must bracket the axis, and two contradictory labels reject the pair.
        names = [self.labels[selected[k]] for k in (i, j)]
        if label and all(names) and label not in names:
            return None
        l, r = hits[i], hits[j]
        # Reject crossings near a parallel neighbouring road or inside a traffic island.
        if not 0.50 * width < r - l < 2.25 * width or abs(r + l) > 0.43 * (r - l):
            return None
        return (
            float(l),
            float(r),
            int(self.ids[selected[i]]),
            int(self.ids[selected[j]]),
        )


class Ortho:
    """Read just the park window of the two 60 cm RGB/NIR tiles, keeping their native grid."""

    def __init__(self, file, bounds):
        with rasterio.open(file) as src:
            self.crs = src.crs
            x, z, X, Z = bounds
            e, n = self.project(np.array([[x, z], [X, z], [x, Z], [X, Z]]))
            rr, cc = rasterio.transform.rowcol(src.transform, e, n)
            left = max(0, min(cc) - 2)
            right = min(src.width, max(cc) + 3)
            top = max(0, min(rr) - 2)
            bottom = min(src.height, max(rr) + 3)
            win = Window(left, top, right - left, bottom - top)
            self.inv = ~src.window_transform(win)
            self.bands = src.read([1, 4], window=win)

    def project(self, xy):
        return transform(
            "EPSG:4326", self.crs, LON + xy[:, 0] / MX, LAT - xy[:, 1] / MZ
        )

    def scan(self, xy, out):
        x, y = self.project(xy)
        u, v = self.inv * (np.array(x), np.array(y))
        u -= 0.5
        v -= 0.5
        i, j = np.floor(u).astype(int), np.floor(v).astype(int)
        _, h, w = self.bands.shape
        ok = (i >= 0) & (j >= 0) & (i < w - 1) & (j < h - 1)
        i, j = i[ok], j[ok]
        a = u[ok] - i
        b = v[ok] - j
        dn = (1 - b) * (
            (1 - a) * self.bands[:, j, i] + a * self.bands[:, j, i + 1]
        ) + b * ((1 - a) * self.bands[:, j + 1, i] + a * self.bands[:, j + 1, i + 1])
        out[ok] = dn.T


def optical(tiles, stations, normal, width):
    # Subpixel interpolation locates the transition; source resolution remains 0.6 m.
    t = np.arange(-max(6.0, width * 1.6), max(6.0, width * 1.6) + 0.1, 0.15)
    pts = (stations[:, None, :] + t[None, :, None] * normal).reshape(-1, 2)
    dn = np.zeros((len(pts), 2))
    for tile in tiles:
        tile.scan(pts, dn)
    red, ir = dn.reshape(len(stations), len(t), 2).transpose(2, 0, 1)
    index = (ir - red) / np.maximum(1.0, red + ir)
    zero = np.argmin(abs(t))
    answers = []
    for v, brightness in zip(index, red):
        l = r = zero
        while l and v[l] < 0.13:
            l -= 1
        while r < len(t) - 1 and v[r] < 0.13:
            r += 1
        if l < 5 or r >= len(t) - 5 or r - l < 3 or not l < zero < r:
            answers.append(None)
            continue
        # Require light, relatively neutral pavement, with a vegetated verge on BOTH sides.
        if (
            min(np.median(v[l - 5 : l]), np.median(v[r + 1 : r + 6])) < 0.17
            or np.median(brightness[l + 1 : r]) < 62
            or np.median(v[l + 1 : r]) > 0.075
        ):
            answers.append(None)
            continue
        lo = t[l] + 0.15 * (0.13 - v[l]) / (v[l + 1] - v[l])
        hi = t[r - 1] + 0.15 * (0.13 - v[r - 1]) / (v[r] - v[r - 1])
        good = 0.50 * width < hi - lo < 1.85 * width and abs(hi + lo) < 0.46 * (hi - lo)
        answers.append((lo, hi) if good else None)
    return answers


def usable(obs, i, tolerance):
    # A single cross-section can land on a crossing, flowerbed or tree shadow.
    if obs[i] is None:
        return None
    center = np.asarray(obs[i][:2])
    neighbors = []
    for j in (i - 1, i + 1):
        if 0 <= j < len(obs) and obs[j] is not None:
            edges = np.asarray(obs[j][:2])
            if np.max(abs(edges - center)) <= tolerance:
                neighbors.append(edges)
    if not neighbors:
        return None
    return np.median([center, *neighbors], axis=0)


def stitch(paths, segs):
    """Use identical edge vertices on both sides of observed through-path joins."""
    ends = defaultdict(list)
    for s, way, ped, a, b in segs:
        key = s["k"]
        if key not in paths:
            continue
        length = np.linalg.norm(b - a)
        unit = (b - a) / length
        chain = s["n"] or way
        for end, origin, direction in [(0, a, unit), (1, b, -unit)]:
            rows = paths[key]["stations"]
            near = [
                r
                for r in (reversed(rows) if end else rows)
                if (length - r[0] if end else r[0]) <= 9.1 and r[3] != "base"
            ]
            if len(near) < 2:
                continue
            edges = np.asarray([r[1:3] for r in near[:2]]).mean(axis=0)
            if end:
                edges = -edges[::-1]
            ends[(tuple(origin), chain)].append((key, end, direction, edges))
    for (point, _), arms in ends.items():
        # A fork needs a junction footprint, not a two-arm miter.
        if len(arms) != 2:
            continue
        (_, _, da, sa), (_, _, db, sb) = arms
        if np.dot(da, db) > -0.85 or abs(np.diff(sa)[0] - np.diff(sb)[0]) > 2.0:
            continue
        forward = da - db
        forward /= np.linalg.norm(forward)
        norm = np.array([-forward[1], forward[0]])
        offsets = (sa - sb[::-1]) / 2 / np.dot(forward, da)
        corners = np.asarray(point) + np.outer(offsets, norm)
        for key, end, outward, edge in arms:
            pair = (
                corners
                if np.dot(outward if not end else -outward, forward) > 0
                else corners[::-1]
            )
            paths[key].setdefault("joins", {})[str(end)] = np.round(pair, 3).tolist()
            rows = paths[key]["stations"]
            for row in reversed(rows) if end else rows:
                if row[3] != "base":
                    break
                row[1:3] = np.round(-edge[::-1] if end else edge, 2).tolist()
                row[3] = "join"


def main():
    arg = argparse.ArgumentParser(description=__doc__)
    arg.add_argument("source_dir", type=Path)
    arg.add_argument("osm_pbf", type=Path)
    arg.add_argument("--fetch-curbs", action="store_true")
    args = arg.parse_args()
    inputs = args.source_dir
    for name, url in [(ROW, ROW_URL), (CURBS, CURB_URL)]:
        if args.fetch_curbs and not (inputs / name).exists():
            raw = urllib.request.urlopen(url, timeout=90).read()
            if hashlib.sha256(raw).hexdigest() != PIN[name]:
                raise ValueError("source edition differs")
            publish(inputs / name, raw)
    for name, wanted in PIN.items():
        if digest(inputs / name) != wanted:
            raise ValueError(f"{name}: source edition differs")
    pbf_hash = digest(args.osm_pbf)
    if pbf_hash != "cfccab232942ae8bfea5933704361ea6011817b913a00f5c74294896791b22cd":
        raise ValueError("unexpected OSM extract")
    ring = next(
        a
        for a in compact(DATA / "sf-lots-parks.json.gz")["greens"]
        if a["id"] == "w158602261"
    )
    park = Polygon(
        np.array(ring["polygon"]).reshape(-1, 2),
        [np.array(h).reshape(-1, 2) for h in ring.get("holes", [])],
    )
    bounds = np.array(park.bounds) + [-40, -40, 40, 40]
    curbs = CurbMap(inputs / ROW, bounds)
    digital = CurbMap(inputs / CURBS, bounds)
    tiles = [Ortho(inputs / name, bounds) for name in TILES]
    roads = {str(r["id"]): r for r in compact(DATA / "sf-city.json.gz")["roads"]}
    segs = []
    counts = Counter()
    for seg in compact(STREET)["segments"]:
        a, b = np.array(seg["p"]).reshape(-1, 2)
        if (np.maximum(a, b) < bounds[:2]).any() or (
            np.minimum(a, b) > bounds[2:]
        ).any():
            continue
        if not park.covers(Point((a + b) / 2)) or seg.get("sep") or not seg.get("w"):
            continue
        way = (seg.get("sid") or "").removeprefix("sf-street-")
        if (
            way not in roads
            or way in SPECIAL
            or seg["hw"] in ("steps", "cycleway", "platform", "corridor", "bridleway")
        ):
            continue
        ped = seg["hw"] in PATH
        if ped and roads[way].get("surface") not in (
            "asphalt",
            "concrete",
            "compacted",
            "paving_stones",
            "gravel",
            "fine_gravel",
            "ground",
            "unpaved",
            "dirt",
            "woodchips",
            "brick",
            "pebblestone",
            "bricks",
            "unhewn_cobblestone",
        ):
            continue
        if not ped and not seg["n"]:
            continue
        segs.append((seg, way, ped, a, b))
    tags = {}
    wanted_ids = {int(s[1]) for s in segs}

    class WidthTags(osmium.SimpleHandler):
        def way(self, w):
            if w.id not in wanted_ids:
                return
            value = w.tags.get("width:carriageway") or w.tags.get("width")
            if value and re.fullmatch(r"\d+(?:\.\d+)?(?: m)?", value):
                tags[str(w.id)] = float(value.removesuffix(" m"))

    WidthTags().apply_file(str(args.osm_pbf))
    motor = {}
    paths = {}
    for s, way, ped, a, b in segs:
        key = s["k"]
        width = s["w"]
        length = np.linalg.norm(b - a)
        counts["eligible"] += 1
        if length < 10:
            continue
        tangent = (b - a) / length
        normal = np.array([-tangent[1], tangent[0]])
        # Leave intersection mouths tied to their source centerlines; sample the midblock.
        dist = np.linspace(3, length - 3, max(3, int((length - 6) / 3) + 1))
        mid = a + dist[:, None] * tangent
        label = street_label(s["n"])
        cc = (
            [
                curbs.edges_at(c, tangent, normal, width, label)
                or digital.edges_at(c, tangent, normal, width, label)
                for c in mid
            ]
            if not ped or s["hw"] == "pedestrian"
            else [None] * len(mid)
        )
        measured = [usable(cc, i, max(0.8, width * 0.09)) for i in range(len(mid))]
        explicit = tags.get(way)
        if not ped:
            good = [v[1] - v[0] for v in measured if v is not None]
            if len(good) >= max(3, 0.65 * len(mid)) and np.ptp(
                np.percentile(good, [10, 90])
            ) < max(1.0, width * 0.14):
                value = float(np.median(good))
                source = "curbs"
            elif explicit and 0.5 * width < explicit < 2.25 * width:
                value = explicit
                source = "osm"
            else:
                continue
            # A curb measurement cannot establish new lane, parking or cycling policy.
            # Keep the existing reserved cross-section. Do not squeeze it out to fit an outlier.
            reserved = sum(
                s.get(k) or 0
                for k in ("pl", "pr", "cl", "cr", "shl", "shr", "med", "cbl", "cbr")
            )
            lane = sum(v[2] or 0 for v in s.get("ll") or [] if v[4])
            if value < reserved + lane - 0.12 or abs(value - width) < 0.10:
                continue
            motor[key] = {"w": round(value, 2), "base": width, "source": source}
            if source == "curbs":
                # Where both sides consistently put the axis off the mapped road line,
                # shift the interior toward the curb midpoint. Keep both junction nodes fixed.
                interior = [
                    (d, (v[0] + v[1]) / 2)
                    for d, v in zip(dist, measured)
                    if v is not None and length * 0.17 <= d <= length * 0.83
                ]
                if len(interior) >= 3:
                    along, offset = np.asarray(interior).T
                    shift = np.median(offset)
                    if (
                        abs(shift) >= 0.15
                        and np.ptp(np.percentile(offset, [10, 90])) <= 0.65
                    ):
                        anchors = a + along[[0, -1], None] * tangent + shift * normal
                        motor[key]["axis"] = np.round(
                            np.vstack([a, anchors, b]), 3
                        ).tolist()
            counts["motor_" + source] += 1
            continue
        optics = (
            optical(tiles, mid, normal, width)
            if roads[way].get("surface") in ("concrete", "asphalt", "paving_stones")
            else [None] * len(mid)
        )
        station_rows = []
        for i, survey in enumerate(measured):
            method = "curbs"
            if survey is None and explicit and 0.5 * width < explicit < 2.25 * width:
                survey = (-explicit / 2, explicit / 2)
                method = "osm"
            if survey is None:
                survey = usable(optics, i, 0.65)
                method = "ortho"
            if survey is None:
                station_rows.append(None)
                continue
            station_rows.append(
                [
                    round(float(dist[i]), 2),
                    round(float(survey[0]), 2),
                    round(float(survey[1]), 2),
                    method,
                ]
            )
        # Bridge a single missing station only when the two flanking measurements
        # agree within one aerial pixel on both paved edges.
        original = station_rows.copy()
        for i in range(1, len(original) - 1):
            prev, row, following = original[i - 1 : i + 2]
            if (
                row is None
                and prev
                and following
                and prev[3] == following[3]
                and max(abs(prev[j] - following[j]) for j in (1, 2)) < 0.60
            ):
                station_rows[i] = [
                    round(float(dist[i]), 2),
                    (prev[1] + following[1]) / 2,
                    (prev[2] + following[2]) / 2,
                    prev[3],
                ]
        # Independent isolated estimates cannot change a path. Record only supported runs.
        entries = []
        for i, row in enumerate(station_rows):
            if row and (
                (i and station_rows[i - 1])
                or (i + 1 < len(station_rows) and station_rows[i + 1])
            ):
                entries.append(row)
                counts["station_" + row[3]] += 1
            else:
                entries.append(
                    [round(float(dist[i]), 2), -width / 2, width / 2, "base"]
                )
        if not any(
            r[3] != "base" and max(abs(r[1] + width / 2), abs(r[2] - width / 2)) > 0.11
            for r in entries
        ):
            continue
        paths[key] = {"base": width, "stations": entries}
        counts["paths"] += 1
    stitch(paths, segs)
    payload = {"version": 1, "motor": motor, "paths": paths}
    out = DATA / "golden-gate-park-widths.json.gz"
    publish(
        out,
        gzip.compress(
            json.dumps(
                payload, sort_keys=True, separators=(",", ":"), allow_nan=False
            ).encode(),
            mtime=0,
        ),
    )
    assets = [STREET, DATA / "sf-city.json.gz", DATA / "sf-lots-parks.json.gz"]
    cites = "\n".join(f"{f.relative_to(ROOT)} SHA-256 {digest(f)}" for f in assets)
    credits = "\n".join(f"{n} SHA-256 {h}" for n, h in PIN.items())
    publish(
        out.with_name("golden-gate-park-widths.NOTICE.txt"),
        f"""Golden Gate Park pavement cross-sections, 2026-11-23.
Numerical curb spacings measured from the public SFMTA Right of Way curb service.
Credit: Steph A. Nelson, Manzell Blakeley, Public Works, SFGIS, San Francisco Municipal
Transportation Agency. Public city open-data policy (default PDDL 1.0):
https://media.api.sf.gov/documents/Data_Management_Policy_--_COIT_October_2025.pdf
Source snapshot: {ROW_URL}
City and County of San Francisco, SFMTA Digital Curb, Curb Zones and Primary Policy Category, ODC PDDL 1.0.
https://data.sf.gov/d/atn5-adnf · https://opendatacommons.org/licenses/pddl/1-0/
Pinned geographic query: {CURB_URL}
USDA NAIP California 2022, 60 cm public-domain RGB/NIR, May 18–19. Tile sources:
https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/ca_{Path(TILES[0]).stem}
https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/ca_{Path(TILES[1]).stem}
© OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright
BBBike San Francisco extract from sf-city.NOTICE.txt. OSM PBF SHA-256 {pbf_hash}
{credits}
{cites}
native/tools/build-park-widths.py. City curb lines are mapped curb-zone geometry.
Motor widths are midblock medians. Stable offset curb pairs also shift the interior road axis.
Junction nodes stay at their source positions. Path stations use paired curb edges, explicit OSM widths,
or a neutral paved band between two vegetated verges in the orthoimage. Ambiguous sections
retain the source plan. Imagery limits precision to at least one source pixel.
Lengths/offsets are local ground metres before scaling. Negative/positive offsets use
the left-hand normal (-dz, dx) of the directed street segment. base is the original full width.
{dict(sorted(counts.items()))}
Output SHA-256 {digest(out)}
""",
    )
    print(dict(counts))
    for k in ("sf-street-133856247:0", "sf-street-137812985:1", "sf-street-25176503:1"):
        print(k, motor.get(k) or (paths.get(k) or {}).get("stations", [])[::5])


if __name__ == "__main__":
    main()
