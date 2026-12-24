// The two cold chain runs (waterfront/cold-chain): their places, the run's clock and its judge, the pay, the lines on
// the card. Pure: no DOM, no three.js, no clock, no storage; the caller passes the sim ticks and the game day.
//
//   dough    Mother Dough Run. The bakery counter on Jefferson St at the Wharf (a loaf icon, no name) sells a scoop
//            of a starter "older than the bridge" for $6; Brioche Labs, an $18-toast startup on 22nd St in Dogpatch,
//            pays for it on delivery. Keep it in its band (75 to 80 °F). The cool north and the bay breeze put it to
//            sleep, the sunny east and a long stop make it sour: inland while the city is cool, quick or by the water
//            where it is warm.
//   bricks   Compute Brick Run. A pallet of compute bricks (invented AI chips, mid burn-in) waits at Pier 30-32 on the
//            Embarcadero; Cauldron Mind's rack is at Pier 70. Keep them under 90 °C: over it they throttle and the
//            CEO calls about utilization; over 105 °C they shut down. Keep moving, ease off early, take the bay breeze.
//
// The judge: points = 70 x the share of the run in the band (under the limit) + 30 for on time (all of it at the par
// time or sooner, none 4 minutes after it). A 88, B 72, C 50, D under. Pay $30 + $60 x points / 100 in whole dollars,
// XP 60 + 240 x points / 100. The same run again on the same game day (the San Francisco calendar day) pays 75 %, then
// 50 % (XP the same, 60 at least). A run that is not delivered pays nothing and gives no XP.
import { CARGO, isGood, startCargo, stepCargo, utilization, weatherLift, zoneOf } from './thermal.mjs';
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
/** A line on the card stays this long (s) after the cargo crosses a threshold. */
export const FLASH_S = 6;

export const RUNS = Object.freeze({
  dough: Object.freeze({
    id: 'dough', title: 'Mother Dough Run', cargo: 'dough', glyph: '\u00b0F', unit: 'F',
    /** The par time (s): the short way (6.8 km) at 30 mph, with a few stops. */
    par: 540,
    /** The starter's price at the counter (cents): its own wallet line, paid when the run starts. */
    cost: 600,
    pickup: Object.freeze({ x: -2172.6, z: -1372.2, mark: Object.freeze({ x: -2171.9, z: -1367.8 }), street: 'Jefferson St', district: 'north-beach', name: 'Bakery counter', area: 'the Wharf' }),
    drop: Object.freeze({ x: 433, z: 4175.5, mark: Object.freeze({ x: 433.3, z: 4180 }), street: '22nd St', district: 'potrero-hill', name: 'Brioche Labs', area: 'Dogpatch' }),
    offer: 'A starter older than the bridge, for an $18-toast startup in Dogpatch. Keep it 75 to 80\u00a0\u00b0F.',
    near: 'A starter older than the bridge. Stop here to buy it.',
    setup: 'Cool out: the bakery packs it in its warm box.',
    button: 'Buy it \u00b7 $6',
    /** The card's words: the offer's line (one short line), the cargo's word on a phone, the drop's short name, the page's lesson. */
    card: 'Keep it 75\u201380 \u00b0F', short: 'Starter', to: 'Brioche Labs',
    tip: 'Moving air cools it; sun and long stops warm it. The bay breeze is cold, the Mission is hot.',
  }),
  bricks: Object.freeze({
    id: 'bricks', title: 'Compute Brick Run', cargo: 'bricks', glyph: '\u00b0C', unit: 'C',
    /** The par time (s): the short way (3.1 km) at 30 mph, with a few stops. */
    par: 285,
    cost: 0,
    pickup: Object.freeze({ x: 510.4, z: 1329.8, mark: Object.freeze({ x: 514.9, z: 1330 }), street: 'The Embarcadero', district: 'financial-district-south-beach', name: 'Pier 30-32', area: 'the Embarcadero' }),
    drop: Object.freeze({ x: 540.6, z: 3840.7, mark: Object.freeze({ x: 545.1, z: 3840.4 }), street: 'Illinois St', district: 'potrero-hill', name: 'Cauldron Mind rack', area: 'Pier 70' }),
    offer: 'Compute bricks mid burn-in, for Cauldron Mind\u2019s rack at Pier 70. Keep them under 90\u00a0\u00b0C.',
    near: 'A pallet of hot AI chips. Stop here to load it.',
    setup: 'Cool out: the CEO runs a bigger benchmark.',
    button: 'Load the pallet',
    card: 'Keep under 90 \u00b0C', short: 'AI chips', to: 'Cauldron Mind',
    tip: 'Keep moving and ease off early: hard stops and bumps heat the chips. The bay breeze cools them best.',
  }),
});
export const RUN_IDS = Object.freeze(Object.keys(RUNS));

/** The CEO's calls at the first throttle of a run (one by the run's serial). */
export const CEO_CALLS = Object.freeze([
  'Why is utilization under 100? The deck says 100.',
  'Every throttled second is a demo we did not give.',
  'Utilization is a culture. Drive like it.',
  'Our investors can feel a throttle from Menlo Park.',
]);

/** The pay line of a run, and the line of the starter's price. */
export const payId = (run, serial) => 'cold:' + run + '-' + serial;
export const buyId = (run, serial) => payId(run, serial) + '-buy';

/** The temperature as the card tells it: the dough and the air in °F (the game speaks mph), the chips in °C. */
export function shownTemp(run, c) {
  if (!Number.isFinite(c)) return '';
  return RUNS[run]?.unit === 'F' ? Math.round(toF(c)) + '\u00b0F' : Math.round(c) + '\u00b0C';
}

/** The weather's line on the offer (the warm box, the bigger benchmark), or null on a clear day. */
export function setupLine(run, weather) {
  const r = RUNS[run];
  return r && weatherLift(r.cargo, weather, 'middle') > 0 ? r.setup : null;
}

/** The repeat's share of the pay: 1, 0.75, 0.5 for the first, second, third and later run of the kind in a game day. */
export const repeatShare = (repeat) => REPEAT[Math.min(REPEAT.length - 1, Math.max(0, Math.floor(repeat) || 0))];

/**
 * A run starts: `serial` from the record, `repeat` the runs of this kind already delivered this game day. Plain JSON:
 * { id, serial, repeat, cargo, ticks (the run's clock, sim ticks), good (ticks in the band), zone, minT, maxT,
 *   utilSum (the chips' utilization summed per tick), throttled (ever), flash: { line, until } or null, out (ticks out
 *   of the cab), hold (ticks stopped in the drop zone) }.
 */
export function startRun(id, { serial = 1, repeat = 0 } = {}) {
  const r = RUNS[id];
  if (!r) return null;
  const cargo = startCargo(r.cargo);
  return { id, serial, repeat: Math.max(0, Math.floor(repeat) || 0), cargo, ticks: 0, good: 0, zone: zoneOf(r.cargo, cargo.t), minT: cargo.t, maxT: cargo.t,
    utilSum: 0, throttled: false, flash: null, out: 0, hold: 0, bump: 0, bumpAt: null, knocksSeen: 0 };
}

/** Knocks closer together than this (s) are one on the card (a hard stop takes a few frames). */
export const BUMP_S = 1;
/** A knock shows on the card from this much heat (°C), for this long (s). */
export const BUMP_SHOWN = 0.5;
export const BUMP_FLASH_S = 3;
const KICK_WORD = Object.freeze({ stop: 'Hard stop', landing: 'Hard landing', crash: 'Crash' });
/** The card's line for a knock: 'Hard stop: +1.8 °C, ease off sooner.' */
export function bumpLine(kick, heat) {
  const word = KICK_WORD[kick] ?? 'Knock';
  return word + ': +' + (Math.round(heat * 10) / 10).toFixed(1) + ' \u00b0C' + (kick === 'stop' ? ', ease off sooner.' : '.');
}

const DOUGH_ORDER = ['asleep', 'cold', 'good', 'warm', 'sour'];
/** The line when the cargo crosses from zone `from` to `to` (both of zoneOf), or null. */
export function crossLine(run, from, to, t) {
  if (from === to || !to || to === 'ruined') return null;
  if (run === 'dough') {
    const up = DOUGH_ORDER.indexOf(to) > DOUGH_ORDER.indexOf(from);
    if (to === 'asleep') return 'It\u2019s falling asleep: out of the breeze, ease off.';
    if (to === 'cold') return up ? 'It\u2019s waking up.' : 'Cooling off: stay inland, ease off.';
    if (to === 'good') return 'Back in its band.';
    if (to === 'warm') return up ? 'Getting warm: keep moving, find the breeze.' : 'Less sour now.';
    if (to === 'sour') return 'It\u2019s going sour: speed up, take the bay.';
    return null;
  }
  if (to === 'throttle') return 'Throttling: ' + utilization(t) + ' % utilization.';
  if (to === 'warm') return from === 'throttle' ? 'Out of throttle.' : 'Running warm: keep the air moving.';
  if (to === 'cool') return 'Cool again.';
  return null;
}

/**
 * Step run `s` by `ticks` sim ticks in `env` (thermal.mjs stepCargo: air, sun, wind, speed, lift, accel, landing,
 * hits). Counts the clock and the ticks in the band. Returns what happened: null, or { line } when the cargo crossed a
 * threshold (the card shows it for FLASH_S), with `call` set at the run's first throttle (the CEO's call) and `ruined`
 * when the cargo is lost.
 */
export function stepRun(s, env, ticks) {
  if (!s || !(ticks > 0)) return null;
  const r = RUNS[s.id], c = r.cargo;
  stepCargo(s.cargo, env, ticks);
  const t = s.cargo.t;
  s.ticks += ticks;
  // (a knock shows on the card, unless a threshold's line is showing: the knocks of one stop add up)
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
  if (zone === s.zone) return null;
  const from = s.zone;
  s.zone = zone;
  if (zone === 'ruined') return { ruined: true, line: null };
  const line = crossLine(s.id, from, zone, t);
  const out = { line };
  if (zone === 'throttle' && !s.throttled) { s.throttled = true; out.call = CEO_CALLS[(s.serial - 1) % CEO_CALLS.length]; }
  if (line) s.flash = { line, until: s.ticks + FLASH_S * TICKS_PER_S };
  return out;
}

/** The run's clock (s), the time left to the par (s, negative when late). */
export const runSeconds = (s) => (s?.ticks ?? 0) / TICKS_PER_S;
export const timeLeft = (s) => RUNS[s.id].par - runSeconds(s);
/** The line the card shows now (a threshold just crossed), or null. */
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
    out.detail = s.id === 'dough' ? 'No toast today.' : 'The rack stays empty.';
    return out;
  }
  const onTime = late <= 0 ? 1 : Math.max(0, 1 - late / LATE_S);
  const points = Math.round(70 * inBand + 30 * onTime);
  const share = out.share;
  out.points = points;
  out.grade = gradeOf(points);
  out.cents = Math.round(((PAY.least + ((PAY.most - PAY.least) * points) / 100) * share) / 100) * 100;
  out.xp = Math.max(XP.least, Math.round((XP.least + ((XP.most - XP.least) * points) / 100) * share));
  out.line = gradeLine(s.id, out.grade, out);
  out.detail = s.id === 'dough'
    ? 'Toast at $' + out.price + ' a slice' + (late >= 60 ? ': aged ' + Math.floor(late / 60) + ' min longer.' : '.')
    : out.utilization + ' % utilization on the way' + (s.throttled ? '.' : ', never throttled.');
  return out;
}

function gradeLine(run, grade, o) {
  if (run === 'dough') {
    return {
      A: 'A perfect rise. The founders frame the receipt.',
      B: 'A good rise. Brioche Labs calls it artisanal.',
      C: 'A tired rise. Brioche Labs calls it rustic.',
      D: 'It barely rose. Brioche Labs calls it flatbread.',
    }[grade];
  }
  return {
    A: 'Racked and running. The CEO is thrilled.',
    B: 'Racked. The CEO calls the throttle a rounding error.',
    C: 'Racked, a little cooked. The CEO books a postmortem.',
    D: 'Racked, well done. The CEO blames the fog.',
  }[grade];
}

/** The line of a run that did not end at the drop. */
export function overLine(run, why, t) {
  if (why === 'ruined') {
    if (run === 'bricks') return 'Thermal shutdown. The CEO calls it a learning.';
    return t < CARGO.dough.band[0] ? 'Dormant. Brioche Labs calls it a cold start.' : 'Too sour to save. Brioche Labs pivots to crackers.';
  }
  const what = run === 'dough' ? 'The starter' : 'The pallet';
  if (why === 'race') return what + ' does not race. The run is over.';
  if (why === 'run') return what + ' sits out the Playground run. The run is over.';
  return what + ' sat alone in the cab too long. The run is over.';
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
