// How the player's car turns and drifts, measured in the running game with the stick of a controller: the same turn before a
// race, in it, after it and after a crash, and the drift of a race. The numbers it must reach are the owner's (../tasks.mjs has
// the tasks); waterfront/race/driving-wishes.spec-node.mjs measures the same things without the page around the car.
// The road is the wide street of car-numbers, South Van Ness Avenue: straight, and level at the places below.
import { HAND } from '../bot-core.mjs';
import { StepFailed } from '../session.mjs';
import { FEET, MPH, WIDE, hold, lineOf, place, putAtSpeed } from './car-numbers.mjs';
import { aloneAtCurb } from './curb-cars.mjs';
import { raceOver } from './fares.mjs';
import { pickCourse } from './races.mjs';

const STEP = 1 / 60;
/** A turn at full lock starts this far on the other side of the street's middle (m): so it ends before the curb, where poles and bins stand. */
const LANE = 5.4;
// The notes of straight.page.js: [step, speed, along, across, height, slide, turned, gas, brake, knocked, yaw, wheel, stick, drifting, ...].
const SPEED = 1, SLIDE = 5, TURNED = 6, YAW = 10, WHEEL = 11, STICK = 12, DRIFTING = 13;
/** Metres from the middle of the car to an axle (src/sim/car.ts, the wheels at 2.76 m). */
const AXLE = 1.38;
const degrees = (r) => r * 180 / Math.PI, round = (v, n = 1) => +v.toFixed(n);

/** The notes from the first step on in which the stick is at its end. */
export const lock = (notes) => { const k = notes.findIndex((q) => Math.abs(q[STICK]) > .99); return k < 0 ? [] : notes.slice(k); };
/** The steps after the full stick in which a turn counts, by mph. The tires first swing in for half a second (a race's quicker
 *  than a street's); from 60 mph on they settle sooner, and the road ends after 48 steps (at 60 mph after 45: a car turns tighter there). */
const SETTLED = { 30: [36, 54], 40: [36, 54], 60: [28, 44], 80: [24, 48] };
/** Metres along the road where a try can begin: from there on the street is level and free for every turn below. (At some other places its
 *  crossings and its slope change the turn by a few percent.) */
export const PLACES = Object.freeze([350, 510, 550, 580, 1420, 1520]);
/** The same for the turn at 40 mph alone, which comes after a crash: there are more such places. */
export const LEVEL = Object.freeze([350, 510, 890, 1420, 1520, 1810]);
/** Each try begins somewhere else: where a car stands at the curb behind the turn, it stands there for the next try too. */
const placesOf = (n) => PLACES.map((_, k) => PLACES[(k + n - 1) % PLACES.length]);
/** How hard the car turns at full lock, in g (its speed by how fast it turns), `a` to `b` steps after the stick came to its end;
 *  null while the run is shorter, and when the car jumped in it (a race puts a lost car back). */
export function turnG(notes, [a, b] = SETTLED[40]) {
  const run = lock(notes), part = run.filter((q) => q[0] - run[0][0] >= a && q[0] - run[0][0] <= b);
  if (part.length < 2 || part.at(-1)[0] - run[0][0] < b || jumped(run)) return null;
  return part.reduce((sum, q) => sum + Math.abs(q[SPEED] * q[YAW]), 0) / part.length / 9.81;
}
/** Is there a step in which the car went farther than any car drives (100 m/s)? */
export const jumped = (notes) => notes.some((q, k) => k > 0 && Math.hypot(q[2] - notes[k - 1][2], q[3] - notes[k - 1][3]) > 100 * STEP * (q[0] - notes[k - 1][0]) + .5);
/** Degrees between the way the car points and the way it goes. */
export const slip = (q) => Math.abs(degrees(Math.atan2(q[SLIDE], Math.max(.1, q[SPEED]))));
/** How far each axle slides across the way its own wheels roll (metres), and the largest slip (degrees). */
export function axles(notes) {
  let front = 0, rear = 0, most = 0;
  for (let k = 1; k < notes.length; k++) {
    const q = notes[k], dt = (q[0] - notes[k - 1][0]) * STEP, w = q[WHEEL];
    // (the front wheels roll where they are steered)
    front += Math.abs((q[SLIDE] + q[YAW] * AXLE) * Math.cos(w) - q[SPEED] * Math.sin(w)) * dt;
    rear += Math.abs(q[SLIDE] - q[YAW] * AXLE) * dt;
    most = Math.max(most, slip(q));
  }
  return { front, rear, most };
}
/** Seconds from the step in which the stick is let go to the first one without a drift and with under `limit` degrees of slip. */
export function outOfDrift(notes, limit = 6) {
  const run = lock(notes), k = run.findIndex((q) => Math.abs(q[STICK]) < .01);
  if (k < 0) return null;
  const end = run.slice(k).find((q) => !q[DRIFTING] && slip(q) < limit);
  return end ? (end[0] - run[k][0]) * STEP : null;
}
/** The largest difference of `runs` ({ name: { turn: g } }) from the first of them, in percent: { percent, run, turn }. */
export function apart(runs) {
  const [[, first], ...others] = Object.entries(runs);
  let worst = { percent: 0 };
  for (const [run, turns] of others) for (const [turn, g] of Object.entries(turns)) {
    const percent = Math.abs(g / first[turn] - 1) * 100;
    if (percent > worst.percent) worst = { percent: round(percent), run, turn };
  }
  return worst;
}

const contact = (s) => s.eval(() => JSON.stringify(window.__waterfront.info().lastContact ?? null));
/** The car is whole: a wreck answers no pedal, also at another place, until the game puts it back on the road itself, six seconds after the
 *  crash at the latest (waterfront/wrecks/back.mjs). A try that ended in a house took the next ones with it on GitHub's machines. */
export async function whole(s) {
  for (let n = 0; n < 80 && await s.eval(() => window.__waterfront.info().wrecks?.phase === 'wreck'); n++) await s.pass(.1);
}
/**
 * The car on a free part of the road at `mph`, in the lane `lane` metres right of the middle and `off` radians right of the
 * road's direction, and from that very step on the pedals of `plan` (straight.page.js): the page drives the whole try, so
 * each one is the same. In a race the car stands on the course for a moment first (`course`, a pose of it), because a race
 * puts a car back that is off the course for three seconds.
 */
export async function start(s, { course, mph, lane, off = 0, plan, places: along = PLACES }) {
  await whole(s);
  if (course) {
    await s.eval((p) => window.__waterfront.placeCar(p.x, p.z, p.heading), course);
    await s.pass(.1);
  }
  await s.quiet('moved', 3);
  const places = along.map((a) => ({ ...lineOf(WIDE, a, lane), ahead: lineOf(WIDE, a + 30, lane) }));
  const ok = await putAtSpeed(s, () => s.eval(({ places, line, off, speed, plan }) => {
    const w = window.__waterfront, at = places.find((p) => !w.vehiclesNear(p.ahead.x, p.ahead.z, 55).traffic.length) ?? places[0];
    return w.placeCar(at.x, at.z, at.heading + off, speed) && window.__pt.straight.hold(plan) && window.__pt.straight.go(line);
  }, { places, line: lineOf(WIDE, 0, lane), off, speed: mph / MPH, plan }));
  if (!ok) throw new StepFailed('The game did not take the car to the road');
}
/** The notes of the try until `done(notes)`, at most `seconds`. */
export async function watch(s, done, seconds) {
  const notes = [], end = (await s.view()).t + seconds;
  for (;;) {
    await s.pass(.1);
    notes.push(...await s.eval(() => window.__pt.straight.take()));
    if (done(notes) || (await s.view()).t > end) return notes;
  }
}
const locked = (n, steps) => { const run = lock(n); return run.length > 0 && run.at(-1)[0] - run[0][0] >= steps; };

/** One turn at full lock with the speed held, right (1) or left (-1), in g. A try with a hit says nothing about the car. */
async function turn(s, course, mph, side) {
  const v = mph / MPH, part = SETTLED[mph];
  for (let n = 1; ; n++) {
    const before = await contact(s);
    await start(s, { course, mph, lane: -LANE * side, places: placesOf(n), plan: [{ steps: 18, keep: v }, { steps: part[1] + 4, keep: v, steer: side, free: true }, { brake: 1 }] });
    const notes = await watch(s, (q) => locked(q, part[1]), 3), g = turnG(notes, part);
    if (g && await contact(s) === before) return round(g, 3);
    if (n === 5) throw new StepFailed(`The turn at ${mph} mph gave no number in five tries`, { contact: await contact(s), notes: notes.filter((_, k) => k % 6 === 0).slice(0, 20) });
  }
}
const TURNS = [[30, 1], [40, 1], [40, -1], [60, 1], [80, -1]];
async function turns(s, course = null) {
  const out = {};
  for (const [mph, side] of TURNS) out[`${mph} mph ${side > 0 ? 'right' : 'left'}`] = await turn(s, course, mph, side);
  return out;
}

/**
 * Into the back of a car at the curb at 50 mph (from 54 mph on a crash throws the driver out: waterfront/bail/bail.mjs), out of it with
 * the game's own reset (D-pad up), and from there on along the road at 40 mph to the next level place, there the stick to one side:
 * { mph, g }. No new car after the hit, so what the hit did to it is still there.
 */
export async function crashAndTurn(s, side) {
  // (the way to the car is 40 m; what stands behind that car does not matter)
  const v = 40 / MPH, part = SETTLED[40], tried = [], cars = await aloneAtCurb(s, { before: 45, behind: 0 });
  // (over to the lane from which the turn has the road's whole width takes 70 m; far from the hit a street car comes in the way)
  const next = (along) => LEVEL.find((a) => a > along + 70 && a < along + 200), list = cars.filter((car) => next(car[0]));
  if (!list.length) throw new StepFailed('No car stands at the curb with free room before it and a level place behind it', { cars: cars.map((car) => Math.round(car[0])) });
  for (const car of list.slice(0, 5)) {
    // (the street round it loads first, with the car itself)
    await place(s, car[0] - 40, 0, car[1], 0, WIDE); await s.pass(3);
    await place(s, car[0] - 40, 50 / MPH, car[1], 0, WIDE);
    const before = await contact(s), into = await watch(s, (q) => q.length > 90, 3), struck = await contact(s);
    if (struck === before) { tried.push({ car, hit: false }); continue; }
    await s.eval(() => window.__pt.straight.end());
    await s.tap(12);
    await s.pass(1.5);
    const c = (await s.view()).car, free = await contact(s);
    await s.eval((line) => window.__pt.straight.go(line), lineOf(WIDE, 0, -LANE * side));
    await hold(s, [{ to: next(car[0]), keep: v }, { steps: part[1] + 4, keep: v, steer: side, free: true }, { brake: 1, free: true }]);
    const g = turnG(await watch(s, (q) => locked(q, part[1]), 16), part), hit = { mph: round(Math.max(...into.map((q) => q[SPEED])) * MPH, 0), after: round(into.at(-1)[SPEED] * MPH, 0) };
    if (g && await contact(s) === free) return { ...hit, g: round(g, 3) };
    tried.push({ car, ...hit, reset: { x: round(c.x), z: round(c.z), heading: round(c.heading, 2) }, g, contact: JSON.parse(await contact(s))?.key });
  }
  throw new StepFailed(`No ${side > 0 ? 'right' : 'left'} turn after a crash could be measured`, { tried });
}

/** One drift, in a race (`course`) or in the street (null): the stick at its end and the drift button (`buttons`) for `seconds`, then
 *  only gas. The car starts `off` degrees left of the road, so that it leaves the drift along it. `held`: the notes with the stick at its end. */
export async function drift(s, course, mph, { seconds = .6, off = 0, buttons = { [HAND.drift]: 1 } } = {}) {
  const v = mph / MPH;
  for (let n = 1; ; n++) {
    const before = await contact(s);
    // (from the right, two feet clear of the cars at the curb)
    await start(s, { course, mph, lane: off ? 4.6 : -LANE, off: -off * Math.PI / 180, places: placesOf(n), plan: [
      { steps: 18, keep: v }, { steps: Math.round(seconds * 60), keep: v, steer: 1, free: true, buttons }, { gas: 1, free: true }] });
    const notes = await watch(s, (q) => outOfDrift(q) !== null, 3), hit = await contact(s) !== before || jumped(notes);
    if (!hit || n === 5) return { notes, held: lock(notes).filter((q) => Math.abs(q[STICK]) > .99), hit };
  }
}

export const scenario = {
  id: 'car-turns',
  title: 'The player\'s car in a turn: the same before a race, in it, after it and after a crash; and the drift, that only the rear steps out of',
  // (parked=1: the turn after a crash needs a car at the curb, and the game has none: waterfront/parked-share.mjs. No readyHold: in the
  // race the car goes from the course to the road and back within three seconds, and no photo may cover that: car-numbers underPhoto)
  query: { view: 'inner-sunset', parked: '1', readyHold: null },
  page: [new URL('../straight.page.js', import.meta.url), new URL('./races.page.js', import.meta.url)],
  task: '#502',
  minutes: 25,
  async run(s) {
    const runs = {}, end = () => s.eval(() => window.__pt.straight.end());
    const open = await s.step('Open the game, take the wheel, and turn on a wide street', async () => {
      const v = await s.boot(scenario.query);
      if (v.mode === 'intro') await s.click('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await place(s, 450, 0, 0, 0, WIDE); await s.pass(3);
      runs['before a race'] = await turns(s);
      return { g: runs['before a race'] };
    });
    if (!open.ok) return;

    await place(s, 450, 0, 0, 0, WIDE); await end();
    await s.quiet('moved', 600);
    if ((await pickCourse(s, 'castro')).ok) {
      let course = null;
      const go = await s.step('The same turns in a race', async () => {
        await s.goal({ kind: 'idle' });
        const g = await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
        course = { x: g.car.x, z: g.car.z, heading: g.car.heading };
        await s.pass(6); // (the others are on their way)
        runs['in a race'] = await turns(s, course);
        const v = await s.view();
        if (v.race.phase !== 'racing') throw new StepFailed(`The race went to "${v.race.phase}" during the turns`, { g: runs['in a race'] });
        return { g: runs['in a race'] };
      });
      if (go.ok) {
        await s.step('Under 25 mph no drift starts', async () => {
          const out = {};
          for (const mph of [12, 18, 23]) {
            const { held, hit } = await drift(s, course, mph, { seconds: 1 });
            out[`${mph} mph`] = { drift: held.some((q) => q[DRIFTING]), slip: round(Math.max(...held.map(slip))), ...(hit ? { hit } : {}) };
          }
          const bad = Object.entries(out).filter(([, d]) => d.drift || d.slip > 8);
          if (bad.length) throw new StepFailed(`The car drifts at ${bad.map(([k, d]) => `${k} (${d.slip} degrees)`).join(', ')}`, out);
          return out;
        });
        const slides = {};
        await s.step('In a drift the rear slides at least three times as far as the front', async () => {
          for (const [mph, off] of [[45, 40], [60, 30]]) {
            const { notes, held, hit } = await drift(s, course, mph, { off }), k = held.findIndex((q) => q[DRIFTING]);
            if (k < 0) throw new StepFailed(`No drift started at ${mph} mph`, { notes: held.filter((_, k) => k % 6 === 0).slice(0, 12) });
            const a = axles(held.slice(k)), out = outOfDrift(notes);
            slides[`${mph} mph`] = { rearFeet: round(a.rear * FEET), frontFeet: round(a.front * FEET), times: round(a.rear / Math.max(.01, a.front)), slip: round(a.most, 0), outAfter: out === null ? null : round(out, 2), ...(hit ? { hit } : {}) };
          }
          const bad = Object.entries(slides).filter(([, d]) => d.times < 3);
          if (bad.length) throw new StepFailed(`At ${bad.map(([k, d]) => `${k} the rear slides ${d.rearFeet} ft and the front ${d.frontFeet} ft`).join(', at ')}`, slides);
          return slides;
        });
        await s.step('The car leaves a drift within a second after letting go', async () => {
          const out = Object.fromEntries(Object.entries(slides).map(([k, d]) => [k, d.outAfter]));
          if (!Object.keys(out).length) throw new StepFailed('There was no drift to leave');
          const bad = Object.entries(out).filter(([, t]) => t === null || t > 1);
          if (bad.length) throw new StepFailed(`After ${bad.map(([k, t]) => `${t ?? 'more than 2.5'} s at ${k}`).join(', ')}, not one`, out);
          return out;
        });
      }
      await end();
      await s.step('The same turns after the race', async () => {
        await s.goal({ kind: 'brake' });
        if (!(await s.view()).menuOpen) await s.key('Escape');
        await s.until('the menu', (v) => v.menuOpen, { sim: 3, wall: 20 });
        await s.click('#restart');
        await raceOver(s);
        if ((await s.view()).menuOpen) await s.key('Escape');
        await place(s, 450, 0, 0, 0, WIDE); await s.pass(3);
        runs['after a race'] = await turns(s);
        return { g: runs['after a race'] };
      });
    }
    await s.step('The same turn after a crash at 50 mph', async () => {
      const right = await crashAndTurn(s, 1), left = await crashAndTurn(s, -1);
      runs['after a crash'] = { '40 mph right': right.g, '40 mph left': left.g };
      return { right, left };
    });
    await end();
    await s.step('All these turns are less than 2 percent apart', async () => {
      const worst = apart(runs);
      if (Object.keys(runs).length < 4) throw new StepFailed(`Only measured ${Object.keys(runs).join(', ')}`, runs);
      if (worst.percent >= 2) throw new StepFailed(`The turn "${worst.turn}" ${worst.run} is ${worst.percent} percent apart from the one before a race`, runs);
      return { ...worst, runs };
    });
  },
};
