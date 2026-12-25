import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { createChase } from './chase.js';

const openStreet = () => ({ cells: new Map(), cellBoxes: new Map(), groundIndex: new Map(), heightfields: [], ground: [] });
const bearing = (camera) => { const d = camera.getWorldDirection(new Vector3()); return Math.atan2(d.x, -d.z); };

/** Seconds until the view has made 90 % of a look of 1 rad. */
function lookTime(fps) {
  const camera = new PerspectiveCamera(56, 1.7, 0.15, 1000), chase = createChase(camera, openStreet());
  const car = { x: 0, y: 0, z: 0, heading: 0, speed: 0, lateral: 0 };
  chase(car, 0, true);
  for (let frame = 1; frame < 3 * fps; frame++) {
    chase(car, 1 / fps, false, 0, { yaw: 1, pitch: 0, userLooking: true });
    if (bearing(camera) > 0.9) return frame / fps;
  }
  return Infinity;
}

test('the view goes with the mouse in a tenth of a second or so, whatever the frame rate', () => {
  for (const fps of [120, 60, 30, 15]) assert.ok(lookTime(fps) <= 0.1 + 1 / fps, `${fps} fps: ${lookTime(fps)} s`);
});

test('one frame with a height that is no number does not stay in the view: the next one stands behind the car again', () => {
  const camera = new PerspectiveCamera(56, 1.7, 0.15, 1000), chase = createChase(camera, openStreet()), car = { x: 3, y: 0, z: -4, heading: 0.4, speed: 12, lateral: 0 };
  chase(car, 0, true);
  for (let i = 0; i < 30; i++) chase(car, 1 / 60);
  const { x, y, z } = camera.position;
  chase(car, 1 / 60, false, NaN);
  for (let i = 0; i < 30; i++) chase(car, 1 / 60);
  assert.ok(Math.hypot(camera.position.x - x, camera.position.y - y, camera.position.z - z) < 0.3, JSON.stringify(camera.position));
});

test('a look all the way round keeps the camera at its distance from the car', () => {
  const camera = new PerspectiveCamera(56, 1.7, 0.15, 1000), chase = createChase(camera, openStreet());
  const car = { x: 3, y: 0, z: -4, heading: 0.4, speed: 0, lateral: 0 };
  chase(car, 0, true);
  const far = Math.hypot(camera.position.x - car.x, camera.position.z - car.z);
  for (let i = 1; i <= 120; i++) {
    chase(car, 1 / 60, false, 0, { yaw: (i / 120) * 2 * Math.PI, pitch: 0, userLooking: true });
    const now = Math.hypot(camera.position.x - car.x, camera.position.z - car.z);
    assert.ok(Math.abs(now - far) < 0.3, `frame ${i}: ${now} m against ${far} m`);
  }
});

// ---- a drift (owner, 2026-12-25: "when you drift the camera should be a little bit higher on the car so you can see in front of it") ----
/** The height of the camera each frame of: `lead` s straight on, `hold` s in a drift at 20 m/s (or the same slip with no drift), `after` s straight on. */
function driftRun({ rig = {}, drift = true, lead = 1, hold = 2, after = 2 } = {}) {
  const camera = new PerspectiveCamera(56, 1.7, 0.15, 1000), chase = createChase(camera, openStreet()), dt = 1 / 60, eye = [];
  Object.assign(chase.rig, rig);
  const cue = chase.race = { on: 1, kick: 0, drift: 0, swing: 0, slide: 0, shake: 0, fov: 0, seconds: 0 };
  const car = { x: 0, y: 0, z: 0, heading: 0, speed: 20, lateral: 0 };
  chase(car, 0, true);
  for (let t = 0; t < lead + hold + after; t += dt) {
    const inDrift = t >= lead && t < lead + hold;
    car.lateral = inDrift ? 6 : 0; cue.drift = inDrift && drift ? 1 : 0;
    car.x += car.lateral * dt; car.z -= car.speed * dt;
    chase(car, dt);
    eye.push({ t: t - lead, y: camera.position.y, back: Math.hypot(camera.position.x - car.x, camera.position.z - car.z) });
  }
  return { eye, at: (t) => eye.find((e) => e.t >= t) };
}
const CARS = { taxi: { rig: {}, top: 1.6, hood: 1.05 }, spider: { rig: { boom: 0.9, rise: 0.7, aim: 1.0 }, top: 1.15, hood: 0.8 } };

test('in a drift the road shows over the car from 8 m in front of its bumper', () => {
  for (const [name, { rig, top, hood }] of Object.entries(CARS)) {
    const { y, back } = driftRun({ rig }).at(1), to = 2.3 + 8;
    for (const [x, high] of [[-0.6, top], [2.2, hood]]) assert.ok((y * (to - x)) / (to + back) > high, `${name}: the line passes ${((y * (to - x)) / (to + back)).toFixed(2)} m high over its ${high} m`);
  }
});

test('the camera goes up 0.6 to 1.2 m in a drift and down again after it, with no jump; a plain turn leaves it down', () => {
  for (const [name, { rig }] of Object.entries(CARS)) {
    const { eye, at } = driftRun({ rig }), down = at(-0.05).y;
    assert.ok(at(0.6).y - down >= 0.6 && Math.max(...eye.map((e) => e.y)) - down <= 1.2, `${name}: up ${(at(0.6).y - down).toFixed(2)} m`);
    assert.ok(at(2 + 1.2).y - down < 0.1, `${name}: still ${(at(3.2).y - down).toFixed(2)} m up`);
    for (let i = 1; i < eye.length; i++) assert.ok(Math.abs(eye[i].y - eye[i - 1].y) * 60 <= 3, `${name}: ${((eye[i].y - eye[i - 1].y) * 60).toFixed(1)} m/s at ${eye[i].t.toFixed(2)} s`);
    const plain = driftRun({ rig, drift: false });
    assert.ok(Math.max(...plain.eye.map((e) => Math.abs(e.y - plain.at(-0.05).y))) < 0.05, name);
  }
});

test('in plain driving the road shows over the car from 14 m in front of its bumper', () => {
  for (const [name, { rig, top, hood }] of Object.entries(CARS)) {
    const { y, back } = driftRun({ rig, drift: false }).at(-0.1), to = 2.3 + 14;
    for (const [x, high] of [[-0.6, top], [2.2, hood]]) assert.ok((y * (to - x)) / (to + back) > high, `${name}: the line passes ${((y * (to - x)) / (to + back)).toFixed(2)} m high over its ${high} m`);
  }
});

// ---- the crooked block of Lombard St (owner, 2026-12-25: "you actually have to go down Lombard Street, and the camera needs to be higher as well") ----
/** Down the block's middle line at `speed` m/s on a street that falls `fall`: at each bend, does the next one show over the car? */
async function downTheBlock({ speed = 7, fall = .2 } = {}) {
  const { CENTRE, BENDS, fromUV, headingOf } = await import('./lombard/site.mjs');
  const camera = new PerspectiveCamera(56, 1.7, 0.15, 1000), chase = createChase(camera, openStreet()), dt = 1 / 60, seen = [], ys = [];
  const at = (s) => { let i = 1; while (i < CENTRE.length - 1 && CENTRE[i].s < s) i++; const a = CENTRE[i - 1], b = CENTRE[i], f = (s - a.s) / (b.s - a.s || 1), u = a.u + (b.u - a.u) * f, v = a.v + (b.v - a.v) * f, [x, z] = fromUV(u, v); return { u, x, z, y: 60 - fall * u, heading: headingOf(b.u - a.u, b.v - a.v) }; };
  let bend = 0, first = true;
  for (let s = 0; s < CENTRE.at(-1).s; s += speed * dt) {
    const p = at(s), car = { ...p, speed, lateral: 0 };
    chase(car, first ? 0 : dt, first); first = false;
    camera.updateMatrixWorld(true);
    ys.push(camera.position.y - p.y);
    if (bend < BENDS.length - 1 && p.u >= BENDS[bend].u) {
      const n = BENDS[++bend], [x, z] = fromUV(n.u, n.v), road = new Vector3(x, 60 - fall * n.u, z), view = road.clone().project(camera);
      // (the car's roof, 1.6 m high, seen from the eye: the bend shows when it lies beside the car or over its roof)
      const roof = new Vector3(p.x, p.y + 1.6, p.z).project(camera), side = Math.abs(view.x - roof.x) > .25;
      seen.push({ bend, x: view.x, y: view.y, ok: Math.abs(view.x) < 1 && view.y > -1 && (side || view.y > roof.y) });
    }
  }
  return { seen, ys };
}
test('on the crooked block the camera stands higher, and the next bend shows at each of the eight', async () => {
  const { seen, ys } = await downTheBlock();
  assert.ok(ys[Math.floor(ys.length / 2)] > 4, `the camera stands ${ys[Math.floor(ys.length / 2)].toFixed(2)} m over the car's feet`);
  assert.equal(seen.length, 7);
  for (const b of seen) assert.ok(b.ok, `bend ${b.bend}: ${b.x.toFixed(2)}, ${b.y.toFixed(2)}`);
  for (let i = 61; i < ys.length; i++) assert.ok(Math.abs(ys[i] - ys[i - 1]) * 60 < 3.6, 'no jump');
});

// ---- speed (owner, 2026-12-25: "camera needs to be closer and higher when going faster") ----
/** Four seconds at each of 0, 60, 100 and 134 mph on a straight: how far behind the car and how high the camera stands, and what it sees. */
function bySpeed({ rig = {}, race = false, fps = 60 } = {}) {
  const camera = new PerspectiveCamera(56, 1.7, 0.15, 1000), chase = createChase(camera, openStreet()), dt = 1 / fps, rows = [], car = { x: 0, y: 0, z: 0, heading: 0, speed: 0, lateral: 0 };
  Object.assign(chase.rig, rig);
  if (race) chase.race = { on: 1, kick: 0, drift: 0, swing: 0, slide: 0, shake: 0, fov: 0, seconds: 0 };
  chase(car, 0, true);
  let was = null, fastest = 0;
  for (const mph of [0, 60, 100, 134]) {
    for (let t = 0; t < 4; t += dt) {
      car.speed += Math.max(-15 * dt, Math.min(15 * dt, mph * 0.44704 - car.speed)); car.z -= car.speed * dt;
      chase(car, dt);
      if (was !== null) fastest = Math.max(fastest, Math.abs(camera.position.y - was) / dt);
      was = camera.position.y;
    }
    camera.updateMatrixWorld(true);
    const y = (height, ahead) => new Vector3(0, height, car.z - ahead).project(camera).y;
    rows.push({ mph, back: camera.position.z - car.z, high: camera.position.y, trunk: y(0.75, -2.3), sky: y(camera.position.y, 1e5) });
  }
  return { rows, fastest };
}
test('the faster the car, the closer and the higher the camera, step by step and with no jump', () => {
  for (const [name, { rig }] of Object.entries(CARS)) for (const race of [false, true]) for (const fps of [60, 30, 8]) {
    const { rows, fastest } = bySpeed({ rig, race, fps }), what = `${name}${race ? ' in a race' : ''}, ${fps} fps: ${rows.map((r) => `${r.mph} mph ${r.back.toFixed(2)} m back ${r.high.toFixed(2)} m high`).join(', ')}`;
    for (let i = 1; i < rows.length; i++) assert.ok(rows[i].back < rows[i - 1].back - 0.15 && rows[i].high > rows[i - 1].high + 0.15, what);
    assert.ok(rows[0].back - rows[3].back >= 0.8 && rows[3].high - rows[0].high >= 0.8, what);
    assert.ok(fastest < 1.5, `${what}: ${fastest.toFixed(2)} m/s up`);
  }
});
test('at every speed the back of the car, the road over it and the horizon are in the picture', () => {
  for (const [name, { rig, top, hood }] of Object.entries(CARS)) for (const race of [false, true]) for (const r of bySpeed({ rig, race }).rows) {
    const what = `${name}${race ? ' in a race' : ''} at ${r.mph} mph`;
    assert.ok(r.trunk > -1, `${what}: the trunk lid is at ${r.trunk.toFixed(2)}`);
    assert.ok(r.sky > 0 && r.sky < 0.8, `${what}: the horizon is at ${r.sky.toFixed(2)}`);
    // (from 8 m in front of the bumper once he drives; at a stop from 14 m)
    const to = 2.3 + (r.mph ? 8 : 14);
    for (const [x, high] of [[-0.6, top], [2.2, hood]]) assert.ok((r.high * (to - x)) / (to + r.back) > high, `${what}: over ${high} m the line passes ${((r.high * (to - x)) / (to + r.back)).toFixed(2)} m high`);
  }
});
test('without `fast` (on foot, and the phone race) the view is the one before 2026-12-25', () => {
  const { rows } = bySpeed({ rig: { fast: false }, race: true });
  const boom = [5.3, 5.65, 5.88, 6.07], rise = [2.06, 2.01, 1.97, 1.94];
  rows.forEach((r, i) => { assert.ok(Math.abs(r.high - rise[i]) < 0.02, `${r.mph}: ${r.high}`); assert.ok(r.back >= boom[i] - 0.01 && r.back < boom[i] + r.mph * 0.44704 / 12 + 0.05, `${r.mph}: ${r.back}`); });
});

// ---- the feeling of speed (owner, 2026-12-25: 97 mph felt like 55 to 60) ----
/** How fast the street (road, and walls 9 m to each side) moves over the outer eighth of the picture at a steady speed: screen heights a second. */
function edgeFlow(mph, rig, { reduced = false } = {}) {
  const camera = new PerspectiveCamera(56, 16 / 9, 0.15, 3000), chase = createChase(camera, openStreet()), dt = 1 / 60, v = mph * 0.44704;
  Object.assign(chase.rig, rig);
  chase.race = { on: 1, kick: 0, drift: 0, swing: 0, slide: 0, shake: 0, fov: 0, seconds: 0, reduced };
  const car = { x: 0, y: 0, z: 0, heading: 0, speed: v, lateral: 0 };
  chase(car, 0, true);
  for (let i = 0; i < 240; i++) { car.z -= v * dt; chase(car, dt); }
  camera.updateMatrixWorld();
  const p = new Vector3(), ray = new Vector3(), eye = camera.position; let sum = 0, n = 0;
  for (let i = -19; i <= 19; i++) for (let j = -19; j <= 19; j++) {
    const x = i / 19.5, y = j / 19.5;
    if (Math.max(Math.abs(x), Math.abs(y)) < 0.75) continue;
    ray.set(x, y, 0.5).unproject(camera).sub(eye).normalize();
    let far = ray.y < 0 ? -eye.y / ray.y : Infinity;
    if (ray.x) far = Math.min(far, (Math.sign(ray.x) * 9 - eye.x) / ray.x);
    p.copy(eye).addScaledVector(ray, far);
    if (p.y > 12 || far > 400) continue; // (the sky)
    p.z += v * 1e-3; p.project(camera);
    sum += Math.hypot(((p.x - x) * 16) / 9, p.y - y) / 2 / 1e-3; n++;
  }
  return { flow: sum / n, fov: camera.fov };
}
// (the view is 5 feet higher at 100 mph since the evening of that day; at 134 mph it is at its widest, and there the grit and the lines give the speed)
test('the higher camera does not slow the street at the edges of the picture, 100 mph passes twice as fast as 55, and the view never opens past 90 degrees', () => {
  for (const [name, { rig }] of Object.entries(CARS)) {
    const more = [60, 100, 134].map((mph) => { const now = edgeFlow(mph, rig), was = edgeFlow(mph, { ...rig, fast: false }); assert.ok(now.fov <= 90, `${name} ${mph}: ${now.fov}`); return now.flow / was.flow; });
    assert.ok(more[0] >= .92 && more[1] >= .99 && more[2] >= .87, `${name}: ${more.map((m) => m.toFixed(2)).join(', ')}`);
    assert.ok(edgeFlow(100, rig).flow / edgeFlow(55, rig).flow >= 2.1, `${name}: 100 mph against 55`);
    assert.ok(edgeFlow(100, rig, { reduced: true }).fov < edgeFlow(100, rig).fov - 8, 'less motion asked for: a calmer view');
  }
});

/** How high the camera stands over the car's feet, and from where (m in front of the bumper) the road shows over the car, on a steady hill or over a crest. */
function onHill(mph, { grade = 0, over = grade, rig = {}, top = 1.6 }) {
  const camera = new PerspectiveCamera(56, 16 / 9, 0.15, 3000), chase = createChase(camera, openStreet()), dt = 1 / 60, v = mph * 0.44704;
  Object.assign(chase.rig, rig);
  chase.race = { on: 1, kick: 0, drift: 0, swing: 0, slide: 0, shake: 0, fov: 0, seconds: 0 };
  const crest = 4 * v, height = (s) => (s < crest ? grade * s : grade * crest + over * (s - crest));
  const car = { x: 0, y: 0, z: 0, heading: 0, speed: v, lateral: 0, grounded: true };
  chase(car, 0, true);
  let least = Infinity, blind = 0, s = 0;
  for (let t = 0; t < 7; t += dt) {
    s += v * dt; car.z = -s; car.y = height(s); chase(car, dt);
    if (t < 1.5) continue;
    camera.updateMatrixWorld();
    const high = camera.position.y - car.y, back = camera.position.z - car.z, slope = grade === over ? grade : s < crest ? grade : over;
    least = Math.min(least, high);
    // (the roof's front edge, leaning with the street: the line over it meets the road this far ahead)
    let d = 0; const roof = { x: -0.6, y: top + slope * -0.6 };
    while (d < 200 && height(s + d) - car.y < roof.y + ((high - roof.y) / (-back - roof.x)) * (d - roof.x)) d += 0.5;
    blind = Math.max(blind, d - 2.3);
  }
  return { least, blind };
}
test('uphill, downhill and over a crest at 60, 100 and 130 mph the camera stands as high as on the flat, and the road shows over the car', () => {
  for (const [name, { rig, top }] of Object.entries(CARS)) for (const mph of [60, 100, 130]) {
    const flat = onHill(mph, { rig, top });
    for (const [what, hill] of Object.entries({ uphill: { grade: .15 }, downhill: { grade: -.15 }, 'over a crest': { grade: .1, over: -.08 } })) {
      const r = onHill(mph, { ...hill, rig, top }), where = `${name}, ${mph} mph, ${what}: ${r.least.toFixed(2)} m high (flat ${flat.least.toFixed(2)}), the road from ${r.blind.toFixed(0)} m`;
      assert.ok(r.least >= flat.least - .25, where);
      assert.ok(r.blind <= 16, where);
    }
  }
});

test('against the view until 2026-12-25 the camera is 2 to 3 feet higher in town and 5 feet higher at 100 mph, and goes on up from there', () => {
  for (const [name, { rig }] of Object.entries(CARS)) {
    const feet = [0, 30, 60, 100, 130].map((mph) => (onHill(mph, { rig }).least - onHill(mph, { rig: { ...rig, fast: false } }).least) * 3.28084), what = `${name}: ${feet.map((f) => f.toFixed(1)).join(', ')} ft`;
    assert.ok(feet[0] >= 1.9 && feet[0] <= 2.3 && feet[1] >= 2 && feet[1] <= 3.4 && feet[3] >= 4.7 && feet[3] <= 5.5, what);
    for (let i = 1; i < feet.length; i++) assert.ok(feet[i] > feet[i - 1], what);
  }
});
