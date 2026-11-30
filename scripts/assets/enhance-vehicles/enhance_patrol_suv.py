"""Deterministic Class-A photoreal enhancement pipeline for `patrolSuv` (Vehicle #9 of 21 — Full Milestone #9).

Transforms pristine `patrolSuv-lod0.glb` (4.55 m California Municipal Police Patrol SUV, R=0.360 m)
directly on top of our approved `compactSuv` base platform (`enhance_compact_suv.enhance_compact_suv_platform`)
plus our modular police upfit library in `common_parts.py` (reusable for `#18 patrolSedan`!):
  - Authentic California Municipal Black-and-White Two-Tone Livery (`VehicleLiveryBodyBlack` +
    `VehicleLiveryBodyWhite`, ZERO text/agency markings, ZERO unused `VehiclePaint` or yellow door blobs):
      * Gloss jet-black (`VehicleLiveryBodyBlack`, met=0.18, rgh=0.25, coat=1.0): hood, front fenders,
        front/rear bumpers, A/B/C/D pillars, roof cant rails, upper rear door window frames, rear quarter
        panels, roof spoiler, and tailgate
      * Crisp gloss-white (`VehicleLiveryBodyWhite`, met=0.06, rgh=0.25, coat=1.0): all 4 door lower
        skins (`Panel_FL/FR/RL/RR`) and the clean flat center roof panel
      * Class-A Gaussian livery normal bake (`flank_overhang_floor=-0.18` -> 0 severe downward outward
        flank normals, `< 2.0 deg` panel filter, headroom >= 0.99 m)
  - Rugged matte-black utility trim (NO civilian chrome DLO, NO silver roof rails, NO brushed-silver
    skid plates, NO civilian diamond emblems): matte-black handles, mirror caps, wheel-arch flares,
    rocker & door cladding, flush roof-ditch moldings, blacked-out honeycomb utility front grille,
    matte-black tailgate handle brow, and utility rear bumper with Class-III trailer hitch receiver
    cutout & tucked dark utility exhausts
  - 18" heavy-duty gloss-black deep-dish stamped steel pursuit wheels (`style='police_steel'`, R=0.360 m,
    rim_r=0.244 m, width=0.242 m) with 6 bold sculpted rounded-trapezoid cooling cutouts, gleaming domed
    polished chrome center hub caps & 5 exposed chrome lug nuts, ventilated steel brake discs & dark calipers
  - Modular California Police Upfit Hardware (`common_parts.py`):
      * Heavy-duty matte-black wrap-around tubular steel PIT pushbar with grooved rubber impact pads,
        twin-tier headlight wing guards, chassis frame stays & 4 crisp red/blue grille LED strobes
        (keeping `PlateFront` 100% unobstructed and 5.2 mm proud!)
      * Ultra-low-profile aerodynamic translucent red/clear/blue roof LED lightbar (`VehicleEmergencyRed`,
        `VehicleEmergencyBlue`, `VehicleLampLensFrost`, internal TIR reflectors & gutter strap hooks)
        cleanly partitioned for `build_lods.py` LOD0/1/2
      * Driver-side (+X) A-pillar Unity-style gloss-black search spotlight with chrome bezel, parabolic
        mirror reflector, clear glass lens & flush A-pillar collar
      * Dual rear roof NMO coax communications whip antennas + matte-black rear shark-fin antenna +
        visible interior tubular-frame diamond wire-mesh prisoner partition (`Partition`)

Usage:
  Blender --background --python-exit-code 1 --python scripts/assets/enhance-vehicles/enhance_patrol_suv.py -- \\
      --src <orig_patrolSuv-lod0.glb> --out-dir <staging_dir>
"""
import math
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import common_parts as CP
import enhance_compact_suv as CSUV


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
        raise SystemExit('Usage: enhance_patrol_suv.py --src <lod0.glb> --out-dir <dir>')
    return args


def total_scene_tris():
    tot = 0
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.data is not None:
            for p in o.data.polygons:
                tot += max(0, len(p.vertices) - 2)
    return tot


def normalize_baseline_livery_to_temp_paint(temp_paint_mat):
    """Map imported baseline `VehicleLiveryBodyBlack` & `VehicleLiveryBodyWhite` slots on the
    exterior body/door/lid shells onto `temp_paint_mat` (`VehiclePaint`) before invoking the
    shared `enhance_compact_suv_platform(...)`, so all fairing, overhang-cleanup, and panel-seam
    passes operate identically on `patrolSuv` without touching `enhance_compact_suv.py`.
    """
    CP.remove_by_prefix((
        'DoorShield_', 'EmergencyBar', 'PushBar', 'Spotlight',
        'RoofAntennaBase_', 'RoofAntennaWhip_', 'Partition',
    ))
    for nm in ('Body', 'HoodSkin', 'TrunkSkin', 'Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR'):
        ob = bpy.data.objects.get(nm)
        if ob is None or ob.type != 'MESH':
            continue
        me = ob.data
        mnames = [m.name if m else '' for m in me.materials]
        livery_slots = {i for i, mn in enumerate(mnames) if mn.startswith('VehicleLivery')}
        if not livery_slots:
            continue
        if 'VehiclePaint' in mnames:
            p_idx = mnames.index('VehiclePaint')
            me.materials[p_idx] = temp_paint_mat
        else:
            me.materials.append(temp_paint_mat)
            p_idx = len(me.materials) - 1
        for p in me.polygons:
            if p.material_index in livery_slots:
                p.material_index = p_idx
        me.update()


def build_patrol_honeycomb_grille(mats):
    """Replace civilian 5-slat grille (`Grille_Front_Bars`) with a rugged blacked-out heavy
    diamond/honeycomb utility grille mesh matching `ref_patrolsuv_front34.jpg`, and set the
    perimeter bezel on `Grille_Front_Housing` to matte-black (`VehicleTrimBlack`).
    """
    gh = bpy.data.objects.get('Grille_Front_Housing')
    if gh is not None and gh.type == 'MESH':
        for i, m in enumerate(gh.data.materials):
            if m is not None and m.name != 'VehicleVoid':
                gh.data.materials[i] = mats['trim_black']
        gh.data.update()

    CP.remove_by_prefix(('Grille_Front_Bars',))

    z_g_bot, z_g_mid, z_g_top = 0.676, 0.858, 0.908

    def grille_y(x, z):
        t_z = (z - z_g_bot) / (z_g_top - z_g_bot)
        return -2.256 + 0.036 * t_z + 0.010 * (x * x)

    def grille_hw(z):
        if z >= z_g_mid:
            t = max(0.0, min(1.0, (z - z_g_mid) / (z_g_top - z_g_mid)))
            return 0.576 - 0.018 * t
        if z >= 0.742:
            t = max(0.0, min(1.0, (z - 0.742) / (z_g_mid - z_g_mid + (z_g_mid - 0.742))))
            return 0.556 + (0.576 - 0.556) * t
        t = max(0.0, min(1.0, (z - z_g_bot) / (0.742 - z_g_bot)))
        return 0.456 + (0.556 - 0.456) * t

    def grille_top_z(x):
        return 0.908 - 0.014 * ((min(1.0, abs(x) / 0.558)) ** 2.4)

    bm_gm = bmesh.new()
    # Crisscross heavy-duty recessed matte-charcoal diagonal utility diamond mesh (zero chrome, zero emblem!)
    spacing = 0.044
    z_lo = z_g_bot + 0.010
    z_hi = z_g_top - 0.012
    for sgn in (1.0, -1.0):
        # Diagonal ribs: x = c + sgn * 1.15 * (z - z_lo)
        c_val = -0.86
        while c_val <= 0.86:
            pts = []
            for k in range(11):
                zz = z_lo + (z_hi - z_lo) * (k / 10.0)
                xx = c_val + sgn * 1.15 * (zz - z_lo)
                if abs(xx) <= grille_hw(zz) - 0.010 and zz <= grille_top_z(xx) - 0.012:
                    pts.append((xx, zz))
            if len(pts) >= 2:
                rings = []
                for xx, zz in pts:
                    yy = grille_y(xx, zz)
                    # Deep narrow rectangular rib catching crisp grazing light against dark VehicleVoid backing!
                    dx = 0.0042
                    dz = 0.0036
                    rings.append([
                        Vector((xx - dx, yy + 0.022, zz + dz)),
                        Vector((xx - dx, yy + 0.002, zz + dz)),
                        Vector((xx + dx, yy + 0.002, zz - dz)),
                        Vector((xx + dx, yy + 0.022, zz - dz)),
                    ])
                CP.add_loft(bm_gm, rings, mat_idx=0, cap_start=False, cap_end=False, smooth=False)
            c_val += spacing

    # Subtle recessed center structural horizontal stiffener rib behind the mesh
    for zb in (0.755, 0.825):
        hw_b = grille_hw(zb) - 0.014
        r_s = []
        for k in range(9):
            xx = -hw_b + 2.0 * hw_b * (k / 8.0)
            yy = grille_y(xx, zb)
            r_s.append([
                Vector((xx, yy + 0.024, zb + 0.004)),
                Vector((xx, yy + 0.010, zb + 0.003)),
                Vector((xx, yy + 0.010, zb - 0.003)),
                Vector((xx, yy + 0.024, zb - 0.004)),
            ])
        CP.add_loft(bm_gm, r_s, mat_idx=0, cap_start=False, cap_end=False, smooth=False)

    bmesh.ops.remove_doubles(bm_gm, verts=bm_gm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_gm, faces=bm_gm.faces)
    CP.create_mesh_obj('Grille_Front_Bars', bm_gm, [mats['trim_black']], smooth_angle_deg=35.0)


def build_patrol_flush_roof_ditch_trim(body_bvh, mats):
    """Replace tall civilian SUV roof rails (`RoofRail_L/R`) with sleek ultra-low-profile flush
    matte-black roof ditch moldings cleanly framing the white center roof panel (`|x| = 0.595`,
    matching `ref_patrolsuv_{front34,rear34,side}.jpg` — NO tall luggage rails!).
    """
    CP.remove_by_prefix(('RoofRail_',))

    def _roof_z(sx, x_abs, yy):
        h, _, _, _ = body_bvh.ray_cast(Vector((sx * x_abs, yy, 2.5)), Vector((0, 0, -1)), 2.0)
        if h is not None and 1.48 < h.z < 1.72:
            return h.z
        return 1.630 - 0.045 * ((yy - 0.55) / 0.85) ** 2

    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm = bmesh.new()
        rings = []
        n_y = 14
        for k in range(n_y + 1):
            t = k / n_y
            yy = -0.22 + (1.42 - (-0.22)) * t
            xc = sx * (0.596 - 0.012 * ((t - 0.5) * 2.0) ** 2)
            rz = _roof_z(sx, abs(xc), yy)
            hw = 0.014
            ring = [
                Vector((xc - sx * hw,        yy, rz - 0.005)),
                Vector((xc - sx * hw * 0.72, yy, rz + 0.006)),
                Vector((xc + sx * hw * 0.72, yy, rz + 0.006)),
                Vector((xc + sx * hw,        yy, rz - 0.005)),
            ]
            if sx < 0:
                ring = list(reversed(ring))
            rings.append(ring)
        CP.add_loft(bm, rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        CP.create_mesh_obj(f'RoofRail_{side}', bm, [mats['trim_black']], smooth_angle_deg=38.0)


def build_patrol_utility_rear_bumper_details(body_bvh, trunk_pivot, mats):
    """Upgrade rear bumper to California police utility spec (`ref_patrolsuv_rear34.jpg`):
      - Replace flashy luxury quad chrome `Exhaust_L/R` with understated tucked dark satin-steel
        twin exhaust outlets tucked neatly beneath the rear valance
      - Add a sculpted central recessed Class-III square trailer hitch receiver cutout directly
        into the matte-charcoal lower rear bumper valance (`Diffuser_Face_Housing`)
      - Add a crisp matte-black horizontal liftgate handle garnish brow right above `PlateRear`
        (matching `ref_patrolsuv_rear34.jpg`!)
    """
    CP.remove_by_prefix(('Exhaust_L', 'Exhaust_R', 'TailgateGarnish_'))

    # 1) Recessed Class-III trailer hitch receiver pocket on `Diffuser_Face_Housing`
    df = bpy.data.objects.get('Diffuser_Face_Housing')
    if df is not None and df.type == 'MESH':
        df_bvh = CSUV.build_body_bvh([df])
        h_h, _, _, _ = df_bvh.ray_cast(Vector((0.0, 3.5, 0.355)), Vector((0, -1, 0)), 2.5)
        yh = h_h.y if h_h is not None else 2.275
        bm_h = bmesh.new()
        bm_h.from_mesh(df.data)
        mns = [m.name if m else '' for m in df.data.materials]
        if 'VehicleVoid' not in mns:
            df.data.materials.append(mats['void'])
            void_i = len(df.data.materials) - 1
        else:
            void_i = mns.index('VehicleVoid')
        # Outer matte-charcoal hitch bezel tucked smoothly flush + recessed 2-inch Class-III square steel receiver tube
        CP.add_beveled_box(bm_h, (0.200, 0.018, 0.068), (0.0, yh - 0.007, 0.356), bevel=0.006, segs=1, mat_idx=0)
        CP.add_beveled_box(bm_h, (0.066, 0.032, 0.062), (0.0, yh + 0.001, 0.354), bevel=0.003, segs=1, mat_idx=0)
        CP.add_beveled_box(bm_h, (0.048, 0.012, 0.048), (0.0, yh + 0.014, 0.354), bevel=0.001, segs=1, mat_idx=void_i)
        bmesh.ops.remove_doubles(bm_h, verts=bm_h.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_h, faces=bm_h.faces)
        bm_h.to_mesh(df.data)
        bm_h.free()
        df.data.update()

    # 2) Subtle tucked dark satin-steel twin utility exhaust pipes tucked cleanly under rear bumper valance
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_e = bmesh.new()
        # Mats: 0=VehicleMetalDark (subtle tucked dark aluminized utility tailpipe), 1=VehicleVoid (deep dark bore)
        cx_e = sx * 0.520
        cz_e = 0.298
        y_tip = 2.095
        n_t = 18
        rad_e = 0.028
        stations = [
            (0.96, -0.140, 0),
            (1.00,  0.000, 0),
            (0.95,  0.006, 0),
            (0.84,  0.004, 0),
            (0.80, -0.055, 1),
        ]
        r_vs = []
        for sc, dy, _ in stations:
            r_vs.append([
                bm_e.verts.new(Vector((cx_e + rad_e * sc * math.cos(2.0 * math.pi * k / n_t),
                                       y_tip + dy,
                                       cz_e + rad_e * sc * math.sin(2.0 * math.pi * k / n_t))))
                for k in range(n_t)
            ])
        for s_i in range(len(r_vs) - 1):
            ra, rb = r_vs[s_i], r_vs[s_i + 1]
            mi = stations[s_i + 1][2]
            for k in range(n_t):
                k2 = (k + 1) % n_t
                f = bm_e.faces.new((ra[k], ra[k2], rb[k2], rb[k]))
                f.material_index = mi; f.smooth = True
        vc = bm_e.verts.new(Vector((cx_e, y_tip - 0.056, cz_e)))
        for k in range(n_t):
            k2 = (k + 1) % n_t
            f = bm_e.faces.new((r_vs[-1][k2], r_vs[-1][k], vc))
            f.material_index = 1; f.smooth = False
        bmesh.ops.remove_doubles(bm_e, verts=bm_e.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_e, faces=bm_e.faces)
        CP.create_mesh_obj(f'Exhaust_{side}', bm_e, [mats['metal_dark'], mats['void']], smooth_angle_deg=50.0)

    # 3) Sleek matte-black utility tailgate handle garnish brow cleanly crowning the rear plate cove (`ref_patrolsuv_rear34.jpg`!)
    tskin = bpy.data.objects.get('TrunkSkin')
    tbvh = CSUV.build_body_bvh([tskin]) if tskin is not None else body_bvh
    bm_g = bmesh.new()
    g_rings = []
    for k in range(11):
        u = -1.0 + 2.0 * (k / 10.0)
        xx = u * 0.295
        h_t, _, _, _ = tbvh.ray_cast(Vector((xx, 3.5, 0.916)), Vector((0, -1, 0)), 2.5)
        yy = h_t.y if h_t is not None else 2.208
        t_end = 1.0 - 0.45 * (abs(u) ** 3.0)
        pro = 0.015 * t_end
        z_hi = 0.934 - 0.008 * (u * u)
        z_lo = 0.900
        g_rings.append([
            Vector((xx, yy - 0.012, z_hi)),
            Vector((xx, yy + pro * 0.85, z_hi - 0.004)),
            Vector((xx, yy + pro, z_lo + 0.006)),
            Vector((xx, yy - 0.012, z_lo)),
        ])
    CP.add_loft(bm_g, g_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
    bmesh.ops.remove_doubles(bm_g, verts=bm_g.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_g, faces=bm_g.faces)
    CP.create_mesh_obj(
        'TailgateGarnish_Trim', bm_g, [mats['trim_black']],
        parent=trunk_pivot, local_space=False, smooth_angle_deg=42.0
    )


def _bisect_mesh_region(ob, plane_co_world, plane_no_world, face_pred):
    """Cleanly bisect ONLY the faces of `ob` matching `face_pred(world_center, world_normal)`
    along a world-space plane `(plane_co_world, plane_no_world)`, creating a razor-straight
    planar edge loop along B&W two-tone livery boundaries (zero diagonal triangle sawtooth on L0/1/2!).
    """
    me = ob.data
    mw = ob.matrix_world
    inv = mw.inverted()
    rot = mw.to_3x3()
    n_rot = inv.to_3x3().transposed()

    p_loc = inv @ Vector(plane_co_world)
    n_loc = (n_rot @ Vector(plane_no_world)).normalized()

    bm = bmesh.new()
    bm.from_mesh(me)
    bm.normal_update()

    sel_faces = []
    for f in bm.faces:
        wc = mw @ f.calc_center_median()
        wn = (rot @ f.normal).normalized()
        if face_pred(wc, wn):
            sel_faces.append(f)
    if not sel_faces:
        bm.free()
        return

    geom = set(sel_faces)
    for f in sel_faces:
        for e in f.edges:
            geom.add(e)
        for v in f.verts:
            geom.add(v)
    bmesh.ops.bisect_plane(
        bm,
        geom=list(geom),
        dist=1e-5,
        plane_co=p_loc,
        plane_no=n_loc,
        use_snap_center=False,
        clear_inner=False,
        clear_outer=False,
    )
    ngons = [f for f in bm.faces if len(f.verts) > 4]
    if ngons:
        bmesh.ops.triangulate(bm, faces=ngons, quad_method='BEAUTY', ngon_method='BEAUTY')
    bm.to_mesh(me)
    bm.free()
    me.update()
    CP.apply_class_a_normals(ob, crease_deg=34.0)


def apply_patrol_two_tone_livery(mats):
    """Apply razor-crisp California Municipal Black-and-White two-tone livery (`VehicleLiveryBodyBlack`
    + `VehicleLiveryBodyWhite`) across EVERY exterior body/door/lid mesh, removing any temporary
    `VehiclePaint` so `patrolSuv` ships 100% locked to `ROLE_LIVERY` (`paintAs=VehicleLiveryBodyWhite`)!
    First bisects `Body` (roof & B-pillar) and `Panel_RL/RR` (beltline) along exact planar cutlines
    so every B&W boundary is a laser-straight edge loop across LOD0, LOD1, and LOD2!
      - Gloss White (`VehicleLiveryBodyWhite`):
          * `Panel_FL`, `Panel_FR` outward skin
          * `Panel_RL`, `Panel_RR` outward lower door skin (`z < 1.154`, flush with front door beltline!)
          * `Body` center roof panel (`|x| < 0.588, -0.205 < y < 1.380, z > 1.54, nz > 0.50`) +
            narrow B-pillar seam (`0.155 < y < 0.245, 0.422 < z < 1.154`)
      - Gloss Jet-Black (`VehicleLiveryBodyBlack`):
          * Everything else painted: `Body` front fenders, front/rear bumpers, A/B/C/D pillars,
            roof cant rails, rear quarters; `HoodSkin`; `TrunkSkin`; `Panel_RL/RR` upper window
            frames (`z >= 1.154`); `HatchSpoiler`; `Plate_Front_Housing`; `Plate_Rear_Housing`!
    """
    m_blk = mats['livery_black']
    m_wht = mats['livery_white']

    # 0) Create razor-straight planar edge loops along all two-tone B&W livery cutlines!
    body_ob = bpy.data.objects.get('Body')
    if body_ob is not None and body_ob.type == 'MESH':
        # Roof front cut strictly 7 mm behind Windscreen_Seal (`y = -0.205`), rear cut ahead of HatchSpoiler (`y = 1.380`),
        # and side cuts tucked dead-center under matte-black RoofRail_L/R (`x = ±0.588`)!
        _bisect_mesh_region(body_ob, (0.0, -0.205, 1.60), (0.0, 1.0, 0.0),
                            lambda c, n: c.z > 1.50 and abs(c.x) < 0.66 and -0.32 < c.y < -0.08 and n.z > 0.25)
        _bisect_mesh_region(body_ob, (0.0,  1.380, 1.60), (0.0, 1.0, 0.0),
                            lambda c, n: c.z > 1.50 and abs(c.x) < 0.66 and  1.25 < c.y <  1.50 and n.z > 0.25)
        _bisect_mesh_region(body_ob, ( 0.588, 0.55, 1.60), (1.0, 0.0, 0.0),
                            lambda c, n: c.z > 1.50 and  0.48 < c.x <  0.68 and -0.28 < c.y < 1.44 and n.z > 0.25)
        _bisect_mesh_region(body_ob, (-0.588, 0.55, 1.60), (1.0, 0.0, 0.0),
                            lambda c, n: c.z > 1.50 and -0.68 < c.x < -0.48 and -0.28 < c.y < 1.44 and n.z > 0.25)
        # B-pillar door seam top beltline (`z = 1.154`) & lower sill cladding boundary (`z = 0.422`)
        _bisect_mesh_region(body_ob, (0.0, 0.20, 1.154), (0.0, 0.0, 1.0),
                            lambda c, n: 0.13 < c.y < 0.27 and 1.08 < c.z < 1.23 and abs(c.x) > 0.76)
        _bisect_mesh_region(body_ob, (0.0, 0.20, 0.422), (0.0, 0.0, 1.0),
                            lambda c, n: 0.13 < c.y < 0.27 and 0.36 < c.z < 0.48 and abs(c.x) > 0.76)

    for rname in ('Panel_RL', 'Panel_RR'):
        rob = bpy.data.objects.get(rname)
        if rob is not None and rob.type == 'MESH':
            _bisect_mesh_region(rob, (0.0, 0.70, 1.154), (0.0, 0.0, 1.0),
                                lambda c, n: 1.08 < c.z < 1.23)

    w_body = b_body = w_doors = b_doors = 0

    for ob in bpy.data.objects:
        if ob.type != 'MESH' or ob.data is None:
            continue
        me = ob.data
        mnames = [m.name if m else '' for m in me.materials]
        if 'VehiclePaint' not in mnames:
            continue
        p_idx = mnames.index('VehiclePaint')
        mw = ob.matrix_world
        rot = mw.to_3x3()

        # Replace slot `VehiclePaint` cleanly with `VehicleLiveryBodyBlack` first
        me.materials[p_idx] = m_blk
        # Add `VehicleLiveryBodyWhite` slot ONLY on meshes that genuinely carry white livery zones!
        if ob.name in ('Body', 'Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR'):
            if 'VehicleLiveryBodyWhite' in mnames:
                w_idx = mnames.index('VehicleLiveryBodyWhite')
                me.materials[w_idx] = m_wht
            else:
                me.materials.append(m_wht)
                w_idx = len(me.materials) - 1

            for p in me.polygons:
                if p.material_index != p_idx:
                    continue
                c = mw @ p.center
                n = (rot @ p.normal).normalized()
                if ob.name == 'Body':
                    # Crisp bisected center roof panel strictly inside RoofRail_L/R, behind Windscreen_Seal, ahead of HatchSpoiler,
                    # PLUS the narrow bisected B-pillar strip (`0.155 < y < 0.245, 0.422 < z < 1.154`)!
                    if (abs(c.x) < 0.588 and -0.205 < c.y < 1.380 and c.z > 1.54 and n.z > 0.50) or (
                        0.155 < c.y < 0.245 and 0.422 < c.z < 1.154 and abs(c.x) > 0.78 and n.x * math.copysign(1.0, c.x) > -0.35
                    ):
                        p.material_index = w_idx
                        w_body += 1
                    else:
                        b_body += 1
                elif ob.name in ('Panel_FL', 'Panel_FR'):
                    sx = 1.0 if ob.name == 'Panel_FL' else -1.0
                    out_dot = n.x * sx
                    # ALL outward door skin + character creases + shutline edge bevels are crisp white!
                    # Only strictly back-facing inner door lining (`out_dot <= -0.45`) stays dark!
                    if out_dot > -0.45:
                        p.material_index = w_idx
                        w_doors += 1
                    else:
                        b_doors += 1
                elif ob.name in ('Panel_RL', 'Panel_RR'):
                    sx = 1.0 if ob.name == 'Panel_RL' else -1.0
                    out_dot = n.x * sx
                    # Bisected lower rear door skin (`c.z < 1.154`, flush with front door beltline!) is crisp white;
                    # upper window frame (`c.z >= 1.154`) is gloss jet-black!
                    if c.z < 1.154 and out_dot > -0.45:
                        p.material_index = w_idx
                        w_doors += 1
                    else:
                        b_doors += 1
        me.update()

    # Smooth glossy black Plate_Rear_Housing transition into TrunkSkin
    prh = bpy.data.objects.get('Plate_Rear_Housing')
    if prh is not None and prh.type == 'MESH':
        CP.apply_class_a_normals(prh, crease_deg=45.0)

    # Remove any empty/unused material slots referencing temporary `VehiclePaint` or `VehicleLiveryYellow`
    for ob in bpy.data.objects:
        if ob.type != 'MESH' or ob.data is None:
            continue
        me = ob.data
        used_idx = {p.material_index for p in me.polygons}
        # Compact unused trailing material slots cleanly
        for i in range(len(me.materials) - 1, -1, -1):
            m = me.materials[i]
            if i not in used_idx and (m is None or m.name in ('VehiclePaint', 'VehicleLiveryYellow')):
                me.materials.pop(index=i)
        me.update()

    print(f'PATROL_LIVERY: Body white_roof={w_body} black={b_body} | Doors white={w_doors} black_frame/lip={b_doors}')


def main():
    args = parse_args()
    out_dir = Path(args['out_dir'])
    out_dir.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args['src'])

    bpy.context.scene['vehicleFrame'] = 'lhd-v1'
    tris_before = total_scene_tris()
    print(f'START patrolSuv-lod0.glb: {tris_before:,} tris, {len(bpy.data.objects)} objects')

    # 1. Calibrate ALL canonical Vehicle* PBR materials for California Municipal Police Patrol SUV:
    mats = CP.calibrate_standard_materials(
        paint_color=(0.012, 0.012, 0.014),          # temporary working slot (remapped cleanly to LiveryBlack/White!)
        caliper_color=(0.08, 0.085, 0.092),         # rugged dark satin pursuit brake calipers
        caliper_metallic=0.55,
        caliper_rough=0.42,
    )
    # Two-tone locked California Municipal Black-and-White Livery (`ROLE_LIVERY = 13`):
    # True deep showroom piano-black clearcoat matching `ref_patrolsuv_*.jpg` (NOT grey gunmetal!)
    mats['livery_black'] = CP.ensure_vehicle_material(
        'VehicleLiveryBodyBlack', (0.004, 0.004, 0.005),
        metallic=0.06, roughness=0.16, coat=1.0, coat_rough=0.02
    )
    mats['livery_white'] = CP.ensure_vehicle_material(
        'VehicleLiveryBodyWhite', (0.90, 0.90, 0.89),
        metallic=0.04, roughness=0.22, coat=1.0, coat_rough=0.03
    )
    # 18" Heavy-duty gloss/satin black stamped steel pursuit wheel (`VehicleAlloy` + `VehicleAlloyDark`):
    mats['alloy'] = CP.ensure_vehicle_material(
        'VehicleAlloy', (0.024, 0.026, 0.030),
        metallic=0.78, roughness=0.16, coat=0.72, coat_rough=0.04
    )
    mats['alloy_dark'] = CP.ensure_vehicle_material(
        'VehicleAlloyDark', (0.009, 0.010, 0.012),
        metallic=0.48, roughness=0.42, coat=0.12, coat_rough=0.14
    )
    # Bright machined ventilated steel pursuit brake rotor clearly visible behind the 6 open pierced cooling cutouts!
    mats['brake_disc'] = CP.ensure_vehicle_material(
        'VehicleBrakeDisc', (0.52, 0.54, 0.57),
        metallic=0.92, roughness=0.26, coat=0.10, coat_rough=0.15
    )
    mats['trim_black'] = CP.ensure_vehicle_material(
        'VehicleTrimBlack', (0.020, 0.022, 0.025),
        metallic=0.0, roughness=0.58, coat=0.05, coat_rough=0.35, specular=0.36
    )
    mats['trim_gloss'] = CP.ensure_vehicle_material(
        'VehicleTrimGloss', (0.008, 0.009, 0.011),
        metallic=0.0, roughness=0.06, coat=1.0, coat_rough=0.03, specular=0.52
    )
    mats['chrome'] = CP.ensure_vehicle_material(
        'VehicleChrome', (0.86, 0.88, 0.90),
        metallic=1.0, roughness=0.07, coat=0.20, coat_rough=0.04
    )
    # Calibrated deep jewel-ruby & sapphire-cobalt emergency LED beacon materials (`ROLE_EMERGENCY = 11`, linear RGB!):
    mats['emerg_red'] = CP.ensure_vehicle_material(
        'VehicleEmergencyRed', (0.24, 0.004, 0.004),
        metallic=0.0, roughness=0.05, coat=1.0, coat_rough=0.02,
        emit=(0.68, 0.010, 0.006), emit_strength=0.55
    )
    mats['emerg_blue'] = CP.ensure_vehicle_material(
        'VehicleEmergencyBlue', (0.004, 0.018, 0.36),
        metallic=0.0, roughness=0.05, coat=1.0, coat_rough=0.02,
        emit=(0.010, 0.075, 0.78), emit_strength=0.55
    )
    mats['lens_frost'] = CP.ensure_vehicle_material(
        'VehicleLampLensFrost', (0.86, 0.88, 0.90),
        metallic=0.0, roughness=0.12, coat=0.95, coat_rough=0.03, alpha=0.52
    )
    mats['metal_dark'] = CP.ensure_vehicle_material(
        'VehicleMetalDark', (0.09, 0.095, 0.102),
        metallic=0.92, roughness=0.36
    )
    # Deep crimson-ruby translucent crystal taillight optics (exact approved `compactSuv` #85 linear RGB!)
    mats['tail_lens'] = CP.ensure_vehicle_material(
        'VehicleTaillampLens', (0.062, 0.0010, 0.0008),
        metallic=0.0, roughness=0.068, coat=0.55, coat_rough=0.075, specular=0.48, alpha=0.62
    )
    mats['tail_emit'] = CP.ensure_vehicle_material(
        'VehicleTaillamp', (0.44, 0.004, 0.002),
        metallic=0.0, roughness=0.10, coat=0.60, emit=(0.90, 0.008, 0.004), emit_strength=0.95
    )
    mats['indicator'] = CP.ensure_vehicle_material(
        'VehicleIndicator', (0.74, 0.13, 0.004),
        metallic=0.0, roughness=0.14, coat=0.45, emit=(0.95, 0.18, 0.004), emit_strength=0.35
    )
    mats['interior_trim'] = CP.ensure_vehicle_material(
        'VehicleInteriorTrim', (0.040, 0.042, 0.046),
        metallic=0.08, roughness=0.62, coat=0.04, coat_rough=0.35
    )
    # Keep VehicleGlass >= 0.11 base.r contract AND show interior diamond prisoner partition clearly!
    mats['glass'] = CP.ensure_vehicle_material(
        'VehicleGlass', (0.115, 0.135, 0.138),
        metallic=0.0, roughness=0.03, coat=0.95, coat_rough=0.02, alpha=0.34
    )
    mats['glass_tint'] = CP.ensure_vehicle_material(
        'VehicleGlassTint', (0.075, 0.092, 0.088),
        metallic=0.0, roughness=0.035, coat=1.0, coat_rough=0.02, specular=0.55, alpha=0.34
    )

    # 2. Pre-normalize baseline livery materials & remove crude baseline police primitives
    normalize_baseline_livery_to_temp_paint(mats['paint'])

    # 3. Run the approved Class-A Compact SUV base platform (utility blacked-out trim + police_steel wheels!)
    CSUV.enhance_compact_suv_platform(
        mats,
        wheel_style='police_steel',
        chrome_dlo=False,
        chrome_grille=False,
        rail_silver=False,
        silver_sill=False,
        silver_skid=False,
        fin_body_color=False,
        include_emblem=False,
        mirror_cap_mat=mats['trim_black'],
        handle_mat=mats['trim_black'],
    )

    # Rebuild BVH on finalized faired body shell for exact police hardware mounting!
    shell_objs = [bpy.data.objects.get(n) for n in ('Body', 'HoodSkin', 'TrunkSkin', 'Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR')]
    body_bvh = CSUV.build_body_bvh(shell_objs)
    trunk_piv = bpy.data.objects.get('Trunk')

    # 4. Patrol-specific utility grille, flush roof ditch moldings, utility rear hitch bumper & liftgate brow
    build_patrol_honeycomb_grille(mats)
    build_patrol_flush_roof_ditch_trim(body_bvh, mats)
    build_patrol_utility_rear_bumper_details(body_bvh, trunk_piv, mats)

    # 5. Apply crisp California Municipal Black-and-White Two-Tone Livery (ZERO unused VehiclePaint!)
    apply_patrol_two_tone_livery(mats)

    # 6. Install ALL 4 Modular Photoreal Police Upfit Systems from `common_parts.py`:
    #    - Ultra-low-profile aerodynamic red/clear/blue roof LED lightbar (`EmergencyBar*` + `Lightbar_Optics_Foot`)
    #    - Heavy-duty matte-black wrap-around tubular steel PIT pushbar + 4 LED grille strobes (`PushBar*`)
    #    - Driver-side (+X) A-pillar gloss-black Unity-style search spotlight (`Spotlight*`)
    #    - Dual rear roof NMO coax whip antennas + interior diamond wire-mesh prisoner partition (`Partition`)
    CP.build_police_lightbar(
        body_bvh, mats,
        y_center=0.38,
        width=1.18,
        bar_depth=0.235,
        bar_height=0.050,
        roof_z_fallback=1.638,
    )
    CP.build_police_pushbar(
        body_bvh, mats,
        x_upright=0.335,
        y_clear=0.042,
        z_bot=0.275,
        z_top=0.880,
        z_cross_high=0.842,
        z_cross_low=0.676,
        z_cross_chin=0.336,
        wing_x_outer=0.918,
        wing_y_rear=-1.925,
        wing_z_hi=0.542,
        wing_z_lo=0.482,
        include_wings=True,
    )
    CP.build_police_spotlight(
        body_bvh, mats,
        a_pillar_y=-0.735,
        a_pillar_z=1.220,
        lamp_radius=0.068,
    )
    CP.build_police_antennas_and_partition(
        body_bvh, mats,
        whip_xy=((0.24, 1.08), (-0.24, 1.08)),
        whip_height=0.33,
        partition_y=0.36,
        part_x_half=0.64,
        part_z_bot=0.64,
        part_z_top=1.50,
    )

    # 7. Final safety checks: bake Class-A Livery normals (0 severe outward flank normals!),
    #    purge any temporary/unused materials & images before export!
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
    print(f'DONE patrolSuv-lod0.glb: {tris_after:,} tris (was {tris_before:,}), {len(bpy.data.objects)} objects, {len(bpy.data.materials)} materials')

    blend_path = out_dir / 'patrolSuv.blend'
    glb_path = out_dir / 'patrolSuv-lod0.glb'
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
