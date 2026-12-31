// LC_ALL=C node --test waterfront/wrecks/back.spec-node.mjs
// A real wreck and the way back (owner, 2026-12-25: "make the crash extremely realistic ... the car breaks and crumbles, but
// then we reset, and then the whole car just blinks three times and it's back in the place that it was supposed to be").
// The task board's tests, on the game's own car step and a car of simple boxes.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { buildWorld, createRig, startAt, HZ, DT, speedOf } from '../physics-eval/rig.mjs';
import { circleBlocked } from '../../src/sim/world.ts';
import { BACK, createBack } from './back.mjs';
import { dentAt } from './dents.mjs';
import { createWrecks } from './index.js';
import { staysWithCar } from './view.mjs';
import { createChase } from '../chase.js';
import { makeWheel, moveWheel } from './wheel.mjs';

const wall = buildWorld([{ tileId: 'w', buildings: [{ id: 'a', footprint: [[-60, -60], [60, -60], [60, -40], [-60, -40]], baseY: 0, topY: 9 }], ground: null }]);
const box = (w, h, d, x, y, z, name, material = 'paint') => { const m = new T.Mesh(new T.BoxGeometry(w, h, d, 12, 6, 12), new T.MeshStandardMaterial({ name: material })); m.position.set(x, y, z); m.name = name; return m; };
function carBody() {
  const chassis = new T.Group(), body = new T.Group(), model = new T.Group();
  chassis.add(body); body.add(model);
  model.add(box(1.8, .6, 4.5, 0, .65, 0, 'body'), box(1.3, .4, .1, 0, 1.1, -.5, 'windshield', 'glass'));
  const wheels = [[-.85, -1.4], [.85, -1.4], [-.85, 1.4], [.85, 1.4]].map(([x, z]) => { const p = new T.Group(); p.position.set(x, .34, z); p.add(box(.2, .68, .68, 0, 0, 0, 'wheel_')); body.add(p); return p; });
  const doors = [-1, 1].map((s) => { const m = box(.1, .5, 1, s * .92, .7, 0, 'door'); model.add(m); return m; });
  body.userData.wreckage = { model, wheels, doors };
  return body;
}
/** main.js's order: the step, the wreck, and the car put back on the road when it is due. */
function drive({ speed, world = wall, x = 0, z = -20, heading = 0, people = [], seconds = 9, tumble = null, obstacles = () => [], bike = false }) {
  const scene = new T.Scene(), body = carBody(), rig = createRig({ world, car: { ...startAt(speed), x, z, heading } });
  const blocked = (a, b, r) => circleBlocked(world, a, b, r), wrecks = createWrecks(scene, { floor: () => 0, blocked, people: () => people });
  const log = { crash: null, still: null, back: null, end: null, most: 0, lost: 0, kinds: new Set(), blinks: 0, bad: [], marks: 0, dents: null, wrecks };
  if (tumble) rig.suspension = tumble(rig.suspension);
  let seen = true;
  for (let i = 0; i < seconds * HZ; i++) {
    const held = wrecks.wrecked();
    rig.step(held ? { brake: .35 } : { throttle: log.crash === null ? .5 : 0 }, { wrecked: held, obstacles: wrecks.clear(obstacles(), rig.car), contacts: [],
      after: (s) => wrecks.step({ ...s, body, dt: DT, bike }) });
    if (wrecks.wrecked()) {
      if (log.crash === null) log.crash = i;
      log.marks = Math.max(log.marks, body.userData.marks?.() ?? 0);
      log.lost = Math.max(log.lost, [...body.userData.wreckage.wheels, ...body.userData.wreckage.doors].filter((n) => !n.visible).length);
      if (speedOf(rig.car) >= BACK.slow || (rig.suspension.tumble && !(rig.suspension.tumble.body?.lies > 0))) log.still = null; else log.still ??= i;
    }
    wrecks.parts((p) => {
      log.kinds.add(p.kind); const b = p.body;
      if (b.y < -.03) log.bad.push(`${p.kind} under the road ${b.y}`);
      if (p.age > .5 && blocked(b.x, b.z, .02)) log.bad.push(`${p.kind} in the wall at ${p.age.toFixed(2)} s`);
      for (const q of people) if (Math.hypot(b.x - q.x, b.z - q.z) < q.r + .3) log.bad.push(`${p.kind} touches a person`);
    });
    log.most = Math.max(log.most, wrecks.info().parts);
    if (wrecks.due()) {
      log.back = i; log.atWreck = { ...rig.car };
      rig.reset({ ...startAt(0), z: -15 });
      wrecks.repair(body);
      log.whole = [...body.userData.wreckage.wheels, ...body.userData.wreckage.doors].every((n) => n.visible);
    }
    if (log.back !== null) {
      wrecks.blink(body);
      const now = body.parent.scale.x > .5;
      if (seen && !now) log.blinks++;
      seen = now;
      if (log.end === null && !wrecks.busy()) log.end = i;
    }
  }
  return { ...log, rig, body };
}

test('60 mph into a wall: the metal goes in 8 inches or more, four parts or more come off with a wheel, and glass breaks', () => {
  const body = carBody(), scene = new T.Scene(), wrecks = createWrecks(scene, { floor: () => 0, blocked: () => false, people: () => [] });
  const mesh = body.userData.wreckage.model.children[0], glass = body.userData.wreckage.model.children[1], pushed = (now, was) => { let most = 0; const p = now.attributes.position, q = was.attributes.position; for (let i = 0; i < p.count; i++) most = Math.max(most, Math.hypot(p.getX(i) - q.getX(i), p.getY(i) - q.getY(i), p.getZ(i) - q.getZ(i))); return most; };
  const panes = glass.geometry.index.count, shape = mesh.geometry, rig = createRig({ world: wall, car: { ...startAt(27.5), z: -20 } });
  for (let i = 0; i < HZ; i++) rig.step({ throttle: .3 }, { wrecked: wrecks.wrecked(), after: (s) => wrecks.step({ ...s, body, dt: DT }) });
  assert.ok(wrecks.wrecked());
  assert.ok(pushed(mesh.geometry, shape) >= .203, `the metal went in ${(pushed(mesh.geometry, shape) * 39.37).toFixed(1)} in`);
  assert.ok(glass.geometry.index.count < panes * .6);
  const kinds = []; wrecks.parts((p) => kinds.push(p.kind));
  assert.ok(kinds.filter((k) => k !== 'glass').length >= 4 && kinds.includes('wheel') && kinds.includes('glass'), kinds.join(' '));
  wrecks.repair(body);
  assert.equal(mesh.geometry, shape); assert.equal(glass.geometry.index.count, panes);
});

test('a wall hit in the same tick as something light, or right after another hit, is a wreck too', () => {
  const step = (advanced, contacts) => { const body = carBody(), w = createWrecks(new T.Scene(), { floor: () => 0, blocked: () => false, people: () => [] }); w.step({ before: startAt(31), advanced: { ...startAt(-3), sinceContact: 0, impactSpeed: 30, ...advanced }, contacts, body, dt: DT }); return w.wrecked(); };
  assert.ok(step({ personBumps: 1 }, []));
  assert.ok(step({}, [{ key: 'bin', j: 20, nx: 0, nz: 1, jt: 0, tx: 1, tz: 0, speed: 30 }]));
  assert.equal(step({ speed: 30.6 }, [{ key: 'bin', j: 600, nx: 0, nz: 1, jt: 0, tx: 1, tz: 0, speed: 30 }]), false);
});

test('a roll bends other places too: the corners that meet the road', async () => {
  const { startTumble } = await import('../suspension.mjs');
  const flat = buildWorld([{ tileId: 'f', buildings: [], ground: null }]), body = carBody();
  body.userData.dents = { list: [] };
  const wrecks = createWrecks(new T.Scene(), { floor: () => 0, blocked: () => false, people: () => [] }), rig = createRig({ world: flat, car: startAt(28) });
  rig.suspension = startTumble(rig.suspension, { axis: 'roll', angle: .1, rate: 8 });
  const places = new Set(); let turned = 0;
  for (let i = 0; i < 6 * HZ && !wrecks.due(); i++) {
    rig.step({}, { wrecked: wrecks.wrecked(), after: (s) => wrecks.step({ ...s, body, dt: DT }) });
    turned = Math.max(turned, rig.suspension.tumble?.body?.turned ?? 0);
    for (const d of body.userData.dents.list) places.add(`${d.x} ${d.y} ${d.z}`);
  }
  assert.ok(wrecks.info().wrecks === 1 && turned > Math.PI * 1.5, `turned ${turned.toFixed(1)}`);
  assert.ok(places.size >= 2, `${places.size} places bent`);
  assert.ok(dentAt(body.userData.dents, ...[...places][0].split(' ').map(Number)) >= .05);
});

test('no part goes through the road or the wall, or touches a person', () => {
  for (const [speed, heading] of [[27, 0], [36, .4], [45, .8], [30, -.6]]) {
    const log = drive({ speed, heading, x: -8, people: [{ x: -4, z: -33, r: .3 }, { x: -12, z: -30, r: .3 }] });
    assert.deepEqual([...new Set(log.bad)].slice(0, 4), [], `${speed} m/s, heading ${heading}`);
  }
});

test('within 3 s of lying still the car is whole again; it blinks exactly three times', () => {
  for (const [speed, heading] of [[27, 0], [40, .5], [48, .9]]) {
    const log = drive({ speed, heading, x: -8 });
    assert.ok(log.crash !== null && log.back !== null, `${speed} ${heading}`);
    if (log.still !== null) assert.ok((log.back - log.still) * DT <= 3);
    assert.ok((log.back - log.crash) * DT <= BACK.most + .1, `back after ${((log.back - log.crash) * DT).toFixed(1)} s`);
    assert.ok(log.lost >= 2 && log.whole);
    assert.equal(log.blinks, 3);
    assert.equal(log.wrecks.info().wrecks, 1);
  }
});

test('the whole car is seen in the first frame back, and is never gone for longer than one short blink', () => {
  const back = createBack(); back.step({ hit: 30, dt: DT }); back.whole();
  assert.ok(back.seen(), 'an empty street in the first frame');
  let gone = 0, most = 0, blinks = 0;
  for (let i = 0; i < 4 * HZ; i++) { back.step({ dt: DT }); const seen = back.seen(); if (!seen && !gone) blinks++; gone = seen ? 0 : gone + DT; most = Math.max(most, gone); }
  assert.equal(blinks, 3); assert.ok(most <= BACK.off + DT, `gone for ${most.toFixed(2)} s`);
});

// (issue 965: a rider on a smart trainer met a wall, and a hood and a wheel of the red car lay in the street beside the bike)
test('the same crash on the bike: it is put back and blinks like a car, and nothing of a car comes off or bends', () => {
  for (const [speed, heading] of [[27, 0], [40, .5], [48, .9]]) {
    const car = drive({ speed, heading, x: -8 }), bike = drive({ speed, heading, x: -8, bike: true });
    assert.ok(car.lost >= 2 && car.most >= 4, 'the car loses parts');
    assert.deepEqual([bike.lost, bike.most, bike.wrecks.info().bent.length, [...bike.kinds]], [0, 0, 0, []], `${speed} ${heading}`);
    assert.deepEqual([bike.crash, bike.back, bike.blinks, bike.end], [car.crash, car.back, 3, car.end]);
  }
});

test('thrown out of a wreck: the view stays with the car, and it stays in the picture on every screen until it is whole', () => {
  assert.equal(staysWithCar({ thrown: true }, true), true);
  for (const [empty, wrecked] of [[null, true], [{ thrown: true }, false], [{}, true]]) assert.equal(staysWithCar(empty, wrecked), false);
  assert.equal(staysWithCar({ thrown: true, bike: true }, false), true); // (thrown off the bike: the rider sits on it again in a moment)
  const open = { cells: new Map(), cellBoxes: new Map(), groundIndex: new Map(), heightfields: [], ground: [] };
  // (off the wall it rolls back at 4 mph and slower, as in the game; and one that slides 20 m on)
  for (const aspect of [16 / 9, 4 / 3, 9 / 19.5]) for (const after of [-1.8, 12]) for (const turn of [0, 2.5]) {
    const camera = new T.PerspectiveCamera(56, aspect, .15, 1000), chase = createChase(camera, open), at = new T.Vector3();
    let car = { x: 0, y: 0, z: 0, heading: 0, speed: 18, lateral: 0 };
    chase(car, 0, true);
    for (let i = 0; i < 6 * HZ; i++) {
      const t = i * DT, speed = t < .5 ? 18 : after * Math.max(0, 1 - (t - .5) / 3.5), heading = t < .5 ? 0 : turn * Math.min(1, (t - .5) / 1.5);
      car = { ...car, speed, heading, z: car.z - (t < .5 ? 18 : after * Math.max(0, 1 - (t - .5) / 3.5)) * DT };
      chase(car, DT); camera.updateMatrixWorld();
      at.set(car.x, .6, car.z).project(camera);
      assert.ok(Math.abs(at.x) < .85 && Math.abs(at.y) < .85 && at.z < 1, `aspect ${aspect.toFixed(2)}, ${t.toFixed(1)} s: ${at.x.toFixed(2)} ${at.y.toFixed(2)}`);
    }
  }
});

test('nothing can hit it until the blinking ends, and no longer while a car stands in it', () => {
  const back = createBack(), car = { x: 0, z: 0 }, near = { x: 1, z: 0, r: 1, body: {} }, person = { x: 1, z: 1, r: .3, person: true }, bin = { x: 0, z: 1, r: .3, body: { breakSpeed: 2 } };
  assert.equal(back.clear([near], car).length, 1);
  back.step({ hit: 30, dt: DT }); back.whole();
  let safe = 0;
  for (let i = 0; i < 6 * HZ; i++) { back.step({ hit: 40, speed: 5, dt: DT }); const left = back.clear([near, person, bin], car); assert.ok(left.includes(person) && left.includes(bin)); if (!left.includes(near)) safe += DT; }
  const show = BACK.blinks * (BACK.on + BACK.off);
  assert.ok(safe > show && safe < show + BACK.longer + .1, `${safe}`);
  const far = createBack(); far.step({ hit: 30, dt: DT }); far.whole();
  let t = 0; while (far.phase() !== 'drive') { far.step({ dt: DT }); far.clear([], car); t += DT; }
  assert.ok(Math.abs(t - show) < .05);
});

test('a scrape, a small hit or a car on its side for a moment never takes the car back to the road', () => {
  for (const [speed, heading] of [[12, 0], [30, 1.35], [13, .4]]) {
    const log = drive({ speed, heading, x: -20, z: -34 });
    assert.equal(log.crash, null, `${speed} m/s, heading ${heading}`);
  }
  const back = createBack();
  for (let i = 0; i < HZ; i++) back.step({ hit: i ? 0 : 14, turned: 1.6, dt: DT });
  assert.equal(back.phase(), 'drive');
});

test('after the reset the car steers as a new one does', () => {
  const log = drive({ speed: 36, heading: .3, x: -8 }), turn = (rig) => { rig.reset(startAt(15)); for (let i = 0; i < HZ; i++) rig.step({ throttle: .2, steer: 1 }); return rig.car.heading; };
  assert.equal(turn(log.rig), turn(createRig({ world: wall })));
});

test('a loose wheel bounces, rolls on by itself, falls over and lies flat on the road', () => {
  const w = makeWheel({ x: 0, y: .4, z: 0, vx: 0, vy: 2, vz: -14 }); let high = 0, low = 9, t = 0;
  for (; t < 20 && !w.rest; t += DT) { moveWheel(w, DT, 0); high = Math.max(high, w.y); low = Math.min(low, w.y); }
  assert.ok(w.rest, 'it lies still'); assert.ok(t > 2 && t < 14, `${t.toFixed(1)} s`);
  assert.ok(Math.hypot(w.x, w.z) > 12, `${Math.hypot(w.x, w.z).toFixed(0)} m`);
  assert.ok(high > .5 && low > .1 && Math.abs(w.lean) > 1.5);
});
