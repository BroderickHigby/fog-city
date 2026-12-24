// Places the parked cars of the phone race. Bay Street: in the parking lanes of both sides, clear of cross streets,
// crossings, signals and the garage doors that looks/homes.js draws. The Embarcadero: on the water side, between the bike
// lane and the curb, a car to a painted bay (looks/road.js). Writes looks/parked.json. Run it after each new street bake.
// node scripts/assets/phone-parked.mjs STREET_DIR waterfront/phone-race/looks/parked.json
import fs from 'node:fs';
import { openStreet } from './phone-street-file.mjs';
import { readPhoneRace, FILES } from '../../waterfront/phone-race/data/read.mjs';
import { crossings, finder } from '../../waterfront/phone-race/looks/road-shape.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { GARAGE } from '../../waterfront/phone-race/looks/homes.js';

const [dir, out] = process.argv.slice(2);
if (!dir || !out) throw new Error('usage: phone-parked.mjs STREET_DIR OUT.json');
const FROM = 2900, TO = 3860, CLEAR_M = 20, CURB_M = .15, SPACE_M = 5.9, DOOR_M = 1.32;
// The Embarcadero, from behind the Ferry Building to where the road gets narrow: bays of `bay` metres from metre 0 on, as
// they are painted. `row`: how many bays a row has, `gap`: how many stay empty up to the next one, `free`: a single empty bay.
const PIERS = { from: 256, to: 1830, bay: 6.4, row: [6, 15], gap: [4, 7], free: .14 };
const MODELS = { sedan: { length: 4.30, width: 1.99 }, 'compact-hatch': { length: 3.78, width: 1.89 }, 'utility-suv': { length: 4.47, width: 1.95 } }; // (the SUV without its mirrors)
const PAINTS = ['#d9d9d6', '#c3c6c8', '#393b3f', '#45494f', '#6b7075', '#8e9296', '#e6e3da', '#35496b', '#7a2626', '#4d6156', '#4a443e', '#b0a48c'];

const base = new URL('../../waterfront/phone-race/data/', import.meta.url), [pack, ...rest] = FILES.map((name) => fs.readFileSync(new URL(name, base)));
const [boundary, street, race] = rest.map((b) => JSON.parse(b)), data = readPhoneRace({ pack: new Uint8Array(pack), boundary, street, race });
const near = finder(race), cross = crossings(race, data.curbs.segments, data.world.props);

// --- the garage doors: the same sums as the shader's, in single precision ---
const f = Math.fround, fract = (v) => f(v - Math.floor(v));
const hash = (x, y) => { let a = fract(f(f(x) * f(123.34))), b = fract(f(f(y) * f(456.21))); const d = f(f(a * f(a + f(45.32))) + f(b * f(b + f(45.32)))); a = f(a + d); b = f(b + d); return fract(f(a * b)); };
const smooth = (lo, hi, v) => { const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo))); return t * t * (3 - 2 * t); };
const { list, load } = await openStreet(dir), { streams: { p, uv, bu, fa, fr, gr }, index } = load('building'), doors = new Map();
for (let i = 0; i < index.length; i += 3) {
  const [a, b, c] = [index[i], index[i + 1], index[i + 2]], seed = bu[a * 4], family = bu[a * 4 + 3];
  if (seed < 0 || Math.round(family) !== 3 || bu[a * 4 + 2] > 26 || fa[a * 4 + 3] > 127 || fr[a * 4] + fr[a * 4 + 1] + fr[a * 4 + 2] === 0) continue;
  const at = near(p[a * 3], p[a * 3 + 2]) ?? near(p[b * 3], p[b * 3 + 2]) ?? near(p[c * 3], p[c * 3 + 2]);
  if (!at || at.s < FROM - 40 || at.s > TO + 40) continue;
  const glaze = fa[a * 4 + 1] / 255, bay = 2 * (glaze < .2 ? 6 : 3.2 + (1.7 - 3.2) * smooth(.2, .9, glaze)), mirror = fract(f(seed * 57)) > .5 ? -1 : 1;
  const u = [a, b, c].map((k) => uv[k * 2]), v = [a, b, c].map((k) => uv[k * 2 + 1] - gr[k * 4] / 10), det = (u[1] - u[0]) * (v[2] - v[0]) - (u[2] - u[0]) * (v[1] - v[0]);
  if (Math.abs(det) < 1e-6) continue;
  for (let n = Math.floor(Math.min(...u) / bay) - 1; n <= Math.max(...u) / bay; n++) {
    if (hash(n + 3.1, seed * 91) > GARAGE + .01) continue;
    const du = (n + .5) * bay - .75 * mirror - u[0], dv = 1 - v[0], s = (du * (v[2] - v[0]) - (u[2] - u[0]) * dv) / det, t = ((u[1] - u[0]) * dv - du * (v[1] - v[0])) / det;
    if (s < -.02 || t < -.02 || s + t > 1.02) continue;
    const on = (d) => p[a * 3 + d] + (p[b * 3 + d] - p[a * 3 + d]) * s + (p[c * 3 + d] - p[a * 3 + d]) * t, q = near(on(0), on(2));
    if (q && Math.abs(q.lat) < 16) doors.set(`${Math.sign(q.lat)}:${q.s.toFixed(1)}`, { s: q.s, side: Math.sign(q.lat) });
  }
}

/** How far the ground under a car leaves the plane of its four wheels, in metres. */
function uneven(x, z, heading) {
  const dx = Math.sin(heading), dz = -Math.cos(heading), high = (a, b) => meshGroundHeight(data.world, x + dx * a - dz * b, z + dz * a + dx * b);
  const w = [high(1.3, -.8), high(1.3, .8), high(-1.3, -.8), high(-1.3, .8)], mid = (w[0] + w[1] + w[2] + w[3]) / 4, long = (w[0] + w[1] - w[2] - w[3]) / 5.2, wide = (w[1] + w[3] - w[0] - w[2]) / 3.2;
  return Math.max(Math.abs(wide) - .1, ...[-2.1, -1.3, 0, 1.3, 2.1].flatMap((a) => [-.8, .8].map((b) => Math.abs(high(a, b) - mid - long * a - wide * b))));
}

// --- the cars ---
let state = 20261224; const random = () => { state = (Math.imul(state, 1103515245) + 12345) >>> 0; return (state >>> 8) / 16777216; };
const place = (s) => { const i = Math.min(race.points.length - 2, Math.floor(s / race.step)), t = s / race.step - i, a = race.points[i], b = race.points[i + 1]; return a.map((v, k) => v + (b[k] - v) * t); };
const barred = [...cross.map((c) => [c.from - CLEAR_M, c.to + CLEAR_M]), ...data.world.props.filter((q) => q.kind === 'signal' || q.kind === 'stop').map((q) => near(q.x, q.z)).filter(Boolean).map((q) => [q.s - CLEAR_M, q.s + CLEAR_M])];
const rows = [];
for (const side of [-1, 1]) {
  const closed = [...barred, ...[...doors.values()].filter((d) => d.side === side).map((d) => [d.s - DOOR_M, d.s + DOOR_M])];
  let cars = [];
  const end = () => { if (cars.length > 2) rows.push({ side, from: +cars[0].s0.toFixed(2), to: +cars.at(-1).s1.toFixed(2), cars: cars.map(({ s0, s1, ...car }) => car) }); cars = []; };
  for (let s = FROM; s < TO;) {
    const pick = random(), model = pick < .42 ? 'sedan' : pick < .7 ? 'compact-hatch' : 'utility-suv', { length, width } = MODELS[model], stop = closed.find(([a, b]) => s + length > a && s < b);
    if (stop) { s = Math.max(s + .1, stop[1]); if (barred.includes(stop)) end(); continue; }
    if (random() < .12) { s += SPACE_M * .6; continue; } // a free space
    const [x, z, , h, left, right] = place(s + length / 2), lat = side * ((side < 0 ? left : right) - CURB_M - width / 2 - random() * .08), turn = h + (side < 0 ? Math.PI : 0) + (random() - .5) * .03;
    if (uneven(x + Math.cos(h) * lat, z + Math.sin(h) * lat, turn) > .11) { s += 1; continue; }
    cars.push({ s0: s, s1: s + length, x: +(x + Math.cos(h) * lat).toFixed(2), z: +(z + Math.sin(h) * lat).toFixed(2), heading: +Math.atan2(Math.sin(turn), Math.cos(turn)).toFixed(4), model, paint: PAINTS[Math.floor(random() * PAINTS.length)] });
    s += length + .8 + random() * .9;
  }
  end();
}
const some = ([lo, hi]) => lo + Math.floor(random() * (hi - lo + 1));
for (let bay = Math.ceil(PIERS.from / PIERS.bay), left = some(PIERS.row), cars = [], last = false; bay <= PIERS.to / PIERS.bay; bay++) {
  const s0 = bay * PIERS.bay, s1 = s0 + PIERS.bay, stop = barred.some(([a, b]) => s1 > a && s0 < b) || s1 > PIERS.to;
  if (stop || left <= 0) {
    if (cars.length > 2) rows.push({ side: 1, from: +cars[0].s0.toFixed(2), to: +cars.at(-1).s1.toFixed(2), cars: cars.map(({ s0, s1, ...car }) => car) });
    if (!stop) bay += some(PIERS.gap) - 1;
    cars = []; left = some(PIERS.row); last = false; continue;
  }
  left--;
  if (cars.length && !last && random() < PIERS.free) { last = true; continue; }
  last = false;
  const pick = random(), model = pick < .42 ? 'sedan' : pick < .7 ? 'compact-hatch' : 'utility-suv', { length, width } = MODELS[model], s = (s0 + s1) / 2 + (random() - .5) * .8;
  const [x, z, , h, , right] = place(s), lat = right - CURB_M - width / 2 - random() * .06, turn = h + (random() - .5) * .03;
  if (uneven(x + Math.cos(h) * lat, z + Math.sin(h) * lat, turn) > .11) continue;
  cars.push({ s0: s - length / 2, s1: s + length / 2, x: +(x + Math.cos(h) * lat).toFixed(2), z: +(z + Math.sin(h) * lat).toFixed(2), heading: +Math.atan2(Math.sin(turn), Math.cos(turn)).toFixed(4), model, paint: PAINTS[Math.floor(random() * PAINTS.length)] });
}
fs.writeFileSync(out, JSON.stringify({ description: 'Parked cars on Bay Street and The Embarcadero, from scripts/assets/phone-parked.mjs. s: metres of the race; side: -1 left, 1 right; x, z: middle of the car; heading: radians clockwise from north.', rows }, null, 0).replaceAll('{"side"', '\n{"side"').replaceAll('{"x"', '\n  {"x"') + '\n');
console.log(`${doors.size} garage doors, ${cross.filter((c) => c.to > FROM && c.from < TO).length} cross streets, ${rows.length} rows, ${rows.reduce((n, r) => n + r.cars.length, 0)} cars`, rows.map((r) => `${r.side}:${r.from}-${r.to}:${r.cars.length}`).join(' '));
