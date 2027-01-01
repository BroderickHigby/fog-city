// LC_ALL=C node --test waterfront/wrecks/wrecks.spec-node.mjs
// Big crashes (owner, 2026-12-24: "the wrecking physics and stuff should be cooler"). The task board's test: a big crash
// throws at least two parts and bends metal, the steering stays as it was, and the player drives again within 3 s.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildWorld, createRig, startAt, HZ, DT, speedOf } from '../physics-eval/rig.mjs';
import { createParts, PARTS } from './parts.mjs';
import { addDent, createDents, dentAt, DENT } from './dents.mjs';
import { createSlow, SLOW } from './slow.mjs';

const wall = buildWorld([{ tileId: 'w', buildings: [{ id: 'a', footprint: [[-30, -60], [30, -60], [30, -40], [-30, -40]], baseY: 0, topY: 9 }], ground: null }]);
const hit = (speed, at = {}) => ({ x: 0, y: 0, z: 0, heading: 0, vx: 0, vz: -speed * .3, speed, at: { x: 0, z: -2.25, ...at }, color: '#e7e9eb' });

test('a small bump throws nothing; a big crash throws two parts or more, and a bigger one more', () => {
  const thrown = (speed) => createParts({ floor: () => 0 }).crash(hit(speed));
  assert.equal(thrown(8), 0);
  assert.ok(thrown(PARTS.from) >= 2 && thrown(27) >= 3 && thrown(27) > thrown(PARTS.from) && thrown(80) <= PARTS.perCrash);
});

test('the parts fly, tumble and come to rest on the road, never below it, and go after a while', () => {
  const slope = (x, z) => .12 * x - .08 * z, parts = createParts({ floor: slope });
  parts.crash(hit(27)); parts.crash({ ...hit(22, { x: .95, z: .3 }), x: 3 });
  let high = 0, low = Infinity, far = 0, gone = null;
  for (let i = 0; i < 40 * HZ && gone === null; i++) {
    parts.step(DT);
    parts.each((p) => { const over = p.body.y - slope(p.body.x, p.body.z); high = Math.max(high, over); low = Math.min(low, over); far = Math.max(far, Math.hypot(p.body.x, p.body.z)); });
    if (!parts.count()) gone = i * DT;
  }
  assert.ok(high > .9, `flew ${high.toFixed(2)} m high`);
  assert.ok(low > -.03, `lowest ${low.toFixed(3)} m`);
  assert.ok(far > 3 && far < 60, `flew ${far.toFixed(1)} m`);
  assert.ok(gone !== null && gone >= PARTS.life && gone < PARTS.life + 3);
});

test('in a tunnel the parts and the wheels stay between its walls, on the road under the hill', () => {
  // (a road 12 m wide. Beside it, and for all that was up there before, the floor is the hill, 9 m over the road)
  const floor = (x, z, y) => (Math.abs(x) < 6 && y < 8 ? 0 : 9), thin = (x, z, r, y) => y < 5 && Math.abs(Math.abs(x) - 5.8) < .2 + r;
  for (const blocked of [() => false, thin]) for (const side of [-1, 1]) {
    const parts = createParts({ floor, blocked }), into = { x: side * 4.4, y: 0, z: 0, heading: side * 1.15 };
    // (into the wall at 80 mph, as fast as the parts fly on, and once more off a car whose front stands in the wall)
    for (const vx of [32, 4]) parts.crash({ ...hit(35, { x: side * .9 }), ...into, vx: side * vx, vz: -14 });
    for (const back of [-1.3, 1.3]) parts.shed('wheel', { ...into, vx: side * 20, vz: -9, at: [side * .9, .34, back] });
    for (let i = 0; i < 6 * HZ; i++) {
      parts.step(DT);
      parts.each(({ kind, body }) => assert.ok(body.y > -.01 && body.y < 7 && Math.abs(body.x) < 6, `${kind} at ${body.x.toFixed(2)} m from the middle, ${body.y.toFixed(2)} m high`));
    }
    assert.equal(parts.count(), 2 * PARTS.perCrash + 2);
  }
});

test('a part never touches a person: it stops short', () => {
  const person = { x: 0, z: -9, r: .3 }, parts = createParts({ floor: () => 0, people: () => [person] });
  parts.crash(hit(30));
  for (let i = 0; i < 8 * HZ; i++) { parts.step(DT); parts.each((p) => assert.ok(Math.hypot(p.body.x - person.x, p.body.z - person.z) > .7)); }
});

test('never more than the pool, however many cars crash, and the same crash flies the same way', () => {
  const run = () => { const parts = createParts({ floor: () => 0 }); for (let i = 0; i < 20; i++) { parts.crash({ ...hit(35), x: i * 4 }); parts.step(DT); assert.ok(parts.count() <= PARTS.most); } const out = []; parts.each((p) => out.push(p.kind, p.body.x, p.body.y)); return out; };
  assert.deepEqual(run(), run());
});

test('a big crash bends the metal where it hit; the same place gets worse, a small bump does nothing', () => {
  const dents = createDents();
  assert.equal(addDent(dents, { x: 0, z: -2.25, speed: 5 }), null);
  assert.ok(addDent(dents, { x: .3, z: -2.25, speed: 20 }));
  const once = dentAt(dents, .3, .6, -2.2), away = dentAt(dents, 0, .6, 2.2);
  assert.ok(once > .05 && away === 0, `${once} ${away}`);
  addDent(dents, { x: .35, z: -2.2, speed: 25 });
  assert.equal(dents.list.length, 1);
  assert.ok(dentAt(dents, .3, .6, -2.2) >= once && dentAt(dents, .3, .6, -2.2) <= DENT.worst + DENT.cave.more);
  for (let i = 0; i < 9; i++) addDent(dents, { x: i % 2 ? .96 : -.96, z: i * .5 - 2, speed: 30 });
  assert.ok(dents.list.length <= DENT.marks);
});

test('a big crash slows time for a moment, then lets go; small ones and the next few seconds do not', () => {
  const slow = createSlow(); let real = 0, game = 0, least = 1;
  slow.crash(8); assert.equal(slow.scale(1 / 60), 1);
  slow.crash(SLOW.from + 8);
  for (let i = 0; i < 180; i++) { const k = slow.scale(1 / 60); real += 1 / 60; game += k / 60; least = Math.min(least, k); }
  assert.ok(least < .5 && least >= .25, `slowest ${least}`);
  assert.ok(real - game > .2 && real - game < .7, `it costs ${(real - game).toFixed(2)} s`);
  assert.equal(slow.scale(1 / 60), 1);
  slow.crash(40); assert.equal(slow.scale(1 / 60), 1, 'not twice in a row');
});

test('after a 60 mph crash into a wall the player drives again within 3 s, and the car steers as before', () => {
  for (const heading of [0, .5, .9]) {
    const rig = createRig({ world: wall, car: { ...startAt(26.8), z: -20, x: -10, heading } });
    let crash = null, again = null;
    for (let i = 0; i < 8 * HZ; i++) {
      const c = rig.car, was = c.hits;
      rig.step(crash === null ? { throttle: .4 } : { throttle: -1 });
      if (rig.car.hits > was) crash ??= i;
      if (crash !== null && again === null && !rig.suspension.tumble && rig.car.grounded !== false && rig.car.speed < -2) again = (i - crash) * DT;
    }
    assert.ok(crash !== null && again !== null && again < 3, `heading ${heading}: drives again after ${again} s`);
    const turn = (car) => { const r = createRig({ car: { ...startAt(15), hits: car.hits, damage: car.damage } }); for (let i = 0; i < HZ; i++) r.step({ throttle: .2, steer: 1 }); return r.car.heading; };
    assert.equal(turn(rig.car), turn(startAt(0)));
    assert.ok(Number.isFinite(speedOf(rig.car)));
  }
});
