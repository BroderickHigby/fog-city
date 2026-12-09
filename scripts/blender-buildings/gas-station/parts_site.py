"""The lot, the canopy, the pump islands, organic landscaping, forecourt props
and dispenser placement for the Fogline fuel station.

Every function returns a list of Blender objects in game coordinates
(+X frontage north along 19th Ave, +Y up with Y = 0 at the forecourt slab top,
+Z east into the lot). `build_gas_station.py` joins each part into one mesh.
"""

from __future__ import annotations

import math
import random
from typing import Any

import bmesh
from mathutils import Matrix, Vector

import gas_common as gc
import market_common as mc
import params as P


def _box(name, x0, y0, z0, x1, y1, z1, mat, bevel=0.0, segs=1):
    return mc.add_box(name, x0, y0, z0, x1, y1, z1, mat=mat, bevel=bevel, bevel_segments=segs)


def _cyl(name, cx, y0, cz, r, h, mat, segs=24, axis="Y", r_top=None, smooth=True):
    return mc.add_cylinder(name, cx, y0, cz, r, r if r_top is None else r_top, h, segments=segs, mat=mat, axis=axis, smooth=smooth)


def _text(name, s, center, normal, size, mat, extrude=0.012, right=None, up=None, flat=False):
    r, u = gc.face_basis(normal)
    return gc.add_text(
        name, s, center, right or r, up or u, normal, size=size, extrude=extrude,
        bevel_depth=0.0 if flat else min(0.004, size * 0.02), mat=mat, resolution_u=1 if flat else 2,
    )


def _in_plane(center, right, up, normal, u: float, v: float, d: float = 0.0):
    return tuple(c + r * u + p * v + n * d for c, r, p, n in zip(center, right, up, normal))


def _uv_ground(
    name: str,
    x0: float,
    z0: float,
    x1: float,
    z1: float,
    y: float,
    mat,
    uv_px: tuple[float, float, float, float],
    along_x: bool = False,
) -> Any:
    """A flat horizontal UV0 decal quad facing +Y (CCW seen from above).

    When `along_x=True`, texture V runs along +X (car travel along the fueling
    lanes) and texture U runs across +Z (left tire / center oil / right tire).
    """
    if along_x:
        # (BR-BL) x (TL-BL) = (+Z) x (+X) = +Y!
        pts = [(x0, y, z0), (x0, y, z1), (x1, y, z1), (x1, y, z0)]
    else:
        # (BR-BL) x (TL-BL) = (+X) x (-Z) = +Y!
        pts = [(x0, y, z1), (x1, y, z1), (x1, y, z0), (x0, y, z0)]
    return gc.add_uv_quad(name, pts, mat=mat, uv_px=uv_px, tex_size=1024.0)


def _organic_hedge(
    name: str,
    x0: float,
    z0: float,
    x1: float,
    z1: float,
    planter_h: float,
    hedge_h: float,
    p: dict[str, Any],
    rng: random.Random,
    leaf_budget: int = 800,
) -> list[Any]:
    """Multi-layered organic California shrub hedge inside a weathered concrete planter.

    Replaces blocky Minecraft-cube hedges with:
      - Weathered precast planter curb with top reveal lip and dark bark mulch mound
      - Subtle black drip-irrigation tubing along the soil border
      - Woody interior stems radiating upward from the mulch bed
      - Overlapping organically perturbed icosphere shadow cores (zero 90-deg box faces)
      - Dense multi-scale pointed diamond/lanceolate leaf blades in 7 SF coastal shrub greens
    """
    out: list[Any] = []
    # Weathered precast planter curb walls (4 perimeter curb rails enclosing recessed mulch bed)
    kt = 0.12
    out.append(_box(f"{name}-kerb-s", x0, 0.0, z0, x0 + kt, planter_h, z1, p["precast"], bevel=0.012, segs=2))
    out.append(_box(f"{name}-kerb-n", x1 - kt, 0.0, z0, x1, planter_h, z1, p["precast"], bevel=0.012, segs=2))
    out.append(_box(f"{name}-kerb-w", x0 + kt, 0.0, z0, x1 - kt, planter_h, z0 + kt, p["precast"], bevel=0.012, segs=2))
    out.append(_box(f"{name}-kerb-e", x0 + kt, 0.0, z1 - kt, x1 - kt, planter_h, z1, p["precast"], bevel=0.012, segs=2))
    # Subtle darker soil-splash drip cap along inside rim
    out.append(_box(f"{name}-kerb-base", x0 - 0.01, 0.0, z0 - 0.01, x1 + 0.01, 0.045, z1 + 0.01, p["precast_weathered"], bevel=0.005))

    # Mounded dark cedar bark mulch soil bed
    ix0, ix1 = x0 + kt - 0.01, x1 - kt + 0.01
    iz0, iz1 = z0 + kt - 0.01, z1 - kt + 0.01
    soil_y = planter_h - 0.035
    out.append(_box(f"{name}-mulch", ix0, soil_y - 0.06, iz0, ix1, soil_y, iz1, p["mulch_bark"], bevel=0.02))

    # Black polyethylene 16 mm drip-irrigation tube hugging the mulch bed perimeter
    drip_y = soil_y + 0.012
    drip_pts = [
        (ix0 + 0.05, drip_y, iz0 + 0.05),
        (ix1 - 0.05, drip_y, iz0 + 0.05),
        (ix1 - 0.05, drip_y, iz1 - 0.05),
        (ix0 + 0.05, drip_y, iz1 - 0.05),
    ]
    out.append(mc.add_tube_path(f"{name}-drip", drip_pts, radius=0.009, segments=6, mat=p["molded_rubber"]))

    # Determine densely overlapping rounded organic shrub cushions spanning the whole planter
    # so zero bare brown gaps show through between shrubs.
    lx, lz = ix1 - ix0, iz1 - iz0
    long_x = lx >= lz
    span = lx if long_x else lz
    cross = lz if long_x else lx
    n_shrubs = max(3, int(round(span / max(0.45, cross * 0.62))))
    mounds: list[tuple[float, float, float, float, float, float]] = []
    for si in range(n_shrubs):
        t = (si + 0.5) / n_shrubs
        if long_x:
            cx = ix0 + lx * t + rng.uniform(-0.05, 0.05)
            cz = (iz0 + iz1) * 0.5 + rng.uniform(-cross * 0.05, cross * 0.05)
            rx = max(0.36, (lx / n_shrubs) * 0.86) * rng.uniform(0.95, 1.08)
            rz = max(0.34, cross * 0.54) * rng.uniform(0.95, 1.06)
        else:
            cx = (ix0 + ix1) * 0.5 + rng.uniform(-cross * 0.05, cross * 0.05)
            cz = iz0 + lz * t + rng.uniform(-0.05, 0.05)
            rx = max(0.34, cross * 0.54) * rng.uniform(0.95, 1.06)
            rz = max(0.36, (lz / n_shrubs) * 0.86) * rng.uniform(0.95, 1.08)
        ry = hedge_h * rng.uniform(0.48, 0.56)
        cy = soil_y + ry * 0.78
        mounds.append((cx, cy, cz, rx, ry, rz))

    # Subtle woody basal stems nestled down near the mulch line
    bm_wood = bmesh.new()
    for cx, cy, cz, rx, ry, rz in mounds:
        for _ in range(3):
            bx = cx + rng.uniform(-rx * 0.25, rx * 0.25)
            bz = cz + rng.uniform(-rz * 0.25, rz * 0.25)
            tx = bx + rng.uniform(-rx * 0.30, rx * 0.30)
            tz = bz + rng.uniform(-rz * 0.30, rz * 0.30)
            ty = soil_y + ry * rng.uniform(0.55, 0.95)
            p0 = Vector(mc.g2b(bx, soil_y - 0.01, bz))
            p1 = Vector(mc.g2b(tx, ty, tz))
            dvec = p1 - p0
            ln = dvec.length
            if ln < 0.05:
                continue
            zax = dvec / ln
            ref = Vector((0.0, 0.0, 1.0)) if abs(zax.z) < 0.9 else Vector((1.0, 0.0, 0.0))
            uax = (ref - zax * ref.dot(zax)).normalized()
            vax = zax.cross(uax)
            r0, r1 = 0.013, 0.006
            ring0, ring1 = [], []
            for k in range(5):
                ang = 2.0 * math.pi * k / 5.0
                dir_v = uax * math.cos(ang) + vax * math.sin(ang)
                ring0.append(bm_wood.verts.new(p0 + dir_v * r0))
                ring1.append(bm_wood.verts.new(p1 + dir_v * r1))
            for k in range(5):
                kn = (k + 1) % 5
                bm_wood.faces.new((ring0[k], ring0[kn], ring1[kn], ring1[k]))
    if bm_wood.faces:
        out.append(mc._create_bmesh_object(f"{name}-branches", bm_wood, mat=p["wood_branch"], smooth=False))
    else:
        bm_wood.free()

    # Recessed irregular deep-shadow interior core (`hedge_core` #193014, NOT smooth bright lime balls!).
    # Heavily jittered & shrunk inside the foliage envelope so only dense overlapping 3D leaf clusters
    # form the visible exterior silhouette at 1 m close-up distance.
    bm_core = bmesh.new()
    for cx, cy, cz, rx, ry, rz in mounds:
        for lobe in range(2):
            off_x = rng.uniform(-rx * 0.22, rx * 0.22) if lobe else 0.0
            off_z = rng.uniform(-rz * 0.22, rz * 0.22) if lobe else 0.0
            scale_k = 0.70 if lobe == 0 else 0.58
            ret = bmesh.ops.create_icosphere(bm_core, subdivisions=1, radius=1.0)
            for v in ret["verts"]:
                j = rng.uniform(0.74, 1.16)
                gx = max(ix0 + 0.05, min(ix1 - 0.05, cx + off_x + v.co.x * rx * scale_k * j))
                gy = max(soil_y, cy - 0.02 + v.co.z * ry * scale_k * j)
                gz = max(iz0 + 0.05, min(iz1 - 0.05, cz + off_z - v.co.y * rz * scale_k * j))
                v.co = Vector(mc.g2b(gx, gy, gz))
    out.append(mc._create_bmesh_object(f"{name}-core", bm_core, mat=p["hedge_core"], smooth=False))

    # Dense multi-layered overlapping 3-leaf California boxwood twig sprigs covering BOTH an inner
    # mid-canopy layer (rad 0.70..0.90) AND an outer sunlit leaf-cluster shell (rad 0.88..1.08),
    # completely hiding the interior shadow core with rich organic foliage depth up close & far!
    leaf_mats = (
        p["hedge_deep"],
        p["hedge_dark"],
        p["hedge"],
        p["hedge_olive"],
        p["hedge_sage"],
        p["hedge_light"],
        p["hedge_sun"],
    )
    bms = [bmesh.new() for _ in leaf_mats]
    sprigs_per_mound = max(140, (leaf_budget // 3) // max(1, len(mounds)))

    for cx, cy, cz, rx, ry, rz in mounds:
        for sp_i in range(sprigs_per_mound):
            is_inner = (sp_i % 3) == 0
            u_ang = rng.uniform(0.0, 2.0 * math.pi)
            cos_p = rng.uniform(-0.34, 1.0)
            sin_p = math.sqrt(max(0.0, 1.0 - cos_p * cos_p))
            rad = rng.uniform(0.70, 0.90) if is_inner else rng.uniform(0.86, 1.08)
            nx = sin_p * math.cos(u_ang)
            ny = cos_p
            nz = sin_p * math.sin(u_ang)
            # Subtle organic surface undulation so the hedge silhouette isn't an exact ellipsoid
            wobble = 1.0 + 0.10 * math.sin(u_ang * 3.0 + cx * 2.1 + cz * 1.7)
            lx_p = max(ix0 - 0.05, min(ix1 + 0.05, cx + nx * rx * rad * wobble))
            ly_p = max(soil_y + 0.03, cy + ny * ry * rad * wobble)
            lz_p = max(iz0 - 0.05, min(iz1 + 0.05, cz + nz * rz * rad * wobble))
            h_frac = max(0.0, min(1.0, (ly_p - soil_y) / max(0.25, hedge_h)))

            # Build a 3-leaf radiating twig rosette at (lx_p, ly_p, lz_p)
            base_az = rng.uniform(0.0, 2.0 * math.pi)
            for lf in range(3):
                if is_inner or h_frac < 0.24:
                    mi = rng.choice((0, 0, 1, 1, 2))
                elif h_frac > 0.68 and rad > 0.96:
                    mi = rng.choice((2, 3, 4, 5, 5, 6))
                else:
                    mi = rng.choice((1, 2, 2, 3, 3, 4, 5))

                az = base_az + lf * (2.0 * math.pi / 3.0) + rng.uniform(-0.35, 0.35)
                # Sky-biased outward normal (`ny >= 0.38`) for natural top-lit boxwood shading
                sky_n = Vector((
                    nx * 0.55 + math.cos(az) * 0.35,
                    max(0.40, ny * 0.65 + 0.45 + rng.uniform(-0.12, 0.20)),
                    nz * 0.55 + math.sin(az) * 0.35,
                )).normalized()
                raw_dir = Vector((math.cos(az), rng.uniform(0.05, 0.45), math.sin(az)))
                out_dir = raw_dir - sky_n * raw_dir.dot(sky_n)
                if out_dir.length < 1e-4:
                    out_dir = Vector((1.0, 0.0, 0.0)) - sky_n * sky_n.x
                out_dir.normalize()
                side = out_dir.cross(sky_n).normalized()

                leaf_len = rng.uniform(0.064, 0.115) if is_inner else rng.uniform(0.048, 0.092)
                leaf_w = leaf_len * rng.uniform(0.56, 0.76)
                node_pt = Vector((lx_p, ly_p, lz_p)) + out_dir * (leaf_len * 0.12)
                p_base = node_pt - out_dir * (leaf_len * 0.22)
                p_tip = node_pt + out_dir * (leaf_len * 0.78)
                p_l = node_pt + out_dir * (leaf_len * 0.24) - side * (leaf_w * 0.5)
                p_r = node_pt + out_dir * (leaf_len * 0.24) + side * (leaf_w * 0.5)

                bm = bms[mi]
                v0 = bm.verts.new(mc.g2b(p_base.x, p_base.y, p_base.z))
                v1 = bm.verts.new(mc.g2b(p_l.x, p_l.y, p_l.z))
                v2 = bm.verts.new(mc.g2b(p_tip.x, p_tip.y, p_tip.z))
                v3 = bm.verts.new(mc.g2b(p_r.x, p_r.y, p_r.z))
                bm.faces.new((v0, v3, v2, v1))

    for mi, (bm, mat) in enumerate(zip(bms, leaf_mats)):
        if bm.faces:
            out.append(mc._create_bmesh_object(f"{name}-foliage-{mi}", bm, mat=mat, smooth=False, recalc_normals=False))
        else:
            bm.free()

    return out


# --------------------------------------------------------------------------- site
def build_site(p: dict[str, Any]) -> list[Any]:
    out: list[Any] = []
    rng = random.Random(4107)

    # Dark caulk subbase directly under concrete joints, and a precast perimeter foundation skirt
    # so the slab never floats over lower adjacent terrain.
    out.append(_box("site-subbase", 0.0, -P.SLAB_T, 0.0, P.LOT_W, -0.002, P.LOT_D, p["caulk_dark"]))
    out.append(_box("site-skirt", -0.04, -1.80, -0.04, P.LOT_W + 0.04, -P.SLAB_T, P.LOT_D + 0.04, p["precast"], bevel=0.01))

    # Two-surface California fuel-station pavement on a 3 m saw-cut concrete grid
    # (matching `01_Shell_gas_station_in_San_Francisco.jpg`):
    # - Continuous poured 4K Portland-cement concrete (`deck`) spanning the entire main
    #   forecourt from 19th Ave (`Z = 0`) across the canopy, UST vault, north pylon apron,
    #   and south Air/Water apron (`X = 6..45.5, Z = 0..19.5`), plus scored concrete
    #   storefront promenade (`deck_walk`).
    # - Continuous rolled 4K weathered blacktop (`asphalt` -> clean_asphalt + hairline cracks)
    #   strictly across the rear/south car-wash turnaround loop (`Z >= 19.5`) and SW dumpster
    #   service strip (`X < 6.0`).
    nx = math.ceil(P.LOT_W / P.SLAB_GRID)
    nz = math.ceil(P.LOT_D / P.SLAB_GRID)
    j = P.SLAB_JOINT * 0.5
    for ix in range(nx):
        for iz in range(nz):
            x0 = ix * P.SLAB_GRID
            x1 = min(P.LOT_W, x0 + P.SLAB_GRID)
            z0 = iz * P.SLAB_GRID
            z1 = min(P.LOT_D, z0 + P.SLAB_GRID)
            xc = (x0 + x1) * 0.5
            zc = (z0 + z1) * 0.5
            in_forecourt_conc = (
                ((6.0 <= xc <= P.LOT_W) and (0.0 <= zc <= 19.5))
                or ((2.2 <= xc < 6.0) and (0.0 <= zc <= 4.2))
            )
            in_shop_walk = (15.0 <= xc <= 42.0) and (19.5 <= zc <= 22.5)
            if in_forecourt_conc:
                dy = rng.uniform(-0.0014, 0.0014)
                out.append(_box(f"slab-{ix}-{iz}", x0 + j, -P.SLAB_T, z0 + j, x1 - j, dy, z1 - j, p["deck"], bevel=P.SLAB_BEVEL))
            elif in_shop_walk:
                dy = 0.002
                out.append(_box(f"slab-{ix}-{iz}", x0 + j, -P.SLAB_T, z0 + j, x1 - j, dy, z1 - j, p["deck_walk"], bevel=P.SLAB_BEVEL))
            else:
                out.append(_box(f"slab-{ix}-{iz}", x0, -P.SLAB_T, z0, x1, 0.0, z1, p["asphalt"], bevel=0.0))

    # Crisp dark elastomeric expansion-joint caulk strips along concrete forecourt saw-cuts
    for gx in (6.0, 9.0, 12.0, 15.0, 18.0, 21.0, 24.0, 27.0, 30.0, 33.0, 36.0, 39.0, 42.0):
        z_end = 4.15 if gx == 6.0 else 19.42
        out.append(_box(f"caulk-x-{gx:.0f}", gx - 0.007, -0.003, 0.08, gx + 0.007, 0.0012, z_end, p["caulk_dark"]))
    for gz in (3.0, 6.0, 9.0, 12.0, 15.0, 18.0):
        x_start = 2.28 if gz == 3.0 else 6.08
        out.append(_box(f"caulk-z-{gz:.0f}", x_start, -0.003, gz - 0.007, P.LOT_W - 0.08, 0.0012, gz + 0.007, p["caulk_dark"]))
    # Storefront sidewalk score control joints every 1.5 m along the promenade
    for sx_j in range(16, 42, 2):
        out.append(_box(f"walk-joint-{sx_j}", sx_j - 0.006, 0.0, 19.56, sx_j + 0.006, 0.0032, 22.05, p["caulk_dark"]))

    # Flush weathered precast transition ribbon borders separating forecourt concrete from rear/dumpster blacktop
    out.append(_box("pad-border-sw", 5.92, 0.0, 4.12, 6.08, 0.004, 19.58, p["precast_weathered"], bevel=0.003))
    out.append(_box("pad-border-sw-air", 2.15, 0.0, 4.12, 6.08, 0.004, 4.28, p["precast_weathered"], bevel=0.003))
    out.append(_box("pad-border-e-south", 5.92, 0.0, 19.42, 15.08, 0.004, 19.58, p["precast_weathered"], bevel=0.003))
    out.append(_box("pad-border-e-north", 41.92, 0.0, 19.42, P.LOT_W - 0.02, 0.004, 19.58, p["precast_weathered"], bevel=0.003))

    # Soft-alpha photoreal UV0 tire-track & subtle engine-oil wear decals along the 4 fueling lanes
    # (alpha smoothly feathers to 0 around every border -> zero hard rectangular edges!)
    for li, lz in enumerate((2.35, 7.10, 10.30, 15.05)):
        # Two fueling stopping zones per lane (aligned with south & north dispensers; V runs along +X)
        for di, dx in enumerate(P.DISPENSER_XS):
            out.append(
                _uv_ground(
                    f"fuel-lane-wear-{li}-{di}",
                    dx - 2.65,
                    lz - 1.15,
                    dx + 2.65,
                    lz + 1.15,
                    0.0034,
                    p["uv_forecourt_wear"],
                    uv_px=(0, 0, 512, 1024),
                    along_x=True,
                )
            )
    # Subtle dark rubber wheel-track darkening aligned strictly with actual vehicle driving paths
    # (car-wash queuing lane, EV stall pull-ins & 19th Ave driveway entries — ZERO overlapping blobs!)
    for wi, (wx0, wz0, wx1, wz1, along_x) in enumerate((
        (6.8, 33.25, 16.4, 36.05, True),    # car-wash queuing lane aligned w/ tire tracks
        (10.8, 22.75, 15.6, 25.15, True),   # accessible EV stall pull-in track
        (10.8, 26.85, 15.6, 29.25, True),   # standard EV stall pull-in track
        (9.8, 0.5, 13.4, 7.5, False),       # south 19th Ave driveway entry track
        (34.3, 0.5, 37.9, 7.5, False),      # north 19th Ave driveway entry track
    )):
        out.append(_uv_ground(f"asphalt-wear-{wi}", wx0, wz0, wx1, wz1, 0.0028, p["uv_forecourt_wear"], uv_px=(512, 0, 1024, 512), along_x=along_x))

    # Clean recessed under-curb apron seals strictly OUTSIDE the two 19th Ave driveway cuts
    # (`DRIVEWAY_MAIN_XS = (9.6..13.6), (34.1..38.1)`), plus flush SF DPW poured-concrete driveway
    # aprons across both openings (zero poking side wedges, zero dark asphalt slot!).
    out.append(_box("west-curb-seal-s", 0.0, -0.36, -0.10, 9.52, -0.004, 0.04, p["precast_weathered"]))
    out.append(_box("west-curb-seal-n", 38.18, -0.36, -0.10, P.LOT_W, -0.004, 0.04, p["precast_weathered"]))
    for di, (dxa, dxb) in enumerate(P.DRIVEWAY_MAIN_XS):
        # Smooth flush concrete throat apron bridging the street driveway cut straight into the lot
        out.append(
            gc.add_slab(
                f"west-driveway-ramp-{di}",
                [
                    (dxa - 0.12, -0.045, -0.36),
                    (dxb + 0.12, -0.045, -0.36),
                    (dxb + 0.12, 0.001, 0.06),
                    (dxa - 0.12, 0.001, 0.06),
                ],
                0.34,
                mat=p["deck"],
                mat_side=p["precast_weathered"],
                bevel=0.004,
            )
        )
        # Subtle painted white driveway edge guide stripes inside the lot so both 19th Ave entries read unmistakably as vehicle driveways
        out.append(_box(f"west-drv-line-s-{di}", dxa - 0.08, 0.0, 0.25, dxa + 0.04, 0.0038, 3.60, p["paint_white_line"]))
        out.append(_box(f"west-drv-line-n-{di}", dxb - 0.04, 0.0, 0.25, dxb + 0.08, 0.0038, 3.60, p["paint_white_line"]))

    # Storefront pedestrian promenade edge stripe (safety yellow), curb weathering strip,
    # yellow ADA truncated-dome tactile warning pad, and anti-ram bollards.
    out.append(_box("shop-walk-curb-shadow", P.SHOP_X[0], 0.0, 20.36, P.SHOP_X[1], 0.0035, 20.43, p["precast_weathered"]))
    out.append(_box("shop-walk-stripe", P.SHOP_X[0], 0.0, 20.43, P.SHOP_X[1], 0.005, 20.54, p["paint_yellow"]))
    dx0, dx1 = P.DOOR_X
    out.append(_box("ada-tactile-pad", dx0, 0.0, 20.56, dx1, 0.007, 21.14, p["paint_yellow"], bevel=0.002))
    for di in range(11):
        for dj in range(4):
            tx = dx0 + 0.10 + di * 0.17
            tz = 20.64 + dj * 0.14
            out.append(_cyl(f"ada-dome-{di}-{dj}", tx, 0.007, tz, 0.016, 0.005, p["safety_yellow"], segs=8))
    for bi, bx in enumerate((17.40, 20.50, 25.95, 29.05, 32.10, 35.15, 39.25)):
        out.append(_cyl(f"shop-bollard-base-{bi}", bx, 0.0, 20.62, 0.105, 0.025, p["cast_iron"], segs=14))
        out.append(_cyl(f"shop-bollard-{bi}", bx, 0.025, 20.62, 0.078, 0.90, p["safety_yellow"], segs=16))
        out.append(_cyl(f"shop-bollard-reflect-{bi}", bx, 0.72, 20.62, 0.080, 0.06, p["enamel_white"], segs=16))
        out.append(_cyl(f"shop-bollard-cap-{bi}", bx, 0.925, 20.62, 0.080, 0.04, p["enamel_red"], segs=16, r_top=0.062))

    # Bolted stainless storm trench drains across the north and south canopy fueling entries.
    cz0, cz1 = P.CANOPY_Z
    mid_z = (cz0 + cz1) * 0.5
    for si, x in enumerate((P.CANOPY_X[0] - 0.45, P.CANOPY_X[1] + 0.45)):
        for i, (za, zb) in enumerate(((cz0 + 1.0, mid_z - 0.4), (mid_z + 0.4, cz1 - 1.0))):
            tag = f"{si}-{i}"
            out.append(_box(f"drain-frame-{tag}", x - 0.10, -0.02, za, x + 0.10, 0.0045, zb, p["brushed_stainless"], bevel=0.003))
            out.append(_box(f"drain-void-{tag}", x - 0.065, -0.015, za + 0.02, x + 0.065, 0.0048, zb - 0.02, p["caulk_dark"]))
            n = int((zb - za - 0.04) / 0.055)
            for b in range(n):
                bz = za + 0.03 + b * 0.055
                out.append(_box(f"drain-bar-{tag}-{b}", x - 0.065, 0.0, bz, x + 0.065, 0.0062, bz + 0.024, p["brushed_stainless"]))
            # Stainless locking bolts along grate sections
            for bz_bolt in (za + 0.25, (za + zb) * 0.5, zb - 0.25):
                for sx_b in (-0.082, 0.082):
                    out.append(_cyl(f"drain-bolt-{tag}-{bz_bolt:.2f}-{sx_b:+.2f}", x + sx_b, 0.0045, bz_bolt, 0.009, 0.004, p["chrome"], segs=6, smooth=False))

    # Two weathered cast-iron catch basins in the driving aisle between canopy and shop.
    for i, (cx, cz) in enumerate(((P.CANOPY_X[0] + 2.5, P.CANOPY_Z[1] + 2.5), (P.CANOPY_X[1] - 2.5, P.CANOPY_Z[1] + 2.5))):
        out.append(_cyl(f"basin-ring-{i}", cx, -0.01, cz, 0.35, 0.013, p["cast_iron"], segs=28))
        out.append(_cyl(f"basin-void-{i}", cx, -0.008, cz, 0.29, 0.012, p["caulk_dark"], segs=28))
        for k in range(6):
            rib = mc.add_box(f"basin-rib-{i}-{k}", -0.27, 0.003, -0.014, 0.27, 0.008, 0.014, mat=p["cast_iron"])
            if rib is not None:
                out.append(gc.place(rib, (cx, 0.0, cz), yaw_deg=k * 30.0))

    # Lincoln Way north planter: weathered kerb bed, lush organic multi-layered shrub hedge,
    # taller concrete light-pole pedestal, tank vent risers, and bollards.
    px0, px1 = P.PLANTER_X
    pz0, pz1 = P.PLANTER_Z
    bz0, bz1 = P.PLANTER_BLOCK_Z
    out.append(_box("planter-block", px0, 0.0, bz0, px1, P.PLANTER_BLOCK_H, bz1, p["precast"], bevel=0.014, segs=2))
    out.append(_box("planter-block-cap", px0 - 0.02, P.PLANTER_BLOCK_H - 0.05, bz0 - 0.02, px1 + 0.02, P.PLANTER_BLOCK_H, bz1 + 0.02, p["precast_weathered"], bevel=0.008))
    # Slender dark-bronze square lot light pole rising from the planter's concrete block
    # (matching exact-spot `01_Shell_gas_station_in_San_Francisco.jpg` slender shaft & slim LED head).
    pole_x, pole_z = (px0 + px1) * 0.5, (bz0 + bz1) * 0.5
    out.append(_box("lot-pole-base", pole_x - 0.12, P.PLANTER_BLOCK_H, pole_z - 0.12, pole_x + 0.12, P.PLANTER_BLOCK_H + 0.04, pole_z + 0.12, p["steel_dark"], bevel=0.005))
    out.append(_box("lot-pole-shaft", pole_x - 0.055, P.PLANTER_BLOCK_H + 0.04, pole_z - 0.055, pole_x + 0.055, 6.85, pole_z + 0.055, p["steel_dark"], bevel=0.006))
    out.append(_box("lot-pole-head", pole_x - 0.46, 6.76, pole_z - 0.14, pole_x + 0.08, 6.88, pole_z + 0.14, p["steel_dark"], bevel=0.006))
    out.append(_box("lot-pole-lens", pole_x - 0.42, 6.75, pole_z - 0.10, pole_x - 0.04, 6.764, pole_z + 0.10, p["led_downlight"]))
    # Lush organic shrub hedge running along Lincoln Way east of the concrete light block
    out += _organic_hedge("lincoln-planter", px0, bz1, px1, pz1, P.PLANTER_H, P.HEDGE_H + 0.14, p, rng, leaf_budget=2800)
    bw = P.BOLLARD_W
    for i, bz in enumerate((pz1 + 0.35, pz1 + 1.45)):
        out.append(_box(f"front-bollard-{i}", px1 + 0.06, 0.0, bz - bw * 0.5, px1 + 0.06 + bw, P.BOLLARD_H, bz + bw * 0.5, p["enamel_white"], bevel=0.012, segs=2))
        out.append(_box(f"front-bollard-base-{i}", px1 + 0.04, 0.0, bz - bw * 0.5 - 0.02, px1 + 0.08 + bw, 0.06, bz + bw * 0.5 + 0.02, p["steel_dark"], bevel=0.006))

    # Perimeter precast walls enclosing south boundary and east boundary flanking car wash.
    t = P.LOW_WALL_T
    h = P.LOW_WALL_H
    lw0, lw1 = P.LOW_WALL_Z
    out.append(_box("lowwall", 0.30, 0.0, lw0, 0.30 + t, h, lw1, p["precast"], bevel=0.006))
    out.append(_box("lowwall-cap", 0.26, h, lw0 - 0.04, 0.34 + t, h + 0.06, lw1 + 0.04, p["precast_weathered"], bevel=0.008))
    ez0, ez1 = P.EAST_WALL_Z
    for tag, (exa, exb), eh in (
        ("eastwall-south", P.EAST_WALL_SOUTH_X, P.EAST_WALL_SOUTH_H),
        ("eastwall-north", P.EAST_WALL_NORTH_X, P.EAST_WALL_NORTH_H),
    ):
        out.append(_box(tag, exa, 0.0, ez0, exb, eh, ez1, p["precast"], bevel=0.006))
        out.append(_box(f"{tag}-cap", exa - 0.03, eh, ez0 - 0.04, exb + 0.03, eh + 0.06, ez1 + 0.04, p["precast_weathered"], bevel=0.008))
    # Continuous grounded precast toe curbs along the car-wash lane side of the east retaining walls
    # (clear of wall AABB at ez0 and clearance gantry at X=16.55 -> zero overlap, real curb-to-asphalt seam!).
    out.append(_box("eastwall-south-curb", 0.56, 0.0005, ez0 - 0.14, 16.25, 0.14, ez0 - 0.002, p["precast_weathered"], bevel=0.012, segs=2))
    out.append(_box("eastwall-north-curb", 39.82, 0.0005, ez0 - 0.14, 45.10, 0.14, ez0 - 0.002, p["precast_weathered"], bevel=0.012, segs=2))
    # Architectural precast end pier terminating `eastwall-north` cleanly at the Lincoln Way property line
    out.append(_box("eastwall-north-pier", 45.14, 0.0, ez0 - 0.06, 45.49, P.EAST_WALL_NORTH_H + 0.06, ez1 + 0.08, p["precast"], bevel=0.010, segs=2))
    out.append(_box("eastwall-north-pier-cap", 45.10, P.EAST_WALL_NORTH_H + 0.06, ez0 - 0.10, 45.52, P.EAST_WALL_NORTH_H + 0.12, ez1 + 0.12, p["precast_weathered"], bevel=0.008))

    # Landscape planter islands: car-wash queue island & SW corner bed — dense multi-layer boxwood shrubs!
    out += _organic_hedge("drive-planter", P.DRIVE_PLANTER_X[0], P.DRIVE_PLANTER_Z[0], P.DRIVE_PLANTER_X[1], P.DRIVE_PLANTER_Z[1], P.PLANTER_H, P.HEDGE_H + 0.18, p, rng, leaf_budget=3400)
    out += _organic_hedge("sw-planter", P.SW_PLANTER_X[0], P.SW_PLANTER_Z[0], P.SW_PLANTER_X[1], P.SW_PLANTER_Z[1], P.PLANTER_H, P.HEDGE_H + 0.16, p, rng, leaf_budget=2200)

    # Glossy wet 4K car-wash bay concrete deck, seamless Lincoln Way exit apron + SF flared
    # precast curb-return wings & east retaining cheek sealing both bottom-left & bottom-right seams!
    cw_x0, cw_x1 = P.CARWASH_X
    cw_tz0, cw_tz1 = P.CARWASH_TUNNEL_Z
    out.append(_box("carwash-floor-track", cw_x0 - 0.25, 0.0, cw_tz0 + 0.02, cw_x1 + 0.25, 0.004, cw_tz1 - 0.02, p["deck_wash"]))
    out.append(_box("site-exit-apron", P.LOT_W - 0.06, -P.SLAB_T, 32.02, P.LOT_W + 1.18, 0.002, P.LOT_D + 0.16, p["asphalt"], bevel=0.0))
    out.append(_box("site-exit-apron-skirt", P.LOT_W - 0.06, -1.80, 31.90, P.LOT_W + 1.22, -P.SLAB_T, P.LOT_D + 0.24, p["precast"]))
    # Smooth sloped SF concrete driveway flare wing on west edge (meeting sidewalk lip height cleanly!)
    out.append(
        gc.add_slab(
            "exit-apron-flare-west",
            [
                (P.LOT_W - 0.04, 0.145, 31.85),
                (P.LOT_W + 1.22, 0.145, 31.85),
                (P.LOT_W + 1.22, 0.004, 32.98),
                (P.LOT_W - 0.04, 0.004, 32.98),
            ],
            0.40,
            mat=p["precast"],
            mat_side=p["precast_weathered"],
            bevel=0.006,
        )
    )
    # Matching east flare apron + stepped architectural concrete retaining cheek-wall completely
    # enclosing the clipped terrain/sidewalk sliver beside the neighbouring brick building!
    out.append(
        gc.add_slab(
            "exit-apron-flare-east",
            [
                (P.LOT_W - 0.04, 0.004, 37.18),
                (P.LOT_W + 1.22, 0.004, 37.18),
                (P.LOT_W + 1.22, 0.125, 38.45),
                (P.LOT_W - 0.04, 0.125, 38.45),
            ],
            0.48,
            mat=p["precast"],
            mat_side=p["precast_weathered"],
            bevel=0.006,
        )
    )
    out.append(_box("exit-east-cheek-wall", 44.30, -0.45, 37.82, 45.78, 0.48, 38.92, p["precast"], bevel=0.010, segs=2))
    out.append(_box("exit-east-cheek-cap", 44.26, 0.48, 37.78, 45.82, 0.54, 38.96, p["precast_weathered"], bevel=0.008))
    out.append(_box("exit-east-curb-seal", 45.74, -0.45, 37.82, P.LOT_W + 1.22, 0.145, 38.96, p["precast_weathered"], bevel=0.006))

    import tex_carwash as TC

    lw = P.LOT_LINE_W
    # Car-wash approach (`X = 7.40 .. cw_x0`) and exit (`X = cw_x1 .. LOT_W`) use the native 4K
    # scan-backed `gas-uv-wash-floor` decal (`RoadLines004` worn chipped paint + glossy wet
    # tire-track runoff draining out of the bay) instead of razor-sharp solid-color plastic strips!
    uv_wf = p.get("uv_wash_floor")
    lane_z = P.CARWASH_LANE_Z
    if uv_wf is not None:
        out.append(gc.add_uv_panel(
            "dt-approach-4k-decal",
            (12.70, 0.0044, lane_z),
            (0.0, 1.0, 0.0),
            4.56, 10.60,
            mat=uv_wf,
            uv_rect=TC.UV_APPROACH_WET,
            right=(0.0, 0.0, 1.0),
            up=(1.0, 0.0, 0.0),
        ))
        out.append(gc.add_uv_panel(
            "dt-exit-4k-decal",
            (42.40, 0.0044, lane_z),
            (0.0, 1.0, 0.0),
            4.56, 5.40,
            mat=uv_wf,
            uv_rect=TC.UV_EXIT_WET,
            right=(0.0, 0.0, 1.0),
            up=(1.0, 0.0, 0.0),
        ))
    for ai, (ax, az, yaw_deg) in enumerate((
        (7.80, 17.80, -145.0),
        (3.40, 25.00, -90.0),
    )):
        out += _road_arrow(f"dt-arrow-{ai}", ax, az, yaw_deg, p["paint_white_line"])

    # South parking bays: accessible EV space, hatched access aisle, ordinary EV stall.
    # Every dimension from California street-standards table in params.
    x0, x1 = P.PARKING_X
    z_sp0, z_sp1, z_ai1, z_st1 = P.PARKING_ZS
    # Weathered precast trapezoidal wheel stops with galvanized rebar anchor pins!
    for i, zc in enumerate(((z_sp0 + z_sp1) * 0.5, (z_ai1 + z_st1) * 0.5)):
        wx_a = x1 - 0.38 - P.WHEEL_STOP_D
        wx_b = x1 - 0.38
        out.append(_box(f"wheel-stop-base-{i}", wx_a, 0.0, zc - 0.90, wx_b, P.WHEEL_STOP_H * 0.55, zc + 0.90, p["precast_weathered"], bevel=0.010))
        out.append(_box(f"wheel-stop-top-{i}", wx_a + 0.022, P.WHEEL_STOP_H * 0.50, zc - 0.87, wx_b - 0.022, P.WHEEL_STOP_H, zc + 0.87, p["precast"], bevel=0.014, segs=2))
        for pz in (zc - 0.58, zc + 0.58):
            out.append(_cyl(f"wheel-stop-pin-{i}-{pz:.2f}", (wx_a + wx_b) * 0.5, P.WHEEL_STOP_H - 0.002, pz, 0.011, 0.014, p["steel_dark"], segs=8))

    # CBC Chapter 11B accessible stall borders + access aisle hatching + EV green stall striping
    out.append(_box("acc-border-a", x0, 0.0, z_sp0, x1, 0.004, z_sp0 + lw, p["paint_blue"]))
    out.append(_box("acc-border-b", x0, 0.0, z_sp1 - lw, x1, 0.004, z_sp1, p["paint_blue"]))
    out.append(_box("acc-border-c", x0, 0.0, z_sp0, x0 + lw, 0.004, z_sp1, p["paint_blue"]))
    out.append(_box("acc-border-d", x1 - lw, 0.0, z_sp0, x1, 0.004, z_sp1, p["paint_blue"]))
    out.append(_box("acc-aisle-edge", x0, 0.0, z_ai1 - lw, x1, 0.004, z_ai1, p["paint_blue"]))
    # Green EV stall lines for the standard EV bay + green EV accent header bands in both EV stalls
    out.append(_box("stall-ev-edge-e", x0, 0.0, z_st1 - lw, x1, 0.004, z_st1, p["paint_green_ev"]))
    out.append(_box("stall-ev-edge-w", x0, 0.0, z_ai1 + 0.02, x1, 0.004, z_ai1 + 0.02 + lw, p["paint_green_ev"]))
    out.append(_box("stall-ev-head-0", x1 - 0.62, 0.0, z_sp0 + 0.14, x1 - 0.48, 0.0042, z_sp1 - 0.14, p["paint_green_ev"]))
    out.append(_box("stall-ev-head-1", x1 - 0.62, 0.0, z_ai1 + 0.14, x1 - 0.48, 0.0042, z_st1 - 0.14, p["paint_green_ev"]))
    out.append(_box("stall-ev-foot-1", x0, 0.0, z_ai1 + 0.02, x0 + lw, 0.004, z_st1, p["paint_green_ev"]))
    ground_right, ground_up = (0.0, 0.0, 1.0), (1.0, 0.0, 0.0)
    ev_st_z = (z_ai1 + z_st1) * 0.5
    out.append(_text("ev-ground-lbl", "EV ONLY", (x0 + 1.25, 0.0045, ev_st_z), (0.0, 1.0, 0.0), 0.34, p["paint_green_ev"], extrude=0.002, right=ground_right, up=ground_up, flat=True))

    n_hatch = int((x1 - x0) / P.ACCESSIBLE_HATCH_SPACING)
    for k in range(1, n_hatch):
        hx = x0 + k * P.ACCESSIBLE_HATCH_SPACING
        out.append(_box(f"acc-hatch-{k}", hx - lw * 0.5, 0.0, z_sp1, hx + lw * 0.5, 0.004, z_ai1, p["paint_blue"]))
    aisle_z = (z_sp1 + z_ai1) * 0.5
    aisle_x = (x0 + x1) * 0.5
    out.append(_text("acc-no", "NO", (aisle_x + 0.26, 0.004, aisle_z), (0.0, 1.0, 0.0), P.ACCESSIBLE_LETTER_H, p["paint_white_line"], extrude=0.002, right=ground_right, up=ground_up))
    out.append(_text("acc-parking", "PARKING", (aisle_x - 0.26, 0.004, aisle_z), (0.0, 1.0, 0.0), P.ACCESSIBLE_LETTER_H, p["paint_white_line"], extrude=0.002, right=ground_right, up=ground_up))
    out += _isa_symbol("acc-isa-ground", (x1 - 1.55, 0.004, (z_sp0 + z_sp1) * 0.5), ground_right, ground_up, (0.0, 1.0, 0.0), P.ACCESSIBLE_ISA_SIZE, p)

    # Accessible stall sign post at head of space (facing -X south):
    # Reuses our shipped internal weathered California `disabledParking-v2` sign texture on a
    # chamfered brushed-aluminum blank with stainless button-head mounting bolts!
    sign_w = 0.36
    sign_h = 0.36
    sz = P.EV_SIGN_Z
    out.append(_cyl("acc-sign-post", x1 + 0.06, 0.0, sz, 0.030, P.ACCESSIBLE_SIGN_BOTTOM + sign_h + 0.06, p["steel_light"], segs=12))
    out.append(_cyl("acc-sign-base", x1 + 0.06, 0.0, sz, 0.065, 0.025, p["cast_iron"], segs=12))
    out.append(_box("acc-sign-plate", x1 + 0.024, P.ACCESSIBLE_SIGN_BOTTOM, sz - sign_w * 0.5, x1 + 0.032, P.ACCESSIBLE_SIGN_BOTTOM + sign_h, sz + sign_w * 0.5, p["brushed_stainless"], bevel=0.002))
    out.append(gc.add_uv_panel(
        "acc-sign-uv",
        (x1 + 0.022, P.ACCESSIBLE_SIGN_BOTTOM + sign_h * 0.5, sz),
        (-1.0, 0.0, 0.0),
        sign_w - 0.006, sign_h - 0.006,
        mat=p["uv_ev_air"],
        uv_px=(788, 780, 1016, 1016),
    ))
    for by_s in (P.ACCESSIBLE_SIGN_BOTTOM + 0.045, P.ACCESSIBLE_SIGN_BOTTOM + sign_h - 0.045):
        out.append(_cyl(f"acc-sign-bolt-{by_s:.2f}", x1 + 0.017, by_s, sz, 0.007, 0.012, p["chrome"], segs=8, axis="X"))

    # Underground Storage Tank (UST) fill vault pad north of the canopy:
    # Weathered precast pad, subtle fuel-splash grime decal, 5 API RP 1637 bolted cast-iron
    # & diamond-plate color-coded spill manholes + 2 monitoring wells.
    ust_x = P.FILL_X
    out.append(_box("ust-pad", ust_x - 0.88, 0.0, 10.42, ust_x + 0.88, 0.004, 15.38, p["precast_weathered"], bevel=0.004))
    out.append(_box("ust-stripe-w", ust_x - 0.88, 0.003, 10.42, ust_x - 0.78, 0.0055, 15.38, p["paint_yellow"]))
    out.append(_box("ust-stripe-e", ust_x + 0.78, 0.003, 10.42, ust_x + 0.88, 0.0055, 15.38, p["paint_yellow"]))
    out.append(_box("ust-stripe-s", ust_x - 0.88, 0.003, 10.42, ust_x + 0.88, 0.0055, 10.52, p["paint_yellow"]))
    out.append(_box("ust-stripe-n", ust_x - 0.88, 0.003, 15.28, ust_x + 0.88, 0.0055, 15.38, p["paint_yellow"]))
    out.append(_uv_ground("ust-patina", ust_x - 0.76, 10.55, ust_x + 0.76, 15.25, 0.0052, p["uv_forecourt_wear"], uv_px=(512, 512, 1024, 1024)))
    ust_ports = (
        (11.10, p["enamel_white"], "87"),
        (12.00, p["wash_blue"], "89"),
        (12.90, p["enamel_red"], "91"),
        (13.80, p["enamel_yellow"], "D"),
        (14.70, p["enamel_orange"], "V"),
    )
    for i, (fz, lid_mat, _code) in enumerate(ust_ports):
        out.append(_cyl(f"fill-collar-{i}", ust_x, 0.0, fz, 0.30, 0.011, p["cast_iron"], segs=24))
        out.append(_cyl(f"fill-skirt-{i}", ust_x, 0.009, fz, 0.26, 0.012, p["diamond_plate"], segs=24))
        out.append(_cyl(f"fill-ring-{i}", ust_x, 0.018, fz, 0.215, 0.010, p["cast_iron"], segs=24))
        out.append(_cyl(f"fill-lid-{i}", ust_x, 0.024, fz, 0.18, 0.010, lid_mat, segs=24))
        out.append(_box(f"fill-lug-{i}", ust_x - 0.055, 0.034, fz - 0.014, ust_x + 0.055, 0.043, fz + 0.014, p["cast_iron"]))
        for ba in range(6):
            ang = math.radians(ba * 60.0)
            out.append(_cyl(f"fill-bolt-{i}-{ba}", ust_x + math.cos(ang) * 0.272, 0.011, fz + math.sin(ang) * 0.272, 0.011, 0.009, p["steel_dark"], segs=6, smooth=False))
    for mi, mz in enumerate((11.40, 14.40)):
        out.append(_cyl(f"ust-monitor-ring-{mi}", ust_x + 1.35, 0.0, mz, 0.145, 0.010, p["cast_iron"], segs=20))
        out.append(_cyl(f"ust-monitor-cap-{mi}", ust_x + 1.35, 0.009, mz, 0.11, 0.008, p["diamond_plate"], segs=20))
        for ba in range(3):
            ang = math.radians(ba * 120.0)
            out.append(_cyl(f"ust-mon-bolt-{mi}-{ba}", ust_x + 1.35 + math.cos(ang) * 0.125, 0.010, mz + math.sin(ang) * 0.125, 0.008, 0.007, p["steel_dark"], segs=6, smooth=False))

    # Underground tank vent risers in the Lincoln Way planter with steel support rack
    # (3 tall galvanized pipes reaching slightly above canopy fascia, matching exact SF photo).
    for i, vz in enumerate(P.VENT_ZS):
        out.append(_cyl(f"vent-{i}", P.VENT_X, P.PLANTER_H - 0.04, vz, 0.048, P.VENT_H - P.PLANTER_H + 0.04, p["steel_light"], segs=16))
        out.append(_cyl(f"vent-cap-{i}", P.VENT_X, P.VENT_H, vz, 0.080, 0.11, p["steel_dark"], segs=16, r_top=0.032))
    for vy in (1.40, 2.65, 3.90):
        out.append(_box(f"vent-tie-{vy:.2f}", P.VENT_X - 0.075, vy, P.VENT_ZS[0] - 0.12, P.VENT_X + 0.075, vy + 0.042, P.VENT_ZS[-1] + 0.12, p["steel_dark"]))

    # Hero Air / Water / Vacuum Commercial Service Bay tucked cleanly south of the 19th Ave driveway
    # (clear concrete stall, slim stainless kiosk + iconic tall curved stainless overhead air-hose boom
    # so it reads immediately as an Air/Water/Vac service station rather than a driveway ticket kiosk!)
    ax, az = P.AIR_POS
    # Painted white Air/Water pull-in service stall lines immediately north of the kiosk (`X = 6.2..8.9`)
    out.append(_box("air-stall-line-s", ax + 0.65, 0.0, 0.70, ax + 0.77, 0.0038, 3.65, p["paint_white_line"]))
    out.append(_box("air-stall-line-e", ax + 0.65, 0.0, 3.55, ax + 3.45, 0.0038, 3.67, p["paint_white_line"]))
    out.append(_box("air-pad", ax - 0.46, 0.0, az - 0.68, ax + 0.46, 0.11, az + 0.68, p["precast"], bevel=0.014, segs=2))
    # Protective yellow safety bollards flanking the Air/Water/Vac kiosk
    for bi, bz_b in enumerate((az - 0.56, az + 0.56)):
        out.append(_cyl(f"air-bollard-base-{bi}", ax + 0.30, 0.11, bz_b, 0.080, 0.02, p["cast_iron"], segs=12))
        out.append(_cyl(f"air-bollard-{bi}", ax + 0.30, 0.13, bz_b, 0.058, 0.84, p["safety_yellow"], segs=14))
        out.append(_cyl(f"air-bollard-cap-{bi}", ax + 0.30, 0.97, bz_b, 0.060, 0.03, p["enamel_red"], segs=14, r_top=0.048))
    # Sculpted brushed-stainless commercial cabinet + contoured Fogline yellow/navy canopy top
    out.append(_box("air-base-skirt", ax - 0.26, 0.11, az - 0.33, ax + 0.26, 0.21, az + 0.33, p["enamel_charcoal"], bevel=0.008))
    out.append(_box("air-cabinet", ax - 0.24, 0.21, az - 0.31, ax + 0.24, 1.38, az + 0.31, p["brushed_stainless"], bevel=0.016, segs=2))
    out.append(_box("air-head-base", ax - 0.26, 1.38, az - 0.34, ax + 0.28, 1.52, az + 0.34, p["wash_blue"], bevel=0.014, segs=2))
    out.append(_box("air-head-crown", ax - 0.24, 1.52, az - 0.32, ax + 0.26, 1.62, az + 0.32, p["brand"], bevel=0.016, segs=2))
    out.append(_box("air-head-light", ax + 0.24, 1.36, az - 0.18, ax + 0.275, 1.385, az + 0.18, p["led_downlight"]))
    # Iconic California tall curved brushed-stainless overhead spring whip-hose boom mast (`Y = 1.62..2.58 m`)
    out.append(_cyl("air-boom-base", ax - 0.08, 1.62, az + 0.14, 0.052, 0.03, p["cast_iron"], segs=14))
    out.append(gc.add_hose(
        "air-boom-mast",
        [
            (ax - 0.08, 1.64, az + 0.14),
            (ax - 0.08, 2.28, az + 0.14),
            (ax + 0.06, 2.54, az + 0.26),
            (ax + 0.28, 2.50, az + 0.42),
        ],
        radius=0.020, mat=p["brushed_stainless"], segments=12, steps=8,
    ))
    out.append(gc.add_hose(
        "air-boom-drop-hose",
        [
            (ax + 0.28, 2.50, az + 0.42),
            (ax + 0.24, 1.98, az + 0.44),
            (ax + 0.08, 1.48, az + 0.42),
            (ax + 0.03, 1.12, az + 0.41),
        ],
        radius=0.010, mat=p["hose_yellow"], segments=8, steps=8,
    ))
    # Crisp UV0 stainless graphic faceplate (`AIR • WATER • VAC`, Tile B of `gas-uv-ev-air`)
    out.append(gc.add_uv_panel("air-uv-face", (ax + 0.242, 0.71, az), (1.0, 0.0, 0.0), 0.54, 0.53, p["uv_ev_air"], uv_px=(512, 8, 1016, 504)))
    # Backlit digital PSI readout screen (`35 PSI • READY`, Bottom-Left of `gas-uv-pylon`)
    out.append(_box("air-psi-bezel", ax + 0.238, 1.06, az - 0.17, ax + 0.255, 1.28, az + 0.17, p["enamel_charcoal"], bevel=0.005))
    out.append(gc.add_uv_panel("air-uv-psi", (ax + 0.257, 1.17, az), (1.0, 0.0, 0.0), 0.30, 0.195, p["uv_pylon"], uv_px=(8, 786, 360, 1016)))
    # Coin slot, contactless tap reader & stainless door latch
    out.append(_box("air-tap-pad", ax + 0.24, 0.95, az - 0.24, ax + 0.265, 1.03, az - 0.16, p["enamel_charcoal"], bevel=0.004))
    out.append(_box("air-tap-led", ax + 0.265, 1.005, az - 0.22, ax + 0.268, 1.018, az - 0.18, p["led_green"]))
    out.append(_box("air-coin-plate", ax + 0.24, 0.95, az + 0.16, ax + 0.26, 1.04, az + 0.24, p["chrome"], bevel=0.003))
    # Side-mounted coiled bright-yellow helical air hose + brass tire chuck (+Z side)
    out.append(_box("air-reel-hook", ax - 0.06, 1.06, az + 0.33, ax + 0.06, 1.18, az + 0.42, p["enamel_charcoal"], bevel=0.006))
    coil_pts = []
    for k in range(34):
        t_c = k / 33.0
        ang = t_c * 4.5 * 2.0 * math.pi
        cy_c = 1.12 - t_c * 0.68
        cx_c = ax + 0.03 + math.cos(ang) * 0.055
        cz_c = az + 0.41 + math.sin(ang) * 0.055
        coil_pts.append((cx_c, cy_c, cz_c))
    out.append(mc.add_tube_path("air-yellow-coil", coil_pts, radius=0.009, segments=8, mat=p["hose_yellow"]))
    # Brass tire inflation wand & dual-foot air chuck holstered beside coil
    out.append(_cyl("air-chuck-body", ax + 0.02, 0.96, az + 0.40, 0.011, 0.18, p["brass"], segs=10))
    out.append(_box("air-chuck-tip", ax + 0.005, 1.13, az + 0.39, ax + 0.055, 1.16, az + 0.42, p["chrome"], bevel=0.003))
    # Heavy corrugated black rubber vacuum hose & tapered nozzle cradle (-Z side)
    out.append(_box("vac-cradle", ax - 0.08, 0.92, az - 0.43, ax + 0.08, 1.12, az - 0.33, p["enamel_charcoal"], bevel=0.006))
    vac_ctrl = [
        (ax - 0.02, 1.24, az - 0.33),
        (ax + 0.04, 1.15, az - 0.48),
        (ax + 0.08, 0.68, az - 0.54),
        (ax + 0.02, 0.28, az - 0.46),
        (ax - 0.02, 0.58, az - 0.40),
        (ax, 0.96, az - 0.39),
    ]
    out.append(gc.add_hose("vac-hose", vac_ctrl, radius=0.024, mat=p["molded_rubber"], segments=10, steps=8))
    out.append(_cyl("vac-nozzle-cuff", ax, 0.96, az - 0.39, 0.028, 0.14, p["enamel_charcoal"], segs=12, r_top=0.018))
    out.append(_box("vac-nozzle-tip", ax - 0.022, 1.09, az - 0.405, ax + 0.022, 1.22, az - 0.375, p["molded_rubber"], bevel=0.004))

    return [o for o in out if o is not None]


def _road_arrow(name: str, cx: float, cz: float, yaw_deg: float, mat) -> list[Any]:
    y = 0.005
    shaft = gc.add_quad(
        f"{name}-shaft",
        [(-0.75, y, 0.14), (0.15, y, 0.14), (0.15, y, -0.14), (-0.75, y, -0.14)],
        mat=mat,
    )
    head = gc.add_quad(
        f"{name}-head",
        [(0.10, y, 0.42), (0.95, y, 0.0), (0.10, y, -0.42)],
        mat=mat,
    )
    parts = [o for o in (shaft, head) if o is not None]
    for o in parts:
        gc.place(o, (cx, 0.0, cz), yaw_deg=yaw_deg)
    return parts


def _isa_symbol(name: str, center, right, up, normal, size: float, p: dict[str, Any]) -> list[Any]:
    out: list[Any] = []
    s = size
    d = 0.003
    pt = lambda u, v, k=0.0: _in_plane(center, right, up, normal, u, v, k)  # noqa: E731
    out.append(gc.add_quad(f"{name}-plate", [pt(-s * 0.5, -s * 0.5), pt(s * 0.5, -s * 0.5), pt(s * 0.5, s * 0.5), pt(-s * 0.5, s * 0.5)], mat=p["paint_blue"]))
    out.append(gc.add_disc(f"{name}-head", *pt(0.02 * s, 0.30 * s, d), 0.055 * s, normal=normal, segments=20, mat=p["text_white"]))
    out.append(gc.add_annulus(f"{name}-wheel", *pt(-0.06 * s, -0.14 * s, d), 0.15 * s, 0.185 * s, normal=normal, segments=32, mat=p["text_white"]))
    for tag, (u0, v0), (u1, v1), w in (
        ("torso", (0.02, 0.22), (0.02, -0.02), 0.035),
        ("arm", (0.02, 0.12), (0.17, 0.06), 0.028),
        ("thigh", (0.02, -0.02), (0.17, -0.02), 0.032),
        ("shin", (0.17, -0.02), (0.22, -0.24), 0.028),
        ("foot", (0.22, -0.24), (0.30, -0.24), 0.024),
    ):
        du, dv = u1 - u0, v1 - v0
        ln = math.hypot(du, dv)
        nu, nv = -dv / ln * w * s * 0.5, du / ln * w * s * 0.5
        out.append(gc.add_quad(f"{name}-{tag}", [pt(u0 * s - nu, v0 * s - nv, d), pt(u1 * s - nu, v1 * s - nv, d), pt(u1 * s + nu, v1 * s + nv, d), pt(u0 * s + nu, v0 * s + nv, d)], mat=p["text_white"]))
    return [o for o in out if o is not None]


def _emblem(name: str, center, normal, r: float, p: dict[str, Any]) -> list[Any]:
    out: list[Any] = []
    right, up = gc.face_basis(normal)
    pt = lambda u, v, k=0.0: _in_plane(center, right, up, normal, u, v, k)  # noqa: E731
    out.append(gc.add_disc(f"{name}-disc", *pt(0.0, 0.0), r, normal=normal, segments=48, mat=p["fascia_white"]))
    out.append(gc.add_annulus(f"{name}-ring", *pt(0.0, 0.0, 0.004), r * 0.76, r * 0.94, normal=normal, segments=48, mat=p["accent"]))
    out.append(gc.add_disc(f"{name}-core", *pt(0.0, 0.0, 0.004), r * 0.66, normal=normal, segments=40, mat=p["brand"]))
    out.append(gc.add_annulus(f"{name}-inner", *pt(0.0, 0.0, 0.008), r * 0.28, r * 0.40, normal=normal, segments=36, mat=p["accent"]))
    return [o for o in out if o is not None]


# ------------------------------------------------------------------------- canopy
def build_canopy(p: dict[str, Any]) -> list[Any]:
    out: list[Any] = []
    x0, x1 = P.CANOPY_X
    z0, z1 = P.CANOPY_Z
    y0 = P.CLEAR_H
    y1 = P.CLEAR_H + P.FASCIA_H
    t = P.FASCIA_T
    j = P.FASCIA_JOINT * 0.5

    def run(a0: float, a1: float, mod: float = P.FASCIA_MODULE) -> list[tuple[float, float]]:
        n = max(1, round((a1 - a0) / mod))
        step = (a1 - a0) / n
        return [(a0 + i * step, a0 + (i + 1) * step) for i in range(n)]

    # Sleek enameled aluminum fascia panels (`fascia_white`, 4K Metal029 — ZERO stucco!).
    # Recessed dark backing strips stay strictly INSIDE the 0.05 m wall thickness (16 mm inset
    # from both outer & inner parapet faces) so ZERO coplanar Z-fighting can occur on the roof!
    out.append(_box("fascia-backing-f", x0 + 0.02, y0 + 0.02, z0 + 0.016, x1 - 0.02, y1 - 0.02, z0 + t - 0.016, p["alu"]))
    out.append(_box("fascia-backing-b", x0 + 0.02, y0 + 0.02, z1 - t + 0.016, x1 - 0.02, y1 - 0.02, z1 - 0.016, p["alu"]))
    out.append(_box("fascia-backing-l", x0 + 0.016, y0 + 0.02, z0 + t + 0.01, x0 + t - 0.016, y1 - 0.02, z1 - t - 0.01, p["alu"]))
    out.append(_box("fascia-backing-r", x1 - t + 0.016, y0 + 0.02, z0 + t + 0.01, x1 - 0.016, y1 - 0.02, z1 - t - 0.01, p["alu"]))

    for i, (a, b) in enumerate(run(x0, x1, 1.5)):
        out.append(_box(f"fascia-front-{i}", a + j, y0, z0, b - j, y1, z0 + t, p["fascia_white"], bevel=0.004))
        out.append(_box(f"fascia-back-{i}", a + j, y0, z1 - t, b - j, y1, z1, p["fascia_white"], bevel=0.004))
    for i, (a, b) in enumerate(run(z0 + t, z1 - t, 1.5)):
        out.append(_box(f"fascia-left-{i}", x0, y0, a + j, x0 + t, y1, b - j, p["fascia_white"], bevel=0.004))
        out.append(_box(f"fascia-right-{i}", x1 - t, y0, a + j, x1, y1, b - j, p["fascia_white"], bevel=0.004))

    # Crisp gloss-enamel yellow & red fascia bands with architectural reveal strips
    e = 0.012
    ya, yb = y1 - P.BAND_TOP, y1 - P.YELLOW_BOT
    ra, rb = y1 - P.YELLOW_BOT, y1 - P.RED_BOT
    for tag, (a, b), mat in (("yellow", (ya, yb), p["brand"]), ("red", (ra, rb), p["accent"])):
        out.append(_box(f"band-{tag}-front", x0 - e, a, z0 - e, x1 + e, b, z0 - 0.001, mat, bevel=0.004))
        out.append(_box(f"band-{tag}-back", x0 - e, a, z1 + 0.001, x1 + e, b, z1 + e, mat, bevel=0.004))
        out.append(_box(f"band-{tag}-left", x0 - e, a, z0 - e, x0 - 0.001, b, z1 + e, mat, bevel=0.004))
        out.append(_box(f"band-{tag}-right", x1 + 0.001, a, z0 - e, x1 + e, b, z1 + e, mat, bevel=0.004))

    # Top anodized aluminum coping flashing separated cleanly above y1 (+0.004 m) & bottom drip trim
    out.append(_box("cap-front", x0 - 0.025, y1 + 0.004, z0 - 0.025, x1 + 0.025, y1 + 0.044, z0 + t + 0.025, p["alu"], bevel=0.004))
    out.append(_box("cap-back", x0 - 0.025, y1 + 0.004, z1 - t - 0.025, x1 + 0.025, y1 + 0.044, z1 + 0.025, p["alu"], bevel=0.004))
    out.append(_box("cap-left", x0 - 0.025, y1 + 0.004, z0 + t + 0.030, x0 + t + 0.025, y1 + 0.044, z1 - t - 0.030, p["alu"], bevel=0.004))
    out.append(_box("cap-right", x1 - t - 0.025, y1 + 0.004, z0 + t + 0.030, x1 + 0.025, y1 + 0.044, z1 - t - 0.030, p["alu"], bevel=0.004))
    # Lower perimeter soffit drip trim
    out.append(_box("drip-front", x0 - 0.015, y0 - 0.018, z0 - 0.015, x1 + 0.015, y0 - 0.002, z0 + 0.02, p["alu"]))
    out.append(_box("drip-back", x0 - 0.015, y0 - 0.018, z1 - 0.02, x1 + 0.015, y0 - 0.002, z1 + 0.015, p["alu"]))
    out.append(_box("drip-left", x0 - 0.015, y0 - 0.018, z0 + 0.025, x0 + 0.02, y0 - 0.002, z1 - 0.025, p["alu"]))
    out.append(_box("drip-right", x1 - 0.02, y0 - 0.018, z0 + 0.025, x1 + 0.015, y0 - 0.002, z1 - 0.025, p["alu"]))

    # Canopy roof deck cleanly inset 12 mm from inner parapet walls (zero coplanar seams!)
    deck_top = y0 + P.DECK_T
    out.append(_box("deck", x0 + t + 0.012, y0 + 0.04, z0 + t + 0.012, x1 - t - 0.012, deck_top, z1 - t - 0.012, p["roof"], bevel=0.01))
    for rz_s in range(2, 16, 2):
        zz = z0 + rz_s
        if zz < z1 - 0.6:
            out.append(_box(f"roof-seam-{rz_s}", x0 + t + 0.15, deck_top + 0.002, zz - 0.018, x1 - t - 0.15, deck_top + 0.016, zz + 0.018, p["steel_light"]))
    for i, (dx, dz) in enumerate(((x0 + 1.8, z1 - 1.1), (x1 - 1.8, z1 - 1.1))):
        out.append(_box(f"roof-sump-{i}", dx - 0.24, deck_top + 0.002, dz - 0.24, dx + 0.24, deck_top + 0.024, dz + 0.24, p["steel_mid"], bevel=0.004))
        out.append(_cyl(f"roof-drain-{i}", dx, deck_top + 0.024, dz, 0.12, 0.03, p["brushed_stainless"], segs=20))
        out.append(_cyl(f"roof-drain-dome-{i}", dx, deck_top + 0.054, dz, 0.10, 0.065, p["grate"], segs=20, r_top=0.045))
    out.append(_box("canopy-roof-jbox", (x0 + x1) * 0.5 - 0.28, deck_top + 0.002, z1 - 1.8, (x0 + x1) * 0.5 + 0.28, deck_top + 0.18, z1 - 1.35, p["steel_light"], bevel=0.008))
    out.append(_cyl("canopy-roof-conduit", (x0 + x1) * 0.5, deck_top + 0.05, z0 + 1.4, 0.022, z1 - z0 - 3.0, p["steel_light"], segs=10, axis="Z"))

    # Sleek painted sheet-metal canopy soffit (`soffit_white`, 4K Metal029) with clean 5 mm clearance to backing
    out.append(_box("soffit-reveal-backing", x0 + t + 0.008, y0 + 0.025, z0 + t + 0.008, x1 - t - 0.008, y0 + 0.038, z1 - t - 0.008, p["alu"]))
    sj = 0.006
    for ix, (a, b) in enumerate(run(x0 + t, x1 - t, 1.5)):
        for iz, (c, d) in enumerate(run(z0 + t, z1 - t, 1.5)):
            out.append(_box(f"soffit-{ix}-{iz}", a + sj, y0, c + sj, b - sj, y0 + 0.020, d - sj, p["soffit_white"], bevel=0.003))

    # Detailed recessed LED canopy luminaires: dark anodized outer trim frame, specular angled
    # chrome internal reflector cove, and crisp 5000K prismatic LED diffuser lens!
    hw, hd = P.DOWNLIGHT_W * 0.5, P.DOWNLIGHT_D * 0.5
    for ix, lx in enumerate(P.DOWNLIGHT_XS):
        for iz, lz in enumerate(P.DOWNLIGHT_ZS):
            out.append(_box(f"light-outer-{ix}-{iz}", lx - hw - 0.045, y0 - 0.022, lz - hd - 0.045, lx + hw + 0.045, y0 + 0.002, lz + hd + 0.045, p["alu"], bevel=0.004))
            out.append(_box(f"light-bezel-{ix}-{iz}", lx - hw - 0.022, y0 - 0.028, lz - hd - 0.022, lx + hw + 0.022, y0 - 0.018, lz + hd + 0.022, p["brushed_stainless"], bevel=0.003))
            # Specular reflector lip framing the diffuser
            out.append(_box(f"light-refl-{ix}-{iz}", lx - hw - 0.010, y0 - 0.026, lz - hd - 0.010, lx + hw + 0.010, y0 - 0.022, lz + hd + 0.010, p["chrome"]))
            out.append(
                gc.add_quad(
                    f"light-lens-{ix}-{iz}",
                    [(lx - hw, y0 - 0.029, lz - hd), (lx + hw, y0 - 0.029, lz - hd), (lx + hw, y0 - 0.029, lz + hd), (lx - hw, y0 - 0.029, lz + hd)],
                    mat=p["led_downlight"],
                )
            )
            # Subtle center prismatic mullion bar across the 1.1 m luminaire lens
            out.append(_box(f"light-rib-{ix}-{iz}", lx - hw, y0 - 0.031, lz - 0.008, lx + hw, y0 - 0.027, lz + 0.008, p["brushed_stainless"]))

    # California-required overhead dry-chemical fire-suppression system above both islands:
    # Red schedule-40 supply manifolds along the soffit, galvanized U-hangers, vertical red drop
    # pipes directly above every dispenser, brass hex unions & fusible-link brass diffuser heads!
    pipe_y = y0 - 0.065
    for iz, cz in enumerate(P.ISLAND_ZS):
        out.append(_cyl(f"fire-main-{iz}", P.DISPENSER_XS[0] - 0.45, pipe_y, cz, 0.019, (P.DISPENSER_XS[1] - P.DISPENSER_XS[0]) + 0.90, p["enamel_red"], segs=12, axis="X"))
        for hx in (P.DISPENSER_XS[0], P.COLUMN_XS[0], P.BIN_X, P.COLUMN_XS[1], P.DISPENSER_XS[1]):
            out.append(_box(f"fire-hanger-{iz}-{hx:.2f}", hx - 0.018, pipe_y - 0.015, cz - 0.028, hx + 0.018, y0, cz + 0.028, p["steel_light"]))
        for ix, dx in enumerate(P.DISPENSER_XS):
            # Twin lateral angled fire-suppression drop nozzles straddling each fueling bay
            for side_n, dz_n in (("w", -0.68), ("e", 0.68)):
                nz = cz + dz_n
                out.append(_cyl(f"fire-arm-{iz}-{ix}-{side_n}", dx, pipe_y, min(cz, nz), 0.013, abs(dz_n), p["enamel_red"], segs=10, axis="Z"))
                out.append(_cyl(f"fire-drop-{iz}-{ix}-{side_n}", dx, pipe_y - 0.24, nz, 0.013, 0.24, p["enamel_red"], segs=10))
                out.append(_cyl(f"fire-union-{iz}-{ix}-{side_n}", dx, pipe_y - 0.255, nz, 0.020, 0.026, p["brass"], segs=6, smooth=False))
                out.append(_cyl(f"fire-nozzle-{iz}-{ix}-{side_n}", dx, pipe_y - 0.305, nz, 0.026, 0.052, p["brass"], segs=12, r_top=0.014))
                out.append(_cyl(f"fire-cap-{iz}-{ix}-{side_n}", dx, pipe_y - 0.320, nz, 0.022, 0.016, p["enamel_red"], segs=10))

    # Four canopy-mounted weatherproof security dome cameras near the outer soffit corners
    for ci, (cam_x, cam_z) in enumerate((
        (x0 + 1.35, z0 + 1.45),
        (x1 - 1.35, z0 + 1.45),
        (x0 + 1.35, z1 - 1.45),
        (x1 - 1.35, z1 - 1.45),
    )):
        out.append(_cyl(f"cam-mount-{ci}", cam_x, y0 - 0.045, cam_z, 0.088, 0.045, p["enamel_white"], segs=16))
        out.append(_cyl(f"cam-ring-{ci}", cam_x, y0 - 0.062, cam_z, 0.078, 0.020, p["enamel_charcoal"], segs=16))
        out.append(_cyl(f"cam-dome-{ci}", cam_x, y0 - 0.125, cam_z, 0.042, 0.065, p["glass_dark"], segs=16, r_top=0.072))
        out.append(_cyl(f"cam-led-{ci}", cam_x + 0.055, y0 - 0.066, cam_z, 0.006, 0.005, p["led_green"], segs=8))

    # Square architectural steel columns on the two north-south islands:
    # Weathered baseplate with gusset ribs & 8 anchor bolts, sleek enameled cladding with
    # horizontal reveal seams, capital collar, crisp framed double-sided pump-number plaques,
    # rainwater drainage chases, and UV0 Emergency Fuel Shut-Off station.
    cw = P.COLUMN_W
    col_pairs = (((5, 6), (7, 8)), ((1, 2), (3, 4)))
    for iz, cz in enumerate(P.COLUMN_ZS):
        for ix, cx in enumerate(P.COLUMN_XS):
            tag = f"{iz}-{ix}"
            base_y = P.ISLAND_H
            # Heavy weathered steel baseplate + gusset stiffeners + 8 hex anchor bolts
            out.append(_box(f"col-plate-{tag}", cx - P.COLUMN_BASE * 0.5, base_y, cz - P.COLUMN_BASE * 0.5, cx + P.COLUMN_BASE * 0.5, base_y + P.COLUMN_BASE_T, cz + P.COLUMN_BASE * 0.5, p["column_base_weathered"], bevel=0.004))
            out.append(_box(f"col-scuff-collar-{tag}", cx - cw * 0.5 - 0.008, base_y + P.COLUMN_BASE_T, cz - cw * 0.5 - 0.008, cx + cw * 0.5 + 0.008, base_y + 0.34, cz + cw * 0.5 + 0.008, p["column_base_weathered"], bevel=0.008, segs=2))
            for bx in (-1, 1):
                for bz in (-1, 1):
                    out.append(_cyl(f"col-bolt-{tag}-{bx}-{bz}", cx + bx * P.COLUMN_BASE * 0.40, base_y + P.COLUMN_BASE_T, cz + bz * P.COLUMN_BASE * 0.40, 0.020, 0.028, p["brushed_stainless"], segs=6, smooth=False))
            # Architectural powder-coated steel column shaft with recessed reveal bands
            out.append(_box(f"col-shaft-{tag}", cx - cw * 0.5, base_y + 0.34, cz - cw * 0.5, cx + cw * 0.5, y0 - 0.055, cz + cw * 0.5, p["column_cladding"], bevel=0.012, segs=2))
            for ry_c in (1.55, 3.10):
                out.append(_box(f"col-seam-{tag}-{ry_c:.2f}", cx - cw * 0.5 - 0.003, ry_c, cz - cw * 0.5 - 0.003, cx + cw * 0.5 + 0.003, ry_c + 0.014, cz + cw * 0.5 + 0.003, p["alu"]))
            out.append(_box(f"col-capital-{tag}", cx - P.COLUMN_CAPITAL * 0.5, y0 - 0.055, cz - P.COLUMN_CAPITAL * 0.5, cx + P.COLUMN_CAPITAL * 0.5, y0, cz + P.COLUMN_CAPITAL * 0.5, p["alu"], bevel=0.006))

            # Crisp aluminum-framed double-sided pump-number boxes (`1|2`, `3|4`, `5|6`, `7|8`)
            # Every yellow front face stands cleanly +8 mm proud of its dark frame (ZERO Z-fighting!)
            s = P.PUMP_SIGN
            odd_num, even_num = col_pairs[iz][ix]
            for side_c, sx_c in (("n", 1.0), ("s", -1.0)):
                xa, xb = (cx + cw * 0.5, cx + cw * 0.5 + 0.056) if sx_c > 0 else (cx - cw * 0.5 - 0.056, cx - cw * 0.5)
                out.append(_box(f"pump-frame-{tag}-{side_c}", xa, P.PUMP_SIGN_Y - 0.018, cz - s * 0.68, xb, P.PUMP_SIGN_Y + s + 0.018, cz + s * 0.68, p["alu"], bevel=0.006))
                fxa, fxb = (xb - 0.004, xb + 0.008) if sx_c > 0 else (xa - 0.008, xa + 0.004)
                out.append(_box(f"pump-box-{tag}-{side_c}", fxa, P.PUMP_SIGN_Y, cz - s * 0.62, fxb, P.PUMP_SIGN_Y + s, cz + s * 0.62, p["brand"], bevel=0.003))
                dxa, dxb = (fxb - 0.002, fxb + 0.005) if sx_c > 0 else (fxa - 0.005, fxa + 0.002)
                out.append(_box(f"pump-div-{tag}-{side_c}", dxa, P.PUMP_SIGN_Y + 0.025, cz - 0.014, dxb, P.PUMP_SIGN_Y + s - 0.025, cz + 0.014, p["accent"]))
                tx_num = fxb + 0.006 if sx_c > 0 else fxa - 0.006
                out.append(_text(f"pump-num-e-{tag}-{side_c}", str(odd_num), (tx_num, P.PUMP_SIGN_Y + s * 0.5, cz + s * 0.32), (sx_c, 0.0, 0.0), s * 0.56, p["text_dark"], extrude=0.004))
                out.append(_text(f"pump-num-w-{tag}-{side_c}", str(even_num), (tx_num, P.PUMP_SIGN_Y + s * 0.5, cz - s * 0.32), (sx_c, 0.0, 0.0), s * 0.56, p["text_dark"], extrude=0.004))
            for side_z, sz_c, lnum in (("e", 1.0, odd_num), ("w", -1.0, even_num)):
                za, zb = (cz + cw * 0.5, cz + cw * 0.5 + 0.042) if sz_c > 0 else (cz - cw * 0.5 - 0.042, cz - cw * 0.5)
                out.append(_box(f"pump-side-frame-{tag}-{side_z}", cx - s * 0.48, P.PUMP_SIGN_Y - 0.016, za, cx + s * 0.48, P.PUMP_SIGN_Y + s + 0.016, zb, p["alu"], bevel=0.005))
                fza, fzb = (zb - 0.004, zb + 0.008) if sz_c > 0 else (za - 0.008, za + 0.004)
                out.append(_box(f"pump-side-box-{tag}-{side_z}", cx - s * 0.43, P.PUMP_SIGN_Y, fza, cx + s * 0.43, P.PUMP_SIGN_Y + s, fzb, p["brand"], bevel=0.003))
                tz_num = fzb + 0.006 if sz_c > 0 else fza - 0.006
                out.append(_text(f"pump-side-num-{tag}-{side_z}", str(lnum), (cx, P.PUMP_SIGN_Y + s * 0.5, tz_num), (0.0, 0.0, sz_c), s * 0.60, p["text_dark"], extrude=0.004))

            # Architectural rainwater drainage chase & straps tucked beside east-island columns
            if iz == 1:
                dpz = cz + cw * 0.5 + 0.045
                out.append(_box(f"downpipe-chase-{ix}", cx - 0.042, P.ISLAND_H, dpz - 0.036, cx + 0.042, y0 + 0.02, dpz + 0.036, p["alu"], bevel=0.006))
                for by_s in (0.95, 2.15, 3.65):
                    out.append(_box(f"downpipe-strap-{ix}-{by_s:.2f}", cx - 0.055, by_s, cz + cw * 0.5, cx + 0.055, by_s + 0.04, dpz + 0.046, p["brushed_stainless"]))
                out.append(_box(f"downpipe-boot-{ix}", cx - 0.06, P.ISLAND_H, dpz - 0.05, cx + 0.06, P.ISLAND_H + 0.14, dpz + 0.06, p["cast_iron"], bevel=0.006))

            # Emergency Fuel Shut-Off UV0 plaque + yellow industrial push-button box with protective flip cover
            if iz == 1 and ix == 1:
                ez_f = cz + cw * 0.5
                out.append(_box("estop-backing", cx - 0.195, 1.56, ez_f, cx + 0.195, 1.77, ez_f + 0.014, p["alu"], bevel=0.003))
                out.append(gc.add_uv_panel("estop-uv-sign", (cx, 1.665, ez_f + 0.016), (0.0, 0.0, 1.0), 0.37, 0.185, p["uv_ev_air"], uv_px=(520, 520, 1016, 764)))
                out.append(_box("estop-box", cx - 0.088, 1.24, ez_f, cx + 0.088, 1.48, ez_f + 0.095, p["safety_yellow"], bevel=0.006))
                out.append(_cyl("estop-collar", cx, 1.36, ez_f + 0.095, 0.048, 0.022, p["enamel_charcoal"], segs=16, axis="Z"))
                out.append(_cyl("estop-btn", cx, 1.36, ez_f + 0.115, 0.036, 0.032, p["enamel_red"], segs=16, axis="Z"))
                out.append(_box("estop-hood", cx - 0.096, 1.45, ez_f + 0.01, cx + 0.096, 1.50, ez_f + 0.145, p["glass_acrylic"], bevel=0.004))

    # Neutral Fogline emblem on north, west and south fascias
    cy = (ya + yb) * 0.5
    r = abs(ya - yb) * 0.54
    plate_h = r * 1.18
    mz = z0 + 1.35
    out.append(_box("mark-north-plate", x1 + e, cy - plate_h, mz - plate_h, x1 + e + 0.018, cy + plate_h, mz + plate_h, p["fascia_white"], bevel=0.005))
    out += _emblem("mark-north", (x1 + e + 0.020, cy, mz), (1.0, 0.0, 0.0), r, p)
    out.append(_box("mark-south-plate", x0 - e - 0.018, cy - plate_h, mz - plate_h, x0 - e, cy + plate_h, mz + plate_h, p["fascia_white"], bevel=0.005))
    out += _emblem("mark-south", (x0 - e - 0.020, cy, mz), (-1.0, 0.0, 0.0), r, p)
    mx = (x0 + x1) * 0.5
    out.append(_box("mark-west-plate", mx - plate_h, cy - plate_h, z0 - e - 0.018, mx + plate_h, cy + plate_h, z0 - e, p["fascia_white"], bevel=0.005))
    out += _emblem("mark-west", (mx, cy, z0 - e - 0.020), (0.0, 0.0, -1.0), r, p)

    # Crisp UV0 "CLEARANCE 16' 0"" signs hanging under north & south canopy edges on steel brackets
    sz = P.ISLAND_ZS[0] + 1.40
    for tag, sx_face, nrm in (("north", x1 + 0.02, (1.0, 0.0, 0.0)), ("south", x0 - 0.02, (-1.0, 0.0, 0.0))):
        sgn = nrm[0]
        fa, fb = (sx_face - 0.024, sx_face - 0.002) if sgn > 0 else (sx_face + 0.002, sx_face + 0.024)
        out.append(_box(f"clearance-frame-{tag}", fa, y0 - 0.42, sz - 0.44, fb, y0 - 0.02, sz + 0.44, p["alu"], bevel=0.004))
        for br_z in (sz - 0.30, sz + 0.30):
            out.append(_box(f"clearance-brkt-{tag}-{br_z:.2f}", fa, y0 - 0.03, br_z - 0.016, fb, y0 + 0.02, br_z + 0.016, p["brushed_stainless"]))
        out.append(gc.add_uv_panel(f"clearance-uv-{tag}", (sx_face + sgn * 0.001, y0 - 0.22, sz), nrm, 0.84, 0.40, p["uv_ev_air"], uv_px=(8, 520, 504, 764)))

    return [o for o in out if o is not None]


# ------------------------------------------------------------------------ islands
def _stadium_x(x0: float, x1: float, cz: float, w: float, segs: int = 14) -> list[tuple[float, float]]:
    r = w * 0.5
    pts: list[tuple[float, float]] = []
    for i in range(segs + 1):
        a = -math.pi * 0.5 + math.pi * i / segs
        pts.append((x1 - r + r * math.cos(a), cz + r * math.sin(a)))
    for i in range(segs + 1):
        a = math.pi * 0.5 + math.pi * i / segs
        pts.append((x0 + r + r * math.cos(a), cz + r * math.sin(a)))
    return pts


def build_islands(p: dict[str, Any]) -> list[Any]:
    out: list[Any] = []
    for iz, cz in enumerate(P.ISLAND_ZS):
        # Concrete island kerb with flush steel rub-rail collar & crisp safety-yellow painted nose ends
        out.append(mc.add_extruded_poly(f"island-kerb-{iz}", _stadium_x(P.ISLAND_X[0], P.ISLAND_X[1], cz, P.ISLAND_W), "XZ", 0.0, P.ISLAND_H, mat=p["precast"], bevel=0.012, bevel_segments=2))
        out.append(mc.add_extruded_poly(f"island-top-{iz}", _stadium_x(P.ISLAND_X[0] + P.ISLAND_KERB_T, P.ISLAND_X[1] - P.ISLAND_KERB_T, cz, P.ISLAND_W - 2 * P.ISLAND_KERB_T), "XZ", P.ISLAND_H - 0.02, P.ISLAND_H + 0.004, mat=p["deck"]))
        # Flush steel bullnose bumper bands wrapped cleanly around each semi-circular end (zero overlapping lip!)
        r_isl = P.ISLAND_W * 0.5
        for ei, (ex, a0, a1) in enumerate((
            (P.ISLAND_X[0] + r_isl, 90.0, 270.0),
            (P.ISLAND_X[1] - r_isl, -90.0, 90.0),
        )):
            pts_arc = gc.arc_points(ex, 0.0, cz, r_isl + 0.005, a0, a1, plane="XZ", steps=14)
            # Build clean wrap ribbon from y=0.006 to P.ISLAND_H - 0.018
            bm = bmesh.new()
            for k in range(len(pts_arc) - 1):
                xa, _, za = pts_arc[k]
                xb, _, zb = pts_arc[k + 1]
                v0 = bm.verts.new(mc.g2b(xa, 0.004, za))
                v1 = bm.verts.new(mc.g2b(xb, 0.004, zb))
                v2 = bm.verts.new(mc.g2b(xb, P.ISLAND_H - 0.024, zb))
                v3 = bm.verts.new(mc.g2b(xa, P.ISLAND_H - 0.024, za))
                bm.faces.new((v0, v1, v2, v3))
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            out.append(mc._create_bmesh_object(f"island-nose-paint-{iz}-{ei}", bm, mat=p["safety_yellow"], smooth=True))
            # Brushed stainless top steel rub rail around bullnose
            rail_pts = [(px, P.ISLAND_H - 0.014, pz) for px, _, pz in pts_arc]
            out.append(mc.add_tube_path(f"island-nose-rail-{iz}-{ei}", rail_pts, radius=0.012, segments=8, mat=p["brushed_stainless"]))

        out.append(_cyl(f"island-drain-{iz}", (P.ISLAND_X[0] + P.ISLAND_X[1]) * 0.5, P.ISLAND_H + 0.004, cz, 0.09, 0.006, p["cast_iron"], segs=20))

        # Heavy U-shaped safety-yellow steel crash hoops with bolted base flanges
        for hi, hx in enumerate(P.HOOP_XS):
            hr = P.HOOP_W * 0.5
            pts = (
                [(hx, P.ISLAND_H, cz - hr), (hx, P.ISLAND_H + P.HOOP_H - hr, cz - hr)]
                + gc.arc_points(hx, P.ISLAND_H + P.HOOP_H - hr, cz, hr, 180.0, 0.0, plane="ZY", steps=10)[1:]
                + [(hx, P.ISLAND_H, cz + hr)]
            )
            out.append(mc.add_tube_path(f"island-hoop-{iz}-{hi}", pts, radius=P.HOOP_R, segments=12, mat=p["safety_yellow"]))
            for sz_f in (-hr, hr):
                out.append(_cyl(f"island-hoop-flange-{iz}-{hi}-{sz_f:+.2f}", hx, P.ISLAND_H, cz + sz_f, 0.072, 0.022, p["brushed_stainless"], segs=12))

        # Hero commercial forecourt trash & towel valet cabinets (with genuine recessed open hood
        # disposal openings, brushed stainless rim, side towel dispenser & white paper towel tongue!)
        for ib, bx in enumerate((P.BIN_X - 0.36, P.BIN_X + 0.36)):
            bz = cz + (0.28 if ib == 0 else -0.28)
            by0 = P.ISLAND_H
            # Stainless kick base + ribbed dark charcoal body + stainless top collar
            out.append(_box(f"bin-kick-{iz}-{ib}", bx - 0.25, by0, bz - 0.25, bx + 0.25, by0 + 0.055, bz + 0.25, p["brushed_stainless"], bevel=0.006))
            out.append(_box(f"bin-body-{iz}-{ib}", bx - 0.23, by0 + 0.055, bz - 0.23, bx + 0.23, by0 + 0.72, bz + 0.23, p["enamel_charcoal"], bevel=0.022, segs=2))
            # Subtle brushed stainless accent band & side trim
            out.append(_box(f"bin-band-{iz}-{ib}", bx - 0.236, by0 + 0.64, bz - 0.236, bx + 0.236, by0 + 0.69, bz + 0.236, p["brushed_stainless"], bevel=0.006))
            # Open-sided dome rain hood (4 corner hood pillars + dark interior chute void + arched canopy roof)
            out.append(_box(f"bin-void-{iz}-{ib}", bx - 0.16, by0 + 0.71, bz - 0.16, bx + 0.16, by0 + 0.74, bz + 0.16, p["caulk_dark"]))
            for px_h in (-0.19, 0.19):
                for pz_h in (-0.19, 0.19):
                    out.append(_box(f"bin-post-{iz}-{ib}-{px_h:+.2f}-{pz_h:+.2f}", bx + px_h - 0.025, by0 + 0.71, bz + pz_h - 0.025, bx + px_h + 0.025, by0 + 0.90, bz + pz_h + 0.025, p["enamel_charcoal"], bevel=0.005))
            out.append(_box(f"bin-hood-base-{iz}-{ib}", bx - 0.25, by0 + 0.89, bz - 0.25, bx + 0.25, by0 + 0.96, bz + 0.25, p["enamel_charcoal"], bevel=0.018, segs=2))
            out.append(_box(f"bin-hood-cap-{iz}-{ib}", bx - 0.20, by0 + 0.95, bz - 0.20, bx + 0.20, by0 + 1.01, bz + 0.20, p["brushed_stainless"], bevel=0.016, segs=2))
            # Side-mounted brushed-stainless windshield paper-towel dispenser with angled hood & towel sheet
            tz_t = bz + (0.265 if ib == 0 else -0.265)
            out.append(_box(f"towel-box-{iz}-{ib}", bx - 0.14, by0 + 0.42, tz_t - 0.055, bx + 0.14, by0 + 0.72, tz_t + 0.055, p["brushed_stainless"], bevel=0.010, segs=2))
            out.append(_box(f"towel-slot-{iz}-{ib}", bx - 0.10, by0 + 0.41, tz_t - 0.022, bx + 0.10, by0 + 0.43, tz_t + 0.022, p["enamel_charcoal"]))
            out.append(_box(f"towel-sheet-{iz}-{ib}", bx - 0.075, by0 + 0.34, tz_t - 0.007, bx + 0.075, by0 + 0.42, tz_t + 0.007, p["text_white"]))

        # Hero commercial molded island windshield-service valet (hooded paper-towel dispenser,
        # white folded towel stub, recessed cobalt fluid bucket & rounded mesh-sponge squeegee!)
        for si, (sx, sz) in enumerate(((P.DISPENSER_XS[0] - 1.03, cz + 0.34), (P.DISPENSER_XS[1] + 1.03, cz - 0.34))):
            by0 = P.ISLAND_H
            # Sculpted dark charcoal commercial pedestal + brushed-stainless foot flange
            out.append(_box(f"squeegee-base-{iz}-{si}", sx - 0.16, by0, sz - 0.13, sx + 0.16, by0 + 0.040, sz + 0.13, p["brushed_stainless"], bevel=0.008))
            out.append(_box(f"squeegee-ped-{iz}-{si}", sx - 0.145, by0 + 0.040, sz - 0.115, sx + 0.145, by0 + 0.52, sz + 0.115, p["enamel_charcoal"], bevel=0.022, segs=2))
            # Integrated hooded brushed-stainless paper-towel cabinet atop the rear half + white towel stub
            out.append(_box(f"squeegee-towel-cab-{iz}-{si}", sx - 0.135, by0 + 0.52, sz - 0.095, sx + 0.03, by0 + 0.80, sz + 0.095, p["brushed_stainless"], bevel=0.014, segs=2))
            out.append(_box(f"squeegee-towel-hood-{iz}-{si}", sx - 0.145, by0 + 0.77, sz - 0.105, sx + 0.055, by0 + 0.835, sz + 0.105, p["enamel_charcoal"], bevel=0.012, segs=2))
            out.append(_box(f"squeegee-towel-mouth-{iz}-{si}", sx + 0.024, by0 + 0.56, sz - 0.072, sx + 0.036, by0 + 0.62, sz + 0.072, p["caulk_dark"]))
            out.append(_box(f"squeegee-towel-stub-{iz}-{si}", sx + 0.032, by0 + 0.51, sz - 0.056, sx + 0.052, by0 + 0.59, sz + 0.056, p["text_white"], bevel=0.003))
            # Integrated molded cobalt-blue washer-fluid bucket cradle on the front half
            wx_b = sx + 0.085
            out.append(_box(f"squeegee-bucket-{iz}-{si}", wx_b - 0.070, by0 + 0.16, sz - 0.105, wx_b + 0.070, by0 + 0.48, sz + 0.105, p["wash_blue"], bevel=0.018, segs=2))
            out.append(_box(f"squeegee-rim-{iz}-{si}", wx_b - 0.078, by0 + 0.48, sz - 0.114, wx_b + 0.078, by0 + 0.515, sz + 0.114, p["enamel_charcoal"], bevel=0.010, segs=2))
            out.append(_cyl(f"squeegee-well-{iz}-{si}", wx_b, by0 + 0.505, sz, 0.056, 0.014, p["caulk_dark"], segs=16))
            # Ergonomic slightly angled stainless squeegee wand + ribbed black rubber grip + rounded sponge head
            wand_pts = [(wx_b, by0 + 0.42, sz), (wx_b + 0.025, by0 + 0.66, sz + 0.015), (wx_b + 0.050, by0 + 0.88, sz + 0.028)]
            out.append(mc.add_tube_path(f"squeegee-handle-{iz}-{si}", wand_pts, radius=0.009, segments=10, mat=p["brushed_stainless"]))
            out.append(_cyl(f"squeegee-grip-{iz}-{si}", wx_b + 0.020, by0 + 0.55, sz + 0.012, 0.014, 0.14, p["molded_rubber"], segs=10))
            hx_s, hy_s, hz_s = wx_b + 0.050, by0 + 0.885, sz + 0.028
            out.append(_box(f"squeegee-channel-{iz}-{si}", hx_s - 0.016, hy_s - 0.014, hz_s - 0.105, hx_s + 0.016, hy_s + 0.014, hz_s + 0.105, p["brushed_stainless"], bevel=0.005))
            out.append(_cyl(f"squeegee-sponge-{iz}-{si}", hx_s + 0.020, hy_s, hz_s - 0.102, 0.022, 0.204, p["molded_rubber"], segs=14, axis="Z"))
            out.append(_box(f"squeegee-blade-{iz}-{si}", hx_s - 0.040, hy_s - 0.004, hz_s - 0.105, hx_s - 0.012, hy_s + 0.004, hz_s + 0.105, p["enamel_charcoal"], bevel=0.002))

        # Detailed fire extinguisher cabinet on north column (red door, clear glass window, ABC cylinder + horn)
        cx = P.COLUMN_XS[1]
        cz_f = cz - P.COLUMN_W * 0.5
        out.append(_box(f"ext-cabinet-{iz}", cx - 0.14, 0.94, cz_f - 0.16, cx + 0.14, 1.54, cz_f - 0.01, p["enamel_red"], bevel=0.010, segs=2))
        out.append(_box(f"ext-door-trim-{iz}", cx - 0.11, 0.99, cz_f - 0.166, cx + 0.11, 1.49, cz_f - 0.156, p["alu"], bevel=0.004))
        out.append(_box(f"ext-window-{iz}", cx - 0.085, 1.04, cz_f - 0.168, cx + 0.085, 1.44, cz_f - 0.162, p["glass"]))
        out.append(_box(f"ext-handle-{iz}", cx + 0.105, 1.20, cz_f - 0.184, cx + 0.125, 1.32, cz_f - 0.162, p["chrome"], bevel=0.003))
        out.append(_cyl(f"ext-bottle-{iz}", cx, 1.00, cz_f - 0.085, 0.058, 0.36, p["enamel_red"], segs=14))
        out.append(_cyl(f"ext-valve-{iz}", cx, 1.36, cz_f - 0.085, 0.020, 0.06, p["brass"], segs=10))
        out.append(_cyl(f"ext-horn-{iz}", cx - 0.045, 1.24, cz_f - 0.11, 0.014, 0.14, p["molded_rubber"], segs=8, r_top=0.008))

    return [o for o in out if o is not None]


# --------------------------------------------------------------------- dispensers
def build_dispensers(p: dict[str, Any]) -> list[Any]:
    import asset_fuel_dispenser
    from asset_fuel_dispenser import PumpSideState

    out: list[Any] = []
    configs: dict[tuple[int, int], tuple[tuple[PumpSideState, PumpSideState], str | None]] = {
        (1, 0): (
            (
                PumpSideState(number=2, sale="27.68", gallons="05.708", status="FUELING", active_grade="91"),
                PumpSideState(number=1, sale="44.50", gallons="10.000", status="DONE", active_grade="87", receipt_out=True),
            ),
            None,
        ),
        (1, 1): (
            (
                PumpSideState(number=4, sale="37.20", gallons="08.000", status="DONE", active_grade="89"),
                PumpSideState(number=3, sale="00.00", gallons="00.000", status="READY"),
            ),
            None,
        ),
        (0, 0): (
            (
                PumpSideState(number=6, sale="63.05", gallons="13.000", status="DONE", active_grade="91", receipt_out=True),
                PumpSideState(number=5, sale="18.92", gallons="04.252", status="FUELING", active_grade="87"),
            ),
            None,
        ),
        (0, 1): (
            (
                PumpSideState(number=8, sale="00.00", gallons="00.000", status="READY"),
                PumpSideState(number=7, sale="51.90", gallons="10.000", status="DONE", active_grade="DSL"),
            ),
            "5.19",
        ),
    }
    for iz, cz in enumerate(P.ISLAND_ZS):
        for ix, dx in enumerate(P.DISPENSER_XS):
            sides, dsl = configs[(iz, ix)]
            parts = asset_fuel_dispenser.build_fuel_dispenser(f"disp-{iz}-{ix}", p, sides=sides, diesel_price=dsl)
            for o in parts:
                gc.place(o, (dx, P.ISLAND_H + 0.004, cz), yaw_deg=90.0)
            out += parts
    return [o for o in out if o is not None]
