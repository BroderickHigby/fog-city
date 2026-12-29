// Overhead line for any streetcar track (pure: no three.js, no DOM). Shared by the Wharf loop
// (../wharf-streetcar/) and meant for the Embarcadero and Market St later (Market keeps its own span
// wires in ../upper-market/ for now). Bracket-arm poles stand on the curb side of the track, on the
// sidewalk: a pole is set only where `free(x, z)` holds at its foot and 0.55 m toward the road, so it
// never stands on asphalt (street-fixes/poles-off-road.mjs `createPoleCheck`), in a building, by street
// furniture or under a street tree. The arm reaches to the track; a hanger drops to the contact wire.
//
// A track is { length, at(s) => { x, z, tx, tz }, bend(s) => radians per metre }; offsets u are metres
// to the right of travel (x - tz * u, z + tx * u).

export const OVERHEAD = Object.freeze({
  /** contact wire over the rail, arm and pole top over the pole's foot (as the Embarcadero, streetcar/layout.mjs) */
  wire: 5.6, arm: 6.25, top: 6.6,
  /** pole spacing on the straight and round a curve; how far a pole may slide along to find room */
  every: 30, curve: 14, slide: 10,
  /** a pole stands this far to the side of the track at most, and keeps this much sidewalk toward the road */
  reach: 9, foot: 0.55,
  /** the cab meets a pole as a fixed circle */
  radius: 0.2,
});

const right = (p, u) => [p.x - p.tz * u, p.z + p.tx * u];

/**
 * Poles along `track` on `side` (+1 right of travel, -1 left). free(x, z): the ground there may take a pole.
 * Returns [{ s, x, z, u, hx, hz }]: the foot, its offset, and the point over the track the arm reaches.
 */
export function placePoles(track, free, { side = 1, from = 0, to = track.length, closed = false } = {}) {
  const O = OVERHEAD, poles = [];
  const fits = (s) => {
    const p = track.at(s);
    for (let u = 2.4; u <= O.reach; u += 0.25) {
      const [x, z] = right(p, side * u), [rx, rz] = right(p, side * (u - O.foot));
      if (free(x, z) && free(rx, rz)) return { s, x, z, u: side * u, hx: p.x, hz: p.z };
    }
    return null;
  };
  const span = (s) => (Math.abs(track.bend(s)) > 0.02 ? O.curve : O.every);
  let s = from;
  const last = closed ? to - O.curve * 0.6 : to;
  while (s <= last) {
    let got = null;
    for (let k = 0; k <= O.slide && !got; k += 1) for (const d of k ? [-k, k] : [0]) {
      const t = s + d;
      if (t < from || t > to || (poles.length && t <= poles[poles.length - 1].s + 4)) continue;
      if ((got = fits(t))) break;
    }
    if (got) poles.push(got);
    s = (got ? got.s : s) + span(got ? got.s : s);
  }
  return poles;
}

/** The contact wire: points over the track centre every `step` m (its height is the caller's rail top + OVERHEAD.wire). */
export function wireLine(track, { step = 3, from = 0, to = track.length, closed = false } = {}) {
  const n = Math.max(1, Math.ceil((to - from) / step)), out = [];
  for (let i = 0; i <= n; i++) { const p = track.at(from + ((to - from) * i) / n); out.push([p.x, p.z]); }
  if (closed) out[out.length - 1] = out[0];
  return out;
}

/** Fixed circles for the cab's obstacles, within `reach` m of a point. */
export function poleCircles(poles, point, reach = 40) {
  const out = [];
  for (const p of poles) if (Math.abs(p.x - point.x) < reach && Math.abs(p.z - point.z) < reach) out.push({ x: p.x, z: p.z, r: OVERHEAD.radius, person: false, pole: true });
  return out;
}
