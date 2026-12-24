import assert from 'node:assert/strict';
import test from 'node:test';
import { createCareer, parseRecord, freshRecord, STORE_KEY, LOG_MAX } from './record.mjs';

function fakeStorage(init = {}) {
  const map = new Map(Object.entries(init));
  return { map, writes: 0, getItem: (k) => map.get(k) ?? null, setItem(k, v) { this.writes++; map.set(k, String(v)); } };
}
const stored = (storage) => JSON.parse(storage.map.get(STORE_KEY));

test('a new career starts at nothing and keeps what it is given', () => {
  const storage = fakeStorage();
  const career = createCareer(storage);
  assert.deepEqual({ xp: career.get().xp, paid: career.get().paid, backPay: career.get().backPay, log: career.get().log }, { xp: 0, paid: 1, backPay: null, log: [] });
  assert.equal(career.persistent(), true);
  assert.equal(career.dirty(), false);
  assert.equal(storage.writes, 0, 'reading writes nothing');

  const line = career.take('fare', { mode: 'drive', metres: 900, cents: 2450 });
  assert.deepEqual(line, { kind: 'fare', xp: 96, label: 'Fare', detail: '0.6 mi' });
  assert.equal(career.get().xp, 96);
  assert.equal(career.get().by.fare, 96);
  assert.deepEqual(career.get().log, [{ k: 'fare', l: 'Fare', d: '0.6 mi', x: 96, n: 1 }]);
  assert.equal(career.dirty(), true);
  assert.equal(storage.writes, 0, 'an event is kept in memory until save()');
  assert.equal(career.save(), true);
  assert.equal(career.dirty(), false);
  assert.equal(stored(storage).xp, 96);

  const again = createCareer(storage);
  assert.deepEqual(again.get(), career.get(), 'the next visit reads the same record');
});

test('with no storage the career lives for the session', () => {
  const career = createCareer(null);
  assert.equal(career.persistent(), false);
  assert.equal(career.take('postcard', { id: 'pc-1' }).xp, 60);
  assert.equal(career.save(), false);
  assert.equal(career.get().xp, 60);
  assert.equal(createCareer().get().xp, 0);
});

test('a storage that fails never stops the game', () => {
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  const a = createCareer(blocked);
  assert.equal(a.persistent(), false);
  assert.equal(a.take('relic', { id: 'r1' }).xp, 120);
  assert.equal(a.save(), false);
  const full = { getItem: () => null, setItem() { throw new Error('full'); } };
  const b = createCareer(full);
  assert.equal(b.persistent(), true);
  b.take('relic', { id: 'r1' });
  assert.equal(b.save(), false);
  assert.equal(b.persistent(), false, 'after a failed write it stays in memory');
  assert.equal(b.get().xp, 120);
  assert.doesNotThrow(() => { b.setPaid(2); b.backPay({ xp: 10 }); });
});

test('a broken record starts fresh and never throws', () => {
  for (const text of ['not json', '', 'null', '[]', '42', '"x"', '{"v":2,"xp":500}', '{"xp":500}', '{"v":1,"xp":"lots"}', '{"v":1,"xp":-4}', '{"v":1,"xp":1e400}']) {
    const r = parseRecord(text);
    assert.deepEqual(r, freshRecord(), JSON.stringify(text));
  }
  assert.deepEqual(parseRecord(undefined), freshRecord());
  assert.equal(createCareer(fakeStorage({ [STORE_KEY]: '{{{' })).get().xp, 0);
});

test('a record is read field by field: what is sound is kept, the rest dropped', () => {
  const r = parseRecord(JSON.stringify({
    v: 1, xp: 5200.5, paid: 99, backPay: { xp: 300, at: 1765600000000 },
    by: { fare: 900, race: -3, ['x'.repeat(40)]: 5, street: 'many' },
    counts: { fares: 12, wins: -1, races: 2.5, hacked: 7 },
    medals: { 'jump-1': 3, 'jump-2': 9, 'jump-3': 'gold', '': 1 },
    postcards: { 'pc-1': 1, 'pc-2': true },
    relics: { r1: 1, r2: 0 },
    districts: { marina: 15, mission: 16, soma: 0, sunset: 3 },
    days: ['2026-12-13', 'yesterday', 7, '2026-12-14'],
    log: [{ k: 'fare', l: 'Fare', d: '900 m', x: 96, n: 1 }, { k: 'fare', l: 'Fare', x: 0 }, 'x', { k: 'street', l: 'New streets', d: null, x: 26, n: 2 }, { l: 'No kind', x: 5 }],
  }));
  assert.equal(r.xp, 0, 'XP is a whole number or nothing');
  assert.equal(r.paid, 30, 'no rank above the last');
  assert.deepEqual(r.backPay, { xp: 300, at: 1765600000000 });
  assert.deepEqual(r.by, { fare: 900 });
  assert.equal(r.counts.fares, 12);
  assert.equal(r.counts.wins, 0);
  assert.equal(r.counts.races, 0);
  assert.equal('hacked' in r.counts, false);
  assert.deepEqual(r.medals, { 'jump-1': 3 });
  assert.deepEqual(r.postcards, { 'pc-1': 1 });
  assert.deepEqual(r.relics, { r1: 1 });
  assert.deepEqual(r.districts, { marina: 15, sunset: 3 });
  assert.deepEqual(r.days, ['2026-12-13', '2026-12-14']);
  assert.deepEqual(r.log, [{ k: 'fare', l: 'Fare', d: '900 m', x: 96, n: 1 }, { k: 'street', l: 'New streets', d: null, x: 26, n: 2 }]);
  // (and a record this build wrote reads back as it was)
  const career = createCareer(fakeStorage());
  career.take('race', { won: true, how: 'line', position: 1, field: 8 });
  career.take('district', { district: 'marina', percent: 25 });
  career.take('daily', { day: '2026-12-13', streak: 1 });
  career.backPay({ xp: 0 });
  assert.deepEqual(parseRecord(JSON.stringify(career.get())), career.get());
});

test('the log keeps the last 30 lines; new streets in a row are one line', () => {
  const career = createCareer(null);
  for (let i = 0; i < 40; i++) career.take('gig', { id: 'g' + i, title: 'Gig ' + i, size: 'S' });
  assert.equal(career.get().log.length, LOG_MAX);
  assert.equal(career.get().log[0].d, 'Gig 10');
  assert.equal(career.get().log.at(-1).d, 'Gig 39');

  career.take('street', { id: 'c1', name: 'Lombard St', newName: true });
  career.take('street', { id: 'c2', name: 'Lombard St', newName: false });
  career.take('street', { id: 'c3', name: 'Chestnut St', newName: true });
  assert.deepEqual(career.get().log.at(-1), { k: 'street', l: 'New streets', d: 'Chestnut St', x: 46, n: 3 });
  assert.equal(career.get().log.length, LOG_MAX);
  career.take('fare', { mode: 'drive', metres: 400 });
  career.take('street', { id: 'c4', name: 'Bay St', newName: true });
  assert.deepEqual(career.get().log.slice(-3).map((l) => [l.k, l.n]), [['street', 3], ['fare', 1], ['street', 1]], 'a fare between them starts a new line');
  assert.equal(career.get().by.street, 66);
  assert.equal(career.get().counts.blocks, 4);
});

test('an event worth nothing adds no line and no XP', () => {
  const career = createCareer(null);
  assert.equal(career.take('race', { won: false, how: 'forfeit' }), null);
  assert.equal(career.take('postcard', { id: 'pc-1' }).xp, 60);
  assert.equal(career.take('postcard', { id: 'pc-1' }), null);
  assert.equal(career.take('flow', { points: 3 }), null);
  assert.equal(career.take('rank', { rank: 2 }), null);
  assert.equal(career.take('nonsense', {}), null);
  assert.equal(career.take('fare', null), null);
  assert.equal(career.get().xp, 60);
  assert.equal(career.get().log.length, 1);
});

test('back pay is given once, and what it counted pays nothing again', () => {
  const storage = fakeStorage();
  const career = createCareer(storage, { now: () => 1765600000000 });
  const pay = { xp: 2340, medals: { 'jump-1': 1, 'drift-beach': 3 }, postcards: ['pc-1', 'pc-2'], days: ['2026-12-10', '2026-12-12'], counts: { fares: 14, races: 3, wins: 1, runs: 6, dailies: 2, hacked: 9 } };
  assert.equal(career.backPay(pay), true);
  assert.equal(career.get().xp, 2340);
  assert.deepEqual(career.get().backPay, { xp: 2340, at: 1765600000000 });
  assert.deepEqual(career.get().log, [{ k: 'backpay', l: 'Back pay', d: 'your earlier driving', x: 2340, n: 1 }]);
  assert.deepEqual([career.get().counts.fares, career.get().counts.races, career.get().counts.wins, career.get().counts.runs, career.get().counts.dailies], [14, 3, 1, 6, 2]);
  assert.equal('hacked' in career.get().counts, false);
  assert.equal(stored(storage).backPay.xp, 2340, 'saved at once');

  assert.equal(career.backPay(pay), false, 'never twice');
  assert.equal(career.get().xp, 2340);
  assert.equal(createCareer(storage).backPay(pay), false, 'nor on the next visit');

  // (the same things, told again by their events)
  assert.equal(career.take('postcard', { id: 'pc-1' }), null);
  assert.equal(career.take('postcard', { id: 'pc-3' }).xp, 60);
  assert.equal(career.take('challenge', { id: 'drift-beach', medal: 'gold', isNew: false }).xp, 15, 'gold was in the back pay');
  assert.equal(career.take('challenge', { id: 'jump-1', medal: 'gold', isNew: true }).xp, 40 + 250 + 400, 'bronze was: silver and gold are new');
  assert.equal(career.take('daily', { day: '2026-12-12', streak: 1 }).xp, 100, 'a day in the back pay');
  assert.equal(career.take('daily', { day: '2026-12-13', streak: 2 }).xp, 425);
});

test('back pay of nothing still closes the door', () => {
  const career = createCareer(null);
  assert.equal(career.backPay({ xp: 0 }), true);
  assert.equal(career.get().log.length, 0, 'no line for nothing');
  assert.equal(career.get().backPay.xp, 0);
  assert.equal(career.backPay({ xp: 999 }), false);
  assert.equal(career.get().xp, 0);
  const other = createCareer(null);
  assert.equal(other.backPay(null), true);
  assert.equal(other.backPay(undefined), false);
});

test('a medal the driver already has is never lowered by back pay', () => {
  const career = createCareer(null);
  career.take('challenge', { id: 'jump-1', medal: 'gold', isNew: true });
  career.backPay({ xp: 10, medals: { 'jump-1': 1, 'jump-2': 2 } });
  assert.deepEqual(career.get().medals, { 'jump-1': 3, 'jump-2': 2 });
});

test('the rank paid only goes up, and is saved at once', () => {
  const storage = fakeStorage();
  const career = createCareer(storage);
  career.setPaid(4);
  assert.equal(career.get().paid, 4);
  assert.equal(stored(storage).paid, 4);
  career.setPaid(2);
  assert.equal(career.get().paid, 4);
  career.setPaid(500);
  assert.equal(career.get().paid, 30);
  career.setPaid(NaN);
  assert.equal(career.get().paid, 30);
  assert.equal(createCareer(storage).get().paid, 30);
});
