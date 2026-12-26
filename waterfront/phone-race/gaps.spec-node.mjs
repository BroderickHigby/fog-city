// How many seconds two cars are apart: node --test waterfront/phone-race/gaps.spec-node.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { FILES, readPhoneRace } from './data/read.mjs';
import { createForm, createTimetable, FORM, TIMETABLE } from './gaps.mjs';
import { courseOf } from './race.mjs';

const [pack, boundary, street, race] = FILES.map((name, i) => { const bytes = fs.readFileSync(new URL('./data/' + name, import.meta.url)); return i ? JSON.parse(bytes) : new Uint8Array(bytes); });
const data = readPhoneRace({ pack, boundary, street, race });

test('the timetable runs at full speed on a straight and slowly round a corner, on both ways', () => {
  for (const back of [false, true]) {
    const { route, start, finish } = courseOf(data, { back }), time = createTimetable(route), took = (a, b) => time(b) - time(a), at = (s) => (back ? data.route.length - s : s), straight = Math.abs(took(at(1000), at(1100))), corner = Math.abs(took(at(2600), at(2700)));
    for (let s = 5; s < route.length; s += 5) assert.ok(time(s) > time(s - 5), `metre ${s}`);
    assert.ok(Math.abs(straight - 100 / TIMETABLE.top) < .05, `100 m of the Embarcadero: ${straight.toFixed(2)} s`);
    assert.ok(corner > 1.6 * straight, `100 m round the first sharp corner: ${corner.toFixed(2)} s`);
    const mean = (finish - start) / took(start, finish); assert.ok(mean > 42 && mean < 49, `the whole race: ${took(start, finish).toFixed(1)} s, ${mean.toFixed(1)} m/s`);
  }
});

test('the seconds between two cars do not change when the one behind brakes for a corner', () => {
  // (the one in front leaves the corner at metre 2,640 a second before the other: 14 metres there, 45 on the straight after it)
  const { route } = courseOf(data), time = createTimetable(route), metre = (seconds) => { let s = 0; while (time(s) < seconds) s += .5; return s; };
  for (const s of [2500, 2630, 2645, 2660, 2750]) {
    const ahead = metre(time(s) + 1);
    assert.ok(Math.abs(time(ahead) - time(s) - 1) < .1);
    if (s === 2630) assert.ok(ahead - s < 22, `${ahead - s} m in the corner`);
    if (s === 2500) assert.ok(ahead - s > 30, `${ahead - s} m before it`);
  }
});

test('form: how a driver compares with the timetable, over many seconds', () => {
  const run = (form, share, seconds) => { for (let i = 0; i < seconds * 60; i++) form.step(share / 60, 1 / 60); return form.value; };
  assert.equal(createForm().value, 1, 'everybody begins as a good driver');
  assert.ok(Math.abs(run(createForm(), .7, 60) - .7) < .02);
  assert.ok(run(createForm(), 0, 3) > .75, 'one stop of three seconds changes little');
  assert.equal(run(createForm(), .1, 200), FORM.least); assert.equal(run(createForm(), 2, 200), FORM.most);
  assert.ok(run(createForm(), -5, 1) > .9, 'a car that rolls back has not gained time');
});
