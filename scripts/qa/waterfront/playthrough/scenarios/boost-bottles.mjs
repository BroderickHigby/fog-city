// Eight boost bottles in the running game: picked up in a race until the display shows eight, eight boosts from them that each
// add 15 mph or more to the top speed on gas, and nothing at all from an empty meter; and the same for the bottles that the
// car has outside a race. The numbers are the owner's (../tasks.mjs has the task).
// The bottles are real ones of the race's course. The boosts are measured on the road of car-numbers, straight and level, one try after
// the other with the race going on (car-turns has how).
import { StepFailed } from '../session.mjs';
import { MPH, hold, place } from './car-numbers.mjs';
import { start, watch } from './car-turns.mjs';
import { raceOver } from './fares.mjs';
import { pickCourse } from './races.mjs';

/** What the owner wants of one bottle, mph, and how much an empty one may move the needle. */
export const WANTED = Object.freeze({ bottles: 8, gain: 15, nothing: 1 });
// The notes of straight.page.js that count here.
const SPEED = 1, PRESSED = 14, FLAME = 15;

/** What one press of the boost did: the speed before it and the most that came on top (mph), and if its flame showed. Null
 *  while the press or the `steps` steps after it are not in the notes. */
export function press(notes, steps = 90) {
  const k = notes.findIndex((q) => q[PRESSED]);
  if (k < 1 || notes.at(-1)[0] - notes[k][0] < steps) return null;
  const from = notes[k - 1][SPEED], after = notes.slice(k).filter((q) => q[0] - notes[k][0] <= steps);
  return { from: +(from * MPH).toFixed(1), gain: +((Math.max(...after.map((q) => q[SPEED])) - from) * MPH).toFixed(1), flame: after.some((q) => q[FLAME]) };
}

/** The bottles as the player sees them: the full ones of the rack and the number beside it. Null when no meter shows. */
const shown = (s) => s.eval(() => {
  const box = document.getElementById('race-boost');
  if (!box?.getClientRects().length) return null;
  const more = box.querySelector('.cells');
  return box.querySelectorAll('.pips i.ready').length + (more && !more.hidden ? Number(more.textContent) || 0 : 0);
});
const PLACES = [300, 450, 600, 750, 900, 1050];
/** The least speed at the press, mph: the car starts at 149 and rolls half a second on gas, also in a car that is slower than that. */
const FAST = 135;
/** Seconds after which a bottle that was taken stands on the road again (race/pickups.mjs), and a little more. */
const BACK = 8.3;
/** One press of the boost at the top speed on gas: the speed settles for half a second, the button is down for 5 steps. */
async function boost(s, course) {
  const before = await shown(s);
  await start(s, { course, mph: 149, lane: 0, places: PLACES, plan: [{ steps: 30, gas: 1 }, { steps: 5, gas: 1, boost: 1 }, { steps: 100, gas: 1 }, { brake: 1 }] });
  const p = press(await watch(s, (n) => press(n) !== null, 4));
  if (!p) throw new StepFailed('The boost button was never down');
  // (a rival's push, or the race that puts the car back on its course, can take speed before the press: such a try spends its bottle,
  // but its gain says nothing about the boost)
  return { before, ...p, ...(p.from < FAST && { disturbed: true }) };
}
const weak = (tries) => tries.filter((t) => !t.disturbed && t.gain < WANTED.gain).map((t) => `${t.gain} mph from ${t.from}`);
/** How many of the eight presses must come at the top speed on gas: two may be disturbed. */
const MEASURED = 6;
/** One press with an empty meter, at the top speed on gas. */
async function emptyPress(s, course) {
  for (let n = 1; ; n++) { const t = await boost(s, course); if (!t.disturbed || n === 3) return t; }
}

export const scenario = {
  id: 'boost-bottles',
  title: 'Eight boost bottles: picked up in a race, eight boosts of 15 mph or more, and nothing from an empty one; and the same outside a race',
  query: { view: 'inner-sunset' },
  page: [new URL('../straight.page.js', import.meta.url), new URL('../pad.page.js', import.meta.url), new URL('./races.page.js', import.meta.url)],
  task: '#476',
  minutes: 25,
  async run(s) {
    const end = () => s.eval(() => window.__pt.straight.end());
    const open = await s.step('Open the game, take the wheel and go to Ocean Beach', async () => {
      const v = await s.boot(scenario.query);
      if (v.mode === 'intro') await s.click('#drive');
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await place(s, 1500); await s.pass(3); await end();
      await s.quiet('moved', 600);
      return { bottles: await shown(s) };
    });
    if (!open.ok) return;

    if ((await pickCourse(s, 'ocean')).ok) {
      let course = null;
      const full = await s.step(`Pick up bottles in the race until the display shows ${WANTED.bottles}`, async () => {
        // (the stick and the pedals only: this driver keeps the bottles)
        await s.eval(() => window.__pt.plain(true));
        await s.goal({ kind: 'race', launch: true, top: 20 });
        await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
        // The first bottle on the way, and then this one again and again: it is back 8 seconds after it was taken.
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
            if (v.t - from > (at ? 8 : 60)) break;
          }
          if (!at) throw new StepFailed('No bottle was picked up in a minute of the race');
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
        const tries = [];
        await s.step(`${WANTED.bottles} boosts, one after the other: each adds ${WANTED.gain} mph or more`, async () => {
          for (let n = 0; n < WANTED.bottles; n++) tries.push(await boost(s, course));
          const spent = tries.filter((t) => t.flame).length, few = weak(tries);
          if (spent < WANTED.bottles) throw new StepFailed(`Only ${spent} of ${WANTED.bottles} presses made a flame`, { tries });
          if (few.length) throw new StepFailed(`A boost added only ${few.join(', ')}`, { tries });
          const measured = tries.filter((t) => !t.disturbed).length;
          if (measured < MEASURED) throw new StepFailed(`Only ${measured} of ${WANTED.bottles} presses came at ${FAST} mph or more, so they say too little about the boost`, { tries });
          return { tries };
        });
        if (full.ok) await s.step('An empty meter gives no speed and no flame', async () => {
          // (a race pays bottles for a jump or a near miss, also between two boosts: those go first)
          for (let n = 0; n < WANTED.bottles && await shown(s) > 0; n++) tries.push(await boost(s, course));
          const left = await shown(s);
          if (left) throw new StepFailed(`${left} bottles are left after ${tries.length} boosts`);
          const t = await emptyPress(s, course);
          if (t.flame || t.gain > WANTED.nothing) throw new StepFailed(`The empty meter added ${t.gain} mph`, t);
          return t;
        });
        await end();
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
    }
    await s.step(`Outside a race: each bottle adds ${WANTED.gain} mph or more, and an empty meter gives nothing`, async () => {
      await place(s, 300); await s.pass(1); await s.goal({ kind: 'idle' });
      const tries = [];
      let at = await shown(s);
      if (at === null) throw new StepFailed('No bottles are shown outside a race');
      // (they fill again on the way: one in 9 seconds)
      if (!at) { await hold(s, { keep: 20 }); await s.pass(30); at = await shown(s); }
      for (let n = 0; n < 14 && await shown(s) > 0; n++) tries.push(await boost(s));
      const few = weak(tries), left = await shown(s);
      if (!tries.length || left) throw new StepFailed(`${left} bottles are left after ${tries.length} boosts`, { at, tries });
      const empty = await emptyPress(s);
      if (few.length) throw new StepFailed(`A boost added only ${few.join(', ')}`, { at, tries, empty });
      if (empty.before === 0 && (empty.flame || empty.gain > WANTED.nothing)) throw new StepFailed(`The empty meter added ${empty.gain} mph`, { at, tries, empty });
      return { at, tries, empty };
    });
    await end();
  },
};
