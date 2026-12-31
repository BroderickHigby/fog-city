import test from 'node:test';
import assert from 'node:assert/strict';
import { FrontSide as front, BackSide as back, DoubleSide as both } from 'three';
import { PATIENCE_MS } from './first-draw-pace.mjs';
import { installShaderGate } from './shader-gate.js';
import { phase } from './ready.js';
import { askForGame, offerGame } from '../menu-starts/asked.mjs';

const caster = (more = {}) => ({ geometry: { attributes: { position: {} } }, ...more });
// Run the renderer hooks with the real drive and shadow budgets and a controllable GPU fence.
function world(t, search = '', body = ['city-ready', 'playing']) {
  const w = { programs: 0, behind: false, t: 0, made: new Set(), drawn: 0, batches: [] };
  let frame;
  const before = { document: globalThis.document, location: globalThis.location, requestAnimationFrame: globalThis.requestAnimationFrame };
  const previous = { picture: phase.picture, settling: phase.settling, mine: phase.mine };
  t.after(() => { Object.assign(globalThis, before); Object.assign(phase, previous); });
  globalThis.document = { body: { classList: { contains: name => body.includes(name) } } };
  globalThis.location = { search: '?earlyFrame=0&' + search };
  globalThis.requestAnimationFrame = callback => { frame = callback; };
  t.mock.method(performance, 'now', () => w.t);
  const gl = { fenceSync: () => ({}), flush() {}, deleteSync() {}, isContextLost: () => false,
    SIGNALED: 1, getSyncParameter: () => w.behind ? 0 : 1 };
  const properties = new WeakMap();
  const renderer = {
    debug: {}, info: { programs: [] }, getContext: () => gl, extensions: { get: () => true },
    properties: { get(material) {
      if (!properties.has(material)) properties.set(material, {});
      return properties.get(material);
    } },
    renderBufferDirect(cam, sc, geometry, material, object, key) {
      w.drawn++;
      if (!w.made.has(key)) { w.made.add(key); w.programs++; renderer.info.programs.push({ isReady: () => true, getAttributes() {}, getUniforms() {} }); }
    },
    compile(stand, camera) { w.batches.push({ camera, objects: [...stand.list] }); },
  };
  w.stats = installShaderGate({ renderer });
  w.renderer = renderer;
  w.frame = () => frame();
  w.draw = (o, m, key) => {
    const before = w.drawn;
    renderer.renderBufferDirect({}, null, o.geometry, m, o, key);
    return w.drawn > before;
  };
  w.busy = () => {
    w.behind = true;
    // Simulate one outstanding program, with its first draw still on the GPU.
    w.draw(caster(), { side: 0 }, 'prior');
    frame();
    w.programs = 0;
  };
  frame();
  return w;
}

test('twenty new shadow programs come one a frame, and each caster is drawn in the end', t => {
  const w = world(t), list = Array.from({ length: 20 }, (_, i) => [caster(), { side: 0 }, i]);
  for (let f = 1; f <= 20; f++) {
    const before = w.programs;
    for (const [o, m, key] of list) w.draw(o, m, key);
    assert.ok(w.programs - before <= 1, `frame ${f}`);
    w.frame();
  }
  assert.equal(w.programs, 20); assert.equal(w.stats.pace.firsts, 20);
  w.drawn = 0;
  for (const [o, m, key] of list) assert.ok(w.draw(o, m, key));
  assert.equal(w.drawn, 20);
});

test('materials that share a program do not wait for each other', t => {
  const w = world(t);
  w.draw(caster(), { side: 0 }, 'a'); w.frame();
  for (let i = 0; i < 50; i++) assert.ok(w.draw(caster(), { side: 0 }, 'a'));
});

test('one material asks again for another kind of caster', t => {
  const w = world(t), m = { side: 0 };
  assert.ok(w.draw(caster(), m, 'plain'));
  assert.equal(w.draw(caster({ isInstancedMesh: true }), m, 'instanced'), false);
  assert.ok(w.draw(caster(), m, 'plain'));
  w.frame();
  assert.ok(w.draw(caster({ isInstancedMesh: true }), m, 'instanced'));
});

test('while the graphics process is behind nothing new goes out, but no caster waits for ever', t => {
  const w = world(t), m = { side: 0 };
  w.busy();
  assert.equal(w.draw(caster(), m, 'a'), false);
  w.frame();
  w.t = PATIENCE_MS - 1;
  assert.equal(w.draw(caster(), m, 'a'), false);
  w.t = PATIENCE_MS; w.frame();
  assert.ok(w.draw(caster(), m, 'a'));
});

test('after a long stop all are over the limit together, and still one goes out in a frame', t => {
  const w = world(t), list = Array.from({ length: 13 }, (_, i) => [caster(), { side: 0 }, i]);
  w.busy();
  for (const [o, m, key] of list) w.draw(o, m, key);
  w.frame();
  w.t = PATIENCE_MS + 1;
  for (let f = 1; f <= 13; f++) {
    for (const [o, m, key] of list) w.draw(o, m, key);
    assert.equal(w.programs, f);
    w.frame();
  }
});

const scene = { isScene: true, children: [] }, camera = { userData: {} };
const mesh = () => ({ geometry: {}, userData: {}, material: {} });
function queue(w, objects) {
  for (const o of objects) w.renderer.__fcShaderGateNote(camera, scene, o.material, o);
}

test('driving compiles eight objects at a time, while startup still takes the whole queue', t => {
  const w = world(t), list = Array.from({ length: 20 }, mesh);
  queue(w, list);
  w.frame(); w.frame(); w.frame();
  assert.deepEqual(w.batches.map(batch => batch.objects.length), [8, 8, 4]);
  assert.deepEqual(w.batches.flatMap(batch => batch.objects), list);
  phase.settling = true;
  queue(w, list);
  w.frame();
  assert.equal(w.batches.at(-1).objects.length, 20);
});

for (const flag of ['freePass=1', 'firstPace=0']) {
  test('the drive keeps the previous compile schedule with ' + flag, t => {
    const w = world(t, flag);
    queue(w, Array.from({ length: 20 }, mesh));
    w.frame();
    assert.equal(w.batches[0].objects.length, 20);
    assert.equal(w.stats.mirrors, undefined);
  });
}

test('a mirror compile leaves the main camera, material record and render target in place', t => {
  const w = world(t), o = mesh(), mirror = { userData: { mirror: true } };
  const record = w.renderer.properties.get(o.material), initial = { currentProgram: {}, lightsStateVersion: 7, uniforms: {} };
  Object.assign(record, initial);
  queue(w, [o]);
  const reflected = { isReady: () => true, getAttributes() {}, getUniforms() {} };
  let target = 'water', during;
  w.renderer.getRenderTarget = () => target;
  w.renderer.setRenderTarget = value => { target = value; };
  w.renderer.compile = (_, view) => {
    during = [target, view];
    Object.assign(record, { currentProgram: reflected, lightsStateVersion: 2, uniforms: { sky: true } });
  };
  const reflect = () => w.renderer.renderBufferDirect(mirror, scene, o.geometry, o.material, o, 'water');
  reflect();
  assert.equal(w.drawn, 0);
  target = 'screen';
  w.frame();
  assert.deepEqual(during, ['water', camera]);
  assert.deepEqual(record, initial);
  assert.equal(target, 'screen');
  target = 'water';
  reflect();
  assert.equal(w.drawn, 1);
});

test('unculled scenery waits in a drive, the player car and separate passes do not', t => {
  const w = world(t), street = mesh(), car = mesh(), effect = mesh();
  queue(w, [mesh()]);
  phase.mine = () => car;
  const draw = (object, sc = scene) => {
    object.frustumCulled = false;
    w.renderer.renderBufferDirect(camera, sc, object.geometry, object.material, object);
  };
  draw(street);
  assert.equal(w.drawn, 0);
  draw(car);
  draw(effect, { isScene: true });
  assert.equal(w.drawn, 2);
  w.frame();
  assert.equal(w.batches[0].objects.at(-1), street);
});

test('behind the start menu unculled scenery waits until a press has its answer: a press is heard between two pictures', t => {
  offerGame();
  t.after(() => askForGame({ later: (run) => run() }));
  const w = world(t, '', ['city-ready', 'city-shown']), street = mesh(), held = mesh(), late = mesh(), effect = mesh();
  queue(w, [mesh()]);
  const draw = (object, sc = scene) => {
    object.frustumCulled = false;
    w.renderer.renderBufferDirect(camera, sc, object.geometry, object.material, object);
  };
  draw(street);
  assert.equal(w.drawn, 0);
  draw(effect, { isScene: true });
  assert.equal(w.drawn, 1, 'a picture of its own is drawn at once');
  w.frame();
  assert.equal(w.batches[0].objects.at(-1), street);
  let answered = null;
  askForGame({ frame: null, later: (run) => { answered = run; } });
  draw(held);
  assert.equal(w.drawn, 1, 'the press has its answer first, the photo with its bar');
  answered();
  draw(late);
  assert.equal(w.drawn, 2, 'from then on until the drive begins it comes at once, as before');
});

test('the two mirror passes wait on their own programs when only the front face is linked', t => {
  const w = world(t), o = mesh(), mirror = { userData: { mirror: true } };
  const paint = Object.assign(o.material, { side: both, transparent: true, forceSinglePass: false, version: 0 });
  const record = w.renderer.properties.get(paint);
  record.currentProgram = {};
  queue(w, [o]);
  const linked = new Set([front]), compiled = [];
  const programs = [front, back].map(side => ({ isReady: () => linked.has(side), getAttributes() {}, getUniforms() {} }));
  w.renderer.getRenderTarget = () => 'water';
  w.renderer.setRenderTarget = () => {};
  w.renderer.compile = () => {
    compiled.push(paint.side);
    // Three prepares back then front for DoubleSide, leaving front current.
    record.currentProgram = programs[paint.side === both ? front : paint.side];
  };
  const reflect = () => {
    for (const side of [back, front]) {
      paint.side = side; paint.version++;
      w.renderer.renderBufferDirect(mirror, scene, o.geometry, paint, o, side);
    }
    paint.side = both;
  };
  reflect();
  w.frame();
  assert.equal(paint.side, both);
  reflect();
  assert.deepEqual([...w.made], [front]);
  assert.deepEqual(compiled, [back, front]);
  linked.add(back);
  w.frame();
  reflect();
  assert.deepEqual([...w.made], [front, back]);
});
