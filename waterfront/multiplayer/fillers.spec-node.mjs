// The computer drivers of an online race: the same in every browser, on the street, behind the light, home in a fair time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRaceCity } from '../race/field-table.mjs';
import { gridSlots } from '../race/field.mjs';
import { CAR } from '../../src/sim/car.ts';
import { FILL, createFillers, withFillers } from './fillers.mjs';
import { capacity } from './protocol.mjs';

const { courses, ground } = await loadRaceCity();
const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('they fill a grid up to four cars, and stand on the slots nobody else has', () => {
  for (const taken of [[0], [0, 1], [2, 0, 1], [0, 1, 2, 3], [0, 1, 2, 3, 4, 5]]) {
    const list = createFillers({ raceId: 3, course: courses[0], taken });
    assert.equal(list.length, Math.max(0, FILL.cars - taken.length));
    const slots = gridSlots(courses[0], FILL.grid);
    for (const f of list) {
      const p = f.poseAt(-1000);
      assert.equal(p.speed, 0);
      assert.ok(taken.every((i) => near(p, slots[i]) > 3), 'clear of the people');
      assert.ok(f.slot >= FILL.slot && FILL.slot > capacity('OPEN1'));
      assert.match(f.name, /\(computer\)$/);
    }
    assert.equal(new Set(list.map((f) => f.name)).size, list.length);
  }
});

test('two browsers get the same cars; the next race is another one', () => {
  const make = (raceId) => createFillers({ raceId, course: courses[1], taken: [0] });
  const at = (list) => list.map((f) => [f.name, f.finishMs, f.poseAt(41_234, ground)]);
  assert.deepEqual(at(make(7)), at(make(7)));
  assert.notDeepEqual(at(make(7)), at(make(8)));
});

test('on every course they keep to the street, move without a jump, and finish', () => {
  for (const course of courses) {
    const list = createFillers({ raceId: 5, course, taken: [0] });
    for (const f of list) {
      let last = f.poseAt(0, ground), metre = f.metreAt(0);
      for (let ms = 100; ms < f.finishMs; ms += 100) {
        const p = f.poseAt(ms, ground), m = f.metreAt(ms), what = course.id + ' ' + f.name + ' at ' + Math.round(m) + ' m';
        assert.ok([p.x, p.y, p.z, p.heading, p.speed].every(Number.isFinite), what);
        assert.ok(m >= metre, what + ': backwards');
        assert.ok(near(p, last) < 6, what + ': jumps ' + near(p, last).toFixed(1) + ' m');
        const half = course.route.street(m).width / 2, mid = course.route.at(m);
        assert.ok(near(p, mid) <= half - CAR.halfWidth + 1.5, what + ': off the street');
        last = p; metre = m;
      }
      assert.ok(Math.abs(f.metreAt(f.finishMs) - course.finish) < 1);
      const mean = (course.finish - course.start) / (f.finishMs / 1000);
      assert.ok(mean > 10 && mean < 36, course.id + ' ' + f.name + ': ' + mean.toFixed(1) + ' m/s');
      assert.equal(f.poseAt(f.finishMs + 60_000), null, 'gone from the street afterwards');
    }
  }
});

test('the result: by time, with those who did not finish after them', () => {
  const rows = [{ i: 0, name: 'Ana', ms: 60_000, place: 1 }, { i: 1, name: 'Ben', ms: null, place: 2 }];
  const out = withFillers(rows, [{ slot: 100, name: 'A (computer)', finishMs: 70_000 }, { slot: 101, name: 'B (computer)', finishMs: 50_000 }]);
  assert.deepEqual(out.map((r) => [r.i, r.place]), [[101, 1], [0, 2], [100, 3], [1, 4]]);
  assert.deepEqual(withFillers(rows, []), rows);
});
