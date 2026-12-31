// A fall from the bike on a smart trainer (#965), with the game's own simulated trainer. The legs go on turning after a crash, so the game must bring the rider back by itself. Until
// December 31 the bike became the red car in the moment of the crash: car parts flew, the car lay on its roof, and the rider came back in it or stayed on foot. The robot first gets off by
// the door's key (a rider who wants to walk stays on foot), then rides into a wall, in a free drive and (a play of its own) in a race, and touches nothing: the rider must sit on the bike again.
import { StepFailed } from '../session.mjs';
import { scenarios as races, pickCourse } from './races.mjs';
import { atWall } from './wall-crash.mjs';

const MPH = 2.23694;
/** In a race from the Ferry Building: 25 m of open pavement before a wall that the bike meets head on, beside the first hundred metres of the course. */
export const SQUARE = Object.freeze({ x: 91, z: 120, heading: 2.531 });
/** The rider's watts; the speeds of the falls (mph); within how many seconds after the fall the rider sits on the bike again, and how long the robot looks. */
export const FALL = Object.freeze({ watts: 200, speeds: Object.freeze([50, 60]), back: 6, looks: 9, walks: 8 });

/**
 * What happened to the rider: `rows` = [[seconds, on foot, on the bike, loose parts of cars], …], one a picture, from before the crash on. { off: seconds until the rider was thrown off
 * (null: never), back: seconds from there until the rider sat again (null: never), lay: the bike lay there as a bike all that time, bike: on the bike at the end, parts: the most loose parts }.
 */
export function ridden(rows) {
  const off = rows.findIndex((r) => r[1]), bike = Boolean(rows.at(-1)?.[2]), parts = Math.max(0, ...rows.map((r) => (r[3] ?? 0) - (rows[0][3] ?? 0)));
  if (off < 0) return { off: null, back: null, lay: null, bike, parts };
  const back = rows.findIndex((r, k) => k > off && !r[1]), t = (k) => +(rows[k][0] - rows[0][0]).toFixed(1);
  return { off: t(off), back: back < 0 ? null : +(rows[back][0] - rows[off][0]).toFixed(1), lay: rows.slice(off, back < 0 ? undefined : back).every((r) => r[2]), bike, parts };
}
/** What is wrong after a fall, or ''. `alone`: no other car was near, so every loose part came off the bike. */
export function fallWrong(r, { alone = false, limits = FALL } = {}) {
  if (r.off === null) return 'the rider was not thrown off';
  if (r.back === null) return 'the rider still stands on foot at the end';
  if (r.back > limits.back) return `the rider sat again only after ${r.back} s`;
  if (!r.bike) return 'the rider sits in a car, not on the bike';
  if (!r.lay) return 'the bike became a car while the rider lay in the street';
  return alone && r.parts > 0 ? `${r.parts} parts of a car came off the bike` : '';
}
/** What is wrong after the same crash in the car, or ''. There a wreck brings its driver back to the wheel. */
export function wreckWrong(r) {
  if (r.off === null) return 'the driver was not thrown out';
  if (r.back === null) return 'the driver still stands on foot at the end';
  return r.bike ? 'the driver sits on a bike, not in the car' : '';
}

/** In the page: who sits where, in every picture of the game while it is on. */
const install = () => {
  const w = window.__waterfront, N = window.__fall = { rows: [], on: false };
  const look = () => { requestAnimationFrame(look); if (!N.on) return; const { onFoot, simTick, car, wrecks } = w.info(); N.rows.push([simTick / 60, Boolean(onFoot), w.trainer.info().bike, wrecks?.parts ?? 0, +(car.speed * 2.23694).toFixed(1), +car.x.toFixed(1), +car.z.toFixed(1)]); };
  requestAnimationFrame(look);
  return true;
};

/** What the robot does with the rider: the watts of the legs, who sits where, a crash, and the start of a play (its step). */
function withRider(s) {
  const legs = (watts) => s.eval((watts) => window.__waterfront.trainer.simulate({ watts }), watts), rider = () => s.eval(() => ({ bike: window.__waterfront.trainer.info().bike, foot: Boolean(window.__waterfront.info().onFoot), mph: +(window.__waterfront.info().car.speed * 2.23694).toFixed(1) }));
  const record = (on) => s.eval((on) => { const N = window.__fall; N.on = on; if (on) N.rows = []; return N.rows; }, on);
  /** A crash: `put()` sends the bike off at speed; then `FALL.looks` seconds without a touch, with pictures. `judge` says what was wrong. */
  const crash = async (name, put, judge) => {
    await s.quiet('moved', 12);
    await record(true);
    await put();
    let at = 0;
    for (const t of [.8, 1.2, 2, 3.5, 5, FALL.looks]) { await s.pass(t - at); at = t; await s.picture(`${name}-${String(t).replace('.', '_')}s`); }
    const rows = await record(false), r = ridden(rows), wrong = judge(r), end = rows.at(-1);
    const result = { ...r, mph: end[4] };
    if (wrong) throw new StepFailed(wrong, { ...result, rows: rows.filter((_, k) => k % 8 === 0).slice(0, 24) });
    return result;
  };
  const open = () => s.step('On the bike in a free drive', async () => {
    await s.boot({ view: 'marina', events: 'off' });
    await s.click('#drive');
    await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
    await legs(0);
    await s.eval(install);
    await s.pass(2);
    await s.key('k');
    await s.pass(2);
    const at = await rider();
    if (!at.bike) throw new StepFailed('Key K did not bring the bike', at);
    await s.picture('bike');
  });
  return { legs, rider, crash, open };
}

const COMMON = { task: '#965', minutes: 40, viewport: { width: 1280, height: 720 }, query: { view: 'marina' }, page: races.find((r) => r.id === 'race-pad').page };

// (two plays: together they took GitHub's machine more than half an hour, and the time of the play ran out in the race)
export const scenarios = [{
  ...COMMON, id: 'bike-fall', title: 'A fall from the bike on a smart trainer in a free drive: the rider sits on the bike again',
  async run(s) {
    const { legs, rider, crash, open } = withRider(s);
    if (!(await open()).ok) return;
    await s.step('Off the bike by the door key: the rider stays on foot', async () => {
      await legs(0);
      await s.key('f');
      await s.until('the rider to stand in the street', (v) => v.onFoot, { sim: 12, wall: 60 });
      await legs(FALL.watts);
      await s.pass(FALL.walks);
      const at = await rider();
      await s.picture('on-foot');
      if (!at.foot) throw new StepFailed('The game put the rider back, who had got off', at);
      await legs(0);
      await s.key('f');
      await s.until('the driver to sit in the car', (v) => !v.onFoot, { sim: 20, wall: 90 });
      await s.pass(1);
      await s.key('k');
      await s.pass(1);
      if (!(await rider()).bike) throw new StepFailed('Key K did not bring the bike back', await rider());
      return at;
    });
    const wall = atWall(26);
    /** Before the wall, on the bike or in the car, and at it with `mph`. */
    const atTheWall = async (name, mph, bike, judge) => {
      await s.quiet('moved', 6);
      if (!await s.eval((q) => window.__waterfront.placeCar(q.x, q.z, q.heading, 0), wall)) throw new StepFailed('The game did not take the bike to the wall', wall);
      for (let n = 0; n < 300 && await s.eval(() => (globalThis.__fcCurtain?.info().phase ?? 'open') !== 'open'); n++) await s.pass(.1);
      if ((await rider()).bike !== bike) { await s.key('k'); await s.pass(1); }
      if ((await rider()).bike !== bike) throw new StepFailed(`Key K did not change to the ${bike ? 'bike' : 'car'}`, await rider());
      await legs(FALL.watts);
      return crash(name, () => s.eval((q) => window.__waterfront.placeCar(q.x, q.z, q.heading, q.v), { ...wall, v: mph / MPH }), judge);
    };
    for (const mph of FALL.speeds) await s.step(`Into a wall at ${mph} mph: the rider sits on the bike again`, () => atTheWall(`wall-${mph}`, mph, true, (r) => fallWrong(r, { alone: true })));
    await s.step(`Into the same wall in the car at ${FALL.speeds.at(-1)} mph: the driver is back at the wheel, as before`, () => atTheWall('car', FALL.speeds.at(-1), false, wreckWrong));
  },
}, {
  ...COMMON, id: 'bike-fall-race', title: 'A fall from the bike on a smart trainer in a race: the rider is back in the race on the bike',
  async run(s) {
    const { legs, rider, crash, open } = withRider(s);
    if (!(await open()).ok) return;
    // (the game fetches the body that falls after 20 seconds of a free drive, and never in a race: before that nobody is thrown off)
    const there = await s.step('The body of the rider is there', async () => {
      for (let n = 0; n < 60; n++) { if (await s.eval(() => window.__waterfront.info().walkingBody)) return { seconds: n }; await s.pass(1); }
      throw new StepFailed('The game has not fetched the body of the rider after a minute');
    });
    if (!there.ok) return;
    const grid = await pickCourse(s, 'north');
    if (!grid.ok) return;
    await s.step('A fall in a race: the rider is back in the race on the bike', async () => {
      await s.goal({ kind: 'idle' });
      if (!(await rider()).bike) await s.key('k');
      await legs(FALL.watts);
      await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
      await s.pass(3);
      if (!(await rider()).bike) throw new StepFailed('No bike in the race', await rider());
      const r = await crash('race', () => s.eval((q) => window.__waterfront.placeCar(q.x, q.z, q.heading, q.v), { ...SQUARE, v: 60 / MPH }), fallWrong), v = await s.view();
      if (v.race.phase !== 'racing') throw new StepFailed('The race does not go on', { ...r, phase: v.race.phase });
      return r;
    });
  },
}];
