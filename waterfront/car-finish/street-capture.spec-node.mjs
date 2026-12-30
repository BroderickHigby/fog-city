import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { AGAIN, BEHIND, CAPTURE, SIDES, SLOW, createStreetCapture, leftOut, pace, sideDue } from './street-capture.js';
import { live, liveMirror, streetShine } from './street-shine.js';

const car = (over) => ({ x: 0, z: 0, seconds: 10, moving: false, light: 'clear', ...over });
const all = (over) => SIDES.map(() => ({ x: 0, z: 0, at: 10, light: 'clear', ...over }));

test('every side is drawn once, never the one that looks down, then a parked car rests for some seconds', () => {
  assert.equal(new Set(SIDES).size, SIDES.length);
  assert.ok(!SIDES.includes(3));
  const drawn = SIDES.map(() => null);
  for (let i = 0; i < SIDES.length; i++) { const n = sideDue(drawn, i, car()); assert.equal(n, i); drawn[n] = { x: 0, z: 0, at: 10, light: 'clear' }; }
  assert.equal(sideDue(drawn, 0, car()), -1);
  assert.equal(sideDue(drawn, 0, car({ seconds: 10 + AGAIN.standing - .1 })), -1);
});

test('a side is drawn again when the car moved, the light changed or time passed; the turn goes round', () => {
  assert.equal(sideDue(all(), 2, car({ x: AGAIN.metres + .01 })), 2);
  assert.equal(sideDue(all(), 4, car({ light: 'night' })), 4);
  assert.equal(sideDue(all(), 1, car({ seconds: 10.3, moving: true })), 1);
  assert.equal(sideDue(all(), 1, car({ seconds: 10 + AGAIN.standing + .1 })), 1);
  const d = all(); d[1] = null;
  assert.equal(sideDue(d, 3, car()), 1);
});

test('nothing with a light in it is left out: another count of lights makes every program anew', () => {
  const scene = new T.Scene(), people = new T.Group(), lit = new T.Group(), own = new T.Group();
  people.name = 'promenade'; lit.name = 'park life'; lit.add(new T.PointLight());
  const door = new T.Mesh(), lamp = new T.Mesh(); lamp.add(new T.SpotLight()); own.add(door, lamp);
  scene.add(people, lit, own);
  assert.deepEqual(leftOut(scene, own), [people, door]);
});

/** Stands for the renderer: notes the state in which the scene is drawn. */
function fake(fail = false) {
  let target = null, alpha = 1; const color = new T.Color(0x123456), seen = [];
  const r = {
    coordinateSystem: T.WebGLCoordinateSystem, xr: { enabled: true }, shadowMap: { autoUpdate: true }, info: { render: { calls: 500, triangles: 9, frame: 1 } },
    getRenderTarget: () => target, setRenderTarget: (t) => { target = t; }, getClearAlpha: () => alpha, getClearColor: (c) => c.copy(color),
    setClearColor: (c, a) => { color.set(c); alpha = a; }, clear() {}, seen, state: () => [target, alpha, color.getHex(), r.xr.enabled, r.shadowMap.autoUpdate],
    render(scene) { seen.push([scene.background, scene.matrixWorldAutoUpdate, r.shadowMap.autoUpdate, scene.children[0].visible, live.fcLive.value]); r.info.render.calls = 100; if (fail) throw new Error('lost'); },
  };
  return r;
}
const city = () => { const scene = new T.Scene(), people = new T.Group(); people.name = 'promenade'; scene.add(people); scene.background = new T.Color(0xabcdef); return scene; };

test('what was never drawn stays out, and what stands in the list twice comes back', () => {
  const scene = new T.Scene(), seen = new T.Mesh(), fresh = new T.Mesh(), people = new T.Group(); people.name = 'promenade'; people.add(fresh);
  scene.add(seen, people);
  assert.deepEqual(leftOut(scene, null, (o) => o !== fresh), [people, fresh]);
  assert.deepEqual(leftOut(scene, fresh, (o) => o !== fresh), [people, fresh, fresh]);
});

test('drawing the mirror leaves the renderer and the scene as they were, also after a fault', () => {
  for (const fail of [false, true]) {
    const warn = console.warn; if (fail) console.warn = () => {};
    const scene = city(), background = scene.background, r = fake(fail), mirror = createStreetCapture(scene, r, { level: 'high' });
    const before = r.state();
    for (let i = 0; i < 12; i++) mirror.update({ x: 0, y: 0, z: 0, speed: 0 }, { seconds: i / 60, light: 'clear' });
    console.warn = warn;
    assert.deepEqual(r.state(), before);
    assert.equal(scene.background, background); assert.equal(scene.matrixWorldAutoUpdate, true); assert.equal(scene.children[0].visible, true);
    assert.equal(r.seen.length, fail ? 1 : SIDES.length); // (one try after a fault, then the imagined street again)
    for (const s of r.seen) assert.deepEqual(s, [null, false, false, false, null]); // (the last: no car reads the picture that is being drawn)
    assert.equal(live.fcLiveAt.value.w > 0, !fail);
    mirror.dispose();
    assert.equal(live.fcLive.value, null);
  }
});

test('a driving car draws one side at most every few frames, and a jump over the map starts anew', () => {
  const r = fake(), mirror = createStreetCapture(city(), r, { level: 'medium' });
  // (a clock of its own, 60 frames a second: on a busy computer one step took long by the real clock, and a frame that ran long gets no picture)
  let x = 0; const step = (n) => { for (let i = 0; i < n; i++) { x += .4; mirror.update({ x, y: 0, z: 0, speed: 24 }, { seconds: x / 24, light: 'clear', now: x / 24 * 1000 }); } };
  step(SIDES.length); const start = r.seen.length;
  step(CAPTURE.medium.every * 10);
  assert.equal(r.seen.length - start, 10);
  x += 500; step(1);
  assert.equal(live.fcLiveAt.value.w, 0);
  mirror.update(null, { seconds: 99 });
  assert.equal(live.fcLiveAt.value.w, 0);
  mirror.dispose();
});

test('paint, glass and wheels find their places in this three.js; other cars keep the paint they had', () => {
  const shader = () => ({ uniforms: {}, vertexShader: T.ShaderLib.physical.vertexShader, fragmentShader: T.ShaderLib.physical.fragmentShader });
  const mine = streetShine(new T.MeshPhysicalMaterial({ clearcoat: 1 }), null, null, true), other = streetShine(new T.MeshPhysicalMaterial({ clearcoat: 1 }));
  const a = shader(), b = shader(); mine.onBeforeCompile(a, null); other.onBeforeCompile(b, null);
  assert.ok(a.fragmentShader.includes('#define FC_LIVE\n') && a.fragmentShader.includes('uniform samplerCube fcLive'));
  assert.ok(!b.fragmentShader.includes('#define FC_LIVE\n') && !b.fragmentShader.includes('samplerCube fcLive'));
  assert.equal(a.uniforms.fcLive, live.fcLive);
  assert.notEqual(mine.customProgramCacheKey(), other.customProgramCacheKey());
  const glass = new T.MeshPhysicalMaterial(); let earlier = 0; glass.onBeforeCompile = () => { earlier++; }; glass.customProgramCacheKey = () => 'mine';
  assert.equal(liveMirror(liveMirror(glass)), glass);
  const g = shader(); glass.onBeforeCompile(g, null);
  assert.equal(earlier, 1);
  assert.ok(g.fragmentShader.includes('return fcLiveOver( envMapColor.rgb, reflectVec, roughness )'));
  assert.equal(glass.customProgramCacheKey(), 'mine|live-mirror-1');
});

test('at any speed and frame rate the mirror keeps to the car, so it does not fade out in a fast drive', () => {
  for (const [speed, rate] of [[10, 60], [30, 30], [60, 60], [60, 20]]) {
    const mirror = createStreetCapture(city(), fake(), { level: 'high' }); let x = 0;
    for (let i = 0; i < 200; i++) {
      x += speed / rate; mirror.update({ x, y: 0, z: 0, speed }, { seconds: i / rate, light: 'clear' });
      if (i > 60) { assert.ok(Math.abs(live.fcLiveAt.value.x - x) <= BEHIND + 1e-6); assert.equal(live.fcLiveCar.value.x, x); }
    }
    assert.equal(live.fcLiveAt.value.w, 1);
    mirror.dispose();
  }
});

test('small things and people with bones stay out of the mirror, houses and trees stay in', () => {
  const scene = new T.Scene(), named = (name, o = new T.Mesh()) => { o.name = name; scene.add(o); return o; };
  const bench = named('street-furniture-bench'), rider = named('Mesh', new T.SkinnedMesh()), lines = named('');
  lines.material.name = 'fc:lane-paint';
  named('buildings'); named('palm crown feather-a 0');
  assert.deepEqual(leftOut(scene, null, () => true), [bench, rider, lines]);
});

test('slow frames get fewer pictures and very slow ones none, and the pace does not jump to and fro', () => {
  assert.equal(pace(12), 1); assert.equal(pace(SLOW.half + 1), 2); assert.equal(pace(SLOW.rest + 1, 2), 0);
  assert.equal(pace(SLOW.back + 1, 0), 0); assert.equal(pace(SLOW.back + 1, 2), 2); assert.equal(pace(SLOW.back - 1, 0), 2);
  const pictures = (ms) => {
    const r = fake(), mirror = createStreetCapture(city(), r, { level: 'high' });
    for (let i = 0; i < 240; i++) mirror.update({ x: i * .4, y: 0, z: 0, speed: 24 }, { seconds: i * ms / 1000, light: 'clear', now: i * ms });
    const w = live.fcLiveAt.value.w; mirror.dispose();
    return [r.seen.length, w];
  };
  const [fast, shown] = pictures(10), [slow] = pictures(25), [none, faded] = pictures(50);
  assert.ok(slow > fast * .4 && slow < fast * .6, `${slow} of ${fast}`);
  assert.equal(shown, 1); assert.ok(none <= 1); assert.equal(faded, 0); // (the first frame has no time yet)
});

test('a frame that follows a long one gets no picture', () => {
  const r = fake(), mirror = createStreetCapture(city(), r, { level: 'high' }); let now = 0, x = 0;
  const step = (ms) => { now += ms; x += .4; const n = r.seen.length; mirror.update({ x, y: 0, z: 0, speed: 24 }, { seconds: now / 1000, light: 'clear', now }); return r.seen.length - n; };
  for (let i = 0; i < 100; i++) step(10);
  while (!step(10)); // (just drawn)
  for (let i = 1; i < CAPTURE.high.every; i++) assert.equal(step(10), 0);
  assert.equal(step(18), 0);
  assert.equal(step(10), 1);
  mirror.dispose();
});
