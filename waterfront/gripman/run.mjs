// A run at the grip: the judge (pure, plain JSON, fixed ticks; no DOM, no clock).
//
//   const run = createRun({ route, leg, serial, s, mode, table });      the player took the grip
//   const events = stepRun(run, sample, ticks);                          once a frame: what happened since the last one
//   endRun(run, 'off')                                                    let go early (stepped off, a reset)
//   result(run)                                                           at the end: score, medal, pay, XP
// sample = { s, v, grip, bells, mode, hold, table }: the player's car (cable-car pose(id): s, v, mode, hold, table) and
// the game's tram state (grip, bells). A frame can hold many sim ticks (60 a second; a test steps 600 at once), so every
// rule reads the stretch of line from the last sample to this one, never one exact metre.
//
// The rules:
//   start   a run begun on a turntable, or within FULL_WITHIN metres of the leg's start, is a full run: every goal of the
//           leg, a medal, the full pay. One picked up mid-line scores the goals still ahead and pays its share of the
//           leg; under MIN_SHARE of the leg it scores nothing (a few metres to the table is not a run).
//   stop    the car stands still (v < 0.15) from 6 m before the stop's mark to 4 m after it; the riders get on and off
//           (dwellSeconds); then it goes. Off by more than 3 m: 85 %. Gone before the riders were done: 40 % and up.
//   bell    the player's bell count goes up within 40 m before a corner (3 m after it still counts): one ring, one corner.
//   let-go  the grip is off as the car passes the mark (at either end of the stretch: a coarse frame is given the benefit),
//           or the car stands with the grip off at the plate (up to LETGO_PLATE short of the mark). Through the mark with
//           the grip on and off again within LETGO_LATE metres: a late let-go (LATE_Q). Held past that: missed. The game's
//           car has no gravity: with the grip off it slows at 1.6 m/s², so from cable speed it glides 5.6 m. A gripman who
//           lets go too early stops short, takes the grip a moment and lets go again.
//   brakes  a hard stop is a slow-down of 2.1 m/s² or more over 12 ticks from 1.2 m/s or more. The player's own let-go
//           slows the car at 1.6 m/s²: only the line's track brake (something on the rails, the car ahead) is that hard,
//           and a gripman who lets go in time never meets it. Three hard stops take the whole part.
//   clock   sim ticks since the car left the table (or the grip was taken), less the ticks the line held the car (a red
//           signal, the car ahead, the terminal zone, something on the rails, a race; and the line's own dwell, when a
//           run is picked up at a stop where the car still stands for its riders) and HOLD_GRACE seconds for the
//           slow-down and the pick-up of each hold. The schedule: the distance at cable speed, each stop's riders and its
//           slow-down and pick-up, each let-go, and some slack. 90 s late takes the whole part.
// The score starts at 100 and loses what each goal missed, so the card always shows what the run is worth now.
import { BELL_AFTER, BELL_BEFORE, CABLE, COAST, GRIP, LEGS, STOP_AFTER, STOP_BEFORE, chooseRiders, dwellSeconds, legGoals, legSpan } from './goals.mjs';

/** The parts of the score (they add up to 100; a part with no goal on this run is shared out among the others). */
export const WEIGHTS = Object.freeze({ stop: 35, letgo: 25, bell: 20, smooth: 10, time: 10 });
export const MEDALS = Object.freeze([['gold', 90], ['silver', 75], ['bronze', 55]]);
/** A full leg pays this (cents), by score. */
export const PAY = Object.freeze({ least: 2000, most: 6000 });
/** XP for a full leg, by score (the career keeps a grip event between 60 and 300). */
export const XP_RANGE = Object.freeze({ least: 60, most: 300 });
/** A run that starts this near the leg's start (m) is a full run. */
export const FULL_WITHIN = 40;
/** A run shorter than this share of its leg scores nothing. */
export const MIN_SHARE = 0.15;
/** The line's holds that stop the clock (cable-car/service.mjs car.hold). */
export const HELD = Object.freeze(['signal', 'car', 'zone', 'obstacle', 'race']);
export const STOPPED_V = 0.15;
export const MOVING_V = 0.3;
export const HARD = Object.freeze({ ticks: 12, from: 1.2, decel: 2.1 });
/** Seconds the schedule gives each stop on top of its riders (the slow-down and the pick-up), each let-go, and the slack. */
export const SCHEDULE = Object.freeze({ stop: 7, letgo: 6, slack: 25, share: 0.06 });
/** A car standing with the grip off up to this far short of the let-go mark is at the plate (m). */
export const LETGO_PLATE = 1;
/** Through the mark with the grip on: let go within this many metres for a late let-go, worth LATE_Q of the goal. */
export const LETGO_LATE = 3;
export const LATE_Q = 0.6;
/** Seconds the clock forgives for each time the line held the car (its slow-down to the hold and its pick-up after). */
export const HOLD_GRACE = 7;
/** Seconds late that take the whole time part. */
export const LATE_ALL = 90;
const TICKS = 60;

const NONE = Object.freeze([]);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * A new run. route: cable-car/route.mjs buildCableRoute; leg: 'outbound' | 'inbound'; serial: the run's number (its
 * riders and its pay line); s, mode, table: the car now (on a table the run waits for it to roll off).
 */
export function createRun({ route, leg, serial, s, mode = 'run', table = null, bells = 0, grip = false, cached = null }) {
  const goals = cached ?? legGoals(route, leg);
  const span = legSpan(route, leg);
  const onTable = mode === 'table';
  const from = onTable ? span.from : clamp(s, span.from, span.to);
  const full = onTable || from - span.from <= FULL_WITHIN;
  const riders = chooseRiders(goals, serial);
  const list = [];
  // (a full run asks every goal; one picked up mid-line, the goals still ahead)
  const ahead = (gs, margin) => full || gs > from + margin;
  for (const st of riders.stops) if (ahead(st.s, 2)) list.push({ kind: 'stop', s: st.s, name: st.name, on: st.on, off: st.off, need: Math.round(dwellSeconds(st.on + st.off) * TICKS), boarded: 0, at: null, ready: false, state: 'open', q: 0, pts: 0 });
  for (const b of goals.bells) if (ahead(b.s, BELL_AFTER)) list.push({ kind: 'bell', s: b.s, name: b.name, state: 'open', q: 0, pts: 0 });
  for (const l of goals.letgos) if (ahead(l.s, 1)) list.push({ kind: 'letgo', s: l.s, name: l.name, id: l.id, why: l.why, held: false, state: 'open', q: 0, pts: 0 });
  list.sort((a, b) => a.s - b.s || (a.kind === 'stop' ? -1 : 1));
  const count = { stop: 0, letgo: 0, bell: 0 };
  for (const g of list) count[g.kind]++;
  // (the parts this run has: a part with no goal gives its weight to the others)
  let sum = WEIGHTS.smooth + WEIGHTS.time;
  for (const k of ['stop', 'letgo', 'bell']) if (count[k]) sum += WEIGHTS[k];
  const weights = {};
  for (const k of Object.keys(WEIGHTS)) weights[k] = (k === 'smooth' || k === 'time' || count[k]) ? (WEIGHTS[k] * 100) / sum : 0;
  for (const g of list) g.pts = weights[g.kind] / count[g.kind];
  const length = span.to - from;
  const run = {
    serial, leg, full, from, to: span.to, legLength: span.length, length, share: length / span.length,
    phase: onTable ? 'table' : 'run', why: null,
    goals: list, first: 0, count, weights, aboard: riders.aboard,
    schedule: 0, clock: 0, held: 0, holds: 0, holding: false,
    s: from, v: onTable ? 0 : null, grip: Boolean(grip), bells: bells | 0,
    hard: 0, armed: true, win: { t: 0, v0: 0 }, rings: 0, spare: 0, lost: 0, late: false,
    done: { stop: 0, letgo: 0, bell: 0 }, served: 0, moved: 0,
  };
  run.schedule = scheduleTicks(run);
  return run;
}

/** The time budget (ticks) from the run's start to cycle distance s (to the end when s is omitted). */
export function scheduleTicks(run, s = run.to) {
  const upTo = clamp(s, run.from, run.to);
  let secs = (upTo - run.from) / CABLE;
  for (const g of run.goals) {
    if (g.s > upTo) break;
    if (g.kind === 'stop') secs += g.need / TICKS + SCHEDULE.stop;
    else if (g.kind === 'letgo') secs += SCHEDULE.letgo;
  }
  const f = run.length > 0 ? (upTo - run.from) / run.length : 1;
  const base = run.length / CABLE;
  return Math.round((secs + f * (SCHEDULE.slack + SCHEDULE.share * base)) * TICKS);
}

/** Seconds behind the schedule now (0 when on time). */
export function lateSeconds(run) {
  return Math.max(0, (run.clock - run.held - scheduleTicks(run, run.s)) / TICKS - run.holds * HOLD_GRACE);
}

function resolve(run, g, state, q, out) {
  g.state = state;
  g.q = q;
  run.lost += g.pts * (1 - q);
  if (state === 'done' || state === 'served') run.done[g.kind]++;
  while (run.first < run.goals.length && run.goals[run.first].state !== 'open') run.first++;
  out.push({ type: g.kind, state, goal: g });
}

/** One sample of the car. Returns what happened ([] when nothing did): { type, state?, goal?, ... }. */
export function stepRun(run, x, n) {
  if (run.phase === 'done' || run.phase === 'over' || !x) return NONE;
  let ticks = Math.max(0, n | 0);
  let out = null;
  const say = (e) => { (out ??= []).push(e); };
  if (run.phase === 'table') {
    run.grip = Boolean(x.grip);
    if (x.mode === 'table') { run.spare += Math.max(0, (x.bells | 0) - run.bells); run.bells = x.bells | 0; return NONE; }
    // (rolled off onto the leg: a car somewhere else was moved by a reset)
    if (Math.abs(x.s - run.from) > 30) return endRun(run, 'reset');
    run.phase = 'run';
    run.s = run.from;
    run.v = 0;
    // (the frame that sees the car off the table counts only the ticks it can have rolled, from rest at GRIP m/s²:
    // a long frame does not put the turntable's own time on the clock)
    ticks = Math.min(ticks, Math.ceil((Math.max(0, x.v ?? 0) / GRIP) * TICKS) + 1);
    say({ type: 'rolled' });
  }
  const s0 = run.s, s1 = x.mode === 'table' ? run.to : x.s;
  // A reset (the line placed the cars again) or a jump no car can make.
  if (x.mode === 'table' && x.table?.id !== LEGS[run.leg].to) return endRun(run, 'reset');
  if (s1 < s0 - 1 || s1 - s0 > 12 + ((CABLE * 1.3 * ticks) / TICKS)) return endRun(run, 'reset');
  run.clock += ticks;
  const holding = (HELD.includes(x.hold) && x.v < 0.2) || x.mode === 'dwell';
  if (holding) run.held += ticks;
  if (holding && !run.holding) run.holds++;
  run.holding = holding;

  // The bell: each ring counts for the first corner whose stretch the car was in.
  const rang = Math.max(0, (x.bells | 0) - run.bells);
  run.bells = x.bells | 0;
  let rings = rang;
  if (rings > 0) {
    run.rings += rings;
    for (let i = run.first; i < run.goals.length; i++) {
      const g = run.goals[i];
      if (rings <= 0) break;
      if (g.kind !== 'bell' || g.state !== 'open') continue;
      if (g.s - BELL_BEFORE > s1 + 0.5) break;
      if (g.s + BELL_AFTER < s0) continue;
      resolve(run, g, 'done', 1, out ??= []);
      rings--;
    }
    run.spare += rings;
  }
  const gripNow = Boolean(x.grip), gripBefore = run.grip;
  for (let i = run.first; i < run.goals.length; i++) {
    const g = run.goals[i];
    if (g.state !== 'open') continue;
    if (g.s - STOP_BEFORE - BELL_BEFORE > s1) break;
    if (g.kind === 'letgo') {
      if (!g.held) {
        if (g.s > s0 && g.s <= s1) {
          if (!gripNow || !gripBefore) resolve(run, g, 'done', 1, out ??= []);
          else { g.held = true; say({ type: 'held', goal: g }); }
        } else if (!gripNow && x.v < STOPPED_V && s1 <= g.s && s1 >= g.s - LETGO_PLATE) resolve(run, g, 'done', 1, out ??= []);
      }
      if (g.held && g.state === 'open') {
        if (!gripNow && s1 <= g.s + LETGO_LATE) resolve(run, g, 'late', LATE_Q, out ??= []);
        else if (s1 > g.s + LETGO_LATE) resolve(run, g, 'missed', 0, out ??= []);
      }
    } else if (g.kind === 'bell') {
      if (g.s + BELL_AFTER < s1) resolve(run, g, 'missed', 0, out ??= []);
    } else if (g.kind === 'stop') {
      const inWindow = s1 >= g.s - STOP_BEFORE && s1 <= g.s + STOP_AFTER;
      if (inWindow && x.v < STOPPED_V && x.mode !== 'table') {
        if (g.at === null) { g.at = s1; say({ type: 'stopped', goal: g }); }
        g.boarded = Math.min(g.need, g.boarded + ticks);
        if (!g.ready && g.boarded >= g.need) { g.ready = true; say({ type: 'aboard', goal: g }); }
      }
      const gone = s1 > g.s + STOP_AFTER || x.mode === 'table';
      if (gone || (g.ready && x.v > MOVING_V)) {
        if (g.ready) {
          const close = Math.abs(g.at - g.s) <= 3;
          run.served++;
          run.moved += g.on + g.off;
          resolve(run, g, 'served', close ? 1 : 0.85, out ??= []);
        } else if (g.at !== null) {
          const share = g.need ? g.boarded / g.need : 0;
          run.moved += Math.floor(share * (g.on + g.off));
          resolve(run, g, 'rushed', 0.4 + 0.4 * share, out ??= []);
        } else if (gone) resolve(run, g, 'missed', 0, out ??= []);
      }
    }
  }
  // A hard stop, over windows of a few ticks (a coarse frame is one window).
  const w = run.win;
  if (run.v === null) { w.v0 = x.v; w.t = 0; }
  else {
    w.t += ticks;
    if (w.t >= HARD.ticks) {
      const decel = (w.v0 - x.v) / (w.t / TICKS);
      if (run.armed && w.v0 >= HARD.from && decel >= HARD.decel) { run.hard++; run.armed = false; say({ type: 'hard' }); }
      if (x.v < MOVING_V) run.armed = true;
      w.v0 = x.v; w.t = 0;
    }
  }
  run.s = s1; run.v = x.v; run.grip = gripNow;
  if (!run.late && lateSeconds(run) > 20) { run.late = true; say({ type: 'late' }); }
  if (x.mode === 'table') {
    for (const g of run.goals) if (g.state === 'open') resolve(run, g, 'missed', 0, out ??= []);
    run.phase = 'done';
    say({ type: 'end' });
  }
  return out ?? NONE;
}

/** Let the run go early: 'off' (the player left the grip), 'reset' (the line was placed again). Returns [{ type: 'over' }]. */
export function endRun(run, why) {
  if (run.phase === 'done' || run.phase === 'over') return NONE;
  run.phase = 'over';
  run.why = why;
  return [{ type: 'over', why }];
}

/** The score now (0 to 100): 100 less what the goals missed, the hard stops and the time so far. */
export function scoreNow(run) {
  const smooth = run.weights.smooth * Math.min(1, run.hard / 3);
  const time = run.weights.time * Math.min(1, lateSeconds(run) / LATE_ALL);
  return clamp(Math.round(100 - run.lost - smooth - time), 0, 100);
}

/** The medal for a score (full runs only), or null. */
export function medalFor(score) {
  for (const [m, at] of MEDALS) if (score >= at) return m;
  return null;
}

/**
 * The end of a run that reached its table: { scored, score, medal, cents, xp, served, called, letgos, bells, late, ... }.
 * A run shorter than MIN_SHARE of its leg: scored false, no pay, no XP.
 */
export function result(run) {
  const score = scoreNow(run);
  const scored = run.phase === 'done' && run.share >= MIN_SHARE;
  const share = run.full ? 1 : clamp(run.share, 0, 1);
  const medal = scored && run.full ? medalFor(score) : null;
  const pay = PAY.least + ((PAY.most - PAY.least) * score) / 100;
  const cents = scored ? Math.max(100, Math.round((pay * share) / 100) * 100) : 0;
  const xpFull = XP_RANGE.least + ((XP_RANGE.most - XP_RANGE.least) * score) / 100;
  const xp = scored ? clamp(Math.round(xpFull * share), XP_RANGE.least, XP_RANGE.most) : 0;
  return {
    serial: run.serial, leg: run.leg, full: run.full, scored, score, medal, cents, xp,
    served: run.served, called: run.count.stop, letgos: run.done.letgo, letgoCount: run.count.letgo, bells: run.done.bell, bellCount: run.count.bell,
    hard: run.hard, late: Math.round(lateSeconds(run)), moved: run.moved, metres: Math.round(run.length), seconds: Math.round((run.clock - run.held) / TICKS),
  };
}

/**
 * What to do next, for the card: { goal, d (m from the car to its mark), cue } or null. In this order: the stop being
 * served ('board' while the riders move, 'ready' when they are done); a let-go held through its mark ('late': let go!);
 * a stop or a let-go whose moment has come ('now': let go of the grip now and the car glides to the mark; 'coast': the
 * grip is off and the car glides there; 'short': it stopped short, take the grip a moment); a corner whose bell is due
 * ('ring'); else the nearest open goal (cue null).
 */
export function nextGoal(run) {
  if (run.phase !== 'run') return null;
  const s = run.s, v = Math.max(0, run.v ?? 0), coast = (v * v) / (2 * COAST), still = v < STOPPED_V;
  let first = null, bell = null;
  for (let i = run.first; i < run.goals.length; i++) {
    const g = run.goals[i];
    if (g.state !== 'open') continue;
    const d = g.s - s;
    if (g.kind === 'stop') {
      if (g.at !== null) return { goal: g, d, cue: g.ready ? 'ready' : 'board' };
      if (d > -STOP_AFTER) {
        if (run.grip && d <= coast + 2) return { goal: g, d, cue: 'now' };
        if (!run.grip && !still && d <= coast + STOP_BEFORE + 2) return { goal: g, d, cue: 'coast' };
        if (!run.grip && still && d > STOP_BEFORE && d < 40) return { goal: g, d, cue: 'short' };
      }
    } else if (g.kind === 'letgo') {
      if (g.held) return { goal: g, d, cue: 'late' };
      if (d > 0) {
        if (run.grip && d <= coast + LETGO_PLATE - 0.3) return { goal: g, d, cue: 'now' };
        if (!run.grip && !still && d <= coast + LETGO_PLATE + 2) return { goal: g, d, cue: 'coast' };
        if (!run.grip && still && d > LETGO_PLATE && d < 40) return { goal: g, d, cue: 'short' };
      }
    } else if (!bell && d <= BELL_BEFORE && d > -BELL_AFTER) bell = { goal: g, d, cue: 'ring' };
    if (!first) first = { goal: g, d, cue: null };
    if (d > coast + 60) break;
  }
  return bell ?? first;
}
