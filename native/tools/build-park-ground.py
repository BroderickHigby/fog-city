#!/usr/bin/env python3
"""Measure open-ground greenness and overhead cover in Golden Gate Park.
Python 3.12, numpy 2.2.6, rasterio 1.4.3 and scipy 1.15.3.
"""

import argparse
import gzip
import hashlib
import json
import struct
from pathlib import Path

import numpy as np
import rasterio
from affine import Affine
from park_output import publish
from rasterio.features import rasterize
from rasterio.warp import reproject, Resampling
from scipy.ndimage import gaussian_filter

DATA = Path(__file__).resolve().parents[2] / "public/data/sf"
TILES = {
    "m_3712212_se_10_060_20220519": "6dd12a40976da65e27eeb59dc5b98628d652713dd47b93832a000f1e0fb184f2",
    "m_3712213_sw_10_060_20220518": "a3bb422c3d19065933df1220ef698bb5360fd6901f9599ec8a8f172ba48ff057",
}
CHM = "dcd75c27ee82c829ef162f502c3970867ecf04de7f95f1fe93901991d648c509"
CANOPY = "03967062e32f74afa43b2030317c6256b16d8a45bbcfcfa9f970da064c24d003"


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def half_axis(pixels, axis):
    # Integrate complete source texels and the fractional end texels. This
    # keeps the full survey footprint aligned even when a dimension is odd.
    a = np.moveaxis(pixels, axis, 0)
    n = a.shape[0]
    if n == 1:
        return pixels
    if n % 2 == 0:
        return np.moveaxis((a[::2] + a[1::2]) * 0.5, 0, axis)
    edges = np.linspace(0, n, n // 2 + 1)
    lo = edges.astype(int)
    integral = np.concatenate((np.zeros_like(a[:1]), np.cumsum(a, axis=0, dtype=np.float64)))
    samples = integral[lo] + (edges-lo)[:, None, None] * a[np.minimum(lo, n-1)]
    return np.moveaxis((np.diff(samples, axis=0) * ((n//2)/n)).astype(np.float32), 0, axis)


def surface_map(source, destination, origin, inside, heights, crown, project, parks, elev):
    # Store material observations, never the RGB photograph or its lighting.
    shape = inside.shape
    red, green, blue, infrared = (np.zeros(shape, np.float32) for _ in range(4))
    for tile, pin in TILES.items():
        path = source / (tile + ".tif")
        if digest(path) != pin:
            raise ValueError(f"Unrecognised USDA tile {tile}")
        with rasterio.open(path) as ds:
            for band, mosaic in enumerate((red, green, blue, infrared), 1):
                values = project(ds, band)
                valid = np.isfinite(values) & (values > 0)
                mosaic[valid] = values[valid]
    ndvi = (infrared - red) / np.maximum(infrared + red, 1)
    value = 0.26 * red + 0.62 * green + 0.12 * blue
    open_ground = inside & ~crown & (heights < 1.8) & (green > 48) & (infrared > 58)
    def local_mean(values, support, radius):
        den = gaussian_filter(support.astype(np.float32), radius)
        num = gaussian_filter(np.where(support, values, 0), radius)
        return num / np.maximum(den, 1e-6)

    # Suppress cast shadows before measuring any short-range brightness signal.
    neighbour = local_mean(value, open_ground, 11)
    observed = open_ground & (value > np.maximum(58, 0.74 * neighbour))
    local = local_mean(value, observed, 14)
    foliage = np.clip((ndvi - 0.095) / 0.295, 0, 1)
    contrast = np.clip(0.5 + 1.65 * (value / np.maximum(local, 1) - 1), 0, 1)
    warmth = np.clip(0.45 + 5.0 * (red-green) / np.maximum(red+green, 1), 0, 1)
    # Neutral hard surfaces can cross a coarse mapped edge. A low vegetation
    # response needs warm mineral colour to count as an open-ground observation.
    observed &= (ndvi > 0.085) | ((warmth > 0.55) & (ndvi > 0.025))
    support = observed.astype(np.float32)
    # Fill small gaps with nearby observations. Large gaps keep zero confidence.
    nearby = gaussian_filter(support, 2.25)
    alpha = np.where(observed, 1, np.clip((nearby - 0.14) / 0.6, 0, 0.76)) * inside
    channels = []
    for channel in (foliage, contrast, warmth):
        fill = gaussian_filter(channel * support, 2.25) / np.maximum(nearby, 1e-6)
        channels.append(np.where(observed, channel, fill) * alpha)
    rgba = np.rint(255 * np.stack([*channels, alpha], axis=-1)).astype(np.uint8)
    name = "golden-gate-park-surface"
    h, w = shape
    raw = struct.pack("<4siiIII", b"EOM1", *origin, 1, w, h) + rgba.tobytes()
    levels = [raw]
    level = rgba
    while max(level.shape[:2]) > 1:
        level = np.rint(half_axis(half_axis(level.astype(np.float32), 0), 1)).astype(np.uint8)
        levels.append(level.tobytes())
    packed = gzip.compress(b"".join(levels), compresslevel=9, mtime=0)
    notice = f"""Golden Gate Park ground material observations. One metre per texel. R is relative open-ground vegetation response from red and near infrared, G is bounded local brightness residual, B is red–green chromaticity, A is observation support. R/G/B are multiplied by support. Raster heights, optical darkness and the park boundary exclude elevated surfaces, deep shadows and off-site samples. Small gaps use a weighted neighbourhood. Every lower mip averages the premultiplied observations over the same ground footprint. The surface underneath closed canopy is inferred at runtime.
Built with native/tools/build-park-ground.py --material. Valid observed cells: {np.count_nonzero(observed)}. Output SHA-256 {hashlib.sha256(packed).hexdigest()}.
USDA FPAC-BC Geospatial Enterprise Operations, National Agriculture Imagery Program, California 2022, public domain.
"""
    for tile, pin in TILES.items():
        notice += f"https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/ca_{tile} SHA-256 {pin}\n"
    notice += f"Tree canopy polygons {CANOPY}; surface heights {CHM}. Park outline © OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright. sf-lots-parks.json.gz SHA-256 {digest(parks)}; sf-elevation.bin.gz SHA-256 {digest(elev)}.\n"
    credits = (DATA / "golden-gate-park-canopy.NOTICE.txt").read_text()
    notice += credits[credits.index("Kyle Kristian"):credits.index("\nModified by")]
    notice += "\nThe derived material field is distributed under ODbL 1.0 with the height dataset attribution above.\n"
    publish(destination / (name + ".bin.gz"), packed)
    publish(destination / (name + ".NOTICE.txt"), notice)
    print(name, shape, int(observed.sum()), len(packed), hashlib.sha256(packed).hexdigest())


def build(source, destination, material=False):
    parks = DATA / "sf-lots-parks.json.gz"
    elev = DATA / "sf-elevation.bin.gz"
    with gzip.open(parks) as stream:
        park = next(g for g in json.load(stream)["greens"] if g["id"] == "w158602261")
    with gzip.open(elev) as stream:
        assert stream.read(4) == b"EOEL"
        meta = json.loads(stream.read(struct.unpack("<I", stream.read(4))[0]))
    coords = np.array(park["polygon"]).reshape(-1, 2)
    cell = 1 if material else 4
    origin = (np.floor(coords.min(0) / cell) * cell).astype(int)
    width, height = np.ceil((coords.max(0) - origin) / cell).astype(int)
    grid = Affine(cell, 0, origin[0], 0, cell, origin[1])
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
    size = (height, width)
    inside = rasterize(
        [({"type": "Polygon", "coordinates": [coords.tolist()]}, 1)],
        out_shape=size,
        transform=grid,
    ).astype(bool)

    def project(ds, band):
        dst = np.full(size, np.nan, dtype=np.float32)
        reproject(
            rasterio.band(ds, band),
            dst,
            dst_transform=ll,
            dst_crs="EPSG:4326",
            dst_nodata=np.nan,
            resampling=Resampling.average,
        )
        return dst

    geo = source / "urban-tree-canopy.geojson"
    chm = source / "CHM_SF_2m.tif"
    if digest(geo) != CANOPY or digest(chm) != CHM:
        raise ValueError("Canopy source differs from the recorded survey")
    polygons = [
        (f["geometry"], 1)
        for f in json.loads(geo.read_bytes())["features"]
        if f["geometry"]
    ]
    crown = rasterize(polygons, out_shape=size, transform=ll).astype(bool)
    with rasterio.open(chm) as ds:
        heights = project(ds, 1)
    crown &= heights >= 3
    if material:
        surface_map(source, destination, origin, inside, heights, crown, project, parks, elev)
        return
    # Local openness is the share underneath mapped, elevated crowns. A soft
    # spatial average spans a crown margin; it does not bake a sun shadow.
    canopy = gaussian_filter(crown.astype(np.float32), sigma=1.2)
    ndvi = np.full(size, np.nan, np.float32)
    for name, pin in TILES.items():
        path = source / (name + ".tif")
        if digest(path) != pin:
            raise ValueError(f"Unrecognised USDA tile {name}")
        with rasterio.open(path) as ds:
            r, g, nir = (project(ds, b) for b in (1, 2, 4))
        v = (nir - r) / np.maximum(1, nir + r)
        valid = inside & ~crown & (canopy < 0.38) & (g >= 45) & (v > 0.08)
        ndvi[valid] = v[valid]
    support = gaussian_filter(np.isfinite(ndvi).astype(np.float32), sigma=1.4)
    mean = gaussian_filter(np.nan_to_num(ndvi, nan=0.0), sigma=1.4) / np.maximum(
        0.0001, support
    )
    low, high = np.percentile(ndvi[np.isfinite(ndvi)], [10, 90])
    green = np.clip((mean - low) / (high - low), 0, 1)
    ground = np.where((support >= 0.4) & inside, np.rint(green * 254), 255).astype(
        "uint8"
    )
    pairs = np.stack((np.rint(canopy * 255).astype("uint8"), ground), axis=-1)
    pairs[~inside] = (0, 255)
    packed = (
        struct.pack("<4siiIII", b"EOG1", *origin, 4, width, height) + pairs.tobytes()
    )
    out = gzip.compress(packed, compresslevel=9, mtime=0)
    name = "golden-gate-park-ground"
    notice = f"""Golden Gate Park ground-cover field, 4 m cells. The first byte measures smoothed overhead cover. The second stores the relative red/near-infrared vegetation index of visible open ground in May 2022 (0..254; 255 unobserved). Values are not species, soil moisture, or a photograph of the ground below trees.
USDA FPAC-BC Geospatial Enterprise Operations, National Agriculture Imagery Program, California 2022, public domain.
"""
    for tile, pin in TILES.items():
        notice += f"https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/ca_{tile} SHA-256 {pin}\n"
    notice += f"""Tree-cover input and LiDAR-derived surface height are the same pinned surveys credited in golden-gate-park-canopy.NOTICE.txt.
Canopy polygons {CANOPY}; surface height {CHM}.
Park outline © OpenStreetMap contributors, ODbL 1.0. https://www.openstreetmap.org/copyright
Local park geometry and projection from sf-lots-parks.json.gz ({digest(parks)}) and sf-elevation.bin.gz ({digest(elev)}). See their notices.
Built by native/tools/build-park-ground.py with 4 m area averages; observed-index p10/p90 {low:.4f}/{high:.4f}; {np.count_nonzero(ground != 255)} supported cells. Output SHA-256 {hashlib.sha256(out).hexdigest()}.
"""
    # Include the original data credits alongside this derived product.
    canopy_notice = (DATA / "golden-gate-park-canopy.NOTICE.txt").read_text()
    notice += (
        "\nSource credits and distribution terms\n"
        + canopy_notice[canopy_notice.index("Kyle Kristian") : canopy_notice.index("\nModified by")]
        + "\nThe derived park ground field is distributed under ODbL 1.0 with the height dataset attribution above.\n"
    )
    publish(destination / (name + ".bin.gz"), out)
    publish(destination / (name + ".NOTICE.txt"), notice)
    print(
        size,
        np.count_nonzero(ground != 255),
        np.count_nonzero(inside),
        hashlib.sha256(out).hexdigest(),
    )


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("source_dir", type=Path)
    args.add_argument("--out", type=Path, default=DATA)
    args.add_argument("--material", action="store_true", help="write the one-metre surface material field")
    cli = args.parse_args()
    build(cli.source_dir, cli.out, cli.material)
