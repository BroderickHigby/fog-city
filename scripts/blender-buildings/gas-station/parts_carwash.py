"""The attached drive-through car wash, its interior tunnel, pay station, menu board,
clearance gantry, chemical-room windows, and modular sedum green roof.

Follows the surveyed east half of OSM record 267730623 over OSM tunnel 1357099403
(south portal -> north exit onto Lincoln Way driveway 1357099398): a lower
single-storey structure flush against the store's east wall in the same three-band
architectural language, topped by a modular multi-tone sedum green roof over the
main wash tunnel and a light-grey membrane roof with access hatch and exhaust curbs
over the north exit bay (matching Esri and NAIP aerials).

The drive-through passage (`P.CARWASH_PORTAL_Z`, `Y in [0, P.CARWASH_PORTAL_H]`)
and hanging clearance bar (`Y >= P.CLEARANCE_BAR_Y = 2.86 m`) stay completely
unobstructed from south to north in both mesh and collision so a player on foot
or in a vehicle can pass cleanly through the tunnel.
"""

from __future__ import annotations

import math
import random
from typing import Any

import gas_common as gc
import market_common as mc
import params as P
import tex_carwash as TC
from parts_site import _box, _cyl, _text


def _hex_bolt(name: str, cx: float, y0: float, cz: float, r: float, h: float, mat, axis: str = "Y"):
    return _cyl(name, cx, y0, cz, r, h, mat, segs=6, axis=axis, smooth=False)


def _channel_letters(
    name: str,
    text: str,
    center,
    normal,
    size: float,
    mat_return,
    mat_face,
    mat_dim,
    dim_indices: set[int] = frozenset(),
    extrude: float = 0.045,
):
    """Build real two-part 3D architectural channel letters as ONE watertight multi-material mesh:
    - Dark anodized aluminum return sides & 4 mm perimeter trim-cap bevel (`mat_return`, slot 0)
    - Warm coastal UV-aged backlit acrylic front faces (`mat_face`, slot 1)
    - Subtly aged/dimmed warm amber-cream acrylic faces on selected letters (`mat_dim`, slot 2)
    Zero mesh overlap, zero z-fighting, exact Overpass Bold kerning!
    """
    from mathutils import Vector

    obj = _text(name, text, center, normal, size, mat_return, extrude=extrude)
    if obj is None or obj.type != "MESH":
        return obj
    mesh = obj.data
    mesh.materials.append(mat_face)  # slot 1
    mesh.materials.append(mat_dim)   # slot 2

    r_g, _u_g = gc.face_basis(normal)
    r_b = Vector(mc.g2b(*r_g)).normalized()
    n_b = Vector(mc.g2b(*normal)).normalized()

    # Connected-component grouping over mesh edges isolates each individual glyph cleanly
    n_verts = len(mesh.vertices)
    parent = list(range(n_verts))

    def _find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for edge in mesh.edges:
        ra = _find(edge.vertices[0])
        rb = _find(edge.vertices[1])
        if ra != rb:
            parent[ra] = rb

    # Compute mean viewer-right coordinate per connected glyph island (merging multi-part glyphs
    # if any share overlapping X spans, though Overpass uppercase letters are single islands)
    comp_sum: dict[int, float] = {}
    comp_cnt: dict[int, int] = {}
    for vi, v in enumerate(mesh.vertices):
        root = _find(vi)
        comp_sum[root] = comp_sum.get(root, 0.0) + float(v.co.dot(r_b))
        comp_cnt[root] = comp_cnt.get(root, 0) + 1
    ordered_roots = sorted(comp_sum.keys(), key=lambda rt: comp_sum[rt] / max(1, comp_cnt[rt]))
    root_to_idx = {rt: idx for idx, rt in enumerate(ordered_roots)}

    # Assign ONLY flat outward front faces (`dot(poly.normal, n_b) > 0.90`) to glowing acrylic;
    # keep 45-deg perimeter trim-cap bevels and 90-deg deep side returns as dark anodized metal!
    for poly in mesh.polygons:
        if poly.normal.dot(n_b) > 0.90:
            v0 = poly.vertices[0]
            letter_i = root_to_idx.get(_find(v0), -1)
            poly.material_index = 2 if letter_i in dim_indices else 1
        else:
            poly.material_index = 0
    mesh.update()
    return obj


def _steel_chain(name: str, cx: float, y_bot: float, y_top: float, cz: float, mat) -> list[Any]:
    """Interlocking 3D stainless-steel oval chain links spanning `y_bot .. y_top`."""
    out: list[Any] = []
    span = y_top - y_bot
    if span < 0.03:
        return out
    pitch = 0.026
    n_links = max(2, int(round(span / pitch)))
    actual_pitch = span / n_links
    rx = 0.011
    ry = actual_pitch * 0.68
    wire_r = 0.0032
    for li in range(n_links):
        yc = y_bot + (li + 0.5) * actual_pitch
        pts = []
        n_seg = 10
        for si in range(n_seg):
            a = 2.0 * math.pi * si / n_seg
            u = math.cos(a) * rx
            v = math.sin(a) * ry
            if li % 2 == 0:
                pts.append((cx + u, yc + v, cz))
            else:
                pts.append((cx, yc + v, cz + u))
        out.append(mc.add_tube_path(f"{name}-lk-{li}", pts, radius=wire_r, segments=6, mat=mat, closed=True))
    return [o for o in out if o is not None]


def _build_sedum_green_roof(
    gr0: float,
    gr1: float,
    z0: float,
    z1_in: float,
    ry: float,
    p: dict[str, Any],
    rng: random.Random,
) -> list[Any]:
    """Modular multi-tone California sedum green roof with gravel-stop flashing,
    crushed-stone ballast border, cassette planter tray dividers, and organic
    botanical drift clusters of layered succulent mounds and rosettes.
    """
    import bmesh

    out: list[Any] = []
    alu = p["alu"]
    ss = p["brushed_stainless"]
    ec = p["enamel_charcoal"]
    gravel_mat = p.get("precast_weathered", p["precast"])

    border_w = 0.36
    pz0 = z0 + border_w
    pz1 = z1_in - border_w
    px0 = gr0 + border_w
    px1 = gr1 - 0.16

    # Perimeter crushed-river-gravel ballast drainage strip + drainage inspection boxes.
    out.append(_box("cw-gravel-w", gr0, ry, z0 + 0.03, gr1 - 0.14, ry + 0.11, pz0, gravel_mat, bevel=0.006))
    out.append(_box("cw-gravel-e", gr0, ry, pz1, gr1 - 0.14, ry + 0.11, z1_in - 0.03, gravel_mat, bevel=0.006))
    out.append(_box("cw-gravel-s", gr0, ry, pz0, px0, ry + 0.11, pz1, gravel_mat, bevel=0.006))
    for di, (dx_b, dz_b) in enumerate(((gr0 + 0.18, z0 + 0.20), (gr1 - 0.45, z0 + 0.20), (gr0 + 0.18, z1_in - 0.20), (gr1 - 0.45, z1_in - 0.20))):
        out.append(_box(f"cw-rdrain-box-{di}", dx_b - 0.11, ry + 0.105, dz_b - 0.11, dx_b + 0.11, ry + 0.135, dz_b + 0.11, ss, bevel=0.004))
        out.append(_box(f"cw-rdrain-grate-{di}", dx_b - 0.08, ry + 0.132, dz_b - 0.08, dx_b + 0.08, ry + 0.142, dz_b + 0.08, ec))

    # Extruded anodized aluminum gravel-stop edging rails separating ballast from sedum cassettes.
    edge_t = 0.025
    edge_h = ry + 0.165
    out.append(_box("cw-gstop-w", px0 - edge_t, ry + 0.08, pz0 - edge_t, px1 + edge_t, edge_h, pz0, alu))
    out.append(_box("cw-gstop-e", px0 - edge_t, ry + 0.08, pz1, px1 + edge_t, edge_h, pz1 + edge_t, alu))
    out.append(_box("cw-gstop-s", px0 - edge_t, ry + 0.08, pz0, px0, edge_h, pz1, alu))
    out.append(_box("cw-gstop-n", px1, ry + 0.08, pz0, px1 + edge_t, edge_h, pz1, alu))

    # Dark growing-media substrate bed + modular interlocking 0.90 m cassette planter tray dividers.
    substrate_mat = p.get("mulch_bark", ec)
    out.append(_box("cw-sedum-substrate", px0, ry, pz0, px1, ry + 0.125, pz1, substrate_mat))
    nx_trays = max(4, round((px1 - px0) / 0.92))
    nz_trays = max(3, round((pz1 - pz0) / 0.92))
    dx_t = (px1 - px0) / nx_trays
    dz_t = (pz1 - pz0) / nz_trays
    for ix in range(1, nx_trays):
        tx = px0 + ix * dx_t
        out.append(_box(f"cw-tray-x-{ix}", tx - 0.012, ry + 0.115, pz0, tx + 0.012, ry + 0.148, pz1, ec))
    for iz in range(1, nz_trays):
        tz = pz0 + iz * dz_t
        out.append(_box(f"cw-tray-z-{iz}", px0, ry + 0.115, tz - 0.012, px1, ry + 0.148, tz + 0.012, ec))

    # 7 naturalistic California sedum/succulent foliage tones (deep moss, sage, olive, sunlit olive-lime, russet-bronze, shadow green, dark burgundy-sedum)
    sedum_mats = [
        p.get("hedge", mc.make_material("gas-sedum-moss", (0.040, 0.088, 0.028), roughness=0.78)),
        p.get("hedge_sage", mc.make_material("gas-sedum-sage", (0.064, 0.105, 0.052), roughness=0.76)),
        p.get("hedge_olive", mc.make_material("gas-sedum-olive", (0.058, 0.095, 0.028), roughness=0.74)),
        p.get("hedge_sun", mc.make_material("gas-sedum-chartreuse", (0.108, 0.158, 0.038), roughness=0.68)),
        mc.make_material("gas-sedum-bronze", (0.092, 0.068, 0.026), roughness=0.78),
        p.get("hedge_dark", mc.make_material("gas-sedum-deep", (0.018, 0.048, 0.016), roughness=0.86)),
        mc.make_material("gas-sedum-blush", (0.095, 0.042, 0.028), roughness=0.78),
    ]
    bms = [bmesh.new() for _ in sedum_mats]

    def _drift_tone(x: float, z: float) -> int:
        """Deterministic botanical drift field creating organic sedum patches across the roof."""
        v1 = math.sin(x * 0.42 + z * 0.31) + 0.65 * math.cos(x * 0.78 - z * 0.56 + 1.1)
        v2 = math.sin(x * 0.28 - z * 0.64 + 2.3) + 0.5 * math.sin((x + z) * 0.95)
        if v1 > 1.05:
            return 3 if rng.random() < 0.62 else 2  # sunlit olive-chartreuse patch
        if v1 < -1.05:
            return 4 if rng.random() < 0.70 else 6  # russet-bronze / burgundy-green succulent patch
        if v2 > 0.65:
            return 1 if rng.random() < 0.75 else 0  # dusty sage-green drift
        if v2 < -0.65:
            return 5 if rng.random() < 0.60 else 0  # deep shadow moss drift
        return rng.choice((0, 1, 2, 0, 2, 5))

    def _add_cushion(bm, cx: float, cy: float, cz: float, rx: float, ry_h: float, rz: float):
        """Low organic faceted sedum cushion dome (6-gon base -> 6-gon shoulder -> crown)."""
        n = 6
        base_r = []
        mid_r = []
        yaw = rng.uniform(0.0, math.pi)
        for k in range(n):
            a = yaw + 2.0 * math.pi * k / n
            ca, sa = math.cos(a), math.sin(a)
            jr = rng.uniform(0.86, 1.14)
            base_r.append(bm.verts.new(mc.g2b(cx + ca * rx * jr, cy, cz + sa * rz * jr)))
            mid_r.append(bm.verts.new(mc.g2b(cx + ca * rx * 0.64 * jr, cy + ry_h * 0.78, cz + sa * rz * 0.64 * jr)))
        top_v = bm.verts.new(mc.g2b(cx + rng.uniform(-0.02, 0.02), cy + ry_h, cz + rng.uniform(-0.02, 0.02)))
        for k in range(n):
            kn = (k + 1) % n
            try:
                f1 = bm.faces.new((base_r[k], base_r[kn], mid_r[kn], mid_r[k]))
                f2 = bm.faces.new((mid_r[k], mid_r[kn], top_v))
                f1.smooth = True
                f2.smooth = True
            except ValueError:
                pass

    # Fill each modular planter tray with lush ~85% living sedum carpet + textured rosette tufts
    base_y = ry + 0.122
    for ix in range(nx_trays):
        tx0 = px0 + ix * dx_t + 0.02
        tx1 = px0 + (ix + 1) * dx_t - 0.02
        for iz in range(nz_trays):
            tz0_c = pz0 + iz * dz_t + 0.02
            tz1_c = pz0 + (iz + 1) * dz_t - 0.02
            # 4 broad overlapping sedum mats covering each cassette module organically
            for qx, qz in ((0.28, 0.28), (0.72, 0.28), (0.28, 0.72), (0.72, 0.72)):
                cx = tx0 + (tx1 - tx0) * qx + rng.uniform(-0.08, 0.08)
                cz = tz0_c + (tz1_c - tz0_c) * qz + rng.uniform(-0.08, 0.08)
                tone = _drift_tone(cx, cz)
                _add_cushion(
                    bms[tone], cx, base_y, cz,
                    rng.uniform(0.28, 0.42),
                    rng.uniform(0.065, 0.115),
                    rng.uniform(0.28, 0.42),
                )
            # 6 finer contrasting succulent rosette tufts peeking above the living carpet
            for _ in range(6):
                cx = rng.uniform(tx0 + 0.06, tx1 - 0.06)
                cz = rng.uniform(tz0_c + 0.06, tz1_c - 0.06)
                tone = _drift_tone(cx + rng.uniform(-0.3, 0.3), cz + rng.uniform(-0.3, 0.3))
                _add_cushion(
                    bms[tone], cx, base_y + 0.035, cz,
                    rng.uniform(0.10, 0.19),
                    rng.uniform(0.055, 0.110),
                    rng.uniform(0.10, 0.19),
                )

    for ti, bm in enumerate(bms):
        if len(bm.faces) > 0:
            out.append(mc._create_bmesh_object(f"cw-sedum-layer-{ti}", bm, mat=sedum_mats[ti], smooth=True, recalc_normals=True))
        else:
            bm.free()

    return [o for o in out if o is not None]


def build_carwash(p: dict[str, Any]) -> list[Any]:
    out: list[Any] = []
    rng = random.Random(9041)

    x0, x1 = P.CARWASH_X
    z0, z1 = P.CARWASH_Z
    eq0, eq1 = P.CARWASH_EQUIP_Z
    tz0, tz1 = P.CARWASH_TUNNEL_Z
    pz0, pz1 = P.CARWASH_PORTAL_Z
    lane_z = P.CARWASH_LANE_Z
    wt = P.CARWASH_WALL_T
    pt = P.CARWASH_PORTAL_WALL_T
    ph = P.CARWASH_PORTAL_H
    ceil = P.CARWASH_CEIL_Y
    ry = P.CARWASH_ROOF_Y
    dado = P.CARWASH_DADO_Y
    ochre_y = P.CARWASH_OCHRE_Y
    corn_y = P.CARWASH_CORNICE_Y
    top = P.CARWASH_PARAPET_Y
    cout = P.CARWASH_CORNICE_OUT

    ss = p["brushed_stainless"]
    ch = p["chrome"]
    alu = p["alu"]
    ec = p["enamel_charcoal"]
    ew = p["enamel_white"]
    ey = p["enamel_yellow"]
    er = p["enamel_red"]
    eb = p["wash_blue"]
    sy = p["safety_yellow"]
    rb = p["molded_rubber"]
    galv = p["steel_light"]

    # Glossy wet ceramic tile finishes & damp enclosed FRP interior liner
    tile_wet = p.get("wet_wash_tile", p["wash_tile"])
    tile_splash = p.get("wet_wash_tile_dark", tile_wet)
    frp_damp = p.get("cw_frp_damp", ew)

    # UV0 materials (with graceful fallbacks)
    uv_menu = p.get("uv_wash_menu") or mc.make_uv_material(
        "gas-uv-wash-menu", roughness=0.22, emissive=(1.0, 1.0, 1.0), emissive_strength=1.55
    )
    uv_kiosk = p.get("uv_wash_kiosk") or mc.make_uv_material(
        "gas-uv-wash-kiosk", roughness=0.16, emissive=(1.0, 1.0, 1.0), emissive_strength=1.15
    )
    uv_signs = p.get("uv_wash_signs") or mc.make_uv_material("gas-uv-wash-signs", roughness=0.32)
    uv_fascia = p.get("uv_wash_fascia") or mc.make_uv_material("gas-uv-wash-fascia", roughness=0.32)
    mat_ltr_aged = p.get("sign_letters_aged", p["sign_letters"])
    mat_ltr_dim = p.get("sign_letters_dim", p["sign_letters"])
    bolt_mat = p["steel_dark"]

    def banded(tag: str, ax0: float, az0: float, ax1: float, az1: float, y_start: float = 0.0) -> None:
        if y_start < dado:
            out.append(_box(f"{tag}-dado", ax0, y_start, az0, ax1, dado, az1, p["shop_dado"], bevel=0.006))
        mid_lo = max(y_start, dado)
        if mid_lo < ochre_y:
            out.append(_box(f"{tag}-mid", ax0, mid_lo, az0, ax1, ochre_y, az1, p["shop_mid"], bevel=0.006))
        out.append(_box(f"{tag}-upper", ax0, ochre_y, az0, ax1, corn_y, az1, p["ochre"], bevel=0.006))

    # ------------------------------------------------------------ 1. EXTERIOR SHELL & ARCHITECTURAL TRIM
    banded("cw-wall-east", x0, z1 - wt, x1, z1)
    banded("cw-equip-south", x0, eq0, x0 + pt, eq1)
    banded("cw-equip-north", x1 - pt, eq0, x1, eq1)
    # Subtle anodized horizontal reveal trim between dado/mid & mid/ochre bands on exposed east wall
    for ry_t in (dado, ochre_y):
        out.append(_box(f"cw-trim-e-{ry_t:.2f}", x0 - 0.01, ry_t - 0.022, z1 - 0.005, x1 + 0.01, ry_t + 0.022, z1 + 0.024, alu))
    # Exterior galvanized rainwater downspout & utility hose bib on northeast corner
    out.append(_box("cw-downspout", x1 - 0.14, 0.04, z1, x1 - 0.04, corn_y + 0.05, z1 + 0.09, galv, bevel=0.006))
    for dy_s in (0.95, 2.25, 3.55):
        out.append(_box(f"cw-ds-strap-{dy_s:.2f}", x1 - 0.16, dy_s, z1 - 0.005, x1 - 0.02, dy_s + 0.04, z1 + 0.105, alu))
    out.append(_box("cw-ds-elbow", x1 - 0.14, 0.02, z1, x1 - 0.04, 0.11, z1 + 0.22, galv, bevel=0.005))

    # Interior partition wall separating the chemical dosing room from the wash tunnel
    # with two wide 2-pane architectural viewing windows so drums, pumps & PLC HMI shine through!
    win_spans = ((22.00, 25.50), (29.00, 32.50))
    win_y0, win_y1 = 1.02, 2.42
    part_z0, part_z1 = eq1 - 0.24, eq1
    cursor = x0 + pt
    for wi, (wa, wb) in enumerate(win_spans):
        wmid = (wa + wb) * 0.5
        out.append(_box(f"cw-part-seg-{wi}", cursor, 0.0, part_z0, wa, ceil, part_z1, frp_damp, bevel=0.004))
        out.append(_box(f"cw-part-sill-wall-{wi}", wa, 0.0, part_z0, wb, win_y0, part_z1, tile_wet, bevel=0.004))
        out.append(_box(f"cw-part-head-{wi}", wa, win_y1, part_z0, wb, ceil, part_z1, frp_damp, bevel=0.004))
        # Deep anodized aluminum curtain-wall window frame + center vertical mullion + sloped stainless sill
        out.append(_box(f"cw-win-frame-b-{wi}", wa, win_y0, part_z0 + 0.02, wb, win_y0 + 0.055, part_z1 + 0.02, alu, bevel=0.004))
        out.append(_box(f"cw-win-sill-ss-{wi}", wa - 0.02, win_y0 - 0.015, part_z1 - 0.02, wb + 0.02, win_y0 + 0.022, part_z1 + 0.055, ss, bevel=0.004))
        out.append(_box(f"cw-win-frame-t-{wi}", wa, win_y1 - 0.055, part_z0 + 0.02, wb, win_y1, part_z1 + 0.02, alu, bevel=0.004))
        out.append(_box(f"cw-win-frame-l-{wi}", wa, win_y0, part_z0 + 0.02, wa + 0.055, win_y1, part_z1 + 0.02, alu, bevel=0.004))
        out.append(_box(f"cw-win-frame-r-{wi}", wb - 0.055, win_y0, part_z0 + 0.02, wb, win_y1, part_z1 + 0.02, alu, bevel=0.004))
        out.append(_box(f"cw-win-mullion-{wi}", wmid - 0.028, win_y0 + 0.05, part_z0 + 0.04, wmid + 0.028, win_y1 - 0.05, part_z1 + 0.015, alu, bevel=0.003))
        # Clear low-diffuse Fresnel architectural glass panes (2 panes separated by center mullion)
        out.append(_box(f"cw-win-glass-l-{wi}", wa + 0.055, win_y0 + 0.055, part_z1 - 0.065, wmid - 0.028, win_y1 - 0.055, part_z1 - 0.048, p["glass"]))
        out.append(_box(f"cw-win-glass-r-{wi}", wmid + 0.028, win_y0 + 0.055, part_z1 - 0.065, wb - 0.055, win_y1 - 0.055, part_z1 - 0.048, p["glass"]))
        # Bright clean chemical-room interior walls & dual LED ceiling + window-valance shop lights
        # so the colored drums, dosing tubes & PLC HMI pop crisply behind the dark Fresnel glazing!
        chem_wall = p.get("cooler_white", ew)
        out.append(_box(f"cw-equip-back-{wi}", wa - 0.20, 0.03, eq0 + 0.02, wb + 0.20, ceil, eq0 + 0.08, chem_wall))
        out.append(_box(f"cw-equip-floor-{wi}", wa - 0.20, 0.0, eq0 + 0.02, wb + 0.20, 0.035, eq1 - 0.24, p["deck"]))
        out.append(_box(f"cw-equip-light-f-{wi}", wa + 0.35, ceil - 0.09, eq0 + 0.44, wb - 0.35, ceil - 0.02, eq0 + 0.92, ss, bevel=0.004))
        out.append(_box(f"cw-equip-light-{wi}", wa + 0.42, ceil - 0.098, eq0 + 0.50, wb - 0.42, ceil - 0.082, eq0 + 0.86, p["led_cooler"]))
        # Upper window valance LED strip casting bright clean light directly onto the drum fronts
        out.append(_box(f"cw-equip-val-led-{wi}", wa + 0.25, win_y1 + 0.02, part_z0 - 0.14, wb - 0.25, win_y1 + 0.06, part_z0 - 0.04, p["led_troffer"]))
        cursor = wb
    out.append(_box("cw-part-end", cursor, 0.0, part_z0, x1 - pt, ceil, part_z1, frp_damp, bevel=0.004))

    # Commercial steel mechanical service door on the south face of the equipment bay
    out.append(_box("cw-svc-door-frame", x0 - 0.025, 0.0, eq0 + 0.18, x0 + 0.04, 2.20, eq0 + 1.24, alu, bevel=0.005))
    out.append(_box("cw-svc-door", x0 - 0.032, 0.02, eq0 + 0.24, x0 + 0.02, 2.12, eq0 + 1.18, ec, bevel=0.005))
    out.append(_box("cw-svc-kickplate", x0 - 0.038, 0.02, eq0 + 0.26, x0 - 0.028, 0.30, eq0 + 1.16, ss))
    out.append(_box("cw-svc-louver", x0 - 0.040, 0.44, eq0 + 0.46, x0 - 0.026, 0.82, eq0 + 0.96, alu, bevel=0.003))
    out.append(_box("cw-svc-lever-base", x0 - 0.044, 0.96, eq0 + 1.02, x0 - 0.028, 1.10, eq0 + 1.10, ss, bevel=0.003))
    out.append(_box("cw-svc-lever", x0 - 0.088, 1.01, eq0 + 0.94, x0 - 0.042, 1.045, eq0 + 1.07, ch, bevel=0.004))
    out.append(_box("cw-svc-light-body", x0 - 0.16, 2.34, eq0 + 0.50, x0, 2.48, eq0 + 0.92, ec, bevel=0.008))
    out.append(_box("cw-svc-light-lens", x0 - 0.14, 2.33, eq0 + 0.54, x0 - 0.02, 2.35, eq0 + 0.88, p["led_troffer"]))

    # South and North open drive-through portals with clean anodized aluminum jamb/lintel trim
    # plus heavy bolted yellow/black striped safety bumper guards protecting both interior jambs!
    for tag, px0, px1 in (("south", x0, x0 + pt), ("north", x1 - pt, x1)):
        banded(f"cw-pier-w-{tag}", px0, tz0, px1, pz0)
        banded(f"cw-pier-e-{tag}", px0, pz1, px1, z1 - wt)
        banded(f"cw-lintel-{tag}", px0, pz0, px1, pz1, y_start=ph)
        out.append(_box(f"cw-trim-l-{tag}", px0 - 0.025, 0.0, pz0 - 0.045, px1 + 0.025, ph + 0.055, pz0 + 0.045, alu, bevel=0.004))
        out.append(_box(f"cw-trim-r-{tag}", px0 - 0.025, 0.0, pz1 - 0.045, px1 + 0.025, ph + 0.055, pz1 + 0.045, alu, bevel=0.004))
        out.append(_box(f"cw-trim-t-{tag}", px0 - 0.025, ph - 0.045, pz0 - 0.045, px1 + 0.025, ph + 0.055, pz1 + 0.045, alu, bevel=0.004))
        # Heavy yellow-and-black hazard safety bumper pads bolted inside both west & east portal jambs
        # (stays cleanly at `pz0 + 0.075 .. pz1 - 0.075`, leaving 3.65 m clear passage > 3.40 m envelope!)
        for side, jb_z0, jb_z1 in (("w", pz0 + 0.028, pz0 + 0.074), ("e", pz1 - 0.074, pz1 - 0.028)):
            out.append(_box(f"cw-jamb-guard-base-{tag}-{side}", px0 - 0.028, 0.08, jb_z0, px1 + 0.028, 1.44, jb_z1, rb, bevel=0.006))
            n_stripes = 8
            sh = (1.40 - 0.12) / n_stripes
            for si in range(n_stripes):
                sy0 = 0.12 + si * sh
                smat = sy if si % 2 == 0 else ec
                in_z0 = jb_z1 - 0.006 if side == "w" else jb_z0 - 0.005
                in_z1 = jb_z1 + 0.005 if side == "w" else jb_z0 + 0.006
                out.append(_box(f"cw-jamb-stripe-{tag}-{side}-{si}", px0 - 0.032, sy0, in_z0, px1 + 0.032, sy0 + sh - 0.006, in_z1, smat))
                # Corner wrap onto exterior face of portal jamb so visible in both exit & entry views!
                if tag == "north":
                    out.append(_box(f"cw-jamb-wrap-{tag}-{side}-{si}", px1 + 0.020, sy0, jb_z0 - 0.025 if side == "w" else jb_z0, px1 + 0.036, sy0 + sh - 0.006, jb_z1 if side == "w" else jb_z1 + 0.025, smat))
                else:
                    out.append(_box(f"cw-jamb-wrap-{tag}-{side}-{si}", px0 - 0.036, sy0, jb_z0 - 0.025 if side == "w" else jb_z0, px0 - 0.020, sy0 + sh - 0.006, jb_z1 if side == "w" else jb_z1 + 0.025, smat))

    # Overhanging precast parapet cornice and segmented aluminum parapet coping flashing
    out.append(_box("cw-cornice-east", x0 - cout, corn_y, z1 - wt, x1 + cout, top, z1 + cout, p["precast"], bevel=0.010, segs=2))
    out.append(_box("cw-cornice-south", x0 - cout, corn_y, z0, x0 + pt, top, z1 - wt, p["precast"], bevel=0.010, segs=2))
    out.append(_box("cw-cornice-north", x1 - pt, corn_y, z0, x1 + cout, top, z1 - wt, p["precast"], bevel=0.010, segs=2))
    co = cout + 0.022
    out.append(_box("cw-cap-east", x0 - co, top, z1 - wt - 0.02, x1 + co, top + 0.052, z1 + co, alu, bevel=0.005))
    out.append(_box("cw-cap-south", x0 - co, top, z0, x0 + pt + 0.02, top + 0.052, z1 - wt - 0.02, alu, bevel=0.005))
    out.append(_box("cw-cap-north", x1 - pt - 0.02, top, z0, x1 + co, top + 0.052, z1 - wt - 0.02, alu, bevel=0.005))
    # Coping standing seam joints along east parapet
    for ci in range(9):
        cx_j = x0 + 1.2 + ci * 2.4
        if cx_j < x1 - 0.5:
            out.append(_box(f"cw-cap-seam-{ci}", cx_j - 0.012, top + 0.045, z1 - wt - 0.025, cx_j + 0.012, top + 0.062, z1 + co + 0.006, ss))
    out.append(_box("cw-base-east", x0 - 0.03, 0.0, z1, x1 + 0.03, P.SHOP_BASE_H, z1 + 0.035, p["precast"], bevel=0.006))

    # ------------------------------------------------------------ 2. MODULAR SEDUM GREEN ROOF & MECHANICAL ROOF
    out.append(_box("cw-roof-deck", x0 + pt, ceil, z0, x1 - pt, ry, z1 - wt, p["roof"], bevel=0.008))
    gx0, gx1 = P.CARWASH_GREY_ROOF_X
    out.append(_box("cw-grey-roof", gx0, ry, z0 + 0.05, gx1, ry + 0.06, z1 - wt - 0.05, p["roof"], bevel=0.006))
    out.append(_box("cw-roof-divider", gx0 - 0.14, ry, z0 + 0.05, gx0 + 0.14, ry + 0.24, z1 - wt - 0.05, p["precast"], bevel=0.010))
    out.append(_box("cw-roof-div-cap", gx0 - 0.16, ry + 0.24, z0 + 0.04, gx0 + 0.16, ry + 0.275, z1 - wt - 0.04, alu, bevel=0.004))

    # Detailed dryer exhaust / HVAC plenum curb + louvered intake hood + secondary mushroom fan + roof access hatch
    out.append(_box("cw-dryer-curb", P.CARWASH_DRYER_X - 0.72, ry + 0.05, lane_z - 1.22, P.CARWASH_DRYER_X + 0.72, ry + 0.28, lane_z + 1.22, galv, bevel=0.008))
    out.append(_box("cw-dryer-cowl", P.CARWASH_DRYER_X - 0.66, ry + 0.28, lane_z - 1.14, P.CARWASH_DRYER_X + 0.66, ry + 0.68, lane_z + 1.14, ss, bevel=0.014, segs=2))
    out.append(_box("cw-dryer-cap", P.CARWASH_DRYER_X - 0.74, ry + 0.68, lane_z - 1.22, P.CARWASH_DRYER_X + 0.74, ry + 0.74, lane_z + 1.22, alu, bevel=0.008))
    for li in range(4):
        ly = ry + 0.34 + li * 0.08
        out.append(_box(f"cw-dryer-louver-{li}", P.CARWASH_DRYER_X - 0.68, ly, lane_z - 1.06, P.CARWASH_DRYER_X + 0.68, ly + 0.032, lane_z + 1.06, ec))
    # Secondary spun-aluminum exhaust mushroom dome ventilator fan
    fx_v, fz_v = gx0 + 1.15, lane_z + 0.85
    out.append(_box("cw-fan-curb", fx_v - 0.28, ry + 0.05, fz_v - 0.28, fx_v + 0.28, ry + 0.30, fz_v + 0.28, galv, bevel=0.006))
    out.append(_cyl("cw-fan-neck", fx_v, ry + 0.30, fz_v, 0.20, 0.14, ec, segs=18))
    out.append(_cyl("cw-fan-dome", fx_v, ry + 0.42, fz_v, 0.36, 0.18, ss, segs=22, r_top=0.14))
    # Insulated aluminum roof access hatch + safety-yellow tubular steel ladder grab rail
    hx, hz = gx0 + 1.20, z0 + 1.15
    out.append(_box("cw-hatch-curb", hx - 0.48, ry + 0.05, hz - 0.48, hx + 0.48, ry + 0.34, hz + 0.48, galv, bevel=0.008))
    out.append(_box("cw-hatch-lid", hx - 0.54, ry + 0.34, hz - 0.54, hx + 0.54, ry + 0.44, hz + 0.54, ss, bevel=0.012, segs=2))
    out.append(_box("cw-hatch-handle", hx + 0.48, ry + 0.36, hz - 0.12, hx + 0.59, ry + 0.41, hz + 0.12, ec, bevel=0.004))
    # Safety-yellow roof-hatch grab rail loop
    rail_pts = [
        (hx - 0.56, ry + 0.06, hz - 0.52), (hx - 0.56, ry + 0.96, hz - 0.52),
        (hx + 0.56, ry + 0.96, hz - 0.52), (hx + 0.56, ry + 0.06, hz - 0.52),
    ]
    out.append(mc.add_tube_path("cw-hatch-rail", rail_pts, radius=0.018, segments=10, mat=sy))
    # Rooftop electrical disconnect box + conduit feeding dryer curb
    out.append(_box("cw-roof-disc", P.CARWASH_DRYER_X - 1.15, ry + 0.06, lane_z - 1.38, P.CARWASH_DRYER_X - 0.95, ry + 0.42, lane_z - 1.18, galv, bevel=0.006))
    out.append(_cyl("cw-roof-cond", P.CARWASH_DRYER_X - 0.96, ry + 0.22, lane_z - 1.22, 0.018, 0.26, ss, segs=8, axis="X"))

    # Modular multi-tone organic sedum green roof over main south wash tunnel!
    gr0, gr1 = P.CARWASH_GREEN_ROOF_X
    out += _build_sedum_green_roof(gr0, gr1, z0, z1 - wt, ry, p, rng)

    # ------------------------------------------------------------ 3. PORTAL SIGNAGE, SIGNALS & ENTRANCE HARDWARE
    # South entrance weathered 4K enameled-steel fascia (`CAR WASH`) + dark-anodized two-part 3D channel letters
    fascia_w = (pz1 + 0.35) - (pz0 - 0.35)
    fascia_h = 4.03 - 3.15
    fascia_cy = (4.03 + 3.15) * 0.5
    out.append(_box("cw-sign-s-frame", x0 - 0.052, 3.13, pz0 - 0.38, x0 + 0.01, 4.05, pz1 + 0.38, alu, bevel=0.005))
    out.append(_box("cw-sign-s-back", x0 - 0.062, 3.15, pz0 - 0.35, x0 - 0.052, 4.03, pz1 + 0.35, ec, bevel=0.004))
    out.append(gc.add_uv_panel(
        "cw-sign-s-uv", (x0 - 0.065, fascia_cy, lane_z), (-1.0, 0.0, 0.0),
        fascia_w, fascia_h, mat=uv_fascia, uv_rect=TC.UV_FASCIA_SOUTH,
    ))
    # Physical weathered steel cabinet flange bolts matching Sheet 5 bolt seats & rust tears
    for bu in (0.032, 0.318, 0.348, 0.652, 0.682, 0.968):
        bz_f = (pz0 - 0.35) + bu * fascia_w
        for by_f in (3.19, 3.99):
            out.append(_hex_bolt(f"cw-sign-s-bolt-{bu:.3f}-{by_f:.2f}", x0 - 0.072, by_f, bz_f, 0.011, 0.010, bolt_mat, axis="X"))
    # Two-part 3D channel letters: dark charcoal-anodized returns + warm UV-aged acrylic faces (`A` & `S` subtly dimmed)
    out.append(_channel_letters(
        "cw-sign-s-text", "CAR WASH", (x0 - 0.067, 3.62, lane_z), (-1.0, 0.0, 0.0), 0.42,
        mat_return=ec, mat_face=mat_ltr_aged, mat_dim=mat_ltr_dim, dim_indices={1, 5}, extrude=0.045,
    ))

    # Hooded LED Dot-Matrix "OPEN" indicator cabinet on west entrance pier (centred cleanly at
    # Z = 32.48 inside the gantry opening so approaching drivers read OPEN & INSTRUCTIONS unobstructed!)
    open_z = 32.48
    out.append(_box("cw-open-box", x0 - 0.11, 2.38, open_z - 0.25, x0 + 0.01, 2.74, open_z + 0.25, ec, bevel=0.008))
    out.append(_box("cw-open-visor-t", x0 - 0.19, 2.72, open_z - 0.25, x0 - 0.09, 2.745, open_z + 0.25, alu))
    out.append(_box("cw-open-visor-l", x0 - 0.17, 2.40, open_z - 0.25, x0 - 0.09, 2.74, open_z - 0.23, alu))
    out.append(_box("cw-open-visor-r", x0 - 0.17, 2.40, open_z + 0.23, x0 - 0.09, 2.74, open_z + 0.25, alu))
    out.append(gc.add_uv_panel(
        "cw-open-uv", (x0 - 0.114, 2.56, open_z), (-1.0, 0.0, 0.0),
        0.46, 0.28, mat=uv_kiosk, uv_rect=TC.UV_OPEN_LED,
    ))

    # 2-aspect red/green conveyor entry traffic signal on east pier with deep curved sun-visors
    # and real optical LED Fresnel signal lenses reused from `public/assets/street-signals/signal-lenses-v1.png`!
    from asset_carwash_machine import _uv_disc
    sig_z = (pz1 + z1 - wt) * 0.5 + 0.02
    out.append(_box("cw-sig-brkt", x0 - 0.04, 2.42, sig_z - 0.06, x0 + 0.01, 2.62, sig_z + 0.06, alu))
    out.append(_box("cw-sig-box", x0 - 0.17, 2.16, sig_z - 0.16, x0 - 0.02, 2.88, sig_z + 0.16, ec, bevel=0.010, segs=2))
    out.append(_box("cw-sig-rim-t", x0 - 0.175, 2.51, sig_z - 0.15, x0 - 0.165, 2.53, sig_z + 0.15, alu))
    for tag_l, ly_l, lmat, luv in (
        ("red", 2.68, uv_signs, TC.UV_SIG_RED_OFF),
        ("grn", 2.36, uv_kiosk, TC.UV_SIG_GRN_ON),
    ):
        out.append(_cyl(f"cw-sig-{tag_l}-ring", x0 - 0.18, ly_l, sig_z, 0.105, 0.024, alu, segs=20, axis="X"))
        # Solid curved upper tunnel sun-visor (210-degree arc with real wall thickness so inside never backface-culls!)
        vr_in, vr_out = 0.092, 0.104
        v_pts: list[tuple[float, float]] = []
        for vi in range(13):
            va = math.radians(-15.0 + 210.0 * vi / 12.0)
            v_pts.append((sig_z + math.cos(va) * vr_out, ly_l + math.sin(va) * vr_out))
        for vi in range(12, -1, -1):
            va = math.radians(-15.0 + 210.0 * vi / 12.0)
            v_pts.append((sig_z + math.cos(va) * vr_in, ly_l + math.sin(va) * vr_in))
        out.append(mc.add_extruded_poly(f"cw-sig-{tag_l}-visor", v_pts, "ZY", x0 - 0.30, x0 - 0.17, mat=ec, smooth=True))
        out.append(_uv_disc(f"cw-sig-{tag_l}-lens", x0 - 0.186, ly_l, sig_z, 0.088, (-1.0, 0.0, 0.0), luv, lmat, segments=24))

    # Crisp high-res UV0 Driver Entry Instruction Sign ("BEFORE ENTERING — SHIFT TO NEUTRAL / FOOT OFF BRAKE")
    out.append(_box("cw-instr-frame", x0 - 0.036, 1.30, open_z - 0.24, x0 + 0.01, 2.10, open_z + 0.24, alu, bevel=0.005))
    out.append(gc.add_uv_panel(
        "cw-instr-uv", (x0 - 0.039, 1.70, open_z), (-1.0, 0.0, 0.0),
        0.44, 0.74, mat=uv_signs, uv_rect=TC.UV_INSTR_SIGN,
    ))
    for rz_b in (open_z - 0.19, open_z + 0.19):
        for ry_b in (1.36, 2.04):
            out.append(_hex_bolt(f"cw-instr-stud-{rz_b:.2f}-{ry_b:.2f}", x0 - 0.046, ry_b, rz_b, 0.009, 0.010, bolt_mat, axis="X"))

    # Interior north-exit hooded LED Dot-Matrix "GO>" signal + "THANK YOU" exit lintel sign
    out.append(_box("cw-go-box", x1 - pt - 0.10, 2.36, sig_z - 0.26, x1 - pt + 0.01, 2.74, sig_z + 0.26, ec, bevel=0.008))
    out.append(_box("cw-go-visor", x1 - pt - 0.18, 2.72, sig_z - 0.26, x1 - pt - 0.08, 2.745, sig_z + 0.26, alu))
    out.append(gc.add_uv_panel(
        "cw-go-uv", (x1 - pt - 0.104, 2.55, sig_z), (-1.0, 0.0, 0.0),
        0.48, 0.32, mat=uv_kiosk, uv_rect=TC.UV_GO_LED,
    ))
    # Sit cleanly right above the 3.10 m portal header so the overhead luminaire never clips it!
    out.append(_box("cw-thx-frame", x1 - pt - 0.035, 3.12, lane_z - 0.86, x1 - pt + 0.01, 3.38, lane_z + 0.86, alu, bevel=0.004))
    out.append(gc.add_uv_panel(
        "cw-thx-uv", (x1 - pt - 0.038, 3.25, lane_z), (-1.0, 0.0, 0.0),
        1.66, 0.23, mat=uv_signs, uv_rect=TC.UV_THANK_YOU,
    ))
    for tz_b in (lane_z - 0.76, lane_z + 0.76):
        for ty_b in (3.176, 3.324):
            out.append(_hex_bolt(f"cw-thx-bolt-{tz_b:.2f}-{ty_b:.2f}", x1 - pt - 0.044, ty_b, tz_b, 0.008, 0.009, bolt_mat, axis="X"))

    # North exit weathered 4K enameled-steel fascia (`EXIT` facing Lincoln Way) + two-part 3D channel letters
    out.append(_box("cw-sign-n-frame", x1 - 0.01, 3.13, pz0 - 0.38, x1 + 0.052, 4.05, pz1 + 0.38, alu, bevel=0.005))
    out.append(_box("cw-sign-n-back", x1 + 0.052, 3.15, pz0 - 0.35, x1 + 0.062, 4.03, pz1 + 0.35, ec, bevel=0.004))
    out.append(gc.add_uv_panel(
        "cw-sign-n-uv", (x1 + 0.065, fascia_cy, lane_z), (1.0, 0.0, 0.0),
        fascia_w, fascia_h, mat=uv_fascia, uv_rect=TC.UV_FASCIA_NORTH,
    ))
    for bu in (0.032, 0.318, 0.348, 0.652, 0.682, 0.968):
        # On +X face, viewer right is -Z, so u=0 is east (`pz1 + 0.35`) -> u=1 is west (`pz0 - 0.35`)
        bz_f = (pz1 + 0.35) - bu * fascia_w
        for by_f in (3.19, 3.99):
            out.append(_hex_bolt(f"cw-sign-n-bolt-{bu:.3f}-{by_f:.2f}", x1 + 0.062, by_f, bz_f, 0.011, 0.010, bolt_mat, axis="X"))
    out.append(_channel_letters(
        "cw-sign-n-text", "EXIT", (x1 + 0.067, 3.60, lane_z), (1.0, 0.0, 0.0), 0.42,
        mat_return=ec, mat_face=mat_ltr_aged, mat_dim=mat_ltr_dim, dim_indices={2}, extrude=0.045,
    ))
    # Exterior DO NOT ENTER / CAR WASH EXIT ONLY sign on north west pier facing Lincoln Way (+X)
    exit_sign_z = (tz0 + pz0) * 0.5 - 0.04
    out.append(_box("cw-dne-frame", x1 - 0.01, 1.56, exit_sign_z - 0.26, x1 + 0.036, 2.08, exit_sign_z + 0.26, alu, bevel=0.004))
    out.append(gc.add_uv_panel(
        "cw-dne-uv", (x1 + 0.039, 1.82, exit_sign_z), (1.0, 0.0, 0.0),
        0.48, 0.48, mat=uv_signs, uv_rect=TC.UV_EXIT_ONLY,
    ))
    # Two CA MUTCD centerline steel mounting bolts matching `wash-signs` rust tears
    for dy_b in (1.62, 2.02):
        out.append(_hex_bolt(f"cw-dne-bolt-{dy_b:.2f}", x1 + 0.036, dy_b, exit_sign_z, 0.009, 0.010, bolt_mat, axis="X"))
    # Weatherproof exterior LED wall-pack sconces on north exit face
    for wz_s in (pz0 - 0.32, pz1 + 0.32):
        out.append(_box(f"cw-nwp-body-{wz_s:.2f}", x1, 2.52, wz_s - 0.14, x1 + 0.14, 2.70, wz_s + 0.14, ec, bevel=0.008))
        out.append(_box(f"cw-nwp-lens-{wz_s:.2f}", x1 + 0.02, 2.51, wz_s - 0.11, x1 + 0.12, 2.53, wz_s + 0.11, p["led_downlight"]))

    # Heavy bolted portal corner safety bollards with dark weathered cast-iron baseplates & anchor grime
    for tag, bx in (("s", x0 - 0.28), ("n", x1 + 0.28)):
        for side, bz in (("w", pz0 - 0.18), ("e", pz1 + 0.18)):
            out.append(_cyl(f"cw-bollard-base-{tag}-{side}", bx, 0.0, bz, 0.125, 0.024, p["cast_iron"], segs=18))
            out.append(_cyl(f"cw-bollard-gasket-{tag}-{side}", bx, 0.0, bz, 0.145, 0.006, rb, segs=18))
            out.append(_cyl(f"cw-bollard-{tag}-{side}", bx, 0.024, bz, 0.088, 0.96, sy, segs=18))
            out.append(_cyl(f"cw-bollard-band-{tag}-{side}", bx, 0.78, bz, 0.091, 0.10, er, segs=18))
            out.append(_cyl(f"cw-bollard-cap-{tag}-{side}", bx, 0.984, bz, 0.090, 0.036, ec, segs=18, r_top=0.070))

    # ------------------------------------------------------------ 4. WET GLOSSY TUNNEL WALLS & FRP CEILING
    # Brushed-stainless sanitary cove base (Y=0..0.14), wet splash-darkened lower ceramic tile (Y=0.14..0.72),
    # glossy wet ceramic tile dado (Y=0.72..1.76), stainless cap trim, and damp white FRP upper panels!
    out.append(_box("cw-int-e-cove", x0 + pt, 0.0, tz1 - 0.045, x1 - pt, 0.14, tz1, p["steel_mid"], bevel=0.004))
    out.append(_box("cw-int-e-splash", x0 + pt, 0.14, tz1 - 0.032, x1 - pt, 0.72, tz1, tile_splash))
    out.append(_box("cw-int-e-tile", x0 + pt, 0.72, tz1 - 0.032, x1 - pt, 1.76, tz1, tile_wet))
    out.append(_box("cw-int-e-strip", x0 + pt, 1.75, tz1 - 0.050, x1 - pt, 1.81, tz1 - 0.02, ss, bevel=0.004))
    out.append(_box("cw-int-e-upper", x0 + pt, 1.81, tz1 - 0.030, x1 - pt, ceil, tz1, frp_damp))

    # West tunnel wall tile & FRP segments between viewing windows
    w_segs = (
        ("s", x0 + pt, win_spans[0][0]),
        ("m", win_spans[0][1], win_spans[1][0]),
        ("n", win_spans[1][1], x1 - pt),
    )
    for stag, xa, xb in w_segs:
        out.append(_box(f"cw-int-w-cove-{stag}", xa, 0.0, tz0, xb, 0.14, tz0 + 0.045, p["steel_mid"], bevel=0.004))
        out.append(_box(f"cw-int-w-splash-{stag}", xa, 0.14, tz0, xb, 0.72, tz0 + 0.032, tile_splash))
        out.append(_box(f"cw-int-w-tile-{stag}", xa, 0.72, tz0, xb, 1.76, tz0 + 0.032, tile_wet))
        out.append(_box(f"cw-int-w-strip-{stag}", xa, 1.75, tz0 + 0.02, xb, 1.81, tz0 + 0.050, ss, bevel=0.004))
    # Lower splash-zone tile beneath both viewing windows
    for wi, (wa, wb) in enumerate(win_spans):
        out.append(_box(f"cw-int-w-wcove-{wi}", wa, 0.0, tz0, wb, 0.14, tz0 + 0.045, p["steel_mid"], bevel=0.004))
        out.append(_box(f"cw-int-w-wsplash-{wi}", wa, 0.14, tz0, wb, 0.72, tz0 + 0.032, tile_splash))

    # Damp enclosed FRP fiberglass wash-bay ceiling liner + stainless H-channel panel seams
    out.append(_box("cw-ceil-panel", x0 + pt, ceil - 0.03, tz0, x1 - pt, ceil, tz1, frp_damp))
    n_frp = int((x1 - x0 - 2 * pt) / 1.65)
    for fi in range(1, n_frp):
        fx = x0 + pt + fi * 1.65
        out.append(_box(f"cw-frp-seam-c-{fi}", fx - 0.014, ceil - 0.040, tz0 + 0.04, fx + 0.014, ceil - 0.026, tz1 - 0.04, ss))
        out.append(_box(f"cw-frp-seam-e-{fi}", fx - 0.014, 1.81, tz1 - 0.040, fx + 0.014, ceil - 0.026, tz1 - 0.026, ss))

    # Five sculpted vapor-tight IP67 industrial linear LED tunnel luminaires with standoff brackets & latch clips.
    # For the final exit bay luminaire (`li == 4`, right behind the 3 TURBO DRY blowers), mount twin flanking
    # side-cove LED bars instead of a single center bar so it never peeks as a white box below the middle dryer nozzle!
    for li, lx in enumerate(P.CARWASH_LIGHT_XS):
        z_centers = (lane_z - 1.56, lane_z + 1.56) if li == len(P.CARWASH_LIGHT_XS) - 1 else (lane_z,)
        half_w = 0.12 if len(z_centers) > 1 else 0.20
        for zi, lz_c in enumerate(z_centers):
            tag_l = f"{li}-{zi}" if len(z_centers) > 1 else f"{li}"
            out.append(_box(f"cw-light-body-{tag_l}", lx - 0.72, ceil - 0.072, lz_c - half_w, lx + 0.72, ceil - 0.028, lz_c + half_w, ec, bevel=0.006))
            out.append(_box(f"cw-light-frame-{tag_l}", lx - 0.74, ceil - 0.076, lz_c - half_w - 0.02, lx + 0.74, ceil - 0.062, lz_c + half_w + 0.02, ss, bevel=0.003))
            out.append(_box(f"cw-light-lens-{tag_l}", lx - 0.66, ceil - 0.088, lz_c - half_w + 0.04, lx + 0.66, ceil - 0.072, lz_c + half_w - 0.04, p["led_downlight"], bevel=0.005))
            for cx_l in (-0.48, 0.0, 0.48):
                for cz_l in (-(half_w + 0.022), half_w + 0.022):
                    out.append(_box(f"cw-light-clip-{tag_l}-{cx_l:+.2f}-{cz_l:+.2f}", lx + cx_l - 0.016, ceil - 0.082, lz_c + cz_l - 0.007, lx + cx_l + 0.016, ceil - 0.052, lz_c + cz_l + 0.007, ch))

    # ------------------------------------------------------------ 5. HERO PAY KIOSK, MENU BOARD & CLEARANCE GANTRY
    ix0, ix1 = P.PAY_ISLAND_X
    iz0, iz1 = P.PAY_ISLAND_Z
    ih = P.PAY_ISLAND_H
    out.append(_box("cw-pay-island", ix0, 0.0, iz0, ix1, ih, iz1, p["precast"], bevel=0.014, segs=2))
    # Protective yellow steel bollards with dark weathered cast-iron baseplates & anchor gaskets
    for tag, bx in (("s", ix0 - 0.24), ("n", ix1 + 0.24)):
        bz_b = iz1 - 0.26
        out.append(_cyl(f"cw-pay-bollard-base-{tag}", bx, 0.0, bz_b, 0.115, 0.022, p["cast_iron"], segs=16))
        out.append(_cyl(f"cw-pay-bollard-gasket-{tag}", bx, 0.0, bz_b, 0.135, 0.006, rb, segs=16))
        out.append(_cyl(f"cw-pay-bollard-{tag}", bx, 0.022, bz_b, 0.082, 0.92, sy, segs=18))
        out.append(_cyl(f"cw-pay-bollard-band-{tag}", bx, 0.76, bz_b, 0.085, 0.09, er, segs=18))
        out.append(_cyl(f"cw-pay-bollard-cap-{tag}", bx, 0.942, bz_b, 0.084, 0.032, ec, segs=18, r_top=0.066))

    # --- Hero Automated Brushed-Stainless & Weathered Aluminum Wash Pay Kiosk ---
    kx, kz = 14.55, iz1 - 0.42
    # Bolted stainless base skirt + weathered industrial steel cabinet + rear/side service door seam & lock
    out.append(_box("cw-kiosk-plinth", kx - 0.40, ih, kz - 0.34, kx + 0.40, ih + 0.06, kz + 0.34, ss, bevel=0.006))
    for bx_k in (-0.36, 0.36):
        for bz_k in (-0.30, 0.30):
            out.append(_hex_bolt(f"cw-kiosk-bolt-{bx_k:+.2f}-{bz_k:+.2f}", kx + bx_k, ih + 0.06, kz + bz_k, 0.010, 0.014, ch))
    out.append(_box("cw-kiosk-base", kx - 0.37, ih + 0.06, kz - 0.31, kx + 0.37, ih + 1.56, kz + 0.31, p["steel_mid"], bevel=0.014, segs=2))
    # Recessed lower service access door seam + stainless hinges & T-handle cam lock on front & side
    out.append(_box("cw-kiosk-door-l", kx - 0.31, ih + 0.12, kz + 0.304, kx + 0.31, ih + 0.66, kz + 0.316, ss, bevel=0.004))
    out.append(_box("cw-kiosk-lock", kx + 0.21, ih + 0.36, kz + 0.314, kx + 0.27, ih + 0.44, kz + 0.328, ch, bevel=0.003))
    # Brushed-stainless ergonomic recessed face plate (driver window height Y = ih+0.68 .. ih+1.54)
    out.append(_box("cw-kiosk-face", kx - 0.34, ih + 0.68, kz + 0.295, kx + 0.34, ih + 1.54, kz + 0.318, ss, bevel=0.006))

    # Recessed Touchscreen UI with sloped anti-glare bezel hood + crisp backlit UV0 UI (`TC.UV_KIOSK_SCREEN`)
    out.append(_box("cw-kiosk-scr-bezel", kx - 0.27, ih + 1.07, kz + 0.312, kx + 0.27, ih + 1.49, kz + 0.342, ec, bevel=0.006))
    out.append(_box("cw-kiosk-scr-hood", kx - 0.27, ih + 1.47, kz + 0.33, kx + 0.27, ih + 1.495, kz + 0.42, ec, bevel=0.004))
    out.append(gc.add_uv_panel(
        "cw-kiosk-scr-uv", (kx, ih + 1.28, kz + 0.345), (0.0, 0.0, 1.0),
        0.48, 0.38, mat=uv_kiosk, uv_rect=TC.UV_KIOSK_SCREEN,
    ))

    # Backlit Payment Module Graphic Panel (`INSERT BILLS` / `TAP OR INSERT` NFC / `RECEIPT`)
    out.append(_box("cw-kiosk-pay-bg", kx - 0.30, ih + 0.80, kz + 0.314, kx + 0.14, ih + 1.03, kz + 0.328, ec, bevel=0.003))
    out.append(gc.add_uv_panel(
        "cw-kiosk-pay-uv", (kx - 0.08, ih + 0.915, kz + 0.330), (0.0, 0.0, 1.0),
        0.42, 0.21, mat=uv_kiosk, uv_rect=TC.UV_PAY_BEZEL,
    ))
    # Physical 3D illuminated bill acceptor mouth (protruding below INSERT BILLS arrows)
    out.append(_box("cw-kiosk-bill-bzl", kx - 0.26, ih + 0.72, kz + 0.316, kx - 0.14, ih + 0.79, kz + 0.352, ec, bevel=0.005))
    out.append(_box("cw-kiosk-bill-led", kx - 0.25, ih + 0.745, kz + 0.348, kx - 0.15, ih + 0.768, kz + 0.356, p["led_open"]))
    out.append(_box("cw-kiosk-bill-slot", kx - 0.24, ih + 0.750, kz + 0.352, kx - 0.16, ih + 0.762, kz + 0.359, p["text_dark"]))
    # Physical 3D stainless coin slot + recessed coin return cup
    out.append(_box("cw-kiosk-coin-plt", kx - 0.12, ih + 0.71, kz + 0.316, kx - 0.04, ih + 0.79, kz + 0.336, ch, bevel=0.003))
    out.append(_box("cw-kiosk-coin-cup", kx - 0.11, ih + 0.715, kz + 0.330, kx - 0.05, ih + 0.755, kz + 0.346, ec))
    # Physical 3D Chrome EMV chip card throat + green status LED + receipt chute with protruding paper stub
    out.append(_box("cw-kiosk-emv-bzl", kx - 0.02, ih + 0.73, kz + 0.316, kx + 0.06, ih + 0.79, kz + 0.354, ch, bevel=0.005))
    out.append(_box("cw-kiosk-emv-slot", kx - 0.01, ih + 0.754, kz + 0.350, kx + 0.05, ih + 0.766, kz + 0.358, p["text_dark"]))
    out.append(_cyl("cw-kiosk-emv-led", kx + 0.052, ih + 0.778, kz + 0.350, 0.006, 0.008, p["led_open"], segs=8, axis="Z"))
    out.append(_box("cw-kiosk-rcpt-bzl", kx + 0.08, ih + 0.73, kz + 0.316, kx + 0.15, ih + 0.79, kz + 0.344, ec, bevel=0.004))
    out.append(_box("cw-kiosk-rcpt-paper", kx + 0.095, ih + 0.722, kz + 0.338, kx + 0.135, ih + 0.762, kz + 0.362, p["text_white"]))

    # Physical 3D Stainless Wash-Code Keypad (right side of payment row) with crisp UV0 keys
    out.append(_box("cw-kiosk-kp-box", kx + 0.16, ih + 0.80, kz + 0.315, kx + 0.32, ih + 1.03, kz + 0.344, ss, bevel=0.005))
    out.append(gc.add_uv_panel(
        "cw-kiosk-kp-uv", (kx + 0.24, ih + 0.915, kz + 0.346), (0.0, 0.0, 1.0),
        0.145, 0.20, mat=uv_signs, uv_rect=TC.UV_KEYPAD,
    ))
    # Speaker intercom grille + protruding red CALL ATTENDANT button
    out.append(_box("cw-kiosk-int-box", kx + 0.16, ih + 0.70, kz + 0.315, kx + 0.32, ih + 0.785, kz + 0.332, ss, bevel=0.003))
    out.append(gc.add_uv_panel(
        "cw-kiosk-int-uv", (kx + 0.24, ih + 0.742, kz + 0.334), (0.0, 0.0, 1.0),
        0.15, 0.075, mat=uv_signs, uv_rect=TC.UV_INTERCOM,
    ))
    out.append(_cyl("cw-kiosk-help-btn", kx + 0.285, ih + 0.742, kz + 0.332, 0.016, 0.016, er, segs=14, axis="Z"))

    # Yellow crown header with TWO unique weathered UV0 `PAY HERE` wraps (`+Z` hood-sheltered vs `-X` sun/lane-scuffed!)
    out.append(_box("cw-kiosk-head", kx - 0.39, ih + 1.56, kz - 0.33, kx + 0.39, ih + 1.88, kz + 0.33, ey, bevel=0.012, segs=2))
    out.append(gc.add_uv_panel(
        "cw-kiosk-hdr-z", (kx, ih + 1.72, kz + 0.334), (0.0, 0.0, 1.0),
        0.72, 0.26, mat=uv_fascia, uv_rect=TC.UV_PAY_HEADER_Z,
    ))
    out.append(gc.add_uv_panel(
        "cw-kiosk-hdr-x", (kx - 0.394, ih + 1.72, kz), (-1.0, 0.0, 0.0),
        0.60, 0.26, mat=uv_fascia, uv_rect=TC.UV_PAY_HEADER_X,
    ))
    # Cantilevered weathered aluminum weather hood overhanging driver window (+Z) with under-hood LED task light!
    out.append(_box("cw-kiosk-hood", kx - 0.50, ih + 1.88, kz - 0.36, kx + 0.50, ih + 2.00, kz + 0.76, p["soffit_white"], bevel=0.012, segs=2))
    out.append(_box("cw-kiosk-hood-trim", kx - 0.51, ih + 1.84, kz + 0.71, kx + 0.51, ih + 2.00, kz + 0.77, p["red"], bevel=0.005))
    out.append(_box("cw-kiosk-hood-led", kx - 0.30, ih + 1.868, kz + 0.44, kx + 0.30, ih + 1.884, kz + 0.58, p["led_troffer"]))
    # Non-duplicate "PULL FORWARD TO PAY / TAP • INSERT • WASH CODE" approach placard on kiosk (-X)
    # (keeps the single weathered BEFORE ENTERING safety plaque cleanly on the car-wash portal pier!)
    out.append(_box("cw-kiosk-instr-bg", kx - 0.382, ih + 0.90, kz - 0.24, kx - 0.362, ih + 1.48, kz + 0.24, ss, bevel=0.004))
    out.append(gc.add_uv_panel(
        "cw-kiosk-instr-uv", (kx - 0.385, ih + 1.19, kz), (-1.0, 0.0, 0.0),
        0.44, 0.54, mat=uv_signs, uv_rect=TC.UV_PAY_PULL,
    ))
    # 4 weathered steel corner mounting bolts matching `PULL FORWARD` bolt rust streaks
    for kz_b in (kz - 0.186, kz + 0.186):
        for ky_b in (ih + 0.954, ih + 1.426):
            out.append(_hex_bolt(f"cw-kiosk-instr-bolt-{kz_b:.2f}-{ky_b:.2f}", kx - 0.391, ky_b, kz_b, 0.008, 0.009, bolt_mat, axis="X"))

    # --- Hero Weathered Brushed-Aluminum Wash Menu Lightbox ---
    mx0, mz0 = 12.80, iz1 - 0.46
    for dx_leg in (-0.42, 0.42):
        out.append(_box(f"cw-menu-foot-{dx_leg:+.2f}", mx0 + dx_leg - 0.09, ih, mz0 - 0.09, mx0 + dx_leg + 0.09, ih + 0.024, mz0 + 0.09, ss, bevel=0.003))
        out.append(_box(f"cw-menu-leg-{dx_leg:+.2f}", mx0 + dx_leg - 0.045, ih + 0.024, mz0 - 0.045, mx0 + dx_leg + 0.045, ih + 0.70, mz0 + 0.045, p["steel_mid"], bevel=0.005))
    # Weathered brushed-aluminum light-box cabinet + anodized perimeter snap-frame bezel
    out.append(_box("cw-menu-box", mx0 - 0.62, ih + 0.66, mz0 - 0.11, mx0 + 0.62, ih + 2.12, mz0 + 0.11, ss, bevel=0.014, segs=2))
    out.append(_box("cw-menu-bezel-f", mx0 - 0.60, ih + 0.68, mz0 + 0.095, mx0 + 0.60, ih + 2.10, mz0 + 0.122, alu, bevel=0.005))
    # Full-sheet 4K weathered backlit UV0 menu graphic facing driver (+Z)!
    out.append(gc.add_uv_panel(
        "cw-menu-face-uv", (mx0, ih + 1.39, mz0 + 0.125), (0.0, 0.0, 1.0),
        1.14, 1.36, mat=uv_menu, uv_rect=TC.UV_MENU,
    ))
    # Finished weathered aluminum rear access panel facing south bays (-Z) + mounting strut rails & conduit
    out.append(_box("cw-menu-back", mx0 - 0.56, ih + 0.72, mz0 - 0.118, mx0 + 0.56, ih + 2.06, mz0 - 0.102, p["steel_mid"], bevel=0.005))
    out.append(_box("cw-menu-back-trim-t", mx0 - 0.52, ih + 1.98, mz0 - 0.122, mx0 + 0.52, ih + 2.01, mz0 - 0.116, alu))
    out.append(_box("cw-menu-back-trim-b", mx0 - 0.52, ih + 0.77, mz0 - 0.122, mx0 + 0.52, ih + 0.80, mz0 - 0.116, alu))
    out.append(_box("cw-menu-back-trim-l", mx0 - 0.52, ih + 0.77, mz0 - 0.122, mx0 - 0.49, ih + 2.01, mz0 - 0.116, alu))
    out.append(_box("cw-menu-back-trim-r", mx0 + 0.49, ih + 0.77, mz0 - 0.122, mx0 + 0.52, ih + 2.01, mz0 - 0.116, alu))
    # Horizontal galvanized unistrut rear reinforcement channels & steel hex anchor bolts
    for sy_m in (ih + 1.04, ih + 1.72):
        out.append(_box(f"cw-menu-strut-{sy_m:.2f}", mx0 - 0.50, sy_m - 0.022, mz0 - 0.138, mx0 + 0.50, sy_m + 0.022, mz0 - 0.118, galv, bevel=0.003))
        for sx_m in (mx0 - 0.42, mx0 + 0.42):
            out.append(_hex_bolt(f"cw-menu-sbolt-{sy_m:.2f}-{sx_m:.2f}", sx_m, sy_m, mz0 - 0.146, 0.009, 0.008, bolt_mat, axis="Z"))
    out.append(_cyl("cw-menu-cond", mx0 - 0.24, ih, mz0 - 0.08, 0.016, 0.68, galv, segs=8))
    # Cantilevered overhead LED gooseneck hood luminaire bar
    for gx_arm in (-0.36, 0.36):
        out.append(_box(f"cw-menu-arm-{gx_arm:+.2f}", mx0 + gx_arm - 0.018, ih + 2.10, mz0 + 0.04, mx0 + gx_arm + 0.018, ih + 2.16, mz0 + 0.28, alu))
    out.append(_box("cw-menu-light", mx0 - 0.48, ih + 2.10, mz0 + 0.14, mx0 + 0.48, ih + 2.17, mz0 + 0.32, ss, bevel=0.008))
    out.append(_box("cw-menu-lens", mx0 - 0.42, ih + 2.092, mz0 + 0.17, mx0 + 0.42, ih + 2.104, mz0 + 0.29, p["led_troffer"]))

    # --- Overhead Clearance Gantry & Hanging Yellow PVC Pipe on Interlocking Steel Chains ---
    gx = P.CLEARANCE_GANTRY_X
    gz_w, gz_e = pz0 - 0.30, pz1 + 0.30
    for side, gz_p, sgn in (("w", gz_w, 1.0), ("e", gz_e, -1.0)):
        # Heavy dark weathered cast-iron anchor baseplate + black rubber ground gasket + 4 dark bolts
        out.append(_box(f"cw-gantry-gasket-{side}", gx - 0.185, 0.0, gz_p - 0.185, gx + 0.185, 0.006, gz_p + 0.185, rb, bevel=0.002))
        out.append(_box(f"cw-gantry-base-{side}", gx - 0.16, 0.006, gz_p - 0.16, gx + 0.16, 0.028, gz_p + 0.16, p["cast_iron"], bevel=0.004))
        for bx_g in (-0.12, 0.12):
            for bz_g in (-0.12, 0.12):
                out.append(_hex_bolt(f"cw-gantry-bolt-{side}-{bx_g:+.2f}-{bz_g:+.2f}", gx + bx_g, 0.028, gz_p + bz_g, 0.010, 0.016, p["steel_dark"]))
        # Heavy safety-yellow steel upright + black rubber bumper guard sleeve + welded top knee brace
        out.append(_box(f"cw-gantry-{side}", gx - 0.075, 0.025, gz_p - 0.075, gx + 0.075, 3.12, gz_p + 0.075, sy, bevel=0.008))
        out.append(_box(f"cw-gantry-rub-{side}", gx - 0.086, 0.22, gz_p - 0.086, gx + 0.086, 1.05, gz_p + 0.086, rb, bevel=0.006))
        brace_poly = [(gz_p + sgn * 0.075, 3.04), (gz_p + sgn * 0.34, 3.04), (gz_p + sgn * 0.075, 2.78)]
        out.append(mc.add_extruded_poly(f"cw-gantry-brace-{side}", brace_poly, "ZY", gx - 0.032, gx + 0.032, mat=sy, bevel=0.004))
    out.append(_box("cw-gantry-top", gx - 0.080, 3.04, gz_w - 0.085, gx + 0.080, 3.13, gz_e + 0.085, sy, bevel=0.008))

    # Hanging Heavy Yellow PVC Clearance Bar (`MAX CLEARANCE 7' 0"`) on interlocking stainless steel chains!
    # Bottom stays cleanly at `P.CLEARANCE_BAR_Y = 2.86 m` (>= 2.65 m clearance & matches collision box),
    # while keeping `CAR WASH` fascia lettering 100% unobstructed from low approach eye-level views.
    by0 = P.CLEARANCE_BAR_Y
    pipe_r = 0.062
    pipe_cy = by0 + pipe_r
    bar_z0, bar_z1 = pz0 + 0.12, pz1 - 0.12
    out.append(_cyl("cw-clear-pvc-pipe", gx, pipe_cy, bar_z0, pipe_r, bar_z1 - bar_z0, sy, segs=22, axis="Z"))
    # Molded black rubber impact end caps on both ends of the hanging yellow PVC clearance tube
    out.append(_cyl("cw-clear-cap-w", gx, pipe_cy, bar_z0 - 0.03, pipe_r + 0.006, 0.045, rb, segs=22, axis="Z"))
    out.append(_cyl("cw-clear-cap-e", gx, pipe_cy, bar_z1 - 0.015, pipe_r + 0.006, 0.045, rb, segs=22, axis="Z"))
    # Real interlocking stainless steel chains & U-bolt collar clamps suspending the PVC tube from the gantry beam
    for side, cz in (("w", pz0 + 0.42), ("e", pz1 - 0.42)):
        out.append(_cyl(f"cw-chain-collar-{side}", gx, pipe_cy, cz - 0.018, pipe_r + 0.008, 0.036, ss, segs=20, axis="Z"))
        out.append(_cyl(f"cw-chain-eye-b-{side}", gx, pipe_cy + pipe_r, cz, 0.010, 0.020, ch, segs=10))
        out.append(_cyl(f"cw-chain-eye-t-{side}", gx, 3.02, cz, 0.010, 0.022, ch, segs=10))
        out += _steel_chain(f"cw-chain-{side}", gx, pipe_cy + pipe_r + 0.010, 3.030, cz, ss)

    # Physical black hazard accent rings on the outer thirds of the hanging yellow PVC pipe
    for hz_s in (lane_z - 1.32, lane_z - 1.08, lane_z - 0.84, lane_z + 0.84, lane_z + 1.08, lane_z + 1.32):
        out.append(_cyl(f"cw-clear-band-{hz_s:.2f}", gx, pipe_cy, hz_s - 0.045, pipe_r + 0.003, 0.090, ec, segs=22, axis="Z"))

    # Crisp unstretched high-contrast UV0 `MAX CLEARANCE 7' 0"` + hazard chevron bar plate (aspect 4.9:1)
    out.append(_box("cw-clear-plate", gx - pipe_r - 0.014, by0 - 0.003, lane_z - 0.42, gx - pipe_r + 0.010, by0 + 0.158, lane_z + 0.42, sy, bevel=0.004))
    out.append(gc.add_uv_panel(
        "cw-clear-uv-f", (gx - pipe_r - 0.017, by0 + 0.078, lane_z), (-1.0, 0.0, 0.0),
        0.80, 0.154, mat=uv_signs, uv_rect=TC.UV_CLEARANCE_BAR,
    ))
    # Rear matching hazard label visible from inside tunnel (+X)
    out.append(_box("cw-clear-plate-r", gx + pipe_r - 0.010, by0 - 0.003, lane_z - 0.42, gx + pipe_r + 0.014, by0 + 0.158, lane_z + 0.42, sy, bevel=0.004))
    out.append(gc.add_uv_panel(
        "cw-clear-uv-r", (gx + pipe_r + 0.017, by0 + 0.078, lane_z), (1.0, 0.0, 0.0),
        0.80, 0.154, mat=uv_signs, uv_rect=TC.UV_CLEARANCE_BAR,
    ))

    return [o for o in out if o is not None]
