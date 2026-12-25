// The line the cars drive: node --test waterfront/phone-race/easy-line.spec-node.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { FILES, readPhoneRace } from './data/read.mjs';
import { EASE, bends, easyLine } from './easy-line.mjs';
import { speedFor } from './help.mjs';
import { courseOf } from './race.mjs';

const [pack, boundary, street, race] = FILES.map((name, i) => { const bytes = fs.readFileSync(new URL('./data/' + name, import.meta.url)); return i ? JSON.parse(bytes) : new Uint8Array(bytes); });
const data = readPhoneRace({ pack, boundary, street, race }), middle = data.route, line = easyLine(middle, race.straight), { start, finish } = courseOf(data);
const apart = (s) => { const a = middle.at(s), b = line.at(s); return Math.hypot(a.x - b.x, a.z - b.z); };

test('the car brakes for the six corners that a driver sees, and nowhere else', () => {
  const corners = bends(line).filter((c) => c.b > start && c.a < finish);
  assert.deepEqual(corners.map((c) => Math.round(c.a / 10) * 10), [2180, 2640, 2850, 4460, 4670, 4820]);
  const brakes = (route) => { let most = 0; for (let s = start; s < finish; s += 2) if (speedFor(route, s, 50) < 50 && !corners.some((c) => s > c.a - 125 && s < c.b + 16)) most++; return most; };
  assert.equal(brakes(line), 0);
  assert.ok(brakes(middle) > 100, 'the reason for the line');
});

test('it stays on the street: never more than half way to a curb, and in the middle at the start, at the line and in the corners', () => {
  let most = 0;
  for (let s = 0; s < finish; s += 3) {
    assert.ok(apart(s) < middle.street(s).width / 4, `${apart(s).toFixed(1)} m from the middle at ${s} m`);
    assert.ok(Math.abs(Math.abs(line.shift(s)) - apart(s)) < .6, `metre ${s}: ${line.shift(s).toFixed(2)} aside, ${apart(s).toFixed(2)} m away`);
    assert.ok(line.street(s).width / 2 <= middle.street(s).width / 2 - Math.abs(line.shift(s)) + .4, `the street is less wide there: metre ${s}`);
    most = Math.max(most, apart(s));
  }
  assert.ok(most > 2);
  for (const s of [start - 20, start, start + 10, finish - 5, finish, 2183, 2640, 2848, 4461, 4675]) assert.ok(apart(s) < .02, `${apart(s)} m at ${s} m`);
});

test('its metres are the street\'s, and a place on it is found again', () => {
  assert.equal(line.length, middle.length);
  assert.ok(line.path.xs.length < 300, `${line.path.xs.length} points`);
  for (let s = 30; s < finish; s += 37) for (const d of [-3, 0, 2]) {
    if (bends(middle).some((c) => s > c.a - 8 && s < c.b + 8)) continue;
    const p = line.at(s, d), q = line.nearest(p.x, p.z);
    assert.ok(Math.abs(q.s - s) < .3 && Math.abs(q.d - d) < .05, `${s} m, ${d}: found at ${q.s.toFixed(2)}, ${q.d.toFixed(2)}`);
  }
  assert.equal(race.straight.length, 1);
});
