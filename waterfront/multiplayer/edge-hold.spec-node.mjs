// A driver far off stays on the small map's edge, pointing the way (online-store.mjs edgeHold, farLabel).
import test from 'node:test';
import assert from 'node:assert/strict';
import { edgeHold, farLabel } from './online-store.mjs';

test('inside the reach a driver is drawn where they are; beyond it, on the edge towards them', () => {
  assert.deepEqual(edgeHold(30, -40, 200), { x: 30, z: -40, d: 50, held: false, bearing: Math.atan2(30, 40) });
  const far = edgeHold(0, -3000, 200);
  assert.equal(far.held, true);
  assert.equal(far.d, 3000);
  assert.ok(Math.abs(far.z + 200) < 1e-9 && Math.abs(far.x) < 1e-9);
  // (north is a bearing of 0, east a quarter turn)
  assert.ok(Math.abs(far.bearing) < 1e-9);
  assert.ok(Math.abs(edgeHold(5000, 0, 200).bearing - Math.PI / 2) < 1e-9);
});

test('how far reads in metres up close and kilometres beyond', () => {
  assert.equal(farLabel(84), '80 m');
  assert.equal(farLabel(1440), '1.4 km');
  assert.equal(farLabel(12_400), '12 km');
});
