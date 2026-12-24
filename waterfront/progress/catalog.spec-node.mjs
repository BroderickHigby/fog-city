// LC_ALL=C node --test waterfront/progress/catalog.spec-node.mjs
// The catalogue: unique ids, prices in range, every car id exists in the game's car tables, every
// home course exists in courses.mjs, every rival exists in the field.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PAINTS, HORNS, UPGRADES, CARS, CATALOG, KINDS, EARNED, itemOf, forSale, earnText, earnHow } from './catalog.mjs';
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

// (the shop's own paints and horns: the earned ones, never sold, have their own test below)
const SHOP_PAINTS = PAINTS.filter((p) => !p.earn), SHOP_HORNS = HORNS.filter((h) => !h.earn);

test('counts and prices in range', () => {
  assert.ok(SHOP_PAINTS.length >= 10 && SHOP_PAINTS.length <= 12);
  assert.ok(SHOP_HORNS.length >= 6 && SHOP_HORNS.length <= 8);
  assert.equal(UPGRADES.length, 3);
  assert.equal(CARS.length, 7);
  for (const p of SHOP_PAINTS) assert.ok(p.stock ? p.price === 0 : p.price >= 15000 && p.price <= 60000, p.id);
  for (const h of SHOP_HORNS) assert.ok(h.stock ? h.price === 0 : h.price >= 10000 && h.price <= 40000, h.id);
  for (const u of UPGRADES) assert.ok(u.price >= 80000 && u.price <= 250000, u.id);
  for (const c of CARS) assert.equal(c.price, null);
  assert.equal(itemOf('paint', 'taxi-yellow').stock, true);
  const dear = SHOP_PAINTS.filter((p) => p.finish !== 'solid');
  assert.ok(dear.length >= 2 && dear.length <= 3 && dear.every((p) => p.price >= Math.max(...SHOP_PAINTS.filter((q) => q.finish === 'solid').map((q) => q.price))));
});

test('earned items: never sold, one sound rule each, after the shop\'s own in their list', () => {
  const RULES = { rank: ['rank'], 'relic-set': ['set', 'name'], 'relic-all': ['count'], city: ['percent'] };
  assert.ok(EARNED.length >= 14 && EARNED.length <= 20, String(EARNED.length));
  assert.deepEqual(EARNED, [...PAINTS, ...HORNS].filter((it) => it.earn));
  const sale = new Set(forSale().map((it) => it.kind + ':' + it.id));
  for (const it of EARNED) {
    assert.equal(it.price, null, it.id);
    assert.ok(!it.stock && !sale.has(it.kind + ':' + it.id), it.id);
    assert.ok(it.kind === 'paint' || it.kind === 'horn', it.id); // (cosmetic only: no upgrade, no car is earned here)
    assert.ok(Object.isFrozen(it.earn) && Object.hasOwn(RULES, it.earn.by), it.id);
    assert.deepEqual(Object.keys(it.earn).sort(), ['by', ...RULES[it.earn.by]].sort(), it.id);
    assert.ok(earnText(it.earn).length <= 24 && earnText(it.earn) !== 'Earned', it.id);
    assert.ok(earnHow(it.earn) !== 'keep driving' && !/\.$/.test(earnHow(it.earn)), it.id);
  }
  for (const list of [PAINTS, HORNS]) {
    const first = list.findIndex((it) => it.earn);
    assert.ok(first > 0 && list.slice(first).every((it) => it.earn), list[0].kind + ': the earned items come last');
  }
  // (no two earned items for the same rule: one prize per rank, per set, per step)
  const rules = EARNED.map((it) => JSON.stringify(it.earn));
  assert.equal(new Set(rules).size, rules.length);
  assert.equal(earnText({ by: 'rank', rank: 6 }), 'Rank 6');
  assert.equal(earnText({ by: 'relic-set', set: 'dotcom', name: 'Dot-com' }), 'Dot-com relic set');
  assert.equal(earnText({ by: 'city', percent: 10 }), '10% of the city');
  assert.equal(earnText(null), 'Earned');
});

test('earned paints: a colour of their own, the catalog\'s finishes, a top only on two-tone', () => {
  const colours = new Set(PAINTS.map((p) => p.colour.toLowerCase()));
  assert.equal(colours.size, PAINTS.length, 'no two paints share a body colour');
  for (const p of PAINTS.filter((q) => q.earn)) {
    assert.match(p.colour, /^#[0-9a-f]{6}$/i, p.id);
    assert.ok(['solid', 'pearl', 'two-tone'].includes(p.finish), p.id);
    assert.equal(p.finish === 'two-tone', typeof p.top === 'string' && /^#[0-9a-f]{6}$/i.test(p.top), p.id);
  }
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
