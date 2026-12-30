import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { createFirstLandmarks } from './first-landmarks.js';
import { toldPlace } from '../load-time/used-at.mjs';

const site = (id, model = `models/${id}.glb`) => ({ x: 0, z: 0, entry: { id, model } });
const camera = (x) => { const c = new T.PerspectiveCamera(); c.position.set(x, 3, 0); c.updateMatrixWorld(); return c; };
const soon = () => new Promise((done) => setTimeout(done, 0));

/** The part under test with models that come when the test says so. */
function first(sites, seen) {
  const files = new Map(), log = [];
  const it = createFirstLandmarks({
    sites, inView: (eye, all) => { log.push('looks'); return all.filter((s) => seen(eye).includes(s.entry.id)); },
    load: (file) => new Promise((resolve, reject) => files.set(file, { resolve, reject })),
    stand: (entry, model, drawn) => { log.push(`${model} stands`); files.set(entry.id, drawn); }, drop: (model) => log.push(`${model} goes`),
  });
  return { it, files, log };
}

test('a start waits for the landmarks in its view, and asks once for each place', () => {
  const near = site('dragon-gate'), other = site('sutro-tower'), { it, log } = first([near, other], (eye) => (eye.position.x < 100 ? ['dragon-gate'] : ['sutro-tower']));
  assert.equal(it.missing, false);
  assert.deepEqual(it.look(camera(0)), [near]);
  assert.equal(it.missing, true);
  assert.equal(toldPlace('models/dragon-gate.glb').uses[0].d, 0, 'its file goes with those of the near street');
  assert.equal(toldPlace('models/sutro-tower.glb'), null);
  assert.deepEqual(it.look(camera(1)), [], 'the same view');
  assert.deepEqual(log, ['looks']);
  it.done('dragon-gate');
  assert.equal(it.missing, false);
  assert.deepEqual(it.look(camera(500)), [other], 'a jump');
  assert.equal(it.missing, true);
  it.done('sutro-tower');
  it.look(camera(0));
  assert.equal(it.missing, false, 'back at the first place: it is there already');
});

test('a screen that is turned, or a window that gets smaller, shows other landmarks: the start waits for those, not for what left the picture', () => {
  const statue = site('r-evolution'), tower = site('salesforce-tower'), { it, log } = first([statue, tower], (eye) => (eye.aspect > 1 ? ['r-evolution'] : ['salesforce-tower']));
  const eye = camera(0), shape = (aspect, fov = 62) => { Object.assign(eye, { aspect, fov }).updateProjectionMatrix(); return eye; };
  assert.deepEqual(it.look(shape(2.4)), [statue]);
  assert.deepEqual(it.look(shape(2.41, 62.2)), [], 'an address bar that goes away, a lens that breathes: the same view');
  assert.deepEqual(it.late, ['r-evolution']);
  // (it is out of the picture now, so it is never drawn: a phone that was turned while the game loaded stood before the photo for ever, 2026-12-29)
  assert.deepEqual(it.look(shape(.49)), [tower], 'the same place, held upright');
  assert.deepEqual(it.late, ['salesforce-tower']);
  it.done('salesforce-tower');
  assert.equal(it.missing, false);
  assert.deepEqual(it.look(shape(.49)), []);
  assert.deepEqual(it.look(shape(2.4)), [statue], 'and back: what is still missing there counts again');
  assert.equal(it.missing, true);
  assert.deepEqual(log, ['looks', 'looks', 'looks']);
});

test('a light version stands there until the full model is drawn', async () => {
  const hall = site('city-hall'), { it, files, log } = first([hall], () => ['city-hall']);
  it.look(camera(0));
  assert.equal(toldPlace('models/city-hall_far.glb').uses[0].d, 0, 'the light file goes first');
  assert.equal(toldPlace('models/city-hall.glb'), null, 'the large one waits its turn');
  it.light(hall.entry); it.light(hall.entry);
  files.get('models/city-hall_far.glb').resolve('light');
  await soon();
  assert.equal(it.missing, true, 'it stands there, but it is not drawn yet');
  files.get('city-hall')();
  assert.equal(it.missing, false);
  assert.equal(it.has('city-hall'), true);
  it.done('city-hall'); it.done('city-hall');
  assert.deepEqual(log, ['looks', 'light stands', 'light goes']);
});

test('a light version that comes after the full model is not shown, and one that fails is no fault', async () => {
  const hall = site('city-hall'), young = site('de-young'), { it, files, log } = first([hall, young], () => []);
  it.light(hall.entry);
  it.done('city-hall');
  files.get('models/city-hall_far.glb').resolve('light');
  await soon();
  assert.deepEqual(log, ['light goes']);
  const warn = console.warn, said = [];
  console.warn = (...a) => said.push(a[0]);
  try {
    it.light(young.entry);
    files.get('models/de-young_far.glb').reject(new Error('offline'));
    await soon();
  } finally { console.warn = warn; }
  assert.deepEqual(said, ['[city] light de-young']);
  it.done('de-young');
  assert.equal(it.has('de-young'), true);
});

test('without a way to tell what is in view nothing is waited for', () => {
  const it = createFirstLandmarks({ sites: [site('x')], load: () => assert.fail(), stand() {}, drop() {} });
  assert.deepEqual(it.look(camera(0)), []);
  assert.equal(it.missing, false);
});
