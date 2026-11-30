#!/usr/bin/env python3
"""Build all 4 standalone AAA artisan bakery & deli GLBs + 512x512 PBR textures
for Bay Market under `public/assets/buildings/supermarket/goods/fresh/`:
  5. `bakery-sourdough-display` (Woven wicker basket, butcher-paper liner, 3 scored sourdough boules + 4 baguettes)
  6. `bakery-croissant-tray`    (Stainless pastry sheet, parchment, 8 flaky croissants + 6 dusted berry danishes)
  7. `deli-cheese-platter`      (Carrara marble board, red-wax Gouda + wedge, Brie + wedge, Cheddar + knife + grapes + flags)
  8. `deli-charcuterie-pan`     (Stainless gastronorm pan, abundant prosciutto ribbons, circular salami rosettes, olives + rosemary)
"""

from __future__ import annotations

import math
import random
import sys
from pathlib import Path
from typing import Any

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import fresh_texlib as tex
import fresh_geom as fg

SOURCE_TAG = "scripts/blender-buildings/supermarket/assets/fresh/build_bakery_deli.py"


# ==============================================================================
# 5. BAKERY SOURDOUGH DISPLAY (`bakery-sourdough-display`)
# ==============================================================================

def _add_wicker_basket(
    b: fg.UVMeshBuilder,
    mat: str,
    wicker_rect: fg.Rect,
    paper_rect: fg.Rect,
) -> None:
    """Open artisan woven willow wicker bakery basket (`H=0.096 m`) + braided rim + crisp folded butcher-paper liner."""
    def basket_pt(rx: float, rz: float, theta: float) -> tuple[float, float]:
        c, s = math.cos(theta), math.sin(theta)
        ex = 0.62
        return (rx * math.copysign(abs(c) ** ex, c), rz * math.copysign(abs(s) ** ex, s))

    rx_bot, rz_bot = 0.220, 0.148
    rx_top, rz_top = 0.260, 0.182
    H = 0.096

    def outer_wall(u: float, v_top: float, theta: float) -> tuple[float, float, float]:
        if v_top <= 0.84:
            t = 1.0 - (v_top / 0.84)
            rx = rx_bot + (rx_top - rx_bot) * (t ** 0.85)
            rz = rz_bot + (rz_top - rz_bot) * (t ** 0.85)
            px, pz = basket_pt(rx, rz, theta)
            py = 0.004 + (H - 0.004) * t
        else:
            t = (v_top - 0.84) / 0.16
            sc = max(0.08, 1.0 - t * 0.92)
            px, pz = basket_pt(rx_bot * sc, rz_bot * sc, theta)
            py = 0.0
        return (px, py, pz)

    # Open-top basket: NEVER cap the top opening (`cap_poles=False`!)
    b.add_lathe_sculpt(mat, wicker_rect, rings=6, segs=24, sculpt_fn=outer_wall, smooth=True, cap_poles=False)

    # Inner woven wall (v_top runs bottom -> top so normals face INWARD/UPWARD!)
    def inner_wall(u: float, v_top: float, theta: float) -> tuple[float, float, float]:
        if v_top < 0.20:
            sc = max(0.08, v_top / 0.20)
            px, pz = basket_pt((rx_bot - 0.012) * sc, (rz_bot - 0.012) * sc, theta)
            py = 0.012
        else:
            t = (v_top - 0.20) / 0.80
            rx = (rx_bot - 0.012) + (rx_top - rx_bot) * (t ** 0.85)
            rz = (rz_bot - 0.012) + (rz_top - rz_bot) * (t ** 0.85)
            px, pz = basket_pt(rx, rz, theta)
            py = 0.012 + (H - 0.012) * t
        return (px, py, pz)

    b.add_lathe_sculpt(mat, wicker_rect, rings=5, segs=20, sculpt_fn=inner_wall, smooth=True, cap_poles=False)

    # Braided willow rope rim wrapping all around the top lip
    rim_pts = []
    n_rim = 28
    for i in range(n_rim + 1):
        th = 2.0 * math.pi * (i % n_rim) / n_rim
        px, pz = basket_pt(rx_top - 0.004, rz_top - 0.004, th)
        rim_pts.append((px, H + 0.004, pz))
    b.add_swept_tube(
        mat, wicker_rect, rim_pts, segs=6,
        radius_fn=lambda t, th: (0.0135 * (1.0 + 0.08 * math.sin(t * 48.0 * math.pi + th)),) * 2,
        smooth=True, cap_ends=False,
    )

    # Twin braided willow carry handles on left (-X) and right (+X) sides
    for sx in (-1.0, 1.0):
        h_pts = [
            (sx * (rx_top - 0.004), H + 0.002, -0.054),
            (sx * (rx_top + 0.012), H + 0.032, -0.034),
            (sx * (rx_top + 0.016), H + 0.044,  0.000),
            (sx * (rx_top + 0.012), H + 0.032,  0.034),
            (sx * (rx_top - 0.004), H + 0.002,  0.054),
        ]
        b.add_swept_tube(mat, wicker_rect, h_pts, segs=5, radius_fn=lambda t, th: (0.009, 0.009), smooth=True)

    # Crinkled brown kraft butcher-paper liner hugging the basket FLOOR (`y=0.016`), climbing the inner wall,
    # and draping neatly over the front & side wicker rim! Use radial-polar lathe so ZERO tenting across interior!
    def paper_liner(u: float, v_top: float, theta: float) -> tuple[float, float, float]:
        # v_top=0 at outer draped overhang -> 0.24 over top rim -> 0.56 inner floor edge -> 1.0 floor center!
        # Note: order from outer hang down -> rim -> inner floor -> center gives normals pointing UP/OUT!
        crinkle = 0.0038 * math.sin(5.0 * theta + v_top * 9.0) * math.cos(3.0 * theta - v_top * 6.0)
        # Diagonal corner paper flaps hang slightly longer at 45° corners (|sin(2*theta)|)!
        flap = 0.022 * (abs(math.sin(2.0 * theta)) ** 1.3)
        if v_top < 0.24:
            t = 1.0 - (v_top / 0.24)  # 1 at outer hanging edge -> 0 at top rim crest
            rx = rx_top + 0.008 + (0.018 + flap * 0.65) * t
            rz = rz_top + 0.008 + (0.018 + flap * 0.65) * t
            px, pz = basket_pt(rx, rz, theta)
            py = (H + 0.014) - (0.036 + flap) * (t ** 1.15) + crinkle
        elif v_top < 0.60:
            t = (v_top - 0.24) / 0.36  # 0 at top rim -> 1 at inner basket floor edge
            rx = (rx_top + 0.006) * (1.0 - t) + (rx_bot - 0.020) * t
            rz = (rz_top + 0.006) * (1.0 - t) + (rz_bot - 0.020) * t
            px, pz = basket_pt(rx, rz, theta)
            py = (H + 0.014) * (1.0 - t) + 0.017 * t + crinkle * 0.7
        else:
            t = (v_top - 0.60) / 0.40  # 0 at floor edge -> 1 at basket floor center
            sc = max(0.06, 1.0 - t * 0.94)
            px, pz = basket_pt((rx_bot - 0.020) * sc, (rz_bot - 0.020) * sc, theta)
            py = 0.016 + crinkle * 0.35
        return (px, py, pz)

    # Note: outer_wall goes top->bottom (outward). Here paper goes outer-drop -> rim -> down inside -> center.
    # Let's build paper with `add_thin_sheet` in polar `(theta, r_prof)` so BOTH top & underside are solid!
    def paper_sheet(u: float, v: float) -> tuple[float, float, float]:
        theta = u * 2.0 * math.pi
        return paper_liner(u, v, theta)

    b.add_thin_sheet(mat, paper_rect, nu=22, nv=6, surf_fn=paper_sheet, thickness=0.0016, smooth=True, margin=0.008)


def _add_sculpted_sourdough_boule(
    b: fg.UVMeshBuilder,
    mat: str,
    boule_rect: fg.Rect,
    pos: tuple[float, float, float],
    rx: float,
    ry: float,
    rz: float,
    yaw_deg: float,
    pitch_deg: float,
    roll_deg: float,
    seed: int,
) -> None:
    """Seamless single-mesh artisan SF Tartine sourdough boule with integrated 3D scored slash valley,
    curling caramelized crust ear ridge, and 1:1 planar top-down UV mapping (zero detached caps!)."""
    rng = random.Random(seed)
    p1 = rng.uniform(0.0, 2.0 * math.pi)
    p2 = rng.uniform(0.0, 2.0 * math.pi)
    mi = b._mi(mat)

    rings = 11
    segs = 18
    grid: list[list[Any]] = []
    uv_grid: list[list[tuple[float, float]]] = []

    for ri in range(rings + 1):
        v_top = ri / float(rings)
        row_v = []
        row_uv = []
        for sj in range(segs + 1):
            theta = 0.0 if sj == segs else (sj / float(segs)) * 2.0 * math.pi
            bump = (
                1.0
                + 0.044 * math.cos(2.0 * theta + p1)
                + 0.028 * math.sin(3.0 * theta + p2)
                + 0.018 * math.cos(5.0 * theta - v_top * 5.0)
            )
            if v_top <= 0.82:
                t = v_top / 0.82  # 0 at top center -> 1 at baked hearth skirt
                ang = 0.04 * math.pi + t * (0.48 * math.pi)
                rad_prof = math.sin(ang)
                y_prof = math.cos(ang)
                sx_raw = rad_prof * bump * math.cos(theta)
                sz_raw = rad_prof * bump * math.sin(theta)
                px = rx * sx_raw
                pz = rz * sz_raw
                py = ry * (0.10 + 0.90 * y_prof)

                # INTEGRATED 3D SCORED EAR & VALLEY (matches paint_sourdough_crust 1:1!)
                # Score line across upper front crown: sz_score(sx) = -0.14 + 0.30 * sx^2
                if abs(sx_raw) < 0.74 and t < 0.75:
                    env = max(0.0, 1.0 - (sx_raw / 0.72) ** 2) ** 0.75
                    d = sz_raw - (-0.14 + 0.30 * sx_raw * sx_raw)
                    # Recessed oven-spring score valley (-0.15..+0.03)
                    val_g = math.exp(-(((d + 0.05 * env) / max(0.03, 0.10 * env)) ** 2))
                    # Raised asymmetric curling crust ear ridge right behind slash (+0.03..+0.18)
                    ear_g = math.exp(-(((d - 0.085 * env) / max(0.03, 0.085 * env)) ** 2))
                    py += ry * env * (-0.14 * val_g + 0.20 * ear_g)
                    # Ear lip curls subtly forward over the recessed valley!
                    pz -= rz * 0.045 * env * ear_g
                u_loc = 0.5 + sx_raw / 2.08
                v_loc = 0.5 + sz_raw / 2.08
            else:
                # Flat baked hearth underside
                t = (v_top - 0.82) / 0.18
                sc = max(0.08, 1.0 - t * 0.92)
                sx_raw = 0.96 * sc * bump * math.cos(theta)
                sz_raw = 0.96 * sc * bump * math.sin(theta)
                px = rx * sx_raw
                pz = rz * sz_raw
                py = max(0.0, ry * 0.04 * (1.0 - t))
                u_loc = 0.5 + sx_raw * 0.44
                v_loc = 0.5 + sz_raw * 0.44

            gx, gy, gz = fg.xform_game(px, py, pz, pos=pos, yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg)
            row_v.append(b.bm.verts.new(fg.g2b(gx, gy, gz)))
            row_uv.append(fg.map_uv(u_loc, v_loc, boule_rect, margin=0.006))
        grid.append(row_v)
        uv_grid.append(row_uv)

    for ri in range(rings):
        for sj in range(segs):
            v00, v01 = grid[ri][sj], grid[ri][sj + 1]
            v11, v10 = grid[ri + 1][sj + 1], grid[ri + 1][sj]
            try:
                f = b.bm.faces.new((v00, v01, v11, v10))
                f.material_index = mi
                f.smooth = True
                f.loops[0][b.uv_layer].uv = uv_grid[ri][sj]
                f.loops[1][b.uv_layer].uv = uv_grid[ri][sj + 1]
                f.loops[2][b.uv_layer].uv = uv_grid[ri + 1][sj + 1]
                f.loops[3][b.uv_layer].uv = uv_grid[ri + 1][sj]
            except ValueError:
                pass
    # Small top crown & bottom base caps
    try:
        ft = b.bm.faces.new(list(reversed(grid[0][:segs])))
        ft.material_index = mi
        ft.smooth = True
        for lp in ft.loops:
            lp[b.uv_layer].uv = fg.map_uv(0.5, 0.5, boule_rect, margin=0.006)
    except ValueError:
        pass
    try:
        fb = b.bm.faces.new(list(grid[rings][:segs]))
        fb.material_index = mi
        fb.smooth = False
        for lp in fb.loops:
            lp[b.uv_layer].uv = fg.map_uv(0.15, 0.15, boule_rect, margin=0.006)
    except ValueError:
        pass


def _add_sculpted_baguette(
    b: fg.UVMeshBuilder,
    mat: str,
    bag_rect: fg.Rect,
    pos: tuple[float, float, float],
    length: float,
    radius: float,
    yaw_deg: float,
    pitch_deg: float,
    roll_deg: float,
    seed: int,
) -> None:
    """Artisan hand-rolled French baguette with lumpy organic crust & 4 deep 3D diagonal grigne score ridges
    explicitly oriented with `u=0.5` facing front-upward (`-Z/+Y`) toward the shopper!"""
    from mathutils import Vector  # type: ignore

    rng = random.Random(seed)
    mi = b._mi(mat)
    bow_x = rng.uniform(-0.009, 0.009)
    bow_z = rng.uniform(-0.005, 0.006)
    ph = rng.uniform(0.0, 2.0 * math.pi)
    n_pts = 18
    segs = 9

    # Build spine along local +Y (transformed into Blender Z-up)
    pts_b = []
    for i in range(n_pts):
        t = i / float(n_pts - 1)
        lx = bow_x * math.sin(t * math.pi)
        ly = t * length
        lz = bow_z * math.sin(t * math.pi)
        pts_b.append(Vector(fg.g2b(*fg.xform_game(lx, ly, lz, pos=pos, yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg))))

    # Compute local "front-up" normal direction (`game (0, 0, -1)` transformed) so `u=0.5` faces shopper!
    front_ref_b = Vector(fg.g2b(*fg.xform_game(0.0, 0.0, -1.0, pos=(0.0, 0.0, 0.0), yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg))).normalized()

    grid: list[list[Any]] = []
    uv_grid: list[list[tuple[float, float]]] = []
    for i, p in enumerate(pts_b):
        t = i / float(n_pts - 1)
        if i == 0:
            t_vec = (pts_b[1] - pts_b[0]).normalized()
        elif i == n_pts - 1:
            t_vec = (pts_b[-1] - pts_b[-2]).normalized()
        else:
            t_vec = ((pts_b[i + 1] - pts_b[i - 1])).normalized()

        # Align `-n_vec` (`theta = pi`, i.e., `u = 0.5`!) with `front_ref_b` so the seam `u=0/1` hides on back
        # and all 4 sculpted diagonal grignes at `u=0.5` face straight out toward the shopper!
        top_n = front_ref_b - t_vec * front_ref_b.dot(t_vec)
        if top_n.length < 1e-5:
            top_n = Vector((0.0, 1.0, 0.0))
        else:
            top_n.normalize()
        n_vec = -top_n
        b_vec = t_vec.cross(n_vec).normalized()

        # Softly rounded tapered French baguette ends (smoothly pinched domes, zero flat cylinder end-caps!)
        env = math.sin(max(0.015, min(0.985, t)) * math.pi) ** 0.46
        lump = 1.0 + 0.065 * math.sin(t * 15.0 + ph) + 0.035 * math.cos(t * 25.0 - ph)

        row_v = []
        row_uv = []
        for sj in range(segs + 1):
            u_frac = sj / float(segs)
            theta = 0.0 if sj == segs else u_frac * 2.0 * math.pi
            # Evaluate exact same 4 diagonal grignes around u=0.5 (`du = u_frac - 0.5`)!
            du = u_frac - 0.5
            valley = 0.0
            ear = 0.0
            for k in range(4):
                tc = 0.18 + k * 0.205
                dv = t - tc
                along = dv * 0.85 + du * 0.52
                across = dv * (-0.52) + du * 0.85
                d_val = (along / 0.105) ** 2 + (across / 0.055) ** 2
                if d_val < 2.2:
                    valley = max(valley, math.exp(-d_val * 1.4))
                d_ear = (along / 0.115) ** 2 + ((across - 0.045) / 0.040) ** 2
                if d_ear < 2.2:
                    ear = max(ear, math.exp(-d_ear * 1.5))

            # Slightly flatter underside (`cos(theta) > 0` is back/underside), plump scored front-top (`cos(theta) < 0`)
            top_w = max(0.0, -math.cos(theta))
            r_mod = lump + top_w * (0.26 * ear - 0.16 * valley)
            rn = radius * env * (0.94 if math.cos(theta) > 0 else 1.06) * r_mod
            rb = radius * env * 1.05 * (1.0 + 0.08 * ear)
            offset = n_vec * (rn * math.cos(theta)) + b_vec * (rb * math.sin(theta))
            row_v.append(b.bm.verts.new(p + offset))
            row_uv.append(fg.map_uv(u_frac, t, bag_rect, margin=0.006))
        grid.append(row_v)
        uv_grid.append(row_uv)

    for i in range(n_pts - 1):
        for sj in range(segs):
            v00, v01 = grid[i][sj], grid[i][sj + 1]
            v11, v10 = grid[i + 1][sj + 1], grid[i + 1][sj]
            try:
                f = b.bm.faces.new((v00, v01, v11, v10))
                f.material_index = mi
                f.smooth = True
                f.loops[0][b.uv_layer].uv = uv_grid[i][sj]
                f.loops[1][b.uv_layer].uv = uv_grid[i][sj + 1]
                f.loops[2][b.uv_layer].uv = uv_grid[i + 1][sj + 1]
                f.loops[3][b.uv_layer].uv = uv_grid[i + 1][sj]
            except ValueError:
                pass
    # Rounded end caps
    for cap_ring, rev, v_end in ((grid[0][:segs], True, 0.03), (grid[-1][:segs], False, 0.97)):
        try:
            fc = b.bm.faces.new(list(reversed(cap_ring)) if rev else list(cap_ring))
            fc.material_index = mi
            fc.smooth = True
            for lp in fc.loops:
                lp[b.uv_layer].uv = fg.map_uv(0.25, v_end, bag_rect, margin=0.006)
        except ValueError:
            pass


def build_bakery_sourdough_display(out_dir: Path = fg.OUT_DIR) -> dict[str, Any]:
    fg.reset_scene()
    cv = tex.AtlasCanvas(1024, 512)
    rect_sd_all: fg.Rect = (0.00, 0.00, 0.50, 0.52)
    rect_baguette: fg.Rect = (0.50, 0.00, 1.00, 0.52)
    rect_wicker: fg.Rect = (0.00, 0.54, 0.50, 1.00)
    rect_paper: fg.Rect = (0.50, 0.54, 1.00, 1.00)

    tex.paint_sourdough_crust(cv, rect_sd_all, seed=131)
    tex.paint_baguette_crust(cv, rect_baguette, seed=141)
    tex.paint_wicker_weave(cv, rect_wicker, seed=111)
    tex.paint_butcher_paper(cv, rect_paper, kraft=True, seed=121)
    refs = cv.export_pbr_set(out_dir, "bakery-sourdough-display")

    mat = fg.make_uv_material("fresh_bakery_sourdough", roughness=0.52, metallic=0.0)
    b = fg.UVMeshBuilder([mat])

    _add_wicker_basket(b, mat.name, rect_wicker, rect_paper)

    # 4 prominent plump flour-dusted San Francisco sourdough boules rising tall & abundant above wicker rim (target-05!)
    boule_specs = [
        ((-0.130, 0.032, -0.056), 0.106, 0.102, 0.098,  16.0,  22.0,  -8.0, 2101),
        (( 0.114, 0.032, -0.060), 0.102, 0.098, 0.094, -22.0,  24.0,   7.0, 2107),
        ((-0.012, 0.072, -0.008), 0.106, 0.106, 0.096,  10.0,  24.0,  -4.0, 2113),
        ((-0.112, 0.060,  0.048), 0.096, 0.096, 0.090,  28.0,  18.0,  -6.0, 2119),
    ]
    for bpos, rx, ry, rz, byaw, bpitch, broll, bseed in boule_specs:
        _add_sculpted_sourdough_boule(
            b, mat.name, rect_sd_all,
            pos=bpos, rx=rx, ry=ry, rz=rz,
            yaw_deg=byaw, pitch_deg=bpitch, roll_deg=broll, seed=bseed,
        )

    # 3 crusty hand-rolled slashed French baguettes nestled casually in a tight artisan bundle at right-back!
    bag_specs = [
        (( 0.058, 0.036, 0.052), 0.29, 0.028,   6.0, 52.0,  -6.0, 2207),
        (( 0.122, 0.036, 0.046), 0.28, 0.027,  14.0, 56.0, -14.0, 2213),
        (( 0.174, 0.034, 0.024), 0.26, 0.026,  22.0, 60.0, -22.0, 2219),
    ]
    for bp, blen, brad, byaw, bpitch, broll, bseed in bag_specs:
        _add_sculpted_baguette(
            b, mat.name, rect_baguette,
            pos=bp, length=blen, radius=brad,
            yaw_deg=byaw, pitch_deg=bpitch, roll_deg=broll, seed=bseed,
        )

    obj = b.to_object("bakery-sourdough-display")
    textures_meta = [
        {"material": mat.name, "albedo": refs["albedo"], "normal": refs["normal"], "orm": refs["orm"], "normal_strength": 1.0},
    ]
    return fg.export_fresh_glb("bakery-sourdough-display", obj, textures_meta, SOURCE_TAG, out_dir=out_dir)


# ==============================================================================
# 6. BAKERY CROISSANT & DANISH TRAY (`bakery-croissant-tray`)
# ==============================================================================

def _add_pastry_sheet_pan(
    b: fg.UVMeshBuilder,
    mat: str,
    steel_rect: fg.Rect,
    parchment_rect: fg.Rect,
) -> None:
    """Brushed stainless half-sheet pastry pan (`0.46 x 0.024 x 0.34 m`) with rolled bead rim & cream parchment liner."""
    W, D, H = 0.452, 0.332, 0.022
    hw, hd = W * 0.5, D * 0.5
    wall_t = 0.005

    b.add_box(mat, 0.0, 0.003, 0.0, W - 0.012, 0.006, D - 0.012, steel_rect)
    b.add_box(mat, 0.0, H * 0.5, -hd + wall_t * 0.5, W, H, wall_t, steel_rect, pitch_deg=12.0)
    b.add_box(mat, 0.0, H * 0.5,  hd - wall_t * 0.5, W, H, wall_t, steel_rect, pitch_deg=-12.0)
    b.add_box(mat, -hw + wall_t * 0.5, H * 0.5, 0.0, wall_t, H, D, steel_rect, roll_deg=-12.0)
    b.add_box(mat,  hw - wall_t * 0.5, H * 0.5, 0.0, wall_t, H, D, steel_rect, roll_deg=12.0)

    cr = 0.016
    rim_pts = [
        (-hw + cr, H + 0.002, -hd), ( hw - cr, H + 0.002, -hd),
        ( hw,      H + 0.002, -hd + cr), ( hw,      H + 0.002,  hd - cr),
        ( hw - cr, H + 0.002,  hd), (-hw + cr, H + 0.002,  hd),
        (-hw,      H + 0.002,  hd - cr), (-hw,      H + 0.002, -hd + cr),
        (-hw + cr, H + 0.002, -hd),
    ]
    b.add_swept_tube(mat, steel_rect, rim_pts, segs=6, radius_fn=lambda t, th: (0.0042, 0.0042), smooth=True, cap_ends=False)

    # Crisp crinkled cream baking parchment resting cleanly on top of pan floor (y=0.010, upturned corners!)
    def parch_surf(u: float, v: float) -> tuple[float, float, float]:
        sx = (u - 0.5) * 2.0
        sz = (v - 0.5) * 2.0
        px = sx * (hw - 0.011)
        pz = sz * (hd - 0.011)
        r_corner = max(0.0, (abs(sx) + abs(sz) - 1.40) / 0.60)
        crinkle = 0.0016 * math.sin(sx * 7.0 + sz * 5.0) * math.cos(sz * 6.5)
        py = 0.0095 + 0.0115 * (r_corner ** 1.7) + crinkle
        return (px, py, pz)

    b.add_thin_sheet(mat, parchment_rect, nu=7, nv=5, surf_fn=parch_surf, thickness=0.0016, smooth=True, margin=0.008)


def _add_sculpted_croissant(
    b: fg.UVMeshBuilder,
    mat: str,
    pastry_rect: fg.Rect,
    pos: tuple[float, float, float],
    yaw_deg: float,
    scale: float,
    seed: int,
) -> None:
    """Golden flaky French crescent croissant with genuine 3D overlapping laminated pastry steps!"""
    rng = random.Random(seed)
    arc_span = math.radians(rng.uniform(138.0, 156.0))
    arc_r = 0.048
    n_pts = 13
    spine = []
    for i in range(n_pts):
        t = i / float(n_pts - 1)
        ang = -arc_span * 0.5 + t * arc_span
        lx = arc_r * math.sin(ang)
        lz = arc_r * (math.cos(ang) - 0.65)
        belly = math.sin(t * math.pi)
        ly = 0.010 + 0.024 * (belly ** 0.85)
        spine.append((lx, ly, lz))

    def crois_rad(t: float, theta: float) -> tuple[float, float]:
        env = max(0.14, math.sin(max(0.03, min(0.97, t)) * math.pi) ** 0.78)
        dist_center = abs(t - 0.5) * 2.0
        step_phase = (dist_center * 3.6) % 1.0
        laminate_step = 0.85 + 0.26 * (1.0 - step_phase)
        center_tab = 0.16 * math.exp(-((dist_center / 0.20) ** 2)) * max(0.0, math.sin(theta))
        rn = (0.0258 * env * laminate_step + 0.012 * center_tab)
        rb = (0.0218 * env * laminate_step + 0.008 * center_tab)
        return (rn, rb)

    b.add_swept_tube(
        mat, pastry_rect, spine, segs=8, radius_fn=crois_rad,
        pos=pos, yaw_deg=yaw_deg, scale=scale, smooth=True, cap_ends=True,
    )


def _add_sculpted_berry_danish(
    b: fg.UVMeshBuilder,
    mat: str,
    danish_rect: fg.Rect,
    pos: tuple[float, float, float],
    yaw_deg: float,
    scale: float,
    seed: int,
) -> None:
    """Layered flaky square-rounded berry danish with raised puffed pastry collar & glossy berry compote well."""
    rng = random.Random(seed)
    p1 = rng.uniform(0.0, 2.0 * math.pi)
    R = 0.045 * scale
    H = 0.030 * scale

    mi = b._mi(mat)
    segs = 12
    prof = [
        (0.06, H * 0.72),
        (0.36, H * 0.60),
        (0.56, H * 1.06),
        (0.84, H * 0.90),
        (1.00, H * 0.34),
        (0.92, 0.0),
    ]

    grid: list[list[Any]] = []
    uv_grid: list[list[tuple[float, float]]] = []
    for ri, (rf, ly_base) in enumerate(prof):
        row_v = []
        row_uv = []
        for sj in range(segs + 1):
            ang = 0.0 if sj == segs else (sj / float(segs)) * 2.0 * math.pi
            c, s = math.cos(ang), math.sin(ang)
            sq = 1.0 + 0.09 * math.cos(4.0 * ang) + 0.03 * math.sin(3.0 * ang + p1)
            lx = R * rf * sq * c
            lz = R * rf * sq * s
            dy = 0.0
            if ri <= 1:
                dy = 0.0025 * math.sin(3.0 * ang + p1)
            elif ri == 2:
                dy = 0.0022 * math.cos(4.0 * ang + p1)
            ly = max(0.0, ly_base + dy)
            gx, gy, gz = fg.xform_game(lx, ly, lz, pos=pos, yaw_deg=yaw_deg)
            row_v.append(b.bm.verts.new(fg.g2b(gx, gy, gz)))
            row_uv.append(fg.map_uv(0.5 + 0.46 * rf * c, 0.5 + 0.46 * rf * s, danish_rect, margin=0.006))
        grid.append(row_v)
        uv_grid.append(row_uv)

    for ri in range(len(prof) - 1):
        for sj in range(segs):
            v00 = grid[ri][sj]
            v01 = grid[ri][sj + 1]
            v11 = grid[ri + 1][sj + 1]
            v10 = grid[ri + 1][sj]
            try:
                # Outward normal on radially expanding disc (ri increases outward, sj CW from +Z_bl):
                # (v01 - v00) × (v10 - v00) = (-y) × (+x) = +z (UPWARD)!
                f = b.bm.faces.new((v00, v01, v11, v10))
                f.material_index = mi
                f.smooth = True
                f.loops[0][b.uv_layer].uv = uv_grid[ri][sj]
                f.loops[1][b.uv_layer].uv = uv_grid[ri][sj + 1]
                f.loops[2][b.uv_layer].uv = uv_grid[ri + 1][sj + 1]
                f.loops[3][b.uv_layer].uv = uv_grid[ri + 1][sj]
            except ValueError:
                pass
    try:
        fc = b.bm.faces.new(list(reversed(grid[0][:segs])))
        fc.material_index = mi
        fc.smooth = True
        for lp in fc.loops:
            lp[b.uv_layer].uv = fg.map_uv(0.5, 0.5, danish_rect, margin=0.006)
    except ValueError:
        pass


def build_bakery_croissant_tray(out_dir: Path = fg.OUT_DIR) -> dict[str, Any]:
    fg.reset_scene()
    cv = tex.AtlasCanvas(1024, 512)
    rect_crois: fg.Rect = (0.00, 0.00, 0.52, 0.56)
    rect_danish: fg.Rect = (0.52, 0.00, 1.00, 0.56)
    rect_steel: fg.Rect = (0.00, 0.58, 0.48, 1.00)
    rect_parch: fg.Rect = (0.48, 0.58, 1.00, 1.00)

    tex.paint_croissant_pastry(cv, rect_crois, seed=151)
    tex.paint_berry_danish(cv, rect_danish, seed=161)
    tex.paint_metal_patch(cv, rect_steel, base_rgb=(0.76, 0.78, 0.80), rough_base=0.28, metal_val=0.92, brushed=True, seed=31)
    tex.paint_butcher_paper(cv, rect_parch, kraft=False, seed=127)
    refs = cv.export_pbr_set(out_dir, "bakery-croissant-tray")

    mat = fg.make_uv_material("fresh_bakery_croissants", roughness=0.38, metallic=0.0)
    b = fg.UVMeshBuilder([mat])

    _add_pastry_sheet_pan(b, mat.name, rect_steel, rect_parch)

    # 10 plump sculpted flaky golden crescent croissants piled abundantly on left & center of parchment sheet!
    crois_specs = [
        ((-0.148, 0.011, -0.096), -14.0, 1.12, 2301),
        ((-0.030, 0.011, -0.098),  12.0, 1.08, 2307),
        ((-0.145, 0.011,  0.002),  16.0, 1.10, 2313),
        ((-0.026, 0.011,  0.004), -18.0, 1.06, 2319),
        ((-0.148, 0.011,  0.098),  -8.0, 1.08, 2323),
        ((-0.028, 0.011,  0.096),  22.0, 1.10, 2329),
        ((-0.092, 0.048, -0.056),   8.0, 1.04, 2333),
        ((-0.090, 0.048,  0.048), -12.0, 1.04, 2339),
        ((-0.142, 0.046,  0.000),  20.0, 1.00, 2341),
        ((-0.088, 0.078, -0.004),  -6.0, 0.98, 2347),
    ]
    for cpos, cyaw, csc, cseed in crois_specs:
        _add_sculpted_croissant(b, mat.name, rect_crois, pos=cpos, yaw_deg=cyaw, scale=csc, seed=cseed)

    # 6 dusted berry danishes in a crisp 2x3 bakery display on the right side of the tray!
    danish_specs = [
        ((0.082, 0.011, -0.094),  15.0, 1.02, 2401),
        ((0.170, 0.011, -0.092), -20.0, 0.98, 2407),
        ((0.084, 0.011,  0.000),  42.0, 1.00, 2413),
        ((0.172, 0.011,  0.002),  -8.0, 1.04, 2419),
        ((0.082, 0.011,  0.094),  28.0, 0.99, 2423),
        ((0.170, 0.011,  0.092), -32.0, 1.01, 2429),
    ]
    for dpos, dyaw, dsc, dseed in danish_specs:
        _add_sculpted_berry_danish(b, mat.name, rect_danish, pos=dpos, yaw_deg=dyaw, scale=dsc, seed=dseed)

    obj = b.to_object("bakery-croissant-tray")
    textures_meta = [
        {"material": mat.name, "albedo": refs["albedo"], "normal": refs["normal"], "orm": refs["orm"], "normal_strength": 1.0},
    ]
    return fg.export_fresh_glb("bakery-croissant-tray", obj, textures_meta, SOURCE_TAG, out_dir=out_dir)


# ==============================================================================
# 7. DELI CHEESE PLATTER (`deli-cheese-platter`)
# ==============================================================================

def _add_deli_flag(
    b: fg.UVMeshBuilder,
    mat: str,
    wood_rect: fg.Rect,
    flag_rect: fg.Rect,
    pos: tuple[float, float, float],
    yaw_deg: float = 0.0,
) -> None:
    """Wood pick + crisp Overpass-lettered cream-cardstock deli cheese marker flag facing `-Z`."""
    b.add_swept_tube(
        mat, wood_rect, [(0.0, 0.0, 0.0), (0.0, 0.072, 0.0)],
        segs=5, radius_fn=lambda t, th: (0.0018, 0.0018),
        pos=pos, yaw_deg=yaw_deg, smooth=False, cap_ends=True,
    )
    # Front -Z face carries crisp readable Overpass label, tilted +14° upward toward shopper!
    b.add_box(
        mat,
        pos[0], pos[1] + 0.062, pos[2] - 0.002,
        0.078, 0.046, 0.0030,
        rect=(flag_rect[0], flag_rect[1], flag_rect[0] + 0.04, flag_rect[1] + 0.04),
        front_neg_z_rect=flag_rect,
        yaw_deg=yaw_deg,
        pitch_deg=18.0,
        margin=0.002,
    )


def _add_cheese_knife(
    b: fg.UVMeshBuilder,
    mat: str,
    steel_rect: fg.Rect,
    wood_rect: fg.Rect,
    pos: tuple[float, float, float],
    yaw_deg: float,
) -> None:
    """Artisan oak-handled stainless steel cheese spreader knife resting on the marble board."""
    # Rounded warm oak handle
    h_spine = [(0.0, 0.008, -0.078), (0.0, 0.009, -0.042), (0.0, 0.008, -0.008)]
    b.add_swept_tube(
        mat, wood_rect, h_spine, segs=8,
        radius_fn=lambda t, th: (0.0085 * (0.85 + 0.22 * math.sin(t * math.pi)), 0.0062),
        pos=pos, yaw_deg=yaw_deg, smooth=True, cap_ends=True,
    )
    # Tapered brushed steel bolster & flat wide cheese blade
    b.add_box(mat, pos[0], pos[1] + 0.006, pos[2], 0.008, 0.004, 0.018, steel_rect, yaw_deg=yaw_deg)
    blade_p = fg.xform_game(0.0, 0.0045, 0.046, pos=pos, yaw_deg=yaw_deg)
    b.add_box(mat, blade_p[0], blade_p[1], blade_p[2], 0.022, 0.0022, 0.082, steel_rect, yaw_deg=yaw_deg)


def _add_grape_cluster(
    b: fg.UVMeshBuilder,
    mat: str,
    grape_rect: fg.Rect,
    wood_rect: fg.Rect,
    pos: tuple[float, float, float],
    yaw_deg: float,
) -> None:
    """Cluster of 11 plump glossy dark Concord/red grapes garnishing the marble cheese board."""
    rng = random.Random(7701)
    # Slender woody grape stem
    b.add_swept_tube(
        mat, wood_rect, [(0.0, 0.012, 0.032), (0.004, 0.018, 0.004), (-0.003, 0.010, -0.028)],
        segs=4, radius_fn=lambda t, th: (0.0022, 0.0022),
        pos=pos, yaw_deg=yaw_deg, smooth=True,
    )
    grape_offsets = [
        (-0.014, 0.000, -0.018), ( 0.004, 0.000, -0.022), ( 0.018, 0.000, -0.012),
        (-0.020, 0.000,  0.000), (-0.004, 0.000, -0.002), ( 0.014, 0.000,  0.006),
        (-0.012, 0.000,  0.018), ( 0.006, 0.000,  0.020),
        (-0.008, 0.014, -0.008), ( 0.008, 0.014, -0.004), ( 0.000, 0.015,  0.010),
    ]
    for gx, gy, gz in grape_offsets:
        rx = rng.uniform(0.0085, 0.0102)
        ry = rx * rng.uniform(1.06, 1.18)
        gp = fg.xform_game(gx, gy, gz, pos=pos, yaw_deg=yaw_deg)

        def grape_fn(u: float, v_top: float, theta: float, _rx=rx, _ry=ry) -> tuple[float, float, float]:
            phi = 0.08 * math.pi + v_top * (0.84 * math.pi)
            r = max(_rx * 0.08, _rx * math.sin(phi))
            y = _ry * math.cos(phi) + _ry
            return (r * math.cos(theta), y, r * math.sin(theta))

        b.add_lathe_sculpt(
            mat, grape_rect, rings=5, segs=7, sculpt_fn=grape_fn,
            pos=gp, yaw_deg=rng.uniform(0, 360), pitch_deg=rng.uniform(-25, 25), smooth=True,
        )


def build_deli_cheese_platter(out_dir: Path = fg.OUT_DIR) -> dict[str, Any]:
    fg.reset_scene()
    cv = tex.AtlasCanvas(1024, 512)
    rect_marble: fg.Rect = (0.00, 0.00, 0.50, 0.42)
    rect_gouda_wax: fg.Rect = (0.50, 0.00, 0.75, 0.21)
    rect_gouda_paste: fg.Rect = (0.75, 0.00, 1.00, 0.21)
    rect_brie_rind: fg.Rect = (0.50, 0.21, 0.75, 0.42)
    rect_brie_paste: fg.Rect = (0.75, 0.21, 1.00, 0.42)
    rect_cheddar: fg.Rect = (0.00, 0.44, 0.38, 0.72)
    rect_parchment: fg.Rect = (0.38, 0.44, 0.64, 0.72)
    rect_wood_pick: fg.Rect = (0.64, 0.44, 0.78, 0.72)
    rect_steel: fg.Rect = (0.78, 0.44, 0.90, 0.72)
    rect_grape: fg.Rect = (0.90, 0.44, 1.00, 0.72)
    rect_flags_all: fg.Rect = (0.00, 0.74, 1.00, 1.00)
    # 3 side-by-side flags (each ~341x266 px = 1.28:1 -> clean crisp aspect matching the deli card!)
    rect_flag_0: fg.Rect = (0.005, 0.745, 0.328, 0.995)
    rect_flag_1: fg.Rect = (0.338, 0.745, 0.662, 0.995)
    rect_flag_2: fg.Rect = (0.672, 0.745, 0.995, 0.995)

    tex.paint_carrara_marble(cv, rect_marble, seed=171)
    tex.paint_cheese_patch(cv, rect_gouda_wax, kind="gouda_wax", seed=181)
    tex.paint_cheese_patch(cv, rect_gouda_paste, kind="gouda_paste", seed=183)
    tex.paint_cheese_patch(cv, rect_brie_rind, kind="brie_rind", seed=185)
    tex.paint_cheese_patch(cv, rect_brie_paste, kind="brie_paste", seed=187)
    tex.paint_cheese_patch(cv, rect_cheddar, kind="cheddar", seed=189)
    tex.paint_butcher_paper(cv, rect_parchment, kraft=True, seed=129)
    tex.paint_cedar_wood(cv, rect_wood_pick, seed=19)
    tex.paint_metal_patch(cv, rect_steel, base_rgb=(0.80, 0.82, 0.84), rough_base=0.22, metal_val=0.94, brushed=True, seed=45)
    # Glossy deep purple-burgundy table grapes with delicate pale powdery bloom!
    gu, gv, gbox = cv.uv_grid(rect_grape)
    gn = tex.fbm2d(gu, gv, 8.0, 8.0, octaves=3, seed=251)
    grape_alb = tex._mix3((0.14, 0.04, 0.14), (0.34, 0.11, 0.28), gn)
    grape_r = tex.np.clip(0.24 + gn * 0.14, 0.18, 0.42)
    cv.write_region(gbox, grape_alb, height=gn * 0.12, normal_strength=1.2, ao=tex.np.full_like(gn, 0.95), rough=grape_r, metal=tex.np.zeros_like(gn))

    tex.paint_deli_flags_sheet(
        cv, rect_flags_all,
        [
            ("AGED GOUDA", "RED WAX WHEEL"),
            ("TRIPLE BRIE", "CREAMERY RIND"),
            ("SHARP CHEDDAR", "AGED 24 MONTHS"),
        ],
        seed=191,
    )
    refs = cv.export_pbr_set(out_dir, "deli-cheese-platter")

    mat = fg.make_uv_material("fresh_deli_cheese", roughness=0.40, metallic=0.0)
    b = fg.UVMeshBuilder([mat])

    # Honed Carrara marble display board (`0.46 x 0.024 x 0.34 m`)
    for fx in (-0.19, 0.19):
        for fz in (-0.13, 0.13):
            b.add_box(mat.name, fx, 0.002, fz, 0.028, 0.004, 0.028, rect_wood_pick)
    b.add_box(mat.name, 0.0, 0.013, 0.0, 0.460, 0.018, 0.340, rect_marble)
    b.add_box(mat.name, 0.0, 0.0235, 0.0, 0.452, 0.003, 0.332, rect_marble)
    y_board = 0.025

    # 1. Red-wax Edam/Gouda wheel with domed wax crown & 62° wedge cut out facing front (-Z)!
    b.add_cylinder_or_wedge(
        mat.name,
        side_rect=rect_gouda_wax, top_rect=rect_gouda_wax, cut_rect=rect_gouda_paste,
        radius=0.084, height=0.066, segs=28,
        arc_start_deg=302.0, arc_sweep_deg=296.0, bulge=0.11,
        pos=(-0.116, y_board, 0.024), smooth_side=True,
    )
    b.add_cylinder_or_wedge(
        mat.name,
        side_rect=rect_gouda_wax, top_rect=rect_gouda_wax, cut_rect=rect_gouda_paste,
        radius=0.084, height=0.066, segs=28,
        arc_start_deg=244.0, arc_sweep_deg=54.0, bulge=0.11,
        pos=(-0.092, y_board, -0.038), yaw_deg=14.0, smooth_side=True,
    )
    _add_deli_flag(b, mat.name, rect_wood_pick, rect_flag_0, pos=(-0.134, y_board + 0.066, 0.044), yaw_deg=-8.0)

    # 2. Bloomy white-rind Brie wheel with soft creamy cut wedge!
    b.add_cylinder_or_wedge(
        mat.name,
        side_rect=rect_brie_rind, top_rect=rect_brie_rind, cut_rect=rect_brie_paste,
        radius=0.072, height=0.040, segs=26,
        arc_start_deg=296.0, arc_sweep_deg=298.0, bulge=0.09,
        pos=(0.112, y_board, -0.026), smooth_side=True,
    )
    b.add_cylinder_or_wedge(
        mat.name,
        side_rect=rect_brie_rind, top_rect=rect_brie_rind, cut_rect=rect_brie_paste,
        radius=0.072, height=0.040, segs=26,
        arc_start_deg=238.0, arc_sweep_deg=56.0, bulge=0.09,
        pos=(0.074, y_board, -0.062), yaw_deg=-18.0, smooth_side=True,
    )
    _add_deli_flag(b, mat.name, rect_wood_pick, rect_flag_1, pos=(0.124, y_board + 0.040, -0.008), yaw_deg=10.0)

    # 3. Rustic aged Cheddar block with folded kraft parchment wrap & 3 fanned tasting slices!
    ch_x, ch_z = 0.074, 0.096
    ch_w, ch_h, ch_d = 0.118, 0.056, 0.078
    b.add_box(mat.name, ch_x, y_board + ch_h * 0.5, ch_z, ch_w, ch_h, ch_d, rect_cheddar, yaw_deg=-12.0)

    def wrap_surf(u: float, v: float) -> tuple[float, float, float]:
        lz = (v - 0.5) * (ch_d * 0.62) + ch_d * 0.22
        if u < 0.28:
            t = u / 0.28
            lx, ly = -ch_w * 0.5 - 0.003, t * (ch_h + 0.003)
        elif u <= 0.72:
            t = (u - 0.28) / 0.44
            lx = (-0.5 + t) * (ch_w + 0.006)
            ly = ch_h + 0.003 + 0.002 * math.sin(t * math.pi)
        else:
            t = (u - 0.72) / 0.28
            lx, ly = ch_w * 0.5 + 0.003, (1.0 - t) * (ch_h + 0.003)
        return (lx, ly, lz)

    b.add_thin_sheet(
        mat.name, rect_parchment, nu=8, nv=3, surf_fn=wrap_surf, thickness=0.0018,
        pos=(ch_x, y_board, ch_z), yaw_deg=-12.0, smooth=False, margin=0.008,
    )
    for wx, wz, wyaw in [(-0.012, 0.068, -28.0), (-0.004, 0.022, -6.0), (0.016, -0.014, 18.0)]:
        b.add_cylinder_or_wedge(
            mat.name,
            side_rect=rect_cheddar, top_rect=rect_cheddar, cut_rect=rect_cheddar,
            radius=0.048, height=0.014, segs=14,
            arc_start_deg=250.0, arc_sweep_deg=44.0, bulge=0.0,
            pos=(wx, y_board, wz), yaw_deg=wyaw, smooth_side=False,
        )
    _add_deli_flag(b, mat.name, rect_wood_pick, rect_flag_2, pos=(ch_x - 0.012, y_board + ch_h, ch_z + 0.006), yaw_deg=-4.0)

    # 4. Artisan oak-handled stainless cheese knife & glossy purple grape cluster garnish!
    _add_cheese_knife(b, mat.name, rect_steel, rect_wood_pick, pos=(-0.188, y_board, -0.095), yaw_deg=56.0)
    _add_grape_cluster(b, mat.name, rect_grape, rect_wood_pick, pos=(-0.032, y_board, -0.118), yaw_deg=22.0)

    obj = b.to_object("deli-cheese-platter")
    textures_meta = [
        {"material": mat.name, "albedo": refs["albedo"], "normal": refs["normal"], "orm": refs["orm"], "normal_strength": 1.0},
    ]
    return fg.export_fresh_glb("deli-cheese-platter", obj, textures_meta, SOURCE_TAG, out_dir=out_dir)


# ==============================================================================
# 8. DELI CHARCUTERIE PAN (`deli-charcuterie-pan`)
# ==============================================================================

def _add_gastronorm_pan(b: fg.UVMeshBuilder, mat: str, steel_rect: fg.Rect) -> float:
    """Stainless steel gastronorm deli pan (`0.50 x 0.052 x 0.32 m`) with recessed well & wide rolled flange rim."""
    W, D, H = 0.500, 0.320, 0.052
    flange = 0.022
    hw, hd = W * 0.5, D * 0.5
    iw, id_ = hw - flange, hd - flange

    def gn_pt(rx: float, rz: float, theta: float) -> tuple[float, float]:
        c, s = math.cos(theta), math.sin(theta)
        ex = 0.42
        return (rx * math.copysign(abs(c) ** ex, c), rz * math.copysign(abs(s) ** ex, s))

    def outer_gn(u: float, v_top: float, theta: float) -> tuple[float, float, float]:
        if v_top < 0.16:
            t = v_top / 0.16
            rx = hw - (flange * 0.92) * t
            rz = hd - (flange * 0.92) * t
            py = H - 0.003 * (1.0 - t)
        elif v_top < 0.80:
            t = (v_top - 0.16) / 0.64
            rx = (iw + 0.002) - 0.014 * t
            rz = (id_ + 0.002) - 0.014 * t
            py = H - (H - 0.002) * t
        else:
            t = (v_top - 0.80) / 0.20
            sc = max(0.08, 1.0 - t * 0.92)
            rx = (iw - 0.012) * sc
            rz = (id_ - 0.012) * sc
            py = 0.0
        px, pz = gn_pt(rx, rz, theta)
        return (px, py, pz)

    # Open-top gastronorm pan: NEVER seal the top opening (`cap_poles=False`!)
    b.add_lathe_sculpt(mat, steel_rect, rings=7, segs=24, sculpt_fn=outer_gn, smooth=True, cap_poles=False)

    def inner_gn(u: float, v_top: float, theta: float) -> tuple[float, float, float]:
        if v_top < 0.24:
            sc = max(0.08, v_top / 0.24)
            rx = (iw - 0.016) * sc
            rz = (id_ - 0.016) * sc
            py = 0.005
        elif v_top < 0.82:
            t = (v_top - 0.24) / 0.58
            rx = (iw - 0.016) + 0.014 * t
            rz = (id_ - 0.016) + 0.014 * t
            py = 0.005 + (H - 0.005) * t
        else:
            t = (v_top - 0.82) / 0.18
            rx = (iw - 0.002) + (flange + 0.002) * t
            rz = (id_ - 0.002) + (flange + 0.002) * t
            py = H + 0.001 * (1.0 - t * 0.5)
        px, pz = gn_pt(rx, rz, theta)
        return (px, py, pz)

    b.add_lathe_sculpt(mat, steel_rect, rings=6, segs=24, sculpt_fn=inner_gn, smooth=True, cap_poles=False)
    return 0.007


def _clamp_in_gn_cavity(gx: float, gz: float) -> tuple[float, float]:
    """Guarantee EVERY charcuterie vertex stays strictly inside the rounded stainless gastronorm pan walls."""
    # Inner cavity bottom is ~0.210 x 0.120 with rounded superellipse corners (ex=0.42 -> n=1/0.42=2.38)
    rx, rz = 0.194, 0.102
    norm = (abs(gx) / rx) ** 4.0 + (abs(gz) / rz) ** 4.0
    if norm > 1.0:
        sc = 1.0 / (norm ** 0.25)
        return (gx * sc, gz * sc)
    return (gx, gz)


def _add_prosciutto_ribbon(
    b: fg.UVMeshBuilder,
    mat: str,
    prosc_rect: fg.Rect,
    pos: tuple[float, float, float],
    yaw_deg: float,
    length: float,
    width: float,
    seed: int,
) -> None:
    """Softly draped, gently ruffled cured Prosciutto di Parma ribbon strictly contained inside the pan cavity."""
    rng = random.Random(seed)
    ph = rng.uniform(0.0, 2.0 * math.pi)
    ph2 = rng.uniform(0.0, 2.0 * math.pi)

    def ribbon_surf(u: float, v: float) -> tuple[float, float, float]:
        su = (u - 0.5) * 2.0
        sv = (v - 0.5) * 2.0
        # Soft organic scalloped slice outline (slightly narrower rounded ends!)
        w_tap = 0.84 + 0.16 * math.cos(sv * math.pi * 0.48)
        lx = su * (width * 0.5) * w_tap + 0.005 * math.sin(sv * 3.6 + ph)
        lz = sv * (length * 0.5)
        wave = 0.0185 * (0.50 + 0.50 * math.sin(sv * 4.4 + ph)) * (0.72 + 0.28 * math.cos(su * 2.0 + ph2))
        edge_curl = 0.0045 * (su * su) * math.cos(sv * 4.0 + ph)
        ly = 0.004 + wave + edge_curl
        # Clamp transformed world position strictly inside pan interior, then convert back to local!
        gx, gy, gz = fg.xform_game(lx, ly, lz, pos=pos, yaw_deg=yaw_deg)
        cx, cz = _clamp_in_gn_cavity(gx, gz)
        if cx != gx or cz != gz:
            # Inverse transform back to local
            dx, dz = cx - pos[0], cz - pos[2]
            cy, sy_ = math.cos(math.radians(-yaw_deg)), math.sin(math.radians(-yaw_deg))
            lx = dx * cy + dz * sy_
            lz = -dx * sy_ + dz * cy
        return (lx, ly, lz)

    b.add_thin_sheet(
        mat, prosc_rect, nu=3, nv=5, surf_fn=ribbon_surf, thickness=0.0018,
        pos=pos, yaw_deg=yaw_deg, smooth=True, margin=0.008,
    )


def _add_salami_slice_disc(
    b: fg.UVMeshBuilder,
    mat: str,
    salami_rect: fg.Rect,
    pos: tuple[float, float, float],
    radius: float,
    yaw_deg: float,
    pitch_deg: float,
    roll_deg: float,
    ruffle_phase: float,
) -> None:
    """Single smooth 12-sided gently ruffled circular Genoa salami slice (clean overlapped salumeria disc!)."""
    mi = b._mi(mat)
    segs = 12
    half_t = 0.0011

    def slice_pt(rc: float, th: float, dy_t: float) -> tuple[float, float, float]:
        lx = rc * math.cos(th)
        lz = rc * math.sin(th)
        # Subtle natural cupped wavy edge (just 2-3 mm — looks real, never jagged triangles!)
        cup = 0.0028 * ((rc / max(radius, 1e-4)) ** 1.8) * (0.45 + 0.55 * math.sin(3.0 * th + ruffle_phase))
        gx, gy, gz = fg.xform_game(lx, cup + dy_t, lz, pos=pos, yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg)
        cx, cz = _clamp_in_gn_cavity(gx, gz)
        return (cx, gy, cz)

    c_top = b.bm.verts.new(fg.g2b(*slice_pt(0.0, 0.0, half_t)))
    c_bot = b.bm.verts.new(fg.g2b(*slice_pt(0.0, 0.0, -half_t)))
    c_uv = fg.map_uv(0.5, 0.5, salami_rect, margin=0.006)

    ring_top = []
    ring_bot = []
    ring_uv = []
    for sj in range(segs):
        th = 2.0 * math.pi * sj / segs
        ring_top.append(b.bm.verts.new(fg.g2b(*slice_pt(radius, th, half_t))))
        ring_bot.append(b.bm.verts.new(fg.g2b(*slice_pt(radius, th, -half_t))))
        ring_uv.append(fg.map_uv(0.5 + 0.46 * math.cos(th), 0.5 + 0.46 * math.sin(th), salami_rect, margin=0.006))

    for sj in range(segs):
        sn = (sj + 1) % segs
        # Top face (+Y / +Z_bl): sj goes CW from +Z_bl -> (c_top, ring_top[sn], ring_top[sj]) points UP!
        try:
            ft = b.bm.faces.new((c_top, ring_top[sn], ring_top[sj]))
            ft.material_index = mi
            ft.smooth = True
            ft.loops[0][b.uv_layer].uv = c_uv
            ft.loops[1][b.uv_layer].uv = ring_uv[sn]
            ft.loops[2][b.uv_layer].uv = ring_uv[sj]
        except ValueError:
            pass
        # Bottom face (-Y / -Z_bl)
        try:
            fb = b.bm.faces.new((c_bot, ring_bot[sj], ring_bot[sn]))
            fb.material_index = mi
            fb.smooth = True
            fb.loops[0][b.uv_layer].uv = c_uv
            fb.loops[1][b.uv_layer].uv = ring_uv[sj]
            fb.loops[2][b.uv_layer].uv = ring_uv[sn]
        except ValueError:
            pass


def _add_shingled_salami_display(
    b: fg.UVMeshBuilder,
    mat: str,
    salami_rect: fg.Rect,
    y_fl: float,
) -> None:
    """Two neat overlapping salumeria S-curved shingled rows + a central blossoming rosette of smooth circular Genoa salami slices."""
    rng = random.Random(3209)
    # Row A (front-to-back shingled fan at x ~ +0.005): 7 overlapping circular discs tilted gently at 14 deg!
    for i in range(7):
        z_p = -0.078 + i * 0.025
        x_p = -0.006 + 0.012 * math.sin(i * 0.9)
        y_p = y_fl + 0.004 + i * 0.0022
        _add_salami_slice_disc(
            b, mat, salami_rect,
            pos=(x_p, y_p, z_p), radius=0.029,
            yaw_deg=rng.uniform(-18.0, 18.0), pitch_deg=14.0, roll_deg=rng.uniform(-6.0, 6.0),
            ruffle_phase=rng.uniform(0.0, 6.28),
        )
    # Row B (parallel shingled curve at x ~ +0.062): 7 overlapping circular discs!
    for i in range(7):
        z_p = -0.076 + i * 0.025
        x_p = 0.056 - 0.012 * math.sin(i * 0.9 + 0.6)
        y_p = y_fl + 0.004 + i * 0.0022
        _add_salami_slice_disc(
            b, mat, salami_rect,
            pos=(x_p, y_p, z_p), radius=0.029,
            yaw_deg=rng.uniform(-18.0, 18.0), pitch_deg=15.0, roll_deg=rng.uniform(-6.0, 6.0),
            ruffle_phase=rng.uniform(0.0, 6.28),
        )
    # Central overlapping 5-petal low flat Genoa salami fan-rosette resting atop the seam!
    cx, cz = 0.026, -0.004
    for pi in range(5):
        ang = math.radians(pi * 72.0 + 18.0)
        _add_salami_slice_disc(
            b, mat, salami_rect,
            pos=(cx + math.cos(ang) * 0.016, y_fl + 0.018 + pi * 0.0018, cz + math.sin(ang) * 0.016),
            radius=0.027,
            yaw_deg=math.degrees(ang), pitch_deg=18.0, roll_deg=6.0,
            ruffle_phase=pi * 1.2,
        )


def _add_olive(
    b: fg.UVMeshBuilder,
    mat: str,
    olive_rect: fg.Rect,
    pos: tuple[float, float, float],
    is_kalamata: bool,
    yaw_deg: float,
    pitch_deg: float,
    roll_deg: float,
    scale: float,
) -> None:
    """Plump marinated Castelvetrano green olive or almond-tapered Kalamata purple olive."""
    rx = (0.0098 if is_kalamata else 0.0116) * scale
    ry = (0.0160 if is_kalamata else 0.0144) * scale

    def olive_sculpt(u: float, v_top: float, theta: float) -> tuple[float, float, float]:
        phi = 0.08 * math.pi + v_top * (0.84 * math.pi)
        taper = (1.0 - 0.22 * ((v_top - 0.35) ** 2)) if is_kalamata else 1.0
        r = max(rx * 0.08, rx * math.sin(phi) * taper)
        y = ry * math.cos(phi) + ry
        return (r * math.cos(theta), y, r * math.sin(theta))

    b.add_lathe_sculpt(
        mat, olive_rect, rings=4, segs=8, sculpt_fn=olive_sculpt,
        pos=pos, yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg,
        smooth=True, cap_poles=True,
    )


def _add_rosemary_sprig(
    b: fg.UVMeshBuilder,
    mat: str,
    wood_rect: fg.Rect,
    needle_rect: fg.Rect,
    pos: tuple[float, float, float],
    yaw_deg: float,
    length: float = 0.115,
    seed: int = 1,
) -> None:
    """Delicate fresh rosemary sprig with slender woody stem & swept-forward pine-green needles."""
    rng = random.Random(seed)
    spine = [
        (0.0, 0.004, -length * 0.46),
        (0.005, 0.014, -length * 0.14),
        (-0.003, 0.020,  length * 0.18),
        (0.004, 0.016,  length * 0.48),
    ]
    b.add_swept_tube(
        mat, wood_rect, spine, segs=4,
        radius_fn=lambda t, th: (0.0014 * (1.0 - 0.35 * t),) * 2,
        pos=pos, yaw_deg=yaw_deg, smooth=True, cap_ends=True,
    )
    # 9 pairs of slender swept-forward pine needles hugging the rosemary stalk naturally!
    n_pairs = 9
    for k in range(n_pairs):
        t = 0.10 + 0.84 * (k / float(n_pairs - 1))
        sz = -length * 0.46 + t * (length * 0.94)
        sy = 0.004 + 0.016 * math.sin(t * math.pi * 0.85)
        for side in (-1.0, 1.0):
            # Narrow forward-pointing angle (26..38 deg) so sprig looks feathery, not blocky crosses!
            nyaw = yaw_deg + side * rng.uniform(24.0, 38.0)
            npitch = rng.uniform(-24.0, -8.0)
            n_len = rng.uniform(0.017, 0.024) * (1.0 - 0.22 * t)
            # Offset needle center slightly forward along its pointing direction so base touches stem
            rad_ny = math.radians(nyaw)
            anchor = fg.xform_game(0.0, sy, sz, pos=pos, yaw_deg=yaw_deg)
            nx = anchor[0] + math.sin(rad_ny) * (n_len * 0.42)
            nz = anchor[2] + math.cos(rad_ny) * (n_len * 0.42)
            b.add_box(
                mat, nx, anchor[1] + 0.003, nz,
                0.0018, 0.0010, n_len,
                needle_rect,
                yaw_deg=nyaw, pitch_deg=npitch,
            )


def build_deli_charcuterie_pan(out_dir: Path = fg.OUT_DIR) -> dict[str, Any]:
    fg.reset_scene()
    cv = tex.AtlasCanvas(1024, 512)
    rect_steel: fg.Rect = (0.00, 0.00, 0.46, 0.48)
    rect_prosc: fg.Rect = (0.46, 0.00, 1.00, 0.48)
    rect_salami: fg.Rect = (0.00, 0.50, 0.50, 1.00)
    rect_olive_all: fg.Rect = (0.50, 0.50, 1.00, 1.00)
    rect_olive_green: fg.Rect = (0.50, 0.50, 0.67, 1.00)
    rect_olive_kala: fg.Rect = (0.69, 0.50, 0.85, 1.00)
    rect_rose_needle: fg.Rect = (0.86, 0.50, 0.94, 1.00)
    rect_rose_wood: fg.Rect = (0.95, 0.50, 1.00, 1.00)

    tex.paint_metal_patch(cv, rect_steel, base_rgb=(0.76, 0.78, 0.81), rough_base=0.28, metal_val=0.92, brushed=True, seed=39)
    tex.paint_prosciutto(cv, rect_prosc, seed=201)
    tex.paint_salami(cv, rect_salami, seed=211)
    tex.paint_olives_and_rosemary(cv, rect_olive_all, seed=221)
    refs = cv.export_pbr_set(out_dir, "deli-charcuterie-pan")

    mat = fg.make_uv_material("fresh_deli_charcuterie", roughness=0.34, metallic=0.0)
    b = fg.UVMeshBuilder([mat])

    y_fl = _add_gastronorm_pan(b, mat.name, rect_steel)
    rng = random.Random(4004)

    # 1. Softly draped cured Prosciutto di Parma ribbons strictly contained inside the left pan cavity!
    prosc_specs = [
        ((-0.160, y_fl + 0.002, -0.052),   8.0, 0.094, 0.052, 3101),
        ((-0.116, y_fl + 0.005, -0.050),  -7.0, 0.096, 0.054, 3107),
        ((-0.072, y_fl + 0.008, -0.048),  10.0, 0.094, 0.052, 3113),
        ((-0.158, y_fl + 0.003,  0.048),  -9.0, 0.094, 0.052, 3119),
        ((-0.114, y_fl + 0.007,  0.050),   8.0, 0.096, 0.054, 3123),
        ((-0.070, y_fl + 0.010,  0.048),  -8.0, 0.092, 0.052, 3129),
        ((-0.146, y_fl + 0.014, -0.002),  12.0, 0.094, 0.052, 3133),
        ((-0.102, y_fl + 0.017,  0.002), -10.0, 0.096, 0.052, 3139),
        ((-0.058, y_fl + 0.015, -0.002),   6.0, 0.092, 0.050, 3143),
    ]
    for ppos, pyaw, plen, pw, pseed in prosc_specs:
        _add_prosciutto_ribbon(b, mat.name, rect_prosc, pos=ppos, yaw_deg=pyaw, length=plen, width=pw, seed=pseed)

    # 2. Center salumeria showcase: clean overlapping smooth circular Genoa salami shingled rows + low rosette fan!
    _add_shingled_salami_display(b, mat.name, rect_salami, y_fl)

    # 3. Right section (`x = +0.11..+0.195`): Abundant marinated green Castelvetrano & Kalamata olives strictly inside cavity!
    green_coords = [
        (0.118, -0.084, 0.003), (0.148, -0.086, 0.003), (0.178, -0.076, 0.003),
        (0.116, -0.054, 0.003), (0.146, -0.056, 0.003), (0.178, -0.050, 0.003),
        (0.122, -0.024, 0.003), (0.154, -0.026, 0.003), (0.182, -0.022, 0.003),
        (0.132, -0.068, 0.018), (0.164, -0.064, 0.018), (0.138, -0.040, 0.019), (0.168, -0.038, 0.018),
    ]
    for ox, oz, ody in green_coords:
        cx, cz = _clamp_in_gn_cavity(ox + rng.uniform(-0.003, 0.003), oz + rng.uniform(-0.003, 0.003))
        _add_olive(
            b, mat.name, rect_olive_green,
            pos=(cx, y_fl + ody, cz),
            is_kalamata=False,
            yaw_deg=rng.uniform(0, 360), pitch_deg=rng.uniform(55, 95), roll_deg=rng.uniform(-20, 20),
            scale=rng.uniform(0.95, 1.10),
        )

    kala_coords = [
        (0.118, 0.014, 0.003), (0.150, 0.018, 0.003), (0.180, 0.014, 0.003),
        (0.116, 0.046, 0.003), (0.148, 0.048, 0.003), (0.178, 0.044, 0.003),
        (0.122, 0.078, 0.003), (0.154, 0.080, 0.003), (0.180, 0.072, 0.003),
        (0.132, 0.034, 0.018), (0.164, 0.036, 0.018), (0.138, 0.062, 0.019), (0.166, 0.060, 0.018),
    ]
    for ox, oz, ody in kala_coords:
        cx, cz = _clamp_in_gn_cavity(ox + rng.uniform(-0.003, 0.003), oz + rng.uniform(-0.003, 0.003))
        _add_olive(
            b, mat.name, rect_olive_kala,
            pos=(cx, y_fl + ody, cz),
            is_kalamata=True,
            yaw_deg=rng.uniform(0, 360), pitch_deg=rng.uniform(55, 95), roll_deg=rng.uniform(-20, 20),
            scale=rng.uniform(0.95, 1.10),
        )

    # 4. 3 delicate fresh rosemary sprigs tucked gracefully inside the pan across meats & olives!
    for sp_pos, sp_yaw, sp_len, sp_seed in [
        ((-0.036, y_fl + 0.022, -0.028),  24.0, 0.100, 3301),
        (( 0.096, y_fl + 0.020,  0.004), -16.0, 0.108, 3307),
        ((-0.130, y_fl + 0.022,  0.026),  56.0, 0.092, 3313),
    ]:
        _add_rosemary_sprig(b, mat.name, rect_rose_wood, rect_rose_needle, pos=sp_pos, yaw_deg=sp_yaw, length=sp_len, seed=sp_seed)

    obj = b.to_object("deli-charcuterie-pan")
    textures_meta = [
        {"material": mat.name, "albedo": refs["albedo"], "normal": refs["normal"], "orm": refs["orm"], "normal_strength": 1.0},
    ]
    return fg.export_fresh_glb("deli-charcuterie-pan", obj, textures_meta, SOURCE_TAG, out_dir=out_dir)


def build_all_bakery_deli(out_dir: Path = fg.OUT_DIR) -> list[dict[str, Any]]:
    return [
        build_bakery_sourdough_display(out_dir=out_dir),
        build_bakery_croissant_tray(out_dir=out_dir),
        build_deli_cheese_platter(out_dir=out_dir),
        build_deli_charcuterie_pan(out_dir=out_dir),
    ]


if __name__ == "__main__":
    res = build_all_bakery_deli()
    for r in res:
        print(f"BUILT {r['name']}: {r['triangles']} tris, bounds={r['bounds_m']}, mats={r['materials']}")
