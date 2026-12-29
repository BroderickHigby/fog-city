// Issue 723: the count of gnomes hit (and how many the city has), and a knocked toadstool that lies on the road, not in it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as T from 'three';
import { KINDS_OF, createSpots } from './spots.mjs';
import { GNOMES_IN, createTroupe, rest, sides } from './troupe.mjs';
import { makeShapes } from './shapes.js';
import { tallyText } from './tally.js';

const roads = JSON.parse(readFileSync(new URL('../../public/tiles/sf/roads.json', import.meta.url)));
const spotOf = (kind, more = {}) => ({ id: 't', serial: 0, kind, x: 0, z: 0, dx: 0, dz: -1, side: 1, width: 11.4, h: 0.37, ...more });

test('1. the count of each kind of place is the gnomes it really has', () => {
  for (const kind of KINDS_OF) assert.equal(GNOMES_IN[kind], createTroupe(spotOf(kind), { at: sides(spotOf(kind))[0] }).gnomes.length, kind);
});

test('2. the census of the city is every gnome of every place dealt, the same each time, in slices', () => {
  const count = (seed, n) => { const s = createSpots(roads, seed); assert.equal(s.census(() => 1, n), null, 'nothing before the streets are in'); s.build(); let total = null, calls = 0; while (total === null) { total = s.census((k) => GNOMES_IN[k], n); calls++; } return { total, calls, s }; };
  const a = count(1, 500), b = count(1, 37);
  assert.equal(a.total, b.total);
  assert.ok(a.total > 30000, String(a.total));
  assert.ok(a.calls > 10, 'one slice of 500 streets a frame: ' + a.calls + ' frames');
  // (it is what near() deals the first time, place by place)
  const s = createSpots(roads, 1); s.build();
  const dealt = s.near(-3000, 3000, 30000).reduce((n, p) => n + GNOMES_IN[p.kind], 0);
  assert.equal(a.total, dealt);
  assert.equal(a.total, 33335, 'seed 1: the number the issue names');
  // (the census does not change what stands on the streets)
  const before = a.s.near(-3800, -900, 600).map((p) => p.id + p.kind).join();
  assert.equal(before, s.near(-3800, -900, 600).map((p) => p.id + p.kind).join());
});

/** Drives a car north over a place at v m/s; returns its troupe and every event. */
function drive(kind, { v = 15, mine = true, s = 14, back = false } = {}) {
  const spot = spotOf(kind), at = sides(spot)[0], it = createTroupe(spot, { at }), car = { x: at, y: 0, z: 60, heading: 0, speed: v, mine }, said = [];
  for (let t = 0; t < s; t += 1 / 30) {
    car.z -= v / 30;
    // (and back again over the same place, while what it knocked still lies there)
    if (back && car.z < -12) { car.heading = Math.PI; car.speed = -v; v = -v; }
    for (const e of it.step(1 / 30, [car])) said.push(e);
  }
  return { it, said, n: (type) => said.filter((e) => e.type === type).length };
}

test('3. each gnome knocked counts once; traffic counts none', () => {
  for (const kind of ['march', 'tower', 'ring', 'crossing', 'bunch', 'rope']) {
    const r = drive(kind, { s: 16 }), got = r.said.filter((e) => e.type === 'gnome').map((e) => e.n);
    assert.ok(got.length >= 1, kind + ' counts none');
    assert.equal(new Set(got).size, got.length, kind + ' counts one twice: ' + got);
    assert.ok(got.every((n) => n >= 0 && n < GNOMES_IN[kind]), kind + ' ' + got);
    assert.equal(got.length, r.it.gnomes.filter((g) => g.knocked).length, kind);
  }
  // (a car stopping on what it knocked hits them again: they still count once)
  const spot = spotOf('march'), at = sides(spot)[0], it = createTroupe(spot, { at }), said = [];
  const car = { x: at, y: 0, z: 30, heading: 0, speed: 15, mine: true };
  for (let t = 0; t < 12; t += 1 / 30) { car.z -= car.speed / 30; if (car.z < -6) car.speed = -car.speed, car.z = -6; if (car.z > 8 && car.speed < 0) car.speed = 15; for (const e of it.step(1 / 30, [car])) said.push(e); }
  const twice = said.filter((e) => e.type === 'gnome').map((e) => e.n);
  assert.ok(said.filter((e) => e.type === 'bonk').length > twice.length, 'hit again: ' + said.filter((e) => e.type === 'bonk').length + ' bonks');
  assert.equal(new Set(twice).size, twice.length);
  for (const kind of KINDS_OF) assert.equal(drive(kind, { mine: false, v: 9 }).n('gnome'), 0, kind);
});

// ---------------------------------------------------------------- the shapes on the ground, by their real points
const shape = {};
for (const [name, near] of makeShapes()) if ((name === 'gnome' || name === 'stool') && !shape[name]) shape[name] = near;
const m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), p = new T.Vector3(), k = new T.Vector3(), v3 = new T.Vector3();
/** The lowest point of an item as the stage draws it (stage.js put()). */
function lowest(it) {
  m.compose(p.set(it.x, it.y, it.z), q.setFromEuler(e.set(-it.tip, -it.yaw, it.roll, 'YXZ')), k.setScalar(it.size));
  const pos = shape[it.kind].attributes.position; let low = Infinity;
  for (let i = 0; i < pos.count; i++) low = Math.min(low, v3.fromBufferAttribute(pos, i).applyMatrix4(m).y);
  return low;
}

test('4. the toadstool and the gnomes hit never go into the ground', () => {
  for (const h of [0.37, 0.11, 0.73, 0.52]) {
    const spot = spotOf('ring', { h }), at = sides(spot)[0], it = createTroupe(spot, { at }), car = { x: at, y: 0, z: 40, heading: 0, speed: 15, mine: true };
    let worst = { d: 0 }, flew = false;
    for (let t = 0; t < 9; t += 1 / 60) {
      car.z -= car.speed / 60; it.step(1 / 60, [car]);
      for (const i of [it.stool, ...it.gnomes]) { if (i.mode === 'fly') flew ||= i === it.stool; if (!['fly', 'lie', 'rise'].includes(i.mode)) continue; const d = lowest(i); if (d < worst.d) worst = { d, kind: i.kind, mode: i.mode, t }; }
    }
    assert.ok(flew, 'the toadstool was hit (h ' + h + ')');
    assert.ok(worst.d > -0.02, 'h ' + h + ': ' + JSON.stringify(worst));
  }
  for (const kind of ['march', 'tower', 'crossing']) {
    const r = drive(kind, { s: 3 }); let worst = 0;
    for (const g of r.it.gnomes) if (['fly', 'lie', 'rise'].includes(g.mode)) worst = Math.min(worst, lowest(g));
    assert.ok(worst > -0.02, kind + ' ' + worst);
  }
});

test('5. the toadstool at rest lies with its cap on the ground, not floating', () => {
  for (const h of [0.37, 0.11, 0.73]) {
    const spot = spotOf('ring', { h }), at = sides(spot)[0], it = createTroupe(spot, { at }), car = { x: at, y: 0, z: 40, heading: 0, speed: 15, mine: true };
    for (let t = 0; t < 12; t += 1 / 60) { car.z -= car.speed / 60; it.step(1 / 60, [car]); }
    assert.equal(it.stool.mode, 'lie', 'h ' + h);
    assert.ok(Math.abs(it.stool.tip) > 0.8, 'on its side: ' + it.stool.tip);
    // (on the rim of its cap and on its foot both, not stood on its rim like a wheel: the foot, 0.21 m wide, is as low)
    assert.ok(Math.abs(rest('stool', it.stool.tip, 0, 1) - 0.21 * Math.sin(Math.abs(it.stool.tip))) < 0.03, 'its foot touches the road too');
    const d = lowest(it.stool); assert.ok(Math.abs(d) < 0.03, 'h ' + h + ': lowest point ' + d);
  }
  assert.equal(rest('stool', 0, 0, 1), 0);
  assert.ok(rest('stool', 1.45, 0, 1) > 0.5, 'its cap is wider than its foot');
});

test('the words of the pop-up', () => {
  assert.equal(tallyText(35, 33335), '35 of 33,335 gnomes hit');
  assert.equal(tallyText(1, 33335), '1 of 33,335 gnomes hit');
});
