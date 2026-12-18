// The California St cable car line for the California jump (owner, 2026-12-01). Pure: no three.js, no DOM.
//
// Real line (Wikipedia, "San Francisco cable car system", California Street line): along California St from
// Drumm St (Market St) west over Nob Hill to Van Ness Ave, two tracks the whole way, double-ended cars, cable
// speed 9.5 mph (4.25 m/s). The game's road graph carries California St; this module lays the two tracks on it
// from the Drumm St node to the Jones St node (the stretch the jump's cameras see) and poses a car on them.
//
// Frame: the westbound route (route.mjs makeRoute), s = 0 at the Drumm St node, heading west up the hill.
// The westbound (uphill) track lies TRACK m right of the centre line (north side), the eastbound one TRACK m left.
import { buildItinerary, makeRoute } from '../route.mjs';

export const LINE_NODES = Object.freeze({ drumm: 'n30049000', grant: 'n24751000', stockton: 'n24980000', powell: 'n25002000', mason: 'n25073000', jones: 'n25091000' });
/** Track centre from the street centre line (m), the cable speed (m/s), the car (m: length, truck half spacing). */
export const LINE = Object.freeze({ track: 1.75, gauge: 1.067, speed: 4.25, length: 9.2, trucks: 2.6, railTop: 0.245 });

/** California St westbound, Drumm St to Jones St: { route, marks } (marks: route metre of each node). */
export function californiaLine(roads) {
  const names = ['drumm', 'grant', 'stockton', 'powell', 'mason', 'jones'];
  const it = buildItinerary(roads, names.map((k) => [LINE_NODES[k], 'California St at ' + k]), [-6200, 450, -1750, 600]);
  const route = makeRoute(it);
  const marks = Object.fromEntries(it.districts.map((d, i) => [names[i], d.s]));
  return { route, marks };
}

/**
 * A car on the line at route metre s (its centre), on the westbound track (`side` +1) or the eastbound one (-1),
 * facing uphill (west) or down: { x, y (rail top), z, heading, pitch, tx, tz } (tx, tz: unit vector to its front).
 */
export function carPose(route, ground, s, { side = 1, uphill = true, lift = LINE.railTop } = {}) {
  const off = side * LINE.track, h = LINE.trucks, dir = uphill ? 1 : -1;
  const a = route.at(s - dir * h, off), b = route.at(s + dir * h, off), c = route.at(s, off);
  const ya = ground(a.x, a.z) + lift, yb = ground(b.x, b.z) + lift;
  const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
  return { x: c.x, y: (ya + yb) / 2, z: c.z, heading: Math.atan2(dx, -dz), pitch: Math.atan2(yb - ya, l), tx: dx / l, tz: dz / l };
}
