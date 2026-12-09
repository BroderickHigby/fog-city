"""Build Hyper-Realistic Individual Transit Station Hero `F_UV0_MAPS` GLBs
(Blender 5.x / Cycles + 4K CC0 PBR source sampling + high-DPI Pillow UI atlases).

Usage (headless):
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \\
    --python scripts/blender-subway/build_station_heroes.py [-- [name ...] [--renders DIR]]

Deliverables written to `public/assets/stations/heroes/`:
  * `clipper_tvm_hero.glb`            — 1:1 standalone San Francisco BART / Clipper Ticket
                                        Vending Machine (0.86 x 0.62 x 1.88 m): navy steel &
                                        No. 4 brushed stainless cabinet, recessed toe-kick plinth,
                                        overhanging backlit `TICKETS & CLIPPER` canopy with
                                        under-hood LED task light, recessed angled backlit LCD
                                        touchscreen behind clear anti-vandal glass, glowing blue
                                        Clipper NFC tap pad, deeply recessed bill acceptor with
                                        3 green LED arrows, coin acceptor & return button, EMV
                                        card reader, stainless PCI PIN keypad hood with 16 raised
                                        3D keys & backlit `ENTER PIN` LCD, deeply recessed card/
                                        receipt hopper with emerald pickup LED & smoked flap,
                                        angled stainless coin scoop, ADA Braille audio plate,
                                        piano hinge, Medeco lock cylinder & side louvers.
  * `elevator_cab_hero.glb`           — 1:1 moving transit elevator cab (2.00 x 1.60 x 2.35 m
                                        matching `eo_landmarks::access`): multi-panel No. 4 brushed
                                        stainless interior with dark shadow reveals, panoramic rear
                                        tempered observation glass window, curved 90-deg tubular
                                        stainless handrails on machined standoffs, sculpted 3D Car
                                        Operating Panel (COP) with raised halo-lit pushbuttons,
                                        tactile ADA Braille plaques, glowing amber dot-matrix floor
                                        display, perforated intercom grille, Firefighter Phase II
                                        key switch, framed California State Inspection Permit,
                                        coffered stainless ceiling with 4 baffled LED downlights,
                                        HVAC louver vent, smoked CCTV dome, Pirelli studded rubber
                                        floor, grooved aluminum sill track, and exterior steel car
                                        sling with 3-wheel roller guide shoes & wire-rope hitch.
  * `elevator_door_left_hero.glb`     — 1:1 center-parting left brushed-stainless elevator door
  * `elevator_door_right_hero.glb`      & right leaf (0.55 x 0.035 x 2.13 m each) with true
                                        cut-through hollow vision window, stepped stainless collar,
                                        extruded black EPDM rubber gasket, transparent smoked
                                        laminated glass pane, full-height infrared light-curtain
                                        rubber astragal, top hanger track & rollers, and sill gibs.
  * `elevator_landing_portal_hero.glb`— 1:1 elevator landing doorway surround (mitered splayed
                                        brushed stainless frame, beveled extruded grooved aluminum
                                        floor sill seamlessly seating into the marble floor,
                                        recessed smoked-glass overhead amber dot-matrix floor
                                        indicator & directional hall lantern, and twin jamb ADA
                                        Braille floor designation plates).
  * `elevator_shaft_mechanics_hero.glb`— 1:1 glass-shaft hoistway mechanical assembly (X-shaped
                                        4-point machined stainless glass spider clamps & routels,
                                        structural steel T-section guide rails with floor brackets
                                        & fishplates, stacked cast-iron counterweight frame,
                                        braided hoist wire ropes, and pit buffer springs).
  * `heroes.provenance.json`          — SHA-256, byte size, triangle count, metric bounds,
                                        materials, and 4K CC0-1.0 source provenance.
"""

import bpy
import hashlib
import json
import math
import os
import struct
import subprocess
import sys
import tempfile

import numpy as np
from mathutils import Matrix, Quaternion, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SCRIPT = os.path.abspath(__file__)
ATLAS_SCRIPT = os.path.join(os.path.dirname(SCRIPT), 'build_station_hero_atlases.py')
OUT_DIR = os.path.join(ROOT, 'public', 'assets', 'stations', 'heroes')
PROVENANCE_PATH = os.path.join(OUT_DIR, 'heroes.provenance.json')

ATLAS_PX = 1024
JPEG_QUALITY = 92
BAKE_MARGIN = 8
SHARP_ANGLE = math.radians(24.0)
TAU = math.tau
PI = math.pi

# Exact `eo_landmarks::access` & `eo_landmarks::lift_car` dimensions (mm-locked!)
CAR_W = 2.00
CAR_D = 1.60
CAR_H = 2.35
CAR_DOOR_W = 1.10
CAR_DOOR_H = 2.13
FRONT_IN = 0.072
HANDRAIL_Y = 0.90
TVM_W = 0.86
TVM_D = 0.62
TVM_H = 1.88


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
    'rubber_grain': {
        'source': 'polyhaven',
        'id': 'asphalt_04',
        'licence': 'CC0-1.0',
        'page': 'https://polyhaven.com/a/asphalt_04',
        'albedo': 'polyhaven/asphalt_04/asphalt_04_diff_4k.jpg',
        'rough': 'polyhaven/asphalt_04/asphalt_04_arm_4k.jpg',
        'normal': 'polyhaven/asphalt_04/asphalt_04_nor_gl_4k.jpg',
        'arm': True,
    },
    'granite_stone': {
        'source': 'polyhaven',
        'id': 'granite_wall',
        'licence': 'CC0-1.0',
        'page': 'https://polyhaven.com/a/granite_wall',
        'albedo': 'polyhaven/granite_wall/granite_wall_diff_4k.jpg',
        'rough': 'polyhaven/granite_wall/granite_wall_arm_4k.jpg',
        'normal': 'polyhaven/granite_wall/granite_wall_nor_gl_4k.jpg',
        'arm': True,
    },
}

_CC0_CACHE = {}
_CC0_PROVENANCE = []


def _load_4k_downsampled(full_path, target=512, is_color=True):
    img = bpy.data.images.load(full_path, check_existing=False)
    img.colorspace_settings.name = 'sRGB' if is_color else 'Non-Color'
    w, h = img.size[0], img.size[1]
    assert w >= 4096 and h >= 4096, f'{full_path}: expected >= 4096x4096 CC0 source, got {w}x{h}'
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    bpy.data.images.remove(img)
    arr = px.reshape(h, w, 4)[:, :, :3]
    bh, bw = h // target, w // target
    arr = arr[:bh * target, :bw * target, :].reshape(target, bh, target, bw, 3).mean(axis=(1, 3))
    return arr, (w, h)


def _periodic_gauss_1d(arr, sigma, axis):
    """Separable periodic Gaussian blur along `axis` (keeps seamless tiling with zero edge seams)."""
    if sigma <= 0.15:
        return arr
    rad = max(1, int(math.ceil(sigma * 2.5)))
    ks = np.arange(-rad, rad + 1, dtype=np.float64)
    w = np.exp(-0.5 * (ks / sigma) ** 2)
    w /= w.sum()
    out = np.zeros_like(arr, dtype=np.float64)
    for k, wk in zip(ks.astype(int), w):
        out += np.roll(arr, int(k), axis=axis) * wk
    return out


def _periodic_gauss_2d(arr, sigma_y, sigma_x):
    return _periodic_gauss_1d(_periodic_gauss_1d(arr, sigma_x, axis=1), sigma_y, axis=0)


def load_cc0_sets():
    if _CC0_CACHE:
        return _CC0_CACHE, _CC0_PROVENANCE
    cc0_root = discover_cc0_root()
    if not cc0_root:
        print('[station-heroes] WARNING: external/cc0 not found; using deterministic procedural metal synthesis')
        return _CC0_CACHE, _CC0_PROVENANCE
    print(f'[station-heroes] loading 4K CC0 PBR sources from {cc0_root}')
    for key, spec in CC0_SOURCES_SPEC.items():
        p_alb = os.path.join(cc0_root, spec['albedo'])
        p_rgh = os.path.join(cc0_root, spec['rough'])
        p_nrm = os.path.join(cc0_root, spec['normal'])
        if not (os.path.isfile(p_alb) and os.path.isfile(p_rgh) and os.path.isfile(p_nrm)):
            print(f'[station-heroes] skipping missing CC0 set {key}')
            continue
        alb, sz_a = _load_4k_downsampled(p_alb, target=512, is_color=True)
        rgh_rgb, sz_r = _load_4k_downsampled(p_rgh, target=512, is_color=False)
        nrm, sz_n = _load_4k_downsampled(p_nrm, target=512, is_color=False)
        lum = alb[:, :, 0] * 0.2126 + alb[:, :, 1] * 0.7152 + alb[:, :, 2] * 0.0722
        lum_delta = lum - float(lum.mean())
        r_ch = rgh_rgb[:, :, 1] if spec['arm'] else rgh_rgb[:, :, 0]
        r_delta = r_ch - float(r_ch.mean())
        if key == 'metal_brushed':
            # Pre-filter 4K Metal009 cleanly below 512px cooked UV Nyquist while preserving its
            # authentic horizontal No. 4 satin grain; derive scalar height from smoothed
            # luminance/roughness rather than double-differentiating NormalGL (prevents ringing!).
            lum_delta = _periodic_gauss_2d(lum_delta, sigma_y=2.2, sigma_x=4.5)
            r_delta = _periodic_gauss_2d(r_delta, sigma_y=2.2, sigma_x=4.5)
            bump = (lum_delta * 0.65 - r_delta * 0.35).astype(np.float32)
        else:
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
    if cc0_set is None:
        z = np.zeros(len(P), dtype=np.float64)
        return z, z, z
    sz = cc0_set['size']
    inv_t = 1.0 / max(tile_m, 1e-4)
    w = np.power(np.abs(N), 4.0)
    w /= np.maximum(w.sum(axis=1, keepdims=True), 1e-6)

    def fetch(u_coord, v_coord):
        # Smooth periodic bilinear sampling (eliminates nearest-neighbor stair-stepping in normals!)
        uf = np.mod(u_coord * inv_t, 1.0) * sz
        vf = np.mod(v_coord * inv_t, 1.0) * sz
        u0 = np.floor(uf).astype(np.int64) % sz
        v0 = np.floor(vf).astype(np.int64) % sz
        u1 = (u0 + 1) % sz
        v1 = (v0 + 1) % sz
        fu = uf - np.floor(uf)
        fv = vf - np.floor(vf)
        w00 = (1.0 - fu) * (1.0 - fv)
        w10 = fu * (1.0 - fv)
        w01 = (1.0 - fu) * fv
        w11 = fu * fv

        def bilerp(arr):
            return (
                arr[v0, u0] * w00
                + arr[v0, u1] * w10
                + arr[v1, u0] * w01
                + arr[v1, u1] * w11
            )

        return (
            bilerp(cc0_set['lum_delta']),
            bilerp(cc0_set['r_delta']),
            bilerp(cc0_set['bump']),
        )

    lx, rx, bx = fetch(P[:, 2], P[:, 1])
    ly, ry, by = fetch(P[:, 0], P[:, 2])
    lz, rz, bz = fetch(P[:, 0], P[:, 1])
    return (
        (lx * w[:, 0] + ly * w[:, 1] + lz * w[:, 2]).astype(np.float64),
        (rx * w[:, 0] + ry * w[:, 1] + rz * w[:, 2]).astype(np.float64),
        (bx * w[:, 0] + by * w[:, 1] + bz * w[:, 2]).astype(np.float64),
    )


# ============================================================================ Paint & Material Definitions

P = dict
PAINTS = {
    # No. 4 brushed 304/316 stainless steel (TVM fascia, elevator cab panels, doors, jambs, spider clamps)
    'stainless_brushed':  P(c='#c5cbd0', r=0.32, m=0.88, cc0='metal_brushed', tile=0.72, brush=0.42, nrm_gain=0.35, wear=0.22, wear_col='#e2e7ec', wear_metal=0.94, grime=0.07),
    # Satin directional stainless (slightly warmer/softer batch tone for secondary reveal trims & ceilings)
    'stainless_satin':    P(c='#b4bac0', r=0.35, m=0.85, cc0='metal_brushed', tile=0.76, brush=0.32, nrm_gain=0.35, wear=0.20, wear_col='#d6dce2', wear_metal=0.92, grime=0.09),
    # Mirror-machined bright chrome (handrail standoffs, fasteners, Medeco lock cylinder, button rings, spider bolts)
    'chrome_machined':    P(c='#dce2e8', r=0.16, m=0.95, cc0='metal_brushed', tile=0.48, brush=0.14, nrm_gain=0.25, wear=0.18, wear_col='#f2f6fa', wear_metal=0.98),
    # Extruded grooved aluminum elevator threshold sill (analytical fine traction ribs!)
    'aluminum_sill':      P(c='#c2c8ce', r=0.30, m=0.91, cc0='metal_brushed', tile=0.40, sill_ribs=True, wear=0.44, wear_col='#e6ecf2', wear_metal=0.96, grime=0.18),
    # BART / Clipper heavy powder-coated transit navy steel cabinet
    'tvm_navy_steel':     P(c='#162844', r=0.38, m=0.36, cc0='metal_painted', tile=0.65, mottle=0.10, wear=0.32, wear_col='#496284', wear_metal=0.72, grime=0.18),
    # Dark powder-coated gunmetal / steel structural frame (car sling, guide rails, brackets, canopy trim)
    'gunmetal_steel':     P(c='#2b3138', r=0.45, m=0.72, cc0='metal_painted', tile=0.55, mottle=0.12, wear=0.36, wear_col='#6d7682', wear_metal=0.88, grime=0.22),
    # Cast-iron counterweight plates & heavy shaft steel
    'cast_iron':          P(c='#383d42', r=0.56, m=0.76, cc0='metal_shutter', tile=0.48, mottle=0.18, wear=0.38, wear_col='#7c848c', wear_metal=0.90, grime=0.28),
    # Braided steel hoist wire rope (helical strand micro-relief!)
    'wire_rope':          P(c='#687078', r=0.42, m=0.86, cc0='metal_brushed', tile=0.24, rope_twist=True, wear=0.30, wear_col='#aeb6be', wear_metal=0.94),
    # Dark anodized aluminum (bezel housings, bill/card frames, reveal shadow joints, window frames)
    'anodized_dark':      P(c='#191d22', r=0.40, m=0.58, cc0='metal_brushed', tile=0.38, mottle=0.08, wear=0.20, wear_col='#4d5560', wear_metal=0.80),
    # Molded vulcanized Pirelli round-stud elevator floor (4K CC0 rubber grain + analytical 27mm round coin studs!)
    'pirelli_rubber':     P(c='#1c1e21', r=0.64, m=0.04, cc0='rubber_grain', tile=0.45, pirelli_studs=True, grime=0.18),
    # Matte extruded EPDM rubber (vision glass gaskets, infrared door light-curtain astragal, toe-kick plinth)
    'epdm_rubber':        P(c='#141618', r=0.78, m=0.03, cc0='rubber_grain', tile=0.35, mottle=0.08, grime=0.20),
    # Deep cavity interior (dispenser mouths, ventilation slots, sill guide tracks, door reveals)
    'cavity_dark':        P(c='#0a0c0f', r=0.58, m=0.15, cc0='metal_shutter', tile=0.32, mottle=0.08),
    # Powder-coated white/warm-gray elevator coffered ceiling backing
    'ceiling_coat':       P(c='#d4d6d2', r=0.58, m=0.06, cc0='metal_painted', tile=0.60, mottle=0.06),
    # Cobalt-blue polycarbonate bezel rim around Clipper NFC tap pad
    'clipper_blue_rim':   P(c='#104da8', r=0.24, m=0.08, cc0='metal_painted', tile=0.35, mottle=0.04, wear=0.18, wear_col='#4d8ce0', wear_metal=0.12),
    # Hydraulic buffer safety yellow-amber spring accent at shaft pit
    'safety_yellow':      P(c='#d49b18', r=0.38, m=0.18, cc0='metal_painted', tile=0.40, mottle=0.08, wear=0.30, wear_col='#ecc460', wear_metal=0.45, grime=0.24),
    # Polyurethane roller guide tire (elevator roller guide shoes)
    'roller_urethane':    P(c='#2c323a', r=0.48, m=0.06, cc0='rubber_grain', tile=0.30, mottle=0.06),
    # Architectural Sierra-gray dressed granite curb plinth (Market Street elevator pavilion base!)
    'granite_plinth':     P(c='#7d8286', r=0.66, m=0.04, cc0='rubber_grain', tile=0.55, mottle=0.14, wear=0.22, wear_col='#b0b5ba', wear_metal=0.06, grime=0.24),
    # Dark architectural bronze-steel structural columns (SF Market Street street elevator headhouse)
    'bronze_steel':       P(c='#38342e', r=0.35, m=0.82, cc0='metal_brushed', tile=0.72, brush=0.32, nrm_gain=0.35, wear=0.24, wear_col='#746b5e', wear_metal=0.92, grime=0.14),
    # Etched white safety visibility stripe on clear polycarbonate faregate wings
    'frosted_stripe':     P(c='#dce4e8', r=0.42, m=0.02, cc0='metal_painted', tile=0.40, mottle=0.04),
}

# Dedicated high-DPI Pillow UV0 atlas materials (packed as baseline JPEG inside GLB!)
# Note: in `draw.wgsl`, F_UV0_MAPS with `emissive > 0` modulates `m.emissive.rgb * alb.rgb`!
ATLAS_MATERIALS = {
    'tvm_screen': dict(
        albedo='tvm_screen_albedo.png', normal=None, orm=None,
        rough=0.14, metal=0.02, emissive=((1.00, 1.00, 1.00), 1.45),
    ),
    'tvm_graphics_emit': dict(
        albedo='tvm_graphics_albedo.png', normal='tvm_graphics_normal.png', orm='tvm_graphics_orm.png',
        rough=0.16, metal=0.04, emissive=((1.00, 1.00, 1.00), 1.40),
    ),
    'tvm_graphics_matte': dict(
        albedo='tvm_graphics_albedo.png', normal='tvm_graphics_normal.png', orm='tvm_graphics_orm.png',
        rough=0.35, metal=0.30, emissive=None,
    ),
    'elevator_ui': dict(
        albedo='elevator_ui_albedo.png', normal='elevator_ui_normal.png', orm='elevator_ui_orm.png',
        rough=0.36, metal=0.24, emissive=None,
    ),
    'elevator_emit': dict(
        albedo='elevator_emit_albedo.png', normal=None, orm=None,
        rough=0.08, metal=0.02, emissive=((1.00, 0.96, 0.90), 2.85),
    ),
    'elevator_floor': dict(
        albedo='elevator_floor_albedo.png', normal='elevator_floor_normal.png', orm='elevator_floor_orm.png',
        rough=0.55, metal=0.02, emissive=None,
    ),
    'faregate_emit': dict(
        albedo='faregate_emit_albedo.png', normal=None, orm=None,
        rough=0.10, metal=0.02, emissive=((1.00, 1.00, 1.00), 2.35),
    ),
    'street_pavilion_emit': dict(
        albedo='street_pavilion_emit_albedo.png', normal=None, orm=None,
        rough=0.12, metal=0.04, emissive=((1.00, 1.00, 1.00), 2.20),
    ),
}

# Lightweight untextured physical glass & HDR emissive LED accents (0 extra GPU texture layers!)
ACCENT_MATERIALS = {
    'clear_glass':        dict(base=(0.82, 0.92, 0.90, 0.11), rough=0.04, metal=0.02, emissive=None, blend=True),
    'smoked_glass':       dict(base=(0.04, 0.05, 0.07, 0.40), rough=0.04, metal=0.04, emissive=None, blend=True),
    'frosted_glass':      dict(base=(0.88, 0.93, 0.95, 0.48), rough=0.38, metal=0.02, emissive=None, blend=True),
    'smoked_dome':        dict(base=(0.022, 0.026, 0.034, 1.0), rough=0.05, metal=0.08, emissive=None, blend=False),
    'led_task_white':     dict(base=(0.94, 0.97, 1.00, 1.0), rough=0.12, metal=0.0, emissive=((0.94, 0.97, 1.00), 3.10), blend=False),
    'led_green_bar':      dict(base=(0.14, 0.96, 0.40, 1.0), rough=0.14, metal=0.0, emissive=((0.14, 0.96, 0.42), 3.40), blend=False),
    'led_beacon_green':   dict(base=(0.10, 1.00, 0.38, 1.0), rough=0.12, metal=0.0, emissive=((0.10, 1.00, 0.40), 4.80), blend=False),
    'led_cyan_glow':      dict(base=(0.24, 0.80, 1.00, 1.0), rough=0.14, metal=0.0, emissive=((0.24, 0.82, 1.00), 2.60), blend=False),
    'led_warm_downlight': dict(base=(1.00, 0.95, 0.86, 1.0), rough=0.14, metal=0.0, emissive=((1.00, 0.94, 0.84), 3.50), blend=False),
    'led_button_halo':    dict(base=(1.00, 0.88, 0.62, 1.0), rough=0.14, metal=0.0, emissive=((1.00, 0.84, 0.52), 2.80), blend=False),
    'led_button_emerg':   dict(base=(1.00, 0.24, 0.14, 1.0), rough=0.14, metal=0.0, emissive=((1.00, 0.22, 0.12), 2.60), blend=False),
}


def lin(hexstr):
    h = hexstr.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return np.array([x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c])


def to_srgb8(x):
    x = np.clip(x, 0.0, 1.0)
    s = np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1.0 / 2.4) - 0.055)
    return np.clip(np.round(s * 255.0), 0, 255).astype(np.uint8)


# ============================================================================ Modelling Kit (glTF Y-up)

class Mesh:
    """Manifold mesh builder in glTF Y-up coordinates (`X` right, `Y` up, `Z` front).
    Each face belongs to one of 3 clean paths:
      - `paint in PAINTS`               -> Cycles-baked 4K-CC0 PBR `body` slot
      - `atlas in ATLAS_MATERIALS`      -> High-DPI Pillow atlas slot with explicit per-corner UVs
      - `accent in ACCENT_MATERIALS`    -> Untextured physical glass or HDR emissive LED slot
    """

    def __init__(self):
        self.v = []
        self.f = []
        self.p = []       # paint name (or None)
        self.atlas = []   # atlas key (or None)
        self.uvs = []     # explicit tuple of (u, v) per face corner when atlas != None
        self.accent = []  # accent key (or None)

    def vert(self, p):
        self.v.append((float(p[0]), float(p[1]), float(p[2])))
        return len(self.v) - 1

    def face(self, idx, paint=None, accent=None, atlas=None, uvs=None):
        if atlas is not None:
            assert atlas in ATLAS_MATERIALS, f'unknown atlas {atlas}'
            assert uvs is not None and len(uvs) == len(idx), 'atlas face requires matching UVs'
            self.f.append(tuple(idx))
            self.p.append(None)
            self.atlas.append(atlas)
            self.uvs.append(tuple((float(u), float(v)) for u, v in uvs))
            self.accent.append(None)
        elif accent is not None:
            assert accent in ACCENT_MATERIALS, f'unknown accent {accent}'
            self.f.append(tuple(idx))
            self.p.append(None)
            self.atlas.append(None)
            self.uvs.append(None)
            self.accent.append(accent)
        else:
            assert paint in PAINTS, f'unknown paint {paint}'
            self.f.append(tuple(idx))
            self.p.append(paint)
            self.atlas.append(None)
            self.uvs.append(None)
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
        if self.uvs[fi] is not None:
            self.uvs[fi] = tuple(reversed(self.uvs[fi]))

    def orient_from(self, f0, inside):
        inside_v = Vector(inside)
        for fi in range(f0, len(self.f)):
            if self.newell(list(self.f[fi])).dot(self.centroid(self.f[fi]) - inside_v) < 0:
                self.reverse(fi)

    def orient_cap(self, fi, outward):
        if self.newell(list(self.f[fi])).dot(Vector(outward)) < 0:
            self.reverse(fi)


def _bridge(m, rings, centres, paint=None, accent=None, closed=True):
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
                m.face(q, paint=paint, accent=accent)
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


def lathe(m, prof, sides, paint=None, at=(0, 0, 0), axis=None, phase=0.0, caps=(True, True), q=None, accent=None):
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
    _bridge(m, rings, centres, paint=paint, accent=accent)
    if caps[0] and prof[0][0] > 1e-7:
        m.face(list(rings[0]), paint=paint, accent=accent)
        m.orient_cap(len(m.f) - 1, (0, -1, 0))
    if caps[1] and prof[-1][0] > 1e-7:
        m.face(list(rings[-1]), paint=paint, accent=accent)
        m.orient_cap(len(m.f) - 1, (0, 1, 0))
    m.place(mk, at=at, axis=axis, q=q)
    return mk


def box(m, mn, mx, paint=None, q=None, pivot=None, accent=None):
    mn, mx = Vector(mn), Vector(mx)
    c = (mn + mx) * 0.5
    mk = m.mark()
    ids = [m.vert((mx.x if k & 1 else mn.x, mx.y if k & 2 else mn.y, mx.z if k & 4 else mn.z)) for k in range(8)]
    f0 = len(m.f)
    for quad in ((1, 3, 7, 5), (4, 6, 2, 0), (2, 6, 7, 3), (0, 1, 5, 4), (4, 5, 7, 6), (0, 2, 3, 1)):
        m.face([ids[i] for i in quad], paint=paint, accent=accent)
    m.orient_from(f0, c)
    if q is not None:
        pv = Vector(pivot) if pivot is not None else c
        m.apply(mk, Matrix.Translation(pv) @ q.to_matrix().to_4x4() @ Matrix.Translation(-pv))
    return mk


def chamfer_box(m, mn, mx, paint=None, bevel=0.005, accent=None, q=None, pivot=None):
    x0, y0, z0 = mn
    x1, y1, z1 = mx
    cx, cz = (x0 + x1) * 0.5, (z0 + z1) * 0.5
    hx, hz = (x1 - x0) * 0.5, (z1 - z0) * 0.5
    hy = (y1 - y0) * 0.5
    b = min(bevel, hx * 0.35, hz * 0.35, hy * 0.35)
    if b < 1e-5:
        return box(m, mn, mx, paint=paint, accent=accent, q=q, pivot=pivot)

    def ring_pts(y_val, inset):
        ax, az = hx - inset, hz - inset
        c = min(max(b - inset * 0.35, b * 0.45), ax * 0.45, az * 0.45)
        return [
            (cx - ax + c, y_val, cz - az),
            (cx + ax - c, y_val, cz - az),
            (cx + ax,     y_val, cz - az + c),
            (cx + ax,     y_val, cz + az - c),
            (cx + ax - c, y_val, cz + az),
            (cx - ax + c, y_val, cz + az),
            (cx - ax,     y_val, cz + az - c),
            (cx - ax,     y_val, cz - az + c),
        ]

    mk = m.mark()
    levels = [(y0, b), (y0 + b, 0.0), (y1 - b, 0.0), (y1, b)]
    rings = [[m.vert(pt) for pt in ring_pts(yv, ins)] for yv, ins in levels]
    centres = [(cx, yv, cz) for yv, _ in levels]
    _bridge(m, rings, centres, paint=paint, accent=accent)
    m.face(list(rings[0]), paint=paint, accent=accent)
    m.orient_cap(len(m.f) - 1, (0, -1, 0))
    m.face(list(rings[-1]), paint=paint, accent=accent)
    m.orient_cap(len(m.f) - 1, (0, 1, 0))
    if q is not None:
        pv = Vector(pivot) if pivot is not None else Vector((cx, (y0 + y1) * 0.5, cz))
        m.apply(mk, Matrix.Translation(pv) @ q.to_matrix().to_4x4() @ Matrix.Translation(-pv))
    return mk


def tube(m, a, b, r, sides=16, paint=None, caps=(True, True), accent=None):
    av, bv = Vector(a), Vector(b)
    d = bv - av
    L = d.length
    if L < 1e-6:
        return
    lathe(m, [(r, 0.0), (r, L)], sides, paint=paint, at=a, axis=d / L, caps=caps, accent=accent)


def pipe_path(m, pts, r, sides=14, paint=None, accent=None):
    """Smooth continuous tubular handrail along a 3D polyline with curved corner elbows."""
    vs = [Vector(p) for p in pts]
    if len(vs) < 2:
        return
    # Expand polyline with rounded corner fillets
    sampled = [vs[0]]
    for i in range(1, len(vs) - 1):
        p0, p1, p2 = vs[i - 1], vs[i], vs[i + 1]
        d1 = (p0 - p1)
        d2 = (p2 - p1)
        l1, l2 = d1.length, d2.length
        rad = min(0.055, l1 * 0.35, l2 * 0.35)
        if rad > 0.005:
            a = p1 + d1.normalized() * rad
            b = p1 + d2.normalized() * rad
            for k in range(5):
                t = k / 4.0
                # Quadratic Bezier corner curve
                q = (1 - t) * (1 - t) * a + 2 * (1 - t) * t * p1 + t * t * b
                sampled.append(q)
        else:
            sampled.append(p1)
    sampled.append(vs[-1])

    # Parallel-transport Frenet rings along `sampled`
    t0 = (sampled[1] - sampled[0]).normalized()
    up = Vector((0, 1, 0)) if abs(t0.y) < 0.9 else Vector((1, 0, 0))
    n0 = up.cross(t0).normalized()
    b0 = t0.cross(n0).normalized()

    rings = []
    centres = []
    cur_t, cur_n, cur_b = t0, n0, b0
    for idx, pt in enumerate(sampled):
        if idx == 0:
            tang = (sampled[1] - sampled[0]).normalized()
        elif idx == len(sampled) - 1:
            tang = (sampled[-1] - sampled[-2]).normalized()
        else:
            tang = (sampled[idx + 1] - sampled[idx - 1]).normalized()
        rot = cur_t.rotation_difference(tang)
        cur_n = (rot @ cur_n).normalized()
        cur_b = tang.cross(cur_n).normalized()
        cur_t = tang
        ring = []
        for s in range(sides):
            ang = TAU * s / sides
            off = cur_n * (r * math.cos(ang)) + cur_b * (r * math.sin(ang))
            ring.append(m.vert(pt + off))
        rings.append(ring)
        centres.append(tuple(pt))
    _bridge(m, rings, centres, paint=paint, accent=accent)
    m.face(list(rings[0]), paint=paint, accent=accent)
    m.orient_cap(len(m.f) - 1, -(sampled[1] - sampled[0]).normalized())
    m.face(list(rings[-1]), paint=paint, accent=accent)
    m.orient_cap(len(m.f) - 1, (sampled[-1] - sampled[-2]).normalized())


def screw(m, pos, normal, r=0.005, h=0.0022, paint='chrome_machined'):
    lathe(m, [(r, 0.0), (r * 0.96, h * 0.72), (r * 0.62, h), (0.0, h)], 10, paint=paint, at=pos, axis=normal, caps=(False, False))


def atlas_quad(m, bl, br, tr, tl, atlas_key, uv_box, outward=None):
    """Add a single oriented quad mapped cleanly to `uv_box = (u0, v0, u1, v1)` (Blender V-up)."""
    u0, v0, u1, v1 = uv_box
    ids = [m.vert(bl), m.vert(br), m.vert(tr), m.vert(tl)]
    uvs = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
    m.face(ids, atlas=atlas_key, uvs=uvs)
    if outward is not None:
        m.orient_cap(len(m.f) - 1, outward)


def atlas_box_front(m, x0, y0, z0, x1, y1, z1, front_axis, atlas_key, uv_box, body_paint='anodized_dark', bevel=0.002):
    """3D thin plaque / backlit module with a beveled housing AND an explicit-UV front atlas face."""
    chamfer_box(m, (x0, y0, z0), (x1, y1, z1), body_paint, bevel=bevel)
    eps = 0.0005
    if front_axis == '+z':
        atlas_quad(m, (x0 + bevel * 0.5, y0 + bevel * 0.5, z1 + eps),
                   (x1 - bevel * 0.5, y0 + bevel * 0.5, z1 + eps),
                   (x1 - bevel * 0.5, y1 - bevel * 0.5, z1 + eps),
                   (x0 + bevel * 0.5, y1 - bevel * 0.5, z1 + eps),
                   atlas_key, uv_box, outward=(0, 0, 1))
    elif front_axis == '-z':
        # Facing -Z (looking from +X right to -X left when facing the plaque!)
        atlas_quad(m, (x1 - bevel * 0.5, y0 + bevel * 0.5, z0 - eps),
                   (x0 + bevel * 0.5, y0 + bevel * 0.5, z0 - eps),
                   (x0 + bevel * 0.5, y1 - bevel * 0.5, z0 - eps),
                   (x1 - bevel * 0.5, y1 - bevel * 0.5, z0 - eps),
                   atlas_key, uv_box, outward=(0, 0, -1))
    elif front_axis == '+x':
        # Facing +X (left wall of elevator cab looking in: right is -Z, left is +Z)
        atlas_quad(m, (x1 + eps, y0 + bevel * 0.5, z1 - bevel * 0.5),
                   (x1 + eps, y0 + bevel * 0.5, z0 + bevel * 0.5),
                   (x1 + eps, y1 - bevel * 0.5, z0 + bevel * 0.5),
                   (x1 + eps, y1 - bevel * 0.5, z1 - bevel * 0.5),
                   atlas_key, uv_box, outward=(1, 0, 0))


# ============================================================================ 1. HYPER-REALISTIC CLIPPER TVM HERO

def build_clipper_tvm(m):
    """Freestanding 1:1 SF BART / Clipper Ticket Vending Machine (0.86 W x 0.62 D x 1.88 H).
    Pivot: floor center (0, 0, 0); +Z faces user in front of the machine."""
    hw = TVM_W * 0.5  # 0.43 m
    hd = TVM_D * 0.5  # 0.31 m

    # 1) Recessed dark steel armored toe-kick plinth (0.00..0.085 m) with base anchor flange
    chamfer_box(m, (-hw + 0.024, 0.000, -hd + 0.022), (hw - 0.024, 0.085, hd - 0.028), 'epdm_rubber', bevel=0.006)
    chamfer_box(m, (-hw + 0.012, 0.000, -hd + 0.012), (hw - 0.012, 0.018, hd - 0.014), 'gunmetal_steel', bevel=0.004)
    for sx in (-hw + 0.08, hw - 0.08):
        screw(m, (sx, 0.044, hd - 0.026), (0, 0, 1), r=0.006, h=0.003)

    # 2) Main heavy-gauge navy powder-coated steel chassis (0.085..1.665 m)
    # Recessed back from front stainless fascia so front modules sit inside real sculpted cavities!
    chamfer_box(m, (-hw, 0.085, -hd), (hw, 1.665, hd - 0.055), 'tvm_navy_steel', bevel=0.010)
    # Lower navy front access service door panel (0.085..0.50 m) with flush seam & security lock
    chamfer_box(m, (-hw + 0.022, 0.095, hd - 0.055), (hw - 0.022, 0.510, hd - 0.004), 'tvm_navy_steel', bevel=0.006)
    # Recessed black door gasket line around lower access door
    box(m, (-hw + 0.020, 0.506, hd - 0.018), (hw - 0.020, 0.514, hd - 0.008), 'cavity_dark')
    # Heavy brushed stainless side framing rails running full cabinet height
    for sgn in (-1.0, 1.0):
        x0 = sgn * hw - (0.028 if sgn > 0 else 0.0)
        x1 = x0 + 0.028
        chamfer_box(m, (x0, 0.085, hd - 0.042), (x1, 1.665, hd + 0.004), 'stainless_brushed', bevel=0.004)
        # Rear corner stainless bumper strip
        chamfer_box(m, (x0, 0.085, -hd - 0.003), (x1, 1.665, -hd + 0.028), 'stainless_satin', bevel=0.004)
    # Full-height vertical stainless piano hinge on right side & chrome Medeco T-lock cylinder on lower right
    tube(m, (hw + 0.002, 0.12, hd - 0.044), (hw + 0.002, 1.62, hd - 0.044), 0.0065, sides=10, paint='chrome_machined')
    for hy in np.linspace(0.18, 1.56, 8):
        box(m, (hw - 0.004, hy - 0.016, hd - 0.050), (hw + 0.008, hy + 0.016, hd - 0.038), 'stainless_satin')
    # Medeco lock bezel + chrome cylinder on right side & front-right service latch
    lathe(m, [(0.018, 0.0), (0.018, 0.006), (0.014, 0.008), (0.012, 0.008), (0.012, 0.011), (0.0, 0.011)],
          16, 'chrome_machined', at=(hw, 0.86, -0.06), axis=(1, 0, 0), caps=(False, False))
    box(m, (hw + 0.010, 0.854, -0.062), (hw + 0.012, 0.866, -0.058), 'cavity_dark')
    lathe(m, [(0.015, 0.0), (0.015, 0.006), (0.011, 0.008), (0.0, 0.008)],
          14, 'chrome_machined', at=(hw - 0.064, 0.30, hd - 0.004), axis=(0, 0, 1), caps=(False, False))
    # Stamped side ventilation louver slots (left & right upper cabinet sides)
    for sgn in (-1.0, 1.0):
        lx = sgn * hw
        for li in range(8):
            ly = 1.24 + li * 0.036
            box(m, (lx - 0.005 if sgn > 0 else lx - 0.002, ly, -0.18),
                (lx + 0.002 if sgn > 0 else lx + 0.005, ly + 0.012, 0.06), 'cavity_dark')
            chamfer_box(m, (lx - 0.003 if sgn > 0 else lx - 0.007, ly + 0.011, -0.184),
                        (lx + 0.007 if sgn > 0 else lx + 0.003, ly + 0.022, 0.064), 'tvm_navy_steel', bevel=0.002)

    # 3) Overhanging Backlit Header Canopy (1.665..1.880 m, projecting +0.085 m forward!)
    chamfer_box(m, (-hw - 0.008, 1.665, -hd - 0.006), (hw + 0.008, 1.880, hd + 0.082), 'tvm_navy_steel', bevel=0.008)
    # Recessed brushed bezel framing the backlit header sign
    chamfer_box(m, (-hw + 0.006, 1.676, hd + 0.072), (hw - 0.006, 1.868, hd + 0.086), 'anodized_dark', bevel=0.004)
    # High-DPI backlit `TICKETS & CLIPPER` canopy sign (`tvm_graphics_emit`, u=0.02..0.98, v=0.64..0.98)
    atlas_quad(
        m,
        (-hw + 0.016, 1.686, hd + 0.087),
        (hw - 0.016,  1.686, hd + 0.087),
        (hw - 0.016,  1.858, hd + 0.087),
        (-hw + 0.016, 1.858, hd + 0.087),
        'tvm_graphics_emit', (0.02, 0.64, 0.98, 0.98), outward=(0, 0, 1),
    )
    # Glowing under-canopy white LED task-light strip illuminating the stainless face below!
    chamfer_box(m, (-hw + 0.04, 1.656, hd + 0.018), (hw - 0.04, 1.666, hd + 0.064), 'anodized_dark', bevel=0.002)
    box(m, (-hw + 0.055, 1.652, hd + 0.026), (hw - 0.055, 1.658, hd + 0.054), accent='led_task_white')

    # 4) Sculpted Brushed-Stainless Upper Fascia Surround (0.514..1.660 m) built around REAL hollow recesses!
    # Perimeter plates forming genuine deep cavities for:
    #   - Upper recessed angled touchscreen bay: x in [-0.36, +0.16], y in [1.14, 1.59]
    #   - Right upper payment/coin/card bay:     x in [+0.16, +0.39], y in [1.14, 1.59]
    #   - Middle NFC + Bill + Card + PIN deck:   x in [-0.39, +0.39], y in [0.76, 1.14]
    #   - Lower recessed card/receipt & coin hoppers: y in [0.52, 0.76]
    z_face = hd - 0.002  # +0.308 m front brushed stainless fascia plane
    # Top lintel above screen (1.585..1.660)
    chamfer_box(m, (-hw + 0.026, 1.585, hd - 0.055), (hw - 0.026, 1.660, z_face), 'stainless_brushed', bevel=0.004)
    # Left cheek beside screen (1.135..1.590)
    chamfer_box(m, (-hw + 0.026, 1.135, hd - 0.055), (-0.345, 1.590, z_face), 'stainless_brushed', bevel=0.004)
    # Right upper stainless plate beside screen (x in [0.155..hw-0.026], y in [1.135..1.590])
    chamfer_box(m, (0.155, 1.135, hd - 0.055), (hw - 0.026, 1.590, z_face), 'stainless_brushed', bevel=0.004)
    # Middle horizontal stainless deck (0.765..1.140)
    chamfer_box(m, (-hw + 0.026, 0.765, hd - 0.055), (hw - 0.026, 1.140, z_face), 'stainless_brushed', bevel=0.004)
    # Lower hopper surround strips framing TWO true hollow stainless recesses:
    #   Left hopper opening:  x in [-0.355, +0.025], y in [0.545, 0.700]
    #   Right hopper opening: x in [+0.145, +0.365], y in [0.545, 0.700]
    chamfer_box(m, (-hw + 0.026, 0.700, hd - 0.055), (hw - 0.026, 0.768, z_face), 'stainless_brushed', bevel=0.003)
    chamfer_box(m, (-hw + 0.026, 0.514, hd - 0.055), (hw - 0.026, 0.546, z_face), 'stainless_brushed', bevel=0.003)
    chamfer_box(m, (-hw + 0.026, 0.544, hd - 0.055), (-0.355, 0.702, z_face), 'stainless_brushed', bevel=0.003)
    chamfer_box(m, (0.025, 0.544, hd - 0.055), (0.145, 0.702, z_face), 'stainless_brushed', bevel=0.003)
    chamfer_box(m, (0.365, 0.544, hd - 0.055), (hw - 0.026, 0.702, z_face), 'stainless_brushed', bevel=0.003)

    # 5) Deeply Recessed Angled Anti-Vandal LCD Touchscreen Bay (x in [-0.345..+0.155], y in [1.140..1.585])
    # Splayed stainless bezel cheeks inside the bay
    chamfer_box(m, (-0.348, 1.136, hd - 0.055), (0.158, 1.588, hd - 0.044), 'anodized_dark', bevel=0.003)
    # Recessed black bezel frame around the 17" ergonomic 8-deg tilted LCD
    scr_tilt = Quaternion((1, 0, 0), math.radians(-8.0))
    scr_piv = (-0.095, 1.362, hd - 0.028)
    chamfer_box(m, (-0.326, 1.158, hd - 0.046), (0.136, 1.566, hd - 0.022), 'anodized_dark', bevel=0.005, q=scr_tilt, pivot=scr_piv)
    # Corner Torx security fasteners on the screen bezel
    for sx in (-0.312, 0.122):
        for sy in (1.174, 1.550):
            screw(m, (sx, sy, hd - 0.016), (0, 0.14, 0.99), r=0.0045, h=0.0022)
    # Full-frame high-DPI backlit Clipper LCD display (`tvm_screen` UV 0..1!) tilted cleanly inside bezel
    mk_scr = m.mark()
    atlas_quad(
        m,
        (-0.304, 1.178, hd - 0.020),
        (0.114,  1.178, hd - 0.020),
        (0.114,  1.546, hd - 0.020),
        (-0.304, 1.546, hd - 0.020),
        'tvm_screen', (0.0, 0.0, 1.0, 1.0), outward=(0, 0, 1),
    )
    # Glossy anti-vandal clear protective glass 3 mm in front of the LCD display
    box(m, (-0.308, 1.174, hd - 0.017), (0.118, 1.550, hd - 0.013), accent='clear_glass')
    m.apply(mk_scr, Matrix.Translation(Vector(scr_piv)) @ scr_tilt.to_matrix().to_4x4() @ Matrix.Translation(-Vector(scr_piv)))

    # 6) Upper-Right Coin Acceptor & EMV Credit/Debit Card Reader Module (x in [0.18..0.38], y in [1.16..1.56])
    # Stainless coin acceptor faceplate with 4 corner screws, machined coin slot & push-return button
    chamfer_box(m, (0.190, 1.355, z_face - 0.002), (0.365, 1.555, z_face + 0.010), 'stainless_satin', bevel=0.004)
    for sx in (0.204, 0.351):
        for sy in (1.369, 1.541):
            screw(m, (sx, sy, z_face + 0.010), (0, 0, 1), r=0.004, h=0.002)
    # Machined chrome coin-entry circular boss + vertical coin slot
    lathe(m, [(0.032, 0.0), (0.032, 0.009), (0.028, 0.012), (0.0, 0.012)], 20, 'chrome_machined',
          at=(0.278, 1.490, z_face + 0.009), axis=(0, 0, 1), caps=(False, False))
    box(m, (0.274, 1.470, z_face + 0.018), (0.282, 1.510, z_face + 0.023), 'cavity_dark')
    # Coin-return square metallic push button + lower reject lever
    chamfer_box(m, (0.246, 1.410, z_face + 0.008), (0.310, 1.448, z_face + 0.022), 'chrome_machined', bevel=0.003)
    chamfer_box(m, (0.264, 1.372, z_face + 0.008), (0.292, 1.398, z_face + 0.018), 'anodized_dark', bevel=0.003)

    # EMV Chip & Swipe Credit/Debit Card Reader Housing (x in [0.19..0.365], y in [1.16..1.33])
    chamfer_box(m, (0.190, 1.195, z_face - 0.002), (0.365, 1.335, z_face + 0.016), 'anodized_dark', bevel=0.005)
    # Sculpted card entry mouth bezel + green status LED strip + dark horizontal card slot
    chamfer_box(m, (0.214, 1.242, z_face + 0.014), (0.341, 1.298, z_face + 0.036), 'gunmetal_steel', bevel=0.006)
    box(m, (0.224, 1.264, z_face + 0.032), (0.331, 1.274, z_face + 0.039), 'cavity_dark')
    box(m, (0.228, 1.284, z_face + 0.034), (0.327, 1.290, z_face + 0.038), accent='led_green_bar')
    # Crisp `CREDIT / DEBIT` badge right beneath reader (`tvm_graphics_matte`, u=0.36..0.64, v=0.02..0.11)
    atlas_box_front(m, 0.194, 1.152, z_face - 0.001, 0.361, 1.190, z_face + 0.006, '+z',
                    'tvm_graphics_matte', (0.36, 0.02, 0.64, 0.11), bevel=0.002)

    # 7) Middle Interactive Payment Deck (y in [0.78..1.12]):
    #    7a) Angled Cobalt-Blue Clipper NFC Contactless Tap Pad (left: x in [-0.375..-0.145])
    nfc_tilt = Quaternion((1, 0, 0), math.radians(-12.0))
    nfc_piv = (-0.260, 0.960, z_face + 0.010)
    chamfer_box(m, (-0.372, 0.825, z_face - 0.004), (-0.148, 1.095, z_face + 0.022), 'anodized_dark', bevel=0.008, q=nfc_tilt, pivot=nfc_piv)
    chamfer_box(m, (-0.356, 0.840, z_face + 0.016), (-0.164, 1.062, z_face + 0.030), 'clipper_blue_rim', bevel=0.008, q=nfc_tilt, pivot=nfc_piv)
    mk_nfc = m.mark()
    atlas_quad(
        m,
        (-0.348, 0.848, z_face + 0.0315),
        (-0.172, 0.848, z_face + 0.0315),
        (-0.172, 1.054, z_face + 0.0315),
        (-0.348, 1.054, z_face + 0.0315),
        'tvm_graphics_emit', (0.02, 0.24, 0.46, 0.60), outward=(0, 0, 1),
    )
    # 4 top contactless status LEDs (1 bright green ready + 3 subtle standby cyan/dark)
    for li, lx in enumerate((-0.296, -0.272, -0.248, -0.224)):
        lathe(m, [(0.0055, 0.0), (0.0055, 0.003), (0.0, 0.004)], 10,
              accent='led_green_bar' if li == 0 else None, paint=None if li == 0 else 'anodized_dark',
              at=(lx, 1.076, z_face + 0.022), axis=(0, 0, 1), caps=(False, False))
    m.apply(mk_nfc, Matrix.Translation(Vector(nfc_piv)) @ nfc_tilt.to_matrix().to_4x4() @ Matrix.Translation(-Vector(nfc_piv)))

    #    7b) Deeply Recessed Bill Acceptor Throat (center: x in [-0.125..+0.115], y in [0.82..1.10])
    chamfer_box(m, (-0.124, 0.822, z_face - 0.002), (0.114, 1.102, z_face + 0.016), 'anodized_dark', bevel=0.005)
    # 3 glowing green downward directional LED arrows at top of bill bezel
    for ax in (-0.068, -0.005, 0.058):
        chamfer_box(m, (ax - 0.010, 1.064, z_face + 0.015), (ax + 0.010, 1.084, z_face + 0.021), accent='led_green_bar', bevel=0.002)
    # `$1 $5 $10 $20` denomination badge plate (`tvm_graphics_matte`, u=0.02..0.34, v=0.02..0.11)
    atlas_box_front(m, -0.106, 0.994, z_face + 0.014, 0.096, 1.046, z_face + 0.020, '+z',
                    'tvm_graphics_matte', (0.02, 0.02, 0.34, 0.11), bevel=0.002)
    # Protruding sculpted black rubberized bill-insertion funnel mouth + glowing inner green guide strip
    chamfer_box(m, (-0.098, 0.858, z_face + 0.014), (0.088, 0.968, z_face + 0.044), 'gunmetal_steel', bevel=0.007)
    box(m, (-0.076, 0.904, z_face + 0.022), (0.066, 0.922, z_face + 0.046), 'cavity_dark')
    box(m, (-0.066, 0.896, z_face + 0.042), (0.056, 0.902, z_face + 0.046), accent='led_green_bar')

    #    7c) Vandal-Resistant Stainless PCI PIN Keypad with Privacy Hood & 16 Raised 3D Keys! (right: x in [0.14..0.38])
    # Deep 3D stainless privacy shroud (top + left + right walls protecting keypad from side glance)
    chamfer_box(m, (0.142, 0.808, z_face - 0.002), (0.382, 1.116, z_face + 0.012), 'stainless_satin', bevel=0.004)
    chamfer_box(m, (0.142, 1.088, z_face + 0.008), (0.382, 1.116, z_face + 0.068), 'stainless_brushed', bevel=0.005)
    chamfer_box(m, (0.142, 0.808, z_face + 0.008), (0.160, 1.112, z_face + 0.064), 'stainless_brushed', bevel=0.004)
    chamfer_box(m, (0.364, 0.808, z_face + 0.008), (0.382, 1.112, z_face + 0.064), 'stainless_brushed', bevel=0.004)
    # Recessed backlit `ENTER PIN` monochrome LCD inside upper hood (`tvm_graphics_emit`, u=0.50..0.98, v=0.44..0.60)
    atlas_box_front(m, 0.172, 1.012, z_face + 0.010, 0.352, 1.074, z_face + 0.018, '+z',
                    'tvm_graphics_emit', (0.50, 0.44, 0.98, 0.60), bevel=0.002)
    # 16 individually raised 3D beveled metallic PCI keypad keys (4 cols x 4 rows), each UV-mapped to its exact legend!
    kp_x0, kp_x1 = 0.174, 0.350
    kp_y0, kp_y1 = 0.828, 0.994
    cell_w = (kp_x1 - kp_x0) / 4.0
    cell_h = (kp_y1 - kp_y0) / 4.0
    for row in range(4):  # row 0 = top (`1 2 3 X`), row 3 = bottom (`* 0 # OK`)
        for col in range(4):
            kx0 = kp_x0 + col * cell_w + 0.003
            kx1 = kp_x0 + (col + 1) * cell_w - 0.003
            ky1 = kp_y1 - row * cell_h - 0.003
            ky0 = kp_y1 - (row + 1) * cell_h + 0.003
            u0 = 0.50 + col * (0.48 / 4.0) + 0.005
            u1 = 0.50 + (col + 1) * (0.48 / 4.0) - 0.005
            v1 = 0.42 - row * (0.18 / 4.0) - 0.004
            v0 = 0.42 - (row + 1) * (0.18 / 4.0) + 0.004
            atlas_box_front(m, kx0, ky0, z_face + 0.010, kx1, ky1, z_face + 0.023, '+z',
                            'tvm_graphics_matte', (u0, v0, u1, v1), body_paint='chrome_machined', bevel=0.0025)

    # 8) Lower Deeply Recessed Stainless Dispenser Hoppers & ADA Audio Cluster (y in [0.52..0.76])
    #    8a) Wide `TAKE CLIPPER CARD & RECEIPT` recessed stainless hopper (x in [-0.355..+0.025], y in [0.545..0.700])
    atlas_box_front(m, -0.358, 0.710, z_face - 0.001, 0.028, 0.752, z_face + 0.006, '+z',
                    'tvm_graphics_matte', (0.02, 0.12, 0.52, 0.21), bevel=0.002)
    # Deep recessed stainless hopper walls, slanted rear chute, and bottom tray (z back to hd - 0.145!)
    z_back_h = hd - 0.145
    box(m, (-0.355, 0.545, z_back_h), (0.025, 0.558, z_face), 'stainless_satin')          # bottom stainless tray
    box(m, (-0.355, 0.690, z_back_h), (0.025, 0.702, z_face), 'anodized_dark')            # top recess soffit
    box(m, (-0.355, 0.545, z_back_h), (-0.343, 0.702, z_face), 'stainless_satin')        # left recess cheek
    box(m, (0.013,  0.545, z_back_h), (0.025,  0.702, z_face), 'stainless_satin')        # right recess cheek
    box(m, (-0.355, 0.545, z_back_h), (0.025,  0.702, z_back_h + 0.014), 'cavity_dark')  # deep rear chute back
    # Outer stainless trim frame lip around hopper mouth
    chamfer_box(m, (-0.362, 0.538, z_face - 0.004), (0.032, 0.548, z_face + 0.010), 'stainless_brushed', bevel=0.003)
    # Glowing emerald-green LED pickup bar mounted under the top soffit inside the hopper!
    box(m, (-0.300, 0.680, z_face - 0.042), (-0.030, 0.690, z_face - 0.026), accent='led_green_bar')
    # Angled smoked polycarbonate anti-reach security flap hanging from top stainless hinge bar
    tube(m, (-0.342, 0.678, z_face - 0.014), (0.012, 0.678, z_face - 0.014), 0.005, sides=8, paint='chrome_machined')
    flap_q = Quaternion((1, 0, 0), math.radians(14.0))
    box(m, (-0.336, 0.576, z_face - 0.018), (0.006, 0.674, z_face - 0.011), accent='smoked_glass',
        q=flap_q, pivot=(-0.165, 0.674, z_face - 0.014))

    #    8b) ADA Braille & 3.5 mm Tactile Audio Jack Plate (between hoppers: x in [0.038..0.134], y in [0.556..0.694])
    atlas_box_front(m, 0.038, 0.618, z_face - 0.001, 0.134, 0.690, z_face + 0.007, '+z',
                    'tvm_graphics_matte', (0.66, 0.02, 0.98, 0.11), body_paint='stainless_brushed', bevel=0.002)
    # Recessed machined chrome 3.5 mm headphone jack barrel + tactile nav volume buttons below plate
    lathe(m, [(0.010, 0.0), (0.010, 0.008), (0.006, 0.009), (0.006, 0.004)], 14, 'chrome_machined',
          at=(0.086, 0.586, z_face + 0.002), axis=(0, 0, 1), caps=(False, False))
    box(m, (0.082, 0.582, z_face + 0.006), (0.090, 0.590, z_face + 0.012), 'cavity_dark')
    for sx in (0.048, 0.124):
        for sy in (0.562, 0.684):
            screw(m, (sx, sy, z_face + 0.007), (0, 0, 1), r=0.0032, h=0.0016)

    #    8c) Deeply Recessed `CHANGE & COIN RETURN` Stainless Scoop Pocket (x in [0.145..0.365], y in [0.545..0.700])
    atlas_box_front(m, 0.142, 0.710, z_face - 0.001, 0.368, 0.752, z_face + 0.006, '+z',
                    'tvm_graphics_matte', (0.54, 0.12, 0.98, 0.21), bevel=0.002)
    z_back_c = hd - 0.120
    box(m, (0.145, 0.545, z_back_c), (0.365, 0.558, z_face + 0.018), 'stainless_brushed')  # bottom scoop tray
    box(m, (0.145, 0.690, z_back_c), (0.365, 0.702, z_face), 'anodized_dark')
    box(m, (0.145, 0.545, z_back_c), (0.157, 0.702, z_face), 'stainless_satin')
    box(m, (0.353, 0.545, z_back_c), (0.365, 0.702, z_face), 'stainless_satin')
    box(m, (0.145, 0.545, z_back_c), (0.365, 0.702, z_back_c + 0.014), 'cavity_dark')
    # Sculpted outward-projecting brushed stainless coin scoop lip
    chamfer_box(m, (0.145, 0.545, z_face + 0.006), (0.365, 0.588, z_face + 0.032), 'stainless_brushed', bevel=0.006)


# ============================================================================ 2. HYPER-REALISTIC ELEVATOR CAB HERO

def build_elevator_cab(m):
    """1:1 Transit Elevator Cab (`2.00 W x 1.60 D x 2.35 H`, exact `eo_landmarks::access` frame).
    Pivot: floor center (0, 0, 0); +X right, +Y up, +Z out of doors."""
    hw = CAR_W * 0.5         # 1.00 m
    hd = CAR_D * 0.5         # 0.80 m
    h = CAR_H                # 2.35 m
    dw = CAR_DOOR_W * 0.5    # 0.55 m
    dh = CAR_DOOR_H          # 2.13 m
    zf = hd - FRONT_IN       # +0.728 m interior front wall face
    sh = 0.022               # outer structural shell thickness

    # 1) Molded Studded Pirelli Rubber Floor (dedicated tiled `elevator_floor` 512px PBR map: 32x24 crisp coin studs!)
    chamfer_box(m, (-hw, -0.048, -hd), (hw, 0.000, zf), 'anodized_dark', bevel=0.002)
    atlas_quad(
        m,
        (-hw + 0.018, 0.0008, zf),
        (hw - 0.018,  0.0008, zf),
        (hw - 0.018,  0.0008, -hd + 0.018),
        (-hw + 0.018, 0.0008, -hd + 0.018),
        'elevator_floor', (0.0, 0.0, 4.0, 3.0), outward=(0, 1, 0),
    )
    # Heavy under-car steel platform sub-frame visible from below in the glass shaft
    chamfer_box(m, (-hw - sh, -0.105, -hd - sh), (hw + sh, -0.048, hd + 0.015), 'gunmetal_steel', bevel=0.008)
    # Grooved aluminum threshold sill plate across doorway with twin recessed dark sliding-door guide tracks!
    chamfer_box(m, (-dw - 0.06, -0.006, zf), (dw + 0.06, 0.001, hd + 0.004), 'cavity_dark', bevel=0.001)
    for z0, z1 in ((zf, zf + 0.016), (zf + 0.024, zf + 0.044), (zf + 0.052, hd + 0.002)):
        chamfer_box(m, (-dw - 0.055, 0.000, z0), (dw + 0.055, 0.0038, z1), 'aluminum_sill', bevel=0.001)
    for x0, x1 in ((-hw, -dw - 0.055), (dw + 0.055, hw)):
        chamfer_box(m, (x0, -0.004, zf), (x1, 0.002, hd), 'stainless_satin', bevel=0.001)

    # 2) Exterior Structural Dark-Gunmetal Car Shell & Multi-Panel Brushed Stainless Side Walls
    # Side outer shells (`x = +/- hw`) + Front return shells (`x in [-hw..-dw]` & `[+dw..+hw]`, header `dh..h`)
    for sgn in (-1.0, 1.0):
        x_in = sgn * hw
        x_out = sgn * (hw + sh)
        lo_x, hi_x = min(x_in, x_out), max(x_in, x_out)
        chamfer_box(m, (lo_x, -0.048, -hd - sh), (hi_x, h + 0.045, hd), 'gunmetal_steel', bevel=0.004)
        # Interior dark reveal shadow backing on side walls
        r_lo = min(x_in, x_in - sgn * 0.008)
        r_hi = max(x_in, x_in - sgn * 0.008)
        box(m, (r_lo, 0.00, -hd + 0.015), (r_hi, h, zf), 'cavity_dark')
        # 3 crisp beveled No. 4 brushed stainless wall panels per side wall with 9 mm vertical dark reveals!
        z_splits = [-hd + 0.024, -0.28, 0.24, zf - 0.008]
        for zi in range(len(z_splits) - 1):
            za = z_splits[zi] + (0.0045 if zi > 0 else 0.0)
            zb = z_splits[zi + 1] - (0.0045 if zi < len(z_splits) - 2 else 0.0)
            p_lo = min(x_in - sgn * 0.007, x_in - sgn * 0.020)
            p_hi = max(x_in - sgn * 0.007, x_in - sgn * 0.020)
            chamfer_box(m, (p_lo, 0.115, za), (p_hi, h - 0.012, zb), 'stainless_brushed', bevel=0.003)
        # Heavy brushed stainless kick-base along bottom of each side wall (0.00..0.110 m) with countersunk bolts
        k_lo = min(x_in - sgn * 0.006, x_in - sgn * 0.024)
        k_hi = max(x_in - sgn * 0.006, x_in - sgn * 0.024)
        chamfer_box(m, (k_lo, 0.000, -hd + 0.020), (k_hi, 0.110, zf - 0.004), 'stainless_satin', bevel=0.003)
        for kz in (-0.56, 0.00, 0.52):
            screw(m, (x_in - sgn * 0.024, 0.055, kz), (-sgn, 0, 0), r=0.0045, h=0.002)

    # 3) Panoramic Rear Observation Glass Window (`z = -hd`, looking straight out into Embarcadero's atrium!)
    # Lower brushed stainless wainscoting bulkhead (0.00..0.78 m) + top header transom (2.14..2.35 m) + side piers
    chamfer_box(m, (-hw, 0.000, -hd - sh), (hw, 0.780, -hd + 0.022), 'stainless_brushed', bevel=0.005)
    chamfer_box(m, (-hw + 0.018, 0.000, -hd + 0.018), (hw - 0.018, 0.110, -hd + 0.028), 'stainless_satin', bevel=0.003)
    chamfer_box(m, (-hw, 2.140, -hd - sh), (hw, h + 0.045, -hd + 0.022), 'stainless_brushed', bevel=0.005)
    for x0, x1 in ((-hw, -0.78), (0.78, hw)):
        chamfer_box(m, (x0, 0.780, -hd - sh), (x1, 2.140, -hd + 0.022), 'stainless_brushed', bevel=0.005)
    # Extruded seamless black EPDM rubber glazing gasket framing the panoramic rear observation window (`x in [-0.78..+0.78], y in [0.78..2.14]`)
    hollow_beveled_slab(m, -0.782, 0.778, 0.782, 2.142, -hd - 0.014, -hd + 0.018,
                        -0.754, 0.806, 0.754, 2.114, 'epdm_rubber', bevel=0.003)
    # Crystal-clear tempered laminated observation glass pane (`clear_glass` -> F_GLASS | F_BLEND!)
    box(m, (-0.756, 0.804, -hd - 0.006), (0.756, 2.116, -hd + 0.006), accent='clear_glass')

    # 4) Front Return Walls & Doorway Header Framing the Sliding Car Doors (`z = zf .. hd`)
    # Left front return (`x in [-hw .. -dw]`) + Right front COP return (`x in [+dw .. +hw]`)
    chamfer_box(m, (-hw + 0.018, 0.000, zf - 0.012), (-dw, h, zf + 0.006), 'stainless_brushed', bevel=0.004)
    chamfer_box(m, (dw, 0.000, zf - 0.012), (hw - 0.018, h, zf + 0.006), 'stainless_brushed', bevel=0.004)
    # Doorway top header fascia (`x in [-dw .. +dw], y in [dh .. h]`)
    chamfer_box(m, (-dw - 0.008, dh, zf - 0.014), (dw + 0.008, h, hd), 'stainless_brushed', bevel=0.004)
    # Dark beveled return door jamb trim strips framing the sliding door opening
    for sgn in (-1.0, 1.0):
        jx = sgn * dw
        chamfer_box(m, (jx - 0.010, 0.000, zf - 0.015), (jx + 0.010, dh, hd), 'anodized_dark', bevel=0.002)

    # 5) Continuous Curved 90-deg Tubular Brushed-Stainless Handrails on Machined Standoffs (EN 81-70: y = 0.90 m!)
    r_rail = 0.019  # 38 mm diameter tube
    rail_x = hw - 0.020 - 0.058  # 58 mm centerline off side panel -> 39 mm clear grip gap!
    rail_z_back = -hd + 0.022 + 0.058
    rail_z_front = zf - 0.14
    pipe_path(
        m,
        [
            (-rail_x, HANDRAIL_Y, rail_z_front),
            (-rail_x, HANDRAIL_Y, rail_z_back),
            (rail_x,  HANDRAIL_Y, rail_z_back),
            (rail_x,  HANDRAIL_Y, rail_z_front),
        ],
        r_rail, sides=16, paint='chrome_machined',
    )
    # Machined stainless wall standoffs + circular wall escutcheon flanges & end return elbows
    for sgn in (-1.0, 1.0):
        # Front curved return into side wall
        tube(m, (sgn * rail_x, HANDRAIL_Y, rail_z_front), (sgn * (hw - 0.018), HANDRAIL_Y, rail_z_front), r_rail * 0.92, sides=12, paint='chrome_machined')
        lathe(m, [(0.032, 0.0), (0.032, 0.006), (0.024, 0.009), (0.018, 0.009)], 16, 'stainless_brushed',
              at=(sgn * (hw - 0.020), HANDRAIL_Y, rail_z_front), axis=(-sgn, 0, 0), caps=(False, False))
        # Mid & rear side wall brackets
        for bz in (-0.42, 0.14):
            tube(m, (sgn * (hw - 0.020), HANDRAIL_Y - 0.024, bz), (sgn * rail_x, HANDRAIL_Y - 0.024, bz), 0.010, sides=10, paint='chrome_machined')
            tube(m, (sgn * rail_x, HANDRAIL_Y - 0.024, bz), (sgn * rail_x, HANDRAIL_Y - 0.008, bz), 0.010, sides=10, paint='chrome_machined')
            lathe(m, [(0.028, 0.0), (0.028, 0.006), (0.014, 0.009)], 14, 'stainless_brushed',
                  at=(sgn * (hw - 0.020), HANDRAIL_Y - 0.024, bz), axis=(-sgn, 0, 0), caps=(False, False))
    # Twin rear glass-mullion standoff posts anchoring the rear handrail onto the lower bulkhead
    for bx in (-0.52, 0.52):
        tube(m, (bx, 0.775, rail_z_back), (bx, HANDRAIL_Y - 0.010, rail_z_back), 0.011, sides=10, paint='chrome_machined')
        lathe(m, [(0.028, 0.0), (0.028, 0.007), (0.014, 0.011)], 14, 'stainless_brushed',
              at=(bx, 0.775, rail_z_back), axis=(0, 1, 0), caps=(False, False))

    # 6) Sculpted 3D Car Operating Panel (COP) on Right Front Return (`x in [-0.955 .. -0.585]`, world `+r` when facing `+Z`!)
    cop_z = zf - 0.012
    # Beveled brushed stainless swing-front COP faceplate (y in [0.76..1.86 m]) with 6 security Torx bolts
    chamfer_box(m, (-0.955, 0.760, cop_z - 0.010), (-0.585, 1.860, cop_z + 0.002), 'stainless_brushed', bevel=0.004)
    for sx in (-0.938, -0.602):
        for sy in (0.782, 1.310, 1.838):
            screw(m, (sx, sy, cop_z - 0.010), (0, 0, -1), r=0.0045, h=0.0022)
    # Recessed smoked-glass COP digital amber floor readout (`M ↑`, u=0.02..0.48, v=0.52..0.98 of `elevator_emit`)
    atlas_box_front(m, -0.890, 1.660, cop_z - 0.016, -0.650, 1.810, cop_z - 0.008, '-z',
                    'elevator_emit', (0.02, 0.52, 0.48, 0.98), body_paint='anodized_dark', bevel=0.003)
    # Perforated circular intercom speaker grille (`elevator_ui`, u=0.62..0.98, v=0.04..0.36)
    atlas_box_front(m, -0.830, 1.500, cop_z - 0.013, -0.710, 1.620, cop_z - 0.009, '-z',
                    'elevator_ui', (0.62, 0.04, 0.98, 0.36), body_paint='stainless_satin', bevel=0.002)
    # 8 Sculpted 3D Raised Stainless Pushbuttons with Glowing LED Halo Rings + ADA Braille Plaques!
    # Viewer faces `+Z` (panel faces `-Z`): viewer's left is larger X (-0.66), viewer's right is smaller X (-0.91)!
    cop_rows = [
        # (y_center, left_uv(viewer-left = larger X), right_uv(viewer-right = smaller X), left_emerg, right_emerg)
        (1.365, (0.52, 0.85, 0.74, 0.98), (0.76, 0.85, 0.98, 0.98), False, False),  # ★C | M
        (1.225, (0.52, 0.71, 0.74, 0.84), (0.76, 0.71, 0.98, 0.84), False, False),  # B  | OPEN
        (1.085, (0.52, 0.57, 0.74, 0.70), (0.76, 0.57, 0.98, 0.70), True,  False),  # ALARM | CLOSE
        (0.920, (0.52, 0.42, 0.74, 0.55), (0.76, 0.42, 0.98, 0.55), False, True),   # FIRE II (key) | PHONE
    ]
    for ri, (by, uv_l, uv_r, em_l, em_r) in enumerate(cop_rows):
        for col_i, (bx_plq, bx_btn, uv_b, is_emerg, is_key) in enumerate((
            (-0.662, -0.746, uv_l, em_l, ri == 3),
            (-0.824, -0.908, uv_r, em_r, False),
        )):
            # Matte dark anodized ADA Braille plaque (`0.068 x 0.060 m`)
            atlas_box_front(m, bx_plq - 0.034, by - 0.030, cop_z - 0.015, bx_plq + 0.034, by + 0.030, cop_z - 0.009, '-z',
                            'elevator_ui', uv_b, body_paint='anodized_dark', bevel=0.002)
            if is_key:
                # Chrome Firefighter Phase II barrel key-switch cylinder + keyhole slot
                lathe(m, [(0.018, 0.0), (0.018, 0.008), (0.014, 0.011), (0.012, 0.011), (0.012, 0.014), (0.0, 0.014)],
                      18, 'chrome_machined', at=(bx_btn, by, cop_z - 0.010), axis=(0, 0, -1), caps=(False, False))
                box(m, (bx_btn - 0.002, by - 0.007, cop_z - 0.025), (bx_btn + 0.002, by + 0.007, cop_z - 0.022), 'cavity_dark')
            else:
                # 3D machined stainless outer collar + glowing LED halo ring + raised brushed pushbutton cap!
                lathe(m, [(0.021, 0.0), (0.021, 0.005), (0.019, 0.007), (0.017, 0.007)],
                      20, 'chrome_machined', at=(bx_btn, by, cop_z - 0.010), axis=(0, 0, -1), caps=(False, False))
                lathe(m, [(0.0185, 0.0), (0.0185, 0.0085), (0.0155, 0.0095), (0.0155, 0.005)],
                      20, accent='led_button_emerg' if is_emerg else 'led_button_halo',
                      at=(bx_btn, by, cop_z - 0.010), axis=(0, 0, -1), caps=(False, False))
                lathe(m, [(0.0148, 0.0), (0.0148, 0.0115), (0.0128, 0.0132), (0.0, 0.0132)],
                      20, 'stainless_brushed', at=(bx_btn, by, cop_z - 0.010), axis=(0, 0, -1), caps=(False, False))

    # Over-doorway interior digital floor position indicator (`M ↑`) centered at y = 2.24 m
    atlas_box_front(m, -0.145, dh + 0.045, zf - 0.024, 0.145, dh + 0.165, zf - 0.012, '-z',
                    'elevator_emit', (0.02, 0.52, 0.48, 0.98), body_paint='stainless_brushed', bevel=0.004)

    # 7) Framed California State Elevator Inspection Permit on Left Wall (`x = -hw + 0.020`, facing +X!)
    chamfer_box(m, (-hw + 0.018, 1.320, -0.135), (-hw + 0.032, 1.660, 0.135), 'stainless_brushed', bevel=0.004)
    atlas_quad(
        m,
        (-hw + 0.033, 1.338, 0.118),
        (-hw + 0.033, 1.338, -0.118),
        (-hw + 0.033, 1.642, -0.118),
        (-hw + 0.033, 1.642, 0.118),
        'elevator_ui', (0.02, 0.42, 0.48, 0.98), outward=(1, 0, 0),
    )
    for pz in (-0.124, 0.124):
        for py in (1.332, 1.648):
            screw(m, (-hw + 0.032, py, pz), (1, 0, 0), r=0.0038, h=0.0018)

    # 8) Coffered Brushed-Stainless Suspended Ceiling Grid + 4 Baffled LED Downlights + Vent + CCTV Dome
    box(m, (-hw - sh, h, -hd - sh), (hw + sh, h + 0.055, hd), 'gunmetal_steel')
    box(m, (-hw + 0.018, h - 0.004, -hd + 0.018), (hw - 0.018, h + 0.002, zf), 'ceiling_coat')
    # Dropped brushed-stainless coffered perimeter & central cross T-bars (real 22 mm shadow reveal depth!)
    for (lo, hi) in (
        ((-hw + 0.020, h - 0.026, -hd + 0.020), (hw - 0.020, h - 0.004, -hd + 0.095)),
        ((-hw + 0.020, h - 0.026, zf - 0.075),  (hw - 0.020, h - 0.004, zf)),
        ((-hw + 0.020, h - 0.026, -hd + 0.095), (-hw + 0.095, h - 0.004, zf - 0.075)),
        ((hw - 0.095,  h - 0.026, -hd + 0.095), (hw - 0.020, h - 0.004, zf - 0.075)),
        ((-0.034,      h - 0.024, -hd + 0.095), (0.034,      h - 0.004, zf - 0.075)),
        ((-hw + 0.095, h - 0.024, -0.074),      (hw - 0.095, h - 0.004, -0.006)),
    ):
        chamfer_box(m, lo, hi, 'stainless_brushed', bevel=0.003)
    # 4 Deeply Recessed Circular Baffled LED Downlights matching `eo_landmarks::lift_car::LAMPS`!
    for lx, lz in ((-0.50, -0.38), (0.50, -0.38), (-0.50, 0.30), (0.50, 0.30)):
        # Brushed outer flange ring + matte-black recessed anti-glare baffle cone + frosted LED lens
        lathe(m, [(0.082, 0.0), (0.082, 0.006), (0.076, 0.009), (0.062, 0.009), (0.062, 0.002)],
              24, 'stainless_brushed', at=(lx, h - 0.004, lz), axis=(0, -1, 0), caps=(False, False))
        lathe(m, [(0.062, 0.002), (0.056, 0.009)], 20, 'anodized_dark',
              at=(lx, h - 0.004, lz), axis=(0, -1, 0), caps=(False, False))
        lathe(m, [(0.058, 0.003), (0.058, 0.006), (0.0, 0.006)], 20, accent='led_warm_downlight',
              at=(lx, h - 0.004, lz), axis=(0, -1, 0), caps=(False, False))
    # Slatted stainless HVAC exhaust vent grille over rear ceiling
    box(m, (-0.20, h - 0.008, -hd + 0.14), (0.20, h - 0.003, -hd + 0.24), 'cavity_dark')
    for vi in range(6):
        vz = -hd + 0.15 + vi * 0.016
        box(m, (-0.195, h - 0.012, vz), (0.195, h - 0.006, vz + 0.005), 'stainless_satin')
    # Corner recessed smoked-glass security CCTV dome (back-left ceiling corner)
    cam_pos = (-hw + 0.17, h - 0.004, -hd + 0.17)
    lathe(m, [(0.066, 0.0), (0.066, 0.010), (0.056, 0.014)], 20, 'stainless_brushed', at=cam_pos, axis=(0, -1, 0), caps=(False, False))
    dome_prof = [(0.048 * math.sin(a), 0.012 + 0.048 * (1.0 - math.cos(a))) for a in np.linspace(PI * 0.5, 0.0, 8)]
    lathe(m, dome_prof, 18, accent='smoked_dome', at=cam_pos, axis=(0, -1, 0), caps=(False, False))

    # 9) Exterior Structural Steel Car Sling, Crosshead Beam, 3-Wheel Roller Guide Shoes & Hoist-Rope Hitch!
    # Visible from Embarcadero's Muni Atrium & Concourse through the glass elevator shaft!
    # Heavy C-channel crosshead beam spanning above cab roof (`y = h + 0.06..0.24 m`)
    chamfer_box(m, (-hw - 0.08, h + 0.055, -0.14), (hw + 0.08, h + 0.220, 0.14), 'gunmetal_steel', bevel=0.008)
    chamfer_box(m, (-hw - 0.04, h + 0.055, -0.09), (hw + 0.04, h + 0.235, 0.09), 'cast_iron', bevel=0.005)
    # Central wire-rope hitch plate + 4 spring-loaded shackle rods & braided steel hoist ropes rising 0.65 m
    chamfer_box(m, (-0.22, h + 0.220, -0.08), (0.22, h + 0.260, 0.08), 'stainless_satin', bevel=0.004)
    for rx in (-0.12, -0.04, 0.04, 0.12):
        tube(m, (rx, h + 0.255, 0.0), (rx, h + 0.42, 0.0), 0.014, sides=10, paint='chrome_machined')
        tube(m, (rx, h + 0.42, 0.0), (rx, h + 0.85, 0.0), 0.008, sides=8, paint='wire_rope')
    # Vertical steel car-sling side stiles running down left & right outside walls + dual 3-wheel roller guide shoes!
    for sgn in (-1.0, 1.0):
        sx = sgn * (hw + 0.055)
        chamfer_box(m, (sx - 0.032, -0.08, -0.075), (sx + 0.032, h + 0.16, 0.075), 'gunmetal_steel', bevel=0.005)
        # Upper & lower roller guide shoe assemblies riding the shaft T-rails
        for ry in (-0.02, h + 0.14):
            chamfer_box(m, (sx - 0.045, ry - 0.055, -0.085), (sx + 0.045, ry + 0.055, 0.085), 'cast_iron', bevel=0.004)
            # 3 polyurethane guide wheels gripping the rail web & sides
            for wx, wz, axis_w in ((sx + sgn * 0.055, 0.0, (0, 0, 1)), (sx + sgn * 0.025, -0.068, (1, 0, 0)), (sx + sgn * 0.025, 0.068, (1, 0, 0))):
                lathe(m, [(0.044, -0.014), (0.044, 0.014)], 14, 'roller_urethane', at=(wx, ry, wz), axis=axis_w)
                lathe(m, [(0.016, -0.018), (0.016, 0.018)], 10, 'chrome_machined', at=(wx, ry, wz), axis=axis_w)
    # Top-of-cab yellow/gunmetal safety toe-guard railing & inspection work light box
    for corner in ((-hw + 0.08, -hd + 0.08), (hw - 0.08, -hd + 0.08), (hw - 0.08, hd - 0.14), (-hw + 0.08, hd - 0.14)):
        tube(m, (corner[0], h + 0.055, corner[1]), (corner[0], h + 0.42, corner[1]), 0.012, sides=8, paint='gunmetal_steel')
    pipe_path(m, [(-hw + 0.08, h + 0.42, hd - 0.14), (-hw + 0.08, h + 0.42, -hd + 0.08), (hw - 0.08, h + 0.42, -hd + 0.08), (hw - 0.08, h + 0.42, hd - 0.14)],
              0.012, sides=8, paint='safety_yellow')


# ============================================================================ 3. HYPER-REALISTIC PARTING ELEVATOR DOOR LEAVES

def hollow_beveled_slab(m, x0, y0, x1, y1, z0, z1, hx0, hy0, hx1, hy1, paint, bevel=0.002):
    """Single seamless full-height beveled slab (`[x0..x1] x [y0..y1] x [z0..z1]`) with a TRUE
    cut-through rectangular window opening (`[hx0..hx1] x [hy0..hy1]`) and ZERO internal horizontal
    seams across the front or back faces (packs into ONE unbroken UV island per face!)."""
    b = min(bevel, (x1 - x0) * 0.1, (y1 - y0) * 0.1, (z1 - z0) * 0.35)
    # 4 outer corners in XY (CCW looking from +Z): BL, BR, TR, TL
    outer_xy = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    inset_xy = [(x0 + b, y0 + b), (x1 - b, y0 + b), (x1 - b, y1 - b), (x0 + b, y1 - b)]
    hole_xy  = [(hx0, hy0), (hx1, hy0), (hx1, hy1), (hx0, hy1)]

    # Vertex rings along Z: front flat (`z1`), front bevel edge (`z1 - b`), back bevel edge (`z0 + b`), back flat (`z0`)
    f_in  = [m.vert((x, y, z1))     for (x, y) in inset_xy]
    f_out = [m.vert((x, y, z1 - b)) for (x, y) in outer_xy]
    b_out = [m.vert((x, y, z0 + b)) for (x, y) in outer_xy]
    b_in  = [m.vert((x, y, z0))     for (x, y) in inset_xy]
    f_hl  = [m.vert((x, y, z1))     for (x, y) in hole_xy]
    b_hl  = [m.vert((x, y, z0))     for (x, y) in hole_xy]

    # Front (+Z) & Back (-Z) seamless coplanar 4-quad mitered faces (shared inner & outer vertices -> 0 seams!)
    for i in range(4):
        j = (i + 1) % 4
        m.face([f_in[i], f_in[j], f_hl[j], f_hl[i]], paint=paint)
        m.orient_cap(len(m.f) - 1, (0, 0, 1))
        m.face([b_in[j], b_in[i], b_hl[i], b_hl[j]], paint=paint)
        m.orient_cap(len(m.f) - 1, (0, 0, -1))

    # Outer perimeter edge normals: bottom (0,-1,0), right (1,0,0), top (0,1,0), left (-1,0,0)
    edge_n = [(0, -1, 0), (1, 0, 0), (0, 1, 0), (-1, 0, 0)]
    for i in range(4):
        j = (i + 1) % 4
        en = edge_n[i]
        # Front 45-deg bevel
        m.face([f_out[i], f_out[j], f_in[j], f_in[i]], paint=paint)
        m.orient_cap(len(m.f) - 1, (en[0], en[1], 1.0))
        # Flat outer thickness band
        m.face([b_out[i], b_out[j], f_out[j], f_out[i]], paint=paint)
        m.orient_cap(len(m.f) - 1, en)
        # Back 45-deg bevel
        m.face([b_in[i], b_in[j], b_out[j], b_out[i]], paint=paint)
        m.orient_cap(len(m.f) - 1, (en[0], en[1], -1.0))
        # Inner hollow cutout reveal wall (normal points INWARD into the hole = -en!)
        m.face([f_hl[i], f_hl[j], b_hl[j], b_hl[i]], paint=paint)
        m.orient_cap(len(m.f) - 1, (-en[0], -en[1], 0.0))


def build_elevator_door_leaf(m, side_sign: float):
    """1:1 Brushed-Stainless Center-Parting Elevator Door Leaf (`0.55 W x 0.035 D x 2.13 H`).
    Matches real Embarcadero Station doors (`elevator_mezz.jpg`): seamless full-height brushed
    No. 4 stainless steel leaf (zero horizontal panel seams!) with a tall, crisp centered dark
    smoked vision glass window framed in a sleek extruded black EPDM rubber gasket.
    `side_sign = -1.0` for LEFT leaf (meeting edge at +X), `+1.0` for RIGHT leaf (meeting edge at -X).
    Pivot: centered on door leaf in X and Z, bottom at Y = 0.000 m."""
    w = CAR_DOOR_W * 0.5  # 0.55 m
    hw = w * 0.5          # 0.275 m
    ht = 0.0175           # 35 mm slab thickness
    dh = CAR_DOOR_H       # 2.13 m
    gap = 0.0025          # 2.5 mm half parting gap at center meeting edge

    x_lo = -hw + (gap if side_sign > 0 else 0.0)
    x_hi = hw - (gap if side_sign < 0 else 0.0)

    # Tall, crisp centered vision window matching real Embarcadero doors (`0.190 W x 1.260 H`,
    # shifted 12 mm toward center parting line so twin windows sit symmetrically balanced!)
    vcx = -side_sign * 0.012
    vx0, vx1 = vcx - 0.095, vcx + 0.095
    vy0, vy1 = 0.460, 1.720

    # 1) Single seamless full-height No. 4 brushed-stainless door skin with TRUE hollow cutout
    #    (ZERO horizontal seams fighting specular reflections; packs into 1 clean UV island per face!)
    hollow_beveled_slab(m, x_lo, 0.003, x_hi, dh, -ht, ht, vx0, vy0, vx1, vy1, 'stainless_brushed', bevel=0.002)

    # 2) Sleek seamless mitered black EPDM rubber glazing gasket wrapping the window opening on both faces
    gw = 0.011
    gp = 0.0028  # subtle 2.8 mm proud rubber trim lip matching `elevator_mezz.jpg`
    hollow_beveled_slab(m, vx0 - 0.002, vy0 - 0.002, vx1 + 0.002, vy1 + 0.002,
                        -ht - gp, ht + gp, vx0 + gw, vy0 + gw, vx1 - gw, vy1 - gw,
                        'epdm_rubber', bevel=0.0018)

    # 3) Real transparent dark smoked laminated safety glass pane seated cleanly inside the cutout
    box(m, (vx0 + gw - 0.001, vy0 + gw - 0.001, -0.0045), (vx1 - gw + 0.001, vy1 - gw + 0.001, 0.0045), accent='smoked_glass')

    # 4) Full-height black extruded rubber infrared safety light-curtain astragal on the leading meeting edge
    lead_x = x_hi if side_sign < 0 else x_lo
    a_lo = lead_x - (0.012 if side_sign < 0 else 0.001)
    a_hi = lead_x + (0.001 if side_sign < 0 else 0.012)
    chamfer_box(m, (a_lo, 0.005, -ht - 0.0012), (a_hi, dh - 0.005, ht + 0.0012), 'epdm_rubber', bevel=0.002)

    # 5) Bottom stainless nylon-gib sill guide tabs + top gunmetal door hanger bar & twin guide rollers
    for gx in (-0.16, 0.16):
        box(m, (gx - 0.022, 0.000, -0.006), (gx + 0.022, 0.005, 0.006), 'anodized_dark')
    chamfer_box(m, (x_lo + 0.01, dh, -0.014), (x_hi - 0.01, dh + 0.048, 0.014), 'gunmetal_steel', bevel=0.003)
    for rx in (-0.17, 0.17):
        lathe(m, [(0.024, -0.010), (0.024, 0.010)], 14, 'roller_urethane', at=(rx, dh + 0.036, 0.0), axis=(0, 0, 1))
        lathe(m, [(0.009, -0.014), (0.009, 0.014)], 10, 'chrome_machined', at=(rx, dh + 0.036, 0.0), axis=(0, 0, 1))


# ============================================================================ 4. HYPER-REALISTIC ELEVATOR LANDING PORTAL HERO

def build_elevator_landing_portal(m):
    """1:1 Mitered Brushed-Stainless Elevator Landing Doorway Portal (`1.10 x 2.13 m` clear opening).
    Pivot: floor center of doorway on shaft ring plane (`z = 0`), `+Z` outward into lobby.
    Strictly clears sliding landing doors at `z in [+0.0725 .. +0.1075 m]` while seamlessly seating
    a beveled extruded grooved aluminum floor sill flush into the marble lobby floor!"""
    dw = CAR_DOOR_W * 0.5  # 0.55 m
    dh = CAR_DOOR_H        # 2.13 m
    # Landing doors slide in z in [0.0725 .. 0.1075]; portal sits cleanly behind (0.015..0.068) AND wraps
    # outer reveal collar cleanly OUTSIDE the opening (|x| >= 0.565) with recessed side door-pocket clearance!
    # 1) Flush-seated beveled extruded grooved aluminum landing floor sill (`z in [-0.01 .. +0.185]`)
    #    Eliminates every floor gap between the elevator shaft and the concourse/platform marble floor!
    chamfer_box(m, (-dw - 0.14, 0.000, -0.010), (dw + 0.14, 0.0022, 0.178), 'cavity_dark', bevel=0.001)
    for z0, z1 in (
        (-0.008, 0.016),
        (0.020,  0.044),
        (0.048,  0.072),
        # Dark recessed landing-door guide track channel at z in [0.074 .. 0.106]!
        (0.108,  0.132),
        (0.136,  0.158),
        (0.162,  0.184),
    ):
        chamfer_box(m, (-dw - 0.135, 0.001, z0), (dw + 0.135, 0.0052, z1), 'aluminum_sill', bevel=0.0012)
    # Tapered brushed-stainless front transition apron lip melting into the marble tiles at +0.184..+0.215 m
    chamfer_box(m, (-dw - 0.145, 0.000, 0.182), (dw + 0.145, 0.0030, 0.215), 'stainless_brushed', bevel=0.0015)

    # 2) Deep Mitered Brushed-Stainless Portal Jambs & Splayed Header Surround (clear of door pocket!)
    # Behind-door brushed stainless inner return jambs (`z in [0.005 .. 0.066]`)
    for sgn in (-1.0, 1.0):
        jx0 = sgn * dw if sgn > 0 else -dw - 0.135
        jx1 = dw + 0.135 if sgn > 0 else sgn * dw
        chamfer_box(m, (jx0, 0.004, 0.006), (jx1, dh + 0.145, 0.066), 'stainless_brushed', bevel=0.006)
        # Outer architectural stainless surround casing standing proud in front of the retracted door pocket!
        # Landing doors retract horizontally to |x| <= 1.10 m and compact 2.50 m shaft corner pilasters
        # sit at |x| >= 1.188 m (plinth boots at |x| >= 1.182 m): outer pilasters at |x| in [1.110 .. 1.170 m]
        # clear BOTH the wide-open doors and the shaft corner pilasters cleanly!
        px0 = sgn * 1.110 if sgn > 0 else -1.170
        px1 = 1.170 if sgn > 0 else sgn * 1.110
        chamfer_box(m, (px0, 0.000, 0.032), (px1, dh + 0.185, 0.132), 'stainless_brushed', bevel=0.008)
        # Heavy dark-anodized plinth boot seating outer casing cleanly into the marble floor
        chamfer_box(m, (px0 - 0.003, 0.000, 0.028), (px1 + 0.003, 0.125, 0.138), 'anodized_dark', bevel=0.005)
        # Single sleek ADA tactile Braille floor designation plaque on LEFT inner jamb only
        # (matches `elevator_mezz.jpg` & avoids duplicate call-button clutter on the right jamb!).
        if sgn < 0:
            ax0 = -(dw + 0.106)
            ax1 = -(dw + 0.026)
            atlas_box_front(m, ax0, 1.455, 0.064, ax1, 1.585, 0.070, '+z',
                            'elevator_ui', (0.21, 0.04, 0.38, 0.36), body_paint='stainless_brushed', bevel=0.002)

    # 3) Overhead Continuous Brushed-Stainless Door-Track Fascia Canopy & Header Transom (`y = dh + 0.006 .. dh + 0.195`)
    # Cleanly conceals the top sliding-door track & rollers from lobby view while clearing 2.50 m shaft corner pilasters!
    chamfer_box(m, (-1.172, dh + 0.006, 0.032), (1.172, dh + 0.195, 0.136), 'stainless_brushed', bevel=0.008)
    # Recessed dark shadow channel along bottom of header canopy where sliding door hangers travel
    box(m, (-1.106, dh + 0.002, 0.068), (1.106, dh + 0.012, 0.112), 'cavity_dark')

    # 4) Centered Recessed Smoked-Glass Digital Floor Indicator & Hall Lantern (`M ↓`) above doorway!
    chamfer_box(m, (-0.175, dh + 0.028, 0.132), (0.175, dh + 0.176, 0.156), 'stainless_satin', bevel=0.005)
    atlas_box_front(m, -0.150, dh + 0.042, 0.152, 0.150, dh + 0.162, 0.160, '+z',
                    'elevator_emit', (0.02, 0.02, 0.48, 0.48), body_paint='anodized_dark', bevel=0.002)
    # Twin left/right illuminated acrylic hall-lantern directional arrival jewels flanking the digital display
    for sx, acc in ((-0.265, 'led_button_halo'), (0.265, 'led_cyan_glow')):
        chamfer_box(m, (sx - 0.042, dh + 0.054, 0.132), (sx + 0.042, dh + 0.150, 0.152), 'anodized_dark', bevel=0.004)
        chamfer_box(m, (sx - 0.028, dh + 0.068, 0.148), (sx + 0.028, dh + 0.136, 0.160), accent=acc, bevel=0.004)


# ============================================================================ 5. HYPER-REALISTIC ELEVATOR SHAFT MECHANICALS HERO

def build_elevator_shaft_mechanics(m):
    """1:1 Modular Hoistway Shaft Mechanicals & Glass Spider-Clamp Bay (5.20 m tall bay).
    Pivot: shaft center at floor level (`y = 0`), `+Z` toward doorway, `y in [0.0 .. 5.20 m]`.
    Precision-fitted to Embarcadero's compact `2.500 W x 2.000 D m` glazed shaft (`x in [-1.250..+1.250]`,
    `z in [-1.000..+1.000]`) with car centered at `z_car = +0.200 m` (`x in [-1.000..+1.000]`,
    `z in [-0.600..+1.000]`, outer rear shell at `-0.622 m`), keeping the entire `x in [-0.756..+0.756]`
    panoramic rear observation window 100% unobstructed!"""
    bay_h = 5.20
    shaft_hx = 1.250  # compact 2.500 m W shaft inner ring half-width (`x = +/- 1.250 m`)
    shaft_hz = 1.000  # compact 2.000 m D shaft inner ring half-depth (`z = +/- 1.000 m`)
    z_car = shaft_hz - CAR_D * 0.5  # +0.200 m (exact `Stop::car()` centerline!)

    # 1) Twin Structural Steel T-Section Car Guide Rails aligned directly onto the cab's guide shoes (`x = +/- 1.155, z = +0.200`)
    for sgn in (-1.0, 1.0):
        rx = sgn * 1.155
        # Rail back flange (`|x| in [1.163..1.181]`) + machined center T-blade web (`|x| in [1.110..1.165]`)
        chamfer_box(m, (rx + (0.008 if sgn > 0 else -0.026), 0.0, z_car - 0.068),
                    (rx + (0.026 if sgn > 0 else -0.008), bay_h, z_car + 0.068), 'cast_iron', bevel=0.002)
        chamfer_box(m, (rx - 0.045 if sgn > 0 else rx - 0.010, 0.0, z_car - 0.011),
                    (rx + 0.010 if sgn > 0 else rx + 0.045, bay_h, z_car + 0.011), 'stainless_satin', bevel=0.0015)
        # Compact bolted steel spreader brackets bridging each T-rail cleanly out to the inner side glass
        # mullion line (`|x| = 1.236 m`, 6 mm clear inside side glass at `+/- 1.242 m`, zero glass clipping!)
        wall_in = shaft_hx - 0.014  # 1.236 m
        cleat_in = wall_in - 0.012  # 1.224 m (spreader meets cleat cleanly with zero coplanar faces!)
        for by in (0.45, 2.20, 3.95):
            bx0 = rx + 0.022 if sgn > 0 else -(cleat_in + 0.002)
            bx1 = cleat_in + 0.002 if sgn > 0 else rx - 0.022
            chamfer_box(m, (bx0, by - 0.044, z_car - 0.068), (bx1, by + 0.044, z_car + 0.068), 'gunmetal_steel', bevel=0.004)
            # Bolted anchor cleat seated cleanly behind the rail bracket
            cx0 = cleat_in if sgn > 0 else -wall_in
            cx1 = wall_in if sgn > 0 else -cleat_in
            chamfer_box(m, (cx0, by - 0.064, z_car - 0.088), (cx1, by + 0.064, z_car + 0.088), 'gunmetal_steel', bevel=0.003)
            for bz in (z_car - 0.048, z_car + 0.048):
                screw(m, (rx + sgn * 0.028, by, bz), (sgn, 0, 0), r=0.008, h=0.005)

    # 2) Rear-Right Corner Counterweight Guide Rails, Stacked Cast-Iron Counterweight & Braided Hoist Ropes
    # Placed cleanly inside `x in [+0.787..+1.183]`, `z in [-0.900..-0.790]`:
    #   - 31 mm completely OUTSIDE cab's `[-0.756..+0.756]` panoramic rear glass window (100% clear view!)
    #   - 168 mm behind moving cab rear shell (`z = -0.622 m`)
    #   - 92 mm clear inside rear glass (`z = -0.992 m`) & 5 mm clear of rear-right corner pilaster (`x = +1.188 m`)!
    cw_z = -0.845
    cw_xl, cw_xr = 0.805, 1.165
    rear_in = -shaft_hz + 0.014  # -0.986 m (6 mm clear inside rear glass at `-0.992 m`)
    for cx in (cw_xl, cw_xr):
        chamfer_box(m, (cx - 0.018, 0.0, cw_z - 0.022), (cx + 0.018, bay_h, cw_z + 0.022), 'cast_iron', bevel=0.002)
        for by in (0.45, 2.20, 3.95):
            chamfer_box(m, (cx - 0.018, by - 0.036, rear_in), (cx + 0.018, by + 0.036, cw_z - 0.020), 'gunmetal_steel', bevel=0.003)
            screw(m, (cx, by, cw_z + 0.022), (0, 0, 1), r=0.006, h=0.004)
    # Counterweight structural steel frame (`y in [1.45 .. 3.45 m]`, `x in [0.818..1.152]`, `z in [-0.900..-0.790]`)
    chamfer_box(m, (cw_xl + 0.013, 1.45, cw_z - 0.055), (cw_xl + 0.045, 3.45, cw_z + 0.055), 'gunmetal_steel', bevel=0.004)
    chamfer_box(m, (cw_xr - 0.045, 1.45, cw_z - 0.055), (cw_xr - 0.013, 3.45, cw_z + 0.055), 'gunmetal_steel', bevel=0.004)
    chamfer_box(m, (cw_xl + 0.013, 1.45, cw_z - 0.058), (cw_xr - 0.013, 1.54, cw_z + 0.058), 'gunmetal_steel', bevel=0.005)
    chamfer_box(m, (cw_xl + 0.013, 3.36, cw_z - 0.058), (cw_xr - 0.013, 3.45, cw_z + 0.058), 'gunmetal_steel', bevel=0.005)
    # 12 stacked cast-iron filler weights inside the frame
    for wi in range(12):
        wy0 = 1.57 + wi * 0.145
        chamfer_box(m, (cw_xl + 0.043, wy0, cw_z - 0.047), (cw_xr - 0.043, wy0 + 0.130, cw_z + 0.047), 'cast_iron', bevel=0.004)
    # 4 continuous braided steel hoist wire ropes running full height along counterweight
    for rx_r in (0.895, 0.955, 1.015, 1.075):
        tube(m, (rx_r, 3.45, cw_z), (rx_r, bay_h, cw_z), 0.0080, sides=8, paint='wire_rope')
        tube(m, (rx_r, 0.0, cw_z - 0.022), (rx_r, 1.45, cw_z - 0.022), 0.0065, sides=8, paint='wire_rope')

    # 3) Heavy Brushed-Stainless X-Shaped 4-Point Architectural Glass Spider Clamps & Routels!
    # Mounted FLUSH onto the compact 3 glazed shaft walls (`x = +/- 1.242 m`, rear `z = -0.992 m`)
    # strictly clear of T-rails (`z = +0.200`), corner pilasters (`|x| >= 1.188`, `|z| >= 0.938`), and counterweight!
    def spider_clamp(center, outward):
        ox, oy, oz = outward
        lathe(m, [(0.040, -0.016), (0.040, 0.016), (0.032, 0.022)], 16, 'stainless_brushed', at=center, axis=outward)
        u_ax = Vector((0, 0, 1)) if abs(ox) > 0.5 else Vector((1, 0, 0))
        v_ax = Vector((0, 1, 0))
        n_ax = Vector(outward)
        for su in (-1.0, 1.0):
            for sv in (-1.0, 1.0):
                tip = Vector(center) + u_ax * (su * 0.120) + v_ax * (sv * 0.115) + n_ax * 0.010
                tube(m, Vector(center) + n_ax * 0.004, tip, 0.013, sides=8, paint='stainless_brushed')
                lathe(m, [(0.025, -0.012), (0.025, 0.012)], 14, 'chrome_machined', at=tip, axis=outward)
                screw(m, tip + n_ax * 0.012, outward, r=0.008, h=0.0035)

    for sy in (1.25, 3.65):
        for sgn in (-1.0, 1.0):
            for sz in (-0.48, 0.48):
                spider_clamp((sgn * 1.242, sy, sz), (sgn, 0, 0))
        for sx in (-0.62, 0.62):
            spider_clamp((sx, sy, -0.992), (0, 0, -1))


# ============================================================================ 7. NEXT-GEN BART FAREGATE CONSOLE HERO

def build_faregate_console(m):
    """1:1 Next-Gen SF BART / STraffic Swing-Gate Pedestal Console (0.28 W x 1.35 D x 1.15 H).
    Pivot: concourse floor center (0, 0, 0); +Z = paid direction, -Z = unpaid approach;
    symmetric dual-ended Clipper NFC reader decks + rider status LCDs + emerald entry arrows."""
    hw = 0.140   # 0.28 m total width across fare line
    hd = 0.675   # 1.35 m total length along passenger path

    # 1) Armored recessed dark EPDM & gunmetal toe-kick plinth (y = 0.00..0.068 m)
    chamfer_box(m, (-hw + 0.012, 0.000, -hd + 0.032), (hw - 0.012, 0.018, hd - 0.032), 'gunmetal_steel', bevel=0.004)
    chamfer_box(m, (-hw + 0.020, 0.016, -hd + 0.044), (hw - 0.020, 0.072, hd - 0.044), 'epdm_rubber', bevel=0.005)
    for sx in (-hw + 0.014, hw - 0.014):
        sgn = 1.0 if sx > 0 else -1.0
        for sz in (-0.48, 0.0, 0.48):
            screw(m, (sx + sgn * 0.001, 0.038, sz), (sgn, 0, 0), r=0.005, h=0.0025)

    # 2) Brushed No. 4 stainless main chassis (y = 0.070..0.985 m) + smooth rounded bullnose ends
    chamfer_box(m, (-hw, 0.070, -0.545), (hw, 0.985, 0.545), 'stainless_brushed', bevel=0.008)
    # Sculpted rounded vertical bullnose caps at both -Z and +Z ends (`z = ±0.545 .. ±0.675 m`)
    for z_sgn in (-1.0, 1.0):
        # Tapered octagonal bullnose column + lower kick shroud
        chamfer_box(m, (-hw + 0.008, 0.072, min(z_sgn * 0.535, z_sgn * 0.645)),
                    (hw - 0.008, 0.965, max(z_sgn * 0.535, z_sgn * 0.645)), 'stainless_brushed', bevel=0.016)
        chamfer_box(m, (-hw + 0.030, 0.088, min(z_sgn * 0.630, z_sgn * 0.675)),
                    (hw - 0.030, 0.942, max(z_sgn * 0.630, z_sgn * 0.675)), 'stainless_satin', bevel=0.014)
        # Protective curved stainless bumper trim strip below directional arrow
        chamfer_box(m, (-hw + 0.024, 0.545, min(z_sgn * 0.645, z_sgn * 0.682)),
                    (hw - 0.024, 0.578, max(z_sgn * 0.645, z_sgn * 0.682)), 'chrome_machined', bevel=0.006)

    # 3) Side flush service access doors, recessed gasket reveals, Medeco cam locks & IR optical sensors
    for sgn in (-1.0, 1.0):
        x_in = sgn * (hw - 0.004)
        x_out = sgn * (hw + 0.004)
        # Recessed dark shadow frame around central service door
        box(m, (min(x_in, sgn * (hw + 0.001)), 0.145, -0.345),
            (max(x_in, sgn * (hw + 0.001)), 0.855,  0.345), 'cavity_dark')
        # Flush brushed stainless maintenance door plate with chamfered perimeter
        chamfer_box(m, (min(x_in, x_out), 0.152, -0.338),
                    (max(x_in, x_out), 0.848,  0.338), 'stainless_satin', bevel=0.003)
        # Vertical stainless reinforcement seam & Medeco lock cylinder
        lathe(m, [(0.014, 0.0), (0.014, 0.007), (0.010, 0.009)], 12, 'chrome_machined',
              at=(x_out, 0.785, 0.275), axis=(sgn, 0, 0))
        lathe(m, [(0.005, 0.0), (0.005, 0.010)], 8, 'cavity_dark',
              at=(x_out, 0.785, 0.275), axis=(sgn, 0, 0))
        # Torx fasteners on side service panel
        for fy in (0.19, 0.81):
            for fz in (-0.30, 0.30):
                screw(m, (x_out, fy, fz), (sgn, 0, 0), r=0.0045, h=0.0022)

        # 4 inner-aisle optical IR tailgating-detection beam windows (smoked lenses in anodized bezels)
        for (sz, sy) in ((-0.46, 0.30), (-0.46, 0.68), (-0.21, 0.48), (0.21, 0.48), (0.46, 0.30), (0.46, 0.68)):
            chamfer_box(m, (min(sgn * (hw - 0.003), sgn * (hw + 0.006)), sy - 0.026, sz - 0.024),
                        (max(sgn * (hw - 0.003), sgn * (hw + 0.006)), sy + 0.026, sz + 0.024), 'anodized_dark', bevel=0.003)
            box(m, (min(sgn * (hw + 0.005), sgn * (hw + 0.008)), sy - 0.018, sz - 0.016),
                (max(sgn * (hw + 0.005), sgn * (hw + 0.008)), sy + 0.018, sz + 0.016), accent='smoked_dome')

        # Central rotary door-motor hinge collar pocket (`z = -0.072..+0.072, y = 0.14..0.98 m`)
        chamfer_box(m, (min(sgn * (hw - 0.002), sgn * (hw + 0.014)), 0.145, -0.064),
                    (max(sgn * (hw - 0.002), sgn * (hw + 0.014)), 0.960,  0.064), 'anodized_dark', bevel=0.005)
        # Upper & lower machined chrome bearing flanges where `faregate_door_hero` torque spindle engages
        for by in (0.165, 0.935):
            chamfer_box(m, (min(sgn * hw, sgn * (hw + 0.036)), by - 0.024, -0.038),
                        (max(sgn * hw, sgn * (hw + 0.036)), by + 0.024,  0.038), 'stainless_brushed', bevel=0.004)
            screw(m, (sgn * (hw + 0.036), by, -0.022), (sgn, 0, 0), r=0.004, h=0.002)
            screw(m, (sgn * (hw + 0.036), by,  0.022), (sgn, 0, 0), r=0.004, h=0.002)

    # 4) Signature Next-Gen Illuminated Cyan Pathway LED Shoulder Bars along both upper edges
    for sgn in (-1.0, 1.0):
        chamfer_box(m, (min(sgn * (hw - 0.018), sgn * (hw + 0.004)), 0.966, -0.525),
                    (max(sgn * (hw - 0.018), sgn * (hw + 0.004)), 0.996,  0.525), 'anodized_dark', bevel=0.003)
        box(m, (min(sgn * (hw - 0.005), sgn * (hw + 0.006)), 0.974, -0.500),
            (max(sgn * (hw - 0.005), sgn * (hw + 0.006)), 0.988,  0.500), accent='led_cyan_glow')

    # 5) Central Stainless Top Crown Deck (`z = -0.22..+0.22 m, y = 0.985..1.145 m`)
    chamfer_box(m, (-hw + 0.004, 0.982, -0.220), (hw - 0.004, 1.138, 0.220), 'stainless_brushed', bevel=0.010)
    # Recessed dark smoked glass inlay across center bridge
    chamfer_box(m, (-hw + 0.024, 1.132, -0.185), (hw - 0.024, 1.148, 0.185), 'anodized_dark', bevel=0.004)
    box(m, (-hw + 0.034, 1.146, -0.172), (hw - 0.034, 1.150, 0.172), accent='smoked_glass')

    # 6) Dual Sloped STraffic Clipper NFC Reader Decks + Rider Status LCDs + Bullnose Entry Arrows!
    # Both -Z (unpaid entry) and +Z (paid exit) slope cleanly DOWN from crown toward the approaching passenger.
    for z_sgn in (-1.0, 1.0):
        # Positive +X rotation tilts +Y toward +Z -> so `pitch = +z_sgn * angle` slopes DOWN outward!
        pitch = z_sgn * math.radians(22.0)
        q_slope = Quaternion((1, 0, 0), pitch)
        deck_c = (0.0, 1.044, z_sgn * 0.425)
        chamfer_box(m, (-hw + 0.006, deck_c[1] - 0.046, deck_c[2] - 0.225),
                    (hw - 0.006, deck_c[1] + 0.020, deck_c[2] + 0.225),
                    'anodized_dark', bevel=0.008, q=q_slope, pivot=deck_c)

        # Glowing Cobalt-Blue Clipper Contactless NFC Tap Pad (sits proudly on top of outer sloped deck!)
        # Offset along the sloped plane: outer from `deck_c` by `ds = 0.068` along `z_sgn * (cos22 Z - sin22 Y)`
        # and lifted above the deck top by `dn = 0.026` along `(sin22 * z_sgn Z + cos22 Y)`.
        c22, s22 = math.cos(math.radians(22.0)), math.sin(math.radians(22.0))
        pad_c = (
            0.0,
            deck_c[1] - 0.068 * s22 + 0.024 * c22,
            deck_c[2] + z_sgn * (0.068 * c22 + 0.024 * s22),
        )
        chamfer_box(m, (-0.104, pad_c[1] - 0.014, pad_c[2] - 0.118),
                    (0.104, pad_c[1] + 0.014, pad_c[2] + 0.118),
                    'clipper_blue_rim', bevel=0.005, q=q_slope, pivot=pad_c)
        # Oriented atlas quad on top of the sloped NFC pad (`faregate_emit` UV `(0.02, 0.42, 0.48, 0.98)`):
        # Approaching from -Z looking +Z: rider's left is +X, rider's right is -X, bottom of text is -Z!
        # Approaching from +Z looking -Z: rider's left is -X, rider's right is +X, bottom of text is +Z!
        pw, pd = 0.092, 0.106
        py_top = 0.0155
        if z_sgn < 0:
            loc_pts = [(pw, py_top, -pd), (-pw, py_top, -pd), (-pw, py_top, pd), (pw, py_top, pd)]
        else:
            loc_pts = [(-pw, py_top, pd), (pw, py_top, pd), (pw, py_top, -pd), (-pw, py_top, -pd)]
        w_pts = [tuple(Vector(pad_c) + (q_slope @ Vector(p))) for p in loc_pts]
        out_n = tuple(q_slope @ Vector((0, 1, 0)))
        atlas_quad(m, w_pts[0], w_pts[1], w_pts[2], w_pts[3], 'faregate_emit', (0.02, 0.42, 0.48, 0.98), outward=out_n)

        # Backlit Rider Status LCD (`GO / BAL $24.50`) angled cleanly at 36 deg right behind NFC pad!
        lcd_pitch = z_sgn * math.radians(36.0)
        q_lcd = Quaternion((1, 0, 0), lcd_pitch)
        lcd_c = (0.0, 1.124, z_sgn * 0.258)
        chamfer_box(m, (-0.106, lcd_c[1] - 0.018, lcd_c[2] - 0.068),
                    (0.106, lcd_c[1] + 0.018, lcd_c[2] + 0.068),
                    'anodized_dark', bevel=0.005, q=q_lcd, pivot=lcd_c)
        lw, ld = 0.094, 0.056
        ly_top = 0.0195
        if z_sgn < 0:
            l_pts = [(lw, ly_top, -ld), (-lw, ly_top, -ld), (-lw, ly_top, ld), (lw, ly_top, ld)]
        else:
            l_pts = [(-lw, ly_top, ld), (lw, ly_top, ld), (lw, ly_top, -ld), (-lw, ly_top, -ld)]
        wl_pts = [tuple(Vector(lcd_c) + (q_lcd @ Vector(p))) for p in l_pts]
        out_ln = tuple(q_lcd @ Vector((0, 1, 0)))
        atlas_quad(m, wl_pts[0], wl_pts[1], wl_pts[2], wl_pts[3], 'faregate_emit', (0.52, 0.62, 0.98, 0.98), outward=out_ln)

        # Front & Rear Bullnose Pixelated Emerald-Green LED Directional Entry Arrow (`y = 0.64..0.85 m`)
        fa = '+z' if z_sgn > 0 else '-z'
        z0_a = 0.662 if z_sgn > 0 else -0.684
        z1_a = 0.684 if z_sgn > 0 else -0.662
        atlas_box_front(m, -0.092, 0.640, z0_a, 0.092, 0.852, z1_a, fa, 'faregate_emit',
                        (0.02, 0.02, 0.48, 0.38), body_paint='anodized_dark', bevel=0.004)


# ============================================================================ 8. NEXT-GEN BART FAREGATE SWING DOOR HERO

def build_faregate_door(m):
    """1:1 72-inch Tall Next-Gen BART Clear Polycarbonate Swing Barrier Wing (0.400 W x 0.026 T x 1.83 H).
    Pivot: (0, 0, 0) strictly on the vertical stainless torque-tube hinge centerline at floor Y = 0.
    Wing extends cleanly along +X to x = 0.400 m (scales linearly in X for ADA wide lanes!)."""
    span = 0.400
    y_bot = 0.140
    y_top = 1.830
    y_chamfer = 1.720
    x_chamfer = 0.300
    x_glass0 = 0.024
    x_glass1 = 0.386
    ht = 0.010  # 20 mm thick crystal-clear laminated polycarbonate panel

    # 1) Heavy Vertical Brushed-Stainless Torque-Tube Hinge Spindle (`x = 0, z = 0, y = 0.10..1.74 m`)
    tube(m, (0.0, 0.105, 0.0), (0.0, 1.740, 0.0), 0.020, sides=16, paint='stainless_brushed')
    # Machined chrome upper & lower collar rings + motor shaft coupling
    for cy in (0.125, 0.925, 1.725):
        lathe(m, [(0.024, -0.016), (0.024, 0.016), (0.020, 0.022)], 16, 'chrome_machined', at=(0.0, cy, 0.0))

    # 2) Three Heavy Bolted Machined Stainless Glass-Clamp Hinges (`y = 0.28, 0.92, 1.56 m`)
    for cy in (0.280, 0.920, 1.560):
        # Clamp hub wrapping spindle and gripping polycarbonate wing on both +Z/-Z faces
        chamfer_box(m, (-0.014, cy - 0.048, -0.022), (0.092, cy + 0.048, 0.022), 'stainless_brushed', bevel=0.004)
        # Black EPDM rubber clamping gasket rim peeking out around stainless clamp
        chamfer_box(m, (0.088, cy - 0.050, -0.014), (0.098, cy + 0.050, 0.014), 'epdm_rubber', bevel=0.002)
        # Twin recessed countersunk stainless Torx clamp bolts on both faces
        for z_sgn in (-1.0, 1.0):
            for bx in (0.036, 0.072):
                screw(m, (bx, cy, z_sgn * 0.022), (0, 0, z_sgn), r=0.007, h=0.0028)

    # 3) Crystal-Clear 72-inch Tempered Polycarbonate Barrier Panel with 45-deg Chamfered Top Outer Corner!
    # 5-point profile in XY extruded cleanly along Z in [-ht, +ht]:
    poly_xy = [
        (x_glass0, y_bot),
        (x_glass1, y_bot),
        (x_glass1, y_chamfer),
        (x_chamfer, y_top),
        (x_glass0, y_top),
    ]
    front_ids = [m.vert((px, py,  ht)) for (px, py) in poly_xy]
    back_ids  = [m.vert((px, py, -ht)) for (px, py) in poly_xy]
    # Front (+Z) & Back (-Z) clear polycarbonate faces
    m.face(front_ids, accent='clear_glass')
    m.orient_cap(len(m.f) - 1, (0, 0, 1))
    m.face(list(reversed(back_ids)), accent='clear_glass')
    m.orient_cap(len(m.f) - 1, (0, 0, -1))
    # Perimeter polished edge faces catch crisp grazing specular highlights!
    n_p = len(poly_xy)
    for i in range(n_p):
        j = (i + 1) % n_p
        m.face([front_ids[i], front_ids[j], back_ids[j], back_ids[i]], accent='clear_glass')
        # Orient outward along edge normal
        ex = poly_xy[j][0] - poly_xy[i][0]
        ey = poly_xy[j][1] - poly_xy[i][1]
        m.orient_cap(len(m.f) - 1, (ey, -ex, 0.0))

    # 4) Dual Horizontal Etched Frosted-White Visibility Safety Bands (both +Z & -Z faces, offset 1.2 mm)
    for (sy0, sy1) in ((0.940, 1.015), (1.385, 1.445)):
        for z_sgn in (-1.0, 1.0):
            zf = z_sgn * (ht + 0.0012)
            ids = [
                m.vert((0.098, sy0, zf)),
                m.vert((x_glass1 - 0.006, sy0, zf)),
                m.vert((x_glass1 - 0.006, sy1, zf)),
                m.vert((0.098, sy1, zf)),
            ]
            m.face(ids, accent='frosted_glass')
            m.orient_cap(len(m.f) - 1, (0, 0, z_sgn))

    # 5) Full-Height Soft EPDM Black Rubber Leading Bumper Cushion (`x = 0.384..0.400 m`)
    chamfer_box(m, (x_glass1 - 0.003, y_bot, -0.013), (span, y_chamfer + 0.004, 0.013), 'epdm_rubber', bevel=0.004)
    # Chrome end-caps at top and bottom of bumper strip
    chamfer_box(m, (x_glass1 - 0.004, y_bot - 0.006, -0.013), (span, y_bot + 0.006, 0.013), 'anodized_dark', bevel=0.002)
    chamfer_box(m, (x_glass1 - 0.004, y_chamfer - 0.004, -0.013), (span, y_chamfer + 0.008, 0.013), 'anodized_dark', bevel=0.002)


# ============================================================================ 9. FAREGATE CLIPPER TAP CONFIRMATION BEACON HERO

def build_faregate_beacon(m):
    """Animated Emerald-Green Clipper Tap-Confirmation Optical Halo Collar + Status Light Bar.
    Pivot: (0, 0, 0) sits centered on top of the right-hand faregate console (`y = 1.15 m`);
    scales smoothly from 0 (idle) -> 1 (pulsing bright emerald green during Clipper tap check!)."""
    # 1) Sculpted dark-anodized collar plinth + glowing emerald LED light-pipe beacon bar
    chamfer_box(m, (-0.116, 0.000, -0.135), (0.116, 0.022, 0.135), 'anodized_dark', bevel=0.005)
    # 4 perimeter HDR glowing emerald-green halo strips wrapping the top crown!
    t = 0.018
    for x0, z0, x1, z1 in (
        (-0.114, -0.132,  0.114, -0.132 + t),
        (-0.114,  0.132 - t, 0.114,  0.132),
        (-0.114, -0.132, -0.114 + t,  0.132),
        ( 0.114 - t, -0.132,  0.114,  0.132),
    ):
        box(m, (x0, 0.020, z0), (x1, 0.044, z1), accent='led_beacon_green')
    # Central translucent emerald dome indicator lens visible from across the concourse!
    lathe(m, [(0.044, 0.022), (0.044, 0.046), (0.036, 0.064), (0.020, 0.074), (0.0, 0.078)],
          18, accent='led_beacon_green', at=(0.0, 0.0, 0.0))
    # Machined chrome lens retaining collar
    lathe(m, [(0.052, 0.018), (0.052, 0.032), (0.045, 0.034)], 18, 'chrome_machined', at=(0.0, 0.0, 0.0))


# ============================================================================ 10. MARKET STREET GLASS ELEVATOR PAVILION HERO

def build_street_elevator_pavilion(m):
    """1:1 San Francisco Market Street BART Street-Level Glass & Stainless Elevator Enclosure
    (rebuilt 2009-2010 Market St Elevator Enclosure Replacement design: compact flat-roofed
    brushed-stainless & clear laminated-glass vertical tower, 2.76 W x 2.26 D x 2.98 m H,
    2.60 x 2.10 m clear hoistway, y = -5.85 .. +2.98 m — ZERO overhanging billboard canopy!).
    Pivot: (0, 0, 0) at Market Street sidewalk surface centered on doorway threshold;
    +Z faces outward onto Market Street sidewalk; -Z extends into shaft to -2.10 m."""
    hx = 1.300     # inner shaft half-width (`2.60 m` exact match to `subway_deck.rs`)
    z_front = 0.00
    z_back = -2.10 # inner shaft depth (`2.10 m` exact match to `subway_deck.rs`)
    y_bot_shaft = -5.85  # structural corner columns & T-rails descend down to Concourse -1!
    y_kick = 0.18        # sleek low-profile brushed-stainless & dark sidewalk base kickplate (no bulky granite fortress!)
    y_roof0 = 2.66
    y_roof1 = 2.96
    door_hw = CAR_DOOR_W * 0.5  # 0.55 m (`1.10 m` clear doorway exact match!)

    # 1) Sleek Low-Profile Brushed-Stainless Sidewalk Curb Base & Grooved Aluminum Sill (`y = -0.45..+0.18 m`)
    kw = 0.09  # slim 9 cm perimeter curb frame (embeds 45 cm into sidewalk slab so it never floats on grade)
    chamfer_box(m, (-hx - kw, -0.45, z_back - kw), (-hx + 0.02, y_kick, z_front + 0.05), 'stainless_satin', bevel=0.008)
    chamfer_box(m, (hx - 0.02, -0.45, z_back - kw), (hx + kw, y_kick, z_front + 0.05), 'stainless_satin', bevel=0.008)
    chamfer_box(m, (-hx - kw, -0.45, z_back - kw), (hx + kw, y_kick, z_back + 0.02), 'stainless_satin', bevel=0.008)
    for sgn in (-1.0, 1.0):
        x0 = min(sgn * (door_hw + 0.14), sgn * (hx + kw))
        x1 = max(sgn * (door_hw + 0.14), sgn * (hx + kw))
        chamfer_box(m, (x0, -0.45, z_front - 0.09), (x1, y_kick, z_front + 0.05), 'stainless_satin', bevel=0.008)
    # Dark anodized bottom rubber weather-gasket reveal along sidewalk line
    for sx in (-1.0, 1.0):
        chamfer_box(m, (sx * (hx + kw * 0.5) - 0.048, -0.02, z_back - kw), (sx * (hx + kw * 0.5) + 0.048, 0.035, z_front + 0.052), 'anodized_dark', bevel=0.003)
    chamfer_box(m, (-hx - kw, -0.02, z_back - kw - 0.004), (hx + kw, 0.035, z_back + 0.02), 'anodized_dark', bevel=0.003)
    # Flush extruded grooved aluminum sidewalk threshold sill (`y = -0.02..+0.014 m`)
    chamfer_box(m, (-door_hw - 0.14, -0.024, -0.090), (door_hw + 0.14, 0.014, 0.135), 'aluminum_sill', bevel=0.004)
    box(m, (-door_hw - 0.04, 0.002, -0.032), (door_hw + 0.04, 0.015, -0.010), 'cavity_dark')

    # 2) Four Architectural Brushed-Stainless Corner Columns + Horizontal Mullions (continuing underground!)
    col_r = 0.062
    for sx in (-1.0, 1.0):
        for sz_c in (z_front - 0.03, z_back + 0.03):
            cx = sx * (hx + 0.01)
            chamfer_box(m, (cx - col_r, y_bot_shaft, sz_c - col_r),
                        (cx + col_r, y_roof0 + 0.04, sz_c + col_r), 'stainless_brushed', bevel=0.007)
            # Clean bolted stainless base collar at kickplate top
            chamfer_box(m, (cx - col_r - 0.014, y_kick - 0.01, sz_c - col_r - 0.014),
                        (cx + col_r + 0.014, y_kick + 0.028, sz_c + col_r + 0.014), 'anodized_dark', bevel=0.003)
    # Slim stainless horizontal mid-transom (`y = 1.48 m`) & top transom (`y = 2.64 m`) wrapping sides & rear
    for ty, th in ((1.48, 0.036), (2.64, 0.056)):
        for sx in (-1.0, 1.0):
            cx = sx * (hx + 0.01)
            chamfer_box(m, (cx - 0.032, ty - th * 0.5, z_back),
                        (cx + 0.032, ty + th * 0.5, z_front), 'stainless_brushed', bevel=0.004)
        chamfer_box(m, (-hx - 0.035, ty - th * 0.5, z_back - 0.032),
                    (hx + 0.035, ty + th * 0.5, z_back + 0.032), 'stainless_brushed', bevel=0.004)
    # Underground sidewalk collar seal (`y = -0.22..+0.01 m`)
    for sx in (-1.0, 1.0):
        chamfer_box(m, (sx * (hx - 0.02) - 0.04, -0.22, z_back),
                    (sx * (hx - 0.02) + 0.04, 0.01, z_front), 'gunmetal_steel', bevel=0.004)
    chamfer_box(m, (-hx, -0.22, z_back - 0.04), (hx, 0.01, z_back + 0.04), 'gunmetal_steel', bevel=0.004)

    # 3) Brushed Stainless Street-Level Doorway Portal + Compact Transom Indicator + Flush Jamb Call Plate
    for sgn in (-1.0, 1.0):
        jx0 = min(sgn * door_hw, sgn * (door_hw + 0.165))
        jx1 = max(sgn * door_hw, sgn * (door_hw + 0.165))
        chamfer_box(m, (jx0, 0.010, -0.105), (jx1, CAR_DOOR_H + 0.01, 0.042), 'stainless_brushed', bevel=0.005)
    # Stainless overhead doorway lintel (`y = 2.13..2.50 m`)
    chamfer_box(m, (-door_hw - 0.165, CAR_DOOR_H, -0.105), (door_hw + 0.165, 2.500, 0.042), 'stainless_brushed', bevel=0.005)
    # Recessed smoked-glass transom amber dot-matrix floor indicator (`C ↓`)
    atlas_box_front(m, -0.20, 2.20, 0.034, 0.20, 2.42, 0.050, '+z', 'street_pavilion_emit',
                    (0.52, 0.04, 0.98, 0.60), body_paint='anodized_dark', bevel=0.003)
    # Flush stainless right-jamb outdoor ADA call-button station (`0.18 x 0.25 m`, sleek low-profile!)
    chamfer_box(m, (0.74, 0.96, -0.05), (0.96, 1.24, 0.036), 'stainless_brushed', bevel=0.004)
    atlas_box_front(m, 0.758, 0.978, 0.032, 0.942, 1.222, 0.046, '+z', 'street_pavilion_emit',
                    (0.02, 0.04, 0.48, 0.60), body_paint='anodized_dark', bevel=0.002)
    btn_x, btn_y = 0.850, 0.978 + 0.48 * (1.222 - 0.978)
    lathe(m, [(0.022, 0.0), (0.022, 0.007), (0.019, 0.010)], 16, accent='led_button_halo', at=(btn_x, btn_y, 0.044), axis=(0, 0, 1))
    lathe(m, [(0.015, 0.0), (0.015, 0.012), (0.012, 0.015)], 16, 'chrome_machined', at=(btn_x, btn_y, 0.044), axis=(0, 0, 1))

    # 4) Clear Laminated Architectural Glass Enclosure Walls + Stainless Spider Clamps
    gt = 0.008
    for sx in (-1.0, 1.0):
        gx = sx * hx
        box(m, (gx - gt, y_kick + 0.01, z_back + 0.06), (gx + gt, y_roof0, z_front - 0.06), accent='clear_glass')
    box(m, (-hx + 0.06, y_kick + 0.01, z_back - gt), (hx - 0.06, y_roof0, z_back + gt), accent='clear_glass')
    # Front glass sidelights left & right of stainless doorway + upper clerestory glass
    for sx in (-1.0, 1.0):
        x0 = min(sx * (door_hw + 0.17), sx * (hx - 0.05))
        x1 = max(sx * (door_hw + 0.17), sx * (hx - 0.05))
        box(m, (x0, y_kick + 0.01, -0.046), (x1, y_roof0, -0.030), accent='clear_glass')
    box(m, (-door_hw - 0.16, 2.505, -0.046), (door_hw + 0.16, y_roof0, -0.030), accent='clear_glass')

    def pav_spider(center, outward):
        ox, oy, oz = outward
        lathe(m, [(0.032, -0.012), (0.032, 0.012), (0.026, 0.016)], 14, 'stainless_brushed', at=center, axis=outward)
        u_ax = Vector((0, 0, 1)) if abs(ox) > 0.5 else Vector((1, 0, 0))
        v_ax = Vector((0, 1, 0))
        n_ax = Vector(outward)
        for su in (-1.0, 1.0):
            for sv in (-1.0, 1.0):
                tip = Vector(center) + u_ax * (su * 0.095) + v_ax * (sv * 0.092) + n_ax * 0.009
                tube(m, Vector(center) + n_ax * 0.004, tip, 0.011, sides=8, paint='stainless_brushed')
                lathe(m, [(0.018, -0.010), (0.018, 0.010)], 12, 'chrome_machined', at=tip, axis=outward)
                screw(m, tip + n_ax * 0.010, outward, r=0.006, h=0.0025)

    for sx in (-1.0, 1.0):
        for sz in (-0.58, -1.52):
            pav_spider((sx * (hx + 0.012), 1.48, sz), (sx, 0, 0))
    for sx in (-0.64, 0.64):
        pav_spider((sx, 1.48, z_back - 0.012), (0, 0, -1))

    # 5) Authentic Compact Flat Brushed-Stainless Roof Cap (`y = 2.66..2.96 m`, ZERO cantilevered billboard!)
    # Slim flush perimeter stainless cornice (`x = -1.39..+1.39 m, z = -2.19..+0.09 m`)
    chamfer_box(m, (-1.39, y_roof0, -0.10), (1.39, y_roof1,  0.09), 'stainless_brushed', bevel=0.008)  # front fascia
    chamfer_box(m, (-1.39, y_roof0, -2.19), (1.39, y_roof1, -2.00), 'stainless_brushed', bevel=0.008)  # rear fascia
    chamfer_box(m, (-1.39, y_roof0, -2.19), (-1.20, y_roof1, 0.09), 'stainless_brushed', bevel=0.008)  # left beam
    chamfer_box(m, ( 1.20, y_roof0, -2.19), ( 1.39, y_roof1, 0.09), 'stainless_brushed', bevel=0.008)  # right beam
    # Clean dark-anodized top coping drip edge around flat roof perimeter
    chamfer_box(m, (-1.40, y_roof1 - 0.016, -2.20), (1.40, y_roof1 + 0.018, 0.10), 'anodized_dark', bevel=0.005)
    # Recessed laminated skylight glass inset + 2 slim stainless cross-purlins
    for pz in (-1.42, -0.68):
        chamfer_box(m, (-1.22, y_roof0 + 0.04, pz - 0.032), (1.22, y_roof1 - 0.06, pz + 0.032), 'stainless_satin', bevel=0.004)
    box(m, (-1.22, y_roof1 - 0.048, -2.02), (1.22, y_roof1 - 0.026, -0.08), accent='clear_glass')
    # 2 Subtle recessed LED entrance downlights in underside of front lintel overhang
    for lx in (-0.42, 0.42):
        lathe(m, [(0.050, -0.004), (0.050, 0.008), (0.038, 0.011)], 16, 'anodized_dark',
              at=(lx, y_roof0 + 0.006, 0.02), axis=(0, -1, 0))
        lathe(m, [(0.034, 0.0), (0.034, 0.005), (0.0, 0.005)], 16, accent='led_warm_downlight',
              at=(lx, y_roof0 + 0.001, 0.02), axis=(0, -1, 0))

    # Flush Double-Sided BART Modular Matte-Black Street Transom Sign (`[wheelchair][elev] Elevator   Embarcadero • Concourse`)
    # Exact 1.80 m x 0.26 m (6.92:1) matching the 6.86:1 header UV band (`u: 0.02..0.98, v: 0.84..0.98`) with zero stretching!
    atlas_box_front(m, -0.90, y_roof0 + 0.020, 0.082, 0.90, y_roof1 - 0.020, 0.104, '+z',
                    'street_pavilion_emit', (0.02, 0.84, 0.98, 0.98), body_paint='anodized_dark', bevel=0.003)
    atlas_box_front(m, -0.90, y_roof0 + 0.020, -2.204, 0.90, y_roof1 - 0.020, -2.182, '-z',
                    'street_pavilion_emit', (0.02, 0.84, 0.98, 0.98), body_paint='anodized_dark', bevel=0.003)

    # 6) Full-Height Structural Steel T-Section Guide Rails & Braided Hoist Ropes (`y = -5.85..+2.64 m`)
    # Centered at `z_car = -0.80 m` (`CAR_DEPTH_M * 0.5`), exact millimeter alignment with `elevator_cab_hero`'s roller guide shoes!
    z_car = -0.80
    for sgn in (-1.0, 1.0):
        rx = sgn * 1.135
        chamfer_box(m, (rx - 0.012, y_bot_shaft, z_car - 0.064), (rx + 0.012, 2.64, z_car + 0.064), 'cast_iron', bevel=0.002)
        chamfer_box(m, (min(rx, rx - sgn * 0.058), y_bot_shaft, z_car - 0.010),
                    (max(rx, rx - sgn * 0.058), 2.64, z_car + 0.010), 'chrome_machined', bevel=0.0015)
        for by in (-4.80, -2.60, -0.50, 1.48):
            chamfer_box(m, (min(rx, sgn * hx), by - 0.036, z_car - 0.058),
                        (max(rx, sgn * hx), by + 0.036, z_car + 0.058), 'gunmetal_steel', bevel=0.003)
    for rz in (z_car - 0.16, z_car - 0.10, z_car - 0.04):
        tube(m, (1.05, y_bot_shaft, rz), (1.05, 2.66, rz), 0.0075, sides=8, paint='wire_rope')


# ============================================================================ Blender Cycles Bake & PBR Synthesis

HERO_SPECS = {
    'clipper_tvm_hero': {
        'build': build_clipper_tvm,
        'slot': 'concourse_clipper_tvm',
        'pivot': 'bottom_center_front_plus_z',
        'atlas': ATLAS_PX,
        'ao': 0.28,
        'cam': ((1.38, 1.38, 2.38), (0.0, 0.96, 0.06)),
        'cam_macro': ((0.22, 1.04, 1.15), (-0.02, 0.96, 0.30)),
    },
    'elevator_cab_hero': {
        'build': build_elevator_cab,
        'slot': 'moving_elevator_cab',
        'pivot': 'floor_center_doors_plus_z',
        'atlas': ATLAS_PX,
        'ao': 0.35,
        'lens': 22.0,
        'cam': ((-0.58, 1.32, 0.72), (0.12, 1.08, -0.65)),
        'cam_macro': ((-0.18, 1.34, -0.10), (-0.76, 1.24, 0.72)),
    },
    'elevator_door_left_hero': {
        'build': lambda m: build_elevator_door_leaf(m, -1.0),
        'slot': 'moving_elevator_door_left',
        'pivot': 'bottom_center_face_plus_z',
        'atlas': ATLAS_PX,
        'ao': 0.22,
        'cam': ((0.85, 1.15, 2.35), (0.0, 1.06, 0.0)),
        'cam_macro': ((0.32, 1.62, 0.92), (0.0, 1.56, 0.02)),
    },
    'elevator_door_right_hero': {
        'build': lambda m: build_elevator_door_leaf(m, 1.0),
        'slot': 'moving_elevator_door_right',
        'pivot': 'bottom_center_face_plus_z',
        'atlas': ATLAS_PX,
        'ao': 0.22,
        'cam': ((-0.85, 1.15, 2.35), (0.0, 1.06, 0.0)),
    },
    'elevator_landing_portal_hero': {
        'build': build_elevator_landing_portal,
        'slot': 'elevator_landing_portal',
        'pivot': 'floor_center_face_plus_z',
        'atlas': ATLAS_PX,
        'ao': 0.32,
        'lens': 28.0,
        'cam': ((1.05, 1.28, 3.10), (0.0, 1.16, 0.05)),
        'cam_macro': ((-0.58, 1.56, 1.18), (-0.60, 1.52, 0.06)),
    },
    'elevator_shaft_mechanics_hero': {
        'build': build_elevator_shaft_mechanics,
        'slot': 'elevator_shaft_mechanics',
        'pivot': 'shaft_floor_center_doors_plus_z',
        'atlas': ATLAS_PX,
        'ao': 0.40,
        'lens': 28.0,
        'cam': ((2.35, 2.55, -2.75), (0.0, 2.30, -0.15)),
        'cam_macro': ((1.85, 2.25, -1.65), (0.98, 2.20, -0.65)),
    },
    'faregate_console_hero': {
        'build': build_faregate_console,
        'slot': 'concourse_faregate_console',
        'pivot': 'bottom_center_paid_plus_z',
        'atlas': ATLAS_PX,
        'ao': 0.30,
        'lens': 35.0,
        'cam': ((1.18, 1.38, -1.55), (0.0, 0.72, -0.10)),
        'cam_macro': ((0.46, 1.36, -0.88), (0.0, 1.05, -0.40)),
    },
    'faregate_door_hero': {
        'build': build_faregate_door,
        'slot': 'concourse_faregate_door',
        'pivot': 'hinge_floor_extends_plus_x',
        'atlas': ATLAS_PX,
        'ao': 0.24,
        'lens': 35.0,
        'cam': ((1.08, 1.08, 2.30), (0.20, 0.98, 0.0)),
    },
    'faregate_beacon_hero': {
        'build': build_faregate_beacon,
        'slot': 'concourse_faregate_beacon',
        'pivot': 'bottom_center_on_console_top',
        'atlas': 512,
        'ao': 0.20,
        'lens': 45.0,
        'cam': ((0.30, 0.24, -0.34), (0.0, 0.03, 0.0)),
    },
    'street_elevator_pavilion_hero': {
        'build': build_street_elevator_pavilion,
        'slot': 'market_street_elevator_pavilion',
        'pivot': 'street_doorway_center_outward_plus_z',
        'atlas': ATLAS_PX,
        'ao': 0.34,
        'lens': 26.0,
        'cam': ((3.35, 1.72, 4.15), (-0.08, 1.48, -0.60)),
        'cam_macro': ((1.35, 1.38, 1.75), (0.62, 1.25, -0.02)),
    },
}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.use_denoising = False
    sc.cycles.samples = 1


def select_only(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def to_object(m, name):
    """Build Blender object in Blender Z-up (`(x, -z, y)`, det = +1).
    Material slot 0 = `body`, slots 1.. = used `atlas` keys, then used `accent` keys."""
    paints = sorted({p for p in m.p if p is not None})
    atlases = sorted({a for a in m.atlas if a is not None})
    accents = sorted({a for a in m.accent if a is not None})
    p_idx = {k: i for i, k in enumerate(paints)}
    a_slot = {k: 1 + i for i, k in enumerate(atlases)}
    c_slot = {k: 1 + len(atlases) + i for i, k in enumerate(accents)}

    verts = [(x, -z, y) for (x, y, z) in m.v]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], m.f)
    me.uv_layers.new(name='UVMap')

    # Placeholder materials for each slot
    me.materials.append(bpy.data.materials.new(f'tmp_body_{name}'))
    for k in atlases:
        me.materials.append(bpy.data.materials.new(f'tmp_atlas_{k}'))
    for k in accents:
        me.materials.append(bpy.data.materials.new(f'tmp_acc_{k}'))

    attr = me.attributes.new('paint', 'INT', 'FACE')
    for fi, poly in enumerate(me.polygons):
        if m.atlas[fi] is not None:
            poly.material_index = a_slot[m.atlas[fi]]
            attr.data[fi].value = -1
        elif m.accent[fi] is not None:
            poly.material_index = c_slot[m.accent[fi]]
            attr.data[fi].value = -1
        else:
            poly.material_index = 0
            attr.data[fi].value = p_idx[m.p[fi]]
    me.update()

    obj = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(obj)
    select_only(obj)

    # Smooth-shade curved surfaces and split sharp mechanical edges (must be in EDGE mode!)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_mode(type='FACE')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.mesh.select_mode(type='EDGE')
    bpy.ops.mesh.select_all(action='DESELECT')
    bpy.ops.mesh.edges_select_sharp(sharpness=SHARP_ANGLE)
    bpy.ops.mesh.edge_split()
    bpy.ops.object.mode_set(mode='OBJECT')
    for poly in obj.data.polygons:
        poly.use_smooth = True
    return obj, paints, atlases, accents


def unwrap_body_only(obj):
    """Smart-project ONLY material-0 (`body`) polygons into `[0, 1]^2` so 100% of the baked
    atlas goes to `body`, leaving `atlas` and `accent` polygons outside the bake UV."""
    select_only(obj)
    me = obj.data
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_mode(type='FACE')
    bpy.ops.mesh.select_all(action='DESELECT')
    bpy.ops.object.mode_set(mode='OBJECT')
    for poly in me.polygons:
        poly.select = (poly.material_index == 0)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=0.012, area_weight=0.0, correct_aspect=True, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    # Collapse non-body UVs to (0, 0) temporarily during Cycles bake so they never overwrite body islands
    uv_layer = me.uv_layers[0].data
    for poly in me.polygons:
        if poly.material_index != 0:
            for li in poly.loop_indices:
                uv_layer[li].uv = (0.0, 0.0)


def restore_atlas_uvs(obj, m, atlases):
    """Project exact explicit Pillow UVs onto every `atlas` face AFTER `body` Cycles bake."""
    if not atlases:
        return
    # Note: `quads_convert_to_tris` + `edge_split` ran in `to_object`, so recover exact per-face
    # UVs cleanly by nearest-corner match onto each source `atlas` face!
    a_slot = {k: 1 + i for i, k in enumerate(atlases)}
    slot_to_key = {v: k for k, v in a_slot.items()}
    # Build lookup of source atlas faces in Blender Z-up coordinates
    src_faces = {k: [] for k in atlases}
    for fi, ak in enumerate(m.atlas):
        if ak is not None:
            pts = [Vector((m.v[vi][0], -m.v[vi][2], m.v[vi][1])) for vi in m.f[fi]]
            src_faces[ak].append((pts, m.uvs[fi]))

    me = obj.data
    uv_layer = me.uv_layers[0].data
    for poly in me.polygons:
        ak = slot_to_key.get(poly.material_index)
        if ak is None:
            continue
        # Match polygon centroid to its source quad, then match each vertex to nearest quad corner
        pc = poly.center
        best_pts, best_uvs = min(
            src_faces[ak],
            key=lambda item: (sum(item[0], Vector((0, 0, 0))) / len(item[0]) - pc).length_squared,
        )
        for li in poly.loop_indices:
            vp = me.vertices[me.loops[li].vertex_index].co
            bi = min(range(len(best_pts)), key=lambda i: (best_pts[i] - vp).length_squared)
            uv_layer[li].uv = best_uvs[bi]


def bake_pass(obj, res, build_nodes, samples=1, margin=BAKE_MARGIN):
    sc = bpy.context.scene
    sc.cycles.samples = samples
    img = bpy.data.images.new('bake_tmp', res, res, alpha=False, float_buffer=True)
    img.colorspace_settings.name = 'Non-Color'
    mat = bpy.data.materials.new('bake_mat')
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    emit = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(emit.outputs['Emission'], out.inputs['Surface'])
    build_nodes(nt, emit.inputs['Color'])
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    nt.nodes.active = tex

    # Only bake onto slot 0 (`body`), leaving non-body slots unbaked via dummy inactive nodes
    saved_mats = [m for m in obj.data.materials]
    obj.data.materials[0] = mat
    dummy = bpy.data.materials.new('bake_skip')
    dummy.use_nodes = True
    for i in range(1, len(obj.data.materials)):
        obj.data.materials[i] = dummy

    select_only(obj)
    bpy.ops.object.bake(type='EMIT', margin=margin, use_clear=True)
    px = np.empty(res * res * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    arr = px.reshape(res * res, 4)[:, :3].copy()

    for i, sm in enumerate(saved_mats):
        obj.data.materials[i] = sm
    bpy.data.images.remove(img)
    bpy.data.materials.remove(mat)
    bpy.data.materials.remove(dummy)
    return arr


def bake_body(obj, res, ao_dist):
    def n_pid(nt, dst):
        a = nt.nodes.new('ShaderNodeAttribute')
        a.attribute_name = 'paint'
        m = nt.nodes.new('ShaderNodeMath')
        m.operation = 'ADD'
        m.inputs[1].default_value = 1.0
        d = nt.nodes.new('ShaderNodeMath')
        d.operation = 'DIVIDE'
        d.inputs[1].default_value = 64.0
        nt.links.new(a.outputs['Fac'], m.inputs[0])
        nt.links.new(m.outputs['Value'], d.inputs[0])
        nt.links.new(d.outputs['Value'], dst)

    def n_pos(nt, dst):
        g = nt.nodes.new('ShaderNodeNewGeometry')
        nt.links.new(g.outputs['Position'], dst)

    def n_nrm(nt, dst):
        g = nt.nodes.new('ShaderNodeNewGeometry')
        nt.links.new(g.outputs['Normal'], dst)

    def n_ao(nt, dst):
        a = nt.nodes.new('ShaderNodeAmbientOcclusion')
        a.samples = 32
        a.inputs['Distance'].default_value = ao_dist
        nt.links.new(a.outputs['AO'], dst)

    def n_edge(nt, dst):
        g = nt.nodes.new('ShaderNodeNewGeometry')
        b = nt.nodes.new('ShaderNodeBevel')
        b.samples = 8
        b.inputs['Radius'].default_value = 0.012
        dot = nt.nodes.new('ShaderNodeVectorMath')
        dot.operation = 'DOT_PRODUCT'
        nt.links.new(g.outputs['Normal'], dot.inputs[0])
        nt.links.new(b.outputs['Normal'], dot.inputs[1])
        sub = nt.nodes.new('ShaderNodeMath')
        sub.operation = 'SUBTRACT'
        sub.inputs[0].default_value = 1.0
        nt.links.new(dot.outputs['Value'], sub.inputs[1])
        nt.links.new(sub.outputs['Value'], dst)

    def n_mask(nt, dst):
        v = nt.nodes.new('ShaderNodeValue')
        v.outputs[0].default_value = 1.0
        nt.links.new(v.outputs[0], dst)

    raw_pid = bake_pass(obj, res, n_pid, samples=1, margin=BAKE_MARGIN)[:, 0]
    pid = np.clip(np.round(raw_pid * 64.0).astype(np.int32) - 1, -1, 63)
    P_bl = bake_pass(obj, res, n_pos, samples=1, margin=BAKE_MARGIN)
    N_bl = bake_pass(obj, res, n_nrm, samples=1, margin=BAKE_MARGIN)
    ao = np.clip(bake_pass(obj, res, n_ao, samples=8, margin=BAKE_MARGIN)[:, 0], 0.0, 1.0)
    edge = np.clip(bake_pass(obj, res, n_edge, samples=4, margin=BAKE_MARGIN)[:, 0], 0.0, 1.0)
    mask = bake_pass(obj, res, n_mask, samples=1, margin=0)[:, 0] > 0.5
    # Convert Blender Z-up back to glTF Y-up `(x, z, -y)` for material synthesis
    P_gl = np.stack([P_bl[:, 0], P_bl[:, 2], -P_bl[:, 1]], axis=1)
    N_gl = np.stack([N_bl[:, 0], N_bl[:, 2], -N_bl[:, 1]], axis=1)
    nlen = np.maximum(np.linalg.norm(N_gl, axis=1, keepdims=True), 1e-6)
    N_gl /= nlen
    return pid, P_gl, N_gl, ao, edge, mask


def _vnoise(x, y, z):
    xi = np.floor(x).astype(np.int64)
    yi = np.floor(y).astype(np.int64)
    zi = np.floor(z).astype(np.int64)
    xf = x - xi
    yf = y - yi
    zf = z - zi
    u = xf * xf * (3.0 - 2.0 * xf)
    v = yf * yf * (3.0 - 2.0 * yf)
    w = zf * zf * (3.0 - 2.0 * zf)

    def h(a, b, c):
        n = (a * 374761393 + b * 668265263 + c * 2147483647) & 0xFFFFFFFF
        n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
        return ((n ^ (n >> 16)) & 0xFFFFFF) / 16777216.0

    c000 = h(xi, yi, zi)
    c100 = h(xi + 1, yi, zi)
    c010 = h(xi, yi + 1, zi)
    c110 = h(xi + 1, yi + 1, zi)
    c001 = h(xi, yi, zi + 1)
    c101 = h(xi + 1, yi, zi + 1)
    c011 = h(xi, yi + 1, zi + 1)
    c111 = h(xi + 1, yi + 1, zi + 1)
    x00 = c000 + (c100 - c000) * u
    x10 = c010 + (c110 - c010) * u
    x01 = c001 + (c101 - c001) * u
    x11 = c011 + (c111 - c011) * u
    y0 = x00 + (x10 - x00) * v
    y1 = x01 + (x11 - x01) * v
    return y0 + (y1 - y0) * w


def ss(a, b, x):
    t = np.clip((x - a) / max(b - a, 1e-6), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def synthesize_body_pbr(paints, pid, P_pos, Nn, ao, edge, mask, res, cc0_sets):
    N = res * res
    col = np.full((N, 3), 0.25, dtype=np.float64)
    rough = np.full(N, 0.45, dtype=np.float64)
    metal = np.full(N, 0.10, dtype=np.float64)
    height = np.zeros(N, dtype=np.float64)

    n1 = _vnoise(P_pos[:, 0] * 14.0, P_pos[:, 1] * 14.0, P_pos[:, 2] * 14.0)
    n2 = _vnoise(P_pos[:, 0] * 4.5 + 3.1, P_pos[:, 1] * 4.5 + 1.7, P_pos[:, 2] * 4.5 + 7.3)
    convex = np.sqrt(np.clip(edge * 4.5, 0.0, 1.0))
    dust = lin('#484642')

    # Measure exact local world-space step per 512px cooked GPU texel (`Uv0HeroLibrary` cooks
    # 1024px -> 512px HIGH_RES) so high-frequency brush streaks stay strictly below UV Nyquist!
    P2 = P_pos.reshape(res, res, 3)
    m2 = mask.reshape(res, res)
    pid2 = pid.reshape(res, res)
    dpx_m = np.linalg.norm(P2[:, 1:, :] - P2[:, :-1, :], axis=2)
    dpy_m = np.linalg.norm(P2[1:, :, :] - P2[:-1, :, :], axis=2)
    same_x = m2[:, :-1] & m2[:, 1:] & (pid2[:, :-1] == pid2[:, 1:]) & (dpx_m < 0.08)
    same_y = m2[:-1, :] & m2[1:, :] & (pid2[:-1, :] == pid2[1:, :]) & (dpy_m < 0.08)
    step2 = np.full((res, res), 0.005, dtype=np.float64)
    step2[:, :-1] = np.where(same_x, np.maximum(step2[:, :-1], dpx_m), step2[:, :-1])
    step2[:, 1:]  = np.where(same_x, np.maximum(step2[:, 1:],  dpx_m), step2[:, 1:])
    step2[:-1, :] = np.where(same_y, np.maximum(step2[:-1, :], dpy_m), step2[:-1, :])
    step2[1:, :]  = np.where(same_y, np.maximum(step2[1:, :],  dpy_m), step2[1:, :])
    cooked_step = (step2 * (res / 512.0)).reshape(N)

    for i, pname in enumerate(paints):
        s = (pid == i)
        if not np.any(s):
            continue
        p = PAINTS[pname]
        Ps = P_pos[s]
        Ns = Nn[s]
        c = np.broadcast_to(lin(p['c']), (int(s.sum()), 3)).copy()
        r = np.full(int(s.sum()), float(p['r']), dtype=np.float64)
        mt = np.full(int(s.sum()), float(p['m']), dtype=np.float64)
        h = np.zeros(int(s.sum()), dtype=np.float64)

        # Genuine 4K CC0 PBR triplanar micro-grain (bilinearly filtered, zero nearest-neighbor stepping!)
        cc0_key = p.get('cc0')
        if cc0_key and cc0_key in cc0_sets:
            ld, rd, bd = sample_cc0_triplanar(cc0_sets[cc0_key], Ps, Ns, p.get('tile', 0.50))
            is_silk = bool(p.get('brush'))
            c *= np.clip(1.0 + ld * (0.12 if is_silk else 0.26), 0.80, 1.24)[:, None]
            r = np.clip(r + rd * (0.09 if is_silk else 0.22), 0.08, 0.96)
            h += bd * (0.05 if is_silk else 0.24)

        # Silky horizontal No. 4 satin stainless brush streaks filtered cleanly below 512px UV Nyquist
        # (replaces old vertical Nyquist-aliased `u_b * 420` streaks that caused blocky vertical striping!).
        if p.get('brush'):
            u_b = np.where(np.abs(Ns[:, 0]) > 0.6, Ps[:, 2], Ps[:, 0])
            v_b = np.where(np.abs(Ns[:, 1]) > 0.6, Ps[:, 2], Ps[:, 1])
            nyq_fine = np.clip(1.0 - ss(0.008, 0.018, cooked_step[s]), 0.0, 1.0)
            b_broad = _vnoise(u_b * 3.5 + 1.3, v_b * 18.0, Ps[:, 2] * 2.5 + Ps[:, 0] * 2.5) - 0.5
            b_fine = _vnoise(u_b * 7.5 + 5.7, v_b * 42.0, Ps[:, 2] * 3.0 + Ps[:, 0] * 3.0) - 0.5
            g = (0.58 * b_broad + 0.42 * b_fine * nyq_fine) * p['brush']
            c *= np.clip(1.0 + g * 0.06, 0.93, 1.07)[:, None]
            r_lo = 0.12 if pname == 'chrome_machined' else 0.27
            r = np.clip(r + g * 0.055, r_lo, 0.44)
            h += g * 0.040

        # Subtle painted steel mottling
        if p.get('mottle'):
            mm = (n2[s] - 0.5) * p['mottle']
            c *= np.clip(1.0 + mm * 0.35, 0.80, 1.20)[:, None]
            r = np.clip(r + mm * 0.28, 0.10, 0.95)
            h += mm * 0.18

        # Molded Pirelli round coin-stud rubber elevator floor (`50 mm pitch, 27 mm stud dia`)
        if p.get('pirelli_studs'):
            cell_x = (np.mod(Ps[:, 0] / 0.050, 1.0) - 0.5) * 0.050
            cell_z = (np.mod(Ps[:, 2] / 0.050, 1.0) - 0.5) * 0.050
            d_st = np.hypot(cell_x, cell_z)
            on_stud = 1.0 - ss(0.0115, 0.0145, d_st)
            collar = ss(0.0125, 0.0150, d_st) * (1.0 - ss(0.0150, 0.0195, d_st))
            up_mask = Ns[:, 1] > 0.7
            # Commuter foot traffic wear path in front of elevator doors
            wear_path = np.exp(-(Ps[:, 0] ** 2) / 0.24) * ss(-0.55, 0.55, Ps[:, 2]) * up_mask
            c *= np.where(up_mask, 0.88 + 0.26 * on_stud + 0.09 * collar + 0.14 * wear_path, 1.0)[:, None]
            r = np.where(up_mask, np.clip(0.84 - 0.38 * on_stud - 0.10 * wear_path + 0.06 * collar, 0.28, 0.94), r)
            h += np.where(up_mask, on_stud * 1.10, 0.0)

        # Extruded aluminum threshold sill anti-slip fine traction ribs (along X, pitched along Z)
        if p.get('sill_ribs'):
            up_mask = Ns[:, 1] > 0.7
            rib = np.sin(Ps[:, 2] * TAU / 0.0065)
            c *= np.where(up_mask, 1.0 + 0.14 * rib, 1.0)[:, None]
            r = np.where(up_mask, np.clip(r - 0.08 * rib, 0.14, 0.55), r)
            h += np.where(up_mask, rib * 0.45, 0.0)

        # Helical braided steel hoist wire rope twist
        if p.get('rope_twist'):
            ang = np.arctan2(Ns[:, 2], Ns[:, 0])
            strand = np.sin(ang * 6.0 + Ps[:, 1] * 85.0)
            c *= (1.0 + 0.18 * strand)[:, None]
            r = np.clip(r - 0.08 * strand, 0.18, 0.65)
            h += strand * 0.65

        # Convex bevel metallic edge wear highlights
        if p.get('wear'):
            w = p['wear'] * ss(0.14, 0.56, convex[s]) * (0.48 + 0.52 * ss(0.28, 0.72, n2[s]))
            c = c + (lin(p.get('wear_col', '#c8ced4')) - c) * w[:, None]
            r = r + (0.24 - r) * w
            mt = mt + (p.get('wear_metal', mt) - mt) * w

        # Base-contact & crevice grime
        if p.get('grime'):
            g = p['grime'] * (0.55 * (1.0 - ss(0.0, 0.14, Ps[:, 1])) + 0.45 * (1.0 - ao[s])) * (0.6 + 0.6 * n2[s])
            g = np.clip(g, 0.0, 0.58)
            c = c + (dust * (0.85 + 0.30 * n1[s])[:, None] - c) * g[:, None]
            r = r + (0.86 - r) * g
            mt = mt * (1.0 - g * 0.72)

        # Soft albedo crevice AO (ORM R carries full Cycles AO)
        c *= (0.72 + 0.28 * ao[s])[:, None]
        col[s] = c
        rough[s] = r
        metal[s] = mt
        height[s] = h

    # OpenGL (+Y) tangent-space normal map from 2D height field strictly inside UV islands
    # Uses smooth central differences + per-paint `nrm_gain` (`0.35` on smooth brushed steel vs
    # `2.5` on deeply textured Pirelli studs / sill ribs / cast iron) for razor-smooth satin stainless!
    h2 = height.reshape(res, res)
    gain_lut = np.array([float(PAINTS[pname].get('nrm_gain', 2.5)) for pname in paints], dtype=np.float64)
    gain2 = np.where((pid2 >= 0) & (pid2 < len(paints)), gain_lut[np.clip(pid2, 0, max(len(paints) - 1, 0))], 2.5)
    dx_f = np.zeros_like(h2)
    dx_b = np.zeros_like(h2)
    dx_f[:, :-1] = np.where(same_x, h2[:, 1:] - h2[:, :-1], 0.0)
    dx_b[:, 1:]  = np.where(same_x, h2[:, 1:] - h2[:, :-1], 0.0)
    has_xf = np.zeros_like(m2)
    has_xb = np.zeros_like(m2)
    has_xf[:, :-1] = same_x
    has_xb[:, 1:]  = same_x
    dx = np.where(has_xf & has_xb, 0.5 * (dx_f + dx_b), np.where(has_xf, dx_f, dx_b))

    dy_f = np.zeros_like(h2)
    dy_b = np.zeros_like(h2)
    dy_f[:-1, :] = np.where(same_y, h2[1:, :] - h2[:-1, :], 0.0)
    dy_b[1:, :]  = np.where(same_y, h2[1:, :] - h2[:-1, :], 0.0)
    has_yf = np.zeros_like(m2)
    has_yb = np.zeros_like(m2)
    has_yf[:-1, :] = same_y
    has_yb[1:, :]  = same_y
    dy = np.where(has_yf & has_yb, 0.5 * (dy_f + dy_b), np.where(has_yf, dy_f, dy_b))

    nx = -dx * gain2
    ny = -dy * gain2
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


def assign_materials(obj, albedo_img, nrm_img, mr_img, atlases, accents, atlas_dir):
    me = obj.data
    for old in list(bpy.data.materials):
        if old.users == 0:
            bpy.data.materials.remove(old)

    # Slot 0: Cycles-baked 4K-CC0 PBR `body`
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

    # Slots 1..len(atlases): Dedicated high-DPI Pillow UV0 atlas materials
    for idx, akey in enumerate(atlases):
        spec = ATLAS_MATERIALS[akey]
        am = bpy.data.materials.new(akey)
        am.use_nodes = True
        ant = am.node_tree
        absdf = next(n for n in ant.nodes if n.type == 'BSDF_PRINCIPLED')

        a_img = bpy.data.images.load(os.path.join(atlas_dir, spec['albedo']), check_existing=False)
        a_img.colorspace_settings.name = 'sRGB'
        at0 = ant.nodes.new('ShaderNodeTexImage')
        at0.image = a_img
        ant.links.new(at0.outputs['Color'], absdf.inputs['Base Color'])

        if spec['normal'] is not None:
            n_img = bpy.data.images.load(os.path.join(atlas_dir, spec['normal']), check_existing=False)
            n_img.colorspace_settings.name = 'Non-Color'
            at1 = ant.nodes.new('ShaderNodeTexImage')
            at1.image = n_img
            anm = ant.nodes.new('ShaderNodeNormalMap')
            anm.inputs['Strength'].default_value = 0.85
            ant.links.new(at1.outputs['Color'], anm.inputs['Color'])
            ant.links.new(anm.outputs['Normal'], absdf.inputs['Normal'])

        if spec['orm'] is not None:
            o_img = bpy.data.images.load(os.path.join(atlas_dir, spec['orm']), check_existing=False)
            o_img.colorspace_settings.name = 'Non-Color'
            at2 = ant.nodes.new('ShaderNodeTexImage')
            at2.image = o_img
            asep = ant.nodes.new('ShaderNodeSeparateColor')
            ant.links.new(at2.outputs['Color'], asep.inputs['Color'])
            ant.links.new(asep.outputs['Green'], absdf.inputs['Roughness'])
            ant.links.new(asep.outputs['Blue'], absdf.inputs['Metallic'])
        else:
            absdf.inputs['Roughness'].default_value = spec['rough']
            absdf.inputs['Metallic'].default_value = spec['metal']

        if spec['emissive'] is not None:
            ec, estr = spec['emissive']
            # Link albedo texture into Emission Color so both Cycles previews and glTF 2.0 viewers
            # emit pixel-accurate backlit UI / signage / amber LED graphics (never washed white!).
            ant.links.new(at0.outputs['Color'], absdf.inputs['Emission Color'])
            absdf.inputs['Emission Strength'].default_value = estr

        me.materials[1 + idx] = am

    # Remaining slots: Untextured physical glass & HDR emissive LED accents
    base_acc = 1 + len(atlases)
    for idx, acc_key in enumerate(accents):
        spec = ACCENT_MATERIALS[acc_key]
        am = bpy.data.materials.new(acc_key)
        am.use_nodes = True
        absdf = next(n for n in am.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        r_c, g_c, b_c, a_c = spec['base']
        absdf.inputs['Base Color'].default_value = (r_c, g_c, b_c, 1.0)
        absdf.inputs['Roughness'].default_value = spec['rough']
        absdf.inputs['Metallic'].default_value = spec['metal']
        if spec.get('blend'):
            absdf.inputs['Alpha'].default_value = a_c
            if hasattr(am, 'blend_method'):
                am.blend_method = 'BLEND'
        if spec['emissive'] is not None:
            ec, estr = spec['emissive']
            absdf.inputs['Emission Color'].default_value = (*ec, 1.0)
            absdf.inputs['Emission Strength'].default_value = estr
        me.materials[base_acc + idx] = am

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
    # Verify glass materials exported as transparent BLEND
    for mt in js.get('materials', []):
        if mt.get('name') in ('clear_glass', 'smoked_glass'):
            assert mt.get('alphaMode') == 'BLEND', f'{path}: {mt["name"]} must export alphaMode=BLEND (got {mt.get("alphaMode")})'
            bc = mt.get('pbrMetallicRoughness', {}).get('baseColorFactor', [1, 1, 1, 1])
            assert bc[3] < 0.5, f'{path}: {mt["name"]} base alpha {bc[3]} must be < 0.5'
    return {
        'min': mn, 'max': mx, 'dims': [mx[i] - mn[i] for i in range(3)],
        'triangles': tris, 'materials': mats, 'images': images, 'hasMaps': has_maps,
    }


def render_studio_preview(obj, out_png, cam_pos_gl, target_gl, lens_mm=38.0):
    """Render a clean Cycles studio beauty shot directly from Blender for instant visual audit."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 32
    sc.cycles.use_denoising = True
    sc.render.resolution_x = 1280
    sc.render.resolution_y = 960
    sc.render.filepath = out_png
    sc.render.image_settings.file_format = 'PNG'
    sc.view_settings.view_transform = 'AgX'

    # Neutral studio environment world
    world = bpy.data.worlds.new('studio_world')
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs['Color'].default_value = (0.08, 0.09, 0.11, 1.0)
        bg.inputs['Strength'].default_value = 0.85
    sc.world = world

    # Studio key + cool fill + rim area lights (converted glTF Y-up -> Blender Z-up)
    def add_light(name, pos_gl, target_g, power, size, col):
        ld = bpy.data.lights.new(name, type='AREA')
        ld.energy = power
        ld.size = size
        ld.color = col
        lo = bpy.data.objects.new(name, ld)
        bpy.context.collection.objects.link(lo)
        lo.location = (pos_gl[0], -pos_gl[2], pos_gl[1])
        d = Vector((target_g[0], -target_g[2], target_g[1])) - lo.location
        lo.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()

    add_light('key', (2.2, 2.8, 2.4), target_gl, 320.0, 1.8, (1.0, 0.98, 0.95))
    add_light('fill', (-2.4, 1.8, 1.6), target_gl, 120.0, 2.2, (0.82, 0.90, 1.0))
    add_light('rim', (0.0, 2.6, -2.5), target_gl, 180.0, 1.6, (0.95, 0.97, 1.0))

    cam_d = bpy.data.cameras.new('studio_cam')
    cam_d.lens = lens_mm
    cam_o = bpy.data.objects.new('studio_cam', cam_d)
    bpy.context.collection.objects.link(cam_o)
    cam_o.location = (cam_pos_gl[0], -cam_pos_gl[2], cam_pos_gl[1])
    d = Vector((target_gl[0], -target_gl[2], target_gl[1])) - cam_o.location
    cam_o.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    sc.camera = cam_o
    bpy.ops.render.render(write_still=True)


def build_hero(name, spec, cc0_sets, atlas_dir, renders_dir=None):
    os.makedirs(OUT_DIR, exist_ok=True)
    reset()
    m = Mesh()
    spec['build'](m)
    res = spec.get('atlas', ATLAS_PX)
    obj, paints, atlases, accents = to_object(m, name)

    unwrap_body_only(obj)
    pid, P_pos, Nn, ao, edge, mask = bake_body(obj, res, spec.get('ao', 0.30))
    col, rough, metal, nrm8 = synthesize_body_pbr(paints, pid, P_pos, Nn, ao, edge, mask, res, cc0_sets)
    restore_atlas_uvs(obj, m, atlases)

    albedo_img = make_image(f'{name}-albedo', to_srgb8(col), res, 'sRGB')
    nrm_img = make_image(f'{name}-normal', nrm8, res, 'Non-Color')
    mr8 = np.stack([
        np.clip(np.round(ao * 255.0), 0, 255),
        np.clip(np.round(rough * 255.0), 0, 255),
        np.clip(np.round(metal * 255.0), 0, 255),
    ], axis=1).astype(np.uint8)
    mr_img = make_image(f'{name}-orm', mr8, res, 'Non-Color')

    assign_materials(obj, albedo_img, nrm_img, mr_img, atlases, accents, atlas_dir)
    out_path = os.path.join(OUT_DIR, f'{name}.glb')
    export_glb(obj, out_path)

    info = read_glb(out_path)
    raw = open(out_path, 'rb').read()
    assert 'body' in info['materials'], f'{name}: missing body material'
    assert all(im['baseline'] and im['mime'] == 'image/jpeg' for im in info['images']), f'{name}: images {info["images"]}'
    assert all(info['hasMaps'].values()), f'{name}: missing PBR maps {info["hasMaps"]}'

    if renders_dir:
        os.makedirs(renders_dir, exist_ok=True)
        lens_mm = spec.get('lens', 38.0)
        render_studio_preview(obj, os.path.join(renders_dir, f'{name}_hero.png'), spec['cam'][0], spec['cam'][1], lens_mm=lens_mm)
        if 'cam_macro' in spec:
            render_studio_preview(obj, os.path.join(renders_dir, f'{name}_macro.png'), spec['cam_macro'][0], spec['cam_macro'][1], lens_mm=38.0)

    row = {
        'path': f'public/assets/stations/heroes/{name}.glb',
        'url': f'/assets/stations/heroes/{name}.glb',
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
            'generator': 'procedural Blender 5.x model + 4K CC0 PBR Cycles-baked maps + Pillow high-DPI UI atlases (scripts/blender-subway/build_station_heroes.py)',
            'licence': 'Apache-2.0 (model + UI graphics); CC0-1.0 (4K PBR texture sources)',
        },
    }
    print(f'[station-heroes] {name}: {info["triangles"]} tris, {len(raw)//1024} KB, dims={row["dimensionsM"]}, mats={info["materials"]}')
    return row


def main():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    renders_dir = None
    targets = []
    i = 0
    while i < len(argv):
        if argv[i] == '--renders' and i + 1 < len(argv):
            renders_dir = argv[i + 1]
            i += 2
        else:
            targets.append(argv[i])
            i += 1
    if not targets:
        targets = list(HERO_SPECS.keys())

    # Step 1: Generate crisp 1024x1024 Pillow UI & hardware atlases in a temporary directory
    with tempfile.TemporaryDirectory(prefix='eo_hero_atlases_') as atlas_dir:
        subprocess.check_call(['python3', ATLAS_SCRIPT, '--out-dir', atlas_dir])
        cc0_sets, cc0_prov = load_cc0_sets()

        existing = {}
        if os.path.isfile(PROVENANCE_PATH):
            try:
                existing = json.load(open(PROVENANCE_PATH)).get('assets', {})
            except Exception:
                existing = {}

        for name in targets:
            assert name in HERO_SPECS, f'unknown hero asset: {name}'
            existing[name] = build_hero(name, HERO_SPECS[name], cc0_sets, atlas_dir, renders_dir=renders_dir)

        manifest = {
            'version': 'station-heroes-v1',
            'generator': 'scripts/blender-subway/build_station_heroes.py',
            'atlasGenerator': 'scripts/blender-subway/build_station_hero_atlases.py',
            'blenderVersion': bpy.app.version_string,
            'cc0Sources': cc0_prov,
            'assets': {k: existing[k] for k in sorted(existing)},
        }
        with open(PROVENANCE_PATH, 'w', encoding='utf-8') as f:
            json.dump(manifest, f, indent=2)
            f.write('\n')
        print(f'[station-heroes] wrote {PROVENANCE_PATH} ({len(manifest["assets"])} assets)')


if __name__ == '__main__':
    main()
