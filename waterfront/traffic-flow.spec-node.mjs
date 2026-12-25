// No traffic car stands in the road with nowhere to go (owner, 2026-12-03: "random cars in the middle of
// the road everywhere that aren't moving"; 2026-12-04: "traffic in the middle of every intersection. We
// need to fix that immediately"). Traffic carries on past the end of its street, keeps junctions clear,
// pushes on out of a standoff, and a car that is stuck leaves and joins a street again out of sight.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareStreetDetail, prepareWorld } from './world.mjs';
import { makeIntersections } from './intersections.mjs';
import { makeRoute } from './route.mjs';
import { bodyOverlap, createTraffic, ACTIVE_RANGE, RESPAWN_HIDDEN, STUCK_LEAVE_SECONDS, AMBIENT_CARS } from './traffic.mjs';

import { carFree, CAR_FREE_EDGES } from './car-free.mjs';

const read = (f) => fs.readFileSync(new URL('../public/tiles/sf/' + f, import.meta.url));
const { route, world, roads } = prepareWorld(read('world.colliders.bin'), JSON.parse(read('roads.json')), JSON.parse(read('boundary.json')));
const file = (n) => JSON.parse(read(n + '.json'));
const { furniture, markings } = prepareStreetDetail({ furniture: file('street-furniture'), markings: file('street-markings'), signs: file('street-signs') });
const intersections = makeIntersections(roads, file('signals'), markings, furniture);

// A junction: within 8 m of a node where three or more streets meet.
const degree = new Map(), at = new Map();
for (const e of roads.edges) {
  if (!e.name || !['residential', 'collector', 'arterial'].includes(e.kind)) continue;
  for (const [n, p] of [[e.a, e.points[0]], [e.b, e.points.at(-1)]]) { degree.set(n, (degree.get(n) ?? 0) + 1); at.set(n, p); }
}
const cells = new Map();
for (const [n, p] of at) if (degree.get(n) >= 3) { const k = Math.floor(p[0] / 50) + ',' + Math.floor(p[1] / 50); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(p); }
const inJunction = (x, z) => {
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++)
    for (const p of cells.get((Math.floor(x / 50) + i) + ',' + (Math.floor(z / 50) + j)) ?? []) if (Math.hypot(p[0] - x, p[1] - z) < 8) return true;
  return false;
};
const DRAWN = 328; // traffic-view.js DRAWN_M
const run = (traffic, player, seconds, each = () => {}, from = 0) => {
  for (let tick = from + 1; tick <= from + 60 * seconds; tick++) { traffic.nearby(player); traffic.update([], player, tick); each(tick); }
};

test('round a standing player the streets keep moving traffic, and no car stands in a junction for 10 s', () => {
  const spots = [route.at(700, -14), route.at(3900, -14), { x: -3527, z: 1218 }];
  for (const player of spots) {
    const traffic = createTraffic(world, route, roads, intersections);
    const still = new Map(), last = new Map();
    let worst = 0, who = '', moving = 0, samples = 0, redLight = 0;
    run(traffic, player, 300, (tick) => {
      for (const v of traffic.vehicles) {
        const d = Math.hypot(v.state.x - player.x, v.state.z - player.z);
        // A car never appears where the player could see it: a jump lands out of sight.
        const was = last.get(v.id);
        if (was && Math.hypot(v.state.x - was.x, v.state.z - was.z) > 30) assert(d > RESPAWN_HIDDEN, `${v.id} appeared ${d.toFixed(0)} m from the player`);
        last.set(v.id, { x: v.state.x, z: v.state.z });
        if (d > DRAWN) { still.delete(v.id); continue; }
        const standing = Math.abs(v.state.speed) < 0.3;
        if (tick % 60 === 0 && !standing) moving++;
        // (waiting at its line for a light or a stop sign is not standing in the junction)
        const n = standing && inJunction(v.state.x, v.state.z) && v.wait !== 'signal' && v.wait !== 'stop' ? (still.get(v.id) ?? 0) + 1 : 0;
        still.set(v.id, n);
        if (n > worst) { worst = n; who = `${v.id} (${v.wait}) at ${v.state.x.toFixed(0)}, ${v.state.z.toFixed(0)}`; }
        if (standing && v.wait === 'signal') redLight = Math.max(redLight, v.held);
      }
      if (tick % 60 === 0) samples++;
    });
    assert(worst < 60 * 10, `${who} stood in a junction ${(worst / 60).toFixed(0)} s`);
    assert(moving / samples > 2, `only ${(moving / samples).toFixed(1)} cars moving in view on average`);
    assert(redLight > 10, 'a car at a red light waits for it (it is not taken for stuck)');
    const inRange = traffic.vehicles.filter((v) => Math.hypot(v.state.x - player.x, v.state.z - player.z) < ACTIVE_RANGE).length;
    assert(inRange <= AMBIENT_CARS + 4, `${inRange} cars in range`);
  }
});

test('a car with nowhere left to go leaves the street within seconds, out of the player\'s sight', () => {
  const traffic = createTraffic(world, route, roads, intersections);
  const v = traffic.vehicles.find((x) => x.kind === 'neighborhood');
  // Parked at the end of a street that goes no further, the player 40 m away and looking the other way.
  const stop = v.path.length - 17, p = v.path.at(stop, v.path.lane(stop));
  Object.assign(v, { state: { ...v.state, x: p.x, z: p.z, heading: p.heading, speed: 0 }, deadEnd: true });
  const player = { x: p.x + 40, z: p.z, heading: Math.PI / 2 };
  run(traffic, player, 2);
  assert(Math.hypot(v.state.x - p.x, v.state.z - p.z) < 3, 'it does not vanish at once');
  run(traffic, player, STUCK_LEAVE_SECONDS + 1, () => {}, 120);
  assert(Math.hypot(v.state.x - player.x, v.state.z - player.z) > RESPAWN_HIDDEN, 'gone from the street, and not put back in view');
});

test('two cars each giving way to the other push on', () => {
  const traffic = createTraffic(world, route, roads, intersections);
  const [a, b] = traffic.vehicles.filter((x) => x.kind === 'neighborhood');
  const s = a.s + 60, p = a.path.at(s, a.path.lane(s));
  // Nose to nose, 4 m apart, each inside the space the other keeps clear ahead of it.
  const ahead = { x: p.x + Math.sin(p.heading) * 4, z: p.z - Math.cos(p.heading) * 4 };
  a.state = { ...a.state, x: p.x, z: p.z, heading: p.heading, speed: 0 };
  Object.assign(b, { state: { ...b.state, ...ahead, heading: p.heading + Math.PI, speed: 0 }, path: a.path, rules: [], deadEnd: true });
  const player = { x: p.x + 60, z: p.z + 60 };
  run(traffic, player, 1);
  assert(a.giving && Math.abs(a.state.speed) < 0.3, 'a standoff');
  run(traffic, player, 9, () => {}, 60);
  assert(Math.hypot(a.state.x - p.x, a.state.z - p.z) > 3, 'the first car moved on');
});

test('two cars giving way to each other push on, also where one of them is close to its stop line', () => {
  // (Scott St at Beach St, 2026-12-24: a car 9 m short of its stop sign and one turning left across it stood nose
  // to nose. The first counted as waiting for the sign and the second as its queue, so neither was ever stuck.)
  const traffic = createTraffic(world, route, roads, intersections);
  const a = traffic.vehicles.find((x) => x.rules.some((r) => r.kind === 'stop' && r.s > 60)), b = traffic.vehicles.find((x) => x !== a);
  const s = a.rules.find((r) => r.kind === 'stop' && r.s > 60).s - 9, p = a.path.at(s, a.path.lane(s));
  const ahead = { x: p.x + Math.sin(p.heading) * 2, z: p.z - Math.cos(p.heading) * 2 };
  a.state = { ...a.state, x: p.x, z: p.z, heading: p.heading, speed: 0 };
  Object.assign(b, { state: { ...b.state, ...ahead, heading: p.heading + Math.PI, speed: 0 }, path: a.path, rules: [], deadEnd: true });
  const player = { x: p.x + 60, z: p.z + 60 };
  run(traffic, player, 0.5);
  assert(a.blocker === b && b.blocker === a, 'each gives way to the other');
  let stood = 0, worst = 0;
  run(traffic, player, 9.5, () => {
    stood = Math.abs(a.state.speed) < 0.3 && a.blocker === b ? stood + 1 : 0;
    worst = Math.max(worst, stood);
  }, 30);
  assert(worst < 60 * 5, `they stood nose to nose for ${(worst / 60).toFixed(1)} s`);
});

test('a stuck car stays in the street while the player looks at it, and leaves once they look away', () => {
  // (owner, 2026-12-24: "the cars just disappear")
  const traffic = createTraffic(world, route, roads, intersections);
  const a = traffic.vehicles.find((x) => x.kind === 'neighborhood'), s = a.s + 60, p = a.path.at(s, a.path.lane(s));
  const sin = Math.sin(p.heading), cos = Math.cos(p.heading), player = { x: p.x - sin * 40, z: p.z + cos * 40, heading: p.heading, speed: 0 };
  a.state = { ...a.state, x: p.x, z: p.z, heading: p.heading, speed: 0 };
  const stand = (seconds, look, from) => {
    for (let tick = from + 1; tick <= from + 60 * seconds; tick++) {
      if (Math.hypot(a.state.x - p.x, a.state.z - p.z) > 30) return tick;
      a.state = { ...a.state, x: p.x, z: p.z, heading: p.heading, speed: 0 }; // (wedged)
      traffic.nearby(player); traffic.update([], player, tick, [], [], undefined, { x: player.x, z: player.z, fx: sin * look, fz: -cos * look });
    }
    return null;
  };
  assert.equal(stand(STUCK_LEAVE_SECONDS * 2 + 10, 1, 0), null, 'it left in plain view');
  assert(stand(STUCK_LEAVE_SECONDS * 2 + 10, -1, 6000), 'it never left');
});

test('a car put back on the street after a race never appears in plain view', () => {
  // (owner, 2026-12-24: "the cars just disappear and pop in at will"; race/index.js restoreCourse)
  const traffic = createTraffic(world, route, roads, intersections), v = traffic.vehicles.find((x) => x.kind === 'neighborhood');
  const at = v.path.at(v.s + 60, v.path.lane(v.s + 60)), here = { ...v.state, x: at.x, z: at.z, heading: at.heading, speed: 0 };
  const sin = Math.sin(at.heading), cos = Math.cos(at.heading), player = { x: at.x - sin * 40, z: at.z + cos * 40, heading: at.heading, speed: 0 };
  const back = (look) => {
    v.gone = false; v.state = { ...here, x: here.x + 1e5, z: here.z + 1e5 };
    traffic.nearby(player); traffic.update([], player, 1, [], [], undefined, { x: player.x, z: player.z, fx: sin * look, fz: -cos * look });
    assert.equal(traffic.seenAt(here), look > 0);
    traffic.putBack(new Map([[v, here]]));
    return v.state === here;
  };
  assert(back(-1), 'behind the camera it is back where it was');
  assert(!back(1), 'it appeared 40 m ahead of the player');
});

test('a car another part of the game has put off the map (a race\'s closed course) is left there', () => {
  const traffic = createTraffic(world, route, roads, intersections);
  const v = traffic.vehicles[3], held = { ...v.state, x: v.state.x + 1e5, z: v.state.z + 1e5, speed: 0 };
  v.state = held;
  run(traffic, route.at(700, -14), 60);
  assert.equal(v.state, held);
  assert(ACTIVE_RANGE >= DRAWN, 'simulated as far as traffic is drawn (traffic-view.js)');
});

test('a car backing off from the player\'s car holds instead of reversing into a race\'s car close behind it', () => {
  const backed = (race) => {
    const traffic = createTraffic(world, route, roads, intersections);
    const [a] = traffic.vehicles.filter((x) => x.kind === 'neighborhood');
    const s = a.s + 60, p = a.path.at(s, a.path.lane(s)), sin = Math.sin(p.heading), cos = Math.cos(p.heading);
    a.state = { ...a.state, x: p.x, z: p.z, heading: p.heading, speed: 0 };
    // The player's car stands nose to nose with it 6 m ahead; a race's car stands 3 m behind its tail.
    const player = { x: p.x + sin * 6, z: p.z - cos * 6, heading: p.heading + Math.PI, speed: 0 };
    const others = race ? [{ x: p.x - sin * 7.5, z: p.z + cos * 7.5, heading: p.heading, speed: 0 }] : [];
    for (let tick = 1; tick <= 60 * 5; tick++) { traffic.nearby(player); traffic.update([], player, tick, [], others); }
    return -((a.state.x - p.x) * sin - (a.state.z - p.z) * cos);
  };
  assert(backed(false) > 2, 'with nothing behind it, it backs off: ' + backed(false).toFixed(2) + ' m');
  assert(backed(true) < 0.3, 'with a race\'s car behind it, it stands: ' + backed(true).toFixed(2) + ' m');
});

test('no traffic on the car-free streets of Golden Gate Park, also round a player who drives there', () => {
  for (const id of CAR_FREE_EDGES) assert(roads.edges.some((e) => e.id === id), id);
  const player = { x: -6300, z: 2550, heading: -Math.PI / 2, speed: 0 }, traffic = createTraffic(world, route, roads, intersections);
  let near = 0;
  run(traffic, player, 90, (tick) => {
    if (tick % 30) return;
    for (const v of traffic.vehicles) if (v.active) { near++; assert(!carFree(v.path.street(v.s)), `${v.id} on ${v.path.street(v.s).name}`); }
  });
  assert(near > 100, 'cars still drive on the streets round it');
});

test('cars that queue in a bend do not end up inside each other', () => {
  // (owner's picture, 2026-12-24: two cars half inside each other below the Cliff House, where the street bends)
  const edge = roads.edges.find((e) => e.id === 'c10544000'), traffic = createTraffic(world, route, roads, intersections);
  const path = makeRoute({ edges: [{ id: edge.id, name: edge.name, width: edge.widthM, lanes: edge.lanes, oneway: edge.oneway, points: edge.points }], districts: [] });
  const player = { ...path.at(330, path.lane(330)), speed: 0 };
  let worst = 0, who = '';
  run(traffic, player, 120, (tick) => {
    if (tick % 30) return;
    const near = traffic.vehicles.filter((v) => v.active && Math.hypot(v.state.x - player.x, v.state.z - player.z) < 80);
    for (const a of near) for (const b of near) if (a.index < b.index) { const deep = bodyOverlap(a.state, a.model, b.state, b.model); if (deep > worst) { worst = deep; who = `${a.id} and ${b.id} at ${tick / 60} s`; } }
  });
  assert(worst < 0.3, `${who}: ${worst.toFixed(2)} m inside each other`);
});
