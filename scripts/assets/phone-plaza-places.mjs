// Fills the plaza at the Ferry Building and the sidewalk by the office towers: market tents, cafe tables, planters, handrails and
// streetcar shelters, on free and level ground only: clear of trees, lamps, people, the tracks and the course. The round granite
// bollards below the clock stand where the full game has them. Writes
// looks/plaza.json. Run it after phone-people-places.mjs:
//   node scripts/assets/phone-plaza-places.mjs STREET_DIR waterfront/phone-race/looks/plaza.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { raceSurroundings } from './phone-people-places.mjs';
import { ferryBollards } from './phone-street-things.mjs';

/** kind: half its length along the course, half its depth, and the space kept free around people and between it and a trunk. */
export const SIZE = { tent: [1.6, 1.6, .9, .3], cafe: [1.3, 1.3, .7, .3], planter: [.5, .5, .7, 1], rail: [.97, .08, .5, 0], shelter: [2.1, 1.2, .8, .3], bollard: [.33, .33, .2, 0] };
/** Metres along the course that a thing may move to come clear of a trunk: the nearest first. */
const MOVE = { planter: [0, .75, -.75, 1.5, -1.5, 2.25, -2.25, 3, -3], tent: [0, .6, -.6, 1.2, -1.2, 1.8, -1.8] };
/** [kind, side (1: right), first metre, last metre, one every so many metres, metres behind the curb, colors] */
const PLAN = [
  ['tent', 1, 132, 178, 3.7, 9, [0, 1, 2, 3, 0, 2]], ['tent', 1, 206, 252, 3.7, 9, [0, 3, 0, 1, 2]], ['cafe', 1, 262, 306, 4.6, 8.5, [0, 4]], ['planter', 1, 126, 322, 9, 5.2, [0]],
  ['shelter', -1, 236, 240, 30, 11, [0]], ['rail', -1, 206, 268, 2.15, 9.9, [0]], ['tent', -1, 150, 192, 3.7, 15, [0, 2, 0, 1, 3]], ['cafe', -1, 200, 230, 5, 18, [4, 0]], ['planter', -1, 126, 350, 8, 12.4, [0]],
  ['shelter', -1, 500, 504, 30, 5, [0]], ['rail', -1, 470, 540, 2.15, 3.2, [0]], ['planter', -1, 548, 716, 9, 4.6, [0]],
];
const HILL = [3322, 3382];
/** How far (x, z) is from the way of each person: rows of people.json. */
export const fromPeople = (rows, x, z) => Math.min(...rows.map((r) => { const walks = r[0] !== 'stand', [ax, az] = walks ? [r[3], r[4]] : [r[3], r[4]], bx = walks ? r[6] - ax : 0, bz = walks ? r[7] - az : 0, t = Math.max(0, Math.min(1, ((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz || 1))); return Math.hypot(x - ax - bx * t, z - az - bz * t); }));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, out] = process.argv.slice(2); if (!dir || !out) throw new Error('usage: phone-plaza-places.mjs STREET_DIR OUT.json');
  const { around, at, race, trunks } = await raceSurroundings(dir), people = JSON.parse(fs.readFileSync(new URL('../../waterfront/phone-race/looks/people.json', import.meta.url))).rows, rows = [], taken = [], cm = (v) => +v.toFixed(2);
  for (const [x, z] of ferryBollards()) {
    const { s, y } = race.points.map(([a, b, y], i) => ({ s: i * race.step, y, d: Math.hypot(a - x, b - z) })).reduce((a, b) => (b.d < a.d ? b : a)), floor = around.floor(x, z, y + .1); if (floor === null) throw new Error(`no floor under the bollard at ${x}, ${z}`);
    taken.push({ kind: 'bollard', x, z, reach: 1.2 }); rows.push(['bollard', cm(x), cm(floor), cm(z), 0, 0, s]);
  }
  /** Is there free and level ground at metre s? The row for it, or null. */
  function spot(kind, side, s, behind, apart) {
    const [half, deep, air, trunk] = SIZE[kind], p = at(s, 0), lat = side * ((side < 0 ? p.left : p.right) + behind), q = at(s, lat), reach = Math.hypot(half, deep), ground = [];
    if (fromPeople(people, q.x, q.z) <= Math.max(half, deep) + air) return null;
    // (a trunk by the thing's own axes: a tent has corners)
    if (trunks.some((t) => { const dx = t.x - q.x, dz = t.z - q.z, a = Math.abs(dx * Math.sin(q.h) - dz * Math.cos(q.h)) - half, b = Math.abs(dx * Math.cos(q.h) + dz * Math.sin(q.h)) - deep; return Math.hypot(Math.max(0, a), Math.max(0, b)) < t.r + trunk; })) return null;
    for (const a of [-half, 0, half]) for (const d of [-deep, 0, deep]) { const c = at(s + a, lat + d), y = around.floor(c.x, c.z, q.y + .1); if (y === null || !around.room(c.x, y, c.z, .3)) return null; ground.push(y); }
    if (Math.max(...ground) - Math.min(...ground) > .12 || taken.some((t) => Math.hypot(t.x - q.x, t.z - q.z) < (t.kind === kind ? apart : t.reach + reach * .8))) return null;
    return { q, reach, y: Math.min(...ground), s };
  }
  for (const [kind, side, from, to, every, behind, colors] of PLAN) {
    let n = 0;
    for (let s = from; s <= to; s += every) {
      const apart = MOVE[kind] ? Math.max(every * .6, 2 * SIZE[kind][0] + .4) : every * .9;
      let it = null; for (const move of MOVE[kind] ?? [0]) if ((it = spot(kind, side, s + move, behind, apart))) break;
      if (!it) continue;
      const { q, reach, y } = it;
      // (+x of a thing looks at the road; a rail runs along it)
      const look = q.h + (kind === 'rail' ? Math.PI / 2 : side > 0 ? Math.PI : 0);
      taken.push({ kind, x: q.x, z: q.z, reach }); rows.push([kind, cm(q.x), cm(y), cm(q.z), cm(Math.atan2(-Math.sin(look), Math.cos(look))), colors[n++ % colors.length], Math.round(it.s)]);
    }
    console.log(kind, side > 0 ? 'right' : 'left', from, n);
  }
  // The bare slope at metre 3,350, left: a fence on its retaining wall (found as the step in the ground), and shrubs, denser near the wall.
  const high = (s, lat) => { const q = at(s, lat), all = around.layers(q.x, q.z).filter((it) => it.cls === 'ground' && it.y > q.y - 2); return all.length ? { ...q, y: all.at(-1).y } : null; }, edge = (s) => { const { left } = at(s, 0); for (let o = 5; o < 9; o += .05) { const a = high(s, -(left + o)), b = high(s, -(left + o + .12)); if (a && b && b.y - a.y > .5) return left + o + .16; } return null; };
  let fence = 0, shrubs = 0, state = 3350; const random = () => { state = (Math.imul(state, 1103515245) + 12345) >>> 0; return (state >>> 8) / 16777216; };
  for (let s = HILL[0]; s < HILL[1]; s += 2) { const far = edge(s), a = far && high(s, -far - .1), b = far && high(s + 1, -far - .1), look = a?.h; if (a && b) { rows.push(['parapet', cm(a.x), cm(a.y), cm(a.z), cm(Math.atan2(-Math.sin(look), Math.cos(look))), 0, Math.round(s)]); fence++; } }
  for (let i = 0; i < 900 && shrubs < 84; i++) {
    const s = HILL[0] + random() * (HILL[1] - HILL[0]), deep = random() ** 1.6 * 22, far = edge(s); if (!far) continue;
    const q = high(s, -far - .8 - deep); if (!q || taken.some((t) => Math.hypot(t.x - q.x, t.z - q.z) < 1.25) || !around.room(q.x, q.y + 1.2, q.z, .8)) continue; // (over the slope: only houses and trees count)
    taken.push({ kind: 'shrub', x: q.x, z: q.z, reach: .7 }); rows.push(['shrub', cm(q.x), cm(q.y), cm(q.z), cm(random() * 6.28), 0, Math.round(s)]); shrubs++;
  }
  console.log('hill', fence, 'pieces of fence', shrubs, 'shrubs');
  fs.writeFileSync(out, `[\n${rows.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
}
