#!/usr/bin/env python3
"""The survey set's provenance manifest, native/assets/survey-manifest.json.

A port of native/tools/survey-manifest.mjs for machines without Node: the same
inputs, checks and output, byte for byte. Every file the owner-approved survey
folder holds is re-hashed from disk (path relative to the root, bytes,
SHA-256), grouped as the download manifest groups them, with each group's
publisher, licence and attribution. Nothing is downloaded; a file whose size
or hash differs from the download manifest's stops the script.

  python3 native/tools/survey_manifest.py [root]      # or EO_SURVEY_ROOT

Inputs under the root: MANIFEST.json (groups E1, B1, S1, S2 and the lidar
groups L*, whose files were not fetched) and A1/manifest.json (the NAIP tiles
and their grid). Keep GROUPS and the wording below in step with the .mjs.
"""
import hashlib
import json
import os
import sys
from pathlib import Path

from js_json import stringify

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / 'assets' / 'survey-manifest.json'

# What each group is and how it is credited (survey-manifest.mjs `GROUPS`).
GROUPS = {
    'A1': {
        'what': 'USDA NAIP 0.6 m RGB aerial imagery over the Golden Gate photo spots, plain longitude/latitude (EPSG:4326) JPEG tiles',
        'publisher': 'USDA Farm Service Agency, National Agriculture Imagery Program (NAIP), served by the USGS National Map image service USGSNAIPImagery',
        'licence': 'Public domain (U.S. Government work; https://www.usa.gov/publicdomain/label/1.0/)',
        'attribution': 'Imagery: USDA NAIP, via the U.S. Geological Survey National Map',
    },
    'E1': {
        'what': 'USGS 3D Elevation Program 1 m DEM GeoTIFFs (UTM zone 10N NAD83, NAVD88 metres)',
        'publisher': 'U.S. Geological Survey, The National Map',
        'licence': 'Public domain (U.S. Government work)',
        'attribution': 'U.S. Geological Survey, 3D Elevation Program',
    },
    'B1': {
        'what': 'NOAA NCEI Continuously Updated Digital Elevation Model (CUDEM) 1/9 arc-second topobathy GeoTIFFs (NAD83 geographic, NAVD88 metres)',
        'publisher': 'NOAA National Centers for Environmental Information',
        'licence': 'Public domain (U.S. Government work)',
        'attribution': 'NOAA National Centers for Environmental Information, CUDEM',
    },
    'S1': {
        'what': 'Poly Haven scanned rock models (glTF, 2k diffuse, normal and ARM maps)',
        'publisher': 'Poly Haven (polyhaven.com)',
        'licence': 'CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/)',
        'attribution': 'Poly Haven (polyhaven.com), CC0; no attribution required',
    },
    'S2': {
        'what': 'Poly Haven scanned grass and shrub models (glTF, 2k diffuse, normal and ARM maps)',
        'publisher': 'Poly Haven (polyhaven.com)',
        'licence': 'CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/)',
        'attribution': 'Poly Haven (polyhaven.com), CC0; no attribution required',
    },
}


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(8 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def main():
    arg = sys.argv[1] if len(sys.argv) > 1 else os.environ.get('EO_SURVEY_ROOT')
    if not arg:
        sys.exit('usage: survey_manifest.py <root> (or set EO_SURVEY_ROOT)')
    root = Path(arg).resolve()
    out = Path(os.environ.get('EO_SURVEY_MANIFEST_OUT', OUT))
    read = lambda p: json.loads((root / p).read_text(encoding='utf-8'))

    def hashed(rel, expect):
        p = root / rel
        if not p.exists():
            raise SystemExit(f'{rel}: listed but not on disk')
        size, digest = p.stat().st_size, sha256(p)
        if 'bytes' in expect and expect['bytes'] != size:
            raise SystemExit(f"{rel}: {size} bytes, the download manifest says {expect['bytes']}")
        if expect.get('sha256') and expect['sha256'] != digest:
            raise SystemExit(f"{rel}: sha256 {digest}, the download manifest says {expect['sha256']}")
        e = {'path': rel, 'bytes': size, 'sha256': digest}
        if expect.get('url'):
            e['url'] = expect['url']
        return e

    top = read('MANIFEST.json')
    naip = read('A1/manifest.json')
    sets = [{'group': 'A1', 'id': 'naip-rgb', **GROUPS['A1'], 'complete': True, 'grid': naip['grids']['rgb'], 'files': [hashed(f"A1/{f['file']}", f) for f in naip['files']]}]
    lidar = []
    for it in top['items']:
        if it['group'].startswith('L'):
            lidar.append({'group': it['group'], 'file': it['file'], 'publisher': it.get('publisher'), 'licence': it.get('license'), 'complete': False})
            continue
        g = GROUPS.get(it['group'])
        if not g:
            raise SystemExit(f"unknown group {it['group']}")
        if not it.get('complete'):
            raise SystemExit(f"{it['group']} {it['file']}: incomplete in the download manifest")
        sets.append({'group': it['group'], 'id': it['file'], **g, 'complete': True, 'files': [hashed(f['path'], f) for f in it['files']]})
    total = sum(f['bytes'] for s in sets for f in s['files'])
    manifest = {
        'schema': 'eo-survey-manifest-v1',
        'generatedBy': 'native/tools/survey-manifest.mjs',
        'rootEnv': 'EO_SURVEY_ROOT',
        'note': 'Owner-approved survey and scan files for the Golden Gate area, kept outside the repository; paths are relative to the root. eo-farshore survey readers check every file they open against bytes and sha256 here.',
        'downloadNote': top.get('note'),
        'totalBytes': total,
        'sets': sets,
        'notFetched': {
            'reason': 'The USGS lidar point clouds (groups L*) were not fetched: the server answered HTTP 429 to every request (download manifest note).',
            'files': lidar,
        },
    }
    out.write_text(stringify(manifest) + '\n', encoding='utf-8')
    nfiles = sum(len(s['files']) for s in sets)
    print(f'wrote {out}: {len(sets)} sets, {nfiles} files, {total / 1e6:.1f} MB; {len(lidar)} lidar files recorded as not fetched')


main()
