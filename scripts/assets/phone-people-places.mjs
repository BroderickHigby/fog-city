// Finds places for the people of the phone race: free, level sidewalk beside the course, from the packed street itself, so that
// nobody walks through a tree, a lamp or a wall, on the road or into a side street. Writes looks/people.json. Run it after
// each new street bake, before the last build:
//   node scripts/assets/phone-people-places.mjs STREET_DIR waterfront/phone-race/looks/people.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStreet } from './phone-street-file.mjs';
import { ferryBollards } from './phone-street-things.mjs';
import { readPhoneRace, FILES } from '../../waterfront/phone-race/data/read.mjs';
import { bends, createRails, openings } from '../../waterfront/phone-race/rails.mjs';
import { crossings, curbShape } from '../../waterfront/phone-race/looks/road-shape.mjs';
import { palmPlaces } from '../../waterfront/phone-race/looks/palm-shape.mjs';
import { thingPlaces } from '../../waterfront/phone-race/looks/things-shape.mjs';
import { BACK_FINISH } from '../../waterfront/phone-race/way-back.mjs';
import { circleBlocked } from '../../src/sim/world.ts';

const CELL = 2, BODY = { half: .34, from: .22, to: 1.85 }, REACH = 46; // metres
const FLOOR = /^(ground|over|walk|solid2?|curb)$/, ROAD = /^road/, SOLID = /^(solid2?|walk|building|glass|over|ground)$/;

/** Does a triangle touch an upright box? c: middle, h: half sizes (Akenine-Moeller, 2001). */
export function touches(c, h, a, b, d) {
  const v = [a, b, d].map((p) => p.map((x, i) => x - c[i])), e = [0, 1, 2].map((i) => v[(i + 1) % 3].map((x, k) => x - v[i][k]));
  const apart = (n) => { const r = h[0] * Math.abs(n[0]) + h[1] * Math.abs(n[1]) + h[2] * Math.abs(n[2]), p = v.map((q) => q[0] * n[0] + q[1] * n[1] + q[2] * n[2]); return Math.min(...p) > r || Math.max(...p) < -r; };
  for (let i = 0; i < 3; i++) { const n = [0, 0, 0]; n[i] = 1; if (apart(n)) return false; }
  for (const k of e) if (apart([0, -k[2], k[1]]) || apart([k[2], 0, -k[0]]) || apart([-k[1], k[0], 0])) return false;
  return !apart([e[0][1] * e[1][2] - e[0][2] * e[1][1], e[0][2] * e[1][0] - e[0][0] * e[1][2], e[0][0] * e[1][1] - e[0][1] * e[1][0]]);
}

/** The shapes beside the course, to ask what lies at a place. posts: [{ x, z, r }]: what other parts of the game draw. */
export function surroundings(classes, near, posts) {
  const cells = new Map(), stand = new Map(), key = (x, z) => Math.floor(x / CELL) * 65536 + Math.floor(z / CELL);
  for (const [cls, { p, index }] of Object.entries(classes)) for (let i = 0; i < index.length; i += 3) {
    const t = [0, 1, 2].map((j) => [0, 1, 2].map((d) => p[index[i + j] * 3 + d])), xs = t.map((q) => q[0]), ys = t.map((q) => q[1]), zs = t.map((q) => q[2]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    if (x1 - x0 > 400 || z1 - z0 > 400 || !near((x0 + x1) / 2, (z0 + z1) / 2, REACH + Math.hypot(x1 - x0, z1 - z0) / 2)) continue;
    const it = { cls, t, low: Math.min(...ys), high: Math.max(...ys) };
    for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++) for (let z = Math.floor(z0 / CELL); z <= Math.floor(z1 / CELL); z++) { const k = x * 65536 + z; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(it); }
  }
  for (const it of posts) for (let x = Math.floor((it.x - 2) / CELL); x <= Math.floor((it.x + 2) / CELL); x++) for (let z = Math.floor((it.z - 2) / CELL); z <= Math.floor((it.z + 2) / CELL); z++) { const k = x * 65536 + z; if (!stand.has(k)) stand.set(k, []); stand.get(k).push(it); }
  /** Every surface over (x, z): [{ y, cls }], from below. */
  const layers = (x, z) => {
    const out = [];
    for (const { cls, t: [a, b, c] } of cells.get(key(x, z)) ?? []) {
      const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (Math.abs(d) < 1e-7) continue;
      const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d, v = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d, w = 1 - u - v;
      if (u < -1e-4 || v < -1e-4 || w < -1e-4) continue;
      out.push({ y: a[1] * u + b[1] * v + c[1] * w, cls });
    }
    return out.sort((p, q) => p.y - q.y);
  };
  return {
    layers,
    /** The height a person stands at, or null: the highest surface within a step of `y`; it is no road, and nothing lies over the feet. */
    floor(x, z, y) {
      const all = layers(x, z), top = all.filter((it) => it.y > y - .5 && it.y < y + .75).at(-1);
      return top && !ROAD.test(top.cls) && FLOOR.test(top.cls) && !all.some((it) => it.y > top.y && it.y < top.y + BODY.to) ? top.y : null;
    },
    /** Is there room for a person who stands at (x, y, z)? */
    room(x, y, z, wide = BODY.half) {
      if ((stand.get(key(x, z)) ?? []).some((it) => Math.hypot(it.x - x, it.z - z) < it.r + wide)) return false;
      const c = [x, y + (BODY.from + BODY.to) / 2, z], h = [wide, (BODY.to - BODY.from) / 2, wide], done = new Set();
      for (const [a, b] of [[-wide, -wide], [wide, -wide], [-wide, wide], [wide, wide]]) for (const it of cells.get(key(x + a, z + b)) ?? []) {
        if (done.has(it)) continue; done.add(it);
        if (SOLID.test(it.cls) && it.high > c[1] - h[1] && it.low < c[1] + h[1] && touches(c, h, ...it.t)) return false;
      }
      return true;
    },
  };
}

/** The packed street in STREET_DIR as places to stand on: { data, race, around, at, trunks: [{ x, z, r }] of palms and trees }. at(metre, to the right) => { x, z, y, h, left, right }. */
export async function raceSurroundings(dir) {
  const base = new URL('../../waterfront/phone-race/data/', import.meta.url), [pack, ...rest] = FILES.map((name) => fs.readFileSync(new URL(name, base)));
  const [boundary, street, race] = rest.map((b) => JSON.parse(b)), data = readPhoneRace({ pack: new Uint8Array(pack), boundary, street, race }), { points, step } = race;
  const near = (x, z, reach) => points.some(([a, b], i) => i % 4 === 0 && Math.hypot(a - x, b - z) < reach + step * 4);
  const at = (s, lat) => { const i = Math.max(0, Math.min(points.length - 2, Math.floor(s / step))), t = s / step - i, a = points[i], b = points[i + 1], h = a[3] + Math.atan2(Math.sin(b[3] - a[3]), Math.cos(b[3] - a[3])) * t; return { x: a[0] + (b[0] - a[0]) * t + Math.cos(h) * lat, z: a[1] + (b[1] - a[1]) * t + Math.sin(h) * lat, y: a[2] + (b[2] - a[2]) * t, h, left: a[4], right: a[5] }; };

  const { list, load } = await openStreet(dir), classes = {};
  for (const cls of Object.keys(list.classes)) if (FLOOR.test(cls) || ROAD.test(cls) || SOLID.test(cls)) { const { streams, index } = load(cls); classes[cls] = { p: streams.p, index }; }
  // (what the game itself draws behind its curb stones: on the left of Bay Street that is the whole sidewalk)
  const { position: stones } = curbShape(data.curbs.segments); classes.curb = { p: stones, index: Array.from({ length: stones.length / 3 }, (_, i) => i) };
  const things = thingPlaces(JSON.parse(fs.readFileSync(new URL('../../waterfront/phone-race/looks/things.json', import.meta.url)))), RADIUS = { bin: .42, bench: 1.05, lamp: .32, streetlamp: .25, mast: .25, post: .15, stake: .12, hydrant: .25, head: .3, arm: 0 };
  const cross = crossings(race, data.curbs.segments, data.world.props);
  const trunks = [...palmPlaces(race, cross).map(({ x, z }) => ({ x, z, r: .5 })), ...list.trees.places.map((row) => ({ x: row[13], z: row[15], r: .32 }))];
  const posts = [...Object.entries(things).flatMap(([kind, all]) => all.map(({ x, z }) => ({ x, z, r: RADIUS[kind] ?? .3 }))), ...ferryBollards().map(([x, z]) => ({ x, z, r: .4 })), ...trunks];
  return { data, race, at, trunks, around: surroundings(classes, near, posts) };
}

/** Every so many random numbers the same ones: the same street gives the same people. */
const dice = (seed) => { let state = seed; return () => { state = (Math.imul(state, 1103515245) + 12345) >>> 0; return (state >>> 8) / 16777216; }; };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir, out] = process.argv.slice(2);
  if (!dir || !out) throw new Error('usage: phone-people-places.mjs STREET_DIR OUT.json');
  const { data, race, around, at } = await raceSurroundings(dir), { points, step } = race;

  // --- strips of free sidewalk along the course: [side][lateral place] -> metre by metre, the height of the floor or null ---
  const LAST = Math.floor(race.length), START = race.start.s, FINISH = Math.round(race.finish.s), gaps = openings(data);
  const inGap = (s, side) => gaps[side < 0 ? 0 : 1].some(([a, b]) => s > a - 2.5 && s < b + 2.5);
  // (a car never leaves the rails of the course: everybody stands well behind them, also at the wide outside of a corner)
  const { rows: parked } = JSON.parse(fs.readFileSync(new URL('../../waterfront/phone-race/looks/parked.json', import.meta.url))), rails = createRails(data, data.route, { parked }).sides;
  const behind = (side, x, z) => {
    const line = rails[side < 0 ? 0 : 1]; let best = Infinity, out = false;
    for (let i = 1; i < line.length; i++) { const a = line[i - 1], dx = line[i].x - a.x, dz = line[i].z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1))), ex = x - a.x - dx * t, ez = z - a.z - dz * t, d = Math.hypot(ex, ez); if (d < best) { best = d; out = (ez * dx - ex * dz) * side > 0; } }
    return out && best > .8;
  };
  const lanes = [], OFFS = Array.from({ length: 18 }, (_, i) => .9 + i * .5);
  for (const side of [-1, 1]) {
    const row = OFFS.map((off) => ({ side, off, floor: new Array(LAST + 1).fill(null) })); lanes.push(...row);
    for (let s = 20; s <= LAST - 4; s++) {
      if (inGap(s, side)) continue;
      const p = at(s, 0); let high = -Infinity, edge = 0;
      for (const { off, floor } of row) {
        const q = at(s, side * ((side < 0 ? p.left : p.right) + off)), y = around.floor(q.x, q.z, q.y + .1); if (y === null) continue;
        // (a plaza can lie lower than the sidewalk in front of it: right behind that edge a driver would see nobody's feet)
        if (y > high - .1) { high = y; edge = off; } else if (off - edge < 3) continue;
        if (y < q.y - .25 || !behind(side, q.x, q.z) || circleBlocked(data.world, q.x, q.z, BODY.half) || !around.room(q.x, y, q.z)) continue;
        floor[s] = y;
      }
    }
  }
  /** Is this lane free and without a step from metre a to metre b? */
  const free = ({ floor }, a, b) => { for (let s = a; s <= b; s++) if (floor[s] == null || (s > a && Math.abs(floor[s] - floor[s - 1]) > .08)) return false; return true; };
  if (process.env.MAP) { // a look at the strips: one row for each lane, one letter for ten metres
    for (const lane of lanes) { let row = ''; for (let s = 0; s < LAST; s += 25) { let n = 0; for (let k = 0; k < 25; k++) n += lane.floor[s + k] != null; row += n > 23 ? '#' : n > 12 ? '+' : n > 3 ? '.' : ' '; } console.log(`${lane.side < 0 ? 'L' : 'R'} ${lane.off.toFixed(1)} ${row}`); }
  }

  // --- the people ---
  const random = dice(20261224), rows = [], taken = [], pick = (all) => all[Math.floor(random() * all.length)], round = (v) => +v.toFixed(2);
  const clear = (x, z, r) => taken.every((t) => Math.hypot(t.x - x, t.z - z) > r);
  /** Nobody walks through anybody: each stretch of a lane belongs to one of them. */
  const ways = [], alone = (l, a, b) => ways.every((w) => w.side !== l.side || Math.abs(w.off - l.off) > .8 || b < w.a - 1 || a > w.b + 1);
  // (at a corner the next street's own width counts: a place beside one street can lie on the other)
  const offRoad = (q) => { let best = Infinity, p = points[0]; for (const it of points) { const d = Math.hypot(it[0] - q.x, it[1] - q.z); if (d < best) { best = d; p = it; } } const lat = (q.x - p[0]) * Math.cos(p[3]) + (q.z - p[1]) * Math.sin(p[3]); return Math.abs(lat) - (lat < 0 ? p[4] : p[5]) > .6; };
  /** The body for somebody at (x, z): one that nobody near has, so that no twins stand or walk side by side. */
  const bodies = Array.from({ length: 8 }, () => []);
  const body = (x, z) => {
    const away = bodies.map((all) => all.reduce((d, q) => Math.min(d, Math.hypot(q.x - x, q.z - z)), 90)), most = Math.max(...away), fit = away.flatMap((d, i) => (d > most * .75 ? [i] : [])), b = pick(fit);
    bodies[b].push({ x, z }); return b;
  };
  /** Somebody who stands and looks at the road (or, away: at a friend). */
  function stand(s, side, clip, off = null, turn = 0) {
    const fit = lanes.filter((l) => l.side === side && (off === null ? l.off > 1.2 && l.off < 5 : Math.abs(l.off - off) < .3) && l.floor[s] != null && ways.every((w) => !w.moves || w.side !== side || Math.abs(w.off - l.off) > .8 || s < w.a - 1 || s > w.b + 1)); if (!fit.length) return false;
    const lane = pick(fit), p = at(s, 0), lat = side * ((side < 0 ? p.left : p.right) + lane.off + (random() - .5) * .3), q = at(s + (random() - .5) * .6, lat), y = around.floor(q.x, q.z, lane.floor[s]); if (y === null || Math.abs(y - lane.floor[s]) > .12 || !clear(q.x, q.z, .75) || !offRoad(q)) return false;
    taken.push(q); ways.push({ side, off: lane.off, a: s, b: s }); rows.push(['stand', body(q.x, q.z), clip, round(q.x), round(q.z), round(y), round(Math.atan2(Math.sin(q.h - side * Math.PI / 2 + turn + (random() - .5) * .5), Math.cos(q.h - side * Math.PI / 2 + turn + (random() - .5) * .5))), round(random())]); return true;
  }
  /** Somebody who walks (or runs) `long` metres on the same line, one way or the other. */
  function walk(s, side, clip, long) {
    const fit = lanes.filter((l) => l.side === side && l.off > 1.3 && alone(l, s, s + long) && free(l, s, s + long)); if (!fit.length) return false;
    const lane = pick(fit), p = at(s, 0), lat = side * ((side < 0 ? p.left : p.right) + lane.off), back = random() < .5, a = at(back ? s + long : s, lat), b = at(back ? s : s + long, lat), rise = lane.floor.slice(s, s + long + 1); if (!clear(a.x, a.z, 1.6) || [0, 1, 2, 3, 4, 5, 6].some((i) => !offRoad({ x: a.x + (b.x - a.x) * i / 6, z: a.z + (b.z - a.z) * i / 6 }))) return false; if (back) rise.reverse();
    taken.push(a); ways.push({ side, off: lane.off, a: s, b: s + long, moves: true }); rows.push([clip, body((a.x + b.x) / 2, (a.z + b.z) / 2), 0, round(a.x), round(a.z), round(rise[0]), round(b.x), round(b.z), round(random()), rise.map((y) => Math.round((y - rise[0]) * 100))]); return true;
  }
  /** Two who walk side by side, at the same moment and the same way: a lane that is free, and the next one a metre farther out. */
  function couple(s, side, long) {
    const fit = lanes.filter((l) => l.side === side && l.off > 1.3 && [l, lanes.find((o) => o.side === side && Math.abs(o.off - l.off - 1) < .01)].every((o) => o && alone(o, s, s + long) && free(o, s, s + long))); if (!fit.length) return false;
    const first = pick(fit), p = at(s, 0), back = random() < .5, own = round(random()), rowsOf = [];
    for (const lane of [first, lanes.find((o) => o.side === side && Math.abs(o.off - first.off - 1) < .01)]) {
      const lat = side * ((side < 0 ? p.left : p.right) + lane.off), a = at(back ? s + long : s, lat), b = at(back ? s : s + long, lat), rise = lane.floor.slice(s, s + long + 1);
      if (!clear(a.x, a.z, 1.6) || [0, 1, 2, 3, 4, 5, 6].some((i) => !offRoad({ x: a.x + (b.x - a.x) * i / 6, z: a.z + (b.z - a.z) * i / 6 }))) return false;
      if (back) rise.reverse(); rowsOf.push({ lane, a, b, rise });
    }
    for (const { lane, a, b, rise } of rowsOf) {
      taken.push(a); ways.push({ side, off: lane.off, a: s, b: s + long, moves: true });
      rows.push(['walk', body((a.x + b.x) / 2, (a.z + b.z) / 2), 0, round(a.x), round(a.z), round(rise[0]), round(b.x), round(b.z), own, rise.map((y) => Math.round((y - rise[0]) * 100))]);
    }
    return true;
  }
  /** Two friends who stopped to talk: they face each other across the walk. */
  function friends(s, side) {
    const off = pick([3.4, 4.9, 5.9, 6.9, 7.9]), count = [rows.length, taken.length, ways.length];
    if (stand(s, side, 'idle', off, Math.PI) && stand(s, side, 'idle', off + 1)) return true;
    rows.length = count[0]; taken.length = count[1]; ways.length = count[2]; return false; // (one alone would talk to nobody)
  }
  // The plaza's tents, tables and planters (plaza.json) stand where the photos have them: people go round them. Without that file, the
  // first time, phone-plaza-places.mjs sets them round the people.
  const plazaFile = new URL('../../waterfront/phone-race/looks/plaza.json', import.meta.url), plaza = fs.existsSync(plazaFile) ? JSON.parse(fs.readFileSync(plazaFile)) : [], NEEDS = { tent: 2.1, cafe: 1.8, planter: 1, rail: 1.45, shelter: 2.6, bollard: .85 };
  const clearOfPlaza = ([kind, , , x, z, , x1, z1]) => plaza.every((it) => { const dx = kind === 'stand' ? 0 : x1 - x, dz = kind === 'stand' ? 0 : z1 - z, t = Math.max(0, Math.min(1, ((it[1] - x) * dx + (it[3] - z) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x + dx * t - it[1], z + dz * t - it[3]) > (NEEDS[it[0]] ?? 1); });
  /** Try one place; whoever would stand in a tent or walk through it is taken back. */
  const attempt = (make, s) => { const [n, t, w] = [rows.length, taken.length, ways.length]; if (make(s) && rows.slice(n).every(clearOfPlaza)) return true; rows.length = n; taken.length = t; ways.length = w; return false; };
  // `n` of them, spread evenly from metre a to metre b, each tried at a few places near its own
  const some = (n, a, b, make) => { let made = 0; for (let i = 0; i < n; i++) for (let t = 0, wide = (b - a) / n; t < 14; t++) if (attempt(make, Math.round(a + (i + .5) * wide + (random() - .5) * wide * (1 + t * .25)))) { made++; break; } return made; };
  const report = {}, cheer = () => pick(['clap', 'clap', 'wave', 'idle']), either = () => pick([-1, 1]);
  // The start, the finish and the corners have people who came to see the race.
  report.start = some(24, START - 6, START + 56, (s) => stand(s, 1, cheer()));
  report.finish = some(28, FINISH - 44, FINISH + 14, (s) => stand(s, either(), cheer()));
  report.corners = bends(data.route).filter((c) => c.a > START + 100 && c.b < FINISH - 100).map((c) => some(12, c.a - 34, c.b + 34, (s) => stand(s, either(), cheer())));
  // Along the course: people on their way, and here and there somebody who stopped to look. The left side of The Embarcadero has the
  // tracks of the streetcars, so all are on the right there. [from, to, walkers, runners, lookers, share on the right]
  const PARTS = { ferry: [START + 56, 700, 30, 3, 12, 1], piers: [700, 1700, 26, 6, 9, 1], pier39: [1700, 2180, 34, 3, 13, 1], wharf: [2230, 2630, 18, 2, 8, .6], bay: [2660, 4440, 40, 3, 16, .5], marina: [4480, FINISH - 46, 11, 5, 6, .6], past: [FINISH + 16, LAST - 50, 6, 2, 2, .6] };
  for (const [name, [from, to, walkers, runners, lookers, right]] of Object.entries(PARTS)) {
    const side = () => (random() < right ? 1 : -1);
    report[name] = [some(lookers, from, to, (s) => stand(s, side(), pick(['idle', 'idle', 'wave', 'clap']))), some(runners, from, to - 46, (s) => walk(s, side(), 'run', 44)), some(walkers, from, to - 26, (s) => walk(s, side(), 'walk', 24))];
  }
  // The walks between the Ferry Building and Pier 39 are up to 30 ft wide, and in the photos they are full: more people alone, couples and
  // friends. They come last, so that everybody above keeps their place. [from, to, couples, friends, walkers]
  const WIDE = { ferryWide: [START + 40, 700, 12, 6, 14], piersWide: [700, 1700, 20, 9, 24], pier39Wide: [1700, 2180, 8, 5, 8] };
  for (const [name, [from, to, couples, talks, walkers]] of Object.entries(WIDE)) report[name] = [some(couples, from, to - 26, (s) => couple(s, 1, 24)), some(talks, from, to, (s) => friends(s, 1)), some(walkers, from, to - 26, (s) => walk(s, 1, 'walk', 24))];
  // The last yards of both races, with their hands up: the way there ends at the arch on Marina Boulevard, the way back before the clock
  // tower. They stand in groups of up to five on both sides, close to the road. (Left of Marina Boulevard is the other half of the road.)
  const fan = () => pick(['cheer', 'cheer', 'fist']), group = (at, side) => some(5, at - 2.2, at + 2.2, (s) => stand(s, side, fan()));
  report.fansThere = [-30, -20, -11, -3, 6].map((more) => group(FINISH + more, 1));
  report.fansBack = [-1, 1].map((side) => [30, 18, 7, -5, -17, -30].map((more) => group(BACK_FINISH + more, side)));
  fs.writeFileSync(out, `{\n"description": "People beside the phone race, from scripts/assets/phone-people-places.mjs. stand: [kind, body, motion, x, z, y, heading, own moment]; walk and run: [kind, body, 0, x, z, y at the start, x, z at the end, own moment, how much higher the floor is along the way, in cm]",\n"rows": [\n${rows.map((row) => JSON.stringify(row)).join(',\n')}\n]\n}\n`);
  console.log(rows.length, 'people', JSON.stringify(report));
}
