// The mixer's place on the real city (the world the game builds: prepareWorld): the lawn is the Great Meadow's
// flat oval at Upper Fort Mason, inside the Marina district, dry, clear of the buildings and gently sloped; every
// prop and every spot stands on it; it is far from the park-life groups on Marina Green; the cab parks in Laguna St's
// kerb lane, and a walker gets from there to the venue.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { circleBlocked, groundWater, meshGroundHeight, pointInPolygon } from '../../src/sim/world.ts';
import { makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { prepareWorld } from '../world.mjs';
import { clockFor } from './rules.mjs';
import { PLAN } from '../park-life/places.mjs';
import {
  BAR, GROUP_SPOTS, HOST, LAWN, PARK, PLACE, PROPS, ROAMS, SIDES, TENT, TENT_SIZE, corners, insideProp, inRing, lawnEdgePoint, onLawn, pushOut, segmentHitsProp,
} from './place.mjs';

const source = (name) => readFileSync(new URL('../../public/tiles/sf/' + name, import.meta.url));
const { world, roads } = prepareWorld(source('world.colliders.bin'), JSON.parse(source('roads.json')), JSON.parse(source('boundary.json')));
const districts = JSON.parse(source('districts.json')).districts;
const meadow = JSON.parse(readFileSync(new URL('../landscape/fort-mason/surfaces.json', import.meta.url)))[0];
const ground = (x, z) => meshGroundHeight(world, x, z);
const slope = (x, z) => Math.hypot(ground(x + 1, z) - ground(x - 1, z), ground(x, z + 1) - ground(x, z - 1)) / 2;
const inMeadow = (x, z) => meadow.areas.some((a) => pointInPolygon(x, z, a.ring));
const districtAt = (x, z) => districts.find((d) => d.polygons.some((poly) => pointInPolygon(x, z, poly[0])))?.name ?? null;

/** Every point a guest stands at or walks through. */
const POINTS = [
  [BAR.x, BAR.z], [TENT.x, TENT.z], [HOST.x, HOST.z], ...GROUP_SPOTS.map((g) => [g.x, g.z]), ...ROAMS.flatMap((r) => r.points),
  ...SIDES.flatMap((s) => [...s.late, ...s.pace]),
];

test('the lawn: on the Great Meadow, in the Marina, dry, no building on it, gentle under the venue', () => {
  assert.equal(PLACE.district, 'Marina');
  for (const [x, z] of LAWN) assert.ok(inMeadow(x, z) || inMeadow(x * 0.98 + BAR.x * 0.02, z * 0.98 + BAR.z * 0.02), 'lawn corner ' + x + ',' + z);
  let n = 0;
  for (let x = -3360; x <= -3180; x += 3) for (let z = -1110; z <= -980; z += 3) {
    if (!onLawn(x, z)) continue;
    n++;
    assert.equal(districtAt(x, z), 'Marina', x + ',' + z);
    assert.equal(groundWater(world, x, z), false, x + ',' + z + ' is dry');
    assert.equal(circleBlocked(world, x, z, 0.5), false, x + ',' + z + ' is open');
    assert.ok(slope(x, z) < 0.3, x + ',' + z + ' slope ' + slope(x, z).toFixed(2));
  }
  assert.ok(n > 1500, n + ' points'); // (about 15 000 square metres)
  // the venue stands on the flat oval: the slope under every prop and every spot is gentle
  for (const p of PROPS) assert.ok(slope(p.x, p.z) < 0.1, p.id + ' slope ' + slope(p.x, p.z).toFixed(3));
  for (const g of GROUP_SPOTS) assert.ok(slope(g.x, g.z) < 0.12, g.id);
  // (and the ground across the tent rises less than 30 cm: its floor reads flat)
  const h = corners(PROPS.find((p) => p.id === 'tent-w'), 0).concat(corners(PROPS.find((p) => p.id === 'tent-s'), 0)).map(([x, z]) => ground(x, z));
  assert.ok(Math.max(...h) - Math.min(...h) < 0.3);
});

test('every prop, spot and walk stands on the lawn; props stand apart; the tent opens east', () => {
  for (const [x, z] of POINTS) assert.ok(onLawn(x, z), x + ',' + z + ' on the lawn');
  for (const p of PROPS) for (const [x, z] of corners(p, 0.4)) assert.ok(onLawn(x, z), p.id + ' on the lawn');
  // no point of a walk or a spot inside a prop (with a guest's width); a group at a table stands round it
  for (const [x, z] of POINTS) for (const p of PROPS) {
    if ([BAR, TENT].some((q) => q.x === x && q.z === z) || GROUP_SPOTS.some((g) => g.table === p.id && g.x === x && g.z === z)) continue;
    assert.ok(!insideProp(p, x, z, 0.3), x + ',' + z + ' in ' + p.id);
  }
  for (const g of GROUP_SPOTS.filter((q) => q.table)) for (let a = 0; a < 12; a++) {
    const x = g.x + Math.sin(a * Math.PI / 6) * 0.88, z = g.z - Math.cos(a * Math.PI / 6) * 0.88;
    for (const p of PROPS) assert.ok(!insideProp(p, x, z, 0.3), g.id + ' round ' + g.table + ' meets ' + p.id);
  }
  // props do not overlap, but for the counter inside the tent
  for (let i = 0; i < PROPS.length; i++) for (let j = i + 1; j < PROPS.length; j++) {
    const a = PROPS[i], b = PROPS[j];
    if (a.kind === 'tent-wall' && b.kind === 'tent-wall') continue;
    if ([a.id, b.id].includes('counter')) continue;
    const touch = corners(a, 0).some(([x, z]) => insideProp(b, x, z, 0.3)) || corners(b, 0).some(([x, z]) => insideProp(a, x, z, 0.3)) || insideProp(a, b.x, b.z, 0.3);
    assert.ok(!touch, a.id + ' and ' + b.id);
  }
  // the bar is inside the tent, against the counter; the tent's east side is open
  assert.ok(Math.abs(BAR.x - TENT.x) < TENT_SIZE.half && Math.abs(BAR.z - TENT.z) < TENT_SIZE.half);
  const walls = PROPS.filter((p) => p.kind === 'tent-wall');
  assert.equal(walls.length, 3);
  assert.ok(!walls.some((w) => segmentHitsProp(w, BAR.x, BAR.z, BAR.x + 6, BAR.z, 0)));
  assert.ok(walls.some((w) => segmentHitsProp(w, BAR.x, BAR.z, BAR.x - 6, BAR.z, 0)));
  assert.ok(walls.some((w) => segmentHitsProp(w, BAR.x, BAR.z, BAR.x, BAR.z - 6, 0)));
  assert.ok(walls.some((w) => segmentHitsProp(w, BAR.x, BAR.z, BAR.x, BAR.z + 6, 0)));
  // geometry helpers
  const hedge = PROPS.find((p) => p.id === 'hedge-nw');
  assert.ok(insideProp(hedge, hedge.x + 1, hedge.z));
  assert.ok(!insideProp(hedge, hedge.x, hedge.z + 1));
  const out = pushOut(hedge, hedge.x + 1, hedge.z + 0.1, 0.3);
  assert.ok(out && !insideProp(hedge, out[0], out[1], 0.29));
  assert.equal(pushOut(hedge, hedge.x, hedge.z + 3, 0.3), null);
  assert.ok(inRing(BAR.x, BAR.z, LAWN));
  const [ex, ez] = lawnEdgePoint(PARK.x, PARK.z);
  assert.ok(Math.hypot(ex - PARK.x, ez - PARK.z) < 25);
});

test('far from the park-life groups and Marina Green\'s east end; no building near', () => {
  for (const p of PLAN.filter((q) => q.venue === 'marina')) assert.ok(Math.hypot(p.at[0] - BAR.x, p.at[1] - BAR.z) > 400, 'park-life ' + p.activity);
  // (Marina Green's east end, by Laguna St and Marina Blvd's bend west of the meadow: the pitch's side of town)
  assert.ok(Math.hypot(-3600 - BAR.x, -1210 - BAR.z) > 300);
  for (const [x, z] of POINTS) assert.equal(circleBlocked(world, x, z, 2), false, x + ',' + z);
});

const DRIVE = new Set(['residential', 'collector', 'arterial', 'alley', 'other']);
const segs = roads.edges.filter((e) => e.points?.length > 1 && DRIVE.has(e.kind)).flatMap((e) => e.points.slice(1).map((p, i) => [e.points[i], p, e]));
function street(x, z) {
  let best = { d: Infinity, edge: null };
  for (const [[ax, az], [bx, bz], e] of segs) {
    if (Math.min(Math.abs(ax - x), Math.abs(bx - x)) > 400) continue;
    const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
    if (d < best.d) best = { d, edge: e };
  }
  return best;
}
/**
 * Walk the game's walker (src/sim/foot.ts) from (fx, fz) to (tx, tz) at the waterfront's walking pace (on-foot.js
 * gives the walker 0.52 of its throttle, 1.82 m/s on the flat): the seconds it took, or null.
 */
const WALK_THROTTLE = 0.52;
function walk(fx, fz, tx, tz, seconds = 180) {
  let f = makeFoot(fx, ground(fx, fz), fz, Math.atan2(tx - fx, -(tz - fz)));
  let stuck = 0, detour = 0, side = 1;
  for (let tick = 0; tick < seconds * 60; tick++) {
    if (Math.hypot(tx - f.x, tz - f.z) < 0.8) return tick / 60;
    let want = Math.atan2(tx - f.x, -(tz - f.z));
    if (detour > 0) { want += side * 1.1; detour--; }
    const diff = Math.atan2(Math.sin(want - f.heading), Math.cos(want - f.heading));
    const before = f;
    f = stepFoot(world, f, { throttle: Math.abs(diff) > 1.2 ? 0.2 : WALK_THROTTLE, steer: Math.max(-1, Math.min(1, diff * 3)), brake: 0, actions: 0 }, [], []);
    if (Math.hypot(f.x - before.x, f.z - before.z) < 0.01) { if (++stuck > 40) { stuck = 0; detour = 70; side = -side; } } else stuck = 0;
  }
  return null;
}

test('the cab parks in Laguna St\'s kerb lane by the meadow, and a walker gets from there to the bar and back', () => {
  const s = street(PARK.x, PARK.z);
  assert.equal(s.edge.name, PLACE.street);
  assert.ok(s.d > 2.5 && s.d < s.edge.widthM / 2 - 1, 'kerb lane: ' + s.d.toFixed(2) + ' m from the center line');
  assert.ok(Math.hypot(PARK.x - BAR.x, PARK.z - BAR.z) < 130);
  // (the walker of the game, on the city's ground: up the slope to the check-in desk, then on to the tent's open side)
  const up = walk(PARK.x + 2.2, PARK.z, HOST.x - 1.2, HOST.z);
  assert.ok(up !== null && up < 60, 'to the desk in ' + up + ' s');
  const on = walk(HOST.x - 1.2, HOST.z, TENT.x + TENT_SIZE.half + 1, TENT.z - 4);
  assert.ok(on !== null && on < 35, 'to the tent in ' + on + ' s');
  const back = walk(TENT.x + TENT_SIZE.half + 1, TENT.z - 4, PARK.x + 2.2, PARK.z);
  assert.ok(back !== null && back < 75, 'back in ' + back + ' s');
  // (walking back at the game's pace leaves 25 s or more of the call clock)
  assert.ok(back + 25 <= clockFor(Math.hypot(PARK.x - BAR.x, PARK.z - BAR.z)), 'back in ' + back + ' s');
});
