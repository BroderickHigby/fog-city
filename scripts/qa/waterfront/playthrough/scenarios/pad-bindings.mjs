// Every button that the help screen names for a controller (waterfront/start-menu.js fillControlGuide, "Controller" and
// "Controller menu"), pressed once, with proof that it does what its row says. The robot takes the button from the words of the
// row, so a row that names a wrong button fails. No key and no touch: a player on the sofa has only the controller.
// A row of the help screen that has no check here fails the first step, by its name.
import { StepFailed } from '../session.mjs';
import { INPUTS, dropFare, look, mark } from './menus.mjs';
import { MPH, measure, place } from './car-numbers.mjs';
import { drift, slip } from './car-turns.mjs';
import { closeChoice } from './fares.mjs';
import { gunButtons, gunLook } from './guns.mjs';
import { nearestStreet } from './on-foot.mjs';
import { facing, push, turn } from './right-stick.mjs';

const BUTTON = Object.freeze({ A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, View: 8, Start: 9, L3: 10, R3: 11, 'D-pad ↑': 12, 'D-pad ↓': 13, 'D-pad ←': 14, 'D-pad →': 15 });
/** What a row of the help screen tells the hand: the buttons by their number ('A / LB' is [0, 4]), 'stick', 'right stick', or null for words that name nothing. */
export function handOf(words) {
  if (words === 'Left stick') return 'stick';
  if (words === 'Right stick') return 'right stick';
  if (words === 'D-pad') return [BUTTON['D-pad ↓'], BUTTON['D-pad ↑']];
  // ('RT on foot / LB in the car' names two buttons, 'D-pad ← / →' two sides of one, 'Hold L3' one that stays down, 'B + steer' one with the stick)
  const list = words.split('/').map((w) => w.trim().replace(/^Hold /, '').replace(/ (\+ steer|on foot|in the car|with the ray gun|with a gun out|half way)$/, '')).map((w) => BUTTON[w] ?? BUTTON['D-pad ' + w]);
  return list.length && list.every(Number.isInteger) ? list : null;
}

/** The rows that this robot presses: with the car (in the street, and again in a race: only the words of a row may change), and in the menu. */
const CAR = Object.freeze(['Steer', 'Gas', 'Brake, then reverse', 'Boost', 'Drift', 'Get out, or in', 'Find a fare', 'Sound horn', 'Return to route', 'Start a race', 'Next chapter',
  'Fire a rocket in a race', 'Jump on foot', 'Run on foot', 'Look around', 'Look back', 'Robot night: pull the ray gun', 'Robot night: fire',
  'Pull or change a gun', 'Put it away', 'Aim', 'Shoot', 'Change the shot', 'Reload']);
export const KNOWN = Object.freeze({ street: CAR, race: CAR, menu: Object.freeze(['Open menu', 'Move focus', 'Choose', 'Close', 'Change tab', 'Quit']) });
/** What is wrong between the rows of a screen and the rows that the robot knows; '' when nothing is. */
export function rowsWrong(rows, known) {
  const wrong = [];
  for (const [action, words] of rows) {
    if (!known.includes(action)) wrong.push(`the robot has no check for "${action}: ${words}"`);
    else if (handOf(words) === null) wrong.push(`"${action}" names no button of a controller: "${words}"`);
  }
  for (const action of known) if (!rows.some(([a]) => a === action)) wrong.push(`the row "${action}" is gone`);
  return wrong.join('; ');
}

/** The rows of one section of the help screen, as a player reads them: [[action, words], ...]. */
const rowsOn = (s, id, title) => s.eval(([id, title]) => {
  const section = [...document.querySelectorAll(`#${id} section`)].find((e) => e.querySelector('h3')?.textContent === title);
  return [...section?.querySelectorAll('.binding-list > div') ?? []].map((row) => [row.querySelector('dt').textContent.trim(), row.querySelector('dd').textContent.replace(/\s+/g, ' ').trim()]);
}, [id, title]);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** One press, with the time for the next one to count as new. Real time: the open menu pauses a race. */
const press = async (s, button) => { await s.press(button, 6); await sleep(500); }; // (until the button is up again: on GitHub's machines six polls take longer than the pause)

/** In a race, with the controller alone: the menu, the focus down to `id` (through the "More" fold when it is in there), and A. The open menu stops the race's clock, so all of it goes by real time. */
export async function takeInMenu(s, id, start, choose) {
  const at = () => s.eval(() => { const a = document.activeElement; return { open: !document.getElementById('options').hidden, id: a?.id ?? '', fold: a?.tagName === 'SUMMARY' && a.closest('.mc-pause-more') ? (a.parentElement.open ? 'open' : 'closed') : null }; });
  if (!(await at()).open) await press(s, start);
  const trail = [];
  for (let n = 0; n < 40; n++) {
    const v = await at();
    trail.push(v.id || v.fold);
    if (v.id === id) {
      await s.quiet('moved', 40); // (the game puts the car back into the street)
      await press(s, choose);
      return at();
    }
    await press(s, v.fold === 'closed' ? choose : BUTTON['D-pad ↓']);
  }
  throw new StepFailed(`The controller did not reach "${id}" in the menu`, { trail });
}
/** Out of a race with the controller alone: the menu, its "More" fold, "Restart drive". */
async function leaveRace(s, start, choose, close) {
  if ((await takeInMenu(s, 'restart', start, choose)).open) await press(s, close);
  await s.until('the race to stop', (v) => ['idle', 'banner', 'result'].includes(v.race.phase), { sim: 20 });
  return s.until('the race card to go', (v) => v.race.phase === 'idle', { sim: 40 });
}

/** What a player who leaves a race sees: the line about the held button, a banner, a result card. */
const wayOut = (s) => s.eval(() => {
  const up = (id) => { const e = document.getElementById(id); return Boolean(e && !e.hidden && e.getClientRects().length); }, r = window.__waterfront.info().race;
  return { phase: r.phase, line: up('hold-stop') ? document.getElementById('hold-stop').textContent.trim() : '', card: up('race-back'), banner: r.phase === 'banner' };
});

/** The parts of a race that the race's buttons change. */
export const raceLook = (s) => s.eval(() => {
  const w = window.__waterfront, r = w.info().race, k = w.rockets?.info?.(), nos = r.m3.tuneOn ? r.m3.boost : r.m3.street; // (the meter that the car runs on)
  return { phase: r.phase, course: r.courseId ?? null, list: r.field.menu?.map((c) => c.id) ?? null, chosen: r.field.menuSelected ?? null, speed: +w.info().car.speed.toFixed(1),
    pips: nos.pips, firing: nos.firing, bursts: nos.bursts, drift: r.m3.drift.phase, drifting: r.m3.drift.phase !== 'off', drifts: r.m3.drift.count, armed: Boolean(k?.armed), rounds: k?.launcher?.rounds ?? null };
});
/** Waits in the running game until `done(look)`; the last look, or null after `seconds` of game time. */
export async function wait(s, read, done, seconds) {
  const end = (await s.view()).t + seconds;
  for (;;) {
    const v = await read(s);
    if (done(v)) return v;
    if ((await s.view()).t > end) return null;
    await s.pass(.1);
  }
}

/**
 * The buttons that only a race has, pressed in a race that runs (goal 'race', the robot's own boost, drift and rockets at
 * rest): `boost` is a list of { name, press }, `rocket` one of them, `drift` { name, hold }: gas, the stick to the side and the
 * drift button, held until the next goal.
 */
export async function raceButtons(s, { boost, rocket, drift }) {
  for (const { name, press } of boost) await s.step(`Boost in a race (${name}) fires a bottle`, async () => {
    const a = await wait(s, raceLook, (v) => v.pips >= 1 && !v.firing && v.speed > 12, 90);
    if (!a) throw new StepFailed('No bottle of boost came in 90 s of the race', { v: await raceLook(s) });
    await press();
    const b = await wait(s, raceLook, (v) => v.bursts > a.bursts, 1.5);
    if (!b) throw new StepFailed(`${name} fired no boost with ${a.pips} bottles`, { a, v: await raceLook(s) });
    return { bottles: [a.pips, b.pips], bursts: [a.bursts, b.bursts] };
  });
  await s.step(`Fire a rocket in a race (${rocket.name})`, async () => {
    const a = await wait(s, raceLook, (v) => v.armed && v.rounds >= 1, 20);
    if (!a) throw new StepFailed('The car has no rocket in this race', { v: await raceLook(s) });
    // (the line of the rockets names the key as well; a touch screen has a button instead)
    const line = await s.eval(() => { const e = document.querySelector('#race-rockets'); return e && getComputedStyle(e).display !== 'none' ? e.querySelector('kbd').textContent : null; });
    // (two buttons fire on a controller, "X / Y": the line names one of them)
    if (line !== null && !rocket.name.split(' / ').includes(line)) throw new StepFailed(`The line of the rockets says "${line}", the help screen "${rocket.name}"`);
    await rocket.press();
    const b = await wait(s, raceLook, (v) => v.rounds < a.rounds, 1.5);
    if (!b) throw new StepFailed(`${rocket.name} fired no rocket: ${a.rounds} rounds before and after`, { a, v: await raceLook(s) });
    return { rounds: [a.rounds, b.rounds] };
  });
  await s.step(`Drift (${drift.name})`, async () => {
    const a = await wait(s, raceLook, (v) => v.speed > 19 && !v.drifting, 40);
    if (!a) throw new StepFailed('The car did not get to 42 mph', { v: await raceLook(s) });
    await drift.hold();
    const b = await wait(s, raceLook, (v) => v.drifting || v.drifts > a.drifts, 1.5);
    await s.goal({ kind: 'race' });
    if (!b) throw new StepFailed(`${drift.name} with the stick to the side gave no drift at ${Math.round(a.speed * MPH)} mph`, { a, v: await raceLook(s) });
    return { mph: Math.round(a.speed * MPH), drift: b.drift };
  });
}

/** On the straight road: four seconds from 100 mph on the gas alone, then with each way to boost ({ name, input }). How far the
 *  boost is ahead at most, step for step: a burst lasts a second, and three seconds later the gas alone is as fast.
 *  (At a standing start the tires, not the engine, set the pace, and a boost changes nothing that shows.) */
export async function streetBoost(s, ways) {
  const run = async (input) => (await measure(s, 'the boost', 60, 100 / MPH, async (drive) => {
    const n0 = (await drive({ gas: 1 }, (n) => n.length > 15, 2)).length;
    return { mph: (await drive({ gas: 1, ...input }, (n) => n.length > n0 + 240, 6)).slice(0, 256).map((q) => q[1] * MPH) };
  })).mph;
  const gas = await run({}), ahead = {};
  for (const { name, input } of ways) ahead[name] = +Math.max(...(await run(input)).map((v, k) => v - (gas[k] ?? Infinity))).toFixed(1);
  const detail = { mph: +gas.at(-1).toFixed(1), ahead };
  for (const [name, v] of Object.entries(ahead)) if (v < 5) throw new StepFailed(`In four seconds from 100 mph ${name} is never more than ${v} mph ahead of the gas alone`, detail);
  return detail;
}

export const scenario = {
  id: 'pad-bindings',
  title: 'Every button of a controller that the help screen names, once, with no key and no touch',
  query: { view: 'marina' },
  page: ['straight', 'pad', 'keep'].map((name) => new URL(`../${name}.page.js`, import.meta.url)),
  task: '#518',
  minutes: 25,
  async run(s) {
    const street = new Map(), menu = new Map(), racing = new Map();
    /** The buttons of a row. */
    const hand = (rows, action) => handOf(rows.get(action) ?? '') ?? (() => { throw new StepFailed(`The help screen does not name a button for "${action}"`, { rows: [...rows] }); })();
    const one = (rows, action) => hand(rows, action)[0];

    await s.step('Read the controller\'s rows on the help screen', async () => {
      await s.boot(scenario.query);
      await mark(s);
      const a = await rowsOn(s, 'intro-keys', 'Controller'), b = await rowsOn(s, 'intro-keys', 'Controller menu');
      for (const [k, v] of a) street.set(k, v);
      for (const [k, v] of b) menu.set(k, v);
      const wrong = [rowsWrong(a, KNOWN.street), rowsWrong(b, KNOWN.menu)].filter(Boolean).join('; ');
      if (wrong) throw new StepFailed(`The help screen: ${wrong}`, { a, b });
      return { rows: a.length + b.length };
    });
    if (!street.size) return;
    const [start, choose, close] = ['Open menu', 'Choose', 'Close'].map((a) => handOf(menu.get(a) ?? '')?.[0] ?? null);

    const drive = await s.step(`Choose (${menu.get('Choose')}): "Free drive" starts the drive`, async () => {
      await s.eval(() => document.getElementById('drive').focus());
      await press(s, choose);
      const v = await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await s.goal({ kind: 'idle' });
      return { mode: v.mode };
    });
    if (!drive.ok) return;

    await s.step(`Sound horn (${street.get('Sound horn')}): twice while Dax calls takes his challenge`, async () => {
      // (Dax calls 2.5 s after the first drive. A short run under 2.2 m/s: a stop after a faster one books a waving rider)
      const horn = one(street, 'Sound horn');
      await s.goal({ kind: 'pad', buttons: { [one(street, 'Gas')]: 1 } }); await s.pass(.25);
      await s.goal({ kind: 'brake' });
      await s.until('the car to stand', (v) => Math.abs(v.car.speed) < .3, { sim: 15 });
      await s.goal({ kind: 'idle' }); await s.pass(2.5);
      await s.quiet('moved', 30); // (the game puts the car on the grid, and back into the street)
      await s.tap(horn, 18); await s.pass(1.1); await s.tap(horn, 18); await s.pass(1.8);
      const v = await raceLook(s);
      if (!['grid', 'countdown'].includes(v.phase)) throw new StepFailed(`Two honks gave the race phase "${v.phase}", not the grid`, { v });
      await leaveRace(s, start, choose, close);
      return { race: v.phase };
    });

    await s.step(`The menu: open (${menu.get('Open menu')}), move (${menu.get('Move focus')}), choose (${menu.get('Choose')}), close (${menu.get('Close')})`, async () => {
      const [down, up] = hand(menu, 'Move focus'), before = await look(s);
      await press(s, start);
      const a = await look(s);
      if (!a.menuOpen || !a.inMenu) throw new StepFailed(`${menu.get('Open menu')} opened the menu: ${a.menuOpen}, with the focus on ${a.focus}`, { a });
      await press(s, down); const b = await look(s);
      await press(s, up); const c = await look(s);
      if (b.focus === a.focus || c.focus !== a.focus) throw new StepFailed(`The d-pad moved the focus from ${a.focus} down to ${b.focus} and up to ${c.focus}`);
      // (the sound button shows by its own words that it was pressed)
      await s.showTab('#mute');
      await s.eval(() => { const m = document.getElementById('mute'), f = m.closest('details'); if (f) f.open = true; m.focus(); });
      await press(s, choose); const d = await look(s);
      await press(s, choose); const e = await look(s);
      // (its words only: the page's first text has other spaces and names a key, and the key's name goes when the page sees the controller)
      const [m0, m1, m2] = [before, d, e].map((q) => (q.mute ?? '').replace(/\s+/g, ' ').replace(/ · .*$/, '').trim());
      if (m1 === m0 || m2 !== m0) throw new StepFailed(`${menu.get('Choose')} on the sound button: "${before.mute}", "${d.mute}", "${e.mute}"`);
      await press(s, close); const f = await look(s);
      if (f.menuOpen) throw new StepFailed(`${menu.get('Close')} left the menu open`, { f });
      return { focus: [a.focus, b.focus, c.focus], sound: [before.mute, d.mute, e.mute] };
    });

    await s.step(`The menu: change tab (${menu.get('Change tab')}), quit (${menu.get('Quit')}) and keep driving (${menu.get('Close')})`, async () => {
      const [left, right] = hand(menu, 'Change tab'), at = () => s.eval(() => globalThis.__fogMenu?.info?.() ?? null);
      await press(s, start);
      const a = await at(); await press(s, right); const b = await at(); await press(s, left); const c = await at();
      if (!a || b.tab === a.tab || c.tab !== a.tab) throw new StepFailed(`The bumpers went from the tab "${a?.tab}" to "${b?.tab}" and back to "${c?.tab}"`, { a, b, c });
      await press(s, one(menu, 'Quit')); const d = await at();
      if (!d.confirming) throw new StepFailed(`${menu.get('Quit')} did not ask to quit`, { d });
      await press(s, close); const e = await at();
      if (e.confirming) throw new StepFailed(`${menu.get('Close')} did not leave the quit question`, { e });
      await press(s, close); const f = await look(s);
      if (f.menuOpen) throw new StepFailed(`${menu.get('Close')} left the menu open`, { f });
      return { tabs: [a.tab, b.tab, c.tab], quit: d.quit };
    });

    await s.step(`Look around (${street.get('Look around')}), look back (${street.get('Look back')})`, async () => {
      if (hand(street, 'Look around') !== 'right stick') throw new StepFailed(`"Look around" names ${street.get('Look around')}, not the right stick`);
      await s.goal({ kind: 'idle' }); await s.pass(1);
      const right = await push(s, [1, 0], 2.5), left = await push(s, [-1, 0], 2.5), a = await facing(s);
      if (right.right < 15 || left.right > -15) throw new StepFailed(`A push to the right turned the view ${right.right} degrees to the right, a push to the left ${left.right}`, { right, left });
      await s.goal({ kind: 'pad', buttons: { [one(street, 'Look back')]: 1 } }); await s.pass(2);
      const back = await facing(s);
      await s.goal({ kind: 'idle' }); await s.pass(3);
      const again = await facing(s), off = (b) => Math.round(Math.abs(turn(b.bearing, a.bearing)));
      if (off(back) < 150 || off(again) > 15) throw new StepFailed(`${street.get('Look back')} turned the view by ${off(back)} degrees, and it stood ${off(again)} degrees off after the button was up`);
      return { right: right.right, left: left.right, back: off(back), again: off(again) };
    });

    // (before the race, which ends the night: that is three minutes long, X is the gun's until it is over, no rider is called and no chapter offered)
    if (street.has('Robot night: pull the ray gun')) await s.step(`Robot night: pull (${street.get('Robot night: pull the ray gun')}), fire (${street.get('Robot night: fire')}), put away (${street.get('Put it away')})`, async () => {
      // (night comes by the game's own hook, as the map's "Robot night now" brings it; in the car the gun fires from the seat)
      await s.goal({ kind: 'idle' });
      if (!await s.eval(() => window.__waterfront.guns?.night?.() ?? false)) throw new StepFailed('Robot night did not begin');
      await s.pass(1);
      await s.tap(one(street, 'Robot night: pull the ray gun'), 8); await s.pass(.3);
      const a = await gunLook(s);
      if (!a.gun) throw new StepFailed(`${street.get('Robot night: pull the ray gun')} by Robot night pulled no gun`, a);
      const fire = handOf(street.get('Robot night: fire').split('/')[0].trim())[0];
      await s.goal({ kind: 'pad', buttons: { [fire]: 1 } });
      const b = await wait(s, gunLook, (v) => v.shots > a.shots, 2);
      await s.goal({ kind: 'idle' });
      if (!b) throw new StepFailed(`${street.get('Robot night: fire')} fired no shot in 2 s from the car`, { a, b: await gunLook(s) });
      await s.tap(one(street, 'Put it away'), 8); await s.pass(.3);
      const c = await gunLook(s);
      if (c.gun) throw new StepFailed(`${street.get('Put it away')} left "${c.gun}" in hand`, c);
      return { gun: a.gun, shots: b.shots - a.shots };
    });

    const raced = await s.step(`Start a race (${street.get('Start a race')}): the list of races, then the race`, async () => {
      await dropFare(s, INPUTS.pad);
      if ((await look(s)).menuOpen) await press(s, close);
      const view = one(street, 'Start a race');
      await press(s, view);
      const a = await raceLook(s);
      if (!a.list) throw new StepFailed(`${street.get('Start a race')} did not open the list of races`, { a });
      // (the opening race has no rockets: the first other one)
      const want = a.list.findIndex((id) => id !== 'opening');
      for (let n = 0; n < 12 && (await raceLook(s)).chosen !== want; n++) await press(s, BUTTON['D-pad ↓']);
      const b = await raceLook(s);
      await s.quiet('moved', 30); // (the game puts the car on the grid)
      if (b.chosen !== want) throw new StepFailed(`The d-pad stands on race ${b.chosen} of the list, not on ${want}`, { a, b });
      await press(s, view);
      const v = await s.until('the race grid', (v) => ['grid', 'countdown'].includes(v.race.phase), { sim: 15 });
      return { list: a.list.length, course: a.list[want], phase: v.race.phase };
    });

    if (raced.ok) {
      await s.step('Read the controller\'s rows in the menu of a race', async () => {
        await press(s, start);
        const rows = await rowsOn(s, 'pause-keys', 'Controller');
        await press(s, close);
        for (const [k, v] of rows) racing.set(k, v);
        const wrong = rowsWrong(rows, KNOWN.race);
        if (wrong) throw new StepFailed(`The help screen in a race: ${wrong}`, { rows });
        return { drift: racing.get('Drift'), boost: racing.get('Boost') };
      });
      const go = await s.step('The race starts, and the car runs', async () => {
        await s.eval(() => window.__pt.plain(true));
        await s.goal({ kind: 'race', launch: true });
        await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 60 });
        const v = await s.until('the car at speed', (v) => v.car.speed > 18, { sim: 30 });
        return { mph: Math.round(v.car.speed * MPH) };
      });
      if (go.ok) {
        const tap = (button) => () => s.tap(button, 12);
        await raceButtons(s, {
          boost: hand(racing, 'Boost').map((b, n) => ({ name: racing.get('Boost').split(' / ')[n], press: tap(b) })),
          rocket: { name: racing.get('Fire a rocket in a race'), press: tap(one(racing, 'Fire a rocket in a race')) },
          drift: { name: racing.get('Drift'), hold: () => s.goal({ kind: 'pad', axes: [.9, 0], buttons: { [one(racing, 'Gas')]: 1, [one(racing, 'Drift')]: 1 } }) },
        });
      }
      // (X was the way out until 2026-12-28, and races ended by mistake: issue 709. It fires a rocket now, as Y does)
      await s.step('X fires a rocket and never leaves the race, held as well; the menu\'s "Leave race" ends it at once, with no card', async () => {
        const x = one(street, 'Find a fare');
        // (the drift before this left the car sideways at 60 mph beside the water)
        await s.goal({ kind: 'brake' }); await s.pass(3);
        await s.goal({ kind: 'idle' });
        await s.eval(() => window.__pt.plain(false));
        const before = await wait(s, raceLook, (v) => v.armed && v.rounds >= 1, 20);
        await s.goal({ kind: 'pad', buttons: { [x]: 1 } });
        const fired = before && await wait(s, raceLook, (v) => v.rounds < before.rounds, 1.5);
        await s.pass(4);
        const held = await wayOut(s);
        await s.goal({ kind: 'idle' });
        if (held.phase !== 'racing' || held.line) throw new StepFailed(`X was held for 5 s: the race is "${held.phase}"${held.line ? `, and the screen says "${held.line}"` : ''}`, { held });
        if (!fired) throw new StepFailed(`X fired no rocket: ${before?.rounds ?? 'no'} rounds before and after`, { before, v: await raceLook(s) });
        await takeInMenu(s, 'fare', start, choose); // ("Leave race" in a race, main.js)
        const left = await wait(s, wayOut, (w) => w.phase !== 'racing', 6);
        if (!left) throw new StepFailed('"Leave race" in the menu left the race running');
        const cards = [];
        for (let k = 0; k < 10; k++) { const w = await wayOut(s); if (w.card || w.banner) cards.push(w); await s.pass(.3); }
        if (cards.length) throw new StepFailed('A race that was left shows a card', { cards: cards.slice(0, 2) });
        const v = await s.until('free driving', (v) => v.race.phase === 'idle' && !v.race.locked, { sim: 20 });
        return { rounds: [before.rounds, fired.rounds], phase: v.race.phase, list: await closeChoice(s) };
      });
    }

    await s.step(`Return to route (${street.get('Return to route')})`, async () => {
      // (the car across the sidewalk first, as after a turn that went wrong)
      await s.quiet('moved', 6);
      await s.eval(() => { const w = window.__waterfront, c = w.info().car; return w.placeCar(c.x + 7 * Math.cos(c.heading), c.z + 7 * Math.sin(c.heading), c.heading + .9, 0); });
      await s.pass(1);
      const a = await look(s);
      await s.tap(one(street, 'Return to route'), 8); await s.pass(2);
      // (without a fare the game takes the nearest lane, and after a race the route can lie streets away: main.js wayBack)
      const b = await look(s), near = await nearestStreet(s, b.car), moved = Math.hypot(b.car.x - a.car.x, b.car.z - a.car.z);
      if (near.metres > 0 || moved < .5) throw new StepFailed(`The car stands ${near.metres} m beside ${near.name ?? 'the nearest street'} after the press, ${moved.toFixed(1)} m from where it was`, { a, b });
      return { street: near.name, moved: +moved.toFixed(1), metresOffTheRoute: [a.cross, b.cross] };
    });

    await s.step(`Find a fare (${street.get('Find a fare')})`, async () => {
      await dropFare(s, INPUTS.pad);
      if ((await look(s)).menuOpen) await press(s, close);
      await s.tap(one(street, 'Find a fare'), 8);
      const v = await wait(s, look, (v) => v.fare === 'pickup', 3);
      if (!v) throw new StepFailed(`The press left the fare at "${(await look(s)).fare}"`);
      const dropped = await dropFare(s, INPUTS.pad);
      if ((await look(s)).menuOpen) await press(s, close);
      return { fare: v.fare, dropped };
    });

    if (street.has('Pull or change a gun')) {
      const hold = (b) => (on) => s.goal(on ? { kind: 'pad', buttons: { [b]: 1 } } : { kind: 'idle' }), away = one(street, 'Put it away');
      const sides = hand(street, 'Pull or change a gun').map((b) => ({ name: b === BUTTON['D-pad →'] ? 'D-pad →' : 'D-pad ←', press: () => s.press(b, 8), by: b === BUTTON['D-pad →'] ? 1 : -1 }));
      await gunButtons(s, {
        pull: sides.slice(-1), change: sides, kinds: hand(street, 'Change the shot').map((b) => ({ name: street.get('Change the shot'), press: () => s.press(b, 8) })),
        shoot: street.get('Shoot').split('/').map((words) => ({ name: words.trim(), hold: hold(handOf(words.trim())[0]), foot: /on foot/.test(words) })),
        raise: { name: street.get('Aim'), hold: (on) => s.goal(on ? { kind: 'pad', buttons: { [one(street, 'Aim')]: .5 } } : { kind: 'idle' }) },
        reload: { name: street.get('Reload'), press: () => s.press(one(street, 'Reload'), 8) },
        away: { name: street.get('Put it away'), press: () => s.press(away, 8) },
      }, () => s.press(one(street, 'Get out, or in'), 8));
    }

    // (the pedals, on the straight road that the car's numbers are measured on)
    const at = (q) => q.at(-1)[1], round = (v) => +(v * MPH).toFixed(1);
    await s.step(`Gas (${street.get('Gas')})`, async () => {
      const r = await measure(s, 'the gas', 20, 0, async (drive) => {
        await drive({}, (n) => n.length > 30, 2);
        const rest = at(await drive({}, (n) => n.length > 60, 2)), n = await drive({ buttons: { [one(street, 'Gas')]: 1 } }, () => false, 2.5);
        return { mph: [round(rest), round(at(n))] };
      });
      if (r.mph[1] - r.mph[0] < 12) throw new StepFailed(`The gas for 2.5 s took the car from ${r.mph[0]} to ${r.mph[1]} mph`, r);
      return r;
    });
    await s.step(`Steer (${street.get('Steer')}): right goes right, left goes left`, async () => {
      if (hand(street, 'Steer') !== 'stick') throw new StepFailed(`The robot steers with the left stick, the help screen says "${street.get('Steer')}"`);
      const across = [];
      // (a push to the step, .4 s: until the robot looks again, the car with the race's steering has left its lane)
      for (const steer of [.5, -.5]) across.push((await measure(s, 'the steering', 100, 13, async (drive) => {
        const n = await drive([{ steps: 15, gas: .3 }, { steps: 24, gas: .3, steer }, { gas: .3 }], (n) => n.length > 90, 4);
        return { across: +n.slice(0, 90).map((q) => q[3] - n[0][3]).reduce((far, v) => (Math.abs(v) > Math.abs(far) ? v : far), 0).toFixed(2) };
      })).across);
      if (!(across[0] > .7 && across[1] < -.7)) throw new StepFailed(`The stick to the right moved the car ${across[0]} m to the right, to the left ${across[1]} m`, { across });
      return { metres: across };
    });
    await s.step(`Brake, then reverse (${street.get('Brake, then reverse')})`, async () => {
      const r = await measure(s, 'brake and reverse', 100, 15, async (drive) => {
        await drive({}, (n) => n.length > 15, 2);
        const n = await drive({ buttons: { [one(street, 'Brake, then reverse')]: 1 } }, (n) => at(n) < -2, 9);
        return { mph: [round(n[0][1]), round(at(n))] };
      });
      if (r.mph[1] > -2) throw new StepFailed(`Held for 9 s at ${r.mph[0]} mph, the car goes ${r.mph[1]} mph: no reverse`, r);
      return r;
    });
    await s.step(`Drift (${street.get('Drift')}): the rear steps out, and not without the button`, async () => {
      const most = {};
      for (const [name, buttons] of [['with', { [one(street, 'Drift')]: 1 }], ['without', {}]]) {
        const { held, hit } = await drift(s, null, 45, { off: 40, buttons });
        if (hit) throw new StepFailed('The car hit something in five drifts');
        most[name] = Math.round(Math.max(...held.map(slip)));
      }
      if (!(most.with > 12 && most.with > most.without * 1.5)) throw new StepFailed(`At 45 mph the car slides at ${most.with} degrees with ${street.get('Drift')}, ${most.without} without`, most);
      return { degrees: most };
    });
    await s.step(`Boost (${street.get('Boost')}): more speed than the gas alone`, () =>
      streetBoost(s, hand(street, 'Boost').map((b, n) => ({ name: street.get('Boost').split(' / ')[n], input: { buttons: { [b]: 1 } } }))));
    await s.eval(() => window.__pt.straight.end());
    // (last, on the same road: no traffic beside him, and no other car that he could jump onto or get into)
    await s.step(`Get out (${street.get('Get out, or in')}), jump (${street.get('Jump on foot')}), run (${street.get('Run on foot')}), and in again`, async () => {
      const button = one(street, 'Get out, or in'), jump = one(street, 'Jump on foot'), run = one(street, 'Run on foot');
      await place(s, 60); await s.pass(1); await s.eval(() => window.__pt.straight.end());
      await s.goal({ kind: 'brake' }); await s.until('the car to stand', (v) => Math.abs(v.car.speed) < .2, { sim: 15 }); await s.goal({ kind: 'idle' });
      await dropFare(s, INPUTS.pad);
      if ((await look(s)).menuOpen) await press(s, close);
      await s.tap(button, 8);
      const out = await s.until('the driver on foot', (v) => v.onFoot, { sim: 15 });
      await s.pass(1.5);
      const at = () => s.eval(() => { const i = window.__waterfront.info(), p = i.onFoot; return p && { x: p.x, y: p.y, z: p.z, heading: p.heading, t: i.simTick / 60 }; });
      const ahead = async (seconds, buttons = {}) => { await s.goal({ kind: 'pad', axes: [0, -1], buttons }); await s.pass(seconds); };
      const door = await at();
      // (on from the car first: beside it A jumps onto it)
      await ahead(1.2); await s.goal({ kind: 'idle' }); await s.pass(.8);
      const floor = (await at()).y, { bursts } = await raceLook(s);
      let top = floor;
      await s.tap(jump, 8);
      for (let n = 0; n < 8; n++) { await s.pass(.1); top = Math.max(top, (await at()).y); }
      await s.pass(.5);
      const boosts = (await raceLook(s)).bursts - bursts;
      const pace = async (buttons) => {
        await ahead(.6, buttons); const a = await at(); await s.pass(.8); const b = await at();
        await s.goal({ kind: 'idle' }); await s.pass(.6);
        return Math.hypot(b.x - a.x, b.z - a.z) / (b.t - a.t);
      };
      const walk = await pace({}), fast = await pace({ [run]: 1 });
      // (to the door again: the long walk back is what the robots of on-foot.mjs do)
      if (!await s.eval((p) => window.__waterfront.placeWalker(p.x, p.z, p.heading, true), door)) throw new StepFailed('The game did not put the player beside the car', door);
      await s.pass(.6);
      await s.tap(button, 8);
      const back = await s.until('the driver back in the car', (v) => !v.onFoot && v.mode === 'driver', { sim: 25 });
      const detail = { seconds: +(back.t - out.t).toFixed(1), jump: +(top - floor).toFixed(2), walk: +(walk * MPH).toFixed(1), run: +(fast * MPH).toFixed(1), boosts };
      if (top - floor < .2) throw new StepFailed(`${street.get('Jump on foot')} on foot lifted the walker ${(top - floor).toFixed(2)} m`, detail);
      if (boosts) throw new StepFailed(`${street.get('Jump on foot')} on foot fired ${boosts} boosts of the car`, detail);
      if (!(fast > walk * 1.3)) throw new StepFailed(`${street.get('Run on foot')}: ${detail.run} mph on foot, ${detail.walk} without it`, detail);
      return detail;
    });
    // (the very last: it takes him across the city)
    await s.step(`Next chapter (${street.get('Next chapter')}): the chapter that the line at the map names begins`, async () => {
      const tale = () => s.eval(() => { const m = globalThis.__fogMissions, e = document.getElementById('sticky-next'); return { next: m?.nextChapter?.() ?? null, live: m?.live?.() ?? null, line: e?.checkVisibility?.() ? e.textContent.trim() : null }; });
      await s.goal({ kind: 'idle' });
      const a = await wait(s, tale, (v) => v.next && v.line, 40);
      if (!a) throw new StepFailed('No line at the map names a chapter within 40 s', await tale());
      if (!a.line.includes(street.get('Next chapter'))) throw new StepFailed(`The line at the map says "${a.line}" and names another button`, a);
      await s.quiet('moved', 60); // (a picture covers the way there)
      await s.tap(one(street, 'Next chapter'), 8);
      const b = await wait(s, tale, (v) => v.live === a.next, 60);
      if (!b) throw new StepFailed(`The press did not begin "${a.next}" in a minute`, { a, b: await tale() });
      return { line: a.line, chapter: b.live };
    });
  },
};
