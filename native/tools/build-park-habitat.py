#!/usr/bin/env python3
"""Fit overlapping crowns and locate woodland and bank planting on a 2 m grid.
Python 3.12, numpy 2.2.6, rasterio 1.4.3, scipy 1.15.3.
"""

import argparse
import gzip
import hashlib
import json
import struct
from importlib import import_module
from pathlib import Path

import numpy as np
import rasterio
from affine import Affine
from rasterio.features import rasterize
from rasterio.warp import Resampling, reproject
from scipy import ndimage
from scipy.spatial import cKDTree

from park_output import publish

ground = import_module("build-park-ground")
DATA = ground.DATA
CROWN = struct.Struct("<hhHHHHB")
# Naturalistic margins in the city lake guide, including the Chain of Lakes.
# Formal casting ponds, model yacht lake, reservoirs and display pools are clear.
LAKES = {
    "r12908",
    "r1439751",
    "r1439752",
    "r1439753",
    "r2165709",
    "w100844313",
    "w100844604",
    "w100844658",
    "w910257043",
    "w265332416",
    "r2792384",
}
READS = {}


def local(name):
    path = DATA / name
    READS[name] = ground.digest(path)
    return gzip.decompress(path.read_bytes())


def polygon(area):
    rings = [area["polygon"], *area.get("holes", [])]
    return {
        "type": "Polygon",
        "coordinates": [list(zip(r[::2], r[1::2])) + [(r[0], r[1])] for r in rings],
    }


def fit_crowns(crowns, origin, inside, canopy, heights, water, inventory):
    # Fit each segment's extent relative to its peak. Neighbours may share
    # returns of similar height. Penalize expansion beyond the actual forest edge.
    rows, cols = inside.shape
    accumulated = np.zeros(inside.shape, bool)
    result = []
    for x, z, h, a, b, ang, palm in crowns:
        radius = int(np.ceil(1.55 * a / 10 / 2)) + 1
        i, j = (np.array([x, z]) - origin) // 2
        sl = np.s_[
            max(0, j - radius) : min(rows, j + radius + 1),
            max(0, i - radius) : min(cols, i + radius + 1),
        ]
        yy, xx = np.mgrid[sl]
        dx, dz = origin[0] + 2 * xx + 1 - x, origin[1] + 2 * yy + 1 - z
        theta = np.radians(ang / 10)
        u = (dx * np.cos(theta) + dz * np.sin(theta)) / (a / 10)
        v = (-dx * np.sin(theta) + dz * np.cos(theta)) / (b / 10)
        measured = canopy[sl] & (heights[sl] > h / 10 * 0.46)
        best = -np.inf
        for along, across in (
            [(1, 1)]
            if palm
            else [
                (1, 1),
                (1.22, 1),
                (1, 1.22),
                (1.22, 1.22),
                (1.48, 1.18),
                (1.18, 1.48),
                (1.42, 1.42),
            ]
        ):
            footprint = (u / along) ** 2 + (v / across) ** 2 <= 1
            # Prefer unclipped natural crown edges and actual sharing of the
            # upper branches. Claimed pixels still count but carry less weight.
            gain = np.sum(footprint & measured & ~accumulated[sl])
            score = (
                gain
                + 0.24 * np.sum(footprint & measured)
                - 2.3 * np.sum(footprint & ~measured)
            )
            if score > best:
                best, axes, winner = score, (a * along, b * across), footprint
        accumulated[sl] |= winner
        major, minor = map(round, axes)
        if minor > major:
            major, minor, ang = minor, major, (ang + 900) % 1800
        result.append((x, z, h, major, minor, ang, palm))

    # Only broad, contiguous elevated gaps may contribute another crown.
    # Ignore the street inventory's neighbourhood, roofs, and water as stems.
    missing = canopy & ~accumulated & inside & ~water
    distance = ndimage.distance_transform_edt(missing) * 2
    peaks = (distance == ndimage.maximum_filter(distance, size=7)) & (distance >= 4)
    points = sorted(zip(*np.nonzero(peaks)), key=lambda p: (-distance[p], p))
    for j, i in points:
        x, z = origin + np.array([i, j]) * 2 + 1
        reach = distance[j, i]
        if accumulated[j, i] or inventory.query([x, z])[0] < reach + 2:
            continue
        n = int(np.ceil(reach / 2)) + 1
        sl = np.s_[
            max(0, j - n) : min(rows, j + n + 1), max(0, i - n) : min(cols, i + n + 1)
        ]
        yy, xx = np.mgrid[sl]
        patch = ((xx - i) * 2) ** 2 + ((yy - j) * 2) ** 2 <= (reach + 1) ** 2
        values = heights[sl][patch & canopy[sl]]
        result.append(
            (
                x,
                z,
                round(10 * np.percentile(values, 85)),
                round(10 * (reach + 1)),
                round(10 * reach),
                int((i * 73 + j * 47) % 1800),
                0,
            )
        )
        accumulated[sl] |= patch
    return sorted(result)


def build(source, dest):
    parks = json.loads(local("sf-lots-parks.json.gz"))
    park = next(a for a in parks["greens"] if a["id"] == "w158602261")
    coords = np.array(park["polygon"]).reshape(-1, 2)
    origin = (np.floor(coords.min(0) / 2) * 2).astype(int)
    width, height = np.ceil((coords.max(0) - origin) / 2).astype(int)
    size = (height, width)
    grid = Affine(2, 0, origin[0], 0, 2, origin[1])
    elev = local("sf-elevation.bin.gz")
    meta = json.loads(elev[8 : 8 + struct.unpack_from("<I", elev, 4)[0]])
    ll = (
        Affine(
            1 / meta["projection"]["metersPerDegreeLon"],
            0,
            meta["center"]["lon"],
            0,
            -1 / meta["projection"]["metersPerDegreeLat"],
            meta["center"]["lat"],
        )
        * grid
    )

    def mask(areas):
        return rasterize(
            [polygon(a) for a in areas], out_shape=size, transform=grid
        ).astype(bool)

    def project(file, band):
        with rasterio.open(source / file) as ds:
            out = np.full(size, np.nan, np.float32)
            reproject(
                rasterio.band(ds, band),
                out,
                dst_transform=ll,
                dst_crs="EPSG:4326",
                dst_nodata=np.nan,
                resampling=Resampling.average,
            )
            return out

    pins = {
        "urban-tree-canopy.geojson": ground.CANOPY,
        "CHM_SF_2m.tif": ground.CHM,
        **{name + ".tif": pin for name, pin in ground.TILES.items()},
    }
    for name, pin in pins.items():
        if ground.digest(source / name) != pin:
            raise ValueError(f"Unrecognised source {name}")
    inside = mask([park])
    water = mask(parks["water"])
    lake = mask([a for a in parks["water"] if a["id"] in LAKES])
    managed = mask(
        [
            a
            for a in parks["greens"]
            if a["kind"]
            in {
                "grass",
                "pitch",
                "golf_course",
                "garden",
                "playground",
                "meadow",
                "sand",
            }
        ]
    )
    wood = mask(
        [a for a in parks["greens"] if a["kind"] in {"wood", "scrub", "forest"}]
    )
    city = json.loads(local("sf-city.json.gz"))
    roofs = mask(
        [
            {"polygon": b["points"]}
            for group in ("detailBuildings", "coarseBuildings")
            for b in city[group]
            if len(b.get("points", [])) >= 6
        ]
    )
    heights = project("CHM_SF_2m.tif", 1)
    shapes = json.loads((source / "urban-tree-canopy.geojson").read_bytes())["features"]
    tree = rasterize(
        [f["geometry"] for f in shapes if f["geometry"]], out_shape=size, transform=ll
    ).astype(bool)
    canopy = tree & (heights >= 3) & inside & ~roofs
    raw = local("golden-gate-park-canopy.bin.gz")
    stock = list(CROWN.iter_unpack(raw[8:]))
    js = DATA.parents[2] / "native/eo-props/data/props-js.json.gz"
    inv = json.load(gzip.open(js))["trees"]
    inventory = cKDTree(np.asarray(inv["data"]).reshape(-1, inv["stride"])[:, :2] / 10)
    crowns = fit_crowns(stock, origin, inside, canopy, heights, water, inventory)
    ndvi = np.full(size, -1, np.float32)
    for name in ground.TILES:
        r, n = (project(name + ".tif", b) for b in (1, 4))
        valid = np.isfinite(r + n)
        ndvi[valid] = ((n - r) / np.maximum(1, n + r))[valid]
    to_lake = ndimage.distance_transform_edt(~lake) * 2
    into_lake = ndimage.distance_transform_edt(lake) * 2
    closure = ndimage.gaussian_filter(canopy.astype(np.float32), sigma=3)
    rng = np.random.default_rng(48322)
    # Correlated stands with gaps and individual variation. Greenness on water
    # can indicate floating vegetation or an overhang, not a species survey.
    patches = ndimage.gaussian_filter(rng.normal(size=size), sigma=3)
    patches /= patches.std()
    shore = (to_lake <= 6) & (into_lake <= 4) & (ndvi > 0.12) & ~managed
    forest = ~water & ~managed & (wood | (closure > 0.69)) & (closure > 0.26)
    # Sheltered wooded banks frequently have an intermediate shrub tier
    # landward of emergent growth. The moisture reach is inferred; use the
    # mapped canopy and neighbourhood of a visibly vegetated waterline.
    margin = ndimage.maximum_filter(shore, size=11)
    thicket = (to_lake <= 16) & ~water & ~managed & margin & (closure > 0.46)
    lots = mask(parks["lots"])
    chance = rng.random(size)
    wet = shore & (patches > -0.7) & (chance < 0.62)
    thicket &= (patches > -0.60) & (chance < 0.25)
    upland = forest & (patches > -0.4) & (chance < 0.095)
    j, i = np.nonzero(inside & ~roofs & ~lots & (wet | thicket | upland))
    plants = []
    for row, col in zip(j, i):
        p = (row, col)
        x, z = origin + np.array([col, row]) * 2 + 1
        # 0 emergent cattails, 1 leafy willow-like thicket, 2 fern,
        # 3 evergreen woodland scrub, 4 rush. Location and form are inferred.
        if wet[p]:
            wet_feet = lake[p] or to_lake[p] <= 2
            kind = (
                (0 if patches[p] > 0.38 else 4)
                if wet_feet
                else (1 if patches[p] > -0.12 else 2)
            )
        elif thicket[p]:
            kind = 1 if (patches[p] > 0.18 and chance[p] < 0.15) else 2
        else:
            kind = 2 if patches[p] < 0.8 or rng.random() < 0.27 else 3
        plants.append((x, z, kind))
    header = struct.pack("<4sII", b"EOH1", len(crowns), len(plants))
    blob = header + b"".join(CROWN.pack(*c) for c in crowns)
    blob += b"".join(struct.pack("<hhB", *p) for p in plants)
    data = gzip.compress(blob, compresslevel=9, mtime=0)
    name = "golden-gate-park-habitat"
    publish(dest / (name + ".bin.gz"), data)
    source_notice = (DATA / "golden-gate-park-ground.NOTICE.txt").read_text()
    credits = "\n".join(
        line
        for line in source_notice.splitlines()
        if line.startswith(
            (
                "USDA FPAC",
                "https://planetarycomputer",
                "Kyle Kristian",
                "Francisco from USGS",
                "CC BY 4.0",
                "City and County",
                "2013 Urban Forest",
                "https://opendatacommons",
                "https://zenodo",
                "CHM_SF_2m",
                "https://data.sfgov",
                "urban-tree-canopy.geojson",
            )
        )
    )
    notice = f"""Golden Gate Park fitted crown and understory sites, EOH1.
Built by native/tools/build-park-habitat.py. Adjusted crown extents using contiguous elevated canopy, retained surveyed palms, inferred secondary crowns in uncovered canopy. Understory and littoral stands are inferred from park land use, lake margins, canopy and May 2022 greenness. Most individual stems and species are inferred. Palm sources are retained in their crown records.
Lake and habitat references (no photographs reproduced):
https://sfrecpark.org/1870/Golden-Gate-Park-Lakes
https://goldengatebirdalliance.org/habitatrestoration/
Little-endian header EOH1, u32 crown count, u32 understory count. Crown records follow EOC2 (see golden-gate-park-canopy.NOTICE.txt). Understory records: i16 east m, i16 south m, u8 growth form.
{len(crowns)} crowns and {len(plants)} understory sites. SHA-256 {hashlib.sha256(data).hexdigest()}
Local inputs: {json.dumps(READS, sort_keys=True)}. props-js.json.gz {ground.digest(js)} (same street tree exclusion input as golden-gate-park-canopy.NOTICE.txt).
© OpenStreetMap contributors, ODbL 1.0. Derived database distributed under ODbL 1.0. The following source credits and input digests also apply to this derivative.
{credits}"""
    publish(dest / (name + ".NOTICE.txt"), notice)
    print(len(stock), len(crowns), np.bincount([p[2] for p in plants]), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--out", type=Path, default=DATA)
    args = parser.parse_args()
    build(args.source, args.out)
