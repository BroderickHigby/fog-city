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
//  <id>-crash (pad, keyboard, iPhone landscape): the same until the rider is in the cab, then the taxi hits
//    a wall until damage has taken the whole fare: the rider gets out, no loop counts, and the
//    input that the notice names (View, T, a tap on Race) starts the loop again.
//  touch-presidio-run-phone-landscape-twice: after "Race again" the whole loop once more, with the Fort Point
//    fare again and a second results card, which keeps the better loop of the two.
import { START_RACE, StepFailed } from '../session.mjs';
import { putAtSpeed } from './car-numbers.mjs';
import { KEYS_PAGE, keyOf, keysOn, press } from './keys.mjs';
import { atWall } from './wall-crash.mjs';
import { HAND } from '../bot-core.mjs';
import { DEVICES } from '../touch-core.mjs';
import { touchDevice, openByTouch, withHands } from './touch.mjs';
import { CONTROLS, STEPS } from '../../../../../waterfront/sticky/coach.mjs';
import { startBoard } from '../../../../../server/leaderboard/test/helpers.mjs';

const CARD = '.sticky-card[data-kind="sticky-run-card"]';
const card = () => {
  const c = document.querySelector('.sticky-card[data-kind="sticky-run-card"]');
  if (!c) return null;
  const a = document.activeElement;
  return { text: c.innerText, rows: [...c.querySelectorAll('li')].map((li) => li.innerText.replace(/\s+/g, ' ')), stars: c.querySelectorAll('.stars span:not(.off)').length,
    // (what a key or a pad button acts on: the story's next mission has the focus when the card comes up, without one "Race again")
    focus: a === document.body ? 'body' : (a?.id || a?.textContent?.trim()?.slice(0, 30) || a?.tagName || null) };
};
const focused = () => { const a = document.activeElement; return a === document.body ? 'body' : (a?.id || a?.textContent?.trim()?.slice(0, 30) || a?.tagName || null); };

/** The loop as the page has it: the notice at the top and what lies on it, any card, the run's phase and this device's saved best (RUN.key). */
const loopNow = () => ({
  note: document.querySelector('#sticky-finish-note')?.innerText.replace(/\s+/g, ' ').trim() ?? null,
  // (a radio line or a second notice in the same place: neither can be read)
  over: (window.__pt.boxesOn?.('sticky-finish-note') ?? []).filter((b) => b.share >= .05),
  card: document.querySelector('.sticky-card')?.dataset.kind ?? null,
  phase: window.__sticky?.run?.().phase ?? null,
  saved: localStorage.getItem('fogcity.presidioRun.v1'),
});

/** The first time in a text of the card ("8:20.4"), in seconds. */
const secondsOf = (text) => { const m = /(\d+):(\d\d\.\d)/.exec(text ?? ''); return m ? +(Number(m[1]) * 60 + Number(m[2])).toFixed(1) : NaN; };

/** What lies on the start menu's button: null when a player can press it (the loading photo is gone, no other panel is over it). */
const overStart = (sel) => {
  const button = [...document.querySelectorAll(sel)].find((b) => b.getBoundingClientRect().width), r = button?.getBoundingClientRect();
  if (!r?.width) return 'the button is not on the screen';
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return button.contains(top) ? null : (top?.id || top?.className || top?.tagName || 'nothing');
};

/** The five lines of the short tutorial for one input, in the order a player meets them on the first loop (coach.mjs). */
const tutorial = (device) => STEPS.map((step) => step.text(CONTROLS[device]));

/** The notice of a fare that damage ended before Fort Point (sticky/index.js). */
const GOT_OUT = /your rider got out/i;

const DAMAGE_PAGE = new URL('./damage.page.js', import.meta.url), ROAD_PAGE = new URL('./road.page.js', import.meta.url);
/** The size of the page on a Mac laptop (the other bots use a small window: here the pictures and the road watch must
 * show what a player at a Mac sees, and a page under 500 px high gets the phone's screen). */
const MAC = { width: 1280, height: 720 };

/** Moves the focus of the results card to "Race again" with `step`, as a player does: since the story (issue 573) its next mission is the first button. */
async function toAgain(s, step) {
  const there = (at) => /^race again$/i.test(at ?? '');
  let at = await s.eval(focused);
  for (let i = 0; i < 4 && !there(at); i++) {
    const was = at;
    await step();
    // (the press counts from the page's next frame on: one more before that frame goes a button too far)
    for (let n = 0; n < 20 && (at = await s.eval(focused)) === was; n++) await s.pass(.1);
  }
  // (look once more: a press that came late can have gone a button too far)
  at = await s.eval(focused);
  if (!there(at)) throw new StepFailed(`The focus of the results card did not come to "Race again", it is on "${at}"`);
}
/** The ways a player gives the game input. Each: how it opens the game, starts the race and races again. */
const PAD = {
  // (the field a player has on a Mac: 24 cars; on a phone 20. The other race bots race eight, session.mjs)
  id: 'presidio-run', task: '#411', label: 'pad', device: 'pad', query: { opening: '1', raceCars: '24' }, viewport: MAC,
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
  async again(s) { await toAgain(s, () => s.press(HAND.gunAway)); await s.press(HAND.choose); }, // (D-pad down)
  // (the pad's View button is the game's Start race button)
  noteLabel: 'View on the pad',
  async noteAgain(s) { await s.tap(8, 40); }, // (View is read once a drawn frame, not once a sim step: hold it for several frames)
};
const KEYS = {
  id: 'keys-presidio-run', task: '#411', label: 'keyboard', device: 'keys', query: { opening: '1', raceCars: '24' }, page: KEYS_PAGE, viewport: MAC,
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
  async again(s) { await toAgain(s, () => s.page.keyboard.press('Tab')); await s.page.keyboard.press('Enter'); },
  noteLabel: 'T',
  async noteAgain(s) { await press(s, 't'); },
};
const touch = (name) => ({
  id: 'touch-presidio-run-' + name, task: '#411', label: DEVICES[name].label, device: 'touch', query: { opening: '1', raceCars: '20' }, ...touchDevice(name), touch: true,
  async open(s, query) { return (await openByTouch(s, name, query)).v; },
  startLabel: 'a tap on Start race',
  async start(s) {
    await s.hands.tap(START_RACE);
    await s.until('the race to leave the menu', (v) => v.mode === 'driver' && v.race.phase !== 'idle', { sim: 20, wall: 90 });
    // (no thumb on the screen: the race's auto gas starts the taxi at the green light)
    return {};
  },
  againLabel: 'a tap on Race again',
  async again(s) { await s.hands.tap(CARD + ' .choices button', { text: 'Race again' }); },
  noteLabel: 'a tap on Race',
  async noteAgain(s) { await s.hands.tap('#race-start'); },
});

/** A wall, hit again and again at 36 mph, until damage has taken the whole fare and the rider gets out. (A bump into a car costs only the tip, issue 585.) */
async function crashFare(s) {
  await s.goal({ kind: 'idle' });
  await s.quiet('fare-paid-nothing', 120); // (a fare that pays nothing is what this test makes)
  for (let hit = 0; hit < 20; hit++) {
    await s.quiet('moved', hit ? 3 : 30);
    // (the first time from the pickup, a mile away: the loading photo comes, and the car is put there once more after it)
    await putAtSpeed(s, () => s.eval((p) => window.__waterfront.placeCar(p.x, p.z, p.heading, 16), atWall(9)));
    const t = s.last.t;
    const v = await s.until('a hit', (v) => v.t > t + 1.2 || v.fare.phase === 'complete', { sim: 5 });
    if (v.fare.phase === 'complete') return v;
  }
  throw new StepFailed('Twenty hits on a wall did not take the whole fare');
}

/**
 * The loop with the game's own leaderboard server on this machine, alone for this play (a play never reaches a hosted
 * service). Its clock is the page's: the server refuses a time that is longer than the time it has seen go by, and a
 * robot's page does not keep the speed of a real clock.
 */
export const withBoard = (run) => async (s, o) => {
  const board = await startBoard(), t0 = board.clock.t;
  // (whole milliseconds, like a server's own clock: it refuses a run token with a part of one)
  let ahead = 0;
  Object.defineProperty(board.clock, 't', { get: () => t0 + Math.round(s.last?.clock?.virtualMs ?? 0) + ahead });
  // (the robot's last look at the page can be some seconds old when the loop ends, and the page runs quicker than a real clock: the server refused the
  // time, and the card showed no place, seen on GitHub's machines on 2026-12-30. So once a loop has begun its clock stands half a minute further on)
  s.board = Object.assign(board, { loopBegan() { ahead += 30_000; } });
  try { return await run(s, o); } finally { await board.close(); }
};

/**
 * The loop with one input. `crash`: once the rider is in the cab, crash until the fare is gone (crashFare).
 * `twice`: after "Race again" the whole loop once more, to its second results card.
 */
function presidioRun(input, { crash = false, twice = false } = {}) {
  const body = async (s, { seed = 1 } = {}) => {
    const t0 = s.simNow();
    const look = async (where) => (input.touch ? (await s.hands.look(where)).length : null);
    let savedBefore = null;
    const loops = []; // the loop times of this player's results cards, in seconds
    const start = await s.step('Open the game at the Ferry Building', async () => {
      const v = await input.open(s, { ...input.query, board: '1', boardUrl: s.board.base });
      if (v.mode !== 'intro') throw new StepFailed(`The game opened in "${v.mode}", not on its start menu`);
      await s.picture('menu');
      const over = await s.eval(overStart, START_RACE);
      if (over) throw new StepFailed(`The start menu is up, but a player cannot press "Start race": ${over}`);
      savedBefore = (await s.eval(loopNow)).saved;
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
    // (a picture can take the focus from the page for a moment, and the game then lets go of a held key: not a fault)
    const midway = (name) => { if (!snap) snap = s.quiet('key-lost', 3).then(() => s.picture(name)).catch(() => null); };
    /** Green light to Fort Point. Returns 'there', the facts of a rider who got out on the way, or null (a step failed). */
    const drive = async ({ n = '', at = '', last = false } = {}) => {
      snap = null;
      const race = await s.step('Race to Marina Boulevard' + at, async () => {
        const v = await s.drive('the finish line', { kind: 'race' }, (v) => !['racing', 'countdown', 'grid'].includes(v.race.phase),
          { sim: 900, progress: (v) => v.race.s, stall: 75, fail: (v) => { if (v.race.phase === 'racing' && v.race.seconds >= 30) midway('race-30s' + n); return null; } });
        await snap;
        const end = await s.until('the race to end', (v) => v.race.phase === 'idle' && v.race.result, { sim: 30 });
        // (the tutorial's first line on the first loop: how to steer, 2 s after the green light)
        const [steer] = await s.eval(() => window.__pt.coachLog());
        if (!n && (steer?.text !== tutorial(input.device)[0] || steer.after > 6)) throw new StepFailed(`The tutorial's first line should be "${tutorial(input.device)[0]}" 2 s after the green light, not ${steer ? `"${steer.text}" after ${steer.after} s` : 'missing'}`);
        // (rivals: the seconds behind a rival that the bot could not pass, and its speed there)
        return { seconds: +v.race.seconds.toFixed(1), place: end.race.result.position, of: end.race.result.order.length, respawns: end.race.respawns, rivals: await s.eval(() => window.__pt.rivalLog?.() ?? null) };
      });
      // (PT_LOOP_UNTIL=race: the race alone, for a change of the field's pace)
      if (!race.ok || process.env.PT_LOOP_UNTIL === 'race') return null;

      s.board.loopBegan();
      const booked = await s.step('The Fort Point fare is booked' + at, async () => {
        const v = await s.until('the pickup', (v) => v.fare.phase === 'pickup' && v.fare.target, { sim: 15 });
        const b = v.fare.booking;
        if (!/marina/i.test(b.pickup) || !/marine dr/i.test(b.drop)) throw new StepFailed(`The fare goes from "${b.pickup}" to "${b.drop}", not Marina Blvd to Marine Dr`);
        // (the notice of the race's result, over the road to the pickup)
        await s.picture('finish' + n);
        return { pickup: b.pickup, drop: b.drop, quote: v.fare.quote, routeMetres: Math.round(v.route.length), layoutProblems: await look('fare to pickup') };
      });
      if (!booked.ok) return null;
      if (!s.last.hasRouteAt) { await s.step('Drive the fare', async () => { throw new StepFailed('This build has no route hook for the bot (window.__waterfront.routeAt): the fare was not driven'); }); return null; }

      const pickup = await s.step('Pull up in the pickup circle' + at, async () => {
        const target = s.last.fare.target;
        snap = null;
        const v = await s.drive('the rider to get in', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } },
          (v) => v.fare.phase === 'drop', { sim: 240, progress: (v) => (v.fare.phase === 'pickup' && Math.abs(v.car.speed) < .7 && v.fare.passenger ? 1e9 : v.route.s), stall: 60,
            fail: (v) => {
              if (v.fare.passenger === 'boarding') midway('boarding' + n);
              return v.onFoot ? 'the driver got out of the taxi' : v.fare.phase !== 'pickup' && v.fare.phase !== 'drop' ? `the fare is "${v.fare.phase}"` : null;
            } });
        await snap;
        await s.picture('boarded' + n);
        return { boardedAt: +v.t.toFixed(1), clock: Math.round(v.fare.left) };
      });
      if (!pickup.ok) return null;

      const drop = await s.step('Drive through the Presidio to Fort Point' + at, async () => {
        const target = s.last.fare.target;
        let looked = false;
        const t1 = s.last.t;
        snap = null;
        const v = crash ? await crashFare(s) : await s.drive('the drop-off', { kind: 'route', stop: { x: target.x, z: target.z, heading: target.heading, s: target.s } },
          (v) => v.fare.phase === 'complete', { sim: 900, progress: (v) => v.route.s, stall: 90,
            fail: (v) => {
              if (v.t >= t1 + 30) midway('fare-30s' + n);
              if (input.touch && !looked && v.route.s > 1500) { looked = true; s.hands.look('fare with rider').catch(() => {}); }
              return v.onFoot ? 'the driver got out of the taxi' : v.fare.phase !== 'drop' && v.fare.phase !== 'complete' ? `the fare is "${v.fare.phase}"` : null;
            } });
        await snap;
        await s.picture('fort-point' + n);
        // (damage that takes the whole fare makes the rider get out where the cab is, and the fare is "complete" there)
        const short = Math.round(Math.hypot(v.car.x - target.x, v.car.z - target.z));
        if (short > 60) {
          const out = { riderGotOut: true, metresShort: short, at: [Math.round(v.car.x), Math.round(v.car.z)], damage: v.receipt?.damage ?? null };
          if (last) throw new StepFailed(`The rider got out ${short} m before Fort Point again: damage took the whole fare in both loops`, out);
          return out;
        }
        return { metres: Math.round(v.route.s), secondsLeft: v.fare.left === null ? null : Math.round(v.fare.left), damage: v.receipt?.damage ?? null };
      });
      if (!drop.ok) return null;
      return drop.result.riderGotOut ? drop.result : 'there';
    };
    let end = await drive();
    if (end && end !== 'there') {
      // The rider got out: the loop has no result. A player reads the notice and races again as it says.
      if (!(await riderGotOut(s, input, end, savedBefore)) || crash) return;
      end = await drive({ n: '-2', at: ' (second loop)', last: true });
    }
    if (end !== 'there') return;

    const results = ({ n = '', at = '', since = t0 } = {}) => s.step('The results card' + at, async () => {
      await s.goal({ kind: 'idle' });
      let c = null, out = false;
      for (let i = 0; i < 60 && !(c = await s.eval(card)); i++) {
        if (!out && ['exiting', 'alighting', 'walking-off'].includes(s.last.fare.passenger)) { out = true; await s.picture('getting-out' + n); }
        const t = s.last.t;
        await s.until('a second of game time', (v) => v.t > t + 1, { sim: 5 });
      }
      if (!c) throw new StepFailed('No results card within 60 s of the drop-off');
      await s.picture('results' + n);
      const problems = await look('results card');
      // (the card since the clean phone screen, PR 338 eefb2c7: the loop time on top, then a row each for the race
      // place, the fare and the best loop)
      if (!/\d+:\d\d\.\d/.test(c.text)) throw new StepFailed('The card shows no loop time', c);
      const rowsWanted = [['race place', /^Race\b.*\d+(st|nd|rd|th) of \d+/i], ['fare', /^Fare\b.*\$\d/i], ['best loop', /^Best\b.*\d+:\d\d/i]];
      const missing = rowsWanted.filter(([, re]) => !c.rows.some((r) => re.test(r))).map(([name]) => name);
      if (missing.length) throw new StepFailed(`The card has no row for the ${missing.join(' or the ')}`, c);
      // (a second loop keeps the best one: the row shows the quickest of all)
      loops.push(secondsOf(c.text));
      const best = secondsOf(c.rows.find((r) => /^Best\b/i.test(r)));
      if (best !== Math.min(...loops)) throw new StepFailed(`The card says that the best loop took ${best} s, after loops of ${loops.join(' and ')} s`, c);
      // (the loop's time goes to the leaderboard, and its place there comes into the row of the best loop)
      const online = () => /#(\d+) online/.exec(c?.rows.join(' ') ?? '')?.[1] ?? null;
      for (let i = 0; i < 20 && !online(); i++) { await s.pass(.5); c = await s.eval(card) ?? c; }
      const top = (await s.board.req('GET', '/courses/presidio-run/top')).data;
      if (online() !== '1') throw new StepFailed(`The card shows ${online() ? 'place #' + online() : 'no place'} on the leaderboard, on a server where this is the only player`, { rows: c.rows, top, refused: s.board.logged });
      return { stars: c.stars, rows: c.rows, top, focus: c.focus, loopGameSeconds: Math.round(s.simNow() - since), cents: s.last.earnings.cents, layoutProblems: problems };
    });
    if (!(await results()).ok) return;

    await s.step("The tutorial's lines on the first loop", async () => {
      const lines = await s.eval(() => window.__pt.coachLog()), wanted = tutorial(input.device);
      if (lines.map((l) => l.text).join('\n') !== wanted.join('\n')) throw new StepFailed(`The tutorial showed ${JSON.stringify(lines.map((l) => l.text))}, not ${JSON.stringify(wanted)}`, { lines });
      return { lines: lines.map((l) => `${l.text} (${l.stage}, after ${l.after} s, for ${l.seconds} s)`) };
    });

    const again = await s.step(`Race again (${input.againLabel})`, async () => {
      const before = await s.eval(card);
      // (Race again puts the taxi back on the grid at the Ferry Building: a move the game makes, not a fault)
      await s.quiet('moved', 15);
      const tapMs = await s.eval(() => performance.now());
      await input.again(s);
      const tapAt = s.last.t;
      // (the screen just after the tap: the card gone, "Back to the Ferry Building…" until the race is on the grid)
      await s.picture('race-again');
      const v = await s.until('the grid again', (v) => v.race.phase === 'grid' || v.race.phase === 'countdown' || v.race.phase === 'racing', { sim: 30, wall: 120 })
        .catch(async (error) => { throw new StepFailed(`${input.againLabel[0].toUpperCase() + input.againLabel.slice(1)} did not start the race again: ${error.message}`, { focusBefore: before?.focus, card: await s.eval(card).catch(() => null), focus: await s.eval(focused).catch(() => null) }); });
      if (v.race.course !== 'opening') throw new StepFailed(`Race again set the "${v.race.course}" course`);
      if (await s.eval(card)) throw new StepFailed('The results card stays up over the grid');
      // Then the loading picture while the streets round the grid are built (menu-starts/curtain.mjs, at most 40 s), and the
      // countdown once it is gone. A picture of the wait and one of the grid once the countdown runs; the thumb rules on the
      // grid as the player sees it.
      const gridAt = v.t;
      await s.until('a second and a half on the grid', (w) => w.t > gridAt + 1.5 || w.race.phase !== 'grid', { sim: 10, wall: 60 });
      const covered = s.last.race.phase === 'grid' && await s.eval(() => document.documentElement.classList.contains('loading-photo'));
      if (covered) await s.picture('grid-wait');
      const w = await s.until('the countdown again', (w) => w.race.phase === 'countdown' || w.race.phase === 'racing', { sim: 30, wall: 150 })
        .catch((error) => { throw new StepFailed(`The race stayed on the grid after Race again: ${error.message}`, { covered }); });
      // (what the grid waited for, air-perf/ready.js: 'city', 'districts' (only with the bots' ?readyHold=1) or the
      // drawing's own reason, each with the real seconds after the press when it began)
      const waits = await s.eval((since) => (window.__airPerf?.info?.()?.ready?.log ?? []).filter(([ms]) => ms >= since).map(([ms, why]) => [+((ms - since) / 1000).toFixed(1), why]), tapMs);
      await s.picture('grid-again');
      return { phase: w.race.phase, at: [Math.round(v.car.x), Math.round(v.car.z)], tapToGrid: +(gridAt - tapAt).toFixed(1), gridToCountdown: +(w.t - gridAt).toFixed(1),
        covered, waits, layoutProblems: await look('grid again') };
    });
    if (!twice || !again.ok) return;
    // The loop after a finished one: the same race, the Fort Point fare again, and a second results card.
    const t2 = s.simNow();
    if ((await drive({ n: '-2', at: ' (second loop)', last: true })) === 'there') await results({ n: '-2', at: ' (second loop)', since: t2 });
  };
  return {
    id: input.id + (crash ? '-crash' : twice ? '-twice' : ''),
    title: `The Presidio run by ${input.label}: ` + (crash ? 'crashes take the whole fare, the rider gets out, no loop counts, race again'
      : 'opening race, Marina pickup, Fort Point drop-off, results card, race again' + (twice ? ', and the whole loop a second time' : '')),
    query: input.query,
    minutes: crash ? 25 : twice ? 80 : 40,
    // (the damage watch notes each hit the fare meter charges: what, where, how much; the road watch what the screen
    // puts over the road while the player drives)
    page: [input.page ?? [], DAMAGE_PAGE, ROAD_PAGE].flat(),
    viewport: input.viewport, ...(input.context ? { context: input.context } : {}),
    run: withBoard(withWatches(input.touch ? withHands(body) : body)),
  };
}

/**
 * The rider got out before Fort Point, because damage took the whole fare. The loop then ends with a notice and nothing
 * else (PR 338 bb8320f): no results card, no best time, the run off. Then the notice's own way to race again, which must
 * bring back the loop's race and not another one. Returns true when the race of a new loop has its green light.
 */
async function riderGotOut(s, input, out, savedBefore) {
  await s.goal({ kind: 'brake' });
  const told = await s.step('A rider who gets out early: a notice, no results card, no best time', async () => {
    // (the meter settles once the rider is out of the cab: the loop ends and its notice comes up in the same frame)
    let now = await s.eval(loopNow);
    for (let i = 0; i < 40 && now.phase !== 'off'; i++) {
      const t = s.last.t;
      await s.until('half a second of game time', (v) => v.t > t + .5, { sim: 5 });
      now = await s.eval(loopNow);
    }
    const wrong = [];
    if (now.phase !== 'off') wrong.push(`the run is still "${now.phase}"`);
    if (!GOT_OUT.test(now.note ?? '')) wrong.push(`the notice reads "${now.note}"`);
    await s.picture('rider-got-out');
    // (it stays long enough to read, and nothing that says the loop was finished follows it)
    const t = s.last.t;
    await s.until('three seconds after the rider got out', (v) => v.t > t + 3, { sim: 10 });
    const later = await s.eval(loopNow);
    if (GOT_OUT.test(now.note ?? '') && !GOT_OUT.test(later.note ?? '')) wrong.push(`three seconds later the notice reads "${later.note}"`);
    for (const b of [...now.over, ...later.over.filter((b) => !now.over.some((a) => a.what === b.what))]) wrong.push(`"${b.what}" lies on ${Math.round(b.share * 100)}% of the notice ("${b.text}")`);
    if (later.card) wrong.push(`a card is up (${later.card})`);
    if (later.saved !== savedBefore) wrong.push(`the saved best changed from ${savedBefore} to ${later.saved}`);
    if (wrong.length) throw new StepFailed(`The rider got out ${out.metresShort} m before Fort Point, and ${wrong.join(', ')}`, { ...out, now, later });
    return { notice: now.note, run: later.phase, saved: later.saved };
  });
  const again = await s.step(`Race again as the notice says (${input.noteLabel})`, async () => {
    // (the race opens once the rider is out of the cab and the button is live)
    for (let i = 0; i < 30 && await s.eval(() => { const b = document.getElementById('race-start'); return !b || b.disabled; }); i++) {
      const t = s.last.t;
      await s.until('a second of game time', (v) => v.t > t + 1, { sim: 5 });
    }
    await s.quiet('moved', 15);
    await input.noteAgain(s);
    const racing = (v) => ['grid', 'countdown', 'racing'].includes(v.race.phase);
    const v = await s.until('the grid', (v) => racing(v) || v.race.menu, { sim: 15, wall: 90 });
    if (!racing(v)) {
      await s.picture('race-list');
      const at = v.race.menu.findIndex((c) => c.id === 'opening');
      throw new StepFailed(`${input.noteLabel} opened the list of races, not the loop's race: "${v.race.menu[0]?.name}" is first and the loop's race is number ${at + 1} of ${v.race.menu.length}`, { list: v.race.menu });
    }
    if (v.race.course !== 'opening') throw new StepFailed(`${input.noteLabel} set the "${v.race.course}" course, not the loop's race`);
    await s.goal({ kind: 'race', launch: true });
    await s.until('the green light', (w) => w.race.phase === 'racing', { sim: 90, wall: 300 });
    // (the loop starts with the first frame after the green light)
    const green = s.last.t;
    await s.until('two seconds of the race', (w) => w.t > green + 2, { sim: 10 });
    const phase = (await s.eval(loopNow)).phase;
    if (phase !== 'race') throw new StepFailed(`The race started but the loop did not: its run is "${phase}"`);
    return { phase };
  });
  return told.ok && again.ok;
}

/**
 * The last steps: every hit the fare meter charged, with its place, so a fare below its quote shows where it went; and
 * each box of the screen that lay over the road ahead or over the taxi for two seconds or more while the player drove.
 */
function withWatches(run) {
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
      await s.step('What the screen put over the road', async () => {
        const log = await s.eval(() => window.__pt.roadLog?.() ?? null);
        if (!log) return { error: 'no road watch in the page' };
        const result = { looks: log.looks, boxes: log.boxes.filter((b) => b.seconds >= 2), covered: s.coveredWords(), rockets: log.rockets, taxi: log.taxi };
        // (the reward of the race and the tutorial: the words that a new player must be able to read)
        const hidden = result.covered.filter((c) => ['sticky-finish-note', 'sticky-coach'].includes(c.what) && c.most >= .3);
        if (hidden.length) throw new StepFailed(hidden.map((c) => `"${c.byText}" (${c.by}) lies on "${c.text}" for ${c.seconds} s`).join('; '), result);
        // (the loop teaches driving first: the races' rockets stay out of it, ROCKETS.offCourses in race/rockets/index.js)
        if (log.rockets.length) throw new StepFailed(`A rocket control or word showed during the loop: ${log.rockets.map((r) => r.what).join(', ')}`, result);
        return result;
      });
    }
  };
}

// (the crash test with each input too: the way back to the race is T, View or a tap on Race)
export const scenarios = [...[PAD, KEYS, touch('phone-landscape'), touch('phone-portrait'), touch('android-landscape')].map((input) => presidioRun(input)),
  ...[PAD, KEYS, touch('phone-landscape')].map((input) => presidioRun(input, { crash: true })),
  presidioRun(touch('phone-landscape'), { twice: true })];
