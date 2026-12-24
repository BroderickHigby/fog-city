// Ride along from one of the game's starts: the game's own driver takes fares for ten minutes of game
// time and the player only watches. The bot's pad is at rest. What counts: the car keeps moving and fares
// are paid. Each time the game has to rescue its own driver is a finding ("moved"), and the step's result
// counts the rescues; a rescue alone does not fail the run.
import { StepFailed } from '../session.mjs';

const STARTS = {
  marina: 'Marina Green', ferry: 'Ferry Building', wharf: 'Fisherman’s Wharf', fort: 'Fort Mason', crissy: 'Crissy Field',
  'south-beach': 'South Beach', ballpark: 'Oracle Park', 'chestnut-shops': 'Chestnut Street', 'filbert-crest': 'Filbert Street',
  'lincoln-boulevard': 'Lincoln Boulevard', mission: 'Valencia Street', 'hayes-valley': 'Hayes Street', 'north-beach': 'Columbus Avenue',
  'pacific-heights': 'Fillmore Street', 'inner-richmond': 'Clement Street', castro: 'Castro Street', 'inner-sunset': 'Irving Street',
};
const RIDE_SECONDS = 600;

/**
 * May the game's driver stand now? A light or sign holds it, it is at the stop (`stopped`), a rider gets in or
 * out, a fare is let out, or the player has the wheel. A rider aboard (on the way to the drop-off) and no fare at
 * all are no reason to stand: the game's dispatch tries every second, so 2 minutes without a fare count too
 * (CodeRabbit, PR 249).
 */
export function mayStand(v, stopped) {
  return Boolean(v.waitingFor || stopped || ['boarding', 'exiting', 'alighting', 'walking-off'].includes(v.fare.passenger) || v.fare.phase === 'complete' || v.mode !== 'tour');
}

function scenarioFor(start, name) {
  return {
    id: 'ride-' + start,
    title: `Ride along from ${name}`,
    query: { view: start },
    minutes: 35,
    async run(s) {
      const open = await s.step('Open the game and press Ride along', async () => {
        const v = await s.boot({ view: start });
        // (the start menu keeps Ride along behind "More": a player presses that first)
        if (v.mode === 'intro' && !(await s.click('#tour', { must: false }))) { await s.click('.mc-more-btn'); await s.click('#tour'); }
        const d = await s.until('the ride to start', (v) => v.mode === 'tour', { sim: 10, wall: 60 });
        await s.goal({ kind: 'idle' });
        return { bootSeconds: s.bootSeconds, at: { x: Math.round(d.car.x), z: Math.round(d.car.z) } };
      });
      if (!open.ok) return;
      await s.step(`Ride for ${RIDE_SECONDS / 60} minutes`, async () => {
        const v0 = await s.view();
        let metres = 0, last = { x: v0.car.x, z: v0.car.z }, stood = 0, atStop = 0, lastT = v0.t, longest = 0, where = null;
        const v = await s.until('the ride to go on', (v) => v.t >= v0.t + RIDE_SECONDS, { sim: RIDE_SECONDS + 30, every: 500, fail: (v) => {
          const d = Math.hypot(v.car.x - last.x, v.car.z - last.z), dt = v.t - lastT;
          if (d < 60) metres += d; // (a rescue's jump is not driving)
          last = { x: v.car.x, z: v.car.z }; lastT = v.t;
          const still = Math.abs(v.car.speed) < .5, target = v.fare.target;
          const stopped = still && target && Math.hypot(target.x - v.car.x, target.z - v.car.z) < 15;
          const held = mayStand(v, stopped);
          stood = still && !held ? stood + dt : 0;
          atStop = stopped ? atStop + dt : 0;
          if (stood > longest) { longest = stood; where = { x: Math.round(v.car.x), z: Math.round(v.car.z) }; }
          if (v.mode !== 'tour') return `the ride ended by itself: the game is in "${v.mode}" mode`;
          if (atStop > 120) return `the taxi stood at the ${v.fare.phase === 'pickup' ? 'pickup' : 'drop-off'} for 2 minutes (rider ${v.fare.passenger ?? 'none'})`;
          return stood > 120 ? `the taxi stood for 2 minutes with nothing to wait for (fare ${v.fare.phase}, rider ${v.fare.passenger ?? 'none'})` : null;
        } });
        const result = { metres: Math.round(metres), rides: v.earnings.rides - v0.earnings.rides, cents: v.earnings.cents - v0.earnings.cents, rescues: v.sticky?.stalls ?? null, gaveUp: v.sticky?.gaveUp ?? null, shiftNotes: v.sticky?.total?.n ?? 0,
          longestStandSeconds: Math.round(longest), longestStandAt: where };
        if (result.rides < 1) throw new StepFailed(`No fare was paid in ${RIDE_SECONDS / 60} minutes of ride along (the taxi drove ${result.metres} m)`, result);
        if (result.metres < 1500) throw new StepFailed(`The taxi drove only ${result.metres} m in ${RIDE_SECONDS / 60} minutes`, result);
        return result;
      });
      await s.step('Take the wheel', async () => {
        // (a pull on the trigger takes the wheel from the game's driver)
        const from = (await s.view()).route.s;
        await s.goal({ kind: 'route' });
        await s.until('the player to drive', (v) => v.mode === 'driver', { sim: 15 });
        await s.until('the car to answer the player', (v) => Math.abs(v.route.s - from) > 30 || v.fare.phase === 'complete', { sim: 60 });
        await s.goal({ kind: 'idle' });
      });
    },
  };
}

export const scenarios = Object.entries(STARTS).map(([start, name]) => scenarioFor(start, name));
