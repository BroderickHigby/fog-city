import test from 'node:test';
import assert from 'node:assert/strict';
import { placeNames, shortName } from './map-names.mjs';

const view = { w: 384, h: 248, scale: 1.12, cx: 192, cy: 173 }, measure = (text) => text.length * 12;
const road = (name, points, width = 12) => ({ kind: 'road', name, width, points });
const roads = [road('Fillmore St', [[0, 300], [0, -300]], 20), road('Chestnut St', [[-300, -60], [300, -60]], 18), road('Lombard St', [[-300, -120], [300, -120]], 24),
  road('Toledo Way', [[20, 20], [44, 20]], 6), { ...road('US-101', [[-300, -30], [300, -30]], 30), highway: true }];
const at = (car, more = {}) => placeNames({ roads, car, view, skip: 'Fillmore St', size: 22, measure, ...more });

test('the main streets near the car: not its own street, a short alley or a freeway', () => {
  assert.deepEqual(at({ x: 0, z: 0, heading: 0 }).map((n) => n.text), ['Lombard', 'Chestnut']);
});
test('names stay on the map, off the car and off each other, for any heading', () => {
  for (let heading = 0; heading < 6.3; heading += .2) {
    const names = at({ x: 0, z: 0, heading }), boxes = names.map((n) => ({ x0: n.px - measure(n.text) / 2, x1: n.px + measure(n.text) / 2, y0: n.py - 11, y1: n.py + 11 }));
    for (const [i, b] of boxes.entries()) {
      assert.ok(b.x0 >= 0 && b.x1 <= view.w && b.y0 >= 0 && b.y1 <= view.h, 'inside');
      assert.ok(!boxes.slice(i + 1).some((c) => b.x0 < c.x1 && b.x1 > c.x0 && b.y0 < c.y1 && b.y1 > c.y0), 'apart');
    }
  }
});
test('a name stays at its place on the street while the car drives on', () => {
  let before = at({ x: 0, z: 0, heading: 0 });
  for (let z = -2; z > -40; z -= 2) {
    const now = at({ x: 0, z, heading: 0 }, { before });
    for (const n of now) { const b = before.find((o) => o.name === n.name); if (b) assert.ok(Math.hypot(n.x - b.x, n.z - b.z) < 13, n.name); }
    before = now;
  }
});
test('short names, but 3rd St and 3rd Ave stay apart', () => {
  assert.equal(shortName('Fillmore St'), 'Fillmore');
  assert.equal(shortName('3rd St'), '3rd St');
  assert.equal(shortName('John F Kennedy Dr'), 'John F Kennedy Dr');
});
test('a lane without a name gets no name on the map', () => {
  const lane = road('Unnamed 64', [[-300, -90], [300, -90]], 30);
  assert.deepEqual(placeNames({ roads: [...roads, lane], car: { x: 0, z: 0, heading: 0 }, view, skip: 'Fillmore St', size: 22, measure }).map((n) => n.text), ['Lombard', 'Chestnut']);
});
test('no name stands beneath a button on the map', () => {
  const car = { x: 0, z: 0, heading: 0 }, first = placeNames({ roads, car, view, skip: 'Fillmore St', size: 22, measure });
  assert.ok(first.length > 1);
  for (const { px, py } of first) { // (a button right where a name stood)
    const button = { x0: px - 40, x1: px + 40, y0: py - 15, y1: py + 15 };
    for (const n of placeNames({ roads, car, view: { ...view, keep: [button] }, skip: 'Fillmore St', size: 22, measure })) {
      const half = measure(n.text) / 2;
      assert.ok(n.px + half <= button.x0 || n.px - half >= button.x1 || n.py + 11 <= button.y0 || n.py - 11 >= button.y1, n.text);
    }
  }
});
