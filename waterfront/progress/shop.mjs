// Progress S5: the shop rules (pure: the store, the meter and the storage are passed in).
//  - canBuy(item, balance, owned) says why not: owned already, not for sale, in debt, or not enough money.
//  - In debt the shop is closed (the owner's switch `closedInDebt`, store.mjs: 'all' by default,
//    or 'upgrades' to close only the upgrades). A purchase never takes the balance under $0.
//  - A purchase is one wallet booking, meter.adjust('shop:<item id>', -price), then the grant. The
//    booking id is fixed per item, so a second click, a reload between the booking and the grant, and
//    two tabs charge once: the taximeter books an id once, a pending record before the booking lets
//    the next load finish the grant, and the grant checks the booking.
//  - No refunds, no real money, no timers, no random boxes.
import { itemOf } from './catalog.mjs';

export const WALLET_KEY = 'fog-city-waterfront.wallet.v2';
export const SHOP_LOCK = 'fog-city-progress.shop';
export const bookingId = (item) => 'shop:' + item.kind + ':' + item.id;

/** The words the shop shows for a reason. */
export const REASONS = Object.freeze({
  owned: 'Owned',
  'not-for-sale': 'Won in a rematch',
  debt: 'Pay off the race debt first',
  money: 'Not enough money yet',
});

/**
 * May the player buy `item` with `balance` (cents, can be negative) and `owned` (the store's owned
 * lists)? Returns { ok, reason (REASONS key or null), short (cents still needed) }.
 */
export function canBuy(item, balance, owned, settings = { closedInDebt: 'all' }) {
  if (!item) return { ok: false, reason: 'not-for-sale', short: 0 };
  if (owned?.[item.kind]?.includes(item.id)) return { ok: false, reason: 'owned', short: 0 };
  if (!(item.price > 0)) return { ok: false, reason: 'not-for-sale', short: 0 };
  const closed = settings?.closedInDebt === 'upgrades' ? item.kind === 'upgrade' : true;
  if (balance < 0 && closed) return { ok: false, reason: 'debt', short: item.price - balance };
  if (balance < item.price) return { ok: false, reason: 'money', short: item.price - balance };
  return { ok: true, reason: null, short: 0 };
}

/** The shop is closed for everything (in debt with closedInDebt 'all'). */
export const shopClosed = (balance, settings = { closedInDebt: 'all' }) => balance < 0 && settings?.closedInDebt !== 'upgrades';

/** The cheapest item not owned yet and its price: what a new player sees as "next". */
export function nextPurchase(items, owned) {
  return items.filter((it) => it.price > 0 && !owned?.[it.kind]?.includes(it.id)).sort((a, b) => a.price - b.price)[0] ?? null;
}

/**
 * The shop. `store` (store.mjs), `meter` (taximeter: adjust(id, cents), read()), `storage` (the
 * wallet's own storage, read fresh before a purchase), `locks` (navigator.locks or null).
 */
export function createShop({ store, meter, storage = null, locks = null }) {
  /** The balance now: the wallet as saved (another tab may have spent), else the meter's own. */
  function balance() {
    try {
      const saved = JSON.parse(storage?.getItem(WALLET_KEY) ?? 'null');
      if (saved && Number.isSafeInteger(saved.cents)) return saved.cents;
    } catch { /* the meter's own */ }
    return meter.read().cents;
  }
  const booked = (id) => {
    try {
      const saved = JSON.parse(storage?.getItem(WALLET_KEY) ?? 'null');
      if (saved?.recent && Object.hasOwn(saved.recent, id)) return true;
    } catch { /* the meter's own */ }
    return Object.hasOwn(meter.read().recent ?? {}, id);
  };
  /** Finish the purchases a reload cut between the booking and the grant (on load). */
  function recover() {
    const done = [];
    store.update((d) => {
      d.pending = d.pending.filter((p) => {
        if (booked(p.booking)) {
          if (!d.owned[p.kind].includes(p.id)) { d.owned[p.kind].push(p.id); d.grants[p.kind + ':' + p.id] = 'shop'; done.push(p.id); }
          return false;
        }
        return false; // (the booking never happened: nothing was paid, nothing is granted)
      });
    });
    return done;
  }
  async function buyNow(item) {
    const d = store.reload();
    const why = canBuy(item, balance(), d.owned, d.settings);
    if (!why.ok) return { ok: false, reason: why.reason, short: why.short };
    const id = bookingId(item);
    // (the pending record first, so a reload between the booking and the grant still grants)
    store.update((s) => { if (!s.pending.some((p) => p.booking === id)) s.pending.push({ booking: id, kind: item.kind, id: item.id, price: item.price }); });
    try {
      await meter.adjust(id, -item.price);
    } catch (error) {
      store.update((s) => { s.pending = s.pending.filter((p) => p.booking !== id); });
      return { ok: false, reason: 'failed', error: String(error?.message ?? error) };
    }
    if (!booked(id)) {
      // (the wallet did not take the booking: nothing is granted)
      store.update((s) => { s.pending = s.pending.filter((p) => p.booking !== id); });
      return { ok: false, reason: 'failed' };
    }
    store.update((s) => {
      s.pending = s.pending.filter((p) => p.booking !== id);
      if (!s.owned[item.kind].includes(item.id)) { s.owned[item.kind].push(item.id); s.grants[item.kind + ':' + item.id] = 'shop'; }
    });
    return { ok: true, reason: null, item: item.id, balance: balance() };
  }
  let busy = Promise.resolve();
  return {
    balance,
    recover,
    /** Buy the item `kind`/`id`: resolves to { ok, reason, short }. Purchases run one at a time, across tabs too. */
    buy(kind, id) {
      const item = itemOf(kind, id);
      const run = () => (locks?.request ? locks.request(SHOP_LOCK, () => buyNow(item)) : buyNow(item));
      const p = busy.then(run, run);
      busy = p.catch(() => {});
      return p;
    },
  };
}
