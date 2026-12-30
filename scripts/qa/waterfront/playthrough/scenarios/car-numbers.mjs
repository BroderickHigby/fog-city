// How quick the player's car is, measured in the running game with the pedals of a controller: 0 to 60 mph, the top speed on
// gas and with boost, and 100 mph to a stop. The numbers it must reach are the owner's (../tasks.mjs has the tasks).
// The road is the Great Highway along Ocean Beach: 2.2 km straight and level, one way, 26 feet from curb to curb, no crossing traffic.
import { StepFailed } from '../session.mjs';

export const MPH = 2.236936, FEET = 3.28084;
const STEP = 1 / 60;

/** The straight, south to north, and the lane right of its middle that the car takes. */
export const ROAD = Object.freeze({ name: 'Great Hwy', from: Object.freeze([-9953.5, 6563.4]), to: Object.freeze([-10179.3, 4375.1]) });
/**
 * The wide street of the turns (car-turns.mjs) and of the cars at the curb (curb-cars.mjs), north to south: 59 feet from curb to curb.
 * A car at full lock needs that, and the Great Highway has 26 feet. Its traffic comes from both sides and crosses it, so a try is short.
 */
export const WIDE = Object.freeze({ name: 'South Van Ness Ave', from: Object.freeze([-2123, 3007]), to: Object.freeze([-1960, 5142]) });
/**
 * The street of the cars that are pushed aside (keep.mjs), south to north: the Great Highway below Sloat Boulevard, 48 feet wide. Beside its
 * right curb lies open ground. A pushed car stops at the first tree, pole or bin, and most sidewalks have one within three feet.
 */
export const OPEN = Object.freeze({ name: 'Great Hwy', from: Object.freeze([-9940, 7367]), to: Object.freeze([-9975, 7102]) });
export const lineOf = ({ from: [x, z], to: [x2, z2] }, along = 0, across = 0) => {
  const heading = Math.atan2(x2 - x, z - z2);
  return { x: x + along * Math.sin(heading) + across * Math.cos(heading), z: z - along * Math.cos(heading) + across * Math.sin(heading), heading };
};
const LENGTH = Math.hypot(ROAD.to[0] - ROAD.from[0], ROAD.to[1] - ROAD.from[1]);

// The notes of straight.page.js: [step, speed, along, across, height, slide, turned, gas, brake], one a simulation step.
const GAS = 7, BRAKE = 8;
/** The notes from the first step in which the pedal is down. */
export const from = (notes, pedal) => { const k = notes.findIndex((q) => q[pedal] > .9); return k < 0 ? [] : notes.slice(k); };
/** Seconds from the press of the gas to the moment the speed (m/s) passes `speed`; null when it does not. */
export function secondsTo(notes, speed) {
  const run = from(notes, GAS);
  for (let k = 1; k < run.length; k++) {
    const [t0, v0] = run[k - 1], [t1, v1] = run[k];
    if (v0 < speed && v1 >= speed) return (t0 + (t1 - t0) * (speed - v0) / (v1 - v0) - run[0][0]) * STEP;
  }
  return null;
}
/** The way from the press of the brake to the stop: `metres` (null when the car does not stop) and the speed at the press. */
export function stopFrom(notes, still = .3) {
  const run = from(notes, BRAKE), end = run.find((q) => q[1] < still);
  return { metres: end ? end[2] - run[0][2] : null, speed: run[0]?.[1] ?? null };
}
/** The highest speed, and where it came: a speed must hold for a quarter of a second (a bump is not a top speed). */
export function topSpeed(notes, hold = 15) {
  let best = { speed: 0, along: 0, seconds: 0 };
  for (let k = hold; k < notes.length; k++) {
    let low = Infinity;
    for (let j = k - hold; j <= k; j++) low = Math.min(low, notes[j][1]);
    if (low > best.speed) best = { speed: low, along: notes[k][2], seconds: (notes[k][0] - notes[0][0]) * STEP };
  }
  return best;
}
/** Did the speed stop growing? The last second brought less than `gain` m/s. */
export const levelled = (notes, gain = .15) => notes.length > 180 && notes.at(-1)[1] - notes.at(-61)[1] < gain;

/** The places across the road that a try may take, metres right of its middle: a foot or more from the curbs, which stand 4 m from the middle. */
const LANES = [0, 2, -2];
/** Does the loading photo stand in front of the game? A move of more than 200 m brings it (waterfront/menu-starts/curtain.mjs), and the
 *  game holds the brake under it: a car that was put down at speed stands when the photo goes. */
export const underPhoto = (s) => s.eval(() => (globalThis.__fcCurtain?.info().phase ?? 'open') !== 'open');
/** `put` puts the car down at speed and says if the game took it: once, and after a photo once more. */
export async function putAtSpeed(s, put) {
  if (!await put()) return false;
  if (!await underPhoto(s)) return true;
  for (let n = 0; n < 300 && await underPhoto(s); n++) await s.pass(.1);
  return put();
}
/** The car on `road`, `along` metres from its start, at `speed`, `off` radians right of the road's direction. */
export async function place(s, along, speed = 0, lane = 0, off = 0, road = ROAD) {
  const at = lineOf(road, along, lane), line = lineOf(road, 0, lane);
  await s.quiet('moved', 3);
  const ok = await putAtSpeed(s, () => s.eval(({ at, line, speed }) => {
    if (!window.__waterfront.placeCar(at.x, at.z, at.heading, speed)) return false;
    window.__pt.straight.hold({});
    return window.__pt.straight.go(line);
  }, { at: { ...at, heading: at.heading + off }, line, speed }));
  if (!ok) throw new StepFailed('The game did not take the car to the road', { at });
}
/** The lane whose next car is the farthest away. */
export async function freeLane(s, along) {
  const at = lineOf(ROAD, along), cars = await s.eval(({ x, z }) => window.__waterfront.vehiclesNear(x, z, 900).traffic.map((v) => [v.x, v.z]), at);
  const near = LANES.map((lane) => Math.min(900, ...cars.map(([x, z]) => {
    const dx = x - at.x, dz = z - at.z, ahead = dx * Math.sin(at.heading) - dz * Math.cos(at.heading), across = dx * Math.cos(at.heading) + dz * Math.sin(at.heading);
    return ahead > -10 && Math.abs(across - lane) < 2.6 ? ahead : Infinity;
  })));
  return LANES[near.indexOf(Math.max(...near))];
}
export const hold = (s, input) => s.eval((i) => window.__pt.straight.hold(i), input);
const hits = (s) => s.eval(() => JSON.stringify(window.__waterfront.info().lastContact ?? null));

/**
 * One try: `work(notes)` gets a function that waits until `done(notes)` and gives all the notes of the try so far. A try in
 * which the car hit something says nothing about the car, so it is done again, three times at most.
 */
export async function measure(s, what, along, speed, work) {
  for (let n = 1; ; n++) {
    // (the traffic round the new place comes first: then the lane is chosen)
    await place(s, along);
    await s.pass(1);
    const lane = await freeLane(s, along);
    await place(s, along, speed, lane);
    const before = await hits(s), notes = [];
    // (a street car can still come into the lane on the way: the robot goes to another one in time. A plan of several inputs is short and
    // steers by itself)
    const drive = async (input, done, seconds) => {
      await hold(s, Array.isArray(input) ? input : { ...input, lanes: LANES.map((l) => +(l - lane).toFixed(1)) });
      const start = (await s.view()).t;
      for (;;) {
        await s.pass(.25);
        notes.push(...await s.eval(() => window.__pt.straight.take()));
        if (done(notes) || (await s.view()).t - start > seconds) return notes;
      }
    };
    const result = await work(drive);
    const after = await hits(s), wide = Math.max(...notes.map((q) => Math.abs(q[3])));
    if (after === before && wide < 4) return { ...result, lane, tries: n };
    if (n === 3) throw new StepFailed(`${what}: the car hit something or left its lane in three tries`, { contact: after, wide: +wide.toFixed(1), notes: notes.filter((_, k) => k % 30 === 0).map((q) => q.slice(0, 4)) });
  }
}
// (a top speed counts in whole miles an hour, as the speedometer shows it)
const mph = (v) => +(v * MPH).toFixed(1), feet = (m) => Math.round(m * FEET), round = (v) => (v === null ? null : +v.toFixed(2));

export const scenario = {
  id: 'car-numbers',
  title: 'The player\'s car on a straight road: 0 to 60 mph, top speed on gas and with boost, 100 mph to a stop',
  query: { view: 'inner-sunset' },
  page: new URL('../straight.page.js', import.meta.url),
  minutes: 20,
  async run(s) {
    const open = await s.step('Open the game, take the wheel and go to the Great Highway', async () => {
      const v = await s.boot(scenario.query);
      if (v.mode === 'intro') await s.click('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await place(s, 20);
      await s.pass(3);
      const at = await s.eval((n) => ({ road: window.__waterfront.roadEdges().some((e) => e.name === n), vehicle: window.__waterfront.info().vehicle, y: +window.__waterfront.info().car.y.toFixed(2) }), ROAD.name);
      if (!at.road) throw new StepFailed(`The game has no road "${ROAD.name}" any more: give this check another straight`);
      return at;
    });
    if (!open.ok) return;

    await s.step('From standing to 60 mph in 1.5 to 2.0 seconds', async () => {
      const r = await measure(s, '0 to 60', 20, 0, async (drive) => {
        await drive({}, (n) => n.length > 60, 3);
        const notes = await drive({ gas: 1 }, (n) => n.at(-1)[1] * MPH > 62, 15), run = from(notes, GAS);
        return { seconds: secondsTo(notes, 60 / MPH), to30: secondsTo(notes, 30 / MPH), feet: feet(run.at(-1)[2] - run[0][2]), climbFeet: +((run.at(-1)[4] - run[0][4]) * FEET).toFixed(1) };
      });
      const out = { ...r, seconds: round(r.seconds), to30: round(r.to30) };
      if (out.seconds === null || out.seconds < 1.5 || out.seconds > 2) throw new StepFailed(`0 to 60 mph takes ${out.seconds ?? 'more than 15'} s, not 1.5 to 2.0 s`, out);
      return out;
    }, { task: 'keep 0 to 60' });

    await s.step('150 mph or more on gas', async () => {
      const r = await measure(s, 'the top speed', 20, 0, async (drive) => {
        const notes = await drive({ gas: 1 }, (n) => levelled(n) || n.at(-1)[2] > LENGTH - 200, 60), top = topSpeed(notes);
        return { mph: mph(top.speed), after: round(top.seconds), feet: feet(top.along - notes[0][2]), levelled: levelled(notes), to100: round(secondsTo(notes, 100 / MPH)) };
      });
      if (Math.round(r.mph) < 150) throw new StepFailed(`The car reaches ${r.mph} mph on gas, not 150`, r);
      return r;
    }, { task: '#476' });

    await s.step('175 mph or more with boost', async () => {
      const r = await measure(s, 'the top speed with boost', 20, 0, async (drive) => {
        // (gas to near the top first, then the boost button: held, let go, held again, so a boost that is one burst a press works too)
        let notes = await drive({ gas: 1 }, (n) => levelled(n) || n.at(-1)[2] > LENGTH - 1200, 40);
        const gas = topSpeed(notes);
        for (let k = 0; k < 12 && notes.at(-1)[2] < LENGTH - 300; k++) {
          const n0 = notes.length;
          notes = await drive({ gas: 1, boost: k % 2 === 0 }, (n) => n.length - n0 > (k % 2 ? 20 : 150) || n.at(-1)[2] > LENGTH - 200, 5);
        }
        const top = topSpeed(notes);
        return { mph: mph(top.speed), gasMph: mph(gas.speed), feet: feet(top.along - notes[0][2]) };
      });
      if (Math.round(r.mph) < 175) throw new StepFailed(`The car reaches ${r.mph} mph with boost, not 175`, r);
      return r;
    }, { task: '#476' });

    await s.step('From 100 mph to a stop in 170 feet or less', async () => {
      const r = await measure(s, 'the stop', 200, 90 / MPH, async (drive) => {
        // (on gas up to it, so that the car stands on its springs as in a drive)
        const notes = await drive({ gas: 1, at: { speed: 100 / MPH, then: { brake: 1 } } }, (n) => n.at(-1)[1] < .3, 25), stop = stopFrom(notes), from = mph(stop.speed);
        // (`feet` for 100 mph exactly: the way to a stop grows with the square of the speed)
        return { feet: stop.metres === null ? null : feet(stop.metres * (100 / from) ** 2), fromMph: from, measuredFeet: stop.metres === null ? null : feet(stop.metres), slide: +Math.max(...notes.map((q) => Math.abs(q[5]))).toFixed(2) };
      });
      if (Math.abs(r.fromMph - 100) > 2) throw new StepFailed(`The robot braked from ${r.fromMph} mph, not from 100`, r);
      if (r.feet === null || r.feet > 170) throw new StepFailed(`From 100 mph the car stands after ${r.feet ?? 'no'} feet, not 170`, r);
      return r;
    }, { task: '#502' });

    await s.step('The car still steers while it brakes', async () => {
      const r = await measure(s, 'the turn under braking', 200, 80 / MPH, async (drive) => {
        await drive({}, (n) => n.length > 20, 2);
        // (2 m to the side are enough: a slow machine stops the car a metre later, and at 4 m it counts as out of its lane)
        const notes = await drive({ brake: 1, steer: .5 }, (n) => n.at(-1)[1] < 25 / MPH || Math.abs(n.at(-1)[3]) > 2, 10);
        return { across: +(notes.at(-1)[3] - notes[0][3]).toFixed(2), turned: +(Math.max(...notes.map((q) => q[6])) * 180 / Math.PI).toFixed(1) };
      });
      if (!(r.across > .5)) throw new StepFailed(`With the brake down and the stick to the right the car went ${r.across} m to the side`, r);
      return r;
    }, { task: '#502' });
    await s.eval(() => window.__pt.straight.end());
  },
};
