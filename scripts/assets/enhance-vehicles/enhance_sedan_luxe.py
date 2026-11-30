"""Deterministic Blender 5.x Class-A photorealistic resculpting pipeline for `sedanLuxe` (Vehicle #3).

Transforms pristine `sedanLuxe-lod0.glb` into a photorealistic executive luxury sedan matched
to the studio reference targets (`ref_sedanluxe_{front34,rear34,side}.jpg`):
  1. Full unified C-infinity Class-A body resculpting (inheriting all proven `sedan` #38 &
     `sedanSport` #44 surface, overhang-guard, rear-cheek curvature compensation, and LOD fixes):
     - Sweeping executive coupe-sedan roofline (`HEADROOM >= 1.38 m`), crisp V-hood power creases,
       muscular fender crowns, silky overhang-free flanks (`min_nz >= -0.15`), liquid-smooth rear
       plate-cove cheeks, and refined executive lower rear overhang taper.
  2. Bright Chrome Executive Greenhouse & Rocker Trim:
     - Unbroken LOD1-immune flat-stamped bright chrome Hofmeister DLO surround (`DLO_HofmeisterChrome`),
       unified translucent Hofmeister C-pillar sail (`Glass_Sail_L/R`) backed by full-height recessed
       `Body` C-pillar pocket (ZERO paint poke-through on LOD0/1/2!), flush piano-gloss B-pillar &
       C-division post, welded corner-preserving window seals (`<=24t` side, `<=32t` front/rear).
     - Single sleek bright-chrome lower rocker sill spear mounted cleanly on `Door_FL/FR/RL/RR`.
     - Body-color sculpted side mirrors with sculpted stalks & LED signal blade, body-color door
       handles with bright chrome top accent strip, and body-color shark-fin roof antenna.
  3. Executive Luxury Front Fascia:
     - Smooth-cornered 3D bright-chrome hexagonal grille surround with 7 slender horizontal chrome
       louver slats over deep pitch-black `VehicleVoid`, upper chrome headlamp wingtips, flush
       upper-outer grille-to-headlamp notch seal, and subtle 3D bright-chrome vertical diamond crest.
     - Dark-chamber bi-LED L-hook headlamps (`Lamp_Head_L/R_Core`).
     - Chrome-framed lower corner air-intake C-bezels (flush raycasted inside `Body` + tucked inward
       pocket walls — ZERO L-bracket, ZERO inner paint sliver!) flowing into a slender continuous
       bright-chrome lower bumper accent blade beneath `PlateFront` (exact 3.55 mm proud).
  4. 19.5" Bright Machined 15-Spoke Concave Luxury Alloy Wheels (`style='luxe_multi_15'`, `R=0.340 m`,
     `rim_r=0.264 m`, 3D CNC crown facets on `Wheel_*_Lugs` + clean 15 spokes on LOD1!), brushed
     cast-iron cross-drilled rotors, and understated satin silver-titanium executive calipers.
  5. Smooth Executive Rear Fascia (NO sport lip spoiler, NO finned track diffuser):
     - Smooth Class-A `TrunkSkin` with a crisp full-width horizontal bright-chrome trunk garnish bar
       bridging across the dark-smoked crystal ruby 3D OLED taillights + subtle 3D chrome diamond crest.
     - Body-color spacious trapezoidal rear plate cove (`Plate_Rear_Housing`, `Z[0.520, 0.758]`)
       nesting `PlateRear` (exact 3.55 mm proud), mitered frame, and overhead lamps.
     - Clean gloss-black executive rear lower valence with full-width horizontal bright-chrome accent
       strip, slim flush ruby rear reflectors, and twin wide integrated beveled bright-chrome
       trapezoidal exhaust finishers (`Exhaust_L/R_Tip`, preserved on LOD0/1/2).

100% hand-crafted deterministic Blender Python ONLY. Zero textures/images, zero AI 3D generators,
zero transmission, zero morph targets.

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/assets/enhance-vehicles/enhance_sedan_luxe.py -- \
      --src <orig_sedanLuxe-lod0.glb> --out-dir <artifact_dir>/staging/sedanLuxe_c1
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
        'src': 'public/assets/vehicles/fleet-v3/sedanLuxe-lod0.glb',
        'out_dir': '/tmp/staging_sedanLuxe',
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


def rounded_poly_2d(pts, fillet=0.030, arc_steps=5, edge_steps=5):
    """Smooth C1 Bezier-filleted closed 2D polygon for crisp OEM grille & intake collars."""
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
# 1. Bright Chrome Executive Greenhouse DLO, Unified Hofmeister Sail & Seals
# ---------------------------------------------------------------------------

def build_luxe_chrome_dlo_and_hofmeister(body_bvh, mats):
    """Build the sweeping unbroken BRIGHT-CHROME executive Hofmeister DLO arch + unified
    translucent C-pillar sail (`Glass_Sail_L/R`) + full-height C-pillar recess + piano-gloss
    B-pillar & C-post + welded corner-preserving window seals + windshield frit + CHMSL.
    """
    CP.remove_by_prefix(('DLO_', 'Glass_Sail_', 'Windscreen_Frit', 'RearWindow_CHMSL'))

    # Measure exact lower beltline BEFORE deleting baseline BeltChrome_* / SillChrome_* / LuxeChromeStrip_*
    belt_pts_L = []
    for ob in bpy.data.objects:
        if ob.type == 'MESH' and ob.name.startswith('BeltChrome_L'):
            mw = ob.matrix_world
            for v in ob.data.vertices:
                belt_pts_L.append(mw @ v.co)
    CP.remove_by_prefix(('BeltChrome_', 'SillChrome_', 'LuxeChromeStrip_'))

    # Turn baseline door/quarter seals into matte OEM black rubber and drop old vertical rear sail bar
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

    # Piano-gloss exterior B-pillar AND flush rear-door C-division post on Body (strictly above beltline!)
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
            if abs(c.x) > 0.60 and 1.055 < c.z < 1.395:
                if (0.14 < c.y < 0.28) or (0.935 < c.y < 1.005 and c.z < 1.355):
                    p.material_index = gloss_idx
        body.data.update()

    # Extract exact welded ordered boundary loop from any glass pane mesh in world space
    def extract_glass_boundary_world(ob):
        bm_w = bmesh.new()
        bm_w.from_mesh(ob.data)
        bmesh.ops.remove_doubles(bm_w, verts=bm_w.verts, dist=0.002)
        bm_w.verts.ensure_lookup_table()
        bm_w.edges.ensure_lookup_table()
        mw_w = ob.matrix_world
        adj = {}
        for e in bm_w.edges:
            if e.is_boundary:
                u, v = e.verts[0].index, e.verts[1].index
                adj.setdefault(u, []).append(v)
                adj.setdefault(v, []).append(u)
        visited = set()
        best_loop = []
        for start in list(adj.keys()):
            if start in visited:
                continue
            loop, cur, prev = [], start, -1
            while cur not in visited:
                visited.add(cur)
                loop.append(cur)
                nxts = [nb for nb in adj.get(cur, []) if nb != prev]
                if not nxts:
                    break
                prev, cur = cur, nxts[0]
            if len(loop) > len(best_loop):
                best_loop = loop
        bm_w.verts.ensure_lookup_table()
        pts = [mw_w @ bm_w.verts[vi].co for vi in best_loop]
        bm_w.free()
        return pts

    # Corner-preserving closed-loop simplification down to <= max_pts vertices (keeps every acute corner!)
    def simplify_closed_loop_corners(pts, max_pts):
        if len(pts) <= max_pts:
            return list(pts)
        cur = list(pts)
        while len(cur) > max_pts:
            best_i = 0
            best_err = 1e9
            n = len(cur)
            for i in range(n):
                a = cur[(i - 1) % n]
                b = cur[i]
                c = cur[(i + 1) % n]
                ab = b - a
                ac = c - a
                ac_len = ac.length
                if ac_len < 1e-6:
                    err = 0.0
                else:
                    err = ab.cross(ac).length / ac_len
                    u1 = (b - a).normalized() if (b - a).length > 1e-6 else Vector((1, 0, 0))
                    u2 = (c - b).normalized() if (c - b).length > 1e-6 else Vector((1, 0, 0))
                    turn = 1.0 - max(-1.0, min(1.0, u1.dot(u2)))
                    err += 0.045 * turn
                if err < best_err:
                    best_err = err
                    best_i = i
            cur.pop(best_i)
        return cur

    # Measure EXACT live sculpted glass upper arch & lower beltline directly from glass panes
    upper_pts_L = []
    lower_pts_L = []
    for nm in ('Window_FL', 'Window_RL', 'Glass_Quarter_RL'):
        ob = bpy.data.objects.get(nm)
        if ob is not None:
            pts = extract_glass_boundary_world(ob)
            if not pts:
                continue
            for p in pts:
                near_y = [q.z for q in pts if abs(q.y - p.y) < 0.06]
                z_mid_y = 0.5 * (min(near_y) + max(near_y)) if near_y else p.z
                if p.z >= z_mid_y:
                    upper_pts_L.append(p)
                else:
                    lower_pts_L.append(p)

    def sample_upper_pt(y_target, half_win=0.055):
        cand = [p for p in upper_pts_L if abs(p.y - y_target) <= half_win]
        if not cand:
            cand = [p for p in upper_pts_L if abs(p.y - y_target) <= 0.16]
        if not cand:
            return Vector((0.64, y_target, 1.32))
        return max(cand, key=lambda p: p.z)

    def sample_belt_pt(y_target, half_win=0.075):
        cand = [p for p in belt_pts_L if abs(p.y - y_target) <= half_win]
        if not cand:
            cand = [p for p in lower_pts_L if abs(p.y - y_target) <= half_win]
        if not cand:
            cand = [p for p in belt_pts_L if abs(p.y - y_target) <= 0.18]
        if not cand:
            return Vector((0.80, y_target, 1.005 + 0.036 * y_target))
        ax = sum(abs(p.x) for p in cand) / len(cand)
        az = sum(p.z for p in cand) / len(cand)
        return Vector((ax, y_target, az))

    def sample_belt_z(y_target, half_win=0.075):
        return sample_belt_pt(y_target, half_win=half_win).z

    wfl_ob = bpy.data.objects.get('Window_FL')
    p_front_bot_L = Vector((0.800, -0.838, 1.001))
    p_front_top_L = Vector((0.761, -0.838, 1.028))
    if wfl_ob is not None:
        wpts = [wfl_ob.matrix_world @ v.co for v in wfl_ob.data.vertices]
        y_min_w = min(p.y for p in wpts)
        fwd_band = [p for p in wpts if p.y <= y_min_w + 0.015]
        if fwd_band:
            p_front_bot_L = min(fwd_band, key=lambda p: p.z)
            p_front_top_L = max(fwd_band, key=lambda p: p.z)

    gq_ob = bpy.data.objects.get('Glass_Quarter_RL')
    y_sail_start = 1.275
    if gq_ob is not None:
        gq_pts = [gq_ob.matrix_world @ v.co for v in gq_ob.data.vertices]
        y_sail_start = max(p.y for p in gq_pts) - 0.005
    y_sail_tip = 1.568
    p_sail_top0 = sample_upper_pt(y_sail_start - 0.025, half_win=0.055)
    z_sail_top0 = p_sail_top0.z
    z_sail_bot0 = sample_belt_z(y_sail_start, half_win=0.065) + 0.010
    z_sail_tip = z_sail_bot0 + 0.044

    def sail_z_top(u):
        return z_sail_top0 + (z_sail_tip - z_sail_top0) * (u ** 1.26)

    def sail_z_bot(u):
        return z_sail_bot0 + (z_sail_tip - z_sail_bot0) * (u ** 1.10)

    # 2) Unified translucent Hofmeister quarter sail pane (`Glass_Sail_L/R`) on PRE-RECESS Body C-pillar,
    #    followed by full-height -18.5 mm Body C-pillar pocket recess -> ZERO LOD0/1/2 paint poke-through!
    sail_top_pts_L = []
    sail_bot_pts_L = []
    sail_tip_pt_L = (0.78, y_sail_tip, z_sail_tip)
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_sail = bmesh.new()

        def surf_pt(y, z, proud=0.0058):
            h, n, _, _ = body_bvh.ray_cast(Vector((sx * 1.8, y, z + 0.20)), Vector((-sx * 0.985, 0, -0.17)), 3.0)
            if h is not None and abs(h.x) > 0.52 and abs(h.z - z) < 0.045:
                if n.x * sx < 0:
                    n = -n
                return h + n.normalized() * proud
            loc, n, _, _ = body_bvh.find_nearest(Vector((sx * 0.72, y, z)))
            if loc is not None:
                if n.x * sx < 0:
                    n = -n
                return loc + n.normalized() * proud
            return Vector((sx * 0.72, y, z))

        n_u, n_v = 10, 4
        # Layer 1: opaque VehicleVoid backing (+3.4 mm); Layer 0: translucent VehicleGlass (+5.8 mm)
        for mat_i, proud_m, shrink in ((1, 0.0034, 0.002), (0, 0.0058, 0.0)):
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
                    pt = surf_pt(yy, zz, proud=proud_m)
                    row.append(bm_sail.verts.new(pt))
                    if side == 'L' and mat_i == 0:
                        if j == n_v and i in (1, 2, 4, 6, 8, 9):
                            sail_top_pts_L.append((abs(pt.x), pt.y, pt.z))
                        elif j == 0 and i in (2, 4, 6, 8):
                            sail_bot_pts_L.append((abs(pt.x), pt.y, pt.z))
                        elif i == n_u and j == n_v // 2:
                            sail_tip_pt_L = (abs(pt.x), pt.y, pt.z)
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
    sail_bot_pts_L.reverse()

    # Recess Body's underlying C-pillar sheet metal cleanly -18.5 mm inward across full Glass_Sail pocket
    if body is not None:
        bme = body.data; bmw = body.matrix_world; binv = bmw.inverted()
        recess_cnt = 0
        for v in bme.vertices:
            w = bmw @ v.co
            if abs(w.x) > 0.54 and (y_sail_start - 0.024) <= w.y <= (y_sail_tip + 0.020):
                u = max(0.0, min(1.0, (w.y - y_sail_start) / max(1e-4, y_sail_tip - y_sail_start)))
                zt = sail_z_top(u)
                zb = sail_z_bot(u)
                if (zb - 0.038) <= w.z <= (zt + 0.022):
                    wt_y = min(1.0, (w.y - (y_sail_start - 0.024)) / 0.030, ((y_sail_tip + 0.020) - w.y) / 0.034)
                    wt_z = min(1.0, (w.z - (zb - 0.038)) / 0.030, ((zt + 0.022) - w.z) / 0.018)
                    wt = max(0.0, min(1.0, wt_y)) * max(0.0, min(1.0, wt_z))
                    if wt > 1e-4:
                        sx_v = 1.0 if w.x >= 0 else -1.0
                        w.x -= sx_v * (0.0185 * wt)
                        w.z -= 0.0060 * wt
                        v.co = binv @ w
                        recess_cnt += 1
        bme.update()
        CP.apply_class_a_normals(body, crease_deg=32.0)
        print(f'C_PILLAR_POCKET: recessed {recess_cnt} Body C-pillar vertices behind Glass_Sail_L/R (ZERO LOD1/2 poke!)')

    # 3) Single Unbroken Bright-Chrome Stamped Hofmeister DLO Ribbon (`DLO_HofmeisterChrome`, <=160t -> LOD1-immune!)
    bm_dlo = bmesh.new()
    top_ys = [
        -0.78, -0.71, -0.62, -0.50, -0.36, -0.20, -0.02, 0.16, 0.36,
        0.56, 0.76, 0.94, 1.08, 1.19, y_sail_start,
    ]
    top_pts_L = [sample_upper_pt(y, half_win=0.045) for y in top_ys]
    top_zs = [p.z for p in top_pts_L]
    top_xs = [abs(p.x) for p in top_pts_L]
    for _ in range(2):
        sm_z = top_zs[:]
        sm_x = top_xs[:]
        for i in range(1, len(top_zs) - 1):
            sm_z[i] = 0.25 * top_zs[i - 1] + 0.50 * top_zs[i] + 0.25 * top_zs[i + 1]
            sm_x[i] = 0.25 * top_xs[i - 1] + 0.50 * top_xs[i] + 0.25 * top_xs[i + 1]
        top_zs, top_xs = sm_z, sm_x

    bot_ys = [1.10, 0.86, 0.58, 0.26, -0.06, -0.38, -0.66, -0.78]
    bot_pts_L = [sample_belt_pt(y) for y in bot_ys]
    bot_zs = [p.z + 0.011 for p in bot_pts_L]
    bot_xs = [abs(p.x) for p in bot_pts_L]
    for _ in range(2):
        sm_z = bot_zs[:]
        sm_x = bot_xs[:]
        for i in range(1, len(bot_zs) - 1):
            sm_z[i] = 0.25 * bot_zs[i - 1] + 0.50 * bot_zs[i] + 0.25 * bot_zs[i + 1]
            sm_x[i] = 0.25 * bot_xs[i - 1] + 0.50 * bot_xs[i] + 0.25 * bot_xs[i + 1]
        bot_zs, bot_xs = sm_z, sm_x

    dlo_xyz_loop = (
        [(abs(p_front_bot_L.x), p_front_bot_L.y, p_front_bot_L.z)]
        + [(abs(p_front_top_L.x), p_front_top_L.y, p_front_top_L.z)]
        + list(zip(top_xs, top_ys, top_zs))
        + sail_top_pts_L
        + [sail_tip_pt_L]
        + sail_bot_pts_L
        + list(zip(bot_xs, bot_ys, bot_zs))
    )

    dlo_proj_objs = [bpy.data.objects.get(n) for n in (
        'Body', 'Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR',
        'Window_FL', 'Window_FR', 'Window_RL', 'Window_RR',
        'Glass_Quarter_RL', 'Glass_Quarter_RR', 'Glass_Sail_L', 'Glass_Sail_R',
    )]
    dlo_bvh = build_body_bvh([o for o in dlo_proj_objs if o is not None])

    max_proj_err = 0.0
    for sx in (-1.0, 1.0):
        pts_c, nrms_c = [], []
        for x_seed, yy, zz in dlo_xyz_loop:
            seed = Vector((sx * x_seed, yy, zz))
            loc, n, _, dist = dlo_bvh.find_nearest(seed)
            if loc is not None:
                if n.x * sx < 0:
                    n = -n
                n = n.normalized()
                loc_p = Vector((loc.x, yy, loc.z)) + n * 0.0028
                pts_c.append(loc_p)
                nrms_c.append(n)
                max_proj_err = max(max_proj_err, dist)
        m_p = len(pts_c)
        if m_p < 4:
            continue
        outer_v, inner_v = [], []
        half_w = 0.0054  # crisp jewel-bright 10.8 mm executive chrome DLO molding!
        for i in range(m_p):
            p_prev = pts_c[(i - 1) % m_p]
            p_cur = pts_c[i]
            p_next = pts_c[(i + 1) % m_p]
            tan = (p_next - p_prev)
            tan.x = 0.0
            if tan.length < 1e-6:
                tan = Vector((0.0, 1.0, 0.0))
            tan.normalize()
            out_yz = Vector((0.0, -tan.z, tan.y)).normalized()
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

    print(f'DLO_CHROME: built LOD1-immune bright-chrome Hofmeister ribbon ({len(bm_dlo.faces)*2} tris total, max seed dist={max_proj_err*1000:.1f} mm)')
    bmesh.ops.remove_doubles(bm_dlo, verts=bm_dlo.verts, dist=1e-5)
    CP.create_mesh_obj('DLO_HofmeisterChrome', bm_dlo, [mats['chrome']], smooth_angle_deg=42.0)

    # 3b) Rebuild ALL 8 window rubber `_Seal` frames IN-PLACE under build_lods.py LOD1 caps (`<=24t` side, `<=32t` front/rear)
    for win_nm, seal_nm, mode, max_segs, drop_rear_bar in (
        ('Window_FL',        'Window_FL_Seal',        'side_L', 12, False),
        ('Window_FR',        'Window_FR_Seal',        'side_R', 12, False),
        ('Window_RL',        'Window_RL_Seal',        'side_L', 12, False),
        ('Window_RR',        'Window_RR_Seal',        'side_R', 12, False),
        ('Glass_Quarter_RL', 'Glass_Quarter_RL_Seal', 'side_L', 10, True),
        ('Glass_Quarter_RR', 'Glass_Quarter_RR_Seal', 'side_R', 10, True),
        ('Windscreen',       'Windscreen_Seal',       'front',  16, False),
        ('RearWindow',       'RearWindow_Seal',       'rear',   16, False),
    ):
        w_ob = bpy.data.objects.get(win_nm)
        s_ob = bpy.data.objects.get(seal_nm)
        if w_ob is None or s_ob is None or w_ob.type != 'MESH' or s_ob.type != 'MESH':
            continue
        raw_pts = extract_glass_boundary_world(w_ob)
        if len(raw_pts) < 4:
            continue
        sampled = simplify_closed_loop_corners(raw_pts, max_segs)
        cen = sum(sampled, Vector((0, 0, 0))) / len(sampled)
        inv_s = s_ob.matrix_world.inverted()
        bm_s = bmesh.new()
        in_vs, out_vs = [], []
        n_seg = len(sampled)
        for p in sampled:
            if mode.startswith('side'):
                sx_w = 1.0 if mode == 'side_L' else -1.0
                d_out = Vector((0.0, p.y - cen.y, p.z - cen.z))
                if d_out.length < 1e-5:
                    d_out = Vector((0, 0, 1))
                d_out.normalize()
                p_base = p + Vector((sx_w * 0.0018, 0.0, 0.0))
                w_in, w_out = 0.0024, 0.0048
            else:
                d_out = (p - cen)
                d_out.y = 0.0
                if d_out.length < 1e-5:
                    d_out = Vector((0, 0, 1))
                d_out.normalize()
                n_lift = Vector((0.0, -0.0018 if mode == 'front' else 0.0018, 0.0018))
                p_base = p + n_lift
                w_in, w_out = 0.0050, 0.0060
            in_vs.append(bm_s.verts.new(inv_s @ (p_base - d_out * w_in)))
            out_vs.append(bm_s.verts.new(inv_s @ (p_base + d_out * w_out)))
        for k in range(n_seg):
            k2 = (k + 1) % n_seg
            if drop_rear_bar and 0.5 * (sampled[k].y + sampled[k2].y) > 1.242:
                continue
            try:
                f = bm_s.faces.new((in_vs[k], out_vs[k], out_vs[k2], in_vs[k2]))
                f.material_index = 0
                f.smooth = False
            except ValueError:
                pass
        bmesh.ops.recalc_face_normals(bm_s, faces=bm_s.faces)
        bm_s.to_mesh(s_ob.data)
        bm_s.free()
        s_ob.data.materials.clear()
        s_ob.data.materials.append(mats['trim_black'])
        s_ob.data.update()

    # 4) Windshield Ceramic Dark Frit Perimeter & Top-Center ADAS Rain-Sensor Trapezoid
    ws = bpy.data.objects.get('Windscreen')
    if ws is not None:
        ws_bvh = CP.obj_bvh_local(ws)
        mw = ws.matrix_world
        inv = mw.inverted()
        bb = [mw @ Vector(c) for c in ws.bound_box]
        y_top = max(p.y for p in bb)
        z_top = max(p.z for p in bb)
        bm_f = bmesh.new()
        frit_rows = []
        for dy_f, hw_f in ((0.008, 0.115), (0.048, 0.105), (0.095, 0.078), (0.118, 0.058)):
            row = []
            yy = y_top - dy_f
            for k in range(7):
                xx = -hw_f + 2.0 * hw_f * (k / 6.0)
                h, _, _, _ = ws_bvh.ray_cast(inv @ Vector((xx, yy, z_top + 0.5)), (inv.to_3x3() @ Vector((0, 0, -1))).normalized(), 1.2)
                if h is not None:
                    row.append(bm_f.verts.new((mw @ h) + Vector((0, 0.003, -0.003))))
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
# 2. Executive Luxury Front Fascia: Multi-Slat Chrome Hex Grille + Chrome-Framed
#    Corner Air Intakes + Continuous Slender Chrome Lower Bumper Accent Blade
# ---------------------------------------------------------------------------

def build_luxe_front_fascia(body_bvh, mats):
    """Build the refined executive front fascia matched to `ref_sedanluxe_front34.jpg`:
      - Smooth-cornered 3D bright-chrome hexagonal surround + 7 slender horizontal bright-chrome
        louver slats over deep matte `VehicleVoid` + flush upper-outer grille-to-headlamp seal.
      - Subtle sculpted 3D bright-chrome vertical diamond crest (`Badge_0` tucked cleanly aft).
      - Chrome-framed lower corner air-intake bezels (raycasted flush into `Body`, inward pocket
        walls tucked behind dark inner sleeve -> ZERO L-bracket, ZERO paint sliver!).
      - Slender continuous bright-chrome lower bumper accent blade sweeping across the lower chin
        connecting both corner intake frames beneath `PlateFront` (NO black track splitter/canards!).
    """
    CP.remove_by_prefix((
        'Grille_Front_Grille', 'Intake_Front_L_Grille', 'Intake_Front_R_Grille', 'Intake_Lower_Grille',
        'GrilleBar', 'LuxeGrilleBar', 'GrilleTopChrome', 'GrilleBaseChrome', 'FrontLipChrome', 'IntakeCChrome',
        'Grille_Front_Assembly', 'Intake_Front_L_Assembly', 'Intake_Front_R_Assembly',
        'Intake_Lower_Assembly', 'BumperFront_Cheek_', 'PlateFront_Frame',
    ))

    for hname in ('Grille_Front_Housing', 'Intake_Front_L_Housing', 'Intake_Front_R_Housing', 'Intake_Lower_Housing'):
        ob = bpy.data.objects.get(hname)
        if ob is not None:
            ob.data.materials.clear()
            ob.data.materials.append(mats['void'])

    def hex_half_w(z):
        # Refined wide luxury hexagonal grille silhouette matching `ref_sedanluxe_front34.jpg`
        if z >= 0.640:
            t = min(1.0, (z - 0.640) / 0.072)
            return 0.518 - 0.054 * t
        else:
            t = max(0.0, min(1.0, (0.640 - z) / 0.126))
            return 0.518 - 0.132 * (t ** 1.05)

    def grille_surf_y(x, z):
        return -2.426 + 0.168 * (x * x) + 0.140 * max(0.0, z - 0.56)

    # Repaint Body's recessed hex grille interior faces to VehicleVoid (zero champagne paint peeking!)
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
            if c.y < -2.26 and 0.506 < c.z < 0.720 and abs(c.x) < hex_half_w(c.z) + 0.004:
                p.material_index = void_idx
        body.data.update()

    # ---- A. Bright-Chrome Multi-Slat Hexagonal Luxury Grille (`Grille_Front_Assembly`) ----
    bm_g = bmesh.new()
    # Mats: 0=VehicleVoid, 1=VehicleTrimGloss (dark collar, louver backing & corner bridge),
    #       2=VehicleChrome (hex surround, 7 horizontal louver fronts, wingtips & diamond crest rim),
    #       3=VehicleAlloy (satin brushed diamond crest inner face)
    z_bot_g, z_top_g = 0.514, 0.714

    # 1) Deep recessed matte VehicleVoid optical backing (+28 mm aft of slats)
    back_rows = []
    for rz in range(9):
        zz = z_bot_g + (z_top_g - z_bot_g) * (rz / 8.0)
        hw = hex_half_w(zz) + 0.005
        row = [bm_g.verts.new(((-hw + 2.0 * hw * (k / 10.0)), grille_surf_y(-hw + 2.0 * hw * (k / 10.0), zz) + 0.028, zz)) for k in range(11)]
        back_rows.append(row)
    for ra, rb in zip(back_rows, back_rows[1:]):
        for k in range(len(ra) - 1):
            f = bm_g.faces.new((ra[k], ra[k + 1], rb[k + 1], rb[k]))
            f.material_index = 0
            f.smooth = True

    # 2) 7 Crisp Slender Horizontal Bright-Chrome Luxury Louver Slats (`ref_sedanluxe_front34.jpg`!)
    for slat_i in range(7):
        sz = z_bot_g + 0.017 + (z_top_g - z_bot_g - 0.034) * (slat_i / 6.0)
        hw = hex_half_w(sz) - 0.006
        bar_rings = []
        ch_rings = []
        for k in range(15):
            xx = -hw + 2.0 * hw * (k / 14.0)
            yf = grille_surf_y(xx, sz) + 0.0035
            bar_rings.append([
                Vector((xx, yf,         sz + 0.0028)),
                Vector((xx, yf + 0.024, sz + 0.0018)),
                Vector((xx, yf + 0.024, sz - 0.0018)),
                Vector((xx, yf,         sz - 0.0028)),
            ])
            ch_rings.append([
                Vector((xx, yf - 0.0028, sz + 0.0019)),
                Vector((xx, yf + 0.0012, sz + 0.0022)),
                Vector((xx, yf + 0.0012, sz - 0.0022)),
                Vector((xx, yf - 0.0028, sz - 0.0019)),
            ])
        CP.add_loft(bm_g, bar_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=True)
        CP.add_loft(bm_g, ch_rings, mat_idx=2, cap_start=True, cap_end=True, smooth=True)

    # 3) Smooth-Cornered 3D Bright-Chrome Hexagonal Surround + Recessed Gloss-Black Sealing Collar
    corners_hex = [
        (-0.464, z_top_g), (0.464, z_top_g),
        (0.520,  0.640),   (0.386, z_bot_g),
        (-0.386, z_bot_g), (-0.520, 0.640),
    ]
    hex_pts_2d = rounded_poly_2d(corners_hex, fillet=0.036, arc_steps=6, edge_steps=6)
    hex_pts_3d = [Vector((xx, grille_surf_y(xx, zz) - 0.0045, zz)) for xx, zz in hex_pts_2d]
    collar_front = [Vector((xx * 1.024, grille_surf_y(xx, zz) + 0.000, zz + (0.006 if zz > 0.695 else 0.0))) for xx, zz in hex_pts_2d[:-1]]
    collar_back = [Vector((xx * 0.995, grille_surf_y(xx, zz) + 0.036, zz + (0.004 if zz > 0.695 else 0.0))) for xx, zz in hex_pts_2d[:-1]]
    c_f_v = [bm_g.verts.new(p) for p in collar_front]
    c_b_v = [bm_g.verts.new(p) for p in collar_back]
    m_c = len(c_f_v)
    for k in range(m_c):
        k2 = (k + 1) % m_c
        f = bm_g.faces.new((c_f_v[k], c_f_v[k2], c_b_v[k2], c_b_v[k]))
        f.material_index = 1
        f.smooth = True
    # Jewel-bright executive chrome hexagonal grille surround!
    CP.add_tube_along_curve(bm_g, hex_pts_3d, 0.0108, segs=10, mat_idx=2, cap_ends=False, aspect=(0.82, 1.38))

    # 4) Elegant Chrome Upper Grille Wingtips + Flush Upper-Outer Corner Seal Bridging into Headlamps!
    for side_w, sx in (('L', 1.0), ('R', -1.0)):
        hl = bpy.data.objects.get(f'Lamp_Head_{side_w}')
        hl_z_bot = 0.665
        if hl is not None:
            hbb = [hl.matrix_world @ Vector(c) for c in hl.bound_box]
            hl_z_bot = min(p.z for p in hbb) - 0.001
        wing_pts = []
        for k in range(10):
            u = k / 9.0
            ax = 0.484 + 0.205 * u
            zz = 0.674 + (hl_z_bot - 0.674) * (u ** 0.55) + 0.012 * (u ** 1.4)
            yy = grille_surf_y(ax, zz) - 0.002 + 0.022 * (u ** 1.35)
            wing_pts.append(Vector((sx * ax, yy, zz)))
        CP.add_tube_along_curve(bm_g, wing_pts, [0.0080 - 0.0060 * (k / 9.0) for k in range(10)], segs=8, mat_idx=2, aspect=(0.82, 1.25))
        # Flush recessed dark corner bridge sealing the upper-outer grille-to-headlamp triangular notch 100% watertight!
        cb_rings = []
        for ax_c in (0.435, 0.478, 0.528):
            yf_c = grille_surf_y(ax_c, 0.714) + 0.004
            cb_rings.append([
                Vector((sx * ax_c, yf_c,         0.728)),
                Vector((sx * ax_c, yf_c + 0.042, 0.728)),
                Vector((sx * ax_c, yf_c + 0.042, 0.672)),
                Vector((sx * ax_c, yf_c,         0.672)),
            ])
        CP.add_loft(bm_g, cb_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=False)

    # 5) Subtle Sculpted 3D Bright-Chrome Vertical Diamond Crest (`ref_sedanluxe_front34.jpg`!)
    ez = 0.614
    ey = grille_surf_y(0.0, ez) - 0.0055
    for mat_i, sc, dy_off, thick in ((1, 1.15, 0.005, 0.018), (2, 1.00, -0.001, 0.011), (3, 0.78, -0.0045, 0.006)):
        d_f = [
            Vector((0.0,         ey + dy_off, ez + 0.056 * sc)),
            Vector((0.039 * sc,  ey + dy_off + 0.0025, ez)),
            Vector((0.0,         ey + dy_off, ez - 0.056 * sc)),
            Vector((-0.039 * sc, ey + dy_off + 0.0025, ez)),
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

    # Tuck thin-Z Badge_0 cleanly IN WORLD SPACE behind opaque grille backing (zero z-fighting!)
    b0 = bpy.data.objects.get('Badge_0')
    if b0 is not None:
        mw_b0 = b0.matrix_world.copy()
        mw_b0.translation.y += 0.045
        mw_b0.translation.z -= 0.045
        b0.matrix_world = mw_b0
        for p in b0.data.polygons:
            p.use_smooth = False

    # ---- B. Chrome-Framed Luxury Corner Air-Intake Bezels (`Intake_Front_L/R_Assembly`) ----
    # Tuck Body's strictly inward-facing corner-intake recess return walls cleanly outboard & aft behind black sleeve!
    if body is not None:
        bme = body.data; bmw = body.matrix_world; binv = bmw.inverted(); brot = bmw.to_3x3()
        mnames = [m.name if m else '' for m in bme.materials]
        pidx = mnames.index('VehiclePaint') if 'VehiclePaint' in mnames else -1
        inward_wall_vs, ext_cheek_vs = set(), set()
        for p in bme.polygons:
            if p.material_index != pidx:
                continue
            c = bmw @ p.center
            if 0.55 < abs(c.x) < 0.90 and c.y < -2.12 and 0.23 < c.z < 0.50:
                sx_p = 1.0 if c.x >= 0 else -1.0
                n = (brot @ p.normal).normalized()
                if n.x * sx_p < -0.25:
                    inward_wall_vs.update(p.vertices)
                elif n.x * sx_p > 0.20 or n.y < -0.55:
                    ext_cheek_vs.update(p.vertices)
        tucked_in = 0
        for vi in (inward_wall_vs - ext_cheek_vs):
            w = bmw @ bme.vertices[vi].co
            sx_v = 1.0 if w.x >= 0 else -1.0
            w.x += sx_v * 0.020
            w.y += 0.024
            bme.vertices[vi].co = binv @ w
            tucked_in += 1
        if tucked_in:
            bme.update()
            CP.apply_class_a_normals(body, crease_deg=32.0)
            print(f'INTAKE_POCKET: tucked {tucked_in} strictly inward-facing Body intake return verts behind black sleeve')

    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_ck = bmesh.new()
        # Mats: 0=VehicleTrimGloss, 1=VehicleTrimSatin, 2=VehicleVoid, 3=VehicleChrome (luxury C-frame!)
        # Exact sculpted Body corner intake cutout contour (probed directly on sculpted Body:
        # inner edge z=[0.272, 0.402] sweeping smoothly UP to outer corner z=[0.278, 0.458]!)
        ix_in, ix_out, iz_lo, iz_hi = 0.618, 0.848, 0.272, 0.456
        cx_m = 0.5 * (ix_in + ix_out)
        cz_m = 0.5 * (iz_lo + 0.428)

        def cheek_surf_y(ax, zz):
            h_f, _, _, _ = body_bvh.ray_cast(Vector((sx * ax, -3.5, zz)), Vector((0, 1, 0)), 2.0)
            if h_f is not None and h_f.y < -2.18:
                return h_f.y
            return -2.416 + 0.165 * (ax * ax) + 0.056 * (max(0.0, ax - 0.56) ** 1.35)

        c_pts = [
            (0.620, 0.272),
            (0.838, 0.278),
            (0.848, 0.452),
            (0.822, 0.458),
            (0.622, 0.402),
            (0.616, 0.292),
        ]
        bez_2d = rounded_poly_2d(c_pts, fillet=0.020, arc_steps=4, edge_steps=4)
        ring_outer, ring_crown, ring_inner, ring_deep = [], [], [], []
        raw_ys = []
        for ax, zz in bez_2d[:-1]:
            dx_c, dz_c = ax - cx_m, zz - cz_m
            raw_ys.append(cheek_surf_y(cx_m + dx_c * 1.12, cz_m + dz_c * 1.12))
        sm_ys = raw_ys[:]
        n_b = len(sm_ys)
        for _ in range(3):
            tmp = sm_ys[:]
            for k in range(n_b):
                sm_ys[k] = 0.25 * tmp[(k - 1) % n_b] + 0.50 * tmp[k] + 0.25 * tmp[(k + 1) % n_b]

        for k, (ax, zz) in enumerate(bez_2d[:-1]):
            yf = sm_ys[k]
            dx_c, dz_c = ax - cx_m, zz - cz_m
            ring_outer.append(Vector((sx * (cx_m + dx_c * 1.07), yf + 0.014, cz_m + dz_c * 1.06)))
            ring_crown.append(Vector((sx * (cx_m + dx_c * 1.00), yf + 0.001, cz_m + dz_c * 1.00)))
            ring_inner.append(Vector((sx * (cx_m + dx_c * 0.95), yf + 0.012, cz_m + dz_c * 0.94)))
            ring_deep.append( Vector((sx * (cx_m + dx_c * 0.91), yf + 0.056, cz_m + dz_c * 0.90)))
        CP.add_loft(bm_ck, [ring_outer, ring_crown, ring_inner], mat_idx=0, cap_start=False, cap_end=False, smooth=True)
        CP.add_loft(bm_ck, [ring_inner, ring_deep], mat_idx=2, cap_start=False, cap_end=False, smooth=False)
        sleeve_front = [Vector((sx * (cx_m + (ax - cx_m) * 1.02), sm_ys[k] + 0.004, cz_m + (zz - cz_m) * 1.01)) for k, (ax, zz) in enumerate(bez_2d[:-1])]
        sleeve_back  = [Vector((sx * (cx_m + (ax - cx_m) * 1.02), sm_ys[k] + 0.058, cz_m + (zz - cz_m) * 1.01)) for k, (ax, zz) in enumerate(bez_2d[:-1])]
        CP.add_loft(bm_ck, [sleeve_front, sleeve_back], mat_idx=2, cap_start=False, cap_end=False, smooth=False)

        vc_back = bm_ck.verts.new((sx * cx_m, sum(sm_ys) / n_b + 0.054, cz_m))
        d_verts = [bm_ck.verts.new(p) for p in ring_deep]
        for k in range(len(d_verts)):
            k2 = (k + 1) % len(d_verts)
            f = bm_ck.faces.new((d_verts[k], d_verts[k2], vc_back) if sx > 0 else (d_verts[k2], d_verts[k], vc_back))
            f.material_index = 2
            f.smooth = False

        # Sleek bright-chrome luxury C-frame bezel hugging EXACTLY along `ring_crown` (bottom -> outer -> upswept top rim!)
        # Drops ONLY the short inner vertical edge (ax < 0.630 and 0.288 < zz < 0.390) so the C opens gracefully inward!
        c_indices = [
            k for k, (ax, zz) in enumerate(bez_2d[:-1])
            if not (ax < 0.630 and 0.288 < zz < 0.390)
        ]
        if len(c_indices) >= 4:
            split_pos = 0
            for idx_i in range(len(c_indices)):
                cur_k = c_indices[idx_i]
                nxt_k = c_indices[(idx_i + 1) % len(c_indices)]
                if (nxt_k - cur_k) % n_b > 1:
                    split_pos = (idx_i + 1) % len(c_indices)
                    break
            c_ordered = c_indices[split_pos:] + c_indices[:split_pos]
            ch_curve_3d = []
            for k in c_ordered:
                ax, zz = bez_2d[k]
                yf = sm_ys[k]
                # Seat 3.0 mm proud of the exact sculpted bumper cutout lip -> 100% flush unbroken chrome C-frame!
                ch_curve_3d.append(Vector((sx * ax, yf - 0.0030, zz)))
            CP.add_tube_along_curve(bm_ck, ch_curve_3d, 0.0064, segs=8, mat_idx=3, cap_ends=True, aspect=(0.76, 1.30))

        # 2 understated recessed satin-dark horizontal louver blades cleanly inside the sloped opening (`z = 0.320, 0.365`)
        for wz in (0.318, 0.366):
            w_rings = []
            for k in range(7):
                u = k / 6.0
                ax = 0.632 + (0.824 - 0.632) * u
                yf = cheek_surf_y(ax, wz) + 0.016
                w_rings.append([
                    Vector((sx * ax, yf,         wz + 0.0038)),
                    Vector((sx * ax, yf + 0.030, wz + 0.0022)),
                    Vector((sx * ax, yf + 0.030, wz - 0.0022)),
                    Vector((sx * ax, yf,         wz - 0.0038)),
                ])
            CP.add_loft(bm_ck, w_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=True)

        # Strictly clamp outer intake collar vertices safely inboard of Body outer cheek silhouette!
        for v in bm_ck.verts:
            if abs(v.co.x) > 0.74:
                h_ck, _, _, _ = body_bvh.ray_cast(Vector((sx * 2.0, v.co.y, v.co.z)), Vector((-sx, 0, 0)), 3.0)
                if h_ck is not None and abs(v.co.x) > abs(h_ck.x) - 0.0035:
                    v.co.x = sx * (abs(h_ck.x) - 0.0035)

        bmesh.ops.remove_doubles(bm_ck, verts=bm_ck.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_ck, faces=bm_ck.faces)
        CP.create_mesh_obj(
            f'Intake_Front_{side}_Assembly', bm_ck,
            [mats['trim_gloss'], mats['trim_satin'], mats['void'], mats['chrome']],
            smooth_angle_deg=38.0
        )

    # ---- C. Lower Center Satin Slats + Slender Continuous Bright-Chrome Lower Bumper Accent Blade (`Intake_Lower_Assembly`) ----
    # Matches `ref_sedanluxe_front34.jpg`: sleek continuous bright-chrome horizontal chin accent connecting
    # both lower corner C-bezels smoothly under PlateFront (NO aggressive black track splitter or winglets!)
    bm_low = bmesh.new()
    # Mats: 0=VehicleVoid, 1=VehicleTrimSatin, 2=VehicleChrome
    for sz in (0.262, 0.288, 0.312):
        rings_l = []
        for i in range(15):
            xx = -0.60 + 1.20 * (i / 14.0)
            yf = -2.412 + 0.145 * (xx * xx) + 0.015
            rings_l.append([
                Vector((xx, yf,         sz + 0.0038)),
                Vector((xx, yf + 0.028, sz + 0.0024)),
                Vector((xx, yf + 0.028, sz - 0.0024)),
                Vector((xx, yf,         sz - 0.0038)),
            ])
        CP.add_loft(bm_low, rings_l, mat_idx=1, cap_start=True, cap_end=True, smooth=True)

    # Continuous slender bright-chrome lower front chin blade bridging seamlessly into both corner C-bezels!
    blade_pts = []
    for i in range(25):
        t = -1.0 + 2.0 * (i / 24.0)
        xx = t * 0.640
        ax = abs(xx)
        # Smoothly rises at outer ends (|x|=0.50..0.64) to kiss the lower-inner corner of the corner intake C-bezels (z~0.272)!
        z_rise = 0.028 * (max(0.0, (ax - 0.44) / 0.20) ** 1.45)
        zz = 0.244 + z_rise
        yf = -2.416 + 0.162 * (xx * xx) - 0.0025
        blade_pts.append(Vector((xx, yf, zz)))
    CP.add_tube_along_curve(bm_low, blade_pts, 0.0058, segs=8, mat_idx=2, cap_ends=True, aspect=(0.75, 1.35))

    bmesh.ops.remove_doubles(bm_low, verts=bm_low.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_low, faces=bm_low.faces)
    CP.create_mesh_obj('Intake_Lower_Assembly', bm_low, [mats['void'], mats['trim_satin'], mats['chrome']], smooth_angle_deg=35.0)

    # ---- D. Repaint Old Euro Black Plate-Pad to VehiclePaint + Reseat PlateFront cleanly below Hex Grille ----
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
# 3. Sleek Executive Bright-Chrome Lower Rocker Sill Spear (Door-Mounted!)
# ---------------------------------------------------------------------------

def build_luxe_chrome_sill_spear(mats):
    """Build ONE sleek continuous horizontal bright-chrome lower rocker sill trim spear matching
    `ref_sedanluxe_front34.jpg` & `ref_sedanluxe_side.jpg` (split cleanly at the door shutline and
    parented to `Door_FL/FR/RL/RR` so opening doors carry their own chrome trim cleanly!).
    """
    CP.remove_by_prefix(('SillChrome_', 'LuxeChromeStrip_'))
    specs = (
        ('FL',  1.0, 'Door_FL', 'Panel_FL', -0.968,  0.156, True,  False),
        ('FR', -1.0, 'Door_FR', 'Panel_FR', -0.968,  0.156, True,  False),
        ('RL',  1.0, 'Door_RL', 'Panel_RL',  0.204,  0.925, False, True),
        ('RR', -1.0, 'Door_RR', 'Panel_RR',  0.204,  0.925, False, True),
    )
    for code, sx, door_nm, panel_nm, y0, y1, taper_start, taper_end in specs:
        door_piv = bpy.data.objects.get(door_nm)
        panel_ob = bpy.data.objects.get(panel_nm)
        if door_piv is None or panel_ob is None:
            continue
        pbvh = build_body_bvh([panel_ob])
        bm = bmesh.new()
        rings = []
        n_y = 14
        zc = 0.336  # sits crisply along the lower door rocker crease just above Panel Z_min (0.322)
        for i in range(n_y + 1):
            u = i / n_y
            yy = y0 + (y1 - y0) * u
            h, _, _, _ = pbvh.ray_cast(Vector((sx * 2.0, yy, zc)), Vector((-sx, 0, 0)), 3.0)
            xs = abs(h.x) if (h is not None and abs(h.x) > 0.78) else 0.892
            env = 1.0
            if taper_start and u < 0.08:
                env = min(env, 0.25 + 0.75 * (u / 0.08))
            if taper_end and u > 0.86:
                env = min(env, 0.20 + 0.80 * ((1.0 - u) / 0.14))
            hh = 0.0056 * env
            proud = 0.0038 * env
            rings.append([
                Vector((sx * (xs - 0.0035), yy, zc + hh)),
                Vector((sx * (xs + proud),  yy, zc + hh * 0.58)),
                Vector((sx * (xs + proud),  yy, zc - hh * 0.58)),
                Vector((sx * (xs - 0.0035), yy, zc - hh)),
            ])
        CP.add_loft(bm, rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        CP.create_mesh_obj(
            f'SillChrome_{code}', bm, [mats['chrome']],
            parent=door_piv, local_space=False, smooth_angle_deg=35.0
        )


# ---------------------------------------------------------------------------
# 4. Smooth Executive Rear Fascia: Full-Width Chrome Trunk Garnish, Body-Color
#    Plate Cove, Clean Valence + Chrome Bar, Twin Trapezoidal Chrome Exhausts
# ---------------------------------------------------------------------------

def build_luxe_rear_fascia(body_bvh, trunk_pivot, mats):
    """Build the refined executive luxury rear fascia matching `ref_sedanluxe_rear34.jpg`:
      - SMOOTH executive trunk lid (NO sport lip spoiler!).
      - Full-width horizontal bright-chrome trunk garnish bar (`Trunk_EmblemAndTrim` on `Trunk` +
        matched outer taillamp-brow chrome tips `RearChrome_GarnishOuter` on `Body`) bridging the
        dark-smoked crystal ruby OLED taillights + subtle 3D bright-chrome vertical diamond crest.
      - Body-color spacious trapezoidal rear plate cove (`Plate_Rear_Housing` in `VehiclePaint`,
        `Z[0.520, 0.758]`) nesting `PlateRear` (exact 3.55 mm proud), mitered frame & overhead lamps.
      - Clean gloss-black executive lower valence (`RearDiffuser_Assembly`, NO track diffuser fins!)
        topped by a continuous horizontal bright-chrome accent bar + slim flush ruby reflectors.
      - Twin wide integrated beveled bright-chrome trapezoidal exhaust finishers (`Exhaust_L/R_Tip`,
        preserved on LOD0/1/2!) framing deep soot-black bores.
    """
    CP.remove_by_prefix((
        'ExhaustChrome', 'DiffuserChrome', 'RearBumperChrome', 'RearDiffuser_Assembly',
        'Exhaust_L_Tip', 'Exhaust_R_Tip', 'Exhaust_L_Housing', 'Exhaust_R_Housing',
        'LuxeChromeTrunk', 'RearChrome_GarnishOuter', 'DeckSpoiler',
        'Trunk_EmblemAndTrim', 'Trunk_LipSpoiler', 'PlateRear_Frame', 'PlateRear_Lamps',
        'RearReflector_Bezels',
    ))

    def rear_y(x, z):
        h, _, _, _ = body_bvh.ray_cast(Vector((x, 3.5, z)), Vector((0, -1, 0)), 2.5)
        if h is not None:
            return h.y
        return 2.340 - 0.16 * (x * x)

    # ---- A. Clean Gloss-Black Executive Rear Lower Valence + Full-Width Horizontal Chrome Strip ----
    bm_d = bmesh.new()
    # Mats: 0=VehicleTrimGloss (smooth executive rear lower valence — NO vertical track fins!),
    #       1=VehicleChrome (continuous horizontal luxury lower valence chrome accent strip!),
    #       2=VehicleVoid (dark recessed exhaust tunnel backing behind twin trapezoidal finishers)
    n_x = 38
    val_rings = []
    for i in range(n_x + 1):
        t = -1.0 + 2.0 * (i / n_x)
        xx = t * 0.740
        ax = abs(xx)
        # Clean wide arched pockets framing twin integrated trapezoidal chrome exhaust finishers (|x| in [0.388, 0.675])
        ex_env = 0.0
        if 0.388 < ax < 0.675:
            e_in = min(1.0, (ax - 0.388) / 0.022)
            e_out = min(1.0, (0.675 - ax) / 0.024)
            ex_env = e_in * e_out
        outer_t = max(0.0, (ax - 0.61) / 0.130)
        outer_lift = 0.072 * (outer_t ** 1.35)
        z_top_in = 0.362
        z_top_face = 0.354
        z_bot_solid = min(0.344, 0.258 + outer_lift)
        z_bot = z_bot_solid + (0.318 - z_bot_solid) * ex_env
        z_mid = (z_top_face + z_bot) * 0.5
        y_top_in = rear_y(xx, z_top_in) - 0.014
        y_top_face = rear_y(xx, z_top_face) + 0.008
        y_mid = rear_y(xx, z_mid) + 0.010 * (1.0 - 0.60 * ex_env)
        y_bot = rear_y(xx, z_bot) - 0.002 - 0.012 * outer_t
        val_rings.append([
            Vector((xx, y_top_in,      z_top_in)),
            Vector((xx, y_top_face,    z_top_face)),
            Vector((xx, y_mid,         z_mid)),
            Vector((xx, y_bot,         z_bot)),
            Vector((xx, y_bot - 0.064, z_bot)),
        ])
    CP.add_loft(bm_d, val_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)

    # Full-width slender horizontal bright-chrome luxury accent strip crowning the rear valence (`ref_sedanluxe_rear34.jpg`!)
    brow_pts = []
    for i in range(25):
        t = -1.0 + 2.0 * (i / 24.0)
        xx = t * 0.725
        zz = 0.354 + 0.007 * (abs(t) ** 2.2)
        yy = rear_y(xx, zz) + 0.0115
        brow_pts.append(Vector((xx, yy, zz)))
    CP.add_tube_along_curve(bm_d, brow_pts, 0.0052, segs=8, mat_idx=1, cap_ends=True, aspect=(0.75, 1.32))

    # Matte pitch-black VehicleVoid exhaust pocket backing behind each integrated trapezoidal finisher
    for sx in (-1.0, 1.0):
        t_rings = []
        for k in range(5):
            ax = 0.415 + (0.660 - 0.415) * (k / 4.0)
            yb = rear_y(sx * ax, 0.284) - 0.045
            t_rings.append([
                Vector((sx * ax, yb + 0.036, 0.324)),
                Vector((sx * ax, yb,         0.324)),
                Vector((sx * ax, yb,         0.252)),
                Vector((sx * ax, yb - 0.038, 0.252)),
                Vector((sx * ax, yb - 0.038, 0.336)),
            ])
        CP.add_loft(bm_d, t_rings, mat_idx=2, cap_start=True, cap_end=True, smooth=False)

    bmesh.ops.remove_doubles(bm_d, verts=bm_d.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_d, faces=bm_d.faces)
    CP.create_mesh_obj(
        'RearDiffuser_Assembly', bm_d,
        [mats['trim_gloss'], mats['chrome'], mats['void']],
        smooth_angle_deg=35.0
    )

    # ---- B. Twin Wide Integrated Beveled Bright-Chrome Trapezoidal Exhaust Finishers (`Exhaust_L/R_Tip`) ----
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_ex = bmesh.new()
        # 0=VehicleChrome (wide sculpted luxury trapezoidal finisher), 1=VehicleMetalDark (inner sleeve), 2=VehicleVoid (deep bore)
        cx = sx * 0.538
        cz = 0.282
        hw = 0.110
        hh = 0.029
        y_surf = rear_y(cx, cz)
        y_tip = y_surf + 0.017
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
        v_c = bm_ex.verts.new((cx, y_back + 0.018, cz))
        in_ring = r_verts[-1]
        for j in range(m):
            j2 = (j + 1) % m
            f = bm_ex.faces.new((in_ring[j2], in_ring[j], v_c))
            f.material_index = 2
            f.smooth = False

        bmesh.ops.remove_doubles(bm_ex, verts=bm_ex.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_ex, faces=bm_ex.faces)
        CP.create_mesh_obj(
            f'Exhaust_{side}_Tip', bm_ex,
            [mats['chrome'], mats['metal_dark'], mats['void']],
            smooth_angle_deg=36.0
        )

    # ---- C. Clean Curved Passive Ruby Rear Reflectors seated neatly above Chrome Valence Bar (`ref_sedanluxe_rear34.jpg`!) ----
    bm_rfb = bmesh.new()
    for rname, sx in (('RearReflector_L.000', 1.0), ('RearReflector_R.000', -1.0)):
        rob = bpy.data.objects.get(rname)
        if rob is None:
            continue
        rmw = rob.matrix_world
        rbb = [rmw @ Vector(c) for c in rob.bound_box]
        rx0, rx1 = min(p.x for p in rbb), max(p.x for p in rbb)
        rcz = 0.376  # sits just above the outer shoulders of the chrome rear valence strip (`ref_sedanluxe_rear34.jpg`)!
        rh = 0.0080
        x_start = rx0 + 0.014
        x_end = rx1 - 0.014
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

    # ---- D. Full-Width Horizontal Bright-Chrome Trunk Garnish Bar + Subtle 3D Chrome Diamond Crest ----
    # Matches `ref_sedanluxe_rear34.jpg`: smooth spoiler-free executive trunk lid with crisp horizontal
    # chrome bar spanning the trunk lid and bridging into the outer crystal taillamps!
    tskin = bpy.data.objects.get('TrunkSkin')
    tbvh = build_body_bvh([o for o in (tskin, bpy.data.objects.get('Lamp_TailInner_L'), bpy.data.objects.get('Lamp_TailInner_R')) if o is not None])
    z_bar = 0.946  # sits crisply across the upper-mid horizontal line bridging the OLED taillights!

    bm_tr = bmesh.new()
    # Mats: 0=VehicleTrimGloss (dark emblem plinth), 1=VehicleChrome (full-width garnish bar + diamond rim), 2=VehicleAlloy (diamond face)
    bar_rings = []
    for i in range(19):
        xx = -0.495 + 0.990 * (i / 18.0)
        h_b, _, _, _ = tbvh.ray_cast(Vector((xx, 3.5, z_bar)), Vector((0, -1, 0)), 2.5)
        yy = h_b.y if h_b is not None else rear_y(xx, z_bar)
        hh = 0.0056
        bar_rings.append([
            Vector((xx, yy - 0.003,  z_bar + hh)),
            Vector((xx, yy + 0.0052, z_bar + hh * 0.65)),
            Vector((xx, yy + 0.0052, z_bar - hh * 0.65)),
            Vector((xx, yy - 0.003,  z_bar - hh)),
        ])
    CP.add_loft(bm_tr, bar_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=True)

    # Subtle 3D bright-chrome vertical diamond crest centered cleanly below the trunk chrome garnish bar!
    ez = 0.888
    h_e, _, _, _ = tbvh.ray_cast(Vector((0.0, 3.5, ez)), Vector((0, -1, 0)), 2.5)
    ey = (h_e.y if h_e is not None else rear_y(0.0, ez)) + 0.004
    for mat_i, sc, dy_off, thick in ((0, 1.06, -0.003, -0.011), (1, 1.00, 0.002, -0.008), (2, 0.78, 0.005, -0.005)):
        d_f = [
            Vector((0.0,         ey + dy_off, ez + 0.042 * sc)),
            Vector((0.029 * sc,  ey + dy_off - 0.002, ez)),
            Vector((0.0,         ey + dy_off, ez - 0.042 * sc)),
            Vector((-0.029 * sc, ey + dy_off - 0.002, ez)),
        ]
        d_b = [p + Vector((0, thick, 0)) for p in d_f]
        CP.add_loft(bm_tr, [d_f, d_b], mat_idx=mat_i, cap_start=True, cap_end=True, smooth=False)
    bmesh.ops.remove_doubles(bm_tr, verts=bm_tr.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_tr, faces=bm_tr.faces)
    CP.create_mesh_obj(
        'Trunk_EmblemAndTrim', bm_tr,
        [mats['trim_gloss'], mats['chrome'], mats['alloy']],
        parent=trunk_pivot, local_space=False, smooth_angle_deg=35.0
    )

    # Matching outer bright-chrome taillamp garnish extensions on Body (`|x| = 0.505 .. 0.815`) separated cleanly
    # at the trunk shutline (`|x|=0.500`) so opening Trunk stays 100% clean while closed view bridges taillight-to-taillight!
    lamp_bvh = build_body_bvh([o for o in (bpy.data.objects.get('Lamp_Tail_L'), bpy.data.objects.get('Lamp_Tail_R'), bpy.data.objects.get('Body')) if o is not None])
    bm_out = bmesh.new()
    for sx in (-1.0, 1.0):
        o_rings = []
        for k in range(9):
            u = k / 8.0
            ax = 0.505 + (0.810 - 0.505) * u
            xx = sx * ax
            h_o, _, _, _ = lamp_bvh.ray_cast(Vector((xx, 3.5, z_bar)), Vector((0, -1, 0)), 2.5)
            yy = h_o.y if h_o is not None else rear_y(xx, z_bar)
            taper = 1.0 - 0.72 * (u ** 1.6)
            hh = 0.0056 * taper
            pr = 0.0050 * taper
            o_rings.append([
                Vector((xx, yy - 0.003, z_bar + hh)),
                Vector((xx, yy + pr,    z_bar + hh * 0.65)),
                Vector((xx, yy + pr,    z_bar - hh * 0.65)),
                Vector((xx, yy - 0.003, z_bar - hh)),
            ])
        CP.add_loft(bm_out, o_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
    bmesh.ops.remove_doubles(bm_out, verts=bm_out.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_out, faces=bm_out.faces)
    CP.create_mesh_obj('RearChrome_GarnishOuter', bm_out, [mats['chrome']], smooth_angle_deg=35.0)

    # Hide thin-Z Badge_1 cleanly IN WORLD SPACE inside TrunkSkin (zero z-fighting!)
    b1 = bpy.data.objects.get('Badge_1')
    if b1 is not None:
        mw_b1 = b1.matrix_world.copy()
        mw_b1.translation.y -= 0.032
        b1.matrix_world = mw_b1
        for p in b1.data.polygons:
            p.use_smooth = False

    # ---- E. Body-Color Spacious Trapezoidal Rear Plate Cove (`Z[0.520, 0.758]`) + Nested PlateRear (3.55 mm!) ----
    # Matches `ref_sedanluxe_rear34.jpg`: clean body-colored champagne metallic rear license-plate cove!
    prh = bpy.data.objects.get('Plate_Rear_Housing')
    if prh is not None:
        me_h = prh.data
        mw_h = prh.matrix_world
        inv_h = mw_h.inverted()
        z_mid_h = 0.638
        for v in me_h.vertices:
            w = mw_h @ v.co
            dz_h = w.z - z_mid_h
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
            CP.add_beveled_box(bm_pl, (0.032, 0.014, 0.006), (sx * 0.082, py + 0.005, pz1 + 0.014), bevel=0.002, segs=1, mat_idx=0)
        CP.create_mesh_obj('PlateRear_Lamps', bm_pl, [mats['trim_black']], smooth_angle_deg=35.0)


# ---------------------------------------------------------------------------
# 5. Full Class-A Body Sculpting, Overhang Guard, Shutlines & 48-Seg Arch Lips
# ---------------------------------------------------------------------------

def resculpt_and_fair_body(mats):
    body = bpy.data.objects.get('Body')
    doors = [bpy.data.objects.get(n) for n in ('Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR')]
    lids = [bpy.data.objects.get(n) for n in ('HoodSkin', 'TrunkSkin')]
    gf = bpy.data.objects.get('GapFlange')

    sculpt_targets = []
    skip_prefixes = (
        'Wheel_', 'Seat_', 'SeatMesh_', 'Dash', 'Console', 'Steering', 'Cabin_', 'Engine_', 'Fan_',
        'FloorPan', 'DoorCard_', 'Screen_', 'PlateFront', 'PlateRear', 'Badge_', 'Luxe',
    )
    for o in bpy.data.objects:
        if o.type == 'MESH' and not o.name.startswith(skip_prefixes):
            sculpt_targets.append(o)

    n_sculpt = CP.sculpt_sedan_class_a_body_field(sculpt_targets)
    print(f'CLASS_A_SCULPT: sculpted {n_sculpt:,} exterior vertices across {len(sculpt_targets)} meshes')

    # Guarantee ZERO harsh downward upper-flank/quarter overhang normals (kills agents_draw.wgsl:1347 banding!)
    flank_objs = [o for o in doors + [body, gf, bpy.data.objects.get('Lamp_Tail_L'), bpy.data.objects.get('Lamp_Tail_R')] if o is not None]
    n_lifted = CP.enforce_exterior_overhang_normal_floor(flank_objs, max_down_nz=-0.10)
    print(f'OVERHANG_GUARD: lifted {n_lifted:,} flank/quarter undercut vertices onto monotonic Z-envelope')

    # Push ALL inner backing wall vertices safely inboard AFTER sculpting
    total_pokes = 0
    for ob in [body] + doors:
        if ob is not None:
            total_pokes += CP.fix_poke_throughs_in_place(
                ob, margin=0.008, inset=0.028,
                dark_mat=(mats['underbody'] if ob is body else None)
            )

    # Push HoodSkin inner VehicleTrimBlack liner safely down (-34 mm Z)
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
            w.z -= 0.034
            me.vertices[vi].co = inv @ w
            total_pokes += 1
        me.update()

    # Push TrunkSkin inner backing safely forward/down
    tskin = bpy.data.objects.get('TrunkSkin')
    if tskin is not None:
        me = tskin.data; mw = tskin.matrix_world; inv = mw.inverted(); rot = mw.to_3x3()
        mnames = [m.name if m else '' for m in me.materials]
        pidx = mnames.index('VehiclePaint') if 'VehiclePaint' in mnames else -1
        outer_vs, inner_vs = set(), set()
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

    # Push hidden Body VehicleInterior rear-trunk-sill & front-bumper-cheek faces safely inboard + heal trunk corner slit
    if body is not None:
        me = body.data; mw = body.matrix_world; inv = mw.inverted()
        mnames = [m.name if m else '' for m in me.materials]
        int_idx = mnames.index('VehicleInterior') if 'VehicleInterior' in mnames else -1
        ub_idx = mnames.index('VehicleUnderbody') if 'VehicleUnderbody' in mnames else -1
        pidx = mnames.index('VehiclePaint') if 'VehiclePaint' in mnames else -1
        paint_vs, rear_int_vs, front_int_vs = set(), set(), set()
        for p in me.polygons:
            if p.material_index == pidx:
                paint_vs.update(p.vertices)
            elif p.material_index == int_idx:
                c = mw @ p.center
                if c.y > 2.15 and c.z < 0.92:
                    if ub_idx >= 0:
                        p.material_index = ub_idx
                    rear_int_vs.update(p.vertices)
                elif c.y < -2.05 and c.z < 0.86:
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
            if w.y < -2.05 and w.z < 0.86:
                w.y += 0.058
                w.z -= 0.032
                me.vertices[vi].co = inv @ w
                total_pokes += 1
        for v in me.vertices:
            w = mw @ v.co
            if 0.495 < abs(w.x) < 0.505 and w.y > 2.340 and 0.785 < w.z < 0.835:
                w.x = math.copysign(0.500, w.x)
                v.co = inv @ w
        me.update()
    print(f'CLEANUP: pushed {total_pokes:,} post-sculpt inner-wall poke-through verts safely inboard')

    # Streamline Lamp_Tail_L/R outer corner hump into sleek horizontal crystal blade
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
                w.x -= sx_t * 0.007 * wx_t * wz_t
                w.z -= 0.005 * wx_t * wz_t
                v.co = tinv @ w
        tme.update()
        CP.apply_class_a_normals(tob, crease_deg=48.0)

    # Refined executive rear overhang tuck, clear exhaust cutout behind twin finishers, curvature-compensated
    # vertical expansion of rear license-plate cove (`Z[0.525, 0.760]`), and 16-pass Class-A rear bumper fairing!
    if body is not None:
        bme = body.data; bmw = body.matrix_world; binv = bmw.inverted()
        z_mid_b = 0.638

        def _ss(e0, e1, val):
            t = max(0.0, min(1.0, (val - e0) / (e1 - e0)))
            return t * t * (3.0 - 2.0 * t)

        for v in bme.vertices:
            w = bmw @ v.co
            changed_v = False
            # 1) Graceful executive lower rear overhang taper (`ref_sedanluxe_side.jpg`!)
            if w.y > 1.85 and w.z < 0.56:
                t_low = _ss(0.56, 0.22, w.z)
                w.y -= 0.032 * (t_low ** 1.35) * _ss(1.85, 2.32, w.y)
                changed_v = True
            # 2) Clear lower Body exhaust-cutout rim safely behind twin trapezoidal finishers
            if 0.37 < abs(w.x) < 0.68 and w.y > 2.15 and w.z < 0.345:
                wt_e = _ss(0.345, 0.305, w.z) * _ss(0.37, 0.40, abs(w.x)) * _ss(0.68, 0.64, abs(w.x))
                w.y -= 0.036 * wt_e
                changed_v = True
            # 3) Curvature-compensated vertical expansion of rear license-plate cove (`Z[0.525, 0.760]`)
            if abs(w.x) < 0.48 and w.y > 2.24 and 0.460 < w.z < 0.815:
                z_old = w.z
                wx_p = _ss(0.48, 0.285, abs(w.x))
                wz_p = _ss(0.460, 0.575, z_old) * _ss(0.815, 0.700, z_old)
                z_new = z_mid_b + (z_old - z_mid_b) * (1.0 + 0.96 * wx_p * wz_p)
                if z_new > 0.66:
                    dy_old = 0.027 * (max(0.0, (z_old - 0.66) / 0.16) ** 1.65)
                    dy_new = 0.027 * (max(0.0, (z_new - 0.66) / 0.16) ** 1.65)
                    w.y -= max(0.0, dy_new - dy_old)
                w.z = z_new
                changed_v = True
            if changed_v:
                v.co = binv @ w
        bme.update()

        # 16-pass full-width Class-A rear bumper Y-fairing (liquid-glass cheeks flanking & below plate cove!)
        bm_f = bmesh.new()
        bm_f.from_mesh(bme)
        rear_fair_vs = [
            v for v in bm_f.verts
            if not v.is_boundary and (bmw @ v.co).y > 2.18 and 0.355 < (bmw @ v.co).z < 0.845 and (
                (0.265 < abs((bmw @ v.co).x) < 0.860)
                or (abs((bmw @ v.co).x) <= 0.265 and ((bmw @ v.co).z > 0.752 or (bmw @ v.co).z < 0.518))
            )
        ]
        if rear_fair_vs:
            for fac in (0.50, 0.50, 0.48, 0.48, 0.46, 0.46, 0.44, 0.44, 0.42, 0.40, 0.38, 0.36, 0.34, 0.32, 0.30, 0.28):
                bmesh.ops.smooth_vert(bm_f, verts=rear_fair_vs, factor=fac, use_axis_x=False, use_axis_y=True, use_axis_z=False)
            cove_vs = [
                v for v in rear_fair_vs
                if 0.275 < abs((bmw @ v.co).x) < 0.540 and 0.470 < (bmw @ v.co).z < 0.830
            ]
            for fac in (0.35, 0.32, 0.28):
                bmesh.ops.smooth_vert(bm_f, verts=cove_vs, factor=fac, use_axis_x=False, use_axis_y=False, use_axis_z=True)
            bm_f.to_mesh(bme)
        bm_f.free()
        bme.update()

    # Recompute silky face-area-weighted Class-A smooth normals
    for ob in [body] + doors + lids:
        if ob is not None:
            CP.apply_class_a_normals(ob, crease_deg=32.0)

    # Audit upper shoulder normals & roof headroom directly above Seat_FL
    for d_ob in doors + [body]:
        if d_ob is None:
            continue
        me = d_ob.data; mw = d_ob.matrix_world; rot = mw.to_3x3()
        mnames = [m.name if m else '' for m in me.materials]
        if 'VehiclePaint' not in mnames:
            continue
        pidx = mnames.index('VehiclePaint')
        min_nz, worst_loc = 1.0, None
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

    if body is not None:
        tbvh = CP.obj_bvh_local(body)
        bmw = body.matrix_world; binv = bmw.inverted()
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
    fender eyebrow whose outer margin (`r=0.387`) tucks cleanly -4.5 mm INSIDE `Body` along every
    chord (zero 3 o'clock grey bevel slivers & smooth Class-A wheel-opening highlight!).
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
        sm_x = raw_x[:]
        for _ in range(2):
            tmp = sm_x[:]
            for i in range(1, n_arc):
                sm_x[i] = 0.25 * tmp[i - 1] + 0.50 * tmp[i] + 0.25 * tmp[i + 1]

        bm = bmesh.new()
        rings = []
        for i, ang in enumerate(angles):
            uy, uz = math.cos(ang), math.sin(ang)
            xf = sm_x[i]
            z_tip = az + 0.374 * uz
            t_low = max(0.0, min(1.0, (0.36 - z_tip) / 0.14))
            end_fade = 0.0055 * (t_low * t_low)
            prof = [
                (0.365, xf - 0.0140 - end_fade),
                (0.369, xf - 0.0008 - end_fade),
                (0.376, xf + 0.0004 - end_fade),
                (0.387, xf - 0.0045 - end_fade),
            ]
            rings.append([bm.verts.new(inv @ Vector((sx * xx, ay + uy * rr, az + uz * rr))) for rr, xx in prof])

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
# 6. Main `sedanLuxe` Class-A Enhancement Pipeline
# ---------------------------------------------------------------------------

def main():
    args = parse_args()
    out_dir = Path(args['out_dir'])
    out_dir.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args['src'])

    bpy.context.scene['vehicleFrame'] = 'lhd-v1'
    tris_before = total_scene_tris()
    print(f'START sedanLuxe-lod0.glb: {tris_before:,} tris, {len(bpy.data.objects)} objects')

    # 1. Calibrate ALL canonical Vehicle* PBR materials (warm champagne-silver metallic + bright machined
    #    15-spoke luxury alloys + understated silver-titanium executive calipers + dark crystal OLED taillamps!)
    mats = CP.calibrate_standard_materials(
        paint_color=(0.21, 0.182, 0.145),        # rich warm satin champagne-titanium matching `ref_sedanluxe_*.jpg`!
        caliper_color=(0.46, 0.48, 0.51),        # understated satin silver-titanium luxury calipers (no red/blue!)
        caliper_metallic=0.72,
        caliper_rough=0.28,
    )
    # Bright diamond-cut CNC machined luxury 15-spoke alloy finish (`ref_sedanluxe_front34.jpg` & `side.jpg`!)
    mats['alloy'] = CP.ensure_vehicle_material(
        'VehicleAlloy', (0.66, 0.68, 0.71), metallic=0.90, roughness=0.16, coat=0.45, coat_rough=0.04
    )
    mats['alloy_dark'] = CP.ensure_vehicle_material(
        'VehicleAlloyDark', (0.11, 0.115, 0.125), metallic=0.82, roughness=0.28, coat=0.20, coat_rough=0.09
    )
    # Brushed cast-iron ventilated luxury brake rotors
    mats['brake_disc'] = CP.ensure_vehicle_material(
        'VehicleBrakeDisc', (0.48, 0.50, 0.52), metallic=0.82, roughness=0.32, coat=0.10, coat_rough=0.18
    )
    # Deep smoked translucent ruby crystal OLED taillamps (`ref_sedanluxe_rear34.jpg`!)
    mats['tail_lens'] = CP.ensure_vehicle_material(
        'VehicleTaillampLens', (0.055, 0.0012, 0.0012), metallic=0.0, roughness=0.015,
        coat=1.0, coat_rough=0.01, specular=0.90, alpha=0.42
    )
    mats['tail_emit'] = CP.ensure_vehicle_material(
        'VehicleTaillamp', (0.48, 0.004, 0.003), metallic=0.0, roughness=0.10,
        coat=0.6, emit=(0.95, 0.010, 0.005), emit_strength=1.10
    )

    # 2. Full Class-A body resculpting, monotonic overhang guard, post-sculpt poke cleanup & Class-A normals!
    resculpt_and_fair_body(mats)

    shell_objs = [bpy.data.objects.get(n) for n in ('Body', 'HoodSkin', 'TrunkSkin', 'Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR')]
    body_bvh = build_body_bvh(shell_objs)

    # 3. Full-Perimeter Bright-Chrome Hofmeister DLO + Unified Sail + Full-Height C-Pillar Recess + Welded Seals
    build_luxe_chrome_dlo_and_hofmeister(body_bvh, mats)

    # 4. 19.5" Bright Machined 15-Spoke Concave Luxury Alloy Wheels (exact R=0.340 m, rim_r=0.264 m, flush stance!)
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
            style='luxe_multi_15',
            rotor_r=rotor_r,
            caliper_side_y=cal_y,
            x_center_offset=sx * 0.014,
            segs_tyre=48,
            segs_rim=48,
        )

    # 5. Recessed wheel-arch liners & 48-seg flush rolled sheet-metal fender eyebrows
    CP.remove_by_prefix(('Arch_F_', 'Arch_R_'))
    for code, sx, ay in (('F_L', 1.0, -1.465), ('F_R', -1.0, -1.465), ('R_L', 1.0, 1.355), ('R_R', -1.0, 1.355)):
        CP.build_photoreal_arch_liner(
            f'Arch_{code}_Liner', sx=sx, axle_y=ay, arch_z=0.340,
            arch_r=0.394, outer_x_max=0.930, inner_x=0.615, mats=mats, body_bvh=body_bvh
        )
    conform_body_colored_arch_lips(body_bvh, mats)

    # 6. Sleek Body-Color Executive Side Mirrors with Sculpted Stalks & Thin LED Turn-Signal Blade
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

    # 7. Body-Color Executive Door Pull Handles with Bright-Chrome Top Accent Bar (`ref_sedanluxe_side.jpg`!)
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
        CP.build_photoreal_door_handle(code, sx, yc, zc, door_piv, pbvh, mats, accent_mat=mats['chrome'])

    # 8. Single Sleek Bright-Chrome Lower Rocker Sill Spear (Door-Mounted!)
    build_luxe_chrome_sill_spear(mats)

    # 9. Dual Aero Windshield Wipers + Body-Color Champagne Shark-Fin Roof Antenna (`ref_sedanluxe_rear34.jpg`!)
    CP.remove_by_prefix(('Wiper_', 'RoofAntenna'))
    ws = bpy.data.objects.get('Windscreen')
    if ws is not None:
        CP.build_windshield_wipers(ws, mats)
    CP.build_shark_fin_antenna(body_bvh, y_pos=0.98, mats=mats, fin_mat=mats['paint'])

    # 10. Executive Horizontal Multi-Slat Chrome Grille + Chrome-Framed Corner Intakes + Slender Chrome Chin Blade
    build_luxe_front_fascia(body_bvh, mats)

    # 11. Sleek Dark-Chamber Multi-Element Bi-LED Headlamps (with dedicated `Lamp_Head_L/R_Core`!)
    CP.remove_by_prefix((
        'Lamp_Head_L_Bar', 'Lamp_Head_L_Reflector', 'Lamp_Head_L_Projector', 'Lamp_Head_L_Core', 'Lamp_Head_L_Optics',
        'Lamp_Head_R_Bar', 'Lamp_Head_R_Reflector', 'Lamp_Head_R_Projector', 'Lamp_Head_R_Core', 'Lamp_Head_R_Optics',
    ))
    for side, sx in (('L', 1.0), ('R', -1.0)):
        lens = bpy.data.objects.get(f'Lamp_Head_{side}')
        hous = bpy.data.objects.get(f'Lamp_Head_{side}_Housing')
        if lens is not None:
            CP.build_photoreal_headlamp(side, sx, lens, hous, mats)

    # 12. Dark Smoked-Ruby Crystal 3D Layered OLED Taillamps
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

    # 13. Smooth Executive Rear Fascia: Full-Width Chrome Trunk Garnish, Body-Color Plate Cove, Twin Trapezoidal Chrome Exhausts
    build_luxe_rear_fascia(body_bvh, trunk_piv, mats)

    # 14. Visible Executive Cabin Interior (Rearview Mirror, Visors, Bolstered Seats, Digital Dash)
    CP.remove_by_prefix(('Cabin_RearViewMirror', 'Seat_FL_Bolsters', 'Seat_FR_Bolsters', 'Dash_UpperDetail'))
    if ws is not None:
        CP.build_interior_rearview_mirror_and_visors(ws, mats)
    for tag in ('FL', 'FR'):
        se = bpy.data.objects.get(f'Seat_{tag}')
        if se is not None:
            CP.build_sculpted_seat_bolsters_and_headrest(se, tag, mats)
    CP.build_enhanced_dashboard_and_console(bpy.data.objects.get('Dash'), mats)

    # 15. Clean stray image/transmission data, ensure doubleSided=True on every material
    for img in list(bpy.data.images):
        bpy.data.images.remove(img, do_unlink=True)
    for mat in bpy.data.materials:
        mat.use_backface_culling = False
        if mat.use_nodes and mat.node_tree:
            for n in mat.node_tree.nodes:
                if n.type == 'BSDF_PRINCIPLED' and 'Transmission Weight' in n.inputs:
                    n.inputs['Transmission Weight'].default_value = 0.0

    # 16. Verify exact ground contact & LOD0 triangle cap (<= 147,000)
    bpy.context.view_layer.update()
    tris_after = total_scene_tris()
    print(f'ENHANCED sedanLuxe-lod0: {tris_after:,} tris (delta {tris_after - tris_before:+,}, cap 147,000), {len(bpy.data.objects)} objects')
    if tris_after > 147000:
        raise RuntimeError(f'LOD0 triangle cap exceeded: {tris_after} > 147000!')

    # 17. Save inspectable .blend + export staged sedanLuxe-lod0.glb
    blend_path = out_dir / 'sedanLuxe.blend'
    glb_path = out_dir / 'sedanLuxe-lod0.glb'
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
