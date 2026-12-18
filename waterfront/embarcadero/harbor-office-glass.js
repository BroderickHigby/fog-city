import { officeGlassCurve, officeFoldedCoping } from './harbor-office-site.mjs';

// The 2023 waterfront photograph and Jones Product elevation show a glazed
// addition above the three stone office bays. Stations here run south to north.
const mullionStations = [0, 44, 79, 130, 193, 254, 307, 369, 432, 483, 515, 560];
const blindDrops = [0, .70, 1.80, .16, 2.12, .36, 1.51, .10, 2.03, .68, .20];

export function addOfficeGlass(kit, width, datum) {
  const { face, box, panel } = kit;
  const y = height => datum + height;
  // The USGS 2023 point cloud is tied to the same pavement datum as the kit.
  // The uniformly spaced sections of the drawing do not resolve this setback.
  const surveyed = absoluteHeight => absoluteHeight - 3.27;
  const front = 1.24;
  const back = 5.62;
  const shoulder = .10;
  const sill = surveyed(15.00);
  const middle = 13.59;
  const spring = surveyed(19.75);
  const stations = mullionStations.map(station =>
    shoulder + (width - 2 * shoulder) * station / 560
  );

  const trim = 0x344e52;
  const rail = 0xe3dbca;
  const sillStone = 0xbca884;
  const glassColors = [0x458690, 0x528692, 0x438893, 0x568e97, 0x4d8992];
  const relativeProfile = points => points.map(([height, d]) => [surveyed(height), d]);
  const curve = relativeProfile(officeGlassCurve);
  const foldedCoping = relativeProfile(officeFoldedCoping);

  function curvedBand(kind, color, x0, x1, profile, offset = 0) {
    for (let i = 0; i + 1 < profile.length; i++) {
      const [h0, d0] = profile[i], [h1, d1] = profile[i + 1];
      face(kind, color, [
        [x0, y(h0), d0 - offset], [x1, y(h0), d0 - offset],
        [x1, y(h1), d1 - offset], [x0, y(h1), d1 - offset],
      ]);
    }
  }

  // The reveal has a complete sill, two party returns and a closed roof.
  // The floor behind the parapet sits below the line of the visible glazing.
  box('stone', sillStone, 0, width, y(sill), y(sill + .08), -.025, front + .31);
  box('metal', trim, .025, width - .025, y(sill + .08), y(sill + .13), front - .038, front + .20);
  for (const [a, b] of [[0, shoulder], [width - shoulder, width]]) {
    const north = b === width;
    const edgeDepth = north ? .22 : 1.09;
    const brick = north ? 0x985b49 : 0x815144;
    box('brick', brick, a, b, y(sill), y(spring), edgeDepth, back + .12);
    const endTop = surveyed(north ? 20.99 : 20.83);
    panel('brick', brick, a, b, y(spring), y(endTop), edgeDepth);
    // One continuous outline avoids coincident faces on the narrow party
    // blades. The northern edge alone projects toward the street wall.
    const profile = [[endTop,edgeDepth],[endTop,1.77],...foldedCoping.slice(5),
      [surveyed(20.485),back + .12]];
    for (let i = 0; i + 1 < profile.length; i++) {
      const [h0, d0] = profile[i], [h1, d1] = profile[i + 1];
      for (const x of [a, b]) {
        face('brick', brick, [
          [x, y(spring), d0], [x, y(spring), d1],
          [x, y(h1), d1], [x, y(h0), d0],
        ]);
      }
      face('metal', trim, [[a,y(h0),d0],[b,y(h0),d0],[b,y(h1),d1],[a,y(h1),d1]]);
    }
  }

  // Thin field-dependent roller shades sit inside clear glazing. The lower
  // storey ends in solid jamb returns at the narrow first and last field.
  for (let i = 0; i + 1 < stations.length; i++) {
    const l = stations[i], r = stations[i + 1], col = glassColors[i % glassColors.length];
    if (i === 0 || i === stations.length - 2) {
      box('brick', i === 0 ? 0x846048 : 0x986a52, l, r, y(sill + .08), y(middle), front + .024, front + .38);
    } else {
      panel('curtain', col, l, r, y(sill + .11), y(middle), front);
      box('metal', trim, l, r, y(12.80), y(12.847), front - .021, front + .073);
    }
    panel('curtain', col, l, r, y(middle), y(spring), front);
    curvedBand('curtain', 0x86aeb2, l, r, curve);
    if (blindDrops[i] > .15) {
      const bottom = spring - blindDrops[i];
      panel('room', [0x617476, 0x77827b, 0x535f61][i % 3],
        l + .048, r - .048, y(bottom), y(spring - .12), front + .41);
      box('metal', 0x536363, l + .045, r - .045, y(bottom), y(bottom + .025),
        front + .38, front + .43);
    }
  }
  for (const x of stations) {
    box('metal', trim, x - .023, x + .023, y(sill + .09), y(spring), front - .036, front + .093);
    curvedBand('metal', 0x729294, x - .022, x + .022, curve, .016);
  }
  box('metal', 0x354d51, shoulder, width - shoulder, y(middle - .056), y(middle + .061), front - .033, front + .19);
  box('metal', 0x64898c, shoulder, width - shoulder, y(spring - .018), y(spring + .018), front - .022, front + .04);

  // Shared office enclosure and sparse partitions give the bays true depth at
  // oblique camera angles. Only a few inner work surfaces are lit at night.
  box('room', 0x676b65, shoulder, width - shoulder, y(10.76), y(10.87), front + .14, back + .12);
  box('room', 0x777b70, shoulder, width - shoulder, y(middle - .03), y(middle + .11), front + .18, back + .12);
  box('room', 0x535c5d, shoulder, width - shoulder, y(10.87), y(surveyed(20.485)), back, back + .14);
  for (const [base, top, divisions] of [
    [10.87, middle - .03, [stations[4], stations[8]]],
    [middle + .11, 17.19, [stations[3], stations[7]]],
  ]) {
    for (const x of divisions) {
      box('room', 0x636d6a, x - .055, x + .055, y(base), y(top), 2.85, back + .02);
    }
  }

  function workstation(x, base, depth, occupied) {
    box('wood', 0x7d6e5b, x - .70, x + .70, y(base + .70), y(base + .76), depth, depth + .72);
    for (const end of [x - .62, x + .49]) {
      box('metal', 0x44504f, end, end + .08, y(base), y(base + .70), depth + .10, depth + .61);
    }
    box('metal', 0x303a39, x - .30, x + .30, y(base + .86), y(base + 1.24), depth + .05, depth + .12);
    box('metal', 0x3c4747, x - .035, x + .035, y(base + .76), y(base + .88), depth + .08, depth + .13);
    panel(occupied ? 'shade' : 'room', occupied ? 0x929d91 : 0x394847,
      x - .27, x + .27, y(base + .89), y(base + 1.21), depth + .046);
    const chair = x + .13;
    box('room', 0x48514c, chair - .23, chair + .23, y(base + .46), y(base + .54), depth + .84, depth + 1.29);
    box('room', 0x414b49, chair - .21, chair + .21, y(base + .54), y(base + .97), depth + 1.20, depth + 1.29);
    box('metal', 0x384344, chair - .045, chair + .045, y(base), y(base + .46), depth + 1.01, depth + 1.10);
  }
  for (const [base, desks] of [
    [10.87, [[.22, 1.30, false], [.47, 1.58, true], [.78, 1.75, false]]],
    [middle + .11, [[.17, 1.45, true], [.48, 1.62, false], [.77, 1.34, false]]],
  ]) {
    for (const [fraction, depth, occupied] of desks) {
      workstation(width * fraction, base, depth + 1.00, occupied);
    }
  }
  // Recessed task lighting, with wood perimeter and solid backing, appears only
  // in the southern upper office and center lower office. Glass remains unlit.
  for (const [fraction, h] of [[.18, 15.53], [.49, 12.45]]) {
    const x = width * fraction;
    box('wood', 0x796e5f, x - .68, x + .68, y(h - .34), y(h + .34), back - .10, back);
    panel('shade', 0xb99e74, x - .56, x + .56, y(h - .25), y(h + .25), back - .105);
    box('glow', 0xe0c794, x - .51, x + .51, y(h + .27), y(h + .30), back - .20, back - .08);
  }

  // The rounded crown descends into the lower flat membrane behind it. The
  // latter starts at d=3.80 in the adjacent roof mesh; the short overlap is
  // 5mm below that membrane. This closure also stops upwards office rays.
  // The high lidar returns include the open guard. The real eave shows a
  // thin blue glint followed by a warm folded apron, a cream hem and air
  // between steel tubes, rather than solid continuous glass up to the rail.
  curvedBand('metal', 0x635342, 0, width, foldedCoping.slice(0, 2));
  curvedBand('metal', 0xe2c791, 0, width, foldedCoping.slice(1, 4));
  curvedBand('metal', 0xd8b880, 0, width, foldedCoping.slice(3, 7));
  curvedBand('metal', 0xebd6b0, 0, width, foldedCoping.slice(6, 9));
  curvedBand('metal', 0x74796f, 0, width, foldedCoping.slice(8));
  // Raised folded laps return into the back of the coping, with just enough
  // relief to catch oblique light without a stripe of painted joints.
  for (let i = 1; i < 8; i++) {
    const x = width * i / 8;
    curvedBand('metal', 0xbe9868, x - .021, x, foldedCoping.slice(1, 8), .015);
    curvedBand('metal', 0xe6cda3, x, x + .019, foldedCoping.slice(1, 8), .013);
  }
  box('room', 0x575f59, 0, width, y(surveyed(20.34)), y(surveyed(20.43)), 3.38, back + .14);

  // Each hollow rail throws a different highlight across the folded fascia.
  // Its inclined stanchion lands on the rear return, leaving actual daylight
  // between bars. Highest crest stays at y21.724 at around d2.5.
  function guardTube(height, d, radius) {
    for (let i = 0; i < 8; i++) {
      const a = Math.PI * i / 4, b = Math.PI * (i + 1) / 4;
      const y0 = y(surveyed(height + radius * Math.sin(a)));
      const y1 = y(surveyed(height + radius * Math.sin(b)));
      const d0 = d + radius * Math.cos(a), d1 = d + radius * Math.cos(b);
      face('metal', rail, [[.16,y0,d0],[width-.16,y0,d0],[width-.16,y1,d1],[.16,y1,d1]]);
    }
  }
  for (const [height, depth, r] of [[21.227,2.06,.023],[21.461,2.28,.023],[21.695,2.50,.029]]) {
    guardTube(height, depth, r);
  }
  for (let i = 0; i <= 9; i++) {
    const x = .25 + (width - .50) * i / 9;
    const h0=y(surveyed(20.99)), h1=y(surveyed(21.714));
    for (const u of [x-.024,x+.024]) {
      face('metal', rail, [[u,h0,1.88],[u,h0,1.94],[u,h1,2.54],[u,h1,2.48]]);
    }
    face('metal', rail, [[x-.024,h0,1.88],[x+.024,h0,1.88],[x+.024,h1,2.48],[x-.024,h1,2.48]]);
    face('metal', rail, [[x-.024,h1,2.54],[x+.024,h1,2.54],[x+.024,h0,1.94],[x-.024,h0,1.94]]);
  }
}
