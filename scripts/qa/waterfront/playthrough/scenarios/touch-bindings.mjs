// Every button of the touch screen, tapped by its own name with proof that it does what the name says: Horn, Boost, Drift and
// Rocket in a race, Boost in the street, Get out, Run, Jump, the fare button, the race button and the Menu. The two sticks are
// not here: every touch race drives with them, and touch-wall brakes and reverses with the right one.
import { StepFailed } from '../session.mjs';
import { closeChoice } from './fares.mjs';
import { raceButtons, raceLook, streetBoost, wait } from './pad-bindings.mjs';
import { openByTouch, touchDevice, withHands } from './touch.mjs';

const NAME = 'phone-landscape', device = touchDevice(NAME);
const KEY = (key) => `#touch [data-key="${key}"]`;
const push = (s, what) => () => s.eval((w) => window.__pt.push(w, .4), what);

const openMenu = async (s) => { if (!(await s.view()).menuOpen) { await s.hands.tap('#menu'); await s.until('the Menu to open', (v) => v.menuOpen, { sim: 5, wall: 30 }); } };
const closeMenu = async (s) => { if ((await s.view()).menuOpen) { await s.hands.tap('#menu'); await s.until('the Menu to close', (v) => !v.menuOpen, { sim: 5, wall: 30 }); } };
/** Out of a race by touch: Menu, "More", "Restart drive"; and the × of the list that comes after a race. */
async function leaveRace(s) {
  await s.goal({ kind: 'idle' });
  await openMenu(s);
  await s.quiet('moved', 40);
  await s.hands.openMore();
  await s.hands.tap('#restart');
  const v = await s.until('no race', (v) => v.race.phase === 'idle', { sim: 40, wall: 120 });
  await closeMenu(s);
  await closeChoice(s);
  return v;
}
/** A rider that the shift booked by itself keeps the race button and the car's door: cancelled in the Menu, as a player does. */
async function noRider(s) {
  for (let k = 0; k < 3 && ['pickup', 'drop'].includes((await s.view()).fare.phase); k++) {
    await s.quiet('fare-ended-unpaid', 5);
    await openMenu(s);
    await s.hands.tap('#fare');
    await s.pass(.3);
  }
  await closeMenu(s);
}
const stand = async (s) => { await s.goal({ kind: 'brake' }); await s.until('the car to stand', (v) => Math.abs(v.car.speed) < .3, { sim: 20 }); await s.goal({ kind: 'idle' }); };

export const scenario = {
  id: 'touch-bindings',
  title: 'Every button of the touch screen once, by its own name (iPhone landscape)',
  query: { view: 'marina' },
  ...device,
  page: [device.page, new URL('../straight.page.js', import.meta.url), new URL('../pad.page.js', import.meta.url)],
  task: '#416',
  minutes: 30,
  run: withHands(async (s) => {
    const opened = await s.step('Open the game and tap Drive', async () => {
      await openByTouch(s, NAME, scenario.query);
      await s.hands.tap('#drive');
      const v = await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      return { bootSeconds: s.bootSeconds, at: { x: Math.round(v.car.x), z: Math.round(v.car.z) } };
    });
    if (!opened.ok) return;

    await s.step('Horn: twice while Dax calls takes his challenge', async () => {
      // (Dax calls 2.5 s after the first drive. A short run: a stop after a faster one books a waving rider)
      await s.goal({ kind: 'hands', throttle: .5 }); await s.pass(.4);
      await stand(s);
      await s.pass(2.5);
      await s.quiet('moved', 30); // (the game puts the car on the grid)
      await s.hands.tap(KEY('horn'), { hold: 200 }); await s.pass(.8); await s.hands.tap(KEY('horn'), { hold: 200 });
      const v = await wait(s, raceLook, (v) => ['grid', 'countdown'].includes(v.phase), 4);
      // (no race can start with a rider booked, on foot or in a mission: the detail says which it was)
      if (!v) {
        const now = await s.view(), said = await s.eval(() => ['notice', 'race-caption', 'mission-offer', 'pg-offer'].map((id) => document.getElementById(id)).filter((n) => n && !n.hidden && n.getClientRects().length).map((n) => `${n.id}: ${n.textContent.trim().slice(0, 80)}`));
        throw new StepFailed(`Two taps of Horn left the race at "${(await raceLook(s)).phase}"`, { v: await raceLook(s), fare: now.fare.phase, onFoot: now.onFoot, said });
      }
      await leaveRace(s);
      return { race: v.phase };
    });

    const raced = await s.step('The race button: the list of races, then the race', async () => {
      await noRider(s);
      // (for a minute after a race that ended early the button says "Race again")
      for (let k = 0; k < 40 && await s.eval(() => /again/i.test(document.getElementById('race-start')?.textContent ?? '')); k++) await s.pass(2);
      await noRider(s);
      // (it hides while the last race's card fades, and with a rider booked)
      const there = await wait(s, () => s.eval(() => { const b = document.getElementById('race-start'); return Boolean(b && !b.hidden && !b.disabled && b.getClientRects().length); }), Boolean, 20);
      if (!there) throw new StepFailed('No race button came in 20 s', { v: await raceLook(s) });
      await s.hands.tap('#race-start');
      await s.pass(.5);
      // (the opening race has no rockets: the first other one)
      const course = await s.eval(() => (window.__waterfront.info().race.field.menu ?? []).find((c) => c.id !== 'opening') ?? null);
      if (!course) throw new StepFailed('A tap on the race button opened no list of races');
      await s.quiet('moved', 30);
      await s.hands.tap('#race-courses button', { text: course.name });
      const v = await s.until('the race grid', (v) => ['grid', 'countdown'].includes(v.race.phase), { sim: 15 });
      return { course: course.id, phase: v.race.phase };
    });
    if (raced.ok) {
      const go = await s.step('The race starts, and the car runs', async () => {
        await s.eval(() => window.__pt.plain(true));
        await s.goal({ kind: 'race', launch: true });
        await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 60 });
        const v = await s.until('the car at speed', (v) => v.car.speed > 18, { sim: 30 });
        return { speed: +v.car.speed.toFixed(1) };
      });
      if (go.ok) await raceButtons(s, { boost: [{ name: 'Boost', press: push(s, 'boost') }], rocket: { name: 'Rocket', press: push(s, 'rocket') },
        drift: { name: 'Drift', hold: () => s.goal({ kind: 'hands', throttle: 1, steer: .9, drift: true }) } });
      await s.step('The Menu: out of the race', async () => { await s.eval(() => window.__pt.plain(false)); return { phase: (await leaveRace(s)).race.phase }; });
    }

    await s.step('Get out, Run, Jump, and in again', async () => {
      await noRider(s);
      await s.until('a Get out button', (v) => v.extra.touch?.interact, { sim: 10 });
      await s.hands.tap('#touch-interact');
      const out = await s.until('the driver on foot', (v) => v.onFoot, { sim: 15 });
      await s.pass(1.5);
      const names = await s.eval(() => [...document.querySelectorAll('#touch button')].filter((b) => !b.hidden && b.getClientRects().length).map((b) => b.textContent.trim()));
      const foot = () => s.eval(() => { const p = window.__waterfront.info().onFoot; return p ? { x: p.x, z: p.z, y: p.y ?? 0 } : null; });
      // (a jump: the feet leave the ground)
      const a = await foot();
      let top = a.y;
      await s.hands.tap('#jump');
      for (let n = 0; n < 8; n++) { top = Math.max(top, (await foot())?.y ?? top); await s.pass(.08); }
      if (top - a.y < .2) throw new StepFailed(`Jump lifted the walker ${(top - a.y).toFixed(2)} m`, { names });
      if (!names.includes('Run')) throw new StepFailed(`On foot the Boost button must say Run: the buttons are ${names.join(', ')}`);
      await s.until('a Get in button', (v) => v.extra.touch?.interact, { sim: 10 });
      await s.hands.tap('#touch-interact');
      await s.until('the driver back in the car', (v) => !v.onFoot && v.mode === 'driver', { sim: 25 });
      return { out: +out.t.toFixed(1), buttons: names, jump: +(top - a.y).toFixed(2) };
    });

    await s.step('The fare button books a rider', async () => {
      await noRider(s);
      await s.hands.tap('#hail');
      const v = await s.until('a booked rider', (v) => v.fare.phase === 'pickup', { sim: 4, wall: 30 });
      const booked = v.fare.phase;
      await noRider(s);
      return { fare: booked };
    });

    await s.step('Boost in the street: more speed than the gas alone', async () => {
      try { return await streetBoost(s, [{ name: 'Boost', input: { boost: true } }]); }
      finally { await s.eval(() => window.__pt.straight.end()); }
    });
  }),
};
