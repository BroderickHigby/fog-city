"""Deterministic Class-A photoreal enhancement pipeline for `compactSuv` (Vehicle #8 of 21 — Base Compact SUV Platform).

Transforms pristine `compactSuv-lod0.glb` (4.55 m compact SUV, R=0.360 m) into a museum-grade
photoreal modern urban SUV using 100% deterministic hand-crafted Blender Python (also factored cleanly
as reusable platform builders for Vehicle #9 `patrolSuv`):
  - Pearl-white Class-A `VehiclePaint` (`met=0.18, rgh=0.25, coat=1.0`) + overhang-floor eradication of
    baseline front-fender (`n.z=-0.69`) and rear-door (`n.z=-0.81`) dark creases + Gaussian baked
    Class-A paint normals (`< 2.0 deg` under `eo-agents::filter_panel_normals`, headroom >= 0.99 m)
  - Commanding hexagonal/trapezoidal 5-bar dark metallic front grille (`Grille_Front_Housing` solid
    lightweight bright satin-chrome perimeter surround + `VehicleVoid` backing -> 100% solid on LOD2!;
    `Grille_Front_Bars` 5 crisp horizontal slats + solid 4-faceted brushed satin-silver 3D diamond crest)
  - Seamless pearl-white front bumper bridge (`Plate_Front_Housing`, LOD0/1/2!) replacing baseline black
    plate sticker + seated `PlateFront` (`3.8-5.5 mm` proud) + slim mitered matte-black frame
  - Dark-chamber bi-LED headlamps with crisp sweeping white lower-and-outer L-hook DRL lightguides +
    angular matte-charcoal corner fog-lamp pods (`Intake_Front_L/R_Housing` + `FogPod_Optics`) +
    trapezoidal lower air dam (`Intake_Lower_Housing` + `Intake_Lower_Bars`) + continuous matte-charcoal
    lower front bumper lip & bold brushed satin-silver front skid plate (`BumperFront`, LOD0/1/2!)
  - Continuous matte-charcoal 3-strip wide-lip wheel-arch flares (`ArchCladding_F/R`, sliver-free on LOD2!)
    flowing seamlessly into lower door cladding (`SillCladding_DoorFL/FR/RL/RR`) + rocker sill cladding
    with brushed satin-silver lower sill skid bar (`SillCladding_L/R`, ALL kept LOD0/1/2!)
  - Sleek low-profile brushed satin-silver SUV roof rails with matte-charcoal stanchions (`RoofRail_L/R`,
    LOD0/1/2!) + body-color sculpted shark-fin antenna (`RoofAntenna`) + subtle rear-left circular
    fuel-filler seam (`FuelFlap_L`)
  - Continuous panoramic greenhouse: gloss-black B & C pillar appliques (`DLO_PillarGloss`), sleek single
    perimeter bright chrome DLO surround (`DLO_ChromeTrim` — zero clunky B/C divider bars!), crisp black
    inner weatherstrips, aerodynamic body-color mirrors with LED repeaters, and sculpted flush body-color
    door pull handles
  - 18" two-tone machined-silver + dark-gunmetal 5-twin-V-spoke SUV alloy wheels (`style='suv_twin5'`,
    `R=0.360 m, rim_r=0.252 m, width=0.238 m`) + cast-iron ventilated discs + satin-silver calipers +
    deep enclosed wheel-arch liners (with `Cabin_Firewall` X clamped strictly inboard!)
  - Integrated body-color roof-edge tailgate spoiler + matte-charcoal rear-glass side aero winglets
    (`HatchSpoiler`, LOD0/1/2!) + single hooded aft-only ruby `Lamp_CHMSL` + tucked rear tailgate wiper
  - Layered deep crimson-ruby crystal 3D LED wrap-around SUV taillights (`Lamp_Tail_L/R` + `Lamp_TailInner_L/R`,
    `_Housing` strictly behind `_Optics` for clean LOD1/2, `_Divider` for LOD0 precision!) + brushed
    satin-silver 3D tailgate diamond crest + clean sculpted pearl-white tailgate license-plate cove
    (`Plate_Rear_Housing`, LOD0/1/2!) + slim horizontal corner ruby bumper reflectors (`RearReflector_L/R`)
  - Continuous wrap-around matte-charcoal lower rear bumper cladding + bold brushed satin-silver rear skid
    plate (`Diffuser_Face_Housing`, LOD0/1/2!) + sculpted twin-pair tucked chrome trapezoidal exhaust tips
    (`Exhaust_L`, `Exhaust_R`, LOD0/1/2!)

Usage:
  Blender --background --python-exit-code 1 --python scripts/assets/enhance-vehicles/enhance_compact_suv.py -- \\
      --src <orig_compactSuv-lod0.glb> --out-dir <staging_dir>
"""
import math
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import common_parts as CP


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    args = {'src': None, 'out_dir': None}
    i = 0
    while i < len(argv):
        if argv[i] == '--src':
            args['src'] = argv[i + 1]; i += 2
        elif argv[i] == '--out-dir':
            args['out_dir'] = argv[i + 1]; i += 2
        else:
            i += 1
    if not args['src'] or not args['out_dir']:
        raise SystemExit('Required: --src <lod0.glb> --out-dir <dir>')
    return args


def build_body_bvh(objs):
    bm = bmesh.new()
    for ob in objs:
        if ob is None or ob.type != 'MESH':
            continue
        tmp = bmesh.new()
        tmp.from_mesh(ob.data)
        tmp.transform(ob.matrix_world)
        vmap = [bm.verts.new(v.co) for v in tmp.verts]
        for f in tmp.faces:
            try:
                bm.faces.new([vmap[v.index] for v in f.verts])
            except ValueError:
                pass
        tmp.free()
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    bm.normal_update()
    bvh = BVHTree.FromBMesh(bm)
    bm.free()
    return bvh


def total_scene_tris():
    tot = 0
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.data is not None:
            for p in o.data.polygons:
                tot += max(0, len(p.vertices) - 2)
    return tot


def rounded_poly_2d(corners, fillet=0.018, arc_steps=4, edge_steps=4):
    pts_c = [Vector((c[0], c[1])) for c in corners]
    n = len(pts_c)
    out = []
    for i in range(n):
        p_prev = pts_c[(i - 1) % n]
        p_cur = pts_c[i]
        p_next = pts_c[(i + 1) % n]
        v1 = p_prev - p_cur
        v2 = p_next - p_cur
        l1 = min(fillet, v1.length * 0.38)
        l2 = min(fillet, v2.length * 0.38)
        p_a = p_cur + v1.normalized() * l1
        p_b = p_cur + v2.normalized() * l2
        for s in range(arc_steps + 1):
            t = s / arc_steps
            pt = (1 - t) * (1 - t) * p_a + 2 * (1 - t) * t * p_cur + t * t * p_b
            out.append((pt.x, pt.y))
        p_next_a = p_next + (p_cur - p_next).normalized() * min(fillet, v2.length * 0.38)
        for s in range(1, edge_steps):
            t = s / edge_steps
            pt = p_b.lerp(p_next_a, t)
            out.append((pt.x, pt.y))
    out.append(out[0])
    return out


def _ss(e0, e1, val):
    t = max(0.0, min(1.0, (val - e0) / (e1 - e0)))
    return t * t * (3.0 - 2.0 * t)


# ---------------------------------------------------------------------------
# 1. Class-A SUV Body Cleanup, Overhang Eradication, Fairing & Seam Guard
# ---------------------------------------------------------------------------

def resculpt_and_fair_suv_body(mats):
    body = bpy.data.objects.get('Body')
    gf = bpy.data.objects.get('GapFlange')
    doors = [bpy.data.objects.get(n) for n in ('Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR')]
    lids = [bpy.data.objects.get(n) for n in ('HoodSkin', 'TrunkSkin')]

    # Remove clunky baseline decorative strips BEFORE fairing
    CP.remove_by_prefix((
        'ArchMouldF_', 'ArchMouldR_',
        'DLOBeltChrome_', 'DLOTopChrome_',
        'SillChrome_',
        'FrontLipChrome_', 'IntakeCChrome_',
        'RearChromeUpper_', 'RearChromeLower_', 'RearReflector_',
        'ExhaustChrome_', 'Exhaust_0', 'Exhaust_1', 'Exhaust_2', 'Exhaust_3',
        'Exhaust_L_Housing', 'Exhaust_R_Housing',
        'FuelFlap_',
        'Window_FL_Seal', 'Window_FR_Seal', 'Window_RL_Seal', 'Window_RR_Seal',
        'Glass_Quarter_RL_Seal', 'Glass_Quarter_RR_Seal',
    ))

    # 1) Eradicate BOTH baseline severe downward-facing overhang creases (`n.z=-0.69` behind headlamp on Body
    #    at y=-2.04..-1.54, z=0.88..0.97 — strictly clear of the wheel-arch inner lip at z=0.835! —
    #    and `n.z=-0.81` below rear door handle on Panel_RL/RR!) into silky Class-A SUV shoulders!
    flank_objs = [o for o in [body, gf] + doors if o is not None]
    n_lift_f = CP.enforce_exterior_overhang_normal_floor(
        [o for o in (body, gf) if o is not None],
        max_down_nz=-0.06, y0=-2.04, y1=-1.52, z0=0.88, z1=0.97, x_min=0.74
    )
    n_lift_s = CP.enforce_exterior_overhang_normal_floor(
        flank_objs,
        max_down_nz=-0.06, y0=-0.92, y1=1.96, z0=0.90, z1=1.16, x_min=0.76
    )
    print(f'OVERHANG_GUARD: lifted {n_lift_f:,} front-fender + {n_lift_s:,} door/quarter undercut vertices')

    # Gentle X-axis Laplacian fairing strictly on non-boundary exterior shoulder verts to keep reflections silky!
    if body is not None:
        bme = body.data; bmw = body.matrix_world
        bm_f = bmesh.new()
        bm_f.from_mesh(bme)
        fender_vs = [
            v for v in bm_f.verts
            if not v.is_boundary and -2.02 < (bmw @ v.co).y < -1.52 and 0.87 < (bmw @ v.co).z < 0.96 and abs((bmw @ v.co).x) > 0.78
        ]
        qtr_vs = [
            v for v in bm_f.verts
            if not v.is_boundary and 1.18 < (bmw @ v.co).y < 1.92 and 0.90 < (bmw @ v.co).z < 1.14 and abs((bmw @ v.co).x) > 0.78
        ]
        if fender_vs:
            for fac in (0.45, 0.40, 0.35, 0.30, 0.25, 0.20):
                bmesh.ops.smooth_vert(bm_f, verts=fender_vs, factor=fac, use_axis_x=True, use_axis_y=False, use_axis_z=False)
        if qtr_vs:
            for fac in (0.42, 0.38, 0.34, 0.28, 0.22):
                bmesh.ops.smooth_vert(bm_f, verts=qtr_vs, factor=fac, use_axis_x=True, use_axis_y=False, use_axis_z=False)
        if fender_vs or qtr_vs:
            bm_f.to_mesh(bme)
        bm_f.free()
        bme.update()

    for dnm in ('Panel_RL', 'Panel_RR'):
        dob = bpy.data.objects.get(dnm)
        if dob is None or dob.type != 'MESH':
            continue
        dme = dob.data; dmw = dob.matrix_world
        bm_d = bmesh.new()
        bm_d.from_mesh(dme)
        door_sh_vs = [
            v for v in bm_d.verts
            if not v.is_boundary and 0.24 < (dmw @ v.co).y < 1.16 and 0.94 < (dmw @ v.co).z < 1.12 and abs((dmw @ v.co).x) > 0.84
        ]
        if door_sh_vs:
            for fac in (0.48, 0.44, 0.40, 0.35, 0.30, 0.25, 0.20):
                bmesh.ops.smooth_vert(bm_d, verts=door_sh_vs, factor=fac, use_axis_x=True, use_axis_y=False, use_axis_z=False)
            bm_d.to_mesh(dme)
            dme.update()
        bm_d.free()

    # 2) Push inner backing poke-through verts safely inboard on Body, doors, HoodSkin & TrunkSkin!
    total_pokes = 0
    for ob in [body] + doors:
        if ob is not None:
            total_pokes += CP.fix_poke_throughs_in_place(
                ob, margin=0.008, inset=0.026,
                dark_mat=(mats['underbody'] if ob is body else None)
            )

    hskin = bpy.data.objects.get('HoodSkin')
    if hskin is not None:
        me = hskin.data; mw = hskin.matrix_world; inv = mw.inverted(); rot = mw.to_3x3()
        mnames = [m.name if m else '' for m in me.materials]
        pidx = mnames.index('VehiclePaint') if 'VehiclePaint' in mnames else -1
        outer_vs, inner_vs = set(), set()
        for p in me.polygons:
            nz = (rot @ p.normal).normalized().z
            if p.material_index == pidx and nz > -0.25:
                outer_vs.update(p.vertices)
            else:
                inner_vs.update(p.vertices)
        for vi in (inner_vs - outer_vs):
            w = mw @ me.vertices[vi].co
            w.z -= 0.028
            me.vertices[vi].co = inv @ w
            total_pokes += 1
        me.update()

    tskin = bpy.data.objects.get('TrunkSkin')
    if tskin is not None:
        me = tskin.data; mw = tskin.matrix_world; inv = mw.inverted(); rot = mw.to_3x3()
        mnames = [m.name if m else '' for m in me.materials]
        pidx = mnames.index('VehiclePaint') if 'VehiclePaint' in mnames else -1
        outer_vs, inner_vs = set(), set()
        for p in me.polygons:
            n = (rot @ p.normal).normalized()
            # Keep ALL paint faces AND side/bottom shut-edge bevel returns untouched (preserves razor-even tailgate seam!)
            if p.material_index == pidx or n.y > -0.55:
                outer_vs.update(p.vertices)
            else:
                inner_vs.update(p.vertices)
        for vi in (inner_vs - outer_vs):
            w = mw @ me.vertices[vi].co
            if abs(w.x) < 0.56 and 0.78 < w.z < 1.15:
                w.y -= 0.022
                me.vertices[vi].co = inv @ w
                total_pokes += 1
        me.update()

    # Push pale `EngineBay_Front` safely +65 mm backward and darken to VehicleVoid -> ZERO pale bar behind top grille slat!
    ebf = bpy.data.objects.get('EngineBay_Front')
    if ebf is not None and ebf.type == 'MESH':
        eme = ebf.data; emw = ebf.matrix_world; einv = emw.inverted()
        for v in eme.vertices:
            w = emw @ v.co
            w.y += 0.065
            v.co = einv @ w
        eme.update()
        eme.materials.clear()
        eme.materials.append(mats['void'])

    # Push Cabin_Firewall X strictly inboard of front wheel-arch liners (`<= 0.56 m`) -> ZERO wheel-well poke!
    cfw = bpy.data.objects.get('Cabin_Firewall')
    if cfw is not None and cfw.type == 'MESH':
        cme = cfw.data; cmw = cfw.matrix_world; cinv = cmw.inverted()
        clamped_fw = 0
        for v in cme.vertices:
            w = cmw @ v.co
            if abs(w.x) > 0.560:
                w.x = math.copysign(0.560, w.x)
                v.co = cinv @ w
                clamped_fw += 1
        cme.update()
        print(f'FIREWALL_CLAMP: clamped {clamped_fw} Cabin_Firewall verts to |x|<=0.560 m (clear of Arch_F_L/R_Liner)')

    # 3) Remap ONLY strictly outward-facing baseline Body/Door `VehicleTrimSatin` arch/rocker faces AND jagged
    #    lower rear-bumper `VehicleTrimBlack` corner triangles back to `VehiclePaint` (while remapping downward/
    #    inward wheel-arch return lip `VehicleTrimSatin` faces to `VehicleUnderbody` so ZERO inward white shards
    #    ever show on the front fender lip!).
    remapped_satin = 0
    remapped_lip = 0
    remapped_black = 0
    for ob_s in [body] + doors:
        if ob_s is None or ob_s.type != 'MESH':
            continue
        sme = ob_s.data; smw = ob_s.matrix_world; srot = smw.to_3x3()
        smns = [m.name if m else '' for m in sme.materials]
        if 'VehiclePaint' not in smns:
            continue
        p_idx = smns.index('VehiclePaint')
        ub_idx_s = smns.index('VehicleUnderbody') if 'VehicleUnderbody' in smns else p_idx
        if 'VehicleTrimSatin' in smns:
            s_idx = smns.index('VehicleTrimSatin')
            for p in sme.polygons:
                if p.material_index == s_idx:
                    c = smw @ p.center
                    n = (srot @ p.normal).normalized()
                    out_dot = n.x * math.copysign(1.0, c.x) if abs(c.x) > 1e-4 else 0.0
                    # Only outward-facing exterior skin goes to VehiclePaint; inward/downward arch return lip stays dark!
                    if abs(c.x) > 0.72 and c.z > 0.30 and out_dot > 0.28 and n.z > -0.35:
                        p.material_index = p_idx
                        remapped_satin += 1
                    elif ob_s is body and abs(c.x) > 0.72:
                        p.material_index = ub_idx_s
                        remapped_lip += 1
        if ob_s is body and 'VehicleTrimBlack' in smns:
            tb_idx = smns.index('VehicleTrimBlack')
            for p in sme.polygons:
                if p.material_index == tb_idx:
                    c = smw @ p.center
                    # Remap jagged painted-bumper lower-corner sawtooth above Z=0.355 back to VehiclePaint
                    # (our smooth Diffuser_Face_Housing / BumperFront wrap cleanly over Z<=0.50!)
                    if c.z > 0.355 and (c.y > 1.72 or c.y < -1.80):
                        p.material_index = p_idx
                        remapped_black += 1
        sme.update()
    print(f'CLAD_CLEANUP: remapped {remapped_satin} outward Satin faces -> Paint, {remapped_lip} inner arch-lip faces -> Underbody, {remapped_black} bumper corner faces -> Paint')

    # Smoothly C1-tuck lower front/rear bumper lip faces of `Body` behind `BumperFront` & `Diffuser_Face_Housing`
    # so ZERO white/dark sawtooth ever leaks on LOD1/LOD2!
    if body is not None:
        bme = body.data; bmw = body.matrix_world; binv = bmw.inverted()
        mns_b = [m.name if m else '' for m in bme.materials]
        if 'VehicleVoid' not in mns_b:
            bme.materials.append(mats['void'])
            void_idx_b = len(bme.materials) - 1
        else:
            void_idx_b = mns_b.index('VehicleVoid')
        ub_idx_b = mns_b.index('VehicleUnderbody') if 'VehicleUnderbody' in mns_b else void_idx_b
        int_idx_b = mns_b.index('VehicleInterior') if 'VehicleInterior' in mns_b else -1
        pidx_b = mns_b.index('VehiclePaint') if 'VehiclePaint' in mns_b else -1

        # Push hidden front/rear VehicleInterior backing safely inboard
        paint_vs, rear_int_vs, front_int_vs = set(), set(), set()
        for p in bme.polygons:
            if p.material_index == pidx_b:
                paint_vs.update(p.vertices)
            elif p.material_index == int_idx_b:
                c = bmw @ p.center
                if c.y > 1.85 and c.z < 1.00:
                    p.material_index = ub_idx_b
                    rear_int_vs.update(p.vertices)
                elif c.y < -1.15 and c.z < 0.95:
                    p.material_index = ub_idx_b
                    front_int_vs.update(p.vertices)
        for vi in (rear_int_vs - paint_vs):
            w = bmw @ bme.vertices[vi].co
            w.y -= 0.036
            bme.vertices[vi].co = binv @ w
        for vi in (front_int_vs - paint_vs):
            w = bmw @ bme.vertices[vi].co
            w.y += 0.038
            w.z -= 0.025
            bme.vertices[vi].co = binv @ w

        # Smoothly C1-tuck lower front chin (`y<-1.92, z<0.365`), lower rear valance (`y>1.84, z<0.498`),
        # AND the baseline Body nose cross-bar strictly inside our wide hexagonal front grille opening
        # (`0.676 < z < 0.752, |x| < hex_hw(z)`) so ZERO white bar ever slices across the grille on LOD0/1/2!
        def _hex_hw_body(z):
            if z >= 0.858:
                t = max(0.0, min(1.0, (z - 0.858) / (0.903 - 0.858)))
                return 0.576 - 0.020 * t
            if z >= 0.742:
                t = max(0.0, min(1.0, (z - 0.742) / (0.858 - 0.742)))
                return 0.556 + (0.576 - 0.556) * t
            t = max(0.0, min(1.0, (z - 0.676) / (0.742 - 0.676)))
            return 0.456 + (0.556 - 0.456) * t

        tucked_lips = 0
        tucked_grille = 0
        for v in bme.vertices:
            w = bmw @ v.co
            if w.y < -1.92 and w.z < 0.365:
                wt = _ss(0.365, 0.320, w.z) * _ss(-1.92, -2.02, w.y)
                if wt > 1e-4:
                    w.y += 0.022 * wt
                    v.co = binv @ w
                    tucked_lips += 1
            elif w.y > 1.84 and w.z < 0.498:
                wt = _ss(0.498, 0.435, w.z) * _ss(1.84, 1.98, w.y)
                if wt > 1e-4:
                    w.y -= 0.024 * wt
                    v.co = binv @ w
                    tucked_lips += 1
            elif w.y < -2.08 and 0.672 < w.z < 0.754:
                hw_g = _hex_hw_body(max(0.676, w.z))
                wx = _ss(hw_g + 0.008, hw_g - 0.018, abs(w.x))
                wz = _ss(0.672, 0.684, w.z) * _ss(0.754, 0.728, w.z)
                wt = wx * wz
                if wt > 1e-4:
                    w.y += 0.052 * wt
                    v.co = binv @ w
                    tucked_grille += 1
            elif w.y < -1.88 and 0.606 < abs(w.x) < 0.774 and 0.332 < w.z < 0.556:
                # Smoothly tuck raw Body fog-cutout edge lips cleanly behind our conformal matte-charcoal fog pod bezel
                # so ZERO white paint boomerang sliver ever peeks inside the outer fog-pod wall!
                wx = _ss(0.606, 0.624, abs(w.x)) * _ss(0.774, 0.752, abs(w.x))
                wz = _ss(0.332, 0.352, w.z) * _ss(0.556, 0.536, w.z)
                wt = wx * wz
                if wt > 1e-4:
                    w.y += 0.024 * wt
                    v.co = binv @ w
                    tucked_lips += 1
        # Darken ONLY Body faces whose ENTIRE vertex footprint lies strictly INSIDE the hexagonal grille opening
        dark_grille_f = 0
        for p in bme.polygons:
            c = bmw @ p.center
            if c.y < -2.06 and 0.680 < c.z < 0.900:
                vws = [bmw @ bme.vertices[vi].co for vi in p.vertices]
                if all(w.z > 0.678 and abs(w.x) < _hex_hw_body(max(0.676, min(0.903, w.z))) - 0.006 for w in vws):
                    p.material_index = void_idx_b
                    dark_grille_f += 1
        bme.update()
        print(f'LIP_TUCK: tucked {tucked_lips} lower lip verts + {tucked_grille} lower-grille bar verts ({dark_grille_f} void faces)')

    # Tuck HoodSkin's tiny front hanging latch tongue (`|x|<0.56`) & headlamp inner-corner overhang
    # (`0.56<=|x|<=0.66`) cleanly above/behind the grille & headlamp lenses -> ZERO white triangle inside grille or headlamps!
    hood = bpy.data.objects.get('HoodSkin')
    if hood is not None and hood.type == 'MESH':
        hme = hood.data; hmw = hood.matrix_world; hinv = hmw.inverted()
        for v in hme.vertices:
            w = hmw @ v.co
            if w.y < -2.14 and abs(w.x) < 0.67 and w.z < 0.904:
                if abs(w.x) < 0.565:
                    z_lim = 0.907 - 0.013 * ((abs(w.x) / 0.565) ** 2.4)
                    if w.z < z_lim:
                        w.z = z_lim
                        w.y += 0.012
                        v.co = hinv @ w
                else:
                    w.z = max(w.z, 0.903)
                    w.y += 0.022
                    v.co = hinv @ w
        hme.update()

    # Gently tuck Body's outer-top headlamp lip (`|x|>0.81, z=0.86..0.92`) 5 mm inboard -> zero stray dark speck at outer headlamp corner!
    if body is not None:
        bme2 = body.data; bmw2 = body.matrix_world; binv2 = bmw2.inverted()
        bmns2 = [m.name if m else '' for m in bme2.materials]
        ub_i2 = bmns2.index('VehicleUnderbody') if 'VehicleUnderbody' in bmns2 else -1
        if ub_i2 >= 0:
            ub_vs2 = set()
            for p in bme2.polygons:
                if p.material_index == ub_i2:
                    c = bmw2 @ p.center
                    if abs(c.x) > 0.80 and -2.06 < c.y < -1.84 and 0.85 < c.z < 0.93:
                        ub_vs2.update(p.vertices)
            for vi in ub_vs2:
                w = bmw2 @ bme2.vertices[vi].co
                w.x -= math.copysign(0.012, w.x)
                bme2.vertices[vi].co = binv2 @ w
            bme2.update()

    # Darken GapFlange to pitch-black VehicleVoid and tuck any protruding hood/door/tailgate-seam edges cleanly inboard!
    if gf is not None:
        gme = gf.data; gmw = gf.matrix_world; ginv = gmw.inverted()
        for v in gme.vertices:
            w = gmw @ v.co
            if w.y < -0.92 and w.z > 0.82 and abs(w.x) > 0.55:
                w.z -= 0.012
                w.x *= 0.990
                v.co = ginv @ w
            elif -0.92 < w.y < -0.84 and w.z > 0.78 and abs(w.x) > 0.82:
                w.x -= math.copysign(0.005, w.x)
                v.co = ginv @ w
            elif w.y > 2.02 and 0.65 < w.z < 0.98 and abs(w.x) > 0.56:
                w.y -= 0.003
                v.co = ginv @ w
        gme.update()
        gf.data.materials.clear()
        gf.data.materials.append(mats['void'])

    # Tuck non-paint inner door back-wall vertices safely inboard on Panel_FL/FR/RL/RR
    for ob_d in doors:
        if ob_d is None or ob_d.type != 'MESH':
            continue
        dme = ob_d.data; dmw = ob_d.matrix_world; dinv = dmw.inverted()
        dmns = [m.name if m else '' for m in dme.materials]
        paint_vs, inner_vs = set(), set()
        for p in dme.polygons:
            mn = dmns[p.material_index] if p.material_index < len(dmns) else ''
            if mn == 'VehiclePaint':
                paint_vs.update(p.vertices)
            elif mn == 'VehicleTrimBlack':
                inner_vs.update(p.vertices)
        for vi in (inner_vs - paint_vs):
            w = dmw @ dme.vertices[vi].co
            if w.z < 0.85 and abs(w.x) > 0.865:
                w.x = math.copysign(min(abs(w.x) - 0.022, 0.865), w.x)
                dme.vertices[vi].co = dinv @ w
        dme.update()

    # Apply Class-A weighted smooth normals on all painted panels
    for ob in [body] + doors + lids:
        if ob is not None:
            CP.apply_class_a_normals(ob, crease_deg=34.0)

    # Darken strictly tucked-in vertical door shut-edge return walls to VehicleVoid
    shut_faces = 0
    for ob in doors:
        if ob is not None:
            shut_faces += CP.darken_panel_shut_edges_in_place(ob, mats['void'])
    if body is not None:
        shut_faces += CP.darken_panel_shut_edges_in_place(body, mats['void'], seam_ys=(-0.890, 0.186, 0.218, 1.188))
    print(f'SHUTLINES: darkened {shut_faces} strictly inward-turned seam return faces')

    # Verify headroom above Seat_FL (must be >= 0.92 m)
    if body is not None:
        bmw = body.matrix_world
        seat = bpy.data.objects.get('Seat_FL')
        sp = seat.matrix_world.translation if seat is not None else Vector((0.38, 0.02, 0.64))
        zs = [
            (bmw @ v.co).z for v in body.data.vertices
            if abs((bmw @ v.co).x - sp.x) < 0.22 and abs((bmw @ v.co).y - sp.y) < 0.30 and (bmw @ v.co).z > sp.z + 0.30
        ]
        if zs:
            rz = max(zs)
            print(f'  HEADROOM_CHECK roof_z above Seat_FL = {rz:.4f} m (headroom = {rz - sp.z:.4f} m, must be >= 0.92 m)')

    # Convert ALL 8 double-walled split-edge baseline glass panes into clean SINGLE-SHEET welded manifold glass
    # (every material is doubleSided=true!) BEFORE gentle decimation so Window_FL/FR/RL/RR stay 100% solid
    # edge-to-edge on LOD1 & LOD2 (eliminates double-sheet QEM collapse on LOD2 Window_FL!)
    reclaimed_glass = 0
    glass_specs = (
        ('Windscreen',       lambda n: n.y < -0.05 or n.z > 0.20),
        ('RearWindow',       lambda n: n.y >  0.05 or n.z > 0.20),
        ('Window_FL',        lambda n: n.x >  0.05),
        ('Window_FR',        lambda n: n.x < -0.05),
        ('Window_RL',        lambda n: n.x >  0.05),
        ('Window_RR',        lambda n: n.x < -0.05),
        ('Glass_Quarter_RL', lambda n: n.x >  0.05),
        ('Glass_Quarter_RR', lambda n: n.x < -0.05),
    )
    for gname, keep_fn in glass_specs:
        gob = bpy.data.objects.get(gname)
        if gob is None or gob.type != 'MESH':
            continue
        gme = gob.data; grot = gob.matrix_world.to_3x3()
        before_t = sum(max(0, len(p.vertices) - 2) for p in gme.polygons)
        bm_g = bmesh.new()
        bm_g.from_mesh(gme)
        bm_g.normal_update()
        drop_fs = [f for f in bm_g.faces if not keep_fn((grot @ f.normal).normalized())]
        if drop_fs and len(drop_fs) < len(bm_g.faces) - 4:
            bmesh.ops.delete(bm_g, geom=drop_fs, context='FACES')
            bmesh.ops.delete(bm_g, geom=[v for v in bm_g.verts if not v.link_faces], context='VERTS')
        # Weld split-edge glass facets into ONE watertight curved glass sheet!
        bmesh.ops.remove_doubles(bm_g, verts=list(bm_g.verts), dist=4e-4)
        for f in bm_g.faces:
            f.smooth = True
        bm_g.to_mesh(gme)
        bm_g.free()
        gme.update()
        # Gently decimate interior tris cleanly while preserving outer perimeter!
        CP.decimate_smooth_pane_preserve_boundary(gob, ratio=0.45)
        CP.apply_class_a_normals(gob, crease_deg=60.0)
        after_t = sum(max(0, len(p.vertices) - 2) for p in gob.data.polygons)
        reclaimed_glass += max(0, before_t - after_t)
    reclaimed_bay = 0
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.name.startswith(('Engine_', 'EngineBay_', 'Fan_Rad_', 'FloorPan', 'Cabin_')):
            reclaimed_bay += CP.reclaim_budget_planar(o, angle_deg=6.0, keep_boundaries=False)
    print(f'BUDGET: reclaimed {reclaimed_glass:,} single-sheet manifold glass tris + {reclaimed_bay:,} hidden bay/floor tris')


# ---------------------------------------------------------------------------
# 2. Panoramic SUV Greenhouse: Gloss-Black B & C Pillars, Sleek Single-Loop
#    Chrome Perimeter DLO Surround, Crisp Rubber Seals & Windshield ADAS Frit
# ---------------------------------------------------------------------------

def build_suv_greenhouse_and_dlo(body_bvh, mats, chrome_dlo=True):
    CP.remove_by_prefix(('DLO_', 'Windscreen_Frit'))

    door_objs = [bpy.data.objects.get(n) for n in ('Body', 'Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR')]
    door_bvh = build_body_bvh([o for o in door_objs if o is not None])

    def _window_z_bounds(obj_name, y_lo, y_hi):
        ob = bpy.data.objects.get(obj_name)
        if ob is None or ob.type != 'MESH':
            return 1.13, 1.51
        mw = ob.matrix_world
        zs = [(mw @ v.co).z for v in ob.data.vertices if y_lo <= (mw @ v.co).y <= y_hi]
        if not zs:
            zs = [(mw @ v.co).z for v in ob.data.vertices]
        return min(zs), max(zs)

    zb_fl, zt_fl = _window_z_bounds('Window_FL', 0.05, 0.16)
    zb_rl_f, zt_rl_f = _window_z_bounds('Window_RL', 0.30, 0.42)
    zb_rl_r, zt_rl_r = _window_z_bounds('Window_RL', 1.04, 1.14)
    zb_qt, zt_qt = _window_z_bounds('Glass_Quarter_RL', 1.20, 1.30)

    # 1) Gloss-Black B-Pillar & C-Pillar Appliques (`DLO_PillarGloss` — unites all 3 side windows seamlessly!)
    bm_pg = bmesh.new()

    def _add_pillar_applique(sx, y0_bot, y1_bot, y0_top, y1_top, zb0, zt0, zb1, zt1, ny=4, nz=6, proud=0.0032):
        grid = []
        for iz in range(nz):
            vz = iz / (nz - 1)
            y0 = y0_bot + (y0_top - y0_bot) * vz
            y1 = y1_bot + (y1_top - y1_bot) * vz
            row = []
            for iy in range(ny):
                vy = iy / (ny - 1)
                yy = y0 + (y1 - y0) * vy
                z_lo = zb0 + (zb1 - zb0) * vy
                z_hi = zt0 + (zt1 - zt0) * vy
                zz = z_lo + (z_hi - z_lo) * vz
                h, _, _, _ = door_bvh.ray_cast(Vector((sx * 2.0, yy, zz)), Vector((-sx, 0, 0)), 3.0)
                if h is not None and abs(h.x) > 0.64:
                    xx = sx * (abs(h.x) + proud)
                else:
                    xx = sx * (0.865 - 0.17 * vz)
                row.append(bm_pg.verts.new((xx, yy, zz)))
            grid.append(row)
        for iz in range(nz - 1):
            for iy in range(ny - 1):
                q = (grid[iz][iy], grid[iz][iy + 1], grid[iz + 1][iy + 1], grid[iz + 1][iy])
                if sx < 0:
                    q = tuple(reversed(q))
                try:
                    f = bm_pg.faces.new(q)
                    f.material_index = 0
                    f.smooth = True
                except ValueError:
                    pass

    for sx in (1.0, -1.0):
        # Wide glossy B-pillar bridging Window_FL trailing edge (y=0.148) to Window_RL leading edge (y=0.318)!
        _add_pillar_applique(
            sx, 0.142, 0.322, 0.142, 0.322,
            zb_fl + 0.002, zt_fl - 0.001, zb_rl_f + 0.002, zt_rl_f - 0.001,
            ny=5, nz=6, proud=0.0034
        )
        # Sleek gloss-black C-pillar bridging Window_RL trailing edge (y=1.128) to Glass_Quarter_RL (y=1.214)!
        _add_pillar_applique(
            sx, 1.124, 1.218, 1.124, 1.218,
            zb_rl_r + 0.002, zt_rl_r - 0.001, zb_qt + 0.002, zt_qt - 0.001,
            ny=4, nz=6, proud=0.0034
        )
    bmesh.ops.recalc_face_normals(bm_pg, faces=bm_pg.faces)
    print(f'DLO_PILLAR_GLOSS: built gloss-black SUV B/C pillars ({len(bm_pg.faces)*2} tris)')
    CP.create_mesh_obj('DLO_PillarGloss', bm_pg, [mats['trim_gloss']], smooth_angle_deg=35.0)

    # 2) Sleek Continuous Single-Perimeter Bright Chrome DLO Surround (`DLO_ChromeTrim`) +
    #    Crisp Narrow Inner Black Rubber Weatherstrip (`DLO_RubberSeal`) — ZERO boxy vertical pillar chrome bars!
    def _sample_glass_edge(obs, sx, y_q, top=True):
        best_p = None
        for ob in obs:
            if ob is None or ob.type != 'MESH':
                continue
            mw = ob.matrix_world
            cands = [mw @ v.co for v in ob.data.vertices if abs((mw @ v.co).y - y_q) < 0.055]
            if not cands:
                continue
            p = max(cands, key=lambda v: v.z) if top else min(cands, key=lambda v: v.z)
            if best_p is None or (top and p.z > best_p.z) or (not top and p.z < best_p.z):
                best_p = p
        if best_p is not None:
            return best_p
        # Smooth fallback along B/C pillar gap by interpolating Door/Body surface
        z_est = 1.515 if top else 1.155
        h, _, _, _ = door_bvh.ray_cast(Vector((sx * 2.0, y_q, z_est)), Vector((-sx, 0, 0)), 3.0)
        xx = h.x if (h is not None and abs(h.x) > 0.64) else sx * (0.695 if top else 0.862)
        return Vector((xx, y_q, z_est))

    bm_ch = bmesh.new()
    bm_rub = bmesh.new()

    for side, sx in (('L', 1.0), ('R', -1.0)):
        w_fl = bpy.data.objects.get(f'Window_F{side}')
        w_rl = bpy.data.objects.get(f'Window_R{side}')
        w_qt = bpy.data.objects.get(f'Glass_Quarter_R{side}')
        glass_obs = [w_fl, w_rl, w_qt]

        # Build ONE smooth continuous closed outer perimeter loop around the entire 3-pane greenhouse!
        # Lower beltline: A-pillar front corner (-0.742) -> B-pillar -> C-pillar -> rear quarter corner (+1.462)
        y_belt_samples = [-0.738, -0.58, -0.40, -0.20, 0.00, 0.145, 0.320, 0.56, 0.82, 1.125, 1.215, 1.34, 1.455]
        belt_pts = []
        for yy in y_belt_samples:
            if 0.16 < yy < 0.30:
                p0 = _sample_glass_edge([w_fl], sx, 0.145, top=False)
                p1 = _sample_glass_edge([w_rl], sx, 0.320, top=False)
                t = (yy - 0.145) / (0.320 - 0.145)
                p = p0.lerp(p1, t)
            elif 1.14 < yy < 1.20:
                p0 = _sample_glass_edge([w_rl], sx, 1.125, top=False)
                p1 = _sample_glass_edge([w_qt], sx, 1.215, top=False)
                t = (yy - 1.125) / (1.215 - 1.125)
                p = p0.lerp(p1, t)
            else:
                p = _sample_glass_edge(glass_obs, sx, yy, top=False)
            # Seat cleanly +5 mm proud of body/glass flank so chrome trim catches crisp studio specular!
            h_d, _, _, _ = door_bvh.ray_cast(Vector((sx * 2.0, p.y, p.z - 0.004)), Vector((-sx, 0, 0)), 3.0)
            x_surf = max(abs(p.x), abs(h_d.x) if (h_d is not None and abs(h_d.x) > 0.68) else abs(p.x))
            belt_pts.append(Vector((sx * (x_surf + 0.0045), p.y, p.z - 0.003)))

        # Rear upswept quarter-glass trailing edge (from rear beltline corner up to top-rear D-pillar elbow!)
        rear_edge_pts = []
        if w_qt is not None:
            qmw = w_qt.matrix_world
            qpts = [qmw @ v.co for v in w_qt.data.vertices]
            for kz in range(1, 5):
                vz = kz / 5.0
                z_lo_q = min(p.z for p in qpts)
                z_hi_q = max(p.z for p in qpts)
                zz = z_lo_q + (z_hi_q - z_lo_q) * vz
                band = [p for p in qpts if abs(p.z - zz) < 0.045]
                if band:
                    pm = max(band, key=lambda v: v.y)
                    rear_edge_pts.append(Vector((pm.x + sx * 0.0048, pm.y + 0.004, pm.z)))

        # Upper roofline arch: rear quarter top (+1.455) -> C-pillar -> B-pillar -> A-pillar front corner (-0.738)
        y_top_samples = [1.450, 1.33, 1.215, 1.125, 0.88, 0.62, 0.320, 0.145, -0.05, -0.24, -0.42, -0.58, -0.715]
        top_pts = []
        for yy in y_top_samples:
            if 0.16 < yy < 0.30:
                p0 = _sample_glass_edge([w_fl], sx, 0.145, top=True)
                p1 = _sample_glass_edge([w_rl], sx, 0.320, top=True)
                t = (yy - 0.145) / (0.320 - 0.145)
                p = p0.lerp(p1, t)
            elif 1.14 < yy < 1.20:
                p0 = _sample_glass_edge([w_rl], sx, 1.125, top=True)
                p1 = _sample_glass_edge([w_qt], sx, 1.215, top=True)
                t = (yy - 1.125) / (1.215 - 1.125)
                p = p0.lerp(p1, t)
            else:
                p = _sample_glass_edge(glass_obs, sx, yy, top=True)
            top_pts.append(Vector((p.x + sx * 0.0048, p.y, p.z + 0.004)))

        loop_pts = belt_pts + rear_edge_pts + top_pts
        # Gentle 2-pass smoothing along loop (excluding sharp front-bottom A-pillar corner) so curve is Class-A!
        for _ in range(2):
            sm = [p.copy() for p in loop_pts]
            n_l = len(loop_pts)
            for i in range(1, n_l - 1):
                sm[i] = loop_pts[i - 1] * 0.22 + loop_pts[i] * 0.56 + loop_pts[i + 1] * 0.22
            loop_pts = sm
        loop_closed = loop_pts + [loop_pts[0]]

        # Sleek 6-seg flat-oval bright chrome surround (matching `ref_compactsuv_side.jpg` — slim, crisp, refined!)
        CP.add_tube_along_curve(bm_ch, loop_closed, 0.0062, segs=6, mat_idx=0, cap_ends=False, aspect=(0.55, 1.45))

        # Tight matte-black inner weatherstrip seal tucked right inside the chrome border!
        cen_g = sum(loop_pts, Vector((0, 0, 0))) / len(loop_pts)
        rub_pts = []
        for p in loop_pts:
            d_in = Vector((0.0, cen_g.y - p.y, cen_g.z - p.z))
            if d_in.length > 1e-4:
                d_in.normalize()
            rub_pts.append(p - Vector((sx * 0.0018, 0.0, 0.0)) + d_in * 0.0072)
        rub_closed = rub_pts + [rub_pts[0]]
        CP.add_tube_along_curve(bm_rub, rub_closed, 0.0045, segs=5, mat_idx=0, cap_ends=False, aspect=(0.65, 1.15))

    bmesh.ops.remove_doubles(bm_ch, verts=bm_ch.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_ch, faces=bm_ch.faces)
    n_ch_tris = len(bm_ch.faces) * 2
    dlo_mat = mats['chrome'] if chrome_dlo else mats['trim_black']
    CP.create_mesh_obj('DLO_ChromeTrim', bm_ch, [dlo_mat], smooth_angle_deg=40.0)

    bmesh.ops.remove_doubles(bm_rub, verts=bm_rub.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_rub, faces=bm_rub.faces)
    n_rub_tris = len(bm_rub.faces) * 2
    CP.create_mesh_obj('DLO_RubberSeal', bm_rub, [mats['trim_black']], smooth_angle_deg=35.0)
    print(f'DLO_TRIM: built sleek continuous perimeter DLO ({n_ch_tris}t chrome + {n_rub_tris}t seal)')

    # 3) Windshield top-center ADAS ceramic frit band (`Windscreen_Frit`)
    ws = bpy.data.objects.get('Windscreen')
    if ws is not None:
        ws_bvh = CP.obj_bvh_local(ws)
        mw = ws.matrix_world; inv = mw.inverted()
        bb = [mw @ Vector(c) for c in ws.bound_box]
        y_top = max(p.y for p in bb)
        z_top = max(p.z for p in bb)
        bm_f = bmesh.new()
        frit_rows = []
        for dy_f, hw_f in ((0.008, 0.125), (0.048, 0.112), (0.095, 0.080), (0.120, 0.056)):
            row = []
            yy = y_top - dy_f
            for k in range(7):
                xx = -hw_f + 2.0 * hw_f * (k / 6.0)
                h, _, _, _ = ws_bvh.ray_cast(
                    inv @ Vector((xx, yy, z_top + 0.5)),
                    (inv.to_3x3() @ Vector((0, 0, -1))).normalized(), 1.2
                )
                if h is not None:
                    row.append(bm_f.verts.new((mw @ h) + Vector((0, 0.003, -0.003))))
                else:
                    row.append(bm_f.verts.new(Vector((xx, yy, z_top - 0.015))))
            frit_rows.append(row)
        for ra, rb in zip(frit_rows, frit_rows[1:]):
            for k in range(len(ra) - 1):
                f = bm_f.faces.new((ra[k], ra[k + 1], rb[k + 1], rb[k]))
                f.material_index = 0; f.smooth = True
        bmesh.ops.recalc_face_normals(bm_f, faces=bm_f.faces)
        CP.create_mesh_obj('Windscreen_Frit', bm_f, [mats['trim_black']], smooth_angle_deg=40.0)


# ---------------------------------------------------------------------------
# 3. SUV Protective Cladding: 3-Strip Wide-Lip Wheel-Arch Flares (LOD2-Safe!),
#    Lower Door Cladding + Brushed Satin-Silver Lower Rocker Sill Bar,
#    Low-Profile Satin-Silver Roof Rails, Body-Color Shark Fin & Fuel Cap Seam
# ---------------------------------------------------------------------------

def build_suv_cladding_and_roof_rails(body_bvh, mats, rail_silver=True, silver_sill=True, fin_body_color=True):
    CP.remove_by_prefix((
        'ArchCladding', 'ArchLip_', 'SillCladding', 'SkidPlate_Sill_', 'RoofRail_', 'RoofAntenna', 'FuelFlap_',
    ))

    def _build_suv_arch_flare(tag, sx, ay, az_c, a0_deg, a1_deg, n_arc, band_w_base=0.056, max_r_outer=None):
        """Split each SUV wheel-arch flare cleanly into TWO coordinated parts:
          1) `ArchCladding_<tag>` (kept LOD0/1/2!): SINGLE-STRIP (`1` quad wide!) 36-segment silky smooth
             curved matte-charcoal outer flare band (`72t` LOD0 -> `72t` LOD1 -> **10 smooth circular quads
             (`20t`) on LOD2** sitting `+12..21 mm` proud of Body -> ZERO spiky shards on LOD2!).
          2) `ArchLip_<tag>` (kept LOD0 & LOD1 at `28t`, auto-dropped on LOD2!): rolled inner wheel-well
             return lip + flush outer chamfer bevel meeting the painted fender (`xo - 0.006`) for crisp 3D
             close-up thickness (`c1_close_wheel.png`)!
        """
        angles = [math.radians(a0_deg + (a1_deg - a0_deg) * (i / n_arc)) for i in range(n_arc + 1)]
        raw_r, raw_xr, raw_xo = [], [], []
        is_rear = tag.startswith('R_')
        for ang in angles:
            uy, uz = math.cos(ang), math.sin(ang)
            ang_d = math.degrees(ang)
            found_r = fx_r = fx_o = None
            for k_r in range(85):
                rp = 0.390 + k_r * 0.0024
                zp = max(0.268, az_c + uz * rp)
                # Lower X threshold near curving bumper ends so we capture the REAL narrowing Body flank
                # (instead of falling back to 0.922 and sticking 60 mm out into thin air behind the rear tire!)
                if zp > 0.44:
                    x_th = 0.865
                else:
                    x_th = 0.740
                h, _, _, _ = body_bvh.ray_cast(Vector((sx * 2.0, ay + uy * rp, zp)), Vector((-sx, 0, 0)), 3.0)
                if h is not None and abs(h.x) > x_th:
                    found_r = rp
                    fx_r = abs(h.x)
                    zp_o = max(0.268, az_c + uz * (rp + band_w_base))
                    ho, _, _, _ = body_bvh.ray_cast(Vector((sx * 2.0, ay + uy * (rp + band_w_base), zp_o)), Vector((-sx, 0, 0)), 3.0)
                    fx_o = abs(ho.x) if (ho is not None and abs(ho.x) > x_th - 0.030) else fx_r
                    break
            raw_r.append(found_r)
            raw_xr.append(fx_r)
            raw_xo.append(fx_o)

        # Fill any missed end samples cleanly from nearest valid neighbor (never hardcoded 0.922!)
        for arr, default_v in ((raw_r, 0.445), (raw_xr, 0.880), (raw_xo, 0.875)):
            valid = [i for i, v in enumerate(arr) if v is not None]
            if not valid:
                for i in range(len(arr)):
                    arr[i] = default_v
            else:
                for i in range(len(arr)):
                    if arr[i] is None:
                        ni = min(valid, key=lambda k: abs(k - i))
                        arr[i] = arr[ni]

        sm_r, sm_xr, sm_xo = raw_r[:], raw_xr[:], raw_xo[:]
        for _ in range(7):
            tr, txr, txo = sm_r[:], sm_xr[:], sm_xo[:]
            for i in range(1, n_arc):
                sm_r[i]  = 0.25 * tr[i - 1]  + 0.50 * tr[i]  + 0.25 * tr[i + 1]
                sm_xr[i] = 0.25 * txr[i - 1] + 0.50 * txr[i] + 0.25 * txr[i + 1]
                sm_xo[i] = 0.25 * txo[i - 1] + 0.50 * txo[i] + 0.25 * txo[i + 1]

        bm_band = bmesh.new()
        bm_lip = bmesh.new()
        band_rings = []
        in_lip_rings = []
        out_bev_rings = []
        for i, ang in enumerate(angles):
            uy, uz = math.cos(ang), math.sin(ang)
            ang_d = math.degrees(ang)
            re, xr, xo = sm_r[i], sm_xr[i], sm_xo[i]
            x_env = max(xr, xo)
            band_w = band_w_base
            if max_r_outer is not None and 108.0 <= ang_d <= 178.0:
                band_w = max(0.028, min(band_w, max_r_outer - re))
            # Smoothly hug the curving rear lower bumper tail (`R_L/R` at `ang_d < 22 deg`) so ArchCladding_R
            # flows seamlessly into Diffuser_Face_Housing with ZERO hanging mudflap blade on L0/L1/L2!
            proud_0 = 0.0205
            proud_1 = 0.0170 if not is_rear else 0.0145
            if is_rear and ang_d < 24.0:
                t_tail = _ss(24.0, -4.0, ang_d)
                band_w = band_w * (1.0 - 0.45 * t_tail)
                proud_0 = 0.0195 - 0.0115 * t_tail
                proud_1 = 0.0145 - 0.0085 * t_tail
                # Also gently hug narrowing rear bumper X when sweeping past y=1.74
                x_env = min(x_env, 0.922 - 0.052 * t_tail)

            # Smooth monotonic Z bottom termination (no sharp fold crease at SillCladding junction!)
            def _zcl(zz_raw):
                return max(0.256, zz_raw)

            p_b0 = Vector((sx * (x_env + proud_0), ay + uy * (re - 0.002),  _zcl(az_c + uz * (re - 0.002))))
            p_b1 = Vector((sx * (x_env + proud_1), ay + uy * (re + band_w), _zcl(az_c + uz * (re + band_w))))
            ring_b = [p_b0, p_b1] if sx > 0 else [p_b1, p_b0]
            band_rings.append(ring_b)

            # 2) Rolled inner wheel-well return lip + flush outer chamfer bevel (`ArchLip_<tag>`, LOD0/LOD1!)
            p_in0 = Vector((sx * (min(xr, x_env) - 0.036), ay + uy * (re - 0.024),        _zcl(az_c + uz * (re - 0.024))))
            p_in1 = Vector((sx * (x_env + proud_0 * 0.58), ay + uy * (re - 0.008),        _zcl(az_c + uz * (re - 0.008))))
            r_in = [p_in0, p_in1, p_b0] if sx > 0 else [p_b0, p_in1, p_in0]
            in_lip_rings.append(r_in)

            p_ou1 = Vector((sx * (min(xo, x_env) + 0.0055), ay + uy * (re + band_w + 0.006), _zcl(az_c + uz * (re + band_w + 0.006))))
            p_ou2 = Vector((sx * (min(xo, x_env) - 0.0065), ay + uy * (re + band_w + 0.010), _zcl(az_c + uz * (re + band_w + 0.010))))
            r_ou = [p_b1, p_ou1, p_ou2] if sx > 0 else [p_ou2, p_ou1, p_b1]
            out_bev_rings.append(r_ou)

        # Build open ribbon strip (non-closed Loft!) for `ArchCladding_<tag>` -> exact 2*n_arc = 72 tris on LOD0!
        vb = [[bm_band.verts.new(p) for p in r] for r in band_rings]
        for i in range(len(vb) - 1):
            f = bm_band.faces.new((vb[i][0], vb[i][1], vb[i + 1][1], vb[i + 1][0]))
            f.material_index = 0; f.smooth = True
        bmesh.ops.remove_doubles(bm_band, verts=bm_band.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_band, faces=bm_band.faces)
        ob_b = CP.create_mesh_obj(f'ArchCladding_{tag}', bm_band, [mats['trim_black']], smooth_angle_deg=60.0)
        CP.apply_class_a_normals(ob_b, crease_deg=60.0)

        # Build open rolled inner return & outer chamfer strips on `ArchLip_<tag>` (kept L0 & L1, dropped cleanly on L2!)
        for rset in (in_lip_rings, out_bev_rings):
            vr = [[bm_lip.verts.new(p) for p in r] for r in rset]
            for i in range(len(vr) - 1):
                for j in range(len(vr[0]) - 1):
                    f = bm_lip.faces.new((vr[i][j], vr[i][j + 1], vr[i + 1][j + 1], vr[i + 1][j]))
                    f.material_index = 0; f.smooth = True
        bmesh.ops.remove_doubles(bm_lip, verts=bm_lip.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_lip, faces=bm_lip.faces)
        ob_l = CP.create_mesh_obj(f'ArchLip_{tag}', bm_lip, [mats['trim_black']], smooth_angle_deg=54.0)
        CP.apply_class_a_normals(ob_l, crease_deg=54.0)

    # 1) Silky 36-Segment Front & Rear Matte-Charcoal SUV Wheel-Arch Flares (`ArchCladding_*` + `ArchLip_*`!)
    #    Clean natural bottom sweep angles flush with SillCladding (`z=0.256`) -> ZERO corner fold, ZERO rear mudflap tail!
    for side, sx in (('L', 1.0), ('R', -1.0)):
        _build_suv_arch_flare(f'F_{side}', sx, -1.355, 0.360, -12.0, 189.0, 36, band_w_base=0.056, max_r_outer=None)
        _build_suv_arch_flare(f'R_{side}', sx,  1.325, 0.360,  -6.5, 190.5, 36, band_w_base=0.050, max_r_outer=0.471)

    # 2) Pure Single-Material Matte-Charcoal Rocker Sill (`SillCladding_L/R`, LOD0/1/2 -> spotless 20t LOD2!)
    #    + Smoothly Tapered Brushed Satin-Silver Lower Sill Skid Bar (`SkidPlate_Sill_L/R`, LOD0/1 at 72t!)
    for side, sx in (('L', 1.0), ('R', -1.0)):
        def _sill_x_out(yy):
            h_hi, _, _, _ = body_bvh.ray_cast(Vector((sx * 2.0, yy, 0.348)), Vector((-sx, 0, 0)), 3.0)
            h_lo, _, _, _ = body_bvh.ray_cast(Vector((sx * 2.0, yy, 0.275)), Vector((-sx, 0, 0)), 3.0)
            x_hi = abs(h_hi.x) if (h_hi is not None and abs(h_hi.x) > 0.80) else 0.902
            x_lo = abs(h_lo.x) if (h_lo is not None and abs(h_lo.x) > 0.78) else 0.882
            return x_hi, x_lo, max(x_hi, x_lo) + 0.017

        bm_s = bmesh.new()
        n_y = 16
        rings_s = []
        for k in range(n_y + 1):
            t = k / n_y
            # Extend generously forward to y=-0.928 and aft to y=+0.885 -> overlaps both arch flare ends with ZERO wedge gap!
            yy = -0.928 + (0.885 - (-0.928)) * t
            x_hi, x_lo, x_out = _sill_x_out(yy)
            ring = [
                Vector((sx * (x_hi - 0.010), yy, 0.348)),
                Vector((sx * (x_out + 0.002), yy, 0.342)),
                Vector((sx * (x_out + 0.004), yy, 0.272)),
                Vector((sx * (x_out - 0.016), yy, 0.252)),
                Vector((sx * (x_lo - 0.105),  yy, 0.250)),
            ]
            if sx < 0:
                ring = list(reversed(ring))
            rings_s.append(ring)
        CP.add_loft(bm_s, rings_s, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm_s, verts=bm_s.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_s, faces=bm_s.faces)
        CP.create_mesh_obj(f'SillCladding_{side}', bm_s, [mats['trim_black']], smooth_angle_deg=38.0)

        # Smoothly Tapered Full-Length Brushed Satin-Silver Lower Sill Skid Bar (`SkidPlate_Sill_L/R`, LOD0/1!)
        # Graceful 16 cm ramp taper at BOTH ends in X & Z so it melts flush into SillCladding with ZERO blunt block ends!
        if silver_sill:
            bm_sb = bmesh.new()
            n_bar = 28
            bar_rings = []
            for k in range(n_bar + 1):
                u = k / n_bar
                yy = -0.810 + (0.785 - (-0.810)) * u
                end_t = _ss(0.0, 0.14, u) * _ss(1.0, 0.86, u)
                _, _, x_out = _sill_x_out(yy)
                xm = x_out + 0.002
                pro = 0.0115 * end_t
                z_mid_b = 0.304
                half_h = 0.012 + 0.022 * end_t
                z_top = z_mid_b + half_h
                z_bot = z_mid_b - half_h
                ring = [
                    Vector((sx * (xm - 0.004),                yy, z_top + 0.002)),
                    Vector((sx * (xm + pro * 0.85),           yy, z_top)),
                    Vector((sx * (xm + pro + 0.0025 * end_t), yy, z_mid_b)),
                    Vector((sx * (xm + pro * 0.80),           yy, z_bot)),
                    Vector((sx * (xm - 0.006),                yy, z_bot - 0.002)),
                ]
                if sx < 0:
                    ring = list(reversed(ring))
                bar_rings.append(ring)
            CP.add_loft(bm_sb, bar_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
            bmesh.ops.remove_doubles(bm_sb, verts=bm_sb.verts, dist=1e-5)
            bmesh.ops.recalc_face_normals(bm_sb, faces=bm_sb.faces)
            sb_ob = CP.create_mesh_obj(f'SkidPlate_Sill_{side}', bm_sb, [mats['alloy']], smooth_angle_deg=54.0)
            CP.apply_class_a_normals(sb_ob, crease_deg=54.0)

    # 3) Door-Mounted Matte-Charcoal Lower Protective Cladding (`SillCladding_DoorFL/FR/RL/RR`, LOD0/1/2!)
    #    Sits cleanly right above the satin-silver sill bar (`Z = 0.346..0.420`) with crisp matte contrast!
    for code, sx, y0, y1 in (
        ('FL',  1.0, -0.888,  0.184),
        ('FR', -1.0, -0.888,  0.184),
        ('RL',  1.0,  0.220,  0.858),
        ('RR', -1.0,  0.220,  0.858),
    ):
        d_piv = bpy.data.objects.get(f'Door_{code}')
        p_ob = bpy.data.objects.get(f'Panel_{code}')
        if d_piv is None or p_ob is None:
            continue
        dbvh = build_body_bvh([p_ob])
        bm_dc = bmesh.new()
        n_d = 10
        d_rings = []
        for k in range(n_d + 1):
            t = k / n_d
            yy = y0 + (y1 - y0) * t
            h_top, _, _, _ = dbvh.ray_cast(Vector((sx * 2.0, yy, 0.416)), Vector((-sx, 0, 0)), 3.0)
            h_bot, _, _, _ = dbvh.ray_cast(Vector((sx * 2.0, yy, 0.352)), Vector((-sx, 0, 0)), 3.0)
            xt = abs(h_top.x) if (h_top is not None and abs(h_top.x) > 0.82) else 0.914
            xb = abs(h_bot.x) if (h_bot is not None and abs(h_bot.x) > 0.80) else 0.898
            xo = max(xt, xb) + 0.0085
            ring = [
                Vector((sx * (xt - 0.004), yy, 0.420)),
                Vector((sx * (xt + 0.003), yy, 0.415)),
                Vector((sx * (xo + 0.003), yy, 0.402)),
                Vector((sx * (xo + 0.002), yy, 0.352)),
                Vector((sx * (xb + 0.002), yy, 0.346)),
                Vector((sx * (xb - 0.012), yy, 0.345)),
            ]
            if sx < 0:
                ring = list(reversed(ring))
            d_rings.append(ring)
        CP.add_loft(bm_dc, d_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm_dc, verts=bm_dc.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_dc, faces=bm_dc.faces)
        CP.create_mesh_obj(
            f'SillCladding_Door{code}', bm_dc, [mats['trim_black']],
            parent=d_piv, local_space=False, smooth_angle_deg=34.0
        )

    # 4) Sleek Low-Profile Flush Brushed Satin-Silver SUV Roof Rails (`RoofRail_L/R`, LOD0/1/2!)
    def roof_z_at(sx, x_abs, y):
        h, _, _, _ = body_bvh.ray_cast(Vector((sx * x_abs, y, 2.5)), Vector((0, 0, -1)), 2.0)
        if h is not None and 1.48 < h.z < 1.72:
            return h.z
        return 1.600 - 0.045 * ((y - 0.55) / 0.85) ** 2

    rail_mat = mats['alloy'] if rail_silver else mats['trim_black']
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_rr = bmesh.new()
        # Mats: 0=VehicleTrimBlack (flush matte-charcoal front/rear stanchions & inner shadow groove),
        #       1=VehicleAlloy (sleek brushed satin-silver arched flush SUV rail matching `ref_compactsuv_*.jpg`!)
        x_rail = 0.585
        y_stations = [
            -0.14, -0.04, 0.06, 0.14, 0.32, 0.52, 0.72, 0.92, 1.12, 1.26, 1.34, 1.41, 1.47
        ]
        rail_rings = []
        ring_is_silver = []
        for yy in y_stations:
            rz = roof_z_at(sx, x_rail, yy)
            u = (yy - (-0.14)) / (1.47 - (-0.14))
            if yy <= 0.06:
                t_f = (yy - (-0.14)) / (0.06 - (-0.14))
                s_f = t_f * t_f * (3.0 - 2.0 * t_f)
                z_bot = rz - 0.012
                z_top = rz + 0.012 + 0.032 * s_f
                hw_b, hw_t = 0.022, 0.015
                is_sil = False
            elif yy >= 1.34:
                t_r = (1.47 - yy) / (1.47 - 1.34)
                s_r = t_r * t_r * (3.0 - 2.0 * t_r)
                z_bot = rz - 0.012
                z_top = rz + 0.010 + 0.030 * s_r
                hw_b, hw_t = 0.022, 0.015
                is_sil = False
            else:
                arch = math.sin(math.pi * max(0.0, min(1.0, (yy - 0.06) / (1.34 - 0.06))))
                # Sleek low-profile SUV flush-arch rail with crisp 10-16 mm arch reveal!
                z_bot = rz + 0.008 + 0.010 * arch
                z_top = z_bot + 0.028 + 0.006 * arch
                hw_b, hw_t = 0.0165, 0.0130
                is_sil = True
            xc = sx * (x_rail - 0.014 * ((u - 0.5) * 2.0) ** 2)
            ring = [
                Vector((xc - sx * hw_b,        yy, z_bot)),
                Vector((xc - sx * hw_b * 0.94, yy, z_bot + (z_top - z_bot) * 0.50)),
                Vector((xc - sx * hw_t,        yy, z_top)),
                Vector((xc + sx * hw_t,        yy, z_top)),
                Vector((xc + sx * hw_b * 0.94, yy, z_bot + (z_top - z_bot) * 0.50)),
                Vector((xc + sx * hw_b,        yy, z_bot)),
            ]
            if sx < 0:
                ring = list(reversed(ring))
            rail_rings.append(ring)
            ring_is_silver.append(is_sil)

        v_rings = [[bm_rr.verts.new(p) for p in r] for r in rail_rings]
        n_sec = len(v_rings[0])
        for i in range(len(v_rings) - 1):
            ra, rb = v_rings[i], v_rings[i + 1]
            span_silver = ring_is_silver[i] and ring_is_silver[i + 1]
            for j in range(n_sec):
                j2 = (j + 1) % n_sec
                f = bm_rr.faces.new((ra[j], ra[j2], rb[j2], rb[j]))
                is_bottom = (j == n_sec - 1)
                f.material_index = 1 if (span_silver and not is_bottom) else 0
                f.smooth = True
        bm_rr.faces.new(list(reversed(v_rings[0]))).material_index = 0
        bm_rr.faces.new(v_rings[-1]).material_index = 0
        bmesh.ops.remove_doubles(bm_rr, verts=bm_rr.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_rr, faces=bm_rr.faces)
        CP.create_mesh_obj(f'RoofRail_{side}', bm_rr, [mats['trim_black'], rail_mat], smooth_angle_deg=38.0)

    # 5) Body-Color Sculpted Aerodynamic Shark-Fin Antenna (`RoofAntenna`, matches `ref_compactsuv_rear34/side.jpg`!)
    CP.build_shark_fin_antenna(body_bvh, 1.24, mats, fin_mat=(mats['paint'] if fin_body_color else mats['trim_black']))

    # 6) Subtle Hairline Circular Fuel-Filler Cap Seam on Rear-Left Quarter (`FuelFlap_L`, matches `ref_compactsuv_side/rear34.jpg`!)
    bm_ff = bmesh.new()
    yc_f, zc_f, r_f = 1.475, 0.995, 0.086
    n_ff = 24
    ff_pts = []
    for k in range(n_ff + 1):
        a = 2.0 * math.pi * (k % n_ff) / n_ff
        yy = yc_f + r_f * math.cos(a)
        zz = zc_f + r_f * math.sin(a)
        h_f, _, _, _ = body_bvh.ray_cast(Vector((2.0, yy, zz)), Vector((-1, 0, 0)), 3.0)
        xx = (h_f.x + 0.0014) if (h_f is not None and h_f.x > 0.78) else 0.892
        ff_pts.append(Vector((xx, yy, zz)))
    CP.add_tube_along_curve(bm_ff, ff_pts, 0.0016, segs=5, mat_idx=0, cap_ends=False, aspect=(0.55, 1.0))
    bmesh.ops.remove_doubles(bm_ff, verts=bm_ff.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_ff, faces=bm_ff.faces)
    CP.create_mesh_obj('FuelFlap_L', bm_ff, [mats['void']], smooth_angle_deg=35.0)


# ---------------------------------------------------------------------------
# 4. Commanding SUV Front Fascia: Bright-Chrome-Framed 5-Bar Hexagonal Grille,
#    Seamless Pearl-White Bumper Bridge (`Plate_Front_Housing`), Seated Plate,
#    Angular Matte-Charcoal Corner Fog Pods, Lower Air Dam & Brushed Silver
#    Front Skid Plate (`BumperFront` — 100% LOD0/1/2 Clean!)
# ---------------------------------------------------------------------------

def build_suv_front_fascia(body_bvh, mats, chrome_grille=True, include_emblem=True, silver_skid=True):
    CP.remove_by_prefix((
        'Grille_Front_Grille', 'Grille_Front_Bars', 'Grille_Front_Housing', 'Grille_Front_Assembly',
        'Plate_Front_Housing', 'PlateFront_Frame',
        'Intake_Front_L_Grille', 'Intake_Front_R_Grille', 'Intake_Front_L_Housing', 'Intake_Front_R_Housing',
        'Intake_Lower_Grille', 'Intake_Lower_Bars', 'Intake_Lower_Housing',
        'FogPod_', 'BumperFront', 'SkidPlate_Front',
    ))

    # Measure smooth continuous nose surface Y(x, z) from intact painted cheeks around the cutouts
    def nose_y(x, z):
        ax = abs(x)
        # Fitted smoothly to probed Body nose:
        #   z=0.96: x=0 -> -2.221, x=0.48 -> -2.198, x=0.65 -> -2.141, x=0.78 -> -1.990
        #   z=0.60: x=0.48 -> -2.267, x=0.65 -> -2.254, x=0.78 -> -2.095
        #   z=0.30: x=0 -> -2.196, x=0.48 -> -2.205, x=0.65 -> -2.159, x=0.78 -> -1.823
        z_bulge = -0.072 * math.exp(-((z - 0.62) / 0.25) ** 2)
        y_cen = -2.202 + z_bulge + 0.085 * max(0.0, z - 0.80)
        curve = 0.085 * (ax * ax) + 0.62 * (max(0.0, ax - 0.44) ** 2.15)
        return y_cen + curve

    # ---- A. Bold Hexagonal Bright-Chrome-Framed 5-Bar SUV Grille ----
    #    Fitted DIRECTLY to real probed Body/HoodSkin nose Y (`-2.256` at z=0.68 -> `-2.221` at z=0.905,
    #    nearly flat across |x|<=0.57!) so the bright satin-chrome perimeter surround stands cleanly PROUD
    #    360 deg around -> ZERO top-center notch, ZERO pale backing behind top slat, ZERO outer side slits!
    z_g_bot, z_g_mid, z_g_top = 0.676, 0.858, 0.908

    def grille_y(x, z):
        # Matches real probed Body/HoodSkin nose across x in [-0.58, +0.58], z in [0.67, 0.91]:
        #   z=0.68: -2.256 | z=0.78: -2.240 | z=0.905: -2.220
        t_z = (z - 0.676) / (0.908 - 0.676)
        return -2.256 + 0.036 * t_z + 0.010 * (x * x)

    def grille_hw(z):
        if z >= z_g_mid:
            t = max(0.0, min(1.0, (z - z_g_mid) / (z_g_top - z_g_mid)))
            return 0.576 - 0.018 * t
        if z >= 0.742:
            t = max(0.0, min(1.0, (z - 0.742) / (z_g_mid - 0.742)))
            return 0.556 + (0.576 - 0.556) * t
        t = max(0.0, min(1.0, (z - z_g_bot) / (0.742 - z_g_bot)))
        return 0.456 + (0.556 - 0.456) * t

    def _grille_top_z(x):
        # Smooth gentle curve tracing HoodSkin front lip (`0.910` at x=0 -> `0.896` at x=0.558) -> ZERO notch!
        return 0.908 - 0.014 * ((min(1.0, abs(x) / 0.558)) ** 2.4)

    # Build smooth 48-point explicit clockwise 2D loop
    hex_raw = []
    for k in range(15):
        u = -1.0 + 2.0 * (k / 14.0)
        xx = u * 0.558
        hex_raw.append((xx, _grille_top_z(xx)))
    hex_raw.extend([
        ( 0.576, 0.858), ( 0.576, 0.818), ( 0.570, 0.780), ( 0.556, 0.742),
        ( 0.512, 0.710), ( 0.462, 0.680),
    ])
    for k in range(1, 10):
        u = 1.0 - 2.0 * (k / 10.0)
        hex_raw.append((u * 0.456, z_g_bot))
    hex_raw.extend([
        (-0.462, 0.680), (-0.512, 0.710), (-0.556, 0.742),
        (-0.570, 0.780), (-0.576, 0.818), (-0.576, 0.858),
    ])
    hex_2d = []
    n_hr = len(hex_raw)
    for k in range(n_hr):
        p0 = hex_raw[(k - 1) % n_hr]
        p1 = hex_raw[k]
        p2 = hex_raw[(k + 1) % n_hr]
        hex_2d.append((0.18 * p0[0] + 0.64 * p1[0] + 0.18 * p2[0],
                       0.18 * p0[1] + 0.64 * p1[1] + 0.18 * p2[1]))

    # 1) `Grille_Front_Housing`: opaque `VehicleVoid` backing + proud seamless satin-chrome bezel!
    bm_gh = bmesh.new()
    g_back_rows = []
    for rz in range(6):
        vz = rz / 5.0
        zz = (z_g_bot - 0.010) + ((z_g_top + 0.008) - (z_g_bot - 0.010)) * vz
        hw = grille_hw(min(z_g_top, max(z_g_bot, zz))) + 0.016
        row = []
        for ix in range(9):
            xx = -hw + 2.0 * hw * (ix / 8.0)
            z_cl = min(zz, _grille_top_z(xx) + 0.005)
            # Slightly shallower (`+0.018`) along top row so ZERO HoodSkin edge ever peeks inside dark grille!
            y_bk_off = 0.018 if rz >= 4 else 0.026
            row.append(bm_gh.verts.new((xx, grille_y(xx, z_cl) + y_bk_off, z_cl)))
        g_back_rows.append(row)
    for ra, rb in zip(g_back_rows, g_back_rows[1:]):
        for k in range(len(ra) - 1):
            f = bm_gh.faces.new((ra[k], ra[k + 1], rb[k + 1], rb[k]))
            f.material_index = 0; f.smooth = True

    n_hx = len(hex_2d)
    r_tuck, r_out, r_in, r_back = [], [], [], []
    for k in range(n_hx):
        pp = Vector(hex_2d[(k - 1) % n_hx])
        pc = Vector(hex_2d[k])
        pn = Vector(hex_2d[(k + 1) % n_hx])
        tang = (pn - pp)
        d_in = Vector((tang.y, -tang.x)).normalized() if tang.length > 1e-6 else Vector((0, -1))
        if d_in.dot(Vector((0.0 - pc.x, 0.79 - pc.y))) < 0:
            d_in = -d_in
        px, pz = pc.x, pc.y
        yf = grille_y(px, pz)
        # Generous +18 mm outer flange tucked cleanly into Body, proud `-0.008` chrome rim all 360 deg!
        xo, zo = px - d_in.x * 0.018, pz - d_in.y * 0.018
        xi, zi = px + d_in.x * 0.015, pz + d_in.y * 0.015
        r_tuck.append(bm_gh.verts.new((xo, yf + 0.018, zo)))
        r_out.append(bm_gh.verts.new((px - d_in.x * 0.005, yf - 0.008, pz - d_in.y * 0.005)))
        r_in.append(bm_gh.verts.new((xi, yf - 0.004, zi)))
        r_back.append(bm_gh.verts.new((xi, yf + 0.030, zi)))
    for k in range(n_hx):
        k2 = (k + 1) % n_hx
        for rA, rB, mi in ((r_tuck, r_out, 1), (r_out, r_in, 1), (r_in, r_back, 0)):
            f = bm_gh.faces.new((rA[k], rA[k2], rB[k2], rB[k]))
            f.material_index = mi; f.smooth = True
    bmesh.ops.remove_doubles(bm_gh, verts=bm_gh.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_gh, faces=bm_gh.faces)
    frame_mat = mats['chrome'] if chrome_grille else mats['trim_gloss']
    gh_ob = CP.create_mesh_obj('Grille_Front_Housing', bm_gh, [mats['void'], frame_mat], smooth_angle_deg=44.0)
    CP.apply_class_a_normals(gh_ob, crease_deg=44.0)

    # 2) `Grille_Front_Bars` (LOD0/1 at 140t, dropped on LOD2!): 5 crisp sculpted horizontal bars + 3D diamond crest!
    bm_gb = bmesh.new()
    bar_zs = [0.708, 0.746, 0.784, 0.822, 0.860]
    for zb in bar_zs:
        hw_b = grille_hw(zb) - 0.010
        bar_rings = []
        for k in range(11):
            xx = -hw_b + 2.0 * hw_b * (k / 10.0)
            yy = grille_y(xx, zb)
            bar_rings.append([
                Vector((xx, yy + 0.028, zb + 0.0062)),
                Vector((xx, yy - 0.002, zb + 0.0050)),
                Vector((xx, yy - 0.003, zb - 0.0040)),
                Vector((xx, yy + 0.028, zb - 0.0062)),
            ])
        v_br = [[bm_gb.verts.new(p) for p in r] for r in bar_rings]
        for i in range(len(v_br) - 1):
            ra, rb = v_br[i], v_br[i + 1]
            for j in range(4):
                j2 = (j + 1) % 4
                f = bm_gb.faces.new((ra[j], ra[j2], rb[j2], rb[j]))
                f.material_index = 1 if j == 1 else 0
                f.smooth = False

    # Subtle recessed vertical matte-black grille backing ribs
    for vx in (-0.36, -0.18, 0.0, 0.18, 0.36):
        v_rings = []
        for k in range(5):
            z_hi_v = _grille_top_z(vx) - 0.015
            zz = (z_g_bot + 0.014) + (z_hi_v - (z_g_bot + 0.014)) * (k / 4.0)
            if abs(vx) > grille_hw(zz) - 0.016:
                continue
            yy = grille_y(vx, zz)
            v_rings.append([
                Vector((vx - 0.004, yy + 0.028, zz)),
                Vector((vx - 0.004, yy + 0.014, zz)),
                Vector((vx + 0.004, yy + 0.014, zz)),
                Vector((vx + 0.004, yy + 0.028, zz)),
            ])
        if len(v_rings) >= 2:
            CP.add_loft(bm_gb, v_rings, mat_idx=0, cap_start=False, cap_end=False, smooth=False)

    # Centered solid 4-faceted brushed satin-silver 3D diamond crest (`ref_compactsuv_front34.jpg`!)
    if include_emblem:
        ez = 0.806
        n_em = Vector((0.0, -0.992, 0.125)).normalized()
        c_em = Vector((0.0, grille_y(0.0, ez) - 0.008, ez))
        u_x = Vector((1.0, 0.0, 0.0))
        u_z = u_x.cross(n_em).normalized()
        if u_z.z < 0:
            u_z = -u_z
        rx_f, rz_f = 0.036, 0.052
        d4 = [(0.0, rz_f), (rx_f, 0.0), (0.0, -rz_f), (-rx_f, 0.0)]
        base_b = [c_em + u_x * (px * 1.12) + u_z * (pz * 1.12) - n_em * 0.022 for px, pz in d4]
        base_f = [c_em + u_x * (px * 1.06) + u_z * (pz * 1.06) + n_em * 0.002 for px, pz in d4]
        CP.add_loft(bm_gb, [base_b, base_f], mat_idx=3, cap_start=False, cap_end=False, smooth=False)
        bev_0 = [bm_gb.verts.new(c_em + u_x * (px * 1.00) + u_z * (pz * 1.00) + n_em * 0.0022) for px, pz in d4]
        bev_1 = [bm_gb.verts.new(c_em + u_x * (px * 0.82) + u_z * (pz * 0.82) + n_em * 0.0062) for px, pz in d4]
        v_apex = bm_gb.verts.new(c_em + n_em * 0.0092)
        for k in range(4):
            k2 = (k + 1) % 4
            f1 = bm_gb.faces.new((bev_0[k], bev_0[k2], bev_1[k2], bev_1[k]))
            f1.material_index = 3; f1.smooth = False
            f2 = bm_gb.faces.new((bev_1[k], bev_1[k2], v_apex))
            f2.material_index = 2; f2.smooth = False

    bmesh.ops.remove_doubles(bm_gb, verts=bm_gb.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_gb, faces=bm_gb.faces)
    CP.create_mesh_obj(
        'Grille_Front_Bars', bm_gb,
        [mats['trim_black'], mats['alloy_dark'], mats['alloy'], mats['trim_gloss']],
        smooth_angle_deg=35.0
    )

    # Tuck thin-Z baseline Badge_0 strictly behind opaque Grille_Front_Housing backing
    b0 = bpy.data.objects.get('Badge_0')
    if b0 is not None:
        mw_b0 = b0.matrix_world.copy()
        mw_b0.translation.y += 0.090
        mw_b0.translation.z -= 0.020
        b0.matrix_world = mw_b0
        for p in b0.data.polygons:
            p.use_smooth = False

    # ---- B. Seamless Pearl-White Painted Front Bumper Bridge (`Plate_Front_Housing`, LOD0/1/2!) ----
    #    Gently flattened vertically across plate zone so ALL 4 mitered PlateFront_Frame rails stand
    #    unburied at an exact contract-passing `5.2 mm` proud!
    bm_pfh = bmesh.new()
    h_p_mid1, _, _, _ = body_bvh.ray_cast(Vector((0.36, -3.5, 0.578)), Vector((0, 1, 0)), 2.5)
    h_p_mid2, _, _, _ = body_bvh.ray_cast(Vector((0.48, -3.5, 0.578)), Vector((0, 1, 0)), 2.5)
    if h_p_mid1 is not None and h_p_mid2 is not None:
        cq_m = max(0.0, (h_p_mid2.y - h_p_mid1.y) / (0.48 * 0.48 - 0.36 * 0.36))
        y0_m = h_p_mid1.y - cq_m * (0.36 * 0.36)
    else:
        y0_m, cq_m = -2.268, 0.06
    pfh_rows = []
    for kz in range(7):
        vz = kz / 6.0
        zz = 0.495 + (0.678 - 0.495) * vz
        h_s1, _, _, _ = body_bvh.ray_cast(Vector((0.36, -3.5, zz)), Vector((0, 1, 0)), 2.5)
        h_s2, _, _, _ = body_bvh.ray_cast(Vector((0.48, -3.5, zz)), Vector((0, 1, 0)), 2.5)
        if h_s1 is not None and h_s2 is not None:
            c_q = max(0.0, (h_s2.y - h_s1.y) / (0.48 * 0.48 - 0.36 * 0.36))
            y0_b = h_s1.y - c_q * (0.36 * 0.36)
        else:
            y0_b = nose_y(0.0, zz)
            c_q = 0.085
        # Smoothly flatten vertical belly slightly inside plate Z zone (`0.505..0.650`) so bottom frame rail clears!
        z_flat_w = _ss(0.495, 0.515, zz) * _ss(0.678, 0.655, zz)
        y0_use = y0_b * (1.0 - 0.85 * z_flat_w) + (y0_m + 0.002) * (0.85 * z_flat_w)
        row = []
        for ix in range(11):
            vx = -1.0 + 2.0 * (ix / 10.0)
            xx = vx * 0.320
            edge_tuck = 0.0030 * max(0.0, (abs(vx) - 0.82) / 0.18)
            yy = y0_use + c_q * (xx * xx) + edge_tuck
            row.append(bm_pfh.verts.new((xx, yy, zz)))
        pfh_rows.append(row)
    for ra, rb in zip(pfh_rows, pfh_rows[1:]):
        for k in range(len(ra) - 1):
            f = bm_pfh.faces.new((ra[k], ra[k + 1], rb[k + 1], rb[k]))
            f.material_index = 0; f.smooth = True
    bmesh.ops.remove_doubles(bm_pfh, verts=bm_pfh.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_pfh, faces=bm_pfh.faces)
    pfh_ob = CP.create_mesh_obj('Plate_Front_Housing', bm_pfh, [mats['paint']], smooth_angle_deg=45.0)
    pfh_bvh = build_body_bvh([pfh_ob])

    # Seat `PlateFront` origin at EXACT `5.2 mm` proud of `Plate_Front_Housing` (passes [3.0, 9.0] mm contract!)
    # AND seat `PlateFront_Frame` flush around `PlateFront`'s front rim extending back 4.8 mm -> ZERO burial!
    pf = bpy.data.objects.get('PlateFront')
    if pf is not None:
        bpy.context.view_layer.update()
        pbb = [pf.matrix_world @ Vector(c) for c in pf.bound_box]
        cur_cz = 0.5 * (min(p.z for p in pbb) + max(p.z for p in pbb))
        target_cz = 0.578
        dz_p = target_cz - cur_cz
        h_c, _, _, _ = pfh_bvh.ray_cast(Vector((0.0, -3.5, target_cz)), Vector((0, 1, 0)), 2.5)
        y_center = h_c.y if h_c is not None else -2.268
        mw = pf.matrix_world.copy()
        mw.translation.z += dz_p
        mw.translation.y = y_center - 0.0052
        pf.matrix_world = mw
        bpy.context.view_layer.update()
        pbb2 = [pf.matrix_world @ Vector(c) for c in pf.bound_box]
        px0, px1 = min(p.x for p in pbb2), max(p.x for p in pbb2)
        pz0, pz1 = min(p.z for p in pbb2), max(p.z for p in pbb2)
        py_front = min(p.y for p in pbb2)
        CP.build_mitered_plate_frame('PlateFront_Frame', px0, px1, pz0, pz1, py_front + 0.0046, -1.0, mats['trim_black'], fw=0.0068, depth=0.0052)

    # ---- C. Flush-Recessed Corner Fog-Lamp Pods (`Intake_Front_L/R_Housing` LOD0/1/2 + `FogPod_Optics` LOD0/1) ----
    #    Directly raycasts real Body cheek at EVERY perimeter point so the outer skirt tucks strictly BEHIND Body
    #    (ZERO floating dark stripe on the painted fender!) while the bezel rim sits cleanly proud around the opening
    #    (ZERO white paint cheek peeking inside the fog pod!).
    bm_fog = bmesh.new()
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_ih = bmesh.new()
        def _cheek_y(ax_q, zz_q):
            h_in, _, _, _ = body_bvh.ray_cast(Vector((sx * 0.585, -3.5, max(0.32, min(0.58, zz_q)))), Vector((0, 1, 0)), 2.5)
            h_ou, _, _, _ = body_bvh.ray_cast(Vector((sx * 0.785, -3.5, max(0.32, min(0.58, zz_q)))), Vector((0, 1, 0)), 2.5)
            y_in = h_in.y if (h_in is not None and h_in.y < -2.10) else (-2.220 - 0.18 * max(0.0, zz_q - 0.34))
            y_ou = h_ou.y if (h_ou is not None and h_ou.y < -1.84) else (-1.930 - 0.42 * max(0.0, zz_q - 0.34))
            u = max(0.0, min(1.2, (ax_q - 0.585) / (0.785 - 0.585)))
            return y_in + (y_ou - y_in) * (u ** 1.35)

        def _exact_body_y(px_q, pz_q):
            h_b, _, _, _ = body_bvh.ray_cast(Vector((px_q, -3.5, pz_q)), Vector((0, 1, 0)), 2.5)
            if h_b is not None and h_b.y < -1.72:
                return h_b.y, True
            return _cheek_y(abs(px_q), pz_q), False

        pod_corners = [
            (sx * 0.602, 0.552),  # upper-inner corner
            (sx * 0.770, 0.556),  # swept upper-outer corner (exact flush fit to Body fog cutout!)
            (sx * 0.766, 0.334),  # lower-outer corner following fender sweep
            (sx * 0.604, 0.328),  # lower-inner corner
        ]
        if sx < 0:
            pod_corners = list(reversed(pod_corners))
        p_2d = rounded_poly_2d(pod_corners, fillet=0.018, arc_steps=3, edge_steps=3)[:-1]
        cen_p = Vector((sx * 0.686, 0.442))
        n_p = len(p_2d)

        r_ou, r_pr, r_in, r_bk = [], [], [], []
        for px, pz in p_2d:
            dv = Vector((px - cen_p.x, pz - cen_p.y))
            d_in = (-dv).normalized() if dv.length > 1e-5 else Vector((0, 0))
            px_ou, pz_ou = px - d_in.x * 0.014, pz - d_in.y * 0.014
            px_pr, pz_pr = px - d_in.x * 0.002, pz - d_in.y * 0.002
            px_in, pz_in = px + d_in.x * 0.015, pz + d_in.y * 0.015
            y_ou_b, hit_ou = _exact_body_y(px_ou, pz_ou)
            y_pr_b, hit_pr = _exact_body_y(px_pr, pz_pr)
            y_in_b, hit_in = _exact_body_y(px_in, pz_in)
            # Outer tucked flange sits strictly +20 mm BEHIND real Body surface -> IMPOSSIBLE to poke out on fender!
            y_ou_final = (y_ou_b + 0.020) if hit_ou else (_cheek_y(abs(px_ou), pz_ou) + 0.022)
            # Crisp proud matte-charcoal bezel lip sits -5.5 mm proud of Body edge -> ZERO white cheek sliver inside!
            y_ref_pr = min(y_pr_b, _cheek_y(abs(px_pr), pz_pr)) if hit_pr else _cheek_y(abs(px_pr), pz_pr)
            y_pr_final = y_ref_pr - 0.0055
            # Inner pocket throat also sits cleanly forward of any stray Body corner lip (`min(y_in_b, cheek)`)
            y_in_final = min(y_in_b - 0.002, y_pr_final + 0.010) if hit_in else max(y_in_b + 0.006, y_pr_final + 0.010)
            r_ou.append(bm_ih.verts.new(Vector((px_ou, y_ou_final, pz_ou))))
            r_pr.append(bm_ih.verts.new(Vector((px_pr, y_pr_final, pz_pr))))
            r_in.append(bm_ih.verts.new(Vector((px_in, y_in_final, pz_in))))
            r_bk.append(bm_ih.verts.new(Vector((px_in, max(y_in_final + 0.038, y_pr_final + 0.048), pz_in))))
        for k in range(n_p):
            k2 = (k + 1) % n_p
            for rA, rB, mi in ((r_ou, r_pr, 1), (r_pr, r_in, 1), (r_in, r_bk, 0)):
                f = bm_ih.faces.new((rA[k], rA[k2], rB[k2], rB[k]))
                f.material_index = mi; f.smooth = True
        v_pc = bm_ih.verts.new(Vector((cen_p.x, _cheek_y(abs(cen_p.x), cen_p.y) + 0.046, cen_p.y)))
        for k in range(n_p):
            k2 = (k + 1) % n_p
            f = bm_ih.faces.new((r_bk[k], r_bk[k2], v_pc))
            f.material_index = 0; f.smooth = False
        bmesh.ops.remove_doubles(bm_ih, verts=bm_ih.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_ih, faces=bm_ih.faces)
        ih_ob = CP.create_mesh_obj(f'Intake_Front_{side}_Housing', bm_ih, [mats['void'], mats['trim_black']], smooth_angle_deg=44.0)
        CP.apply_class_a_normals(ih_ob, crease_deg=44.0)

        # Sleek angled matte-charcoal intake divider fin across upper fog-pod pocket
        blade_rings = []
        for k in range(5):
            ax = 0.614 + (0.764 - 0.614) * (k / 4.0)
            zz = 0.492 + 0.026 * (k / 4.0)
            yy = _cheek_y(ax, zz)
            ring = [
                Vector((sx * ax, yy + 0.036, zz + 0.0065)),
                Vector((sx * ax, yy + 0.006, zz + 0.0040)),
                Vector((sx * ax, yy + 0.006, zz - 0.0040)),
                Vector((sx * ax, yy + 0.036, zz - 0.0065)),
            ]
            if sx < 0:
                ring = list(reversed(ring))
            blade_rings.append(ring)
        CP.add_loft(bm_fog, blade_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=False)

        # True 3D Recessed Dark-Gunmetal Circular-Oval Bi-LED Fog Projector seated cleanly inside pocket!
        fx_c, fz_c = 0.684, 0.420
        fy_c = _cheek_y(fx_c, fz_c)
        n_fdir = Vector((sx * 0.28, -0.960, 0.02)).normalized()
        u_fx = Vector((-n_fdir.y, n_fdir.x, 0.0)).normalized()
        u_fz = u_fx.cross(n_fdir).normalized()
        if u_fz.z < 0:
            u_fz = -u_fz
        c_fog = Vector((sx * fx_c, fy_c + 0.020, fz_c))
        rx_fp, rz_fp = 0.030, 0.026
        n_seg = 18
        sh_stations = [
            (1.18, -0.022, 3),  # deep back mount
            (1.08,  0.005, 3),  # crisp gunmetal front rim
            (0.92,  0.003, 4),  # dark gloss inner bevel
            (0.86, -0.018, 4),  # deep dark inner barrel
        ]
        sh_rings = []
        for sc, depth, _ in sh_stations:
            ring = []
            for k in range(n_seg):
                a = 2.0 * math.pi * k / n_seg
                ring.append(bm_fog.verts.new(
                    c_fog + u_fx * (math.cos(a) * rx_fp * sc) + u_fz * (math.sin(a) * rz_fp * sc) + n_fdir * depth
                ))
            sh_rings.append(ring)
        for s_i in range(len(sh_rings) - 1):
            ra, rb = sh_rings[s_i], sh_rings[s_i + 1]
            mi = sh_stations[s_i + 1][2]
            for k in range(n_seg):
                k2 = (k + 1) % n_seg
                f = bm_fog.faces.new((ra[k], ra[k2], rb[k2], rb[k]))
                f.material_index = mi; f.smooth = True
        ref_ring = [bm_fog.verts.new(
            c_fog + u_fx * (math.cos(2.0 * math.pi * k / n_seg) * rx_fp * 0.72) + u_fz * (math.sin(2.0 * math.pi * k / n_seg) * rz_fp * 0.72) - n_fdir * 0.016
        ) for k in range(n_seg)]
        v_ref_c = bm_fog.verts.new(c_fog - n_fdir * 0.008)
        for k in range(n_seg):
            k2 = (k + 1) % n_seg
            f = bm_fog.faces.new((ref_ring[k], ref_ring[k2], v_ref_c))
            f.material_index = 1; f.smooth = True
        dome_r0 = [bm_fog.verts.new(
            c_fog + u_fx * (math.cos(2.0 * math.pi * k / n_seg) * rx_fp * 0.78) + u_fz * (math.sin(2.0 * math.pi * k / n_seg) * rz_fp * 0.78) - n_fdir * 0.003
        ) for k in range(n_seg)]
        dome_r1 = [bm_fog.verts.new(
            c_fog + u_fx * (math.cos(2.0 * math.pi * k / n_seg) * rx_fp * 0.44) + u_fz * (math.sin(2.0 * math.pi * k / n_seg) * rz_fp * 0.44) + n_fdir * 0.003
        ) for k in range(n_seg)]
        v_dome_c = bm_fog.verts.new(c_fog + n_fdir * 0.006)
        for k in range(n_seg):
            k2 = (k + 1) % n_seg
            f1 = bm_fog.faces.new((dome_r0[k], dome_r0[k2], dome_r1[k2], dome_r1[k]))
            f1.material_index = 2; f1.smooth = True
            f2 = bm_fog.faces.new((dome_r1[k], dome_r1[k2], v_dome_c))
            f2.material_index = 2; f2.smooth = True

    bmesh.ops.remove_doubles(bm_fog, verts=bm_fog.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_fog, faces=bm_fog.faces)
    CP.create_mesh_obj(
        'FogPod_Optics', bm_fog,
        [mats['trim_black'], mats['reflector'], mats['head_lens'], mats['alloy_dark'], mats['trim_gloss']],
        smooth_angle_deg=44.0
    )

    # ---- D. Trapezoidal Lower Air Dam (`Intake_Lower_Housing` LOD0/1/2 + `Intake_Lower_Bars` LOD0/1) ----
    bm_il = bmesh.new()
    il_rows = []
    for rz in range(4):
        vz = rz / 3.0
        zz = 0.360 + (0.506 - 0.360) * vz
        hw = 0.610 - 0.035 * vz
        row = [bm_il.verts.new((-hw + 2.0 * hw * (k / 8.0), nose_y(-hw + 2.0 * hw * (k / 8.0), zz) + 0.034, zz)) for k in range(9)]
        il_rows.append(row)
    for ra, rb in zip(il_rows, il_rows[1:]):
        for k in range(len(ra) - 1):
            f = bm_il.faces.new((ra[k], ra[k + 1], rb[k + 1], rb[k]))
            f.material_index = 0; f.smooth = True
    il_corners = [(-0.580, 0.504), (0.580, 0.504), (0.612, 0.362), (-0.612, 0.362)]
    il_2d = rounded_poly_2d(il_corners, fillet=0.018, arc_steps=2, edge_steps=2)[:-1]
    cen_il = Vector((0.0, 0.433))
    r_io, r_ib = [], []
    for px, pz in il_2d:
        dv = Vector((px - cen_il.x, pz - cen_il.y))
        d_in = (-dv).normalized() if dv.length > 1e-5 else Vector((0, 0))
        yf = nose_y(px, pz)
        r_io.append(bm_il.verts.new((px - d_in.x * 0.008, yf - 0.004, pz - d_in.y * 0.008)))
        r_ib.append(bm_il.verts.new((px + d_in.x * 0.010, yf + 0.035, pz + d_in.y * 0.010)))
    for k in range(len(il_2d)):
        k2 = (k + 1) % len(il_2d)
        f = bm_il.faces.new((r_io[k], r_io[k2], r_ib[k2], r_ib[k]))
        f.material_index = 1; f.smooth = True
    bmesh.ops.remove_doubles(bm_il, verts=bm_il.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_il, faces=bm_il.faces)
    CP.create_mesh_obj('Intake_Lower_Housing', bm_il, [mats['void'], mats['trim_black']], smooth_angle_deg=34.0)

    bm_ilb = bmesh.new()
    for zb in (0.405, 0.456):
        hw_b = 0.592 - 0.025 * ((zb - 0.360) / 0.146)
        b_rings = []
        for k in range(9):
            xx = -hw_b + 2.0 * hw_b * (k / 8.0)
            yy = nose_y(xx, zb)
            b_rings.append([
                Vector((xx, yy + 0.030, zb + 0.006)),
                Vector((xx, yy + 0.002, zb + 0.0045)),
                Vector((xx, yy + 0.002, zb - 0.0045)),
                Vector((xx, yy + 0.030, zb - 0.006)),
            ])
        CP.add_loft(bm_ilb, b_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=False)
    for vx in (-0.42, -0.28, -0.14, 0.0, 0.14, 0.28, 0.42):
        v_rings = []
        for zz in (0.370, 0.433, 0.495):
            yy = nose_y(vx, zz)
            v_rings.append([
                Vector((vx - 0.0035, yy + 0.032, zz)),
                Vector((vx - 0.0035, yy + 0.012, zz)),
                Vector((vx + 0.0035, yy + 0.012, zz)),
                Vector((vx + 0.0035, yy + 0.032, zz)),
            ])
        CP.add_loft(bm_ilb, v_rings, mat_idx=0, cap_start=False, cap_end=False, smooth=False)
    bmesh.ops.remove_doubles(bm_ilb, verts=bm_ilb.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_ilb, faces=bm_ilb.faces)
    CP.create_mesh_obj('Intake_Lower_Bars', bm_ilb, [mats['trim_black']], smooth_angle_deg=34.0)

    # ---- E. Silky C2-Continuous Arc-Length Rounded-Rectangle Wraparound Front Lower Bumper (`BumperFront`,
    #         pure single-material `VehicleTrimBlack`, LOD0/1/2 -> ZERO corner wing tabs, `splits_gt25 == 0`!)
    #         + Dedicated Proud Brushed Satin-Silver Front Skid Plate (`SkidPlate_Front`, LOD0/1 at 72t!) ----
    pole_fy = -1.795
    n_fwrap = 48
    hw_f = 0.876
    y_fr = -2.266
    r_fcor = 0.285
    x_fc = hw_f - r_fcor
    y_fc = y_fr + r_fcor
    L_fside = max(0.05, pole_fy - y_fc)
    L_farc = 0.5 * math.pi * r_fcor
    L_ffront = 2.0 * x_fc
    L_ftot = 2.0 * L_fside + 2.0 * L_farc + L_ffront

    f_xy = []
    for i in range(n_fwrap + 1):
        s = L_ftot * (i / n_fwrap)
        if s <= L_fside:
            px, py = -hw_f, pole_fy - s
        elif s <= L_fside + L_farc:
            phi = ((s - L_fside) / L_farc) * (0.5 * math.pi)
            px = -x_fc - r_fcor * math.cos(phi)
            py = y_fc - r_fcor * math.sin(phi)
        elif s <= L_fside + L_farc + L_ffront:
            u_f = ((s - L_fside - L_farc) / L_ffront) * 2.0 - 1.0
            px = u_f * x_fc
            py = y_fr - 0.008 * (1.0 - u_f * u_f)
        elif s <= L_fside + 2.0 * L_farc + L_ffront:
            phi = ((s - L_fside - L_farc - L_ffront) / L_farc) * (0.5 * math.pi)
            px = x_fc + r_fcor * math.sin(phi)
            py = y_fc - r_fcor * math.cos(phi)
        else:
            ds = s - (L_fside + 2.0 * L_farc + L_ffront)
            px, py = hw_f, y_fc + ds
        # Radially clamp smoothly to real Body lower bumper at z=0.38 (skip fog-cutout miss!)
        th_p = math.atan2(px, max(1e-4, pole_fy - py))
        d_rad = Vector((math.sin(th_p), -math.cos(th_p), 0.0))
        r_cur = math.hypot(px, pole_fy - py)
        h_f, _, _, _ = body_bvh.ray_cast(Vector((0.0, pole_fy, 0.38)) + d_rad * 1.45, -d_rad, 1.45)
        if h_f is not None and h_f.y < pole_fy + 0.01:
            r_hit = math.hypot(h_f.x, pole_fy - h_f.y)
            if abs(r_hit - r_cur) < 0.055:
                sc = r_hit / max(1e-5, r_cur)
                px *= sc
                py = pole_fy - (pole_fy - py) * sc
        f_xy.append(Vector((px, py, 0.0)))

    # 6-pass C2 fairing + exact L/R symmetry
    for _ in range(6):
        tmp = [p.copy() for p in f_xy]
        for i in range(1, n_fwrap):
            f_xy[i] = tmp[i - 1] * 0.25 + tmp[i] * 0.50 + tmp[i + 1] * 0.25
    for i in range(n_fwrap // 2 + 1):
        j = n_fwrap - i
        if i == j:
            f_xy[i].x = 0.0
        else:
            ax_m = 0.5 * (abs(f_xy[i].x) + abs(f_xy[j].x))
            y_m = 0.5 * (f_xy[i].y + f_xy[j].y)
            f_xy[i].x, f_xy[i].y = -ax_m, y_m
            f_xy[j].x, f_xy[j].y =  ax_m, y_m

    f_nrm = []
    for i in range(n_fwrap + 1):
        p_prev = f_xy[max(0, i - 1)]
        p_next = f_xy[min(n_fwrap, i + 1)]
        tang = p_next - p_prev
        # Curve runs from -X -> -Y -> +X, so outward horizontal normal is (tang.y, -tang.x)
        n_h = Vector((tang.y, -tang.x, 0.0))
        if n_h.length < 1e-6:
            n_h = Vector((0.0, -1.0, 0.0))
        else:
            n_h.normalize()
        if n_h.dot(Vector((f_xy[i].x, f_xy[i].y - pole_fy, 0.0))) < 0:
            n_h = -n_h
        f_nrm.append(n_h)
    for _ in range(4):
        tn = [n.copy() for n in f_nrm]
        for i in range(1, n_fwrap):
            f_nrm[i] = (tn[i - 1] * 0.25 + tn[i] * 0.50 + tn[i + 1] * 0.25).normalized()

    def _sample_fwrap(x_q):
        """Interpolate exact (p0, n0) on the front half of f_xy/f_nrm for any x_q in [-0.62, +0.62]."""
        best = None
        for i in range(n_fwrap):
            a, b = f_xy[i], f_xy[i + 1]
            if a.y > -2.02 and b.y > -2.02:
                continue
            if (a.x <= x_q <= b.x) or (b.x <= x_q <= a.x):
                dx = b.x - a.x
                t = (x_q - a.x) / dx if abs(dx) > 1e-6 else 0.5
                p = a.lerp(b, t)
                n = f_nrm[i].lerp(f_nrm[i + 1], t).normalized()
                if best is None or p.y < best[0].y:
                    best = (p, n)
        if best is not None:
            return best
        return Vector((x_q, nose_y(x_q, 0.32), 0.0)), Vector((0.0, -1.0, 0.0))

    bm_bf = bmesh.new()
    bf_rings = []
    for i in range(n_fwrap + 1):
        p0 = f_xy[i]
        n0 = f_nrm[i]
        ang_d = math.degrees(math.atan2(abs(p0.x), max(1e-4, pole_fy - p0.y)))
        side_t = _ss(48.0, 88.0, ang_d)
        z_hi = 0.366 + 0.010 * side_t
        z_lo = 0.258 + 0.022 * side_t
        z_mid = 0.5 * (z_hi + z_lo)
        # A flatter section than the first cut's 17 mm roll (it read as a bulbous lip), and the proud
        # faces run down to the body over the last arc length at each side end, so the wrap ends flush
        # at the wheel arch instead of a tab standing out past it.
        u_s = i / n_fwrap
        end_t = _ss(0.0, 0.10, u_s) * _ss(1.0, 0.90, u_s)
        bf_rings.append([
            Vector((p0.x, p0.y, z_hi + 0.003)) - n0 * 0.018,
            Vector((p0.x, p0.y, z_hi))         + n0 * (0.008 * end_t),
            Vector((p0.x, p0.y, z_mid))        + n0 * (0.010 * end_t),
            Vector((p0.x, p0.y, z_lo + 0.014)) + n0 * (0.006 * end_t),
            Vector((p0.x, p0.y, z_lo))         - n0 * 0.010,
            Vector((p0.x, p0.y, z_lo + 0.004)) - n0 * 0.095,
        ])
    CP.add_loft(bm_bf, bf_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
    bmesh.ops.remove_doubles(bm_bf, verts=bm_bf.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_bf, faces=bm_bf.faces)
    bf_ob = CP.create_mesh_obj('BumperFront', bm_bf, [mats['trim_black']], smooth_angle_deg=62.0)
    CP.apply_class_a_normals(bf_ob, crease_deg=62.0)

    # Bold Brushed Satin-Silver Central Front SUV Skid Plate (`SkidPlate_Front`, LOD0/1 at 72t!)
    # Sampled DIRECTLY proud (+12 mm) off `f_xy`/`f_nrm` so it NEVER gets buried behind BumperFront!
    if silver_skid:
        bm_fsk = bmesh.new()
        n_sk = 24
        sk_rings = []
        for i in range(n_sk + 1):
            u = -1.0 + 2.0 * (i / n_sk)
            xx = u * 0.520
            ax = abs(xx)
            edge_t = max(0.0, (ax - 0.395) / 0.125)
            end_w = _ss(0.520, 0.485, ax)
            p0, n0 = _sample_fwrap(xx)
            z_hi = 0.362 - 0.032 * (edge_t ** 1.25)
            z_lo = 0.256 + 0.008 * edge_t
            rib = 0.0032 * math.exp(-((ax - 0.22) / 0.030) ** 2)
            pr_hi = 0.014 + (0.014 + rib) * end_w
            pr_lo = 0.012 + (0.016 + rib) * end_w
            sk_rings.append([
                Vector((p0.x, p0.y, z_hi + 0.003)) + n0 * 0.006,
                Vector((p0.x, p0.y, z_hi))         + n0 * pr_hi,
                Vector((p0.x, p0.y, z_lo + 0.018)) + n0 * pr_lo,
                Vector((p0.x, p0.y, z_lo))         + n0 * (0.006 + 0.008 * end_w),
                Vector((p0.x, p0.y, z_lo + 0.003)) - n0 * 0.075,
            ])
        CP.add_loft(bm_fsk, sk_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm_fsk, verts=bm_fsk.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_fsk, faces=bm_fsk.faces)
        fsk_ob = CP.create_mesh_obj('SkidPlate_Front', bm_fsk, [mats['alloy']], smooth_angle_deg=42.0)
        CP.apply_class_a_normals(fsk_ob, crease_deg=42.0)


# ---------------------------------------------------------------------------
# 5. SUV Rear Spoiler + Rear-Glass Side Winglets (`HatchSpoiler`, LOD0/1/2!) +
#    Single Hooded Aft-Only `Lamp_CHMSL` + Tucked Rear Wiper
# ---------------------------------------------------------------------------

def build_suv_rear_spoiler(trunk_pivot, body_bvh, mats):
    CP.remove_by_prefix(('Spoiler', 'HatchSpoiler', 'Lamp_CHMSL'))

    def _roof_edge(x):
        h, _, _, _ = body_bvh.ray_cast(Vector((x, 1.48, 2.5)), Vector((0, 0, -1)), 1.5)
        return h.z if (h is not None and 1.50 < h.z < 1.70) else (1.608 - 0.14 * x * x)

    # Integrated glossy pearl-white roof-edge SUV tailgate spoiler + matte-charcoal rear-glass side aero winglets!
    bm_sp = bmesh.new()
    # Mats: 0=VehiclePaint (body-color upper spoiler shell), 1=VehicleTrimBlack (matte underside & vertical side winglets!)
    n_x = 16
    sp_rings = []
    for i in range(n_x + 1):
        u = -1.0 + 2.0 * (i / n_x)
        xx = u * 0.625
        rz = _roof_edge(xx)
        drop_x = 0.026 * (u * u)
        y_le = 1.430 + 0.052 * (u * u)
        y_te = 1.725 - 0.022 * (u * u)
        z_top = rz + 0.015 - drop_x
        z_te = rz - 0.008 - drop_x
        z_bot = rz - 0.044 - drop_x
        sp_rings.append([
            Vector((xx, y_le,         z_top - 0.014)),
            Vector((xx, y_le + 0.04,  z_top)),
            Vector((xx, y_te,         z_te + 0.006)),
            Vector((xx, y_te + 0.008, z_te - 0.005)),
            Vector((xx, y_le + 0.05,  z_bot)),
        ])
    v_sp = [[bm_sp.verts.new(p) for p in r] for r in sp_rings]
    n_p = len(v_sp[0])
    for i in range(len(v_sp) - 1):
        ra, rb = v_sp[i], v_sp[i + 1]
        for j in range(n_p):
            j2 = (j + 1) % n_p
            f = bm_sp.faces.new((ra[j], ra[j2], rb[j2], rb[j]))
            f.material_index = 1 if j in (3, 4) else 0
            f.smooth = True
    bm_sp.faces.new(list(reversed(v_sp[0]))).material_index = 1
    bm_sp.faces.new(v_sp[-1]).material_index = 1

    # Gloss/Matte-black vertical rear-glass side aero winglets hugging RearWindow cleanly flush to bottom seal!
    rw = bpy.data.objects.get('RearWindow')
    rw_bvh = CP.obj_bvh_local(rw) if rw is not None else None
    rw_mw = rw.matrix_world if rw is not None else Matrix.Identity(4)
    rw_inv = rw_mw.inverted()
    for sx in (1.0, -1.0):
        w_rings = []
        for k in range(6):
            t = k / 5.0
            zz = 1.535 - 0.315 * t
            yy_g = 1.675 + 0.370 * t
            xx_in = sx * (0.578 + 0.012 * t)
            xx_ou = sx * (0.614 + 0.014 * t)
            if rw_bvh is not None:
                h_r, _, _, _ = rw_bvh.ray_cast(
                    rw_inv @ Vector((sx * 0.56, 3.0, zz)),
                    (rw_inv.to_3x3() @ Vector((0, -1, 0))).normalized(), 2.5
                )
                if h_r is not None:
                    yy_g = (rw_mw @ h_r).y
            ext = 0.018 * ((1.0 - t) ** 1.35)
            ring = [
                Vector((xx_in, yy_g - 0.014, zz)),
                Vector((xx_ou, yy_g - 0.011, zz)),
                Vector((xx_ou, yy_g + ext,   zz)),
                Vector((xx_in, yy_g + ext * 0.60, zz)),
            ]
            if sx < 0:
                ring = list(reversed(ring))
            w_rings.append(ring)
        CP.add_loft(bm_sp, w_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=True)

    bmesh.ops.remove_doubles(bm_sp, verts=bm_sp.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_sp, faces=bm_sp.faces)
    CP.create_mesh_obj(
        'HatchSpoiler', bm_sp, [mats['paint'], mats['trim_black']],
        parent=trunk_pivot, local_space=False, smooth_angle_deg=42.0
    )

    # Single hooded ruby-red LED `Lamp_CHMSL`: ONLY aft-facing (+Y) optical strip emits red (ZERO RearWindow glare!)
    bm_ch = bmesh.new()
    rz0 = _roof_edge(0.0)
    z_c = rz0 - 0.026
    y_c = 1.712
    ch_rings = []
    for xx in (-0.160, 0.0, 0.160):
        ch_rings.append([
            Vector((xx, y_c - 0.020, z_c + 0.0075)),
            Vector((xx, y_c + 0.005, z_c + 0.0045)),
            Vector((xx, y_c + 0.005, z_c - 0.0045)),
            Vector((xx, y_c - 0.020, z_c - 0.0075)),
        ])
    v_ch = [[bm_ch.verts.new(p) for p in r] for r in ch_rings]
    for i in range(len(v_ch) - 1):
        ra, rb = v_ch[i], v_ch[i + 1]
        for j in range(4):
            j2 = (j + 1) % 4
            f = bm_ch.faces.new((ra[j], ra[j2], rb[j2], rb[j]))
            f.material_index = 0 if j == 1 else 1
            f.smooth = False
    bm_ch.faces.new(list(reversed(v_ch[0]))).material_index = 1
    bm_ch.faces.new(v_ch[-1]).material_index = 1
    bmesh.ops.remove_doubles(bm_ch, verts=bm_ch.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_ch, faces=bm_ch.faces)
    CP.create_mesh_obj(
        'Lamp_CHMSL', bm_ch, [mats['tail_emit'], mats['trim_black']],
        parent=trunk_pivot, local_space=False, smooth_angle_deg=35.0
    )


# ---------------------------------------------------------------------------
# 6. Deep Crimson-Ruby Crystal 3D LED Wrap-Around SUV Taillights (LOD0/1/2 Safe!)
# ---------------------------------------------------------------------------

def build_suv_taillights(trunk_pivot, mats):
    """Upgrade baseline Lamp_Tail_L/R + Lamp_TailInner_L/R into rich deep crimson-ruby crystal
    3D LED SUV taillights with aligned blades across the X=0.625 tailgate seam, strictly keeping
    `_Housing` behind `_Optics` so LOD1/LOD2 never pull grey/black plates over the red LEDs!
    """
    CP.remove_by_prefix((
        'Lamp_Tail_L_Bar', 'Lamp_Tail_L_Strip', 'Lamp_Tail_L_Optics', 'Lamp_Tail_L_Divider',
        'Lamp_Tail_R_Bar', 'Lamp_Tail_R_Strip', 'Lamp_Tail_R_Optics', 'Lamp_Tail_R_Divider',
        'Lamp_TailInner_L_Bar', 'Lamp_TailInner_L_Strip', 'Lamp_TailInner_L_Optics', 'Lamp_TailInner_L_Divider',
        'Lamp_TailInner_R_Bar', 'Lamp_TailInner_R_Strip', 'Lamp_TailInner_R_Optics', 'Lamp_TailInner_R_Divider',
    ))

    for side, sx in (('L', 1.0), ('R', -1.0)):
        out_l = bpy.data.objects.get(f'Lamp_Tail_{side}')
        out_h = bpy.data.objects.get(f'Lamp_Tail_{side}_Housing')
        in_l = bpy.data.objects.get(f'Lamp_TailInner_{side}')
        in_h = bpy.data.objects.get(f'Lamp_TailInner_{side}_Housing')

        # 1) Polish & smoothly crown outer & inner ruby crystal lenses (+4.2 mm proud, ZERO destructive border cuts!)
        #    Bake smooth rear-facing polycarbonate lens normals (clamping wild n.z > 0.36 upper mirror-shelf facets
        #    down to <= 0.32 so overhead studio softboxes read as glossy red crystal sheen, NOT an opaque white slab!)
        for lo in (out_l, in_l):
            if lo is None:
                continue
            me = lo.data; mw = lo.matrix_world; inv = mw.inverted(); rot = mw.to_3x3(); rot_inv = rot.transposed()
            bm = bmesh.new()
            bm.from_mesh(me)
            bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=2e-4)
            bm.normal_update()
            for v in bm.verts:
                w = mw @ v.co
                n = (rot @ v.normal).normalized()
                if n.y < -0.20 and n.x * sx < 0.0:
                    n = -n
                push = 0.0022 if v.is_boundary else 0.0044
                v.co = inv @ (w + n * push)
            for f in bm.faces:
                f.smooth = True
            bm.to_mesh(me)
            bm.free()
            me.update()
            lo.data.materials.clear()
            lo.data.materials.append(mats['tail_lens'])
            CP.apply_class_a_normals(lo, crease_deg=75.0)
            # Smoothly clamp upward mirror-shelf normals on the ruby lens so it NEVER blows out pure white under key lights!
            cn_l = me.corner_normals
            clamped_ns = []
            for li in range(len(me.loops)):
                nw = (rot @ Vector(cn_l[li].vector))
                if nw.length_squared > 1e-10:
                    nw.normalize()
                    if nw.z > 0.32:
                        h_len = math.hypot(nw.x, nw.y)
                        if h_len > 0.12:
                            sc_h = math.sqrt(1.0 - 0.32 * 0.32) / h_len
                            nw = Vector((nw.x * sc_h, nw.y * sc_h, 0.32)).normalized()
                    clamped_ns.append(tuple((rot_inv @ nw).normalized()))
                else:
                    clamped_ns.append((0.0, 1.0, 0.0))
            me.normals_split_custom_set(clamped_ns)
            me.update()

        # 2) Push `_Housing` gently behind `_Optics` (-8.5 mm along -Y & -6.5 mm inboard) in deep matte black!
        for ho in (out_h, in_h):
            if ho is None:
                continue
            me = ho.data; mw = ho.matrix_world; inv = mw.inverted()
            for v in me.vertices:
                w = mw @ v.co
                w.y -= 0.0085
                if abs(w.x) > 0.72:
                    w.x -= sx * 0.0065
                v.co = inv @ w
            me.update()
            ho.data.materials.clear()
            ho.data.materials.append(mats['trim_black'])

        # 3) Build aligned, sculpted 3D LED optics strictly inside the real lenses (`Lamp_Tail_L/R_Optics` +
        #    `Lamp_TailInner_L/R_Optics`), plus matte-charcoal upper chamber backing (NOT mirror-glossy!)
        #    + rich upper ruby crystal LED signature blade on `_Divider`!
        if out_l is not None:
            CP.build_photoreal_taillamp(side, sx, out_l, out_h, in_l, in_h, trunk_pivot, mats)

            for lo_d, par_d, dnm in (
                (out_l, None,        f'Lamp_Tail_{side}_Divider'),
                (in_l,  trunk_pivot, f'Lamp_TailInner_{side}_Divider'),
            ):
                if lo_d is None:
                    continue
                lbvh = CP.obj_bvh_local(lo_d)
                lmw = lo_d.matrix_world; linv = lmw.inverted()
                bb = [lmw @ Vector(c) for c in lo_d.bound_box]
                x0 = min(abs(p.x) for p in bb) + 0.010
                x1 = max(abs(p.x) for p in bb) - 0.018
                z0_l = min(p.z for p in bb)
                z1_l = max(p.z for p in bb)
                zh = z1_l - z0_l
                y_max_l = max(p.y for p in bb)
                bm_div = bmesh.new()
                # Mats: 0=VehicleTrimBlack (matte anti-glare upper chamber backing & divider!),
                #       1=VehicleTaillamp (rich full-width upper ruby crystal LED signature blade!)
                mask_rows = []
                for rz in range(4):
                    vz = rz / 3.0
                    zz = z0_l + zh * (0.58 + 0.34 * vz)
                    row = []
                    for k in range(7):
                        ax = x0 + (x1 - x0) * (k / 6.0)
                        h, _, _, _ = lbvh.ray_cast(
                            linv @ Vector((sx * ax, y_max_l + 0.4, zz)),
                            (linv.to_3x3() @ Vector((0, -1, 0))).normalized(), 1.2
                        )
                        if h is not None:
                            wp = lmw @ h
                            row.append(bm_div.verts.new(Vector((wp.x, wp.y - 0.010, zz))))
                        else:
                            row.append(None)
                    if all(v is not None for v in row):
                        mask_rows.append(row)
                for ra, rb in zip(mask_rows, mask_rows[1:]):
                    for k in range(len(ra) - 1):
                        q = (ra[k], ra[k + 1], rb[k + 1], rb[k])
                        if sx < 0:
                            q = tuple(reversed(q))
                        f = bm_div.faces.new(q)
                        f.material_index = 0; f.smooth = True

                for z_frac, rad, mat_i, y_ins in ((0.79, 0.0055, 1, 0.011), (0.36, 0.0028, 0, 0.012)):
                    z_bar = z0_l + zh * z_frac
                    pts_b = []
                    for k in range(7):
                        ax = x0 + 0.004 + (x1 - x0 - 0.008) * (k / 6.0)
                        h, _, _, _ = lbvh.ray_cast(
                            linv @ Vector((sx * ax, y_max_l + 0.4, z_bar)),
                            (linv.to_3x3() @ Vector((0, -1, 0))).normalized(), 1.2
                        )
                        if h is not None:
                            wp = lmw @ h
                            pts_b.append(Vector((wp.x, wp.y - y_ins, z_bar)))
                    if len(pts_b) >= 2:
                        CP.add_tube_along_curve(bm_div, pts_b, rad, segs=5, mat_idx=mat_i, aspect=(0.65, 1.35))

                if len(bm_div.faces) > 0:
                    bmesh.ops.recalc_face_normals(bm_div, faces=bm_div.faces)
                    CP.create_mesh_obj(
                        dnm, bm_div, [mats['trim_black'], mats['tail_emit']],
                        parent=par_d, local_space=False, smooth_angle_deg=38.0
                    )
                else:
                    bm_div.free()


# ---------------------------------------------------------------------------
# 7. SUV Rear Fascia: Clean Pearl-White Tailgate License-Plate Cove, Seated
#    `PlateRear`, 3D Satin-Silver Tailgate Diamond Crest, Slim Corner Ruby
#    Reflectors, Continuous Matte-Charcoal Lower Rear Bumper Cladding, Brushed
#    Satin-Silver Rear Skid Plate & Sculpted Quad Chrome Trapezoidal Exhausts!
# ---------------------------------------------------------------------------

def build_suv_rear_fascia(body_bvh, trunk_pivot, mats, include_emblem=True, silver_skid=True):
    CP.remove_by_prefix((
        'Plate_Rear_Housing', 'PlateRear_Frame', 'PlateRear_Lamps',
        'Trunk_EmblemAndTrim', 'RearReflector_',
        'Diffuser_Face_Housing', 'SkidPlate_Rear', 'Exhaust_L', 'Exhaust_R',
    ))

    def rear_y(x, z):
        h, _, _, _ = body_bvh.ray_cast(Vector((x, 3.5, z)), Vector((0, -1, 0)), 2.5)
        if h is not None and h.y > 1.75:
            return h.y
        return 2.265 - 0.145 * (x * x) - 0.25 * (max(0.0, abs(x) - 0.62) ** 2.0)

    def smooth_bumper_y(x, z):
        y1 = 0.5 * (rear_y(0.28, z) + rear_y(-0.28, z))
        y2 = 0.5 * (rear_y(0.64, z) + rear_y(-0.64, z))
        c_q = max(0.0, (y1 - y2) / (0.64 * 0.64 - 0.28 * 0.28))
        y0 = y1 + c_q * (0.28 * 0.28)
        return y0 - c_q * (x * x)

    # ---- A. Clean Sculpted Pearl-White Tailgate Plate Cove (`Plate_Rear_Housing`, parented to `Trunk`, LOD0/1/2!) ----
    #    Eliminates ugly baseline black sticker rectangle and gently clears TrunkSkin's raw bottom/top cutout edges
    #    so ALL 4 mitered PlateRear_Frame rails sit 100% crisp & unburied inside a real sculpted trapezoidal cove
    #    with overhanging upper brow hiding PlateRear_Lamps cleanly underneath!
    tskin = bpy.data.objects.get('TrunkSkin')
    if tskin is not None and tskin.type == 'MESH':
        tme = tskin.data; tmw = tskin.matrix_world; tinv = tmw.inverted()
        for v in tme.vertices:
            w = tmw @ v.co
            if abs(w.x) < 0.278 and 0.716 < w.z < 0.902 and w.y > 2.185:
                wx = _ss(0.278, 0.242, abs(w.x))
                wz = _ss(0.716, 0.735, w.z) * _ss(0.902, 0.882, w.z)
                wt = wx * wz
                if wt > 1e-4:
                    # Gently push raw TrunkSkin cutout edges back behind our clean sculpted cove floor (`2.196`)!
                    w.y = w.y * (1.0 - wt) + min(w.y, 2.192) * wt
                    v.co = tinv @ w
        tme.update()
    tbvh = build_body_bvh([tskin]) if tskin is not None else body_bvh

    bm_prh = bmesh.new()
    # Mats: 0=VehiclePaint (crisp, softly shadowed trapezoidal tailgate plate cove with angled upper brow!)
    h_sc, _, _, _ = tbvh.ray_cast(Vector((0.35, 3.5, 0.806)), Vector((0, -1, 0)), 2.5)
    y_cove_ref = h_sc.y if h_sc is not None else 2.208
    prh_rows = []
    # Smooth Z stations: flush bottom lip (0.714) -> flat vertical cove floor (0.728..0.896) -> proud upper brow (0.916)!
    z_prof = [
        (0.714, 0.00, 0.000),  # flush bottom lip
        (0.728, 1.00, 0.000),  # bottom bevel into vertical floor
        (0.772, 1.00, 0.000),  # flat vertical plate mounting floor
        (0.818, 1.00, 0.000),  # flat vertical plate mounting floor
        (0.864, 1.00, 0.000),  # flat vertical plate mounting floor
        (0.896, 1.00, 0.000),  # deep recessed top corner under overhanging brow!
        (0.906, 0.15, 0.006),  # overhanging upper brow crest (shields PlateRear_Lamps cleanly underneath!)
        (0.918, 0.00, 0.001),  # blends flush back into TrunkSkin above cove!
    ]
    for zz, z_in, z_brow in z_prof:
        h_s, _, _, _ = tbvh.ray_cast(Vector((0.35, 3.5, zz)), Vector((0, -1, 0)), 2.5)
        y_edge = h_s.y if h_s is not None else y_cove_ref
        vz = (zz - 0.714) / (0.918 - 0.714)
        hw_z = 0.264 + 0.044 * vz
        row = []
        for ix in range(13):
            vx = -1.0 + 2.0 * (ix / 12.0)
            xx = vx * hw_z
            in_x = _ss(0.96, 0.76, abs(vx))
            w_in = in_x * z_in
            y_flush = y_edge + 0.0015 + z_brow * in_x - 0.015 * (xx * xx)
            # Flat vertical recessed cove floor (`-9.5 mm`) strictly in front of tucked TrunkSkin cutout (`2.192`)!
            y_flat = (y_cove_ref - 0.0095) - 0.004 * (xx * xx)
            yy = y_flush * (1.0 - w_in) + y_flat * w_in
            row.append(bm_prh.verts.new((xx, yy, zz)))
        prh_rows.append(row)
    for ra, rb in zip(prh_rows, prh_rows[1:]):
        for k in range(len(ra) - 1):
            f = bm_prh.faces.new((ra[k], ra[k + 1], rb[k + 1], rb[k]))
            f.material_index = 0; f.smooth = True
    bmesh.ops.remove_doubles(bm_prh, verts=bm_prh.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_prh, faces=bm_prh.faces)
    prh_new = CP.create_mesh_obj(
        'Plate_Rear_Housing', bm_prh, [mats['paint']],
        parent=trunk_pivot, local_space=False, smooth_angle_deg=45.0
    )
    prh_bvh = build_body_bvh([prh_new])

    # Seat `PlateRear` origin at EXACT `5.2 mm` proud on flat vertical cove floor (passes [3.0, 9.0] mm contract!)
    # AND seat `PlateRear_Frame` flush around ALL 4 sides of PlateRear -> ZERO top/bottom bar burial!
    pr = bpy.data.objects.get('PlateRear')
    if pr is not None:
        bpy.context.view_layer.update()
        rbb = [pr.matrix_world @ Vector(c) for c in pr.bound_box]
        rz_c = 0.5 * (min(p.z for p in rbb) + max(p.z for p in rbb))
        target_rz = 0.806
        dz_r = target_rz - rz_c
        h_pr, _, _, _ = prh_bvh.ray_cast(Vector((0.0, 3.5, target_rz)), Vector((0, -1, 0)), 2.5)
        y_pr = h_pr.y if h_pr is not None else (y_cove_ref - 0.0095)
        mw_r = pr.matrix_world.copy()
        mw_r.translation.z += dz_r
        mw_r.translation.y = y_pr + 0.0052
        pr.matrix_world = mw_r
        bpy.context.view_layer.update()
        rbb2 = [pr.matrix_world @ Vector(c) for c in pr.bound_box]
        rx0, rx1 = min(p.x for p in rbb2), max(p.x for p in rbb2)
        rz0, rz1 = min(p.z for p in rbb2), max(p.z for p in rbb2)
        ry_front = max(p.y for p in rbb2)
        CP.build_mitered_plate_frame('PlateRear_Frame', rx0, rx1, rz0, rz1, ry_front - 0.0046, +1.0, mats['trim_black'], fw=0.0066, depth=0.0052)

        # Twin discreet overhead license-plate lamps tucked STRICTLY UNDERNEATH the overhanging painted upper brow
        # (`y <= y_pr + 0.007`, well behind the `y_edge + 0.006` brow -> NEVER pokes onto the flat painted tailgate!)
        bm_pl = bmesh.new()
        z_lamp_lo, z_lamp_hi = 0.892, 0.899
        for lx in (-0.072, 0.072):
            l_rings = [
                [Vector((lx - 0.014, y_pr - 0.001, z_lamp_lo)), Vector((lx - 0.014, y_pr + 0.0065, z_lamp_lo)),
                 Vector((lx - 0.014, y_pr + 0.0065, z_lamp_hi)), Vector((lx - 0.014, y_pr - 0.001, z_lamp_hi))],
                [Vector((lx + 0.014, y_pr - 0.001, z_lamp_lo)), Vector((lx + 0.014, y_pr + 0.0065, z_lamp_lo)),
                 Vector((lx + 0.014, y_pr + 0.0065, z_lamp_hi)), Vector((lx + 0.014, y_pr - 0.001, z_lamp_hi))],
            ]
            CP.add_loft(bm_pl, l_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=False)
        bmesh.ops.recalc_face_normals(bm_pl, faces=bm_pl.faces)
        CP.create_mesh_obj(
            'PlateRear_Lamps', bm_pl, [mats['trim_black']],
            parent=trunk_pivot, local_space=False, smooth_angle_deg=35.0
        )

    # ---- B. Solid 4-Faceted Brushed Satin-Silver 3D Diamond Tailgate Crest (`Trunk_EmblemAndTrim`!) ----
    if include_emblem:
        ez = 1.005
        h_e, _, _, _ = tbvh.ray_cast(Vector((0.0, 3.5, ez)), Vector((0, -1, 0)), 2.5)
        h_top, _, _, _ = tbvh.ray_cast(Vector((0.0, 3.5, ez + 0.044)), Vector((0, -1, 0)), 2.5)
        h_bot, _, _, _ = tbvh.ray_cast(Vector((0.0, 3.5, ez - 0.044)), Vector((0, -1, 0)), 2.5)
        ux_t = Vector((1.0, 0.0, 0.0))
        if h_top is not None and h_bot is not None and (h_top - h_bot).length > 1e-4:
            uz_t = (h_top - h_bot).normalized()
            n_e = ux_t.cross(uz_t).normalized()
            if n_e.y < 0:
                n_e = -n_e
            p_mid = 0.5 * (h_top + h_bot)
            c_te = Vector((0.0, max(h_e.y if h_e is not None else p_mid.y, p_mid.y), ez)) + n_e * 0.0022
        else:
            n_e = Vector((0.0, 0.99, 0.14)).normalized()
            uz_t = n_e.cross(ux_t).normalized()
            if uz_t.z < 0:
                uz_t = -uz_t
            c_te = Vector((0.0, 2.212, ez))
        rx_r, rz_r = 0.032, 0.046
        d4_r = [(0.0, rz_r), (rx_r, 0.0), (0.0, -rz_r), (-rx_r, 0.0)]
        bm_tr = bmesh.new()
        bk_rb = [c_te + ux_t * (px * 1.06) + uz_t * (pz * 1.06) - n_e * 0.0035 for px, pz in d4_r]
        bk_rf = [c_te + ux_t * (px * 1.02) + uz_t * (pz * 1.02) + n_e * 0.0014 for px, pz in d4_r]
        CP.add_loft(bm_tr, [bk_rb, bk_rf], mat_idx=0, cap_start=False, cap_end=False, smooth=False)
        rb_0 = [bm_tr.verts.new(c_te + ux_t * (px * 1.00) + uz_t * (pz * 1.00) + n_e * 0.0014) for px, pz in d4_r]
        rb_1 = [bm_tr.verts.new(c_te + ux_t * (px * 0.80) + uz_t * (pz * 0.80) + n_e * 0.0048) for px, pz in d4_r]
        v_apex_r = bm_tr.verts.new(c_te + n_e * 0.0070)
        for k in range(4):
            k2 = (k + 1) % 4
            f1 = bm_tr.faces.new((rb_0[k], rb_0[k2], rb_1[k2], rb_1[k]))
            f1.material_index = 0; f1.smooth = False
            f2 = bm_tr.faces.new((rb_1[k], rb_1[k2], v_apex_r))
            f2.material_index = 1; f2.smooth = False
        bmesh.ops.remove_doubles(bm_tr, verts=bm_tr.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_tr, faces=bm_tr.faces)
        CP.create_mesh_obj(
            'Trunk_EmblemAndTrim', bm_tr,
            [mats['trim_gloss'], mats['alloy']],
            parent=trunk_pivot, local_space=False, smooth_angle_deg=35.0
        )

    # Tuck thin-Z baseline Badge_1 deep forward inside TrunkSkin
    b1 = bpy.data.objects.get('Badge_1')
    if b1 is not None:
        mw_b1 = b1.matrix_world.copy()
        mw_b1.translation.y -= 0.095
        b1.matrix_world = mw_b1
        for p in b1.data.polygons:
            p.use_smooth = False

    # ---- C. Slim Crisp Horizontal Corner Ruby Bumper Reflectors (`RearReflector_L/R`, matching `ref_compactsuv_rear34.jpg`!) ----
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_r = bmesh.new()
        rcz = 0.678
        rh = 0.0135
        core_rings, lens_rings, b_rings = [], [], []
        for k in range(9):
            u = k / 8.0
            ax = 0.560 + (0.768 - 0.560) * u
            xx = sx * ax
            h_b, n_b, _, _ = body_bvh.ray_cast(Vector((xx, 3.5, rcz)), Vector((0, -1, 0)), 2.5)
            if h_b is not None:
                base_p = h_b
                n_out = n_b.normalized() if (n_b is not None and n_b.length > 1e-4) else Vector((sx * 0.25, 0.97, 0.0)).normalized()
                if n_out.y < 0:
                    n_out = -n_out
            else:
                base_p = Vector((xx, smooth_bumper_y(xx, rcz), rcz))
                n_out = Vector((sx * 0.25, 0.97, 0.0)).normalized()
            taper = 1.0 - 0.24 * (abs(2.0 * u - 1.0) ** 2.2)
            core_rings.append([
                base_p + n_out * 0.0008 + Vector((0, 0,  rh * 0.72 * taper)),
                base_p + n_out * 0.0044 + Vector((0, 0,  rh * 0.64 * taper)),
                base_p + n_out * 0.0044 + Vector((0, 0, -rh * 0.64 * taper)),
                base_p + n_out * 0.0008 + Vector((0, 0, -rh * 0.72 * taper)),
            ])
            lens_rings.append([
                base_p + n_out * 0.0018 + Vector((0, 0,  rh * 0.92 * taper)),
                base_p + n_out * 0.0066 + Vector((0, 0,  rh * 0.80 * taper)),
                base_p + n_out * 0.0066 + Vector((0, 0, -rh * 0.80 * taper)),
                base_p + n_out * 0.0018 + Vector((0, 0, -rh * 0.92 * taper)),
            ])
            b_rings.append([
                base_p - n_out * 0.0040 + Vector((0, 0,  (rh + 0.0032) * taper)),
                base_p + n_out * 0.0034 + Vector((0, 0,  (rh + 0.0032) * taper)),
                base_p + n_out * 0.0034 + Vector((0, 0, -(rh + 0.0032) * taper)),
                base_p - n_out * 0.0040 + Vector((0, 0, -(rh + 0.0032) * taper)),
            ])
        CP.add_loft(bm_r, core_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        CP.add_loft(bm_r, lens_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=True)
        CP.add_loft(bm_r, b_rings, mat_idx=2, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm_r, verts=bm_r.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_r, faces=bm_r.faces)
        # Passive retro-reflector prism (`VehicleLampReflector` behind deep ruby `VehicleTaillampLens` + matte bezel!)
        # Drops 100% symmetrically on LOD2 (never triggers asymmetric `consolidate_lamp_emitters_lod2` merge!)
        CP.create_mesh_obj(f'RearReflector_{side}', bm_r, [mats['reflector'], mats['tail_lens'], mats['trim_black']], smooth_angle_deg=38.0)

    # ---- D. Pure Single-Material C2-Continuous Wrap-Around Matte-Charcoal Lower Rear Bumper Cladding
    #         (`Diffuser_Face_Housing`, LOD0/1/2 -> `splits_gt25 == 0` & spotless 20t LOD2!)
    #         + Dedicated Proud Brushed Satin-Silver Rear Skid Plate (`SkidPlate_Rear`, LOD0/1 at 72t!)
    #         + Sculpted Proud Quad Chrome Trapezoidal Exhausts (`Exhaust_L` & `Exhaust_R`, LOD0/1/2!) ----
    bm_d = bmesh.new()
    pole_ry = 1.770
    n_rwrap = 48
    hw_r = 0.870
    y_bk = 2.252
    r_rcor = 0.255
    x_rc = hw_r - r_rcor
    y_rc = y_bk - r_rcor
    L_rside = max(0.05, y_rc - pole_ry)
    L_rarc = 0.5 * math.pi * r_rcor
    L_rback = 2.0 * x_rc
    L_rtot = 2.0 * L_rside + 2.0 * L_rarc + L_rback

    r_xy = []
    for i in range(n_rwrap + 1):
        s = L_rtot * (i / n_rwrap)
        if s <= L_rside:
            px, py = -hw_r, pole_ry + s
        elif s <= L_rside + L_rarc:
            phi = ((s - L_rside) / L_rarc) * (0.5 * math.pi)
            px = -x_rc - r_rcor * math.cos(phi)
            py = y_rc + r_rcor * math.sin(phi)
        elif s <= L_rside + L_rarc + L_rback:
            u_b = ((s - L_rside - L_rarc) / L_rback) * 2.0 - 1.0
            px = u_b * x_rc
            py = y_bk + 0.008 * (1.0 - u_b * u_b)
        elif s <= L_rside + 2.0 * L_rarc + L_rback:
            phi = ((s - L_rside - L_rarc - L_rback) / L_rarc) * (0.5 * math.pi)
            px = x_rc + r_rcor * math.sin(phi)
            py = y_rc + r_rcor * math.cos(phi)
        else:
            ds = s - (L_rside + 2.0 * L_rarc + L_rback)
            px, py = hw_r, y_rc - ds
        # Radially clamp smoothly to max envelope of Body lower rear bumper across z=0.44..0.50 -> laser-straight top seam!
        th_p = math.atan2(px, max(1e-4, py - pole_ry))
        d_rad = Vector((math.sin(th_p), math.cos(th_p), 0.0))
        r_cur = math.hypot(px, py - pole_ry)
        r_best = None
        for z_chk in (0.44, 0.50):
            h_r, _, _, _ = body_bvh.ray_cast(Vector((0.0, pole_ry, z_chk)) + d_rad * 1.45, -d_rad, 1.45)
            if h_r is not None and h_r.y > pole_ry - 0.01:
                rh = math.hypot(h_r.x, h_r.y - pole_ry)
                if abs(rh - r_cur) < 0.068 and (r_best is None or rh > r_best):
                    r_best = rh
        if r_best is not None:
            sc = r_best / max(1e-5, r_cur)
            px *= sc
            py = pole_ry + (py - pole_ry) * sc
        r_xy.append(Vector((px, py, 0.0)))

    # 6-pass C2 fairing + exact symmetry
    for _ in range(6):
        tmp = [p.copy() for p in r_xy]
        for i in range(1, n_rwrap):
            r_xy[i] = tmp[i - 1] * 0.25 + tmp[i] * 0.50 + tmp[i + 1] * 0.25
    for i in range(n_rwrap // 2 + 1):
        j = n_rwrap - i
        if i == j:
            r_xy[i].x = 0.0
        else:
            ax_m = 0.5 * (abs(r_xy[i].x) + abs(r_xy[j].x))
            y_m = 0.5 * (r_xy[i].y + r_xy[j].y)
            r_xy[i].x, r_xy[i].y = -ax_m, y_m
            r_xy[j].x, r_xy[j].y =  ax_m, y_m

    r_nrm = []
    for i in range(n_rwrap + 1):
        p_prev = r_xy[max(0, i - 1)]
        p_next = r_xy[min(n_rwrap, i + 1)]
        tang = p_next - p_prev
        n_h = Vector((-tang.y, tang.x, 0.0))
        if n_h.length < 1e-6:
            n_h = Vector((0.0, 1.0, 0.0))
        else:
            n_h.normalize()
        if n_h.dot(Vector((r_xy[i].x, r_xy[i].y - pole_ry, 0.0))) < 0:
            n_h = -n_h
        r_nrm.append(n_h)
    for _ in range(4):
        tn = [n.copy() for n in r_nrm]
        for i in range(1, n_rwrap):
            r_nrm[i] = (tn[i - 1] * 0.25 + tn[i] * 0.50 + tn[i + 1] * 0.25).normalized()

    def _sample_rwrap(x_q):
        """Interpolate exact (p0, n0) on the rear half of r_xy/r_nrm for any x_q in [-0.76, +0.76]."""
        best = None
        for i in range(n_rwrap):
            a, b = r_xy[i], r_xy[i + 1]
            if a.y < 1.98 and b.y < 1.98:
                continue
            if (a.x <= x_q <= b.x) or (b.x <= x_q <= a.x):
                dx = b.x - a.x
                t = (x_q - a.x) / dx if abs(dx) > 1e-6 else 0.5
                p = a.lerp(b, t)
                n = r_nrm[i].lerp(r_nrm[i + 1], t).normalized()
                if best is None or p.y > best[0].y:
                    best = (p, n)
        if best is not None:
            return best
        return Vector((x_q, smooth_bumper_y(x_q, 0.38), 0.0)), Vector((0.0, 1.0, 0.0))

    wrap_rings = []
    for i in range(n_rwrap + 1):
        p0 = r_xy[i]
        n0 = r_nrm[i]
        ang_d = math.degrees(math.atan2(abs(p0.x), max(1e-4, p0.y - pole_ry)))
        z_hi = 0.506 - 0.105 * _ss(42.0, 92.0, ang_d)
        z_lo = 0.312 + 0.018 * _ss(42.0, 92.0, ang_d)
        z_mid = 0.5 * (z_hi + z_lo)
        # Over the side run to the wheel arch (the last tenth of the arc length at each end) the proud
        # faces run down to the body, the band drops to its lower half and tucks 12 mm in under the
        # flank's tumblehome, so the wrap ends low and flush behind the rear wheel instead of a dark
        # flap standing out past the arch.
        u_s = i / n_rwrap
        end_t = _ss(0.0, 0.10, u_s) * _ss(1.0, 0.90, u_s)
        z_hi = z_lo + (z_hi - z_lo) * (0.45 + 0.55 * end_t)
        z_mid = 0.5 * (z_hi + z_lo)
        p0 = p0 - n0 * (0.012 * (1.0 - end_t))
        wrap_rings.append([
            Vector((p0.x, p0.y, z_hi + 0.003)) - n0 * 0.020,
            Vector((p0.x, p0.y, z_hi))         + n0 * (0.015 * end_t),
            Vector((p0.x, p0.y, z_mid))        + n0 * (0.017 * end_t),
            Vector((p0.x, p0.y, z_lo + 0.014)) + n0 * (0.008 * end_t),
            Vector((p0.x, p0.y, z_lo))         - n0 * 0.012,
            Vector((p0.x, p0.y, z_lo + 0.005)) - n0 * 0.105,
        ])
    CP.add_loft(bm_d, wrap_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
    bmesh.ops.remove_doubles(bm_d, verts=bm_d.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_d, faces=bm_d.faces)
    dfh_ob = CP.create_mesh_obj('Diffuser_Face_Housing', bm_d, [mats['trim_black']], smooth_angle_deg=62.0)
    CP.apply_class_a_normals(dfh_ob, crease_deg=62.0)

    # Silky C2 Brushed Satin-Silver Rear Skid Plate (`SkidPlate_Rear`, LOD0/1 at 72t!)
    # Smooth 48x7 rolled C2 arch directly +12 mm proud off `r_xy`/`r_nrm` (ZERO vertical pinch stripes!)
    if silver_skid:
        bm_rsk = bmesh.new()
        n_rsk = 48
        rsk_rings = []
        for i in range(n_rsk + 1):
            u = -1.0 + 2.0 * (i / n_rsk)
            xx = u * 0.715
            ax = abs(xx)
            t_w = ax / 0.715
            end_w = _ss(0.715, 0.655, ax)
            p0, n0 = _sample_rwrap(xx)
            # Silky gradual C2 arch over both twin-pair exhaust pockets (`ax in [0.40, 0.68]`)!
            z_hi = 0.454 - 0.032 * (t_w ** 2.2)
            in_ex = _ss(0.365, 0.435, ax) * _ss(0.705, 0.635, ax)
            z_lo = 0.314 + 0.072 * in_ex + 0.010 * (t_w ** 2.0)
            zh_s = z_hi - z_lo
            pr_main = 0.015 + 0.0135 * end_w
            rsk_rings.append([
                Vector((p0.x, p0.y, z_hi + 0.002))      + n0 * 0.006,
                Vector((p0.x, p0.y, z_hi - zh_s * 0.08)) + n0 * (pr_main - 0.001),
                Vector((p0.x, p0.y, z_hi - zh_s * 0.34)) + n0 * (pr_main + 0.001),
                Vector((p0.x, p0.y, z_lo + zh_s * 0.36)) + n0 * (pr_main + 0.001),
                Vector((p0.x, p0.y, z_lo + zh_s * 0.10)) + n0 * (pr_main - 0.002),
                Vector((p0.x, p0.y, z_lo))              + n0 * (0.008 + 0.004 * end_w),
                Vector((p0.x, p0.y, z_lo + 0.004))      - n0 * 0.055,
            ])
        CP.add_loft(bm_rsk, rsk_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm_rsk, verts=bm_rsk.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_rsk, faces=bm_rsk.faces)
        rsk_ob = CP.create_mesh_obj('SkidPlate_Rear', bm_rsk, [mats['alloy']], smooth_angle_deg=62.0)
        CP.apply_class_a_normals(rsk_ob, crease_deg=62.0)

    # ---- E. Sculpted High-Segment Pocketed Quad Chrome Exhaust Tips (`Exhaust_L` & `Exhaust_R`, LOD0/1/2!) ----
    #    Smooth 24-pt rounded-trapezoid rolled chrome outlets tucked neatly inside dedicated pitch-black
    #    exhaust surround pockets flush with the rear bumper sweep (ZERO dangling outer tips, ZERO hexagonal facets!)
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_e = bmesh.new()
        # Mats: 0=VehicleChrome (crisp smooth rolled chrome bezel), 1=VehicleVoid (deep pitch-black bore & pocket shroud)
        # 1) Dedicated dark recessed exhaust bay surround shroud bridging the twin tips cleanly into Diffuser_Face_Housing!
        p_bay, n_bay = _sample_rwrap(sx * 0.532)
        ax_b = Vector((n_bay.x * 0.35, max(0.80, n_bay.y), 0.0)).normalized()
        ux_b = Vector((ax_b.y, -ax_b.x, 0.0)).normalized()
        if ux_b.x < 0:
            ux_b = -ux_b
        uz_b = Vector((0.0, 0.0, 1.0))
        c_bay = Vector((p_bay.x, p_bay.y, 0.352)) + n_bay * 0.017
        bay_pts = [(-0.118, 0.032), (0.118, 0.032), (0.110, -0.028), (-0.110, -0.028)]
        bay_sm = rounded_poly_2d(bay_pts, fillet=0.016, arc_steps=2, edge_steps=1)[:-1]
        bay_r0 = [bm_e.verts.new(c_bay + ux_b * px + uz_b * pz + ax_b * 0.002) for px, pz in bay_sm]
        bay_r1 = [bm_e.verts.new(c_bay + ux_b * (px * 0.96) + uz_b * (pz * 0.94) - ax_b * 0.032) for px, pz in bay_sm]
        v_bay_c = bm_e.verts.new(c_bay - ax_b * 0.034)
        for k in range(len(bay_sm)):
            k2 = (k + 1) % len(bay_sm)
            f1 = bm_e.faces.new((bay_r0[k], bay_r0[k2], bay_r1[k2], bay_r1[k]))
            f1.material_index = 1; f1.smooth = True
            f2 = bm_e.faces.new((bay_r1[k2], bay_r1[k], v_bay_c))
            f2.material_index = 1; f2.smooth = False

        # 2) Twin smooth 24-pt rolled chrome rounded-trapezoid tips nestled neatly inside the dark exhaust pocket!
        for ax_c in (0.475, 0.588):
            cx_e = sx * ax_c
            cz_e = 0.353
            p_e, n_e = _sample_rwrap(cx_e)
            axis_e = Vector((n_e.x * 0.35, max(0.80, n_e.y), 0.0)).normalized()
            u_ex = Vector((axis_e.y, -axis_e.x, 0.0)).normalized()
            if u_ex.x < 0:
                u_ex = -u_ex
            u_ez = Vector((0.0, 0.0, 1.0))
            c_tip = Vector((p_e.x, p_e.y, cz_e)) + n_e * 0.024
            # Smooth 24-point superellipse-trapezoid cross-section (silky OEM rolled chrome lip!)
            n_t = 24
            tr_sm = []
            for k in range(n_t):
                th = 2.0 * math.pi * k / n_t
                ct, st = math.cos(th), math.sin(th)
                su = math.copysign(abs(ct) ** 0.58, ct)
                sv = math.copysign(abs(st) ** 0.62, st)
                # Subtle sporty wider-top trapezoid taper
                w_tap = 1.0 + 0.08 * sv
                tr_sm.append((su * 0.044 * w_tap, sv * 0.022))
            stations = [
                (0.95, -0.075, 0),  # back pipe entering muffler inside bumper
                (1.00, -0.005, 0),  # outer chrome sleeve
                (0.98,  0.004, 0),  # silky rolled front chrome lip (flush with rear bumper sweep!)
                (0.86,  0.002, 0),  # inner chrome bevel return
                (0.82, -0.056, 1),  # deep pitch-black bore throat
            ]
            r_vs = []
            for sc, d_ax, _ in stations:
                ring = []
                for px, pz in tr_sm:
                    pt = c_tip + u_ex * (px * sc) + u_ez * (pz * sc) + axis_e * d_ax
                    ring.append(bm_e.verts.new(pt))
                r_vs.append(ring)
            for s_i in range(len(r_vs) - 1):
                ra, rb = r_vs[s_i], r_vs[s_i + 1]
                mi = stations[s_i + 1][2]
                for k in range(n_t):
                    k2 = (k + 1) % n_t
                    f = bm_e.faces.new((ra[k], ra[k2], rb[k2], rb[k]))
                    f.material_index = mi; f.smooth = True
            vc = bm_e.verts.new(c_tip - axis_e * 0.058)
            for k in range(n_t):
                k2 = (k + 1) % n_t
                f = bm_e.faces.new((r_vs[-1][k2], r_vs[-1][k], vc))
                f.material_index = 1; f.smooth = False

        bmesh.ops.remove_doubles(bm_e, verts=bm_e.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_e, faces=bm_e.faces)
        ex_ob = CP.create_mesh_obj(f'Exhaust_{side}', bm_e, [mats['chrome'], mats['void']], smooth_angle_deg=54.0)
        CP.apply_class_a_normals(ex_ob, crease_deg=54.0)


# ---------------------------------------------------------------------------
# 8. Shared Compact SUV Base Pipeline (Reusable by Vehicle #9 `patrolSuv`!)
# ---------------------------------------------------------------------------

def enhance_compact_suv_platform(
    mats,
    wheel_style='suv_twin5',
    chrome_dlo=True,
    chrome_grille=True,
    rail_silver=True,
    silver_sill=True,
    silver_skid=True,
    fin_body_color=True,
    include_emblem=True,
    mirror_cap_mat=None,
    handle_mat=None,
):
    """Run the full Class-A Compact SUV platform enhancement on the currently imported GLB scene."""
    # 1. Body fairing, overhang eradication, poke-through & firewall clamp, shutlines
    resculpt_and_fair_suv_body(mats)

    shell_objs = [bpy.data.objects.get(n) for n in ('Body', 'HoodSkin', 'TrunkSkin', 'Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR')]
    body_bvh = build_body_bvh(shell_objs)

    # 2. Panoramic Greenhouse: Gloss-Black B/C Pillars, Sleek Perimeter Chrome DLO & ADAS Frit
    build_suv_greenhouse_and_dlo(body_bvh, mats, chrome_dlo=chrome_dlo)

    # 3. 18" Two-Tone Machined-Silver + Dark-Gunmetal 5-Twin-V-Spoke SUV Alloys (R=0.360 m, rim_r=0.252 m!)
    wheel_specs = [
        ('FL',  1.0, 0.175,  1.0),
        ('FR', -1.0, 0.175,  1.0),
        ('RL',  1.0, 0.165, -1.0),
        ('RR', -1.0, 0.165, -1.0),
    ]
    for code, sx, rotor_r, cal_y in wheel_specs:
        piv = bpy.data.objects.get(f'Wheel_{code}')
        spin = bpy.data.objects.get(f'Wheel_{code}_Spin')
        if piv is None or spin is None:
            continue
        CP.remove_by_prefix((
            f'Wheel_{code}_Tyre', f'Wheel_{code}_Lip',
            f'Wheel_{code}_Lugs', f'Wheel_{code}_VentBolts',
            f'Wheel_{code}_Disc', f'Wheel_{code}_Caliper',
        ))
        CP.build_photoreal_wheel(
            side_code=code,
            sx=sx,
            radius=0.360,
            width=0.238,
            rim_r=0.252,
            pivot_obj=piv,
            spin_obj=spin,
            mats=mats,
            style=wheel_style,
            rotor_r=rotor_r,
            caliper_side_y=cal_y,
            x_center_offset=sx * 0.008,
            segs_tyre=48,
            segs_rim=36,
        )

    # 4. Deep Enclosed Wheel-Arch Liners + Sealed Front Wheel-Well Rear Baffle (ZERO upper-rear daylight leak!)
    #    + Silky 36-Seg Matte-Charcoal Arch Flares, Door/Rocker Sill Cladding & Roof Rails!
    CP.remove_by_prefix(('Arch_F_', 'Arch_R_'))
    for code, sx, ay, r_lin in (
        ('F_L',  1.0, -1.355, 0.492),
        ('F_R', -1.0, -1.355, 0.492),
        ('R_L',  1.0,  1.325, 0.456),
        ('R_R', -1.0,  1.325, 0.456),
    ):
        lin_ob = CP.build_photoreal_arch_liner(
            f'Arch_{code}_Liner', sx=sx, axle_y=ay, arch_z=0.360,
            arch_r=r_lin, outer_x_max=0.942, inner_x=0.540, mats=mats, body_bvh=body_bvh
        )
        # Seal upper-rear front wheel-well cavity cleanly behind the fender-door A-pillar gap -> ZERO daylight leak!
        if code.startswith('F_') and lin_ob is not None and lin_ob.type == 'MESH':
            bm_sf = bmesh.new()
            bm_sf.from_mesh(lin_ob.data)
            b_vs = [
                bm_sf.verts.new(Vector((sx * 0.540, -0.895, 0.250))),
                bm_sf.verts.new(Vector((sx * 0.915, -0.895, 0.250))),
                bm_sf.verts.new(Vector((sx * 0.915, -0.895, 0.855))),
                bm_sf.verts.new(Vector((sx * 0.540, -0.895, 0.855))),
            ]
            if sx < 0:
                b_vs = list(reversed(b_vs))
            try:
                f_b = bm_sf.faces.new(b_vs)
                f_b.material_index = 0; f_b.smooth = False
            except ValueError:
                pass
            bm_sf.to_mesh(lin_ob.data)
            bm_sf.free()
            lin_ob.data.update()
    build_suv_cladding_and_roof_rails(
        body_bvh, mats,
        rail_silver=rail_silver,
        silver_sill=silver_sill,
        fin_body_color=fin_body_color,
    )

    # 5. Aerodynamic Side Mirrors with Slim LED Turn Repeaters!
    CP.remove_by_prefix(('Mirror_L_', 'Mirror_R_'))
    for side, code, sx in (('L', 'FL', 1.0), ('R', 'FR', -1.0)):
        door_piv = bpy.data.objects.get(f'Door_{code}')
        panel_ob = bpy.data.objects.get(f'Panel_{code}')
        if door_piv is None or panel_ob is None:
            continue
        pbvh = build_body_bvh([panel_ob])
        h, _, _, _ = pbvh.ray_cast(Vector((sx * 2.0, -0.665, 1.095)), Vector((-sx, 0, 0)), 3.0)
        anchor = h if h is not None else Vector((sx * 0.875, -0.665, 1.095))
        CP.build_photoreal_mirror(
            side, sx, door_piv, anchor, mats,
            cap_mat=(mirror_cap_mat if mirror_cap_mat is not None else mats['paint'])
        )

    # 6. Sculpted Body-Color Flush Door Pull Handles!
    CP.remove_by_prefix(('Handle_FL', 'Handle_FR', 'Handle_RL', 'Handle_RR'))
    for code, sx, yc, zc in (
        ('FL',  1.0, -0.010, 1.028),
        ('FR', -1.0, -0.010, 1.028),
        ('RL',  1.0,  1.000, 1.058),
        ('RR', -1.0,  1.000, 1.058),
    ):
        door_piv = bpy.data.objects.get(f'Door_{code}')
        panel_ob = bpy.data.objects.get(f'Panel_{code}')
        if door_piv is None or panel_ob is None:
            continue
        pbvh = build_body_bvh([panel_ob])
        CP.build_photoreal_door_handle(
            code, sx, yc, zc, door_piv, pbvh, mats,
            accent_mat=(handle_mat if handle_mat is not None else mats['paint'])
        )

    # 7. Dual Aero Front Wipers + Integrated Rear Roof Spoiler & Winglets + Rear Tailgate Wiper!
    CP.remove_by_prefix(('Wiper_', 'WiperBlade_', 'RearWiper_'))
    ws = bpy.data.objects.get('Windscreen')
    if ws is not None:
        CP.build_windshield_wipers(ws, mats)
    trunk_piv = bpy.data.objects.get('Trunk')
    build_suv_rear_spoiler(trunk_piv, body_bvh, mats)
    CP.build_hatch_rear_wiper(trunk_piv, bpy.data.objects.get('RearWindow'), mats)

    # 8. Commanding Front Fascia (Hexagonal Chrome Grille + Pearl-White Plate Bridge + Fog Pods + Front Skid Plate!)
    # No front skid plate: from above and at street distance it read as a flat grey slab jutting out
    # ahead of the bumper (gate review 2026-11-30); the rear one stays.
    build_suv_front_fascia(
        body_bvh, mats,
        chrome_grille=chrome_grille,
        include_emblem=include_emblem,
        silver_skid=False,
    )

    # 9. Dark-Chamber Multi-Element Bi-LED Headlamps with Sweeping L-Hook DRL Lightguides!
    #    Keep pristine 832-tri welded headlamp lens intact (ZERO decimation corner tear!), gently crown +3.5 mm proud,
    #    and tuck the amber indicator smoothly into the dark outer eyebrow corner (no thick orange stick over DRL)!
    CP.remove_by_prefix((
        'Lamp_Head_L_Bar', 'Lamp_Head_L_Reflector', 'Lamp_Head_L_Projector', 'Lamp_Head_L_Core', 'Lamp_Head_L_Strip', 'Lamp_Head_L_Optics',
        'Lamp_Head_R_Bar', 'Lamp_Head_R_Reflector', 'Lamp_Head_R_Projector', 'Lamp_Head_R_Core', 'Lamp_Head_R_Strip', 'Lamp_Head_R_Optics',
    ))
    for side, sx in (('L', 1.0), ('R', -1.0)):
        lens = bpy.data.objects.get(f'Lamp_Head_{side}')
        hous = bpy.data.objects.get(f'Lamp_Head_{side}_Housing')
        if lens is not None:
            lme = lens.data; lmw = lens.matrix_world; linv = lmw.inverted(); lrot = lmw.to_3x3()
            bm_hl = bmesh.new()
            bm_hl.from_mesh(lme)
            bmesh.ops.remove_doubles(bm_hl, verts=list(bm_hl.verts), dist=2e-4)
            bm_hl.normal_update()
            for v in bm_hl.verts:
                w = lmw @ v.co
                n = (lrot @ v.normal).normalized()
                if n.y > 0.25 and n.x * sx < 0.0:
                    n = -n
                push = 0.0018 if v.is_boundary else 0.0036
                v.co = linv @ (w + n * push)
            for f in bm_hl.faces:
                f.smooth = True
            bm_hl.to_mesh(lme)
            bm_hl.free()
            lme.update()
            CP.build_photoreal_headlamp(side, sx, lens, hous, mats)
            CP.apply_class_a_normals(lens, crease_deg=65.0)
            # Clamp wild upward-tilted upper-inner corner facet normals (`nz > 0.34 -> 0.30`) -> ZERO white corner glare!
            lrot_inv = lrot.transposed()
            cn_h = lme.corner_normals
            cl_hl = []
            for li in range(len(lme.loops)):
                nw = (lrot @ Vector(cn_h[li].vector))
                if nw.length_squared > 1e-10:
                    nw.normalize()
                    if nw.z > 0.34:
                        h_len = math.hypot(nw.x, nw.y)
                        if h_len > 0.12:
                            sc_h = math.sqrt(1.0 - 0.30 * 0.30) / h_len
                            nw = Vector((nw.x * sc_h, nw.y * sc_h, 0.30)).normalized()
                    cl_hl.append(tuple((lrot_inv @ nw).normalized()))
                else:
                    cl_hl.append((0.0, -1.0, 0.0))
            lme.normals_split_custom_set(cl_hl)
            lme.update()
            # Tuck amber indicator neatly into dark upper-outer eyebrow (recessed +9 mm, sleeker height!)
            opt_ob = bpy.data.objects.get(f'Lamp_Head_{side}_Optics')
            if opt_ob is not None and opt_ob.type == 'MESH':
                ome = opt_ob.data; omw = opt_ob.matrix_world; oinv = omw.inverted()
                omns = [m.name if m else '' for m in ome.materials]
                if 'VehicleIndicator' in omns:
                    ind_i = omns.index('VehicleIndicator')
                    ind_vs = set()
                    for p in ome.polygons:
                        if p.material_index == ind_i:
                            ind_vs.update(p.vertices)
                    if ind_vs:
                        zc_i = sum((omw @ ome.vertices[vi].co).z for vi in ind_vs) / len(ind_vs)
                        for vi in ind_vs:
                            w = omw @ ome.vertices[vi].co
                            w.z = (zc_i + 0.011) + (w.z - zc_i) * 0.55
                            w.y += 0.009
                            ome.vertices[vi].co = oinv @ w
                        ome.update()

    # 10. Layered Deep Crimson-Ruby Crystal 3D LED Wrap-Around SUV Taillights!
    build_suv_taillights(trunk_piv, mats)

    # 11. Rear Fascia (Clean Pearl-White Plate Cove + 3D Crest + Corner Reflectors + Skid Plate + Quad Exhausts!)
    build_suv_rear_fascia(
        body_bvh, trunk_piv, mats,
        include_emblem=include_emblem,
        silver_skid=silver_skid,
    )

    # 12. Dark Charcoal Cabin Interior (Rearview Mirror, Visors, Bolstered Seats, Digital Dash)
    CP.remove_by_prefix(('Cabin_RearViewMirror', 'Seat_FL_Bolsters', 'Seat_FR_Bolsters', 'Dash_UpperDetail'))
    if ws is not None:
        CP.build_interior_rearview_mirror_and_visors(ws, mats)
    for tag in ('FL', 'FR'):
        se = bpy.data.objects.get(f'Seat_{tag}')
        if se is not None:
            CP.build_sculpted_seat_bolsters_and_headrest(se, tag, mats)
    dash_det = CP.build_enhanced_dashboard_and_console(bpy.data.objects.get('Dash'), mats)
    if dash_det is not None:
        mw_d = dash_det.matrix_world.copy()
        mw_d.translation.y += 0.080
        mw_d.translation.z -= 0.045
        dash_det.matrix_world = mw_d


def main():
    args = parse_args()
    out_dir = Path(args['out_dir'])
    out_dir.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args['src'])

    bpy.context.scene['vehicleFrame'] = 'lhd-v1'
    tris_before = total_scene_tris()
    print(f'START compactSuv-lod0.glb: {tris_before:,} tris, {len(bpy.data.objects)} objects')

    # 1. Calibrate ALL canonical Vehicle* PBR materials for Pearl-White Urban Compact SUV:
    mats = CP.calibrate_standard_materials(
        paint_color=(0.88, 0.89, 0.90),           # glossy pearl-white matching `ref_compactsuv_*.jpg`!
        caliper_color=(0.44, 0.46, 0.48),         # understated cast satin-silver calipers!
        caliper_metallic=0.65,
        caliper_rough=0.32,
    )
    # Two-tone machined-silver + dark-gunmetal SUV wheel & brushed skid-plate contrast:
    mats['alloy'] = CP.ensure_vehicle_material(
        'VehicleAlloy', (0.64, 0.66, 0.69), metallic=0.88, roughness=0.20, coat=0.28, coat_rough=0.06
    )
    mats['alloy_dark'] = CP.ensure_vehicle_material(
        'VehicleAlloyDark', (0.14, 0.15, 0.17), metallic=0.84, roughness=0.26, coat=0.16, coat_rough=0.10
    )
    mats['trim_black'] = CP.ensure_vehicle_material(
        'VehicleTrimBlack', (0.022, 0.024, 0.027), metallic=0.0, roughness=0.58, coat=0.05, coat_rough=0.35, specular=0.36
    )
    mats['trim_gloss'] = CP.ensure_vehicle_material(
        'VehicleTrimGloss', (0.012, 0.013, 0.015), metallic=0.0, roughness=0.06, coat=1.0, coat_rough=0.03, specular=0.52
    )
    mats['chrome'] = CP.ensure_vehicle_material(
        'VehicleChrome', (0.86, 0.88, 0.90), metallic=1.0, roughness=0.08, coat=0.20, coat_rough=0.04
    )
    # Cohesive OEM automotive glass tint (unifies Window_FL/RL + Glass_Quarter_RL/RR cleanly!)
    mats['glass_tint'] = CP.ensure_vehicle_material(
        'VehicleGlassTint', (0.075, 0.092, 0.088), metallic=0.0, roughness=0.035,
        coat=1.0, coat_rough=0.02, specular=0.55, alpha=0.34
    )
    mats['tail_lens'] = CP.ensure_vehicle_material(
        'VehicleTaillampLens', (0.062, 0.0010, 0.0008), metallic=0.0, roughness=0.068,
        coat=0.55, coat_rough=0.075, specular=0.48, alpha=0.62
    )
    mats['tail_emit'] = CP.ensure_vehicle_material(
        'VehicleTaillamp', (0.44, 0.004, 0.002), metallic=0.0, roughness=0.10,
        coat=0.60, emit=(0.90, 0.008, 0.004), emit_strength=0.95
    )
    mats['indicator'] = CP.ensure_vehicle_material(
        'VehicleIndicator', (0.74, 0.13, 0.004), metallic=0.0, roughness=0.14,
        coat=0.45, emit=(0.95, 0.18, 0.004), emit_strength=0.35
    )
    mats['interior_trim'] = CP.ensure_vehicle_material(
        'VehicleInteriorTrim', (0.040, 0.042, 0.046), metallic=0.08, roughness=0.62, coat=0.04, coat_rough=0.35
    )

    # 2. Run modular Compact SUV enhancement pipeline
    enhance_compact_suv_platform(mats)

    # 3. Validate meshes, bake Class-A Gaussian paint normals (< 2.0 deg `eo-agents` filter turn!)
    #    with smooth outward-flank overhang normal floor (`nz >= -0.18` -> ZERO severe < -0.30 flank darkening!), clean stray data
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.data is not None:
            o.data.validate(verbose=False)
    CP.bake_class_a_paint_normals(radius=0.10, sigma=0.05, crease_deg=20.0, blend=0.78, flank_overhang_floor=-0.18)
    for img in list(bpy.data.images):
        bpy.data.images.remove(img)
    for tex in list(bpy.data.textures):
        bpy.data.textures.remove(tex)
    for mat in list(bpy.data.materials):
        if mat.users == 0:
            bpy.data.materials.remove(mat)
    for me in list(bpy.data.meshes):
        if me.users == 0:
            bpy.data.meshes.remove(me)

    tris_after = total_scene_tris()
    print(f'DONE compactSuv-lod0.glb: {tris_after:,} tris (was {tris_before:,}), {len(bpy.data.objects)} objects, {len(bpy.data.materials)} materials')

    # Save master .blend + export glTF binary
    blend_path = out_dir / 'compactSuv.blend'
    glb_path = out_dir / 'compactSuv-lod0.glb'
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format='GLB',
        export_extras=True,
        export_materials='EXPORT',
        export_normals=True,
        export_tangents=False,
        export_texcoords=False,
        export_vertex_color='NONE',
        export_animations=False,
    )
    print(f'SAVED {glb_path} ({glb_path.stat().st_size:,} bytes) and {blend_path}')


if __name__ == '__main__':
    main()
