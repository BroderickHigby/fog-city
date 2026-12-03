// LC_ALL=C node --test waterfront/trailer/fog-floor.spec-node.mjs
// Trailer requests R9: the sutro-fog bank's floor hides the blocks under the bank.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import { createFogBank } from './fog-bank.js';
import { PRESETS } from './presets.mjs';

test('the bank has an opaque floor under its lowest billow, drawn first and writing depth', () => {
  const scene = new T.Scene(), f = PRESETS['sutro-fog'].fog;
  const bank = createFogBank(scene, f);
  const floor = bank.group.getObjectByName('trailer:fog-floor');
  assert.ok(floor, 'floor mesh');
  const y = bank.info().floor;
  assert.ok(y < f.top - f.amp && y > f.top - 2 * f.amp, 'under the lowest billow: ' + y);
  assert.equal(floor.position.y, y);
  assert.equal(floor.material.depthWrite, true);
  assert.equal(floor.material.defines.FOG_FLOOR, 1);
  const slices = bank.group.children.filter((m) => m !== floor);
  assert.equal(slices.length, f.layers);
  assert.ok(slices.every((m) => m.renderOrder > floor.renderOrder && m.material.depthWrite === false));
  // the tower and Twin Peaks stand out: the tower top (about 520 m) and the peaks (about 280 m) are over it
  assert.ok(y < 280);
  bank.dispose();
  // floor: false leaves the old bank
  const plain = createFogBank(new T.Scene(), { ...f, floor: false });
  assert.equal(plain.group.getObjectByName('trailer:fog-floor'), undefined);
  assert.equal(plain.info().floor, null);
});
