// S1, the fare run: the one-minute loop (sticky plan). A shift is 5 fares or 5 minutes. Each fare
// has a clock of 35 to 90 s from the pick-up; the tip pays for speed (time left) and for style
// (the moves of the combo, combo.mjs), and the combo's multiplier scales the fare and the tip: one
// number, money, that style makes bigger (the plan's default for open decision 1). Each passenger
// has a mood and one line. Pure: no DOM, no clock, no Math.random (moods come from the trip's id).
import { multiplier, chainAfter } from './combo.mjs';
import { rideSeconds, rowPay } from '../short-rides.mjs';
import { isPleased, isWild } from '../bumps/rules.mjs';

export const SHIFT = Object.freeze({ fares: 5, seconds: 300, nextWithin: 150, giveUp: 60 });
export const CLOCK = Object.freeze({ min: 35, max: 90 });
export const TIP = Object.freeze({ speed: .5, perMove: 150, moveCap: 1200, calm: 400 });

/**
 * The passengers' moods: clock (a share of the fare clock), speed (a share of the speed tip), style
 * (a share of the tip per style move), calm (a share of the calm bonus: no crash and no jump),
 * the line at the pick-up and a line at the drop for a good and a poor ride.
 */
export const MOODS = Object.freeze([
  Object.freeze({ id: 'hurry', name: 'In a hurry', clock: .85, speed: 1.6, style: 1, calm: 0,
    line: 'I pitch in ten minutes. Drive like the term sheet is real.', good: 'Made it! I owe you equity.', poor: 'I\'ll tell them traffic was a feature.' }),
  Object.freeze({ id: 'tourist', name: 'Tourist', clock: 1.2, speed: .3, style: .5, calm: 1.5,
    line: 'First time in San Francisco! The scenic way, please. Slowly.', good: 'I saw everything! Five stars.', poor: 'Was the bumper part of the tour?' }),
  Object.freeze({ id: 'founder', name: 'Founder on a call', clock: 1, speed: 1, style: .2, calm: 1.2,
    line: 'Yes, we\'re post-revenue. Sorry, driver, smooth corners please. Investors.', good: 'Round closed. Smooth ride, smooth raise.', poor: 'That bump just cost me a board seat.' }),
  Object.freeze({ id: 'local', name: 'Local', clock: 1, speed: 1, style: 1.4, calm: 0,
    line: 'You drive like a real cabbie? Show me.', good: 'Now that\'s a San Francisco ride.', poor: 'My grandma takes corners better. She walks.' }),
  Object.freeze({ id: 'foodie', name: 'Foodie', clock: .95, speed: 1.2, style: .8, calm: .5,
    line: 'The dumplings close in an hour. Quick, but don\'t spill my oat latte.', good: 'Dumplings secured. You\'re a hero.', poor: 'The latte is on the ceiling now.' }),
]);

/** A small string hash (FNV-1a): the same trip always gets the same mood. */
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
export const moodFor = (tripId, sequence = 0) => MOODS[(hash(String(tripId)) + sequence) % MOODS.length];

/** The fare clock (s) for a drop `metres` away by the street route: 35 to 90 s, a share for the mood. */
export function fareClock(metres, mood = MOODS[3]) {
  return Math.round(Math.min(CLOCK.max, Math.max(CLOCK.min, rideSeconds(metres) * mood.clock)));
}

export function createShift() {
  return { on: false, t: 0, fares: [], cents: 0, chain: 0, row: 0, best: 0, current: null, booked: null, done: false, lastPay: null };
}
/** A shift starts (the first fare, Take fares, Again). */
export const startShift = (best = 0) => ({ ...createShift(), on: true, best });

/**
 * The shift clock and the fare clock run while the shift is on (the frame's dt, s).
 * tour: Ride along (the game drives): a late ride or a late pick-up is not the player's, so neither ends
 * the shift; the shift waits until the rider is out. A player who takes the wheel gets the full `giveUp`
 * from then.
 */
export function tickShift(shift, dt, { tour = false } = {}) {
  if (!shift.on || shift.done) return shift;
  let current = shift.current && { ...shift.current, left: shift.current.left - dt };
  // (a fare `giveUp` s past its clock leaves the shift unpaid and ends the chain: a stuck ride never holds
  // the shift open; the game's own fare may still finish, its pay is the meter's alone. `overdue` counts
  // only the player's own late seconds: it is the time past the clock when the player drove all the way)
  if (current && current.left < 0) current.overdue = tour ? 0 : (current.overdue ?? 0) + Math.min(dt, -current.left);
  const gaveUp = Boolean(current && current.overdue > SHIFT.giveUp);
  if (gaveUp) current = null;
  const t = shift.t + dt;
  // (a booked passenger who is not aboard `giveUp` s after the 5 minutes, or after the booking if that came
  // later, no longer holds the shift open: a player who drives away from the pick-up still gets the card.
  // In Ride along the wait counts from the time the player takes the wheel)
  const held = shift.booked && tour ? { ...shift.booked, at: t } : shift.booked;
  const booked = held && t - Math.max(SHIFT.seconds, held.at) > SHIFT.giveUp ? null : held ?? null;
  const s = { ...shift, t, current, booked, chain: gaveUp ? 0 : shift.chain, row: gaveUp ? 0 : shift.row, gaveUp: (shift.gaveUp ?? 0) + (gaveUp ? 1 : 0) };
  return { ...s, done: shiftOver(s) };
}
/**
 * Over: 5 fares paid, or 5 minutes gone with no passenger aboard and none booked (the last fare is always
 * finished: a passenger who waits at the curb for the taxi is the last fare too).
 */
export const shiftOver = (s) => s.fares.length >= SHIFT.fares || (s.t >= SHIFT.seconds && !s.current && !s.booked);

/** The shift's card asks for a choice in the middle of the screen: only for a player at the wheel of a standing
 * cab. In Ride along, or on the move, the total is a short note at the top and the drive goes on. */
export const shiftCardFits = (g) => g.mode === 'driver' && !g.walking && Math.abs(g.car?.speed ?? 0) < 3 && !g.target;
/** An open shift card makes way for the drive: a fare is booked, Ride along took over, or the player drives off
 * or gets out. */
export const shiftCardLeaves = (g) => g.mode === 'tour' || Boolean(g.walking) || Boolean(g.target) || Math.abs(g.car?.speed ?? 0) > 6;

/** A passenger is booked and waits at the curb: the shift does not end before this fare does. */
/**
 * Whether the shift may ask dispatch for its next rider now (index.js askRider): from the driver's seat, with
 * nothing booked, and not while the menu is open. A booking closes the menu under the player (main.js bookTrip >
 * menu(false)): a player who opened it between fares lost it within 6 s, and the pad's "Start taxi fare" step of
 * the playthrough bots lost it twice (menu-pause-pad, Dec 19). The curb wait has the same rule (hail-dwell.mjs).
 * g: the game look { mode, walking, target, menuOpen }.
 */
export const mayAskRider = (g) => g.mode === 'driver' && !g.walking && !g.target && !g.menuOpen;

export function bookedFare(shift, tripId) {
  if (!shift.on || shift.done || !tripId || shift.booked?.tripId === tripId || shift.current?.tripId === tripId) return shift;
  return { ...shift, booked: { tripId, at: shift.t } };
}
/** The booked passenger is gone with no ride (called off, expired, or a new trip took its place). */
export function unbookFare(shift, tripId) {
  if (!shift.booked || shift.booked.tripId !== tripId) return shift;
  const s = { ...shift, booked: null };
  return { ...s, done: shift.on && shiftOver(s) };
}

/** The passenger is aboard: the fare clock starts. trip: { tripId, metres (the drop by the street route), sequence }. */
export function boarded(shift, trip) {
  if (!shift.on || shift.done || shift.current?.tripId === trip.tripId) return shift;
  const mood = moodFor(trip.tripId, trip.sequence ?? 0), clock = fareClock(trip.metres, mood);
  return { ...shift, booked: null, current: { tripId: trip.tripId, mood: mood.id, clock, left: clock, moves: 0, crashes: 0, jumps: 0 } };
}

/** Style events (combo.mjs) and 'stop' (a clean stop): the chain, and this fare's own counts. */
export function styleEvents(shift, events) {
  if (!shift.on || shift.done || !events.length) return shift;
  const chain = chainAfter(shift.chain, events);
  let current = shift.current;
  if (current) {
    current = { ...current };
    for (const e of events) {
      if (e.type === 'crash' || e.type === 'scare') current.crashes++;
      else { current.moves++; if (e.type === 'jump') current.jumps++; }
    }
  }
  return { ...shift, chain, current };
}

/**
 * The pay for one fare (cents): { fare, speedTip, styleTip, calm, multiplier, extra (what the
 * combo and the tips add to the meter's own fare), total, late, mood, tip (cents), row, rowPay }.
 * row: the rides in a row behind this one, each paid and on time (short-rides.mjs rowPay: up to twice the pay).
 * A ride with the bump meter (waterfront/bumps: current.bumps, and current.tip in cents) has { bumps } too: its tip
 * is paid as the meter shows it, late or not, nothing multiplies it, it stands in for the smooth ride's bonus, and
 * the passenger's last line goes by it.
 */
export function payFor(current, fareCents, chain, row = 0) {
  const mood = MOODS.find((m) => m.id === current.mood) ?? MOODS[3];
  const late = current.left <= 0;
  const share = late ? 0 : Math.min(1, current.left / current.clock);
  const speedTip = Math.round(fareCents * TIP.speed * share * mood.speed);
  const styleTip = Math.round(Math.min(TIP.moveCap, current.moves * TIP.perMove) * mood.style);
  const metered = Number.isFinite(current.bumps);
  const calm = !metered && !late && current.crashes === 0 && current.jumps === 0 ? Math.round(TIP.calm * mood.calm) : 0;
  // (what a passenger adds of their own accord, in cents, never multiplied)
  const tip = late && !metered ? 0 : Math.max(0, Math.round(current.tip ?? 0));
  const m = late ? 1 : multiplier(chain), inRow = late ? 1 : rowPay(row);
  const total = Math.round((fareCents + speedTip + styleTip + calm) * m * inRow) + tip;
  const poor = metered ? !isPleased(isWild(mood.id), current.bumps) : late || current.crashes > 0;
  return { fare: fareCents, speedTip, styleTip, calm, tip, multiplier: m, extra: total - fareCents, total, late, mood: mood.id, row: late ? 0 : row, rowPay: inRow,
    ...(metered ? { bumps: current.bumps } : {}), line: poor ? mood.poor : mood.good };
}

/** The fare is paid (the meter settled `fareCents`): the tips and the combo, the shift total. */
export function settleFare(shift, tripId, fareCents) {
  if (!shift.on || shift.done || !shift.current || shift.current.tripId !== tripId) return { shift, pay: null };
  const pay = payFor(shift.current, fareCents, shift.chain, shift.row);
  // (a late fare ends the chain; a clean stop at the drop has already counted)
  const chain = pay.late ? 0 : shift.chain, row = pay.late ? 0 : shift.row + 1;
  const s = { ...shift, chain, row, current: null, cents: shift.cents + pay.total, fares: [...shift.fares, { tripId, ...pay }], lastPay: pay };
  return { shift: { ...s, done: shiftOver(s) }, pay };
}
/** The fare ended with no pay (cancelled, expired, the passenger bailed): the chain ends. */
export function dropFare(shift, tripId) {
  if (!shift.current || shift.current.tripId !== tripId) return shift;
  const s = { ...shift, current: null, chain: 0, row: 0 };
  return { ...s, done: shift.on && shiftOver(s) };
}

/** "Shift total $412": whole dollars, grouped. */
export function shiftDollars(cents) {
  return '$' + String(Math.round(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
/** "0:54" */
export const clockText = (seconds) => { const s = Math.max(0, Math.ceil(seconds)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
