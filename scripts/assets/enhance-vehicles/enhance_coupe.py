"""Deterministic Class-A photoreal enhancement pipeline for `coupe` (Vehicle #10 of 21).

Transforms pristine `coupe-lod0.glb` (4.50 m 2-door Grand-Touring Sports Coupe, R=0.345 m)
into a museum-grade photoreal luxury sports coupe using 100% deterministic hand-crafted Blender Python:
  - Rich glossy metallic deep ocean-teal / petrol blue-green Class-A `VehiclePaint`
    (`met=0.18, rgh=0.25, coat=1.0`) + overhang-floor eradication of baseline 945 severe
    downward flank normals + Gaussian Class-A normal bake (`0` severe flank normals,
    `PanelFilter < 2.0 deg`, preserved headroom `>= 0.935 m >= 0.92 m`)
  - Dramatic wide dark 3D diamond-honeycomb front grille (`Grille_Front_Housing`,
    `Grille_Front_Bars`, `Intake_Lower_Housing`, `Intake_Lower_Bars`) framed by a sleek
    sculpted bright satin-chrome perimeter surround (`Grille_ChromeTrim`), centered solid
    faceted 3D polished silver diamond nose crest (`Emblem_Front`), deep sculpted dark
    honeycomb lower corner air curtains (`Intake_Front_L/R_Housing` + `Intake_Front_L/R_Grille`
    replacing dated oval chrome fog pods), and clean tilted front license plate frame
    over matte-black `PlateMountFront` (`PlateFront` 5.2 mm proud)
  - Razor-sharp dark-chamber bi-LED matrix headlamps (`Lamp_Head_L/R` + `Lamp_Head_L/R_Core`
    + `Lamp_Head_L/R_Optics`) with twin circular projectors & bright white sweeping hockey-stick
    L-hook LED DRL light-guides strictly BVH-clamped behind crystal lenses
  - 19" two-tone machined-silver & dark-gunmetal 5-twin-spoke parallel-blade concave sports
    alloy wheels (`style='coupe_twin5'`, `R=0.345 m, rim_r=0.252 m, width=0.244 m`, sturdy &
    spike-free across LOD0/1/2) with large cross-drilled ventilated steel brake discs
    (`rotor_r=0.198 m`), understated satin-silver 4-piston calipers, enclosed wheel-arch
    liners & flush 48-seg rolled sheet-metal wheel-arch eyebrows (`ArchLipF/R_L/R`)
  - Flowing 2-door fastback coupe greenhouse: single-sheet manifold crystal glass with dark
    ceramic frit borders & rubber seals, continuous bright-chrome perimeter DLO surround
    (`DLO_ChromeTrim`) with sculptural rear quarter crescent/Hofmeister kink, slim gloss-black
    B-pillar (`DLO_PillarGloss`, kept on LOD2), aerodynamic body-color mirrors with LED
    repeaters & real `VehicleMirror` glass, sculpted body-color door handles with chrome top
    inlays, cowl-tucked dual aero wipers, and bolstered leather sport cabin interior
  - Sensual flush integrated body-color rear trunk ducktail lip spoiler (`DeckSpoiler` on
    `Trunk`, replacing clunky baseline pedestal wing!) with flush recessed ruby `Lamp_CHMSL`,
    solid faceted 3D silver diamond decklid crest (`Emblem_Rear`), layered jewelled deep
    crimson-ruby crystal 3D wrap-around LED taillights (`Lamp_Tail_L/R` + `Lamp_TailSide_L/R`),
    clean mitered rear plate frame (`PlateRear` 5.2 mm proud), slim outer ruby rear bumper
    reflectors + corner dark louvered accents, and a piano-black sculpted wrap-around rear
    diffuser valence (`Diffuser_Face_Housing`, kept on LOD2) framing twin large 360°-round
    thick-walled polished chrome exhaust tips (`Exhaust_L`, `Exhaust_R`)!

Usage:
  Blender --background --factory-startup --python-exit-code 1 \\
      --python scripts/assets/enhance-vehicles/enhance_coupe.py -- \\
      --src <orig_coupe-lod0.glb> --out-dir <staging_dir>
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
        raise SystemExit('Usage: enhance_coupe.py --src <lod0.glb> --out-dir <dir>')
    return args


def total_scene_tris():
    tot = 0
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.data is not None:
            for p in o.data.polygons:
                tot += max(0, len(p.vertices) - 2)
    return tot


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


def add_solid_diamond_crest(bm, center_world, forward_normal, width=0.052, height=0.078, thickness=0.011, mat_idx=0):
    """Build a crisp, solid 4-faceted 3D sculpted diamond GT emblem seated flush on nose/decklid."""
    n = forward_normal.normalized()
    up = Vector((0.0, 0.0, 1.0))
    right = up.cross(n)
    if right.length < 1e-4:
        right = Vector((1.0, 0.0, 0.0))
    right.normalize()
    up = n.cross(right).normalized()

    hw, hh = width * 0.5, height * 0.5
    c = Vector(center_world)
    # 4 perimeter bevel points recessed slightly into paint + crisp forward crown apex & 4 inner facet corners
    back_ring = [
        bm.verts.new(c + up * hh - n * 0.003),
        bm.verts.new(c + right * hw - n * 0.003),
        bm.verts.new(c - up * hh - n * 0.003),
        bm.verts.new(c - right * hw - n * 0.003),
    ]
    mid_ring = [
        bm.verts.new(c + up * (hh * 0.90) + n * (thickness * 0.45)),
        bm.verts.new(c + right * (hw * 0.90) + n * (thickness * 0.45)),
        bm.verts.new(c - up * (hh * 0.90) + n * (thickness * 0.45)),
        bm.verts.new(c - right * (hw * 0.90) + n * (thickness * 0.45)),
    ]
    apex = bm.verts.new(c + n * thickness)

    for k in range(4):
        k2 = (k + 1) % 4
        try:
            f1 = bm.faces.new((back_ring[k], back_ring[k2], mid_ring[k2], mid_ring[k]))
            f1.material_index = mat_idx; f1.smooth = False
            f2 = bm.faces.new((mid_ring[k], mid_ring[k2], apex))
            f2.material_index = mat_idx; f2.smooth = False
        except ValueError:
            pass
    try:
        fb = bm.faces.new(list(reversed(back_ring)))
        fb.material_index = mat_idx; fb.smooth = False
    except ValueError:
        pass


# ---------------------------------------------------------------------------
# 1. Class-A Coupe Body Cleanup, Overhang Eradication & Fairing
# ---------------------------------------------------------------------------

def resculpt_and_fair_coupe_body(mats):
    """Clean baseline artifacts, eradicate severe downward flank normals (945 -> 0),
    smooth front-fender shading creases, preserve roof headroom >= 0.935 m, and
    darken strictly inward shutline lips across Body, Doors, Hood & Trunk!
    """
    body = bpy.data.objects.get('Body')
    gf = bpy.data.objects.get('GapFlange')
    doors = [bpy.data.objects.get(n) for n in ('Panel_FL', 'Panel_FR')]
    lids = [bpy.data.objects.get(n) for n in ('HoodSkin', 'TrunkSkin')]

    # Remove clunky/dated baseline decorative parts BEFORE fairing
    CP.remove_by_prefix((
        'FogPodChrome_', 'Badge_', 'IntakeStrake', 'QuarterHook_',
        'Spoiler', 'ExhaustTip_', 'Diffuser_Rear_Lip', 'WiperBlade_',
        'Grille_Front_Grille', 'Intake_Lower_Grille', 'Intake_Lower_Lip',
        'Plate_Rear_Lip',
    ))

    # 1) Remap front bumper oval fog-pod VehicleTrimGloss faces, awkward A-pillar base slash -> VehiclePaint,
    #    AND darken Body's lower rear bumper return under-lip (`y > 2.02, z < 0.295, |x| < 0.72`) -> VehicleUnderbody
    #    so ZERO horizontal teal pipe shows beneath the gloss-black rear diffuser!
    if body is not None:
        bme = body.data
        bmw = body.matrix_world
        mnames = [m.name if m else '' for m in bme.materials]
        if 'VehiclePaint' in mnames and 'VehicleTrimGloss' in mnames:
            p_idx = mnames.index('VehiclePaint')
            tg_idx = mnames.index('VehicleTrimGloss')
            ub_idx = mnames.index('VehicleUnderbody') if 'VehicleUnderbody' in mnames else tg_idx
            remapped = 0
            remapped_ub = 0
            for p in bme.polygons:
                c = bmw @ p.center
                if p.material_index == tg_idx and c.y < -0.36:
                    p.material_index = p_idx
                    remapped += 1
                elif p.material_index == p_idx and c.y > 2.02 and c.z < 0.295 and abs(c.x) < 0.72:
                    p.material_index = ub_idx
                    remapped_ub += 1
            bme.update()
            print(f'BODY_TRIM_CLEANUP: remapped {remapped} front-oval/A-pillar -> Paint, {remapped_ub} under-diffuser lip -> Underbody')

    # 2) Preserve coupe's native silky sculpted front fenders & bumper cheeks (NEVER crumple with vertex overhang lifts!).
    #    Class-A flank normal perfection (`0` severe downward normals for wy > 0.34) is achieved cleanly via
    #    `bake_class_a_paint_normals(..., flank_overhang_floor=-0.18)` at Step 8 with ZERO surface ripples!
    #    Only apply gentle X-axis smoothing strictly to the tiny mid-door/rear-quarter transition crease.
    if body is not None:
        bme = body.data
        bmw = body.matrix_world
        bm_f = bmesh.new()
        bm_f.from_mesh(bme)
        fender_sh_vs = [
            v for v in bm_f.verts
            if not v.is_boundary and -0.95 < (bmw @ v.co).y < -0.58 and 0.68 < (bmw @ v.co).z < 0.86 and abs((bmw @ v.co).x) > 0.84
        ]
        if fender_sh_vs:
            for fac in (0.30, 0.22, 0.16):
                bmesh.ops.smooth_vert(bm_f, verts=fender_sh_vs, factor=fac, use_axis_x=True, use_axis_y=False, use_axis_z=False)
            bm_f.to_mesh(bme)
        bm_f.free()
        bme.update()

    # 3) Push inner backing poke-through verts safely inboard on Body, doors, HoodSkin & TrunkSkin
    total_pokes = 0
    for ob in [body] + doors:
        if ob is not None:
            total_pokes += CP.fix_poke_throughs_in_place(
                ob, margin=0.008, inset=0.026,
                dark_mat=(mats['underbody'] if ob is body else None)
            )
    for lid_nm in ('HoodSkin', 'TrunkSkin'):
        lob = bpy.data.objects.get(lid_nm)
        if lob is None or lob.type != 'MESH':
            continue
        me = lob.data; mw = lob.matrix_world; inv = mw.inverted(); rot = mw.to_3x3()
        mnames = [m.name if m else '' for m in me.materials]
        pidx = mnames.index('VehiclePaint') if 'VehiclePaint' in mnames else -1
        outer_vs, inner_vs = set(), set()
        for p in me.polygons:
            n = (rot @ p.normal).normalized()
            is_outer = (p.material_index == pidx and n.z > -0.25) if lid_nm == 'HoodSkin' else (p.material_index == pidx)
            if is_outer:
                outer_vs.update(p.vertices)
            else:
                inner_vs.update(p.vertices)
        for vi in (inner_vs - outer_vs):
            w = mw @ me.vertices[vi].co
            if lid_nm == 'HoodSkin':
                w.z -= 0.026
            elif w.z > 0.95:
                # Upper horizontal trunk deck inner lining -> push DOWNWARD (never out through sloped deck!)
                w.z -= 0.026
            else:
                w.y -= 0.024
            me.vertices[vi].co = inv @ w
            total_pokes += 1
        me.update()

    # Clamp Cabin_Firewall X strictly inboard of front wheel-arch liners (`<= 0.535 m`) & darken ALL
    # EngineBay_* / Cabin_Firewall chassis panels from bright VehicleTrimSatin -> matte VehicleUnderbody
    # so wheel wells stay 100% deep pitch-black from every angle (ZERO bright grey interior gap above tire!).
    cfw = bpy.data.objects.get('Cabin_Firewall')
    if cfw is not None and cfw.type == 'MESH':
        cme = cfw.data; cmw = cfw.matrix_world; cinv = cmw.inverted()
        for v in cme.vertices:
            w = cmw @ v.co
            if abs(w.x) > 0.535:
                w.x = math.copysign(0.535, w.x)
                v.co = cinv @ w
        cme.update()
    for o in bpy.data.objects:
        if o.type == 'MESH' and (o.name.startswith('EngineBay_') or o.name == 'Cabin_Firewall'):
            o.data.materials.clear()
            o.data.materials.append(mats['underbody'])
            o.data.update()

    # 4) Darken strictly inward shutline return faces, decimate hidden Body interior, AND push any
    #    post-decimation inner-chord poke-through verts (e.g. concave A-pillar/fender valley!) safely inboard!
    n_shut = 0
    for ob in [body] + doors + lids:
        if ob is not None:
            n_shut += CP.darken_panel_shut_edges_in_place(ob, mats['void'])
    if body is not None:
        CP.decimate_hidden_body_interior_only(body, target_ratio=0.35)
        total_pokes += CP.fix_poke_throughs_in_place(body, margin=0.012, inset=0.032, dark_mat=mats['underbody'])
        # Explicitly tuck VehicleInterior A-pillar base chord verts safely inboard/down so concave
        # fender-to-A-pillar valley stays 100% liquid-smooth ocean-teal paint (`audit_close_mirror.png`!)
        bme = body.data; bmw = body.matrix_world; binv = bmw.inverted()
        mnames = [m.name if m else '' for m in bme.materials]
        if 'VehicleInterior' in mnames and 'VehiclePaint' in mnames:
            int_idx = mnames.index('VehicleInterior')
            p_idx = mnames.index('VehiclePaint')
            p_vs = set()
            int_vs = set()
            for p in bme.polygons:
                if p.material_index == p_idx:
                    p_vs.update(p.vertices)
                elif p.material_index == int_idx:
                    int_vs.update(p.vertices)
            for vi in (int_vs - p_vs):
                w = bmw @ bme.vertices[vi].co
                if -0.82 < w.y < -0.40 and 0.85 < w.z < 1.16 and abs(w.x) > 0.64:
                    w.x -= math.copysign(0.042, w.x)
                    w.z -= 0.022
                    bme.vertices[vi].co = binv @ w
            bme.update()
    for ob in [body] + doors + lids:
        if ob is not None:
            CP.apply_class_a_normals(ob, crease_deg=26.0)

    # Verify headroom above Seat_FL
    seat_fl = bpy.data.objects.get('Seat_FL')
    if body is not None and seat_fl is not None:
        spos = seat_fl.matrix_world.translation
        rzs = [(body.matrix_world @ v.co).z for v in body.data.vertices
               if abs((body.matrix_world @ v.co).x - spos.x) < 0.25 and abs((body.matrix_world @ v.co).y - spos.y) < 0.25 and (body.matrix_world @ v.co).z > 1.0]
        if rzs:
            hr = max(rzs) - spos.z
            print(f'  HEADROOM_CHECK roof_z above Seat_FL = {max(rzs):.4f} m (headroom = {hr:.4f} m, must be >= 0.92 m)')
    print(f'BODY_POLISH: pokes={total_pokes}, shutlines={n_shut}')


# ---------------------------------------------------------------------------
# 2. Dramatic GT Sports Front Grille, Chrome Surround, Nose Crest & Corner Air Curtains
# ---------------------------------------------------------------------------

def build_coupe_front_fascia(body_bvh, mats):
    """Build cohesive grand-touring coupe front fascia matching `ref_coupe_front34.jpg`:
      - Re-skinned dark `Grille_Front_Housing` & `Intake_Lower_Housing` (`VehicleVoid` backing)
      - Sleek brushed/bright satin-chrome perimeter U-surround (`Grille_ChromeTrim`) framing the
        upper sports grille and sweeping down cleanly along the lower intake border
      - Crisp lean 3D dark diamond/hex sports honeycomb mesh (`Grille_Front_Bars` + `Intake_Lower_Bars`)
      - Solid 4-faceted 3D polished silver diamond nose crest (`Emblem_Front`) on the smooth nose header
      - Deep sculpted lower corner air curtains (`Intake_Front_L/R_Housing` + `Intake_Front_L/R_Grille`)
        with dark honeycomb inserts replacing dated oval chrome fog pods
      - Sleek matte-black `PlateMountFront` + razor-crisp tilted 4-rail mitered `PlateFront_Frame`
    """
    CP.remove_by_prefix((
        'Grille_Front_Bars', 'Grille_ChromeTrim', 'Intake_Lower_Bars',
        'Intake_Front_L_', 'Intake_Front_R_', 'Emblem_Front', 'PlateFront_Frame', 'SportSplitter',
    ))

    # 1) Darken Grille_Front_Housing & Intake_Lower_Housing backing to deep VehicleVoid
    for hnm in ('Grille_Front_Housing', 'Intake_Lower_Housing'):
        ho = bpy.data.objects.get(hnm)
        if ho is not None and ho.type == 'MESH':
            ho.data.materials.clear()
            ho.data.materials.append(mats['void'])
            ho.data.update()

    # 2) Build sleek bright satin-chrome perimeter surround (`Grille_ChromeTrim`) around the upper grille opening!
    #    Reads cleanly against the deep ocean-teal nose & dark honeycomb mesh like `ref_coupe_front34.jpg`.
    gh = bpy.data.objects.get('Grille_Front_Housing')
    gh_pts = [gh.matrix_world @ v.co for v in gh.data.vertices] if gh is not None else []
    ux0 = -0.422
    ux1 = 0.422
    uz_bot = 0.578
    uz_top = 0.676

    def _upper_y(x, z):
        # Smooth contoured front nose curve matching Body & Grille_Front_Housing
        t_z = max(0.0, min(1.0, (z - uz_bot) / (uz_top - uz_bot)))
        return -2.154 + 0.068 * t_z + 0.24 * (x * x)

    bm_ch = bmesh.new()
    # Continuous rounded-trapezoid bright chrome perimeter bezel framing the upper sports grille mouth
    # Standing cleanly proud of the nose surface so the chrome U-surround gleams boldly like `ref_coupe_front34.jpg`!
    def _nose_y(xx, zz, fallback_y):
        h, _, _, _ = body_bvh.ray_cast(Vector((xx, -3.2, zz)), Vector((0, 1, 0)), 2.5)
        if h is not None and -2.26 < h.y < -1.90:
            return min(h.y, fallback_y)
        return fallback_y

    perim_u = []
    # Top edge (L -> R)
    for k in range(13):
        t = k / 12.0
        xx = ux1 * (1.0 - 2.0 * t)
        zz = uz_top + 0.002 - 0.004 * (abs(xx) / ux1) ** 2.2
        yy = _nose_y(xx, zz + 0.008, _upper_y(xx, zz)) - 0.005
        perim_u.append(Vector((xx, yy, zz)))
    # Right side (top -> bot, gracefully tapered inward like GT double-arch!)
    for k in range(1, 7):
        t = k / 6.0
        zz = uz_top - (uz_top - uz_bot) * t
        xx = -(ux1 - 0.036 * (t ** 1.15))
        yy = _nose_y(xx - 0.012, zz, _upper_y(xx, zz)) - 0.005
        perim_u.append(Vector((xx, yy, zz)))
    # Bottom edge (R -> L)
    for k in range(1, 13):
        t = k / 12.0
        xx = -(ux1 - 0.036) * (1.0 - 2.0 * t)
        zz = uz_bot - 0.002 + 0.003 * (abs(xx) / (ux1 - 0.036)) ** 2.0
        yy = _nose_y(xx, zz - 0.010, _upper_y(xx, zz)) - 0.005
        perim_u.append(Vector((xx, yy, zz)))
    # Left side (bot -> top)
    for k in range(1, 7):
        t = k / 6.0
        zz = uz_bot + (uz_top - uz_bot) * t
        xx = (ux1 - 0.036 * ((1.0 - t) ** 1.15))
        yy = _nose_y(xx + 0.012, zz, _upper_y(xx, zz)) - 0.005
        perim_u.append(Vector((xx, yy, zz)))
    perim_u.append(perim_u[0])
    CP.add_tube_along_curve(bm_ch, perim_u, 0.0095, segs=8, mat_idx=0, cap_ends=False, aspect=(1.10, 0.90))

    # Crisp subtle lower-chin satin-chrome accent strip framing the lower intake bottom edge (matching `ref_coupe_front34.jpg`!)
    def _lower_y(x, z):
        t_z = max(0.0, min(1.0, (z - 0.365) / (0.563 - 0.365)))
        return -2.238 + 0.056 * t_z + 0.36 * (x * x)

    low_lip_pts = []
    for k in range(17):
        u = -1.0 + 2.0 * (k / 16.0)
        xx = u * 0.615
        zz = 0.364 + 0.012 * (u * u)
        yy = _nose_y(xx, zz - 0.008, _lower_y(xx, zz)) - 0.004
        low_lip_pts.append(Vector((xx, yy, zz)))
    CP.add_tube_along_curve(bm_ch, low_lip_pts, 0.0056, segs=6, mat_idx=0, cap_ends=True, aspect=(1.2, 0.7))

    bmesh.ops.remove_doubles(bm_ch, verts=bm_ch.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_ch, faces=bm_ch.faces)
    CP.create_mesh_obj('Grille_ChromeTrim', bm_ch, [mats['chrome']], smooth_angle_deg=45.0)

    # 3) Crisp 3D recessed dark diamond-honeycomb sports mesh inside BOTH upper grille & lower intake!
    bm_gb = bmesh.new()
    # Upper grille diamond mesh (`x in [-0.405, 0.405], z in [0.584, 0.670]`)
    spacing_u = 0.032
    for sgn in (1.0, -1.0):
        c_val = -0.58
        while c_val <= 0.58:
            pts = []
            for k in range(9):
                zz = 0.584 + (0.670 - 0.584) * (k / 8.0)
                xx = c_val + sgn * 1.45 * (zz - 0.584)
                hw_z = ux1 - 0.016 - 0.034 * max(0.0, (uz_top - zz) / (uz_top - uz_bot))
                if abs(xx) <= hw_z:
                    pts.append((xx, zz))
            if len(pts) >= 2:
                rings = []
                for xx, zz in pts:
                    yy = _upper_y(xx, zz) + 0.006
                    rings.append([
                        Vector((xx - 0.0032, yy + 0.018, zz + 0.0026)),
                        Vector((xx - 0.0032, yy,         zz + 0.0026)),
                        Vector((xx + 0.0032, yy,         zz - 0.0026)),
                        Vector((xx + 0.0032, yy + 0.018, zz - 0.0026)),
                    ])
                CP.add_loft(bm_gb, rings, mat_idx=0, cap_start=False, cap_end=False, smooth=False)
            c_val += spacing_u
    bmesh.ops.remove_doubles(bm_gb, verts=bm_gb.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_gb, faces=bm_gb.faces)
    CP.create_mesh_obj('Grille_Front_Bars', bm_gb, [mats['trim_gloss']], smooth_angle_deg=35.0)

    # Lower intake 3D dark sports honeycomb mesh (`x in [-0.605, 0.605], z in [0.376, 0.550]`, cleanly recessed behind PlateFront!)
    bm_lb = bmesh.new()
    spacing_l = 0.036
    for sgn in (1.0, -1.0):
        c_val = -0.88
        while c_val <= 0.88:
            pts = []
            for k in range(11):
                zz = 0.376 + (0.550 - 0.376) * (k / 10.0)
                xx = c_val + sgn * 1.35 * (zz - 0.376)
                t_z = (zz - 0.376) / (0.550 - 0.376)
                hw_z = 0.575 + 0.032 * math.sin(math.pi * t_z) - 0.045 * (t_z ** 1.6)
                # Keep mesh strictly clear behind opaque PlateMountFront/PlateFront (`|x| < 0.178, z > 0.415`) -> ZERO dot poke!
                if abs(xx) <= hw_z and not (abs(xx) < 0.178 and zz > 0.412):
                    pts.append((xx, zz))
            if len(pts) >= 2:
                rings = []
                for xx, zz in pts:
                    yy = _lower_y(xx, zz) + 0.018
                    rings.append([
                        Vector((xx - 0.0034, yy + 0.018, zz + 0.0028)),
                        Vector((xx - 0.0034, yy,         zz + 0.0028)),
                        Vector((xx + 0.0034, yy,         zz - 0.0028)),
                        Vector((xx + 0.0034, yy + 0.018, zz - 0.0028)),
                    ])
                CP.add_loft(bm_lb, rings, mat_idx=0, cap_start=False, cap_end=False, smooth=False)
            c_val += spacing_l
    bmesh.ops.remove_doubles(bm_lb, verts=bm_lb.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_lb, faces=bm_lb.faces)
    CP.create_mesh_obj('Intake_Lower_Bars', bm_lb, [mats['trim_black']], smooth_angle_deg=35.0)

    # 4) Solid faceted 3D polished silver diamond nose crest (`Emblem_Front`) seated proudly on HoodSkin front nose!
    #    Parented to `Hood` so it lifts cleanly with the hood & gleams clearly above the chrome grille (`ref_coupe_front34.jpg`!)
    hskin = bpy.data.objects.get('HoodSkin')
    hood_piv = bpy.data.objects.get('Hood')
    hbvh = build_body_bvh([hskin]) if hskin is not None else body_bvh
    h_em, n_em, _, _ = hbvh.ray_cast(Vector((0.0, -1.985, 1.50)), Vector((0.0, 0.0, -1.0)), 1.5)
    if h_em is not None:
        em_pos = h_em + Vector((0.0, 0.0, 0.0015))
        em_n = (n_em if n_em.z > 0 else -n_em).normalized()
    else:
        em_pos = Vector((0.0, -1.985, 0.715))
        em_n = Vector((0.0, -0.35, 0.94)).normalized()
    bm_ef = bmesh.new()
    add_solid_diamond_crest(bm_ef, em_pos, em_n, width=0.046, height=0.068, thickness=0.0085, mat_idx=0)
    bmesh.ops.recalc_face_normals(bm_ef, faces=bm_ef.faces)
    CP.create_mesh_obj('Emblem_Front', bm_ef, [mats['chrome']], parent=hood_piv, local_space=False, smooth_angle_deg=25.0)

    # 5) Deep sculpted dark honeycomb lower corner air curtains (`Intake_Front_L/R_Housing` + `Intake_Front_L/R_Grille`)
    #    Built as a super-lean 36-tri single-manifold pillowed dark `VehicleVoid` pod (+8.5 mm proud at center)
    #    with chamfered piano-black perimeter bezel so it suffers 0% decimation on LOD1 (36t cap!) and stays
    #    100% solid dark across LOD0, LOD1, AND LOD2 — crowned by full 3D diamond honeycomb on `Intake_Front_*_Grille`!
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_ih = bmesh.new()
        bm_ig = bmesh.new()

        def _bumper_pt(x_abs, zz):
            h, n, _, _ = body_bvh.ray_cast(Vector((sx * x_abs, -3.2, zz)), Vector((0, 1, 0)), 2.5)
            if h is not None and -2.28 < h.y < -1.75:
                return h, (n if n.y < 0 else -n).normalized()
            return Vector((sx * x_abs, -2.09 + 0.55 * (x_abs - 0.64), zz)), Vector((sx * 0.42, -0.90, 0.08)).normalized()

        # Super-lean 3x1 (6 quads -> 12 tris) pillowed dark `VehicleVoid` core + 1-ring chamfered `trim_gloss` outer skirt (16 tris) = 28 tris!
        # Strictly <= LOD1 36t cap -> ZERO decimation collapse on LOD1 and solid dark on LOD2!
        u_vals = (0.0, 0.34, 0.68, 1.0)
        v_vals = (0.0, 1.0)
        inner_top, inner_bot = [], []
        outer_top, outer_bot = [], []
        for u in u_vals:
            xa = 0.654 + (0.848 - 0.654) * u
            z_lo = 0.368 + 0.016 * (u ** 1.4)
            z_hi = 0.448 + 0.026 * math.sin(math.pi * min(1.0, u * 1.15)) - 0.012 * (u ** 2)
            bulge = 0.0095 + 0.0035 * math.sin(math.pi * u)  # convex pillow clears curved bumper on L0/1/2!
            hp_b, hn_b = _bumper_pt(xa, z_lo)
            hp_t, hn_t = _bumper_pt(xa, z_hi)
            inner_bot.append(bm_ih.verts.new(hp_b + hn_b * bulge))
            inner_top.append(bm_ih.verts.new(hp_t + hn_t * bulge))
            # Outer piano-black chamfer skirt anchored cleanly into painted bumper (`-3 mm`)
            x_pad = (-0.008 if u == 0.0 else (0.008 if u == 1.0 else 0.0))
            hp_bo, hn_bo = _bumper_pt(xa + x_pad, z_lo - 0.007)
            hp_to, hn_to = _bumper_pt(xa + x_pad, z_hi + 0.007)
            outer_bot.append(bm_ih.verts.new(hp_bo - hn_bo * 0.003))
            outer_top.append(bm_ih.verts.new(hp_to - hn_to * 0.003))
        # Dark void center panels (mat_idx=1) + chamfered piano-black perimeter bevel (mat_idx=0)
        for ix in range(len(u_vals) - 1):
            for quad, mi in (
                ((inner_bot[ix], inner_bot[ix + 1], inner_top[ix + 1], inner_top[ix]), 1),
                ((outer_bot[ix], outer_bot[ix + 1], inner_bot[ix + 1], inner_bot[ix]), 0),
                ((inner_top[ix], inner_top[ix + 1], outer_top[ix + 1], outer_top[ix]), 0),
            ):
                try:
                    f = bm_ih.faces.new(quad if sx > 0 else list(reversed(quad)))
                    f.material_index = mi; f.smooth = (mi == 1)
                except ValueError:
                    pass
        # Left & right end bevel caps
        for quad in (
            (outer_bot[0], inner_bot[0], inner_top[0], outer_top[0]),
            (inner_bot[-1], outer_bot[-1], outer_top[-1], inner_top[-1]),
        ):
            try:
                f = bm_ih.faces.new(quad if sx > 0 else list(reversed(quad)))
                f.material_index = 0; f.smooth = False
            except ValueError:
                pass
        bmesh.ops.remove_doubles(bm_ih, verts=bm_ih.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_ih, faces=bm_ih.faces)
        CP.create_mesh_obj(f'Intake_Front_{side}_Housing', bm_ih, [mats['trim_gloss'], mats['void']], smooth_angle_deg=42.0)

        # Crisp 3D dark diagonal diamond honeycomb mesh across the corner air curtain (LOD0 detail, dropped on L1/2!)
        for sgn_d in (1.0, -1.0):
            for idx_d in range(-5, 9):
                pts_d = []
                for k in range(7):
                    v = 0.08 + 0.84 * (k / 6.0)
                    u = 0.14 * idx_d + sgn_d * 0.42 * v
                    if 0.04 <= u <= 0.96:
                        xa = 0.654 + (0.848 - 0.654) * u
                        z_lo = 0.368 + 0.016 * (u ** 1.4)
                        z_hi = 0.448 + 0.026 * math.sin(math.pi * min(1.0, u * 1.15)) - 0.012 * (u ** 2)
                        zz = z_lo + (z_hi - z_lo) * v
                        hp, hn = _bumper_pt(xa, zz)
                        bulge = 0.0108 + 0.0035 * math.sin(math.pi * u)
                        pts_d.append(hp + hn * bulge)
                if len(pts_d) >= 2:
                    CP.add_tube_along_curve(bm_ig, pts_d, 0.0028, segs=4, mat_idx=0, cap_ends=False)
        bmesh.ops.remove_doubles(bm_ig, verts=bm_ig.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_ig, faces=bm_ig.faces)
        CP.create_mesh_obj(f'Intake_Front_{side}_Grille', bm_ig, [mats['trim_black']], smooth_angle_deg=35.0)

    # 6) Matte-black PlateMountFront + nudge PlateFront cleanly forward (`proudMm = 5.3 mm`, zero clipping teeth!)
    #    + razor-crisp tilted 4-rail mitered PlateFront_Frame!
    pmf = bpy.data.objects.get('PlateMountFront')
    if pmf is not None and pmf.type == 'MESH':
        pmf.data.materials.clear()
        pmf.data.materials.append(mats['trim_black'])
        pmf.data.update()

    pf = bpy.data.objects.get('PlateFront')
    if pf is not None and pf.type == 'MESH':
        # Nudge PlateFront cleanly forward -1.8 mm along -Y so proudMm = 5.3 mm (zero mount teeth poking top edge!)
        mw_pf = pf.matrix_world.copy()
        mw_pf.translation.y -= 0.0018
        pf.matrix_world = mw_pf
        bpy.context.view_layer.update()
        pmw = pf.matrix_world
        lpts = [v.co for v in pf.data.vertices]
        px0, px1 = min(p.x for p in lpts), max(p.x for p in lpts)
        pz0, pz1 = min(p.z for p in lpts), max(p.z for p in lpts)
        py_front = min(p.y for p in lpts)
        bm_pf = bmesh.new()
        fw, fd = 0.0068, 0.0065
        o_pts = [
            Vector((px0 - fw, py_front, pz0 - fw)),
            Vector((px1 + fw, py_front, pz0 - fw)),
            Vector((px1 + fw, py_front, pz1 + fw)),
            Vector((px0 - fw, py_front, pz1 + fw)),
        ]
        i_pts = [
            Vector((px0 + 0.001, py_front, pz0 + 0.001)),
            Vector((px1 - 0.001, py_front, pz0 + 0.001)),
            Vector((px1 - 0.001, py_front, pz1 - 0.001)),
            Vector((px0 + 0.001, py_front, pz1 - 0.001)),
        ]
        dy_f = Vector((0.0, -0.0015, 0.0))
        dy_b = Vector((0.0,  fd,     0.0))
        for k in range(4):
            k2 = (k + 1) % 4
            vf = [bm_pf.verts.new(pmw @ (p + dy_f)) for p in (o_pts[k], o_pts[k2], i_pts[k2], i_pts[k])]
            vb = [bm_pf.verts.new(pmw @ (p + dy_b)) for p in (o_pts[k], o_pts[k2], i_pts[k2], i_pts[k])]
            for quad in (
                (vf[0], vf[1], vf[2], vf[3]),
                (vb[0], vb[1], vf[1], vf[0]),
                (vf[3], vf[2], vb[2], vb[3]),
            ):
                try:
                    f = bm_pf.faces.new(quad)
                    f.material_index = 0; f.smooth = False
                except ValueError:
                    pass
        bmesh.ops.remove_doubles(bm_pf, verts=bm_pf.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_pf, faces=bm_pf.faces)
        CP.create_mesh_obj('PlateFront_Frame', bm_pf, [mats['trim_black']], smooth_angle_deg=35.0)


# ---------------------------------------------------------------------------
# 3. Flowing Fastback Coupe Greenhouse, Chrome DLO with Rear Quarter Kink & Glass
# ---------------------------------------------------------------------------

def upgrade_coupe_glass_and_dlo(body_bvh, mats):
    """Upgrade all coupe glass panes to clean single-sheet manifold geometry with ceramic frit
    borders & rubber seals, and sculpt the continuous bright-chrome coupe perimeter DLO molding
    with iconic rear quarter crescent/Hofmeister kink (`ref_coupe_side.jpg`, `ref_coupe_rear34.jpg`)!
    """
    CP.remove_by_prefix(('DLO_', 'Windscreen_Frit', 'Windscreen_Seal', 'RearWindow_Frit', 'RearWindow_Seal'))

    # 1) Clean single-sheet manifold glass reclamation & material calibration on all 6 panes
    for gnm, gmat in (
        ('Windscreen',       mats['glass']),
        ('RearWindow',       mats['glass_tint']),
        ('Window_FL',        mats['glass']),
        ('Window_FR',        mats['glass']),
        ('Glass_Quarter_RL', mats['glass_tint']),
        ('Glass_Quarter_RR', mats['glass_tint']),
    ):
        gob = bpy.data.objects.get(gnm)
        if gob is None or gob.type != 'MESH':
            continue
        # Remove thick inner glass layer & keep sleek outer crystal sheet
        me = gob.data; mw = gob.matrix_world; rot = mw.to_3x3()
        center = Vector((0.0, 0.25, 0.72))
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.normal_update()
        # Keep outward-facing glass faces & thin border trim; drop inward duplicate wall
        to_del = []
        for f in bm.faces:
            wc = mw @ f.calc_center_median()
            wn = (rot @ f.normal).normalized()
            if (wc - center).normalized().dot(wn) < -0.15:
                to_del.append(f)
        if to_del and len(to_del) < int(len(bm.faces) * 0.85):
            bmesh.ops.delete(bm, geom=to_del, context='FACES')
            bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
            bm.to_mesh(me)
        bm.free()
        # Assign crystal glass material to glass slots and dark rubber to trim slots
        for i, m in enumerate(me.materials):
            if m is not None and 'Glass' in m.name:
                me.materials[i] = gmat
            elif m is not None and 'Trim' in m.name:
                me.materials[i] = mats['trim_black']
        for p in me.polygons:
            p.use_smooth = True
        me.update()
        CP.decimate_smooth_pane_preserve_boundary(gob, ratio=0.55)
        CP.apply_class_a_normals(gob, crease_deg=45.0)

    # 2) Windshield & RearWindow flush rubber seals & dark ceramic frit perimeter strips
    for gnm in ('Windscreen', 'RearWindow'):
        gob = bpy.data.objects.get(gnm)
        if gob is None or gob.type != 'MESH':
            continue
        mw = gob.matrix_world
        bm_s = bmesh.new()
        bm_tmp = bmesh.new()
        bm_tmp.from_mesh(gob.data)
        bedges = [e for e in bm_tmp.edges if e.is_boundary]
        # Walk boundary edges cleanly into a slim flush rubber gasket
        for e in bedges:
            p0 = mw @ e.verts[0].co
            p1 = mw @ e.verts[1].co
            if (p1 - p0).length > 1e-4:
                CP.add_tube_along_curve(bm_s, [p0, p1], 0.0055, segs=5, mat_idx=0, cap_ends=False)
        bm_tmp.free()
        bmesh.ops.remove_doubles(bm_s, verts=bm_s.verts, dist=2e-3)
        bmesh.ops.recalc_face_normals(bm_s, faces=bm_s.faces)
        CP.create_mesh_obj(f'{gnm}_Seal', bm_s, [mats['trim_black']], smooth_angle_deg=45.0)

    # 3) Continuous Bright-Chrome Coupe Perimeter DLO Surround + Sculptural Rear Quarter Crescent Kink!
    #    Traces EXACT real BVH boundary of Window_FL/FR + Glass_Quarter_RL/RR on both sides!
    bm_dlo_ch = bmesh.new()
    bm_dlo_rb = bmesh.new()
    bm_dlo_bp = bmesh.new()

    for sx in (1.0, -1.0):
        w_fl = bpy.data.objects.get('Window_FL' if sx > 0 else 'Window_FR')
        g_qr = bpy.data.objects.get('Glass_Quarter_RL' if sx > 0 else 'Glass_Quarter_RR')
        if w_fl is None or g_qr is None:
            continue
        pts_all = [w_fl.matrix_world @ v.co for v in w_fl.data.vertices] + [g_qr.matrix_world @ v.co for v in g_qr.data.vertices]
        y_min = min(p.y for p in pts_all)
        y_max = max(p.y for p in pts_all)

        # Sample top arch curve & lower beltline curve directly from real glass vertices + project cleanly onto Body!
        n_samp = 22
        top_pts = []
        bot_pts = []
        for k in range(n_samp + 1):
            t = k / n_samp
            yy = y_min + (y_max - y_min) * t
            band = [p for p in pts_all if abs(p.y - yy) < 0.055]
            if not band:
                continue
            phi = max(band, key=lambda q: q.z)
            plo = min(band, key=lambda q: q.z)
            # Snap X subtly outward (+3.5 mm) so chrome molding crowns the glass edge with zero burial!
            top_pts.append(Vector((phi.x + sx * 0.0045, yy, phi.z + 0.002)))
            bot_pts.append(Vector((plo.x + sx * 0.0055, yy, plo.z - 0.002)))

        # Smooth 2 passes on sampled curves for liquid-smooth coupe roofline flow
        for arr in (top_pts, bot_pts):
            for _ in range(2):
                cp_a = [p.copy() for p in arr]
                for idx in range(1, len(arr) - 1):
                    arr[idx] = cp_a[idx - 1] * 0.25 + cp_a[idx] * 0.50 + cp_a[idx + 1] * 0.25

        # Add signature sculpted rear quarter crescent/Hofmeister kink flush on Body (NEVER peeking above roofline!)
        p_t_end = top_pts[-1]
        p_b_end = bot_pts[-1]
        y_kink = y_max + 0.042
        z_kink = min(p_t_end.z - 0.014, 0.50 * p_t_end.z + 0.50 * p_b_end.z + 0.004)
        h_k, _, _, _ = body_bvh.ray_cast(Vector((sx * 1.8, y_kink, z_kink)), Vector((-sx, 0, 0)), 2.0)
        x_kink = (h_k.x + sx * 0.0022) if (h_k is not None and 0.62 < abs(h_k.x) < 0.88) else (0.5 * (p_t_end.x + p_b_end.x))
        p_kink = Vector((x_kink, y_kink, z_kink))
        p_kink_lo = Vector((p_b_end.x + sx * 0.0025, y_max - 0.032, p_b_end.z - 0.003))

        # Smooth front A-pillar corner tucked cleanly aft behind mirror sail (`audit_close_mirror.png` — ZERO base spike!)
        p_a_mid = Vector((0.5 * (top_pts[0].x + bot_pts[0].x) + sx * 0.001, y_min + 0.016, 0.5 * (top_pts[0].z + bot_pts[0].z) - 0.010))
        p_a_bot = Vector((bot_pts[0].x + sx * 0.001, y_min + 0.028, bot_pts[0].z + 0.002))

        # Continuous bright chrome loop: slanted A-pillar corner -> sweeping coupe arch -> crescent kink -> beltline!
        dlo_loop = [p_a_bot, p_a_mid] + top_pts[1:] + [p_kink, p_kink_lo] + list(reversed(bot_pts[1:-1])) + [p_a_bot]
        radii_ch = []
        n_top = len(top_pts) + 1
        for idx in range(len(dlo_loop)):
            if n_top - 2 <= idx <= n_top + 2:
                radii_ch.append(0.0105)  # signature sculptural bright chrome coupe quarter kink!
            else:
                radii_ch.append(0.0066)
        CP.add_tube_along_curve(bm_dlo_ch, dlo_loop, radii_ch, segs=7, mat_idx=0, cap_ends=False, aspect=(0.68, 1.28))

        # Inner flush matte-black rubber weatherstrip tucked cleanly just inside the chrome DLO molding
        rb_top = [Vector((p.x - sx * 0.0025, p.y, p.z - 0.006)) for p in top_pts[1:-1]]
        rb_bot = [Vector((p.x - sx * 0.0025, p.y, p.z + 0.005)) for p in bot_pts[1:-1]]
        if len(rb_top) >= 2:
            CP.add_tube_along_curve(bm_dlo_rb, rb_top, 0.0048, segs=5, mat_idx=0, cap_ends=True)
        if len(rb_bot) >= 2:
            CP.add_tube_along_curve(bm_dlo_rb, rb_bot, 0.0045, segs=5, mat_idx=0, cap_ends=True)

        # Slim piano-black B-pillar divider (`DLO_PillarGloss` — preserved cleanly on LOD0/1/2!)
        # Spans vertically between Window_FL rear edge (y ~ 0.55) & Glass_Quarter_RL front edge (y ~ 0.54)
        b_rings = []
        for k in range(7):
            u = k / 6.0
            zz = 0.996 + (1.304 - 0.996) * u
            yy_c = 0.552 - 0.075 * (u ** 1.15)  # authentic subtle aft-to-fore coupe B-pillar cant!
            xx_c = sx * (0.842 - (0.842 - 0.680) * (u ** 1.12))
            hw_y = 0.024 * (1.0 - 0.15 * u)
            ring = [
                Vector((xx_c - sx * 0.005, yy_c - hw_y, zz)),
                Vector((xx_c + sx * 0.004, yy_c - hw_y, zz)),
                Vector((xx_c + sx * 0.004, yy_c + hw_y, zz)),
                Vector((xx_c - sx * 0.005, yy_c + hw_y, zz)),
            ]
            if sx < 0:
                ring = list(reversed(ring))
            b_rings.append(ring)
        CP.add_loft(bm_dlo_bp, b_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)

    bmesh.ops.remove_doubles(bm_dlo_ch, verts=bm_dlo_ch.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_dlo_ch, faces=bm_dlo_ch.faces)
    CP.create_mesh_obj('DLO_ChromeTrim', bm_dlo_ch, [mats['chrome']], smooth_angle_deg=45.0)

    bmesh.ops.remove_doubles(bm_dlo_rb, verts=bm_dlo_rb.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_dlo_rb, faces=bm_dlo_rb.faces)
    CP.create_mesh_obj('DLO_RubberSeal', bm_dlo_rb, [mats['trim_black']], smooth_angle_deg=45.0)

    bmesh.ops.remove_doubles(bm_dlo_bp, verts=bm_dlo_bp.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_dlo_bp, faces=bm_dlo_bp.faces)
    CP.create_mesh_obj('DLO_PillarGloss', bm_dlo_bp, [mats['trim_gloss']], smooth_angle_deg=40.0)


# ---------------------------------------------------------------------------
# 4. Jewelled Deep Crimson-Ruby Crystal 3D Coupe Taillamps (`Lamp_Tail` + `Lamp_TailSide`)
# ---------------------------------------------------------------------------

def build_coupe_taillamps(mats):
    """Replace flat orange toy lenses & giant silver bullseyes with razor-sharp deep crimson-ruby
    crystal 3D layered OLED coupe taillights flowing continuously across `Lamp_Tail_L/R` &
    `Lamp_TailSide_L/R` (strictly BVH-clamped behind crystal ruby lenses, zero corner poke!).
    """
    CP.remove_by_prefix((
        'Lamp_Tail_L_Bar', 'Lamp_Tail_R_Bar',
        'Lamp_Tail_L_Bezel', 'Lamp_Tail_R_Bezel',
        'Lamp_Tail_L_Core', 'Lamp_Tail_R_Core',
        'Lamp_Tail_L_Projector', 'Lamp_Tail_R_Projector',
        'Lamp_Tail_L_Reflector', 'Lamp_Tail_R_Reflector',
        'Lamp_Tail_L_Optics', 'Lamp_Tail_R_Optics',
        'Lamp_TailSide_L_Bar', 'Lamp_TailSide_R_Bar',
        'Lamp_TailSide_L_Optics', 'Lamp_TailSide_R_Optics',
    ))

    for side, sx in (('L', 1.0), ('R', -1.0)):
        rear_lens = bpy.data.objects.get(f'Lamp_Tail_{side}')
        rear_hous = bpy.data.objects.get(f'Lamp_Tail_{side}_Housing')
        side_lens = bpy.data.objects.get(f'Lamp_TailSide_{side}')
        side_hous = bpy.data.objects.get(f'Lamp_TailSide_{side}_Housing')
        if rear_lens is None:
            continue

        for lo in (rear_lens, side_lens):
            if lo is not None:
                lo.data.materials.clear()
                lo.data.materials.append(mats['tail_lens'])
                for p in lo.data.polygons:
                    p.use_smooth = True
                CP.apply_class_a_normals(lo, crease_deg=42.0)
        for ho in (rear_hous, side_hous):
            if ho is not None:
                ho.data.materials.clear()
                ho.data.materials.append(mats['trim_black'])
                ho.data.update()

        # Scan real Lamp_Tail rear lens via local BVH
        rbvh = CP.obj_bvh_local(rear_lens)
        rmw = rear_lens.matrix_world
        rinv = rmw.inverted()
        rbb = [rmw @ Vector(c) for c in rear_lens.bound_box]
        rx0 = min(abs(p.x) for p in rbb) + 0.018
        rx1 = max(abs(p.x) for p in rbb) - 0.024
        rz0 = min(p.z for p in rbb)
        rz1 = max(p.z for p in rbb)
        ry_max = max(p.y for p in rbb)

        def _hit_rear(abs_x, zz):
            o_l = rinv @ Vector((sx * abs_x, ry_max + 0.5, zz))
            d_l = (rinv.to_3x3() @ Vector((0, -1, 0))).normalized()
            h, _, _, _ = rbvh.ray_cast(o_l, d_l, 1.5)
            return (rmw @ h) if h is not None else None

        def _rear_span(abs_x):
            hits = []
            for k in range(25):
                zz = rz0 + (rz1 - rz0) * (k / 24.0)
                p = _hit_rear(abs_x, zz)
                if p is not None:
                    hits.append((zz, p.y))
            return (hits[0][0], hits[-1][0], hits[len(hits) // 2][1]) if hits else None

        bm_o = bmesh.new()
        # Mats: 0=VehicleTaillamp (glowing crimson 3D LED light-guides), 1=VehicleTrimGloss (dark smoked inner bezel),
        #       2=VehicleReverse (slim crisp inner white reverse accent), 3=VehicleIndicator (outer amber signal blade)
        pts_upper = []
        pts_lower = []
        pts_mid_mask_hi = []
        pts_mid_mask_lo = []
        pts_rev = []
        for k in range(13):
            t = k / 12.0
            ax = rx0 + (rx1 - rx0) * t
            sp = _rear_span(ax)
            if sp is None:
                continue
            z0s, z1s, ym = sp
            hh = z1s - z0s
            if hh < 0.025:
                continue
            z_u = z0s + hh * 0.72
            z_l = z0s + hh * 0.28
            pu = _hit_rear(ax, z_u)
            pl = _hit_rear(ax, z_l)
            if pu is not None:
                pts_upper.append(Vector((sx * ax, pu.y - 0.018, z_u)))
                pts_mid_mask_hi.append(Vector((sx * ax, pu.y - 0.032, z1s - 0.008)))
            if pl is not None:
                pts_lower.append(Vector((sx * ax, pl.y - 0.018, z_l)))
                pts_mid_mask_lo.append(Vector((sx * ax, pl.y - 0.032, z0s + 0.008)))
            if 0.08 <= t <= 0.44:
                z_r = z0s + hh * 0.48
                pr = _hit_rear(ax, z_r)
                if pr is not None:
                    pts_rev.append(Vector((sx * ax, pr.y - 0.022, z_r)))

        if len(pts_mid_mask_hi) >= 2 and len(pts_mid_mask_lo) >= 2:
            n_m = min(len(pts_mid_mask_hi), len(pts_mid_mask_lo))
            CP.add_loft(bm_o, [pts_mid_mask_hi[:n_m], pts_mid_mask_lo[:n_m]], mat_idx=1, cap_start=False, cap_end=False, smooth=True)
        # Signature sweeping twin crimson OLED light-guide blades (joined seamlessly at outer tip into a C-hook!)
        if len(pts_upper) >= 2 and len(pts_lower) >= 2:
            c_loop = pts_upper + list(reversed(pts_lower))
            CP.add_tube_along_curve(bm_o, c_loop, 0.0068, segs=8, mat_idx=0, cap_ends=True, aspect=(0.85, 1.25))
            # Secondary subtle inner smoked optical divider rib for 3D multi-layer crystal depth
            CP.add_tube_along_curve(bm_o, [p + Vector((0.0, -0.008, 0.0)) for p in pts_upper], 0.0038, segs=5, mat_idx=1, cap_ends=True)
        if len(pts_rev) >= 2:
            CP.add_tube_along_curve(bm_o, pts_rev, 0.0046, segs=6, mat_idx=2, cap_ends=True, aspect=(0.75, 1.35))

        bmesh.ops.remove_doubles(bm_o, verts=bm_o.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_o, faces=bm_o.faces)
        CP.create_mesh_obj(
            f'Lamp_Tail_{side}_Optics', bm_o,
            [mats['tail_emit'], mats['trim_gloss'], mats['reverse']],
            smooth_angle_deg=40.0
        )

        # Wrap-around quarter side taillamp (`Lamp_TailSide_L/R_Optics`) continuing the glowing crimson C-blade!
        if side_lens is not None:
            sbvh = CP.obj_bvh_local(side_lens)
            smw = side_lens.matrix_world
            sinv = smw.inverted()
            sbb = [smw @ Vector(c) for c in side_lens.bound_box]
            sy0 = min(p.y for p in sbb) + 0.022
            sy1 = max(p.y for p in sbb) - 0.014
            sz0 = min(p.z for p in sbb)
            sz1 = max(p.z for p in sbb)
            sx_max = max(abs(p.x) for p in sbb)

            def _hit_side(yy, zz):
                o_l = sinv @ Vector((sx * (sx_max + 0.5), yy, zz))
                d_l = (sinv.to_3x3() @ Vector((-sx, 0, 0))).normalized()
                h, _, _, _ = sbvh.ray_cast(o_l, d_l, 1.5)
                return (smw @ h) if h is not None else None

            bm_so = bmesh.new()
            s_hi, s_lo = [], []
            for k in range(9):
                t = k / 8.0
                yy = sy0 + (sy1 - sy0) * t
                hits = []
                for j in range(17):
                    zz = sz0 + (sz1 - sz0) * (j / 16.0)
                    p = _hit_side(yy, zz)
                    if p is not None:
                        hits.append((zz, p.x))
                if len(hits) >= 2:
                    z0s, z1s = hits[0][0], hits[-1][0]
                    zu = z0s + (z1s - z0s) * 0.68
                    zl = z0s + (z1s - z0s) * 0.34
                    pu = _hit_side(yy, zu)
                    pl = _hit_side(yy, zl)
                    if pu is not None:
                        s_hi.append(Vector((pu.x - sx * 0.016, yy, zu)))
                    if pl is not None:
                        s_lo.append(Vector((pl.x - sx * 0.016, yy, zl)))
            if len(s_hi) >= 2:
                CP.add_tube_along_curve(bm_so, s_hi, 0.0058, segs=6, mat_idx=0, cap_ends=True)
            if len(s_lo) >= 2:
                CP.add_tube_along_curve(bm_so, s_lo, 0.0052, segs=6, mat_idx=0, cap_ends=True)
            if len(bm_so.verts) > 0:
                bmesh.ops.remove_doubles(bm_so, verts=bm_so.verts, dist=1e-5)
                bmesh.ops.recalc_face_normals(bm_so, faces=bm_so.faces)
                CP.create_mesh_obj(f'Lamp_TailSide_{side}_Optics', bm_so, [mats['tail_emit']], smooth_angle_deg=40.0)


# ---------------------------------------------------------------------------
# 5. Integrated Flush Ducktail Lip Spoiler, Decklid Crest, Gloss-Black Diffuser & Twin Chrome Exhausts
# ---------------------------------------------------------------------------

def build_coupe_rear_architecture(body_bvh, trunk_pivot, mats):
    """Build grand-touring coupe rear architecture matching `ref_coupe_rear34.jpg`:
      - Subtle flush integrated body-color trunk ducktail lip spoiler (`DeckSpoiler` on `Trunk`)
        + razor-slim recessed ruby `Lamp_CHMSL` tucked on its center trailing edge
      - Solid faceted 3D polished silver diamond decklid crest (`Emblem_Rear` on `Trunk`)
      - Sculpted piano-black contoured wrap-around rear diffuser valence (`Diffuser_Face_Housing`, kept on LOD2!)
      - Twin large 360°-round thick-walled polished chrome exhaust tips (`Exhaust_L`, `Exhaust_R`, kept on LOD2!)
      - Slim outer ruby rear bumper reflectors (`RearReflector_L/R`) + subtle dark recessed corner vents
      - Crisp 4-rail mitered matte-black `PlateRear_Frame` + overhead `PlateRear_Lamps`
    """
    CP.remove_by_prefix((
        'DeckSpoiler', 'Emblem_Rear', 'Diffuser_Rear_Housing', 'Diffuser_Face_Housing',
        'Exhaust_', 'RearReflector_', 'PlateRear_Frame', 'PlateRear_Lamps',
    ))

    tskin = bpy.data.objects.get('TrunkSkin')
    tbvh = build_body_bvh([tskin]) if tskin is not None else body_bvh

    # 1) Subtle, sensual flush integrated body-color trunk ducktail lip spoiler (`DeckSpoiler`, parented to Trunk!)
    #    Spans cleanly across TrunkSkin (`|x| <= 0.392`) so it opens cleanly with Trunk and NEVER clips Body!
    bm_sp = bmesh.new()
    sp_rings = []
    n_x = 18
    for k in range(n_x + 1):
        u = -1.0 + 2.0 * (k / n_x)
        xx = u * 0.390
        taper = max(0.20, 1.0 - 0.72 * (abs(u) ** 2.6))
        # Sample exact TrunkSkin deck curve from y = 2.06 .. 2.20
        pts_deck = []
        for yy_q in (2.065, 2.135, 2.195):
            h_d, _, _, _ = tbvh.ray_cast(Vector((xx, yy_q, 1.50)), Vector((0, 0, -1)), 1.0)
            pts_deck.append(h_d.z if (h_d is not None and 0.94 < h_d.z < 1.10) else (1.035 - 0.040 * ((yy_q - 2.065) / 0.130)))
        z_f, z_m, z_r = pts_deck
        kick = 0.026 * taper
        ext_y = 0.036 * taper
        ring = [
            Vector((xx, 2.065,         z_f - 0.004)),
            Vector((xx, 2.135,         z_m + kick * 0.42)),
            Vector((xx, 2.195 + ext_y, z_r + kick)),
            Vector((xx, 2.198 + ext_y, z_r + kick - 0.010 * taper)),
            Vector((xx, 2.195,         z_r - 0.008)),
        ]
        sp_rings.append(ring)
    CP.add_loft(bm_sp, sp_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
    bmesh.ops.remove_doubles(bm_sp, verts=bm_sp.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_sp, faces=bm_sp.faces)
    sp_ob = CP.create_mesh_obj(
        'DeckSpoiler', bm_sp, [mats['paint']],
        parent=trunk_pivot, local_space=False, smooth_angle_deg=44.0
    )
    CP.apply_class_a_normals(sp_ob, crease_deg=44.0)

    # Relocate `Lamp_CHMSL` cleanly as a razor-slim flush crimson LED strip centered in the DeckSpoiler trailing lip!
    chmsl = bpy.data.objects.get('Lamp_CHMSL')
    if chmsl is not None:
        CP.remove_obj(chmsl)
    bm_ch = bmesh.new()
    h_c, _, _, _ = tbvh.ray_cast(Vector((0.0, 2.195, 1.50)), Vector((0, 0, -1)), 1.0)
    z_cr = (h_c.z if h_c is not None else 0.992) + 0.021
    CP.add_beveled_box(bm_ch, (0.240, 0.014, 0.010), (0.0, 2.226, z_cr), bevel=0.002, segs=1, mat_idx=0)
    bmesh.ops.recalc_face_normals(bm_ch, faces=bm_ch.faces)
    CP.create_mesh_obj('Lamp_CHMSL', bm_ch, [mats['tail_emit']], parent=trunk_pivot, local_space=False, smooth_angle_deg=35.0)

    # 2) Solid faceted 3D polished silver diamond decklid crest (`Emblem_Rear`, parented to Trunk!)
    h_re, n_re, _, _ = tbvh.ray_cast(Vector((0.0, 3.0, 0.932)), Vector((0, -1, 0)), 1.5)
    em_r_pos = (h_re + Vector((0.0, 0.001, 0.0))) if h_re is not None else Vector((0.0, 2.244, 0.932))
    em_r_n = (n_re if (n_re is not None and n_re.y > 0) else Vector((0.0, 1.0, 0.05))).normalized()
    bm_er = bmesh.new()
    add_solid_diamond_crest(bm_er, em_r_pos, em_r_n, width=0.042, height=0.062, thickness=0.0085, mat_idx=0)
    bmesh.ops.recalc_face_normals(bm_er, faces=bm_er.faces)
    CP.create_mesh_obj('Emblem_Rear', bm_er, [mats['chrome']], parent=trunk_pivot, local_space=False, smooth_angle_deg=25.0)

    # 3) Piano-black sculpted wrap-around rear diffuser valence (`Diffuser_Face_Housing` -> kept on LOD2 at 48t!)
    #    Wraps smoothly across `x = [-0.69, +0.69], z = [0.268, 0.394]` with contoured exhaust arch bays at x = ±0.53!
    bm_df = bmesh.new()
    df_rings = []
    n_df = 28
    for k in range(n_df + 1):
        u = -1.0 + 2.0 * (k / n_df)
        xx = u * 0.688
        # Raycast exact rear bumper curve along lower valance
        h_lo, _, _, _ = body_bvh.ray_cast(Vector((xx, 3.2, 0.305)), Vector((0, -1, 0)), 2.0)
        h_hi, _, _, _ = body_bvh.ray_cast(Vector((xx, 3.2, 0.388)), Vector((0, -1, 0)), 2.0)
        y_hi = h_hi.y if (h_hi is not None and 2.04 < h_hi.y < 2.26) else (2.230 - 0.14 * (u * u))
        y_lo = h_lo.y if (h_lo is not None and 2.00 < h_lo.y < 2.25) else (2.212 - 0.16 * (u * u))
        # Contoured smooth arch lift around twin large round exhaust pipes (`x = ±0.530`)
        ex_dist = abs(abs(xx) - 0.530)
        arch_lift = 0.014 * max(0.0, 1.0 - (ex_dist / 0.095) ** 2)
        z_top = 0.388 - 0.008 * (u * u) + arch_lift * 0.45
        z_bot = 0.256 + 0.010 * (u * u)
        ring = [
            Vector((xx, y_hi - 0.036, z_top)),
            Vector((xx, y_hi + 0.006, z_top - 0.005)),
            Vector((xx, y_lo + 0.009, 0.5 * (z_top + z_bot))),
            Vector((xx, y_lo + 0.004, z_bot + 0.008)),
            Vector((xx, y_lo - 0.065, z_bot)),
        ]
        df_rings.append(ring)
    CP.add_loft(bm_df, df_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
    # 3 subtle sculpted vertical gloss-black central aerodynamic diffuser strakes between the twin exhausts!
    for x_fin in (-0.20, 0.0, 0.20):
        h_f, _, _, _ = body_bvh.ray_cast(Vector((x_fin, 3.2, 0.315)), Vector((0, -1, 0)), 2.0)
        yf = h_f.y if (h_f is not None and 2.15 < h_f.y < 2.26) else 2.220
        CP.add_beveled_box(bm_df, (0.012, 0.042, 0.068), (x_fin, yf - 0.002, 0.310), bevel=0.003, segs=1, mat_idx=0)
    bmesh.ops.remove_doubles(bm_df, verts=bm_df.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_df, faces=bm_df.faces)
    CP.create_mesh_obj('Diffuser_Face_Housing', bm_df, [mats['trim_gloss']], smooth_angle_deg=44.0)

    # 4) Twin LARGE 360°-round thick-walled polished chrome exhaust tips (`Exhaust_L`, `Exhaust_R`, kept on LOD2!)
    #    Matches `ref_coupe_rear34.jpg`: bold gleaming circular chrome tips with subtle slash-cut & pitch-black bores!
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_ex = bmesh.new()
        cx = sx * 0.530
        cz = 0.326
        h_e, _, _, _ = body_bvh.ray_cast(Vector((cx, 3.2, 0.388)), Vector((0, -1, 0)), 2.0)
        y_base = (h_e.y if (h_e is not None and 2.08 < h_e.y < 2.24) else 2.185) + 0.018
        n_t = 24
        rad_e = 0.049  # bold 98 mm GT twin round chrome tailpipes!
        stations = [
            # (scale, dy, mat_idx)
            (0.95, -0.130, 0),
            (1.00,  0.000, 0),
            (0.99,  0.014, 0),
            (0.86,  0.016, 0),  # thick rolled gleaming chrome lip!
            (0.80,  0.004, 1),  # deep recessed dark inner bore
            (0.78, -0.075, 1),
        ]
        r_vs = []
        for sc, dy, _ in stations:
            ring = []
            for k in range(n_t):
                ang = 2.0 * math.pi * k / n_t
                # Subtle 8-deg sporty downward slash-cut + gentle 6-deg bumper sweep follow!
                slash = 0.008 * math.sin(ang) - 0.006 * sx * math.cos(ang) if dy > -0.02 else 0.0
                ring.append(bm_ex.verts.new(Vector((
                    cx + rad_e * sc * math.cos(ang),
                    y_base + dy + slash,
                    cz + rad_e * sc * math.sin(ang),
                ))))
            r_vs.append(ring)
        for s_i in range(len(r_vs) - 1):
            ra, rb = r_vs[s_i], r_vs[s_i + 1]
            mi = stations[s_i + 1][2]
            for k in range(n_t):
                k2 = (k + 1) % n_t
                f = bm_ex.faces.new((ra[k], ra[k2], rb[k2], rb[k]))
                f.material_index = mi; f.smooth = True
        vc = bm_ex.verts.new(Vector((cx, y_base - 0.076, cz)))
        for k in range(n_t):
            k2 = (k + 1) % n_t
            f = bm_ex.faces.new((r_vs[-1][k2], r_vs[-1][k], vc))
            f.material_index = 1; f.smooth = False
        bmesh.ops.remove_doubles(bm_ex, verts=bm_ex.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_ex, faces=bm_ex.faces)
        CP.create_mesh_obj(f'Exhaust_{side}', bm_ex, [mats['chrome'], mats['void']], smooth_angle_deg=52.0)

    # 5) Slim outer ruby rear bumper reflectors (`RearReflector_L/R`, ultra-lean <= 24t so LOD1 16t cap stays
    #    razor-crisp with ZERO smear!) + contoured recessed dark corner vent pocket & 3 horizontal matte-black
    #    louver fins on `RearReflector_L/R_Grille` (crisp on LOD0, auto-dropped cleanly on LOD1/LOD2!).
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_rr = bmesh.new()
        bm_rg = bmesh.new()
        def _rear_pt(xa, zz):
            h_r, n_r, _, _ = body_bvh.ray_cast(Vector((sx * xa, 3.2, zz)), Vector((0, -1, 0)), 2.0)
            if h_r is not None:
                return h_r, (n_r if n_r.y > 0 else -n_r).normalized()
            return Vector((sx * xa, 2.15, zz)), Vector((sx * 0.4, 0.9, 0.0)).normalized()

        # Lean 4-span wrapped ruby reflector blade (`RearReflector_L/R`, +9.5 mm convex clearance -> unbroken on LOD0 & LOD1!)
        ref_rings = []
        for k in range(5):
            t = k / 4.0
            xa = 0.690 + (0.835 - 0.690) * t
            h_r, rn = _rear_pt(xa, 0.445)
            hh = 0.0135 * (1.0 - 0.18 * (t ** 2))
            bulge_r = 0.0092 + 0.0032 * math.sin(math.pi * t)
            ref_rings.append([
                h_r - rn * 0.002 + Vector((0, 0,  hh)),
                h_r + rn * bulge_r + Vector((0, 0,  hh * 0.85)),
                h_r + rn * bulge_r + Vector((0, 0, -hh * 0.85)),
                h_r - rn * 0.002 + Vector((0, 0, -hh)),
            ])
        if len(ref_rings) >= 2:
            CP.add_loft(bm_rr, ref_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm_rr, verts=bm_rr.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_rr, faces=bm_rr.faces)
        CP.create_mesh_obj(f'RearReflector_{side}', bm_rr, [mats['tail_lens']], smooth_angle_deg=40.0)

        # Contoured 7x4 curved dark `VehicleVoid` backing recess + 3 horizontal matte-black louver fins
        # on `RearReflector_{side}_Grille` (crisp LOD0 corner vent detail, cleanly dropped on LOD1/LOD2!)
        nx_r, nz_r = 7, 4
        rgrid = []
        for ix in range(nx_r + 1):
            u = ix / nx_r
            xa = 0.692 + (0.828 - 0.692) * u
            col = []
            for iz in range(nz_r + 1):
                v = iz / nz_r
                zz = 0.358 + (0.428 - 0.358) * v
                hp, hn = _rear_pt(xa, zz)
                col.append(bm_rg.verts.new(hp + hn * 0.0042))
            rgrid.append(col)
        for ix in range(nx_r):
            for iz in range(nz_r):
                q = (rgrid[ix][iz], rgrid[ix + 1][iz], rgrid[ix + 1][iz + 1], rgrid[ix][iz + 1])
                try:
                    f = bm_rg.faces.new(q if sx < 0 else list(reversed(q)))
                    f.material_index = 1; f.smooth = True
                except ValueError:
                    pass
        for zz in (0.372, 0.394, 0.415):
            pts_v = []
            for k in range(7):
                xa = 0.694 + (0.824 - 0.694) * (k / 6.0)
                hp, hn = _rear_pt(xa, zz)
                pts_v.append(hp + hn * 0.0070)
            CP.add_tube_along_curve(bm_rg, pts_v, 0.0038, segs=5, mat_idx=0, cap_ends=True)
        bmesh.ops.remove_doubles(bm_rg, verts=bm_rg.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_rg, faces=bm_rg.faces)
        CP.create_mesh_obj(f'RearReflector_{side}_Grille', bm_rg, [mats['trim_black'], mats['void']], smooth_angle_deg=40.0)

    # 6) Smooth Plate_Rear_Housing + crisp 4-rail mitered matte-black PlateRear_Frame inset cleanly inside recess!
    prh = bpy.data.objects.get('Plate_Rear_Housing')
    if prh is not None and prh.type == 'MESH':
        CP.apply_class_a_normals(prh, crease_deg=45.0)
    pr = bpy.data.objects.get('PlateRear')
    if pr is not None and pr.type == 'MESH':
        bb = [pr.matrix_world @ Vector(c) for c in pr.bound_box]
        px0, px1 = min(p.x for p in bb), max(p.x for p in bb)
        pz0, pz1 = min(p.z for p in bb), max(p.z for p in bb)
        py_b = min(p.y for p in bb)
        # Keep outer top/bottom rails strictly inside Plate_Rear_Housing ceiling/floor (z in [0.395, 0.540])
        # and proud of PlateRear front face (y=2.2156) so ALL 4 crisp black mitered rails render unbroken!
        CP.build_mitered_plate_frame('PlateRear_Frame', px0 + 0.001, px1 - 0.001, 0.4015, 0.5340, py_b, 1.0, mats['trim_black'], fw=0.0046, depth=0.0068)
        bm_pl = bmesh.new()
        for lx in (-0.068, 0.068):
            CP.add_beveled_box(bm_pl, (0.032, 0.014, 0.009), (lx, py_b + 0.004, pz1 + 0.013), bevel=0.002, segs=1, mat_idx=0)
            CP.add_beveled_box(bm_pl, (0.022, 0.008, 0.003), (lx, py_b + 0.005, pz1 + 0.008), bevel=0.001, segs=1, mat_idx=1)
        bmesh.ops.recalc_face_normals(bm_pl, faces=bm_pl.faces)
        CP.create_mesh_obj('PlateRear_Lamps', bm_pl, [mats['trim_black'], mats['drl']], smooth_angle_deg=35.0)


# ---------------------------------------------------------------------------
# 6. Main Deterministic Coupe Enhancement Pipeline
# ---------------------------------------------------------------------------

def main():
    args = parse_args()
    out_dir = Path(args['out_dir'])
    out_dir.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args['src'])

    bpy.context.scene['vehicleFrame'] = 'lhd-v1'
    tris_before = total_scene_tris()
    print(f'START coupe-lod0.glb: {tris_before:,} tris, {len(bpy.data.objects)} objects')

    # 1. Calibrate ALL canonical Vehicle* PBR materials for Grand-Touring Sports Coupe!
    #    Deep ocean-teal / petrol blue-green metallic paint (`ref_coupe_{front34,rear34,side}.jpg`)
    mats = CP.calibrate_standard_materials(
        paint_color=(0.004, 0.068, 0.098),          # rich showroom deep ocean-teal / petrol blue-green!
        caliper_color=(0.30, 0.32, 0.35),           # understated satin-silver / graphite 4-piston GT calipers
        caliper_metallic=0.82,
        caliper_rough=0.30,
    )
    mats['alloy'] = CP.ensure_vehicle_material(
        'VehicleAlloy', (0.64, 0.66, 0.69),
        metallic=0.95, roughness=0.17, coat=0.25, coat_rough=0.06
    )
    mats['alloy_dark'] = CP.ensure_vehicle_material(
        'VehicleAlloyDark', (0.055, 0.060, 0.068),
        metallic=0.86, roughness=0.32, coat=0.15, coat_rough=0.12
    )
    mats['brake_disc'] = CP.ensure_vehicle_material(
        'VehicleBrakeDisc', (0.52, 0.54, 0.57),
        metallic=0.92, roughness=0.26, coat=0.10, coat_rough=0.15
    )
    mats['chrome'] = CP.ensure_vehicle_material(
        'VehicleChrome', (0.86, 0.88, 0.90),
        metallic=1.0, roughness=0.07, coat=0.20, coat_rough=0.04
    )
    mats['trim_black'] = CP.ensure_vehicle_material(
        'VehicleTrimBlack', (0.020, 0.022, 0.025),
        metallic=0.0, roughness=0.56, coat=0.05, coat_rough=0.35, specular=0.36
    )
    mats['trim_gloss'] = CP.ensure_vehicle_material(
        'VehicleTrimGloss', (0.008, 0.009, 0.011),
        metallic=0.0, roughness=0.05, coat=1.0, coat_rough=0.02, specular=0.55
    )
    # Deep jewelled crimson-ruby translucent crystal taillight optics (exact approved linear RGB!)
    mats['tail_lens'] = CP.ensure_vehicle_material(
        'VehicleTaillampLens', (0.062, 0.0010, 0.0008),
        metallic=0.0, roughness=0.065, coat=0.60, coat_rough=0.06, specular=0.50, alpha=0.62
    )
    mats['tail_emit'] = CP.ensure_vehicle_material(
        'VehicleTaillamp', (0.44, 0.004, 0.002),
        metallic=0.0, roughness=0.10, coat=0.60, emit=(0.90, 0.008, 0.004), emit_strength=0.95
    )
    mats['indicator'] = CP.ensure_vehicle_material(
        'VehicleIndicator', (0.74, 0.13, 0.004),
        metallic=0.0, roughness=0.14, coat=0.45, emit=(0.95, 0.18, 0.004), emit_strength=0.35
    )
    # Crystal-clear coupe glass (`base.r = 0.115 >= 0.11` contract!) revealing sculpted sport cabin
    mats['glass'] = CP.ensure_vehicle_material(
        'VehicleGlass', (0.115, 0.135, 0.138),
        metallic=0.0, roughness=0.03, coat=0.95, coat_rough=0.02, alpha=0.28
    )
    mats['glass_tint'] = CP.ensure_vehicle_material(
        'VehicleGlassTint', (0.068, 0.082, 0.084),
        metallic=0.0, roughness=0.03, coat=1.0, coat_rough=0.02, specular=0.55, alpha=0.34
    )

    # 2. Class-A body cleanup, overhang eradication & fairing (strictly preserving roof headroom!)
    resculpt_and_fair_coupe_body(mats)

    shell_objs = [bpy.data.objects.get(n) for n in ('Body', 'HoodSkin', 'TrunkSkin', 'Panel_FL', 'Panel_FR')]
    body_bvh = build_body_bvh(shell_objs)
    trunk_piv = bpy.data.objects.get('Trunk')

    # 3. Dramatic GT front fascia (chrome-framed honeycomb grille, diamond nose crest, corner air curtains, tilted plate frame)
    build_coupe_front_fascia(body_bvh, mats)

    # 4. Dark-chamber bi-LED matrix headlamps with sweeping hockey-stick L-hook LED DRLs
    CP.remove_by_prefix((
        'Lamp_Head_L_Bar', 'Lamp_Head_R_Bar',
        'Lamp_Head_L_Bezel', 'Lamp_Head_R_Bezel',
        'Lamp_Head_L_Core', 'Lamp_Head_R_Core',
        'Lamp_Head_L_Projector', 'Lamp_Head_R_Projector',
        'Lamp_Head_L_Reflector', 'Lamp_Head_R_Reflector',
        'Lamp_Head_L_Rim', 'Lamp_Head_R_Rim',
        'Lamp_Head_L_Optics', 'Lamp_Head_R_Optics',
    ))
    for side, sx in (('L', 1.0), ('R', -1.0)):
        hl = bpy.data.objects.get(f'Lamp_Head_{side}')
        hh = bpy.data.objects.get(f'Lamp_Head_{side}_Housing')
        if hl is not None:
            CP.build_photoreal_headlamp(side, sx, hl, hh, mats)

    # 5. 19" two-tone machined 5-twin-spoke parallel-blade concave GT sports alloy wheels + rolled arches & liners
    for code, sx, cal_y in (('FL', 1.0, 1.0), ('FR', -1.0, 1.0), ('RL', 1.0, -1.0), ('RR', -1.0, -1.0)):
        w_piv = bpy.data.objects.get(f'Wheel_{code}')
        s_piv = bpy.data.objects.get(f'Wheel_{code}_Spin')
        if w_piv is None or s_piv is None:
            continue
        CP.remove_by_prefix((f'Wheel_{code}_Tyre', f'Wheel_{code}_Lip', f'Wheel_{code}_Lugs',
                             f'Wheel_{code}_Disc', f'Wheel_{code}_Caliper', f'Wheel_{code}_VentBolts'))
        CP.build_photoreal_wheel(
            code, sx, 0.345, 0.244, 0.252, w_piv, s_piv, mats,
            style='coupe_twin5',
            rotor_r=0.198,
            caliper_side_y=cal_y,
            segs_tyre=44,
            segs_rim=44,
        )

    # Deep full-height enclosed wheel-arch liners cleanly backing coupe's crisp native rolled sheet-metal arches!
    CP.remove_by_prefix(('Arch_F_', 'Arch_R_', 'ArchLip'))
    for lnm, sx, ay, ar in (
        ('Arch_F_L_Liner',  1.0, -1.33, 0.422), ('Arch_F_R_Liner', -1.0, -1.33, 0.422),
        ('Arch_R_L_Liner',  1.0,  1.39, 0.415), ('Arch_R_R_Liner', -1.0,  1.39, 0.415),
    ):
        CP.build_photoreal_arch_liner(lnm, sx, ay, 0.345, ar, 0.918, 0.535, mats, body_bvh=body_bvh)

    # 6. Flowing fastback coupe greenhouse, chrome DLO with rear crescent kink, mirrors, handles, wipers & cabin!
    upgrade_coupe_glass_and_dlo(body_bvh, mats)

    # Aerodynamic body-color coupe side mirrors with slim LED repeaters & real VehicleMirror glass!
    CP.remove_by_prefix(('Mirror_L_', 'Mirror_R_'))
    for side, sx, dnm in (('L', 1.0, 'Door_FL'), ('R', -1.0, 'Door_FR')):
        dp = bpy.data.objects.get(dnm)
        p_ob = bpy.data.objects.get('Panel_FL' if sx > 0 else 'Panel_FR')
        if dp is not None and p_ob is not None:
            dbvh = build_body_bvh([p_ob])
            h_m, _, _, _ = dbvh.ray_cast(Vector((sx * 1.8, -0.492, 0.952)), Vector((-sx, 0, 0)), 2.0)
            anc = Vector((h_m.x if h_m is not None else sx * 0.858, -0.492, 0.952))
            CP.build_photoreal_mirror(side, sx, dp, anc, mats, cap_mat=mats['paint'])

    # Sculpted ergonomic body-color coupe door pull handles with slim chrome upper accent & flush shadow pocket!
    CP.remove_by_prefix(('Handle_FL', 'Handle_FR'))
    for code, sx, dnm, pnm in (('FL', 1.0, 'Door_FL', 'Panel_FL'), ('FR', -1.0, 'Door_FR', 'Panel_FR')):
        dp = bpy.data.objects.get(dnm)
        p_ob = bpy.data.objects.get(pnm)
        if dp is not None and p_ob is not None:
            dbvh = build_body_bvh([p_ob])
            CP.build_photoreal_door_handle(code, sx, 0.435, 0.865, dp, dbvh, mats, accent_mat=mats['chrome'])

    # Cowl-tucked articulated dual aero windshield wipers
    ws_ob = bpy.data.objects.get('Windscreen')
    if ws_ob is not None:
        CP.build_windshield_wipers(ws_ob, mats)
        CP.build_interior_rearview_mirror_and_visors(ws_ob, mats)

    # Bolstered dark leather coupe sport seats & sculpted cockpit dashboard
    for s_nm, stag in (('Seat_FL', 'FL'), ('Seat_FR', 'FR')):
        s_em = bpy.data.objects.get(s_nm)
        if s_em is not None:
            CP.build_sculpted_seat_bolsters_and_headrest(s_em, stag, mats)
    dash_ob = bpy.data.objects.get('Dash')
    if dash_ob is not None:
        CP.build_enhanced_dashboard_and_console(dash_ob, mats)

    # 7. Layered jewelled crimson 3D taillamps + flush ducktail spoiler + diamond crest + gloss diffuser + twin chrome exhausts!
    build_coupe_taillamps(mats)
    build_coupe_rear_architecture(body_bvh, trunk_piv, mats)

    # 8. Final Class-A Gaussian Paint Normal Bake (0 severe downward outward flank normals, < 2.0 deg panel filter!)
    CP.bake_class_a_paint_normals(radius=0.10, sigma=0.05, crease_deg=20.0, blend=0.80, flank_overhang_floor=-0.18)

    # Purge any stray/unused materials (`Dots Stroke`, `Material`), images, textures & orphan meshes
    for img in list(bpy.data.images):
        bpy.data.images.remove(img)
    for tex in list(bpy.data.textures):
        bpy.data.textures.remove(tex)
    for mat in list(bpy.data.materials):
        if mat.users == 0 or mat.name in ('Dots Stroke', 'Material'):
            bpy.data.materials.remove(mat)
    for me in list(bpy.data.meshes):
        if me.users == 0:
            bpy.data.meshes.remove(me)

    tris_after = total_scene_tris()
    print(f'DONE coupe-lod0.glb: {tris_after:,} tris (was {tris_before:,}), {len(bpy.data.objects)} objects, {len(bpy.data.materials)} materials')

    blend_path = out_dir / 'coupe.blend'
    glb_path = out_dir / 'coupe-lod0.glb'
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
