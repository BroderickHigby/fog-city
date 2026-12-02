#!/usr/bin/env python3
"""Extract Conservatory Valley beds, stair and landings. Python 3.12, osmium
4.3.2, numpy 2.2.6 and rasterio 1.4.3. Download the two sources outside Git.
"""

import argparse
import gzip
import hashlib
import json
import math
from pathlib import Path
import struct

import numpy as np
import osmium
import rasterio
from rasterio.warp import transform

DATA = Path(__file__).resolve().parents[2] / "public/data/sf"
OSM_HASH = "cfccab232942ae8bfea5933704361ea6011817b913a00f5c74294896791b22cd"
NAIP_HASH = "a3bb422c3d19065933df1220ef698bb5360fd6901f9599ec8a8f172ba48ff057"
BED_IDS = {1168983830, *range(1168986284, 1168986308)}
STAIR_ID = 867911035
UPPER_ID, LOWER_ID = 867911034, 1168981589
PIXEL = 0.6


def checked(path, digest):
    with path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != digest:
            raise ValueError(f"unexpected snapshot {path.name}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("osm_extract", type=Path)
    parser.add_argument("naip_tile", type=Path)
    args = parser.parse_args()
    checked(args.osm_extract, OSM_HASH)
    checked(args.naip_tile, NAIP_HASH)
    with gzip.open(DATA / "sf-elevation.bin.gz", "rb") as stream:
        assert stream.read(4) == b"EOEL"
        frame = json.loads(stream.read(struct.unpack("<I", stream.read(4))[0]))
    lat, lon = frame["center"]["lat"], frame["center"]["lon"]
    mx = frame["projection"]["metersPerDegreeLon"]
    mz = frame["projection"]["metersPerDegreeLat"]

    beds, ways = {}, {}
    for way in osmium.FileProcessor(args.osm_extract).with_locations():
        if not way.is_way() or way.id not in BED_IDS | {STAIR_ID, UPPER_ID, LOWER_ID}:
            continue
        points = [
            [round((n.lon - lon) * mx, 2), round((lat - n.lat) * mz, 2)]
            for n in way.nodes
        ]
        if way.id in BED_IDS:
            if not way.is_closed() or way.tags.get("landuse") != "flowerbed":
                raise ValueError(f"flowerbed {way.id} changed")
            beds[way.id] = points[:-1]
        else:
            ways[way.id] = (points, dict(way.tags))
    if beds.keys() != BED_IDS:
        raise ValueError("incomplete flowerbed geometry")
    ends, tags = ways[STAIR_ID]
    if tags["incline"] != "up" or tags["surface"] != "paving_stones" or len(ends) != 2:
        raise ValueError("stair direction or finish changed")
    bottom, top = map(np.array, ends)
    axis = (top - bottom) / np.linalg.norm(top - bottom)
    across = np.array([-axis[1], axis[0]])
    offsets = np.arange(-30, 31) * PIXEL

    # Stop the paved aprons at the surveyed edges of their transverse walks.
    # Coplanar surfaces at these junctions cause flicker from walking height.
    city_path = DATA / "sf-city.json.gz"
    plan_path = DATA.parents[2] / "native/eo-street/data/street-city.json.gz"
    city = json.loads(gzip.decompress(city_path.read_bytes()))
    plan = json.loads(gzip.decompress(plan_path.read_bytes()))
    junctions = {}
    for landing_id, cross_id in [(LOWER_ID, 25176503), (UPPER_ID, 444116279)]:
        road = next(r for r in city["roads"] if int(r["id"]) == cross_id)
        chain = np.array(road["points"]).reshape(-1, 2)
        widths = {
            s["w"] for s in plan["segments"] if s.get("sid") == f"sf-street-{cross_id}"
        }
        if len(widths) != 1:
            raise ValueError("cross-path has no single approved width")
        end = bottom if landing_id == LOWER_ID else top
        mid = max(ways[landing_id][0], key=lambda xy: np.linalg.norm(xy - end))

        def segment_distance(edge):
            a, b = edge
            d = b - a
            u = np.clip(np.dot(mid - a, d) / np.dot(d, d), 0, 1)
            return np.linalg.norm(mid - a - u * d)

        a, b = min(zip(chain, chain[1:]), key=segment_distance)
        direction = (b - a) / np.linalg.norm(b - a)
        normal = np.array([-direction[1], direction[0]])
        if np.dot(end - a, normal) < 0:
            normal = -normal
        junctions[landing_id] = (normal, a + normal * widths.pop() / 2)

    with rasterio.open(args.naip_tile) as raster:

        def edges(center):
            # Trace the connected paved band through the mapped path center.
            xy = center + np.outer(offsets, across)
            px, py = transform(
                "EPSG:4326", raster.crs, lon + xy[:, 0] / mx, lat - xy[:, 1] / mz
            )
            dn = np.array(list(raster.sample(zip(px, py), indexes=[1, 4])), dtype=float)
            pavement = (dn[:, 1] - dn[:, 0]) / np.maximum(1, dn.sum(axis=1)) < 0.11
            left = right = len(offsets) // 2
            if not pavement[left]:
                raise ValueError("mapped stair or landing center is vegetated")
            while left > 0 and pavement[left - 1]:
                left -= 1
            while right + 1 < len(offsets) and pavement[right + 1]:
                right += 1
            return np.array([offsets[left] - PIXEL / 2, offsets[right] + PIXEL / 2])

        # Repeated transverse profiles avoid using single shaded edge pixels.
        stair_edges = np.median(
            [edges(bottom + (top - bottom) * t) for t in (0.28, 0.38, 0.5, 0.62, 0.72)],
            axis=0,
        )

        def ring_line(p, span):
            return [np.round(p + across * d, 2).tolist() for d in span]

        def landing(stair_end, way):
            nodes = ways[way][0]
            end = np.array(max(nodes, key=lambda p: np.linalg.norm(stair_end - p)))
            run = end - stair_end
            length = np.linalg.norm(run)
            sections = [ring_line(stair_end, stair_edges)]
            steps = math.ceil(length / 2)
            for i in range(1, steps + 1):
                t = i / steps
                # At the cross-path junction a transect would run down the
                # shared walk. Continue the last interior width to that line.
                sample = stair_end + run * min(t, 0.74)
                span = np.median(
                    [edges(sample + axis * d) for d in (-0.3, 0, 0.3)], axis=0
                )
                sections.append(ring_line(stair_end + run * t, span))
            normal, edge = junctions[way]
            last = np.array(sections[-1])
            delta = ((edge - last) @ normal) / np.dot(run, normal)
            last += delta[:, None] * run
            sections[-1] = np.round(last, 2).tolist()
            return sections

        stairs = dict(
            count=int(tags["step_count"]),
            low=ring_line(bottom, stair_edges),
            high=ring_line(top, stair_edges),
            lower=landing(bottom, LOWER_ID),
            upper=landing(top, UPPER_ID),
        )
    payload = dict(
        beds=[dict(way=k, ring=beds[k]) for k in sorted(beds)], stairs=stairs
    )
    output = DATA / "conservatory-garden.bin.gz"
    raw = b"EOG1" + json.dumps(payload, separators=(",", ":")).encode()
    output.write_bytes(gzip.compress(raw, mtime=0))
    (
        DATA / "conservatory-garden.NOTICE.txt"
    ).write_text(f"""Conservatory Valley garden, Golden Gate Park

© OpenStreetMap contributors. ODbL 1.0, https://www.openstreetmap.org/copyright
BBBike San Francisco extract, https://download.bbbike.org/osm/bbbike/SanFrancisco/
OSM source SHA-256 {OSM_HASH}, the snapshot locked by sf-city.NOTICE.txt.
Stair way {STAIR_ID}: direction, endpoints, surface and step count. Landing
centerlines: ways {LOWER_ID} and {UPPER_ID}. Landing ends meet the near edges of
transverse ways 25176503 and 444116279. Those widths come from the shipped street plan.
City SHA-256 {hashlib.sha256(city_path.read_bytes()).hexdigest()}
Street-plan SHA-256 {hashlib.sha256(plan_path.read_bytes()).hexdigest()}. 25 flowerbed outlines retain OSM IDs.
Seasonal planting and individual plants are inferred.

USDA Farm Production and Conservation – Business Center, Geospatial Enterprise
Operations, National Agriculture Imagery Program, public domain. California
2022 60 cm RGB/NIR tile ca_m_3712213_sw_10_060_20220518, acquired 2022-05-18.
https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/ca_m_3712213_sw_10_060_20220518
https://catalog.data.gov/dataset/national-agriculture-imagery-program-naip-imagery
GeoTIFF SHA-256 {NAIP_HASH}
Lawn/pavement transitions in multiple NAIP transects give an approximate
{stair_edges[1] - stair_edges[0]:.1f} m width. Shadows, pixel size and map registration limit accuracy.
Only derived geometry is distributed. The stair rise uses the in-game terrain.
Derived 2026-11-22, native/tools/build-conservatory-beds.py.
EOG1 magic followed by UTF-8 JSON, gzip-compressed. All plan coordinates are metres.
Output SHA-256 {hashlib.sha256(output.read_bytes()).hexdigest()}
""")
    print(
        f"{len(beds)} beds, {stairs['count']} risers, stair width {np.diff(stair_edges)[0]:.1f} m"
    )


if __name__ == "__main__":
    main()
