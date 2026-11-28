#!/usr/bin/env python3
"""Regenerate W4 cable-housing elevations from the registered USGS point cloud.

Coordinates are physical metres from the exported W4 center. The samplers
follow the two lid strips and the cable approaching each end. The paired
chamfers and cable entrances are identified on Caltrans/Ambridge Sheet E8.
Requires numpy and laspy[lazrs], as the bridge-road survey does.
"""
import argparse
from pathlib import Path
from urllib.request import urlopen
from concurrent.futures import ThreadPoolExecutor
import gzip, io, json, math, hashlib
import laspy
import numpy as np

repo = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--cache', type=Path, default=repo/'external/survey/bridge-roads')
cache = parser.parse_args().cache
base='https://s3-us-west-2.amazonaws.com/usgs-lidar-public/CA_SanFrancisco_1_B23'
cache.mkdir(exist_ok=True)
hashes={}
def read(key):
    name=key.replace('/','_')
    for folder in (repo/'external/survey/bridge-roads',cache):
        p=folder/name
        if p.is_file():
            data=p.read_bytes()
            break
    else:
        with urlopen(f'{base}/{key}',timeout=20) as reply:
            data=reply.read()
        (cache/name).write_bytes(data)
    hashes[key]=hashlib.sha256(data).hexdigest()
    return data
with gzip.open(repo/'public/data/sf/sf-city.json.gz') as f:
    meta=json.load(f)['meta']
crs,unit=meta['center'],meta['projection']
data=json.loads((repo/'native/eo-landmarks/data/landmarks-js.json').read_text())['bayBridgeWest']
origin=np.array(data['centerAnchorage']['centre'])
axis=np.array(data['towers'][3]['centre'])-np.array(data['towers'][0]['centre'])
axis=axis/np.linalg.norm(axis)
across=np.array([-axis[1],axis[0]])
R=6378137
def mercator(x,z):
    lon=math.radians(crs['lon']+x/unit['metersPerDegreeLon'])
    lat=math.radians(crs['lat']-z/unit['metersPerDegreeLat'])
    return R*lon,R*math.asinh(math.tan(lat))
xc,yc=mercator(*origin)
ext=json.loads(read('ept.json'))['bounds']
keys=set()
def walk(node):
    for key,num in json.loads(read('ept-hierarchy/'+node+'.json')).items():
        lv,i,j,k=map(int,key.split('-')); size=(ext[3]-ext[0])/2**lv
        x,y,z=(ext[t]+index*size for t,index in enumerate((i,j,k)))
        if abs(x+size/2-xc)>80+size/2 or abs(y+size/2-yc)>80+size/2 or z>108 or z+size<60:
            continue
        if num==-1 and key!=node:
            walk(key)
        elif num>0:
            keys.add(key)
walk('0-0-0-0')
def load(key):
    p=laspy.read(io.BytesIO(read('ept-data/'+key+'.laz')))
    x,y,h,c=[np.asarray(v) for v in (p.x,p.y,p.z,p.classification)]
    xx=(np.rad2deg(x/R)-crs['lon'])*unit['metersPerDegreeLon']-origin[0]
    zz=(crs['lat']-np.rad2deg(np.arctan(np.sinh(y/R))))*unit['metersPerDegreeLat']-origin[1]
    t=xx*axis[0]+zz*axis[1]
    s=xx*across[0]+zz*across[1]
    seen=(abs(t)<54)&(abs(s)<25)&(h>58)&(h<105)
    return np.column_stack((t[seen],s[seen],h[seen],c[seen]))
with ThreadPoolExecutor(4) as pool:
    points=np.vstack(list(pool.map(load,sorted(keys))))

# Narrow longitudinal cuts sample the flat plate between ribs and the
# sloped ends. A bridge-deck return in the same cut supplies the datum.
def road_y(station):
    hits = (
        (abs(points[:, 0] - station) < .28)
        & (abs(points[:, 1] - 1.7) < 5.)
        & (points[:, 2] > 76.)
        & (points[:, 3] == 17)
    )
    if hits.sum() < 20:
        raise ValueError(f"W4 upper deck not observed at {station}")
    return np.median(points[hits, 2])


def cut(station, side, deck):
    hits = (
        (abs(points[:, 0] - station) < .28)
        & (abs(points[:, 1] - side) < .45)
        & (points[:, 2] > deck + 2.7)
        & (points[:, 2] < deck + 6.6)
    )
    if hits.sum() < 12:
        raise ValueError(f"W4 lid not observed at {station}, offset {side}")
    return np.median(points[hits, 2])


stations = [-24.4, -23., -21., -12., -1.5, 12., 19., 23., 24., 25., 26.3]
rows = []
for t in stations:
    deck = road_y(t)
    a, b = (cut(t, side, deck) for side in (-8.6, 11.65))
    if abs(a - b) > .16:
        raise ValueError(f"W4 side roofs disagree at {t}")
    rows.append([t, round(float((a + b) / 2. - deck), 2)])

widths = []
for t in (-18., -12., 10., 14., 22.):
    deck = road_y(t)
    for band, side in [((-11., -6.), -8.6), ((9., 14.), 11.65)]:
        z = cut(t, side, deck)
        hits = (
            (abs(points[:, 0] - t) < .28)
            & (points[:, 1] > band[0])
            & (points[:, 1] < band[1])
            & (abs(points[:, 2] - z) < .05)
        )
        if hits.sum() < 50:
            raise ValueError(f"W4 lid edges not observed at {t}, offset {side}")
        edges = np.quantile(points[hits, 1], [.01, .99])
        widths.append(edges[1] - edges[0])

entries = []
for stations_at_end in ((-31., -29., -27.), (28., 30., 32.)):
    heights = []
    for t in stations_at_end:
        deck = road_y(t)
        hits = (
            (abs(points[:, 0] - t) < .55)
            & (abs(points[:, 1] - 11.5) < .22)
            & (abs(points[:, 2] - deck - 2.) < .35)
        )
        if hits.sum() < 10:
            raise ValueError(f"W4 cable above deck not observed at {t}")
        heights.append(np.median(points[hits, 2]) - deck)
    # 3DEP samples the top of the main cable. The housing drawings and the
    # bridge cable diameter locate the axis of its entry below that surface.
    entries.append(round(float(np.median(heights) - data["dimensions"]["cableDiameterM"] / 2.), 2))

out = repo / "native/eo-landmarks/data/bay-center-anchorage.json"
result = {
    "roof": rows,
    "roof_width_m": round(float(np.median(widths)), 2),
    "cable_axis_heights_m": entries,
}
out.write_text(json.dumps(result, indent=2) + "\n")
notice = [
    "Source: USGS 3D Elevation Program, CA_SanFrancisco_1_B23, public domain.",
    "Index: " + base + "/ept.json",
    "Design corroboration: California Department of Public Works / American Bridge Co.,",
    "West Bay Crossing Center Anchorage, Sheet E8, August 1934, HAER CA-32-372.",
    "https://www.loc.gov/pictures/collection/hh/item/ca1352.photos.192976p/",
    "Roof rows: chainage from the recorded W4 center and height over the observed",
    "upper road, in physical metres. The two roof bands agree within 0.16 m.",
    "Roof width is the median lidar roof extent. The cable axis is reconstructed",
    "from upper tube returns and the existing cable diameter; the two sides use",
    "that elevation on the modeled cable planes, registering to the road.",
    "Rebuild: python3 native/tools/measure-bay-center-anchorage.py",
    "Output SHA-256: " + hashlib.sha256(out.read_bytes()).hexdigest(), "",
    "Source SHA-256 and path:",
]
out.with_suffix(".NOTICE.txt").write_text("\n".join(notice + [
    f"{digest}  {key}" for key, digest in sorted(hashes.items())
]) + "\n")
print(f"{len(rows)} roof sections from {len(keys)} USGS tiles: {result}")
