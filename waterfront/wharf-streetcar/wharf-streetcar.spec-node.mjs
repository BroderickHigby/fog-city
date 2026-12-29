// F-line streetcars on the Fisherman's Wharf loop: on the real streets in the right-hand lane, stopping at the
// real stops, keeping their spacing, braking for anything on the rails, solid to the cab, and cheap.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildLoop, pathAt, nearest } from './route.mjs';
import { initialState, stepService, carPose, HALF } from './service.mjs';
import { SERVICE, STOPS, LANE, WAKE_M } from './site.mjs';
import { createWharfStreetcars, boxDistance } from './index.js';

const roads = JSON.parse(fs.readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url)));
const path = buildLoop();
const segDist = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L)) : 0; return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz); };
const streets = (names) => roads.edges.filter((e) => names.includes(e.name) && e.points.every(([x, z]) => x < -1600 && x > -2120 && z < -1240 && z > -1480));
const loopStreets = streets(['Jefferson St', 'Jones St', 'Beach St', 'Powell St']);
const run = (st, seconds, input = {}) => { for (let k = 0; k < seconds * 60; k++) st = stepService(path, st, { dt: 1 / 60, ...input }); return st; };

test('the loop runs Jefferson west, Jones south and Beach east, in the right-hand lane of each', () => {
  assert.ok(path.length > 1000 && path.length < 1200, `${path.length.toFixed(0)} m`);
  for (let s = 0; s < path.length; s += 5) {
    const p = pathAt(path, s);
    const d = Math.min(...loopStreets.flatMap((e) => e.points.slice(1).map((b, i) => segDist(p.x, p.z, e.points[i], b))));
    // on the street, in the right half: away from the centre line by about LANE, never past the kerb (5.5 m)
    assert.ok(d < 5.5 - 1.4, `track at ${s} m is ${d.toFixed(2)} m from a centre line`);
  }
  // westbound on Jefferson the track lies north of the centre line (the right-hand side), eastbound on Beach south
  const west = pathAt(path, path.stops[0].s), east = pathAt(path, path.stops[2].s);
  assert.ok(west.tx < -0.9 && east.tx > 0.9);
  const jeff = roads.edges.find((e) => e.id === 'c7457000'), beach = roads.edges.find((e) => e.id === 'c2841000');
  const zAt = (e, x) => { const [a, b] = e.points; return a[1] + ((x - a[0]) * (b[1] - a[1])) / (b[0] - a[0]); };
  assert.ok(west.z < zAt(jeff, west.x) - LANE + 0.3, 'Jefferson: north of the centre line');
  assert.ok(east.z > zAt(beach, east.x) + LANE - 0.3, 'Beach: south of the centre line');
});

test('the cars stop at the three real stops and lay over at Jones & Beach', () => {
  assert.deepEqual(path.stops.map((s) => s.id), STOPS.map((s) => s.id));
  let st = initialState(path, 2);
  const seen = new Map();
  for (let k = 0; k < 60 * 900; k++) {
    st = stepService(path, st, { dt: 1 / 60 });
    for (const c of st.cars) if (c.mode === 'dwell') seen.set(path.stops[c.last].id, Math.max(seen.get(path.stops[c.last].id) ?? 0, c.t));
  }
  for (const s of STOPS) assert.ok(seen.has(s.id), `no car stopped at ${s.id}`);
  assert.ok(seen.get('jones-beach') > SERVICE.dwell + 10, 'the layover at the terminal is longer');
});

test('cars keep their spacing and never exceed the top speed or the curve speed', () => {
  let st = initialState(path, 2);
  for (let k = 0; k < 60 * 900; k++) {
    st = stepService(path, st, { dt: 1 / 60 });
    const [a, b] = st.cars, gap = Math.min(((b.s - a.s) % path.length + path.length) % path.length, ((a.s - b.s) % path.length + path.length) % path.length);
    assert.ok(gap > SERVICE.gap - 3, `gap ${gap.toFixed(1)} m`);
    for (const c of st.cars) assert.ok(c.v <= SERVICE.top + 1e-9);
  }
});

test('a car stops short of a car, the cab or a person on its rails, and goes on when it leaves', () => {
  let st = { tick: 0, cars: [{ id: 'a', s: 120, v: SERVICE.top, mode: 'run', t: 0, door: 0, last: -1 }] };
  const block = pathAt(path, 120 + HALF + 30);
  st = run(st, 20, { obstacles: [{ x: block.x, z: block.z, r: 1 }] });
  const nose = st.cars[0].s + HALF, gapLeft = 120 + HALF + 30 - nose;
  assert.ok(st.cars[0].v < 0.05 && gapLeft > 1 && gapLeft < SERVICE.short + 3, `stopped ${gapLeft.toFixed(2)} m short`);
  st = run(st, 10, { obstacles: [] });
  assert.ok(st.cars[0].v > 2, 'goes on');
  // something beside the track, on the sidewalk, does not stop it
  const side = pathAt(path, 400), off = { x: side.x - side.tz * 4.5, z: side.z + side.tx * 4.5 };
  let free = { tick: 0, cars: [{ id: 'b', s: 380 - HALF, v: SERVICE.top, mode: 'run', t: 0, door: 0, last: -1 }] };
  free = run(free, 3, { obstacles: [{ ...off, r: 0.35 }] });
  assert.ok(free.cars[0].s > 380 - HALF + 12);
});

test('a race holds the cars short of its course', () => {
  const at = pathAt(path, 300);
  const held = (x, z) => Math.hypot(x - at.x, z - at.z) < 12;
  let st = { tick: 0, cars: [{ id: 'a', s: 200, v: SERVICE.top, mode: 'run', t: 0, door: 0, last: 0 }] };
  st = run(st, 40, { held });
  const nose = pathAt(path, st.cars[0].s + HALF);
  assert.ok(!held(nose.x, nose.z) && st.cars[0].v < 0.05);
});

test('a car on the street a race holds, even one at a stop, leaves the street until the race is over', () => {
  // the opening race and the Wharf sprint drive Jefferson and Beach: a car dwelling at a stop there would block them
  const stop = path.stops[0], held = (x, z) => x > -2400 && x < -1500 && z > -1500 && z < -1200; // the whole loop
  let st = { tick: 0, cars: [{ id: 'a', s: stop.s, v: 0, mode: 'dwell', t: SERVICE.dwell, door: 1, last: 0 }, { id: 'b', s: stop.s + 300, v: SERVICE.top, mode: 'run', t: 0, door: 0, last: 1 }] };
  st = run(st, 5, { held });
  assert.ok(st.cars.every((c) => c.away && c.v === 0), 'both cars are off the street');
  const cars = createWharfStreetcars({ add() {} }, { ground: () => 3 });
  cars.setHold(held); cars.update({ dt: 1 / 60 });
  const p = carPose(path, cars.state.cars[0], () => 3);
  assert.equal(cars.nearby({ x: p.x, z: p.z }).filter((c) => c.body).length, 0, 'no car solid in the race\'s road');
  assert.equal(cars.yieldPoints().length, 0);
  st = run(st, 30, {});
  assert.ok(st.cars.every((c) => !c.away), 'back on the street after the race');
  assert.ok(st.cars.some((c) => c.v > 1), 'and running again');
});

test('the cab meets the cars as solid bodies, and traffic gives way to them', () => {
  const cars = createWharfStreetcars({ add() {} }, { ground: () => 3 });
  const p = carPose(path, cars.state.cars[0], () => 3);
  const circles = cars.nearby({ x: p.x, z: p.z }).filter((c) => !c.pole);
  assert.ok(circles.length >= 10 && circles.every((c) => c.body && c.body.kind === 'streetcar' && c.body.mass >= 15000));
  assert.ok(cars.yieldPoints().length >= 10);
  assert.equal(cars.nearby({ x: 0, z: 0 }).length, 0, 'nothing at the Ferry Building');
});

test('budget: nothing built at the Ferry Building; near the Wharf a few draws and under 40,000 triangles', () => {
  const scene = { children: [], add(o) { this.children.push(o); } };
  const cars = createWharfStreetcars(scene, { ground: () => 3 });
  cars.view({ position: { x: 0, y: 20, z: 0 } });
  assert.equal(cars.info().built, false);
  assert.ok(boxDistance(0, 0) > WAKE_M);
  cars.view({ position: { x: -1900, y: 20, z: -1380 } });
  const info = cars.info();
  assert.ok(info.built && info.visible);
  let draws = 0; scene.children[0].traverse((o) => { if (o.isMesh) draws++; });
  assert.ok(draws <= 8, `${draws} draws`); // rails, overhead line, four car meshes, doors, signs
  assert.ok(info.triangles < 40000, `${info.triangles} triangles`);
  assert.ok(nearest(path, -1975, -1404).dist < 7);
});

test('the rails run clear of every building, pier shed and street sign along the loop', async () => {
  const { prepareWorld } = await import('../world.mjs');
  const tile = (n) => fs.readFileSync(new URL('../../public/tiles/sf/' + n, import.meta.url)), file = (n) => JSON.parse(tile(n + '.json'));
  const { world } = prepareWorld(tile('world.colliders.bin'), file('roads'), file('boundary'));
  const inPoly = (x, z, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, zi] = P[i], [xj, zj] = P[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
  const solids = world.tiles.flatMap((t) => t.buildings).filter((b) => b.footprint.some(([x, z]) => x > -2150 && x < -1580 && z > -1520 && z < -1220));
  for (let s = 0; s < path.length; s += 1) {
    const q = pathAt(path, s);
    for (const u of [-1.5, 0, 1.5]) { const x = q.x - q.tz * u, z = q.z + q.tx * u; for (const b of solids) assert.ok(!inPoly(x, z, b.footprint), `${b.id} on the rails at ${s} m`); }
  }
  for (const o of Object.values(file('street-furniture')).flat()) if (o && typeof o.x === 'number') assert.ok(nearest(path, o.x, o.z).dist > 1.6, `${o.id} on the rails`);
});

test('every rail and trackway face looks up, over the drawn asphalt', async () => {
  const { railGeometry, RAIL_LIFT } = await import('./index.js');
  const p = railGeometry(buildLoop(), () => 0).attributes.position.array;
  let down = 0, low = Infinity;
  for (let i = 0; i < p.length; i += 9) {
    const ax = p[i + 3] - p[i], az = p[i + 5] - p[i + 2], bx = p[i + 6] - p[i], bz = p[i + 8] - p[i + 2];
    if (az * bx - ax * bz <= 0) down++;
    low = Math.min(low, p[i + 1], p[i + 4], p[i + 7]);
  }
  assert.equal(down, 0, 'a face turned down is culled from above and the rails vanish');
  assert.ok(RAIL_LIFT >= 0.25 && low >= 0.25, `the trackway sits over the asphalt, which is drawn 0.15-0.2 m above the ground (lowest ${low.toFixed(3)} m)`);
});

test('overhead line: the wire runs over the track and the poles stand on the sidewalk, clear of trees, furniture and buildings', async () => {
  const { POLES } = await import('./index.js');
  const { wharfPoleGround } = await import('./make-overhead.mjs');
  const { OVERHEAD } = await import('../streetcar/overhead.mjs');
  const ground = wharfPoleGround();
  assert.ok(POLES.length >= 30, `${POLES.length} poles`);
  for (const p of POLES) {
    const where = `pole at ${p.s} m (${p.x}, ${p.z})`;
    assert.equal(ground.inRoad(p.x, p.z), null, `${where} stands on asphalt`);
    assert.ok(!ground.byBuilding(p.x, p.z), `${where} is in a building`);
    assert.ok(ground.furniture.every((o) => Math.hypot(o.x - p.x, o.z - p.z) >= 1), `${where} by street furniture`);
    assert.ok(ground.trees.every(([, x, z]) => Math.hypot(x - p.x, z - p.z) >= 3), `${where} under a street tree`);
    assert.ok(p.u > 0 && p.u <= OVERHEAD.reach, `${where} is ${p.u} m from its track, on the curb side`);
    assert.ok(nearest(path, p.hx, p.hz).dist < 0.3, `${where}: its hanger is over the track`);
  }
  const gaps = POLES.map((p, i) => (i ? p.s - POLES[i - 1].s : p.s + path.length - POLES[POLES.length - 1].s));
  assert.ok(Math.max(...gaps) <= OVERHEAD.every + OVERHEAD.slide, `a span of ${Math.max(...gaps)} m`);
});

test('overhead line: one mesh under 6,000 triangles, every face turned outward, and the poles are solid to the cab', async () => {
  const { overheadGeometry } = await import('../streetcar/overhead-view.js');
  const { wireLine } = await import('../streetcar/overhead.mjs');
  const { POLES } = await import('./index.js');
  const g = overheadGeometry(POLES, wireLine({ length: path.length, at: (s) => pathAt(path, s) }, { closed: true }), { base: () => 0, railTop: () => 0.27 });
  const p = g.attributes.position.array, n = g.attributes.normal.array;
  assert.ok(p.length / 9 < 6000, `${p.length / 9} triangles`);
  let inward = 0;
  for (let i = 0; i < p.length; i += 9) {
    const a = [p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]], b = [p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]];
    const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    if (c[0] * n[i] + c[1] * n[i + 1] + c[2] * n[i + 2] <= 0) inward++;
  }
  assert.equal(inward, 0, 'faces wound against their normal are culled');
  const cars = createWharfStreetcars({ add() {} }, { ground: () => 3 });
  const pole = POLES[3], hit = cars.nearby({ x: pole.x, z: pole.z }).filter((c) => c.pole);
  assert.ok(hit.some((c) => Math.hypot(c.x - pole.x, c.z - pole.z) < 0.01 && c.r >= 0.15));
  assert.equal(cars.nearby({ x: 0, z: 0 }).length, 0, 'nothing at the Ferry Building');
});
