// S3, the daily shift: one attempt at the shift and its score. Fare 1, fare 2, fare 3, then the race.
// The combo is the fare run's (combo.mjs chainAfter, multiplier) and the pay is the fare run's
// (fare-run.mjs payFor): the meter's quote, the speed and style tips, the calm bonus, the multiplier.
// On a night shift the tips count twice; the fare and the purse do not.
// One number, money: daily total = the 3 fares with tips and multiplier + the race purse by position
// (race/field.mjs purseFor), in cents. The $1,000 stake against Dax is not part of it.
// Pure: no DOM, no clock (the caller passes dt), no Math.random.
import { payFor } from '../sticky/fare-run.mjs';
import { chainAfter, multiplier } from '../sticky/combo.mjs';
import { purseFor } from '../race/field.mjs';
import { DAY_RULES } from './daily.mjs';

/** A new attempt at `shift` (daily.mjs dailyShift). attempt: a number unique for the day on this device. */
export function startRun(shift, attempt = 1) {
  return { day: shift.day, attempt, rule: shift.rule, step: 0, phase: 'pickup', chain: 0, current: null, fares: [], race: null, t: 0 };
}

/** The fare the run is on (step 0 to 2), or null in the race and after it. */
export const fareOf = (run, shift) => (run.step < 3 ? shift.fares[run.step] : null);

/** The passenger of the current fare is aboard: the fare clock starts. */
export function pickUp(run, shift) {
  if (run.phase !== 'pickup') return run;
  const f = shift.fares[run.step];
  return { ...run, phase: 'drop', current: { mood: f.mood, clock: f.clock, left: f.clock, moves: 0, crashes: 0, jumps: 0 } };
}

/** The clocks run (the frame's dt, s). */
export function tickRun(run, dt) {
  if (run.phase === 'done') return run;
  return { ...run, t: run.t + dt, current: run.current && { ...run.current, left: run.current.left - dt } };
}

/** Style events (combo.mjs): the chain, and the current fare's own counts. A crash or a scare ends the chain. */
export function styleRun(run, events) {
  if (!events.length || run.phase === 'race' || run.phase === 'done') return run;
  const chain = chainAfter(run.chain, events);
  let current = run.current;
  if (current) {
    current = { ...current };
    for (const e of events) {
      if (e.type === 'crash' || e.type === 'scare') current.crashes++;
      else { current.moves++; if (e.type === 'jump') current.jumps++; }
    }
  }
  return { ...run, chain, current };
}

/** The pay for the current fare at the drop-off (cents), with the day rule's tips. */
export function farePay(run, shift) {
  const f = shift.fares[run.step];
  const pay = payFor(run.current, f.fareCents, run.chain);
  const tipFactor = DAY_RULES[run.rule]?.tipFactor ?? 1;
  if (tipFactor === 1) return pay;
  const speedTip = pay.speedTip * tipFactor, styleTip = pay.styleTip * tipFactor, calm = pay.calm * tipFactor;
  const total = Math.round((pay.fare + speedTip + styleTip + calm) * pay.multiplier);
  return { ...pay, speedTip, styleTip, calm, total, extra: total - pay.fare, tipFactor };
}

/** The passenger is out at the drop-off: the fare is paid. After the third fare the race is next. */
export function dropOff(run, shift) {
  if (run.phase !== 'drop' || !run.current) return { run, pay: null };
  const pay = farePay(run, shift);
  const step = run.step + 1;
  return { pay, run: { ...run, step, phase: step >= 3 ? 'race' : 'pickup', current: null, chain: pay.late ? 0 : run.chain,
    fares: [...run.fares, { n: step, ...pay }] } };
}

/** The race is over: the player's position (1 is first). The purse is purseFor(position); a forfeit pays none. */
export function raceDone(run, position, { forfeit = false } = {}) {
  if (run.phase !== 'race') return run;
  const purse = forfeit ? 0 : purseFor(position);
  return { ...run, phase: 'done', step: 4, race: { position, purse } };
}

/** The player leaves the shift, at any time: over, with no race and no total for the day. The fares driven so far are still paid. */
export function leaveRun(run) {
  if (run.phase === 'done') return run;
  return { ...run, phase: 'done', current: null, race: null, left: true };
}

/** The daily total (cents): the fares with tips and multiplier, plus the race purse. Never the stake. */
export const faresCents = (run) => run.fares.reduce((n, f) => n + f.total, 0);
export const dailyTotal = (run) => faresCents(run) + (run.race?.purse ?? 0);
/** The parts sent to the board: each fare's total, the purse, the position. */
export const runParts = (run) => ({ fares: run.fares.map((f) => f.total), purse: run.race?.purse ?? 0, position: run.race?.position ?? null });

/**
 * The money this attempt adds to the wallet, under one id per day and attempt. The race pays its
 * own purse under its own id (race/index.js), so the daily pays the fares only: the purse is in the
 * daily total, not paid twice. The daily's fares are its own, not the meter's bookings, so the
 * fare run's booking is never paid here.
 */
export const walletId = (run) => `daily:${run.day}:${run.attempt}`;
export const walletCents = (run) => faresCents(run);
/** Pays the wallet once: meter.adjust books an id once, and `paid` (a Set of ids) stops a second call. */
export async function payWallet(run, meter, paid) {
  const id = walletId(run), cents = walletCents(run);
  if (run.phase !== 'done' || paid.has(id) || !cents) return false;
  paid.add(id);
  await meter.adjust(id, cents);
  return true;
}

export { multiplier };
