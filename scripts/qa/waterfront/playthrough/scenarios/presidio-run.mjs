// The Presidio run (waterfront/sticky/presidio-run.mjs), the owner's ten-minute loop played end to end
// (2026-12-24): the start menu at the Ferry Building, the opening race along the waterfront to Marina
// Blvd, the pickup in its circle, the drive through the Marina Gate and past Crissy Field to Fort Point
// before the clock runs out, the results card with the loop time, the stars and the best loop, then
// "Race again" back to the grid. A picture at each stop of the loop.
import { StepFailed } from '../session.mjs';

const card = () => {
  const c = document.querySelector('.sticky-card[data-kind="sticky-run-card"]');
  return c && { text: c.innerText, rows: [...c.querySelectorAll('li')].map((li) => li.innerText.replace(/\s+/g, ' ')), stars: c.querySelectorAll('.stars span:not(.off)').length };
};

export const scenario = {
  id: 'presidio-run',
  title: 'The Presidio run: opening race, Marina pickup, Fort Point drop-off, results card, race again',
  query: { opening: '1' },
  minutes: 40,
  async run(s) {
    const t0 = s.simNow();
    const start = await s.step('Open the game at the Ferry Building', async () => {
      const v = await s.boot(scenario.query);
      if (v.mode !== 'intro') throw new StepFailed(`The game opened in "${v.mode}", not on its start menu`);
      await s.picture('menu');
      return { bootSeconds: s.bootSeconds };
    });
    if (!start.ok) return;

    const grid = await s.step('Start the race and wait for green', async () => {
      await s.click('#sticky-intro-race');
      await s.until('the grid', (v) => v.mode === 'driver' && v.race.phase !== 'idle', { sim: 20, wall: 90 });
      await s.picture('grid');
      await s.goal({ kind: 'race', launch: true });
      const go = await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
      return { greenAfter: +go.t.toFixed(1) };
    });
    if (!grid.ok) return;

    const race = await s.step('Race to Marina Boulevard', async () => {
      const v = await s.drive('the finish line', { kind: 'race' }, (v) => !['racing', 'countdown', 'grid'].includes(v.race.phase),
        { sim: 900, progress: (v) => v.race.s, stall: 75 });
      const end = await s.until('the race to end', (v) => v.race.phase === 'idle' && v.race.result, { sim: 30 });
      return { seconds: +v.race.seconds.toFixed(1), place: end.race.result.position, of: end.race.result.order.length };
    });
    if (!race.ok) return;

    const booked = await s.step('The Fort Point fare is booked', async () => {
      const v = await s.until('the pickup', (v) => v.fare.phase === 'pickup' && v.fare.target, { sim: 15 });
      const b = v.fare.booking;
      if (!/marina/i.test(b.pickup) || !/marine dr/i.test(b.drop)) throw new StepFailed(`The fare goes from "${b.pickup}" to "${b.drop}", not Marina Blvd to Marine Dr`);
      return { pickup: b.pickup, drop: b.drop, quote: v.fare.quote, routeMetres: Math.round(v.route.length) };
    });
    if (!booked.ok || !s.last.hasRouteAt) return;

    const pickup = await s.step('Pull up in the pickup circle', async () => {
      const target = s.last.fare.target;
      const v = await s.drive('the rider to get in', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } },
        (v) => v.fare.phase === 'drop', { sim: 240, progress: (v) => (v.fare.phase === 'pickup' && Math.abs(v.car.speed) < .7 && v.fare.passenger ? 1e9 : v.route.s), stall: 60,
          fail: (v) => (v.fare.phase !== 'pickup' && v.fare.phase !== 'drop' ? `the fare is "${v.fare.phase}"` : null) });
      await s.picture('boarded');
      return { boardedAt: +v.t.toFixed(1), clock: Math.round(v.fare.left) };
    });
    if (!pickup.ok) return;

    const drop = await s.step('Drive through the Presidio to Fort Point', async () => {
      const target = s.last.fare.target;
      const v = await s.drive('the drop-off', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } },
        (v) => v.fare.phase === 'complete', { sim: 900, progress: (v) => v.route.s, stall: 90,
          fail: (v) => (v.fare.phase !== 'drop' && v.fare.phase !== 'complete' ? `the fare is "${v.fare.phase}"` : null) });
      await s.picture('fort-point');
      return { metres: Math.round(v.route.s), secondsLeft: v.fare.left === null ? null : Math.round(v.fare.left) };
    });
    if (!drop.ok) return;

    const result = await s.step('The results card', async () => {
      await s.goal({ kind: 'idle' });
      let c = null;
      for (let i = 0; i < 60 && !(c = await s.eval(card)); i++) { const t = s.last.t; await s.until('a second of game time', (v) => v.t > t + 1, { sim: 5 }); }
      if (!c) throw new StepFailed('No results card within 60 s of the drop-off');
      await s.picture('results');
      if (!/Best/i.test(c.text)) throw new StepFailed('The card shows no best loop', c);
      if (c.rows.length < 4) throw new StepFailed('The card has fewer than 4 rows', c);
      return { stars: c.stars, rows: c.rows, loopGameSeconds: Math.round(s.simNow() - t0) };
    });
    if (!result.ok) return;

    await s.step('Race again', async () => {
      await s.click('.sticky-card[data-kind="sticky-run-card"] button.go');
      const v = await s.until('the grid again', (v) => v.race.phase === 'grid' || v.race.phase === 'countdown' || v.race.phase === 'racing', { sim: 30, wall: 120 });
      if (v.race.course !== 'opening') throw new StepFailed(`Race again set the "${v.race.course}" course`);
      if (await s.eval(card)) throw new StepFailed('The results card stays up over the grid');
      await s.picture('grid-again');
      return { phase: v.race.phase, at: [Math.round(v.car.x), Math.round(v.car.z)] };
    });
  },
};
