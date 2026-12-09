"""The convenience store exterior & lived-in interior, monumental backlit price
pylon, sculpted EV fast-chargers, outdoor ice/propane stations, and rear props.

Same conventions as `parts_site.py`: game coordinates (+X north along 19th Ave,
+Y up with Y = 0 at forecourt slab top, +Z east into the lot), deterministic
seeded RNG, one list of Blender objects per part.
"""

from __future__ import annotations

import math
import random
from typing import Any

import gas_common as gc
import market_common as mc
import params as P
from parts_site import _box, _cyl, _in_plane, _text

SEGMENTS = {
    "0": "abcdef", "1": "bc", "2": "abged", "3": "abgcd", "4": "fgbc",
    "5": "afgcd", "6": "afgedc", "7": "abc", "8": "abcdefg", "9": "abfgcd",
}


def _seven_seg(name: str, digit: str, center, right, up, normal, h: float, p: dict[str, Any], lit_mat=None, dim_mat=None) -> list[Any]:
    """One seven-segment LED digit: lit segments glow, unlit ones stay faintly visible."""
    out: list[Any] = []
    lit_mat = lit_mat or p["led_price"]
    dim_mat = dim_mat or p["led_price_dim"]
    w = h * 0.165
    W = h * 0.50
    hl = W - w
    boxes = {
        "a": (-hl * 0.5, h * 0.5 - w, hl * 0.5, h * 0.5),
        "g": (-hl * 0.5, -w * 0.5, hl * 0.5, w * 0.5),
        "d": (-hl * 0.5, -h * 0.5, hl * 0.5, -h * 0.5 + w),
        "f": (-W * 0.5, w * 0.5, -W * 0.5 + w, h * 0.5 - w * 0.5),
        "b": (W * 0.5 - w, w * 0.5, W * 0.5, h * 0.5 - w * 0.5),
        "e": (-W * 0.5, -h * 0.5 + w * 0.5, -W * 0.5 + w, -w * 0.5),
        "c": (W * 0.5 - w, -h * 0.5 + w * 0.5, W * 0.5, -w * 0.5),
    }
    lit = SEGMENTS.get(digit, "")
    for seg, (u0, v0, u1, v1) in boxes.items():
        d = 0.0045 if seg in lit else 0.003
        mat = lit_mat if seg in lit else dim_mat
        out.append(
            gc.add_quad(
                f"{name}-{seg}",
                [
                    _in_plane(center, right, up, normal, u0, v0, d),
                    _in_plane(center, right, up, normal, u1, v0, d),
                    _in_plane(center, right, up, normal, u1, v1, d),
                    _in_plane(center, right, up, normal, u0, v1, d),
                ],
                mat=mat,
            )
        )
    return out


def _modules(a: float, b: float) -> list[tuple[float, float]]:
    n = max(1, round((b - a) / P.STOREFRONT_MODULE))
    step = (b - a) / n
    return [(a + i * step, a + (i + 1) * step) for i in range(n)]


# --------------------------------------------------------------------------- shop
def build_shop(p: dict[str, Any]) -> list[Any]:
    out: list[Any] = []
    x0, x1 = P.SHOP_X
    z0, z1 = P.SHOP_Z
    t = P.SHOP_WALL_T
    top = P.SHOP_PARAPET_Y
    dado = P.SHOP_DADO_Y
    ochre_y = P.SHOP_OCHRE_Y
    corn_y = P.SHOP_CORNICE_Y
    corn_out = P.SHOP_CORNICE_OUT
    sf_top = P.STOREFRONT_TOP_Y
    pier = 0.90

    # Solid walls in smooth 4K architectural cast-concrete/stucco bands (`painted-concrete`),
    # articulated with anodized aluminum horizontal reveal channels & vertical control joints.
    def banded_wall(tag: str, ax0: float, az0: float, ax1: float, az1: float, y_start: float = 0.0) -> None:
        if y_start < dado:
            out.append(_box(f"{tag}-dado", ax0, y_start, az0, ax1, dado, az1, p["shop_dado"], bevel=0.006))
        mid_lo = max(y_start, dado)
        if mid_lo < ochre_y:
            out.append(_box(f"{tag}-mid", ax0, mid_lo, az0, ax1, ochre_y, az1, p["shop_mid"], bevel=0.006))
        out.append(_box(f"{tag}-upper", ax0, ochre_y, az0, ax1, corn_y, az1, p["ochre"], bevel=0.006))

    banded_wall("wall-rear", x0, z1 - t, x1, z1)
    banded_wall("wall-left", x0, z0, x0 + t, z1 - t)
    banded_wall("wall-right", x1 - t, z0, x1, z1 - t)
    banded_wall("pier-left", x0 + t, z0, x0 + pier, z0 + t)
    banded_wall("pier-right", x1 - pier, z0, x1 - t, z0 + t)
    banded_wall("front-band", x0 + pier, z0, x1 - pier, z0 + t, y_start=sf_top)

    # Architectural horizontal anodized reveal moldings & vertical panel control joints on
    # south (-X) and north (+X) walls so large exterior elevations never read as flat CGI slabs.
    for tag, wx_face, sgn in (("south", x0, -1.0), ("north", x1, 1.0)):
        xa, xb = (wx_face - 0.018, wx_face + 0.002) if sgn < 0 else (wx_face - 0.002, wx_face + 0.018)
        for ry_m in (dado, ochre_y):
            out.append(_box(f"{tag}-reveal-h-{ry_m:.2f}", xa, ry_m - 0.022, z0 - 0.008, xb, ry_m + 0.022, z1 + 0.008, p["alu"], bevel=0.004))
        for jz in (z0 + 2.10, z0 + 4.25, z0 + 6.40):
            out.append(_box(f"{tag}-joint-v-{jz:.2f}", xa + (0.008 if sgn < 0 else 0.0), P.SHOP_BASE_H, jz - 0.010, xb - (0.008 if sgn > 0 else 0.0), corn_y, jz + 0.010, p["alu"]))
    # Front horizontal reveal under ochre parapet
    out.append(_box("front-reveal-h", x0 - 0.008, ochre_y - 0.020, z0 - 0.016, x1 + 0.008, ochre_y + 0.020, z0 + 0.002, p["alu"], bevel=0.004))

    # Clean warm cream interior walls + ochre accent frieze + dark slate baseboard molding
    ix0, ix1 = x0 + t, x1 - t
    iz0, iz1 = z0 + t, z1 - t
    for tag, bx0, bz0, bx1, bz1 in (
        ("rear", ix0, iz1 - 0.02, ix1, iz1),
        ("left", ix0, iz0, ix0 + 0.02, iz1 - 0.02),
        ("right", ix1 - 0.02, iz0, ix1, iz1 - 0.02),
    ):
        out.append(_box(f"int-base-{tag}", bx0, 0.03, bz0, bx1, 0.16, bz1, p["counter"]))
        out.append(_box(f"int-wall-{tag}", bx0, 0.16, bz0, bx1, 2.55, bz1, p["int_wall_cream"]))
        out.append(_box(f"int-frieze-{tag}", bx0, 2.55, bz0, bx1, P.INTERIOR_CEIL_Y, bz1, p["int_wall_accent"]))

    # Storefront sill under the glass
    out.append(_box("front-sill-l", x0 + pier, 0.0, z0, P.DOOR_X[0] - 0.03, P.GLAZE_Y[0], z0 + t, p["precast"], bevel=0.006))
    out.append(_box("front-sill-r", P.DOOR_X[1] + 0.03, 0.0, z0, x1 - pier, P.GLAZE_Y[0], z0 + t, p["precast"], bevel=0.006))

    # Proud overhanging grey precast parapet cornice & coping cap
    out.append(_box("cornice-rear", x0 - corn_out, corn_y, z1 - t, x1 + corn_out, top, z1 + corn_out, p["precast"], bevel=0.010, segs=2))
    out.append(_box("cornice-front", x0 - corn_out, corn_y, z0 - corn_out, x1 + corn_out, top, z0 + t, p["precast"], bevel=0.010, segs=2))
    out.append(_box("cornice-left", x0 - corn_out, corn_y, z0 + t, x0 + t, top, z1 - t, p["precast"], bevel=0.010, segs=2))
    out.append(_box("cornice-right", x1 - t, corn_y, z0 + t, x1 + corn_out, top, z1 - t, p["precast"], bevel=0.010, segs=2))

    # Base plinth proud of exposed walls
    out.append(_box("base-left", x0 - 0.035, 0.0, z0 - 0.035, x0, P.SHOP_BASE_H, z1 + 0.035, p["precast_weathered"], bevel=0.006))
    out.append(_box("base-right", x1, 0.0, z0 - 0.035, x1 + 0.035, P.SHOP_BASE_H, z1 + 0.035, p["precast_weathered"], bevel=0.006))
    out.append(_box("base-rear", x0 - 0.035, 0.0, z1, P.CARWASH_X[0], P.SHOP_BASE_H, z1 + 0.035, p["precast_weathered"], bevel=0.006))

    co = corn_out + 0.02
    out.append(_box("cap-rear", x0 - co, top, z1 - t - 0.02, x1 + co, top + 0.05, z1 + co, p["alu"], bevel=0.006))
    out.append(_box("cap-front", x0 - co, top, z0 - co, x1 + co, top + 0.05, z0 + t + 0.02, p["alu"], bevel=0.006))
    out.append(_box("cap-left", x0 - co, top, z0 + t + 0.02, x0 + t + 0.02, top + 0.05, z1 - t - 0.02, p["alu"], bevel=0.006))
    out.append(_box("cap-right", x1 - t - 0.02, top, z0 + t + 0.02, x1 + co, top + 0.05, z1 - t - 0.02, p["alu"], bevel=0.006))

    # Roof slab and bright warm terrazzo interior floor
    out.append(_box("roof", x0 + t, P.SHOP_ROOF_Y - 0.20, z0 + t, x1 - t, P.SHOP_ROOF_Y, z1 - t, p["roof"], bevel=0.01))
    out.append(_box("floor", x0 + t, 0.0, z0 + 0.12, x1 - t, 0.03, z1 - t, p["floor_tile"]))

    # Storefront aluminum curtain-wall mullions, low-diffuse Fresnel glass, ATM module,
    # hung UV0 window promo posters, illuminated OPEN neon sign & 24 HOURS decal!
    fz = z0 + 0.05
    fx0, fx1 = x0 + pier, x1 - pier
    dx0, dx1 = P.DOOR_X
    left = _modules(fx0, dx0 - 0.03)
    right = _modules(dx1 + 0.03, fx1)
    atm_index = min(range(len(right)), key=lambda i: abs((right[i][0] + right[i][1]) * 0.5 - P.ATM_X))
    all_mods = left + right

    # Select curated window bays for posters & illuminated OPEN sign (leaving plenty of open glass
    # to see the stocked gondolas, glowing beverage cooler wall & checkout counter inside!)
    poster_specs: dict[int, tuple[str, tuple[float, float, float, float]]] = {
        1: ("coffee", (8, 8, 332, 496)),          # South-side window: FRESH BREWED COFFEE $1.99
        3: ("drinks", (348, 8, 672, 496)),        # South-mid window: ICE COLD DRINKS 2 FOR $4
        len(left) + 1: ("wash", (688, 8, 1012, 496)),  # North of door: EXPRESS WASH SAVE $2
    }
    open_sign_idx = len(left) - 1  # Immediately south of the double entry doors!
    hours_decal_idx = len(left)    # Immediately north of the double entry doors!

    for mi, (a, b) in enumerate(all_mods):
        is_atm = mi == len(left) + atm_index
        cx_m = (a + b) * 0.5
        out.append(_box(f"mullion-{mi}", a - 0.032, 0.0, fz - 0.035, a + 0.032, sf_top, fz + 0.095, p["alu"], bevel=0.004))
        out.append(_box(f"bottom-rail-{mi}", a + 0.032, P.GLAZE_Y[0] - 0.06, fz - 0.035, b - 0.032, P.GLAZE_Y[0], fz + 0.095, p["alu"], bevel=0.004))
        out.append(_box(f"transom-bar-{mi}", a + 0.032, P.GLAZE_Y[1], fz - 0.035, b - 0.032, P.GLAZE_Y[1] + 0.072, fz + 0.095, p["alu"], bevel=0.004))
        out.append(_box(f"transom-glass-{mi}", a + 0.032, P.GLAZE_Y[1] + 0.072, fz + 0.022, b - 0.032, sf_top, fz + 0.034, p["glass"]))

        if is_atm:
            # Built-in commercial ATM wall enclosure with backlit UV0 UI screen
            out.append(_box("atm-panel", a + 0.032, P.GLAZE_Y[0], fz - 0.02, b - 0.032, P.GLAZE_Y[1], fz + 0.08, p["enamel_charcoal"], bevel=0.004))
            out.append(_box("atm-surround", cx_m - 0.34, 0.78, fz - 0.065, cx_m + 0.34, 1.82, fz - 0.02, p["brushed_stainless"], bevel=0.010, segs=2))
            out.append(_box("atm-hood", cx_m - 0.35, 1.76, fz - 0.16, cx_m + 0.35, 1.84, fz - 0.02, p["enamel_charcoal"], bevel=0.008))
            out.append(_box("atm-light", cx_m - 0.26, 1.745, fz - 0.14, cx_m + 0.26, 1.762, fz - 0.07, p["led_troffer"]))
            out.append(_box("atm-screen-bezel", cx_m - 0.23, 1.24, fz - 0.072, cx_m + 0.23, 1.56, fz - 0.060, p["enamel_charcoal"], bevel=0.004))
            out.append(gc.add_uv_panel("atm-uv-screen", (cx_m, 1.40, fz - 0.074), (0.0, 0.0, -1.0), 0.42, 0.28, p["uv_shop_posters_lit"], uv_px=(520, 8, 1012, 340)))
            for r in range(4):
                for c in range(3):
                    kx = cx_m - 0.08 + c * 0.065
                    ky = 1.15 - r * 0.045
                    out.append(_box(f"atm-key-{r}-{c}", kx - 0.020, ky - 0.014, fz - 0.074, kx + 0.020, ky + 0.014, fz - 0.064, p["brushed_stainless"], bevel=0.002))
            out.append(_box("atm-card-throat", cx_m + 0.10, 1.07, fz - 0.080, cx_m + 0.22, 1.14, fz - 0.062, p["enamel_charcoal"], bevel=0.004))
            out.append(_box("atm-card-led", cx_m + 0.12, 1.135, fz - 0.082, cx_m + 0.20, 1.148, fz - 0.076, p["led_green"]))
            out.append(_box("atm-cash", cx_m - 0.20, 0.85, fz - 0.074, cx_m + 0.20, 0.92, fz - 0.062, p["enamel_charcoal"], bevel=0.003))
        else:
            out.append(_box(f"glass-{mi}", a + 0.032, P.GLAZE_Y[0], fz + 0.022, b - 0.032, P.GLAZE_Y[1], fz + 0.034, p["glass"]))
            # Framed hung storefront promotional posters (just inside the clear glass)
            if mi in poster_specs:
                ptag, uv_px = poster_specs[mi]
                pw, ph = 0.78, 1.17
                py_c = 1.46
                pz_p = fz + 0.065
                out.append(_box(f"poster-frame-{ptag}", cx_m - pw * 0.5 - 0.022, py_c - ph * 0.5 - 0.022, pz_p, cx_m + pw * 0.5 + 0.022, py_c + ph * 0.5 + 0.022, pz_p + 0.018, p["alu"], bevel=0.004))
                out.append(gc.add_uv_panel(f"poster-uv-{ptag}", (cx_m, py_c, pz_p - 0.002), (0.0, 0.0, -1.0), pw, ph, p["uv_shop_posters"], uv_px=uv_px))
                for rx_w in (cx_m - pw * 0.36, cx_m + pw * 0.36):
                    out.append(_cyl(f"poster-wire-{ptag}-{rx_w:.2f}", rx_w, py_c + ph * 0.5 + 0.02, pz_p + 0.009, 0.004, P.GLAZE_Y[1] - (py_c + ph * 0.5 + 0.02), p["brushed_stainless"], segs=6))
            # Illuminated neon OPEN 24 HOURS sign suspended behind glass beside entry door
            if mi == open_sign_idx:
                ow, oh = 0.68, 0.45
                oy_c = 1.88
                oz_p = fz + 0.075
                out.append(_box("open-neon-box", cx_m - ow * 0.5 - 0.025, oy_c - oh * 0.5 - 0.025, oz_p, cx_m + ow * 0.5 + 0.025, oy_c + oh * 0.5 + 0.025, oz_p + 0.05, p["enamel_charcoal"], bevel=0.008))
                out.append(gc.add_uv_panel("open-neon-uv", (cx_m, oy_c, oz_p - 0.003), (0.0, 0.0, -1.0), ow, oh, p["uv_shop_posters_lit"], uv_px=(8, 8, 504, 340)))
                for rx_w in (cx_m - ow * 0.34, cx_m + ow * 0.34):
                    out.append(_cyl(f"open-neon-chain-{rx_w:.2f}", rx_w, oy_c + oh * 0.5 + 0.02, oz_p + 0.025, 0.004, P.GLAZE_Y[1] - (oy_c + oh * 0.5 + 0.02), p["chrome"], segs=6))
                # Entry hours & policy plate below the OPEN sign
                out.append(_box("door-hours-back", cx_m - 0.30, 1.18, fz + 0.048, cx_m + 0.30, 1.48, fz + 0.056, p["alu"], bevel=0.003))
                out.append(gc.add_uv_panel("door-hours-uv", (cx_m, 1.33, fz + 0.046), (0.0, 0.0, -1.0), 0.56, 0.28, p["uv_shop_posters"], uv_px=(520, 772, 1012, 1016)))
            # "OPEN 24 HOURS" decal band on the bay immediately north of the doors
            if mi == hours_decal_idx:
                out.append(_box("hours-band-frame", cx_m - 0.56, 1.54, fz + 0.052, cx_m + 0.56, 2.10, fz + 0.062, p["alu"], bevel=0.004))
                out.append(gc.add_uv_panel("hours-band-uv", (cx_m, 1.82, fz + 0.049), (0.0, 0.0, -1.0), 1.08, 0.53, p["uv_shop_posters"], uv_px=(8, 512, 504, 756)))

    out.append(_box("mullion-end", fx1 - 0.032, 0.0, fz - 0.035, fx1 + 0.032, sf_top, fz + 0.095, p["alu"], bevel=0.004))
    out.append(_box("mullion-door-l", dx0 - 0.032, 0.0, fz - 0.035, dx0 + 0.032, sf_top, fz + 0.095, p["alu"], bevel=0.004))
    out.append(_box("mullion-door-r", dx1 - 0.032, 0.0, fz - 0.035, dx1 + 0.032, sf_top, fz + 0.095, p["alu"], bevel=0.004))

    # Double commercial glass entrance doors swung inward with full stainless push-bars,
    # vertical exterior pulls, overhead closers, threshold & ribbed rubber entry mat!
    for li, (hinge_x, yaw) in enumerate(((dx0 + 0.03, -P.DOOR_OPEN_DEG), (dx1 - 0.03, 180.0 + P.DOOR_OPEN_DEG))):
        st = P.DOOR_STILE
        leaf_w = P.DOOR_LEAF_W - 0.03
        parts = [
            _box(f"door-stile-l-{li}", 0.0, 0.02, -0.012, st, P.DOOR_H, 0.042, p["alu"], bevel=0.003),
            _box(f"door-stile-r-{li}", leaf_w - st, 0.02, -0.012, leaf_w, P.DOOR_H, 0.042, p["alu"], bevel=0.003),
            _box(f"door-rail-top-{li}", st, P.DOOR_H - 0.085, -0.012, leaf_w - st, P.DOOR_H, 0.042, p["alu"], bevel=0.003),
            _box(f"door-mid-rail-{li}", st, 0.94, -0.010, leaf_w - st, 1.00, 0.040, p["alu"], bevel=0.003),
            _box(f"door-kick-{li}", st, 0.02, -0.014, leaf_w - st, 0.27, 0.044, p["brushed_stainless"], bevel=0.003),
            _box(f"door-glass-bot-{li}", st, 0.27, 0.012, leaf_w - st, 0.94, 0.024, p["glass"]),
            _box(f"door-glass-top-{li}", st, 1.00, 0.012, leaf_w - st, P.DOOR_H - 0.085, 0.024, p["glass"]),
            # Exterior vertical brushed-stainless pull handle
            _cyl(f"door-pull-{li}", leaf_w - st - 0.09, 0.92, -0.062, 0.014, 0.44, p["brushed_stainless"], segs=10),
            # Interior horizontal panic push-bar spanning the leaf width
            _box(f"door-pushbar-{li}", st + 0.05, 0.96, 0.052, leaf_w - st - 0.05, 1.02, 0.095, p["brushed_stainless"], bevel=0.006),
            _box(f"door-pushbar-l-{li}", st + 0.05, 0.96, 0.038, st + 0.11, 1.02, 0.060, p["alu"]),
            _box(f"door-pushbar-r-{li}", leaf_w - st - 0.11, 0.96, 0.038, leaf_w - st - 0.05, 1.02, 0.060, p["alu"]),
            _box(f"door-closer-{li}", 0.06, P.DOOR_H - 0.075, -0.055, 0.36, P.DOOR_H - 0.012, -0.012, p["alu"], bevel=0.004),
        ]
        for py in (0.95, 1.33):
            parts.append(_box(f"door-pull-standoff-{li}-{py:.2f}", leaf_w - st - 0.10, py - 0.010, -0.062, leaf_w - st - 0.08, py + 0.010, -0.010, p["brushed_stainless"]))
        for o in parts:
            gc.place(o, (hinge_x, 0.0, fz), yaw_deg=yaw)
        out += parts
    out.append(_box("door-head", dx0 + 0.032, P.DOOR_H, fz - 0.035, dx1 - 0.032, P.DOOR_H + 0.065, fz + 0.095, p["alu"], bevel=0.004))
    out.append(_box("door-transom", dx0 + 0.032, P.DOOR_H + 0.065, fz + 0.022, dx1 - 0.032, P.GLAZE_Y[1], fz + 0.034, p["glass"]))
    out.append(_box("door-transom-bar", dx0 + 0.032, P.GLAZE_Y[1], fz - 0.035, dx1 - 0.032, P.GLAZE_Y[1] + 0.072, fz + 0.095, p["alu"], bevel=0.004))
    out.append(_box("door-transom-glass", dx0 + 0.032, P.GLAZE_Y[1] + 0.072, fz + 0.022, dx1 - 0.032, sf_top, fz + 0.034, p["glass"]))
    out.append(_box("door-threshold", dx0, 0.0, fz - 0.06, dx1, 0.022, fz + 0.14, p["brushed_stainless"], bevel=0.004))
    out.append(_box("entry-mat", dx0 + 0.12, 0.03, z0 + 0.28, dx1 - 0.12, 0.044, z0 + 1.56, p["molded_rubber"], bevel=0.004))

    # Illuminated storefront fascia sign band ("FOGLINE MARKET") on enameled metal
    band_mid = (P.SIGN_BAND_Y[0] + P.SIGN_BAND_Y[1]) * 0.5
    out.append(_box("sign-band", fx0, P.SIGN_BAND_Y[0], z0 - 0.032, fx1, P.SIGN_BAND_Y[1], z0 + 0.01, p["brand"], bevel=0.006))
    out.append(_box("sign-band-trim-top", fx0, P.SIGN_BAND_Y[1], z0 - 0.038, fx1, P.SIGN_BAND_Y[1] + 0.044, z0 + 0.01, p["accent"]))
    out.append(_box("sign-band-trim-bot", fx0, P.SIGN_BAND_Y[0] - 0.024, z0 - 0.036, fx1, P.SIGN_BAND_Y[0], z0 + 0.01, p["alu"]))
    out.append(_text("shop-letters", "FOGLINE MARKET", ((fx0 + fx1) * 0.5, band_mid, z0 - 0.032), (0.0, 0.0, -1.0), 0.46, p["sign_letters"], extrude=0.05))
    for i, lx in enumerate((fx0 + 1.40, (fx0 + fx1) * 0.5, fx1 - 1.40)):
        out.append(_box(f"sign-wash-{i}", lx - 0.32, P.SIGN_BAND_Y[1] + 0.06, z0 - 0.24, lx + 0.32, P.SIGN_BAND_Y[1] + 0.105, z0 - 0.14, p["alu"], bevel=0.006))
        out.append(_box(f"sign-wash-lens-{i}", lx - 0.27, P.SIGN_BAND_Y[1] + 0.055, z0 - 0.23, lx + 0.27, P.SIGN_BAND_Y[1] + 0.062, z0 - 0.15, p["led_troffer"]))

    # Rooftop solar array, HVAC, condenser, vents & roof hatch
    ry = P.SHOP_ROOF_Y
    pw, pd = P.SOLAR_PANEL
    tilt = math.radians(P.SOLAR_TILT_DEG)
    rise = pd * math.sin(tilt)
    run = pd * math.cos(tilt)
    n_col = P.SOLAR_COLS
    gap = 0.05
    x_start = (x0 + x1) * 0.5 - (n_col * pw + (n_col - 1) * gap) * 0.5
    for r in range(P.SOLAR_ROWS):
        zc = z0 + 2.15 + r * 2.15
        for c in range(n_col):
            xa = x_start + c * (pw + gap)
            xb = xa + pw
            zl, zh = zc - run * 0.5, zc + run * 0.5
            yl, yh = ry + 0.14, ry + 0.14 + rise
            out.append(gc.add_slab(f"solar-{r}-{c}", [(xa, yl, zl), (xb, yl, zl), (xb, yh, zh), (xa, yh, zh)], 0.04, mat=p["solar_cell"], mat_side=p["alu"], bevel=0.004))
        for rz in (zc - run * 0.35, zc + run * 0.35):
            out.append(_box(f"solar-rail-{r}-{rz:.2f}", x_start - 0.05, ry + 0.03, rz - 0.02, x_start + n_col * (pw + gap) - gap + 0.05, ry + 0.11, rz + 0.02, p["alu"]))
        for c in range(0, n_col + 1, 3):
            xa = x_start + c * (pw + gap) - 0.02
            out.append(_box(f"solar-foot-{r}-{c}", xa, ry, zc + run * 0.35 - 0.05, xa + 0.04, ry + 0.03, zc + run * 0.35 + 0.05, p["steel_dark"]))
    out.append(_box("hvac-plinth", x0 + 2.3, ry, z1 - 2.4, x0 + 4.1, ry + 0.12, z1 - 1.2, p["precast"], bevel=0.01))
    out.append(_box("hvac", x0 + 2.4, ry + 0.12, z1 - 2.3, x0 + 4.0, ry + 1.02, z1 - 1.3, p["steel_light"], bevel=0.02, segs=2))
    out.append(_cyl("hvac-fan", x0 + 3.2, ry + 1.02, z1 - 1.8, 0.36, 0.05, p["grate"], segs=28))
    out.append(_cyl("hvac-fan-ring", x0 + 3.2, ry + 1.02, z1 - 1.8, 0.40, 0.035, p["steel_dark"], segs=28))
    for i, vx in enumerate((x0 + 5.0, x0 + 5.6, x0 + 6.2)):
        out.append(_cyl(f"roof-vent-{i}", vx, ry, z1 - 1.0, 0.055, 0.55, p["steel_light"], segs=14))
        out.append(_cyl(f"roof-vent-cap-{i}", vx, ry + 0.55, z1 - 1.0, 0.09, 0.08, p["steel_dark"], segs=14, r_top=0.04))
    out.append(_box("roof-hatch", x1 - 5.0, ry, z1 - 2.3, x1 - 4.1, ry + 0.24, z1 - 1.4, p["steel_light"], bevel=0.012))
    out.append(_box("inverter", x1 - 3.0, ry, z0 + 0.9, x1 - 2.5, ry + 0.62, z0 + 1.2, p["steel_light"], bevel=0.012))
    out.append(mc.add_tube_path("inverter-conduit", [(x1 - 2.75, ry + 0.3, z0 + 1.2), (x1 - 2.75, ry + 0.06, z0 + 1.5), (x1 - 2.75, ry + 0.06, z0 + 1.9)], radius=0.02, segments=8, mat=p["steel_dark"]))
    out.append(_box("condenser-pad", x0 + 7.2, ry, z1 - 2.35, x0 + 8.6, ry + 0.10, z1 - 1.55, p["precast"], bevel=0.01))
    out.append(_box("condenser", x0 + 7.3, ry + 0.10, z1 - 2.28, x0 + 8.5, ry + 1.05, z1 - 1.62, p["steel_light"], bevel=0.016, segs=2))
    out.append(_cyl("condenser-fan", x0 + 7.9, ry + 1.05, z1 - 1.95, 0.26, 0.03, p["grate"], segs=24))

    # Hero Sculpted 150 kW DC Fast EV Chargers on the shop's south wall (-X facing parking stalls):
    # Glowing cyan status bar, backlit UV0 touchscreen UI, dual holstered CCS1/NACS handles +
    # draped thick rubber cables, protective yellow bollards, and crisp California EV ONLY signs!
    wx = x0
    for i, ez in enumerate(P.EV_ZS):
        # Bolted steel concrete curb plinth + protective yellow corner bollards flanking each pedestal
        out.append(_box(f"ev-plinth-{i}", wx - 0.36, 0.0, ez - 0.38, wx, 0.12, ez + 0.38, p["precast_weathered"], bevel=0.010))
        for side_b, bz_off in (("w", -0.52), ("e", 0.52)):
            out.append(_cyl(f"ev-bollard-base-{i}-{side_b}", wx - 0.34, 0.0, ez + bz_off, 0.075, 0.022, p["cast_iron"], segs=12))
            out.append(_cyl(f"ev-bollard-{i}-{side_b}", wx - 0.34, 0.022, ez + bz_off, 0.056, 0.88, p["safety_yellow"], segs=14))
            out.append(_cyl(f"ev-bollard-cap-{i}-{side_b}", wx - 0.34, 0.90, ez + bz_off, 0.058, 0.03, p["enamel_charcoal"], segs=14, r_top=0.044))
        # Sculpted two-tone commercial DC fast-charger body (dark charcoal frame + silver side cheeks + crown)
        out.append(_box(f"ev-body-{i}", wx - 0.32, 0.12, ez - 0.34, wx, P.EV_H - 0.16, ez + 0.34, p["enamel_charcoal"], bevel=0.024, segs=2))
        out.append(_box(f"ev-face-plate-{i}", wx - 0.335, 0.22, ez - 0.30, wx - 0.31, P.EV_H - 0.20, ez + 0.30, p["enamel_silver"], bevel=0.012, segs=2))
        out.append(_box(f"ev-crown-{i}", wx - 0.35, P.EV_H - 0.16, ez - 0.36, wx, P.EV_H + 0.04, ez + 0.36, p["enamel_charcoal"], bevel=0.020, segs=2))
        # Glowing cyan LED status bar wrapping the front & sides of the charger crown
        out.append(_box(f"ev-cyan-bar-f-{i}", wx - 0.356, P.EV_H - 0.08, ez - 0.31, wx - 0.345, P.EV_H - 0.035, ez + 0.31, p["led_cyan"]))
        out.append(_box(f"ev-cyan-bar-w-{i}", wx - 0.34, P.EV_H - 0.08, ez - 0.365, wx - 0.10, P.EV_H - 0.035, ez - 0.355, p["led_cyan"]))
        out.append(_box(f"ev-cyan-bar-e-{i}", wx - 0.34, P.EV_H - 0.08, ez + 0.355, wx - 0.10, P.EV_H - 0.035, ez + 0.365, p["led_cyan"]))
        # Non-backlit cabinet livery header (`FOGLINE CHARGE 150 kW`, Tile E of `gas-uv-ev-air`)
        out.append(gc.add_uv_panel(f"ev-uv-brand-{i}", (wx - 0.338, 1.56, ez), (-1.0, 0.0, 0.0), 0.56, 0.132, p["uv_ev_air"], uv_px=(8, 780, 772, 1016)))
        # Backlit 150 kW portrait touchscreen UI (`gas-uv-pylon` Bottom-Right, exact 1:1!)
        out.append(_box(f"ev-screen-bezel-{i}", wx - 0.346, 0.96, ez - 0.16, wx - 0.332, 1.40, ez + 0.16, p["enamel_black"], bevel=0.005))
        out.append(gc.add_uv_panel(f"ev-uv-screen-{i}", (wx - 0.348, 1.18, ez), (-1.0, 0.0, 0.0), 0.27, 0.40, p["uv_pylon"], uv_px=(752, 624, 1016, 1016)))
        # Contactless card tap module & E-stop button below screen
        out.append(_box(f"ev-tap-{i}", wx - 0.348, 0.78, ez - 0.08, wx - 0.332, 0.90, ez + 0.08, p["enamel_charcoal"], bevel=0.005))
        out.append(_box(f"ev-tap-led-{i}", wx - 0.351, 0.875, ez - 0.04, wx - 0.346, 0.888, ez + 0.04, p["led_cyan"]))
        # Dual holstered CCS1 (-Z) and NACS (+Z) ergonomic handles + thick draped rubber cables!
        for side_h, sz_h in (("ccs", -1.0), ("nacs", 1.0)):
            hz_c = ez + sz_h * 0.36
            out.append(_box(f"ev-holster-{i}-{side_h}", wx - 0.24, 0.86, hz_c - 0.045, wx - 0.06, 1.14, hz_c + 0.045, p["enamel_charcoal"], bevel=0.008))
            # Sculpted pistol-grip charging handle with cyan collar ring
            out.append(_box(f"ev-handle-body-{i}-{side_h}", wx - 0.22, 0.92, hz_c - 0.028, wx - 0.10, 1.12, hz_c + 0.028, p["molded_rubber"], bevel=0.008))
            out.append(_box(f"ev-handle-grip-{i}-{side_h}", wx - 0.25, 0.88, hz_c - 0.020, wx - 0.16, 1.04, hz_c + 0.020, p["enamel_charcoal"], bevel=0.006))
            out.append(_box(f"ev-handle-accent-{i}-{side_h}", wx - 0.23, 1.07, hz_c - 0.030, wx - 0.11, 1.10, hz_c + 0.030, p["led_cyan"]))
            # Overhead cable strain-relief exit + thick draped high-power liquid-cooled rubber cable
            cable_ctrl = [
                (wx - 0.14, 1.68, ez + sz_h * 0.34),
                (wx - 0.22, 1.38, ez + sz_h * 0.44),
                (wx - 0.26, 0.72, ez + sz_h * 0.48),
                (wx - 0.22, 0.30, ez + sz_h * 0.44),
                (wx - 0.18, 0.56, ez + sz_h * 0.39),
                (wx - 0.18, 0.90, hz_c),
            ]
            out.append(gc.add_hose(f"ev-cable-{i}-{side_h}", cable_ctrl, radius=0.017, mat=p["molded_rubber"], segments=10, steps=8))
        # Crisp California "ELECTRIC VEHICLE CHARGING ONLY" UV0 aluminum sign (`gas-uv-ev-air` Tile A)
        out.append(_box(f"ev-sign-back-{i}", wx - 0.022, 2.04, ez - 0.25, wx, 2.55, ez + 0.25, p["brushed_stainless"], bevel=0.004))
        out.append(gc.add_uv_panel(f"ev-uv-sign-{i}", (wx - 0.024, 2.295, ez), (-1.0, 0.0, 0.0), 0.48, 0.49, p["uv_ev_air"], uv_px=(8, 8, 496, 504)))

    # South wall utility service panel, EMT conduits, wall-pack luminaire & rainwater downpipe
    out.append(_box("meter", wx - 0.16, 1.30, z1 - 1.45, wx, 1.92, z1 - 0.95, p["steel_light"], bevel=0.010))
    out.append(_box("meter-window", wx - 0.166, 1.48, z1 - 1.35, wx - 0.158, 1.74, z1 - 1.05, p["glass_dark"]))
    out.append(_cyl("meter-conduit-1", wx - 0.06, 1.92, z1 - 1.25, 0.024, P.SHOP_ROOF_Y - 1.92, p["steel_light"], segs=10))
    out.append(_cyl("meter-conduit-2", wx - 0.06, 1.92, z1 - 1.12, 0.018, P.SHOP_ROOF_Y - 1.92, p["steel_light"], segs=10))
    out.append(_box("wall-light-housing", wx - 0.20, 2.74, (z0 + z1) * 0.5 - 0.32, wx, 2.90, (z0 + z1) * 0.5 + 0.32, p["alu"], bevel=0.012, segs=2))
    out.append(_box("wall-light-lens", wx - 0.17, 2.73, (z0 + z1) * 0.5 - 0.26, wx - 0.02, 2.745, (z0 + z1) * 0.5 + 0.26, p["led_troffer"]))
    out.append(_box("downpipe-south", wx - 0.10, 0.0, z1 - 0.40, wx - 0.02, P.SHOP_ROOF_Y, z1 - 0.30, p["alu"], bevel=0.006))
    out.append(_box("downpipe-north", x1 + 0.02, 0.0, z0 + 0.30, x1 + 0.10, P.SHOP_ROOF_Y, z0 + 0.40, p["alu"], bevel=0.006))

    # Hero Outdoor Bagged-Ice Merchandiser against shop front (north of entry):
    # Backlit icy-blue header, crisp side/kick graphics, crystal-clear frost doors showing
    # real stacked bags of ice glowing under cool interior LED strips + louvered bottom grille!
    ix0, ix1 = P.ICE_X
    iz0, iz1 = P.ICE_Z
    icx = (ix0 + ix1) * 0.5
    out.append(_box("ice-plinth", ix0, 0.0, iz0, ix1, 0.22, iz1, p["enamel_charcoal"], bevel=0.008))
    for vi in range(4):
        vy = 0.04 + vi * 0.042
        out.append(_box(f"ice-vent-{vi}", ix0 + 0.10, vy, iz0 - 0.006, ix1 - 0.10, vy + 0.016, iz0 + 0.005, p["alu"]))
    # Insulated rear/side/top white enameled shell (recessed open cavity in front behind doors!)
    out.append(_box("ice-back", ix0, 0.22, iz1 - 0.10, ix1, P.ICE_H - 0.36, iz1, p["enamel_white"], bevel=0.010))
    out.append(_box("ice-side-s", ix0, 0.22, iz0, ix0 + 0.08, P.ICE_H - 0.36, iz1, p["enamel_white"], bevel=0.010))
    out.append(_box("ice-side-n", ix1 - 0.08, 0.22, iz0, ix1, P.ICE_H - 0.36, iz1, p["enamel_white"], bevel=0.010))
    out.append(_box("ice-floor", ix0 + 0.08, 0.22, iz0 + 0.04, ix1 - 0.08, 0.28, iz1 - 0.10, p["cooler_white"]))
    # Glowing icy-blue header box + backlit UV0 `ICE` sign (`gas-uv-shop-posters-lit` Tile E)
    out.append(_box("ice-head", ix0 - 0.012, P.ICE_H - 0.38, iz0 - 0.015, ix1 + 0.012, P.ICE_H + 0.02, iz1, p["wash_blue"], bevel=0.014, segs=2))
    out.append(gc.add_uv_panel("ice-uv-header", (icx, P.ICE_H - 0.18, iz0 - 0.018), (0.0, 0.0, -1.0), 0.62, 0.38, p["uv_shop_posters_lit"], uv_px=(520, 696, 1012, 1016)))
    # Side graphic decal (`PACKAGED ICE`, Tile F of `gas-uv-shop-posters`) on south side facing canopy
    out.append(gc.add_uv_panel("ice-uv-side", (ix0 - 0.004, 1.06, (iz0 + iz1) * 0.5), (-1.0, 0.0, 0.0), 0.62, 0.31, p["uv_shop_posters"], uv_px=(8, 772, 504, 1016)))
    # Stacked frosty white/blue bags of ice visible inside through clear glass freezer doors!
    for row_i in range(4):
        for col_i in range(4):
            bx = ix0 + 0.16 + col_i * 0.36
            by = 0.30 + row_i * 0.29
            out.append(_box(f"ice-bag-{row_i}-{col_i}", bx, by, iz0 + 0.14, bx + 0.30, by + 0.24, iz1 - 0.16, p["text_white"], bevel=0.045, segs=2))
            out.append(_box(f"ice-bag-lbl-{row_i}-{col_i}", bx + 0.05, by + 0.07, iz0 + 0.135, bx + 0.25, by + 0.16, iz0 + 0.15, p["wash_blue"]))
    for d in range(2):
        da = ix0 + 0.06 + d * ((ix1 - ix0 - 0.12) * 0.5)
        db = da + (ix1 - ix0 - 0.12) * 0.5 - 0.03
        # Frame perimeter (4 bars so center glass is genuinely transparent!)
        ft = 0.045
        out.append(_box(f"ice-df-l-{d}", da, 0.24, iz0 - 0.025, da + ft, P.ICE_H - 0.40, iz0 + 0.01, p["alu"], bevel=0.004))
        out.append(_box(f"ice-df-r-{d}", db - ft, 0.24, iz0 - 0.025, db, P.ICE_H - 0.40, iz0 + 0.01, p["alu"], bevel=0.004))
        out.append(_box(f"ice-df-b-{d}", da + ft, 0.24, iz0 - 0.025, db - ft, 0.24 + ft, iz0 + 0.01, p["alu"], bevel=0.004))
        out.append(_box(f"ice-df-t-{d}", da + ft, P.ICE_H - 0.40 - ft, iz0 - 0.025, db - ft, P.ICE_H - 0.40, iz0 + 0.01, p["alu"], bevel=0.004))
        out.append(_box(f"ice-door-glass-{d}", da + ft, 0.24 + ft, iz0 - 0.012, db - ft, P.ICE_H - 0.40 - ft, iz0 - 0.002, p["glass_cooler"]))
        out.append(_box(f"ice-door-led-{d}", da + ft + 0.02, P.ICE_H - 0.46, iz0 + 0.01, db - ft - 0.02, P.ICE_H - 0.43, iz0 + 0.04, p["led_cooler"]))
        out.append(_cyl(f"ice-door-pull-{d}", db - 0.075, 0.86, iz0 - 0.060, 0.013, 0.34, p["chrome"], segs=10))

    # Hero Steel-Mesh PROPANE EXCHANGE Cage with 2-tier 20-lb tanks & DOT safety placard
    px0, px1 = P.PROPANE_X
    pz0, pz1 = P.PROPANE_Z
    pcx = (px0 + px1) * 0.5
    out.append(_box("propane-roof", px0 - 0.02, P.PROPANE_H - 0.02, pz0 - 0.02, px1 + 0.02, P.PROPANE_H + 0.02, pz1 + 0.02, p["steel_dark"], bevel=0.005))
    out.append(_box("propane-mid-shelf", px0 + 0.02, 0.62, pz0 + 0.02, px1 - 0.02, 0.645, pz1 - 0.02, p["steel_dark"]))
    out.append(_box("propane-bot-deck", px0 + 0.02, 0.01, pz0 + 0.02, px1 - 0.02, 0.035, pz1 - 0.02, p["steel_dark"]))
    for cx_p in (px0, px1):
        for cz_p in (pz0, pz1):
            out.append(_box(f"propane-post-{cx_p:.2f}-{cz_p:.2f}", cx_p - 0.022, 0.0, cz_p - 0.022, cx_p + 0.022, P.PROPANE_H, cz_p + 0.022, p["steel_dark"]))
    # Welded steel mesh grid bars across front & sides
    for py in (0.22, 0.42, 0.63, 0.84, 1.04):
        out.append(_box(f"propane-h-f-{py:.2f}", px0, py - 0.007, pz0 - 0.007, px1, py + 0.007, pz0 + 0.007, p["steel_dark"]))
        out.append(_box(f"propane-h-l-{py:.2f}", px0 - 0.007, py - 0.007, pz0, px0 + 0.007, py + 0.007, pz1, p["steel_dark"]))
        out.append(_box(f"propane-h-r-{py:.2f}", px1 - 0.007, py - 0.007, pz0, px1 + 0.007, py + 0.007, pz1, p["steel_dark"]))
    for k in range(1, 11):
        bx = px0 + k * (px1 - px0) / 11.0
        out.append(_box(f"propane-bar-{k}", bx - 0.006, 0.02, pz0 - 0.006, bx + 0.006, P.PROPANE_H - 0.02, pz0 + 0.006, p["steel_dark"]))
    # Crisp UV0 PROPANE EXCHANGE DOT placard (`gas-uv-shop-posters` Tile E)
    out.append(_box("propane-sign-plate", pcx - 0.44, P.PROPANE_H - 0.44, pz0 - 0.022, pcx + 0.44, P.PROPANE_H - 0.01, pz0 - 0.010, p["enamel_charcoal"], bevel=0.003))
    out.append(gc.add_uv_panel("propane-uv-sign", (pcx, P.PROPANE_H - 0.225, pz0 - 0.024), (0.0, 0.0, -1.0), 0.84, 0.41, p["uv_shop_posters"], uv_px=(520, 512, 1012, 756)))
    # 12 detailed white 20-lb propane tanks across 2 tiers (base ring + body + protective collar + brass OPD valve)
    for tier_i, ty0 in enumerate((0.035, 0.645)):
        for k in range(4):
            for m in range(2):
                if tier_i == 1 and m == 1 and k in (1, 3):
                    continue  # realistic partially exchanged cage!
                cx_t = px0 + 0.20 + k * 0.33
                cz_t = pz0 + 0.17 + m * 0.27
                out.append(_cyl(f"propane-foot-{tier_i}-{k}-{m}", cx_t, ty0, cz_t, 0.115, 0.035, p["enamel_grey"], segs=14))
                out.append(_cyl(f"propane-tank-{tier_i}-{k}-{m}", cx_t, ty0 + 0.035, cz_t, 0.138, 0.33, p["enamel_white"], segs=18))
                out.append(_cyl(f"propane-dome-{tier_i}-{k}-{m}", cx_t, ty0 + 0.365, cz_t, 0.138, 0.055, p["enamel_white"], segs=18, r_top=0.088))
                out.append(_cyl(f"propane-collar-{tier_i}-{k}-{m}", cx_t, ty0 + 0.415, cz_t, 0.082, 0.075, p["enamel_white"], segs=14))
                out.append(_cyl(f"propane-valve-{tier_i}-{k}-{m}", cx_t, ty0 + 0.445, cz_t, 0.018, 0.055, p["brass"], segs=10))
                out.append(_cyl(f"propane-wheel-{tier_i}-{k}-{m}", cx_t, ty0 + 0.495, cz_t, 0.034, 0.014, p["enamel_charcoal"], segs=8))

    # Two brushed-stainless U-loop bike racks beside the entrance
    for i, bx in enumerate((dx0 - 1.75, dx0 - 0.95)):
        hz = z0 - 0.80
        pts = [(bx, 0.0, hz), (bx, 0.55, hz)] + gc.arc_points(bx, 0.55, hz + 0.25, 0.25, 180.0, 0.0, plane="ZY", steps=10)[1:] + [(bx, 0.0, hz + 0.50)]
        out.append(mc.add_tube_path(f"bike-hoop-{i}", pts, radius=0.024, segments=10, mat=p["brushed_stainless"]))

    return [o for o in out if o is not None]


# ----------------------------------------------------------------------- interior
def build_interior(p: dict[str, Any]) -> list[Any]:
    out: list[Any] = []
    x0, x1 = P.SHOP_X
    z0, z1 = P.SHOP_Z
    t = P.SHOP_WALL_T
    rng = random.Random(20511)
    ceil = P.INTERIOR_CEIL_Y
    fy = 0.03
    ix0, ix1 = x0 + t, x1 - t
    iz0 = z0 + t
    iz1 = z1 - t

    # Suspended 2'x4' acoustic drop ceiling with real 3D metallic T-bar grid & linear LED troffers!
    out.append(_box("ceiling", ix0, ceil, iz0, ix1, ceil + 0.04, iz1, p["ceiling"]))
    # T-bar longitudinal (Z) runners every 1.22 m (4 ft) and cross-tees (X) every 0.61 m (2 ft)
    gx_t = ix0 + 0.61
    while gx_t < ix1 - 0.30:
        out.append(_box(f"tbar-z-{gx_t:.2f}", gx_t - 0.014, ceil - 0.012, iz0, gx_t + 0.014, ceil + 0.002, iz1, p["ceiling_grid"]))
        gx_t += 1.22
    gz_t = iz0 + 0.61
    while gz_t < iz1 - 0.30:
        out.append(_box(f"tbar-x-{gz_t:.2f}", ix0, ceil - 0.012, gz_t - 0.012, ix1, ceil + 0.002, gz_t + 0.012, p["ceiling_grid"]))
        gz_t += 0.61

    nx = max(2, round((ix1 - ix0 - 3.0) / 3.2))
    nz = max(2, round((iz1 - iz0 - 3.0) / 3.2))
    for ix in range(nx):
        tx = ix0 + 1.5 + (ix1 - ix0 - 3.0) * ix / (nx - 1)
        for iz in range(nz):
            tz = iz0 + 1.5 + (iz1 - iz0 - 3.0) * iz / (nz - 1)
            out.append(_box(f"troffer-frame-{ix}-{iz}", tx - 0.64, ceil - 0.032, tz - 0.19, tx + 0.64, ceil, tz + 0.19, p["ceiling_grid"], bevel=0.004))
            out.append(_box(f"troffer-lens-{ix}-{iz}", tx - 0.60, ceil - 0.036, tz - 0.15, tx + 0.60, ceil - 0.030, tz + 0.15, p["led_troffer"]))

    # Hanging overhead aisle category blade signs (`COLD DRINKS`, `SNACKS & CANDY`, `COFFEE & FRESH`)
    # suspended cleanly at y=2.54..2.84 m so they read clearly through the storefront windows!
    aisle_signs = (
        ("cold-drinks", 20.0, iz0 + 4.80, (8, 636, 336, 764)),
        ("snacks", 23.4, iz0 + 2.60, (348, 636, 676, 764)),
        ("coffee", 32.8, iz0 + 3.20, (688, 636, 1016, 764)),
    )
    for stag, sx_a, sz_a, uv_px in aisle_signs:
        sw, sh = 1.12, 0.42
        sy_c = 2.62
        out.append(_box(f"aisle-sign-box-{stag}", sx_a - sw * 0.5, sy_c - sh * 0.5, sz_a - 0.025, sx_a + sw * 0.5, sy_c + sh * 0.5, sz_a + 0.025, p["enamel_charcoal"], bevel=0.006))
        out.append(gc.add_uv_panel(f"aisle-sign-f-{stag}", (sx_a, sy_c, sz_a - 0.028), (0.0, 0.0, -1.0), sw - 0.04, sh - 0.04, p["uv_shop_retail"], uv_px=uv_px))
        out.append(gc.add_uv_panel(f"aisle-sign-b-{stag}", (sx_a, sy_c, sz_a + 0.028), (0.0, 0.0, 1.0), sw - 0.04, sh - 0.04, p["uv_shop_retail"], uv_px=uv_px))
        for rx_s in (sx_a - sw * 0.36, sx_a + sw * 0.36):
            out.append(_cyl(f"aisle-rod-{stag}-{rx_s:.2f}", rx_s, sy_c + sh * 0.5, sz_a, 0.006, ceil - (sy_c + sh * 0.5), p["brushed_stainless"], segs=6))

    # Four stocked retail gondolas with realistic-scale slim packaged merchandise wearing
    # crisp UV0 `gas-uv-shop-retail` product graphics right on their front faces (killing
    # chunky solid-color "paint buckets"!), plus UV0 shelf price-tag rails!
    snack_tiles = (
        (14, 18, 108, 248),     # NACHO CHIPS
        (114, 28, 208, 248),    # CLASSIC SALTED
        (214, 18, 308, 248),    # COOL RANCH
        (314, 28, 408, 248),    # SOUR ONION
        (414, 18, 508, 248),    # CHEESE PUFFS
        (514, 28, 608, 248),    # BERRY MIX
        (614, 18, 708, 248),    # BBQ CRISP
        (714, 28, 808, 248),    # SEA SALT
        (814, 18, 908, 248),    # CHOCO BITES
        (914, 28, 1008, 248),   # SWEET TART
    )
    box_tiles = (
        (14, 286, 110, 508),    # COOKIES
        (115, 286, 211, 508),   # CRACKERS
        (216, 286, 310, 508),   # 5W-30 MOTOR OIL
        (315, 286, 409, 508),   # WASHER FLUID
        (414, 286, 510, 508),   # GRANOLA
        (515, 286, 609, 508),   # JERKY
        (614, 286, 710, 508),   # TISSUES
        (715, 286, 809, 508),   # COFFEE
        (814, 286, 908, 508),   # PRETZEL
        (913, 286, 1007, 508),  # GUM
    )
    pkgs = [p[k] for k in ("pkg_red", "pkg_gold", "pkg_blue", "pkg_green", "pkg_white", "pkg_orange", "pkg_teal", "pkg_brown")]
    gz0, gz1 = P.GONDOLA_Z
    hw = P.GONDOLA_HALF_W
    for r, gx in enumerate(P.GONDOLA_XS):
        out.append(_box(f"gondola-kick-{r}", gx - hw + 0.02, fy, gz0, gx + hw - 0.02, fy + 0.08, gz1, p["shelf_dark"]))
        out.append(_box(f"gondola-base-{r}", gx - hw, fy + 0.08, gz0, gx + hw, fy + 0.16, gz1, p["shelf"], bevel=0.006))
        out.append(_box(f"gondola-spine-{r}", gx - 0.022, fy + 0.16, gz0, gx + 0.022, fy + 1.48, gz1, p["shelf"]))
        out.append(_box(f"gondola-top-{r}", gx - hw + 0.03, fy + 1.48, gz0, gx + hw - 0.03, fy + 1.52, gz1, p["shelf_dark"], bevel=0.006))
        out.append(_box(f"gondola-header-{r}", gx - hw + 0.04, fy + 1.52, gz0, gx + hw - 0.04, fy + 1.57, gz1, p["brand"]))
        for side in (-1, 1):
            for s, sy in enumerate((0.44, 0.74, 1.04, 1.34)):
                xa, xb = (gx + 0.022, gx + hw - 0.02) if side > 0 else (gx - hw + 0.02, gx - 0.022)
                out.append(_box(f"shelf-{r}-{side}-{s}", xa, fy + sy - 0.022, gz0 + 0.02, xb, fy + sy, gz1 - 0.02, p["shelf"]))
                xe = xb + 0.003 if side > 0 else xa - 0.003
                nrm_s = (1.0, 0.0, 0.0) if side > 0 else (-1.0, 0.0, 0.0)
                # Crisp UV0 shelf price-tag channel rail
                out.append(gc.add_uv_panel(f"price-uv-{r}-{side}-{s}", (xe, fy + sy - 0.018, (gz0 + gz1) * 0.5), nrm_s, gz1 - gz0 - 0.06, 0.038, p["uv_shop_retail"], uv_px=(8, 528, 1016, 624)))
                # Stepped 3D retail product blocks wearing crisp UV0 printed labels RIGHT ON THEIR OUTWARD FACES!
                tiles = snack_tiles if (r + s) % 2 == 0 else box_tiles
                n_bay = 4
                bay_len = (gz1 - gz0 - 0.12) / n_bay
                for bi in range(n_bay):
                    za_b = gz0 + 0.06 + bi * bay_len
                    zb_b = za_b + bay_len - 0.04
                    depth_b = rng.uniform(0.18, 0.28)
                    hgt_b = rng.uniform(0.16, 0.21)
                    xa2, xb2 = (gx + 0.04, gx + 0.04 + depth_b) if side > 0 else (gx - 0.04 - depth_b, gx - 0.04)
                    out.append(_box(f"prod-blk-{r}-{side}-{s}-{bi}", xa2, fy + sy, za_b, xb2, fy + sy + hgt_b, zb_b, p["shelf_dark"], bevel=0.004))
                    x_face = xb2 + 0.003 if side > 0 else xa2 - 0.003
                    # 4 individual printed product fronts per bay so labels read sharp & unstretched!
                    w_sub = (zb_b - za_b) / 4.0
                    for sub_i in range(4):
                        zc_sub = za_b + (sub_i + 0.5) * w_sub
                        uv_t = tiles[(r * 3 + s * 2 + bi * 4 + sub_i) % len(tiles)]
                        out.append(gc.add_uv_panel(f"prod-uv-{r}-{side}-{s}-{bi}-{sub_i}", (x_face, fy + sy + hgt_b * 0.5, zc_sub), nrm_s, w_sub - 0.008, hgt_b - 0.008, p["uv_shop_retail"], uv_px=uv_t))

        # Storefront-facing (-Z) & rear (+Z) STOCKED END-CAP DISPLAYS with UV0 printed packages!
        for e, (ez, nrm_e) in enumerate(((gz0, (0.0, 0.0, -1.0)), (gz1, (0.0, 0.0, 1.0)))):
            out.append(_box(f"endcap-back-{r}-{e}", gx - hw + 0.02, fy, ez - 0.02, gx + hw - 0.02, fy + 1.48, ez + 0.02, p["shelf_dark"], bevel=0.005))
            if e == 0:
                out.append(_box(f"endcap-hdr-{r}", gx - hw + 0.02, fy + 1.48, ez - 0.28, gx + hw - 0.02, fy + 1.58, ez + 0.02, p["accent"], bevel=0.006))
                for es, esy in enumerate((0.20, 0.54, 0.88, 1.20)):
                    out.append(_box(f"ec-shelf-{r}-{es}", gx - hw + 0.03, fy + esy - 0.02, ez - 0.28, gx + hw - 0.03, fy + esy, ez - 0.02, p["shelf"]))
                    out.append(gc.add_uv_panel(f"ec-price-{r}-{es}", (gx, fy + esy - 0.016, ez - 0.284), (0.0, 0.0, -1.0), hw * 1.85, 0.038, p["uv_shop_retail"], uv_px=(8, 528, 1016, 624)))
                    # 5 realistic slim retail bags/cartons per shelf WEARING crisp UV0 printed graphics on their front!
                    tiles = snack_tiles if es in (1, 3) else box_tiles
                    for bi in range(5):
                        bw_i = 0.125
                        bx0 = gx - hw + 0.065 + bi * 0.145
                        bh_i = 0.21 if es in (1, 3) else 0.18
                        bd_i = 0.065 if es in (1, 3) else 0.095
                        zf_i = ez - 0.24 + (bi % 2) * 0.015
                        out.append(_box(f"ec-pkg-{r}-{es}-{bi}", bx0, fy + esy, zf_i, bx0 + bw_i, fy + esy + bh_i, zf_i + bd_i, p["shelf_dark"], bevel=0.005))
                        uv_t = tiles[(r * 4 + es * 3 + bi) % len(tiles)]
                        out.append(gc.add_uv_panel(f"ec-pkg-uv-{r}-{es}-{bi}", (bx0 + bw_i * 0.5, fy + esy + bh_i * 0.5, zf_i - 0.003), (0.0, 0.0, -1.0), bw_i - 0.006, bh_i - 0.006, p["uv_shop_retail"], uv_px=uv_t))

    # Hero Illuminated 10-Door Glass Beverage Cooler Wall along rear (+Z):
    # Bright white interior cavity, crystal-clear glass doors (`glass_cooler`), 5800K LED mullion
    # strips, 4 backlit "ICE COLD BEVERAGES" headers, and 5 tiers of colorful brand-grouped bottles & cans!
    n_doors = P.COOLER_DOORS
    dw = P.COOLER_DOOR_W
    cx0, cx1 = P.COOLER_X
    cz0, cz1 = iz1 - P.COOLER_DEPTH, iz1
    # Hollow open-front refrigerated cabinet shell (back, top, bottom, end walls — NOT a solid block!)
    out.append(_box("cooler-back", cx0, fy, cz1 - 0.08, cx1, fy + 2.34, cz1, p["cooler_white"]))
    out.append(_box("cooler-base", cx0, fy, cz0, cx1, fy + 0.16, cz1 - 0.08, p["shelf_dark"]))
    out.append(_box("cooler-side-s", cx0, fy, cz0, cx0 + 0.06, fy + 2.34, cz1 - 0.08, p["cooler_white"]))
    out.append(_box("cooler-side-n", cx1 - 0.06, fy, cz0, cx1, fy + 2.34, cz1 - 0.08, p["cooler_white"]))
    out.append(_box("cooler-soffit", cx0, fy + 2.24, cz0 - 0.04, cx1, fy + 2.66, cz1, p["enamel_charcoal"], bevel=0.010))
    # 4 crisp backlit "ICE COLD BEVERAGES" header lightboxes along the cooler soffit
    for hi in range(4):
        hx = cx0 + (cx1 - cx0) * (hi + 0.5) / 4.0
        out.append(gc.add_uv_panel(f"cooler-hdr-uv-{hi}", (hx, fy + 2.45, cz0 - 0.044), (0.0, 0.0, -1.0), 0.64, 0.40, p["uv_shop_posters_lit"], uv_px=(8, 696, 504, 1016)))

    # Brand-grouped beverage palette across the 10 doors (cola, water, sports, energy, citrus, tea, dairy, craft)
    door_drinks = (
        (p["pkg_red"], p["pkg_black"], p["pkg_white"]),        # Cola / Zero
        (p["pkg_blue"], p["pkg_teal"], p["pkg_white"]),        # Bottled water
        (p["pkg_orange"], p["pkg_lime"], p["pkg_red"]),        # Sports drinks
        (p["pkg_lime"], p["pkg_black"], p["pkg_silver"]),      # Energy drinks
        (p["pkg_gold"], p["pkg_amber"], p["pkg_green"]),       # Iced teas
        (p["pkg_green"], p["pkg_lime"], p["pkg_gold"]),        # Citrus / lemon-lime
        (p["pkg_pink"], p["pkg_purple"], p["pkg_orange"]),     # Sparkling juices
        (p["pkg_white"], p["pkg_blue"], p["pkg_brown"]),       # Dairy / cold brew
        (p["pkg_amber"], p["pkg_gold"], p["pkg_green"]),       # Beer / ales
        (p["pkg_silver"], p["pkg_blue"], p["pkg_red"]),        # Multipacks / seltzers
    )
    ft = 0.036
    for d in range(n_doors):
        da = cx0 + 0.04 + d * dw
        db = da + dw
        # Perimeter aluminum door frame (4 bars -> unobstructed crystal-clear glass view!)
        out.append(_box(f"cooler-fl-{d}", da + 0.01, fy + 0.16, cz0 - 0.032, da + 0.01 + ft, fy + 2.24, cz0 + 0.01, p["enamel_charcoal"], bevel=0.004))
        out.append(_box(f"cooler-fr-{d}", db - 0.01 - ft, fy + 0.16, cz0 - 0.032, db - 0.01, fy + 2.24, cz0 + 0.01, p["enamel_charcoal"], bevel=0.004))
        out.append(_box(f"cooler-fb-{d}", da + 0.01 + ft, fy + 0.16, cz0 - 0.032, db - 0.01 - ft, fy + 0.16 + ft, cz0 + 0.01, p["enamel_charcoal"], bevel=0.004))
        out.append(_box(f"cooler-ft-{d}", da + 0.01 + ft, fy + 2.24 - ft, cz0 - 0.032, db - 0.01 - ft, fy + 2.24, cz0 + 0.01, p["enamel_charcoal"], bevel=0.004))
        out.append(_box(f"cooler-glass-{d}", da + 0.01 + ft, fy + 0.16 + ft, cz0 - 0.014, db - 0.01 - ft, fy + 2.24 - ft, cz0 - 0.004, p["glass_cooler"]))
        out.append(_cyl(f"cooler-pull-{d}", db - 0.075, fy + 0.96, cz0 - 0.064, 0.012, 0.48, p["brushed_stainless"], segs=8))
        # Crisp vertical 5800K LED strips inside each mullion lighting the bottles directly!
        out.append(_box(f"cooler-led-{d}", da + 0.015, fy + 0.22, cz0 + 0.015, da + 0.042, fy + 2.18, cz0 + 0.035, p["led_cooler"]))
        pal_d = door_drinks[d % len(door_drinks)]
        for s, sy in enumerate((0.22, 0.60, 0.98, 1.36, 1.74)):
            out.append(_box(f"cooler-shelf-{d}-{s}", da + 0.04, fy + sy - 0.016, cz0 + 0.05, db - 0.04, fy + sy, cz1 - 0.09, p["shelf"]))
            bmat = pal_d[s % len(pal_d)]
            for b in range(7):
                bx = da + 0.085 + b * (dw - 0.17) / 6.0
                # Front row right behind the clear glass (plus cap!) so bottles read vibrantly!
                is_can = s in (2, 4)
                bh = 0.16 if is_can else 0.24
                br = 0.032 if is_can else 0.035
                out.append(_cyl(f"bottle-{d}-{s}-{b}", bx, fy + sy, cz0 + 0.15, br, bh, bmat, segs=8))
                if not is_can:
                    out.append(_cyl(f"bottle-cap-{d}-{s}-{b}", bx, fy + sy + bh, cz0 + 0.15, 0.015, 0.032, p["text_white"], segs=6))
                else:
                    out.append(_cyl(f"can-top-{d}-{s}-{b}", bx, fy + sy + bh, cz0 + 0.15, br * 0.94, 0.008, p["pkg_silver"], segs=6))
                # Second back-row bottle for genuine refrigerated depth
                if b % 2 == 0:
                    out.append(_cyl(f"bottle-b-{d}-{s}-{b}", bx, fy + sy, cz0 + 0.28, br, bh, bmat, segs=6))

    # Focal Rear-Wall Self-Serve Fountain, Slushie & Coffee Island Bar (X = 25.45..30.35, Z = iz1 - 0.85..iz1)
    # Directly centered behind the open double glass entry doors — completely eliminating the blank rear wall!
    fb_x0, fb_x1 = 25.48, 30.32
    fb_z0, fb_z1 = iz1 - 0.82, iz1
    fb_cx = (fb_x0 + fb_x1) * 0.5
    out.append(_box("fbar-kick", fb_x0 + 0.04, fy, fb_z0 + 0.04, fb_x1 - 0.04, fy + 0.10, fb_z1, p["shelf_dark"]))
    out.append(_box("fbar-base", fb_x0, fy + 0.10, fb_z0, fb_x1, fy + 0.92, fb_z1, p["counter_wood"], bevel=0.008))
    out.append(_box("fbar-top", fb_x0 - 0.04, fy + 0.92, fb_z0 - 0.05, fb_x1 + 0.04, fy + 0.97, fb_z1, p["counter_top"], bevel=0.006))
    # Dark architectural tile/slate backsplash + illuminated overhead cafe soffit canopy + focal menu board!
    out.append(_box("fbar-backsplash", fb_x0, fy + 0.97, fb_z1 - 0.06, fb_x1, fy + 2.08, fb_z1, p["enamel_charcoal"]))
    out.append(_box("fbar-canopy", fb_x0 - 0.06, fy + 2.08, fb_z0 - 0.04, fb_x1 + 0.06, fy + 2.92, fb_z1, p["enamel_charcoal"], bevel=0.010))
    out.append(_box("fbar-canopy-trim", fb_x0 - 0.07, fy + 2.04, fb_z0 - 0.05, fb_x1 + 0.07, fy + 2.09, fb_z0 + 0.02, p["brand"]))
    out.append(_box("fbar-under-led", fb_x0 + 0.12, fy + 2.05, fb_z0 + 0.18, fb_x1 - 0.12, fy + 2.08, fb_z0 + 0.26, p["led_troffer"]))
    # Focal backlit FOGLINE CAFE & HOT GRILL menu board centered in the open doorway view!
    out.append(gc.add_uv_panel("fbar-menu-uv", (fb_cx, fy + 2.50, fb_z0 - 0.044), (0.0, 0.0, -1.0), 2.48, 0.78, p["uv_shop_posters_lit"], uv_px=(8, 356, 1012, 680)))
    # Left flanking backlit ICE COLD BEVERAGES panel & right flanking FRESH BREW panel on the canopy
    out.append(gc.add_uv_panel("fbar-cold-uv", (fb_x0 + 0.56, fy + 2.50, fb_z0 - 0.044), (0.0, 0.0, -1.0), 0.98, 0.62, p["uv_shop_posters_lit"], uv_px=(8, 696, 504, 1016)))
    out.append(gc.add_uv_panel("fbar-brew-uv", (fb_x1 - 0.56, fy + 2.50, fb_z0 - 0.044), (0.0, 0.0, -1.0), 0.98, 0.62, p["uv_shop_retail"], uv_px=(772, 776, 1016, 1016)))

    # 1) Commercial 8-Head Self-Serve Soda Fountain Dispenser (X = 25.65..27.10)
    out.append(_box("fountain-body", 25.68, fy + 0.97, fb_z0 + 0.14, 27.06, fy + 1.76, fb_z1 - 0.08, p["brushed_stainless"], bevel=0.012, segs=2))
    out.append(_box("fountain-recess", 25.74, fy + 1.04, fb_z0 + 0.10, 27.00, fy + 1.48, fb_z0 + 0.20, p["enamel_charcoal"]))
    out.append(_box("fountain-drip", 25.74, fy + 0.97, fb_z0 + 0.04, 27.00, fy + 1.03, fb_z0 + 0.22, p["grate"]))
    out.append(_box("fountain-hdr", 25.68, fy + 1.50, fb_z0 + 0.10, 27.06, fy + 1.88, fb_z0 + 0.26, p["wash_blue"], bevel=0.008))
    out.append(gc.add_uv_panel("fountain-hdr-uv", (26.37, fy + 1.69, fb_z0 + 0.096), (0.0, 0.0, -1.0), 0.58, 0.36, p["uv_shop_posters_lit"], uv_px=(8, 696, 504, 1016)))
    for fi in range(8):
        fx_v = 25.82 + fi * 0.155
        out.append(_cyl(f"fountain-nozzle-{fi}", fx_v, fy + 1.38, fb_z0 + 0.13, 0.016, 0.09, p["enamel_charcoal"], segs=8))
        out.append(_box(f"fountain-lever-{fi}", fx_v - 0.022, fy + 1.18, fb_z0 + 0.15, fx_v + 0.022, fy + 1.36, fb_z0 + 0.17, p["chrome"]))
    # Stacked fountain cup & lid carousel beside the soda machine
    for ci in range(3):
        out.append(_cyl(f"fbar-cup-{ci}", 27.24 + ci * 0.13, fy + 0.97, fb_z0 + 0.26, 0.045, 0.38, p["text_white"], segs=10, r_top=0.052))

    # 2) Focal 3-Barrel Glowing Frozen Slushie Machine dead center in the doorway (X = 27.68..28.62)!
    out.append(_box("fbar-slush-base", 27.68, fy + 0.97, fb_z0 + 0.10, 28.60, fy + 1.26, fb_z1 - 0.10, p["brushed_stainless"], bevel=0.010))
    out.append(_box("fbar-slush-hdr", 27.68, fy + 1.72, fb_z0 + 0.10, 28.60, fy + 2.00, fb_z1 - 0.12, p["wash_blue"], bevel=0.008))
    out.append(gc.add_uv_panel("fbar-slush-uv", (28.14, fy + 1.86, fb_z0 + 0.096), (0.0, 0.0, -1.0), 0.84, 0.26, p["uv_shop_retail"], uv_px=(520, 776, 764, 1016)))
    for bi, bcol in enumerate((p["pkg_red"], p["pkg_blue"], p["pkg_lime"])):
        bx_sl = 27.84 + bi * 0.30
        out.append(_box(f"fbar-slush-fill-{bi}", bx_sl - 0.10, fy + 1.26, fb_z0 + 0.18, bx_sl + 0.10, fy + 1.70, fb_z0 + 0.56, bcol, bevel=0.016))
        out.append(_box(f"fbar-slush-tank-{bi}", bx_sl - 0.115, fy + 1.26, fb_z0 + 0.15, bx_sl + 0.115, fy + 1.72, fb_z0 + 0.58, p["glass_acrylic"]))
        out.append(_box(f"fbar-slush-tap-{bi}", bx_sl - 0.02, fy + 1.18, fb_z0 + 0.09, bx_sl + 0.02, fy + 1.32, fb_z0 + 0.16, p["enamel_charcoal"]))

    # 3) Fresh-Brew Stainless Coffee Urn Bank & Acrylic Pastry Case (X = 28.76..30.22)
    for ui in range(3):
        ux_c = 28.94 + ui * 0.32
        out.append(_cyl(f"fbar-urn-{ui}", ux_c, fy + 0.97, fb_z0 + 0.38, 0.11, 0.48, p["brushed_stainless"], segs=14))
        out.append(_cyl(f"fbar-urn-lid-{ui}", ux_c, fy + 1.45, fb_z0 + 0.38, 0.115, 0.06, p["enamel_charcoal"], segs=14))
        out.append(_box(f"fbar-urn-tap-{ui}", ux_c - 0.016, fy + 1.10, fb_z0 + 0.22, ux_c + 0.016, fy + 1.16, fb_z0 + 0.28, p["enamel_charcoal"]))
        out.append(_box(f"fbar-urn-drip-{ui}", ux_c - 0.075, fy + 0.97, fb_z0 + 0.14, ux_c + 0.075, fy + 1.00, fb_z0 + 0.28, p["grate"]))
    # Illuminated clear-acrylic bakery & pastry showcase at the east end of the coffee bar
    out.append(_box("pastry-base", 29.78, fy + 0.97, fb_z0 + 0.12, 30.24, fy + 1.02, fb_z0 + 0.56, p["enamel_charcoal"]))
    out.append(_box("pastry-glass", 29.78, fy + 1.02, fb_z0 + 0.12, 30.24, fy + 1.50, fb_z0 + 0.56, p["glass_acrylic"]))
    for ps, psy in enumerate((1.16, 1.32)):
        out.append(_box(f"pastry-tray-{ps}", 29.82, fy + psy, fb_z0 + 0.16, 30.20, fy + psy + 0.016, fb_z0 + 0.52, p["brushed_stainless"]))
        for pi_p in range(3):
            out.append(_cyl(f"pastry-item-{ps}-{pi_p}", 29.90 + pi_p * 0.11, fy + psy + 0.016, fb_z0 + 0.34, 0.040, 0.045, p["pkg_amber"] if (ps + pi_p) % 2 == 0 else p["pkg_brown"], segs=8))

    # Hero Lived-In Checkout Counter: warm slatted wood front, quartz top, dual POS terminals,
    # clear acrylic sneeze guard, realistic UV0 impulse candy caddies, hot-dog roller grill,
    # backlit coffee/hot-food menu board & organized back-wall tobacco dispenser!
    kx0, kx1 = P.COUNTER_X
    cz0_c, cz1_c = P.COUNTER_Z
    out.append(_box("counter-kick", kx0 + 0.04, fy, cz0_c + 0.04, kx1 - 0.04, fy + 0.10, cz1_c - 0.04, p["shelf_dark"]))
    out.append(_box("counter-body", kx0, fy + 0.10, cz0_c, kx1, fy + 0.92, cz1_c, p["counter_wood"], bevel=0.010))
    out.append(_box("counter-top", kx0 - 0.06, fy + 0.92, cz0_c - 0.06, kx1 + 0.06, fy + 0.97, cz1_c + 0.06, p["counter_top"], bevel=0.008))
    # Sleek realistic-scale UV0 impulse snack & candy display rails along front of checkout counter
    for is_i, isy in enumerate((0.40, 0.66)):
        out.append(_box(f"imp-shelf-{is_i}", kx0 + 0.36, fy + isy, cz0_c - 0.14, kx1 - 0.36, fy + isy + 0.018, cz0_c, p["shelf_dark"]))
        out.append(gc.add_uv_panel(f"imp-price-{is_i}", ((kx0 + kx1) * 0.5, fy + isy + 0.008, cz0_c - 0.144), (0.0, 0.0, -1.0), kx1 - kx0 - 0.80, 0.030, p["uv_shop_retail"], uv_px=(8, 528, 1016, 624)))
        out.append(_box(f"imp-caddy-{is_i}", kx0 + 0.42, fy + isy + 0.018, cz0_c - 0.12, kx1 - 0.42, fy + isy + 0.16, cz0_c - 0.02, p["shelf_dark"], bevel=0.004))
        uv_row = (8, 8, 1016, 256) if is_i == 0 else (8, 268, 1016, 516)
        out.append(gc.add_uv_panel(f"imp-uv-{is_i}", ((kx0 + kx1) * 0.5, fy + isy + 0.09, cz0_c - 0.123), (0.0, 0.0, -1.0), kx1 - kx0 - 0.90, 0.132, p["uv_shop_retail"], uv_px=uv_row))
    # Dual POS checkout terminals + PIN pad readers + clear acrylic sneeze guard on stainless standoffs
    for pi, px_p in enumerate((kx0 + 1.15, kx0 + 2.65)):
        out.append(_box(f"pos-base-{pi}", px_p - 0.22, fy + 0.97, cz0_c + 0.20, px_p + 0.22, fy + 1.06, cz0_c + 0.50, p["enamel_charcoal"], bevel=0.006))
        out.append(_box(f"pos-neck-{pi}", px_p - 0.04, fy + 1.06, cz0_c + 0.34, px_p + 0.04, fy + 1.18, cz0_c + 0.42, p["enamel_charcoal"]))
        out.append(_box(f"pos-monitor-{pi}", px_p - 0.20, fy + 1.16, cz0_c + 0.30, px_p + 0.20, fy + 1.44, cz0_c + 0.34, p["enamel_charcoal"], bevel=0.005))
        out.append(_box(f"pos-screen-{pi}", px_p - 0.18, fy + 1.18, cz0_c + 0.296, px_p + 0.18, fy + 1.42, cz0_c + 0.302, p["screen"]))
        # Customer PIN pad terminal on swivel stand
        out.append(_cyl(f"pin-stand-{pi}", px_p + 0.36, fy + 0.97, cz0_c + 0.08, 0.024, 0.14, p["enamel_charcoal"], segs=8))
        out.append(_box(f"pin-pad-{pi}", px_p + 0.29, fy + 1.10, cz0_c + 0.02, px_p + 0.43, fy + 1.18, cz0_c + 0.15, p["enamel_charcoal"], bevel=0.005))
        out.append(_box(f"pin-screen-{pi}", px_p + 0.31, fy + 1.16, cz0_c + 0.04, px_p + 0.41, fy + 1.185, cz0_c + 0.10, p["screen_pay"]))
        # Clear acrylic sneeze guard shield
        out.append(_box(f"sneeze-guard-{pi}", px_p - 0.44, fy + 1.14, cz0_c - 0.01, px_p + 0.44, fy + 1.76, cz0_c + 0.004, p["glass_acrylic"]))
        for sx_g in (px_p - 0.38, px_p + 0.38):
            out.append(_cyl(f"sneeze-post-{pi}-{sx_g:.2f}", sx_g, fy + 0.97, cz0_c, 0.012, 0.78, p["brushed_stainless"], segs=8))

    # Hot-dog roller grill right on the north end of the checkout counter!
    gx_hd = kx1 - 1.15
    out.append(_box("grill-base", gx_hd, fy + 0.97, cz0_c + 0.06, gx_hd + 0.78, fy + 1.12, cz0_c + 0.56, p["brushed_stainless"], bevel=0.008))
    for ri in range(6):
        rz_r = cz0_c + 0.12 + ri * 0.072
        out.append(_cyl(f"grill-roller-{ri}", gx_hd + 0.05, fy + 1.135, rz_r, 0.014, 0.68, p["chrome"], segs=8, axis="X"))
        if ri in (1, 2, 4):
            for hi in range(3):
                hx_d = gx_hd + 0.10 + hi * 0.21
                out.append(_cyl(f"hotdog-{ri}-{hi}", hx_d, fy + 1.158, rz_r + 0.032, 0.013, 0.14, p["pkg_red"] if ri != 4 else p["pkg_amber"], segs=8, axis="X"))
    out.append(_box("grill-hood", gx_hd + 0.02, fy + 1.12, cz0_c + 0.04, gx_hd + 0.76, fy + 1.44, cz0_c + 0.32, p["glass_acrylic"], bevel=0.012))

    # Back counter, backlit Hot Food & Coffee Menu Board (3.10 m wide!), and UV0 Tobacco Rack!
    bz0, bz1 = P.BACK_COUNTER_Z
    out.append(_box("back-counter", kx0 + 0.2, fy, bz0, kx1 - 0.2, fy + 0.90, bz1, p["counter"], bevel=0.008))
    out.append(_box("back-counter-top", kx0 + 0.16, fy + 0.90, bz0 - 0.04, kx1 - 0.16, fy + 0.95, bz1 + 0.04, p["counter_top"], bevel=0.006))
    # Huge crisp backlit menu board mounted prominently on the rear wall above the checkout!
    mcx = (kx0 + kx1) * 0.5
    out.append(_box("menu-board-box", mcx - 1.58, fy + 1.98, iz1 - 0.10, mcx + 1.58, fy + 2.94, iz1, p["enamel_charcoal"], bevel=0.008))
    out.append(gc.add_uv_panel("menu-board-uv", (mcx, fy + 2.46, iz1 - 0.104), (0.0, 0.0, -1.0), 3.06, 0.92, p["uv_shop_posters_lit"], uv_px=(8, 356, 1012, 680)))
    # Organized dark-metallic tobacco & convenience rack directly under the menu board
    out.append(_box("tobacco-frame", mcx - 1.18, fy + 1.04, iz1 - 0.18, mcx + 1.18, fy + 1.92, iz1, p["enamel_charcoal"], bevel=0.008))
    out.append(gc.add_uv_panel("tobacco-uv", (mcx, fy + 1.48, iz1 - 0.184), (0.0, 0.0, -1.0), 2.28, 0.84, p["uv_shop_retail"], uv_px=(8, 776, 504, 1016)))

    # Self-Serve Coffee Bar & 3-Barrel Frozen Slushie Station (along the south wall + front coffee bar)
    fz0, fz1 = P.COFFEE_Z
    out.append(_box("coffee-counter", ix0, fy, fz0, ix0 + 0.78, fy + 0.90, fz1, p["counter_wood"], bevel=0.008))
    out.append(_box("coffee-top", ix0, fy + 0.90, fz0 - 0.04, ix0 + 0.84, fy + 0.95, fz1 + 0.04, p["counter_top"], bevel=0.006))
    # 3 stainless commercial coffee airpot urns + FRESH BREW UV0 backsplash sign
    out.append(_box("coffee-backsplash", ix0 + 0.02, fy + 1.56, fz0 + 0.15, ix0 + 0.08, fy + 2.20, fz0 + 1.15, p["enamel_charcoal"], bevel=0.006))
    out.append(gc.add_uv_panel("coffee-urn-uv", (ix0 + 0.084, fy + 1.88, fz0 + 0.65), (1.0, 0.0, 0.0), 0.92, 0.58, p["uv_shop_retail"], uv_px=(772, 776, 1016, 1016)))
    for ui in range(3):
        uz = fz0 + 0.30 + ui * 0.34
        out.append(_cyl(f"coffee-urn-{ui}", ix0 + 0.38, fy + 0.95, uz, 0.115, 0.48, p["brushed_stainless"], segs=16))
        out.append(_cyl(f"coffee-urn-lid-{ui}", ix0 + 0.38, fy + 1.43, uz, 0.120, 0.06, p["enamel_charcoal"], segs=16))
        out.append(_box(f"coffee-spigot-{ui}", ix0 + 0.49, fy + 1.08, uz - 0.018, ix0 + 0.56, fy + 1.14, uz + 0.018, p["enamel_charcoal"]))
        out.append(_box(f"coffee-drip-{ui}", ix0 + 0.46, fy + 0.95, uz - 0.08, ix0 + 0.62, fy + 0.98, uz + 0.08, p["grate"]))
    # Stacked cup & lid dispenser carousel
    for k in range(3):
        out.append(_cyl(f"coffee-cup-stack-{k}", ix0 + 0.36, fy + 0.95, fz0 + 1.38 + k * 0.15, 0.044, 0.36, p["text_white"], segs=12, r_top=0.048))
        out.append(_cyl(f"coffee-lid-stack-{k}", ix0 + 0.54, fy + 0.95, fz0 + 1.38 + k * 0.15, 0.046, 0.16, p["enamel_charcoal"], segs=12))
    # 3-Barrel Frozen Slushie Machine (`FROZEN CHILL`) at the east end of the coffee bar!
    sz_sl = fz1 - 0.92
    out.append(_box("slush-chassis", ix0 + 0.08, fy + 0.95, sz_sl, ix0 + 0.64, fy + 1.24, sz_sl + 0.78, p["brushed_stainless"], bevel=0.010))
    out.append(_box("slush-header", ix0 + 0.08, fy + 1.66, sz_sl, ix0 + 0.64, fy + 1.98, sz_sl + 0.78, p["wash_blue"], bevel=0.008))
    out.append(gc.add_uv_panel("slush-uv", (ix0 + 0.644, fy + 1.82, sz_sl + 0.39), (1.0, 0.0, 0.0), 0.72, 0.28, p["uv_shop_retail"], uv_px=(520, 776, 764, 1016)))
    for bi, bcol in enumerate((p["pkg_red"], p["pkg_blue"], p["pkg_lime"])):
        bz_b = sz_sl + 0.14 + bi * 0.25
        out.append(_box(f"slush-tank-{bi}", ix0 + 0.16, fy + 1.24, bz_b - 0.09, ix0 + 0.58, fy + 1.66, bz_b + 0.09, bcol, bevel=0.016))
        out.append(_box(f"slush-glass-{bi}", ix0 + 0.14, fy + 1.24, bz_b - 0.10, ix0 + 0.61, fy + 1.66, bz_b + 0.10, p["glass_acrylic"]))
        out.append(_box(f"slush-lever-{bi}", ix0 + 0.61, fy + 1.18, bz_b - 0.02, ix0 + 0.67, fy + 1.32, bz_b + 0.02, p["enamel_charcoal"]))

    # Ice-cream novelty chest freezer near the front window (north of entrance) with glass sliding top
    fx0, fx1 = P.FREEZER_X
    fz0_f, fz1_f = P.FREEZER_Z
    out.append(_box("freezer", fx0, fy, fz0_f, fx1, fy + 0.90, fz1_f, p["enamel_white"], bevel=0.014, segs=2))
    out.append(_box("freezer-rim", fx0 - 0.01, fy + 0.90, fz0_f - 0.01, fx1 + 0.01, fy + 0.94, fz1_f + 0.01, p["enamel_charcoal"], bevel=0.006))
    out.append(_box("freezer-top", fx0 + 0.05, fy + 0.935, fz0_f + 0.05, fx1 - 0.05, fy + 0.955, fz1_f - 0.05, p["glass_cooler"]))
    out.append(_box("freezer-band", fx0, fy + 0.68, fz0_f - 0.01, fx1, fy + 0.82, fz0_f, p["brand"]))

    # Rear stockroom door
    out.append(_box("stock-door-frame", ix1 - 2.66, fy, iz1 - 0.05, ix1 - 1.64, fy + 2.15, iz1, p["alu"]))
    out.append(_box("stock-door", ix1 - 2.60, fy, iz1 - 0.04, ix1 - 1.70, fy + 2.10, iz1, p["enamel_charcoal"], bevel=0.006))
    out.append(_cyl("stock-door-handle", ix1 - 2.48, fy + 0.95, iz1 - 0.075, 0.014, 0.14, p["brushed_stainless"], segs=10))

    return [o for o in out if o is not None]


# -------------------------------------------------------------------------- pylon
def build_pylon(p: dict[str, Any]) -> list[Any]:
    """Monumental 8.2 m Fogline price pylon at 19th Ave & Lincoln Way, matched directly to
    the real-world Wikimedia Commons photograph (`File:Shell gas station in San Francisco.jpg`):
    twin open brushed-aluminum structural posts anchored into a weathered concrete island pad,
    a sleek light brushed-silver aluminum cabinet with horizontal anodized reveal channels,
    neutral Fogline crest header on weathered off-white aluminum, clean `with Wash / Gasoline /
    without Wash` price face with recessed dark 7-segment red/green LED digit windows, and a
    restrained backlit CAR WASH banner.
    """
    out: list[Any] = []
    w, d = P.PYLON_W, P.PYLON_D
    hw, hd = w * 0.5, d * 0.5
    cy0, cy1 = P.PYLON_CABINET_Y

    # Weathered precast concrete island curb pad with bolted stainless post base flanges
    out.append(_box("pylon-pad", -P.PYLON_PAD_W * 0.5, 0.0, -P.PYLON_PAD_D * 0.5, P.PYLON_PAD_W * 0.5, P.PYLON_PAD_H, P.PYLON_PAD_D * 0.5, p["precast"], bevel=0.018, segs=2))
    # Twin open matte galvanized-steel structural round posts (matching the real 19th Ave SF pylon!)
    post_y0 = P.PYLON_PAD_H + 0.12
    out.append(_box("pylon-plinth", -hw + 0.10, P.PYLON_PAD_H, -hd - 0.04, hw - 0.10, post_y0, hd + 0.04, p["precast_weathered"], bevel=0.012, segs=2))
    for side, px_p in (("w", -0.68), ("e", 0.68)):
        out.append(_box(f"pylon-flange-{side}", px_p - 0.14, post_y0, -0.14, px_p + 0.14, post_y0 + 0.028, 0.14, p["cast_iron"], bevel=0.004))
        for bx in (-0.10, 0.10):
            for bz in (-0.10, 0.10):
                out.append(_cyl(f"pylon-bolt-{side}-{bx:+.2f}-{bz:+.2f}", px_p + bx, post_y0 + 0.028, bz, 0.011, 0.018, p["steel_dark"], segs=6))
        out.append(_cyl(f"pylon-post-{side}", px_p, post_y0 + 0.028, 0.0, 0.076, cy0 - post_y0 + 0.04, p["steel_light"], segs=20))
        # Collar flange where post enters the sign cabinet underside
        out.append(_cyl(f"pylon-collar-{side}", px_p, cy0 - 0.05, 0.0, 0.102, 0.055, p["alu"], segs=20))
    # Subtle lower horizontal cross-brace tube between twin posts
    out.append(_cyl("pylon-brace", -0.68, post_y0 + 0.36, 0.0, 0.032, 1.36, p["steel_light"], segs=14, axis="X"))

    # Sleek matte pale-silver painted aluminum sign cabinet (zero mirror-chrome slab sides!)
    out.append(_box("pylon-cabinet", -hw, cy0, -hd, hw, cy1, hd, p["enamel_silver"], bevel=0.016, segs=2))
    out.append(_box("pylon-side-w", -hw - 0.010, cy0 + 0.02, -hd + 0.01, -hw + 0.02, cy1 - 0.01, hd - 0.01, p["enamel_silver"], bevel=0.005))
    out.append(_box("pylon-side-e", hw - 0.02, cy0 + 0.02, -hd + 0.01, hw + 0.010, cy1 - 0.01, hd - 0.01, p["enamel_silver"], bevel=0.005))
    out.append(_box("pylon-cap", -hw - 0.024, cy1, -hd - 0.024, hw + 0.024, cy1 + 0.048, hd + 0.024, p["steel_light"], bevel=0.008, segs=2))
    # Crisp horizontal anodized aluminum panel divider channels between emblem, header & price rows
    for ry_ch in (2.66, 4.58):
        out.append(_box(f"pylon-chan-{ry_ch:.2f}", -hw - 0.012, ry_ch - 0.012, -hd - 0.007, hw + 0.012, ry_ch + 0.012, hd + 0.007, p["alu"]))

    # Grade badge pixel rects in `gas-uv-pylon` Top-Right (clean off-white aluminum face with dark crisp labels!)
    grade_uvs = (
        (584, 8, 1016, 148),    # Regular 87
        (584, 162, 1016, 302),  # Plus 89
        (584, 316, 1016, 456),  # Premium 91
        (584, 470, 1016, 610),  # Diesel #2
    )

    for face, n in (("f", (0.0, 0.0, -1.0)), ("b", (0.0, 0.0, 1.0))):
        fz = -hd if n[2] < 0 else hd
        s = -1.0 if n[2] < 0 else 1.0
        right, up = gc.face_basis(n)
        # 1. Clean matte light-silver/off-white aluminum backing board behind the 4 price rows
        out.append(_box(
            f"pylon-price-board-{face}",
            -hw + 0.07, 2.68, fz if s > 0 else fz - 0.006,
            hw - 0.07, 4.56, fz + 0.006 if s > 0 else fz,
            p["enamel_white"],
        ))
        # 2. Upper Cabinet (`FOGLINE` circular emblem + wordmark + with Wash | Gasoline | without Wash)
        out.append(gc.add_uv_panel(f"pylon-upper-uv-{face}", (0.0, 5.65, fz + s * 0.006), n, 2.08, 2.10, p["uv_pylon"], uv_px=(8, 8, 568, 610)))

        # 3. Four fuel price rows: [with Wash 7-seg] | [Grade Label] | [without Wash 7-seg] — exact 19th Ave SF layout!
        for ri, ((_grade, left_p, right_p), ry) in enumerate(zip(P.PYLON_ROWS, P.PYLON_ROW_Y)):
            led = p["led_price_green"] if ri == P.PYLON_DIESEL_ROW else p["led_price"]
            dim = p["led_price_dim"]
            # Center column: crisp dark grade label on light aluminum face (u = 0.0)
            out.append(gc.add_uv_panel(f"pylon-grade-uv-{face}-{ri}", (0.0, ry, fz + s * 0.010), n, 0.44, 0.20, p["uv_pylon"], uv_px=grade_uvs[ri]))

            # Left (with Wash, u = -0.65) & Right (without Wash, u = +0.65) recessed black LED price boxes
            for side, price, u_off in (("cash", left_p, -0.65), ("credit", right_p, 0.65)):
                cx_p = right[0] * u_off
                za, zb = (fz - 0.016, fz) if s < 0 else (fz, fz + 0.016)
                out.append(_box(f"pylon-pbox-{face}-{ri}-{side}", cx_p - 0.355, ry - 0.17, za, cx_p + 0.355, ry + 0.17, zb, p["enamel_black"], bevel=0.004))
                at = lambda u, v=0.0, k=0.003: _in_plane((cx_p, ry, fz + 0.016 * s), right, up, n, u, v, k)  # noqa: E731
                h = P.PYLON_DIGIT_H - 0.022
                u = -0.285
                for ci, ch in enumerate(price):
                    if ch == ".":
                        out.append(gc.add_quad(f"pylon-dot-{face}-{ri}-{side}", [at(u, -h * 0.5), at(u + 0.028, -h * 0.5), at(u + 0.028, -h * 0.5 + 0.028), at(u, -h * 0.5 + 0.028)], mat=led))
                        u += 0.050
                        continue
                    out += _seven_seg(f"pylon-dig-{face}-{ri}-{side}-{ci}", ch, at(u + h * 0.25), right, up, n, h, p, led, dim)
                    u += h * 0.50 + 0.030
                # Classic California 9/10 cent superscript (`⁹`) right beside the price!
                h9 = h * 0.46
                out += _seven_seg(f"pylon-nine-{face}-{ri}-{side}", "9", at(u + h9 * 0.22, h * 0.25), right, up, n, h9, p, led, dim)

        # 4. Bottom restrained "CAR WASH • OPEN" banner
        out.append(gc.add_uv_panel(f"pylon-carwash-uv-{face}", (0.0, 2.41, fz + s * 0.007), n, 2.08, 0.40, p["uv_pylon"], uv_px=(8, 624, 738, 772)))

    for o in out:
        gc.place(o, (P.PYLON_POS[0], 0.0, P.PYLON_POS[1]), yaw_deg=P.PYLON_YAW_DEG)
    return [o for o in out if o is not None]


# -------------------------------------------------------------------------- props
def build_props(p: dict[str, Any]) -> list[Any]:
    out: list[Any] = []
    # Architectural California CMU/concrete commercial trash enclosure matching the shop walls
    # (precast dado + warm concrete upper wall + concrete coping cap, with weathered corrugated
    # galvanized double service gates facing +X into the back lot).
    tx0, tx1 = P.TRASH_X
    tz0, tz1 = P.TRASH_Z
    h = P.TRASH_H
    wt = 0.14
    out.append(_box("trash-wall-back-lo", tx0, 0.0, tz0, tx0 + wt, 0.65, tz1, p["shop_dado"], bevel=0.006))
    out.append(_box("trash-wall-back", tx0, 0.65, tz0, tx0 + wt, h, tz1, p["shop_mid"], bevel=0.006))
    out.append(_box("trash-wall-west-lo", tx0 + wt, 0.0, tz0, tx1, 0.65, tz0 + wt, p["shop_dado"], bevel=0.006))
    out.append(_box("trash-wall-west", tx0 + wt, 0.65, tz0, tx1, h, tz0 + wt, p["shop_mid"], bevel=0.006))
    out.append(_box("trash-wall-east-lo", tx0 + wt, 0.0, tz1 - wt, tx1, 0.65, tz1, p["shop_dado"], bevel=0.006))
    out.append(_box("trash-wall-east", tx0 + wt, 0.65, tz1 - wt, tx1, h, tz1, p["shop_mid"], bevel=0.006))
    out.append(_box("trash-cap-back", tx0 - 0.03, h, tz0 - 0.03, tx0 + wt + 0.03, h + 0.06, tz1 + 0.03, p["precast_weathered"], bevel=0.008))
    out.append(_box("trash-cap-w", tx0 + wt, h, tz0 - 0.03, tx1 + 0.03, h + 0.06, tz0 + wt + 0.03, p["precast_weathered"], bevel=0.008))
    out.append(_box("trash-cap-e", tx0 + wt, h, tz1 - wt - 0.03, tx1 + 0.03, h + 0.06, tz1 + 0.03, p["precast_weathered"], bevel=0.008))
    mid_z = (tz0 + tz1) * 0.5
    for i, (gz0, gz1) in enumerate(((tz0 + wt + 0.04, mid_z - 0.03), (mid_z + 0.03, tz1 - wt - 0.04))):
        out.append(_box(f"trash-gate-{i}", tx1 - 0.04, 0.06, gz0, tx1, h - 0.08, gz1, p["corrugated"], bevel=0.006))
        out.append(_box(f"trash-gate-rail-{i}", tx1, 0.90, gz0, tx1 + 0.012, 0.98, gz1, p["steel_dark"]))
        out.append(_box(f"trash-gate-latch-{i}", tx1 + 0.012, 1.00, gz1 - 0.16 if i == 0 else gz0 + 0.06, tx1 + 0.03, 1.10, gz1 - 0.06 if i == 0 else gz0 + 0.16, p["brushed_stainless"]))
    for i, (bx, bz) in enumerate(((tx1 + 0.18, tz0 - 0.22), (tx1 + 0.18, tz1 + 0.22))):
        out.append(_cyl(f"trash-bollard-{i}", bx, 0.0, bz, 0.075, P.BOLLARD_H, p["safety_yellow"], segs=14))
        out.append(_cyl(f"trash-bollard-cap-{i}", bx, P.BOLLARD_H, bz, 0.077, 0.03, p["enamel_charcoal"], segs=14))
    dx = (tx0 + tx1) * 0.5
    for i, bz in enumerate((tz0 + 1.10, tz1 - 1.10)):
        out.append(_box(f"dumpster-{i}", dx - 0.42, 0.06, bz - 0.55, dx + 0.42, 1.18, bz + 0.55, p["steel_dark"], bevel=0.02, segs=2))
        out.append(_box(f"dumpster-lid-{i}", dx - 0.44, 1.18, bz - 0.57, dx + 0.44, 1.24, bz + 0.57, p["molded_rubber"], bevel=0.012))
    return [o for o in out if o is not None]
