// Cars of the traffic lent to a street event (traffic.mjs lend, giveBack, scene), on the real streets: a lent car drives its
// path without a stop, weaves where the event says, is never sent elsewhere, and is everyday traffic again after giveBack().
//
// TRAFFIC_BEFORE=<commit> node --test ... also plays that commit's traffic.mjs beside today's: without a lent car and a
// scene both must be the same, tick for tick. (Not by default: any change to the traffic itself makes them differ.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { prepareStreetDetail, prepareWorld } from '../world.mjs';
import { makeIntersections } from '../intersections.mjs';
import { makeRoute } from '../route.mjs';
import { roadGround } from '../crossings/streets.mjs';
import { createTraffic, streetExits, ACTIVE_RANGE, RESPAWN_HIDDEN } from '../traffic.mjs';

const read = (f) => fs.readFileSync(new URL('../../public/tiles/sf/' + f, import.meta.url)), file = (n) => JSON.parse(read(n + '.json'));
const { route, world, roads } = prepareWorld(read('world.colliders.bin'), file('roads'), file('boundary'));
const { furniture, markings } = prepareStreetDetail({ furniture: file('street-furniture'), markings: file('street-markings'), signs: file('street-signs') });
const intersections = makeIntersections(roads, file('signals'), markings, furniture), streets = streetExits(roads);
const make = (create = createTraffic, cars = 6) => create(world, route, roads, intersections, { ambientCars: cars });

/** A street of the city, driven west from end to end, and its stop signs and lights. */
function along(name) {
  const blocks = [...streets.exits.values()].flat().filter((e) => e.edge.name === name && e.points.at(-1)[0] < e.points[0][0]).sort((a, b) => b.points[0][0] - a.points[0][0]);
  return makeRoute({ edges: blocks.map((e) => ({ id: e.edge.id, name, width: e.edge.widthM, lanes: e.edge.lanes, oneway: e.edge.oneway, points: e.points })), districts: [] });
}
const path = along('Irving St'), rules = intersections.forRoute(path);
const lost = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
let tick = 0;
/** `seconds` of traffic round a player who stands or follows `at()`. */
function run(traffic, seconds, at, each = () => {}) {
  for (let i = 0; i < seconds * 60; i++) { const player = at(); traffic.nearby(player); traffic.update([], player, ++tick, [], []); if (each(i / 60, player) === false) return i / 60; }
  return seconds;
}
const beside = (s, d = -9, more = {}) => ({ ...path.at(s, d), speed: 0, ...more }); // (a player who stands at the curb across the street)
/** Lends a car at `s` of the street to a player 90 m behind it, who follows. */
function lent(traffic, s, options = {}) {
  let v = null;
  const player = { ...path.at(s - 90, 2), speed: 9 };
  run(traffic, 1, () => player);
  v = traffic.lend(player, { path, s, speed: options.cruise ?? 9, cruise: 9, ...options });
  return { v, at: () => (v && !v.gone ? { ...path.at(Math.max(20, path.nearest(v.state.x, v.state.z).s - 90), 2), speed: 9 } : player) };
}

test('a lent car drives its path without a stop at the signs, and nobody sends it elsewhere', () => {
  const stops = (s) => rules.filter((r) => (r.kind === 'stop' || r.kind === 'signal') && r.s > s + 20 && r.s < s + 330).length;
  let from = 200;
  while (stops(from) < 3) { from += 50; assert.ok(from < path.length - 500, 'a stretch with signs and lights'); }
  const traffic = make(), { v, at } = lent(traffic, from);
  assert.ok(v);
  let least = Infinity, was = { ...v.state };
  run(traffic, 40, at, (t) => { if (t > 1) least = Math.min(least, v.state.speed); assert.ok(lost(v.state, was) < 1, 'it jumped'); was = { ...v.state }; });
  assert.ok(least > 5, 'never slower than ' + least.toFixed(1) + ' m/s');
  assert.ok(path.nearest(v.state.x, v.state.z).s - from > 300);
  assert.ok(v.lent && traffic.vehicles.includes(v));
});

test('it weaves where the event says', () => {
  const traffic = make(), lane = (s) => 1.6 + 1.5 * Math.sin(s / 14), { v, at } = lent(traffic, 200, { lane });
  let least = Infinity, most = -Infinity;
  run(traffic, 20, at, (t) => { if (t < 3) return; const { d } = path.nearest(v.state.x, v.state.z); least = Math.min(least, d); most = Math.max(most, d); });
  assert.ok(least < 0.9 && most > 2.3, `from ${least.toFixed(1)} to ${most.toFixed(1)} m`);
});

test('only a car that nobody can see is lent, one that will do, and each one once', () => {
  const traffic = make(), player = { ...path.at(300, 2), speed: 9 };
  run(traffic, 5, () => player);
  const near = new Set(traffic.vehicles.filter((v) => lost(v.state, player) <= RESPAWN_HIDDEN)), taken = [];
  for (let i = 0; i < 5; i++) { const v = traffic.lend(player, { path, s: 500 + 40 * i, wants: (o) => (o.model.heightM ?? 1.6) < 1.9 }); assert.ok(v && !near.has(v) && !taken.includes(v) && (v.model.heightM ?? 1.6) < 1.9); taken.push(v); }
  assert.equal(traffic.lend(player, { path, s: 400, wants: () => false }), null);
});

test('left far behind it waits; it is not taken off its path and does not come back by itself', () => {
  const traffic = make(), { v } = lent(traffic, 200), far = { ...path.at(200 + ACTIVE_RANGE + 700, 2), speed: 9 };
  run(traffic, 3, () => beside(200));
  const there = { ...v.state };
  run(traffic, 25, () => far);
  assert.ok(lost(v.state, there) < 1 && v.lent && !v.gone);
});

test('a lent car that jumps over a car in its way comes down behind it: nothing holds it in the air', () => {
  // (2026-12-25: the rule that keeps two cars out of each other did not look at their height, and the rocket wagon hung over the first car it jumped)
  const traffic = make(), { v, at } = lent(traffic, 300), other = traffic.vehicles.find((o) => o !== v && o.active && o.model.heightM < 1.8);
  assert.ok(v && other);
  other.path = path;
  const p = path.at(360, path.nearest(v.state.x, v.state.z).d);
  Object.assign(other.state, { x: p.x, z: p.z, y: roadGround(world, p.x, p.z), heading: p.heading, speed: 0 });
  other.lent = { ...v.lent, drive: () => {} }; // (it stands there)
  let jumped = false, over = 0;
  run(traffic, 14, at, () => {
    const c = v.state, gap = 360 - path.nearest(c.x, c.z).s;
    if (!jumped && gap < 13) { c.vy = 9; c.speed = 18; jumped = true; }
    if (jumped && c.grounded === false) { c.speed = 18; over++; }
  });
  assert.ok(jumped && over > 20, 'it was in the air');
  assert.ok(v.state.grounded !== false, 'it is down again');
  assert.ok(path.nearest(v.state.x, v.state.z).s > 366, 'behind the car that stands there');
});

test('given back it obeys the signs again, in its own time, and lives on as everyday traffic', () => {
  const traffic = make(), { v, at } = lent(traffic, 200, { lane: () => 3 }), before = v.lent.cruise;
  run(traffic, 4, at);
  traffic.giveBack(v); traffic.giveBack(v);
  assert.equal(v.lent, null); assert.equal(v.cruise, before); assert.ok(v.rules.length, 'signs and lights again');
  let stops = 0, slow = false;
  run(traffic, 60, at, () => { const now = v.state.speed < 0.5; if (now && !slow) stops++; slow = now; });
  assert.ok(stops >= 1, stops + ' stops');
  // (and the player gone, it joins their streets again like every other car)
  const far = { ...path.at(200, 2), x: path.at(200).x + 1500, speed: 12 };
  run(traffic, 30, () => far);
  assert.ok(!v.lent && (v.gone || lost(v.state, far) < ACTIVE_RANGE + 40 || !v.active));
  traffic.giveBack(null);
});

test('at the end of its path a lent car goes on along the streets, still without signs; a restart ends it', () => {
  const traffic = make(), short = makeRoute({ edges: path.streets.slice(0, 5).map((e, i) => { const b = path.streets[i + 1].s, n = 8; return { id: e.id, name: e.name, width: e.width, lanes: e.lanes, oneway: e.oneway, points: Array.from({ length: n + 1 }, (_, k) => { const p = path.at(e.s + ((b - e.s) * k) / n); return [p.x, p.z]; }) }; }), districts: [] });
  const { v, at } = lent(traffic, short.length - 160, { path: short });
  run(traffic, 30, at);
  assert.ok(path.nearest(v.state.x, v.state.z).s > short.length + 30 && v.rules.length === 0 && v.lent);
  traffic.giveBack(v);
  assert.ok(v.rules.length && v.path !== short);
  const again = traffic.lend(beside(300), { path, s: 700 });
  traffic.reset();
  assert.ok(!traffic.vehicles.includes(again) && traffic.vehicles.every((o) => !o.lent));
});

test('a scene in the road: the traffic stops short of it, a lent car does not, and it drives on when it is over', () => {
  const traffic = make(createTraffic, 12), s = 420, p = path.at(s, 1.75), player = beside(s);
  // (a car of the traffic on its way there: lent to put it there, and given back)
  const from = { ...path.at(s - 200 + 400, 2), speed: 0 }, v = traffic.lend(from, { path, s: s - 60, speed: 8, cruise: 8 });
  traffic.giveBack(v);
  v.rules = []; // (no sign on the way: only the scene can stop it)
  traffic.scene([p]);
  run(traffic, 14, () => player);
  const gap = s - path.nearest(v.state.x, v.state.z).s;
  assert.ok(Math.abs(v.state.speed) < 0.3 && gap > v.model.lengthM / 2 + 1 && gap < 16, `stands ${gap.toFixed(1)} m short of it`);
  run(traffic, 20, () => player);
  assert.ok(!v.gone && lost(v.state, p) < 16, 'and is not taken for a stuck one');
  traffic.scene([]);
  run(traffic, 8, () => player);
  assert.ok(path.nearest(v.state.x, v.state.z).s > s + 5, 'on its way again');
  const other = make(), l = other.lend(player, { path, s: s - 60, speed: 8, cruise: 8 });
  other.scene([p]);
  run(other, 14, () => player);
  assert.ok(path.nearest(l.state.x, l.state.z).s > s + 5, 'the lent car went through');
});

const states = (traffic) => JSON.stringify(traffic.vehicles.map((v) => [v.state.x, v.state.z, v.state.heading, v.state.speed, v.s, v.gone, v.stuck]));
/** Two traffics round the same driving player, compared every half second. */
function twins(a, b, seconds, meanwhile = () => {}) {
  for (let i = 1; i <= seconds * 60; i++) {
    const player = { ...path.at(60 + i / 4, 2), speed: 15 };
    for (const t of [a, b]) { t.nearby(player); t.update([], player, i, [], []); }
    meanwhile(b, player);
    if (i % 30 === 0) assert.equal(states(b), states(a), 'after ' + i / 60 + ' s');
  }
}
test('events that ask for a car and get none, or have nothing in the road, change nothing in the traffic', () => {
  twins(make(createTraffic, 12), make(createTraffic, 12), 40, (t, player) => { t.scene([]); assert.equal(t.lend(player, { path, s: 500, wants: () => false }), null); t.giveBack(null); });
});

test('without a lent car and a scene: tick for tick the traffic of TRAFFIC_BEFORE', { skip: !process.env.TRAFFIC_BEFORE }, async () => {
  const folder = new URL('../', import.meta.url), old = execFileSync('git', ['show', process.env.TRAFFIC_BEFORE + ':waterfront/traffic.mjs'], { cwd: folder, encoding: 'utf8', maxBuffer: 1e8 });
  const dir = fs.mkdtempSync(os.tmpdir() + '/traffic-'), copy = dir + '/traffic.mjs';
  try {
    fs.writeFileSync(copy, old.replace(/(from\s*['"])(\.\.?\/[^'"]+)/g, (_, a, b) => a + new URL(b, folder).href));
    const { createTraffic: before } = await import('file://' + copy);
    twins(make(before, 12), make(createTraffic, 12), 240);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
