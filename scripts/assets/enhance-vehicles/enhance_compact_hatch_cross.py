"""Deterministic Class-A photoreal enhancement pipeline for `compactHatchCross` (Vehicle #6 of 21 — Raised All-Road Crossover Trim).

Transforms pristine `compactHatchCross-lod0.glb` (4.06 m crossover hatchback) into a museum-grade
photoreal European all-road crossover hatchback using 100% deterministic hand-crafted Blender Python:
  - Rich metallic forest-pine / sage green `VehiclePaint` (`met=0.18, rgh=0.25, coat=1.0`)
  - Sculpted Class-A hatchback body field (`roof_crown=0.011`, headroom >= 0.96 m) + Gaussian baked
    Class-A paint normals (`< 2.0 deg` under `eo-agents::filter_panel_normals`)
  - Rugged matte-charcoal protective cladding (`VehicleTrimBlack`) across all 4 wide wheel-arch flares
    (`ArchCladding_F_L/R`, `ArchCladding_R_L/R` + door-mounted `ArchCladding_DoorRL/RR`), lower rocker
    sills (`SillCladding_L/R`), front bumper apron & rear arched bumper cladding (ALL preserved on LOD0/1/2!)
  - Brushed satin-silver front & rear lower skid plates (`BumperFront` & `Diffuser_Face_Housing`, LOD0/1/2!)
    with sculpted relief ribs + subtle tucked single rear exhaust (`Exhaust_L_Tip`)
  - Two-tone raised crossover roof rails (`RoofRail_L/R`, LOD0/1/2!): chunky matte-charcoal front/rear
    mounting feet anchored solidly into the roof channel + brushed satin-silver arched longitudinal rails
    with open daylight pass-through slot, plus compact matte-charcoal shark-fin antenna
  - Rugged twin-slot dark crossover upper grille with centered solid 4-faceted brushed satin-silver 3D
    diamond crest, dark bi-LED headlamps with sharp white Y/L-DRL signatures, angular matte-charcoal
    corner fog-lamp pods with slim silver accent strips & recessed round fog projectors, wide trapezoidal
    honeycomb lower air dam, and clean 9-point seated `PlateFront`
  - Unified polar-raycasted + 12-pass C2-faired wrap-around ruby crystal taillights (`Lamp_Tail_L/R` +
    `Lamp_TailGate_L/R`) with parallel 5 mm tailgate shutline, aligned glowing triple-blade LED optics,
    satin-silver rear diamond crest, compact body-color roof-edge hatch spoiler with matte-charcoal
    rear-glass side winglets (`HatchSpoiler`), and clean rear wiper
  - Body-color aero side mirrors & flush door pull handles, matte-charcoal B/C pillars & DLO window seals,
    subtle front-fender side repeaters, and 17" bright machined-silver 5-twin-spoke crossover alloys
    (`style='cross_5'`, chunky sidewall `rim_r=0.218 m`) with ventilated rotors & cast-silver calipers

Usage:
  Blender --background --python scripts/assets/enhance-vehicles/enhance_compact_hatch_cross.py -- \
      --src <orig_compactHatchCross-lod0.glb> --out-dir <staging_dir>
"""
import math
import os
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
# 1. Crossover Greenhouse: Matte-Charcoal B/C Pillars, Tight DLO Seals & Frit
# ---------------------------------------------------------------------------

def build_cross_greenhouse_and_dlo(body_bvh, mats):
    CP.remove_by_prefix(('DLO_', 'Windscreen_Frit'))

    bm_pg = bmesh.new()
    door_objs = [bpy.data.objects.get(n) for n in ('Body', 'Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR')]
    door_bvh = build_body_bvh([o for o in door_objs if o is not None])

    def _window_z_bounds(obj_name, y_lo, y_hi):
        ob = bpy.data.objects.get(obj_name)
        if ob is None or ob.type != 'MESH':
            return 1.005, 1.335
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
    print(f'DLO_PILLAR_MATTE: built matte-charcoal crossover B/C pillars ({len(bm_pg.faces)*2} tris)')
    CP.create_mesh_obj('DLO_PillarGloss', bm_pg, [mats['trim_black']], smooth_angle_deg=35.0)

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

    # Tight matte-charcoal crossover window weatherstrip seals (`DLO_HatchTrim`, <=150t LOD1-immune!)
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
    print(f'DLO_HATCH: built matte-charcoal crossover DLO window seals ({len(bm_dlo.faces)*2} tris)')
    CP.create_mesh_obj('DLO_HatchTrim', bm_dlo, [mats['trim_black']], smooth_angle_deg=35.0)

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
# 2. Rugged All-Road Crossover Protective Cladding: Wide Wheel-Arch Flares
#    (`ArchCladding_F/R`, `ArchCladding_DoorRL/RR`), Lower Rocker Sill Cladding
#    (`SillCladding_L/R`), Two-Tone Raised Roof Rails (`RoofRail_L/R`) & Shark Fin
# ---------------------------------------------------------------------------

def build_crossover_cladding_and_roof_rails(body_bvh, mats):
    CP.remove_by_prefix((
        'ArchCladding', 'ArchLipF_', 'ArchLipR_',
        'SillCladding', 'SkirtPanel_', 'SportSkirt_',
        'RoofRail_', 'RoofAntenna', 'SideMarker_',
    ))

    body = bpy.data.objects.get('Body')
    door_rl = bpy.data.objects.get('Door_RL')
    door_rr = bpy.data.objects.get('Door_RR')
    panel_rl = bpy.data.objects.get('Panel_RL')
    panel_rr = bpy.data.objects.get('Panel_RR')
    door_rl_bvh = build_body_bvh([o for o in (body, panel_rl) if o is not None])
    door_rr_bvh = build_body_bvh([o for o in (body, panel_rr) if o is not None])

    def _build_arch_flare(name, sx, ay, az_c, a0_deg, a1_deg, n_arc, ref_bvh, parent=None, cap_start=True, cap_end=True):
        """Build rugged wide matte-charcoal crossover arch flare tracing exact painted fender skin."""
        angles = [math.radians(a0_deg + (a1_deg - a0_deg) * (i / n_arc)) for i in range(n_arc + 1)]
        raw_r, raw_xr, raw_xm, raw_xo = [], [], [], []
        for ang in angles:
            uy, uz = math.cos(ang), math.sin(ang)
            found_r = fx_r = fx_m = fx_o = None
            for k_r in range(72):
                rp = 0.340 + k_r * 0.0022
                zp = az_c + uz * rp
                x_th = 0.858 if zp > 0.32 else (0.812 + 0.046 * max(0.0, (zp - 0.18) / 0.14))
                h, _, _, _ = ref_bvh.ray_cast(Vector((sx * 2.0, ay + uy * rp, zp)), Vector((-sx, 0, 0)), 3.0)
                if h is not None and abs(h.x) > x_th:
                    found_r = rp
                    fx_r = abs(h.x)
                    hm, _, _, _ = ref_bvh.ray_cast(Vector((sx * 2.0, ay + uy * (rp + 0.022), az_c + uz * (rp + 0.022))), Vector((-sx, 0, 0)), 3.0)
                    ho, _, _, _ = ref_bvh.ray_cast(Vector((sx * 2.0, ay + uy * (rp + 0.044), az_c + uz * (rp + 0.044))), Vector((-sx, 0, 0)), 3.0)
                    fx_m = abs(hm.x) if (hm is not None and abs(hm.x) > x_th - 0.015) else fx_r
                    fx_o = abs(ho.x) if (ho is not None and abs(ho.x) > x_th - 0.024) else fx_m
                    fx_r = max(fx_r, fx_m)
                    break
            raw_r.append(found_r if found_r is not None else 0.362)
            raw_xr.append(fx_r if fx_r is not None else 0.885)
            raw_xm.append(fx_m if fx_m is not None else 0.884)
            raw_xo.append(fx_o if fx_o is not None else 0.882)

        sm_r, sm_xr, sm_xm, sm_xo = raw_r[:], raw_xr[:], raw_xm[:], raw_xo[:]
        for _ in range(5):
            tr, txr, txm, txo = sm_r[:], sm_xr[:], sm_xm[:], sm_xo[:]
            for i in range(1, n_arc):
                sm_r[i]  = 0.25 * tr[i - 1]  + 0.50 * tr[i]  + 0.25 * tr[i + 1]
                sm_xr[i] = 0.25 * txr[i - 1] + 0.50 * txr[i] + 0.25 * txr[i + 1]
                sm_xm[i] = 0.25 * txm[i - 1] + 0.50 * txm[i] + 0.25 * txm[i + 1]
                sm_xo[i] = 0.25 * txo[i - 1] + 0.50 * txo[i] + 0.25 * txo[i + 1]

        bm = bmesh.new()
        rings = []
        for i, ang in enumerate(angles):
            uy, uz = math.cos(ang), math.sin(ang)
            re, xr, xm, xo = sm_r[i], sm_xr[i], sm_xm[i], sm_xo[i]
            x_env = max(xr, xm, xo)
            # Bold rugged matte-charcoal crossover flare (+15.5 mm proud of outer fender envelope -> ZERO green bleed-through on LOD0/1/2!)
            prof = [
                (re - 0.014, xr - 0.022),     # deep dark inner wheelhouse return lip
                (re - 0.004, x_env + 0.0135), # crisp rolled inner flare corner
                (re + 0.006, x_env + 0.0160), # proud flat rugged outer flare shoulder
                (re + 0.038, x_env + 0.0140), # wide 38 mm matte-charcoal crossover band
                (re + 0.045, xo + 0.0065),    # crisp chamfered top bevel meeting painted fender
                (re + 0.048, xo - 0.0045),    # cleanly tucked -4.5 mm inside painted fender (ZERO air gap!)
            ]
            ring = [Vector((sx * xx, ay + uy * rr, az_c + uz * rr)) for rr, xx in prof]
            if sx < 0:
                ring = list(reversed(ring))
            rings.append(ring)
        CP.add_loft(bm, rings, mat_idx=0, cap_start=cap_start, cap_end=cap_end, smooth=True)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        CP.create_mesh_obj(
            name, bm, [mats['trim_black']],
            parent=parent, local_space=False, smooth_angle_deg=36.0
        )

    # 1) Front wide matte-charcoal crossover flares (`ArchCladding_F_L/R` — LOD0/1/2!)
    for side, sx in (('L', 1.0), ('R', -1.0)):
        _build_arch_flare(f'ArchCladding_F_{side}', sx, -1.170, 0.315, -4.0, 184.0, 44, body_bvh, parent=None)

    # 2) Rear wide matte-charcoal crossover flares split cleanly at the rear door seam (`136.5°` / `139.0°`)!
    #    Quarter arc on Body (`ArchCladding_R_L/R`, trimmed at `+3.0°` to join rear bumper wrap seamlessly!) +
    #    door wedge parented to Door_RL/RR (`ArchCladding_DoorRL/RR`)!
    for side, sx, d_piv, d_bvh in (
        ('L',  1.0, door_rl, door_rl_bvh),
        ('R', -1.0, door_rr, door_rr_bvh),
    ):
        _build_arch_flare(f'ArchCladding_R_{side}', sx, 1.390, 0.315, 3.0, 136.5, 34, body_bvh, parent=None)
        _build_arch_flare(
            f'ArchCladding_DoorR{side}', sx, 1.390, 0.315, 139.0, 171.0, 10,
            d_bvh if d_piv is not None else body_bvh, parent=d_piv
        )

    # 3) Rugged Matte-Charcoal Lower Rocker Sill Cladding (`SillCladding_L/R` — LOD0/1/2!)
    #    Connects flush from front arch flare (`y=-0.81`) straight back to rear arch flare (`y=+1.03`)!
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_s = bmesh.new()
        n_y = 22
        rings = []
        for k in range(n_y + 1):
            t = k / n_y
            yy = -0.825 + (1.045 - (-0.825)) * t
            h_hi, _, _, _ = body_bvh.ray_cast(Vector((sx * 2.0, yy, 0.278)), Vector((-sx, 0, 0)), 3.0)
            h_lo, _, _, _ = body_bvh.ray_cast(Vector((sx * 2.0, yy, 0.215)), Vector((-sx, 0, 0)), 3.0)
            x_hi = abs(h_hi.x) if (h_hi is not None and abs(h_hi.x) > 0.78) else 0.862
            x_lo = abs(h_lo.x) if (h_lo is not None and abs(h_lo.x) > 0.74) else 0.835
            x_out = max(x_hi, x_lo) + 0.010
            # Subtle molded crossover lower scuff step along middle of sill (matching `ref_compacthatchcross_side.jpg`)
            rib_bump = 0.0022 if (0.08 < t < 0.45 or 0.55 < t < 0.92) else 0.0
            ring = [
                Vector((sx * (x_hi - 0.008),            yy, 0.286)),  # tucked cleanly inside painted rocker
                Vector((sx * (x_hi + 0.004),            yy, 0.282)),  # crisp top bevel edge
                Vector((sx * (x_out + rib_bump),        yy, 0.268)),  # bold proud cladding face
                Vector((sx * (x_out + 0.003 + rib_bump),yy, 0.218)),  # lower rugged sill ridge
                Vector((sx * (x_out - 0.012),           yy, 0.200)),  # lower bevel return
                Vector((sx * (x_lo - 0.095),            yy, 0.198)),  # deep underbody sill seal
            ]
            if sx < 0:
                ring = list(reversed(ring))
            rings.append(ring)
        CP.add_loft(bm_s, rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm_s, verts=bm_s.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_s, faces=bm_s.faces)
        CP.create_mesh_obj(f'SillCladding_{side}', bm_s, [mats['trim_black']], smooth_angle_deg=34.0)

    # 4) Two-Tone Raised Crossover Roof Rails (`RoofRail_L`, `RoofRail_R` — KEPT ON LOD0, LOD1 & LOD2!)
    #    Chunky matte-charcoal front/rear mounting feet anchored solidly -12 mm INTO the roof channel +
    #    bold brushed satin-silver arched longitudinal bridge bar (`VehicleAlloy`) with real daylight slot!
    def roof_z_at(sx, x_abs, y):
        h, _, _, _ = body_bvh.ray_cast(Vector((sx * x_abs, y, 2.5)), Vector((0, 0, -1)), 2.0)
        if h is not None and 1.35 < h.z < 1.55:
            return h.z
        # Smooth fallback matching measured roof contour
        return 1.438 - 0.036 * ((y - 0.60) / 0.65) ** 2

    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_rr = bmesh.new()
        # Mats: 0=VehicleTrimBlack (chunky sculpted matte-charcoal front/rear feet & dark underside),
        #       1=VehicleAlloy (bold brushed satin-silver arched longitudinal crossover bridge rail!)
        # ONE single clean closed manifold loft per rail (no separate sub-shells -> 100% collapse-free on LOD0/1/2!)
        x_rail = 0.556
        y_stations = [
            0.06, 0.14, 0.24, 0.28, 0.42, 0.56, 0.70, 0.84, 0.98, 1.06, 1.12, 1.24, 1.33
        ]
        rail_rings = []
        ring_is_silver = []
        for yy in y_stations:
            rz = roof_z_at(sx, x_rail, yy)
            u = (yy - 0.06) / (1.33 - 0.06)
            if yy <= 0.24:
                t_f = (yy - 0.06) / (0.24 - 0.06)
                s_f = t_f * t_f * (3.0 - 2.0 * t_f)
                z_bot = rz - 0.012
                z_top = rz + 0.018 + 0.032 * s_f
                hw_b = 0.024
                hw_t = 0.017
                is_sil = False
            elif yy >= 1.12:
                t_r = (1.33 - yy) / (1.33 - 1.12)
                s_r = t_r * t_r * (3.0 - 2.0 * t_r)
                z_bot = rz - 0.012
                z_top = rz + 0.016 + 0.032 * s_r
                hw_b = 0.024
                hw_t = 0.017
                is_sil = False
            else:
                arch = math.sin(math.pi * max(0.0, min(1.0, (yy - 0.24) / (1.12 - 0.24))))
                z_bot = rz + 0.018 + 0.008 * arch
                z_top = z_bot + 0.025 + 0.004 * arch
                hw_b = 0.0155
                hw_t = 0.0135
                is_sil = True
            xc = sx * (x_rail - 0.012 * ((u - 0.5) * 2.0) ** 2)
            ring = [
                Vector((xc - sx * hw_b,        yy, z_bot)),
                Vector((xc - sx * hw_b * 0.95, yy, z_bot + (z_top - z_bot) * 0.48)),
                Vector((xc - sx * hw_t,        yy, z_top)),
                Vector((xc + sx * hw_t,        yy, z_top)),
                Vector((xc + sx * hw_b * 0.95, yy, z_bot + (z_top - z_bot) * 0.48)),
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
        CP.create_mesh_obj(f'RoofRail_{side}', bm_rr, [mats['trim_black'], mats['alloy']], smooth_angle_deg=38.0)

    # 5) Compact Sculpted Matte-Charcoal Shark-Fin Roof Antenna (`RoofAntenna` — matches `ref_compacthatchcross_rear34.jpg`!)
    bm_ant = bmesh.new()
    rz_ant = roof_z_at(1.0, 0.0, 1.24)
    ant_rings = []
    for k, (yy, hw, z_top_off) in enumerate((
        (1.165, 0.008, 0.008),
        (1.205, 0.019, 0.028),
        (1.255, 0.021, 0.048),
        (1.300, 0.016, 0.054),
        (1.320, 0.006, 0.018),
    )):
        ant_rings.append([
            Vector((-hw,        yy, rz_ant - 0.008)),
            Vector((-hw * 0.45, yy, rz_ant + z_top_off)),
            Vector(( hw * 0.45, yy, rz_ant + z_top_off)),
            Vector(( hw,        yy, rz_ant - 0.008)),
        ])
    CP.add_loft(bm_ant, ant_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
    bmesh.ops.remove_doubles(bm_ant, verts=bm_ant.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_ant, faces=bm_ant.faces)
    CP.create_mesh_obj('RoofAntenna', bm_ant, [mats['trim_black']], smooth_angle_deg=42.0)

    # 6) Subtle Oval Clear/Silver Front-Fender Side Repeater Indicators (`SideMarker_L/R`, matches `ref_compacthatchcross_front34/side.jpg`!)
    for side, sx in (('L', 1.0), ('R', -1.0)):
        ym, zm = -0.825, 0.775
        h_m, _, _, _ = body_bvh.ray_cast(Vector((sx * 2.0, ym, zm)), Vector((-sx, 0, 0)), 3.0)
        xm = abs(h_m.x) if h_m is not None else 0.880
        bm_sm = bmesh.new()
        sm_rings = []
        for k, (dy, dx_o, hz) in enumerate((
            (-0.022, -0.002, 0.0045),
            (-0.012,  0.004, 0.0075),
            ( 0.012,  0.004, 0.0075),
            ( 0.022, -0.002, 0.0045),
        )):
            ring = [
                Vector((sx * (xm - 0.003), ym + dy, zm + hz)),
                Vector((sx * (xm + dx_o),  ym + dy, zm + hz * 0.70)),
                Vector((sx * (xm + dx_o),  ym + dy, zm - hz * 0.70)),
                Vector((sx * (xm - 0.003), ym + dy, zm - hz)),
            ]
            if sx < 0:
                ring = list(reversed(ring))
            sm_rings.append(ring)
        CP.add_loft(bm_sm, sm_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm_sm, verts=bm_sm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_sm, faces=bm_sm.faces)
        CP.create_mesh_obj(f'SideMarker_{side}', bm_sm, [mats['head_lens']], smooth_angle_deg=45.0)


# ---------------------------------------------------------------------------
# 3. Rugged Crossover Front Fascia: Twin-Slot Grille + Satin-Silver 3D Crest,
#    Trapezoidal Honeycomb Lower Air Dam + Angular Matte-Charcoal Corner Fog
#    Pods (with Silver Strip & Recessed Round Fog Projector) + Brushed Silver
#    Front Skid Plate (`BumperFront` — LOD0/1/2!) + 9-Point Seated `PlateFront`
# ---------------------------------------------------------------------------

def build_cross_front_fascia(body_bvh, mats):
    CP.remove_by_prefix((
        'Grille_Front_Grille', 'Grille_Front_Assembly', 'Intake_Lower_Assembly',
        'Intake_Upper_Grille', 'Intake_Lower_Housing', 'BumperFront',
        'FogFrame_', 'FogPocket_', 'IntakeChromeLip_', 'IntakeUpperLip_',
        'BumperEdgeFront_', 'Badge_0_Ring', 'Badge_0_Chrome', 'PlateFront_Frame',
        'SkidPlateFront', 'SportSplitter',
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
        t = max(0.0, min(1.0, (z - 0.600) / 0.114))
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

    # ---- A. Rugged Multi-Bar / Honeycomb Crossover Upper Grille + Satin-Silver 3D Diamond Crest ----
    bm_g = bmesh.new()
    # Mats: 0=VehicleVoid (deep optical backing), 1=VehicleTrimBlack (matte-charcoal surround & rugged bars),
    #       2=VehicleAlloy (bright brushed satin-silver 3D diamond crest & subtle stepped dash accents!),
    #       3=VehicleTrimGloss (dark inner bezel contrast)
    z_bot_g, z_top_g = 0.617, 0.713

    # 1) Full-height pitch-black VehicleVoid backing
    back_rows = []
    for rz in range(7):
        zz = z_bot_g - 0.002 + (z_top_g - z_bot_g + 0.008) * (rz / 6.0)
        hw = upper_hw(zz) + 0.014
        row = [bm_g.verts.new(((-hw + 2.0 * hw * (k / 10.0)), nose_surf_y(-hw + 2.0 * hw * (k / 10.0), zz) + 0.016, zz)) for k in range(11)]
        back_rows.append(row)
    for ra, rb in zip(back_rows, back_rows[1:]):
        for k in range(len(ra) - 1):
            f = bm_g.faces.new((ra[k], ra[k + 1], rb[k + 1], rb[k]))
            f.material_index = 0
            f.smooth = True

    # 2) Subtle dark recessed honeycomb backing lattice
    slope = 0.64
    for sgn in (-1.0, 1.0):
        for idx in range(-12, 13):
            c_x = idx * 0.062
            pts = []
            for k in range(5):
                zz = z_bot_g + 0.006 + (z_top_g - z_bot_g - 0.012) * (k / 4.0)
                xx = c_x + sgn * (zz - 0.665) / slope
                hw = upper_hw(zz) - 0.008
                if abs(xx) <= hw:
                    pts.append((xx, zz))
            if len(pts) >= 2:
                add_honeycomb_rib(bm_g, pts, nose_surf_y, depth=0.012, half_t=0.0022, y_off=0.006, mat_idx=1)

    # 3) TWO Bold Horizontal Rugged Crossover Slatted Bars flanking the center diamond crest (`ref_compacthatchcross_front34.jpg`!)
    for z_bar in (0.646, 0.684):
        hw_b = upper_hw(z_bar) - 0.010
        for sx_b in (-1.0, 1.0):
            # Continuous bold matte-charcoal horizontal bar from center bezel out to headlamp edge
            bar_rings = []
            for k in range(9):
                ax = 0.044 + (hw_b - 0.044) * (k / 8.0)
                xx = sx_b * ax
                yy = nose_surf_y(xx, z_bar)
                ring = [
                    Vector((xx, yy + 0.016, z_bar + 0.0062)),
                    Vector((xx, yy - 0.001, z_bar + 0.0052)),
                    Vector((xx, yy - 0.001, z_bar - 0.0052)),
                    Vector((xx, yy + 0.016, z_bar - 0.0062)),
                ]
                if sx_b < 0:
                    ring = list(reversed(ring))
                bar_rings.append(ring)
            CP.add_loft(bm_g, bar_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=False)
            # Crisp brushed-silver segmented crossover dash accents inset cleanly on each bar!
            for seg_a, seg_b in ((0.095, 0.190), (0.245, 0.345)):
                s_rings = []
                for ax in (seg_a, 0.5 * (seg_a + seg_b), seg_b):
                    xx = sx_b * ax
                    yy = nose_surf_y(xx, z_bar)
                    ring = [
                        Vector((xx, yy + 0.002,  z_bar + 0.0028)),
                        Vector((xx, yy - 0.0026, z_bar + 0.0022)),
                        Vector((xx, yy - 0.0026, z_bar - 0.0022)),
                        Vector((xx, yy + 0.002,  z_bar - 0.0028)),
                    ]
                    if sx_b < 0:
                        ring = list(reversed(ring))
                    s_rings.append(ring)
                CP.add_loft(bm_g, s_rings, mat_idx=2, cap_start=True, cap_end=True, smooth=False)

    # 4) Rugged Matte-Charcoal Upper Grille Perimeter Surround & Sealing Collar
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

    # 5) Bold Solid 4-Faceted Brushed Satin-Silver 3D Diamond Crest CENTERED INSIDE Upper Grille (`ref_compacthatchcross_front34.jpg`!)
    ez = 0.665
    n_em = Vector((0.0, -0.992, 0.125)).normalized()
    c_em = Vector((0.0, nose_surf_y(0.0, ez) - 0.003, ez))
    u_x = Vector((1.0, 0.0, 0.0))
    u_z = u_x.cross(n_em).normalized()
    if u_z.z < 0:
        u_z = -u_z
    rx_f, rz_f = 0.030, 0.041
    d4 = [(0.0, rz_f), (rx_f, 0.0), (0.0, -rz_f), (-rx_f, 0.0)]
    base_b = [c_em + u_x * (px * 1.08) + u_z * (pz * 1.08) - n_em * 0.018 for px, pz in d4]
    base_f = [c_em + u_x * (px * 1.04) + u_z * (pz * 1.04) + n_em * 0.001 for px, pz in d4]
    CP.add_loft(bm_g, [base_b, base_f], mat_idx=3, cap_start=False, cap_end=False, smooth=False)
    bev_0 = [bm_g.verts.new(c_em + u_x * (px * 1.00) + u_z * (pz * 1.00) + n_em * 0.0012) for px, pz in d4]
    bev_1 = [bm_g.verts.new(c_em + u_x * (px * 0.80) + u_z * (pz * 0.80) + n_em * 0.0046) for px, pz in d4]
    v_apex = bm_g.verts.new(c_em + n_em * 0.0068)
    for k in range(4):
        k2 = (k + 1) % 4
        f1 = bm_g.faces.new((bev_0[k], bev_0[k2], bev_1[k2], bev_1[k]))
        f1.material_index = 3; f1.smooth = False
        f2 = bm_g.faces.new((bev_1[k], bev_1[k2], v_apex))
        f2.material_index = 2; f2.smooth = False

    bmesh.ops.remove_doubles(bm_g, verts=bm_g.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_g, faces=bm_g.faces)
    CP.create_mesh_obj(
        'Grille_Front_Assembly', bm_g,
        [mats['void'], mats['trim_black'], mats['alloy'], mats['trim_gloss']],
        smooth_angle_deg=35.0
    )

    # Tuck thin-Z Badge_0 cleanly behind opaque upper grille backing
    b0 = bpy.data.objects.get('Badge_0')
    if b0 is not None:
        mw_b0 = b0.matrix_world.copy()
        mw_b0.translation.y += 0.055
        mw_b0.translation.z -= 0.025
        b0.matrix_world = mw_b0
        for p in b0.data.polygons:
            p.use_smooth = False

    # ---- B. Wide Lower Honeycomb Air Dam + Angular Matte-Charcoal Corner Fog Pods ----
    #    Split cleanly so `Intake_Lower_Housing` (LOD0/1/2) carries ONLY clean dark backing + honeycomb + solid
    #    matte-charcoal pod surrounds (100% spike-free on LOD2!), while `FogPod_Optics` (LOD0/1, dropped on LOD2)
    #    carries the crisp brushed-silver eyebrow strips & circular projector fog lamps!
    CP.remove_by_prefix(('FogPod_',))
    def lower_body_y(x, z):
        h_u, _, _, _ = body_bvh.ray_cast(Vector((x, -3.2, 0.455)), Vector((0, 1, 0)), 2.5)
        h_d, _, _, _ = body_bvh.ray_cast(Vector((x, -3.2, 0.252)), Vector((0, 1, 0)), 2.5)
        if h_u is not None and h_d is not None:
            t_z = max(0.0, min(1.0, (z - 0.252) / (0.455 - 0.252)))
            return h_d.y + (h_u.y - h_d.y) * t_z
        # Outer cheek (`|x|>=0.80`) where z=0.252 misses under wheel well: sample solid cheek at z=0.355!
        h_m, _, _, _ = body_bvh.ray_cast(Vector((x, -3.2, 0.355)), Vector((0, 1, 0)), 2.5)
        if h_u is not None and h_m is not None:
            t_z = max(-0.5, min(1.0, (z - 0.355) / (0.455 - 0.355)))
            return h_m.y + (h_u.y - h_m.y) * t_z
        if h_u is not None:
            return h_u.y + 0.020 * max(0.0, (0.455 - z) / 0.20)
        return -2.012 + 0.300 * (x * x) + 0.145 * (max(0.0, abs(x) - 0.50) ** 1.7)

    bm_low = bmesh.new()
    bm_fog = bmesh.new()
    # bm_low Mats: 0=VehicleVoid (deep backing), 1=VehicleTrimBlack (matte-charcoal cladding, honeycomb & fog pod frames)
    # bm_fog Mats: 0=VehicleTrimBlack, 1=VehicleAlloy (smooth 24-seg silver bezel & strip), 2=VehicleHeadlampLens, 3=VehicleLampReflector
    z_lo_l, z_hi_l = 0.264, 0.414

    l_back = []
    for rz in range(7):
        zz = z_lo_l - 0.006 + (z_hi_l - z_lo_l + 0.012) * (rz / 6.0)
        hw = 0.786 + 0.014 * (rz / 6.0)
        row = []
        for k in range(19):
            xx = -hw + 2.0 * hw * (k / 18.0)
            y_extra = 0.024 + 0.020 * max(0.0, (abs(xx) - 0.72) / 0.08)
            row.append(bm_low.verts.new((xx, lower_body_y(xx, zz) + y_extra, zz)))
        l_back.append(row)
    for ra, rb in zip(l_back, l_back[1:]):
        for k in range(len(ra) - 1):
            f = bm_low.faces.new((ra[k], ra[k + 1], rb[k + 1], rb[k]))
            f.material_index = 0
            f.smooth = True

    slope_l = 0.62
    for sgn in (-1.0, 1.0):
        for idx in range(-15, 16):
            c_x = idx * 0.056
            pts = []
            for k in range(6):
                zz = z_lo_l + 0.008 + (z_hi_l - z_lo_l - 0.016) * (k / 5.0)
                xx = c_x + sgn * (zz - 0.339) / slope_l
                hw_c = 0.495 - 0.060 * ((zz - z_lo_l) / (z_hi_l - z_lo_l))
                if abs(xx) <= hw_c:
                    pts.append((xx, zz))
            if len(pts) >= 2:
                add_honeycomb_rib(bm_low, pts, lower_body_y, depth=0.016, half_t=0.0025, y_off=0.008, mat_idx=1)

    u_cen_2d = rounded_poly_2d([
        (-0.445, 0.404), (0.445, 0.404),
        (0.515,  z_lo_l), (-0.515, z_lo_l),
    ], fillet=0.022, arc_steps=4, edge_steps=5)
    uc_rim = [Vector((xx, lower_body_y(xx, zz) + 0.005, zz)) for xx, zz in u_cen_2d]
    CP.add_tube_along_curve(bm_low, uc_rim, 0.0085, segs=6, mat_idx=1, cap_ends=False, aspect=(0.85, 1.35))

    for sx_f in (1.0, -1.0):
        # Matte-charcoal corner fog-pod surround spans `0.495..0.822` proud (`-10 mm` proud over outer bumper cheek!)
        # with deep tucked collar (`+36 mm`) + clean 4x4 dark recess back-plate -> 100% seals baseline `Body` fog
        # cutout (`0.60..0.813`) on LOD0/1/2 with ZERO ragged green notch, ZERO floor triangle, and ZERO side tab!
        pod_corners = [
            (sx_f * 0.495, 0.408),
            (sx_f * 0.822, 0.442),
            (sx_f * 0.814, 0.274),
            (sx_f * 0.525, 0.270),
        ]
        if sx_f < 0:
            pod_corners = list(reversed(pod_corners))
        p_2d = rounded_poly_2d(pod_corners, fillet=0.018, arc_steps=4, edge_steps=5)
        def _pod_pt(xx, zz, base_off, x_push=0.0):
            # Follow bumper cheek cleanly proud in BOTH -Y and outward X so Body's baseline cutout rim stays 100% sealed!
            t_out = max(0.0, (abs(xx) - 0.730) / 0.092)
            xx_o = xx + sx_f * (x_push * (t_out ** 1.1))
            yy_o = lower_body_y(xx, zz) + base_off - 0.0095 * (t_out ** 1.15)
            return Vector((xx_o, yy_o, zz))
        p_outer_f = [_pod_pt(xx, zz, -0.0060, x_push=0.006) for xx, zz in p_2d[:-1]]
        p_outer_b = [_pod_pt(xx, zz,  0.0360, x_push=0.000) for xx, zz in p_2d[:-1]]
        vf_p = [bm_low.verts.new(p) for p in p_outer_f]
        vb_p = [bm_low.verts.new(p) for p in p_outer_b]
        for k in range(len(vf_p)):
            k2 = (k + 1) % len(vf_p)
            f = bm_low.faces.new((vf_p[k], vf_p[k2], vb_p[k2], vb_p[k]))
            f.material_index = 1; f.smooth = True
        # Clean curved 5x4 dark backing plate inset cleanly behind the fog pod (no fan crease, no side overhang!)
        pb_grid = []
        for iz in range(4):
            vz = iz / 3.0
            row = []
            for ix in range(5):
                vx = ix / 4.0
                ax_b = (0.525 - 0.030 * vz) + ((0.814 + 0.008 * vz) - (0.525 - 0.030 * vz)) * vx
                zz_b = (0.270 + 0.004 * vx) + ((0.408 + 0.034 * vx) - (0.270 + 0.004 * vx)) * vz
                row.append(bm_low.verts.new(_pod_pt(sx_f * ax_b, zz_b, 0.028, x_push=0.0)))
            pb_grid.append(row)
        for iz in range(3):
            for ix in range(4):
                q = (pb_grid[iz][ix], pb_grid[iz][ix + 1], pb_grid[iz + 1][ix + 1], pb_grid[iz + 1][ix])
                if sx_f < 0:
                    q = tuple(reversed(q))
                f = bm_low.faces.new(q); f.material_index = 0; f.smooth = True
        p_rim_3d = [_pod_pt(xx, zz, -0.0065, x_push=0.0065) for xx, zz in p_2d]
        CP.add_tube_along_curve(bm_low, p_rim_3d, 0.0118, segs=6, mat_idx=1, cap_ends=False, aspect=(0.95, 1.38))

        # High-detail silver eyebrow strip & smooth 24-seg OEM circular fog lamp on `FogPod_Optics`
        # (Uses reflector/lens/alloy/trim_black ONLY -> crisp on LOD0/1, dropped cleanly on LOD2!)
        strip_pts = [
            _pod_pt(sx_f * (0.532 + 0.242 * (k / 6.0)), 0.398 + 0.022 * (k / 6.0), 0.003, x_push=0.002)
            for k in range(7)
        ]
        CP.add_tube_along_curve(bm_fog, strip_pts, 0.0040, segs=6, mat_idx=1, cap_ends=True, aspect=(0.65, 1.35))

        fcx, fcz = sx_f * 0.674, 0.336
        fy_face = lower_body_y(fcx, fcz) + 0.002
        yaw = sx_f * math.radians(17.0)
        n_fwd = Vector((math.sin(yaw), -math.cos(yaw), 0.0)).normalized()
        u_lat = Vector((math.cos(yaw),  math.sin(yaw), 0.0)).normalized()
        u_up = Vector((0.0, 0.0, 1.0))
        c_fog = Vector((fcx, fy_face, fcz))
        n_seg = 24
        for r_a, d_a, r_b, d_b, mi in (
            (0.044,  0.030, 0.036,  0.000, 0),  # deep dark matte fog-cup barrel anchored into back wall
            (0.036,  0.000, 0.033, -0.004, 1),  # crisp machined satin-silver outer chamfer
            (0.033, -0.004, 0.028, -0.003, 1),  # smooth silver bezel front crown
            (0.028, -0.003, 0.026,  0.004, 1),  # silver inner lip drop
            (0.026,  0.004, 0.014,  0.018, 3),  # deep concave chrome parabolic reflector dish
        ):
            r0 = [c_fog - n_fwd * d_a + u_lat * (r_a * math.cos(2 * math.pi * k / n_seg)) + u_up * (r_a * math.sin(2 * math.pi * k / n_seg)) for k in range(n_seg)]
            r1 = [c_fog - n_fwd * d_b + u_lat * (r_b * math.cos(2 * math.pi * k / n_seg)) + u_up * (r_b * math.sin(2 * math.pi * k / n_seg)) for k in range(n_seg)]
            v0 = [bm_fog.verts.new(p) for p in r0]
            v1 = [bm_fog.verts.new(p) for p in r1]
            for k in range(n_seg):
                k2 = (k + 1) % n_seg
                f = bm_fog.faces.new((v0[k], v0[k2], v1[k2], v1[k]))
                f.material_index = mi; f.smooth = True
        # Polished chrome center bulb dome (`VehicleLampReflector`) + clear domed fog glass lens (`VehicleHeadlampLens`)
        v_bc = bm_fog.verts.new(c_fog - n_fwd * 0.010)
        v_br = [bm_fog.verts.new(c_fog - n_fwd * 0.018 + u_lat * (0.014 * math.cos(2 * math.pi * k / n_seg)) + u_up * (0.014 * math.sin(2 * math.pi * k / n_seg))) for k in range(n_seg)]
        for k in range(n_seg):
            k2 = (k + 1) % n_seg
            f = bm_fog.faces.new((v_br[k], v_br[k2], v_bc))
            f.material_index = 3; f.smooth = True
        v_fc = bm_fog.verts.new(c_fog + n_fwd * 0.004)
        v_fl = [bm_fog.verts.new(c_fog + n_fwd * 0.000 + u_lat * (0.027 * math.cos(2 * math.pi * k / n_seg)) + u_up * (0.027 * math.sin(2 * math.pi * k / n_seg))) for k in range(n_seg)]
        for k in range(n_seg):
            k2 = (k + 1) % n_seg
            f = bm_fog.faces.new((v_fl[k], v_fl[k2], v_fc))
            f.material_index = 2; f.smooth = True

    bmesh.ops.remove_doubles(bm_low, verts=bm_low.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_low, faces=bm_low.faces)
    CP.create_mesh_obj('Intake_Lower_Housing', bm_low, [mats['void'], mats['trim_black']], smooth_angle_deg=36.0)
    bmesh.ops.remove_doubles(bm_fog, verts=bm_fog.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_fog, faces=bm_fog.faces)
    CP.create_mesh_obj('FogPod_Optics', bm_fog, [mats['trim_black'], mats['alloy'], mats['head_lens'], mats['reflector']], smooth_angle_deg=42.0)

    # ---- C. Matte-Charcoal Lower Front Bumper Cladding + Brushed Satin-Silver Front Skid Plate (`BumperFront`, LOD0/1/2!) ----
    bm_bf = bmesh.new()
    # Mats: 0=VehicleTrimBlack (matte-charcoal full-width lower front bumper apron wrapping cleanly to front flares),
    #       1=VehicleAlloy (bold brushed satin-silver central front crossover skid plate!)
    n_x = 40
    bf_rings = []
    for i in range(n_x + 1):
        u = -1.0 + 2.0 * (i / n_x)
        xx = u * 0.822
        ax = abs(xx)
        y_top = lower_body_y(xx, 0.274)
        y_bot = lower_body_y(xx, 0.205)
        corner_t = max(0.0, (ax - 0.56) / (0.822 - 0.56))
        end_tuck = max(0.0, (ax - 0.74) / (0.822 - 0.74))
        z_hi = 0.278 + 0.012 * (corner_t ** 1.3)
        z_lo = 0.198 + 0.016 * (corner_t ** 1.3)
        proud = 0.014 - 0.006 * corner_t - 0.012 * (end_tuck ** 1.6)
        bf_rings.append([
            Vector((xx, y_top + 0.025, z_hi + 0.004)),
            Vector((xx, y_top - proud, z_hi)),
            Vector((xx, y_bot - proud - 0.007 * (1.0 - end_tuck), z_lo + 0.016)),
            Vector((xx, y_bot - proud + 0.002, z_lo)),
            Vector((xx, y_bot + 0.115, z_lo + 0.004)),
        ])
    CP.add_loft(bm_bf, bf_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)

    # Bold Brushed Satin-Silver Central Crossover Skid Plate (`|x| <= 0.505, z = 0.196..0.274` — clearly proud of green chin lip!)
    n_sk = 28
    sk_rings = []
    for i in range(n_sk + 1):
        u = -1.0 + 2.0 * (i / n_sk)
        xx = u * 0.505
        ax = abs(xx)
        edge_t = max(0.0, (ax - 0.38) / 0.125)
        z_hi = 0.274 - 0.036 * (edge_t ** 1.25)
        z_lo = 0.196 + 0.004 * edge_t
        y_top = lower_body_y(xx, z_hi)
        y_bot = lower_body_y(xx, z_lo)
        rib = 0.0035 * (math.exp(-((ax - 0.20) / 0.028) ** 2))
        sk_rings.append([
            Vector((xx, y_top + 0.006,          z_hi + 0.003)),
            Vector((xx, y_top - 0.023 - rib,    z_hi)),
            Vector((xx, y_bot - 0.029 - rib,    z_lo + 0.018)),
            Vector((xx, y_bot - 0.022,          z_lo)),
            Vector((xx, y_bot + 0.095,          z_lo + 0.002)),
        ])
    CP.add_loft(bm_bf, sk_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=True)
    bmesh.ops.remove_doubles(bm_bf, verts=bm_bf.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_bf, faces=bm_bf.faces)
    CP.create_mesh_obj('BumperFront', bm_bf, [mats['trim_black'], mats['alloy']], smooth_angle_deg=34.0)

    # ---- D. 9-Point Seated `PlateFront` on Solid Green Bumper Bridge (ALL 4 corners 100% proud, ZERO clipping!) ----
    pf = bpy.data.objects.get('PlateFront')
    if pf is not None:
        bpy.context.view_layer.update()
        pbb = [pf.matrix_world @ Vector(c) for c in pf.bound_box]
        cur_cz = 0.5 * (min(p.z for p in pbb) + max(p.z for p in pbb))
        target_cz = 0.484
        dz_p = target_cz - cur_cz
        min_by = 1e9
        for xs in (-0.14, 0.0, 0.14):
            for zs in (target_cz - 0.068, target_cz, target_cz + 0.068):
                h_s, _, _, _ = body_bvh.ray_cast(Vector((xs, -3.5, zs)), Vector((0, 1, 0)), 2.5)
                if h_s is not None and h_s.y < min_by:
                    min_by = h_s.y
        h_c, _, _, _ = body_bvh.ray_cast(Vector((0.0, -3.5, target_cz)), Vector((0, 1, 0)), 2.5)
        y_center = h_c.y if h_c is not None else -2.016
        target_y = max(y_center - 0.0072, min(y_center - 0.00355, (min_by - 0.00355) if min_by < 1e8 else -2.022))
        mw = pf.matrix_world.copy()
        mw.translation.z += dz_p
        mw.translation.y = target_y
        pf.matrix_world = mw
        bpy.context.view_layer.update()
        pbb2 = [pf.matrix_world @ Vector(c) for c in pf.bound_box]
        px0, px1 = min(p.x for p in pbb2), max(p.x for p in pbb2)
        pz0, pz1 = min(p.z for p in pbb2), max(p.z for p in pbb2)
        py_b = max(p.y for p in pbb2)
        CP.build_mitered_plate_frame('PlateFront_Frame', px0, px1, pz0, pz1, py_b + 0.002, -1.0, mats['trim_black'], fw=0.0068, depth=0.0058)


# ---------------------------------------------------------------------------
# 4. Crossover Rear Fascia: Compact Body-Color Roof-Edge Spoiler + Rear-Glass
#    Side Winglets (`HatchSpoiler`), Satin-Silver Diamond Crest, Arched Matte-
#    Charcoal Rear Bumper Cladding (`Plate_Rear_Housing`), Brushed Satin-Silver
#    Rear Skid Plate (`Diffuser_Face_Housing`) & Subtle Tucked Single Exhaust
# ---------------------------------------------------------------------------

def build_cross_rear_spoiler(trunk_pivot, body_bvh, mats):
    CP.remove_by_prefix(('Spoiler', 'HatchSpoiler', 'Lamp_CHMSL'))
    rw = bpy.data.objects.get('RearWindow')
    tskin = bpy.data.objects.get('TrunkSkin')
    tbvh = build_body_bvh([o for o in (tskin, rw) if o is not None])

    def _roof_edge(x):
        h, _, _, _ = body_bvh.ray_cast(Vector((x, 1.41, 2.2)), Vector((0, 0, -1)), 1.5)
        rz = h.z if h is not None else (1.428 - 0.08 * x * x)
        return rz

    # Compact sleek body-color roof-edge hatch overhang spoiler (`HatchSpoiler` — LOD0/1/2!) +
    # matte-charcoal vertical side rear-glass aero-winglets (signature crossover detail from `ref_compacthatchcross_rear34.jpg`!)
    bm_sp = bmesh.new()
    # Mats: 0=VehiclePaint (body-color upper hatch spoiler shell), 1=VehicleTrimBlack (matte underside + side rear-glass winglets!)
    n_x = 16
    sp_rings = []
    for i in range(n_x + 1):
        u = -1.0 + 2.0 * (i / n_x)
        xx = u * 0.615
        rz = _roof_edge(xx)
        drop_x = 0.022 * (u * u)
        y_le = 1.402 + 0.048 * (u * u)
        y_te = 1.568 - 0.018 * (u * u)
        z_top = rz + 0.014 - drop_x
        z_te = rz - 0.004 - drop_x
        z_bot = rz - 0.026 - drop_x
        sp_rings.append([
            Vector((xx, y_le,        z_top - 0.012)),
            Vector((xx, y_le + 0.03, z_top)),
            Vector((xx, y_te,        z_te + 0.005)),
            Vector((xx, y_te + 0.006,z_te - 0.004)),
            Vector((xx, y_le + 0.04, z_bot)),
        ])
    v_sp = [[bm_sp.verts.new(p) for p in r] for r in sp_rings]
    n_p = len(v_sp[0])
    for i in range(len(v_sp) - 1):
        ra, rb = v_sp[i], v_sp[i + 1]
        for j in range(n_p):
            j2 = (j + 1) % n_p
            f = bm_sp.faces.new((ra[j], ra[j2], rb[j2], rb[j]))
            # Upper roof-edge surface is body-color forest-sage green (`0`), tucked underside is matte charcoal (`1`)!
            f.material_index = 1 if j in (3, 4) else 0
            f.smooth = True
    bm_sp.faces.new(list(reversed(v_sp[0]))).material_index = 1
    bm_sp.faces.new(v_sp[-1]).material_index = 1

    # Sleek matte-charcoal side rear-glass aero winglets hugging RearWindow corners tightly (`ref_compacthatchcross_rear34.jpg`!)
    for sx in (1.0, -1.0):
        w_rings = []
        for k in range(5):
            t = k / 4.0
            zz = 1.375 - 0.235 * t
            yy_glass = 1.518 + 0.215 * t
            xx_in = sx * (0.592 + 0.046 * t)
            xx_out = sx * (0.616 + 0.056 * t)
            ext = 0.015 * (1.0 - 0.65 * t)
            ring = [
                Vector((xx_in,  yy_glass - 0.012, zz)),
                Vector((xx_out, yy_glass - 0.010, zz)),
                Vector((xx_out, yy_glass + ext,   zz)),
                Vector((xx_in,  yy_glass + ext * 0.72, zz)),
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

    # Hooded single ruby-red LED `Lamp_CHMSL`: matte-charcoal bezel shields top/bottom/sides/front so ONLY
    # the crisp rear-facing (+Y) optical strip emits aft (ZERO downward reflection on RearWindow on LOD0/1/2!)
    bm_ch = bmesh.new()
    rz0 = _roof_edge(0.0)
    z_c = rz0 - 0.015
    y_c = 1.558
    ch_rings = []
    for xx in (-0.145, 0.0, 0.145):
        ch_rings.append([
            Vector((xx, y_c - 0.018, z_c + 0.007)),
            Vector((xx, y_c + 0.005, z_c + 0.0045)),
            Vector((xx, y_c + 0.005, z_c - 0.0045)),
            Vector((xx, y_c - 0.018, z_c - 0.007)),
        ])
    v_ch = [[bm_ch.verts.new(p) for p in r] for r in ch_rings]
    for i in range(len(v_ch) - 1):
        ra, rb = v_ch[i], v_ch[i + 1]
        for j in range(4):
            j2 = (j + 1) % 4
            f = bm_ch.faces.new((ra[j], ra[j2], rb[j2], rb[j]))
            # ONLY face j==1 (aft-facing +Y vertical optical strip!) emits ruby red; top/bottom/front are matte charcoal!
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


def build_cross_rear_fascia(body_bvh, trunk_pivot, mats):
    CP.remove_by_prefix((
        'DiffuserStep', 'Diffuser_Face_Housing', 'RearDiffuser_Assembly',
        'SportDiffuser', 'SportExhaust', 'Exhaust_L_Tip', 'Exhaust_R_Tip',
        'SkidPlateRear', 'Badge_1_Ring', 'Badge_1_Chrome', 'GateCrease_',
        'BumperCrease_', 'Trunk_EmblemAndTrim', 'PlateRear_Frame',
        'PlateRear_Lamps', 'RearReflector_',
    ))

    def rear_y(x, z):
        h, _, _, _ = body_bvh.ray_cast(Vector((x, 3.5, z)), Vector((0, -1, 0)), 2.5)
        if h is not None:
            return h.y
        return 2.020 - 0.24 * (x * x)

    def smooth_bumper_y(x, z):
        y1 = 0.5 * (rear_y(0.38, z) + rear_y(-0.38, z))
        y2 = 0.5 * (rear_y(0.64, z) + rear_y(-0.64, z))
        c_quad = max(0.0, (y1 - y2) / (0.64 * 0.64 - 0.38 * 0.38))
        y0 = y1 + c_quad * (0.38 * 0.38)
        return y0 - c_quad * (x * x)

    # ---- A. Continuous Wrap-Around Matte-Charcoal Crossover Rear Bumper Cladding (`Plate_Rear_Housing`, LOD0/1/2!) ----
    #    Matches `ref_compacthatchcross_rear34.jpg`: arched matte-charcoal bumper cladding arching over rear plate
    #    AND wrapping continuously around BOTH lower rear bumper quarters (`y = 1.98 -> 1.75`) seamlessly into `ArchCladding_R`!
    prh = bpy.data.objects.get('Plate_Rear_Housing')
    if prh is not None:
        CP.remove_obj(prh)

    bm_ph = bmesh.new()
    # Mats: 0=VehicleTrimBlack (matte-charcoal crossover rear bumper cladding)
    # Build continuous polar wrap from left wheel-arch trailing edge (`-98 deg`) across center rear (`0 deg`) to right (`+98 deg`)!
    def _rear_wrap_pt(ang_deg, z):
        th = math.radians(ang_deg)
        sx_a = 1.0 if ang_deg >= 0.0 else -1.0
        if abs(ang_deg) <= 62.0:
            # Rear bumper face
            xx = 0.822 * math.sin(th) / math.sin(math.radians(62.0))
            yy = smooth_bumper_y(xx, z)
            n = Vector((0.45 * math.sin(th), math.cos(th), 0.0)).normalized()
            return Vector((xx, yy, z)), n
        # Side quarter wrap sweeping continuously forward into `ArchCladding_R` trailing edge (`y = 1.745`)!
        t_side = (abs(ang_deg) - 62.0) / 36.0  # 0 at rear corner -> 1 at rear wheel arch edge!
        y_c = smooth_bumper_y(0.822, z)
        yy = y_c - (y_c - 1.742) * t_side
        h_s, _, _, _ = body_bvh.ray_cast(Vector((sx_a * 2.0, yy, max(0.32, z))), Vector((-sx_a, 0, 0)), 3.0)
        xx = sx_a * (abs(h_s.x) if (h_s is not None and abs(h_s.x) > 0.78) else (0.822 + 0.068 * (t_side ** 0.75)))
        n = Vector((sx_a * (0.55 + 0.45 * t_side), (1.0 - t_side) * 0.55, 0.0)).normalized()
        return Vector((xx, yy, z)), n

    angs_p = [-98.0 + 196.0 * (i / 28.0) for i in range(29)]
    nz_p = 5
    ph_front, ph_back = [], []
    for iz in range(nz_p + 1):
        vz = iz / nz_p
        rf, rb = [], []
        for ang in angs_p:
            a_abs = abs(ang)
            if a_abs <= 62.0:
                ax_n = min(1.0, abs(math.sin(math.radians(a_abs))) / math.sin(math.radians(62.0)))
                arch_t = max(0.0, (ax_n - 0.44) / 0.56)
                s_arch = arch_t * arch_t * (3.0 - 2.0 * arch_t)
                z_hi = 0.674 - 0.218 * s_arch
                z_lo = 0.355 - 0.035 * s_arch
            else:
                t_s = (a_abs - 62.0) / 36.0
                z_hi = 0.456 - 0.048 * t_s
                z_lo = 0.320 - 0.022 * t_s
            zz = z_lo + (z_hi - z_lo) * vz
            pt, nrm = _rear_wrap_pt(ang, zz)
            top_bev = 0.0110 * max(0.0, (vz - 0.84) / 0.16)
            in_bay_x = max(0.0, min(1.0, (0.28 - abs(pt.x)) / 0.05)) if a_abs < 32.0 else 0.0
            in_bay_z = max(0.0, min(1.0, (zz - 0.485) / 0.04)) * max(0.0, min(1.0, (0.652 - zz) / 0.04))
            bay_rec = 0.0045 * in_bay_x * in_bay_z
            proud = 0.0145 - top_bev - bay_rec
            rf.append(bm_ph.verts.new(pt + nrm * proud))
            rb.append(bm_ph.verts.new(pt - nrm * 0.022))
        ph_front.append(rf)
        ph_back.append(rb)
    nx_p = len(angs_p) - 1
    for iz in range(nz_p):
        for ix in range(nx_p):
            f = bm_ph.faces.new((ph_front[iz][ix], ph_front[iz][ix + 1], ph_front[iz + 1][ix + 1], ph_front[iz + 1][ix]))
            f.material_index = 0; f.smooth = True
    for ix in range(nx_p):
        for r_f, r_b, rev in ((ph_front[0], ph_back[0], True), (ph_front[-1], ph_back[-1], False)):
            q = (r_f[ix], r_f[ix + 1], r_b[ix + 1], r_b[ix])
            if rev:
                q = tuple(reversed(q))
            f = bm_ph.faces.new(q); f.material_index = 0; f.smooth = False
    for iz in range(nz_p):
        for col_f, col_b, rev in (
            ([ph_front[k][0] for k in range(nz_p + 1)], [ph_back[k][0] for k in range(nz_p + 1)], False),
            ([ph_front[k][-1] for k in range(nz_p + 1)], [ph_back[k][-1] for k in range(nz_p + 1)], True),
        ):
            q = (col_f[iz], col_f[iz + 1], col_b[iz + 1], col_b[iz])
            if rev:
                q = tuple(reversed(q))
            f = bm_ph.faces.new(q); f.material_index = 0; f.smooth = False
    bmesh.ops.remove_doubles(bm_ph, verts=bm_ph.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_ph, faces=bm_ph.faces)
    prh_new = CP.create_mesh_obj('Plate_Rear_Housing', bm_ph, [mats['trim_black']], smooth_angle_deg=35.0)
    prh_bvh = build_body_bvh([prh_new])

    # ---- B. Taut Brushed Satin-Silver Rear Skid Plate with 3 Crisp Vertical Bash-Plate Ribs (`Diffuser_Face_Housing`, LOD0/1/2!) ----
    #    Uses exact clean C2 horizontal curve (`y_skid(x) = y_c0 - 0.140 * x^2`) -> ZERO center dent/ripple!
    bm_d = bmesh.new()
    # Mats: 0=VehicleTrimBlack (matte-charcoal outer lower rear valance cheeks),
    #       1=VehicleAlloy (bold taut brushed satin-silver crossover rear skid plate + 3 crisp bash-plate ribs!)
    y_c0_skid = smooth_bumper_y(0.0, 0.36)
    def _skid_y(x):
        # Match Plate_Rear_Housing's smooth rear bumper curve cleanly across `|x|<=0.50` -> ZERO top shoulder notch!
        return y_c0_skid - 0.112 * (x * x)

    n_x = 40
    val_rings = []
    for i in range(n_x + 1):
        u = -1.0 + 2.0 * (i / n_x)
        xx = u * 0.790
        ax = abs(xx)
        outer_t = max(0.0, (ax - 0.56) / 0.230)
        z_hi = 0.376 + 0.012 * (outer_t ** 1.3)
        z_lo = 0.246 + 0.056 * (outer_t ** 1.35)
        y_ref = _skid_y(xx)
        val_rings.append([
            Vector((xx, y_ref - 0.024, z_hi + 0.008)),
            Vector((xx, y_ref + 0.015, z_hi)),
            Vector((xx, y_ref + 0.006, z_lo + 0.022)),
            Vector((xx, y_ref - 0.016, z_lo)),
            Vector((xx, y_ref - 0.125, z_lo + 0.004)),
        ])
    CP.add_loft(bm_d, val_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)

    # Taut, flat-faced brushed satin-silver central rear bash plate (`|x| <= 0.495, z = 0.256..0.382`) —
    # smooth gentle trapezoid with ZERO shoulder notch and ZERO center ripple!
    n_sk = 28
    rsk_rings = []
    for i in range(n_sk + 1):
        u = -1.0 + 2.0 * (i / n_sk)
        xx = u * 0.495
        ax = abs(xx)
        t_w = ax / 0.495
        z_hi = 0.382 - 0.028 * (t_w ** 2.6)
        z_lo = 0.256 + 0.006 * (t_w ** 2.0)
        y_ref = _skid_y(xx)
        rsk_rings.append([
            Vector((xx, y_ref + 0.008, z_hi + 0.004)),
            Vector((xx, y_ref + 0.032, z_hi)),
            Vector((xx, y_ref + 0.028, z_lo + 0.018)),
            Vector((xx, y_ref + 0.002, z_lo)),
            Vector((xx, y_ref - 0.105, z_lo + 0.004)),
        ])
    CP.add_loft(bm_d, rsk_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=False)

    # 3 crisp sharp-beveled vertical OEM bash-plate strakes/ribs (`x = -0.22, 0.0, +0.22`, matching `#64` rear 3/4!)
    for rx in (-0.220, 0.0, 0.220):
        rib_rings = []
        for kz in range(4):
            tz = kz / 3.0
            zz = 0.270 + (0.372 - 0.270) * tz
            yy_base = _skid_y(rx) + 0.028 + 0.004 * tz
            h_pro = 0.0065 if (0 < kz < 3) else 0.0010
            hw_b, hw_t = 0.022, 0.014
            rib_rings.append([
                Vector((rx - hw_b, yy_base - 0.002, zz)),
                Vector((rx - hw_t, yy_base + h_pro, zz)),
                Vector((rx + hw_t, yy_base + h_pro, zz)),
                Vector((rx + hw_b, yy_base - 0.002, zz)),
            ])
        CP.add_loft(bm_d, rib_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=False)

    bmesh.ops.remove_doubles(bm_d, verts=bm_d.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_d, faces=bm_d.faces)
    CP.create_mesh_obj('Diffuser_Face_Housing', bm_d, [mats['trim_black'], mats['alloy']], smooth_angle_deg=26.0)

    # ---- C. Modest Tucked Single Crossover Steel/Chrome Exhaust Tip (`Exhaust_L_Tip` — LOD0/1/2!) ----
    bm_e = bmesh.new()
    cx_e, cz_e = 0.445, 0.228
    y_e = _skid_y(cx_e) - 0.032
    r_out, r_in = 0.0255, 0.0215
    n_seg = 18
    stations = [
        (r_out - 0.002, y_e - 0.090, 2),
        (r_out,         y_e - 0.004, 0),
        (r_out - 0.001, y_e + 0.002, 0),
        (r_in,          y_e - 0.001, 0),
        (r_in - 0.001,  y_e - 0.065, 1),
    ]
    r_vs = []
    for rr, yy_b, _ in stations:
        r_vs.append([bm_e.verts.new((cx_e + rr * math.cos(2 * math.pi * k / n_seg), yy_b, cz_e + rr * math.sin(2 * math.pi * k / n_seg))) for k in range(n_seg)])
    for s_i in range(len(r_vs) - 1):
        ra, rb = r_vs[s_i], r_vs[s_i + 1]
        mi = stations[s_i + 1][2]
        for k in range(n_seg):
            k2 = (k + 1) % n_seg
            f = bm_e.faces.new((ra[k], ra[k2], rb[k2], rb[k]))
            f.material_index = mi; f.smooth = True
    vc = bm_e.verts.new((cx_e, y_e - 0.066, cz_e))
    for k in range(n_seg):
        k2 = (k + 1) % n_seg
        f = bm_e.faces.new((r_vs[-1][k2], r_vs[-1][k], vc))
        f.material_index = 1; f.smooth = False
    bmesh.ops.remove_doubles(bm_e, verts=bm_e.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm_e, faces=bm_e.faces)
    CP.create_mesh_obj('Exhaust_L_Tip', bm_e, [mats['steel'], mats['void'], mats['metal_dark']], smooth_angle_deg=42.0)

    # ---- D. Crisp Flush-Proud Ruby Rear Bumper Reflectors (`RearReflector_L/R`, raycast onto `Plate_Rear_Housing`!) ----
    for side, sx in (('L', 1.0), ('R', -1.0)):
        bm_r = bmesh.new()
        rcz = 0.422
        rh = 0.0125
        core_rings, lens_rings, b_rings = [], [], []
        for k in range(9):
            u = k / 8.0
            ax = 0.560 + (0.735 - 0.560) * u
            xx = sx * ax
            h_prh, n_prh, _, _ = prh_bvh.ray_cast(Vector((xx, 3.5, rcz)), Vector((0, -1, 0)), 2.5)
            if h_prh is not None:
                base_p = h_prh
                n_out = n_prh.normalized() if (n_prh is not None and n_prh.length > 1e-4) else Vector((sx * 0.25, 0.97, 0.0)).normalized()
                if n_out.y < 0:
                    n_out = -n_out
            else:
                base_p = Vector((xx, smooth_bumper_y(xx, rcz) + 0.015, rcz))
                n_out = Vector((sx * 0.25, 0.97, 0.0)).normalized()
            taper = 1.0 - 0.22 * (abs(2.0 * u - 1.0) ** 2)
            core_rings.append([
                base_p + n_out * 0.0010 + Vector((0, 0,  rh * 0.72 * taper)),
                base_p + n_out * 0.0046 + Vector((0, 0,  rh * 0.64 * taper)),
                base_p + n_out * 0.0046 + Vector((0, 0, -rh * 0.64 * taper)),
                base_p + n_out * 0.0010 + Vector((0, 0, -rh * 0.72 * taper)),
            ])
            lens_rings.append([
                base_p + n_out * 0.0020 + Vector((0, 0,  rh * 0.92 * taper)),
                base_p + n_out * 0.0068 + Vector((0, 0,  rh * 0.80 * taper)),
                base_p + n_out * 0.0068 + Vector((0, 0, -rh * 0.80 * taper)),
                base_p + n_out * 0.0020 + Vector((0, 0, -rh * 0.92 * taper)),
            ])
            b_rings.append([
                base_p - n_out * 0.0040 + Vector((0, 0,  (rh + 0.0032) * taper)),
                base_p + n_out * 0.0036 + Vector((0, 0,  (rh + 0.0032) * taper)),
                base_p + n_out * 0.0036 + Vector((0, 0, -(rh + 0.0032) * taper)),
                base_p - n_out * 0.0040 + Vector((0, 0, -(rh + 0.0032) * taper)),
            ])
        CP.add_loft(bm_r, core_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        CP.add_loft(bm_r, lens_rings, mat_idx=1, cap_start=True, cap_end=True, smooth=True)
        CP.add_loft(bm_r, b_rings, mat_idx=2, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm_r, verts=bm_r.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_r, faces=bm_r.faces)
        CP.create_mesh_obj(f'RearReflector_{side}', bm_r, [mats['tail_emit'], mats['tail_lens'], mats['trim_black']], smooth_angle_deg=38.0)

    # ---- E. Solid 4-Faceted Brushed Satin-Silver 3D Diamond Tailgate Crest (`Trunk_EmblemAndTrim`!) ----
    #    Two-point tangent sampling (`h_top`, `h_bot`) guarantees ALL 4 crisp facets stand 100% proud & parallel to TrunkSkin!
    tskin = bpy.data.objects.get('TrunkSkin')
    tbvh = build_body_bvh([tskin]) if tskin is not None else body_bvh
    ez = 0.908
    h_e, _, _, _ = tbvh.ray_cast(Vector((0.0, 3.5, ez)), Vector((0, -1, 0)), 2.5)
    h_top, _, _, _ = tbvh.ray_cast(Vector((0.0, 3.5, ez + 0.042)), Vector((0, -1, 0)), 2.5)
    h_bot, _, _, _ = tbvh.ray_cast(Vector((0.0, 3.5, ez - 0.042)), Vector((0, -1, 0)), 2.5)
    ux_t = Vector((1.0, 0.0, 0.0))
    if h_top is not None and h_bot is not None and (h_top - h_bot).length > 1e-4:
        uz_t = (h_top - h_bot).normalized()
        n_e = ux_t.cross(uz_t).normalized()
        if n_e.y < 0:
            n_e = -n_e
        p_mid = 0.5 * (h_top + h_bot)
        c_te = Vector((0.0, max(h_e.y if h_e is not None else p_mid.y, p_mid.y), ez)) + n_e * 0.0022
    else:
        n_e = Vector((0.0, 0.94, 0.34)).normalized()
        uz_t = n_e.cross(ux_t).normalized()
        if uz_t.z < 0:
            uz_t = -uz_t
        c_te = Vector((0.0, 1.998, ez))
    rx_r, rz_r = 0.030, 0.042
    d4_r = [(0.0, rz_r), (rx_r, 0.0), (0.0, -rz_r), (-rx_r, 0.0)]
    bm_tr = bmesh.new()
    bk_rb = [c_te + ux_t * (px * 1.06) + uz_t * (pz * 1.06) - n_e * 0.0032 for px, pz in d4_r]
    bk_rf = [c_te + ux_t * (px * 1.02) + uz_t * (pz * 1.02) + n_e * 0.0014 for px, pz in d4_r]
    CP.add_loft(bm_tr, [bk_rb, bk_rf], mat_idx=0, cap_start=False, cap_end=False, smooth=False)
    rb_0 = [bm_tr.verts.new(c_te + ux_t * (px * 1.00) + uz_t * (pz * 1.00) + n_e * 0.0014) for px, pz in d4_r]
    rb_1 = [bm_tr.verts.new(c_te + ux_t * (px * 0.80) + uz_t * (pz * 0.80) + n_e * 0.0046) for px, pz in d4_r]
    v_apex_r = bm_tr.verts.new(c_te + n_e * 0.0064)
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

    # Tuck thin-Z Badge_1 deep forward inside TrunkSkin
    b1 = bpy.data.objects.get('Badge_1')
    if b1 is not None:
        mw_b1 = b1.matrix_world.copy()
        mw_b1.translation.y -= 0.095
        b1.matrix_world = mw_b1
        for p in b1.data.polygons:
            p.use_smooth = False

    # ---- F. Seat `PlateRear` Exact 3.55 mm Proud on `Plate_Rear_Housing` + Mitered Frame & Overhead Lamps ----
    pr = bpy.data.objects.get('PlateRear')
    if pr is not None:
        bpy.context.view_layer.update()
        rbb = [pr.matrix_world @ Vector(c) for c in pr.bound_box]
        rz_c = 0.5 * (min(p.z for p in rbb) + max(p.z for p in rbb))
        target_rz = 0.574
        dz_r = target_rz - rz_c
        h_pr, _, _, _ = prh_bvh.ray_cast(Vector((0.0, 3.5, target_rz)), Vector((0, -1, 0)), 2.5)
        y_pr = h_pr.y if h_pr is not None else 2.022
        y_back_cur = min(p.y for p in rbb)
        mw_r = pr.matrix_world.copy()
        mw_r.translation.z += dz_r
        mw_r.translation.y += (y_pr + 0.00355) - y_back_cur
        pr.matrix_world = mw_r
        bpy.context.view_layer.update()
        rbb2 = [pr.matrix_world @ Vector(c) for c in pr.bound_box]
        rx0, rx1 = min(p.x for p in rbb2), max(p.x for p in rbb2)
        rz0, rz1 = min(p.z for p in rbb2), max(p.z for p in rbb2)
        ry_b = min(p.y for p in rbb2)
        CP.build_mitered_plate_frame('PlateRear_Frame', rx0, rx1, rz0, rz1, ry_b - 0.002, +1.0, mats['trim_black'], fw=0.0068, depth=0.0056)
        # Twin discreet overhead license-plate lamps tucked above frame
        bm_pl = bmesh.new()
        for lx in (-0.068, 0.068):
            l_rings = [
                [Vector((lx - 0.015, ry_b - 0.002, rz1 + 0.007)), Vector((lx - 0.015, ry_b + 0.009, rz1 + 0.007)),
                 Vector((lx - 0.015, ry_b + 0.009, rz1 + 0.014)), Vector((lx - 0.015, ry_b - 0.002, rz1 + 0.014))],
                [Vector((lx + 0.015, ry_b - 0.002, rz1 + 0.007)), Vector((lx + 0.015, ry_b + 0.009, rz1 + 0.007)),
                 Vector((lx + 0.015, ry_b + 0.009, rz1 + 0.014)), Vector((lx + 0.015, ry_b - 0.002, rz1 + 0.014))],
            ]
            CP.add_loft(bm_pl, l_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=False)
        bmesh.ops.recalc_face_normals(bm_pl, faces=bm_pl.faces)
        CP.create_mesh_obj('PlateRear_Lamps', bm_pl, [mats['trim_black']], smooth_angle_deg=35.0)


# ---------------------------------------------------------------------------
# 5. Class-A Crossover Body Field, Unified Wrap-Around Ruby Taillight System,
#    Lower Front Recess, GapFlange Guard & Fairing
# ---------------------------------------------------------------------------

def resculpt_and_fair_cross_body(mats):
    body = bpy.data.objects.get('Body')
    gf = bpy.data.objects.get('GapFlange')
    doors = [bpy.data.objects.get(n) for n in ('Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR')]
    lids = [bpy.data.objects.get(n) for n in ('HoodSkin', 'TrunkSkin')]

    # Remove unneeded baseline decorative crease strips & sensor discs BEFORE sculpting
    CP.remove_by_prefix(('BumperCrease_', 'GateCrease_', 'ParkSensor', 'FuelFlap_', 'ArchCladdingEdge'))

    # Sculpt every exterior body/door/glass/lamp mesh coherently with hatchback Class-A body field
    skip_prefixes = (
        'Wheel_', 'Seat', 'Dash', 'Console', 'Steering', 'Pedal', 'Floor',
        'Engine', 'Fan_', 'Cabin_', 'DoorCard_', 'Screen_', 'Badge_',
        'PlateFront', 'PlateRear', 'Arch_F_', 'Arch_R_', 'Wiper', 'RearWiper',
        'RoofRail_', 'SkidPlate', 'Spoiler', 'DiffuserStep',
    )
    sculpt_targets = []
    for o in bpy.data.objects:
        if o.type == 'MESH' and not o.name.startswith(skip_prefixes):
            sculpt_targets.append(o)

    n_sculpt = CP.sculpt_hatch_class_a_body_field(
        sculpt_targets, arch_flare_gain=1.06, rear_tuck=0.022, roof_crown=0.011
    )
    print(f'CLASS_A_HATCH_CROSS_SCULPT: sculpted {n_sculpt:,} exterior vertices across {len(sculpt_targets)} meshes')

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

    # Push inner backing poke-through verts safely inboard on Body & doors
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

    # Push front-bay & rear-cheek Body VehicleInterior backing verts safely inboard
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

    # ---- UNIFIED SEAMLESS WRAP-AROUND RUBY CROSSOVER TAILLIGHT SYSTEM (PROVEN #62 DESIGN, LOD0/1/2!) ----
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
        y_slope = 0.312 - 0.44 * max(0.0, z - 0.84)
        return Vector((sx * (0.715 - 0.025 * v + 0.160 * math.sin(th)), 1.660 + y_slope * math.cos(th), z)), d

    for side, sx in (('L', 1.0), ('R', -1.0)):
        nu, nv = 20, 7
        surf_p, surf_n = [], []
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

        for iv in range(nv + 1):
            v = iv / nv
            x_min_seam = 0.720 - 0.028 * v
            surf_p[0][iv].x = sx * max(abs(surf_p[0][iv].x), x_min_seam)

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
            for iv in range(1, nv):
                surf_p[0][iv] = (tp[0][iv - 1] + tp[0][iv] * 2.0 + tp[0][iv + 1]) * 0.25
                surf_n[0][iv] = (tn[0][iv - 1] + tn[0][iv] * 2.0 + tn[0][iv + 1]).normalized()

        # 1) Watertight dark optical housing (`Lamp_Tail_L/R_Housing`) — clean gasket rim framing Body cutout
        bm_h = bmesh.new()
        h_front, h_back = [], []
        for iu in range(nu + 1):
            rf, rb = [], []
            for iv in range(nv + 1):
                p, n = surf_p[iu][iv].copy(), surf_n[iu][iv]
                if iv == 0:
                    p.z -= 0.006
                elif iv == nv:
                    p.z += 0.004
                rf.append(bm_h.verts.new(p + n * 0.0025))
                rb.append(bm_h.verts.new(p - n * 0.0280))
            h_front.append(rf); h_back.append(rb)
        for iu in range(nu):
            for iv in range(nv):
                q = (h_back[iu][iv], h_back[iu + 1][iv], h_back[iu + 1][iv + 1], h_back[iu][iv + 1])
                if sx < 0:
                    q = tuple(reversed(q))
                f = bm_h.faces.new(q); f.material_index = 0; f.smooth = True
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

        # 2) Continuous 3D internal crossover LED signature (`Lamp_Tail_L/R_Optics`) — safely inset -14 mm so
        #    decimated LOD1/LOD2 chords NEVER intersect optics or reverse bars!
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
            (0.84, 0.044, -0.013, 0),
            (0.24, 0.044, -0.013, 0),
            (0.54, 0.036, -0.015, 0),
            (0.11, 0.034, -0.014, 2),
        ):
            u_max = 0.32 if mi == 2 else 0.72
            n_b = 6 if mi == 2 else 14
            b_rings = []
            for k in range(n_b + 1):
                uu = 0.04 + (u_max - 0.04) * (k / n_b)
                zb, zt = _tail_envelope(uu)
                zh = (zt - zb) * half_v
                p_c, n_c = _grid_pt(uu, v_bar)
                b_rings.append([
                    p_c + n_c * (depth_off + 0.0025) + Vector((0, 0,  zh)),
                    p_c + n_c * (depth_off - 0.0070) + Vector((0, 0,  zh * 0.85)),
                    p_c + n_c * (depth_off - 0.0070) + Vector((0, 0, -zh * 0.85)),
                    p_c + n_c * (depth_off + 0.0025) + Vector((0, 0, -zh)),
                ])
            CP.add_loft(bm_opt, b_rings, mat_idx=mi, cap_start=True, cap_end=True, smooth=True)
        v_rings = []
        for k in range(5):
            vv = 0.22 + 0.64 * (k / 4.0)
            uu = 0.68 - 0.10 * (k / 4.0)
            p_c, n_c = _grid_pt(uu, vv)
            v_rings.append([
                p_c + n_c * (-0.013) + Vector((0, -0.004, 0)),
                p_c + n_c * (-0.019) + Vector((0, -0.004, 0)),
                p_c + n_c * (-0.019) + Vector((0,  0.004, 0)),
                p_c + n_c * (-0.013) + Vector((0,  0.004, 0)),
            ])
        CP.add_loft(bm_opt, v_rings, mat_idx=0, cap_start=True, cap_end=True, smooth=True)
        bmesh.ops.remove_doubles(bm_opt, verts=bm_opt.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm_opt, faces=bm_opt.faces)
        CP.create_mesh_obj(f'Lamp_Tail_{side}_Optics', bm_opt, [mats['tail_emit'], mats['metal_dark'], mats['reverse']], smooth_angle_deg=40.0)

        # 3) ONE Silky Continuous Convex Ruby Crystal Wrap-Around Outer Lens (`Lamp_Tail_L/R`)!
        #    Generous +6.5..+13.0 mm true-normal crown -> ZERO green Body serrations on LOD0 and ZERO blotches on LOD1/2!
        bm_l = bmesh.new()
        l_grid = []
        for iu in range(nu + 1):
            u = iu / nu
            row = []
            for iv in range(nv + 1):
                v = iv / nv
                p, n = surf_p[iu][iv].copy(), surf_n[iu][iv]
                if iv == 0:
                    p.z -= 0.006
                elif iv == nv:
                    p.z += 0.004
                crown = (math.sin(math.pi * u) ** 0.50) * (math.sin(math.pi * v) ** 0.55)
                row.append(bm_l.verts.new(p + n * (0.0062 + 0.0068 * crown)))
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

    # Smoothly recess Body strictly inside the wrap-around taillight pocket (-22 mm inward, 0 edge spikes!)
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
        print(f'TAIL_POCKET_SMOOTH: smoothly recessed {rec_vs} Body verts -22 mm behind unified Lamp_Tail_L/R (0 holes!)')

    # Cleanly seal inner tailgate lamps (`Lamp_TailGate_L/R` + `Lamp_TailGateSmoke_L/R`)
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

    # Remap baseline Body/Panel exterior `VehicleTrimSatin` baked arch-cladding faces back to `VehiclePaint`
    # so our clean 48-seg `ArchCladding_*` flares sit on silky painted fenders with ZERO double-arch ridge on LOD0/1/2!
    remapped_satin = 0
    for ob_s in [body] + doors:
        if ob_s is None or ob_s.type != 'MESH':
            continue
        sme = ob_s.data; smw = ob_s.matrix_world
        smns = [m.name if m else '' for m in sme.materials]
        if 'VehicleTrimSatin' in smns and 'VehiclePaint' in smns:
            s_idx = smns.index('VehicleTrimSatin')
            p_idx = smns.index('VehiclePaint')
            for p in sme.polygons:
                if p.material_index == s_idx:
                    c = smw @ p.center
                    if abs(c.x) > 0.72 and c.z > 0.25:
                        p.material_index = p_idx
                        remapped_satin += 1
            sme.update()
    print(f'CLAD_CLEANUP: remapped {remapped_satin} baseline Body/Door VehicleTrimSatin arch faces to VehiclePaint')

    # Tuck non-paint inner door back-wall (`VehicleTrimBlack`) vertices on Panel_FL/FR/RL/RR cleanly inward
    # so the double-sided inner door wall NEVER pokes through the curved lower painted door skin!
    tucked_door_inner = 0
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
            if w.z < 0.72 and abs(w.x) > 0.834:
                sx_d = 1.0 if w.x >= 0.0 else -1.0
                w.x = sx_d * min(abs(w.x) - 0.022, 0.834)
                dme.vertices[vi].co = dinv @ w
                tucked_door_inner += 1
        dme.update()
    print(f'DOOR_INNER_TUCK: tucked {tucked_door_inner} inner VehicleTrimBlack door vertices cleanly behind painted skin')

    # Smoothly recess full-width lower front intake zone (`|x| < 0.808, 0.245 < z < 0.418`), darken recesses & fair cheeks!
    if body is not None:
        bme = body.data; bmw = body.matrix_world; binv = bmw.inverted()

        def _ss(e0, e1, val):
            t = max(0.0, min(1.0, (val - e0) / (e1 - e0)))
            return t * t * (3.0 - 2.0 * t)

        for v in bme.vertices:
            w = bmw @ v.co
            ax_v = abs(w.x)
            z_hi_rec = 0.416 + 0.029 * _ss(0.50, 0.58, ax_v)
            if ax_v < 0.832 and w.y < -1.68 and 0.245 < w.z < z_hi_rec:
                wx_d = _ss(0.832, 0.790, ax_v)
                wz_d = _ss(0.245, 0.275, w.z) * _ss(z_hi_rec, z_hi_rec - 0.022, w.z)
                w.y += 0.048 * wx_d * wz_d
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
            if ax_c < 0.440 and -2.012 < c.y < -1.88 and 0.655 < c.z < 0.710:
                p.material_index = void_idx_b
                recess_void_cnt += 1
                continue
            if ax_c < 0.795 and -1.985 < c.y < -1.68 and 0.255 < c.z < 0.404:
                p.material_index = void_idx_b
                recess_void_cnt += 1
                continue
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

    # Fair trailing beltline pinch on Panel_RL/RR + lower tailgate zone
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

    for ob in [body] + doors + lids:
        if ob is not None:
            CP.apply_class_a_normals(ob, crease_deg=32.0)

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
        # Tuck front hood/fender corner + upper front-door seam GapFlange verts cleanly inboard (ZERO dark seam nick!)
        gme = gf.data; gmw = gf.matrix_world; ginv = gmw.inverted()
        for v in gme.vertices:
            w = gmw @ v.co
            if w.y < -0.85 and w.z > 0.65 and abs(w.x) > 0.50:
                w.z -= 0.016
                w.x *= 0.985
                v.co = ginv @ w
            elif -0.77 < w.y < -0.70 and w.z > 0.64 and abs(w.x) > 0.80:
                sx_g = 1.0 if w.x >= 0.0 else -1.0
                w.x -= sx_g * 0.006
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
        # Restore any exterior-facing front-fender trailing bevel face at `y in [-0.755, -0.705], z > 0.65`
        # back to `VehiclePaint` so ZERO black triangular nick appears at the top of the front-door shutline!
        bme = body.data; bmw = body.matrix_world; rot_b = bmw.to_3x3()
        mns_b = [m.name if m else '' for m in bme.materials]
        if 'VehicleVoid' in mns_b and 'VehiclePaint' in mns_b:
            v_idx = mns_b.index('VehicleVoid')
            p_idx = mns_b.index('VehiclePaint')
            restored_nick = 0
            for p in bme.polygons:
                if p.material_index == v_idx:
                    c = bmw @ p.center
                    n = (rot_b @ p.normal).normalized()
                    if -0.755 < c.y < -0.705 and c.z > 0.65 and abs(c.x) > 0.83 and abs(n.x) > 0.25:
                        p.material_index = p_idx
                        restored_nick += 1
            if restored_nick:
                bme.update()
                print(f'FRONT_SEAM_NICK_FIX: restored {restored_nick} exterior front-fender bevel faces to VehiclePaint')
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
# 6. Main `compactHatchCross` Class-A Enhancement Pipeline
# ---------------------------------------------------------------------------

def main():
    args = parse_args()
    out_dir = Path(args['out_dir'])
    out_dir.mkdir(parents=True, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=args['src'])

    bpy.context.scene['vehicleFrame'] = 'lhd-v1'
    tris_before = total_scene_tris()
    print(f'START compactHatchCross-lod0.glb: {tris_before:,} tris, {len(bpy.data.objects)} objects')

    # 1. Calibrate ALL canonical Vehicle* PBR materials for All-Road Crossover Trim:
    #    - Rich metallic deep sage / forest-pine green (`ref_compacthatchcross_*.jpg`!)
    #    - Bright brushed satin machined silver (`VehicleAlloy`) for 17" 5-spoke alloys, roof rails, skid plates & crests
    #    - Medium silver-grey wheel pockets (`VehicleAlloyDark`) & understated satin cast-silver calipers
    #    - Rugged matte-charcoal protective polypropylene cladding (`VehicleTrimBlack`)
    mats = CP.calibrate_standard_materials(
        paint_color=(0.016, 0.044, 0.024),        # deep rich metallic forest-pine / sage green matching `ref_compacthatchcross_*.jpg`!
        caliper_color=(0.42, 0.44, 0.46),         # understated satin cast-silver calipers!
        caliper_metallic=0.65,
        caliper_rough=0.32,
    )
    mats['alloy'] = CP.ensure_vehicle_material(
        'VehicleAlloy', (0.62, 0.64, 0.67), metallic=0.86, roughness=0.21, coat=0.25, coat_rough=0.07
    )
    mats['alloy_dark'] = CP.ensure_vehicle_material(
        'VehicleAlloyDark', (0.24, 0.25, 0.27), metallic=0.82, roughness=0.28, coat=0.14, coat_rough=0.12
    )
    mats['trim_black'] = CP.ensure_vehicle_material(
        'VehicleTrimBlack', (0.022, 0.024, 0.026), metallic=0.0, roughness=0.62, coat=0.04, coat_rough=0.38, specular=0.34
    )
    mats['brake_disc'] = CP.ensure_vehicle_material(
        'VehicleBrakeDisc', (0.48, 0.50, 0.52), metallic=0.82, roughness=0.32, coat=0.10, coat_rough=0.18
    )
    mats['tail_lens'] = CP.ensure_vehicle_material(
        'VehicleTaillampLens', (0.055, 0.0012, 0.0012), metallic=0.0, roughness=0.090,
        coat=0.38, coat_rough=0.07, specular=0.44, alpha=0.58
    )
    mats['tail_emit'] = CP.ensure_vehicle_material(
        'VehicleTaillamp', (0.52, 0.005, 0.004), metallic=0.0, roughness=0.10,
        coat=0.6, emit=(0.95, 0.012, 0.006), emit_strength=1.15
    )
    mats['interior_trim'] = CP.ensure_vehicle_material(
        'VehicleInteriorTrim', (0.040, 0.042, 0.046), metallic=0.08, roughness=0.62, coat=0.04, coat_rough=0.35
    )

    # 2. Full Class-A body sculpting, overhang guard, unified wrap-around ruby taillights & fairing!
    resculpt_and_fair_cross_body(mats)

    shell_objs = [bpy.data.objects.get(n) for n in ('Body', 'HoodSkin', 'TrunkSkin', 'Panel_FL', 'Panel_FR', 'Panel_RL', 'Panel_RR')]
    body_bvh = build_body_bvh(shell_objs)

    # 3. Matte-Charcoal Crossover B/C Pillars + Tight Window Seals + Windshield Frit
    build_cross_greenhouse_and_dlo(body_bvh, mats)

    # 4. 17" Bright Machined-Silver 5-Twin-Spoke Crossover Alloys (`style='cross_5'`, chunky sidewall `rim_r=0.218 m`!)
    wheel_specs = [
        ('FL',  1.0, 0.162,  1.0),
        ('FR', -1.0, 0.162,  1.0),
        ('RL',  1.0, 0.154, -1.0),
        ('RR', -1.0, 0.154, -1.0),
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
            rim_r=0.218,
            pivot_obj=piv,
            spin_obj=spin,
            mats=mats,
            style='cross_5',
            rotor_r=rotor_r,
            caliper_side_y=cal_y,
            x_center_offset=sx * 0.015,
            segs_tyre=48,
            segs_rim=36,
        )

    # 5. Deep Wheel-Arch Liners + Wide Matte-Charcoal Crossover Arch Flares, Sill Cladding & Two-Tone Roof Rails!
    CP.remove_by_prefix(('Arch_F_', 'Arch_R_'))
    for code, sx, ay, r_lin in (('F_L', 1.0, -1.170, 0.418), ('F_R', -1.0, -1.170, 0.418), ('R_L', 1.0, 1.390, 0.366), ('R_R', -1.0, 1.390, 0.366)):
        CP.build_photoreal_arch_liner(
            f'Arch_{code}_Liner', sx=sx, axle_y=ay, arch_z=0.315,
            arch_r=r_lin, outer_x_max=0.885, inner_x=0.560, mats=mats, body_bvh=body_bvh
        )
    build_crossover_cladding_and_roof_rails(body_bvh, mats)

    # 6. Body-Color Aerodynamic Side Mirrors with Matte-Charcoal Base & Slim LED Indicator!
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

    # 7. Pure Body-Color Sculpted Flush Door Pull Handles!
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

    # 8. Dual Tucked Front Aero Wipers + Compact Body-Color Crossover Roof Spoiler & Side Winglets + Rear Wiper!
    CP.remove_by_prefix(('Wiper_', 'WiperBlade_'))
    ws = bpy.data.objects.get('Windscreen')
    if ws is not None:
        CP.build_windshield_wipers(ws, mats)
    trunk_piv = bpy.data.objects.get('Trunk')
    build_cross_rear_spoiler(trunk_piv, body_bvh, mats)
    CP.build_hatch_rear_wiper(trunk_piv, bpy.data.objects.get('RearWindow'), mats)

    # 9. Rugged Crossover Front Fascia (Twin-Slot Grille + Satin-Silver Crest + Fog Pods + Silver Front Skid Plate!)
    build_cross_front_fascia(body_bvh, mats)

    # 10. Dark-Chamber Multi-Element Bi-LED Headlamps + Smoked Side Markers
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
            sh_mw = sh.matrix_world; sh_inv = sh_mw.inverted()
            for v in sh.data.vertices:
                w = sh_mw @ v.co
                w.x -= sx * 0.014
                w.z -= 0.008
                v.co = sh_inv @ w
            sh.data.update()
            sh.data.materials.clear(); sh.data.materials.append(mats['trim_black'])

    # 11. Inner Tailgate 3D Crystal OLED Optics (`Lamp_TailInner_L/R_Optics`, parented to `Trunk`)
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
        for v_bar, half_v, mi in (
            (0.84, 0.044, 0),
            (0.24, 0.044, 0),
            (0.54, 0.036, 0),
            (0.10, 0.034, 2),
        ):
            zc = 0.799 + (1.015 - 0.799) * v_bar
            zh = (1.015 - 0.799) * half_v
            rings = []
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

    # 12. Crossover Rear Fascia (Arched Matte-Charcoal Bumper Cladding + Brushed Silver Rear Skid Plate + Single Exhaust + Silver Crest!)
    build_cross_rear_fascia(body_bvh, trunk_piv, mats)

    # 13. Dark Charcoal Cabin Interior (Rearview Mirror, Visors, Bolstered Seats, Tucked Digital Dash)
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
    print(f'DONE compactHatchCross-lod0.glb: {tris_after:,} tris (was {tris_before:,}), {len(bpy.data.objects)} objects, {len(bpy.data.materials)} materials')

    # Save master .blend + export glTF binary
    blend_path = out_dir / 'compactHatchCross.blend'
    glb_path = out_dir / 'compactHatchCross-lod0.glb'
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
