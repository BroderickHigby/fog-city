// Every binding the control guide tells a keyboard player (waterfront/start-menu.js fillControlGuide), pressed
// once, with proof that it did what the guide says. Keys go through the browser's own keyboard (Playwright:
// trusted events to the focused element, as a player's keys go), held for game time where the game reads a
// held key on its steps (H, Q, W, Shift).
import { StepFailed } from '../session.mjs';
import { GUNS } from '../../../../../waterfront/robot-uprising/guns.mjs';
import { MPH, ROAD, freeLane, lineOf } from './car-numbers.mjs';
import { gunButtons, keyHands } from './guns.mjs';

const PAGE = new URL('../keys.page.js', import.meta.url);

/** A short press of a real key (to the focused element). */
export const tapKey = (s, key) => s.page.keyboard.press(key);
/** A tap as short as a finger's on a page that draws only two frames a second too (Safari's engine with software graphics): the
 *  page's clock stands while the key is down. The game takes S for a tap only under 220 ms (main.js tapWindow). */
export const quickTap = async (s, key) => {
  await s.eval(() => window.__pt.hold(true));
  try { await tapKey(s, key); } finally { await s.eval(() => window.__pt.hold(false)); }
};
/** A real key held for `seconds` of game time. */
export async function holdKey(s, key, seconds) {
  await s.page.keyboard.down(key);
  try { await s.pass(seconds); } finally { await s.page.keyboard.up(key); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/**
 * Stop a race by the keyboard: Esc, the menu's "More" fold, "Restart drive" (before the green light
 * nothing is paid; after it, a forfeit). The open menu pauses a race, so the waits here are real time.
 */
export async function stopRaceByKeys(s) {
  const open = () => s.eval(() => !document.getElementById('options').hidden);
  if (!await open()) { await tapKey(s, 'Escape'); await sleep(600); }
  await s.eval(() => { const d = document.querySelector('#options details.mc-pause-more'); d?.querySelector('summary')?.focus(); });
  if (await s.eval(() => Boolean(document.querySelector('#options details.mc-pause-more:not([open])')))) { await tapKey(s, 'Enter'); await sleep(300); }
  await s.eval(() => document.getElementById('restart')?.focus());
  if (await s.eval(() => document.activeElement?.id) !== 'restart') throw new StepFailed('"Restart drive" could not take the focus');
  await tapKey(s, 'Enter'); await sleep(600);
  if (await open()) { await tapKey(s, 'Escape'); await sleep(600); }
  await s.until('the race to stop', (v) => v.race.phase === 'idle' || v.race.phase === 'banner' || v.race.phase === 'result', { sim: 20 });
  // (a forfeit's banner and result card go by themselves; while they show, getting out and a fare wait)
  return s.until('the race card to go', (v) => v.race.phase === 'idle', { sim: 40 });
}

/** Where the player writes the driver's name in the pause menu. */
const NAME_FIELD = '#options input[type="text"], #options input:not([type])';
/** The parts of the game a key changes, read in the page. */
const look = (s) => s.eval(() => {
  const w = window.__waterfront, i = w.info(), r = i.race;
  return {
    t: +(i.simTick / 60).toFixed(2), mode: i.mode, menuOpen: !document.getElementById('options').hidden, focus: document.activeElement?.id || document.activeElement?.tagName,
    weather: i.weather, vehicle: i.vehicle, cameraMode: i.cameraMode, radio: i.radio ? { enabled: i.radio.enabled, playing: i.radio.playing } : null,
    mute: document.getElementById('mute')?.textContent ?? null, race: r.phase, fare: i.phase ?? null, cents: i.earnings.cents,
    onFoot: i.onFoot ? { x: +i.onFoot.x.toFixed(1), z: +i.onFoot.z.toFixed(1), y: +(i.onFoot.y ?? 0).toFixed(2), move: i.onFoot.move ?? null, eyeLevel: i.onFoot.eyeLevel } : null,
    car: { x: +i.car.x.toFixed(1), z: +i.car.z.toFixed(1), heading: +i.car.heading.toFixed(3), speed: +i.car.speed.toFixed(2) },
    camera: i.camera.map((n) => +n.toFixed(2)), cross: +(i.crossTrack ?? 0).toFixed(2), steer: +(i.controls?.steer ?? 0).toFixed(2),
    mapOpen: globalThis.__fogPlayground?.state?.().mapOpen ?? null, hud: !document.getElementById('hud')?.hidden,
  };
});
/** Where the camera is from the car: metres ahead along the car's heading (negative: behind it). */
const ahead = (v) => +(((v.camera[0] - v.car.x) * Math.sin(v.car.heading)) - ((v.camera[2] - v.car.z) * Math.cos(v.car.heading))).toFixed(2);

export const scenario = {
  id: 'keys-bindings',
  title: 'Every key of the control guide once: Esc, M, V, B, C, Q, drag, H twice, T, E, R, F, G, Space, tap S, 1, 2, 3, X, click, L, Shift, typing a name',
  query: { view: 'marina' },
  page: PAGE,
  minutes: 30,
  async run(s) {
    const open = await s.step('Open the game and press Enter on "Free drive"', async () => {
      await s.boot(scenario.query);
      await s.eval(() => document.getElementById('drive')?.focus());
      await tapKey(s, 'Enter');
      const v = await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
      await s.goal({ kind: 'idle' });
      await s.pass(2);
      return { at: { x: Math.round(v.car.x), z: Math.round(v.car.z) }, focus: (await look(s)).focus };
    });
    if (!open.ok) return;

    await s.step('Esc opens the menu and Esc closes it', async () => {
      await tapKey(s, 'Escape');
      const a = await look(s);
      if (!a.menuOpen) throw new StepFailed('Esc did not open the menu', { a });
      await tapKey(s, 'Escape');
      const b = await look(s);
      if (b.menuOpen) throw new StepFailed('Esc did not close the menu', { b });
      return { focusInMenu: a.focus, focusAfter: b.focus };
    });

    // (the sound button names its key to a screen reader, however the menu writes it: "Sound on · 0", or a key cap with 0. M is the map's)
    const soundKey = ((await s.eval(() => document.getElementById('mute')?.getAttribute('aria-keyshortcuts'))) ?? 'm').toLowerCase();
    await s.step(`${soundKey.toUpperCase()} changes the sound, V the weather, B the radio`, async () => {
      const a = await look(s);
      await tapKey(s, soundKey); await s.pass(.3);
      const b = await look(s);
      await tapKey(s, 'v'); await s.pass(.3);
      const c = await look(s);
      await tapKey(s, 'b'); await s.pass(.5);
      const d = await look(s);
      const bad = [];
      if (a.mute === b.mute) bad.push(`${soundKey.toUpperCase()} left the sound button at "${b.mute}"`);
      if (b.weather === c.weather) bad.push(`V left the weather at "${c.weather}"`);
      if (JSON.stringify(c.radio) === JSON.stringify(d.radio)) bad.push(`B left the radio at ${JSON.stringify(d.radio)}`);
      // (back as it was)
      await tapKey(s, soundKey); await tapKey(s, 'b');
      if (bad.length) throw new StepFailed(bad.join('; '), { a, b, c, d });
      return { mute: [a.mute, b.mute], weather: [b.weather, c.weather], radio: [c.radio, d.radio] };
    });

    // (three cameras in the taxi, two in the player's other cars, which have no cabin camera: main.js, ownRide)
    await s.step('C changes the camera and comes back to the first one', async () => {
      const first = await look(s), modes = [first.cameraMode], cameras = first.vehicle === 'taxi' ? 3 : 2;
      for (let n = 0; n < cameras; n++) { await tapKey(s, 'c'); await s.pass(.3); modes.push((await look(s)).cameraMode); }
      if (new Set(modes).size !== cameras || modes.at(-1) !== modes[0]) throw new StepFailed(`C gave the cameras ${modes.join(' > ')} in the ${first.vehicle}`, { modes });
      return { vehicle: first.vehicle, modes };
    });

    await s.step('Hold Q to look back', async () => {
      const a = await look(s);
      await s.page.keyboard.down('q');
      let b;
      try { await s.pass(1); b = await look(s); } finally { await s.page.keyboard.up('q'); }
      await s.pass(1);
      const c = await look(s);
      const before = ahead(a), held = ahead(b), after = ahead(c);
      if (!(before < 0 && held > 0 && after < 0)) throw new StepFailed(`The camera was ${before} m ahead of the car, ${held} m with Q held, ${after} m after`, { a, b, c });
      return { ahead: { before, held, after } };
    });

    await s.step('Drag to look around', async () => {
      const a = await look(s);
      // (a player starts the drag on open view: in the bot's small window the HUD's left column, 300 px wide from
      // 16 px in, covers the middle once the game loops are on. The view captures the pointer, so the rest of the
      // drag reaches it over the HUD. From the right part of the view the drag goes left, to stay in the window.)
      const from = await s.eval(() => {
        const view = document.querySelector('#world canvas'), b = view?.getBoundingClientRect();
        for (const [fx, fy] of [[.5, .5], [.8, .72], [.8, .5], [.5, .82], [.2, .82]]) {
          if (!b) break;
          const x = b.x + b.width * fx, y = b.y + b.height * fy;
          if (document.elementFromPoint(x, y) === view) return { x, y, fx, fy, dir: fx > .6 ? -1 : 1 };
        }
        return null;
      });
      if (!from) throw new StepFailed('No open part of the view to start a drag: something covers its middle and its lower corners', { a });
      await s.page.mouse.move(from.x, from.y); await s.page.mouse.down();
      for (let n = 1; n <= 6; n++) await s.page.mouse.move(from.x + from.dir * n * 25, from.y, { steps: 2 });
      await s.pass(.5);
      const b = await look(s);
      await s.page.mouse.up();
      const moved = Math.hypot(b.camera[0] - a.camera[0], b.camera[2] - a.camera[2]);
      if (moved < 1) throw new StepFailed(`A drag of 150 px moved the camera ${moved.toFixed(2)} m`, { a, b, from });
      return { cameraMoved: +moved.toFixed(1), from: [from.fx, from.fy] };
    });

    const honk = async () => { await holdKey(s, 'h', .3); await s.pass(.8); await holdKey(s, 'h', .3); await s.pass(1.5); return look(s); };
    const stopRace = () => stopRaceByKeys(s);

    await s.step('H twice soon after the first drive: Dax takes the challenge', async () => {
      // (the first driving input opens the "Honk to race Dax" notice 2.5 s later, for 45 s: race/state.mjs)
      // (a short touch of W, under 2.2 m/s: a stop after a faster run next to a waving rider books that rider,
      // main.js pullOverArmed, and a booked fare blocks a race)
      await holdKey(s, 'w', .35);
      await s.goal({ kind: 'brake' }); await s.eval(() => window.__pt.keys.start('wasd'));
      await s.until('the car to stand', (v) => Math.abs(v.car.speed) < .3, { sim: 15 });
      await s.eval(() => window.__pt.keys.stop()); await s.goal({ kind: 'idle' });
      await s.pass(2);
      const v = await honk();
      if (!['grid', 'countdown'].includes(v.race)) throw new StepFailed(`Two honks gave the race phase "${v.race}", not the grid`, { v });
      const end = await stopRace();
      return { race: v.race, after: end.race.phase, cents: end.earnings.cents, at: v.t };
    });

    await s.step('T starts a race', async () => {
      const a = await look(s);
      await s.quiet('moved', 40); // (the game puts the car on the grid, and back into the street)
      // (T opens the list of courses, nearest first; T again starts the first: race/index.js startPress)
      await tapKey(s, 't'); await s.pass(.5);
      const list = await s.eval(() => window.__waterfront.info().race.field.menu);
      await tapKey(s, 't');
      // (the race takes the taxi to its grid first: a fade of a few seconds)
      await s.until('the race grid', (v) => ['grid', 'countdown'].includes(v.race.phase), { sim: 10 }).catch(() => null);
      const b = await look(s);
      if (!['grid', 'countdown'].includes(b.race)) throw new StepFailed(`T left the race phase at "${b.race}" for 10 s`, { a, b });
      const end = await stopRace();
      if (end.earnings.cents !== a.cents) throw new StepFailed(`Restart before the green light changed the money from ${a.cents} to ${end.earnings.cents} cents`);
      return { list: list && (list.open ?? list), race: b.race, after: end.race.phase, cents: end.earnings.cents };
    });

    await s.step('H twice a minute after the first drive: the guide says it works when Dax calls', async () => {
      // (Dax calls once, on the first drive: the "Honk to race Dax (H)" notice, race/state.mjs. The guide says
      // "H twice when Dax calls", the owner decision of 2026-12-23; after the call, T starts a race.)
      await s.pass(50);
      const a = await look(s);
      const guide = await s.eval(() => [...document.querySelectorAll('#intro-keys .binding-list > div')]
        .map((row) => [row.querySelector('dt')?.textContent ?? '', (row.querySelector('dd')?.textContent ?? '').replace(/\s+/g, ' ').trim()])
        .find(([action]) => /Dax/.test(action)) ?? null);
      await s.quiet('moved', 40);
      const v = await honk();
      const raced = ['offered', 'grid', 'countdown'].includes(v.race);
      if (!raced && !/\bwhen Dax calls\b/.test(guide?.[1] ?? '')) throw new StepFailed(`Two honks ${Math.round(v.t)} s into the game gave the race phase "${v.race}", and the guide's "${guide?.join(': ') ?? 'Challenge Dax'}" does not say they work only when Dax calls`, { a, v, guide });
      if (raced) await stopRace();
      return { race: v.race, guide: guide?.join(': ') ?? null };
    });

    await s.step('R returns the car to the route', async () => {
      const a = await look(s);
      await s.quiet('moved', 4);
      await tapKey(s, 'r'); await s.pass(2);
      const b = await look(s);
      const jump = Math.hypot(b.car.x - a.car.x, b.car.z - a.car.z);
      if (Math.abs(b.cross) > 3) throw new StepFailed(`After R the car is ${b.cross} m off the route (it was ${a.cross} m)`, { a, b });
      return { crossBefore: a.cross, crossAfter: b.cross, jump: +jump.toFixed(1) };
    });

    await s.step('F gets out, G and Space on foot, F gets back in', async () => {
      await s.until('the car to stand', (v) => Math.abs(v.car.speed) < .2, { sim: 10 });
      await tapKey(s, 'f');
      const out = await s.until('the driver on foot', (v) => v.onFoot, { sim: 15 });
      await s.pass(1.5);
      const a = await look(s);
      await tapKey(s, 'g'); await s.pass(.5);
      const g = await look(s);
      await tapKey(s, 'g'); await s.pass(.3);
      let top = a.onFoot.y;
      await tapKey(s, 'Space');
      for (let n = 0; n < 6; n++) { await s.pass(.1); top = Math.max(top, (await look(s)).onFoot?.y ?? top); }
      await tapKey(s, 'f');
      const back = await s.until('the driver back in the taxi', (v) => !v.onFoot && v.mode === 'driver', { sim: 25 });
      const bad = [];
      if (top - a.onFoot.y < .2) bad.push(`Space on foot lifted the walker ${(top - a.onFoot.y).toFixed(2)} m`);
      if (bad.length) throw new StepFailed(bad.join('; '), { a, g, top });
      return { outAt: +out.t.toFixed(1), grab: g.onFoot?.move ?? null, jump: +(top - a.onFoot.y).toFixed(2), backAfter: +(back.t - out.t).toFixed(1) };
    });

    await s.step('A tap of S in a standing taxi gets out (the guide: "F / tap S")', async () => {
      // (the driver has just got in: the game takes no tap until the door is closed, main.js doorBusy, and with few frames a
      // second the door takes longer)
      await s.pass(1.5);
      for (let n = 0; n < 20 && await s.eval(() => window.__waterfront.info().driverDoor.active); n++) await s.pass(.5);
      await quickTap(s, 's');
      const v = await s.until('the driver on foot', (v) => v.onFoot, { sim: 6 }).catch(() => null);
      if (!v) throw new StepFailed('A tap of S in the standing taxi did not get out', { look: await look(s) });
      await s.pass(1);
      await tapKey(s, 'f');
      await s.until('the driver back in the taxi', (v) => !v.onFoot && v.mode === 'driver', { sim: 25 });
      return { out: true };
    });

    // (the guns are not on every page: a phone has none, and ?guns=0 turns them off)
    if (await s.eval(() => Boolean(window.__waterfront.guns?.info?.()))) {
      const hands = keyHands(s), key = (gun) => String(GUNS.find((g) => g.id === gun)?.key ?? '');
      await gunButtons(s, {
        pull: GUNS.map((g) => ({ name: String(g.key), gun: g.id, press: () => tapKey(s, String(g.key)) })),
        kinds: [{ name: 'Z', press: () => tapKey(s, 'z') }],
        shoot: [{ name: 'X', hold: hands.carFire }, { name: 'Click', foot: true, hold: hands.footFire }],
        aim: { name: 'the mouse', move: () => hands.aim({ turn: .3, tilt: 0 }) },
        reload: { name: 'R', press: () => tapKey(s, 'r') },
        away: { name: 'the same number', press: (gun) => tapKey(s, key(gun)) },
      }, () => tapKey(s, 'f'));
    }

    for (const key of soundKey === 'm' ? ['l'] : ['l', 'm']) await s.step(`${key.toUpperCase()} opens the city map and closes it`, async () => {
      await tapKey(s, key); await s.pass(.5);
      const a = await look(s);
      await tapKey(s, key); await s.pass(.5);
      const b = await look(s);
      if (a.mapOpen !== true || b.mapOpen !== false) throw new StepFailed(`${key.toUpperCase()}: map open ${a.mapOpen}, then ${b.mapOpen}`);
      return { open: a.mapOpen, closed: !b.mapOpen };
    });

    await s.step('Typing a name in the menu does not drive the game', async () => {
      await tapKey(s, 'Escape');
      // (it stands in one of the menu's tabs: without its tab it takes no letter, and every letter was a key of the game)
      await s.showTab(NAME_FIELD); await s.pass(.3);
      const field = await s.eval((q) => { const i = document.querySelector(q); if (!i) return null; const d = i.closest('details'); if (d) d.open = true; i.focus(); return { name: i.id || i.className || 'input', focus: document.activeElement === i }; }, NAME_FIELD);
      if (!field) throw new StepFailed('The menu has no name field');
      if (!field.focus) throw new StepFailed(`The name field "${field.name}" of the menu takes no focus`, { look: await look(s) });
      const a = await look(s);
      await s.page.keyboard.type('Bert Vamp Lee Croft', { delay: 30 });
      await s.pass(1);
      const b = await look(s);
      const changed = ['weather', 'mute', 'fare', 'race', 'cameraMode', 'mapOpen', 'mode', 'menuOpen'].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
      if (JSON.stringify(a.radio?.enabled) !== JSON.stringify(b.radio?.enabled)) changed.push('radio');
      if (b.onFoot) changed.push('onFoot');
      await s.eval(() => { const i = document.activeElement; if (i instanceof HTMLInputElement) i.value = ''; });
      await tapKey(s, 'Escape');
      const c = await look(s);
      if (changed.length) throw new StepFailed(`Typing a name changed: ${changed.join(', ')}`, { a, b });
      if (c.menuOpen) throw new StepFailed('Esc in the name field did not close the menu');
      return { field: field.name, unchanged: true };
    });

    await s.step('Shift is the boost, and W still drives after all of it', async () => {
      // (from 100 mph on the straight road, where the gas alone has little left: W, and then W with Shift. The page's
      // clock stands until the keys are down)
      const from = 100 / MPH, home = (await look(s)).car;
      const place = async (at, speed) => {
        await s.quiet('moved', 3);
        if (!await s.eval(({ at, speed }) => window.__waterfront.placeCar(at.x, at.z, at.heading, speed), { at, speed })) throw new StepFailed('The game did not take the car to the road', { at });
      };
      const gain = async (...keys) => {
        await place(lineOf(ROAD, 200), 0); // (the traffic round the new place comes first: then the lane is chosen)
        await s.pass(1);
        const at = lineOf(ROAD, 200, await freeLane(s, 200));
        await s.eval(() => window.__pt.hold(true));
        try { await place(at, from); for (const k of keys) await s.page.keyboard.down(k); } finally { await s.eval(() => window.__pt.hold(false)); }
        // (the most in 1.5 s, looked at in each picture: a burst lasts a second)
        try {
          const most = await s.eval(async () => {
            const now = () => window.__waterfront.info(), end = now().simTick + 90;
            let most = 0;
            for (let i = now(); i.simTick < end; i = now()) { most = Math.max(most, i.car.speed); await window.__pt.frames(1); }
            return most;
          });
          return +((most - from) * MPH).toFixed(1);
        } finally { for (const k of [...keys].reverse()) await s.page.keyboard.up(k); }
      };
      try {
        const gas = await gain('w'), boost = await gain('w', 'Shift');
        if (gas < 2) throw new StepFailed(`W held for 1.5 s from 100 mph brought ${gas} mph`, { gas, boost });
        if (boost < gas + 2) throw new StepFailed(`1.5 s from 100 mph: W brings ${gas} mph, W and Shift ${boost} mph`, { gas, boost });
        if (!(await look(s)).hud) throw new StepFailed('The driving HUD is hidden');
        return { gas, boost };
      } finally { await place(home, 0); await s.goal({ kind: 'idle' }); }
    });

    // (last: a rider who walks to the cab holds the driver in it, promenade holdCab, so F and the tap of S
    // would wait on the rider)
    await s.step('E asks for a rider', async () => {
      // (back from the beach: a rider needs a free curb, and the cars at the curbs here come back first)
      await s.pass(4);
      await tapKey(s, 'e'); await s.pass(2);
      const v = await look(s);
      if (v.fare !== 'pickup') throw new StepFailed(`E left the fare at "${v.fare}"`, { v });
      return { fare: v.fare };
    });

  },
};
