"""Hand-built wheelhouse, working deck and personal watercraft fittings."""

import math


def fishing(v1, craft):
    hull = craft.body.hull
    blue = craft.body.variant == 'a'
    house = 'paint_white' if blue else 'paint_cream'
    trim = 'paint_blue' if blue else 'wood'
    upholstery = 'vinyl_grey' if blue else 'canvas_tan'

    def deck_z(x, b=0.0):
        width = hull.hb(x)
        edge = hull.sz(x) - v1.FISH_BULWARK(hull.t(x))
        camber = hull.camber * min(1.0, width / hull.hbmax)
        return edge + camber * (1 - abs(b) / max(width - 0.10, 0.001))

    sheer = deck_z(4.4)
    floor = deck_z(6.08, -0.30) + 0.018
    header = sheer + 1.83
    # Replace the cambered deck within the wheelhouse with a level sole.
    # The working deck aft of the entry keeps its original camber and drainage.
    craft.cut(('Hull',), (2.74, -1.27, floor - 0.12), (6.08, 1.27, 1.40))
    craft.cut(('Superstructure',), (2.69, -1.31, sheer - 0.121), (6.101, 1.31, sheer - 0.119))
    craft.cut(('Superstructure',), (6.077, -0.715, floor - 0.10), (6.14, 0.02, sheer + 1.948))
    craft.cut(('Superstructure',), (6.026, -0.84, floor - 0.10), (6.16, 0.24, header))
    craft.box('Wheelhouse sole', (4.41, 0, floor - 0.026), (3.34, 2.54, 0.052),
              'deck_grey' if blue else 'teak', contact=True)
    craft.box('Wheelhouse door sill', (6.10, -0.30, floor - 0.013), (0.17, 1.08, 0.026),
              'alu' if blue else 'wood', contact=True)
    for name, b in (('Port', 0.24), ('Starboard', -0.84)):
        craft.box(f'{name} wheelhouse jamb', (6.10, b, (floor + header) / 2),
                  (0.086, 0.032, header - floor), house, contact=True, radius=0.008)
    craft.box('Wheelhouse lintel', (6.103, -0.30, header + 0.057), (0.085, 1.11, 0.114),
              house, contact=True, radius=0.008)

    craft.include_faces('Hull', lambda points, spec: (
        spec['tile'] == 'deck_grey' and spec['mode'] == 'top'
        or 2.0 < min(x for x, _, _ in points) and min(z for _, _, z in points) > 0.70
        and spec['tile'] in (house, trim) and min(abs(b) for _, b, _ in points) > 1.22
    ))
    craft.include_faces('Superstructure', lambda points, spec: (
        spec['tile'] in (house, 'glass', 'paint_blue' if blue else 'paint_red')
        and min(x for x, _, _ in points) < 6.20
    ))
    craft.include_faces('Gear', lambda _points, spec: spec['tile'] in ('crab_mesh', 'deck_grey'))

    craft.box('Helm console cabinet', (3.165, -0.37, floor + 0.43), (0.72, 1.28, 0.86),
              house if blue else 'wood', contact=True, radius=0.022)
    craft.box('Helm console top', (3.19, -0.37, floor + 0.875), (0.79, 1.33, 0.045),
              'vinyl_black' if blue else 'teak', contact=True, radius=0.014)
    craft.box('Chart drawer fascia', (3.535, -0.78, floor + 0.63), (0.025, 0.35, 0.19),
              'alu' if blue else 'teak', radius=0.006)
    craft.box('Chart drawer pull', (3.557, -0.78, floor + 0.65), (0.04, 0.14, 0.027),
              'stainless', radius=0.007)

    wheel = craft.group('Spoked fishing helm wheel')
    steel = wheel.spec('stainless', 'flat', sharp=100)
    hand = wheel.spec('rubber' if blue else 'wood', 'flat', sharp=100)
    wheel_x, wheel_b, wheel_z = 3.643, -0.40, floor + 1.015
    v1.tube(wheel, [(3.46, wheel_b, floor + 0.80), (wheel_x, wheel_b, wheel_z)], 0.035, 10, steel)
    v1.torus(wheel, (wheel_x, wheel_b, wheel_z), (1, 0, 0), 0.17, 0.017, 24, 8, hand)
    for i in range(3 if blue else 5):
        a = 2 * math.pi * i / (3 if blue else 5)
        tip = wheel_x, wheel_b + math.cos(a) * 0.162, wheel_z + math.sin(a) * 0.162
        v1.tube(wheel, [(wheel_x, wheel_b, wheel_z), tip], 0.011, 6, steel)

    radio = craft.group('Marine VHF radio and handset')
    v1.box(radio, (3.277, -0.73, floor + 0.966), (0.20, 0.28, 0.14), radio.spec('vinyl_black', 'box'))
    v1.box(radio, (3.382, -0.76, floor + 0.987), (0.017, 0.146, 0.040), radio.spec('glass', 'flat'))
    for b in (-0.66, -0.62):
        v1.tube(radio, [(3.382, b, floor + 0.969), (3.408, b, floor + 0.969)],
                0.013, 8, radio.spec('rubber', 'flat'))
    v1.box(radio, (3.51, -0.91, floor + 0.98), (0.078, 0.058, 0.135), radio.spec('rubber', 'box'))
    v1.tube(radio, [(3.50 + 0.016 * math.sin(i * math.pi / 3),
                     -0.91 + 0.016 * math.cos(i * math.pi / 3), floor + 0.92 - i * 0.009)
                    for i in range(15)], 0.004, 5, radio.spec('vinyl_black', 'flat'))

    plotter = craft.group('Sounder chart display and compass')
    v1.box(plotter, (3.13, -0.18, floor + 1.025), (0.109, 0.31, 0.24), plotter.spec('vinyl_black', 'box'))
    v1.box(plotter, (3.19, -0.18, floor + 1.037), (0.012, 0.26, 0.19), plotter.spec('paint_blue', 'flat'))
    for b in (-0.265, -0.225, -0.185, -0.145, -0.105):
        v1.box(plotter, (3.197, b, floor + 0.965), (0.005, 0.018, 0.007), plotter.spec('alu', 'flat'))
    v1.tube(plotter, [(3.198, b, floor + z) for b, z in
                      ((-0.29, .992), (-0.24, 1.025), (-0.18, 1.018), (-0.146, 1.067), (-0.08, 1.088))],
            0.005, 5, plotter.spec('paint_cream', 'flat'))
    v1.revolve(plotter, (3.20, 0.17, floor + 0.898), (0, 0, 1),
               [(0, 0.065), (0.034, 0.065), (0.062, 0.053), (0.078, 0)],
               16, plotter.spec('glass', 'flat'))

    throttle = craft.group('Mechanical throttle lever')
    v1.box(throttle, (3.37, 0.09, floor + 0.94), (0.15, 0.13, 0.084), throttle.spec('alu', 'box'))
    v1.tube(throttle, [(3.37, 0.09, floor + 0.975), (3.405, 0.09, floor + 1.12)],
            0.013, 8, throttle.spec('stainless', 'flat'))
    v1.tube(throttle, [(3.405, 0.046, floor + 1.12), (3.405, 0.134, floor + 1.12)],
            0.023, 9, throttle.spec('rubber', 'flat'))

    craft.box('Port wheelhouse bench base', (4.81, 1.035, floor + 0.19), (1.10, 0.37, 0.38),
              house if blue else 'wood', contact=True, radius=0.018)
    craft.box('Port wheelhouse bench cushion', (4.81, 1.035, floor + 0.412), (1.12, 0.40, 0.066),
              upholstery, radius=0.026)
    craft.box('Port wheelhouse bench back', (4.81, 1.208, floor + 0.656), (1.13, 0.07, 0.45),
              upholstery, radius=0.024)
    craft.box('Thermos shelf', (5.52, 1.08, floor + 0.83), (0.32, 0.31, 0.035), trim, radius=0.006)
    if blue:
        flask = craft.group('Deckhand steel flask with screw cap')
        v1.revolve(flask, (5.47, 1.12, floor + .85), (0, 0, 1),
                   [(0, .039), (.008, .045), (.162, .045), (.18, .035), (.189, .029), (.20, .029)],
                   24, flask.spec('stainless', 'flat'))
        v1.revolve(flask, (5.47, 1.12, floor + 1.042), (0, 0, 1),
                   [(0, .031), (.024, .032), (.031, .029), (.031, 0)], 16, flask.spec('rubber', 'flat'))
        mug = craft.group('Rolled-rim enamel mug')
        v1.revolve(mug, (5.60, 1.04, floor + .85), (0, 0, 1),
                   [(0, .034), (.009, .037), (.077, .043), (.077, .040), (.010, .032), (.010, 0)],
                   24, mug.spec('paint_white', 'flat'))
        v1.torus(mug, (5.60, 1.04, floor + .927), (0, 0, 1), .042, .0025, 24, 6, mug.spec('paint_blue', 'flat'))
        v1.tube(mug, [(5.634, 1.04, floor + z) for z in (.866, .87)] +
                [(5.657, 1.04, floor + .875), (5.665, 1.04, floor + .904), (5.64, 1.04, floor + .913)],
                .005, 8, mug.spec('paint_white', 'flat'))
    else:
        pot = craft.group('Insulated galley coffee pot with pouring spout')
        v1.revolve(pot, (5.48, 1.09, floor + .85), (0, 0, 1),
                   [(0, .052), (.007, .057), (.115, .057), (.153, .040), (.162, .037)],
                   24, pot.spec('paint_green', 'flat'))
        v1.revolve(pot, (5.48, 1.09, floor + 1.01), (0, 0, 1),
                   [(0, .041), (.012, .043), (.024, .030), (.024, 0)], 20, pot.spec('vinyl_black', 'flat'))
        v1.tube(pot, [(5.48, 1.128, floor + 1.003), (5.48, 1.161, floor + .994),
                      (5.48, 1.167, floor + .934), (5.48, 1.14, floor + .92)], .009, 8, pot.spec('rubber', 'flat'))
        v1.tube(pot, [(5.48, 1.05, floor + .98), (5.48, 1.027, floor + .993), (5.48, 1.013, floor + 1.013)],
                .014, 10, pot.spec('stainless', 'flat'))
        cup = craft.group('Collapsible ribbed deck cup')
        rings = [(0, .027), (.009, .032), (.017, .031), (.021, .035), (.031, .034),
                 (.036, .039), (.046, .037), (.051, .042), (.061, .040), (.069, .044),
                 (.072, .043), (.072, .039), (.010, .025), (.010, 0)]
        v1.revolve(cup, (5.60, 1.10, floor + .85), (0, 0, 1), rings, 28, cup.spec('orange', 'flat'))

    # An open bait tote with a separate lip and recessed floor stands clear of the passage.
    bait = craft.group('Vented deck bait tote', contact=True)
    bx, bb = 7.59, 1.28
    bz = deck_z(bx, bb)
    bin_t = bait.spec('paint_blue' if blue else 'paint_green', 'box')
    lip_t = bait.spec('rubber' if blue else 'wood', 'box')
    v1.box(bait, (bx, bb, bz + .037), (.54, .42, .07), bin_t)
    for x in (bx - .25, bx + .25):
        v1.box(bait, (x, bb, bz + .179), (.037, .42, .27), bin_t)
        v1.box(bait, (x, bb, bz + .319), (.05, .44, .022), lip_t)
    for b in (bb - .19, bb + .19):
        v1.box(bait, (bx, b, bz + .179), (.48, .037, .27), bin_t)
        v1.box(bait, (bx, b, bz + .319), (.49, .05, .022), lip_t)
    for i in range(7):
        v1.box(bait, (bx + (i - 3) * .058, bb - .213, bz + .19), (.022, .009, .115), lip_t)

    ladders = craft.group('Side boarding ladders')
    rungs = ladders.spec('stainless', 'flat', sharp=100)
    for sign in (-1, 1):
        x, b = 6.82, sign * (hull.hb(6.82) + 0.035)
        top = hull.sz(x) - 0.02
        for rail_x in (x - 0.18, x + 0.18):
            v1.tube(ladders, [(rail_x, b, top), (rail_x, b, top - 0.55),
                              (rail_x, b - sign * .06, top - 0.65)], 0.018, 7, rungs)
        for drop in (0.21, 0.39, 0.57):
            v1.tube(ladders, [(x - 0.18, b, top - drop), (x + 0.18, b, top - drop)], 0.015, 7, rungs)

    boarding = [(6.83, b, deck_z(6.83, b)) for b in (-1.17, 1.17)]
    apron = (6.62, -0.30, deck_z(6.62, -0.30))
    doorway = (6.10, -0.30, floor)
    helm = (4.18, -0.40, floor)
    craft.finish(boarding, helm, {
        'starboard_ladder_to_wheelhouse': [boarding[0], apron, doorway, helm],
        'port_ladder_to_wheelhouse': [boarding[1], apron, doorway, helm],
    })
    craft.glaze('Superstructure')


def jet(v1, craft):
    """The reboarding platform and saddle are this craft's accessible spaces."""
    hull = craft.body.hull
    draft = craft.body.meta['draftM']
    blue = craft.body.variant == 'a'
    platform = .525 - draft
    contrast = 'vinyl_grey' if blue else 'rubber'
    cap = craft.group('Quarter-turn fuel cap')
    x, b = 0.74, -0.09
    width = max(hull.hb(x) - .05, .001)
    hood = v1.JET_WALL(x) + (v1.JET_HOOD(x) - v1.JET_WALL(x)) * (1 - (b / width) ** 2) ** .6 - draft
    v1.revolve(cap, (x, b, hood - .01), (0, 0, 1), [(0, .057), (.018, .057), (.032, .044), (.035, 0)],
               16, cap.spec('alu' if blue else 'vinyl_black', 'flat'))
    v1.box(cap, (x, b, hood + .025), (.047, .009, .006), cap.spec('rubber', 'flat'))

    gauge = craft.group('Gasketed instrument panel')
    panel = v1.axes(0, math.radians(28), 0)
    v1.box(gauge, (1.389, 0, .979 - draft), (.042, .200, .111), gauge.spec('rubber', 'box'), panel)
    v1.box(gauge, (1.409, 0, .982 - draft), (.014, .170, .083), gauge.spec('glass', 'flat'), panel)
    for i in range(7):
        v1.box(gauge, (1.418, (i - 3) * .018, .98 - draft), (.007, .011, .014),
               gauge.spec('paint_cream' if i < 5 else 'orange', 'flat'), panel)

    grips = craft.group('Ribbed bar grips and throttle paddle')
    grip = grips.spec('rubber', 'flat', sharp=100)
    accent = grips.spec('alu' if blue else 'paint_red', 'flat')
    for sign in (-1, 1):
        v1.tube(grips, [(1.24, sign * .305, 1.126 - draft), (1.24, sign * .411, 1.139 - draft)],
                .024, 12, grip)
        for i in range(5):
            v1.torus(grips, (1.24, sign * (.315 + i * .018), 1.127 + i * .0025 - draft),
                     (0, 1, 0), .023, .0028, 12, 5, grip)
        v1.tube(grips, [(1.24, sign * .410, 1.139 - draft), (1.24, sign * .420, 1.139 - draft)],
                .018, 10, accent)
    v1.tube(grips, [(1.254, -.316, 1.115 - draft), (1.302, -.316, 1.098 - draft),
                    (1.313, -.350, 1.083 - draft)], .009, 8, grip)

    piping = craft.group('Two-piece saddle upholstery seams')
    thread = piping.spec(contrast if blue else 'paint_red', 'flat')
    for sign in (-1, 1):
        v1.tube(piping, [(x, b * sign, z - draft) for x, b, z in
                         ((1.45, .157, .829), (1.57, .196, .846), (1.88, .198, .835),
                          (2.15, .198, .835), (2.45, .198, .861), (2.62, .172, .859),
                          (2.76, .142, .788))], .004, 5, thread)
    v1.tube(piping, [(2.19, b, z - draft) for b, z in
                     ((-.198, .838), (-.164, .878), (-.089, .900), (0, .905),
                      (.089, .900), (.164, .878), (.198, .838))], .004, 5, thread)

    step = craft.group('Padded stern grab and recovery step')
    steel = step.spec('alu', 'flat', sharp=100)
    rubber = step.spec('rubber', 'flat', sharp=100)
    v1.tube(step, [(2.76, -.106, .874 - draft), (2.825, -.106, .902 - draft),
                   (2.825, .106, .902 - draft), (2.76, .106, .874 - draft)], .021, 10, rubber)
    v1.tube(step, [(3.25, -.155, .369 - draft), (3.315, -.155, .277 - draft),
                   (3.335, -.13, .252 - draft), (3.335, .13, .252 - draft),
                   (3.315, .155, .277 - draft), (3.25, .155, .369 - draft)], .015, 8, steel)
    v1.tube(step, [(3.335, -.12, .252 - draft), (3.335, .12, .252 - draft)], .022, 10, rubber)
    for i in range(5):
        v1.box(step, (2.97 + i * .060, 0, platform), (.022, .58, .012), step.spec(contrast, 'flat'))

    craft.deck_surface([(2.89, -.39, platform), (3.29, -.39, platform),
                        (3.29, .39, platform), (2.89, .39, platform)])
    craft.include_faces('Hull', lambda points, spec: (
        spec['tile'] == 'rubber' and spec['mode'] == 'top' and max(x for x, _, _ in points) < 2.89
    ))
    boarding = (3.15, 0, platform)
    helm = (2.96, 0, platform)
    craft.finish([boarding], helm, {'aft_recovery_platform': [boarding, helm]})
