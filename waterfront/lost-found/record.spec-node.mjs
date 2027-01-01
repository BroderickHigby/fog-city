// The lost-and-found record: an item left after a paid fare, given back (paid once, across a reload) or kept for the
// shelf, the clock, a drop-off near the owner, and a broken or missing storage.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ITEM_IDS } from './items.mjs';
import { HOLD_TICKS, PAY_CENTS, XP } from './rules.mjs';
import { KEEP_BOOKED, STORE_KEY, createLostFound, freshRecord, readRecord } from './record.mjs';

function fakeStorage(seed = {}) {
  const m = new Map(Object.entries(seed));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m };
}
// (the owner's spot: always 900 m east of the drop-off)
const place = (drop) => ({ x: drop.x + 900, z: drop.z, street: 'Fillmore St', district: 'Pacific Heights', d: 900 });
const fare = (n, more = {}) => ({ tripId: 't' + n, mode: 'drive', cents: 2200, metres: 900, ...more });
const drop = { x: 0, z: 0 };
const atSpot = (c, speed = 0) => ({ clock: true, judge: true, foot: false, car: { x: c.x + 3, z: c.z, speed }, walker: null });
const away = { clock: true, judge: true, foot: false, car: { x: -5000, z: 0, speed: 12 }, walker: null };

/** Drive fares until one leaves an item; returns what it said. */
function untilLeft(lf, from = 1, opts = { drop, place }) {
  for (let n = from; n < from + 40; n++) {
    const said = lf.fare(fare(n), opts);
    const left = said.find((s) => s.type === 'left');
    if (left) return { n, left, said };
  }
  throw new Error('no item in 40 fares');
}

test('a new player: nothing on the first fare, an item by the third; a repeated fare event changes nothing', () => {
  const lf = createLostFound({ storage: fakeStorage(), seed: 99 });
  assert.deepEqual(lf.fare(fare(1), { drop, place }), []);
  assert.equal(lf.info().last.why, 'first fare');
  const { n, left } = untilLeft(lf, 2);
  assert.ok(n <= 3, 'by the third fare: ' + n);
  assert.equal(left.first, true);
  const c = lf.carried();
  assert.ok(ITEM_IDS.includes(c.item));
  assert.deepEqual([c.x, c.z, c.street, c.district, c.d], [900, 0, 'Fillmore St', 'Pacific Heights', 900]);
  assert.ok(c.cents >= PAY_CENTS.min && c.cents <= PAY_CENTS.max && c.left === c.total && c.total >= 300 * 60);
  assert.equal(c.trip, 't' + n);
  assert.ok(c.place.length > 3);
  // the same event again (a listener called twice): nothing new
  assert.deepEqual(lf.fare(fare(n), { drop, place }), []);
  assert.equal(lf.info().fares, n);
  // while it is carried, no rider leaves another
  for (let k = n + 1; k < n + 12; k++) assert.equal(lf.fare(fare(k), { drop: { x: 5000, z: 5000 }, place }).length, 0);
  assert.equal(lf.carried().n, c.n);
});

test('given back: the pay line is owed once, booked once, and a reload pays nothing twice and loses nothing owed', () => {
  const storage = fakeStorage();
  const lf = createLostFound({ storage, seed: 5 });
  untilLeft(lf);
  const c = lf.carried();
  assert.deepEqual(lf.step(10, away), []);
  assert.deepEqual(lf.step(HOLD_TICKS - 1, atSpot(c)), [], 'a stop takes half a second');
  const [end] = lf.step(1, atSpot(c));
  assert.equal(end.type, 'returned');
  assert.equal(end.how, 'car');
  assert.equal(end.first, true);
  assert.equal(end.xp, c.xpFirst);
  assert.ok(end.xp >= XP.first.min && end.xp <= XP.first.max);
  assert.equal(end.cents, c.cents);
  assert.match(end.id, new RegExp('^lost:' + c.item + '-' + c.n + '\\.[0-9a-z]+$'));
  assert.equal(lf.carried(), null);
  assert.deepEqual(lf.owed(), [{ id: end.id, cents: c.cents, item: c.item }]);
  lf.flush();
  // a reload before the wallet took it: still owed, once
  const again = createLostFound({ storage, seed: 777 });
  assert.deepEqual(again.owed().map((o) => o.id), [end.id]);
  assert.equal(again.booked(end.id), true);
  assert.equal(again.booked(end.id), false);
  assert.equal(again.totals().paid, c.cents);
  again.flush();
  const third = createLostFound({ storage, seed: 1 });
  assert.deepEqual(third.owed(), []);
  assert.equal(third.isBooked(end.id), true);
  assert.deepEqual(third.totals(), { returns: 1, keeps: 0, paid: c.cents, left: 1, fares: third.totals().fares, shelf: 0, of: 30, owed: 0 });
  // the shelf knows it was given back, and it is not on the shelf
  const slot = third.shelf().find((s) => s.id === c.item);
  assert.deepEqual([slot.returned, slot.kept], [1, 0]);
});

test('the same item a second time gives the smaller XP; serials only grow', () => {
  const lf = createLostFound({ storage: fakeStorage(), seed: 11 });
  const ids = new Set();
  let next = 1, firstXp = null, againXp = null;
  // (thirty-one items: the thirty-first is one given back before)
  for (let k = 0; k < 31; k++) {
    const { n } = untilLeft(lf, next);
    next = n + 1;
    const c = lf.carried();
    const [end] = lf.step(HOLD_TICKS, atSpot(c));
    assert.equal(end.type, 'returned');
    assert.equal(end.xp, k < 30 ? c.xpFirst : c.xpAgain, 'the first time each item goes back: the larger XP');
    const owed = lf.owed().at(-1);
    assert.ok(!ids.has(owed.id), 'a new line id each time');
    ids.add(owed.id);
    lf.booked(owed.id);
    if (k === 0) firstXp = c.xpFirst;
    if (k === 30) againXp = c.xpAgain;
  }
  assert.equal(lf.totals().returns, 31);
  assert.ok(againXp < firstXp);
  assert.equal(lf.info().serial, 31);
});

test('kept: the clock runs out (only while it runs) or the player keeps it; no line, a shelf slot', () => {
  const lf = createLostFound({ storage: fakeStorage(), seed: 3 });
  untilLeft(lf);
  const c = lf.carried();
  // a hold: the clock stands still
  assert.deepEqual(lf.step(c.total * 2, { ...away, clock: false, judge: false }), []);
  assert.equal(lf.carried().left, c.total);
  const [end] = lf.step(c.total, away);
  assert.deepEqual([end.type, end.why, end.first], ['kept', 'clock', true]);
  assert.deepEqual(lf.owed(), [], 'no pay line for a kept item');
  assert.equal(lf.shelf().find((s) => s.id === c.item).kept, 1);
  // the next one kept on purpose
  const { n } = untilLeft(lf, 50);
  const d = lf.carried();
  assert.ok(n > 50);
  const [chosen] = lf.keep();
  assert.deepEqual([chosen.type, chosen.why, chosen.c.item], ['kept', 'chosen', d.item]);
  assert.deepEqual(lf.keep(), [], 'nothing left to keep');
  assert.deepEqual(lf.totals().keeps, 2);
  assert.equal(lf.totals().shelf, 2);
  assert.equal(lf.log()[0].item, d.item, 'the log, newest first');
});

test('a fare that ends near the owner hands the item over, and that rider leaves nothing new', () => {
  const lf = createLostFound({ storage: fakeStorage(), seed: 8 });
  const { n } = untilLeft(lf);
  const c = lf.carried();
  // the next fare ends far away: nothing; the one after ends a block from the owner
  assert.deepEqual(lf.fare(fare(n + 1), { drop: { x: -3000, z: 0 }, place }), []);
  const said = lf.fare(fare(n + 2), { drop: { x: c.x + 120, z: c.z }, place });
  assert.deepEqual(said.map((s) => [s.type, s.how]), [['returned', 'drop']]);
  assert.equal(lf.carried(), null);
  assert.equal(lf.owed().length, 1);
  // a ride-along fare's drop-off counts as well
  const lf2 = createLostFound({ storage: fakeStorage(), seed: 8 });
  const r = untilLeft(lf2);
  const c2 = lf2.carried();
  assert.deepEqual(lf2.fare(fare(r.n + 1, { mode: 'ride_along' }), { drop: { x: c2.x, z: c2.z }, place }).map((s) => s.how), ['drop']);
});

test('no spot for the owner: no item, and the fare still counts toward the next', () => {
  const lf = createLostFound({ storage: fakeStorage(), seed: 4 });
  for (let n = 1; n <= 12; n++) assert.deepEqual(lf.fare(fare(n), { drop, place: () => null }), []);
  assert.equal(lf.info().left, 0);
  assert.ok(lf.info().dry >= 8, 'the dry run grew: ' + lf.info().dry);
  // a place that throws is no spot either
  assert.deepEqual(lf.fare(fare(13), { drop, place: () => { throw new Error('no streets'); } }), []);
  // with a spot again, the very next fare leaves one (it is long overdue)
  assert.equal(lf.fare(fare(14), { drop, place })[0]?.type, 'left');
});

test('the test hook: leave(drop, place, item) leaves that item now; never while one is carried', () => {
  const lf = createLostFound({ storage: fakeStorage(), seed: 21 });
  const [s] = lf.leave({ x: 10, z: 10 }, place, 'rubber-duck');
  assert.deepEqual([s.type, s.c.item, s.c.x], ['left', 'rubber-duck', 910]);
  assert.deepEqual(lf.leave({ x: 10, z: 10 }, place, 'trophy'), []);
  lf.keep();
  assert.equal(lf.leave(null, place).length, 0, 'no drop point: nothing');
  assert.equal(lf.leave({ x: 0, z: 0 }, place, 'not-a-thing')[0].type, 'left', 'an unknown item: the next from the deck');
});

test('a broken or strange record starts fresh and never throws; no storage, or one that throws, lives in memory', () => {
  const strange = [
    '{', 'null', '[]', '{"v":2}', JSON.stringify({ v: 1, key: 'BAD KEY' }),
    JSON.stringify({ v: 1, key: 'abc', fares: -4, serial: 'x', deck: { seen: ['nope', 'mug', 'mug'], last: 7 }, carried: { item: 'gun', x: 1, z: 2, n: 1 },
      owed: [{ id: 'gig:1', cents: 500, item: 'mug' }, { id: 'lost:mug-1.abc', cents: 1.5, item: 'mug' }, { id: 'lost:mug-2.abc', cents: 99999, item: 'mug' }],
      booked: [5, 'lost:mug-9.abc'], returned: { mug: -2, nope: 3 }, kept: { mug: 'a' }, log: [{ n: 1, item: 'nope' }] }),
  ];
  for (const raw of strange) {
    const lf = createLostFound({ storage: fakeStorage({ [STORE_KEY]: raw }), seed: 2 });
    assert.equal(lf.carried(), null, raw);
    assert.deepEqual(lf.owed(), []);
    assert.equal(lf.totals().returns, 0);
    assert.ok(lf.info().fares >= 0);
  }
  const r = readRecord(strange.at(-1), 2);
  assert.deepEqual(r.deck.seen, ['mug'], 'unknown and repeated ids dropped');
  assert.equal(r.serial, 9, 'a serial above every booked line: never reused');
  assert.deepEqual(r.returned, {});
  // a carried item with wild numbers is made safe
  const safe = readRecord({ v: 1, key: 'k1', serial: 3, carried: { n: 3, item: 'mug', x: 5, z: 6, left: 9e9, total: 9e9, cents: 1, xpFirst: 9999, xpAgain: -1, place: 'the moon', street: 4 } }, 1);
  assert.deepEqual([safe.carried.total, safe.carried.left, safe.carried.cents, safe.carried.xpFirst, safe.carried.xpAgain, safe.carried.street],
    [480 * 60, 480 * 60, PAY_CENTS.min, XP.first.max, XP.again.min, '']);
  assert.equal(typeof safe.carried.place, 'string');
  // no storage, and a storage that throws
  const memory = createLostFound({ storage: null, seed: 3 });
  untilLeft(memory);
  memory.flush();
  assert.ok(memory.carried());
  const throwing = createLostFound({ storage: { getItem() { throw new Error('denied'); }, setItem() { throw new Error('full'); } }, seed: 3 });
  untilLeft(throwing);
  throwing.flush();
  assert.ok(throwing.carried());
});

test('while the clock of a carried item stands still there is nothing to write', () => {
  const storage = fakeStorage(), played = createLostFound({ storage, seed: 12345 });
  untilLeft(played);
  played.flush();
  // (this one waits on its start menu: the item lies in the cab, and its clock does not run)
  const waits = createLostFound({ storage, seed: 1 });
  waits.step(600, { clock: false });
  assert.deepEqual([waits.carrying(), waits.dirty(), waits.ticked()], [true, false, false]);
  played.step(600, away);
  assert.deepEqual([played.dirty(), played.ticked()], [false, true]);
  played.flush();
  assert.equal(played.ticked(), false);
  played.keep();
  assert.equal(played.dirty(), true, 'the end of an item is written as before');
  played.flush();
  assert.equal(played.ticked(), false);
});

test('a carried item and its clock survive a reload; a fresh record draws a new key for its lines', () => {
  const storage = fakeStorage();
  const lf = createLostFound({ storage, seed: 12345 });
  untilLeft(lf);
  lf.step(600, away);
  const c = lf.carried();
  lf.flush();
  const back = createLostFound({ storage, seed: 1 });
  assert.deepEqual(back.carried(), c);
  assert.equal(back.info().key, (12345).toString(36));
  assert.notEqual(freshRecord(777).key, freshRecord(12345).key);
});

test('the booked list keeps its last lines', () => {
  const storage = fakeStorage();
  const lf = createLostFound({ storage, seed: 6 });
  let next = 1;
  for (let k = 0; k < 12; k++) {
    const { n } = untilLeft(lf, next); next = n + 1;
    const c = lf.carried();
    lf.step(HOLD_TICKS, atSpot(c));
    for (const o of lf.owed()) lf.booked(o.id);
  }
  lf.flush();
  const saved = JSON.parse(storage.map.get(STORE_KEY));
  assert.equal(saved.booked.length, 12);
  assert.ok(KEEP_BOOKED >= 128, 'more than the wallet itself remembers');
});
