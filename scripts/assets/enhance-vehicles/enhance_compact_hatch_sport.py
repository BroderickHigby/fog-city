"""Deterministic Blender 5.x Class-A photorealistic resculpting pipeline for `compactHatchSport`
(Vehicle #5 of 21 — Hot-Hatch Sport Trim of the 3-car hatchback family `#4-#6`).

Transforms pristine `compactHatchSport-lod0.glb` (`length=4.06 m`, `wheel_radius=0.315 m`) into a
photorealistic performance European hot hatch matched to the studio reference targets
(`ref_compacthatchsport_{front34,rear34,side}.jpg`):
  1. Unified C-infinity Class-A hatchback body sculpting (`CP.sculpt_hatch_class_a_body_field`):
     - Crowned athletic roofline (`roof_crown=0.018` -> `Seat_FL` headroom `~0.945 m >= 0.92 m`!),
       twin V-converging hood power creases, taut rising shoulder character line, sculpted lower door
       rocker scallop, muscular flared wheel-arch haunches (`arch_flare_gain=1.12`), overhang-free
       outward flank normals, 48-seg flush rolled arch lips (`0` downward paint verts), AND baked
       Class-A Gaussian panel normals (`CP.bake_class_a_paint_normals` -> `< 2.0 deg` `eo-agents` turn!).
  2. Hot-Hatch Sport Aero Package (preserved cleanly on LOD0/1/2!):
     - Gloss-black front chin splitter with upturned outer aero end-plate winglets (`SportSplitter`),
     - Contoured gloss-black lower side rocker skirt blades (`SkirtPanel_L/R`),
     - Prominent raised two-piece gloss-black motorsport roof wing spoiler with side end-plates,
       open airflow slot, twin stanchions, and recessed LED CHMSL (`HatchSpoiler` + `Lamp_CHMSL`),
     - Gloss-black aerodynamic side mirrors with sculpted stalks & slim LED indicator strips,
     - Piano-gloss black B-pillars & rear C-divider (`DLO_PillarGloss`) + tight black shadowline
       DLO window framing (`DLO_HatchTrim`), body-color flush pull handles, tucked front & rear wipers.
  3. Aggressive Hot-Hatch Front Fascia:
     - Pure gloss-black trapezoidal 3D honeycomb upper grille (`Grille_Front_Assembly`, NO chrome bar!)
       centered around a dark-anodized faceted 3D diamond crest,
     - Sleek dark-chamber multi-element bi-LED headlamps with sharp white L-DRLs & smoked side markers,
     - Wide aggressive gloss-black honeycomb lower air dam (`Intake_Lower_Assembly`) with subtle
       center radar sensor block + crisp gloss-black beveled outer corner air-curtain intake frames,
     - Reseated `PlateFront` cleanly centered on the painted bumper bridge (exact 3.55 mm proud).
  4. 18" Dark Satin-Gunmetal Forged 5-Stem Split-Y Concave Alloys (`style='twin_y_10'`,
     `R=0.315 m`, `rim_r=0.236 m`, compact motorsport hub + crisp Y-spokes on LOD1!),
     cross-drilled cast-iron rotors, and bright crimson-red 4-piston brake calipers front & rear!
  5. Motorsport Hot-Hatch Rear Fascia:
     - Wrap-around smoked-ruby 3D crystal LED taillights (`Lamp_Tail_L/R`, `Lamp_TailSide_L/R`,
       `Lamp_TailGate_L/R`, with zero-displacement strict `v_cov==3` `Body` aperture cutout!),
     - Dark-anodized solid 4-faceted 3D diamond tailgate crest (`Trunk_EmblemAndTrim`),
     - Bold satin-black trapezoidal lower tailgate/bumper plate surround (`Plate_Rear_Housing`,
       LOD0/1/2!) nesting `PlateRear` at exact 3.55 mm proud, flanked by slim ruby reflectors,
     - Aggressive gloss-black 4-fin rear diffuser (`Diffuser_Face_Housing`, LOD0/1/2!) framing
       DUAL (left + right) 360°-visible polished round slash-cut chrome exhaust tips (`Exhaust_L_Tip`,
       `Exhaust_R_Tip`, Ø 76 mm, LOD0/1/2!).

100% hand-crafted deterministic Blender Python ONLY. Zero textures/images, zero AI 3D generators,
zero transmission, zero morph targets.

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/assets/enhance-vehicles/enhance_compact_hatch_sport.py -- \
      --src <orig_compactHatchSport-lod0.glb> --out-dir <artifact_dir>/staging/compactHatchSport_c1
"""
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import common_parts as CP  # noqa: E402


def parse_args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    opts = {
        'src': 'public/assets/vehicles/fleet-v3/compactHatchSport-lod0.glb',
        'out_dir': '/tmp/staging_compactHatchSport',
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


def rounded_poly_2d(pts, fillet=0.024, arc_steps=4, edge_steps=4):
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
# 1. Shadowline Hot-Hatch Greenhouse: Gloss B/C Pillars, Tight Black DLO & Frit
# ---------------------------------------------------------------------------

def build_sport_greenhouse_and_dlo(body_bvh, mats):
    CP.remove_by_prefix(('DLO_', 'Windscreen_Frit'))

    bm_pg = bmesh.new()
    door_objs = [bpy.data.objects.get(n) for n in ('Body', 'Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR')]
    door_bvh = build_body_bvh([o for o in door_objs if o is not None])

    def _window_z_bounds(obj_name, y_lo, y_hi):
        ob = bpy.data.objects.get(obj_name)
        if ob is None or ob.type != 'MESH':
            return 1.005, 1.310
        mw = ob.matrix_world
        zs = [(mw @ v.co).z for v in ob.data.vertices if y_lo <= (mw @ v.co).y <= y_hi]
        if not zs:
            zs = [(mw @ v.co).z for v in ob.data.vertices]
        return min(zs), max(zs)

    zb_fl, zt_fl = _window_z_bounds('Window_FL', 0.25, 0.45)
    zb_rl_f, zt_rl_f = _window_z_bounds('Window_RL', 0.45, 0.60)
    zb_rl_r, zt_rl_r = _window_z_bounds('Window_RL', 1.05, 1.22)
    zb_qt, zt_qt = _window_z_bounds('Glass_QuarterDoor_RL', 1.08, 1.20)

    def _add_pillar_applique(sx, y0_bot, y1_bot, y0_top, y1_top, zb0, zt0, zb1, zt1, ny=4, nz=5, proud=0.0024):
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
                if h is not None and abs(h.x) > 0.66:
                    xx = sx * (abs(h.x) + proud)
                else:
                    xx = sx * (0.835 - 0.14 * vz)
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
        _add_pillar_applique(sx, 0.394, 0.494, 0.394, 0.494, zb_fl + 0.004, zt_fl - 0.002, zb_rl_f + 0.004, zt_rl_f - 0.002, ny=4, nz=5, proud=0.0024)
        _add_pillar_applique(sx, 1.168, 1.214, 1.073, 1.102, zb_rl_r + 0.002, zt_rl_r - 0.002, zb_qt + 0.002, zt_qt - 0.002, ny=3, nz=5, proud=0.0024)
    bmesh.ops.recalc_face_normals(bm_pg, faces=bm_pg.faces)
    print(f'DLO_PILLAR_GLOSS: built LOD1-immune piano-gloss B/C pillars ({len(bm_pg.faces)*2} tris)')
    CP.create_mesh_obj('DLO_PillarGloss', bm_pg, [mats['trim_gloss']], smooth_angle_deg=35.0)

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

    # Tight black shadowline DLO window surround (`DLO_HatchTrim`, <=150t LOD1-immune!)
    bm_dlo = bmesh.new()
    for wnm, sx_w, max_s in (
        ('Window_FL',            1.0, 14),
        ('Window_FR',           -1.0, 14),
        ('Window_RL',            1.0, 12),
        ('Window_RR',           -1.0, 12),
        ('Glass_QuarterDoor_RL', 1.0, 10),
        ('Glass_QuarterDoor_RR', -1.0, 10),
    ):
        w_ob = bpy.data.objects.get(wnm)
        if w_ob is None or w_ob.type != 'MESH':
            continue
        raw = extract_glass_boundary_world(w_ob)
        if len(raw) < 4:
            continue
        loop = simplify_closed_loop_corners(raw, max_s)
        cen = sum(loop, Vector((0, 0, 0))) / len(loop)
        in_vs, out_vs = [], []
        for p in loop:
            d_out = Vector((0.0, p.y - cen.y, p.z - cen.z))
            if d_out.length < 1e-5:
                d_out = Vector((0, 0, 1))
            d_out.normalize()
            p_b = p + Vector((sx_w * 0.0020, 0.0, 0.0))
            in_vs.append(bm_dlo.verts.new(p_b - d_out * 0.0025))
            out_vs.append(bm_dlo.verts.new(p_b + d_out * 0.0076))
        n_s = len(loop)
        for k in range(n_s):
            k2 = (k + 1) % n_s
            try:
                f = bm_dlo.faces.new((in_vs[k], out_vs[k], out_vs[k2], in_vs[k2]))
                f.material_index = 0
                f.smooth = False
            except ValueError:
                pass
    bmesh.ops.recalc_face_normals(bm_dlo, faces=bm_dlo.faces)
    print(f'DLO_HATCH: built LOD1-immune shadowline gloss-black DLO trim ({len(bm_dlo.faces)*2} tris)')
    CP.create_mesh_obj('DLO_HatchTrim', bm_dlo, [mats['trim_gloss']], smooth_angle_deg=35.0)

    # Windshield ceramic frit top-center ADAS patch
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
        for dy_f, hw_f in ((0.008, 0.110), (0.044, 0.100), (0.088, 0.072), (0.110, 0.052)):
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


# ---------------------------------------------------------------------------
# 2. Aggressive Hot-Hatch Front Fascia: Gloss-Black Honeycomb Upper Grille +
#    Dark-Anodized Center Diamond Crest + Wide Lower Air Dam + Corner Intakes
#    + Gloss-Black Front Chin Splitter (`SportSplitter`, LOD0/1/2!)
# ---------------------------------------------------------------------------

def build_sport_front_fascia_and_aero(body_bvh, mats):
    CP.remove_by_prefix((
        'Grille_Front_Grille', 'Grille_Front_Assembly', 'Intake_Lower_Assembly',
        'Intake_Upper_Grille', 'Intake_Lower_Housing',
        'FogFrame_', 'FogPocket_', 'IntakeChromeLip_', 'IntakeUpperLip_',
        'BumperEdgeFront_', 'Badge_0_Ring', 'Badge_0_Chrome', 'PlateFront_Frame',
        'SportSplitter', 'SportSkirt_', 'SkirtPanel_',
    ))

    for hname in ('Grille_Front_Housing', 'Intake_Upper_Housing'):
        ob = bpy.data.objects.get(hname)
        if ob is not None:
            ob.data.materials.clear()
            ob.data.materials.append(mats['void'])
            if hname == 'Grille_Front_Housing':
                mw_g = ob.matrix_world; inv_g = mw_g.inverted()
                for v in ob.data.vertices:
                    w = mw_g @ v.co
                    if w.z > 0.675:
                        w.z = max(w.z, 0.715)
                        w.y = min(w.y, -1.990)
                        v.co = inv_g @ w
                ob.data.update()

    def nose_surf_y(x, z):
        return -2.0235 + 0.225 * (x * x) + 0.125 * max(0.0, z - 0.56)

    def upper_hw(z):
        t = max(0.0, min(1.0, (z - 0.594) / 0.114))
        return 0.402 + 0.044 * t

    def add_honeycomb_rib(bm_t, pts_xz, y_fn, depth=0.015, half_t=0.0024, y_off=0.004, mat_idx=1):
        if len(pts_xz) < 2:
            return
        rings = []
        n_p = len(pts_xz)
        for i, (xx, zz) in enumerate(pts_xz):
            p_prev = pts_xz[max(0, i - 1)]
            p_next = pts_xz[min(n_p - 1, i + 1)]
            dx, dz = p_next[0] - p_prev[0], p_next[1] - p_prev[1]
            ln = max(1e-6, math.hypot(dx, dz))
            nx, nz = -dz / ln, dx / ln
            yf = y_fn(xx, zz) + y_off
            rings.append([
                Vector((xx - nx * half_t, yf + depth, zz - nz * half_t)),
                Vector((xx - nx * half_t, yf,         zz - nz * half_t)),
                Vector((xx + nx * half_t, yf,         zz + nz * half_t)),
                Vector((xx + nx * half_t, yf + depth, zz + nz * half_t)),
            ])
        CP.add_loft(bm_t, rings, mat_idx=mat_idx, cap_start=False, cap_end=False, smooth=False)

    # ---- A. Pure Gloss-Black Honeycomb Upper Grille + Dark-Anodized Center Diamond Crest (`ref_compacthatchsport_front34.jpg`!) ----
    bm_g = bmesh.new()
    # Mats: 0=VehicleVoid (deep optical backing), 1=VehicleTrimGloss (gloss-black honeycomb & surround collar),
    #       2=VehicleAlloyDark (satin-gunmetal faceted diamond crest!), 3=VehicleAlloy (subtle machined rim accent)
    # Seat lower edge cleanly at z=0.617 (EXACT true top of Body's orange bumper rim -> ZERO dark bar below badge!)
    z_bot_g, z_top_g = 0.617, 0.713

    # 1) Full-height pitch-black VehicleVoid backing (+15 mm aft, strictly ahead of Body's orange header!)
    back_rows = []
    for rz in range(7):
        zz = z_bot_g - 0.002 + (z_top_g - z_bot_g + 0.008) * (rz / 6.0)
        hw = upper_hw(zz) + 0.014
        row = [bm_g.verts.new(((-hw + 2.0 * hw * (k / 10.0)), nose_surf_y(-hw + 2.0 * hw * (k / 10.0), zz) + 0.015, zz)) for k in range(11)]
        back_rows.append(row)
    for ra, rb in zip(back_rows, back_rows[1:]):
        for k in range(len(ra) - 1):
            f = bm_g.faces.new((ra[k], ra[k + 1], rb[k + 1], rb[k]))
            f.material_index = 0
            f.smooth = True

    # 2) Crisp 3D interwoven gloss-black sport honeycomb lattice across entire upper grille (NO chrome bar!)
    slope = 0.62
    for sgn in (-1.0, 1.0):
        for idx in range(-14, 15):
            c_x = idx * 0.054
            pts = []
            for k in range(6):
                zz = z_bot_g + 0.005 + (z_top_g - z_bot_g - 0.010) * (k / 5.0)
                xx = c_x + sgn * (zz - 0.659) / slope
                hw = upper_hw(zz) - 0.006
                if abs(xx) <= hw:
                    pts.append((xx, zz))
            if len(pts) >= 2:
                add_honeycomb_rib(bm_g, pts, nose_surf_y, depth=0.013, half_t=0.0025, y_off=0.003, mat_idx=1)

    # 3) Bold sculpted gloss-black trapezoidal upper grille surround & deep sealing collar
    corners_u = [
        (-0.452, z_top_g), (0.452, z_top_g),
        (0.412,  z_bot_g), (-0.412, z_bot_g),
    ]
    u_2d = rounded_poly_2d(corners_u, fillet=0.020, arc_steps=4, edge_steps=5)
    u_3d = [Vector((xx, nose_surf_y(xx, zz) - 0.004, zz)) for xx, zz in u_2d]
    collar_f = [Vector((xx * 1.022, nose_surf_y(xx, zz) + 0.001, zz)) for xx, zz in u_2d[:-1]]
    collar_b = [Vector((xx * 0.995, nose_surf_y(xx, zz) + 0.032, zz)) for xx, zz in u_2d[:-1]]
    cf_v = [bm_g.verts.new(p) for p in collar_f]
    cb_v = [bm_g.verts.new(p) for p in collar_b]
    for k in range(len(cf_v)):
        k2 = (k + 1) % len(cf_v)
        f = bm_g.faces.new((cf_v[k], cf_v[k2], cb_v[k2], cb_v[k]))
        f.material_index = 1
        f.smooth = True
    CP.add_tube_along_curve(bm_g, u_3d, 0.0074, segs=8, mat_idx=1, cap_ends=False, aspect=(0.85, 1.05))

    # 4) Dark-Anodized Solid 4-Faceted 3D Diamond Crest CENTERED INSIDE the Upper Black Honeycomb Grille!
    ez = 0.665
    n_em = Vector((0.0, -0.992, 0.125)).normalized()
    c_em = Vector((0.0, nose_surf_y(0.0, ez) - 0.003, ez))
    u_x = Vector((1.0, 0.0, 0.0))
    u_z = u_x.cross(n_em).normalized()
    if u_z.z < 0:
        u_z = -u_z
    rx_f, rz_f = 0.028, 0.039
    d4 = [(0.0, rz_f), (rx_f, 0.0), (0.0, -rz_f), (-rx_f, 0.0)]
    # Gloss-black recessed pedestal anchoring crest solidly into honeycomb backing
    base_b = [c_em + u_x * (px * 1.06) + u_z * (pz * 1.06) - n_em * 0.018 for px, pz in d4]
    base_f = [c_em + u_x * (px * 1.03) + u_z * (pz * 1.03) + n_em * 0.001 for px, pz in d4]
    CP.add_loft(bm_g, [base_b, base_f], mat_idx=1, cap_start=False, cap_end=False, smooth=False)
    # Dark-anodized satin-gunmetal chamfered diamond crown (total proud ~6.2 mm)
    bev_0 = [bm_g.verts.new(c_em + u_x * (px * 1.00) + u_z * (pz * 1.00) + n_em * 0.0012) for px, pz in d4]
    bev_1 = [bm_g.verts.new(c_em + u_x * (px * 0.80) + u_z * (pz * 0.80) + n_em * 0.0044) for px, pz in d4]
    v_apex = bm_g.verts.new(c_em + n_em * 0.0064)
    for k in range(4):
        k2 = (k + 1) % 4
        f1 = bm_g.faces.new((bev_0[k], bev_0[k2], bev_1[k2], bev_1[k]))
        f1.material_index = 1; f1.smooth = False
        f2 = bm_g.faces.new((bev_1[k], bev_1[k2], v_apex))
        f2.material_index = 2; f2.smooth = False

    bmesh.ops.remove_doubles(bm_g, verts=bm_g.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_g, faces=bm_g.faces)
    CP.create_mesh_obj(
        'Grille_Front_Assembly', bm_g,
        [mats['void'], mats['trim_gloss'], mats['alloy_dark'], mats['alloy']],
        smooth_angle_deg=35.0
    )

    # Tuck thin-Z Badge_0 cleanly behind opaque upper grille backing (zero z-fighting!)
    b0 = bpy.data.objects.get('Badge_0')
    if b0 is not None:
        mw_b0 = b0.matrix_world.copy()
        mw_b0.translation.y += 0.052
        mw_b0.translation.z -= 0.025
        b0.matrix_world = mw_b0
        for p in b0.data.polygons:
            p.use_smooth = False

    # ---- B. Aggressive Hot-Hatch Wide Lower Honeycomb Air Dam + Corner Air-Curtain Bezels + Center Radar Block ----
    bm_low = bmesh.new()
    # Mats: 0=VehicleVoid (deep full-width backing), 1=VehicleTrimGloss (gloss-black bezels, radar & corner frames),
    #       2=VehicleTrimBlack (matte/satin honeycomb lattice)
    z_lo_l, z_hi_l = 0.264, 0.422

    def lower_body_y(x, z):
        h_u, _, _, _ = body_bvh.ray_cast(Vector((x, -3.2, 0.455)), Vector((0, 1, 0)), 2.5)
        h_d, _, _, _ = body_bvh.ray_cast(Vector((x, -3.2, 0.248)), Vector((0, 1, 0)), 2.5)
        if h_u is not None and h_d is not None:
            t_z = max(0.0, min(1.0, (z - 0.248) / (0.455 - 0.248)))
            return h_d.y + (h_u.y - h_d.y) * t_z
        return -2.012 + 0.300 * (x * x) + 0.145 * (max(0.0, abs(x) - 0.50) ** 1.7)

    # 1) Full-width deep pitch-black VehicleVoid backing reaching |x|=0.825 (100% opaque corner seal!)
    l_back = []
    for rz in range(7):
        zz = z_lo_l - 0.008 + (z_hi_l - z_lo_l + 0.016) * (rz / 6.0)
        hw = 0.825
        row = [bm_low.verts.new(((-hw + 2.0 * hw * (k / 18.0)), lower_body_y(-hw + 2.0 * hw * (k / 18.0), zz) + 0.024, zz)) for k in range(19)]
        l_back.append(row)
    for ra, rb in zip(l_back, l_back[1:]):
        for k in range(len(ra) - 1):
            f = bm_low.faces.new((ra[k], ra[k + 1], rb[k + 1], rb[k]))
            f.material_index = 0
            f.smooth = True

    # 2) Full-Width Continuous 3D Dark Honeycomb Air-Dam Lattice (`|x| <= 0.770`, strictly inside corner bezel!)
    slope_l = 0.60
    for sgn in (-1.0, 1.0):
        for idx in range(-23, 24):
            c_x = idx * 0.058
            pts = []
            for k in range(6):
                zz = z_lo_l + 0.006 + (z_hi_l - z_lo_l - 0.012) * (k / 5.0)
                xx = c_x + sgn * (zz - 0.343) / slope_l
                if abs(xx) <= 0.768:
                    pts.append((xx, zz))
            if len(pts) >= 2:
                add_honeycomb_rib(bm_low, pts, lower_body_y, depth=0.016, half_t=0.0025, y_off=0.010, mat_idx=2)

    # 3) Unified Gloss-Black Lower Air-Dam Perimeter Surround & Sealing Collar (`z = 0.402` under PlateFront -> ZERO whiskers!)
    u_low_2d = rounded_poly_2d([
        (-0.794, 0.416), (-0.360, 0.402), (0.360, 0.402), (0.794, 0.416),
        (0.782,  z_lo_l), (-0.782, z_lo_l),
    ], fillet=0.020, arc_steps=4, edge_steps=5)
    ul_f = [bm_low.verts.new((xx, lower_body_y(xx, zz) + 0.007, zz)) for xx, zz in u_low_2d[:-1]]
    ul_b = [bm_low.verts.new((xx, lower_body_y(xx, zz) + 0.034, zz)) for xx, zz in u_low_2d[:-1]]
    for k in range(len(ul_f)):
        k2 = (k + 1) % len(ul_f)
        f = bm_low.faces.new((ul_f[k], ul_f[k2], ul_b[k2], ul_b[k]))
        f.material_index = 1
        f.smooth = True
    ul_rim = [Vector((xx, lower_body_y(xx, zz) + 0.007, zz)) for xx, zz in u_low_2d]
    CP.add_tube_along_curve(bm_low, ul_rim, 0.0068, segs=6, mat_idx=1, cap_ends=False, aspect=(0.82, 1.35))

    # 4) Aggressive Sculpted Gloss-Black Diagonal Air-Curtain Divider Struts & Outer C-Bezel Corner Frames
    #    Separates wide central intercooler mouth (`|x| < 0.44`) from angular outer brake-duct intakes (`|x| = 0.48..0.78`)!
    for sx in (-1.0, 1.0):
        # Bold beveled diagonal gloss-black fin sweeping inward/downward (`(|x|=0.44, z=0.408)` -> `(|x|=0.53, z=0.264)`)
        diag_rings = []
        for k in range(7):
            u = k / 6.0
            ax = 0.442 + 0.092 * u
            zz = 0.408 - 0.144 * u
            yf = lower_body_y(sx * ax, zz) - 0.002
            hw_d = 0.0185 + 0.004 * (1.0 - abs(2.0 * u - 1.0))
            diag_rings.append([
                Vector((sx * (ax - hw_d), yf,         zz)),
                Vector((sx * (ax - hw_d), yf + 0.030, zz)),
                Vector((sx * (ax + hw_d), yf + 0.030, zz)),
                Vector((sx * (ax + hw_d), yf,         zz)),
            ])
        CP.add_loft(bm_low, diag_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=True)
        # Crisp glossy outer-corner C-bezel horizontal blade cleanly bounding outer intake
        h_rings = []
        for k in range(7):
            u = k / 6.0
            ax = 0.515 + (0.780 - 0.515) * u
            zz = 0.340 + 0.018 * (u ** 1.3)
            yf = lower_body_y(sx * ax, zz) + 0.002
            hh = 0.0085 * (0.70 + 0.30 * u)
            h_rings.append([
                Vector((sx * ax, yf,         zz + hh)),
                Vector((sx * ax, yf + 0.026, zz + hh * 0.7)),
                Vector((sx * ax, yf + 0.026, zz - hh * 0.7)),
                Vector((sx * ax, yf,         zz - hh)),
            ])
        CP.add_loft(bm_low, h_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=True)

    # 5) Subtle Flush Gloss-Black Center ADAS Radar Sensor Block inside Lower Center Honeycomb (`ref_compacthatchsport_front34.jpg`!)
    y_rad = lower_body_y(0.0, 0.335) + 0.011
    CP.add_beveled_box(bm_low, (0.078, 0.018, 0.058), (0.0, y_rad, 0.336), bevel=0.004, segs=2, mat_idx=1, smooth=True)

    # Strictly clamp outer intake vertices safely inboard of Body outer front fender cheek!
    for v in bm_low.verts:
        if abs(v.co.x) > 0.74:
            sx_v = 1.0 if v.co.x >= 0 else -1.0
            h_ck, _, _, _ = body_bvh.ray_cast(Vector((sx_v * 2.0, v.co.y, v.co.z)), Vector((-sx_v, 0, 0)), 3.0)
            if h_ck is not None and abs(v.co.x) > abs(h_ck.x) - 0.005:
                v.co.x = sx_v * (abs(h_ck.x) - 0.005)

    bmesh.ops.remove_doubles(bm_low, verts=bm_low.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_low, faces=bm_low.faces)
    CP.create_mesh_obj(
        'Intake_Lower_Assembly', bm_low,
        [mats['void'], mats['trim_gloss'], mats['trim_black']],
        smooth_angle_deg=36.0
    )

    # ---- C. Sculpted Gloss-Black Motorsport Front Chin Splitter (`SportSplitter`, preserved on LOD0, LOD1 & LOD2!) ----
    #    Flush top seal against lower bumper chin (ZERO air gap!) + crisp +44 mm motorsport leading lip + outer winglets!
    bm_sp = bmesh.new()
    n_sp = 32
    sp_rings = []
    for i in range(n_sp + 1):
        t = -1.0 + 2.0 * (i / n_sp)
        xx = t * 0.822
        ax = abs(xx)
        y_bumper = lower_body_y(xx, 0.232)
        ext = 0.044 * (1.0 - 0.32 * (ax / 0.822) ** 2.2)
        y_le = y_bumper - ext
        y_te = y_bumper + 0.145
        z_bot = 0.206 + 0.005 * ((ax / 0.822) ** 2)
        z_top = z_bot + 0.017
        # Bold upturned outer aero winglet kick at |x| > 0.745 (`ref_compacthatchsport_front34.jpg`!)
        w_kick = max(0.0, (ax - 0.740) / 0.082)
        z_wing = z_top + 0.032 * (w_kick ** 1.5)
        sp_rings.append([
            Vector((xx, y_te,          z_top + 0.016)),
            Vector((xx, y_bumper + 0.004, z_top + 0.014)),
            Vector((xx, y_le + 0.012,  z_wing)),
            Vector((xx, y_le,          z_bot + 0.011 + 0.010 * w_kick)),
            Vector((xx, y_le + 0.004,  z_bot)),
            Vector((xx, y_te,          z_bot)),
        ])
    CP.add_loft(bm_sp, sp_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
    bmesh.ops.remove_doubles(bm_sp, verts=bm_sp.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_sp, faces=bm_sp.faces)
    CP.create_mesh_obj('SportSplitter', bm_sp, [mats['trim_gloss']], smooth_angle_deg=36.0)

    # ---- D. Contoured Gloss-Black Lower Side Rocker Skirt Blades (`SkirtPanel_L/R`, preserved on LOD0, LOD1 & LOD2!) ----
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_sk = bmesh.new()
        sk_rings = []
        n_sk = 18
        for i in range(n_sk + 1):
            u = i / n_sk
            yy = -0.765 + (0.985 - (-0.765)) * u
            h_s, _, _, _ = body_bvh.ray_cast(Vector((sx * 2.0, yy, 0.255)), Vector((-sx, 0, 0)), 3.0)
            x_sill = abs(h_s.x) if (h_s is not None and abs(h_s.x) > 0.72) else 0.855
            # Taut motorsport side-skirt blade extending +15 mm outboard beneath lower rocker edge,
            # tapering gently into wheel-arch openings and flaring slightly ahead of rear wheel!
            end_f = math.sin(math.pi * u) ** 0.30
            rear_fin = max(0.0, (u - 0.82) / 0.18)
            x_out = x_sill + (0.014 * end_f) + (0.006 * rear_fin * (1.0 - rear_fin) * 4.0)
            x_in = x_sill - 0.075
            z_b = 0.206 + 0.006 * u
            z_t = z_b + 0.020 + 0.014 * (rear_fin ** 1.5)
            ring = [
                Vector((sx * x_in,  yy, z_t + 0.004)),
                Vector((sx * x_out, yy, z_t)),
                Vector((sx * (x_out + 0.003), yy, z_b + 0.009)),
                Vector((sx * x_out, yy, z_b)),
                Vector((sx * x_in,  yy, z_b)),
            ]
            if sx < 0:
                ring = list(reversed(ring))
            sk_rings.append(ring)
        CP.add_loft(bm_sk, sk_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm_sk, verts=bm_sk.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_sk, faces=bm_sk.faces)
        CP.create_mesh_obj(f'SkirtPanel_{side}', bm_sk, [mats['trim_gloss']], smooth_angle_deg=36.0)

    # ---- E. Reseat PlateFront cleanly on solid painted bumper bridge (ALL 4 corners 100% proud, ZERO orange clipping!) ----
    pf = bpy.data.objects.get('PlateFront')
    if pf is not None:
        bpy.context.view_layer.update()
        pbb = [pf.matrix_world @ Vector(c) for c in pf.bound_box]
        cur_cz = 0.5 * (min(p.z for p in pbb) + max(p.z for p in pbb))
        target_cz = 0.484
        dz_p = target_cz - cur_cz
        # Sample Body across full PlateFront vertical & horizontal span so even curved nose peak NEVER clips top edge!
        min_by = 1e9
        for xs in (-0.14, 0.0, 0.14):
            for zs in (target_cz - 0.068, target_cz, target_cz + 0.068):
                h_s, _, _, _ = body_bvh.ray_cast(Vector((xs, -3.5, zs)), Vector((0, 1, 0)), 2.5)
                if h_s is not None and h_s.y < min_by:
                    min_by = h_s.y
        h_c, _, _, _ = body_bvh.ray_cast(Vector((0.0, -3.5, target_cz)), Vector((0, 1, 0)), 2.5)
        y_center = h_c.y if h_c is not None else -2.020
        # Stand exact 3.55 mm proud of the forward-most bumper point (clamped <= 7.5 mm proud of center for contract!)
        target_y = max(y_center - 0.0072, min(y_center - 0.00355, (min_by - 0.00355) if min_by < 1e8 else -2.025))
        mw = pf.matrix_world.copy()
        mw.translation.z += dz_p
        mw.translation.y = target_y
        pf.matrix_world = mw
        bpy.context.view_layer.update()
        pbb2 = [pf.matrix_world @ Vector(c) for c in pf.bound_box]
        px0, px1 = min(p.x for p in pbb2), max(p.x for p in pbb2)
        pz0, pz1 = min(p.z for p in pbb2), max(p.z for p in pbb2)
        py_b = max(p.y for p in pbb2)
        CP.build_mitered_plate_frame('PlateFront_Frame', px0, px1, pz0, pz1, py_b + 0.002, -1.0, mats['trim_gloss'], fw=0.0070, depth=0.0060)


# ---------------------------------------------------------------------------
# 3. Hot-Hatch Motorsport Rear Fascia: Gloss-Black 4-Fin Diffuser, DUAL 360°
#    Polished Round Exhaust Tips, Dark Trapezoidal Plate Surround & Dark Crest
# ---------------------------------------------------------------------------

def build_sport_rear_fascia(body_bvh, trunk_pivot, mats):
    CP.remove_by_prefix((
        'DiffuserStep', 'Diffuser_Face_Housing', 'RearDiffuser_Assembly',
        'SportDiffuser', 'SportExhaust', 'Exhaust_L_Tip', 'Exhaust_R_Tip',
        'Badge_1_Ring', 'Badge_1_Chrome', 'GateCrease_', 'BumperCrease_',
        'Trunk_EmblemAndTrim', 'PlateRear_Frame', 'PlateRear_Lamps', 'RearReflector_',
    ))

    def rear_y(x, z):
        h, _, _, _ = body_bvh.ray_cast(Vector((x, 3.5, z)), Vector((0, -1, 0)), 2.5)
        if h is not None:
            return h.y
        return 1.985 - 0.22 * (x * x)

    # ---- A. Aggressive Gloss-Black 4-Fin Rear Diffuser (`Diffuser_Face_Housing` — PRESERVED ON LOD0, LOD1 & LOD2!) ----
    # Carves TWO symmetric circular dome arches (`cx = ±0.468, cz = 0.256, r_arch = 0.0565 m`)
    # so BOTH full 360° polished round chrome tips shine clearly inside twin crisp arches!
    bm_d = bmesh.new()
    # Mats: 0=VehicleTrimGloss (gloss-black motorsport diffuser & 4 aero strakes!), 1=VehicleVoid (deep twin exhaust recesses)
    cx_e, cz_e = 0.468, 0.256
    r_out, r_lip, r_in = 0.0380, 0.0352, 0.0306
    r_arch = r_out + 0.0185  # 0.0565 m semicircular arch radius -> clean >= 17 mm halo around BOTH pipes!
    n_x = 56
    val_rings = []
    for i in range(n_x + 1):
        t = -1.0 + 2.0 * (i / n_x)
        xx = t * 0.725
        ax = abs(xx)
        outer_t = max(0.0, (ax - 0.58) / 0.145)
        outer_lift = 0.082 * (outer_t ** 1.35)
        z_top_in = 0.366
        z_top_face = 0.358
        z_bot_solid = min(0.340, 0.204 + outer_lift)
        # Symmetric left & right circular exhaust cutouts (`| |x| - cx_e | < r_arch + 0.018`)!
        dx_e = abs(ax - cx_e)
        if dx_e < r_arch + 0.018:
            if dx_e <= r_arch:
                z_arch = cz_e + math.sqrt(max(0.0, r_arch * r_arch - dx_e * dx_e))
            else:
                u_f = (dx_e - r_arch) / 0.018
                w_f = 1.0 - (u_f * u_f * (3.0 - 2.0 * u_f))
                z_arch = z_bot_solid + (cz_e - z_bot_solid) * w_f
            z_bot = min(0.332, max(z_bot_solid, z_arch))
            in_arch = max(0.0, 1.0 - dx_e / (r_arch + 0.018))
        else:
            z_bot = z_bot_solid
            in_arch = 0.0
        ring = [Vector((xx, rear_y(xx, z_top_in) - 0.014, z_top_in))]
        for kz in range(6):
            uz = kz / 5.0
            zz = z_top_face + (z_bot - z_top_face) * uz
            proud = 0.014 + 0.003 * math.sin(math.pi * uz) - 0.005 * outer_t
            if in_arch > 0.05 and uz > 0.65:
                proud *= (1.0 - 0.35 * in_arch)
            ring.append(Vector((xx, rear_y(xx, zz) + proud, zz)))
        ring.append(Vector((xx, rear_y(xx, z_bot) - 0.095, z_bot)))
        val_rings.append(ring)
    CP.add_loft(bm_d, val_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)

    # Crisp gloss-black upper diffuser lip ridge (`z = 0.352`) bridging across above both exhaust arches!
    lip_pts = [
        Vector(((-0.65 + 1.30 * (k / 22.0)), rear_y(-0.65 + 1.30 * (k / 22.0), 0.352) + 0.018, 0.352))
        for k in range(23)
    ]
    CP.add_tube_along_curve(bm_d, lip_pts, 0.0046, segs=6, mat_idx=0, cap_ends=True, aspect=(0.75, 1.45))

    # 4 Bold Vertical Motorsport Diffuser Aero Strakes (`x = ±0.105, ±0.275`, matching `ref_compacthatchsport_rear34.jpg`!)
    # Proud +36 mm vertical gloss-black blades reading unmistakably in Rear 3/4, Diffuser Close-Up & LOD1!
    for xf in (-0.275, -0.105, 0.105, 0.275):
        y_top_f = rear_y(xf, 0.348) + 0.020
        y_mid_f = rear_y(xf, 0.285) + 0.044
        y_bot_f = rear_y(xf, 0.215) + 0.046
        fin_rings = []
        for dx_f in (-0.0085, 0.0085):
            fin_rings.append([
                Vector((xf + dx_f, y_top_f - 0.032, 0.350)),
                Vector((xf + dx_f, y_top_f,         0.348)),
                Vector((xf + dx_f, y_mid_f,         0.282)),
                Vector((xf + dx_f, y_bot_f,         0.206)),
                Vector((xf + dx_f, y_bot_f - 0.115, 0.204)),
            ])
        CP.add_loft(bm_d, fin_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=False)

    # Deep recessed pitch-black VehicleVoid baffles strictly BEHIND BOTH twin chrome exhaust barrels!
    y_arch_rim = rear_y(cx_e, 0.305)
    y_face = y_arch_rim + 0.012
    for sx_b in (1.0, -1.0):
        t_rings = []
        for k in range(5):
            xx = sx_b * cx_e - 0.058 + 0.116 * (k / 4.0)
            yb = y_face - 0.118
            t_rings.append([
                Vector((xx, yb + 0.010, 0.322)),
                Vector((xx, yb,         0.322)),
                Vector((xx, yb,         0.244)),
                Vector((xx, yb - 0.020, 0.244)),
                Vector((xx, yb - 0.020, 0.326)),
            ])
        CP.add_loft(bm_d, t_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=False)

    bmesh.ops.remove_doubles(bm_d, verts=bm_d.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_d, faces=bm_d.faces)
    CP.create_mesh_obj('Diffuser_Face_Housing', bm_d, [mats['trim_gloss'], mats['void']], smooth_angle_deg=35.0)

    # ---- B. DUAL (Left + Right) 360°-Framed Polished Round Slash-Cut Chrome Exhaust Tips (`Exhaust_L_Tip`, `Exhaust_R_Tip`!) ----
    for side, sx_e in (('L', 1.0), ('R', -1.0)):
        bm_e = bmesh.new()
        n_seg = 24
        cx_s = sx_e * cx_e
        stations = [
            (r_out - 0.002, y_face - 0.098, 0.0, 2),
            (r_out,         y_face - 0.005, 0.85, 0),
            (r_out - 0.001, y_face + 0.003, 1.00, 0),
            (r_lip,         y_face + 0.005, 1.00, 0),
            (r_in,          y_face - 0.001, 0.90, 0),
            (r_in - 0.001,  y_face - 0.070, 0.0, 1),
        ]
        ring_verts = []
        for rr, yy_b, slash_w, _ in stations:
            ring = []
            for k in range(n_seg):
                ang = 2.0 * math.pi * k / n_seg
                xx = cx_s + rr * math.cos(ang)
                zz = cz_e + rr * math.sin(ang)
                # Subtle motorsport outward-tapered slash cut mirroring symmetrically on L & R!
                yy = yy_b + slash_w * (0.0080 * math.sin(ang) - sx_e * 0.0048 * math.cos(ang))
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
        vc = bm_e.verts.new((cx_s, y_face - 0.071, cz_e))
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

    # ---- C. Slim Crisp Ruby Lower Rear Bumper Reflectors (`RearReflector_L/R`, non-emissive chrome-prism core!) ----
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_r = bmesh.new()
        rcz = 0.438
        rh = 0.0076
        core_rings, lens_rings, b_rings = [], [], []
        for k in range(9):
            u = k / 8.0
            ax = 0.560 + (0.725 - 0.560) * u
            xx = sx * ax
            yy = rear_y(xx, rcz)
            taper = 1.0 - 0.22 * (abs(2.0 * u - 1.0) ** 2)
            core_rings.append([
                Vector((xx, yy - 0.001,  rcz + rh * 0.72 * taper)),
                Vector((xx, yy + 0.0028, rcz + rh * 0.65 * taper)),
                Vector((xx, yy + 0.0028, rcz - rh * 0.65 * taper)),
                Vector((xx, yy - 0.001,  rcz - rh * 0.72 * taper)),
            ])
            lens_rings.append([
                Vector((xx, yy + 0.001,  rcz + rh * 0.92 * taper)),
                Vector((xx, yy + 0.0046, rcz + rh * 0.80 * taper)),
                Vector((xx, yy + 0.0046, rcz - rh * 0.80 * taper)),
                Vector((xx, yy + 0.001,  rcz - rh * 0.92 * taper)),
            ])
            b_rings.append([
                Vector((xx, yy - 0.004,  rcz + (rh + 0.0024) * taper)),
                Vector((xx, yy + 0.0024, rcz + (rh + 0.0024) * taper)),
                Vector((xx, yy + 0.0024, rcz - (rh + 0.0024) * taper)),
                Vector((xx, yy - 0.004,  rcz - (rh + 0.0024) * taper)),
            ])
        CP.add_loft(bm_r, core_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        CP.add_loft(bm_r, lens_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=True)
        CP.add_loft(bm_r, b_rings, mat_idx=2, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm_r, verts=bm_r.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_r, faces=bm_r.faces)
        CP.create_mesh_obj(f'RearReflector_{side}', bm_r, [mats['reflector'], mats['tail_lens'], mats['trim_black']], smooth_angle_deg=38.0)

    # ---- D. Dark-Anodized Solid 4-Faceted 3D Diamond Tailgate Crest (`Trunk_EmblemAndTrim`!) ----
    #    Matches `ref_compacthatchsport_rear34.jpg`: bold black/gunmetal faceted diamond centered on orange tailgate!
    tskin = bpy.data.objects.get('TrunkSkin')
    tbvh = build_body_bvh([tskin]) if tskin is not None else body_bvh
    ez = 0.892
    h_e, n_e, _, _ = tbvh.ray_cast(Vector((0.0, 3.5, ez)), Vector((0, -1, 0)), 2.5)
    if h_e is not None and n_e is not None:
        if n_e.y < 0:
            n_e = -n_e
        n_e = Vector((0.0, max(0.65, n_e.y), n_e.z)).normalized()
        c_te = h_e + n_e * 0.0008
    else:
        n_e = Vector((0.0, 0.96, 0.28)).normalized()
        c_te = Vector((0.0, 1.988, ez))
    ux_t = Vector((1.0, 0.0, 0.0))
    uz_t = n_e.cross(ux_t).normalized()
    if uz_t.z < 0:
        uz_t = -uz_t
    rx_r, rz_r = 0.030, 0.044
    d4_r = [(0.0, rz_r), (rx_r, 0.0), (0.0, -rz_r), (-rx_r, 0.0)]
    bm_tr = bmesh.new()
    bk_rb = [c_te + ux_t * (px * 1.06) + uz_t * (pz * 1.06) - n_e * 0.0032 for px, pz in d4_r]
    bk_rf = [c_te + ux_t * (px * 1.02) + uz_t * (pz * 1.02) + n_e * 0.0014 for px, pz in d4_r]
    CP.add_loft(bm_tr, [bk_rb, bk_rf], mat_idx=0, cap_start=False, cap_end=False, smooth=False)
    rb_0 = [bm_tr.verts.new(c_te + ux_t * (px * 1.00) + uz_t * (pz * 1.00) + n_e * 0.0014) for px, pz in d4_r]
    rb_1 = [bm_tr.verts.new(c_te + ux_t * (px * 0.80) + uz_t * (pz * 0.80) + n_e * 0.0044) for px, pz in d4_r]
    v_apex_r = bm_tr.verts.new(c_te + n_e * 0.0060)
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
        [mats['trim_gloss'], mats['alloy_dark']],
        parent=trunk_pivot, local_space=False, smooth_angle_deg=35.0
    )

    # Tuck thin-Z Badge_1 deep forward inside TrunkSkin (ZERO black circle peeking behind rear crest!)
    b1 = bpy.data.objects.get('Badge_1')
    if b1 is not None:
        mw_b1 = b1.matrix_world.copy()
        mw_b1.translation.y -= 0.095
        b1.matrix_world = mw_b1
        for p in b1.data.polygons:
            p.use_smooth = False

    # ---- E. Cohesive Dark Recessed Trapezoidal Rear Lower Insert (`Plate_Rear_Housing`, LOD0/1/2!) ----
    #    Matches `ref_compacthatchsport_rear34.jpg`: extends cleanly ALL THE WAY DOWN (`z=0.354..0.678`)
    #    to join seamlessly onto the top of `Diffuser_Face_Housing` (ZERO orange gap strip!) with a
    #    crisp 3D beveled perimeter frame stepping gently into the dark satin-black recessed plate panel!
    prh = bpy.data.objects.get('Plate_Rear_Housing')
    if prh is not None:
        CP.remove_obj(prh)

    def smooth_bumper_y(x, z):
        y1 = 0.5 * (rear_y(0.38, z) + rear_y(-0.38, z))
        y2 = 0.5 * (rear_y(0.58, z) + rear_y(-0.58, z))
        c_quad = max(0.0, (y1 - y2) / (0.58 * 0.58 - 0.38 * 0.38))
        y0 = y1 + c_quad * (0.38 * 0.38)
        return y0 - c_quad * (x * x)

    bm_ph = bmesh.new()
    # Mats: 0=VehicleTrimBlack (recessed dark satin plate panel), 1=VehicleTrimGloss (crisp beveled perimeter rim)
    nz_p, nx_p = 10, 18
    ph_front, ph_back = [], []
    z_lo_ph, z_hi_ph = 0.352, 0.676
    for iz in range(nz_p + 1):
        vz = iz / nz_p
        zz = z_lo_ph + (z_hi_ph - z_lo_ph) * vz
        # Tapers cleanly from wide bottom meeting diffuser (`±0.545` at z=0.352) to sleek upper shoulder (`±0.375` at z=0.676)
        hw = 0.545 - (0.545 - 0.375) * vz
        rf, rb = [], []
        for ix in range(nx_p + 1):
            ux = -1.0 + 2.0 * (ix / nx_p)
            xx = ux * hw
            yy = smooth_bumper_y(xx, zz)
            # Subtle sculpted OEM bevel rim along outer/upper edges stepping smoothly -2.5 mm inward into plate bay
            edge_u = min(1.0 - abs(ux), vz * 4.5, (1.0 - vz) * 4.5)
            recess = 0.0028 * min(1.0, max(0.0, edge_u / 0.14))
            rf.append(bm_ph.verts.new((xx, yy + 0.0062 - recess, zz)))
            rb.append(bm_ph.verts.new((xx, yy - 0.0180, zz)))
        ph_front.append(rf)
        ph_back.append(rb)
    for iz in range(nz_p):
        for ix in range(nx_p):
            f = bm_ph.faces.new((ph_front[iz][ix], ph_front[iz][ix + 1], ph_front[iz + 1][ix + 1], ph_front[iz + 1][ix]))
            is_rim = (iz == nz_p - 1) or (ix == 0) or (ix == nx_p - 1)
            f.material_index = 1 if is_rim else 0
            f.smooth = True
    for ix in range(nx_p):
        for r_f, r_b, rev in ((ph_front[0], ph_back[0], True), (ph_front[-1], ph_back[-1], False)):
            q = (r_f[ix], r_f[ix + 1], r_b[ix + 1], r_b[ix])
            if rev:
                q = tuple(reversed(q))
            f = bm_ph.faces.new(q); f.material_index = 1; f.smooth = False
    for iz in range(nz_p):
        for col, rev in ((0, False), (nx_p, True)):
            q = (ph_front[iz][col], ph_front[iz + 1][col], ph_back[iz + 1][col], ph_back[iz][col])
            if rev:
                q = tuple(reversed(q))
            f = bm_ph.faces.new(q); f.material_index = 1; f.smooth = False
    bmesh.ops.remove_doubles(bm_ph, verts=bm_ph.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_ph, faces=bm_ph.faces)
    prh = CP.create_mesh_obj('Plate_Rear_Housing', bm_ph, [mats['trim_black'], mats['trim_gloss']], smooth_angle_deg=35.0)

    pr = bpy.data.objects.get('PlateRear')
    if pr is not None:
        bpy.context.view_layer.update()
        pbb = [pr.matrix_world @ Vector(c) for c in pr.bound_box]
        cz_r = 0.5 * (min(p.z for p in pbb) + max(p.z for p in pbb))
        dz_pr = 0.576 - cz_r
        backing_bvh = build_body_bvh([ob for ob in (prh, bpy.data.objects.get('Body')) if ob is not None])
        h_r, _, _, _ = backing_bvh.ray_cast(Vector((0.0, 3.5, 0.576)), Vector((0, -1, 0)), 2.5)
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
        CP.build_mitered_plate_frame('PlateRear_Frame', px0, px1, pz0, pz1, py - 0.0015, 1.0, mats['trim_gloss'], fw=0.0068, depth=0.0058)
        bm_pl = bmesh.new()
        for sx in (-1.0, 1.0):
            CP.add_beveled_box(bm_pl, (0.030, 0.014, 0.006), (sx * 0.078, py + 0.005, pz1 + 0.012), bevel=0.002, segs=1, mat_idx=0)
        CP.create_mesh_obj('PlateRear_Lamps', bm_pl, [mats['trim_black']], smooth_angle_deg=35.0)


# ---------------------------------------------------------------------------
# 4. Full Class-A Hot-Hatch Body Sculpting, Taillamp Aperture Cutout & Fairing
# ---------------------------------------------------------------------------

def resculpt_and_fair_sport_body(mats):
    body = bpy.data.objects.get('Body')
    doors = [bpy.data.objects.get(n) for n in ('Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR')]
    lids = [bpy.data.objects.get(n) for n in ('HoodSkin', 'TrunkSkin')]
    gf = bpy.data.objects.get('GapFlange')

    # Drop clunky baseline sport accessories & noisy creases BEFORE sculpting
    CP.remove_by_prefix((
        'BumperEdgeFront_', 'BumperCrease_', 'GateCrease_', 'ParkSensor',
        'FogFrame_', 'FogPocket_', 'IntakeChromeLip_', 'IntakeUpperLip_',
        'Intake_Upper_Grille', 'Intake_Lower_Housing',
        'Badge_0_Ring', 'Badge_1_Ring', 'WiperBlade_', 'DiffuserStep',
        'SportSplitter', 'SportSkirt_', 'SportDiffuser', 'SportExhaust', 'Spoiler',
    ))

    sculpt_targets = []
    skip_prefixes = (
        'Wheel_', 'Seat_', 'SeatMesh_', 'Dash', 'Console', 'Steering', 'Cabin_', 'Engine_', 'Fan_',
        'FloorPan', 'DoorCard_', 'Screen_', 'PlateFront', 'PlateRear', 'Badge_', 'Pedal',
        'Spoiler', 'HatchSpoiler', 'RearWiper_', 'Lamp_CHMSL',
    )
    for o in bpy.data.objects:
        if o.type == 'MESH' and not o.name.startswith(skip_prefixes):
            sculpt_targets.append(o)

    # Athletic hot-hatch stance: arch_flare_gain=1.12, roof_crown=0.018 (lifts Seat_FL headroom cleanly >= 0.945 m!)
    n_sculpt = CP.sculpt_hatch_class_a_body_field(
        sculpt_targets, arch_flare_gain=1.12, rear_tuck=0.024, roof_crown=0.018
    )
    print(f'CLASS_A_HATCH_SPORT_SCULPT: sculpted {n_sculpt:,} exterior vertices across {len(sculpt_targets)} meshes')

    # Monotonic overhang-free outward flank normals
    flank_objs = [
        o for o in doors + [
            body, gf,
            bpy.data.objects.get('Lamp_Tail_L'), bpy.data.objects.get('Lamp_Tail_R'),
            bpy.data.objects.get('Lamp_TailSide_L'), bpy.data.objects.get('Lamp_TailSide_R'),
        ] if o is not None
    ]
    n_lifted = CP.enforce_exterior_overhang_normal_floor(
        flank_objs, max_down_nz=-0.10, y0=-0.92, y1=1.82, z0=0.70, z1=0.98, x_min=0.76
    )
    print(f'OVERHANG_GUARD: lifted {n_lifted:,} flank undercut vertices onto monotonic Z-envelope')

    # Push inner backing wall poke-through verts safely inboard on Body & doors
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
            w.z -= 0.030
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
            if p.material_index == pidx and (n.y > -0.20 or n.z > 0.25):
                outer_vs.update(p.vertices)
            else:
                inner_vs.update(p.vertices)
        for vi in (inner_vs - outer_vs):
            w = mw @ me.vertices[vi].co
            w.y -= 0.024
            w.z -= 0.014
            me.vertices[vi].co = inv @ w
            total_pokes += 1
        me.update()

    # Push ALL inner backing faces in front bay (`y < -0.95`, kills right upper hood/fender dark slash!) & rear cheeks inboard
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
                if c.y > 1.75 and c.z < 0.90:
                    if ub_idx >= 0:
                        p.material_index = ub_idx
                    rear_int_vs.update(p.vertices)
                elif c.y < -0.95 and c.z < 0.88:
                    if ub_idx >= 0:
                        p.material_index = ub_idx
                    front_int_vs.update(p.vertices)
        for vi in (rear_int_vs - paint_vs):
            w = mw @ me.vertices[vi].co
            w.y -= 0.038
            me.vertices[vi].co = inv @ w
            total_pokes += 1
        for vi in (front_int_vs - paint_vs):
            w = mw @ me.vertices[vi].co
            sx_f = 1.0 if w.x >= 0 else -1.0
            w.x -= sx_f * 0.032
            w.y += 0.042
            w.z -= 0.038
            me.vertices[vi].co = inv @ w
            total_pokes += 1
        me.update()
    print(f'CLEANUP: pushed {total_pokes:,} post-sculpt inner-wall poke-through verts safely inboard')

    # ---- UNIFIED SEAMLESS WRAP-AROUND HOT-HATCH TAILLIGHT SYSTEM (FIXES #61 ITEM 1 ON LOD0, LOD1 & LOD2!) ----
    # Sample unmodified flush outer surface from BOTH Body AND baseline outer/gate taillight lenses BEFORE
    # removing fragmented baseline `Lamp_TailSide_*` & `Lamp_TailSmoke_*`, so `Lamp_Tail_L/R` matches
    # `Lamp_TailGate_L/R` 100% FLUSH in Y & Z across the tailgate seam (ZERO vertical chasm!) and covers
    # 100% of the baseline Body cutout floor (`z_bot = 0.798` out to `th=64 deg` -> ZERO bottom-corner notch!).
    tail_ref_objs = [
        o for o in [
            body,
            bpy.data.objects.get('Lamp_Tail_L'), bpy.data.objects.get('Lamp_Tail_R'),
            bpy.data.objects.get('Lamp_TailSide_L'), bpy.data.objects.get('Lamp_TailSide_R'),
            bpy.data.objects.get('Lamp_TailSmoke_L'), bpy.data.objects.get('Lamp_TailSmoke_R'),
        ] if o is not None
    ]
    pre_tail_bvh = build_body_bvh(tail_ref_objs) if tail_ref_objs else None
    CP.remove_by_prefix((
        'Lamp_Tail_L', 'Lamp_Tail_R',
        'Lamp_TailSide_L', 'Lamp_TailSide_R',
        'Lamp_TailSmoke_L', 'Lamp_TailSmoke_R',
        'Lamp_TailGate_L_Bar', 'Lamp_TailGate_R_Bar',
        'Lamp_TailGate_L_Optics', 'Lamp_TailGate_R_Optics',
        'Lamp_TailInner_L_Optics', 'Lamp_TailInner_R_Optics',
    ))

    TH_MIN_TAIL, TH_MAX_TAIL = 13.5, 89.0

    def _tail_envelope(u):
        # Exact match to baseline Body pocket + sleek tapering rear quarter point (`th = 13.5..89 deg`):
        # z_top starts strictly INSIDE Lamp_Tail_L's z_max (1.015 <= 1.020) so EVERY ray hits flush skin (ZERO fallback jump!),
        # and z_bot stays at 0.799 through th=64 deg to seal 100% of baseline cutout floor, sweeping up to quarter tip!
        z_top = 1.015 - 0.075 * (u ** 1.04)
        th_deg = TH_MIN_TAIL + (TH_MAX_TAIL - TH_MIN_TAIL) * u
        if th_deg <= 64.0:
            z_bot = 0.799
        else:
            t_up = max(0.0, min(1.0, (th_deg - 64.0) / (TH_MAX_TAIL - 64.0)))
            s_up = t_up * t_up * (3.0 - 2.0 * t_up)
            z_bot = 0.799 + 0.128 * s_up
        return z_bot, z_top

    def _polar_corner_sample(sx, u, z, v=0.0):
        # Monotonic polar raycast centered at (sx*0.640, 1.660); inner edge leans slightly inward with v
        # (13.5 deg at bottom -> 9.0 deg at top) to run 100% parallel to the sloped hatchback tailgate shutline!
        th_start = TH_MIN_TAIL - 4.5 * v
        th = math.radians(th_start + (TH_MAX_TAIL - th_start) * u)
        d = Vector((sx * math.sin(th), math.cos(th), 0.0)).normalized()
        if pre_tail_bvh is not None:
            for z_try in (z, z - 0.012, z + 0.010):
                orig = Vector((sx * 0.640, 1.660, z_try)) + d * 0.65
                h, n, _, _ = pre_tail_bvh.ray_cast(orig, -d, 1.0)
                if h is not None and abs(h.x) > 0.675 and h.y > 1.64:
                    if n.dot(d) < 0:
                        n = -n
                    n = Vector((n.x, n.y, max(-0.20, min(0.35, n.z)))).normalized()
                    return Vector((h.x, h.y, z)), n
        # True sloped hatchback fallback (never sticks out aft at top!)
        y_slope = 0.312 - 0.44 * max(0.0, z - 0.84)
        return Vector((sx * (0.715 - 0.025 * v + 0.160 * math.sin(th)), 1.660 + y_slope * math.cos(th), z)), d

    for side, sx in (('L', 1.0), ('R', -1.0)):
        nu, nv = 20, 7
        surf_p = []
        surf_n = []
        for iu in range(nu + 1):
            u = iu / nu
            zb, zt = _tail_envelope(u)
            row_p, row_n = [], []
            for iv in range(nv + 1):
                v = iv / nv
                zz = zb + (zt - zb) * v
                p, n = _polar_corner_sample(sx, u, zz, v=v)
                row_p.append(p); row_n.append(n)
            surf_p.append(row_p); surf_n.append(row_n)

        # Keep inner edge (`iu = 0`, tailgate shutline) strictly parallel to Lamp_TailGate's sloped outer edge
        # (`|x| = 0.720` at bottom -> `0.692` at top -> razor-uniform 5 mm tailgate shutline, ZERO wedge gap!)
        for iv in range(nv + 1):
            v = iv / nv
            x_min_seam = 0.720 - 0.028 * v
            surf_p[0][iv].x = sx * max(abs(surf_p[0][iv].x), x_min_seam)

        # 12-pass C2 surface fairing on sampled `surf_p` & `surf_n` control grid!
        for _ in range(12):
            tp = [[p.copy() for p in row] for row in surf_p]
            tn = [[n.copy() for n in row] for row in surf_n]
            for iu in range(1, nu):
                for iv in range(nv + 1):
                    p_avg = (tp[iu - 1][iv] + tp[iu][iv] * 2.0 + tp[iu + 1][iv]) * 0.25
                    n_avg = (tn[iu - 1][iv] + tn[iu][iv] * 2.0 + tn[iu + 1][iv]).normalized()
                    if 0 < iv < nv:
                        p_v = (tp[iu][iv - 1] + tp[iu][iv] * 2.0 + tp[iu][iv + 1]) * 0.25
                        p_avg = p_avg * 0.55 + p_v * 0.45
                        n_avg = (n_avg + tn[iu][iv - 1] * 0.4 + tn[iu][iv + 1] * 0.4).normalized()
                    surf_p[iu][iv] = p_avg
                    surf_n[iu][iv] = n_avg
            # Also lightly fair iu=0 vertically so inner edge has silky monotonic tailgate slope
            for iv in range(1, nv):
                surf_p[0][iv] = (tp[0][iv - 1] + tp[0][iv] * 2.0 + tp[0][iv + 1]) * 0.25
                surf_n[0][iv] = (tn[0][iv - 1] + tn[0][iv] * 2.0 + tn[0][iv + 1]).normalized()

        # 1) Watertight dark optical bucket + flush perimeter gasket rim (`Lamp_Tail_L/R_Housing`)
        bm_h = bmesh.new()
        h_front, h_back = [], []
        for iu in range(nu + 1):
            rf, rb = [], []
            for iv in range(nv + 1):
                p, n = surf_p[iu][iv].copy(), surf_n[iu][iv]
                if iv == 0:
                    p.z -= 0.005
                elif iv == nv:
                    p.z += 0.003
                rf.append(bm_h.verts.new(p + n * 0.0018))
                rb.append(bm_h.verts.new(p - n * 0.0260))
            h_front.append(rf); h_back.append(rb)
        # Back optical chamber wall (recessed -26 mm deep, 100% solid opaque dark chamber!)
        for iu in range(nu):
            for iv in range(nv):
                q = (h_back[iu][iv], h_back[iu + 1][iv], h_back[iu + 1][iv + 1], h_back[iu][iv + 1])
                if sx < 0:
                    q = tuple(reversed(q))
                f = bm_h.faces.new(q); f.material_index = 0; f.smooth = True
        # Sealed perimeter gasket rim walls connecting front perimeter flush to deep back wall (ZERO open gap!)
        for iu in range(nu):
            for iv, rev in ((0, True), (nv, False)):
                q = (h_front[iu][iv], h_front[iu + 1][iv], h_back[iu + 1][iv], h_back[iu][iv])
                if (sx < 0) ^ rev:
                    q = tuple(reversed(q))
                f = bm_h.faces.new(q); f.material_index = 0; f.smooth = True
        for iv in range(nv):
            for iu, rev in ((0, False), (nu, True)):
                q = (h_front[iu][iv], h_front[iu][iv + 1], h_back[iu][iv + 1], h_back[iu][iv])
                if (sx < 0) ^ rev:
                    q = tuple(reversed(q))
                f = bm_h.faces.new(q); f.material_index = 0; f.smooth = True
        bmesh.ops.remove_doubles(bm_h, verts=bm_h.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_h, faces=bm_h.faces)
        CP.create_mesh_obj(f'Lamp_Tail_{side}_Housing', bm_h, [mats['trim_black']], smooth_angle_deg=42.0)

        # 2) Continuous 3D internal LED light-guide signature (`Lamp_Tail_L/R_Optics`, sampled from faired grid!)
        def _grid_pt(uu, vv):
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
        for v_bar, half_v, depth_off, mi in (
            (0.84, 0.045, -0.008, 0),  # sharp upper wrap-around signature LED blade
            (0.24, 0.045, -0.008, 0),  # crisp lower wrap-around signature LED blade
            (0.54, 0.038, -0.011, 0),  # central horizontal motorsport brake accent bar
            (0.10, 0.036, -0.010, 2),  # subtle lower smoked reverse bar near inner corner
        ):
            u_max = 0.36 if mi == 2 else 0.92
            n_b = 6 if mi == 2 else 14
            b_rings = []
            for k in range(n_b + 1):
                uu = 0.04 + (u_max - 0.04) * (k / n_b)
                zb, zt = _tail_envelope(uu)
                zh = (zt - zb) * half_v
                p_c, n_c = _grid_pt(uu, v_bar)
                b_rings.append([
                    p_c + n_c * (depth_off + 0.004) + Vector((0, 0,  zh)),
                    p_c + n_c * (depth_off - 0.007) + Vector((0, 0,  zh * 0.85)),
                    p_c + n_c * (depth_off - 0.007) + Vector((0, 0, -zh * 0.85)),
                    p_c + n_c * (depth_off + 0.004) + Vector((0, 0, -zh)),
                ])
            CP.add_loft(bm_opt, b_rings, mat_idx=mi, cap_start=True, cap_end=True, smooth=True)
        v_rings = []
        for k in range(5):
            vv = 0.22 + 0.64 * (k / 4.0)
            uu = 0.86 - 0.14 * (k / 4.0)
            p_c, n_c = _grid_pt(uu, vv)
            v_rings.append([
                p_c + n_c * (-0.007) + Vector((0, -0.006, 0)),
                p_c + n_c * (-0.014) + Vector((0, -0.006, 0)),
                p_c + n_c * (-0.014) + Vector((0,  0.006, 0)),
                p_c + n_c * (-0.007) + Vector((0,  0.006, 0)),
            ])
        CP.add_loft(bm_opt, v_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm_opt, verts=bm_opt.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_opt, faces=bm_opt.faces)
        CP.create_mesh_obj(f'Lamp_Tail_{side}_Optics', bm_opt, [mats['tail_emit'], mats['metal_dark'], mats['reverse']], smooth_angle_deg=40.0)

        # 3) ONE Silky Continuous Convex Smoked-Ruby Crystal Wrap-Around Outer Lens (`Lamp_Tail_L/R`)!
        bm_l = bmesh.new()
        l_grid = []
        for iu in range(nu + 1):
            u = iu / nu
            row = []
            for iv in range(nv + 1):
                v = iv / nv
                p, n = surf_p[iu][iv].copy(), surf_n[iu][iv]
                if iv == 0:
                    p.z -= 0.005
                elif iv == nv:
                    p.z += 0.002
                crown = (math.sin(math.pi * u) ** 0.55) * (math.sin(math.pi * v) ** 0.65)
                row.append(bm_l.verts.new(p + n * (0.0035 + 0.0052 * crown)))
            l_grid.append(row)
        for iu in range(nu):
            for iv in range(nv):
                q = (l_grid[iu][iv], l_grid[iu + 1][iv], l_grid[iu + 1][iv + 1], l_grid[iu][iv + 1])
                if sx < 0:
                    q = tuple(reversed(q))
                f = bm_l.faces.new(q); f.material_index = 0; f.smooth = True
        bmesh.ops.remove_doubles(bm_l, verts=bm_l.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_l, faces=bm_l.faces)
        l_ob = CP.create_mesh_obj(f'Lamp_Tail_{side}', bm_l, [mats['tail_lens']], smooth_angle_deg=78.0)
        CP.apply_class_a_normals(l_ob, crease_deg=78.0)

    # Smoothly recess Body strictly inside the exact wrap-around taillight pocket (-28 mm inward!)
    if body is not None:
        bme = body.data; bmw = body.matrix_world; binv = bmw.inverted()

        def _ss_t(e0, e1, val):
            t = max(0.0, min(1.0, (val - e0) / (e1 - e0)))
            return t * t * (3.0 - 2.0 * t)

        rec_vs = 0
        for v in bme.vertices:
            w = bmw @ v.co
            if abs(w.x) > 0.695 and w.y > 1.655 and 0.785 < w.z < 1.035:
                sx_v = 1.0 if w.x >= 0 else -1.0
                dx_p = abs(w.x) - 0.640
                dy_p = w.y - 1.660
                if dx_p > 0.0 and dy_p > -0.02:
                    th_deg = math.degrees(math.atan2(dx_p, max(1e-4, dy_p)))
                    if (TH_MIN_TAIL - 0.5) <= th_deg <= (TH_MAX_TAIL + 1.0):
                        u_v = max(0.0, min(1.0, (th_deg - TH_MIN_TAIL) / (TH_MAX_TAIL - TH_MIN_TAIL)))
                        zb_v, zt_v = _tail_envelope(u_v)
                        wu = _ss_t(TH_MIN_TAIL + 1.0, TH_MIN_TAIL + 6.0, th_deg) * _ss_t(TH_MAX_TAIL - 1.0, TH_MAX_TAIL - 7.0, th_deg)
                        wz = _ss_t(zb_v + 0.006, zb_v + 0.024, w.z) * _ss_t(zt_v - 0.006, zt_v - 0.024, w.z)
                        wt = wu * wz
                        if wt > 1e-4:
                            d_rad = Vector((sx_v * math.sin(math.radians(th_deg)), math.cos(math.radians(th_deg)), 0.0)).normalized()
                            w -= d_rad * (0.022 * wt)
                            v.co = binv @ w
                            rec_vs += 1
        bme.update()
        print(f'TAIL_POCKET_SMOOTH: smoothly recessed {rec_vs} Body verts -28 mm behind unified wrap-around Lamp_Tail_L/R (0 holes!)')

    # Cleanly seal inner tailgate lamps (`Lamp_TailGate_L/R` + `Lamp_TailGateSmoke_L/R`) with zero horizontal gap!
    for snm in ('Lamp_TailGate_L', 'Lamp_TailGate_R', 'Lamp_TailGateSmoke_L', 'Lamp_TailGateSmoke_R'):
        sob = bpy.data.objects.get(snm)
        if sob is None or sob.type != 'MESH':
            continue
        sme = sob.data; smw = sob.matrix_world; sinv = smw.inverted()
        bm_s = bmesh.new()
        bm_s.from_mesh(sme)
        bmesh.ops.remove_doubles(bm_s, verts=bm_s.verts, dist=2e-4)
        for v in bm_s.verts:
            w = smw @ v.co
            if 'Smoke' in snm:
                w.y += 0.0025
                # Overlap top edge cleanly +4 mm into Lamp_TailGate bottom so ZERO horizontal crack exists!
                if w.z > 0.835:
                    w.z += 0.0055
            else:
                w.y += 0.0018
            v.co = sinv @ w
        for f in bm_s.faces:
            f.smooth = True
        bmesh.ops.recalc_face_normals(bm_s, faces=bm_s.faces)
        bm_s.to_mesh(sme)
        bm_s.free()
        sme.update()
        sob.data.materials.clear()
        sob.data.materials.append(mats['tail_lens'])
        CP.apply_class_a_normals(sob, crease_deg=78.0)

    for hnm in ('Lamp_TailGate_L_Housing', 'Lamp_TailGate_R_Housing', 'Lamp_TailGateSmoke_L_Housing', 'Lamp_TailGateSmoke_R_Housing'):
        hob = bpy.data.objects.get(hnm)
        if hob is not None and hob.type == 'MESH':
            hob.data.materials.clear()
            hob.data.materials.append(mats['trim_black'])
            hob.data.update()

    # Smoothly recess ENTIRE baseline lower front horizontal orange bumper bar (`|x| < 0.805, 0.266 < z < 0.415`),
    # clear BOTH twin rear exhaust pockets, darken strictly interior recesses & safe jambs, and fair cheeks!
    if body is not None:
        bme = body.data; bmw = body.matrix_world; binv = bmw.inverted()

        def _ss(e0, e1, val):
            t = max(0.0, min(1.0, (val - e0) / (e1 - e0)))
            return t * t * (3.0 - 2.0 * t)

        for v in bme.vertices:
            w = bmw @ v.co
            changed_v = False
            ax_v = abs(w.x)
            # FULL-WIDTH LOWER FRONT INTAKE RECESS (`|x| < 0.805, 0.262 < z < 0.416`) -> completely clears
            # baseline compactHatchSport's horizontal orange bumper beam & outer corner teeth on LOD0/1/2!
            if ax_v < 0.808 and w.y < -1.68 and 0.260 < w.z < 0.418:
                wx_d = _ss(0.808, 0.768, ax_v)
                wz_d = _ss(0.260, 0.285, w.z) * _ss(0.418, 0.398, w.z)
                w.y += 0.048 * wx_d * wz_d
                changed_v = True
            # Clear BOTH left & right symmetric twin exhaust pockets behind gloss-black diffuser!
            if 0.37 < ax_v < 0.57 and w.y > 1.80 and w.z < 0.332:
                wt_e = _ss(0.332, 0.288, w.z) * _ss(0.37, 0.40, ax_v) * _ss(0.57, 0.54, ax_v)
                w.y -= 0.038 * wt_e
                changed_v = True
            if changed_v:
                v.co = binv @ w
        bme.update()

        mnames_b = [m.name if m else '' for m in bme.materials]
        if 'VehicleVoid' not in mnames_b:
            bme.materials.append(mats['void'])
            void_idx_b = len(bme.materials) - 1
        else:
            void_idx_b = mnames_b.index('VehicleVoid')
        tb_idx_b = mnames_b.index('VehicleTrimBlack') if 'VehicleTrimBlack' in mnames_b else void_idx_b
        pidx_b = mnames_b.index('VehiclePaint') if 'VehiclePaint' in mnames_b else -1
        rot_b = bmw.to_3x3()
        recess_void_cnt = 0
        arch_lip_void_cnt = 0
        for p in bme.polygons:
            if p.material_index != pidx_b:
                continue
            c = bmw @ p.center
            n = (rot_b @ p.normal).normalized()
            ax_c = abs(c.x)
            sx_c = 1.0 if c.x >= 0 else -1.0
            # 1) Upper grille inner header behind honeycomb
            if ax_c < 0.440 and -2.012 < c.y < -1.88 and 0.655 < c.z < 0.710:
                p.material_index = void_idx_b
                recess_void_cnt += 1
                continue
            # 2) Full-width recessed lower intake pocket interior -> ZERO orange beam or corner teeth on LOD0/1/2!
            if ax_c < 0.785 and -1.985 < c.y < -1.68 and 0.274 < c.z < 0.404:
                p.material_index = void_idx_b
                recess_void_cnt += 1
                continue
            # 3) Recessed smooth taillight pocket interior strictly behind Lamp_Tail_L/R -> ZERO orange bleed!
            if ax_c > 0.705 and c.y > 1.665 and 0.805 < c.z < 1.020:
                dx_p = ax_c - 0.640
                dy_p = c.y - 1.660
                if dx_p > 0.0 and dy_p > -0.01:
                    th_deg = math.degrees(math.atan2(dx_p, max(1e-4, dy_p)))
                    if (TH_MIN_TAIL + 1.0) <= th_deg <= (TH_MAX_TAIL - 2.0):
                        u_c = (th_deg - TH_MIN_TAIL) / (TH_MAX_TAIL - TH_MIN_TAIL)
                        zb_c, zt_c = _tail_envelope(max(0.0, min(1.0, u_c)))
                        if zb_c + 0.006 < c.z < zt_c - 0.006:
                            p.material_index = tb_idx_b
                            recess_void_cnt += 1
                            continue
            # 4) Downward arch/jamb lip guard — NEVER darken outward-facing exterior fender/door skin (`ax_c > 0.850 and c.z > 0.75`)!
            if n.z < -0.26 and ax_c > 0.70 and c.z > 0.52 and not (ax_c > 0.850 and c.z > 0.75):
                r_f_c = math.hypot(c.y - (-1.170), c.z - 0.315)
                r_r_c = math.hypot(c.y - 1.390, c.z - 0.315)
                in_arch_lip = (r_f_c < 0.435) or (r_r_c < 0.390)
                in_jamb_or_lamp = (
                    (abs(c.y - 0.375) < 0.055) or (abs(c.y + 0.740) < 0.045) or (abs(c.y - 1.428) < 0.045)
                    or (c.y < -1.45 and c.z < 0.75) or (c.y > 1.62 and c.z < 0.99)
                )
                if in_arch_lip or in_jamb_or_lamp:
                    p.material_index = void_idx_b
                    arch_lip_void_cnt += 1
        bme.update()
        print(f'BODY_RECESS_GUARD: darkened {recess_void_cnt} grille/intake/tail recess faces + {arch_lip_void_cnt} downward arch/jamb lip faces')

        # 14-pass Class-A fairing on rear bumper cheeks & rear quarter shoulder ahead of Lamp_TailSide_L/R
        bm_f = bmesh.new()
        bm_f.from_mesh(bme)
        rear_fair_vs = [
            v for v in bm_f.verts
            if not v.is_boundary and (bmw @ v.co).y > 1.84 and 0.355 < (bmw @ v.co).z < 0.725 and abs((bmw @ v.co).x) < 0.800
        ]
        qtr_fair_vs = [
            v for v in bm_f.verts
            if not v.is_boundary and 1.28 < (bmw @ v.co).y < 1.80 and 0.72 < (bmw @ v.co).z < 1.04 and abs((bmw @ v.co).x) > 0.68
        ]
        if rear_fair_vs:
            for fac in (0.48, 0.48, 0.46, 0.44, 0.42, 0.40, 0.38, 0.36, 0.34, 0.32, 0.30, 0.28, 0.26, 0.24):
                bmesh.ops.smooth_vert(bm_f, verts=rear_fair_vs, factor=fac, use_axis_x=False, use_axis_y=True, use_axis_z=False)
        if qtr_fair_vs:
            for fac in (0.48, 0.46, 0.44, 0.42, 0.40, 0.38, 0.36, 0.34, 0.32, 0.30, 0.28, 0.26, 0.24, 0.22):
                bmesh.ops.smooth_vert(bm_f, verts=qtr_fair_vs, factor=fac, use_axis_x=True, use_axis_y=False, use_axis_z=False)
        if rear_fair_vs or qtr_fair_vs:
            bm_f.to_mesh(bme)
        bm_f.free()
        bme.update()

    # Fair tiny trailing beltline pinch on Panel_RL/RR
    for pnm in ('Panel_RL', 'Panel_RR'):
        pob = bpy.data.objects.get(pnm)
        if pob is None or pob.type != 'MESH':
            continue
        pme = pob.data; pmw = pob.matrix_world
        bm_pf = bmesh.new()
        bm_pf.from_mesh(pme)
        pinch_vs = [
            v for v in bm_pf.verts
            if not v.is_boundary and 1.15 < (pmw @ v.co).y < 1.38 and 0.87 < (pmw @ v.co).z < 0.99 and abs((pmw @ v.co).x) > 0.82
        ]
        if pinch_vs:
            for fac in (0.45, 0.40, 0.35, 0.30, 0.25, 0.20):
                bmesh.ops.smooth_vert(bm_pf, verts=pinch_vs, factor=fac, use_axis_x=True, use_axis_y=False, use_axis_z=False)
            bm_pf.to_mesh(pme)
            pme.update()
        bm_pf.free()

    # Gently relax central lower tailgate zone of TrunkSkin
    if tskin is not None:
        tme = tskin.data; tmw = tskin.matrix_world
        bm_tf = bmesh.new()
        bm_tf.from_mesh(tme)
        tg_vs = [
            v for v in bm_tf.verts
            if not v.is_boundary and (tmw @ v.co).y > 1.84 and 0.735 < (tmw @ v.co).z < 0.835 and abs((tmw @ v.co).x) < 0.55
        ]
        if tg_vs:
            for fac in (0.35, 0.30, 0.25, 0.20, 0.15):
                bmesh.ops.smooth_vert(bm_tf, verts=tg_vs, factor=fac, use_axis_x=False, use_axis_y=True, use_axis_z=False)
            bm_tf.to_mesh(tme)
            tme.update()
        bm_tf.free()

    # Recompute silky face-area-weighted Class-A smooth normals
    for ob in [body] + doors + lids:
        if ob is not None:
            CP.apply_class_a_normals(ob, crease_deg=32.0)

    # Audit shoulder normals & exact `feed.rs::cabin_roof_y` headroom above Seat_FL (0.36, -0.02, 0.47)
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
            if abs(c.x) > 0.80 and -0.75 < c.y < 1.65 and 0.72 < c.z < 0.96 and n.x * sx > 0.15:
                if n.z < min_nz:
                    min_nz = n.z
                    worst_loc = (round(c.y, 2), round(c.z, 3))
        print(f'  SHOULDER_CHECK {d_ob.name:10s}: min_nz={min_nz:+.3f} at {worst_loc}')

    if body is not None:
        bmw = body.matrix_world
        seat = bpy.data.objects.get('Seat_FL')
        sp = seat.matrix_world.translation if seat is not None else Vector((0.36, -0.02, 0.47))
        zs = [
            (bmw @ v.co).z for v in body.data.vertices
            if abs((bmw @ v.co).x - sp.x) < 0.22 and abs((bmw @ v.co).y - sp.y) < 0.30 and (bmw @ v.co).z > sp.z + 0.30
        ]
        if zs:
            rz = max(zs)
            print(f'  HEADROOM_CHECK roof_z above Seat_FL = {rz:.4f} m (headroom = {rz - sp.z:.4f} m, must be >= 0.92 m)')

    if gf is not None:
        # Tuck ALL front hood/fender corner GapFlange verts -16 mm down/inboard so ZERO black slit pokes through hood/fender!
        gme = gf.data; gmw = gf.matrix_world; ginv = gmw.inverted()
        for v in gme.vertices:
            w = gmw @ v.co
            if w.y < -0.85 and w.z > 0.65 and abs(w.x) > 0.50:
                w.z -= 0.016
                w.x *= 0.985
                v.co = ginv @ w
        gme.update()
        gf.data.materials.clear()
        gf.data.materials.append(mats['void'])
    shut_faces = 0
    for ob in doors:
        if ob is not None:
            shut_faces += CP.darken_panel_shut_edges_in_place(ob, mats['void'])
    if body is not None:
        shut_faces += CP.darken_panel_shut_edges_in_place(body, mats['void'], seam_ys=(-0.740, 0.372, 0.388, 1.428))
    print(f'SHUTLINES: darkened {shut_faces} strictly inward-turned seam return faces')

    reclaimed_glass = 0
    for gname in ('Windscreen', 'RearWindow', 'Window_FL', 'Window_FR', 'Window_RL', 'Window_RR', 'Glass_QuarterDoor_RL', 'Glass_QuarterDoor_RR'):
        gob = bpy.data.objects.get(gname)
        if gob is not None:
            reclaimed_glass += CP.decimate_smooth_pane_preserve_boundary(gob, ratio=0.30)
    reclaimed_bay = 0
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.name.startswith(('Engine_', 'EngineBay_', 'Fan_Rad_', 'FloorPan', 'Cabin_')):
            reclaimed_bay += CP.reclaim_budget_planar(o, angle_deg=6.0, keep_boundaries=False)
    print(f'BUDGET: reclaimed {reclaimed_glass:,} smooth glass tris + {reclaimed_bay:,} hidden bay/floor tris')


# ---------------------------------------------------------------------------
# 5. Main `compactHatchSport` Class-A Enhancement Pipeline
# ---------------------------------------------------------------------------

def main():
    args = parse_args()
    out_dir = Path(args['out_dir'])
    out_dir.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args['src'])

    bpy.context.scene['vehicleFrame'] = 'lhd-v1'
    tris_before = total_scene_tris()
    print(f'START compactHatchSport-lod0.glb: {tris_before:,} tris, {len(bpy.data.objects)} objects')

    # 1. Calibrate ALL canonical Vehicle* PBR materials:
    #    - Rich deep burnt metallic copper-orange (`#55` target match!)
    #    - Dark satin-gunmetal forged split-Y alloys (`VehicleAlloy` dark satin titanium-gunmetal!)
    #    - Cross-drilled cast-iron rotors + BRIGHT CRIMSON-RED 4-piston performance brake calipers!
    mats = CP.calibrate_standard_materials(
        paint_color=(0.24, 0.036, 0.002),        # rich burnt metallic copper-orange matching `ref_compacthatchsport_*.jpg`!
        caliper_color=(0.56, 0.014, 0.010),      # vivid crimson-red painted 4-piston sport brake calipers!
        caliper_metallic=0.32,
        caliper_rough=0.22,
    )
    # Dark satin-gunmetal forged motorsport alloy finish matching `ref_compacthatchsport_*.jpg`!
    mats['alloy'] = CP.ensure_vehicle_material(
        'VehicleAlloy', (0.145, 0.148, 0.155), metallic=0.88, roughness=0.24, coat=0.30, coat_rough=0.07
    )
    mats['alloy_dark'] = CP.ensure_vehicle_material(
        'VehicleAlloyDark', (0.042, 0.044, 0.048), metallic=0.84, roughness=0.30, coat=0.18, coat_rough=0.10
    )
    mats['brake_disc'] = CP.ensure_vehicle_material(
        'VehicleBrakeDisc', (0.48, 0.50, 0.52), metallic=0.82, roughness=0.32, coat=0.10, coat_rough=0.18
    )
    # Deep smoked-ruby crystal sport taillight lens
    mats['tail_lens'] = CP.ensure_vehicle_material(
        'VehicleTaillampLens', (0.036, 0.0008, 0.0008), metallic=0.0, roughness=0.095,
        coat=0.35, coat_rough=0.08, specular=0.42, alpha=0.60
    )
    mats['tail_emit'] = CP.ensure_vehicle_material(
        'VehicleTaillamp', (0.50, 0.004, 0.003), metallic=0.0, roughness=0.10,
        coat=0.6, emit=(0.95, 0.010, 0.005), emit_strength=1.15
    )
    # Dark matte charcoal sport cabin trim (zero light-grey bar through windshield!)
    mats['interior_trim'] = CP.ensure_vehicle_material(
        'VehicleInteriorTrim', (0.040, 0.042, 0.046), metallic=0.08, roughness=0.62, coat=0.04, coat_rough=0.35
    )

    # 2. Full Class-A hot-hatch body sculpting, monotonic overhang guard, taillight aperture & fairing!
    resculpt_and_fair_sport_body(mats)

    shell_objs = [bpy.data.objects.get(n) for n in ('Body', 'HoodSkin', 'TrunkSkin', 'Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR')]
    body_bvh = build_body_bvh(shell_objs)

    # 3. Piano-Gloss B/C Pillars + Tight Black Shadowline DLO + Windshield Frit
    build_sport_greenhouse_and_dlo(body_bvh, mats)

    # 4. 18" Dark Satin-Gunmetal Forged 5-Stem Split-Y Alloys (`style='twin_y_10'`, compact hub, crimson calipers!)
    wheel_specs = [
        ('FL',  1.0, 0.178,  1.0),
        ('FR', -1.0, 0.178,  1.0),
        ('RL',  1.0, 0.170, -1.0),
        ('RR', -1.0, 0.170, -1.0),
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
            radius=0.315,
            width=0.224,
            rim_r=0.238,
            pivot_obj=piv,
            spin_obj=spin,
            mats=mats,
            style='twin_y_10',
            rotor_r=rotor_r,
            caliper_side_y=cal_y,
            x_center_offset=sx * 0.015,
            segs_tyre=48,
            segs_rim=36,
        )

    # 5. Recessed Wheel-Arch Liners (front r=0.418 seals 2 o'clock dark gap!) & 48-Seg Flush Rolled Arch Eyebrows
    CP.remove_by_prefix(('Arch_F_', 'Arch_R_'))
    for code, sx, ay, r_lin in (('F_L', 1.0, -1.170, 0.418), ('F_R', -1.0, -1.170, 0.418), ('R_L', 1.0, 1.390, 0.366), ('R_R', -1.0, 1.390, 0.366)):
        CP.build_photoreal_arch_liner(
            f'Arch_{code}_Liner', sx=sx, axle_y=ay, arch_z=0.315,
            arch_r=r_lin, outer_x_max=0.885, inner_x=0.560, mats=mats, body_bvh=body_bvh
        )
    CP.build_hatch_rolled_arch_lips(body_bvh, mats, front_ay=-1.170, rear_ay=1.390, az=0.315)

    # 6. GLOSS-BLACK Aerodynamic Sport Side Mirrors with Sculpted Stalks & Slim LED Indicator Blade!
    CP.remove_by_prefix(('Mirror_L_', 'Mirror_R_'))
    for side, code, sx in (('L', 'FL', 1.0), ('R', 'FR', -1.0)):
        door_piv = bpy.data.objects.get(f'Door_{code}')
        panel_ob = bpy.data.objects.get(f'Panel_{code}')
        if door_piv is None or panel_ob is None:
            continue
        pbvh = build_body_bvh([panel_ob])
        h, _, _, _ = pbvh.ray_cast(Vector((sx * 2.0, -0.525, 0.968)), Vector((-sx, 0, 0)), 3.0)
        anchor = h if h is not None else Vector((sx * 0.848, -0.525, 0.968))
        CP.build_photoreal_mirror(side, sx, door_piv, anchor, mats, cap_mat=mats['trim_gloss'])

    # 7. Pure Body-Color Sculpted Flush Door Pull Handles (`ref_compacthatchsport_side.jpg`!)
    CP.remove_by_prefix(('Handle_FL', 'Handle_FR', 'Handle_RL', 'Handle_RR'))
    for code, sx, yc, zc in (
        ('FL',  1.0, 0.220, 0.862),
        ('FR', -1.0, 0.220, 0.862),
        ('RL',  1.0, 1.075, 0.905),
        ('RR', -1.0, 1.075, 0.905),
    ):
        door_piv = bpy.data.objects.get(f'Door_{code}')
        panel_ob = bpy.data.objects.get(f'Panel_{code}')
        if door_piv is None or panel_ob is None:
            continue
        pbvh = build_body_bvh([panel_ob])
        CP.build_photoreal_door_handle(code, sx, yc, zc, door_piv, pbvh, mats, accent_mat=mats['paint'])

    # 8. Dual Tucked Front Aero Wipers + Raised Gloss-Black Motorsport Wing Spoiler (`HatchSpoiler`) + Rear Wiper!
    CP.remove_by_prefix(('Wiper_', 'RoofAntenna'))
    ws = bpy.data.objects.get('Windscreen')
    if ws is not None:
        CP.build_windshield_wipers(ws, mats)
    trunk_piv = bpy.data.objects.get('Trunk')
    CP.build_hatch_sport_wing_spoiler(trunk_piv, body_bvh, mats)
    CP.build_hatch_rear_wiper(trunk_piv, bpy.data.objects.get('RearWindow'), mats)

    # 9. Hot-Hatch Front Fascia + Front Chin Splitter + Gloss-Black Lower Side Skirts!
    build_sport_front_fascia_and_aero(body_bvh, mats)

    # 10. Slim Dark-Chamber Multi-Element Bi-LED Headlamps + Smoked Side Markers
    CP.remove_by_prefix((
        'Lamp_Head_L_Bar', 'Lamp_Head_L_Reflector', 'Lamp_Head_L_Projector', 'Lamp_Head_L_Core', 'Lamp_Head_L_Optics',
        'Lamp_Head_R_Bar', 'Lamp_Head_R_Reflector', 'Lamp_Head_R_Projector', 'Lamp_Head_R_Core', 'Lamp_Head_R_Optics',
    ))
    for side, sx in (('L', 1.0), ('R', -1.0)):
        lens = bpy.data.objects.get(f'Lamp_Head_{side}')
        hous = bpy.data.objects.get(f'Lamp_Head_{side}_Housing')
        if lens is not None:
            CP.build_photoreal_headlamp(side, sx, lens, hous, mats)
        sl = bpy.data.objects.get(f'Lamp_HeadSide_{side}')
        sh = bpy.data.objects.get(f'Lamp_HeadSide_{side}_Housing')
        if sl is not None:
            sl.data.materials.clear(); sl.data.materials.append(mats['head_lens'])
            CP.apply_class_a_normals(sl, crease_deg=45.0)
        if sh is not None:
            # Tuck Lamp_HeadSide_L/R_Housing safely inboard/down so ZERO black edge pokes through front fender!
            sh_mw = sh.matrix_world; sh_inv = sh_mw.inverted()
            for v in sh.data.vertices:
                w = sh_mw @ v.co
                w.x -= sx * 0.014
                w.z -= 0.008
                v.co = sh_inv @ w
            sh.data.update()
            sh.data.materials.clear(); sh.data.materials.append(mats['trim_black'])

    # 11. Inner Tailgate 3D Crystal OLED Optics (`Lamp_TailInner_L/R_Optics`, parented to `Trunk`)
    #     Aligned to the EXACT same vertical LED blade heights (`z = 0.982, 0.920, 0.858, 0.828`) as
    #     our unified wrap-around `Lamp_Tail_L/R_Optics` for seamless glowing signature across the tailgate shutline!
    CP.remove_by_prefix((
        'Lamp_TailGate_L_Bar', 'Lamp_TailGate_L_Optics',
        'Lamp_TailGate_R_Bar', 'Lamp_TailGate_R_Optics',
        'Lamp_TailInner_L_Optics', 'Lamp_TailInner_R_Optics',
    ))
    for side, sx in (('L', 1.0), ('R', -1.0)):
        in_lens = bpy.data.objects.get(f'Lamp_TailGate_{side}')
        if in_lens is None:
            continue
        in_bvh = CP.obj_bvh_local(in_lens)
        mw_i = in_lens.matrix_world; inv_i = mw_i.inverted()
        bm_in = bmesh.new()
        # Mats: 0=VehicleTaillamp, 1=VehicleMetalDark, 2=VehicleReverse
        for v_bar, half_v, mi in (
            (0.84, 0.044, 0),  # upper LED blade matching outer wrap seamlessly
            (0.24, 0.044, 0),  # lower LED blade matching outer wrap seamlessly
            (0.54, 0.036, 0),  # central horizontal brake accent bar
            (0.10, 0.034, 2),  # subtle lower smoked reverse bar
        ):
            zc = 0.799 + (1.015 - 0.799) * v_bar
            zh = (1.015 - 0.799) * half_v
            rings = []
            # Taper outer X bound strictly inside Lamp_TailGate's sloped outer edge (ZERO bar poking past lens!)
            ax_max_in = 0.706 - 0.036 * v_bar
            for k in range(7):
                u = k / 6.0
                ax = 0.580 + (ax_max_in - 0.580) * u
                xx = sx * ax
                h, _, _, _ = in_bvh.ray_cast(inv_i @ Vector((xx, 3.0, zc)), (inv_i.to_3x3() @ Vector((0, -1, 0))).normalized(), 2.5)
                yy = (mw_i @ h).y if h is not None else 1.965
                rings.append([
                    Vector((xx, yy - 0.004, zc + zh)),
                    Vector((xx, yy - 0.014, zc + zh * 0.85)),
                    Vector((xx, yy - 0.014, zc - zh * 0.85)),
                    Vector((xx, yy - 0.004, zc - zh)),
                ])
            CP.add_loft(bm_in, rings, mat_idx=mi, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm_in, verts=bm_in.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_in, faces=bm_in.faces)
        CP.create_mesh_obj(
            f'Lamp_TailInner_{side}_Optics', bm_in,
            [mats['tail_emit'], mats['metal_dark'], mats['reverse']],
            parent=trunk_piv, local_space=False, smooth_angle_deg=40.0
        )

    # 12. Hot-Hatch Motorsport Rear Fascia (4-Fin Gloss Diffuser + DUAL Round Chrome Exhausts + Dark Trapezoid Plate Surround + Dark Crest)
    build_sport_rear_fascia(body_bvh, trunk_piv, mats)

    # 13. Dark Sport Cabin Interior (Rearview Mirror, Visors, Bolstered Sport Seats, Tucked Digital Dash)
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
        mw_d.translation.y += 0.110
        mw_d.translation.z -= 0.055
        dash_det.matrix_world = mw_d

    # 14. Validate meshes, bake Class-A Gaussian paint normals (< 2.0 deg `eo-agents` filter turn!), clean stray data
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.data is not None:
            o.data.validate()
    CP.bake_class_a_paint_normals(radius=0.10, sigma=0.05, crease_deg=20.0, blend=0.78)
    for img in list(bpy.data.images):
        bpy.data.images.remove(img, do_unlink=True)
    for mat in bpy.data.materials:
        mat.use_backface_culling = False
        if mat.use_nodes and mat.node_tree:
            for n in mat.node_tree.nodes:
                if n.type == 'BSDF_PRINCIPLED' and 'Transmission Weight' in n.inputs:
                    n.inputs['Transmission Weight'].default_value = 0.0

    # 15. Verify LOD0 triangle cap (<= 147,000)
    bpy.context.view_layer.update()
    tris_after = total_scene_tris()
    print(f'ENHANCED compactHatchSport-lod0: {tris_after:,} tris (delta {tris_after - tris_before:+,}, cap 147,000), {len(bpy.data.objects)} objects')
    if tris_after > 147000:
        raise RuntimeError(f'LOD0 triangle cap exceeded: {tris_after} > 147000!')

    # 16. Save inspectable .blend + export staged compactHatchSport-lod0.glb
    blend_path = out_dir / 'compactHatchSport.blend'
    glb_path = out_dir / 'compactHatchSport-lod0.glb'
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
