// Finds the small things of the phone race's packed street (litter bins, benches, lamps, signals, lane posts) by their shape
// and writes where each one stands, so that looks/things.js can draw light ones in their place. The bake has only
// loose bits of the fire hydrants: the city's own list says where they stand, and so do the rings of their feet.
// node scripts/assets/phone-street-things.mjs STREET_DIR waterfront/phone-race/looks/things.json   (the street of phone-level.mjs, not the stripped one)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bayThings } from './phone-bay-street.mjs';
import { NOW, readCourse } from './phone-course.mjs';
import { levelWalk } from './phone-level.mjs';
import { looseParts, openStreet } from './phone-street-file.mjs';
import { finder } from '../../waterfront/phone-race/looks/road-shape.mjs';
import { roadGround } from '../../waterfront/crossings/streets.mjs';
import { meshGroundHeight } from '../../src/sim/world.ts';
import { crossingStones } from '../../waterfront/embarcadero/ferry-lamps.js';
import { ferryTransform } from '../../waterfront/south-waterfront/plan.mjs';

const read = (name) => fs.readFileSync(new URL('../../' + name, import.meta.url));

/** Where every thing stands in the baked street: [[kind, x, y, z, turn, extra, meter of the race], ...], in the order of the race. lift(x, z): levelWalk().lift, for the hydrants of the city's list. */
export async function findThings(dir, lift = () => 0) {
  const { list, load } = await openStreet(dir), { race: { points: route }, data: { world } } = readCourse();
  const parts = ['solid', 'solid2'].flatMap((cls) => looseParts(load(cls), list.classes[cls].chunks)).map((p) => ({ ...p, x: (p.lo[0] + p.hi[0]) / 2, y: (p.lo[1] + p.hi[1]) / 2, z: (p.lo[2] + p.hi[2]) / 2, w: Math.max(p.hi[0] - p.lo[0], p.hi[2] - p.lo[2]), h: p.hi[1] - p.lo[1] }));
  const small = parts.filter((p) => p.w < 9.5 && p.h < 9), cells = new Map(), rows = [];
  for (const p of small) for (let x = Math.floor(p.lo[0] / 4); x <= Math.floor(p.hi[0] / 4); x++) for (let z = Math.floor(p.lo[2] / 4); z <= Math.floor(p.hi[2] / 4); z++) { const k = `${x},${z}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(p); }
  const around = (x, z, r) => { const got = new Set(); for (let i = Math.floor((x - r) / 4); i <= Math.floor((x + r) / 4); i++) for (let k = Math.floor((z - r) / 4); k <= Math.floor((z + r) / 4); k++) for (const p of cells.get(`${i},${k}`) ?? []) if (Math.hypot(p.x - x, p.z - z) < r) got.add(p); return [...got]; };
  const is = (p, color, slack = 3) => p.color.every((v, i) => Math.abs(v - color[i]) <= slack), turn = (dx, dz) => Math.atan2(-dz, dx); // the turn that points +x at (dx, dz)
  const along = (x, z) => { let best = 1e9, at = 0; route.forEach((p, i) => { const d = Math.hypot(p[0] - x, p[1] - z); if (d < best) { best = d; at = i; } }); return { s: at * 5, away: best, h: route[at][3] }; };
  // (what looks like one but stands higher than that over the street belongs to a house: a pot on a roof, a lamp on a wall)
  const HIGH_M = 1.2, ofHouse = (kind, x, y, z) => /^(bin|lamp|bench|stake)$/.test(kind) && y - meshGroundHeight(world, x, z) > HIGH_M;
  const put = (kind, x, y, z, angle = 0, extra = 0) => { const { s, away } = along(x, z); if (away < 260 && !ofHouse(kind, x, y, z) && !rows.some((r) => r[0] === kind && Math.hypot(r[1] - x, r[3] - z) < .3 && Math.abs(r[2] - y) < .5)) rows.push([kind, +x.toFixed(2), +y.toFixed(2), +z.toFixed(2), +angle.toFixed(3), +extra.toFixed(2), s]); };

  // --- signals: a flat plate 1.5 m tall, and hoods in front of it that say which way it looks ---
  const heads = [], poles = new Map();
  for (const p of small) {
    if (p.h < 1.4 || p.h > 1.6 || p.w > .75 || p.n < 20) continue;
    const hoods = around(p.x, p.z, .55).filter((q) => q.h > .2 && q.h < .32 && q.w > .15 && q.w < .45 && Math.abs(q.y - p.y) < .6);
    if (hoods.length < 3 || heads.some((h) => Math.hypot(h.x - p.x, h.y - p.y, h.z - p.z) < .3)) continue;
    heads.push({ x: p.x, y: p.y, z: p.z, dx: hoods.reduce((n, q) => n + q.x - p.x, 0) / hoods.length, dz: hoods.reduce((n, q) => n + q.z - p.z, 0) / hoods.length });
  }
  const shafts = small.filter((p) => p.w < .4 && p.h > 2 && p.h < 6.5);
  for (const h of heads) {
    const near = shafts.filter((p) => p.lo[1] < h.y - 2 && Math.hypot(p.x - h.x, p.z - h.z) < 10).map((p) => ({ p, d: Math.hypot(p.x - h.x, p.z - h.z) })).sort((a, b) => a.d - b.d);
    let pole = near[0]?.d < .6 ? near[0].p : null;
    if (!pole) { // on an arm: the pole at the arm's other end
      const arm = small.find((q) => q.w > 2 && q.h < .5 && Math.abs(q.y - h.y) < 1.2 && [[q.lo[0], q.lo[2]], [q.hi[0], q.lo[2]], [q.lo[0], q.hi[2]], [q.hi[0], q.hi[2]]].some(([x, z]) => Math.hypot(x - h.x, z - h.z) < .9));
      pole = near.find(({ p, d }) => d > 2 && arm && p.x > arm.lo[0] - .4 && p.x < arm.hi[0] + .4 && p.z > arm.lo[2] - .4 && p.z < arm.hi[2] + .4)?.p;
      if (!pole) continue;
      h.arm = true;
    }
    const key = `${Math.round(pole.x * 2)},${Math.round(pole.z * 2)}`;
    const low = Math.min(...shafts.filter((q) => Math.hypot(q.x - pole.x, q.z - pole.z) < .4 && q.lo[1] > pole.lo[1] - 4).map((q) => q.lo[1]));
    const foot = Math.min(low, ...around(pole.x, pole.z, .5).filter((q) => q.lo[1] > low - .8 && q.w < .7).map((q) => q.lo[1]));
    if (!poles.has(key)) poles.set(key, { x: pole.x, z: pole.z, foot, heads: [] });
    poles.get(key).heads.push(h);
  }
  for (const { x, z, foot, heads: on } of poles.values()) {
    const far = on.find((h) => h.arm), route_ = along(x, z);
    if (far) put('mast', x, foot, z, turn(far.x - x, far.z - z), Math.hypot(far.x - x, far.z - z)); else put('post', x, foot, z, turn(on[0].dx, on[0].dz));
    for (const h of on) { const l = Math.hypot(h.dx, h.dz), facing = (h.dx * Math.sin(route_.h) - h.dz * Math.cos(route_.h)) / l; put('head', h.x, h.y, h.z, turn(h.dx, h.dz), Math.abs(facing) > .6 ? 1 : 0); }
  }
  // --- lamps with one arm: post 6.4 m tall ---
  for (const p of shafts) {
    if (p.h < 4.5) continue;
    const top = around(p.x, p.z, 2.4).filter((q) => q !== p && q.y > p.hi[1] - 1 && q.y < p.hi[1] + .8 && Math.hypot(q.x - p.x, q.z - p.z) > .9 && q.w < 1.2).sort((a, b) => b.n - a.n)[0], foot = Math.min(...around(p.x, p.z, .5).filter((q) => q.w < .7 && q.lo[1] > p.lo[1] - 1).map((q) => q.lo[1]));
    if (top && p.hi[1] - foot > 5.6 && p.hi[1] - foot < 7) put('lamp', p.x, foot, p.z, turn(top.x - p.x, top.z - p.z));
  }
  // --- bins: a lid 0.68 m wide over a drum ---
  for (const p of small) {
    if (p.w < .6 || p.w > .76 || p.h < .16 || p.h > .23) continue;
    const under = around(p.x, p.z, .15).filter((q) => q.hi[1] <= p.lo[1] + .03 && q.lo[1] > p.lo[1] - 1.3 && q.w < .76);
    if (under.length > 2) put('bin', p.x, Math.min(...under.map((q) => q.lo[1])), p.z);
  }
  // --- benches: seven planks; lane posts: a white tube ---
  for (const p of small) {
    if (is(p, [234, 234, 234]) && p.w < .4 && p.h > .7 && p.h < 1.15) put('stake', p.x, p.lo[1], p.z);
    if (p.w > 1.5 && p.w < 2 && p.h < .13 && is(p, [255, 255, 255])) p.plank = true;
  }
  const seen = new Set();
  for (const p of small) {
    if (!p.plank || seen.has(p)) continue;
    const all = around(p.x, p.z, .8).filter((q) => q.plank && Math.abs(q.y - p.y) < .6); all.forEach((q) => seen.add(q));
    if (all.length < 5) continue;
    const low = all.filter((q) => q.y < Math.min(...all.map((v) => v.y)) + .06), high = all.filter((q) => q.y > Math.max(...all.map((v) => v.y)) - .15), mid = (l, k) => l.reduce((n, q) => n + q[k], 0) / l.length;
    put('bench', mid(low, 'x'), Math.min(...low.map((q) => q.lo[1])) - .41, mid(low, 'z'), turn(mid(low, 'x') - mid(high, 'x'), mid(low, 'z') - mid(high, 'z')));
  }
  // --- hydrants: a flat ring of .33 m with loose bits over it; the large nozzle looks at the road ---
  const rings = small.filter((p) => is(p, [255, 255, 255]) && p.n > 7 && p.w > .28 && p.w < .36 && p.h < .045).filter((p) => {
    const high = Math.max(...around(p.x, p.z, .35).filter((q) => q.lo[1] > p.lo[1] - .05).map((q) => q.hi[1])) - p.lo[1]; return high > .4 && high < .55;
  });
  for (const { x, z, y } of [...JSON.parse(read('public/tiles/sf/hydrants.json')).hydrants.map((h) => ({ ...h, y: h.y + lift(h.x, h.z) })), ...rings.map((p) => ({ x: p.x, z: p.z, y: p.lo[1] }))]) {
    const { away, h } = along(x, z); if (away > 60) continue;
    const p = route.reduce((a, b) => (Math.hypot(b[0] - x, b[1] - z) < Math.hypot(a[0] - x, a[1] - z) ? b : a)), side = (x - p[0]) * Math.cos(h) + (z - p[1]) * Math.sin(h) > 0 ? -1 : 1;
    put('hydrant', x, y, z, turn(side * Math.cos(h), side * Math.sin(h)));
  }
  return rows.sort((a, b) => a[6] - b[6]);
}

/** The round granite bollards of the crossing below the Ferry Building's clock, [[x, z], ...], where the full game has them. */
export const ferryBollards = () => crossingStones(ferryTransform(), () => 0).map(({ x, z }) => [x, z]);

/** The hydrants that stand on a sidewalk. Some points of the list lie on the road or between the tracks of the streetcars. */
export function onWalks(rows, race) {
  const near = finder(race), CURB = .4;
  return rows.filter(([kind, x, , z]) => {
    if (kind !== 'hydrant') return true;
    const at = near(x, z); if (!at) return true;
    const p = race.points[Math.min(race.points.length - 1, Math.round(at.s / race.step))];
    return at.lat < 0 ? at.s > NOW.tracks && -at.lat > p[4] + CURB : at.lat > p[5] + CURB;
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, out] = process.argv.slice(2);
  if (!dir || !out) throw new Error('usage: phone-street-things.mjs STREET_DIR OUT.json');
  const { race, data: { world, curbs } } = readCourse(), { lift } = NOW.bay ? levelWalk({ race, curbs, ground: (x, z) => meshGroundHeight(world, x, z) }) : { lift: () => 0 };
  const found = await findThings(dir, lift), rows = onWalks(NOW.bay ? bayThings(found, race, (x, z) => roadGround(world, x, z) + lift(x, z)) : found, race);
  fs.writeFileSync(out, '[\n' + rows.map((r) => JSON.stringify(r)).join(',\n') + '\n]\n');
  console.log(Object.entries(Object.groupBy(rows, (r) => r[0])).map(([k, v]) => `${v.length} ${k}`).join(', '));
}
