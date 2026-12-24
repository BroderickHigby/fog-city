// The Presidio run (waterfront/sticky/presidio-run.mjs), the owner's ten-minute loop played end to end
// (2026-12-24): the start menu at the Ferry Building, the opening race along the waterfront to Marina
// Blvd, the pickup in its circle, the drive through the Marina Gate and past Crissy Field to Fort Point
// before the clock runs out, the results card with the loop time, the stars and the best loop, then
// "Race again" back to the grid. A picture at each stop of the loop.
//
// The owner's release gate is the whole loop with each input a player has (iPhone and Mac: touch, an Xbox
// pad, a keyboard), so the loop is played once for each, and each one also works the menu and the results
// card with that input only (no click of the page):
//  presidio-run: the pad (the bot's own player): A on the start menu and on the results card.
//  keys-presidio-run: the keyboard only (keys.page.js): the start key of the seed, W A S D or the arrows,
//    and Enter on the results card (a real key press: a page-made Enter does not press a button).
//  touch-presidio-run-<phone-landscape | phone-portrait>: an iPhone by touch (touch.mjs): a tap on Start
//    race, auto gas and the left stick, a tap on "Race again", and the thumb rules at each stop.
import { StepFailed } from '../session.mjs';
import { KEYS_PAGE, keyOf, keysOn, press } from './keys.mjs';
import { DEVICES } from '../touch-core.mjs';
import { touchDevice, openByTouch, withHands } from './touch.mjs';

const CARD = '.sticky-card[data-kind="sticky-run-card"]';
const card = () => {
  const c = document.querySelector('.sticky-card[data-kind="sticky-run-card"]');
  if (!c) return null;
  const a = document.activeElement;
  return { text: c.innerText, rows: [...c.querySelectorAll('li')].map((li) => li.innerText.replace(/\s+/g, ' ')), stars: c.querySelectorAll('.stars span:not(.off)').length,
    // (what a key or a pad button acts on: "Race again" has the focus when the card comes up)
    focus: a === document.body ? 'body' : a?.matches?.('button.go') ? 'Race again' : (a?.id || a?.textContent?.trim()?.slice(0, 30) || a?.tagName || null) };
};
const focused = () => { const a = document.activeElement; return a === document.body ? 'body' : (a?.id || a?.textContent?.trim()?.slice(0, 30) || a?.tagName || null); };

const DAMAGE_PAGE = new URL('./damage.page.js', import.meta.url);

/** The ways a player gives the game input. Each: how it opens the game, starts the race and races again. */
const PAD = {
  // (the field a player has on a Mac: 24 cars; on a phone 20. The other race bots race eight, session.mjs)
  id: 'presidio-run', label: 'pad', query: { opening: '1', raceCars: '24' },
  async open(s, query) { return s.boot(query); },
  startLabel: 'A on the start menu',
  async start(s) {
    const was = await s.eval(focused);
    // (A presses the focused button of the start menu, menu-clean/index.js; "Start race" has the focus)
    await s.tap(0, 8);
    await s.until('the race to leave the menu', (v) => v.mode === 'driver' && v.race.phase !== 'idle', { sim: 20, wall: 90 })
      .catch((error) => { throw new StepFailed(`The pad's A on the start menu did not start the race (the focus was on "${was}"): ${error.message}`); });
    await s.goal({ kind: 'race', launch: true });
    return { focus: was };
  },
  againLabel: 'A on the results card',
  async again(s) { await s.tap(0, 8); },
};
const KEYS = {
  id: 'keys-presidio-run', label: 'keyboard', query: { opening: '1', raceCars: '24' }, page: KEYS_PAGE,
  async open(s, query) { return s.boot(query); },
  startLabel: 'the start key',
  async start(s, { seed }) {
    const key = keyOf(seed);
    await keysOn(s, key === 'ArrowUp' ? 'arrows' : 'wasd');
    const sent = await press(s, key);
    await s.until('the race to leave the menu', (v) => v.mode === 'driver' && v.race.phase !== 'idle', { sim: 20, wall: 90 })
      .catch((error) => { throw new StepFailed(`${key === ' ' ? 'Space' : key} on the start menu did not start the race (sent to "${sent.target}"): ${error.message}`); });
    await s.goal({ kind: 'race', launch: true });
    return { key: key === ' ' ? 'Space' : key, sentTo: sent.target };
  },
  againLabel: 'Enter on the results card',
  // (a real key from the browser's input, not a page-made event: only a real Enter presses the focused button)
  async again(s) { await s.page.keyboard.press('Enter'); },
};
const touch = (name) => ({
  id: 'touch-presidio-run-' + name, label: DEVICES[name].label, query: { opening: '1', raceCars: '20' }, ...touchDevice(name), touch: true,
  async open(s, query) { return (await openByTouch(s, name, query)).v; },
  startLabel: 'a tap on Start race',
  async start(s) {
    await s.hands.tap('#sticky-intro-race');
    await s.until('the race to leave the menu', (v) => v.mode === 'driver' && v.race.phase !== 'idle', { sim: 20, wall: 90 });
    // (no thumb on the screen: the race's auto gas starts the taxi at the green light)
    return {};
  },
  againLabel: 'a tap on Race again',
  async again(s) { await s.hands.tap(CARD + ' button.go'); },
});

/** The loop with one input. */
function presidioRun(input) {
  const body = async (s, { seed = 1 } = {}) => {
    const t0 = s.simNow();
    const look = async (where) => (input.touch ? (await s.hands.look(where)).length : null);
    const start = await s.step('Open the game at the Ferry Building', async () => {
      const v = await input.open(s, input.query);
      if (v.mode !== 'intro') throw new StepFailed(`The game opened in "${v.mode}", not on its start menu`);
      await s.picture('menu');
      return { bootSeconds: s.bootSeconds, layoutProblems: await look('start menu') };
    });
    if (!start.ok) return;

    const grid = await s.step(`Start the race (${input.startLabel}) and wait for green`, async () => {
      const how = await input.start(s, { seed });
      const v = s.last;
      if (v.race.course !== 'opening') throw new StepFailed(`The race is on course "${v.race.course}", not the opening course`);
      await s.picture('grid');
      const problems = await look('race grid');
      const go = await s.until('the green light', (v) => v.race.phase === 'racing', { sim: 90, wall: 300 });
      if (input.touch) {
        await s.until('the taxi to go on auto gas', (v) => v.car.speed > 3, { sim: 6, fail: (v) => (v.race.phase !== 'racing' ? `the race is "${v.race.phase}"` : null) })
          .catch((error) => { throw new StepFailed('Auto gas did not start: with no thumb on the screen the taxi stands after the green light (' + error.message + ')'); });
      }
      return { ...how, greenAfter: +go.t.toFixed(1), layoutProblems: problems };
    });
    if (!grid.ok) return;

    // (a picture 30 s into the race and 30 s into the fare: what the screen shows while the player drives. The
    // drive goes on while it is taken; the picture holds the game for its frame)
    let snap = null;
    const midway = (name) => { if (!snap) snap = s.picture(name).catch(() => null); };
    const race = await s.step('Race to Marina Boulevard', async () => {
      const v = await s.drive('the finish line', { kind: 'race' }, (v) => !['racing', 'countdown', 'grid'].includes(v.race.phase),
        { sim: 900, progress: (v) => v.race.s, stall: 75, fail: (v) => { if (v.race.phase === 'racing' && v.race.seconds >= 30) midway('race-30s'); return null; } });
      await snap;
      const end = await s.until('the race to end', (v) => v.race.phase === 'idle' && v.race.result, { sim: 30 });
      return { seconds: +v.race.seconds.toFixed(1), place: end.race.result.position, of: end.race.result.order.length, respawns: end.race.respawns };
    });
    if (!race.ok) return;

    const booked = await s.step('The Fort Point fare is booked', async () => {
      const v = await s.until('the pickup', (v) => v.fare.phase === 'pickup' && v.fare.target, { sim: 15 });
      const b = v.fare.booking;
      if (!/marina/i.test(b.pickup) || !/marine dr/i.test(b.drop)) throw new StepFailed(`The fare goes from "${b.pickup}" to "${b.drop}", not Marina Blvd to Marine Dr`);
      return { pickup: b.pickup, drop: b.drop, quote: v.fare.quote, routeMetres: Math.round(v.route.length), layoutProblems: await look('fare to pickup') };
    });
    if (!booked.ok) return;
    if (!s.last.hasRouteAt) { await s.step('Drive the fare', async () => { throw new StepFailed('This build has no route hook for the bot (window.__waterfront.routeAt): the fare was not driven'); }); return; }

    const pickup = await s.step('Pull up in the pickup circle', async () => {
      const target = s.last.fare.target;
      const v = await s.drive('the rider to get in', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } },
        (v) => v.fare.phase === 'drop', { sim: 240, progress: (v) => (v.fare.phase === 'pickup' && Math.abs(v.car.speed) < .7 && v.fare.passenger ? 1e9 : v.route.s), stall: 60,
          fail: (v) => (v.onFoot ? 'the driver got out of the taxi' : v.fare.phase !== 'pickup' && v.fare.phase !== 'drop' ? `the fare is "${v.fare.phase}"` : null) });
      await s.picture('boarded');
      return { boardedAt: +v.t.toFixed(1), clock: Math.round(v.fare.left) };
    });
    if (!pickup.ok) return;

    const drop = await s.step('Drive through the Presidio to Fort Point', async () => {
      const target = s.last.fare.target;
      let looked = false;
      const t1 = s.last.t;
      snap = null;
      const v = await s.drive('the drop-off', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } },
        (v) => v.fare.phase === 'complete', { sim: 900, progress: (v) => v.route.s, stall: 90,
          fail: (v) => {
            if (v.t >= t1 + 30) midway('fare-30s');
            if (input.touch && !looked && v.route.s > 1500) { looked = true; s.hands.look('fare with rider').catch(() => {}); }
            return v.onFoot ? 'the driver got out of the taxi' : v.fare.phase !== 'drop' && v.fare.phase !== 'complete' ? `the fare is "${v.fare.phase}"` : null;
          } });
      await snap;
      await s.picture('fort-point');
      // (damage that takes the whole fare makes the rider get out where the cab is, and the fare is "complete" there)
      const short = Math.round(Math.hypot(v.car.x - target.x, v.car.z - target.z));
      if (short > 60) throw new StepFailed(`The rider got out ${short} m before Fort Point: damage took the whole fare`, { at: [Math.round(v.car.x), Math.round(v.car.z)], receipt: v.receipt ?? null });
      return { metres: Math.round(v.route.s), secondsLeft: v.fare.left === null ? null : Math.round(v.fare.left), damage: v.receipt?.damage ?? null };
    });
    if (!drop.ok) return;

    const result = await s.step('The results card', async () => {
      await s.goal({ kind: 'idle' });
      let c = null;
      for (let i = 0; i < 60 && !(c = await s.eval(card)); i++) { const t = s.last.t; await s.until('a second of game time', (v) => v.t > t + 1, { sim: 5 }); }
      if (!c) throw new StepFailed('No results card within 60 s of the drop-off');
      await s.picture('results');
      const problems = await look('results card');
      // (the card since the clean phone screen, PR 338 eefb2c7: the loop time on top, then a row each for the race
      // place, the fare and the best loop)
      if (!/\d+:\d\d\.\d/.test(c.text)) throw new StepFailed('The card shows no loop time', c);
      const rowsWanted = [['race place', /^Race\b.*\d+(st|nd|rd|th) of \d+/i], ['fare', /^Fare\b.*\$\d/i], ['best loop', /^Best\b.*\d+:\d\d/i]];
      const missing = rowsWanted.filter(([, re]) => !c.rows.some((r) => re.test(r))).map(([name]) => name);
      if (missing.length) throw new StepFailed(`The card has no row for the ${missing.join(' or the ')}`, c);
      return { stars: c.stars, rows: c.rows, focus: c.focus, loopGameSeconds: Math.round(s.simNow() - t0), layoutProblems: problems };
    });
    if (!result.ok) return;

    await s.step(`Race again (${input.againLabel})`, async () => {
      const before = await s.eval(card);
      // (Race again puts the taxi back on the grid at the Ferry Building: a move the game makes, not a fault)
      await s.quiet('moved', 15);
      const tapMs = await s.eval(() => performance.now());
      await input.again(s);
      const tapAt = s.last.t;
      // (the screen just after the tap: the card gone, "Back to the Ferry Building…" until the race is on the grid)
      await s.picture('race-again');
      const v = await s.until('the grid again', (v) => v.race.phase === 'grid' || v.race.phase === 'countdown' || v.race.phase === 'racing', { sim: 30, wall: 120 })
        .catch((error) => { throw new StepFailed(`${input.againLabel[0].toUpperCase() + input.againLabel.slice(1)} did not start the race again (the focus was on "${before?.focus}"): ${error.message}`, { focus: before?.focus }); });
      if (v.race.course !== 'opening') throw new StepFailed(`Race again set the "${v.race.course}" course`);
      if (await s.eval(card)) throw new StepFailed('The results card stays up over the grid');
      // Then the dark screen while the streets round the grid are built (race/index.js worldWait: "Getting the grid
      // ready…" after half a second, at most 12 s), the fade in and the countdown. A picture in the dark and one of the
      // grid once the countdown runs; the thumb rules on the grid as the player sees it.
      const gridAt = v.t;
      const fadeNow = () => { const f = document.getElementById('race-fade'); return f ? { opacity: Number(f.style.opacity || 0), text: f.textContent.trim() } : null; };
      await s.until('a second and a half on the grid', (w) => w.t > gridAt + 1.5 || w.race.phase !== 'grid', { sim: 10, wall: 60 });
      const dark = s.last.race.phase === 'grid' ? await s.eval(fadeNow) : null;
      if (dark?.opacity > 0.5) await s.picture('grid-wait');
      const w = await s.until('the countdown again', (w) => w.race.phase === 'countdown' || w.race.phase === 'racing', { sim: 30, wall: 150 })
        .catch((error) => { throw new StepFailed(`The race stayed on the grid after Race again: ${error.message}`, { dark }); });
      // (what the grid waited for, air-perf/ready.js: 'city', 'districts' (only with the bots' ?readyHold=1) or the
      // drawing's own reason, each with the real seconds after the press when it began)
      const waits = await s.eval((since) => (window.__airPerf?.info?.()?.ready?.log ?? []).filter(([ms]) => ms >= since).map(([ms, why]) => [+((ms - since) / 1000).toFixed(1), why]), tapMs);
      await s.picture('grid-again');
      return { phase: w.race.phase, at: [Math.round(v.car.x), Math.round(v.car.z)], tapToGrid: +(gridAt - tapAt).toFixed(1), gridToCountdown: +(w.t - gridAt).toFixed(1),
        dark, waits, layoutProblems: await look('grid again') };
    });
  };
  return {
    id: input.id,
    title: `The Presidio run by ${input.label}: opening race, Marina pickup, Fort Point drop-off, results card, race again`,
    query: input.query,
    minutes: 40,
    // (the damage watch, damage.page.js, notes each hit the fare meter charges: what, where, how much)
    page: [input.page ?? [], DAMAGE_PAGE].flat(),
    ...(input.viewport ? { viewport: input.viewport, context: input.context } : {}),
    run: withHits(input.touch ? withHands(body) : body),
  };
}

/** The last step: every hit the fare meter charged, with its place, so a fare below its quote shows where it went. */
function withHits(run) {
  return async (s, o) => {
    try { await run(s, o); }
    finally {
      await s.step('Hits the fare meter charged', async () => {
        const log = await s.eval(() => window.__pt.damageLog?.() ?? null);
        if (!log) return { error: 'no damage watch in the page' };
        const charged = log.hits.filter((h) => h.charged);
        return { charged: charged.length, cents: charged.reduce((sum, h) => sum + h.charge, 0), fares: log.fares,
          hits: charged.map((h) => ({ what: h.what, at: [Math.round(h.x), Math.round(h.z)], street: h.street, mph: Math.round((h.speedBefore ?? h.speed) * 2.237), cents: h.charge })) };
      });
    }
  };
}

export const scenarios = [PAD, KEYS, touch('phone-landscape'), touch('phone-portrait')].map(presidioRun);
