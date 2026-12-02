#!/usr/bin/env python3
"""Build animals-v1: the French bulldog and the rock pigeon the game draws, in public/assets/animals/.

Every model is built headless with the pinned Blender 5.3.0 by build-animals-v1.py (beside this
file) from the owner's rigged sources in the off-repo asset store (artifacts/tripo/animals-v1/,
restore with `npm run assets:pull animals-v1`). The build is deterministic: --check rebuilds
everything in a scratch folder and compares it byte for byte with what is committed.

Writes (from the repository root):
  public/assets/animals/bulldog-lod{0..3}.glb          the French bulldog, 9 clips in LOD0
  public/assets/animals/pigeon-closed-lod{0..3}.glb    the rock pigeon, wings folded (on the ground)
  public/assets/animals/pigeon-open-lod{0..3}.glb      the rock pigeon, wings spread (taking off, flying, landing)
  public/assets/animals/dog-puddle.glb, dog-poop.glb   static props
  public/assets/animals/<name>.provenance.json         beside each GLB (bytes and sha256 checked at load)
  public/assets/animals/animals-v1.provenance.json     the set

Usage:
  python3 scripts/assets/animals/run-animals-v1.py --blender <Blender 5.3.0> [--staging DIR] [--jobs JOB ...]
  python3 scripts/assets/animals/run-animals-v1.py --check --blender <Blender 5.3.0> [--staging DIR]
  python3 scripts/assets/animals/run-animals-v1.py --verify

--check rebuilds every job and exits 1 if any GLB or provenance differs from the committed one.
--verify builds nothing: it checks the GLBs against their provenance and the GLB contract, and
the sources present on disk against the asset lock.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
BUILD = HERE / 'build-animals-v1.py'
SRC = ROOT / 'artifacts' / 'tripo' / 'animals-v1'
OUT = ROOT / 'public' / 'assets' / 'animals'
SET_PROVENANCE = OUT / 'animals-v1.provenance.json'
LOCK = ROOT / 'artifacts' / 'ASSETS.lock.json'

PINNED_BLENDER = 'Blender 5.3.0'
JOBS = ['bulldog', 'pigeon-closed', 'pigeon-open', 'dog-props']

GENERATOR = 'Tripo (paid plan, owner-held; task IDs not recorded)'
COPYRIGHT_OWNER = 'Duola (the Earth Online owner)'
LICENCE = ('Owner-held: the scans were generated on the owner\'s paid Tripo plan and rigged and animated for the owner; '
           'redistributed in this repository with the owner\'s permission as part of the game (see THIRD_PARTY_NOTICES.md)')
STATUS = 'candidate; in-game and blind visual review required'

SOURCES = {
    'bulldog/dog_rigged.blend': dict(
        role='the bulldog: mesh Dog_Body with eyes, mouth, teeth and tongue on the rig DogRig (95 deform bones of 116), '
             'nine actions at 30 fps, the Pee and Poop props (bio_props); rigged, faced and animated with the owner\'s '
             'dog-rig Blender scripts from the Tripo scan below'),
    'bulldog/french-bulldog-tripo.glb': dict(
        role='the original Tripo scan of the bulldog (one 4.9M-triangle mesh, 8K colour); downloaded as '
             '"french bulldog 3d model.glb"'),
    'pigeon/pigeon_rigged_demo.blend': dict(
        role='the pigeon: Bird_Mesh_Idle (wings folded) and Bird_Mesh_Fly (wings spread) on Bird_Rig (52 bones), eyelid and '
             'beak-interior meshes, actions Bird_Walk, Bird_Idle, Bird_Fly, Bird_Land, Bird_Walk_And_Fly at 24 fps; rigged and '
             'animated for the owner from the Tripo scan below'),
    'pigeon/universal_bird_skeleton.glb': dict(
        role='the universal bird skeleton (the same 52 bone names) with the Bird_Eat action the Eat clip is retargeted from'),
    'pigeon/pigeon-bird-tripo.glb': dict(
        role='the original Tripo scan of the pigeon; downloaded as "pigeon bird 3d model.glb"'),
}
ANIMALS = {
    'bulldog': dict(animal='French bulldog (Canis familiaris)', variant='', rigged='bulldog/dog_rigged.blend',
                    scan='bulldog/french-bulldog-tripo.glb',
                    clips=['Walk', 'Run', 'Idle', 'Crouch', 'Bark', 'Pee', 'Poop', 'Flip', 'SlideDown']),
    'pigeon-closed': dict(animal='rock pigeon (Columba livia)', variant='wings folded: walking, idling and eating on the ground',
                          rigged='pigeon/pigeon_rigged_demo.blend', scan='pigeon/pigeon-bird-tripo.glb',
                          extra=['pigeon/universal_bird_skeleton.glb'],
                          clips=['Walk', 'Idle', 'Eat', 'Fly', 'TakeOff', 'Land']),
    'pigeon-open': dict(animal='rock pigeon (Columba livia)', variant='wings spread: taking off, flying and landing',
                        rigged='pigeon/pigeon_rigged_demo.blend', scan='pigeon/pigeon-bird-tripo.glb',
                        extra=['pigeon/universal_bird_skeleton.glb'],
                        clips=['Walk', 'Idle', 'Eat', 'Fly', 'TakeOff', 'Land']),
}
CONSUMER = ('native/eo-agents/src/creatures.rs (the creature class; every GLB read through props::read_verified_glb, '
            'which refuses a file whose bytes or SHA-256 differ from this provenance)')
CONTRACT = ('metres, +Y up, the animal facing +Z; one skin of deform bones only (the same joints, in the same order, in every '
            'LOD and in both pigeon meshes); one mesh node with one triangle primitive (POSITION, NORMAL, TEXCOORD_0, JOINTS_0, '
            'WEIGHTS_0, indices); one single-sided material, in LOD0 with embedded baseColor (JPEG), normal (PNG) and '
            'metallicRoughness (JPEG) textures, in LOD1-3 without textures (drawn with LOD0\'s atlas on the same UVs); '
            'sampled clips (LINEAR, STEP for a channel that holds still) in LOD0 only')
METHOD = ('voxel remesh of the rigged scan at a mouth-open remesh pose, collapse decimation, shrinkwrap onto the voxel skin; '
          'weights transferred from the scan (4 influences, normalised) and the mesh unskinned back to rest; diffused shading '
          'normals; one Cycles-baked atlas; LOD1-3 decimated from LOD0 (the pigeon\'s LOD3 from a coarse voxel copy of it)')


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


# ------------------------------------------------------------------------------------------- GLB facts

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


def glb_facts(data: bytes, name: str, clips_expected: list[str] | None, skinned: bool, textured: bool) -> dict:
    """Triangles, bounds, joints, clips and images of a GLB, checked against the contract."""
    doc, blob = read_glb(data)
    problems = []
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
    want = {'POSITION', 'NORMAL', 'TEXCOORD_0'} | ({'JOINTS_0', 'WEIGHTS_0'} if skinned else set())
    have = set(prim['attributes'])
    if have != want:
        problems.append(f'attributes {sorted(have)} (want {sorted(want)})')
    pos = acc[prim['attributes']['POSITION']]
    triangles = acc[prim['indices']]['count'] // 3
    joints = []
    skins = doc.get('skins', [])
    if skinned:
        if len(skins) != 1 or 'skin' not in mesh_nodes[0]:
            problems.append(f'{len(skins)} skins (one wanted, on the mesh node)')
        else:
            joints = [doc['nodes'][j]['name'] for j in skins[0]['joints']]
            if len(joints) > 256:
                problems.append(f'{len(joints)} joints (at most 256)')
    elif skins:
        problems.append('a static prop has a skin')
    mats = doc.get('materials', [])
    if len(mats) != 1:
        problems.append(f'{len(mats)} materials (one wanted)')
    else:
        m = mats[0]
        pbr = m.get('pbrMetallicRoughness', {})
        for key, have_tex in (('baseColorTexture', 'baseColorTexture' in pbr), ('metallicRoughnessTexture', 'metallicRoughnessTexture' in pbr),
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
            i = 2
            w = h = None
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
        clips.append(dict(name=a['name'], durationS=round(dur - start, 4), keyframes=keys, channels=len(a['channels']),
                          interpolation=interp))
    names = [c['name'] for c in clips]
    if clips_expected is not None and sorted(names) != sorted(clips_expected):
        problems.append(f'clips {names} (want {clips_expected})')
    if clips_expected is None and clips:
        problems.append(f'clips {names} in a file that should have none')
    if problems:
        raise SystemExit(f'{name}: breaks the GLB contract: ' + '; '.join(problems))
    return dict(triangles=triangles, vertices=pos['count'],
                boundsM=dict(min=[round(x, 4) for x in pos['min']], max=[round(x, 4) for x in pos['max']]),
                joints=joints, clips=clips, images=images, exporter=doc.get('asset', {}).get('generator', ''))


# ------------------------------------------------------------------------------------------- sources

def lock_entries() -> dict:
    if not LOCK.is_file():
        return {}
    return {f['path']: f for f in json.loads(LOCK.read_text())['files']}


def source_record(key: str, need_file: bool) -> dict:
    path = SRC / key
    lock = lock_entries().get(rel_src(key))
    if path.is_file():
        rec = dict(file=rel_src(key), sha256=file_sha(path), bytes=path.stat().st_size)
        if lock and (lock['sha256'] != rec['sha256'] or lock['bytes'] != rec['bytes']):
            raise SystemExit(f'{rec["file"]} differs from {rel(LOCK)}; run `npm run assets:pull animals-v1`')
    elif lock and not need_file:
        rec = dict(file=lock['path'], sha256=lock['sha256'], bytes=lock['bytes'])
    else:
        raise SystemExit(f'{rel_src(key)} is missing; run `npm run assets:pull animals-v1`')
    return dict(rec, role=SOURCES[key]['role'], store='off-repo asset store (artifacts/ASSETS.lock.json, Docs/ASSET-STORE.md)')


def rel_src(key: str) -> str:
    return f'artifacts/tripo/animals-v1/{key}'


# ------------------------------------------------------------------------------------------- build

def blender_version(blender: str) -> str:
    out = subprocess.run([blender, '--version'], capture_output=True, text=True, check=True).stdout
    first = out.strip().splitlines()[0].strip()
    if not first.startswith(PINNED_BLENDER + ' ') and first != PINNED_BLENDER:
        raise SystemExit(f'{blender} is {first!r}; animals-v1 is built with {PINNED_BLENDER}')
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
    if job == 'dog-props':
        return ['dog-puddle.glb', 'dog-poop.glb']
    return [f'{job}-lod{k}.glb' for k in range(4)]


def provenance(glb_dir: Path, reports: dict, need_sources: bool) -> tuple[dict, dict]:
    """Per-file provenance and the set's, from the GLBs in `glb_dir` and the jobs' reports."""
    srcs = {k: source_record(k, need_sources) for k in SOURCES}
    files, outputs = {}, {}
    joints_of = {}
    rec_digests = recipe()
    for job in JOBS:
        rep = reports[job]
        for fname in outputs_of(job):
            data = (glb_dir / fname).read_bytes()
            if job == 'dog-props':
                facts = glb_facts(data, fname, None, skinned=False, textured=True)
                prop = next(p for p in rep['props'] if p['file'] == fname)
                rec = dict(schemaVersion=1, asset='animals-v1', file=f'public/assets/animals/{fname}',
                           bytes=len(data), sha256=sha256(data),
                           what={'dog-puddle.glb': 'the bulldog\'s Pee puddle (static)', 'dog-poop.glb': 'the bulldog\'s Poop pieces (static)'}[fname],
                           triangles=facts['triangles'], vertices=facts['vertices'], boundsM=facts['boundsM'],
                           units='metres, +Y up', facing=rep['facing'], placement=prop['placement'],
                           images=facts['images'], gameScale=1.0)
                s = srcs['bulldog/dog_rigged.blend']
                rec.update(source=dict(s, method=prop['source']), sourceSha256=s['sha256'],
                           generator='the owner\'s dog-rig scripts (bio_props, Blender), with the bulldog made with ' + GENERATOR,
                           copyrightOwner=COPYRIGHT_OWNER, licence=LICENCE)
                if prop.get('alpha') is not None:
                    rec['alphaBlend'] = prop['alpha']
                rec.update(buildScript=rel(BUILD), recipeSha256=rec_digests, blender=rep['blender'],
                           gltfExporter=facts['exporter'], status=STATUS)
            else:
                a = ANIMALS[job]
                lod = int(fname.split('-lod')[1][0])
                facts = glb_facts(data, fname, a['clips'] if lod == 0 else None, skinned=True, textured=(lod == 0))
                if sorted(facts['joints']) != sorted(rep['joints']):
                    raise SystemExit(f'{fname}: joints are not the rig\'s deform bones')
                joints_of.setdefault(job.split('-')[0], facts['joints'])
                if facts['joints'] != joints_of[job.split('-')[0]]:
                    raise SystemExit(f'{fname}: joints differ from the other meshes of the same animal')
                s = srcs[a['rigged']]
                lodrep = rep['lods'][lod]
                rec = dict(schemaVersion=1, asset='animals-v1', file=f'public/assets/animals/{fname}',
                           bytes=len(data), sha256=sha256(data),
                           animal=a['animal'], **({'variant': a['variant']} if a['variant'] else {}), lod=lod,
                           triangles=facts['triangles'], targetTriangles=lodrep['targetTriangles'], vertices=facts['vertices'],
                           **({'lodMethod': lodrep['method']} if 'method' in lodrep else {}),
                           boundsM=facts['boundsM'], units='metres, +Y up', facing=rep['facing'],
                           gameScale=rep['gameScale']['value'] if 'gameScale' in rep else 1.0)
                if 'gameScale' in rep:
                    rec['gameScaleBasis'] = rep['gameScale']
                rec.update(joints=len(facts['joints']), jointsSha256=sha256('\n'.join(facts['joints']).encode()),
                           parts=dict(body='the retopologised skin', **{k: f'{", ".join(v["objects"])} (LODs {v["lods"]})'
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
                           originalScan=srcs[a['scan']],
                           **({'clipSource': srcs[a['extra'][0]]} if a.get('extra') else {}),
                           generator=GENERATOR, copyrightOwner=COPYRIGHT_OWNER, licence=LICENCE,
                           buildScript=rel(BUILD), recipeSha256=rec_digests, blender=rep['blender'],
                           gltfExporter=facts['exporter'], status=STATUS)
            files[fname] = rec
            outputs[fname] = dict(path=f'public/assets/animals/{fname}', sha256=rec['sha256'], bytes=rec['bytes'],
                                  triangles=rec['triangles'])
    exporters = sorted({r['gltfExporter'] for r in files.values()})
    whole = dict(
        schemaVersion=1, asset='animals-v1',
        name='The French bulldog the residents walk and the rock pigeon of the plazas: rigged, animated, 4 LODs each',
        generator=GENERATOR, copyrightOwner=COPYRIGHT_OWNER, licence=LICENCE, thirdPartyContent=False,
        consumer=CONSUMER, contract=CONTRACT, method=METHOD,
        sources=list(srcs.values()),
        joints=joints_of,
        buildScript=rel(BUILD), driver=rel(Path(__file__)), recipeSha256=rec_digests,
        blender=reports['bulldog']['blender'], gltfExporter=exporters[0] if len(exporters) == 1 else exporters,
        reproducible='python3 scripts/assets/animals/run-animals-v1.py --check --blender <Blender 5.3.0> rebuilds every file byte for byte',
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
            shutil.copyfile(staging / job / fname, into / fname)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--blender', help=f'path to {PINNED_BLENDER}')
    ap.add_argument('--staging', type=Path, help='scratch folder for the Blender runs (default: a new temporary folder)')
    ap.add_argument('--jobs', nargs='*', choices=JOBS,
                    help='rebuild only these jobs, the others are taken from --staging (none: rebuild nothing)')
    ap.add_argument('--check', action='store_true', help='rebuild in scratch and compare with the committed files')
    ap.add_argument('--verify', action='store_true', help='check the committed files only; build nothing')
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
            if job == 'dog-props':
                glb_facts(data, fname, None, skinned=False, textured=True)
            else:
                lod0 = fname.endswith('lod0.glb')
                glb_facts(data, fname, ANIMALS[job]['clips'] if lod0 else None, skinned=True, textured=lod0)
        for key in SOURCES:
            source_record(key, need_file=False)
        if prev['recipeSha256'] != recipe():
            bad.append('recipe (the build scripts changed since the files were built)')
        print('animals-v1: ' + ('in step' if not bad else 'DRIFT: ' + ', '.join(bad)))
        return 0 if not bad else 1

    if not a.blender:
        ap.error('--blender is required to build or --check (or pass --verify)')
    blender_version(a.blender)
    staging = a.staging or Path(tempfile.mkdtemp(prefix='animals-v1-'))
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
        print('animals-v1: ' + ('rebuilt byte for byte' if not drift else 'DRIFT: ' + ', '.join(drift)) + f' (scratch: {staging})')
        return 0 if not drift else 1
    OUT.mkdir(parents=True, exist_ok=True)
    collect(staging, OUT)
    files, whole = provenance(OUT, reports, need_sources=True)
    write_all(files, whole)
    print(f'wrote {len(files)} GLBs and their provenance to {rel(OUT)}; Blender logs in {staging}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
