// The judges: what they see and what not, the scores, the show card by card, and where it is on the screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { makeCar } from '../../../src/sim/car.ts';
import { TUNES, raceRig } from '../../race/feel.mjs';
import { BLUR_CARS, setSpeedState, speedState } from '../../look/speed-state.mjs';
import { createActors } from '../actors/index.js';
import { CARD, EYE, SHOW, createEye, digits, judges, poseOf, scoresOf, spotOf } from './judges.mjs';

const DT = 1 / 60, MPH = 0.44704;
/** A drive for the eye alone: `run(seconds, change)` moves the car and asks the eye every tick; what it said is in `said`. */
function watch({ mph = 40, vehicles = [] } = {}) {
  const car = { x: 0, y: 2, z: 0, heading: 0, speed: mph * MPH, lateral: 0, grounded: true }, said = [];
  let clock = 0, touch = 999;
  const env = { traffic: { vehicles }, time: () => clock, car: () => ({ sinceContact: touch }) }, eye = createEye(env);
  return {
    car, said, vehicles,
    touch() { touch = 0; },
    skip(s) { clock += s; },
    run(seconds, change = null) {
      for (let n = Math.round(seconds / DT); n > 0; n--) {
        clock += DT; touch++;
        change?.(car);
        car.x += (Math.sin(car.heading) * car.speed + Math.cos(car.heading) * car.lateral) * DT;
        car.z += (-Math.cos(car.heading) * car.speed + Math.sin(car.heading) * car.lateral) * DT;
        for (const v of vehicles) { v.state.x += Math.sin(v.state.heading) * v.state.speed * DT; v.state.z -= Math.cos(v.state.heading) * v.state.speed * DT; }
        const what = eye.step(DT, car);
        if (what) said.push(what);
      }
      return this;
    },
  };
}
const other = (x, z, heading, mph) => ({ state: { x, z, heading, speed: mph * MPH }, model: { lengthM: 4.6, bodyWidthM: 1.9 }, taken: false });
const feats = (w) => w.said.map((s) => s.feat);

test('a drive with bends, gas and brakes is worth no score', () => {
  const w = watch().run(3, (c) => { c.heading += 0.004; c.lateral = 1.4; }).run(3, (c) => { c.speed = Math.max(0, c.speed - 11 * DT); }).run(2).run(5, (c) => { c.speed += 6 * DT; });
  assert.deepEqual(w.said, []);
});
test('a jump counts from 0.45 s in the air, at the landing, and more the longer it was', () => {
  const jump = (s) => { const w = watch().run(1); w.car.grounded = false; w.run(s); assert.equal(w.said.length, 0); w.car.grounded = true; w.run(0.5); return w.said; };
  assert.deepEqual(jump(0.35), []);
  const [small] = jump(0.5), [big] = jump(1.4), [great] = jump(2);
  assert.equal(small.feat, 'jump'); assert.ok(small.q < 0.1 && !small.great);
  assert.ok(big.q === 1 && !big.great); assert.ok(great.great);
});
test('a slide counts from 1.3 s at more than 20 mph; one that swings over to the other side is one slide', () => {
  const slide = (s, mph = 40, side = 5) => { const w = watch({ mph }).run(1); w.car.lateral = side; w.run(s); w.car.lateral = 0; return w.run(1).said; };
  assert.deepEqual(slide(1), []);
  assert.deepEqual(slide(2, 12), [], 'too slow');
  assert.deepEqual(slide(2, 40, 1.5), [], 'a bend, not a slide');
  assert.equal(slide(1.5)[0].feat, 'drift');
  assert.ok(slide(2.6)[0].q > slide(1.6)[0].q);
  const long = watch().run(1); long.car.lateral = 6; long.run(9); long.car.lateral = 0; long.run(1);
  assert.equal(long.said.length, 1, 'one that does not end is judged once'); assert.equal(long.said[0].q, 1);
  const link = watch().run(1); link.car.lateral = 5; link.run(0.8); link.car.lateral = 0; link.run(0.15); link.car.lateral = -5; link.run(0.8); link.car.lateral = 0; link.run(1);
  assert.deepEqual(feats(link), ['drift']);
});
test('the drift button of the game, in its own physics: held 1.6 s at 49 mph it is a 7, 8, 2; half a second is nothing', () => {
  const drift = (held) => {
    const r = raceRig(TUNES.current, { ...makeCar(0, 0, 0, 0), speed: 22 }), said = [];
    let t = 0;
    const eye = createEye({ traffic: { vehicles: [] }, time: () => t, car: () => r.car });
    while (t < held + 2) { t += DT; r.step({ throttle: 1, steer: t < 0.15 ? 1 : 0, brake: 0, drift: t < held }); const what = eye.step(DT, { ...r.car, grounded: r.car.grounded !== false }); if (what) said.push(what); }
    return said;
  };
  assert.deepEqual(drift(0.6), []);
  const [mid, ...more] = drift(1.6), [long] = drift(3.4);
  assert.deepEqual([mid.feat, scoresOf(mid, () => 1), more.length], ['drift', [7, 8, 2], 0]);
  assert.deepEqual(scoresOf(long, () => 1), [10, 10, 2]);
});
test('a near miss: past a moving car under 3 ft away at more than 20 mph of difference, and no touch', () => {
  const past = (gap, theirs, { mine = 40, heading = Math.PI, touch = false, back = false } = {}) => {
    const w = watch({ mph: mine, vehicles: [other(-(1.94 / 2 + 0.95 + gap), heading ? -45 : -20, heading, theirs)] });
    w.run(0.2);
    if (touch) w.run(0.3, () => w.touch());
    return w.run(3).said;
  };
  assert.deepEqual(past(0.5, 30).map((s) => s.feat), ['miss']);
  assert.ok(past(0.15, 30)[0].q > past(0.8, 30)[0].q, 'closer is better');
  assert.deepEqual(past(1.3, 30), [], 'plenty of room');
  assert.deepEqual(past(0.5, 0.5), [], 'it stands');
  assert.deepEqual(past(0.5, 30, { heading: 0 }), [], 'hardly faster than the other one');
  assert.deepEqual(past(0.5, 10, { heading: 0 }).map((s) => s.feat), ['miss'], 'overtaken with 30 mph more');
  const w = watch({ vehicles: [other(-(1.94 / 2 + 0.95 + 0.4), -45, Math.PI, 30)] });
  assert.deepEqual(w.run(3, () => w.touch()).said, [], 'they touched');
});
test('a crash: more than 13 mph gone in 0.15 s; hard brakes are none, nor a car that was put elsewhere or stood still in a menu', () => {
  const crash = (to) => { const w = watch({ mph: 45 }).run(1); w.touch(); w.car.speed = to * MPH; return w.run(1).said; };
  assert.deepEqual(crash(38), []);
  assert.equal(crash(28)[0].feat, 'crash'); assert.equal(crash(28).length, 1);
  assert.ok(crash(0)[0].q > crash(28)[0].q);
  const soft = watch({ mph: 45 }).run(1).run(0.1, (c) => { c.speed -= 1.2; }).run(1);
  assert.equal(soft.said.length, 1, 'in a tenth of a second too');
  const map = watch().run(1); map.car.x += 900; map.car.speed = 0;
  assert.deepEqual(map.run(1).said, []);
  const menu = watch().run(1); menu.skip(5); menu.car.speed = 0;
  assert.deepEqual(menu.run(1).said, []);
  const reset = watch().run(1); reset.car.speed = 0;
  assert.deepEqual(reset.run(1).said, [], 'it stands at once and touched nothing');
});

test('the scores follow the deed; the third is a 2, but for a great jump', () => {
  assert.deepEqual(scoresOf({ feat: 'drift', q: 0 }, () => 1), [6, 7, 2]);
  assert.deepEqual(scoresOf({ feat: 'drift', q: 0.3 }, () => 1), [7, 8, 2]);
  assert.deepEqual(scoresOf({ feat: 'jump', q: 1 }, () => 1), [10, 10, 2]);
  assert.deepEqual(scoresOf({ feat: 'jump', q: 1, great: true }, () => 1), [10, 10, 10]);
  for (const feat of ['jump', 'drift', 'miss', 'crash']) for (let q = 0; q <= 1; q += 0.1) for (const r of [0, 1]) for (const s of scoresOf({ feat, q }, () => r)) assert.ok(Number.isInteger(s) && s >= 2 && s <= 10);
});
test('a number is made of bars that stay on the card', () => {
  const seen = new Set();
  for (let n = 0; n <= 10; n++) {
    const bars = digits(n);
    assert.ok(bars.length >= 1 && bars.length <= 7, String(n));
    seen.add(JSON.stringify(bars));
    for (const [x, y, w, h] of bars) assert.ok(Math.abs(x) + w / 2 < 0.45 && Math.abs(y) + h / 2 < CARD.h / 2 - 0.05, String(n));
  }
  assert.equal(seen.size, 11, 'every number looks different');
});
test('on a phone held sideways the cards are under the top row, beside and over the money, and on an upright one all on the screen', () => {
  const W = 844, H = 390, px = (i) => { const s = spotOf(i, W / H), w = s.k * (1 + CARD.rim) * H / 2, h = s.k * (CARD.h + CARD.rim) * H / 2, x = W / 2 + s.x * H / 2, y = H / 2 - s.y * H / 2; return { left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2 }; };
  const money = { left: W / 2 - 46, right: W / 2 + 46, top: 0.36 * H - 17, bottom: 0.36 * H + 17 };
  for (let i = 0; i < 3; i++) {
    const c = px(i);
    assert.ok(c.top > 63 && c.bottom < H * 0.42, `card ${i} from ${c.top.toFixed(0)} to ${c.bottom.toFixed(0)} px`);
    assert.ok(c.right <= money.left || c.left >= money.right || c.bottom <= money.top, `card ${i} leaves the money free`);
    const up = spotOf(i, 390 / 844);
    assert.ok(Math.abs(up.x) + up.k * 0.75 < 390 / 844, 'on an upright phone');
  }
});

function stage() {
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(56, 844 / 390, 0.15, 100), paid = [], sounds = [], loud = [];
  const actors = createActors({ scene, rand: () => 0.5 });
  return { scene, camera, actors, paid, sounds, loud, crowd: { loud: () => loud.push(1) }, rand: () => 0.5, pay: { add: (c) => paid.push(c) }, sound: { play: (s) => sounds.push(s.id) }, time: () => 0, car: () => null, traffic: { vehicles: [] } };
}
const car = { x: 5, y: 2, z: 9, heading: 1, speed: 15, lateral: 0, grounded: true };
const used = (env) => { env.actors.frame(DT); const i = env.actors.info(); return Object.entries(i).filter(([, p]) => p.used).map(([k]) => k); };

test('the show: ding, ding, honk, the sum in dollars, over in two and a half seconds, nothing left behind', () => {
  const env = stage(), run = judges.start(env, { feat: 'drift', q: 0.3, great: false });
  let t = 0, how = null;
  while (!how && t < 5) { t += DT; how = run.step(DT, car); run.draw(DT, car); env.actors.frame(DT); }
  assert.equal(how, 'joined'); assert.ok(t > 2 && t <= 2.5, t.toFixed(2) + ' s');
  const { scores } = run.info();
  assert.deepEqual(env.paid, scores.map((s) => s * 100)); assert.equal(scores[2], 2);
  assert.deepEqual(env.sounds.map((s) => s.replace(/\d+/, '')), ['swoop', 'ding', 'ding', 'honk']);
  assert.ok(env.actors.info().drones.draws + env.actors.info().cards.draws <= 2);
  run.end(); run.end();
  assert.deepEqual(used(env), []);
});
test('for a great jump the third one gives a ten and faints', () => {
  const env = stage(), run = judges.start(env, { feat: 'jump', q: 1, great: true });
  let t = 0;
  while (t < 5 && !run.step(DT, car)) { t += DT; run.draw(DT, car); env.actors.frame(DT); }
  assert.ok(run.info().fainted && t <= 3.1); assert.equal(env.paid.reduce((a, b) => a + b), 3000); assert.ok(env.sounds.includes('faint') && env.loud.length === 1, 'and heads turn');
  run.end();
  for (let i = 0; i < 200; i++) env.actors.frame(DT);
  assert.deepEqual(used(env), [], 'the confetti is gone too');
});
test('taken away in the middle it leaves nothing behind; with no drones free it does not begin', () => {
  const env = stage(), run = judges.start(env, judges.sample);
  for (let i = 0; i < 40; i++) { run.step(DT, car); run.draw(DT, car); }
  run.end();
  assert.deepEqual(used(env), []);
  const blocks = [env.actors.drones.take(4)];
  assert.equal(judges.start(env, judges.sample), null);
  blocks[0].free();
  assert.deepEqual(used(env), []);
});
test('they are off the screen before and after, and in their places while the cards are shown', () => {
  for (let i = 0; i < 3; i++) {
    assert.ok(poseOf(i, 0).off > 1, 'they come from above');
    assert.ok(Math.abs(poseOf(i, SHOW.flips[2] + 0.3).off) < 0.05 && poseOf(i, SHOW.flips[2] + 0.3).face === 1);
    assert.ok(poseOf(i, SHOW.gone).off > 0.8, 'and leave upward');
  }
});
test('what hangs on the camera is drawn where the camera is, and for no other camera', () => {
  const env = stage(), run = judges.start(env, judges.sample), mesh = env.actors.cards.mesh;
  env.camera.position.set(40, 5, -7); env.camera.updateMatrixWorld();
  mesh.onBeforeRender(null, env.scene, env.camera);
  assert.deepEqual(mesh.matrixWorld.elements, env.camera.matrixWorld.elements);
  mesh.onBeforeRender(null, env.scene, new T.PerspectiveCamera());
  assert.ok(mesh.matrixWorld.elements.slice(0, 11).every((v) => v === 0));
  run.end();
});
test('the speed blur leaves them sharp: the place in front of the camera is one of its cars, once, while they are there', () => {
  const env = stage(), run = judges.start(env, judges.sample), eye = env.camera, player = { x: 10, y: 0, z: -30, heading: 0.7, speed: 30 };
  eye.position.set(4, 3.2, -23); eye.rotation.set(-0.12, -0.7, 0, 'YXZ'); eye.updateMatrixWorld();
  setSpeedState(1 / 60, player, [1, 2, 3, 4].map((i) => ({ x: 10, y: 0, z: -30 - 8 * i, heading: 0.7 })));
  for (const k of ['cards', 'drones']) env.actors[k].mesh.onBeforeRender(null, env.scene, eye);
  const [first, front] = speedState.cars;
  assert.equal(first, player); assert.equal(speedState.cars.filter((c) => c === front).length, 1);
  assert.ok(speedState.cars.indexOf(front) < BLUR_CARS);
  // (the shader's own question, look/speed-blur.js onCar, for every corner of what is drawn once they are all in their places)
  let t = 0;
  while (t < SHOW.flips[2] + 0.2) { t += DT; run.step(DT, car); run.draw(DT, car); }
  const m = new T.Matrix4(), v = new T.Vector3(), sin = Math.sin(front.heading), cos = Math.cos(front.heading);
  let corners = 0;
  for (const k of ['cards', 'drones']) {
    const mesh = env.actors[k].mesh, box = new T.Box3().setFromBufferAttribute(mesh.geometry.attributes.position);
    for (let i = 0; i < mesh.count; i++) for (let n = 0; n < 8; n++) {
      mesh.getMatrixAt(i, m);
      if (!m.elements[0] && !m.elements[5]) continue;
      v.set(n & 1 ? box.max.x : box.min.x, n & 2 ? box.max.y : box.min.y, n & 4 ? box.max.z : box.min.z).applyMatrix4(m).applyMatrix4(mesh.matrixWorld);
      const dx = v.x - front.x, dy = v.y - front.y, dz = v.z - front.z, along = dx * sin - dz * cos, side = dx * cos + dz * sin;
      assert.ok(Math.abs(along) < 2.75 && Math.abs(side) < 1.3 && dy > 0.05 && dy < 2.4, `${k} ${i}: ${along.toFixed(2)} ${side.toFixed(2)} ${dy.toFixed(2)}`);
      corners++;
    }
  }
  assert.ok(corners > 100);
  setSpeedState(1 / 60, player);
  assert.deepEqual(speedState.cars, [player]);
  run.end();
});
