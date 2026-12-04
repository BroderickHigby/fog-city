"""Build the original city commuter bicycle at three detail levels, in metres.

    blender -b --factory-startup --python scripts/assets/build-commuter-bicycle.py
    blender -b --factory-startup --python scripts/assets/build-commuter-bicycle.py -- --blend /tmp/commuter.blend --render /tmp/commuter.png

Authoring points use the shipped frame throughout: +X left, +Y up, +Z forward.
Only the frame and matching fork blades take the instance paint.
"""

import argparse
import hashlib
import json
import math
from pathlib import Path
import struct
import sys

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
TAU = 2 * math.pi
RADIUS = 0.349
CRANK_LENGTH = 0.170
ANCHORS = {
    'saddle': [0, 0.945, -0.245],
    'gripLeft': [0.265, 1.025, 0.245],
    'gripRight': [-0.265, 1.025, 0.245],
    'frontAxle': [0, RADIUS, 0.55],
    'rearAxle': [0, RADIUS, -0.53],
    'crank': [0, 0.282, -0.103],
    'pedalLeft': [0.140, 0.282, 0.067],
    'pedalRight': [-0.140, 0.282, -0.273],
    'steerLower': [0, 0.744, 0.377],
    'steerUpper': [0, 0.893, 0.328],
}
PALETTE = {'teal': '#187d7b', 'red': '#b7463d', 'blue': '#315eae', 'ivory': '#d6ceae', 'gold': '#ce9237'}
# Base sRGB, metallic, roughness.
FINISHES = {
    'VehiclePaint': (PALETTE['teal'], 0.30, 0.30),
    'VehicleTyre': ('#292b2d', 0.0, 0.87),
    'GumSidewall': ('#a28057', 0.0, 0.75),
    'SidewallStripe': ('#dad3b9', 0.08, 0.48),
    'VehicleAlloy': ('#a1a8ac', 0.81, 0.33),
    'VehicleAlloyDark': ('#495154', 0.72, 0.31),
    'VehicleBrakeDisc': ('#a8afb2', 0.87, 0.29),
    'VehicleTrimBlack': ('#33393c', 0.17, 0.51),
    'VehicleSeatFabric': ('#303136', 0.0, 0.68),
    'GripRubber': ('#414446', 0.0, 0.84),
    'RackEnamel': ('#42494c', 0.55, 0.39),
    'Mudguard': ('#586468', 0.52, 0.36),
    'ChainSteel': ('#76776f', 0.78, 0.39),
    'AmberReflector': ('#e39a2d', 0.14, 0.25),
    'RedReflector': ('#be352f', 0.13, 0.26),
    'LampLens': ('#e3e4d6', 0.12, 0.20),
}


def linear(hex_color):
    srgb = [int(hex_color[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in srgb) + (1,)


def blender(point):
    x, y, z = point
    return x, -z, y


def v(point):
    return Vector(point)


class Part:
    """One named rigid part. Each mesh is built in the coordinates of its pivot."""

    def __init__(self, name, parent, origin, materials):
        self.name, self.parent, self.origin = name, parent, v(origin)
        self.materials = materials
        self.vertices, self.faces, self.styles = [], [], []

    def ring(self, points):
        offset = len(self.vertices)
        self.vertices.extend(blender(v(p) - self.origin) for p in points)
        return list(range(offset, len(self.vertices)))

    def face(self, indices, mat, smooth=True):
        self.faces.append(tuple(indices))
        self.styles.append((mat, smooth))

    def bridge(self, a, b, mat, smooth=True):
        for i in range(len(a)):
            j = (i + 1) % len(a)
            self.face((a[i], a[j], b[j], b[i]), mat, smooth)

    def sweep(self, points, radii, mat, sides, squash=1.0, caps=True):
        """Tube with transported section axes, including tapered stays and fork blades."""
        points = [v(p) for p in points]
        if isinstance(radii, (float, int)):
            radii = [radii] * len(points)
        unit = [((b - a).normalized()) for a, b in zip(points, points[1:])]
        dirs = [unit[0]] + [(a + b).normalized() for a, b in zip(unit, unit[1:])] + [unit[-1]]
        normal = v((1, 0, 0)) if abs(dirs[0].x) < 0.85 else v((0, 1, 0))
        rings = []
        for p, d, r in zip(points, dirs, radii):
            normal = (normal - d * normal.dot(d)).normalized()
            tangent = d.cross(normal)
            rings.append(
                self.ring(
                    p + r * (normal * math.cos(i * TAU / sides) + tangent * (squash * math.sin(i * TAU / sides)))
                    for i in range(sides)
                )
            )
        for a, b in zip(rings, rings[1:]):
            self.bridge(a, b, mat)
        if caps:
            self.face(rings[0][::-1], mat, False)
            self.face(rings[-1], mat, False)

    def box(self, center, size, mat):
        x, y, z = center
        a, b, c = (s * 0.5 for s in size)
        pts = [
            (x + dx * a, y + dy * b, z + dz * c)
            for dx, dy, dz in (
                (-1, -1, -1),
                (1, -1, -1),
                (1, 1, -1),
                (-1, 1, -1),
                (-1, -1, 1),
                (1, -1, 1),
                (1, 1, 1),
                (-1, 1, 1),
            )
        ]
        ids = self.ring(pts)
        for face in ((3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
            self.face([ids[i] for i in face], mat, False)

    def lathe_x(self, center, profile, sides, materials, toothed=0):
        """An axle section revolved about X. Radius may alternate to form sprocket teeth."""
        x, y, z = center
        rings = []
        outer = max(radius for _, radius in profile)
        for dx, radius in profile:
            ring = []
            for i in range(sides):
                r = radius - toothed if radius == outer and i % 4 in (0, 3) else radius
                ring.append((x + dx, y + math.cos(i * TAU / sides) * r, z + math.sin(i * TAU / sides) * r))
            rings.append(self.ring(ring))
        for i, a in enumerate(rings):
            b = rings[(i + 1) % len(rings)]
            # Profile travels clockwise in (X,r) from the left inboard face.
            for j in range(sides):
                k = (j + 1) % sides
                self.face((a[j], a[k], b[k], b[j]), materials[i] if not isinstance(materials, str) else materials)

    def finish(self):
        data = bpy.data.meshes.new(self.name)
        data.from_pydata(self.vertices, [], self.faces)
        used = list(dict.fromkeys(m for m, _ in self.styles))
        for name in used:
            data.materials.append(self.materials[name])
        slots = {name: i for i, name in enumerate(used)}
        for p, (mat, smooth) in zip(data.polygons, self.styles):
            p.material_index = slots[mat]
            p.use_smooth = smooth
        data.update()
        obj = bpy.data.objects.new(self.name, data)
        bpy.context.collection.objects.link(obj)
        obj.parent = self.parent
        return obj


class Bicycle:
    def __init__(self, lod):
        self.lod = lod
        self.radial = (16, 8, 4)[lod]
        self.wheel_sides = (72, 32, 20)[lod]
        self.materials, self.parts, self.origins = {}, [], {}
        for name, (color, metal, rough) in FINISHES.items():
            mat = bpy.data.materials.new(name)
            mat.diffuse_color = linear(color)
            mat.use_nodes = True
            bsdf = mat.node_tree.nodes.get('Principled BSDF')
            bsdf.inputs['Base Color'].default_value = mat.diffuse_color
            bsdf.inputs['Metallic'].default_value = metal
            bsdf.inputs['Roughness'].default_value = rough
            self.materials[name] = mat
        self.root = self.marker('Commuter', (0, 0, 0), None)

    def marker(self, name, point, parent):
        obj = bpy.data.objects.new(name, None)
        bpy.context.collection.objects.link(obj)
        obj.empty_display_size = 0.035
        obj.parent = parent
        self.origins[name] = v(point)
        obj.location = blender(v(point) - self.origins[parent.name]) if parent else blender(point)
        return obj

    def part(self, name, parent=None):
        parent = parent or self.root
        block = Part(name, parent, self.origins[parent.name], self.materials)
        self.parts.append(block)
        return block

    def finish(self):
        for part in self.parts:
            if part.faces:
                part.finish()
        bpy.context.view_layer.update()


def wheel(bike, front):
    end = 'Front' if front else 'Rear'
    suffix = 'FL' if front else 'RL'
    center = ANCHORS['frontAxle' if front else 'rearAxle']
    x, y, z = center
    axle = bike.marker('Wheel_' + suffix, center, bike.root)
    spin = bike.marker('Wheel_' + suffix + '_Spin', center, axle)
    wheel = bike.part(end + ' tyre, sidewalls and alloy rim', spin)
    sides = bike.wheel_sides
    # Fitted section of a 700c urban tyre; the bead seats inside the hooked rim wall.
    tyre = [
        (-0.012, 0.310),
        (-0.019, 0.317),
        (-0.020, 0.325),
        (-0.017, 0.337),
        (-0.009, 0.346),
        (0, 0.349),
        (0.009, 0.346),
        (0.017, 0.337),
        (0.020, 0.325),
        (0.019, 0.317),
        (0.012, 0.310),
    ]
    tyre_mats = [
        'GumSidewall',
        'SidewallStripe',
        'GumSidewall',
        'VehicleTyre',
        'VehicleTyre',
        'VehicleTyre',
        'VehicleTyre',
        'GumSidewall',
        'SidewallStripe',
        'GumSidewall',
        'VehicleTyre',
    ]
    if bike.lod == 1:
        tyre = [tyre[i] for i in (0, 2, 4, 5, 6, 8, 10)]
        tyre_mats = [
            'GumSidewall',
            'VehicleTyre',
            'VehicleTyre',
            'VehicleTyre',
            'VehicleTyre',
            'GumSidewall',
            'VehicleTyre',
        ]
    wheel.lathe_x(center, tyre, sides, tyre_mats)
    rim = [
        (-0.013, 0.290),
        (-0.013, 0.305),
        (-0.015, 0.314),
        (-0.012, 0.316),
        (0.012, 0.316),
        (0.015, 0.314),
        (0.013, 0.305),
        (0.013, 0.290),
        (0, 0.284),
    ]
    if bike.lod == 1:
        wheel.lathe_x(
            center,
            [rim[i] for i in (0, 2, 5, 7)],
            sides,
            ['VehicleAlloy', 'VehicleAlloyDark', 'VehicleAlloy', 'VehicleAlloyDark'],
        )
    else:
        wheel.lathe_x(
            center,
            rim,
            sides,
            [
                'VehicleAlloyDark',
                'VehicleAlloy',
                'VehicleAlloy',
                'VehicleAlloyDark',
                'VehicleAlloy',
                'VehicleAlloy',
                'VehicleAlloyDark',
                'VehicleAlloyDark',
                'VehicleAlloyDark',
            ],
        )
    hubs = bike.part(end + ' hub, crossed tension spokes and valve', spin)
    half = 0.049 if front else 0.064
    hubs.lathe_x(
        center,
        [
            (-half, 0.007),
            (-half, 0.013),
            (-0.034, 0.014),
            (-0.031, 0.026),
            (-0.028, 0.027),
            (-0.024, 0.013),
            (0.024, 0.013),
            (0.028, 0.027),
            (0.031, 0.026),
            (0.034, 0.014),
            (half, 0.013),
            (half, 0.007),
        ],
        bike.radial,
        'VehicleAlloy',
    )
    n = (32, 20, 12)[bike.lod]
    for i in range(n):
        side = 1 if i % 2 == 0 else -1
        a = (i + 0.5) * TAU / n
        h = a + (1 if i % 4 < 2 else -1) * 3 * TAU / n
        inner = (0.029 * side, y + 0.023 * math.cos(h), z + 0.023 * math.sin(h))
        outer = (0.006 * side, y + 0.293 * math.cos(a), z + 0.293 * math.sin(a))
        hubs.sweep([inner, outer], (0.0011, 0.0015, 0.0025)[bike.lod], 'VehicleAlloy', (5, 4, 3)[bike.lod])
    if bike.lod == 0:
        a = 0.58
        hubs.sweep(
            [(0, y + r * math.cos(a), z + r * math.sin(a)) for r in (0.257, 0.289)], 0.0032, 'VehicleAlloy', 8
        )
        hubs.sweep(
            [(0, y + r * math.cos(a), z + r * math.sin(a)) for r in (0.250, 0.263)], 0.0043, 'VehicleTrimBlack', 8
        )
    disc = bike.part(end + ' brake rotor and carrier', spin)
    rotor_center = (0.043, y, z)
    disc.lathe_x(
        rotor_center,
        [(-0.0016, 0.062), (-0.0016, 0.080), (0.0016, 0.080), (0.0016, 0.062)],
        (40, 24, 16)[bike.lod],
        'VehicleBrakeDisc',
    )
    for i in range((6, 6, 4)[bike.lod]):
        angle = i * TAU / (6, 6, 4)[bike.lod]
        points = [
            (0.043, y + r * math.cos(angle + turn), z + r * math.sin(angle + turn))
            for r, turn in ((0.015, 0), (0.046, 0.34), (0.064, 0.42))
        ]
        disc.sweep(points, 0.0042, 'VehicleBrakeDisc', 5)
    brake = bike.part(end + ' mechanical brake caliper', axle)
    brake.sweep(
        [(0.043, y + 0.061, z - 0.019), (0.044, y + 0.069, z - 0.042), (0.043, y + 0.061, z - 0.055)],
        [0.014, 0.015, 0.011],
        'VehicleTrimBlack',
        8,
    )
    if bike.lod == 0:
        reflect = bike.part(end + ' spoke reflector clips', spin)
        a = 0.85 if front else 2.55
        p = (0, y + 0.238 * math.cos(a), z + 0.238 * math.sin(a))
        reflect.sweep(
            [(0, p[1] - d * math.sin(a), p[2] + d * math.cos(a)) for d in (-0.032, 0.032)],
            0.0075,
            'AmberReflector',
            6,
        )
    return axle, spin


def frame_and_controls(bike, fork):
    tube = bike.part('Butted frame tubes and rear triangle')
    bb = ANCHORS['crank']
    seat = (0, 0.769, -0.246)
    head = ANCHORS['steerUpper']
    low = ANCHORS['steerLower']
    sides = bike.radial
    tube.sweep([bb, (0.0, 0.46, -0.154), seat], [0.018, 0.018, 0.016], 'VehiclePaint', sides)
    tube.sweep(
        [bb, (0.0, 0.395, 0.012), (0.0, 0.640, 0.264), low],
        [0.023, 0.026, 0.026, 0.024],
        'VehiclePaint',
        sides,
        1.22,
    )
    tube.sweep(
        [(0, 0.739, -0.237), (0, 0.752, -0.18), (0, 0.835, 0.216), (0, 0.848, 0.344)],
        [0.016, 0.018, 0.018, 0.021],
        'VehiclePaint',
        sides,
        0.94,
    )
    tube.sweep([low, head], [0.026, 0.025], 'VehiclePaint', sides)
    for s in (-1, 1):
        tube.sweep(
            [
                (s * 0.036, 0.282, -0.104),
                (s * 0.064, 0.302, -0.252),
                (s * 0.065, 0.335, -0.484),
                (s * 0.065, 0.349, -0.53),
            ],
            [0.012, 0.012, 0.009, 0.012],
            'VehiclePaint',
            max(6, sides - 2),
            0.86,
        )
        tube.sweep(
            [
                (s * 0.012, 0.735, -0.235),
                (s * 0.026, 0.706, -0.261),
                (s * 0.064, 0.368, -0.517),
                (s * 0.065, 0.348, -0.53),
            ],
            [0.011, 0.010, 0.0075, 0.0085],
            'VehiclePaint',
            max(6, sides - 2),
        )
    tube.sweep([(-0.039, bb[1], bb[2]), (0.039, bb[1], bb[2])], 0.023, 'VehiclePaint', sides)
    tube.sweep([(0, 0.766, -0.244), (0, 0.787, -0.251)], 0.0185, 'VehicleAlloyDark', sides)
    # The seatpost leans back with the frame; the rail cradle projects forward.
    tube.sweep([(0, 0.781, -0.250), (0, 0.881, -0.279)], 0.0136, 'VehicleAlloy', sides)
    forklegs = bike.part('Bowed fork blades, dropout and crown', fork)
    forklegs.sweep([(-0.041, 0.733, 0.382), (0, 0.748, 0.376), (0.041, 0.733, 0.382)], 0.019, 'VehiclePaint', sides)
    for s in (-1, 1):
        forklegs.sweep(
            [
                (s * 0.038, 0.736, 0.384),
                (s * 0.046, 0.674, 0.403),
                (s * 0.051, 0.501, 0.458),
                (s * 0.051, 0.397, 0.495),
                (s * 0.051, 0.349, 0.55),
            ],
            [0.017, 0.016, 0.013, 0.010, 0.009],
            'VehiclePaint',
            sides,
            1.22,
        )
        for xx, yy, zz, parent in [(s * 0.051, 0.349, 0.55, forklegs), (s * 0.065, 0.349, -0.53, tube)]:
            parent.sweep([(xx - 0.006, yy, zz), (xx + 0.006, yy, zz)], 0.0145, 'VehicleAlloyDark', sides)
    bar = bike.part('Headset, stem, swept handlebar and clamp', fork)
    for bottom, top, radius, mat in [
        ((0, 0.723, 0.384), (0, 0.746, 0.377), 0.026, 'VehicleAlloyDark'),
        ((0, 0.888, 0.330), (0, 0.907, 0.324), 0.025, 'VehicleAlloyDark'),
        ((0, 0.902, 0.325), (0, 0.949, 0.309), 0.015, 'VehicleAlloy'),
        ((0, 0.926, 0.318), (0, 0.952, 0.309), 0.021, 'VehicleTrimBlack'),
        ((0, 0.943, 0.311), (0, 0.974, 0.356), 0.016, 'VehicleAlloyDark'),
    ]:
        bar.sweep([bottom, top], radius, mat, sides)
    bar.sweep([(-0.025, 0.974, 0.356), (0.025, 0.974, 0.356)], 0.020, 'VehicleTrimBlack', sides)
    for s in (-1, 1):
        bar.sweep(
            [
                (0, 0.974, 0.356),
                (s * 0.066, 0.976, 0.35),
                (s * 0.126, 0.999, 0.325),
                (s * 0.182, 1.014, 0.285),
                (s * 0.222, 1.021, 0.259),
                (s * 0.325, 1.029, 0.233),
            ],
            [0.016, 0.014, 0.012, 0.0105, 0.011, 0.011],
            'VehicleAlloy',
            sides,
        )
        grip = bike.marker('Grip_' + ('L' if s > 0 else 'R'), (s * 0.265, 1.025, 0.245), fork)
        hand = bike.part(('Left' if s > 0 else 'Right') + ' ergonomic grip and brake lever', grip)
        hand.sweep(
            [
                (s * 0.210, 1.019, 0.264),
                (s * 0.224, 1.022, 0.258),
                (s * 0.287, 1.026, 0.241),
                (s * 0.321, 1.029, 0.232),
            ],
            [0.015, 0.018, 0.0195, 0.015],
            'GripRubber',
            sides,
            0.88,
        )
        for x in (0.214, 0.310) if bike.lod == 0 else (0.214,):
            yy = 1.019 + (x - 0.210) * 0.088
            zz = 0.264 - (x - 0.210) * 0.289
            hand.sweep(
                [(s * (x - 0.003), yy, zz + 0.001), (s * (x + 0.003), yy, zz - 0.001)],
                0.018,
                'VehicleAlloyDark',
                sides,
            )
        hand.sweep(
            [(s * 0.192, 1.014, 0.279), (s * 0.196, 1.000, 0.304), (s * 0.208, 0.992, 0.319)],
            [0.017, 0.013, 0.009],
            'VehicleTrimBlack',
            max(6, sides - 2),
        )
        hand.sweep(
            [
                (s * 0.204, 0.994, 0.319),
                (s * 0.229, 0.982, 0.329),
                (s * 0.265, 0.972, 0.325),
                (s * 0.276, 0.970, 0.321),
            ],
            [0.0073, 0.0064, 0.0052, 0.0045],
            'VehicleAlloy',
            max(5, sides - 4),
        )
    if bike.lod <= 1:
        cables = bike.part('Brake and shifter cable loops', fork)
        paths = [
            [
                (0.195, 0.992, 0.315),
                (0.138, 0.970, 0.347),
                (0.068, 0.899, 0.398),
                (-0.016, 0.833, 0.432),
                (-0.073, 0.795, 0.402),
                (-0.073, 0.770, 0.363),
            ],
            [
                (-0.193, 0.994, 0.315),
                (-0.130, 0.969, 0.352),
                (-0.051, 0.891, 0.411),
                (0.038, 0.810, 0.436),
                (0.070, 0.775, 0.392),
                (0.047, 0.738, 0.373),
            ],
            [(0.05, 0.740, 0.376), (0.053, 0.620, 0.415), (0.050, 0.497, 0.452), (0.056, 0.419, 0.485)],
        ]
        for points in paths:
            cables.sweep(points, 0.0029, 'GripRubber', 6)
        wires = bike.part('Rear brake cable under the top tube')
        wires.sweep(
            [
                (-0.066, 0.77, 0.363),
                (-0.034, 0.808, 0.308),
                (-0.021, 0.802, 0.190),
                (-0.017, 0.727, -0.222),
                (0.019, 0.696, -0.265),
                (0.049, 0.484, -0.407),
                (0.054, 0.422, -0.518),
            ],
            0.0027,
            'GripRubber',
            6,
        )
    if bike.lod == 0:
        rivets = bike.part('Frame bosses, binder bolt and head badge')
        for yy, zz in ((0.493, 0.106), (0.542, 0.155)):
            rivets.sweep([(0, yy + 0.017, zz - 0.019), (0, yy + 0.022, zz - 0.025)], 0.005, 'VehicleAlloy', 8)
        rivets.sweep([(-0.019, 0.779, -0.26), (0.020, 0.779, -0.26)], 0.005, 'VehicleAlloy', 8)
        rivets.sweep([(0, 0.806, 0.383), (0, 0.838, 0.373)], 0.008, 'VehicleAlloy', 10, 0.37)


def saddle(bike):
    pivot = bike.marker('Saddle', ANCHORS['saddle'], bike.root)
    padding = bike.part('Sculpted saddle cover and base shell', pivot)
    # Rear is broad and relieved along the centre. The narrower nose clears the thighs.
    sections = [
        (-0.383, 0.024, 0.922, 0.914),
        (-0.374, 0.059, 0.937, 0.910),
        (-0.343, 0.078, 0.946, 0.904),
        (-0.299, 0.082, 0.948, 0.900),
        (-0.260, 0.072, 0.946, 0.900),
        (-0.223, 0.051, 0.944, 0.906),
        (-0.187, 0.033, 0.939, 0.908),
        (-0.133, 0.023, 0.936, 0.910),
        (-0.108, 0.018, 0.935, 0.915),
        (-0.100, 0.009, 0.929, 0.918),
    ]
    if bike.lod == 2:
        sections = sections[::2] + sections[-1:]
    n = (16, 12, 8)[bike.lod]
    rings = []
    for z, width, top, base in sections:
        mid, depth = (top + base) * 0.5, (top - base) * 0.5
        ring = []
        for i in range(n):
            a = i * TAU / n
            x = width * math.cos(a)
            crown = math.sin(a)
            h = mid + depth * math.copysign(abs(crown) ** 0.65, crown)
            relief = 0.006 * max(0.0, 1 - abs(x) / 0.026) * max(crown, 0.0) if z < -0.19 else 0
            ring.append((x, h - relief, z))
        rings.append(padding.ring(ring))
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            padding.face((a[i], a[j], b[j], b[i]), 'VehicleSeatFabric' if i < n // 2 else 'VehicleTrimBlack')
    padding.face(rings[0][::-1], 'VehicleSeatFabric')
    padding.face(rings[-1], 'VehicleSeatFabric')
    rails = bike.part('Saddle rails and cradle', pivot)
    for s in (-1, 1):
        rails.sweep(
            [
                (s * 0.049, 0.913, -0.342),
                (s * 0.035, 0.882, -0.310),
                (s * 0.021, 0.875, -0.259),
                (s * 0.021, 0.879, -0.211),
                (s * 0.018, 0.914, -0.144),
            ],
            0.0038,
            'VehicleAlloy',
            (8, 6, 4)[bike.lod],
        )
    rails.sweep([(-0.028, 0.880, -0.268), (0.028, 0.880, -0.268)], 0.011, 'VehicleTrimBlack', bike.radial)


def drivetrain(bike, rear_spin):
    c = ANCHORS['crank']
    cranks = bike.marker('Crank_Spin', c, bike.root)
    arms = bike.part('Forged crank arms, spindle and chainring spider', cranks)
    arms.sweep([(-0.089, c[1], c[2]), (0.089, c[1], c[2])], 0.012, 'VehicleAlloyDark', bike.radial)
    for s in (1, -1):
        pedal = ANCHORS['pedalLeft' if s > 0 else 'pedalRight']
        arms.sweep(
            [
                (s * 0.075, c[1], c[2]),
                (s * 0.079, c[1], c[2] + s * 0.034),
                (s * 0.09, c[1], c[2] + s * 0.142),
                (s * 0.092, c[1], pedal[2]),
            ],
            [0.018, 0.015, 0.009, 0.0105],
            'VehicleAlloyDark',
            bike.radial,
            0.8,
        )
        axle = bike.marker('Pedal_' + ('L' if s > 0 else 'R'), pedal, cranks)
        tread = bike.part(('Left' if s > 0 else 'Right') + ' pedal cage, spindle and reflectors', axle)
        x, y, z = pedal
        tread.sweep([(s * 0.089, y, z), (s * 0.18, y, z)], 0.0065, 'VehicleAlloy', bike.radial)
        # Open platform perimeter, with two high-traction transverse bridges.
        edges = []
        for dx, dz in (
            (-0.047, -0.032),
            (-0.034, -0.044),
            (0.037, -0.044),
            (0.049, -0.031),
            (0.049, 0.031),
            (0.037, 0.044),
            (-0.034, 0.044),
            (-0.047, 0.032),
            (-0.047, -0.032),
        ):
            edges.append((x + dx, y + 0.004, z + dz))
        tread.sweep(edges, 0.008, 'VehicleTrimBlack', (8, 6, 4)[bike.lod], caps=False)
        for zz in (z - 0.017, z + 0.017):
            tread.sweep([(x - 0.044, y + 0.004, zz), (x + 0.044, y + 0.004, zz)], 0.0065, 'VehicleTrimBlack', 6)
        if bike.lod < 2:
            for d in (-1, 1):
                tread.box((x, y + 0.003, z + d * 0.050), (0.058, 0.008, 0.0025), 'AmberReflector')
    ring = bike.part('Narrow-wide chainring and guard', cranks)
    ring_center = (-0.055, c[1], c[2])
    n = (160, 40, 24)[bike.lod]
    ring.lathe_x(
        ring_center,
        [(-0.002, 0.068), (-0.002, 0.081), (0.002, 0.081), (0.002, 0.068)],
        n,
        'VehicleAlloyDark',
        0.004 if bike.lod == 0 else 0,
    )
    for i in range(4):
        a = 0.65 + i * TAU / 4
        points = [(-0.055, c[1] + r * math.cos(a), c[2] + r * math.sin(a)) for r in (0.010, 0.069)]
        arms.sweep(points, [0.011, 0.0065], 'VehicleAlloyDark', (8, 6, 4)[bike.lod], 0.45)
    rear = bike.part('Stepped cassette', rear_spin)
    sprockets = (9, 5, 2)[bike.lod]
    for i in range(sprockets):
        t = i / (sprockets - 1)
        r = 0.025 + 0.042 * t
        at = (-0.061 + 0.027 * t, RADIUS, -0.53)
        rear.lathe_x(
            at, [(-0.0013, 0.018), (-0.0013, r), (0.0013, r), (0.0013, 0.018)], (32, 20, 12)[bike.lod], 'ChainSteel'
        )
    cage = bike.part('Rear derailleur knuckle, cage and jockey wheels')
    cage.sweep(
        [(-0.067, 0.348, -0.533), (-0.072, 0.325, -0.555), (-0.067, 0.304, -0.569)],
        [0.012, 0.015, 0.012],
        'VehicleAlloyDark',
        bike.radial,
    )
    for x in (-0.059, -0.047):
        cage.sweep(
            [(x, 0.300, -0.568), (x, 0.244, -0.539), (x, 0.213, -0.516)],
            [0.010, 0.006, 0.010],
            'VehicleTrimBlack',
            (8, 6, 4)[bike.lod],
            0.45,
        )
    for y, z in ((0.299, -0.569), (0.214, -0.516)):
        cage.lathe_x(
            (-0.053, y, z),
            [(-0.003, 0.005), (-0.003, 0.016), (0.003, 0.016), (0.003, 0.005)],
            (16, 12, 8)[bike.lod],
            'VehicleTrimBlack',
        )
    chain = bike.part('Roller chain and master link')

    def path_arc(y, z, r, angles):
        return [(-0.053, y + r * math.sin(a), z + r * math.cos(a)) for a in angles]

    def span(f, t, n):
        return [math.radians(f + (t - f) * i / n) for i in range(n + 1)]

    route = path_arc(c[1], c[2], 0.081, span(86, -95, (18, 12, 6)[bike.lod]))
    route += path_arc(0.214, -0.516, 0.017, span(-91, -148, 4))
    route += path_arc(0.299, -0.569, 0.017, span(-151, -206, 4))
    route += path_arc(RADIUS, -0.53, 0.040, span(200, 86, (14, 8, 5)[bike.lod]))
    route += [route[0]]
    chain.sweep(route, 0.0036, 'ChainSteel', (6, 4, 4)[bike.lod], caps=False)
    if bike.lod == 0:
        # Outer plates overlap the inner link and leave daylight around each roller.
        pitch = 0.0127
        offset = 0.0
        for a, b in zip(route, route[1:]):
            a, b = v(a), v(b)
            length = (b - a).length
            while offset < length:
                p = a.lerp(b, offset / length)
                direction = (b - a).normalized()
                chain.sweep(
                    [p + v((-0.0028, 0, 0)) - direction * 0.004, p + v((-0.0028, 0, 0)) + direction * 0.004],
                    0.0028,
                    'VehicleAlloy',
                    4,
                )
                offset += 2 * pitch
            offset -= length


def mudguard(bike, front, parent):
    z = ANCHORS['frontAxle' if front else 'rearAxle'][2]
    block = bike.part(('Front' if front else 'Rear') + ' rolled mudguard and stays', parent)
    # Shell follows the tread with a constant radial gap. Both lips turn back under the crown.
    angles = (-92, 49) if front else (-111, 82)
    steps = (40, 16, 12)[bike.lod]
    profile = [
        (-0.025, 0.358),
        (-0.026, 0.366),
        (-0.019, 0.372),
        (0, 0.375),
        (0.019, 0.372),
        (0.026, 0.366),
        (0.025, 0.358),
        (0.024, 0.365),
        (0.017, 0.370),
        (0, 0.373),
        (-0.017, 0.370),
        (-0.024, 0.365),
    ]
    rings = []
    if bike.lod == 1:
        profile = [(-0.024, 0.363), (-0.022, 0.370), (0, 0.374), (0.022, 0.370), (0.024, 0.363), (0, 0.368)]
    profile.reverse()
    for i in range(steps + 1):
        angle = math.radians(angles[0] + (angles[1] - angles[0]) * i / steps)
        rings.append(block.ring((x, RADIUS + r * math.cos(angle), z + r * math.sin(angle)) for x, r in profile))
    for a, b in zip(rings, rings[1:]):
        block.bridge(a, b, 'Mudguard')
    block.face(rings[0][::-1], 'Mudguard', False)
    block.face(rings[-1], 'Mudguard', False)
    for s in (-1, 1):
        for deg in (-57,) if front else (-73, -32):
            a = math.radians(deg)
            block.sweep(
                [
                    (s * (0.052 if front else 0.066), RADIUS, z),
                    (s * 0.032, RADIUS + 0.361 * math.cos(a), z + 0.361 * math.sin(a)),
                ],
                0.003,
                'VehicleAlloy',
                (6, 5, 4)[bike.lod],
            )
    return block


def commuting_kit(bike, fork):
    mudguard(bike, True, fork)
    mudguard(bike, False, bike.root)
    rack = bike.part('Rear carrier platform, pannier rails and dropout stays')
    for s in (-1, 1):
        rack.sweep(
            [
                (s * 0.074, 0.371, -0.535),
                (s * 0.085, 0.398, -0.55),
                (s * 0.078, 0.711, -0.693),
                (s * 0.067, 0.746, -0.707),
                (s * 0.058, 0.761, -0.696),
                (s * 0.058, 0.761, -0.364),
            ],
            0.006,
            'RackEnamel',
            (10, 7, 5)[bike.lod],
        )
        rack.sweep(
            [
                (s * 0.074, 0.371, -0.535),
                (s * 0.077, 0.407, -0.539),
                (s * 0.069, 0.704, -0.359),
                (s * 0.057, 0.759, -0.355),
            ],
            0.006,
            'RackEnamel',
            (10, 7, 5)[bike.lod],
        )
        rack.sweep(
            [(s * 0.058, 0.757, -0.371), (s * 0.046, 0.733, -0.325), (s * 0.024, 0.708, -0.260)],
            0.004,
            'VehicleAlloy',
            (8, 6, 4)[bike.lod],
        )
        if bike.lod < 2:
            rack.sweep([(s * 0.079, 0.715, -0.672), (s * 0.079, 0.718, -0.409)], 0.0048, 'RackEnamel', 8)
    for z in (-0.695, -0.586, -0.475, -0.365):
        rack.sweep([(-0.058, 0.761, z), (0.058, 0.761, z)], 0.0055, 'RackEnamel', (8, 6, 4)[bike.lod])
    light = bike.part('Front dynamo lamp, bezel and steel bracket', fork)
    light.sweep([(0, 0.739, 0.383), (0, 0.749, 0.436), (0, 0.778, 0.451)], 0.0045, 'VehicleAlloy', 6)
    light.sweep(
        [(0, 0.783, 0.434), (0, 0.787, 0.448), (0, 0.788, 0.475)],
        [0.016, 0.024, 0.023],
        'VehicleTrimBlack',
        bike.radial,
    )
    light.sweep([(0, 0.788, 0.475), (0, 0.788, 0.479)], [0.022, 0.019], 'LampLens', bike.radial)
    tail = bike.part('Luggage carrier rear reflector and housing')
    tail.box((0, 0.735, -0.711), (0.083, 0.029, 0.023), 'VehicleTrimBlack')
    tail.box((0, 0.736, -0.725), (0.070, 0.020, 0.006), 'RedReflector')


def distant_model(bike):
    """Keep the wheel openings and all articulation in the distance silhouette."""
    for name, key, suffix in [('Front', 'frontAxle', 'FL'), ('Rear', 'rearAxle', 'RL')]:
        c = ANCHORS[key]
        ax = bike.marker('Wheel_' + suffix, c, bike.root)
        spin = bike.marker('Wheel_' + suffix + '_Spin', c, ax)
        w = bike.part(name + ' commuter wheel', spin)
        w.lathe_x(
            c,
            [
                (-0.012, 0.289),
                (-0.019, 0.320),
                (-0.014, 0.344),
                (0, 0.349),
                (0.014, 0.344),
                (0.019, 0.320),
                (0.012, 0.289),
            ],
            16,
            [
                'VehicleAlloy',
                'GumSidewall',
                'VehicleTyre',
                'VehicleTyre',
                'GumSidewall',
                'VehicleAlloy',
                'VehicleAlloyDark',
            ],
        )
        w.sweep([(-0.049, c[1], c[2]), (0.049, c[1], c[2])], 0.020, 'VehicleAlloyDark', 5)
        for i in range(8):
            a = (i + 0.5) * TAU / 8
            w.sweep(
                [
                    ((1 if i % 2 else -1) * 0.022, c[1], c[2]),
                    (0, c[1] + 0.293 * math.cos(a), c[2] + 0.293 * math.sin(a)),
                ],
                0.003,
                'VehicleAlloy',
                3,
                caps=False,
            )
        fender = bike.part(name + ' mudguard strip', ax)
        d0, d1 = (-92, 49) if suffix == 'FL' else (-111, 82)
        sections = []
        for i in range(11):
            a = math.radians(d0 + (d1 - d0) * i / 10)
            sections.append(
                fender.ring(
                    (x, c[1] + r * math.cos(a), c[2] + r * math.sin(a))
                    for x, r in ((+0.026, 0.365), (0, 0.374), (-0.026, 0.365))
                )
            )
        for aa, bb in zip(sections, sections[1:]):
            fender.bridge(aa, bb, 'Mudguard')
        if suffix == 'FL':
            fork = ax
    frame = bike.part('Commuter diamond and stays')
    bb = v(ANCHORS['crank'])
    seat = v((0, 0.769, -0.246))
    for a, b, r, mat in [
        (bb, seat, 0.019, 'VehiclePaint'),
        (bb, ANCHORS['steerLower'], 0.027, 'VehiclePaint'),
        ((0, 0.739, -0.237), (0, 0.848, 0.344), 0.019, 'VehiclePaint'),
        (ANCHORS['steerLower'], ANCHORS['steerUpper'], 0.026, 'VehiclePaint'),
        (seat, (0, 0.888, -0.280), 0.014, 'VehicleAlloy'),
    ]:
        frame.sweep([a, b], r, mat, 5)
    for s in (-1, 1):
        for a in [(s * 0.028, bb.y, bb.z), (s * 0.014, 0.735, -0.235)]:
            frame.sweep([a, (s * 0.061, 0.349, -0.53)], 0.010, 'VehiclePaint', 4)
    parts = bike.part('Fork, stem and bar', fork)
    parts.sweep([(-0.038, 0.727, 0.385), (0, 0.744, 0.377), (0.038, 0.727, 0.385)], 0.019, 'VehiclePaint', 5)
    for s in (-1, 1):
        parts.sweep(
            [(s * 0.038, 0.732, 0.385), (s * 0.051, 0.451, 0.479), (s * 0.051, 0.349, 0.55)],
            [0.016, 0.011, 0.009],
            'VehiclePaint',
            5,
        )
        parts.sweep(
            [(0, 0.974, 0.356), (s * 0.126, 0.999, 0.325), (s * 0.213, 1.019, 0.261)],
            [0.014, 0.012, 0.011],
            'VehicleAlloy',
            5,
        )
        grip = bike.marker('Grip_' + ('L' if s > 0 else 'R'), (s * 0.265, 1.025, 0.245), fork)
        hand = bike.part('Grip and lever ' + str(s), grip)
        hand.sweep([(s * 0.206, 1.019, 0.264), (s * 0.320, 1.029, 0.232)], 0.017, 'GripRubber', 6)
        hand.sweep(
            [(s * 0.197, 1.012, 0.282), (s * 0.207, 0.993, 0.320), (s * 0.269, 0.973, 0.322)],
            0.007,
            'VehicleAlloy',
            4,
        )
    parts.sweep([ANCHORS['steerUpper'], (0, 0.946, 0.309), (0, 0.974, 0.356)], 0.017, 'VehicleAlloyDark', 6)
    saddle(bike)
    cranks = bike.marker('Crank_Spin', bb, bike.root)
    arm = bike.part('Crank set', cranks)
    arm.lathe_x(
        (-0.055, bb.y, bb.z),
        [(-0.002, 0.054), (-0.002, 0.081), (0.002, 0.081), (0.002, 0.054)],
        12,
        'VehicleAlloyDark',
    )
    for s in (-1, 1):
        p = ANCHORS['pedalLeft' if s > 0 else 'pedalRight']
        arm.sweep([(s * 0.071, bb.y, bb.z), (s * 0.093, p[1], p[2])], [0.016, 0.009], 'VehicleAlloyDark', 5)
        pedal = bike.marker('Pedal_' + ('L' if s > 0 else 'R'), p, cranks)
        bike.part('Pedal platform ' + str(s), pedal).box(
            (p[0], p[1] + 0.004, p[2]), (0.094, 0.016, 0.086), 'VehicleTrimBlack'
        )
    chain = bike.part('Chain and derailleur profile')
    chain.sweep(
        [
            (-0.053, 0.362, -0.103),
            (-0.053, 0.389, -0.53),
            (-0.053, 0.348, -0.570),
            (-0.053, 0.213, -0.516),
            (-0.053, 0.202, -0.103),
        ],
        0.004,
        'ChainSteel',
        4,
    )
    rack = bike.part('Carrier frame')
    for s in (-1, 1):
        rack.sweep(
            [
                (s * 0.057, 0.758, -0.365),
                (s * 0.058, 0.758, -0.70),
                (s * 0.071, 0.371, -0.535),
                (s * 0.057, 0.758, -0.365),
            ],
            0.0065,
            'RackEnamel',
            4,
        )
    for z in (-0.695, -0.53, -0.365):
        rack.sweep([(-0.058, 0.758, z), (0.058, 0.758, z)], 0.006, 'RackEnamel', 4)
    return bike


def model(lod):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bike = Bicycle(lod)
    if lod == 2:
        distant_model(bike)
        bike.finish()
        return bike
    fork, _ = wheel(bike, True)
    _, rear_spin = wheel(bike, False)
    frame_and_controls(bike, fork)
    saddle(bike)
    drivetrain(bike, rear_spin)
    commuting_kit(bike, fork)
    bike.finish()
    return bike


def export(path):
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format='GLB',
        export_yup=True,
        export_materials='EXPORT',
        export_normals=True,
        export_texcoords=False,
        export_tangents=False,
        export_animations=False,
        export_skins=False,
        export_morph=False,
        export_cameras=False,
        export_lights=False,
    )


def verify(path):
    blob = path.read_bytes()
    (n,) = struct.unpack_from('<I', blob, 12)
    gltf = json.loads(blob[20 : 20 + n])
    mins, maxs = [math.inf] * 3, [-math.inf] * 3
    world = {}
    triangles = 0

    def visit(i, parent):
        nonlocal triangles
        node = gltf['nodes'][i]
        assert 'matrix' not in node and 'rotation' not in node and 'scale' not in node, node['name']
        pos = [p + t for p, t in zip(parent, node.get('translation', [0] * 3))]
        world[node['name']] = pos
        if 'mesh' in node:
            for primitive in gltf['meshes'][node['mesh']]['primitives']:
                a = gltf['accessors'][primitive['attributes']['POSITION']]
                assert primitive.get('mode', 4) == 4 and 'NORMAL' in primitive['attributes']
                for k in range(3):
                    mins[k] = min(mins[k], pos[k] + a['min'][k])
                    maxs[k] = max(maxs[k], pos[k] + a['max'][k])
                triangles += gltf['accessors'][primitive['indices']]['count'] // 3
        for child in node.get('children', []):
            visit(child, pos)

    for root in gltf['scenes'][gltf['scene']]['nodes']:
        visit(root, [0] * 3)
    for name, key in [
        ('Wheel_FL', 'frontAxle'),
        ('Wheel_RL', 'rearAxle'),
        ('Wheel_FL_Spin', 'frontAxle'),
        ('Wheel_RL_Spin', 'rearAxle'),
        ('Crank_Spin', 'crank'),
        ('Saddle', 'saddle'),
        ('Grip_L', 'gripLeft'),
        ('Grip_R', 'gripRight'),
        ('Pedal_L', 'pedalLeft'),
        ('Pedal_R', 'pedalRight'),
    ]:
        assert max(abs(x - y) for x, y in zip(world[name], ANCHORS[key])) < 1e-5, (name, world[name])
    assert 'VehiclePaint' in [m['name'] for m in gltf['materials']]
    assert abs(mins[1]) < 0.0001 and 1.75 < maxs[2] - mins[2] < 1.85
    assert 0.63 < maxs[0] - mins[0] < 0.69 and 1.0 < maxs[1] < 1.10
    return {
        'file': path.name,
        'bytes': len(blob),
        'sha256': hashlib.sha256(blob).hexdigest(),
        'triangles': triangles,
        'boundsM': {'min': [round(x, 6) for x in mins], 'max': [round(x, 6) for x in maxs]},
    }


def studio(path, bike, paint):
    mat = bike.materials['VehiclePaint']
    mat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = linear(PALETTE[paint])
    bpy.ops.mesh.primitive_plane_add(size=200)
    floor = bpy.context.object
    floor.name = 'Studio floor'
    floor.location.z = -0.001
    ground = bpy.data.materials.new('Studio grey')
    ground.diffuse_color = (0.20, 0.23, 0.25, 1)
    floor.data.materials.append(ground)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1100, 720
    scene.render.resolution_percentage = 100
    scene.world = bpy.data.worlds.new('Studio world')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes.get('Background').inputs['Color'].default_value = (0.44, 0.47, 0.52, 1)
    scene.world.node_tree.nodes.get('Background').inputs['Strength'].default_value = 0.55
    subject = v((0, 0, 0.53))

    def aim(ob, target):
        ob.rotation_euler = (target - ob.location).to_track_quat('-Z', 'Y').to_euler()

    for name, pos, watts, size in [
        ('Large softbox', (-2.0, -2.4, 3.8), 430, 3.2),
        ('Rim strip', (1.4, 1.3, 2.8), 560, 2.5),
    ]:
        light = bpy.data.lights.new(name, 'AREA')
        light.energy, light.shape, light.size = watts, 'DISK', size
        obj = bpy.data.objects.new(name, light)
        scene.collection.objects.link(obj)
        obj.location = pos
        aim(obj, subject)
    camera = bpy.data.cameras.new('Studio camera')
    camera.type = 'ORTHO'
    camera.ortho_scale = 2.22
    obj = bpy.data.objects.new('Studio camera', camera)
    scene.collection.objects.link(obj)
    obj.location = (-3.5, -1.40, 1.47)
    aim(obj, subject)
    scene.camera = obj
    scene.render.filepath = str(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.render.render(write_still=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, default=ROOT / 'public/assets/bicycles')
    parser.add_argument('--blend', type=Path)
    parser.add_argument('--render', type=Path)
    parser.add_argument('--paint', choices=PALETTE, default='teal', help='studio preview paint')
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else [])
    args.out.mkdir(parents=True, exist_ok=True)
    lods = []
    # Keep the fully editable hero model in Blender after the runtime LODs have been written.
    for lod in (2, 1, 0):
        bike = model(lod)
        path = args.out / f'commuter-lod{lod}.glb'
        export(path)
        lods.append(verify(path))
    lods.reverse()
    counts = [lod['triangles'] for lod in lods]
    assert counts[0] > counts[1] > counts[2]
    assert all(count <= budget for count, budget in zip(counts, (22_000, 8_500, 1_600)))
    record = {
        'model': 'commuter',
        'licence': 'Apache-2.0',
        'attribution': 'Earth Online contributors',
        'generator': 'scripts/assets/build-commuter-bicycle.py',
        'sourceSha256': hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),
        'blenderVersion': bpy.app.version_string,
        'source': 'Original hand-authored frame, components, materials and rig built in Blender with this script.',
        'dimensionReference': {
            'source': 'Trek FX 2 Disc Gen 3, rim, tyre, crank and component specifications',
            'url': 'https://www.trekbikes.com/us/en_US/bikes/hybrid-bikes/active-fitness-bikes/fx/fx-2-disc-gen-3/a/5258271/',
            'use': 'Reference for scale and component construction. Model geometry and paint are original.',
        },
        'frame': 'metres, +Y up, +Z forward, +X left, ground between the axles',
        'wheelRadiusM': RADIUS,
        'crankLengthM': CRANK_LENGTH,
        'wheelbaseM': round(ANCHORS['frontAxle'][2] - ANCHORS['rearAxle'][2], 3),
        'pedalTreadAboveSpindleM': 0.012,
        'anchors': ANCHORS,
        'paintMaterial': 'VehiclePaint',
        'palette': [{'name': k, 'hex': h} for k, h in PALETTE.items()],
        'lods': lods,
    }
    (args.out / 'commuter.provenance.json').write_text(json.dumps(record, indent=2) + '\n')
    if args.blend:
        args.blend.parent.mkdir(parents=True, exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(args.blend.resolve()))
    if args.render:
        studio(args.render.resolve(), bike, args.paint)
    print('commuter bicycle: ' + str([x['triangles'] for x in lods]) + ' triangles')


if __name__ == '__main__':
    main()
