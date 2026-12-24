// Keyboard play: the bots so far hold a gamepad, most players of the web game use a keyboard. These
// scenarios play by keys only (keys.page.js): the first visit from the start menu on (Enter, Space, W or
// the up arrow starts the race), and a fare shift from three starts, with E to ask for a rider.
import { StepFailed } from '../session.mjs';
import { driveFare } from './fares.mjs';

const dollars = (cents) => '$' + (cents / 100).toFixed(2);
const PAGE = new URL('../keys.page.js', import.meta.url);
/** The key that starts the race from the start menu, by seed: each key the guide names gets a turn. */
const START_KEYS = ['Enter', 'w', ' ', 'ArrowUp'];
// (seed 0 and below too: the runner takes any whole seed)
const keyOf = (seed) => { const n = START_KEYS.length; return START_KEYS[(((seed - 1) % n) + n) % n]; };

/** Play by keys from now on (W A S D, or the arrows for odd seeds past the first). */
export async function keysOn(s, style = 'wasd') { return s.eval((st) => window.__pt.keys.start(st), style); }
/** One short key press on the focused element, as a player presses it. */
export async function press(s, key) { return s.eval((k) => window.__pt.keys.press(k), key); }

export const golden = {
  id: 'keys-golden-path',
  title: 'First visit by keyboard only: opening race, $1,000, Marina pickup, Fort Point, E for the next fare',
  query: { opening: '1' },
  page: PAGE,
  minutes: 45,
  async run(s, { seed = 1 } = {}) {
    const start = await s.step('Open the game (first visit)', async () => {
      const v = await s.boot(golden.query);
      if (v.mode !== 'intro') throw new StepFailed(`The game opened in "${v.mode}", not on its start menu`);
      const focus = await s.eval(() => ({ id: document.activeElement?.id || document.activeElement?.tagName, race: Boolean(document.getElementById('sticky-intro-race')) }));
      if (!focus.race) throw new StepFailed('The start menu has no "Start race" button');
      return { bootSeconds: s.bootSeconds, focus: focus.id };
    });
    if (!start.ok) return;

    const key = keyOf(seed);
    const grid = await s.step(`Press ${key === ' ' ? 'Space' : key} on the start menu`, async () => {
      await keysOn(s, key === 'ArrowUp' ? 'arrows' : 'wasd');
      const sent = await press(s, key);
      const v = await s.until('the race to leave the menu', (v) => v.mode === 'driver' && v.race.phase !== 'idle', { sim: 20, wall: 90 });
      if (v.race.course !== 'opening') throw new StepFailed(`The race is on course "${v.race.course}", not the opening course`);
      await s.goal({ kind: 'race', launch: true });
      const go = await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
      return { sentTo: sent.target, greenAfter: +go.t.toFixed(1) };
    });
    if (!grid.ok) return;

    const race = await s.step('Race to Marina Boulevard by keys', async () => {
      const v = await s.drive('the finish line', { kind: 'race' }, (v) => !['racing', 'countdown', 'grid'].includes(v.race.phase),
        { sim: 900, progress: (v) => v.race.s, stall: 75 });
      const end = await s.until('the race to end', (v) => v.race.phase === 'idle' && v.race.result, { sim: 30 });
      const r = end.race.result;
      return { seconds: +v.race.seconds.toFixed(1), place: r.position, of: r.order.length, respawns: end.race.respawns, presses: end.extra.keys?.presses };
    });
    if (!race.ok) return;

    await s.step('Get $1,000 for the first race', async () => {
      const v = await s.until('the purse on the meter', (v) => v.earnings.cents !== 0, { sim: 15 });
      if (v.earnings.cents !== 100000) throw new StepFailed(`The meter shows ${dollars(v.earnings.cents)} after the first race, not $1,000.00`);
      return { cents: v.earnings.cents };
    });

    const booked = await s.step('Marina Boulevard pickup is booked', async () => {
      const v = await s.until('the pickup', (v) => v.fare.phase === 'pickup' && v.fare.target, { sim: 15 });
      const b = v.fare.booking;
      if (!/marina/i.test(b.pickup)) throw new StepFailed(`The pickup is on "${b.pickup}", not Marina Boulevard`);
      return { pickup: b.pickup, drop: b.drop, quote: v.fare.quote };
    });
    if (!booked.ok) return;

    const pickup = await s.step('Pull up at the pickup by keys', async () => {
      const target = s.last.fare.target;
      const v = await s.drive('the rider to get in', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } },
        (v) => v.fare.phase === 'drop', { sim: 240, stall: 60, progress: (v) => (v.fare.phase === 'pickup' && Math.abs(v.car.speed) < .7 && v.fare.passenger ? 1e9 : v.route.s),
          fail: (v) => (v.onFoot ? 'the driver got out of the taxi' : v.fare.phase !== 'pickup' && v.fare.phase !== 'drop' ? `the fare is "${v.fare.phase}"` : null) });
      return { boardedAt: +v.t.toFixed(1) };
    });
    if (!pickup.ok) return;

    const drop = await s.step('Drive to Fort Point by keys', async () => {
      const target = s.last.fare.target;
      const v = await s.drive('the drop-off', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } },
        (v) => v.fare.phase === 'complete', { sim: 1500, progress: (v) => v.route.s, stall: 90,
          fail: (v) => (v.onFoot ? 'the driver got out of the taxi' : v.fare.phase !== 'drop' && v.fare.phase !== 'complete' ? `the fare is "${v.fare.phase}"` : null) });
      return { metres: Math.round(v.route.s) };
    });
    if (!drop.ok) return;

    await s.step('Get paid for the fare', async () => {
      const v = await s.until('the receipt', (v) => v.receipt && v.earnings.rides === 1, { sim: 60 });
      if (v.receipt.amount <= 0) throw new StepFailed(`The fare paid ${dollars(v.receipt.amount)}`, { receipt: v.receipt });
      if (v.earnings.cents !== 100000 + v.receipt.amount) throw new StepFailed(`The meter shows ${dollars(v.earnings.cents)}: not $1,000 and the fare's ${dollars(v.receipt.amount)}`);
      return { amount: v.receipt.amount, cents: v.earnings.cents };
    });

    await s.step('E asks for the next fare', async () => {
      await s.goal({ kind: 'idle' });
      await s.until('the rider to walk off', (v) => v.fare.phase !== 'drop' && !['boarded', 'exiting', 'alighting'].includes(v.fare.passenger), { sim: 60 });
      const before = s.last.fare.tripId;
      const sent = await press(s, 'e');
      const v = await s.until('a new booking', (v) => v.fare.phase === 'pickup' && v.fare.tripId !== before, { sim: 30 });
      return { sentTo: sent.target, pickup: v.fare.booking.pickup, drop: v.fare.booking.drop };
    });
  },
};

const STARTS = { marina: 'Marina Green', mission: 'Valencia Street', 'north-beach': 'Columbus Avenue' };

function sharedShift(start, name) {
  const scenario = {
    id: 'keys-fares-' + start,
    title: `Fare shift by keyboard from ${name}`,
    query: { view: start },
    page: PAGE,
    minutes: 40,
    async run(s, { seed = 1 } = {}) {
      const open = await s.step('Open the game and press Enter on "Take the wheel"', async () => {
        const v = await s.boot(scenario.query);
        await keysOn(s, seed === 3 ? 'arrows' : 'wasd');
        if (v.mode === 'intro') {
          // (the front's first choice has the focus: Enter presses it, as a player's Enter does. A button
          // activates only on a trusted key, and the intro's key handler leaves a key on #drive to the button,
          // so this is the browser's own keyboard, not a made-up KeyboardEvent.)
          const focus = await s.eval(() => document.activeElement?.id || null);
          if (focus !== 'drive') await s.eval(() => document.getElementById('drive')?.focus());
          await s.page.keyboard.press('Enter');
        }
        const d = await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
        return { bootSeconds: s.bootSeconds, at: { x: Math.round(d.car.x), z: Math.round(d.car.z) } };
      });
      if (!open.ok) return;
      const ask = () => press(s, 'e');
      let fares = 0, paid = 0;
      for (let n = 1; n <= 6; n++) {
        if (s.last.sticky?.card) break;
        fares++;
        if (await driveFare(s, n, { ask })) paid++;
        else if (fares - paid >= 2) break;
        const v = await s.view();
        if (v.onFoot) { await s.step('The driver is still in the taxi', async () => { throw new StepFailed('The driver got out of the taxi while driving by keys', { at: v.onFoot }); }); break; }
        if (v.sticky?.card || (v.sticky && !v.sticky.shift.on && fares >= 1 && v.sticky.shift.done)) break;
      }
      await s.step('The shift ends with its card', async () => {
        await s.goal({ kind: 'brake' });
        const v = await s.until('the shift card', (v) => v.sticky?.card === 'sticky-shift-card', { sim: 330 });
        const shift = v.sticky.shift;
        if (!await s.eval(() => globalThis.__sticky.click('Drive free'))) throw new StepFailed('The shift card has no "Drive free" button');
        await s.until('the card to close', (v) => !v.sticky?.card, { sim: 10 });
        return { fares: shift.fares, cents: shift.cents, driven: fares, paid, presses: v.extra.keys?.presses };
      });
    },
  };
  return scenario;
}

// (the keyboard page and the start key of a seed: the Presidio run by keys, presidio-run.mjs, uses them too)
export { PAGE as KEYS_PAGE, keyOf };
export const scenarios = [golden, ...Object.entries(STARTS).map(([start, name]) => sharedShift(start, name))];
