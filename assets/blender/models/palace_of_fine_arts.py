"""Original Palace of Fine Arts rotunda and colonnades -> palace-of-fine-arts.glb.

Run directly in headless Blender; do not run the full build (which also writes landmarks).
Rebuilds both the GLB and its canonical content/palace-of-fine-arts.json collision packet.
Metres, Blender +Y / glTF -Z faces the lagoon. Origin is the rotunda floor centre.
Placement: SF (-4818.56, -823.9325), bearing 84.44334179005355 degrees.

The colonnade centre lines are interpreted from the six existing SF footprints at
source head e75446cc2b802d2669a204ec97b361a4867922d6, rotated into this model frame.
Architecture is newly drawn geometry, not an imported mesh. The California landmark
record supplies the 162 ft apex, 160 ft rotunda diameter, octagonal open arcade,
paired exterior / single interior Corinthian columns and coffered domed roof:
https://ohp.parks.ca.gov/pages/1067/files/CHL_San%20Francisco_Palace%20of%20Fine%20Arts.pdf

Two static meshes / eight material primitives. No images, lights, opaque centre wall,
or broad foundation: the open rotunda and colonnade aisles remain walk-through.
"""

import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "lib"))

from mathutils import Matrix, Vector  # noqa: E402
import fc  # noqa: E402

TAU = math.pi * 2
APEX = 49.3776
BUDGET = 95_000
fc.reset()
STONE = fc.material("palace_sandstone", "#c09661", .92)
TRIM = fc.material("palace_limestone_trim", "#cfae7e", .9)
SHAFT = fc.material("palace_terracotta_columns", "#b98a66", .94)
DOME = fc.material("palace_burnt_orange_roof", "#b77a52", .85)
RECESS = fc.material("palace_coffer_recess", "#6c5638", .96)
COLLIDERS = []


def collider(mb, label, points, bottom, top, elevated=False):
    """Export only numeric GLTF-frame collision footprints for the runtime owner."""
    placed = [mb.m @ Vector((x, y, bottom)) for x, y in points]
    floor = min(p.z for p in placed)
    ceiling = max((mb.m @ Vector((x, y, top))).z for x, y in points)
    item = {"id": f"palace:{label}:{len(COLLIDERS)}",
            "footprint": [[round(p.x, 5), round(-p.y, 5)] for p in reversed(placed)],
            "baseY": round(floor, 5), "topY": round(ceiling, 5)}
    if elevated:
        item["underY"] = round(floor, 5)
    COLLIDERS.append(item)


def collider_box(mb, label, x0, y0, bottom, x1, y1, top, elevated=False):
    x0, x1 = sorted((x0, x1)); y0, y1 = sorted((y0, y1))
    collider(mb, label, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], bottom, top, elevated)


def translation(x, y, z=0):
    return Matrix.Translation((x, y, z))


def ring(mb, inner, outer, bottom, top, material, segments=64):
    phase = math.pi / 8 if segments == 8 else 0
    mb.lathe([(inner, bottom), (outer, bottom), (outer, top), (inner, top), (inner, bottom)], segments, material, phase=phase)
    for i in range(segments):
        a, b = phase + i * TAU / segments, phase + (i + 1) * TAU / segments
        collider(mb, "roof-ring", [(inner * math.cos(a), inner * math.sin(a)),
                 (outer * math.cos(a), outer * math.sin(a)), (outer * math.cos(b), outer * math.sin(b)),
                 (inner * math.cos(b), inner * math.sin(b))], bottom, top, True)


def column(mb, x, y, bottom, height, radius=.88, heading=0, shaft_material=SHAFT):
    """Fluted shaft, moulded Attic base, leafy bell and four curled volutes."""
    mb.push(translation(x, y, bottom) @ Matrix.Rotation(heading, 4, "Z"))
    cap = height * .105
    base = height * .045
    collider_box(mb, "column", -radius * 1.375, -radius * 1.375, 0,
                 radius * 1.375, radius * 1.375, height + cap * .02)
    # Stepped square plinth and round mouldings keep the monumental base readable.
    mb.boxc(0, 0, base * .15, radius * 2.65, radius * 2.65, base * .30, TRIM)
    mb.lathe([(radius * 1.24, base * .30), (radius * 1.25, base * .48),
              (radius * 1.08, base * .70), (radius, base)], 12, TRIM)
    # Three levels carry subtle entasis; alternating radius makes real shallow flutes.
    levels = [(base, 1), (height * .48, .96), (height - cap, .82)]
    circles = []
    flutes = 20
    for z, scale in levels:
        circles.append([mb.v((math.cos(i * TAU / flutes) * radius * scale * (1 if i % 2 else .96),
                              math.sin(i * TAU / flutes) * radius * scale * (1 if i % 2 else .96), z)) for i in range(flutes)])
    for a, b in zip(circles, circles[1:]):
        for i in range(flutes):
            j = (i + 1) % flutes
            mb.face([a[i], a[j], b[j], b[i]], shaft_material, True)
    # Corinthian capital: a concave bell, two rows of eight curled acanthus leaves with a raised
    # midrib, corner volutes on stalks, and a concave-sided abacus with a fleuron on each face.
    z0 = height - cap
    abacus = cap * .16
    zb = height - abacus
    mb.lathe([(radius * .80, z0), (radius * .84, z0 + cap * .4), (radius * .98, zb - cap * .1), (radius * 1.08, zb)], 16, STONE)
    mb.lathe([(radius * .86, z0 - cap * .04), (radius * .86, z0 + cap * .04)], 16, TRIM)   # astragal
    def leaf(angle, low, tall, width, lean, mat):
        mid = Vector((math.cos(angle), math.sin(angle), 0))
        tangent = Vector((-math.sin(angle), math.cos(angle), 0))
        rows = []
        # Root hugs the bell; the leaf rises, swells outward and its tip curls out and down.
        prof = [(0, .84, 1), (.38, .92, 1.08), (.72, 1.02 + lean * .5, .9), (.92, 1.12 + lean, .55), (.86, 1.22 + lean * 1.3, .12)]
        for t, out, wid in prof:
            z = z0 + low + tall * t
            row = []
            for k in (-1, 0, 1):
                bump = .07 * (1 - abs(k)) - .04 * abs(k) * (1 - t)   # midrib proud, edges lobed back
                c = mid * radius * (out + bump) + tangent * (k * width * wid) + Vector((0, 0, z - abs(k) * tall * .06))
                row.append(mb.v(c))
            rows.append(row)
        for a, b in zip(rows, rows[1:]):
            for k in range(2):
                mb.face([a[k], a[k + 1], b[k + 1], b[k]], mat, True)
        for k in range(2):   # the turned-over tip is seen from below: give it a back face
            a, b = rows[-2], rows[-1]
            mb.face([b[k], b[k + 1], a[k + 1], a[k]], mat, True)
    for i in range(8):
        leaf(math.pi / 8 + i * math.pi / 4, cap * .02, cap * .40, radius * .36, .05, TRIM)
    for i in range(8):
        leaf(i * math.pi / 4, cap * .22, cap * .48, radius * .33, .10, TRIM)
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        d = Vector((math.cos(a), math.sin(a), 0))
        # Stalk (caulicolus) from between the upper leaves to the volute under the abacus corner.
        root = d * radius * .96 + Vector((0, 0, z0 + cap * .55))
        eye = d * radius * 1.36 + Vector((0, 0, zb - cap * .13))
        mb.cyl_between(root, eye, radius * .07, 5, TRIM, caps=False, r1=radius * .05)
        mb.cyl_between(eye - d * radius * .09, eye + d * radius * .09, radius * .15, 10, TRIM, caps=True)
        mb.cyl_between(eye - d * radius * .1, eye + d * radius * .1, radius * .07, 8, RECESS, caps=True)
    # Concave-sided abacus: chamfered corners over the volutes, the faces curve inward.
    pts = []
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        for t in (-.16, 0, .16):
            b = a + t
            r = radius * 1.52 * (1 if t else .985) if t == 0 else radius * 1.42
            pts.append((r * math.cos(b), r * math.sin(b)))
        mid = a + math.pi / 4
        pts.append((radius * 1.14 * math.cos(mid), radius * 1.14 * math.sin(mid)))
    upper = [(x * 1.03, y * 1.03) for x, y in pts]
    mb.prism(pts, zb, zb + abacus * .55, TRIM, top=False)
    mb.prism(upper, zb + abacus * .55, height, STONE, top=False)
    centre_top, centre_low = mb.v((0, 0, height)), mb.v((0, 0, zb))
    for i in range(len(pts)):   # the concave outline is fanned from its centre
        j = (i + 1) % len(pts)
        mb.face([centre_top, mb.v((*upper[i], height)), mb.v((*upper[j], height))], STONE)
        mb.face([centre_low, mb.v((*pts[j], zb)), mb.v((*pts[i], zb))], TRIM)
    for i in range(4):
        a = i * math.pi / 2
        d = Vector((math.cos(a), math.sin(a), 0))
        c = d * radius * 1.16 + Vector((0, 0, zb + abacus * .45))
        mb.sphere(tuple(c), radius * .11, 6, 3, TRIM)
    mb.pop()


def urn(mb, x, y, z, scale=1):
    mb.push(translation(x, y, z))
    collider(mb, "urn", [(math.cos(i * TAU / 12) * .91 * scale, math.sin(i * TAU / 12) * .91 * scale)
                          for i in range(12)], 0, 2.15 * scale)
    mb.lathe([(0.42 * scale, 0), (.46 * scale, .20 * scale), (.28 * scale, .48 * scale),
              (.75 * scale, .85 * scale), (.91 * scale, 1.40 * scale), (.70 * scale, 1.82 * scale),
              (.38 * scale, 2.02 * scale), (.53 * scale, 2.15 * scale)], 10, TRIM,
             cap_top=True, cap_bottom=True)
    mb.pop()


def arch(mb, theta):
    """One open barrel arch in a radial octagon face, including deep voussoirs."""
    mb.push(translation(21.2 * math.cos(theta), 21.2 * math.sin(theta)) @ Matrix.Rotation(theta - math.pi / 2, 4, "Z"))
    half, r, spring, top, depth = 8.75, 6.25, 17.5, 26.3, 2.6
    for side in [-1, 1]:
        mb.box(side * r, -depth, 3.6, side * half, 0, spring, STONE)
        collider_box(mb, "arch-jamb", side * r, -depth, 3.6, side * half, 0, top)
    for i in range(16):
        a, b = math.pi * i / 16, math.pi * (i + 1) / 16
        x0, z0 = r * math.cos(a), spring + r * math.sin(a)
        x1, z1 = r * math.cos(b), spring + r * math.sin(b)
        collider_box(mb, "arch-vault", x0, -depth, min(z0, z1), x1, 0, top, True)
        for y, normal in [(0, (0, 1, 0)), (-depth, (0, -1, 0))]:
            mb.poly_n([(x0, y, z0), (x1, y, z1), (x1, y, top), (x0, y, top)], STONE, normal)
        mb.poly_n([(x0, 0, z0), (x1, 0, z1), (x1, -depth, z1), (x0, -depth, z0)], TRIM,
                  (-math.cos((a + b) / 2), 0, -math.sin((a + b) / 2)))
        # Distinct pale arch stones on the exterior face, with recessed joints.
        aa, bb = a + .010, b - .010
        ri, ro = r + .08, r + .67
        mb.poly_n([(ri * math.cos(aa), .035, spring + ri * math.sin(aa)),
                   (ri * math.cos(bb), .035, spring + ri * math.sin(bb)),
                   (ro * math.cos(bb), .035, spring + ro * math.sin(bb)),
                   (ro * math.cos(aa), .035, spring + ro * math.sin(aa))], TRIM, (0, 1, 0))
    # Narrow outer spandrel infill; never close the arch below its spring.
    for side in [-1, 1]:
        mb.box(side * r, -depth, spring, side * half, 0, top, STONE)
    mb.pop()


def dome(mb):
    radius, rise = 18.8, 10.65
    base = APEX - rise
    collider(mb, "dome", [(math.cos(i * TAU / 24) * (radius + .12), math.sin(i * TAU / 24) * (radius + .12))
                         for i in range(24)], base - .25, APEX, True)
    profile = [(radius * math.cos(i * math.pi / 32), base + rise * math.sin(i * math.pi / 32)) for i in range(17)]
    profile[-1] = (0, APEX)
    mb.lathe(profile, 64, DOME, smooth=True)
    # Low ribs articulate the roof without adding a separate texture.
    for sector in range(24):
        a = sector * TAU / 24
        for j in range(10):
            p = j * math.pi / 20
            q = (j + 1) * math.pi / 20
            r = radius + .055
            mb.cyl_between((r * math.cos(p) * math.cos(a), r * math.cos(p) * math.sin(a), base + rise * math.sin(p)),
                           (r * math.cos(q) * math.cos(a), r * math.cos(q) * math.sin(a), base + rise * math.sin(q)),
                           .07, 3, DOME, caps=False)
    # Coffers are recessed trapezoids set into an inward-facing hemispherical ceiling.
    # A shallow bevel around every panel supplies real light/shadow when viewed below.
    inner, inside_base = radius - .55, base - .10
    def point(phi, a, radius=inner):
        return Vector((radius * math.cos(phi) * math.cos(a), radius * math.cos(phi) * math.sin(a),
                       inside_base + (rise - .55) * math.sin(phi)))
    for row in range(7):
        p0, p1 = row * math.pi / 16, (row + 1) * math.pi / 16
        for sector in range(32):
            a0, a1 = sector * TAU / 32, (sector + 1) * TAU / 32
            border = [point(p0, a0), point(p0, a1), point(p1, a1), point(p1, a0)]
            center = sum(border, Vector()) / 4
            inset = [center + (v - center) * .73 for v in border]
            inset = [v + (v - Vector((0, 0, inside_base))).normalized() * .18 for v in inset]
            inward = Vector((0, 0, inside_base)) - center
            for k in range(4):
                mb.poly_n([border[k], border[(k + 1) % 4], inset[(k + 1) % 4], inset[k]], TRIM, inward)
            mb.poly_n(inset, RECESS, inward)
    # Rosette at the zenith closes the ceiling, leaving the whole room open below it.
    mb.lathe([(0, inside_base + rise - .55), (inner * .1951, inside_base + (rise - .55) * .9808)], 32, TRIM, smooth=True)


def rotunda(mb):
    # Each octagonal pier is open on either side and grounded independently.
    for i in range(8):
        theta = math.pi / 8 + i * math.pi / 4
        radial = Vector((math.cos(theta), math.sin(theta), 0))
        tangent = Vector((-math.sin(theta), math.cos(theta), 0))
        mb.push(Matrix.Rotation(theta - math.pi / 2, 4, "Z"))
        # No circular floor slab: just the podium at the base of each real pier.
        for step in range(3):
            mb.boxc(0, 22.2, .30 + step * .45, 6.9 - step * .5, 5.8 - step * .4, .60, STONE)
            collider_box(mb, "pier-step", -(6.9 - step * .5) / 2, 22.2 - (5.8 - step * .4) / 2,
                         step * .45, (6.9 - step * .5) / 2, 22.2 + (5.8 - step * .4) / 2, .6 + step * .45)
        mb.boxc(0, 22.2, 2.6, 5.5, 4.4, 2.8, STONE)
        collider_box(mb, "pier-podium", -2.75, 20.0, 1.2, 2.75, 24.4, 4.0)
        # Broad masonry behind the engaged shafts continues up to the attic.
        # Its inner vertex faces the room so the eight intervening arches stay open.
        core = [(0, 18.7), (2.65, 22.6), (-2.65, 22.6)]
        mb.prism(core, 3.8, 26.4, STONE)
        collider(mb, "pier-core", core, 3.8, 26.4)
        # Projected attic blocks carry the entablature over each paired column.
        # The tall sculptural attic is continuous above the eight arches.
        mb.boxc(0, 22.85, 27.31, 7.5, 2.70, 1.92, STONE)
        mb.boxc(0, 22.85, 28.41, 7.92, 3.08, .48, TRIM)
        mb.boxc(0, 22.35, 31.82, 5.30, 3.30, 6.65, STONE)
        mb.boxc(0, 22.35, 35.16, 5.83, 3.70, .53, TRIM)
        collider_box(mb, "attic-projection", -3.96, 20.38, 26.35, 3.96, 24.35, 35.43, True)
        mb.pop()
        for side in [-1, 1]:
            p = radial * 23.0 + tangent * (side * 1.9)
            column(mb, p.x, p.y, 3.8, 22.5, 1.16, theta)
        p = radial * 18.35
        column(mb, p.x, p.y, .15, 26.15, 1.03, theta, STONE)
        # Monumental urns bracket each pier rather than obstructing the central aisle.
        for side in [-1, 1]:
            p = radial * 25.5 + tangent * (side * 3.6)
            mb.boxc(p.x, p.y, 1.7, 2.35, 2.35, 3.4, STONE)
            collider_box(mb, "urn-plinth", p.x - 1.175, p.y - 1.175, 0, p.x + 1.175, p.y + 1.175, 3.4)
            urn(mb, p.x, p.y, 3.4, 1.12)
        arch(mb, i * math.pi / 4)
    # Eight-sided entablature, projected cornices and a high decorated attic drum.
    for inner, outer, low, high, mat in [
        (18.8, 24.0, 26.3, 27.0, TRIM), (18.8, 23.6, 27.0, 27.90, STONE),
        (18.7, 24.3, 27.90, 28.50, TRIM), (18.5, 23.5, 28.50, 34.92, STONE),
        (18.45, 23.8, 34.92, 35.34, TRIM), (18.40, 23.5, 35.34, 35.68, STONE)
    ]:
        ring(mb, inner, outer, low, high, mat, 8)
    # Stepped circular eaves and a pale low roof, visible in Highsmith 2013630007.
    for inner, outer, low, high, mat in [
        (18.2, 21.35, 35.55, 35.92, TRIM), (18.2, 20.85, 35.92, 36.65, STONE),
        (18.2, 20.94, 36.65, 36.95, TRIM), (18.2, 20.3, 36.95, 37.54, STONE),
        (18.2, 20.45, 37.54, 37.81, TRIM), (18.25, 19.7, 37.81, 38.77, STONE)
    ]:
        ring(mb, inner, outer, low, high, mat)
    for i in range(64):
        theta = i * TAU / 64
        mb.push(translation(23.6 * math.cos(theta), 23.6 * math.sin(theta), 28.08) @ Matrix.Rotation(theta, 4, "Z"))
        mb.boxc(0, 0, 0, .65, .35, .45, TRIM)
        mb.pop()
    dome(mb)


# Walkable aisle centre lines sampled from the actual north/south monument footprints.
# Local +X is south, local +Y is toward the lagoon; the exhibition hall stays behind -Y.
NORTH = [(-28.4, -31.6), (-49.0, -23.3), (-66.1, -10.9), (-79.4, 10.0), (-80.8, 23.5), (-106.8, 23.5)]
SOUTH = [(30.6, -28.1), (52.3, -17.0), (68.3, -2.3), (76.3, 18.1), (76.0, 34.0), (103.6, 36.3)]


def colonnade(mb, points):
    # Double rows bound the aisle. Segment changes follow the real curved footprint,
    # not a symmetric invented crescent that would intrude on the exhibition hall.
    for i, p in enumerate(points):
        q = points[min(len(points) - 1, i + 1)] if i + 1 < len(points) else points[i - 1]
        dx, dy = q[0] - p[0], q[1] - p[1]
        length = math.hypot(dx, dy)
        nx, ny = -dy / length, dx / length
        for side in [-1, 1]:
            x, y = p[0] + nx * side * 1.65, p[1] + ny * side * 1.65
            column(mb, x, y, .2, 18.6, .94, math.atan2(dy, dx), STONE)
            if i in (0, 2, 4, len(points) - 1):
                # A second rank under the planting boxes gives the principal pylons
                # their characteristic grouped silhouette across the lagoon.
                sx, sy = x + 2.1 * dx / length, y + 2.1 * dy / length
                mb.push(translation(sx, sy, .2))
                mb.boxc(0, 0, .22, 2.22, 2.22, .44, TRIM)
                mb.lathe([(1.03, .44), (.93, .86), (.88, 7.5), (.75, 16.6),
                          (.91, 17.55), (1.15, 18.2)], 8, STONE)
                mb.boxc(0, 0, 18.36, 2.30, 2.30, .50, TRIM)
                collider_box(mb, "pylon-column", -1.15, -1.15, 0, 1.15, 1.15, 18.61)
                mb.pop()
        for j in range(i + 1, min(i + 2, len(points))):
            q = points[j]
            length = math.hypot(q[0] - p[0], q[1] - p[1])
            angle = math.atan2(q[1] - p[1], q[0] - p[0])
            mb.push(translation((p[0] + q[0]) / 2, (p[1] + q[1]) / 2) @ Matrix.Rotation(angle, 4, "Z"))
            for offset in [-1.65, 1.65]:
                # The entablature is deep (about 3 m over 18.6 m columns, as photographed): a
                # three-fascia architrave, a tall frieze and a projecting corona with its drip.
                mb.boxc(0, offset, 19.9, length, 1.55, 2.6, STONE)
                mb.boxc(0, offset, 21.05, length + .25, 1.9, .3, TRIM)
                mb.boxc(0, offset, 18.6, length, 1.75, .22, TRIM)
                mb.boxc(0, offset, 18.98, length, 1.66, .12, TRIM)
                mb.boxc(0, offset, 19.34, length, 1.69, .12, TRIM)
                mb.boxc(0, offset, 19.72, length, 1.72, .14, TRIM)
                mb.boxc(0, offset, 21.37, length + .35, 2.25, .34, STONE)
                mb.boxc(0, offset, 21.58, length + .35, 2.1, .1, TRIM)
                collider_box(mb, "colonnade-beam", -length / 2 - .125, offset - .95, 18.49,
                             length / 2 + .125, offset + .95, 21.63, True)
                # Greek fret on the frieze, cut as shallow relief and batched with the beam.
                for k in range(max(1, int(length / 2))):
                    x = -length / 2 + (k + .5) * length / max(1, int(length / 2))
                    mb.boxc(x, offset + math.copysign(.80, offset), 20.4, .85, .08, .14, TRIM)
            mb.pop()
    # Tall planting boxes at the principal grouped-column pylons.
    for p in [points[0], points[2], points[4], points[-1]]:
        mb.boxc(p[0], p[1], 20.7, 5.4, 5.2, .6, TRIM)
        mb.boxc(p[0], p[1], 22.84, 4.95, 4.75, 3.88, STONE)
        mb.boxc(p[0], p[1], 24.86, 5.35, 5.15, .32, TRIM)
        collider_box(mb, "pylon-roof", p[0]-2.7, p[1]-2.6, 20.4, p[0]+2.7, p[1]+2.6, 25.02, True)


def terminal(mb, x, y):
    # Detached terminal pylons from the inventory remain detached, preserving passages.
    for sx in [-1, 1]:
        for sy in [-1, 1]:
            column(mb, x + sx * 2.0, y + sy * 1.8, .2, 18.6, .72, shaft_material=STONE)
    mb.boxc(x, y, 19.5, 6.0, 5.6, 1.8, STONE)
    mb.boxc(x, y, 20.6, 6.4, 6.0, .35, TRIM)
    mb.boxc(x, y, 21.15, 5.8, 5.4, .7, STONE)
    mb.boxc(x, y, 21.65, 6.2, 5.8, .3, TRIM)
    collider_box(mb, "terminal-roof", x - 3.2, y - 3.0, 18.6, x + 3.2, y + 3.0, 21.8, True)


root = fc.empty("palace_of_fine_arts")
root["fcActor"] = "palace-of-fine-arts"
root["landmark"] = True
root["openRotunda"] = True
root["front"] = "lagoon"
root["frontBearingDeg"] = 84.44334179005355
root["source"] = "Original parametric geometry; SF footprint placement; California landmark record dimensions"
body = fc.MeshBuilder()
rotunda(body)
rotunda_mesh = body.build("rotunda", root)
# Roof ribs have thickness; preserve the surveyed apex as the overall envelope.
for vertex in rotunda_mesh.data.vertices:
    vertex.co.z = min(vertex.co.z, APEX)
wings = fc.MeshBuilder()
colonnade(wings, NORTH)
colonnade(wings, SOUTH)
terminal(wings, -104.9, 6.9)
terminal(wings, 103.7, 19.6)
wings.build("colonnades", root)
fc.export_glb("palace-of-fine-arts.glb", budget=BUDGET)
layout = {
    "id": "palace-of-fine-arts",
    "version": 1,
    "world": "sf",
    "frame": "glTF local metres, +Y up, -Z front",
    "origin": {"lat": 37.802923311185815, "lon": -122.44840925561012,
               "headingDeg": 84.44334179005355},
    "source": "Original geometry from assets/blender/models/palace_of_fine_arts.py, positioned against DataSF footprint records. Heights and footprints are shared with the architectural model.",
    "replacesBuildingIds": ["201006.0000986", "201006.0000986-tower", "201006.0006360",
                           "201006.0006456", "201006.0156555", "201006.0157252"],
    "colliders": COLLIDERS,
}
# Metadata follows the shared documentTexts/expectedContentHash contract.
def strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for child in value.values():
            yield from strings(child)
    elif isinstance(value, list):
        for child in value:
            yield from strings(child)


text_hash = 2166136261
for byte in "\n".join(strings(layout)).encode("ascii"):
    text_hash = ((text_hash ^ byte) * 16777619) & 0xffffffff
layout["provenance"] = {
    "source": "agent",
    "authorSession": "codex/waterfront-palace-presidio",
    "contentHash": f"fnv1a32:{text_hash:08x}",
    "reviewedBy": [],
    "review": "Original geometry checked against the California landmark survey and street-level render.",
}
layout_path = os.path.join(fc.REPO, "content", "palace-of-fine-arts.json")
fc.write_json(layout_path, layout)
print(f"[fc] wrote content/palace-of-fine-arts.json: {len(COLLIDERS)} collision primitives")
