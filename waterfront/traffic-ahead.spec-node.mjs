// The moving cars are ahead of a player who drives, not behind them (2026-12-24: twelve cars round the player, most of them
// behind, and no moving car in sight ahead for 85 seconds of 100). A car met and left behind joins a street ahead, but only
// from a place and to a place where nobody can see it: a player may look back or turn round at any time.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareStreetDetail, prepareWorld } from './world.mjs';
import { makeIntersections } from './intersections.mjs';
import { makeRoute } from './route.mjs';
import { createTraffic, streetExits, deadExits, alsoDead, ACTIVE_RANGE, AMBIENT_CARS, BEHIND_M, RESPAWN_HIDDEN, STUCK_LEAVE_SECONDS } from './traffic.mjs';

const read = (f) => fs.readFileSync(new URL('../public/tiles/sf/' + f, import.meta.url));
const { route, world, roads } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const file = (n) => JSON.parse(read(n + '.json'));
const { furniture, markings } = prepareStreetDetail({ furniture: file('street-furniture'), markings: file('street-markings'), signs: file('street-signs') });
const intersections = makeIntersections(roads, file('signals'), markings, furniture);
const streets = streetExits(roads);

/** A street of the city from end to end, driven west (every block of it, the way it may be driven). */
function along(name) {
  const blocks = [...streets.exits.values()].flat().filter((e) => e.edge.name === name && e.points.at(-1)[0] < e.points[0][0]);
  blocks.sort((a, b) => b.points[0][0] - a.points[0][0]);
  return makeRoute({ edges: blocks.map((e) => ({ id: e.edge.id, name, width: e.edge.widthM, lanes: e.edge.lanes, oneway: e.edge.oneway, points: e.points })), districts: [] });
}
const aheadOf = (player, c) => (c.x - player.x) * Math.sin(player.heading) - (c.z - player.z) * Math.cos(player.heading);
/** Drives `path` from `s0` at `speed` m/s (below 0: the other way) for `seconds`; `each(tick, player)` after every tick. */
function drive(traffic, path, { s0, speed = 15, seconds, from = 0, others = [] }, each = () => {}) {
  const player = { speed: Math.abs(speed) };
  for (let i = 1; i <= seconds * 60; i++) {
    Object.assign(player, path.at(Math.min(path.length, s0 + (speed * i) / 60), speed < 0 ? -2 : 2));
    if (speed < 0) player.heading += Math.PI;
    traffic.nearby(player);
    traffic.update([], player, from + i, [], others);
    each(from + i, player);
  }
}
/** Counts the cars that move and come within 60 ft of the player (one met again 20 s later counts again). */
function counter(traffic) {
  const met = new Set();
  return { met, look: (tick, player) => { for (const v of traffic.vehicles) if (Math.abs(v.state.speed) > 1 && Math.hypot(v.state.x - player.x, v.state.z - player.z) < 18.3) met.add(v.id + ':' + Math.floor(tick / 1200)); } };
}
/** Every car that is suddenly elsewhere: how far from the player it was and is. (Not one that has been stuck: that leaves by its own rule.) */
function watcher(traffic, jumps) {
  const last = new Map();
  return (tick, player) => {
    for (const v of traffic.vehicles) {
      const was = last.get(v.id), { x, z } = v.state;
      if (was && Math.hypot(x - was.x, z - was.z) > 30 && was.stuck < STUCK_LEAVE_SECONDS - 0.1)
        jumps.push({ id: v.id, tick, from: Math.hypot(was.x - player.x, was.z - player.z), to: Math.hypot(x - player.x, z - player.z), wasAhead: aheadOf(player, was), ahead: aheadOf(player, v.state) });
      last.set(v.id, { x, z, stuck: v.stuck });
    }
  };
}

test('a player who drives across the Sunset meets moving cars all the way, and mostly has one in front of them within 300 ft', () => {
  const traffic = createTraffic(world, route, roads, intersections), { met, look } = counter(traffic);
  let seen = 0, samples = 0;
  drive(traffic, along('Irving St'), { s0: 60, seconds: 140 }, (tick, player) => {
    if (tick < 60 * 20) return; // (they are still on their way)
    look(tick, player);
    if (tick % 10) return;
    samples++;
    if (traffic.vehicles.some((v) => Math.abs(v.state.speed) > 1 && Math.hypot(v.state.x - player.x, v.state.z - player.z) < 91.4 && aheadOf(player, v.state) > 0)) seen++;
  });
  // (with the cars all round the player: 5 a minute, and one in front 3 seconds in 10)
  assert(met.size / 2 >= 7, `only ${(met.size / 2).toFixed(1)} cars met a minute`);
  assert(seen / samples > 0.5, `a moving car in front only ${((100 * seen) / samples).toFixed(0)} seconds of 100`);
});

test('no car is taken away or put down where the player could see it: not behind them, not as they turn round, not after a stop', () => {
  const traffic = createTraffic(world, route, roads, intersections), path = along('Irving St'), jumps = [], watch = watcher(traffic, jumps);
  // West for a minute and a half, round on the spot and back east for a minute, a stop of ten seconds, and on.
  let tick = 0;
  const leg = (options) => { drive(traffic, path, { ...options, from: tick }, watch); tick += options.seconds * 60; };
  leg({ s0: 60, seconds: 90 });
  leg({ s0: 60 + 90 * 15, seconds: 60, speed: -15 });
  leg({ s0: 60 + 30 * 15, seconds: 10, speed: 0 });
  leg({ s0: 60 + 30 * 15, seconds: 60 });
  assert(jumps.length > 30, `${jumps.length} cars joined a street again`);
  for (const j of jumps) {
    assert(j.to > RESPAWN_HIDDEN, `${j.id} appeared ${j.to.toFixed(0)} m from the player (tick ${j.tick})`);
    assert(j.from > RESPAWN_HIDDEN, `${j.id} vanished ${j.from.toFixed(0)} m from the player (tick ${j.tick})`);
  }
});

test('a car met by a driving player drives on while it can be seen, and out of sight joins a street ahead of them', () => {
  const traffic = createTraffic(world, route, roads, intersections), path = along('Irving St'), jumps = [], watch = watcher(traffic, jumps);
  drive(traffic, path, { s0: 60, seconds: 120 }, (tick, player) => {
    watch(tick, player);
    for (const v of traffic.vehicles) if (v.active && v.wait === null && !v.hitTime && aheadOf(player, v.state) < -BEHIND_M) v.seenBehind = Math.max(v.seenBehind ?? 0, Math.abs(v.state.speed));
  });
  assert(traffic.vehicles.some((v) => v.seenBehind > 8), 'cars left behind keep driving');
  const again = jumps.filter((j) => j.from < ACTIVE_RANGE && j.wasAhead < -BEHIND_M && j.to <= ACTIVE_RANGE);
  assert(again.length >= 4, `${again.length} cars left behind joined again`);
  for (const j of again) assert(j.ahead > 0.5 * j.to, `${j.id} joined ${j.ahead.toFixed(0)} m ahead, ${j.to.toFixed(0)} m off`);
});

test('round a player who stands, on the waterfront tour and in a race the cars join as before', () => {
  // (as before: a car that has not been out of range for a while is not taken from behind the player, and counts there)
  const taken = (path, options, prepare = () => {}) => {
    const traffic = createTraffic(world, route, roads, intersections), jumps = [], watch = watcher(traffic, jumps);
    prepare(traffic);
    drive(traffic, path, { seconds: 90, ...options }, watch);
    return jumps.filter((j) => j.from < ACTIVE_RANGE && j.wasAhead < -BEHIND_M).length;
  };
  const street = along('Irving St'), racer = { x: 1e4, z: 1e4 };
  assert(taken(street, { s0: 60 }) > 0, 'on a street of the city they are taken from behind');
  assert.equal(taken(street, { s0: 900, speed: 0 }), 0, 'standing');
  assert.equal(taken(route, { s0: 700 }), 0, 'on the tour');
  assert.equal(taken(street, { s0: 60, others: [racer] }), 0, 'in a race');
  // (an online race gives no cars, it puts those on its course off the map: race-traffic.mjs, multiplayer/index.js)
  const cleared = ({ vehicles: [v] }) => { v.state = { ...v.state, x: v.state.x + 1e5, z: v.state.z + 1e5, speed: 0 }; };
  assert.equal(taken(street, { s0: 60 }, cleared), 0, 'on a closed course');
});

test('a car the player has taken, and one a race has put off the map, stay where they are', () => {
  const traffic = createTraffic(world, route, roads, intersections), [a, b] = traffic.vehicles;
  a.taken = true;
  for (const v of [a, b]) v.state = { ...v.state, x: v.state.x + 1e5, z: v.state.z + 1e5, speed: 0 };
  const were = [a.state, b.state];
  drive(traffic, along('Irving St'), { s0: 60, seconds: 60 });
  assert.deepEqual([a.state, b.state], were);
});

test('a stuck car in front of a player who drives up to it leaves once they are by', () => {
  const traffic = createTraffic(world, route, roads, intersections), path = along('Irving St');
  const v = traffic.vehicles.find((x) => x.kind === 'neighborhood');
  // Parked at the end of its street (it stands on the player's way there), out of road.
  const stop = v.path.length - 17, p = path.at(1000, 2);
  Object.assign(v, { state: { ...v.state, x: p.x, z: p.z, heading: p.heading, speed: 0 }, s: stop, deadEnd: true, stuck: STUCK_LEAVE_SECONDS - 1 });
  let left = null;
  const player = { speed: 15 };
  for (let i = 1; i <= 60 * 30 && !left; i++) {
    Object.assign(player, path.at(850 + i / 4, 2));
    traffic.nearby(player);
    // (it is held where it stands, as a wedged car is)
    if (Math.hypot(v.state.x - p.x, v.state.z - p.z) < 5) v.state = { ...v.state, x: p.x, z: p.z, speed: 0 };
    traffic.update([], player, i);
    if (Math.hypot(v.state.x - p.x, v.state.z - p.z) > 30) left = { ahead: aheadOf(player, p), stuck: v.stuck };
  }
  assert(left, 'it leaves');
  assert(left.ahead < 0, `it left ${left.ahead?.toFixed(0)} m in front of the player`);
});

test('two cars that face each other across a junction do not wait for each other', () => {
  // (17th St, Noe St, Cortland Ave, 2026-12-24: each stood at its line, the other counted as standing past the junction
  // with no room behind it, and neither moved for up to 75 s, with everyone behind them.)
  const traffic = createTraffic(world, route, roads, intersections), [a, b, ...rest] = traffic.vehicles;
  const there = along('Irving St'), back = makeRoute({ edges: there.streets.map((st) => ({ st, e: roads.edges.find((e) => e.id === st.id) })).reverse().map(({ st, e }) => {
    const p = there.at(st.s), forth = Math.hypot(p.x - e.points[0][0], p.z - e.points[0][1]) < 1;
    return { id: e.id, name: e.name, width: e.widthM, lanes: e.lanes, oneway: e.oneway, points: forth ? e.points.slice().reverse() : e.points };
  }), districts: [] });
  for (const v of rest) v.taken = true; // (nobody else on the street)
  const joint = there.streets[6].s, at = there.at(joint), other = back.nearest(at.x, at.z).s;
  for (const [v, path, s] of [[a, there, joint - 12.5], [b, back, other - 12.5]]) {
    const p = path.at(s, path.lane(s));
    Object.assign(v, { path, s, rules: [], ruleState: {}, deadEnd: true, state: { ...v.state, x: p.x, z: p.z, heading: p.heading, speed: 0 }, anchor: { x: p.x, z: p.z } });
  }
  const player = { x: at.x + 60, z: at.z + 60 }, from = [a, b].map((v) => ({ ...v.state }));
  for (let i = 1; i <= 60 * 6; i++) { traffic.nearby(player); traffic.update([], player, i); }
  for (const [k, v] of [a, b].entries()) assert(Math.hypot(v.state.x - from[k].x, v.state.z - from[k].z) > 15, `${v.id} still waits (${v.wait})`);
});

test('twelve cars are kept round the player, or the number asked for; on the tour and in a race never more than twelve', () => {
  const inRange = (options, player = { x: -8000, z: 4450 }, others = []) => {
    const traffic = createTraffic(world, route, roads, intersections, options);
    let sum = 0;
    for (let i = 1; i <= 60 * 90; i++) {
      traffic.nearby(player);
      traffic.update([], { heading: 0, speed: 0, ...player }, i, [], others);
      if (i > 60 * 60) sum += traffic.vehicles.filter((v) => v.active).length;
    }
    return sum / (60 * 30);
  };
  const twelve = inRange(), more = inRange({ ambientCars: 20 });
  assert(twelve > AMBIENT_CARS - 3 && twelve < AMBIENT_CARS + 3, `${twelve.toFixed(1)} cars`);
  assert(more > 17 && more < 23, `${more.toFixed(1)} cars of 20`);
  const race = inRange({ ambientCars: 20 }, undefined, [{ x: 1e4, z: 1e4 }]), tour = route.at(3900, 0);
  assert(race < AMBIENT_CARS + 3, `${race.toFixed(1)} cars in a race`);
  assert.equal(inRange({ ambientCars: 20 }, tour), inRange({}, tour), 'on the tour');
});

test('the dead ends after a street is blocked are those the whole street graph gives', () => {
  const { exits, byId } = streets, ids = [...byId.keys()];
  let seed = 7, checked = 0, grew = 0;
  const random = (n) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % 65521 % n;
  // (six cities, fifty streets closed one after another in each: on their own, then a few round one place, where whole
  // corners of the city are cut off)
  for (let city = 0; city < 6; city++) {
    const blocked = new Set(), dead = deadExits(exits, blocked), middle = byId.get(ids[random(ids.length)]).points[0];
    const near = city % 2 ? ids.filter((id) => { const [x, z] = byId.get(id).points[0]; return Math.hypot(x - middle[0], z - middle[1]) < 700; }) : ids;
    for (let n = 0; n < Math.min(50, near.length); n++) {
      const street = near[random(near.length)], before = dead.size;
      blocked.add(street);
      alsoDead(streets, dead, byId.get(street));
      if (dead.size > before + 2) grew++;
      const whole = deadExits(exits, blocked);
      assert.equal(dead.size, whole.size, `${street} blocked, the ${n + 1}. of city ${city}`);
      for (const exit of whole) assert(dead.has(exit));
      checked++;
    }
  }
  assert(checked >= 250, `${checked} closures`);
  assert(grew > 10, `${grew} closures made more than their own street dead`);
});

test('the street under the player is known in the middle of a long one too: the Great Highway has no corner for half a mile', () => {
  const traffic = createTraffic(world, route, roads, intersections);
  let points = 0;
  const lost = new Set();
  for (const list of streets.exits.values()) for (const way of list) for (let i = 1; i < way.points.length; i++) {
    const [ax, az] = way.points[i - 1], [bx, bz] = way.points[i], l = Math.hypot(bx - ax, bz - az);
    for (let s = 20; s < l; s += 40) { points++; if (!traffic.wayAt(ax + ((bx - ax) * s) / l, az + ((bz - az) * s) / l, Math.atan2(bx - ax, az - bz), 14)) lost.add(way.edge.name); }
  }
  assert.ok(points > 50000, points + ' places looked at');
  assert.deepEqual([...lost], []);
});
