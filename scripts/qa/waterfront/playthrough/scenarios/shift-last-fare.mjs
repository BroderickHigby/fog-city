// The last fare of a shift. A rider is booked before the shift's five minutes end, and the taxi is still
// on its way at 5:00 (the bot stands 30 m short of the pickup until then, as a player in traffic does).
// The shift must wait for this fare: no card over the pickup, and the fare is in the card's count and total.
// (A playthrough from Marina Green found the fault on 2026-12-13: the rider was booked at 4:46, the card came
// at 5:00 with "3 fares" over the pickup, and the fourth fare was paid on the meter with no tip.)
import { StepFailed } from '../session.mjs';
import { bookFare, pickUp, dropOff, shiftCard, shiftEnded } from './fares.mjs';

const dollars = (cents) => '$' + (cents / 100).toFixed(2);
const clock = (seconds) => Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
/** The shift's length (waterfront/sticky/fare-run.mjs SHIFT.seconds), and the part of it a booking counts as late in. */
const SHIFT_SECONDS = 300, LATE_FROM = 150, SHORT = 30;

/**
 * Stand `SHORT` m short of the pickup of the booked fare until the shift's five minutes are over.
 * Fails when the shift ends meanwhile (its card comes up, or its total comes as a note).
 */
function standShort(s, n, booked) {
  const trip = s.last.fare.tripId;
  return s.step(`Fare ${n}: stand short of the pickup until the 5 minutes end`, async () => {
    const target = s.last.fare.target, at = Math.max(s.last.route.s, target.s - SHORT);
    const pose = await s.eval((d) => { const p = window.__waterfront.routeAt(d); return { x: p.x, z: p.z, heading: p.heading }; }, at);
    const stop = { ...pose, s: at };
    const v = await s.drive('the end of the 5 minutes', { kind: 'route', stop },
      (v) => shiftEnded(v) || v.sticky.shift.t >= SHIFT_SECONDS + 4, { sim: SHIFT_SECONDS + 60, stall: 75,
        // (standing at the stop is this step's own choice: it counts as progress for as long as it lasts)
        progress: (v) => (v.bot.input?.arrived ? 1e6 + v.t * 100 : v.route.s),
        fail: (v) => (v.fare.tripId !== trip || v.fare.phase !== 'pickup' ? `the fare is "${v.fare.phase}" while the taxi stands ${SHORT} m short of the pickup` : null) });
    const { card, total } = v.sticky, shift = total ?? v.sticky.shift;
    const result = { bookedAt: booked.result.shiftSeconds, shiftSeconds: shift.t, shortBy: Math.round(target.s - v.route.s), fares: shift.fares, ended: card ? 'card' : total ? 'note' : null };
    if (result.ended) {
      throw new StepFailed(`The shift ended (its ${result.ended} came) at ${clock(shift.t)} with "${shift.fares} fares" over the pickup: the rider of fare ${n} was booked at ${clock(booked.result.shiftSeconds)} and waits at the curb ${result.shortBy} m ahead`, result);
    }
    return result;
  });
}

export const scenario = {
  id: 'shift-last-fare',
  title: 'Fare shift: a rider booked before 5:00 is the last fare',
  query: { view: 'marina' },
  minutes: 40,
  async run(s) {
    const open = await s.step('Open the game and press Drive', async () => {
      const v = await s.boot(scenario.query);
      if (v.mode === 'intro') await s.click('#drive');
      const d = await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      return { bootSeconds: s.bootSeconds, cents: d.earnings.cents };
    });
    if (!open.ok) return;
    let paid = 0, held = null;
    for (let n = 1; n <= 6 && !shiftEnded(s.last); n++) {
      const booked = await bookFare(s, n);
      if (!booked.ok || booked.result.card) break;
      // The first rider booked in the second half of the shift, with room to stand short of the pickup.
      if (!held && booked.result.shiftSeconds >= LATE_FROM && booked.result.shiftSeconds < SHIFT_SECONDS && booked.result.toPickup > SHORT + 15) {
        held = await standShort(s, n, booked);
        // (the fare changed while the taxi stood: nothing more to learn from this run)
        if (!held.ok && !held.detail?.ended) break;
      }
      if (!(await pickUp(s, n, booked)).ok || !(await dropOff(s, n)).ok) break;
      paid++;
      if (held) break; // (the fare this run is about is paid: the card is next)
    }
    const card = await shiftCard(s, open.result.cents, { paid });
    await s.step('The last fare is in the shift', async () => {
      if (!held) throw new StepFailed(`This run did not test the last fare: no rider was booked between ${clock(LATE_FROM)} and ${clock(SHIFT_SECONDS)} of the shift with ${SHORT + 15} m to the pickup`, { paid });
      if (!card.ok) throw new StepFailed('The shift card and the meter do not agree (the step before this one)', { paid });
      const c = card.result;
      if (c.fares !== paid) throw new StepFailed(`${paid} fares were paid in the shift, but its card counts ${c.fares} (total ${dollars(c.cents)}, meter ${dollars(c.meterCents)})`, c);
      return { fares: c.fares, cents: c.cents, seconds: c.seconds, bookedAt: held.result?.bookedAt ?? null };
    });
  },
};
