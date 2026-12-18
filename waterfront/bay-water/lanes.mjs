// Fixed lanes for the Bay's working and pleasure boats. Pure data and arithmetic (no three.js),
// so the spec can check every lane against the sim's shore lines.
// Frame: metres, origin at the Ferry Building clock tower, +x east, +z south. Heading: compass
// radians (clockwise from north); a model whose bow faces -z takes rotation.y = -heading.
//
// kind: 'ferry' (the catamaran from waterfront/ferries/model.js), 'ship' (a container ship),
// 'sail' (the harbor's 10 m sloop under sail), 'motor' (the harbor's 11 m cruiser).
// mode 'pingpong': out along the points and back, turning at each end over `turn` seconds.
// mode 'loop': a closed ellipse (centre, radii, rotation) sailed at constant speed.
// phase: where the boat is at t = 0, as a share of its cycle (chosen so the postcard cameras
// see a boat in the first minutes after the page loads).

export const LANES = Object.freeze([
  // Ferry Building to Sausalito: north past Pier 39, south and west of Alcatraz.
  { id: 'ferry-sausalito', kind: 'ferry', mode: 'pingpong', speed: 7.5, turn: 50, phase: 0.04,
    points: [[420, -330], [380, -1000], [-200, -2050], [-1300, -2700], [-2350, -3050], [-3400, -3850], [-4800, -5050], [-6700, -6400]] },
  // Ferry Building to the East Bay: under the west span of the Bay Bridge.
  { id: 'ferry-east-bay', kind: 'ferry', mode: 'pingpong', speed: 7.5, turn: 50, phase: 0.62,
    points: [[430, -250], [900, -260], [1500, 120], [2300, 700], [3500, 1050], [5200, 1150]] },
  // Container ships: in through the Golden Gate, south of Alcatraz, under the west span to Oakland.
  { id: 'ship-inbound', kind: 'ship', mode: 'pingpong', speed: 5.5, turn: 240, phase: 0.1186,
    points: [[-12800, -2250], [-9600, -2420], [-7460, -2560], [-5600, -2700], [-3900, -2780], [-2700, -2720],
      [-1450, -2420], [-250, -1800], [850, -750], [1350, -180], [2200, 520], [3700, 640], [5800, 50]] },
  { id: 'ship-outbound', kind: 'ship', mode: 'pingpong', speed: 5.5, turn: 240, phase: 0.6,
    points: [[-12800, -2350], [-9600, -2520], [-7480, -2680], [-5600, -2830], [-3900, -2900], [-2700, -2840],
      [-1450, -2540], [-250, -1920], [900, -950], [1500, -390], [2300, 330], [3700, 540], [5800, -50]] },
  // Sloops reaching and tacking inside the Golden Gate, off the Marina and off Aquatic Park.
  { id: 'sail-crissy', kind: 'sail', mode: 'loop', speed: 3.2, phase: 0.5, centre: [-7300, -2150], radii: [300, 150], rotate: 0.12 },
  { id: 'sail-marina', kind: 'sail', mode: 'loop', speed: 3.0, phase: 0.25, centre: [-4600, -1860], radii: [380, 130], rotate: -0.08 },
  { id: 'sail-aquatic', kind: 'sail', mode: 'loop', speed: 3.4, phase: 0.3, centre: [-3350, -2250], radii: [380, 210], rotate: 0.2 },
  // gg-air: the weekend fleet between the Golden Gate and Alcatraz, as the aerial photographs show
  // it: a dozen sloops on short reaches and three motor boats, at the far tier from the air.
  // Most sail in the strait itself, inside and outside the bridge; a few toward Alcatraz.
  ...[[-6950, -2650, 220, 100, 0.3], [-6700, -2100, 230, 90, -0.1], [-7050, -3100, 200, 90, 0.2],
    [-6600, -3300, 260, 100, 0.05], [-7950, -2250, 260, 110, -0.15], [-8350, -2750, 300, 120, 0.25],
    [-7900, -3050, 240, 100, 0.1], [-6300, -2650, 240, 90, -0.2], [-5400, -3100, 320, 130, -0.15],
    [-4700, -3300, 300, 140, 0.1], [-6950, -1950, 160, 70, 0.05], [-5800, -2400, 280, 100, 0.05]]
    .map(([x, z, a, b, r], i) => ({ id: `sail-fleet-${i + 1}`, kind: 'sail', mode: 'loop', speed: 2.6 + (i % 4) * 0.35,
      phase: (i * 0.383) % 1, centre: [x, z], radii: [a, b], rotate: r })),
  { id: 'motor-gate', kind: 'motor', mode: 'pingpong', speed: 7, turn: 40, phase: 0.55,
    points: [[-4300, -1900], [-5500, -2300], [-6700, -2480], [-7150, -2380]] },
  { id: 'motor-tour', kind: 'motor', mode: 'pingpong', speed: 6, turn: 40, phase: 0.3,
    points: [[-3000, -2350], [-4500, -2950], [-6500, -3150], [-7050, -2950]] },
  { id: 'motor-north', kind: 'motor', mode: 'pingpong', speed: 8, turn: 40, phase: 0.8,
    points: [[-3300, -2700], [-4000, -3300], [-5200, -3800], [-6300, -3550]] },
  // A cruiser out of the Marina to Alcatraz and back.
  { id: 'motor-alcatraz', kind: 'motor', mode: 'pingpong', speed: 5, turn: 45, phase: 0.2,
    points: [[-4250, -1820], [-3600, -2150], [-2900, -2780], [-2450, -3100]] },
]);

export const SIZE = Object.freeze({
  ferry: { length: 41, beam: 11.4, wake: 1 },
  ship: { length: 262, beam: 32, wake: 0.85 },
  sail: { length: 10, beam: 3.3, wake: 0.55 }, // gg-air: 0.35, too faint to read from the air
  motor: { length: 11, beam: 3.9, wake: 0.75 },
});

// Wind over the Bay comes from the west through the Golden Gate (compass bearing it blows from).
export const WIND_FROM = (275 * Math.PI) / 180;

/** A pingpong lane as a smooth polyline with arc lengths. */
export function laneTrack(lane) {
  let pts = lane.points.map(([x, z]) => [x, z]);
  for (let k = 0; k < 3; k++) { // Chaikin corner cutting, ends kept
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
      out.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25], [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, s, length: s[s.length - 1] };
}

function along(track, d) {
  const { pts, s, length } = track;
  const t = Math.max(0, Math.min(length, d));
  let lo = 0, hi = s.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m] <= t) lo = m; else hi = m; }
  const u = (t - s[lo]) / Math.max(1e-6, s[hi] - s[lo]);
  return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * u, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * u];
}

const smooth = (x) => x * x * (3 - 2 * x);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Seconds for one full cycle of a lane. */
export function laneCycle(lane, track = lane.mode === 'pingpong' ? laneTrack(lane) : null) {
  if (lane.mode === 'loop') return ellipsePerimeter(lane.radii) / lane.speed;
  return 2 * (track.length / lane.speed + lane.turn);
}

function ellipsePerimeter([a, b]) { // Ramanujan
  const h = ((a - b) / (a + b)) ** 2;
  return Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
}

/**
 * Where a boat is at time t (seconds): { x, z, heading, speed, tack }.
 * tack: +1 when the wind comes over the starboard side (sails swing to port), -1 otherwise.
 */
export function boatState(lane, t, track = lane.mode === 'pingpong' ? laneTrack(lane) : null) {
  const cycle = laneCycle(lane, track);
  const c = (((t / cycle + lane.phase) % 1) + 1) % 1 * cycle;
  let x, z, heading, speed = lane.speed;
  if (lane.mode === 'loop') {
    const [cx, cz] = lane.centre, [a, b] = lane.radii, r = lane.rotate ?? 0;
    // constant speed: walk the angle in proportion to the perimeter share (close enough for b/a > 0.3)
    const th = (c / cycle) * Math.PI * 2;
    const ex = a * Math.cos(th), ez = b * Math.sin(th);
    const tx = -a * Math.sin(th), tz = b * Math.cos(th);
    const cr = Math.cos(r), sr = Math.sin(r);
    x = cx + ex * cr - ez * sr; z = cz + ex * sr + ez * cr;
    const dx = tx * cr - tz * sr, dz = tx * sr + tz * cr;
    heading = Math.atan2(dx, -dz);
  } else {
    const L = track.length, run = L / lane.speed, T = lane.turn;
    const look = Math.min(60, L / 4);
    const dirAt = (d) => { const p = along(track, d + look), q = along(track, d - look); return Math.atan2(p[0] - q[0], -(p[1] - q[1])); };
    if (c < run) { const d = c * lane.speed; [x, z] = along(track, d); heading = dirAt(d); }
    else if (c < run + T) { [x, z] = along(track, L); const k = smooth((c - run) / T); heading = dirAt(L) + Math.PI * k; speed = lane.speed * 0.15; }
    else if (c < 2 * run + T) { const d = L - (c - run - T) * lane.speed; [x, z] = along(track, d); heading = dirAt(d) + Math.PI; }
    else { [x, z] = along(track, 0); const k = smooth((c - 2 * run - T) / T); heading = dirAt(0) + Math.PI * (1 + k); speed = lane.speed * 0.15; }
  }
  heading = wrapAngle(heading);
  const tack = wrapAngle(WIND_FROM - heading) >= 0 ? 1 : -1;
  return { x, z, heading, speed, tack };
}

/** Points along a lane for checks (every `step` metres). */
export function laneSamples(lane, step = 25) {
  if (lane.mode === 'loop') {
    const out = [];
    for (let i = 0; i < 96; i++) { const s = boatState({ ...lane, phase: 0 }, (i / 96) * laneCycle(lane)); out.push([s.x, s.z]); }
    return out;
  }
  const tr = laneTrack(lane), out = [];
  for (let d = 0; d <= tr.length; d += step) out.push(along(tr, d));
  return out;
}
