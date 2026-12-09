"""Geometry, material and export helpers for the Fogline fuel station build.

The primitives, the text builder and the glTF exporter come from the Bay Market
toolkit (`scripts/blender-buildings/supermarket/market_common.py`), so the
station is built exactly the way the other hand-built buildings are. This module
adds what a station needs on top: world-scale box UVs, arbitrary quads and
sloped slabs, placement by yaw/pitch, sharp-angle shading, and a provenance
writer that names the station's own files instead of the supermarket's.

Coordinates are the game's: +X along the frontage, +Y up, +Z into the lot.
"""

from __future__ import annotations

import hashlib
import json
import math
import struct
import sys
from pathlib import Path
from typing import Any, Iterable, Sequence

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[2]
SUPERMARKET_DIR = REPO_ROOT / "scripts" / "blender-buildings" / "supermarket"
if str(SUPERMARKET_DIR) not in sys.path:
    sys.path.insert(0, str(SUPERMARKET_DIR))

import market_common as mc  # noqa: E402
import market_fonts as mf  # noqa: E402

try:  # inside Blender
    import bpy  # noqa: F401
    import bmesh  # noqa: F401
    from mathutils import Matrix, Vector  # noqa: F401

    HAS_BPY = True
except ImportError:  # plain Python (orchestration, provenance, checks)
    HAS_BPY = False

STATION_DIR = REPO_ROOT / "public" / "assets" / "buildings" / "gas-station"
STATION_URL_PREFIX = "/assets/buildings/gas-station"

ASSET_LICENSE = "MIT"
ASSET_ATTRIBUTION = "Earth Online contributors. Built by scripts/blender-buildings/gas-station."


def require_bpy() -> None:
    if not HAS_BPY:
        raise RuntimeError("this helper needs headless Blender")


# --------------------------------------------------------------------------- uv
def uv_box(obj, metres_per_tile: float = 1.0) -> None:
    """Box-project UVs in metres: one UV unit is `metres_per_tile` metres.

    The renderer's CC0 path projects its 4K scans in world space, so these UVs do
    not drive the scan tiling; they are here so every primitive carries a sane
    TEXCOORD_0 for anything that does read it. Polygons carrying a `gas-uv-*`
    material keep their authored UV0 coordinates intact.
    """
    require_bpy()
    mesh = obj.data
    if mesh is None or not hasattr(mesh, "polygons"):
        return
    uv = mesh.uv_layers.active or mesh.uv_layers.new(name="UVMap")
    k = 1.0 / max(1e-6, float(metres_per_tile))
    verts = mesh.vertices
    mats = mesh.materials
    for poly in mesh.polygons:
        mi = poly.material_index
        mat = mats[mi] if 0 <= mi < len(mats) else None
        if mat is not None and mat.name.startswith("gas-uv-"):
            continue
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            co = verts[mesh.loops[li].vertex_index].co
            if az >= ax and az >= ay:
                u, v = co.x, co.y
            elif ax >= ay:
                u, v = co.y, co.z
            else:
                u, v = co.x, co.z
            uv.data[li].uv = (u * k, v * k)


def set_uv_rect(
    obj,
    uv_rect: tuple[float, float, float, float] = (0.0, 0.0, 1.0, 1.0),
    uv_px: tuple[float, float, float, float] | None = None,
    tex_size: float = 1024.0,
) -> Any:
    """Assign explicit Blender UV0 coordinates onto a 4-corner quad mesh.

    `uv_px=(x0, y0, x1, y1)` uses Pillow top-down pixel coordinates on a
    `tex_size x tex_size` canvas (`y=0` is top -> Blender `v=1.0`).
    Vertex/loop order on the quad is `[bottom-left, bottom-right, top-right, top-left]`.
    """
    require_bpy()
    if obj is None or obj.type != "MESH":
        return obj
    if uv_px is not None:
        s = float(tex_size)
        u0, u1 = uv_px[0] / s, uv_px[2] / s
        v_top, v_bot = 1.0 - uv_px[1] / s, 1.0 - uv_px[3] / s
    else:
        u0, v_bot, u1, v_top = uv_rect
    mesh = obj.data
    uv = mesh.uv_layers.get("UVMap") or mesh.uv_layers.new(name="UVMap")
    mesh.uv_layers.active = uv
    corners = ((u0, v_bot), (u1, v_bot), (u1, v_top), (u0, v_top))
    for poly in mesh.polygons:
        if len(poly.loop_indices) == 4:
            for k, li in enumerate(poly.loop_indices):
                uv.data[li].uv = corners[k]
    mesh.update()
    return obj


def add_uv_quad(
    name: str,
    pts: Sequence[Sequence[float]],
    mat=None,
    uv_rect: tuple[float, float, float, float] = (0.0, 0.0, 1.0, 1.0),
    uv_px: tuple[float, float, float, float] | None = None,
    tex_size: float = 1024.0,
    collection=None,
    smooth: bool = False,
):
    """One UV0-mapped quad in game space ordered `[BL, BR, TR, TL]` (CCW seen from outside)."""
    obj = add_quad(name, pts, mat=mat, collection=collection, smooth=smooth)
    return set_uv_rect(obj, uv_rect=uv_rect, uv_px=uv_px, tex_size=tex_size)


def add_uv_panel(
    name: str,
    center: Sequence[float],
    normal: Sequence[float],
    width: float,
    height: float,
    mat=None,
    uv_rect: tuple[float, float, float, float] = (0.0, 0.0, 1.0, 1.0),
    uv_px: tuple[float, float, float, float] | None = None,
    tex_size: float = 1024.0,
    right: Sequence[float] | None = None,
    up: Sequence[float] | None = None,
    offset: float = 0.0,
    collection=None,
):
    """A UV0-mapped rectangular panel centred at `center`, facing `normal`, size `width x height`."""
    r0, u0 = face_basis(normal)
    r = tuple(float(c) for c in (right if right is not None else r0))
    u = tuple(float(c) for c in (up if up is not None else u0))
    n = tuple(float(c) for c in normal)
    hw, hh = width * 0.5, height * 0.5

    def pt(du: float, dv: float) -> tuple[float, float, float]:
        return (
            center[0] + r[0] * du + u[0] * dv + n[0] * offset,
            center[1] + r[1] * du + u[1] * dv + n[1] * offset,
            center[2] + r[2] * du + u[2] * dv + n[2] * offset,
        )

    pts = [pt(-hw, -hh), pt(hw, -hh), pt(hw, hh), pt(-hw, hh)]
    return add_uv_quad(
        name,
        pts,
        mat=mat,
        uv_rect=uv_rect,
        uv_px=uv_px,
        tex_size=tex_size,
        collection=collection,
    )


# ------------------------------------------------------------------- placement
def place(obj, origin=(0.0, 0.0, 0.0), yaw_deg: float = 0.0, pitch_deg: float = 0.0, roll_deg: float = 0.0):
    """Move an object built about the origin to `origin` (game coords), rotated.

    `yaw` turns about the game's +Y (Blender +Z), `pitch` about the game's +X
    (Blender +X) and `roll` about the game's +Z (Blender -Y).
    """
    require_bpy()
    if obj is None:
        return None
    gx, gy, gz = origin
    t = Matrix.Translation((gx, -gz, gy))
    r = (
        Matrix.Rotation(math.radians(yaw_deg), 4, "Z")
        @ Matrix.Rotation(math.radians(pitch_deg), 4, "X")
        @ Matrix.Rotation(math.radians(-roll_deg), 4, "Y")
    )
    obj.data.transform(t @ r)
    obj.data.update()
    return obj


def rotated_copy(obj, name: str, origin, yaw_deg: float = 0.0, pitch_deg: float = 0.0, roll_deg: float = 0.0):
    """Duplicate `obj` (built about the origin) and place the copy."""
    require_bpy()
    if obj is None:
        return None
    dup = obj.copy()
    dup.data = obj.data.copy()
    dup.name = name
    dup.data.name = name
    for col in obj.users_collection:
        col.objects.link(dup)
    return place(dup, origin, yaw_deg, pitch_deg, roll_deg)


# -------------------------------------------------------------------- primitives
def add_quad(name: str, pts: Sequence[Sequence[float]], mat=None, collection=None, smooth: bool = False):
    """One flat polygon from game-space corners, counter-clockwise seen from outside.

    Named for its common case (a quad); any convex polygon works, which the
    brand mark's half-discs use.
    """
    require_bpy()
    bm = bmesh.new()
    vs = [bm.verts.new(mc.g2b(p[0], p[1], p[2])) for p in pts]
    bm.faces.new(vs)
    return mc._create_bmesh_object(name, bm, mat=mat, smooth=smooth, collection=collection, recalc_normals=False)


def face_basis(normal) -> tuple[tuple[float, float, float], tuple[float, float, float]]:
    """`right` and `up` (game space) for a vertical face with outward `normal`.

    A viewer facing the surface looks along `-normal`; their right is
    `(-normal) x up`. Matches the verified cases in `market_common.add_3d_text`.
    """
    n = tuple(float(c) for c in normal)
    return (n[2], 0.0, -n[0]), (0.0, 1.0, 0.0)


def add_slab(
    name: str,
    corners: Sequence[Sequence[float]],
    thickness: float,
    mat=None,
    mat_side=None,
    collection=None,
    bevel: float = 0.0,
):
    """A slab whose top is the quad `corners` (game space, CCW from above), extruded down.

    Used for tilted solar panels, plinths and ramps. `mat_side` lets the edge
    faces take a different material (a panel's frame, a kerb's painted face).
    """
    require_bpy()
    bm = bmesh.new()
    top = [bm.verts.new(mc.g2b(p[0], p[1], p[2])) for p in corners]
    bot = [bm.verts.new(mc.g2b(p[0], p[1] - thickness, p[2])) for p in corners]
    f_top = bm.faces.new(top)
    f_bot = bm.faces.new(list(reversed(bot)))
    sides = []
    n = len(corners)
    for i in range(n):
        j = (i + 1) % n
        sides.append(bm.faces.new((top[j], top[i], bot[i], bot[j])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel > 0.0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, offset_type="OFFSET", segments=1, profile=0.5, affect="EDGES", clamp_overlap=True)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = mc._create_bmesh_object(name, bm, mat=mat, smooth=False, collection=collection)
    if mat_side is not None:
        obj.data.materials.append(mat_side)
        for poly in obj.data.polygons:
            if abs(poly.normal.z) < 0.7:  # Blender Z is game Y
                poly.material_index = 1
    return obj


def add_annulus(name: str, cx: float, cy: float, cz: float, r_in: float, r_out: float, normal=(0.0, 0.0, -1.0), segments: int = 48, mat=None, collection=None):
    """A flat ring in the plane perpendicular to `normal` (game space), centred at (cx, cy, cz)."""
    require_bpy()
    bm = bmesh.new()
    n = Vector(mc.g2b(*normal)).normalized()
    ref = Vector((0.0, 0.0, 1.0)) if abs(n.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    u = (ref - n * ref.dot(n)).normalized()
    v = n.cross(u)
    c = Vector(mc.g2b(cx, cy, cz))
    inner, outer = [], []
    for s in range(segments):
        a = 2.0 * math.pi * s / segments
        d = u * math.cos(a) + v * math.sin(a)
        inner.append(bm.verts.new(c + d * r_in))
        outer.append(bm.verts.new(c + d * r_out))
    for s in range(segments):
        t = (s + 1) % segments
        bm.faces.new((inner[s], outer[s], outer[t], inner[t]))
    return mc._create_bmesh_object(name, bm, mat=mat, smooth=False, collection=collection, recalc_normals=False)


def add_disc(name: str, cx: float, cy: float, cz: float, r: float, normal=(0.0, 0.0, -1.0), segments: int = 48, mat=None, collection=None):
    """A flat disc facing `normal` (game space)."""
    require_bpy()
    bm = bmesh.new()
    n = Vector(mc.g2b(*normal)).normalized()
    ref = Vector((0.0, 0.0, 1.0)) if abs(n.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    u = (ref - n * ref.dot(n)).normalized()
    v = n.cross(u)
    c = Vector(mc.g2b(cx, cy, cz))
    ring = [bm.verts.new(c + (u * math.cos(2.0 * math.pi * s / segments) + v * math.sin(2.0 * math.pi * s / segments)) * r) for s in range(segments)]
    bm.faces.new(ring)
    return mc._create_bmesh_object(name, bm, mat=mat, smooth=False, collection=collection, recalc_normals=False)


def arc_points(cx: float, cy: float, cz: float, radius: float, a0_deg: float, a1_deg: float, plane: str = "XY", steps: int = 12) -> list[tuple[float, float, float]]:
    """Points on an arc, for tube paths (hoop guards, hose bends)."""
    out = []
    for i in range(steps + 1):
        a = math.radians(a0_deg + (a1_deg - a0_deg) * i / steps)
        c, s = math.cos(a) * radius, math.sin(a) * radius
        if plane == "XY":
            out.append((cx + c, cy + s, cz))
        elif plane == "XZ":
            out.append((cx + c, cy, cz + s))
        else:  # ZY
            out.append((cx, cy + s, cz + c))
    return out


def spline_points(ctrl: Sequence[Sequence[float]], steps: int = 8) -> list[tuple[float, float, float]]:
    """A Catmull-Rom curve through `ctrl`, sampled `steps` points per span.

    Hoses and cables hang in curves; a tube swept along a handful of straight
    segments reads as a bent pipe instead.
    """
    pts = [tuple(float(c) for c in p) for p in ctrl]
    if len(pts) < 3:
        return list(pts)
    out: list[tuple[float, float, float]] = []
    for i in range(len(pts) - 1):
        p0 = pts[max(i - 1, 0)]
        p1 = pts[i]
        p2 = pts[i + 1]
        p3 = pts[min(i + 2, len(pts) - 1)]
        for s in range(steps):
            t = s / steps
            t2, t3 = t * t, t * t * t
            out.append(
                tuple(
                    0.5 * ((2.0 * p1[k]) + (-p0[k] + p2[k]) * t + (2.0 * p0[k] - 5.0 * p1[k] + 4.0 * p2[k] - p3[k]) * t2 + (-p0[k] + 3.0 * p1[k] - 3.0 * p2[k] + p3[k]) * t3)
                    for k in range(3)
                )
            )
    out.append(pts[-1])
    return out


def add_hose(name: str, ctrl: Sequence[Sequence[float]], radius: float, mat=None, segments: int = 10, steps: int = 8, collection=None):
    """A tube swept along a smooth curve through the control points."""
    require_bpy()
    return mc.add_tube_path(name, spline_points(ctrl, steps), radius=radius, segments=segments, mat=mat, collection=collection)


def add_text(
    name: str,
    text: str,
    center,
    right=(-1.0, 0.0, 0.0),
    up=(0.0, 1.0, 0.0),
    normal=(0.0, 0.0, -1.0),
    size: float = 0.3,
    extrude: float = 0.02,
    bevel_depth: float = 0.004,
    mat=None,
    collection=None,
    resolution_u: int = 2,
):
    """Overpass Bold lettering as real geometry (channel letters, labels, price legends)."""
    require_bpy()
    return mc.add_3d_text(
        name,
        text,
        center,
        right,
        up,
        normal,
        size=size,
        extrude=extrude,
        bevel_depth=bevel_depth,
        bevel_resolution=1,
        resolution_u=resolution_u,
        mat=mat,
        collection=collection,
    )


# ------------------------------------------------------------------- finishing
def finalize(obj, sharp_angle_deg: float = 25.0, uv_metres: float = 1.0):
    """Smooth-shade with sharp edges above `sharp_angle_deg`, and box-project UVs.

    25 degrees keeps a chamfer's 45-degree faces hard against the flat they
    bevel, so a thin panel's big face keeps its own normal (smoothing across the
    chamfer tilts the face's corners and the triangulation shows as a diagonal
    crease), while a cylinder's 24 sides stay smooth.
    """
    require_bpy()
    if obj is None or obj.type != "MESH":
        return obj
    mesh = obj.data
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    if hasattr(mesh, "set_sharp_from_angle"):
        mesh.set_sharp_from_angle(angle=math.radians(sharp_angle_deg))
    mesh.update()
    uv_box(obj, uv_metres)
    return obj


def join(objs: Iterable[Any], name: str, collection=None):
    """Join mesh objects into one, then finalize shading and UVs.

    Normalizes every mesh's active UV layer name to `"UVMap"` before joining so
    authored UV0 coordinates on `gas-uv-*` polygons survive `bpy.ops.object.join()`.
    """
    require_bpy()
    meshes = [o for o in objs if o is not None and o.type == "MESH" and len(o.data.polygons) > 0]
    if not meshes:
        return None
    for o in meshes:
        uvs = o.data.uv_layers
        if not uvs:
            uvs.new(name="UVMap")
        else:
            uv = uvs.active or uvs[0]
            uv.name = "UVMap"
            uvs.active = uv
    obj = mc.join_objects(meshes, name, collection=collection)
    return finalize(obj)


def triangle_count(objs: Iterable[Any]) -> int:
    require_bpy()
    total = 0
    for o in objs:
        if o is None or o.type != "MESH":
            continue
        o.data.calc_loop_triangles()
        total += len(o.data.loop_triangles)
    return total


# --------------------------------------------------------------------- export
def url_for(path: Path | str) -> str:
    p = Path(path).resolve()
    return f"{STATION_URL_PREFIX}/{p.name}"


def asset_ref(path: Path | str) -> dict[str, Any]:
    p = Path(path).resolve()
    data = p.read_bytes()
    return {"url": url_for(p), "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)}


def export_glb(path: Path | str, objects: Sequence[Any], node_name: str | None = None) -> dict[str, Any]:
    """Export with the Bay Market exporter (Y-up, TEXCOORD_0 everywhere, no embedded images)."""
    require_bpy()
    info = mc.export_glb(path, objects=list(objects), node_name=node_name)
    info["url"] = url_for(path)
    return info


def inspect_glb(path: Path | str) -> dict[str, Any]:
    return mc.inspect_glb(path)


def write_provenance(path: Path | str, glb: dict[str, Any], extra: dict[str, Any]) -> dict[str, Any]:
    """Write `gas-station.provenance.json` beside the GLB and return it."""
    p = Path(path).resolve()
    out = p.with_suffix(".provenance.json")
    doc: dict[str, Any] = {
        "schema": "eo-gas-station-provenance-v1",
        "asset": p.name,
        "generatedBy": "scripts/blender-buildings/gas-station/build_gas_station.py",
        "licence": ASSET_LICENSE,
        "attribution": ASSET_ATTRIBUTION,
        "source": "Original procedural Blender model of a corner fuel station, built for Earth Online. "
                  "Not a scan, not a reproduction of any real site, and it carries no third-party marks.",
        "glb": {
            "url": glb["url"],
            "sha256": glb["sha256"],
            "bytes": glb["bytes"],
            "triangles": glb["triangles"],
            "vertices": glb["vertices"],
            "primitives": glb["primitives"],
            "materials": glb["materials"],
            "images": glb["images"],
            "allPrimitivesHaveUv0": glb["all_primitives_have_uv0"],
            "bounds": glb["bounds"],
        },
        "components": [
            {
                "id": "overpass-font",
                "name": "Overpass 3.0.5 (Red Hat, Inc.)",
                "licence": "OFL-1.1",
                "use": "lettering geometry only; the font file is never copied into the repository",
                "files": [{"path": str(mf.font_path(w).relative_to(REPO_ROOT)) if str(mf.font_path(w)).startswith(str(REPO_ROOT)) else str(mf.font_path(w)), "sha256": hashlib.sha256(Path(mf.font_path(w)).read_bytes()).hexdigest()} for w in ("regular", "semibold", "bold") if Path(mf.font_path(w)).is_file()],
            }
        ],
    }
    doc.update(extra)
    out.write_text(json.dumps(doc, indent=1) + "\n", encoding="utf-8")
    return doc
