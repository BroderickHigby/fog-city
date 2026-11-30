"""Deterministic Blender 5.x Class-A photorealistic resculpting pipeline for `compactHatch`
(Vehicle #4 of 21 — Playable Hero #2 & base platform for the 3-car hatchback family `#4-#6`).

Transforms pristine `compactHatch-lod0.glb` (`length=4.06 m`, `wheel_radius=0.315 m`) into a
photorealistic taut European 5-door hatchback matched to the studio reference targets
(`ref_compacthatch_{front34,rear34,side}.jpg`):
  1. Unified C-infinity Class-A hatchback body sculpting (`CP.sculpt_hatch_class_a_body_field`):
     - Gentle convex roof crown (`+11 mm` over `Seat_FL` -> headroom `~0.94 m >= 0.92 m`!),
       twin V-converging hood power creases, taut rising shoulder character crease through
       body-color flush handles, concave lower door rocker scallop, muscular wheel-arch haunches,
       overhang-free outward flank normals (`min_nz >= -0.15`), and 48-seg flush rolled arch lips.
  2. Taut European Greenhouse & Aero Hardware:
     - Piano-gloss black B-pillars & rear C-division mullion, tight satin-black OEM DLO window
       framing (`DLO_HatchTrim`, LOD1-immune), windshield ceramic frit + ADAS patch, body-color
       aerodynamic mirrors with sculpted stalks & LED signal, body-color flush pull handles,
       tucked front aero wipers, flush body-color roof-edge spoiler (`HatchSpoiler` + `Lamp_CHMSL`,
       preserved on LOD0/1/2!), and sleek black rear tailgate wiper (`RearWiper_Assembly`).
  3. Crisp Hatchback Front Fascia:
     - Compact dark 3D honeycomb upper grille with ONE razor-crisp horizontal bright-chrome bar
       linking slim dark-chamber bi-LED headlamps with sharp white L-DRLs (`Lamp_Head_L/R_Core`),
       subtle 3D brushed-silver vertical diamond crest on the painted nose bridge above the grille,
       and wide lower 3D dark honeycomb intake with clean matte-black L-shaped corner trim vanes
       (NO bulky chrome fog boxes, NO sport splitter).
  4. 17" Bright Machined-Silver 5-Twin-Spoke Concave Alloy Wheels (`style='hatch_twin5'`,
     `R=0.315 m`, `rim_r=0.236 m`, 3D CNC facets on `Wheel_*_Lugs` + crisp twin-5 spokes on LOD1),
     brushed cast-iron cross-drilled rotors, and clean silver calipers.
  5. Upright Sculpted Hatchback Rear Fascia:
     - Wrap-around dark smoked-ruby 3D crystal LED taillights (`Lamp_Tail_L/R` + `Lamp_TailGate_L/R`,
       with underlying `Body` pocket cleanly recessed so ZERO paint slashes through lenses!),
       subtle 3D silver diamond tailgate crest, spacious body-color recessed license plate pocket
       (`Plate_Rear_Housing` nesting `PlateRear` at exact 3.55 mm proud), slim ruby lower reflectors,
       clean matte-black rear lower valence, and ONE single tucked polished round slash-cut chrome
       exhaust tip on the left (`Exhaust_L_Tip`, Ø 72 mm, preserved on LOD0/1/2!).

100% hand-crafted deterministic Blender Python ONLY. Zero textures/images, zero AI 3D generators,
zero transmission, zero morph targets.

Usage:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
      --python scripts/assets/enhance-vehicles/enhance_compact_hatch.py -- \
      --src <orig_compactHatch-lod0.glb> --out-dir <artifact_dir>/staging/compactHatch_c1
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
        'src': 'public/assets/vehicles/fleet-v3/compactHatch-lod0.glb',
        'out_dir': '/tmp/staging_compactHatch',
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
# 1. Taut European Hatchback Greenhouse: Gloss B-Pillar, Tight Satin DLO & Frit
# ---------------------------------------------------------------------------

def build_hatch_greenhouse_and_dlo(body_bvh, mats):
    """Build razor-sharp piano-gloss B-pillar & C-division appliques (`DLO_PillarGloss`,
    LOD1-immune, ZERO black bleed onto painted door panels!), tight satin-black OEM DLO window
    trim (`DLO_HatchTrim`, <=180t LOD1-immune), and dark windshield frit.
    """
    CP.remove_by_prefix(('DLO_', 'Windscreen_Frit'))

    # Keep Panel_FL/FR/RL/RR 100% pure VehiclePaint on exterior skin so LOD0/LOD1/LOD2 doors
    # NEVER suffer jagged black material bleed below the beltline or above the roof header!
    # Instead, build razor-crisp flush-curved `DLO_PillarGloss` appliques strictly between the
    # exact window sill (z_bot) and upper glass header (z_top)!
    bm_pg = bmesh.new()
    door_objs = [bpy.data.objects.get(n) for n in ('Body', 'Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR')]
    door_bvh = build_body_bvh([o for o in door_objs if o is not None])

    def _window_z_bounds(obj_name, y_lo, y_hi):
        ob = bpy.data.objects.get(obj_name)
        if ob is None or ob.type != 'MESH':
            return 1.015, 1.320
        mw = ob.matrix_world
        zs = [(mw @ v.co).z for v in ob.data.vertices if y_lo <= (mw @ v.co).y <= y_hi]
        if not zs:
            zs = [(mw @ v.co).z for v in ob.data.vertices]
        return min(zs), max(zs)

    # Exact window height bounds at B-pillar (`y ~ 0.36..0.49`) and C-divider (`y ~ 1.12..1.18`)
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
        # B-pillar gloss-black applique locked strictly between Window_FL (y=0.400) & Window_RL (y=0.490)
        _add_pillar_applique(sx, 0.394, 0.494, 0.394, 0.494, zb_fl + 0.004, zt_fl - 0.002, zb_rl_f + 0.004, zt_rl_f - 0.002, ny=4, nz=5, proud=0.0024)
        # Rear door C-divider gloss-black mullion matching exact forward-tilted slope between Window_RL & Glass_QuarterDoor_RL!
        _add_pillar_applique(sx, 1.168, 1.214, 1.073, 1.102, zb_rl_r + 0.002, zt_rl_r - 0.002, zb_qt + 0.002, zt_qt - 0.002, ny=3, nz=5, proud=0.0024)
    bmesh.ops.recalc_face_normals(bm_pg, faces=bm_pg.faces)
    print(f'DLO_PILLAR_GLOSS: built razor-sharp LOD1-immune gloss B/C pillars ({len(bm_pg.faces)*2} tris)')
    CP.create_mesh_obj('DLO_PillarGloss', bm_pg, [mats['trim_gloss']], smooth_angle_deg=35.0)

    # 2) Extract exact welded boundary loop from side windows (`Window_FL`, `Window_RL`, `Glass_QuarterDoor_RL`)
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

    # Build crisp tight OEM satin-black rubber DLO perimeter ribbon hugging every side window (`DLO_HatchTrim`, <=200t -> LOD1-immune!)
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
            out_vs.append(bm_dlo.verts.new(p_b + d_out * 0.0072))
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
    print(f'DLO_HATCH: built LOD1-immune satin-black rubber window trim ({len(bm_dlo.faces)*2} tris total)')
    CP.create_mesh_obj('DLO_HatchTrim', bm_dlo, [mats['trim_black']], smooth_angle_deg=35.0)

    # 3) Windshield dark ceramic frit top-center ADAS camera/rain-sensor patch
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
# 2. European Hatchback Front Fascia: Dark 3D Honeycomb Upper Grille + Single
#    Chrome Bar + Nose Crest + Wide Lower Honeycomb Intake & Matte Corner Vanes
# ---------------------------------------------------------------------------

def build_hatch_front_fascia(body_bvh, mats):
    """Build the crisp European hatchback front face matched to `ref_compacthatch_front34.jpg`:
      - Compact dark 3D honeycomb upper grille (`Grille_Front_Assembly`) bisected by ONE razor-crisp
        horizontal bright-chrome bar linking straight into both slim dark-chamber bi-LED headlamps!
      - Subtle sculpted 3D brushed-silver vertical diamond crest mounted cleanly on the painted nose
        lip right above the upper grille (`Badge_0` tucked safely behind opaque grille backing).
      - Wide lower 3D dark honeycomb intake (`Intake_Lower_Assembly`) replacing clunky baseline
        chrome fog boxes, flanked by clean sculpted matte-black L-shaped corner air-curtain vanes!
      - Reseated `PlateFront` cleanly centered on the painted bumper bridge (exact 3.55 mm proud).
    """
    CP.remove_by_prefix((
        'Grille_Front_Grille', 'Grille_Front_Assembly', 'Intake_Lower_Assembly',
        'FogFrame_', 'FogPocket_', 'IntakeChromeLip_', 'BumperEdgeFront_',
        'Badge_0_Chrome', 'PlateFront_Frame', 'Nose_Emblem',
    ))

    for hname in ('Grille_Front_Housing', 'Intake_Upper_Housing'):
        ob = bpy.data.objects.get(hname)
        if ob is not None:
            ob.data.materials.clear()
            ob.data.materials.append(mats['void'])
            # Extend Grille_Front_Housing cleanly up to z=0.715 so ZERO red Body paint bleeds behind top honeycomb row!
            if hname == 'Grille_Front_Housing':
                mw_g = ob.matrix_world; inv_g = mw_g.inverted()
                for v in ob.data.vertices:
                    w = mw_g @ v.co
                    if w.z > 0.680:
                        w.z = max(w.z, 0.715)
                        w.y = min(w.y, -1.990)
                        v.co = inv_g @ w
                ob.data.update()

    def nose_surf_y(x, z):
        # Smooth plan-view curved European hatchback nose plane (`Y ≈ -2.025 + 0.22*x^2`)
        return -2.026 + 0.225 * (x * x) + 0.125 * max(0.0, z - 0.56)

    def upper_hw(z):
        # Compact trapezoid matching `Grille_Front_Housing` (`X[-0.438,+0.438], Z[0.596,0.704]`)
        t = max(0.0, min(1.0, (z - 0.596) / 0.108))
        return 0.405 + 0.040 * t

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

    # ---- A. Compact Dark 3D Honeycomb Upper Grille + Single Horizontal Bright-Chrome Bar (`Grille_Front_Assembly`) ----
    bm_g = bmesh.new()
    # Mats: 0=VehicleVoid (deep optical backing), 1=VehicleTrimGloss (dark honeycomb & surround collar),
    #       2=VehicleChrome (signature single horizontal bright-chrome bar & faceted 3D silver diamond crest!), 3=VehicleAlloy
    z_bot_g, z_top_g = 0.593, 0.710

    # 1) Full-height pitch-black VehicleVoid backing (+15 mm aft, STRICTLY IN FRONT of Body's red upper header!)
    back_rows = []
    for rz in range(7):
        zz = z_bot_g - 0.003 + (z_top_g - z_bot_g + 0.008) * (rz / 6.0)
        hw = upper_hw(zz) + 0.012
        row = [bm_g.verts.new(((-hw + 2.0 * hw * (k / 10.0)), nose_surf_y(-hw + 2.0 * hw * (k / 10.0), zz) + 0.015, zz)) for k in range(11)]
        back_rows.append(row)
    for ra, rb in zip(back_rows, back_rows[1:]):
        for k in range(len(ra) - 1):
            f = bm_g.faces.new((ra[k], ra[k + 1], rb[k + 1], rb[k]))
            f.material_index = 0
            f.smooth = True

    # 2) Crisp 3D interwoven dark gloss-black honeycomb diamond lattice across upper grille!
    slope = 0.62
    for sgn in (-1.0, 1.0):
        for idx in range(-14, 15):
            c_x = idx * 0.056
            pts = []
            for k in range(6):
                zz = z_bot_g + 0.005 + (z_top_g - z_bot_g - 0.010) * (k / 5.0)
                xx = c_x + sgn * (zz - 0.650) / slope
                hw = upper_hw(zz) - 0.006
                if abs(xx) <= hw:
                    pts.append((xx, zz))
            if len(pts) >= 2:
                add_honeycomb_rib(bm_g, pts, nose_surf_y, depth=0.012, half_t=0.0024, y_off=0.003, mat_idx=1)

    # 3) Clean gloss-black upper grille surround & recessed sealing collar bridging cleanly to headlamps & hood lip!
    corners_u = [
        (-0.450, z_top_g), (0.450, z_top_g),
        (0.412,  z_bot_g), (-0.412, z_bot_g),
    ]
    u_2d = rounded_poly_2d(corners_u, fillet=0.020, arc_steps=4, edge_steps=5)
    u_3d = [Vector((xx, nose_surf_y(xx, zz) - 0.002, zz)) for xx, zz in u_2d]
    collar_f = [Vector((xx * 1.022, nose_surf_y(xx, zz) + 0.001, zz)) for xx, zz in u_2d[:-1]]
    collar_b = [Vector((xx * 0.995, nose_surf_y(xx, zz) + 0.032, zz)) for xx, zz in u_2d[:-1]]
    cf_v = [bm_g.verts.new(p) for p in collar_f]
    cb_v = [bm_g.verts.new(p) for p in collar_b]
    for k in range(len(cf_v)):
        k2 = (k + 1) % len(cf_v)
        f = bm_g.faces.new((cf_v[k], cf_v[k2], cb_v[k2], cb_v[k]))
        f.material_index = 1
        f.smooth = True
    CP.add_tube_along_curve(bm_g, u_3d, 0.0080, segs=8, mat_idx=1, cap_ends=False, aspect=(0.80, 1.35))

    # 4) Signature SINGLE Crisp Horizontal Bright-Chrome Accent Bar linking both headlamps (`ref_compacthatch_front34.jpg`!)
    bar_rings = []
    z_cbar = 0.648
    for i in range(19):
        t = -1.0 + 2.0 * (i / 18.0)
        xx = t * 0.458
        yf = nose_surf_y(xx, z_cbar) - 0.0035
        hh = 0.0056 * (1.0 - 0.15 * (abs(t) ** 3))
        bar_rings.append([
            Vector((xx, yf,         z_cbar + hh)),
            Vector((xx, yf + 0.016, z_cbar + hh * 0.72)),
            Vector((xx, yf + 0.016, z_cbar - hh * 0.72)),
            Vector((xx, yf,         z_cbar - hh)),
        ])
    CP.add_loft(bm_g, bar_rings, mat_idx=2, cap_start=True, cap_end=True, smooth=True)

    # 5) Clean, Symmetric, Solid Faceted 3D Silver Diamond Crest on the Painted Nose Lip (`ref_compacthatch_front34.jpg`!)
    #    ZERO crooked hollow tubes! Crisp 4-faceted beveled solid chrome diamond flush on hood nose (5 mm proud)!
    ez = 0.742
    h_em, n_em, _, _ = body_bvh.ray_cast(Vector((0.0, -3.0, ez)), Vector((0, 1, 0)), 2.5)
    if h_em is not None and n_em is not None:
        if n_em.y > 0:
            n_em = -n_em
        n_em = Vector((0.0, n_em.y, max(0.28, n_em.z))).normalized()
        c_em = h_em + n_em * 0.0010
    else:
        n_em = Vector((0.0, -0.78, 0.62)).normalized()
        c_em = Vector((0.0, -1.968, ez))
    u_x = Vector((1.0, 0.0, 0.0))
    u_z = u_x.cross(n_em).normalized()
    if u_z.z < 0:
        u_z = -u_z
    rx_f, rz_f = 0.024, 0.035
    d4 = [(0.0, rz_f), (rx_f, 0.0), (0.0, -rz_f), (-rx_f, 0.0)]
    # Thin flush dark gloss shadow fillet buried -3.5 mm into hood nose (ZERO floating gap!)
    base_b = [c_em + u_x * (px * 1.06) + u_z * (pz * 1.06) - n_em * 0.0035 for px, pz in d4]
    base_f = [c_em + u_x * (px * 1.02) + u_z * (pz * 1.02) + n_em * 0.0015 for px, pz in d4]
    CP.add_loft(bm_g, [base_b, base_f], mat_idx=1, cap_start=False, cap_end=False, smooth=False)
    # Solid chamfered chrome diamond bevel + crisp 4-faceted pyramidal crown (total proud = 5.2 mm!)
    bev_0 = [bm_g.verts.new(c_em + u_x * (px * 1.00) + u_z * (pz * 1.00) + n_em * 0.0015) for px, pz in d4]
    bev_1 = [bm_g.verts.new(c_em + u_x * (px * 0.80) + u_z * (pz * 0.80) + n_em * 0.0040) for px, pz in d4]
    v_apex = bm_g.verts.new(c_em + n_em * 0.0054)
    for k in range(4):
        k2 = (k + 1) % 4
        f1 = bm_g.faces.new((bev_0[k], bev_0[k2], bev_1[k2], bev_1[k]))
        f1.material_index = 2; f1.smooth = False
        f2 = bm_g.faces.new((bev_1[k], bev_1[k2], v_apex))
        f2.material_index = 3; f2.smooth = False

    bmesh.ops.remove_doubles(bm_g, verts=bm_g.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_g, faces=bm_g.faces)
    CP.create_mesh_obj(
        'Grille_Front_Assembly', bm_g,
        [mats['void'], mats['trim_gloss'], mats['chrome'], mats['alloy']],
        smooth_angle_deg=35.0
    )

    # Tuck thin-Z Badge_0 cleanly behind opaque upper grille backing (zero z-fighting!)
    b0 = bpy.data.objects.get('Badge_0')
    if b0 is not None:
        mw_b0 = b0.matrix_world.copy()
        mw_b0.translation.y += 0.048
        mw_b0.translation.z -= 0.025
        b0.matrix_world = mw_b0
        for p in b0.data.polygons:
            p.use_smooth = False

    # ---- B. UNIFIED Wide Lower 3D Dark Honeycomb Intake + Flush Matte-Black Outer C-Vanes (`Intake_Lower_Assembly`) ----
    # Matches `ref_compacthatch_front34.jpg`: ONE clean continuous wide dark lower honeycomb opening
    # terminating smoothly in flush matte-black outer C-vanes (ZERO floating red vertical divider bar,
    # ZERO sawtooth corner notch on LOD0/1/2, ZERO background corner sliver!)
    bm_low = bmesh.new()
    # Mats: 0=VehicleVoid (deep full-width backing), 1=VehicleTrimBlack (matte-black surround & C-vanes), 2=VehicleTrimSatin (honeycomb)
    z_lo_l, z_hi_l = 0.272, 0.422

    def lower_body_y(x, z):
        # Sample smooth outer painted bumper bridge (z=0.455) & lower chin lip (z=0.254) so recessed divider never skews Y!
        h_u, _, _, _ = body_bvh.ray_cast(Vector((x, -3.2, 0.455)), Vector((0, 1, 0)), 2.5)
        h_d, _, _, _ = body_bvh.ray_cast(Vector((x, -3.2, 0.252)), Vector((0, 1, 0)), 2.5)
        if h_u is not None and h_d is not None:
            t_z = max(0.0, min(1.0, (z - 0.252) / (0.455 - 0.252)))
            return h_d.y + (h_u.y - h_d.y) * t_z
        return -2.012 + 0.300 * (x * x) + 0.145 * (max(0.0, abs(x) - 0.50) ** 1.7)

    # 1) Deep pitch-black VehicleVoid backing a little wider than the opening (|x| 0.735).
    #    (2026-11-30, gate review) The opening ends at |x| 0.70, on the bumper's forward face: carried
    #    round the corner cheek to |x| 0.79 its edge tore into ragged paint and folded ribs.
    l_back = []
    for rz in range(7):
        zz = z_lo_l - 0.008 + (z_hi_l - z_lo_l + 0.016) * (rz / 6.0)
        hw = 0.735
        row = [bm_low.verts.new(((-hw + 2.0 * hw * (k / 18.0)), lower_body_y(-hw + 2.0 * hw * (k / 18.0), zz) + 0.025, zz)) for k in range(19)]
        l_back.append(row)
    for ra, rb in zip(l_back, l_back[1:]):
        for k in range(len(ra) - 1):
            f = bm_low.faces.new((ra[k], ra[k + 1], rb[k + 1], rb[k]))
            f.material_index = 0
            f.smooth = True

    # 2) ONE Continuous Full-Width 3D Interwoven Dark-Satin Honeycomb Mesh (`|x| <= 0.778`, +8 mm recessed behind lip!)
    slope_l = 0.60
    for sgn in (-1.0, 1.0):
        for idx in range(-23, 24):
            c_x = idx * 0.060
            pts = []
            for k in range(6):
                zz = z_lo_l + 0.006 + (z_hi_l - z_lo_l - 0.012) * (k / 5.0)
                xx = c_x + sgn * (zz - 0.347) / slope_l
                if abs(xx) <= 0.690:
                    pts.append((xx, zz))
            if len(pts) >= 2:
                add_honeycomb_rib(bm_low, pts, lower_body_y, depth=0.016, half_t=0.0025, y_off=0.008, mat_idx=2)

    # 3) Single Unified Smooth Matte-Black Lower Intake Perimeter Surround & Sealing Collar (`|x| <= 0.798`)
    #    Top rail tracks Body's true cutout arch (`z=0.402` under PlateFront rising to `0.415` at corners)
    #    and sits cleanly recessed `+8 mm` inside the mouth -> ZERO black whiskers crossing PlateFront!
    u_low_2d = rounded_poly_2d([
        (-0.704, 0.414), (-0.360, 0.402), (0.360, 0.402), (0.704, 0.414),
        (0.696,  z_lo_l), (-0.696, z_lo_l),
    ], fillet=0.022, arc_steps=4, edge_steps=5)
    ul_f = [bm_low.verts.new((xx, lower_body_y(xx, zz) + 0.008, zz)) for xx, zz in u_low_2d[:-1]]
    ul_b = [bm_low.verts.new((xx, lower_body_y(xx, zz) + 0.034, zz)) for xx, zz in u_low_2d[:-1]]
    for k in range(len(ul_f)):
        k2 = (k + 1) % len(ul_f)
        f = bm_low.faces.new((ul_f[k], ul_f[k2], ul_b[k2], ul_b[k]))
        f.material_index = 1
        f.smooth = True
    ul_rim = [Vector((xx, lower_body_y(xx, zz) + 0.008, zz)) for xx, zz in u_low_2d]
    CP.add_tube_along_curve(bm_low, ul_rim, 0.0055, segs=6, mat_idx=1, cap_ends=False, aspect=(0.80, 1.25))

    # 4) Sleek Flush Matte-Black Outer Corner C-Vanes (`ref_compacthatch_front34.jpg`!)
    #    Horizontal aerodynamic winglet cleanly sweeping outward from |x|=0.50 into the smooth matte outer C-corner!
    for sx in (-1.0, 1.0):
        h_rings = []
        for k in range(8):
            u = k / 7.0
            ax = 0.500 + (0.690 - 0.500) * u
            zz = 0.354 + 0.014 * (u ** 1.4)
            yf = lower_body_y(sx * ax, zz) + 0.003
            hh = 0.0072 * (0.65 + 0.35 * u)
            h_rings.append([
                Vector((sx * ax, yf,         zz + hh)),
                Vector((sx * ax, yf + 0.024, zz + hh * 0.7)),
                Vector((sx * ax, yf + 0.024, zz - hh * 0.7)),
                Vector((sx * ax, yf,         zz - hh)),
            ])
        CP.add_loft(bm_low, h_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=True)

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
        [mats['void'], mats['trim_black'], mats['trim_satin']],
        smooth_angle_deg=36.0
    )
    # Matte-black bezel band round the opening (`Intake_Lower_Bezel`, common_parts): it covers the
    # recess ramp's ragged paint teeth and closes on the paint with a clean edge.
    CP.build_intake_bezel('Intake_Lower_Bezel', u_low_2d, body_bvh, lower_body_y, mats['trim_black'], z_probe=(0.252, 0.430))

    # ---- C. Reseat PlateFront cleanly on the solid painted bumper bridge (exact 3.55 mm proud!) ----
    pf = bpy.data.objects.get('PlateFront')
    if pf is not None:
        bpy.context.view_layer.update()
        pbb = [pf.matrix_world @ Vector(c) for c in pf.bound_box]
        cur_cz = 0.5 * (min(p.z for p in pbb) + max(p.z for p in pbb))
        target_cz = 0.456  # centers cleanly on solid painted nose bridge between lower intake (0.428) & upper grille (0.594)!
        dz_p = target_cz - cur_cz
        h_p, _, _, _ = body_bvh.ray_cast(Vector((0.0, -3.5, target_cz)), Vector((0, 1, 0)), 2.5)
        target_y = (h_p.y - 0.00355) if h_p is not None else -2.022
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
# 3. Upright Sculpted Hatchback Rear Fascia: Matte Valence, Single Left Round
#    Chrome Exhaust, Slim Ruby Reflectors, Tailgate Crest & Body Plate Pocket
# ---------------------------------------------------------------------------

def build_hatch_rear_fascia(body_bvh, trunk_pivot, mats):
    """Build the clean European hatchback rear fascia matching `ref_compacthatch_rear34.jpg`:
      - Clean sculpted matte-black rear lower valence (`RearDiffuser_Assembly`) with subtle
        horizontal step and clean left exhaust arch (NO track fins, NO chrome valence trim!).
      - ONE single tucked polished round slash-cut double-walled chrome exhaust tip on the LEFT
        (`Exhaust_L_Tip`, `x=+0.455, z=0.258`, Ø 72 mm + deep soot bore — preserved on LOD0/1/2!).
      - Slim crisp dark-bezeled ruby lower bumper reflectors (`RearReflector_L/R`, `z=0.435`).
      - Subtle sculpted 3D brushed-silver vertical diamond tailgate crest (`Trunk_EmblemAndTrim`
        parented to `Trunk`, `Badge_1` tucked safely inside `TrunkSkin`).
      - Spacious body-color recessed license plate pocket (`Plate_Rear_Housing` in `VehiclePaint`,
        `Z[0.488, 0.692]`) nesting `PlateRear` at exact 3.55 mm proud + slim frame & lamps!
    """
    CP.remove_by_prefix((
        'DiffuserStep', 'RearDiffuser_Assembly', 'Exhaust_L_Tip', 'Exhaust_R_Tip',
        'Badge_1_Chrome', 'GateCrease_', 'BumperCrease_', 'Trunk_EmblemAndTrim',
        'PlateRear_Frame', 'PlateRear_Lamps', 'RearReflector_',
    ))

    def rear_y(x, z):
        h, _, _, _ = body_bvh.ray_cast(Vector((x, 3.5, z)), Vector((0, -1, 0)), 2.5)
        if h is not None:
            return h.y
        return 1.985 - 0.22 * (x * x)

    # ---- A. Clean Sculpted Matte-Black Rear Lower Valence (`RearDiffuser_Assembly`) ----
    # True semicircular exhaust cutout arch (`>= 15 mm` clearance around FULL 360° Ø 73 mm chrome pipe!)
    bm_d = bmesh.new()
    # Mats: 0=VehicleTrimBlack (OEM matte-black lower hatchback valence!), 1=VehicleVoid (deep exhaust recess)
    cx_e, cz_e = 0.456, 0.256
    r_out, r_lip, r_in = 0.0365, 0.0338, 0.0294
    r_arch = r_out + 0.0185  # 0.055 m semicircular arch radius -> clean >= 16 mm halo around upper pipe!
    n_x = 48
    val_rings = []
    for i in range(n_x + 1):
        t = -1.0 + 2.0 * (i / n_x)
        xx = t * 0.710
        ax = abs(xx)
        outer_t = max(0.0, (ax - 0.56) / 0.150)
        outer_lift = 0.078 * (outer_t ** 1.35)
        z_top_in = 0.354
        z_top_face = 0.346
        z_bot_solid = min(0.334, 0.224 + outer_lift)
        # True circular dome arch carved cleanly above Exhaust_L_Tip (ZERO bulge covering upper pipe!)
        dx_e = abs(xx - cx_e)
        if dx_e < r_arch + 0.018:
            if dx_e <= r_arch:
                z_arch = cz_e + math.sqrt(max(0.0, r_arch * r_arch - dx_e * dx_e))
            else:
                u_f = (dx_e - r_arch) / 0.018
                w_f = 1.0 - (u_f * u_f * (3.0 - 2.0 * u_f))
                z_arch = z_bot_solid + (cz_e - z_bot_solid) * w_f
            z_bot = min(0.326, max(z_bot_solid, z_arch))
            in_arch = max(0.0, 1.0 - dx_e / (r_arch + 0.018))
        else:
            z_bot = z_bot_solid
            in_arch = 0.0
        ring = [Vector((xx, rear_y(xx, z_top_in) - 0.014, z_top_in))]
        for kz in range(6):
            uz = kz / 5.0
            zz = z_top_face + (z_bot - z_top_face) * uz
            proud = 0.010 + 0.002 * math.sin(math.pi * uz) - 0.005 * outer_t
            if in_arch > 0.05 and uz > 0.65:
                proud *= (1.0 - 0.35 * in_arch)
            ring.append(Vector((xx, rear_y(xx, zz) + proud, zz)))
        ring.append(Vector((xx, rear_y(xx, z_bot) - 0.070, z_bot)))
        val_rings.append(ring)
    CP.add_loft(bm_d, val_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)

    # Subtle OEM recessed horizontal upper contour ridge strictly ABOVE the exhaust arch (`z = 0.332`)
    lip_pts = [
        Vector(((-0.62 + 1.24 * (k / 20.0)), rear_y(-0.62 + 1.24 * (k / 20.0), 0.332) + 0.013, 0.332))
        for k in range(21)
    ]
    CP.add_tube_along_curve(bm_d, lip_pts, 0.0038, segs=6, mat_idx=0, cap_ends=True, aspect=(0.75, 1.35))

    # Anchor Exhaust_L_Tip to the carved valence arch rim (`rear_y(cx_e, 0.305)` — NOT tucked 11 cm forward under floorpan!)
    # so the FULL 360° polished double-walled chrome ring + dark soot bore sits visibly framed in the arch!
    y_arch_rim = rear_y(cx_e, 0.305)
    y_face = y_arch_rim + 0.008
    # Deep recessed pitch-black VehicleVoid baffle strictly DEEP BEHIND the chrome barrel (`y_face - 0.115`)
    t_rings = []
    for k in range(5):
        xx = cx_e - 0.056 + 0.112 * (k / 4.0)
        yb = y_face - 0.115
        t_rings.append([
            Vector((xx, yb + 0.010, 0.320)),
            Vector((xx, yb,         0.320)),
            Vector((xx, yb,         0.246)),
            Vector((xx, yb - 0.020, 0.246)),
            Vector((xx, yb - 0.020, 0.324)),
        ])
    CP.add_loft(bm_d, t_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=False)

    bmesh.ops.remove_doubles(bm_d, verts=bm_d.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_d, faces=bm_d.faces)
    CP.create_mesh_obj('RearDiffuser_Assembly', bm_d, [mats['trim_black'], mats['void']], smooth_angle_deg=35.0)

    # ---- B. Single Tucked Polished Round Slash-Cut Chrome Exhaust Tip on LEFT (`Exhaust_L_Tip`, Ø 73 mm — FULL 360° VISIBLE!) ----
    bm_e = bmesh.new()
    # Mats: 0=VehicleChrome (rolled slash-cut tip), 1=VehicleVoid (deep soot bore), 2=VehicleMetalDark (barrel)
    n_seg = 24
    stations = [
        (r_out - 0.002, y_face - 0.095, 0.0, 2),
        (r_out,         y_face - 0.005, 0.85, 0),
        (r_out - 0.001, y_face + 0.002, 1.00, 0),
        (r_lip,         y_face + 0.004, 1.00, 0),
        (r_in,          y_face - 0.001, 0.90, 0),
        (r_in - 0.001,  y_face - 0.068, 0.0, 1),
    ]
    ring_verts = []
    for rr, yy_b, slash_w, _ in stations:
        ring = []
        for k in range(n_seg):
            ang = 2.0 * math.pi * k / n_seg
            xx = cx_e + rr * math.cos(ang)
            zz = cz_e + rr * math.sin(ang)
            yy = yy_b + slash_w * (0.0075 * math.sin(ang) - 0.0045 * math.cos(ang))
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
    vc = bm_e.verts.new((cx_e, y_face - 0.069, cz_e))
    last_r = ring_verts[-1]
    for k in range(n_seg):
        k2 = (k + 1) % n_seg
        f = bm_e.faces.new((last_r[k2], last_r[k], vc))
        f.material_index = 1
        f.smooth = False
    bmesh.ops.remove_doubles(bm_e, verts=bm_e.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_e, faces=bm_e.faces)
    CP.create_mesh_obj(
        'Exhaust_L_Tip', bm_e,
        [mats['chrome'], mats['void'], mats['metal_dark']],
        smooth_angle_deg=42.0
    )

    # ---- C. Crisp Ruby Lower Rear Bumper Reflectors (`RearReflector_L/R`, bright ruby lens core + dark bezel!) ----
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_r = bmesh.new()
        rcz = 0.435
        rh = 0.0080
        core_rings = []
        lens_rings = []
        b_rings = []
        for k in range(9):
            u = k / 8.0
            ax = 0.545 + (0.715 - 0.545) * u
            xx = sx * ax
            yy = rear_y(xx, rcz)
            taper = 1.0 - 0.22 * (abs(2.0 * u - 1.0) ** 2)
            # Crisp ruby internal reflector core (`VehicleTaillamp`) behind clear ruby outer glass (`VehicleTaillampLens`)!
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
        # Non-emissive chrome-prism backing (`VehicleLampReflector`) behind ruby acrylic (`VehicleTaillampLens`)
        # -> accurate daylight/night retroreflector glint + 100% symmetric LOD2 cleanup!
        CP.create_mesh_obj(f'RearReflector_{side}', bm_r, [mats['reflector'], mats['tail_lens'], mats['trim_black']], smooth_angle_deg=38.0)

    # ---- D. Clean, Symmetric, Solid Faceted 3D Silver Diamond Tailgate Crest (`Trunk_EmblemAndTrim`) ----
    #    Matches `#49` (`ref_compacthatch_rear34.jpg`) & front nose crest: solid 4-faceted beveled chrome diamond,
    #    flush on tailgate (total thickness <= 5.5 mm, ZERO skewed hollow tubes!)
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
    rx_r, rz_r = 0.028, 0.042
    d4_r = [(0.0, rz_r), (rx_r, 0.0), (0.0, -rz_r), (-rx_r, 0.0)]
    bm_tr = bmesh.new()
    bk_rb = [c_te + ux_t * (px * 1.06) + uz_t * (pz * 1.06) - n_e * 0.0032 for px, pz in d4_r]
    bk_rf = [c_te + ux_t * (px * 1.02) + uz_t * (pz * 1.02) + n_e * 0.0014 for px, pz in d4_r]
    CP.add_loft(bm_tr, [bk_rb, bk_rf], mat_idx=0, cap_start=False, cap_end=False, smooth=False)
    rb_0 = [bm_tr.verts.new(c_te + ux_t * (px * 1.00) + uz_t * (pz * 1.00) + n_e * 0.0014) for px, pz in d4_r]
    rb_1 = [bm_tr.verts.new(c_te + ux_t * (px * 0.80) + uz_t * (pz * 0.80) + n_e * 0.0042) for px, pz in d4_r]
    v_apex_r = bm_tr.verts.new(c_te + n_e * 0.0056)
    for k in range(4):
        k2 = (k + 1) % 4
        f1 = bm_tr.faces.new((rb_0[k], rb_0[k2], rb_1[k2], rb_1[k]))
        f1.material_index = 1; f1.smooth = False
        f2 = bm_tr.faces.new((rb_1[k], rb_1[k2], v_apex_r))
        f2.material_index = 2; f2.smooth = False
    bmesh.ops.remove_doubles(bm_tr, verts=bm_tr.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_tr, faces=bm_tr.faces)
    CP.create_mesh_obj(
        'Trunk_EmblemAndTrim', bm_tr,
        [mats['trim_gloss'], mats['chrome'], mats['alloy']],
        parent=trunk_pivot, local_space=False, smooth_angle_deg=35.0
    )

    # Tuck thin-Z Badge_1 deep forward inside TrunkSkin (ZERO black cap peeking behind rear diamond crest!)
    b1 = bpy.data.objects.get('Badge_1')
    if b1 is not None:
        mw_b1 = b1.matrix_world.copy()
        mw_b1.translation.y -= 0.095
        b1.matrix_world = mw_b1
        for p in b1.data.polygons:
            p.use_smooth = False

    # ---- E. Spacious Body-Color Recessed Rear License Plate Pocket (`Z[0.490, 0.690]`) + PlateRear (3.55 mm!) ----
    prh = bpy.data.objects.get('Plate_Rear_Housing')
    if prh is not None:
        me_h = prh.data
        mw_h = prh.matrix_world
        inv_h = mw_h.inverted()
        z_mid_h = 0.590
        for v in me_h.vertices:
            w = mw_h @ v.co
            dz_h = w.z - z_mid_h
            w.z = z_mid_h + dz_h * 1.68
            t_up = max(0.0, min(1.0, (w.z - 0.490) / 0.200))
            w.x *= (1.03 + 0.10 * t_up)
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
        dz_pr = 0.588 - cz_r
        backing_bvh = build_body_bvh([ob for ob in (prh, bpy.data.objects.get('Body')) if ob is not None])
        h_r, _, _, _ = backing_bvh.ray_cast(Vector((0.0, 3.5, 0.588)), Vector((0, -1, 0)), 2.5)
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
# 4. Full Class-A Hatchback Body Sculpting, Taillamp Pocket Recess & Fairing
# ---------------------------------------------------------------------------

def resculpt_and_fair_hatch_body(mats):
    body = bpy.data.objects.get('Body')
    doors = [bpy.data.objects.get(n) for n in ('Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR')]
    lids = [bpy.data.objects.get(n) for n in ('HoodSkin', 'TrunkSkin')]
    gf = bpy.data.objects.get('GapFlange')

    # Drop floating noisy baseline creases/sensors/trim strips BEFORE sculpting
    CP.remove_by_prefix((
        'BumperEdgeFront_', 'BumperCrease_', 'GateCrease_', 'ParkSensor',
        'FogFrame_', 'FogPocket_', 'IntakeChromeLip_', 'Badge_0_Chrome', 'Badge_1_Chrome',
        'WiperBlade_', 'DiffuserStep',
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

    n_sculpt = CP.sculpt_hatch_class_a_body_field(sculpt_targets, arch_flare_gain=1.0, rear_tuck=0.022)
    print(f'CLASS_A_HATCH_SCULPT: sculpted {n_sculpt:,} exterior vertices across {len(sculpt_targets)} meshes')

    # Enforce monotonic overhang-free outward flank normals (kills agents_draw.wgsl:1347 vertical AO banding!)
    flank_objs = [o for o in doors + [body, gf, bpy.data.objects.get('Lamp_Tail_L'), bpy.data.objects.get('Lamp_Tail_R')] if o is not None]
    n_lifted = CP.enforce_exterior_overhang_normal_floor(
        flank_objs, max_down_nz=-0.10, y0=-0.92, y1=1.82, z0=0.70, z1=0.98, x_min=0.76
    )
    print(f'OVERHANG_GUARD: lifted {n_lifted:,} hatchback flank undercut vertices onto monotonic Z-envelope')

    # Push inner backing wall poke-through verts safely inboard on Body & doors
    total_pokes = 0
    for ob in [body] + doors:
        if ob is not None:
            total_pokes += CP.fix_poke_throughs_in_place(
                ob, margin=0.008, inset=0.026,
                dark_mat=(mats['underbody'] if ob is body else None)
            )

    # Push HoodSkin & TrunkSkin inner backing safely inboard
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

    # Push hidden Body VehicleInterior front & rear cheek faces safely inboard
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
                elif c.y < -1.68 and c.z < 0.80:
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
            w.y += 0.048
            w.z -= 0.026
            me.vertices[vi].co = inv @ w
            total_pokes += 1
        me.update()
    print(f'CLEANUP: pushed {total_pokes:,} post-sculpt inner-wall poke-through verts safely inboard')

    # CRITICAL HATCHBACK FIX: ZERO-DISPLACEMENT Taillamp Aperture Cutout!
    # Baseline Body runs continuously just 1.27 mm behind Lamp_Tail_L/R, so displacing Body vertices
    # tears a cliff into the quarter panel, while leaving Body intact lets red paint reflect right
    # through the translucent ruby lens. Instead, DELETE ONLY Body polygons strictly occluded behind
    # Lamp_Tail_L/R & Lamp_TailSmoke_L/R (NEVER moving a SINGLE visible exterior Body vertex!) and
    # seal the recessed chamber cleanly with dark VehicleTrimBlack Lamp_Tail_L/R_Housing!
    if body is not None:
        tail_objs = [bpy.data.objects.get(n) for n in ('Lamp_Tail_L', 'Lamp_Tail_R', 'Lamp_TailSmoke_L', 'Lamp_TailSmoke_R')]
        tail_bvh = build_body_bvh([o for o in tail_objs if o is not None])
        bme = body.data; bmw = body.matrix_world; brot = bmw.to_3x3()
        bm_cut = bmesh.new()
        bm_cut.from_mesh(bme)
        bm_cut.faces.ensure_lookup_table()
        del_faces = []
        for f in bm_cut.faces:
            c = bmw @ f.calc_center_median()
            if abs(c.x) > 0.675 and c.y > 1.655 and 0.790 < c.z < 1.030:
                n = (brot @ f.normal).normalized()
                # Check if face centroid sits strictly underneath Lamp_Tail / Lamp_TailSmoke from outside
                h_out, _, _, d_out = tail_bvh.ray_cast(c - n * 0.004, n, 0.025)
                if h_out is not None and d_out < 0.018:
                    # Strictly require ALL 3 vertices covered by Lamp_Tail/Smoke -> ZERO triangular outer corner notch!
                    v_cov = 0
                    for fv in f.verts:
                        wv = bmw @ fv.co
                        hv, _, _, dv = tail_bvh.ray_cast(wv - n * 0.004, n, 0.025)
                        if hv is not None and dv < 0.018:
                            v_cov += 1
                    if v_cov == 3:
                        del_faces.append(f)
        if del_faces:
            bmesh.ops.delete(bm_cut, geom=del_faces, context='FACES')
            bm_cut.to_mesh(bme)
            bme.update()
        bm_cut.free()
        print(f'TAIL_APERTURE: cleanly excised {len(del_faces)} strictly-interior Body faces behind Lamp_Tail/Smoke (0 exterior notch!)')

    # Cleanly seat dark matte Lamp_Tail_L/R_Housing (recessed optical bucket + perimeter seal flange)
    # and weld + smoothly crown/fair Lamp_Tail_L/R wrap lenses so outer wrap rolls smoothly with
    # ZERO stark flat white mirror slab on LOD0, LOD1, OR LOD2!
    for snm in ('Lamp_Tail_L', 'Lamp_Tail_R', 'Lamp_TailGate_L', 'Lamp_TailGate_R', 'Lamp_TailSmoke_L', 'Lamp_TailSmoke_R', 'Lamp_TailGateSmoke_L', 'Lamp_TailGateSmoke_R'):
        sob = bpy.data.objects.get(snm)
        if sob is None or sob.type != 'MESH':
            continue
        sme = sob.data; smw = sob.matrix_world; sinv = smw.inverted()
        bm_s = bmesh.new()
        bm_s.from_mesh(sme)
        bmesh.ops.remove_doubles(bm_s, verts=bm_s.verts, dist=2e-4)
        bm_s.verts.ensure_lookup_table()
        bm_s.edges.ensure_lookup_table()
        if snm in ('Lamp_Tail_L', 'Lamp_Tail_R'):
            # Gently barrel-crown interior wraparound faces + 10-pass Laplacian fairing so light rolls
            # smoothly across the dark smoked-ruby crystal lens (ZERO planar white reflection slab!)
            int_vs = [v for v in bm_s.verts if not v.is_boundary]
            if int_vs:
                for fac in (0.50, 0.50, 0.45, 0.45, 0.40, 0.35, 0.30, 0.25, 0.20, 0.20):
                    bmesh.ops.smooth_vert(bm_s, verts=int_vs, factor=fac, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        for v in bm_s.verts:
            w = smw @ v.co
            sx_s = 1.0 if w.x >= 0 else -1.0
            if 'Smoke' in snm:
                w.y += 0.0028
                if abs(w.x) > 0.72:
                    w.x += sx_s * 0.0018
            elif snm in ('Lamp_Tail_L', 'Lamp_Tail_R'):
                # Gentle flush contour: crown interior slightly outward while tucking perimeter cleanly into quarter!
                t_int = 0.0 if v.is_boundary else 1.0
                # Soft convex vertical barrel dome across outer wrap (`z ~ 0.90`) eliminates flat vertical mirror facet!
                z_rel = (w.z - 0.905) / 0.115
                dome = max(0.0, 1.0 - z_rel * z_rel) * 0.0042 * t_int
                w.y += 0.0018 + dome * 0.65
                if abs(w.x) > 0.74:
                    w.x += sx_s * (0.0012 + dome * 0.90)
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

    # Ensure ALL taillight & smoke housings use pitch-dark matte VehicleTrimBlack (NEVER silver VehicleMetalCast!)
    # and add a tight perimeter seal rim around Lamp_Tail_L/R_Housing bridging cleanly onto Body!
    for side, sx_h in (('L', 1.0), ('R', -1.0)):
        h_ob = bpy.data.objects.get(f'Lamp_Tail_{side}_Housing')
        l_ob = bpy.data.objects.get(f'Lamp_Tail_{side}')
        if h_ob is not None and l_ob is not None:
            # Rebuild Lamp_Tail_{side}_Housing cleanly from Lamp_Tail_{side} extruded -20 mm inward
            # (guaranteed watertight dark optical chamber + crisp 3.5 mm black outer gasket border!)
            bm_lh = bmesh.new()
            bm_lh.from_mesh(l_ob.data)
            bmesh.ops.remove_doubles(bm_lh, verts=bm_lh.verts, dist=1e-4)
            hmw = h_ob.matrix_world; hinv = hmw.inverted()
            lmw = l_ob.matrix_world
            # Transform into h_ob local space
            for v in bm_lh.verts:
                v.co = hinv @ (lmw @ v.co)
            bm_lh.verts.ensure_lookup_table()
            bm_lh.edges.ensure_lookup_table()
            bm_lh.faces.ensure_lookup_table()
            b_edges = [e for e in bm_lh.edges if e.is_boundary]
            # Extrude boundary ring slightly outward (+2.2 mm along rim) and push interior faces -20 mm deep!
            orig_verts = list(bm_lh.verts)
            b_vset = set()
            for e in b_edges:
                b_vset.add(e.verts[0]); b_vset.add(e.verts[1])
            # Duplicate boundary loop to form a crisp outer sealing collar wall from lens perimeter down -22 mm into aperture
            v_map = {}
            for bv in b_vset:
                w = hmw @ bv.co
                # Outer gasket lip sits 1 mm behind lens surface right at perimeter
                w_lip = Vector((w.x - sx_h * 0.0015, w.y - 0.0015, w.z))
                v_map[bv] = bm_lh.verts.new(hinv @ w_lip)
            # Push all original housing shell verts -20 mm inward along (-sx*0.42, -0.90, 0) to form deep dark chamber
            for v in orig_verts:
                w = hmw @ v.co
                w.x -= sx_h * 0.014
                w.y -= 0.022
                v.co = hinv @ w
            for e in b_edges:
                v0, v1 = e.verts[0], e.verts[1]
                try:
                    f = bm_lh.faces.new((v_map[v0], v_map[v1], v1, v0))
                    f.material_index = 0
                    f.smooth = True
                except ValueError:
                    pass
            for f in bm_lh.faces:
                f.material_index = 0
                f.smooth = True
            bmesh.ops.recalc_face_normals(bm_lh, faces=bm_lh.faces)
            bm_lh.to_mesh(h_ob.data)
            bm_lh.free()
            h_ob.data.materials.clear()
            h_ob.data.materials.append(mats['trim_black'])
            h_ob.data.update()

    for hnm in ('Lamp_TailSmoke_L_Housing', 'Lamp_TailSmoke_R_Housing', 'Lamp_TailGateSmoke_L_Housing', 'Lamp_TailGateSmoke_R_Housing'):
        hob = bpy.data.objects.get(hnm)
        if hob is not None and hob.type == 'MESH':
            hob.data.materials.clear()
            hob.data.materials.append(mats['trim_black'])
            hob.data.update()

    # Smoothly expand Body's rear license-plate cutout (`Z[0.490, 0.690]`), clear left exhaust cutout,
    # and run 14-pass Class-A rear bumper Y-fairing for silky cheeks flanking Plate_Rear_Housing!
    if body is not None:
        bme = body.data; bmw = body.matrix_world; binv = bmw.inverted()
        z_mid_b = 0.590

        def _ss(e0, e1, val):
            t = max(0.0, min(1.0, (val - e0) / (e1 - e0)))
            return t * t * (3.0 - 2.0 * t)

        for v in bme.vertices:
            w = bmw @ v.co
            changed_v = False
            # UNIFIED LOWER FRONT INTAKE: smoothly recess baseline floating red vertical divider bar &
            # fog-pocket interior (`0.545 < |x| < 0.798, 0.278 < z < 0.418, y < -1.70`) +34 mm aft so
            # LOD0, LOD1 & LOD2 all show ONE continuous sleek lower mouth with ZERO red vertical fang!
            ax_v = abs(w.x)
            if 0.540 < ax_v < 0.722 and w.y < -1.70 and 0.272 < w.z < 0.422:
                wx_d = _ss(0.540, 0.575, ax_v) * _ss(0.722, 0.690, ax_v)
                wz_d = _ss(0.272, 0.295, w.z) * _ss(0.422, 0.402, w.z)
                w.y += 0.036 * wx_d * wz_d
                changed_v = True
            # Clear single left exhaust pocket cleanly behind matte valence
            if 0.37 < w.x < 0.55 and w.y > 1.80 and w.z < 0.325:
                wt_e = _ss(0.325, 0.285, w.z) * _ss(0.37, 0.40, w.x) * _ss(0.55, 0.52, w.x)
                w.y -= 0.036 * wt_e
                changed_v = True
            # Expand rear license-plate recess vertically (`Z[0.490, 0.690]`) with Y-curvature compensation
            if abs(w.x) < 0.46 and w.y > 1.88 and 0.450 < w.z < 0.720:
                z_old = w.z
                wx_p = _ss(0.46, 0.28, abs(w.x))
                wz_p = _ss(0.450, 0.540, z_old) * _ss(0.720, 0.640, z_old)
                z_new = z_mid_b + (z_old - z_mid_b) * (1.0 + 0.66 * wx_p * wz_p)
                if z_new > 0.62:
                    dy_old = 0.018 * (max(0.0, (z_old - 0.62) / 0.12) ** 1.5)
                    dy_new = 0.018 * (max(0.0, (z_new - 0.62) / 0.12) ** 1.5)
                    w.y -= max(0.0, dy_new - dy_old)
                w.z = z_new
                changed_v = True
            if changed_v:
                v.co = binv @ w
        bme.update()

        # Assign VehicleVoid to Body's recessed upper-grille header (kills red bleed behind top honeycomb!)
        # and recessed lower corner divider faces (keeps LOD2 wide dark lower mouth clean!)
        mnames_b = [m.name if m else '' for m in bme.materials]
        if 'VehicleVoid' not in mnames_b:
            bme.materials.append(mats['void'])
            void_idx_b = len(bme.materials) - 1
        else:
            void_idx_b = mnames_b.index('VehicleVoid')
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
            # 1) Upper grille inner header strictly BEHIND top honeycomb (`z > 0.655, y > -2.012`) -> ZERO red bleed
            #    and ZERO black sawtooth teeth on the visible lower painted grille lip (`z = 0.595`)!
            if ax_c < 0.440 and -2.012 < c.y < -1.88 and 0.655 < c.z < 0.708:
                p.material_index = void_idx_b
                recess_void_cnt += 1
                continue
            # 2) Unified lower front corner divider recess ONLY (`y > -1.965, 0.288 < z < 0.408`) -> keeps outer painted
            #    lower chin & bumper cheek 100% red paint on LOD0/1/2!
            if 0.558 < ax_c < 0.700 and -1.965 < c.y < -1.68 and 0.288 < c.z < 0.408:
                p.material_index = void_idx_b
                recess_void_cnt += 1
                continue
            # 3) CRITICAL SHADER GUARD (`agents_draw.wgsl:1347`): strictly downward-facing wheel-arch inner lips,
            #    lamp-socket ledges & door-jamb flanges strictly ABOVE lower bumper chin (`c.z > 0.52`) -> ZERO black chin patches!
            if n.z < -0.26 and ax_c > 0.70 and c.z > 0.52:
                r_f_c = math.hypot(c.y - (-1.170), c.z - 0.315)
                r_r_c = math.hypot(c.y - 1.390, c.z - 0.315)
                in_arch_lip = (r_f_c < 0.435) or (r_r_c < 0.390)
                in_jamb_or_lamp = (
                    (abs(c.y - 0.375) < 0.055) or (abs(c.y + 0.740) < 0.045) or (abs(c.y - 1.428) < 0.045)
                    or (c.y < -1.45) or (c.y > 1.62)
                )
                if in_arch_lip or in_jamb_or_lamp:
                    p.material_index = void_idx_b
                    arch_lip_void_cnt += 1
        bme.update()
        print(f'BODY_RECESS_GUARD: darkened {recess_void_cnt} grille/intake recess faces + {arch_lip_void_cnt} downward arch/jamb/lamp lip faces to VehicleVoid')

        # 16-pass Class-A fairing on rear bumper cheeks AND rear quarter shoulder ahead of taillight
        # (kills the LOD1 rear-quarter specular zig-zag ripple ahead of Lamp_Tail_L/R!)
        bm_f = bmesh.new()
        bm_f.from_mesh(bme)
        rear_fair_vs = [
            v for v in bm_f.verts
            if not v.is_boundary and (bmw @ v.co).y > 1.84 and 0.355 < (bmw @ v.co).z < 0.725 and (
                (0.285 < abs((bmw @ v.co).x) < 0.800)
                or (abs((bmw @ v.co).x) <= 0.285 and ((bmw @ v.co).z > 0.688 or (bmw @ v.co).z < 0.492))
            )
        ]
        qtr_fair_vs = [
            v for v in bm_f.verts
            if not v.is_boundary and 1.32 < (bmw @ v.co).y < 1.84 and 0.72 < (bmw @ v.co).z < 1.04 and abs((bmw @ v.co).x) > 0.68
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

    # Smoothly fair out the tiny 4-vert beltline pinch at the trailing shoulder of Panel_RL/RR (y~1.24, z~0.93)
    # so ZERO exterior VehiclePaint vertices on doors dip below n.z = -0.25!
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

    # Gently relax ONLY the central lower tailgate zone of TrunkSkin (`|x| < 0.56, 0.72 < z < 0.84`)
    # without creating a dish under the outer tailgate corners!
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

    # Audit upper shoulder normals & roof headroom directly above Seat_FL (0.36, -0.02, 0.47)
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
        tbvh = CP.obj_bvh_local(body)
        bmw = body.matrix_world; binv = bmw.inverted()
        h_rf, _, _, _ = tbvh.ray_cast(binv @ Vector((0.36, -0.02, 2.5)), (binv.to_3x3() @ Vector((0, 0, -1))).normalized(), 2.0)
        if h_rf is not None:
            rz = (bmw @ h_rf).z
            print(f'  HEADROOM_CHECK roof_z above Seat_FL (0.36, -0.02) = {rz:.4f} m (headroom = {rz - 0.470:.4f} m, must be >= 0.92 m)')

    # Darken GapFlange & strictly inward vertical shutline returns to VehicleVoid
    if gf is not None:
        gf.data.materials.clear()
        gf.data.materials.append(mats['void'])
    shut_faces = 0
    for ob in doors:
        if ob is not None:
            shut_faces += CP.darken_panel_shut_edges_in_place(ob, mats['void'])
    if body is not None:
        shut_faces += CP.darken_panel_shut_edges_in_place(body, mats['void'], seam_ys=(-0.740, 0.372, 0.388, 1.428))
    print(f'SHUTLINES: darkened {shut_faces} strictly inward-turned seam return faces')

    # Reclaim LOD0 triangle budget strictly from smooth glass panes & hidden under-hood/floor parts (Body 100% undecimated!)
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
# 5. Main `compactHatch` Class-A Enhancement Pipeline
# ---------------------------------------------------------------------------

def main():
    args = parse_args()
    out_dir = Path(args['out_dir'])
    out_dir.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args['src'])

    bpy.context.scene['vehicleFrame'] = 'lhd-v1'
    tris_before = total_scene_tris()
    print(f'START compactHatch-lod0.glb: {tris_before:,} tris, {len(bpy.data.objects)} objects')

    # 1. Calibrate ALL canonical Vehicle* PBR materials (European coral-terracotta red metallic + bright
    #    machined 5-twin-spoke silver alloys + brushed cast-iron rotors + clean silver calipers!)
    mats = CP.calibrate_standard_materials(
        paint_color=(0.26, 0.020, 0.012),        # rich European terracotta-coral red matching `ref_compacthatch_*.jpg`!
        caliper_color=(0.48, 0.50, 0.53),        # clean anodized silver brake calipers (no track red!)
        caliper_metallic=0.72,
        caliper_rough=0.28,
    )
    mats['alloy'] = CP.ensure_vehicle_material(
        'VehicleAlloy', (0.64, 0.66, 0.69), metallic=0.88, roughness=0.18, coat=0.40, coat_rough=0.05
    )
    mats['alloy_dark'] = CP.ensure_vehicle_material(
        'VehicleAlloyDark', (0.12, 0.125, 0.135), metallic=0.82, roughness=0.28, coat=0.18, coat_rough=0.09
    )
    mats['brake_disc'] = CP.ensure_vehicle_material(
        'VehicleBrakeDisc', (0.48, 0.50, 0.52), metallic=0.82, roughness=0.32, coat=0.10, coat_rough=0.18
    )
    # Deep smoked-ruby crystal taillight lens (controlled satin clearcoat -> ZERO stark solid white side-wrap slab!)
    mats['tail_lens'] = CP.ensure_vehicle_material(
        'VehicleTaillampLens', (0.042, 0.0010, 0.0010), metallic=0.0, roughness=0.095,
        coat=0.35, coat_rough=0.08, specular=0.42, alpha=0.58
    )
    mats['tail_emit'] = CP.ensure_vehicle_material(
        'VehicleTaillamp', (0.48, 0.004, 0.003), metallic=0.0, roughness=0.10,
        coat=0.6, emit=(0.95, 0.010, 0.005), emit_strength=1.10
    )
    # Dark matte charcoal cabin trim (kills the pale light-grey dash/steering bar behind windshield!)
    mats['interior_trim'] = CP.ensure_vehicle_material(
        'VehicleInteriorTrim', (0.042, 0.044, 0.048), metallic=0.08, roughness=0.62, coat=0.04, coat_rough=0.35
    )

    # 2. Full Class-A hatchback body sculpting, monotonic overhang guard, taillight pocket recess & Class-A normals!
    resculpt_and_fair_hatch_body(mats)

    shell_objs = [bpy.data.objects.get(n) for n in ('Body', 'HoodSkin', 'TrunkSkin', 'Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR')]
    body_bvh = build_body_bvh(shell_objs)

    # 3. Gloss-Black B-Pillar & C-Divider + Tight Satin-Black DLO Window Trim + Windshield Frit
    build_hatch_greenhouse_and_dlo(body_bvh, mats)

    # 4. 17" Bright Machined-Silver 5-Twin-Spoke Concave Alloys (exact R=0.315 m, rim_r=0.236 m, flush stance!)
    wheel_specs = [
        ('FL',  1.0, 0.174,  1.0),
        ('FR', -1.0, 0.174,  1.0),
        ('RL',  1.0, 0.166, -1.0),
        ('RR', -1.0, 0.166, -1.0),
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
            width=0.218,
            rim_r=0.236,
            pivot_obj=piv,
            spin_obj=spin,
            mats=mats,
            style='hatch_twin5',
            rotor_r=rotor_r,
            caliper_side_y=cal_y,
            x_center_offset=sx * 0.014,
            segs_tyre=48,
            segs_rim=36,
        )

    # 5. Recessed Wheel-Arch Liners (front r=0.418 seals 2 o'clock dark gap!) & 48-Seg Flush Rolled Arch Eyebrows
    CP.remove_by_prefix(('Arch_F_', 'Arch_R_'))
    for code, sx, ay, r_lin in (('F_L', 1.0, -1.170, 0.418), ('F_R', -1.0, -1.170, 0.418), ('R_L', 1.0, 1.390, 0.366), ('R_R', -1.0, 1.390, 0.366)):
        CP.build_photoreal_arch_liner(
            f'Arch_{code}_Liner', sx=sx, axle_y=ay, arch_z=0.315,
            arch_r=r_lin, outer_x_max=0.882, inner_x=0.560, mats=mats, body_bvh=body_bvh
        )
    CP.build_hatch_rolled_arch_lips(body_bvh, mats, front_ay=-1.170, rear_ay=1.390, az=0.315)

    # 6. Body-Color Aerodynamic Side Mirrors with Sculpted Stalks & Slim LED Indicator Blade
    CP.remove_by_prefix(('Mirror_L_', 'Mirror_R_'))
    for side, code, sx in (('L', 'FL', 1.0), ('R', 'FR', -1.0)):
        door_piv = bpy.data.objects.get(f'Door_{code}')
        panel_ob = bpy.data.objects.get(f'Panel_{code}')
        if door_piv is None or panel_ob is None:
            continue
        pbvh = build_body_bvh([panel_ob])
        h, _, _, _ = pbvh.ray_cast(Vector((sx * 2.0, -0.525, 0.968)), Vector((-sx, 0, 0)), 3.0)
        anchor = h if h is not None else Vector((sx * 0.848, -0.525, 0.968))
        CP.build_photoreal_mirror(side, sx, door_piv, anchor, mats, cap_mat=mats['paint'])

    # 7. Pure Body-Color Sculpted Flush Door Pull Handles (`ref_compacthatch_side.jpg`!)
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

    # 8. Dual Tucked Front Aero Wipers + Flush Body-Color Roof-Edge Spoiler (`HatchSpoiler`) + Rear Tailgate Wiper
    CP.remove_by_prefix(('Wiper_', 'RoofAntenna'))
    ws = bpy.data.objects.get('Windscreen')
    if ws is not None:
        CP.build_windshield_wipers(ws, mats)
    trunk_piv = bpy.data.objects.get('Trunk')
    CP.build_hatch_roof_spoiler(trunk_piv, body_bvh, mats, sport_ext=0.0, spoiler_mat=mats['paint'])
    CP.build_hatch_rear_wiper(trunk_piv, bpy.data.objects.get('RearWindow'), mats)

    # 9. Crisp Hatchback Front Fascia (Compact Dark Honeycomb Upper Grille + Chrome Bar + Wide Lower Honeycomb + L-Vanes)
    build_hatch_front_fascia(body_bvh, mats)

    # 10. Slim Dark-Chamber Multi-Element Bi-LED Headlamps (with dedicated `Lamp_Head_L/R_Core` + clean side marker!)
    CP.remove_by_prefix((
        'Lamp_Head_L_Bar', 'Lamp_Head_L_Reflector', 'Lamp_Head_L_Projector', 'Lamp_Head_L_Core', 'Lamp_Head_L_Optics',
        'Lamp_Head_R_Bar', 'Lamp_Head_R_Reflector', 'Lamp_Head_R_Projector', 'Lamp_Head_R_Core', 'Lamp_Head_R_Optics',
    ))
    for side, sx in (('L', 1.0), ('R', -1.0)):
        lens = bpy.data.objects.get(f'Lamp_Head_{side}')
        hous = bpy.data.objects.get(f'Lamp_Head_{side}_Housing')
        if lens is not None:
            CP.build_photoreal_headlamp(side, sx, lens, hous, mats)
        # Clean smoked crystal finish on outer side-marker lens (`Lamp_HeadSide_L/R`)
        sl = bpy.data.objects.get(f'Lamp_HeadSide_{side}')
        sh = bpy.data.objects.get(f'Lamp_HeadSide_{side}_Housing')
        if sl is not None:
            sl.data.materials.clear(); sl.data.materials.append(mats['head_lens'])
            CP.apply_class_a_normals(sl, crease_deg=45.0)
        if sh is not None:
            sh.data.materials.clear(); sh.data.materials.append(mats['trim_black'])

    # 11. Sharp Wrap-Around Dark Smoked-Ruby 3D Crystal OLED Taillights (`Lamp_Tail_L/R` + `Lamp_TailGate_L/R`)
    CP.remove_by_prefix((
        'Lamp_Tail_L_Bar', 'Lamp_Tail_L_Optics',
        'Lamp_Tail_R_Bar', 'Lamp_Tail_R_Optics',
        'Lamp_TailGate_L_Bar', 'Lamp_TailGate_L_Optics',
        'Lamp_TailGate_R_Bar', 'Lamp_TailGate_R_Optics',
        'Lamp_TailInner_L_Optics', 'Lamp_TailInner_R_Optics',
    ))
    for side, sx in (('L', 1.0), ('R', -1.0)):
        CP.build_photoreal_taillamp(
            side=side, sx=sx,
            outer_lens=bpy.data.objects.get(f'Lamp_Tail_{side}'),
            outer_housing=bpy.data.objects.get(f'Lamp_Tail_{side}_Housing'),
            inner_lens=bpy.data.objects.get(f'Lamp_TailGate_{side}'),
            inner_housing=bpy.data.objects.get(f'Lamp_TailGate_{side}_Housing'),
            trunk_pivot=trunk_piv,
            mats=mats,
        )

    # 12. Upright Sculpted Hatchback Rear Fascia (Matte Valence + Single Left Round Chrome Exhaust + Reflectors + Plate Cove)
    build_hatch_rear_fascia(body_bvh, trunk_piv, mats)

    # 13. Visible Compact Cabin Interior (Rearview Mirror, Visors, Bolstered Seats, Digital Dash)
    CP.remove_by_prefix(('Cabin_RearViewMirror', 'Seat_FL_Bolsters', 'Seat_FR_Bolsters', 'Dash_UpperDetail'))
    if ws is not None:
        CP.build_interior_rearview_mirror_and_visors(ws, mats)
    for tag in ('FL', 'FR'):
        se = bpy.data.objects.get(f'Seat_{tag}')
        if se is not None:
            CP.build_sculpted_seat_bolsters_and_headrest(se, tag, mats)
    dash_det = CP.build_enhanced_dashboard_and_console(bpy.data.objects.get('Dash'), mats)
    # Compact sloped hatchback windshield sits lower/further aft than sedans -> tuck Dash_UpperDetail
    # safely inside the dark cabin (+0.11 m aft in Y, -0.055 m down in Z) so ZERO binnacle pokes through Windscreen!
    if dash_det is not None:
        mw_d = dash_det.matrix_world.copy()
        mw_d.translation.y += 0.110
        mw_d.translation.z -= 0.055
        dash_det.matrix_world = mw_d

    # 14. Clean stray image/transmission data, validate meshes, ensure doubleSided=True on every material
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.data is not None:
            o.data.validate()
    # Bake crease-preserving (20 deg) Class-A Gaussian panel normals across all non-wheel VehiclePaint
    # vertices so lacquer reflections are mirror-smooth AND `eo-agents` `filter_panel_normals` passes (< 3.0 deg)!
    CP.bake_class_a_paint_normals(radius=0.10, sigma=0.05, crease_deg=20.0, blend=0.78)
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
    print(f'ENHANCED compactHatch-lod0: {tris_after:,} tris (delta {tris_after - tris_before:+,}, cap 147,000), {len(bpy.data.objects)} objects')
    if tris_after > 147000:
        raise RuntimeError(f'LOD0 triangle cap exceeded: {tris_after} > 147000!')

    # 16. Save inspectable .blend + export staged compactHatch-lod0.glb
    blend_path = out_dir / 'compactHatch.blend'
    glb_path = out_dir / 'compactHatch-lod0.glb'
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
