"""Join public-facing OSM shop names to DataSF storefront IDs in the game's metre grid.

Use an EPSG:4326 OSM GeoPackage and a DataSF g8m3-pdis JSON export of active
locations (uniqueid, dba_name). The output includes corroborated OSM names and distinct street-facing trade names at registered locations.
"""
import argparse
import hashlib
import json
import math
import re
import sqlite3
import unicodedata
from collections import defaultdict
from pathlib import Path

from shapely import from_wkb
from shapely.geometry import Point
from shapely.affinity import affine_transform

FOOD = {"restaurant", "cafe", "bar", "pub", "fast_food", "ice_cream", "food_court", "pharmacy"}


def normalize(value):
    value = unicodedata.normalize("NFKD", value.casefold()).replace("&", "and")
    value = "".join(c for c in value if not unicodedata.combining(c))
    value = re.sub(r"\s*#\s*\d+\s*$", "", value)
    value = re.sub(r"\b(?:incorporated|corporation|inc|llc|corp)\.?\s*$", "", value)
    return "".join(c for c in value if c.isalnum())


def mapped_shops(db):
    for table in ("points", "multipolygons"):
        for r in db.execute(f"select * from {table} where name is not null"):
            tags = dict(re.findall(r'"([^"]+)"=>"([^"]*)"', r["other_tags"] or ""))
            tags.update({k: r[k] for k in ("amenity", "shop") if k in r.keys() and r[k]})
            if not tags.get("shop") and tags.get("amenity") not in FOOD:
                continue
            blob = r["geom"]
            offset = 8 + (0, 32, 48, 48, 64)[(blob[3] >> 1) & 7]
            geometry = from_wkb(blob[offset:])
            point = geometry.representative_point()
            if point.is_empty:
                continue
            if table == "points":
                osm = f"node/{r['osm_id']}"
            elif r["osm_way_id"]:
                osm = f"way/{r['osm_way_id']}"
            else:
                osm = f"relation/{r['osm_id']}"
            aliases = [r["name"], *tags.get("alt_name", "").split(";"), tags.get("short_name", "")]
            # A mapped building outline is stronger evidence than a nearby pin.
            # Tolerate the wall setback and differences between the two surveys.
            footprint = None
            if table == "multipolygons":
                footprint = affine_transform(geometry, [88075.7734, 0, 0, -110992.5853,
                                             122.3937 * 88075.7734, 37.7955 * 110992.5853])
            yield osm, r["name"], aliases, (point.x + 122.3937) * 88075.7734, (37.7955 - point.y) * 110992.5853, footprint


TRADE_WORDS = {
    "restaurant": r"restaurant|grill|diner|kitchen|taqueria|pizzeria|sushi|bistro|trattoria|noodle",
    "fast-food": r"subs|pizza|taqueria|burger|sandwich|tacos",
    "cafe": r"cafe|café|coffee|bakery|crepes|tea",
    "bar": r"tavern|pub|saloon|bar|cocktails",
    "grocery": r"grocery|market|grocers",
    "barber": r"barber|barbershop",
    "salon": r"salon|hair|beauty",
    "nails": r"nail|nails",
    "florist": r"florist|floral|flowers",
    "laundry": r"laundromat|laundry|cleaners",
    "hobby": r"books|bookstore|bikes|bicycles|comics|games",
}


def add_registry_signs(assigned, anchors, registry):
    walls = defaultdict(list)
    for anchor in anchors:
        walls[anchor["buildingId"]].append(anchor)
    for anchor in anchors:
        key = anchor["id"]
        pattern = TRADE_WORDS.get(anchor["category"])
        name = (registry.get(key) or "").strip()
        if key in assigned or not pattern or not 3 <= len(name) <= 35:
            continue
        if not re.search(r"\b(" + pattern + r")\b", name, re.I):
            continue
        if re.search(r"\b(llc|inc|corp|corporation|company|group|holdings|enterprises|management|services|properties|catering|commissary)\b|\b[0-9]{3,}\b", name, re.I):
            continue
        if re.search(r"\s[a-z]$",name,re.I) or normalize(name) == normalize(anchor["category"]):
            continue
        if any(other["id"] != key and math.hypot(other["x"]-anchor["x"], other["z"]-anchor["z"]) < 5
               for other in walls[anchor["buildingId"]]):
            continue
        assigned[key] = {"name":name, "source":"DataSF Registered Business Locations"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("geopackage", type=Path)
    parser.add_argument("registry", type=Path)
    parser.add_argument("--tile-dir", type=Path, default=Path("public/tiles/sf"))
    args = parser.parse_args()
    registry = json.loads(args.registry.read_text())
    if isinstance(registry, list):
        registry = {"sf-" + hashlib.sha256(r["uniqueid"].encode()).hexdigest()[:12]: r["dba_name"]
                    for r in registry if r.get("dba_name")}
    by_name = defaultdict(list)
    anchors = json.loads((args.tile_dir / "storefronts.json").read_text())["storefronts"]
    for record in anchors:
        name = normalize(registry.get(record["id"], ""))
        if name:
            by_name[name].append(record)
    matches = []
    with sqlite3.connect(f"file:{args.geopackage}?mode=ro", uri=True) as db:
        db.row_factory = sqlite3.Row
        for osm, name, aliases, x, z, footprint in mapped_shops(db):
            for key in {normalize(alias) for alias in aliases if alias}:
                for anchor in by_name.get(key, []):
                    distance = math.hypot(anchor["x"] - x, anchor["z"] - z)
                    if footprint is not None and footprint.distance(Point(anchor["x"], anchor["z"])) > 5:
                        continue
                    if distance <= 35:
                        matches.append((distance, anchor["id"], osm, name))
    assigned = {}
    used = set()
    for distance, anchor, osm, name in sorted(matches):
        if anchor in assigned or osm in used:
            continue
        assigned[anchor] = {"name": name, "osm": osm}
        used.add(osm)
    add_registry_signs(assigned,anchors,registry)
    out = {"attribution": "© OpenStreetMap contributors (ODbL), joined with San Francisco Registered Business Locations",
           "license": "https://www.openstreetmap.org/copyright", "names": dict(sorted(assigned.items()))}
    dest = args.tile_dir / "storefront-names.json"
    tmp = dest.with_suffix(".tmp")
    tmp.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n")
    tmp.replace(dest)
    print(f"{len(assigned)} named storefronts")


if __name__ == "__main__":
    main()
