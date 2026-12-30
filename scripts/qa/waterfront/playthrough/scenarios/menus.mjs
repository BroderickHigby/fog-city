// The menus by keyboard and by pad, as a player works them: the pause menu (Esc or the pad's Start; the
// arrows or the d-pad move; Enter or A chooses; Esc or B closes) with every button in it, and the start
// menu (Options, More, Back, the fields). A step fails when a key or button does nothing, when the focus
// cannot reach an item or cannot leave one, or when a press takes the game off its page.
import { StepFailed } from '../session.mjs';
import { stopRaceByKeys, tapKey } from './bindings.mjs';
import { rearm } from './starts.mjs';

const PAGE = new URL('../keys.page.js', import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The menu, the focus and the parts of the game its buttons change. */
export const look = (s) => s.eval(() => {
  const w = window.__waterfront, i = w?.info();
  const a = document.activeElement, opt = document.getElementById('options');
  return {
    alive: Boolean(window.__menuMark), url: location.href, t: i ? +(i.simTick / 60).toFixed(2) : null, mode: i?.mode ?? null,
    menuOpen: opt ? !opt.hidden : null, focus: a ? a.id || `${a.tagName}:${(a.textContent || '').trim().slice(0, 24)}` : null, inMenu: Boolean(opt?.contains(a)),
    fare: i?.phase ?? null, trip: i?.tripId ?? null, race: i?.race.phase ?? null, onFoot: Boolean(i?.onFoot), weather: i?.weather ?? null, cents: i?.earnings.cents ?? null,
    radio: i?.radio ? { enabled: i.radio.enabled, title: i.radio.title, hostOn: i.radio.hostOn } : null,
    mute: document.getElementById('mute')?.textContent ?? null, host: document.getElementById('radio-host')?.value ?? null,
    route: document.getElementById('waterfront-route')?.value ?? null, guideRows: document.querySelectorAll('#pause-keys dt').length,
    car: i ? { x: +i.car.x.toFixed(1), z: +i.car.z.toFixed(1), speed: +i.car.speed.toFixed(2) } : null, cross: i ? +(i.crossTrack ?? 0).toFixed(2) : null,
  };
});
export const mark = (s) => s.eval(() => { window.__menuMark = 1; return true; });

/** How a player works the pause menu: by keys, or by pad. */
export const INPUTS = {
  keys: {
    open: (s) => tapKey(s, 'Escape'),
    close: (s) => tapKey(s, 'Escape'),
    down: (s) => tapKey(s, 'ArrowDown'),
    up: (s) => tapKey(s, 'ArrowUp'),
    choose: (s) => tapKey(s, 'Enter'),
    // (the menu's tabs: a player with keys goes to the tab's button and presses Enter)
    tab: async (s, tab) => { const n = await focusOn(s, INPUTS.keys, tab.button); await tapKey(s, 'Enter'); await s.pass(.3); return n + 1; },
  },
  // (a tap, then a short real-time wait so the next tap is a new press: the open menu may pause a race and its clock)
  pad: {
    open: async (s) => { await s.tap(9, 6); await sleep(500); },
    close: async (s) => { await s.tap(1, 6); await sleep(500); },
    down: async (s) => { await s.tap(13, 6); await sleep(500); },
    up: async (s) => { await s.tap(12, 6); await sleep(500); },
    choose: async (s) => { await s.tap(0, 6); await sleep(500); },
    // (a player with a controller presses RB until the tab is there)
    tab: async (s, tab) => {
      for (let n = 0; n < 6; n++) {
        if ((await tabUp(s)) === tab.id) return n;
        await s.tap(5, 6); await sleep(500);
      }
      throw new StepFailed(`Six presses of RB did not bring the menu's tab "${tab.id}"`, { up: await tabUp(s) });
    },
  },
};

/** The pause menu's tabs (waterfront/menu-layers): the one that is up, every one that shows, and the one that holds an item which does not show now. */
const tabUp = (s) => s.eval(() => document.querySelector('.ml-tabs button[aria-selected="true"]')?.dataset.tab ?? null);
const tabsShown = (s) => s.eval(() => [...document.querySelectorAll('.ml-tabs button[data-tab]')].filter((b) => !b.hidden).map((b) => ({ id: b.dataset.tab, button: `${b.tagName}:${b.textContent.trim().slice(0, 24)}` })));
const tabOf = (s, id) => s.eval((i) => {
  const name = (e) => e.id || `${e.tagName}:${(e.textContent || '').trim().slice(0, 24)}`;
  const e = document.getElementById(i) ?? [...document.querySelectorAll('#options a, #options button, #options summary, #options select, #options input')].find((x) => name(x) === i);
  const tab = e?.closest('.ml-off[data-ml-tab]')?.dataset.mlTab, b = tab && document.querySelector(`.ml-tabs button[data-tab="${tab}"]`);
  return b ? { id: tab, button: name(b) } : null;
}, id);

async function startDrive(s, query) {
  await s.boot(query);
  await s.eval(() => document.getElementById('drive')?.focus());
  await tapKey(s, 'Enter');
  await s.until('the drive to start', (v) => v.mode === 'driver', { sim: 10, wall: 60 });
  await s.goal({ kind: 'idle' });
  await s.pass(2);
  await mark(s);
}

/** Move the focus with the arrows or the d-pad until `id` has it. Returns the presses, or throws. */
export async function focusOn(s, input, id, { max = 40 } = {}) {
  // (an item in another tab of the menu: that tab first)
  const other = input.tab && await tabOf(s, id), before = other ? await input.tab(s, other) : 0;
  // (down first; a player whose down press no longer moves the focus turns to up)
  let dir = 'down', last = null, same = 0;
  const trail = [];
  for (let n = 0; n <= max; n++) {
    const v = await look(s);
    if (!v.alive) throw new StepFailed(`The page left the game while the focus moved to #${id}: it is now ${v.url}`, { v });
    if (v.focus === id) return before + n;
    // (the game closed the open menu under the player: a waving rider by the standing cab was booked,
    // main.js curbDwell > bookTrip > menu(false), 2026-12-15)
    if (n > 0 && !v.menuOpen && trail.length && !trail[trail.length - 1].includes('(closed)')) throw new StepFailed(`The menu closed by itself while the focus moved to #${id} (the fare is now ${v.fare})`, { trail, closedBy: v.fare, v });
    trail.push(`${dir === 'down' ? 'v' : '^'}${v.menuOpen ? '' : '(closed)'} ${v.focus}`);
    same = v.focus === last ? same + 1 : 0;
    last = v.focus;
    if (same >= 2 && dir === 'down') { dir = 'up'; same = 0; }
    await input[dir](s);
    await s.pass(.2);
  }
  throw new StepFailed(`The focus did not come to #${id} in ${max} presses`, { trail });
}

let openRetries = 0;
/** Open the menu, focus `id` and choose it. Returns the look after `wait` game seconds, and as `before` the one at the press. */
export async function choose(s, input, id, wait = 1) {
  let v = await look(s);
  if (!v.menuOpen) { await input.open(s); await s.pass(.3); v = await look(s); }
  // (one more press where the first did not open it, as a player presses again: seen once by pad, 2026-12-15,
  // not seen again in a check of 4 Start presses with a rider aboard; the run keeps the count)
  if (!v.menuOpen) { openRetries++; await input.open(s); await s.pass(.3); v = await look(s); }
  if (!v.menuOpen) throw new StepFailed('The menu did not open', { v, focus: v.focus, mode: v.mode });
  // (an item in a closed fold: the fold's summary first, opened as a player opens it)
  const fold = await s.eval((i) => { const e = document.getElementById(i) ?? [...document.querySelectorAll('#options a, #options button')].find((x) => `${x.tagName}:${x.textContent.trim().slice(0, 24)}` === i); const d = e?.closest('details:not([open])'); return d ? `SUMMARY:${d.querySelector('summary').textContent.trim().slice(0, 24)}` : null; }, id);
  let presses = 0;
  if (fold) { presses += await focusOn(s, input, fold); await input.choose(s); await s.pass(.3); }
  presses += await focusOn(s, input, id);
  const before = await look(s);
  await input.choose(s);
  await s.pass(wait);
  const after = await look(s);
  return { ...after, presses, before };
}

/**
 * Cancel a booked fare with the menu's own fare button. A booked fare blocks a race and getting out, and the
 * game books one by itself: a stop next to a waving rider after a run over 2.2 m/s (main.js pullOverArmed),
 * and the Ride along driver takes riders. Returns the fare that was cancelled, or null.
 */
export async function dropFare(s, input) {
  // (a standing cab books a waving rider by its door after 0.85 s, and the booking closes the menu: wait for it)
  await s.pass(1.5);
  await mark(s);                                  // (`focusOn` tells by it that the page did not go away)
  const v = await look(s);
  if (!['pickup', 'drop'].includes(v.fare)) return null;
  const a = await choose(s, input, 'fare');
  if (['pickup', 'drop'].includes(a.fare) && a.trip === v.trip) throw new StepFailed(`The menu's fare button did not cancel the booked fare (${v.fare})`, { v, a });
  return v.fare;
}

/**
 * The menu's fare button is locked while a rider who was aboard gets out (main.js lettingRiderOut), and the open menu stops the game: a player
 * closes it and waits. True when there was such a rider.
 */
async function riderOut(s, input) {
  const locked = () => s.eval(() => document.getElementById('fare').disabled);
  if (!await locked()) return false;
  if ((await look(s)).menuOpen) { await input.close(s); await s.pass(.3); }
  for (let n = 0; n < 40 && await locked(); n++) await s.pass(.5);
  if (await locked()) throw new StepFailed('The menu\'s fare button is still locked after 20 seconds of driving', { v: await look(s) });
  return true;
}

function pauseScenario(kind) {
  const input = INPUTS[kind], label = kind === 'keys' ? 'the keyboard' : 'the pad';
  const scenario = {
    id: `menu-pause-${kind}`,
    title: `The pause menu by ${label}: open, move through every item, press every button, close`,
    query: { view: 'marina' },
    page: PAGE,
    minutes: 30,
    async run(s) {
      const open = await s.step('Open the game and take the wheel', () => startDrive(s, scenario.query));
      if (!open.ok) return;

      await s.step(`Open the menu with ${kind === 'keys' ? 'Esc' : 'Start'} and close it with ${kind === 'keys' ? 'Esc' : 'B'}`, async () => {
        await input.open(s); await s.pass(.3);
        const a = await look(s);
        await input.close(s); await s.pass(.3);
        const b = await look(s);
        if (!a.menuOpen || !a.inMenu) throw new StepFailed(`The menu opened ${a.menuOpen}, with the focus on ${a.focus}`, { a });
        if (b.menuOpen) throw new StepFailed('The menu did not close', { b });
        return { firstFocus: a.focus, focusAfter: b.focus };
      });

      await s.step(`${kind === 'keys' ? 'The down arrow' : 'The d-pad'} goes through every item of every tab and round`, async () => {
        await input.open(s); await s.pass(.3);
        // (a menu from before the tabs is one list)
        const tabs = await tabsShown(s), order = {};
        for (const tab of tabs.length ? tabs : [null]) {
          if (tab && (await tabUp(s)) !== tab.id) await input.tab(s, tab);
          const where = tab ? ` in the tab "${tab.id}"` : '';
          // (the "More" fold opened first, as a player opens it: its items join the list)
          const fold = await s.eval(() => { const d = document.querySelector('#options details.mc-pause-more'); return d && !d.closest('.ml-off') ? `SUMMARY:${d.querySelector('summary').textContent.trim().slice(0, 24)}` : null; });
          if (fold) { await focusOn(s, input, fold); await input.choose(s); await s.pass(.3); }
          const reach = await s.eval(() => [...document.querySelectorAll('#options button, #options a[href], #options select, #options summary')]
            .filter((e) => { if (e.disabled || e.closest('[hidden]') || !e.getClientRects().length) return false;
              for (let p = e.parentElement; p; p = p.parentElement) if (p.tagName === 'DETAILS' && !p.open && !(e.tagName === 'SUMMARY' && e.parentElement === p)) return false;
              return true; }).map((e) => e.id || `${e.tagName}:${e.textContent.trim().slice(0, 24)}`));
          const seen = [];
          for (let n = 0; n < reach.length + 3; n++) {
            const v = await look(s);
            if (!v.alive) throw new StepFailed(`After ${n} presses on the item "${seen.at(-1)}" the page left the game (now ${v.url}): one press on a select changed it and loaded another start`, { seen });
            if (!v.menuOpen) throw new StepFailed(`After ${n} presses the menu closed`, { seen });
            seen.push(v.focus);
            if (v.route !== '') throw new StepFailed(`A press on "${v.focus}" changed the "Start in another neighborhood" list to "${v.route}"`, { seen });
            await input.down(s); await s.pass(.25);
          }
          const missed = reach.filter((id) => !seen.includes(id));
          const stuck = seen.findIndex((f, n) => n >= 2 && f === seen[n - 1] && f === seen[n - 2]);
          if (stuck >= 0) throw new StepFailed(`The focus stays on "${seen[stuck]}": ${kind === 'keys' ? 'the down arrow' : 'the d-pad'} does not move it on (${missed.length} items never reached${where})`, { seen, reach, missed });
          if (missed.length) throw new StepFailed(`The focus never reached${where}: ${missed.join(', ')}`, { seen, reach });
          order[tab?.id ?? 'all'] = seen;
        }
        await input.close(s); await s.pass(.3);
        return { items: Object.values(order).flat().filter((id, n, all) => all.indexOf(id) === n).length, order };
      });
      if (!(await look(s)).alive) {
        // (the page went to another start: begin again, so the buttons still get their turn)
        await s.step('Open the game again', () => startDrive(s, scenario.query));
      }

      await s.step('"Race Dax" offers the race', async () => {
        await s.quiet('moved', 40);
        const a = await choose(s, input, 'race-dax');
        if (!['offered', 'grid', 'countdown'].includes(a.race)) throw new StepFailed(`"Race Dax" left the race at "${a.race}"`, { a });
        await s.pass(10); // (the offer goes by itself after 8 s)
        const b = await look(s);
        return { race: a.race, after: b.race, menuOpen: a.menuOpen };
      });

      await s.step(`In a race, ${kind === 'keys' ? 'Esc' : 'Start'} opens the menu and ${kind === 'keys' ? 'Esc' : 'B'} closes it`, async () => {
        // (the open menu pauses a race: race/pause.mjs)
        if ((await look(s)).menuOpen) { await input.close(s); await s.pass(.3); }
        await s.quiet('moved', 40); // (the game puts the car on the grid, and back into the street)
        await tapKey(s, 't'); await s.pass(.5); await tapKey(s, 't');
        await s.until('the race grid', (v) => ['grid', 'countdown', 'racing'].includes(v.race.phase), { sim: 15 });
        await s.pass(2);
        await input.open(s);
        await new Promise((r) => setTimeout(r, 2500));
        const a = await look(s);
        await input.down(s); await new Promise((r) => setTimeout(r, 2500));
        const b = await look(s);
        await input.close(s);
        await new Promise((r) => setTimeout(r, 2500));
        const c = await look(s);
        const bad = [];
        if (!a.menuOpen) bad.push('the menu did not open');
        else if (a.focus === b.focus) bad.push(`${kind === 'keys' ? 'the down arrow' : 'the d-pad'} did not move the focus (it stayed on ${a.focus})`);
        if (c.menuOpen) bad.push('the menu did not close: the race stays paused');
        if (bad.length) {
          // (out by the keyboard, so the run goes on)
          if (c.menuOpen) await tapKey(s, 'Escape');
          await new Promise((r) => setTimeout(r, 1500));
          await stopRaceByKeys(s);
          throw new StepFailed(`In a race (${a.race}): ${bad.join('; ')}`, { a, b, c });
        }
        await stopRaceByKeys(s);
        return { race: a.race, focus: [a.focus, b.focus] };
      });


      await s.step('"Get out" and "Get back in"', async () => {
        const cancelled = await dropFare(s, input);
        const a0 = await choose(s, input, 'walk', .5);
        // (the driver opens the door and steps out: up to a few seconds, as F, scenarios/bindings.mjs)
        const out = await s.until('the driver on foot', (v) => v.onFoot, { sim: 15 }).catch(() => null);
        const a = { ...await look(s), presses: a0.presses };
        if (!out) throw new StepFailed('"Get out" did not get out of the taxi in 15 s', { a0, a });
        const b = await choose(s, input, 'walk', 0);
        await s.until('the driver back in the taxi', (v) => !v.onFoot && v.mode === 'driver', { sim: 25 });
        return { out: a.onFoot, back: true, label: b.focus, cancelled };
      });

      await s.step('"Return to route" puts the taxi on the route', async () => {
        await s.quiet('moved', 5);
        const a = await choose(s, input, 'recover', 2);
        if (Math.abs(a.cross) > 3) throw new StepFailed(`After "Return to route" the taxi is ${a.cross} m off the route`, { a });
        return { cross: a.cross, menuOpen: a.menuOpen };
      });

      await s.step('The radio: Bay FM, next track, host voice, host', async () => {
        const a = await choose(s, input, 'radio', .5);
        const b = await choose(s, input, 'next-track', .5);
        const c = await choose(s, input, 'host-voice', .3);
        const bad = [];
        if (!a.radio?.enabled) bad.push('"Bay FM" did not turn the radio on');
        if (a.radio?.title === b.radio?.title) bad.push(`"Next track" stayed on "${b.radio?.title}"`);
        if (b.radio?.hostOn === c.radio?.hostOn) bad.push('"Host voice" did not change');
        await choose(s, input, 'host-voice', .3);
        await choose(s, input, 'radio', .3);
        if (bad.length) throw new StepFailed(bad.join('; '), { a, b, c });
        return { tracks: [a.radio.title, b.radio.title], hostOn: [b.radio.hostOn, c.radio.hostOn] };
      });

      await s.step('The weather and "Sound"', async () => {
        const a = await look(s);
        const b = await choose(s, input, 'mute', .3);
        const c = await choose(s, input, 'mute', .3);
        if (a.mute === b.mute || b.mute === c.mute) throw new StepFailed(`"Sound" went ${a.mute} > ${b.mute} > ${c.mute}`);
        // (the weather is a row of buttons, one for each choice: the list itself no longer shows, #798)
        const other = await s.eval((now) => [...document.querySelectorAll('#options .mc-time-row button')].find((x) => x.dataset.weather !== now && !x.disabled)?.textContent.trim() ?? null, a.weather);
        if (!other) throw new StepFailed('The menu has no other weather to choose', { a });
        const d = await choose(s, input, `BUTTON:${other}`, 1);
        if (!d.alive) throw new StepFailed('Another weather took the page off the game');
        if (d.weather === a.weather) throw new StepFailed(`"${other}" left the weather at "${d.weather}"`, { a, d });
        return { mute: [a.mute, b.mute, c.mute], weather: [a.weather, d.weather], weatherChanged: a.weather !== d.weather };
      });

      await s.step('The controls guide lists the bindings', async () => {
        const v = await look(s);
        if (v.guideRows < 20) throw new StepFailed(`The controls guide has ${v.guideRows} rows`);
        return { rows: v.guideRows };
      });

      await s.step('"Open in Street View" and the credit links open a new tab, the game stays', async () => {
        const opened = [], dead = [];
        const onPage = (p) => opened.push(p);
        s.context.on('page', onPage);
        const links = await s.eval(() => [...document.querySelectorAll('#options a[href]')].filter((e) => !e.closest('[hidden]') && !e.closest('#game-credits')).map((e) => ({ id: e.id || null, text: e.textContent.trim().slice(0, 24), target: e.target, host: new URL(e.href, location.href).host })));
        try {
          for (const l of links) {
            const id = l.id ?? 'A:' + l.text, before = opened.length;
            await choose(s, input, id, .5);
            const v = await look(s);
            if (!v.alive) throw new StepFailed(`The link "${l.text}" took the game's own tab to another page`, { links });
            // (each link opens a tab of its own, within 10 s of real time: a link that does nothing fails the step.
            // CodeRabbit on PR 249)
            for (const t = Date.now(); opened.length === before && Date.now() - t < 10000;) await new Promise((r) => setTimeout(r, 250));
            if (opened.length === before) dead.push(l.text);
            // (the player comes back to the game's tab. Behind the new one the page draws nothing, and reads no controller)
            else await s.page.bringToFront();
          }
          await s.pass(1);
          const tabs = opened.map((p) => { try { return new URL(p.url()).host || p.url(); } catch { return p.url(); } });
          if (dead.length) throw new StepFailed(`${dead.length} of ${links.length} links opened no tab: ${dead.join('; ')}`, { links, tabHosts: tabs });
          return { links: links.length, newTabs: opened.length, hosts: [...new Set(links.map((l) => l.host))], tabHosts: tabs };
        } finally {
          s.context.off('page', onPage);
          for (const p of opened) await p.close().catch(() => {});
        }
      });

      await s.step('"Restart drive" keeps the money earned, the menu closes, the taxi drives', async () => {
        const v0 = await look(s);
        if (v0.menuOpen) { await input.close(s); await s.pass(.3); }
        // (money: a fare paid would take minutes; the race purse is the quick way, so the check is of what the code does)
        await s.quiet('moved', 15); // (the drive starts again at its first place)
        const a = await choose(s, input, 'restart', 2);
        const b = await look(s);
        // (the game's reset() closes the menu: one still open is a failure of the step, noted before the menu is
        // closed so the drive check can go on. CodeRabbit on PR 249)
        const bad = [];
        if (b.menuOpen) { bad.push(`the menu stayed open (focus on ${b.focus})`); await input.close(s); await s.pass(.3); }
        // (the money must stay as it was: the race before this step leaves the wallet at the lost stake, not 0, so a
        // wipe to 0 shows too. CodeRabbit on PR 249)
        if (Number.isFinite(v0.cents) && Number.isFinite(a.cents) && a.cents !== v0.cents) bad.push(`the money went from ${v0.cents} to ${a.cents} cents`);
        await s.page.keyboard.down('w');
        try { await s.pass(2); } finally { await s.page.keyboard.up('w'); }
        const c = await look(s);
        if (Math.abs(c.car.speed) < 2) bad.push(`W after it left the taxi at ${c.car.speed} m/s`);
        // (it stands before the next step: at the Marina it rolled on into the bay, and a car that is fished out closes the menu)
        await s.goal({ kind: 'brake' }); await s.until('the taxi to stand', (v) => Math.abs(v.car.speed) < .3, { sim: 20 }); await s.goal({ kind: 'idle' });
        if (bad.length) throw new StepFailed(`"Restart drive": ${bad.join('; ')}`, { v0, a, b, c });
        return { cents: [v0.cents, a.cents], menuAfter: b.menuOpen, moved: Math.hypot(a.car.x - v0.car.x, a.car.z - v0.car.z).toFixed(0), speed: c.car.speed };
      });

      await s.step('"Ride along" hands the wheel over, and "Take the wheel" takes it back', async () => {
        // (a rider who got in after "Restart drive" blocks "Ride along": cancelled first)
        const cancelled = await dropFare(s, input);
        const a = await choose(s, input, 'ride', 3);
        if (a.mode !== 'tour') throw new StepFailed(`"Ride along" left the mode at "${a.mode}"`, { a });
        const b = await choose(s, input, 'ride', 2);
        if (b.mode !== 'driver') throw new StepFailed(`"Take the wheel" left the mode at "${b.mode}"`, { b });
        await s.goal({ kind: 'brake' }); await s.until('the taxi to stand', (v) => Math.abs(v.car.speed) < .3, { sim: 20 }); await s.goal({ kind: 'idle' });
        return { mode: [a.mode, b.mode], cancelled };
      });

      await s.step('The menu\'s fare button books a rider, and again cancels it', async () => {
        // (the shift books its next rider by itself some seconds after a cancel, and the Ride along driver takes riders
        // too: so what a press must do comes from the fare at the press. One press that a booking met in the same
        // moment is let pass.)
        const booked = (v) => ['pickup', 'drop'].includes(v.fare), did = [];
        await s.quiet('fare-ended-unpaid', 200); // (the robot cancels its rides here on purpose)
        let closedBy = null, wrong = null, gotOut = 0;
        for (let n = 0; n < 7 && !(did.includes('booked') && did.includes('cancelled')); n++) {
          if (await riderOut(s, input)) gotOut++;
          // (a waving rider booked by the game closed the menu under the player: the press again)
          const v = await choose(s, input, 'fare').catch((e) => { if (e.detail?.closedBy === undefined || closedBy) throw e; closedBy = e.detail.closedBy; return null; });
          if (!v) continue;
          const had = booked(v.before), ok = had ? !booked(v) || v.trip !== v.before.trip : v.fare === 'pickup';
          if (!ok && wrong) throw new StepFailed(had ? 'The menu\'s fare button did not cancel the booking' : `The menu's fare button left the fare at "${v.fare}"`, { v, wrong });
          if (ok) did.push(had ? 'cancelled' : 'booked'); else wrong = v;
        }
        if (!did.includes('booked') || !did.includes('cancelled')) throw new StepFailed(`Seven presses of the menu's fare button: ${did.join(', ')}`, { wrong });
        await dropFare(s, input);
        return { did, menuClosedByBooking: closedBy, waitedForRiders: gotOut };
      });

      await s.step(`The menu closes with ${kind === 'keys' ? 'Esc' : 'B'} from deep in the list`, async () => {
        await input.open(s); await s.pass(.3);
        for (let n = 0; n < 8; n++) { await input.up(s); await s.pass(.2); }
        const a = await look(s);
        await input.close(s); await s.pass(.3);
        const b = await look(s);
        if (b.menuOpen) throw new StepFailed(`The menu stayed open with the focus on ${a.focus}`, { a, b });
        if (!b.alive) throw new StepFailed('The page left the game');
        return { focus: a.focus, menuOpenRetries: openRetries };
      });
    },
  };
  return scenario;
}

function startScenario(kind) {
  const input = kind === 'keys'
    ? { down: (s) => tapKey(s, 'ArrowDown'), right: (s) => tapKey(s, 'ArrowRight'), choose: (s) => tapKey(s, 'Enter'), back: (s) => tapKey(s, 'Escape') }
    : { down: (s) => s.tap(13, 6), right: (s) => s.tap(15, 6), choose: (s) => s.tap(0, 6), back: (s) => s.tap(1, 6) };
  const scenario = {
    id: `menu-start-${kind}`,
    title: `The start menu by ${kind === 'keys' ? 'the keyboard' : 'the pad'}: every item, Options, More, Back, a field turned, and the drive`,
    query: {},
    page: PAGE,
    minutes: 20,
    async run(s) {
      // (the start menu: real time between presses; a pad tap lasts a few of its frames)
      const wait = (ms = kind === 'pad' ? 700 : 250) => new Promise((r) => setTimeout(r, ms));
      const open = await s.step('Open the game', async () => { await s.boot(scenario.query); await mark(s); });
      if (!open.ok) return;
      await s.step(`The first choice has the focus once the loading photo is gone: ${kind === 'keys' ? 'Enter' : 'A'} starts at once`, async () => {
        const held = () => s.eval(() => document.getElementById('intro')?.contains(document.activeElement) && document.activeElement.id);
        let focus = await held();
        for (let n = 0; n < 12 && !focus; n++) { await wait(250); focus = await held(); }
        if (!focus) throw new StepFailed('Nothing in the start menu has the focus', await look(s));
        return { focus };
      });
      const focusOn = async (id, max = 30) => {
        // (the focus at each press goes into the failure, so a missed item shows where the focus went)
        const trail = [];
        for (let n = 0; n <= max; n++) { const v = await look(s); if (v.focus === id) return n; trail.push(v.focus); await input.down(s); await wait(); }
        throw new StepFailed(`The focus did not come to #${id} in ${max} presses`, { trail });
      };
      await s.step('The arrows go through every item of the front', async () => {
        const reach = await s.eval(() => [...document.querySelectorAll('#intro button, #intro select, #intro input, #intro summary, #intro a[href]')].filter((e) => !e.disabled && !e.closest('[hidden]') && e.getClientRects().length).map((e) => e.id || e.className || e.tagName));
        const seen = [];
        for (let n = 0; n < reach.length + 2; n++) { const v = await look(s); if (!v.alive) throw new StepFailed('The page left the game', { seen }); seen.push(v.focus); await input.down(s); await wait(); }
        const ids = await s.eval(() => [...document.querySelectorAll('#intro button, #intro select, #intro input')].filter((e) => !e.disabled && !e.closest('[hidden]') && e.getClientRects().length).map((e) => e.id).filter(Boolean));
        const missed = ids.filter((id) => !seen.includes(id));
        if (missed.length) throw new StepFailed(`The focus never reached: ${missed.join(', ')}`, { seen });
        return { items: reach.length, order: seen };
      });
      await s.step('With nothing in focus, as after a click on the picture, the arrow comes back to the menu', async () => {
        await s.eval(() => { document.activeElement?.blur?.(); });
        const seen = [(await look(s)).focus];
        // (a slow machine shows a press a moment later: up to two seconds for each)
        for (let n = 0; n < 2; n++) {
          await input.down(s);
          let now = seen.at(-1);
          for (const t0 = Date.now(); now === seen.at(-1) && Date.now() - t0 < 2000;) { await wait(); now = (await look(s)).focus; }
          seen.push(now);
        }
        if (!seen[1] || /^BODY/.test(seen[1]) || seen[2] === seen[1]) throw new StepFailed('The arrow does not come back to the menu', { seen });
        return { seen };
      });
      // (only the keyboard types; W, the space bar and the arrows start and drive the car outside the field)
      if (kind === 'keys') await s.step('Letters, the space bar and the left and right arrows stay in the name field, and nothing drives', async () => {
        if (!await s.eval(() => Boolean(document.getElementById('start-name')?.getClientRects().length))) return { field: 'not on this front' };
        await focusOn('start-name');
        await s.eval(() => document.getElementById('start-name').select());
        const now = () => s.eval(() => ({ value: document.getElementById('start-name').value, focus: document.activeElement?.id ?? null, mode: window.__waterfront.info().mode }));
        const seen = [];
        for (const key of ['w', 'a', ' ', 'ArrowLeft', 'd', 'ArrowRight', 's']) { await tapKey(s, key); await wait(60); seen.push((await now()).value); }
        await wait();
        const end = await now();
        // (nothing is left in the field: leaving it would keep the letters as the name)
        await s.eval(() => document.getElementById('start-name').select()); await tapKey(s, 'Backspace');
        if (end.value !== 'wad s' || end.focus !== 'start-name' || end.mode !== 'intro') throw new StepFailed(`The field holds "${end.value}", not "wad s", with the focus on ${end.focus} in ${end.mode}`, { seen });
        return { ...end, seen };
      });
      // (leaving the field keeps the name: until 2026-12-29 its button could take no focus just then, and the arrow led nowhere)
      if (kind === 'keys') await s.step('After a typed name the down arrow goes on to the next choice, and the name is kept', async () => {
        if (!await s.eval(() => Boolean(document.getElementById('start-name')?.getClientRects().length))) return { field: 'not on this front' };
        await focusOn('start-name');
        for (const key of ['R', 'o', 'b', 'o']) { await tapKey(s, key); await wait(60); }
        await input.down(s); await wait(600);
        const end = await s.eval(() => ({ focus: document.activeElement === document.body ? null : document.activeElement.id || document.activeElement.textContent.trim(), value: document.getElementById('start-name').value, note: document.querySelector('.mc-start-name .note').textContent, mode: window.__waterfront.info().mode }));
        if (!end.focus || end.focus === 'start-name' || !end.value.endsWith('Robo') || !/^\S.* · /.test(end.note) || end.mode !== 'intro') throw new StepFailed(`After the name the focus is on ${end.focus ?? 'nothing'} and the note says "${end.note}"`, end);
        return end;
      });
      await s.step('More opens its view, every item of it answers the arrows and round, Back closes it', async () => {
        const moreId = await s.eval(() => { const b = document.querySelector('.mc-more-btn'); b.id ||= 'mc-more-btn'; return b.id; });
        await focusOn(moreId);
        await input.choose(s); await wait(500);
        const a = await s.eval(() => ({ more: !document.querySelector('.mc-more').hidden, items: [...document.querySelectorAll('.mc-more button, .mc-more select')].filter((e) => e.getClientRects().length && !e.disabled).map((e) => e.id || e.textContent.trim().slice(0, 24)) }));
        // (More opens with Back in focus. The name and the trainer's row stand under it too. The leaderboard's row and the card of today's
        // shift kept the arrows for themselves until 2026-12-29)
        const at = () => s.eval(() => { const n = document.activeElement; const all = [...document.querySelectorAll('#intro button, #intro select, #intro input, #intro summary, #intro a[href]')]; return { n: all.indexOf(n), name: n === document.body ? 'nothing' : n.id || n.textContent.trim().slice(0, 24) }; });
        const walk = [await at()];
        for (let n = 0; n < 60; n++) { await input.down(s); await wait(kind === 'pad' ? undefined : 120); const v = await at(); if (v.n === walk[0].n) break; walk.push(v); }
        const names = walk.map((v) => v.name), stuck = walk.findIndex((v, i) => v.n < 0 || i && v.n === walk[i - 1].n);
        if (a.more && (stuck >= 0 || walk.length > 60)) throw new StepFailed(`In More the arrows stop at ${names[Math.max(0, stuck)]}`, { names: names.slice(0, 40) });
        const missed = a.items.filter((name) => !names.includes(name));
        if (missed.length) throw new StepFailed(`In More the focus never reached: ${missed.join(', ')}`, { names });
        await input.back(s); await wait(500);
        const b = await s.eval(() => ({ more: !document.querySelector('.mc-more').hidden, focus: document.activeElement?.className || document.activeElement?.id }));
        if (!a.more) throw new StepFailed('More did not open');
        if (b.more) throw new StepFailed(`${kind === 'keys' ? 'Esc' : 'B'} did not close More`);
        return { moreItems: a.items, walked: names, focusAfter: b.focus };
      });
      await s.step('Options opens the fields, and goes back', async () => {
        const has = await s.eval(() => Boolean(document.getElementById('start-options')?.getClientRects().length));
        if (!has) return { options: 'not shown on this front' };
        await focusOn('start-options');
        await input.choose(s); await wait(500);
        const a = await s.eval(() => ({ open: document.getElementById('intro').classList.contains('grid-options'), focus: document.activeElement?.id }));
        await input.back(s); await wait(500);
        const b = await s.eval(() => document.getElementById('intro').classList.contains('grid-options'));
        if (!a.open) throw new StepFailed('Options did not open');
        if (b) throw new StepFailed(`${kind === 'keys' ? 'Esc' : 'B'} did not close Options`);
        return { focusInOptions: a.focus };
      });
      // Graphics quality loads the page again by design: the renderer is made once at start
      // (waterfront/load-time/quality.js; the field's title says "the page reloads"). Its turn must come back
      // to the start menu with the new level kept.
      const turnQuality = async (id, a) => {
        const loaded = s.page.waitForEvent('domcontentloaded', { timeout: 120000 }).then(() => true, () => false);
        await input.right(s);
        if (!(await loaded)) throw new StepFailed(`A turn of #${id} did not load the page again, as its title says it does`);
        await rearm(s);
        await s.until('the start menu after the reload', (v) => v.ready && v.shown !== false && v.mode === 'intro', { sim: 600, wall: 300 });
        await mark(s);
        const b = await s.eval((i) => document.getElementById(i)?.value ?? null, id);
        const level = new URL(s.page.url()).searchParams.get('quality');
        if (b === a) throw new StepFailed(`After the reload #${id} still says "${a}"`);
        // (Auto may write the level it picks into the address, so only a manual level must match it)
        if (b !== 'auto' && b !== level) throw new StepFailed(`After the reload #${id} says "${b}", but the page loaded quality "${level}"`);
        return [a, b, 'the page loaded again'];
      };
      await s.step('Each field turns with the right arrow, the page stays', async () => {
        const out = {};
        for (const id of ['intro-location', 'cab-style', 'intro-weather-quality']) {
          const there = await s.eval((i) => Boolean(document.getElementById(i)?.getClientRects().length), id);
          if (!there) { out[id] = 'hidden'; continue; }
          await focusOn(id);
          const a = await s.eval((i) => document.getElementById(i).value, id);
          if (id === 'intro-weather-quality') { out[id] = await turnQuality(id, a); continue; }
          await input.right(s); await wait(400);
          const v = await look(s);
          if (!v.alive) throw new StepFailed(`A turn of #${id} took the page off the game`);
          const b = await s.eval((i) => document.getElementById(i).value, id);
          if (a === b) throw new StepFailed(`The right ${kind === 'keys' ? 'arrow' : 'd-pad'} on #${id} kept "${a}"`);
          out[id] = [a, b];
        }
        return out;
      });
      await s.step('The first choice drives at the start chosen', async () => {
        const where = await s.eval(() => document.getElementById('intro-location').value);
        const id = await s.eval(() => document.querySelector('#intro .mc-go')?.id);
        await focusOn(id);
        const url0 = s.page.url();
        await input.choose(s);
        // (a start other than the page's own loads the page again: the bot is set up again on the new page)
        await wait(2500);
        if (s.page.url() !== url0) await rearm(s);
        await s.until('the drive (after the page loads the start)', (v) => v.ready && v.mode === 'driver', { sim: 60, wall: 300 });
        const url = new URL(s.page.url());
        return { chosen: where, view: url.searchParams.get('view'), pressed: id };
      });
    },
  };
  return scenario;
}

export const scenarios = [pauseScenario('keys'), pauseScenario('pad'), startScenario('keys'), startScenario('pad')];
