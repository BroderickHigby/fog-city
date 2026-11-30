"""Deterministic Blender 5.x Class-A photorealistic resculpting pipeline for `sedanSport` (Vehicle #2).

Transforms pristine `sedanSport-lod0.glb` into a photorealistic shadowline motorsport sport sedan
matched to the studio reference targets (`ref_sedansport_{front34,rear34,side}.jpg`):
  1. Full unified C-infinity Class-A body resculpting (inherited from approved `sedan` Cand #5):
     - Convex coupe fastback roofline (`HEADROOM >= 1.38 m`), twin-V hood power creases & muscular
       fender crowns, silky overhang-free flanks (`0` upper door overhang loops `< -0.15`),
       concave lower door swage, silky rear plate-cove cheeks, and tapered lower rear overhang!
  2. Full Shadowline Gloss-Black package:
     - Unbroken LOD1-immune flat stamped gloss-black Hofmeister DLO surround (`DLO_HofmeisterShadow`),
       unified translucent Hofmeister C-pillar sail (`Glass_Sail_L/R`), gloss-black mirror caps,
       gloss-black sculpted sport door pull handles, and body-colored crimson shark-fin roof antenna.
  3. Aggressive Sport Front Fascia:
     - Smooth-cornered 3D hexagonal/pentagonal gloss-black grille surround with deep interwoven 3D
       diamond-mesh honeycomb lattice + dark smoked-gunmetal beveled diamond crest on gloss plinth.
     - Dark-chamber bi-LED L-hook headlamps (`Lamp_Head_L/R_Core`), sculpted 3D gloss-black corner
       air-curtain bezels with recessed honeycomb/louvers & horizontal splitter vanes.
     - Contoured wide gloss-black aerodynamic front chin splitter (`SportSplitter`) with endplate
       winglets + full-width slatted lower chin intake flanking `PlateFront` (exact 3.55 mm proud).
  4. Contoured Gloss-Black Extended Aero Side Skirts (`SportSkirt_L/R`) hugging the sculpted crimson
     lower rockers + 48-seg flush rolled sheet-metal wheel-arch eyebrows (zero 3 o'clock slivers!).
  5. Forged 19.5" Satin-Gunmetal Twin-5 Y-Spoke Concave Alloys (`R=0.340 m`, `rim_r=0.264 m`, flush
     stance, LOD0 3D spoke chamfers on `Wheel_*_Lugs` + flat zero-pole 12-gon hub cap on LOD1),
     massive cross-drilled/slotted rotors, and anodized crimson-red 4-piston monobloc calipers.
  6. Motorsport Rear Fascia:
     - Gloss-black flush contoured ducktail lip spoiler (`DeckSpoiler`, parented to `Trunk`).
     - Dark-smoked translucent ruby crystal 3D OLED taillamps + dark-gunmetal diamond trunk crest.
     - Gloss-black spacious trapezoidal rear plate cove (`Plate_Rear_Housing`, `Z[0.520, 0.758]`)
       nesting `PlateRear` (3.55 mm proud) + mitered frame + overhead lamps.
     - Sculpted gloss-black finned aero rear diffuser (`SportDiffuser`) framing staggered quad round
       slash-cut double-walled bright-chrome exhaust tips (`Exhaust_L/R_Tip`, Ø 88 mm, soot bores).

100% hand-crafted deterministic Blender Python ONLY. Zero textures/images, zero AI 3D generators,
zero transmission, zero morph targets.

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/assets/enhance-vehicles/enhance_sedan_sport.py -- \
      --src <orig_sedanSport-lod0.glb> --out-dir <artifact_dir>/staging/sedanSport_c2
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
        'src': 'public/assets/vehicles/fleet-v3/sedanSport-lod0.glb',
        'out_dir': '/tmp/staging_sedanSport',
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
# 1. Full Shadowline Gloss-Black Coupe Greenhouse DLO, Hofmeister Sail & Frit
# ---------------------------------------------------------------------------

def build_sport_shadowline_dlo_and_hofmeister(body_bvh, mats):
    """Build the sweeping unbroken SHADOWLINE GLOSS-BLACK coupe DLO arch + unified translucent
    Hofmeister C-pillar sail (`Glass_Sail_L/R`) + piano-gloss B-pillar + windshield frit + CHMSL.
    """
    CP.remove_by_prefix(('DLO_', 'Glass_Sail_', 'Windscreen_Frit', 'RearWindow_CHMSL'))

    # Measure exact lower beltline BEFORE deleting BeltChrome_* / SillChrome_* (eliminates double rail!)
    belt_pts_L = []
    for ob in bpy.data.objects:
        if ob.type == 'MESH' and ob.name.startswith('BeltChrome_L'):
            mw = ob.matrix_world
            for v in ob.data.vertices:
                belt_pts_L.append(mw @ v.co)
    CP.remove_by_prefix(('BeltChrome_', 'SillChrome_'))

    # Turn baseline door/quarter seals into crisp matte/satin black rubber AND delete the old vertical
    # rear guillotine bar (y > 1.242) from Glass_Quarter_RL/RR_Seal so ZERO vertical bar cuts the sail!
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

    # Piano-gloss exterior B-pillar AND rear-door C-division post on Body (strictly above beltline z > 1.055!)
    # Eliminates the thick red vertical post splitting Window_RL & Glass_Quarter_RL -> unified shadowline greenhouse!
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
            if abs(c.x) > 0.60 and 1.055 < c.z < 1.36:
                if (0.14 < c.y < 0.28) or (0.935 < c.y < 1.005 and c.z < 1.318):
                    p.material_index = gloss_idx
        body.data.update()

    # Helper: extract exact welded ordered boundary loop from any glass pane mesh in world space
    def extract_glass_boundary_world(ob):
        bm_w = bmesh.new()
        bm_w.from_mesh(ob.data)
        # Weld split-normal/UV duplicate vertices from glTF import so boundary loop NEVER bowties or zigzags!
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

    # Helper: corner-preserving closed-loop polyline simplification down to <= max_pts vertices!
    # Preserves every acute corner (mirror triangle, A-pillar apex, Windscreen top corners) with ZERO chord cutting!
    def simplify_closed_loop_corners(pts, max_pts):
        if len(pts) <= max_pts:
            return list(pts)
        # Iteratively remove the vertex with minimum perpendicular distance to its neighbors' chord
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
                    # Area of triangle / chord length = perpendicular deviation, plus gentle bias against collapsing sharp corners
                    err = ab.cross(ac).length / ac_len
                    # Strongly protect sharp corner vertices (turn angle > 28 deg)
                    u1 = (b - a).normalized() if (b - a).length > 1e-6 else Vector((1, 0, 0))
                    u2 = (c - b).normalized() if (c - b).length > 1e-6 else Vector((1, 0, 0))
                    turn = 1.0 - max(-1.0, min(1.0, u1.dot(u2)))
                    err += 0.045 * turn
                if err < best_err:
                    best_err = err
                    best_i = i
            cur.pop(best_i)
        return cur

    # Measure EXACT live sculpted glass upper arch & beltline directly from glass panes (not noisy seals!)
    upper_pts_L = []
    lower_pts_L = []
    for nm in ('Window_FL', 'Window_RL', 'Glass_Quarter_RL'):
        ob = bpy.data.objects.get(nm)
        if ob is not None:
            pts = extract_glass_boundary_world(ob)
            if not pts:
                continue
            # Split into upper arch & lower beltline per Y bin
            y_lo = min(p.y for p in pts)
            y_hi = max(p.y for p in pts)
            for p in pts:
                z_mid_y = 0.5 * (min(q.z for q in pts if abs(q.y - p.y) < 0.06) + max(q.z for q in pts if abs(q.y - p.y) < 0.06))
                if p.z >= z_mid_y:
                    upper_pts_L.append(p)
                else:
                    lower_pts_L.append(p)

    def sample_upper_pt(y_target, half_win=0.055):
        cand = [p for p in upper_pts_L if abs(p.y - y_target) <= half_win]
        if not cand:
            cand = [p for p in upper_pts_L if abs(p.y - y_target) <= 0.16]
        if not cand:
            return Vector((0.64, y_target, 1.30))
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
    y_front_corner = -0.838
    p_front_bot_L = Vector((0.800, -0.838, 1.001))
    p_front_top_L = Vector((0.761, -0.838, 1.028))
    if wfl_ob is not None:
        wpts = [wfl_ob.matrix_world @ v.co for v in wfl_ob.data.vertices]
        y_min_w = min(p.y for p in wpts)
        y_front_corner = y_min_w + 0.002
        fwd_band = [p for p in wpts if p.y <= y_min_w + 0.015]
        if fwd_band:
            p_front_bot_L = min(fwd_band, key=lambda p: p.z)
            p_front_top_L = max(fwd_band, key=lambda p: p.z)

    gq_ob = bpy.data.objects.get('Glass_Quarter_RL')
    y_sail_start = 1.275
    if gq_ob is not None:
        gq_pts = [gq_ob.matrix_world @ v.co for v in gq_ob.data.vertices]
        y_sail_start = max(p.y for p in gq_pts) - 0.005
    y_sail_tip = 1.566
    p_sail_top0 = sample_upper_pt(y_sail_start - 0.025, half_win=0.055)
    z_sail_top0 = p_sail_top0.z
    z_sail_bot0 = sample_belt_z(y_sail_start, half_win=0.065) + 0.010
    z_sail_tip = z_sail_bot0 + 0.042

    def sail_z_top(u):
        return z_sail_top0 + (z_sail_tip - z_sail_top0) * (u ** 1.25)

    def sail_z_bot(u):
        return z_sail_bot0 + (z_sail_tip - z_sail_bot0) * (u ** 1.10)

    # 2) Unified translucent Hofmeister quarter sail pane (`Glass_Sail_L/R`) built on PRE-RECESS Body C-pillar,
    #    THEN smoothly recess underlying Body C-pillar sheet metal -18.5 mm inward across full sail height!
    #    Guarantees >= 20 mm positive clearance behind Glass_Sail_L/R -> ZERO red C-pillar poke-through on LOD0/1/2!
    sail_top_pts_L = []
    sail_bot_pts_L = []
    sail_tip_pt_L = (0.78, y_sail_tip, z_sail_tip)
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_sail = bmesh.new()

        def surf_pt(y, z, proud=0.0058):
            # Cast slightly downward-inward so curved C-pillar roof transition never misses!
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

    # Recess Body's underlying C-pillar sheet metal cleanly -18.5 mm inward across the ENTIRE Glass_Sail pocket
    # (extending smoothly below zb - 0.038 so coarse LOD1/LOD2 quarter-panel triangles NEVER poke through bottom edge!)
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
                    # Full 1.0 recess across [zb - 0.008, zt + 0.004], smoothly tapering outside DLO border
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

    # 3) Single Unbroken Shadowline Piano-Gloss-Black Flat Stamped DLO Ribbon (`DLO_HofmeisterShadow`, <=160t -> LOD1-immune!)
    #    Anchored directly to real glass/sail boundary `(x_seed, y, z)` -> < 3 mm seed dist, ZERO front corner slash, ZERO roof fin!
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

    # Exact front mirror corner of Window_FL -> A-pillar upper arch -> Glass_Sail top/tip/bottom -> beltline!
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
        half_w = 0.0052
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

    print(f'DLO_SHADOW: built LOD1-immune gloss-black ribbon ({len(bm_dlo.faces)*2} tris total, max seed dist={max_proj_err*1000:.1f} mm)')
    bmesh.ops.remove_doubles(bm_dlo, verts=bm_dlo.verts, dist=1e-5)
    CP.create_mesh_obj('DLO_HofmeisterShadow', bm_dlo, [mats['trim_gloss']], smooth_angle_deg=42.0)

    # 3b) Rebuild ALL 8 window rubber `_Seal` frames IN-PLACE using CORNER-PRESERVING simplification!
    #     Side windows <= 24 tris, Windscreen/RearWindow <= 32 tris (strictly <= build_lods.py LOD1 caps -> ZERO QEM collapse!):
    #     Eliminates Windscreen_Seal top corner wings, Window_FL acute mirror-corner gap, AND Window_RR cross-window triangles!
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
                # Front Windscreen / RearWindow: outward tangent in glass plane + slight outward normal lift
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
# 2. Motorsport Front Fascia: Gloss-Black Honeycomb Hex Grille + Corner Air
#    Curtains + Contoured Gloss-Black Front Splitter (`SportSplitter`)
# ---------------------------------------------------------------------------

def build_sport_front_fascia(body_bvh, mats):
    """Build the aggressive motorsport front face matched to `ref_sedansport_front34.jpg`:
      - Smooth-cornered 3D hexagonal/pentagonal GLOSS-BLACK grille surround + dark upper wingtips.
      - True 3D interwoven gloss-black diamond-mesh honeycomb lattice over deep matte VehicleVoid.
      - Dark smoked-gunmetal beveled diamond crest mounted on a clean piano-gloss radar shield.
      - Bold 3D beveled gloss-black corner air intakes with recessed honeycomb bars & splitter blade.
      - Full-width gloss-black lower center slats flanking `PlateFront` (exact 3.55 mm proud).
      - Contoured wide gloss-black aerodynamic front chin splitter (`SportSplitter`) with winglets!
    """
    CP.remove_by_prefix((
        'Grille_Front_Grille', 'Intake_Front_L_Grille', 'Intake_Front_R_Grille', 'Intake_Lower_Grille',
        'GrilleBar', 'GrilleTopChrome', 'GrilleBaseChrome', 'FrontLipChrome', 'IntakeCChrome',
        'Grille_Front_Assembly', 'Intake_Front_L_Assembly', 'Intake_Front_R_Assembly',
        'Intake_Lower_Assembly', 'BumperFront_Cheek_', 'PlateFront_Frame', 'SportSplitter',
    ))

    for hname in ('Grille_Front_Housing', 'Intake_Front_L_Housing', 'Intake_Front_R_Housing', 'Intake_Lower_Housing'):
        ob = bpy.data.objects.get(hname)
        if ob is not None:
            ob.data.materials.clear()
            ob.data.materials.append(mats['void'])

    def hex_half_w(z):
        # Bold diamond-pentagon/hex silhouette matching `ref_sedansport_front34.jpg`
        if z >= 0.638:
            t = min(1.0, (z - 0.638) / 0.072)
            return 0.522 - 0.056 * t
        else:
            t = max(0.0, min(1.0, (0.638 - z) / 0.126))
            return 0.522 - 0.140 * (t ** 1.05)

    def grille_surf_y(x, z):
        return -2.426 + 0.168 * (x * x) + 0.140 * max(0.0, z - 0.56)

    # Repaint Body's recessed hex grille AND corner air-curtain throat faces to VehicleVoid
    # (eliminates BOTH red paint peeking through honeycomb AND red strip inside outer corner intakes!)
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
            if c.y < -2.26 and 0.506 < c.z < 0.722 and abs(c.x) < hex_half_w(c.z) + 0.004:
                p.material_index = void_idx
        body.data.update()

    # ---- A. Gloss-Black Shadowline Hexagonal 3D Diamond-Honeycomb Grille (`Grille_Front_Assembly`) ----
    bm_g = bmesh.new()
    # Mats: 0=VehicleVoid (deep dark interior backing), 1=VehicleTrimGloss (gloss-black surround, honeycomb & plinth),
    #       2=VehicleMetalDark (smoked dark-gunmetal diamond crest rim), 3=VehicleAlloy (satin gunmetal crest face)
    z_bot_g, z_top_g = 0.512, 0.718

    # 1) Deep recessed matte VehicleVoid optical backing (+28 mm aft of mesh)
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

    # 2) True 3D Interwoven Gloss-Black Diamond-Mesh Honeycomb Lattice (`ref_sedansport_front34.jpg`!)
    #    Crisp ±36° angled 3D gloss-black strips clipped smoothly inside hex_half_w(z) + subtle horizontal accent ribs
    def add_honeycomb_rib(pts_xz, depth=0.018, half_t=0.0028, y_off=0.003, mat_idx=1):
        if len(pts_xz) < 2:
            return
        # Build a clean 3-sided front-beveled ribbon along the curved nose surface (super lean tris, crisp catches!)
        rings = []
        n_p = len(pts_xz)
        for i, (xx, zz) in enumerate(pts_xz):
            p_prev = pts_xz[max(0, i - 1)]
            p_next = pts_xz[min(n_p - 1, i + 1)]
            dx, dz = p_next[0] - p_prev[0], p_next[1] - p_prev[1]
            ln = max(1e-6, math.hypot(dx, dz))
            nx, nz = -dz / ln, dx / ln
            yf = grille_surf_y(xx, zz) + y_off
            rings.append([
                Vector((xx - nx * half_t, yf + depth, zz - nz * half_t)),
                Vector((xx - nx * half_t, yf,         zz - nz * half_t)),
                Vector((xx + nx * half_t, yf,         zz + nz * half_t)),
                Vector((xx + nx * half_t, yf + depth, zz + nz * half_t)),
            ])
        CP.add_loft(bm_g, rings, mat_idx=mat_idx, cap_start=False, cap_end=False, smooth=False)

    # Diagonal +slope and -slope intersecting diamond mesh strips
    slope = 0.62  # diamond aspect ratio matching OEM sport honeycomb mesh
    for sgn in (-1.0, 1.0):
        for idx in range(-15, 16):
            c_x = idx * 0.068
            pts = []
            for k in range(7):
                zz = z_bot_g + 0.006 + (z_top_g - z_bot_g - 0.012) * (k / 6.0)
                xx = c_x + sgn * (zz - 0.610) / slope
                hw = hex_half_w(zz) - 0.008
                if abs(xx) <= hw:
                    pts.append((xx, zz))
            if len(pts) >= 2:
                add_honeycomb_rib(pts, depth=0.017, half_t=0.0029, y_off=0.0035, mat_idx=1)
    # 3 subtle recessed horizontal structural tie bars behind the diamond lattice for optical density
    for sz in (0.556, 0.611, 0.666):
        hw = hex_half_w(sz) - 0.010
        pts_h = [(-hw + 2.0 * hw * (k / 10.0), sz) for k in range(11)]
        add_honeycomb_rib(pts_h, depth=0.016, half_t=0.0025, y_off=0.008, mat_idx=1)

    # 3) Smooth-Cornered 3D Piano-Gloss-Black Hexagonal Surround + Recessed Sealing Collar (seals upper corners 100%!)
    corners_hex = [
        (-0.470, z_top_g), (0.470, z_top_g),
        (0.526,  0.638),   (0.384, z_bot_g),
        (-0.384, z_bot_g), (-0.526, 0.638),
    ]
    hex_pts_2d = rounded_poly_2d(corners_hex, fillet=0.036, arc_steps=6, edge_steps=6)
    hex_pts_3d = [Vector((xx, grille_surf_y(xx, zz) - 0.0045, zz)) for xx, zz in hex_pts_2d]
    collar_front = [Vector((xx * 1.024, grille_surf_y(xx, zz) + 0.000, zz + (0.007 if zz > 0.695 else 0.0))) for xx, zz in hex_pts_2d[:-1]]
    collar_back = [Vector((xx * 0.995, grille_surf_y(xx, zz) + 0.036, zz + (0.005 if zz > 0.695 else 0.0))) for xx, zz in hex_pts_2d[:-1]]
    c_f_v = [bm_g.verts.new(p) for p in collar_front]
    c_b_v = [bm_g.verts.new(p) for p in collar_back]
    m_c = len(c_f_v)
    for k in range(m_c):
        k2 = (k + 1) % m_c
        f = bm_g.faces.new((c_f_v[k], c_f_v[k2], c_b_v[k2], c_b_v[k]))
        f.material_index = 1
        f.smooth = True
    # Bold piano-gloss-black shadowline outer hex surround!
    CP.add_tube_along_curve(bm_g, hex_pts_3d, 0.0110, segs=10, mat_idx=1, cap_ends=False, aspect=(0.82, 1.38))

    # 4) Gloss-Black Shadowline Upper Grille Wingtips + Flush Upper-Outer Corner Seal Bridging into Headlamps!
    #    Closes the tiny dark triangular gap between hex grille corner, hood lip, and Lamp_Head_L/R 100% watertight!
    for side_w, sx in (('L', 1.0), ('R', -1.0)):
        hl = bpy.data.objects.get(f'Lamp_Head_{side_w}')
        hl_z_bot = 0.665
        if hl is not None:
            hbb = [hl.matrix_world @ Vector(c) for c in hl.bound_box]
            hl_z_bot = min(p.z for p in hbb) - 0.001
        wing_pts = []
        for k in range(10):
            u = k / 9.0
            ax = 0.486 + 0.205 * u
            zz = 0.674 + (hl_z_bot - 0.674) * (u ** 0.55) + 0.012 * (u ** 1.4)
            yy = grille_surf_y(ax, zz) - 0.002 + 0.022 * (u ** 1.35)
            wing_pts.append(Vector((sx * ax, yy, zz)))
        CP.add_tube_along_curve(bm_g, wing_pts, [0.0086 - 0.0064 * (k / 9.0) for k in range(10)], segs=8, mat_idx=1, aspect=(0.82, 1.25))
        # Flush recessed piano-gloss corner bridge sealing the upper-outer grille-to-headlamp triangular notch!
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

    # 5) Dark Smoked-Gunmetal Sport Diamond Emblem on Smooth Piano-Gloss Radar Shield (`ref_sedansport_front34.jpg`!)
    ez = 0.614
    ey = grille_surf_y(0.0, ez) - 0.0055
    # Crisp rounded-rectangle piano-gloss radar plinth backing behind dark diamond crest
    CP.add_beveled_box(bm_g, (0.118, 0.022, 0.132), (0.0, ey + 0.014, ez), bevel=0.010, segs=2, mat_idx=1)
    for mat_i, sc, dy_off, thick in ((2, 1.02, -0.001, 0.011), (3, 0.78, -0.0045, 0.006)):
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
        [mats['void'], mats['trim_gloss'], mats['metal_dark'], mats['alloy']],
        smooth_angle_deg=35.0
    )

    # Tuck Badge_0 cleanly IN WORLD SPACE inside nose behind opaque grille backing
    b0 = bpy.data.objects.get('Badge_0')
    if b0 is not None:
        mw_b0 = b0.matrix_world.copy()
        mw_b0.translation.y += 0.045
        mw_b0.translation.z -= 0.045
        b0.matrix_world = mw_b0
        for p in b0.data.polygons:
            p.use_smooth = False

    # ---- B. Flush Raycasted Gloss-Black Corner Air-Curtain Intakes (`Intake_Front_L/R_Assembly`) ----
    # First tuck Body's strictly inward-facing corner-intake recess return wall vertices cleanly outboard & aft
    # behind the pitch-black inner sleeve (ZERO red vertical ribbon inside outer intake, ZERO exterior sawtooth!).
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

    # Raycast EVERY perimeter sample onto real Body cheek so outer bezel tucks smoothly INSIDE Body (ZERO floating
    # lower-outer L-bracket!) AND build an airtight matte-black VehicleVoid inner sleeve hiding all red pocket walls!
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_ck = bmesh.new()
        # Mats: 0=VehicleTrimGloss, 1=VehicleTrimSatin, 2=VehicleVoid
        ih = bpy.data.objects.get(f'Intake_Front_{side}_Housing')
        if ih is not None:
            ibb = [ih.matrix_world @ Vector(c) for c in ih.bound_box]
            ix_in = min(abs(p.x) for p in ibb) + 0.004
            ix_out = max(abs(p.x) for p in ibb) - 0.004
            iz_lo = min(p.z for p in ibb) + 0.004
            iz_hi = max(p.z for p in ibb) - 0.004
        else:
            ix_in, ix_out, iz_lo, iz_hi = 0.604, 0.856, 0.272, 0.464

        cx_m = 0.5 * (ix_in + ix_out)
        cz_m = 0.5 * (iz_lo + iz_hi)

        def cheek_surf_y(ax, zz):
            # Probe real sculpted Body bumper surface just outside the opening if ray hits cheek, else smooth fit!
            h_f, _, _, _ = body_bvh.ray_cast(Vector((sx * ax, -3.5, zz)), Vector((0, 1, 0)), 2.0)
            if h_f is not None and h_f.y < -2.18:
                return h_f.y
            return -2.416 + 0.165 * (ax * ax) + 0.056 * (max(0.0, ax - 0.56) ** 1.35)

        c_pts = [
            (ix_in + 0.010, iz_lo),
            (ix_out - 0.014, iz_lo + 0.008),
            (ix_out - 0.002, iz_hi - 0.014),
            (ix_out - 0.028, iz_hi + 0.002),
            (ix_in + 0.006,  iz_hi - 0.006),
            (ix_in,          iz_lo + 0.020),
        ]
        bez_2d = rounded_poly_2d(c_pts, fillet=0.022, arc_steps=4, edge_steps=4)
        ring_outer, ring_crown, ring_inner, ring_deep = [], [], [], []
        # Pre-sample smooth Y along the perimeter by probing slightly outside the opening rim onto solid Body!
        raw_ys = []
        for ax, zz in bez_2d[:-1]:
            dx_c, dz_c = ax - cx_m, zz - cz_m
            ax_probe = cx_m + dx_c * 1.12
            zz_probe = cz_m + dz_c * 1.12
            raw_ys.append(cheek_surf_y(ax_probe, zz_probe))
        sm_ys = raw_ys[:]
        n_b = len(sm_ys)
        for _ in range(3):
            tmp = sm_ys[:]
            for k in range(n_b):
                sm_ys[k] = 0.25 * tmp[(k - 1) % n_b] + 0.50 * tmp[k] + 0.25 * tmp[(k + 1) % n_b]

        for k, (ax, zz) in enumerate(bez_2d[:-1]):
            yf = sm_ys[k]
            dx_c, dz_c = ax - cx_m, zz - cz_m
            # Outer lip buried +12 mm INSIDE Body (ZERO protruding L-bracket!), tight inner wall covering 100% of pocket rim!
            ring_outer.append(Vector((sx * (cx_m + dx_c * 1.07), yf + 0.014, cz_m + dz_c * 1.06)))
            ring_crown.append(Vector((sx * (cx_m + dx_c * 1.00), yf + 0.001, cz_m + dz_c * 1.00)))
            ring_inner.append(Vector((sx * (cx_m + dx_c * 0.95), yf + 0.012, cz_m + dz_c * 0.94)))
            ring_deep.append( Vector((sx * (cx_m + dx_c * 0.91), yf + 0.056, cz_m + dz_c * 0.90)))
        CP.add_loft(bm_ck, [ring_outer, ring_crown, ring_inner], mat_idx=0, cap_start=False, cap_end=False, smooth=True)
        # Airtight matte pitch-black VehicleVoid inner sleeve covering 100% of red inner bumper flange behind slats!
        CP.add_loft(bm_ck, [ring_inner, ring_deep], mat_idx=2, cap_start=False, cap_end=False, smooth=False)
        # Flush matte-black outer blind sleeve tucked directly behind ring_crown (+3 mm aft) -> ZERO red corner hairline!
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

        # Bold central gloss-black horizontal aero splitter blade + 2 recessed satin louver bars (`ref_sedansport_front34.jpg`!)
        for frac, mat_b, y_add, ht in ((0.28, 1, 0.018, 0.0042), (0.52, 0, 0.008, 0.0062), (0.76, 1, 0.018, 0.0042)):
            wz = iz_lo + (iz_hi - iz_lo) * frac
            w_rings = []
            for k in range(7):
                u = k / 6.0
                ax = (ix_in + 0.014) + (ix_out - ix_in - 0.032) * u
                yf = cheek_surf_y(ax, wz) + y_add
                w_rings.append([
                    Vector((sx * ax, yf,         wz + ht)),
                    Vector((sx * ax, yf + 0.034, wz + ht * 0.6)),
                    Vector((sx * ax, yf + 0.034, wz - ht * 0.6)),
                    Vector((sx * ax, yf,         wz - ht)),
                ])
            CP.add_loft(bm_ck, w_rings, mat_idx=mat_b, cap_start=True, cap_end=True, smooth=True)

        # Crisp angled outer gloss-black boomerang air-curtain vane tucked cleanly inside pocket
        fin_rings = []
        for k in range(6):
            u = k / 5.0
            zz = iz_lo + 0.014 + (iz_hi - iz_lo - 0.028) * u
            ax = (ix_out - 0.068) + 0.022 * (u ** 1.1)
            yf = cheek_surf_y(ax, zz) + 0.010
            fin_rings.append([
                Vector((sx * (ax - 0.0055), yf,         zz)),
                Vector((sx * (ax + 0.0055), yf,         zz)),
                Vector((sx * (ax + 0.0042), yf + 0.034, zz)),
                Vector((sx * (ax - 0.0042), yf + 0.034, zz)),
            ])
        CP.add_loft(bm_ck, fin_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)

        # Strictly clamp ALL outer intake collar vertices safely inboard of Body outer cheek silhouette!
        for v in bm_ck.verts:
            if abs(v.co.x) > 0.74:
                h_ck, _, _, _ = body_bvh.ray_cast(Vector((sx * 2.0, v.co.y, v.co.z)), Vector((-sx, 0, 0)), 3.0)
                if h_ck is not None and abs(v.co.x) > abs(h_ck.x) - 0.0045:
                    v.co.x = sx * (abs(h_ck.x) - 0.0045)

        bmesh.ops.remove_doubles(bm_ck, verts=bm_ck.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_ck, faces=bm_ck.faces)
        CP.create_mesh_obj(
            f'Intake_Front_{side}_Assembly', bm_ck,
            [mats['trim_gloss'], mats['trim_satin'], mats['void']],
            smooth_angle_deg=38.0
        )

    # ---- C. Full-Width Gloss-Black Slatted Lower Center Grille (`Intake_Lower_Assembly`) ----
    bm_low = bmesh.new()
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
    bmesh.ops.remove_doubles(bm_low, verts=bm_low.verts, dist=1e-5)
    CP.create_mesh_obj('Intake_Lower_Assembly', bm_low, [mats['void'], mats['trim_gloss']], smooth_angle_deg=35.0)

    # ---- D. Contoured Wide Gloss-Black Motorsport Front Aero Splitter (`SportSplitter` — kept on LOD0/1/2!) ----
    # Matches `ref_sedansport_front34.jpg` & `ref_sedansport_side.jpg`: sleek proud lower front chin blade
    # sweeping across full bumper width (`|x|<=0.85`) with sculpted side corner winglets (`Z≈0.194..0.214`)!
    bm_sp = bmesh.new()
    sp_rings = []
    n_sp = 28
    for i in range(n_sp + 1):
        t = -1.0 + 2.0 * (i / n_sp)
        ax = abs(t) * 0.855
        xx = math.copysign(ax, t)
        # Follow sculpted lower chin contour cleanly and project subtly proud (-22 mm fwd in center, wrapping tight around corners!)
        yf_base = -2.416 + 0.165 * (xx * xx) + 0.048 * (abs(t) ** 3.2)
        protrude = 0.024 * (1.0 - 0.22 * (abs(t) ** 2))
        yf = yf_base - protrude
        z_base = 0.200 + 0.010 * (abs(t) ** 2.4)
        # Crisp upward edge thickness
        sp_rings.append([
            Vector((xx, yf,          z_base + 0.009)),
            Vector((xx, yf + 0.095,  z_base + 0.016)),
            Vector((xx, yf + 0.095,  z_base - 0.003)),
            Vector((xx, yf + 0.004,  z_base - 0.005)),
        ])
    CP.add_loft(bm_sp, sp_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
    # Crisp subtle motorsport side splitter winglets wrapping up the outer corners (`ref_sedansport_front34.jpg`!)
    for sx in (-1.0, 1.0):
        wg_rings = []
        for k in range(5):
            u = k / 4.0
            xx = sx * (0.835 + 0.022 * u)
            yf_b = -2.416 + 0.165 * (xx * xx) + 0.048
            yy_f = yf_b - 0.014 + 0.030 * u
            yy_r = yf_b + 0.145
            zb = 0.204 + 0.005 * u
            zt = 0.214 + 0.036 * (u ** 1.3)
            wg_rings.append([
                Vector((xx, yy_f, zt)),
                Vector((xx, yy_r, zt + 0.004)),
                Vector((xx, yy_r, zb)),
                Vector((xx, yy_f, zb)),
            ])
        CP.add_loft(bm_sp, wg_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
    bmesh.ops.remove_doubles(bm_sp, verts=bm_sp.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_sp, faces=bm_sp.faces)
    CP.create_mesh_obj('SportSplitter', bm_sp, [mats['trim_gloss']], smooth_angle_deg=36.0)

    # ---- E. Repaint Old Euro Black Plate-Pad to VehiclePaint + Reseat PlateFront cleanly below Hex Grille ----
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
# 3. Contoured Gloss-Black Motorsport Extended Side Skirts (`SportSkirt_L/R`)
# ---------------------------------------------------------------------------

def build_sport_side_skirts(body_bvh, mats):
    """Build sleek contoured piano-gloss-black lower aero side skirt blades (`SportSkirt_L/R`)
    raycast-fitted 0.0 mm flush beneath the sculpted crimson lower rockers (`ref_sedansport_side.jpg`
    & `ref_sedansport_front34.jpg`), tapering into a crisp upswept rear-arch aero winglet!
    """
    CP.remove_by_prefix(('SportSkirt_',))
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm = bmesh.new()
        rings = []
        n_y = 22
        y0, y1 = -1.04, 0.94
        for i in range(n_y + 1):
            u = i / n_y
            yy = y0 + (y1 - y0) * u
            # Probe exact sculpted Body rocker sill X at z=0.255
            h, _, _, _ = body_bvh.ray_cast(Vector((sx * 2.0, yy, 0.255)), Vector((-sx, 0, 0)), 3.0)
            x_sill = abs(h.x) if (h is not None and abs(h.x) > 0.78) else 0.875
            # Smooth front/rear taper + subtle motorsport outward aero blade extension (+14 mm proud)
            end_env = min(1.0, u / 0.08, (1.0 - u) / 0.08)
            rear_flare = 0.012 * (max(0.0, (u - 0.78) / 0.22) ** 1.5)
            x_out = x_sill + (0.013 + rear_flare) * end_env
            x_in = x_sill - 0.055
            z_top = 0.244 + 0.024 * (max(0.0, (u - 0.82) / 0.18) ** 1.4)
            z_bot = 0.204
            rings.append([
                Vector((sx * (x_sill - 0.008), yy, z_top)),
                Vector((sx * x_out,            yy, z_top - 0.010)),
                Vector((sx * (x_out - 0.004),  yy, z_bot)),
                Vector((sx * x_in,             yy, z_bot)),
            ])
        CP.add_loft(bm, rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        CP.create_mesh_obj(f'SportSkirt_{side}', bm, [mats['trim_gloss']], smooth_angle_deg=36.0)


# ---------------------------------------------------------------------------
# 4. Motorsport Rear Fascia: Gloss-Black Finned Diffuser, Staggered Quad Round
#    Chrome Exhausts, Gloss-Black DeckSpoiler & Gloss-Black Plate Cove
# ---------------------------------------------------------------------------

def build_sport_rear_fascia(body_bvh, trunk_pivot, mats):
    """Build the photoreal motorsport rear fascia matching `ref_sedansport_rear34.jpg`:
      - Aggressive gloss-black sculpted rear aero diffuser (`SportDiffuser`) with 4 crisp swept
        vertical aero strakes and wide arched quad-exhaust tunnels.
      - Staggered QUAD ROUND slash-cut double-walled bright-chrome exhaust tips (`Exhaust_L_Tip` &
        `Exhaust_R_Tip`, Ø 88 mm outer lip + deep dark soot-black bore — preserved on LOD0/1/2!).
      - Gloss-black flush contoured ducktail lip spoiler (`DeckSpoiler`, parented to `Trunk`!).
      - Dark smoked-gunmetal diamond trunk crest on piano-gloss medallion (`Badge_1` hidden).
      - Gloss-black spacious trapezoidal rear plate cove (`Plate_Rear_Housing`, `Z[0.520, 0.758]`)
        nesting `PlateRear` (3.55 mm proud!), mitered frame, and overhead lamps cleanly inside!
      - Slim dark-bezeled curved ruby rear reflectors + subtle outer bumper vertical aero accents.
    """
    CP.remove_by_prefix((
        'ExhaustChrome', 'DiffuserChrome', 'RearBumperChrome', 'RearDiffuser_Assembly',
        'Exhaust_L_Tip', 'Exhaust_R_Tip', 'Exhaust_L_Housing', 'Exhaust_R_Housing',
        'SportDiffuser', 'SportExhaust', 'DeckSpoiler',
        'Trunk_EmblemAndTrim', 'Trunk_LipSpoiler', 'PlateRear_Frame', 'PlateRear_Lamps',
        'RearReflector_Bezels',
    ))

    def rear_y(x, z):
        h, _, _, _ = body_bvh.ray_cast(Vector((x, 3.5, z)), Vector((0, -1, 0)), 2.5)
        if h is not None:
            return h.y
        return 2.340 - 0.16 * (x * x)

    # ---- A. Aggressive Piano-Gloss-Black Finned Rear Aero Diffuser (`SportDiffuser`) ----
    bm_d = bmesh.new()
    # Mats: 0=VehicleTrimGloss, 1=VehicleVoid
    n_x = 40
    val_rings = []
    for i in range(n_x + 1):
        t = -1.0 + 2.0 * (i / n_x)
        xx = t * 0.740
        ax = abs(xx)
        # Wide clean arched quad-exhaust cutouts (`|x| in [0.340, 0.648]`) with >=10 mm clearance above Ø 88 mm tips!
        ex_env = 0.0
        if 0.340 < ax < 0.648:
            e_in = min(1.0, (ax - 0.340) / 0.028)
            e_out = min(1.0, (0.648 - ax) / 0.028)
            ex_env = e_in * e_out
        outer_t = max(0.0, (ax - 0.61) / 0.130)
        outer_lift = 0.088 * (outer_t ** 1.35)
        z_top_in = 0.392
        z_top_face = 0.382
        z_bot_solid = min(0.360, 0.222 + outer_lift)
        z_bot = z_bot_solid + (0.344 - z_bot_solid) * ex_env
        z_mid = (z_top_face + z_bot) * 0.5
        y_top_in = rear_y(xx, z_top_in) - 0.014
        y_top_face = rear_y(xx, z_top_face) + 0.008
        y_mid = rear_y(xx, z_mid) + 0.014 * (1.0 - 0.65 * ex_env)
        y_bot = rear_y(xx, z_bot) + 0.010 - 0.014 * outer_t
        val_rings.append([
            Vector((xx, y_top_in,      z_top_in)),
            Vector((xx, y_top_face,    z_top_face)),
            Vector((xx, y_mid,         z_mid)),
            Vector((xx, y_bot,         z_bot)),
            Vector((xx, y_bot - 0.085, z_bot)),
        ])
    CP.add_loft(bm_d, val_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)

    # 4 Bold Sculpted Motorsport Aero Diffuser Strakes (`|x| = 0.095, 0.255`) matching `ref_sedansport_rear34.jpg`!
    for fx in (-0.255, -0.095, 0.095, 0.255):
        yb_t = rear_y(fx, 0.368) + 0.010
        yb_b = rear_y(fx, 0.226) + 0.016
        fw = 0.0085
        fin_rings = [
            [
                Vector((fx - fw * 0.7, yb_t - 0.032, 0.368)),
                Vector((fx + fw * 0.7, yb_t - 0.032, 0.368)),
                Vector((fx + fw * 0.5, yb_t + 0.022, 0.360)),
                Vector((fx - fw * 0.5, yb_t + 0.022, 0.360)),
            ],
            [
                Vector((fx - fw,       yb_b - 0.105, 0.206)),
                Vector((fx + fw,       yb_b - 0.105, 0.206)),
                Vector((fx + fw * 0.6, yb_b + 0.036, 0.214)),
                Vector((fx - fw * 0.6, yb_b + 0.036, 0.214)),
            ],
        ]
        CP.add_loft(bm_d, fin_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=False)

    # Crisp dark matte VehicleVoid tunnel backing & upper soffit behind each quad-exhaust pocket (ZERO glossy clip!)
    for sx in (-1.0, 1.0):
        t_rings = []
        for k in range(5):
            ax = 0.352 + (0.638 - 0.352) * (k / 4.0)
            yb = rear_y(sx * ax, 0.285) - 0.048
            t_rings.append([
                Vector((sx * ax, yb + 0.038, 0.340)),
                Vector((sx * ax, yb,         0.340)),
                Vector((sx * ax, yb,         0.230)),
                Vector((sx * ax, yb - 0.042, 0.230)),
                Vector((sx * ax, yb - 0.042, 0.352)),
            ])
        CP.add_loft(bm_d, t_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=False)

    bmesh.ops.remove_doubles(bm_d, verts=bm_d.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_d, faces=bm_d.faces)
    CP.create_mesh_obj('SportDiffuser', bm_d, [mats['trim_gloss'], mats['void']], smooth_angle_deg=35.0)

    # ---- B. Staggered QUAD ROUND Slash-Cut Double-Walled Chrome Exhaust Tips (`Exhaust_L_Tip` & `Exhaust_R_Tip`) ----
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_e = bmesh.new()
        # Mats: 0=VehicleChrome (polished outer rolled wall & slash lip), 1=VehicleVoid (deep soot bore), 2=VehicleMetalDark (muffler barrel)
        z_tip = 0.264
        r_out = 0.0435
        r_lip = 0.0405
        r_in = 0.0355
        n_seg = 24
        for ax_c, y_stagger in ((0.432, 0.016), (0.542, 0.000)):
            cx = sx * ax_c
            y_face = rear_y(cx, z_tip) + 0.022 + y_stagger
            # Profile stations along Y (from deep back barrel -> rolled chrome outer wall -> inner lip -> deep soot bore!)
            # Add sleek motorsport slash-cut bevel (`+0.009 * sin(ang)` so top of tip overhangs bottom gracefully!)
            stations = [
                (r_out - 0.002, y_face - 0.105, 0.0, 2),
                (r_out,         y_face - 0.006, 0.85, 0),
                (r_out - 0.001, y_face + 0.002, 1.00, 0),
                (r_lip,         y_face + 0.004, 1.00, 0),
                (r_in,          y_face - 0.001, 0.90, 0),
                (r_in - 0.001,  y_face - 0.075, 0.0, 1),
            ]
            ring_verts = []
            for rr, yy_b, slash_w, _ in stations:
                ring = []
                for k in range(n_seg):
                    ang = 2.0 * math.pi * k / n_seg
                    xx = cx + rr * math.cos(ang)
                    zz = z_tip + rr * math.sin(ang)
                    # Subtle top overhang slash-cut + plan-view outward angle matching bumper sweep!
                    yy = yy_b + slash_w * (0.0095 * math.sin(ang) - 0.0055 * sx * math.cos(ang))
                    ring.append(bm_e.verts.new((xx, yy, zz)))
                ring_verts.append(ring)
            for s_i in range(len(ring_verts) - 1):
                ra, rb = ring_verts[s_i], ring_verts[s_i + 1]
                mi = stations[s_i + 1][3]
                for k in range(n_seg):
                    k2 = (k + 1) % n_seg
                    f = bm_e.faces.new((ra[k], ra[k2], rb[k2], rb[k]))
                    f.material_index = mi
                    f.smooth = True
            # Cap deep soot-black optical bore end
            vc = bm_e.verts.new((cx, y_face - 0.076, z_tip))
            last_r = ring_verts[-1]
            for k in range(n_seg):
                k2 = (k + 1) % n_seg
                f = bm_e.faces.new((last_r[k2], last_r[k], vc))
                f.material_index = 1
                f.smooth = False
        bmesh.ops.remove_doubles(bm_e, verts=bm_e.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_e, faces=bm_e.faces)
        CP.create_mesh_obj(
            f'Exhaust_{side}_Tip', bm_e,
            [mats['chrome'], mats['void'], mats['metal_dark']],
            smooth_angle_deg=42.0
        )

    # ---- C. Clean Curved Ruby Rear Reflectors in Closed Dark Bezels ----
    bm_rf = bmesh.new()
    for side, sx in (('L', 1.0), ('R', -1.0)):
        ref_ob = bpy.data.objects.get(f'RearReflector_{side}.000')
        if ref_ob is None:
            continue
        mw = ref_ob.matrix_world
        inv = mw.inverted()
        for v in ref_ob.data.vertices:
            w = mw @ v.co
            h_rf, _, _, _ = body_bvh.ray_cast(Vector((w.x, 3.5, w.z)), Vector((0, -1, 0)), 2.5)
            if h_rf is not None:
                w.y = h_rf.y + 0.0022
            v.co = inv @ w
        ref_ob.data.update()
        ref_ob.data.materials.clear()
        ref_ob.data.materials.append(mats['tail_lens'])
        CP.apply_class_a_normals(ref_ob, crease_deg=45.0)
        bb = [mw @ Vector(c) for c in ref_ob.bound_box]
        x0, x1 = min(p.x for p in bb), max(p.x for p in bb)
        z0, z1 = min(p.z for p in bb), max(p.z for p in bb)
        zm = 0.5 * (z0 + z1)
        hz = 0.5 * (z1 - z0) + 0.0038
        bez_rings = []
        for k in range(7):
            xx = (x0 - 0.004) + ((x1 + 0.004) - (x0 - 0.004)) * (k / 6.0)
            yb = rear_y(xx, zm)
            bez_rings.append([
                Vector((xx, yb - 0.003,  zm + hz)),
                Vector((xx, yb + 0.0035, zm + hz * 0.78)),
                Vector((xx, yb + 0.0035, zm - hz * 0.78)),
                Vector((xx, yb - 0.003,  zm - hz)),
            ])
        CP.add_loft(bm_rf, bez_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
    bmesh.ops.remove_doubles(bm_rf, verts=bm_rf.verts, dist=1e-5)
    CP.create_mesh_obj('RearReflector_Bezels', bm_rf, [mats['trim_gloss']], smooth_angle_deg=40.0)

    # ---- D. Gloss-Black Flush Contoured Ducktail Trunk Lip Spoiler (`DeckSpoiler`, parented to `Trunk`!) ----
    # Matches `ref_sedansport_rear34.jpg` & `ref_sedansport_side.jpg`: sculpted piano-gloss-black lip spoiler
    # spanning cleanly across the trunk trailing edge with subtle central aerodynamic dip and crisp kick!
    tskin = bpy.data.objects.get('TrunkSkin')
    if tskin is not None:
        tbvh = build_body_bvh([tskin])
        bm_sp = bmesh.new()
        n_s = 26
        sp_rings = []
        for i in range(n_s + 1):
            t = -1.0 + 2.0 * (i / n_s)
            xx = t * 0.505
            ax = abs(t)
            # Subtle sporty M-style central dip + bold lifted outboard trailing kicks (`ref_sedansport_rear34.jpg`!)
            kick_env = (1.0 - (ax ** 3.2)) * (0.86 + 0.14 * math.sin(ax * math.pi * 0.85))
            # Sample exact sculpted TrunkSkin deck crown near trailing edge
            h_f, _, _, _ = tbvh.ray_cast(Vector((xx, 2.275, 1.5)), Vector((0, 0, -1)), 1.5)
            h_r, _, _, _ = tbvh.ray_cast(Vector((xx, 2.345, 1.5)), Vector((0, 0, -1)), 1.5)
            z_f = (h_f.z - 0.001) if h_f is not None else 1.040
            z_r = (h_r.z + 0.001) if h_r is not None else 1.028
            y_edge = 2.362 - 0.022 * (ax * ax)
            kick_h = 0.030 * kick_env
            kick_y = 0.036 * kick_env
            sp_rings.append([
                Vector((xx, y_edge - 0.088, z_f)),
                Vector((xx, y_edge - 0.032, z_f + kick_h * 0.52)),
                Vector((xx, y_edge + kick_y, z_r + kick_h)),
                Vector((xx, y_edge + kick_y + 0.003, z_r + kick_h - 0.008)),
                Vector((xx, y_edge + 0.006, z_r - 0.005)),
                Vector((xx, y_edge - 0.088, z_f - 0.006)),
            ])
        CP.add_loft(bm_sp, sp_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm_sp, verts=bm_sp.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_sp, faces=bm_sp.faces)
        CP.create_mesh_obj(
            'DeckSpoiler', bm_sp, [mats['trim_gloss']],
            parent=trunk_pivot, local_space=False, smooth_angle_deg=34.0
        )

    # ---- E. Dark Smoked-Gunmetal Diamond Trunk Emblem on Piano-Gloss Medallion (`Trunk_EmblemAndTrim`) ----
    bm_tr = bmesh.new()
    ez = 0.905
    ey = rear_y(0.0, ez) + 0.004
    # Subtle circular piano-gloss medallion backing + dark-gunmetal beveled diamond crest (`ref_sedansport_rear34.jpg`!)
    CP.add_cylinder(bm_tr, 0.038, 0.035, 0.008, (0.0, ey - 0.001, ez), axis='Y', segs=24, mat_idx=0)
    for mat_i, sc, dy_off, thick in ((1, 0.94, 0.0035, 0.0055), (2, 0.72, 0.0055, 0.0035)):
        d_f = [
            Vector((0.0,         ey + dy_off, ez + 0.036 * sc)),
            Vector((0.025 * sc,  ey + dy_off, ez)),
            Vector((0.0,         ey + dy_off, ez - 0.036 * sc)),
            Vector((-0.025 * sc, ey + dy_off, ez)),
        ]
        d_b = [p - Vector((0, thick, 0)) for p in d_f]
        CP.add_loft(bm_tr, [d_b, d_f], mat_idx=mat_i, cap_start=True, cap_end=True, smooth=False)
    bmesh.ops.remove_doubles(bm_tr, verts=bm_tr.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_tr, faces=bm_tr.faces)
    CP.create_mesh_obj(
        'Trunk_EmblemAndTrim', bm_tr,
        [mats['trim_gloss'], mats['metal_dark'], mats['alloy']],
        parent=trunk_pivot, local_space=False, smooth_angle_deg=35.0
    )

    # Hide baseline Badge_1 cleanly IN WORLD SPACE inside TrunkSkin
    b1 = bpy.data.objects.get('Badge_1')
    if b1 is not None:
        mw_b1 = b1.matrix_world.copy()
        mw_b1.translation.y -= 0.032
        b1.matrix_world = mw_b1
        for p in b1.data.polygons:
            p.use_smooth = False

    # ---- F. Gloss-Black Spacious Trapezoidal Rear Plate Cove (`Z[0.520, 0.758]`) + Nested PlateRear (3.55 mm!) ----
    # Matching `ref_sedansport_rear34.jpg`: piano-gloss-black trapezoidal rear license-plate insert!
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
        prh.data.materials.append(mats['trim_gloss'])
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

    # Gather ALL exterior bodywork, moving panels, glass, seals, lamps & trim strips moving together under ONE field
    sculpt_targets = []
    skip_prefixes = (
        'Wheel_', 'Seat_', 'SeatMesh_', 'Dash', 'Console', 'Steering', 'Cabin_', 'Engine_', 'Fan_',
        'FloorPan', 'DoorCard_', 'Screen_', 'PlateFront', 'PlateRear', 'Badge_',
        'Sport', 'DeckSpoiler',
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

    # Push HoodSkin's inner VehicleTrimBlack under-hood liner safely down (-34 mm Z)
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

    # Push TrunkSkin's inner backing safely forward/down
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

    # Smoothly expand Body's rear license-plate cutout (`Z[0.525, 0.760]`), add crisp motorsport lower rear overhang tuck,
    # push lower exhaust-cutout rim safely forward (ZERO clip above quad exhausts!), AND run 8-pass full-width Class-A
    # Laplacian fairing across the entire rear bumper cheeks (`|x| < 0.86`, `Z[0.37, 0.83]`) -> ZERO horizontal pillow waves!
    if body is not None:
        bme = body.data; bmw = body.matrix_world; binv = bmw.inverted()
        z_mid_b = 0.638

        def _ss(e0, e1, val):
            t = max(0.0, min(1.0, (val - e0) / (e1 - e0)))
            return t * t * (3.0 - 2.0 * t)

        for v in bme.vertices:
            w = bmw @ v.co
            changed_v = False
            # 1) Sport lower rear overhang tuck (eliminates bulbous vertical overhang in Side Profile Row 3!)
            if w.y > 1.82 and w.z < 0.50:
                t_low = _ss(0.50, 0.22, w.z)
                w.y -= 0.046 * (t_low ** 1.25) * _ss(1.82, 2.30, w.y)
                changed_v = True
            # 2) Clear lower Body exhaust-cutout rim cleanly behind SportDiffuser arch (ZERO clip above inner left pipe!)
            if 0.33 < abs(w.x) < 0.66 and w.y > 2.15 and w.z < 0.365:
                wt_e = _ss(0.365, 0.325, w.z) * _ss(0.33, 0.36, abs(w.x)) * _ss(0.66, 0.62, abs(w.x))
                w.y -= 0.036 * wt_e
                changed_v = True
            # 3) Expand rear license-plate opening vertically (`Z[0.525, 0.760]`) WHILE following natural vertical bumper crown
            #    curvature in Y (prevents +13 mm horizontal bulge above the upper corners of Plate_Rear_Housing!)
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

        # 16-pass full-width Class-A rear bumper Y-fairing (kills ALL horizontal cheek pillowing & diffuser-top crease!)
        bm_f = bmesh.new()
        bm_f.from_mesh(bme)
        # Strictly exclude cutout boundary vertices and interior plate pocket verts so Plate_Rear_Housing border stays crisp
        rear_fair_vs = [
            v for v in bm_f.verts
            if not v.is_boundary and (bmw @ v.co).y > 2.18 and 0.370 < (bmw @ v.co).z < 0.845 and (
                (0.265 < abs((bmw @ v.co).x) < 0.860)
                or (abs((bmw @ v.co).x) <= 0.265 and ((bmw @ v.co).z > 0.752 or (bmw @ v.co).z < 0.515))
            )
        ]
        if rear_fair_vs:
            for fac in (0.50, 0.50, 0.48, 0.48, 0.46, 0.46, 0.44, 0.44, 0.42, 0.40, 0.38, 0.36, 0.34, 0.32, 0.30, 0.28):
                bmesh.ops.smooth_vert(bm_f, verts=rear_fair_vs, factor=fac, use_axis_x=False, use_axis_y=True, use_axis_z=False)
            # 3 gentle Z-spacing passes strictly beside plate cove flanks so triangle flow stays silky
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
# 6. Main `sedanSport` Class-A Enhancement Pipeline
# ---------------------------------------------------------------------------

def main():
    args = parse_args()
    out_dir = Path(args['out_dir'])
    out_dir.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args['src'])

    bpy.context.scene['vehicleFrame'] = 'lhd-v1'
    tris_before = total_scene_tris()
    print(f'START sedanSport-lod0.glb: {tris_before:,} tris, {len(bpy.data.objects)} objects')

    # 1. Calibrate ALL canonical Vehicle* PBR materials (deep liquid ruby-crimson + shadowline gloss black + forged gunmetal + red calipers!)
    mats = CP.calibrate_standard_materials(
        paint_color=(0.082, 0.0016, 0.0030),      # deep moody metallic oxblood-crimson matching `ref_sedansport_*.jpg`!
        caliper_color=(0.58, 0.012, 0.012),       # anodized crimson-red 4-piston motorsport calipers!
        caliper_metallic=0.38,
        caliper_rough=0.22,
    )
    # Forged dark satin titanium-gunmetal alloy wheels (`ref_sedansport_front34.jpg` & `side.jpg`!)
    mats['alloy'] = CP.ensure_vehicle_material(
        'VehicleAlloy', (0.092, 0.097, 0.106), metallic=0.88, roughness=0.26, coat=0.35, coat_rough=0.06
    )
    mats['alloy_dark'] = CP.ensure_vehicle_material(
        'VehicleAlloyDark', (0.036, 0.039, 0.044), metallic=0.86, roughness=0.32, coat=0.18, coat_rough=0.10
    )
    # Brushed cast-iron sport brake discs (eliminates bright silver glare behind dark forged Y-spokes!)
    mats['brake_disc'] = CP.ensure_vehicle_material(
        'VehicleBrakeDisc', (0.45, 0.47, 0.49), metallic=0.82, roughness=0.33, coat=0.10, coat_rough=0.18
    )
    mats['metal_dark'] = CP.ensure_vehicle_material(
        'VehicleMetalDark', (0.26, 0.27, 0.29), metallic=0.90, roughness=0.22, coat=0.45, coat_rough=0.04
    )
    # Deep smoked translucent ruby crystal taillamps revealing glowing 3D internal LED signature blades!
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

    # 3. Full Shadowline Gloss-Black Coupe DLO + Unified Hofmeister C-Pillar Sail + Windshield Frit + CHMSL
    build_sport_shadowline_dlo_and_hofmeister(body_bvh, mats)

    # 4. 19.5" Forged Satin-Gunmetal Twin-5 Y-Spoke Concave Alloys (exact R=0.340 m, rim_r=0.264 m, flush sport stance!)
    wheel_specs = [
        ('FL',  1.0, 0.205,  1.0),
        ('FR', -1.0, 0.205,  1.0),
        ('RL',  1.0, 0.196, -1.0),
        ('RR', -1.0, 0.196, -1.0),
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
            width=0.246,
            rim_r=0.264,
            pivot_obj=piv,
            spin_obj=spin,
            mats=mats,
            style='twin_y_10',
            rotor_r=rotor_r,
            caliper_side_y=cal_y,
            x_center_offset=sx * 0.016,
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

    # 6. Shadowline Piano-Gloss-Black Clamshell Side Mirrors with LED Signal Strip (`ref_sedansport_front34.jpg`!)
    CP.remove_by_prefix(('Mirror_L_', 'Mirror_R_'))
    for side, code, sx in (('L', 'FL', 1.0), ('R', 'FR', -1.0)):
        door_piv = bpy.data.objects.get(f'Door_{code}')
        panel_ob = bpy.data.objects.get(f'Panel_{code}')
        if door_piv is None or panel_ob is None:
            continue
        pbvh = build_body_bvh([panel_ob])
        h, _, _, _ = pbvh.ray_cast(Vector((sx * 2.0, -0.785, 0.935)), Vector((-sx, 0, 0)), 3.0)
        anchor = h if h is not None else Vector((sx * 0.880, -0.785, 0.935))
        CP.build_photoreal_mirror(side, sx, door_piv, anchor, mats, cap_mat=mats['trim_gloss'])

    # 7. Shadowline Gloss-Black Sculpted Sport Door Pull Handles (gloss black on BOTH LOD0 AND LOD1!)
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
        CP.build_photoreal_door_handle(code, sx, yc, zc, door_piv, pbvh, mats, accent_mat=mats['trim_gloss'])
        # Assign VehicleTrimGloss directly to Handle_XX so sport door handles stay gloss black even on LOD1!
        h_ob = bpy.data.objects.get(f'Handle_{code}')
        if h_ob is not None and h_ob.type == 'MESH':
            h_ob.data.materials.clear()
            h_ob.data.materials.append(mats['trim_gloss'])
            h_ob.data.update()

    # 8. Dual Aero Windshield Wipers + Body-Colored Crimson Shark-Fin Roof Antenna (`ref_sedansport_rear34.jpg`!)
    CP.remove_by_prefix(('Wiper_', 'RoofAntenna'))
    ws = bpy.data.objects.get('Windscreen')
    if ws is not None:
        CP.build_windshield_wipers(ws, mats)
    CP.build_shark_fin_antenna(body_bvh, y_pos=0.98, mats=mats, fin_mat=mats['paint'])

    # 9. Shadowline Hex Honeycomb Grille + Corner Air Curtains + Contoured Gloss-Black Front Splitter
    build_sport_front_fascia(body_bvh, mats)

    # 10. Contoured Gloss-Black Extended Aero Side Skirts (`SportSkirt_L/R`)
    build_sport_side_skirts(body_bvh, mats)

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

    # 12. Dark Smoked-Ruby 3D Layered Taillamps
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

    # 13. Motorsport Rear Fascia: Finned Gloss Diffuser, Quad Round Chrome Exhausts, Gloss DeckSpoiler & Gloss Plate Cove
    build_sport_rear_fascia(body_bvh, trunk_piv, mats)

    # 14. Visible Cabin Interior (Rearview Mirror, Sun Visors, Bolstered Sport Seats, Digital Dash)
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
    print(f'ENHANCED sedanSport-lod0: {tris_after:,} tris (delta {tris_after - tris_before:+,}, cap 147,000), {len(bpy.data.objects)} objects')
    if tris_after > 147000:
        raise RuntimeError(f'LOD0 triangle cap exceeded: {tris_after} > 147000!')

    # 17. Save inspectable .blend + export staged sedanSport-lod0.glb
    blend_path = out_dir / 'sedanSport.blend'
    glb_path = out_dir / 'sedanSport-lod0.glb'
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
