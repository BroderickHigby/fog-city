// The angel stakes' store with the real wallet (taximeter.mjs) on a shared storage: a stake books its line once and
// never into debt, two tabs share one portfolio (one stake per deal, four in all, every exit paid once), a reload cut
// between a booking and its mark is finished on the next load, a private window and a full storage keep working.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createTaximeter } from '../taximeter.mjs';
import { LEN, placesOf } from './deals.mjs';
import { GRACE_MS, WALLET_KEY, createPortfolio } from './portfolio.mjs';
import { MAX_STAKES, STORE_KEY, beginStake, freshRecord, readRecord, toDay } from './rules.mjs';

const places = placesOf([]);
const DAY0 = 20_445;
function memoryStorage(seed = {}) {
  const m = new Map(Object.entries(seed));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, map: m };
}
/** navigator.locks for tabs that share it: one holder at a time for each name. */
function sharedLocks() {
  const chains = new Map();
  return { request(name, fn) { const p = (chains.get(name) ?? Promise.resolve()).then(() => fn()); chains.set(name, p.catch(() => {})); return p; } };
}
const fund = (storage, cents) => storage.setItem(WALLET_KEY, JSON.stringify({ cents, rides: 0, recent: {} }));
const wallet = (storage) => JSON.parse(storage.getItem(WALLET_KEY));
const lines = (storage, prefix = 'angel:') => Object.entries(wallet(storage).recent).filter(([id]) => id.startsWith(prefix));
/** A tab: its own wallet object and its own portfolio, on the shared storage and locks. */
function tab(storage, locks, { seed = 1, now = () => 1_000_000 } = {}) {
  const meter = createTaximeter(storage);
  return { meter, p: createPortfolio({ storage, meter, locks, seed, places, now }) };
}
async function opened(storage, locks, opts) {
  const t = tab(storage, locks, opts);
  await t.p.recover();
  await t.p.toDay(DAY0);
  return t;
}
const cheapest = (p) => [...p.view().deals].sort((a, b) => a.price - b.price)[0];

test('a stake books one negative line, counts once, and is refused without the cash or in debt', async () => {
  const storage = memoryStorage();
  fund(storage, 50_000);
  const { p } = await opened(storage, null);
  const deal = cheapest(p);
  const out = await p.stake(deal.id);
  assert.equal(out.ok, true);
  assert.deepEqual(lines(storage), [['angel:' + deal.id + ':stake', -deal.price]]);
  assert.equal(wallet(storage).cents, 50_000 - deal.price);
  assert.equal(p.view().totals.in, deal.price);
  assert.equal(p.view().stakes[0].state, 'open');
  assert.deepEqual(p.view().pending, []);
  // (the record in storage is the one in memory)
  assert.deepEqual(readRecord(storage.getItem(STORE_KEY), 5), p.view());
  assert.equal((await p.stake(deal.id)).reason, 'staked');
  // (no more than the balance; never into debt)
  fund(storage, 5_000);
  const dear = [...p.view().deals].sort((a, b) => b.price - a.price)[0];
  assert.deepEqual(await p.stake(dear.id), { ok: false, reason: 'money', short: dear.price - 5_000 });
  fund(storage, -20_000);
  assert.equal((await p.stake(cheapest(p).id)).reason, 'debt');
});

test('two tabs at once never stake past the cash: a stake on its way to the wallet counts against it', async () => {
  for (const seed of [3, 7, 19, 40]) {
    const storage = memoryStorage(), locks = sharedLocks();
    fund(storage, 10_000_000);
    const a = await opened(storage, locks, { seed });
    const b = await opened(storage, locks, { seed: seed + 100 });
    // (cash for the dearer of two deals, not for both)
    const [d1, d2] = [...a.p.view().deals].sort((x, y) => x.price - y.price).slice(-2);
    const cash = d2.price + Math.floor(d1.price / 2);
    fund(storage, cash);
    const both = await Promise.all([a.p.stake(d1.id), b.p.stake(d2.id)]);
    assert.equal(both.filter((x) => x.ok).length, 1, 'seed ' + seed + ': one of the two');
    assert.equal(both.find((x) => !x.ok).reason, 'money');
    assert.ok(wallet(storage).cents >= 0, 'never into debt');
    assert.equal(lines(storage).length, 1);
    // (once the line is in the wallet the cash left is what counts again)
    assert.equal(a.p.available(), wallet(storage).cents);
    assert.equal(b.p.available(), wallet(storage).cents);
  }
});

test('two tabs share one portfolio: one stake per deal, four at most in all, one line each', async () => {
  const storage = memoryStorage(), locks = sharedLocks();
  fund(storage, 10_000_000);
  const a = await opened(storage, locks, { seed: 11 });
  const b = await opened(storage, locks, { seed: 22 });
  assert.equal(b.p.view().key, a.p.view().key, 'the second tab reads the first tab\'s record');
  const first = a.p.view().deals[0];
  // (both tabs at once on the same deal)
  const both = await Promise.all([a.p.stake(first.id), b.p.stake(first.id)]);
  assert.equal(both.filter((x) => x.ok).length, 1);
  assert.equal(both.find((x) => !x.ok).reason, 'staked');
  assert.equal(lines(storage).length, 1);
  // (the stale tab stakes three more; the other tab cannot add a fifth)
  for (const d of b.p.view().deals.slice(0, 3)) assert.equal((await b.p.stake(d.id)).ok, true);
  const fifth = a.p.view().deals.find((d) => !b.p.view().stakes.some((s) => s.id === d.id));
  assert.equal((await a.p.stake(fifth.id)).reason, 'full');
  assert.equal(b.p.view().stakes.length, MAX_STAKES);
  assert.equal(lines(storage).length, MAX_STAKES);
  const staked = lines(storage).reduce((s, [, c]) => s - c, 0);
  // (both tabs live the days: each ending is said once, and each exit is in the wallet once)
  const said = [];
  for (let day = 1; day <= LEN.max; day++) {
    const [x, y] = await Promise.all([a.p.toDay(DAY0 + day), b.p.toDay(DAY0 + day)]);
    said.push(...x, ...y);
  }
  const ends = said.filter((x) => x.type === 'exit' || x.type === 'fold');
  assert.equal(ends.length, MAX_STAKES);
  assert.equal(new Set(ends.map((x) => x.deal)).size, MAX_STAKES);
  const exits = ends.filter((x) => x.type === 'exit');
  const paid = lines(storage).filter(([id]) => id.endsWith(':exit'));
  assert.deepEqual(paid.map(([id]) => id).sort(), exits.map((x) => x.id).sort());
  for (const x of exits) assert.equal(wallet(storage).recent[x.id], x.cents);
  const rec = readRecord(storage.getItem(STORE_KEY), 1);
  assert.equal(rec.totals.in, staked);
  assert.equal(rec.totals.out, exits.reduce((s, x) => s + x.cents, 0));
  assert.deepEqual(rec.pending, []);
  // (and again, from both: nothing more)
  await Promise.all([a.p.book(), b.p.book(), a.p.recover(), b.p.recover()]);
  assert.equal(lines(storage).filter(([id]) => id.endsWith(':exit')).length, exits.length);
});

test('a reload between the booking and its mark: the next load finishes the stake, or drops one the wallet never had', async () => {
  const storage = memoryStorage();
  fund(storage, 1_000_000);
  // (a record with two stakes begun and never confirmed; the wallet has the first one's line)
  const rec = freshRecord(3);
  toDay(rec, DAY0, places);
  const [d1, d2, d3] = rec.deals;
  beginStake(rec, d1.id); beginStake(rec, d2.id); beginStake(rec, d3.id);
  const now = 5_000_000;
  rec.pending.find((x) => x.deal === d1.id).at = now - 2 * GRACE_MS;
  rec.pending.find((x) => x.deal === d2.id).at = now - 2 * GRACE_MS;
  rec.pending.find((x) => x.deal === d3.id).at = now - 1_000; // (another tab began it a second ago)
  storage.setItem(STORE_KEY, JSON.stringify(rec));
  await createTaximeter(storage).adjust('angel:' + d1.id + ':stake', -d1.price);
  const { p } = tab(storage, null, { now: () => now });
  await p.recover();
  const v = p.view();
  assert.equal(v.stakes.find((s) => s.id === d1.id)?.state, 'open', 'booked: the stake is open');
  assert.ok(!v.stakes.some((s) => s.id === d2.id), 'never booked: dropped');
  assert.ok(v.deals.some((d) => d.id === d2.id), 'and the deal is back');
  assert.equal(v.stakes.find((s) => s.id === d3.id)?.state, 'pending', 'left to the tab that began it');
  assert.equal(v.totals.in, d1.price);
  assert.equal(lines(storage).length, 1);
});

test('an exit owed when the page closed is booked on the next load, once; one the wallet has already is only marked', async () => {
  const storage = memoryStorage();
  fund(storage, 0);
  const rec = freshRecord(4);
  toDay(rec, DAY0, places);
  rec.past = [
    { id: rec.key + '-90', n: 90, name: 'Kelp Labs', round: 'seed', district: 'mission', place: 'Mission', price: 40_000, fate: 'x2', cents: 80_000, day: DAY0, title: 'Kelp Labs is acquired', line: 'x', paid: false },
    { id: rec.key + '-91', n: 91, name: 'Fog Works', round: 'pre', district: 'mission', place: 'Mission', price: 20_000, fate: 'flat', cents: 20_000, day: DAY0, title: 'Fog Works sells at cost', line: 'y', paid: false },
  ];
  rec.pending = [
    { id: 'angel:' + rec.key + '-90:exit', kind: 'exit', deal: rec.key + '-90', cents: 80_000 },
    { id: 'angel:' + rec.key + '-91:exit', kind: 'exit', deal: rec.key + '-91', cents: 20_000 },
  ];
  storage.setItem(STORE_KEY, JSON.stringify(rec));
  await createTaximeter(storage).adjust('angel:' + rec.key + '-91:exit', 20_000);
  const { p } = tab(storage, null);
  await p.recover();
  assert.deepEqual(lines(storage).sort(), [['angel:' + rec.key + '-90:exit', 80_000], ['angel:' + rec.key + '-91:exit', 20_000]]);
  assert.equal(wallet(storage).cents, 100_000);
  assert.deepEqual(p.view().pending, []);
  assert.equal(p.view().totals.out, 100_000);
  assert.ok(p.view().past.every((x) => x.paid));
  await p.recover();
  await tab(storage, null).p.recover();
  assert.equal(wallet(storage).cents, 100_000, 'never twice');
});

test('a stale tab after the wallet forgot an exit\'s line (128 lines later) does not pay it again', async () => {
  const storage = memoryStorage(), locks = sharedLocks();
  fund(storage, 10_000_000);
  const a = await opened(storage, locks, { seed: 5 });
  const stale = await opened(storage, locks, { seed: 6 });
  // (stake until one of them pays: up to a few rounds of four)
  let exit = null;
  for (let round = 0; round < 10 && !exit; round++) {
    for (const d of a.p.view().deals.slice(0, MAX_STAKES - a.p.view().stakes.length)) await a.p.stake(d.id);
    for (let day = 1; day <= LEN.max && !exit; day++) exit = (await a.p.toDay(DAY0 + round * 10 + day)).find((x) => x.type === 'exit') ?? null;
    if (!exit) for (let day = LEN.max + 1; day <= 9; day++) await a.p.toDay(DAY0 + round * 10 + day);
  }
  assert.ok(exit, 'an exit');
  const meter = createTaximeter(storage);
  for (let i = 0; i < 200; i++) await meter.adjust('fare-' + i, 100);
  assert.ok(!Object.hasOwn(wallet(storage).recent, exit.id), 'the wallet forgot it');
  const before = wallet(storage).cents;
  await stale.p.book();
  await stale.p.recover();
  await stale.p.toDay(stale.p.view().day);
  assert.equal(wallet(storage).cents, before);
});

test('a private window (no storage) and a full storage: the portfolio works for the session', async () => {
  const meter = createTaximeter(null);
  await meter.adjust('race-win', 100_000);
  const p = createPortfolio({ storage: null, meter, places });
  await p.recover();
  await p.toDay(DAY0);
  assert.ok(p.view().deals.length >= 6);
  const d = cheapest(p);
  assert.equal((await p.stake(d.id)).ok, true);
  assert.equal(meter.read().cents, 100_000 - d.price);
  assert.equal(p.persistent(), false);
  const full = memoryStorage();
  fund(full, 100_000);
  full.setItem = () => { throw new Error('QuotaExceededError'); };
  const q = createPortfolio({ storage: full, meter: createTaximeter(full), places });
  await q.recover();
  await q.toDay(DAY0);
  assert.equal(q.persistent(), false);
  assert.ok(q.view().deals.length >= 6);
  const said = await q.toDay(DAY0 + 1);
  assert.ok(Array.isArray(said));
});

test('buzz and notes through the store: only where a stake is open, once a day; two notes a game day', async () => {
  const storage = memoryStorage();
  fund(storage, 10_000_000);
  const { p } = await opened(storage, null);
  assert.deepEqual(await p.buzz('south-of-market'), []);
  const d = p.view().deals[0];
  await p.stake(d.id);
  assert.equal((await p.buzz(d.district)).length, 1);
  assert.equal((await p.buzz(d.district)).length, 0);
  for (const x of p.view().deals.slice(0, 3)) await p.stake(x.id);
  let notes = 0;
  for (let day = 1; day <= LEN.max; day++) {
    await p.toDay(DAY0 + day);
    let n = 0;
    while (await p.note()) n++;
    assert.ok(n <= 2, 'day ' + day + ': ' + n);
    notes += n;
  }
  assert.ok(notes >= 2);
  assert.equal(await p.teach(), true);
  assert.equal(await p.teach(), false);
  const v = p.version();
  p.refresh();
  assert.equal(p.version(), v, 'nothing changed: the same version');
});
