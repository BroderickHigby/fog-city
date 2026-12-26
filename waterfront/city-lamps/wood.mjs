// Wooden poles and their wires, pure data (no three.js).
//
// In the districts whose power lines still hang over the street, the lamps of one side of a street sit on brown
// wooden poles with crossarms (photos of the Outer Sunset, 2026-12-24). They are the same posts as the city's
// other lamps (posts.mjs): the same place, the same light, met and broken by the cab in the same way. Only the
// look differs, and wires run from pole to pole and across the street to the houses.
import { circleBlockedBand, meshGroundHeight } from '../../src/sim/world.ts';
import { rand01 } from '../../src/render/hash.ts';
import { districtLookup } from '../street-life/plan.mjs';

export const WOOD_DISTRICTS = Object.freeze(['Sunset/Parkside', 'Inner Sunset', 'Outer Richmond', 'Inner Richmond',
  'Castro/Upper Market', 'Noe Valley', 'Bernal Heights', 'Mission', 'Potrero Hill', 'Glen Park', 'Excelsior', 'Outer Mission',
  'Portola', 'Visitacion Valley', 'Oceanview/Merced/Ingleside', 'Bayview Hunters Point']);
/** A wider road than this is a boulevard, with metal lamps and its wires under the ground (m). */
const WIDE_M = 20;
const NO_WIRES = /great highway|sunset blvd|market st|dolores st/i;
/** The pole, over the curb (m): its top, the two crossarms, the phone lines and where the house wires leave. */
export const POLE = Object.freeze({ top: 11.2, arm: 10.6, arm2: 9.7, phone: 8.1, house: 8.7, half: 1.15 });
/** The next pole along the street is this far at most, and this much out of line at most (m). */
const SPAN_M = 85, LINE_M = 5;
const HOUSE_REACH_M = 27, HOUSE_WIRE_M = 5.2;

/** districts: districts.json. Returns wood(lamp): does this lamp sit on a wooden pole? Kept on the lamp. */
export function woodPoles(roads, districts) {
  const at = districtLookup(districts), names = new Set(WOOD_DISTRICTS), sides = new Map();
  const sideOf = (name) => sides.get(name) ?? (sides.set(name, rand01(name) < 0.5 ? 1 : -1), sides.get(name));
  return (l) => {
    if (l.wood !== undefined) return l.wood;
    const e = roads.edges[l.edge], name = e.name ?? '';
    // One side of a street for its whole length, whichever way its pieces were drawn.
    const side = Math.abs(l.nx) > Math.abs(l.nz) ? Math.sign(l.nx) : Math.sign(l.nz);
    return (l.wood = e.widthM <= WIDE_M && !NO_WIRES.test(name) && side === sideOf(name) && names.has(at(l.x, l.z)));
  };
}

/** The pole a wire goes on to from `l`: the nearest one ahead on the same line, or null. `near(x, z, r)`: poles. */
export function nextPole(l, near) {
  // (ahead is always the same way along a street, so two poles never both reach for each other)
  let dx = -l.nz, dz = l.nx;
  if (Math.abs(dx) > Math.abs(dz) ? dx < 0 : dz < 0) { dx = -dx; dz = -dz; }
  let best = null, far = SPAN_M;
  for (const o of near(l.x, l.z, SPAN_M)) {
    const ahead = (o.x - l.x) * dx + (o.z - l.z) * dz, out = Math.abs((o.x - l.x) * l.nx + (o.z - l.z) * l.nz);
    if (ahead > 8 && ahead < far && out < LINE_M && o.nx * l.nx + o.nz * l.nz > 0.8) { best = o; far = ahead; }
  }
  return best;
}

/** The first wall from a post at `height` over its foot: along its normal (`way` 1: away from the road), `shift` m aside. */
export function wallFrom(world, l, way, shift, height) {
  const tx = -l.nz, tz = l.nx;
  for (let d = 1; d <= HOUSE_REACH_M; d += 0.75) {
    const t = Math.min(1, d / 6) * shift, x = l.x + l.nx * d * way + tx * t, z = l.z + l.nz * d * way + tz * t;
    const y = meshGroundHeight(world, x, z);
    if (!Number.isFinite(y)) return null;
    if (circleBlockedBand(world, x, z, 0.15, y + height - 0.4, y + height + 0.4)) return [x, y + height, z];
  }
  return null;
}
/** Where a pole's wires reach the houses: [[x, y, z], ...], one on its own side and two across the street. */
export const houseWires = (world, l) => [[1, 3], [-1, 7], [-1, -8]].map(([way, shift]) => wallFrom(world, l, way, shift, HOUSE_WIRE_M)).filter(Boolean);

/** The wires between two standing poles: [ax, ay, az, bx, by, bz, sag, radius] each. `ya`, `yb`: the poles' feet. */
export function spanWires(a, ya, b, yb) {
  const out = [], sag = Math.hypot(b.x - a.x, b.z - a.z) ** 2 / 5200;
  const wire = (h, off, s, r) => out.push([a.x + a.nx * off, ya + h, a.z + a.nz * off, b.x + b.nx * off, yb + h, b.z + b.nz * off, s, r]);
  for (const off of [-1.05, -0.45, 1.05]) wire(POLE.arm + 0.2, off, sag, 0.012);
  for (const off of [-0.8, 0.8]) wire(POLE.arm2 + 0.2, off, sag * 1.1, 0.012);
  wire(POLE.phone, -0.15, sag * 1.3, 0.03);
  wire(POLE.phone - 0.45, -0.15, sag * 1.4, 0.022);
  return out;
}
