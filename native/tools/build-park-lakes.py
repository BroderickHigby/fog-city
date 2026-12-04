#!/usr/bin/env python3
"""Tessellate Golden Gate Park water along distances from dry land (shapely 2.1.2)."""

from pathlib import Path
import gzip
import hashlib
import json
import struct

import shapely
from shapely.geometry import Point, Polygon

DATA = Path(__file__).resolve().parents[2] / "public/data/sf"
DISTANCES = (1.2, 3, 7, 15)


def ring(flat):
    return list(zip(flat[::2], flat[1::2]))


def shape(item):
    return Polygon(ring(item["polygon"]), [ring(h) for h in item.get("holes", [])])


def main():
    source = DATA / "sf-lots-parks.json.gz"
    data = json.loads(gzip.decompress(source.read_bytes()))
    park = shape(next(g for g in data["greens"] if g["id"] == "w158602261"))
    lakes = []
    for item in data["water"]:
        water = shapely.make_valid(shape(item))
        x0, z0, x1, z1 = water.bounds
        if not park.contains(Point((x0 + x1) / 2, (z0 + z1) / 2)):
            continue
        vertices, indices, lookup = [], [], {}
        shore = water.boundary
        prev = water
        bands = []
        for offset in DISTANCES:
            inner = water.buffer(-offset, quad_segs=2)
            bands.append(prev.difference(inner))
            prev = inner
        bands.append(prev)
        for band in bands:
            for face in shapely.constrained_delaunay_triangles(band).geoms:
                triple = []
                for x, z in list(face.exterior.coords)[:3]:
                    key = (round(100 * x), round(100 * z))
                    if key not in lookup:
                        lookup[key] = len(vertices)
                        distance = min(DISTANCES[-1], shore.distance(Point(x, z)))
                        vertices.append((*key, round(100 * distance)))
                    triple.append(lookup[key])
                a, b, c = [vertices[i] for i in triple]
                signed = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
                if signed == 0:
                    continue
                if signed > 0:
                    triple.reverse()
                indices.extend(triple)
        lakes.append(("osm-water-" + item["id"], vertices, indices))
    raw = bytearray(b"EOW1" + struct.pack("<I", len(lakes)))
    for identifier, vertices, indices in lakes:
        name = identifier.encode()
        raw.extend(struct.pack("<HII", len(name), len(vertices), len(indices)) + name)
        for v in vertices:
            raw.extend(struct.pack("<iiH", *v))
        raw.extend(struct.pack(f"<{len(indices)}I", *indices))
    dest = DATA / "golden-gate-park-lakes.bin.gz"
    dest.write_bytes(gzip.compress(raw, mtime=0))
    (
        DATA / "golden-gate-park-lakes.NOTICE.txt"
    ).write_text(f"""Golden Gate Park inland water surfaces
© OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright
BBBike SF extract and provenance as recorded in sf-lots-parks.NOTICE.txt.
Source sf-lots-parks.json.gz SHA-256 {hashlib.sha256(source.read_bytes()).hexdigest()}
2026-11-22, native/tools/build-park-lakes.py, Shapely 2.1.2.
Distance is horizontal distance to a mapped bank or island. This product
contains no bathymetric observation. The bed appearance and shelter from
short wind waves near the bank are rendering approximations.
EOW1: lake count, per lake u16 name length, u32 vertex/index counts, name,
then centimetre x/z (i32) and bank distance (u16) and u32 triangle indices.
{len(lakes)} water surfaces and {sum(len(i) // 3 for _, _, i in lakes)} triangles.
Output SHA-256 {hashlib.sha256(dest.read_bytes()).hexdigest()}
""")
    print(
        len(lakes),
        "water surfaces,",
        sum(len(i) // 3 for _, _, i in lakes),
        "triangles",
    )


if __name__ == "__main__":
    main()
