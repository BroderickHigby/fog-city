// node waterfront/city-surfaces/road-level.mjs [--write]
// Is every road level from curb to curb? Checks the driven ground across the full width of every street,
// every 5 m, and prints what tilts, folds or bumps, worst first. --write renews road-level.json, the
// list of places still to repair, which the test (road-level.spec-node.mjs) only lets shrink.
//
// tilt:  fall from curb to curb, away from corners. Within REACH of a crossing street's curb the lanes
//        turn into that street's own hill, as real corners do, so only ridges and bumps count there.
// ridge: a rise or dip between the curbs, over the straight line that joins them (a real crown is 0.1 m).
//        In a corner the street lies on the crossing one, which may go over a crest or through a dip there: as
//        round as CREST allows (../road-level/solve.mjs), so a wide roadway may rise more than a narrow one.
// bump:  a wheel's path against its own points 1 m before and after.
// A jump that a race adds to a street (course-grade.mjs `tables` with a `lift`) stands over it on purpose: those few places
// are left out (raisedPlaces), and road-level.spec-node.mjs drives over them and over the streets that cross them.
import fs from 'node:fs';
import { makePath, pathPoint } from '../../src/sim/roads.ts';
import { highwaysAt } from '../highway/index.mjs';
import { COURSES, START_COURSES, buildCourse } from '../race/courses.mjs';
import { GRADE } from './course-grade.mjs';

export const LIMIT = Object.freeze({ tilt: .04, ridge: .12, crest: .012, bump: .03 });
export const STEP = 5, REACH = 12;
const ACROSS = 6, SLACK = .002;

/** Why a road is not checked here, or null for a street that lies on the ground. */
export const notChecked = e => e.pedestrian ? 'no cars'
  : /steps|stair/i.test(e.name ?? '') ? 'steps'
    : (e.kind === 'freeway' || e.kind === 'ramp') && e.points.every(([x, z]) => highwaysAt(x, z).length) ? 'highway with heights of its own: checked in ../highway'
      : e.kind === 'freeway' || e.kind === 'ramp' ? 'freeways and ramps: still on the surveyed hill'
        : e.tunnel || /tunl/i.test(e.name ?? '') ? 'tunnel, with a deck of its own'
        : e.bridge || e.gradeSeparated ? 'bridge, with a deck of its own' : null;
export const onGround = e => !notChecked(e);

/** The jumps that races add to streets: {course, name, s, lift, line: the course's points every 2 m from the foot of one ramp to the foot of the other, reach: metres to its sides}. */
export function raisedPlaces(roads, courses = [...COURSES, ...START_COURSES]) {
  const LATTICE = 10; // (metres between two samples of the ground: a raised one reaches that far)
  return courses.filter(c => c.grade?.tables?.some(([, , , lift]) => lift)).flatMap(def => {
    const { route } = buildCourse(roads, def);
    return def.grade.tables.filter(([, , , lift]) => lift).map(([s, half, ramp, lift]) => {
      const line = [];
      for (let q = s - half - ramp; q <= s + half + ramp; q += 2) { const p = route.at(q); line.push([p.x, p.z]); }
      return { course: def.id, name: def.jumps.find(j => Math.abs(j.s - s) <= half + 1)?.name, s, lift, line, reach: route.street(s).width / 2 + Math.max(def.grade.kerb ?? 0, GRADE.kerb) + LATTICE };
    });
  });
}
/** Is a place on one of these jumps? `half`: half the width of the street that is checked there (its far lane can lie on a jump that its middle passes). */
export const isRaised = (raised, x, z, half = 0) => raised.some(r => r.line.some(([a, b]) => Math.hypot(a - x, b - z) < r.reach + half));

/** Faults per street: {id, name, tilt, ridge, bump (how many places), worst: {tilt, ridge, bump}, x, z}, worst first. `raised`: places to leave out (raisedPlaces). */
export function findUneven(roads, ground, { only = null, limit = LIMIT, raised = [] } = {}) {
  const at = new Map(), found = [];
  let places = 0, faulty = 0;
  for (const e of roads.edges) if (!e.pedestrian) for (const n of [e.a, e.b]) at.set(n, [...at.get(n) ?? [], e]);
  // How far the corner at this end of the street reaches into it: the widest street that crosses there.
  const corner = (e, n) => {
    const others = at.get(n).filter(o => o !== e);
    return others.length < 2 ? 0 : Math.max(...others.map(o => o.widthM / 2)) + REACH;
  };
  for (const e of roads.edges) {
    if (!onGround(e) || only && !only.has(e.id)) continue;
    const path = makePath(e.points.map(p => p[0]), e.points.map(p => p[1])), half = e.widthM / 2 - .3;
    const from = corner(e, e.a), to = path.len - corner(e, e.b);
    const f = { id: e.id, name: e.name, tilt: 0, ridge: 0, bump: 0, worst: { tilt: 0, ridge: 0, bump: 0 }, x: 0, z: 0 };
    let most = 0;
    for (let s = Math.min(3, path.len / 2); s <= path.len - 3; s += STEP) {
      const p = pathPoint(path, s), a = pathPoint(path, s - 1), b = pathPoint(path, s + 1);
      if (isRaised(raised, p.x, p.z, half)) continue;
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, dx = (b.x - a.x) / l, dz = (b.z - a.z) / l;
      const h = [];
      for (let i = -ACROSS; i <= ACROSS; i++) h.push(ground(p.x - dz * half * i / ACROSS, p.z + dx * half * i / ACROSS));
      const inCorner = s < from || s > to;
      const tilt = !inCorner ? Math.abs(h.at(-1) - h[0]) / (2 * half) : 0;
      const ridge = Math.max(...h.map((y, i) => Math.abs(y - h[0] - (h.at(-1) - h[0]) * i / (2 * ACROSS))));
      let bump = 0;
      for (const d of [-half * .6, -half * .2, half * .2, half * .6]) {
        const x = p.x - dz * d, z = p.z + dx * d;
        bump = Math.max(bump, Math.abs(ground(x, z) - (ground(x - dx, z - dz) + ground(x + dx, z + dz)) / 2));
      }
      places++;
      const bad = { tilt: tilt / limit.tilt, ridge: ridge / (inCorner ? Math.max(limit.ridge, limit.crest / 2 * half * half) : limit.ridge), bump: bump / limit.bump };
      let any = false;
      for (const k of ['tilt', 'ridge', 'bump']) {
        if (bad[k] > 1 + SLACK) { f[k]++; any = true; }
        f.worst[k] = Math.max(f.worst[k], { tilt, ridge, bump }[k]);
      }
      if (any) faulty++;
      const score = Math.max(bad.tilt, bad.ridge, bad.bump);
      if (score > most) { most = score; f.x = Math.round(p.x); f.z = Math.round(p.z); }
    }
    for (const k in f.worst) f.worst[k] = +f.worst[k].toFixed(3);
    if (f.tilt + f.ridge + f.bump) found.push({ ...f, score: +(most * Math.sqrt(f.tilt + f.ridge + f.bump)).toFixed(1) });
  }
  return { places, faulty, streets: found.sort((a, b) => b.score - a.score) };
}

/** Is the sidewalk level across? Both sides of every street, every 5 m, from the curb to WALK metres past it, away from corners and from other
 * roadways. A place is uneven where it leans more than `lean`, or bends more than `bend` metres across or along. {places, uneven, streets: [{id, name, uneven, x, z}], worst first}. */
export const WALK = 2.6, WALK_LIMIT = Object.freeze({ lean: .06, bend: .06, along: .05 });
export function findUnevenWalks(roads, ground, limit = WALK_LIMIT) {
  const CELL = 20, cells = new Map(), key = (i, k) => i * 4096 + k, found = [];
  const lines = roads.edges.filter(e => !e.pedestrian).map(e => ({ e, half: e.widthM / 2, path: makePath(e.points.map(p => p[0]), e.points.map(p => p[1])) }));
  for (const { e, half, path } of lines) for (let s = 0; s <= path.len; s += 3) {
    const p = pathPoint(path, s), k = key(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push({ x: p.x, z: p.z, half, id: e.id });
  }
  const onRoad = ([x, z], id) => {
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const q of cells.get(key(Math.floor(x / CELL) + i, Math.floor(z / CELL) + k)) ?? []) if (q.id !== id && Math.hypot(q.x - x, q.z - z) < q.half + 1) return true;
    return false;
  };
  let places = 0, uneven = 0;
  for (const { e, half, path } of lines) {
    if (!onGround(e)) continue;
    const f = { id: e.id, name: e.name, uneven: 0, x: 0, z: 0 };
    let most = 0;
    for (let s = REACH; s < path.len - REACH; s += STEP) {
      const p = pathPoint(path, s), a = pathPoint(path, s - 1), b = pathPoint(path, s + 1), l = Math.hypot(b.x - a.x, b.z - a.z) || 1, dx = (b.x - a.x) / l, dz = (b.z - a.z) / l;
      for (const side of [-1, 1]) {
        const at = (d, u = 0) => [p.x - dz * side * (half + d) + dx * u, p.z + dx * side * (half + d) + dz * u];
        if (onRoad(at(1.5), e.id) || onRoad(at(3), e.id)) continue;
        const from = .2, h = [0, .25, .5, .75, 1].map(t => ground(...at(from + (WALK - from) * t))), lean = Math.abs(h[4] - h[0]) / (WALK - from);
        const bend = Math.max(...h.map((y, i) => Math.abs(y - h[0] - (h[4] - h[0]) * i / 4)));
        const along = Math.max(...[.8, 2].map(d => Math.abs(ground(...at(d)) - (ground(...at(d, -1)) + ground(...at(d, 1))) / 2)));
        places++;
        const bad = Math.max(lean / limit.lean, bend / limit.bend, along / limit.along);
        if (bad <= 1) continue;
        uneven++; f.uneven++;
        if (bad > most) { most = bad; f.x = Math.round(p.x); f.z = Math.round(p.z); }
      }
    }
    if (f.uneven) found.push(f);
  }
  return { places, uneven, streets: found.sort((a, b) => b.uneven - a.uneven) };
}

/** Streets that climb more than CLIMB steeper over 10 m than on the surveyed hill `survey` (or than GENTLE): {id, name, more, x, z}, worst first. */
export const CLIMB = .05, GENTLE = .12;
export function findSteeper(roads, ground, survey) {
  const found = [];
  for (const e of roads.edges) {
    if (!onGround(e)) continue;
    const path = makePath(e.points.map(p => p[0]), e.points.map(p => p[1])), f = { id: e.id, name: e.name, more: 0, x: 0, z: 0 };
    for (let s = 0; s < path.len; s += STEP) {
      const a = pathPoint(path, s), b = pathPoint(path, Math.min(path.len, s + 10)), l = Math.hypot(b.x - a.x, b.z - a.z);
      if (l < 8) continue;
      const climb = g => Math.abs(g(b.x, b.z) - g(a.x, a.z)) / l, more = climb(ground) - Math.max(climb(survey), GENTLE);
      if (more > f.more) { f.more = +more.toFixed(3); f.x = Math.round(a.x); f.z = Math.round(a.z); }
    }
    if (f.more > CLIMB) found.push(f);
  }
  return found.sort((a, b) => b.more - a.more);
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file://').href) {
  const { loadRaceCity } = await import('../race/field-table.mjs');
  const { roads, ground } = await loadRaceCity(), r = findUneven(roads, ground, { raised: raisedPlaces(roads) });
  for (const f of r.streets.slice(0, 40)) console.log(`${f.name} ${f.id} (${f.x}, ${f.z}): ${f.tilt} tilted (${Math.round(f.worst.tilt * 100)}%), ${f.ridge} ridges (${f.worst.ridge} m), ${f.bump} bumps (${f.worst.bump} m)`);
  const sum = k => r.streets.reduce((s, f) => s + f[k], 0);
  console.log(`${r.faulty} of ${r.places} places on ${r.streets.length} streets: ${sum('tilt')} tilted, ${sum('ridge')} ridges, ${sum('bump')} bumps`);
  if (process.argv.includes('--write')) {
    const skipped = {};
    for (const e of roads.edges) { const why = notChecked(e); if (why) skipped[why] = (skipped[why] ?? 0) + 1; }
    const list = Object.fromEntries(r.streets.map(f => [f.id, [f.tilt, f.ridge, f.bump]]).sort(([a], [b]) => a < b ? -1 : 1));
    fs.writeFileSync(new URL('./road-level.json', import.meta.url), JSON.stringify({ skipped, streets: list }).replaceAll('],', '],\n').replace('"streets"', '\n"streets"') + '\n');
  }
}
