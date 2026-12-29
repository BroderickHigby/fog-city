// LC_ALL=C node --test waterfront/progress/shop.spec-node.mjs
// The shop: every canBuy reason; in debt nothing can be bought; a purchase never goes under $0; a
// double click, a reload between the booking and the grant, and two stores on one storage charge once.
import assert from 'node:assert/strict';
import test from 'node:test';
import { canBuy, createShop, shopClosed, nextPurchase, bookingId, WALLET_KEY } from './shop.mjs';
import { actionFor, nextLine, SHIFT_CENTS } from './shop-view.js';
import { createProgressStore, KEY } from './store.mjs';
import { itemOf, forSale, PAINTS, EARNED } from './catalog.mjs';
import { createTaximeter } from '../taximeter.mjs';
import { memoryStorage } from './test-helpers.mjs';

const quiet = () => {};
const owned = { paint: ['taxi-yellow'], horn: ['stock'], upgrade: [], car: ['taxi'] };
const blue = itemOf('paint', 'harbor-blue');
function world(cents) {
  const storage = memoryStorage({ [WALLET_KEY]: JSON.stringify({ cents, rides: 0, recent: {} }) });
  const meter = createTaximeter(storage, () => 'x');
  const store = createProgressStore(storage, { warn: quiet });
  return { storage, meter, store, shop: createShop({ store, meter, storage }) };
}

test('canBuy: owned, not for sale, debt, not enough money, yes', () => {
  assert.equal(canBuy(itemOf('paint', 'taxi-yellow'), 99999, owned).reason, 'owned');
  assert.equal(canBuy(itemOf('car', 'dax-spider'), 99999, owned).reason, 'not-for-sale');
  assert.equal(canBuy(null, 99999, owned).reason, 'not-for-sale');
  assert.equal(canBuy(blue, -100000, owned).reason, 'debt');
  const poor = canBuy(blue, 10000, owned);
  assert.equal(poor.reason, 'money'); assert.equal(poor.short, 5000);
  assert.deepEqual(canBuy(blue, 15000, owned), { ok: true, reason: null, short: 0 });
});

test('in debt the shop is closed for everything (the default); the owner switch closes only upgrades', () => {
  for (const it of forSale()) assert.equal(canBuy(it, -1, owned).reason, 'debt', it.id);
  assert.equal(shopClosed(-1), true);
  assert.equal(shopClosed(0), false);
  const s = { closedInDebt: 'upgrades' };
  assert.equal(shopClosed(-1, s), false);
  assert.equal(canBuy(itemOf('upgrade', 'brakes'), -1, owned, s).reason, 'debt');
  assert.equal(canBuy(blue, -1, owned, s).reason, 'money', 'a paint is still never bought below $0');
});

test('a new player with $0 sees the next purchase and its price', () => {
  const next = nextPurchase(forSale(), owned);
  assert.equal(next.id, 'foghorn');
  assert.equal(next.price, 10000);
  assert.equal(nextPurchase(PAINTS, owned).id, 'harbor-blue');
});

test('an earned item is never sold: not for sale with any balance, never the next purchase, no booking', async () => {
  for (const it of EARNED) assert.equal(canBuy(it, 1e9, owned).reason, 'not-for-sale', it.id);
  const rich = { paint: PAINTS.filter((p) => p.price > 0 || p.stock).map((p) => p.id), horn: ['stock'], upgrade: [], car: ['taxi'] };
  assert.equal(nextPurchase(PAINTS, rich), null, 'every shop paint owned: no earned paint is offered next');
  const w = world(1e7);
  const r = await w.shop.buy(EARNED[0].kind, EARNED[0].id);
  assert.equal(r.ok, false); assert.equal(r.reason, 'not-for-sale');
  assert.equal(w.meter.read().cents, 1e7);
  assert.ok(!w.store.owns(EARNED[0].kind, EARNED[0].id));
});

test('the garage\'s button for an earned item: what earns it until it is granted, then Use and In use', () => {
  const pearl = itemOf('paint', 'marine-layer-pearl'), data = { owned, settings: { closedInDebt: 'all' } };
  assert.deepEqual(actionFor(pearl, data, 1e9, 'taxi-yellow'), { label: 'Rank 6', enabled: false, kind: 'locked', reason: 'Not for sale: reach rank 6 in your career to earn it.' });
  assert.equal(actionFor(itemOf('horn', 'dial-up'), data, -500, 'stock').label, 'Dot-com relic set', 'in debt too: never "pay off the debt" for an earned item');
  const got = { ...data, owned: { ...owned, paint: [...owned.paint, pearl.id] } };
  assert.equal(actionFor(pearl, got, 0, 'taxi-yellow').label, 'Use');
  assert.equal(actionFor(pearl, got, 0, pearl.id).kind, 'using');
});

test('a purchase: one booking, then the grant; never under $0', async () => {
  const w = world(15000);
  const r = await w.shop.buy('paint', 'harbor-blue');
  assert.equal(r.ok, true);
  assert.equal(w.meter.read().cents, 0);
  assert.ok(w.store.owns('paint', 'harbor-blue'));
  const again = await w.shop.buy('paint', 'fog-grey');
  assert.equal(again.ok, false); assert.equal(again.reason, 'money');
  assert.equal(w.meter.read().cents, 0);
});

test('a double click charges once', async () => {
  const w = world(50000);
  const [a, b] = await Promise.all([w.shop.buy('paint', 'harbor-blue'), w.shop.buy('paint', 'harbor-blue')]);
  assert.equal([a, b].filter((r) => r.ok).length, 1);
  assert.equal([a, b].find((r) => !r.ok).reason, 'owned');
  assert.equal(w.meter.read().cents, 35000);
});

test('a reload between the booking and the grant: the next load grants, and does not charge again', async () => {
  const w = world(50000);
  // (the booking happened and the pending record was written, the grant did not)
  w.store.update((d) => { d.pending.push({ booking: bookingId(blue), kind: 'paint', id: 'harbor-blue', price: 15000 }); });
  await w.meter.adjust(bookingId(blue), -15000);
  const meter2 = createTaximeter(w.storage, () => 'y');
  const store2 = createProgressStore(w.storage, { warn: quiet });
  const shop2 = createShop({ store: store2, meter: meter2, storage: w.storage });
  assert.deepEqual(shop2.recover(), ['harbor-blue']);
  assert.ok(store2.owns('paint', 'harbor-blue'));
  assert.equal(meter2.read().cents, 35000);
  assert.equal((await shop2.buy('paint', 'harbor-blue')).reason, 'owned');
  // (a pending record whose booking never happened: nothing granted, nothing paid)
  store2.update((d) => { d.pending.push({ booking: 'shop:paint:fog-grey', kind: 'paint', id: 'fog-grey', price: 20000 }); });
  assert.deepEqual(shop2.recover(), []);
  assert.ok(!store2.owns('paint', 'fog-grey'));
  assert.equal(meter2.read().cents, 35000);
});

test('two stores (two tabs) on one storage charge once', async () => {
  const w = world(50000);
  const meterB = createTaximeter(w.storage, () => 'b');
  const storeB = createProgressStore(w.storage, { warn: quiet });
  const shopB = createShop({ store: storeB, meter: meterB, storage: w.storage });
  const a = await w.shop.buy('horn', 'foghorn');
  const b = await shopB.buy('horn', 'foghorn');
  assert.equal(a.ok, true); assert.equal(b.ok, false); assert.equal(b.reason, 'owned');
  assert.equal(JSON.parse(w.storage.getItem(WALLET_KEY)).cents, 40000);
  // (both tabs at once, each before the other has granted: the wallet books the fixed id once)
  const w2 = world(50000);
  const m2 = createTaximeter(w2.storage, () => 'c'), s2 = createProgressStore(w2.storage, { warn: quiet });
  const sh2 = createShop({ store: s2, meter: m2, storage: w2.storage });
  const [x, y] = await Promise.all([w2.shop.buy('horn', 'tugboat'), sh2.buy('horn', 'tugboat')]);
  assert.ok(x.ok || y.ok);
  assert.equal(JSON.parse(w2.storage.getItem(WALLET_KEY)).cents, 30000);
  assert.equal(JSON.parse(w2.storage.getItem(KEY)).owned.horn.filter((h) => h === 'tugboat').length, 1);
});

test('a failed booking grants nothing', async () => {
  const storage = memoryStorage({ [WALLET_KEY]: JSON.stringify({ cents: 50000, rides: 0, recent: {} }) });
  const store = createProgressStore(storage, { warn: quiet });
  const meter = { read: () => ({ cents: 50000, recent: {} }), adjust: async () => { throw new Error('locked'); } };
  const r = await createShop({ store, meter, storage }).buy('paint', 'harbor-blue');
  assert.equal(r.ok, false);
  assert.ok(!store.owns('paint', 'harbor-blue'));
  assert.equal(store.get().pending.length, 0);
});

test('the next purchase line counts the shifts to go at about $200 a shift', () => {
  // (the playthrough rewards crew, finding 4: the bots earn $100 to $320 in a 5-minute shift, an expert driver about $220)
  assert.equal(SHIFT_CENTS, 20000);
  const items = forSale().filter((it) => it.price > 0).sort((a, b) => a.price - b.price);
  const dear = items.find((it) => it.price > 3 * SHIFT_CENTS);
  const owned = {};
  for (const it of items) if (it.price < dear.price) (owned[it.kind] ??= []).push(it.id);
  const next = nextPurchase(forSale(), owned);
  assert.equal(next.price >= dear.price, true);
  const left = (shifts) => nextLine({ owned }, next.price - shifts * SHIFT_CENTS);
  assert.match(left(3), /to go \(about 3 shifts\)\.$/);
  assert.match(left(1), /to go \(about 1 shift\)\.$/);
  assert.match(nextLine({ owned }, next.price - SHIFT_CENTS - 1), /to go \(about 2 shifts\)\.$/);
  // (one sum on the line: the price stands on the item itself)
  assert.equal(left(1).match(/\$/g).length, 1, left(1));
});
