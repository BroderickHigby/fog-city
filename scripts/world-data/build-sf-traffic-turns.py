"""Retain the audited local turn restrictions on the packed San Francisco map."""

import argparse
import gzip
import json
import math
from pathlib import Path
from runpy import run_path
import xml.etree.ElementTree as ET


RESTRICTIONS = {
    "6505070": ("no_left_turn", "27669012", "65293779", "417400699"),
    "7474749": ("no_u_turn", "27669012", "65293779", "8918874"),
    "10992750": ("only_straight_on", "543637222", "295485947", "8915111"),
}


def read_source(path):
    nodes = {row[2] for row in RESTRICTIONS.values()}
    ways = {way for _, start, _, end in RESTRICTIONS.values() for way in (start, end)}
    locations, links, found = {}, {}, set()
    with gzip.open(path) as stream:
        events = ET.iterparse(stream, events=("start", "end"))
        _, root = next(events)
        for event, entity in events:
            if event != "end" or entity.tag not in {"node", "way", "relation"}:
                continue
            key = entity.attrib["id"]
            if entity.tag == "node" and key in nodes:
                locations[key] = float(entity.attrib["lat"]), float(entity.attrib["lon"])
            if entity.tag == "way" and key in ways:
                links[key] = {part.attrib["ref"] for part in entity.iterfind("nd")}
            if entity.tag == "relation" and key in RESTRICTIONS:
                restriction, start, via, end = RESTRICTIONS[key]
                tags = {tag.attrib["k"]: tag.attrib["v"] for tag in entity.iterfind("tag")}
                members = {(part.attrib["type"], part.attrib["role"], part.attrib["ref"])
                           for part in entity.iterfind("member")}
                if (tags.get("type") != "restriction" or tags.get("restriction") != restriction
                        or members != {("way", "from", start), ("node", "via", via), ("way", "to", end)}):
                    raise ValueError(f"Unexpected source relation {key}: {members}")
                found.add(key)
            root.clear()
    if found != RESTRICTIONS.keys():
        raise ValueError("Missing audited turn restrictions")
    return locations, links


def generate(path, city):
    positions, links = read_source(path)
    frame, origin = city["meta"]["projection"], city["meta"]["center"]
    ways = {str(road["id"]): list(zip(road["points"][::2], road["points"][1::2])) for road in city["roads"]}
    rows = []
    for relation, (restriction, start, via, end) in RESTRICTIONS.items():
        if not (via in links[start] and via in links[end]):
            raise ValueError(f"Source ways do not both contain node {via}")
        lat, lon = positions[via]
        x = (lon - origin["lon"]) * frame["metersPerDegreeLon"]
        z = (origin["lat"] - lat) * frame["metersPerDegreeLat"]
        shared = set(ways[start]) & set(ways[end])
        near = [point for point in shared if math.dist(point, (x, z)) <= 0.1]
        if len(near) != 1:
            raise ValueError(f"No unique packed junction for {relation}")
        rows.append({"relation": int(relation), "via": int(via), "from": start, "position": near[0],
                     "to": end, "only": restriction == "only_straight_on"})
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("osm", type=Path)
    parser.add_argument("city", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    source = run_path(str(Path(__file__).with_name("build-sf-traffic-stops.py")))
    source["verify"](args.osm, source["OSM_SHA256"])
    source["verify"](args.city, source["CITY_SHA256"])
    with gzip.open(args.city, "rt") as city:
        turns = generate(args.osm, json.load(city))
    rows = ",\n".join(json.dumps(turn, separators=(",", ":")) for turn in turns)
    args.output.write_text('{"version":1,"turns":[\n' + rows + "\n]}\n", encoding="utf-8")


if __name__ == "__main__":
    main()
