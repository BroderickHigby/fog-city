// How the player's car turns and drifts, measured in the running game with the stick of a controller: the same turn before a
// race, in it, after it and after a crash, and the drift of a race. The numbers it must reach are the owner's (../tasks.mjs has
// the tasks); waterfront/race/driving-wishes.spec-node.mjs measures the same things without the page around the car.
// The road is the one of car-numbers: the Great Highway, straight and level, three lanes wide.
import { StepFailed } from '../session.mjs';
import { FEET, MPH, ROAD, hold, lineOf, place } from './car-numbers.mjs';
import { pickCourse } from './races.mjs';

const STEP = 1 / 60, LANE = 3.6;
// The notes of straight.page.js: [step, speed, along, across, height, slide, turned, gas, brake, knocked, yaw, wheel, stick, drifting].
const SPEED = 1, SLIDE = 5, TURNED = 6, YAW = 10, WHEEL = 11, STICK = 12, DRIFTING = 13;
/** Metres from the middle of the car to an axle (src/sim/car.ts, the wheels at 2.76 m). */
const AXLE = 1.38;
const degrees = (r) => r * 180 / Math.PI, round = (v, n = 1) => +v.toFixed(n);

/** The notes from the first step on in which the stick is at its end. */
export const lock = (notes) => { const k = notes.findIndex((q) => Math.abs(q[STICK]) > .99); return k < 0 ? [] : notes.slice(k); };
/** Metres of radius of a turn at full lock: the way by the angle, `a` to `b` steps after the stick came to its end. */
export function turnRadius(notes, a = 24, b = 42) {
  const run = lock(notes), part = run.filter((q) => q[0] - run[0][0] >= a && q[0] - run[0][0] <= b);
  if (part.length < 2 || part.at(-1)[0] - run[0][0] < b) return null;
  let way = 0;
  for (let k = 1; k < part.length; k++) way += (part[k][0] - part[k - 1][0]) * STEP * (part[k][SPEED] + part[k - 1][SPEED]) / 2;
  const turned = Math.abs(part.at(-1)[TURNED] - part[0][TURNED]);
  return turned > .01 ? way / turned : null;
}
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
/** The largest difference of `runs` ({ name: { turn: feet } }) from the first of them, in percent: { percent, run, turn }. */
export function apart(runs) {
  const [[, first], ...others] = Object.entries(runs);
  let worst = { percent: 0 };
  for (const [run, turns] of others) for (const [turn, feet] of Object.entries(turns)) {
    const percent = Math.abs(feet / first[turn] - 1) * 100;
    if (percent > worst.percent) worst = { percent: round(percent), run, turn };
  }
  return worst;
}

const contact = (s) => s.eval(() => JSON.stringify(window.__waterfront.info().lastContact ?? null));
/** The cars of the traffic on the road, [metres along, metres across], round `along`. */
const traffic = (s, along) => s.eval(({ x, z, heading }) => window.__waterfront.vehiclesNear(x, z, 400).traffic.map((v) => {
  const dx = v.x - x, dz = v.z - z;
  return [dx * Math.sin(heading) - dz * Math.cos(heading), dx * Math.cos(heading) + dz * Math.sin(heading)];
}), lineOf(ROAD, along)).then((cars) => cars.map(([a, b]) => [a + along, b]));
/** Metres along the road where nobody is, 25 m back to 80 m ahead. */
async function free(s) {
  const tried = [300, 420, 540, 660, 780, 900, 1020];
  for (let n = 0; n < 14; n++) {
    const along = tried[n % tried.length], cars = await traffic(s, along);
    if (!cars.some(([a, b]) => a > along - 25 && a < along + 80 && Math.abs(b) < 9)) return along;
    if (n % tried.length === tried.length - 1) await s.pass(2);
  }
  throw new StepFailed('The road is full of cars everywhere');
}
/** The notes while `input` is held, until `done(all the notes of the try)`, at most `seconds`. */
async function drive(s, notes, input, done, seconds) {
  await hold(s, input);
  const end = (await s.view()).t + seconds;
  for (;;) {
    await s.pass(.1);
    notes.push(...await s.eval(() => window.__pt.straight.take()));
    if (done(notes) || (await s.view()).t > end) return notes;
  }
}
const locked = (n, steps) => { const run = lock(n); return run.length > 0 && run.at(-1)[0] - run[0][0] >= steps; };

/** One turn at full lock with the speed held, right (1) or left (-1): its radius in feet. A try with a hit says nothing about the car. */
async function turn(s, mph, side) {
  const v = mph / MPH;
  for (let n = 1; ; n++) {
    await place(s, await free(s), v, -LANE * side);
    const before = await contact(s), notes = [];
    await drive(s, notes, { keep: v }, (q) => q.length > 12, 1);
    await drive(s, notes, { keep: v, steer: side, free: true }, (q) => locked(q, 44), 2);
    const radius = turnRadius(notes);
    if (radius && await contact(s) === before) return round(radius * FEET, 2);
    if (n === 4) throw new StepFailed(`The turn at ${mph} mph gave no number in four tries`, { contact: await contact(s), notes: notes.filter((_, k) => k % 6 === 0).slice(0, 20) });
  }
}
const TURNS = [[40, 1], [40, -1], [80, 1], [80, -1]];
async function turns(s) {
  const out = {};
  for (const [mph, side] of TURNS) out[`${mph} mph ${side > 0 ? 'right' : 'left'}`] = await turn(s, mph, side);
  return out;
}

/** Into the back of a car of the traffic at 70 mph, and on: no new place for the car after it. */
async function crash(s) {
  for (let n = 1; n < 6; n++) {
    const from = await free(s);
    await place(s, from); await s.pass(1);
    const ahead = (await traffic(s, from)).filter(([a, b]) => a > from + 40 && Math.abs(b) < 6).sort((p, q) => p[0] - q[0])[0];
    if (!ahead) continue;
    await place(s, ahead[0] - 32, 70 / MPH, ahead[1]);
    const before = await contact(s), notes = [];
    for (let k = 0; k < 25; k++) {
      await drive(s, notes, { gas: 1 }, () => true, .1);
      if (await contact(s) !== before) {
        const mph = round(Math.max(...notes.map((q) => q[SPEED])) * MPH, 0), after = round(notes.at(-1)[SPEED] * MPH, 0);
        return { mph, after, contact: JSON.parse(await contact(s)) };
      }
    }
  }
  throw new StepFailed('No car of the traffic was hit in five tries');
}
/** The turns of a car that drives on by itself: along the middle of the road at speed, then the stick. */
async function turnsAsItIs(s) {
  const out = {};
  for (const [mph, side] of TURNS) {
    const v = mph / MPH;
    for (let n = 1; ; n++) {
      const notes = [], before = await contact(s);
      await drive(s, notes, { keep: v }, (q) => q.length > 30 && Math.abs(q.at(-1)[SPEED] - v) < .3 && Math.abs(q.at(-1)[3]) < 1 && Math.abs(q.at(-1)[TURNED]) < .02, 15);
      await drive(s, notes, { keep: v, steer: side, free: true }, (q) => locked(q, 44), 2);
      const radius = turnRadius(notes);
      // (back to the line, in the road's direction)
      await drive(s, notes, { brake: 1 }, (q) => q.at(-1)[SPEED] < 6, 6);
      if (radius && await contact(s) === before) { out[`${mph} mph ${side > 0 ? 'right' : 'left'}`] = round(radius * FEET, 2); break; }
      if (n === 3) throw new StepFailed(`The turn at ${mph} mph after the crash gave no number in three tries`, { contact: await contact(s) });
    }
  }
  return out;
}

/** One drift of a race: the stick at its end and the drift button (RB) for `seconds`, then only gas. The car starts `off` degrees left of the road, so that it leaves the drift along it. */
async function drift(s, mph, { seconds = .6, off = 0 } = {}) {
  const v = mph / MPH;
  for (let n = 1; ; n++) {
    await place(s, await free(s), v, off ? LANE : -LANE, -off * Math.PI / 180);
    const before = await contact(s), notes = [];
    await drive(s, notes, { keep: v, steer: 1, free: true, buttons: { 5: 1 } }, (q) => locked(q, seconds * 60), 3);
    const pressed = notes.length;
    await drive(s, notes, { gas: 1, free: true }, (q) => outOfDrift(q) !== null, 2.5);
    if (await contact(s) === before || n === 4) return { notes, held: notes.slice(0, pressed), hit: await contact(s) !== before };
  }
}

export const scenario = {
  id: 'car-turns',
  title: 'The player\'s car in a turn: the same before a race, in it, after it and after a crash; and the drift, that only the rear steps out of',
  query: { view: 'inner-sunset' },
  page: new URL('../straight.page.js', import.meta.url),
  task: 'FOG-4',
  minutes: 25,
  async run(s) {
    const runs = {}, end = () => s.eval(() => window.__pt.straight.end());
    const open = await s.step('Open the game, take the wheel, and turn on the Great Highway', async () => {
      const v = await s.boot(scenario.query);
      if (v.mode === 'intro') await s.click('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await place(s, 300); await s.pass(3);
      runs['before a race'] = await turns(s);
      return { feet: runs['before a race'] };
    });
    if (!open.ok) return;

    await hold(s, { brake: 1 }); await s.pass(3); await end();
    await s.quiet('moved', 600);
    if ((await pickCourse(s, 'castro')).ok) {
      const go = await s.step('The same turns in a race', async () => {
        await s.goal({ kind: 'idle' });
        await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
        await place(s, 300); await s.pass(3);
        runs['in a race'] = await turns(s);
        const v = await s.view();
        if (v.race.phase !== 'racing') throw new StepFailed(`The race went to "${v.race.phase}" during the turns`, { feet: runs['in a race'] });
        return { feet: runs['in a race'] };
      });
      if (go.ok) {
        await s.step('Under 25 mph no drift starts', async () => {
          const out = {};
          for (const mph of [12, 18, 23]) {
            const { held } = await drift(s, mph, { seconds: 1 });
            out[`${mph} mph`] = { drift: held.some((q) => q[DRIFTING]), slip: round(Math.max(...held.map(slip))) };
          }
          const bad = Object.entries(out).filter(([, d]) => d.drift || d.slip > 8);
          if (bad.length) throw new StepFailed(`The car drifts at ${bad.map(([k, d]) => `${k} (${d.slip} degrees)`).join(', ')}`, out);
          return out;
        });
        const slides = {};
        await s.step('In a drift the rear slides at least three times as far as the front', async () => {
          for (const [mph, off] of [[45, 40], [60, 30]]) {
            const { notes, held, hit } = await drift(s, mph, { off }), k = held.findIndex((q) => q[DRIFTING]);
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
        const v = await s.until('the race to end', (v) => ['idle', 'result'].includes(v.race.phase), { sim: 20 });
        if (v.race.phase === 'result') await s.click('#race-back');
        await s.until('free driving', (v) => v.race.phase === 'idle' && !v.race.locked, { sim: 20 });
        if ((await s.view()).menuOpen) await s.key('Escape');
        await place(s, 300); await s.pass(3);
        runs['after a race'] = await turns(s);
        return { feet: runs['after a race'] };
      });
    }
    await s.step('The same turns after a crash at 70 mph', async () => {
      const hit = await crash(s);
      runs['after a crash'] = await turnsAsItIs(s);
      return { hit, feet: runs['after a crash'] };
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
