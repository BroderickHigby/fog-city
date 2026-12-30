// node --test waterfront/night-lights/cells.spec-node.mjs
// The light of the street lamps on the road is laid for the cells near the camera, by night (index.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { fcUniforms } from '../../src/render/materials.ts';
import { attachNightLights } from './index.js';
import { lampList } from './plan.mjs';

/** One straight street of 6 km to the east, on a road that lies 5 m high where the plan says 0. */
const street = () => ({ nodes: [{ id: 'a', x: 0, z: 0, y: 0 }, { id: 'b', x: 6000, z: 0, y: 0 }], edges: [{ id: 'e', a: 'a', b: 'b', kind: 'residential', widthM: 10, points: [[0, 0], [6000, 0]] }] });

function game(options = {}) {
  const roads = street(), scene = new T.Scene(), later = [], real = globalThis.setTimeout;
  const lights = attachNightLights(scene, { roads, ground: () => 5, ...options }), camera = new T.PerspectiveCamera(50, 1.5, 0.1, 9000);
  let target = null; // (the picture that is drawn: null = the screen)
  const renderer = { info: { render: { frame: 0 } }, getDrawingBufferSize: (v) => v.set(1200, 800), getRenderTarget: () => target };
  const all = (name) => { const out = []; scene.traverse((o) => { if (o.name === name) out.push(o); }); return out; };
  const [driver] = all('night-lights-driver');
  return {
    lights, list: lampList(roads), camera,
    pools: () => all('night-street-pools'), heads: () => all('night-street-heads')[0],
    /** Where a cell's light lies: the least and the greatest x of its corners. */
    reach: (o) => { const p = o.geometry.attributes.position, xs = Array.from({ length: p.count }, (_, i) => p.getX(i)); return [Math.min(...xs), Math.max(...xs)]; },
    frames(n, night, into = null) {
      const before = fcUniforms.fcNight.value;
      target = into;
      fcUniforms.fcNight.value = night;
      globalThis.setTimeout = (f, ms, ...rest) => (ms === 0 ? later.push(f) : real(f, ms, ...rest));
      try {
        for (let i = 0; i < n; i++) { renderer.info.render.frame++; driver.onBeforeRender(renderer, scene, camera); while (later.length) later.shift()(); }
      } finally { fcUniforms.fcNight.value = before; globalThis.setTimeout = real; }
    },
  };
}

test('by day no light lies on the road, and only one cell of it is there for the shaders to be made', () => {
  const g = game();
  g.frames(40, 0);
  assert.equal(g.pools().length, 1);
  assert.equal(g.pools()[0].visible, false);
  assert.equal(g.heads().visible, false);
  assert.equal(g.heads().geometry.attributes.position.count, g.list.count);
  assert.equal(g.lights.info().lamps, g.list.count);
});

test('by night the light lies on the road in every cell that is near, and nowhere else', () => {
  const g = game();
  g.camera.position.set(3000, 30, 0);
  g.frames(80, 1);
  const shown = g.pools().filter((o) => o.visible), reach = shown.map(g.reach);
  assert.equal(g.lights.info().poolsWaiting, 0);
  assert.ok(Math.min(...reach.map((r) => r[0])) < 2000 && Math.max(...reach.map((r) => r[1])) > 4000, 'lit from ' + reach.join(' | '));
  assert.ok(reach.every(([a, b]) => b > 1200 && a < 4800), 'and not far away: ' + reach.join(' | '));
  assert.ok(g.pools().length <= shown.length + 1);
  for (const o of shown) for (let i = 0; i < 4; i++) assert.ok(Math.abs(o.geometry.attributes.position.getY(i) - 5.2) < 1e-5, 'on the road, not on the plan');
  assert.equal(g.heads().visible, true);
});

test('the light goes with the drive: new cells are laid ahead, and those far behind go', () => {
  const g = game(), gone = [];
  g.frames(60, 1);
  const first = g.pools().filter((o) => o.visible);
  for (const o of first) o.geometry.addEventListener('dispose', () => gone.push(o));
  g.camera.position.set(6000, 30, 0);
  g.frames(60, 1);
  const now = g.pools();
  assert.ok(now.some((o) => o.visible && g.reach(o)[1] > 5900));
  assert.ok(gone.length >= first.length - 1 && gone.every((o) => !now.includes(o)), 'let go: ' + gone.length + ' of ' + first.length);
  g.camera.position.set(0, 30, 0);
  g.frames(60, 1);
  const back = g.pools().filter((o) => o.visible);
  assert.deepEqual(back.map((o) => [...o.geometry.attributes.position.array]).sort(), first.map((o) => [...o.geometry.attributes.position.array]).sort());
});

test('nightfall makes no long frame: the nearest streets are lit first, a few milliseconds a frame', (t) => {
  let clock = 0, asked = [];
  t.mock.method(performance, 'now', () => clock);
  const g = game({ standing: (l) => { clock += 1; asked.push(l.x); return true; } });
  g.camera.position.set(3000, 30, 0);
  g.frames(30, 0);
  let most = 0, frames = 0;
  do { const before = clock; g.frames(1, 1); most = Math.max(most, clock - before); frames++; } while ((frames < 16 || g.lights.info().poolsWaiting) && frames < 900);
  assert.ok(asked.length > 60, asked.length + ' lamps asked for their posts');
  assert.ok(most <= 3, 'the longest frame took ' + most);
  assert.ok(Math.abs(asked[0] - 3000) < 400 && Math.abs(asked.at(-1) - 3000) > 900, 'from near to far: ' + asked[0] + ' ... ' + asked.at(-1));
  assert.equal(new Set(asked).size, asked.length, 'each one once');
});

test('a lamp that is knocked over goes dark, and comes back with a new shift; one with no post has no head', () => {
  const g = game({ standing: (l) => l.post ?? (l.post = l.i !== 2) }), at = g.list.at(4);
  // (each lamp of this street has an x of its own)
  const corners = (l) => {
    for (const { geometry: { attributes: { position: p } } } of g.pools().filter((o) => o.visible)) for (let i = 0; i < p.count; i += 12)
      if (Math.abs((p.getX(i) + p.getX(i + 2)) / 2 - l.x) < 0.01) return Array.from({ length: 12 }, (_, k) => p.getY(i + k));
  };
  const head = (l) => { const p = g.heads().geometry.attributes.position; for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i) - l.x) < 0.01) return p.getY(i); };
  g.frames(60, 1);
  assert.ok(corners(at).every((y) => y > 0));
  assert.equal(head(g.list.at(2)), -1e4);
  assert.deepEqual(corners(g.list.at(2)).map((y) => y > 0), [true, true, true, true, ...Array(8).fill(false)], 'its road stays lit');
  at.out = true;
  g.lights.relight([at]);
  g.frames(20, 1);
  assert.ok(corners(at).every((y) => y === -1e4));
  assert.equal(head(at), -1e4);
  at.out = false;
  g.lights.relight([at]);
  g.frames(20, 1);
  assert.ok(corners(at).every((y) => y > 0));
  assert.ok(head(at) > 5);
});

test('the small picture of the street in the player’s car lays no light of its own', () => {
  const it = game(), mirror = { isWebGLCubeRenderTarget: true, height: 128 };
  it.camera.position.set(2000, 6, 0); it.camera.updateMatrixWorld();
  it.frames(1, 0);
  const before = it.pools().map((o) => it.reach(o)[0]);
  it.frames(400, 1, mirror);
  assert.deepEqual(it.pools().map((o) => it.reach(o)[0]), before, 'its cameras look at the same place many times a second');
  it.frames(400, 1);
  assert.ok(it.pools().length > before.length, 'the frame of the game itself does');
});
