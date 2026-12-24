// The two cold chain runs (waterfront/cold-chain): their places, the run's clock and its judge, the pay, the lines on
// the card. Pure: no DOM, no three.js, no clock, no storage; the caller passes the sim ticks and the game day.
//
//   dough    Mother Dough Run. The bakery counter on Jefferson St at the Wharf (a loaf icon, no name) sells a scoop
//            of a starter "older than the bridge" for $6; Brioche Labs, an $18-toast startup by South Park, pays for it
//            on delivery. Keep it in its band (74 to 81 °F): a sprint cools it, a stop warms it, so the throttle is the
//            thermostat. The bay breeze is cold, the south is hot.
//   bricks   Compute Brick Run. A pallet of compute bricks (invented AI chips, mid burn-in) waits at Pier 30-32 on the
//            Embarcadero; Cauldron Mind's rack is at Pier 70. Keep them under 90 °C: over it they throttle and the
//            CEO shouts; over 105 °C they shut down. Keep moving, ease off early, take the bay breeze.
//
// The road is never quiet: every half minute or so something happens to the cargo (EVENTS: a fog bank cools the starter, a
// steam vent warms it, the CEO runs one more benchmark on the chips), a jolt the driver answers with the throttle. They
// come from the run's serial, so a run is the same each time it is played back.
//
// The words: the card has one short line at a time, an order for the next few seconds (orderLine: "Slow down", "Speed
// up", "Just right"), or for a moment what just happened (a knock, the CEO). Nothing to read, only something to do.
//
// The judge: points = 70 x the share of the run in the band (under the limit) + 30 for on time (all of it at the par
// time or sooner, none 4 minutes after it). A 88, B 72, C 50, D under. Pay $30 + $60 x points / 100 in whole dollars,
// XP 60 + 240 x points / 100. The same run again on the same game day (the San Francisco calendar day) pays 75 %, then
// 50 % (XP the same, 60 at least). A run that is not delivered pays nothing and gives no XP.
import { CARGO, isGood, startCargo, stepCargo, utilization, zoneOf } from './thermal.mjs';
import { toF } from './climate.mjs';

export const TICKS_PER_S = 60;
/** The cab stops this near a stop point (metres) for the offer and the drop. */
export const REACH_M = 16;
/** Slower than this (m/s) the cab is stopped. */
export const STOP_SPEED = 2;
/** Stopped in the drop zone this long (s), the cargo is handed over (a roll-through is not a delivery). */
export const DROP_HOLD_S = 1;
/** Out of the cab longer than this (s) and the run is over. */
export const LEAVE_S = 60;
/** The first time the cab comes this near a pickup (metres), a note tells what it is. */
export const NEAR_M = 140;
/** Late by this much (s), the on-time points are gone. */
export const LATE_S = 240;
/** The pay of a run (cents) and its XP. */
export const PAY = Object.freeze({ least: 3000, most: 9000 });
export const XP = Object.freeze({ least: 60, most: 300 });
/** The pay of the same run on the same game day: the first, the second, the third and after. */
export const REPEAT = Object.freeze([1, 0.75, 0.5]);
/** The grades and the points they need. */
export const GRADES = Object.freeze([['A', 88], ['B', 72], ['C', 50], ['D', 0]]);
/** The run's first line, and the CEO's shout, stay on the card this long (s). */
export const FLASH_S = 4;

export const RUNS = Object.freeze({
  dough: Object.freeze({
    id: 'dough', title: 'Mother Dough Run', cargo: 'dough', glyph: '\u00b0F', unit: 'F',
    /** The par time (s): the short way (4.2 km, 2.6 miles) at 30 mph, with a few stops. */
    par: 330,
    /** The starter's price at the counter (cents): its own wallet line, paid when the run starts. */
    cost: 600,
    pickup: Object.freeze({ x: -2172.6, z: -1372.2, mark: Object.freeze({ x: -2171.9, z: -1367.8 }), street: 'Jefferson St', district: 'north-beach', name: 'Bakery counter', area: 'the Wharf' }),
    drop: Object.freeze({ x: -100.3, z: 1626.9, mark: Object.freeze({ x: -97.3, z: 1629.8 }), street: 'South Park', district: 'financial-district-south-beach', name: 'Brioche Labs', area: 'South Park' }),
    /** The words: the page's line, the offer's line, the run's first line, the button, the cargo's word in the record, the page's lesson. */
    offer: 'A starter older than the bridge, for an $18-toast startup.',
    card: 'Deliver the dough warm', go: 'Keep it green', button: 'Buy $6', short: 'Starter',
    tip: 'a sprint cools it, a stop warms it.',
  }),
  bricks: Object.freeze({
    id: 'bricks', title: 'Compute Brick Run', cargo: 'bricks', glyph: '\u00b0C', unit: 'C',
    /** The par time (s): the short way (3.1 km, 1.9 miles) at 30 mph, with a few stops. */
    par: 240,
    cost: 0,
    pickup: Object.freeze({ x: 510.4, z: 1329.8, mark: Object.freeze({ x: 514.9, z: 1330 }), street: 'The Embarcadero', district: 'financial-district-south-beach', name: 'Pier 30-32', area: 'the Embarcadero' }),
    drop: Object.freeze({ x: 540.6, z: 3840.7, mark: Object.freeze({ x: 545.1, z: 3840.4 }), street: 'Illinois St', district: 'potrero-hill', name: 'Cauldron Mind rack', area: 'Pier 70' }),
    offer: 'Hot AI chips, for Cauldron Mind\u2019s rack.',
    card: 'Keep the chips cool', go: 'Keep moving!', button: 'Load', short: 'AI chips',
    tip: 'keep moving; hard stops and bumps heat them.',
  }),
});
export const RUN_IDS = Object.freeze(Object.keys(RUNS));

/** What the CEO shouts at the first throttle of a run (one by the run's serial). */
export const CEO_CALLS = Object.freeze(['My demo!', 'My IPO!', 'My bonus!', 'My exit!']);

/** The pay line of a run, and the line of the starter's price. */
export const payId = (run, serial) => 'cold:' + run + '-' + serial;
export const buyId = (run, serial) => payId(run, serial) + '-buy';

/** The temperature as the card tells it: the dough and the air in °F (the game speaks mph), the chips in °C. */
export function shownTemp(run, c) {
  if (!Number.isFinite(c)) return '';
  return RUNS[run]?.unit === 'F' ? Math.round(toF(c)) + '\u00b0F' : Math.round(c) + '\u00b0C';
}

/** The repeat's share of the pay: 1, 0.75, 0.5 for the first, second, third and later run of the kind in a game day. */
export const repeatShare = (repeat) => REPEAT[Math.min(REPEAT.length - 1, Math.max(0, Math.floor(repeat) || 0))];

/**
 * A run starts: `serial` from the record, `repeat` the runs of this kind already delivered this game day, `say` to open
 * with the run's first line. Plain JSON:
 * { id, serial, repeat, cargo, ticks (the run's clock, sim ticks), good (ticks in the band), zone, minT, maxT,
 *   utilSum (the chips' utilization summed per tick), throttled (ever), flash: { line, until } or null, out (ticks out
 *   of the cab), hold (ticks stopped in the drop zone), next (the tick of the next event), events (how many so far),
 *   push (the jolt going in now: { rate, left }) or null }.
 */
export function startRun(id, { serial = 1, repeat = 0, say = false } = {}) {
  const r = RUNS[id];
  if (!r) return null;
  const cargo = startCargo(r.cargo);
  return { id, serial, repeat: Math.max(0, Math.floor(repeat) || 0), cargo, ticks: 0, good: 0, zone: zoneOf(r.cargo, cargo.t), minT: cargo.t, maxT: cargo.t,
    utilSum: 0, throttled: false, flash: say ? { line: r.go, until: FLASH_S * TICKS_PER_S } : null, out: 0, hold: 0, bump: 0, bumpAt: null, knocksSeen: 0,
    next: FIRST_JOLT_S * TICKS_PER_S, events: 0, push: null };
}

/** Knocks closer together than this (s) are one on the card (a hard stop takes a few frames). */
export const BUMP_S = 1;
/** A knock shows on the card from this much heat (°C), for this long (s). */
export const BUMP_SHOWN = 0.5;
export const BUMP_FLASH_S = 3;
const KICK_WORD = Object.freeze({ stop: 'Hard stop!', landing: 'Landing!', crash: 'Crash!' });
/** The card's line for a knock: 'Hard stop! +2\u00b0' (the unit stands beside it, on the temperature). */
export const bumpLine = (kick, heat) => (KICK_WORD[kick] ?? 'Bump!') + ' +' + Math.max(1, Math.round(heat)) + '\u00b0';

/**
 * What happens to the cargo on the way: `words` on the card and `heat` (°C) over JOLT_S. The starter's come from both
 * sides (SIDES), each strong enough to push it from the middle of the green over its edge, so each asks for the throttle;
 * the chips only ever get hotter.
 */
export const EVENTS = Object.freeze({
  dough: Object.freeze([
    Object.freeze([['Fog bank!', -2.4], ['Bay gust!', -2.4], ['Freezer!', -2.7]]),
    Object.freeze([['Steam vent!', 2.4], ['Pizza oven!', 2.7], ['Taco truck!', 2.4]]),
  ]),
  bricks: Object.freeze([Object.freeze([['Benchmark!', 4], ['Live demo!', 4], ['Big update!', 3], ['CEO mining!', 5]])]),
});
/** The starter's sides in turn, cold (0) or hot (1), now and then the same one twice: a driver who answers none of them
 * is out of the green before long (simulated: 79 points on average at a steady 40 mph, 85 for who answers the card). */
const SIDES = '11010010';
/** A jolt's length (s), the first one after the start and the time between two (s, at least and at most). */
export const JOLT_S = 2;
export const FIRST_JOLT_S = 14;
export const JOLT_EVERY_S = Object.freeze([20, 32]);
/** The run's own chance: a number in [0, 1) from its serial and the count `n` (no Math.random: the same run again). */
function chance(serial, n) {
  let h = Math.imul(serial ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(n + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}
/** Event number `n` of run `id`: { words, heat, wait (s until the next) }. */
export function eventOf(id, serial, n) {
  const sides = EVENTS[id], list = sides.length > 1 ? sides[Number(SIDES[(n + serial * 3) % SIDES.length])] : sides[0];
  const [words, heat] = list[Math.floor(chance(serial, 2 * n) * list.length)];
  return { words, heat, wait: JOLT_EVERY_S[0] + chance(serial, 2 * n + 1) * (JOLT_EVERY_S[1] - JOLT_EVERY_S[0]) };
}
/** What the card says of an event, its heat in the run's own unit: 'Fog bank! −3°'. */
export const eventLine = (run, words, heat) => words + ' ' + (heat < 0 ? '\u2212' : '+') + Math.round(Math.abs(heat) * (RUNS[run].unit === 'F' ? 1.8 : 1)) + '\u00b0';

/** An order looks this far ahead (s): it comes before the cargo leaves its range, while there is time to act on it. */
export const AHEAD_S = 5;
/** Faster than this (m/s, 45 mph) "Speed up" is no help any more: the breeze by the water is. */
const FAST = 20;
/**
 * The one line on the card: what to do now for cargo `t` °C that changes by `rate` °C a minute, at `speed` m/s. Once the
 * cargo comes back toward its range the order says so, so the player sees that it works. `last`: the line before; the
 * starter's order holds until the needle is near the middle of the green, ready for the next jolt from either side.
 */
const COOLING = new Set(['Speed up', 'Hot! Speed up', 'Cooling down', 'Go by the bay']), WARMING = new Set(['Slow down', 'Cold! Slow down', 'Warming up']);
export function orderLine(run, t, rate = 0, speed = 0, last = '') {
  const soon = t + (rate / 60) * AHEAD_S;
  if (run === 'dough') {
    const [lo, hi] = CARGO.dough.band;
    if (t > hi) return soon < t - 0.05 ? 'Cooling down' : speed > FAST ? 'Go by the bay' : 'Hot! Speed up';
    if (t < lo) return soon > t + 0.05 ? 'Warming up' : 'Cold! Slow down';
    if (soon > hi) return 'Speed up';
    if (soon < lo) return 'Slow down';
    const mid = (lo + hi) / 2, near = (hi - lo) / 6;
    if (COOLING.has(last) && t > mid + near) return soon < t ? 'Cooling down' : 'Speed up';
    if (WARMING.has(last) && t < mid - near) return soon > t ? 'Warming up' : 'Slow down';
    return 'Just right';
  }
  const c = CARGO.bricks;
  if (t > c.limit) return soon < t - 0.05 ? 'Cooling down' : 'Hot! Speed up';
  if (soon > c.warm) return soon < t - 0.05 ? 'Cooling down' : speed > FAST ? 'Go by the bay' : 'Speed up';
  return 'Nice and cool';
}

/**
 * Step run `s` by `ticks` sim ticks in `env` (thermal.mjs stepCargo: air, sun, wind, speed, lift, accel, landing,
 * hits). Counts the clock and the ticks in the band. Returns what happened: null, or { zone } when the cargo crossed into
 * another zone, with `jolt` when something happened on the way (eventOf), with `call` set at the run's first throttle (what the CEO shouts: the card shows it for FLASH_S) and
 * `ruined` when the cargo is lost.
 */
export function stepRun(s, env, ticks) {
  if (!s || !(ticks > 0)) return null;
  const r = RUNS[s.id], c = r.cargo;
  stepCargo(s.cargo, env, ticks);
  s.ticks += ticks;
  // (what happens on the way: a jolt starts at its time, and its heat goes in over JOLT_S)
  let jolt = null;
  if (s.ticks >= s.next) {
    jolt = eventOf(s.id, s.serial, s.events++);
    s.push = { rate: jolt.heat / (JOLT_S * TICKS_PER_S), left: JOLT_S * TICKS_PER_S };
    s.next = s.ticks + Math.round(jolt.wait * TICKS_PER_S);
    if (!flashLine(s) || s.flash.bump) s.flash = { line: eventLine(s.id, jolt.words, jolt.heat), until: s.ticks + BUMP_FLASH_S * TICKS_PER_S };
  }
  if (s.push) {
    const n = Math.min(ticks, s.push.left);
    s.cargo.t += s.push.rate * n;
    s.push.left -= n;
    if (s.push.left <= 0) s.push = null;
  }
  const t = s.cargo.t;
  // (a knock shows on the card, unless the CEO is shouting: the knocks of one stop add up)
  const knocked = s.cargo.knocks - (s.knocksSeen ?? 0);
  if (knocked > 0) {
    s.knocksSeen = s.cargo.knocks;
    s.bump = (s.bumpAt !== null && s.ticks - s.bumpAt <= BUMP_S * TICKS_PER_S + ticks ? s.bump : 0) + knocked;
    s.bumpAt = s.ticks;
    if (s.bump >= BUMP_SHOWN && (!flashLine(s) || s.flash.bump)) s.flash = { line: bumpLine(s.cargo.kick, s.bump), until: s.ticks + BUMP_FLASH_S * TICKS_PER_S, bump: true };
  }
  if (isGood(c, t)) s.good += ticks;
  if (t < s.minT) s.minT = t;
  if (t > s.maxT) s.maxT = t;
  if (c === 'bricks') s.utilSum += utilization(t) * ticks;
  const zone = zoneOf(c, t);
  if (zone === s.zone) return jolt ? { zone, jolt } : null;
  s.zone = zone;
  if (zone === 'ruined') return { zone, ruined: true };
  const out = { zone };
  if (jolt) out.jolt = jolt;
  if (zone === 'throttle' && !s.throttled) {
    s.throttled = true;
    out.call = CEO_CALLS[(s.serial - 1) % CEO_CALLS.length];
    s.flash = { line: 'CEO: \u201c' + out.call + '\u201d', until: s.ticks + FLASH_S * TICKS_PER_S };
  }
  return out;
}

/** The run's clock (s), the time left to the par (s, negative when late). */
export const runSeconds = (s) => (s?.ticks ?? 0) / TICKS_PER_S;
export const timeLeft = (s) => RUNS[s.id].par - runSeconds(s);
/** The line the card shows now in place of the order (the first line, a knock, the CEO), or null. */
export const flashLine = (s) => (s?.flash && s.ticks < s.flash.until ? s.flash.line : null);

/** The grade of `points` (0 to 100). */
export function gradeOf(points) {
  for (const [g, least] of GRADES) if (points >= least) return g;
  return 'D';
}

/** Brioche Labs' price per slice (dollars): $18, and $1 more for each whole minute late ("aged longer"). */
export const slicePrice = (late) => 18 + (late > 0 ? Math.floor(late / 60) : 0);

/**
 * The run is over: delivered (stopped at the drop) or not (`why`: 'ruined', 'left' (out of the cab too long), 'race',
 * 'run' (a Playground run)). The result: { id (the pay line), run, title, delivered, grade, points, cents, xp, inBand
 * (0 to 1), seconds, late (s), temp (°C), repeat, share, why, line, detail, price (dough, $ a slice), utilization
 * (bricks, %, the run's mean) }.
 */
export function endRun(s, { delivered = false, why = null } = {}) {
  const r = RUNS[s.id];
  const seconds = Math.round(runSeconds(s));
  const late = Math.max(0, seconds - r.par);
  const inBand = s.ticks > 0 ? s.good / s.ticks : 0;
  const t = s.cargo.t;
  const out = {
    id: payId(s.id, s.serial), run: s.id, title: r.title, delivered: Boolean(delivered), grade: null, points: 0, cents: 0, xp: 0,
    inBand: Math.round(inBand * 100) / 100, seconds, late, temp: Math.round(t * 10) / 10, repeat: s.repeat, share: repeatShare(s.repeat),
    why: delivered ? null : why ?? 'left', line: '', detail: '',
  };
  if (s.id === 'dough') out.price = slicePrice(late);
  else out.utilization = s.ticks > 0 ? Math.round(s.utilSum / s.ticks) : 100;
  if (!delivered) {
    out.line = overLine(s.id, out.why, t);
    out.detail = 'No pay';
    return out;
  }
  const onTime = late <= 0 ? 1 : Math.max(0, 1 - late / LATE_S);
  const points = Math.round(70 * inBand + 30 * onTime);
  const share = out.share;
  out.points = points;
  out.grade = gradeOf(points);
  out.cents = Math.round(((PAY.least + ((PAY.most - PAY.least) * points) / 100) * share) / 100) * 100;
  out.xp = Math.max(XP.least, Math.round((XP.least + ((XP.most - XP.least) * points) / 100) * share));
  out.line = gradeLine(s.id, out.grade);
  out.detail = s.id === 'dough' ? 'Toast is $' + out.price + ' a slice' : out.utilization + ' % utilization';
  return out;
}

function gradeLine(run, grade) {
  if (run === 'dough') return { A: 'Perfect rise', B: 'Good rise', C: 'Sold as \u201crustic\u201d', D: 'Sold as flatbread' }[grade];
  return { A: 'Racked. The CEO weeps.', B: 'Racked, barely cooked', C: 'Racked, medium rare', D: 'Racked, well done' }[grade];
}

/** The line of a run that did not end at the drop. */
export function overLine(run, why, t) {
  if (why === 'ruined') return run === 'bricks' ? 'Thermal shutdown' : t < CARGO.dough.band[0] ? 'It fell asleep' : 'It went sour';
  if (why === 'race') return 'No racing with cargo';
  if (why === 'run') return 'Cargo sits this one out';
  return 'You left the cargo';
}

// ---------------------------------------------------------------- the game day (copied from angel/days.mjs)
const ZONE = 'America/Los_Angeles';
const DAY = 86_400_000;
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
/** The San Francisco calendar day of an instant (epoch ms): "2026-12-23". */
export function sfDay(ms) {
  const p = Object.fromEntries(dayFormat.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
/** The game day (days since 1970-01-01 of the San Francisco calendar day) of an instant. */
export function gameDay(ms) {
  const [y, m, d] = sfDay(ms).split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY);
}
