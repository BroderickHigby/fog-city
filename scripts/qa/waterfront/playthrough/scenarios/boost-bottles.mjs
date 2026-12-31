// Eight boost bottles in the running game: picked up in a race until the display shows eight, eight boosts from them that each
// add 15 mph or more to the top speed on gas and burn for two seconds, and nothing at all from an empty meter; a boost that the brake
// stops keeps the rest of its bottle; the button that fires stands beside the bottles; and the same for the bottles that the
// car has outside a race. The numbers are the owner's (../tasks.mjs has the task).
// The bottles are real ones of the race's course. The boosts are measured on the road of car-numbers, straight and level, one try after
// the other with the race going on (car-turns has how).
import { COURSE_RULES } from '../../../../../waterfront/race/courses.mjs';
import { StepFailed } from '../session.mjs';
import { MPH, hold, place } from './car-numbers.mjs';
import { start } from './car-turns.mjs';
import { raceOver } from './fares.mjs';
import { pickCourse } from './races.mjs';

/** What the owner wants of one bottle: mph on top, how much an empty one may move the needle, and seconds of flame ("boost needs to last
 *  longer", 2026-12-25: it was one second). */
export const WANTED = Object.freeze({ bottles: 8, gain: 15, nothing: 1, seconds: 1.9 });
// The notes of straight.page.js that count here.
const SPEED = 1, BRAKE = 8, PRESSED = 14, FLAME = 15;

/** What one press of the boost did: the speed before it and the most that came on top (mph), if its flame showed and for how long
 *  (seconds). Null while the press or the `steps` steps after it are not in the notes. */
export function press(notes, steps = 126) {
  const k = notes.findIndex((q) => q[PRESSED]);
  if (k < 1 || notes.at(-1)[0] - notes[k][0] < steps) return null;
  const from = notes[k - 1][SPEED], after = notes.slice(k).filter((q) => q[0] - notes[k][0] <= steps);
  return { from: +(from * MPH).toFixed(1), gain: +((Math.max(...after.map((q) => q[SPEED])) - from) * MPH).toFixed(1), flame: after.some((q) => q[FLAME]),
    seconds: +(after.filter((q) => q[FLAME]).length / 60).toFixed(2) };
}
/** Seconds of flame from the first step with the brake down on. Null without a brake in the notes. */
export function afterBrake(notes) {
  const k = notes.findIndex((q) => q[BRAKE] > .5);
  return k < 0 ? null : +(notes.slice(k).filter((q) => q[FLAME]).length / 60).toFixed(2);
}

/** The speed in mph that the brake took while it was down, from its first step to its last. */
export function lostToBrake(notes) {
  const down = notes.filter((q) => q[BRAKE] > .5);
  return down.length ? +((down[0][SPEED] - down.at(-1)[SPEED]) * MPH).toFixed(1) : null;
}

/** The bottles as the player sees them: the full ones of the rack and the number beside it. Null when no meter shows. */
const shown = (s) => s.eval(() => {
  const box = document.getElementById('race-boost');
  if (!box?.getClientRects().length) return null;
  const more = box.querySelector('.cells');
  return box.querySelectorAll('.pips i.ready').length + (more && !more.hidden ? Number(more.textContent) || 0 : 0);
});
/** One more bottle of the race from the place `at` on its course, where one was taken: it stands there again after a while. */
async function another(s, at) {
  const count = () => s.eval(() => window.__waterfront.info().race.m3.pickups.player), had = await count();
  await s.eval(() => window.__pt.straight.end());
  await s.goal({ kind: 'brake' });
  const wait = at.t + BACK - (await s.view()).t;
  if (wait > 0) await s.pass(wait);
  await s.quiet('moved', 3);
  await s.eval((p) => window.__waterfront.placeCar(p.x - Math.sin(p.heading) * 40, p.z + Math.cos(p.heading) * 40, p.heading, 12), at);
  await s.goal({ kind: 'race', top: 20 });
  for (let n = 0; n < 40 && await count() === had; n++) await s.pass(.1); // (four seconds take the car past the row, and not far)
  await s.goal({ kind: 'idle' });
  const more = await count() - had;
  if (more) at.t = (await s.view()).t; // (it stands there again the same while after this one)
  return { more };
}
const PLACES = [300, 450, 600, 750, 900, 1050];
/** The least speed at the press, mph: the car starts at 149 and rolls half a second on gas, also in a car that is slower than that. */
const FAST = 135;
/** Seconds after which a bottle that was taken stands on the road again (race/pickups.mjs), and a little more. */
const BACK = 8.3;
/** Metres from a course's start at which the car has passed its first row of bottles. */
const FIRST_ROW = COURSE_RULES.cellFirst + 10;
/** What is in the meter, in bottles (race/boost.mjs: a bottle holds 25 units). Null in a build that does not tell. */
const meter = (s) => s.eval(() => { const u = window.__waterfront.info().race?.m3?.boost.now?.units; return u === undefined ? null : +(u / 25).toFixed(2); });
/** What the race has paid into the meter so far, in its units: bottles, near misses, the slipstream and the rest. Null in a build that does not tell. */
const paid = (s) => s.eval(() => { const g = window.__waterfront.info().race?.m3?.boost.gained; return g ? Object.values(g).reduce((n, u) => n + u, 0) : null; });
/**
 * A try at the top speed on gas with the pedals of `plan`: its notes, and what is in the meter after them. The game stands still after
 * the last step of the plan and the car goes back to the course: a race puts a car back that is off its course for three seconds.
 */
async function run(s, course, plan) {
  const steps = plan.reduce((n, p) => n + p.steps, 0);
  await start(s, { course, mph: 149, lane: 0, places: PLACES, plan: [...plan, { brake: 1 }] });
  await s.eval((steps) => window.__pt.straight.stopAt(steps), steps);
  const notes = await s.eval(() => window.__pt.straight.take()), left = await meter(s), hit = await touched(s);
  await s.eval((p) => { if (p) window.__waterfront.placeCar(p.x, p.z, p.heading); window.__pt.hold(false); }, course ?? null);
  return { notes, left, hit };
}
/** What the car touched in this try, or null: the game forgets the last one when the car is put down. A hard crash makes it a wreck and
 *  throws the driver out, and a boost ends with that. */
const touched = (s) => s.eval(() => {
  const i = window.__waterfront.info(), c = i.lastContact, wreck = i.wrecks?.phase === 'wreck';
  return c || wreck ? { key: c?.key ?? null, wreck } : null;
});
/** One press of the boost at the top speed on gas: the speed settles for a third of a second, the button is down for 5 steps, and the
 *  gas stays down until the bottle has burnt. */
async function boost(s, course) {
  const before = await shown(s), had = await paid(s), { notes, hit } = await run(s, course, [{ steps: 18, gas: 1 }, { steps: 5, gas: 1, boost: 1 }, { steps: 126, gas: 1 }]);
  const p = press(notes), more = had === null ? 0 : Math.round(await paid(s) - had);
  if (!p) throw new StepFailed('The boost button was never down', { notes: notes.length });
  // (a press without a flame: what the game says of its meter, and of the race)
  const why = p.flame ? null : await s.eval(() => { const r = window.__waterfront.info().race; return { phase: r?.phase ?? null, boost: r?.m3?.boost ?? null, spun: r?.m3?.spun ?? null }; });
  return kept({ before, p, hit, why, notes, more });
}
/** One press as the report keeps it: `p` as press() reads it, `hit` as touched() does, `why` of a press without a flame, with the notes of the steps
 *  around it (step, m/s, metres along and across, height, gas, brake, boost). `disturbed`: a rival's push, or the race that puts the car back on its
 *  course, took speed before the press. `paid`: what the race paid into the meter meanwhile, a bottle is 25. */
export const kept = ({ before = null, p, hit = null, why = null, notes = [], more = 0 }) => ({ before, ...p, ...(p.from < FAST && { disturbed: true }), ...(more > 0 && { paid: more }), ...(hit && { hit }),
  ...(why && { why, notes: notes.slice(17, 34).map((q) => [0, SPEED, 2, 3, 4, 7, BRAKE, PRESSED].map((k) => +Number(q[k]).toFixed(1))) }) });
/** A press that spent its bottle and says nothing about it: it was disturbed, or the car hit something and the boost did too little then. (One
 *  that touched something and did all it should is as good as any.) */
export const spoilt = (t) => Boolean(t.disturbed || (t.hit && (!t.flame || t.gain < WANTED.gain || t.seconds < WANTED.seconds)));
/** The bottles that added too little. */
export const weak = (tries) => tries.filter((t) => !spoilt(t) && t.gain < WANTED.gain).map((t) => `${t.gain} mph from ${t.from}`);
/** The presses that made no flame, without a crash that explains it: what the game says of each, first in the report. */
const dark = (tries) => tries.filter((t) => !t.flame && !t.hit).map(({ why, notes }) => ({ why, notes }));
/** The bottles that burnt for less than two seconds, as text. (A wreck puts the flame out: such a press is spoilt.) */
export const brief = (tries) => tries.filter((t) => t.flame && !spoilt(t) && t.seconds < WANTED.seconds).map((t) => `${t.seconds} s`);
/** A boost that the brake stops after half a second: { seconds: flame before the brake, after: flame after it, lost: mph that a quarter
 *  second of the brake took, spent: of a bottle }. The gas comes back after the brake, and the boost does not. */
async function stopped(s, course) {
  const before = await meter(s);
  const { notes, left } = await run(s, course, [{ steps: 18, gas: 1 }, { steps: 5, gas: 1, boost: 1 }, { steps: 25, gas: 1 }, { steps: 15, brake: 1 }, { steps: 45, gas: 1 }]);
  const all = press(notes, 80), after = afterBrake(notes);
  if (!all?.flame || after === null) throw new StepFailed('The try had no boost or no brake', { all, after });
  return { seconds: +(all.seconds - after).toFixed(2), after, lost: lostToBrake(notes), spent: before === null || left === null ? null : +(before - left).toFixed(2) };
}
/**
 * What is wrong with a boost that the brake stopped: the flame must be out with the next picture after the pedal (this page draws one
 * for each tenth of a second of the game), the car must slow down at once, and at least half a bottle must be left.
 */
export const stopWrong = (r) => (r.after > .15 ? `the flame burnt on for ${r.after} s after the brake` : r.lost < 5 ? `the brake took only ${r.lost} mph in a quarter of a second` : r.spent !== null && r.spent > .5 ? `half a second of boost took ${r.spent} of a bottle` : '');
/** The button's name beside the bottles, or null. */
const named = (s) => s.eval(() => { const k = document.querySelector('#race-boost kbd'); return k?.getClientRects().length ? k.textContent.trim() : null; });
/** How many of the eight presses must come at the top speed on gas: two may be disturbed. */
const MEASURED = 6;
/** A press with an empty meter that says nothing: the car was too slow, or the race paid into the meter after the look at it (a near miss, the slipstream)
 *  and the press had a bottle after all. */
export const notEmpty = (t) => Boolean(t.disturbed || (t.flame && t.paid > 0));
/** One press with an empty meter, at the top speed on gas: three tries, and a fourth only when the race paid into the meter during the third. */
export async function emptyPress(s, course, press = boost) {
  for (let n = 1; ; n++) { const t = await press(s, course); if (!notEmpty(t) || n >= (t.flame && t.paid > 0 ? 4 : 3)) return t; }
}

const end = (s) => s.eval(() => window.__pt.straight.end());
export const toTheBeach = (s) => s.step('Open the game, take the wheel and go to Ocean Beach', async () => {
  const v = await s.boot(scenario.query);
  if (v.mode === 'intro') await s.click('#drive');
  await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
  await place(s, 1500); await s.pass(3); await end(s);
  await s.quiet('moved', 600);
  return { bottles: await shown(s) };
});
export const brakeOnTheStreet = (s) => s.step('Outside a race: the brake stops a boost and keeps the rest of its bottle, and the button stands beside the bottles', async () => {
  // (the bottles fill again on the way)
  await place(s, 300); await hold(s, { keep: 20 });
  for (let n = 0; n < 30 && !(await shown(s) >= 2); n++) await s.pass(1);
  const pad = await named(s), r = await stopped(s), wrong = stopWrong(r);
  if (wrong) throw new StepFailed(`Outside a race ${wrong}`, { ...r, pad });
  await end(s);
  // (the page names the button of the device that the player used last, and looks every two seconds)
  await s.eval(() => window.__pt.padOn(false)); await s.key('w'); await s.pass(3);
  const keys = await named(s);
  await s.eval(() => window.__pt.padOn(true));
  if (pad !== 'A' || keys !== 'Shift') throw new StepFailed(`Beside the bottles stands "${pad}" with a controller and "${keys}" with the keys, not A and Shift`, r);
  return { ...r, pad, keys };
});

export const scenario = {
  id: 'boost-bottles',
  title: 'Eight boost bottles: picked up in a race, eight boosts of 15 mph or more for two seconds each, stopped by the brake, and nothing from an empty one; and the same outside a race',
  // (no readyHold: the robot puts the car from the course to the road and back, and a race puts a car back that is off its course for
  // three seconds. With the photo that covers such a move no boost fits in that time: car-numbers underPhoto)
  query: { view: 'inner-sunset', readyHold: null },
  page: [new URL('../straight.page.js', import.meta.url), new URL('../pad.page.js', import.meta.url), new URL('./races.page.js', import.meta.url)],
  task: '#476',
  minutes: 25,
  async run(s) {
    if (!(await toTheBeach(s)).ok) return;

    if ((await pickCourse(s, 'ocean')).ok) {
      let course = null;
      const full = await s.step(`Pick up bottles in the race until the display shows ${WANTED.bottles}`, async () => {
        // (the stick and the pedals only: this driver keeps the bottles)
        await s.eval(() => window.__pt.plain(true));
        await s.goal({ kind: 'race', launch: true, top: 20 });
        await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
        // The first bottle on the way, and then this one again and again: it is back 8 seconds after it was taken. (The rivals take bottles too: who
        // drives right behind them finds the row empty, on GitHub's machine three rows one after the other. Then the robot waits for the first row.)
        const row = await s.eval(() => window.__waterfront.info().race.course.start) + FIRST_ROW;
        let at = null, count = 0, most = 0;
        for (let n = 0; n < 2 * WANTED.bottles; n++) {
          if (at) {
            await s.goal({ kind: 'brake' });
            const wait = at.t + BACK - (await s.view()).t;
            if (wait > 0) await s.pass(wait);
            await s.quiet('moved', 3);
            await s.eval((p) => window.__waterfront.placeCar(p.x - Math.sin(p.heading) * 40, p.z + Math.cos(p.heading) * 40, p.heading, 12), at);
            await s.goal({ kind: 'race', top: 20 });
          }
          const from = (await s.view()).t;
          for (;;) {
            await s.pass(.1);
            const v = await s.view(), picked = await s.eval(() => window.__waterfront.info().race.m3.pickups.player);
            // (from here on this is the car's place on the course: at any other the race puts the car back after 3 seconds)
            if (picked > count) { count = picked; course = at = { x: v.car.x, z: v.car.z, heading: v.car.heading, t: v.t }; break; }
            if (v.race.phase !== 'racing') throw new StepFailed(`The race went to "${v.race.phase}" before the display showed ${WANTED.bottles} bottles`, { most, picked: count });
            if (!at && v.race.s > row) { at = { x: v.car.x, z: v.car.z, heading: v.car.heading, t: v.t }; break; }
            // (not far past the row: a car that is put down 60 m or more behind its last place counts as off the course, and three seconds
            // later the race puts it back there, in the middle of a boost)
            if (v.t - from > (at ? 4 : 60)) break;
          }
          if (!at) throw new StepFailed('No bottle was picked up in a minute of the race, and the car did not come to the first row');
          await s.pass(.3);
          const now = await shown(s);
          most = Math.max(most, now ?? 0);
          if (now >= WANTED.bottles) return { shown: now, picked: count };
        }
        throw new StepFailed(`The display shows ${most} bottles at most, not ${WANTED.bottles}`, { shown: await shown(s), most, picked: count });
      });
      // (a meter that holds fewer still says what each bottle does)
      if (course) {
        await s.goal({ kind: 'idle' });
        await s.step('In the race: the brake stops a boost and keeps the rest of its bottle, and the button stands beside the bottles', async () => {
          const button = await named(s), r = await stopped(s, course), wrong = stopWrong(r);
          if (wrong) throw new StepFailed(`In a race ${wrong}`, { ...r, button });
          if (button !== 'A') throw new StepFailed(`Beside the bottles stands ${button === null ? 'no button' : `"${button}"`}, not A`, r);
          // (one more bottle, from the same place on the course: the meter is full again for the eight boosts)
          const from = await another(s, course);
          return { button, ...r, bottles: await shown(s), ...from };
        });
        const tries = [], crashes = [];
        await s.step(`${WANTED.bottles} boosts, one after the other: each adds ${WANTED.gain} mph or more`, async () => {
          for (let n = 0; n < WANTED.bottles; n++) {
            let t = await boost(s, course);
            // (a street car in the way right after the press: the crash ended the boost, not the bottle. One more bottle, and the try again,
            // three times at most in the whole step)
            while (t.hit && spoilt(t) && crashes.length < 3) { crashes.push(t.hit); await another(s, course); t = await boost(s, course); }
            tries.push(t);
          }
          const spent = tries.filter((t) => t.flame).length, few = weak(tries);
          if (spent < WANTED.bottles) throw new StepFailed(`Only ${spent} of ${WANTED.bottles} presses made a flame`, { crashes, dark: dark(tries), tries });
          if (few.length) throw new StepFailed(`A boost added only ${few.join(', ')}`, { tries });
          const short = brief(tries);
          if (short.length) throw new StepFailed(`A bottle burnt for only ${short.join(', ')}, not for two seconds`, { tries });
          const measured = tries.filter((t) => !spoilt(t)).length;
          if (measured < MEASURED) throw new StepFailed(`Only ${measured} of ${WANTED.bottles} presses came at ${FAST} mph or more on a free road, so they say too little about the boost`, { crashes, tries });
          return { ...(crashes.length && { crashes }), tries };
        });
        if (full.ok) await s.step('An empty meter gives no speed and no flame', async () => {
          // (a race pays bottles for a jump or a near miss, also between two boosts: those go first. Eight more were not enough one night)
          for (let n = 0; n < 2 * WANTED.bottles && await shown(s) > 0; n++) tries.push(await boost(s, course));
          const left = await shown(s);
          if (left) throw new StepFailed(`${left} bottles are left after ${tries.length} boosts`);
          const t = await emptyPress(s, course);
          if (t.flame || t.gain > WANTED.nothing) throw new StepFailed(`The empty meter added ${t.gain} mph`, t);
          return t;
        });
      }
      // (also without a bottle: a race that goes on puts the car back on its course in the middle of every later try)
      await end(s);
      await s.step('Leave the race', async () => {
        await s.eval(() => window.__pt.plain(false));
        await s.goal({ kind: 'brake' });
        if (!(await s.view()).menuOpen) await s.key('Escape');
        await s.until('the menu', (v) => v.menuOpen, { sim: 3, wall: 20 });
        await s.click('#restart');
        await raceOver(s);
        if ((await s.view()).menuOpen) await s.key('Escape');
        return {};
      }, { task: '#417' });
    }
    await s.step(`Outside a race: each bottle adds ${WANTED.gain} mph or more, and an empty meter gives nothing`, async () => {
      await place(s, 300); await s.pass(1); await s.goal({ kind: 'idle' });
      const tries = [];
      let at = await shown(s);
      if (at === null) throw new StepFailed('No bottles are shown outside a race');
      // (they fill again on the way: one in 9 seconds)
      if (!at) { await hold(s, { keep: 20 }); await s.pass(30); at = await shown(s); }
      for (let n = 0; n < 14 && await shown(s) > 0; n++) tries.push(await boost(s));
      const short = brief(tries);
      if (short.length) throw new StepFailed(`A bottle burnt for only ${short.join(', ')}, not for two seconds`, { at, tries });
      const few = weak(tries), left = await shown(s);
      if (!tries.length || left) throw new StepFailed(`${left} bottles are left after ${tries.length} boosts`, { at, tries });
      if (tries.every(spoilt)) throw new StepFailed('Each press was disturbed or ended in a crash, so nothing is known of these bottles', { at, tries });
      const empty = await emptyPress(s);
      if (few.length) throw new StepFailed(`A boost added only ${few.join(', ')}`, { at, tries, empty });
      if (empty.before === 0 && (empty.flame || empty.gain > WANTED.nothing)) throw new StepFailed(`The empty meter added ${empty.gain} mph`, { at, tries, empty });
      return { at, tries, empty };
    });
    await brakeOnTheStreet(s);
    await end(s);
  },
};
