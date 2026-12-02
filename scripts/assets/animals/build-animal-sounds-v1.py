#!/usr/bin/env python3
"""Build animal-sounds-v1: the leashed bulldog's sound clips, as two sets.

  public  the CC0 Freesound clips, shipped in public/assets/animals/sfx/ (tracked)
  owner   the clips generated with ElevenLabs on the owner's paid plan, never distributed: the ElevenLabs Sound
          Effects terms forbid making the output available as isolated audio files. They are written to the
          owner's local copy, the folder EO_ANIMAL_SFX_ROOT names (else the git-ignored external/animal-sfx/),
          and kept in the private asset store that EO_ASSET_REMOTE names (--push, --fetch)

Every clip is cut from an original recording or generation in the off-repo asset store
(artifacts/sfx/animals-v1/, restore with `npm run assets:pull sfx/animals-v1`) following the cut list
animal-sounds-v1.cuts.json beside this file. The cutting runs inside the pinned Blender 5.3.0, whose
`aud` module decodes the WAV and MP3 originals and resamples them to 48 kHz; the DSP is the dog-rig reel
cutter's (sfx_prep.py), so the clips match the reel's: mono mix, zero-phase 2nd-order Butterworth high-
and low-pass, onset trim, length cap, linear fades, peak held at 0.98, 16-bit PCM. The build is
deterministic: --check rebuilds everything in a scratch folder and compares it byte for byte with what is
on disk.

Writes (from the repository root):
  public/assets/animals/sfx/dog-<name>.wav                     the public clips: mono, 48 kHz, 16-bit PCM
  public/assets/animals/sfx/animal-sounds-v1.provenance.json   their sources, cuts, digests, loudness
  native/assets/animal-sounds.json                             their eo-audio bank manifest
  <owner folder>/dog-<name>.wav                                the owner clips
  <owner folder>/animal-sounds-owner.provenance.json           their sources, cuts, digests, loudness
  native/assets/animal-sounds-owner.json                       their eo-audio bank manifest (tracked; the clips are not)

Usage:
  python3 scripts/assets/animals/build-animal-sounds-v1.py --blender <Blender 5.3.0> [--set all|public|owner] [--src-dir DIR] [--store DIR]
  python3 scripts/assets/animals/build-animal-sounds-v1.py --check --blender <Blender 5.3.0> [--set ...] [--src-dir DIR] [--store DIR]
  EO_ASSET_REMOTE=<store> python3 scripts/assets/animals/build-animal-sounds-v1.py --push    upload the owner clips
  EO_ASSET_REMOTE=<store> python3 scripts/assets/animals/build-animal-sounds-v1.py --fetch   download them (no Blender)

The originals are read from --src-dir (default artifacts/sfx/animals-v1, laid out as freesound/<file> and
elevenlabs/<file>), or else from a content-addressed store folder at sha256/<hash> (--store, or
EO_ASSET_REMOTE when it names a local folder). Each is checked against artifacts/ASSETS.lock.json (bytes
and SHA-256) before use, and a file that differs is refused. --set public needs only the Freesound originals.

--push and --fetch move the built owner clips to and from the private asset store (EO_ASSET_REMOTE: a local
folder or any rclone remote, Docs/ASSET-STORE.md), each at sha256/<sha256>, checked against
native/assets/animal-sounds-owner.json.

Loudness is measured on the written 16-bit clips (ITU-R BS.1770-4), and gain_db brings each clip to its
role's level the way native/tools/write-audio-manifest.mjs does for the city's bank; see LOUDNESS below.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import wave
from array import array
from pathlib import Path

try:  # inside Blender: the cutter
    import bpy  # noqa: F401
    import aud
    import numpy as np
    IN_BLENDER = True
except ImportError:
    IN_BLENDER = False

ROOT = Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
CUTS = HERE / 'animal-sounds-v1.cuts.json'
LOCK = ROOT / 'artifacts' / 'ASSETS.lock.json'
SET_PREFIX = 'artifacts/sfx/animals-v1/'
SRC = ROOT / SET_PREFIX

PUBLIC_REL = 'public/assets/animals/sfx'
OWNER_REL = 'external/animal-sfx'
OWNER_ENV = 'EO_ANIMAL_SFX_ROOT'
SETS = ('public', 'owner')
MANIFESTS = dict(public=ROOT / 'native' / 'assets' / 'animal-sounds.json',
                 owner=ROOT / 'native' / 'assets' / 'animal-sounds-owner.json')
PROVENANCE_NAMES = dict(public='animal-sounds-v1.provenance.json', owner='animal-sounds-owner.provenance.json')
ASSET_NAMES = dict(public='animal-sounds-v1', owner='animal-sounds-owner')

PINNED_BLENDER = 'Blender 5.3.0'
RATE = 48000
STREAM_OVER_S = 8

COPYRIGHT_OWNER = 'Duola (the Earth Online owner)'
EL_TERMS_URL = 'https://elevenlabs.io/creative-terms'
EL_LICENCE = ('Owner-held: generated with ElevenLabs Sound Effects on the owner\'s paid Creator plan, which allows commercial '
              'use; the user keeps the rights in the output (ElevenLabs Terms of Service s. 1(c)(ii) and 4(c)(ii), updated '
              f'2026-10-09). Not distributed with the repository: kept in the owner\'s local copy ({OWNER_REL}, or the folder '
              f'{OWNER_ENV} names) and the private asset store (see THIRD_PARTY_NOTICES.md)')
EL_TERMS = (f'ElevenLabs Sound Effects terms (ElevenCreative Terms, Exhibit 4 §2, {EL_TERMS_URL}, updated 2026-10-09): the '
            'output may be used in games and applications combined with other material; it may not be made available as '
            'isolated audio files or samples, nor in a sound or effects library')
STORE = 'off-repo asset store (artifacts/ASSETS.lock.json, Docs/ASSET-STORE.md)'
OWNER_STORE = ('Not in the repository. Get the clips from the private asset store that EO_ASSET_REMOTE names (a local folder '
               'or an rclone remote such as an S3 bucket; Docs/ASSET-STORE.md), where each is kept by its SHA-256 at '
               f'sha256/<sha256>: `EO_ASSET_REMOTE=<store> python3 scripts/assets/animals/build-animal-sounds-v1.py --fetch` '
               f'copies and checks them into {OWNER_ENV} (else {OWNER_REL}). Or rebuild them from the locked originals with '
               '--blender')
CONTRACT = 'RIFF WAVE, 16-bit PCM, mono, 48 kHz, one clip per file named dog-<name>.wav; every clip shorter than 8 s (decoded, not streamed)'
METHOD = ('decode with Blender\'s aud and resample to 48 kHz (high quality); mix to mono; zero-phase 2nd-order Butterworth '
          'high-pass and low-pass (forward and backward); onset trim (lead-in to the first sample above -30 dB of the peak, '
          '4 ms kept; tail after the last sample above -45 dB, 50 ms kept); length cap; linear fades; the peak held at 0.98 '
          'of full scale; 16-bit PCM (x 32767, truncated). The dog-rig reel cutter (sfx_prep.py), ported unchanged')
LOUDNESS = ('Measured on the written 16-bit clips. lufs: ITU-R BS.1770-4 K-weighted loudness at 48 kHz, integrated over '
            '400 ms blocks with 75 % overlap and gated (-70 LUFS absolute, -10 LU relative) for clips of 0.4 s or more; a '
            'shorter clip is measured as one 400 ms block (the clip, zero-padded); -99 when silent. peak_db: the sample peak, '
            'dBFS. gain_db, as native/tools/write-audio-manifest.mjs: steps and run taps (shorter than a loudness block) to a '
            '-6 dBFS peak; the pant and breath loops to -24 LUFS; every other one-shot to -22 LUFS; clamped to [-18, 18] dB '
            'and to at most -1 dBFS peak')
STATUS = 'candidate; the dog-rig reel\'s cuts (breath shortened to 6 s), not yet heard in the game'
# Short events matched by peak, loops by -24 LUFS, the rest by -22 LUFS.
PEAK_GROUPS = ('step', 'run')
LOOP_GROUPS = ('pant', 'breath')
# The loops' region for the mixer (bank.rs ManifestClip.loop, frames [start, end, crossfade]): it plays [start, end) and,
# over the last `crossfade` frames before `end`, fades into the frames just before `start`. So `start` sits a crossfade
# and a margin past the cut's fade-in and `end` a margin before its fade-out: neither fade is ever heard in the loop.
LOOP_XFADE_S = 0.25
LOOP_MARGIN_S = 0.05
LOOP = ('pant and breath carry a loop region [start, end, crossfade] in frames: a 0.25 s equal-power crossfade, start '
        'a crossfade and 50 ms past the cut\'s fade-in (the crossfade reads the frames before start), end 50 ms before '
        'its fade-out, so the loop never plays either fade')


def owner_root() -> Path:
    """The owner clips' folder: EO_ANIMAL_SFX_ROOT when it is set and not empty, else <repo>/external/animal-sfx."""
    v = os.environ.get(OWNER_ENV, '')
    return Path(v).expanduser() if v else ROOT / OWNER_REL


def set_root(which: str) -> Path:
    return ROOT / PUBLIC_REL if which == 'public' else owner_root()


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


def dumps(value) -> str:
    return json.dumps(value, indent=1, ensure_ascii=False) + '\n'


# ------------------------------------------------------------------------------------------- the cutter (in Blender)
# A port of the dog-rig reel's sfx_prep.py. Keep the arithmetic as it is: the clips must match the reel's.

def load(path: str):
    s = aud.Sound(path)
    rate = int(s.specs[0])
    channels = int(s.specs[1])
    if rate != RATE:
        s = s.resample(RATE, aud.RESAMPLE_QUALITY_HIGH) if hasattr(aud, 'RESAMPLE_QUALITY_HIGH') else s.resample(RATE, True)
    d = np.asarray(s.data(), dtype=np.float32)
    if d.ndim == 1:
        d = d[:, None]
    if d.shape[1] > 2:                       # e.g. a 6-channel field recording
        d = d.mean(axis=1, keepdims=True)
    return d, dict(rate=rate, channels=channels, resampled=rate != RATE)


def biquad_zero_phase(d, b0, b1, b2, a1, a2):
    """A biquad run forward and then backward over each channel (zero phase)."""
    def run(x):
        y = np.zeros_like(x)
        x1 = x2 = y1 = y2 = 0.0
        for i in range(len(x)):
            v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
            x2, x1, y2, y1 = x1, x[i], y1, v
            y[i] = v
        return y
    out = np.empty_like(d)
    for c in range(d.shape[1]):
        out[:, c] = run(run(d[:, c])[::-1])[::-1]
    return out


def highpass(d, hz):
    """2nd-order Butterworth high-pass, zero phase"""
    if not hz:
        return d
    w = math.tan(math.pi * hz / RATE)
    k = 1 / (1 + math.sqrt(2) * w + w * w)
    return biquad_zero_phase(d, k, -2 * k, k, 2 * (w * w - 1) * k, (1 - math.sqrt(2) * w + w * w) * k)


def lowpass(d, hz):
    """2nd-order Butterworth low-pass, zero phase"""
    if not hz:
        return d
    w = math.tan(math.pi * hz / RATE)
    k = 1 / (1 + math.sqrt(2) * w + w * w)
    return biquad_zero_phase(d, w * w * k, 2 * w * w * k, w * w * k, 2 * (w * w - 1) * k, (1 - math.sqrt(2) * w + w * w) * k)


def cut(c: dict, d):
    """One clip from the decoded original `d` (frames x channels, 48 kHz): samples and the span used, in seconds."""
    a = int(c.get('start', 0.0) * RATE)
    b = int(c['end'] * RATE) if c.get('end') else len(d)
    x = d[a:b].copy()
    if c.get('mono', True):
        x = x.mean(axis=1, keepdims=True)
    x = highpass(x, c.get('hp', 0)) if c.get('hp') else x
    x = lowpass(x, c.get('lp', 0)) if c.get('lp') else x
    lead = 0
    if c.get('onset'):
        env = np.abs(x).max(axis=1)
        thr = env.max() * 10 ** (-30 / 20)
        i0 = int(np.argmax(env > thr))
        lead = max(0, i0 - int(0.004 * RATE))
        x = x[lead:]
        # and drop a long silent tail
        env = np.abs(x).max(axis=1)
        last = len(env) - int(np.argmax(env[::-1] > env.max() * 10 ** (-45 / 20)))
        x = x[:min(len(x), last + int(0.05 * RATE))]
    if c.get('max_len'):
        x = x[:int(c['max_len'] * RATE)]
    n = len(x)
    fi = min(n // 2, int(c.get('fade_in', 0.004) * RATE))
    fo = min(n // 2, int(c.get('fade_out', 0.03) * RATE))
    if fi > 0:
        x[:fi] *= np.linspace(0, 1, fi)[:, None]
    if fo > 0:
        x[-fo:] *= np.linspace(1, 0, fo)[:, None]
    x *= 10 ** (c.get('gain_db', 0.0) / 20)
    pk = float(np.abs(x).max()) or 1.0
    if pk > 0.98:
        x *= 0.98 / pk
    pcm = (np.clip(x, -1, 1) * 32767).astype('<i2')
    return pcm, [round((a + lead) / RATE, 4), round((a + lead + n) / RATE, 4)]


def cut_job(argv: list[str]) -> None:
    plan = json.loads(Path(argv[argv.index('--plan') + 1]).read_text())
    out = Path(argv[argv.index('--out-dir') + 1])
    out.mkdir(parents=True, exist_ok=True)
    cache, decoded = {}, {}
    report = dict(blender=bpy.app.version_string, numpy=np.__version__, originals=decoded, clips=[])
    for c in plan['clips']:
        key = c['source']
        if key not in cache:
            cache[key], decoded[key] = load(plan['paths'][key])
        pcm, span = cut(c, cache[key])
        with wave.open(str(out / f'dog-{c["name"]}.wav'), 'wb') as w:
            w.setnchannels(pcm.shape[1])
            w.setsampwidth(2)
            w.setframerate(RATE)
            w.writeframes(pcm.tobytes())
        report['clips'].append(dict(name=c['name'], frames=int(pcm.shape[0]), sourceSpanS=span))
        print(f'CUT {c["name"]}: {pcm.shape[0] / RATE:.3f} s from {c["src"]} [{span[0]:.3f}-{span[1]:.3f}]', flush=True)
    (out / 'report.json').write_text(dumps(report))


# ------------------------------------------------------------------------------------------- loudness (BS.1770-4)

# The K-weighting filter at 48 kHz (ITU-R BS.1770-4, Tables 1 and 2): the head shelf, then the RLB high-pass.
K_SHELF = ((1.53512485958697, -2.69169618940638, 1.19839281085285), (-1.69065929318241, 0.73248077421585))
K_RLB = ((1.0, -2.0, 1.0), (-1.99004745483398, 0.99007225036621))


def biquad(x: list[float], coeffs) -> list[float]:
    (b0, b1, b2), (a1, a2) = coeffs
    y = [0.0] * len(x)
    x1 = x2 = y1 = y2 = 0.0
    for i, v in enumerate(x):
        o = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        x2, x1, y2, y1 = x1, v, y1, o
        y[i] = o
    return y


def block_lufs(z: float) -> float:
    return -0.691 + 10 * math.log10(z) if z > 0 else -math.inf


def loudness(x: list[float], rate: int) -> float:
    """BS.1770-4 loudness of a mono clip, LUFS: integrated and gated, or one zero-padded 400 ms block when shorter."""
    if rate != 48000:
        raise SystemExit(f'the K-weighting coefficients are for 48 kHz, not {rate} Hz')
    block = int(0.4 * rate)
    hop = block // 4
    if len(x) < block:
        y = biquad(biquad(x + [0.0] * (block - len(x)), K_SHELF), K_RLB)
        val = block_lufs(sum(v * v for v in y) / block)
        return val if val > -70 else -99.0
    y = biquad(biquad(x, K_SHELF), K_RLB)
    cum = [0.0]
    for v in y:
        cum.append(cum[-1] + v * v)
    z = [(cum[s + block] - cum[s]) / block for s in range(0, len(y) - block + 1, hop)]
    kept = [q for q in z if block_lufs(q) > -70]
    if not kept:
        return -99.0
    rel_gate = block_lufs(sum(kept) / len(kept)) - 10
    kept = [q for q in kept if block_lufs(q) > rel_gate]
    return block_lufs(sum(kept) / len(kept))


def wav_facts(data: bytes, name: str) -> dict:
    with wave.open(io.BytesIO(data), 'rb') as w:
        rate, channels, width, frames = w.getframerate(), w.getnchannels(), w.getsampwidth(), w.getnframes()
        raw = w.readframes(frames)
    if (rate, channels, width) != (RATE, 1, 2):
        raise SystemExit(f'{name}: {rate} Hz x{channels} {8 * width}-bit breaks the contract (48 kHz mono 16-bit)')
    pcm = array('h')
    pcm.frombytes(raw)
    if sys.byteorder == 'big':
        pcm.byteswap()
    x = [v / 32768 for v in pcm]
    peak = max((abs(v) for v in x), default=0.0)
    return dict(rate=rate, channels=channels, frames=frames, lufs=loudness(x, rate),
                peak_db=20 * math.log10(peak) if peak > 0 else -99.0)


def group_of(name: str) -> str:
    m = re.fullmatch(r'(.+)_[a-z]', name)
    return m.group(1) if m else name


def loop_for(c: dict, frames: int) -> list[int]:
    """[start, end, crossfade] frames of a looping clip, clear of the fades the cutter applied (cut())."""
    fi = min(frames // 2, int(c.get('fade_in', 0.004) * RATE))
    fo = min(frames // 2, int(c.get('fade_out', 0.03) * RATE))
    xf, margin = int(LOOP_XFADE_S * RATE), int(LOOP_MARGIN_S * RATE)
    start, end = fi + xf + margin, frames - fo - margin
    if end - start < 2 * xf:
        raise SystemExit(f'{c["name"]}: {frames} frames are too short for a {LOOP_XFADE_S} s loop crossfade clear of the fades')
    return [start, end, xf]


def gain_for(group: str, lufs: float, peak_db: float) -> float:
    if group in PEAK_GROUPS:
        gain = -6 - peak_db
    elif group in LOOP_GROUPS:
        gain = -24 - lufs
    else:
        gain = -22 - lufs
    return max(-18.0, min(18.0, gain, -1 - peak_db))


# ------------------------------------------------------------------------------------------- sources

def read_cuts() -> dict:
    doc = json.loads(CUTS.read_text())
    names = [c['name'] for c in doc['clips']]
    if len(set(names)) != len(names):
        raise SystemExit(f'{rel(CUTS)}: a clip name is used twice')
    for c in doc['clips']:
        if not re.fullmatch(r'[a-z]+(_[a-z]+)*', c['name']):
            raise SystemExit(f'{rel(CUTS)}: clip name {c["name"]!r} (lower-case words joined by _)')
        if not c['source'].startswith(SET_PREFIX) or not c['source'].endswith('/' + c['src']):
            raise SystemExit(f'{rel(CUTS)}: {c["name"]}: source {c["source"]} is not {SET_PREFIX}<set>/{c["src"]}')
        if c['source'] not in doc['originals']:
            raise SystemExit(f'{rel(CUTS)}: {c["name"]}: {c["source"]} is not among the originals')
    return doc


def set_of(doc: dict, c: dict) -> str:
    """The CC0 Freesound clips ship; the owner's ElevenLabs generations never leave the owner's copy."""
    return 'public' if doc['originals'][c['source']]['source'] == 'Freesound' else 'owner'


def lock_entries() -> dict:
    return {f['path']: f for f in json.loads(LOCK.read_text())['files']}


def local_store(arg: str | None) -> Path | None:
    if arg:
        return Path(arg).expanduser()
    env = os.environ.get('EO_ASSET_REMOTE', '')
    return Path(env).expanduser() if env and Path(env).expanduser().is_dir() else None


def resolve_originals(doc: dict, src_dir: Path, store: Path | None) -> dict:
    """Each original the cuts use: its file on disk, checked against the lock."""
    lock = lock_entries()
    found = {}
    for key in sorted({c['source'] for c in doc['clips']}):
        entry = lock.get(key)
        if not entry:
            raise SystemExit(f'{key} has no entry in {rel(LOCK)}')
        candidates = [src_dir / key[len(SET_PREFIX):]] + ([store / 'sha256' / entry['sha256']] if store else [])
        path = next((p for p in candidates if p.is_file()), None)
        if path is None:
            raise SystemExit(f'{key} is missing (looked for {", ".join(map(str, candidates))}); '
                             'run `npm run assets:pull sfx/animals-v1`, or pass --src-dir or --store (or --set public)')
        sha, size = file_sha(path), path.stat().st_size
        if sha != entry['sha256'] or size != entry['bytes']:
            raise SystemExit(f'{path} differs from {key} in {rel(LOCK)} ({size} bytes, {sha}); '
                             'run `npm run assets:pull sfx/animals-v1`')
        found[key] = dict(path=path, sha256=sha, bytes=size)
    return found


# ------------------------------------------------------------------------------------------- build

def blender_version(blender: str) -> str:
    out = subprocess.run([blender, '--version'], capture_output=True, text=True, check=True).stdout
    first = out.strip().splitlines()[0].strip()
    if not first.startswith(PINNED_BLENDER + ' ') and first != PINNED_BLENDER:
        raise SystemExit(f'{blender} is {first!r}; animal-sounds-v1 is built with {PINNED_BLENDER}')
    return first


def run_cutter(blender: str, doc: dict, originals: dict, staging: Path) -> dict:
    """Cut every clip in Blender into staging/clips; returns the cutter's report."""
    paths = {}
    for key, o in originals.items():
        link = staging / 'originals' / key[len(SET_PREFIX):]   # keeps the file name: aud detects the format by it
        link.parent.mkdir(parents=True, exist_ok=True)
        if link.is_symlink() or link.exists():
            link.unlink()
        link.symlink_to(o['path'].resolve())
        paths[key] = str(link)
    plan = staging / 'plan.json'
    plan.write_text(dumps(dict(clips=doc['clips'], paths=paths)))
    out = staging / 'clips'
    if out.exists():
        shutil.rmtree(out)
    log = staging / 'cut.log'
    print(f'cutting {len(doc["clips"])} clips in Blender (log: {log})', flush=True)
    with log.open('w') as f:
        r = subprocess.run([blender, '--background', '--factory-startup', '--python-exit-code', '1',
                            '--python', str(Path(__file__).resolve()), '--', '--plan', str(plan), '--out-dir', str(out)],
                           stdout=f, stderr=subprocess.STDOUT, cwd=ROOT, env=dict(os.environ, PYTHONDONTWRITEBYTECODE='1'))
    if r.returncode != 0:
        raise SystemExit(f'the Blender cutter failed ({r.returncode}); see {log}')
    return json.loads((out / 'report.json').read_text())


def recipe() -> dict:
    return {rel(p): file_sha(p) for p in (Path(__file__).resolve(), CUTS)}


def records(doc: dict, originals: dict, report: dict, clip_dir: Path, which: str) -> tuple[dict, dict, dict]:
    """One set's bank manifest, provenance and clip bytes, from the cut clips in `clip_dir`."""
    el = doc['elevenlabs']
    cuts = [c for c in doc['clips'] if set_of(doc, c) == which]
    rep_of = {c['name']: c for c in report['clips']}
    missing = [c['name'] for c in cuts if c['name'] not in rep_of]
    if missing:
        raise SystemExit(f'the cutter did not write {", ".join(missing)}')
    root_rel = PUBLIC_REL if which == 'public' else OWNER_REL

    def original(key: str, full: bool) -> dict:
        meta = doc['originals'][key]
        o = originals[key]
        rec = dict(file=key, name=key.rsplit('/', 1)[1], sha256=o['sha256'], bytes=o['bytes'])
        if meta['source'] == 'Freesound':
            rec.update(source='Freesound', freesoundId=meta['freesoundId'], url=meta['url'], title=meta['title'],
                       author=meta['author'], licence=meta['licence'])
            if full:
                rec.update(what=meta['what'], licenceUrl=meta['licenceUrl'], licenceChecked=meta['licenceChecked'],
                           copyrightOwner=f'{meta["author"]} (Freesound), dedicated to the public domain under CC0 1.0')
        else:
            rec.update(source=meta['source'], prompt=meta['prompt'], licence=el['licence'])
            if full:
                rec.update(generator=el['generator'], plan=el['plan'], flow=el['flow'], generated=el['generated'],
                           copyrightOwner=COPYRIGHT_OWNER, licenceTerms=EL_LICENCE, platformTerms=EL_TERMS)
        if full:
            rec.update(decoded=report['originals'][key], store=STORE)
        return rec

    data, bank, clips, outputs = {}, [], [], {}
    for c in cuts:
        name = c['name']
        fname = f'dog-{name}.wav'
        b = (clip_dir / fname).read_bytes()
        facts = wav_facts(b, fname)
        if facts['frames'] != rep_of[name]['frames']:
            raise SystemExit(f'{fname}: {facts["frames"]} frames, the cutter wrote {rep_of[name]["frames"]}')
        dur = facts['frames'] / facts['rate']
        if dur >= STREAM_OVER_S:
            raise SystemExit(f'{fname}: {dur:.2f} s; the animal clips are decoded, so each stays under {STREAM_OVER_S} s')
        group = group_of(name)
        gain = gain_for(group, facts['lufs'], facts['peak_db'])
        meta = doc['originals'][c['source']]
        fs = meta['source'] == 'Freesound'
        lufs, peak_db, gain_db = round(facts['lufs'], 2), round(facts['peak_db'], 2), round(gain, 2)
        loop = loop_for(c, facts['frames']) if group in LOOP_GROUPS else None
        data[fname] = b
        bank.append(dict(
            id=f'dog-{name}', path=fname, bytes=len(b), sha256=sha256(b), role=f'dog_{group}',
            source='Freesound' if fs else meta['source'], freesound_id=meta['freesoundId'] if fs else None,
            uploader=meta['author'] if fs else None, licence=meta['licence'] if fs else el['licence'],
            title=meta['title'] if fs else meta['prompt'],
            rate=facts['rate'], channels=facts['channels'], frames=facts['frames'],
            lufs=lufs, peak_db=peak_db, gain_db=gain_db, **({'loop': loop} if loop else {}), stream=False))
        clips.append(dict(
            file=f'{root_rel}/{fname}', id=f'dog-{name}', role=f'dog_{group}', bytes=len(b), sha256=sha256(b),
            rate=facts['rate'], channels=facts['channels'], frames=facts['frames'], durationS=round(dur, 4),
            lufs=lufs, peakDb=peak_db, gainDb=gain_db,
            **({'loop': dict(frames=loop, seconds=[round(v / facts['rate'], 4) for v in loop])} if loop else {}),
            original=original(c['source'], full=False), cut=c, sourceSpanS=rep_of[name]['sourceSpanS']))
        outputs[fname] = dict(path=f'{root_rel}/{fname}', sha256=sha256(b), bytes=len(b), frames=facts['frames'])

    script = rel(Path(__file__).resolve())
    manifest_rel = rel(MANIFESTS[which])
    used = [k for k in doc['originals'] if any(c['source'] == k for c in cuts)]
    sources = [dict(original(k, full=True), clips=[c['name'] for c in cuts if c['source'] == k]) for k in used]
    consumer = (f'{manifest_rel}, an eo-audio bank manifest (native/eo-audio/src/bank.rs, Bank::attach, which refuses a clip '
                'whose bytes, SHA-256, rate, channels or frames differ from it)')
    loops = dict(loops=LOOP) if any('loop' in c for c in bank) else {}
    tail = dict(buildScript=script, recipeSha256=recipe(), blender=report['blender'], blenderNumpy=report['numpy'],
                reproducible=(f'python3 {script} --check --blender <Blender 5.3.0> rebuilds every clip byte for byte'),
                status=STATUS, outputs=dict(sorted(outputs.items())))
    if which == 'public':
        provenance_rel = f'{PUBLIC_REL}/{PROVENANCE_NAMES["public"]}'
        manifest = dict(
            version=1, generated_by=script,
            note=('The leashed bulldog\'s sounds cut from CC0 Freesound recordings; sources, cuts and digests in '
                  f'{provenance_rel}. The owner\'s ElevenLabs clips (paw steps, landings, the ramp slide, claw scrapes) are '
                  f'not distributed: {rel(MANIFESTS["owner"])} lists them. ' + LOUDNESS + '. ' + LOOP
                  + '. Nobody has listened to them in the game yet.'),
            root=PUBLIC_REL, stream_over_s=STREAM_OVER_S, clips=bank)
        whole = dict(
            schemaVersion=1, asset=ASSET_NAMES[which],
            name=('The leashed French bulldog\'s sounds that ship with the game: barks, panting and breathing, sniffs, run '
                  'taps, shaking, a cloth whoosh, peeing, pooping and straining'),
            licence='CC0-1.0 (every source below)', thirdPartyContent=True, consumer=consumer,
            notIncluded=(f'The owner\'s ElevenLabs clips (paw steps, landings, the ramp slide, claw scrapes) are not '
                         f'distributed with the repository: {rel(MANIFESTS["owner"])} lists them, and this script builds them '
                         f'into the owner\'s local copy ({OWNER_REL}, or the folder {OWNER_ENV} names)'),
            contract=CONTRACT, method=METHOD, loudness=LOUDNESS, **loops, cutList=rel(CUTS), sources=sources, clips=clips,
            **tail)
    else:
        manifest = dict(
            version=1, generated_by=script,
            note=('The leashed bulldog\'s paw steps, landings, ramp slide and claw scrapes, generated with ElevenLabs Sound '
                  'Effects on the owner\'s paid plan. Not distributed with the repository: the ElevenLabs Sound Effects terms '
                  f'(ElevenCreative Terms, Exhibit 4 §2, {EL_TERMS_URL}, updated 2026-10-09) forbid making the output '
                  'available as isolated audio files. The game plays them only from the owner\'s local copy: the folder '
                  f'{OWNER_ENV} names, else {OWNER_REL} (git-ignored); `store` says how to get it. Sources, cuts and '
                  f'digests in {PROVENANCE_NAMES["owner"]} beside the clips. ' + LOUDNESS
                  + '. Nobody has listened to them in the game yet.'),
            root=OWNER_REL, root_env=OWNER_ENV, store=OWNER_STORE, stream_over_s=STREAM_OVER_S, clips=bank)
        whole = dict(
            schemaVersion=1, asset=ASSET_NAMES[which],
            name='The leashed French bulldog\'s paw steps, landings, ramp slide and claw scrapes (owner-held, not distributed)',
            generator=el['generator'], copyrightOwner=COPYRIGHT_OWNER, licence=EL_LICENCE, platformTerms=EL_TERMS,
            thirdPartyContent=False, consumer=consumer,
            distribution=(f'Not distributed with the repository or the game\'s releases. The clips live in the owner\'s local '
                          f'copy (the folder {OWNER_ENV} names, else {OWNER_REL}) and in the private asset store; '
                          f'{manifest_rel} (tracked) pins them by bytes and SHA-256'),
            root=OWNER_REL, rootEnv=OWNER_ENV, store=OWNER_STORE,
            contract=CONTRACT, method=METHOD, loudness=LOUDNESS, **loops, cutList=rel(CUTS), sources=sources, clips=clips,
            **tail)
    return manifest, whole, data


def show(p: Path) -> str:
    return p.relative_to(ROOT).as_posix() if p.is_absolute() and p.is_relative_to(ROOT) else str(p)


def strays(root: Path, data: dict) -> list[str]:
    return sorted(p.name for p in root.glob('dog-*.wav') if p.name not in data) if root.is_dir() else []


# ------------------------------------------------------------------------------------------- the private store (owner set)

def rclone_bin() -> str:
    found = shutil.which('rclone')
    if found:
        return found
    user = Path.home() / '.local' / 'bin' / 'rclone'
    if user.is_file():
        return str(user)
    raise SystemExit('rclone not found: install it (https://rclone.org; Docs/ASSET-STORE.md)')


def asset_remote() -> str:
    remote = os.environ.get('EO_ASSET_REMOTE', '').rstrip('/')
    if not remote:
        raise SystemExit('EO_ASSET_REMOTE is unset: set it to the private asset store, a local folder or an rclone remote '
                         '(for example s3:<bucket>/<prefix>), as in Docs/ASSET-STORE.md')
    return remote


def owner_clips() -> list[dict]:
    clips = json.loads(MANIFESTS['owner'].read_text())['clips']
    for c in clips:
        if not re.fullmatch(r'[A-Za-z0-9_.-]+', c['path']) or not re.fullmatch(r'[0-9a-f]{64}', c['sha256']):
            raise SystemExit(f'{rel(MANIFESTS["owner"])}: refused entry {c["id"]}')
    return clips


def push_owner() -> int:
    """Upload each owner clip (checked against its manifest) to <EO_ASSET_REMOTE>/sha256/<sha256>."""
    remote, rclone, root = asset_remote(), rclone_bin(), owner_root()
    listed = subprocess.run([rclone, 'lsf', f'{remote}/sha256/'], capture_output=True, text=True)
    if listed.returncode != 0 and 'directory not found' not in listed.stderr.lower():
        raise SystemExit(f'rclone lsf {remote}/sha256/ failed: {listed.stderr.strip()}')
    present = set(listed.stdout.split()) if listed.returncode == 0 else set()
    up = held = 0
    for c in owner_clips():
        p = root / c['path']
        if not p.is_file():
            raise SystemExit(f'{p} is missing: build the owner set (--blender) or --fetch it first')
        if file_sha(p) != c['sha256'] or p.stat().st_size != c['bytes']:
            raise SystemExit(f'{p} differs from {rel(MANIFESTS["owner"])}: rebuild it before pushing')
        if c['sha256'] in present:
            held += 1
            continue
        if subprocess.run([rclone, 'copyto', str(p), f'{remote}/sha256/{c["sha256"]}']).returncode != 0:
            raise SystemExit(f'rclone copyto failed for {c["path"]}')
        up += 1
        print(f'up  {c["path"]} -> sha256/{c["sha256"][:16]}...', flush=True)
    print(f'pushed {up} owner clips, {held} already in the store')
    return 0


def fetch_owner() -> int:
    """Download each owner clip from <EO_ASSET_REMOTE>/sha256/<sha256> into the owner folder, checked by bytes and SHA-256."""
    remote, rclone, root = asset_remote(), rclone_bin(), owner_root()
    root.mkdir(parents=True, exist_ok=True)
    got = ok = 0
    for c in owner_clips():
        dst = root / c['path']
        if dst.is_file() and dst.stat().st_size == c['bytes'] and file_sha(dst) == c['sha256']:
            ok += 1
            continue
        tmp = dst.with_name(dst.name + '.partial')
        if subprocess.run([rclone, 'copyto', f'{remote}/sha256/{c["sha256"]}', str(tmp)]).returncode != 0:
            tmp.unlink(missing_ok=True)
            raise SystemExit(f'rclone copyto failed for {c["path"]} (sha256/{c["sha256"]})')
        sha, size = file_sha(tmp), tmp.stat().st_size
        if sha != c['sha256'] or size != c['bytes']:
            tmp.unlink()
            raise SystemExit(f'{c["path"]} came back as {size} bytes, {sha}; {rel(MANIFESTS["owner"])} says '
                             f'{c["bytes"]} bytes, {c["sha256"]}. Refused')
        tmp.replace(dst)
        got += 1
        print(f'dn  {c["path"]}', flush=True)
    print(f'fetched {got} owner clips into {root}, {ok} already there and correct')
    return 0


def main() -> int:
    if IN_BLENDER:
        cut_job(sys.argv[sys.argv.index('--') + 1:])
        return 0
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('--blender', help=f'path to {PINNED_BLENDER} (to build or --check)')
    ap.add_argument('--set', choices=('all',) + SETS, default='all',
                    help='which clips to build or check: all (default), public (CC0, shipped) or owner (ElevenLabs, not distributed)')
    ap.add_argument('--src-dir', type=Path, default=SRC,
                    help=f'folder holding the originals as freesound/<file> and elevenlabs/<file> (default {SET_PREFIX[:-1]})')
    ap.add_argument('--store', help='a local content-addressed store folder (sha256/<hash>) to read originals missing from '
                                    '--src-dir (default: EO_ASSET_REMOTE when it names a local folder)')
    ap.add_argument('--staging', type=Path, help='scratch folder for the Blender run (default: a new temporary folder)')
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument('--check', action='store_true', help='rebuild in scratch and compare with the files on disk')
    mode.add_argument('--push', action='store_true', help='upload the owner clips to the private asset store (EO_ASSET_REMOTE)')
    mode.add_argument('--fetch', action='store_true', help='download the owner clips from the private asset store (no Blender)')
    a = ap.parse_args()

    if a.push:
        return push_owner()
    if a.fetch:
        return fetch_owner()
    if not a.blender:
        ap.error('--blender is required to build or --check (--push and --fetch need none)')
    blender_version(a.blender)
    sets = SETS if a.set == 'all' else (a.set,)
    full = read_cuts()
    doc = dict(full, clips=[c for c in full['clips'] if set_of(full, c) in sets])
    originals = resolve_originals(doc, a.src_dir.expanduser(), local_store(a.store))
    staging = a.staging or Path(tempfile.mkdtemp(prefix='animal-sounds-v1-'))
    staging.mkdir(parents=True, exist_ok=True)
    report = run_cutter(a.blender, doc, originals, staging)
    built = {w: records(doc, originals, report, staging / 'clips', w) for w in sets}

    if a.check:
        drift = []
        for w, (manifest, whole, data) in built.items():
            root = set_root(w)
            drift += [f'{w}: {f}' for f, b in data.items() if not (root / f).is_file() or (root / f).read_bytes() != b]
            drift += [f'{w}: {f} (not in the cut list)' for f in strays(root, data)]
            for path, value in ((MANIFESTS[w], manifest), (root / PROVENANCE_NAMES[w], whole)):
                if not path.is_file() or path.read_text() != dumps(value):
                    drift.append(f'{w}: {show(path)}')
        print('animal-sounds-v1 (' + ', '.join(f'{w} {len(built[w][2])} clips in {show(set_root(w))}' for w in built) + '): '
              + ('rebuilt byte for byte' if not drift else 'DRIFT: ' + ', '.join(drift)) + f' (scratch: {staging})')
        return 0 if not drift else 1

    for w, (manifest, whole, data) in built.items():
        root = set_root(w)
        root.mkdir(parents=True, exist_ok=True)
        extra = strays(root, data)
        if w == 'public':   # the shipped folder holds only this set: a clip that left the set is removed
            for f in extra:
                (root / f).unlink()
        elif extra:
            print(f'note: {show(root)} also holds {", ".join(extra)} (left in place)')
        for f, b in data.items():
            (root / f).write_bytes(b)
        MANIFESTS[w].write_text(dumps(manifest))
        (root / PROVENANCE_NAMES[w]).write_text(dumps(whole))
        print(f'{w}: wrote {len(data)} clips ({sum(len(b) for b in data.values())} bytes) to {show(root)}, '
              f'{rel(MANIFESTS[w])} and {PROVENANCE_NAMES[w]}' + (f'; removed {", ".join(extra)}' if w == 'public' and extra else ''))
    print(f'Blender log in {staging}')
    return 0


if __name__ == '__main__':
    if IN_BLENDER:
        main()
    else:
        sys.exit(main())
