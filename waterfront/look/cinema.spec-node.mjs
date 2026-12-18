// node --test waterfront/look/cinema.spec-node.mjs: the cinema level's settings and its per-frame rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LOOK_LEVELS, lookSettings, lookLevelFromParams } from './settings.js';
import { bloomFor, dofShare, cocPx, shutterScale, shaftStrength } from './cinema-math.mjs';

test('cinema is a level of its own, picked by ?quality=cinema; every other level has it off', () => {
  assert.ok(LOOK_LEVELS.includes('cinema'));
  assert.equal(lookLevelFromParams(new URLSearchParams('quality=cinema')), 'cinema');
  assert.equal(lookLevelFromParams(new URLSearchParams('quality=high')), 'high');
  assert.equal(lookLevelFromParams(new URLSearchParams('look=medium&quality=cinema')), 'medium');
  for (const id of LOOK_LEVELS) assert.equal(lookSettings(id).cinema.on, id === 'cinema', id);
  const high = lookSettings('high');
  assert.equal(high.post, true);
  assert.deepEqual(Object.keys(high.cinema), ['on'], 'high carries no cinema numbers');
});

test('bloom is strong at night, small by day, wider in fog', () => {
  const b = lookSettings('cinema').cinema.bloom;
  const day = bloomFor(b, 0), night = bloomFor(b, 1), fog = bloomFor(b, 1, true);
  assert.ok(night.intensity > day.intensity * 3);
  assert.ok(night.threshold < day.threshold);
  assert.ok(fog.intensity > night.intensity);
  const half = bloomFor(b, 0.5);
  assert.ok(half.intensity > day.intensity && half.intensity < night.intensity);
});

test('depth of field only for low cameras; a long lens on a near subject blurs, a wide lens on a far one does not', () => {
  const d = lookSettings('cinema').cinema.dof;
  assert.equal(dofShare(d, 1.2), 1);
  assert.equal(dofShare(d, 50), 0);
  assert.equal(cocPx(d, 8, 8), 0);
  const chase = cocPx(d, 1e5, 7, { fov: 56 }), still = cocPx(d, 1e5, 14, { fov: 47 }), tele = cocPx(d, 1e5, 5, { fov: 25 });
  assert.ok(chase > 2 && chase < d.maxPx, `chase background ${chase}`);
  assert.ok(still < chase, 'a far subject keeps the background sharper');
  assert.equal(tele, d.maxPx, 'a long lens near a subject hits the cap');
  assert.ok(cocPx(d, 3, 8) > cocPx(d, 6, 8));
  assert.ok(Math.abs(cocPx(d, 1e5, 7, { height: 2160 }) - 2 * cocPx(d, 1e5, 7)) < 1e-9, 'scales with picture height');
  assert.equal(cocPx(d, 1e5, 7, { share: 0 }), 0);
});

test('the shutter is fixed in time: a slow frame does not smear more, a cut does not smear at all', () => {
  const m = lookSettings('cinema').cinema.motion;
  const at60 = shutterScale(m, 1 / 60), at15 = shutterScale(m, 1 / 15);
  assert.ok(Math.abs(at60 - m.strength * 0.5) < 1e-9);
  assert.ok(at15 < at60);
  assert.equal(shutterScale(m, 1.5), 0);
  assert.equal(shutterScale(m, 0), 0);
});

test('sun shafts follow the weather and fade as the sun leaves the frame or sets', () => {
  const s = lookSettings('cinema').cinema.shafts;
  const mid = { x: 0, y: 0.2, facing: true, sunUp: 0.3 };
  assert.ok(shaftStrength(s, 'fog', mid) > shaftStrength(s, 'clear', mid));
  assert.equal(shaftStrength(s, 'night', mid), 0);
  assert.equal(shaftStrength(s, 'clear', { ...mid, facing: false }), 0);
  assert.equal(shaftStrength(s, 'clear', { ...mid, x: 2 }), 0);
  assert.equal(shaftStrength(s, 'dusk', { ...mid, sunUp: -0.1 }), 0);
});
