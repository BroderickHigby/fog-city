"""Fog City executive fastback, the closed cab used by Moss.

Run Blender headless from the repo root (CAB_OUT_DIR optionally redirects the result):
    "$BLENDER" -b --factory-startup -noaudio --python-exit-code 1 \
        --python waterfront/assets/cab/generate_executive.py
    node waterfront/assets/cab/check-cab.mjs

Uses the closed coachwork and passenger rig from generate_cab.py at
https://github.com/BroderickHigby/fog-city/commit/c39fc2ba1ef0e5f5932f218b4c66f411f478c95b.
All styling here is original. Coordinates are metres with +Y forward and +Z up.
"""

import math
import sys
from itertools import pairwise
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import generate_cab as cab

fc = cab.fc
F, R = cab.F, cab.R
base_section, base_glass = cab.half_section, cab.gh_params
base_pillar, base_top = cab.p_point, cab.top_point
SEAT_DECK = cab.YD


def section(y):
    """Tuck the doors under a full-length shoulder. Keep the arch and handle clearances."""
    pts = base_section(y)
    fullness = max(0, min(1, (0.90 - abs(y)) / 0.35))
    for k in range(1, 7):
        x, z = pts[k]
        pts[k] = (x - fullness * (0.042 if k <= 5 else 0.024), z)
    return pts


def glass(y):
    # Ease the windscreen into the header and the rear window into the deck.
    zone, base, t = base_glass(y)
    if zone == 'bl':
        # Preserve the swept volume of the boarding animation. Start the extra
        # glass length aft of the last seat and both rear window frames.
        post = cab.DOOR_REAR_HI
        if y >= post:
            t = (y - SEAT_DECK) / (cab.YR - SEAT_DECK)
        else:
            a = (y - base) / (post - base)
            slope = (post - base) / (post - SEAT_DECK)
            t = ((post - SEAT_DECK) / (cab.YR - SEAT_DECK)) * a**slope
        return zone, base, t
    return zone, base, t + 0.92 * t**4 * (1 - t)


def buttress(y):
    """Sweep the outer rails into the deck, recessing the centre of the rear glass."""
    if y >= cab.YR:
        return 0
    span = (y - cab.YD) / (cab.YR - cab.YD)
    outer = span + 0.6 * span**3 * (1 - span)
    return (outer - glass(y)[2]) * (cab.RH - cab.belt(cab.YD)[1])


def pillar(y):
    x, z = base_pillar(y)
    return x, z + buttress(y)


def canopy(y, u):
    x, z = base_top(y, u)
    edge = max(0, (abs(u) - 0.66) / 0.34)
    return x, z + buttress(y) * edge**2


def shape():
    cab.CONVERTIBLE = False
    cab.YH, cab.YD = 0.16, -1.72
    cab.half_section, cab.gh_params = section, glass
    cab.p_point, cab.top_point = pillar, canopy
    # Longitudinal station, half-width, lower edge, shoulder, bonnet or deck height.
    cab.BODY = [
        (F, 0.768, 0.319, 0.780, 0.767),
        (2.212, 0.803, 0.296, 0.785, 0.771),
        (2.185, 0.844, 0.272, 0.794, 0.786),
        (2.13, 0.881, 0.249, 0.808, 0.808),
        (2.02, 0.903, 0.225, 0.835, 0.834),
        (1.79, 0.928, 0.215, 0.879, 0.871),
        (1.42, 0.944, 0.212, 0.921, 0.897),
        (1.15, 0.937, 0.212, 0.917, 0.913),
        (cab.YC, 0.925, 0.230, 0.896, 0.921),
        (0.50, 0.925, 0.230, 0.904, 0.930),
        (0.00, 0.925, 0.230, 0.912, 0.939),
        (-0.60, 0.925, 0.230, 0.921, 0.948),
        (-1.10, 0.925, 0.232, 0.930, 0.957),
        (-1.40, 0.940, 0.215, 0.934, 0.961),
        (-1.53, 0.942, 0.218, 0.935, 0.961),
        (cab.YD, 0.925, 0.222, 0.936, 0.962),
        (-2.07, 0.913, 0.243, 0.966, 0.991),
        (-2.21, 0.898, 0.271, 0.982, 1.013),
        (-2.29, 0.876, 0.289, 0.979, 1.016),
        (-2.33, 0.85, 0.307, 0.969, 1.005),
        (-2.35, 0.821, 0.321, 0.951, 0.980),
        (R, 0.783, 0.346, 0.941, 0.964),
    ]


def coachwork(body):
    """Keep the unified body, cabin and running gear. Remove detached old bumper assemblies."""
    mesh = body.data
    verts = [v.co.copy() for v in mesh.vertices]
    links = [[] for _ in verts]
    for edge in mesh.edges:
        a, b = edge.vertices
        links[a].append(b)
        links[b].append(a)
    seen, omit = set(), set()
    for i in range(len(verts)):
        if i in seen:
            continue
        part = [i]
        seen.add(i)
        for k in part:
            for neighbor in links[k]:
                if neighbor not in seen:
                    part.append(neighbor)
                    seen.add(neighbor)
        ys = [verts[k].y for k in part]
        if min(ys) > F - 0.46 or max(ys) < R + 0.46:
            omit.update(part)
        elif min(ys) > -1.4 and max(ys) < -1.32 and min(verts[k].z for k in part) > 0.96:
            # Raise the centre stop lens above the new deck lip.
            for k in part:
                verts[k].z += 0.045
        elif min(ys) > 0.30 and max(ys) < 0.37 and min(verts[k].z for k in part) > 1.31:
            # Keep the mirror behind the new header.
            for k in part:
                verts[k].y -= 0.11
    mb = fc.MeshBuilder()
    for p in mesh.polygons:
        if p.vertices[0] not in omit:
            mb.poly([verts[k] for k in p.vertices], mesh.materials[p.material_index], p.use_smooth)
    bpy.data.objects.remove(body, do_unlink=True)
    bpy.data.meshes.remove(mesh)
    return mb


def panel(mb, end, side, outline, depth, mat, back=0):
    sign = 1 if end > 0 else -1
    cab.slab(
        mb,
        outline,
        Vector((0, end + back * sign, 0)),
        Vector((side, 0, 0)),
        Vector((0, 0, 1)),
        Vector((0, sign, 0)),
        depth - back,
        mat,
    )


def grille_bezel(mb, outline, m):
    # Three mitred facets around the aperture. Each corner is shared by the two adjoining blades.
    rings = []
    for sx, sz, d in ((0.974, 0.932, 0.057), (0.986, 0.954, 0.070), (1.017, 1.046, 0.070), (1.038, 1.071, 0.030)):
        rings.append([(sx * x, F + d, 0.523 + sz * (z - 0.523)) for x, z in outline])
    for a, b in pairwise(rings):
        for k in range(len(a)):
            mb.poly_n([a[k - 1], a[k], b[k], b[k - 1]], m['rim'], (0, 1, 0))


def registration(mb, end, depth, z, m):
    sign = 1 if end > 0 else -1
    cab.rbox(mb, (0, end + sign * depth, z), (0.332, 0.020, 0.173), 0.009, m['trim'], seg=1)
    cab.plate(mb, (0, end + sign * (depth + 0.013), z), sign, (m['plate'], m['ink'], m['amber'], m['bright']))


def nose(mb, m):
    # The bonnet rolls straight into the bumper. The outer scoops share a slim lower blade.
    path = cab.span_path(cab.end_path(F, F - 0.39, 0.352))
    cab.sweep(
        mb,
        path,
        [
            (-0.021, 0.654),
            (0.018, 0.627),
            (0.044, 0.566),
            (0.05, 0.449),
            (0.059, 0.339),
            (0.046, 0.281),
            (-0.033, 0.256),
        ],
        m['paint'],
        taper=8,
        side_scale=0.28,
    )
    cab.sweep(
        mb,
        path,
        [(-0.015, 0.301), (0.070, 0.295), (0.074, 0.271), (0.036, 0.253), (-0.036, 0.249)],
        [m['trim'], m['rim'], m['graphite'], m['trim']],
        taper=8,
        side_scale=0.30,
    )

    # Single bevel-edged shield with polished vertical fins and dark sides.
    half = [(0.379, 0.682), (0.443, 0.646), (0.476, 0.598), (0.421, 0.397), (0.370, 0.365)]
    shield = half + [(-x, z) for x, z in reversed(half)]
    panel(mb, F, 1, shield, 0.057, m['trim'])
    grille_bezel(mb, shield, m)
    for k in range(-8, 9):
        x = k * 0.052
        hi = 0.674 - max(0, abs(x) - 0.355) * 0.75
        lo = 0.374 + max(0, abs(x) - 0.365) * 1.26
        panel(
            mb,
            F,
            1,
            [(x - 0.006, lo), (x + 0.007, lo), (x + 0.009, hi), (x - 0.008, hi)],
            0.066,
            m['graphite'],
            0.058,
        )
        panel(
            mb, F, 1, [(x - 0.005, lo), (x + 0.004, lo), (x + 0.006, hi), (x - 0.006, hi)], 0.068, m['rim'], 0.066
        )
    registration(mb, F, 0.078, 0.473, m)

    for s in (-1, 1):
        # Blade intake, inset vanes and a bright return at the outboard edge.
        scoop = [(0.500, 0.565), (0.744, 0.617), (0.775, 0.596), (0.749, 0.349), (0.712, 0.331), (0.443, 0.344)]
        panel(mb, F, s, scoop, 0.059, m['trim'], 0.012)
        for j in range(3):
            h = 0.376 + j * 0.057
            a = 0.481 + j * 0.014
            panel(
                mb,
                F,
                s,
                [(a, h), (a + 0.004, h + 0.012), (0.717, h + 0.035), (0.725, h + 0.025)],
                0.066,
                m['graphite'],
                0.059,
            )
        panel(
            mb,
            F,
            s,
            [(0.756, 0.591), (0.744, 0.454), (0.726, 0.363), (0.604, 0.350), (0.738, 0.349), (0.757, 0.377)],
            0.069,
            m['rim'],
            0.060,
        )
        # Dual projectors at vehicle.js's actual beam centres, under a rising daytime guide.
        panel(
            mb,
            F,
            s,
            [(0.318, 0.708), (0.763, 0.780), (0.773, 0.667), (0.695, 0.639), (0.476, 0.648)],
            0.018,
            m['trim'],
        )
        for x, z in ((0.545, 0.694), (0.695, 0.708)):
            cab.rbox(mb, (s * x, F + 0.023, z), (0.105, 0.016, 0.044), 0.007, m['rim'], seg=1)
            cab.rbox(mb, (s * x, F + 0.030, z), (0.088, 0.008, 0.033), 0.004, m['head'], seg=1)
        panel(
            mb,
            F,
            s,
            [(0.346, 0.709), (0.773, 0.775), (0.776, 0.750), (0.417, 0.699), (0.460, 0.668), (0.440, 0.670)],
            0.027,
            m['day'],
            0.018,
        )
        turn = cab.end_path(F, F - 0.29, 0.760, x_inner=0.747, face_steps=1)
        cab.sweep(
            mb,
            turn if s > 0 else cab.mirror(turn),
            [(-0.01, 0.776), (0.007, 0.774), (0.010, 0.754), (0.009, 0.748), (-0.007, 0.744)],
            m['day'],
            taper=3,
            taper_ends=(True, False),
        )
        cab.rbox(
            mb,
            (s * cab.body_x_at_z(F - 0.347, 0.762), F - 0.347, 0.762),
            (0.011, 0.070, 0.015),
            0.004,
            m['amber'],
            seg=1,
        )


def tail(mb, m):
    # Mount the high stop lamp to the shelf under the glass.
    cab.rbox(mb, (0, -1.36, 0.985), (0.293, 0.047, 0.088), 0.009, m['trim'], seg=1)
    # A continuous red ribbon over two segmented banks, stopping short of the parcel lamp.
    path = cab.span_path(cab.end_path(R, R + 0.34, 0.881))
    cab.sweep(
        mb,
        path,
        [(-0.013, 0.932), (0.010, 0.929), (0.015, 0.916), (0.015, 0.852), (0.007, 0.841), (-0.011, 0.840)],
        m['trim'],
        taper=4,
    )
    cab.sweep(mb, path, [(0.014, 0.911), (0.022, 0.911), (0.023, 0.886), (0.013, 0.884)], m['tail'], taper=4)
    registration(mb, R, 0.015, 0.628, m)
    bumper = cab.span_path(cab.end_path(R, R + 0.40, 0.412))
    cab.sweep(
        mb,
        bumper,
        [(-0.013, 0.580), (0.026, 0.544), (0.044, 0.476), (0.057, 0.400), (0.051, 0.341), (-0.042, 0.298)],
        m['paint'],
        taper=6,
        side_scale=0.25,
    )
    cab.sweep(
        mb,
        bumper,
        [(-0.013, 0.397), (0.058, 0.393), (0.064, 0.379), (0.048, 0.314), (-0.053, 0.269)],
        [m['trim'], m['rim'], m['graphite'], m['trim']],
        taper=6,
        side_scale=0.3,
    )
    for s in (-1, 1):
        panel(
            mb,
            R,
            s,
            [(0.272, 0.853), (0.773, 0.863), (0.769, 0.791), (0.685, 0.752), (0.370, 0.765)],
            0.016,
            m['trim'],
        )
        panel(
            mb, R, s, [(0.293, 0.849), (0.528, 0.849), (0.515, 0.812), (0.354, 0.822)], 0.021, m['reverse'], 0.017
        )
        for j in range(5):
            x = 0.518 + 0.046 * j
            h = 0.800 + 0.005 * j
            panel(
                mb, R, s, [(x, h), (x + 0.023, h), (x + 0.040, 0.861), (x + 0.017, 0.861)], 0.023, m['tail'], 0.017
            )
        panel(
            mb, R, s, [(0.499, 0.501), (0.745, 0.493), (0.742, 0.467), (0.559, 0.477)], 0.049, m['red_dark'], 0.023
        )
    for x in (-0.41, -0.205, 0, 0.205, 0.41):
        cab.rbox(mb, (x, R - 0.026, 0.308), (0.017, 0.063, 0.087), 0.005, m['graphite'], seg=1)


def skirts(mb, m):
    for side in (-1, 1):
        path = [
            (side * cab.body_x_at_z(y, 0.25), y)
            for y in (0.929, 0.875, 0.74, 0.53, 0.23, -0.24, -0.56, -0.73, -0.87, -0.92)
        ]
        cab.sweep(
            mb,
            path,
            [(-0.021, 0.257), (0.023, 0.255), (0.033, 0.242), (0.027, 0.215), (-0.019, 0.201)],
            [m['graphite'], m['rim'], m['graphite'], m['trim']],
            taper=2,
        )


def curve_ends(mb):
    # Draw both corners into the wings. The quarter panels, optics and trim all
    # use the same envelope. Leave the plate and the beam centres on their datums.
    for i, (x, y, z) in enumerate(mb.verts):
        if abs(y) > 1.76:
            end = F if y > 0 else R
            d = min(1, (abs(y) - 1.76) / (abs(end) - 1.76))
            bow = 0.123 * (max(0, abs(x) - 0.47) / 0.46) ** 2
            if y > 0:
                level = min(1, max(0, (z - 0.42) / 0.25))
                bow *= 1 - level + level * min(1, max(0, abs(x) - 0.751) / 0.105)
            mb.verts[i] = (x, y - math.copysign(d * d * bow, y), z)


def alloy(name, side, loc, m, steer):
    """Turned lip and nine bifurcated milled spokes over a dark swept barrel."""
    mb = fc.MeshBuilder()
    mb.push(Matrix.Rotation(side * math.pi / 2, 4, 'Y'))
    seg = 44
    mb.lathe(
        [
            (0.263, -0.100),
            (0.289, -0.112),
            (0.314, -0.110),
            (0.335, -0.095),
            (0.340, -0.071),
            (0.340, -0.04),
            (0.336, -0.036),
            (0.336, -0.025),
            (0.340, -0.022),
            (0.340, 0.056),
            (0.337, 0.086),
            (0.327, 0.103),
            (0.311, 0.110),
            (0.282, 0.113),
            (0.263, 0.105),
        ],
        seg,
        m['rubber'],
    )
    mb.lathe([(0.264, 0.104), (0.261, 0.110), (0.250, 0.110), (0.247, 0.102)], seg, m['rim'])
    mb.lathe([(0.247, 0.102), (0.245, -0.100), (0.263, -0.100)], seg, m['trim'])
    mb.lathe([(0, 0.023), (0.204, 0.023), (0.210, 0.029), (0.207, 0.041), (0, 0.041)], seg, m['graphite'])
    for k in range(9):
        mb.push(Matrix.Rotation(k * 2 * math.pi / 9, 4, 'Z'))
        for hand in (-1, 1):
            # Separate the diamond cut faces as the forks approach the rim.
            wing = [(0.002, 0.056), (0.016, 0.055), (0.023, 0.145), (0.057, 0.244), (0.040, 0.249), (0.006, 0.150)]
            cab.slab(
                mb,
                [(hand * x, y) for x, y in wing],
                Vector((0, 0, 0.073)),
                Vector((1, 0, 0)),
                Vector((0, 1, 0.109)),
                Vector((0, 0, 1)),
                0.008,
                m['rim'],
            )
        mb.pop()
    mb.lathe([(0.068, 0.065), (0.068, 0.091), (0.064, 0.097), (0.043, 0.097), (0.041, 0.105)], seg, m['rim'])
    mb.lathe([(0.041, 0.105), (0.037, 0.109), (0, 0.109)], seg, m['trim'])
    mb.lathe([(0.029, 0.109), (0.027, 0.111), (0.022, 0.111), (0.021, 0.109)], 24, m['rim'])
    for k in range(5):
        a = k * 2 * math.pi / 5
        mb.push(Matrix.Translation((0.054 * math.cos(a), 0.054 * math.sin(a), 0.096)))
        mb.cylinder(0.007, 0, 0.004, 6, m['graphite'], smooth=False)
        mb.pop()
    mb.pop()
    ob = mb.build(name, location=loc, sharp_angle=40)
    ob['wheel'], ob['spinAxis'], ob['radius'], ob['steer'] = name[6:], [1, 0, 0], cab.WR, steer
    return ob


def main():
    fc.reset()
    shape()
    m = cab.materials()
    alloy_shader = m['rim'].node_tree.nodes['Principled BSDF'].inputs
    alloy_shader['Base Color'].default_value = (0.61, 0.66, 0.74, 1)
    alloy_shader['Metallic'].default_value = 0.76
    alloy_shader['Roughness'].default_value = 0.23
    m['day'] = fc.material('light_dayline', '#ecf9ff', 0.17, 0.09, emission='#bfedff', strength=1)
    root = fc.empty('cab')
    root['fcModel'], root['license'] = 'waterfront-cab', 'MIT'
    root['generator'] = 'waterfront/assets/cab/' + Path(__file__).name
    root['bodyWidthM'], root['wheelbaseM'] = 1.89, 2 * cab.AXLE
    root['plateText'], root['roofSign'] = cab.PLATE_TEXT, 'none (the runtime adds one)'
    cabin = cab.seat_contract()
    mb = coachwork(cab.build_body(root, m, cabin))
    nose(mb, m)
    tail(mb, m)
    skirts(mb, m)
    curve_ends(mb)
    ys = [p[1] for p in mb.verts]
    root['lengthM'] = round(max(ys) - min(ys), 3)
    cab.V.weld(mb).build('body', parent=root, sharp_angle=44)
    cab.build_steering_wheel(root, m)
    for axle, y in (('F', cab.AXLE), ('R', -cab.AXLE)):
        for letter, s in (('L', -1), ('R', 1)):
            wheel = alloy('wheel_' + axle + letter, s, (s * cab.TRACK, y, cab.WR), m, axle == 'F')
            wheel.parent = root
    path = fc.export_glb('cab.glb', 44_999, out_dir=cab.OUT_DIR)
    cab.set_emissive_strength(path, {'light_reverse': 0.0})
    cab.add_node_extras(path, 'cab', {'cabin': cabin})


if __name__ == '__main__':
    main()
