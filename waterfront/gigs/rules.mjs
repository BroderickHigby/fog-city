// The gig rules (waterfront/gigs): how an event moves a gig, which gig is dealt next, the swap, and the
// record kept in this browser (localStorage 'fog-city-gigs.v1'). Pure apart from the storage object handed
// in: no DOM, no clock (the caller counts sim ticks), no Math.random (the deal's generator is seeded and its
// state is in the record, so a spec can replay a deal).
//
// A gig: { n, tpl, arg, goal, need, cents, have, seen, done, show }
//   n      its number in this record (1, 2, 3 ...); with the record's key it names its pay for ever (payId)
//   tpl    the template (templates.mjs); arg, goal: what its title names (a district, a kind, a milestone)
//   need   how much makes it done; have: how much there is; seen: the different things counted (rule 'distinct')
//   done   finished and paid; show: sim ticks its line still shows the pay before the next gig takes the slot
// Three slots, 'S', 'M' and 'L'. The three open gigs are of three different event types, and a template that
// left a slot stays out of it for the next RECENT deals.
import { districtOf, nearestFirst } from './places.mjs';
import { FIRST_SET, SIZES, TEMPLATE, TEMPLATES, TYPES, TYPE_WEIGHT, keySum, titleOf } from './templates.mjs';

export const STORE_KEY = 'fog-city-gigs.v1';
/** One swap is free for every ten minutes of play (sim ticks, 60 a second). The first is free at once. */
export const SWAP_TICKS = 36_000;
/** A finished gig shows its pay this long (5 s on the HUD) before the next one takes its slot. */
export const SHOW_TICKS = 300;
/** A slot that found nothing on offer asks again this often. */
export const RETRY_TICKS = 600;
/** A template that left a slot stays out of it for this many deals. */
export const RECENT = 3;
const LOG = 8, OWED = 12, SEEN = 48, KEYS = 16, PLACES = 64;

const num = (v) => (Number.isFinite(v) ? v : 0);
const int = (v) => Math.max(0, Math.floor(num(v)));
const strings = (v, cap) => (Array.isArray(v) ? v.filter((s) => typeof s === 'string' && s).slice(-cap) : []);
const NONE = Object.freeze([]), ONE = Object.freeze([Object.freeze({})]);

// ---------------------------------------------------------------- an event moves a gig
/**
 * Fold one event of the game into a gig. Returns the gig as it stands after it: the same object when the
 * event does not count, a new one (never more than `need`, `done` when it is reached) when it does.
 */
export function fold(gig, event) {
  const t = TEMPLATE[gig?.tpl];
  if (!t || gig.done || !event || event.type !== t.type) return gig;
  let fits = false;
  try { fits = Boolean(t.when(event, gig)); } catch { fits = false; }
  if (!fits) return gig;
  let have = num(gig.have), seen = gig.seen ?? NONE;
  if (t.rule === 'sum') have += Math.max(0, Math.round(num(event[t.field])));
  else if (t.rule === 'best') have = Math.max(have, Math.round(num(event[t.field]) * 10) / 10);
  else if (t.rule === 'keys') have += keySum(event.counts, t.keys);
  else if (t.rule === 'distinct') {
    const v = event[t.field];
    if (v === null || v === undefined || v === '' || seen.includes(String(v))) return gig;
    seen = [...seen, String(v)].slice(-SEEN);
    have = seen.length;
  } else have += 1;
  have = Math.min(gig.need, have);
  if (have === gig.have && seen === gig.seen) return gig;
  return { ...gig, have, seen, done: have >= gig.need };
}

// ---------------------------------------------------------------- the record
/** The deal's generator (mulberry32): the next number in [0, 1); its state is `rec.rng`. */
export function roll(rec) {
  rec.rng = (rec.rng + 0x6d2b79f5) >>> 0;
  let t = rec.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** A new player's record. `seed` (a whole number) starts the generator and names this record's pay lines. */
export function freshRecord(seed = 1) {
  const s = (int(seed) >>> 0) || 1;
  return {
    v: 1, key: s.toString(36), rng: s, serial: 0, ticks: 0,
    slots: { S: null, M: null, L: null }, recent: { S: [], M: [], L: [] }, last: { S: null, M: null, L: null },
    swapAt: 0, swaps: 0, first: true, taught: false,
    done: 0, paidCents: 0, sizes: { S: 0, M: 0, L: 0 }, log: [], owed: [],
    // (what the events have told: the offer of streets, flow and relic gigs is read from it)
    seen: { blocks: 0, names: 0, flows: 0, points: 0, keys: [], relics: { found: 0, total: 0 }, districts: {} },
  };
}

// (a finished gig is not kept over a reload: it was paid, the next deal fills its slot)
function readGig(g, size) {
  const t = TEMPLATE[g?.tpl];
  if (!t || t.size !== size || g.done === true) return null;
  if (!Number.isFinite(g.need) || g.need <= 0 || !Number.isSafeInteger(g.cents) || g.cents <= 0 || !Number.isSafeInteger(g.n) || g.n <= 0) return null;
  // (full and not done is nothing this code writes: such a gig could never finish, so it goes)
  if (!Number.isFinite(g.have) || g.have < 0 || g.have >= g.need) return null;
  return { n: g.n, tpl: t.id, arg: typeof g.arg === 'string' ? g.arg : null, goal: Number.isFinite(g.goal) ? g.goal : null, need: g.need, cents: g.cents, have: g.have, seen: strings(g.seen, SEEN), done: false, show: 0 };
}

/**
 * The record from what storage holds (`raw`: the JSON text, or null). Never throws: anything that is not a
 * record of this version starts fresh, and every field is read with care, so one bad value costs one field.
 */
export function readRecord(raw, seed = 1) {
  const rec = freshRecord(seed);
  let d = null;
  try { d = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { d = null; }
  if (!d || typeof d !== 'object' || d.v !== 1 || typeof d.key !== 'string' || !/^[0-9a-z]{1,13}$/.test(d.key)) return rec;
  try {
    rec.key = d.key;
    if (Number.isFinite(d.rng)) rec.rng = int(d.rng) >>> 0;
    rec.ticks = int(d.ticks);
    let top = int(d.serial);
    for (const size of SIZES) {
      const g = readGig(d.slots?.[size], size);
      rec.slots[size] = g;
      if (g) top = Math.max(top, g.n);
      rec.recent[size] = strings(d.recent?.[size], RECENT).filter((id) => TEMPLATE[id]);
      rec.last[size] = TYPES.includes(d.last?.[size]) ? d.last[size] : null;
      rec.sizes[size] = int(d.sizes?.[size]);
    }
    if (Array.isArray(d.log)) for (const l of d.log.slice(0, LOG)) {
      if (typeof l?.title === 'string' && SIZES.includes(l.size) && Number.isSafeInteger(l.cents) && Number.isSafeInteger(l.n)) { rec.log.push({ n: l.n, title: l.title.slice(0, 80), size: l.size, cents: l.cents }); top = Math.max(top, l.n); }
    }
    if (Array.isArray(d.owed)) for (const o of d.owed.slice(-OWED)) {
      if (typeof o?.id === 'string' && o.id.startsWith('gig:') && Number.isSafeInteger(o.cents) && o.cents > 0) rec.owed.push({ id: o.id, cents: o.cents });
    }
    // (a number never comes twice, whatever the record says)
    rec.serial = top;
    // (a broken value never locks the swap for longer than its rule)
    rec.swapAt = Math.min(int(d.swapAt), rec.ticks + SWAP_TICKS);
    rec.swaps = int(d.swaps);
    rec.first = d.first === true && rec.serial === 0;
    rec.taught = d.taught === true;
    rec.done = int(d.done);
    rec.paidCents = int(d.paidCents);
    const s = d.seen;
    if (s && typeof s === 'object') {
      rec.seen.blocks = int(s.blocks); rec.seen.names = int(s.names); rec.seen.flows = int(s.flows); rec.seen.points = int(s.points);
      rec.seen.keys = strings(s.keys, KEYS);
      rec.seen.relics = { found: int(s.relics?.found), total: int(s.relics?.total) };
      if (s.districts && typeof s.districts === 'object') {
        for (const id of Object.keys(s.districts).slice(0, PLACES)) if (Number.isFinite(s.districts[id])) rec.seen.districts[id] = Math.max(0, Math.min(100, s.districts[id]));
      }
    }
    return rec;
  } catch { return freshRecord(seed); }
}

/** What an event tells for later deals (streets driven, the flow's own scale, relics left). True when it told something. */
export function learn(rec, e) {
  const s = rec.seen;
  if (e.type === 'street') { s.blocks++; if (e.newName === true) s.names++; return true; }
  if (e.type === 'flow') {
    s.flows++;
    if (num(e.points) > s.points) s.points = Math.round(e.points);
    if (e.counts && typeof e.counts === 'object') for (const k in e.counts) if (s.keys.length < KEYS && e.counts[k] > 0 && !s.keys.includes(k)) s.keys.push(k);
    return true;
  }
  if (e.type === 'relic') {
    if (Number.isFinite(e.found)) s.relics.found = int(e.found);
    if (Number.isFinite(e.total)) s.relics.total = int(e.total);
    return true;
  }
  if (e.type === 'district') {
    if (typeof e.district !== 'string' || !Number.isFinite(e.percent)) return false;
    if (!(e.district in s.districts) && Object.keys(s.districts).length >= PLACES) return false;
    s.districts[e.district] = Math.max(num(s.districts[e.district]), Math.min(100, e.percent));
    return true;
  }
  return false;
}

// ---------------------------------------------------------------- the deal
/**
 * What the game has for a gig to name, when nothing is known. gigs/index.js fills it in at each deal:
 *   flow, streets, relics   that module is attached          challenges  [{ id, kind, district, name, x, z }]
 *   medals { id: medal }    the player's best medals         postcardsLeft, daily (today's shift is loaded)
 *   rematch                 a rival's rematch is open        here { x, z }: the cab
 *   blocks, names           the road graph's totals
 */
export const emptyOffer = () => ({ flow: false, streets: false, relics: false, challenges: [], medals: {}, postcardsLeft: 0, daily: false, rematch: false, here: null, blocks: 0, names: 0 });

/** What a template may name now: [] when it is not on offer, else [{ arg?, goal?, need? }] (one plain {} for most). */
export function variantsOf(t, offer, seen) {
  let on = false;
  try { on = t.on(offer, seen); } catch { on = false; }
  if (!on) return NONE;
  const list = Array.isArray(on) ? (t.near > 0 ? on.slice(0, t.near) : on) : ONE;
  return list.filter((v) => (v.need ?? t.need) > 0);
}

/** The templates of a size on offer now: [{ t, variants }]. One dealt by hand only (w 0) is never in it. */
export function onOffer(size, offer, seen) {
  const out = [];
  for (const t of TEMPLATES) {
    if (t.size !== size || !(t.w > 0)) continue;
    const variants = variantsOf(t, offer, seen);
    if (variants.length) out.push({ t, variants });
  }
  return out;
}

// (one roll for each choice, also when there is one thing to choose from: a deal always moves the generator alike)
function choose(rec, items, weight) {
  let total = 0;
  for (const it of items) total += Math.max(0, weight(it));
  const r = roll(rec);
  if (!(total > 0)) return items[Math.min(items.length - 1, Math.floor(r * items.length))];
  let left = r * total;
  for (const it of items) { left -= Math.max(0, weight(it)); if (left < 0) return it; }
  return items[items.length - 1];
}

const typeIn = (rec, size) => { const g = rec.slots[size]; return g && !g.done ? TEMPLATE[g.tpl]?.type ?? null : null; };
const same = (a, b) => a.tpl === b.tpl && (a.arg ?? null) === (b.arg ?? null) && (a.goal ?? null) === (b.goal ?? null);

/**
 * The next gig for a slot, or null when nothing is on offer. It moves `rec.rng` and `rec.serial` only.
 * The rules, and how they give way when the game has too little on offer (the first to go first):
 *   - not the type this slot had last (a slot changes its kind of thing from gig to gig)
 *   - not one of the last RECENT templates that left this slot, the oldest of them first
 *   - leave each other slot a type of its own for its next deal
 *   - not the template that has just left this slot
 *   - not a type another open gig has (the last to go: then two gigs count the same events)
 * `except`: a gig that must not come back as it is (the one being swapped).
 */
export function pick(rec, size, offer, except = null) {
  let all = onOffer(size, offer, rec.seen);
  if (except) {
    all = all.map((c) => (c.t.id === except.tpl ? { t: c.t, variants: c.variants.filter((v) => !same({ tpl: c.t.id, arg: v.arg, goal: v.goal }, except)) } : c)).filter((c) => c.variants.length);
  }
  if (!all.length) return null;
  const others = SIZES.filter((s) => s !== size);
  const taken = others.map((s) => typeIn(rec, s)).filter(Boolean);
  const prev = rec.last[size], recent = rec.recent[size];
  const pools = others.map((s) => new Set(onOffer(s, offer, rec.seen).map((c) => c.t.type)));
  const free = (c) => !taken.includes(c.t.type);
  const room = (c) => others.every((s, i) => {
    if (!pools[i].size) return true;
    const third = typeIn(rec, others[1 - i]);
    for (const x of pools[i]) if (x !== c.t.type && x !== third) return true;
    return false;
  });
  /** Not one of the last `k` templates that left this slot. */
  const rested = (k) => { const last = recent.slice(Math.max(0, recent.length - k)); return (c) => !last.includes(c.t.id); };
  const tiers = [(c) => free(c) && room(c) && rested(RECENT)(c) && c.t.type !== prev];
  for (let k = RECENT; k >= 1; k--) tiers.push((c) => free(c) && room(c) && rested(k)(c));
  tiers.push((c) => free(c) && rested(1)(c), (c) => free(c) && room(c), free, rested(1), () => true);
  let pool = NONE;
  for (const tier of tiers) { pool = all.filter(tier); if (pool.length) break; }
  const types = [...new Set(pool.map((c) => c.t.type))];
  const type = choose(rec, types, (x) => TYPE_WEIGHT[size]?.[x] ?? 1);
  const c = choose(rec, pool.filter((x) => x.t.type === type), (x) => x.t.w);
  const v = choose(rec, c.variants, () => 1);
  return make(rec, c.t, v);
}

function make(rec, t, v) {
  return { n: ++rec.serial, tpl: t.id, arg: v.arg ?? null, goal: v.goal ?? null, need: v.need ?? t.need, cents: t.cents, have: 0, seen: [], done: false, show: 0 };
}

/**
 * Where to send the player for a gig, or null when it has no place: { id, name } a Playground challenge (the
 * nearest one that can still count), or { x, z, name } a point on a street in the district it names.
 */
export function placeFor(gig, offer) {
  const t = TEMPLATE[gig?.tpl];
  if (!t || gig.done) return null;
  if (t.type === 'challenge') {
    let list = (offer?.challenges ?? []).filter((c) => Number.isFinite(c.x) && Number.isFinite(c.z));
    if (t.id === 'pg-kind') list = list.filter((c) => c.kind === gig.arg);
    if (t.id === 'pg-district') list = list.filter((c) => c.district === gig.arg);
    // (three kinds, five challenges, three districts: one that was counted does not count again)
    if (t.rule === 'distinct') list = list.filter((c) => !gig.seen.includes(String(c[t.field])));
    // (a challenge with no gold yet can still give a better medal: those first)
    const open = list.filter((c) => offer.medals?.[c.id] !== 'gold');
    const best = nearestFirst(open.length ? open : list, offer.here)[0];
    return best ? { id: best.id, name: best.name ?? 'the nearest challenge' } : null;
  }
  if ((t.type === 'street' || t.type === 'district') && gig.arg) {
    const d = districtOf(gig.arg);
    return d ? { x: d.x, z: d.z, name: d.name } : null;
  }
  return null;
}

// ---------------------------------------------------------------- the gigs of one player
/**
 * The three gigs and their record. `storage`: localStorage, a fake, or null (a private window: the record
 * lives for the session). `seed`: a whole number for a new record's generator (the page gives a random one).
 */
export function createGigs({ storage = null, seed = 1 } = {}) {
  let raw = null;
  try { raw = storage?.getItem(STORE_KEY) ?? null; } catch { raw = null; }
  const rec = readRecord(raw, seed);
  let dirty = false, version = 0, tryAt = 0;

  const payId = (g) => 'gig:' + rec.key + ':' + g.n;
  /** Write the record now. False when it could not be written (it stays in memory). */
  function flush() {
    dirty = false;
    try { storage?.setItem(STORE_KEY, JSON.stringify(rec)); return Boolean(storage); } catch { return false; }
  }

  function finish(size, g) {
    g.show = SHOW_TICKS;
    rec.done++; rec.paidCents += g.cents; rec.sizes[size]++;
    rec.log.unshift({ n: g.n, title: titleOf(g), size, cents: g.cents });
    if (rec.log.length > LOG) rec.log.length = LOG;
    rec.owed.push({ id: payId(g), cents: g.cents });
    if (rec.owed.length > OWED) rec.owed.shift();
    leave(size, g);
  }
  // (a gig leaves its slot: its template rests, and the slot remembers the type it had)
  function leave(size, g) {
    rec.recent[size] = [...rec.recent[size].filter((id) => id !== g.tpl), g.tpl].slice(-RECENT);
    rec.last[size] = TEMPLATE[g.tpl].type;
  }

  /**
   * An event of the game. Returns what it moved: [{ size, gig, done }], empty for most events. A gig it
   * finished is paid in the record at once and written; the caller books the money (owed) and tells the game.
   */
  function event(e) {
    if (!e || typeof e.type !== 'string') return NONE;
    if (learn(rec, e)) dirty = true;
    let out = NONE, finished = false;
    for (const size of SIZES) {
      const g = rec.slots[size];
      if (!g || g.done) continue;
      const next = fold(g, e);
      if (next === g) continue;
      rec.slots[size] = next;
      if (next.done) { finish(size, next); finished = true; }
      if (out === NONE) out = [];
      out.push({ size, gig: next, done: next.done });
    }
    if (out !== NONE) { version++; dirty = true; }
    if (finished) flush();
    return out;
  }

  /**
   * Sim ticks went by. `showing`: the HUD is on screen, so a finished gig's pay is being read. Returns true
   * when a slot wants a gig (then the caller builds the offer and calls deal). Allocates nothing.
   */
  function step(ticks, showing = true) {
    if (ticks > 0) rec.ticks += ticks;
    let want = false;
    for (let i = 0; i < SIZES.length; i++) {
      const g = rec.slots[SIZES[i]];
      if (!g) { if (rec.ticks >= tryAt) want = true; }
      else if (g.done) {
        if (showing && ticks > 0) g.show -= ticks;
        if (g.show <= 0) want = true;
      }
    }
    return want;
  }

  /** Fill every slot that is empty or whose finished gig has been shown. Returns the sizes that got a gig. */
  function deal(offer = emptyOffer()) {
    const dealt = [];
    const byHand = rec.first;
    // (the first set by hand: fares first, so the streets and the Playground take what is left)
    for (const size of byHand ? ['M', 'S', 'L'] : SIZES) {
      const g = rec.slots[size];
      if (g && !(g.done && g.show <= 0)) continue;
      rec.slots[size] = null;
      let next = null;
      const t = byHand ? TEMPLATE[FIRST_SET[size]] : null;
      if (t && !SIZES.some((s) => typeIn(rec, s) === t.type)) {
        const v = variantsOf(t, offer, rec.seen)[0];
        if (v) next = make(rec, t, v);
      }
      next ??= pick(rec, size, offer);
      if (next) { rec.slots[size] = next; dealt.push(size); }
    }
    rec.first = false;
    tryAt = rec.ticks + RETRY_TICKS;
    if (dealt.length || byHand) { version++; flush(); }
    return dealt;
  }

  /** Sim ticks until a swap is free (0: now). */
  const swapIn = () => Math.max(0, rec.swapAt - rec.ticks);

  /**
   * Trade the gig of a slot for a new one. { ok: true, gig } or { ok: false, why }: 'gone' (no open gig
   * there), 'wait' (the swap is not free yet), 'none' (nothing else is on offer: the swap is not used up).
   */
  function swap(size, offer = emptyOffer()) {
    const g = rec.slots[size];
    if (!g || g.done) return { ok: false, why: 'gone' };
    if (swapIn() > 0) return { ok: false, why: 'wait' };
    const before = { recent: rec.recent[size], last: rec.last[size], rng: rec.rng, serial: rec.serial };
    leave(size, g);
    rec.slots[size] = null;
    const next = pick(rec, size, offer, g);
    if (!next) {
      rec.slots[size] = g; rec.recent[size] = before.recent; rec.last[size] = before.last; rec.rng = before.rng; rec.serial = before.serial;
      return { ok: false, why: 'none' };
    }
    rec.slots[size] = next;
    rec.swapAt = rec.ticks + SWAP_TICKS;
    rec.swaps++;
    version++;
    flush();
    return { ok: true, gig: next };
  }

  /** The pay lines not booked in the wallet yet: [{ id, cents }]. Book each, then call settled(id). */
  const owed = () => rec.owed.map((o) => ({ ...o }));
  function settled(id) {
    const i = rec.owed.findIndex((o) => o.id === id);
    if (i < 0) return false;
    rec.owed.splice(i, 1);
    dirty = true;
    return true;
  }

  const view = (size) => {
    const g = rec.slots[size];
    if (!g) return null;
    return { id: payId(g), size, title: titleOf(g), have: g.have, need: g.need, cents: g.cents, done: g.done, tpl: g.tpl, type: TEMPLATE[g.tpl].type, arg: g.arg };
  };

  return {
    event, step, deal, swap, swapIn, owed, settled, flush, payId,
    /** The gig in a slot ('S', 'M', 'L'), or null. The record's own object: read it, do not change it. */
    slot: (size) => rec.slots[size] ?? null,
    /** Goes up with every change a view must draw. */
    version: () => version,
    /** Something is waiting to be written (the caller writes seldom: flush). */
    dirty: () => dirty,
    ticks: () => rec.ticks,
    totals: () => ({ done: rec.done, paidCents: rec.paidCents, sizes: { ...rec.sizes }, swaps: rec.swaps }),
    log: () => rec.log.map((l) => ({ ...l })),
    /** The player was told once what gigs are. */
    taught: () => rec.taught,
    teach() { if (!rec.taught) { rec.taught = true; dirty = true; } },
    info: () => ({ slots: SIZES.map(view).filter(Boolean), done: rec.done, paidCents: rec.paidCents, swapIn: swapIn() }),
    /** A copy of the whole record (specs). */
    record: () => JSON.parse(JSON.stringify(rec)),
  };
}
