#!/usr/bin/env python3
"""Build park trail surfaces from shipped OSM lines and street-plan widths.
Python 3.12, numpy 2.2.6, rasterio 1.4.3 and shapely 2.1.2.
"""

import argparse
import gzip
import hashlib
import json
import struct
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import shapely as sh
from affine import Affine
from park_output import publish
from rasterio.features import rasterize
from shapely.geometry import LineString, Polygon, box
from shapely.strtree import STRtree

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "public/data/sf"
STREET = ROOT / "native/eo-street/data/street-city.json.gz"
MATERIAL = {
    s: i
    for i, kinds in enumerate(
        [
            ("asphalt",),
            ("concrete",),
            ("dirt", "ground", "unpaved", "compacted"),
            ("gravel", "fine_gravel", "pebblestone"),
            ("woodchips",),
            ("paving_stones", "brick", "bricks", "unhewn_cobblestone"),
        ]
    )
    for s in kinds
}
# Already modelled by the park. All ten are restored when this switch is on.
EXISTING = {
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


def load(path):
    with gzip.open(path, "rt") as f:
        return json.load(f)


def pairs(flat):
    return list(zip(flat[::2], flat[1::2]))


def checked(poly):
    return sh.make_valid(poly) if not poly.is_valid else poly


def grid_triangles(left, top, step, size):
    s = np.arange(0, size, step)
    xs, zs = np.meshgrid(left + s, top + s)
    p = np.column_stack([xs.ravel(), zs.ravel()])
    first = p[:, None, :] + np.array([[0, 0], [step, 0], [0, step]])
    second = p[:, None, :] + np.array([[step, step], [0, step], [step, 0]])
    return sh.polygons(np.concatenate((first, second)))


def measured_footprint(line, width, sections):
    """Replace only midblock strips, preserving the original joins and square ends."""
    shape = line.buffer(width / 2, quad_segs=3, cap_style="flat", join_style="round")
    remove, install = [], []
    for segment, survey in sections:
        a, b = np.array(segment["p"]).reshape(2, 2)
        direction = (b - a) / np.linalg.norm(b - a)
        normal = np.array([-direction[1], direction[0]])
        stations = np.asarray([r[:3] for r in survey["stations"]], dtype=float)
        # Fade back to the original section at segment endpoints, which are shared
        # by adjoining ways. Leave a short overlap to avoid precision cracks.
        length = np.linalg.norm(b - a)
        joins = survey.get("joins", {})
        start = 0.0 if "0" in joins else 0.5
        end = length if "1" in joins else length - 0.5
        stations = np.vstack(
            ([start, -width / 2, width / 2], stations, [end, -width / 2, width / 2])
        )
        centers = a + stations[:, :1] * direction
        left = centers + stations[:, 1:2] * normal
        right = centers + stations[:, 2:3] * normal
        for key, index in [("0", 0), ("1", -1)]:
            if key in joins:
                left[index], right[index] = joins[key]
        install.append(checked(Polygon(np.concatenate([left, right[::-1]]))))
        # Clear just the old corridor, avoiding neighbouring bends and paths.
        corners = centers[[0, -1]]
        remove.append(
            Polygon(
                np.concatenate(
                    [corners - width * normal, corners[::-1] + width * normal]
                )
            )
        )
    if remove:
        shape = sh.union_all([shape.difference(sh.union_all(remove)), *install])
    return shape


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--survey-widths", action="store_true")
    surveyed = parser.parse_args().survey_widths
    survey_path = DATA / "golden-gate-park-widths.json.gz"
    survey = load(survey_path) if surveyed else {"motor": {}, "paths": {}}
    city_path, lots_path, dem = (
        DATA / "sf-city.json.gz",
        DATA / "sf-lots-parks.json.gz",
        DATA / "sf-elevation.bin.gz",
    )
    city, lots, street = load(city_path), load(lots_path), load(STREET)
    poly = lambda a: Polygon(
        pairs(a["polygon"]), [pairs(h) for h in a.get("holes", [])]
    )
    park = poly(next(a for a in lots["greens"] if a["id"] == "w158602261"))
    envelope = park.envelope
    shapes, classes = [], []
    widths = defaultdict(set)
    sections = defaultdict(list)
    for s in street["segments"]:
        if s.get("sid") and s.get("w", 0) > 0:
            way = s["sid"].removeprefix("sf-street-")
            widths[way].add(s["w"])
            if s["k"] in survey["paths"]:
                correction = survey["paths"][s["k"]]
                if correction["base"] != s["w"]:
                    raise ValueError(f"stale width at {s['k']}")
                sections[way].append((s, correction))

    def add(shape, cls):
        if not shape.is_empty and envelope.intersects(shape):
            shapes.append(checked(shape))
            classes.append(cls)

    for a in lots["water"]:
        add(poly(a), -1)
    for group in ["detailBuildings", "coarseBuildings"]:
        for b in city[group]:
            if len(b.get("points", [])) >= 6:
                add(Polygon(pairs(b["points"])), -1)
    count = Counter()
    length = 0
    for road in city["roads"]:
        pts = pairs(road["points"])
        if len(pts) < 2:
            continue
        line = LineString(pts)
        if (
            not envelope.intersects(line)
            or road.get("bridge")
            or road.get("tunnel")
            or str(road.get("layer", 0)) not in ("0", "", "None")
        ):
            continue
        id = str(road["id"])
        if len(widths[id]) != 1:
            continue
        w = next(iter(widths[id]))
        if id in EXISTING:
            add(line.buffer(w / 2, quad_segs=3), -1)
        elif (
            road["highway"] in ("path", "footway", "pedestrian")
            and road.get("surface") in MATERIAL
            and park.intersects(line)
        ):
            cls = MATERIAL[road["surface"]]
            add(
                measured_footprint(line, w, sections[id]),
                cls,
            )
            count[cls] += 1
            length += park.intersection(line).length
    # The street builder owns carriageways and their walks. Subtract both sides
    # using its actual widths from each segment. Grade-separated roads stay above/below.
    options = json.loads(
        (ROOT / "native/eo-street/data/street-options.json").read_text()
    )
    excluded = set(options["lists"]["excludeHighways"])
    for s in street["segments"]:
        if s.get("hw") in excluded or s.get("sep") or not s.get("w") or len(s["p"]) < 4:
            continue
        observed = survey["motor"].get(s["k"], {})
        l = LineString(observed.get("axis") or pairs(s["p"]))
        if not envelope.intersects(l):
            continue
        width = observed.get("w", s["w"])
        for side, sw in [(1, s.get("sl")), (-1, s.get("sr"))]:
            distance = side * (
                width / 2 + (sw if sw is not None else (s.get("sw") or 0))
            )
            add(l.buffer(distance, single_sided=True, join_style="round"), -1)
    shapes = np.asarray(shapes, dtype=object)
    classes = np.array(classes)
    index = STRtree(shapes)
    with gzip.open(dem, "rb") as f:
        assert f.read(4) == b"EOEL"
        meta = json.loads(f.read(struct.unpack("<I", f.read(4))[0]))
    cell = int(meta["cellSize"])
    tile = 8 * cell
    ox, oz = meta["originX"] + cell / 2, meta["originZ"] + cell / 2
    xmin, zmin, xmax, zmax = park.bounds
    x0, z0 = int(np.floor(xmin)), int(np.floor(zmin))
    mask = np.zeros((int(np.ceil(zmax)) - z0, int(np.ceil(xmax)) - x0), dtype="uint8")
    # The exact same 1 m relief extent as the shipped EOP1 header.
    with gzip.open(DATA / "golden-gate-park-relief.bin.gz", "rb") as f:
        magic, rx, rz, rw, rh = struct.unpack("<4siiII", f.read(20))
    assert magic == b"EOP1"
    relief = box(rx, rz, rx + rw, rz + rh)
    vertices = []
    faces = []

    def visit(left, top):
        extent = box(left, top, left + tile, top + tile)
        ids = index.query(extent, predicate="intersects")
        if not len(ids) or not np.any(classes[ids] >= 0):
            return
        bank = park.intersection(extent)
        if bank.is_empty:
            return
        blocked = sh.union_all(shapes[ids[classes[ids] < 0]]).intersection(extent)
        grid = grid_triangles(
            left, top, cell // 4 if relief.intersects(extent) else cell, tile
        )
        for cls in range(len(set(MATERIAL.values()))):
            paths = shapes[ids[classes[ids] == cls]]
            if not len(paths):
                continue
            outline = sh.union_all(paths).intersection(bank).difference(blocked)
            if outline.is_empty or outline.area < 0.001:
                continue
            blocked = blocked.union(outline)
            for piece in sh.get_parts(sh.intersection(grid, outline)):
                if piece.area <= 0.001:
                    continue
                tris = sh.get_parts(sh.constrained_delaunay_triangles(piece))
                if not len(tris):
                    continue
                coords = sh.get_coordinates(tris).reshape((-1, 4, 2))[:, :3, :]
                # Centimetre coordinates relative to the park origin keep shared edges identical.
                q = np.rint((coords - [x0, z0]) * 100).astype(np.int32)
                vertices.append(q)
                faces.append(np.full(len(q), cls, dtype="uint8"))
            # One bit per metre is enough for excluding trunks/tufts on the walk.
            ax, az = max(x0, int(left)), max(z0, int(top))
            bx, bz = (
                min(x0 + mask.shape[1], int(left + tile)),
                min(z0 + mask.shape[0], int(top + tile)),
            )
            if ax < bx and az < bz:
                pixels = rasterize(
                    [outline],
                    out_shape=(bz - az, bx - ax),
                    transform=Affine(1, 0, ax, 0, 1, az),
                    dtype="uint8",
                )
                mask[az - z0 : bz - z0, ax - x0 : bx - x0] |= pixels

    for iz in range(
        int(np.floor((zmin - oz) / tile)), int(np.ceil((zmax - oz) / tile))
    ):
        for ix in range(
            int(np.floor((xmin - ox) / tile)), int(np.ceil((xmax - ox) / tile))
        ):
            visit(ox + ix * tile, oz + iz * tile)
    triangles = np.concatenate(vertices)
    materials = np.concatenate(faces)
    a = triangles[:, 1].astype("int64") - triangles[:, 0]
    b = triangles[:, 2].astype("int64") - triangles[:, 0]
    area = a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]
    flip = area > 0
    triangles[flip] = triangles[flip][:, [0, 2, 1], :]
    triangles, materials = triangles[area != 0], materials[area != 0]
    points, faces_idx = np.unique(triangles.reshape(-1, 2), axis=0, return_inverse=True)
    faces_idx = faces_idx.reshape(-1, 3)
    stem = "golden-gate-park-surveyed-trails" if surveyed else "golden-gate-park-trails"
    out = DATA / (stem + ".bin.gz")
    payload = struct.pack(
        "<4siiIIII",
        b"EOT1",
        x0,
        z0,
        mask.shape[1],
        mask.shape[0],
        len(points),
        len(materials),
    )
    payload += (
        points.astype("<i4").tobytes()
        + faces_idx.astype("<u4").tobytes()
        + materials.tobytes()
        + np.packbits(mask, bitorder="little").tobytes()
    )
    publish(out, gzip.compress(payload, compresslevel=9, mtime=0))
    sizes = {
        name: hashlib.sha256(name.read_bytes()).hexdigest()
        for name in [
            city_path,
            lots_path,
            STREET,
            ROOT / "native/eo-street/data/street-options.json",
            dem,
            DATA / "golden-gate-park-relief.bin.gz",
        ]
    }
    if surveyed:
        sizes[survey_path] = hashlib.sha256(survey_path.read_bytes()).hexdigest()
    citations = "\n".join(
        f"{p.relative_to(ROOT)} SHA-256 {h}" for p, h in sizes.items()
    )
    report = f"{sum(count.values())} attributed ways, {length / 1000:.2f} km of selected centerlines before overlap clipping; {len(points)} distinct vertices, {len(materials)} triangles."
    width_credit = (
        "Observed widths and their licences are recorded in golden-gate-park-widths.NOTICE.txt. Other widths use the shipped street plan."
        if surveyed
        else "Widths come from the shipped native street plan. A plan width can be inferred."
    )
    date = "2026-11-23" if surveyed else "2026-11-22"
    publish(
        out.with_name(stem + ".NOTICE.txt"),
        f"""Golden Gate Park trail surfaces
© OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright.
The geometry, park and lake boundaries, and surface tags use the shipped BBBike
San Francisco extracts. See sf-city.NOTICE.txt and sf-lots-parks.NOTICE.txt.
{width_credit}
The terrain grid aligns with the public-domain USGS 3DEP city elevation inputs.
Derived {date}, native/tools/build-park-trails.py. Sources and hashes:
{citations}
{report}
Classes by way count (asphalt, concrete, earth, gravel, mulch, unit paving):
{[count[i] for i in range(6)]}
Union and clip known at-grade path surfaces to the park. Preserve the existing
bridges, restoration paths, roads and walks. Split on terrain triangle edges.
EOT1 contains origin in metres, size of 1 m planting mask, number of vertices
and triangles, vertex x/z in cm relative to the origin, u32 triangle indices,
one material byte per face, then a row-major little-bit-order planting mask.
Output SHA-256 {hashlib.sha256(out.read_bytes()).hexdigest()}
""",
    )
    print(report, out.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
