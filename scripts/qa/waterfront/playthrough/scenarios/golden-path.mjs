// The first ten minutes of a new player, end to end: the start menu, the opening race from the Ferry
// Building to Marina Boulevard, the $1,000, the pickup on Marina Boulevard that the race books, the
// drive through the Presidio to Fort Point, the fare on the meter, and the next fare after it.
import { START_RACE, StepFailed } from '../session.mjs';
import { askOnce, firstPay, keepDriving } from './fares.mjs';

const dollars = (cents) => '$' + (cents / 100).toFixed(2);

/** What the player sees and what has the button X just now: the reason when a press finds nobody. */
const onScreen = (s) => s.eval(() => {
  const words = (id) => { const n = document.getElementById(id); return n && !n.hidden && n.getClientRects().length ? n.textContent.trim().slice(0, 60) : ''; };
  const loops = globalThis.__fogLoops, guns = window.__waterfront?.guns?.info?.();
  return { notice: words('notice'), button: words('hail'), offer: words('mission-offer') || words('pg-offer'),
    card: document.querySelector('.sticky-card')?.dataset.kind ?? '', body: document.body.className, x: [loops?.offering?.(), loops?.waiting?.(), loops?.here?.(), guns?.on, guns?.armed].map(Boolean).map(Number).join('') };
});

export const scenario = {
  id: 'golden-path', task: '#411',
  title: 'First visit: opening race, $1,000, Marina pickup, Fort Point drop-off',
  // (?opening=1 keeps the opening race on with the ?perf test hooks)
  query: { opening: '1' },
  minutes: 45,
  async run(s) {
    const start = await s.step('Open the game (first visit)', async () => {
      const v = await s.boot(scenario.query);
      if (v.mode !== 'intro') throw new StepFailed(`The game opened in "${v.mode}", not on its start menu`);
      if (!await s.eval((sel) => [...document.querySelectorAll(sel)].some((b) => b.getBoundingClientRect().width), START_RACE)) throw new StepFailed('The start menu has no "Start race" button');
      if (v.earnings.cents !== 0 || v.earnings.rides !== 0) throw new StepFailed(`A new player starts with ${dollars(v.earnings.cents)} and ${v.earnings.rides} rides, not $0`);
      return { bootSeconds: s.bootSeconds };
    });
    if (!start.ok) return;

    const grid = await s.step('Press "Start race"', async () => {
      await s.click(START_RACE);
      const v = await s.until('the race to leave the menu', (v) => v.mode === 'driver' && v.race.phase !== 'idle', { sim: 20, wall: 90 });
      if (v.race.course !== 'opening') throw new StepFailed(`The race is on course "${v.race.course}", not the opening course`);
      // (the countdown waits for the city around the grid: that part is real time, not game time)
      await s.goal({ kind: 'race', launch: true });
      const go = await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
      return { greenAfter: +go.t.toFixed(1), finish: Math.round(go.race.finish) };
    });
    if (!grid.ok) return;

    const race = await s.step('Race to Marina Boulevard', async () => {
      const v = await s.drive('the finish line', { kind: 'race' }, (v) => v.race.phase !== 'racing' && v.race.phase !== 'countdown' && v.race.phase !== 'grid',
        { sim: 900, progress: (v) => v.race.s, stall: 75 });
      // (the result card closes itself: the purse goes on the meter and the taxi drives on)
      const end = await s.until('the race to end', (v) => v.race.phase === 'idle' && v.race.result, { sim: 30 });
      const r = end.race.result;
      return { seconds: +v.race.seconds.toFixed(1), place: r.position, of: r.order.length, respawns: end.race.respawns, reward: r.reward ?? null };
    });
    if (!race.ok) return;

    await s.step('Get $1,000 for the first race', async () => {
      const v = await s.until('the purse on the meter', (v) => v.earnings.cents !== 0, { sim: 15 });
      if (v.earnings.cents !== 100000) throw new StepFailed(`The meter shows ${dollars(v.earnings.cents)} after the first race, not $1,000.00`, { earnings: v.earnings, result: v.race.result });
      return { cents: v.earnings.cents };
    });

    const booked = await s.step('Marina Boulevard pickup is booked', async () => {
      const v = await s.until('the pickup', (v) => v.fare.phase === 'pickup' && v.fare.target, { sim: 15 });
      const b = v.fare.booking;
      if (!/marina/i.test(b.pickup)) throw new StepFailed(`The pickup is on "${b.pickup}", not Marina Boulevard`);
      if (!/marine dr/i.test(b.drop)) throw new StepFailed(`The drop-off is on "${b.drop}", not Marine Drive at Fort Point`);
      return { pickup: b.pickup, drop: b.drop, quote: v.fare.quote, routeMetres: Math.round(v.route.length), toPickup: Math.round(v.fare.target.s - v.route.s) };
    });
    if (!booked.ok) return;
    if (!s.last.hasRouteAt) { await s.step('Drive the fare', async () => { throw new StepFailed('This build has no route hook for the bot (window.__waterfront.routeAt): the fare was not driven'); }); return; }

    const pickup = await s.step('Pull up at the pickup', async () => {
      const target = s.last.fare.target;
      const v = await s.drive('the rider to get in', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } },
        (v) => v.fare.phase === 'drop', { sim: 240, progress: (v) => (v.fare.phase === 'pickup' && Math.abs(v.car.speed) < .7 && v.fare.passenger ? 1e9 : v.route.s), stall: 60,
          fail: (v) => (v.fare.phase !== 'pickup' && v.fare.phase !== 'drop' ? `the fare is "${v.fare.phase}"` : null) });
      return { boardedAt: +v.t.toFixed(1), allowance: v.fare.left };
    });
    if (!pickup.ok) return;

    const drop = await s.step('Drive to Fort Point', async () => {
      const target = s.last.fare.target;
      const v = await s.drive('the drop-off', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } },
        (v) => v.fare.phase === 'complete', { sim: 1500, progress: (v) => v.route.s, stall: 90,
          fail: (v) => (v.fare.phase !== 'drop' && v.fare.phase !== 'complete' ? `the fare is "${v.fare.phase}"` : null) });
      return { metres: Math.round(v.route.s), secondsLeft: v.fare.left === null ? null : +v.fare.left.toFixed(0) };
    });
    if (!drop.ok) return;

    const trip = s.last.fare.tripId;
    await s.step('Get paid for the fare', async () => {
      const v = await firstPay(s, 100000);
      return { amount: v.receipt.amount, quote: v.receipt.quote, metres: v.receipt.metres, cents: v.earnings.cents };
    });

    await s.step('The next fare comes', async () => {
      await s.goal({ kind: 'idle' });
      await s.until('the rider to walk off', (v) => v.fare.phase !== 'drop' && v.fare.passenger !== 'boarded' && v.fare.passenger !== 'exiting' && v.fare.passenger !== 'alighting', { sim: 60 });
      await keepDriving(s);
      // (X on the pad asks for a rider, as E does on the keyboard. In a shift the next one comes by themselves some seconds after the pay)
      // (what the screen says after the press, and where the car stood, go into the report of a press that finds nobody: "No rider here")
      const booked = (v) => v.fare.phase === 'pickup' && v.fare.tripId !== trip, asked = [];
      const ask = async () => {
        const from = (await s.view()).car, before = await onScreen(s);
        const pressed = await askOnce(s); await s.pass(.4);
        const after = await onScreen(s);
        asked.push({ pressed, x: Math.round(from.x), z: Math.round(from.z), heading: +from.heading.toFixed(2), speed: +from.speed.toFixed(1), said: after.notice, before, after });
      };
      if (s.last.fare.phase !== 'pickup') await ask();
      const v = await s.until('a new booking', booked, { sim: 30 }).catch(async (e) => {
        // (would a second press have found one? The step fails all the same)
        if (!booked(await s.view())) await ask();
        throw new StepFailed(e.message, { ...e.detail, asked, afterTheSecondPress: (await s.view()).fare.phase });
      });
      return { pickup: v.fare.booking.pickup, drop: v.fare.booking.drop, quote: v.fare.quote, asked };
    });
  },
};
