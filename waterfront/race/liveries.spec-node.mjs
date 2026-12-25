import test from 'node:test';
import assert from 'node:assert/strict';
import { FIELD, PACK, OPENING_SLOT } from './field.mjs';
import { driverName, inkOn, LIVERIES, LIVERY_COUNT, liveryOf, PATTERNS, placesOf } from './liveries.mjs';

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const apart = (a, b) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]));
const all = [...FIELD, ...PACK];

test('every driver of the field has a livery, and no two share a number', () => {
  assert.equal(all.length, LIVERY_COUNT);
  for (const d of all) assert.ok(liveryOf('race:' + d.id), d.id);
  assert.equal(new Set(Object.values(LIVERIES).map((l) => l.number)).size, LIVERY_COUNT);
  for (const l of Object.values(LIVERIES)) assert.ok(l.number >= 1 && l.number <= 99 && PATTERNS.includes(l.pattern));
});

test('the second color stands out from the paint', () => {
  for (const d of all) assert.ok(apart(d.paint, liveryOf(d.id).ink) > 110, `${d.id} ${apart(d.paint, liveryOf(d.id).ink)}`);
});

test('the seven named rivals have seven patterns and clearly different paints, and nobody wears the player\'s orange', () => {
  assert.equal(new Set(FIELD.map((d) => liveryOf(d.id).pattern)).size, FIELD.length);
  for (const a of all) assert.ok(apart(a.paint, '#e8501c') > 70, a.id);
  for (const a of FIELD) {
    for (const b of FIELD) if (a !== b) assert.ok(apart(a.paint, b.paint) > 60, `${a.id} ${b.id} ${apart(a.paint, b.paint)}`);
  }
});

test('no two cars of the first three rows have the same model and nearly the same paint and pattern', () => {
  const front = all.slice(0, 12);
  for (const a of front) for (const b of front) if (a !== b && a.model === b.model) assert.ok(apart(a.paint, b.paint) > 60, `${a.id} ${b.id}`);
  assert.ok(OPENING_SLOT < front.length);
});

test('each race model has places for its number, inside the car', () => {
  for (const model of new Set(all.map((d) => d.model))) {
    const p = placesOf(model);
    assert.ok(p.door[2] > .2 && p.door[1] - p.door[2] > .35, model); // over the sill
    assert.ok(p.rear[2] >= .15 && Math.abs(p.rear[0]) + p.rear[2] < .95, model);
  }
});

test('the lists name a driver with the number of the car, in ink that can be read on the paint', () => {
  assert.equal(driverName('race:juno', 'Juno Reyes'), '77 Juno Reyes');
  assert.equal(driverName('someone', 'Someone'), 'Someone');
  assert.equal(inkOn('#ffffff'), '#101216');
  assert.equal(inkOn('#30333b'), '#ffffff');
});
