#!/usr/bin/env python3
"""Reusable Blender 4.2+/4.5+/5.x sculpted supermarket merchandise & mesh collector
library for Bay Market (182 2nd Street, SF building ID 79377222).

Imported by `build_market_fixtures.py` to populate:
  - Produce islands: sculpted dimpled apples with stems, navel oranges, tapered
    lemons & limes, pear-shaped Hass avocados, fluted bell peppers, curved
    banana bunches, and layered ruffled leafy lettuce heads.
  - Refrigerated dairy & beverage coolers: contoured milk jugs with molded loop
    handles & colored caps, gabled juice/oat-milk cartons, shouldered beverage
    cans with metallic rims, lathed glass kombucha/soda bottles with labels &
    caps, and tapered yogurt tubs with foil lids.
  - Bakery & deli showcase: scored sourdough boules, curved crescent croissants,
    slashed crusty baguettes, wax-rind artisan cheese wheels with cut wedges,
    and shingled deli charcuterie platters.
  - Dry-goods gondolas, endcaps & checkout impulse racks: beveled cereal/pasta
    boxes with inset front label panels, ribbed soup/tomato cans, shouldered
    glass pasta-sauce jars with lids, slender olive-oil bottles with foil
    capsules, gusseted stand-up coffee bags, specialty tins, and candy packs.

All geometry is authored in Bay Market's game Y-up coordinate frame and mapped
cleanly into Blender Z-up via `market_common.game_to_blender(x, y, z) = (x, -z, y)`.
All materials use custom non-kit `bay-*` PBR factors (no linked textures, zero
double-darkening kit names).
"""

from __future__ import annotations

import math
import sys
from pathlib import Path
from typing import Any, Sequence

THIS_DIR = Path(__file__).resolve().parent
if str(THIS_DIR) not in sys.path:
    sys.path.insert(0, str(THIS_DIR))

import market_common as mc

if mc.HAS_BPY:
    import bpy  # type: ignore
    import bmesh  # type: ignore
    from mathutils import Vector  # type: ignore
else:
    bpy = None  # type: ignore
    bmesh = None  # type: ignore
    Vector = None  # type: ignore


# ==============================================================================
# Extended Bay Market Goods Material Palette (100% custom `bay-*` PBR factors)
# ==============================================================================

def extend_goods_palette(base_palette: dict[str, Any] | None = None) -> dict[str, Any]:
    """Extend `market_common.get_palette()` with calibrated `bay-*` merchandise accents."""
    p = dict(mc.get_palette() if base_palette is None else base_palette)

    extras = [
        # Produce accents
        ("pepper_red", "bay-produce-pepper-red", "c8241e", 0.30, 0.0, 0.16),
        ("pepper_green", "bay-produce-pepper-green", "287228", 0.32, 0.0, 0.15),
        ("lettuce_inner", "bay-produce-lettuce-heart", "78b848", 0.64, 0.0, 0.17),
        ("leaf_green", "bay-produce-leaf", "36802d", 0.56, 0.0, 0.15),
        # Bakery & deli accents
        ("bread_crumb", "bay-bakery-crumb", "ead9b4", 0.78, 0.0, 0.16),
        ("kraft_paper", "bay-bakery-kraft", "b88c58", 0.80, 0.0, 0.15),
        ("deli_salami", "bay-deli-salami", "8e2a24", 0.50, 0.0, 0.15),
        ("deli_brie", "bay-deli-brie", "eee8d6", 0.66, 0.0, 0.17),
        # Packaging labels, caps, glass bottles, foils & candy accents
        ("label_cream", "bay-pkg-label-cream", "f2ece0", 0.48, 0.0, 0.18),
        ("label_white", "bay-pkg-label-white", "f7f6f2", 0.42, 0.0, 0.18),
        ("cap_red", "bay-pkg-cap-red", "d02a24", 0.34, 0.0, 0.16),
        ("cap_blue", "bay-pkg-cap-blue", "2260b8", 0.34, 0.0, 0.16),
        ("cap_green", "bay-pkg-cap-green", "2e8a42", 0.34, 0.0, 0.16),
        ("cap_gold", "bay-pkg-cap-gold", "c89830", 0.32, 0.55, 0.14),
        ("bottle_amber", "bay-pkg-glass-amber", "7d4214", 0.24, 0.05, 0.16),
        ("bottle_emerald", "bay-pkg-glass-emerald", "245224", 0.24, 0.05, 0.16),
        ("bottle_cobalt", "bay-pkg-glass-cobalt", "1e448e", 0.24, 0.05, 0.16),
        ("yogurt_berry", "bay-pkg-yogurt-berry", "d45a7a", 0.36, 0.0, 0.17),
        ("yogurt_matcha", "bay-pkg-yogurt-matcha", "7db054", 0.36, 0.0, 0.17),
        ("foil_silver", "bay-pkg-foil-silver", "c8cdd2", 0.28, 0.72, 0.14),
        ("foil_gold", "bay-pkg-foil-gold", "d4a842", 0.30, 0.68, 0.14),
        ("candy_yellow", "bay-pkg-candy-yellow", "f0c428", 0.38, 0.0, 0.17),
        ("candy_mint", "bay-pkg-candy-mint", "3ca898", 0.38, 0.0, 0.17),
        ("candy_choco", "bay-pkg-candy-choco", "4a2a1c", 0.44, 0.0, 0.15),
        ("dark_rubber", "bay-fixture-rubber-dark", "191b1e", 0.84, 0.0, 0.10),
        ("warm_stone", "bay-deli-stone-base", "c8beac", 0.68, 0.0, 0.15),
    ]
    for key, mat_name, hx, rough, metal, bounce in extras:
        if key not in p:
            p[key] = mc.make_bay_material(
                mat_name,
                mc.hex_to_linear(hx),
                roughness=rough,
                metallic=metal,
                bounce=bounce,
            )
    return p


# ==============================================================================
# Game-Space Local Transform & Single-BMesh Multi-Material Collector
# ==============================================================================

def _rotate_game_pt(
    x: float,
    y: float,
    z: float,
    yaw_deg: float = 0.0,
    pitch_deg: float = 0.0,
    roll_deg: float = 0.0,
) -> tuple[float, float, float]:
    """Apply right-handed local roll (Z) -> pitch (X) -> yaw (Y) in game Y-up coords."""
    if roll_deg:
        r = math.radians(roll_deg)
        cr, sr = math.cos(r), math.sin(r)
        x, y = x * cr - y * sr, x * sr + y * cr
    if pitch_deg:
        p = math.radians(pitch_deg)
        cp, sp = math.cos(p), math.sin(p)
        y, z = y * cp - z * sp, y * sp + z * cp
    if yaw_deg:
        a = math.radians(yaw_deg)
        ca, sa = math.cos(a), math.sin(a)
        x, z = x * ca + z * sa, -x * sa + z * ca
    return (x, y, z)


class MeshCollector:
    """High-speed multi-material BMesh collector in game Y-up coordinates.

    Each primitive is built in an isolated local BMesh (so bevels and outward
    normal checks never disturb neighbors) and appended straight into one master
    BMesh with exact per-face `material_index` and `smooth` flags.
    """

    def __init__(self, palette: dict[str, Any]):
        mc._require_bpy()
        self.palette = palette
        self.bm = bmesh.new()
        self._materials: list[Any] = []
        self._mat_idx: dict[str, int] = {}
        self._min = [math.inf, math.inf, math.inf]
        self._max = [-math.inf, -math.inf, -math.inf]

    def mat_index(self, mat_or_key: Any) -> int:
        mat = self.palette[mat_or_key] if isinstance(mat_or_key, str) else mat_or_key
        key = mat.name
        idx = self._mat_idx.get(key)
        if idx is None:
            idx = len(self._materials)
            self._materials.append(mat)
            self._mat_idx[key] = idx
        return idx

    def _track_game_pt(self, gx: float, gy: float, gz: float) -> None:
        if gx < self._min[0]:
            self._min[0] = gx
        if gy < self._min[1]:
            self._min[1] = gy
        if gz < self._min[2]:
            self._min[2] = gz
        if gx > self._max[0]:
            self._max[0] = gx
        if gy > self._max[1]:
            self._max[1] = gy
        if gz > self._max[2]:
            self._max[2] = gz

    def bounds_game(self) -> tuple[list[float], list[float]]:
        if not math.isfinite(self._min[0]):
            return ([0.0, 0.0, 0.0], [0.0, 0.0, 0.0])
        return ([round(v, 5) for v in self._min], [round(v, 5) for v in self._max])

    def _merge_local_bmesh(
        self,
        local_bm,
        mat_or_key: Any,
        origin: tuple[float, float, float] = (0.0, 0.0, 0.0),
        yaw_deg: float = 0.0,
        pitch_deg: float = 0.0,
        roll_deg: float = 0.0,
        recalc_normals: bool = True,
    ) -> None:
        """Transform a local game-space BMesh into Blender Z-up and append to master."""
        m_idx = self.mat_index(mat_or_key)
        ox, oy, oz = origin
        has_rot = bool(yaw_deg or pitch_deg or roll_deg)

        # Transform local_bm vertices from game Y-up directly into Blender Z-up
        for v in local_bm.verts:
            gx, gy, gz = v.co.x, v.co.y, v.co.z
            if has_rot:
                gx, gy, gz = _rotate_game_pt(gx, gy, gz, yaw_deg, pitch_deg, roll_deg)
            gx += ox
            gy += oy
            gz += oz
            self._track_game_pt(gx, gy, gz)
            v.co = Vector((gx, -gz, gy))

        if recalc_normals and len(local_bm.faces) > 0:
            bmesh.ops.recalc_face_normals(local_bm, faces=local_bm.faces)

        # Copy into master bmesh preserving per-face smooth flag & material index
        v_map = [self.bm.verts.new(v.co) for v in local_bm.verts]
        local_bm.verts.index_update()
        for f in local_bm.faces:
            try:
                nf = self.bm.faces.new([v_map[v.index] for v in f.verts])
                nf.smooth = f.smooth
                nf.material_index = m_idx
            except ValueError:
                pass
        local_bm.free()

    # ------------------------------------------------------------------
    # Low-level geometric primitives (all inputs in game Y-up coords!)
    # ------------------------------------------------------------------

    def box(
        self,
        mat: Any,
        x0: float,
        y0: float,
        z0: float,
        x1: float,
        y1: float,
        z1: float,
        bevel: float = 0.0,
        bevel_segments: int = 1,
        smooth: bool = False,
        yaw_deg: float = 0.0,
        pitch_deg: float = 0.0,
        roll_deg: float = 0.0,
        pivot: tuple[float, float, float] | None = None,
    ) -> None:
        """Add an axis-aligned or locally rotated box (optionally beveled)."""
        if x1 < x0:
            x0, x1 = x1, x0
        if y1 < y0:
            y0, y1 = y1, y0
        if z1 < z0:
            z0, z1 = z1, z0
        dx, dy, dz = x1 - x0, y1 - y0, z1 - z0
        if dx < 1e-5 or dy < 1e-5 or dz < 1e-5:
            return
        cx, cy, cz = (x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5
        lbm = bmesh.new()
        bmesh.ops.create_cube(lbm, size=1.0)
        bmesh.ops.scale(lbm, vec=(dx, dy, dz), verts=lbm.verts)
        if bevel > 0.0:
            bw = min(float(bevel), min(dx, dy, dz) * 0.42)
            if bw > 1e-5:
                bmesh.ops.bevel(
                    lbm,
                    geom=list(lbm.edges),
                    offset=bw,
                    offset_type="OFFSET",
                    segments=max(1, int(bevel_segments)),
                    profile=0.5,
                    affect="EDGES",
                    clamp_overlap=True,
                )
        for f in lbm.faces:
            f.smooth = smooth
        if pivot is not None:
            px, py, pz = pivot
            bmesh.ops.translate(lbm, vec=(cx - px, cy - py, cz - pz), verts=lbm.verts)
            self._merge_local_bmesh(lbm, mat, origin=pivot, yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg)
        else:
            self._merge_local_bmesh(lbm, mat, origin=(cx, cy, cz), yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg)

    def centered_box(
        self,
        mat: Any,
        cx: float,
        y0: float,
        cz: float,
        w: float,
        h: float,
        d: float,
        bevel: float = 0.0,
        bevel_segments: int = 1,
        smooth: bool = False,
        yaw_deg: float = 0.0,
        pitch_deg: float = 0.0,
        roll_deg: float = 0.0,
    ) -> None:
        """Add a box resting at `y0`, centered at `(cx, cz)`, with size `(w, h, d)`."""
        self.box(
            mat,
            cx - w * 0.5,
            y0,
            cz - d * 0.5,
            cx + w * 0.5,
            y0 + h,
            cz + d * 0.5,
            bevel=bevel,
            bevel_segments=bevel_segments,
            smooth=smooth,
            yaw_deg=yaw_deg,
            pitch_deg=pitch_deg,
            roll_deg=roll_deg,
            pivot=(cx, y0, cz),
        )

    def cylinder(
        self,
        mat: Any,
        cx: float,
        y0: float,
        cz: float,
        r_bot: float,
        r_top: float,
        height: float,
        segments: int = 10,
        axis: str = "Y",
        cap_ends: bool = True,
        smooth_sides: bool = True,
        yaw_deg: float = 0.0,
        pitch_deg: float = 0.0,
        roll_deg: float = 0.0,
    ) -> None:
        """Add a cylinder/frustum with crisp flat caps and smooth curved walls."""
        if height < 1e-5:
            return
        segs = max(4, int(segments))
        lbm = bmesh.new()
        r0_verts = []
        r1_verts = []
        axis_u = axis.upper()
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            ca, sa = math.cos(a), math.sin(a)
            if axis_u == "Y":
                p0 = (r_bot * ca, 0.0, r_bot * sa)
                p1 = (r_top * ca, height, r_top * sa)
            elif axis_u == "X":
                p0 = (0.0, r_bot * ca, r_bot * sa)
                p1 = (height, r_top * ca, r_top * sa)
            elif axis_u == "Z":
                p0 = (r_bot * ca, r_bot * sa, 0.0)
                p1 = (r_top * ca, r_top * sa, height)
            else:
                raise ValueError(f"Unsupported axis '{axis}'")
            r0_verts.append(lbm.verts.new(p0))
            r1_verts.append(lbm.verts.new(p1))

        for s in range(segs):
            sn = (s + 1) % segs
            f = lbm.faces.new((r0_verts[s], r0_verts[sn], r1_verts[sn], r1_verts[s]))
            f.smooth = smooth_sides
        if cap_ends and r_bot > 1e-5:
            f0 = lbm.faces.new(list(reversed(r0_verts)))
            f0.smooth = False
        if cap_ends and r_top > 1e-5:
            f1 = lbm.faces.new(list(r1_verts))
            f1.smooth = False

        self._merge_local_bmesh(
            lbm, mat, origin=(cx, y0, cz), yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg
        )

    def lathe(
        self,
        mat: Any,
        cx: float,
        y0: float,
        cz: float,
        profile_ry: Sequence[tuple[float, float]],
        segments: int = 10,
        cap_bottom: bool = True,
        cap_top: bool = True,
        smooth_sides: bool = True,
        scale_xz: tuple[float, float] = (1.0, 1.0),
        yaw_deg: float = 0.0,
        pitch_deg: float = 0.0,
        roll_deg: float = 0.0,
    ) -> None:
        """Revolve a 2D `(radius, y)` profile around vertical +Y with optional oval scaling."""
        if len(profile_ry) < 2:
            return
        segs = max(4, int(segments))
        sx, sz = scale_xz
        lbm = bmesh.new()
        rings = []
        for r, dy in profile_ry:
            ring = []
            for s in range(segs):
                a = 2.0 * math.pi * s / segs
                ring.append(lbm.verts.new((r * sx * math.cos(a), dy, r * sz * math.sin(a))))
            rings.append(ring)

        for ri in range(len(rings) - 1):
            r0, r1 = rings[ri], rings[ri + 1]
            for s in range(segs):
                sn = (s + 1) % segs
                try:
                    f = lbm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
                    f.smooth = smooth_sides
                except ValueError:
                    pass
        if cap_bottom and profile_ry[0][0] > 1e-5:
            try:
                f0 = lbm.faces.new(list(reversed(rings[0])))
                f0.smooth = False
            except ValueError:
                pass
        if cap_top and profile_ry[-1][0] > 1e-5:
            try:
                f1 = lbm.faces.new(list(rings[-1]))
                f1.smooth = False
            except ValueError:
                pass
        self._merge_local_bmesh(
            lbm, mat, origin=(cx, y0, cz), yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg
        )

    def sphere(
        self,
        mat: Any,
        cx: float,
        cy: float,
        cz: float,
        rx: float,
        ry: float | None = None,
        rz: float | None = None,
        segments: int = 10,
        rings: int = 6,
        smooth: bool = True,
        yaw_deg: float = 0.0,
        pitch_deg: float = 0.0,
        roll_deg: float = 0.0,
        dimple_poles: float = 0.0,
        lobe_count: int = 0,
        lobe_amp: float = 0.0,
        taper_top: float = 1.0,
    ) -> None:
        """Sculpted organic ellipsoid with optional polar dimples (apples/oranges),
        radial flutes (bell peppers), and pear taper (avocados/lemons).
        """
        ry = rx if ry is None else ry
        rz = rx if rz is None else rz
        segs = max(6, int(segments))
        n_rings = max(4, int(rings))
        lbm = bmesh.new()

        def _pt(phi: float, theta: float) -> tuple[float, float, float]:
            sp = math.sin(phi)
            cp = math.cos(phi)  # +1 top pole, -1 bottom pole
            t01 = (cp + 1.0) * 0.5  # 0 bottom .. 1 top
            taper = 1.0 + (taper_top - 1.0) * (t01 * t01)
            lobe = 1.0 + lobe_amp * math.cos(lobe_count * theta) * (sp ** 1.3) if lobe_count > 0 else 1.0
            rad_mul = taper * lobe
            x = rx * sp * math.cos(theta) * rad_mul
            z = rz * sp * math.sin(theta) * rad_mul
            # Pole dimple pushes top/bottom poles gently inward like real apples/peppers
            dimple = dimple_poles * (abs(cp) ** 4.0) * (1.0 if cp >= 0 else -0.7)
            y = ry * (cp - dimple)
            return (x, y, z)

        top_v = lbm.verts.new(_pt(0.0, 0.0))
        bot_v = lbm.verts.new(_pt(math.pi, 0.0))
        ring_verts = []
        for r in range(1, n_rings):
            phi = math.pi * r / n_rings
            ring = [lbm.verts.new(_pt(phi, 2.0 * math.pi * s / segs)) for s in range(segs)]
            ring_verts.append(ring)

        # Top cap fan
        first_ring = ring_verts[0]
        for s in range(segs):
            sn = (s + 1) % segs
            f = lbm.faces.new((top_v, first_ring[sn], first_ring[s]))
            f.smooth = smooth
        # Middle quads
        for r in range(len(ring_verts) - 1):
            r0, r1 = ring_verts[r], ring_verts[r + 1]
            for s in range(segs):
                sn = (s + 1) % segs
                f = lbm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
                f.smooth = smooth
        # Bottom cap fan
        last_ring = ring_verts[-1]
        for s in range(segs):
            sn = (s + 1) % segs
            f = lbm.faces.new((bot_v, last_ring[s], last_ring[sn]))
            f.smooth = smooth

        self._merge_local_bmesh(
            lbm, mat, origin=(cx, cy, cz), yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg
        )

    def tube(
        self,
        mat: Any,
        points_game: Sequence[Sequence[float]],
        radius: float | Sequence[float] = 0.012,
        segments: int = 8,
        closed: bool = False,
        cap_ends: bool = True,
        smooth: bool = True,
        origin: tuple[float, float, float] = (0.0, 0.0, 0.0),
        yaw_deg: float = 0.0,
        pitch_deg: float = 0.0,
        roll_deg: float = 0.0,
    ) -> None:
        """Sweep a circular cross-section (constant or variable radius) along a 3D polyline."""
        if len(points_game) < 2:
            return
        pts = [Vector((float(p[0]), float(p[1]), float(p[2]))) for p in points_game]
        n_pts = len(pts)
        if isinstance(radius, (int, float)):
            radii = [float(radius)] * n_pts
        else:
            radii = [float(r) for r in radius]
        segs = max(4, int(segments))
        lbm = bmesh.new()
        rings = []
        prev_n = None

        for i, p in enumerate(pts):
            if closed:
                t_vec = pts[(i + 1) % n_pts] - pts[(i - 1) % n_pts]
            elif i == 0:
                t_vec = pts[1] - pts[0]
            elif i == n_pts - 1:
                t_vec = pts[-1] - pts[-2]
            else:
                t1 = (pts[i] - pts[i - 1]).normalized()
                t2 = (pts[i + 1] - pts[i]).normalized()
                t_vec = t1 + t2
                if t_vec.length < 1e-6:
                    t_vec = t2
            if t_vec.length < 1e-8:
                t_vec = Vector((0.0, 1.0, 0.0))
            else:
                t_vec.normalize()

            if prev_n is None:
                ref = Vector((0.0, 1.0, 0.0)) if abs(t_vec.y) < 0.9 else Vector((1.0, 0.0, 0.0))
                n_vec = (ref - t_vec * ref.dot(t_vec)).normalized()
            else:
                n_vec = prev_n - t_vec * prev_n.dot(t_vec)
                if n_vec.length < 1e-6:
                    ref = Vector((0.0, 1.0, 0.0)) if abs(t_vec.y) < 0.9 else Vector((1.0, 0.0, 0.0))
                    n_vec = (ref - t_vec * ref.dot(t_vec)).normalized()
                else:
                    n_vec.normalize()
            prev_n = n_vec
            b_vec = t_vec.cross(n_vec).normalized()
            rad = max(1e-4, radii[i])
            ring = []
            for s in range(segs):
                a = 2.0 * math.pi * s / segs
                off = (n_vec * math.cos(a) + b_vec * math.sin(a)) * rad
                ring.append(lbm.verts.new(p + off))
            rings.append(ring)

        ring_count = len(rings) if closed else len(rings) - 1
        for i in range(ring_count):
            r0 = rings[i]
            r1 = rings[(i + 1) % len(rings)]
            for s in range(segs):
                sn = (s + 1) % segs
                try:
                    f = lbm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
                    f.smooth = smooth
                except ValueError:
                    pass
        if not closed and cap_ends:
            try:
                f0 = lbm.faces.new(list(reversed(rings[0])))
                f0.smooth = False
            except ValueError:
                pass
            try:
                f1 = lbm.faces.new(list(rings[-1]))
                f1.smooth = False
            except ValueError:
                pass
        self._merge_local_bmesh(
            lbm, mat, origin=origin, yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg
        )

    def extruded_poly(
        self,
        mat: Any,
        poly_2d: Sequence[tuple[float, float]],
        plane: str,
        offset0: float,
        offset1: float,
        bevel: float = 0.0,
        bevel_segments: int = 1,
        smooth: bool = False,
        origin: tuple[float, float, float] = (0.0, 0.0, 0.0),
        yaw_deg: float = 0.0,
        pitch_deg: float = 0.0,
        roll_deg: float = 0.0,
    ) -> None:
        """Extrude a 2D polygon along the orthogonal axis in game Y-up space."""
        if len(poly_2d) < 3 or abs(offset1 - offset0) < 1e-5:
            return
        if offset1 < offset0:
            offset0, offset1 = offset1, offset0
        plane_u = plane.upper()

        def _pt(u: float, v: float, w: float) -> tuple[float, float, float]:
            if plane_u == "XY":
                return (u, v, w)
            if plane_u == "XZ":
                return (u, w, v)
            if plane_u == "ZY":
                return (w, v, u)
            raise ValueError(f"Unsupported plane '{plane}'")

        lbm = bmesh.new()
        v0 = [lbm.verts.new(_pt(u, v, offset0)) for u, v in poly_2d]
        v1 = [lbm.verts.new(_pt(u, v, offset1)) for u, v in poly_2d]
        n = len(poly_2d)
        lbm.faces.new(list(reversed(v0)))
        lbm.faces.new(list(v1))
        for i in range(n):
            j = (i + 1) % n
            lbm.faces.new((v0[i], v0[j], v1[j], v1[i]))
        bmesh.ops.recalc_face_normals(lbm, faces=lbm.faces)
        if bevel > 0.0:
            bmesh.ops.bevel(
                lbm,
                geom=list(lbm.edges),
                offset=float(bevel),
                offset_type="OFFSET",
                segments=max(1, int(bevel_segments)),
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )
            bmesh.ops.recalc_face_normals(lbm, faces=lbm.faces)
        for f in lbm.faces:
            f.smooth = smooth
        self._merge_local_bmesh(
            lbm, mat, origin=origin, yaw_deg=yaw_deg, pitch_deg=pitch_deg, roll_deg=roll_deg,
            recalc_normals=True,
        )

    def quad_strip_extruded(
        self,
        mat: Any,
        profile_xy: Sequence[tuple[float, float]],
        z0: float,
        z1: float,
        thickness: float,
        smooth_curve: bool = True,
    ) -> None:
        """Extrude a curved open profile `(x, y)` into a solid curved glass/panel shell along Z."""
        n = len(profile_xy)
        if n < 2 or abs(z1 - z0) < 1e-5:
            return
        if z1 < z0:
            z0, z1 = z1, z0

        # Compute offset inner profile along inward normal
        outer = [Vector((p[0], p[1])) for p in profile_xy]
        inner = []
        for i in range(n):
            if i == 0:
                t = (outer[1] - outer[0]).normalized()
            elif i == n - 1:
                t = (outer[-1] - outer[-2]).normalized()
            else:
                t = ((outer[i] - outer[i - 1]).normalized() + (outer[i + 1] - outer[i]).normalized()).normalized()
            # Normal pointing to the right of tangent (+X/-Y inward for deli arc rising from -X to +X)
            nrm = Vector((t.y, -t.x)).normalized()
            inner.append(outer[i] + nrm * thickness)

        lbm = bmesh.new()
        vo0 = [lbm.verts.new((p.x, p.y, z0)) for p in outer]
        vo1 = [lbm.verts.new((p.x, p.y, z1)) for p in outer]
        vi0 = [lbm.verts.new((p.x, p.y, z0)) for p in inner]
        vi1 = [lbm.verts.new((p.x, p.y, z1)) for p in inner]

        for i in range(n - 1):
            fo = lbm.faces.new((vo0[i], vo0[i + 1], vo1[i + 1], vo1[i]))
            fo.smooth = smooth_curve
            fi = lbm.faces.new((vi0[i + 1], vi0[i], vi1[i], vi1[i + 1]))
            fi.smooth = smooth_curve
            # End caps along z0 and z1
            fz0 = lbm.faces.new((vo0[i + 1], vo0[i], vi0[i], vi0[i + 1]))
            fz0.smooth = False
            fz1 = lbm.faces.new((vo1[i], vo1[i + 1], vi1[i + 1], vi1[i]))
            fz1.smooth = False
        # Start/end thickness lips
        fs = lbm.faces.new((vo0[0], vo1[0], vi1[0], vi0[0]))
        fs.smooth = False
        fe = lbm.faces.new((vo1[-1], vo0[-1], vi0[-1], vi1[-1]))
        fe.smooth = False

        self._merge_local_bmesh(lbm, mat, recalc_normals=True)

    def to_object(self, name: str, collection=None):
        """Bake the accumulated multi-material BMesh into a Blender mesh object."""
        mesh = bpy.data.meshes.new(name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for mat in self._materials:
            mesh.materials.append(mat)
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        mc._link_object(obj, collection)
        return obj


# ==============================================================================
# 1. Sculpted Organic 3D Produce Goods
# ==============================================================================

def add_apple(
    col: MeshCollector,
    cx: float,
    y_base: float,
    cz: float,
    mat: str = "apple_red",
    radius: float = 0.048,
    yaw_deg: float = 0.0,
    tilt_deg: float = 0.0,
    add_leaf: bool = False,
) -> None:
    """Dimpled organic apple with curved brown stem and optional small leaf."""
    ry = radius * 0.92
    col.sphere(
        mat, cx, y_base + ry * 0.94, cz,
        rx=radius, ry=ry, rz=radius * 0.98,
        segments=7, rings=4, smooth=True,
        yaw_deg=yaw_deg, pitch_deg=tilt_deg,
        dimple_poles=0.22,
    )
    # Short angled stem tucked into top dimple
    col.cylinder(
        "stem_brown", cx, y_base + ry * 1.62, cz,
        0.0032, 0.0022, ry * 0.36, segments=4,
        yaw_deg=yaw_deg, pitch_deg=tilt_deg + 14.0,
    )
    if add_leaf:
        col.sphere(
            "leaf_green",
            cx + 0.012 * math.cos(math.radians(yaw_deg)),
            y_base + ry * 1.88,
            cz - 0.012 * math.sin(math.radians(yaw_deg)),
            rx=0.016, ry=0.003, rz=0.008,
            segments=4, rings=3, smooth=True,
            yaw_deg=yaw_deg + 25.0, pitch_deg=-18.0,
        )


def add_citrus(
    col: MeshCollector,
    cx: float,
    y_base: float,
    cz: float,
    kind: str = "orange",
    yaw_deg: float = 0.0,
    tilt_deg: float = 0.0,
) -> None:
    """Sculpted navel orange (dimpled) or elongated tapered lemon/lime."""
    if kind == "orange":
        r = 0.049
        col.sphere(
            "orange", cx, y_base + r * 0.95, cz,
            rx=r, ry=r * 0.95, rz=r,
            segments=7, rings=4, smooth=True,
            yaw_deg=yaw_deg, pitch_deg=tilt_deg,
            dimple_poles=0.10,
        )
        col.cylinder(
            "leaf_green", cx, y_base + r * 1.84, cz,
            0.007, 0.005, 0.005, segments=4,
        )
    elif kind == "lemon":
        col.sphere(
            "lemon", cx, y_base + 0.033, cz,
            rx=0.054, ry=0.034, rz=0.034,
            segments=7, rings=4, smooth=True,
            yaw_deg=yaw_deg, pitch_deg=tilt_deg,
        )
    else:  # lime
        col.sphere(
            "lime", cx, y_base + 0.029, cz,
            rx=0.044, ry=0.030, rz=0.030,
            segments=6, rings=4, smooth=True,
            yaw_deg=yaw_deg, pitch_deg=tilt_deg,
        )


def add_avocado(
    col: MeshCollector,
    cx: float,
    y_base: float,
    cz: float,
    yaw_deg: float = 0.0,
    pitch_deg: float = 68.0,
) -> None:
    """Pear-shaped Hass avocado with natural tapered neck."""
    col.sphere(
        "avocado", cx, y_base + 0.037, cz,
        rx=0.040, ry=0.060, rz=0.038,
        segments=7, rings=4, smooth=True,
        yaw_deg=yaw_deg, pitch_deg=pitch_deg,
        taper_top=0.62,
    )


def add_bell_pepper(
    col: MeshCollector,
    cx: float,
    y_base: float,
    cz: float,
    mat: str = "pepper_red",
    yaw_deg: float = 0.0,
    tilt_deg: float = 8.0,
) -> None:
    """4-lobed fluted bell pepper with green calyx and curved stem."""
    col.sphere(
        mat, cx, y_base + 0.052, cz,
        rx=0.046, ry=0.054, rz=0.046,
        segments=8, rings=4, smooth=True,
        yaw_deg=yaw_deg, pitch_deg=tilt_deg,
        dimple_poles=0.26, lobe_count=4, lobe_amp=0.15, taper_top=1.08,
    )
    col.tube(
        "leaf_green",
        [(0.0, 0.038, 0.0), (0.005, 0.062, 0.004), (0.014, 0.068, 0.006)],
        radius=[0.008, 0.005, 0.0035],
        segments=4,
        origin=(cx, y_base + 0.052, cz),
        yaw_deg=yaw_deg,
        pitch_deg=tilt_deg,
    )


def add_banana_bunch(
    col: MeshCollector,
    cx: float,
    y_base: float,
    cz: float,
    yaw_deg: float = 0.0,
    fingers: int = 3,
) -> None:
    """Cluster of curved tapered yellow bananas joined at a brown crown stem."""
    col.centered_box(
        "stem_brown", cx, y_base + 0.042, cz, 0.064, 0.022, 0.024,
        yaw_deg=yaw_deg,
    )
    for fi in range(fingers):
        t = (fi / max(1, fingers - 1)) - 0.5
        dx = t * 0.068
        arch = 0.014 * (1.0 - 4.0 * t * t)
        pts = [
            (dx * 0.72, 0.052, 0.005),
            (dx * 0.94, 0.070 + arch, 0.052),
            (dx * 1.06, 0.052 + arch, 0.118),
            (dx * 1.08, 0.015, 0.180),
        ]
        radii = [0.008, 0.018, 0.018, 0.006]
        col.tube(
            "banana",
            pts,
            radius=radii,
            segments=5,
            origin=(cx, y_base, cz),
            yaw_deg=yaw_deg,
        )


def add_lettuce_head(
    col: MeshCollector,
    cx: float,
    y_base: float,
    cz: float,
    yaw_deg: float = 0.0,
    scale: float = 1.0,
) -> None:
    """Multi-layered ruffled leafy green lettuce head (inner heart + overlapping outer leaves)."""
    s = scale
    col.sphere(
        "lettuce_inner", cx, y_base + 0.058 * s, cz,
        rx=0.058 * s, ry=0.054 * s, rz=0.058 * s,
        segments=7, rings=4, smooth=True,
        yaw_deg=yaw_deg, lobe_count=5, lobe_amp=0.16,
    )
    for li in range(4):
        a = math.radians(yaw_deg + li * 90.0)
        lx = cx + math.cos(a) * 0.044 * s
        lz = cz + math.sin(a) * 0.044 * s
        col.sphere(
            "greens", lx, y_base + 0.054 * s, lz,
            rx=0.052 * s, ry=0.050 * s, rz=0.028 * s,
            segments=6, rings=3, smooth=True,
            yaw_deg=math.degrees(-a) + 90.0, pitch_deg=26.0,
            lobe_count=3, lobe_amp=0.14,
        )


# ==============================================================================
# 2. Refrigerated Dairy & Beverage Containers (Cooler Bays)
# ==============================================================================

def add_milk_jug(
    col: MeshCollector,
    cx: float,
    y0: float,
    cz: float,
    body_mat: str = "pkg_milk_white",
    cap_mat: str = "cap_red",
    label_mat: str = "pkg_cereal_blue",
    yaw_deg: float = 0.0,
    scale: float = 1.0,
) -> None:
    """Sculpted plastic gallon/half-gallon milk jug with shoulder, handle loop, label & cap."""
    s = scale
    w, d, h_body = 0.120 * s, 0.120 * s, 0.168 * s
    col.centered_box(body_mat, cx, y0, cz, w, h_body, d, yaw_deg=yaw_deg)
    col.centered_box(
        label_mat, cx, y0 + 0.045 * s, cz, w + 0.004 * s, 0.074 * s, d + 0.004 * s,
        yaw_deg=yaw_deg,
    )
    col.lathe(
        body_mat, cx, y0 + h_body - 0.002 * s, cz,
        [
            (0.058 * s, 0.0),
            (0.042 * s, 0.036 * s),
            (0.020 * s, 0.068 * s),
        ],
        segments=6,
        yaw_deg=yaw_deg,
    )
    col.cylinder(
        cap_mat, cx, y0 + h_body + 0.064 * s, cz,
        0.022 * s, 0.021 * s, 0.018 * s, segments=6, yaw_deg=yaw_deg,
    )
    col.tube(
        body_mat,
        [
            (-0.045 * s, h_body + 0.028 * s, 0.0),
            (-0.068 * s, h_body + 0.006 * s, 0.0),
            (-0.068 * s, h_body - 0.056 * s, 0.0),
            (-0.046 * s, h_body - 0.064 * s, 0.0),
        ],
        radius=0.009 * s,
        segments=4,
        origin=(cx, y0, cz),
        yaw_deg=yaw_deg,
    )


def add_gable_carton(
    col: MeshCollector,
    cx: float,
    y0: float,
    cz: float,
    body_mat: str = "pkg_oj_amber",
    accent_mat: str = "label_white",
    cap_mat: str = "cap_green",
    yaw_deg: float = 0.0,
    w: float = 0.082,
    h: float = 0.215,
) -> None:
    """Half-gallon gabled juice or oat-milk carton with pitched roof peak & pour spout cap."""
    h_box = h * 0.78
    h_peak = h * 0.94
    col.centered_box(body_mat, cx, y0, cz, w, h_box, w, yaw_deg=yaw_deg)
    col.centered_box(
        accent_mat, cx, y0 + h_box * 0.26, cz, w + 0.003, h_box * 0.44, w + 0.003,
        yaw_deg=yaw_deg,
    )
    hw = w * 0.5
    poly_zy = [(-hw, h_box), (hw, h_box), (0.0, h_peak)]
    col.extruded_poly(
        body_mat, poly_zy, "ZY", -hw, hw,
        origin=(cx, y0, cz), yaw_deg=yaw_deg,
    )
    col.centered_box(
        accent_mat, cx, y0 + h_peak - 0.003, cz, w, h - h_peak + 0.003, 0.008,
        yaw_deg=yaw_deg,
    )
    col.cylinder(
        cap_mat, cx, y0 + h_box + (h_peak - h_box) * 0.48, cz + hw * 0.42,
        0.012, 0.012, 0.014, segments=5, yaw_deg=yaw_deg, pitch_deg=35.0,
    )


def add_beverage_can(
    col: MeshCollector,
    cx: float,
    y0: float,
    cz: float,
    body_mat: str = "pkg_soda_cobalt",
    band_mat: str = "label_white",
    radius: float = 0.034,
    height: float = 0.132,
) -> None:
    """Aluminum beverage can with metallic top rim & stripe band (lean, no hidden base cap)."""
    col.cylinder(body_mat, cx, y0, cz, radius, radius, height - 0.012, segments=6, cap_ends=False)
    col.cylinder(
        band_mat, cx, y0 + height * 0.34, cz,
        radius + 0.0014, radius + 0.0014, height * 0.30, segments=6, cap_ends=False,
    )
    col.cylinder(
        "foil_silver", cx, y0 + height - 0.012, cz,
        radius, radius * 0.84, 0.012, segments=6,
    )


def add_glass_bottle(
    col: MeshCollector,
    cx: float,
    y0: float,
    cz: float,
    glass_mat: str = "bottle_amber",
    label_mat: str = "label_cream",
    cap_mat: str = "cap_gold",
    radius: float = 0.036,
    height: float = 0.235,
    slender: bool = False,
) -> None:
    """Lathed glass kombucha/soda or tall olive-oil bottle with shoulder, neck, cap & label."""
    r = radius
    h = height
    if slender:
        profile = [
            (r, 0.0),
            (r, h * 0.62),
            (r * 0.40, h * 0.79),
            (r * 0.38, h * 0.94),
        ]
    else:
        profile = [
            (r, 0.0),
            (r, h * 0.56),
            (r * 0.44, h * 0.77),
            (r * 0.42, h * 0.93),
        ]
    col.lathe(glass_mat, cx, y0, cz, profile, segments=6, cap_bottom=False, cap_top=False)
    col.cylinder(
        label_mat, cx, y0 + h * 0.16, cz,
        r + 0.0014, r + 0.0014, h * 0.34, segments=6, cap_ends=False,
    )
    cap_y = h * (0.86 if slender else 0.92)
    cap_h = h - cap_y
    col.cylinder(
        cap_mat, cx, y0 + cap_y, cz,
        r * 0.44, r * 0.42, cap_h, segments=6,
    )


def add_yogurt_tub(
    col: MeshCollector,
    cx: float,
    y0: float,
    cz: float,
    body_mat: str = "pkg_milk_white",
    lid_mat: str = "yogurt_berry",
    radius: float = 0.048,
    height: float = 0.098,
) -> None:
    """Tapered dairy yogurt tub with overhanging colored foil/plastic rim lid."""
    col.cylinder(
        body_mat, cx, y0, cz,
        radius * 0.76, radius * 0.96, height * 0.86, segments=6, cap_ends=False,
    )
    col.cylinder(
        lid_mat, cx, y0 + height * 0.86, cz,
        radius * 1.03, radius * 1.01, height * 0.14, segments=6,
    )


# ==============================================================================
# 3. Artisan Bakery & Deli Showcase Goods
# ==============================================================================

def add_sourdough_boule(
    col: MeshCollector,
    cx: float,
    y0: float,
    cz: float,
    rx: float = 0.105,
    ry: float = 0.062,
    rz: float = 0.095,
    yaw_deg: float = 0.0,
) -> None:
    """Domed rustic sourdough boule with flat baked bottom and pale scored crust slashes."""
    col.lathe(
        "bread_crust", cx, y0, cz,
        [
            (rx * 0.86, 0.0),
            (rx * 1.00, ry * 0.44),
            (rx * 0.76, ry * 0.84),
            (0.008, ry * 1.02),
        ],
        segments=8,
        scale_xz=(1.0, rz / max(rx, 1e-4)),
        yaw_deg=yaw_deg,
    )
    for dyaw in (-24.0, 66.0):
        col.centered_box(
            "bread_crumb", cx, y0 + ry * 0.91, cz,
            rx * 1.05, 0.011, 0.014,
            yaw_deg=yaw_deg + dyaw,
        )


def add_croissant(
    col: MeshCollector,
    cx: float,
    y0: float,
    cz: float,
    yaw_deg: float = 0.0,
    scale: float = 1.0,
) -> None:
    """Curved crescent French croissant swept along an arc with tapered horns."""
    s = scale
    pts = [
        (-0.068 * s, 0.014 * s, -0.022 * s),
        (-0.042 * s, 0.024 * s, 0.010 * s),
        (0.0,        0.032 * s, 0.022 * s),
        (0.042 * s,  0.024 * s, 0.010 * s),
        (0.068 * s,  0.014 * s, -0.022 * s),
    ]
    radii = [0.009 * s, 0.020 * s, 0.027 * s, 0.020 * s, 0.009 * s]
    col.tube(
        "pastry_gold", pts, radius=radii, segments=6,
        origin=(cx, y0, cz), yaw_deg=yaw_deg,
    )


def add_baguette(
    col: MeshCollector,
    cx: float,
    y0: float,
    cz: float,
    length: float = 0.46,
    yaw_deg: float = 0.0,
) -> None:
    """Elongated crusty French baguette with diagonal pale flour score slashes."""
    hl = length * 0.5
    pts = [
        (0.0, 0.022, -hl),
        (0.0, 0.029, -hl * 0.55),
        (0.0, 0.029, hl * 0.55),
        (0.0, 0.022, hl),
    ]
    radii = [0.011, 0.028, 0.028, 0.011]
    col.tube(
        "bread_crust", pts, radius=radii, segments=6,
        origin=(cx, y0, cz), yaw_deg=yaw_deg,
    )
    for sz in (-0.28, 0.0, 0.28):
        oz = sz * length
        ca, sa = math.cos(math.radians(yaw_deg)), math.sin(math.radians(yaw_deg))
        col.centered_box(
            "bread_crumb", cx + oz * sa, y0 + 0.052, cz + oz * ca,
            0.034, 0.007, 0.010, yaw_deg=yaw_deg + 32.0,
        )


def add_cheese_wheel(
    col: MeshCollector,
    cx: float,
    y0: float,
    cz: float,
    radius: float = 0.115,
    height: float = 0.072,
    rind_mat: str = "cheese_rind",
    paste_mat: str = "cheese_gold",
    cut_wedge: bool = True,
    yaw_deg: float = 0.0,
) -> None:
    """Artisan wax-rind cheese wheel with optional removed wedge revealing golden paste."""
    if not cut_wedge:
        col.cylinder(rind_mat, cx, y0, cz, radius, radius, height, segments=10)
        col.cylinder(paste_mat, cx, y0 + height - 0.002, cz, radius * 0.86, radius * 0.86, 0.004, segments=10)
        return

    segs = 8
    pts_main = [(0.0, 0.0)]
    for i in range(segs + 1):
        a = math.radians(45.0 + 270.0 * i / segs)
        pts_main.append((radius * math.cos(a), radius * math.sin(a)))
    col.extruded_poly(
        paste_mat, pts_main, "XZ", 0.0, height,
        origin=(cx, y0, cz), yaw_deg=yaw_deg,
    )
    pts_rind = []
    for i in range(segs + 1):
        a = math.radians(45.0 + 270.0 * i / segs)
        pts_rind.append(((radius + 0.003) * math.cos(a), (radius + 0.003) * math.sin(a)))
    for i in range(segs, -1, -1):
        a = math.radians(45.0 + 270.0 * i / segs)
        pts_rind.append(((radius - 0.004) * math.cos(a), (radius - 0.004) * math.sin(a)))
    col.extruded_poly(
        rind_mat, pts_rind, "XZ", 0.0, height + 0.002,
        origin=(cx, y0, cz), yaw_deg=yaw_deg,
    )
    wedge_pts = [(0.0, 0.0), (radius * 0.92, -0.025), (radius * 0.92, 0.055)]
    col.extruded_poly(
        paste_mat, wedge_pts, "XZ", 0.0, height * 0.95,
        origin=(cx + 0.035, y0, cz + 0.02), yaw_deg=yaw_deg - 12.0,
    )


def add_deli_platter(
    col: MeshCollector,
    cx: float,
    y0: float,
    cz: float,
    meat_mat: str = "deli_meat",
    yaw_deg: float = 0.0,
) -> None:
    """Shingled overlapping sliced deli meat / charcuterie rows with fresh herb sprigs."""
    ca, sa = math.cos(math.radians(yaw_deg)), math.sin(math.radians(yaw_deg))
    for row in (-0.08, 0.08):
        for si in range(4):
            dz = -0.13 + si * 0.086
            px = cx + row * ca + dz * sa
            pz = cz - row * sa + dz * ca
            col.cylinder(
                meat_mat, px, y0 + 0.006 + si * 0.003, pz,
                0.060, 0.058, 0.011, segments=7,
                yaw_deg=yaw_deg, pitch_deg=12.0,
            )
    for gz in (-0.09, 0.09):
        col.sphere(
            "greens", cx + gz * sa, y0 + 0.026, cz + gz * ca,
            0.024, 0.015, 0.024, segments=5, rings=3,
        )


# ==============================================================================
# 4. Dry-Goods Retail Packaged Merchandise (Gondolas, Endcaps, Impulse Racks)
# ==============================================================================

def add_retail_box(
    col: MeshCollector,
    cx: float,
    y0: float,
    cz: float,
    w: float,
    h: float,
    d: float,
    body_mat: str,
    label_mat: str = "label_cream",
    yaw_deg: float = 0.0,
    facing_x: bool = True,
    bevel: float = 0.0,
) -> None:
    """Cereal / cracker / pasta box with proud graphic front/back label panels."""
    col.centered_box(
        body_mat, cx, y0, cz, w, h, d,
        bevel=bevel, bevel_segments=1, yaw_deg=yaw_deg,
    )
    if facing_x:
        col.centered_box(
            label_mat, cx, y0 + h * 0.30, cz, w + 0.003, h * 0.44, d * 0.78,
            yaw_deg=yaw_deg,
        )
    else:
        col.centered_box(
            label_mat, cx, y0 + h * 0.30, cz, w * 0.78, h * 0.44, d + 0.003,
            yaw_deg=yaw_deg,
        )


def add_soup_can(
    col: MeshCollector,
    cx: float,
    y0: float,
    cz: float,
    label_mat: str = "pkg_sauce_crimson",
    stripe_mat: str = "label_white",
    radius: float = 0.042,
    height: float = 0.116,
) -> None:
    """Ribbed metal soup/tomato can with metallic top lid and two-tone paper wrap."""
    col.cylinder(label_mat, cx, y0, cz, radius, radius, height * 0.56, segments=6, cap_ends=False)
    col.cylinder(stripe_mat, cx, y0 + height * 0.56, cz, radius, radius, height * 0.37, segments=6, cap_ends=False)
    col.cylinder("foil_silver", cx, y0 + height * 0.93, cz, radius * 1.02, radius * 1.02, height * 0.07, segments=6)


def add_sauce_jar(
    col: MeshCollector,
    cx: float,
    y0: float,
    cz: float,
    sauce_mat: str = "pkg_sauce_crimson",
    label_mat: str = "label_cream",
    lid_mat: str = "cap_gold",
    radius: float = 0.046,
    height: float = 0.170,
) -> None:
    """Shouldered glass pasta-sauce / preserve jar with paper label & stepped metal screw lid."""
    col.lathe(
        sauce_mat, cx, y0, cz,
        [
            (radius, 0.0),
            (radius, height * 0.72),
            (radius * 0.76, height * 0.88),
        ],
        segments=6,
        cap_bottom=False,
        cap_top=False,
    )
    col.cylinder(
        label_mat, cx, y0 + height * 0.18, cz,
        radius + 0.0014, radius + 0.0014, height * 0.42, segments=6, cap_ends=False,
    )
    col.cylinder(
        lid_mat, cx, y0 + height * 0.88, cz,
        radius * 0.80, radius * 0.80, height * 0.12, segments=6,
    )


def add_coffee_bag(
    col: MeshCollector,
    cx: float,
    y0: float,
    cz: float,
    bag_mat: str = "pkg_coffee_brown",
    label_mat: str = "label_cream",
    w: float = 0.100,
    h: float = 0.21,
    d: float = 0.074,
    yaw_deg: float = 0.0,
) -> None:
    """Gusseted stand-up specialty coffee bag tapering upward to a folded foil seal."""
    hw, hd = w * 0.5, d * 0.5
    poly_zy = [(-hd, 0.0), (hd, 0.0), (hd * 0.72, h * 0.74), (hd * 0.20, h), (-hd * 0.20, h), (-hd * 0.72, h * 0.74)]
    col.extruded_poly(
        bag_mat, poly_zy, "ZY", -hw, hw,
        origin=(cx, y0, cz), yaw_deg=yaw_deg,
    )
    col.centered_box(
        label_mat, cx, y0 + h * 0.24, cz, w * 0.76, h * 0.36, d * 0.86,
        yaw_deg=yaw_deg,
    )
    col.centered_box(
        "foil_gold", cx, y0 + h * 0.90, cz, w * 1.02, 0.012, hd * 0.52,
        yaw_deg=yaw_deg,
    )


def add_specialty_tin(
    col: MeshCollector,
    cx: float,
    y0: float,
    cz: float,
    tin_mat: str = "pkg_tea_teal",
    lid_mat: str = "foil_gold",
    radius: float = 0.054,
    height: float = 0.158,
) -> None:
    """Cylindrical gourmet tea / biscuit tin with gold slip lid and bright belly label."""
    col.cylinder(tin_mat, cx, y0, cz, radius, radius, height * 0.86, segments=8)
    col.cylinder("label_cream", cx, y0 + height * 0.24, cz, radius + 0.0014, radius + 0.0014, height * 0.36, segments=8, cap_ends=False)
    col.cylinder(lid_mat, cx, y0 + height * 0.85, cz, radius * 1.03, radius * 1.02, height * 0.15, segments=8)


def add_candy_pack(
    col: MeshCollector,
    cx: float,
    y0: float,
    cz: float,
    mat: str = "candy_yellow",
    w: float = 0.055,
    h: float = 0.105,
    d: float = 0.022,
    yaw_deg: float = 0.0,
    pitch_deg: float = -12.0,
) -> None:
    """Compact impulse-rack candy bar or snack pack angled slightly toward queued shoppers."""
    col.centered_box(
        mat, cx, y0, cz, w, h, d,
        yaw_deg=yaw_deg, pitch_deg=pitch_deg,
    )
    col.centered_box(
        "label_white", cx, y0 + h * 0.32, cz, w * 0.74, h * 0.32, d + 0.003,
        yaw_deg=yaw_deg, pitch_deg=pitch_deg,
    )


def add_shopping_basket(
    col: MeshCollector,
    cx: float,
    y0: float,
    cz: float,
    w: float = 0.46,
    h: float = 0.22,
    d: float = 0.34,
    body_mat: str = "basket_red",
    handle_mat: str = "dark_rubber",
    yaw_deg: float = 0.0,
) -> None:
    """Tapered red hand-carried shopping basket with rim flange and twin folding wire handles."""
    hw_b, hd_b = w * 0.41, d * 0.40
    hw_t, hd_t = w * 0.50, d * 0.50
    wall = 0.016
    col.centered_box(body_mat, cx, y0, cz, hw_b * 2.0, 0.018, hd_b * 2.0, yaw_deg=yaw_deg)
    for sx in (-1.0, 1.0):
        x_lo, x_hi = sx * hw_b, sx * hw_t
        poly_xy = [
            (x_lo - sx * wall, 0.015),
            (x_lo, 0.015),
            (x_hi, h - 0.018),
            (x_hi - sx * wall, h - 0.018),
        ]
        col.extruded_poly(body_mat, poly_xy, "XY", -hd_b, hd_b, origin=(cx, y0, cz), yaw_deg=yaw_deg)
    for sz in (-1.0, 1.0):
        z_lo, z_hi = sz * hd_b, sz * hd_t
        poly_zy = [
            (z_lo - sz * wall, 0.015),
            (z_lo, 0.015),
            (z_hi, h - 0.018),
            (z_hi - sz * wall, h - 0.018),
        ]
        col.extruded_poly(body_mat, poly_zy, "ZY", -hw_b, hw_b, origin=(cx, y0, cz), yaw_deg=yaw_deg)
    # Upper molded lip rim
    col.box(body_mat, cx - hw_t, y0 + h - 0.020, cz - hd_t, cx + hw_t, y0 + h, cz - hd_t + 0.022, yaw_deg=yaw_deg, pivot=(cx, y0, cz))
    col.box(body_mat, cx - hw_t, y0 + h - 0.020, cz + hd_t - 0.022, cx + hw_t, y0 + h, cz + hd_t, yaw_deg=yaw_deg, pivot=(cx, y0, cz))
    col.box(body_mat, cx - hw_t, y0 + h - 0.020, cz - hd_t, cx - hw_t + 0.022, y0 + h, cz + hd_t, yaw_deg=yaw_deg, pivot=(cx, y0, cz))
    col.box(body_mat, cx + hw_t - 0.022, y0 + h - 0.020, cz - hd_t, cx + hw_t, y0 + h, cz + hd_t, yaw_deg=yaw_deg, pivot=(cx, y0, cz))
    for sz in (-1.0, 1.0):
        col.tube(
            handle_mat,
            [
                (-hw_t * 0.65, h + 0.005, sz * (hd_t - 0.016)),
                (-hw_t * 0.55, h + 0.010, sz * (hd_t - 0.055)),
                (hw_t * 0.55, h + 0.010, sz * (hd_t - 0.055)),
                (hw_t * 0.65, h + 0.005, sz * (hd_t - 0.016)),
            ],
            radius=0.0065,
            segments=4,
            origin=(cx, y0, cz),
            yaw_deg=yaw_deg,
        )


def add_kraft_bag(
    col: MeshCollector,
    cx: float,
    y0: float,
    cz: float,
    w: float = 0.22,
    h: float = 0.30,
    d: float = 0.12,
    yaw_deg: float = 0.0,
) -> None:
    """Standing brown kraft paper grocery bag with twisted handles (for checkout bagging well)."""
    col.centered_box("kraft_paper", cx, y0, cz, w, h, d, yaw_deg=yaw_deg)
    col.centered_box("dark_rubber", cx, y0 + h - 0.006, cz, w - 0.024, 0.008, d - 0.024, yaw_deg=yaw_deg)
    for sz in (-1.0, 1.0):
        col.tube(
            "kraft_paper",
            [
                (-w * 0.18, h - 0.005, sz * (d * 0.44)),
                (-w * 0.14, h + 0.052, sz * (d * 0.46)),
                (w * 0.14, h + 0.052, sz * (d * 0.46)),
                (w * 0.18, h - 0.005, sz * (d * 0.44)),
            ],
            radius=0.0045,
            segments=4,
            origin=(cx, y0, cz),
            yaw_deg=yaw_deg,
        )


if __name__ == "__main__":
    print(
        "build_market_goods.py is a Blender geometry library imported by build_market_fixtures.py "
        f"(HAS_BPY={mc.HAS_BPY})."
    )
