// Street objects react to the car by their weight, their size and its speed (knocks.mjs, body.mjs, weights.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { CAR, makeCar } from '../../src/sim/car.ts';
import { createKnocks, KNOCKABLE_KINDS, SPILL } from './knocks.mjs';
import { WEIGHTS, footprint, weightOf } from './weights.mjs';
import { makeBody, moveBody, span, tiltOf } from './body.mjs';
import { splitPieces } from './pieces.mjs';

const DT = 1 / 60;
const lies = (tilt) => Math.abs(tilt - Math.PI / 2) < 0.12;
/** A car driving north (-z) at v toward one object 12 m ahead (offset `side` to its right), rolling on at its own speed. */
function run(kind, v, { side = 0, seconds = 12 / v + (v < 4 ? 16 : 7), item = {}, ...world } = {}) {
  const knocks = createKnocks(world);
  const it = { key: 'test:' + kind, kind, x: side, z: -12, y: 0, yaw: 0, ...item };
  knocks.add({ near: (p, reach) => (Math.hypot(it.x - p.x, it.z - p.z) < reach + 4 ? [it] : []) });
  let car = { ...makeCar(0, 0, 0, 0), speed: v }, first = null, contacts = [];
  const trace = [];
  for (let i = 0; i < seconds * 60; i++) {
    const next = { ...car, z: car.z - car.speed * DT, x: car.x + (car.lateral ?? 0) * DT };
    const was = knocks.knocked(it.key);
    car = knocks.step(next, DT, contacts);
    if (!was && knocks.knocked(it.key)) first = 1 - car.speed / next.speed;
    const p = knocks.pose(it.key);
    trace.push(p ? { x: p.x, y: p.y, z: p.z, q: [...p.q], low: span(p)[0], tilt: tiltOf(p), rest: p.rest } : null);
  }
  const pose = knocks.pose(it.key);
  return { knocks, it, first, pose, trace, car, contacts, moved: pose ? Math.hypot(pose.x - it.x, pose.z - it.z) : 0 };
}

test('one table: every kind has a real weight and size, and the furniture kinds are in it', () => {
  for (const [kind, { kg, size, low }] of Object.entries(WEIGHTS)) {
    // (a paper cup out of a bin weighs next to nothing)
    assert.ok(kg >= (kind.startsWith('spill-') ? 0.01 : 2) && kg <= 4500, kind);
    assert.ok(size.length === 3 && size.every((m) => m > 0.05 && m < 8), kind);
    assert.ok(low > 0.1 && low < 0.9, kind);
  }
  for (const kind of KNOCKABLE_KINDS) assert.ok(WEIGHTS[kind], kind);
  for (const fixed of ['bollard']) assert.ok(!KNOCKABLE_KINDS.includes(fixed), fixed);
});

test('from a creep to 110 mph every object moves, comes to rest on the ground, and never goes through it', () => {
  for (const v of [2, 8, 20, 50]) for (const kind of Object.keys(WEIGHTS)) {
    const r = run(kind, v), what = `${kind} at ${v} m/s`;
    assert.ok(r.pose, what + ' is struck');
    // (a truck three times the car's weight only gives an inch or two at walking speed)
    assert.ok(r.moved > (weightOf(kind).kg > 2000 ? 0.02 : 0.3) && r.moved < 100, `${what} moved ${r.moved}`);
    assert.ok(r.pose.rest, what + ' is at rest');
    const held = r.trace.filter(Boolean);
    assert.ok(Math.min(...held.map((p) => p.low)) > -0.08, what + ' sank ' + Math.min(...held.map((p) => p.low)));
    assert.ok(Math.max(...held.map((p) => p.low)) < 3, what + ' flew ' + Math.max(...held.map((p) => p.low)));
    assert.ok(r.car.speed > 0 && r.car.speed < v, what + ' costs speed');
  }
});

test('light things hardly slow the car, a loaded cart does, and the car loses just what the object gains', () => {
  const cone = run('cone', 15).first, bin = run('litter-bin', 15).first, cart = run('ai-barista-kiosk', 15).first;
  assert.ok(cone < 0.004, 'cone ' + cone);
  assert.ok(bin > 0.01 && bin < 0.05, 'bin ' + bin);
  assert.ok(cart > 0.08 && cart < 0.25, 'cart ' + cart);
  // One blow, before friction: momentum in is momentum out.
  const knocks = createKnocks(), it = { key: 'k', kind: 'stall-table', x: 0.4, z: -2.6, y: 0, yaw: 0 };
  knocks.add({ near: () => [it] });
  const before = { ...makeCar(0, 0, 0, 0), speed: 12 }, after = knocks.step(before, DT), s = knocks.pose('k');
  assert.ok(Math.abs(CAR.mass * (before.speed - after.speed) + s.kg * s.vz) < 1e-6, 'along');
  assert.ok(Math.abs(CAR.mass * (after.lateral ?? 0) + s.kg * s.vx) < 1e-6, 'across');
  // Grip and the rest of the car are not this file's.
  assert.deepEqual({ ...after, speed: 0, lateral: 0 }, { ...before, speed: 0, lateral: 0 });
});

test('a tall thing struck low tips over, a low one slides, and a slow nudge only pushes a cart', () => {
  assert.ok(lies(run('ai-barista-kiosk', 12).pose && tiltOf(run('ai-barista-kiosk', 12).pose)), 'the kiosk lies on its side');
  assert.ok(tiltOf(run('group-parklet-umbrellas', 12).pose) < 0.1, 'the parklet deck slides');
  assert.ok(tiltOf(run('ai-barista-kiosk', 1.5).pose) < 0.1, 'nudged, the kiosk stands');
});

test('struck off-center, a light object goes out to that side; a car that misses leaves it standing', () => {
  assert.ok(run('litter-bin', 20, { side: 0.9 }).pose.x > 2);
  assert.ok(run('litter-bin', 20, { side: -0.9 }).pose.x < -2);
  assert.equal(run('litter-bin', 20, { side: 1.6 }).pose, null);
});

test('a heavy object ahead of the nose stays ahead of it: the car never drives through it', () => {
  for (const v of [6, 14, 30, 50]) {
    const knocks = createKnocks(), it = { key: 'k', kind: 'group-parklet-umbrellas', x: 0, z: -12, y: 0, yaw: 0 };
    knocks.add({ near: () => [it] });
    let car = { ...makeCar(0, 0, 0, 0), speed: v }, deepest = 0;
    for (let i = 0; i < 240; i++) {
      car = knocks.step({ ...car, z: car.z - car.speed * DT }, DT);
      const s = knocks.pose('k');
      // (one shed to the side may be passed: only what is still before the nose counts)
      if (s && !s.rest && Math.abs(s.x) < 1.2) deepest = Math.max(deepest, (car.z - CAR.halfLength) < s.z ? s.z - (car.z - CAR.halfLength) : 0);
    }
    assert.ok(deepest < 0.6, `${v} m/s: the nose got ${deepest} m past its middle`);
  }
});

test('people are never hit: a loose object heading at someone stops short of them', () => {
  for (const kind of ['litter-bin', 'stall-table', 'ai-barista-kiosk']) for (const v of [8, 25, 50]) {
    // Someone stands in the way of the flight, 7 m past the object.
    const free = run(kind, v), dx = free.pose.x - free.it.x, dz = free.pose.z - free.it.z, l = Math.hypot(dx, dz);
    const person = { x: free.it.x + dx / l * 7, z: free.it.z + dz / l * 7, r: 0.35 };
    const r = run(kind, v, { people: () => [person] });
    const nearest = Math.min(...r.trace.filter(Boolean).map((p) => Math.hypot(p.x - person.x, p.z - person.z)));
    assert.ok(nearest > 0.75, `${kind} at ${v}: ${nearest}`);
  }
});

test('a wall stops it: nothing ends up behind a building face', () => {
  const blocked = (x, z, r) => z - r < -18;
  for (const kind of ['cone', 'litter-bin', 'stall-table', 'ai-barista-kiosk']) for (const v of [10, 25, 50]) {
    const knocks = createKnocks({ blocked }), it = { key: 'k', kind, x: 0.2, z: -12, y: 0, yaw: 0 };
    knocks.add({ near: () => [it] });
    let car = { ...makeCar(0, 0, 0, 0), speed: v };
    for (let i = 0; i < 360; i++) { const z = Math.max(-14.5, car.z - car.speed * DT); car = knocks.step({ ...car, z, speed: z === -14.5 ? 0 : car.speed }, DT); }
    assert.ok(knocks.pose('k').z > -18.05, `${kind} at ${v}: ${knocks.pose('k').z}`);
  }
});

test('an object made of parts comes apart: they leave with it, each its own way', () => {
  const parts = [0, 1, 2].map((i) => ({ key: 'tray' + i, kind: 'stall-tray', x: (i - 1) * 0.5, y: 0.79, z: -12, yaw: 0 }));
  const r = run('stall-table', 14, { item: { parts } });
  const ends = parts.map((p) => r.knocks.pose(p.key));
  for (const [i, s] of ends.entries()) {
    assert.ok(s?.rest, 'tray ' + i + ' lies still');
    assert.ok(span(s)[0] < 0.05, 'on the ground');
    assert.ok(Math.hypot(s.x - parts[i].x, s.z - parts[i].z) > 1, 'thrown');
  }
  assert.ok(Math.hypot(ends[0].x - ends[1].x, ends[0].z - ends[1].z) > 0.3 && Math.hypot(ends[1].x - ends[2].x, ends[1].z - ends[2].z) > 0.3, 'apart');
});

test('a loose object knocks on what it runs into, unless that is much heavier', () => {
  const at = (key, kind, z) => ({ key, kind, x: 0.6, z, y: 0, yaw: 0 });
  const items = [at('a', 'litter-bin', -12), at('b', 'news-rack', -15.5), at('c', 'cone', -40)];
  items[1].x = 2.2;
  const knocks = createKnocks();
  knocks.add({ near: (p, reach) => items.filter((i) => Math.hypot(i.x - p.x, i.z - p.z) < reach + 1) });
  let car = { ...makeCar(0, 0, 0, 0), speed: 20 };
  for (let i = 0; i < 60; i++) car = knocks.step({ ...car, z: Math.max(-11, car.z - car.speed * DT), speed: car.z < -11 ? 0 : car.speed }, DT);
  assert.ok(knocks.knocked('a') && knocks.knocked('b') && !knocks.knocked('c'));
});

test('a knocked object lying in the road is knocked on again by the next car through', () => {
  const r = run('litter-bin', 20), lay = { x: r.pose.x, z: r.pose.z };
  let car = { ...makeCar(lay.x, lay.z + 15, 0, 0), speed: 12 };
  for (let i = 0; i < 8 * 60; i++) car = r.knocks.step({ ...car, z: car.z - car.speed * DT }, DT);
  const now = r.knocks.pose(r.it.key);
  assert.ok(now.rest && Math.hypot(now.x - lay.x, now.z - lay.z) > 2);
  assert.ok(car.speed < 12);
  assert.equal(r.knocks.info().knocked, 1, 'still one object');
});

test('a thing struck in the air as the car is gone lies on the ground when somebody comes back, and still where it fell', () => {
  for (const kind of ['share-bike', 'litter-bin', 'bench', 'planter-concrete']) {
    const r = run(kind, 40, { seconds: .4 }), before = r.pose; // (just struck: it flies)
    assert.ok(before && !before.rest, kind + ' flies');
    r.knocks.step({ ...makeCar(0, -400, 0, 0), speed: 40 }, DT);
    const s = r.knocks.pose(r.it.key), x = s.x, z = s.z;
    assert.ok(s.rest && Math.abs(span(s)[0] - s.floor) < .06, `${kind} hangs ${(span(s)[0] - s.floor).toFixed(2)} m over the road`);
    for (let i = 0; i < 600; i++) r.knocks.step(makeCar(0, -400 + i * .6, 0, 0), DT);
    const later = r.knocks.pose(r.it.key);
    assert.ok(Math.hypot(later.x - x, later.z - z) < .01, kind);
  }
});
test('the car step hears of heavy hits only, and its walls list loses what can be moved', () => {
  assert.equal(run('cone', 15).contacts.length, 0);
  const [hit] = run('ai-barista-kiosk', 15).contacts;
  assert.ok(hit.j > 0 && hit.nz > 0.8 && hit.speed > 10, JSON.stringify(hit));
  const knocks = createKnocks();
  assert.deepEqual(knocks.filter([{ x: 0, z: 0, r: 1, knock: 'a' }, { x: 1, z: 0, r: 1 }]), [{ x: 1, z: 0, r: 1 }]);
});

test('the same hit gives the same flight each time, and reset puts everything back', () => {
  assert.deepEqual(run('bench', 31).trace, run('bench', 31).trace);
  const r = run('bench', 10), before = r.knocks.changes();
  r.knocks.reset();
  assert.equal(r.knocks.pose(r.it.key), null);
  assert.ok(r.knocks.changes() > before);
  assert.equal(r.knocks.moving(), false);
});

test('a body dropped on its corner falls flat; one left standing stays where it is', () => {
  const s = makeBody({ x: 0, y: 1, z: 0, kg: 20, size: [0.6, 0.6, 0.6], low: 0.5 });
  s.q = [Math.sin(0.35), 0, 0, Math.cos(0.35)];
  for (let i = 0; i < 300; i++) moveBody(s, DT, 0);
  assert.ok(s.rest && Math.abs(span(s)[0]) < 0.02);
  const t = makeBody({ x: 0, z: 0, kg: 42, size: [2.9, 3.1, 2.9], low: 0.68 });
  for (let i = 0; i < 120; i++) moveBody(t, DT, 0);
  assert.ok(t.rest && Math.hypot(t.x, t.z) < 0.01 && tiltOf(t) < 0.01);
});

test('a long thing is reached along its whole length, whichever way it is turned', () => {
  const row = footprint(10, 20, 0, [6, 1, 0.8]);
  assert.ok(Math.min(...row.map((c) => c.x - c.r)) < 7.01 && Math.max(...row.map((c) => c.x + c.r)) > 12.99);
  const turned = footprint(10, 20, Math.PI / 2, [6, 1, 0.8]);
  assert.ok(Math.max(...turned.map((c) => c.z + c.r)) > 22.99 && turned.every((c) => Math.abs(c.x - 10) < 1e-6));
});

test('a group splits into the pieces that do not touch; what hangs in the air goes with what stands under it', () => {
  // Boxes as 8 corners and 12 triangles.
  const position = [], index = [];
  const box = (x0, y0, z0, x1, y1, z1) => {
    const o = position.length / 3;
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) position.push(x, y, z);
    for (const [a, b, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) index.push(o + a, o + b, o + c, o + a, o + c, o + d);
  };
  box(0, 0, 0, 0.1, 0.7, 0.1); box(-0.3, 0.7, -0.3, 0.4, 0.75, 0.4); // a table: leg and top touch
  box(2, 0, 0, 2.4, 0.9, 0.4); // a chair
  box(2.0, 2, 0, 2.5, 2.1, 0.4); // a hood in the air over it
  const pieces = splitPieces([{ position: new Float32Array(position), index }]);
  assert.equal(pieces.length, 2);
  assert.deepEqual(pieces.map((p) => p.triangles[0].length), [72, 72]);
  assert.ok(Math.abs(pieces[0].share + pieces[1].share - 1) < 1e-9);
  assert.ok(Math.abs(pieces[1].box[4] - 2.1) < 1e-6);
});

test('a thing taken out of the street (forget) stands no more as knocked, and a source taken away (remove) is struck no more', () => {
  const knocks = createKnocks(), it = { key: 'event:1', kind: 'street-robot', x: 0, z: -6, y: 0, yaw: 0 }, other = { ...it, key: 'mine', x: 40 }, source = knocks.add({ near: () => [it] });
  const drive = (x = 0) => { let car = { ...makeCar(x, 0, 0, 0), speed: 12 }; for (let i = 0; i < 60; i++) car = knocks.step({ ...car, z: car.z - car.speed * DT }, DT); return car; };
  knocks.add({ near: () => [other] });
  drive();
  assert.ok(knocks.knocked('event:1') && knocks.pose('event:1') && !knocks.knocked('mine'));
  const changes = knocks.changes();
  knocks.forget(['event:1', 'never there']);
  assert.ok(!knocks.knocked('event:1') && knocks.pose('event:1') === null && knocks.changes() > changes);
  drive();
  assert.ok(knocks.knocked('event:1'), 'its source still has it: it stands there again');
  knocks.forget(['event:1']); knocks.remove(source); knocks.remove(source);
  assert.equal(drive().speed, 12);
  assert.ok(!knocks.knocked('event:1'));
  drive(40);
  assert.ok(knocks.knocked('mine'), 'the other source is still there');
});

test('a struck litter bin flies and its trash spills out; a struck bench spills nothing, and old trash is cleared', () => {
  const bins = Array.from({ length: 12 }, (_, i) => ({ key: 'bin' + i, kind: 'litter-bin', x: 0, y: 0, z: -10 - i * 12, yaw: 0 }));
  const knocks = createKnocks();
  knocks.add({ near: (p, reach) => bins.filter((b) => Math.abs(b.z - p.z) < reach) });
  let car = { ...makeCar(0, 0, 0), speed: 25 };
  const count = () => { let n = 0; knocks.spilled(() => n++); return n; };
  for (let i = 0; i < 60; i++) { car = { ...car, z: car.z - car.speed / 60 }; car = knocks.step(car, 1 / 60); }
  assert.ok(Math.hypot(knocks.pose('bin0').x, knocks.pose('bin0').z + 10) > 4, 'the first bin flew');
  assert.equal(count(), SPILL.kinds.length * 2);
  for (let i = 0; i < 400; i++) { car = { ...car, z: car.z - car.speed / 60 }; car = knocks.step(car, 1 / 60); }
  assert.equal(knocks.info().knocked, 12);
  assert.ok(count() <= SPILL.most, 'trash about: ' + count());
  assert.ok(car.speed > 14, 'twelve bins cost some speed only: ' + car.speed.toFixed(1));
});
