#!/usr/bin/env python3
"""Build the v1 handheld PBR prop library for Earth Online NPCs.

Pure Python 3 standard-library deterministic GLB 2.0 generator (100% original
procedural geometry & PBR materials). Outputs under
`public/assets/props/handheld/`:
  - grocery-bag.glb         (origin = top carry grip, bag hangs y in [-0.36, 0.18])
  - shopping-basket.glb     (origin = raised handle grip, basket y in [-0.34, 0.0])
  - shopping-cart.glb       (origin = floor under handle; handle y=0.96, body +Z to 0.92m)
  - coffee-cup.glb          (origin = mid heat-sleeve grip, h=0.15m)
  - briefcase.glb           (origin = top handle grip, body y in [-0.35, 0.0])
  - umbrella.glb            (origin = handle grip, open curved canopy y in [0.62, 0.86] r=0.52m)
  - smartphone.glb          (origin = palm grip, 72x148x8mm, screen +Z)
Each GLB gets an exact SHA-256 `<name>.provenance.json`, plus a combined index
`handheld-props-v1.provenance.json`.
"""

import argparse
import hashlib
import json
import math
import os
import struct

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEFAULT_OUT = os.path.join(ROOT, "public", "assets", "props", "handheld")


def srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_rgba(h, a=1.0):
    h = h.lstrip("#")
    return [
        round(srgb_to_linear(int(h[0:2], 16) / 255.0), 5),
        round(srgb_to_linear(int(h[2:4], 16) / 255.0), 5),
        round(srgb_to_linear(int(h[4:6], 16) / 255.0), 5),
        round(a, 5),
    ]


class PropMesh:
    """Compact deterministic glTF 2.0 GLB mesh builder."""

    def __init__(self):
        self.materials = []
        self.mat_index = {}
        self.prims = {}

    def material(
        self,
        name,
        base_color,
        roughness=0.5,
        metallic=0.0,
        emissive=None,
        emissive_strength=1.0,
        double_sided=False,
    ):
        if name in self.mat_index:
            return self.mat_index[name]
        m = {
            "name": name,
            "pbrMetallicRoughness": {
                "baseColorFactor": [float(x) for x in base_color],
                "metallicFactor": float(metallic),
                "roughnessFactor": float(roughness),
            },
            "doubleSided": bool(double_sided),
        }
        if emissive is not None:
            m["emissiveFactor"] = [float(x) for x in emissive]
            if emissive_strength != 1.0:
                m["extensions"] = {
                    "KHR_materials_emissive_strength": {"emissiveStrength": float(emissive_strength)}
                }
        idx = len(self.materials)
        self.materials.append(m)
        self.mat_index[name] = idx
        self.prims[idx] = {"pos": [], "norm": [], "uv": [], "idx": []}
        return idx

    def _p(self, mat):
        return self.prims[mat]

    def tri(self, mat, p0, p1, p2, uv0=(0, 0), uv1=(1, 0), uv2=(1, 1)):
        ax, ay, az = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
        bx, by, bz = p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]
        nx, ny, nz = ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx
        L = math.sqrt(nx * nx + ny * ny + nz * nz)
        if L < 1e-10:
            return
        n = (nx / L, ny / L, nz / L)
        pr = self._p(mat)
        b = len(pr["pos"])
        pr["pos"].extend([p0, p1, p2])
        pr["norm"].extend([n, n, n])
        pr["uv"].extend([uv0, uv1, uv2])
        pr["idx"].extend([b, b + 1, b + 2])

    def quad(self, mat, p0, p1, p2, p3, uv_scale=1.0):
        ax, ay, az = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
        bx, by, bz = p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]
        nx, ny, nz = ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx
        L = math.sqrt(nx * nx + ny * ny + nz * nz)
        if L < 1e-10:
            return
        n = (nx / L, ny / L, nz / L)
        u = math.sqrt(ax * ax + ay * ay + az * az) * uv_scale
        v = math.sqrt(bx * bx + by * by + bz * bz) * uv_scale
        pr = self._p(mat)
        b = len(pr["pos"])
        pr["pos"].extend([p0, p1, p2, p3])
        pr["norm"].extend([n, n, n, n])
        pr["uv"].extend([(0.0, 0.0), (u, 0.0), (u, v), (0.0, v)])
        pr["idx"].extend([b, b + 1, b + 2, b, b + 2, b + 3])

    def box(self, mat, x0, y0, z0, x1, y1, z1):
        if x1 < x0:
            x0, x1 = x1, x0
        if y1 < y0:
            y0, y1 = y1, y0
        if z1 < z0:
            z0, z1 = z1, z0
        self.quad(mat, (x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0))
        self.quad(mat, (x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1))
        self.quad(mat, (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1))
        self.quad(mat, (x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0))
        self.quad(mat, (x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1))
        self.quad(mat, (x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0))

    def tapered_box(self, mat, bx0, bx1, bz0, bz1, tx0, tx1, tz0, tz1, y0, y1, open_top=False):
        b00, b10, b11, b01 = (bx0, y0, bz0), (bx1, y0, bz0), (bx1, y0, bz1), (bx0, y0, bz1)
        t00, t10, t11, t01 = (tx0, y1, tz0), (tx1, y1, tz0), (tx1, y1, tz1), (tx0, y1, tz1)
        self.quad(mat, b00, b10, b11, b01)  # bottom
        if not open_top:
            self.quad(mat, t01, t11, t10, t00)  # top
        self.quad(mat, b01, b11, t11, t01)  # +z
        self.quad(mat, b10, b00, t00, t10)  # -z
        self.quad(mat, b11, b10, t10, t11)  # +x
        self.quad(mat, b00, b01, t01, t00)  # -x

    def tube(self, mat, p0, p1, r0, r1=None, segs=10, caps=True):
        """Cylinder/frustum between arbitrary 3D points p0 and p1."""
        if r1 is None:
            r1 = r0
        dx, dy, dz = p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]
        L = math.sqrt(dx * dx + dy * dy + dz * dz)
        if L < 1e-7:
            return
        ax, ay, az = dx / L, dy / L, dz / L
        # Build orthonormal frame (u, v, a)
        ref = (0.0, 1.0, 0.0) if abs(ay) < 0.9 else (1.0, 0.0, 0.0)
        ux = ref[1] * az - ref[2] * ay
        uy = ref[2] * ax - ref[0] * az
        uz = ref[0] * ay - ref[1] * ax
        uL = math.sqrt(ux * ux + uy * uy + uz * uz)
        ux, uy, uz = ux / uL, uy / uL, uz / uL
        vx = ay * uz - az * uy
        vy = az * ux - ax * uz
        vz = ax * uy - ay * ux

        pr = self._p(mat)
        base = len(pr["pos"])
        for i in range(segs + 1):
            ang = 2.0 * math.pi * i / segs
            ca, sa = math.cos(ang), math.sin(ang)
            nx = ux * ca + vx * sa
            ny = uy * ca + vy * sa
            nz = uz * ca + vz * sa
            pr["pos"].append((p0[0] + r0 * nx, p0[1] + r0 * ny, p0[2] + r0 * nz))
            pr["norm"].append((nx, ny, nz))
            pr["uv"].append((i / segs, 0.0))
            pr["pos"].append((p1[0] + r1 * nx, p1[1] + r1 * ny, p1[2] + r1 * nz))
            pr["norm"].append((nx, ny, nz))
            pr["uv"].append((i / segs, 1.0))
        for i in range(segs):
            i0 = base + 2 * i
            pr["idx"].extend([i0, i0 + 2, i0 + 3, i0, i0 + 3, i0 + 1])
        if caps:
            for center, rad, sign in [(p0, r0, -1.0), (p1, r1, 1.0)]:
                if rad < 1e-6:
                    continue
                c_i = len(pr["pos"])
                n = (ax * sign, ay * sign, az * sign)
                pr["pos"].append(center)
                pr["norm"].append(n)
                pr["uv"].append((0.5, 0.5))
                rs = len(pr["pos"])
                for i in range(segs):
                    ang = 2.0 * math.pi * i / segs
                    ca, sa = math.cos(ang), math.sin(ang)
                    rx = ux * ca + vx * sa
                    ry = uy * ca + vy * sa
                    rz = uz * ca + vz * sa
                    pr["pos"].append((center[0] + rad * rx, center[1] + rad * ry, center[2] + rad * rz))
                    pr["norm"].append(n)
                    pr["uv"].append((0.5 + 0.5 * ca, 0.5 + 0.5 * sa))
                for i in range(segs):
                    j = (i + 1) % segs
                    if sign > 0:
                        pr["idx"].extend([c_i, rs + i, rs + j])
                    else:
                        pr["idx"].extend([c_i, rs + j, rs + i])

    def sphere(self, mat, cx, cy, cz, rx, ry, rz, rings=8, segs=12):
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
                enx, eny, enz = nx / max(rx, 1e-5), ny / max(ry, 1e-5), nz / max(rz, 1e-5)
                el = math.sqrt(enx * enx + eny * eny + enz * enz)
                pr["norm"].append((enx / el, eny / el, enz / el))
                pr["uv"].append((s / segs, r / rings))
        st_n = segs + 1
        for r in range(rings):
            for s in range(segs):
                a = base + r * st_n + s
                b = a + 1
                c = a + st_n
                d = c + 1
                pr["idx"].extend([a, b, d, a, d, c])

    def sweep_polyline(self, mat, pts, radius, segs=8):
        for a, b in zip(pts[:-1], pts[1:]):
            self.tube(mat, a, b, radius, radius, segs=segs, caps=True)

    def export_glb(self, path, node_name):
        bin_buf = bytearray()
        buffer_views = []
        accessors = []
        primitives = []
        total_tris = 0
        all_min = [1e9, 1e9, 1e9]
        all_max = [-1e9, -1e9, -1e9]

        def add_view(raw, target):
            while len(bin_buf) % 4 != 0:
                bin_buf.append(0)
            off = len(bin_buf)
            bin_buf.extend(raw)
            i = len(buffer_views)
            buffer_views.append({"buffer": 0, "byteOffset": off, "byteLength": len(raw), "target": target})
            return i

        for mi in range(len(self.materials)):
            pr = self.prims[mi]
            if not pr["idx"]:
                continue
            nv = len(pr["pos"])
            ni = len(pr["idx"])
            total_tris += ni // 3
            pmin = [min(p[k] for p in pr["pos"]) for k in range(3)]
            pmax = [max(p[k] for p in pr["pos"]) for k in range(3)]
            for k in range(3):
                all_min[k] = min(all_min[k], pmin[k])
                all_max[k] = max(all_max[k], pmax[k])

            pb = bytearray()
            for x, y, z in pr["pos"]:
                pb.extend(struct.pack("<fff", x, y, z))
            nb = bytearray()
            for x, y, z in pr["norm"]:
                nb.extend(struct.pack("<fff", x, y, z))
            ub = bytearray()
            for u, v in pr["uv"]:
                ub.extend(struct.pack("<ff", u, v))
            ib = bytearray()
            for iv in pr["idx"]:
                ib.extend(struct.pack("<I", iv))

            acc_p = len(accessors)
            accessors.append(
                {
                    "bufferView": add_view(pb, 34962),
                    "componentType": 5126,
                    "count": nv,
                    "type": "VEC3",
                    "min": [round(v, 6) for v in pmin],
                    "max": [round(v, 6) for v in pmax],
                }
            )
            acc_n = len(accessors)
            accessors.append({"bufferView": add_view(nb, 34962), "componentType": 5126, "count": nv, "type": "VEC3"})
            acc_u = len(accessors)
            accessors.append({"bufferView": add_view(ub, 34962), "componentType": 5126, "count": nv, "type": "VEC2"})
            acc_i = len(accessors)
            accessors.append({"bufferView": add_view(ib, 34963), "componentType": 5125, "count": ni, "type": "SCALAR"})
            primitives.append(
                {"attributes": {"POSITION": acc_p, "NORMAL": acc_n, "TEXCOORD_0": acc_u}, "indices": acc_i, "material": mi}
            )

        while len(bin_buf) % 4 != 0:
            bin_buf.append(0)
        uses_emissive = any("extensions" in m for m in self.materials)
        gltf = {
            "asset": {"version": "2.0", "generator": "earth-online/build-handheld-props-v1.py"},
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
        jb = json.dumps(gltf, separators=(",", ":"), sort_keys=True).encode("utf-8")
        while len(jb) % 4 != 0:
            jb += b" "
        total_len = 12 + 8 + len(jb) + 8 + len(bin_buf)
        out = bytearray()
        out.extend(struct.pack("<4sII", b"glTF", 2, total_len))
        out.extend(struct.pack("<I4s", len(jb), b"JSON"))
        out.extend(jb)
        out.extend(struct.pack("<I4s", len(bin_buf), b"BIN\x00"))
        out.extend(bin_buf)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(out)
        return len(out), hashlib.sha256(out).hexdigest(), total_tris, [round(v, 4) for v in all_min], [round(v, 4) for v in all_max]


def build_grocery_bag():
    m = PropMesh()
    kraft = m.material("kraft-paper", hex_rgba("c59c6c"), roughness=0.86)
    kraft_dark = m.material("kraft-crease", hex_rgba("a67e50"), roughness=0.88)
    label_green = m.material("bay-market-print", hex_rgba("1c523c"), roughness=0.72)
    bread = m.material("baguette-crust", hex_rgba("c88a3e"), roughness=0.74)
    greens = m.material("leafy-greens", hex_rgba("2e7d34"), roughness=0.64, double_sided=True)
    apple = m.material("produce-apple", hex_rgba("c82820"), roughness=0.30)
    orange = m.material("produce-orange", hex_rgba("e87b16"), roughness=0.44)
    milk = m.material("milk-carton", hex_rgba("eff2f5"), roughness=0.36)
    milk_blue = m.material("milk-cap-blue", hex_rgba("2464b0"), roughness=0.34)

    # Origin (0,0,0) at top paper handle grip; bag body hangs y in [-0.36, -0.06]
    m.tapered_box(kraft, -0.135, 0.135, -0.082, 0.082, -0.145, 0.145, -0.090, 0.090, -0.36, -0.06, open_top=True)
    # Inner bag liner walls slightly inset
    m.tapered_box(kraft_dark, -0.130, 0.130, -0.076, 0.076, -0.140, 0.140, -0.084, 0.084, -0.35, -0.065, open_top=True)
    # Bay Market green logo stripe on front/back
    m.box(label_green, -0.085, -0.24, 0.086, 0.085, -0.16, 0.091)
    m.box(label_green, -0.085, -0.24, -0.091, 0.085, -0.16, -0.086)
    # Side gusset vertical creases
    for sx in (-0.142, 0.142):
        m.box(kraft_dark, sx - 0.004, -0.35, -0.006, sx + 0.004, -0.06, 0.006)
    # Twin twisted paper loop handles arching up to grip (0, 0, 0)
    for sz in (-0.075, 0.075):
        pts = [
            (-0.062, -0.068, sz),
            (-0.056, -0.015, sz * 0.55),
            (-0.025, 0.006, sz * 0.16),
            (0.025, 0.006, sz * 0.16),
            (0.056, -0.015, sz * 0.55),
            (0.062, -0.068, sz),
        ]
        m.sweep_polyline(kraft_dark, pts, 0.0055, segs=7)

    # Golden French baguette sticking diagonally out the right side up to y=+0.17
    m.tube(bread, (0.04, -0.16, -0.01), (0.115, 0.145, 0.015), 0.036, 0.030, segs=10)
    m.sphere(bread, 0.118, 0.155, 0.016, 0.029, 0.032, 0.029, rings=6, segs=10)
    # Leafy kale / scallion fronds peeking out left side
    for ang, h_top, rx in [(-0.28, 0.115, -0.095), (-0.12, 0.135, -0.065), (0.08, 0.105, -0.045), (-0.22, 0.095, -0.110)]:
        p0 = (rx * 0.6, -0.12, 0.01)
        p1 = (rx + 0.025 * math.sin(ang), h_top, 0.025 + 0.02 * math.cos(ang))
        p2 = (rx - 0.028, h_top - 0.02, -0.015)
        m.tri(greens, p0, p1, p2)
        m.tube(greens, (rx * 0.5, -0.14, 0.0), (rx, h_top - 0.01, 0.005), 0.007, 0.004, segs=6)
    # Milk carton gabled top & fruit peeking over rim
    m.box(milk, -0.035, -0.18, -0.060, 0.035, 0.025, 0.008)
    m.box(milk_blue, -0.036, 0.022, -0.052, 0.036, 0.048, 0.000)
    m.sphere(apple, -0.075, -0.045, 0.038, 0.038, 0.036, 0.038, rings=6, segs=10)
    m.sphere(orange, 0.005, -0.042, 0.045, 0.040, 0.039, 0.040, rings=6, segs=10)
    return m, {"grip_bone": "Bip01 R Hand", "grip_offset": [0.0, 0.0, 0.0], "carry_style": "hang_from_hand"}


def build_shopping_basket():
    m = PropMesh()
    green = m.material("basket-plastic-green", hex_rgba("164a32"), roughness=0.36)
    handle_dark = m.material("basket-handle-charcoal", hex_rgba("26292e"), roughness=0.52)
    box_blue = m.material("item-pasta-blue", hex_rgba("285ca4"), roughness=0.44)
    box_gold = m.material("item-cereal-gold", hex_rgba("e0b232"), roughness=0.44)
    orange = m.material("item-orange", hex_rgba("e67a18"), roughness=0.45)
    greens = m.material("item-greens", hex_rgba("2c7a32"), roughness=0.65)

    # Origin (0,0,0) at raised twin handle grip; basket sits y in [-0.34, -0.12]
    m.tapered_box(green, -0.175, 0.175, -0.115, 0.115, -0.205, 0.205, -0.140, 0.140, -0.34, -0.125, open_top=True)
    # Thick rolled perimeter collar rim
    m.box(green, -0.215, -0.135, -0.150, 0.215, -0.112, -0.128)
    m.box(green, -0.215, -0.135, 0.128, 0.215, -0.112, 0.150)
    m.box(green, -0.215, -0.135, -0.150, -0.193, -0.112, 0.150)
    m.box(green, 0.193, -0.135, -0.150, 0.215, -0.112, 0.150)
    # Twin hinged handles meeting at grip (0, 0, 0)
    for sz in (-1, 1):
        pts = [
            (-0.145, -0.122, sz * 0.135),
            (-0.125, -0.025, sz * 0.045),
            (-0.075, 0.0, sz * 0.012),
            (0.075, 0.0, sz * 0.012),
            (0.125, -0.025, sz * 0.045),
            (0.145, -0.122, sz * 0.135),
        ]
        m.sweep_polyline(handle_dark, pts, 0.008, segs=8)
    # Stocked groceries inside basket
    m.box(box_gold, -0.155, -0.32, -0.085, -0.045, -0.10, -0.020)
    m.box(box_blue, -0.025, -0.32, -0.090, 0.095, -0.13, -0.025)
    m.sphere(orange, 0.125, -0.19, 0.045, 0.042, 0.040, 0.042, rings=6, segs=10)
    m.sphere(orange, 0.055, -0.185, 0.062, 0.040, 0.039, 0.040, rings=6, segs=10)
    m.sphere(greens, -0.085, -0.175, 0.055, 0.065, 0.052, 0.055, rings=6, segs=10)
    return m, {"grip_bone": "Bip01 R Hand", "grip_offset": [0.0, 0.0, 0.0], "carry_style": "hang_from_hand"}


def build_shopping_cart():
    m = PropMesh()
    chrome = m.material("cart-chrome", hex_rgba("d6dce2"), roughness=0.18, metallic=0.92)
    green = m.material("cart-green-plastic", hex_rgba("164a32"), roughness=0.34)
    red = m.material("cart-red-plastic", hex_rgba("c92822"), roughness=0.38)
    rubber = m.material("cart-wheel-rubber", hex_rgba("1d1f22"), roughness=0.84)
    hub = m.material("cart-wheel-hub", hex_rgba("969ca4"), roughness=0.35, metallic=0.75)

    # Origin (0,0,0) on floor centered under rear push handle; push handle at y=0.96, z=0.0;
    # cart extends forward along +Z to z=0.92 m, width x in [-0.28, +0.28]
    w_rear = 0.27
    w_front = 0.23
    z_rear = 0.04
    z_front = 0.88

    # 4 caster wheels + swivel forks
    for wx, wz in [(-0.24, 0.10), (0.24, 0.10), (-0.21, 0.80), (0.21, 0.80)]:
        # Wheel cylinder oriented with axle along X
        m.tube(rubber, (wx - 0.016, 0.055, wz), (wx + 0.016, 0.055, wz), 0.055, 0.055, segs=12)
        m.tube(hub, (wx - 0.019, 0.055, wz), (wx + 0.019, 0.055, wz), 0.025, 0.025, segs=10)
        # Fork yoke up to lower frame
        m.tube(chrome, (wx, 0.06, wz), (wx, 0.17, wz), 0.013, 0.013, segs=8)

    # Lower tubular chassis U-frame + lower shelf wire bars
    m.tube(chrome, (-0.24, 0.17, 0.08), (-0.21, 0.17, 0.84), 0.014, 0.014, segs=8)
    m.tube(chrome, (0.24, 0.17, 0.08), (0.21, 0.17, 0.84), 0.014, 0.014, segs=8)
    m.tube(chrome, (-0.21, 0.17, 0.84), (0.21, 0.17, 0.84), 0.014, 0.014, segs=8)
    m.tube(chrome, (-0.24, 0.17, 0.12), (0.24, 0.17, 0.12), 0.014, 0.014, segs=8)
    for lx in (-0.15, -0.075, 0.0, 0.075, 0.15):
        m.tube(chrome, (lx, 0.175, 0.12), (lx * 0.88, 0.175, 0.82), 0.005, 0.005, segs=6)

    # Rear angled twin uprights from lower chassis up to push handle at z=0.0, y=0.96
    for sx in (-1, 1):
        m.tube(chrome, (sx * 0.24, 0.17, 0.10), (sx * w_rear, 0.96, 0.0), 0.014, 0.013, segs=8)
        # Front diagonal basket support struts
        m.tube(chrome, (sx * 0.22, 0.17, 0.42), (sx * (w_front + 0.01), 0.50, 0.68), 0.011, 0.011, segs=8)

    # Ergonomic Bay Market forest-green plastic push handle bar at (0, 0.96, 0.0)
    m.tube(green, (-w_rear - 0.015, 0.96, 0.0), (w_rear + 0.015, 0.96, 0.0), 0.019, 0.019, segs=10)

    # Wire-grid basket (y=0.48..0.88, z=0.06..0.90)
    # Horizontal perimeter wire loops
    for yi, y in enumerate([0.48, 0.58, 0.68, 0.78, 0.88]):
        t = yi / 4.0
        wr = w_rear * (0.94 + 0.06 * t)
        wf = w_front * (0.92 + 0.08 * t)
        zf = z_front + 0.04 * t
        zr = z_rear + 0.02 * (1.0 - t)
        rad = 0.0085 if yi in (0, 4) else 0.0045
        m.tube(chrome, (-wr, y, zr), (-wf, y, zf), rad, rad, segs=6)
        m.tube(chrome, (wr, y, zr), (wf, y, zf), rad, rad, segs=6)
        m.tube(chrome, (-wf, y, zf), (wf, y, zf), rad, rad, segs=6)
        m.tube(chrome, (-wr, y, zr), (wr, y, zr), rad, rad, segs=6)

    # Vertical side wire ribs + basket floor grid
    for k in range(7):
        f = k / 6.0
        x_bot = (w_rear * 0.94) * (1 - f) + (w_front * 0.92) * f
        x_top = w_rear * (1 - f) + w_front * f
        z_bot = (z_rear + 0.02) * (1 - f) + z_front * f
        z_top = z_rear * (1 - f) + (z_front + 0.04) * f
        for sx in (-1, 1):
            m.tube(chrome, (sx * x_bot, 0.48, z_bot), (sx * x_top, 0.88, z_top), 0.0042, 0.0042, segs=6)
        # Floor transverse bar
        m.tube(chrome, (-x_bot, 0.48, z_bot), (x_bot, 0.48, z_bot), 0.0045, 0.0045, segs=6)
    for kx in (-0.16, -0.08, 0.0, 0.08, 0.16):
        m.tube(chrome, (kx, 0.48, z_rear + 0.02), (kx * 0.86, 0.48, z_front), 0.0045, 0.0045, segs=6)
        # Front vertical ribs
        m.tube(chrome, (kx * 0.86, 0.48, z_front), (kx * 0.92, 0.88, z_front + 0.04), 0.0042, 0.0042, segs=6)

    # Red plastic child-seat flap & Bay Market forest-green front corner bumpers
    m.box(red, -0.23, 0.64, 0.09, 0.23, 0.665, 0.27)
    m.box(red, -0.23, 0.665, 0.24, 0.23, 0.85, 0.27)
    for sx in (-1, 1):
        m.box(green, sx * w_front - 0.02, 0.845, z_front + 0.01, sx * w_front + 0.02, 0.895, z_front + 0.06)
    return m, {
        "grip_bone": "root_push",
        "grip_offset": [0.0, 0.0, 0.55],
        "handle_local": [0.0, 0.96, 0.0],
        "carry_style": "push_cart",
    }


def build_coffee_cup():
    m = PropMesh()
    cup = m.material("cup-paper-cream", hex_rgba("f0ece2"), roughness=0.72)
    sleeve = m.material("cup-kraft-sleeve", hex_rgba("b68858"), roughness=0.88)
    lid = m.material("cup-lid-white", hex_rgba("f6f5f2"), roughness=0.32)

    # Origin (0,0,0) at mid-sleeve grip; cup spans y in [-0.072, +0.078]
    m.tube(cup, (0.0, -0.072, 0.0), (0.0, 0.056, 0.0), 0.029, 0.043, segs=18)
    # Corrugated kraft heat sleeve around hand grip
    m.tube(sleeve, (0.0, -0.026, 0.0), (0.0, 0.028, 0.0), 0.0355, 0.0415, segs=18, caps=False)
    for ry in (-0.016, 0.0, 0.016):
        r_ring = 0.0358 + (ry + 0.026) / 0.054 * 0.006 + 0.0008
        m.tube(sleeve, (0.0, ry - 0.003, 0.0), (0.0, ry + 0.003, 0.0), r_ring, r_ring, segs=18, caps=False)
    # Snap-on domed sip lid + raised spout rim
    m.tube(lid, (0.0, 0.053, 0.0), (0.0, 0.063, 0.0), 0.0455, 0.0455, segs=18)
    m.tube(lid, (0.0, 0.063, 0.0), (0.0, 0.075, 0.0), 0.0435, 0.0385, segs=18)
    m.box(lid, -0.009, 0.072, 0.026, 0.009, 0.081, 0.040)
    return m, {"grip_bone": "Bip01 R Hand", "grip_offset": [0.0, 0.0, 0.0], "carry_style": "cup_hold"}


def build_briefcase():
    m = PropMesh()
    leather = m.material("briefcase-leather", hex_rgba("3c281c"), roughness=0.46)
    trim = m.material("briefcase-trim", hex_rgba("2a1b12"), roughness=0.52)
    brass = m.material("briefcase-brass", hex_rgba("c9a452"), roughness=0.26, metallic=0.90)

    # Origin (0,0,0) at top handle grip; body hangs y in [-0.35, -0.05], length along Z
    m.box(leather, -0.048, -0.35, -0.21, 0.048, -0.05, 0.21)
    # Stitched front flap overlap & bottom protective bumper feet
    m.box(trim, -0.052, -0.20, -0.212, 0.052, -0.048, 0.212)
    for fz in (-0.16, 0.16):
        m.box(brass, -0.035, -0.356, fz - 0.015, 0.035, -0.348, fz + 0.015)
    # Twin brass clasp buckles on front/back faces
    for cz in (-0.105, 0.105):
        m.box(brass, 0.046, -0.215, cz - 0.018, 0.057, -0.172, cz + 0.018)
        m.box(brass, -0.057, -0.215, cz - 0.018, -0.046, -0.172, cz + 0.018)
    # Handle brackets + arched leather grip meeting (0, 0, 0)
    for hz in (-0.072, 0.072):
        m.box(brass, -0.016, -0.052, hz - 0.012, 0.016, -0.032, hz + 0.012)
    pts = [
        (0.0, -0.036, -0.072),
        (0.0, -0.004, -0.056),
        (0.0, 0.004, -0.032),
        (0.0, 0.004, 0.032),
        (0.0, -0.004, 0.056),
        (0.0, -0.036, 0.072),
    ]
    m.sweep_polyline(trim, pts, 0.011, segs=8)
    return m, {"grip_bone": "Bip01 R Hand", "grip_offset": [0.0, 0.0, 0.0], "carry_style": "hang_from_hand"}


def build_umbrella():
    m = PropMesh()
    canopy_a = m.material("umbrella-navy", hex_rgba("1d2b44"), roughness=0.58, double_sided=True)
    canopy_b = m.material("umbrella-slate", hex_rgba("263652"), roughness=0.58, double_sided=True)
    steel = m.material("umbrella-shaft-steel", hex_rgba("b4bcc6"), roughness=0.25, metallic=0.88)
    wood = m.material("umbrella-handle-walnut", hex_rgba("5e3a20"), roughness=0.40)

    # Origin (0,0,0) at hand grip on shaft just above curved J-hook; shaft rises to y=0.91
    m.tube(steel, (0.0, -0.02, 0.0), (0.0, 0.91, 0.0), 0.0065, 0.0055, segs=10)
    # Tip ferrule at top
    m.tube(steel, (0.0, 0.86, 0.0), (0.0, 0.925, 0.0), 0.009, 0.003, segs=8)
    # Curved wooden J-hook handle below grip
    hook = [
        (0.0, 0.035, 0.0),
        (0.0, -0.065, 0.0),
        (0.0, -0.105, -0.015),
        (0.0, -0.125, -0.048),
        (0.0, -0.105, -0.082),
        (0.0, -0.072, -0.090),
    ]
    m.sweep_polyline(wood, hook, 0.0125, segs=9)

    # Open 8-gore curved dome canopy (r = 0.52m, apex y = 0.86m, edge tips y = 0.62m)
    gores = 8
    rings = 5
    r_max = 0.52
    y_apex = 0.86
    y_drop = 0.24
    # Runner collar & stretcher struts
    m.tube(steel, (0.0, 0.57, 0.0), (0.0, 0.61, 0.0), 0.013, 0.013, segs=10)

    def dome_pt(ring_i, angle):
        t = ring_i / rings
        r = r_max * t
        y = y_apex - y_drop * (t ** 1.85)
        return (r * math.cos(angle), y, r * math.sin(angle))

    for g in range(gores):
        a0 = 2.0 * math.pi * g / gores
        a1 = 2.0 * math.pi * (g + 1) / gores
        cm = canopy_a if g % 2 == 0 else canopy_b
        # Rib along a0 + internal stretcher
        prev = dome_pt(0, a0)
        for ri in range(1, rings + 1):
            cur = dome_pt(ri, a0)
            m.tube(steel, prev, cur, 0.0028, 0.0025, segs=5, caps=False)
            prev = cur
        mid_rib = dome_pt(3, a0)
        m.tube(steel, (0.0, 0.59, 0.0), mid_rib, 0.0028, 0.0028, segs=5, caps=False)
        # Canopy fabric panels between a0 and a1
        for ri in range(rings):
            p00 = dome_pt(ri, a0)
            p01 = dome_pt(ri, a1)
            p10 = dome_pt(ri + 1, a0)
            p11 = dome_pt(ri + 1, a1)
            if ri == 0:
                m.tri(cm, p00, p11, p10)
            else:
                m.quad(cm, p00, p01, p11, p10)
    return m, {"grip_bone": "Bip01 R Hand", "grip_offset": [0.0, 0.0, 0.0], "carry_style": "umbrella_upright"}


def build_smartphone():
    m = PropMesh()
    frame = m.material("phone-titanium-frame", hex_rgba("343840"), roughness=0.28, metallic=0.88)
    back = m.material("phone-back-glass", hex_rgba("20242a"), roughness=0.30, metallic=0.10)
    screen = m.material(
        "phone-oled-screen",
        base_color=[0.015, 0.018, 0.024, 1.0],
        roughness=0.05,
        emissive=[0.05, 0.08, 0.13],
        emissive_strength=0.6,
    )
    lens = m.material("phone-camera-lens", hex_rgba("111418"), roughness=0.08, metallic=0.40)

    # 72 x 148 x 8 mm, origin at lower-mid grip, screen facing +Z
    hw, hh, hd = 0.036, 0.074, 0.004
    m.box(frame, -hw, -hh, -hd, hw, hh, hd)
    m.box(screen, -hw + 0.0025, -hh + 0.003, hd - 0.0005, hw - 0.0025, hh - 0.003, hd + 0.0006)
    m.box(back, -hw + 0.002, -hh + 0.002, -hd - 0.0004, hw - 0.002, hh - 0.002, -hd + 0.0005)
    # Rear triple-lens camera island
    m.box(frame, -hw + 0.005, hh - 0.034, -hd - 0.0025, -hw + 0.033, hh - 0.005, -hd)
    for lx, ly in [(-hw + 0.013, hh - 0.013), (-hw + 0.013, hh - 0.026), (-hw + 0.025, hh - 0.0195)]:
        m.tube(lens, (lx, ly, -hd - 0.0024), (lx, ly, -hd - 0.0038), 0.0052, 0.0052, segs=10)
    return m, {"grip_bone": "Bip01 R Hand", "grip_offset": [0.0, 0.0, 0.0], "carry_style": "phone_palm"}


PROPS = [
    ("grocery-bag", build_grocery_bag),
    ("shopping-basket", build_shopping_basket),
    ("shopping-cart", build_shopping_cart),
    ("coffee-cup", build_coffee_cup),
    ("briefcase", build_briefcase),
    ("umbrella", build_umbrella),
    ("smartphone", build_smartphone),
]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument(
        "--procedural-smartphone",
        action="store_true",
        help="Rebuild smartphone.glb with the procedural fallback instead of preserving the Blender asset.",
    )
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)

    index = {
        "source": "Original procedural glTF 2.0 models generated by scripts/assets/build-handheld-props-v1.py",
        "license": "MIT",
        "attribution": "Earth Online contributors.",
        "props": {},
    }
    for name, fn in PROPS:
        glb_name = f"{name}.glb"
        glb_path = os.path.join(args.out, glb_name)
        prov_path = os.path.join(args.out, f"{name}.provenance.json")
        if name == "smartphone" and not args.procedural_smartphone and os.path.isfile(glb_path) and os.path.isfile(prov_path):
            with open(prov_path, "r") as f:
                prov = json.load(f)
            if "build-smartphone-blender.py" in prov.get("source", ""):
                index["props"][name] = prov
                print(f"  {glb_name:22s}: preserved Blender asset ({prov['bytes']:,d} B, {prov['triangles']:,d} tris)")
                continue
        mesh, grip = fn()
        nbytes, sha, tris, bmin, bmax = mesh.export_glb(glb_path, node_name=name)
        prov = {
            "source": "Original procedural glTF 2.0 model generated by scripts/assets/build-handheld-props-v1.py",
            "license": "MIT",
            "attribution": "Earth Online contributors.",
            "name": name,
            "url": f"/assets/props/handheld/{glb_name}",
            "sha256": sha,
            "bytes": nbytes,
            "triangles": tris,
            "bounds": {"min": bmin, "max": bmax},
            "grip": grip,
        }
        with open(prov_path, "w") as f:
            json.dump(prov, f, indent=2, sort_keys=True)
            f.write("\n")
        index["props"][name] = prov
        print(f"  {glb_name:22s}: {nbytes:7,d} B, {tris:5,d} tris, sha256={sha[:12]}... bounds={bmin}..{bmax}")

    with open(os.path.join(args.out, "handheld-props-v1.provenance.json"), "w") as f:
        json.dump(index, f, indent=2, sort_keys=True)
        f.write("\n")


if __name__ == "__main__":
    main()
