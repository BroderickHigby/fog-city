// A fare shift from one of the game's starts: Drive, ask for a rider, pull up, drive the rider to the
// drop-off, get paid, and on to the next one until the shift's card comes (five fares or five minutes).
// One scenario for each start of the menu: the streets round it are the ones its fares use.
import { HAND } from '../bot-core.mjs';
import { StepFailed } from '../session.mjs';

const dollars = (cents) => '$' + (cents / 100).toFixed(2);
/** What took a fare's money, from its receipt: damage (crash hits) and lateness (the game's priceFare). */
export function whatTook(receipt) {
  const parts = [];
  if (receipt?.damage > 0) parts.push(`damage ${dollars(receipt.damage)}`);
  if (receipt?.late > 0) parts.push(`lateness ${dollars(receipt.late)}`);
  if (parts.length) return `${parts.join(' and ')} took it`;
  return receipt && 'damage' in receipt ? 'nothing took it' : 'damage or lateness took it';
}
const STARTS = {
  marina: 'Marina Green', ferry: 'Ferry Building', wharf: 'Fisherman’s Wharf', fort: 'Fort Mason', crissy: 'Crissy Field',
  'south-beach': 'South Beach', ballpark: 'Oracle Park', 'chestnut-shops': 'Chestnut Street', 'filbert-crest': 'Filbert Street',
  'lincoln-boulevard': 'Lincoln Boulevard', mission: 'Valencia Street', 'hayes-valley': 'Hayes Street', 'north-beach': 'Columbus Avenue',
  'pacific-heights': 'Fillmore Street', 'inner-richmond': 'Clement Street', castro: 'Castro Street', 'inner-sunset': 'Irving Street',
};

/** In the page: is the car at a challenge's marker? Its line is in the page then, also when a mission's line stands in its place (waterfront/loops/front.mjs). */
const atMarker = () => { const line = document.getElementById('pg-offer'); return Boolean(line && !line.hidden); };
/**
 * Has one line on the screen that offers something the button X now? A challenge at its marker has it from its first moment on, seen or not.
 * A mission that is called out has it only while the player can read it: in a narrow window the caption of somebody who talks hides that
 * column (visibility: hidden, waterfront/loops/hud.js), the mission's seconds stand still meanwhile, and X calls a rider as ever.
 */
const missionHasX = () => Boolean(document.getElementById('mission-offer')?.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
/**
 * X on the controller calls a rider. One line on the screen that offers a mission or an activity has this button first, and it goes by
 * itself after some seconds (waterfront/missions/starts.mjs): who wants a rider drives on and asks then. False: it stands there now.
 */
export async function askRider(s) {
  if (await s.eval(atMarker) || await s.eval(missionHasX)) return false;
  await s.tap(HAND.fare, 10);
  return true;
}
/** The results card of the first ten minutes covers the street until the player chooses, and X calls nobody under it: B is "Keep driving". */
export async function keepDriving(s, seconds = 8) {
  const card = () => s.eval(() => document.querySelector('.sticky-card')?.dataset.kind ?? null);
  for (let t = 0; t < seconds && !(await card()); t++) await s.pass(1);
  if (!(await card())) return false;
  await s.tap(HAND.close, 8);
  await s.until('B to close the results card', (v) => !v.sticky?.card, { sim: 8 });
  return true;
}
/**
 * What comes after a race, a finished one or one that was left: a list of races and missions at the left edge (race-end/, since #860).
 * While it is up the D-pad, A and B are its own, and A starts a race. B closes it (with the menu open the first B closes the menu); on a
 * phone it lies over the thumbs' controls, and a tap on its × closes it. True when there was one.
 */
export async function closeChoice(s, seconds = 3) {
  const up = () => s.eval(() => globalThis.__fogRaceEnd?.up?.() ?? false);
  for (let t = 0; t < seconds && !(await up()); t += .5) await s.pass(.5);
  if (!(await up())) return false;
  for (let k = 0; k < 4 && await up(); k++) {
    if (s.hands) await s.hands.tap('#race-end-choice .head button'); else await s.tap(HAND.close, 8);
    await s.pass(.7);
  }
  if (await up()) throw new StepFailed(`${s.hands ? 'The ×' : 'B'} does not close the list after the race`);
  return true;
}
/** The end of a race: its result card is closed when one is up (a race that was left shows none), then the list, and the car is free again. */
export async function raceOver(s) {
  await s.until('the race to end', (v) => ['idle', 'result'].includes(v.race.phase), { sim: 20 });
  if (await s.eval(() => Boolean(document.getElementById('race-back')?.getClientRects().length))) await s.click('#race-back');
  const v = await s.until('free driving', (v) => v.race.phase === 'idle' && !v.race.locked, { sim: 20 });
  return await closeChoice(s) ? s.view() : v;
}
/**
 * A challenge's line stands as long as the car stands at its marker, and X takes that before a rider. Two starts of the menu are beside
 * one (Clement Street, Filbert Street): a driver who wants a rider rolls on. True when the car rolled.
 */
export async function rollOn(s, seconds = 20) {
  if (!(await s.eval(atMarker))) return false;
  await s.goal({ kind: 'route', top: 8 });
  for (let t = 0; t < seconds && await s.eval(atMarker); t += .5) await s.pass(.5);
  await s.goal({ kind: 'brake' });
  return true;
}
/** One press of X, as soon as no offer has that button (a mission has it for 14 s). False: no press. */
export async function askOnce(s, seconds = 20) {
  for (let t = 0; t < seconds; t++) { if (await askRider(s)) return true; await s.pass(1); }
  return false;
}
/**
 * A rider is booked (the shift asks by itself after a fare). `ask`: how the player asks for a rider (X on the
 * pad; E by key).
 */
export function bookFare(s, n, { ask = () => askRider(s) } = {}) {
  return s.step(`Fare ${n}: a rider is booked`, async () => {
    const before = s.last?.fare.phase === 'complete' ? s.last.fare.tripId : null;
    const booked = (v) => v.fare.phase === 'pickup' && v.fare.target && v.fare.tripId !== before;
    // (the shift's card can come up while the bot waits for a rider: a player reads it and asks for no one
    // more. A rider asked for under the card is not in the shift, and its card and the meter then differ:
    // damage-fares-fort and damage-fares-pacific-heights, run 49401693033)
    const card = (v) => v.sticky?.card === 'sticky-shift-card';
    let asked = -100, tries = 0, held = 0, rolls = false;
    await s.pass(1);
    if (!booked(s.last) && !card(s.last)) await rollOn(s);
    // (a challenge at its marker, and then a mission that is called out, can hold X for more than half a minute: fares-filbert-crest and
    // fares-inner-richmond, 2026-12-30. Such a try went out to nobody: the next one comes a second later in place of eight, and a car that a
    // red light held at the marker rolls on meanwhile)
    const again = async (at) => {
      held++; asked = at - 7;
      const near = await s.eval(atMarker);
      if (near !== rolls) { rolls = near; await s.goal(near ? { kind: 'route', top: 8 } : { kind: 'brake' }); }
    };
    const v = await s.until('a booking', (v) => booked(v) || card(v), { sim: 45, every: 300,
      fail: (v) => {
        if (v.fare.target || card(v) || v.t - asked <= 8) return null;
        const at = asked = v.t;
        tries++;
        Promise.resolve(ask()).then((went) => (went === false ? again(at) : null)).catch(() => {});
        return null;
      } }).catch((error) => {
      if (error instanceof StepFailed && held) error.message += ` (X belonged to a challenge's or a mission's line at ${held} of ${tries} tries)`;
      throw error;
    });
    if (!booked(v)) return { card: true, shiftSeconds: v.sticky.shift.t };
    return { pickup: v.fare.booking.pickup, drop: v.fare.booking.drop, quote: v.fare.quote, toPickup: Math.round(v.fare.target.s - v.route.s), route: Math.round(v.route.length), shiftSeconds: v.sticky?.shift.t ?? null };
  });
}
/** Pull up at the pickup of the booked fare and wait for the rider to get in. */
export function pickUp(s, n, booked) {
  const trip = s.last.fare.tripId;
  return s.step(`Fare ${n}: pull up at the pickup`, async () => {
    const target = s.last.fare.target;
    const v = await s.drive('the rider to get in', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } },
      (v) => v.fare.phase === 'drop' && v.fare.tripId === trip, { sim: 300, stall: 75,
        // (standing at the stop while the rider walks to the door is progress)
        progress: (v) => (v.fare.phase === 'pickup' && Math.abs(v.car.speed) < .7 && v.bot.input?.arrived ? 1e9 : v.route.s),
        fail: (v) => (v.fare.tripId !== trip || !['pickup', 'drop'].includes(v.fare.phase) ? `the fare is "${v.fare.phase}" before the rider got in` : null) });
    return { boardedAfter: +(v.t - booked.simStart).toFixed(0) };
  });
}
/** The receipt of ride `trip`, or null. The game's own goes at the next booking, and somebody who waves at the stop is booked at once: page.js keeps the last one as `paid`. */
export const receiptOf = (v, trip) => (v.paid?.tripId === trip ? v.paid : v.receipt && v.fare.tripId === trip ? v.receipt : null);
/** What the rides have paid so far (cents): in a shift its total, tips and all (waterfront/sticky/fare-run.mjs); else the last receipt. The tips come on the meter a moment after the fare. */
export const paidSoFar = (v) => (v.sticky?.shift?.fares > 0 ? v.sticky.shift.cents : (v.receipt ?? v.paid)?.amount ?? 0);
/** The first ride's pay on the meter, on top of `before` (cents). Returns the view. */
export async function firstPay(s, before) {
  const v = await s.until('the receipt', (v) => (v.receipt ?? v.paid) && v.earnings.rides === 1, { sim: 60 }), receipt = v.receipt ?? v.paid;
  if (receipt.amount <= 0) throw new StepFailed(`The fare paid ${dollars(receipt.amount)} (quote ${dollars(receipt.quote)})`, { receipt });
  const w = await s.until('the pay on the meter', (w) => w.earnings.cents === before + paidSoFar(w), { sim: 4 }).catch(() => s.last);
  if (w.earnings.cents !== before + paidSoFar(w)) throw new StepFailed(`The meter shows ${dollars(w.earnings.cents)}: not ${dollars(before)} and the ride's ${dollars(paidSoFar(w))}`, { earnings: w.earnings, receipt: w.receipt, shift: w.sticky?.shift });
  return w.receipt ? w : { ...w, receipt };
}

/** Drive the rider to the drop-off and wait for the receipt. */
export function dropOff(s, n) {
  const trip = s.last.fare.tripId;
  return s.step(`Fare ${n}: drive to the drop-off`, async () => {
    const target = s.last.fare.target, from = s.last.route.s;
    const v = await s.drive('the drop-off', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } },
      (v) => v.fare.phase === 'complete' && v.fare.tripId === trip, { sim: 240 + (target.s - from) / 4, stall: 90, progress: (v) => v.route.s,
        fail: (v) => (v.fare.tripId !== trip || !['drop', 'complete'].includes(v.fare.phase) ? `the fare is "${v.fare.phase}" before the drop-off` : null) });
    const receipt = receiptOf(await s.until('the receipt', (v) => receiptOf(v, trip), { sim: 60 }), trip);
    if (receipt.depleted || receipt.amount <= 0) throw new StepFailed(`The fare paid ${dollars(receipt.amount)} of ${dollars(receipt.quote)} after ${Math.round(v.route.s - from)} of ${Math.round(target.s - from)} m: ${whatTook(receipt)}`, { receipt });
    return { metres: Math.round(target.s - from), amount: receipt.amount, quote: receipt.quote, secondsLeft: v.fare.left === null ? null : Math.round(v.fare.left) };
  });
}
/** One fare, from the booking to the receipt. True when it was paid. `how.ask`: see bookFare. */
export async function driveFare(s, n, how) {
  const booked = await bookFare(s, n, how);
  if (!booked.ok || booked.result.card) return false;
  if (!(await pickUp(s, n, booked)).ok) return false;
  return (await dropOff(s, n)).ok;
}

/**
 * The shift is over: its card is up, or its total came as a short note since the page opened (page.js: on the
 * move, with a fare ahead or in Ride along there is no card, and the next fare starts a new shift at once).
 */
export const shiftEnded = (v) => v.sticky?.card === 'sticky-shift-card' || Boolean(v.sticky?.total);

/**
 * Answer the shift's card with `press` (true when it pressed "Drive free") and see it close. A card that made way
 * by itself first (a rider was booked, Ride along took over, the taxi drove off) is no fault; one that goes for
 * no reason is.
 */
export async function answerCard(s, press = () => s.eval(() => globalThis.__sticky.click('Drive free'))) {
  const why = await Promise.resolve(press()).then((pressed) => (pressed ? null : new StepFailed('The shift card has no "Drive free" button')), (error) => error);
  if (why) {
    const now = await s.view();
    if (now.sticky?.card === 'sticky-shift-card') throw why;
    if (!now.fare.target && now.mode === 'driver' && Math.abs(now.car.speed) < 3) throw new StepFailed('The shift card went away by itself with the taxi at rest and no rider booked');
  }
  await s.until('the card to close', (v) => !v.sticky?.card, { sim: 10, wall: 60 });
}

/**
 * Wait for the end of the shift, and answer its card (a note needs no answer).
 * Returns { how: 'card' | 'note', fares, cents, seconds, gaveUp } and the meter then { meterCents, meterRides }.
 */
export async function shiftEnd(s, press) {
  const v = await s.until('the end of the shift', shiftEnded, { sim: 330 });
  const { shift, total } = v.sticky;
  if (total) return { how: 'note', fares: total.fares, cents: total.cents, seconds: total.t, gaveUp: total.gaveUp, meterCents: total.meterCents, meterRides: total.rides };
  await answerCard(s, press);
  return { how: 'card', fares: shift.fares, cents: shift.cents, seconds: shift.t, gaveUp: v.sticky.gaveUp, meterCents: v.earnings.cents, meterRides: v.earnings.rides };
}

/**
 * The end of the shift: read its total, press "Drive free" on its card. The total must be the money the meter
 * got in the shift (`meter0`: the meter before the shift), unless the shift itself gave a late fare up.
 */
export function shiftCard(s, meter0, counts = {}) {
  return s.step('The shift ends with its total', async () => {
    await s.goal({ kind: 'brake' });
    const end = await shiftEnd(s), meter = end.meterCents - meter0;
    const result = { ...end, meterCents: meter, ...counts };
    // (the note says whole dollars: "Shift total $72" for $72.13)
    const same = end.how === 'note' && end.cents % 100 === 0 ? Math.round(meter / 100) * 100 === end.cents : meter === end.cents;
    if (!same && !end.gaveUp) {
      throw new StepFailed(`The shift ${end.how} says ${end.fares} fares and ${dollars(end.cents)}, but the meter got ${dollars(meter)} for ${end.meterRides} fares in the same shift`, result);
    }
    return result;
  });
}

function scenarioFor(start, name) {
  return {
    id: 'fares-' + start, task: '#491',
    title: `Fare shift from ${name}`,
    query: { view: start },
    minutes: 40,
    async run(s) {
      const open = await s.step('Open the game and press Drive', async () => {
        const v = await s.boot({ view: start });
        if (v.mode === 'intro') await s.click('#drive');
        const d = await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
        return { bootSeconds: s.bootSeconds, at: { x: Math.round(d.car.x), z: Math.round(d.car.z) }, cents: d.earnings.cents };
      });
      if (!open.ok) return;
      let fares = 0, paid = 0;
      for (let n = 1; n <= 6; n++) {
        if (shiftEnded(s.last)) break;
        fares++;
        if (await driveFare(s, n)) paid++;
        else if (fares - paid >= 2) break; // (two fares lost: the rest of the shift says no more)
        const v = await s.view();
        if (shiftEnded(v) || (v.sticky && !v.sticky.shift.on && fares >= 1 && v.sticky.shift.done)) break;
      }
      await shiftCard(s, open.result.cents, { driven: fares, paid });
      await s.step('Drive on after the shift', async () => {
        // (a free drive along the street the cab is on: the car must move, no card must come back)
        const from = (await s.view()).route.s;
        await s.drive('200 m of free driving', { kind: 'route' }, (v) => v.route.s > from + 200 || v.route.s > v.route.length - 30 || v.fare.phase === 'pickup', { sim: 120, progress: (v) => v.route.s, stall: 45 });
        await s.goal({ kind: 'idle' });
      });
    },
  };
}

export const scenarios = Object.entries(STARTS).map(([start, name]) => scenarioFor(start, name));
