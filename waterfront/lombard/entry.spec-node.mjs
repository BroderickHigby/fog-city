// The way into Lombard's crooked block, for a car. LC_ALL=C node --test waterfront/lombard/entry.spec-node.mjs
// Written from Broderick's picture of 2026-12-25: the car stood on the stairway beside the entry, with a hedge and
// a handrail through its body. A car goes in on the bricks or not at all, and all eight bends can be driven.
import assert from 'node:assert/strict';
import test from 'node:test';
import { carBox, makeCar } from '../../src/sim/car.ts';
import { boxBlocked, resolveBox } from '../../src/sim/collide.ts';
import { circleHitsWall } from '../../src/sim/boundary.ts';
import { makeFoot, stepFoot } from '../../src/sim/foot.ts';
import { circleBlocked } from '../../src/sim/world.ts';
import { advanceCab, DT } from '../journey.mjs';
import { loadRaceCity } from '../race/field-table.mjs';
import { restingSuspension, stepCurb, wheelSupports } from '../suspension.mjs';
import { shrubPlan } from './gardens.js';
import { LAMP_SITES, SIGN_SITES, TREES, visitorPlan } from './props.js';
import * as site from './site.mjs';
import { hedgeRuns, railPosts } from './street.js';

const { world, ground } = await loadRaceCity();
const W = (u, v) => site.fromUV(u, v);
const { BLOCK_U0, BLOCK_U1, STAIR_NORTH, STAIR_SOUTH, LENGTH } = site;

/** Everything that stands on the block and is not ground: [u, v, radius, name]. */
const THINGS = [
  ...hedgeRuns().flatMap(h => h.line.map(p => [p.u, p.v, h.width / 2, 'hedge'])),
  ...railPosts().map(p => [p.u, p.v, .03, 'handrail']),
  ...shrubPlan().map(s => [s.u, s.v, s.r, 'hydrangea']),
  ...visitorPlan().map(p => [p.u, p.v, .25, 'visitor']),
  ...LAMP_SITES.map(([u, v]) => [u, v, .15, 'lamp']),
  ...SIGN_SITES.map(([u, v]) => [u, v, .04, 'sign']),
  ...TREES.map(([, u, v]) => [u, v, .15, 'tree']),
  ...site.BOLLARDS.map(([u, v]) => [u, v, site.BOLLARD_R, 'bollard']),
];
/** How deep the car's body stands in a thing (metres), and which. */
function inside(car) {
  const [u, v] = site.toUV(car.x, car.z);
  let worst = { depth: 0 };
  if (u < -8 || u > LENGTH + 8 || Math.abs(v) > 40) return worst;
  const box = carBox(car), fx = Math.sin(box.heading), fz = -Math.cos(box.heading);
  for (const [tu, tv, r, name] of THINGS) {
    if (Math.abs(tu - u) > 4 || Math.abs(tv - v) > 4) continue;
    const [x, z] = W(tu, tv), dx = x - box.x, dz = z - box.z;
    const f = Math.abs(dx * fx + dz * fz) - box.hl, l = Math.abs(-dx * fz + dz * fx) - box.hw;
    const depth = r - (f > 0 || l > 0 ? Math.hypot(Math.max(f, 0), Math.max(l, 0)) : Math.max(f, l));
    if (depth > worst.depth) worst = { depth, name, u: tu, v: tv };
  }
  return worst;
}
const roll = (car, springs, input) => stepCurb(advanceCab(world, car, input, [], [], .88 * springs.traction), springs, () => 0, DT, car);
const put = (u, v, du, dv, speed) => { const [x, z] = W(u, v); return { ...makeCar(x, z, site.headingOf(du, dv), ground(x, z)), speed }; };

test('from the streets around it, no car reaches the stairs, the beds or the gardens', () => {
  const R = .85, STEP = .4, seen = new Set(), queue = [[0, 0]], key = (i, j) => i * 4096 + j, stray = [];
  const free = (u, v) => { const [x, z] = W(u, v); return !circleHitsWall(world.walls, x, z, R) && !circleBlocked(world, x, z, R); };
  seen.add(0);
  while (queue.length) {
    const [i, j] = queue.pop(), u = i * STEP, v = j * STEP;
    if (u > BLOCK_U0 && u < BLOCK_U1 && v > STAIR_SOUTH[0] - 4 && v < 21 && !site.onRoad(u, v) && !(u > site.MONTCLAIR.road[0] - 1 && u < site.MONTCLAIR.gap[1] + 1 && v > 0)) stray.push([u.toFixed(1), v.toFixed(1)].join());
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = key(i + a, j + b), nu = (i + a) * STEP, nv = (j + b) * STEP;
      if (seen.has(k) || nu < -14 || nu > LENGTH + 14 || nv < -42 || nv > 42 || !free(nu, nv)) continue;
      seen.add(k); queue.push([i + a, j + b]);
    }
  }
  assert.ok(seen.has(key(Math.round(LENGTH / STEP), 0)), 'the way down the bricks is open');
  assert.equal(stray.length, 0, stray.length + ' places off the roadway, such as ' + stray.slice(0, 5).join(' '));
});

test('the entry from Hyde is as wide as the drawn mouth, and a person can walk to both stairways', () => {
  const u = site.HYDE_KERB_U + .6, wide = site.northEdge(u) - site.southEdge(u);
  assert.ok(wide > 7.5, wide.toFixed(1) + ' m');
  for (let v = site.southEdge(u) + 1.1; v < site.northEdge(u) - 1.1; v += .3) for (let a = -4; a < 9; a += .4) {
    const along = [-2.2, -1.1, 0, 1.1, 2.2].map(d => a + d);
    const lane = Math.max(...along.map(d => site.southEdge(d) + 1.1), Math.min(...along.map(d => site.northEdge(d) - 1.1), v));
    assert.ok(!boxBlocked(world, carBox(put(a, lane, 1, 0, 0)), 0), `blocked at ${a.toFixed(1)}, ${lane.toFixed(1)}`);
  }
  for (const [a, b] of [STAIR_NORTH, STAIR_SOUTH]) for (const [from, to] of [[4, BLOCK_U0 + 3], [LENGTH - 3.5, BLOCK_U1 - 3]]) {
    let ways = 0;
    for (let v = a - .8; v < b + .8; v += .1) {
      let ok = true;
      for (let t = 0; t <= 1 && ok; t += .02) { const [x, z] = W(from + (to - from) * t, v + ((a + b) / 2 - v) * Math.max(0, t * 2 - 1)); ok = !circleHitsWall(world.walls, x, z, .32); }
      if (ok) ways++;
    }
    assert.ok(ways > 2, `no way on foot to the stairs at ${a}, from ${from}`);
  }
});

// (Seen in the running game on 2026-12-30: whoever walked to the stairs stood still at the posts. A post was a cross, and its arms push a person straight back.)
test('a person who walks toward a stairway gets past the posts, from anywhere on the walk in front of them', () => {
  for (const [name, stair, out, from, to] of [['Hyde, north', STAIR_NORTH, 4.9, 3.5, BLOCK_U0 + 1], ['Hyde, south', STAIR_SOUTH, -4.9, 3.5, BLOCK_U0 + 1], ['Leavenworth, north', STAIR_NORTH, 3.4, LENGTH - 3, BLOCK_U1 - 1], ['Leavenworth, south', STAIR_SOUTH, -3.4, LENGTH - 3, BLOCK_U1 - 1]]) {
    const goal = W(to, (stair[0] + stair[1]) / 2), far = out > 0 ? stair[1] : stair[0], stuck = []; let tries = 0;
    for (let v = Math.min(out, far); v <= Math.max(out, far); v += .1) {
      const [x, z] = W(from, v); let f = makeFoot(x, ground(x, z), z, site.headingOf(Math.sign(to - from), 0)), there = false;
      // W held, and the look turned to the foot of the stairs, as a player does.
      for (let t = 0; t < 6 / DT && !there; t++) {
        const want = Math.atan2(goal[0] - f.x, f.z - goal[1]) - f.heading;
        f = stepFoot(world, f, { throttle: 1, steer: Math.max(-1, Math.min(1, 4 * Math.atan2(Math.sin(want), Math.cos(want)))), brake: 0, actions: 0 }, [], []);
        there = Math.hypot(goal[0] - f.x, goal[1] - f.z) < .4;
      }
      tries++; if (!there) stuck.push(`${v.toFixed(1)} at ${site.toUV(f.x, f.z).map((n) => n.toFixed(1))}`);
    }
    assert.ok(tries > 20 && !stuck.length, `${name}: ${stuck.length} of ${tries} ways end at a post, from ${stuck.slice(0, 5).join(' · ')}`);
  }
});

test('a car that misses the entry stops at the posts: nothing on the block passes through its body', () => {
  let runs = 0;
  for (const [u0, du, vs] of [[-4, 1, [-13, 17]], [LENGTH + 4, -1, [-13, 17]]]) {
    for (let v = vs[0]; v <= vs[1]; v += 1.5) for (const turn of [-.7, 0, .7]) for (const speed of [4, 14, 30]) {
      const at = [u0, v - turn * 6];
      let car = put(...at, du, turn, speed), springs = restingSuspension(wheelSupports(car, () => 0));
      if (boxBlocked(world, carBox(car), car.y)) continue;
      runs++;
      for (let t = 0; t < 2.5 / DT; t++) {
        ({ car, suspension: springs } = roll(car, springs, { throttle: 1, steer: Math.sin(t * .04 + v) * .5, brake: 0 }));
        const hit = inside(car);
        assert.ok(hit.depth < .1, `${hit.name} at ${hit.u?.toFixed(1)}, ${hit.v?.toFixed(1)} stands ${hit.depth.toFixed(2)} m in the car (from ${at.map(n => n.toFixed(1))}, turn ${turn}, ${speed} m/s, tick ${t})`);
      }
    }
  }
  assert.ok(runs > 80, runs + ' runs');
});

test('a computer driver goes in at Hyde and down all eight bends without a touch, at 10 mph or more', () => {
  const pts = site.CENTRE, step = pts.length;
  let car = put(-9, -1.8, 1, .1, 4), springs = restingSuspension(wheelSupports(car, () => 0)), t = 0, slowest = Infinity;
  const passed = new Set();
  for (; t < 60 / DT; t++) {
    const [u, v] = site.toUV(car.x, car.z);
    if (u > LENGTH - 3) break;
    let near = 0, best = Infinity;
    for (let i = 0; i < step; i++) { const d = Math.hypot(pts[i].u - u, pts[i].v - v); if (d < best) { best = d; near = i; } }
    const aim = site.centreAt(pts[near].s + 3.4 + car.speed * .2), [ax, az] = W(aim.u, aim.v);
    let off = Math.atan2(ax - car.x, -(az - car.z)) - car.heading; off = Math.atan2(Math.sin(off), Math.cos(off));
    const want = 5, gas = want - car.speed;
    ({ car, suspension: springs } = roll(car, springs, { throttle: Math.max(0, Math.min(1, gas * .6)), brake: Math.max(0, Math.min(.45, -gas * .4)), steer: Math.max(-1, Math.min(1, off * 3.5)) }));
    const [cu] = site.toUV(car.x, car.z);
    site.BENDS.forEach((b, i) => { if (Math.abs(b.u - cu) < 1) passed.add(i); });
    if (t > 60 && cu > 10 && cu < 135) slowest = Math.min(slowest, car.speed);
    assert.ok(!car.hits, `touched at ${site.toUV(car.x, car.z).map(n => n.toFixed(1))}`);
    assert.ok(inside(car).depth < .02, 'a ' + inside(car).name + ' in the car');
  }
  assert.equal(passed.size, 8, `bends ${[...passed]}, stopped at ${site.toUV(car.x, car.z).map(n => n.toFixed(1))}`);
  assert.ok(t < 60 / DT, 'down in a minute');
  assert.ok(slowest > 4.5, (slowest * 2.237).toFixed(1) + ' mph');
});

test('the hydrangeas: flower heads the size of a hand on plants of three feet, round and not flat-sided', async () => {
  const { createHydrangeas, HEAD_R } = await import('./gardens.js');
  assert.ok(HEAD_R[0] >= .055 && HEAD_R[1] <= .1, 'mopheads are 4.5 to 8 inches across');
  const { createMaterials } = await import('./materials.js');
  const h = createHydrangeas(createMaterials(), ground);
  // (the low quality draws the flower heads without the single leaves: iPhones and slow computers)
  const low = createHydrangeas(createMaterials(), ground, { shadows: false, leaves: false });
  assert.equal(low.shrubs, h.shrubs); assert.equal(low.heads, h.heads);
  const near = h.group.children.filter(o => o.isLOD).map(l => l.levels[0].object);
  let heads = 0, leaves = 0;
  for (const g of near) g.traverse(o => { if (!o.isInstancedMesh) return; const n = (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; if (/heads/.test(o.name)) { heads += o.count; assert.ok(n >= 80, n + ' faces a head'); } if (/leaves/.test(o.name)) leaves += o.count; });
  assert.ok(heads / h.shrubs >= 14, 'a full plant: ' + (heads / h.shrubs).toFixed(1) + ' heads');
  assert.ok(leaves / h.shrubs >= 40, 'leaves that stand out from the plant');
  for (const s of h.plan) assert.ok(s.h <= 1.1 && s.r <= .62, 'three feet tall, four feet wide');
});

test('where a post leaves a car alone, nothing says that the place is taken', async () => {
  // (the one was asked of a round post, the other of the cross that stands for it in the list of walls)
  const { world } = await loadRaceCity(), at = site.fromUV(5, 4.719926078341716), [x, z] = [at.x ?? at[0], at.z ?? at[1]];
  const box = { x, z, heading: -0.1566443392259777, hl: 2.2, hw: 0.95 }, y = 86;
  assert.equal(resolveBox(world, box, y, [], box, Infinity, y + 1.4).hit, false);
  assert.equal(boxBlocked(world, box, y, [], y + 1.4), false);
});
