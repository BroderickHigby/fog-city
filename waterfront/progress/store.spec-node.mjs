// LC_ALL=C node --test waterfront/progress/store.spec-node.mjs
// The progress store: the default, a round trip, the migration, corrupt data, unknown ids, a failed
// save, the merge of fog-city-unlocks.v1 and the idempotent grant.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createProgressStore, defaultProgress, validate, migrate, KEY, UNLOCKS_KEY, VERSION } from './store.mjs';
import { memoryStorage } from './test-helpers.mjs';

const quiet = () => {};

test('the default: the stock items owned and chosen, every rival at step 0, no balance', () => {
  const d = createProgressStore(memoryStorage(), { warn: quiet }).get();
  assert.deepEqual(d.owned.paint, ['taxi-yellow']);
  assert.deepEqual(d.owned.horn, ['stock']);
  assert.deepEqual(d.owned.upgrade, []);
  assert.deepEqual(d.owned.car, ['taxi', 'foschia-spider']);
  assert.deepEqual(d.chosen, { car: 'taxi', paint: 'taxi-yellow', horn: 'stock' });
  assert.equal(Object.keys(d.rivals).length, 7);
  assert.equal(d.version, VERSION);
  assert.ok(!('cents' in d) && !('balance' in d), 'the wallet stays in the taximeter');
});

test('a round trip through storage keeps grants, choices, rivals and settings', () => {
  const storage = memoryStorage();
  const a = createProgressStore(storage, { warn: quiet });
  assert.equal(a.grant('paint', 'harbor-blue', 'shop'), true);
  assert.equal(a.choose('paint', 'harbor-blue'), true);
  a.update((d) => { d.rivals.dax.beats = 2; d.rivals.dax.step = 1; });
  a.setSetting('closedInDebt', 'upgrades');
  const b = createProgressStore(storage, { warn: quiet }).get();
  assert.ok(b.owned.paint.includes('harbor-blue'));
  assert.equal(b.chosen.paint, 'harbor-blue');
  assert.equal(b.rivals.dax.beats, 2);
  assert.equal(b.settings.closedInDebt, 'upgrades');
  assert.equal(b.grants['paint:harbor-blue'], 'shop');
});

test('the migration: a v0 draft save moves to v1; a newer save gives the default', () => {
  const m = validate(migrate({ paints: ['taxi-yellow', 'fog-grey'], horns: ['foghorn'] }));
  assert.ok(m.owned.paint.includes('fog-grey') && m.owned.horn.includes('foghorn') && m.owned.horn.includes('stock'));
  assert.equal(m.version, VERSION);
  assert.equal(migrate({ version: 99, owned: {} }), null);
});

test('corrupt data: the clean default and one console warning; the game goes on', () => {
  const warnings = [];
  const s = createProgressStore(memoryStorage({ [KEY]: '{not json' }), { warn: (...a) => warnings.push(a) });
  assert.deepEqual(s.get().owned, defaultProgress().owned);
  s.reload(); s.reload();
  assert.equal(warnings.length, 1);
  for (const bad of ['null', '42', '"x"', '{"version":1,"owned":7}', '[]']) {
    const t = createProgressStore(memoryStorage({ [KEY]: bad }), { warn: quiet });
    assert.deepEqual(t.get().chosen, defaultProgress().chosen, bad);
  }
});

test('unknown ids and bad fields are dropped; chosen must be owned', () => {
  const raw = { version: 1, owned: { paint: ['taxi-yellow', 'neon-unicorn', 5, 'fog-grey'], horn: ['stock', 'air-raid'], upgrade: ['warp-drive', 'brakes'], car: ['taxi', 'batmobile'], district: ['mission'] },
    chosen: { car: 'batmobile', paint: 'midnight-black', horn: 'stock' }, rivals: { dax: { beats: -3, step: 9, rematch: 'maybe' }, ghost: { beats: 3 } }, settings: { closedInDebt: 'never', upgradesOnBoard: 'yes' } };
  const d = validate(raw);
  assert.deepEqual(d.owned.paint, ['taxi-yellow', 'fog-grey']);
  assert.deepEqual(d.owned.horn, ['stock']);
  assert.deepEqual(d.owned.upgrade, ['brakes']);
  assert.deepEqual(d.owned.car, ['taxi', 'foschia-spider']);
  assert.ok(!('district' in d.owned));
  assert.equal(d.chosen.car, 'taxi');
  assert.equal(d.chosen.paint, 'taxi-yellow');
  assert.deepEqual(d.rivals.dax, { beats: 0, step: 0, rematch: null, tries: 0 });
  assert.ok(!('ghost' in d.rivals));
  assert.deepEqual(d.settings, { closedInDebt: 'all', upgradesOnBoard: false });
});

test('a failed save (private mode) leaves the store playable in memory', () => {
  const s = createProgressStore(memoryStorage({}, { failWrites: true }), { warn: quiet });
  assert.equal(s.grant('horn', 'foghorn', 'shop'), true);
  assert.ok(s.owns('horn', 'foghorn'));
  assert.equal(s.choose('horn', 'foghorn'), true);
  assert.equal(s.get().chosen.horn, 'foghorn');
  assert.equal(s.available, false);
  const t = createProgressStore(null, { warn: quiet });
  assert.equal(t.grant('paint', 'fog-grey'), true);
  assert.ok(t.owns('paint', 'fog-grey'));
});

test('fog-city-unlocks.v1 merges on load (several shapes; unknown and empty are normal)', () => {
  for (const text of [
    JSON.stringify({ version: 1, unlocks: [{ kind: 'paint', id: 'sunset-orange', source: 'streak' }, { kind: 'paint', id: 'unknown' }, { kind: 'district', id: 'mission' }] }),
    JSON.stringify([{ kind: 'paint', id: 'sunset-orange', source: 'album' }]),
    JSON.stringify({ v: 1, list: [{ kind: 'paint', id: 'sunset-orange', source: 'streak' }] }),
  ]) {
    const s = createProgressStore(memoryStorage({ [UNLOCKS_KEY]: text }), { warn: quiet });
    assert.ok(s.owns('paint', 'sunset-orange'), text);
    assert.ok(!s.get().owned.paint.includes('unknown'));
  }
  for (const text of [undefined, '', '[]', 'garbage', '{"version":1}']) {
    const s = createProgressStore(memoryStorage(text === undefined ? {} : { [UNLOCKS_KEY]: text }), { warn: quiet });
    assert.deepEqual(s.get().owned, defaultProgress().owned);
  }
});

test('the grant is idempotent: one item once, the first source kept', () => {
  const storage = memoryStorage();
  const s = createProgressStore(storage, { warn: quiet });
  assert.equal(s.grant('car', 'dax-spider', 'rival'), true);
  assert.equal(s.grant('car', 'dax-spider', 'rival'), false);
  assert.equal(s.grant('car', 'dax-spider', 'album'), false);
  assert.equal(s.get().owned.car.filter((c) => c === 'dax-spider').length, 1);
  assert.equal(s.get().grants['car:dax-spider'], 'rival');
  assert.equal(s.grant('paint', 'not-a-paint'), false);
  assert.equal(s.grant('district', 'mission'), false);
});
