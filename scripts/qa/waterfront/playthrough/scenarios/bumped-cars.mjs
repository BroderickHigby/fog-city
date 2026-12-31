// Cars of the street that the player bumps (#951): first cars that wait at a crosswalk, then cars that drive along. The one that was hit touches nobody on
// foot while it rolls, and afterwards the street goes on: no car stands at one place for longer than two rounds of the light take. It plays on a site too:
//   node scripts/qa/waterfront/playthrough/run.mjs --url https://fogcity.fun/ --scenario bumped-cars --seed 1 --out DIR
import { StepFailed } from '../session.mjs';
import { putAtSpeed } from './car-numbers.mjs';

const MPH = 2.23694, FEET = 3.28084;
/** Beside Marina Boulevard, 45 m before the light at Buchanan Street: out of the lanes, with the crosswalk in sight. [x, z, heading]. */
const PLACE = Object.freeze([-3487, -1075.5, 1.73]);
/**
 * Metres, metres a second and seconds. `clear`: free road behind a car that is to be bumped, `first`: free road before one that waits (it is the first of its
 * line), `rolls`: from this speed on a car that touches somebody has run into them, `stands`: longer than two rounds of the light at that junction
 * (four times 14 s of green, with yellow between them), so a car that stands for so long waits for something that does not come. `patience`: so long the
 * robot looks for a car with somebody on foot right before it; then it takes any car that waits.
 */
export const RULES = Object.freeze({ sees: 75, clear: 14, first: 9, waits: 1, rolls: 2, touch: .05, stands: 150, moved: 3, lost: 10, patience: 120 });

/** Where `p` is from a car: [metres ahead of its middle, metres to its right]. */
const from = (v, p) => { const S = Math.sin(v.heading), C = Math.cos(v.heading), dx = p.x - v.x, dz = p.z - v.z; return [dx * S - dz * C, dx * C + dz * S]; };
/** The free space between a car's body and the middle of somebody (less than 0: they are inside it). */
export function gap(v, p) {
  const [a, b] = from(v, p), ahead = Math.abs(a) - v.half, beside = Math.abs(b) - v.wide;
  return ahead < 0 && beside < 0 ? Math.max(ahead, beside) : Math.hypot(Math.max(0, ahead), Math.max(0, beside));
}
const free = (v, cars, least, most) => !cars.some((o) => { if (o.id === v.id) return false; const [a, b] = from(v, o); return a > least && a < most && Math.abs(b) < 3; });
/** The cars that wait as the first of their line, with room for the player behind them. The ones with somebody on foot right before them stand at the top. */
export const waiting = (cars, people, rules = RULES) => cars
  .filter((v) => v.speed < rules.waits && ['signal', 'people', 'stop'].includes(v.wait) && free(v, cars, -rules.clear, 0) && free(v, cars, 0, v.half * 2 + rules.first))
  .map((v) => ({ ...v, before: people.filter((p) => { const [a, b] = from(v, p); return a > v.half && a < v.half + 8 && Math.abs(b) < 3; }).length }))
  .sort((a, b) => b.before - a.before);
/** The cars that drive along, with room for the player behind them. */
export const driving = (cars, rules = RULES) => cars.filter((v) => !v.wait && v.speed > 4 && v.speed < 14 && free(v, cars, -rules.clear - 4, 0));
/** Writes into `log` (a Map of a car's id to { x, z, since, seen }) where each car stands at `now` seconds, and gives the longest stand there is: { car, seconds }. */
export function standing(log, cars, now, rules = RULES) {
  for (const v of cars) { const was = log.get(v.id); log.set(v.id, was && Math.hypot(v.x - was.x, v.z - was.z) <= rules.moved ? { ...was, seen: now } : { x: v.x, z: v.z, since: now, seen: now }); }
  for (const [id, at] of log) if (now - at.seen > rules.lost) log.delete(id);
  return cars.map((car) => ({ car, seconds: now - log.get(car.id).since })).sort((a, b) => b.seconds - a.seconds)[0] ?? { car: null, seconds: 0 };
}

const look = (s, reach = RULES.sees) => s.eval((reach) => {
  const w = window.__waterfront, { car, simTick } = w.info();
  return { now: simTick / 60, me: car.speed,
    cars: w.vehiclesNear(car.x, car.z, reach).traffic.map((v) => ({ id: v.id, model: v.model, x: v.x, z: v.z, heading: v.heading, speed: v.speed, wait: v.wait ?? null, half: v.size[0] / 2, wide: v.halfWidth ?? v.size[1] / 2 })),
    people: w.peopleApart(car.x, car.z, reach, .01, true).places.map(([id, x, z]) => ({ id, x, z })) };
}, reach);

export const scenario = {
  id: 'bumped-cars', task: '#951', title: 'Cars that wait at a crosswalk or drive along are bumped from behind: nobody on foot is touched, and the street goes on',
  minutes: 60, query: { view: 'marina' },
  async run(s) {
    const many = Number(process.env.PT_BUMPS ?? 4), slow = Number(process.env.PT_BUMP_MPH ?? 17) / MPH, log = new Map(); let longest = 0, bumps = 0;
    const open = await s.step('Open the game, press Drive and stand beside the light at Marina Boulevard', async () => {
      await s.boot({ view: 'marina', events: 'off' });
      await s.click('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await s.quiet('fare-ended-unpaid', 3600); // (somebody at the curb may hail the car that stands there; the next bump ends that ride)
      await stand();
      await s.picture('street-before');
    });
    if (!open.ok) return;
    async function stand() {
      await s.quiet('moved', 4);
      await s.goal({ kind: 'idle' });
      if (!await putAtSpeed(s, () => s.eval(([x, z, h]) => window.__waterfront.placeCar(x, z, h, 0), PLACE))) throw new StepFailed('The game did not take the car to its place beside the street', { place: PLACE });
      await s.goal({ kind: 'brake' });
      await s.pass(.5);
    }
    /** One look around: the cars and the people, and a car that does not go on ends the step. */
    const watch = async () => {
      const at = await look(s), most = standing(log, at.cars, at.now); longest = Math.max(longest, most.seconds);
      if (most.seconds > RULES.stands) { await s.picture('a-car-stands'); throw new StepFailed('A car stands in the street and does not go on', { model: most.car.model, x: +most.car.x.toFixed(1), z: +most.car.z.toFixed(1), waits: most.car.wait, seconds: Math.round(most.seconds), bumps }); }
      return at;
    };
    /** Bumps `many` cars that `pick` finds, each at `mps(car)`, and looks for 2.5 s how near the car comes to people on foot. */
    const all = async (name, pick, mps, none) => {
      const rows = [], done = new Set();
      for (let began = (await watch()).now; rows.length < many;) {
        await s.pass(.2);
        const at = await watch(), v = pick(at, at.now - began).find((c) => !done.has(c.id));
        if (!v) { if (at.now - began > 600) throw new StepFailed(none, { bumped: rows.length, seconds: Math.round(at.now - began) }); continue; }
        done.add(v.id); const lookedFor = Math.round(at.now - began); began = at.now;
        // (No pedal until the cars have met, then the brake: a driver who saw it too late.)
        const back = v.half + 2.4 + 5, speed = mps(v), row = { model: v.model, waits: v.wait, mph: Math.round(speed * MPH), lookedFor, peopleBefore: v.before, nearestFeet: null, rolledFeet: 0, fastestMph: 0, touched: null };
        await s.quiet('moved', 4);
        await s.goal({ kind: 'idle' });
        await s.eval(([x, z, h, v]) => { window.__waterfront.placeCar(x, z, h, v); }, [v.x - Math.sin(v.heading) * back, v.z + Math.cos(v.heading) * back, v.heading, speed]);
        for (let i = 0, hit = false; i < 25; i++) {
          await s.pass(.1);
          const { cars, people } = await look(s, 30), c = cars.find((o) => o.id === v.id);
          if (!c) break;
          if (!hit && c.speed > v.speed + 1) { hit = true; row.hit = true; await s.goal({ kind: 'brake' }); }
          const near = people.map((p) => ({ id: p.id, m: gap(c, p) })).sort((a, b) => a.m - b.m)[0];
          if (hit && near && (row.nearestFeet === null || near.m * FEET < row.nearestFeet)) row.nearestFeet = +(near.m * FEET).toFixed(1);
          if (hit && near && c.speed > RULES.rolls && near.m < RULES.touch) row.touched ??= near.id;
          row.fastestMph = Math.max(row.fastestMph, Math.round(c.speed * MPH)); row.rolledFeet = Math.max(row.rolledFeet, Math.round(Math.hypot(c.x - v.x, c.z - v.z) * FEET));
          if (i === 6) await s.picture(`${name}-${rows.length + 1}`);
        }
        await s.goal({ kind: 'brake' });
        if (row.hit) { rows.push(row); bumps++; s.log(`${name} ${rows.length}: ${row.model}, nearest ${row.nearestFeet ?? 'nobody'} feet, rolled ${row.rolledFeet} feet`); }
        await stand();
      }
      const touched = rows.filter((r) => r.touched !== null);
      if (touched.length) throw new StepFailed('A bumped car ran into somebody', { of: rows.length, touched });
      return { bumps: rows };
    };
    await s.step(`Bump ${many} cars that wait at the crosswalk, at ${Math.round(slow * MPH)} mph`, () => all('waiting', ({ cars, people }, looked) => waiting(cars, people).filter((v) => v.before || looked > RULES.patience), () => slow, 'No car waited at the light with room behind it'));
    await s.step(`Bump ${many} cars that drive along, 15 mph faster than they are`, () => all('driving', ({ cars }) => driving(cars), (v) => v.speed + 15 / MPH, 'No car drove along with room behind it'));
    await s.step('The street goes on: every car near the place has moved since the last bump', async () => {
      const last = (await watch()).now;
      for (;;) {
        await s.pass(.5);
        const at = await watch();
        if (at.now - last > 10 && at.cars.every((v) => log.get(v.id).since > last)) break;
      }
      await s.picture('street-after');
      return { bumps, longestStandSeconds: Math.round(longest) };
    });
  },
};
