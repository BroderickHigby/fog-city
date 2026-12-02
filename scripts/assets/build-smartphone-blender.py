#!/usr/bin/env python3
"""
Headless Blender generator for the unbranded modern smartphone handheld prop.

Builds `public/assets/props/handheld/smartphone.glb` and updates its companion
provenance manifests (`smartphone.provenance.json` and the `smartphone` entry in
`handheld-props-v1.provenance.json`).

Coordinate frame (glTF Y-up, matching `eo_agents::rig::PHONE_M` and `props.rs`):
  - Origin (0, 0, 0) at chassis center (palm grip)
  - Width  X: 71.5 mm  ([-0.03575, +0.03575])
  - Height Y: 146.7 mm ([-0.07335, +0.07335], top = +Y)
  - Depth  Z: 7.8 mm   ([-0.0039, +0.0039], screen = +Z, rear glass & cameras = -Z)

Usage:
  blender -b --python scripts/assets/build-smartphone-blender.py -- [--out DIR] [--preview PNG]
"""

import argparse
import hashlib
import json
import math
import os
import struct
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEFAULT_OUT = os.path.join(REPO_ROOT, "public", "assets", "props", "handheld")

# Physical dimensions in metres (6.1-inch modern slab handset, completely unbranded)
WIDTH = 0.0715
HEIGHT = 0.1467
DEPTH = 0.0078
CORNER_R = 0.0102
FRAME_BEVEL = 0.00105

HW = WIDTH * 0.5
HH = HEIGHT * 0.5
HD = DEPTH * 0.5


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--preview", default=None, help="Optional studio preview render PNG path")
    return ap.parse_args(argv)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb_to_linear(hex_str):
    h = hex_str.lstrip("#")
    vals = [int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]
    out = []
    for c in vals:
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (out[0], out[1], out[2], 1.0)


def make_material(name, base_rgba, roughness=0.4, metallic=0.0, emissive_rgb=None, emissive_strength=0.0, alpha=1.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    bsdf.inputs["Base Color"].default_value = (base_rgba[0], base_rgba[1], base_rgba[2], alpha)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = alpha
    if alpha < 0.999 and hasattr(mat, "blend_method"):
        mat.blend_method = "BLEND"

    if emissive_rgb is not None and emissive_strength > 0.0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (
                emissive_rgb[0],
                emissive_rgb[1],
                emissive_rgb[2],
                1.0,
            )
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emissive_strength
    return mat


def rounded_rect_2d(hw, hh, r, segs_per_corner=8):
    """Return CCW 2D points (x, z) for a rounded rectangle centered at origin."""
    r = min(r, hw * 0.98, hh * 0.98)
    corners = [
        (hw - r, hh - r, 0.0, math.pi * 0.5),
        (-hw + r, hh - r, math.pi * 0.5, math.pi),
        (-hw + r, -hh + r, math.pi, math.pi * 1.5),
        (hw - r, -hh + r, math.pi * 1.5, math.pi * 2.0),
    ]
    pts = []
    for cx, cz, a0, a1 in corners:
        for i in range(segs_per_corner + 1):
            a = a0 + (a1 - a0) * (i / segs_per_corner)
            pts.append((cx + r * math.cos(a), cz + r * math.sin(a)))
    # Remove duplicate adjacent vertices at corner tangents
    clean = []
    for p in pts:
        if not clean or (p[0] - clean[-1][0]) ** 2 + (p[1] - clean[-1][1]) ** 2 > 1e-12:
            clean.append(p)
    if len(clean) > 1 and (clean[0][0] - clean[-1][0]) ** 2 + (clean[0][1] - clean[-1][1]) ** 2 < 1e-12:
        clean.pop()
    return clean


def add_rounded_slab(bm, mat_idx, cx, cz, hw, hh, r, y0, y1, bevel=0.0, bevel_segs=2, corner_segs=8):
    """
    Build a rounded-rectangle prism spanning Blender Y in [y0, y1] (y0 < y1),
    centered at (cx, cz) in Blender X/Z, with optional smooth chamfer on front/back edges.
    """
    # Build stacked profiles along Y for smooth, clean, deterministic chamfers (no bmesh bevel artifacts).
    if bevel > 0.0 and (y1 - y0) > bevel * 2.1:
        profiles = []
        # Front chamfer (near y0)
        for i in range(bevel_segs + 1):
            t = i / bevel_segs
            ang = t * (math.pi * 0.5)
            dy = bevel * (1.0 - math.cos(ang))
            inset = bevel * (1.0 - math.sin(ang))
            profiles.append((y0 + dy, inset))
        # Rear chamfer (near y1)
        for i in range(bevel_segs + 1):
            t = i / bevel_segs
            ang = t * (math.pi * 0.5)
            dy = bevel * math.sin(ang)
            inset = bevel * (1.0 - math.cos(ang))
            profiles.append((y1 - bevel + dy, inset))
    else:
        profiles = [(y0, 0.0), (y1, 0.0)]

    rings = []
    for y_val, inset in profiles:
        pts2d = rounded_rect_2d(max(hw - inset, 1e-5), max(hh - inset, 1e-5), max(r - inset, 1e-5), corner_segs)
        ring = [bm.verts.new((cx + px, y_val, cz + pz)) for (px, pz) in pts2d]
        rings.append(ring)

    n = len(rings[0])
    # Side quads connecting consecutive profiles
    for ri in range(len(rings) - 1):
        r0 = rings[ri]
        r1 = rings[ri + 1]
        for i in range(n):
            j = (i + 1) % n
            f = bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
            f.material_index = mat_idx
            f.smooth = True

    # Front cap at y0 (normal -Y in Blender -> +Z in glTF)
    front_ring = rings[0]
    vc_front = bm.verts.new((cx, y0, cz))
    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new((vc_front, front_ring[j], front_ring[i]))
        f.material_index = mat_idx
        f.smooth = False

    # Rear cap at y1 (normal +Y in Blender -> -Z in glTF)
    rear_ring = rings[-1]
    vc_rear = bm.verts.new((cx, y1, cz))
    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new((vc_rear, rear_ring[i], rear_ring[j]))
        f.material_index = mat_idx
        f.smooth = False


def add_cylinder_y(bm, mat_idx, cx, cz, r0, r1, y0, y1, segs=20, cap_y0=True, cap_y1=True, smooth_sides=True):
    """Add a cylinder oriented along Blender Y (from y0 to y1, y0 < y1)."""
    ring0 = []
    ring1 = []
    for i in range(segs):
        a = 2.0 * math.pi * i / segs
        ca, sa = math.cos(a), math.sin(a)
        ring0.append(bm.verts.new((cx + r0 * ca, y0, cz + r0 * sa)))
        ring1.append(bm.verts.new((cx + r1 * ca, y1, cz + r1 * sa)))
    for i in range(segs):
        j = (i + 1) % segs
        f = bm.faces.new((ring0[i], ring0[j], ring1[j], ring1[i]))
        f.material_index = mat_idx
        f.smooth = smooth_sides
    if cap_y0:
        vc = bm.verts.new((cx, y0, cz))
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new((vc, ring0[j], ring0[i]))
            f.material_index = mat_idx
            f.smooth = False
    if cap_y1:
        vc = bm.verts.new((cx, y1, cz))
        for i in range(segs):
            j = (i + 1) % segs
            f = bm.faces.new((vc, ring1[i], ring1[j]))
            f.material_index = mat_idx
            f.smooth = False


def add_annulus_ring_y(bm, mat_idx, cx, cz, r_in, r_out, y0, y1, segs=22):
    """Add a machined metallic camera lens bezel ring along Blender Y."""
    # 4 rings: outer y0, outer y1, inner y1, inner y0
    o0, o1, i1, i0 = [], [], [], []
    # Subtle chamfer on the outer rear lip (y1)
    cham = min((r_out - r_in) * 0.28, (y1 - y0) * 0.25)
    o1_c = []
    for k in range(segs):
        a = 2.0 * math.pi * k / segs
        ca, sa = math.cos(a), math.sin(a)
        o0.append(bm.verts.new((cx + r_out * ca, y0, cz + r_out * sa)))
        o1_c.append(bm.verts.new((cx + r_out * ca, y1 - cham, cz + r_out * sa)))
        o1.append(bm.verts.new((cx + (r_out - cham) * ca, y1, cz + (r_out - cham) * sa)))
        i1.append(bm.verts.new((cx + r_in * ca, y1, cz + r_in * sa)))
        i0.append(bm.verts.new((cx + r_in * ca, y0, cz + r_in * sa)))

    for k in range(segs):
        nk = (k + 1) % segs
        for quad, sm in [
            ((o0[k], o0[nk], o1_c[nk], o1_c[k]), True),
            ((o1_c[k], o1_c[nk], o1[nk], o1[k]), True),
            ((o1[k], o1[nk], i1[nk], i1[k]), False),
            ((i1[k], i1[nk], i0[nk], i0[k]), True),
        ]:
            f = bm.faces.new(quad)
            f.material_index = mat_idx
            f.smooth = sm


def add_pill_button_x(bm, mat_idx, side_sign, y_center, z_center, length_z, thick_y, protrude_x, segs=8):
    """Add a rounded tactile side button on the +/-X edge of the frame."""
    # Oriented along Z (height), protruding along side_sign * X
    x_base = side_sign * (HW - 0.0003)
    x_tip = side_sign * (HW + protrude_x)
    x_mid = side_sign * (HW + protrude_x * 0.55)
    r_y = thick_y * 0.5
    hz = max(length_z * 0.5 - r_y, 0.0002)

    def capsule_2d(ry, half_z):
        pts = []
        # Top semicircle (+z)
        for i in range(segs + 1):
            a = math.pi * (i / segs)
            pts.append((ry * math.cos(a), half_z + ry * math.sin(a)))
        # Bottom semicircle (-z)
        for i in range(segs + 1):
            a = math.pi + math.pi * (i / segs)
            pts.append((ry * math.cos(a), -half_z + ry * math.sin(a)))
        clean = []
        for p in pts:
            if not clean or (p[0] - clean[-1][0]) ** 2 + (p[1] - clean[-1][1]) ** 2 > 1e-12:
                clean.append(p)
        if len(clean) > 1 and (clean[0][0] - clean[-1][0]) ** 2 + (clean[0][1] - clean[-1][1]) ** 2 < 1e-12:
            clean.pop()
        return clean

    rings = []
    for xv, shrink in [(x_base, 0.0), (x_mid, 0.0), (x_tip, r_y * 0.30)]:
        pts = capsule_2d(max(r_y - shrink, 1e-4), max(hz - shrink * 0.5, 1e-4))
        rings.append([bm.verts.new((xv, y_center + py, z_center + pz)) for (py, pz) in pts])

    n = len(rings[0])
    for ri in range(len(rings) - 1):
        r0, r1 = rings[ri], rings[ri + 1]
        for i in range(n):
            j = (i + 1) % n
            if side_sign > 0:
                f = bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
            else:
                f = bm.faces.new((r0[j], r0[i], r1[i], r1[j]))
            f.material_index = mat_idx
            f.smooth = True

    tip = rings[-1]
    vc = bm.verts.new((x_tip, y_center, z_center))
    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new((vc, tip[i], tip[j]) if side_sign > 0 else (vc, tip[j], tip[i]))
        f.material_index = mat_idx
        f.smooth = False


def add_box(bm, mat_idx, x0, y0, z0, x1, y1, z1):
    """Axis-aligned cuboid in Blender space."""
    v = [
        bm.verts.new((x0, y0, z0)),
        bm.verts.new((x1, y0, z0)),
        bm.verts.new((x1, y1, z0)),
        bm.verts.new((x0, y1, z0)),
        bm.verts.new((x0, y0, z1)),
        bm.verts.new((x1, y0, z1)),
        bm.verts.new((x1, y1, z1)),
        bm.verts.new((x0, y1, z1)),
    ]
    quads = [
        (0, 3, 2, 1),  # -Z
        (4, 5, 6, 7),  # +Z
        (0, 1, 5, 4),  # -Y
        (2, 3, 7, 6),  # +Y
        (0, 4, 7, 3),  # -X
        (1, 2, 6, 5),  # +X
    ]
    for q in quads:
        f = bm.faces.new((v[q[0]], v[q[1]], v[q[2]], v[q[3]]))
        f.material_index = mat_idx
        f.smooth = False


def build_smartphone_object():
    """
    Construct the unbranded modern smartphone mesh in Blender coordinates:
      Blender X -> glTF X (width,  [-HW, +HW])
      Blender Z -> glTF Y (height, [-HH, +HH], top = +Z)
      Blender -Y -> glTF +Z (front OLED display)
      Blender +Y -> glTF -Z (matte rear glass + triple-lens camera island, NO logo)
    """
    materials = [
        # 0: Brushed natural titanium metallic chassis frame
        make_material("phone-titanium-frame", srgb_to_linear("8c8881"), roughness=0.28, metallic=0.90),
        # 1: Subtle dark polymer antenna band breaks in the metal frame
        make_material("phone-antenna-inlay", srgb_to_linear("595651"), roughness=0.45, metallic=0.15),
        # 2: Frosted matte rear glass (warm dark graphite/titanium tone, completely logo-free)
        make_material("phone-rear-matte-glass", srgb_to_linear("3b3a38"), roughness=0.38, metallic=0.08),
        # 3: Glossy elevated camera plateau glass
        make_material("phone-camera-plateau", srgb_to_linear("2d2d2b"), roughness=0.10, metallic=0.12),
        # 4: Machined metallic lens bezel rings
        make_material("phone-lens-ring", srgb_to_linear("7a7770"), roughness=0.20, metallic=0.95),
        # 5: Deep recessed glossy optical glass (camera lenses + front screen bezel)
        make_material("phone-black-glass", srgb_to_linear("0b0c0e"), roughness=0.04, metallic=0.05),
        # 6: Anti-reflective deep indigo-cobalt inner camera optic element
        make_material("phone-lens-optic", srgb_to_linear("111b2e"), roughness=0.03, metallic=0.35),
        # 7: Warm-white diffused LED flash lens
        make_material("phone-flash-led", srgb_to_linear("f2e8cf"), roughness=0.18, metallic=0.05),
        # 8: Active illuminated display surface (deep dark midnight OLED glass with faint glow)
        make_material(
            "phone-display-active",
            srgb_to_linear("0a0e16"),
            roughness=0.04,
            metallic=0.02,
            emissive_rgb=(0.025, 0.045, 0.085),
            emissive_strength=0.35,
        ),
        # 9: Subtle muted slate-blue UI accent elements (low-contrast lockscreen widgets & swipe bar)
        make_material(
            "phone-display-ui",
            srgb_to_linear("243448"),
            roughness=0.05,
            metallic=0.0,
            emissive_rgb=(0.07, 0.11, 0.17),
            emissive_strength=0.45,
        ),
        # 10: Dark metallic recessed port / earpiece / mic interior
        make_material("phone-port-dark", srgb_to_linear("141517"), roughness=0.55, metallic=0.65),
    ]

    bm = bmesh.new()

    # 1. Main titanium chassis band (smooth rounded rectangle with contoured edges)
    add_rounded_slab(
        bm,
        mat_idx=0,
        cx=0.0,
        cz=0.0,
        hw=HW,
        hh=HH,
        r=CORNER_R,
        y0=-HD,
        y1=HD,
        bevel=FRAME_BEVEL,
        bevel_segs=3,
        corner_segs=8,
    )

    # 2. Subtle polymer antenna bands around the outer perimeter (upper & lower sides)
    for az in (HH - 0.017, -HH + 0.017):
        add_box(bm, 1, -HW - 0.00005, -HD + 0.0012, az - 0.0008, -HW + 0.0005, HD - 0.0012, az + 0.0008)
        add_box(bm, 1, HW - 0.0005, -HD + 0.0012, az - 0.0008, HW + 0.00005, HD - 0.0012, az + 0.0008)

    # 3. Front face (Blender -Y -> glTF +Z): thin glossy black glass bezel + slightly proud active OLED display
    bezel_inset = 0.0014
    add_rounded_slab(
        bm,
        mat_idx=5,
        cx=0.0,
        cz=0.0,
        hw=HW - bezel_inset,
        hh=HH - bezel_inset,
        r=CORNER_R - bezel_inset,
        y0=-HD - 0.00028,
        y1=-HD + 0.0004,
        bevel=0.00018,
        bevel_segs=1,
        corner_segs=8,
    )
    # Active screen panel inset inside the slim black bezel
    screen_inset_x = 0.0033
    screen_inset_z = 0.0036
    add_rounded_slab(
        bm,
        mat_idx=8,
        cx=0.0,
        cz=0.0,
        hw=HW - screen_inset_x,
        hh=HH - screen_inset_z,
        r=CORNER_R - screen_inset_x,
        y0=-HD - 0.00042,
        y1=-HD - 0.00015,
        bevel=0.0,
        corner_segs=7,
    )
    # Top pill sensor cutout (black glass over top center of active display)
    add_rounded_slab(
        bm,
        mat_idx=5,
        cx=0.0,
        cz=HH - 0.0095,
        hw=0.0086,
        hh=0.0024,
        r=0.0023,
        y0=-HD - 0.00054,
        y1=-HD - 0.00034,
        bevel=0.0,
        corner_segs=5,
    )
    # Subtle abstract UI header + notification card + home bar (sleek, low-contrast, unbranded)
    add_rounded_slab(
        bm,
        mat_idx=9,
        cx=0.0,
        cz=HH - 0.026,
        hw=0.0135,
        hh=0.0036,
        r=0.0016,
        y0=-HD - 0.00050,
        y1=-HD - 0.00038,
        bevel=0.0,
        corner_segs=4,
    )
    # Subtle lower lockscreen notification card & bottom swipe indicator
    add_rounded_slab(
        bm,
        mat_idx=9,
        cx=0.0,
        cz=-0.022,
        hw=0.025,
        hh=0.0062,
        r=0.0030,
        y0=-HD - 0.00049,
        y1=-HD - 0.00038,
        bevel=0.0,
        corner_segs=4,
    )
    add_rounded_slab(
        bm,
        mat_idx=9,
        cx=0.0,
        cz=-0.038,
        hw=0.025,
        hh=0.0052,
        r=0.0026,
        y0=-HD - 0.00049,
        y1=-HD - 0.00038,
        bevel=0.0,
        corner_segs=4,
    )
    add_rounded_slab(
        bm,
        mat_idx=9,
        cx=0.0,
        cz=-HH + 0.0072,
        hw=0.0120,
        hh=0.0008,
        r=0.0007,
        y0=-HD - 0.00050,
        y1=-HD - 0.00038,
        bevel=0.0,
        corner_segs=3,
    )
    # Subtle top earpiece slit right at top bezel edge
    add_box(bm, 10, -0.0065, -HD - 0.00042, HH - 0.0025, 0.0065, -HD - 0.0001, HH - 0.0015)

    # 4. Rear matte glass backplate (Blender +Y -> glTF -Z), completely smooth & unbranded (NO LOGO)
    add_rounded_slab(
        bm,
        mat_idx=2,
        cx=0.0,
        cz=0.0,
        hw=HW - bezel_inset,
        hh=HH - bezel_inset,
        r=CORNER_R - bezel_inset,
        y0=HD - 0.0004,
        y1=HD + 0.00030,
        bevel=0.00018,
        bevel_segs=1,
        corner_segs=8,
    )

    # 5. Raised rear triple-lens camera island (top-left when viewing the rear face -> +X, +Z in Blender)
    cam_size = 0.0315
    cam_hw = cam_size * 0.5
    cam_cx = HW - 0.0042 - cam_hw
    cam_cz = HH - 0.0042 - cam_hw
    plateau_y0 = HD + 0.00015
    plateau_y1 = HD + 0.00205
    add_rounded_slab(
        bm,
        mat_idx=3,
        cx=cam_cx,
        cz=cam_cz,
        hw=cam_hw,
        hh=cam_hw,
        r=0.0068,
        y0=plateau_y0,
        y1=plateau_y1,
        bevel=0.00075,
        bevel_segs=2,
        corner_segs=6,
    )

    # Three precision ringed camera lenses in triangular pro layout
    lens_r_out = 0.0063
    lens_r_in = 0.0049
    lens_y1 = plateau_y1 + 0.00175
    lens_centers = [
        (cam_cx + 0.0076, cam_cz + 0.0076),   # Upper-outer (wide)
        (cam_cx + 0.0076, cam_cz - 0.0076),   # Lower-outer (ultrawide)
        (cam_cx - 0.0074, cam_cz),            # Mid-inner (telephoto)
    ]
    for lx, lz in lens_centers:
        # Machined titanium bezel ring
        add_annulus_ring_y(bm, 4, lx, lz, lens_r_in, lens_r_out, plateau_y1 - 0.0001, lens_y1, segs=18)
        # Outer dark cover glass sitting flush inside bezel
        add_cylinder_y(bm, 5, lx, lz, lens_r_in + 0.0001, lens_r_in + 0.0001, plateau_y1, lens_y1 - 0.00025, segs=16, cap_y0=False, cap_y1=True)
        # Inner dark blue-coated optical pupil disc
        add_cylinder_y(bm, 6, lx, lz, 0.0023, 0.0023, lens_y1 - 0.00035, lens_y1 - 0.00012, segs=12, cap_y0=False, cap_y1=True)

    # Warm-white LED flash (upper-inner corner of camera island)
    flash_x = cam_cx - 0.0078
    flash_z = cam_cz + 0.0092
    add_cylinder_y(bm, 4, flash_x, flash_z, 0.0027, 0.0027, plateau_y1 - 0.0001, plateau_y1 + 0.00035, segs=12, cap_y0=False, cap_y1=True)
    add_cylinder_y(bm, 7, flash_x, flash_z, 0.0022, 0.0022, plateau_y1 + 0.0002, plateau_y1 + 0.00048, segs=12, cap_y0=False, cap_y1=True)

    # Dark circular depth sensor (lower-inner corner of camera island)
    lidar_x = cam_cx - 0.0078
    lidar_z = cam_cz - 0.0092
    add_cylinder_y(bm, 5, lidar_x, lidar_z, 0.0024, 0.0024, plateau_y1 - 0.0001, plateau_y1 + 0.00038, segs=12, cap_y0=False, cap_y1=True)

    # Tiny rear microphone dot beside depth sensor
    add_cylinder_y(bm, 10, cam_cx - 0.0028, cam_cz - 0.0112, 0.00065, 0.00065, plateau_y1 - 0.0001, plateau_y1 + 0.00018, segs=8, cap_y0=False, cap_y1=True)

    # 6. Tactile side buttons
    # Right edge (+X): side power button
    add_pill_button_x(bm, 0, +1.0, 0.0, 0.014, length_z=0.0185, thick_y=0.0026, protrude_x=0.00085, segs=6)
    # Left edge (-X): action button + volume up + volume down
    add_pill_button_x(bm, 0, -1.0, 0.0, 0.036, length_z=0.0075, thick_y=0.0024, protrude_x=0.00075, segs=6)
    add_pill_button_x(bm, 0, -1.0, 0.0, 0.020, length_z=0.0125, thick_y=0.0025, protrude_x=0.00080, segs=6)
    add_pill_button_x(bm, 0, -1.0, 0.0, 0.004, length_z=0.0125, thick_y=0.0025, protrude_x=0.00080, segs=6)

    # 7. Bottom edge (-Z): USB-C port bezel & dark socket + flanking speaker grille dots
    add_box(bm, 10, -0.0046, -0.0014, -HH - 0.00008, 0.0046, 0.0014, -HH + 0.0004)
    for sp_x in (-0.014, -0.0115, -0.009, 0.009, 0.0115, 0.014, 0.0165):
        add_box(bm, 10, sp_x - 0.0006, -0.0006, -HH - 0.00006, sp_x + 0.0006, 0.0006, -HH + 0.0003)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=bm.faces)

    mesh = bpy.data.meshes.new("smartphone")
    bm.to_mesh(mesh)
    bm.free()

    for m in materials:
        mesh.materials.append(m)

    obj = bpy.data.objects.new("smartphone", mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def inspect_glb(glb_path):
    """Parse GLB header/JSON/BIN to report exact triangle count and glTF-space bounds."""
    with open(glb_path, "rb") as f:
        data = f.read()
    sha = hashlib.sha256(data).hexdigest()
    magic, version, total_len = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF" and version == 2, f"invalid GLB header in {glb_path}"
    jlen, jtype = struct.unpack_from("<II", data, 12)
    assert jtype == 0x4E4F534A
    doc = json.loads(data[20 : 20 + jlen].decode("utf-8"))

    tris = 0
    bmin = [1e9, 1e9, 1e9]
    bmax = [-1e9, -1e9, -1e9]
    accessors = doc.get("accessors", [])
    for m in doc.get("meshes", []):
        for p in m.get("primitives", []):
            pos_acc = accessors[p["attributes"]["POSITION"]]
            if "min" in pos_acc and "max" in pos_acc:
                for k in range(3):
                    bmin[k] = min(bmin[k], float(pos_acc["min"][k]))
                    bmax[k] = max(bmax[k], float(pos_acc["max"][k]))
            if "indices" in p:
                tris += accessors[p["indices"]]["count"] // 3
            else:
                tris += pos_acc["count"] // 3
    return len(data), sha, tris, [round(v, 5) for v in bmin], [round(v, 5) for v in bmax]


def render_studio_preview(phone_obj, preview_path):
    """Render a clean 2-phone front-and-back studio inspection shot (left = rear cameras, right = front OLED)."""
    scene = bpy.context.scene
    # Duplicate phone so one shows the rear camera island and one shows the front screen side by side.
    rear_obj = phone_obj.copy()
    rear_obj.data = phone_obj.data
    scene.collection.objects.link(rear_obj)

    front_obj = phone_obj.copy()
    front_obj.data = phone_obj.data
    scene.collection.objects.link(front_obj)

    # Hide original at origin during render
    phone_obj.hide_render = True

    # Camera looks along +Y from (0, -0.34, 0.03) toward (0, 0, 0).
    # Front face of original is -Y (faces camera!). Rear face is +Y (rotate 180 deg around Z to face camera!).
    rear_obj.location = (-0.048, 0.0, 0.0)
    rear_obj.rotation_euler = (math.radians(-10), math.radians(6), math.radians(180 + 18))

    front_obj.location = (0.048, 0.0, 0.0)
    front_obj.rotation_euler = (math.radians(-10), math.radians(-6), math.radians(-18))

    # Studio backdrop & neutral world
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.20, 0.22, 0.26, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    # Key, fill, and rim lights
    def add_light(name, loc, rot_deg, energy, size, color=(1.0, 1.0, 1.0)):
        ldata = bpy.data.lights.new(name=name, type="AREA")
        ldata.energy = energy
        ldata.size = size
        ldata.color = color
        lobj = bpy.data.objects.new(name=name, object_data=ldata)
        lobj.location = loc
        lobj.rotation_euler = tuple(math.radians(a) for a in rot_deg)
        scene.collection.objects.link(lobj)

    add_light("Key", (-0.28, -0.35, 0.28), (52, 0, -38), 18.0, 0.35, (1.0, 0.98, 0.95))
    add_light("Fill", (0.35, -0.25, 0.12), (72, 0, 52), 9.0, 0.45, (0.86, 0.92, 1.0))
    add_light("Rim", (0.0, 0.30, 0.25), (125, 0, 0), 14.0, 0.30, (0.95, 0.97, 1.0))

    cam_data = bpy.data.cameras.new("StudioCam")
    cam_data.lens = 68.0
    cam_obj = bpy.data.objects.new("StudioCam", cam_data)
    cam_obj.location = (0.0, -0.48, 0.035)
    direction = Vector((0.0, 0.0, 0.0)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    # Use Cycles CPU (always deterministic in headless macOS Blender)
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 48
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = preview_path
    os.makedirs(os.path.dirname(os.path.abspath(preview_path)), exist_ok=True)
    bpy.ops.render.render(write_still=True)


def main():
    args = parse_args()
    os.makedirs(args.out, exist_ok=True)
    clear_scene()
    obj = build_smartphone_object()

    # Select only the smartphone for clean GLB export
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    glb_path = os.path.join(args.out, "smartphone.glb")
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_normals=True,
        export_materials="EXPORT",
        export_texcoords=False,
        export_cameras=False,
        export_lights=False,
    )

    nbytes, sha, tris, bmin, bmax = inspect_glb(glb_path)
    print(f"smartphone.glb: {nbytes:,d} B, {tris:,d} tris, sha256={sha[:12]}..., bounds={bmin}..{bmax}")

    prov = {
        "attribution": "Earth Online contributors.",
        "bounds": {"max": bmax, "min": bmin},
        "bytes": nbytes,
        "grip": {
            "carry_style": "phone_palm",
            "grip_bone": "Bip01 R Hand",
            "grip_offset": [0.0, 0.0, 0.0],
        },
        "license": "MIT",
        "name": "smartphone",
        "sha256": sha,
        "source": "Original headless Blender glTF 2.0 model generated by scripts/assets/build-smartphone-blender.py",
        "triangles": tris,
        "url": "/assets/props/handheld/smartphone.glb",
    }

    prov_path = os.path.join(args.out, "smartphone.provenance.json")
    with open(prov_path, "w") as f:
        json.dump(prov, f, indent=2, sort_keys=True)
        f.write("\n")

    # Keep the bundle provenance index synchronized with the Blender smartphone.
    index_path = os.path.join(args.out, "handheld-props-v1.provenance.json")
    if os.path.isfile(index_path):
        with open(index_path, "r") as f:
            index = json.load(f)
        index.setdefault("props", {})["smartphone"] = prov
        with open(index_path, "w") as f:
            json.dump(index, f, indent=2, sort_keys=True)
            f.write("\n")

    if args.preview:
        render_studio_preview(obj, args.preview)
        print(f"preview rendered to {args.preview}")


if __name__ == "__main__":
    main()
