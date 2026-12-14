// A fare shift from one of the game's starts: Drive, ask for a rider, pull up, drive the rider to the
// drop-off, get paid, and on to the next one until the shift's card comes (five fares or five minutes).
// One scenario for each start of the menu: the streets round it are the ones its fares use.
import { StepFailed } from '../session.mjs';

const dollars = (cents) => '$' + (cents / 100).toFixed(2);
const STARTS = {
  marina: 'Marina Green', ferry: 'Ferry Building', wharf: 'Fisherman’s Wharf', fort: 'Fort Mason', crissy: 'Crissy Field',
  'south-beach': 'South Beach', ballpark: 'Oracle Park', 'chestnut-shops': 'Chestnut Street', 'filbert-crest': 'Filbert Street',
  'lincoln-boulevard': 'Lincoln Boulevard', mission: 'Valencia Street', 'hayes-valley': 'Hayes Street', 'north-beach': 'Columbus Avenue',
  'pacific-heights': 'Fillmore Street', 'inner-richmond': 'Clement Street', castro: 'Castro Street', 'inner-sunset': 'Irving Street',
};

/** One fare, from the booking to the receipt. `ask`: how the player asks for a rider (X on the pad; E by key). */
export async function driveFare(s, n, { ask = () => s.tap(2, 10) } = {}) {
  const booked = await s.step(`Fare ${n}: a rider is booked`, async () => {
    const before = s.last?.fare.phase === 'complete' ? s.last.fare.tripId : null;
    let asked = -100;
    const v = await s.until('a booking', (v) => v.fare.phase === 'pickup' && v.fare.target && v.fare.tripId !== before, { sim: 45, every: 300,
      // (X on the pad asks for a rider, as E does on the keyboard; the shift asks by itself after a fare)
      fail: (v) => { if (!v.fare.target && v.t - asked > 8) { asked = v.t; Promise.resolve(ask()).catch(() => {}); } return null; } });
    return { pickup: v.fare.booking.pickup, drop: v.fare.booking.drop, quote: v.fare.quote, toPickup: Math.round(v.fare.target.s - v.route.s), route: Math.round(v.route.length) };
  });
  if (!booked.ok) return false;
  const trip = s.last.fare.tripId;
  const pickup = await s.step(`Fare ${n}: pull up at the pickup`, async () => {
    const target = s.last.fare.target;
    const v = await s.drive('the rider to get in', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } },
      (v) => v.fare.phase === 'drop' && v.fare.tripId === trip, { sim: 300, stall: 75,
        // (standing at the stop while the rider walks to the door is progress)
        progress: (v) => (v.fare.phase === 'pickup' && Math.abs(v.car.speed) < .7 && v.bot.input?.arrived ? 1e9 : v.route.s),
        fail: (v) => (v.fare.tripId !== trip || !['pickup', 'drop'].includes(v.fare.phase) ? `the fare is "${v.fare.phase}" before the rider got in` : null) });
    return { boardedAfter: +(v.t - booked.simStart).toFixed(0) };
  });
  if (!pickup.ok) return false;
  const drop = await s.step(`Fare ${n}: drive to the drop-off`, async () => {
    const target = s.last.fare.target, from = s.last.route.s;
    const v = await s.drive('the drop-off', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } },
      (v) => v.fare.phase === 'complete' && v.fare.tripId === trip, { sim: 240 + (target.s - from) / 4, stall: 90, progress: (v) => v.route.s,
        fail: (v) => (v.fare.tripId !== trip || !['drop', 'complete'].includes(v.fare.phase) ? `the fare is "${v.fare.phase}" before the drop-off` : null) });
    const r = await s.until('the receipt', (v) => v.receipt, { sim: 60 });
    if (r.receipt.depleted || r.receipt.amount <= 0) throw new StepFailed(`The fare paid ${dollars(r.receipt.amount)} of ${dollars(r.receipt.quote)} after ${Math.round(v.route.s - from)} of ${Math.round(target.s - from)} m: its damage took all of it`, { receipt: r.receipt });
    return { metres: Math.round(target.s - from), amount: r.receipt.amount, quote: r.receipt.quote, secondsLeft: v.fare.left === null ? null : Math.round(v.fare.left) };
  });
  return drop.ok;
}

function scenarioFor(start, name) {
  return {
    id: 'fares-' + start,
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
        if (s.last.sticky?.card) break;
        fares++;
        if (await driveFare(s, n)) paid++;
        else if (fares - paid >= 2) break; // (two fares lost: the rest of the shift says no more)
        const v = await s.view();
        if (v.sticky?.card || (v.sticky && !v.sticky.shift.on && fares >= 1 && v.sticky.shift.done)) break;
      }
      await s.step('The shift ends with its card', async () => {
        await s.goal({ kind: 'brake' });
        const v = await s.until('the shift card', (v) => v.sticky?.card === 'sticky-shift-card', { sim: 330 });
        const shift = v.sticky.shift;
        if (!await s.eval(() => globalThis.__sticky.click('Drive free'))) throw new StepFailed('The shift card has no "Drive free" button');
        await s.until('the card to close', (v) => !v.sticky?.card, { sim: 10 });
        return { fares: shift.fares, cents: shift.cents, seconds: shift.t, driven: fares, paid };
      });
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
