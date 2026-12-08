#!/usr/bin/env python3
"""Build crow-v1: the American crow (Corvus brachyrhynchos) in public/assets/animals/.

Headless build with the pinned Blender 5.3.0 by build-crow-v1.py (beside this file) from
the owner's rigged source in the off-repo asset store (artifacts/tripo/crow-v1/, restore with
`npm run assets:pull crow-v1`). Kept separate from animals-v1 so animals-v1's recipe digest
stays byte-identical.

Writes (from the repository root):
  public/assets/animals/crow-closed-lod{0..3}.glb      wings folded (on the ground / perched)
  public/assets/animals/crow-open-lod{0..3}.glb        wings spread (taking off, flying, landing)
  public/assets/animals/<name>.provenance.json         beside each GLB (bytes and sha256 checked at load)
  public/assets/animals/crow-v1.provenance.json        the set

Usage:
  python3 scripts/assets/animals/run-crow-v1.py --blender <Blender 5.3.0> [--staging DIR] [--jobs JOB ...]
  python3 scripts/assets/animals/run-crow-v1.py --check --blender <Blender 5.3.0> [--staging DIR]
  python3 scripts/assets/animals/run-crow-v1.py --verify
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
BUILD = HERE / 'build-crow-v1.py'
SRC = ROOT / 'artifacts' / 'tripo' / 'crow-v1'
OUT = ROOT / 'public' / 'assets' / 'animals'
SET_PROVENANCE = OUT / 'crow-v1.provenance.json'
LOCK = ROOT / 'artifacts' / 'ASSETS.lock.json'

PINNED_BLENDER = 'Blender 5.3.0'
JOBS = ['crow-closed', 'crow-open']

GENERATOR = 'Tripo (paid plan, owner-held; material IDs tripo_material_8f8406e3 and tripo_material_f8b18dd8)'
COPYRIGHT_OWNER = 'Duola (the Earth Online owner)'
LICENCE = ('Owner-held: the scans were generated on the owner\'s paid Tripo plan and rigged and animated for the owner; '
           'redistributed in this repository with the owner\'s permission as part of the game (see THIRD_PARTY_NOTICES.md)')
STATUS = 'candidate; in-game and blind visual review required'

TRIPO_TERMS = dict(url='https://www.tripo3d.ai/terms', updated='2026-11-13')
AI_GENERATOR = 'Tripo'
AI_EXTRAS = {'aiGenerated': True, 'aiGenerator': AI_GENERATOR}
AI_LABEL_PREFIX = f'{AI_GENERATOR} (AI-generated scan); retopologised, rigged and exported with '
USE_CONDITIONS = dict(
    aiGenerated=True, aiGenerator=AI_GENERATOR,
    statement=('AI-generated: made from 3D scans generated with Tripo, an AI 3D generator, on the owner\'s paid plan, '
               'then retopologised, rigged and animated. Under Tripo\'s terms (section 3.2) these models may not be used, '
               'and no third party may be permitted to use them, to develop, train or improve AI or machine-learning '
               'models that compete with Tripo (Holymolly); and the AI label they carry may not be removed, altered or '
               'obscured.'),
    label=(f'each GLB\'s asset block: generator starts with "{AI_LABEL_PREFIX}", '
           f'extras = {json.dumps(AI_EXTRAS)}; keep both in any re-export'),
    terms=dict(TRIPO_TERMS, sections={
        '3.2': 'no removing, altering or obscuring a label, watermark or metadata that shows an output was generated or '
               'manipulated by AI; no using outputs, or permitting a third party to use them, to develop, train or improve '
               'AI that competes with Tripo (Holymolly)',
        '5.2.2': 'a paid user may publish and license the outputs'}),
)

SOURCES = {
    'american_crow_rigged.blend': dict(
        role='the American crow: Bird_Mesh_Idle (wings folded, Tripo scan) and Bird_Mesh_Fly (wings spread, Tripo scan) '
             'on Bird_Rig (52 bones), eyelid and beak-interior meshes, actions Bird_Walk, Bird_Idle, Bird_Eat, Bird_Fly, '
             'Bird_Land, Bird_Walk_And_Fly at 24 fps; rigged and animated for the owner'),
}
ANIMALS = {
    'crow-closed': dict(animal='American crow (Corvus brachyrhynchos)',
                        variant='wings folded: walking, idling, eating and perched',
                        rigged='american_crow_rigged.blend',
                        clips=['Walk', 'Idle', 'Eat', 'Fly', 'TakeOff', 'Land']),
    'crow-open': dict(animal='American crow (Corvus brachyrhynchos)',
                      variant='wings spread: taking off, flying and landing',
                      rigged='american_crow_rigged.blend',
                      clips=['Walk', 'Idle', 'Eat', 'Fly', 'TakeOff', 'Land']),
}
CONSUMER = ('native/eo-agents/src/creatures.rs (the creature class; every GLB read through props::read_verified_glb, '
            'which refuses a file whose bytes or SHA-256 differ from this provenance)')
CONTRACT = ('metres, +Y up, the animal facing +Z; one skin of deform bones only (the same 52 Bird_Rig joints, in the same '
            'order, in every LOD and in both crow meshes); one mesh node with one triangle primitive (POSITION, NORMAL, '
            'TEXCOORD_0, JOINTS_0, WEIGHTS_0, indices); one single-sided material, in LOD0 with embedded baseColor (JPEG), '
            'normal (PNG) and metallicRoughness (JPEG) textures, in LOD1-3 without textures (drawn with LOD0\'s atlas on '
            'the same UVs); sampled clips (LINEAR, STEP for a channel that holds still) in LOD0 only; every GLB carries '
            'Tripo\'s AI label in its asset block (generator and extras, see useConditions)')
METHOD = ('voxel remesh of the rigged scan at rest, collapse decimation, shrinkwrap onto the voxel skin; '
          'weights transferred from the scan (4 influences, normalised) and unskinned back to rest; diffused shading '
          'normals; one Cycles-baked atlas; LOD1-2 decimated from LOD0, LOD3 from a coarse 4 mm voxel copy of LOD0')


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def file_sha(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def rel(path: Path) -> str:
    return path.resolve().relative_to(ROOT).as_posix()


def read_glb(data: bytes) -> tuple[dict, bytes]:
    magic, version, total = struct.unpack_from('<4sII', data, 0)
    if magic != b'glTF' or version != 2 or total != len(data):
        raise ValueError('not a glTF 2.0 binary')
    off, doc, blob = 12, None, b''
    while off < total:
        clen, ctype = struct.unpack_from('<I4s', data, off)
        chunk = data[off + 8: off + 8 + clen]
        if ctype == b'JSON':
            doc = json.loads(chunk)
        elif ctype == b'BIN\x00':
            blob = chunk
        off += 8 + clen
    return doc, blob


def tag_ai(data: bytes) -> bytes:
    magic, version, total = struct.unpack_from('<4sII', data, 0)
    clen, ctype = struct.unpack_from('<I4s', data, 12)
    if magic != b'glTF' or version != 2 or total != len(data) or ctype != b'JSON':
        raise SystemExit('tag_ai: not a glTF 2.0 binary that opens with its JSON chunk')
    text = data[20:20 + clen].decode('utf-8')
    head = '{"asset":'
    if not text.startswith(head):
        raise SystemExit('tag_ai: the JSON chunk does not open with its asset block')
    asset, end = json.JSONDecoder().raw_decode(text, len(head))
    exporter = asset.get('generator', '')
    if not exporter or exporter.startswith(AI_GENERATOR):
        raise SystemExit(f'tag_ai: unexpected generator {exporter!r}')
    tagged = dict(asset, generator=AI_LABEL_PREFIX + exporter, extras=dict(asset.get('extras', {}), **AI_EXTRAS))
    body = (head + json.dumps(tagged, separators=(',', ':'), ensure_ascii=False) + text[end:].rstrip(' ')).encode('utf-8')
    body += b' ' * (-len(body) % 4)
    rest = data[20 + clen:]
    out = struct.pack('<4sII', b'glTF', 2, 20 + len(body) + len(rest)) + struct.pack('<I4s', len(body), b'JSON') + body + rest
    doc, blob = read_glb(data)
    doc2, blob2 = read_glb(out)
    if blob2 != blob or dict(doc2, asset=None) != dict(doc, asset=None) or doc2['asset'] != tagged:
        raise SystemExit('tag_ai: the patched GLB differs beyond its asset block')
    return out


def ai_label_problems(doc: dict) -> list[str]:
    asset = doc.get('asset', {})
    gen, extras = asset.get('generator', ''), asset.get('extras', {})
    problems = []
    if not gen.startswith(AI_LABEL_PREFIX) or len(gen) == len(AI_LABEL_PREFIX):
        problems.append(f'asset.generator {gen!r} lacks the AI label')
    if not isinstance(extras, dict) or any(extras.get(k) != v for k, v in AI_EXTRAS.items()):
        problems.append(f'asset.extras {extras!r} lacks {AI_EXTRAS}')
    return problems


def glb_facts(data: bytes, name: str, clips_expected: list[str] | None, textured: bool) -> dict:
    doc, blob = read_glb(data)
    problems = ai_label_problems(doc)
    acc = doc['accessors']
    meshes = doc.get('meshes', [])
    mesh_nodes = [n for n in doc['nodes'] if 'mesh' in n]
    if len(meshes) != 1 or len(mesh_nodes) != 1:
        problems.append(f'{len(meshes)} meshes on {len(mesh_nodes)} nodes (one wanted)')
    prims = meshes[0]['primitives'] if meshes else []
    if len(prims) != 1:
        problems.append(f'{len(prims)} primitives (one wanted)')
    prim = prims[0]
    if prim.get('mode', 4) != 4 or 'indices' not in prim:
        problems.append('the primitive is not indexed triangles')
    want = {'POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0'}
    have = set(prim['attributes'])
    if have != want:
        problems.append(f'attributes {sorted(have)} (want {sorted(want)})')
    pos = acc[prim['attributes']['POSITION']]
    triangles = acc[prim['indices']]['count'] // 3
    skins = doc.get('skins', [])
    joints = []
    if len(skins) != 1 or 'skin' not in mesh_nodes[0]:
        problems.append(f'{len(skins)} skins (one wanted, on the mesh node)')
    else:
        joints = [doc['nodes'][j]['name'] for j in skins[0]['joints']]
        if len(joints) > 256:
            problems.append(f'{len(joints)} joints (at most 256)')
    mats = doc.get('materials', [])
    if len(mats) != 1:
        problems.append(f'{len(mats)} materials (one wanted)')
    else:
        m = mats[0]
        pbr = m.get('pbrMetallicRoughness', {})
        for key, have_tex in (('baseColorTexture', 'baseColorTexture' in pbr),
                              ('metallicRoughnessTexture', 'metallicRoughnessTexture' in pbr),
                              ('normalTexture', 'normalTexture' in m)):
            if have_tex != textured:
                problems.append(f'the material {"has no" if textured else "has a"} {key}')
    n_images = len(doc.get('images', []))
    if n_images != (3 if textured else 0):
        problems.append(f'{n_images} images (want {3 if textured else 0})')
    images = []
    for img in doc.get('images', []):
        bv = doc['bufferViews'][img['bufferView']]
        b = blob[bv.get('byteOffset', 0): bv.get('byteOffset', 0) + bv['byteLength']]
        mime = img.get('mimeType')
        if mime not in ('image/jpeg', 'image/png'):
            problems.append(f'image {mime}')
        if mime == 'image/png':
            w, h = struct.unpack_from('>II', b, 16)
        else:
            i, w, h = 2, None, None
            while i < len(b) - 9:
                if b[i] != 0xFF:
                    i += 1
                    continue
                marker = b[i + 1]
                if marker in (0xC0, 0xC1, 0xC2):
                    h, w = struct.unpack_from('>HH', b, i + 5)
                    break
                seg = struct.unpack_from('>H', b, i + 2)[0]
                i += 2 + seg
        images.append(dict(mimeType=mime, px=[w, h], bytes=len(b), sha256=sha256(b)))
    for ext in doc.get('extensionsUsed', []):
        if ext in ('KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'EXT_texture_webp', 'KHR_texture_basisu'):
            problems.append(f'extension {ext}')
    clips = []
    for a in doc.get('animations', []):
        interp = sorted({s.get('interpolation', 'LINEAR') for s in a['samplers']})
        if not set(interp) <= {'LINEAR', 'STEP'}:
            problems.append(f'clip {a["name"]}: interpolation {interp}')
        inputs = {s['input'] for s in a['samplers']}
        dur = max(acc[i]['max'][0] for i in inputs)
        start = min(acc[i]['min'][0] for i in inputs)
        keys = max(acc[i]['count'] for i in inputs)
        clips.append(dict(name=a['name'], durationS=round(dur - start, 4), keyframes=keys,
                          channels=len(a['channels']), interpolation=interp))
    names = [c['name'] for c in clips]
    if clips_expected is not None and sorted(names) != sorted(clips_expected):
        problems.append(f'clips {names} (want {clips_expected})')
    if clips_expected is None and clips:
        problems.append(f'clips {names} in a file that should have none')
    if problems:
        raise SystemExit(f'{name}: breaks the GLB contract: ' + '; '.join(problems))
    asset = doc.get('asset', {})
    gen = asset.get('generator', '')
    return dict(triangles=triangles, vertices=pos['count'],
                boundsM=dict(min=[round(x, 4) for x in pos['min']], max=[round(x, 4) for x in pos['max']]),
                joints=joints, clips=clips, images=images,
                exporter=gen[len(AI_LABEL_PREFIX):],
                aiLabel={'asset.generator': gen, 'asset.extras': asset.get('extras')})


def lock_entries() -> dict:
    if not LOCK.is_file():
        return {}
    return {f['path']: f for f in json.loads(LOCK.read_text())['files']}


def rel_src(key: str) -> str:
    return f'artifacts/tripo/crow-v1/{key}'


def source_record(key: str, need_file: bool) -> dict:
    path = SRC / key
    lock = lock_entries().get(rel_src(key))
    if path.is_file():
        rec = dict(file=rel_src(key), sha256=file_sha(path), bytes=path.stat().st_size)
        if lock and (lock['sha256'] != rec['sha256'] or lock['bytes'] != rec['bytes']):
            raise SystemExit(f'{rec["file"]} differs from {rel(LOCK)}; run `npm run assets:pull crow-v1`')
    elif lock and not need_file:
        rec = dict(file=lock['path'], sha256=lock['sha256'], bytes=lock['bytes'])
    else:
        raise SystemExit(f'{rel_src(key)} is missing; run `npm run assets:pull crow-v1`')
    return dict(rec, role=SOURCES[key]['role'], store='off-repo asset store (artifacts/ASSETS.lock.json, Docs/ASSET-STORE.md)')


def blender_version(blender: str) -> str:
    out = subprocess.run([blender, '--version'], capture_output=True, text=True, check=True).stdout
    first = out.strip().splitlines()[0].strip()
    if not first.startswith(PINNED_BLENDER + ' ') and first != PINNED_BLENDER:
        raise SystemExit(f'{blender} is {first!r}; crow-v1 is built with {PINNED_BLENDER}')
    return first


def run_job(blender: str, job: str, out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    log = out_dir / f'{job}.log'
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE='1')
    print(f'{job}: building in {out_dir}', flush=True)
    with log.open('w') as f:
        r = subprocess.run([blender, '--background', '--factory-startup', '--python-exit-code', '1', '--python', str(BUILD),
                            '--', '--job', job, '--src-dir', str(SRC), '--out-dir', str(out_dir)],
                           stdout=f, stderr=subprocess.STDOUT, cwd=ROOT, env=env)
    if r.returncode != 0:
        raise SystemExit(f'{job} failed ({r.returncode}); see {log}')


def recipe() -> dict:
    return {rel(p): file_sha(p) for p in (BUILD, Path(__file__).resolve())}


def outputs_of(job: str) -> list[str]:
    return [f'{job}-lod{k}.glb' for k in range(4)]


def provenance(glb_dir: Path, reports: dict, need_sources: bool) -> tuple[dict, dict]:
    srcs = {k: source_record(k, need_sources) for k in SOURCES}
    files, outputs = {}, {}
    joints_of = {}
    rec_digests = recipe()
    for job in JOBS:
        rep = reports[job]
        a = ANIMALS[job]
        for fname in outputs_of(job):
            data = (glb_dir / fname).read_bytes()
            lod = int(fname.split('-lod')[1][0])
            facts = glb_facts(data, fname, a['clips'] if lod == 0 else None, textured=(lod == 0))
            if not facts['exporter'].endswith(rep['gltfExporter']):
                raise SystemExit(f'{fname}: exporter mismatch')
            if sorted(facts['joints']) != sorted(rep['joints']):
                raise SystemExit(f'{fname}: joints are not the rig\'s deform bones')
            joints_of.setdefault('crow', facts['joints'])
            if facts['joints'] != joints_of['crow']:
                raise SystemExit(f'{fname}: joints differ from the other crow meshes')
            s = srcs[a['rigged']]
            lodrep = rep['lods'][lod]
            rec = dict(schemaVersion=1, asset='crow-v1', file=f'public/assets/animals/{fname}',
                       bytes=len(data), sha256=sha256(data),
                       animal=a['animal'], variant=a['variant'], lod=lod,
                       triangles=facts['triangles'], targetTriangles=lodrep['targetTriangles'], vertices=facts['vertices'],
                       **({'lodMethod': lodrep['method']} if 'method' in lodrep else {}),
                       boundsM=facts['boundsM'], units='metres, +Y up', facing=rep['facing'],
                       gameScale=rep['gameScale']['value'], gameScaleBasis=rep['gameScale'],
                       joints=len(facts['joints']), jointsSha256=sha256('\n'.join(facts['joints']).encode()),
                       parts=dict(body='the retopologised skin',
                                  **{k: f'{", ".join(v["objects"])} (LODs {v["lods"]})'
                                     for k, v in rep['lod0Parts'].items()}))
            if lod == 0:
                by_name = {c['name']: c for c in rep['clips']}
                rec['clips'] = [dict(c, fps=rep['fps'], **{k: v for k, v in by_name[c['name']].items() if k != 'name'})
                                for c in facts['clips']]
            else:
                rec['clips'] = f'none; the clips are in {job}-lod0.glb (the same joints)'
            rec.update(atlas=dict(rep['atlas'], images=facts['images']) if lod == 0 else
                       f'none embedded: drawn with the atlas of {job}-lod0.glb, on the same UVs (the material here has no textures)',
                       retopology=dict(method=METHOD, voxel=rep['voxel'], remeshPose=rep['remeshPose'],
                                       sourceTriangles=rep['highTriangles']),
                       source=s, sourceSha256=s['sha256'],
                       generator=GENERATOR, copyrightOwner=COPYRIGHT_OWNER, licence=LICENCE,
                       useConditions=USE_CONDITIONS, aiLabel=facts['aiLabel'],
                       buildScript=rel(BUILD), recipeSha256=rec_digests, blender=rep['blender'],
                       gltfExporter=facts['exporter'], status=STATUS)
            files[fname] = rec
            outputs[fname] = dict(path=f'public/assets/animals/{fname}', sha256=rec['sha256'], bytes=rec['bytes'],
                                  triangles=rec['triangles'])
    exporters = sorted({r['gltfExporter'] for r in files.values()})
    whole = dict(
        schemaVersion=1, asset='crow-v1',
        name='The American crow (Corvus brachyrhynchos): wings folded and spread, rigged, animated, 4 LODs each',
        generator=GENERATOR, copyrightOwner=COPYRIGHT_OWNER, licence=LICENCE, thirdPartyContent=False,
        useConditions=dict(USE_CONDITIONS, appliesTo=sorted(files)),
        consumer=CONSUMER, contract=CONTRACT, method=METHOD,
        sources=list(srcs.values()),
        joints=joints_of,
        buildScript=rel(BUILD), driver=rel(Path(__file__)), recipeSha256=rec_digests,
        blender=reports['crow-closed']['blender'], gltfExporter=exporters[0] if len(exporters) == 1 else exporters,
        reproducible='python3 scripts/assets/animals/run-crow-v1.py --check --blender <Blender 5.3.0> rebuilds every file byte for byte',
        status=STATUS,
        outputs=dict(sorted(outputs.items())),
    )
    return files, whole


def dumps(value: dict) -> str:
    return json.dumps(value, indent=1, ensure_ascii=False) + '\n'


def write_all(files: dict, whole: dict) -> None:
    for fname, rec in files.items():
        (OUT / fname).with_suffix('.provenance.json').write_text(dumps(rec))
    SET_PROVENANCE.write_text(dumps(whole))


def load_reports(d: Path) -> dict:
    return {job: json.loads((d / job / f'{job}.report.json').read_text()) for job in JOBS}


def collect(staging: Path, into: Path) -> None:
    for job in JOBS:
        for fname in outputs_of(job):
            (into / fname).write_bytes(tag_ai((staging / job / fname).read_bytes()))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--blender', help=f'path to {PINNED_BLENDER}')
    ap.add_argument('--staging', type=Path, help='scratch folder for the Blender runs')
    ap.add_argument('--jobs', nargs='*', choices=JOBS)
    ap.add_argument('--check', action='store_true')
    ap.add_argument('--verify', action='store_true')
    a = ap.parse_args()

    if a.verify:
        prev = json.loads(SET_PROVENANCE.read_text())
        bad = []
        for fname, o in prev['outputs'].items():
            data = (OUT / fname).read_bytes()
            p = json.loads((OUT / fname).with_suffix('.provenance.json').read_text())
            if sha256(data) != o['sha256'] or len(data) != o['bytes'] or p['sha256'] != o['sha256'] or p['bytes'] != o['bytes']:
                bad.append(fname)
            job = next(j for j in JOBS if fname in outputs_of(j))
            lod0 = fname.endswith('lod0.glb')
            glb_facts(data, fname, ANIMALS[job]['clips'] if lod0 else None, textured=lod0)
            if p.get('useConditions') != USE_CONDITIONS:
                bad.append(f'{fname} provenance (useConditions)')
        if prev.get('useConditions', {}).get('appliesTo') != sorted(f for j in ANIMALS for f in outputs_of(j)):
            bad.append(f'{SET_PROVENANCE.name} (useConditions)')
        for key in SOURCES:
            source_record(key, need_file=False)
        if prev['recipeSha256'] != recipe():
            bad.append('recipe (the build scripts changed since the files were built)')
        print('crow-v1: ' + ('in step' if not bad else 'DRIFT: ' + ', '.join(bad)))
        return 0 if not bad else 1

    if not a.blender:
        ap.error('--blender is required to build or --check (or pass --verify)')
    blender_version(a.blender)
    staging = a.staging or Path(tempfile.mkdtemp(prefix='crow-v1-'))
    staging.mkdir(parents=True, exist_ok=True)
    jobs = JOBS if a.jobs is None else a.jobs
    for job in jobs:
        run_job(a.blender, job, staging / job)
    reports = load_reports(staging)
    if a.check:
        flat = staging / 'glb'
        flat.mkdir(exist_ok=True)
        collect(staging, flat)
        files, whole = provenance(flat, reports, need_sources=True)
        drift = []
        for fname in files:
            if (flat / fname).read_bytes() != (OUT / fname).read_bytes():
                drift.append(fname)
            if dumps(files[fname]) != (OUT / fname).with_suffix('.provenance.json').read_text():
                drift.append(f'{fname} provenance')
        if dumps(whole) != SET_PROVENANCE.read_text():
            drift.append(SET_PROVENANCE.name)
        print('crow-v1: ' + ('rebuilt byte for byte' if not drift else 'DRIFT: ' + ', '.join(drift)) + f' (scratch: {staging})')
        return 0 if not drift else 1
    OUT.mkdir(parents=True, exist_ok=True)
    collect(staging, OUT)
    files, whole = provenance(OUT, reports, need_sources=True)
    write_all(files, whole)
    print(f'wrote {len(files)} GLBs and their provenance to {rel(OUT)}; Blender logs in {staging}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
