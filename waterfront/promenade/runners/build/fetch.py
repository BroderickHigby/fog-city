"""Download the pinned Microsoft Rocketbox (MIT) inputs for the promenade's runners.
Usage: python3 fetch.py OUTPUT_DIRECTORY [CHARACTER ...]
For each character in runners.json (or the ones named): its FBX and the colour, normal and
opacity textures the FBX names (specular maps are not used), plus the idle/walk/run clips for
its gender. Writes OUTPUT_DIRECTORY/source-manifest.json with a SHA-256 for every input.
Python 3 standard library only. Files already present are read, not downloaded again.
"""
from pathlib import Path
import hashlib, json, re, sys, urllib.request

HERE = Path(__file__).parent
spec = json.loads((HERE / 'runners.json').read_text())
commit = spec['commit']
base = f'https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/{commit}/'
out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
only = set(sys.argv[2:])
records = []

def get(path: str, dest: Path) -> bytes:
    if dest.exists():
        data = dest.read_bytes()
    else:
        data = urllib.request.urlopen(base + path, timeout=300).read()
        dest.write_bytes(data)
    records.append({'path': path, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
    return data

for clip in sorted({c for g in spec['clips'].values() for c in g.values()}):
    get('Assets/Animations/' + clip, out / Path(clip).name)
for ch in spec['characters']:
    if only and ch['source'] not in only: continue
    folder = f"Assets/Avatars/{ch['group']}/{ch['source']}"
    (out / ch['source']).mkdir(exist_ok=True)
    fbx = get(f"{folder}/Export/{ch['source']}.fbx", out / ch['source'] / f"{ch['source']}.fbx")
    names = sorted({m.decode() for m in re.findall(rb'([A-Za-z0-9_]+\.tga)', fbx)})
    names = [n for n in names if 'specular' not in n]
    if not names: raise SystemExit(f"no textures named in {ch['source']}.fbx")
    for name in names:
        get(f"{folder}/Textures/{name}", out / ch['source'] / name)
(out / 'source-manifest.json').write_text(json.dumps({'repository': 'https://github.com/microsoft/Microsoft-Rocketbox', 'commit': commit, 'files': records}, indent=2) + '\n')
print(f'{len(records)} files')
