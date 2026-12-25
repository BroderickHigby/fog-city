import test from 'node:test';
import assert from 'node:assert/strict';
import { ROAD_RUSH, createRoadRush, rushAt, stepRoadRush } from './road-rush.mjs';
const MPH = .44704, WAY = { x: 0, z: -1 };

test('the grit shows at speed only: nothing at 40 mph, half of it at 78, all at 112', () => {
  assert.equal(rushAt(40 * MPH), 0);
  assert.ok(rushAt(60 * MPH) > .05 && rushAt(78 * MPH) > .4 && rushAt(78 * MPH) < .6 && rushAt(112 * MPH) > .99);
});
test('a streak lies still on the street until it is behind the car: it passes at the true speed', () => {
  const s = createRoadRush(), v = 100 * MPH, at = { x: 5, z: 0 }; let again = 0, asked = 0;
  stepRoadRush(s, at, WAY, () => 2);
  for (let i = 0; i < 300; i++) {
    const was = s.marks.map((m) => ({ ...m })), moved = new Set();
    at.z -= v / 60; stepRoadRush(s, at, WAY, () => { asked++; return 2; }, (k) => moved.add(k));
    s.marks.forEach((m, k) => { if (!moved.has(k)) assert.deepEqual(m, was[k]); else { again++; assert.ok(at.z - m.z > 25, 'it lies down again far ahead'); } });
  }
  assert.ok(again > 300 && asked === again, 'the height of the road is asked once for each');
});
test('they lie all round the car from the first frame, and after a jump to another place', () => {
  const s = createRoadRush();
  for (const at of [{ x: 0, z: 0 }, { x: 900, z: -400 }]) {
    stepRoadRush(s, at, WAY, () => 0);
    const near = s.marks.filter((m) => Math.abs(m.z - at.z) < 9).length, far = s.marks.filter((m) => at.z - m.z > 9).length;
    assert.ok(near > 40 && far > 60 && near + far === ROAD_RUSH.count, `${near} near, ${far} ahead`);
  }
});
