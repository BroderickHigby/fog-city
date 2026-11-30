#!/usr/bin/env python3
"""Build the v1 flagship walkable San Francisco supermarket ("BAY MARKET") at
182 2nd Street (SF building ID 79377222, corner of 2nd St & Howard St).

Pure Python 3 standard-library deterministic GLB 2.0 generator (zero external
binary inputs, 100% original procedural geometry & authored kit PBR material
references). Outputs:
  public/assets/buildings/supermarket/bay-market.glb
  public/assets/buildings/supermarket/bay-market.provenance.json
  public/assets/buildings/supermarket/door-left.glb
  public/assets/buildings/supermarket/door-left.provenance.json
  public/assets/buildings/supermarket/door-right.glb
  public/assets/buildings/supermarket/door-right.provenance.json

Local authoring frame (right-handed, glTF Y-up, physical metres):
  Origin (0, 0, 0) = footprint ring[1] (corner of 2nd Street & Howard Street)
  +X in [0, 24.0]  = along Howard Street frontage (ring[1] -> ring[2])
  +Z in [0, 24.0]  = into store along 2nd Street frontage (ring[1] -> ring[0])
  +Y in [0, 23.0]  = height above ground floor (ground-floor interior 0..4.5 m;
                     historic 5-storey SF masonry upper shell 4.5..23.0 m)
"""

import argparse
import hashlib
import json
import math
import os
import random
import struct
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEFAULT_OUT = os.path.join(ROOT, "public", "assets", "buildings", "supermarket")

BUILDING_ID = "79377222"
WIDTH_M = 24.0
DEPTH_M = 24.0
CEILING_H = 4.5
BUILDING_H = 23.0


def srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(h, a=1.0):
    h = h.lstrip("#")
    r = srgb_to_linear(int(h[0:2], 16) / 255.0)
    g = srgb_to_linear(int(h[2:4], 16) / 255.0)
    b = srgb_to_linear(int(h[4:6], 16) / 255.0)
    return [round(r, 5), round(g, 5), round(b, 5), round(a, 5)]


class MeshBuilder:
    """Multi-material indexed triangle mesh collector with glTF 2.0 GLB export."""

    def __init__(self):
        self.materials = []
        self.mat_index = {}
        self.prims = {}  # mat_idx -> {"pos": [], "norm": [], "uv": [], "idx": []}

    def material(
        self,
        name,
        base_color=None,
        roughness=0.5,
        metallic=0.0,
        emissive=None,
        emissive_strength=1.0,
        alpha_mode="OPAQUE",
        double_sided=False,
    ):
        if name in self.mat_index:
            return self.mat_index[name]
        if base_color is None:
            if "@" in name:
                base_color = hex_rgba(name.split("@", 1)[1])
            else:
                base_color = [0.8, 0.8, 0.8, 1.0]
        m = {
            "name": name,
            "pbrMetallicRoughness": {
                "baseColorFactor": [float(x) for x in base_color],
                "metallicFactor": float(metallic),
                "roughnessFactor": float(roughness),
            },
            "doubleSided": bool(double_sided),
        }
        if alpha_mode != "OPAQUE":
            m["alphaMode"] = alpha_mode
        if emissive is not None:
            m["emissiveFactor"] = [float(x) for x in emissive]
            if emissive_strength != 1.0:
                m["extensions"] = {
                    "KHR_materials_emissive_strength": {
                        "emissiveStrength": float(emissive_strength)
                    }
                }
        idx = len(self.materials)
        self.materials.append(m)
        self.mat_index[name] = idx
        self.prims[idx] = {"pos": [], "norm": [], "uv": [], "idx": []}
        return idx

    def _p(self, mat):
        return self.prims[mat]

    def quad(self, mat, p0, p1, p2, p3, uv_scale=1.0):
        """Add CCW quad (p0, p1, p2, p3) with computed outward normal."""
        ax, ay, az = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
        bx, by, bz = p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]
        nx = ay * bz - az * by
        ny = az * bx - ax * bz
        nz = ax * by - ay * bx
        L = math.sqrt(nx * nx + ny * ny + nz * nz)
        if L < 1e-9:
            return
        nx, ny, nz = nx / L, ny / L, nz / L
        u_len = math.sqrt(ax * ax + ay * ay + az * az) * uv_scale
        v_len = math.sqrt(bx * bx + by * by + bz * bz) * uv_scale
        pr = self._p(mat)
        base = len(pr["pos"])
        pr["pos"].extend([p0, p1, p2, p3])
        pr["norm"].extend([(nx, ny, nz)] * 4)
        pr["uv"].extend([(0.0, 0.0), (u_len, 0.0), (u_len, v_len), (0.0, v_len)])
        pr["idx"].extend([base, base + 1, base + 2, base, base + 2, base + 3])

    def box(self, mat, x0, y0, z0, x1, y1, z1, faces="all", uv_scale=1.0):
        """Add axis-aligned box with outward-facing CCW quads."""
        if x1 < x0:
            x0, x1 = x1, x0
        if y1 < y0:
            y0, y1 = y1, y0
        if z1 < z0:
            z0, z1 = z1, z0
        if (x1 - x0) < 1e-5 or (y1 - y0) < 1e-5 or (z1 - z0) < 1e-5:
            return
        all_f = faces == "all"
        if all_f or "+y" in faces:
            self.quad(mat, (x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0), uv_scale)
        if all_f or "-y" in faces:
            self.quad(mat, (x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1), uv_scale)
        if all_f or "+z" in faces:
            self.quad(mat, (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1), uv_scale)
        if all_f or "-z" in faces:
            self.quad(mat, (x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0), uv_scale)
        if all_f or "+x" in faces:
            self.quad(mat, (x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1), uv_scale)
        if all_f or "-x" in faces:
            self.quad(mat, (x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0), uv_scale)

    def cylinder(self, mat, cx, y0, cz, r_bot, r_top, height, segs=12, caps=True):
        """Vertical cylinder/frustum centered at (cx, y0..y0+height, cz)."""
        pr = self._p(mat)
        y1 = y0 + height
        dr = r_bot - r_top
        slope_len = math.hypot(height, dr)
        ny_side = dr / slope_len if slope_len > 1e-9 else 0.0
        nr_side = height / slope_len if slope_len > 1e-9 else 1.0
        base = len(pr["pos"])
        for i in range(segs + 1):
            a = 2.0 * math.pi * i / segs
            ca, sa = math.cos(a), math.sin(a)
            u = i / segs
            pr["pos"].append((cx + r_bot * ca, y0, cz + r_bot * sa))
            pr["norm"].append((nr_side * ca, ny_side, nr_side * sa))
            pr["uv"].append((u, 0.0))
            pr["pos"].append((cx + r_top * ca, y1, cz + r_top * sa))
            pr["norm"].append((nr_side * ca, ny_side, nr_side * sa))
            pr["uv"].append((u, 1.0))
        for i in range(segs):
            i0 = base + 2 * i
            pr["idx"].extend([i0, i0 + 1, i0 + 3, i0, i0 + 3, i0 + 2])
        if caps and r_top > 1e-5:
            c_idx = len(pr["pos"])
            pr["pos"].append((cx, y1, cz))
            pr["norm"].append((0.0, 1.0, 0.0))
            pr["uv"].append((0.5, 0.5))
            ring_start = len(pr["pos"])
            for i in range(segs):
                a = 2.0 * math.pi * i / segs
                pr["pos"].append((cx + r_top * math.cos(a), y1, cz + r_top * math.sin(a)))
                pr["norm"].append((0.0, 1.0, 0.0))
                pr["uv"].append((0.5 + 0.5 * math.cos(a), 0.5 + 0.5 * math.sin(a)))
            for i in range(segs):
                j = (i + 1) % segs
                pr["idx"].extend([c_idx, ring_start + j, ring_start + i])
        if caps and r_bot > 1e-5:
            c_idx = len(pr["pos"])
            pr["pos"].append((cx, y0, cz))
            pr["norm"].append((0.0, -1.0, 0.0))
            pr["uv"].append((0.5, 0.5))
            ring_start = len(pr["pos"])
            for i in range(segs):
                a = 2.0 * math.pi * i / segs
                pr["pos"].append((cx + r_bot * math.cos(a), y0, cz + r_bot * math.sin(a)))
                pr["norm"].append((0.0, -1.0, 0.0))
                pr["uv"].append((0.5 + 0.5 * math.cos(a), 0.5 + 0.5 * math.sin(a)))
            for i in range(segs):
                j = (i + 1) % segs
                pr["idx"].extend([c_idx, ring_start + i, ring_start + j])

    def sphere(self, mat, cx, cy, cz, rx, ry, rz, rings=6, segs=10):
        """Ellipsoid for fruit, bread loaves, produce mounds."""
        pr = self._p(mat)
        base = len(pr["pos"])
        for r in range(rings + 1):
            phi = math.pi * r / rings
            sp, cp = math.sin(phi), math.cos(phi)
            for s in range(segs + 1):
                th = 2.0 * math.pi * s / segs
                ct, st = math.cos(th), math.sin(th)
                nx, ny, nz = sp * ct, cp, sp * st
                pr["pos"].append((cx + rx * nx, cy + ry * ny, cz + rz * nz))
                # normal for ellipsoid
                enx, eny, enz = nx / max(rx, 1e-5), ny / max(ry, 1e-5), nz / max(rz, 1e-5)
                el = math.sqrt(enx * enx + eny * eny + enz * enz)
                pr["norm"].append((enx / el, eny / el, enz / el))
                pr["uv"].append((s / segs, r / rings))
        stride = segs + 1
        for r in range(rings):
            for s in range(segs):
                a = base + r * stride + s
                b = a + 1
                c = a + stride
                d = c + 1
                pr["idx"].extend([a, b, d, a, d, c])

    def export_glb(self, path, node_name="bay-market"):
        """Write deterministic binary glTF 2.0 (.glb) and return (bytes_len, sha256, tri_count)."""
        bin_buf = bytearray()
        buffer_views = []
        accessors = []
        primitives = []
        total_tris = 0

        def add_view(raw_bytes, target):
            while len(bin_buf) % 4 != 0:
                bin_buf.append(0)
            offset = len(bin_buf)
            bin_buf.extend(raw_bytes)
            idx = len(buffer_views)
            buffer_views.append(
                {"buffer": 0, "byteOffset": offset, "byteLength": len(raw_bytes), "target": target}
            )
            return idx

        for mat_idx in range(len(self.materials)):
            pr = self.prims[mat_idx]
            if not pr["idx"]:
                continue
            n_verts = len(pr["pos"])
            n_idx = len(pr["idx"])
            total_tris += n_idx // 3

            pmin = [min(p[k] for p in pr["pos"]) for k in range(3)]
            pmax = [max(p[k] for p in pr["pos"]) for k in range(3)]

            pos_bytes = bytearray()
            for x, y, z in pr["pos"]:
                pos_bytes.extend(struct.pack("<fff", x, y, z))
            norm_bytes = bytearray()
            for x, y, z in pr["norm"]:
                norm_bytes.extend(struct.pack("<fff", x, y, z))
            uv_bytes = bytearray()
            for u, v in pr["uv"]:
                uv_bytes.extend(struct.pack("<ff", u, v))
            idx_bytes = bytearray()
            for iv in pr["idx"]:
                idx_bytes.extend(struct.pack("<I", iv))

            bv_pos = add_view(pos_bytes, 34962)
            bv_norm = add_view(norm_bytes, 34962)
            bv_uv = add_view(uv_bytes, 34962)
            bv_idx = add_view(idx_bytes, 34963)

            acc_pos = len(accessors)
            accessors.append(
                {
                    "bufferView": bv_pos,
                    "componentType": 5126,
                    "count": n_verts,
                    "type": "VEC3",
                    "min": [round(v, 6) for v in pmin],
                    "max": [round(v, 6) for v in pmax],
                }
            )
            acc_norm = len(accessors)
            accessors.append(
                {"bufferView": bv_norm, "componentType": 5126, "count": n_verts, "type": "VEC3"}
            )
            acc_uv = len(accessors)
            accessors.append(
                {"bufferView": bv_uv, "componentType": 5126, "count": n_verts, "type": "VEC2"}
            )
            acc_idx = len(accessors)
            accessors.append(
                {"bufferView": bv_idx, "componentType": 5125, "count": n_idx, "type": "SCALAR"}
            )

            primitives.append(
                {
                    "attributes": {"POSITION": acc_pos, "NORMAL": acc_norm, "TEXCOORD_0": acc_uv},
                    "indices": acc_idx,
                    "material": mat_idx,
                }
            )

        while len(bin_buf) % 4 != 0:
            bin_buf.append(0)

        uses_emissive = any(
            "extensions" in m and "KHR_materials_emissive_strength" in m["extensions"]
            for m in self.materials
        )
        gltf = {
            "asset": {"version": "2.0", "generator": "earth-online/build-supermarket-v1.py"},
            "scene": 0,
            "scenes": [{"nodes": [0]}],
            "nodes": [{"name": node_name, "mesh": 0}],
            "meshes": [{"name": node_name, "primitives": primitives}],
            "materials": self.materials,
            "buffers": [{"byteLength": len(bin_buf)}],
            "bufferViews": buffer_views,
            "accessors": accessors,
        }
        if uses_emissive:
            gltf["extensionsUsed"] = ["KHR_materials_emissive_strength"]

        json_bytes = json.dumps(gltf, separators=(",", ":"), sort_keys=True).encode("utf-8")
        while len(json_bytes) % 4 != 0:
            json_bytes += b" "

        total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_buf)
        out = bytearray()
        out.extend(struct.pack("<4sII", b"glTF", 2, total_len))
        out.extend(struct.pack("<I4s", len(json_bytes), b"JSON"))
        out.extend(json_bytes)
        out.extend(struct.pack("<I4s", len(bin_buf), b"BIN\x00"))
        out.extend(bin_buf)

        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(out)
        sha = hashlib.sha256(out).hexdigest()
        return len(out), sha, total_tris


# 5x5 bitmap font for bold 3D architectural "BAY MARKET" fascia lettering
FONT_5X5 = {
    "B": ["11110", "10001", "11110", "10001", "11110"],
    "A": ["01110", "10001", "11111", "10001", "10001"],
    "Y": ["10001", "10001", "01110", "00100", "00100"],
    "M": ["10001", "11011", "10101", "10001", "10001"],
    "R": ["11110", "10001", "11110", "10100", "10010"],
    "K": ["10001", "10010", "11100", "10010", "10001"],
    "E": ["11111", "10000", "11110", "10000", "11111"],
    "T": ["11111", "00100", "00100", "00100", "00100"],
    " ": ["00000", "00000", "00000", "00000", "00000"],
}


def add_sign_text_z(mb, mat, text, x_center, y_base, z_face, depth, px=0.082, py=0.088):
    """Extrude 3D backlit channel letters facing -Z (Howard Street facade).

    Standing outside on Howard Street (z < 0) looking toward the store (+Z) with
    +Y up, viewer-right is forward x up = (0,0,1) x (0,1,0) = -X. Therefore text
    sweeps left-to-right from +X toward -X, and row 0 sits at the top (+Y).
    """
    char_w = 6 * px
    total_w = len(text) * char_w - px
    x_left = x_center + total_w * 0.5
    for ci, ch in enumerate(text):
        rows = FONT_5X5.get(ch, FONT_5X5[" "])
        cx_left = x_left - ci * char_w
        for r, row in enumerate(rows):
            ry = y_base + (4 - r) * py
            for c, bit in enumerate(row):
                if bit == "1":
                    bx_hi = cx_left - c * px
                    bx_lo = bx_hi - px * 0.94
                    mb.box(mat, bx_lo, ry, z_face - depth, bx_hi, ry + py * 0.94, z_face)


def add_sign_text_x(mb, mat, text, z_center, y_base, x_face, depth, pz=0.082, py=0.088):
    """Extrude 3D backlit channel letters facing -X (2nd Street facade).

    Standing outside on 2nd Street (x < 0) looking toward the store (+X) with
    +Y up, viewer-right is forward x up = (1,0,0) x (0,1,0) = +Z. Therefore text
    sweeps left-to-right from -Z toward +Z, and row 0 sits at the top (+Y).
    """
    char_w = 6 * pz
    total_w = len(text) * char_w - pz
    z0 = z_center - total_w * 0.5
    for ci, ch in enumerate(text):
        rows = FONT_5X5.get(ch, FONT_5X5[" "])
        cz = z0 + ci * char_w
        for r, row in enumerate(rows):
            ry = y_base + (4 - r) * py
            for c, bit in enumerate(row):
                if bit == "1":
                    bz = cz + c * pz
                    mb.box(mat, x_face - depth, ry, bz, x_face, ry + py * 0.94, bz + pz * 0.94)


def add_parked_cart(mb, m_chrome, m_red, m_wheel, cx, cz, yaw_deg=0.0):
    """Compact detailed shopping cart inside the supermarket entrance corral."""
    # Aligned along -Z or +Z cleanly
    w = 0.26
    l = 0.42
    # 4 wheels
    for dx in (-w + 0.04, w - 0.04):
        for dz in (-l + 0.08, l - 0.08):
            mb.cylinder(m_wheel, cx + dx, 0.0, cz + dz, 0.045, 0.045, 0.03, segs=8)
            mb.box(m_chrome, cx + dx - 0.012, 0.03, cz + dz - 0.012, cx + dx + 0.012, 0.16, cz + dz + 0.012)
    # Lower chassis & uprights
    mb.box(m_chrome, cx - w, 0.15, cz - l, cx + w, 0.18, cz + l)
    mb.box(m_chrome, cx - w, 0.18, cz + l - 0.03, cx - w + 0.025, 0.95, cz + l)
    mb.box(m_chrome, cx + w - 0.025, 0.18, cz + l - 0.03, cx + w, 0.95, cz + l)
    # Red handle bar
    mb.box(m_red, cx - w - 0.01, 0.92, cz + l - 0.025, cx + w + 0.01, 0.96, cz + l + 0.015)
    # Basket rails (wire grid feel)
    mb.box(m_chrome, cx - w, 0.44, cz - l, cx + w, 0.46, cz + l - 0.03)
    for y_rail in (0.56, 0.68, 0.80):
        mb.box(m_chrome, cx - w, y_rail, cz - l, cx - w + 0.015, y_rail + 0.014, cz + l - 0.02)
        mb.box(m_chrome, cx + w - 0.015, y_rail, cz - l, cx + w, y_rail + 0.014, cz + l - 0.02)
        mb.box(m_chrome, cx - w, y_rail, cz - l, cx + w, y_rail + 0.014, cz - l + 0.015)
    mb.box(m_red, cx - w + 0.02, 0.78, cz + l - 0.16, cx + w - 0.02, 0.81, cz + l - 0.04)


def build_supermarket(out_dir):
    rng = random.Random(79377222)
    mb = MeshBuilder()

    # Exterior kit PBR materials (resolved by MaterialTable::resolve to real 512px kit maps)
    m_glass = mb.material("glass-low-iron@e8f5fa", roughness=0.05, metallic=0.0, alpha_mode="BLEND")
    m_glass_upper = mb.material("glass-clear@bcd0dc", roughness=0.07, metallic=0.0, alpha_mode="BLEND")
    m_brick = mb.material("brick-running-bond@8d5342", roughness=0.82)
    m_stone = mb.material("cast-stone@cfc7b8", roughness=0.75)
    m_roof = mb.material("membrane-roof@5a5d62", roughness=0.86)
    # Non-kit storefront trim & signage so linear color is exact (no kit double-darkening!)
    m_mullion = mb.material("bay-storefront-mullion", base_color=[0.18, 0.19, 0.21, 1.0], roughness=0.42, metallic=0.55)
    m_sign_green = mb.material("bay-exterior-fascia-green", base_color=hex_rgba("1f5d44"), roughness=0.52)

    # Helper for interior surfaces with calibrated soft overhead-LED indirect bounce
    # so the enclosed ground-floor market reads naturally bright and legible in daylight
    # AND night without crushing to black or producing glossy specular fireflies.
    def int_mat(name, base_lin, roughness=0.60, metallic=0.0, bounce=0.14):
        em = [round(c * bounce, 5) for c in base_lin]
        return mb.material(
            name,
            base_color=[base_lin[0], base_lin[1], base_lin[2], 1.0],
            roughness=roughness,
            metallic=metallic,
            emissive=em,
            emissive_strength=1.0,
        )

    # Interior floor: bright warm cream/ivory honed terrazzo tiles (roughness 0.46-0.52 = zero fireflies!)
    m_floor_a = int_mat("bay-terrazzo-cream", [0.54, 0.52, 0.47], roughness=0.48, bounce=0.14)
    m_floor_b = int_mat("bay-terrazzo-stone", [0.47, 0.45, 0.40], roughness=0.52, bounce=0.14)
    m_floor_deli = int_mat("bay-terrazzo-deli", [0.52, 0.48, 0.41], roughness=0.50, bounce=0.14)
    m_mat_entry = int_mat("bay-entry-mat", [0.16, 0.17, 0.19], roughness=0.92, bounce=0.10)

    # Interior architecture: bright warm-white plaster walls, matte acoustic ceiling, sage department bands
    m_wall_int = int_mat("bay-wall-warm-white", [0.78, 0.76, 0.71], roughness=0.82, bounce=0.18)
    m_wall_accent = int_mat("bay-wall-sage-green", [0.15, 0.36, 0.25], roughness=0.64, bounce=0.18)
    m_ceiling = int_mat("bay-ceiling-acoustic", [0.82, 0.81, 0.78], roughness=0.92, bounce=0.16)
    m_ceiling_grid = int_mat("bay-ceiling-grid", [0.48, 0.50, 0.52], roughness=0.58, metallic=0.15, bounce=0.14)
    m_alum_bright = int_mat("bay-steel-satin", [0.54, 0.56, 0.59], roughness=0.42, metallic=0.38, bounce=0.14)
    m_wood = int_mat("bay-oak-warm", [0.44, 0.28, 0.14], roughness=0.58, bounce=0.16)
    m_wood_dark = int_mat("bay-oak-trim", [0.28, 0.18, 0.10], roughness=0.64, bounce=0.15)
    m_steel_shelf = int_mat("bay-gondola-ivory", [0.64, 0.63, 0.59], roughness=0.48, bounce=0.16)
    m_steel_dark = int_mat("bay-fixture-slate", [0.26, 0.28, 0.31], roughness=0.52, bounce=0.15)
    m_endcap_panel = int_mat("bay-endcap-cream", [0.46, 0.48, 0.45], roughness=0.52, bounce=0.16)
    m_sign_red = int_mat("bay-price-accent-red", [0.60, 0.12, 0.10], roughness=0.48, bounce=0.16)

    # Custom PBR factor & emissive materials for balanced interior lighting & stocked goods
    m_led = mb.material(
        "bay-led-linear",
        base_color=[0.98, 0.96, 0.91, 1.0],
        roughness=0.35,
        emissive=[1.0, 0.96, 0.89],
        emissive_strength=2.6,
    )
    m_cooler_glow = mb.material(
        "bay-cooler-led",
        base_color=[0.92, 0.97, 1.0, 1.0],
        roughness=0.45,
        emissive=[0.88, 0.95, 1.0],
        emissive_strength=1.9,
    )
    m_deli_glow = mb.material(
        "bay-deli-led",
        base_color=[1.0, 0.94, 0.82, 1.0],
        roughness=0.40,
        emissive=[1.0, 0.91, 0.74],
        emissive_strength=2.0,
    )
    m_sign_glow = mb.material(
        "bay-sign-letters",
        base_color=[1.0, 0.98, 0.92, 1.0],
        roughness=0.32,
        emissive=[1.0, 0.95, 0.84],
        emissive_strength=2.2,
    )
    m_pos_screen = mb.material(
        "bay-pos-screen",
        base_color=[0.24, 0.56, 0.88, 1.0],
        roughness=0.22,
        emissive=[0.28, 0.62, 0.96],
        emissive_strength=1.8,
    )
    m_scanner = mb.material(
        "bay-scanner-laser",
        base_color=[0.12, 0.12, 0.14, 1.0],
        roughness=0.22,
        emissive=[0.90, 0.12, 0.10],
        emissive_strength=1.6,
    )
    m_conveyor = int_mat("bay-conveyor-rubber", [0.14, 0.15, 0.17], roughness=0.78, bounce=0.12)
    m_chalkboard = int_mat("bay-chalkboard", [0.14, 0.18, 0.16], roughness=0.86, bounce=0.14)
    m_brass = int_mat("bay-brass-trim", [0.64, 0.46, 0.18], roughness=0.36, metallic=0.65, bounce=0.12)
    m_chrome = int_mat("bay-chrome", [0.68, 0.71, 0.75], roughness=0.28, metallic=0.75, bounce=0.12)
    m_wheel = int_mat("bay-caster-rubber", [0.12, 0.13, 0.15], roughness=0.85, bounce=0.10)
    m_basket_red = int_mat("bay-basket-red", [0.60, 0.08, 0.07], roughness=0.40, bounce=0.16)

    # Produce & bakery materials (with subtle bounce so fruit & bread look fresh & vibrant!)
    m_apple_r = int_mat("bay-produce-apple-red", hex_rgba("cf2e26")[:3], roughness=0.38, bounce=0.16)
    m_apple_g = int_mat("bay-produce-apple-green", hex_rgba("74b238")[:3], roughness=0.40, bounce=0.16)
    m_orange = int_mat("bay-produce-orange", hex_rgba("ee821c")[:3], roughness=0.48, bounce=0.16)
    m_lemon = int_mat("bay-produce-lemon", hex_rgba("eed02e")[:3], roughness=0.46, bounce=0.16)
    m_tomato = int_mat("bay-produce-tomato", hex_rgba("dc3624")[:3], roughness=0.34, bounce=0.16)
    m_greens = int_mat("bay-produce-greens", hex_rgba("34843a")[:3], roughness=0.68, bounce=0.16)
    m_banana = int_mat("bay-produce-banana", hex_rgba("eac63c")[:3], roughness=0.50, bounce=0.16)
    m_bread = int_mat("bay-bakery-crust", hex_rgba("ce9044")[:3], roughness=0.72, bounce=0.16)
    m_cheese = int_mat("bay-deli-cheese", hex_rgba("f0d684")[:3], roughness=0.54, bounce=0.16)

    # Merchandise package palette (varied realistic retail colors with soft interior bounce)
    pkg_hexes = [
        ("pkg-cereal-red", "ce382f", 0.46),
        ("pkg-cereal-gold", "e6b838", 0.46),
        ("pkg-cereal-blue", "2e68b4", 0.46),
        ("pkg-pasta-green", "34864c", 0.48),
        ("pkg-sauce-crimson", "a82a24", 0.38),
        ("pkg-cream-oat", "ece2cc", 0.58),
        ("pkg-snack-orange", "e46e28", 0.44),
        ("pkg-snack-purple", "74428e", 0.44),
        ("pkg-coffee-brown", "64422c", 0.52),
        ("pkg-tea-teal", "2c888e", 0.46),
        ("pkg-milk-white", "f5f4ef", 0.34),
        ("pkg-oj-amber", "ee9420", 0.36),
        ("pkg-soda-cobalt", "2456b8", 0.34),
        ("pkg-olive-green", "507434", 0.36),
    ]
    pkg_mats = [int_mat(f"bay-{n}", hex_rgba(hx)[:3], roughness=r, bounce=0.17) for n, hx, r in pkg_hexes]

    collision_boxes = []
    practical_lights = []

    # ------------------------------------------------------------------
    # 1. FLOOR (24 x 24 m checkered commercial ceramic tiles + entry mat)
    # ------------------------------------------------------------------
    # Sub-slab foundation (prevent light leak / ground gaps on mild slope)
    mb.box(m_stone, -0.02, -0.60, -0.02, WIDTH_M + 0.02, -0.01, DEPTH_M + 0.02)
    # Checkerboard tile floor in 2m bands for crisp subtle tonal variety
    tile_step = 2.0
    for ix in range(12):
        for iz in range(12):
            x0, x1 = ix * tile_step, (ix + 1) * tile_step
            z0, z1 = iz * tile_step, (iz + 1) * tile_step
            if x0 >= 19.9 and z0 >= 10.0 and z1 <= 20.0:
                m_t = m_floor_deli
            else:
                m_t = m_floor_a if (ix + iz) % 2 == 0 else m_floor_b
            mb.quad(m_t, (x0, 0.0, z1), (x1, 0.0, z1), (x1, 0.0, z0), (x0, 0.0, z0), uv_scale=0.5)
    # Recessed dark entrance walk-off mat just inside sliding doors
    mb.box(m_mat_entry, 10.35, 0.002, 0.08, 13.65, 0.012, 2.25, faces=("+y", "+z", "-z", "+x", "-x"))
    # Ground floor slab collision box
    collision_boxes.append([[0.0, -0.40, 0.0], [WIDTH_M, 0.0, DEPTH_M]])

    # ------------------------------------------------------------------
    # 2. SUSPENDED ACOUSTIC CEILING + LINEAR LED LIGHT FIXTURES
    # ------------------------------------------------------------------
    mb.box(m_ceiling, 0.2, CEILING_H - 0.20, 0.2, WIDTH_M - 0.2, CEILING_H, DEPTH_M - 0.2)
    # Matte light-grey acoustic ceiling grid bars (zero metallic sparkle!)
    for gx in range(2, 24, 2):
        mb.box(m_ceiling_grid, gx - 0.02, CEILING_H - 0.215, 0.3, gx + 0.02, CEILING_H - 0.19, DEPTH_M - 0.3)
    for gz in range(2, 24, 2):
        mb.box(m_ceiling_grid, 0.3, CEILING_H - 0.215, gz - 0.02, WIDTH_M - 0.3, CEILING_H - 0.19, gz + 0.02)

    # 6 bright linear suspended LED lighting runs
    led_xs = [3.0, 6.6, 10.2, 13.8, 17.5, 21.0]
    for lx in led_xs:
        for z_seg0, z_seg1 in [(1.8, 7.6), (9.6, 15.6), (17.0, 21.8)]:
            # Housing
            mb.box(m_alum_bright, lx - 0.14, CEILING_H - 0.42, z_seg0, lx + 0.14, CEILING_H - 0.32, z_seg1)
            # Glowing LED lens
            mb.box(m_led, lx - 0.11, CEILING_H - 0.44, z_seg0 + 0.06, lx + 0.11, CEILING_H - 0.41, z_seg1 - 0.06)
            # Suspension rods
            for rz in (z_seg0 + 0.4, z_seg1 - 0.4):
                mb.box(m_alum_bright, lx - 0.012, CEILING_H - 0.32, rz - 0.012, lx + 0.012, CEILING_H - 0.20, rz + 0.012)
            practical_lights.append(
                {
                    "pos": [round(lx, 2), round(CEILING_H - 0.48, 2), round((z_seg0 + z_seg1) * 0.5, 2)],
                    "color": [1.0, 0.96, 0.89],
                    "intensity": 14.0,
                    "radius_m": 6.5,
                    "kind": "ceiling_led",
                }
            )

    # ------------------------------------------------------------------
    # 3. GROUND-FLOOR PERIMETER WALLS & GLAZED STREET STOREFRONTS
    # ------------------------------------------------------------------
    t_wall = 0.26
    # Solid rear wall (z = DEPTH_M - t_wall .. DEPTH_M) & right party wall (x = WIDTH_M - t_wall .. WIDTH_M)
    mb.box(m_wall_int, 0.0, 0.0, DEPTH_M - t_wall, WIDTH_M, CEILING_H, DEPTH_M)
    mb.box(m_wall_int, WIDTH_M - t_wall, 0.0, 0.0, WIDTH_M, CEILING_H, DEPTH_M)
    # Forest-green upper architectural wall band inside rear & right walls
    mb.box(m_wall_accent, 0.28, 3.05, DEPTH_M - t_wall - 0.03, WIDTH_M - 0.28, CEILING_H - 0.22, DEPTH_M - t_wall)
    mb.box(m_wall_accent, WIDTH_M - t_wall - 0.03, 3.05, 0.28, WIDTH_M - t_wall, CEILING_H - 0.22, DEPTH_M - 0.28)
    collision_boxes.append([[0.0, 0.0, DEPTH_M - t_wall], [WIDTH_M, CEILING_H, DEPTH_M]])
    collision_boxes.append([[WIDTH_M - t_wall, 0.0, 0.0], [WIDTH_M, CEILING_H, DEPTH_M]])

    # Corner & mid structural facade piers (cast stone + brick trim)
    for px0, px1, pz0, pz1 in [
        (0.0, 0.65, 0.0, 0.65),
        (WIDTH_M - 0.65, WIDTH_M, 0.0, 0.65),
        (0.0, 0.65, DEPTH_M - 0.65, DEPTH_M),
        (9.95, 10.40, 0.0, 0.40),
        (13.60, 14.05, 0.0, 0.40),
    ]:
        mb.box(m_stone, px0, 0.0, pz0, px1, CEILING_H, pz1)
        collision_boxes.append([[px0, 0.0, pz0], [px1, CEILING_H, pz1]])

    # Howard Street storefront (z = 0): left of entrance (0.65..9.95) & right of entrance (14.05..23.35)
    for sx0, sx1 in [(0.65, 9.95), (14.05, 23.35)]:
        # Cast stone low bulkhead
        mb.box(m_stone, sx0, 0.0, 0.0, sx1, 0.56, 0.24)
        # Top transom fascia bar
        mb.box(m_mullion, sx0, 3.30, 0.0, sx1, 3.48, 0.22)
        mb.box(m_mullion, sx0, 0.56, 0.04, sx1, 0.64, 0.20)
        # Clear see-through glass panes
        mb.box(m_glass, sx0 + 0.04, 0.64, 0.10, sx1 - 0.04, 3.30, 0.14)
        # Vertical mullions every ~2.3 m
        nbays = max(2, round((sx1 - sx0) / 2.3))
        for b in range(nbays + 1):
            mx = sx0 + (sx1 - sx0) * b / nbays
            mb.box(m_mullion, mx - 0.045, 0.56, 0.03, mx + 0.045, 3.48, 0.21)
        collision_boxes.append([[sx0, 0.0, 0.0], [sx1, CEILING_H, 0.26]])

    # Entrance header over sliding doors (x = 10.40..13.60, y = 2.45..4.50) — OPEN BELOW y = 2.45!
    mb.box(m_mullion, 10.38, 2.44, 0.0, 13.62, 2.66, 0.28)
    mb.box(m_glass, 10.44, 2.66, 0.10, 13.56, 3.32, 0.14)
    mb.box(m_mullion, 10.38, 3.32, 0.0, 13.62, 3.48, 0.24)
    # Proximity sensor housing box centered over entrance
    mb.box(m_steel_dark, 11.65, 2.48, -0.09, 12.35, 2.60, 0.02)
    mb.box(m_scanner, 11.96, 2.52, -0.10, 12.04, 2.56, -0.08)

    # 2nd Street corner storefront (x = 0, z = 0.65..23.35)
    mb.box(m_stone, 0.0, 0.0, 0.65, 0.24, 0.56, 23.35)
    mb.box(m_mullion, 0.0, 3.30, 0.65, 0.22, 3.48, 23.35)
    mb.box(m_mullion, 0.04, 0.56, 0.65, 0.20, 0.64, 23.35)
    mb.box(m_glass, 0.10, 0.64, 0.70, 0.14, 3.30, 23.30)
    for b in range(11):
        mz = 0.65 + (23.35 - 0.65) * b / 10.0
        mb.box(m_mullion, 0.03, 0.56, mz - 0.045, 0.21, 3.48, mz + 0.045)
    collision_boxes.append([[0.0, 0.0, 0.65], [0.26, CEILING_H, 23.35]])

    # Storefront sign fascia (exterior) + warm-white plaster soffit header (interior) + 3D backlit "BAY MARKET"
    # Howard Street fascia (z = 0)
    mb.box(m_sign_green, -0.08, 3.46, -0.18, WIDTH_M + 0.08, 4.38, 0.06)
    mb.box(m_wall_int, 0.26, 3.46, 0.06, WIDTH_M - 0.26, 4.38, 0.26)
    mb.box(m_brass, -0.10, 3.42, -0.22, WIDTH_M + 0.10, 3.48, 0.02)
    mb.box(m_brass, -0.10, 4.36, -0.22, WIDTH_M + 0.10, 4.44, 0.02)
    # Entrance canopy awning
    mb.box(m_mullion, 9.6, 3.24, -1.25, 14.4, 3.40, 0.02)
    mb.box(m_led, 10.1, 3.22, -0.90, 13.9, 3.25, -0.35)
    add_sign_text_z(mb, m_sign_glow, "BAY MARKET", 12.0, 3.78, -0.18, 0.08)

    # 2nd Street fascia (x = 0)
    mb.box(m_sign_green, -0.18, 3.46, -0.08, 0.06, 4.38, DEPTH_M + 0.08)
    mb.box(m_wall_int, 0.06, 3.46, 0.26, 0.26, 4.38, DEPTH_M - 0.26)
    mb.box(m_brass, -0.22, 3.42, -0.10, 0.02, 3.48, DEPTH_M + 0.10)
    mb.box(m_brass, -0.22, 4.36, -0.10, 0.02, 4.44, DEPTH_M + 0.10)
    add_sign_text_x(mb, m_sign_glow, "BAY MARKET", 12.0, 3.78, -0.18, 0.08)

    # ------------------------------------------------------------------
    # 4. HISTORIC 5-STOREY SF MASONRY UPPER SHELL (y = 4.5 .. 23.0 m)
    # ------------------------------------------------------------------
    # Cast stone belt course separating retail ground floor from upper storeys
    mb.box(m_stone, -0.16, CEILING_H - 0.06, -0.16, WIDTH_M + 0.16, CEILING_H + 0.34, DEPTH_M + 0.16)
    # Upper masonry body
    mb.box(m_brick, 0.0, CEILING_H + 0.34, 0.0, WIDTH_M, BUILDING_H - 0.65, DEPTH_M)
    # Upper office windows on Howard St (-Z) and 2nd St (-X) facades
    for floor_i in range(5):
        wy0 = CEILING_H + 0.95 + floor_i * 3.45
        wy1 = wy0 + 2.15
        for bay_i in range(6):
            bx0 = 1.4 + bay_i * 3.7
            bx1 = bx0 + 2.15
            # Howard St (-Z) recessed window + stone sill & lintel
            mb.box(m_stone, bx0 - 0.12, wy0 - 0.18, -0.14, bx1 + 0.12, wy0, 0.04)
            mb.box(m_stone, bx0 - 0.10, wy1, -0.10, bx1 + 0.10, wy1 + 0.18, 0.04)
            mb.box(m_mullion, bx0, wy0, -0.05, bx1, wy1, 0.02)
            mb.box(m_glass_upper, bx0 + 0.08, wy0 + 0.08, -0.06, bx1 - 0.08, wy1 - 0.08, -0.02)
            # 2nd St (-X) recessed window + stone sill & lintel
            mb.box(m_stone, -0.14, wy0 - 0.18, bx0 - 0.12, 0.04, wy0, bx1 + 0.12)
            mb.box(m_stone, -0.10, wy1, bx0 - 0.10, 0.04, wy1 + 0.18, bx1 + 0.10)
            mb.box(m_mullion, -0.05, wy0, bx0, 0.02, wy1, bx1)
            mb.box(m_glass_upper, -0.06, wy0 + 0.08, bx0 + 0.08, -0.02, wy1 - 0.08, bx1 - 0.08)
    # Classical projecting roof cornice + parapet + flat membrane roof
    mb.box(m_stone, -0.28, BUILDING_H - 0.65, -0.28, WIDTH_M + 0.28, BUILDING_H, DEPTH_M + 0.28)
    mb.box(m_roof, 0.35, BUILDING_H - 0.30, 0.35, WIDTH_M - 0.35, BUILDING_H + 0.02, DEPTH_M - 0.35)

    # ------------------------------------------------------------------
    # 5. SHOPPING CART CORRAL & HAND-BASKET STAND (x = 14.8..18.2, z = 0.6..2.6)
    # ------------------------------------------------------------------
    # Stainless steel guardrail U-frame
    for rx in (14.85, 16.55):
        mb.box(m_chrome, rx - 0.025, 0.0, 0.65, rx + 0.025, 0.92, 0.70)
        mb.box(m_chrome, rx - 0.025, 0.0, 2.45, rx + 0.025, 0.92, 2.50)
        mb.box(m_chrome, rx - 0.02, 0.86, 0.65, rx + 0.02, 0.91, 2.50)
        mb.box(m_chrome, rx - 0.02, 0.42, 0.65, rx + 0.02, 0.46, 2.50)
    mb.box(m_chrome, 14.85, 0.86, 0.65, 16.55, 0.91, 0.70)
    # Nested parked carts in two lanes
    for ci in range(3):
        add_parked_cart(mb, m_chrome, m_sign_red, m_wheel, 15.30, 1.15 + ci * 0.42)
        add_parked_cart(mb, m_chrome, m_sign_red, m_wheel, 16.08, 1.15 + ci * 0.42)
    # Hand basket stack stand at x = 17.35, z = 1.45
    mb.box(m_steel_dark, 17.05, 0.0, 1.15, 17.75, 0.14, 1.85)
    for bi in range(6):
        by = 0.14 + bi * 0.11
        mb.box(m_basket_red, 17.12, by, 1.24, 17.68, by + 0.095, 1.76)
        mb.box(m_steel_dark, 17.10, by + 0.08, 1.38, 17.70, by + 0.10, 1.62)
    collision_boxes.append([[14.80, 0.0, 0.60], [17.85, 1.05, 2.55]])

    # ------------------------------------------------------------------
    # 6. THREE MANNED CHECKOUT LANES (x = 2.5, 5.3, 8.1, z = 2.8..5.8)
    # ------------------------------------------------------------------
    for lane_idx, cx in enumerate([2.5, 5.3, 8.1]):
        x0, x1 = cx - 0.50, cx + 0.50
        z0, z1 = 2.80, 5.80
        # Warm oak & brushed-steel checkout cabinet base (never pitch black!)
        mb.box(m_wood, x0, 0.08, z0, x1, 0.86, z1)
        mb.box(m_steel_dark, x0 + 0.02, 0.0, z0 + 0.02, x1 - 0.02, 0.08, z1 - 0.02)  # toe kick
        mb.box(m_wall_accent, x0 - 0.015, 0.22, z0 + 0.12, x1 + 0.015, 0.72, z1 - 0.12)
        # Satin brushed-steel counter top & rear bagging deck
        mb.box(m_alum_bright, x0 - 0.03, 0.86, z0 - 0.02, x1 + 0.03, 0.92, z1 + 0.02)
        # Conveyor belt (shopper rear half z = 4.25..5.70)
        mb.box(m_conveyor, x0 + 0.14, 0.92, 4.25, x1 - 0.14, 0.955, 5.70)
        # Acrylic next-customer divider bar on belt
        mb.box(m_sign_red, x0 + 0.22, 0.955, 4.95, x1 - 0.22, 1.00, 5.01)
        # Scanner plate + laser slit
        mb.box(m_steel_dark, x0 + 0.16, 0.92, 3.85, x1 - 0.16, 0.945, 4.20)
        mb.box(m_scanner, x0 + 0.24, 0.945, 3.98, x1 - 0.24, 0.955, 4.06)
        # POS touchscreen monitor on chrome arm
        mb.box(m_chrome, x0 + 0.10, 0.92, 3.62, x0 + 0.16, 1.32, 3.68)
        mb.box(m_steel_dark, x0 + 0.04, 1.24, 3.44, x0 + 0.26, 1.54, 3.84)
        mb.box(m_pos_screen, x0 + 0.25, 1.27, 3.47, x0 + 0.28, 1.51, 3.81)
        # Lane number illuminated pole beacon
        mb.cylinder(m_chrome, x0 + 0.12, 0.92, 2.98, 0.022, 0.022, 1.48, segs=8)
        mb.box(m_wall_accent, x0 - 0.02, 2.28, 2.86, x0 + 0.26, 2.58, 3.10)
        mb.box(m_sign_glow, x0 - 0.03, 2.34, 2.90, x0 + 0.27, 2.52, 3.06)
        # Impulse-buy mini rack on shopper side
        mb.box(m_endcap_panel, x1, 0.18, 4.55, x1 + 0.20, 1.12, 5.55)
        for ry in (0.42, 0.68, 0.94):
            for ki in range(4):
                km = pkg_mats[(lane_idx * 4 + ki) % len(pkg_mats)]
                mb.box(km, x1 + 0.03, ry, 4.62 + ki * 0.22, x1 + 0.18, ry + 0.16, 4.80 + ki * 0.22)
        collision_boxes.append([[x0 - 0.04, 0.0, z0 - 0.04], [x1 + 0.20, 1.55, z1 + 0.04]])

    # ------------------------------------------------------------------
    # 7. FOUR PRODUCE & ARTISAN BAKERY ISLAND TABLES (x = 15.4..22.0, z = 5.6..9.6)
    # ------------------------------------------------------------------
    produce_tables = [
        (15.4, 18.2, 5.6, 7.2, [m_apple_r, m_apple_g, m_orange, m_lemon]),
        (19.4, 22.0, 5.6, 7.2, [m_tomato, m_greens, m_banana, m_apple_g]),
        (15.4, 18.2, 8.2, 9.6, [m_bread, m_bread, m_cheese, m_bread]),
        (19.4, 22.0, 8.2, 9.6, [m_orange, m_apple_r, m_greens, m_tomato]),
    ]
    for ti, (tx0, tx1, tz0, tz1, f_mats) in enumerate(produce_tables):
        # Slatted timber island table base
        mb.box(m_wood_dark, tx0 + 0.08, 0.0, tz0 + 0.08, tx1 - 0.08, 0.72, tz1 - 0.08)
        mb.box(m_wood, tx0, 0.72, tz0, tx1, 0.86, tz1)
        # Raised crate lip around perimeter
        mb.box(m_wood_dark, tx0, 0.86, tz0, tx1, 0.96, tz0 + 0.06)
        mb.box(m_wood_dark, tx0, 0.86, tz1 - 0.06, tx1, 0.96, tz1)
        mb.box(m_wood_dark, tx0, 0.86, tz0, tx0 + 0.06, 0.96, tz1)
        mb.box(m_wood_dark, tx1 - 0.06, 0.86, tz0, tx1, 0.96, tz1)
        # Divide into 4 produce bins filled with colorful 3D fruit / loaves
        mid_x = (tx0 + tx1) * 0.5
        mid_z = (tz0 + tz1) * 0.5
        bins = [
            (tx0 + 0.10, mid_x - 0.04, tz0 + 0.10, mid_z - 0.04, f_mats[0]),
            (mid_x + 0.04, tx1 - 0.10, tz0 + 0.10, mid_z - 0.04, f_mats[1]),
            (tx0 + 0.10, mid_x - 0.04, mid_z + 0.04, tz1 - 0.10, f_mats[2]),
            (mid_x + 0.04, tx1 - 0.10, mid_z + 0.04, tz1 - 0.10, f_mats[3]),
        ]
        for bx0, bx1, bz0, bz1, fm in bins:
            # Base mound cushion
            mb.box(fm, bx0, 0.86, bz0, bx1, 0.93, bz1)
            # 3D fruit / bakery pieces heaped on top
            nx = 4 if ti != 2 else 3
            nz = 3 if ti != 2 else 2
            for ix in range(nx):
                for iz in range(nz):
                    fx = bx0 + (bx1 - bx0) * (ix + 0.5) / nx + rng.uniform(-0.02, 0.02)
                    fz = bz0 + (bz1 - bz0) * (iz + 0.5) / nz + rng.uniform(-0.02, 0.02)
                    if fm == m_bread:
                        mb.sphere(fm, fx, 0.97, fz, 0.11, 0.065, 0.075, rings=5, segs=8)
                    elif fm == m_greens:
                        mb.sphere(fm, fx, 0.97, fz, 0.095, 0.08, 0.095, rings=5, segs=8)
                    else:
                        mb.sphere(fm, fx, 0.96, fz, 0.065, 0.06, 0.065, rings=4, segs=7)
        # Center wooden chalkboard price stand
        mb.box(m_wood_dark, mid_x - 0.03, 0.86, mid_z - 0.03, mid_x + 0.03, 1.38, mid_z + 0.03)
        mb.box(m_chalkboard, mid_x - 0.28, 1.24, mid_z - 0.04, mid_x + 0.28, 1.50, mid_z + 0.04)
        collision_boxes.append([[tx0, 0.0, tz0], [tx1, 1.05, tz1]])

    # ------------------------------------------------------------------
    # 8. FOUR STOCKED MULTI-TIER DRY-GOODS GONDOLA AISLES (x = 2.9..13.7, z = 11.2..19.2)
    # ------------------------------------------------------------------
    gondola_xs = [2.9, 6.5, 10.1, 13.7]
    shelf_ys = [0.14, 0.52, 0.90, 1.28, 1.62]
    aisle_palettes = [
        [0, 1, 2, 5, 6],      # Cereals & Breakfast
        [3, 4, 5, 13, 1],     # Pasta, Sauces & Oil
        [6, 7, 12, 11, 0],    # Snacks & Beverages
        [8, 9, 5, 10, 3],     # Coffee, Tea & Household
    ]
    for gi, gx in enumerate(gondola_xs):
        x0, x1 = gx - 0.48, gx + 0.48
        z0, z1 = 11.20, 19.20
        # Center spine panel & kickplate base
        mb.box(m_steel_shelf, gx - 0.04, 0.0, z0, gx + 0.04, 1.94, z1)
        mb.box(m_steel_dark, x0, 0.0, z0, x1, 0.14, z1)
        # Light ivory/sage endcap panels + stocked promotional front endcap shelves!
        mb.box(m_endcap_panel, x0 - 0.02, 0.14, z0 - 0.05, x1 + 0.02, 1.96, z0 + 0.02)
        mb.box(m_endcap_panel, x0 - 0.02, 0.14, z1 - 0.02, x1 + 0.02, 1.96, z1 + 0.05)
        mb.box(m_wall_accent, x0 - 0.02, 1.78, z0 - 0.18, x1 + 0.02, 1.96, z0)
        mb.box(m_wall_accent, x0 - 0.02, 1.78, z1, x1 + 0.02, 1.96, z1 + 0.18)
        # Front endcap promotional shelves stocked with colorful boxes facing the main concourse
        pal_ec = aisle_palettes[gi]
        for ey in (0.28, 0.72, 1.16, 1.52):
            mb.box(m_steel_shelf, x0 + 0.02, ey, z0 - 0.18, x1 - 0.02, ey + 0.028, z0 - 0.04)
            mb.box(m_sign_red, x0 + 0.02, ey - 0.004, z0 - 0.185, x1 - 0.02, ey + 0.026, z0 - 0.175)
            for ek in range(3):
                ex0 = x0 + 0.07 + ek * 0.28
                em = pkg_mats[pal_ec[(ek + int(ey * 3)) % len(pal_ec)]]
                mb.box(em, ex0, ey + 0.028, z0 - 0.165, ex0 + 0.22, ey + 0.26, z0 - 0.055)
        # Overhead hanging aisle marker sign
        mb.box(m_chrome, gx - 0.015, 1.96, 15.18, gx + 0.015, 2.72, 15.22)
        mb.box(m_wall_accent, gx - 0.42, 2.52, 15.10, gx + 0.42, 2.86, 15.30)
        mb.box(m_sign_glow, gx - 0.34, 2.60, 15.09, gx + 0.34, 2.78, 15.31)

        pal = aisle_palettes[gi]
        for sy in shelf_ys:
            # Double-sided shelf decks + price-tag molding lip
            mb.box(m_steel_shelf, x0, sy, z0, x1, sy + 0.032, z1)
            mb.box(m_sign_red, x0 - 0.01, sy - 0.005, z0, x0 + 0.01, sy + 0.032, z1)
            mb.box(m_sign_red, x1 - 0.01, sy - 0.005, z0, x1 + 0.01, sy + 0.032, z1)

            # Stock boxes & cans along both sides of every shelf!
            for side in (-1, 1):
                z_cur = z0 + 0.12
                while z_cur < z1 - 0.28:
                    pm = pkg_mats[pal[rng.randrange(len(pal))]]
                    is_can = (gi == 1 and sy in (0.52, 0.90)) or (gi == 2 and sy == 1.28)
                    if is_can:
                        # Group of 2 cans/bottles side by side
                        rad = rng.uniform(0.042, 0.055)
                        h_item = rng.uniform(0.14, 0.24)
                        px_c = gx + side * rng.uniform(0.20, 0.34)
                        mb.cylinder(pm, px_c, sy + 0.032, z_cur + rad, rad, rad * 0.92, h_item, segs=7)
                        z_cur += rad * 2.4 + rng.uniform(0.04, 0.09)
                    else:
                        # Varied retail box / carton
                        bw = rng.uniform(0.14, 0.26)
                        bd = rng.uniform(0.16, 0.28)
                        bh = rng.uniform(0.18, 0.30)
                        if side < 0:
                            bx0_i = gx - 0.44 + rng.uniform(0.0, 0.06)
                            bx1_i = min(gx - 0.06, bx0_i + bd)
                        else:
                            bx1_i = gx + 0.44 - rng.uniform(0.0, 0.06)
                            bx0_i = max(gx + 0.06, bx1_i - bd)
                        mb.box(pm, bx0_i, sy + 0.032, z_cur, bx1_i, sy + 0.032 + bh, z_cur + bw)
                        z_cur += bw + rng.uniform(0.05, 0.11)
        collision_boxes.append([[x0 - 0.02, 0.0, z0 - 0.20], [x1 + 0.02, 1.98, z1 + 0.20]])

    # ------------------------------------------------------------------
    # 9. DELI & BAKERY GLASS DISPLAY COUNTER (Right Wall, x = 20.6..23.4, z = 11.6..18.8)
    # ------------------------------------------------------------------
    dx0, dx1 = 20.65, 21.75
    dz0, dz1 = 11.60, 18.80
    # Tiled front counter base + stainless top deck
    mb.box(m_floor_deli, dx0, 0.0, dz0, dx1, 0.90, dz1)
    mb.box(m_alum_bright, dx0 - 0.04, 0.90, dz0 - 0.04, dx1 + 0.04, 0.96, dz1 + 0.04)
    # Illuminated interior display trays (pastries, cheeses, sandwiches)
    mb.box(m_deli_glow, dx0 + 0.12, 1.44, dz0 + 0.15, dx0 + 0.24, 1.48, dz1 - 0.15)
    for tray_i in range(9):
        tz = dz0 + 0.35 + tray_i * 0.76
        mb.box(m_alum_bright, dx0 + 0.12, 0.96, tz, dx1 - 0.15, 0.99, tz + 0.62)
        item_m = [m_bread, m_cheese, m_tomato, m_greens][tray_i % 4]
        for k in range(3):
            mb.sphere(item_m, dx0 + 0.48, 1.04, tz + 0.12 + k * 0.18, 0.16, 0.055, 0.075, rings=4, segs=7)
    # Glass display sneeze-guard hood
    mb.box(m_glass, dx0 + 0.02, 0.96, dz0 + 0.04, dx0 + 0.06, 1.48, dz1 - 0.04)
    mb.box(m_glass, dx0 + 0.02, 1.46, dz0 + 0.04, dx0 + 0.56, 1.50, dz1 - 0.04)
    mb.box(m_mullion, dx0, 0.96, dz0, dx0 + 0.08, 1.52, dz0 + 0.06)
    mb.box(m_mullion, dx0, 0.96, dz1 - 0.06, dx0 + 0.08, 1.52, dz1)
    # Rear prep counter & chalkboard menu boards on right wall
    mb.box(m_steel_dark, 22.85, 0.0, dz0, 23.70, 0.92, dz1)
    mb.box(m_alum_bright, 22.82, 0.92, dz0, 23.70, 0.97, dz1)
    for mi in range(3):
        mz0 = dz0 + 0.5 + mi * 2.2
        mb.box(m_wood_dark, 23.62, 1.85, mz0, 23.72, 2.85, mz0 + 1.85)
        mb.box(m_chalkboard, 23.59, 1.91, mz0 + 0.06, 23.64, 2.79, mz0 + 1.79)
    practical_lights.append(
        {"pos": [21.2, 2.2, 15.2], "color": [1.0, 0.90, 0.72], "intensity": 10.0, "radius_m": 5.5, "kind": "deli_accent"}
    )
    collision_boxes.append([[dx0 - 0.04, 0.0, dz0 - 0.04], [23.72, 1.55, dz1 + 0.04]])

    # ------------------------------------------------------------------
    # 10. ILLUMINATED GLASS-DOOR REFRIGERATED DAIRY & BEVERAGE COOLERS (Back Wall)
    # ------------------------------------------------------------------
    cx0, cx1 = 1.80, 22.00
    cz0, cz1 = 22.45, 23.70
    # Open-front refrigerated cabinet shell (plinth, top bulkhead, back wall, side cheeks ONLY —
    # NEVER occlude the front z = cz0 glass showcase cavity!)
    mb.box(m_alum_bright, cx0 - 0.12, 0.0, cz0, cx1 + 0.12, 0.22, cz1)             # bottom kick plinth
    mb.box(m_alum_bright, cx0 - 0.12, 2.48, cz0, cx1 + 0.12, 2.68, cz1)            # top header housing
    mb.box(m_steel_shelf, cx0 - 0.12, 0.22, cz1 - 0.08, cx1 + 0.12, 2.48, cz1)     # rear insulated wall
    mb.box(m_alum_bright, cx0 - 0.12, 0.22, cz0, cx0 + 0.02, 2.48, cz1)            # left cheek
    mb.box(m_alum_bright, cx1 - 0.02, 0.22, cz0, cx1 + 0.12, 2.48, cz1)            # right cheek
    # Bright cool-white backlit interior wall & top canopy LED strip inside the open cooler showcase
    mb.box(m_cooler_glow, cx0 + 0.03, 0.24, cz1 - 0.16, cx1 - 0.03, 2.44, cz1 - 0.09)
    mb.box(m_cooler_glow, cx0 + 0.04, 2.42, cz0 + 0.08, cx1 - 0.04, 2.47, cz0 + 0.26)
    # 12 glass-door cooler bays with stocked milk jugs, juice cartons, & bottles
    nbays = 12
    bay_w = (cx1 - cx0) / nbays
    cooler_mats = [pkg_mats[10], pkg_mats[11], pkg_mats[12], pkg_mats[3], pkg_mats[9], pkg_mats[0]]
    for bi in range(nbays):
        bx0 = cx0 + bi * bay_w
        bx1 = bx0 + bay_w
        # Satin aluminum vertical door mullion + chrome vertical handle
        mb.box(m_alum_bright, bx0 - 0.03, 0.20, cz0 - 0.02, bx0 + 0.03, 2.50, cz0 + 0.08)
        mb.box(m_chrome, bx1 - 0.13, 0.95, cz0 - 0.07, bx1 - 0.09, 1.55, cz0 - 0.02)
        # Transparent cooler glass door
        mb.box(m_glass, bx0 + 0.04, 0.24, cz0, bx1 - 0.04, 2.44, cz0 + 0.03)
        # 5 interior illuminated shelves stocked with cold drinks & dairy
        for si, sy in enumerate([0.32, 0.74, 1.16, 1.58, 2.00]):
            mb.box(m_steel_shelf, bx0 + 0.05, sy, cz0 + 0.16, bx1 - 0.05, sy + 0.025, cz1 - 0.18)
            cm = cooler_mats[(bi + si) % len(cooler_mats)]
            for k in range(4):
                ix = bx0 + 0.20 + k * ((bay_w - 0.40) / 3.2)
                if (bi + si) % 2 == 0:
                    # Milk/OJ jug or carton
                    mb.box(cm, ix - 0.07, sy + 0.025, cz0 + 0.28, ix + 0.07, sy + 0.28, cz0 + 0.56)
                else:
                    # Tall beverage bottle
                    mb.cylinder(cm, ix, sy + 0.025, cz0 + 0.42, 0.048, 0.035, 0.26, segs=7)
    mb.box(m_alum_bright, cx1 - 0.03, 0.20, cz0 - 0.02, cx1 + 0.03, 2.50, cz0 + 0.08)
    # Overhead illuminated cooler department fascia sign
    mb.box(m_wall_accent, cx0 - 0.12, 2.66, cz0 - 0.06, cx1 + 0.12, 3.04, cz0 + 0.12)
    mb.box(m_sign_glow, cx0 + 2.5, 2.76, cz0 - 0.08, cx1 - 2.5, 2.92, cz0 - 0.05)
    for lx in (5.0, 11.9, 18.8):
        practical_lights.append(
            {"pos": [lx, 1.6, 22.1], "color": [0.88, 0.95, 1.0], "intensity": 9.0, "radius_m": 5.0, "kind": "cooler_glow"}
        )
    collision_boxes.append([[cx0 - 0.12, 0.0, cz0 - 0.04], [cx1 + 0.12, 2.70, cz1]])

    # Export main supermarket shell + interior GLB
    main_glb = os.path.join(out_dir, "bay-market.glb")
    main_bytes, main_sha, main_tris = mb.export_glb(main_glb, node_name="bay-market")

    # ------------------------------------------------------------------
    # 11. AUTOMATIC SLIDING GLASS ENTRANCE DOORS (door-left.glb & door-right.glb)
    # ------------------------------------------------------------------
    def build_door_leaf(filename, node_name, x0, x1):
        dmb = MeshBuilder()
        dm_frame = dmb.material("bay-door-frame-alum", base_color=[0.22, 0.24, 0.27, 1.0], roughness=0.40, metallic=0.60)
        dm_glass = dmb.material("glass-low-iron@e8f5fa", roughness=0.05, metallic=0.0, alpha_mode="BLEND")
        dm_stripe = dmb.material("bay-door-stripe-sage", base_color=[0.18, 0.42, 0.30, 1.0], roughness=0.52)
        # Perimeter aluminum stiles & rails + kickplate
        dmb.box(dm_frame, x0, 0.015, -0.035, x1, 0.22, 0.035)   # bottom kickplate
        dmb.box(dm_frame, x0, 2.34, -0.035, x1, 2.43, 0.035)    # top rail
        dmb.box(dm_frame, x0, 0.015, -0.035, x0 + 0.07, 2.43, 0.035)  # left stile
        dmb.box(dm_frame, x1 - 0.07, 0.015, -0.035, x1, 2.43, 0.035)  # right stile
        # Safety glass visibility stripe at eye/waist height
        dmb.box(dm_stripe, x0 + 0.07, 1.08, -0.018, x1 - 0.07, 1.15, 0.018)
        # Clear sliding glass pane
        dmb.box(dm_glass, x0 + 0.07, 0.22, -0.012, x1 - 0.07, 2.34, 0.012)
        glb_path = os.path.join(out_dir, filename)
        nbytes, sha, tris = dmb.export_glb(glb_path, node_name=node_name)
        prov = {
            "source": "Original procedural glTF 2.0 model generated by scripts/assets/build-supermarket-v1.py",
            "license": "MIT",
            "attribution": "Earth Online contributors.",
            "url": f"/assets/buildings/supermarket/{filename}",
            "sha256": sha,
            "bytes": nbytes,
            "triangles": tris,
            "bounds": [[round(x0, 4), 0.015, -0.035], [round(x1, 4), 2.43, 0.035]],
        }
        with open(os.path.join(out_dir, filename.replace(".glb", ".provenance.json")), "w") as f:
            json.dump(prov, f, indent=2, sort_keys=True)
            f.write("\n")
        return prov

    left_door = build_door_leaf("door-left.glb", "bay-market-door-left", 10.42, 11.99)
    right_door = build_door_leaf("door-right.glb", "bay-market-door-right", 12.01, 13.58)

    # Smart-object & navmesh metadata for eo-app/src/supermarket.rs & eo-sim::venues
    smart_objects = {
        "entrance": {
            "local": [12.0, 0.0, 0.0],
            "approach_outside_local": [12.0, 0.0, -1.5],
            "vestibule_inside_local": [12.0, 0.0, 1.5],
            "opening_width_m": 3.2,
            "trigger_radius_m": 3.6,
        },
        "cart_dispensers": [
            {"id": "cart_corral_0", "local": [15.5, 0.0, 2.9], "facing": [0.0, -1.0]},
            {"id": "basket_stand_1", "local": [17.2, 0.0, 2.9], "facing": [0.0, -1.0]},
        ],
        "shelf_browse_slots": [
            {"id": "produce_0", "zone": "produce", "local": [16.8, 0.0, 5.0], "facing": [0.0, 1.0]},
            {"id": "produce_1", "zone": "produce", "local": [20.7, 0.0, 5.0], "facing": [0.0, 1.0]},
            {"id": "produce_2", "zone": "produce", "local": [16.8, 0.0, 7.7], "facing": [0.0, 1.0]},
            {"id": "produce_3", "zone": "produce", "local": [20.7, 0.0, 7.7], "facing": [0.0, 1.0]},
            {"id": "aisle1_a", "zone": "cereal", "local": [4.1, 0.0, 13.0], "facing": [-1.0, 0.0]},
            {"id": "aisle1_b", "zone": "cereal", "local": [4.1, 0.0, 17.0], "facing": [-1.0, 0.0]},
            {"id": "aisle2_a", "zone": "pasta", "local": [5.3, 0.0, 13.5], "facing": [1.0, 0.0]},
            {"id": "aisle2_b", "zone": "pasta", "local": [5.3, 0.0, 17.5], "facing": [1.0, 0.0]},
            {"id": "aisle2_c", "zone": "pasta", "local": [7.7, 0.0, 13.0], "facing": [-1.0, 0.0]},
            {"id": "aisle2_d", "zone": "pasta", "local": [7.7, 0.0, 17.0], "facing": [-1.0, 0.0]},
            {"id": "aisle3_a", "zone": "snacks", "local": [8.9, 0.0, 13.5], "facing": [1.0, 0.0]},
            {"id": "aisle3_b", "zone": "snacks", "local": [8.9, 0.0, 17.5], "facing": [1.0, 0.0]},
            {"id": "aisle3_c", "zone": "snacks", "local": [11.3, 0.0, 13.0], "facing": [-1.0, 0.0]},
            {"id": "aisle3_d", "zone": "snacks", "local": [11.3, 0.0, 17.0], "facing": [-1.0, 0.0]},
            {"id": "aisle4_a", "zone": "coffee", "local": [12.5, 0.0, 13.5], "facing": [1.0, 0.0]},
            {"id": "aisle4_b", "zone": "coffee", "local": [12.5, 0.0, 17.5], "facing": [1.0, 0.0]},
            {"id": "deli_0", "zone": "deli", "local": [19.7, 0.0, 13.5], "facing": [1.0, 0.0]},
            {"id": "deli_1", "zone": "deli", "local": [19.7, 0.0, 16.8], "facing": [1.0, 0.0]},
            {"id": "cooler_0", "zone": "dairy", "local": [4.5, 0.0, 21.5], "facing": [0.0, 1.0]},
            {"id": "cooler_1", "zone": "dairy", "local": [9.0, 0.0, 21.5], "facing": [0.0, 1.0]},
            {"id": "cooler_2", "zone": "beverages", "local": [14.0, 0.0, 21.5], "facing": [0.0, 1.0]},
            {"id": "cooler_3", "zone": "beverages", "local": [18.5, 0.0, 21.5], "facing": [0.0, 1.0]},
        ],
        "checkout_lanes": [
            {
                "lane": 0,
                "cashier_local": [1.60, 0.0, 4.1],
                "shopper_local": [3.55, 0.0, 4.1],
                "queue_locals": [[3.55, 0.0, 5.2], [3.55, 0.0, 6.3], [3.55, 0.0, 7.4], [3.55, 0.0, 8.5]],
            },
            {
                "lane": 1,
                "cashier_local": [4.40, 0.0, 4.1],
                "shopper_local": [6.35, 0.0, 4.1],
                "queue_locals": [[6.35, 0.0, 5.2], [6.35, 0.0, 6.3], [6.35, 0.0, 7.4], [6.35, 0.0, 8.5]],
            },
            {
                "lane": 2,
                "cashier_local": [7.20, 0.0, 4.1],
                "shopper_local": [9.15, 0.0, 4.1],
                "queue_locals": [[9.15, 0.0, 5.2], [9.15, 0.0, 6.3], [9.15, 0.0, 7.4], [9.15, 0.0, 8.5]],
            },
        ],
    }

    main_prov = {
        "source": "Original procedural glTF 2.0 model generated by scripts/assets/build-supermarket-v1.py",
        "license": "MIT",
        "attribution": "Earth Online contributors. Siting from the recorded OpenStreetMap footprint 79377222 (182 2nd Street) in sf-city.json.gz.",
        "building_id": BUILDING_ID,
        "name": "Bay Market",
        "address": "182 2nd Street, San Francisco, CA",
        "url": "/assets/buildings/supermarket/bay-market.glb",
        "sha256": main_sha,
        "bytes": main_bytes,
        "triangles": main_tris,
        "footprint_m": [WIDTH_M, DEPTH_M],
        "ceiling_height_m": CEILING_H,
        "building_height_m": BUILDING_H,
        "doors": {
            "left": left_door,
            "right": right_door,
            "slide_distance_m": 1.45,
            "trigger_center_local": [12.0, 0.0, 0.0],
            "trigger_radius_m": 3.6,
        },
        "boxes": collision_boxes,
        "practical_lights": practical_lights,
        "smart_objects": smart_objects,
    }
    prov_path = os.path.join(out_dir, "bay-market.provenance.json")
    with open(prov_path, "w") as f:
        json.dump(main_prov, f, indent=2, sort_keys=True)
        f.write("\n")

    print(
        f"Built Bay Market supermarket: bay-market.glb ({main_bytes:,} B, {main_tris:,} tris, sha256={main_sha[:12]}...), "
        f"door-left ({left_door['bytes']:,} B), door-right ({right_door['bytes']:,} B), "
        f"{len(collision_boxes)} collision boxes, {len(practical_lights)} practical lights"
    )


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=DEFAULT_OUT)
    args = ap.parse_args()
    build_supermarket(args.out)


if __name__ == "__main__":
    main()
