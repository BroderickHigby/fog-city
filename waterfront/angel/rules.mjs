// The angel stakes' rules (waterfront/angel): the record 'fog-city-angel.v1', the deal flow day by day, a stake from
// the click to its end, buzz, and the notes a day may tell. Pure: no DOM, no clock (the caller passes the game day,
// a day number: days.mjs), no Math.random (deals.mjs hashes the record's key), no storage (portfolio.mjs reads and
// writes the record, under a lock, and books the money).
//
// A game day, in order: every open stake ages a day and tells the headlines that are due (its ending on its last
// day: the pay owed, or a fold); deals past their last day close; two or three new deals come, so 6 to 10 are open.
// A player away for a week lives at most CATCH_UP days at once: every stake ends, the deal flow starts again.
// A clock that went back a day or two waits for the day it had; one that went back further is believed.
import { money } from '../loops/ui.js';
import { BUZZ_MAX, FATES, HEADLINE_BEATS, LEN, PRICE_RANGE, ROUNDS, buzzStep, hash32, headline, makeDeal, multText, noAvoid, payout, randOf, seeded, storyOf, xpOf } from './deals.mjs';

export const STORE_KEY = 'fog-city-angel.v1';
/** The most stakes open at a time. */
export const MAX_STAKES = 4;
/** Open deals: at least `min`, at most `max`; `start` on the first day; `daily` new ones a day. */
export const DEALS = Object.freeze({ min: 6, start: 8, max: 10, daily: Object.freeze([2, 3]) });
/** Ended stakes kept for the page; headlines kept for the notes; notes told in a game day. */
export const PAST = 12, NEWS = 6, NOTES_A_DAY = 2;
/** At most this many game days are lived at once; a clock this many days back waits. */
export const CATCH_UP = 8, BACK_DAYS = 2;
/** The last deals made, whose names and pitches a new deal does not take. */
const RECENT = 16;
/** The wallet line of a stake ('stake') or an exit ('exit'): the same id in every tab, so the meter books it once. */
export const bookingId = (deal, kind) => 'angel:' + deal + ':' + kind;

/** Why a stake cannot be made now, as the page says it. */
export const REASONS = Object.freeze({
  closed: 'This round has closed',
  staked: 'Staked',
  full: 'Four stakes are open',
  debt: 'Pay off the race debt first',
  money: 'Not enough cash yet',
  failed: 'The stake did not go through',
});

const int = (v, d = 0) => (Number.isSafeInteger(v) ? v : d);
const nat = (v, d = 0) => (Number.isSafeInteger(v) && v >= 0 ? v : d);
const text = (v, most = 120) => (typeof v === 'string' && v.trim() ? v.slice(0, most) : null);

// ---------------------------------------------------------------- the record
/** A new player's record. `seed` names this record's deals for ever ('<key>-<n>'), and so its wallet lines. */
export function freshRecord(seed = 1) {
  const s = (Math.floor(Math.abs(Number(seed) || 1)) >>> 0) || 1;
  return {
    v: 1, key: s.toString(36), day: null, serial: 0, deals: [], stakes: [], past: [], pending: [], news: [],
    noted: { day: null, n: 0 }, totals: { in: 0, out: 0, stakes: 0, exits: 0, folds: 0, best: null }, seen: 0, recent: [], taught: false,
  };
}

const DEAL_ID = /^[0-9a-z]{1,13}-\d{1,9}$/;
/** A deal as the record keeps it, checked field by field; null when it cannot be trusted. */
function cleanDeal(d) {
  if (!d || typeof d !== 'object' || typeof d.id !== 'string' || !DEAL_ID.test(d.id) || !Number.isSafeInteger(d.n) || d.n < 1) return null;
  if (!ROUNDS[d.round] || !FATES[d.fate] || !Number.isSafeInteger(d.price) || d.price < PRICE_RANGE[0] || d.price > PRICE_RANGE[1]) return null;
  const name = text(d.name, 40), pitch = text(d.pitch), district = text(d.district, 60);
  if (!name || !pitch || !district) return null;
  const mult = Number.isFinite(d.mult) && d.mult >= 0 && d.mult <= 10 ? d.mult : (FATES[d.fate].mult ?? 0.2);
  return {
    id: d.id, n: d.n, name, head: text(d.head, 40) ?? '', tail: text(d.tail, 40) ?? '', pitch, round: d.round, district,
    place: text(d.place, 60) ?? district, short: text(d.short, 60) ?? text(d.place, 60) ?? district, price: d.price,
    opened: int(d.opened), closes: int(d.closes), fate: d.fate, mult, len: Math.max(LEN.min, Math.min(LEN.max, nat(d.len, LEN.min))),
  };
}
function cleanStep(x) {
  if (!x || typeof x !== 'object' || !Number.isSafeInteger(x.day) || x.day < 1 || x.day > LEN.max) return null;
  const title = text(x.title, 80), line = text(x.line, 120);
  if (!title || !line) return null;
  return { day: x.day, beat: HEADLINE_BEATS.includes(x.beat) ? x.beat : 'flat', h: nat(x.h), title, line, mark: Number.isFinite(x.mark) ? Math.max(0, Math.min(10, x.mark)) : 1 };
}
/** A stake, checked: its story is made again from the deal when it is broken (the money stays in). */
function cleanStake(s) {
  const deal = cleanDeal(s);
  if (!deal) return null;
  let steps = Array.isArray(s.steps) ? s.steps.map(cleanStep) : null;
  if (!steps || !steps.length || steps.some((x) => !x) || steps[steps.length - 1].day !== deal.len) steps = storyOf(deal);
  return {
    ...deal, staked: int(s.staked), age: Math.min(LEN.max + 1, nat(s.age)), told: Math.min(steps.length, nat(s.told)), steps,
    buzz: Math.min(BUZZ_MAX, nat(s.buzz)), buzzDay: Number.isSafeInteger(s.buzzDay) ? s.buzzDay : null, buzzTold: Math.min(BUZZ_MAX, nat(s.buzzTold)),
    state: s.state === 'open' ? 'open' : 'pending',
  };
}
function cleanPast(p) {
  if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !DEAL_ID.test(p.id) || !ROUNDS[p.round] || !FATES[p.fate]) return null;
  const name = text(p.name, 40);
  if (!name || !Number.isSafeInteger(p.price) || p.price <= 0 || !Number.isSafeInteger(p.cents) || p.cents < 0) return null;
  return { id: p.id, n: nat(p.n), name, round: p.round, district: text(p.district, 60) ?? '', place: text(p.place, 60) ?? '', price: p.price, fate: p.fate,
    cents: p.cents, day: int(p.day), title: text(p.title, 80) ?? name, line: text(p.line) ?? '', paid: p.paid === true || p.cents === 0 };
}
function cleanPending(p) {
  if (!p || typeof p !== 'object' || typeof p.id !== 'string' || !p.id.startsWith('angel:') || (p.kind !== 'stake' && p.kind !== 'exit')) return null;
  if (typeof p.deal !== 'string' || !DEAL_ID.test(p.deal) || p.id !== bookingId(p.deal, p.kind) || !Number.isSafeInteger(p.cents)) return null;
  if (p.kind === 'stake' ? p.cents >= 0 : p.cents <= 0) return null;
  return { id: p.id, kind: p.kind, deal: p.deal, cents: p.cents, ...(Number.isFinite(p.at) ? { at: p.at } : {}) };
}
function cleanNews(x) {
  if (!x || typeof x !== 'object' || !Number.isSafeInteger(x.day)) return null;
  const title = text(x.title, 80);
  if (!title || !['step', 'exit', 'fold'].includes(x.kind)) return null;
  return { id: text(x.id, 40) ?? '', kind: x.kind, day: x.day, title, line: text(x.line) ?? '', tone: text(x.tone, 12) ?? 'gold', glyph: text(x.glyph, 2) ?? '', cents: nat(x.cents), weight: Number.isFinite(x.weight) ? x.weight : 1 };
}
const KEY = /^[0-9a-z]{1,13}$/;

/** The record from what storage holds (JSON text, an object or null). Never throws: anything broken starts fresh, part by part. */
export function readRecord(raw, seed = 1) {
  const rec = freshRecord(seed);
  let d = null;
  try { d = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { d = null; }
  if (!d || typeof d !== 'object' || Array.isArray(d) || d.v !== 1 || typeof d.key !== 'string' || !KEY.test(d.key)) return rec;
  try {
    rec.key = d.key;
    rec.day = Number.isSafeInteger(d.day) && d.day >= 0 ? d.day : null;
    let top = nat(d.serial);
    const ids = new Set();
    const keep = (x) => { if (!x || ids.has(x.id)) return false; ids.add(x.id); top = Math.max(top, x.n); return true; };
    rec.stakes = (Array.isArray(d.stakes) ? d.stakes : []).map(cleanStake).filter(keep).slice(0, MAX_STAKES);
    rec.deals = (Array.isArray(d.deals) ? d.deals : []).map(cleanDeal).filter(keep).slice(0, DEALS.max);
    rec.past = (Array.isArray(d.past) ? d.past : []).map(cleanPast).filter((x) => { if (!x) return false; top = Math.max(top, x.n); return true; }).slice(0, PAST);
    // (a pending line names a stake that is open, or an ended one whose exit is owed)
    const owedOf = new Set(rec.past.map((p) => p.id));
    rec.pending = (Array.isArray(d.pending) ? d.pending : []).map(cleanPending)
      .filter((p) => p && (p.kind === 'stake' ? rec.stakes.some((s) => s.id === p.deal && s.state === 'pending') : owedOf.has(p.deal)))
      .filter((p, i, all) => all.findIndex((q) => q.id === p.id) === i).slice(0, 2 * MAX_STAKES + PAST);
    // (a stake still pending without its line never reached the wallet: it is dropped at the next recover)
    for (const p of rec.pending) { const n = Number(p.deal.split('-').pop()); if (Number.isSafeInteger(n)) top = Math.max(top, n); }
    rec.news = (Array.isArray(d.news) ? d.news : []).map(cleanNews).filter(Boolean).slice(0, NEWS);
    rec.noted = { day: Number.isSafeInteger(d.noted?.day) ? d.noted.day : null, n: Math.min(NOTES_A_DAY, nat(d.noted?.n)) };
    const t = d.totals ?? {};
    rec.totals = { in: nat(t.in), out: nat(t.out), stakes: nat(t.stakes), exits: nat(t.exits), folds: nat(t.folds),
      best: t.best && text(t.best.name, 40) && Number.isFinite(t.best.mult) ? { name: text(t.best.name, 40), mult: Math.max(0, Math.min(20, t.best.mult)) } : null };
    rec.seen = nat(d.seen);
    rec.recent = (Array.isArray(d.recent) ? d.recent : []).filter((x) => x && typeof x.name === 'string' && typeof x.pitch === 'string')
      .map((x) => ({ name: x.name.slice(0, 40), head: typeof x.head === 'string' ? x.head.slice(0, 40) : '', pitch: x.pitch.slice(0, 120) })).slice(-RECENT);
    rec.taught = d.taught === true;
    // (a number is never used twice, whatever the record says)
    rec.serial = top;
    return rec;
  } catch { return freshRecord(seed); }
}

// ---------------------------------------------------------------- the deal flow
/** What a new deal or story keeps clear of: the names, heads and pitches around, the headlines open stories tell. */
export function avoidOf(rec) {
  const a = noAvoid();
  for (const x of [...rec.deals, ...rec.stakes, ...rec.recent]) { a.names.add(x.name); a.heads.add(x.head); a.pitches.add(x.pitch); }
  for (const s of rec.stakes) for (const step of s.steps ?? []) a.headlines.add(step.beat + ':' + step.h);
  return a;
}
/** Open new deals on day `day` until `target` are open. */
function fill(rec, day, places, target) {
  while (rec.deals.length < target) {
    const n = ++rec.serial;
    const deal = makeDeal({ key: rec.key, n, day, places, avoid: avoidOf(rec) });
    rec.deals.push(deal);
    rec.seen++;
    rec.recent.push({ name: deal.name, head: deal.head, pitch: deal.pitch });
    if (rec.recent.length > RECENT) rec.recent.splice(0, rec.recent.length - RECENT);
  }
}
const initial = (name) => (name.match(/[A-Za-z0-9]/)?.[0] ?? '').toUpperCase();
const byWeight = (a, b) => b.weight - a.weight;
function addNews(rec, item) {
  rec.news.push(item);
  if (rec.news.length > NEWS) { rec.news.sort(byWeight); rec.news.length = NEWS; }
}

/** One headline of a stake told (not its ending). A flat or a rising beat turns to buzz when riders talked it up since. */
function tellStep(rec, s, i, day, said) {
  const step = s.steps[i];
  if (s.buzz > s.buzzTold && step.beat !== 'worry') {
    const r = seeded(hash32('fog-city-angel:' + s.id + ':buzz:' + i));
    const h = Math.floor(r() * 3);
    Object.assign(step, { beat: 'buzz', h }, headline('buzz', h, s));
    s.buzzTold = s.buzz;
  }
  const tone = step.beat === 'worry' ? 'coral' : step.beat === 'flat' ? 'gold' : 'mint';
  addNews(rec, { id: s.id, kind: 'step', day, title: step.title, line: step.line, tone, glyph: initial(s.name), cents: 0, weight: 1 });
  said.push({ type: 'step', deal: s.id, name: s.name, step: i, beat: step.beat, title: step.title, line: step.line });
}

/** A stake's last day: what it pays (owed until the wallet has it) or its fold, into the past. */
function end(rec, s, day, said) {
  const cents = payout(s);
  const last = s.steps[s.steps.length - 1];
  rec.stakes = rec.stakes.filter((x) => x.id !== s.id);
  const mult = Math.round((cents / s.price) * 10) / 10;
  rec.past.unshift({ id: s.id, n: s.n, name: s.name, round: s.round, district: s.district, place: s.place, price: s.price, fate: s.fate, cents, day, title: last.title, line: last.line, paid: cents === 0 });
  if (rec.past.length > PAST) rec.past.length = PAST;
  if (cents > 0) {
    rec.pending.push({ id: bookingId(s.id, 'exit'), kind: 'exit', deal: s.id, cents });
    rec.totals.exits++;
    if (!rec.totals.best || mult > rec.totals.best.mult) rec.totals.best = { name: s.name, mult };
    addNews(rec, { id: s.id, kind: 'exit', day, title: last.title, line: last.line + ' +' + money(cents), tone: mult >= 1 ? 'mint' : 'gold', glyph: initial(s.name), cents, weight: 3 + cents / 1e7 });
    said.push({ type: 'exit', id: bookingId(s.id, 'exit'), deal: s.id, name: s.name, title: s.name + ' · ' + multText(mult), cents, xp: xpOf(s.fate), fate: s.fate, mult, price: s.price });
  } else {
    rec.totals.folds++;
    addNews(rec, { id: s.id, kind: 'fold', day, title: last.title, line: last.line + ' Your ' + money(s.price) + ' is gone.', tone: 'coral', glyph: initial(s.name), cents: 0, weight: 2 });
    said.push({ type: 'fold', id: bookingId(s.id, 'fold'), deal: s.id, name: s.name, title: s.name, cents: 0, xp: 0, fate: s.fate, mult: 0, price: s.price });
  }
}

/** Game day `day` lived: the stakes age and tell, deals close, new ones open. */
function live(rec, day, places, said) {
  for (const s of [...rec.stakes]) {
    if (s.state !== 'open') continue;
    s.age++;
    while (s.told < s.steps.length && s.steps[s.told].day <= s.age) {
      const i = s.told++;
      if (i < s.steps.length - 1) tellStep(rec, s, i, day, said);
      else { end(rec, s, day, said); break; }
    }
  }
  rec.deals = rec.deals.filter((d) => d.closes >= day);
  const r = randOf(rec.key, day, 'flow');
  const k = DEALS.daily[0] + Math.floor(r() * (DEALS.daily[1] - DEALS.daily[0] + 1));
  fill(rec, day, places, Math.max(DEALS.min, Math.min(DEALS.max, rec.deals.length + k)));
}

/**
 * Bring the record to game day `today` (a day number): returns what happened, in order:
 * [{ type: 'step' | 'exit' | 'fold', ... }]. The first day opens the first deals; a day already lived does nothing.
 */
export function toDay(rec, today, places) {
  const said = [];
  if (!Number.isSafeInteger(today) || today < 0) return said;
  if (rec.day === null) { rec.day = today; fill(rec, today, places, DEALS.start); return said; }
  if (today <= rec.day) { if (rec.day - today > BACK_DAYS) rec.day = today; return said; }
  const from = Math.max(rec.day + 1, today - CATCH_UP + 1);
  for (let d = from; d <= today; d++) live(rec, d, places, said);
  // (what was lived while the player was away is told today; older news is in the logs)
  for (const n of rec.news.slice(0)) if (n.day >= from) n.day = today;
  rec.news = rec.news.filter((n) => n.day === today).sort(byWeight).slice(0, NEWS);
  rec.day = today;
  return said;
}

// ---------------------------------------------------------------- buzz
/** An open stake in `district` that can take a point of buzz today. */
export const canBuzz = (rec, district) => rec.day !== null && rec.stakes.some((s) => s.state === 'open' && s.district === district && s.buzz < BUZZ_MAX && s.buzzDay !== rec.day);
/** Something the player did in `district` today: each open stake there gains a point of buzz (one a day, BUZZ_MAX in all). */
export function addBuzz(rec, district) {
  const out = [];
  if (typeof district !== 'string' || rec.day === null) return out;
  for (const s of rec.stakes) {
    if (s.state !== 'open' || s.district !== district || s.buzz >= BUZZ_MAX || s.buzzDay === rec.day) continue;
    s.buzz++; s.buzzDay = rec.day;
    out.push({ type: 'buzz', deal: s.id, name: s.name, buzz: s.buzz, place: s.place });
  }
  return out;
}

// ---------------------------------------------------------------- a stake
/** May deal `dealId` be staked with `balance` (cents, can be negative)? { ok, reason (REASONS key) or null, short (cents) }. */
export function canStake(rec, dealId, balance) {
  const deal = rec.deals.find((d) => d.id === dealId);
  if (!deal) return { ok: false, reason: rec.stakes.some((s) => s.id === dealId) ? 'staked' : 'closed', short: 0 };
  if (rec.stakes.length >= MAX_STAKES) return { ok: false, reason: 'full', short: 0 };
  const cash = Number.isSafeInteger(balance) ? balance : 0;
  if (cash < 0) return { ok: false, reason: 'debt', short: deal.price - cash };
  if (cash < deal.price) return { ok: false, reason: 'money', short: deal.price - cash };
  return { ok: true, reason: null, short: 0 };
}
/** The stake begins: the deal leaves the flow, its story is written, and its line is pending until the wallet has it. */
export function beginStake(rec, dealId) {
  const i = rec.deals.findIndex((d) => d.id === dealId);
  if (i < 0) return null;
  const [deal] = rec.deals.splice(i, 1);
  const stake = { ...deal, staked: rec.day, age: 0, told: 0, steps: storyOf(deal, avoidOf(rec)), buzz: 0, buzzDay: null, buzzTold: 0, state: 'pending' };
  rec.stakes.push(stake);
  rec.pending.push({ id: bookingId(deal.id, 'stake'), kind: 'stake', deal: deal.id, cents: -deal.price });
  return stake;
}
/** The wallet has the stake's line: the stake is open. Returns the stake, or null when there was none pending. */
export function confirmStake(rec, dealId) {
  const s = rec.stakes.find((x) => x.id === dealId);
  const id = bookingId(dealId, 'stake');
  if (!s || s.state !== 'pending') return null;
  s.state = 'open';
  rec.pending = rec.pending.filter((p) => p.id !== id);
  rec.totals.in += s.price; rec.totals.stakes++;
  return s;
}
/** The wallet never took the stake's line: nothing was paid, the stake is gone and the deal is back while its round is open. */
export function dropStake(rec, dealId) {
  const s = rec.stakes.find((x) => x.id === dealId && x.state === 'pending');
  rec.pending = rec.pending.filter((p) => p.id !== bookingId(dealId, 'stake'));
  if (!s) return false;
  rec.stakes = rec.stakes.filter((x) => x !== s);
  if (rec.day === null || s.closes >= rec.day) {
    if (rec.deals.length < DEALS.max && !rec.deals.some((d) => d.id === s.id)) rec.deals.push(cleanDeal(s));
  }
  return true;
}
/** The wallet has an exit's line: it is paid. False when it was not owed (paid already, in this tab or another). */
export function exitPaid(rec, id) {
  const p = rec.pending.find((x) => x.id === id && x.kind === 'exit');
  if (!p) return false;
  rec.pending = rec.pending.filter((x) => x !== p);
  rec.totals.out += p.cents;
  const past = rec.past.find((x) => x.id === p.deal);
  if (past) past.paid = true;
  return true;
}
/** The exits the wallet still has to take: [{ id, deal, cents }]. */
export const owed = (rec) => rec.pending.filter((p) => p.kind === 'exit').map((p) => ({ id: p.id, deal: p.deal, cents: p.cents }));

// ---------------------------------------------------------------- the notes
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
/**
 * The next note of game day `today`, or null: at most NOTES_A_DAY a day, the biggest news first. With more news than
 * notes, the first note says it all in numbers and the second tells the biggest. Changes the record (what was told).
 */
export function nextNote(rec, today) {
  if (rec.noted.day !== today) rec.noted = { day: today, n: 0 };
  const news = rec.news.filter((x) => x.day === today).sort(byWeight);
  if (!news.length || rec.noted.n >= NOTES_A_DAY) return null;
  let note;
  if (rec.noted.n === 0 && news.length > NOTES_A_DAY) {
    const exits = news.filter((x) => x.kind === 'exit'), folds = news.filter((x) => x.kind === 'fold').length, steps = news.filter((x) => x.kind === 'step').length;
    const parts = [];
    if (exits.length) parts.push(plural(exits.length, 'exit', 'exits'));
    if (folds) parts.push(plural(folds, 'fold', 'folds'));
    if (steps) parts.push(plural(steps, 'headline', 'headlines'));
    const paid = exits.reduce((sum, x) => sum + x.cents, 0);
    note = { title: 'Your startups: ' + parts.join(', '), line: (paid > 0 ? '+' + money(paid) + ' paid. ' : '') + 'The news is on the Portfolio page.', tone: paid > 0 ? 'mint' : 'gold', glyph: '$' };
    rec.news = news.slice(0, 1);
  } else {
    const top = news[0];
    note = { title: top.title, line: top.line, tone: top.tone, glyph: top.glyph };
    rec.news = news.slice(1);
  }
  rec.noted.n++;
  if (rec.noted.n >= NOTES_A_DAY) rec.news = [];
  return note;
}

// ---------------------------------------------------------------- reading the record
/** The paper value of an open stake (cents): its last headline's mark and its buzz, times the stake. */
export function paperOf(s) {
  const mark = s.told > 0 ? s.steps[Math.min(s.told, s.steps.length) - 1].mark : 1;
  return Math.round((s.price * (mark + s.buzz * buzzStep(s.round))) / 100) * 100;
}
/** The told headlines of a stake, newest first: [{ day, title, line, beat }]. */
export const toldOf = (s) => s.steps.slice(0, s.told).map((x) => ({ day: x.day, title: x.title, line: x.line, beat: x.beat })).reverse();
