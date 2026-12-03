// Kites over Marina Green. Pure: where each kite flies at a time, and its shape.
// Marina Green is the city's kite field (SOURCES.md: the kite festival photograph). The wind is the usual
// westerly, so each kite stands east of its anchor on a line that leans with the wind.
export const WIND = Object.freeze([.985, .17]);   // unit, blowing toward the east and a little south (+x, +z)

// The lawn strip, from waterfront/landscape/surfaces.json (site marina, first meadow), south and north edges.
const SOUTH = [[-3770, -1239], [-4257, -1162]], NORTH = [[-3748, -1309], [-4271, -1229]];
const edge = (line, x) => line[0][1] + (line[1][1] - line[0][1]) * (x - line[0][0]) / (line[1][0] - line[0][0]);
/** A point on the lawn: x in metres, `across` 0 (boulevard edge) to 1 (bay edge). */
export const lawnPoint = (x, across) => [x, edge(SOUTH, x) + (edge(NORTH, x) - edge(SOUTH, x)) * across];

// kind: diamond | delta | box | sled. span in metres, line in metres, lift = line angle above the ground (degrees).
export const KITES = Object.freeze([
  { kind: 'diamond', x: -3945, across: .62, span: 2.0, line: 46, lift: 52, colors: ['#d8412f', '#f3c13a'], tail: 5.5 },
  { kind: 'delta', x: -3985, across: .4, span: 4.3, line: 70, lift: 44, colors: ['#1f6fb5', '#f4f1e6', '#e2572b'], tail: 7 },
  { kind: 'sled', x: -4035, across: .7, span: 3.5, line: 58, lift: 57, colors: ['#7b3fa1', '#f1b93a'], tail: 0 },
  { kind: 'diamond', x: -4070, across: .3, span: 1.8, line: 38, lift: 48, colors: ['#2f9e6a', '#f4f1e6'], tail: 4.5 },
  { kind: 'delta', x: -4120, across: .55, span: 5.7, line: 92, lift: 50, colors: ['#e2572b', '#f6d24a', '#1f2f5a'], tail: 10 },
  { kind: 'box', x: -4165, across: .75, span: 1.9, line: 64, lift: 42, colors: ['#e33d6a', '#f4f1e6'], tail: 0 },
  { kind: 'diamond', x: -4200, across: .35, span: 2.2, line: 52, lift: 55, colors: ['#f08a24', '#27405e'], tail: 6 },
  { kind: 'delta', x: -4015, across: .2, span: 3.2, line: 44, lift: 40, colors: ['#27a3a8', '#f4f1e6', '#d8412f'], tail: 5 },
  { kind: 'sled', x: -4238, across: .6, span: 4.6, line: 80, lift: 47, colors: ['#d8412f', '#f4f1e6'], tail: 0 },
]);

/** Where kite i is at time t (seconds): { anchor: [x, z], x, y (above the anchor's ground), z, yaw, roll, pitch }. */
export function kitePose(kite, i, t) {
  const anchor = lawnPoint(kite.x, kite.across);
  const a = t * (.31 + .05 * (i % 3)) + i * 2.1;
  const lift = (kite.lift + 5 * Math.sin(a * .7 + i)) * Math.PI / 180, swing = .16 * Math.sin(a) + .05 * Math.sin(a * 2.3 + 1);
  const out = kite.line * Math.cos(lift), side = kite.line * swing;
  return {
    anchor,
    x: anchor[0] + WIND[0] * out - WIND[1] * side, z: anchor[1] + WIND[1] * out + WIND[0] * side,
    y: kite.line * Math.sin(lift),
    yaw: Math.atan2(WIND[0], WIND[1]) + swing * .8, pitch: (Math.PI / 2 - lift) * .75, roll: .32 * Math.cos(a) + .08 * Math.sin(a * 3.1),
  };
}
