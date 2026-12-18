// LC_ALL=C node --test waterfront/menu-postcards/menu-postcards.spec-node.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { nearViews, fallbackViews, orbitPose, scheduleAt, DWELL_S, FADE_S, RADIUS_M } from './pan.mjs';
import { PLACES, STILLS } from './places.mjs';
import { restingPlace, STEP_MS } from './deck.js';
import { menuViews } from '../../scripts/qa/waterfront/menu-stills.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const list = JSON.parse(readFileSync(path.join(HERE, 'postcards.json'), 'utf8'));
const cameras = JSON.parse(readFileSync(path.join(HERE, '../../scripts/qa/waterfront/postcards.json'), 'utf8'));
const dist = (a, b) => Math.hypot(...a.map((n, i) => n - b[i]));

test('the owner asked for 10 to 15 s on each view with a cross-fade', () => {
  assert.ok(DWELL_S >= 10 && DWELL_S <= 15);
  assert.ok(FADE_S > 0.5 && FADE_S < 3);
});

test('postcards.json is what menu-stills.mjs makes from the postcard cameras (run it after a camera change)', () => {
  assert.deepEqual(list.views, menuViews(cameras));
});

test('12 to 16 stills, each a small .webp on disk, names on every one, no .jpg', () => {
  const stills = list.views.filter(v => v.still);
  assert.ok(stills.length >= 12 && stills.length <= 16, String(stills.length));
  assert.deepEqual(stills.map(v => v.id), [...STILLS]);
  let total = 0;
  for (const v of stills) {
    assert.match(v.still, /^[a-z0-9-]+\.webp$/);
    const bytes = readFileSync(path.join(HERE, 'stills', v.still));
    assert.equal(bytes.subarray(8, 12).toString('latin1'), 'WEBP', v.still);
    total += bytes.length;
    assert.ok(v.name && v.place, v.id);
  }
  assert.ok(total < 400 * 1024, `stills total ${(total / 1024).toFixed(0)} kB`);
  assert.deepEqual(readdirSync(path.join(HERE, 'stills')).filter(f => !f.endsWith('.webp')), []);
  assert.ok(statSync(path.join(HERE, 'stills')).isDirectory());
});

test('every named view is a real postcard camera; the pan has one view per camera', () => {
  for (const id of Object.keys(PLACES)) assert.ok(cameras.some(c => c.id === id), id);
  const pan = list.views.filter(v => v.pan);
  for (const a of pan) for (const b of pan) if (a !== b) assert.ok(dist(a.eye, b.eye) > 0.5 || dist(a.target, b.target) > 0.5, a.id + ' ' + b.id);
  assert.equal(pan.find(v => v.id.startsWith('ferry-front')).id, 'ferry-front'); // the clear one, not the night one
});

test('the default start at the Ferry Building pans round several Ferry views, nearest first', () => {
  const pan = list.views.filter(v => v.pan);
  const near = nearViews(pan, -20, 40);
  assert.ok(near.length >= 2, near.map(v => v.id).join());
  assert.ok(near.every(v => Math.hypot(v.eye[0] + 20, v.eye[2] - 40) <= RADIUS_M));
  assert.equal(near[0].id, 'ferry-front'); // opens on a loading-screen postcard
  assert.ok(!near.some(v => v.id.startsWith('ferry-arcade')));
  assert.ok(!near.some(v => v.id === 'palace-fine-arts'));
});

test('a start with no postcard near gets made-up views round it', () => {
  const pan = list.views.filter(v => v.pan);
  assert.equal(nearViews(pan, 9000, 9000).length, 0);
  const made = fallbackViews(100, 20, 200, 'Mission');
  assert.equal(made.length, 3);
  for (const v of made) { assert.equal(v.name, 'Mission'); assert.deepEqual(v.target, [100, 23, 200]); assert.ok(v.eye[1] > 40); }
});

test('the pan passes through the postcard pose at mid-view and swings gently round the target', () => {
  const view = { eye: [100, 10, 0], target: [0, 10, 0], fov: 50 };
  const mid = orbitPose(view, 0.5);
  assert.ok(dist(mid.eye, view.eye) < 1e-9);
  const a = orbitPose(view, 0), b = orbitPose(view, 1);
  const angle = (p) => Math.atan2(p.eye[2], p.eye[0]);
  assert.ok(Math.abs(angle(b) - angle(a)) > 0.1 && Math.abs(angle(b) - angle(a)) < 0.35);
  assert.equal(mid.fov, 50);
  assert.deepEqual(a.target, [0, 10, 0]);
});

test('the schedule shows each view in turn and loops', () => {
  assert.deepEqual(scheduleAt(0, 3), { index: 0, u: 0, lap: 0 });
  assert.equal(scheduleAt(DWELL_S * 1.5, 3).index, 1);
  assert.equal(scheduleAt(DWELL_S * 3.25, 3).index, 0);
  assert.equal(scheduleAt(5, 0).index, -1);
});

test('the loading cards rest the same way on every load', () => {
  assert.deepEqual(restingPlace(3), restingPlace(3));
  for (let n = 0; n < 20; n++) { const r = restingPlace(n); assert.ok(Math.abs(r.tilt) < 8 && Math.abs(r.dx) <= 11 && Math.abs(r.dy) <= 8); }
  assert.ok(STEP_MS >= 2500 && STEP_MS <= 5000);
});
