// The angel stakes' store (waterfront/angel): the record in this browser's storage and the bookings with the wallet.
// Every change reads the record fresh and writes it back under one lock (navigator.locks 'fog-city-angel', when the
// browser has it), so two tabs never live a game day twice, never stake past the limit and never pay an exit twice.
// Patterned on progress/shop.mjs: a pending entry is written before a booking, the wallet (taximeter.mjs) books an
// id once, and the next load finishes a job a reload cut in two (recover()). Pure apart from what is handed in: the
// storage (or null: the record lives for the session), the meter, the locks and a clock (epoch ms).
import { STORE_KEY, addBuzz, beginStake, bookingId, canBuzz, canStake, confirmStake, dropStake, exitPaid, nextNote, owed, readRecord, toDay } from './rules.mjs';

export const LOCK = 'fog-city-angel';
export const WALLET_KEY = 'fog-city-waterfront.wallet.v2';
/** A stake still pending this long (ms) after it began, with no line in the wallet, never reached it: it is dropped. */
export const GRACE_MS = 60_000;

/**
 * The portfolio. `storage`: localStorage or null; `meter`: the wallet (adjust(id, cents), read()); `locks`:
 * navigator.locks or null; `seed`: names a new record; `places`: deals.mjs placesOf(); `now()`: epoch ms.
 */
export function createPortfolio({ storage = null, meter, locks = null, seed = 1, places = [], now = () => Date.now() }) {
  let persistent = Boolean(storage);
  const readRaw = () => { try { return storage.getItem(STORE_KEY); } catch { return null; } };
  let rec = readRecord(persistent ? readRaw() : null, seed);
  // (lastText: the record as this tab last wrote or read it; lastRaw: the stored text a refresh last read)
  let lastText = null, lastRaw = null, version = 0;
  /** The record as stored now (another tab may have changed it); in a private window, the one in memory. */
  const load = () => (persistent ? readRecord(readRaw(), seed) : rec);
  function save(r) {
    const text = JSON.stringify(r);
    rec = r;
    if (text === lastText) return;
    lastText = text; version++;
    if (!persistent) return;
    // (storage full or gone: the record lives on in memory for the session)
    try { storage.setItem(STORE_KEY, text); } catch { persistent = false; }
  }

  // One change at a time in this tab, and under the lock across tabs.
  let busy = Promise.resolve();
  function run(fn) {
    const task = () => { const r = load(); const out = fn(r); save(r); return out; };
    const go = () => (locks?.request ? locks.request(LOCK, task) : task());
    const p = busy.then(go, go);
    busy = p.catch(() => {});
    return p;
  }

  // ---------------------------------------------------------------- the wallet
  // (read on every look of the open page: parsed again only when the stored text changed; never changed by a reader)
  let walletRaw, walletSaved = null;
  function savedWallet() {
    let raw = null;
    try { raw = storage?.getItem(WALLET_KEY) ?? null; } catch { raw = null; }
    if (raw !== walletRaw) {
      walletRaw = raw;
      try { walletSaved = JSON.parse(raw ?? 'null'); } catch { walletSaved = null; }
    }
    return walletSaved;
  }
  /** The balance now: the wallet as saved (another tab may have spent), else the meter's own. */
  function balance() {
    const saved = savedWallet();
    if (saved && Number.isSafeInteger(saved.cents)) return saved.cents;
    try { return meter.read().cents; } catch { return 0; }
  }
  function booked(id) {
    const saved = savedWallet();
    if (saved?.recent && Object.hasOwn(saved.recent, id)) return true;
    try { return Object.hasOwn(meter.read().recent ?? {}, id); } catch { return false; }
  }
  /** The cash a new stake may use: the balance less the stakes begun (in this tab or another) the wallet has not taken yet. */
  function available(r = rec) {
    let cash = balance();
    for (const p of r.pending) if (p.kind === 'stake' && !booked(p.id)) cash += p.cents;
    return cash;
  }

  // ---------------------------------------------------------------- pay
  const inFlight = new Set();
  /** Book every exit the record owes (read fresh). The wallet takes an id once, so asking twice pays once. */
  async function book() {
    const list = await run((r) => owed(r));
    const jobs = [];
    for (const p of list) {
      if (inFlight.has(p.id)) continue;
      inFlight.add(p.id);
      jobs.push(Promise.resolve()
        .then(() => meter.adjust(p.id, p.cents))
        .then(() => run((r) => (booked(p.id) ? exitPaid(r, p.id) : false)), () => false)
        .finally(() => inFlight.delete(p.id)));
    }
    return (await Promise.all(jobs)).filter(Boolean).length;
  }

  /** On load: finish a stake whose line the wallet has, drop one it never got, mark exits paid; then book what is owed. */
  async function recover() {
    const t = now();
    await run((r) => {
      for (const s of r.stakes.filter((x) => x.state === 'pending')) {
        const id = bookingId(s.id, 'stake');
        if (booked(id)) { confirmStake(r, s.id); continue; }
        // (a stake another tab began a moment ago is left to that tab)
        const p = r.pending.find((x) => x.id === id);
        if (!p || !(t - (p.at ?? 0) < GRACE_MS)) dropStake(r, s.id);
      }
      for (const p of owed(r)) if (booked(p.id)) exitPaid(r, p.id);
    });
    return book();
  }

  /**
   * Stake in deal `dealId`: resolves to { ok, reason (rules.mjs REASONS key), short, stake? }. The balance must cover
   * it (never into debt), at most MAX_STAKES open. The pending entry is written before the wallet is asked.
   */
  async function stake(dealId) {
    const begun = await run((r) => {
      const why = canStake(r, dealId, available(r));
      if (!why.ok) return why;
      const s = beginStake(r, dealId);
      if (!s) return { ok: false, reason: 'closed', short: 0 };
      const p = r.pending.find((x) => x.id === bookingId(dealId, 'stake'));
      if (p) p.at = now();
      return { ok: true, reason: null, short: 0, stake: { id: s.id, name: s.name, price: s.price, round: s.round, district: s.district } };
    });
    if (!begun.ok) return begun;
    const id = bookingId(dealId, 'stake');
    try { await meter.adjust(id, -begun.stake.price); }
    catch { await run((r) => dropStake(r, dealId)); return { ok: false, reason: 'failed', short: 0 }; }
    return run((r) => {
      if (!booked(id)) { dropStake(r, dealId); return { ok: false, reason: 'failed', short: 0 }; }
      confirmStake(r, dealId);
      return { ok: true, reason: null, short: 0, stake: begun.stake };
    });
  }

  return {
    recover,
    stake,
    book,
    balance,
    /** The cash a new stake may use now (cents): the balance less the stakes still on their way to the wallet. */
    available: () => available(rec),
    /** Live the game days up to `day` (a day number): [{ type: 'step' | 'exit' | 'fold', ... }]. Exits are booked after. */
    async toDay(day) {
      const said = await run((r) => toDay(r, day, places));
      if (said.some((x) => x.type === 'exit')) await book();
      return said;
    },
    /** Something the player did in `district`: buzz for the open stakes there ([{ type: 'buzz', ... }]). */
    buzz(district) {
      if (!canBuzz(rec, district)) return Promise.resolve([]);
      return run((r) => addBuzz(r, district));
    },
    /** The next headline note of the day, or null (at most two a game day). */
    note: () => run((r) => (r.day === null ? null : nextNote(r, r.day))),
    /** True once: the one time the player is told what this is. */
    teach: () => run((r) => { if (r.taught) return false; r.taught = true; return true; }),
    /** Read the record again (another tab may have changed it): no write, no lock; nothing to do when the text is the same. */
    refresh() {
      if (!persistent) return;
      const raw = readRaw();
      if (raw === lastText || raw === lastRaw) return;
      lastRaw = raw;
      const r = readRecord(raw, seed), text = JSON.stringify(r);
      rec = r;
      if (text !== lastText) { lastText = text; version++; }
    },
    /** The record as last read or written (the page and info() read it; never change it). */
    view: () => rec,
    /** Goes up when the record changed (the page draws itself again). */
    version: () => version,
    persistent: () => persistent,
  };
}
