#!/usr/bin/env python3
"""Build the Polo Fields upper dirt track from the two mapped boundaries and USDA material observations."""

import argparse
import gzip
import hashlib
import json
import struct
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
import rasterio
from affine import Affine
from park_output import publish
from rasterio.features import rasterize
from rasterio.warp import Resampling, reproject
from scipy.ndimage import binary_propagation, distance_transform_edt, gaussian_filter

DATA = Path(__file__).resolve().parents[2] / "public/data/sf"
OSM_URL = "https://api.openstreetmap.org/api/0.6/relation/7002077/full"
RINGS_SHA = "72ea9e3bb63bad1880e4dfe35cf076ddd51842681e88c9a5c505b428535f9ed9"
TILE = "m_3712213_sw_10_060_20220518"
TILE_SHA = "a3bb422c3d19065933df1220ef698bb5360fd6901f9599ec8a8f172ba48ff057"


def rings_from(source):
    doc = ET.parse(source)
    relation = doc.find("relation[@id='7002077']")
    tags = {t.get("k"): t.get("v") for t in relation.findall("tag")}
    if relation.get("version") != "5" or tags.get("surface") != "sand":
        raise ValueError("unrecognised upper track relation")
    nodes = {p.get("id"): [p.get("lon"), p.get("lat")] for p in doc.findall("node")}
    rings = {}
    for member in relation.findall("member"):
        way = doc.find(f"way[@id='{member.get('ref')}']")
        rings[member.get("role")] = [nodes[n.get("ref")] for n in way.findall("nd")]
    canonical = json.dumps(rings, sort_keys=True, separators=(",", ":")).encode()
    if hashlib.sha256(canonical).hexdigest() != RINGS_SHA:
        raise ValueError("upper track boundary coordinates have changed")
    return [np.array(rings[role], dtype=float) for role in ("outer", "inner")]


HEIGHT_SHA = "dcd75c27ee82c829ef162f502c3970867ecf04de7f95f1fe93901991d648c509"


def worn_surface(source, coverage, tone, rgbn, luma, ndvi, inner, x, z, grid):
    # Spectral evidence outside the playing surface describes wear, not a
    # change in mapped circulation. Require direct continuity
    # with the track so bright grass flecks cannot become isolated dirt.
    height_path = source / "CHM_SF_2m.tif"
    with height_path.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != HEIGHT_SHA:
            raise ValueError("unrecognised above-ground height survey")
    heights = np.full(coverage.shape, np.nan, np.float32)
    with rasterio.open(height_path) as ds:
        reproject(
            rasterio.band(ds, 1),
            heights,
            dst_crs="EPSG:4326",
            dst_transform=grid,
            dst_nodata=np.nan,
            resampling=Resampling.bilinear,
        )

    def smooth(lo, hi, value):
        t = np.clip((value - lo) / (hi - lo), 0, 1)
        return t * t * (3 - 2 * t)

    interior = rasterize(
        [{"type": "Polygon", "coordinates": [inner.tolist()]}],
        out_shape=coverage.shape,
        transform=Affine.translation(x, z),
        dtype="uint8",
    ).astype(bool)
    distance = distance_transform_edt(coverage < 0.5)
    # At clearly visible vegetation boundaries the 90th percentile inward
    # offset is 4.76 m, outward 1.72 m. Taper the limit in exceptional aprons.
    taper = 1 - smooth(
        np.where(interior, 5.0, 2.0), np.where(interior, 9.0, 4.5), distance
    )
    low = np.isfinite(heights) & (heights < 1.7)
    # Estimate the mineral fraction between the observed track and neighbouring
    # short turf instead of treating all pale, low-NDVI grass as bare ground.
    soil = (coverage > 0.98) & (ndvi < 0.10) & (luma > 150)
    turf = (
        low
        & (coverage == 0)
        & (distance < 26)
        & (ndvi > 0.16)
        & (luma > 105)
        & (luma < 166)
    )
    support = gaussian_filter(turf.astype(float), 8)

    def local_turf(values):
        weighted = gaussian_filter(np.where(turf, values, 0.0), 8)
        return np.where(
            support > 0.03,
            weighted / np.maximum(support, 1e-6),
            np.median(values[turf]),
        )

    grass_rgb = np.stack([local_turf(band) for band in rgbn[:3]])
    soil_rgb = np.median(rgbn[:3, soil], axis=1)[:, None, None]
    axis = soil_rgb - grass_rgb
    reflected = np.clip(
        np.sum((rgbn[:3] - grass_rgb) * axis, axis=0)
        / np.maximum(np.sum(axis * axis, axis=0), 1),
        0,
        1,
    )
    turf_ndvi = local_turf(ndvi)
    infrared = np.clip(
        (turf_ndvi - ndvi) / np.maximum(turf_ndvi - np.median(ndvi[soil]), 0.05), 0, 1
    )
    mineral = np.minimum(reflected, infrared) * smooth(115, 146, luma)
    potential = mineral * taper * low
    connected = binary_propagation(
        coverage >= 0.5, mask=(coverage > 0) | (potential > 0.13)
    )
    wear = (1 - coverage) * potential * connected
    # The stable track tone supplies the applied material in cast shadow.
    # Shaded grass is not used to extend a worn area.
    strength = coverage + wear
    centre = np.median(luma[(coverage > 0.98) & (ndvi < 0.19) & (luma > 148)])
    edge_tone = np.clip((luma / centre - 1) / 0.42 + 0.5, 0, 1)
    weighted = coverage * tone + wear * edge_tone
    print(
        f"Additional exposed mineral equivalent {wear.sum():.1f} m² over {np.count_nonzero(wear > 0.1)} cells"
    )
    return strength, weighted


def build(source, output, worn=False):
    rings = rings_from(source / "osm-polo-track-r7002077.xml")
    dem = DATA / "sf-elevation.bin.gz"
    with gzip.open(dem, "rb") as f:
        magic, size = struct.unpack("<4sI", f.read(8))
        if magic != b"EOEL":
            raise ValueError("unknown elevation projection")
        meta = json.loads(f.read(size))
    centre = np.array([meta["center"]["lon"], meta["center"]["lat"]])
    metres = np.array(
        [
            meta["projection"]["metersPerDegreeLon"],
            -meta["projection"]["metersPerDegreeLat"],
        ]
    )
    outer, inner = [(r - centre) * metres for r in rings]
    padding = 7 if worn else 2
    x, z = np.floor(outer.min(axis=0)).astype(int) - padding
    w, h = np.ceil(outer.max(axis=0)).astype(int) + padding - [x, z]
    geometry = {"type": "Polygon", "coordinates": [outer.tolist(), inner.tolist()]}
    subsamples = 8
    high = rasterize(
        [geometry],
        out_shape=(h * subsamples, w * subsamples),
        transform=Affine.translation(x, z) * Affine.scale(1 / subsamples),
        dtype="uint8",
    )
    coverage = high.reshape(h, subsamples, w, subsamples).mean(axis=(1, 3))
    tile = source / (TILE + ".tif")
    with tile.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != TILE_SHA:
            raise ValueError("unrecognised NAIP survey")
    grid = (
        Affine.translation(*centre)
        * Affine.scale(*(1 / metres))
        * Affine.translation(x, z)
    )
    rgbn = np.zeros((4, h, w), np.float32)
    with rasterio.open(tile) as ds:
        for band, target in enumerate(rgbn, 1):
            reproject(
                rasterio.band(ds, band),
                target,
                dst_crs="EPSG:4326",
                dst_transform=grid,
                resampling=Resampling.average,
            )
    red, green, blue, nir = rgbn
    luma = 0.2126 * red + 0.7152 * green + 0.0722 * blue
    ndvi = (nir - red) / np.maximum(nir + red, 1)
    core = (coverage > 0.98) & (ndvi < 0.19)
    median = np.median(luma[core])
    # Shadows and intervening crowns should be lit by the runtime scene. Fill
    # their unobservable mineral response from adjacent unshaded track cells.
    seen = core & (luma > 0.82 * median)
    confidence = gaussian_filter(seen.astype(float), 3)
    tone = np.clip((luma / np.median(luma[seen]) - 1) / 0.42 + 0.5, 0, 1)
    support = gaussian_filter(tone * seen, 3) / np.maximum(confidence, 1e-8)
    tone = np.where(seen, tone, np.where(confidence > 0.08, support, 0.5))
    strength, weighted = (
        worn_surface(source, coverage, tone, rgbn, luma, ndvi, inner, x, z, grid)
        if worn
        else (coverage, coverage * tone)
    )
    pixels = np.rint(255 * np.stack([strength, weighted], axis=-1)).astype("uint8")
    payload = struct.pack("<4siiII", b"EOU1", x, z, w, h) + pixels.tobytes()
    packed = gzip.compress(payload, compresslevel=9, mtime=0)
    name = "golden-gate-park-upper-wear" if worn else "golden-gate-park-upper-track"
    publish(output / (name + ".bin.gz"), packed)
    notice = f"""Golden Gate Park Polo Fields upper dirt track. Each one-metre cell stores fractional track coverage and a bounded, coverage-weighted mineral brightness residual. The hole excludes the cycling oval and playing fields. Shadows and vegetation do not provide mineral brightness. No RGB photograph is distributed.
© OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright. Relation 7002077 v5, outer way 476267887 and inner way 476267883. Source {OSM_URL}. SHA-256 of the canonical ring coordinates {RINGS_SHA}.
USDA FPAC-BC Geospatial Enterprise Operations, National Agriculture Imagery Program, California 2022, public domain. https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/ca_{TILE} SHA-256 {TILE_SHA}.
Site use documented by San Francisco Recreation and Park Department, https://sfrecpark.org/1864/Sports-and-Fitness.
Projection from sf-elevation.bin.gz SHA-256 {hashlib.sha256(dem.read_bytes()).hexdigest()}. Generated with native/tools/build-polo-upper-track.py. Derived database distributed under ODbL 1.0. Output SHA-256 {hashlib.sha256(packed).hexdigest()}.
"""
    if worn:
        notice = notice.replace(
            "fractional track coverage",
            "fractional optical mineral coverage across the track and adjoining wear patches",
        )
        notice += f"""The opt-in worn verge includes connected clear-ground mineral observations beside the mapped footprint and preserves the mapped track separately. Individual centimetre-scale grains and blades are inferred. Kyle Kristian Kabasares (2025), A 2-Meter Resolution Height Above Ground Map of San Francisco from USGS 3DEP Airborne LiDAR Data, v1. https://doi.org/10.5281/zenodo.15443630. CC BY 4.0, https://creativecommons.org/licenses/by/4.0/. Reprojected and used to exclude returns above the visible soil. CHM_SF_2m.tif SHA-256 {HEIGHT_SHA}.
"""
    publish(output / (name + ".NOTICE.txt"), notice)
    print(
        f"{w} × {h} cells, {coverage.sum():.1f} m² of track, {seen.sum()} mineral observations; median RGB {np.median(rgbn[:3, seen], axis=1)}"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="off-repository survey directory")
    parser.add_argument("--out", type=Path, default=DATA)
    parser.add_argument(
        "--worn-edges",
        action="store_true",
        help="build the observed mineral-to-grass transition",
    )
    args = parser.parse_args()
    build(args.source, args.out, args.worn_edges)
