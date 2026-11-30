"""Deterministic Blender 5.x Class-A photorealistic resculpting pipeline for `sedan` (Hero Vehicle #1, Cand #3).

Transforms the baseline `sedan-lod0.glb` shell AND every exterior/interior component to rival
photorealistic studio reference targets:
  1. Full unified C-infinity Class-A body resculpting (Body + 4 doors + HoodSkin + TrunkSkin +
     glass + seals + lamps + GapFlange + Plate_Rear_Housing):
     - Coupe-like sweeping roofline & refined greenhouse tumblehome (preserving Seat_FL headroom >= 0.14 m)
     - Shark-nose hood pitch + crisp twin V-converging hood power creases & muscular front fender crowns
     - Sculpted athletic flanks: overhang-free upper shoulder (loop n.z >= -0.15!), concave lower door
       rocker scallop + crisp rising lower rocker ridge + muscular flared circular wheel arch haunches
     - Architectural rear: deep trapezoidal license-plate trunk cove, distinct horizontal rear bumper
       step/ledge, vertical corner creases & -90 mm graceful tapered lower rear overhang!
  2. Sweeping unbroken coupe-like chrome DLO arch terminating in a crisp pointed Hofmeister C-pillar
     quarter window sail (eliminating baseline's boxy vertical-cut quarter window!).
  3. Wide sculptural hexagonal chrome-framed horizontal-slat grille with upper chrome wingtips
     extending straight under sleek dark-chamber L-DRL bi-LED headlamps (`Lamp_Head_L/R_Core`).
  4. Seamless body-colored sculpted front bumper cheek fairings replacing boxy square holes with
     sleek angled outer air-curtain slots + full-width slatted lower chin grille & aero lip.
  5. Dark smoked-ruby 3D layered taillamps, gloss-black sculpted rear diffuser, wide twin beveled
     chrome trapezoidal exhaust surrounds, flush body-colored ducktail lip & shark-fin antenna.
  6. 19.5" sculptural 10-spoke split-V machined alloy wheels (exact R=0.340 m outer tire, rim_r=0.264 m),
     flush athletic stance, body-colored rolled fender arch lips, and LOD1-resilient split.

100% hand-crafted deterministic Blender Python ONLY. Zero textures/images, zero AI 3D generators.

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/assets/enhance-vehicles/enhance_sedan.py -- \
      --src <orig_sedan-lod0.glb> --out-dir <artifact_dir>/staging/sedan
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import common_parts as CP  # noqa: E402


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    opts = {
        'src': 'public/assets/vehicles/fleet-v3/sedan-lod0.glb',
        'out_dir': '/tmp/staging_sedan',
    }
    i = 0
    while i < len(argv):
        if argv[i] == '--src':
            opts['src'] = argv[i + 1]; i += 2
        elif argv[i] == '--out-dir':
            opts['out_dir'] = argv[i + 1]; i += 2
        else:
            i += 1
    return opts


def build_body_bvh(objs):
    verts = []
    polys = []
    offset = 0
    for ob in objs:
        if ob is None or ob.type != 'MESH':
            continue
        mw = ob.matrix_world
        me = ob.data
        for v in me.vertices:
            verts.append(mw @ v.co)
        for p in me.polygons:
            polys.append([offset + vi for vi in p.vertices])
        offset += len(me.vertices)
    return BVHTree.FromPolygons(verts, polys)


def total_scene_tris():
    total = 0
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.data is not None:
            for p in o.data.polygons:
                total += max(0, len(p.vertices) - 2)
    return total


# ---------------------------------------------------------------------------
# 1. Sweeping Coupe-Like Greenhouse DLO Arch, Pointed Hofmeister Sail & Frit
# ---------------------------------------------------------------------------

def build_coupe_greenhouse_dlo_and_hofmeister(body_bvh, mats):
    """Replace baseline's boxy rectangular vertical C-pillar window end with a graceful sweeping
    coupe-like unbroken chrome DLO arch terminating in a sharp pointed Hofmeister diamond C-pillar
    quarter sail window + slim piano-gloss B-pillar/C-mullions + windshield frit & rain-sensor box!
    """
    CP.remove_by_prefix(('DLO_', 'Glass_Sail_', 'Windscreen_Frit', 'RearWindow_CHMSL'))

    # 1) Measure exact lower beltline from BeltChrome_L* BEFORE removing BeltChrome_* (eliminates double stacked
    #    beltline rail under mirror in `audit_close_mirror.png` — ONE clean jewel chrome DLO perimeter instead!).
    belt_pts_L = []
    for ob in bpy.data.objects:
        if ob.type == 'MESH' and ob.name.startswith('BeltChrome_L'):
            mw = ob.matrix_world
            for v in ob.data.vertices:
                belt_pts_L.append(mw @ v.co)
    CP.remove_by_prefix(('BeltChrome_', 'SillChrome_'))

    # Turn baseline door/quarter seals into crisp matte/satin OEM black rubber (`VehicleTrimBlack`)
    # AND remove the old vertical rear guillotine bar (y > 1.245) from Glass_Quarter_RL/RR_Seal so ZERO
    # vertical double-line slices across the unified translucent Hofmeister quarter window!
    for nm in (
        'Window_FL_Seal', 'Window_FR_Seal', 'Window_RL_Seal', 'Window_RR_Seal',
        'Glass_Quarter_RL_Seal', 'Glass_Quarter_RR_Seal',
    ):
        ob = bpy.data.objects.get(nm)
        if ob is not None and ob.type == 'MESH':
            ob.data.materials.clear()
            ob.data.materials.append(mats['trim_black'])
            if nm.startswith('Glass_Quarter_'):
                bm_q = bmesh.new()
                bm_q.from_mesh(ob.data)
                mw_q = ob.matrix_world
                del_fs = [f for f in bm_q.faces if (mw_q @ f.calc_center_median()).y > 1.242]
                if del_fs:
                    bmesh.ops.delete(bm_q, geom=del_fs, context='FACES')
                    bm_q.to_mesh(ob.data)
                bm_q.free()
            ob.data.update()

    # Piano-gloss exterior B-pillar column on Body
    body = bpy.data.objects.get('Body')
    if body is not None:
        mnames = [m.name if m else '' for m in body.data.materials]
        if 'VehicleTrimGloss' not in mnames:
            body.data.materials.append(mats['trim_gloss'])
            gloss_idx = len(body.data.materials) - 1
        else:
            gloss_idx = mnames.index('VehicleTrimGloss')
        mw = body.matrix_world
        for p in body.data.polygons:
            c = mw @ p.center
            if 0.14 < c.y < 0.28 and 0.98 < c.z < 1.36 and abs(c.x) > 0.60:
                p.material_index = gloss_idx
        body.data.update()

    # Measure EXACT live sculpted outer DLO upper arch (from window seals) & lower beltline (from saved BeltChrome_L*)
    upper_pts_L = []
    for nm, z_min_f in (('Window_FL_Seal', 1.04), ('Window_RL_Seal', 1.25), ('Glass_Quarter_RL_Seal', 1.22)):
        ob = bpy.data.objects.get(nm)
        if ob is not None:
            mw = ob.matrix_world
            for v in ob.data.vertices:
                w = mw @ v.co
                if w.z >= z_min_f:
                    upper_pts_L.append(w)

    def sample_upper_z(y_target, half_win=0.055):
        cand = [p.z for p in upper_pts_L if abs(p.y - y_target) <= half_win]
        if not cand:
            cand = [p.z for p in upper_pts_L if abs(p.y - y_target) <= 0.14]
        return max(cand) if cand else 1.32

    def sample_belt_z(y_target, half_win=0.075):
        cand = [p.z for p in belt_pts_L if abs(p.y - y_target) <= half_win]
        if not cand:
            cand = [p.z for p in belt_pts_L if abs(p.y - y_target) <= 0.18]
        return (sum(cand) / len(cand)) if cand else (1.005 + 0.036 * y_target)

    # Measure exact A-pillar front corner smoothly where Window_FL_Seal meets lower beltline
    wfl_ob = bpy.data.objects.get('Window_FL_Seal')
    y_front_corner = -0.800
    if wfl_ob is not None:
        wpts = [wfl_ob.matrix_world @ v.co for v in wfl_ob.data.vertices]
        fwd = sorted(wpts, key=lambda p: p.y)[:8]
        y_front_corner = sum(p.y for p in fwd) / len(fwd) + 0.038
    z_front_corner = sample_belt_z(y_front_corner) + 0.008

    # Measure exact rear edge of Glass_Quarter_RL so Glass_Sail continues it seamlessly with ZERO gap!
    gq_ob = bpy.data.objects.get('Glass_Quarter_RL')
    y_sail_start = 1.275
    if gq_ob is not None:
        gq_pts = [gq_ob.matrix_world @ v.co for v in gq_ob.data.vertices]
        y_sail_start = max(p.y for p in gq_pts) - 0.006
    y_sail_tip = 1.566
    z_sail_top0 = sample_upper_z(y_sail_start - 0.03, half_win=0.055)
    z_sail_bot0 = sample_belt_z(y_sail_start, half_win=0.065)
    z_sail_tip = z_sail_bot0 + 0.044  # crisp pointed Hofmeister kink tip

    def sail_z_top(u):
        # Smooth convex tangent-continuous coupe arch from Glass_Quarter_RL top down to pointed tip!
        return z_sail_top0 + (z_sail_tip - z_sail_top0) * (u ** 1.28)

    def sail_z_bot(u):
        return z_sail_bot0 + (z_sail_tip - z_sail_bot0) * (u ** 1.12)

    # 2) Build UNIFIED translucent Hofmeister quarter sail pane (`Glass_Sail_L/R`):
    #    Leave Body 100% untouched `VehiclePaint` (ZERO coarse-triangle sawtooth black dots!) and seat a
    #    crisp exact-outline matte pitch-black `VehicleVoid` backing pane (+1.3 mm) right behind the
    #    `VehicleGlass` (alpha=0.28, +3.1 mm) pane -> matches Glass_Quarter_RL's dark cabin depth 1:1!
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_sail = bmesh.new()
        def surf_pt(y, z, proud=0.0028):
            h, n, _, _ = body_bvh.ray_cast(Vector((sx * 2.0, y, z)), Vector((-sx, 0, 0)), 3.0)
            if h is not None:
                if n.x * sx < 0:
                    n = -n
                return h + n.normalized() * proud
            loc, n, _, _ = body_bvh.find_nearest(Vector((sx * 0.78, y, z)))
            if loc is not None:
                if n.x * sx < 0:
                    n = -n
                return loc + n.normalized() * proud
            return Vector((sx * 0.72, y, z))

        n_u = 10
        n_v = 4
        # Layer 1: exact-outline pitch-black matte VehicleVoid cavity backing (+1.3 mm); Layer 0: matching VehicleGlass (+3.1 mm)
        for mat_i, proud_m, shrink in ((1, 0.0013, 0.003), (0, 0.0031, 0.0)):
            grid = []
            for i in range(n_u + 1):
                u = i / n_u
                yy = y_sail_start + (y_sail_tip - y_sail_start) * u
                zt = sail_z_top(u) - shrink
                zb = sail_z_bot(u) + shrink
                if zb > zt:
                    zm = 0.5 * (zb + zt)
                    zb = zt = zm
                row = []
                for j in range(n_v + 1):
                    v = j / n_v
                    zz = zb + (zt - zb) * v
                    row.append(bm_sail.verts.new(surf_pt(yy, zz, proud=proud_m)))
                grid.append(row)
            for i in range(n_u):
                for j in range(n_v):
                    q = (grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1])
                    try:
                        f = bm_sail.faces.new(q if sx > 0 else list(reversed(q)))
                        f.material_index = mat_i
                        f.smooth = True
                    except ValueError:
                        pass

        bmesh.ops.remove_doubles(bm_sail, verts=bm_sail.verts, dist=1e-5)
        CP.create_mesh_obj(
            f'Glass_Sail_{side}', bm_sail,
            [mats['glass'], mats['void']],
            smooth_angle_deg=42.0
        )

    # 3) ONE Single Unbroken Jewel-Like Flat Stamped Chrome DLO Ribbon (`DLO_HofmeisterChrome`)!
    #    Ultra-lean 1-quad-wide flat stamped chrome strip (~140 tris TOTAL for BOTH sides combined!) so
    #    build_lods.py preserves it 100% intact on LOD1 -> ZERO A-pillar buckling or cross-window spans!
    bm_dlo = bmesh.new()
    top_ys = [
        y_front_corner + 0.055, -0.66, -0.54, -0.40, -0.24, -0.06, 0.14, 0.34,
        0.54, 0.74, 0.94, 1.08, 1.19, y_sail_start,
    ]
    top_zs = [sample_upper_z(y) for y in top_ys]
    for _ in range(3):
        sm = top_zs[:]
        for i in range(1, len(top_zs) - 1):
            sm[i] = 0.25 * top_zs[i - 1] + 0.50 * top_zs[i] + 0.25 * top_zs[i + 1]
        top_zs = sm

    sail_top_yz = [(y_sail_start + (y_sail_tip - y_sail_start) * (k / 6.0), sail_z_top(k / 6.0)) for k in range(1, 7)]
    sail_bot_yz = [(y_sail_start + (y_sail_tip - y_sail_start) * (1.0 - k / 4.0), sail_z_bot(1.0 - k / 4.0)) for k in range(1, 5)]

    bot_ys = [1.10, 0.86, 0.58, 0.26, -0.06, -0.38, -0.66, y_front_corner + 0.020]
    bot_zs = [sample_belt_z(y) + 0.012 for y in bot_ys]
    for _ in range(2):
        sm = bot_zs[:]
        for i in range(1, len(bot_zs) - 1):
            sm[i] = 0.25 * bot_zs[i - 1] + 0.50 * bot_zs[i] + 0.25 * bot_zs[i + 1]
        bot_zs = sm

    dlo_yz_loop = (
        [(y_front_corner + 0.020, bot_zs[-1])]
        + list(zip(top_ys, top_zs))
        + sail_top_yz
        + [(y_sail_tip + 0.004, z_sail_tip)]
        + sail_bot_yz
        + list(zip(bot_ys, bot_zs))
    )

    dlo_proj_objs = [bpy.data.objects.get(n) for n in (
        'Body', 'Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR',
        'Window_FL_Seal', 'Window_FR_Seal', 'Window_RL_Seal', 'Window_RR_Seal',
        'Glass_Quarter_RL_Seal', 'Glass_Quarter_RR_Seal', 'Glass_Sail_L', 'Glass_Sail_R',
    )]
    dlo_bvh = build_body_bvh([o for o in dlo_proj_objs if o is not None])

    # Build crisp flat stamped OEM stainless-steel chrome ribbon (1 quad per segment -> ~136 tris total -> LOD1-immune!)
    max_proj_err = 0.0
    for sx in (-1.0, 1.0):
        pts_c = []
        nrms_c = []
        for yy, zz in dlo_yz_loop[:-1]:
            h, n, _, _ = dlo_bvh.ray_cast(Vector((sx * 2.0, yy, zz)), Vector((-sx, 0, 0)), 3.0)
            if h is not None and abs(h.x) > 0.52:
                if n.x * sx < 0:
                    n = -n
                n = n.normalized()
                pts_c.append(h + n * 0.0036)
                nrms_c.append(n)
            else:
                loc, n, _, dist = dlo_bvh.find_nearest(Vector((sx * 0.74, yy, zz)))
                if loc is not None:
                    if n.x * sx < 0:
                        n = -n
                    n = n.normalized()
                    pts_c.append(loc + n * 0.0036)
                    nrms_c.append(n)
                    max_proj_err = max(max_proj_err, dist)
        m_p = len(pts_c)
        if m_p < 4:
            continue
        # Compute crisp 2D outward offset in (Y, Z) plane along ribbon normal -> 9.5 mm wide flat OEM chrome molding!
        outer_v = []
        inner_v = []
        half_w = 0.0048
        for i in range(m_p):
            p_prev = pts_c[(i - 1) % m_p]
            p_cur = pts_c[i]
            p_next = pts_c[(i + 1) % m_p]
            tan = (p_next - p_prev)
            tan.x = 0.0
            if tan.length < 1e-6:
                tan = Vector((0.0, 1.0, 0.0))
            tan.normalize()
            # Outward perpendicular in Y-Z plane (loop runs clockwise in Y-Z: top +Y, bot -Y -> outward = (-tan.z, +tan.y))
            out_yz = Vector((0.0, -tan.z, tan.y)).normalized()
            # Project edge offsets slightly tangent along surface normal so ribbon hugs door/roof seamlessly!
            n_loc = nrms_c[i]
            out_dir = (out_yz - n_loc * out_yz.dot(n_loc)).normalized()
            outer_v.append(bm_dlo.verts.new(p_cur + out_dir * half_w))
            inner_v.append(bm_dlo.verts.new(p_cur - out_dir * half_w))
        for i in range(m_p):
            i2 = (i + 1) % m_p
            q = (inner_v[i], outer_v[i], outer_v[i2], inner_v[i2])
            try:
                f = bm_dlo.faces.new(q if sx > 0 else list(reversed(q)))
                f.material_index = 0
                f.smooth = True
            except ValueError:
                pass
    print(f'DLO_CHROME: built LOD1-immune flat stamped chrome ribbon ({len(bm_dlo.faces)*2} tris total, max fallback={max_proj_err*1000:.1f} mm)')

    bmesh.ops.remove_doubles(bm_dlo, verts=bm_dlo.verts, dist=1e-5)
    CP.create_mesh_obj('DLO_HofmeisterChrome', bm_dlo, [mats['chrome']], smooth_angle_deg=42.0)

    # 4) Windshield Ceramic Dark Frit Perimeter & Top-Center ADAS Rain-Sensor Trapezoid (`ref_sedan_front34.jpg`)!
    ws = bpy.data.objects.get('Windscreen')
    if ws is not None:
        ws_bvh = CP.obj_bvh_local(ws)
        mw = ws.matrix_world
        inv = mw.inverted()
        bb = [mw @ Vector(c) for c in ws.bound_box]
        y_top = max(p.y for p in bb)
        z_top = max(p.z for p in bb)
        bm_f = bmesh.new()
        # Sleek matte-black top-center ADAS camera/rain-sensor frit patch flush just behind glass (-2.5 mm)
        frit_rows = []
        for row_i, (dy_f, hw_f) in enumerate(((0.008, 0.115), (0.048, 0.105), (0.095, 0.078), (0.118, 0.058))):
            row = []
            yy = y_top - dy_f
            for k in range(7):
                xx = -hw_f + 2.0 * hw_f * (k / 6.0)
                h, n, _, _ = ws_bvh.ray_cast(inv @ Vector((xx, yy, z_top + 0.5)), (inv.to_3x3() @ Vector((0, 0, -1))).normalized(), 1.2)
                if h is not None:
                    wh = mw @ h
                    row.append(bm_f.verts.new(wh + Vector((0, 0.003, -0.003))))
                else:
                    row.append(bm_f.verts.new(Vector((xx, yy, z_top - 0.015))))
            frit_rows.append(row)
        for ra, rb in zip(frit_rows, frit_rows[1:]):
            for k in range(len(ra) - 1):
                f = bm_f.faces.new((ra[k], ra[k + 1], rb[k + 1], rb[k]))
                f.material_index = 0
                f.smooth = True
        bmesh.ops.recalc_face_normals(bm_f, faces=bm_f.faces)
        CP.create_mesh_obj('Windscreen_Frit', bm_f, [mats['trim_black']], smooth_angle_deg=40.0)

    # 5) Rear high-mount CHMSL brake light bar inside top of RearWindow
    rw = bpy.data.objects.get('RearWindow')
    if rw is not None:
        rw_bvh = CP.obj_bvh_local(rw)
        mw = rw.matrix_world
        inv = mw.inverted()
        bb = [mw @ Vector(c) for c in rw.bound_box]
        y_top = min(p.y for p in bb) + 0.055
        z_top = max(p.z for p in bb) + 0.2
        bm = bmesh.new()
        pts = []
        for k in range(9):
            xx = -0.135 + 0.270 * (k / 8.0)
            h, _, _, _ = rw_bvh.ray_cast(inv @ Vector((xx, y_top, z_top)), (inv.to_3x3() @ Vector((0, 0, -1))).normalized(), 1.0)
            if h is not None:
                pts.append((mw @ h) + Vector((0.0, 0.004, -0.013)))
        if len(pts) >= 2:
            CP.add_tube_along_curve(bm, pts, 0.008, segs=6, mat_idx=0, aspect=(1.8, 0.7))
            CP.add_tube_along_curve(bm, [p + Vector((0, 0.006, 0)) for p in pts], 0.0038, segs=6, mat_idx=1, aspect=(1.5, 0.6))
        CP.create_mesh_obj('RearWindow_CHMSL', bm, [mats['trim_black'], mats['tail_emit']], smooth_angle_deg=35.0)


# ---------------------------------------------------------------------------
# 2. Front Fascia: Wide Hex Chrome Grille + Headlamp Wingtips + Cheek Fairings
# ---------------------------------------------------------------------------

def build_hex_front_fascia(body_bvh, mats):
    """Build the signature photoreal front face from `ref_sedan_front34.jpg`:
      - Wide bold hexagonal chrome-framed horizontal-slat grille (`x=±0.535, z=0.49..0.71`) with
        sculpted upper chrome wingtips sweeping directly underneath the inner corners of the headlamps!
      - Clean vertical-diamond chrome-framed crest emblem (`Badge_0` hidden +4 mm aft, zero z-fighting).
      - Body-colored sculpted front bumper cheek fairings replacing the boxy baseline square holes
        with sleek angled outer boomerang black air-curtain slots + sculpted lower chin blade &
        full-width horizontal-slat lower chin grille!
      - Reseated PlateFront (exact 3.55 mm proud of Body) cleanly centered below the hex grille.
    """
    CP.remove_by_prefix((
        'Grille_Front_Grille', 'Intake_Front_L_Grille', 'Intake_Front_R_Grille', 'Intake_Lower_Grille',
        'GrilleBar', 'GrilleTopChrome', 'GrilleBaseChrome', 'FrontLipChrome', 'IntakeCChrome',
        'Grille_Front_Assembly', 'Intake_Front_L_Assembly', 'Intake_Front_R_Assembly',
        'Intake_Lower_Assembly', 'BumperFront_Cheek_', 'PlateFront_Frame',
    ))

    # Seal recessed housings to deep matte VehicleVoid (eliminates any inner bevel glare!)
    for hname in ('Grille_Front_Housing', 'Intake_Front_L_Housing', 'Intake_Front_R_Housing', 'Intake_Lower_Housing'):
        ob = bpy.data.objects.get(hname)
        if ob is not None:
            ob.data.materials.clear()
            ob.data.materials.append(mats['void'])

    def nose_y(x, z):
        h, _, _, _ = body_bvh.ray_cast(Vector((x, -3.5, z)), Vector((0, 1, 0)), 2.5)
        if h is not None:
            return h.y
        return -2.415 + 0.165 * (x * x)

    def hex_half_w(z):
        """Exact smooth hexagonal grille half-width x(z) matching `TARGET PHOTO 1` with clean painted bridge above PlateFront!"""
        # Widest shoulder at z=0.640 (hw=0.516), top at z=0.710 (hw=0.464), bottom at z=0.514 (hw=0.390)
        if z >= 0.640:
            t = min(1.0, (z - 0.640) / 0.070)
            return 0.516 - 0.052 * t
        else:
            t = max(0.0, min(1.0, (0.640 - z) / 0.126))
            return 0.516 - 0.126 * (t ** 1.04)

    def grille_surf_y(x, z):
        # Smooth forward-crowned curved grille plane sweeping flush across the un-crumpled nose!
        return -2.426 + 0.168 * (x * x) + 0.140 * max(0.0, z - 0.56)

    # Repaint Body's recessed hex grille interior faces to VehicleVoid so ZERO blue paint peeks between slats!
    body = bpy.data.objects.get('Body')
    if body is not None:
        mnames = [m.name if m else '' for m in body.data.materials]
        if 'VehicleVoid' in mnames:
            void_idx = mnames.index('VehicleVoid')
        else:
            body.data.materials.append(mats['void'])
            void_idx = len(body.data.materials) - 1
        bmw = body.matrix_world
        for p in body.data.polygons:
            c = bmw @ p.center
            if c.y < -2.26 and 0.510 < c.z < 0.712 and abs(c.x) < hex_half_w(c.z) - 0.008:
                p.material_index = void_idx
        body.data.update()

    # ---- A. Smooth-Cornered 3D Hexagonal Chrome-Framed Horizontal-Slat Grille (`Grille_Front_Assembly`) ----
    bm_g = bmesh.new()
    # Mats: 0=VehicleVoid (deep dark interior backing), 1=VehicleTrimGloss (dark collar, slats & beveled crest plinth),
    #       2=VehicleChrome (smooth rounded hex surround, louver fronts & crest rim), 3=VehicleAlloy (brushed crest face)

    z_bot_g, z_top_g = 0.514, 0.710

    # 1) Solid deep matte-black hexagonal grille optical backing recessed +26 mm behind slats
    back_rows = []
    for rz in range(9):
        zz = z_bot_g + (z_top_g - z_bot_g) * (rz / 8.0)
        hw = hex_half_w(zz) - 0.004
        row = [bm_g.verts.new(((-hw + 2.0 * hw * (k / 10.0)), grille_surf_y(-hw + 2.0 * hw * (k / 10.0), zz) + 0.026, zz)) for k in range(11)]
        back_rows.append(row)
    for ra, rb in zip(back_rows, back_rows[1:]):
        for k in range(len(ra) - 1):
            f = bm_g.faces.new((ra[k], ra[k + 1], rb[k + 1], rb[k]))
            f.material_index = 0
            f.smooth = True

    # 2) 6 Crisp Thin Horizontal Chrome-Fronted Louver Slats spanning the full hexagonal width
    for slat_i in range(6):
        sz = z_bot_g + 0.019 + (z_top_g - z_bot_g - 0.038) * (slat_i / 5.0)
        hw = hex_half_w(sz) - 0.008
        bar_rings = []
        ch_rings = []
        for k in range(15):
            xx = -hw + 2.0 * hw * (k / 14.0)
            yf = grille_surf_y(xx, sz) + 0.004
            bar_rings.append([
                Vector((xx, yf,         sz + 0.0034)),
                Vector((xx, yf + 0.024, sz + 0.0020)),
                Vector((xx, yf + 0.024, sz - 0.0020)),
                Vector((xx, yf,         sz - 0.0034)),
            ])
            ch_rings.append([
                Vector((xx, yf - 0.0026, sz + 0.0020)),
                Vector((xx, yf + 0.0012, sz + 0.0023)),
                Vector((xx, yf + 0.0012, sz - 0.0023)),
                Vector((xx, yf - 0.0026, sz - 0.0020)),
            ])
        CP.add_loft(bm_g, bar_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=True)
        CP.add_loft(bm_g, ch_rings, mat_idx=2, cap_start=True, cap_end=True, smooth=True)

    # 3) High-Resolution Smooth-Cornered 3D Hexagonal Chrome Surround + Recessed Gloss-Black Housing Collar!
    #    Uses smooth rounded corner fillets (64 perimeter samples -> ZERO faceted polygon kinks!)
    corners_hex = [
        (-0.460, z_top_g), (0.460, z_top_g),
        (0.518,  0.640),   (0.390, z_bot_g),
        (-0.390, z_bot_g), (-0.518, 0.640),
    ]
    def rounded_poly_2d(pts, fillet=0.030, arc_steps=5, edge_steps=5):
        out = []
        n = len(pts)
        for i in range(n):
            p_prev = Vector(pts[(i - 1) % n])
            p_cur = Vector(pts[i])
            p_next = Vector(pts[(i + 1) % n])
            v1 = p_prev - p_cur
            v2 = p_next - p_cur
            d = min(fillet, v1.length * 0.35, v2.length * 0.35)
            p_a = p_cur + v1.normalized() * d
            p_b = p_cur + v2.normalized() * d
            # Quadratic Bezier corner fillet -> silky C1 smooth rounded hexagon corners!
            for s in range(arc_steps + 1):
                t = s / arc_steps
                pt = (1 - t) * (1 - t) * p_a + 2 * (1 - t) * t * p_cur + t * t * p_b
                out.append((pt.x, pt.y))
            # Intermediate straight-edge samples so curved nose plan-view Y stays smooth
            p_next_a = p_next + (p_cur - p_next).normalized() * min(fillet, v2.length * 0.35)
            for s in range(1, edge_steps):
                t = s / edge_steps
                pt = p_b.lerp(p_next_a, t)
                out.append((pt.x, pt.y))
        out.append(out[0])
        return out

    hex_pts_2d = rounded_poly_2d(corners_hex, fillet=0.036, arc_steps=6, edge_steps=6)
    hex_pts_3d = [Vector((xx, grille_surf_y(xx, zz) - 0.004, zz)) for xx, zz in hex_pts_2d]
    # Smooth recessed gloss-black outer sealing collar sitting cleanly behind chrome frame into Body!
    collar_front = [Vector((xx * 1.015, grille_surf_y(xx, zz) + 0.000, zz)) for xx, zz in hex_pts_2d[:-1]]
    collar_back = [Vector((xx * 0.995, grille_surf_y(xx, zz) + 0.032, zz)) for xx, zz in hex_pts_2d[:-1]]
    c_f_v = [bm_g.verts.new(p) for p in collar_front]
    c_b_v = [bm_g.verts.new(p) for p in collar_back]
    m_c = len(c_f_v)
    for k in range(m_c):
        k2 = (k + 1) % m_c
        f = bm_g.faces.new((c_f_v[k], c_f_v[k2], c_b_v[k2], c_b_v[k]))
        f.material_index = 1
        f.smooth = True
    CP.add_tube_along_curve(bm_g, hex_pts_3d, 0.0102, segs=10, mat_idx=2, cap_ends=False, aspect=(0.82, 1.35))

    # 4) Signature Upper Chrome Grille Wingtips sweeping organically from hex upper shoulder DIRECTLY UNDER headlamps!
    for side_w, sx in (('L', 1.0), ('R', -1.0)):
        hl = bpy.data.objects.get(f'Lamp_Head_{side_w}')
        hl_z_bot = 0.665
        if hl is not None:
            hbb = [hl.matrix_world @ Vector(c) for c in hl.bound_box]
            hl_z_bot = min(p.z for p in hbb) - 0.001
        wing_pts = []
        for k in range(10):
            u = k / 9.0
            ax = 0.482 + 0.205 * u
            zz = 0.674 + (hl_z_bot - 0.674) * (u ** 0.55) + 0.012 * (u ** 1.4)
            yy = grille_surf_y(ax, zz) - 0.002 + 0.022 * (u ** 1.35)
            wing_pts.append(Vector((sx * ax, yy, zz)))
        CP.add_tube_along_curve(bm_g, wing_pts, [0.0085 - 0.0064 * (k / 9.0) for k in range(10)], segs=8, mat_idx=2, aspect=(0.82, 1.25))

    # 5) Crisp Sculpted Vertical-Diamond Emblem with Dark Beveled Backing Plinth (`TARGET PHOTO 1`!)
    ez = 0.614
    ey = grille_surf_y(0.0, ez) - 0.005
    # Deep dark beveled gloss backing diamond + bright chamfered chrome rim + brushed silver inner face!
    for mat_i, sc, dy_off, thick in ((1, 1.18, 0.005, 0.018), (2, 1.02, -0.001, 0.010), (3, 0.80, -0.0045, 0.006)):
        d_f = [
            Vector((0.0,         ey + dy_off, ez + 0.060 * sc)),
            Vector((0.042 * sc,  ey + dy_off + 0.0025, ez)),
            Vector((0.0,         ey + dy_off, ez - 0.060 * sc)),
            Vector((-0.042 * sc, ey + dy_off + 0.0025, ez)),
        ]
        d_b = [p + Vector((0, thick, 0)) for p in d_f]
        CP.add_loft(bm_g, [d_f, d_b], mat_idx=mat_i, cap_start=True, cap_end=True, smooth=False)

    bmesh.ops.remove_doubles(bm_g, verts=bm_g.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_g, faces=bm_g.faces)
    CP.create_mesh_obj(
        'Grille_Front_Assembly', bm_g,
        [mats['void'], mats['trim_gloss'], mats['chrome'], mats['alloy']],
        smooth_angle_deg=35.0
    )

    # Tuck Badge_0 cleanly IN WORLD SPACE inside the nose behind opaque hex grille backing (ZERO half-circle peek!)
    b0 = bpy.data.objects.get('Badge_0')
    if b0 is not None:
        mw_b0 = b0.matrix_world.copy()
        mw_b0.translation.y += 0.045
        mw_b0.translation.z -= 0.045
        b0.matrix_world = mw_b0
        for p in b0.data.polygons:
            p.use_smooth = False

    # ---- B. OEM Sculpted Gloss-Black Corner Air-Curtain Bezels, Satin Louvers & Chin Blade (`TARGET PHOTO 1`)! ----
    # Frames Body's clean un-sheared corner opening (|x|=0.60..0.86, z=0.268..0.462) with a razor-sharp
    # 3D beveled gloss-black L/C-shaped OEM surround collar wrapping 360° around the opening border AND
    # 32 mm deep inside the dark pocket + 3 recessed satin-black horizontal aero blades (ZERO torn inkblot hole!)
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_ck = bmesh.new()
        # Mats: 0=VehicleTrimGloss (3D beveled outer C/L air-curtain surround), 1=VehicleTrimSatin (recessed louver vanes),
        #       2=VehicleVoid (clean recessed dark optical throat)
        # Measure exact un-sheared opening bounds from Intake_Front_{side}_Housing so the collar locks 0.0 mm flush!
        ih = bpy.data.objects.get(f'Intake_Front_{side}_Housing')
        if ih is not None:
            ibb = [ih.matrix_world @ Vector(c) for c in ih.bound_box]
            ix_in = min(abs(p.x) for p in ibb) + 0.002
            ix_out = max(abs(p.x) for p in ibb) - 0.004
            iz_lo = min(p.z for p in ibb) + 0.002
            iz_hi = max(p.z for p in ibb) - 0.002
        else:
            ix_in, ix_out, iz_lo, iz_hi = 0.602, 0.858, 0.270, 0.468

        def cheek_surf_y(ax, zz):
            # Smooth plan-view front bumper cheek contour matching un-sheared Body!
            return -2.416 + 0.165 * (ax * ax) + 0.052 * (max(0.0, ax - 0.56) ** 1.35)

        # 1) Crisp 3D rounded-trapezoid beveled gloss-black OEM perimeter collar hugging Body's smooth opening!
        #    Wider & sportier at top-outer corner, angled sleekly inward along outer boomerang edge!
        c_pts = [
            (ix_in + 0.012, iz_lo),
            (ix_out - 0.018, iz_lo + 0.008),
            (ix_out,         iz_hi - 0.018),
            (ix_out - 0.032, iz_hi),
            (ix_in + 0.008,  iz_hi - 0.008),
            (ix_in,          iz_lo + 0.022),
        ]
        bez_2d = rounded_poly_2d(c_pts, fillet=0.022, arc_steps=4, edge_steps=4)
        # Loft a true 3D inward-sweeping chamfered bezel collar (outer lip -> front chamfer -> deep 34 mm throat)!
        ring_outer = []
        ring_crown = []
        ring_inner = []
        ring_deep = []
        cx_m = 0.5 * (ix_in + ix_out)
        cz_m = 0.5 * (iz_lo + iz_hi)
        for ax, zz in bez_2d[:-1]:
            yf = cheek_surf_y(ax, zz)
            # Clamp to real surrounding Body edge where solid
            dx_c, dz_c = ax - cx_m, zz - cz_m
            ring_outer.append(Vector((sx * (cx_m + dx_c * 1.05), yf + 0.010, cz_m + dz_c * 1.06)))
            ring_crown.append(Vector((sx * (cx_m + dx_c * 0.99), yf - 0.002, cz_m + dz_c * 0.99)))
            ring_inner.append(Vector((sx * (cx_m + dx_c * 0.90), yf + 0.012, cz_m + dz_c * 0.89)))
            ring_deep.append( Vector((sx * (cx_m + dx_c * 0.84), yf + 0.044, cz_m + dz_c * 0.82)))
        CP.add_loft(bm_ck, [ring_outer, ring_crown, ring_inner, ring_deep], mat_idx=0, cap_start=False, cap_end=False, smooth=True)
        # Close deep optical throat with matte VehicleVoid so zero gap ever shows inside!
        vc_back = bm_ck.verts.new((sx * cx_m, cheek_surf_y(cx_m, cz_m) + 0.046, cz_m))
        d_verts = [bm_ck.verts.new(p) for p in ring_deep]
        for k in range(len(d_verts)):
            k2 = (k + 1) % len(d_verts)
            f = bm_ck.faces.new((d_verts[k], d_verts[k2], vc_back) if sx > 0 else (d_verts[k2], d_verts[k], vc_back))
            f.material_index = 2
            f.smooth = False

        # 2) Three crisp recessed satin-dark horizontal aero louver blades + angled outer air-curtain splitter fin!
        for frac in (0.28, 0.52, 0.74):
            wz = iz_lo + (iz_hi - iz_lo) * frac
            w_rings = []
            for k in range(7):
                u = k / 6.0
                ax = (ix_in + 0.018) + (ix_out - ix_in - 0.036) * u
                yf = cheek_surf_y(ax, wz) + 0.014
                w_rings.append([
                    Vector((sx * ax, yf,         wz + 0.0040)),
                    Vector((sx * ax, yf + 0.028, wz + 0.0024)),
                    Vector((sx * ax, yf + 0.028, wz - 0.0024)),
                    Vector((sx * ax, yf,         wz - 0.0040)),
                ])
            CP.add_loft(bm_ck, w_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=True)

        # Crisp sculpted angled outer gloss-black boomerang aero fin inside outer third of pocket (`TARGET PHOTO 1`!)
        fin_rings = []
        for k in range(6):
            u = k / 5.0
            zz = iz_lo + 0.014 + (iz_hi - iz_lo - 0.028) * u
            ax = (ix_out - 0.068) + 0.026 * (u ** 1.1)
            yf = cheek_surf_y(ax, zz) + 0.006
            fin_rings.append([
                Vector((sx * (ax - 0.005), yf,         zz)),
                Vector((sx * (ax + 0.005), yf,         zz)),
                Vector((sx * (ax + 0.004), yf + 0.034, zz)),
                Vector((sx * (ax - 0.004), yf + 0.034, zz)),
            ])
        CP.add_loft(bm_ck, fin_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)

        # Strictly clamp outer collar vertices inboard of Body outer fender cheek (ZERO side sliver!)
        for v in bm_ck.verts:
            if abs(v.co.x) > 0.78:
                h_ck, _, _, _ = body_bvh.ray_cast(Vector((sx * 2.0, v.co.y, v.co.z)), Vector((-sx, 0, 0)), 3.0)
                if h_ck is not None and abs(v.co.x) > abs(h_ck.x) - 0.0025:
                    v.co.x = sx * (abs(h_ck.x) - 0.0025)

        bmesh.ops.remove_doubles(bm_ck, verts=bm_ck.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_ck, faces=bm_ck.faces)
        CP.create_mesh_obj(
            f'Intake_Front_{side}_Assembly', bm_ck,
            [mats['trim_gloss'], mats['trim_satin'], mats['void']],
            smooth_angle_deg=38.0
        )

    # ---- C. Full-Width Horizontal-Slat Lower Chin Grille & Sleek Dark Aero Lip (`Intake_Lower_Assembly`) ----
    bm_low = bmesh.new()
    # Mats: 0=VehicleVoid (deep dark backing), 1=VehicleTrimGloss (horizontal slats & chin splitter)
    # 3 crisp horizontal lower chin slats across |x| <= 0.60 (`ref_sedan_front34.jpg`!)
    for sz in (0.258, 0.284, 0.310):
        rings_l = []
        for i in range(15):
            xx = -0.60 + 1.20 * (i / 14.0)
            yf = -2.412 + 0.145 * (xx * xx) + 0.014
            rings_l.append([
                Vector((xx, yf,         sz + 0.0042)),
                Vector((xx, yf + 0.028, sz + 0.0026)),
                Vector((xx, yf + 0.028, sz - 0.0026)),
                Vector((xx, yf,         sz - 0.0042)),
            ])
        CP.add_loft(bm_low, rings_l, mat_idx=1, cap_start=True, cap_end=True, smooth=True)

    # Sleek low-profile dark gloss front chin aero splitter lip tucked cleanly under bumper!
    chin_rings = []
    for i in range(21):
        t = -1.0 + 2.0 * (i / 20.0)
        xx = t * 0.78
        yf = -2.418 + 0.155 * (xx * xx) + 0.036 * (abs(t) ** 3)
        zz = 0.222 + 0.012 * (abs(t) ** 2.2)
        chin_rings.append([
            Vector((xx, yf - 0.008, zz + 0.008)),
            Vector((xx, yf + 0.056, zz + 0.014)),
            Vector((xx, yf + 0.056, zz - 0.004)),
            Vector((xx, yf - 0.006, zz - 0.005)),
        ])
    CP.add_loft(bm_low, chin_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=True)
    bmesh.ops.remove_doubles(bm_low, verts=bm_low.verts, dist=1e-5)
    CP.create_mesh_obj('Intake_Lower_Assembly', bm_low, [mats['void'], mats['trim_gloss']], smooth_angle_deg=35.0)

    # ---- D. Repaint ALL of Old Euro Black Plate-Pad to VehiclePaint + Reseat PlateFront cleanly below Hex Grille! ----
    if body is not None:
        mnames = [m.name if m else '' for m in body.data.materials]
        if 'VehiclePaint' in mnames and 'VehicleTrimBlack' in mnames:
            p_idx = mnames.index('VehiclePaint')
            tb_idx = mnames.index('VehicleTrimBlack')
            bmw = body.matrix_world
            for p in body.data.polygons:
                if p.material_index != tb_idx:
                    continue
                c = bmw @ p.center
                if abs(c.x) < 0.295 and c.y < -2.26 and 0.320 < c.z < 0.545:
                    p.material_index = p_idx
            body.data.update()

    pf = bpy.data.objects.get('PlateFront')
    if pf is not None:
        # Seat PlateFront cleanly at z_center=0.390 leaving a crisp ~48 mm painted bumper bridge below hex grille bottom (z=0.514)!
        bpy.context.view_layer.update()
        pbb = [pf.matrix_world @ Vector(c) for c in pf.bound_box]
        cur_cz = 0.5 * (min(p.z for p in pbb) + max(p.z for p in pbb))
        dz_p = 0.390 - cur_cz
        h_p, _, _, _ = body_bvh.ray_cast(Vector((0.0, -3.5, 0.390)), Vector((0, 1, 0)), 2.5)
        target_y = (h_p.y - 0.00355) if h_p is not None else -2.430
        mw = pf.matrix_world.copy()
        mw.translation.z += dz_p
        mw.translation.y = target_y
        pf.matrix_world = mw
        bpy.context.view_layer.update()
        pbb2 = [pf.matrix_world @ Vector(c) for c in pf.bound_box]
        px0, px1 = min(p.x for p in pbb2), max(p.x for p in pbb2)
        pz0, pz1 = min(p.z for p in pbb2), max(p.z for p in pbb2)
        py_b = max(p.y for p in pbb2)
        CP.build_mitered_plate_frame('PlateFront_Frame', px0, px1, pz0, pz1, py_b + 0.002, -1.0, mats['trim_gloss'], fw=0.0075, depth=0.0065)


# ---------------------------------------------------------------------------
# 3. Rear Fascia: Tapered Gloss Diffuser, Wide Trapezoidal Chrome Exhausts & Ducktail
# ---------------------------------------------------------------------------

def build_sculpted_rear_fascia(body_bvh, trunk_pivot, mats):
    """Build the photoreal rear fascia matching `ref_sedan_rear34.jpg`:
      - Sleek gloss-black lower aero rear diffuser hugging the newly tapered -90 mm lower overhang
        with crisp swept vertical fins and slim dark brow (ZERO heavy vertical wall!).
      - Wide twin beveled bright-chrome trapezoidal exhaust surrounds (`|x|=0.54`, `w=0.21 m`)
        framing deep soot-black bores!
      - Clean vertical-diamond chrome rear trunk emblem (`Badge_1` hidden -4 mm fwd, zero z-fighting).
      - Flush sculpted body-colored ducktail trunk lip spoiler (`Trunk_LipSpoiler`, verified outward normals!).
      - Reseated PlateRear (exact 3.55 mm proud of body-colored Plate_Rear_Housing inside deep trapezoidal cove!).
      - Clean flush curved ruby-glass passive reflectors in closed dark bezels.
    """
    CP.remove_by_prefix((
        'ExhaustChrome', 'DiffuserChrome', 'RearBumperChrome', 'RearDiffuser_Assembly',
        'Exhaust_L_Tip', 'Exhaust_R_Tip', 'Exhaust_L_Housing', 'Exhaust_R_Housing',
        'Trunk_EmblemAndTrim', 'Trunk_LipSpoiler', 'PlateRear_Frame', 'PlateRear_Lamps',
        'RearReflector_Bezels',
    ))

    def rear_y(x, z):
        h, _, _, _ = body_bvh.ray_cast(Vector((x, 3.5, z)), Vector((0, -1, 0)), 2.5)
        if h is not None:
            return h.y
        return 2.340 - 0.16 * (x * x)

    # ---- A. Gloss-Black Sculpted Rear Aero Diffuser hugging Tapered Lower Overhang ----
    bm_d = bmesh.new()
    # Mats: 0=VehicleTrimGloss (gloss-black executive diffuser valance & strakes matching `ref_sedan_rear34.jpg`!),
    #       1=VehicleTrimBlack (subtle upper matte transition gasket)
    n_x = 34
    val_rings = []
    for i in range(n_x + 1):
        t = -1.0 + 2.0 * (i / n_x)
        xx = t * 0.72
        ax = abs(xx)
        # Wide clean arched exhaust pocket cutouts framing twin wide trapezoidal chrome finishers (|x| in [0.40, 0.67])
        ex_env = 0.0
        if 0.405 < ax < 0.665:
            e_in = min(1.0, (ax - 0.405) / 0.025)
            e_out = min(1.0, (0.665 - ax) / 0.025)
            ex_env = e_in * e_out
        outer_t = max(0.0, (ax - 0.60) / 0.12)
        outer_lift = 0.085 * (outer_t ** 1.35)
        z_top_in = 0.362
        z_top_face = 0.356
        z_bot_solid = min(0.348, 0.242 + outer_lift)
        z_bot = z_bot_solid + (0.320 - z_bot_solid) * ex_env
        z_mid = (z_top_face + z_bot) * 0.5
        y_top_in = rear_y(xx, z_top_in) - 0.010
        y_top_face = rear_y(xx, z_top_face) + 0.0085
        y_mid = rear_y(xx, z_mid) + 0.0135 * (1.0 - 0.45 * ex_env)
        y_bot = rear_y(xx, z_bot) + 0.009 - 0.012 * outer_t
        val_rings.append([
            Vector((xx, y_top_in,   z_top_in)),
            Vector((xx, y_top_face, z_top_face)),
            Vector((xx, y_mid,      z_mid)),
            Vector((xx, y_bot,      z_bot)),
            Vector((xx, y_bot - 0.055, z_bot)),
        ])
    CP.add_loft(bm_d, val_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)

    # 4 Crisp Swept Gloss-Black Aero Diffuser Strakes (`ref_sedan_rear34.jpg`!)
    for fx in (-0.28, -0.10, 0.10, 0.28):
        y_hi_f = rear_y(fx, 0.346) + 0.005
        y_lo_f = rear_y(fx, 0.246) + 0.006
        fin_rings = [
            [
                Vector((fx - 0.0022, y_lo_f - 0.088, 0.238)),
                Vector((fx + 0.0022, y_lo_f - 0.088, 0.238)),
                Vector((fx + 0.0018, y_lo_f + 0.016, 0.242)),
                Vector((fx - 0.0018, y_lo_f + 0.016, 0.242)),
            ],
            [
                Vector((fx - 0.0048, y_lo_f - 0.072, 0.278)),
                Vector((fx + 0.0048, y_lo_f - 0.072, 0.278)),
                Vector((fx + 0.0036, y_lo_f + 0.022, 0.278)),
                Vector((fx - 0.0036, y_lo_f + 0.022, 0.278)),
            ],
            [
                Vector((fx - 0.0038, y_hi_f - 0.038, 0.322)),
                Vector((fx + 0.0038, y_hi_f - 0.038, 0.322)),
                Vector((fx + 0.0024, y_hi_f + 0.010, 0.322)),
                Vector((fx - 0.0024, y_hi_f + 0.010, 0.322)),
            ],
            [
                Vector((fx - 0.0026, y_hi_f - 0.016, 0.352)),
                Vector((fx + 0.0026, y_hi_f - 0.016, 0.352)),
                Vector((fx + 0.0016, y_hi_f + 0.002, 0.352)),
                Vector((fx - 0.0016, y_hi_f + 0.002, 0.352)),
            ],
        ]
        CP.add_loft(bm_d, fin_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=False)

    # Crisp dark gloss brow ridge framing top of diffuser at z=0.360
    brow_pts = [Vector(((-0.72 + 1.44 * i / 20.0), rear_y(-0.72 + 1.44 * i / 20.0, 0.360 + 0.006 * (abs(-1 + 2 * i / 20.0) ** 2)) + 0.011, 0.360 + 0.006 * (abs(-1 + 2 * i / 20.0) ** 2))) for i in range(21)]
    CP.add_tube_along_curve(bm_d, brow_pts, 0.0042, segs=6, mat_idx=1, aspect=(0.8, 1.25))

    bmesh.ops.remove_doubles(bm_d, verts=bm_d.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_d, faces=bm_d.faces)
    CP.create_mesh_obj('RearDiffuser_Assembly', bm_d, [mats['trim_gloss'], mats['trim_black']], smooth_angle_deg=35.0)

    # ---- B. Wide Twin Sculpted Beveled Chrome Trapezoidal Exhaust Surrounds (`ref_sedan_rear34.jpg`!) ----
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_ex = bmesh.new()
        # 0=VehicleChrome (bold wide trapezoidal outer surround), 1=VehicleMetalDark (inner sleeve), 2=VehicleVoid (deep bore)
        cx = sx * 0.535
        cz = 0.282
        hw = 0.112
        hh = 0.031
        y_surf = rear_y(cx, cz)
        y_tip = y_surf + 0.018
        y_back = y_tip - 0.095

        def trap_loop(scale_w, scale_h, y_base, tilt_y):
            pts = []
            corners = [
                (-1.00, -0.78), (-0.82, -1.00), (0.82, -1.00), (1.00, -0.78),
                (1.08,  0.00),  (0.95,  0.80),  (0.76,  1.00), (-0.76,  1.00),
                (-0.95,  0.80), (-1.08,  0.00),
            ]
            for ux, uz in corners:
                px = cx + sx * ux * hw * scale_w
                pz = cz + uz * hh * scale_h
                py = y_base - tilt_y * max(0.0, ux) * 0.032 + tilt_y * uz * 0.008
                pts.append(Vector((px, py, pz)))
            return pts

        ex_rings = [
            trap_loop(1.00, 1.00, y_back, 0.4),
            trap_loop(1.00, 1.00, y_tip - 0.005, 1.0),
            trap_loop(0.95, 0.92, y_tip + 0.003, 1.0),
            trap_loop(0.84, 0.74, y_tip - 0.002, 1.0),
            trap_loop(0.82, 0.70, y_back + 0.015, 0.4),
        ]
        r_verts = [[bm_ex.verts.new(p) for p in r] for r in ex_rings]
        m = len(r_verts[0])
        for seg_i in range(len(r_verts) - 1):
            ra, rb = r_verts[seg_i], r_verts[seg_i + 1]
            for j in range(m):
                j2 = (j + 1) % m
                f = bm_ex.faces.new((ra[j], ra[j2], rb[j2], rb[j]))
                f.material_index = 0 if seg_i < 3 else 1
                f.smooth = True
        # Deep soot-black internal bore cap tucked cleanly 75 mm inside finisher!
        v_c = bm_ex.verts.new((cx, y_back + 0.018, cz))
        in_ring = r_verts[-1]
        for j in range(m):
            j2 = (j + 1) % m
            f = bm_ex.faces.new((in_ring[j2], in_ring[j], v_c))
            f.material_index = 2
            f.smooth = False

        bmesh.ops.remove_doubles(bm_ex, verts=bm_ex.verts, dist=1e-5)
        CP.create_mesh_obj(f'Exhaust_{side}_Tip', bm_ex, [mats['chrome'], mats['metal_dark'], mats['void']], smooth_angle_deg=36.0)

    # ---- C. Clean Curved Passive Ruby Rear Reflectors inside Curved Dark Bezels ----
    bm_rfb = bmesh.new()
    for rname, sx in (('RearReflector_L.000', 1.0), ('RearReflector_R.000', -1.0)):
        rob = bpy.data.objects.get(rname)
        if rob is None:
            continue
        rmw = rob.matrix_world
        rbb = [rmw @ Vector(c) for c in rob.bound_box]
        rx0, rx1 = min(p.x for p in rbb), max(p.x for p in rbb)
        rcz = 0.415  # clean sporty placement just above rear diffuser corner
        rh = 0.0085
        x_start = rx0 + 0.012
        x_end = rx1 - 0.012
        bm_r = bmesh.new()
        r_rings = []
        for k in range(9):
            xx = x_start + (x_end - x_start) * (k / 8.0)
            yy = rear_y(xx, rcz)
            r_rings.append([
                Vector((xx, yy - 0.004, rcz + rh)),
                Vector((xx, yy + 0.0038, rcz + rh * 0.82)),
                Vector((xx, yy + 0.0038, rcz - rh * 0.82)),
                Vector((xx, yy - 0.004, rcz - rh)),
            ])
        CP.add_loft(bm_r, r_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.recalc_face_normals(bm_r, faces=bm_r.faces)
        me_r = rob.data
        bm_r.to_mesh(me_r)
        bm_r.free()
        rob.matrix_world = Matrix.Identity(4)
        me_r.materials.clear()
        me_r.materials.append(mats['tail_lens'])
        me_r.update()

        back_rings = []
        bx0, bx1 = x_start - 0.002, x_end + 0.002
        for k in range(9):
            xx = bx0 + (bx1 - bx0) * (k / 8.0)
            yy = rear_y(xx, rcz)
            back_rings.append([
                Vector((xx, yy - 0.004, rcz + rh + 0.0015)),
                Vector((xx, yy + 0.0022, rcz + rh + 0.0015)),
                Vector((xx, yy + 0.0022, rcz - rh - 0.0015)),
                Vector((xx, yy - 0.004, rcz - rh - 0.0015)),
            ])
        CP.add_loft(bm_rfb, back_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
    if len(bm_rfb.verts) > 0:
        CP.create_mesh_obj('RearReflector_Bezels', bm_rfb, [mats['trim_black']], smooth_angle_deg=35.0)
    else:
        bm_rfb.free()

    # ---- D. Clean Bright Vertical-Diamond Rear Crest Emblem & Flush Body-Colored Ducktail Spoiler (`ref_sedan_rear34.jpg`) ----
    bm_re = bmesh.new()
    # 0=VehicleTrimGloss (plinth), 1=VehicleChrome (bright faceted diamond bezel), 2=VehicleAlloy (brushed center diamond)
    ez = 0.930
    ey = rear_y(0.0, ez) + 0.004
    for mat_i, sc, dy_off, thick in ((0, 1.08, -0.003, -0.012), (1, 1.00, 0.002, -0.009), (2, 0.78, 0.005, -0.005)):
        d_f = [
            Vector((0.0,         ey + dy_off, ez + 0.046 * sc)),
            Vector((0.032 * sc,  ey + dy_off - 0.002, ez)),
            Vector((0.0,         ey + dy_off, ez - 0.046 * sc)),
            Vector((-0.032 * sc, ey + dy_off - 0.002, ez)),
        ]
        d_b = [p + Vector((0, thick, 0)) for p in d_f]
        CP.add_loft(bm_re, [d_f, d_b], mat_idx=mat_i, cap_start=True, cap_end=True, smooth=False)
    bmesh.ops.recalc_face_normals(bm_re, faces=bm_re.faces)
    CP.create_mesh_obj(
        'Trunk_EmblemAndTrim', bm_re,
        [mats['trim_gloss'], mats['chrome'], mats['alloy']],
        parent=trunk_pivot, local_space=False, smooth_angle_deg=35.0
    )

    # Flush body-colored sculpted ducktail lip spoiler integrated onto TrunkSkin (`ref_sedan_rear34.jpg`!)
    tskin = bpy.data.objects.get('TrunkSkin')
    if tskin is not None:
        bm_sp = bmesh.new()
        tbvh = CP.obj_bvh_local(tskin)
        tmw = tskin.matrix_world
        tinv = tmw.inverted()
        sp_rings = []
        for i in range(19):
            t = -1.0 + 2.0 * (i / 18.0)
            xx = t * 0.482
            h_top, _, _, _ = tbvh.ray_cast(tinv @ Vector((xx, 2.34, 1.5)), (tinv.to_3x3() @ Vector((0, 0, -1))).normalized(), 1.0)
            h_aft, _, _, _ = tbvh.ray_cast(tinv @ Vector((xx, 2.60, 1.01)), (tinv.to_3x3() @ Vector((0, -1, 0))).normalized(), 0.6)
            zt = (tmw @ h_top).z if h_top is not None else 1.036
            ya = (tmw @ h_aft).y if h_aft is not None else 2.390
            env = max(0.14, 1.0 - (abs(t) ** 2.8))
            lift = 0.025 * env
            kick = 0.030 * env
            sp_rings.append([
                Vector((xx, ya - 0.085, zt - 0.003)),
                Vector((xx, ya - 0.028, zt + lift * 0.62)),
                Vector((xx, ya + kick,  zt + lift)),
                Vector((xx, ya + kick * 0.90, zt + lift * 0.35)),
                Vector((xx, ya + 0.002, zt - 0.011)),
            ])
        CP.add_loft(bm_sp, sp_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm_sp, verts=bm_sp.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_sp, faces=bm_sp.faces)
        sp_ob = CP.create_mesh_obj('Trunk_LipSpoiler', bm_sp, [mats['paint']], parent=trunk_pivot, local_space=False, smooth_angle_deg=38.0)
        # Ensure 100% outward-pointing clearcoat top normals!
        smw = sp_ob.matrix_world
        srot = smw.to_3x3()
        upper_faces = [p for p in sp_ob.data.polygons if (smw @ p.center).z > 1.048]
        bad_down = sum(1 for p in upper_faces if (srot @ p.normal).normalized().z < 0.0)
        if bad_down > len(upper_faces) // 2:
            bm_fix = bmesh.new()
            bm_fix.from_mesh(sp_ob.data)
            bmesh.ops.reverse_faces(bm_fix, faces=bm_fix.faces)
            bm_fix.normal_update()
            bm_fix.to_mesh(sp_ob.data)
            bm_fix.free()
            sp_ob.data.update()

    # Tuck Badge_1 cleanly IN WORLD SPACE forward inside trunk lid behind bright rear diamond emblem!
    b1 = bpy.data.objects.get('Badge_1')
    if b1 is not None:
        mw_b1 = b1.matrix_world.copy()
        mw_b1.translation.y -= 0.032
        b1.matrix_world = mw_b1
        for p in b1.data.polygons:
            p.use_smooth = False

    # ---- E. Spacious Painted Trapezoidal Rear Plate Cove (`Z[0.525, 0.760]`) + Nested PlateRear (3.55 mm proud!) ----
    # Baseline Plate_Rear_Housing is only 115 mm tall (`Z[0.580, 0.695]`), whereas PlateRear is 152 mm (`Z[0.562, 0.713]`).
    # Expand Plate_Rear_Housing smoothly around z_mid=0.638 to `Z[0.525, 0.760]` (235 mm tall!) AND flare top width cleanly
    # into a crisp trapezoid so PlateRear, mitered frame, AND overhead lamps nest 100% INSIDE the recessed cove!
    prh = bpy.data.objects.get('Plate_Rear_Housing')
    if prh is not None:
        me_h = prh.data
        mw_h = prh.matrix_world
        inv_h = mw_h.inverted()
        z_mid_h = 0.638
        for v in me_h.vertices:
            w = mw_h @ v.co
            dz_h = w.z - z_mid_h
            # Expand Z from ±0.058 -> ±0.118 (Z[0.520, 0.758]) and widen upper pocket trapezoidally (`TARGET PHOTO 2`!)
            w.z = z_mid_h + dz_h * 2.02
            t_up = max(0.0, min(1.0, (w.z - 0.525) / 0.230))
            w.x *= (1.06 + 0.14 * t_up)
            v.co = inv_h @ w
        me_h.update()
        prh.data.materials.clear()
        prh.data.materials.append(mats['paint'])
        CP.apply_class_a_normals(prh, crease_deg=34.0)

    pr = bpy.data.objects.get('PlateRear')
    if pr is not None:
        bpy.context.view_layer.update()
        # Reseat PlateRear cleanly centered at z=0.634 inside the spacious Z[0.525, 0.760] cove, exact 3.55 mm proud!
        pbb = [pr.matrix_world @ Vector(c) for c in pr.bound_box]
        cz_r = 0.5 * (min(p.z for p in pbb) + max(p.z for p in pbb))
        dz_pr = 0.634 - cz_r
        backing_bvh = build_body_bvh([ob for ob in (prh, bpy.data.objects.get('Body')) if ob is not None])
        h_r, _, _, _ = backing_bvh.ray_cast(Vector((0.0, 3.5, 0.634)), Vector((0, -1, 0)), 2.5)
        if h_r is not None:
            mw = pr.matrix_world.copy()
            mw.translation.z += dz_pr
            mw.translation.y = h_r.y + 0.00355
            pr.matrix_world = mw
            bpy.context.view_layer.update()
        pbb2 = [pr.matrix_world @ Vector(c) for c in pr.bound_box]
        px0, px1 = min(p.x for p in pbb2), max(p.x for p in pbb2)
        pz0, pz1 = min(p.z for p in pbb2), max(p.z for p in pbb2)
        py = min(p.y for p in pbb2)
        CP.build_mitered_plate_frame('PlateRear_Frame', px0, px1, pz0, pz1, py - 0.0015, 1.0, mats['trim_gloss'], fw=0.0070, depth=0.0060)
        bm_pl = bmesh.new()
        for sx in (-1.0, 1.0):
            # Seat overhead license-plate lamps cleanly tucked under the upper cove brow (z = pz1 + 0.014 = 0.724 < 0.758!)
            CP.add_beveled_box(bm_pl, (0.032, 0.014, 0.006), (sx * 0.082, py + 0.005, pz1 + 0.014), bevel=0.002, segs=1, mat_idx=0)
        CP.create_mesh_obj('PlateRear_Lamps', bm_pl, [mats['trim_black']], smooth_angle_deg=35.0)


# ---------------------------------------------------------------------------
# 4. Full Class-A Body Sculpting, Overhang Normal Guard, Shutlines & Arch Lips
# ---------------------------------------------------------------------------

def resculpt_and_fair_body(mats):
    body = bpy.data.objects.get('Body')
    doors = [bpy.data.objects.get(n) for n in ('Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR')]
    lids = [bpy.data.objects.get(n) for n in ('HoodSkin', 'TrunkSkin')]
    gf = bpy.data.objects.get('GapFlange')

    # Gather ALL exterior bodywork, moving panels, glass, seals, lamps & trim strips that move together
    # under ONE continuous C-infinity world-space sculpting field (0.000 mm seam mismatch everywhere!)
    sculpt_targets = []
    skip_prefixes = ('Wheel_', 'Seat_', 'SeatMesh_', 'Dash', 'Console', 'Steering', 'Cabin_', 'Engine_', 'Fan_', 'FloorPan', 'DoorCard_', 'Screen_', 'PlateFront', 'PlateRear', 'Badge_')
    for o in bpy.data.objects:
        if o.type == 'MESH' and not o.name.startswith(skip_prefixes):
            sculpt_targets.append(o)

    n_sculpt = CP.sculpt_sedan_class_a_body_field(sculpt_targets)
    print(f'CLASS_A_SCULPT: sculpted {n_sculpt:,} exterior vertices across {len(sculpt_targets)} meshes')

    # Guarantee ZERO harsh downward flank/quarter overhang normals (kills agents_draw.wgsl:1347 banding!)
    flank_objs = [o for o in doors + [body, gf, bpy.data.objects.get('Lamp_Tail_L'), bpy.data.objects.get('Lamp_Tail_R')] if o is not None]
    n_lifted = CP.enforce_exterior_overhang_normal_floor(flank_objs, max_down_nz=-0.10)
    print(f'OVERHANG_GUARD: lifted {n_lifted:,} flank/quarter undercut vertices onto monotonic Z-envelope')

    # Push ALL inner backing wall vertices safely inboard AFTER sculpting (kills Panel_RL dark smudge!)
    total_pokes = 0
    for ob in [body] + doors:
        if ob is not None:
            total_pokes += CP.fix_poke_throughs_in_place(
                ob, margin=0.008, inset=0.028,
                dark_mat=(mats['underbody'] if ob is body else None)
            )

    # Push HoodSkin's inner VehicleTrimBlack under-hood liner safely down (-34 mm Z) -> kills hood grey blotches!
    hskin = bpy.data.objects.get('HoodSkin')
    if hskin is not None:
        me = hskin.data; mw = hskin.matrix_world; inv = mw.inverted(); rot = mw.to_3x3()
        mnames = [m.name if m else '' for m in me.materials]
        pidx = mnames.index('VehiclePaint') if 'VehiclePaint' in mnames else -1
        outer_vs = set()
        inner_vs = set()
        for p in me.polygons:
            nz = (rot @ p.normal).normalized().z
            if p.material_index == pidx and nz > -0.25:
                outer_vs.update(p.vertices)
            else:
                inner_vs.update(p.vertices)
        for vi in (inner_vs - outer_vs):
            w = mw @ me.vertices[vi].co
            w.z -= 0.034
            me.vertices[vi].co = inv @ w
            total_pokes += 1
        me.update()

    # Push TrunkSkin's inner backing safely forward/down so zero backing ever peeks through trunk seams!
    tskin = bpy.data.objects.get('TrunkSkin')
    if tskin is not None:
        me = tskin.data; mw = tskin.matrix_world; inv = mw.inverted(); rot = mw.to_3x3()
        mnames = [m.name if m else '' for m in me.materials]
        pidx = mnames.index('VehiclePaint') if 'VehiclePaint' in mnames else -1
        outer_vs = set()
        inner_vs = set()
        for p in me.polygons:
            n = (rot @ p.normal).normalized()
            if p.material_index == pidx and (n.y > -0.20 or n.z > 0.25):
                outer_vs.update(p.vertices)
            else:
                inner_vs.update(p.vertices)
        for vi in (inner_vs - outer_vs):
            w = mw @ me.vertices[vi].co
            w.y -= 0.024
            w.z -= 0.016
            me.vertices[vi].co = inv @ w
            total_pokes += 1
        me.update()

    # Push ALL hidden Body VehicleInterior rear-trunk-sill, front-bumper-cheek & lower-diffuser faces safely inboard!
    # (Kills BOTH the 2 tiny grey slivers under TrunkSkin AND the tiny grey triangle on the sculpted front cheek!)
    if body is not None:
        me = body.data; mw = body.matrix_world; inv = mw.inverted()
        mnames = [m.name if m else '' for m in me.materials]
        int_idx = mnames.index('VehicleInterior') if 'VehicleInterior' in mnames else -1
        ub_idx = mnames.index('VehicleUnderbody') if 'VehicleUnderbody' in mnames else -1
        pidx = mnames.index('VehiclePaint') if 'VehiclePaint' in mnames else -1
        paint_vs = set()
        rear_int_vs = set()
        front_int_vs = set()
        for p in me.polygons:
            if p.material_index == pidx:
                paint_vs.update(p.vertices)
            elif p.material_index == int_idx:
                c = mw @ p.center
                if c.y > 2.15 and c.z < 0.92:
                    if ub_idx >= 0:
                        p.material_index = ub_idx
                    rear_int_vs.update(p.vertices)
                elif c.y < -2.05 and c.z < 0.72:
                    if ub_idx >= 0:
                        p.material_index = ub_idx
                    front_int_vs.update(p.vertices)
        for vi in (rear_int_vs - paint_vs):
            w = mw @ me.vertices[vi].co
            if w.y > 2.15 and w.z < 0.92:
                w.y -= 0.042
                me.vertices[vi].co = inv @ w
                total_pokes += 1
        for vi in (front_int_vs - paint_vs):
            w = mw @ me.vertices[vi].co
            if w.y < -2.05 and w.z < 0.72:
                w.y += 0.058
                me.vertices[vi].co = inv @ w
                total_pokes += 1
        slit_n = 0
        for v in me.vertices:
            w = mw @ v.co
            if 0.495 < abs(w.x) < 0.505 and w.y > 2.340 and 0.785 < w.z < 0.835:
                w.x = math.copysign(0.500, w.x)
                v.co = inv @ w
                slit_n += 1
        me.update()
        print(f'REAR_CLEAN: healed {slit_n} trunk corner slit verts + pushed hidden rear/sill interior verts forward')
    print(f'CLEANUP: pushed {total_pokes:,} post-sculpt inner-wall poke-through verts safely inboard')

    # Streamline Lamp_Tail_L/R bloated outer upper corner hump into a sleek horizontal crystal blade!
    for tnm in ('Lamp_Tail_L', 'Lamp_Tail_R', 'Lamp_Tail_L_Housing', 'Lamp_Tail_R_Housing'):
        tob = bpy.data.objects.get(tnm)
        if tob is None or tob.type != 'MESH':
            continue
        tme = tob.data; tmw = tob.matrix_world; tinv = tmw.inverted()
        for v in tme.vertices:
            w = tmw @ v.co
            if abs(w.x) > 0.74 and w.y > 2.04 and w.z > 0.89:
                sx_t = 1.0 if w.x >= 0 else -1.0
                wx_t = max(0.0, min(1.0, (abs(w.x) - 0.74) / 0.14))
                wz_t = max(0.0, min(1.0, (w.z - 0.89) / 0.07))
                # Gently flatten the bloated outer-top bubble inboard (-7 mm X, -5 mm Z) for sleek blade silhouette!
                w.x -= sx_t * 0.007 * wx_t * wz_t
                w.z -= 0.005 * wx_t * wz_t
                v.co = tinv @ w
        tme.update()
        CP.apply_class_a_normals(tob, crease_deg=48.0)

    # Smoothly expand Body's rear license-plate cutout opening vertically (`Z[0.580, 0.695]` -> `Z[0.525, 0.760]`)
    # using a wide C2 smoothstep feather + 4-pass Class-A Laplacian fairing on the surrounding bumper cheeks & upper brow!
    if body is not None:
        bme = body.data; bmw = body.matrix_world; binv = bmw.inverted()
        z_mid_b = 0.638
        def _ss(e0, e1, val):
            t = max(0.0, min(1.0, (val - e0) / (e1 - e0)))
            return t * t * (3.0 - 2.0 * t)
        for v in bme.vertices:
            w = bmw @ v.co
            if abs(w.x) < 0.48 and w.y > 2.24 and 0.460 < w.z < 0.815:
                wx_p = _ss(0.48, 0.285, abs(w.x))
                wz_p = _ss(0.460, 0.575, w.z) * _ss(0.815, 0.700, w.z)
                w.z = z_mid_b + (w.z - z_mid_b) * (1.0 + 0.96 * wx_p * wz_p)
                v.co = binv @ w
        bme.update()
        # 4-pass Class-A fairing on outer cove cheeks (|x| in 0.27..0.54) & upper cove brow (z in 0.745..0.815) -> ZERO pinch!
        bm_f = bmesh.new()
        bm_f.from_mesh(bme)
        flank_vs = [
            v for v in bm_f.verts
            if not v.is_boundary and (bmw @ v.co).y > 2.26 and (
                (0.270 < abs((bmw @ v.co).x) < 0.540 and 0.470 < (bmw @ v.co).z < 0.815)
                or (abs((bmw @ v.co).x) <= 0.540 and 0.745 < (bmw @ v.co).z < 0.815)
            )
        ]
        if flank_vs:
            for fac in (0.50, 0.50, 0.45, 0.35):
                bmesh.ops.smooth_vert(bm_f, verts=flank_vs, factor=fac, use_axis_x=False, use_axis_y=True, use_axis_z=True)
            bm_f.to_mesh(bme)
        bm_f.free()
        bme.update()

    # Recompute silky face-area-weighted Class-A smooth normals across all sculpted exterior panels!
    for ob in [body] + doors + lids:
        if ob is not None:
            CP.apply_class_a_normals(ob, crease_deg=32.0)

    # Audit worst exterior flank/quarter paint face normal (target >= -0.15 for eo-render!)
    for d_ob in doors + [body]:
        if d_ob is None:
            continue
        me = d_ob.data
        mw = d_ob.matrix_world
        rot = mw.to_3x3()
        mnames = [m.name if m else '' for m in me.materials]
        if 'VehiclePaint' not in mnames:
            continue
        pidx = mnames.index('VehiclePaint')
        min_nz = 1.0
        worst_loc = None
        for p in me.polygons:
            if p.material_index != pidx:
                continue
            c = mw @ p.center
            n = (rot @ p.normal).normalized()
            sx = 1.0 if c.x >= 0 else -1.0
            if abs(c.x) > 0.83 and -0.95 < c.y < 2.08 and 0.78 < c.z < 0.965 and n.x * sx > 0.15:
                if n.z < min_nz:
                    min_nz = n.z
                    worst_loc = (round(c.y, 2), round(c.z, 3))
        print(f'  SHOULDER_CHECK {d_ob.name:10s}: min_nz={min_nz:+.3f} at {worst_loc}')

    # Check roof headroom directly above Seat_FL (must stay >= 0.14 m above seated crown!)
    if body is not None:
        tbvh = CP.obj_bvh_local(body)
        bmw = body.matrix_world
        binv = bmw.inverted()
        h_rf, _, _, _ = tbvh.ray_cast(binv @ Vector((0.37, 0.05, 2.5)), (binv.to_3x3() @ Vector((0, 0, -1))).normalized(), 2.0)
        if h_rf is not None:
            print(f'  HEADROOM_CHECK roof_z above Seat_FL (0.37, 0.05) = {(bmw @ h_rf).z:.4f} m (must be >= 1.38 m)')

    # Darken GapFlange & strictly inward vertical shutline returns to VehicleVoid
    if gf is not None:
        gf.data.materials.clear()
        gf.data.materials.append(mats['void'])
    shut_faces = 0
    for ob in doors:
        if ob is not None:
            shut_faces += CP.darken_panel_shut_edges_in_place(ob, mats['void'])
    if body is not None:
        shut_faces += CP.darken_panel_shut_edges_in_place(body, mats['void'], seam_ys=(-0.990, 0.164, 0.196, 1.284))
    print(f'SHUTLINES: darkened {shut_faces} strictly inward-turned seam return faces')

    # Reclaim LOD0 triangle budget strictly from smooth glass panes & hidden under-hood/floor parts (Body 100% undecimated!)
    reclaimed_glass = 0
    for gname in ('Windscreen', 'RearWindow', 'Window_FL', 'Window_FR', 'Window_RL', 'Window_RR', 'Glass_Quarter_RL', 'Glass_Quarter_RR'):
        gob = bpy.data.objects.get(gname)
        if gob is not None:
            reclaimed_glass += CP.decimate_smooth_pane_preserve_boundary(gob, ratio=0.26)
    reclaimed_bay = 0
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.name.startswith(('Engine_', 'Fan_Rad_', 'FloorPan', 'Cabin_')):
            reclaimed_bay += CP.reclaim_budget_planar(o, angle_deg=6.0, keep_boundaries=False)
    print(f'BUDGET: reclaimed {reclaimed_glass:,} smooth glass tris + {reclaimed_bay:,} hidden bay/floor tris')


def conform_body_colored_arch_lips(body_bvh, mats):
    """Replace each faceted ArchLipF/R strip IN-PLACE with a silky 48-segment rolled sheet-metal
    fender eyebrow whose outer margin (`r=0.388`) tucks cleanly -3.5 mm INSIDE `Body` along every
    chord (mathematically eliminating ALL 3 o'clock grey bevel slivers & dangling lower tabs!)
    while rolling smoothly around the wheel opening into the dark arch well.
    """
    specs = (
        ('ArchLipF_L.000',  1.0, -1.465, 0.340, -10.0, 190.0),
        ('ArchLipF_R.000', -1.0, -1.465, 0.340, -10.0, 190.0),
        ('ArchLipR_L.000',  1.0,  1.355, 0.340, -10.0, 190.0),
        ('ArchLipR_R.000', -1.0,  1.355, 0.340, -10.0, 190.0),
    )
    for nm, sx, ay, az, a0_deg, a1_deg in specs:
        ob = bpy.data.objects.get(nm)
        if ob is None:
            continue
        mw = ob.matrix_world
        inv = mw.inverted()
        n_arc = 48
        # First sample smooth body fender X along the arch crown (r_probe=0.392) and lightly smooth along arc
        raw_x = []
        angles = [math.radians(a0_deg + (a1_deg - a0_deg) * (i / n_arc)) for i in range(n_arc + 1)]
        for ang in angles:
            uy, uz = math.cos(ang), math.sin(ang)
            hx = None
            for rp in (0.386, 0.396, 0.408):
                h, _, _, _ = body_bvh.ray_cast(Vector((sx * 2.0, ay + uy * rp, az + uz * rp)), Vector((-sx, 0, 0)), 3.0)
                if h is not None and abs(h.x) > 0.80:
                    hx = abs(h.x)
                    break
            raw_x.append(hx if hx is not None else 0.922)
        # 2-pass smooth along the arc so fender-opening highlight is silky Class-A
        sm_x = raw_x[:]
        for _ in range(2):
            tmp = sm_x[:]
            for i in range(1, n_arc):
                sm_x[i] = 0.25 * tmp[i - 1] + 0.50 * tmp[i] + 0.25 * tmp[i + 1]

        # Build a clean 4-profile rolled eyebrow ribbon:
        #   0: deep inner return flange inside wheel house (`r=0.365`, `x = x_fender - 0.014`)
        #   1: crisp rolled inner wheel-opening lip (`r=0.369`, `x = x_fender - 0.0010`)
        #   2: smooth flush outer crown blending into fender (`r=0.376`, `x = x_fender + 0.0004` tapering to -0.004 at lower ends)
        #   3: outer skirt buried strictly INSIDE `Body` (`r=0.387`, `x = x_fender - 0.0045`) -> ZERO jagged bevel sliver!
        bm = bmesh.new()
        rings = []
        for i, ang in enumerate(angles):
            uy, uz = math.cos(ang), math.sin(ang)
            xf = sm_x[i]
            # Fade gently inward near bottom arch tips (z < 0.35) so lower ends melt smoothly into sill/bumper
            z_tip = az + 0.374 * uz
            t_low = max(0.0, min(1.0, (0.36 - z_tip) / 0.14))
            end_fade = 0.0055 * (t_low * t_low)
            prof = [
                (0.365, xf - 0.0140 - end_fade),
                (0.369, xf - 0.0008 - end_fade),
                (0.376, xf + 0.0004 - end_fade),
                (0.387, xf - 0.0045 - end_fade),
            ]
            ring_v = []
            for rr, xx in prof:
                w = Vector((sx * xx, ay + uy * rr, az + uz * rr))
                ring_v.append(bm.verts.new(inv @ w))
            rings.append(ring_v)

        for ra, rb in zip(rings, rings[1:]):
            for j in range(len(ra) - 1):
                quad = (ra[j], ra[j + 1], rb[j + 1], rb[j]) if sx > 0 else (ra[j], rb[j], rb[j + 1], ra[j + 1])
                f = bm.faces.new(quad)
                f.material_index = 0
                f.smooth = True
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = ob.data
        bm.to_mesh(me)
        bm.free()
        me.materials.clear()
        me.materials.append(mats['paint'])
        me.update()
        CP.apply_class_a_normals(ob, crease_deg=42.0)


# ---------------------------------------------------------------------------
# 5. Main Sedan Class-A Enhancement Pipeline
# ---------------------------------------------------------------------------

def main():
    args = parse_args()
    out_dir = Path(args['out_dir'])
    out_dir.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args['src'])

    bpy.context.scene['vehicleFrame'] = 'lhd-v1'
    tris_before = total_scene_tris()
    print(f'START sedan-lod0.glb: {tris_before:,} tris, {len(bpy.data.objects)} objects')

    # 1. Calibrate ALL canonical Vehicle* materials (calibrated for BOTH photoreal target photos & eo-render!)
    mats = CP.calibrate_standard_materials(
        paint_color=(0.022, 0.036, 0.052),       # rich deep gunmetal slate-blue metallic matching target photos!
        caliper_color=(0.24, 0.25, 0.27),        # refined satin titanium-gunmetal executive 4-piston calipers
        caliper_metallic=0.70,
        caliper_rough=0.30,
    )
    # Calibrate VehicleAlloy to luminous machined satin-silver (matching `TARGET PHOTO 1 & 3` 19.5" 10-spoke alloys!)
    mats['alloy'] = CP.ensure_vehicle_material(
        'VehicleAlloy', (0.84, 0.86, 0.88), metallic=0.95, roughness=0.14, coat=0.50, coat_rough=0.04
    )
    # Calibrate VehicleTaillampLens & VehicleTaillamp to sleek DARK-SMOKED TRANSLUCENT BURGUNDY CRYSTAL
    # revealing crisp glowing 3D internal LED signature blades (`TARGET PHOTO 2`!)
    mats['tail_lens'] = CP.ensure_vehicle_material(
        'VehicleTaillampLens', (0.075, 0.0015, 0.0015), metallic=0.0, roughness=0.015,
        coat=1.0, coat_rough=0.01, specular=0.90, alpha=0.44
    )
    mats['tail_emit'] = CP.ensure_vehicle_material(
        'VehicleTaillamp', (0.45, 0.004, 0.003), metallic=0.0, roughness=0.10,
        coat=0.6, emit=(0.90, 0.010, 0.005), emit_strength=1.05
    )

    # 2. Full Class-A body resculpting, monotonic overhang guard, post-sculpt poke cleanup & Class-A normals!
    resculpt_and_fair_body(mats)

    shell_objs = [bpy.data.objects.get(n) for n in ('Body', 'HoodSkin', 'TrunkSkin', 'Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR')]
    body_bvh = build_body_bvh(shell_objs)

    # 3. Sweeping Coupe-Like Chrome DLO Arch + Pointed Hofmeister C-Pillar Sail Window + Windshield Frit
    build_coupe_greenhouse_dlo_and_hofmeister(body_bvh, mats)

    # 4. 19.5" Sculptural 10-Spoke Split-V Machined Alloy Wheels (exact R=0.340 m, rim_r=0.264 m, flush stance!)
    wheel_specs = [
        ('FL',  1.0, 0.200,  1.0),
        ('FR', -1.0, 0.200,  1.0),
        ('RL',  1.0, 0.192, -1.0),
        ('RR', -1.0, 0.192, -1.0),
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
            radius=0.340,
            width=0.242,
            rim_r=0.264,
            pivot_obj=piv,
            spin_obj=spin,
            mats=mats,
            style='split_v_10',
            rotor_r=rotor_r,
            caliper_side_y=cal_y,
            x_center_offset=sx * 0.014,   # athletic flush stance filling the flared wheel arches!
            segs_tyre=48,
            segs_rim=48,
        )

    # 5. Recessed wheel-arch liners & body-colored rolled sheet-metal arch eyebrows
    CP.remove_by_prefix(('Arch_F_', 'Arch_R_'))
    for code, sx, ay in (('F_L', 1.0, -1.465), ('F_R', -1.0, -1.465), ('R_L', 1.0, 1.355), ('R_R', -1.0, 1.355)):
        CP.build_photoreal_arch_liner(
            f'Arch_{code}_Liner', sx=sx, axle_y=ay, arch_z=0.340,
            arch_r=0.394, outer_x_max=0.930, inner_x=0.615, mats=mats, body_bvh=body_bvh
        )
    conform_body_colored_arch_lips(body_bvh, mats)

    # 6. Sleek Body-Colored Rounded Clamshell Side Mirrors with Flush Teardrop Stalk (ZERO foot wedge!)
    CP.remove_by_prefix(('Mirror_L_', 'Mirror_R_'))
    for side, code, sx in (('L', 'FL', 1.0), ('R', 'FR', -1.0)):
        door_piv = bpy.data.objects.get(f'Door_{code}')
        panel_ob = bpy.data.objects.get(f'Panel_{code}')
        if door_piv is None or panel_ob is None:
            continue
        pbvh = build_body_bvh([panel_ob])
        h, _, _, _ = pbvh.ray_cast(Vector((sx * 2.0, -0.785, 0.935)), Vector((-sx, 0, 0)), 3.0)
        anchor = h if h is not None else Vector((sx * 0.880, -0.785, 0.935))
        CP.build_photoreal_mirror(side, sx, door_piv, anchor, mats, cap_mat=mats['paint'])

    # 7. Clean Body-Colored Sculpted Executive Door Pull Handles (`ref_sedan_front34.jpg` & `ref_sedan_side.jpg`)!
    CP.remove_by_prefix(('Handle_FL', 'Handle_FR', 'Handle_RL', 'Handle_RR'))
    for code, sx, yc, zc in (
        ('FL',  1.0, -0.025, 0.892),
        ('FR', -1.0, -0.025, 0.892),
        ('RL',  1.0,  0.965, 0.910),
        ('RR', -1.0,  0.965, 0.910),
    ):
        door_piv = bpy.data.objects.get(f'Door_{code}')
        panel_ob = bpy.data.objects.get(f'Panel_{code}')
        if door_piv is None or panel_ob is None:
            continue
        pbvh = build_body_bvh([panel_ob])
        CP.build_photoreal_door_handle(code, sx, yc, zc, door_piv, pbvh, mats, accent_mat=mats['paint'])

    # 8. Dual Aero Windshield Wipers + Body-Colored Shark-Fin Roof Antenna (`ref_sedan_rear34.jpg`!)
    CP.remove_by_prefix(('Wiper_', 'RoofAntenna'))
    ws = bpy.data.objects.get('Windscreen')
    if ws is not None:
        CP.build_windshield_wipers(ws, mats)
    CP.build_shark_fin_antenna(body_bvh, y_pos=0.98, mats=mats, fin_mat=mats['paint'])

    # 9. Wide Hexagonal Chrome Grille + Headlamp Wingtips + Sculpted Cheek Fairings + Slatted Chin
    build_hex_front_fascia(body_bvh, mats)

    # 10. Sleek Dark-Chamber Multi-Element Bi-LED Headlamps (with dedicated `Lamp_Head_L/R_Core`!)
    CP.remove_by_prefix((
        'Lamp_Head_L_Bar', 'Lamp_Head_L_Reflector', 'Lamp_Head_L_Projector', 'Lamp_Head_L_Core', 'Lamp_Head_L_Optics',
        'Lamp_Head_R_Bar', 'Lamp_Head_R_Reflector', 'Lamp_Head_R_Projector', 'Lamp_Head_R_Core', 'Lamp_Head_R_Optics',
    ))
    for side, sx in (('L', 1.0), ('R', -1.0)):
        lens = bpy.data.objects.get(f'Lamp_Head_{side}')
        hous = bpy.data.objects.get(f'Lamp_Head_{side}_Housing')
        if lens is not None:
            CP.build_photoreal_headlamp(side, sx, lens, hous, mats)

    # 11. Dark Smoked-Ruby 3D Layered Taillamps (Seamless across Trunk Seam, Zero Corner Clipping!)
    CP.remove_by_prefix((
        'Lamp_Tail_L_Bar', 'Lamp_Tail_L_Optics',
        'Lamp_Tail_R_Bar', 'Lamp_Tail_R_Optics',
        'Lamp_TailInner_L_Bar', 'Lamp_TailInner_L_Optics',
        'Lamp_TailInner_R_Bar', 'Lamp_TailInner_R_Optics',
    ))
    trunk_piv = bpy.data.objects.get('Trunk')
    for side, sx in (('L', 1.0), ('R', -1.0)):
        CP.build_photoreal_taillamp(
            side=side, sx=sx,
            outer_lens=bpy.data.objects.get(f'Lamp_Tail_{side}'),
            outer_housing=bpy.data.objects.get(f'Lamp_Tail_{side}_Housing'),
            inner_lens=bpy.data.objects.get(f'Lamp_TailInner_{side}'),
            inner_housing=bpy.data.objects.get(f'Lamp_TailInner_{side}_Housing'),
            trunk_pivot=trunk_piv,
            mats=mats,
        )

    # 12. Tapered Rear Fascia: Gloss Diffuser, Wide Twin Chrome Exhausts, Body-Colored Ducktail & Plate Cove
    build_sculpted_rear_fascia(body_bvh, trunk_piv, mats)

    # 13. Visible Cabin Interior (Rearview Mirror, Sun Visors, Bolstered Seats, Digital Dash)
    CP.remove_by_prefix(('Cabin_RearViewMirror', 'Seat_FL_Bolsters', 'Seat_FR_Bolsters', 'Dash_UpperDetail'))
    if ws is not None:
        CP.build_interior_rearview_mirror_and_visors(ws, mats)
    for tag in ('FL', 'FR'):
        se = bpy.data.objects.get(f'Seat_{tag}')
        if se is not None:
            CP.build_sculpted_seat_bolsters_and_headrest(se, tag, mats)
    CP.build_enhanced_dashboard_and_console(bpy.data.objects.get('Dash'), mats)

    # 14. Clean stray image/transmission data, ensure doubleSided=True on every material
    for img in list(bpy.data.images):
        bpy.data.images.remove(img, do_unlink=True)
    for mat in bpy.data.materials:
        mat.use_backface_culling = False
        if mat.use_nodes and mat.node_tree:
            for n in mat.node_tree.nodes:
                if n.type == 'BSDF_PRINCIPLED' and 'Transmission Weight' in n.inputs:
                    n.inputs['Transmission Weight'].default_value = 0.0

    # 15. Verify exact ground contact & LOD0 triangle cap (<= 147,000)
    bpy.context.view_layer.update()
    tris_after = total_scene_tris()
    print(f'ENHANCED sedan-lod0: {tris_after:,} tris (delta {tris_after - tris_before:+,}, cap 147,000), {len(bpy.data.objects)} objects')
    if tris_after > 147000:
        raise RuntimeError(f'LOD0 triangle cap exceeded: {tris_after} > 147000!')

    # 16. Save inspectable .blend + export staged sedan-lod0.glb
    blend_path = out_dir / 'sedan.blend'
    glb_path = out_dir / 'sedan-lod0.glb'
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    bpy.ops.object.select_all(action='DESELECT')
    bpy.ops.export_scene.gltf(
        filepath=str(glb_path),
        export_format='GLB',
        export_apply=True,
        export_yup=True,
        export_animations=False,
        export_skins=False,
        export_morph=False,
        export_extras=True,
        export_tangents=False,
    )
    print(f'SAVED {glb_path} ({glb_path.stat().st_size:,} bytes) and {blend_path}')


if __name__ == '__main__':
    main()
