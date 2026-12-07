"""Decks, joinery and fittings for the two yacht hulls."""
import math


def slab(craft, name, x0, x1, b0, b1, top, tile, depth=0.065, contact_seams=()):
    part = craft.box(name, ((x0 + x1) / 2, (b0 + b1) / 2, top - depth / 2),
                     (x1 - x0, b1 - b0, depth), tile)
    edges = (b0, *contact_seams, b1)
    for left, right in zip(edges, edges[1:]):
        craft.deck_surface([(x0, left, top), (x1, left, top), (x1, right, top), (x0, right, top)])
    return part


# Original single-stroke lettering for the three flybridge dials. Coordinates
# are in glyph units, with +Y pointing towards the bow as seen by the skipper.
DIAL_GLYPHS = {
    '0': ('10 20 24 14 04 00 10',), '1': ('03 14 10', '00 20'),
    '2': ('03 14 24 22 00 20',), '3': ('04 24 12 22 20 00',),
    '4': ('14 02 22', '24 20'), '8': ('00 20 24 04 00', '02 22'),
    'E': ('24 04 00 20', '02 12'), 'F': ('00 04 24', '02 12'),
    'I': ('04 24', '14 10', '00 20'), 'L': ('04 00 20',),
    'M': ('00 04 12 24 20',), 'O': ('10 20 23 14 04 01 10',),
    'P': ('00 04 24 22 02',), 'R': ('00 04 24 22 02', '12 20'),
    'S': ('24 04 02 22 20 00',), 'U': ('04 01 10 20 24',),
    'X': ('04 20', '00 24'), '/': ('00 24',), ' ': (),
}


def dial_text(v1, part, aft, port, height, z, text, ink):
    """Print level lettering into the existing mesh and material, in skipper view."""
    unit = height / 4
    offset = -(3.5 * (len(text) - 1) + 2) / 2
    for char in text:
        for stroke in DIAL_GLYPHS[char]:
            points = [(int(uv[0]) + offset, int(uv[1]) - 2) for uv in stroke.split()]
            for (u, v), (end_u, end_v) in zip(points, points[1:]):
                du, dv = end_u - u, end_v - v
                # A single quad per printed stroke, 0.37 units wide.
                half = .185 / math.hypot(du, dv)
                a, b = -dv * half, du * half
                corners = [(u + a, v + b), (u - a, v - b),
                           (end_u - a, end_v - b), (end_u + a, end_v + b)]
                v1.ngon(part, [(aft - y * unit, port - x * unit, z) for x, y in corners], ink)
        offset += 3.5


def panel(craft, name, x0, x1, b0, b1, floor, top, tile):
    depth = top - floor
    return craft.box(name, ((x0 + x1) / 2, (b0 + b1) / 2, top - depth / 2),
                     (x1 - x0, b1 - b0, depth), tile, contact=True)


def stairs(v1, craft, name, start, end, side, width, steps, tile):
    x0, z0 = start
    x1, z1 = end
    stairs = craft.group(name)
    wood = stairs.spec(tile)
    seam = stairs.spec('rubber', 'flat')
    half = width / 2
    run = (x1 - x0) / steps
    for n in range(steps):
        t = (n + 1) / steps
        x, z = x0 + run * (n + 0.5), v1.lerp(z0, z1, t)
        v1.box(stairs, (x, side, z - 0.026), (abs(run) + 0.012, width, 0.052), wood)
        for offset in (-0.028, 0.014):
            v1.box(stairs, (x + offset, side, z + 0.003), (0.016, width - 0.085, 0.006), seam)
    craft.deck_surface([(x0, side - half, z0), (x1, side - half, z1),
                        (x1, side + half, z1), (x0, side + half, z0)])


def bolster(craft, name, x, b, z, length, width, height, tile, solid=True):
    craft.box(name, (x, b, z + height / 2), (length, width, height), tile,
              contact=solid, radius=min(0.052, height / 3))


def trim_table(v1, craft, name, x, b, z, length, width, tile):
    p = craft.group(name, contact=True)
    wood = p.spec(tile)
    v1.box(p, (x, b, z - 0.028), (length, width, 0.056), wood)
    v1.revolve(p, (x, b, z - 0.67), (0, 0, 1),
               [(0, 0), (0, 0.14), (.035, .14), (.05, .044), (.62, .044),
                (.64, .09), (.65, .09), (.65, 0)], 24, p.spec('stainless', 'flat'))
    bead = p.spec('wood', 'flat')
    corners = [(x + sx * length * 0.48, b + sb * width * 0.48, z + .012)
               for sx, sb in ((-1, -1), (1, -1), (1, 1), (-1, 1), (-1, -1))]
    v1.tube(p, corners, .012, 6, bead)


def water_cup(v1, craft, name, x, b, z, height, handle=False):
    cup = craft.group(name)
    rim = cup.spec('fender_white' if handle else 'stainless', 'box')
    base = 0.034 if handle else 0.032
    lip = 0.043 if handle else 0.039
    wall = 0.0035 if handle else 0.0018
    profile = [(0, 0), (0, base - .004), (.004, base), (.012, base + .001),
               (height - .003, lip), (height, lip - .0015), (height, lip - wall),
               (height - .004, lip - wall), (.014, base - wall), (.009, 0)]
    v1.revolve(cup, (x, b, z), (0, 0, 1), profile, 32, rim)
    liquid = cup.spec('glass' if handle else 'gel_navy', 'flat')
    surface = height * (0.53 if handle else 0.74)
    v1.revolve(cup, (x, b, z + surface), (0, 0, 1),
               [(0, 0), (0, v1.lerp(base, lip, surface / height) - wall - .0005)], 32, liquid)
    if handle:
        handle_path = [(x + lip + .022 * math.sin(k * math.pi / 16), b,
                        z + .50 * height + .027 * math.cos(k * math.pi / 16))
                       for k in range(17)]
        v1.tube(cup, handle_path, .006, 10, rim)


def cabinet(v1, craft, name, x, b, z, length, width, tile, top):
    p = craft.group(name, contact=True)
    carcase = p.spec(tile)
    face = p.spec('wood' if tile == 'teak' else 'teak')
    stainless = p.spec('stainless', 'flat')
    sign = -1 if b > 0 else 1
    v1.box(p, (x, b, z + .41), (length, width, .82), carcase)
    v1.box(p, (x, b, z + .848), (length + .034, width + .036, .056), p.spec(top))
    for i in (-1, 1):
        xc = x + i * length / 4
        bc = b + sign * (width / 2 + .008)
        v1.box(p, (xc, bc, z + .42), (length / 2 - .026, .02, .70), face)
        v1.tube(p, [(xc - .042, bc, z + .61), (xc - .040, bc + sign * .025, z + .61),
                    (xc + .040, bc + sign * .025, z + .61), (xc + .042, bc, z + .61)],
                .0065, 8, stainless)
    return z + .876


def sink(v1, craft, name, x, b, z, tile):
    p = craft.group(name)
    steel = p.spec('stainless', 'box')
    dark = p.spec('vinyl_grey', 'flat')
    v1.revolve(p, (x, b, z + .009), (0, 0, 1),
               [(0, 0), (0, .10), (.028, .137), (.032, .153), (.038, .151),
                (.038, .135), (.032, .132), (.006, .094), (.004, 0)], 32, steel)
    v1.revolve(p, (x, b, z + .015), (0, 0, 1), [(0, 0), (0, .012)], 12, dark)
    v1.tube(p, [(x, b + .18, z), (x, b + .18, z + .19), (x, b + .158, z + .224),
                (x, b + .113, z + .237), (x, b + .061, z + .221), (x, b + .050, z + .185)],
            .011, 12, steel)
    stopper = craft.group(f'{name} – drain plug')
    v1.torus(stopper, (x - .185, b, z + .008), (0, 0, 1), .016, .004, 16, 8,
             stopper.spec(tile, 'flat'))


def shelf_contents(v1, craft, x, b, z, variant):
    # Two distinct trims have different objects and placements at usable scale.
    pack = craft.group('Folded harbour pilot chart' if variant == 'a' else 'Hardbound deck log')
    v1.box(pack, (x, b, z + .011), (.242, .174, .022),
           pack.spec('fender_white' if variant == 'a' else 'canvas_navy'), v1.axes(.24))
    if variant == 'a':
        for i in range(4):
            v1.tube(pack, [(x - .071, b - .05 + .022 * i, z + .023),
                           (x + .045, b - .04 + .022 * i, z + .023)],
                    .0016, 5, pack.spec('paint_blue', 'flat'))
    else:
        v1.box(pack, (x, b, z + .022), (.159, .102, .002), pack.spec('gel_cream'))
    strap = craft.group('Clip-on weatherproof torch' if variant == 'a' else 'Brass divider')
    bright = strap.spec('orange' if variant == 'a' else 'stainless', 'flat')
    if variant == 'a':
        v1.revolve(strap, (x + .24, b, z + .032), (1, 0, 0),
                   [(0, 0), (0, .018), (.126, .018), (.131, .028), (.173, .028), (.176, 0)], 18, bright)
    else:
        for sign in (-1, 1):
            v1.tube(strap, [(x + .30, b, z + .018),
                            (x + .18, b + sign * .047, z + .006)], .005, 8, bright)


def stateroom(craft, name, x, b, z, length, width, fabric):
    bolster(craft, f'{name} bed base', x, b, z, length + .06, width + .055, .34, 'teak')
    bolster(craft, f'{name} mattress', x, b, z + .34, length, width, .165, 'cushion_white')
    bolster(craft, f'{name} quilt', x + .16, b, z + .505, length - .35, width + .018, .047, fabric, False)
    bolster(craft, f'{name} canvas pillow', x - length / 2 + .21, b, z + .505, .32,
            min(.60, width - .04), .088, 'fender_white', False)


def silhouette_contact(craft, superstructure=True):
    craft.include_faces('Hull', lambda points, spec: spec['mode'] in ('hull', 'transom')
                        or spec['tile'].startswith('deck_')
                        or spec['tile'] == 'teak' and min(p[2] for p in points) > 0.3)
    if superstructure:
        craft.include_faces('Superstructure', lambda points, spec:
                            spec['tile'] in ('deck_white', 'deck_cream', 'gel_white', 'gel_cream', 'glass'))


def motor(v1, craft):
    h = craft.body.hull
    variant = craft.body.variant
    gel = 'gel_white' if variant == 'a' else 'gel_cream'
    wood = 'teak' if variant == 'a' else 'wood'
    fabric = 'canvas_navy' if variant == 'a' else 'canvas_tan'
    salon = .83
    lower = -.19
    upper = h.sz(6.0) + 1.42
    cockpit = h.sz(12.0) - .52

    # Remove the internal deck cap and cut the full open aft saloon doorway.
    craft.drop_faces('Superstructure', lambda points, _:
                     len(points) > 8 and max(p[2] for p in points) - min(p[2] for p in points) < .001
                     and 1.3 < points[0][2] < 1.36)
    craft.cut(('Hull',), (4.51, -1.17, .79), (9.77, 1.67, 1.83))
    craft.cut(('Superstructure',), (9.54, -.66, .75), (9.81, .66, 2.78))
    # An open stairwell in the rear flybridge and a walk-through transom.
    craft.cut(('Superstructure',), (8.38, .57, 2.49), (12.14, 1.93, 3.17))
    craft.cut(('Superstructure',), (9.64, .57, 1.80), (9.81, 1.93, 2.54))
    craft.cut(('Superstructure',), (7.88, .72, upper + .01), (8.76, 1.64, upper + .80))
    craft.cut(('Gear',), (9.81, -.60, .74), (10.40, .60, 3.22))
    craft.cut(('Gear',), (11.56, -.52, .75), (12.04, .52, 1.33))
    craft.cut(('Hull',), (11.70, -.53, .73), (12.6, .53, 1.50))
    craft.cut(('Hull',), (9.48, -2.01, .94), (10.96, -1.17, 1.49))
    craft.cut(('Superstructure',), (3.30, -2.0, 1.28), (9.78, -1.19, 2.76))
    # Refit the starboard bulkhead inside the sheer to leave a clear side deck.
    panel(craft, 'Starboard salon window sill', 4.70, 9.74, -1.18, -1.12, salon, 1.89, gel)
    panel(craft, 'Forward side-deck screen', 3.66, 4.72, -1.175, -1.119, 1.725, 2.31, 'glass')
    panel(craft, 'Forward screen surround', 3.66, 4.72, -1.18, -1.112, 2.31, 2.40, gel)
    panel(craft, 'Forward salon glazing', 4.75, 6.29, -1.17, -1.135, 1.89, 2.56, 'glass')
    panel(craft, 'Aft salon glazing', 8.13, 9.71, -1.17, -1.135, 1.89, 2.56, 'glass')
    panel(craft, 'Salon sash parked half-open', 7.32, 8.13, -1.16, -1.121, 1.90, 2.56, 'glass')
    panel(craft, 'Salon sash track', 6.26, 8.13, -1.184, -1.106, 1.882, 1.921, 'alu')
    panel(craft, 'Salon sash edge and latch', 7.31, 7.36, -1.165, -1.105, 1.912, 2.56, 'alu')
    panel(craft, 'Starboard headliner rail', 4.68, 9.72, -1.21, -1.11, 2.56, 2.74, gel)
    for i, x in enumerate((4.72, 6.3, 8.12, 9.68)):
        panel(craft, f'Salon window mullion {i + 1}', x - .034, x + .034, -1.205, -1.105, 1.87, 2.58, gel)
    panel(craft, 'Aft doorway port jamb', 9.69, 9.76, .66, .74, salon, 2.74, 'stainless')
    panel(craft, 'Aft doorway starboard jamb', 9.69, 9.76, -.74, -.66, salon, 2.74, 'stainless')
    panel(craft, 'Salon threshold channel', 9.60, 9.79, -.67, .67, salon - .025, salon + .014, 'stainless')
    slab(craft, 'Salon quarter-sawn sole', 6.36, 9.72, -1.13, 1.60, salon, wood, contact_seams=(-1.045, .605))
    slab(craft, 'Port galley sole', 5.57, 6.36, .605, 1.64, salon, wood)
    stairs(v1, craft, 'Broad companionway treads', (6.36, salon), (4.58, lower), -.22, 1.65, 6, wood)
    slab(craft, 'Cabin passage sole', 3.10, 4.72, -1.41, 1.49, lower, wood)
    slab(craft, 'Forward berth sole', 2.25, 3.14, -.87, 1.00, lower, wood)
    panel(craft, 'Forward berth retaining bulkhead', 2.18, 2.24, -.96, .96, lower, 1.41, gel)
    panel(craft, 'Starboard lower lining', 3.04, 4.72, -1.45, -1.38, lower, 1.59, gel)
    panel(craft, 'Port lower lining', 3.07, 4.71, 1.45, 1.53, lower, 1.59, gel)
    stateroom(craft, 'Forward', 3.09, .65, lower, 1.68, 1.13, fabric)
    craft.box('Companionway grab rail', (5.45, -.94, 1.30), (1.37, .033, .036), 'stainless',
              radius=.012)

    bolster(craft, 'Salon port settee plinth', 8.61, 1.25, salon, 1.73, .71, .36, wood)
    bolster(craft, 'Salon leather seat cushion', 8.62, 1.25, salon + .36, 1.71, .67, .124, 'cushion_white')
    bolster(craft, 'Salon leather backrest', 8.62, 1.52, salon + .45, 1.70, .16, .41, 'cushion_white')
    bolster(craft, 'Stitched lumbar cushion', 9.15, 1.4, salon + .49, .36, .12, .22, fabric, False)
    trim_table(v1, craft, 'Salon chart table with retaining lip', 8.45, .50, salon + .72, .94, .62, wood)
    water_cup(v1, craft, 'Stainless water tumbler' if variant == 'a' else 'Off-watch ceramic cup',
              8.23, .61, salon + .72, .109 if variant == 'a' else .096, variant == 'b')
    shelf_contents(v1, craft, 8.51, .48, salon + .72, variant)
    galley_top = cabinet(v1, craft, 'Galley drawers with integrated latches', 6.81, 1.28,
                         salon, 1.48, .66, wood, 'gel_cream')
    sink(v1, craft, 'Galley sink and curved faucet', 6.42, 1.22, galley_top, 'rubber')
    water_cup(v1, craft, 'Galley enamel measure' if variant == 'a' else 'Second cabin tumbler',
              7.23, 1.25, galley_top, .082, variant == 'a')
    light = craft.group('Recessed cabin reading lamps')
    bezel = light.spec('stainless', 'flat')
    frosted = light.spec('gel_cream', 'flat')
    for x, b in ((6.65, -.72), (7.38, .77), (9.08, -.74)):
        v1.torus(light, (x, b, 2.712), (0, 0, 1), .057, .006, 24, 8, bezel)
        v1.revolve(light, (x, b, 2.708), (0, 0, 1), [(0, 0), (0, .055)], 28, frosted)
    if variant == 'a':
        rail = craft.group('Salon cup holder and marine binoculars')
        for b in (.33, .45):
            v1.revolve(rail, (8.48, b, salon + .763), (1, 0, 0),
                       [(0, .034), (.025, .032), (.045, .026), (.115, .028), (.151, .038), (.155, .033)],
                       20, rail.spec('vinyl_black', 'flat'))
            v1.revolve(rail, (8.482, b, salon + .763), (1, 0, 0),
                       [(0, 0), (0, .029)], 24, rail.spec('glass', 'flat'))
        v1.box(rail, (8.54, .39, salon + .774), (.056, .085, .045), rail.spec('rubber'))
    else:
        craft.box('Folded waterproof jacket', (9.13, 1.29, salon + .525), (.34, .28, .083),
                  'ski_blue', radius=.025)
        clock = craft.group('Salon bulkhead tide clock')
        v1.revolve(clock, (5.64, 1.32, 2.21), (1, 0, 0),
                   [(0, 0), (0, .101), (.07, .101), (.087, .085), (.087, 0)], 32, clock.spec('stainless', 'flat'))
        v1.revolve(clock, (5.728, 1.32, 2.21), (1, 0, 0),
                   [(0, 0), (0, .077)], 32, clock.spec('gel_cream', 'flat'))
        v1.tube(clock, [(5.73, 1.32, 2.21), (5.73, 1.358, 2.254)], .003, 8, clock.spec('vinyl_black', 'flat'))

    # The open swim platform connects into the cockpit and separate bridge steps.
    stairs(v1, craft, 'Transom boarding steps', (12.95, .443), (11.80, cockpit), 0, 1.02, 3, wood)
    stairs(v1, craft, 'Flybridge stair with nonslip inserts', (11.72, cockpit),
           (8.38, upper), 1.24, 1.25, 12, wood)
    stairs(v1, craft, 'Starboard side-deck steps', (10.92, cockpit),
           (9.52, h.sz(9.52)), -1.66, .80, 3, wood)
    for side in (.59, 1.89):
        rail = craft.group(f'Flybridge stair handrail {side:.2f}', contact=True)
        spec = rail.spec('stainless', 'flat')
        lead = (10.84, cockpit + 1.37) if side < 1.0 else (11.51, cockpit + .95)
        v1.tube(rail, [(lead[0], side, lead[1]), (10.05, side, (cockpit + upper) / 2 + .80),
                       (8.38, side, upper + .81)], .021, 12, spec)
    # Replace the canvas blocks behind the helm with an instrument pedestal.
    craft.cut(('Superstructure',), (5.72, -1.08, upper + .01), (7.42, -.20, upper + .99))
    helm = craft.group('Flybridge helm console and gauges', contact=True)
    console = helm.spec(gel)
    black = helm.spec('vinyl_black', 'flat')
    steel = helm.spec('stainless', 'flat')
    v1.box(helm, (6.18, -.55, upper + .46), (.50, .87, .92), console)
    v1.box(helm, (6.22, -.55, upper + .937), (.41, .82, .032), black)
    wheel = craft.group('Flybridge three-spoke wheel')
    metal = wheel.spec('stainless', 'flat')
    centre = (6.46, -.55, upper + .87)
    v1.torus(wheel, centre, (1, 0, .2), .178, .016, 40, 8, wheel.spec('rubber', 'flat'))
    for angle in (30, 150, 270):
        dy = .175 * math.cos(math.radians(angle))
        dz = .175 * math.sin(math.radians(angle)) / math.sqrt(1.04)
        v1.tube(wheel, [centre, (centre[0] - dz * .2, centre[1] + dy, centre[2] + dz)], .009, 8, metal)
    v1.revolve(wheel, centre, (1, 0, .2), [(0, .033), (.023, .032), (.025, 0)], 24, metal)
    # A diesel tachometer, fuel level and 80 psi oil gauge. The source catalog
    # is recorded in the fleet provenance. The sweep reads clockwise from
    # below-left to below-right when viewed from the helm.
    dials = (
        ('Engine tachometer', -.81, .63, .056, 'RPM X1000', ('0', '1', '2', '3', '4')),
        ('Fuel level', -.55, .76, .046, 'FUEL', ('E', '1/2', 'F')),
        ('Oil pressure', -.28, .48, .049, 'OIL PSI', ('0', '40', '80')),
    )
    for name, b, reading, extent, caption, scale_marks in dials:
        instrument = craft.group(name)
        ink = instrument.spec('gel_cream', 'flat')
        z = upper + .954
        v1.revolve(instrument, (6.19, b, z), (0, 0, 1),
                   [(0, extent), (.009, extent), (.015, extent - .004), (.009, extent - .008), (.009, 0)],
                   32, instrument.spec('stainless', 'flat'))
        v1.revolve(instrument, (6.19, b, z + .010), (0, 0, 1),
                   [(0, 0), (0, extent - .007)], 32, instrument.spec('vinyl_black', 'flat'))
        radius = extent - .012

        def dial_point(fraction, r, above):
            angle = math.radians(225 - 270 * fraction)
            return (6.19 - r * math.sin(angle), b - r * math.cos(angle), z + above)

        for i in range(9):
            fraction = i / 8
            inner = .82 if i % 2 == 0 else .91
            v1.tube(instrument, [dial_point(fraction, r, .012) for r in (radius * inner, radius)],
                    .0012 if i % 2 == 0 else .0008, 5, ink)
        for i, mark in enumerate(scale_marks):
            aft, port, level = dial_point(i / (len(scale_marks) - 1), radius * .61, .011)
            dial_text(v1, instrument, aft, port, .0065, level, mark, ink)
        dial_text(v1, instrument, 6.19 + extent + .024, b, .014, z, caption, ink)
        v1.tube(instrument, [(6.19, b, z + .015), dial_point(reading, radius * .80, .015)],
                .0024, 6, instrument.spec('orange', 'flat'))
    if variant == 'b':
        bolster(craft, 'Flybridge canvas helm stool', 7.76, -.66, upper, .40, .46, .55, fabric)
    silhouette_contact(craft)
    craft.finish(
        [(11.13, -1.24, h.sz(11.13) - .47),
         (2.72, -.87, h.sz(2.72) + .078), (2.72, .87, h.sz(2.72) + .078),
         (12.86, .0, .495)],
        (7.05, -.51, upper + .025),
        {'Aft cockpit to salon': [(11.09, -.1, cockpit), (9.37, -.1, salon), (7.80, -.33, salon)],
         'Salon to lower landing': [(7.80, -.35, salon), (6.42, -.25, salon), (4.47, -.25, lower)],
         'Crouched access to forward cabin': [(4.47, -.25, lower), (3.19, -.56, lower)],
         'Aft cockpit to flybridge': [(11.62, .14, cockpit), (11.55, 1.24, cockpit + .11),
                                      (10.05, 1.24, (cockpit + upper) / 2), (8.23, 1.23, upper),
                                      (8.19, -.03, upper), (7.48, -.10, upper), (7.05, -.51, upper)],
         'Crouched starboard walkway to foredeck': [(10.89, -1.65, cockpit + .04),
                                                    (9.36, -1.64, h.sz(9.36) + .045),
                                                    (5.10, -1.69, h.sz(5.10) + .045),
                                                    (4.12, -1.65, h.sz(4.12) + .05),
                                                    (3.26, -1.28, h.sz(3.26) + .05),
                                                    (2.64, -.47, h.sz(2.64) + .078)]})
    craft.glaze('Superstructure', 'Forward side-deck screen', 'Forward salon glazing',
                      'Aft salon glazing', 'Salon sash parked half-open')


def sail(v1, craft):
    h = craft.body.hull
    variant = craft.body.variant
    fabric = 'canvas_navy' if variant == 'a' else 'canvas_tan'
    wood = 'teak' if variant == 'a' else 'wood'
    gel = 'gel_white' if variant == 'a' else 'gel_cream'
    floor = -.32
    stair_top = 7.17
    cockpit = h.sz(stair_top) - .44 + h.camber * min(1, h.hb(stair_top) / h.hbmax) * (1 - (1.1 / h.hb(stair_top)) ** 2)

    # The trunk cap closed the original exterior-only hull. Its top remains
    # the cabin roof, while the companionway opens through the deck and dodger.
    craft.drop_faces('Superstructure', lambda points, spec: (
        spec['tile'] == gel and spec['mode'] == 'side' and len(points) > 8
        and max(z for _, _, z in points) - min(z for _, _, z in points) < .001
    ))
    craft.cut(('Hull',), (2.45, -1.04, 1.00), (6.57, 1.04, 1.56))
    craft.cut(('Hull',), (5.45, -.60, floor), (stair_top, .60, 1.57))
    craft.cut(('Superstructure',), (5.48, -.60, .45), (6.81, .60, 2.35))
    craft.cut(('Gear',), (6.50, -.50, .51), (7.9, .50, 1.64))
    slab(craft, 'Teak and holly cabin sole', 2.25, 5.68, -.88, .88, floor, wood)
    slab(craft, 'Aft guest footwell', 5.50, 7.70, -1.07, -.54, floor, wood)
    for i in range(8):
        craft.box(f'Holly sole inlay {i + 1}', (3.91, -.72 + i * .19, floor + .002),
                  (3.17, .012, .004), 'gel_cream')
    stairs(v1, craft, 'Removable companionway ladder and treads', (stair_top, cockpit),
           (5.50, floor), 0, 1.18, 5, wood)
    for b in (-.64, .64):
        frame = craft.group(f'Hatch coaming and grab handle {b:+.2f}', contact=True)
        v1.box(frame, (6.51, b, 1.05), (.06, .09, 1.09), frame.spec(wood))
        v1.tube(frame, [(6.54, b, 1.35), (6.63, b, 1.36), (6.63, b, 1.62), (6.54, b, 1.62)],
                .022, 10, frame.spec('stainless', 'flat'))
    panel(craft, 'V-berth starboard door edge', 3.08, 3.14, -.89, -.58, floor, 1.20, wood)
    panel(craft, 'V-berth port door edge', 3.08, 3.14, .57, .87, floor, 1.20, wood)
    stateroom(craft, 'Forepeak V-berth', 2.60, .59, floor, 1.10, .57, fabric)
    stateroom(craft, 'Under-cockpit berth', 7.16, -.90, floor, 1.49, .52, fabric)
    bolster(craft, 'Port salon seat base', 4.28, .71, floor, 1.73, .43, .37, wood)
    bolster(craft, 'Port salon fitted seat', 4.28, .70, floor + .37, 1.71, .43, .134, fabric)
    bolster(craft, 'Port salon back cushion', 4.28, .89, floor + .43, 1.71, .16, .38, fabric)
    trim_table(v1, craft, 'Sailboat dinette with fiddle rail', 4.38, .42, floor + .74, 1.01, .51, wood)
    water_cup(v1, craft, 'Off-watch navy enamel cup' if variant == 'a' else 'Brushed-steel sailing water cup',
              4.15, .42, floor + .74, .092, variant == 'a')
    shelf_contents(v1, craft, 4.46, .49, floor + .74, variant)
    z = cabinet(v1, craft, 'Sailboat fiddled galley cabinet', 4.79, -.94, floor, 1.18, .43, wood, gel)
    sink(v1, craft, 'Galley compact basin and water pump', 4.60, -.93, z, 'rope')
    bolster(craft, 'Chart bench starboard', 3.66, -.78, floor, .61, .40, .38,
            'vinyl_grey' if variant == 'a' else 'canvas_tan')
    # The 40-inch cockpit wheel and its shaft (reference brochure, pp. 2, 4).
    # The stand and its mark share the same floor and leave a full capsule
    # between the skipper and the raised afterdeck.
    helm_x = 9.25
    helm_floor = h.sz(helm_x) + h.camber * min(1, h.hb(helm_x) / h.hbmax) * (1 - (1.1 / h.hb(helm_x)) ** 2) - .44
    craft.drop_faces('Gear', lambda points, _: all(8.97 < x < 9.36 and abs(b) < .46 and z > .55 for x, b, z in points))
    wheel = craft.group('Auxiliary engine wheel and pedestal', contact=True)
    steel = wheel.spec('stainless', 'flat')
    wheel_x = helm_x - .54
    wheel_z = helm_floor + .85
    v1.revolve(wheel, (wheel_x - .13, 0, helm_floor), (0, 0, 1),
               [(0, .106), (.025, .105), (.04, .069), (.78, .057), (.85, .074), (.85, 0)], 28, steel)
    v1.revolve(wheel, (wheel_x - .13, 0, wheel_z), (1, 0, 0),
               [(0, .043), (.135, .044), (.16, .035), (.16, 0)], 20, steel)
    v1.torus(wheel, (wheel_x, 0, wheel_z), (1, 0, 0), .499, .009, 64, 8, steel)
    for i in range(6):
        angle = math.tau * i / 6
        v1.tube(wheel, [(wheel_x, 0, wheel_z), (wheel_x, .499 * math.cos(angle), wheel_z + .499 * math.sin(angle))],
                .006, 6, steel)
    lever = craft.group('Pedestal auxiliary throttle lever')
    v1.tube(lever, [(wheel_x - .13, -.07, wheel_z - .11), (wheel_x - .12, -.115, wheel_z + .015)],
            .009, 8, lever.spec('stainless', 'flat'))
    v1.revolve(lever, (wheel_x - .12, -.115, wheel_z), (0, 0, 1),
               [(0, .016), (.03, .019), (.047, .014), (.049, 0)], 16, lever.spec('rubber', 'flat'))
    aft_step = h.sz(10.33) + .045
    craft.cut(('Hull',), (9.57, -.55, helm_floor - .015), (10.35, .55, aft_step + .12))
    stairs(v1, craft, 'Companion steps at the stern gate', (10.33, aft_step),
           (9.59, helm_floor), 0, 1.10, 3, wood)
    silhouette_contact(craft)
    craft.finish(
        [(5.06, -1.46, h.sz(5.06) + .055), (5.06, 1.46, h.sz(5.06) + .055),
         (10.32, 0, aft_step + .015), (2.19, -.67, h.sz(2.19) + .06)],
        (helm_x, 0, helm_floor + .008),
        {'Stern boarding gate to wheel': [(10.32, 0, aft_step), (9.95, 0, (helm_floor + aft_step) / 2),
                                         (9.59, 0, helm_floor), (helm_x, 0, helm_floor)],
         'Cockpit to main cabin': [(7.42, .01, cockpit), (7.15, .01, cockpit), (6.18, .01, .09),
                                   (5.47, .01, floor), (4.91, -.21, floor), (3.55, -.17, floor)],
         'Crouched access to V-berth': [(3.55, -.17, floor), (3.13, -.17, floor), (2.63, -.16, floor)],
         'Starboard deck to foredeck': [(5.06, -1.46, h.sz(5.06)), (3.88, -1.38, h.sz(3.88)),
                                         (2.91, -1.15, h.sz(2.91)), (2.36, -.77, h.sz(2.36)),
                                         (1.60, -.47, h.sz(1.60)), (1.45, -.12, h.sz(1.45))]})
    craft.glaze('Superstructure')
