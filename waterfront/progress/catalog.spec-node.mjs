// LC_ALL=C node --test waterfront/progress/catalog.spec-node.mjs
// The catalogue: unique ids, prices in range, every car id exists in the game's car tables, every
// home course exists in courses.mjs, every rival exists in the field.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PAINTS, HORNS, UPGRADES, CARS, CATALOG, KINDS, itemOf } from './catalog.mjs';
import { STORIES, RIVAL_IDS } from './rivals-story.mjs';
import { HORN_SOUNDS, hornSamples } from './horns.mjs';
import { COURSES } from '../race/courses.mjs';
import { FIELD } from '../race/field.mjs';
import { streetVehicles, sportsVehicles } from '../street-vehicles.mjs';

test('unique ids in each kind; names and one-line descriptions; no all-caps text', () => {
  for (const k of KINDS) {
    const ids = CATALOG[k].map((it) => it.id);
    assert.equal(new Set(ids).size, ids.length, k);
    for (const it of CATALOG[k]) {
      assert.ok(it.name && it.about && !it.about.includes('\n'), it.id);
      assert.ok(!/\b[A-Z]{3,}\b/.test((it.name + ' ' + it.about).replace(/\bSUV\b/g, '')), it.id); // (an acronym is not shouting)
    }
  }
});

test('counts and prices in range', () => {
  assert.ok(PAINTS.length >= 10 && PAINTS.length <= 12);
  assert.ok(HORNS.length >= 6 && HORNS.length <= 8);
  assert.equal(UPGRADES.length, 3);
  assert.equal(CARS.length, 7);
  for (const p of PAINTS) assert.ok(p.stock ? p.price === 0 : p.price >= 15000 && p.price <= 60000, p.id);
  for (const h of HORNS) assert.ok(h.stock ? h.price === 0 : h.price >= 10000 && h.price <= 40000, h.id);
  for (const u of UPGRADES) assert.ok(u.price >= 80000 && u.price <= 250000, u.id);
  for (const c of CARS) assert.equal(c.price, null);
  assert.equal(itemOf('paint', 'taxi-yellow').stock, true);
  const dear = PAINTS.filter((p) => p.finish !== 'solid');
  assert.ok(dear.length >= 2 && dear.length <= 3 && dear.every((p) => p.price >= Math.max(...PAINTS.filter((q) => q.finish === 'solid').map((q) => q.price))));
});

test('every horn but the stock one is drawn by synthesis', () => {
  for (const h of HORNS) {
    assert.ok(HORN_SOUNDS[h.id], h.id);
    const s = hornSamples(h.id, 8000);
    assert.ok(s.samples.length > 1000 && s.seconds <= 1.6, h.id);
    assert.ok(Math.max(...s.samples.map(Math.abs)) <= .9 + 1e-6);
  }
});

test('every car exists in the game, in its rival\'s paint; every home course exists', () => {
  const models = new Set([...streetVehicles.map((m) => m.id), ...sportsVehicles.map((m) => m.id), 'taxi-sedan']);
  const courses = new Set(COURSES.map((c) => c.id));
  assert.deepEqual(RIVAL_IDS, FIELD.map((f) => f.id));
  for (const c of CARS) {
    const rival = FIELD.find((f) => f.id === c.rival);
    assert.ok(rival, c.id);
    assert.ok(models.has(c.model), c.model);
    assert.equal(c.model, rival.model);
    assert.equal(c.paint, rival.paint);
    assert.equal(STORIES[c.rival].car, c.id);
  }
  for (const id of RIVAL_IDS) assert.ok(courses.has(STORIES[id].home), id);
  assert.equal(STORIES.dax.home, courses.has('hills') ? 'hills' : 'ggp');
});
