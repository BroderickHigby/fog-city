// The happenings' rules (waterfront/happenings): when the next one comes, its clock, how each kind is done or
// missed, the pay owed, and the record kept in this browser (localStorage 'fog-city-happenings.v1'). Pure apart
// from the storage object handed in: no DOM, no clock (the caller counts sim ticks), no Math.random (the generator
// is seeded and its state is in the record).
//
// The gate (decided here, and why):
//   - the time to the next happening runs while the player drives (at the wheel, not in a hold, not in a shift):
//     free roam and fares alike, so a player who does fare after fare meets one when the rider gets out;
//   - a happening starts only in free roam proper (state.free: no fare booked or aboard, no race, no run, no shift,
//     no menu, no autopilot): it never interrupts what the player chose to do;
//   - a live happening's clock runs only while nothing else owns the player: not in a hold (start screen, menu,
//     race, Playground run or card), not in a shift, not with a fare booked or aboard (a rush's clock runs on the way
//     to a rider: that rider is the point of it). A place is judged only while the player is at the wheel.
import { KINDS, KIND_IDS, REACH_M, RUSH_M, SLOW_MPS, runXp } from './kinds.mjs';

export const STORE_KEY = 'fog-city-happenings.v1';
/** The time between two happenings: 3 to 6 minutes of driving (sim ticks, 60 a second). */
export const GAP_TICKS = Object.freeze({ min: 10_800, max: 21_600 });
/** No place for any kind here: try again in 30 s of driving. */
export const RETRY_TICKS = 1_800;
/** A happening done or missed keeps its card this long (5 s) before it goes. */
export const AFTER_TICKS = 300;
/** A slow zone: in it within this many metres of its line, out of it beyond the second. */
export const ZONE_M = Object.freeze({ inside: 12, outside: 20 });
/** A slow zone is driven when one pass covers this share of it. */
export const ZONE_SHARE = 0.9;
/** A little over the limit is the speedometer's wobble, not speeding (m/s). */
export const SLOW_SLACK = 0.3;
/** A rush whose rider got out with no fare paid is missed after this long (2 s: the fare's own event comes first). */
export const RUSH_WAIT = 120;
const LOG = 8, OWED = 12, LAST = 3;

const num = (v) => (Number.isFinite(v) ? v : 0);
const int = (v) => Math.max(0, Math.floor(num(v)));

// ---------------------------------------------------------------- the gate
/**
 * What may happen this frame, from the loops' state (loops/state.mjs) and whether the HUD is on screen:
 * { drive (the time to the next one runs), free (one may start), clock (a live one's clock runs), rushClock (a rush's
 * clock runs: also on the way to a rider), judge (the place may be judged: at the wheel) }.
 */
export function gateOf(state, hudShown = true, out = {}) {
  const s = state ?? {};
  const busy = Boolean(s.hold) || Boolean(s.shift) || Boolean(s.menu) || Boolean(s.intro);
  const playing = Boolean(s.driving) || Boolean(s.onFoot);
  // (filled into `out`: the frame reuses one object)
  out.drive = Boolean(s.driving) && !busy;
  out.free = Boolean(s.free) && !busy && Boolean(hudShown);
  out.clock = playing && !busy && !s.fare;
  out.rushClock = playing && !busy && s.fare !== 'drop';
  out.judge = Boolean(s.driving) && !busy;
  return out;
}

// ---------------------------------------------------------------- the record
/** The generator (mulberry32): the next number in [0, 1); its state is `rec.rng`. */
export function roll(rec) {
  rec.rng = (rec.rng + 0x6d2b79f5) >>> 0;
  let t = rec.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const gapOf = (rec) => GAP_TICKS.min + Math.floor(roll(rec) * (GAP_TICKS.max - GAP_TICKS.min));

/** A new player's record. `seed` starts the generator and names this record's pay lines for ever ('happening:<key>-<n>'). */
export function freshRecord(seed = 1) {
  const s = (int(seed) >>> 0) || 1;
  const rec = { v: 1, key: s.toString(36), rng: s, serial: 0, gap: 0, last: [], counts: {}, done: 0, missed: 0, paidCents: 0, owed: [], log: [], taught: false };
  for (const id of KIND_IDS) rec.counts[id] = { done: 0, missed: 0 };
  rec.gap = gapOf(rec);
  return rec;
}

/** The record from what storage holds (JSON text or null). Never throws: anything else starts fresh, field by field. */
export function readRecord(raw, seed = 1) {
  const rec = freshRecord(seed);
  let d = null;
  try { d = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { d = null; }
  if (!d || typeof d !== 'object' || d.v !== 1 || typeof d.key !== 'string' || !/^[0-9a-z]{1,13}$/.test(d.key)) return rec;
  try {
    rec.key = d.key;
    if (Number.isFinite(d.rng)) rec.rng = int(d.rng) >>> 0;
    let top = int(d.serial);
    rec.gap = Math.min(GAP_TICKS.max, Number.isFinite(d.gap) ? int(d.gap) : rec.gap);
    rec.last = Array.isArray(d.last) ? d.last.filter((k) => KINDS[k]).slice(-LAST) : [];
    for (const id of KIND_IDS) rec.counts[id] = { done: int(d.counts?.[id]?.done), missed: int(d.counts?.[id]?.missed) };
    rec.done = int(d.done); rec.missed = int(d.missed); rec.paidCents = int(d.paidCents);
    if (Array.isArray(d.log)) for (const l of d.log.slice(0, LOG)) {
      if (Number.isSafeInteger(l?.n) && KINDS[l.kind] && typeof l.title === 'string' && Number.isSafeInteger(l.cents)) {
        rec.log.push({ n: l.n, kind: l.kind, title: l.title.slice(0, 80), cents: l.cents, done: l.done === true });
        top = Math.max(top, l.n);
      }
    }
    if (Array.isArray(d.owed)) for (const o of d.owed.slice(-OWED)) {
      if (typeof o?.id === 'string' && o.id.startsWith('happening:') && Number.isSafeInteger(o.cents) && o.cents > 0) {
        rec.owed.push({ id: o.id, cents: o.cents });
        const n = Number(o.id.split('-').pop());
        if (Number.isSafeInteger(n)) top = Math.max(top, n);
      }
    }
    // (a number is never used twice, whatever the record says)
    rec.serial = top;
    rec.taught = d.taught === true;
    return rec;
  } catch { return freshRecord(seed); }
}

// ---------------------------------------------------------------- the kinds' judges
// Each takes the live happening and the look of this frame ({ car, driving, fare }), changes the happening's own
// progress and returns signals: [{ type, ... }] ('done' ends it; the others are news for the HUD).

function judgePlace(h, look) {
  const c = look.car;
  return Math.hypot(c.x - h.x, c.z - h.z) <= REACH_M ? [{ type: 'done' }] : null;
}

/** Where a point lies along a way ({ points, cum }): fills out.s (metres from its start) and out.d (metres off it). */
export function along(way, x, z, out = { s: 0, d: 0 }) {
  const { points, cum } = way;
  let bs = 0, bd = Infinity;
  for (let i = 1; i < points.length; i++) {
    const ax = points[i - 1][0], az = points[i - 1][1], dx = points[i][0] - ax, dz = points[i][1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(ax + t * dx - x, az + t * dz - z);
    if (d < bd) { bd = d; bs = cum[i - 1] + t * (cum[i] - cum[i - 1]); }
  }
  out.s = bs; out.d = bd;
  return out;
}
const SPOT = { s: 0, d: 0 };

function judgeSlow(h, look) {
  const c = look.car, p = along(h.zone, c.x, c.z, SPOT);
  h.off = p.d;
  const speed = Math.abs(num(c.speed)), hits = int(c.hits);
  if (!h.pass) {
    // (a pass starts inside the zone, at the limit or under it)
    if (p.d <= ZONE_M.inside && speed <= SLOW_MPS + SLOW_SLACK) { h.pass = { a: p.s, b: p.s, hits }; return [{ type: 'enter' }]; }
    return null;
  }
  if (p.d > ZONE_M.outside) { h.pass = null; h.share = 0; return [{ type: 'left' }]; }
  if (speed > SLOW_MPS + SLOW_SLACK) { h.pass = null; h.share = 0; h.strikes = int(h.strikes) + 1; return [{ type: 'broke', why: 'speed' }]; }
  if (hits > h.pass.hits) { h.pass = null; h.share = 0; h.strikes = int(h.strikes) + 1; return [{ type: 'broke', why: 'hit' }]; }
  h.pass.a = Math.min(h.pass.a, p.s); h.pass.b = Math.max(h.pass.b, p.s);
  h.share = Math.min(1, (h.pass.b - h.pass.a) / (h.zone.length || 1));
  return h.share >= ZONE_SHARE ? [{ type: 'done' }] : null;
}

function judgeConvoy(h, look) {
  const c = look.car, s = h.stops[h.next];
  if (!s || Math.hypot(c.x - s.x, c.z - s.z) > REACH_M) return null;
  h.next++;
  if (h.next >= h.stops.length) return [{ type: 'done' }];
  const t = h.stops[h.next];
  h.target = { x: t.x, z: t.z };
  return [{ type: 'stop', stop: h.next }];
}

function judgeRush(h, look, ticks) {
  const f = look.fare;
  if (!h.aboard) {
    // (a rider picked up near the place, with time on the clock: the rush is met and pays with that fare)
    if (f?.phase !== 'drop' || h.left <= 0 || h.seen === f.tripId) return null;
    if (Math.hypot(look.car.x - h.x, look.car.z - h.z) > RUSH_M) { h.seen = f.tripId; return [{ type: 'far' }]; }
    h.aboard = typeof f.tripId === 'string' || Number.isFinite(f.tripId) ? String(f.tripId) : 'any';
    return [{ type: 'aboard' }];
  }
  // (the rider got out: the fare's own event pays it; none in a moment and the ride fell through)
  if (f) { h.wait = 0; return null; }
  h.wait = int(h.wait) + ticks;
  return null;
}

const JUDGE = { driveby: judgePlace, slow: judgeSlow, convoy: judgeConvoy, rush: judgeRush };

// ---------------------------------------------------------------- the happenings
/**
 * The rules over a record kept in `storage` (localStorage or null). `seed` starts a new record's generator.
 * Returns { step(ticks, look, make), event(e), photo(shot), startNow(kind, make), owed(), settled(id), ... }.
 *   look = { drive (the time to the next one runs), free (one may start), clock (the live one's clock runs, but for a
 *            rush), rushClock (a rush's clock runs), judge (the place may be judged: at the wheel), car { x, z, speed, hits },
 *            fare ({ phase, tripId } or null) }
 *   make(kind, rand) -> a happening from kinds.mjs makeHappening, or null when the city has none of that kind here
 */
export function createHappenings({ storage = null, seed = 1 } = {}) {
  let raw = null;
  try { raw = storage?.getItem(STORE_KEY) ?? null; } catch { raw = null; }
  const rec = readRecord(raw, seed);
  let live = null, dirty = false, version = 0;
  const rand = () => roll(rec);
  const changed = () => { dirty = true; version++; };

  const payId = (n) => 'happening:' + rec.key + '-' + n;

  /** Which kinds to try, in order: by weight, never the last one dealt (no kind twice in a row). */
  function order() {
    const last = rec.last[rec.last.length - 1] ?? null;
    const pool = KIND_IDS.filter((k) => k !== last).map((k) => ({ k, w: KINDS[k].weight }));
    const out = [];
    while (pool.length) {
      let total = 0;
      for (const p of pool) total += p.w;
      let r = rand() * total, i = 0;
      while (i < pool.length - 1 && (r -= pool[i].w) >= 0) i++;
      out.push(pool[i].k);
      pool.splice(i, 1);
    }
    return out;
  }

  function begin(h) {
    rec.serial++;
    const n = rec.serial;
    live = { ...h, n, id: payId(n), left: h.total, state: 'live', after: 0, wait: 0, strikes: 0 };
    rec.last = [...rec.last, h.kind].slice(-LAST);
    changed();
    return [{ type: 'start', h: live }];
  }

  function finish(done) {
    const h = live;
    h.state = done ? 'done' : 'missed';
    h.after = AFTER_TICKS;
    const c = rec.counts[h.kind];
    if (done) {
      c.done++; rec.done++; rec.paidCents += h.cents;
      rec.owed = [...rec.owed, { id: h.id, cents: h.cents }].slice(-OWED);
    } else { c.missed++; rec.missed++; }
    rec.log = [{ n: h.n, kind: h.kind, title: h.title, cents: done ? h.cents : 0, done }, ...rec.log].slice(0, LOG);
    rec.gap = gapOf(rec);
    changed();
    return { type: done ? 'done' : 'miss', h };
  }

  /** Try to start one now: the kinds in order() until one can be made here. */
  function deal(make) {
    for (const kind of order()) {
      let h = null;
      try { h = make(kind, rand); } catch { h = null; }
      if (h && KINDS[h.kind] && h.total > 0) return begin(h);
    }
    return null;
  }

  function step(ticks, look, make) {
    const out = [];
    const t = int(ticks);
    if (live && live.state === 'live') {
      const rush = live.kind === 'rush';
      const runs = rush ? Boolean(look.rushClock) && !live.aboard : Boolean(look.clock);
      if (runs && t > 0) live.left -= t;
      // (a rush is judged while its rider is being picked up too: its clock stands still then, the pickup counts)
      const judging = rush ? live.left > 0 || Boolean(live.aboard) : runs;
      if (look.judge && look.car && JUDGE[live.kind] && judging) {
        const said = JUDGE[live.kind](live, look, t);
        if (said) for (const s of said) {
          if (s.type === 'done') { out.push(finish(true)); break; }
          out.push({ ...s, h: live });
          changed();
        }
      }
      if (live.state === 'live' && rush && live.aboard && live.wait >= RUSH_WAIT) out.push({ ...finish(false), why: 'fare' });
      if (live.state === 'live' && live.left <= 0 && !(rush && live.aboard)) out.push(finish(false));
      return out;
    }
    if (live) {
      // (a finished one keeps its card a moment, while the HUD shows)
      if (look.clock && t > 0) live.after -= t;
      if (live.after <= 0) { live = null; version++; }
      return out;
    }
    if (look.drive && t > 0 && rec.gap > 0) { rec.gap = Math.max(0, rec.gap - t); version++; }
    if (rec.gap <= 0 && look.free && make) {
      const started = deal(make);
      if (started) return started;
      rec.gap = RETRY_TICKS;
      changed();
    }
    return out;
  }

  /** A game event: a challenge's result (a hot spot) or a fare paid (a rush). */
  function event(e) {
    if (!live || live.state !== 'live' || !e) return [];
    if (live.kind === 'hotspot' && e.type === 'challenge' && e.id === live.challenge.id && live.left > 0) {
      live.xp = Math.max(40, Math.min(250, runXp(e)));
      return [finish(true)];
    }
    if (live.kind === 'rush' && e.type === 'fare' && live.aboard && e.mode !== 'ride_along' && (live.aboard === 'any' || String(e.tripId) === live.aboard)) return [finish(true)];
    return [];
  }

  /** A photo taken: { x, z (the camera), yaw (its compass bearing, radians) }. A photo op is done when it shows its sight from near enough. */
  function photo(shot) {
    if (!live || live.state !== 'live' || live.kind !== 'photo' || live.left <= 0 || !shot) return [];
    if (!Number.isFinite(shot.x) || !Number.isFinite(shot.z) || !Number.isFinite(shot.yaw)) return [];
    const dx = live.x - shot.x, dz = live.z - shot.z, d = Math.hypot(dx, dz);
    if (d > live.r) return [{ type: 'photo-far', h: live, d }];
    const off = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, -dz) - shot.yaw), Math.cos(Math.atan2(dx, -dz) - shot.yaw)));
    // (a sight close by fills more of the frame: a wider cone near it)
    const cone = (d < 120 ? 40 : 28) * Math.PI / 180;
    if (off > cone) return [{ type: 'photo-aim', h: live }];
    return [finish(true)];
  }

  /** Start one of `kind` at once (tests and pictures): the live one, if any, goes without a count. Null when it cannot be made here. */
  function startNow(kind, make) {
    let h = null;
    try { h = make(kind, rand); } catch { h = null; }
    if (!h) return null;
    live = null;
    return begin(h);
  }

  return {
    step, event, photo, startNow,
    live: () => live,
    version: () => version,
    gap: () => rec.gap,
    /** The pay lines not yet booked: [{ id, cents }]. */
    owed: () => rec.owed.slice(),
    /** The wallet took a line: it is never asked again. */
    settled(id) { const before = rec.owed.length; rec.owed = rec.owed.filter((o) => o.id !== id); if (rec.owed.length !== before) changed(); },
    taught: () => rec.taught,
    teach() { rec.taught = true; changed(); },
    totals: () => ({ done: rec.done, missed: rec.missed, paidCents: rec.paidCents, counts: JSON.parse(JSON.stringify(rec.counts)), log: rec.log.map((l) => ({ ...l })) }),
    dirty: () => dirty,
    /** Write the record (call it seldom: on a change, at most about once a second, and on pagehide). */
    flush() {
      dirty = false;
      try { storage?.setItem(STORE_KEY, JSON.stringify(rec)); } catch { /* full or private: the session keeps it */ }
    },
    info: () => ({ serial: rec.serial, key: rec.key, gap: rec.gap, last: rec.last.slice(), done: rec.done, missed: rec.missed, paidCents: rec.paidCents, owed: rec.owed.length, counts: JSON.parse(JSON.stringify(rec.counts)) }),
  };
}
