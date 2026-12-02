"""Compare the packed road direction and lanes with an OpenStreetMap XML snapshot.

Reads every drivable way of the sim's packed city (`sf-city.json.gz`, field
`oneway` and `lanes`) and of the drawn streets (`street-city.json.gz`, fields
`ow` and the lane layout `ll`), and the same way in an OSM XML extract (tags
`oneway`, `junction`, `highway`, `lanes`, `lanes:forward`, `lanes:backward`,
`lanes:both_ways`, and the positions of its end nodes). Writes a JSON report:
per mismatch kind the ways, each with its OSM version and timestamp, so an edit
made after the packed files were generated can be told from a packing error.

Only standard OSM tags are read; nothing is specific to one city.

usage: python3 -I compare-osm-way-tags.py <extract.osm.gz> <sf-city.json.gz> <street-city.json.gz> <report.json>
"""

import argparse
import collections
import gzip
import hashlib
import json
import math
from pathlib import Path
import xml.etree.ElementTree as ET

VEHICLE = {
    "motorway", "trunk", "primary", "secondary", "tertiary", "unclassified", "residential", "service",
    "living_street", "motorway_link", "trunk_link", "primary_link", "secondary_link", "tertiary_link",
    "residential_link",
}
TAGS = ("oneway", "junction", "highway", "lanes", "lanes:forward", "lanes:backward", "lanes:both_ways")
END_MATCH_M = 15.0


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def count(value):
    try:
        n = int(float(value))
    except (TypeError, ValueError):
        return None
    return n if n >= 0 else None


def osm_direction(tags):
    """Direction along the OSM node order: along, against, both, or the raw unusual value."""
    value = tags.get("oneway")
    if value in ("yes", "true", "1"):
        return "along"
    if value in ("-1", "reverse"):
        return "against"
    if value in ("no", "false", "0"):
        return "both"
    if value is None:
        implied = tags.get("junction") in ("roundabout", "circular") or tags.get("highway") == "motorway"
        return "along (implied)" if implied else "both"
    return f"unusual: {value}"


def read_ways(osm, wanted):
    ways = {}
    with gzip.open(osm) as stream:
        events = ET.iterparse(stream, events=("start", "end"))
        _, root = next(events)
        for event, entity in events:
            if event != "end":
                continue
            if entity.tag == "way" and entity.attrib["id"] in wanted:
                refs = [nd.attrib["ref"] for nd in entity.iterfind("nd")]
                tags = {t.attrib["k"]: t.attrib["v"] for t in entity.iterfind("tag")}
                ways[entity.attrib["id"]] = {
                    "version": int(entity.attrib.get("version", 0)),
                    "timestamp": entity.attrib.get("timestamp", ""),
                    "ends": (refs[0], refs[-1]) if refs else None,
                    # A closed way's end nodes coincide; its second node gives the direction.
                    "second": refs[1] if len(refs) > 2 and refs[0] == refs[-1] else None,
                    "tags": {k: tags[k] for k in TAGS if k in tags},
                }
            if entity.tag == "relation":
                break
            if entity.tag in ("node", "way"):
                root.clear()
    return ways


def read_nodes(osm, wanted):
    nodes = {}
    with gzip.open(osm) as stream:
        events = ET.iterparse(stream, events=("start", "end"))
        _, root = next(events)
        for event, entity in events:
            if event != "end":
                continue
            if entity.tag == "node":
                if entity.attrib["id"] in wanted:
                    nodes[entity.attrib["id"]] = (float(entity.attrib["lat"]), float(entity.attrib["lon"]))
                root.clear()
            elif entity.tag in ("way", "relation"):
                break
    return nodes


def cumulative(points):
    out = [0.0]
    for a, b in zip(points, points[1:]):
        out.append(out[-1] + math.dist(a, b))
    return out


def arc_of(points, cum, p):
    """Arc length along `points` of the point nearest `p`."""
    best = (float("inf"), 0.0)
    for k, (a, b) in enumerate(zip(points, points[1:])):
        dx, dz = b[0] - a[0], b[1] - a[1]
        length2 = dx * dx + dz * dz or 1e-12
        t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / length2))
        d = math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1])
        if d < best[0]:
            best = (d, cum[k] + t * (cum[k + 1] - cum[k]))
    return best[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("osm", type=Path)
    parser.add_argument("city", type=Path)
    parser.add_argument("street", type=Path)
    parser.add_argument("report", type=Path)
    args = parser.parse_args()

    with gzip.open(args.city, "rt") as stream:
        city = json.load(stream)
    with gzip.open(args.street, "rt") as stream:
        street = json.load(stream)
    meta = city["meta"]
    frame, origin = meta["projection"], meta["center"]
    to_xz = lambda lat, lon: ((lon - origin["lon"]) * frame["metersPerDegreeLon"],
                              (origin["lat"] - lat) * frame["metersPerDegreeLat"])
    roads = {str(r["id"]): r for r in city["roads"] if r["highway"] in VEHICLE and len(r["points"]) >= 4}
    print(f"{len(roads)} drivable ways in the packed city")

    ways = read_ways(args.osm, set(roads))
    print(f"{len(ways)} of them in the OSM extract")
    ends = {n for w in ways.values() if w["ends"] for n in w["ends"]}
    ends |= {w["second"] for w in ways.values() if w["second"]}
    nodes = read_nodes(args.osm, ends)
    print(f"{len(nodes)} of {len(ends)} end nodes located")

    # Drawn segments by way, each with its direction and through lanes in the way's point order.
    drawn = collections.defaultdict(list)
    for seg in street["segments"]:
        sid = seg.get("sid", "")
        if sid.startswith("sf-street-") and sid[len("sf-street-"):] in roads:
            drawn[sid[len("sf-street-"):]].append(seg)

    rows = {}
    for wid, road in roads.items():
        pts = list(zip(road["points"][::2], road["points"][1::2]))
        row = {"name": road["name"], "highway": road["highway"]}
        packed_dir = {True: "along", -1: "against", False: "both"}.get(road["oneway"], f"unusual: {road['oneway']}")
        row["packed"] = packed_dir
        lanes = count(road.get("lanes"))
        if packed_dir == "along":
            row["packed_split"] = [lanes or 1, 0]
        elif packed_dir == "against":
            row["packed_split"] = [0, lanes or 1]
        else:
            n = lanes or 2
            row["packed_split"] = [(n + 1) // 2, max(n // 2, 1)]
        # Drawn direction and through lanes, mapped to the way's order.
        cum = cumulative(pts)
        drawn_dirs, drawn_split, drawn_turn = set(), None, 0
        for seg in drawn.get(wid, []):
            sp = seg.get("p") or seg.get("pts")
            sp = [tuple(q) for q in sp] if sp and isinstance(sp[0], list) else list(zip(sp[::2], sp[1::2])) if sp else []
            if len(sp) >= 2:
                if math.dist(pts[0], pts[-1]) < 1.0 and cum[-1] > 2 * END_MATCH_M:
                    # A closed way: the segment's first step, wrapped round the loop.
                    step = arc_of(pts, cum, sp[1]) - arc_of(pts, cum, sp[0])
                    if abs(step) > cum[-1] / 2:
                        step = -step
                    along_way = step >= 0
                else:
                    along_way = arc_of(pts, cum, sp[0]) <= arc_of(pts, cum, sp[-1])
            else:
                along_way = True
            ow = {"increasing": "along", "decreasing": "against", "both": "both"}.get(seg["ow"], seg["ow"])
            if not along_way and ow in ("along", "against"):
                ow = "against" if ow == "along" else "along"
            drawn_dirs.add(ow)
            if drawn_split is None and seg.get("ll"):
                through = [l for l in seg["ll"] if l[4] == 1 and l[1] == "through"]
                f = sum(1 for l in through if l[0] == 1)
                b = sum(1 for l in through if l[0] == -1)
                drawn_split = [f, b] if along_way else [b, f]
                drawn_turn = sum(1 for l in seg["ll"] if l[1] == "center-turn")
        row["drawn"] = sorted(drawn_dirs)
        row["drawn_split"] = drawn_split
        row["drawn_centre_turn"] = drawn_turn

        way = ways.get(wid)
        if way is None:
            row["osm"] = "missing from extract"
            rows[wid] = row
            continue
        row["osm_version"], row["osm_timestamp"] = way["version"], way["timestamp"]
        row["osm_tags"] = way["tags"]
        a, b = (nodes.get(n) for n in way["ends"])
        if not (a and b):
            row["osm"] = "end nodes not in extract"
            rows[wid] = row
            continue
        a, b = to_xz(*a), to_xz(*b)
        same = math.dist(pts[0], a) + math.dist(pts[-1], b)
        swapped = math.dist(pts[0], b) + math.dist(pts[-1], a)
        row["end_match_m"] = round(min(same, swapped), 2)
        second = nodes.get(way["second"]) if way["second"] else None
        if second and math.dist(pts[0], pts[-1]) <= END_MATCH_M and math.dist(pts[0], a) <= END_MATCH_M:
            # Closed both here and in OSM from the same node: is OSM's second node
            # near the start of our points (same order) or near their end?
            s = arc_of(pts, cum, to_xz(*second))
            reversed_ = s > cum[-1] / 2
            row["closed_way"] = True
        elif min(same, swapped) > END_MATCH_M or a == b:
            row["osm"] = "point order not matched"
            rows[wid] = row
            continue
        else:
            reversed_ = swapped < same
        direction = osm_direction(way["tags"])
        if reversed_ and direction.startswith("along"):
            direction = direction.replace("along", "against")
        elif reversed_ and direction == "against":
            direction = "along"
        row["osm"] = direction
        row["osm_reversed_order"] = reversed_
        fwd, bwd = count(way["tags"].get("lanes:forward")), count(way["tags"].get("lanes:backward"))
        if reversed_:
            fwd, bwd = bwd, fwd
        row["osm_split"] = [fwd, bwd] if fwd is not None and bwd is not None else None
        row["osm_both_ways"] = count(way["tags"].get("lanes:both_ways"))
        rows[wid] = row

    base = lambda d: d.replace(" (implied)", "") if isinstance(d, str) else d
    kinds = collections.defaultdict(list)
    for wid, row in rows.items():
        osm = row["osm"]
        if osm in ("missing from extract", "end nodes not in extract", "point order not matched"):
            kinds[f"not compared: {osm}"].append(wid)
            continue
        if osm.startswith("unusual"):
            kinds[f"not compared: OSM oneway {osm}"].append(wid)
            continue
        if row["packed"] != base(osm):
            kinds[f"sim direction: packed {row['packed']}, OSM {osm}"].append(wid)
        if row["drawn"] and row["drawn"] != [base(osm)]:
            kinds[f"drawn direction: drawn {'/'.join(row['drawn'])}, OSM {osm}"].append(wid)
        if base(osm) == "both" and row["osm_split"]:
            if row["packed_split"] != row["osm_split"]:
                kinds["sim two-way split differs from OSM lanes:forward/backward"].append(wid)
            if row["drawn_split"] is not None and row["drawn_split"] != row["osm_split"]:
                kinds["drawn two-way split differs from OSM lanes:forward/backward"].append(wid)

    generated = meta.get("generatedAt", "")
    summary = {}
    print(f"{'ways':>6}  {'OSM version before 2026':>23}  kind")
    for kind, ids in sorted(kinds.items()):
        later = sum(1 for w in ids if rows[w].get("osm_timestamp", "") > generated)
        old = sum(1 for w in ids if "" < rows[w].get("osm_timestamp", "") < "2026-01-01")
        classes = collections.Counter(rows[w]["highway"] for w in ids)
        summary[kind] = {"ways": len(ids), "osm_edited_after_packing": later, "osm_version_before_2026": old,
                         "by_class": dict(classes.most_common())}
        print(f"{len(ids):6d}  {old:23d}  {kind}  (edited after {generated[:10]}: {later})")
    report = {
        "inputs": {
            "osm": {"path": args.osm.name, "sha256": sha256(args.osm)},
            "city": {"path": args.city.name, "sha256": sha256(args.city), "generatedAt": generated},
            "street": {"path": args.street.name, "sha256": sha256(args.street)},
        },
        "drivable_ways": len(roads),
        "summary": summary,
        "ways": {kind: [dict(rows[w], way=w) for w in sorted(ids, key=int)] for kind, ids in sorted(kinds.items())},
    }
    args.report.write_text(json.dumps(report, indent=1, ensure_ascii=False) + "\n")
    print(f"Report: {args.report}")


if __name__ == "__main__":
    main()
