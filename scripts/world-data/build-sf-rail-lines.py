"""Say which passenger line each running rail way of sf-city.json.gz carries.

The city file's `railWays` carry each OSM way's id, `railway` value, `service`
and `usage`, but not the line it carries: a `tram` way may be a streetcar track
or a cable car's, and a `rail` way Caltrain's main line or a freight lead. The
pause map draws each line in its own colour, so this table gives each running
way (no `service` value: not a yard, siding, spur or crossover) its line:

  bart        a way of a `route=subway` relation whose network is BART
  muni_metro  a way of a `route=light_rail` relation whose network is Muni
  cable_car   a way of a `route=tram` Muni relation named as a cable car line
  streetcar   a way of any other `route=tram` Muni relation (the E and F lines)
  caltrain    a way of a `route=train` relation whose network is Caltrain

`from` says how: `route` (the way is a member of that line's route relation), or
`joined` (a running way of the same `railway` value in no route relation that
shares an end with a way of that line, repeated until nothing changes: the
pieces the relations skip, such as a terminal's platform tracks). A way that
joins two lines, or none, is left out, as are `usage=industrial` and
`usage=military` ways and the `funicular` ways. No names are carried.

Source: the pinned BBBike San Francisco OSM XML extract (ODbL 1.0), by default
external/osm/SanFrancisco.osm.gz (`--osm PATH` overrides), and the pinned city
file. Writes native/eo-landmarks/data/sf-rail-lines.json and its NOTICE (the
landmarks crate compiles the table in, as it does sf-rail-tunnels.json).

  python3 scripts/world-data/build-sf-rail-lines.py [--osm PATH]
"""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import xml.etree.ElementTree as ET

VERSION = "sf-rail-lines-v1"
OSM_SHA256 = "adf13b0a70df1c2d0134bf305a52d7589f0e8cd2d9ef3a06646102e60346c7ef"
OSM_URL = "https://download.bbbike.org/osm/bbbike/SanFrancisco/SanFrancisco.osm.gz"
CITY_SHA256 = "f1f41c398c24f6636c593a1aefb14e8e4d016b0a800d8f81d0fe7ad522639f1d"
root = Path(__file__).resolve().parents[2]
out_dir = root / "native/eo-landmarks/data"
city_path = root / "public/data/sf/sf-city.json.gz"
LINES = ["bart", "muni_metro", "cable_car", "streetcar", "caltrain"]
# the city file's `railway` value each line's ways may have
RAILWAY = {"bart": {"subway"}, "muni_metro": {"light_rail"}, "cable_car": {"tram"}, "streetcar": {"tram"}, "caltrain": {"rail"}}
NOT_PASSENGER = {"industrial", "military"}


def sha256(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def line_of(t):
    """The line a route relation's tags name, or None."""
    if t.get("type") != "route":
        return None
    route, network, name = t.get("route"), t.get("network", ""), t.get("name", "")
    if route == "subway" and "BART" in network:
        return "bart"
    if route == "light_rail" and "Muni" in network:
        return "muni_metro"
    if route == "tram" and "Muni" in network:
        return "cable_car" if "Cable Car" in name else "streetcar"
    if route == "train" and "Caltrain" in network:
        return "caltrain"
    return None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--osm", type=Path, default=root / "external/osm/SanFrancisco.osm.gz")
    args = ap.parse_args()
    digest = sha256(args.osm)
    assert digest == OSM_SHA256, f"{args.osm}: SHA-256 {digest} is not the pinned {OSM_SHA256}"
    city_digest = sha256(city_path)
    assert city_digest == CITY_SHA256, f"{city_path}: SHA-256 {city_digest} is not the pinned {CITY_SHA256}"
    with gzip.open(city_path) as f:
        city = json.load(f)
    running = {
        w["id"]: w
        for w in city["railWays"]
        if not w.get("service") and w.get("usage") not in NOT_PASSENGER and w["railway"] != "funicular" and len(w["points"]) >= 4
    }

    members = {}  # way id -> set of lines whose route relations hold it
    with gzip.open(args.osm) as stream:
        for _, el in ET.iterparse(stream, events=("end",)):
            if el.tag == "relation":
                t = {c.attrib["k"]: c.attrib["v"] for c in el.iterfind("tag")}
                line = line_of(t)
                if line:
                    for m in el.iterfind("member"):
                        wid = int(m.attrib["ref"])
                        if m.attrib["type"] == "way" and wid in running and running[wid]["railway"] in RAILWAY[line]:
                            members.setdefault(wid, set()).add(line)
                el.clear()
            elif el.tag in ("node", "way"):
                el.clear()

    line, via = {}, {}
    for wid, lines in members.items():
        if len(lines) == 1:
            line[wid] = next(iter(lines))
            via[wid] = "route"

    def ends(w):
        p = w["points"]
        return [(round(p[0], 2), round(p[1], 2)), (round(p[-2], 2), round(p[-1], 2))]

    # the ways in no relation take the line of the ways they join, until nothing changes
    while True:
        at = {}
        for wid, l in line.items():
            for e in ends(running[wid]):
                at.setdefault(e, set()).add(l)
        grew = False
        for wid, w in running.items():
            if wid in line or wid in members:
                continue
            touching = set().union(*(at.get(e, set()) for e in ends(w)))
            touching = {l for l in touching if w["railway"] in RAILWAY[l]}
            if len(touching) == 1:
                line[wid] = next(iter(touching))
                via[wid] = "joined"
                grew = True
        if not grew:
            break

    ways = [[wid, running[wid]["railway"], line[wid], via[wid]] for wid in sorted(line)]
    left = sorted(set(running) - set(line))
    doc = {
        "version": VERSION,
        "source": {"osm": OSM_URL, "sha256": OSM_SHA256, "city": "public/data/sf/sf-city.json.gz", "citySha256": CITY_SHA256},
        "fields": [
            "OSM way id (sf-city railWays id)",
            "railway (city file value)",
            "line (" + " | ".join(LINES) + ")",
            "from (route: a member of the line's route relation; joined: shares an end with a way of the line)",
        ],
        "ways": ways,
        "leftOut": left,
    }
    target = out_dir / "sf-rail-lines.json"
    target.write_text(json.dumps(doc, separators=(",", ":")) + "\n")
    out_sha = sha256(target)
    by = {l: [0, 0] for l in LINES}
    for w in ways:
        by[w[2]][0 if w[3] == "route" else 1] += 1
    (out_dir / "sf-rail-lines.NOTICE.txt").write_text(
        "sf-rail-lines.json - the passenger line each running San Francisco rail way carries\n\n"
        "Contains information from OpenStreetMap, which is made available here under the\n"
        "Open Database License (ODbL) 1.0: https://opendatacommons.org/licenses/odbl/1-0/\n"
        "© OpenStreetMap contributors - https://www.openstreetmap.org/copyright\n\n"
        f"Source extract: {OSM_URL}\n"
        f"Source sha256:  {OSM_SHA256}\n"
        f"City file:      public/data/sf/sf-city.json.gz (sha256 {CITY_SHA256})\n"
        f"Produced by:    scripts/world-data/build-sf-rail-lines.py ({VERSION})\n"
        f"Output sha256:  {out_sha} (sf-rail-lines.json)\n\n"
        "This file is a Derivative Database of OpenStreetMap: for the running rail ways listed in\n"
        "sf-city.json.gz railWays (no service value; not industrial, military or funicular), the line\n"
        "named by the BART, Muni and Caltrain route relations that hold them, or by the ways they join.\n"
        "No names or geometry are carried. Any public use must keep this attribution and share\n"
        "derivative databases under the ODbL.\n\n"
        f"Kept: {len(ways)} of {len(running)} running city rail ways ("
        + ", ".join(f"{l} {r}+{j}" for l, (r, j) in by.items())
        + f", route+joined); {len(left)} left out.\n"
    )
    print(f"{target.relative_to(root)}: {len(ways)} of {len(running)} running ways, {len(left)} left out, sha256 {out_sha}")
    for l, (r, j) in by.items():
        print(f"  {l}: {r} by route, {j} joined")


if __name__ == "__main__":
    main()
