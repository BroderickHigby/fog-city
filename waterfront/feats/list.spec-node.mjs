// The list itself: unique ids, short names and lines, XP within what the career pays, groups that hold it, and the
// judge knows every feat that counts toward a number.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FEATS, FEAT_BY_ID, GROUPS } from './list.mjs';
import { COUNTS } from './judge.mjs';
import { XP } from '../career/xp.mjs';

test('40 to 60 feats in 5 to 8 groups, every id unique and every group used', () => {
  assert.ok(FEATS.length >= 40 && FEATS.length <= 60, String(FEATS.length));
  assert.ok(GROUPS.length >= 5 && GROUPS.length <= 8);
  assert.equal(new Set(FEATS.map((f) => f.id)).size, FEATS.length);
  assert.equal(FEAT_BY_ID.size, FEATS.length);
  for (const g of GROUPS) assert.ok(FEATS.filter((f) => f.group === g.id).length >= 5, g.id);
  for (const f of FEATS) assert.ok(GROUPS.some((g) => g.id === f.group), f.id);
});

test('each feat has a short name, a one-line how and hint, and XP the career pays as named', () => {
  for (const f of FEATS) {
    assert.match(f.id, /^[a-z0-9]+(-[a-z0-9]+)*$/, f.id);
    assert.ok(f.name.length >= 4 && f.name.length <= 26, f.id + ' name: ' + f.name);
    assert.ok(f.how.length >= 10 && f.how.length <= 70 && !f.how.includes('\n'), f.id + ' how: ' + f.how.length);
    assert.ok(f.hint.length >= 10 && f.hint.length <= 100 && !f.hint.includes('\n'), f.id + ' hint: ' + f.hint.length);
    assert.ok(Number.isInteger(f.xp) && f.xp >= XP.feat.least && f.xp <= XP.feat.most, f.id + ' xp ' + f.xp);
    // (US spelling, and no feat about people)
    assert.doesNotMatch(f.name + ' ' + f.how + ' ' + f.hint, /kerb|colour|metre|centre|neighbour|pedestrian|homeless|crash into/i, f.id);
    // (a phone has no keys, and the menu shows them on a computer)
    assert.doesNotMatch(f.how + ' ' + f.hint, /\((?:[A-Z]|LB|RB|Space)\)|\bpress [A-Z]\b/, f.id + ' names a key');
  }
});

test('the harder feats pay more: two seconds of air over one, all hilltops over four, 50 fares over 10', () => {
  const xp = (id) => FEAT_BY_ID.get(id).xp;
  assert.ok(xp('air-2s') > xp('air-1s'));
  assert.ok(xp('hills-8') > xp('hills-4'));
  assert.ok(xp('cab-50') > xp('cab-10'));
  assert.ok(xp('st-clean-10') > xp('st-clean-3'));
  assert.ok(xp('city-medals-all') > xp('city-medals-5'));
  assert.ok(xp('flow-x5') > xp('flow-x3'));
  assert.ok(xp('lost-ten') > xp('lost-first'));
  assert.ok(xp('reg-both') > xp('reg-story'));
  assert.ok(xp('angel-10x') > xp('angel-exit'));
});

test('the around-town counts match the modules they count: seven coin viewers, four stakes at once, two cable car ways', async () => {
  const { RULES } = await import('./judge.mjs');
  const { VIEWERS } = await import('../viewers/places.mjs');
  const { LEGS } = await import('../gripman/goals.mjs');
  const { MAX_STAKES } = await import('../angel/rules.mjs');
  assert.equal(RULES.lookouts, VIEWERS.length);
  assert.equal(RULES.stakes, MAX_STAKES);
  assert.equal(FEAT_BY_ID.get('view-all').goal, VIEWERS.length);
  assert.deepEqual(Object.keys(LEGS).sort(), ['inbound', 'outbound']);
});

test('a feat with a goal has a unit and the judge counts it; the judge counts nothing that is not in the list', () => {
  for (const f of FEATS.filter((x) => x.goal !== undefined)) {
    assert.ok(typeof f.unit === 'string' && f.unit.length > 1, f.id);
    assert.ok(COUNTS[f.id] || f.id === 'sky-night-relics', f.id + ' has no count in the judge');
  }
  for (const id of Object.keys(COUNTS)) assert.ok(FEAT_BY_ID.has(id), id);
});
