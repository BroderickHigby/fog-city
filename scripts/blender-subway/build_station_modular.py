"""Build Phase 3 Embarcadero & Reusable Transit Station Modular `F_UV0_MAPS` Hero GLBs
(Blender 5.x / Cycles + 4K CC0 PBR source sampling).

Usage (headless):
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \\
    --python scripts/blender-subway/build_station_modular.py [-- [name ...] [--renders DIR] [--no-build]]

Deliverables written to `public/assets/stations/modular/`:
  * `transit_bench_hero.glb`         — 2.46 x 1.12 m double-sided perforated brushed-stainless
                                       transit bench (exact 0.455 m seat top matching `PlatformBench`)
  * `cctv_dome_hero.glb`             — ceiling-mounted brushed-stainless CCTV dome housing & smoked lens
  * `fire_alarm_sprinkler_hero.glb`  — wall-mounted red NFPA fire-alarm strobe horn box + riser-fed
                                       chrome/brass pendent sprinkler rosette
  * `floor_drain_grate_hero.glb`     — flush 1.20 x 0.24 m machined stainless slotted trench drain
                                       grate with dark recessed gutter channel
  * `electrical_panel_hero.glb`      — industrial brushed NEMA 12 wall breaker cabinet with conduit
                                       knockouts, latches & high-voltage safety placard
  * `elevator_call_plate_hero.glb`   — brushed 316 stainless elevator hall call-button plate with
                                       recessed illuminated UP/DOWN buttons, ADA braille & key-switch
  * `modular.provenance.json`        — SHA-256, byte size, triangle count, bounds & 4K CC0-1.0 sources

Pipeline per modular hero:
  1. Procedural manifold geometry authored in glTF Y-up space (`X` right, `Y` up, `Z` front;
     converted to Blender `(x, -z, y)` with +1 determinant so CCW outward winding is preserved).
  2. Crisp mechanical bevels, hex fasteners, recessed seams, and smart UV island packing into `[0, 1]`.
  3. Cycles float32 bakes (paint ID, object position, normal, Cycles Ambient Occlusion, Bevel curvature
     edge mask, and strict zero-margin UV coverage mask).
  4. Triplanar sampling of genuine 4K (4096x4096) CC0-1.0 PBR texture sets (`ambientcg/Metal009`,
     `polyhaven/blue_metal_plate`, `polyhaven/painted_metal_shutter`) prefiltered to 1024x1024 and
     composited with analytical micro-relief (seat perforations, braille dots, louver slots, safety
     placards, touch-zone wear polish, crevice grime & edge highlights) into baseline-JPEG 1024x1024
     albedo, OpenGL (+Y) tangent-space normal, and ORM (`R=AO, G=roughness, B=metalness`) maps on
     material 0 (`body`), plus optional lightweight untextured emissive/smoked-polycarbonate accent slots.
  5. GLB binary re-read verification (glTF 2.0 header, `TEXCOORD_0` + `NORMAL`, baseline JPEG check,
     triangle budget, exact metric bounds) and deterministic `modular.provenance.json` emission.
"""

import bpy
import hashlib
import json
import math
import os
import struct
import subprocess
import sys
import zlib

import numpy as np
from mathutils import Matrix, Quaternion, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SCRIPT = os.path.abspath(__file__)
OUT_DIR = os.path.join(ROOT, 'public', 'assets', 'stations', 'modular')
PROVENANCE_PATH = os.path.join(OUT_DIR, 'modular.provenance.json')

ATLAS_PX = 1024
JPEG_QUALITY = 90
BAKE_MARGIN = 8
SHARP_ANGLE = math.radians(40.0)
TAU = math.tau
PI = math.pi


# ============================================================================ 4K CC0 PBR source discovery

def discover_cc0_root():
    """Locate `external/cc0` via `EO_CC0_ROOT`, repo root, or git common dir (never hard-coded)."""
    candidates = []
    env = os.environ.get('EO_CC0_ROOT')
    if env:
        candidates.append(env)
    candidates.append(os.path.join(ROOT, 'external', 'cc0'))
    try:
        common = subprocess.check_output(
            ['git', 'rev-parse', '--git-common-dir'],
            cwd=ROOT,
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
        if common:
            common_abs = common if os.path.isabs(common) else os.path.abspath(os.path.join(ROOT, common))
            candidates.append(os.path.abspath(os.path.join(common_abs, '..', 'external', 'cc0')))
    except Exception:
        pass
    for c in candidates:
        if c and os.path.isdir(c):
            return c
    return None


CC0_SOURCES_SPEC = {
    'metal_brushed': {
        'source': 'ambientcg',
        'id': 'Metal009',
        'licence': 'CC0-1.0',
        'page': 'https://ambientcg.com/view?id=Metal009',
        'albedo': 'ambientcg/Metal009/x/Metal009_4K-JPG_Color.jpg',
        'rough': 'ambientcg/Metal009/x/Metal009_4K-JPG_Roughness.jpg',
        'normal': 'ambientcg/Metal009/x/Metal009_4K-JPG_NormalGL.jpg',
        'arm': False,
    },
    'metal_painted': {
        'source': 'polyhaven',
        'id': 'blue_metal_plate',
        'licence': 'CC0-1.0',
        'page': 'https://polyhaven.com/a/blue_metal_plate',
        'albedo': 'polyhaven/blue_metal_plate/blue_metal_plate_diff_4k.jpg',
        'rough': 'polyhaven/blue_metal_plate/blue_metal_plate_arm_4k.jpg',
        'normal': 'polyhaven/blue_metal_plate/blue_metal_plate_nor_gl_4k.jpg',
        'arm': True,
    },
    'metal_shutter': {
        'source': 'polyhaven',
        'id': 'painted_metal_shutter',
        'licence': 'CC0-1.0',
        'page': 'https://polyhaven.com/a/painted_metal_shutter',
        'albedo': 'polyhaven/painted_metal_shutter/painted_metal_shutter_diff_4k.jpg',
        'rough': 'polyhaven/painted_metal_shutter/painted_metal_shutter_arm_4k.jpg',
        'normal': 'polyhaven/painted_metal_shutter/painted_metal_shutter_nor_gl_4k.jpg',
        'arm': True,
    },
}

_CC0_CACHE = {}
_CC0_PROVENANCE = []


def _load_4k_downsampled(full_path, target=512, is_color=True):
    """Load a >=4K CC0 image via Blender and box-prefilter cleanly to `target x target` float32."""
    img = bpy.data.images.load(full_path, check_existing=False)
    img.colorspace_settings.name = 'sRGB' if is_color else 'Non-Color'
    w, h = img.size[0], img.size[1]
    assert w >= 4096 and h >= 4096, f'{full_path}: expected >= 4096x4096 CC0 source, got {w}x{h}'
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    arr = px.reshape(h, w, 4)[:, :, :3]
    # Exact box-filter downsample (e.g. 4096 -> 512 is 8x8 super-sampled anti-aliased prefilter)
    bh, bw = h // target, w // target
    arr = arr[:bh * target, :bw * target, :].reshape(target, bh, target, bw, 3).mean(axis=(1, 3))
    return arr, (w, h)


def load_cc0_sets():
    """Load and verify all 4K CC0 source texture sets once per run."""
    if _CC0_CACHE:
        return _CC0_CACHE, _CC0_PROVENANCE
    cc0_root = discover_cc0_root()
    if not cc0_root:
        print('[station-modular] WARNING: external/cc0 not found; using deterministic procedural metal synthesis')
        return _CC0_CACHE, _CC0_PROVENANCE
    print(f'[station-modular] loading 4K CC0 PBR sources from {cc0_root}')
    for key, spec in CC0_SOURCES_SPEC.items():
        p_alb = os.path.join(cc0_root, spec['albedo'])
        p_rgh = os.path.join(cc0_root, spec['rough'])
        p_nrm = os.path.join(cc0_root, spec['normal'])
        if not (os.path.isfile(p_alb) and os.path.isfile(p_rgh) and os.path.isfile(p_nrm)):
            print(f'[station-modular] skipping missing CC0 set {key}')
            continue
        alb, sz_a = _load_4k_downsampled(p_alb, target=512, is_color=True)
        rgh_rgb, sz_r = _load_4k_downsampled(p_rgh, target=512, is_color=False)
        nrm, sz_n = _load_4k_downsampled(p_nrm, target=512, is_color=False)
        # Extract luminance variation centered around 0 for micro-albedo grain
        lum = alb[:, :, 0] * 0.2126 + alb[:, :, 1] * 0.7152 + alb[:, :, 2] * 0.0722
        lum_delta = lum - float(lum.mean())
        # Roughness delta centered around 0 (ARM uses green channel, standalone roughness uses red/luma)
        r_ch = rgh_rgb[:, :, 1] if spec['arm'] else rgh_rgb[:, :, 0]
        r_delta = r_ch - float(r_ch.mean())
        # Normal-derived scalar micro-slope magnitude + height proxy for crisp bump modulation
        nx = nrm[:, :, 0] * 2.0 - 1.0
        ny = nrm[:, :, 1] * 2.0 - 1.0
        bump = (nx * 0.65 + ny * 0.65).astype(np.float32)
        _CC0_CACHE[key] = {
            'lum_delta': lum_delta.astype(np.float32),
            'r_delta': r_delta.astype(np.float32),
            'bump': bump,
            'size': 512,
        }
        files_meta = []
        for role, rel, sz in (('albedo', spec['albedo'], sz_a), ('roughness', spec['rough'], sz_r), ('normal', spec['normal'], sz_n)):
            raw = open(os.path.join(cc0_root, rel), 'rb').read()
            files_meta.append({
                'role': role,
                'path': f'external/cc0/{rel}',
                'resolution': [int(sz[0]), int(sz[1])],
                'bytes': len(raw),
                'sha256': hashlib.sha256(raw).hexdigest(),
            })
        _CC0_PROVENANCE.append({
            'key': key,
            'source': spec['source'],
            'id': spec['id'],
            'licence': spec['licence'],
            'page': spec['page'],
            'files': files_meta,
        })
        print(f'  [4K CC0] {key} ({spec["source"]}/{spec["id"]}): {sz_a[0]}x{sz_a[1]} verified')
    return _CC0_CACHE, _CC0_PROVENANCE


def sample_cc0_triplanar(cc0_set, P, N, tile_m):
    """Fast vectorized triplanar lookup of prefiltered 4K CC0 (lum_delta, r_delta, bump)."""
    if cc0_set is None:
        z = np.zeros(len(P), dtype=np.float64)
        return z, z, z
    sz = cc0_set['size']
    inv_t = 1.0 / max(tile_m, 1e-4)
    w = np.abs(N)
    w = np.power(w, 4.0)
    w /= np.maximum(w.sum(axis=1, keepdims=True), 1e-6)

    def fetch(u_coord, v_coord):
        ui = np.floor(np.mod(u_coord * inv_t, 1.0) * sz).astype(np.int64) % sz
        vi = np.floor(np.mod(v_coord * inv_t, 1.0) * sz).astype(np.int64) % sz
        return (
            cc0_set['lum_delta'][vi, ui],
            cc0_set['r_delta'][vi, ui],
            cc0_set['bump'][vi, ui],
        )

    lx, rx, bx = fetch(P[:, 2], P[:, 1])
    ly, ry, by = fetch(P[:, 0], P[:, 2])
    lz, rz, bz = fetch(P[:, 0], P[:, 1])
    lum = (lx * w[:, 0] + ly * w[:, 1] + lz * w[:, 2]).astype(np.float64)
    rgh = (rx * w[:, 0] + ry * w[:, 1] + rz * w[:, 2]).astype(np.float64)
    bmp = (bx * w[:, 0] + by * w[:, 1] + bz * w[:, 2]).astype(np.float64)
    return lum, rgh, bmp


# ============================================================================ paint palette

P = dict
PAINTS = {
    # Brushed 316 stainless steel (benches, call plates, drain frames, CCTV collars)
    'stainless_brushed': P(c='#b7bec4', r=0.30, m=0.88, cc0='metal_brushed', tile=0.55, brush=0.45, wear=0.36, wear_col='#dce2e7', wear_metal=0.95, grime=0.14),
    # Perforated stainless bench slats (carries procedural ventilation perforation punch pattern!)
    'stainless_perf':    P(c='#b2b9bf', r=0.29, m=0.88, cc0='metal_brushed', tile=0.50, brush=0.40, perf=True, wear=0.38, wear_col='#dde3e8', wear_metal=0.95, grime=0.10),
    # Machined bright chrome / fasteners / lock rings / sprinkler escutcheon
    'chrome_machined':   P(c='#d4dae0', r=0.17, m=0.95, cc0='metal_brushed', tile=0.35, brush=0.25, wear=0.28, wear_col='#edf1f5', wear_metal=0.98),
    # Forged machined brass (sprinkler body, yoke arms, starburst deflector)
    'brass_sprinkler':   P(c='#c79b42', r=0.26, m=0.92, cc0='metal_brushed', tile=0.30, brush=0.28, wear=0.34, wear_col='#e8c978', wear_metal=0.96, grime=0.16),
    # Powder-coated dark gunmetal / cast steel (bench pedestals, CCTV cooling fins, dark brackets)
    'gunmetal_cast':     P(c='#2d3238', r=0.48, m=0.68, cc0='metal_painted', tile=0.55, mottle=0.12, wear=0.34, wear_col='#6d757e', wear_metal=0.88, grime=0.26),
    # Dark anodized aluminum / recessed bezels / gaskets / braille plaque backing
    'anodized_dark':     P(c='#1c2024', r=0.44, m=0.55, cc0='metal_brushed', tile=0.40, mottle=0.08, wear=0.22, wear_col='#4a5159', wear_metal=0.78),
    # Heavy neoprene rubber isolation pads & door gaskets
    'rubber_pad':        P(c='#181a1c', r=0.78, m=0.04, mottle=0.10, grime=0.28),
    # Deep recessed dark cavity (trench drain wet gutter, cabinet gasket seams, horn louvers, keyholes)
    'cavity_dark':       P(c='#0d1012', r=0.52, m=0.18, cc0='metal_shutter', tile=0.35, mottle=0.12),
    # Slotted machined stainless floor drain grate bars
    'grate_stainless':   P(c='#9ea5ac', r=0.34, m=0.86, cc0='metal_shutter', tile=0.42, brush=0.50, wear=0.48, wear_col='#d8dfe6', wear_metal=0.95, grime=0.22),
    # ANSI-61 industrial powder-coated NEMA electrical cabinet steel
    'nema_gray':         P(c='#68717a', r=0.46, m=0.34, cc0='metal_painted', tile=0.75, mottle=0.14, wear=0.36, wear_col='#9ea7b0', wear_metal=0.78, grime=0.22),
    # Galvanized steel EMT electrical conduit & compression fittings
    'conduit_galv':      P(c='#949ba2', r=0.38, m=0.82, cc0='metal_brushed', tile=0.40, mottle=0.14, wear=0.30, wear_col='#c2c8ce', wear_metal=0.92),
    # NEMA high-voltage safety placard face (custom UV/object graphic rendered cleanly!)
    'hv_placard':        P(c='#d6a81c', r=0.34, m=0.06, mottle=0.05, placard='hv'),
    # NFPA fire-engine red powder-coated fire alarm strobe horn box & sprinkler riser
    'fire_red':          P(c='#a81b18', r=0.36, m=0.18, cc0='metal_painted', tile=0.45, mottle=0.10, wear=0.32, wear_col='#d46a64', wear_metal=0.52, grime=0.12),
    # Fire-alarm front faceplate carrying crisp white `"FIRE"` header lettering & acoustic horn slots
    'fire_face':         P(c='#a81b18', r=0.35, m=0.16, cc0='metal_painted', tile=0.45, mottle=0.08, placard='fire'),
    # ADA Braille plaque face on elevator call plate (crisp raised braille dot matrix!)
    'braille_plaque':    P(c='#1b2128', r=0.36, m=0.28, mottle=0.05, placard='braille'),
    # Elevator call plate brushed stainless main fascia (with subtle finger-touch polish halo!)
    'call_plate_steel':  P(c='#bcc3c9', r=0.28, m=0.90, cc0='metal_brushed', tile=0.35, brush=0.55, touch_plate=True, wear=0.34, wear_col='#e2e7ec', wear_metal=0.96),
}

# Lightweight untextured secondary glTF accent materials (zero extra GPU texture array layers!)
ACCENT_MATERIALS = {
    'smoked_dome': dict(base=(0.024, 0.028, 0.036, 1.0), rough=0.06, metal=0.08, emissive=None),
    'status_led':  dict(base=(0.14, 0.92, 0.34, 1.0),    rough=0.15, metal=0.0,  emissive=((0.16, 0.95, 0.38), 2.4)),
    'strobe_lens': dict(base=(0.90, 0.92, 0.96, 1.0),    rough=0.12, metal=0.04, emissive=((1.00, 0.96, 0.88), 1.35)),
    'ruby_bulb':   dict(base=(0.82, 0.09, 0.07, 1.0),    rough=0.10, metal=0.05, emissive=((0.85, 0.10, 0.08), 0.7)),
    'call_up_glow': dict(base=(1.00, 0.88, 0.62, 1.0),   rough=0.16, metal=0.0,  emissive=((1.00, 0.78, 0.34), 2.8)),
    'call_dn_glow': dict(base=(0.72, 0.92, 1.00, 1.0),   rough=0.16, metal=0.0,  emissive=((0.42, 0.84, 1.00), 2.6)),
    'fire_jewel':  dict(base=(0.88, 0.14, 0.10, 1.0),    rough=0.14, metal=0.0,  emissive=((0.96, 0.16, 0.10), 2.0)),
}


def lin(hexstr):
    h = hexstr.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return np.array([x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c])


def to_srgb8(x):
    x = np.clip(x, 0.0, 1.0)
    s = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1.0 / 2.4) - 0.055)
    return np.clip(np.round(s * 255.0), 0, 255).astype(np.uint8)


# ============================================================================ modelling kit (glTF Y-up)

class Mesh:
    """Manifold mesh builder in glTF Y-up coordinates (`X` right, `Y` up, `Z` front).
    Each face carries either a baked `body` paint (`paint in PAINTS`) or an accent slot
    (`accent in ACCENT_MATERIALS`)."""

    def __init__(self):
        self.v = []
        self.f = []
        self.p = []       # paint name for `body` faces, or None for accent faces
        self.accent = []  # None for `body` faces, or accent material key

    def vert(self, p):
        self.v.append((float(p[0]), float(p[1]), float(p[2])))
        return len(self.v) - 1

    def face(self, idx, paint, accent=None):
        if accent is not None:
            assert accent in ACCENT_MATERIALS, f'unknown accent {accent}'
            self.f.append(tuple(idx))
            self.p.append(None)
            self.accent.append(accent)
        else:
            assert paint in PAINTS, f'unknown paint {paint}'
            self.f.append(tuple(idx))
            self.p.append(paint)
            self.accent.append(None)

    def mark(self):
        return (len(self.v), len(self.f))

    def apply(self, mark, mat):
        for i in range(mark[0], len(self.v)):
            self.v[i] = tuple(mat @ Vector(self.v[i]))

    def place(self, mark, at=(0, 0, 0), axis=None, q=None, scale=None):
        m = Matrix.Identity(4)
        if scale is not None:
            m = Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
        if axis is not None:
            m = Vector((0, 1, 0)).rotation_difference(Vector(axis).normalized()).to_matrix().to_4x4() @ m
        if q is not None:
            m = q.to_matrix().to_4x4() @ m
        m = Matrix.Translation(Vector(at)) @ m
        self.apply(mark, m)

    def newell(self, idx):
        n = Vector((0.0, 0.0, 0.0))
        for a, b in zip(idx, idx[1:] + idx[:1]):
            pa, pb = self.v[a], self.v[b]
            n.x += (pa[1] - pb[1]) * (pa[2] + pb[2])
            n.y += (pa[2] - pb[2]) * (pa[0] + pb[0])
            n.z += (pa[0] - pb[0]) * (pa[1] + pb[1])
        return n

    def centroid(self, idx):
        c = Vector((0.0, 0.0, 0.0))
        for i in idx:
            c += Vector(self.v[i])
        return c / len(idx)

    def reverse(self, fi):
        self.f[fi] = tuple(reversed(self.f[fi]))

    def orient_from(self, f0, inside):
        inside_v = Vector(inside)
        for fi in range(f0, len(self.f)):
            if self.newell(list(self.f[fi])).dot(self.centroid(self.f[fi]) - inside_v) < 0:
                self.reverse(fi)

    def orient_cap(self, fi, outward):
        if self.newell(list(self.f[fi])).dot(Vector(outward)) < 0:
            self.reverse(fi)


def _bridge(m, rings, centres, paint, accent=None, closed=True):
    f0 = len(m.f)
    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        n = len(a)
        for i in range(n if closed else n - 1):
            j = (i + 1) % n
            q = []
            for x in (a[i], b[i], b[j], a[j]):
                if x not in q:
                    q.append(x)
            if len(q) >= 3:
                m.face(q, paint, accent=accent)
    score = 0.0
    for fi in range(f0, len(m.f)):
        idx = m.f[fi]
        nrm = m.newell(list(idx))
        c = m.centroid(idx)
        k = min(range(len(centres)), key=lambda kk: (Vector(centres[kk]) - c).length)
        r = c - Vector(centres[k])
        if nrm.length > 1e-12 and r.length > 1e-9:
            score += nrm.normalized().dot(r.normalized()) * nrm.length
    if score < 0:
        for fi in range(f0, len(m.f)):
            m.reverse(fi)
    return f0


def lathe(m, prof, sides, paint, at=(0, 0, 0), axis=None, phase=0.0, caps=(True, True), q=None, accent=None):
    mk = m.mark()
    rings, centres = [], []
    for (r, y) in prof:
        if r <= 1e-7:
            i = m.vert((0.0, y, 0.0))
            rings.append([i] * sides)
        else:
            ring = []
            for s in range(sides):
                a = phase + TAU * s / sides
                ring.append(m.vert((r * math.cos(a), y, r * math.sin(a))))
            rings.append(ring)
        centres.append((0.0, y, 0.0))
    _bridge(m, rings, centres, paint, accent=accent)
    if caps[0] and prof[0][0] > 1e-7:
        m.face(list(rings[0]), paint, accent=accent)
        m.orient_cap(len(m.f) - 1, (0, -1, 0))
    if caps[1] and prof[-1][0] > 1e-7:
        m.face(list(rings[-1]), paint, accent=accent)
        m.orient_cap(len(m.f) - 1, (0, 1, 0))
    m.place(mk, at=at, axis=axis, q=q)
    return mk


def box(m, mn, mx, paint, q=None, pivot=None, accent=None):
    mn, mx = Vector(mn), Vector(mx)
    c = (mn + mx) * 0.5
    mk = m.mark()
    ids = [m.vert((mx.x if k & 1 else mn.x, mx.y if k & 2 else mn.y, mx.z if k & 4 else mn.z)) for k in range(8)]
    f0 = len(m.f)
    for quad in ((1, 3, 7, 5), (4, 6, 2, 0), (2, 6, 7, 3), (0, 1, 5, 4), (4, 5, 7, 6), (0, 2, 3, 1)):
        m.face([ids[i] for i in quad], paint, accent=accent)
    m.orient_from(f0, c)
    if q is not None:
        pv = Vector(pivot) if pivot is not None else c
        m.apply(mk, Matrix.Translation(pv) @ q.to_matrix().to_4x4() @ Matrix.Translation(-pv))
    return mk


def chamfer_box(m, mn, mx, paint, bevel=0.005, accent=None):
    """Crisp beveled solid box with octagonal XZ corners and chamfered top/bottom rims."""
    x0, y0, z0 = mn
    x1, y1, z1 = mx
    cx, cz = (x0 + x1) * 0.5, (z0 + z1) * 0.5
    hx, hz = (x1 - x0) * 0.5, (z1 - z0) * 0.5
    hy = (y1 - y0) * 0.5
    b = min(bevel, hx * 0.35, hz * 0.35, hy * 0.35)
    if b < 1e-5:
        return box(m, mn, mx, paint, accent=accent)

    def ring_pts(y_val, inset):
        ax, az = hx - inset, hz - inset
        c = max(b - inset * 0.35, b * 0.45)
        c = min(c, ax * 0.45, az * 0.45)
        return [
            (cx + ax - c, y_val, cz + az),
            (cx + ax, y_val, cz + az - c),
            (cx + ax, y_val, cz - az + c),
            (cx + ax - c, y_val, cz - az),
            (cx - ax + c, y_val, cz - az),
            (cx - ax, y_val, cz - az + c),
            (cx - ax, y_val, cz + az - c),
            (cx - ax + c, y_val, cz + az),
        ]

    mk = m.mark()
    levels = [
        (y0, b),
        (y0 + b, 0.0),
        (y1 - b, 0.0),
        (y1, b),
    ]
    rings, centres = [], []
    for yv, ins in levels:
        rings.append([m.vert(pt) for pt in ring_pts(yv, ins)])
        centres.append((cx, yv, cz))
    _bridge(m, rings, centres, paint, accent=accent)
    m.face(list(rings[0]), paint, accent=accent)
    m.orient_cap(len(m.f) - 1, (0, -1, 0))
    m.face(list(rings[-1]), paint, accent=accent)
    m.orient_cap(len(m.f) - 1, (0, 1, 0))
    return mk


def sweep(m, pts, radii, sides, paint, caps=True, accent=None):
    pts = [Vector(p) for p in pts]
    n = len(pts)
    rad = lambda i: radii[min(i, len(radii) - 1)]

    def tan(i):
        d = pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]
        return d.normalized() if d.length > 1e-9 else Vector((0, 1, 0))

    t0 = tan(0)
    ref = Vector((0, 1, 0)) if abs(t0.y) < 0.9 else Vector((1, 0, 0))
    nrm = t0.cross(ref).normalized()
    prev = t0
    rings, centres = [], []
    for i in range(n):
        t = tan(i)
        nrm = (prev.rotation_difference(t) @ nrm).normalized()
        prev = t
        b = t.cross(nrm)
        ring = []
        for j in range(sides):
            a = TAU * j / sides
            d = nrm * math.cos(a) + b * math.sin(a)
            ring.append(m.vert(pts[i] + d * rad(i)))
        rings.append(ring)
        centres.append(tuple(pts[i]))
    _bridge(m, rings, centres, paint, accent=accent)
    if caps:
        m.face(list(rings[0]), paint, accent=accent)
        m.orient_cap(len(m.f) - 1, -tan(0))
        m.face(list(rings[-1]), paint, accent=accent)
        m.orient_cap(len(m.f) - 1, tan(n - 1))


def sweep_slat(m, x0, x1, y_mid, z_mid, w_z, h_y, paint, bevel=0.004, round_profile=False):
    """Horizontal chamfered or rounded transit bench slat running along X from x0 to x1."""
    hw, hh = w_z * 0.5, h_y * 0.5
    if round_profile:
        segs = 8
        sec = [(hw * math.cos(TAU * k / segs), hh * math.sin(TAU * k / segs)) for k in range(segs)]
    else:
        c = min(bevel, hw * 0.35, hh * 0.35)
        sec = [
            (hw - c, hh), (hw, hh - c), (hw, -hh + c), (hw - c, -hh),
            (-hw + c, -hh), (-hw, -hh + c), (-hw, hh - c), (-hw + c, hh),
        ]
    rings = []
    centres = []
    for xv in (x0, x1):
        rings.append([m.vert((xv, y_mid + sy, z_mid + sz)) for (sz, sy) in sec])
        centres.append((xv, y_mid, z_mid))
    _bridge(m, rings, centres, paint)
    m.face(list(rings[0]), paint)
    m.orient_cap(len(m.f) - 1, (-1, 0, 0))
    m.face(list(rings[-1]), paint)
    m.orient_cap(len(m.f) - 1, (1, 0, 0))


def hex_bolt(m, center, axis, head_r, head_h, paint, washer_r=None, washer_h=0.003):
    """Chamfered 6-sided hex anchor bolt head + optional machined washer."""
    ax = Vector(axis).normalized()
    prof = [
        (head_r, 0.0),
        (head_r, head_h * 0.72),
        (head_r * 0.76, head_h),
    ]
    lathe(m, prof, 6, paint, at=center, axis=ax)
    if washer_r is not None:
        w_at = Vector(center) - ax * washer_h
        lathe(m, [(washer_r, 0.0), (washer_r, washer_h)], 8, paint, at=w_at, axis=ax)


# ============================================================================ 1. TRANSIT BENCH HERO

def build_transit_bench_hero(m):
    """Reusable double-sided perforated brushed-stainless SF transit bench:
    exact 2.46 m x 1.12 m plan, exact 0.455 m seat crest matching `PlatformBench`,
    chamfered slats, bolted floor flanges with 16 hex anchors, welded tubular end & center
    arm dividers, and reclined slatted backrest with rounded top rail."""
    hu = 1.23   # 2.46 m exact
    hv = 0.56   # 1.12 m exact

    # 4 heavy bolted floor anchor stations + tapered dark cast-steel legs + under-seat cross-beams
    leg_xs = (-1.14, -0.44, 0.44, 1.14)
    for li, lx in enumerate(leg_xs):
        # Neoprene anti-vibration base pad (`y = 0.000 .. 0.010`)
        chamfer_box(m, (lx - 0.086, 0.000, -(hv - 0.078)), (lx + 0.086, 0.010, hv - 0.078), 'rubber_pad', bevel=0.004)
        # Bolted brushed-stainless anchor flange plate (`y = 0.010 .. 0.030`)
        chamfer_box(m, (lx - 0.080, 0.010, -(hv - 0.086)), (lx + 0.080, 0.030, hv - 0.086), 'stainless_brushed', bevel=0.005)
        # 4 real hex anchor bolts + washers per flange (16 total!)
        for bx in (-0.052, 0.052):
            for bz in (-(hv - 0.132), hv - 0.132):
                hex_bolt(m, (lx + bx, 0.033, bz), (0, 1, 0), 0.011, 0.012, 'chrome_machined', washer_r=0.016, washer_h=0.003)
        # Twin tapered gunmetal cast-steel vertical legs (`y = 0.030 .. 0.372`)
        for side in (-1.0, 1.0):
            lz = side * (hv - 0.225)
            chamfer_box(m, (lx - 0.034, 0.030, lz - 0.058), (lx + 0.034, 0.372, lz + 0.058), 'gunmetal_cast', bevel=0.007)
        # Under-seat transverse structural saddle cross-beam (`y = 0.358 .. 0.425`)
        chamfer_box(m, (lx - 0.032, 0.358, -(hv - 0.052)), (lx + 0.032, 0.425, hv - 0.052), 'gunmetal_cast', bevel=0.007)
        # Twin reclined backrest spine stanchions inside the central spine (`|z| <= 0.06 m`)
        for side in (-1.0, 1.0):
            p0 = (lx, 0.422, side * 0.056)
            p1 = (lx, 0.888, side * 0.018)
            sweep(m, [p0, p1], [0.019, 0.016], 6, 'gunmetal_cast')

    # Central horizontal longitudinal torque beam tying all 4 leg frames together
    chamfer_box(m, (-1.14, 0.215, -0.042), (1.14, 0.278, 0.042), 'gunmetal_cast', bevel=0.006)

    # Welded brushed-stainless tubular arm dividers at BOTH ends (x = +/-1.14) AND center anti-sleep divider (x = 0.0)
    for ax in (-1.14, 0.0, 1.14):
        for side in (-1.0, 1.0):
            arm_pts = [
                (ax, 0.642, side * 0.055),
                (ax, 0.642, side * (hv - 0.145)),
                (ax, 0.620, side * (hv - 0.088)),
                (ax, 0.568, side * (hv - 0.062)),
                (ax, 0.424, side * (hv - 0.068)),
            ]
            sweep(m, arm_pts, [0.018, 0.018, 0.017, 0.017, 0.017], 8, 'stainless_brushed')
            # Welded mounting collar boss where arm joins backrest & cross-beam
            lathe(m, [(0.024, 0.0), (0.024, 0.014)], 8, 'chrome_machined', at=(ax, 0.420, side * (hv - 0.068)), axis=(0, 1, 0))

    # Contoured perforated brushed-stainless seat slats (exact top crest = 0.455 m!)
    # (z_mag, y_mid, w_z, h_y, round_profile)
    seat_profile = [
        (0.088, 0.436, 0.058, 0.022, False),
        (0.164, 0.440, 0.060, 0.022, False),
        (0.242, 0.443, 0.060, 0.022, False),
        (0.320, 0.444, 0.060, 0.022, False),  # top = 0.444 + 0.011 = 0.455 m EXACT!
        (0.398, 0.444, 0.060, 0.022, False),  # top = 0.455 m EXACT!
        (0.474, 0.441, 0.058, 0.022, False),
        (hv - 0.022, 0.427, 0.044, 0.032, True),  # smooth rolled waterfall front bullnose (`max z = 0.560`)
    ]
    for side in (-1.0, 1.0):
        for dz, ym, wz, hy, is_rnd in seat_profile:
            paint = 'stainless_brushed' if is_rnd else 'stainless_perf'
            sweep_slat(m, -hu + 0.012, hu - 0.012, ym, side * dz, wz, hy, paint, bevel=0.004, round_profile=is_rnd)
        # Reclined perforated backrest slats (4 per side)
        for yb, dz_b, hb in ((0.548, 0.062, 0.054), (0.640, 0.054, 0.054), (0.732, 0.046, 0.054), (0.824, 0.038, 0.052)):
            sweep_slat(m, -hu + 0.012, hu - 0.012, yb, side * dz_b, 0.024, hb, 'stainless_perf', bevel=0.004)

    # Smooth brushed-stainless tubular top crest rail (`y = 0.896`)
    sweep_slat(m, -hu + 0.006, hu - 0.006, 0.894, 0.0, 0.062, 0.036, 'stainless_brushed', round_profile=True)

    # Brushed end-cap trim bars flush at x = +/- 1.230 m (keeps total width exact 2.460 m)
    for sx in (-1.0, 1.0):
        x_in = sx * (hu - 0.014)
        x_out = sx * hu
        x_lo, x_hi = min(x_in, x_out), max(x_in, x_out)
        chamfer_box(m, (x_lo, 0.418, -(hv - 0.006)), (x_hi, 0.455, hv - 0.006), 'stainless_brushed', bevel=0.003)
        chamfer_box(m, (x_lo, 0.514, -0.064), (x_hi, 0.902, 0.064), 'stainless_brushed', bevel=0.003)


# ============================================================================ 2. CCTV DOME HERO

def build_cctv_dome_hero(m):
    """Ceiling-mounted security CCTV dome: brushed stainless mount flange with 4 hex screws,
    side EMT conduit gland, finned dark aluminum housing collar, brushed stainless trim ring,
    status LED jewel, and glossy smoked polycarbonate hemispherical dome.
    Pivot: ceiling mount face at (0, 0, 0), hanging down Y in [-0.210, 0.0]."""
    # Brushed stainless ceiling mount flange plate (`y = -0.014 .. 0.000`)
    lathe(m, [
        (0.114, 0.000),
        (0.114, -0.009),
        (0.108, -0.014),
        (0.082, -0.014),
    ], 20, 'stainless_brushed')
    # 4 recessed hex security mounting bolts around ceiling flange
    for k in range(4):
        ang = PI * 0.25 + k * PI * 0.5
        bx, bz = 0.098 * math.cos(ang), 0.098 * math.sin(ang)
        hex_bolt(m, (bx, -0.014, bz), (0, -1, 0), 0.0065, 0.005, 'chrome_machined')

    # Side conduit knock-out entry gland & locknut on +X side of collar
    lathe(m, [
        (0.016, 0.000), (0.016, 0.018), (0.019, 0.020), (0.019, 0.032),
        (0.013, 0.034), (0.013, 0.065),
    ], 10, 'conduit_galv', at=(0.080, -0.034, 0.0), axis=(1, 0, 0))

    # Finned cast-aluminum dark camera housing neck (`y = -0.072 .. -0.014`)
    lathe(m, [
        (0.090, -0.014),
        (0.092, -0.022),
        (0.084, -0.025),
        (0.094, -0.031),
        (0.086, -0.035),
        (0.096, -0.042),
        (0.088, -0.046),
        (0.098, -0.056),
        (0.095, -0.072),
    ], 20, 'gunmetal_cast')

    # Machined brushed-stainless locking dome collar ring (`y = -0.106 .. -0.070`)
    lathe(m, [
        (0.099, -0.070),
        (0.102, -0.076),
        (0.102, -0.096),
        (0.096, -0.106),
        (0.083, -0.106),
        (0.083, -0.098),
    ], 20, 'stainless_brushed')
    # 3 recessed tamper-resistant fastener bosses around the locking collar
    for k in range(3):
        ang = k * TAU / 3.0 + 0.35
        sx, sz = 0.094 * math.cos(ang), 0.094 * math.sin(ang)
        hex_bolt(m, (sx, -0.106, sz), (0, -1, 0), 0.005, 0.004, 'chrome_machined')

    # Dark optical recess ring inside collar
    lathe(m, [(0.083, -0.102), (0.065, -0.104), (0.065, -0.118)], 16, 'cavity_dark')

    # Tiny green diagnostic status LED bezel on collar lip
    lathe(m, [(0.0045, 0.0), (0.0040, 0.004)], 8, None, at=(0.0, -0.106, 0.091), axis=(0, -1, 0), accent='status_led')

    # Glossy smoked polycarbonate hemispherical dome (`y = -0.194 .. -0.102`, `r = 0.084`)
    r_dome = 0.084
    y_top = -0.102
    prof = []
    n_rings = 7
    for i in range(n_rings + 1):
        phi = (PI * 0.5) * (i / n_rings)
        rr = r_dome * math.cos(phi)
        yy = y_top - r_dome * 1.08 * math.sin(phi)
        prof.append((max(rr, 0.0), yy))
    lathe(m, prof, 20, None, caps=(False, False), accent='smoked_dome')


# ============================================================================ 3. FIRE ALARM + SPRINKLER HERO

def build_fire_alarm_sprinkler_hero(m):
    """Wall-mounted Red NFPA Fire-Alarm Strobe Horn Box + Riser-Fed Chrome/Brass Pendent
    Ceiling/Sidewall Sprinkler Rosette Assembly.
    Pivot: wall backplate center (0, 0, 0), back flush at Z = 0, facing +Z."""
    # Wall mounting steel backplate (`X in [-0.080, +0.080], Y in [-0.185, +0.015], Z in [0, 0.012]`)
    chamfer_box(m, (-0.080, -0.185, 0.000), (0.080, 0.015, 0.012), 'anodized_dark', bevel=0.003)
    for sx in (-0.066, 0.066):
        for sy in (-0.171, 0.001):
            hex_bolt(m, (sx, sy, 0.012), (0, 0, 1), 0.0055, 0.004, 'chrome_machined')

    # Red powder-coated NFPA fire-alarm horn/strobe main enclosure (`Z in [0.012, 0.068]`)
    chamfer_box(m, (-0.068, -0.172, 0.012), (0.068, 0.002, 0.068), 'fire_red', bevel=0.006)
    # Recessed front faceplate carrying crisp white `"FIRE"` header & acoustic horn louvers
    chamfer_box(m, (-0.058, -0.162, 0.066), (0.058, -0.008, 0.072), 'fire_face', bevel=0.002)

    # 4 recessed dark acoustic horn louver bars on upper-middle face (`Y in [-0.082 .. -0.044]`)
    for li in range(4):
        ly = -0.048 - li * 0.011
        box(m, (-0.044, ly - 0.0035, 0.069), (0.044, ly + 0.0035, 0.074), 'cavity_dark')

    # Raised chamfered red xenon strobe guard frame (`Y in [-0.154 .. -0.094]`)
    chamfer_box(m, (-0.036, -0.152, 0.070), (0.036, -0.092, 0.084), 'fire_red', bevel=0.004)
    # Frosted clear prismatic xenon strobe dome lens (`strobe_lens` accent)
    lathe(m, [
        (0.025, 0.000),
        (0.024, 0.018),
        (0.018, 0.034),
        (0.008, 0.044),
        (0.000, 0.047),
    ], 12, None, at=(0.0, -0.122, 0.082), axis=(0, 0, 1), caps=(True, False), accent='strobe_lens')

    # Red fire-sprinkler riser stub + chrome escutcheon wall plate + pendent brass sprinkler rosette
    # Vertical red EMT riser pipe rising from top of fire-alarm enclosure
    lathe(m, [(0.013, 0.0), (0.013, 0.145)], 10, 'fire_red', at=(0.0, 0.000, 0.036), axis=(0, 1, 0))
    # Hex compression union collar on riser
    lathe(m, [(0.018, 0.0), (0.018, 0.020)], 6, 'chrome_machined', at=(0.0, 0.048, 0.036), axis=(0, 1, 0))

    # Wall escutcheon rosette plate (`y = +0.165`, flush at `z = 0..0.018`, machined chrome!)
    lathe(m, [
        (0.046, 0.000),
        (0.046, 0.006),
        (0.038, 0.014),
        (0.022, 0.018),
        (0.016, 0.026),
    ], 16, 'chrome_machined', at=(0.0, 0.165, 0.000), axis=(0, 0, 1))
    # Red 90-degree drop-elbow arm extending out to pendent sprinkler position (`z = 0.102`)
    sweep(m, [
        (0.0, 0.165, 0.018),
        (0.0, 0.165, 0.076),
        (0.0, 0.156, 0.098),
        (0.0, 0.140, 0.102),
        (0.0, 0.126, 0.102),
    ], [0.013, 0.013, 0.013, 0.013, 0.013], 10, 'fire_red')

    # Chrome ceiling/drop escutcheon bell rosette above the pendent brass sprinkler head
    sp_x, sp_y, sp_z = 0.0, 0.132, 0.102
    lathe(m, [
        (0.034, 0.000),
        (0.034, -0.005),
        (0.024, -0.015),
        (0.015, -0.020),
    ], 16, 'chrome_machined', at=(sp_x, sp_y, sp_z), axis=(0, 1, 0))
    # Forged brass sprinkler hex body + boss
    lathe(m, [
        (0.014, -0.020),
        (0.014, -0.034),
        (0.010, -0.038),
    ], 6, 'brass_sprinkler', at=(sp_x, sp_y, sp_z), axis=(0, 1, 0))
    # Twin curved forged brass yoke arms framing the thermal glass bulb
    for side in (-1.0, 1.0):
        yoke = [
            (sp_x + side * 0.009, sp_y - 0.034, sp_z),
            (sp_x + side * 0.017, sp_y - 0.048, sp_z),
            (sp_x + side * 0.015, sp_y - 0.066, sp_z),
            (sp_x + side * 0.005, sp_y - 0.076, sp_z),
        ]
        sweep(m, yoke, [0.0028, 0.0026, 0.0024, 0.0028], 6, 'brass_sprinkler')
    # Ruby-red thermal trigger glass vial in center of yoke
    lathe(m, [(0.0032, -0.040), (0.0032, -0.068)], 8, None, at=(sp_x, sp_y, sp_z), axis=(0, 1, 0), accent='ruby_bulb')
    # Machined brass pendent starburst deflector rosette disc (`y = sp_y - 0.078`)
    lathe(m, [
        (0.006, -0.072),
        (0.021, -0.076),
        (0.022, -0.079),
        (0.018, -0.081),
        (0.000, -0.079),
    ], 14, 'brass_sprinkler', at=(sp_x, sp_y, sp_z), axis=(0, 1, 0), caps=(True, False))


# ============================================================================ 4. FLOOR DRAIN GRATE HERO

def build_floor_drain_grate_hero(m):
    """Flush machined brushed-stainless slotted trench drain grate (1.20 x 0.24 m)
    with trip-free chamfered outer curb frame, dark wet recessed gutter channel,
    18 machined heel-proof cross-bars, twin stiffening rails & 4 lockdown bolts.
    Pivot: floor center (0, 0, 0); Y in [0.001, 0.012] so zero Z-fighting on marble floor."""
    hx, hz = 0.60, 0.12
    fw = 0.022  # perimeter stainless curb frame width

    # Dark wet recessed gutter trough floor (`y = 0.0015 .. 0.0040`, tucked strictly inside frame)
    box(m, (-(hx - fw + 0.004), 0.0015, -(hz - fw + 0.004)), (hx - fw + 0.004, 0.0040, hz - fw + 0.004), 'cavity_dark')

    # Beveled stainless outer curb frame (4 perimeter members meeting marble cleanly at y = 0.001..0.011)
    # Long rails along +/-Z
    for sz in (-1.0, 1.0):
        z_a = sz * (hz - fw)
        z_b = sz * hz
        chamfer_box(m, (-hx, 0.001, min(z_a, z_b)), (hx, 0.011, max(z_a, z_b)), 'stainless_brushed', bevel=0.003)
    # End caps along +/-X
    for sx in (-1.0, 1.0):
        x_a = sx * (hx - fw)
        x_b = sx * hx
        chamfer_box(m, (min(x_a, x_b), 0.001, -(hz - fw)), (max(x_a, x_b), 0.011, hz - fw), 'stainless_brushed', bevel=0.003)

    # 2 longitudinal machined stainless spine rails tying the grate slots together
    for lz in (-0.036, 0.036):
        chamfer_box(m, (-(hx - fw), 0.004, lz - 0.0055), (hx - fw, 0.0098, lz + 0.0055), 'grate_stainless', bevel=0.0015)

    # 18 transverse chamfered brushed-stainless heel-proof grate bars across the dark gutter channel
    n_bars = 18
    span_x = (hx - fw - 0.024) * 2.0
    for i in range(n_bars):
        bx = -(hx - fw - 0.024) + span_x * (i / (n_bars - 1))
        chamfer_box(m, (bx - 0.013, 0.0042, -(hz - fw - 0.002)), (bx + 0.013, 0.0108, hz - fw - 0.002), 'grate_stainless', bevel=0.0022)

    # 4 recessed stainless security lockdown screws on end-tab plates
    for sx in (-0.545, 0.545):
        for sz in (-0.062, 0.062):
            hex_bolt(m, (sx, 0.0102, sz), (0, 1, 0), 0.0065, 0.0025, 'chrome_machined')


# ============================================================================ 5. ELECTRICAL PANEL HERO

def build_electrical_panel_hero(m):
    """Industrial brushed NEMA 12 wall breaker cabinet (0.56 x 0.86 x 0.165 m) with
    wall-mount lag-bolt flanges, recessed dark gasket seam, 3 heavy knuckle hinges,
    recessed chrome T-handle latch + 2 quarter-turn cam locks, top/bottom EMT conduit
    knockouts & risers, and high-voltage yellow/black safety warning placard.
    Pivot: backplate bottom-center (0, 0, 0), back flush at Z = 0, facing +Z."""
    hw = 0.28
    h_cab = 0.86
    d_cab = 0.145

    # 4 heavy steel wall-mount mounting ears + hex lag bolts flush at Z = 0
    for sx in (-1.0, 1.0):
        for sy in (0.065, h_cab - 0.065):
            x0, x1 = (sx * hw, sx * (hw + 0.036))
            chamfer_box(m, (min(x0, x1), sy - 0.032, 0.000), (max(x0, x1), sy + 0.032, 0.010), 'gunmetal_cast', bevel=0.002)
            hex_bolt(m, (sx * (hw + 0.020), sy, 0.010), (0, 0, 1), 0.0085, 0.007, 'chrome_machined', washer_r=0.012, washer_h=0.002)

    # Main chamfered NEMA 12 steel enclosure body (`Z in [0.000 .. 0.145]`)
    chamfer_box(m, (-hw, 0.000, 0.000), (hw, h_cab, d_cab), 'nema_gray', bevel=0.008)

    # Dark recessed perimeter gasket groove behind front door (`Z in [0.140 .. 0.149]`)
    box(m, (-(hw - 0.012), 0.012, d_cab - 0.003), (hw - 0.012, h_cab - 0.012, d_cab + 0.005), 'cavity_dark')

    # Raised chamfered hinged front breaker cabinet door (`Z in [0.147 .. 0.165]`)
    chamfer_box(m, (-(hw - 0.018), 0.018, d_cab + 0.002), (hw - 0.018, h_cab - 0.018, d_cab + 0.020), 'nema_gray', bevel=0.006)

    # 3 heavy barrel knuckle hinges along -X left door edge
    for hy in (0.14, 0.43, 0.72):
        lathe(m, [(0.009, -0.028), (0.009, 0.028)], 8, 'gunmetal_cast', at=(-(hw - 0.014), hy, d_cab + 0.011), axis=(0, 1, 0))

    # Recessed chrome T-handle latch pocket on +X door edge (`y = 0.43`)
    box(m, (hw - 0.088, 0.365, d_cab + 0.017), (hw - 0.032, 0.495, d_cab + 0.023), 'anodized_dark')
    chamfer_box(m, (hw - 0.072, 0.415, d_cab + 0.021), (hw - 0.048, 0.445, d_cab + 0.036), 'chrome_machined', bevel=0.003)
    # T-handle cross grip bar
    chamfer_box(m, (hw - 0.070, 0.390, d_cab + 0.032), (hw - 0.050, 0.470, d_cab + 0.044), 'chrome_machined', bevel=0.003)
    # 2 quarter-turn stainless cam latches above & below T-handle
    for ly in (0.165, 0.695):
        lathe(m, [(0.014, 0.000), (0.014, 0.007), (0.010, 0.010)], 10, 'chrome_machined', at=(hw - 0.058, ly, d_cab + 0.020), axis=(0, 0, 1))
        box(m, (hw - 0.066, ly - 0.0025, d_cab + 0.028), (hw - 0.050, ly + 0.0025, d_cab + 0.032), 'cavity_dark')

    # High-contrast yellow/black HIGH VOLTAGE warning placard plate (`Y in [0.56 .. 0.72]`)
    chamfer_box(m, (-0.115, 0.565, d_cab + 0.019), (0.085, 0.715, d_cab + 0.024), 'hv_placard', bevel=0.0015)

    # Stainless circuit-directory frame pocket below warning placard (`Y in [0.33 .. 0.46]`)
    chamfer_box(m, (-0.110, 0.340, d_cab + 0.019), (0.070, 0.455, d_cab + 0.024), 'stainless_brushed', bevel=0.002)
    box(m, (-0.098, 0.352, d_cab + 0.023), (0.058, 0.443, d_cab + 0.0255), 'anodized_dark')

    # Bottom louver vent grille slots on lower cabinet door (`Y in [0.09 .. 0.20]`)
    for vi in range(5):
        vy = 0.105 + vi * 0.022
        box(m, (-0.140, vy - 0.004, d_cab + 0.018), (0.100, vy + 0.004, d_cab + 0.022), 'cavity_dark')

    # Top machined EMT conduit knockouts, hex locknuts, compression couplers & rigid risers
    for cx, r_pipe, h_pipe in ((-0.135, 0.020, 0.28), (-0.045, 0.016, 0.28), (0.095, 0.022, 0.28)):
        cz = 0.065
        # Hex locknut flange sitting on cabinet roof
        lathe(m, [(r_pipe * 1.45, 0.000), (r_pipe * 1.45, 0.014)], 6, 'chrome_machined', at=(cx, h_cab, cz), axis=(0, 1, 0))
        # Compression hub coupler
        lathe(m, [(r_pipe * 1.24, 0.014), (r_pipe * 1.24, 0.042)], 10, 'conduit_galv', at=(cx, h_cab, cz), axis=(0, 1, 0))
        # Rigid galvanized steel EMT conduit riser tube
        lathe(m, [(r_pipe, 0.042), (r_pipe, h_pipe)], 10, 'conduit_galv', at=(cx, h_cab, cz), axis=(0, 1, 0))
    # 1 bottom conduit knockout + stub
    lathe(m, [(0.028, 0.000), (0.028, -0.014)], 6, 'chrome_machined', at=(-0.10, 0.0, 0.065), axis=(0, 1, 0))
    lathe(m, [(0.019, -0.014), (0.019, -0.075)], 10, 'conduit_galv', at=(-0.10, 0.0, 0.065), axis=(0, 1, 0))


# ============================================================================ 6. ELEVATOR CALL PLATE HERO

def build_elevator_call_plate_hero(m):
    """Brushed 316 stainless elevator hall call-button plate (0.18 x 0.42 x 0.028 m)
    with dark perimeter gasket, 4 spanner security screws, recessed illuminated UP/DOWN
    arrow halo buttons, tactile ADA Braille plaque & Firefighter Phase-I key-switch bezel.
    Pivot: backplate bottom-center (0, 0, 0), back flush at Z = 0, facing +Z."""
    hw = 0.090
    h_plate = 0.420

    # Dark recessed perimeter neoprene gasket (`Z in [0.000 .. 0.004]`)
    box(m, (-(hw + 0.003), -0.003, 0.000), (hw + 0.003, h_plate + 0.003, 0.004), 'rubber_pad')

    # Precision beveled 316 brushed-stainless faceplate (`Z in [0.003 .. 0.014]`)
    chamfer_box(m, (-hw, 0.000, 0.003), (hw, h_plate, 0.014), 'call_plate_steel', bevel=0.0035)

    # 4 corner tamper-resistant brushed chrome mounting screws
    for sx in (-(hw - 0.016), hw - 0.016):
        for sy in (0.018, h_plate - 0.018):
            lathe(m, [(0.0065, 0.000), (0.0065, 0.0025), (0.0045, 0.0035)], 10, 'chrome_machined', at=(sx, sy, 0.014), axis=(0, 0, 1))

    # Firefighter Phase-I recall key-switch bezel (`y = 0.348`, x = -0.015) + red fire jewel (`x = +0.042`)
    lathe(m, [
        (0.022, 0.000), (0.022, 0.004), (0.018, 0.008), (0.012, 0.008), (0.012, 0.005),
    ], 14, 'chrome_machined', at=(-0.014, 0.348, 0.014), axis=(0, 0, 1))
    # Dark vertical recessed keyhole slot
    box(m, (-0.0165, 0.340, 0.019), (-0.0115, 0.356, 0.0235), 'cavity_dark')
    # Red firefighter status jewel bezel & glowing lens
    lathe(m, [(0.011, 0.000), (0.010, 0.005)], 10, 'anodized_dark', at=(0.042, 0.348, 0.014), axis=(0, 0, 1))
    lathe(m, [(0.0075, 0.004), (0.0060, 0.009), (0.000, 0.011)], 10, None, at=(0.042, 0.348, 0.014), axis=(0, 0, 1), caps=(True, False), accent='fire_jewel')

    # Twin recessed circular illuminated UP (`y = 0.242`) & DOWN (`y = 0.148`) call buttons
    for by, is_up, glow_accent in ((0.242, True, 'call_up_glow'), (0.148, False, 'call_dn_glow')):
        # Machined chrome outer bezel ring
        lathe(m, [
            (0.031, 0.000), (0.031, 0.005), (0.026, 0.009), (0.022, 0.009),
        ], 18, 'chrome_machined', at=(0.0, by, 0.014), axis=(0, 0, 1))
        # Glowing circular LED halo diffuser ring (`Z = 0.021 .. 0.025`)
        lathe(m, [
            (0.023, 0.005), (0.023, 0.011), (0.017, 0.011),
        ], 16, None, at=(0.0, by, 0.014), axis=(0, 0, 1), accent=glow_accent)
        # Central brushed-stainless push-button plunger (`Z = 0.024 .. 0.028`)
        lathe(m, [
            (0.0175, 0.009), (0.0175, 0.013), (0.0155, 0.0145),
        ], 16, 'stainless_brushed', at=(0.0, by, 0.014), axis=(0, 0, 1))
        # Crisp raised directional arrow triangle relief on button face (glowing contrast!)
        sgn = 1.0 if is_up else -1.0
        v_tip = m.vert((0.0, by + sgn * 0.010, 0.0295))
        v_l = m.vert((-0.0095, by - sgn * 0.0065, 0.0295))
        v_r = m.vert((0.0095, by - sgn * 0.0065, 0.0295))
        tri = (v_l, v_r, v_tip) if is_up else (v_tip, v_r, v_l)
        m.face(tri, None, accent=glow_accent)
        m.orient_cap(len(m.f) - 1, (0, 0, 1))

    # Recessed dark anodized ADA Braille placard below call buttons (`Y in [0.038 .. 0.094]`)
    chamfer_box(m, (-0.064, 0.038, 0.013), (0.064, 0.094, 0.0185), 'braille_plaque', bevel=0.0015)


# ============================================================================ hero catalog

HEROES = {
    'transit_bench_hero': dict(
        build=build_transit_bench_hero,
        atlas=1024,
        overhead=False,
        ao=0.32,
        pivot='floor center (0, 0, 0); long axis along +/-X (2.46 m), faces +/-Z (1.12 m), seat top exact 0.455 m',
        slot='station_platform_and_concourse_transit_bench',
    ),
    'cctv_dome_hero': dict(
        build=build_cctv_dome_hero,
        atlas=1024,
        overhead=True,
        ao=0.16,
        pivot='ceiling mount flange top center (0, 0, 0); hangs downward Y in [-0.20, 0.0]',
        slot='station_ceiling_security_cctv_dome',
    ),
    'fire_alarm_sprinkler_hero': dict(
        build=build_fire_alarm_sprinkler_hero,
        atlas=1024,
        overhead=True,
        ao=0.18,
        pivot='wall backplate center (0, 0, 0); back flush at Z = 0, facing +Z',
        slot='station_wall_fire_alarm_and_sprinkler_assembly',
    ),
    'floor_drain_grate_hero': dict(
        build=build_floor_drain_grate_hero,
        atlas=1024,
        overhead=False,
        ao=0.10,
        pivot='floor center (0, 0, 0); long axis +/-X (1.20 m), width +/-Z (0.24 m), flush Y in [0.001, 0.011]',
        slot='station_floor_slotted_trench_drain_grate',
    ),
    'electrical_panel_hero': dict(
        build=build_electrical_panel_hero,
        atlas=1024,
        overhead=True,
        ao=0.22,
        pivot='wall backplate bottom center (0, 0, 0); back flush at Z = 0, facing +Z, cabinet height 0.86 m',
        slot='station_wall_nema_electrical_breaker_panel',
    ),
    'elevator_call_plate_hero': dict(
        build=build_elevator_call_plate_hero,
        atlas=1024,
        overhead=True,
        ao=0.10,
        pivot='wall backplate bottom center (0, 0, 0); back flush at Z = 0, facing +Z, height 0.42 m',
        slot='station_elevator_landing_hall_call_plate',
    ),
}


# ============================================================================ Blender & Cycles pipeline

def ensure_cycles():
    engines = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items]
    if 'CYCLES' not in engines:
        bpy.ops.preferences.addon_enable(module='cycles')


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ensure_cycles()


def select_only(obj):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def to_object(m, name):
    """Build Blender mesh from glTF Y-up builder: `(x, -z, y)` preserves CCW outward winding."""
    me = bpy.data.meshes.new(name)
    verts = [(x, -z, y) for (x, y, z) in m.v]
    me.from_pydata(verts, [], [list(f) for f in m.f])
    me.update()
    assert len(me.polygons) == len(m.f), f'{name}: {len(me.polygons)} faces vs {len(m.f)} built'

    paints = sorted({p for p in m.p if p is not None}, key=lambda x: m.p.index(x))
    accents = sorted({a for a in m.accent if a is not None}, key=lambda x: m.accent.index(x))

    # Material slot 0 = 'body' (baked UV0 PBR), slots 1.. = accent materials
    mat_names = ['body'] + accents
    for mn in mat_names:
        me.materials.append(bpy.data.materials.new(mn))

    paint_ids = []
    for fi, poly in enumerate(me.polygons):
        if m.accent[fi] is not None:
            poly.material_index = 1 + accents.index(m.accent[fi])
            paint_ids.append(0.0)
        else:
            poly.material_index = 0
            paint_ids.append(float(paints.index(m.p[fi])))

    attr = me.attributes.new('paint', 'FLOAT', 'FACE')
    attr.data.foreach_set('value', paint_ids)
    me.shade_smooth()
    me.set_sharp_from_angle(angle=SHARP_ANGLE)
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    return obj, paints, accents


def unwrap(obj):
    select_only(obj)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(
        angle_limit=math.radians(58),
        margin_method='FRACTION',
        island_margin=0.005,
        area_weight=0.0,
        correct_aspect=True,
        scale_to_bounds=False,
    )
    try:
        bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=0.005, shape_method='CONCAVE')
    except TypeError:
        bpy.ops.uv.pack_islands(rotate=True, margin=0.005)
    bpy.ops.object.mode_set(mode='OBJECT')


def ground_plane():
    me = bpy.data.meshes.new('ground')
    me.from_pydata([(-8, -8, 0), (8, -8, 0), (8, 8, 0), (-8, 8, 0)], [], [[0, 1, 2, 3]])
    obj = bpy.data.objects.new('ground', me)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def bake(obj, res, overhead, ao_dist):
    """Cycles float32 bakes: paint ID, object position, normal, AO, bevel curvature & coverage mask."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.use_denoising = False
    sc.cycles.seed = 0
    sc.cycles.use_animated_seed = False
    sc.render.bake.margin = BAKE_MARGIN
    sc.render.bake.margin_type = 'EXTEND'
    if not overhead:
        ground_plane()

    xs = [v.co for v in obj.data.vertices]
    mn = Vector((min(c.x for c in xs), min(c.y for c in xs), min(c.z for c in xs))) - Vector((0.01, 0.01, 0.01))
    mx = Vector((max(c.x for c in xs), max(c.y for c in xs), max(c.z for c in xs))) + Vector((0.01, 0.01, 0.01))
    size = mx - mn

    # Temporarily bind bake shader to all material slots while preserving per-face material_index
    saved_slot_count = len(obj.data.materials)
    mat = bpy.data.materials.new('bake')
    mat.use_nodes = True
    for i in range(saved_slot_count):
        obj.data.materials[i] = mat

    nt = mat.node_tree
    N, L = nt.nodes, nt.links
    N.clear()
    out = N.new('ShaderNodeOutputMaterial')
    emit = N.new('ShaderNodeEmission')
    emit.inputs['Strength'].default_value = 1.0
    L.new(emit.outputs['Emission'], out.inputs['Surface'])
    tex = N.new('ShaderNodeTexImage')

    attr = N.new('ShaderNodeAttribute')
    attr.attribute_type = 'GEOMETRY'
    attr.attribute_name = 'paint'
    idm = N.new('ShaderNodeMath')
    idm.operation = 'MULTIPLY'
    idm.inputs[1].default_value = 1.0 / 64.0
    L.new(attr.outputs['Fac'], idm.inputs[0])

    tc = N.new('ShaderNodeTexCoord')
    sub = N.new('ShaderNodeVectorMath')
    sub.operation = 'SUBTRACT'
    sub.inputs[1].default_value = mn
    L.new(tc.outputs['Object'], sub.inputs[0])
    div = N.new('ShaderNodeVectorMath')
    div.operation = 'DIVIDE'
    div.inputs[1].default_value = size
    L.new(sub.outputs['Vector'], div.inputs[0])

    geo = N.new('ShaderNodeNewGeometry')
    nrm = N.new('ShaderNodeVectorMath')
    nrm.operation = 'MULTIPLY_ADD'
    nrm.inputs[1].default_value = (0.5, 0.5, 0.5)
    nrm.inputs[2].default_value = (0.5, 0.5, 0.5)
    L.new(geo.outputs['Normal'], nrm.inputs[0])

    ao = N.new('ShaderNodeAmbientOcclusion')
    ao.samples = 16
    ao.inputs['Distance'].default_value = ao_dist

    bev = N.new('ShaderNodeBevel')
    bev.samples = 8
    bev.inputs['Radius'].default_value = 0.004
    dot = N.new('ShaderNodeVectorMath')
    dot.operation = 'DOT_PRODUCT'
    L.new(bev.outputs['Normal'], dot.inputs[0])
    L.new(geo.outputs['Normal'], dot.inputs[1])
    edge = N.new('ShaderNodeMath')
    edge.operation = 'SUBTRACT'
    edge.inputs[0].default_value = 1.0
    L.new(dot.outputs['Value'], edge.inputs[1])

    one_val = N.new('ShaderNodeValue')
    one_val.outputs[0].default_value = 1.0

    passes = {
        'mask': (one_val.outputs[0], 1, 0),
        'id':   (idm.outputs[0], 1, BAKE_MARGIN),
        'pos':  (div.outputs['Vector'], 1, BAKE_MARGIN),
        'nrm':  (nrm.outputs['Vector'], 1, BAKE_MARGIN),
        'ao':   (ao.outputs['AO'], 20, BAKE_MARGIN),
        'edge': (edge.outputs[0], 12, BAKE_MARGIN),
    }

    select_only(obj)
    got = {}
    for pname, (sock, samples, margin) in passes.items():
        img = bpy.data.images.new(f'bake-{pname}', res, res, alpha=False, float_buffer=True)
        img.colorspace_settings.name = 'Non-Color'
        tex.image = img
        nt.nodes.active = tex
        for lnk in list(emit.inputs['Color'].links):
            L.remove(lnk)
        L.new(sock, emit.inputs['Color'])
        sc.cycles.samples = samples
        bpy.ops.object.bake(type='EMIT', margin=margin, margin_type='EXTEND', use_clear=True)
        px = np.empty(res * res * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        got[pname] = px.reshape(res * res, 4)[:, :3].astype(np.float64)
        bpy.data.images.remove(img)

    for o in list(bpy.context.scene.objects):
        if o.name.startswith('ground'):
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.data.materials.remove(mat)

    pb = np.array(mn) + got['pos'] * np.array(size)
    # Convert Blender object coords (x, y_b, z_b) back to glTF Y-up (x, z_b, -y_b)
    P_pos = np.stack([pb[:, 0], pb[:, 2], -pb[:, 1]], axis=1)
    nb = got['nrm'] * 2.0 - 1.0
    Nn = np.stack([nb[:, 0], nb[:, 2], -nb[:, 1]], axis=1)
    Nn /= np.maximum(np.linalg.norm(Nn, axis=1, keepdims=True), 1e-6)
    pid = np.rint(got['id'][:, 0] * 64.0).astype(np.int64)
    mask = got['mask'][:, 0] > 0.5
    return pid, P_pos, Nn, np.clip(got['ao'][:, 0], 0.0, 1.0), np.clip(got['edge'][:, 0], 0.0, 1.0), mask


# ============================================================================ 4K CC0 + procedural PBR synthesis

def _hash(ix, iy, iz, seed):
    h = (ix.astype(np.uint64) * np.uint64(0x9E3779B1)) ^ (iy.astype(np.uint64) * np.uint64(0x85EBCA77)) \
        ^ (iz.astype(np.uint64) * np.uint64(0xC2B2AE3D)) ^ np.uint64(seed)
    h ^= h >> np.uint64(15)
    h *= np.uint64(0x2C1B3C6D)
    h ^= h >> np.uint64(12)
    h *= np.uint64(0x297A2D39)
    h ^= h >> np.uint64(15)
    return (h & np.uint64(0xFFFFFF)).astype(np.float64) / float(0xFFFFFF)


def vnoise(P_pts, seed):
    Pi = np.floor(P_pts)
    f = P_pts - Pi
    f = f * f * (3.0 - 2.0 * f)
    Pi = Pi.astype(np.int64)
    out = np.zeros(len(P_pts))
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
                out += _hash(Pi[:, 0] + dx, Pi[:, 1] + dy, Pi[:, 2] + dz, seed) * w
    return out


def fbm(P_pts, seed, octaves=3):
    tot, amp, norm = np.zeros(len(P_pts)), 1.0, 0.0
    for o in range(octaves):
        tot += vnoise(P_pts * (2.0 ** o), seed + o * 1013) * amp
        norm += amp
        amp *= 0.5
    return tot / norm


def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def weather_and_normals(name, paints, pid, P_pos, N, ao, edge, mask, res, overhead, cc0_sets):
    """Composite 4K CC0 PBR maps with analytical transit wear, perforations, placards & tangent normals."""
    n = len(pid)
    seed = zlib.crc32(name.encode())
    x, y, z = P_pos[:, 0], P_pos[:, 1], P_pos[:, 2]
    n1 = fbm(P_pos * 7.0, seed + 1, 3)
    n2 = fbm(P_pos * 26.0, seed + 2, 3)
    n_brush = fbm(P_pos * np.array([14.0, 110.0, 110.0]), seed + 4, 2)
    em = np.clip(edge * 6.0, 0.0, 1.0)
    convex = em * ss(0.45, 0.88, ao)
    dust = lin('#44403a')

    col = np.zeros((n, 3))
    rough = np.ones(n)
    metal = np.zeros(n)
    height = np.zeros(n)

    for i, pname in enumerate(paints):
        s = pid == i
        if not s.any():
            continue
        p = PAINTS[pname]
        cnt = int(s.sum())
        c = np.tile(lin(p['c']), (cnt, 1))
        r = np.full(cnt, p['r'])
        mt = np.full(cnt, p['m'])
        h = np.zeros(cnt)
        Ps = P_pos[s]
        Ns = N[s]

        # Sample genuine 4K CC0 PBR source set (albedo micro-tone, roughness delta & normal height)
        cc0_key = p.get('cc0')
        if cc0_key and cc0_key in cc0_sets:
            lum_d, r_d, bmp = sample_cc0_triplanar(cc0_sets[cc0_key], Ps, Ns, p.get('tile', 0.5))
            c *= np.clip(1.0 + lum_d * 0.48, 0.72, 1.28)[:, None]
            r += r_d * 0.28
            h += bmp * 0.42

        # Directional brushed stainless steel micro-grain + subtle commuter sheen
        if p.get('brush'):
            br = p['brush']
            grain = (n_brush[s] - 0.5) * 2.0
            c *= (1.0 + br * 0.08 * grain)[:, None]
            r += br * 0.06 * (-grain)
            h += br * 0.24 * grain

        # Broad organic tonal mottling
        mot = p.get('mottle', 0.08)
        c *= (1.0 + mot * (n1[s] - 0.5) * 2.0)[:, None]
        c *= (1.0 + mot * 0.45 * (n2[s] - 0.5) * 2.0)[:, None]

        # Perforated brushed-stainless transit bench slats: crisp staggered circular ventilation holes
        # + subtle commuter seat-center glossy polish wear!
        if p.get('perf'):
            px_s, py_s, pz_s = Ps[:, 0], Ps[:, 1], Ps[:, 2]
            # Perforation grid on horizontal seat slats (|Ny| > 0.65) and vertical backrest slats (|Nz| > 0.65)
            is_seat = np.abs(Ns[:, 1]) > 0.62
            is_back = np.abs(Ns[:, 2]) > 0.62
            pitch = 0.022
            # Staggered hexagonal hole lattice along X and secondary axis (Z for seat, Y for backrest)
            u_g = px_s / pitch
            v_g = np.where(is_seat, pz_s / pitch, py_s / pitch)
            row_i = np.floor(v_g)
            u_off = np.mod(u_g + 0.5 * np.mod(row_i, 2.0), 1.0) - 0.5
            v_off = np.mod(v_g, 1.0) - 0.5
            dist = np.hypot(u_off, v_off)
            # Keep solid clean margins near bench ends and slat edges
            in_x = (np.abs(px_s) < 1.16) & (np.abs(px_s) > 0.065)
            in_zone = (is_seat | is_back) & in_x
            hole = (1.0 - ss(0.18, 0.25, dist)) * in_zone
            rim = ss(0.23, 0.28, dist) * (1.0 - ss(0.30, 0.37, dist)) * in_zone
            # Dark recessed hole cavities + crisp chamfered bright metallic rim normals
            c = c * (1.0 - 0.78 * hole)[:, None] + lin('#dde4ea') * (0.14 * rim)[:, None]
            r = r * (1.0 - hole) + 0.85 * hole - 0.06 * rim
            mt = mt * (1.0 - 0.85 * hole)
            h -= hole * 0.85
            h += rim * 0.18
            # Commuter seating polish sheen across middle seating bays (`|x| in [0.16..1.04]`)
            seat_polish = is_seat * ss(0.10, 0.26, np.abs(px_s)) * (1.0 - ss(0.96, 1.14, np.abs(px_s))) * (0.55 + 0.45 * n1[s])
            r = r - 0.11 * seat_polish
            c *= (1.0 + 0.07 * seat_polish)[:, None]

        # Elevator call plate subtle finger-touch glossy wear halos around UP (y=0.242) & DOWN (y=0.148) buttons
        if p.get('touch_plate'):
            d_up = np.hypot(Ps[:, 0], Ps[:, 1] - 0.242)
            d_dn = np.hypot(Ps[:, 0], Ps[:, 1] - 0.148)
            touch = np.maximum(1.0 - ss(0.028, 0.075, d_up), 1.0 - ss(0.028, 0.075, d_dn))
            touch *= (Ns[:, 2] > 0.7) * (0.65 + 0.35 * n2[s])
            r = r - 0.10 * touch
            c *= (1.0 + 0.06 * touch)[:, None]

        # Crisp engineered transit placards & signage graphics
        plac = p.get('placard')
        if plac == 'hv':
            # NEMA High-Voltage yellow/black border + dark header band + geometric lightning bolt icon
            u_p = (Ps[:, 0] - (-0.115)) / 0.200  # 0..1 across width
            v_p = (Ps[:, 1] - 0.565) / 0.150     # 0..1 across height
            front = Ns[:, 2] > 0.7
            border = ((u_p < 0.06) | (u_p > 0.94) | (v_p < 0.08) | (v_p > 0.92)) & front
            header = (v_p > 0.64) & (v_p <= 0.92) & (u_p >= 0.06) & (u_p <= 0.94) & front
            # Red DANGER pill inside black header
            pill = (v_p > 0.70) & (v_p < 0.87) & (u_p > 0.16) & (u_p < 0.84) & front
            # Bold black lightning bolt & text bar strips on yellow lower field
            bolt_hi = (v_p > 0.36) & (v_p < 0.58) & (np.abs((u_p - 0.28) - (v_p - 0.47) * 0.45) < 0.045) & front
            bolt_lo = (v_p > 0.16) & (v_p < 0.40) & (np.abs((u_p - 0.31) - (v_p - 0.28) * 0.45) < 0.038) & front
            text_l1 = (v_p > 0.40) & (v_p < 0.50) & (u_p > 0.46) & (u_p < 0.86) & front
            text_l2 = (v_p > 0.22) & (v_p < 0.32) & (u_p > 0.46) & (u_p < 0.80) & front
            blk = border | header | bolt_hi | bolt_lo | text_l1 | text_l2
            c = np.where(blk[:, None], lin('#141618'), c)
            c = np.where(pill[:, None], lin('#b82018'), c)
            h += np.where(border | bolt_hi | bolt_lo, 0.18, 0.0)
        elif plac == 'fire':
            # Crisp white NFPA "FIRE" band on upper red faceplate (`Y in [-0.036 .. -0.014]`)
            front = Ns[:, 2] > 0.7
            band = (Ps[:, 1] > -0.036) & (Ps[:, 1] < -0.015) & (np.abs(Ps[:, 0]) < 0.046) & front
            # Four clean block-letter strokes ("F I R E") inside the band
            u_f = (Ps[:, 0] + 0.042) / 0.084  # 0..1
            v_f = (Ps[:, 1] + 0.034) / 0.017  # 0..1
            in_f = (u_f > 0.05) & (u_f < 0.95) & (v_f > 0.15) & (v_f < 0.85) & band
            # Crisp high-contrast white bar glyphs readable from corridor distance ("F I R E")
            l_F = ((u_f > 0.08) & (u_f < 0.14)) | ((u_f >= 0.14) & (u_f < 0.24) & ((v_f > 0.70) | ((v_f > 0.42) & (v_f < 0.56))))
            l_I = (u_f > 0.34) & (u_f < 0.41)
            l_R_leg = (v_f >= 0.15) & (v_f <= 0.46) & (np.abs((u_f - 0.57) - (0.46 - v_f) * 0.34) < 0.032)
            l_R = (
                ((u_f > 0.50) & (u_f < 0.56))
                | ((u_f >= 0.56) & (u_f < 0.67) & ((v_f > 0.70) | ((v_f > 0.44) & (v_f < 0.56))))
                | ((u_f > 0.62) & (u_f < 0.68) & (v_f > 0.48))
                | l_R_leg
            )
            l_E = ((u_f > 0.76) & (u_f < 0.82)) | ((u_f >= 0.82) & (u_f < 0.92) & ((v_f > 0.70) | ((v_f > 0.43) & (v_f < 0.55)) | (v_f < 0.28)))
            letters = (l_F | l_I | l_R | l_E) & in_f
            c = np.where(letters[:, None], lin('#f2f4f6'), c)
            r = np.where(letters, 0.28, r)
            h += np.where(letters, 0.20, 0.0)
        elif plac == 'braille':
            # Tactile ADA Braille dots & raised white silver stripe on dark anodized plaque
            front = Ns[:, 2] > 0.7
            # Raised silver border
            bdr = ((np.abs(Ps[:, 0]) > 0.056) | (Ps[:, 1] < 0.043) | (Ps[:, 1] > 0.089)) & front
            # 2 rows x 10 columns of raised circular braille dots
            bx_g = (Ps[:, 0] + 0.045) / 0.0095
            by_g = (Ps[:, 1] - 0.052) / 0.0115
            in_dots = (Ps[:, 0] > -0.048) & (Ps[:, 0] < 0.048) & (Ps[:, 1] > 0.049) & (Ps[:, 1] < 0.078) & front
            du = np.mod(bx_g, 1.0) - 0.5
            dv = np.mod(by_g, 1.0) - 0.5
            # Deterministic braille cell mask (skip ~30% of dots so it reads as real braille!)
            ci = np.floor(bx_g).astype(np.int64)
            ri = np.floor(by_g).astype(np.int64)
            dot_on = (((ci * 7 + ri * 13) % 5) != 0)
            dot = (1.0 - ss(0.16, 0.28, np.hypot(du, dv))) * in_dots * dot_on
            c = np.where(bdr[:, None], lin('#aeb6be'), c)
            c = c + (lin('#dce2e8') - c) * (dot * 0.85)[:, None]
            h += dot * 0.95 + np.where(bdr, 0.25, 0.0)

        # Convex bevel metallic edge wear highlights
        if p.get('wear'):
            w = p['wear'] * ss(0.14, 0.56, convex[s]) * (0.48 + 0.52 * ss(0.28, 0.72, n2[s]))
            c = c + (lin(p.get('wear_col', '#c0c6cc')) - c) * w[:, None]
            r = r + (0.28 - r) * w
            mt = mt + (p.get('wear_metal', mt) - mt) * w

        # Base-contact & crevice grime
        if p.get('grime') and not overhead:
            g = p['grime'] * (0.60 * (1.0 - ss(0.0, 0.12, y[s])) + 0.45 * (1.0 - ao[s])) * (0.6 + 0.7 * n2[s])
            g = np.clip(g, 0.0, 0.68)
            c = c + (dust * (0.85 + 0.30 * n1[s])[:, None] - c) * g[:, None]
            r = r + (0.86 - r) * g
            mt = mt * (1.0 - g * 0.75)

        # Soft albedo crevice AO (ORM R-channel carries full Cycles AO for PBR shading)
        c *= (0.68 + 0.32 * ao[s])[:, None]
        col[s] = c
        rough[s] = r
        metal[s] = mt
        height[s] = h

    # Derive OpenGL (+Y) tangent-space normal map from 2D height field strictly inside UV islands
    h2 = height.reshape(res, res)
    m2 = mask.reshape(res, res)
    pid2 = pid.reshape(res, res)
    dx = np.zeros_like(h2)
    dy = np.zeros_like(h2)
    same_x = m2[:, :-1] & m2[:, 1:] & (pid2[:, :-1] == pid2[:, 1:])
    same_y = m2[:-1, :] & m2[1:, :] & (pid2[:-1, :] == pid2[1:, :])
    dx[:, :-1] = np.where(same_x, h2[:, 1:] - h2[:, :-1], 0.0)
    dy[:-1, :] = np.where(same_y, h2[1:, :] - h2[:-1, :], 0.0)
    strength = 2.4
    nx = -dx * strength
    ny = -dy * strength
    nz = np.ones_like(h2)
    inv_l = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    nrm8 = np.stack([
        np.clip(np.round((nx * inv_l * 0.5 + 0.5) * 255.0), 0, 255),
        np.clip(np.round((ny * inv_l * 0.5 + 0.5) * 255.0), 0, 255),
        np.clip(np.round((nz * inv_l * 0.5 + 0.5) * 255.0), 0, 255),
    ], axis=2).astype(np.uint8).reshape(res * res, 3)

    return np.clip(col, 0.0, 1.0), np.clip(rough, 0.06, 1.0), np.clip(metal, 0.0, 1.0), nrm8


def make_image(name, rgb8, res, colorspace):
    img = bpy.data.images.new(name, res, res, alpha=False)
    img.colorspace_settings.name = colorspace
    px = np.ones((res * res, 4), dtype=np.float32)
    px[:, :3] = rgb8.astype(np.float32) / 255.0
    img.pixels.foreach_set(px.ravel())
    path = os.path.join(bpy.app.tempdir, f'{name}.png')
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    return img


def assign_materials(obj, albedo_img, nrm_img, mr_img, accents):
    """Assign material slot 0 = `body` (UV0 PBR maps) and slots 1.. = lightweight accent materials."""
    me = obj.data
    # Remove any placeholder materials from `to_object` so Blender never suffixes `.001` onto `body` or accents.
    for old in list(bpy.data.materials):
        if old.users == 0:
            bpy.data.materials.remove(old)
    body = bpy.data.materials.new('body')
    body.use_nodes = True
    nt = body.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')

    t0 = nt.nodes.new('ShaderNodeTexImage')
    t0.image = albedo_img
    nt.links.new(t0.outputs['Color'], bsdf.inputs['Base Color'])

    t1 = nt.nodes.new('ShaderNodeTexImage')
    t1.image = nrm_img
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nm.inputs['Strength'].default_value = 0.85
    nt.links.new(t1.outputs['Color'], nm.inputs['Color'])
    nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])

    t2 = nt.nodes.new('ShaderNodeTexImage')
    t2.image = mr_img
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(t2.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])

    me.materials[0] = body

    for idx, acc_key in enumerate(accents):
        spec = ACCENT_MATERIALS[acc_key]
        am = bpy.data.materials.new(acc_key)
        am.use_nodes = True
        absdf = next(n for n in am.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        absdf.inputs['Base Color'].default_value = spec['base']
        absdf.inputs['Roughness'].default_value = spec['rough']
        absdf.inputs['Metallic'].default_value = spec['metal']
        if spec['emissive'] is not None:
            ec, estr = spec['emissive']
            absdf.inputs['Emission Color'].default_value = (ec[0], ec[1], ec[2], 1.0)
            absdf.inputs['Emission Strength'].default_value = estr
        me.materials[1 + idx] = am

    if 'paint' in me.attributes:
        me.attributes.remove(me.attributes['paint'])


def export_glb(obj, path):
    select_only(obj)
    props = bpy.ops.export_scene.gltf.get_rna_type().properties
    kw = dict(
        filepath=path,
        export_format='GLB',
        use_selection=True,
        export_image_format='JPEG',
        export_jpeg_quality=JPEG_QUALITY,
        export_yup=True,
        export_apply=True,
        export_texcoords=True,
        export_normals=True,
        export_tangents=False,
        export_materials='EXPORT',
        export_animations=False,
        export_skins=False,
        export_morph=False,
        export_extras=False,
        export_cameras=False,
        export_lights=False,
        export_all_vertex_colors=False,
    )
    if 'export_vertex_color' in props:
        vc = props['export_vertex_color'].enum_items.keys()
        if 'NONE' in vc:
            kw['export_vertex_color'] = 'NONE'
    if 'export_attributes' in props:
        kw['export_attributes'] = False
    bpy.ops.export_scene.gltf(**kw)


def read_glb(path):
    """Verify exported GLB: glTF 2.0 header, bounds, triangles, materials, baseline JPEG images & UV0."""
    data = open(path, 'rb').read()
    magic, ver, length = struct.unpack_from('<4sII', data, 0)
    assert magic == b'glTF' and ver == 2 and length == len(data), f'{path}: invalid GLB header'
    off = 12
    js, blob = None, b''
    while off < length:
        clen, ctype = struct.unpack_from('<I4s', data, off)
        chunk = data[off + 8: off + 8 + clen]
        if ctype == b'JSON':
            js = json.loads(chunk)
        elif ctype == b'BIN\x00':
            blob = chunk
        off += 8 + clen
    mn, mx = [1e9] * 3, [-1e9] * 3
    tris = 0
    for mesh in js['meshes']:
        for prim in mesh['primitives']:
            acc = js['accessors'][prim['attributes']['POSITION']]
            for i in range(3):
                mn[i] = min(mn[i], acc['min'][i])
                mx[i] = max(mx[i], acc['max'][i])
            tris += (js['accessors'][prim['indices']]['count'] if 'indices' in prim else acc['count']) // 3
            assert 'TEXCOORD_0' in prim['attributes'], f'{path}: missing TEXCOORD_0'
            assert 'NORMAL' in prim['attributes'], f'{path}: missing NORMAL'
    images = []
    for img in js.get('images', []):
        bv = js['bufferViews'][img['bufferView']]
        b = blob[bv.get('byteOffset', 0): bv.get('byteOffset', 0) + bv['byteLength']]
        baseline = b[:2] == b'\xff\xd8' and b'\xff\xc0' in b and b'\xff\xc2' not in b
        w = h = None
        i = b.find(b'\xff\xc0')
        if i >= 0:
            h, w = struct.unpack_from('>HH', b, i + 5)
        images.append({'mime': img.get('mimeType'), 'baseline': baseline, 'size': [w, h], 'bytes': len(b)})
    mats = [mt.get('name') for mt in js.get('materials', [])]
    body_idx = mats.index('body')
    mat0 = js['materials'][body_idx]
    has_maps = {
        'baseColor': 'baseColorTexture' in mat0.get('pbrMetallicRoughness', {}),
        'normal': 'normalTexture' in mat0,
        'metallicRoughness': 'metallicRoughnessTexture' in mat0.get('pbrMetallicRoughness', {}),
    }
    return {
        'min': mn, 'max': mx, 'dims': [mx[i] - mn[i] for i in range(3)],
        'triangles': tris, 'materials': mats, 'images': images, 'hasMaps': has_maps,
    }


def build_hero(name, spec, cc0_sets):
    os.makedirs(OUT_DIR, exist_ok=True)
    reset()
    m = Mesh()
    spec['build'](m)
    res = spec.get('atlas', ATLAS_PX)
    obj, paints, accents = to_object(m, name)

    unwrap(obj)
    pid, P_pos, Nn, ao, edge, mask = bake(obj, res, spec.get('overhead', False), spec.get('ao', 0.25))
    col, rough, metal, nrm8 = weather_and_normals(
        name, paints, pid, P_pos, Nn, ao, edge, mask, res, spec.get('overhead', False), cc0_sets
    )

    albedo_img = make_image(f'{name}-albedo', to_srgb8(col), res, 'sRGB')
    nrm_img = make_image(f'{name}-normal', nrm8, res, 'Non-Color')
    mr8 = np.stack([
        np.clip(np.round(ao * 255.0), 0, 255),
        np.clip(np.round(rough * 255.0), 0, 255),
        np.clip(np.round(metal * 255.0), 0, 255),
    ], axis=1).astype(np.uint8)
    mr_img = make_image(f'{name}-orm', mr8, res, 'Non-Color')

    assign_materials(obj, albedo_img, nrm_img, mr_img, accents)
    out_path = os.path.join(OUT_DIR, f'{name}.glb')
    export_glb(obj, out_path)

    info = read_glb(out_path)
    raw = open(out_path, 'rb').read()
    assert 'body' in info['materials'], f'{name}: missing body material ({info["materials"]})'
    assert all(im['baseline'] and im['mime'] == 'image/jpeg' for im in info['images']), f'{name}: images {info["images"]}'
    assert all(info['hasMaps'].values()), f'{name}: missing PBR maps {info["hasMaps"]}'

    if name == 'transit_bench_hero':
        assert abs(info['dims'][0] - 2.46) < 0.015, f'bench len X {info["dims"][0]} != 2.46'
        assert abs(info['dims'][2] - 1.12) < 0.015, f'bench wid Z {info["dims"][2]} != 1.12'
        assert abs(info['min'][1]) < 0.002, f'bench bottom Y {info["min"][1]} != 0.0'

    row = {
        'path': f'public/assets/stations/modular/{name}.glb',
        'url': f'/assets/stations/modular/{name}.glb',
        'slot': spec['slot'],
        'pivotAnchor': spec['pivot'],
        'sha256': hashlib.sha256(raw).hexdigest(),
        'bytes': len(raw),
        'triangles': info['triangles'],
        'dimensionsM': [round(d, 4) for d in info['dims']],
        'boundsM': {'min': [round(x, 4) for x in info['min']], 'max': [round(x, 4) for x in info['max']]},
        'atlasPx': res,
        'materials': info['materials'],
        'maps': info['hasMaps'],
        'images': info['images'],
        'source': {
            'generator': 'procedural Blender 5.x model + 4K CC0 PBR Cycles-baked albedo/normal/ORM atlas (scripts/blender-subway/build_station_modular.py)',
            'script': 'scripts/blender-subway/build_station_modular.py',
            'scriptSha256': hashlib.sha256(open(SCRIPT, 'rb').read()).hexdigest(),
            'blender': bpy.app.version_string,
            'license': 'authored for this repository; 4K CC0-1.0 PBR texture sources (ambientCG Metal009, Poly Haven blue_metal_plate & painted_metal_shutter)',
        },
    }
    print(f'[station-modular] {name}: {info["triangles"]} tris, {len(raw):,} B, dims={row["dimensionsM"]}, '
          f'bounds=[{row["boundsM"]["min"]}..{row["boundsM"]["max"]}], mats={info["materials"]}')
    return row


# ============================================================================ studio QA renders

def render_studio_sheets(render_dir, names):
    """Render Cycles studio QA sheets of re-imported `.glb` files for visual verification."""
    os.makedirs(render_dir, exist_ok=True)
    reset()
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 36
    sc.cycles.use_denoising = True
    for vt in ('AgX', 'Filmic', 'Standard'):
        try:
            sc.view_settings.view_transform = vt
            break
        except TypeError:
            continue

    world = bpy.data.worlds.new('studio_world')
    sc.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.36, 0.39, 0.44, 1.0)
    bg.inputs['Strength'].default_value = 0.85

    sun = bpy.data.objects.new('sun_key', bpy.data.lights.new('sun_key', 'SUN'))
    sun.data.energy = 3.6
    sun.data.color = (1.0, 0.96, 0.90)
    sun.data.angle = math.radians(3.0)
    sun.rotation_euler = (math.radians(44), math.radians(10), math.radians(-32))
    sc.collection.objects.link(sun)

    fill = bpy.data.objects.new('sun_fill', bpy.data.lights.new('sun_fill', 'SUN'))
    fill.data.energy = 1.4
    fill.data.color = (0.78, 0.88, 1.0)
    fill.data.angle = math.radians(20.0)
    fill.rotation_euler = (math.radians(60), math.radians(-12), math.radians(145))
    sc.collection.objects.link(fill)

    def bounds(objs):
        bpy.context.view_layer.update()
        pts = [o.matrix_world @ Vector(c) for o in objs for c in o.bound_box]
        return (
            Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))),
            Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts))),
        )

    def shoot(path, objs, res_x, res_y, az, el=20.0, pad=1.18):
        mn, mx = bounds(objs)
        c = (mn + mx) * 0.5
        cam_d = bpy.data.cameras.new('cam')
        cam_d.type = 'ORTHO'
        cam = bpy.data.objects.new('cam', cam_d)
        sc.collection.objects.link(cam)
        d = Vector((
            math.sin(math.radians(az)) * math.cos(math.radians(el)),
            -math.cos(math.radians(az)) * math.cos(math.radians(el)),
            math.sin(math.radians(el)),
        ))
        cam.location = c + d * 25.0
        cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        rot = cam.rotation_euler.to_matrix()
        right, upv = rot @ Vector((1, 0, 0)), rot @ Vector((0, 1, 0))
        corners = [Vector((x, y, z)) for x in (mn.x, mx.x) for y in (mn.y, mx.y) for z in (mn.z, mx.z)]
        w = max(abs((p - c).dot(right)) for p in corners) * 2.0
        h = max(abs((p - c).dot(upv)) for p in corners) * 2.0
        cam_d.ortho_scale = max(w, h * (res_x / res_y)) * pad
        cam_d.clip_end = 200.0
        sc.camera = cam
        sc.render.resolution_x, sc.render.resolution_y = res_x, res_y
        sc.render.filepath = path
        bpy.ops.render.render(write_still=True)
        bpy.data.objects.remove(cam, do_unlink=True)

    views = {
        'transit_bench_hero': (34.0, 22.0),
        'cctv_dome_hero': (28.0, -24.0),
        'fire_alarm_sprinkler_hero': (22.0, 10.0),
        'floor_drain_grate_hero': (26.0, 48.0),
        'electrical_panel_hero': (24.0, 12.0),
        'elevator_call_plate_hero': (18.0, 8.0),
    }

    for name in names:
        glb_path = os.path.join(OUT_DIR, f'{name}.glb')
        if not os.path.exists(glb_path):
            continue
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=glb_path)
        objs = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
        az, el = views.get(name, (28.0, 20.0))
        shoot(os.path.join(render_dir, f'studio-{name}.png'), objs, 768, 768, az=az, el=el)
        for o in objs:
            bpy.data.objects.remove(o, do_unlink=True)
    print(f'[station-modular] studio QA renders written to {render_dir}')


# ============================================================================ main

def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    render_dir = None
    if '--renders' in argv:
        i = argv.index('--renders')
        render_dir = argv[i + 1]
        del argv[i:i + 2]
    no_build = '--no-build' in argv
    only = [a for a in argv if not a.startswith('--')] or list(HEROES)

    cc0_sets, cc0_prov = load_cc0_sets()

    rows = {}
    if os.path.exists(PROVENANCE_PATH):
        rows = json.load(open(PROVENANCE_PATH)).get('assets', {})

    if not no_build:
        for name in only:
            rows[name] = build_hero(name, HEROES[name], cc0_sets)
        os.makedirs(OUT_DIR, exist_ok=True)
        prov = {
            'version': 'station-modular-v1',
            'note': 'Reusable Embarcadero & San Francisco transit station modular F_UV0_MAPS hero GLBs '
                    'sculpted and Cycles-baked by scripts/blender-subway/build_station_modular.py using '
                    '4K (4096x4096) CC0-1.0 PBR texture sources (ambientCG Metal009, Poly Haven '
                    'blue_metal_plate & painted_metal_shutter). Frame: glTF Y-up, material 0 `body` '
                    'carrying 1024x1024 baseline-JPEG albedo, tangent-space normal, and ORM (R=AO, '
                    'G=roughness, B=metalness) maps plus optional lightweight accent slots.',
            'cc0Sources': cc0_prov,
            'assets': {k: rows[k] for k in sorted(rows)},
        }
        with open(PROVENANCE_PATH, 'w') as f:
            json.dump(prov, f, indent=2, sort_keys=False)
            f.write('\n')
        print(f'[station-modular] wrote {PROVENANCE_PATH}')

    if render_dir:
        render_studio_sheets(render_dir, only)


if __name__ == '__main__':
    main()
