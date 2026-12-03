"""Reconstruct the connected outer foliage surface from the survey return density."""

import struct

import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes


def canopy_mesh(xy, height, flights, held_out, patches, offset):
    # Retain the measured surface around shoots connected to ground supports.
    # All distances and heights here are survey metres, before native world scaling.
    centre = np.column_stack((patches[:, :2], patches[:, 2] + 0.5 * patches[:, 3]))
    q = np.column_stack((xy, height))
    q = q[flights != held_out]
    tree = cKDTree(centre)
    dist, _ = tree.query(q)
    q = q[dist <= 1.1]
    cell = np.array([0.31, 0.31, 0.25])
    lo = q.min(axis=0) - [1.85, 1.85, 1.5]
    index = np.floor((q - lo) / cell).astype(int)
    shape = index.max(axis=0) + 1 + np.array([6, 6, 6])
    flat = np.ravel_multi_index(index.T, shape)
    hits = np.bincount(flat, minlength=np.prod(shape)).reshape(shape)
    # Limit the contribution of repeatedly visible isolated twigs. Building the
    # surface from occupied cells keeps the gaps between separate stands.
    density = gaussian_filter(np.minimum(hits, 3).astype("f4") / 3, [1.2, 1.2, 1.15])
    del hits
    vertices, _, _, _ = marching_cubes(density, level=0.18, allow_degenerate=False)
    surface = lo + (vertices + 0.5) * cell
    # One representative survey surface point per small spray cluster. Keep a
    # point on the measured surface, including in concavities and open crowns.
    bins = np.floor((surface - lo) / 0.70).astype(int)
    _, group = np.unique(bins, axis=0, return_inverse=True)
    counts = np.bincount(group)
    means = np.column_stack([np.bincount(group, weights=c) / counts for c in surface.T])
    distance = np.sum((surface - means[group]) ** 2, axis=1)
    order = np.lexsort((distance, group))
    sites = surface[order[np.r_[True, np.diff(group[order]) != 0]]]
    # Adjacent canopy density and cover overhead shade the inner foliage.
    g = ((sites - lo) / cell - 0.5).T
    above = g.copy()
    above[2] += 2.0
    shade = np.clip(1.0 - 0.60 * map_coordinates(density, above, order=1), 0.63, 1.0)
    coords = np.rint((sites - [*offset, 0.0]) * 100).astype(np.int64)
    if (
        coords[:, :2].min() < 0
        or coords[:, :2].max() > 65535
        or coords[:, 2].min() < -32768
        or coords[:, 2].max() > 32767
    ):
        raise ValueError("hedge crown extends beyond its storage bounds")
    records = np.empty(
        len(sites),
        dtype=np.dtype(
            [
                ("x", "<u2"),
                ("z", "<u2"),
                ("h", "<i2"),
                ("shade", "u1"),
                ("anchor", "<u2"),
            ]
        ),
    )
    records["x"], records["z"], records["h"] = coords.T
    if len(centre) > 65535:
        raise ValueError("too many supported canopy patches")
    records["anchor"] = tree.query(sites)[1]
    records["shade"] = np.rint(255 * shade)
    print(f"Observed foliage envelope: {len(sites):,} surface samples", flush=True)
    return struct.pack("<I", len(sites)) + records.tobytes()
