// The Alcatraz heist with a controller (issue 459). Its boat is the mission's own, so what the street gives for nothing is asked for here,
// once each: the menu's button, X held down, and the buttons of the card.
// (scripts/qa/waterfront/missions/play.mjs plays the whole heist, by a computer driver.)
import { StepFailed } from '../session.mjs';
import { HAND } from '../bot-core.mjs';
import { CHAPTERS } from '../../../../../waterfront/story/story.mjs';

const MPH = 2.23694, BOAT = 1, HUNTED = 2, sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tell = (s) => s.eval(() => {
  const i = window.__waterfront.info(), m = globalThis.__fogMissions.state();
  return { t: i.simTick / 60, id: m.id ?? null, phase: m.phase ?? null, stage: m.stage ?? 0, won: m.out?.won ?? null, card: m.up?.result === true, boat: Boolean(m.info?.boat), menu: !document.getElementById('options').hidden,
    fare: i.fare?.phase ?? null, night: window.__waterfront.guns?.info()?.night?.phase ?? null, onFoot: Boolean(i.onFoot), speed: i.car.speed, car: { x: i.car.x, y: i.car.y, z: i.car.z } };
});
/** Looks four times a second of the game until `done`; fails after `seconds`. */
async function until(s, what, done, seconds) {
  for (let now = await tell(s), t0 = now.t; ; now = await tell(s)) {
    if (done(now)) return now;
    if (now.t - t0 > seconds) throw new StepFailed(`${what}: not within ${seconds} s`, now);
    await s.pass(.25);
  }
}
/** The heist from one of its parts, as "Retry" gives it. */
async function begin(s, stage) {
  await s.goal({ kind: 'idle' });
  await s.eval(() => { const m = globalThis.__fogMissions; if (!m.test.run.on()) m.play('heist'); });
  for (let n = 0; n < 40 && !await s.eval(() => Boolean(globalThis.__fogMissions.test.run.on())); n++) await s.pass(.25);
  await s.eval((stage) => { const { run } = globalThis.__fogMissions.test; run.begin(run.on().row, 0, { stage, retry: true }); }, stage); // (without `retry` the part that is left counts as a try)
  return until(s, 'the heist', (m) => m.id === 'heist' && m.phase === 'live' && m.stage === stage && m.boat, 40);
}
const hold = (s, buttons, axes = [0, 0, 0, 0]) => s.goal({ kind: 'pad', axes, buttons });
/** One press while the game may stand still (the menu stops it): the clock on the wall counts. */
async function press(s, button) { await s.press(button, 8); await sleep(700); return tell(s); }

const pad = {
  id: 'heist-pad', task: '#459', title: 'The Alcatraz heist with a controller: the card, the next chapter, the menu, X held',
  query: { view: 'ferry' }, minutes: 30, page: [new URL('../pad.page.js', import.meta.url)],
  async run(s) {
    const open = await s.step('Open the game and take the wheel', async () => {
      // (the heist is the story's next chapter: "Retry" is the big button after the first loss, "Next" after the second)
      const won = Object.fromEntries(CHAPTERS.slice(0, CHAPTERS.findIndex((c) => c.id === 'heist')).map((c) => [c.id, true]));
      await s.boot({ view: 'ferry' }, { storage: { 'fogcity.story.v1': JSON.stringify({ tries: {}, won }) } });
      if (!(await s.click('#drive', { must: false }))) { await s.click('.mc-more-btn'); await s.click('#drive'); }
      await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      for (let n = 0; n < 60 && !await s.eval(() => Boolean(globalThis.__fogMissions?.test)); n++) await s.pass(.5);
      return { missions: await s.eval(() => globalThis.__fogMissions?.list().map((m) => m.id)) };
    });
    if (!open.ok) return;
    // (first of all, because an outing that is left counts as a try too: two tries, and the card says "Next")
    // (the big button of the card: what the controller's A presses)
    const big = () => s.eval(() => document.querySelector('#mission-result button.main')?.textContent ?? null);
    const caught = async () => { await s.goal({ kind: 'idle' }); const m = await until(s, 'the patrol boats to catch who stands still, and the boat to rest', (m) => m.card && Math.abs(m.speed) < 5, 90); if (m.won) throw new StepFailed('Who stands still has won', m); return { ...m, big: await big() }; };
    await s.step('Caught by the patrol boats: A on "Retry" plays that part again, B closes the card', async () => {
      await begin(s, HUNTED);
      const first = await caught();
      await s.picture('caught');
      if (!/^Retry/.test(first.big ?? '')) throw new StepFailed(`After the first loss the big button says "${first.big}"`, first);
      await s.tap(HAND.choose, 8);
      await until(s, 'A on the card to play that part again', (m) => m.id === 'heist' && !m.card && m.stage === HUNTED, 6);
      const second = await caught();
      await s.tap(HAND.close, 8);
      const m = await until(s, 'B to close the card', (m) => m.id === null && !m.card, 6);
      if (m.boat || m.onFoot) throw new StepFailed('The card is gone, and the player is not back in the car', m);
      return { first: first.big, second: second.big, at: m.car };
    });
    // (issue 518: the controller had only the big button)
    await s.step('Caught again, and "Next" is the big button now: Y on "Retry" beside it plays that part again', async () => {
      await begin(s, HUNTED);
      const card = await caught(), buttons = await s.eval(() => [...document.querySelectorAll('#mission-result .row button')].map((b) => b.textContent));
      if (!/^Next: .+ A$/.test(card.big ?? '') || !buttons.includes('Retry Y')) throw new StepFailed(`The card's buttons do not say which is which: ${buttons.join(', ')}`, card);
      await s.picture('two-buttons');
      await s.tap(HAND.other, 8);
      // (the part begins under its start card, and the boat is there only once that part is loaded: on a slow machine a look before that found the car on the pier)
      const m = await until(s, 'Y on the card to play that part again', (m) => m.onFoot || (m.id === 'heist' && m.phase === 'live' && m.stage === HUNTED && m.boat), 12);
      if (m.onFoot) throw new StepFailed('The same press opened the door', m);
      return { buttons };
    });
    // (this press ended the outing inside the boat's own step, and the game stopped)
    await s.step('Caught again: A on "Next" goes on with the story, Robot night on the street', async () => {
      await begin(s, HUNTED);
      const card = await caught();
      if (!/^Next/.test(card.big ?? '')) throw new StepFailed(`After this loss the big button says "${card.big}"`, card);
      await s.quiet('moved', 60);
      await s.tap(HAND.choose, 8);
      // (Robot night is no mission of its own: it gets dark where the player stands)
      const m = await until(s, 'Robot night', (m) => m.night === 'night' && !m.card, 40);
      if (m.boat || m.onFoot) throw new StepFailed('The next chapter has begun, and the player is not in the car', m);
      await s.picture('next-chapter');
      return { said: card.big, began: m.night, at: m.car };
    });
    await s.step('In the speedboat the menu button opens the menu and closes it', async () => {
      await begin(s, BOAT);
      await hold(s, { [HAND.gas]: 1 });
      const sails = await until(s, 'the boat to sail', (m) => m.speed > 6, 12);
      if (!(await press(s, HAND.menu)).menu) throw new StepFailed('The menu did not open in the boat');
      if ((await press(s, HAND.menu)).menu) throw new StepFailed('The menu did not close again');
      return { mph: Math.round(sails.speed * MPH) };
    });
    await s.step('X held down ends the heist, and the car stands on the street again', async () => {
      if (!(await tell(s)).boat) await begin(s, BOAT);
      await hold(s, { [HAND.fare]: 1 });
      const gone = await until(s, 'the end of the heist', (m) => m.id === null, 6);
      await s.goal({ kind: 'idle' });
      await s.pass(1.5);
      const m = await tell(s);
      if (m.boat || m.onFoot || m.id) throw new StepFailed('The player is not back in the car', m);
      if (m.fare === 'pickup') throw new StepFailed('The same press called a rider', m);
      return { gone: gone.t, at: m.car };
    });
  },
};
export const scenarios = [pad];
