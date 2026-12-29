import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { checkPlan, poseAt, settleAfterCull } from './postcard-film.mjs';
import { frameDirectory, frameSize } from './reel/frames.mjs';
import { createFilmScenery } from '../../../waterfront/trailer/film-scenery.mjs';

const json = async (file) => JSON.parse(await readFile(new URL(file, import.meta.url), 'utf8'));
test('every shot names a unique known camera, including a partial selection', async () => {
  const views = new Set((await json('./postcards.json')).map(v => v.id));
  const plan = await json('./postcard-film.json');
  assert.equal(checkPlan(plan, views).length, 41);
  const first = plan[0];
  assert.deepEqual(checkPlan(plan, views, [first.id]), [first]);
  for (const bad of [[], [first, first], [{ id: 'unknown' }], [{ ...first, move: 'typo' }]]) {
    assert.throws(() => checkPlan(bad, views));
  }
  for (const only of [[], [''], [first.id, 'unknown'], [first.id, first.id]]) assert.throws(() => checkPlan(plan, views, only));
  const north = [0, 0, 10, 0, 0, 0, 50];
  assert.ok(poseAt(north, 'slide-right', 0.1, 1)[0] > 0);
  assert.ok(poseAt(north, 'slide-left', 0.1, 1)[0] < 0);
});

test('both recorders require a fresh directory and valid frame dimensions', async (t) => {
  const out = await mkdtemp(path.join(tmpdir(), 'film-test-'));
  t.after(() => rm(out, { recursive: true, force: true }));
  const dir = path.join(out, 'shot');
  await frameDirectory(dir);
  await writeFile(path.join(dir, '0000.jpg'), 'existing');
  await assert.rejects(frameDirectory(dir), /EEXIST/);
  assert.equal(await readFile(path.join(dir, '0000.jpg'), 'utf8'), 'existing');
  assert.deepEqual(frameSize('1080x1920', 30), [1080, 1920]);
  for (const size of ['-1x3', '640x0', '1x2x3']) assert.throws(() => frameSize(size, 24));
  assert.throws(() => frameSize('640x400', 0));
});

test('still postcards keep the shader hold and only films request scenery ticks', async () => {
  const script = await readFile(new URL('./postcards/page-hold.js', import.meta.url), 'utf8');
  for (const film of [false, true]) {
    const page = { location: { search: '?postcard=1' + (film ? '&postcardFilm=1' : '') }, URLSearchParams, performance: {},
      requestAnimationFrame() {}, WebGL2RenderingContext: class {}, EventTarget };
    runInNewContext(script, { ...page, window: page });
    let options;
    page.__waterfront = { film(value) { options = value; } };
    assert.equal(options.clock, true);
    assert.equal(Boolean(options.scenery), film);
    const uniform = { value: 1 }, renderer = { isWebGLRenderer: true, getRenderTarget: () => null, render() {},
      properties: { get: () => ({ uniforms: { fcTime: uniform } }) } };
    page.__THREE_DEVTOOLS__.dispatchEvent(Object.assign(new Event('observe'), { detail: renderer }));
    renderer.render({ isScene: true, traverse(fn) { fn({ material: {} }); } }, { isPerspectiveCamera: true });
    await page.__postcard.hold();
    uniform.value = 1.25;
    assert.equal(uniform.value, film ? 1.25 : 60);
  }
});

test('film time alone steps traffic, crossings and walkers at 60 Hz around the camera', () => {
  let active = 0, cars = 0, walks = 0, people = 0;
  const origin = { x: -120, z: 50 };
  const traffic = { vehicles: [], nearby(view) { assert.equal(view.x, origin.x); active++; },
    update(hits, view, tick, crossing) { assert.equal(++cars, tick); assert.equal(active, cars); assert.deepEqual(crossing, [1, 2]); } };
  const crossings = { people: [], crossing: [1], step() { walks++; } };
  const promenade = { state: { crossing: [2] }, step() { people++; } };
  const scenery = createFilmScenery(traffic, crossings, promenade);
  const view = { fx: 0, fz: -1 };
  for (let i = 0; i < 24; i++) {
    scenery.advance(1 / 24, origin, view);
    const before = scenery.seconds;
    scenery.advance(0, origin, view);
    assert.equal(scenery.seconds, before);
  }
  assert.deepEqual([cars, walks, people, scenery.tick], [60, 60, 60, 60]);
  assert.ok(Math.abs(scenery.seconds - 1) < 1e-9);
});

test('a new cull waits for rendered frames, pending requests and a settled city', async (t) => {
  const pending = new Set(['texture']);
  let frames = 0, culled = false;
  const page = { evaluate: fn => fn(), waitForTimeout() { frames += 5; if (frames >= 20) pending.clear(); } };
  const prev = globalThis.window;
  t.after(() => { if (prev) globalThis.window = prev; else delete globalThis.window; });
  globalThis.window = { __postcard: { get frames() { return frames; }, cull() { culled = true; }, wait(n) { frames += n; } },
    __waterfront: { info: () => ({ mode: 'intro', cityLoad: { settled: culled && frames >= 10 }, triangles: 1, draws: 1 }) } };
  await settleAfterCull(page, pending);
  assert.ok(culled && frames >= 35);
});
