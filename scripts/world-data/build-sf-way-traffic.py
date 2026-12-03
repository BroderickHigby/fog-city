"""Build the per-way traffic direction and lanes table from a pinned OpenStreetMap snapshot.

Output (`native/eo-data/data/sf-way-traffic.json.gz`), embedded by eo-data (`way_traffic`):

* `ways`: every drivable way of the packed city (`sf-city.json.gz`) found in
  the snapshot with matching end points, in the packed point order:
  `dir` (`along`, `against` or `both`), `lanes` (the OSM `lanes` tag),
  `f` and `b` (the through lanes the simulation drives along and against the
  points; null where unknown), `bw` (`lanes:both_ways`). The simulation takes
  its direction from here, and its lanes where `f` and `b` are given.
* `segments`: the drawn street segments (`street-city.json.gz`) of the ways
  whose direction the table changes: the corrected `ow` in the
  segment's own point order and each layout lane's `[dir, role]`, by the
  segment's unique key `k`.

Rules, from the OSM tags only (nothing city-specific):

* `oneway=yes|true|1` runs along the OSM node order, `-1|reverse` against it,
  `no|false|0` both ways; no tag means both ways, except `junction=roundabout|
  circular` and `highway=motorway`, which imply `yes`. Other values
  (`reversible`, `alternating`) leave the way out.
* The simulation's through lanes per direction (`f`, `b`) are the drawn
  layout's through lanes, after the direction corrections below, so traffic
  drives the lanes the streets paint (the drawn layouts follow
  `lanes:forward/backward` except on ways edited after the export; a lane
  count taken from a later snapshot would leave a painted lane without
  traffic or traffic without a painted lane). The length of road each count
  covers decides between a way's segments. A way the drawn file gives no
  through lane takes a two-way split from `lanes:forward` and
  `lanes:backward`, failing those from `lanes` less `lanes:both_ways` split
  evenly when it divides by two; else null (the packed value stands).
* A drawn segment made one-way turns its motor lanes into through lanes of
  that direction; made two-way, a single lane becomes `shared-bidirectional`
  and several are split by lateral position, lanes along the segment on the
  negative-lateral side as in every two-way segment of the drawn file.

usage: python3 -I build-sf-way-traffic.py <SanFrancisco.osm.gz> <sf-city.json.gz> <street-city.json.gz> <native/eo-data/data/sf-way-traffic.json.gz>
"""

import argparse
import collections
import gzip
import hashlib
import json
import math
from pathlib import Path
from runpy import run_path

OSM_SHA256 = "adf13b0a70df1c2d0134bf305a52d7589f0e8cd2d9ef3a06646102e60346c7ef"
OSM_URL = "https://download.bbbike.org/osm/bbbike/SanFrancisco/SanFrancisco.osm.gz"
OSM_LAST_MODIFIED = "2026-11-29T04:16:52Z"
CITY_SHA256 = "f1f41c398c24f6636c593a1aefb14e8e4d016b0a800d8f81d0fe7ad522639f1d"
STREET_SHA256 = "968d5eeff9caa95be60cf9aeffdefd3132d83cb8f5bc5b80d9c5d070105ce4e0"
MIN_SEGMENT_SPAN_M = 1.0

compare = run_path(str(Path(__file__).with_name("compare-osm-way-tags.py")))
END_MATCH_M = compare["END_MATCH_M"]
count, osm_direction, read_ways, read_nodes = compare["count"], compare["osm_direction"], compare["read_ways"], compare["read_nodes"]
cumulative, arc_of, sha256 = compare["cumulative"], compare["arc_of"], compare["sha256"]


def verify(path, expected):
    if sha256(path) != expected:
        raise ValueError(f"{path} does not match its recorded SHA-256")


def way_rows(city, osm):
    """The `ways` rows and, per way id, its points and cumulative lengths."""
    meta = city["meta"]
    frame, origin = meta["projection"], meta["center"]
    to_xz = lambda lat, lon: ((lon - origin["lon"]) * frame["metersPerDegreeLon"],
                              (origin["lat"] - lat) * frame["metersPerDegreeLat"])
    roads = {str(r["id"]): r for r in city["roads"] if r["highway"] in compare["VEHICLE"] and len(r["points"]) >= 4}
    ways = read_ways(osm, set(roads))
    wanted = {n for w in ways.values() if w["ends"] for n in w["ends"]} | {w["second"] for w in ways.values() if w["second"]}
    nodes = read_nodes(osm, wanted)
    rows, geometry, skipped = {}, {}, collections.Counter()
    for wid, road in roads.items():
        way = ways.get(wid)
        if way is None:
            skipped["missing from the snapshot"] += 1
            continue
        pts = list(zip(road["points"][::2], road["points"][1::2]))
        cum = cumulative(pts)
        a, b = (nodes.get(n) for n in way["ends"])
        a, b = to_xz(*a), to_xz(*b)
        second = nodes.get(way["second"]) if way["second"] else None
        if second and math.dist(pts[0], pts[-1]) <= END_MATCH_M and math.dist(pts[0], a) <= END_MATCH_M:
            reversed_ = arc_of(pts, cum, to_xz(*second)) > cum[-1] / 2
        else:
            same = math.dist(pts[0], a) + math.dist(pts[-1], b)
            swapped = math.dist(pts[0], b) + math.dist(pts[-1], a)
            if min(same, swapped) > END_MATCH_M or a == b:
                skipped["end points do not match"] += 1
                continue
            reversed_ = swapped < same
        direction = osm_direction(way["tags"]).replace(" (implied)", "")
        if direction.startswith("unusual"):
            skipped[f"oneway {direction[len('unusual: '):]}"] += 1
            continue
        if reversed_ and direction != "both":
            direction = "against" if direction == "along" else "along"
        tags = way["tags"]
        lanes, bw = count(tags.get("lanes")), count(tags.get("lanes:both_ways"))
        f = b = None
        if direction == "both":
            fw, bk = count(tags.get("lanes:forward")), count(tags.get("lanes:backward"))
            if fw and bk:
                f, b = (bk, fw) if reversed_ else (fw, bk)
            elif lanes and bw is not None and lanes > bw and (lanes - bw) % 2 == 0:
                f = b = (lanes - bw) // 2
        rows[wid] = {"id": wid, "dir": direction, "lanes": lanes, "f": f, "b": b, "bw": bw}
        geometry[wid] = (pts, cum)
    return rows, geometry, skipped


def segment_rows(street, rows, geometry, packed):
    """Drawn segments of the ways whose direction the table changes, corrected.

    The drawn file and the packed city came from one exporter and agree on every
    way's direction, so a segment drawn one-way shows its own orientation: drawn
    `increasing` on a way packed `along` runs along the way. A segment drawn
    two-way is oriented by where its end points fall along the way, and left
    as it is when they fall within `MIN_SEGMENT_SPAN_M` of each other.
    """
    out, counts = [], collections.Counter()
    keys = collections.Counter(seg.get("k") for seg in street["segments"])
    for seg in street["segments"]:
        sid = seg.get("sid", "")
        wid = sid[len("sf-street-"):] if sid.startswith("sf-street-") else None
        row = rows.get(wid)
        if row is None or row["dir"] == packed[wid]:
            continue
        if not seg.get("k") or keys[seg["k"]] != 1:
            raise ValueError(f"drawn segment key {seg.get('k')} is missing or not unique")
        pts, cum = geometry[wid]
        sp = list(zip(seg["p"][::2], seg["p"][1::2]))
        if len(sp) < 2:
            continue
        if seg["ow"] in ("increasing", "decreasing") and packed[wid] in ("along", "against"):
            along_way = (packed[wid] == "along") == (seg["ow"] == "increasing")
        else:
            if math.dist(pts[0], pts[-1]) < 1.0 and cum[-1] > 2 * END_MATCH_M:
                step = arc_of(pts, cum, sp[1]) - arc_of(pts, cum, sp[0])
                step = -step if abs(step) > cum[-1] / 2 else step
            else:
                step = arc_of(pts, cum, sp[-1]) - arc_of(pts, cum, sp[0])
            if abs(step) < MIN_SEGMENT_SPAN_M:
                counts["left as drawn: orientation undetermined"] += 1
                continue
            along_way = step > 0
        if row["dir"] == "both":
            want = "both"
        else:
            want = "increasing" if (row["dir"] == "along") == along_way else "decreasing"
        if seg["ow"] == want:
            continue
        layout = [list(lane) for lane in seg.get("ll") or []]
        moving = sorted((i for i, lane in enumerate(layout)
                         if lane[4] == 1 and lane[1] in ("through", "shared-bidirectional")),
                        key=lambda i: layout[i][3])
        if want != "both":
            for i in moving:
                layout[i][0], layout[i][1] = (1 if want == "increasing" else -1), "through"
        elif len(moving) == 1:
            layout[moving[0]][0], layout[moving[0]][1] = 0, "shared-bidirectional"
        elif moving:
            f, b = (row["f"], row["b"]) if along_way else (row["b"], row["f"])
            ahead = f if f is not None and b is not None and f + b == len(moving) else (len(moving) + 1) // 2
            for k, i in enumerate(moving):
                layout[i][0], layout[i][1] = (1 if k < ahead else -1), "through"
        counts[f"{seg['ow']} -> {want}"] += 1
        out.append({"k": seg["k"], "ow": want, "ll": [[lane[0], lane[1]] for lane in layout]})
    out.sort(key=lambda r: r["k"])
    return out, counts


def orientation(seg, pts, cum, packed_dir):
    """Does a drawn segment run along its way's points? None if undetermined."""
    sp = list(zip(seg["p"][::2], seg["p"][1::2]))
    if len(sp) < 2:
        return None
    if seg["ow"] in ("increasing", "decreasing") and packed_dir in ("along", "against"):
        return (packed_dir == "along") == (seg["ow"] == "increasing")
    if math.dist(pts[0], pts[-1]) < 1.0 and cum[-1] > 2 * END_MATCH_M:
        step = arc_of(pts, cum, sp[1]) - arc_of(pts, cum, sp[0])
        step = -step if abs(step) > cum[-1] / 2 else step
    else:
        step = arc_of(pts, cum, sp[-1]) - arc_of(pts, cum, sp[0])
    return None if abs(step) < MIN_SEGMENT_SPAN_M else step > 0


def drawn_lanes(street, rows, geometry, packed, corrected):
    """Each way's through lanes along and against its points, as drawn (after
    the direction corrections): the count covering the most drawn length."""
    tally = collections.defaultdict(collections.Counter)
    for seg in street["segments"]:
        sid = seg.get("sid", "")
        wid = sid[len("sf-street-"):] if sid.startswith("sf-street-") else None
        if wid not in rows or not seg.get("ll"):
            continue
        pts, cum = geometry[wid]
        fix = corrected.get(seg["k"])
        along = orientation(seg, pts, cum, packed[wid])
        if along is None:
            continue
        layout = [(d, role, lane[4]) for lane, (d, role) in zip(seg["ll"], fix["ll"])] if fix else [(l[0], l[1], l[4]) for l in seg["ll"]]
        through = [d for d, role, motor in layout if motor == 1 and role == "through" and d in (1, -1)]
        if not through:
            continue
        inc, dec = through.count(1), through.count(-1)
        sp = list(zip(seg["p"][::2], seg["p"][1::2]))
        length = sum(math.dist(a, b) for a, b in zip(sp, sp[1:]))
        tally[wid][(inc, dec) if along else (dec, inc)] += length
    return {wid: max(c.items(), key=lambda kv: (kv[1], kv[0]))[0] for wid, c in tally.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("osm", type=Path)
    parser.add_argument("city", type=Path)
    parser.add_argument("street", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    verify(args.osm, OSM_SHA256)
    verify(args.city, CITY_SHA256)
    verify(args.street, STREET_SHA256)
    with gzip.open(args.city, "rt") as stream:
        city = json.load(stream)
    with gzip.open(args.street, "rt") as stream:
        street = json.load(stream)
    rows, geometry, skipped = way_rows(city, args.osm)
    packed = {str(r["id"]): {True: "along", -1: "against", False: "both"}.get(r["oneway"]) for r in city["roads"]}
    segments, changes = segment_rows(street, rows, geometry, packed)
    drawn = drawn_lanes(street, rows, geometry, packed, {r["k"]: r for r in segments})
    sources = collections.Counter()
    for wid, row in rows.items():
        f, b = drawn.get(wid, (None, None))
        if f is not None and (row["dir"] != "along" or b == 0) and (row["dir"] != "against" or f == 0) \
                and (row["dir"] != "both" or (f > 0 and b > 0)):
            row["f"], row["b"] = f, b
            sources["drawn layout"] += 1
        elif row["f"] is not None:
            sources["OSM per-direction tags"] += 1
        else:
            sources["none (packed value)"] += 1
    print(f"lanes per direction from: {dict(sources)}")
    dirs = collections.Counter(r["dir"] for r in rows.values())
    split = sum(1 for r in rows.values() if r["dir"] == "both" and r["f"] is not None)
    print(f"{len(rows)} ways: {dict(dirs)}; {split} two-way ways with a per-direction split")
    print(f"left out: {dict(skipped)}")
    print(f"{len(segments)} drawn segments corrected: {dict(changes)}")
    header = {"version": 1, "osm": {"url": OSM_URL, "lastModified": OSM_LAST_MODIFIED, "sha256": OSM_SHA256},
              "city": {"sha256": CITY_SHA256}, "street": {"sha256": STREET_SHA256}}
    lines = ['{"version":1,"source":' + json.dumps({k: v for k, v in header.items() if k != "version"}, separators=(",", ":")) + ',"ways":[']
    ordered = sorted(rows.values(), key=lambda r: int(r["id"]))
    lines += [json.dumps(r, separators=(",", ":")) + ("," if i + 1 < len(ordered) else "") for i, r in enumerate(ordered)]
    lines.append('],"segments":[')
    lines += [json.dumps(r, separators=(",", ":")) + ("," if i + 1 < len(segments) else "") for i, r in enumerate(segments)]
    lines.append("]}")
    text = ("\n".join(lines) + "\n").encode("utf-8")
    # A fixed gzip header (no name, mtime 0) keeps the output byte-identical across runs.
    with args.output.open("wb") as raw, gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0, compresslevel=9) as stream:
        stream.write(text)
    print(f"{hashlib.sha256(text).hexdigest()}  {args.output.name} (uncompressed JSON)")
    print(f"{sha256(args.output)}  {args.output}")


if __name__ == "__main__":
    main()
