#!/usr/bin/env python3
"""Build spatially observed foliage patches around the upper Polo Fields track."""

import argparse
import gzip
import hashlib
import json
import struct
from concurrent.futures import ThreadPoolExecutor
from importlib import import_module
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen

import laspy
import numpy as np
import rasterio
from park_output import publish
from polo_hedge_crown import canopy_mesh
from pyproj import Transformer
from rasterio.warp import transform
from rasterio.windows import Window
from scipy.ndimage import map_coordinates
from scipy.spatial import cKDTree
from shapely import contains_xy
from shapely.geometry import LineString, Polygon

REPO = Path(__file__).resolve().parents[2]
DATA = REPO / "public/data/sf"
MANIFEST = REPO / "native/assets/polo-perimeter-lidar.json"
TRACK = import_module("build-polo-upper-track")
# The single reserved flightline is never used to choose a patch.
HELD_OUT_FLIGHT = 1419


def sha(path):
    with path.open("rb") as reader:
        digest = hashlib.sha256()
        for block in iter(lambda: reader.read(1024 * 1024), b""):
            digest.update(block)
        return digest.hexdigest()


def tiles(source, fetch):
    manifest = json.loads(MANIFEST.read_text())
    folder = source / "polo-lidar/ept/ept-data"
    if fetch:
        if folder.resolve().is_relative_to(REPO):
            raise ValueError("download the source point cloud outside the repository")
        folder.mkdir(parents=True, exist_ok=True)

    def pin(item):
        key, expected = item
        path = folder / (key + ".laz")
        if not path.exists() and fetch:
            with TemporaryDirectory(dir=folder) as stage:
                temp = Path(stage) / path.name
                with urlopen(
                    manifest["source"] + "ept-data/" + path.name, timeout=60
                ) as src:
                    temp.write_bytes(src.read())
                if sha(temp) != expected:
                    raise ValueError(f"download hash mismatch for {key}")
                temp.replace(path)
        if sha(path) != expected:
            raise ValueError(f"point cloud hash mismatch for {key}")
        return path

    with ThreadPoolExecutor(max_workers=8) as pool:
        return list(pool.map(pin, sorted(manifest["nodes"].items())))


def read_returns(files, outer, origin, scale):
    project = Transformer.from_crs(4326, 3857, always_xy=True)
    inverse = Transformer.from_crs(3857, 4326, always_xy=True)
    ring = LineString(np.column_stack(project.transform(*outer.T)))
    # The source EPT has Web Mercator plan coordinates and metric elevations.
    corridor = ring.buffer(13 / np.cos(np.deg2rad(37.768)))
    xmin, ymin, xmax, ymax = corridor.bounds
    rows = []
    for path in files:
        cloud = laspy.read(path)
        x, y = np.asarray(cloud.x), np.asarray(cloud.y)
        candidates = np.flatnonzero(
            (x > xmin)
            & (x < xmax)
            & (y > ymin)
            & (y < ymax)
            & ~np.asarray(cloud.withheld, bool)
        )
        keep = candidates[contains_xy(corridor, x[candidates], y[candidates])]
        if len(keep):
            plan = (
                np.column_stack(inverse.transform(x[keep], y[keep])) - origin
            ) * scale
            rows.append(
                (
                    plan.astype("f4"),
                    np.asarray(cloud.z)[keep].astype("f4"),
                    np.asarray(cloud.classification)[keep],
                    np.asarray(cloud.point_source_id)[keep],
                )
            )
    return tuple(np.concatenate(column) for column in zip(*rows))


def height_above_ground(xy, elevations, classification):
    step = 0.5
    origin = np.floor(xy.min(axis=0)) - 2
    grid = np.floor((xy - origin) / step).astype(int)
    shape = grid.max(axis=0)[::-1] + 1
    ground = classification == 2
    flat = grid[ground, 1] * shape[1] + grid[ground, 0]
    count = np.bincount(flat, minlength=np.prod(shape))
    summed = np.bincount(flat, weights=elevations[ground], minlength=len(count))
    mean = (summed / np.maximum(count, 1)).reshape(shape)
    cells = np.column_stack(np.where(count.reshape(shape) > 0)[::-1])
    tree = cKDTree(cells)
    heights = np.full(len(xy), np.nan, dtype="f4")
    for start in range(0, len(xy), 100000):
        batch = slice(start, start + 100000)
        coords = (xy[batch] - origin) / step - 0.5
        dist, idx = tree.query(coords, k=6)
        z = mean[cells[idx, 1], cells[idx, 0]]
        weight = 1 / np.maximum(dist, 0.1) ** 2
        level = np.sum(z * weight, axis=1) / weight.sum(axis=1)
        heights[batch] = np.where(
            dist[:, 0] * step < 2, elevations[batch] - level, np.nan
        )
    return heights


def green_cover(source, xy, origin, scale):
    tile = source / (TRACK.TILE + ".tif")
    if sha(tile) != TRACK.TILE_SHA:
        raise ValueError("unexpected aerial tile")
    ll = xy / scale + origin
    with rasterio.open(tile) as raster:
        xx, yy = transform("EPSG:4326", raster.crs, ll[:, 0], ll[:, 1])
        u, v = (~raster.transform) * (np.asarray(xx), np.asarray(yy))
        u, v = u - 0.5, v - 0.5
        left, top = int(np.floor(u.min())) - 2, int(np.floor(v.min())) - 2
        win = Window(
            left, top, int(np.ceil(u.max())) - left + 3, int(np.ceil(v.max())) - top + 3
        )
        red, green, nir = [
            map_coordinates(b.astype(float), [v - top, u - left], order=1)
            for b in raster.read([1, 2, 4], window=win)
        ]
    return ((nir - red) / np.maximum(nir + red, 1) >= 0.17) & (green > 0.89 * red)


def canopy_patches(source, xy, height, flights, origin, scale):
    cell, layer = 1.2, 0.9
    train = flights != HELD_OUT_FLIGHT
    corner = xy[train].min(axis=0).astype(int) - 2
    ij = np.floor((xy - corner) / cell).astype(int)
    band = np.floor((height - 0.45) / layer).astype(int)
    shape = (ij[:, 1].max() + 1, ij[:, 0].max() + 1, band.max() + 1)
    flat = np.ravel_multi_index((ij[:, 1], ij[:, 0], band), shape)
    t = flat[train]
    count = np.bincount(t, minlength=np.prod(shape))
    flight_count = np.zeros(len(count), "u1")
    for flight in np.unique(flights[train]):
        flight_count[np.unique(flat[flights == flight])] += 1
    frac = (xy[train] - corner) / cell - ij[train]
    quadrant = (frac[:, 0] >= 0.5).astype(int) + 2 * (frac[:, 1] >= 0.5).astype(int)
    sectors = np.zeros(len(count), "u1")
    for q in range(4):
        sectors[np.unique(t[quadrant == q])] += 1
    possible = np.flatnonzero((count >= 8) & (flight_count >= 2) & (sectors >= 3))
    iz, ix, _ = np.unravel_index(possible, shape)
    green = green_cover(
        source, corner + cell * np.column_stack((ix + 0.5, iz + 0.5)), origin, scale
    )
    ordered = np.flatnonzero(train)[np.argsort(t)]
    keys, starts, counts = np.unique(
        flat[ordered], return_index=True, return_counts=True
    )
    supported = np.isin(keys, possible[green])
    held = np.bincount(flat[~train], minlength=len(count))
    patches, checks = [], []
    for key, start, n in zip(keys[supported], starts[supported], counts[supported]):
        idx = ordered[start : start + n]
        low, high = np.quantile(height[idx], [0.08, 0.92])
        if high - low < 0.11:
            continue
        points = xy[idx]
        centre = points.mean(axis=0)
        _, axes = np.linalg.eigh(np.cov(points.T))
        a, b = np.quantile((points - centre) @ axes, [0.07, 0.93], axis=0)
        width, length = b - a
        if width < 0.19 or length < 0.32:
            continue
        centre = centre + axes @ ((a + b) * 0.5)
        angle = np.arctan2(-axes[1, 1], axes[0, 1]) % np.pi
        patches.append([*centre, low, high - low, length + 0.02, width + 0.02, angle])
        checks.append(int(held[key]))
    return np.array(patches), np.array(checks)


def stem_supports(xy, height, flights, patches):
    step = 0.65
    ij = np.floor(xy / step).astype(int)
    cells, rev = np.unique(ij, axis=0, return_inverse=True)
    mid = (cells + 0.5) * step
    low = height < 0.70
    high = height >= 0.70

    def tier(sel):
        n = np.bincount(rev[sel], minlength=len(cells))
        f = np.zeros(len(cells), int)
        for flight in np.unique(flights):
            f[np.unique(rev[sel & (flights == flight)])] += 1
        return n, f

    n1, f1 = tier(low)
    n2, f2 = tier(high)
    candidates = np.flatnonzero((n1 >= 3) & (f1 >= 2))
    support = np.flatnonzero((n2 >= 3) & (f2 >= 2))
    distance, _ = cKDTree(mid[support]).query(mid[candidates])
    canopy = cKDTree(patches[:, :2]).query(mid[candidates])[0]
    candidates = candidates[(distance < 1.1) & (canopy < 1.4)]
    score = (
        np.minimum(n1[candidates], 24)
        + 1.4 * f1[candidates]
        + np.minimum(n2[candidates], 32) * 0.5
    )
    order = np.argsort(-score, kind="stable")
    active = np.ones(len(candidates), bool)
    tree = cKDTree(mid[candidates])
    kept = []
    for j in order:
        if not active[j]:
            continue
        kept.append(candidates[j])
        active[tree.query_ball_point(mid[candidates[j]], 1.65)] = False
    counts = np.maximum(n1[kept], 1)
    centroid = np.stack(
        [
            np.bincount(rev[low], weights=xy[low, k], minlength=len(cells))[kept]
            / counts
            for k in range(2)
        ],
        axis=1,
    )
    return centroid


def branch_paths(roots, patches):
    # Each new branch joins the previously reached part of its own stand.
    # A strongly downward or reversing spur costs more than a rising fork.
    distance, owner = cKDTree(roots).query(patches[:, :2])
    order, parents = [], []
    for stand, root in enumerate(roots):
        ids = np.flatnonzero((owner == stand) & (distance <= 5.25))
        if not len(ids):
            continue
        base = np.array([*root, 0.0])
        points = np.column_stack((patches[ids, :2], patches[ids, 2]))
        root_dist = np.linalg.norm((points - base) * [1.0, 1.0, 1.20], axis=1)
        knots = [base]
        previous = [-1]
        indices = [stand]
        for j in np.argsort(root_dist, kind="stable"):
            q = points[j]
            grown = np.array(knots)
            delta = q - grown
            dist = np.linalg.norm(delta, axis=1)
            incoming = grown - grown[np.maximum(previous, 0)]
            norms = np.maximum(np.linalg.norm(incoming, axis=1) * dist, 0.001)
            turn = 1.0 - np.clip(np.sum(incoming * delta, axis=1) / norms, -1, 1)
            turn[0] = 0.0
            cost = dist + 0.30 * turn + 1.2 * np.maximum(-delta[:, 2], 0.0)
            # Allow a short main stem from the actual ground support. Avoid
            # drawing terminal foliage through metre-scale gaps in observations.
            reachable = (dist < 2.75) | ((np.arange(len(knots)) == 0) & (dist < 3.4))
            if not reachable.any():
                continue
            k = int(np.argmin(np.where(reachable, cost, np.inf)))
            parents.append(indices[k])
            indices.append(len(roots) + len(order))
            order.append(ids[j])
            previous.append(k)
            knots.append(q)
    return np.array(order, dtype=int), parents


def build(source, output, fetch):
    paths = tiles(source, fetch)
    dem = DATA / "sf-elevation.bin.gz"
    with gzip.open(dem, "rb") as f:
        f.read(4)
        meta = json.loads(f.read(struct.unpack("<I", f.read(4))[0]))
    origin = np.array([meta["center"]["lon"], meta["center"]["lat"]])
    scale = np.array(
        [
            meta["projection"]["metersPerDegreeLon"],
            -meta["projection"]["metersPerDegreeLat"],
        ]
    )
    outer, _ = TRACK.rings_from(source / "osm-polo-track-r7002077.xml")
    xy, elevations, classes, flights = read_returns(paths, outer, origin, scale)
    height = height_above_ground(xy, elevations, classes)
    ring = LineString((outer - origin) * scale)
    stations = [ring.interpolate(u).coords[0] for u in np.arange(0, ring.length, 0.5)]
    possible = np.flatnonzero((classes == 1) & (height > 0.18) & (height < 5.3))
    q = xy[possible]
    dist = cKDTree(stations).query(q)[0]
    keep = possible[
        (dist >= 0.4) & (dist <= 8.5) & ~contains_xy(Polygon(ring), q[:, 0], q[:, 1])
    ]
    leaf_samples = keep[height[keep] > 0.45]
    patches, held = canopy_patches(
        source,
        xy[leaf_samples],
        height[leaf_samples],
        flights[leaf_samples],
        origin,
        scale,
    )
    low = keep[(height[keep] < 1.40) & (flights[keep] != HELD_OUT_FLIGHT)]
    roots = stem_supports(xy[low], height[low], flights[low], patches)
    order, parents = branch_paths(roots, patches)
    patches, held = patches[order], held[order]
    offset = np.floor(np.vstack([roots, patches[:, :2]]).min(axis=0)).astype(int) - 3
    payload = bytearray(
        struct.pack("<4siiII", b"EPH3", *offset, len(roots), len(patches))
    )
    for root in roots:
        payload.extend(struct.pack("<2H", *np.rint((root - offset) * 100).astype(int)))
    for (x, z, low, span, length, width, yaw), parent in zip(patches, parents):
        values = np.rint(
            [
                (x - offset[0]) * 100,
                (z - offset[1]) * 100,
                low * 100,
                span * 100,
                length * 100,
                width * 100,
                yaw * 1800 / np.pi,
            ]
        ).astype(int)
        values[-1] %= 1800
        payload.extend(struct.pack("<7HI", *values, parent))
    payload.extend(
        canopy_mesh(
            xy[leaf_samples],
            height[leaf_samples],
            flights[leaf_samples],
            HELD_OUT_FLIGHT,
            patches,
            offset,
        )
    )
    data = gzip.compress(bytes(payload), compresslevel=9, mtime=0)
    output.mkdir(parents=True, exist_ok=True)
    name = "golden-gate-park-polo-hedge"
    publish(output / (name + ".bin.gz"), data)
    notice = (
        f"Golden Gate Park Polo Fields. {len(patches)} measured portions of the above-ground layer outside the dirt track. Positions and relative elevations in metres. Underlying data do not classify species or individual trunks. Inferred foliage requires multiple flights, lateral spread, vertical relief and vegetation in the 2022 aerial. Low returns from multiple flightlines support {len(roots)} inferred stem locations. The branching topology is inferred between these sites and the measured foliage. Sprays sample the measured exterior of the low canopy on a 0.70 m grid. Native crossings and buildings may exclude further sites.\n"
        "US Geological Survey, 3D Elevation Program, CA SanFrancisco 1 B23. Public domain. https://www.usgs.gov/3d-elevation-program/about-3dep-products-services and https://s3-us-west-2.amazonaws.com/usgs-lidar-public/CA_SanFrancisco_1_B23/ept.json. "
        f"The selected LAZ objects are pinned in native/assets/polo-perimeter-lidar.json, SHA-256 {sha(MANIFEST)}. Flightline {HELD_OUT_FLIGHT} was reserved.\n"
        f"© OpenStreetMap contributors. ODbL 1.0, https://www.openstreetmap.org/copyright. Relation 7002077 v5. Ring coordinate SHA-256 {TRACK.RINGS_SHA}. Derived database distributed under ODbL 1.0.\n"
        f"USDA FPAC-BC, National Agriculture Imagery Program, 18 May 2022. Public domain. https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/ca_{TRACK.TILE}. SHA-256 {TRACK.TILE_SHA}. Used as a vegetation screen. No photograph is distributed.\n"
        "The San Francisco Recreation and Park Department identifies the hedge as Australian tea tree shrubs. https://sfrecpark.org/Facilities/Facility/Details/Polo-Field-419. "
        f"Projection from sf-elevation.bin.gz, SHA-256 {sha(dem)}. Generated by native/tools/build-polo-hedge.py. Output SHA-256 {hashlib.sha256(data).hexdigest()}.\n"
    )
    publish(output / (name + ".NOTICE.txt"), notice)
    print(
        f"{len(xy):,} returns in the corridor. {len(patches):,} foliage patches. The reserved flight hit {np.count_nonzero(held):,} of their cells."
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "source", type=Path, help="off-repository Golden Gate Park survey directory"
    )
    parser.add_argument("--out", type=Path, default=DATA)
    parser.add_argument(
        "--fetch",
        action="store_true",
        help="restore missing pinned USGS tiles to the source directory",
    )
    args = parser.parse_args()
    build(args.source, args.out, args.fetch)
