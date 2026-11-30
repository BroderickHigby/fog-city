#!/usr/bin/env python3
"""Build all 4 standalone AAA fresh produce crate GLBs + 512x512 PBR textures
for Bay Market under `public/assets/buildings/supermarket/goods/fresh/`:
  1. `crate-apples`           (Honeycrisp apples + stems/leaves + chalkboard clip)
  2. `crate-citrus`           (Navel oranges + Meyer lemons + chalkboard clip)
  3. `crate-avocados-peppers` (Pebbled Hass avocados + 4-lobed red/yellow bell peppers)
  4. `crate-bananas-greens`   (Curved multi-finger banana bunches + ruffled lettuce heads)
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

SOURCE_TAG = "scripts/blender-buildings/supermarket/assets/fresh/build_produce_crates.py"

# Shared produce atlas rectangles (1024->512)
RECT_CHALK: fg.Rect = (0.00, 0.58, 0.68, 1.00)
RECT_STEM_LEAF: fg.Rect = (0.70, 0.58, 1.00, 1.00)
RECT_STEM_ONLY: fg.Rect = (0.70, 0.58, 0.83, 1.00)
RECT_LEAF_ONLY: fg.Rect = (0.84, 0.58, 1.00, 1.00)


# ==============================================================================
# Sculpted Organic Produce Builders
# ==============================================================================

def _add_orchard_leaf(
    b: fg.UVMeshBuilder,
    mat: str,
    leaf_rect: fg.Rect,
    pos: tuple[float, float, float],
    yaw_deg: float,
    pitch_deg: float,
    length: float = 0.056,
    width: float = 0.030,
) -> None:
    """Curved, gently cupped orchard leaf with midrib trough."""
    def surf(u: float, v: float) -> tuple[float, float, float]:
        # v=0 petiole base, v=1 pointed tip; u=0.5 midrib
        s = (u - 0.5) * 2.0  # -1..+1
        w_env = math.sin(v * math.pi) ** 0.72 * (1.0 - 0.18 * v)
        lx = s * (width * 0.5) * w_env
        lz = v * length
        # Gentle downward arch along length + subtle V-cupping from midrib
        ly = math.sin(v * math.pi) * 0.008 - 0.006 * (v ** 2) + abs(s) * 0.004 * w_env
        return (lx, ly, lz)

    b.add_thin_sheet(
        mat, leaf_rect, nu=2, nv=4, surf_fn=surf, thickness=0.0012,
        pos=pos, yaw_deg=yaw_deg, pitch_deg=pitch_deg, smooth=True, margin=0.008,
    )


def add_sculpted_apple(
    b: fg.UVMeshBuilder,
    mat: str,
    skin_rect: fg.Rect,
    pos: tuple[float, float, float],
    radius: float,
    yaw_deg: float,
    tilt_x: float,
    tilt_z: float,
    seed: int,
    with_leaf: bool = False,
    with_stem: bool = True,
    rings: int = 5,
    segs: int = 8,
) -> None:
    """Asymmetric 5-lobed Honeycrisp apple with deep top stem cavity, calyx dimple & curved woody stem."""
    rng = random.Random(seed)
    lobe_phase = rng.uniform(0.0, 2.0 * math.pi)
    asym_phase = rng.uniform(0.0, 2.0 * math.pi)
    lobe_amp = rng.uniform(0.042, 0.064)
    asym_amp = rng.uniform(0.028, 0.052)
    h_ratio = rng.uniform(0.92, 1.03)
    u_off = rng.uniform(0.0, 1.0)
    R = radius

    def sculpt(u: float, v_top: float, theta: float) -> tuple[float, float, float]:
        phi = 0.06 * math.pi + v_top * (0.88 * math.pi)
        shoulder = 1.0 + 0.11 * math.sin(phi * 1.4) - 0.12 * (v_top ** 2.1)
        lobes = 1.0 + lobe_amp * math.cos(5.0 * theta + lobe_phase) * (0.35 + 0.65 * math.sin(phi))
        asym = 1.0 + asym_amp * math.cos(theta + asym_phase) * math.sin(phi)
        r = R * math.sin(phi) * shoulder * lobes * asym
        r = max(r, R * 0.06)

        y = R * h_ratio * math.cos(phi)
        if v_top < 0.24:
            t_cav = 1.0 - (v_top / 0.24)
            y -= R * 0.34 * (t_cav ** 1.8)
        if v_top > 0.78:
            t_cal = (v_top - 0.78) / 0.22
            y += R * 0.18 * (t_cal ** 1.7)
        y += R * 0.92 * h_ratio
        return (r * math.cos(theta), y, r * math.sin(theta))

    b.add_lathe_sculpt(
        mat, skin_rect, rings=rings, segs=segs, sculpt_fn=sculpt,
        pos=pos, yaw_deg=yaw_deg, pitch_deg=tilt_x, roll_deg=tilt_z,
        smooth=True, u_offset=u_off, cap_poles=True,
    )

    if with_stem:
        bend_dir = rng.uniform(0.0, 2.0 * math.pi)
        bx, bz = math.cos(bend_dir), math.sin(bend_dir)
        stem_h = R * rng.uniform(0.40, 0.54)
        y_base = R * 1.50 * h_ratio
        spine = [
            (0.0, y_base, 0.0),
            (bx * R * 0.05, y_base + stem_h * 0.48, bz * R * 0.05),
            (bx * R * 0.17, y_base + stem_h, bz * R * 0.17),
        ]

        def stem_rad(t: float, _th: float) -> tuple[float, float]:
            rad = R * (0.048 - 0.012 * math.sin(t * math.pi) + 0.022 * (t ** 2))
            return (rad, rad)

        b.add_swept_tube(
            mat, RECT_STEM_ONLY, spine, segs=4, radius_fn=stem_rad,
            pos=pos, yaw_deg=yaw_deg, pitch_deg=tilt_x, roll_deg=tilt_z,
            smooth=True, cap_ends=True,
        )

        if with_leaf:
            lp = fg.xform_game(
                bx * R * 0.06, y_base + stem_h * 0.55, bz * R * 0.06,
                pos=pos, yaw_deg=yaw_deg, pitch_deg=tilt_x, roll_deg=tilt_z,
            )
            _add_orchard_leaf(b, mat, RECT_LEAF_ONLY, lp, yaw_deg=yaw_deg + rng.uniform(-50, 50), pitch_deg=rng.uniform(12, 28))


def add_sculpted_orange(
    b: fg.UVMeshBuilder,
    mat: str,
    skin_rect: fg.Rect,
    pos: tuple[float, float, float],
    radius: float,
    yaw_deg: float,
    tilt_x: float,
    tilt_z: float,
    seed: int,
    with_button: bool = True,
    rings: int = 5,
    segs: int = 8,
) -> None:
    """Sculpted oblate navel orange with subtle organic asymmetry, recessed navel & green calyx button."""
    rng = random.Random(seed)
    p1 = rng.uniform(0.0, 2.0 * math.pi)
    p2 = rng.uniform(0.0, 2.0 * math.pi)
    h_ratio = rng.uniform(0.90, 0.97)
    u_off = rng.uniform(0.0, 1.0)
    R = radius

    def sculpt(u: float, v_top: float, theta: float) -> tuple[float, float, float]:
        phi = 0.06 * math.pi + v_top * (0.88 * math.pi)
        wobble = 1.0 + 0.032 * math.cos(2.0 * theta + p1) + 0.022 * math.cos(3.0 * theta + p2) * math.sin(phi)
        r = max(R * math.sin(phi) * wobble, R * 0.07)
        y = R * h_ratio * math.cos(phi)
        if v_top < 0.16:
            y -= R * 0.07 * ((1.0 - v_top / 0.16) ** 1.6)
        if v_top > 0.84:
            t_nav = (v_top - 0.84) / 0.16
            y += R * 0.12 * (t_nav ** 2.0)
        y += R * 0.94 * h_ratio
        return (r * math.cos(theta), y, r * math.sin(theta))

    b.add_lathe_sculpt(
        mat, skin_rect, rings=rings, segs=segs, sculpt_fn=sculpt,
        pos=pos, yaw_deg=yaw_deg, pitch_deg=tilt_x, roll_deg=tilt_z,
        smooth=True, u_offset=u_off, cap_poles=True,
    )
    if with_button:
        y_top = R * 1.84 * h_ratio
        btn_spine = [(0.0, y_top - 0.002, 0.0), (0.0, y_top + 0.003, 0.0)]
        b.add_swept_tube(
            mat, RECT_LEAF_ONLY, btn_spine, segs=4,
            radius_fn=lambda t, th: (R * 0.14 * (1.0 - 0.35 * t) * (1.0 + 0.22 * math.cos(5.0 * th)),) * 2,
            pos=pos, yaw_deg=yaw_deg, pitch_deg=tilt_x, roll_deg=tilt_z,
            smooth=False, cap_ends=True,
        )


def add_sculpted_lemon(
    b: fg.UVMeshBuilder,
    mat: str,
    skin_rect: fg.Rect,
    pos: tuple[float, float, float],
    radius: float,
    yaw_deg: float,
    pitch_deg: float,
    roll_deg: float,
    seed: int,
    with_button: bool = True,
    rings: int = 5,
    segs: int = 8,
) -> None:
    """Tapered Meyer lemon with authentic dual-nipple umbo tips & green calyx stem button."""
    rng = random.Random(seed)
    asym = rng.uniform(0.0, 2.0 * math.pi)
    elong = rng.uniform(1.36, 1.48)
    u_off = rng.uniform(0.0, 1.0)
    R = radius

    def smooth_s(val: float, e0: float, e1: float) -> float:
        t = max(0.0, min(1.0, (val - e0) / max(e1 - e0, 1e-6)))
        return t * t * (3.0 - 2.0 * t)

    def sculpt(u: float, v_top: float, theta: float) -> tuple[float, float, float]:
        s = (v_top - 0.5) * 2.0
        abs_s = abs(s)
        belly = max(0.0, 1.0 - (abs_s ** 2.25)) ** 0.56
        nipple = 0.22 * math.exp(-((abs_s - 0.86) / 0.13) ** 2) * (1.0 - smooth_s(abs_s, 0.96, 1.0))
        r_prof = max(0.06, belly * 0.96 + nipple * 0.36)
        wobble = 1.0 + 0.03 * math.cos(2.0 * theta + asym)
        r = R * r_prof * wobble
        y = -s * (R * elong) + R * elong
        return (r * math.cos(theta), y, r * math.sin(theta))

    b.add_lathe_sculpt(
        mat, skin_rect, rings=rings, segs=segs, sculpt_fn=sculpt,
        pos=pos, yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg,
        smooth=True, u_offset=u_off, cap_poles=True,
    )
    if with_button:
        y_tip = 2.0 * R * elong
        b.add_swept_tube(
            mat, RECT_LEAF_ONLY, [(0.0, y_tip - 0.002, 0.0), (0.0, y_tip + 0.004, 0.0)],
            segs=4,
            radius_fn=lambda t, th: (R * 0.14 * (1.0 - 0.3 * t),) * 2,
            pos=pos, yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg,
            smooth=False, cap_ends=True,
        )


def add_sculpted_avocado(
    b: fg.UVMeshBuilder,
    mat: str,
    skin_rect: fg.Rect,
    pos: tuple[float, float, float],
    radius: float,
    yaw_deg: float,
    pitch_deg: float,
    roll_deg: float,
    seed: int,
    rings: int = 5,
    segs: int = 8,
) -> None:
    """Pear-shaped Hass avocado with narrow slightly-curved neck, plump bottom & subtle organic bumps."""
    rng = random.Random(seed)
    p1 = rng.uniform(0.0, 2.0 * math.pi)
    neck_bend = rng.uniform(0.05, 0.14) * radius
    elong = rng.uniform(1.52, 1.66)
    u_off = rng.uniform(0.0, 1.0)
    R = radius

    def sculpt(u: float, v_top: float, theta: float) -> tuple[float, float, float]:
        phi = 0.05 * math.pi + v_top * (0.90 * math.pi)
        taper = 0.56 + 0.54 * (math.sin(min(1.0, v_top * 1.12) * math.pi * 0.72) ** 1.35)
        if v_top > 0.72:
            taper *= max(0.08, math.cos(((v_top - 0.72) / 0.28) * math.pi * 0.48))
        pebble = 1.0 + 0.032 * math.cos(3.0 * theta + p1 + v_top * 4.0) + 0.022 * math.sin(5.0 * theta - v_top * 6.0)
        r = max(R * 0.07, R * math.sin(phi) * taper * pebble)
        y = (1.0 - v_top) * (2.0 * R * elong)
        bend_x = neck_bend * ((1.0 - v_top) ** 2.2)
        return (r * math.cos(theta) + bend_x, y, r * math.sin(theta))

    b.add_lathe_sculpt(
        mat, skin_rect, rings=rings, segs=segs, sculpt_fn=sculpt,
        pos=pos, yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg,
        smooth=True, u_offset=u_off, cap_poles=True,
    )


def add_sculpted_bell_pepper(
    b: fg.UVMeshBuilder,
    mat: str,
    skin_rect: fg.Rect,
    pos: tuple[float, float, float],
    radius: float,
    height: float,
    yaw_deg: float,
    tilt_x: float,
    tilt_z: float,
    seed: int,
    rings: int = 6,
    segs: int = 9,
) -> None:
    """Glossy 4-lobed bell pepper with indented crown, recessed 4-knob base & curved green calyx stem."""
    rng = random.Random(seed)
    phase = rng.uniform(0.0, 2.0 * math.pi)
    asym = rng.uniform(0.0, 2.0 * math.pi)
    R = radius
    H = height

    def sculpt(u: float, v_top: float, theta: float) -> tuple[float, float, float]:
        lobe = 1.0 + 0.145 * math.cos(4.0 * theta + phase) - 0.028 * math.cos(8.0 * theta + 2.0 * phase)
        asym_m = 1.0 + 0.045 * math.cos(theta + asym)
        phi = 0.06 * math.pi + v_top * (0.88 * math.pi)
        wall = (math.sin(phi) ** 0.58) * (1.06 - 0.16 * v_top)
        r = max(R * 0.08, R * wall * lobe * asym_m)
        y = (1.0 - v_top) * H
        if v_top < 0.20:
            t = 1.0 - v_top / 0.20
            y -= H * 0.22 * (t ** 1.7)
            y += H * 0.06 * math.cos(4.0 * theta + phase) * (1.0 - t)
        if v_top > 0.80:
            t = (v_top - 0.80) / 0.20
            y += H * 0.14 * (t ** 1.8) - H * 0.05 * math.cos(4.0 * theta + phase) * (1.0 - t)
        return (r * math.cos(theta), y, r * math.sin(theta))

    b.add_lathe_sculpt(
        mat, skin_rect, rings=rings, segs=segs, sculpt_fn=sculpt,
        pos=pos, yaw_deg=yaw_deg, pitch_deg=tilt_x, roll_deg=tilt_z,
        smooth=True, cap_poles=True,
    )

    bend_a = rng.uniform(0.0, 2.0 * math.pi)
    bx, bz = math.cos(bend_a), math.sin(bend_a)
    y0 = H * 0.78
    stalk_spine = [
        (0.0, y0, 0.0),
        (bx * R * 0.06, y0 + H * 0.14, bz * R * 0.06),
        (bx * R * 0.24, y0 + H * 0.28, bz * R * 0.24),
        (bx * R * 0.44, y0 + H * 0.34, bz * R * 0.44),
    ]

    def stalk_rad(t: float, th: float) -> tuple[float, float]:
        if t < 0.25:
            rad = R * (0.34 - 0.65 * t) * (1.0 + 0.18 * math.cos(5.0 * th))
        else:
            rad = R * (0.165 - 0.04 * t) * (1.0 + 0.10 * math.cos(5.0 * th))
        return (rad, rad)

    b.add_swept_tube(
        mat, RECT_LEAF_ONLY, stalk_spine, segs=5, radius_fn=stalk_rad,
        pos=pos, yaw_deg=yaw_deg, pitch_deg=tilt_x, roll_deg=tilt_z,
        smooth=True, cap_ends=True,
    )


def add_sculpted_banana_bunch(
    b: fg.UVMeshBuilder,
    mat: str,
    banana_rect: fg.Rect,
    crown_rect: fg.Rect,
    pos: tuple[float, float, float],
    yaw_deg: float,
    pitch_deg: float,
    roll_deg: float,
    n_fingers: int = 5,
    scale: float = 1.0,
    seed: int = 1,
) -> None:
    """Curved multi-finger banana bunch lying naturally on its arched back with solidly attached fibrous crown."""
    rng = random.Random(seed)
    spread_span = 0.022 * (n_fingers - 1)
    # Curved banana bunch resting horizontally on its curved belly (local Z forward, Y arching gently!)
    # Crown sits solidly at z = -0.072, y = 0.056 connecting seamlessly into every finger's green neck!
    crown_spine = [
        (-spread_span * 0.54, 0.048, -0.070),
        (-spread_span * 0.20, 0.058, -0.076),
        ( spread_span * 0.20, 0.058, -0.076),
        ( spread_span * 0.54, 0.048, -0.070),
    ]
    b.add_swept_tube(
        mat, crown_rect, crown_spine, segs=6,
        radius_fn=lambda t, _th: (0.0085 * (0.85 + 0.22 * math.sin(t * math.pi)), 0.0078),
        pos=pos, yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg, scale=scale,
        smooth=True, cap_ends=True,
    )

    # Curved ribbed banana fingers sweeping forward in a wide authentic crescent hand!
    for fi in range(n_fingers):
        frac = (fi / float(max(1, n_fingers - 1))) - 0.5  # -0.5 .. +0.5
        x0 = frac * spread_span
        y0 = 0.056 - abs(frac) * 0.014  # joins crown curve seamlessly!
        z0 = -0.074 + abs(frac) * 0.008
        splay_x = frac * 0.044 + rng.uniform(-0.004, 0.004)
        length = 0.168 + rng.uniform(-0.008, 0.008)
        spine = []
        n_steps = 7
        for si in range(n_steps):
            t = si / float(n_steps - 1)
            px = x0 + splay_x * (t ** 1.1)
            pz = z0 + t * length
            # Smooth hanging U-crescent: leaves crown downward to plump resting belly (y=0.018) then tips gently up (y=0.062)!
            py = y0 * ((1.0 - t) ** 1.6) + 0.060 * (t ** 2.2) + 0.016 * math.sin(t * math.pi)
            spine.append((px, py, pz))

        r_belly = 0.0175 * rng.uniform(0.95, 1.05)

        def finger_rad(t: float, th: float, rb: float = r_belly) -> tuple[float, float]:
            if t < 0.16:
                prof = 0.42 + 0.48 * (t / 0.16)
            elif t < 0.82:
                prof = 0.90 + 0.12 * math.sin(((t - 0.16) / 0.66) * math.pi)
            else:
                prof = max(0.14, 0.90 * (max(0.0, 1.0 - (t - 0.82) / 0.18) ** 0.72))
            ridge = 1.0 + 0.075 * math.cos(5.0 * th)
            return (rb * prof * ridge, rb * prof * 0.92 * ridge)

        b.add_swept_tube(
            mat, banana_rect, spine, segs=6, radius_fn=finger_rad,
            pos=pos, yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg, scale=scale,
            smooth=True, cap_ends=True,
        )


def add_sculpted_lettuce_head(
    b: fg.UVMeshBuilder,
    mat: str,
    leaf_rect: fg.Rect,
    pos: tuple[float, float, float],
    scale: float,
    yaw_deg: float,
    seed: int,
) -> None:
    """Ruffled multi-layered butter/romaine lettuce head built from 12 curled, wavy-edged leaves."""
    rng = random.Random(seed)
    # 3 concentric staggered leaf whorls radiating upward and curling softly outward!
    whorls = [
        # (count, tilt_out_deg, leaf_len, leaf_w, ruffle_amp, base_r, y_lift)
        (3, 18.0, 0.088, 0.064, 0.008, 0.006, 0.018),  # tight cupped pale-green heart
        (3, 35.0, 0.104, 0.078, 0.012, 0.012, 0.012),  # mid ruffled whorl
        (4, 50.0, 0.112, 0.086, 0.015, 0.016, 0.006),  # lush spreading outer rosette
    ]

    for w_idx, (count, tilt_deg, l_len, l_w, ruf_amp, base_r, y_lift) in enumerate(whorls):
        ang_offset = w_idx * (360.0 / (count * 2.0)) + rng.uniform(-12.0, 12.0)
        for li in range(count):
            la = yaw_deg + ang_offset + (360.0 * li / count) + rng.uniform(-10.0, 10.0)
            rad_a = math.radians(la)
            ph = rng.uniform(0.0, 2.0 * math.pi)
            t_cur = tilt_deg + rng.uniform(-5.0, 6.0)
            t_rad = math.radians(t_cur)
            ll = l_len * rng.uniform(0.93, 1.06)
            lw = l_w * rng.uniform(0.93, 1.06)

            def leaf_surf(u: float, v: float, _ll=ll, _lw=lw, _tr=t_rad, _ra=ruf_amp, _ph=ph) -> tuple[float, float, float]:
                # v=0 narrow crisp base stem, v=1 wide wavy ruffled leaf margin!
                s = (u - 0.5) * 2.0  # -1..+1
                w_env = (0.26 + 0.74 * (math.sin(v * math.pi * 0.78) ** 0.72)) * (1.0 - 0.14 * (v ** 3))
                # Leaf rises upward along local Y and curls gracefully outward near top rim
                arc_z = _ll * (math.sin(_tr) * v + 0.14 * (v ** 2.2))
                arc_y = _ll * (math.cos(_tr) * v - 0.08 * (v ** 2.2))
                # Transverse cupping (spoon-shaped butter lettuce leaf!)
                cup_z = -(s * s) * 0.014 * w_env
                # Crisp multi-frequency ruffled wave right along the upper leaf edge!
                ruffle = _ra * (v ** 1.65) * (
                    math.sin(u * 5.0 * math.pi + _ph) * 0.65
                    + math.cos(u * 9.0 * math.pi - _ph * 1.3) * 0.35
                )
                lx = s * (_lw * 0.5) * w_env
                ly = arc_y + ruffle * 0.55
                lz = arc_z + cup_z + ruffle * 0.65
                return (lx, ly, lz)

            lx_p = pos[0] + math.sin(rad_a) * base_r * scale
            lz_p = pos[2] + math.cos(rad_a) * base_r * scale
            b.add_thin_sheet(
                mat, leaf_rect, nu=3, nv=3, surf_fn=leaf_surf, thickness=0.0014,
                pos=(lx_p, pos[1] + y_lift * scale, lz_p),
                yaw_deg=la, scale=scale, smooth=True, margin=0.008,
            )


# ==============================================================================
# Asset Generators (1..4)
# ==============================================================================

def build_crate_apples(cedar_refs: dict[str, Any], out_dir: Path = fg.OUT_DIR) -> dict[str, Any]:
    fg.reset_scene()
    cv = tex.AtlasCanvas(1024, 512)
    rect_a: fg.Rect = (0.00, 0.00, 0.50, 0.56)
    rect_b: fg.Rect = (0.50, 0.00, 1.00, 0.56)
    tex.paint_honeycrisp_apple(cv, rect_a, blush_bias=0.72, seed=41)
    tex.paint_honeycrisp_apple(cv, rect_b, blush_bias=0.50, seed=47)
    tex.paint_chalkboard_tag(cv, RECT_CHALK, "HONEYCRISP", "APPLES", "$2.99/LB", accent_rgb=(0.98, 0.96, 0.88), seed=23)
    tex.paint_stem_and_leaf(cv, RECT_STEM_LEAF, seed=51)
    prod_refs = cv.export_pbr_set(out_dir, "crate-apples")

    mat_cedar = fg.make_uv_material("fresh_cedar_crate", roughness=0.68, metallic=0.0)
    mat_prod = fg.make_uv_material("fresh_crate_apples", roughness=0.14, metallic=0.0)
    b = fg.UVMeshBuilder([mat_cedar, mat_prod])

    box = fg.add_weathered_cedar_crate(b, mat_cedar.name, mat_prod.name, RECT_CHALK, has_center_divider=False)
    rng = random.Random(1001)

    # OVERFLOWING ABUNDANT MOUND matching target-05: 34 shoulder-to-shoulder glossy Honeycrisp apples!
    # Sloped upward from front rim (-Z) to brimming rear crown (+Z), rising 6-9 cm above the cedar rim!
    apple_idx = 0
    # Lower dense shoulder-to-shoulder bed (20 apples: 6 + 6 + 5 + 3 filling front slat gaps & sloped riser!)
    rows_l1 = [
        (-0.125, 0.068, [-0.208, -0.125, -0.042, 0.042, 0.125, 0.208]),
        (-0.042, 0.088, [-0.204, -0.122, -0.040, 0.040, 0.122, 0.204]),
        ( 0.042, 0.106, [-0.195, -0.100,  0.000, 0.100, 0.195]),
        ( 0.112, 0.118, [-0.190, -0.112,  0.112, 0.190]),  # flanks around rear chalkboard cleat
    ]
    for rz, y_row, xs in rows_l1:
        for rx in xs:
            rad = rng.uniform(0.044, 0.049)
            rect = rect_a if (apple_idx % 3 != 0) else rect_b
            add_sculpted_apple(
                b, mat_prod.name, rect,
                pos=(rx + rng.uniform(-0.006, 0.006), y_row + rng.uniform(-0.004, 0.004), rz + rng.uniform(-0.006, 0.006)),
                radius=rad,
                yaw_deg=rng.uniform(0.0, 360.0),
                tilt_x=rng.uniform(-28.0, 22.0),
                tilt_z=rng.uniform(-24.0, 24.0),
                seed=200 + apple_idx * 17,
                with_stem=(rz < -0.08 or abs(rx) > 0.15),
                with_leaf=False,
                rings=5, segs=8,
            )
            apple_idx += 1

    # Upper brimming overflowing mound (14 hero apples rising richly above crate rim up to y~0.24 m!)
    rows_l2 = [
        (-0.082, 0.132, [-0.168, -0.084,  0.000,  0.084,  0.168]),
        ( 0.002, 0.152, [-0.165, -0.082,  0.000,  0.082,  0.165]),
        ( 0.072, 0.164, [-0.152, -0.075,  0.075,  0.152]),
    ]
    for r_i, (rz, y_row, xs) in enumerate(rows_l2):
        for c_i, rx in enumerate(xs):
            rad = rng.uniform(0.045, 0.050)
            rect = rect_a if ((apple_idx + c_i) % 2 == 0) else rect_b
            add_sculpted_apple(
                b, mat_prod.name, rect,
                pos=(rx + rng.uniform(-0.007, 0.007), y_row + rng.uniform(-0.004, 0.006), rz + rng.uniform(-0.007, 0.007)),
                radius=rad,
                yaw_deg=rng.uniform(0.0, 360.0),
                tilt_x=rng.uniform(-24.0, 26.0),
                tilt_z=rng.uniform(-24.0, 24.0),
                seed=500 + apple_idx * 19,
                with_stem=True,
                with_leaf=(apple_idx in (22, 25, 28, 31, 33)),
                rings=5, segs=8,
            )
            apple_idx += 1

    obj = b.to_object("crate-apples")
    textures_meta = [
        {"material": mat_cedar.name, "albedo": cedar_refs["albedo"], "normal": cedar_refs["normal"], "orm": cedar_refs["orm"], "normal_strength": 1.0},
        {"material": mat_prod.name, "albedo": prod_refs["albedo"], "normal": prod_refs["normal"], "orm": prod_refs["orm"], "normal_strength": 1.0},
    ]
    return fg.export_fresh_glb("crate-apples", obj, textures_meta, SOURCE_TAG, out_dir=out_dir)


def build_crate_citrus(cedar_refs: dict[str, Any], out_dir: Path = fg.OUT_DIR) -> dict[str, Any]:
    fg.reset_scene()
    cv = tex.AtlasCanvas(1024, 512)
    rect_orange: fg.Rect = (0.00, 0.00, 0.50, 0.56)
    rect_lemon: fg.Rect = (0.50, 0.00, 1.00, 0.56)
    tex.paint_citrus_peel(cv, rect_orange, kind="orange", seed=61)
    tex.paint_citrus_peel(cv, rect_lemon, kind="lemon", seed=67)
    tex.paint_chalkboard_tag(cv, RECT_CHALK, "LOCAL", "NAVEL ORANGES", "$1.99/LB", accent_rgb=(0.98, 0.96, 0.88), seed=27)
    tex.paint_stem_and_leaf(cv, RECT_STEM_LEAF, seed=57)
    prod_refs = cv.export_pbr_set(out_dir, "crate-citrus")

    mat_cedar = fg.make_uv_material("fresh_cedar_crate", roughness=0.68, metallic=0.0)
    mat_prod = fg.make_uv_material("fresh_crate_citrus", roughness=0.28, metallic=0.0)
    b = fg.UVMeshBuilder([mat_cedar, mat_prod])

    box = fg.add_weathered_cedar_crate(b, mat_cedar.name, mat_prod.name, RECT_CHALK, has_center_divider=False)
    rng = random.Random(2002)

    # Left half: 20 vibrant overflowing dimpled Navel Oranges mounded high (matching target-05!)
    idx = 0
    orange_l1 = [
        (-0.208, -0.125, 0.072), (-0.126, -0.125, 0.072), (-0.044, -0.122, 0.074),
        (-0.205, -0.040, 0.090), (-0.124, -0.040, 0.092), (-0.042, -0.038, 0.090),
        (-0.204,  0.044, 0.108), (-0.122,  0.046, 0.110), (-0.042,  0.042, 0.108),
        (-0.196,  0.112, 0.120), (-0.118,  0.112, 0.120),
    ]
    for ox, oz, oy in orange_l1:
        add_sculpted_orange(
            b, mat_prod.name, rect_orange,
            pos=(ox + rng.uniform(-0.005, 0.005), oy + rng.uniform(-0.004, 0.004), oz + rng.uniform(-0.005, 0.005)),
            radius=rng.uniform(0.043, 0.047),
            yaw_deg=rng.uniform(0, 360), tilt_x=rng.uniform(-28, 28), tilt_z=rng.uniform(-28, 28),
            seed=300 + idx * 13, with_button=False, rings=5, segs=8,
        )
        idx += 1

    orange_l2 = [
        (-0.170, -0.082, 0.132), (-0.086, -0.080, 0.136), (-0.006, -0.078, 0.130),
        (-0.166,  0.002, 0.152), (-0.082,  0.004, 0.158), (-0.008,  0.004, 0.148),
        (-0.158,  0.076, 0.162), (-0.084,  0.074, 0.164), (-0.124, -0.036, 0.184),
    ]
    for ox, oz, oy in orange_l2:
        add_sculpted_orange(
            b, mat_prod.name, rect_orange,
            pos=(ox + rng.uniform(-0.005, 0.005), oy + rng.uniform(-0.003, 0.005), oz + rng.uniform(-0.005, 0.005)),
            radius=rng.uniform(0.044, 0.048),
            yaw_deg=rng.uniform(0, 360), tilt_x=rng.uniform(-30, 30), tilt_z=rng.uniform(-30, 30),
            seed=400 + idx * 17, with_button=True, rings=5, segs=8,
        )
        idx += 1

    # Right half: 18 brimming bright-yellow Meyer Lemons mounded shoulder-to-shoulder!
    lemon_l1 = [
        (0.048, -0.122, 0.092), (0.128, -0.124, 0.090), (0.204, -0.118, 0.090),
        (0.052, -0.046, 0.106), (0.132, -0.044, 0.108), (0.204, -0.042, 0.104),
        (0.056,  0.034, 0.120), (0.134,  0.036, 0.122), (0.204,  0.034, 0.118),
        (0.118,  0.106, 0.132), (0.194,  0.104, 0.130),
    ]
    for lx, lz, ly in lemon_l1:
        r_l = rng.uniform(0.032, 0.036)
        add_sculpted_lemon(
            b, mat_prod.name, rect_lemon,
            pos=(lx + rng.uniform(-0.005, 0.005), ly + rng.uniform(-0.004, 0.004), lz + rng.uniform(-0.005, 0.005)),
            radius=r_l,
            yaw_deg=rng.uniform(0, 360), pitch_deg=rng.uniform(66, 98), roll_deg=rng.uniform(-22, 22),
            seed=600 + idx * 19, with_button=False, rings=5, segs=8,
        )
        idx += 1

    lemon_l2 = [
        (0.082, -0.084, 0.146), (0.164, -0.080, 0.144),
        (0.086, -0.004, 0.164), (0.168, -0.002, 0.162),
        (0.098,  0.068, 0.170), (0.172,  0.066, 0.168),
        (0.128, -0.040, 0.188),
    ]
    for lx, lz, ly in lemon_l2:
        r_l = rng.uniform(0.033, 0.036)
        add_sculpted_lemon(
            b, mat_prod.name, rect_lemon,
            pos=(lx + rng.uniform(-0.005, 0.005), ly + rng.uniform(-0.003, 0.005), lz + rng.uniform(-0.005, 0.005)),
            radius=r_l,
            yaw_deg=rng.uniform(0, 360), pitch_deg=rng.uniform(62, 95), roll_deg=rng.uniform(-24, 24),
            seed=700 + idx * 23, with_button=True, rings=5, segs=8,
        )
        idx += 1

    # 3 crisp glossy citrus leaves nestled directly on the top orange/lemon crown
    for lx, ly, lz, lyaw in [
        (-0.122, 0.242, -0.035, 35.0),
        (-0.052, 0.205,  0.030, -120.0),
        ( 0.128, 0.222, -0.038, 145.0),
    ]:
        _add_orchard_leaf(b, mat_prod.name, RECT_LEAF_ONLY, (lx, ly, lz), yaw_deg=lyaw, pitch_deg=16.0, length=0.054, width=0.026)

    obj = b.to_object("crate-citrus")
    textures_meta = [
        {"material": mat_cedar.name, "albedo": cedar_refs["albedo"], "normal": cedar_refs["normal"], "orm": cedar_refs["orm"], "normal_strength": 1.0},
        {"material": mat_prod.name, "albedo": prod_refs["albedo"], "normal": prod_refs["normal"], "orm": prod_refs["orm"], "normal_strength": 1.0},
    ]
    return fg.export_fresh_glb("crate-citrus", obj, textures_meta, SOURCE_TAG, out_dir=out_dir)


def build_crate_avocados_peppers(cedar_refs: dict[str, Any], out_dir: Path = fg.OUT_DIR) -> dict[str, Any]:
    fg.reset_scene()
    cv = tex.AtlasCanvas(1024, 512)
    rect_avo: fg.Rect = (0.00, 0.00, 0.44, 0.56)
    rect_pred: fg.Rect = (0.44, 0.00, 0.72, 0.56)
    rect_pyel: fg.Rect = (0.72, 0.00, 1.00, 0.56)
    tex.paint_hass_avocado(cv, rect_avo, seed=71)
    tex.paint_bell_pepper(cv, rect_pred, color_kind="red", seed=81)
    tex.paint_bell_pepper(cv, rect_pyel, color_kind="yellow", seed=89)
    tex.paint_chalkboard_tag(cv, RECT_CHALK, "CALIFORNIA", "HASS AVOCADOS", "2/$4", accent_rgb=(0.98, 0.96, 0.88), seed=33)
    tex.paint_stem_and_leaf(cv, RECT_STEM_LEAF, seed=59)
    prod_refs = cv.export_pbr_set(out_dir, "crate-avocados-peppers")

    mat_cedar = fg.make_uv_material("fresh_cedar_crate", roughness=0.68, metallic=0.0)
    mat_prod = fg.make_uv_material("fresh_crate_avocados_peppers", roughness=0.26, metallic=0.0)
    b = fg.UVMeshBuilder([mat_cedar, mat_prod])

    box = fg.add_weathered_cedar_crate(b, mat_cedar.name, mat_prod.name, RECT_CHALK, has_center_divider=True)
    rng = random.Random(3003)

    # Left compartment (x in -0.24..-0.02): 22 brimming olive-charcoal pebbled Hass Avocados (matching target-05!)
    idx = 0
    avo_l1 = [
        (-0.200, -0.125, 0.088), (-0.130, -0.124, 0.090), (-0.060, -0.122, 0.090),
        (-0.198, -0.050, 0.104), (-0.128, -0.048, 0.106), (-0.058, -0.046, 0.106),
        (-0.196,  0.026, 0.120), (-0.126,  0.028, 0.122), (-0.056,  0.024, 0.120),
        (-0.194,  0.098, 0.132), (-0.124,  0.100, 0.134), (-0.064,  0.094, 0.132),
    ]
    for ax, az, ay in avo_l1:
        r_a = rng.uniform(0.033, 0.037)
        add_sculpted_avocado(
            b, mat_prod.name, rect_avo,
            pos=(ax + rng.uniform(-0.005, 0.005), ay + rng.uniform(-0.004, 0.004), az + rng.uniform(-0.005, 0.005)),
            radius=r_a,
            yaw_deg=rng.uniform(0, 360), pitch_deg=rng.uniform(52, 84), roll_deg=rng.uniform(-18, 18),
            seed=800 + idx * 17, rings=5, segs=8,
        )
        idx += 1

    avo_l2 = [
        (-0.172, -0.094, 0.140), (-0.088, -0.096, 0.138),
        (-0.170, -0.014, 0.158), (-0.090, -0.012, 0.158),
        (-0.168,  0.060, 0.168), (-0.096,  0.058, 0.168),
        (-0.132, -0.052, 0.184), (-0.130,  0.024, 0.190),
        (-0.205, -0.012, 0.146), (-0.052, -0.056, 0.144),
    ]
    for ax, az, ay in avo_l2:
        r_a = rng.uniform(0.034, 0.038)
        add_sculpted_avocado(
            b, mat_prod.name, rect_avo,
            pos=(ax + rng.uniform(-0.005, 0.005), ay + rng.uniform(-0.004, 0.005), az + rng.uniform(-0.005, 0.005)),
            radius=r_a,
            yaw_deg=rng.uniform(0, 360), pitch_deg=rng.uniform(44, 78), roll_deg=rng.uniform(-20, 20),
            seed=900 + idx * 19, rings=5, segs=8,
        )
        idx += 1

    # Right compartment (x in +0.02..+0.24): 13 mirror-glossy 4-lobed red & yellow Bell Peppers heaped high!
    pep_l1 = [
        (0.068, -0.118, 0.072, rect_pred), (0.148, -0.120, 0.072, rect_pred), (0.214, -0.112, 0.074, rect_pyel),
        (0.068, -0.022, 0.092, rect_pyel), (0.148, -0.020, 0.094, rect_pred), (0.214, -0.018, 0.092, rect_pred),
        (0.088,  0.078, 0.110, rect_pred), (0.182,  0.078, 0.112, rect_pyel),
    ]
    for px, pz, py, pr in pep_l1:
        add_sculpted_bell_pepper(
            b, mat_prod.name, pr,
            pos=(px + rng.uniform(-0.005, 0.005), py + rng.uniform(-0.004, 0.004), pz + rng.uniform(-0.005, 0.005)),
            radius=rng.uniform(0.043, 0.047), height=rng.uniform(0.088, 0.098),
            yaw_deg=rng.uniform(0, 360), tilt_x=rng.uniform(-22, 22), tilt_z=rng.uniform(-22, 22),
            seed=1000 + idx * 23, rings=5, segs=8,
        )
        idx += 1

    pep_l2 = [
        (0.106, -0.074, 0.136, rect_pred), (0.184, -0.068, 0.136, rect_pred),
        (0.108,  0.024, 0.154, rect_pred), (0.184,  0.026, 0.152, rect_pyel),
        (0.146, -0.022, 0.172, rect_pred),
    ]
    for px, pz, py, pr in pep_l2:
        add_sculpted_bell_pepper(
            b, mat_prod.name, pr,
            pos=(px + rng.uniform(-0.005, 0.005), py + rng.uniform(-0.004, 0.005), pz + rng.uniform(-0.005, 0.005)),
            radius=rng.uniform(0.044, 0.048), height=rng.uniform(0.090, 0.100),
            yaw_deg=rng.uniform(0, 360), tilt_x=rng.uniform(-26, 26), tilt_z=rng.uniform(-26, 26),
            seed=1100 + idx * 29, rings=6, segs=9,
        )
        idx += 1

    obj = b.to_object("crate-avocados-peppers")
    textures_meta = [
        {"material": mat_cedar.name, "albedo": cedar_refs["albedo"], "normal": cedar_refs["normal"], "orm": cedar_refs["orm"], "normal_strength": 1.0},
        {"material": mat_prod.name, "albedo": prod_refs["albedo"], "normal": prod_refs["normal"], "orm": prod_refs["orm"], "normal_strength": 1.0},
    ]
    return fg.export_fresh_glb("crate-avocados-peppers", obj, textures_meta, SOURCE_TAG, out_dir=out_dir)


def build_crate_bananas_greens(cedar_refs: dict[str, Any], out_dir: Path = fg.OUT_DIR) -> dict[str, Any]:
    fg.reset_scene()
    cv = tex.AtlasCanvas(1024, 512)
    rect_banana: fg.Rect = (0.00, 0.00, 0.50, 0.56)
    rect_lettuce: fg.Rect = (0.50, 0.00, 1.00, 0.56)
    tex.paint_banana_skin(cv, rect_banana, seed=91)
    tex.paint_lettuce_leaf(cv, rect_lettuce, seed=101)
    tex.paint_chalkboard_tag(cv, RECT_CHALK, "ORGANIC", "BANANAS & GREENS", "$0.89/LB", accent_rgb=(0.98, 0.96, 0.88), seed=37)
    tex.paint_stem_and_leaf(cv, RECT_STEM_LEAF, seed=63)
    prod_refs = cv.export_pbr_set(out_dir, "crate-bananas-greens")

    mat_cedar = fg.make_uv_material("fresh_cedar_crate", roughness=0.68, metallic=0.0)
    mat_prod = fg.make_uv_material("fresh_crate_bananas_greens", roughness=0.42, metallic=0.0)
    b = fg.UVMeshBuilder([mat_cedar, mat_prod])

    box = fg.add_weathered_cedar_crate(b, mat_cedar.name, mat_prod.name, RECT_CHALK, has_center_divider=True)

    # Left compartment: 5 overflowing curved golden banana bunches mounded generously above rim!
    banana_specs = [
        (-0.145, 0.072, -0.068,  38.0,  10.0, -24.0, 4, 0.96, 1201),
        (-0.132, 0.088,  0.048, 148.0,  12.0,  22.0, 4, 0.96, 1207),
        (-0.142, 0.134, -0.042, -32.0,  14.0, -28.0, 4, 0.98, 1213),
        (-0.128, 0.144,  0.036, 206.0,  12.0,  24.0, 4, 0.95, 1219),
        (-0.136, 0.172, -0.004,  18.0,  16.0, -18.0, 4, 0.94, 1223),
    ]
    for bx, by, bz, byaw, bpitch, broll, nf, bsc, bseed in banana_specs:
        add_sculpted_banana_bunch(
            b, mat_prod.name, rect_banana, RECT_STEM_ONLY,
            pos=(bx, by, bz), yaw_deg=byaw, pitch_deg=bpitch, roll_deg=broll,
            n_fingers=nf, scale=bsc, seed=bseed,
        )

    # Right compartment: 5 lush ruffled leafy butter/romaine lettuce heads overflowing proudly above rim!
    lettuce_specs = [
        (0.086, 0.104, -0.076, 0.96,  22.0, 1301),
        (0.174, 0.102, -0.074, 0.94, 118.0, 1307),
        (0.088, 0.124,  0.056, 0.98, 205.0, 1313),
        (0.176, 0.122,  0.058, 0.95, 302.0, 1319),
        (0.132, 0.148, -0.012, 0.92,  68.0, 1323),
    ]
    for lx, ly, lz, lsc, lyaw, lseed in lettuce_specs:
        add_sculpted_lettuce_head(b, mat_prod.name, rect_lettuce, pos=(lx, ly, lz), scale=lsc, yaw_deg=lyaw, seed=lseed)

    obj = b.to_object("crate-bananas-greens")
    textures_meta = [
        {"material": mat_cedar.name, "albedo": cedar_refs["albedo"], "normal": cedar_refs["normal"], "orm": cedar_refs["orm"], "normal_strength": 1.0},
        {"material": mat_prod.name, "albedo": prod_refs["albedo"], "normal": prod_refs["normal"], "orm": prod_refs["orm"], "normal_strength": 1.0},
    ]
    return fg.export_fresh_glb("crate-bananas-greens", obj, textures_meta, SOURCE_TAG, out_dir=out_dir)


def build_all_produce_crates(out_dir: Path = fg.OUT_DIR) -> list[dict[str, Any]]:
    cedar_refs = tex.build_shared_cedar_crate_textures(out_dir)
    results = [
        build_crate_apples(cedar_refs, out_dir=out_dir),
        build_crate_citrus(cedar_refs, out_dir=out_dir),
        build_crate_avocados_peppers(cedar_refs, out_dir=out_dir),
        build_crate_bananas_greens(cedar_refs, out_dir=out_dir),
    ]
    return results


if __name__ == "__main__":
    res = build_all_produce_crates()
    for r in res:
        print(f"BUILT {r['name']}: {r['triangles']} tris, bounds={r['bounds_m']}, mats={r['materials']}")
