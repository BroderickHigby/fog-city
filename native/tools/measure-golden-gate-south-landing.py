#!/usr/bin/env python3
"""Extract the Golden Gate's landward pavement from the registered USGS survey."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import gzip
import hashlib
import io
import json
from pathlib import Path
from urllib.request import urlopen

import laspy
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
SOURCE = 'https://s3-us-west-2.amazonaws.com/usgs-lidar-public/CA_SanFrancisco_1_B23'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=ROOT / 'external/survey/bridge-roads')
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    inputs = {}

    def read(key):
        path = args.cache / key.replace('/', '_')
        if not path.exists():
            with urlopen(f'{SOURCE}/{key}', timeout=45) as source:
                path.write_bytes(source.read())
        data = path.read_bytes()
        inputs[key] = hashlib.sha256(data).hexdigest()
        return data

    city_path = 'public/data/sf/sf-city.json.gz'
    landmarks_path = 'native/eo-landmarks/data/landmarks-js.json'
    with gzip.open(ROOT / city_path, 'rt') as cities:
        projection = json.load(cities)['meta']
    gate = json.loads((ROOT / landmarks_path).read_text())['goldenGate']
    local_hashes = [(path, hashlib.sha256((ROOT / path).read_bytes()).hexdigest())
                    for path in (city_path, landmarks_path)]
    south, north = [np.mean(list(gate['towerLegs'][end].values()), axis=0) for end in ('south', 'north')]
    axis = (north - south) / np.linalg.norm(north - south)
    cross = np.array([-axis[1], axis[0]])
    abutment = (np.array(gate['wayEnds']['south']) - south) @ axis
    # The short roadway before the bridge is exposed. Sample further inland
    # to bound the tie to the two existing Presidio Parkway carriageways.
    stations = np.arange(-38.0, 0.01, 1.0)
    lateral = np.arange(-10.0, 10.01, 2.0)
    paths = []
    for way in gate['carriageways']:
        points = np.array(way).reshape(-1, 2) - south
        points = np.column_stack((points @ axis, points @ cross))
        points = points[points[:, 0].argsort()]
        first, second = points[:2]
        slope = (second[1] - first[1]) / (second[0] - first[0])
        ch = abutment + stations
        paths.append(np.where(ch < first[0], first[1] + (ch - first[0]) * slope,
                              np.interp(ch, points[:, 0], points[:, 1])))
    offset = np.mean(paths, axis=0)
    centers = south + (abutment + stations)[:, None] * axis + offset[:, None] * cross
    coords = (centers[:, None, :] + lateral[None, :, None] * cross).reshape(-1, 2)
    origin, degrees = projection['center'], projection['projection']
    lon = np.deg2rad(origin['lon'] + coords[:, 0] / degrees['metersPerDegreeLon'])
    lat = np.deg2rad(origin['lat'] - coords[:, 1] / degrees['metersPerDegreeLat'])
    mx, my = 6378137 * lon, 6378137 * np.arcsinh(np.tan(lat))
    radius = 1.0 / np.cos(lat)
    extent = json.loads(read('ept.json'))['bounds']
    tiles = {}

    def visit(node):
        for key, count in json.loads(read(f'ept-hierarchy/{node}.json')).items():
            level, x, y, z = map(int, key.split('-'))
            size = (extent[3] - extent[0]) / 2 ** level
            a, b, low = (extent[i] + j * size for i, j in enumerate((x, y, z)))
            if level > 9 or low > 100 or low + size < 0:
                continue
            ids = np.flatnonzero((mx >= a-radius) & (mx <= a+size+radius)
                                & (my >= b-radius) & (my <= b+size+radius))
            if not len(ids):
                continue
            if count == -1 and key != node:
                visit(key)
            elif count > 0:
                tiles[key] = ids
    visit('0-0-0-0')

    def sample(key):
        cloud = laspy.read(io.BytesIO(read(f'ept-data/{key}.laz')))
        x, y, z = (np.asarray(v) for v in (cloud.x, cloud.y, cloud.z))
        classification = np.asarray(cloud.classification)
        return [(i, z[near & (classification == 17)], z[near & (classification == 2)])
                for i in tiles[key] for near in [(x-mx[i])**2 + (y-my[i])**2 <= radius[i]**2]]

    returns = [[[], []] for _ in coords]
    with ThreadPoolExecutor(6) as pool:
        for batch in pool.map(sample, sorted(tiles)):
            for i, deck, ground in batch:
                returns[i][0].extend(deck)
                returns[i][1].extend(ground)
    rows = []
    evidence = []
    for i, station in enumerate(stations):
        samples = []
        for j, u in enumerate(lateral):
            deck, ground = returns[i * len(lateral) + j]
            # Ground on the hillside below the abutment is a distinct level.
            # The band follows the exposed Presidio and bridge pavement.
            deck = [y for y in deck if 54 <= y <= 58.5]
            ground = [y for y in ground if 54 <= y <= 58.5]
            values = deck if len(deck) >= 5 else ground
            if len(values) < 5:
                raise ValueError(f'Missing pavement returns at {station:g} m, {u:g} m')
            samples.append(float(np.median(values)))
        bank, height = np.polyfit(lateral, samples, 1)
        residual = np.max(np.abs(samples - height - bank * lateral))
        if residual > 0.08:
            raise ValueError(f'Pavement fit residual at {station:g} m is {residual:.3f} m')
        rows.append((station, offset[i] - offset[-1], height, bank))
        evidence.append(f'{station:g} m: {len(samples)} observed discs, maximum section residual {residual:.3f} m.')

    lines = ['//! Source plan metres, NAVD88 metres and transverse slope.',
             '//! Generated by native/tools/measure-golden-gate-south-landing.py.', '',
             f'pub const ORIGIN: [f64; 2] = [{centers[-1, 0]:.10f}, {centers[-1, 1]:.10f}];',
             f'pub const AXIS: [f64; 2] = [{axis[0]:.12f}, {axis[1]:.12f}];',
             'pub const SECTIONS: &[[f64; 4]] = &[']
    lines.extend(f'    [{s:.1f}, {u:.6f}, {y:.4f}, {bank:.6f}],' for s, u, y, bank in rows)
    contents = '\n'.join([*lines, '];', ''])
    dest = ROOT / 'native/eo-data/src/golden_gate_south_landing_readings.rs'
    dest.write_text(contents)
    notice = ROOT / 'native/eo-data/data/golden-gate-south-landing.NOTICE.txt'
    notice.write_text('\n'.join([
        'USGS 3D Elevation Program, CA_SanFrancisco_1_B23. Public domain (US Government work).',
        SOURCE,
        'EPSG:3857 horizontal, NAVD88 vertical metres. 1 m discs across the roadway.',
        'Prefer at least five class 17 returns then at least five class 2 returns within the observed paving band.',
        'The projection follows the mapped Golden Gate carriageways (OpenStreetMap contributors, ODbL),',
        'and the registered tower axes in native/eo-landmarks/data/landmarks-js.json.',
        f'Generated table SHA-256 {hashlib.sha256(contents.encode()).hexdigest()}', '',
        *evidence, '', 'Local input SHA-256:', *[f'{digest}  {path}' for path, digest in local_hashes],
        '', 'USGS input SHA-256:', *[f'{digest}  {key}' for key, digest in sorted(inputs.items())], '',
    ]))


if __name__ == '__main__':
    main()
