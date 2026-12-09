"""Standalone photoreal 16 oz Fogline Roasters to-go coffee cup (Blender).

Anatomy at 1:1 millimeter scale:
- Recessed bottom paper rim & tapered double-wall cup body wrapped in UV0
  `FOGLINE ROASTERS • SF • 1998` artwork + subtle dried espresso rim drips
- Ribbed corrugated kraft cardboard heat sleeve (`CAUTION: HOT`, normal-mapped ridges)
- Sculpted white snap-on domed sip lid: lower locking skirt, upper step shoulder,
  raised rim dome, recessed circular center well, oval sip opening & steam pinhole
- Supports `tipped=False` (upright on trash bin / squeegee hood / sidewalk) and
  `tipped=True` (discarded on its side with realistic slight squeeze-dent)
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any

PROPS_DIR = Path(__file__).resolve().parent
if str(PROPS_DIR) not in sys.path:
    sys.path.insert(0, str(PROPS_DIR))

import prop_common as PC  # noqa: E402
import tex_props as TP  # noqa: E402


def build_coffee_cup(
    name: str,
    p: dict[str, Any],
    tipped: bool = False,
    segs: int = 32,
) -> list[Any]:
    out: list[Any] = []
    m_uv = p["uv_props_litter"]
    # Real-world ref (`wm_coffee_cup_sleeve.jpg`): gleaming dark molded polystyrene snap lid!
    m_lid = p["enamel_charcoal"]
    m_dark = p["caulk_dark"]

    r_bot = 0.0315
    r_top = 0.0445
    h_cup = 0.134

    def deform(lx: float, ly: float, lz: float) -> tuple[float, float, float]:
        if tipped:
            # Slight discarded oval squeeze on mid-body + rotate onto side resting flush at Y = 0
            sq = 1.0 - 0.12 * math.sin(max(0.0, min(1.0, ly / h_cup)) * math.pi)
            sx = lx * sq
            sz = lz * (2.0 - sq)
            # Tilt axis so tapered side lies flush along ground Y = 0
            slope = math.atan2(r_top - r_bot, h_cup)
            cs, sn = math.cos(slope), math.sin(slope)
            # Local +Y becomes +X, local +X becomes +Y
            rx = ly - h_cup * 0.5
            ry = sx + r_bot
            # Apply slight resting pitch so both bottom rim and lid rim touch ground cleanly!
            gx = rx * cs + (ry - r_bot) * sn
            gy = -rx * sn + ry * cs + (r_top - r_bot) * 0.48
            return (gx, max(0.001, gy), sz)
        return (lx, ly, lz)

    def ring_pts(y_l: float, rad: float, dent: float = 0.0) -> list[tuple[float, float, float]]:
        pts = []
        for k in range(segs):
            ang = 2.0 * math.pi * k / segs
            d_k = 1.0 - dent * max(0.0, math.cos(ang - 0.8)) ** 4
            pts.append(deform(rad * d_k * math.cos(ang), y_l, rad * d_k * math.sin(ang)))
        return pts

    # 1. Tapered UV0 paper cup body with rolled bottom edge & upper rim lip
    cup_stations = (
        (0.000, r_bot * 0.96, 0.00),
        (0.004, r_bot, 0.03),
        (0.045, r_bot + (r_top - r_bot) * 0.34, 0.34),
        (0.095, r_bot + (r_top - r_bot) * 0.71, 0.71),
        (h_cup - 0.004, r_top, 0.96),
        (h_cup, r_top + 0.0022, 1.00),
    )
    cup_rings = [ring_pts(y_s, r_s, dent=0.06 if (tipped and 0.25 < vf < 0.8) else 0.0) for y_s, r_s, vf in cup_stations]
    out.append(PC.add_uv_loft(
        f"{name}-cup", cup_rings, m_uv, TP.uv_rect(TP.LITTER_RECTS["cup_wrap"]),
        v_fracs=[vf for _, _, vf in cup_stations], cap_bottom=False, cap_top=False, smooth=True,
        flip_u=not tipped,
    ))
    # Authentic recessed white paperboard bottom disc (sampling clean white paper zone, never red stripe!)
    import bmesh
    from mathutils import Vector
    import market_common as mc

    bm_bot = bmesh.new()
    uv_b = bm_bot.loops.layers.uv.new("UVMap")
    u0, vb, u1, vt = TP.uv_rect(TP.LITTER_RECTS["cup_wrap"])
    bv = [bm_bot.verts.new(Vector(mc.g2b(*pt))) for pt in cup_rings[0]]
    fb = bm_bot.faces.new(list(reversed(bv)))
    for loop in fb.loops:
        loop[uv_b].uv = (u0 + (u1 - u0) * 0.50, vb + (vt - vb) * 0.16)
    bmesh.ops.recalc_face_normals(bm_bot, faces=bm_bot.faces)
    out.append(mc._create_bmesh_object(f"{name}-bottom", bm_bot, mat=m_uv, smooth=False, recalc_normals=False))

    # 2. Embossed waffle kraft cardboard heat sleeve (upper-mid waist per real-world ref!)
    sl_y0, sl_y1 = 0.044, 0.104
    sl_r0 = r_bot + (r_top - r_bot) * (sl_y0 / h_cup) + 0.0018
    sl_r1 = r_bot + (r_top - r_bot) * (sl_y1 / h_cup) + 0.0018
    sl_rings = [
        ring_pts(sl_y0, sl_r0 - 0.0008),
        ring_pts(sl_y0 + 0.002, sl_r0),
        ring_pts(sl_y1 - 0.002, sl_r1),
        ring_pts(sl_y1, sl_r1 - 0.0008),
    ]
    out.append(PC.add_uv_loft(
        f"{name}-sleeve", sl_rings, m_uv, TP.uv_rect(TP.LITTER_RECTS["cup_sleeve"]),
        v_fracs=(0.0, 0.05, 0.95, 1.0), cap_bottom=False, cap_top=False, smooth=True,
        flip_u=not tipped,
    ))

    # 3. Anatomically sculpted glossy black snap-on domed sip lid (skirt -> groove -> stepped dome -> recessed well)
    lid_stations = (
        (h_cup - 0.006, r_top + 0.0032),
        (h_cup - 0.003, r_top + 0.0052),  # snap lip overhang
        (h_cup + 0.003, r_top + 0.0046),  # lower locking skirt
        (h_cup + 0.006, r_top + 0.0024),  # recessed waist step
        (h_cup + 0.009, r_top + 0.0032),  # upper ring bead
        (h_cup + 0.017, r_top - 0.0032),  # beveled drinking dome wall
        (h_cup + 0.0185, r_top - 0.0078), # top rim crest
        (h_cup + 0.0135, r_top - 0.0110), # recessed circular center well wall
    )
    lid_rings = [ring_pts(y_s, r_s) for y_s, r_s in lid_stations]
    # Pure white solid lid mesh (use neutral clean UV or white factor material)
    import bmesh
    from mathutils import Vector
    import market_common as mc

    bm = bmesh.new()
    rows = [[bm.verts.new(Vector(mc.g2b(*pt))) for pt in r] for r in lid_rings]
    for ri in range(len(rows) - 1):
        ra, rb = rows[ri], rows[ri + 1]
        for k in range(segs):
            kn = (k + 1) % segs
            bm.faces.new((ra[k], ra[kn], rb[kn], rb[k]))
    bm.faces.new(rows[-1])  # recessed center well floor
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    out.append(mc._create_bmesh_object(f"{name}-lid", bm, mat=m_lid, smooth=True))

    # Dark oval sip opening on top rim crest
    sip_r = r_top - 0.006
    bm_sip = bmesh.new()
    sv = []
    for k in range(8):
        ang = 2.0 * math.pi * k / 8
        lx = sip_r + math.cos(ang) * 0.0024
        lz = math.sin(ang) * 0.0055
        sv.append(bm_sip.verts.new(Vector(mc.g2b(*deform(lx, h_cup + 0.0184, lz)))))
    bm_sip.faces.new(sv)
    bmesh.ops.recalc_face_normals(bm_sip, faces=bm_sip.faces)
    out.append(mc._create_bmesh_object(f"{name}-sip-hole", bm_sip, mat=m_dark, smooth=False))

    return [o for o in out if o is not None]


if __name__ == "__main__":
    PC.standalone_cli("prop-coffee-cup", lambda n, p: build_coffee_cup(n, p, tipped=False))
