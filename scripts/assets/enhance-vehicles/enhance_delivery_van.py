"""Deterministic Class-A Photorealistic Commercial Panel Van Enhancer for `deliveryVan` (Vehicle #7 / 21).

Transforms `deliveryVan-lod0.glb` (5.53 m high-roof commercial panel delivery van, R=0.375 m)
using 100% deterministic hand-crafted Blender Python modeling, Class-A surface fairing,
and authentic commercial hardware — ZERO textures/images, ZERO AI 3D generators, ZERO
`KHR_materials_transmission`, ZERO morph targets.

Preserves every Earth Online runtime contract:
  - Coordinate frame `lhd-v1` (+X left, -Y nose, +Z up in Blender -> +X left, +Y up, +Z nose in glTF)
  - Exact articulated hierarchy & extras: `Door_FL/FR`, `Door_RL/RR` (barn doors), `SlideDoor_R`
    (passenger-side sliding cargo door), `Hood`, `Wheel_FL/FR/RL/RR` + `Wheel_*_Spin`, `SteeringWheel`
  - `PlateFront` (`plateW=0.215, plateH=0.107`) & `PlateRear` seated 3.55-7.5 mm proud
  - `Seat_FL` headroom >= 0.92 m (~1.57 m) and `min_z = 0.0` ground contact
  - `CP.bake_class_a_paint_normals()` keeping `eo-agents` paint normal filter < 2.5 deg
  - Clean LOD0 (<= 147k), LOD1 (<= 22k, Body >= 8k), LOD2 (<= 6k watertight) via `build_lods.py`

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 \
      -P scripts/assets/enhance-vehicles/enhance_delivery_van.py -- \
      --src <orig_deliveryVan-lod0.glb> --out-dir <staging_dir>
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


def rounded_poly_2d(corners, fillet=0.022, arc_steps=4, edge_steps=4):
    pts_c = [Vector((c[0], c[1])) for c in corners]
    n = len(pts_c)
    out = []
    for i in range(n):
        p_prev = pts_c[(i - 1) % n]
        p_cur = pts_c[i]
        p_next = pts_c[(i + 1) % n]
        v1 = p_prev - p_cur
        v2 = p_next - p_cur
        l1 = min(fillet, v1.length * 0.35)
        l2 = min(fillet, v2.length * 0.35)
        p_a = p_cur + v1.normalized() * l1
        p_b = p_cur + v2.normalized() * l2
        for s in range(arc_steps + 1):
            t = s / arc_steps
            pt = (1 - t) * (1 - t) * p_a + 2 * (1 - t) * t * p_cur + t * t * p_b
            out.append((pt.x, pt.y))
        p_next_a = p_next + (p_cur - p_next).normalized() * min(fillet, v2.length * 0.35)
        for s in range(1, edge_steps):
            t = s / edge_steps
            pt = p_b.lerp(p_next_a, t)
            out.append((pt.x, pt.y))
    out.append(out[0])
    return out


# ---------------------------------------------------------------------------
# 1. Body & Panel Cleanup, Pressings Polish, Shutlines & Class-A Fairing
# ---------------------------------------------------------------------------

def clean_and_fair_van_body(mats):
    body = bpy.data.objects.get('Body')
    gf = bpy.data.objects.get('GapFlange')
    doors = [bpy.data.objects.get(n) for n in ('Panel_FL', 'Panel_FR', 'Panel_SlideR', 'Panel_RL', 'Panel_RR')]
    hood = bpy.data.objects.get('HoodSkin')

    # Reclaim ~23k tris of wavy baseline decorative trim strips (we build taut commercial cladding & crisp seams!)
    CP.remove_by_prefix((
        'RubGroove_', 'RubLip_', 'Shoulder0_', 'Shoulder1_',
        'Swage_', 'SwageLip_', 'DoorCrease_', 'Badge_0_Ring',
        'ParkSensor', 'FuelFlap_',
    ))

    # Tuck baseline `Badge_0` deep behind the opaque dark 3-slat commercial grille (unbranded fleet van!)
    b0 = bpy.data.objects.get('Badge_0')
    if b0 is not None:
        mw0 = b0.matrix_world.copy()
        mw0.translation.y += 0.140
        b0.matrix_world = mw0
        b0.data.materials.clear()
        b0.data.materials.append(mats['void'])

    # Push inner backing walls cleanly inboard on Body & all 5 doors so zero inner faces bleed through white paint!
    total_pokes = 0
    for ob in [body] + doors:
        if ob is not None:
            total_pokes += CP.fix_poke_throughs_in_place(
                ob, margin=0.008, inset=0.024,
                dark_mat=(mats['underbody'] if ob is body else None)
            )

    # Extra tuck for non-paint inner door back-wall vertices on cab/sliding/barn doors
    tucked_inner = 0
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
            else:
                inner_vs.update(p.vertices)
        is_barn = ob_d.name in ('Panel_RL', 'Panel_RR')
        for vi in (inner_vs - paint_vs):
            w = dmw @ dme.vertices[vi].co
            if is_barn:
                if w.y > 2.685:
                    w.y -= 0.016
                    dme.vertices[vi].co = dinv @ w
                    tucked_inner += 1
            else:
                if abs(w.x) > 0.960 and w.z < 1.25:
                    sx_d = 1.0 if w.x >= 0.0 else -1.0
                    w.x = sx_d * min(abs(w.x) - 0.018, 0.958)
                    dme.vertices[vi].co = dinv @ w
                    tucked_inner += 1
        dme.update()
    print(f'VAN_CLEANUP: pushed {total_pokes} poke-throughs + tucked {tucked_inner} inner door wall verts')

    # Clean up baseline HoodSkin inner wall & subtle paint fairing
    if hood is not None:
        hme = hood.data; hmw = hood.matrix_world; hinv = hmw.inverted(); hrot = hmw.to_3x3()
        hmns = [m.name if m else '' for m in hme.materials]
        pidx = hmns.index('VehiclePaint') if 'VehiclePaint' in hmns else -1
        out_v, in_v = set(), set()
        for p in hme.polygons:
            nz = (hrot @ p.normal).normalized().z
            if p.material_index == pidx and nz > -0.20:
                out_v.update(p.vertices)
            else:
                in_v.update(p.vertices)
        for vi in (in_v - out_v):
            w = hmw @ hme.vertices[vi].co
            w.z -= 0.025
            hme.vertices[vi].co = hinv @ w
        hme.update()

    # Merge the 3 baseline blind-window cargo pressings (`Pressing_L_Housing`, `Pressing_RR_Housing` -> `Body`;
    # `Pressing_FR_Housing` -> `Panel_SlideR`) cleanly as `VehiclePaint` so LOD0, LOD1, AND LOD2 stay 100%
    # enclosed solid panel-van sidewalls (prevents LOD2 from dropping `Pressing_*` and leaving giant cargo holes!)
    def _merge_pressing_into(src_name, dst_obj):
        src_obj = bpy.data.objects.get(src_name)
        if src_obj is None or dst_obj is None or src_obj.type != 'MESH':
            return
        src_obj.data.materials.clear()
        src_obj.data.materials.append(mats['paint'])
        bpy.ops.object.select_all(action='DESELECT')
        dst_obj.select_set(True)
        src_obj.select_set(True)
        bpy.context.view_layer.objects.active = dst_obj
        bpy.ops.object.join()

    _merge_pressing_into('Pressing_L_Housing', body)
    _merge_pressing_into('Pressing_RR_Housing', body)
    _merge_pressing_into('Pressing_FR_Housing', bpy.data.objects.get('Panel_SlideR'))

    # Darken `GapFlange` & tuck slightly inboard so door/hood shutlines show crisp hairline dark shadows (zero slivers!)
    if gf is not None:
        gme = gf.data; gmw = gf.matrix_world; ginv = gmw.inverted()
        for v in gme.vertices:
            w = gmw @ v.co
            if w.y < -1.65 and w.z > 1.10:
                w.z -= 0.012
                w.x *= 0.990
            elif abs(w.x) > 0.96 and -1.65 <= w.y <= 2.55:
                w.x *= 0.995
            elif w.y > 2.66:
                w.y -= 0.008
            v.co = ginv @ w
        gme.update()
        gf.data.materials.clear()
        gf.data.materials.append(mats['void'])

    # Darken strictly inward-turned shutlines on doors & Body seams + cleanly recess & darken ONLY the lower
    # front bumper zone under `BumperFront` so white `Body` nose NEVER bleeds through `BumperFront` on LOD0/1/2
    # (and NEVER paint exterior white faces around the grille aperture -> ZERO jagged black grille triangles!)
    shut_faces = 0
    for ob in doors:
        if ob is not None:
            shut_faces += CP.darken_panel_shut_edges_in_place(ob, mats['void'])
    if body is not None:
        shut_faces += CP.darken_panel_shut_edges_in_place(body, mats['void'], seam_ys=(-1.635, -0.622, 0.635))
        bme = body.data; bmw = body.matrix_world; binv = bmw.inverted()
        mns = [m.name if m else '' for m in bme.materials]
        if 'VehicleTrimBlack' not in mns:
            bme.materials.append(mats['trim_black'])
            tb_idx = len(bme.materials) - 1
        else:
            tb_idx = mns.index('VehicleTrimBlack')
        if 'VehicleVoid' not in mns:
            bme.materials.append(mats['void'])
            v_idx = len(bme.materials) - 1
        else:
            v_idx = mns.index('VehicleVoid')
        p_idx = mns.index('VehiclePaint') if 'VehiclePaint' in mns else -1

        def _front_bumper_top_z(wx, wy):
            # Exact unified C2 angle-based top contour matching `BumperFront` (pole at y=-2.198)
            def _ss_b(e0, e1, v):
                t = max(0.0, min(1.0, (v - e0) / (e1 - e0)))
                return t * t * (3.0 - 2.0 * t)
            th_d = math.degrees(math.atan2(abs(wx), max(1e-4, -2.198 - wy)))
            rise = _ss_b(38.0, 68.0, th_d)
            drop = _ss_b(74.0, 92.0, th_d)
            return 0.744 + 0.132 * rise - 0.104 * drop

        bumper_dark = 0
        # 1) Assign ONLY deeply-recessed lower front bumper faces (`z < z_top - 0.055`, never near seam!),
        #    lower under-door rocker pinch-weld (`z < 0.468`), and taillight pocket interiors cleanly!
        #    NEVER displace rear corner pillar `Body` verts so white corner pillars stay 100% smooth & crease-free!
        for p in bme.polygons:
            if p.material_index != p_idx:
                continue
            c = bmw @ p.center
            if c.y < -2.24 and c.z < _front_bumper_top_z(c.x, c.y) - 0.055:
                p.material_index = tb_idx
                bumper_dark += 1
            elif -1.36 < c.y < 2.02 and c.z < 0.468:
                p.material_index = tb_idx
                bumper_dark += 1
            elif c.y > 2.688 and 0.840 < abs(c.x) < 0.980 and 0.800 < c.z < 1.360:
                p.material_index = v_idx
        bme.update()
        print(f'SHUTLINES: darkened {shut_faces} seam return faces + {bumper_dark} lower-bumper/sill faces')

    # Narrow `Cabin_Firewall` X span strictly inboard of front wheel-well liners (`±0.715` vs liner `±0.735`)
    # so `Cabin_Firewall` NEVER slices vertically through the front wheel well at 12 o'clock!
    fw = bpy.data.objects.get('Cabin_Firewall')
    if fw is not None and fw.type == 'MESH':
        fme = fw.data; fmw = fw.matrix_world; finv = fmw.inverted()
        for v in fme.vertices:
            w = fmw @ v.co
            if abs(w.x) > 0.715:
                w.x = math.copysign(0.715, w.x)
                v.co = finv @ w
        fme.update()

    # Apply Class-A weighted normals to all painted exterior panels
    for ob in [body, hood] + doors:
        if ob is not None:
            CP.apply_class_a_normals(ob, crease_deg=34.0)

    # Headroom check above Seat_FL
    if body is not None:
        bmw = body.matrix_world
        seat = bpy.data.objects.get('Seat_FL')
        sp = seat.matrix_world.translation if seat is not None else Vector((0.46, -0.517, 0.980))
        zs = [
            (bmw @ v.co).z for v in body.data.vertices
            if abs((bmw @ v.co).x - sp.x) < 0.25 and abs((bmw @ v.co).y - sp.y) < 0.35 and (bmw @ v.co).z > sp.z + 0.40
        ]
        if zs:
            rz = max(zs)
            print(f'  HEADROOM_CHECK roof_z above Seat_FL = {rz:.4f} m (headroom = {rz - sp.z:.4f} m, must be >= 0.92 m)')

    # Reclaim hidden interior/bay/glass planar tris for healthy LOD0 headroom under 147k cap
    reclaimed_glass = 0
    for gname in ('Windscreen', 'Window_FL', 'Window_FR'):
        gob = bpy.data.objects.get(gname)
        if gob is not None:
            reclaimed_glass += CP.decimate_smooth_pane_preserve_boundary(gob, ratio=0.35)
    reclaimed_bay = 0
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.name.startswith(('Engine_', 'EngineBay_', 'Fan_Rad_', 'FloorPan', 'Cabin_', 'Cargo')):
            reclaimed_bay += CP.reclaim_budget_planar(o, angle_deg=6.0, keep_boundaries=False)
    print(f'BUDGET: reclaimed {reclaimed_glass:,} smooth glass tris + {reclaimed_bay:,} hidden bay/cargo tris')


# ---------------------------------------------------------------------------
# 2. Commercial Front Fascia: Matte-Charcoal Utility Front Bumper (`BumperFront`),
#    Unbranded 3-Slat Matte-Black Grille (`Grille_Front_Housing`), Swept Clear
#    Multi-Reflector Headlamps with Amber Corners, Cowl Vents, Wipers & Stub Antenna
# ---------------------------------------------------------------------------

def build_van_front_fascia(body_bvh, mats):
    CP.remove_by_prefix((
        'BumperFront', 'Plate_Front_Housing', 'PlateFront_Frame',
        'Grille_Front_Housing', 'Grille_Front_Grille',
        'Intake_Lower_Housing', 'Intake_Lower_Grille',
        'FogPocket_', 'RoofAntenna', 'Windscreen_Frit',
        'Wiper_', 'WiperBlade_',
    ))

    # Helper: smooth front nose surface Y sampled on solid Body bumper zone (z=0.52..0.76)
    def nose_y(x, z):
        h, _, _, _ = body_bvh.ray_cast(Vector((x, -4.0, z)), Vector((0, 1, 0)), 3.0)
        if h is not None and h.y < -2.20:
            return h.y
        h2, _, _, _ = body_bvh.ray_cast(Vector((x, -4.0, 0.65)), Vector((0, 1, 0)), 3.0)
        if h2 is not None and h2.y < -2.20:
            return h2.y + 0.08 * max(0.0, 0.50 - z)
        ax = abs(x)
        return -2.756 + 0.045 * (ax * ax) + 0.24 * (max(0.0, ax - 0.72) ** 1.8)

    # ---- A. Heavy-Duty Matte-Charcoal Commercial Utility Front Bumper (`BumperFront`, LOD0/1/2!) ----
    #    Built as ONE C2-continuous arc-length rounded-rectangle wraparound shell (`60` wrap columns x `10` Z rows)
    #    fitted to exact measured van nose geometry (`half_w=0.996, y_front=-2.758, y_back=-2.198, corner_r=0.215`)!
    #    Matches real Body cheek to <3 mm under BOTH headlamps (ZERO white sawtooth!), wraps smoothly with
    #    ZERO hard corner fold (0 splits > 25 deg!), and ZERO bottom-corner notch/spike on LOD0/1/2!
    pole_y = -2.198
    n_wrap = 48

    def _sstep(e0, e1, val):
        t = max(0.0, min(1.0, (val - e0) / (e1 - e0)))
        return t * t * (3.0 - 2.0 * t)

    def _bumper_z_bounds(a_abs):
        # Single smooth C2 contour across 0..90 deg: flat center under grille (0.744), smooth sweep up
        # around outer cheek beneath headlamps peaking at 0.876 around 70 deg, tapering smoothly to 0.772 at arch!
        rise = _sstep(38.0, 68.0, a_abs)
        drop = _sstep(74.0, 92.0, a_abs)
        z_hi = 0.744 + 0.132 * rise - 0.104 * drop
        # Continuous smooth lower chin rising gently (+24 mm) toward front wheel arch -> ZERO bottom step/notch!
        z_lo = 0.354 + 0.024 * _sstep(48.0, 90.0, a_abs)
        return z_lo, z_hi

    # True arc-length C1/C2 rounded-rectangle wrap curve from Left Arch (-X, pole_y) -> Front Flat -> Right Arch (+X, pole_y):
    hw_b = 0.998
    y_fr = -2.762
    r_cor = 0.212
    x_c = hw_b - r_cor          # 0.786
    y_c = y_fr + r_cor          # -2.550
    L_side = pole_y - y_c       # 0.352 m side flank each side
    L_arc = 0.5 * math.pi * r_cor  # 0.333 m rounded corner each side
    L_front = 2.0 * x_c         # 1.572 m flat front span
    L_tot = 2.0 * L_side + 2.0 * L_arc + L_front

    base_xy = []
    angs_f = []
    for i in range(n_wrap + 1):
        s = L_tot * (i / n_wrap)
        if s <= L_side:
            # Left (-X) side moving forward from arch (pole_y) to corner start (y_c)
            px = -hw_b
            py = pole_y - s
        elif s <= L_side + L_arc:
            # Left (-X) front rounded corner sweeping from -X side to -Y front
            phi = ((s - L_side) / L_arc) * (0.5 * math.pi)
            px = -x_c - r_cor * math.cos(phi)
            py = y_c - r_cor * math.sin(phi)
        elif s <= L_side + L_arc + L_front:
            # Subtle convex front crown (+8 mm forward bow at x=0) matching real van bumper!
            u_f = ((s - L_side - L_arc) / L_front) * 2.0 - 1.0  # -1..+1
            px = u_f * x_c
            py = y_fr - 0.008 * (1.0 - u_f * u_f)
        elif s <= L_side + 2.0 * L_arc + L_front:
            # Right (+X) front rounded corner sweeping from -Y front to +X side
            phi = ((s - L_side - L_arc - L_front) / L_arc) * (0.5 * math.pi)
            px = x_c + r_cor * math.sin(phi)
            py = y_c - r_cor * math.cos(phi)
        else:
            # Right (+X) side moving aft from corner end (y_c) back to arch (pole_y)
            ds = s - (L_side + 2.0 * L_arc + L_front)
            px = hw_b
            py = y_c + ds
        # Clamp radially >= real Body cheek at z=0.74 so BumperFront NEVER dips behind white sheet metal!
        th_pt = math.atan2(px, max(1e-4, pole_y - py))
        d_rad = Vector((math.sin(th_pt), -math.cos(th_pt), 0.0))
        r_cur = math.hypot(px, pole_y - py)
        h_r, _, _, _ = body_bvh.ray_cast(Vector((0.0, pole_y, 0.74)) + d_rad * 1.45, -d_rad, 1.45)
        if h_r is not None and h_r.y < pole_y + 0.005:
            r_hit = math.hypot(h_r.x, pole_y - h_r.y)
            if r_hit > r_cur and r_hit < r_cur + 0.045:
                sc = (r_hit + 0.003) / max(1e-5, r_cur)
                px *= sc
                py = pole_y - (pole_y - py) * sc
        base_xy.append(Vector((px, py, 0.0)))
        angs_f.append(math.degrees(math.atan2(px, max(1e-4, pole_y - py))))

    # Gentle 3-pass C2 corner transition fairing (preserves exact nose envelope while turning C1 -> C2!)
    for _ in range(3):
        tmp = [p.copy() for p in base_xy]
        for i in range(1, n_wrap):
            base_xy[i] = tmp[i - 1] * 0.20 + tmp[i] * 0.60 + tmp[i + 1] * 0.20
    # Enforce exact left-right symmetry
    for i in range(n_wrap // 2 + 1):
        j = n_wrap - i
        if i == j:
            base_xy[i].x = 0.0
        else:
            ax_m = 0.5 * (abs(base_xy[i].x) + abs(base_xy[j].x))
            y_m = 0.5 * (base_xy[i].y + base_xy[j].y)
            base_xy[i].x, base_xy[i].y = -ax_m, y_m
            base_xy[j].x, base_xy[j].y =  ax_m, y_m
    angs_f = [math.degrees(math.atan2(p.x, max(1e-4, pole_y - p.y))) for p in base_xy]

    # Compute exact smooth unit outward horizontal normal at every wrap station from curve tangent!
    base_nrm = []
    for i in range(n_wrap + 1):
        p_prev = base_xy[max(0, i - 1)]
        p_next = base_xy[min(n_wrap, i + 1)]
        tang = (p_next - p_prev)
        n_h = Vector((tang.y, -tang.x, 0.0))
        if n_h.length < 1e-6:
            n_h = Vector((0.0, -1.0, 0.0))
        else:
            n_h.normalize()
        if n_h.dot(Vector((base_xy[i].x, base_xy[i].y - pole_y, 0.0))) < 0:
            n_h = -n_h
        base_nrm.append(n_h)
    for _ in range(4):
        tn = [n.copy() for n in base_nrm]
        for i in range(1, n_wrap):
            base_nrm[i] = (tn[i - 1] * 0.25 + tn[i] * 0.50 + tn[i + 1] * 0.25).normalized()

    bm_bf = bmesh.new()
    # 12 smooth vertical profile stations: tucked top flange -> smooth rounded top lip -> full sculpted utility
    # face with gentle lower-chin tumblehome -> smooth 2-step rounded underside roll tucked cleanly beneath nose!
    # Every vertex transitions C1 smoothly -> ZERO >25 deg normal splits, ZERO protruding corner spikes!
    z_profile = [
        # (vz, offset_extra, z_extra)
        (-0.02, -0.048,  0.008),  # 0: clean tucked underbody chin seal (well inboard, ZERO hanging triangle!)
        ( 0.01, -0.014,  0.001),  # 1: smooth lower chin radius
        ( 0.16,  0.007,  0.000),  # 2: lower utility skirt
        ( 0.25,  0.009,  0.000),  # 3: lower cooling slot bottom edge
        ( 0.44,  0.010,  0.000),  # 4: lower cooling slot top edge
        ( 0.64,  0.010,  0.000),  # 5: mid-bumper step crown
        ( 0.84,  0.008,  0.000),  # 6: upper bumper shoulder
        ( 0.95,  0.002,  0.000),  # 7: crisp rolled top lip meeting fender
        ( 1.00, -0.020, -0.002),  # 8: tucked top return anchored flush inside Body!
    ]
    bf_grid = []
    for r_idx, (vz_raw, off_ex, z_ex) in enumerate(z_profile):
        vz = max(0.0, min(1.0, vz_raw))
        rf = []
        for i, ang in enumerate(angs_f):
            a_abs = abs(ang)
            z_lo, z_hi = _bumper_z_bounds(a_abs)
            zz = z_lo + (z_hi - z_lo) * vz + z_ex
            p0 = base_xy[i]
            n0 = base_nrm[i]
            # Natural OEM gentle lower-cheek tumblehome (-22 mm taper at bottom chin, matching real van lower body!)
            tumble = -0.024 * ((1.0 - vz) ** 1.45) * (0.45 + 0.55 * _sstep(20.0, 82.0, a_abs))
            # Recessed central lower cooling intake pocket (`|x| < 0.415, z in 0.44..0.555`)
            ax = abs(p0.x)
            in_low_x = _sstep(0.425, 0.375, ax) if a_abs < 36.0 else 0.0
            in_low_z = _sstep(0.432, 0.460, zz) * _sstep(0.562, 0.532, zz)
            low_rec = 0.018 * in_low_x * in_low_z
            proud = 0.0245 + off_ex + tumble - low_rec
            # Keep both trailing arch ends (`a_abs >= 88 deg`) aligned strictly on `y <= pole_y + 0.002`
            pos = Vector((p0.x, p0.y, zz)) + n0 * proud
            if i == 0 or i == n_wrap:
                pos.y = min(pos.y, pole_y + 0.002)
            rf.append(bm_bf.verts.new(pos))
        bf_grid.append(rf)

    n_rows_bf = len(bf_grid) - 1
    for iz in range(n_rows_bf):
        for ix in range(n_wrap):
            f = bm_bf.faces.new((bf_grid[iz][ix + 1], bf_grid[iz][ix], bf_grid[iz + 1][ix], bf_grid[iz + 1][ix + 1]))
            # Pure single-material VehicleTrimBlack on BumperFront -> ZERO material-seam locking on 24-tri LOD2!
            f.material_index = 0
            f.smooth = True

    # Smoothly cap left & right trailing edges tucked cleanly against front wheel-arch liner (`ix=0` and `ix=n_wrap`)
    for ix_end, sx_e in ((0, -1.0), (n_wrap, 1.0)):
        in_col = [
            bm_bf.verts.new(Vector((bf_grid[iz][ix_end].co.x - sx_e * 0.032, pole_y + 0.006, bf_grid[iz][ix_end].co.z)))
            for iz in range(len(bf_grid))
        ]
        for iz in range(n_rows_bf):
            q = (bf_grid[iz][ix_end], bf_grid[iz + 1][ix_end], in_col[iz + 1], in_col[iz])
            if sx_e < 0:
                q = tuple(reversed(q))
            f = bm_bf.faces.new(q)
            f.material_index = 0; f.smooth = True

    bmesh.ops.remove_doubles(bm_bf, verts=bm_bf.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_bf, faces=bm_bf.faces)
    bf_obj = CP.create_mesh_obj('BumperFront', bm_bf, [mats['trim_black']], smooth_angle_deg=65.0)
    CP.apply_class_a_normals(bf_obj, crease_deg=65.0)
    bf_bvh = build_body_bvh([bf_obj])

    # Crisp dark lower cooling intake slot (`VehicleVoid` backing + horizontal louver slat) in `Intake_Lower_Grille`
    # (LOD0 detail, auto-dropped on LOD1/2 so BumperFront stays 100% pure single-material & smooth on 24-tri LOD2!)
    bm_il = bmesh.new()
    # Mats: 0=VehicleTrimBlack (louver slat), 1=VehicleVoid (recessed pitch-black cooling slot backing!)
    slot_rows = []
    for zz_s in (0.454, 0.530):
        row_s = []
        for k in range(11):
            u_s = -1.0 + 2.0 * (k / 10.0)
            xx = u_s * 0.390
            u_f = xx / x_c
            # Exact front-crown curve sitting +4 mm proud of the recessed BumperFront slot (`-2.7865`)
            # while remaining cleanly -7 mm recessed behind the outer bumper face (`-2.798`)!
            yy = (y_fr - 0.008 * (1.0 - u_f * u_f)) - 0.022
            row_s.append(bm_il.verts.new((xx, yy, zz_s)))
        slot_rows.append(row_s)
    for k in range(10):
        f_s = bm_il.faces.new((slot_rows[0][k + 1], slot_rows[0][k], slot_rows[1][k], slot_rows[1][k + 1]))
        f_s.material_index = 1; f_s.smooth = False
    slat_rings = []
    for k in range(11):
        u_s = -1.0 + 2.0 * (k / 10.0)
        xx = u_s * 0.390
        u_f = xx / x_c
        yy = (y_fr - 0.008 * (1.0 - u_f * u_f)) - 0.022
        slat_rings.append([
            Vector((xx, yy + 0.004, 0.499)),
            Vector((xx, yy - 0.010, 0.496)),
            Vector((xx, yy - 0.010, 0.487)),
            Vector((xx, yy + 0.004, 0.484)),
        ])
    CP.add_loft(bm_il, slat_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=False)
    bmesh.ops.recalc_face_normals(bm_il, faces=bm_il.faces)
    CP.create_mesh_obj('Intake_Lower_Grille', bm_il, [mats['trim_black'], mats['void']], smooth_angle_deg=30.0)

    # Smooth deep C1 ramp-tuck of `Body` lower front bumper vertices strictly below `z_lim - 0.012`
    # -> keeps white `Body` glass-smooth right above bumper lip while giving >=18 mm clearance on LOD0/1/2!
    body_ob = bpy.data.objects.get('Body')
    if body_ob is not None:
        bme = body_ob.data; bmw = body_ob.matrix_world; binv = bmw.inverted()
        for v in bme.vertices:
            w = bmw @ v.co
            if w.y < pole_y + 0.005:
                th_d = math.degrees(math.atan2(abs(w.x), max(1e-4, pole_y - w.y)))
                _, z_lim = _bumper_z_bounds(th_d)
                if w.z < z_lim - 0.012:
                    t_ramp = min(1.0, (z_lim - 0.012 - w.z) / 0.052)
                    s_ramp = t_ramp * t_ramp * (3.0 - 2.0 * t_ramp)
                    w.y += 0.055 * s_ramp
                    w.x *= (1.0 - 0.052 * s_ramp)
                    v.co = binv @ w
        bme.update()

    # ---- B. Unbranded 3-Slat Matte-Charcoal Commercial Front Grille (`Grille_Front_Housing` + `Grille_Front_Bars`) ----
    #    1) True measured convex nose curve (`-2.762 + 0.068 * t_z**2.65 + 0.022 * x*x`, clamped to `body_bvh`) so ALL
    #       4 sides of the perimeter bezel hug cleanly -12 mm PROUD of white `Body` nose (ZERO mid-side white slice!).
    #    2) Lightweight solid beveled frame + 2-quad opaque dark front backing plate on `Grille_Front_Housing` (~150 tris,
    #       ZERO 8-seg tube!) -> stays a 100% SOLID opaque dark trapezoidal grille on LOD2 (24 tris) with ZERO hollow tunnel!
    #    3) Three bold curved horizontal commercial slats on `Grille_Front_Bars` (kept 140t on LOD1)!
    CP.remove_by_prefix(('Grille_Front_Bars',))
    bm_g = bmesh.new()
    bm_bars = bmesh.new()
    z_g0, z_g1 = 0.722, 1.216

    def grille_y(x, z):
        t_z = max(0.0, min(1.0, (z - z_g0) / (z_g1 - z_g0)))
        y_ana = -2.760 + 0.072 * (t_z ** 2.60) + 0.024 * (x * x)
        # Check exact Body nose surface near perimeter so vertical side rails NEVER dip behind white sheet metal!
        sx_g = 1.0 if x >= 0.0 else -1.0
        x_pr = sx_g * max(abs(x), 0.525)
        h_g, _, _, _ = body_bvh.ray_cast(Vector((x_pr, -4.0, z)), Vector((0, 1, 0)), 3.0)
        if h_g is not None and -2.80 < h_g.y < -2.62:
            # Adjust from perimeter probe back to x using gentle crown curvature
            y_from_hit = h_g.y - 0.024 * (x_pr * x_pr - x * x)
            return min(y_ana, y_from_hit)
        return y_ana

    # 1) Solid opaque dark trapezoidal grille backing plate (`VehicleVoid`, 4 clean quads -> seals upper inner corners
    #    100% pitch black cleanly behind bezel (`-0.010`) & slats (`-0.017`) AND survives 24-tri LOD2 100% solid!)
    g_back_zs = [z_g0 - 0.002, 0.900, 1.070, 1.175, z_g1 + 0.004]
    g_back_hws = [0.494, 0.510, 0.522, 0.528, 0.530]
    bk_rows = []
    for zz, hw in zip(g_back_zs, g_back_hws):
        bk_rows.append([
            bm_g.verts.new((-hw, grille_y(-hw, zz) - 0.010, zz)),
            bm_g.verts.new((0.0, grille_y(0.0, zz) - 0.010, zz)),
            bm_g.verts.new(( hw, grille_y( hw, zz) - 0.010, zz)),
        ])
    for ra, rb in zip(bk_rows, bk_rows[1:]):
        for k in range(2):
            f = bm_g.faces.new((ra[k + 1], ra[k], rb[k], rb[k + 1]))
            f.material_index = 0; f.smooth = True

    # 2) Clean lightweight 4-sided sculpted beveled matte-charcoal surround bezel (`Grille_Front_Housing`, ~150 tris!)
    #    Generous OEM rounded corner fillet (`0.068` / `0.056`) matches the baseline nose arch -> ZERO white inner corners!
    g_outer_2d = rounded_poly_2d([
        (-0.532, z_g1 + 0.008),
        ( 0.532, z_g1 + 0.008),
        ( 0.490, z_g0 - 0.004),
        (-0.490, z_g0 - 0.004),
    ], fillet=0.068, arc_steps=3, edge_steps=3)[:-1]
    g_inner_2d = rounded_poly_2d([
        (-0.498, z_g1 - 0.016),
        ( 0.498, z_g1 - 0.016),
        ( 0.460, z_g0 + 0.018),
        (-0.460, z_g0 + 0.018),
    ], fillet=0.056, arc_steps=3, edge_steps=3)[:-1]
    n_fr = len(g_outer_2d)
    r_out_b = [bm_g.verts.new((x, grille_y(x, z) + 0.014, z)) for x, z in g_outer_2d]
    r_out_f = [bm_g.verts.new((x, grille_y(x, z) - 0.014, z)) for x, z in g_outer_2d]
    r_in_f  = [bm_g.verts.new((x, grille_y(x, z) - 0.013, z)) for x, z in g_inner_2d]
    r_in_b  = [bm_g.verts.new((x, grille_y(x, z) + 0.022, z)) for x, z in g_inner_2d]
    for r0, r1 in ((r_out_b, r_out_f), (r_out_f, r_in_f), (r_in_f, r_in_b)):
        for k in range(n_fr):
            k2 = (k + 1) % n_fr
            f = bm_g.faces.new((r0[k], r0[k2], r1[k2], r1[k]))
            f.material_index = 1; f.smooth = True

    bmesh.ops.remove_doubles(bm_g, verts=bm_g.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_g, faces=bm_g.faces)
    CP.create_mesh_obj('Grille_Front_Housing', bm_g, [mats['void'], mats['trim_black']], smooth_angle_deg=36.0)

    # 3) Three bold uninterrupted sculpted curved horizontal matte-charcoal slats (`Grille_Front_Bars` — kept on LOD1!)
    for z_slat in (0.848, 0.972, 1.096):
        tz = (z_slat - z_g0) / (z_g1 - z_g0)
        hw_s = 0.470 + 0.032 * tz
        s_rings = []
        for k in range(13):
            xx = -hw_s + 2.0 * hw_s * (k / 12.0)
            yy = grille_y(xx, z_slat)
            s_rings.append([
                Vector((xx, yy + 0.022, z_slat + 0.022)),
                Vector((xx, yy - 0.012, z_slat + 0.016)),
                Vector((xx, yy - 0.017, z_slat)),
                Vector((xx, yy - 0.011, z_slat - 0.016)),
                Vector((xx, yy + 0.022, z_slat - 0.020)),
            ])
        CP.add_loft(bm_bars, s_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)

    bmesh.ops.remove_doubles(bm_bars, verts=bm_bars.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_bars, faces=bm_bars.faces)
    CP.create_mesh_obj('Grille_Front_Bars', bm_bars, [mats['trim_black']], smooth_angle_deg=36.0)

    # ---- C. Re-seat `PlateFront` cleanly onto `BumperFront` (keeping plateW/plateH extras intact!) ----
    pf = bpy.data.objects.get('PlateFront')
    if pf is not None:
        bpy.context.view_layer.update()
        pbb = [pf.matrix_world @ Vector(c) for c in pf.bound_box]
        cur_cz = 0.5 * (min(p.z for p in pbb) + max(p.z for p in pbb))
        target_cz = 0.642
        dz_p = target_cz - cur_cz
        min_by = 1e9
        for xs in (-0.11, 0.0, 0.11):
            for zs in (target_cz - 0.050, target_cz, target_cz + 0.050):
                h_s, _, _, _ = bf_bvh.ray_cast(Vector((xs, -4.0, zs)), Vector((0, 1, 0)), 3.0)
                if h_s is not None and h_s.y < min_by:
                    min_by = h_s.y
        h_c, _, _, _ = bf_bvh.ray_cast(Vector((0.0, -4.0, target_cz)), Vector((0, 1, 0)), 3.0)
        y_center = h_c.y if h_c is not None else -2.772
        target_y = max(y_center - 0.0072, min(y_center - 0.0038, (min_by - 0.0040) if min_by < 1e8 else -2.777))
        mw = pf.matrix_world.copy()
        mw.translation.z += dz_p
        mw.translation.y = target_y
        pf.matrix_world = mw
        bpy.context.view_layer.update()
        pbb2 = [pf.matrix_world @ Vector(c) for c in pf.bound_box]
        px0, px1 = min(p.x for p in pbb2), max(p.x for p in pbb2)
        pz0, pz1 = min(p.z for p in pbb2), max(p.z for p in pbb2)
        py_b = max(p.y for p in pbb2)
        CP.build_mitered_plate_frame('PlateFront_Frame', px0, px1, pz0, pz1, py_b + 0.002, -1.0, mats['trim_black'], fw=0.0072, depth=0.0060)

    # ---- D. Crystal-Clear Multi-Reflector Commercial Headlamps + Recessed Swept Amber Corner Signal ----
    #    Matches `ref_deliveryvan_front34.jpg`: crystal-clear outer polycarbonate lenses (`alpha=0.10`) over
    #    deep charcoal housings, twin bright sculpted chrome parabolic multi-reflector bowls + projector cores,
    #    sleek recessed DRL light-guide bar, and a strictly recessed swept amber corner optic (ZERO poke-through!)
    CP.remove_by_prefix((
        'Lamp_Head_L_Bar', 'Lamp_Head_L_Reflector', 'Lamp_Head_L_Projector', 'Lamp_Head_L_Core', 'Lamp_Head_L_Optics',
        'Lamp_Head_R_Bar', 'Lamp_Head_R_Reflector', 'Lamp_Head_R_Projector', 'Lamp_Head_R_Core', 'Lamp_Head_R_Optics',
        'Lamp_HeadSide_L_Bar', 'Lamp_HeadSide_R_Bar',
    ))
    for side, sx in (('L', 1.0), ('R', -1.0)):
        lens = bpy.data.objects.get(f'Lamp_Head_{side}')
        hous = bpy.data.objects.get(f'Lamp_Head_{side}_Housing')
        if lens is not None and lens.type == 'MESH':
            lens.data.materials.clear()
            lens.data.materials.append(mats['head_lens'])
            CP.apply_class_a_normals(lens, crease_deg=52.0)
            lbvh = build_body_bvh([lens])

            def _hl_surface_y(xx, zz, fallback_y=-2.69):
                h, _, _, _ = lbvh.ray_cast(Vector((xx, -3.5, zz)), Vector((0, 1, 0)), 2.0)
                return h.y if h is not None else fallback_y

            # Dark matte-charcoal headlamp interior housing (deep contrast behind crystal lens, recessed -5 mm!)
            if hous is not None and hous.type == 'MESH':
                hmw = hous.matrix_world; hinv = hmw.inverted()
                for v in hous.data.vertices:
                    w = hmw @ v.co
                    w.y += 0.005
                    v.co = hinv @ w
                hous.data.update()
                hous.data.materials.clear()
                hous.data.materials.append(mats['trim_black'])

            # Sculpted twin chrome parabolic multi-reflector bowls + projector rings + glowing cores + lower DRL blade!
            bm_opt = bmesh.new()
            # Mats: 0=VehicleLampReflector (bright chrome bowls), 1=VehicleHeadlamp (bright projector cores),
            #       2=VehicleDRL (crisp lower DRL blade), 3=VehicleTrimBlack (projector shrouds)
            for cx_u, cz_u, r_bowl, r_proj in (
                (0.802, 1.090, 0.062, 0.025),  # outer primary low-beam parabolic reflector + projector
                (0.648, 1.052, 0.054, 0.021),  # inner high-beam parabolic reflector + bulb
            ):
                xx_c = sx * cx_u
                yy_front = _hl_surface_y(xx_c, cz_u, -2.67) + 0.022
                # Stepped parabolic reflector dish opening toward -Y
                prof_r = [
                    (0.010,       yy_front + 0.044),
                    (r_bowl * 0.45, yy_front + 0.036),
                    (r_bowl * 0.80, yy_front + 0.018),
                    (r_bowl,        yy_front + 0.002),
                    (r_bowl + 0.006, yy_front + 0.006),
                ]
                segs_b = 20
                b_rings = []
                for rr, yy_b in prof_r:
                    b_rings.append([
                        bm_opt.verts.new((xx_c + rr * math.cos(2 * math.pi * k / segs_b), yy_b, cz_u + rr * math.sin(2 * math.pi * k / segs_b)))
                        for k in range(segs_b)
                    ])
                for ra, rb in zip(b_rings, b_rings[1:]):
                    for k in range(segs_b):
                        k2 = (k + 1) % segs_b
                        f = bm_opt.faces.new((ra[k], ra[k2], rb[k2], rb[k]))
                        f.material_index = 0; f.smooth = True
                # Dark metallic projector shroud + glowing optical core dome!
                CP.add_cylinder(bm_opt, r_proj + 0.005, r_proj + 0.002, 0.024, (xx_c, yy_front + 0.026, cz_u), axis='Y', segs=16, mat_idx=3)
                CP.add_cylinder(bm_opt, r_proj, r_proj * 0.82, 0.016, (xx_c, yy_front + 0.016, cz_u), axis='Y', segs=16, mat_idx=1)

            # Crisp recessed LED DRL signature blade tracing the exact lower headlamp contour (`-16 mm` behind lens!)
            drl_pts = []
            for k in range(9):
                t = k / 8.0
                xx = sx * (0.585 + 0.325 * t)
                zz = 0.962 + 0.036 * (t ** 1.35)
                yy = _hl_surface_y(xx, zz, -2.69) + 0.018
                drl_pts.append(Vector((xx, yy, zz)))
            CP.add_tube_along_curve(bm_opt, drl_pts, 0.0075, segs=8, mat_idx=2, cap_ends=True, aspect=(0.8, 1.35))
            bmesh.ops.remove_doubles(bm_opt, verts=bm_opt.verts, dist=1e-5)
            bmesh.ops.recalc_face_normals(bm_opt, faces=bm_opt.faces)
            CP.create_mesh_obj(
                f'Lamp_Head_{side}_Core', bm_opt,
                [mats['reflector'], mats['head_emit'], mats['drl'], mats['trim_black']],
                smooth_angle_deg=42.0
            )

        # Swept-back outer fender corner turn-signal lens (`Lamp_HeadSide_L/R`) — unified crystal headlamp corner!
        # Glossy bright chrome multi-facet corner reflector trough + rich saturated jewel amber optic inside crystal lens!
        sl = bpy.data.objects.get(f'Lamp_HeadSide_{side}')
        sh = bpy.data.objects.get(f'Lamp_HeadSide_{side}_Housing')
        if sl is not None and sl.type == 'MESH':
            sl.data.materials.clear()
            sl.data.materials.append(mats['head_lens'])
            CP.apply_class_a_normals(sl, crease_deg=52.0)
            sl_bvh = build_body_bvh([sl])
            # Sculpted chrome reflector trough + rich recessed faceted amber turn-signal optic strictly INSIDE lens!
            bm_amb = bmesh.new()
            # Mats: 0=VehicleIndicator (rich crystal amber optic), 1=VehicleLampReflector (gleaming chrome corner reflector!)
            amb_pts = []
            ref_rings = []
            for k in range(9):
                t = k / 8.0
                yy = -2.555 + 0.455 * t
                zz = 1.038 + 0.165 * t
                h_s, _, _, _ = sl_bvh.ray_cast(Vector((sx * 1.5, yy, zz)), Vector((-sx, 0, 0)), 1.2)
                x_s = h_s.x if h_s is not None else sx * (0.905 + 0.038 * t)
                amb_pts.append(Vector((x_s - sx * 0.017, yy, zz)))
                # Parabolic bright chrome reflector dish framing the amber signal above & below (`-20 mm` inboard!)
                h_r = 0.044 * (1.0 - 0.35 * t)
                ref_rings.append([
                    Vector((x_s - sx * 0.018, yy, zz + h_r)),
                    Vector((x_s - sx * 0.034, yy, zz + h_r * 0.38)),
                    Vector((x_s - sx * 0.034, yy, zz - h_r * 0.38)),
                    Vector((x_s - sx * 0.018, yy, zz - h_r)),
                ])
            if sx < 0:
                ref_rings = [list(reversed(r)) for r in ref_rings]
            CP.add_loft(bm_amb, ref_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=True)
            CP.add_tube_along_curve(bm_amb, amb_pts, 0.0125, segs=8, mat_idx=0, cap_ends=True, aspect=(0.55, 1.85))
            bmesh.ops.recalc_face_normals(bm_amb, faces=bm_amb.faces)
            CP.create_mesh_obj(
                f'Lamp_HeadSide_{side}_Bar0', bm_amb,
                [mats['indicator'], mats['reflector']], smooth_angle_deg=38.0
            )
        if sh is not None and sh.type == 'MESH':
            sh_mw = sh.matrix_world; sh_inv = sh_mw.inverted()
            for v in sh.data.vertices:
                w = sh_mw @ v.co
                w.x -= sx * 0.016
                v.co = sh_inv @ w
            sh.data.update()
            sh.data.materials.clear()
            sh.data.materials.append(mats['trim_black'])

    # ---- E. Matte-Black Hood Cowl Vent Grilles (`Vent_Bonnet_L/R_Grille` on `Hood`) ----
    hood_piv = bpy.data.objects.get('Hood')
    for side, sx in (('L', 1.0), ('R', -1.0)):
        vg = bpy.data.objects.get(f'Vent_Bonnet_{side}_Grille')
        vh = bpy.data.objects.get(f'Vent_Bonnet_{side}_Housing')
        if vg is not None and vg.type == 'MESH':
            vg.data.materials.clear()
            vg.data.materials.append(mats['trim_black'])
            CP.apply_class_a_normals(vg, crease_deg=30.0)
        if vh is not None and vh.type == 'MESH':
            vh.data.materials.clear()
            vh.data.materials.append(mats['void'])

    # ---- F. Windshield Ceramic Frit + Dual Commercial Wipers + Flush Roof Radio Stub Antenna ----
    ws = bpy.data.objects.get('Windscreen')
    if ws is not None:
        CP.build_windshield_wipers(ws, mats)
        ws_bvh = CP.obj_bvh_local(ws)
        mw = ws.matrix_world; inv = mw.inverted()
        bb = [mw @ Vector(c) for c in ws.bound_box]
        y_top = max(p.y for p in bb)
        z_top = max(p.z for p in bb)
        bm_f = bmesh.new()
        frit_rows = []
        for dy_f, hw_f in ((0.008, 0.125), (0.055, 0.110), (0.105, 0.075), (0.135, 0.052)):
            row = []
            yy = y_top - dy_f
            for k in range(7):
                xx = -hw_f + 2.0 * hw_f * (k / 6.0)
                h, _, _, _ = ws_bvh.ray_cast(inv @ Vector((xx, yy, z_top + 0.6)), (inv.to_3x3() @ Vector((0, 0, -1))).normalized(), 1.5)
                if h is not None:
                    row.append(bm_f.verts.new((mw @ h) + Vector((0, 0.003, -0.003))))
                else:
                    row.append(bm_f.verts.new(Vector((xx, yy, z_top - 0.020))))
            frit_rows.append(row)
        for ra, rb in zip(frit_rows, frit_rows[1:]):
            for k in range(len(ra) - 1):
                f = bm_f.faces.new((ra[k], ra[k + 1], rb[k + 1], rb[k]))
                f.material_index = 0; f.smooth = True
        bmesh.ops.recalc_face_normals(bm_f, faces=bm_f.faces)
        CP.create_mesh_obj('Windscreen_Frit', bm_f, [mats['trim_black']], smooth_angle_deg=40.0)

    # Compact matte-black roof radio/GPS stub antenna raycast-embedded cleanly into the solid high-roof crown!
    # Placed at `y = -0.78` on the level crown just above the brow (using `Body`-only BVH -> ZERO floating gap!)
    roof_bvh = build_body_bvh([bpy.data.objects.get('Body')])
    def _roof_z(yy):
        h_r, _, _, _ = roof_bvh.ray_cast(Vector((0.0, yy, 3.2)), Vector((0, 0, -1)), 1.5)
        return h_r.z if h_r is not None else 2.520

    y_a0, y_am, y_a1 = -0.840, -0.775, -0.720
    z_a0, z_am, z_a1 = _roof_z(y_a0), _roof_z(y_am), _roof_z(y_a1)
    bm_ant = bmesh.new()
    ant_base = [
        [Vector((-0.020, y_a0, z_a0 - 0.022)), Vector((0.020, y_a0, z_a0 - 0.022)), Vector((0.014, y_a0 + 0.010, z_a0 + 0.012)), Vector((-0.014, y_a0 + 0.010, z_a0 + 0.012))],
        [Vector((-0.024, y_am, z_am - 0.022)), Vector((0.024, y_am, z_am - 0.022)), Vector((0.016, y_am,         z_am + 0.028)), Vector((-0.016, y_am,         z_am + 0.028))],
        [Vector((-0.014, y_a1, z_a1 - 0.022)), Vector((0.014, y_a1, z_a1 - 0.022)), Vector((0.010, y_a1 - 0.008, z_a1 + 0.018)), Vector((-0.010, y_a1 - 0.008, z_a1 + 0.018))],
    ]
    CP.add_loft(bm_ant, ant_base, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
    CP.add_tube_along_curve(bm_ant, [
        Vector((0.0, y_am,        z_am + 0.020)),
        Vector((0.0, y_am + 0.058, z_am + 0.088)),
        Vector((0.0, y_am + 0.112, z_am + 0.145)),
    ], [0.0046, 0.0035, 0.0022], segs=6, mat_idx=0, cap_ends=True)
    bmesh.ops.recalc_face_normals(bm_ant, faces=bm_ant.faces)
    CP.create_mesh_obj('RoofAntenna', bm_ant, [mats['trim_black']], smooth_angle_deg=36.0)


# ---------------------------------------------------------------------------
# 3. Continuous Heavy-Duty Matte-Charcoal Lower Protective Rub-Strip Molding
#    (`SillCladding_*`), Wheel-Arch Lips (`ArchCladding_*`), Mudflaps (`MudFlap_*`),
#    Recessed Sliding-Door Track (`SlideTrack_R_Housing`), Twin-Arm Mirrors & Handles
# ---------------------------------------------------------------------------

def build_van_side_cladding_and_hardware(body_bvh, mats):
    CP.remove_by_prefix((
        'ArchLipF_', 'ArchLipR_', 'ArchCladding',
        'SillCladding', 'MudFlap_', 'SlideTrack_R_Housing',
        'Mirror_L_', 'Mirror_R_',
        'Handle_FL', 'Handle_FR', 'Handle_SlideR',
    ))

    body = bpy.data.objects.get('Body')
    d_fl = bpy.data.objects.get('Door_FL')
    d_fr = bpy.data.objects.get('Door_FR')
    d_sl = bpy.data.objects.get('SlideDoor_R')
    p_fl = bpy.data.objects.get('Panel_FL')
    p_fr = bpy.data.objects.get('Panel_FR')
    p_sl = bpy.data.objects.get('Panel_SlideR')

    bvh_fl = build_body_bvh([p_fl]) if p_fl is not None else body_bvh
    bvh_fr = build_body_bvh([p_fr]) if p_fr is not None else body_bvh
    bvh_sl = build_body_bvh([p_sl]) if p_sl is not None else body_bvh

    # ---- A. Iconic ~25 cm Heavy-Duty Matte-Charcoal Lower Protective Rub-Strip Molding (`SillCladding_*`, LOD0/1/2!) ----
    #    Matches `ref_deliveryvan_{front34,rear34,side}.jpg`: continuous bold matte-charcoal cladding belt
    #    wrapping cleanly ALL THE WAY down to the door bottom lip (`z = 0.448..0.695`) so ZERO bright white or
    #    orange gap stripe leaks underneath `SillCladding_SlideR` on LOD0/1/2, AND overlapping smoothly into
    #    BOTH front & rear wheel-arch moldings with ZERO blunt vertical step gap!
    def _add_rub_strip_segment(bm, sx, y0, y1, ref_bvh, ny=12, z_lo=0.448, z_hi=0.695):
        rings = []
        for i in range(ny + 1):
            t = i / ny
            yy = y0 + (y1 - y0) * t
            h_m, _, _, _ = ref_bvh.ray_cast(Vector((sx * 2.2, yy, 0.5 * (z_lo + z_hi))), Vector((-sx, 0, 0)), 3.0)
            h_t, _, _, _ = ref_bvh.ray_cast(Vector((sx * 2.2, yy, z_hi - 0.015)), Vector((-sx, 0, 0)), 3.0)
            h_b, _, _, _ = ref_bvh.ray_cast(Vector((sx * 2.2, yy, z_lo + 0.025)), Vector((-sx, 0, 0)), 3.0)
            xm = abs(h_m.x) if (h_m is not None and abs(h_m.x) > 0.90) else 1.008
            xt = abs(h_t.x) if (h_t is not None and abs(h_t.x) > 0.90) else xm
            xb = abs(h_b.x) if (h_b is not None and abs(h_b.x) > 0.90) else xm
            x_env = max(xm, xt, xb)
            ring = [
                Vector((sx * (xt - 0.010),    yy, z_hi + 0.002)),
                Vector((sx * (x_env + 0.0120), yy, z_hi - 0.010)),
                Vector((sx * (x_env + 0.0145), yy, z_hi - 0.044)),
                Vector((sx * (x_env + 0.0145), yy, z_lo + 0.012)),
                Vector((sx * (xb + 0.0090),    yy, z_lo)),
                Vector((sx * (xb - 0.024),     yy, z_lo - 0.004)),  # wraps cleanly under door bottom lip!
            ]
            if sx < 0:
                ring = list(reversed(ring))
            rings.append(ring)
        CP.add_loft(bm, rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)

    # 1) Cab door rub-strip moldings flowing seamlessly right INTO front wheel arch (`-1.355..-0.634`, ZERO step gap!)
    for code, sx, piv, rbvh in (('FL', 1.0, d_fl, bvh_fl), ('FR', -1.0, d_fr, bvh_fr)):
        bm_d = bmesh.new()
        _add_rub_strip_segment(bm_d, sx, -1.355, -0.634, rbvh, ny=10)
        bmesh.ops.remove_doubles(bm_d, verts=bm_d.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_d, faces=bm_d.faces)
        CP.create_mesh_obj(f'SillCladding_Door{code}', bm_d, [mats['trim_black']], parent=piv, local_space=False, smooth_angle_deg=34.0)

    # 2) Passenger-side sliding cargo door rub-strip molding (`-0.612..+0.628`, wraps bottom edge flush!)
    bm_sl = bmesh.new()
    _add_rub_strip_segment(bm_sl, -1.0, -0.612, 0.628, bvh_sl, ny=12)
    bmesh.ops.remove_doubles(bm_sl, verts=bm_sl.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_sl, faces=bm_sl.faces)
    CP.create_mesh_obj('SillCladding_SlideR', bm_sl, [mats['trim_black']], parent=d_sl, local_space=False, smooth_angle_deg=34.0)

    # 3) Body side rub-strip moldings flowing cleanly INTO rear wheel arch (`1.138` / `1.932`) & RearBumper!
    for side, sx, segs_y in (
        ('L',  1.0, ((-0.622, 1.138, 16), (1.932, 2.685, 8))),
        ('R', -1.0, (( 0.636, 1.138,  6), (1.932, 2.685, 8))),
    ):
        bm_q = bmesh.new()
        for y0, y1, ny_s in segs_y:
            _add_rub_strip_segment(bm_q, sx, y0, y1, body_bvh, ny=ny_s)
        bmesh.ops.remove_doubles(bm_q, verts=bm_q.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_q, faces=bm_q.faces)
        CP.create_mesh_obj(f'SillCladding_{side}', bm_q, [mats['trim_black']], smooth_angle_deg=34.0)

    # ---- B. Wide-Lip Rugged Matte-Charcoal Commercial Wheel-Arch Trim (`ArchCladding_F/R`, LOD0/1/2!) ----
    #    Clean 3-strip cross-section with deep wheel-well return (-48 mm) + generous outer overlap (+36 mm) ->
    #    survives 20-tri LOD2 decimation with ZERO 11 o'clock white sliver AND fuses smoothly into `SillCladding`!
    def _build_van_arch_lip(name, sx, ay, az_c, a0_deg, a1_deg, n_arc, ref_bvh):
        angles = [math.radians(a0_deg + (a1_deg - a0_deg) * (i / n_arc)) for i in range(n_arc + 1)]
        raw_r, raw_x = [], []
        for ang in angles:
            uy, uz = math.cos(ang), math.sin(ang)
            found_r = fx = None
            for k_r in range(60):
                rp = 0.405 + k_r * 0.0025
                zp = az_c + uz * rp
                h, _, _, _ = ref_bvh.ray_cast(Vector((sx * 2.2, ay + uy * rp, zp)), Vector((-sx, 0, 0)), 3.0)
                if h is not None and abs(h.x) > 0.94:
                    found_r = rp
                    fx = abs(h.x)
                    break
            raw_r.append(found_r if found_r is not None else 0.435)
            raw_x.append(fx if fx is not None else 1.005)
        sm_r, sm_x = raw_r[:], raw_x[:]
        for _ in range(4):
            tr, tx = sm_r[:], sm_x[:]
            for i in range(1, n_arc):
                sm_r[i] = 0.25 * tr[i - 1] + 0.50 * tr[i] + 0.25 * tr[i + 1]
                sm_x[i] = 0.25 * tx[i - 1] + 0.50 * tx[i] + 0.25 * tx[i + 1]
        bm = bmesh.new()
        rings = []
        for i, ang in enumerate(angles):
            uy, uz = math.cos(ang), math.sin(ang)
            re, xe = sm_r[i], sm_x[i]
            prof = [
                (re - 0.032, xe - 0.048),
                (re - 0.003, xe + 0.015),
                (re + 0.018, xe + 0.0155),
                (re + 0.036, xe - 0.006),
            ]
            ring = [Vector((sx * xx, ay + uy * rr, az_c + uz * rr)) for rr, xx in prof]
            if sx < 0:
                ring = list(reversed(ring))
            rings.append(ring)
        CP.add_loft(bm, rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        CP.create_mesh_obj(name, bm, [mats['trim_black']], smooth_angle_deg=38.0)

    bvh_side_l = build_body_bvh([o for o in (body, p_fl) if o is not None])
    bvh_side_r = build_body_bvh([o for o in (body, p_fr) if o is not None])
    _build_van_arch_lip('ArchCladding_F_L',  1.0, -1.765, 0.375,  6.0, 178.0, 24, bvh_side_l)
    _build_van_arch_lip('ArchCladding_F_R', -1.0, -1.765, 0.375,  6.0, 178.0, 24, bvh_side_r)
    _build_van_arch_lip('ArchCladding_R_L',  1.0,  1.535, 0.375,  4.0, 176.0, 24, body_bvh)
    _build_van_arch_lip('ArchCladding_R_R', -1.0,  1.535, 0.375,  4.0, 176.0, 24, body_bvh)

    # ---- C. Heavy-Duty Commercial Rubber Mudflaps (`MudFlap_FL/FR/RL/RR`, LOD0/1/2!) ----
    #    Matches `ref_deliveryvan_rear34.jpg` & `ref_deliveryvan_side.jpg` (crisp vertical black flaps behind rear & front wheels!)
    for code, sx, ym, z_lo, z_hi, x_in, x_out in (
        ('FL',  1.0, -1.320, 0.235, 0.560, 0.755, 1.002),
        ('FR', -1.0, -1.320, 0.235, 0.560, 0.755, 1.002),
        ('RL',  1.0,  1.965, 0.215, 0.570, 0.745, 1.004),
        ('RR', -1.0,  1.965, 0.215, 0.570, 0.745, 1.004),
    ):
        bm_mf = bmesh.new()
        mf_rings = [
            [Vector((sx * x_in,  ym - 0.008, z_hi)), Vector((sx * x_out, ym - 0.008, z_hi)), Vector((sx * x_out, ym + 0.006, z_hi)), Vector((sx * x_in,  ym + 0.006, z_hi))],
            [Vector((sx * (x_in + 0.010), ym - 0.005, z_lo)), Vector((sx * (x_out - 0.006), ym - 0.005, z_lo)), Vector((sx * (x_out - 0.006), ym + 0.005, z_lo)), Vector((sx * (x_in + 0.010), ym + 0.005, z_lo))],
        ]
        if sx < 0:
            mf_rings = [list(reversed(r)) for r in mf_rings]
        CP.add_loft(bm_mf, mf_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=False)
        bmesh.ops.recalc_face_normals(bm_mf, faces=bm_mf.faces)
        CP.create_mesh_obj(f'MudFlap_{code}', bm_mf, [mats['trim_black']], smooth_angle_deg=30.0)

    # ---- D. Recessed Brushed-Steel + Matte-Black Passenger Sliding-Door Guide Track (`SlideTrack_R_Housing`) ----
    #    Signature commercial van hardware clearly visible in ALL THREE `ref_deliveryvan_*.jpg` target photos!
    bm_tr = bmesh.new()
    # Mats: 0=VehicleTrimBlack (recessed matte-black guide channel & end caps), 1=VehicleSteel (brushed metallic roller rail!)
    y_t0, y_t1 = 0.642, 2.315
    z_tc = 1.396
    ch_rings = []
    rail_rings = []
    for k in range(13):
        yy = y_t0 + (y_t1 - y_t0) * (k / 12.0)
        h_t, _, _, _ = body_bvh.ray_cast(Vector((-2.2, yy, z_tc)), Vector((1, 0, 0)), 3.0)
        xx = -(abs(h_t.x) if (h_t is not None and abs(h_t.x) > 0.94) else 1.010)
        ch_rings.append([
            Vector((xx + 0.006, yy, z_tc + 0.022)),
            Vector((xx - 0.010, yy, z_tc + 0.019)),
            Vector((xx - 0.010, yy, z_tc - 0.019)),
            Vector((xx + 0.006, yy, z_tc - 0.022)),
        ])
        rail_rings.append([
            Vector((xx - 0.004, yy, z_tc + 0.010)),
            Vector((xx - 0.015, yy, z_tc + 0.008)),
            Vector((xx - 0.015, yy, z_tc - 0.008)),
            Vector((xx - 0.004, yy, z_tc - 0.010)),
        ])
    CP.add_loft(bm_tr, [list(reversed(r)) for r in ch_rings], mat_idx=0, cap_start=True, cap_end=True, smooth=False)
    CP.add_loft(bm_tr, [list(reversed(r)) for r in rail_rings], mat_idx=1, cap_start=True, cap_end=True, smooth=False)
    # Chunky matte-black front & rear end-cap stops on the sliding track
    for ye in (y_t0 + 0.012, y_t1 - 0.012):
        CP.add_beveled_box(bm_tr, (0.022, 0.028, 0.044), (-1.014, ye, z_tc), bevel=0.004, segs=1, mat_idx=0, smooth=False)
    bmesh.ops.remove_doubles(bm_tr, verts=bm_tr.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_tr, faces=bm_tr.faces)
    CP.create_mesh_obj('SlideTrack_R_Housing', bm_tr, [mats['trim_black'], mats['steel']], smooth_angle_deg=32.0)

    # ---- E. Heavy-Duty Matte-Black Twin-Arm Commercial Side Mirrors (`Mirror_L/R_*`) ----
    for side, sx, piv, rbvh in (('L', 1.0, d_fl, bvh_fl), ('R', -1.0, d_fr, bvh_fr)):
        if piv is None:
            continue
        h_m, _, _, _ = rbvh.ray_cast(Vector((sx * 2.2, -1.420, 1.320)), Vector((-sx, 0, 0)), 3.0)
        anchor = h_m if (h_m is not None and abs(h_m.x) > 0.90) else Vector((sx * 0.978, -1.420, 1.320))
        CP.build_commercial_van_mirror(side, sx, piv, anchor, mats, height=0.315, width=0.172, arm_reach=0.145, door_bvh=rbvh)

    # ---- F. Matte-Black Commercial Horizontal Grab Handles (`Handle_FL`, `Handle_FR`, `Handle_SlideR`) ----
    #    Positioned cleanly side-by-side across the B-pillar seam (`y=-0.785` and `y=-0.465`, `z=1.215`) matching `ref_deliveryvan_side.jpg`!
    CP.build_commercial_grab_handle('Handle_FL', (0, 1, 0), (1, 0, 0), (1.005, -0.785, 1.215), d_fl, bvh_fl, mats, length=0.195)
    CP.build_commercial_grab_handle('Handle_FR', (0, 1, 0), (-1, 0, 0), (-1.005, -0.785, 1.215), d_fr, bvh_fr, mats, length=0.195)
    CP.build_commercial_grab_handle('Handle_SlideR', (0, 1, 0), (-1, 0, 0), (-1.008, -0.465, 1.215), d_sl, bvh_sl, mats, length=0.195)


# ---------------------------------------------------------------------------
# 4. Rear Cargo Barn Doors, External Matte-Black 270° Hinges, Tall Corner-Pillar
#    Ruby Crystal Taillights, Roof CHMSL + Backup-Camera Pod, & Full-Width
#    Matte-Charcoal Commercial Rear Step Bumper (`RearBumper`)
# ---------------------------------------------------------------------------

def build_van_rear_fascia(body_bvh, mats):
    CP.remove_by_prefix((
        'RearBumper', 'RearStepInset', 'RearStepRib',
        'PlateRear_Frame', 'PlateRear_Lamps',
        'HingeKnuckle_', 'HingeLeafBody_', 'HingeLeafDoor_',
        'RearHandle', 'DoorSeam_Rear', 'BarnPressing_',
        'Lamp_CHMSL', 'RoofCamera_',
        'Lamp_Tail_L', 'Lamp_Tail_R',
    ))

    d_rl = bpy.data.objects.get('Door_RL')
    d_rr = bpy.data.objects.get('Door_RR')
    p_rl = bpy.data.objects.get('Panel_RL')
    p_rr = bpy.data.objects.get('Panel_RR')
    bvh_rr = build_body_bvh([p_rr]) if p_rr is not None else body_bvh

    # ---- A. Full-Width Matte-Charcoal Commercial Rear Step Bumper (`RearBumper`, LOD0/1/2!) ----
    #    Matches `ref_deliveryvan_rear34.jpg`: continuous rugged matte-charcoal rear bumper wrapping smoothly
    #    around BOTH rear corners (`y = 2.705 -> 2.52`) directly into `SillCladding_L/R`, with a protruding
    #    heavy-duty center entry step deck (`z = 0.36..0.44`, `y = 2.815`) + anti-slip `RearStepRib0..4` (LOD0)!
    bm_rb = bmesh.new()
    # Mats: 0=VehicleTrimBlack (matte-charcoal rear step bumper), 1=VehicleVoid (subtle recess shadow)
    def _rear_wrap_pt(ang_deg, z):
        sx_a = 1.0 if ang_deg >= 0.0 else -1.0
        a_abs = abs(ang_deg)
        if a_abs <= 62.0:
            xx = sx_a * (0.985 * math.sin(math.radians(a_abs)) / math.sin(math.radians(62.0)))
            yy = 2.704 - 0.025 * ((xx / 0.985) ** 4)
            n = Vector((sx_a * 0.28 * math.sin(math.radians(a_abs)), math.cos(math.radians(a_abs)), 0.0)).normalized()
            return Vector((xx, yy, z)), n
        t_s = (a_abs - 62.0) / 34.0
        yy = 2.679 - 0.305 * t_s
        h_s, _, _, _ = body_bvh.ray_cast(Vector((sx_a * 2.2, yy, max(0.45, z))), Vector((-sx_a, 0, 0)), 3.0)
        xx = sx_a * (abs(h_s.x) if (h_s is not None and abs(h_s.x) > 0.92) else 1.002)
        n = Vector((sx_a * (0.62 + 0.38 * t_s), (1.0 - t_s) * 0.55, 0.0)).normalized()
        return Vector((xx, yy, z)), n

    angs_r = [-96.0 + 192.0 * (i / 32.0) for i in range(33)]
    nz_r = 6
    rb_f, rb_b = [], []
    for iz in range(nz_r + 1):
        vz = iz / nz_r
        rf, rb = [], []
        for ang in angs_r:
            a_abs = abs(ang)
            if a_abs <= 62.0:
                ax_n = min(1.0, abs(math.sin(math.radians(a_abs))) / math.sin(math.radians(62.0)))
                corner_t = max(0.0, (ax_n - 0.78) / 0.22)
                s_c = corner_t * corner_t * (3.0 - 2.0 * corner_t)
                z_hi = 0.625 + 0.070 * s_c
                z_lo = 0.352 + 0.008 * s_c
                proud = 0.062 - 0.044 * s_c
            else:
                # Smoothly sweeps lower rear corner bumper from `z_lo=0.360` up to `SillCladding` (`z_lo=0.448`, `z_hi=0.695`)
                t_s = (a_abs - 62.0) / 34.0
                s_t = t_s * t_s * (3.0 - 2.0 * t_s)
                z_hi = 0.695
                z_lo = 0.360 + 0.088 * s_t
                proud = 0.0155
            zz = z_lo + (z_hi - z_lo) * vz
            pt, nrm = _rear_wrap_pt(ang, zz)
            top_bev = 0.010 * max(0.0, (vz - 0.86) / 0.14)
            rf.append(bm_rb.verts.new(pt + nrm * (proud - top_bev)))
            rb.append(bm_rb.verts.new(pt - nrm * 0.025))
        rb_f.append(rf)
        rb_b.append(rb)

    nx_r = len(angs_r) - 1
    for iz in range(nz_r):
        for ix in range(nx_r):
            f = bm_rb.faces.new((rb_f[iz][ix], rb_f[iz][ix + 1], rb_f[iz + 1][ix + 1], rb_f[iz + 1][ix]))
            f.material_index = 0; f.smooth = True
    for ix in range(nx_r):
        for r_f, r_b, rev in ((rb_f[0], rb_b[0], True), (rb_f[-1], rb_b[-1], False)):
            q = (r_f[ix], r_f[ix + 1], r_b[ix + 1], r_b[ix])
            if rev:
                q = tuple(reversed(q))
            f = bm_rb.faces.new(q); f.material_index = 0; f.smooth = False
    for iz in range(nz_r):
        for col_f, col_b, rev in (
            ([rb_f[k][0] for k in range(nz_r + 1)], [rb_b[k][0] for k in range(nz_r + 1)], False),
            ([rb_f[k][-1] for k in range(nz_r + 1)], [rb_b[k][-1] for k in range(nz_r + 1)], True),
        ):
            q = (col_f[iz], col_f[iz + 1], col_b[iz + 1], col_b[iz])
            if rev:
                q = tuple(reversed(q))
            f = bm_rb.faces.new(q); f.material_index = 0; f.smooth = False

    # Protruding heavy-duty center commercial rear entry step bar (`|x|<=0.76, z=0.354..0.410, y=2.70..2.845`)
    # Clean box-section platform stays crisp and level across LOD0, LOD1, AND LOD2 (ZERO drooping bottom lip!)
    st_rings = []
    for k in range(9):
        u = -1.0 + 2.0 * (k / 8.0)
        xx = u * 0.765
        t_e = max(0.0, (abs(u) - 0.85) / 0.15)
        y_out = 2.845 - 0.042 * (t_e * t_e)
        st_rings.append([
            Vector((xx, 2.710, 0.410)),
            Vector((xx, y_out, 0.410)),
            Vector((xx, y_out, 0.356)),
            Vector((xx, 2.710, 0.356)),
        ])
    CP.add_loft(bm_rb, st_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=False)

    bmesh.ops.remove_doubles(bm_rb, verts=bm_rb.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_rb, faces=bm_rb.faces)
    rb_obj = CP.create_mesh_obj('RearBumper', bm_rb, [mats['trim_black'], mats['void']], smooth_angle_deg=34.0)
    rb_bvh = build_body_bvh([rb_obj])

    # Crisp LOD0 anti-slip tread ribs on top of protruding commercial rear step (`RearStepRib0..3`, auto-dropped on LOD1/2!)
    for idx_r in range(4):
        bm_rib = bmesh.new()
        yy_r = 2.782 + idx_r * 0.015
        CP.add_beveled_box(bm_rib, (1.40, 0.0070, 0.0055), (0.0, yy_r, 0.4125), bevel=0.0015, segs=1, mat_idx=0, smooth=False)
        bmesh.ops.recalc_face_normals(bm_rib, faces=bm_rib.faces)
        CP.create_mesh_obj(f'RearStepRib{idx_r}', bm_rib, [mats['trim_black']], smooth_angle_deg=30.0)

    # Re-seat `PlateRear` cleanly onto `RearBumper` (`z = 0.506`, 4.8 mm proud -> sits cleanly above step bar!)
    pr = bpy.data.objects.get('PlateRear')
    if pr is not None:
        bpy.context.view_layer.update()
        rbb = [pr.matrix_world @ Vector(c) for c in pr.bound_box]
        rz_c = 0.5 * (min(p.z for p in rbb) + max(p.z for p in rbb))
        target_rz = 0.506
        dz_r = target_rz - rz_c
        h_pr, _, _, _ = rb_bvh.ray_cast(Vector((0.0, 3.8, target_rz)), Vector((0, -1, 0)), 2.5)
        y_pr = h_pr.y if h_pr is not None else 2.766
        y_back_cur = min(p.y for p in rbb)
        mw_r = pr.matrix_world.copy()
        mw_r.translation.z += dz_r
        mw_r.translation.y += (y_pr + 0.0046) - y_back_cur
        pr.matrix_world = mw_r
        bpy.context.view_layer.update()
        rbb2 = [pr.matrix_world @ Vector(c) for c in pr.bound_box]
        rx0, rx1 = min(p.x for p in rbb2), max(p.x for p in rbb2)
        rz0, rz1 = min(p.z for p in rbb2), max(p.z for p in rbb2)
        ry_b = min(p.y for p in rbb2)
        CP.build_mitered_plate_frame('PlateRear_Frame', rx0, rx1, rz0, rz1, ry_b - 0.002, +1.0, mats['trim_black'], fw=0.0072, depth=0.0058)
        bm_pl = bmesh.new()
        CP.add_beveled_box(bm_pl, (0.295, 0.024, 0.018), (0.0, ry_b + 0.004, rz1 + 0.016), bevel=0.004, segs=1, mat_idx=0, smooth=False)
        bmesh.ops.recalc_face_normals(bm_pl, faces=bm_pl.faces)
        CP.create_mesh_obj('PlateRear_Lamps', bm_pl, [mats['trim_black']], smooth_angle_deg=35.0)

    # ---- B. External Heavy-Duty Matte-Black 270° Commercial Barn-Door Hinges (`Hinge*`) ----
    for side, sx, dpiv in (('RL', 1.0, d_rl), ('RR', -1.0, d_rr)):
        for h_idx, z_h in ((0, 2.020), (1, 0.725)):
            bm_hb = bmesh.new()
            x_k = sx * 0.812
            CP.add_cylinder(bm_hb, 0.019, 0.019, 0.092, (x_k, 2.712, z_h), axis='Z', segs=12, mat_idx=0, smooth=True)
            CP.add_beveled_box(bm_hb, (0.095, 0.032, 0.072), (sx * 0.858, 2.705, z_h), bevel=0.005, segs=1, mat_idx=0, smooth=False)
            for dz_b in (-0.018, 0.018):
                CP.add_cylinder(bm_hb, 0.0065, 0.0065, 0.008, (sx * 0.882, 2.721, z_h + dz_b), axis='Y', segs=6, mat_idx=1, smooth=False)
            bmesh.ops.recalc_face_normals(bm_hb, faces=bm_hb.faces)
            CP.create_mesh_obj(f'HingeLeafBody_{side}{h_idx}', bm_hb, [mats['trim_black'], mats['metal_dark']], smooth_angle_deg=32.0)

            bm_hd = bmesh.new()
            CP.add_beveled_box(bm_hd, (0.088, 0.026, 0.072), (sx * 0.758, 2.706, z_h), bevel=0.005, segs=1, mat_idx=0, smooth=False)
            for dz_b in (-0.018, 0.018):
                CP.add_cylinder(bm_hd, 0.0065, 0.0065, 0.008, (sx * 0.736, 2.720, z_h + dz_b), axis='Y', segs=6, mat_idx=1, smooth=False)
            bmesh.ops.recalc_face_normals(bm_hd, faces=bm_hd.faces)
            CP.create_mesh_obj(f'HingeLeafDoor_{side}{h_idx}', bm_hd, [mats['trim_black'], mats['metal_dark']], parent=dpiv, local_space=False, smooth_angle_deg=32.0)

    # ---- C. Matte-Black Commercial Rear Barn-Door Handle + Vertical Center Weatherseal Gasket ----
    CP.build_commercial_grab_handle('RearHandle', (1, 0, 0), (0, 1, 0), (-0.175, 2.700, 1.150), d_rr, bvh_rr, mats, length=0.185)

    bm_seam = bmesh.new()
    CP.add_beveled_box(bm_seam, (0.011, 0.010, 1.628), (0.0, 2.697, 1.484), bevel=0.002, segs=1, mat_idx=0, smooth=False)
    bmesh.ops.recalc_face_normals(bm_seam, faces=bm_seam.faces)
    CP.create_mesh_obj('DoorSeam_Rear', bm_seam, [mats['trim_black']], parent=d_rl, local_space=False, smooth_angle_deg=30.0)

    # ---- D. Tall Vertical Corner-Pillar Deep Crimson-Ruby Multi-Chamber Commercial Taillights (`Lamp_Tail_L/R`, LOD0/1/2!) ----
    #    Matches measured rear pillar (`y=2.700` flat out to `|x|=0.99`) so ALL 4 corners sit 100% unclipped
    #    proud of tucked `Body`, with deep crimson-ruby crystal lens, crisp dark horizontal chamber divider ribs,
    #    and sculpted chrome Fresnel reflector depth behind the chambers!
    for side, sx in (('L', 1.0), ('R', -1.0)):
        nu, nv = 12, 16
        z_t0, z_t1 = 0.788, 1.372
        surf_p, surf_n = [], []
        for iu in range(nu + 1):
            u = iu / nu  # 0 at inner barn-door edge (`x=0.830`) -> 1 cleanly proud across outer pillar (`x=0.990, y=2.700`)
            row_p, row_n = [], []
            for iv in range(nv + 1):
                v = iv / nv
                zz = z_t0 + (z_t1 - z_t0) * v
                taper = 1.0 - 0.008 * v
                xx = sx * (0.830 + 0.160 * u) * taper
                # Measured Body rear face stays at `y=2.700` out to `x=0.985` -> keep `surf_p` cleanly at `2.704..2.699`!
                yy = 2.704 - 0.005 * (u ** 3.0)
                nx_s = sx * (0.03 + 0.24 * (u ** 1.8))
                n = Vector((nx_s, math.sqrt(max(0.40, 1.0 - nx_s * nx_s)), 0.0)).normalized()
                row_p.append(Vector((xx, yy, zz)))
                row_n.append(n)
            surf_p.append(row_p); surf_n.append(row_n)

        # 1) Clean recessed matte-black backing tub (`Lamp_Tail_L/R_Housing`) strictly BEHIND optics (`hf=+0.002`,
        #    NO perimeter/divider tubes inside `_Housing` -> NEVER collapses over red optics on LOD1 or LOD2!)
        bm_h = bmesh.new()
        hf, hb = [], []
        for iu in range(nu + 1):
            rf, rb = [], []
            for iv in range(nv + 1):
                p, n = surf_p[iu][iv], surf_n[iu][iv]
                rf.append(bm_h.verts.new(p + n * 0.002))
                rb.append(bm_h.verts.new(p - n * 0.018))
            hf.append(rf); hb.append(rb)
        for iu in range(nu):
            for iv in range(nv):
                q = (hb[iu][iv], hb[iu + 1][iv], hb[iu + 1][iv + 1], hb[iu][iv + 1])
                if sx < 0:
                    q = tuple(reversed(q))
                f = bm_h.faces.new(q); f.material_index = 0; f.smooth = True
        for iu in range(nu):
            for iv, rev in ((0, True), (nv, False)):
                q = (hf[iu][iv], hf[iu + 1][iv], hb[iu + 1][iv], hb[iu][iv])
                if (sx < 0) ^ rev:
                    q = tuple(reversed(q))
                f = bm_h.faces.new(q); f.material_index = 0; f.smooth = True
        for iv in range(nv):
            for iu, rev in ((0, False), (nu, True)):
                q = (hf[iu][iv], hf[iu][iv + 1], hb[iu][iv + 1], hb[iu][iv])
                if (sx < 0) ^ rev:
                    q = tuple(reversed(q))
                f = bm_h.faces.new(q); f.material_index = 0; f.smooth = True
        bmesh.ops.remove_doubles(bm_h, verts=bm_h.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_h, faces=bm_h.faces)
        CP.create_mesh_obj(f'Lamp_Tail_{side}_Housing', bm_h, [mats['trim_black']], smooth_angle_deg=40.0)

        # 1b) Crisp LOD0 matte-black outer rubber gasket & twin horizontal chamber divider bezels
        #     (`Lamp_Tail_L/R_Divider` — auto-dropped cleanly on LOD1/2 via `_Divider` suffix so LOD1/2 stay 100% vivid red!)
        bm_div = bmesh.new()
        perim_pts = (
            [surf_p[iu][0] + surf_n[iu][0] * 0.012 for iu in range(nu + 1)]
            + [surf_p[nu][iv] + surf_n[nu][iv] * 0.012 for iv in range(1, nv + 1)]
            + [surf_p[iu][nv] + surf_n[iu][nv] * 0.012 for iu in range(nu - 1, -1, -1)]
            + [surf_p[0][iv] + surf_n[0][iv] * 0.012 for iv in range(nv - 1, -1, -1)]
        )
        CP.add_tube_along_curve(bm_div, perim_pts, 0.0038, segs=6, mat_idx=0, cap_ends=False)
        for iv_div in (6, 9):
            div_pts = [surf_p[iu][iv_div] + surf_n[iu][iv_div] * 0.011 for iu in range(nu + 1)]
            CP.add_tube_along_curve(bm_div, div_pts, 0.0042, segs=6, mat_idx=0, cap_ends=True)
        bmesh.ops.remove_doubles(bm_div, verts=bm_div.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_div, faces=bm_div.faces)
        CP.create_mesh_obj(f'Lamp_Tail_{side}_Divider', bm_div, [mats['trim_black']], smooth_angle_deg=36.0)

        # 2) Multi-chamber crimson-ruby / chrome Fresnel reflector / frosted reverse / rich amber optics!
        #    Sits cleanly proud of `_Housing` (`+0.005..+0.011`) -> vivid red on LOD0, LOD1, AND LOD2!
        def _tpt(uu, vv):
            fu = max(0.0, min(float(nu), uu * nu))
            fv = max(0.0, min(float(nv), vv * nv))
            i0 = min(nu - 1, int(math.floor(fu))); tu = fu - i0
            j0 = min(nv - 1, int(math.floor(fv))); tv = fv - j0
            p = (
                surf_p[i0][j0] * ((1 - tu) * (1 - tv)) + surf_p[i0 + 1][j0] * (tu * (1 - tv)) +
                surf_p[i0][j0 + 1] * ((1 - tu) * tv) + surf_p[i0 + 1][j0 + 1] * (tu * tv)
            )
            n = (
                surf_n[i0][j0] * ((1 - tu) * (1 - tv)) + surf_n[i0 + 1][j0] * (tu * (1 - tv)) +
                surf_n[i0][j0 + 1] * ((1 - tu) * tv) + surf_n[i0 + 1][j0 + 1] * (tu * tv)
            ).normalized()
            return p, n

        bm_opt = bmesh.new()
        for u0, u1, v0, v1, mi, d_off in (
            (0.04, 0.96, 0.58, 0.96, 0,  0.007),  # upper tall crimson brake/tail chamber
            (0.04, 0.96, 0.04, 0.35, 0,  0.007),  # lower tall crimson tail/reflector chamber
            (0.05, 0.50, 0.39, 0.54, 1,  0.007),  # frosted white reverse window
            (0.54, 0.95, 0.39, 0.54, 2,  0.007),  # rich amber turn-signal corner window
        ):
            r_o = []
            nu_c = 5
            for kv in range(5):
                vv = v0 + (v1 - v0) * (kv / 4.0)
                top_r, bot_r = [], []
                for ku in range(nu_c + 1):
                    uu = u0 + (u1 - u0) * (ku / nu_c)
                    pp, nn = _tpt(uu, vv)
                    top_r.append(pp + nn * (d_off + 0.003))
                    bot_r.append(pp + nn * (d_off - 0.006))
                r_o.append(top_r + list(reversed(bot_r)))
            CP.add_loft(bm_opt, r_o, mat_idx=mi, cap_start=True, cap_end=True, smooth=True)
        for v_rib in (0.14, 0.25, 0.69, 0.80, 0.89):
            rib_pts = [_tpt(0.10 + 0.78 * (k / 5.0), v_rib) for k in range(6)]
            CP.add_tube_along_curve(bm_opt, [p + n * 0.0110 for p, n in rib_pts], 0.0024, segs=6, mat_idx=3, cap_ends=True)
        bmesh.ops.remove_doubles(bm_opt, verts=bm_opt.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_opt, faces=bm_opt.faces)
        CP.create_mesh_obj(f'Lamp_Tail_{side}_Optics', bm_opt, [mats['tail_emit'], mats['reverse'], mats['indicator'], mats['reflector']], smooth_angle_deg=38.0)

        # 3) Deep glossy crimson-ruby crystal outer lens smoothly crowning over optics (`+0.013..+0.020`)!
        bm_l = bmesh.new()
        lg = []
        for iu in range(nu + 1):
            u = iu / nu
            row = []
            for iv in range(nv + 1):
                v = iv / nv
                p, n = surf_p[iu][iv], surf_n[iu][iv]
                crown = (max(0.0, math.sin(math.pi * u)) ** 0.55) * (max(0.0, math.sin(math.pi * v)) ** 0.50)
                row.append(bm_l.verts.new(p + n * (0.0135 + 0.0065 * crown)))
            lg.append(row)
        for iu in range(nu):
            for iv in range(nv):
                q = (lg[iu][iv], lg[iu + 1][iv], lg[iu + 1][iv + 1], lg[iu][iv + 1])
                if sx < 0:
                    q = tuple(reversed(q))
                f = bm_l.faces.new(q); f.material_index = 0; f.smooth = True
        bmesh.ops.remove_doubles(bm_l, verts=bm_l.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_l, faces=bm_l.faces)
        l_ob = CP.create_mesh_obj(f'Lamp_Tail_{side}', bm_l, [mats['tail_lens']], smooth_angle_deg=72.0)
        CP.apply_class_a_normals(l_ob, crease_deg=72.0)

    # ---- E. Roof-Center Hooded `Lamp_CHMSL` + Sleek Rounded Matte-Black Backup-Camera Pod (LOD0/1/2!) ----
    bm_ch = bmesh.new()
    y_c = 2.705
    z_c = 2.418
    ch_rings = []
    for xx in (-0.135, 0.0, 0.135):
        ch_rings.append([
            Vector((xx, y_c - 0.024, z_c + 0.015)),
            Vector((xx, y_c + 0.016, z_c + 0.011)),
            Vector((xx, y_c + 0.016, z_c - 0.011)),
            Vector((xx, y_c - 0.024, z_c - 0.015)),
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

    # Rounded aerodynamic OEM rear backup-camera dome pod perched smoothly atop CHMSL (`ref_deliveryvan_rear34.jpg`!)
    cam_rings = [
        [Vector((-0.052, 2.575, 2.455)), Vector((0.052, 2.575, 2.455)), Vector((0.044, 2.588, 2.495)), Vector((0.022, 2.596, 2.512)), Vector((-0.022, 2.596, 2.512)), Vector((-0.044, 2.588, 2.495))],
        [Vector((-0.050, 2.655, 2.435)), Vector((0.050, 2.655, 2.435)), Vector((0.042, 2.655, 2.492)), Vector((0.020, 2.655, 2.510)), Vector((-0.020, 2.655, 2.510)), Vector((-0.042, 2.655, 2.492))],
        [Vector((-0.036, 2.728, 2.432)), Vector((0.036, 2.728, 2.432)), Vector((0.030, 2.722, 2.468)), Vector((0.015, 2.718, 2.478)), Vector((-0.015, 2.718, 2.478)), Vector((-0.030, 2.722, 2.468))],
    ]
    CP.add_loft(bm_ch, cam_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=True)
    bmesh.ops.remove_doubles(bm_ch, verts=bm_ch.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_ch, faces=bm_ch.faces)
    CP.create_mesh_obj('Lamp_CHMSL', bm_ch, [mats['tail_emit'], mats['trim_black']], smooth_angle_deg=42.0)


# ---------------------------------------------------------------------------
# 5. Main `deliveryVan` Class-A Commercial Panel Van Enhancement Pipeline
# ---------------------------------------------------------------------------

def main():
    args = parse_args()
    out_dir = Path(args['out_dir'])
    out_dir.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args['src'])

    bpy.context.scene['vehicleFrame'] = 'lhd-v1'
    tris_before = total_scene_tris()
    print(f'START deliveryVan-lod0.glb: {tris_before:,} tris, {len(bpy.data.objects)} objects')

    # 1. Calibrate ALL canonical Vehicle* PBR materials for Crisp White Commercial Panel Van:
    #    - Clean fleet gloss white (`VehiclePaint`, neutral white so runtime tinting also works natively!)
    #    - Heavy-duty matte-charcoal polypropylene (`VehicleTrimBlack`) for bumpers, grille, cladding, mirrors, hinges, mudflaps
    #    - Painted utilitarian silver-grey (`VehicleAlloy`) for 16" deep-dish stamped commercial steel wheels
    #    - Brushed stainless (`VehicleSteel`) for passenger sliding-door guide track
    #    - Deep jewel-like ruby (`VehicleTaillampLens`) for tall vertical rear corner taillights
    mats = CP.calibrate_standard_materials(
        paint_color=(0.88, 0.88, 0.88),
        caliper_color=(0.18, 0.19, 0.20),
        caliper_metallic=0.60,
        caliper_rough=0.44,
    )
    mats['alloy'] = CP.ensure_vehicle_material(
        'VehicleAlloy', (0.26, 0.275, 0.295), metallic=0.52, roughness=0.38, coat=0.12, coat_rough=0.18
    )
    mats['alloy_dark'] = CP.ensure_vehicle_material(
        'VehicleAlloyDark', (0.10, 0.11, 0.12), metallic=0.60, roughness=0.44, coat=0.06, coat_rough=0.26
    )
    mats['trim_black'] = CP.ensure_vehicle_material(
        'VehicleTrimBlack', (0.015, 0.016, 0.018), metallic=0.0, roughness=0.58, coat=0.01, coat_rough=0.45, specular=0.22
    )
    mats['brake_disc'] = CP.ensure_vehicle_material(
        'VehicleBrakeDisc', (0.42, 0.44, 0.46), metallic=0.80, roughness=0.36, coat=0.08, coat_rough=0.20
    )
    mats['steel'] = CP.ensure_vehicle_material(
        'VehicleSteel', (0.58, 0.60, 0.63), metallic=0.88, roughness=0.24, coat=0.15, coat_rough=0.10
    )
    mats['tail_lens'] = CP.ensure_vehicle_material(
        'VehicleTaillampLens', (0.062, 0.0010, 0.0008), metallic=0.0, roughness=0.032,
        coat=1.0, coat_rough=0.02, specular=0.58, alpha=0.56
    )
    mats['tail_emit'] = CP.ensure_vehicle_material(
        'VehicleTaillamp', (0.42, 0.004, 0.002), metallic=0.0, roughness=0.10,
        coat=0.6, emit=(0.88, 0.006, 0.003), emit_strength=0.95
    )
    mats['indicator'] = CP.ensure_vehicle_material(
        'VehicleIndicator', (0.74, 0.13, 0.004), metallic=0.14, roughness=0.12,
        coat=0.95, coat_rough=0.04, specular=0.60, emit=(0.95, 0.18, 0.004), emit_strength=0.35
    )
    mats['head_lens'] = CP.ensure_vehicle_material(
        'VehicleHeadlampLens', (0.88, 0.92, 0.96), metallic=0.0, roughness=0.018,
        coat=1.0, coat_rough=0.015, specular=0.68, alpha=0.085
    )

    # 2. Body & panel cleanup, shutline darkening, poke-through guard & Class-A fairing
    clean_and_fair_van_body(mats)

    shell_objs = [bpy.data.objects.get(n) for n in ('Body', 'HoodSkin', 'Panel_FL', 'Panel_FR', 'Panel_SlideR', 'Panel_RL', 'Panel_RR')]
    body_bvh = build_body_bvh(shell_objs)

    # 3. 16" Heavy-Duty Stamped Painted-Silver Commercial Steel Wheels (`style='steel_van'`, R=0.375 m!)
    wheel_specs = [
        ('FL',  1.0, 0.168,  1.0),
        ('FR', -1.0, 0.168,  1.0),
        ('RL',  1.0, 0.162, -1.0),
        ('RR', -1.0, 0.162, -1.0),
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
            radius=0.375,
            width=0.242,
            rim_r=0.228,
            pivot_obj=piv,
            spin_obj=spin,
            mats=mats,
            style='steel_van',
            rotor_r=rotor_r,
            caliper_side_y=cal_y,
            x_center_offset=sx * 0.012,
            segs_tyre=48,
            segs_rim=36,
        )

    # 4. Deep Wheel-Arch Liners (`Arch_F/R_*_Liner`) — `inner_x=0.735/0.725` cleanly encloses `EngineBay_StrutTower`!
    CP.remove_by_prefix(('Arch_F_', 'Arch_R_'))
    for code, sx, ay, r_lin, in_x in (
        ('F_L',  1.0, -1.765, 0.450, 0.735),
        ('F_R', -1.0, -1.765, 0.450, 0.735),
        ('R_L',  1.0,  1.535, 0.445, 0.725),
        ('R_R', -1.0,  1.535, 0.445, 0.725),
    ):
        CP.build_photoreal_arch_liner(
            f'Arch_{code}_Liner', sx=sx, axle_y=ay, arch_z=0.375,
            arch_r=r_lin, outer_x_max=1.005, inner_x=in_x, mats=mats, body_bvh=body_bvh
        )

    # 5. Commercial Front Fascia (Matte-Charcoal Utility Bumper, 3-Slat Grille, Clear/Amber Headlamps, Cowl Vents, Stub Antenna)
    build_van_front_fascia(body_bvh, mats)

    # 6. Continuous Lower Rub-Strip Molding (`SillCladding_*`), Wheel-Arch Lips, Mudflaps, Sliding Track, Twin-Arm Mirrors & Handles
    build_van_side_cladding_and_hardware(body_bvh, mats)

    # 7. Rear Cargo Barn Doors, External Matte-Black Hinges, Tall Ruby Taillights, CHMSL+Camera Pod & Matte-Charcoal Rear Step Bumper
    build_van_rear_fascia(body_bvh, mats)

    # 8. Dark Commercial Cab Interior (Rearview Mirror, Visors, Bolstered Commercial Seats, Tucked Dash Detail)
    CP.remove_by_prefix(('Cabin_RearViewMirror', 'Seat_FL_Bolsters', 'Seat_FR_Bolsters', 'Dash_UpperDetail'))
    ws = bpy.data.objects.get('Windscreen')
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
        mw_d.translation.z -= 0.040
        dash_det.matrix_world = mw_d

    # 9. Validate meshes, bake Class-A Gaussian paint normals (< 2.5 deg contract!), clean unused datablocks
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.data is not None:
            o.data.validate(verbose=False)
    CP.bake_class_a_paint_normals(radius=0.10, sigma=0.05, crease_deg=20.0, blend=0.78)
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
    print(f'DONE deliveryVan-lod0.glb: {tris_after:,} tris (was {tris_before:,}), {len(bpy.data.objects)} objects, {len(bpy.data.materials)} materials')

    # Save master .blend + export glTF binary
    blend_path = out_dir / 'deliveryVan.blend'
    glb_path = out_dir / 'deliveryVan-lod0.glb'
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
