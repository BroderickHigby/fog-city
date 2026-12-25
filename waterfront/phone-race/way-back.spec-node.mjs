// The way back, without a page: node --test waterfront/phone-race/way-back.spec-node.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { createPhoneRace, HZ } from './race.mjs';
import { FILES, readPhoneRace } from './data/read.mjs';
import { easyLine } from './easy-line.mjs';
import { backCourse, backFinish, turnedRoute, turnedRows } from './way-back.mjs';

const [pack, boundary, street, race] = FILES.map((name, i) => { const bytes = fs.readFileSync(new URL('./data/' + name, import.meta.url)); return i ? JSON.parse(bytes) : new Uint8Array(bytes); });
const data = readPhoneRace({ pack, boundary, street, race }), rows = JSON.parse(fs.readFileSync(new URL('./looks/parked.json', import.meta.url))).rows;
const line = easyLine(data.route, data.race.straight), back = turnedRoute(line), { length } = line, turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

test('the turned street is the same street: every place is where it was, seen from the other side', () => {
  assert.equal(back.length, length);
  for (let s = 5.5; s < length - 5; s += 7) { // (between two points of the line: at a point it has two directions)
    const there = line.at(s, 3), here = back.at(length - s, -3);
    assert.ok(Math.hypot(there.x - here.x, there.z - here.z) < .01, `metre ${s}`);
    assert.deepEqual(back.street(length - s), line.street(s));
  }
  for (const s of [301.5, 1501.5, 3301.5, 4301.5]) assert.ok(Math.abs(turn(line.at(s).heading, back.at(length - s).heading) - Math.PI) < 1e-6, `metre ${s} looks the other way`);
  const p = back.at(1234, 2), near = back.nearest(p.x, p.z);
  assert.ok(Math.abs(near.s - 1234) < .1 && Math.abs(near.dist - 2) < .05, 'a place finds its metre again');
});

test('it begins on Bay Street, behind the corners before the arch, and ends before the Ferry Building', () => {
  const { start, finish, gates } = backCourse(data.race, length), way = backFinish(data.race), at = back.at(finish);
  assert.equal(start, length - data.race.backStart); assert.equal(finish, length - data.race.back);
  // (it was right before three corners: everybody braked there three seconds after Go, and drove into one another)
  assert.ok([0, 150, 300, 450, 600].every((m) => turn(back.at(start - 32).heading, back.at(start + m).heading) < .1), 'a straight street from the last row on');
  assert.ok(gates.length > 4 && gates.every((s, i) => s > (gates[i - 1] ?? start) + 300 && s < finish - 100), gates.join());
  assert.ok(Math.hypot(way.x - at.x, way.z - at.z) < 2 && turn(way.heading, at.heading) < .1, 'the finish line lies across the road, and one drives toward it');
  const there = data.race.points[data.race.back / data.race.step];
  assert.deepEqual([way.left, way.right], [there[5], there[4]], 'left and right change sides');
  assert.ok(!rows.some((row) => row.from < data.race.back + 3 && row.to > data.race.back - 3), 'no parked car stands under the arch');
});

test('the rows of parked cars are the same cars on the other side', () => {
  const turned = turnedRows(rows, length), place = (way, row) => way.at((row.from + row.to) / 2 + .1 * row.side, row.side * 6);
  assert.equal(turned.length, rows.length);
  for (const [i, row] of rows.entries()) { const p = place(line, row), q = place(back, turned[i]); assert.ok(Math.hypot(p.x - q.x, p.z - q.z) < .1 && turned[i].to > turned[i].from, `row ${i}`); }
});

test('a race there, and a race back: it starts and ends once each, and the street\'s metre runs down', () => {
  const it = createPhoneRace(data, { seed: 1, cars: 6, parked: rows }), seen = [];
  assert.equal(it.back, false);
  it.grid(1, true);
  assert.equal(it.back, true); assert.equal(it.phase, 'grid');
  assert.ok(it.metre > data.race.backStart, `everyone waits behind the line: metre ${it.metre.toFixed(0)}`);
  it.start();
  let metre = it.metre, backs = 0;
  for (let i = 0; i < HZ * 260 && it.phase !== 'done'; i++) {
    it.step(it.autopilot());
    for (const e of it.events) { if (e.type === 'go' || e.type === 'finish') seen.push(e.type); if (e.type === 'back') backs++; }
    assert.ok(it.metre <= metre + 1e-6); metre = it.metre;
  }
  assert.deepEqual(seen, ['go', 'finish']); assert.equal(backs, 0, 'nobody had to be put back on the road');
  assert.ok(it.seconds > 75 && it.seconds < 200, `${it.seconds.toFixed(1)} s`); // (2.5 miles)
  assert.ok(Math.abs(it.metre - data.race.back) < 6, `it ends at metre ${it.metre.toFixed(0)}`);
  assert.ok(it.rivals.every((r) => r.d.progress.best > length - 900), 'the others are not far away');
  it.again();
  assert.equal(it.back, true, 'the same way again'); assert.equal(it.phase, 'count');
  it.again(false);
  assert.equal(it.back, false, 'and the other one'); assert.ok(it.metre < 60);
});
