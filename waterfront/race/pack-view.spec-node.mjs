// LC_ALL=C node --test waterfront/race/pack-view.spec-node.mjs
// The pack's drawn cars while their models come in (pack-view.js). A car of the pack must never go away because a better
// model of it has arrived and is still being made ready (found 2026-12-24: two cars left the start's grid that way).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as T from 'three';
import { createPackView } from './pack-view.js';
import { createStandIns } from '../air-perf/hand-over.js';
import { createLeftOut } from '../air-perf/look-around.js';
import { phase } from '../air-perf/ready.js';

const car = (name) => { const g = new T.Group(); g.name = name; g.add(new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial({ name: 'paint' }))); return g; };
const pose = (x, z) => ({ x, y: 0, z, heading: 0, pitch: 0, roll: 0 });
const viewer = { x: 0, z: 0, dx: 0, dz: -1 }; // (looks north)

/** A pack of one sedan 20 m ahead, whose models and whose making ready the test decides. */
function setup() {
  let loaded = null, giveTiers;
  const jobs = [], scene = new T.Scene();
  const families = { loaded: () => loaded, tiers: () => new Promise((done) => { giveTiers = done; }) };
  const view = createPackView({ scene, families, prepareBody: () => new Promise((done) => jobs.push(done)), comes: createStandIns() });
  const list = [{ key: 'race:a', entry: { model: 'sedan', paint: '#c42f3a', pack: true }, pose: pose(0, -20) }];
  view.prepare(list);
  return { view, scene, list, jobs, frame: () => view.frame(list, viewer, () => ({ offset: 0, pitch: 0, roll: 0 })), use: (m) => { loaded = m; }, tiers: async (t) => { giveTiers(t); await null; },
    drawn: () => scene.children.filter((o) => o.name.startsWith('race-pack:') && o.children.some((m) => m.count > 0 && m.visible)).map((o) => o.name.slice(10)) };
}

test('a pack car stays drawn while a better model of it is made ready, and changes to it in one frame', async () => {
  const s = setup();
  s.frame();
  assert.deepEqual([s.drawn(), s.view.shown('race:a'), s.view.waiting()], [[], false, true], 'no model yet: the grid waits for it');
  s.use(car('far')); s.frame();
  assert.equal(s.view.waiting(), true, 'its programs are being made');
  s.jobs.shift()(); await null; s.frame();
  assert.deepEqual([s.drawn(), s.view.shown('race:a'), s.view.waiting()], [['far'], true, false]);
  // the street's own file of the same car comes in
  s.use(car('mid'));
  for (let i = 0; i < 5; i++) { s.frame(); assert.deepEqual([s.drawn(), s.view.shown('race:a')], [['far'], true], 'frame ' + i); }
  s.jobs.shift()(); await null; s.frame();
  assert.deepEqual(s.drawn(), ['mid']);
  // and the race's three files after it
  await s.tiers({ near: car('near'), mid: car('mid2'), far: car('far2') });
  for (let i = 0; i < 5; i++) { s.frame(); assert.deepEqual(s.drawn(), ['mid'], 'frame ' + i); }
  while (s.jobs.length) s.jobs.shift()();
  await null; s.frame();
  assert.deepEqual(s.drawn(), ['mid2'], 'the middle model at 20 m');
  s.list[0].pose = pose(0, -8); s.frame();
  if (s.jobs.length) { assert.deepEqual(s.drawn(), ['mid2'], 'nearer: the middle model until the full one is ready'); s.jobs.shift()(); await null; s.frame(); }
  assert.deepEqual(s.drawn(), ['near']);
});

test('the model before it is drawn as well until all of the better one was in a picture', async (t) => {
  const was = phase.leftOut, out = phase.leftOut = createLeftOut(), s = setup(); t.after(() => { phase.leftOut = was; });
  // (a slow chip takes seconds for the paint of the better one: the car ahead was wheels and lights without a body)
  const picture = (unready) => {
    s.frame(); for (const { name, children } of s.scene.children) for (const part of children) if (part.count > 0) { out.asked(part); if (name === unready) out.add(part); } out.picture();
  };
  s.use(car('far')); s.frame(); s.jobs.shift()(); await null; picture();
  s.use(car('mid')); s.frame(); s.jobs.shift()(); await null;
  for (let i = 0; i < 9; i++) { picture('race-pack:mid'); assert.deepEqual(s.drawn().sort(), ['far', 'mid'], 'picture ' + i); }
  picture(); picture(); s.frame();
  assert.deepEqual(s.drawn(), ['mid']);
  assert.match(readFileSync(new URL('./field-game.js', import.meta.url), 'utf8'), /createPackView\(\{[^}]*comes: createStandIns\(\) \}\)/, 'the race gives this rule');
});

test('a car behind the camera or far away holds up nothing', () => {
  const s = setup();
  for (const [x, z] of [[0, 60], [0, -600]]) { s.list[0].pose = pose(x, z); s.frame(); assert.equal(s.view.waiting(), false); }
});
